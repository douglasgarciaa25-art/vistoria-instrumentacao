
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classification,matchesFinalizedPdf,syncFinalizedPdfShortcuts} from './finalized-pdf-index.mjs';
import {authorizedFinalizedCron,createFinalizedHandler} from './api/finalized-pdf-index.mjs';
const doc={meta:{finalizedAt:'2026-12-04T14:00:00Z',reportArea:'BV'},records:[{pointId:'test-point',status:'Corrigido',area:'BV',tag:'TESTE',photos:[]}]};
test('apenas finalizadas, semana ISO da finalização no horário de Brasília, área explícita',()=>{
 assert.deepEqual(classification(doc),{year:'2026',week:'Semana 49',unit:'BV',stamp:doc.meta.finalizedAt});
 assert.equal(classification({...doc,meta:{...doc.meta,finalizedAt:''}}),null);
 assert.equal(classification({...doc,records:[{status:'Pendente'}]}),null);
 assert.equal(classification({...doc,pending:{fields:{tag:'novo'}}}),null);
 assert.equal(classification({...doc,meta:{...doc.meta,reportArea:'outra'}}),null);
 assert.equal(classification({...doc,meta:{...doc.meta,reopenedAt:'2026-12-05T00:00:00Z'}}),null);
 assert.equal(classification({...doc,meta:{...doc.meta,finalizedAt:'2027-01-04T01:00:00Z'}}).week,'Semana 53');
 assert.equal(classification({...doc,meta:{...doc.meta,finalizedAt:'2027-01-04T03:00:00Z'}}).week,'Semana 01');
 assert.ok(matchesFinalizedPdf({document:structuredClone(doc)},doc));
 assert.equal(matchesFinalizedPdf({document:{...doc,records:[{...doc.records[0],tag:'DIFERENTE'}]}},doc),null);
});
test('worker reserva IDs persistentes e só cria/retira atalhos, preservando a origem',async()=>{
 const resources=new Map(),links=new Map(),control={id:1,scan_cursor:0,recheck_cursor:0},writes=[],hidden=[];let n=0,row={report_id:'report-test',revision:1,drive_file_id:'json-test',deleted_at:null,purged_at:null},current=doc;
 const db=async(path,opts)=>{const body=opts?.body?JSON.parse(opts.body):null;
  if(path.startsWith('vistoria_final_pdf_control?')){if(body)Object.assign(control,body);return [{...control}];}
  if(path.startsWith('vistoria_report_index?'))return [row];
  if(path.startsWith('vistoria_final_pdf_resources?')){if(opts?.method==='POST'){resources.set(body.resource_key,body);return [body];}const key=decodeURIComponent(path.split('resource_key=eq.')[1]);return resources.has(key)?[resources.get(key)]:[];}
  if(path.startsWith('vistoria_final_pdf_links?')){if(opts?.method==='POST'){links.set(body.report_id,body);return [];}if(path.includes('active=eq.true'))return [...links.values()].filter(x=>x.active);const id=decodeURIComponent(path.split('report_id=eq.')[1].split('&')[0]);if(opts?.method==='PATCH'){Object.assign(links.get(id),body);return [];}return links.has(id)?[links.get(id)]:[];}
  throw Error(path);
 };
 const options={existingFolders:{},db,root:async()=>'root_test',list:async()=>[{id:'pdf-test',mimeType:'application/pdf',size:'100',name:'Original.pdf',createdTime:'2026-12-04T15:00:00Z'}],readPdf:async()=>Buffer.from('fake'),parse:async()=>({id:'report-test',document:doc}),readReport:async()=>current,reserve:async()=>String(++n),write:async x=>writes.push(x),hide:async x=>hidden.push(x)};
 assert.equal((await syncFinalizedPdfShortcuts(options)).linked,1);
 assert.equal(n,5);assert.equal(writes.at(-1).target,'pdf-test');assert.equal(links.get('report-test').active,true);assert.equal(links.get('report-test').ready,true);
 assert.equal((await syncFinalizedPdfShortcuts(options)).linked,0);assert.equal(n,5);
 row={...row,revision:2};current={...doc,meta:{...doc.meta,finalizedAt:''}};
 assert.equal((await syncFinalizedPdfShortcuts(options)).removed,1);assert.equal(hidden[0].target,'pdf-test');assert.equal(links.get('report-test').active,false);assert.equal(writes.length,5);
 // Falha após reserva (e possivelmente após gravação): ID permanece conhecido e é reutilizado.
 row={...row,revision:3};current=doc;
 const interrupted={...options,write:async x=>{if(x.target)throw Error('Falha de rede');}};
 assert.equal((await syncFinalizedPdfShortcuts(interrupted)).failed,1);assert.equal(links.get('report-test').ready,false);assert.equal(n,5);
 assert.equal((await syncFinalizedPdfShortcuts(options)).linked,1);assert.equal(links.get('report-test').ready,true);assert.equal(n,5);
 row={...row,revision:4,deleted_at:'2026-12-04T20:00:00Z'};
 assert.equal((await syncFinalizedPdfShortcuts(options)).removed,1);assert.equal(links.get('report-test').active,false);
});
test('cron separado exige autorização e não executa lógica de vistoria',async()=>{
 const secret='test-only-'.repeat(5);let count=0,out;const handler=createFinalizedHandler({secret,sync:async()=>{count++;return {state:'ok'}}});const res={setHeader(){},status(s){out=s;return this},json(){return this}};
 await handler({method:'GET',headers:{}},res);assert.equal(out,403);assert.equal(count,0);
 assert.equal(authorizedFinalizedCron({method:'POST',headers:{authorization:'Bearer '+secret}},secret),false);
 await handler({method:'GET',headers:{authorization:'Bearer '+secret}},res);assert.equal(out,200);assert.equal(count,1);
 const v=JSON.parse(readFileSync('vercel.json','utf8'));
 assert.equal(v.builds.filter(b=>b.use==='@vercel/node').length,12);
 assert.equal(v.routes.find(x=>x.src==='/api/finalized-pdf-index').dest,'/api/team-trash-retention.mjs?pdfIndex=1');
 assert.match(readFileSync('api/team-trash-retention.mjs','utf8'),/if\(req\.query\?\.pdfIndex==='1'\).*return handler\(req,res\)/);
 const sql=readFileSync('finalized-pdf-index.sql','utf8');assert.match(sql,/enable row level security/);assert.doesNotMatch(sql,/alter table public\.vistoria_report_index|delete from/);
 const source=readFileSync('team-drive.mjs','utf8').split('/* Organizador de atalhos:')[1];assert.doesNotMatch(source,/method:'DELETE'/);assert.match(source,/f.mimeType!==SHORTCUT/);
});
