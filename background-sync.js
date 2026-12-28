/* Fila offline isolada por Google subject e relatório. Nenhum token OAuth é salvo. */
(function(root){
 'use strict';
 const DATABASE='vistoria-background-v1',VERSION=2,STORE='jobs_scoped';
 const keyFor=(subject,id)=>{
  if(typeof subject!=='string'||!subject||typeof id!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(id))throw Error('Conta ou relatório inválido');
  return subject.length+':'+subject+':'+id;
 };
 const open=()=>new Promise((resolve,reject)=>{
  const q=indexedDB.open(DATABASE,VERSION);
  q.onupgradeneeded=event=>{
   const db=q.result,transaction=q.transaction;
   const next=db.objectStoreNames.contains(STORE)?transaction.objectStore(STORE):db.createObjectStore(STORE,{keyPath:'key'});
   // Migração atômica: conserva a tabela anterior como cópia de recuperação.
   if(event.oldVersion<2&&db.objectStoreNames.contains('jobs')){
    const legacy=transaction.objectStore('jobs').getAll();
    legacy.onsuccess=()=>{
     for(const job of legacy.result||[]){
      try{next.put({...job,key:keyFor(job.subject,job.id)})}catch{/* Entrada incompleta permanece na cópia antiga, nunca enviada. */}
     }
    };
   }
  };
  let blocked=false;
  q.onblocked=()=>{blocked=true;reject(Error('Fila local em atualização'));};
  q.onsuccess=()=>{if(blocked){q.result.close();return;}resolve(q.result);};
  q.onerror=()=>reject(q.error);
 });
 async function transaction(mode,fn){
  const db=await open();
  try{return await new Promise((resolve,reject)=>{
   const t=db.transaction(STORE,mode),s=t.objectStore(STORE);
   let result;try{fn(s,t,value=>{result=value})}catch(error){t.abort();reject(error);return;}
   t.oncomplete=()=>resolve(result);
   t.onerror=()=>reject(t.error||Error('Falha na fila'));
   t.onabort=()=>reject(t.error||Error('Operação interrompida'));
  })}finally{db.close()}
 }
 const list=()=>transaction('readonly',(s,t,done)=>{const q=s.getAll();q.onsuccess=()=>done(q.result||[])});
 // Queue keys contain the report ID after the final colon. All states/accounts stay protected.
 const listIds=()=>transaction('readonly',(s,t,done)=>{const q=s.getAllKeys();q.onsuccess=()=>done((q.result||[]).map(key=>String(key).split(':').at(-1)));});
 const put=job=>{
  const key=keyFor(job?.subject,job?.id);
  if(job.state!=='pending'||typeof job.generation!=='string'||!job.generation||typeof job.hash!=='string'||!job.hash||!job.document)throw Error('Envio inválido');
  return transaction('readwrite',s=>s.put({...job,key,queuedAt:job.queuedAt||new Date().toISOString()}));
 };
 const putIfAbsent=job=>{
  const key=keyFor(job?.subject,job?.id);
  if(job.state!=='pending'||!job.document||!job.hash||!job.generation)throw Error('Envio inválido');
  return transaction('readwrite',(s,t,done)=>{const q=s.get(key);q.onsuccess=()=>{const current=q.result;if(current&&!(current.state==='sent'&&Number.isSafeInteger(current.newRevision)&&current.newRevision<=job.revision)){done(false);return;}s.put({...job,key,queuedAt:new Date().toISOString()});done(true);};});
 };
 async function confirmConflict(job,revision,incorporated=false){
  if(!Number.isSafeInteger(revision)||revision<=job.revision)return false;
  return transaction('readwrite',(s,t,done)=>{const q=s.get(keyFor(job.subject,job.id));q.onsuccess=()=>{const current=q.result;if(!current||current.state!=='conflict'||current.generation!==job.generation||current.hash!==job.hash||current.revision!==job.revision){done(false);return;}s.put({...current,state:'sent',document:null,newRevision:revision,incorporated:incorporated===true,finishedAt:new Date().toISOString(),lease:null,leaseUntil:0});done(true);};});
 }
 // A lost response is not a failed upload. Accept a separately verified remote receipt
 // only for the same immutable queue generation, with no active transmission.
 async function confirmReceipt(job,revision){
  if(!Number.isSafeInteger(revision)||revision<=job.revision)return false;
  return transaction('readwrite',(s,t,done)=>{const q=s.get(keyFor(job.subject,job.id));q.onsuccess=()=>{const c=q.result;if(!c||!['pending','conflict'].includes(c.state)||c.leaseUntil>Date.now()||c.generation!==job.generation||c.hash!==job.hash||c.revision!==job.revision){done(false);return;}s.put({...c,state:'sent',document:null,newRevision:revision,lastError:null,stage:'confirmado',finishedAt:new Date().toISOString(),lease:null,leaseUntil:0});done(true);};});
 }
 // Explicit local recovery only: the caller must durably archive the original job first.
 // A conflict is never in flight; pending or changed jobs cannot be removed here.
 async function discardConflict(job){
  if(job?.state!=='conflict'||!job.generation||!job.hash)return false;
  return transaction('readwrite',(s,t,done)=>{const q=s.get(keyFor(job.subject,job.id));q.onsuccess=()=>{
   const current=q.result;
   if(!current||current.state!=='conflict'||current.generation!==job.generation||current.hash!==job.hash||current.revision!==job.revision||current.leaseUntil>Date.now()){done(false);return;}
   s.delete(current.key);done(true);
  };});
 }
 const same=(current,job)=>!!current&&current.state==='pending'&&current.key===keyFor(job.subject,job.id)
  &&current.subject===job.subject&&current.hash===job.hash&&current.revision===job.revision
  &&current.generation===job.generation;
 async function change(job,patch,lease){
  const key=keyFor(job.subject,job.id);
  return transaction('readwrite',(s,t,done)=>{
   const q=s.get(key);
   q.onsuccess=()=>{
    const current=q.result;
    if(!same(current,job)||(lease&&current.lease!==lease)){done(false);return;}
    if(patch===null)s.delete(key);
    else s.put({...current,...patch});
    done(true);
   };
  });
 }
 // Reserve the existing queue generation without deleting its payload.
 async function holdForOverwrite(job){
  return transaction('readwrite',(s,t,done)=>{
   const q=s.get(keyFor(job.subject,job.id));
   q.onsuccess=()=>{
    const c=q.result;
    if(!c||!['pending','conflict'].includes(c.state)||c.generation!==job.generation||c.hash!==job.hash||c.revision!==job.revision||c.leaseUntil>Date.now()){done(false);return;}
    s.put({...c,state:'conflict',lease:null,leaseUntil:0,stage:'sobrescrita local'});done(true);
   };
  });
 }
 const cancel=job=>change(job,null);
 // Desconectar cancela apenas as transmissões da conta em uso; não toca nos relatórios locais ou em outras contas.
 const clearFor=subject=>transaction('readwrite',(s,t,done)=>{
  if(typeof subject!=='string'||!subject)throw Error('Conta necessária');
  const q=s.getAll();
  q.onsuccess=()=>{
   let count=0;for(const job of q.result||[])if(job.subject===subject){s.delete(job.key);count++}
   done(count);
  };
 });
 async function claim(job,lease){
  return transaction('readwrite',(s,t,done)=>{
   const q=s.get(keyFor(job.subject,job.id));
   q.onsuccess=()=>{
    const current=q.result,now=Date.now();
    if(!same(current,job)||(current.leaseUntil>now)){done(false);return;}
    s.put({...current,lease,leaseUntil:now+120000});
    done(true);
   };
  });
 }
 async function active(job,lease){
  const stored=await transaction('readonly',(s,t,done)=>{
   const q=s.get(keyFor(job.subject,job.id));
   q.onsuccess=()=>done(q.result);
  });
  return same(stored,job)&&stored.lease===lease;
 }
 async function checkpoint(job,lease,patch){
  if(!await change(job,{...patch,leaseUntil:Date.now()+120000},lease))throw Error('Fila alterada ou cancelada');
 }
 // Before a new report is sent, verify it still exists outside the local trash.
 async function creationStillLive(id){
  const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('vistoria-douglas-v1');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);q.onupgradeneeded=()=>q.transaction.abort();});
  try{return await new Promise((resolve,reject)=>{
   const t=db.transaction(['reports','draft'],'readonly');
   const report=t.objectStore('reports').get(id),marker=t.objectStore('draft').get('deleted-report:'+id);
   t.oncomplete=()=>resolve(!!report.result&&!marker.result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);
  });}finally{db.close();}
 }
 const successStatus=s=>s>=200&&s<300;
 // Recent changes are preferred, but after five minutes older work comes first.
 function prioritizeJobs(jobs,now=Date.now()){
  const time=j=>{const t=Date.parse(j.queuedAt);return Number.isFinite(t)?t:0;};
  return [...jobs].sort((a,b)=>{const ta=time(a),tb=time(b),oldA=now-ta>=300000,oldB=now-tb>=300000;if(oldA!==oldB)return oldA?-1:1;return oldA?ta-tb:tb-ta;});
 }
 async function run(expectedSubject=null,foregroundSession=null,onlyId=null){
  const jobs=(await list()).filter(j=>j.state==='pending'&&(!onlyId||j.id===onlyId));
  if(!jobs.length)return {authenticated:false,pending:0};
  const session=async()=>{if(foregroundSession)return await foregroundSession();const response=await fetch('/api/personal-session',{method:'POST',cache:'no-store',credentials:'same-origin',signal:typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(20000):undefined});if(response.ok)return await response.json();if(response.status===401||response.status===403){const d=await response.json().catch(()=>({}));if(response.status===401&&(['SESSION_MISSING','SESSION_INVALID','SESSION_EXPIRED','GOOGLE_REAUTH_REQUIRED'].includes(d.code)||!d.code&&['Sessão não disponível','Sessão inválida','Renove a autorização Google','Google exige nova autorização'].includes(d.error))||response.status===403&&(d.code==='MEMBER_NOT_APPROVED'||!d.code&&d.error==='Conta não aprovada'))return null;}throw Error('Sessão temporariamente indisponível');};
  const auth=await session();if(!auth)return;
  if(!auth.subject||!auth.access_token||(expectedSubject!==null&&auth.subject!==expectedSubject))return;
  for(const job of prioritizeJobs(jobs.filter(j=>j.subject===auth.subject))){
   const lease=crypto.randomUUID();
   if(!await claim(job,lease))continue;
   try{
    const bytes=new TextEncoder().encode(JSON.stringify(job.document));
    const request=async body=>{
     if(!await active(job,lease))throw Error('Fila alterada, conta desconectada ou envio cancelado');
     // A sessão pode mudar durante uma transferência longa ou entre duas partes.
     // Não reutilizar o token capturado no início se a conta tiver mudado ou saído.
     const fresh=await session();
     if(!fresh)throw Error('Sessão não disponível para continuar o envio');
     if(fresh.subject!==job.subject||fresh.subject!==auth.subject||!fresh.access_token)
      throw Error('Conta alterada durante o envio');
     if(!await active(job,lease))throw Error('Fila cancelada durante a verificação da sessão');
     if(job.revision===0&&!await creationStillLive(job.id)){await change(job,null,lease);throw Error('Vistoria não está mais ativa no aparelho');}
     // Extend the lease before each request, not merely after uploading a part.
     await checkpoint(job,lease,{});
     return fetch('/api/team-reports?id='+encodeURIComponent(job.id),{method:'POST',cache:'no-store',signal:typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(60000):undefined,
      headers:{Authorization:'Bearer '+fresh.access_token,'Content-Type':'application/json'},body:JSON.stringify(body)});
    };
    let response;
    await checkpoint(job,lease,{lastError:null,stage:'verificando',lastAttempt:new Date().toISOString()});
    if(bytes.length>60000000){await change(job,{state:'conflict',lease:null,leaseUntil:0},lease);continue;}
    // Verificar os bytes persistidos antes de transmitir. Um registro corrompido ou
    // alterado fora do fluxo normal nunca deve receber recibo de envio válido.
    const calculated=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
      byte=>byte.toString(16).padStart(2,'0')).join('');
    if(!/^[a-f0-9]{64}$/.test(job.hash)||calculated!==job.hash){
     await change(job,{state:'conflict',integrityError:'sha256-mismatch',lease:null,leaseUntil:0},lease);
     continue;
    }
    if(!await active(job,lease))throw Error('Fila alterada antes do envio');
    if(bytes.length<=3000000)response=await request({document:job.document,revision:job.revision});
    else{
     const upload_id=job.upload_id||crypto.randomUUID();
     await checkpoint(job,lease,{upload_id});
     const base={upload_id,revision:job.revision};
     await checkpoint(job,lease,{stage:'consultando partes'});
     const staged=await request({...base,action:'upload-status'});
     if(!staged.ok){
      if([400,404,409].includes(staged.status)){await change(job,{state:'conflict',lease:null,leaseUntil:0},lease);continue;}
      throw Error('Consulta de partes: HTTP '+staged.status);
     }
     const size=750000,total=Math.ceil(bytes.length/size);
     // Um recibo de partes malformado não pode autorizar pular bytes.
     // A resposta de status é uma dica do servidor, nunca uma prova de conclusão.
     const status=await staged.json();
     if(!status||!Array.isArray(status.parts)||status.parts.length>total
       ||status.parts.some(part=>!Number.isSafeInteger(part)||part<0||part>=total)
       ||new Set(status.parts).size!==status.parts.length)
      throw Error('Recibo de partes inválido');
     const received=new Set(status.parts);
     for(let part=0;part<total;part++){
      if(!await active(job,lease))throw Error('Fila alterada');
      if(received.has(part))continue;
      const chunk=bytes.subarray(part*size,(part+1)*size);
      let binary='';for(let i=0;i<chunk.length;i+=8192)binary+=String.fromCharCode(...chunk.subarray(i,i+8192));
      const result=await request({...base,action:'upload-part',part,payload:btoa(binary)});
      if(!successStatus(result.status))throw Error('Parte '+(part+1)+'/'+total+': HTTP '+result.status);
      // HTTP 2xx sozinho não comprova que a parte foi armazenada.
      const receipt=await result.json();
      if(!receipt||receipt.ok!==true)throw Error('Recibo da parte inválido');
      await checkpoint(job,lease,{stage:'enviando partes',progress:part+1,total});
     }
     await checkpoint(job,lease,{stage:'confirmando revisão'});
     response=await request({...base,action:'upload-finish',total,sha256:job.hash});
    }
    if(response.ok){
     const result=await response.json();
     if(!Number.isSafeInteger(result.revision)||result.revision<=job.revision)throw Error('Recibo da revisão inválido');
     if(result.content_sha256!==undefined&&result.content_sha256!==job.hash)throw Error('Integridade do recibo não confirmada');
     await change(job,{document:null,state:'sent',newRevision:result.revision,finishedAt:new Date().toISOString(),lease:null,leaseUntil:0},lease);
    }else if([400,404,409].includes(response.status))
     await change(job,{state:'conflict',lease:null,leaseUntil:0},lease);
    else throw Error('Confirmação de envio: HTTP '+response.status);
   }catch(error){
    // Uma falha de rede, recibo ou JSON de um ponto não deve impedir os demais
    // pontos da mesma conta de serem enviados. A cópia permanece na fila.
    // Não persistir tokens, respostas do servidor nem detalhes sensíveis.
    const message=String(error?.message||'Falha de rede');
    const safe=/^(Consulta de partes: HTTP \d{3}|Parte \d+\/\d+: HTTP \d{3}|Confirmação de envio: HTTP \d{3}|Recibo de partes inválido|Recibo da parte inválido|Recibo da revisão inválido|Integridade do recibo não confirmada|Sessão não disponível para continuar o envio|Conta alterada durante o envio|Fila alterada.*)$/.test(message)?message:'Falha de rede ou armazenamento local';
    await change(job,{lastError:safe,lastAttempt:new Date().toISOString()},lease).catch(()=>{});
    if(typeof console!=='undefined'&&console.warn)
     console.warn('Envio em segundo plano pendente; nova tentativa necessária.');
   }finally{
    // Falha temporária não apaga o documento nem prende a fila por dois minutos.
    await change(job,{lease:null,leaseUntil:0},lease).catch(()=>{});
   }
  }
  return {authenticated:true,pending:(await list()).filter(j=>j.subject===auth.subject&&j.state==='pending').length};
 }
 root.VistoriaBackground={list,listIds,put,putIfAbsent,confirmConflict,confirmReceipt,discardConflict,holdForOverwrite,cancel,clearFor,run};
})(globalThis);
