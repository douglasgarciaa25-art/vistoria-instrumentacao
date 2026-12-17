import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('./pwa.js',import.meta.url),'utf8');
function setup({saveError=false,busy=false,autoActivate=true,activateElsewhere=false,cloudBusy=false}={}){
 const events=[],timers=new Map();let next=0,button=null;
 class Target{
  constructor(){this.handlers=new Map();this.state='installed';this.inert=false;this.style={};}
  addEventListener(n,fn){const set=this.handlers.get(n)||new Set();set.add(fn);this.handlers.set(n,set);}
  removeEventListener(n,fn){this.handlers.get(n)?.delete(fn);}
  emit(n){for(const fn of [...(this.handlers.get(n)||[])])fn();}
  setAttribute(){}
 }
 const old=new Target(),worker=new Target(),sw=new Target(),reg=new Target(),main=new Target();
 sw.controller=old;reg.waiting=worker;reg.update=async()=>{};sw.register=async()=>reg;
 worker.postMessage=()=>{events.push('activate');if(autoActivate){reg.waiting=null;worker.state='activated';sw.controller=worker;sw.emit('controllerchange');}};
 const nodes=new Map();const doc=new Target();
 doc.getElementById=id=>{if(!nodes.has(id))nodes.set(id,new Target());return nodes.get(id)};
 doc.querySelector=s=>s==='main'?main:{append:b=>{button=b}};doc.createElement=()=>new Target();
 doc.visibilityState='visible';
 const cloud={isSyncBusy:()=>cloudBusy,setUpdatePriority:value=>{events.push(value?'prioridade':'retomar');}};
 const ctx={...(cloudBusy?{window:{VistoriaGoogleDrive:cloud}}:{}),document:doc,navigator:{serviceWorker:sw,onLine:true},matchMedia:()=>({matches:false}),addEventListener(){},historyReady:true,busy,historyBusy:false,persistCurrent:async()=>{events.push('save');if(saveError)throw Error('Falha no armazenamento')},location:{reload(){events.push('reload')}},notify:m=>events.push(m),setTimeout:fn=>{timers.set(++next,fn);return next},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(source,ctx);
 return {events,timers,main,sw,reg,worker,finishCloud:()=>{cloudBusy=false;},click:async()=>{await new Promise(resolve=>setImmediate(resolve));assert.ok(button,'botão criado após registro');if(activateElsewhere){reg.waiting=null;worker.state='activated';sw.controller=worker;}const fn=[...button.handlers.get('click')][0];return fn()},button:()=>button};
}
test('salva antes de ativar e recarrega uma única vez',async()=>{const s=setup();await s.click();assert.deepEqual(s.events,['save','activate','reload']);});
test('falha de salvamento não ativa nem recarrega e desbloqueia botão',async()=>{const s=setup({saveError:true});await s.click();assert.deepEqual(s.events,['save','Falha no armazenamento']);assert.equal(s.button().disabled,false);assert.equal(s.main.inert,false);});
test('operação em andamento não força atualização',async()=>{const s=setup({busy:true});await s.click();assert.equal(s.events.length,1);assert.match(s.events[0],/operação em andamento/);});
test('atualização já ativada por outra aba salva antes de recarregar',async()=>{const s=setup({activateElsewhere:true});await s.click();assert.deepEqual(s.events,['save','reload']);});
test('timeout libera botão para nova tentativa sem descartar dados',async()=>{const s=setup({autoActivate:false});const pending=s.click();await new Promise(resolve=>setImmediate(resolve));assert.equal(s.timers.size,1);for(const cb of [...s.timers.values()])cb();await pending;assert.equal(s.button().disabled,false);assert.equal(s.main.inert,false);assert.ok(!s.events.includes('reload'));});
test('não há segundo botão de atualização',()=>{const e=readFileSync(new URL('./enhancements.js',import.meta.url),'utf8');assert.doesNotMatch(e,/applyUpdate|ACTIVATE_UPDATE|controllerchange/);assert.match(source,/action.id='vistoria-update'/);});


test('instalação fica visível abaixo do backup na aba Nuvem',()=>{
 const layout=readFileSync(new URL('./layout.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
 assert.match(layout,/storage\.append\(cloud,extras,install\)/);
 assert.doesNotMatch(layout,/extras\.append\(extrasTitle,backup,install\)/);
 assert.match(html,/id="installApp"[^>]*>Baixar \/ instalar aplicativo/);
});


test('atualização tem prioridade sobre a sincronização e salva antes de recarregar',async()=>{const s=setup({cloudBusy:true});const pending=s.click();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(s.events,['prioridade']);s.finishCloud();for(const cb of [...s.timers.values()])cb();await pending;assert.deepEqual(s.events,['prioridade','save','activate','reload']);});
test('sincronização cede nos limites seguros de cada registro',()=>{const cloud=readFileSync(new URL('./google-drive-sync.js',import.meta.url),'utf8');assert.match(cloud,/setUpdatePriority:value=>/);assert.match(cloud,/for \(const row of local\) \{\s*if\(appUpdatePriority(?:\|\|manualReportPriority)?\)return/);assert.match(cloud,/for\(const item of remote\)\{\s*if\(appUpdatePriority(?:\|\|manualReportPriority)?\)return/);});

test('versão vem do cache do service worker ativo sem número fixo no painel',()=>{
 const worker=readFileSync(new URL('./sw.js',import.meta.url),'utf8');
 assert.doesNotMatch(source,/Versão em uso: v\d+/);
 assert.match(source,/const worker=sw\.controller/);
 assert.match(source,/GET_VISTORIA_APP_VERSION/);
 assert.match(source,/sw\.controller!==worker/);
 assert.match(source,/Última verificação:/);
 assert.match(worker,/GET_VISTORIA_APP_VERSION/);
 assert.match(worker,/version:CACHE\.match/);
 const line=worker.split('\n').find(s=>s.includes('GET_VISTORIA_APP_VERSION'));
 const result=[];let listener;
 vm.runInNewContext(worker.split('\n')[0]+'\n'+line,{self:{addEventListener:(name,fn)=>{listener=fn;}}});
 listener({data:{type:'GET_VISTORIA_APP_VERSION'},ports:[{postMessage:m=>result.push(m.version)}]});
 assert.equal(result[0],worker.match(/vistoria-shell-(v\d+)-/)[1]);
});

test('abertura usa a cópia do aplicativo em falha temporária e preserva os erros de acesso',async()=>{
 const handlers=new Map(),stored=new Response('<html>Vistoria</html>');
 let status=503;
 const worker=readFileSync(new URL('./sw.js',import.meta.url),'utf8');
 vm.runInNewContext(worker,{
  self:{location:{origin:'https://app.test'},addEventListener:(name,handler)=>handlers.set(name,handler)},
  importScripts(){},URL,Response,
  caches:{match:async()=>stored.clone()},
  fetch:async()=>new Response(null,{status})
 });
 function navigate(path){
  let result;
  handlers.get('fetch')({request:{url:'https://app.test'+path,method:'GET',mode:'navigate'},respondWith(value){result=value}});
  return result;
 }
 assert.equal(await (await navigate('/')).text(),'<html>Vistoria</html>');
 status=403;
 assert.equal((await navigate('/index.html')).status,403);
 assert.equal(navigate('/api/weekly-sheet'),undefined);
 assert.equal(navigate('/relatorio-externo'),undefined);
});

test('shell ativo não mistura HTML ou JS de uma publicação nova',async()=>{
 const handlers=new Map(),snapshot=new Map([['/index.html',new Response('HTML instalado')],['/layout.js',new Response('JS instalado')]]);
 let network=0;
 const worker=readFileSync(new URL('./sw.js',import.meta.url),'utf8');
 vm.runInNewContext(worker,{
  self:{location:{origin:'https://app.test'},addEventListener:(n,f)=>handlers.set(n,f)},
  importScripts(){},URL,Response,
  caches:{match:async path=>snapshot.get(path)?.clone()},
  fetch:async()=>{network++;return new Response('publicação nova');}
 });
 function request(path,mode){let response;handlers.get('fetch')({request:{url:'https://app.test'+path,method:'GET',mode},respondWith(r){response=r;}});return response;}
 assert.equal(await (await request('/','navigate')).text(),'HTML instalado');
 assert.equal(await (await request('/layout.js','cors')).text(),'JS instalado');
 assert.equal(network,1);
 assert.equal(request('/api/weekly-v2','cors'),undefined);
});
test('atualização automática aguarda abertura, interação e sincronização',()=>{
 assert.match(source,/document\.readyState!=='complete'/);
 assert.match(source,/now-lastInteraction<20000/);
 assert.match(source,/!window\.VistoriaGoogleDrive\.isSyncBusy\(\)/);
 assert.match(source,/nextAutoAttempt=Date\.now\(\)\+60000/);
});

test('versão offline muda automaticamente quando um arquivo muda, sem incrementar v371',async()=>{
 const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {buildAppWorker}=await import('./app-worker-release.mjs');
 const root=await mkdtemp(join(tmpdir(),'vistoria-release-'));
 try{
  await writeFile(join(root,'sw.js'),"const CACHE='vistoria-shell-v371-test';\nconst FILES=['/','/index.html','/layout.js'];\n");
  await writeFile(join(root,'index.html'),'HTML');
  await writeFile(join(root,'layout.js'),'primeira versão');
  const a=await buildAppWorker(root),b=await buildAppWorker(root);
  assert.equal(a.revision,b.revision);
  assert.match(a.worker,new RegExp('-build-'+a.revision));
  await writeFile(join(root,'layout.js'),'segunda versão');
  const c=await buildAppWorker(root);
  assert.notEqual(a.revision,c.revision);
  assert.notEqual(a.worker,c.worker);
  await rm(join(root,'layout.js'));
  await assert.rejects(buildAppWorker(root));
 }finally{await rm(root,{recursive:true,force:true});}
});
