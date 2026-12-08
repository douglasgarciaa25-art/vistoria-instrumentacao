import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('./sw.js',import.meta.url),'utf8');
function fixture(windows=[]){
 const handlers=new Map(),shown=[],opened=[];
 const self={addEventListener:(type,fn)=>{const list=handlers.get(type)||[];list.push(fn);handlers.set(type,list)},registration:{showNotification:async(title,options)=>shown.push({title,...options})},clients:{matchAll:async()=>windows,openWindow:async url=>opened.push(url)},location:{origin:'https://vistoria-instrumentacao.vercel.app'}};
 vm.runInNewContext(source,{self,importScripts:()=>{},URL});
 async function fire(type,fields){for(const fn of handlers.get(type)||[]){let promise;fn({...fields,waitUntil:p=>{promise=p}});await promise;}}
 return {shown,opened,fire};
}
test('nova vistoria gera aviso identificado, sem conteúdo industrial na tela bloqueada',async()=>{
 const f=fixture();
 await f.fire('push',{data:{json:()=>({kind:'vistoria-created',reportId:'qa-1',title:'SEGREDO',tag:'SEGREDO'})}});
 assert.equal(f.shown.length,1);assert.equal(f.shown[0].icon,'/vistoria-notification-icon-v2.png');assert.equal(f.shown[0].badge,'/vistoria-notification-badge-v2.png');
 assert.equal(f.shown[0].tag,'vistoria-new-qa-1');assert.equal(f.shown[0].renotify,false);
 assert.ok(!JSON.stringify(f.shown).includes('SEGREDO'));
});
test('ignora eventos de edição, payload inválido e identificador externo',async()=>{
 const f=fixture();
 for(const data of [{kind:'vistoria-edited',reportId:'qa-1'},{kind:'vistoria-created',reportId:'https://example.org'},{kind:'vistoria-created'}])await f.fire('push',{data:{json:()=>data}});
 await f.fire('push',{data:{json:()=>{throw Error('malformed')}}});
 assert.equal(f.shown.length,0);
});
test('toque sem janela aberta usa URL interna; teste não cria vistoria',async()=>{
 const f=fixture();
 await f.fire('push',{data:{json:()=>({kind:'vistoria-push-test'})}});
 assert.equal(f.shown[0].tag,'vistoria-push-test');
 await f.fire('notificationclick',{notification:{tag:'vistoria-new-qa-1',data:{reportId:'qa-1'},close(){}}});
 assert.deepEqual(f.opened,['/?vistoria=qa-1']);
});
test('toque com edição aberta mantém a janela e envia a identificação',async()=>{
 const messages=[];let focused=0;
 const f=fixture([{url:'https://vistoria-instrumentacao.vercel.app/',postMessage:m=>messages.push(m),focus:async()=>{focused++}}]);
 await f.fire('notificationclick',{notification:{tag:'vistoria-new-qa-2',data:{reportId:'qa-2'},close(){}}});
 assert.equal(focused,1);assert.equal(messages[0].reportId,'qa-2');assert.equal(f.opened.length,0);
});

 test('push utiliza a função existente e respeita o limite Hobby',()=>{const v=JSON.parse(readFileSync(new URL('./vercel.json',import.meta.url),'utf8'));assert.equal(v.builds.filter(b=>b.use==='@vercel/node').length,12);assert.equal(v.routes.find(r=>r.src==='/api/team-push').dest,'/api/team-events.mjs?push=1');assert.match(readFileSync(new URL('./api/team-events.mjs',import.meta.url),'utf8'),/req\.query\?\.push==='1'/);});
 test('link de notificação exige sessão e preserva edição',()=>{const ui=readFileSync(new URL('./google-drive-sync.js',import.meta.url),'utf8');assert.match(ui,/VISTORIA_NOTIFICATION_OPEN/);assert.match(ui,/notificationTarget\(notified\)/);assert.match(ui,/const state=await teamState\(id\)/);assert.match(ui,/Salvar a edição atual antes de abrir a nova vistoria/);});

 test('ícone e badge versionados, PNG RGBA e usados também no fallback',()=>{for(const name of ['/vistoria-notification-icon-v2.png','/vistoria-notification-badge-v2.png']){const png=readFileSync(new URL('.'+name,import.meta.url));assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.readUInt32BE(16),96);assert.equal(png.readUInt32BE(20),96);assert.equal(png[25],6);assert.ok(source.includes("'"+name+"'"));}const ui=readFileSync(new URL('./google-drive-sync.js',import.meta.url),'utf8');assert.ok(ui.includes("icon:'/vistoria-notification-icon-v2.png',badge:'/vistoria-notification-badge-v2.png'"));});

