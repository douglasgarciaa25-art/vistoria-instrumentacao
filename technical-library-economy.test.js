import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./technical-library.js',import.meta.url),'utf8');
const worker=readFileSync(new URL('./sw.js',import.meta.url),'utf8');
function fixture(request){
 let subject='user-a',now=1000000;
 const window={VistoriaGoogleDrive:{weeklyOfflineSubject:()=>subject},VistoriaLibraryRequest:request};
 class Clock extends Date{static now(){return now;}}
 vm.runInNewContext(source.replace('window.VistoriaLibrary={mount,refresh,checkSync};','window.VistoriaLibrary={mount,refresh,checkSync,getCatalog};'),{window,navigator:{onLine:true},Date:Clock,Blob});
 return {library:window.VistoriaLibrary,subject:s=>{subject=s;},advance:n=>{now+=n;}};
}
const docs=Array.from({length:42},(_,i)=>({id:'manual-'+i,source:'shared',name:'manual '+i,size:100}));
test('42 cloud manuals with no offline copies are not a sync failure; only metadata is requested',async()=>{
 let calls=0;const f=fixture(async(...args)=>{assert.equal(args.length,0);calls++;return {json:async()=>({files:docs,teamVerified:true})};});
 const status=await f.library.checkSync();assert.equal(status.ok,true);assert.match(status.detail,/42 disponíveis sob demanda/);assert.equal(calls,1);
 await f.library.checkSync();assert.equal(calls,1);
});
test('catalog requests share in-flight work, expire and isolate accounts',async()=>{
 let calls=0;const f=fixture(async()=>{calls++;return {json:async()=>({files:docs,teamVerified:true})};});
 await Promise.all([f.library.getCatalog('user-a'),f.library.getCatalog('user-a')]);assert.equal(calls,1);
 f.advance(300001);await f.library.getCatalog('user-a');assert.equal(calls,2);
 f.subject('user-b');await f.library.getCatalog('user-b');assert.equal(calls,3);
});
test('catalog failures cool down; explicit refresh can retry',async()=>{
 let calls=0;const f=fixture(async()=>{calls++;throw Error('temporary failure');});
 await assert.rejects(f.library.getCatalog('user-a'));await assert.rejects(f.library.getCatalog('user-a'));assert.equal(calls,1);
 await assert.rejects(f.library.getCatalog('user-a',true));assert.equal(calls,2);
 f.advance(60001);await assert.rejects(f.library.getCatalog('user-a'));assert.equal(calls,3);
});
test('unconfirmed cloud catalog is still a sync fault',async()=>{
 const f=fixture(async()=>({json:async()=>({files:docs,teamVerified:false})}));assert.equal((await f.library.checkSync()).ok,false);
});
test('legacy worker event resolves without downloads and no bulk automatic trigger remains',async()=>{
 assert.doesNotMatch(source,/downloadOffline\(true\)|registerWorker|libAutoOffline/);
 assert.match(source,/window\.confirm\('Baixar todos/);
 const body=worker.slice(worker.indexOf('/* Biblioteca: downloads sob demanda'));
 let handled;vm.runInNewContext(body,{self:{addEventListener:(type,fn)=>{assert.equal(type,'sync');handled=fn;}},fetch:()=>{throw Error('unexpected network');}});
 let wait;handled({tag:'vistoria-library-offline',waitUntil:p=>{wait=p;}});await wait;
});

test('successful catalog refresh after upload tolerates missing optional text nodes and stays online',async()=>{
 class Element {
  constructor(){this.children=[];this.dataset={};this.style={};this.classList={add(){}};this.hidden=false;}
  setAttribute(){} append(...children){this.children.push(...children);} replaceChildren(...children){this.children=children;}
  querySelectorAll(){return [];} get options(){return this.children;}
 }
 const ids=[...source.matchAll(/id="(lib[^"]+)"/g)].map(m=>m[1]);
 const nodes=new Map(ids.map(id=>['#'+id,new Element()]));
 nodes.delete('#libOfflineCount');nodes.delete('#libResults');
 const root={hidden:false,querySelector:s=>nodes.get(s)||null,querySelectorAll:()=>[]};
 let catalog=docs;
 const window={VistoriaGoogleDrive:{weeklyOfflineSubject:()=>'user-a'},VistoriaLibraryRequest:async()=>({json:async()=>({files:catalog,teamVerified:true})})};
 const document={createElement:()=>new Element(),createElementNS:()=>new Element()};
 vm.runInNewContext(source.replace('window.VistoriaLibrary={mount,refresh,checkSync};','window.VistoriaLibrary={refresh,setHost(x){host=x;},state:()=>({loaded,offlineMode,count:files.length})};'),{window,document,navigator:{onLine:true},Blob,Date,clearTimeout(){},setTimeout(){},console});
 window.VistoriaLibrary.setHost(root);
 await window.VistoriaLibrary.refresh(true);
 assert.equal(window.VistoriaLibrary.state().count,42);
 const findEdit=node=>node.className==='lib-brand-edit'?node:(node.children||[]).map(findEdit).find(Boolean);
 const edit=findEdit(nodes.get('#libList'));assert.ok(edit,'Botão de edição visível para integrante conectado mesmo sem flag administrativa');assert.equal(edit.disabled,false);
 catalog=[...docs,{id:'new-manual',source:'shared',name:'Novo manual.pdf',size:100}];
 await window.VistoriaLibrary.refresh(true);
 assert.equal(window.VistoriaLibrary.state().count,43);
 assert.equal(window.VistoriaLibrary.state().offlineMode,false);
 assert.equal(nodes.get('#libCount').textContent,'43');
 assert.match(nodes.get('#libOfflineHeadline').textContent,/43 manuais offline/);
 // A different missing UI node must not invalidate an already received cloud catalog.
 nodes.delete('#libBrandFilter');
 await window.VistoriaLibrary.refresh(true);
 assert.equal(window.VistoriaLibrary.state().loaded,true);
 assert.equal(window.VistoriaLibrary.state().offlineMode,false);
 assert.match(nodes.get('#libStatus').textContent,/Catálogo recebido/);
});

test('cached catalog does not block online PDF preview or download; offline and permissions remain enforced',async()=>{
 const pdf=new Blob(['%PDF-1.7 test manual'],{type:'application/pdf'});
 const manual={id:'manual-n1500-j',name:'NOVUS N1500 V23X_J.pdf',source:'shared',mimeType:'application/pdf',size:pdf.size,storage:'import'};
 const pending={...manual,id:'pending-manual',source:'pending'};
 let subject='user-a',requests=0,previews=0,downloads=0;
 const navigator={onLine:true};
 const cache=new Map([[JSON.stringify([subject,'catalog']),{expires:Date.now()+1000000,docs:[manual]}]]);
 const window={VistoriaGoogleDrive:{weeklyOfflineSubject:()=>subject},VistoriaLibraryRequest:async(...args)=>{if(!args.length)throw Error('catalog temporarily unavailable');requests++;assert.equal(args[2],'?id='+manual.id);return {blob:async()=>pdf};}};
 class Element {
  constructor(){this.children=[];this.dataset={};this.style={};this.classList={add(){}};this.hidden=false;}
  setAttribute(){} append(...children){this.children.push(...children);} replaceChildren(...children){this.children=children;}
  querySelectorAll(){return [];} querySelector(){return null;} closest(){return null;} get options(){return this.children;}
  click(){downloads++;} remove(){}
 }
 const nodes=new Map([...source.matchAll(/id="(lib[^"]+)"/g)].map(m=>['#'+m[1],new Element()]));
 const root={hidden:false,querySelector:s=>nodes.get(s)||null,querySelectorAll:()=>[]};
 const document={createElement:()=>new Element(),createElementNS:()=>new Element(),body:new Element()};
 const instrumented=source
 .replace("const localGet=k=>localOp('readonly',s=>s.get(k));","const localGet=async k=>cache.get(k);")
 .replace("const localPut=(k,v)=>localOp('readwrite',s=>s.put(v,k));","const localPut=async(k,v)=>cache.set(k,v);")
 .replace('window.VistoriaLibrary={mount,refresh,checkSync};','window.VistoriaLibrary={refresh,canOpenFile,openFile,setHost(x){host=x;},state:()=>({offlineMode,viewMode}),paint};');
 vm.runInNewContext(instrumented,{window,document,navigator,cache,Blob,Date,clearTimeout(){},setTimeout(){},console,URL:{createObjectURL:()=> 'blob:manual',revokeObjectURL(){}},previewGeneratedPdf:async(b,n,options)=>{assert.equal(b.size,pdf.size);assert.equal(n,manual.name);assert.equal(options.library,true);previews++;}});
 const lib=window.VistoriaLibrary;lib.setHost(root);await lib.refresh(true);
 assert.equal(lib.state().offlineMode,true);assert.equal(lib.state().viewMode,'all');
 const findEdit=node=>node.className==='lib-brand-edit'?node:(node.children||[]).map(findEdit).find(Boolean);
 assert.equal(findEdit(nodes.get('#libList')).disabled,false,'Cache local ainda permite editar com sessão online');
 navigator.onLine=false;lib.paint();assert.equal(findEdit(nodes.get('#libList')).disabled,true,'Sem internet o lápis permanece visível, mas desativado');navigator.onLine=true;lib.paint();
 function findText(node,label){if(node.textContent===label)return node;for(const child of node.children||[]){const found=findText(child,label);if(found)return found;}}
 const preview=findText(nodes.get('#libList'),'Visualizar PDF');const download=findText(nodes.get('#libList'),'Baixar PDF');
 assert.ok(preview);assert.equal(preview.disabled,false);assert.equal(download.disabled,false);
 assert.equal(lib.canOpenFile(pending),false);
 navigator.onLine=false;assert.equal(lib.canOpenFile(manual),false);
 navigator.onLine=true;await preview.onclick();assert.equal(previews,1);assert.equal(requests,1);
 navigator.onLine=false;assert.equal(lib.canOpenFile(manual),true);await download.onclick();assert.equal(downloads,1);assert.equal(requests,1);
 subject='user-b';assert.equal(lib.canOpenFile(manual),false);await lib.openFile(manual,preview,true);assert.equal(previews,1);
});


test('manufacturer display names keep original group identity and validate input',()=>{
 const window={VistoriaGoogleDrive:{weeklyOfflineSubject:()=> 'admin'}};
 vm.runInNewContext(source.replace('window.VistoriaLibrary={mount,refresh,checkSync};','window.VistoriaLibrary={brandLabel,brand,validBrandLabel,apply(rows){brandAliases=readBrandAliases(rows);}};'),{window,navigator:{onLine:true},Date,Map});
 const lib=window.VistoriaLibrary;
 assert.equal(lib.brandLabel('Magcom'),'Magcon');
 const manual={name:'Manual.pdf',manufacturer:'Magcom',id:'original'};
 assert.equal(lib.brand(manual),'Magcom');
 lib.apply([{brand_key:'Magcom',display_name:'Magcon Instrumentos'}]);
 assert.equal(lib.brandLabel('Magcom'),'Magcon Instrumentos');
 assert.equal(lib.brand(manual),'Magcom');
 assert.equal(manual.id,'original');
 assert.equal(lib.validBrandLabel(''),false);
 assert.equal(lib.validBrandLabel('Todos'),false);
 assert.equal(lib.validBrandLabel('a'.repeat(61)),false);
 assert.equal(lib.validBrandLabel('Magcon'),true);
});
test('rename requires a session with online team access and duplicate names are blocked',async()=>{
 let calls=0,prompt='NOVUS',message='',subject='admin';
 const window={prompt:()=>prompt,VistoriaGoogleDrive:{weeklyOfflineSubject:()=>subject},VistoriaLibraryRequest:async(method,payload)=>{calls++;assert.equal(method,'POST');assert.equal(payload.brandKey,'Magcom');assert.equal(payload.displayName,'Magcon Instrumentos');return {json:async()=>({brand_key:'Magcom',display_name:'Magcon Instrumentos'})};}};
 const patched=source.replace('window.VistoriaLibrary={mount,refresh,checkSync};','window.VistoriaLibrary={renameBrand,brandLabel,setup(admin){canRenameBrand=admin;account=subjectNow();files=[{manufacturer:"Magcom"},{manufacturer:"NOVUS"}];},msg:()=>brandLabel("Magcom")};');
 // Inject status, paint, refresh in the test scope without contacting the production API.
 vm.runInNewContext(patched.replace('window.VistoriaLibrary={renameBrand','status=m=>capture(m);paint=()=>{};refresh=async()=>{};window.VistoriaLibrary={renameBrand'),{window,navigator:{onLine:true},Date,Map,capture:m=>{message=m;}});
 const lib=window.VistoriaLibrary;lib.setup(false);subject='';await lib.renameBrand('Magcom');assert.equal(calls,0);
 subject='technician';lib.setup(false);await lib.renameBrand('Magcom');assert.equal(calls,0);assert.match(message,/Já existe/);
 prompt='Magcon Instrumentos';await lib.renameBrand('Magcom');assert.equal(calls,1);assert.equal(lib.msg(),'Magcon Instrumentos');assert.match(message,/Nome atualizado/);
});
test('shared rename accepts approved technicians and administrators, rejects outsiders and invalid labels',async()=>{
 const server=readFileSync(new URL('./technical-library-server.mjs',import.meta.url),'utf8');
 let member=null,writes=0;
 const context={approvedMember:async()=>member,teamDb:async(path,options)=>{assert.match(path,/vistoria_library_brand_alias\?on_conflict=brand_key/);writes++;return [JSON.parse(options.body)];},Date,console};
 const stub=server.replace(/^import .*;$/gm,'').replace('export default async function handler','async function handler');
 vm.runInNewContext(stub,context);
 const invoke=async body=>{const result={status:null,body:null};const res={setHeader(){},status(n){result.status=n;return this;},json(v){result.body=v;return this;}};await context.handler({method:'POST',body},res);return result;};
 const rename={action:'rename-brand',brandKey:'Magcom',displayName:'Magcon'};
 assert.equal((await invoke(rename)).status,403);assert.equal(writes,0);
 member={role:'technician',status:'approved'};assert.equal((await invoke(rename)).status,200);assert.equal(writes,1);
 member={role:'admin',status:'approved'};assert.equal((await invoke(rename)).body.display_name,'Magcon');assert.equal(writes,2);
 assert.equal((await invoke({...rename,displayName:'Todos'})).status,400);assert.equal(writes,2);
});
