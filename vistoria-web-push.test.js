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
 assert.equal(f.shown.length,1);assert.equal(f.shown[0].icon,'/vistoria-icon-192.png');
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
