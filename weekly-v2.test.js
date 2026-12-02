import test from 'node:test';
import assert from 'node:assert/strict';
import './weekly-v2-core.js';
import {makeHandler} from './api/weekly-v2.mjs';
const C=globalThis.VistoriaWeeklyCore,w='2026-11-30';
test('semana ISO e planilha: cabeçalhos reais, vírgula decimal e dia programado',()=>{const [p]=C.parsePlan('Ordem\tTxtDesc.Oper.\tProgramação\tLoc.instalação\tHH\n900001\tTeste\tTERÇA\tFL05-MC4500\t2,5',w);assert.equal(p.planned_minutes,150);assert.equal(p.scheduled,'2026-12-01');assert.equal(p.area,'MC4500');assert.equal(C.monday('2026-12-06'),w);});
test('importação não aceita HH negativos, datas fora da semana ou duplicidade',()=>{for(const line of ['1;x;SEGUNDA;A;-2','1;x;2026-12-07;A;2','1;x;SEGUNDA;A;2\n1;x;SEGUNDA;A;2'])assert.throws(()=>C.parsePlan('OS;Descrição;Programação;TAG;HH\n'+line,w))});
test('HH noturno, pausas e limite',()=>{assert.equal(C.duration('19:00','07:00',30).minutes,690);assert.throws(()=>C.duration('07:00','21:00',0));assert.throws(()=>C.duration('07:00','08:00',60));});
test('métricas não duplicam planejado com dois técnicos',()=>{const m=C.metrics([{id:'1',planned_minutes:120}],[{plan_id:'1',minutes:60,status:'Concluída'},{plan_id:'1',minutes:60,status:'Concluída'},{minutes:30}]);assert.deepEqual([m.planned,m.programmed,m.emergency,m.done],[120,120,30,1])});
async function invoke(handler,method,body={}){const out={};await handler({method,body,query:{week:w},headers:{}},{setHeader(){},status(s){out.status=s;return this},json(b){out.body=b;return this}});return out}
const tech={google_subject:'testsubject',email:'test@example.invalid',technician_name:'Edriel',role:'technician'};
test('acesso não aprovado e importação por técnico são bloqueados',async()=>{assert.equal((await invoke(makeHandler({auth:async()=>null}), 'GET')).status,403);assert.equal((await invoke(makeHandler({auth:async()=>tech}), 'POST',{week:w,action:'import',csv:'x'})).status,403)});
test('apontamento usa identidade autenticada e minutos calculados, não os dados forjados pelo cliente',async()=>{let payload;const db=async(path,opts)=>{if(path.startsWith('vistoria_weekly_sheet_reference?'))return [{payload:{source_id:'1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',roster:{edriel:['A','Eletricista']}}}];if(path.startsWith('rpc/')){payload=JSON.parse(opts.body).p;return {id:payload.id}};throw Error('unexpected')};const r=await invoke(makeHandler({auth:async()=>tech,db}), 'POST',{action:'log',week:w,id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',date:w,os:'1',description:'Teste',tag:'FL05-MC4500',shift:'D',specialty:'Instrumentista',start:'19:00',end:'07:00',pause:30,status:'Concluída',technician:'Outra pessoa',minutes:999});assert.equal(r.status,200);assert.equal(payload.technician,'Edriel');assert.equal(payload.shift,'A');assert.equal(payload.specialty,'Eletricista');assert.equal(payload.end_min-payload.start_min-payload.pause_minutes,690);assert.equal(payload.minutes,undefined)});

import {runRosterImmediate,rosterAdapter,syncWeeklyRoster,planRosterRemoval,pairedRosterTargets} from './weekly-roster-server.mjs';
const rosterTestId='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const rosterSheetId='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
const rosterFixture=()=>{
 let header=['Ordem','TxtDesc.Oper.','Programação','Loc.instalação','HH Estimado','Executado','Teste A','','','Teste B','','','Total','Teste A','Teste B','Dias'];
 const job={id:rosterTestId,unit:'BV',planned:true,operation:'remove',old_name:'Teste A',expected_techs:['Teste A','Teste B']};
 const writes=[],states=[];let refreshed=0;
 const tools={
  mcp__Google_Drive__get_spreadsheet_metadata:async()=>({result:{sheets:[{properties:{sheetId:0,title:'Programadas Instrumentação BV',gridProperties:{columnCount:16,rowCount:4}}}]}}),
  mcp__Google_Drive__get_spreadsheet_range:async({range})=>({result:{values:range==='A2:P2'?[header.slice()]:range==='M3:M4'?[['=SUM(I3;L3)'],['=SUM(I4;L4)']]:[]}}),
  mcp__Google_Drive__get_spreadsheet_cells:async()=>({result:{sheets:[{properties:{sheetId:0},data:[]}]}}),
  mcp__Google_Drive__batch_update_spreadsheet:async({requests})=>{writes.push(...requests);header[6]='[INATIVO] Teste A';}
 };
 const db=async(path,opts)=>{if(path.startsWith('vistoria_weekly_roster_jobs?state='))return [job];if(path.startsWith('vistoria_weekly_direct_jobs?'))return [];if(opts?.method==='PATCH'){states.push(JSON.parse(opts.body).state);return [{id:job.id}];}throw Error('unexpected');};
 return {tools,db,job,writes,states,refresh:async()=>{refreshed++},refreshed:()=>refreshed};
};
test('remoção imediata arquiva apenas cabeçalho e colunas, preservando HH',async()=>{const f=rosterFixture();const result=await syncWeeklyRoster(f.tools,f.refresh,f.db,rosterTestId);assert.equal(result.rosterSynced,1);assert.deepEqual(f.states,['synced']);assert.equal(f.refreshed(),1);assert.ok(f.writes.some(r=>r.updateDimensionProperties?.properties.hiddenByUser));assert.ok(f.writes.every(r=>r.updateDimensionProperties||r.updateCells?.start.rowIndex===1));});
test('equipe alterada antes da operação vira conflito sem escrita',async()=>{const f=rosterFixture();f.job.expected_techs=['Outro','Teste A'];const result=await syncWeeklyRoster(f.tools,f.refresh,f.db,rosterTestId);assert.equal(result.rosterConflicts.length,1);assert.equal(f.writes.length,0);assert.deepEqual(f.states,['conflict']);});
test('lease ausente mantém fila e não acessa Google',async()=>{let google=0;const result=await runRosterImmediate(rosterTestId,{db:async()=>[],canEdit:async()=>{google++;return true;}});assert.equal(result.state,'pending');assert.equal(google,0);});
test('modo probe verifica acesso sem executar alterações',async()=>{let runs=0,reads=0,finished;const result=await runRosterImmediate(rosterTestId,{db:async(path,opts)=>{if(path.startsWith('rpc/')){finished=JSON.parse(opts.body);return true;}return [{mode:'probe'}]},canEdit:async()=>true,request:async()=>{reads++;return {}},run:async()=>{runs++;throw Error('não pode executar')},leaseId:()=>rosterTestId});assert.equal(result.state,'pending');assert.equal(runs,0);assert.equal(reads,1);assert.equal(finished.p_status,'probe_ok');});
test('sem autorização central a solicitação permanece pendente',async()=>{let finished;const result=await runRosterImmediate(rosterTestId,{db:async(path,opts)=>{if(path.startsWith('rpc/')){finished=JSON.parse(opts.body);return true;}return [{mode:'active'}]},canEdit:async()=>false,run:async()=>assert.fail('escrita proibida')});assert.equal(result.state,'pending');assert.equal(finished.p_status,'error');});
test('adapter rejeita fonte e aba fora do escopo, permite leitura de fórmulas',async()=>{let calls=[];const a=rosterAdapter(async(s,o)=>{calls.push([s,o]);return {};});await assert.rejects(a.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id:'outro',requests:[]}));await assert.rejects(a.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id:rosterSheetId,requests:[{updateCells:{start:{sheetId:123},rows:[]}}]}));await a.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id:rosterSheetId,sheet_name:'Programadas Instrumentação BV',range:'M3:M4',value_render_option:'FORMULA'});assert.ok(calls[0][0].endsWith('FORMULA'));});