test('HH confirmado usa o ícone existente, omite dados sensíveis e abre apontamento',async()=>{
 const f=fixture(),jobId='12345678-1234-1234-1234-123456789abc';
 await f.fire('push',{data:{json:()=>({kind:'hours-confirmed',jobId,technician:'Técnico Exemplo',os:'SEGREDO'})}});
 assert.equal(f.shown.length,1);
 assert.match(f.shown[0].body,/Técnico Exemplo/);assert.equal(f.shown[0].tag,'vistoria-hours-'+jobId);assert.equal(f.shown[0].icon,'/vistoria-notification-icon-v2.png');assert.equal(f.shown[0].badge,'/vistoria-notification-badge-v2.png');
 assert.ok(!JSON.stringify(f.shown).includes('SEGREDO'));
 await f.fire('notificationclick',{notification:{tag:f.shown[0].tag,close(){}}});
 assert.deepEqual(f.opened,['/?apontamento=1']);
});
test('HH rejeita payload sem confirmação ou identificador inválido',async()=>{
 const f=fixture();
 for(const data of [{kind:'hours-pending',jobId:'12345678-1234-1234-1234-123456789abc'},{kind:'hours-confirmed',jobId:'https://example.org'},{kind:'hours-confirmed'}])await f.fire('push',{data:{json:()=>data}});
 assert.equal(f.shown.length,0);
});
test('fila HH exige transição pending para synced e não notifica edição ou exclusão',()=>{
 const sql=readFileSync(new URL('./sql/vistoria-hours-push.sql',import.meta.url),'utf8');
 assert.match(sql,/old\.state='pending' and new\.state='synced'/);
 assert.match(sql,/new\.target->>'edit'/);
 assert.match(sql,/new\.target->>'reset'/);
 assert.match(sql,/primary key\(job_id,endpoint_hash\)/);
 assert.match(sql,/for update of o skip locked/);
 assert.match(sql,/m\.status='approved'/);
});

test('HH com janela aberta oferece acesso ao apontamento sem navegar sobre rascunho',async()=>{const messages=[];const f=fixture([{url:'https://vistoria-instrumentacao.vercel.app/',postMessage:m=>messages.push(m),focus:async()=>{}}]);await f.fire('notificationclick',{notification:{tag:'vistoria-hours-12345678-1234-1234-1234-123456789abc',close(){}}});assert.equal(messages[0].type,'VISTORIA_HOURS_NOTIFICATION_OPEN');assert.equal(f.opened.length,0);});

test('descrição de nova vistoria identifica o técnico quando fornecido, sem divulgar OS ou tag',async()=>{const f=fixture();await f.fire('push',{data:{json:()=>({kind:'vistoria-created',reportId:'qa-3',technician:'Técnico Exemplo',os:'SEGREDO',tag:'SEGREDO'})}});assert.match(f.shown[0].body,/Técnico Exemplo compartilhou/);assert.ok(!JSON.stringify(f.shown).includes('SEGREDO'));});

