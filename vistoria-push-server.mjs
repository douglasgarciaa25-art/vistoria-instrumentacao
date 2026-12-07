import webpush from 'web-push';
import {createHash} from 'node:crypto';
import {teamDb} from './team-auth.mjs';
const providers=new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com']);
// Edge on Windows uses Microsoft WNS. Permit only the provider's exact DNS suffix, never arbitrary HTTPS endpoints.
const microsoftPush=host=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.notify\.windows\.com$/.test(host);
export function validateSubscription(input){
 if(!input||typeof input.endpoint!=='string'||input.endpoint.length>2048)throw Error('Inscrição inválida');
 const u=new URL(input.endpoint);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!(providers.has(u.hostname)||microsoftPush(u.hostname)))throw Error('Provedor de push não autorizado');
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
 const critical=payload.kind==='leader-critical',daily=payload.kind==='leader-daily',test=payload.kind==='vistoria-push-test';
 const identity=payload.noticeId||payload.jobId||payload.reportId;
 const validated=validateSubscription(subscription),windows=microsoftPush(new URL(validated.endpoint).hostname);
 return send(validated,JSON.stringify(payload),{vapidDetails:vapid,TTL:test?60:daily?3600:critical?7200:86400,urgency:critical?'high':'normal',timeout:5000,...(windows?{headers:{'X-WNS-Type':'wns/raw','Content-Type':'application/octet-stream'}}:{}),...(identity?{topic:createHash('sha256').update(payload.kind+':'+identity).digest('base64url').slice(0,32)}:{})});
}
export async function drainPush(reportId=null,{db=teamDb,send=sendNotification,vapid=config(),now=new Date()}={}){
 if(!vapid)return {sent:0,configured:false};
 if(!admInHours(now))return {sent:0,configured:true,deferred:true};
 const rows=await db('rpc/vistoria_claim_push',{method:'POST',body:JSON.stringify({p_report_id:reportId})});
 const result=await Promise.allSettled((rows||[]).map(async r=>{
  const e=encodeURIComponent;
  const scope='vistoria_push_outbox?report_id=eq.'+e(r.report_id)+'&endpoint_hash=eq.'+e(r.endpoint_hash)+'&attempts=eq.'+r.attempts;
  // Conferir autorização novamente após a reserva do envio.
  const members=await db('vistoria_members?google_subject=eq.'+e(r.owner_subject)+'&status=eq.approved&select=google_subject');
  if(!members?.length)return false;
  const active=await db('vistoria_push_subscriptions?endpoint_hash=eq.'+e(r.endpoint_hash)+'&owner_subject=eq.'+e(r.owner_subject)+'&select=subscription');
  if(!active?.length)return false;
  const report=await db('vistoria_report_index?report_id=eq.'+e(r.report_id)+'&deleted_at=is.null&purged_at=is.null&select=owner_subject');if(!Array.isArray(report)||report.length!==1)return false;
  let technician='';try{if(report[0]?.owner_subject){const author=await db('vistoria_members?google_subject=eq.'+e(report[0].owner_subject)+'&select=technician_name');technician=notificationName(author?.[0]?.technician_name);}}catch{}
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

export async function drainHoursPush(jobId=null,{db=teamDb,send=sendNotification,vapid=config(),now=new Date()}={}){
 if(!vapid)return {sent:0,configured:false};
 if(!admInHours(now))return {sent:0,configured:true,deferred:true};
 const rows=await db('rpc/vistoria_claim_hours_push',{method:'POST',body:JSON.stringify({p_job_id:jobId})});
 const result=await Promise.allSettled((rows||[]).map(async r=>{
  const e=encodeURIComponent;
  const scope='vistoria_hours_push_outbox?job_id=eq.'+e(r.job_id)+'&endpoint_hash=eq.'+e(r.endpoint_hash)+'&attempts=eq.'+r.attempts;
  const members=await db('vistoria_members?google_subject=eq.'+e(r.owner_subject)+'&status=eq.approved&select=google_subject');
  if(!members?.length)return false;
  const subScope='vistoria_push_subscriptions?endpoint_hash=eq.'+e(r.endpoint_hash)+'&owner_subject=eq.'+e(r.owner_subject);
  const active=await db(subScope+'&select=subscription');
  if(!active?.length)return false;
  const job=await db('vistoria_weekly_direct_jobs?id=eq.'+e(r.job_id)+'&state=eq.synced&select=technician');if(!Array.isArray(job)||job.length!==1)return false;
  const technician=notificationName(job[0]?.technician);
  try{await send(active[0].subscription,{kind:'hours-confirmed',jobId:r.job_id,...(technician?{technician}:{})},{vapid});}
  catch(error){if([404,410].includes(error?.statusCode))await db(subScope,{method:'DELETE'});return false;}
  await db(scope,{method:'PATCH',body:JSON.stringify({sent_at:new Date().toISOString()})});
  return true;
 }));
 return {configured:true,sent:result.filter(r=>r.status==='fulfilled'&&r.value===true).length};
}

export function admDateTime(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
 return {date:p.year+'-'+p.month+'-'+p.day,minutes:Number(p.hour)*60+Number(p.minute)};
}
export function admWorkday(date){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
 const day=new Date(date+'T12:00:00Z').getUTCDay();
 return day>=1&&day<=5&&!admRestDay(date);
}
// Calendário de descanso preventivo: Ouvidor/GO. Não equivale ao ponto oficial.
function admRestDay(date){
 const fixed=['01-01','04-21','05-01','06-13','07-26','09-07','10-12','10-19','11-02','11-15','11-20','12-25'];
 if(fixed.includes(date.slice(5)))return true;
 // Transferência do expediente estadual em 2026; incluída por precaução.
 if(date==='2026-07-20')return true;
 const y=Number(date.slice(0,4)),a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),v=h+l-7*m+114;
 const easter=Date.UTC(y,Math.floor(v/31)-1,v%31+1);
 // Sexta-feira da Paixão e Corpus Christi: proteger descanso; confirmar calendário da empresa.
 return [-2,60].some(offset=>new Date(easter+offset*86400000).toISOString().slice(0,10)===date);
}
export function admInHours(now=new Date()){
 const t=admDateTime(now);return admWorkday(t.date)&&t.minutes>=390&&t.minutes<1050;
}
function admActivityOutside(date,start,end){
 return !admWorkday(date)||start<390||end>1050;
}