test('exclusão elimina apenas HH do técnico e reabre OS sem outras horas',()=>{
 const row=(other=false)=>['9001','Teste','Segunda','TAG',2,'SIM','07:00','08:00','01:00',other?'08:00':'',other?'09:00':'',other?'01:00':'00:00'];
 const start={formattedValue:'07:00',userEnteredValue:{numberValue:7/24},note:'original'},end={formattedValue:'08:00',userEnteredValue:{numberValue:8/24}};
 const status={formattedValue:'SIM',userEnteredValue:{stringValue:'SIM'},dataValidation:{condition:{type:'ONE_OF_LIST',values:[{userEnteredValue:'SIM'},{userEnteredValue:'NÃO'}]}}};
 const p=planRosterRemoval({sheetId:0,first:6,old:0,names:['Teste A','Teste B'],rows:[row(),row(true)],oldCells:[[start,end],[start,end]],statusCells:[[status],[status]],planned:true,jobId:rosterTestId});
 assert.deepEqual(p.changed,[3,4]);assert.deepEqual(p.reset,[3]);assert.equal(p.requests.length,3);
 assert.equal(p.requests[0].updateCells.rows[0].values[0].userEnteredValue,undefined);
 assert.ok(p.requests[0].updateCells.rows[0].values[0].note.includes('original'));
 assert.equal(p.requests[1].updateCells.rows[0].values[0].userEnteredValue.stringValue,'NÃO');
 assert.equal(p.requests[2].updateCells.range.startColumnIndex,6);
});
test('exclusão rejeita leitura incompleta ou horas protegidas por fórmula',()=>{
 const input={sheetId:0,first:6,old:0,names:['Teste A'],rows:[['1','Teste','','',1,'SIM','07:00','08:00','01:00']],oldCells:[[]],statusCells:[],planned:true,jobId:rosterTestId};
 assert.throws(()=>planRosterRemoval(input));
 input.oldCells=[[{formattedValue:'07:00',userEnteredValue:{formulaValue:'=A1'}},{formattedValue:'08:00',userEnteredValue:{numberValue:8/24}}]];
 assert.throws(()=>planRosterRemoval(input));
});

