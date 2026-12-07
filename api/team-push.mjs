import {currentSmartHours,currentProfileOperations} from '../smart-current-server.mjs';
import {availabilityHistory,markAvailabilityRead,drainAvailabilityPush} from '../team-availability-notices.mjs';
import {approvedMember,teamDb} from '../team-auth.mjs';
import {drainLeaderNotices,leaderHistory,markLeaderRead,acknowledgeLeaderNotice} from '../leader-notices-server.mjs';
import {config,validateSubscription,endpointHash,sendNotification,drainPush,drainHoursPush} from '../vistoria-push-server.mjs';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 const reply=(s,data)=>res.status(s).json(data);
 try{
  if(req.query?.leader==='1'){
   if(req.method!=='GET'||!process.env.CRON_SECRET||req.headers.authorization!=='Bearer '+process.env.CRON_SECRET)return reply(403,{error:'Acesso não aprovado'});
   return reply(200,await drainLeaderNotices());
  }
  if(req.query?.retry==='1'){
   if(req.method!=='GET'||!process.env.CRON_SECRET||req.headers.authorization!=='Bearer '+process.env.CRON_SECRET)return reply(403,{error:'Acesso não aprovado'});
   const [reports,hours,availability]=await Promise.allSettled([drainPush(),drainHoursPush(),drainAvailabilityPush()]);
   if(reports.status==='rejected'&&hours.status==='rejected')return reply(503,{error:'Filas de notificação indisponíveis'});
   return reply(200,{...(reports.status==='fulfilled'?reports.value:{}),hours:hours.status==='fulfilled'?hours.value:{error:'Fila HH indisponível'},availability:availability.status==='fulfilled'?availability.value:{error:'Fila de disponibilidade indisponível'}});
  }
  const m=await approvedMember(req);if(!m)return reply(403,{error:'Acesso não aprovado'});
  // Self-only check; no device credentials or other team members are exposed.
  if(req.query?.activation==='1'){
   if(req.method!=='GET')return reply(405,{error:'Método inválido'});
   const rows=await teamDb('vistoria_push_subscriptions?owner_subject=eq.'+encodeURIComponent(m.google_subject)+'&select=endpoint_hash&limit=1');
   if(!Array.isArray(rows))throw Error('Estado indisponível');
   return reply(200,{subject:m.google_subject,registered:rows.length>0});
  }
  if(req.query?.availabilityDispatch==='1'){
   if(req.method!=='POST')return reply(405,{error:'Método inválido'});
   return reply(200,await drainAvailabilityPush(m.google_subject));
  }
  if(req.query?.adminTest==='1'){
   if(m.role!=='admin')return reply(403,{error:'Acesso administrativo necessário'});
   if(req.method!=='POST')return reply(405,{error:'Método inválido'});
   const subject=req.body?.subject;
   if(typeof subject!=='string'||!/^[A-Za-z0-9._-]{8,100}$/.test(subject))return reply(400,{error:'Usuário inválido'});
   const scope='vistoria_members?google_subject=eq.'+encodeURIComponent(subject)+'&status=eq.approved&select=google_subject';
   if(!(await teamDb(scope))?.length)return reply(404,{error:'Usuário não aprovado'});
   const vapid=config();if(!vapid)return reply(503,{error:'Notificações indisponíveis'});
   const base='vistoria_push_subscriptions?owner_subject=eq.'+encodeURIComponent(subject);
   const rows=await teamDb(base+'&select=endpoint_hash,subscription,last_test&limit=20');
   if(!rows?.length)return reply(404,{error:'O usuário ainda não ativou notificações'});
   const now=new Date(),cutoff=new Date(+now-60000).toISOString();let accepted=0,limited=0,failed=0;
   for(const row of rows){
    if(!(await teamDb(scope))?.length)break;
    const endpoint=base+'&endpoint_hash=eq.'+encodeURIComponent(row.endpoint_hash);
    const claim=await teamDb(endpoint+'&or=(last_test.is.null,last_test.lt.'+encodeURIComponent(cutoff)+')',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({last_test:now.toISOString()})});
    if(!claim?.length){limited++;continue;}
    try{if(!(await teamDb(scope))?.length)break;const active=await teamDb(endpoint+'&select=subscription');if(!active?.length){failed++;continue;}await sendNotification(active[0].subscription,{kind:'vistoria-push-test'},{vapid});accepted++;}
    catch(e){failed++;if([404,410].includes(e?.statusCode))try{await teamDb(endpoint,{method:'DELETE'});}catch{}}
   }
   return reply(200,{accepted,limited,failed,subject});
  }
  if(req.query?.profileOps==='1'){
   if(req.method!=='GET')return reply(405,{error:'Método inválido'});
   return reply(200,{subject:m.google_subject,...await currentProfileOperations(m.google_subject)});
  }
  if(req.query?.smart==='1'){
   if(req.method!=='GET')return reply(405,{error:'Método inválido'});
   const data=await currentSmartHours(m.google_subject);
   return reply(200,{subject:m.google_subject,...data});
  }
  if(req.query?.acknowledge==='1'){
   if(req.method!=='POST')return reply(405,{error:'Método inválido'});
   const id=req.body?.id;
   if(typeof id!=='string'||!/^leader:[0-9a-f]{64}$/.test(id))return reply(400,{error:'Notificação inválida'});
   const acknowledged_at=await acknowledgeLeaderNotice(m.google_subject,id);
   if(!acknowledged_at)return reply(403,{error:'Notificação indisponível para confirmação'});
   return reply(200,{subject:m.google_subject,event_id:id,acknowledged_at});
  }
  // Authenticated notification history, independent of push permission.
  if(req.query?.history==='1'){
   const p_subject=m.google_subject;
   if(req.method==='GET'){
    const rows=[];for(let offset=0;;offset+=500){
     const page=await teamDb('rpc/vistoria_notification_history?order=event_at.desc,event_id.asc&limit=500&offset='+offset,{method:'POST',body:JSON.stringify({p_subject})});
     if(!Array.isArray(page))throw Error('Histórico inválido');
     rows.push(...page);if(page.length<500)break;
    }
    const leadership=await leaderHistory(p_subject);let availability=[],availabilityIncomplete=false;try{availability=await availabilityHistory(p_subject);}catch{availabilityIncomplete=true;}return reply(200,{subject:p_subject,availabilityIncomplete,events:[...rows,...leadership,...availability].sort((a,b)=>String(b.event_at||'').localeCompare(String(a.event_at||''))||String(a.event_id).localeCompare(String(b.event_id)))});
   }
   if(req.method==='POST'){
    const ids=req.body?.ids;
    if(!Array.isArray(ids)||ids.length<1||ids.length>500||ids.some(id=>typeof id!=='string'||!/^(?:(report|hours):[A-Za-z0-9_-]{1,100}|leader:[0-9a-f]{64}|availability:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(id)))return reply(400,{error:'Notificações inválidas'});
    const unique=[...new Set(ids)],standard=unique.filter(id=>/^(report|hours):/.test(id)),leadership=unique.filter(id=>id.startsWith('leader:')),availability=unique.filter(id=>id.startsWith('availability:'));if(availability.length)await markAvailabilityRead(p_subject,availability);if(standard.length)await teamDb('rpc/vistoria_mark_notifications_read',{method:'POST',body:JSON.stringify({p_subject,p_ids:standard})});if(leadership.length)await markLeaderRead(p_subject,leadership);
    return reply(200,{ok:true,subject:p_subject});
   }
   return reply(405,{error:'Método inválido'});
  }
  const vapid=config();
  if(!vapid)return reply(503,{error:'Notificações em segundo plano ainda indisponíveis'});
  if(req.method==='GET')return reply(200,{publicKey:vapid.publicKey});
  if(!['POST','DELETE'].includes(req.method))return reply(405,{error:'Método inválido'});
  let sub;try{sub=validateSubscription(req.body?.subscription)}catch(e){const detail=e?.message==='Provedor de push não autorizado'?'Provedor de notificações não compatível. Tente Chrome, Edge ou Firefox atualizado.':e?.message==='Chaves de inscrição inválidas'?'Chaves de inscrição inválidas. Confira a permissão do navegador e reative as notificações.':'Inscrição de notificação inválida';return reply(400,{error:detail});}
  const hash=endpointHash(sub),scope='vistoria_push_subscriptions?endpoint_hash=eq.'+hash+'&owner_subject=eq.'+encodeURIComponent(m.google_subject);
  if(req.method==='DELETE'){await teamDb(scope,{method:'DELETE'});return reply(200,{ok:true});}
  // Consulta somente leitura: confirma a inscrição deste aparelho e da conta autenticada.
  if(req.body?.action==='status'){
   const rows=await teamDb(scope+'&select=subscription');
   const active=Boolean(rows?.some(row=>row.subscription?.endpoint===sub.endpoint&&row.subscription?.keys?.p256dh===sub.keys.p256dh&&row.subscription?.keys?.auth===sub.keys.auth));
   return reply(200,{active,publicKey:vapid.publicKey});
  }
  if(req.body?.action==='test'){
   const rows=await teamDb(scope+'&select=subscription,last_test');
   if(!rows?.length)return reply(404,{error:'Ative as notificações deste aparelho primeiro'});
   const now=new Date(),cutoff=new Date(+now-60000).toISOString();
   const claim=await teamDb(scope+'&or=(last_test.is.null,last_test.lt.'+encodeURIComponent(cutoff)+')',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({last_test:now.toISOString()})});
   if(!claim?.length)return reply(429,{error:'Aguarde um minuto entre testes'});
   try{await sendNotification(rows[0].subscription,{kind:'vistoria-push-test'},{vapid});}
   catch(e){if([404,410].includes(e?.statusCode)){await teamDb(scope,{method:'DELETE'});return reply(410,{error:'Inscrição expirada. Ative as notificações novamente.'});}throw e;}
   return reply(200,{ok:true});
  }
  // A inscrição fica vinculada à conta que realizou a autorização explícita.
  await teamDb('vistoria_push_subscriptions?on_conflict=endpoint_hash',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({endpoint_hash:hash,owner_subject:m.google_subject,subscription:sub,updated_at:new Date().toISOString()})});
  return reply(200,{ok:true});
 }catch{return reply(503,{error:'Não foi possível concluir a notificação'});}
}
