const CACHE='vistoria-shell-v397-preenchimento-inteligente';
importScripts('/background-sync.js','/weekly-v2-core.js','/weekly-offline.js');
const FILES=['/technical-library.js','/photo-import-worker.js','/work-hours.js','/weekly-v2-core.js','/weekly-offline.js','/weekly-v2-ui.js','/background-sync.js','/point-identity.js','/point-trash.js','/management-tools.js','/voice-dictation.js','/trash-actions.js','/export-current.js','/point-actions.js','/pdf-import.js','/analysis-progress.js','/descritivo-core.js','/descritivo-guiado.js','/edit-saved.js','/workflow.js','/field-tools.js','/photo-markup.js','/photo-order.js','/enhancements.js','/layout.css','/cloud-dashboard.css','/layout.js','/google-drive-sync.js','/team-merge.mjs','/team-live.mjs','/','/index.html','/history.js','/form-wizard.js','/scale-template-static.js','/scale-template-integrator.js','/scale-pptx.js','/pdf-export.js','/improvements.js','/pwa.js','/pdf-lib.min.js','/manifest.webmanifest','/vistoria-icon-192.png','/vistoria-icon-512.png','/vistoria-logo.svg','/vistoria-notification-icon.png','/vistoria-notification-icon-v2.png','/vistoria-notification-badge-v2.png'];
const PDF_ASSET_CACHE='vistoria-pdf-preview-5.4.624';
const PDF_ASSETS=['/pdf-preview-assets/5.4.624/engine.mjs','/pdf-preview-assets/5.4.624/worker.mjs','/photo-codec/1.6.7/decoder.js','/photo-codec/1.6.7/worker-codec.mjs'];
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll(FILES.map(path=>new Request(path,{cache:'reload'})));try{const assets=await caches.open(PDF_ASSET_CACHE);await Promise.allSettled(PDF_ASSETS.map(path=>assets.add(path)))}catch{}})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const name of await caches.keys())if(name.startsWith('vistoria-shell-')&&name!==CACHE)await caches.delete(name);await self.clients.claim()})()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
 if(PDF_ASSETS.includes(url.pathname)){event.respondWith((async()=>{const cache=await caches.open(PDF_ASSET_CACHE);const saved=await cache.match(url.pathname);if(saved)return saved;const response=await fetch(event.request);if(response.ok)await cache.put(url.pathname,response.clone());return response})());return}
 if(url.pathname.startsWith('/api/')||['/apontamento.html','/privacidade.html','/termos.html','/sobre.html','/google2fd58006cf13a852.html'].includes(url.pathname))return;
 if(event.request.mode==='navigate'){
  if(url.pathname!=='/'&&url.pathname!=='/index.html')return;
  event.respondWith((async()=>{
   // O HTML e os scripts devem pertencer à mesma versão instalada.
   // Não substituir o snapshot ativo com arquivos de um deploy mais recente.
   const saved=await caches.match('/index.html',{cacheName:CACHE});
   let response;
   try{
    const signal=typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function'?AbortSignal.timeout(2500):undefined;
    response=await fetch(event.request,{cache:'no-store',...(signal?{signal}:{})});
   }catch{return saved||Response.error();}
   if(response.redirected||[401,403].includes(response.status))return response;
   if(response.ok||response.status>=500)return saved||response;
   return response;
  })());
  return;
 }
 if(!FILES.includes(url.pathname))return;
 // O cache ativo é um snapshot imutável, instalado integralmente antes da ativação.
 // Servir a rede apenas se o navegador tiver removido um recurso; nunca gravar a
 // resposta de outra publicação no snapshot. A API e as sincronizações não passam aqui.
 event.respondWith((async()=>{
  const saved=await caches.match(url.pathname,{cacheName:CACHE});
  if(saved)return saved;
  try{return await fetch(event.request,{cache:'no-store'});}catch{return Response.error();}
 })());
});
self.addEventListener('message',event=>{if(event.data?.type==='ACTIVATE_UPDATE')event.waitUntil(self.skipWaiting());else if(event.data?.type==='GET_VISTORIA_APP_VERSION'&&event.ports?.[0])event.ports[0].postMessage({type:'VISTORIA_APP_VERSION',version:CACHE.match(/^vistoria-shell-(v\d+)(?:-|$)/)?.[1]||null,revision:CACHE.match(/-build-([0-9a-f]{16})(?:-|$)/)?.[1]||null});});

