import {syncManagerDrive} from '../weekly-manager-drive.mjs';
import {drainHoursPush,drainPush,admDateTime,admInHours} from '../vistoria-push-server.mjs';
import {drainAvailabilityPush} from '../team-availability-notices.mjs';
import {drainWeeklyReadyNotices,drainPendingLaunchNotices,drainLeaderNotices} from '../leader-notices-server.mjs';
import {teamDb,approvedMember} from '../team-auth.mjs';
import {weeklyGoogleCanEdit} from '../team-drive.mjs';
import {runWeeklyFastSync,googleAdapter,refreshInstrumentation} from '../weekly-fast-sync.mjs';
import {rosterAdapter,syncWeeklyRoster} from '../weekly-roster-server.mjs';
// Retry one queued team change under the SAME lease as the hours worker.
export async function retryPendingRoster(db, sync=syncWeeklyRoster){
 const jobs=await db('vistoria_weekly_roster_jobs?state=eq.pending&select=id,unit&order=created_at.asc,id.asc&limit=20');
 for(const job of jobs||[]){
  const busy=await db('vistoria_weekly_direct_jobs?state=eq.pending&unit=eq.'+encodeURIComponent(job.unit)+'&select=id&limit=1');
  if(busy?.length)continue;
  return sync(rosterAdapter(),()=>refreshInstrumentation(googleAdapter(),db),db,job.id);
 }
 return {rosterSynced:0,rosterConflicts:[]};
}
// Rotinas auxiliares compartilham o worker autenticado, inclusive durante a contingência.
export function maintenanceSlot(now=new Date()){
 const t=admDateTime(now),h=Math.floor(t.minutes/60),m=t.minutes%60;
 // Lixeira: janela distinta do cron legado da Vercel (03:00 BRT).
 if(h===3&&[10,40].includes(m))return 'trash';
 if(!admInHours(now))return null;
 if(h===8&&[5,35].includes(m))return 'pdf';
 if(h===16&&[5,35].includes(m))return 'leader';
 if(m%5===1)return 'reports';
 if(m%5===3)return 'availability';
 return null;
}
export async function runMaintenance({db,started,now=new Date(),clock=Date.now,report=drainPush,availability=drainAvailabilityPush,leader=drainLeaderNotices,pdf,trash}={}){
 const task=maintenanceSlot(now);
 if(!task)return {state:'deferred'};
 if(clock()-started>18000)return {task,state:'budget'};
 try{
  let result;
  if(task==='reports')result=await report(null,{db,now});
  if(task==='availability')result=await availability(null,{db,now});
  if(task==='leader')result=await leader({db,now,deadline:started+45000});
  if(task==='trash'){
   const purge=trash||(await import('./team-trash-retention.mjs')).purgeExpired;
   result=await purge({db,budget:Math.max(1000,started+45000-clock())});
  }
  if(task==='pdf'){
   const sync=pdf||(await import('../finalized-pdf-index.mjs')).syncFinalizedPdfShortcuts;
   result=await sync({db,deadline:started+45000});
  }
  return {task,state:result?.state||'ok',...(Number.isFinite(result?.sent)?{sent:result.sent}:{}),...(task==='trash'?{expired:result?.expired??0,deleted:result?.deleted??0,failed:result?.failed??0}:{})};
 }catch{return {task,state:'retry'};}
}
export const config={maxDuration:60};
export function createHandler({db=teamDb,canEdit=weeklyGoogleCanEdit,run=runWeeklyFastSync,member=approvedMember,retryRoster=retryPendingRoster,archiveSync=syncManagerDrive,maintenanceRun=runMaintenance}={}){
 return async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method==='GET'){
  try{const admin=await member(req);if(admin?.role!=='admin')return res.status(403).json({error:'Somente administrador'});
   const rows=await db('vistoria_weekly_fast_control?id=eq.1&select=mode,last_started_at,last_finished_at,last_status,last_detail');
   return res.status(200).json({status:rows[0]||null});
  }catch{return res.status(503).json({error:'Status indisponível'});}
 }
 if(req.method!=='POST')return res.status(405).json({error:'Método inválido'});
 const key=String(req.headers?.authorization||'').match(/^Bearer ([a-f0-9]{64})$/)?.[1];if(!key)return res.status(403).json({error:'Não autorizado'});
 let lease,leaseReleased=false;try{lease=await db('rpc/vistoria_weekly_fast_acquire',{method:'POST',body:JSON.stringify({p_token:key})});if(!lease?.lease)return res.status(403).json({error:'Rotina indisponível ou não autorizada'});
 const edit=await canEdit();if(!edit)throw Error('Conta central sem permissão de edição');
 const started=Date.now(),maintenanceNow=new Date(started);
 const stats=await run({readOnly:lease.mode!=='active',deadline:started+20000});
 const roster=lease.mode==='active'&&Date.now()-started<25000?await retryRoster(db):{rosterSynced:0,rosterConflicts:[]};
 // Release the shared sheet writer before unrelated maintenance or notifications.
 await db('rpc/vistoria_weekly_fast_finish',{method:'POST',body:JSON.stringify({p_lease:lease.lease,p_status:lease.mode==='probe'?'probe_ok':'ok',p_detail:JSON.stringify({synced:stats.synced,conflicts:stats.conflicts?.length||0,readOnly:stats.readOnly||false,rosterSynced:roster.rosterSynced,rosterConflicts:roster.rosterConflicts.length})})});
 leaseReleased=true;
 const maintenance=lease.mode==='active'?await maintenanceRun({db,started,now:maintenanceNow}):{state:'probe'};
 if(maintenance.task)console.info('VISTORIA_MAINTENANCE '+JSON.stringify(maintenance));
 if(lease.mode==='active'&&Date.now()-started<40000){try{await drainHoursPush(null,{db});}catch{}}
 if(lease.mode==='active'&&Date.now()-started<33000){try{await drainWeeklyReadyNotices({db,deadline:started+40000});}catch{}}
 if(lease.mode==='active'&&Date.now()-started<30000){try{await drainPendingLaunchNotices({db,deadline:started+40000});}catch{}}
 let archiveState='pending';if(lease.mode==='active'&&Date.now()-started<40000){try{archiveState=(await archiveSync({db,deadline:started+45000})).state;}catch{}}
 return res.status(200).json({archiveState,maintenance,ok:true,synced:stats.synced,conflicts:stats.conflicts?.length||0,readOnly:stats.readOnly||false,rosterSynced:roster.rosterSynced,rosterConflicts:roster.rosterConflicts.length});
 }catch(e){if(lease?.lease&&!leaseReleased){const msg=String(e?.message||'Falha').slice(0,150);try{await db('rpc/vistoria_weekly_fast_finish',{method:'POST',body:JSON.stringify({p_lease:lease.lease,p_status:'error',p_detail:msg})})}catch{}}
 return res.status(503).json({error:'Sincronização não concluída. Confira acesso e status.'});}
 };
}
export default createHandler();
