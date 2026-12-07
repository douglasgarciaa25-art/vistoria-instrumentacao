import {teamDb} from './team-auth.mjs';
import {config,sendNotification,admInHours} from './vistoria-push-server.mjs';
import {ABSENCE_TYPES} from './team-availability-core.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const enc=encodeURIComponent;
export const phaseTitles=Object.freeze({registered:'Ausência cadastrada',before_start:'Ausência programada',started:'Início da ausência',before_return:'Retorno previsto',returned:'Retorno às atividades',cancelled:'Ausência encerrada ou cancelada'});
export function availabilityHistoryEvent(row){
 if(!uuid.test(row?.event_id)||!Object.hasOwn(phaseTitles,row.phase)||!Object.hasOwn(ABSENCE_TYPES,row.kind))return null;
 return {event_id:'availability:'+row.event_id,kind:'availability',available:true,event_at:row.event_at,read_at:row.read_at,sent_at:row.sent_at,technician:row.technician,payload:{title:phaseTitles[row.phase],phase:row.phase,absence:ABSENCE_TYPES[row.kind],start_date:row.start_date,end_date:row.end_date}};
}
export async function availabilityHistory(subject,{db=teamDb}={}){
 await db('rpc/vistoria_refresh_availability_notices',{method:'POST',body:JSON.stringify({p_recipient:subject})});
 const events=[];for(let offset=0;offset<10000;offset+=250){const page=await db('vistoria_availability_notices?recipient_subject=eq.'+enc(subject)+'&select=event_id,phase,event_at,read_at,sent_at,technician,kind,start_date,end_date&order=event_at.desc,event_id.asc&limit=250&offset='+offset);if(!Array.isArray(page))throw Error('Histórico indisponível');events.push(...page.map(availabilityHistoryEvent).filter(Boolean));if(page.length<250)return events;}throw Error('Limite de histórico');
}
export async function markAvailabilityRead(subject,ids,{db=teamDb,now=new Date()}={}){
 const values=ids.map(x=>x.slice('availability:'.length));if(!values.length||values.some(x=>!uuid.test(x)))throw Error('Notificação inválida');
 await db('vistoria_availability_notices?recipient_subject=eq.'+enc(subject)+'&event_id=in.('+values.join(',')+')&read_at=is.null',{method:'PATCH',body:JSON.stringify({read_at:now.toISOString()})});
}
export async function drainAvailabilityPush(actor=null,{db=teamDb,send=sendNotification,vapid=config(),now=new Date()}={}){
 if(actor===null)await db('rpc/vistoria_refresh_availability_notices',{method:'POST',body:'{}'});
 if(!vapid||!admInHours(now))return {sent:0,deferred:true};
 const rows=await db('rpc/vistoria_claim_availability_push',{method:'POST',body:JSON.stringify({p_actor:actor})});
 if(!Array.isArray(rows))throw Error('Fila indisponível');
 const results=await Promise.allSettled(rows.map(async r=>{
  if(!uuid.test(r.event_id)||typeof r.recipient_subject!=='string')return false;
  const member=await db('vistoria_members?google_subject=eq.'+enc(r.recipient_subject)+'&status=eq.approved&select=google_subject');
  const active=await db('vistoria_push_subscriptions?owner_subject=eq.'+enc(r.recipient_subject)+'&endpoint_hash=eq.'+enc(r.endpoint_hash)+'&select=subscription');
  if(member?.length!==1||active?.length!==1)return false;
  const scope='vistoria_availability_deliveries?event_id=eq.'+enc(r.event_id)+'&endpoint_hash=eq.'+enc(r.endpoint_hash)+'&attempts=eq.'+r.attempts;
  try{await send(active[0].subscription,{kind:'availability-changed',noticeId:'availability:'+r.event_id},{vapid});}
  catch(e){if([404,410].includes(e?.statusCode))await db('vistoria_push_subscriptions?owner_subject=eq.'+enc(r.recipient_subject)+'&endpoint_hash=eq.'+enc(r.endpoint_hash),{method:'DELETE'});return false;}
  await db(scope,{method:'PATCH',body:JSON.stringify({sent_at:now.toISOString()})});
  await db('vistoria_availability_notices?event_id=eq.'+enc(r.event_id)+'&sent_at=is.null',{method:'PATCH',body:JSON.stringify({sent_at:now.toISOString()})});return true;
 }));
 return {sent:results.filter(r=>r.status==='fulfilled'&&r.value===true).length};
}