self.addEventListener('sync',event=>{if(event.tag==='vistoria-resume')event.waitUntil((async()=>{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of windows)client.postMessage({type:'VISTORIA_RESUME'});})());});

self.addEventListener('sync',event=>{if(event.tag==='vistoria-background')event.waitUntil((async()=>{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});if(windows.length){for(const client of windows)client.postMessage({type:'VISTORIA_RESUME'});throw Error('Aguardar fechamento das janelas');}const result=await self.VistoriaBackground.run();if(result?.authenticated&&result.pending>0)throw Error('Envios preservados; nova tentativa necessária');})());});

// Push de novas vistorias: uma notificação por ID, sem dados industriais na tela bloqueada.
self.addEventListener('push',event=>{
 event.waitUntil((async()=>{
  let payload;try{payload=event.data?.json();}catch{return;}
  const technician=typeof payload?.technician==='string'?payload.technician.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,80):'';
  if(payload?.kind==='availability-changed'){
   const id=String(payload.noticeId||'');if(!/^availability:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id))return;
   await self.registration.showNotification('Disponibilidade da equipe',{body:'Há uma atualização. Consulte a central do Vistoria Técnica.',icon:'/vistoria-notification-icon-v2.png',badge:'/vistoria-notification-badge-v2.png',tag:'vistoria-availability-'+id,renotify:false,silent:!admInHours(),data:{noticeId:id}});return;
  }
  if(['leader-daily','leader-critical','weekly-ready','weekly-pending'].includes(payload?.kind)){
   const id=String(payload.noticeId||'');if(!/^leader:[0-9a-f]{64}$/.test(id))return;
   await self.registration.showNotification(payload.kind==='weekly-pending'?'Pendências de lançamento de horas':payload.kind==='weekly-ready'?'Nova programação semanal disponível':payload.kind==='leader-daily'?'Resumo diário da equipe':'Pendência crítica identificada',{body:'Abra o Vistoria Técnica para consultar.',icon:'/vistoria-notification-icon-v2.png',badge:'/vistoria-notification-badge-v2.png',tag:'vistoria-leader-'+id,renotify:false,silent:!admInHours(),actions:[{action:'open',title:'Consultar'}],data:{noticeId:id}});return;
  }
  if(payload?.kind==='hours-confirmed'){
   const id=String(payload.jobId||'');
   if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))return;
   await self.registration.showNotification('Novo apontamento de horas',{
    body:technician?'Horas de '+technician+' confirmadas na planilha. Toque para consultar.':'Horas lançadas e confirmadas na planilha. Toque para consultar.',
    icon:'/vistoria-notification-icon-v2.png',badge:'/vistoria-notification-badge-v2.png',
    tag:'vistoria-hours-'+id,renotify:false,silent:!admInHours(),actions:[{action:'open',title:'Ver apontamento'}],data:{jobId:id}
   });
   return;
  }
  if(!payload||!['vistoria-created','vistoria-push-test'].includes(payload.kind))return;
  const test=payload.kind==='vistoria-push-test';
  const id=String(payload.reportId||'');
  if(!test&&!/^[a-zA-Z0-9_-]{1,100}$/.test(id))return;
  await self.registration.showNotification(test?'Vistoria Técnica • Teste':'Nova vistoria na equipe',{
   body:test?'Notificação de teste recebida com sucesso.':technician?technician+' compartilhou uma nova vistoria. Toque para consultar.':'Uma nova vistoria foi compartilhada. Toque para consultar.',
   icon:'/vistoria-notification-icon-v2.png',badge:'/vistoria-notification-badge-v2.png',
   tag:test?'vistoria-push-test':'vistoria-new-'+id,renotify:false,silent:!test&&!admInHours(),
   actions:test?[]:[{action:'open',title:'Ver vistoria'}],data:{reportId:test?null:id}
  });
 })());
});
self.addEventListener('notificationclick',event=>{
 const tag=event.notification.tag||'';
 const hours=tag.startsWith('vistoria-hours-');
 const rawJob=event.notification.data?.jobId,jobId=hours&&typeof rawJob==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(rawJob)&&tag==='vistoria-hours-'+rawJob?rawJob:null;
 const leader=tag.startsWith('vistoria-leader-'),noticeId=event.notification.data?.noticeId||tag.slice('vistoria-leader-'.length);
 const syncPending=tag==='vistoria-sync-pending';
 const availability=tag.startsWith('vistoria-availability-'),availabilityId=tag.slice('vistoria-availability-'.length);
 if(availability&&!/^availability:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(availabilityId))return;
 if(!availability&&!syncPending&&!hours&&!leader&&!tag.startsWith('vistoria-new-')&&tag!=='vistoria-push-test')return;
 event.notification.close();
 event.waitUntil((async()=>{
  const id=event.notification.data?.reportId||tag.slice('vistoria-new-'.length);
  const target=availability?'/?availabilityNotice='+encodeURIComponent(availabilityId):leader&&/^leader:[0-9a-f]{64}$/.test(noticeId)?'/?leaderNotice='+encodeURIComponent(noticeId):syncPending?'/?sync=1':hours?(jobId?'/?hoursNotice='+encodeURIComponent(jobId):'/?apontamento=1'):tag!=='vistoria-push-test'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id)?'/?vistoria='+encodeURIComponent(id):'/';
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of windows){
   if(new URL(client.url).origin!==self.location.origin||!('focus' in client))continue;
   // Não navegar sobre uma edição aberta: avisar a janela e manter o rascunho.
   if(availability){client.postMessage({type:'VISTORIA_AVAILABILITY_NOTIFICATION_OPEN',noticeId:availabilityId});return client.focus();}
   if(leader){client.postMessage({type:'VISTORIA_LEADER_NOTIFICATION_OPEN',noticeId});return client.focus();}
   if(syncPending){client.postMessage({type:'VISTORIA_SYNC_NOTIFICATION_OPEN'});return client.focus();}
   if(hours){client.postMessage({type:'VISTORIA_HOURS_NOTIFICATION_OPEN',...(jobId?{jobId}:{})});return client.focus();}
   client.postMessage({type:'VISTORIA_NOTIFICATION_OPEN',reportId:tag==='vistoria-push-test'?null:id});
   return client.focus();
  }
  return self.clients.openWindow(target);
 })());
});

function admDateTime(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
 return {date:p.year+'-'+p.month+'-'+p.day,minutes:Number(p.hour)*60+Number(p.minute)};
}
function admWorkday(date){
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
function admInHours(now=new Date()){
 const t=admDateTime(now);return admWorkday(t.date)&&t.minutes>=390&&t.minutes<1050;
}
function admActivityOutside(date,start,end){
 return !admWorkday(date)||start<390||end>1050;
}

self.addEventListener('sync',event=>{if(event.tag==='vistoria-weekly-offline')event.waitUntil((async()=>{const result=await self.VistoriaWeeklyOffline.background();for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true}))client.postMessage({type:'VISTORIA_WEEKLY_OFFLINE_CHANGED'});if(result.authenticated&&result.pending>0)throw Error('Apontamentos preservados para nova tentativa.');})());});

/* Biblioteca: downloads sob demanda; eventos legados não iniciam transferência. */
self.addEventListener('sync',event=>{if(event.tag==='vistoria-library-offline')event.waitUntil(Promise.resolve());});
