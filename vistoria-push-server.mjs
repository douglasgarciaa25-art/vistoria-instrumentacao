import webpush from 'web-push';
import {createHash} from 'node:crypto';
import {teamDb} from './team-auth.mjs';
const providers=new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com']);
export function validateSubscription(input){
 if(!input||typeof input.endpoint!=='string'||input.endpoint.length>2048)throw Error('Inscrição inválida');
 const u=new URL(input.endpoint);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!providers.has(u.hostname))throw Error('Provedor de push não autorizado');
 const {p256dh,auth}=input.keys||{};
 const b64=(v,n)=>typeof v==='string'&&/^[A-Za-z0-9_-]+$/.test(v)&&Buffer.from(v,'base64url').length===n;
 if(!b64(p256dh,65)||!b64(auth,16))throw Error('Chaves de inscrição inválidas');
 return {endpoint:u.href,keys:{p256dh,auth}};
}
export const notificationName=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,80):'';
export const endpointHash=s=>createHash('sha256').update(s.endpoint).digest('hex');
export function config(env=process.env){
 if(!env.VISTORIA_VAPID_PUBLIC_KEY||!env.VISTORIA_VAPID_PRIVATE_KEY)return null;
 return {subject:'https://vistoria-instrumentacao.vercel.app',publicKey:env.VISTORIA_VAPID_PUBLIC_KEY,privateKey:env.VISTORIA_VAPID_PRIVATE_KEY};
}
export async function sendNotification(subscription,payload,{vapid=config(),send=webpush.sendNotification.bind(webpush)}={}){
 if(!vapid)throw Error('Push não configurado');
 return send(validateSubscription(subscription),JSON.stringify(payload),{vapidDetails:vapid,TTL:86400,urgency:'normal',timeout:5000,...(payload.reportId?{topic:createHash('sha256').update(payload.reportId).digest('base64url').slice(0,32)}:{})});
}
export async function drainPush(reportId=null,{db=teamDb,send=sendNotification,vapid=config()}={}){
 if(!vapid)return {sent:0,configured:false};
 const rows=await db('rpc/vistoria_claim_push',{method:'POST',body:JSON.stringify({p_report_id:reportId})});
 const result=await Promise.allSettled((rows||[]).map(async r=>{
  const e=encodeURIComponent;
  const scope='vistoria_push_outbox?report_id=eq.'+e(r.report_id)+'&endpoint_hash=eq.'+e(r.endpoint_hash)+'&attempts=eq.'+r.attempts;
  // Conferir autorização novamente após a reserva do envio.
  const members=await db('vistoria_members?google_subject=eq.'+e(r.owner_subject)+'&status=eq.approved&select=google_subject');
  if(!members?.length)return false;
  const active=await db('vistoria_push_subscriptions?endpoint_hash=eq.'+e(r.endpoint_hash)+'&owner_subject=eq.'+e(r.owner_subject)+'&select=subscription');
  if(!active?.length)return false;
  let technician='';try{const report=await db('vistoria_report_index?report_id=eq.'+e(r.report_id)+'&deleted_at=is.null&select=owner_subject');if(report?.[0]?.owner_subject){const author=await db('vistoria_members?google_subject=eq.'+e(report[0].owner_subject)+'&select=technician_name');technician=notificationName(author?.[0]?.technician_name);}}catch{}
  try{await send(active[0].subscription,{kind:'vistoria-created',reportId:r.report_id,...(technician?{technician}:{})},{vapid});}
  catch(error){
   if([404,410].includes(error?.statusCode)){await db('vistoria_push_subscriptions?endpoint_hash=eq.'+e(r.endpoint_hash)+'&owner_subject=eq.'+e(r.owner_subject),{method:'DELETE'});}
   return false;
  }
  await db(scope,{method:'PATCH',body:JSON.stringify({sent_at:new Date().toISOString()})});
  return true;
 }));
 return {configured:true,sent:result.filter(r=>r.status==='fulfilled'&&r.value===true).length};
}

export async function drainHoursPush(jobId=null,{db=teamDb,send=sendNotification,vapid=config()}={}){
 if(!vapid)return {sent:0,configured:false};
 const rows=await db('rpc/vistoria_claim_hours_push',{method:'POST',body:JSON.stringify({p_job_id:jobId})});
 const result=await Promise.allSettled((rows||[]).map(async r=>{
  const e=encodeURIComponent;
  const scope='vistoria_hours_push_outbox?job_id=eq.'+e(r.job_id)+'&endpoint_hash=eq.'+e(r.endpoint_hash)+'&attempts=eq.'+r.attempts;
  const members=await db('vistoria_members?google_subject=eq.'+e(r.owner_subject)+'&status=eq.approved&select=google_subject');
  if(!members?.length)return false;
  const subScope='vistoria_push_subscriptions?endpoint_hash=eq.'+e(r.endpoint_hash)+'&owner_subject=eq.'+e(r.owner_subject);
  const active=await db(subScope+'&select=subscription');
  if(!active?.length)return false;
  let technician='';try{const job=await db('vistoria_weekly_direct_jobs?id=eq.'+e(r.job_id)+'&state=eq.synced&select=technician');technician=notificationName(job?.[0]?.technician);}catch{}
  try{await send(active[0].subscription,{kind:'hours-confirmed',jobId:r.job_id,...(technician?{technician}:{})},{vapid});}
  catch(error){if([404,410].includes(error?.statusCode))await db(subScope,{method:'DELETE'});return false;}
  await db(scope,{method:'PATCH',body:JSON.stringify({sent_at:new Date().toISOString()})});
  return true;
 }));
 return {configured:true,sent:result.filter(r=>r.status==='fulfilled'&&r.value===true).length};
}