test('painel gerencial e PDF omitem técnicos inativos, mantendo alinhamento e cores',()=>{const m={metrics:[{label:'HH Realizado',value:'17:00'}],daily:{names:['Douglas','[INATIVO] Alenir','Michael'],rows:[{day:'SEGUNDA',cells:[{value:'8:00',color:'#000001'},{value:'0:00',color:'#000002'},{value:'9:00',color:'#000003'}]}]},weekend:{names:['Douglas','Alenir','Michael'],rows:[{day:'SÁBADO',cells:[{value:'1:00'},{value:'0:00'},{value:'2:00'}]}]}};const result=C.activeManager(m,['Douglas','Michael']);assert.deepEqual(result.daily.names,['Douglas','Michael']);assert.deepEqual(result.daily.rows[0].cells,[m.daily.rows[0].cells[0],m.daily.rows[0].cells[2]]);assert.deepEqual(result.weekend.names,['Douglas','Michael']);assert.equal(result.weekend.rows[0].cells[1].value,'2:00');assert.deepEqual(result.metrics,m.metrics);assert.equal(m.daily.names.length,3);assert.deepEqual(C.activeManager(m).daily.names,['Douglas','Michael']);assert.deepEqual(C.activeManager(m,[]).daily.names,[]);});

test('equipe compartilhada mantém escopo BV e não inventa exclusão em aba sem o técnico',()=>{
 const groups=[{unit:'BV',planned:true,techs:['Douglas','Alenir']},{unit:'BV',planned:false,techs:['Urias','Douglas']},{unit:'DW',planned:false,techs:['Alenir']}];
 const remove=pairedRosterTargets(groups,'BV',true,'remove','Alenir','');assert.deepEqual(remove.map(t=>t.operation),['remove','noop']);
 const add=pairedRosterTargets(groups,'BV',true,'add','','Novo');assert.deepEqual(add.map(t=>t.operation),['add','add']);
 const replace=pairedRosterTargets(groups,'BV',true,'replace','Alenir','Novo');assert.deepEqual(replace.map(t=>t.operation),['replace','add']);
 assert.deepEqual(remove[1].expected_techs,['Urias','Douglas']);assert.throws(()=>pairedRosterTargets(groups.slice(0,1),'BV',true,'add','','Novo'));
});
test('exclusão conjunta valida ambas as abas antes de gravar, com um lote único',async()=>{
 const make=bad=>{
  const f=rosterFixture(),header=['Ordem','TxtDesc.Oper.','Programação','Loc.instalação','HH','Teste A','','','Teste B','','','Total'];
  f.job.expected_techs=[{planned:true,operation:'remove',old_name:'Teste A',new_name:'',expected_techs:['Teste A','Teste B']},{planned:false,operation:'remove',old_name:'Teste A',new_name:'',expected_techs:bad?['Outro','Teste B']:['Teste A','Teste B']}];
  const meta=f.tools.mcp__Google_Drive__get_spreadsheet_metadata,range=f.tools.mcp__Google_Drive__get_spreadsheet_range,write=f.tools.mcp__Google_Drive__batch_update_spreadsheet;
  let batches=0;
  f.tools.mcp__Google_Drive__get_spreadsheet_metadata=async()=>{const r=await meta();r.result.sheets.push({properties:{sheetId:2093958954,title:'Corretivas Instrumentação BV',gridProperties:{columnCount:12,rowCount:4}}});return r;};
  f.tools.mcp__Google_Drive__get_spreadsheet_range=async x=>x.sheet_name.startsWith('Corretivas')?{result:{values:x.range==='A2:L2'?[header.slice()]:x.range==='L3:L4'?[['=SUM(H3;K3)'],['=SUM(H4;K4)']]:[]}}:range(x);
  f.tools.mcp__Google_Drive__batch_update_spreadsheet=async x=>{batches++;await write(x);header[5]='[INATIVO] Teste A';};
  return {...f,batches:()=>batches};
 };
 const ok=make(false),r=await syncWeeklyRoster(ok.tools,ok.refresh,ok.db,rosterTestId);assert.equal(r.rosterSynced,1);assert.equal(ok.batches(),1);assert.ok(ok.writes.some(x=>x.updateDimensionProperties?.range.sheetId===2093958954));
 const bad=make(true),c=await syncWeeklyRoster(bad.tools,bad.refresh,bad.db,rosterTestId);assert.equal(c.rosterConflicts.length,1);assert.equal(bad.batches(),0);
});