test('estado azul das notificações depende de permissão e inscrição da conta confirmada no servidor',async()=>{
 const ui=readFileSync(new URL('./google-drive-sync.js',import.meta.url),'utf8');
 const fn=ui.slice(ui.indexOf('    let noticeActive=false,'),ui.indexOf('    noticeButtonState();\n    noticeButton.onclick='));
 const btn=()=>({disabled:false,textContent:'',classList:{toggle(){}},dataset:{},style:{}});
 const noticeButton=btn(),testNotice=btn(),noticeState={textContent:''};
 const key=new Uint8Array([1,2,3]),sub={options:{applicationServerKey:key.buffer},toJSON:()=>({endpoint:'https://fcm.googleapis.com/test'})};
 let response={active:true,publicKey:'AQID'},subscription=sub,fail=false,calls=0;
 const ctx={noticeButton,testNotice,noticeState,pushSupported:()=>true,Notification:{permission:'granted'},navigator:{onLine:true,serviceWorker:{getRegistration:async()=>({pushManager:{getSubscription:async()=>subscription}})}},accessToken:'token',validToken:()=>true,Date,Uint8Array,atob:()=>String.fromCharCode(1,2,3),pushRequest:async(method,body)=>{assert.equal(method,'POST');assert.equal(body.action,'status');calls++;if(fail)throw Error('offline');return response;}};
 vm.runInNewContext(fn,ctx);
 await ctx.refreshNoticeState(true);assert.equal(noticeButton.dataset.active,'true');assert.equal(noticeButton.style.background,'#2456a6');assert.equal(testNotice.disabled,false);
 response={active:false,publicKey:'AQID'};await ctx.refreshNoticeState(true);assert.equal(noticeButton.dataset.active,'false');assert.equal(testNotice.disabled,true);
 response={active:true,publicKey:'AQID'};subscription=null;await ctx.refreshNoticeState(true);assert.equal(noticeButton.dataset.active,'false');assert.equal(calls,2);
 subscription=sub;ctx.Notification.permission='denied';await ctx.refreshNoticeState(true);assert.equal(noticeButton.dataset.active,'false');assert.equal(calls,2);
 ctx.Notification.permission='granted';fail=true;await ctx.refreshNoticeState(true);assert.equal(noticeButton.dataset.active,'false');assert.equal(testNotice.disabled,true);assert.equal(vm.runInNewContext('noticeCheckedToken',ctx),'');
 fail=false;response={active:false,publicKey:'AQID'};await ctx.refreshNoticeState(true);assert.equal(vm.runInNewContext('noticeCheckedToken',ctx),'token');
 ctx.navigator.onLine=false;await ctx.refreshNoticeState(true);assert.equal(vm.runInNewContext('noticeCheckedToken',ctx),'');
 const api=readFileSync(new URL('./api/team-push.mjs',import.meta.url),'utf8');assert.match(api,/owner_subject=eq\./);assert.match(api,/req.body\?\.action==='status'/);assert.match(api,/row.subscription\?\.keys\?\.auth===sub.keys.auth/);
});


test('aviso pessoal de sincronização abre início sem substituir vistoria',async()=>{
 const f=fixture();await f.fire('notificationclick',{notification:{tag:'vistoria-sync-pending',close(){}}});
 assert.deepEqual(f.opened,['/?sync=1']);
 const messages=[];const opened=fixture([{url:'https://vistoria-instrumentacao.vercel.app/',postMessage:m=>messages.push(m),focus:async()=>{}}]);
 await opened.fire('notificationclick',{notification:{tag:'vistoria-sync-pending',close(){}}});
 assert.equal(messages[0].type,'VISTORIA_SYNC_NOTIFICATION_OPEN');assert.equal(opened.opened.length,0);
});

test('critical acknowledgment is explicit, owner-scoped and idempotent',async()=>{
 const {acknowledgeLeaderNotice}=await import('./leader-notices-server.mjs');
 const id='leader:'+'a'.repeat(64),subject='leader-1',now=new Date('2026-12-07T14:00:00Z');
 let ack=null,authorized=true,writes=0;
 const db=async(path,opts)=>{
  if(path.startsWith('vistoria_members?'))return authorized?[{google_subject:subject}]:[];
  if(path.startsWith('vistoria_team_leaders?'))return [{area:'BV',leader_subject:subject,critical_enabled:true}];
  assert.ok(path.includes('recipient_subject=eq.'+subject));
  assert.ok(path.includes('kind=eq.leader_critical'));
  if(opts?.method==='PATCH'){writes++;assert.ok(path.includes('acknowledged_at=is.null'));const body=JSON.parse(opts.body);assert.deepEqual(Object.keys(body),['acknowledged_at']);ack=body.acknowledged_at;return [{acknowledged_at:ack}];}
  return [{event_id:id,recipient_subject:subject,kind:'leader_critical',unit:'BV',acknowledged_at:ack}];
 };
 assert.equal(await acknowledgeLeaderNotice(subject,'bad',{db,now}),null);
 assert.equal(await acknowledgeLeaderNotice(subject,id,{db,now}),now.toISOString());
 assert.equal(await acknowledgeLeaderNotice(subject,id,{db,now:new Date(+now+1000)}),now.toISOString());
 assert.equal(writes,1);
 authorized=false;assert.equal(await acknowledgeLeaderNotice(subject,id,{db,now}),null);assert.equal(writes,1);
});

