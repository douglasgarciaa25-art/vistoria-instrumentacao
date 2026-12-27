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