test('indicadores de equipe seguem o painel e não confundem ausência de HH pessoal com pendência',()=>{
 const items=Array.from({length:43},(_,i)=>({executed:i<30?'SIM':'NÃO',total_minutes:i<29?240:i===29?1020:0,technicians:[{name:'Douglas',minutes:i<5?480:0}]}));
 const metrics=Array.from({length:10},()=>({value:''}));metrics[1].value='43';metrics[2].value='30';metrics[3].value='133:00';
 const g={planned:true,items,manager:{metrics}};
 assert.deepEqual(C.directTeamSummary(g),{count:43,done:30,minutes:7980,remaining:13,mismatch:false,source:'manager'});
 assert.equal(C.directTeamDone(items[8],true),true);
 assert.equal(items.filter(x=>x.technicians[0].minutes>0).length,5);
 assert.equal(items.reduce((n,x)=>n+x.technicians[0].minutes,0),2400);
 metrics[2].value='29';assert.equal(C.directTeamSummary(g).mismatch,true);assert.equal(C.directTeamSummary(g).remaining,14);
 assert.deepEqual(C.directTeamSummary({planned:false,items:[{total_minutes:60},{total_minutes:0}]}),{count:2,done:1,minutes:60,remaining:1,mismatch:false,source:'rows'});
 assert.equal(C.directTeamDone({executed:'NÃO',total_minutes:60},true),false);
 assert.equal(C.directTeamDone({executed:' sim ',total_minutes:0},true),true);
});

