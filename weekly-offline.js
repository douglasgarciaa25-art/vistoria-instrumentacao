/* Fila local durável de apontamentos: separada das vistorias, sem credenciais OAuth. */
(function(root){
'use strict';
const C=()=>root.VistoriaWeeklyCore, DATABASE='vistoria-weekly-offline-v1', JOBS='jobs', SNAP='snapshots';
const key=(subject,id)=>JSON.stringify([subject,id]);
const validSubject=s=>typeof s==='string'&&s.length>0&&s.length<=200;
const validId=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id);
const actions=new Set(['direct-log','direct-not-executed','direct-move-day']);
function open(){return new Promise((resolve,reject)=>{const q=indexedDB.open(DATABASE,1);q.onupgradeneeded=()=>{for(const name of [JOBS,SNAP])if(!q.result.objectStoreNames.contains(name))q.result.createObjectStore(name,{keyPath:'key'});};q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});}
async function tx(store,mode,fn){const db=await open();try{return await new Promise((resolve,reject)=>{const t=db.transaction(store,mode),s=t.objectStore(store);let result;try{fn(s,v=>{result=v;},e=>{reject(e);t.abort();});}catch(e){reject(e);t.abort();}t.oncomplete=()=>resolve(result);t.onerror=t.onabort=()=>reject(t.error||Error('Armazenamento local indisponível.'));});}finally{db.close();}}
const notify=()=>{if(typeof root.document!=='undefined')root.dispatchEvent(new Event('vistoria-weekly-offline'));};
async function register(){try{if(root.navigator?.serviceWorker){const reg=await root.navigator.serviceWorker.ready;await reg.sync?.register('vistoria-weekly-offline');}}catch{}}
async function saveSnapshot(subject,week,data){
 if(!validSubject(subject)||!C().validDate(week)||data?.member?.subject!==subject||!data.direct||!(data.direct.periods?Object.entries(data.direct.periods).some(([unit,p])=>p?.week===week&&p.archived===true||C().directPeriodReady(data.direct,unit,week)):data.direct.current_week===week))return;
 await tx(SNAP,'readwrite',s=>s.put({key:key(subject,week),subject,week,data:structuredClone(data),savedAt:new Date().toISOString()}));
}
async function snapshot(subject,week){if(!validSubject(subject))return null;return tx(SNAP,'readonly',(s,done)=>{const q=s.get(key(subject,week));q.onsuccess=()=>done(q.result||null);});}
async function list(subject){if(!validSubject(subject))return [];return tx(JOBS,'readonly',(s,done)=>{const q=s.getAll();q.onsuccess=()=>done((q.result||[]).filter(j=>j.subject===subject).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)));});}
function sameTarget(a,b){
 if(a.week!==b.week||a.body.unit!==b.body.unit)return false;
 const x=a.body,y=b.body,ak=x.row_key||C().directRowKey(a.target),bk=y.row_key||C().directRowKey(b.target);
 return Boolean(ak&&ak===bk&&a.planned===b.planned);
}
async function enqueue(subject,week,body,target,{inFlight=false}={}){
 if(!validSubject(subject)||!C().validDate(week)||!actions.has(body?.action)||!(typeof body.unit==='string'&&/^[A-ZÀ-ÖØ-Þ0-9][A-ZÀ-ÖØ-Þ0-9 _-]{1,39}$/.test(body.unit)&&body.unit===body.unit.trim()&&!['ALL','TODAS','OUTROS'].includes(body.unit))||!validId(body.id)||!target?.os)throw Error('Apontamento local inválido.');
 const job={key:key(subject,body.id),subject,id:body.id,week,body:structuredClone(body),target:structuredClone(target),planned:body.action==='direct-not-executed'?true:body.planned,createdAt:new Date().toISOString(),state:'pending',lease:inFlight?'foreground:'+body.id:null,leaseUntil:inFlight?Date.now()+180000:0};
 await tx(JOBS,'readwrite',(s,done,fail)=>{const q=s.getAll();q.onsuccess=()=>{const rows=q.result||[],old=rows.find(j=>j.key===job.key);if(old){if(old.leaseUntil>Date.now()&&old.lease!==job.lease)return fail(Error('Este apontamento já está sendo enviado.'));if(old.state==='conflict')return fail(Error('Revise o conflito local antes de reenviar.'));}if(rows.some(j=>j.subject===subject&&j.key!==job.key&&sameTarget(j,job)))return fail(Error('Esta OS possui uma alteração local pendente. Confira a aba Envios.'));s.put({...job,createdAt:old?.createdAt||job.createdAt});done(job);};});
 notify();void register();return job;
}
async function change(job,lease,patch){const changed=await tx(JOBS,'readwrite',(s,done)=>{const q=s.get(job.key);q.onsuccess=()=>{const old=q.result;if(!old||old.lease!==lease){done(false);return;}if(patch===null)s.delete(job.key);else s.put({...old,...patch});done(true);};});notify();return changed;}
async function foregroundResult(job,{accepted=false,keep=false,detail=''}={}){return change(job,job.lease,accepted||!keep?null:{lease:null,leaseUntil:0,state:'pending',detail});}
async function claim(job){const lease=crypto.randomUUID();return tx(JOBS,'readwrite',(s,done)=>{const q=s.get(job.key);q.onsuccess=()=>{const old=q.result;if(!old||!retryable(old)||old.leaseUntil>Date.now()){done(null);return;}const next={...old,state:'pending',lease,leaseUntil:Date.now()+300000};s.put(next);done(next);};});}
async function discard(subject,id){const changed=await tx(JOBS,'readwrite',(s,done)=>{const q=s.get(key(subject,id));q.onsuccess=()=>{if(q.result?.state==='conflict'&&!(q.result.leaseUntil>Date.now())){s.delete(q.result.key);done(true);}else done(false);};});notify();return changed;}
// A binding/roster refresh and an unavailable upstream are not conflicting edits.
function recoverableDetail(message){return /^(?:Aguardando atualiza[cç][aã]o da (?:programa[cç][aã]o|semana)|Programa[cç][aã]o atualizada\.|Programa[cç][aã]o da área indisponível|Programa[cç][aã]o indisponível ou equipe em atualiza[cç][aã]o|Programa[cç][aã]o alterada\. Aguarde a confirma[cç][aã]o da nova semana|Há horas aguardando envio da programa[cç][aã]o anterior|Existem apontamentos aguardando sincroniza[cç][aã]o|Outro apontamento foi recebido ou a programa[cç][aã]o mudou|Esta OS já possui um apontamento aguardando sincroniza[cç][aã]o|Serviço de apontamento indisponível|Sessão indisponível|Conta alterada|Conta do apontamento local diferente)/i.test(String(message||''))||/sincroniza[cç][aã]o em andamento|envios em andamento|equipe em atualiza[cç][aã]o|há envios ou altera[cç][oõ]es de equipe em aberto/i.test(String(message||''));}
async function retry(subject,id){
 if(!validSubject(subject)||!validId(id))return false;
 const changed=await tx(JOBS,'readwrite',(s,done)=>{const q=s.get(key(subject,id));q.onsuccess=()=>{const j=q.result;if(j?.state!=='conflict'||j.body?.action!=='direct-log'||j.leaseUntil>Date.now()){done(false);return;}s.put({...j,state:'pending',lease:null,leaseUntil:0});done(true);};});
 notify();if(changed)void register();return changed;
}
function temporary(error){return !error?.status||error.status>=500||[402,408,425,429].includes(error.status)||recoverableDetail(error.message);}
function retryable(job){return job.state==='pending'||job.state==='conflict'&&recoverableDetail(job.detail);}
function errorFor(status,message){return Object.assign(Error(message||'Não foi possível confirmar o envio.'),{status});}
function accepted(result){return ['synced','pending','conflict'].includes(result?.state);}
function reportPending(j){return {id:j.id,unit:j.body.unit,week:j.week,planned:j.planned,technician:j.body.technician||'',target:j.target,state:retryable(j)?'pending':j.state,detail:j.detail||'',action:j.body.action,reason:j.body.reason,day:j.body.day,start:j.body.start,end:j.body.end,reset:j.body.reset};}
let running=false;
async function run(subject,request){
 if(running||!validSubject(subject)||root.navigator?.onLine===false)return {pending:0};
 running=true;let count=0,announced=false;
 try{const rows=await list(subject);if(!rows.some(j=>retryable(j)&&!(j.leaseUntil>Date.now())))return {pending:rows.filter(retryable).length,processed:0};announced=true;notify();for(const row of rows){
  if(!retryable(row))continue;const job=await claim(row);if(!job)continue;
  try{
   const b={...job.body,offline_subject:subject,offline_recorded_at:job.createdAt};
   let result;
   try{result=await request('POST',job.week,b);}
   catch(e){
    if(b.action!=='direct-log'||e.status!==409||!/^Programação atualizada\./.test(e.message))throw e;
    const fresh=await request('GET',job.week);
    if(fresh.member?.subject!==subject)throw errorFor(403,'Conta alterada.');
    let retry;try{retry=C().rebaseDirectSubmission(b,fresh.direct,job.week,b.technician);}catch(err){throw errorFor(409,err.message);}
    result=await request('POST',job.week,retry);
   }
   if(!accepted(result)||b.action!=='direct-log'&&result.state==='pending')throw errorFor(503,'Envio ainda não confirmado.');
   // O servidor possui seu próprio recibo durável (inclusive pendente/conflito de horas).
   if(result.state==='conflict'&&b.action!=='direct-log')await change(job,job.lease,{state:'conflict',lease:null,leaseUntil:0,detail:result.detail||'Revise a alteração.'});
   else await change(job,job.lease,null);
   count++;
  }catch(e){
   const retry=temporary(e)||e.status===401||e.status===403&&/conta alterada|conta do apontamento|conta Google aprovada|sessão indisponível/i.test(e.message);
   await change(job,job.lease,{state:retry?'pending':'conflict',lease:null,leaseUntil:0,detail:String(e.message||'Não confirmado').slice(0,500)});
   if(retry)break;
  }
 }
 const pending=(await list(subject)).filter(retryable).length;return {pending,processed:count};
 }finally{running=false;if(announced)notify();}
}
async function background(){
 const response=await fetch('/api/personal-session',{method:'POST',cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(20000)});
 if(!response.ok){
  const d=await response.json().catch(()=>({}));
  const denied=response.status===401&&(['SESSION_MISSING','SESSION_INVALID','SESSION_EXPIRED','GOOGLE_REAUTH_REQUIRED'].includes(d.code)||!d.code&&['Sessão não disponível','Sessão inválida','Renove a autorização Google','Google exige nova autorização'].includes(d.error))||response.status===403&&(d.code==='MEMBER_NOT_APPROVED'||!d.code&&d.error==='Conta não aprovada');
  if(denied)return {authenticated:false,pending:0};
  throw Error('Sessão temporariamente indisponível; apontamentos preservados.');
 }
 const auth=await response.json();if(!validSubject(auth.subject)||!auth.access_token)return {authenticated:false,pending:0};
 const result=await run(auth.subject,async(method,week,body)=>{
  const session=await fetch('/api/personal-session',{method:'POST',cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(20000)});
  if(!session.ok)throw errorFor(session.status,'Sessão indisponível.');
  const current=await session.json();if(current.subject!==auth.subject||!current.access_token)throw errorFor(403,'Conta alterada.');
  const r=await fetch('/api/weekly-v2?week='+encodeURIComponent(week),{method,cache:'no-store',headers:{Authorization:'Bearer '+current.access_token,'Content-Type':'application/json'},signal:AbortSignal.timeout(120000),...(method==='POST'?{body:JSON.stringify({...body,week,offline_subject:auth.subject})}:{})});
  const d=await r.json().catch(()=>({}));if(!r.ok||d.error)throw errorFor(r.status,d.error);return d;
 });
 return {...result,authenticated:true};
}
root.VistoriaWeeklyOffline={saveSnapshot,snapshot,list,enqueue,foregroundResult,discard,retry,run,background,temporary,accepted,reportPending,sameTarget,isRunning:()=>running,register};
})(globalThis);
