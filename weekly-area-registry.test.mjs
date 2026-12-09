import test from 'node:test';
import assert from 'node:assert/strict';
import {areaSpec,areaRequests,provisionArea} from './weekly-area-provision.mjs';
import {registeredAreaSpecs,registeredWriteIds,registeredGroup} from './weekly-area-registry.mjs';
import {googleAdapter} from './weekly-fast-sync.mjs';
import './weekly-v2-core.js';
const C=globalThis.VistoriaWeeklyCore,week='2026-12-07',spec=areaSpec('DW Elétrica',['João','Maria']),ids={planned:1000000,corrective:1000001};
const requests=areaRequests(spec,ids,week),tabs=requests.slice(0,2).map(r=>({properties:r.addSheet.properties}));
const groups=[true,false].map(planned=>({name:planned?spec.planned:spec.corrective,unit:spec.unit,planned,techs:spec.names,items:[],read_only:false}));
test('cadastro de área acentuada, sem nomes reservados ou equipe duplicada',()=>{
 assert.equal(spec.unit,'DW ELÉTRICA');
 for(const name of ['BV','DW','ALL','TODAS','OUTROS','CONSTRUCTOR',"x'!"])assert.throws(()=>areaSpec(name,['João']));
 assert.throws(()=>areaSpec('DW Elétrica',['João','Joao']));
});
test('abas criadas atomicamente antes das fórmulas, sem alterar nenhuma aba existente',()=>{
 assert.equal(requests[0].addSheet.properties.title,spec.planned);
 assert.equal(requests[1].addSheet.properties.title,spec.corrective);
 for(const {updateCells:x} of requests.filter(r=>r.updateCells)){
  assert.equal(x.rows.length,x.range.endRowIndex-x.range.startRowIndex);
  assert.ok(x.rows.every(row=>row.values.length===x.range.endColumnIndex-x.range.startColumnIndex));
  assert.ok(Object.values(ids).includes(x.range.sheetId));
 }
 assert.ok(requests.some(r=>r.mergeCells?.range.startRowIndex===28));
});
test('escrita nova exige par exato e não libera aba avulsa ou somente leitura',()=>{
 assert.equal(registeredAreaSpecs(tabs)[spec.unit].true[0],ids.planned);
 assert.equal(registeredAreaSpecs(tabs.slice(0,1))[spec.unit],undefined);
 assert.deepEqual([...registeredWriteIds(tabs)],Object.values(ids));
 assert.ok(registeredGroup(groups,spec.unit));
 assert.equal(registeredGroup([groups[0],{...groups[1],read_only:true}],spec.unit),false);
});
test('adaptador bloqueia ID que não pertence a par registrado',async()=>{
 const source='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';let writes=0;
 const adapter=googleAdapter(async suffix=>{if(suffix===':batchUpdate'){writes++;return {}}return {sheets:tabs};});
 const write=sheetId=>({updateCells:{range:{sheetId,startRowIndex:2,endRowIndex:3,startColumnIndex:6,endColumnIndex:7},rows:[{values:[{userEnteredValue:{numberValue:.5}}]}],fields:'userEnteredValue'}});
 await adapter.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id:source,requests:[write(ids.planned)]});
 await assert.rejects(adapter.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id:source,requests:[write(999999)]}),/não cadastrada/);
 assert.equal(writes,1);
});
for(const mode of ['success','duplicate','locked','noedit','refreshfail','bindingfail'])test('provisionamento: '+mode,async()=>{
 let writes=0,finish=0,binding=null,shared=null,refreshes=0;
 const db=async(path,opts)=>{
  if(path.startsWith('rpc/')){finish++;return []}
  if(path.startsWith('vistoria_weekly_fast_control'))return mode==='locked'?[]:[{id:1}];
  if(path.startsWith('vistoria_weekly_sheet_reference'))return [{original_payload:{groups,week_transitions:{[spec.unit]:{marker:'SEMANA '+week+' | PRONTA'}}}}];
  if(path.startsWith('vistoria_weekly_direct_binding')){if(opts?.method==='POST'){if(mode==='bindingfail')throw Error('mock');binding=JSON.parse(opts.body);return []}return binding?[binding]:[];}
  if(path.startsWith('vistoria_shared_areas')){if(opts?.method==='POST'){shared=JSON.parse(opts.body);return []}return shared?[shared]:[];}
  throw Error('Consulta inesperada '+path);
 };
 const request=async suffix=>{if(suffix===':batchUpdate'){writes++;return {}}return {sheets:[{properties:{sheetId:5,title:'Horários',gridProperties:{rowCount:1441}}},...(mode==='duplicate'?[{properties:{sheetId:7,title:'Programadas Área DW ELETRICA',gridProperties:{rowCount:500}}}]:[])]}};
 const run=()=>provisionArea({name:'DW Elétrica',technicians:spec.names,week,actor:'admin'},{db,request,canEdit:async()=>mode!=='noedit',refresh:async()=>{refreshes++;if(mode==='refreshfail')throw Error('mock');return {summary:[{tab:spec.planned},{tab:spec.corrective}]}},now:()=>new Date('2026-12-09T12:00:00Z')});
 if(['success','refreshfail','bindingfail'].includes(mode)){
  const result=await run();assert.equal(result.ok,true);
  if(mode==='success'){assert.equal(result.read_only,false);assert.equal(result.bound,true);assert.equal(result.shared,true);assert.equal(refreshes,2);assert.equal(binding.signature,C.directSignature(groups,spec.unit));}else assert.equal(result.read_only,true);
 }else await assert.rejects(run());
 assert.equal(writes,['success','refreshfail','bindingfail'].includes(mode)?1:0);
 assert.equal(finish,mode==='locked'?0:1);
});