test('professional critical targets support multiple same-area roles, coordination and future areas',async()=>{
 const {profileCriticalTargets}=await import('./leader-notices-server.mjs');
 const member=(google_subject,job,areas,notices={})=>({google_subject,status:'approved',professional_profile:{job,areas,notices}});
 const members=[member('eng','engineering',['BV']),member('insp','inspector',['BV']),member('lead','leader',['BV']),member('coord','coordination',[]),member('other','engineering',['DW']),member('optout','engineering',['BV'],{critical:false}),member('tech','technician',['BV'],{critical:true}),{...member('blocked','coordination',[]),status:'blocked'}];
 const doc={meta:{reportArea:'BV'},records:[{area:'BV',priority:'Crítica',status:'Pendente'},{area:'BV',priority:'Crítica',status:'Corrigido'},{area:'BV',priority:'Crítica',status:'A definir'}]};
 assert.deepEqual(profileCriticalTargets(doc,members).map(x=>x.subject).sort(),['coord','eng','insp','lead']);
 assert.ok(profileCriticalTargets(doc,members).every(x=>x.points.length===1));
 const next={meta:{reportArea:'Área Nova'},records:[{priority:'Crítica',status:'Em acompanhamento'}]};
 assert.deepEqual(profileCriticalTargets(next,members).map(x=>x.subject),['coord']);
 assert.deepEqual(profileCriticalTargets({meta:{reportArea:'BV'},records:[{area:'DW',priority:'Crítica',status:'Pendente'}]},members),[]);
});

test('critical lifecycle deduplicates by permanent point and stage, and only closes with correction evidence',async()=>{
 const {criticalIncidentKey,documentedResolution,elapsedAdmMinutes}=await import('./leader-notices-server.mjs');
 const id='synthetic-point-1',p={pointId:id,status:'Corrigido',completionDate:'2026-12-07',completionWork:'Reparo registrado',completionBy:'Técnico teste',photos:[{caption:'Depois da correção',src:'data:image/png;base64,AA=='}]};
 assert.equal(documentedResolution(p),true);
 assert.equal(documentedResolution({...p,photos:[]}),false);
 assert.equal(documentedResolution({...p,photos:[{caption:'Antes',src:'data:image/png;base64,AA=='}]}),false);
 assert.equal(documentedResolution({...p,completionDate:'2026-02-31'}),false);
 assert.equal(documentedResolution({...p,status:'Pendente'}),false);
 assert.equal(documentedResolution({...p,pointId:undefined}),false);
 assert.equal(criticalIncidentKey('user','report','BV',id),criticalIncidentKey('user','report','bv',id));
 assert.notEqual(criticalIncidentKey('user','report','BV',id),criticalIncidentKey('user','report','BV',id,true));
 assert.notEqual(criticalIncidentKey('user','report','BV',id),criticalIncidentKey('user','report','BV','synthetic-point-2'));
 assert.equal(elapsedAdmMinutes('2026-12-04T20:00:00Z',new Date('2026-12-07T10:00:00Z')),60);
 assert.equal(elapsedAdmMinutes('2026-12-05T12:00:00Z',new Date('2026-12-07T11:30:00Z')),120);
});