test('layout compacto: preenchimento principal sem gestão ou históricos, foco exclusivo ao lançar',async()=>{
 const {readFileSync}=await import('node:fs');const source=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');
 const html=source.slice(source.indexOf('view.innerHTML=')+15,source.indexOf('`;',source.indexOf('view.innerHTML=')));
 const field=html.slice(html.indexOf('data-wd-panel="activities"'),html.indexOf('data-wd-panel="indicators"'));
 const manager=html.slice(html.indexOf('data-wd-panel="indicators"'),html.indexOf('data-wd-panel="jobs"'));
 const jobs=html.slice(html.indexOf('data-wd-panel="jobs"'));
 for(const id of ['wdSearch','wdForm','wdStart','wdEnd','wdSave','wdCancel','wdNew','wdAdvancedFilters'])assert.ok(field.includes('id="'+id+'"'),id);
 for(const id of ['wdTeam','wdPersonalActivity','wdRosterHistory']){assert.ok(!field.includes('id="'+id+'"'));assert.ok(manager.includes('<details id="'+id+'"'));}
 assert.ok(jobs.includes('<details id="wdJobHistory" hidden>'));
 assert.match(source,/unitJobs\.filter\(j=>j\.state!=='synced'\)/);
 assert.match(source,/rosterJobs\.filter\(j=>j\.state!=='synced'\)/);
 assert.match(source,/wdFormFocus\(true\);\$\('wdForm'\)\.scrollIntoView/);
 assert.match(source,/wdFormFocus\(false\);\$\('wdForm'\)\.hidden=true/);
 assert.match(source,/\.wd-filling>:not\(#wdForm\)\{display:none!important\}/);
 const ids=[...html.matchAll(/id="([^"]+)"/g)].map(x=>x[1]);assert.equal(ids.length,new Set(ids).size);
});

import {areaName,validArea,validTeam,buildAreaRequests,planAreaMutation,changeWeeklyArea,syncWeeklyArea} from './weekly-area-server.mjs';
import {discoverAreaTabs,areaSpecs} from './weekly-fast-sync.mjs';
test('novas áreas usam par de abas vazio, com equipe própria e fórmulas de HH',()=>{
 const req=buildAreaRequests('METALURGIA',['Técnico A','Técnico B'],[999001,999002]);
 assert.equal(req[0].addSheet.properties.title,'Programadas Instrumentação METALURGIA');
 assert.equal(req[1].addSheet.properties.title,'Corretivas Instrumentação METALURGIA');
 assert.ok(req.every(r=>!r.deleteSheet&&!r.duplicateSheet&&!r.copyPaste));
 const names=req.filter(r=>r.updateCells?.start?.rowIndex===1&&r.updateCells.start.columnIndex===0);
 assert.equal(names.length,2);
 for(const r of names){const h=r.updateCells.rows[0].values.map(v=>v.userEnteredValue.stringValue);assert.ok(h.includes('Técnico A'));assert.ok(h.includes('Técnico B'));assert.ok(h.includes('Total'));}
 assert.ok(req.some(r=>r.repeatCell?.cell?.userEnteredValue?.formulaValue?.startsWith('=SUM(')));
 assert.equal(areaName('  lixiviação '),'LIXIVIACAO');assert.equal(validArea('BV'),false);assert.equal(validTeam(['José','Jose']),false);
 assert.throws(()=>buildAreaRequests('DW',['Teste'],[1,2]));
});
test('renomeação e arquivamento preservam IDs, dados e abas originais',()=>{
 const sheets=[...buildAreaRequests('METALURGIA',['Técnico A'],[999001,999002]).slice(0,2).map(r=>({properties:r.addSheet.properties})),{properties:{sheetId:0,title:'Programadas Instrumentação BV',gridProperties:{rowCount:2003,columnCount:40}}}];
 assert.deepEqual(areaSpecs(sheets).METALURGIA.true,[999001,'Programadas Instrumentação METALURGIA']);
 const rename=planAreaMutation(sheets,'rename','METALURGIA','METAL',[],[999001,999002]);assert.equal(rename.length,2);assert.ok(rename.every(r=>r.updateSheetProperties.fields==='title'));
 const archive=planAreaMutation(sheets,'archive','METALURGIA','',[],[999001,999002]);assert.ok(archive.every(r=>r.updateSheetProperties.fields==='hidden'&&r.updateSheetProperties.properties.hidden));
 assert.throws(()=>planAreaMutation(sheets,'archive','BV','',[],[]));
 assert.throws(()=>planAreaMutation(sheets,'create','METALURGIA','',['Teste'],[123,124]));
 assert.equal(discoverAreaTabs(sheets.slice(0,1)).length,0);
});
test('área nova aceita equipe inicial, somente administrador e sem marcar sincronização prematura',async()=>{
 const source='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
 const body={id,operation:'create',unit:'METALURGIA',technicians:['Técnico A','Técnico B']};
 let saved,seq=999000;
 const db=async(path,opt)=>{if(path.startsWith('vistoria_weekly_area_jobs?'))return [];if(path.startsWith('vistoria_weekly_sheet_reference?'))return [{original_payload:{source_id:source,groups:[]}}];if(path==='vistoria_weekly_area_jobs'){saved=JSON.parse(opt.body);return null;}throw Error('unexpected '+path);};
 const deny=await changeWeeklyArea(body,{role:'technician'},{db});assert.equal(deny.code,403);
 const ok=await changeWeeklyArea(body,{role:'admin',google_subject:'admin'},{db,makeId:()=>++seq,run:async()=>({state:'pending'})});
 assert.equal(ok.code,200);assert.equal(ok.body.state,'pending');assert.deepEqual(saved.technicians,body.technicians);assert.deepEqual(saved.sheet_ids,[999001,999002]);
});
test('trabalhador confirma as duas abas e a referência, reexecução não duplica',async()=>{
 const source='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',sheet_ids=[999001,999002];
 let job={id,operation:'create',unit:'METALURGIA',new_unit:'',technicians:['Técnico A'],sheet_ids},sheets=[],writes=0,finished=0,groups=[];
 const db=async(path,opt)=>{if(opt?.method==='PATCH'){finished++;return [{id}];}if(path.startsWith('vistoria_weekly_area_jobs?'))return [job];if(path.startsWith('vistoria_weekly_sheet_reference?'))return [{original_payload:{source_id:source,groups}}];throw Error('unexpected '+path);};
 const tools={mcp__Google_Drive__get_spreadsheet_metadata:async()=>({result:{spreadsheetId:source,sheets}}),mcp__Google_Drive__batch_update_spreadsheet:async({requests})=>{writes++;sheets=requests.filter(r=>r.addSheet).map(r=>({properties:r.addSheet.properties}));return {result:{}};}};
 const refresh=async()=>{groups=[true,false].map((planned,i)=>({unit:'METALURGIA',planned,sheet_id:sheet_ids[i],read_only:false}));};
 assert.equal((await syncWeeklyArea(tools,db,refresh,id)).state,'synced');assert.equal(writes,1);assert.equal(finished,1);
 assert.equal((await syncWeeklyArea(tools,db,refresh,id)).state,'synced');assert.equal(writes,1);
 await assert.rejects(()=>syncWeeklyArea(tools,db,async()=>{groups=[];},id),/não foram confirmadas/);
});
test('novas áreas aceitam alterações de equipe em ambos os pares',()=>{
 const groups=[true,false].map((planned,i)=>({unit:'METALURGIA',planned,sheet_id:999001+i,techs:['Técnico A'],items:[]}));
 const targets=pairedRosterTargets(groups,'METALURGIA',true,'add','','Técnico B');
 assert.equal(targets.length,2);assert.deepEqual(targets.map(t=>t.sheet_id),[999001,999002]);assert.ok(targets.every(t=>t.operation==='add'));
});
