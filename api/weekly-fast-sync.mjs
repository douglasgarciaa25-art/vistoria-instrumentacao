import {teamDb,approvedMember} from '../team-auth.mjs';
import {weeklyGoogleCanEdit} from '../team-drive.mjs';
import {runWeeklyFastSync} from '../weekly-fast-sync.mjs';
export const config={maxDuration:60};
export function createHandler({db=teamDb,canEdit=weeklyGoogleCanEdit,run=runWeeklyFastSync,member=approvedMember}={}){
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
 let lease;try{lease=await db('rpc/vistoria_weekly_fast_acquire',{method:'POST',body:JSON.stringify({p_token:key})});if(!lease?.lease)return res.status(403).json({error:'Rotina indisponível ou não autorizada'});
 const edit=await canEdit();if(!edit)throw Error('Conta central sem permissão de edição');
 const stats=await run({readOnly:lease.mode!=='active',deadline:Date.now()+30000});
 await db('rpc/vistoria_weekly_fast_finish',{method:'POST',body:JSON.stringify({p_lease:lease.lease,p_status:lease.mode==='probe'?'probe_ok':'ok',p_detail:JSON.stringify({synced:stats.synced,conflicts:stats.conflicts?.length||0,readOnly:stats.readOnly||false})})});
 return res.status(200).json({ok:true,synced:stats.synced,conflicts:stats.conflicts?.length||0,readOnly:stats.readOnly||false});
 }catch(e){if(lease?.lease){const msg=String(e?.message||'Falha').slice(0,150);try{await db('rpc/vistoria_weekly_fast_finish',{method:'POST',body:JSON.stringify({p_lease:lease.lease,p_status:'error',p_detail:msg})})}catch{}}
 return res.status(503).json({error:'Sincronização não concluída. Confira acesso e status.'});}
 };
}
export default createHandler();