test('guia iOS distingue Safari, app instalado, iPad em modo desktop e Android',()=>{
 const ui=readFileSync(new URL('./google-drive-sync.js',import.meta.url),'utf8');
 const start=ui.indexOf('    const appleMobile=()=>'),end=ui.indexOf('    async function pushRequest(',start);
 assert.ok(start>=0&&end>start);
 const source=ui.slice(start,end)+'\n;({appleMobile,appleInstalled,appleNeedsInstall,pushSupported,appleInstallText})';
 const cases=[
  [{userAgent:'iPhone',standalone:false},false,true,false],
  [{userAgent:'iPhone',standalone:true},false,false,true],
  [{userAgent:'iPhone'},true,false,true],
  [{userAgent:'Macintosh',platform:'MacIntel',maxTouchPoints:5},false,true,false],
  [{userAgent:'Android'},false,false,true],
  [{userAgent:'Macintosh',platform:'MacIntel',maxTouchPoints:0},false,false,true]
 ];
 for(const [device,standalone,needsInstall,supported] of cases){
  const ctx={navigator:{...device,serviceWorker:{}},window:{Notification:{},PushManager:{}},matchMedia:()=>({matches:standalone})};
  const result=vm.runInNewContext(source,ctx);
  assert.equal(result.appleNeedsInstall(),needsInstall);assert.equal(result.pushSupported(),supported);
  assert.match(result.appleInstallText,/16\.4/);assert.match(result.appleInstallText,/Adicionar à Tela de Início/);
 }
 const pwa=readFileSync(new URL('./pwa.js',import.meta.url),'utf8');assert.match(pwa,/Como instalar no iPhone\/iPad/);assert.match(pwa,/Abrir como App da Web/);
});


test('Edge Windows admite WNS sem abrir o servidor a destinos arbitrários',async()=>{
 const {validateSubscription,sendNotification}=await import('./vistoria-push-server.mjs');
 const keys={p256dh:Buffer.alloc(65,4).toString('base64url'),auth:Buffer.alloc(16,7).toString('base64url')};
 const win={endpoint:'https://wns2-by3p.notify.windows.com/?fixture=1',keys};
 assert.equal(validateSubscription(win).endpoint,win.endpoint);
 for(const endpoint of ['https://notify.windows.com.attacker.example/x','https://badnotify.windows.com/x','https://evil.example/x','http://wns2-by3p.notify.windows.com/x','https://wns2-by3p.notify.windows.com:444/x','https://user@wns2-by3p.notify.windows.com/x','https://127.0.0.1/x'])assert.throws(()=>validateSubscription({endpoint,keys}),/não autorizado/);
 let options;const send=async(s,p,o)=>{options=o;assert.equal(JSON.parse(p).kind,'vistoria-push-test');return {statusCode:201};};
 const vapid={subject:'https://vistoria-instrumentacao.vercel.app',publicKey:'fixture',privateKey:'fixture'};
 await sendNotification(win,{kind:'vistoria-push-test'},{vapid,send});assert.equal(options.headers['X-WNS-Type'],'wns/raw');assert.equal(options.headers['Content-Type'],'application/octet-stream');
 for(const host of ['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com']){const sub={endpoint:'https://'+host+'/fixture',keys};assert.equal(validateSubscription(sub).endpoint,sub.endpoint);await sendNotification(sub,{kind:'vistoria-push-test'},{vapid,send});assert.equal(options.headers,undefined);}
 assert.throws(()=>validateSubscription({...win,keys:{...keys,auth:'invalid'}}),/Chaves/);
});


test('solicitação no cabeçalho para todo aprovado sem inscrição confirmada neste aparelho',()=>{
 const ui=readFileSync(new URL('./google-drive-sync.js',import.meta.url),'utf8');const fn=ui.slice(ui.indexOf('    function headerNoticeMode('),ui.indexOf('    function paintHeaderNotice('));const ctx={};vm.runInNewContext(fn,ctx);const mode=ctx.headerNoticeMode;const pending={approved:true,confirmed:false,permission:'default',install:false,supported:true};
 assert.equal(mode(pending),'activate');assert.equal(mode({...pending,permission:'granted'}),'hidden');assert.equal(mode({...pending,permission:'granted',checked:true}),'activate');assert.equal(mode({...pending,permission:'granted',checked:true,online:false}),'hidden');assert.equal(mode({...pending,permission:'granted',confirmed:true}),'hidden');assert.equal(mode({...pending,approved:false}),'hidden');assert.equal(mode({...pending,permission:'denied',confirmed:true}),'blocked');assert.equal(mode({...pending,install:true,supported:false}),'install');assert.equal(mode({...pending,supported:false}),'unsupported');
 assert.match(ui,/headerApprovedToken=member\?\.status==='approved'\?token:''/);assert.match(ui,/noticeActive&&noticeConfirmedToken===accessToken/);assert.match(ui,/headerNoticeButton\.hidden=mode==='hidden'/);assert.match(ui,/header\.append\(headerNoticeButton\)/);assert.match(ui,/void noticeButton\.onclick\(\)/);assert.match(ui,/vistoria-weekly-account',\(\)=>\{headerApprovedToken=''/);
 const css=readFileSync(new URL('./cloud-dashboard.css',import.meta.url),'utf8');assert.match(css,/\.vn-enable-notices\[hidden\]\{display:none!important\}/);
});

test('lembrete das 15h30 mantém as duas áreas após revisão da estimativa na mesma semana',async()=>{
 const {drainPendingLaunchNotices}=await import('./leader-notices-server.mjs');
 const C=globalThis.VistoriaWeeklyCore,week='2026-12-07',now=new Date(week+'T18:30:03Z');
 const groups=['BV','DW'].map(unit=>({unit,planned:true,techs:[unit],items:[{os:unit+'01',description:'Teste',day:'SEGUNDA',tag:'PT',planned_minutes:120,total_minutes:0,technicians:[{minutes:0}]}]}));
 const bindings=groups.map(({unit})=>({week,unit,signature:C.directSignature(groups,unit)}));
 groups[0].items[0].planned_minutes=60;
 const transitions=Object.fromEntries(groups.map(({unit})=>[unit,{marker:'SEMANA '+week+' | PRONTA',signature:C.directSignature(groups,unit)}]));
 const notices=new Map();
 async function db(path,options){
  if(path.startsWith('vistoria_weekly_sheet_reference?'))return [{original_updated_at:now.toISOString(),original_payload:{source_id:'1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',groups,week_transitions:transitions}}];
  if(path.startsWith('vistoria_weekly_direct_binding?'))return bindings;
  if(path.startsWith('vistoria_weekly_direct_jobs?'))return [];
  if(path.startsWith('vistoria_members?'))return [{google_subject:'admin',status:'approved',role:'admin'}];
  if(path.startsWith('vistoria_leader_notices?on_conflict=')){const e=JSON.parse(options.body);if(notices.has(e.event_id))return [];notices.set(e.event_id,e.unit);return [e];}
  throw Error(path);
 }
 const run=()=>drainPendingLaunchNotices({now,db,vapid:null});
 assert.equal((await run()).created,2);assert.deepEqual([...notices.values()],['BV','DW']);
 assert.equal((await run()).created,0);
 notices.clear();transitions.BV.signature='desatualizada';await run();assert.deepEqual([...notices.values()],['DW']);
});

test('central de notificações mantém filtros principais e recolhe ferramentas secundárias sem remover controles',()=>{
 const ui=readFileSync(new URL('./google-drive-sync.js',import.meta.url),'utf8');
 assert.match(ui,/secondaryToolbar\.append\(reportsFilter,hoursFilter,leaderFilter,availabilityFilter\)/);
 assert.match(ui,/secondaryToolbar\.append\(snoozeFilter\)/);
 assert.match(ui,/noticeOptionsContent\.append\(secondaryToolbar,techLabel,personalAvailabilityHost,toolsPanel,maintenanceRadarPanel\)/);
 assert.match(ui,/search\.after\(noticeOptions\)/);
 assert.match(ui,/bell\.onclick=\(\)=>\{account\(\);resetNoticeGroups\(\);noticeOptions\.open=false/);
 assert.match(ui,/noticeOptionsActive\.hidden=!extraCategory&&!techFilter/);
 assert.match(ui,/#vn-dialog \.vn-toolbar\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
});
