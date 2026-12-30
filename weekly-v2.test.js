import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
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

import {runRosterImmediate,rosterAdapter,syncWeeklyRoster,planRosterRemoval,pairedRosterTargets,rosterReconcileTargets,planRosterStructure} from './weekly-roster-server.mjs';
const rosterTestId='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const rosterSheetId='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
const rosterFixture=()=>{
 const initial=['Ordem','TxtDesc.Oper.','Programação','Loc.instalação','HH Estimado','Executada','Teste A','','','Teste B','','','Total','Teste A','Teste B','Dias'];
 const job={id:rosterTestId,unit:'BV',planned:true,operation:'remove',old_name:'Teste A',expected_techs:['Teste A','Teste B']};
 const writes=[],states=[];let refreshed=0,done=false;
 const before=[[],initial,...[3,4].map(r=>['1','Teste','SEGUNDA','TAG',1,'NÃO','','','=IF(COUNT(G'+r+':H'+r+')<2;0;MOD(H'+r+'-G'+r+';1))','','','=IF(COUNT(J'+r+':K'+r+')<2;0;MOD(K'+r+'-J'+r+';1))','=SUM(I'+r+';L'+r+')'])];
 const tools={
  mcp__Google_Drive__get_spreadsheet_metadata:async()=>({result:{sheets:[{properties:{sheetId:0,title:'Programadas Instrumentação BV',gridProperties:{columnCount:done?12:16,rowCount:4}}}]}}),
  mcp__Google_Drive__get_spreadsheet_range:async({range})=>({result:{values:range==='A2:P2'?[initial.slice()]:range==='A2:L2'?[['Ordem','TxtDesc.Oper.','Programação','Loc.instalação','HH Estimado','Executada','Teste B','','','Total','Teste B','Dias']]:range==='M3:M4'?[['=SUM(I3;L3)'],['=SUM(I4;L4)']]:range==='A1:P4'?before:range==='J3:J3'?[['=SUM(I3)']]:range==='A3:M4'?before.slice(2):[]}}),
  mcp__Google_Drive__get_spreadsheet_cells:async()=>({result:{sheets:[{properties:{sheetId:0},data:[]}]}}),
  mcp__Google_Drive__batch_update_spreadsheet:async({requests})=>{writes.push(...requests);done=true;}
 };
 const db=async(path,opts)=>{if(path.startsWith('vistoria_weekly_roster_jobs?state='))return [job];if(path.startsWith('vistoria_weekly_direct_jobs?'))return [];if(opts?.method==='PATCH'){states.push(JSON.parse(opts.body).state);return [{id:job.id}];}throw Error('unexpected');};
 return {tools,db,job,writes,states,refresh:async()=>{refreshed++},refreshed:()=>refreshed};
};
test('remoção imediata exclui três colunas HH e uma gerencial, preservando o primeiro indicador',async()=>{const f=rosterFixture();const result=await syncWeeklyRoster(f.tools,f.refresh,f.db,rosterTestId);assert.equal(result.rosterSynced,1);assert.deepEqual(f.states,['synced']);assert.equal(f.refreshed(),1);assert.deepEqual(f.writes.filter(r=>r.deleteDimension).map(r=>[r.deleteDimension.range.startIndex,r.deleteDimension.range.endIndex]),[[14,15],[6,9]]);assert.ok(!f.writes.some(r=>r.updateDimensionProperties?.properties.hiddenByUser));});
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
  const f=rosterFixture(),header=['Ordem','TxtDesc.Oper.','Programação','Loc.instalação','HH','Teste A','','','Teste B','','','Total'];let done=false,batches=0;
  const formulas=[[],header,...[3,4].map(r=>['1','Teste','SEGUNDA','TAG',1,'','','=IF(COUNT(F'+r+':G'+r+')<2;0;MOD(G'+r+'-F'+r+';1))','','','=IF(COUNT(I'+r+':J'+r+')<2;0;MOD(J'+r+'-I'+r+';1))','=SUM(H'+r+';K'+r+')'])];
  f.job.expected_techs=[{planned:true,operation:'remove',old_name:'Teste A',new_name:'',expected_techs:['Teste A','Teste B']},{planned:false,operation:'remove',old_name:'Teste A',new_name:'',expected_techs:bad?['Outro','Teste B']:['Teste A','Teste B']}];
  const meta=f.tools.mcp__Google_Drive__get_spreadsheet_metadata,range=f.tools.mcp__Google_Drive__get_spreadsheet_range,write=f.tools.mcp__Google_Drive__batch_update_spreadsheet;
  f.tools.mcp__Google_Drive__get_spreadsheet_metadata=async()=>{const r=await meta();r.result.sheets.push({properties:{sheetId:2093958954,title:'Corretivas Instrumentação BV',gridProperties:{columnCount:done?9:12,rowCount:4}}});return r;};
  f.tools.mcp__Google_Drive__get_spreadsheet_range=async x=>x.sheet_name.startsWith('Corretivas')?{result:{values:x.range==='A2:L2'?[header.slice()]:x.range==='A2:I2'?[['Ordem','TxtDesc.Oper.','Programação','Loc.instalação','HH','Teste B','','','Total']]:x.range==='L3:L4'?[['=SUM(H3;K3)'],['=SUM(H4;K4)']]:x.range==='A1:L4'?formulas:x.range==='A3:L4'?formulas.slice(2):x.range==='I3:I3'?[['=SUM(H3)']]:[]}}:range(x);
  f.tools.mcp__Google_Drive__batch_update_spreadsheet=async x=>{batches++;await write(x);done=true;};
  return {...f,batches:()=>batches};
 };
 const ok=make(false),r=await syncWeeklyRoster(ok.tools,ok.refresh,ok.db,rosterTestId);assert.equal(r.rosterSynced,1);assert.equal(ok.batches(),1);assert.ok(ok.writes.some(x=>x.deleteDimension?.range.sheetId===2093958954));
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
 metrics[2].value='29';assert.equal(C.directTeamSummary(g).mismatch,true);assert.equal(C.directTeamSummary(g).remaining,13);assert.equal(C.directTeamSummary(g).source,'rows');
 assert.deepEqual(C.directTeamSummary({planned:false,items:[{total_minutes:60},{total_minutes:0}]}),{count:2,done:1,minutes:60,remaining:1,mismatch:false,source:'rows'});
 assert.equal(C.directTeamDone({executed:'NÃO',total_minutes:60},true),false);
 assert.equal(C.directTeamDone({executed:' sim ',total_minutes:0},true),false);
 assert.equal(C.directTeamDone({executed:'SIM',total_minutes:0,team_total_minutes:60},true),true);
 assert.equal(C.directTeamDone({executed:'SIM',total_minutes:60,team_total_minutes:0},true),false);
 for(const invalid of [null,undefined,-1,NaN,Infinity,'invalid'])assert.equal(C.directTeamDone({executed:'SIM',total_minutes:invalid},true),false);
});

test('regressão OS 40558172: SIM residual com zero HH nunca conclui nem infla painel',()=>{
 const items=[{os:'40558172',executed:'SIM',planned_minutes:480,total_minutes:0,team_total_minutes:0},{os:'ok',executed:'SIM',total_minutes:480}];
 const metrics=Array.from({length:10},()=>({value:''}));metrics[1].value='2';metrics[2].value='2';metrics[3].value='8:00';
 assert.equal(C.directTeamDone(items[0],true),false);
 assert.deepEqual(C.directTeamSummary({planned:true,items,manager:{metrics}}),{count:2,done:1,minutes:480,remaining:1,mismatch:true,source:'rows'});
 const ui=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');assert.match(ui,/Aguardando apontamento de horas/);assert.match(ui,/v.state==='match'\|\|!v.actual/);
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
 assert.match(source,/wdSendPending=jobs\.filter\(j=>j\.state!=='synced'\)/);
 assert.match(source,/wdSendHistory=jobs\.filter\(j=>j\.state==='synced'\)/);
 assert.match(source,/const jobs=\(direct\?\.jobs\|\|\[\]\)\.filter\(j=>j\.unit===unit\)/);
 assert.match(source,/rosterJobs\.filter\(j=>j\.state!=='synced'\)/);
 assert.match(source,/wdFormFocus\(true\);\$\('wdForm'\)\.scrollIntoView/);
 assert.match(source,/wdFormFocus\(false\);\$\('wdForm'\)\.hidden=true/);
 assert.match(source,/\.wd-filling>:not\(#wdForm\)\{display:none!important\}/);
 const ids=[...html.matchAll(/id="([^"]+)"/g)].map(x=>x[1]);assert.equal(ids.length,new Set(ids).size);
});


test('painéis BV e DW: mantém todos os dez valores originais mesmo com rótulo final DW alterado',async()=>{
 const {nativeManager}=await import('./weekly-fast-sync.mjs');
 const labels=['Total programado HH','Quantidade de ordens programadas','Ordens concluídas','HH Realizado','Não Programado N° Ordens','Não Programado HH','Aderência à programação','Utilização padrão','Disponível padrão','Aderência ao HH Programado'];
 const fixtures=[['BV',['170,00','32','0','0:00','0','1:00','0,00%','93,92%','181,00','0,00%']],['DW',['124,00','20','0','0:00','0','1:00','0,00%','100,00%','124,00','0,00%']]];
 for(const [unit,expected] of fixtures){
  const v=Array.from({length:35},()=>Array(34).fill(''));v[0][22]='Utilização Padrão';v[1][22]='Técnico';v[1][23]='Dias';v[2][23]='SEGUNDA';
  labels.forEach((l,i)=>{v[7+i*2][22]=unit==='DW'&&i===9?',':l;v[8+i*2][22]=expected[i];});
  const tools={mcp__Google_Drive__get_spreadsheet_cells:async()=>({result:{sheets:[]}})};
  const m=await nativeManager(tools,'fixture','Programadas Instrumentação '+unit,v,21);
  assert.deepEqual(m.metrics.map(x=>x.value),expected);assert.equal(m.metrics[9].label,labels[9]);
  v[7][22]='rótulo incorreto';assert.equal(await nativeManager(tools,'fixture','Programadas Instrumentação '+unit,v,21),null);
 }
});


test('consulta DW de equipe usa máscara válida sem espaços e erro 400 indica etapa',async()=>{
 const calls=[];const a=rosterAdapter(async(s,o)=>{calls.push([s,o]);return {};});
 await a.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id:rosterSheetId,include_conditional_format_rules:false});
 assert.ok(!new URLSearchParams(calls[0][0].slice(1)).get('fields').includes('conditionalFormats'));
 await a.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id:rosterSheetId,ranges:["'Programadas Instrumentação DW'!M3:N57","'Programadas Instrumentação DW'!F3:F57"]});
 const q=new URLSearchParams(calls[1][0].slice(1));
 assert.equal(q.getAll('ranges').length,2);
 assert.equal(q.get('fields'),'sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(formattedValue,userEnteredValue,note,dataValidation,effectiveValue))))');
 const bad=rosterAdapter(async()=>{throw Error('Google Planilhas: 400');});
 await assert.rejects(bad.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id:rosterSheetId,ranges:["'Corretivas Instrumentação DW'!O3:P57"]}),/400 · leitura de células/);
});
test('controle da equipe não exige confirmação manual da semana',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');
 assert.ok(source.includes("finally{directBusy=false;const blocked=(direct?.rosterBusy||[]).includes($('wdUnit').value);$('wdTeamSave').disabled=blocked;$('wdBind').disabled=blocked;}"));
});
test('rejeição 400 atômica finaliza como conflito, falha após escrita preserva fila',async()=>{
 const bad=rosterFixture();bad.tools.mcp__Google_Drive__batch_update_spreadsheet=async()=>{throw Error('Google Planilhas: 400 · gravação em lote');};
 const r=await syncWeeklyRoster(bad.tools,bad.refresh,bad.db,rosterTestId);
 assert.equal(r.rosterConflicts.length,1);assert.deepEqual(bad.states,['conflict']);
 const written=rosterFixture();
 await assert.rejects(syncWeeklyRoster(written.tools,async()=>{throw Error('Google Planilhas: 400');},written.db,rosterTestId));
 assert.deepEqual(written.states,[]);
});

test('erro 400 em leitura combinada da DW repete somente leituras individuais, preservando notas e validações',async()=>{
 const ranges=["'Programadas Instrumentação DW'!J3:K57","'Programadas Instrumentação DW'!F3:F57"],calls=[];
 const a=rosterAdapter(async(s,o)=>{
  const q=new URLSearchParams(s.slice(1)),rs=q.getAll('ranges');calls.push({rs,method:o?.method||'GET'});
  if(rs.length===2)throw Error('Google Planilhas: 400');
  const startColumn=rs[0]===ranges[0]?9:5;
  return {sheets:[{properties:{sheetId:1184093932,title:'Programadas Instrumentação DW'},data:[{startRow:2,startColumn,rowData:[{values:[{note:'auditoria',dataValidation:{condition:{type:'ONE_OF_LIST'}}}]}]}]}]};
 });
 const r=await a.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id:rosterSheetId,ranges});
 assert.deepEqual(calls.map(x=>x.rs),[ranges,[ranges[0]],[ranges[1]]]);
 assert.ok(calls.every(x=>x.method==='GET'));
 assert.deepEqual(r.result.sheets[0].data.map(d=>d.startColumn),[9,5]);
 assert.equal(r.result.sheets[0].data[0].rowData[0].values[0].note,'auditoria');
});

test('reconciliação automática mantém Programadas como referência e corrige apenas Corretivas',()=>{
 const groups=[{unit:'BV',planned:true,techs:['Roger','Gabriel','Michael']},{unit:'BV',planned:false,techs:['Urias','Roger','Michael','Gabriel']},{unit:'DW',planned:true,techs:['Alenir','Urias','Alexandre']},{unit:'DW',planned:false,techs:['Urias','Alexandre']}];
 const a=rosterReconcileTargets(groups,'BV');assert.equal(a.operation,'remove');assert.equal(a.old_name,'Urias');assert.equal(a.expected_techs[1].operation,'noop');assert.equal(a.planned,false);
 const b=rosterReconcileTargets(groups,'DW');assert.equal(b.operation,'add');assert.equal(b.new_name,'Alenir');
 assert.equal(rosterReconcileTargets([{unit:'BV',planned:true,techs:['Roger','Gabriel']},{unit:'BV',planned:false,techs:['Gabriel','Roger']}],'BV'),null);
 assert.equal(rosterReconcileTargets([{unit:'BV',planned:true,techs:[]},{unit:'BV',planned:false,techs:['Roger']}],'BV'),null);
});

import {createHandler as makeFastHandler,retryPendingRoster} from './api/weekly-fast-sync.mjs';
test('fila de equipe é retomada sob a trava rápida, sem escrita no modo probe',async()=>{
 for(const mode of ['active','probe']){
  const calls=[],lease='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
  const db=async(path,opts)=>{if(path.includes('fast_acquire')){calls.push('acquire');return {mode,lease};}if(path.includes('fast_finish')){calls.push('finish');assert.equal(JSON.parse(opts.body).p_lease,lease);return true;}throw Error('unexpected');};
  const handler=makeFastHandler({db,canEdit:async()=>true,run:async({readOnly})=>{calls.push('hours');assert.equal(readOnly,mode==='probe');return {synced:0,conflicts:[],readOnly};},retryRoster:async(d)=>{assert.equal(d,db);calls.push('roster');return {rosterSynced:1,rosterConflicts:[]};}});
  const out={};await handler({method:'POST',headers:{authorization:'Bearer '+'a'.repeat(64)}},{setHeader(){},status(s){out.status=s;return this},json(b){out.body=b;return this}});
  assert.equal(out.status,200);assert.deepEqual(calls,mode==='active'?['acquire','hours','roster','finish']:['acquire','hours','finish']);assert.equal(out.body.rosterSynced,mode==='active'?1:0);
 }
});
test('retomada da equipe pula unidade com apontamento pendente e processa a próxima',async()=>{
 const db=async(path)=>path.startsWith('vistoria_weekly_roster_jobs?')?[{id:'first',unit:'BV'},{id:'second',unit:'DW'}]:path.includes('unit=eq.BV')?[{id:'hour'}]:[];
 let id;const result=await retryPendingRoster(db,async(tools,refresh,d,job)=>{assert.equal(d,db);id=job;return {rosterSynced:1,rosterConflicts:[]};});
 assert.equal(id,'second');assert.equal(result.rosterSynced,1);
});

test('semana corrente é determinada no horário de Brasília, sem confirmação manual',async()=>{const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs');assert.equal(currentProgrammingWeek(new Date('2026-12-07T02:59:59Z')),'2026-11-30');assert.equal(currentProgrammingWeek(new Date('2026-12-07T03:00:00Z')),'2026-12-07');const {readFileSync}=await import('node:fs');const ui=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');assert.ok(ui.includes("$('wdBind').hidden=true;"));assert.ok(ui.includes('signature:direct.signatures[g.unit]'));});

import {runHoursImmediate} from './weekly-fast-sync.mjs';
test('apontamento imediato usa a trava compartilhada e retorna confirmação real',async()=>{const calls=[];const db=async(path,opts)=>{if(path.startsWith('vistoria_weekly_fast_control?')){calls.push('lease');assert.ok(path.includes('mode=eq.active'));return [{id:1}];}if(path.startsWith('rpc/')){calls.push('finish');assert.equal(JSON.parse(opts.body).p_lease,rosterTestId);return true;}if(path.startsWith('vistoria_weekly_direct_jobs?'))return [{state:'synced'}];throw Error('unexpected');};const out=await runHoursImmediate(rosterTestId,{db,leaseId:()=>rosterTestId,canEdit:async()=>true,run:async({jobId})=>{calls.push('write');assert.equal(jobId,rosterTestId);return {synced:1,conflicts:[]};}});assert.equal(out.state,'synced');assert.deepEqual(calls,['lease','write','finish']);});
test('sem trava de horas não escreve nem perde o envio',async()=>{let writes=0;const out=await runHoursImmediate(rosterTestId,{db:async p=>p.startsWith('vistoria_weekly_fast_control?')?[]:[{state:'pending'}],canEdit:async()=>{writes++;return true;},run:async()=>{writes++;}});assert.equal(out.state,'pending');assert.equal(writes,0);});
test('retentativa de horas exige o dono autenticado e não duplica o registro',async()=>{let id;const db=async p=>p.startsWith('vistoria_weekly_sheet_reference?')?[]:p.includes('actor=eq.testsubject')?[{id:rosterTestId,state:'pending'}]:[];const result=await invoke(makeHandler({auth:async()=>tech,db,hoursSync:async j=>{id=j;return {state:'synced'};}}),'POST',{action:'direct-retry',week:w,id:rosterTestId});assert.equal(result.body.state,'synced');assert.equal(id,rosterTestId);});

test('revalidação automática preserva ID, horários e identidade exata da OS',()=>{const item={os:'20181137',description:'INSPEÇÃO AREA GEOLOGIA',day:'QUARTA',tag:'FL05-MC1065',technicians:[{name:'Douglas',start:'',end:''}]};const b={id:rosterTestId,unit:'BV',planned:true,row_key:C.directRowKey(item),start:'08:00',end:'16:00',signature:'antiga',executed:true};const fresh={current_week:w,signatures:{BV:'nova'},groups:[{unit:'BV',planned:true,own_tech:'Douglas',items:[item]}]};assert.deepEqual(C.rebaseDirectSubmission(b,fresh,w,'Douglas'),{...b,signature:'nova'});assert.throws(()=>C.rebaseDirectSubmission(b,{...fresh,rosterBusy:['BV']},w,'Douglas'));assert.throws(()=>C.rebaseDirectSubmission(b,fresh,w,'Outro'));item.technicians[0].start='07:00';assert.throws(()=>C.rebaseDirectSubmission(b,fresh,w,'Douglas'));item.technicians[0].start='';item.day='QUINTA';assert.throws(()=>C.rebaseDirectSubmission(b,fresh,w,'Douglas'));});

test('alerta de HH compara total da equipe com planejado e não confunde falta de referência com zero',()=>{assert.deepEqual(C.plannedVariance(480,600),{planned:480,actual:600,difference:120,state:'excess'});assert.equal(C.plannedVariance(480,360).state,'short');assert.equal(C.plannedVariance(480,480).state,'match');assert.equal(C.plannedVariance(null,60),null);assert.equal(C.plannedVariance(480,null),null);assert.equal(C.plannedVariance(0,60).difference,60);});

test('seleção de técnico: autorização de HH independente do papel de administrador',()=>{assert.equal(C.chooseDirectTechnician('Douglas',['Douglas','Roger'],'Roger',false),null);assert.equal(C.chooseDirectTechnician('Douglas',['Douglas','Roger'],'Roger',true),'Roger');assert.equal(C.chooseDirectTechnician('Douglas',['Douglas','Roger'],'Douglas',false),'Douglas');assert.equal(C.chooseDirectTechnician('Douglas',['Douglas','Roger'],'Urias',true),null);});
test('revalidação de exclusão preserva identidade e horários anteriores',()=>{const x={os:'1',description:'Teste',day:'SEGUNDA',tag:'TAG',technicians:[{name:'Roger',start:'08:00',end:'10:00'}]};const b={technician:'Roger',unit:'BV',planned:true,reset:true,row_key:C.directRowKey(x),previous_start:'08:00',previous_end:'10:00'};const fresh={current_week:w,signatures:{BV:'nova'},groups:[{unit:'BV',planned:true,own_tech:'Douglas',techs:['Roger','Douglas'],items:[x]}]};assert.equal(C.rebaseDirectSubmission(b,fresh,w,'Roger').signature,'nova');x.technicians[0].end='11:00';assert.throws(()=>C.rebaseDirectSubmission(b,fresh,w,'Roger'));});

test('vistoria opcional dentro do lançamento, antes de salvar horas, com rascunho e retorno',()=>{const ui=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');const form=ui.slice(ui.indexOf('id="wdForm"'),ui.indexOf('id="wdCreatingRows"'));assert.ok(form.includes('id="wdOpenVistoria"'));assert.ok(form.indexOf('id="wdTechnician"')<form.indexOf('id="wdOpenVistoria"'));assert.ok(form.indexOf('id="wdOpenVistoria"')<form.indexOf('id="wdStart"'));assert.ok(ui.includes('await createVistoriaFromWeekly(offer)'));assert.ok(ui.includes('rowKey:directSelected?C.directRowKey(directSelected)'));assert.ok(ui.includes('directForm(x||null,d.newCorrective,d.technician)'));assert.ok(ui.includes("['wdStart','wdEnd','wdOs','wdTag','wdDesc','wdNewDay']"));assert.ok(ui.includes("JSON.stringify(directEdit)!==JSON.stringify(d.edit)"));assert.ok(!ui.includes('weeklyVistoriaOffer'));});
test('criação a partir do apontamento preserva a vistoria anterior e preenche apenas os dados previstos',async()=>{
 const src=readFileSync(new URL('./history.js',import.meta.url),'utf8');
 const fn=src.slice(src.indexOf('async function createVistoriaFromWeekly('),src.indexOf("$('newReport').onclick=createNew"));
 const calls=[],fields=Object.fromEntries(['workOrder','pointWorkOrder','tag','objective','author','reportArea','area','date'].map(id=>[id,{value:'anterior',dispatchEvent(){}}]));
 let fail=false,selectedMode=null,existingRows=[];
 const ctx={vistoriaCanonicalAreaName:v=>({BV:'BV INTS',DW:'DW INTS'}[v]||v),db:{transaction:()=>({objectStore:()=>({getAll:()=>existingRows})})},requestResult:async x=>x,weeklyLocalInspectionMatches:(rows,os)=>rows.filter(r=>r.os===os),window:{VistoriaSetWeeklyInspectionMode:mode=>{selectedMode=mode;}},activeReportId:'new-report',weeklyVistoriaReturn:null,updateWeeklyVistoriaReturn(){},notify:msg=>calls.push(msg),guarded:async action=>{try{await action()}catch{}},persistCurrent:async()=>{calls.push('persist');if(fail)throw Error('Falha')},blankReport:()=>{calls.push('blank');Object.values(fields).forEach(f=>f.value='')},$:id=>fields[id],render:()=>calls.push('render'),document:{querySelector:()=>({click:()=>calls.push('open')})},Event:class{}};
 vm.runInNewContext(fn,ctx);
 fail=true;
 assert.equal(await ctx.createVistoriaFromWeekly({os:'123',tag:'TAG-A',description:'Descrição',technician:'Roger'}),false);
 assert.equal(fields.tag.value,'anterior');
 assert.ok(!calls.includes('blank'));
 fail=false;calls.length=0;
 assert.equal(await ctx.createVistoriaFromWeekly({os:'123',tag:'TAG-A',description:'Descrição',technician:'Roger',area:'BV',date:'2026-12-02',planned:true,inspectionMode:'routine',draft:{technician:'Roger',values:{wdStart:'07:00'}}}),true);
 assert.deepEqual(calls.slice(0,5),['persist','blank','render','persist','open']);
 assert.deepEqual(Object.values(fields).map(f=>f.value),['123','123','TAG-A','Descrição','Roger','BV INTS','BV INTS','2026-12-02']);
 assert.equal(selectedMode,true);
 assert.equal(ctx.weeklyVistoriaReturn.draft.values.wdStart,'07:00');
 assert.equal(await ctx.createVistoriaFromWeekly({os:'321',tag:'TAG-B',description:'Corretiva',technician:'Edriel',area:'DW',date:'2026-12-03',planned:false,inspectionMode:'corrective'}),true);
 assert.equal(selectedMode,false);
 assert.equal(fields.area.value,'DW INTS');assert.equal(fields.date.value,'2026-12-03');
 assert.equal(await ctx.createVistoriaFromWeekly({os:'123'}),false);
 existingRows=[{os:'123'}];calls.length=0;assert.equal(await ctx.createVistoriaFromWeekly({os:'123',tag:'TAG-A',description:'Descrição',technician:'Roger'}),false);assert.ok(!calls.includes('blank'));
});

test('membro aprovado recebe horários dos profissionais ativos de BV/DW, sem acesso administrativo adicional',async()=>{
 const group={unit:'BV',planned:true,techs:['Edriel','Roger','[INATIVO] Ex'],manager:{private:true},items:[{os:'1',description:'Teste',tag:'TAG',day:'SEGUNDA',planned_minutes:120,total_minutes:60,technicians:[{name:'Edriel',minutes:0},{name:'Roger',start:'08:00',end:'09:00',minutes:60},{name:'[INATIVO] Ex',minutes:0}]}]};
 const db=async p=>p.includes('select=original_payload')?[{original_payload:{source_id:'1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',groups:[group]}}]:[];
 const r=await invoke(makeHandler({auth:async()=>tech,db}),'GET');
 assert.equal(r.status,200);assert.equal(r.body.member.admin,false);
 assert.deepEqual(r.body.direct.groups[0].items[0].technicians.map(t=>t.name),['Edriel','Roger']);
 assert.deepEqual(r.body.direct.groups[0].manager,{});
 assert.equal(r.body.direct.groups[0].items[0].total_minutes,0);
 assert.equal(r.body.direct.groups[0].items[0].team_total_minutes,60);
});
test('lançamento delegado mantém ator autenticado e rejeita nome inexistente ou inativo',async()=>{
 const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs');
 const week=currentProgrammingWeek(),group={unit:'BV',planned:true,techs:['Edriel','Roger','[INATIVO] Ex'],items:[{os:'1',description:'Teste',tag:'TAG',day:'SEGUNDA',planned_minutes:120,technicians:[{name:'Edriel',start:'',end:''},{name:'Roger',start:'',end:''}]}]};
 const signature=C.directSignature([group],'BV');let job;
 const db=async(p,o)=>{if(p.includes('select=original_payload'))return [{original_payload:{source_id:'1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',groups:[group]}}];if(p.startsWith('vistoria_weekly_direct_binding?'))return [{unit:'BV',week,signature}];if(p==='vistoria_weekly_direct_jobs'&&o?.method==='POST'){job=JSON.parse(o.body);return [];}return [];};
 const handler=makeHandler({auth:async()=>tech,db,hoursSync:async()=>({state:'synced'})});
 const b={action:'direct-log',week,id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',unit:'BV',planned:true,signature,row_key:C.directRowKey(group.items[0]),start:'08:00',end:'09:00',technician:'Roger'};
 const r=await invoke(handler,'POST',b);assert.equal(r.status,200);assert.equal(job.actor,'testsubject');assert.equal(job.technician,'Roger');
 assert.equal((await invoke(handler,'POST',{...b,technician:'Inexistente'})).status,403);
 assert.equal((await invoke(handler,'POST',{...b,technician:'[INATIVO] Ex'})).status,403);
});

test('retorno da vistoria vinculada só ocorre para o relatório certo e após conclusão persistida',()=>{
 const src=readFileSync(new URL('./history.js',import.meta.url),'utf8');
 const fn=src.slice(src.indexOf('function updateWeeklyVistoriaReturn('),src.indexOf('async function saveAndReturnWeeklyVistoria('));
 const events=[],button={hidden:false},ctx={activeReportId:'r1',weeklyVistoriaReturn:{reportId:'r1',unit:'DW',week:w,planned:false,os:'123'},document:{querySelectorAll:()=>[button],querySelector:()=>({click:()=>events.push('nav')}),dispatchEvent:e=>events.push(e)},CustomEvent:class{constructor(type,o){this.type=type;this.detail=o.detail}},$:()=>({hidden:false}),vistoriaAllPointsClosed:d=>d.closed,vistoriaHasNewDraft:d=>d.draft};
 vm.runInNewContext(fn,ctx);
 ctx.maybeReturnFinalizedWeekly('r2',{meta:{finalizedAt:'stamp'},closed:true});
 ctx.maybeReturnFinalizedWeekly('r1',{meta:{finalizedAt:'stamp'},closed:false});
 ctx.maybeReturnFinalizedWeekly('r1',{meta:{finalizedAt:'stamp'},closed:true,draft:true});
 assert.equal(events.length,0);
 ctx.maybeReturnFinalizedWeekly('r1',{meta:{finalizedAt:'stamp'},closed:true});
 assert.equal(events[0].type,'vistoria-weekly-return');assert.equal(events[0].detail.os,'123');assert.equal(events[0].detail.unit,'DW');assert.equal(events[1],'nav');
 assert.equal(ctx.weeklyVistoriaReturn,null);assert.equal(button.hidden,true);
});

test('contexto de vistoria mantém a área da OS, TAG, técnico e dia da programação',()=>{
 const source={os:'10505291',tag:'FL05-MC4500',description:'Verificação',area:'MC4500',day:'QUARTA'};
 const base={source,technician:'Roger',week:w,unit:'BV',planned:true,today:'2026-12-03'};
 const a=C.weeklyInspectionContext(base);assert.deepEqual(a,{os:'10505291',tag:'FL05-MC4500',description:'Verificação',technician:'Roger',week:w,unit:'BV',area:'BV',planned:true,date:'2026-12-02',inspectionMode:'routine'});
 const b=C.weeklyInspectionContext({...base,unit:'DW',planned:false,source:{...source,day:'SEXTA'}});assert.equal(b.inspectionMode,'corrective');assert.equal(b.date,'2026-12-04');assert.equal(b.area,'DW');
 assert.equal(C.weeklyInspectionContext({...base,technician:''}),null);assert.equal(C.weeklyInspectionContext({...base,source:{...source,day:'',date:'2026-12-10'}}).date,'2026-12-03');
 assert.equal(C.weeklyInspectionContext({...base,unit:'Nova área'}).area,'Nova área');assert.equal(source.area,'MC4500');
});

test('nova corretiva aparece somente na aba Corretivas e respeita a disponibilidade da equipe',()=>{
 const ui=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');
 const visibility=ui.split('\n').find(l=>l.includes("const corrective=direct?.groups?.find")&&l.includes("$('wdNew').hidden="));
 const handler=ui.split('\n').find(l=>l.includes("$('wdNew').onclick="));
 assert.ok(visibility&&handler);
 const fields={wdNew:{},wdType:{value:'planned'},wdUnit:{value:'BV'}};
 const g={unit:'BV',planned:false,techs:['Roger']};let opened=0;
 const ctx={$:id=>fields[id],unit:'BV',direct:{groups:[g]},valid:true,wdActiveNames:x=>x?.techs||[],directBusy:false,wdValid:()=>ctx.valid,wdGroup:()=>g,directForm:(row,isNew)=>{assert.equal(row,null);assert.equal(isNew,true);opened++;}};
 const render=()=>vm.runInNewContext('{'+visibility+'}',ctx);
 vm.runInNewContext(handler,ctx);
 render();assert.equal(fields.wdNew.hidden,true);fields.wdNew.onclick();assert.equal(opened,0);
 fields.wdType.value='corrective';render();assert.equal(fields.wdNew.hidden,false);fields.wdNew.onclick();assert.equal(opened,1);
 ctx.valid=false;render();assert.equal(fields.wdNew.hidden,true);fields.wdNew.onclick();assert.equal(opened,1);
 ctx.valid=true;g.techs=[];render();assert.equal(fields.wdNew.hidden,true);fields.wdNew.onclick();assert.equal(opened,1);
 fields.wdType.value='planned';g.techs=['Roger'];render();assert.equal(fields.wdNew.hidden,true);
});

test('cancelar vistoria retorna ao mesmo lançamento e preserva trabalho já realizado',async()=>{
 const src=readFileSync(new URL('./history.js',import.meta.url),'utf8');
 const fn=src.slice(src.indexOf('function updateWeeklyVistoriaReturn('),src.indexOf('function savedEvent()'));
 const doc={records:[],pending:{photos:[],fields:{tag:'TAG-A'}}},context={reportId:'r1',week:w,unit:'BV',planned:true,os:'123',draft:{technician:'Roger',values:{wdStart:'07:00',wdEnd:'08:00'}},initialDocument:JSON.stringify(doc)};
 const events=[],button={hidden:false};let confirm=true,moved=0,saved=0,remaining=false;
 const ctx={activeReportId:'r1',weeklyVistoriaReturn:context,busy:false,historyBusy:false,data:()=>doc,notify(){},document:{querySelectorAll:()=>[button],querySelector:()=>({click:()=>events.push('nav')}),dispatchEvent:e=>events.push(e)},CustomEvent:class{constructor(type,o){this.type=type;this.detail=o.detail}},window:{confirm:()=>confirm,VistoriaTeamTrash:{known:()=>false},VistoriaLocalTrash:{move:async(id,opts)=>{assert.equal(id,'r1');assert.equal(opts.confirmed,true);moved++;if(!remaining)ctx.activeReportId='blank';}}},persistCurrent:async()=>{saved++;},db:{transaction:()=>({objectStore:()=>({get:()=>remaining?{}:undefined})})},requestResult:async x=>x};
 vm.runInNewContext(fn,ctx);
 confirm=false;assert.equal(await ctx.cancelAndReturnWeeklyVistoria(),false);assert.equal(moved,0);assert.equal(events.length,0);
 confirm=true;remaining=true;assert.equal(await ctx.cancelAndReturnWeeklyVistoria(),false);assert.equal(events.length,0);assert.equal(ctx.weeklyVistoriaReturn,context);
 remaining=false;assert.equal(await ctx.cancelAndReturnWeeklyVistoria(),true);assert.equal(moved,2);assert.equal(saved,0);assert.equal(events[0].detail.cancelled,true);assert.equal(events[0].detail.os,'123');assert.equal(events[0].detail.draft.values.wdStart,'07:00');assert.equal(events[0].detail.draft.values.wdEnd,'08:00');assert.equal(events[1],'nav');
 ctx.activeReportId='r1';ctx.weeklyVistoriaReturn=context;events.length=0;doc.records.push({tag:'TAG-A'});assert.equal(await ctx.cancelAndReturnWeeklyVistoria(),true);assert.equal(saved,1);assert.equal(moved,2);assert.equal(events[0].detail.draftPreserved,true);
 ctx.activeReportId='r1';ctx.weeklyVistoriaReturn={...context,reportId:'outro'};events.length=0;assert.equal(await ctx.cancelAndReturnWeeklyVistoria(),false);assert.equal(events.length,0);
});

test('localiza vistoria da OS exata de qualquer técnico, inclusive finalizadas e rascunhos',()=>{
 const src=readFileSync(new URL('./history.js',import.meta.url),'utf8');
 const fn=src.slice(src.indexOf('function weeklyLocalInspectionMatches('),src.indexOf('async function lookupWeeklyInspections('));
 const ctx={window:{VistoriaTeamTrash:{known:id=>id==='a'}},vistoriaPointClosed:p=>['Corrigido','Sem pendência'].includes(p.status)};
 vm.runInNewContext(fn,ctx);
 const rows=[{id:'a',document:{meta:{workOrder:' 40539039 ',author:'Roger'},records:[{status:'Corrigido'}]}},{id:'b',document:{meta:{workOrder:'405390390'},records:[]}},{id:'c',document:{meta:{author:'Outro'},records:[{pointWorkOrder:'40539039',status:'Pendente'}]}},{id:'d',document:{meta:{},records:[],pending:{fields:{pointWorkOrder:'40539039'}}}}];
 const matches=ctx.weeklyLocalInspectionMatches(rows,'40539039');
 assert.equal(matches.length,3);assert.equal(matches[0].id,'a');assert.equal(matches[0].closed,true);assert.equal(matches[0].author,'Roger');assert.equal(matches[0].remote,true);assert.equal(matches[1].id,'c');assert.equal(matches[2].id,'d');assert.equal(ctx.weeklyLocalInspectionMatches(rows,'').length,0);
 const ui=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');assert.match(ui,/Abrir vistoria existente/);assert.match(ui,/await openExistingWeeklyVistoria\(/);assert.match(ui,/await checkWeeklyInspection\(offer\)/);
 const cloud=readFileSync(new URL('./google-drive-sync.js',import.meta.url),'utf8');assert.match(cloud,/match=exact&offset=/);assert.match(cloud,/await syncTeam\(true\)/);
 assert.match(src,/activeReportId=row.id;fill\(structuredClone\(row.document\)\)/);
 assert.match(src,/context.existing\|\|shared/);
});

test('OS vinculada abre rascunho no editor sem substituir dados ou consultar nuvem se já salvo',async()=>{
 const src=readFileSync(new URL('./history.js',import.meta.url),'utf8');
 const code=src.slice(src.indexOf('function weeklyLocalInspectionMatches('),src.indexOf('// Optional action from the hours form'));
 const saved={id:'rascunho',document:{meta:{workOrder:'40538277'},records:[{tag:'PONTO-SALVO',pointWorkOrder:'40538277',status:'Pendente'}],pending:{fields:{pointWorkOrder:'40538277',tag:'PONTO-NOVO',problem:'Diagnóstico'},photos:[{src:'foto-original'}],editing:null}}};
 const finished={id:'pronto',document:{meta:{workOrder:'40538278',finalizedAt:'2026-12-18'},records:[{pointWorkOrder:'40538278',status:'Corrigido'}],pending:{fields:{},photos:[],editing:null}}};
 const rows=new Map([[saved.id,saved],[finished.id,finished]]),events=[];let activeDoc={meta:{},records:[]},received=0,persisted=0;
 const ctx={historyReady:true,db:{transaction:()=>({objectStore:()=>({get:id=>rows.get(id),getAll:()=>[...rows.values()]})})},requestResult:async x=>x,activeReportId:'old',weeklyVistoriaReturn:null,persistCurrent:async()=>{persisted++;},guarded:async f=>f(),reset(){},fill:d=>{activeDoc=d;},data:()=>activeDoc,structuredClone,vistoriaPointClosed:p=>p.status==='Corrigido',updateWeeklyVistoriaReturn(){},notify(){},CustomEvent:class{constructor(type,o){this.type=type;this.detail=o.detail;}},document:{querySelector:s=>({click:()=>events.push(s)}),dispatchEvent:e=>events.push(e.type)},window:{VistoriaTeamTrash:{known:()=>true},VistoriaGoogleDrive:{weeklyReceiveInspection:async()=>{received++;}},VistoriaInspectionEntry:{show:()=>events.push('form')}}};
 vm.runInNewContext(code,ctx);
 const match=ctx.weeklyLocalInspectionMatches([saved],'40538277')[0];assert.equal(match.draft,true);assert.equal(match.closed,false);assert.equal(await ctx.openExistingWeeklyVistoria({os:'40538277',week:w,unit:'BV',planned:true},match),true);
 assert.equal(received,0);assert.equal(persisted,1);assert.equal(ctx.activeReportId,saved.id);assert.equal(ctx.weeklyVistoriaReturn.reportId,saved.id);assert.equal(activeDoc.pending.fields.tag,'PONTO-NOVO');assert.equal(activeDoc.pending.photos[0].src,'foto-original');assert.equal(activeDoc.records[0].tag,'PONTO-SALVO');assert.deepEqual(events,['button[data-view="editor"]','form']);
 events.length=0;assert.equal(await ctx.openExistingWeeklyVistoria({os:'40538278',week:w,unit:'BV',planned:true},{id:finished.id,remote:true}),true);assert.deepEqual(events,['vistoria-review-opened','button[data-view="review"]']);assert.equal(received,0);
 const ui=readFileSync('weekly-v2-ui.js','utf8');assert.match(ui,/Continuar rascunho vinculado/);assert.match(ui,/await openExistingWeeklyVistoria\(entry,matches\[0\]\)/);
});

test('cartão da OS exibe vistoria vinculada local ou da equipe sem confundir número parcial',()=>{
 const src=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');
 const fn=src.slice(src.indexOf(' const rowInspectionKey='),src.indexOf(' function refreshRowInspections('));
 const els=[{dataset:{wdInspectionOs:'40539039'}},{dataset:{wdInspectionOs:'40539040'}},{dataset:{wdInspectionOs:'405390390'}}];
 const ctx={view:{querySelectorAll:()=>els},historyItems:[{id:'local',document:{meta:{workOrder:'40539039'}}}],weeklyLocalInspectionMatches:(rows,os)=>rows.filter(r=>r.document.meta.workOrder===os),esc:s=>s};
 vm.runInNewContext(fn+";rowInspectionBatch.matches.add('40539040');",ctx);
 ctx.paintRowInspections();assert.equal(els[0].hidden,false);assert.equal(els[1].hidden,false);assert.equal(els[2].hidden,true);
 assert.match(ctx.rowInspectionMarkup('40539039'),/Vistoria vinculada à OS/);
 assert.match(src,/teamBadge\+rowInspectionMarkup\(x.os\)/);
 assert.match(src,/rowInspectionMarkup\(j.target.os\)/);
 ctx.historyItems=[];ctx.paintRowInspections();assert.equal(els[0].hidden,true);
});

test('painel gerencial de BV e DW é o mesmo para técnico aprovado e administrador, sem liberar ações administrativas',async()=>{
 const manager={source_sheet:'Programadas Instrumentação DW',source_range:'Q1:U29',captured_at:'2026-12-03T11:00:00Z',daily:{names:['Alenir','Urias','Alexandre'],rows:[{day:'SEGUNDA',cells:[{value:'0:00',color:'#e97a74'},{value:'8:00',color:'#57bb8a'},{value:'0:00',color:'#e97a74'}]}]},weekend:{names:[],rows:[{day:'SÁBADO',cells:[]}]},metrics:Array.from({length:10},(_,i)=>({label:'Indicador '+i,value:String(i)})),justifications:['Exemplo','Semana 2026-11-30 | OS 00123 | TAG-TESTE | SEGUNDA | Motivo: Equipamento indisponível | Técnico: Alenir']};
 const groups=['BV','DW'].map(unit=>({unit,planned:true,techs:manager.daily.names,manager,items:[{os:'00123',day:'SEGUNDA',tag:'TAG-TESTE',description:'Teste',executed:'NÃO',technicians:[],total_minutes:0}]}));
 groups.push({unit:'Outra',planned:true,read_only:true,techs:[],manager,items:[]});
 const db=async p=>p.includes('select=original_payload')?[{original_payload:{source_id:'1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',groups}}]:[];
 const normal=await invoke(makeHandler({auth:async()=>tech,db}),'GET'),admin=await invoke(makeHandler({auth:async()=>({...tech,role:'admin'}),db}),'GET');
 assert.equal(normal.status,200);assert.equal(admin.status,200);assert.equal(normal.body.member.admin,false);
 for(let i=0;i<2;i++)assert.deepEqual(normal.body.direct.groups[i].manager,admin.body.direct.groups[i].manager);
 assert.equal(normal.body.direct.groups[2].manager,undefined);assert.deepEqual(normal.body.direct.rosterJobs,[]);
 const src=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');
 const fn=src.slice(src.indexOf(' function renderNativeManager('),src.indexOf(' let wdTeamPendingId='));
 const el=()=>({hidden:false,innerHTML:'',querySelector:()=>({append(){}})}),els={wdNativeManager:el(),wdSummary:el(),wdChart:el()};
 let pcmCalls=0;const ctx={renderPcmSummary:()=>{pcmCalls++;},week:()=>w,wdAreaLabel:u=>u,$:id=>els[id],member:{admin:false},direct:{groups},C,esc:v=>String(v??''),wdValid:()=>true,wdHH:v=>String(v),document:{createElement:()=>({setAttribute(){}})}};
 vm.runInNewContext(fn,ctx);assert.equal(ctx.renderNativeManager('DW'),true);assert.equal(els.wdNativeManager.hidden,false);assert.equal(els.wdSummary.hidden,true);assert.equal(els.wdChart.hidden,true);assert.match(els.wdNativeManager.innerHTML,/Alenir/);assert.match(els.wdNativeManager.innerHTML,/Urias/);assert.match(els.wdNativeManager.innerHTML,/#57bb8a/);assert.match(els.wdNativeManager.innerHTML,/OS 00123/);assert.match(els.wdNativeManager.innerHTML,/Equipamento indisponível/);const techHtml=els.wdNativeManager.innerHTML;ctx.member.admin=true;ctx.renderNativeManager('DW');assert.equal(els.wdNativeManager.innerHTML,techHtml);assert.equal(pcmCalls,2);
 assert.match(src,/el.hidden=!member\?\.admin\|\|!g\|\|wdReadOnly\(\)/);
});


test('alteração do dia da OS acessível a técnico aprovado sem exigir lançamento de horas',async()=>{
 const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs');
 const week=currentProgrammingWeek();let args;
 const handler=makeHandler({auth:async()=>tech,db:async p=>p.includes('vistoria_weekly_direct_binding?')?[{unit:'BV',week,signature:'sig'}]:[],dayMove:async b=>{args=b;return {state:'synced',day:b.day};}});
 const result=await invoke(handler,'POST',{action:'direct-move-day',week,unit:'BV',planned:true,row_key:'row',day:'SEXTA',signature:'sig',reason:'Equipamento indisponível',registeredBy:'forjado'});
 assert.equal(result.status,200);assert.equal(args.actor,tech.google_subject);assert.equal(args.day,'SEXTA');assert.equal(args.reason,'Equipamento indisponível');assert.equal(args.registeredBy,tech.technician_name);
 for(const reason of [undefined,'   ','x'.repeat(1001)])assert.equal((await invoke(handler,'POST',{action:'direct-move-day',week,unit:'BV',planned:true,row_key:'row',day:'SEXTA',signature:'sig',reason})).status,400);
 assert.equal((await invoke(handler,'POST',{action:'direct-move-day',week,unit:'BV',planned:true,row_key:'row',day:'INVALIDO',signature:'sig'})).status,400);
 const ui=readFileSync('weekly-v2-ui.js','utf8'),server=readFileSync('weekly-fast-sync.mjs','utf8');
 assert.match(ui,/id="wdMoveDaySave"/);assert.match(ui,/action:'direct-move-day'/);
 assert.match(server,/startColumnIndex:2,endColumnIndex:3/);assert.match(server,/Esta OS possui horas ou conclusão registrada/);assert.match(server,/vistoria_weekly_fast_control\?id=eq\.1/);
});


test('formulário de horas compacto: aviso de programação ocupa toda a largura e OS protegida desabilita o dia',()=>{
 const ui=readFileSync('weekly-v2-ui.js','utf8');
 assert.match(ui,/#wdMoveDayHint\{grid-column:1\/-1/);
 assert.match(ui,/class="wd-move-day"/);
 assert.match(ui,/wd-os-number/);
 assert.match(ui,/\$\('wdMoveDay'\)\.disabled=locked/);
 assert.match(ui,/action:'direct-move-day'/);
 assert.match(ui,/id="wdExecuted"/);
 assert.match(ui,/id="wdOpenVistoria"/);
});

import {mergeWeeklyJustification,markWeeklyNotExecuted,justifyWeeklyDifference} from './weekly-fast-sync.mjs';
test('justificativas preservam registros manuais e reenvio não duplica OS',()=>{
 const key='1234567890abcdef12345678',manual='Nota manual\nOutra nota';
 const first=mergeWeeklyJustification(manual,key,'OS 001 | Motivo: bloqueio');
 assert.equal(first,manual+'\n[VT '+key+'] OS 001 | Motivo: bloqueio');
 assert.equal(mergeWeeklyJustification(first,key,'OS 001 | Motivo: bloqueio'),first);
 assert.equal(mergeWeeklyJustification(first,key,'OS 001 | Motivo: falta de acesso'),manual+'\n[VT '+key+'] OS 001 | Motivo: falta de acesso');
 assert.throws(()=>mergeWeeklyJustification(first+'\n'+first,key,'x'),/duplicada/);
});
test('não execução sem justificativa é recusada antes da trava ou planilha',async()=>{
 let accessed=false;
 await assert.rejects(markWeeklyNotExecuted({unit:'BV',rowKey:'x',signature:'s',actor:'actor',reason:'   '},{db:async()=>{accessed=true;throw Error('unexpected')}}),/justificativa/);
 assert.equal(accessed,false);
});
test('API valida motivo e usa identidade autenticada, sem horários fictícios',async()=>{
 const current=C.monday(new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
 const payload={week:current,action:'direct-not-executed',unit:'DW',row_key:'row',signature:'sig',technician:'Outro técnico',actor:'forjado'};
 let sent;
 const handler=makeHandler({auth:async()=>tech,db:async p=>p.includes('vistoria_weekly_direct_binding?')?[{unit:'DW',week:current,signature:'sig'}]:[],notExecuted:async data=>{sent=data;return {state:'synced'}}});
 assert.equal((await invoke(handler,'POST',{...payload,reason:'   '})).status,400);
 assert.equal(sent,undefined);
 const result=await invoke(handler,'POST',{...payload,reason:'Equipamento indisponível'});
 assert.equal(result.status,200);assert.equal(sent.actor,tech.google_subject);assert.equal(sent.registeredBy,tech.technician_name);assert.equal(sent.reason,'Equipamento indisponível');assert.equal(sent.start,undefined);assert.equal(sent.end,undefined);
});

test('não execução BV/DW escreve somente F e quadro existente, conserva HH e justificativa manual',async()=>{
 for(const unit of ['BV','DW']){
  const id=unit==='BV'?0:1184093932,name='Programadas Instrumentação '+unit,week='2026-11-30',target={os:'00001',description:'Teste sintético',tag:'TAG-TESTE',day:'SEXTA',planned_minutes:60};
  const groups=[{unit,planned:true,techs:['Teste A'],items:[target]}];
  const header=['Ordem','TxtDesc.Oper.','Programação','Loc.instalação','HH Estimado','Executada','Teste A','','','Total','Teste A','Dias'];
  const row=[target.os,target.description,target.day,target.tag,'1','', '08:00','09:00','1:00','1:00'];
  const cells=row.map(v=>v?{formattedValue:v,userEnteredValue:{stringValue:v}}:{});
  cells[8].userEnteredValue={formulaValue:'=H3-G3'};cells[9].userEnteredValue={formulaValue:'=I3'};
  cells[5].dataValidation={condition:{type:'ONE_OF_LIST',values:[{userEnteredValue:'SIM'},{userEnteredValue:'NÃO'}]}};
  const frozen=JSON.stringify(cells.slice(6)),writes=[];let note='Nota manual',released=0,refreshed=0,locked=false;
  const db=async(path)=>{if(path.startsWith('vistoria_weekly_fast_control?')){if(locked)return [];locked=true;return [{id:1}];}if(path.startsWith('vistoria_weekly_direct_jobs?')||path.startsWith('vistoria_weekly_roster_jobs?'))return [];if(path.startsWith('vistoria_weekly_sheet_reference?'))return [{original_payload:{source_id:rosterSheetId,groups}}];if(path.startsWith('rpc/vistoria_weekly_fast_finish')){locked=false;released++;return [];}throw Error('DB inesperado '+path)};
  const request=async(path,opt)=>{
   if(path.startsWith('?fields='))return {sheets:[{properties:{sheetId:id,title:name,gridProperties:{rowCount:50,columnCount:12}},merges:[{startRowIndex:28,endRowIndex:36,startColumnIndex:10,endColumnIndex:12}]}]};
   if(path.startsWith('/values/')){const v=Array.from({length:35},()=>[]);v[1]=header;v[2]=cells.map(x=>x.formattedValue||'');v[27][10]='Justificativas';return {values:v};}
   if(path.startsWith('?includeGridData'))return {sheets:[{properties:{sheetId:id},data:[{startRow:2,rowData:[{values:structuredClone(cells)}]},{startRow:28,startColumn:10,rowData:[{values:[{formattedValue:note,userEnteredValue:{stringValue:note}}]}]}]}]};
   if(path===':batchUpdate'){assert.equal(locked,true);for(const r of opt.body.requests){writes.push(r);const {range,rows}=r.updateCells;assert.equal(range.sheetId,id);const val=rows[0].values[0].userEnteredValue.stringValue;if(range.startRowIndex===2&&range.startColumnIndex===5){cells[5]={...cells[5],formattedValue:val,userEnteredValue:{stringValue:val}};}else if(range.startRowIndex===28&&range.startColumnIndex===10)note=val;else assert.fail('Escrita fora do escopo');}return {};}
   throw Error('Google inesperado '+path);
  };
  const args={unit,rowKey:C.directRowKey(target),week,signature:C.directSignature(groups,unit),actor:'authenticated',registeredBy:'Teste autenticado',technician:'Teste A',reason:'Equipamento indisponível'};
  const options={db,request,canEdit:async()=>true,refresh:async()=>{refreshed++},now:()=>new Date('2026-12-04T13:00:00Z'),leaseId:()=> 'fixture'};
  assert.deepEqual(await markWeeklyNotExecuted(args,options),{state:'synced'});
  assert.equal(cells[5].formattedValue,'NÃO');assert.equal(JSON.stringify(cells.slice(6)),frozen);assert.match(note,/Nota manual\n\[VT [a-f0-9]{24}\] Semana 2026-11-30 \| OS 00001/);assert.match(note,/Motivo: Equipamento indisponível/);
  assert.equal(writes.length,2);assert.equal(refreshed,1);
  await markWeeklyNotExecuted(args,options);assert.equal(writes.length,2);assert.equal(refreshed,2);
  cells[5]={...cells[5],formattedValue:'SIM',userEnteredValue:{stringValue:'SIM'}};
  await assert.rejects(markWeeklyNotExecuted(args,options),/já está concluída/);assert.equal(writes.length,2);assert.equal(released,3);
  cells[9].formattedValue='0:30';const savedRow=JSON.stringify(cells);const difference={...args,reason:'Ajuste de planejamento',expectedPlanned:60,expectedActual:30};
  assert.deepEqual(await justifyWeeklyDifference(difference,options),{state:'synced'});assert.equal(JSON.stringify(cells),savedRow);assert.equal(writes.length,3);assert.equal(writes[2].updateCells.range.startRowIndex,28);assert.match(note,/Diferença HH.*Previsto: 1:00.*Realizado: 0:30.*Diferença: -0:30/);assert.match(note,/Motivo: Ajuste de planejamento/);assert.match(note,/Motivo: Equipamento indisponível/);
  await justifyWeeklyDifference(difference,options);assert.equal(writes.length,3);await assert.rejects(justifyWeeklyDifference({...difference,expectedActual:45},options),/Horas alteradas/);assert.equal(writes.length,3);
 }
});

test('layout compacto de execução mantém os rádios nativos e justificativa obrigatória',()=>{const ui=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');assert.match(ui,/class="wd-execution-options" role="radiogroup"/);assert.match(ui,/type="radio" name="wdExecution" id="wdExecuted"/);assert.match(ui,/type="radio" name="wdExecution" id="wdNotExecuted"/);assert.match(ui,/\.wd-execution-option input\[type=radio\].*width:18px/);assert.match(ui,/id="wdReasonLabel" hidden/);assert.match(ui,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);});

test('divergência de HH abaixo e acima usa o mesmo destaque vermelho e mensagem explícita',()=>{const ui=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');assert.match(ui,/Incompatível com o programado — Acima do planejado/);assert.match(ui,/Incompatível com o programado — Abaixo do planejado/);assert.match(ui,/\.wd-variance\[data-variance=short\],#view-weekly \.wd-variance\[data-variance=excess\]\{background:#fde4e4;color:#a12626/);assert.match(ui,/✓ Conforme planejado/);});

test('justificativa de diferença autentica técnico e mantém operação separada da não execução',async()=>{const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs');let data;const handler=makeHandler({auth:async()=>tech,db:async p=>p.includes('vistoria_weekly_direct_binding?')?[{unit:'BV',week:currentProgrammingWeek(),signature:'sig'}]:[],justifyDifference:async b=>{data=b;return {state:'synced'}}});const b={action:'direct-justify-difference',week:currentProgrammingWeek(),unit:'BV',row_key:'row',signature:'sig',technician:'Roger',reason:'Motivo',expected_planned:120,expected_actual:60};assert.equal((await invoke(handler,'POST',{...b,expected_actual:120})).status,400);assert.equal((await invoke(handler,'POST',{...b,expected_actual:0})).status,400);assert.equal((await invoke(handler,'POST',b)).status,200);assert.equal(data.actor,tech.google_subject);assert.equal(data.expectedActual,60);assert.equal(data.executed,undefined);const ui=readFileSync('weekly-v2-ui.js','utf8');assert.match(ui,/Justificar diferença/);assert.match(ui,/Diferença justificada/);assert.match(ui,/action:'direct-justify-difference'/);});

test('reprogramação valida novo dia e informa OS e horário que causam conflito',()=>{
 const week='2026-11-30',old=C.directDay(week,'QUARTA'),day=C.directDay(week,'QUINTA'),base=d=>Date.parse(d+'T00:00:00Z')/60000;
 const other=[base(old)+540,base(old)+660,old,120,'123'];
 assert.equal(C.directHoursConflict([other],day,base(day)+540,base(day)+660),'');
 const same=[base(day)+600,base(day)+660,day,60,'456',true];
 assert.match(C.directHoursConflict([same],day,base(day)+540,base(day)+660),/03\/12\/2026.*OS 456.*10:00–11:00.*aguardando sincronização/);
 assert.equal(C.directHoursConflict([same],day,base(day)+660,base(day)+720),'');
 const limit=[base(day),base(day)+660,day,660,'789'];
 assert.match(C.directHoursConflict([limit],day,base(day)+720,base(day)+840),/Limite de 12 HH.*Já apontado: 11h 00min; saldo: 1h 00min/);
});

test('remanejamento conserva nota manual, semana e dia original mesmo após nova mudança',()=>{
 const week='2026-11-30',item={os:'001',description:'Atividade',tag:'TAG',day:'TERÇA'};
 const first=C.writeMoveNote('Nota manual',item,'QUINTA',week);
 const moved={...item,day:'QUINTA'};
 assert.equal(C.readMoveNote(first,moved,week).original,'TERÇA');
 const again=C.writeMoveNote(first,moved,'SEXTA',week);
 assert.ok(again.startsWith('Nota manual\n'));assert.equal(again.split('[VISTORIA REMANEJAMENTO]').length,2);
 assert.equal(C.readMoveNote(again,{...item,day:'SEXTA'},week).original,'TERÇA');
 assert.equal(C.readMoveNote(again,{...item,day:'SEXTA'},'2026-12-07'),null);
 assert.equal(C.readMoveNote(again,{...item,os:'002',day:'SEXTA'},week),null);
 const ui=readFileSync('weekly-v2-ui.js','utf8'),sync=readFileSync('weekly-fast-sync.mjs','utf8');
 assert.match(ui,/data-remanejada="true"/);assert.match(ui,/Remanejada · Original:/);
 assert.match(sync,/fields:'userEnteredValue,note'/);assert.match(sync,/verified\[2\]\?\.note!==moveNote/);
});
test('conclusão com os mesmos horários cria uma edição somente para OS programada ainda aberta',async()=>{
 const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs');
 const week=currentProgrammingWeek(),unit='BV';
 const row={os:'101',description:'Atividade',tag:'TAG',day:'QUINTA',planned_minutes:60,executed:'NÃO',technicians:[{name:'Roger',start:'07:00',end:'08:00'}]};
 const group={unit,planned:true,techs:['Roger'],items:[row]},signature=C.directSignature([group],unit),jobs=[];
 const db=async(path,opts)=>{
  if(path.includes('select=original_payload'))return [{original_payload:{source_id:'1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',groups:[group]}}];
  if(path.startsWith('vistoria_weekly_direct_binding?'))return [{unit,week,signature}];
  if(path==='vistoria_weekly_direct_jobs'&&opts?.method==='POST')jobs.push(JSON.parse(opts.body));
  return [];
 };
 const handler=makeHandler({auth:async()=>tech,db,hoursSync:async()=>({state:'synced'})});
 const body={action:'direct-log',week,id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',unit,planned:true,signature,row_key:C.directRowKey(row),start:'07:00',end:'08:00',previous_start:'07:00',previous_end:'08:00',technician:'Roger',edit:true,executed:true};
 assert.equal((await invoke(handler,'POST',body)).status,200);
 assert.equal(jobs.length,1);assert.equal(jobs[0].executed,true);assert.equal(jobs[0].target.previous_start,'07:00');
 row.executed='SIM';assert.equal((await invoke(handler,'POST',body)).status,400);
});
test('programação acima de 12 HH não bloqueia apontamento real após remanejamento',async()=>{
 const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs');
 const week=currentProgrammingWeek(),slot=(start='',end='')=>({name:'Roger',start,end}),item=(os,day,planned_minutes,start,end)=>({os,description:'Atividade '+os,tag:'TAG',day,planned_minutes,technicians:[slot(start,end)]});
 for(const unit of ['BV','DW']){
 const group={unit,planned:true,techs:['Roger'],items:[item('1','QUINTA',360,'07:00','13:00'),item('2','QUINTA',360),{...item('3','QUINTA',180),remanejamento:{week,original:'TERÇA',day:'QUINTA'}},item('4','QUINTA',180),item('5','QUINTA',60)]};
 const signature=C.directSignature([group],unit),jobs=[];
 const db=async(p,o)=>{if(p.includes('select=original_payload'))return [{original_payload:{source_id:'1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',groups:[group]}}];if(p.startsWith('vistoria_weekly_direct_binding?'))return [{unit,week,signature}];if(p==='vistoria_weekly_direct_jobs'&&o?.method==='POST'){jobs.push(JSON.parse(o.body));return [];}return [];};
 const handler=makeHandler({auth:async()=>tech,db,hoursSync:async()=>({state:'synced'})});
 const b={action:'direct-log',week,id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',unit,planned:true,signature,row_key:C.directRowKey(group.items[2]),start:'13:00',end:'16:00',technician:'Roger',executed:true};
 assert.equal((await invoke(handler,'POST',b)).status,200);
 assert.equal(jobs[0].target.day,'QUINTA');assert.equal(jobs[0].end_min-jobs[0].start_min,180);
 group.items[2].technicians=[slot('13:00','16:00')];
 assert.equal((await invoke(handler,'POST',{...b,id:'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',row_key:C.directRowKey(group.items[3]),start:'16:00',end:'19:00'})).status,200);
 group.items[3].technicians=[slot('16:00','19:00')];
 assert.equal((await invoke(handler,'POST',{...b,id:'cccccccc-cccc-4ccc-cccc-cccccccccccc',row_key:C.directRowKey(group.items[4]),start:'19:00',end:'20:00'})).status,409);
 assert.equal(group.items.reduce((n,x)=>n+x.planned_minutes,0),1140);
 assert.equal(jobs.length,2);
 }
});


test('remanejamento exige motivo antes de adquirir trava ou acessar planilha',async()=>{const {moveWeeklyOrderDay}=await import('./weekly-fast-sync.mjs');for(const reason of [undefined,'   ','x'.repeat(1001)])await assert.rejects(moveWeeklyOrderDay({unit:'BV',planned:true,rowKey:'row',day:'SEXTA',week:w,signature:'sig',actor:'actor',reason},{db:async()=>assert.fail('Não deve acessar banco')}),/justificativa/);const ui=readFileSync('weekly-v2-ui.js','utf8'),server=readFileSync('weekly-fast-sync.mjs','utf8');assert.match(ui,/id="wdMoveReason"/);assert.match(ui,/wdMoveReason'\)\.value\.trim\(\)/);assert.match(server,/managerId,startRowIndex:28/);assert.match(server,/readJustification\(\)!==justification/);});

test('seletor semanal ISO reinicia no ano correto e mantém data ISO da segunda-feira',()=>{
 const ui=readFileSync('weekly-v2-ui.js','utf8');
 const fn=ui.split('\n').find(x=>x.trim().startsWith('function weekLabel(d)'));
 assert.ok(fn);
 const label=vm.runInNewContext(fn+';weekLabel',{C,Date,Math,String});
 for(const [day,expected] of [['2026-11-30','Semana 49/2026'],['2026-12-28','Semana 53/2026'],['2027-01-01','Semana 53/2026'],['2027-01-04','Semana 01/2027'],['2021-01-01','Semana 53/2020'],['2024-12-30','Semana 01/2025']])assert.equal(label(day),expected);
 assert.match(ui,/<select id="wvWeek"/);
 const select={replaceChildren(...options){this.options=options;}};
 const chooser=ui.slice(ui.indexOf(' function chooseWeek('),ui.indexOf(' async function refreshWeekIndex('));
 const ctx={C,weekLabel:label,knownWeeks:new Map([['2026-11-30',new Set(['BV','DW'])]]),currentWeek:()=>'2026-12-07',allWeeks:false,$:()=>select,Option:class{constructor(label,value){Object.assign(this,{label,value});}}};
 vm.runInNewContext(chooser+";chooseWeek('2026-11-30')",ctx);
 assert.equal(select.value,'2026-11-30');
 assert.deepEqual(select.options.map(o=>o.value),['2026-12-07','2026-11-30','other']);
 assert.match(select.options[1].label,/BV.*DW/);
 assert.match(ui,/followCurrentWeek&&week\(\)===observedWeek/);
 assert.match(ui,/America\/Sao_Paulo/);
 assert.match(ui,/manualRefreshBusy\|\|loadingWeek\|\|pollBusy/);
 assert.match(ui,/Últimos dados mantidos/);
 assert.match(ui,/wdForm'\)\.hidden/);
});

test('histórico gerencial exige membro aprovado, usa somente leitura e valida semana e área',async()=>{
 const rows=[{week:w,unit:'BV',captured_at:'2026-12-04T17:00:00Z',groups:[]}];
 const calls=[];const db=async(path,opts)=>{calls.push({path,opts});return path.startsWith('vistoria_weekly_manager_archive?')?rows:[]};
 const handler=makeHandler({auth:async()=>tech,db});
 const list=await invoke(handler,'POST',{week:w,action:'manager-history-list',offset:0});
 assert.equal(list.status,200);assert.equal(list.body.weeks.length,1);
 assert.equal((await invoke(handler,'POST',{week:w,action:'manager-history-list',offset:1})).status,400);
 assert.equal((await invoke(handler,'POST',{week:w,action:'manager-history-get',archive_week:'2026-12-01',unit:'BV'})).status,400);
 assert.equal((await invoke(handler,'POST',{week:w,action:'manager-history-get',archive_week:w,unit:'INVALIDO'})).status,400);
 assert.equal((await invoke(handler,'POST',{week:w,action:'manager-history-get',archive_week:w,unit:'ALL'})).status,409);
 const get=await invoke(handler,'POST',{week:w,action:'manager-history-get',archive_week:w,unit:'BV'});
 assert.equal(get.status,200);assert.equal(get.body.archives[0].unit,'BV');
 assert.ok(calls.every(c=>!c.opts));
 const denied=makeHandler({auth:async()=>null,db:async()=>assert.fail('Não deve acessar o arquivo')});
 assert.equal((await invoke(denied,'POST',{week:w,action:'manager-history-list'})).status,403);
 const sql=readFileSync('weekly-manager-archive.sql','utf8'),ui=readFileSync('weekly-v2-ui.js','utf8');
 assert.match(sql,/primary key \(week,unit\)/);assert.match(sql,/enable row level security/);assert.match(sql,/b\.signature::jsonb is distinct from expected_signature/);
 assert.match(sql,/w<>date_trunc\('week',now\(\)/);assert.match(sql,/vistoria_archive_reference/);assert.match(sql,/vistoria_archive_binding/);
 assert.match(ui,/<details id="wdManagerHistory" class="wd-team">/);assert.match(ui,/downloadArchivedPdf/);
});

import {archiveAssets,createArchivePdf,weekName,syncManagerDrive} from './weekly-manager-drive.mjs';
test('arquivos gerenciais do Drive incluem PDFs e JSON com semana ISO',async()=>{
 assert.deepEqual(weekName('2026-12-28'),{year:'2026',week:'Semana 53'});
 assert.deepEqual(weekName('2027-01-04'),{year:'2027',week:'Semana 01'});
 const bv={week:w,unit:'BV',captured_at:'2026-12-04T17:00:00Z',groups:[{planned:true,manager:{metrics:[{label:'HH',value:'01:00'}],justifications:['Teste']},items:[{os:'123',tag:'TAG',day:'SEGUNDA',description:'Inspeção',executed:'SIM',planned_minutes:60,total_minutes:60,technicians:[{name:'Técnico',start:'07:00',end:'08:00',minutes:60}]}]},{planned:false,items:[]}]};
 assert.deepEqual(archiveAssets([bv]).map(x=>x.key),['json','BV']);
 const dw={...bv,unit:'DW'};
 assert.deepEqual(archiveAssets([bv,dw]).map(x=>x.key),['json','BV','DW','ALL']);
 const pdf=await createArchivePdf([bv,dw],w);
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
 assert.ok(pdf.length>1000);
});
test('worker do Drive reserva IDs uma única vez, conserva fila e não duplica arquivos',async()=>{
 const mappings=new Map(),writes=[],pending={week:w,changed_at:'2026-12-04T17:00:00Z'},rows=[{week:w,unit:'BV',groups:[]},{week:w,unit:'DW',groups:[]}];let n=0,fail=true,closed=0;
 const db=async(path,opts)=>{const body=opts?.body?JSON.parse(opts.body):{};
 if(path.startsWith('vistoria_weekly_manager_drive_lock?'))return [{id:1}];
 if(path.startsWith('vistoria_weekly_manager_drive_queue?')){if(opts){closed++;return [];}return [pending];}
 if(path.startsWith('vistoria_weekly_manager_archive?'))return rows;
 if(path.startsWith('vistoria_weekly_manager_drive_files?')){if(opts?.method==='POST'){mappings.set(body.resource_key,body);return [body];}const key=decodeURIComponent(path.split('resource_key=eq.')[1].split('&')[0]);if(opts?.method==='PATCH'){Object.assign(mappings.get(key),body);return [];}return mappings.has(key)?[mappings.get(key)]:[];}
 throw Error('unexpected '+path);};
 const options={db,root:async()=>'central',reserve:async()=>String(++n),write:async(x)=>{writes.push(x);if(fail&&x.name==='Gerencial BV.pdf'){fail=false;throw Error('falha');}},makePdf:async()=>Buffer.from('%PDF-test')};
 assert.equal((await syncManagerDrive(options)).state,'pending');assert.equal(closed,0);
 const reserved=n;assert.equal((await syncManagerDrive(options)).state,'synced');assert.equal(closed,1);
 assert.equal(n,reserved+2);const count=writes.length;
 assert.equal((await syncManagerDrive(options)).state,'synced');assert.equal(writes.length,count);assert.equal(n,reserved+2);
 assert.equal(new Set(writes.filter(x=>x.name==='Gerencial BV.pdf').map(x=>x.id)).size,1);
});

test('remanejamento não confirmado bloqueia salvar, excluir, não executar e abrir vistoria',()=>{
 const ui=readFileSync('weekly-v2-ui.js','utf8');
 const pending=ui.slice(ui.indexOf(' function wdDayPending()'),ui.indexOf(' function weeklyVistoriaDraft()'));
 const nodes={wdMoveDayFields:{hidden:false},wdMoveEditor:{hidden:false},wdMoveDay:{value:'QUINTA'},wdResult:{textContent:''}};
 let local=[];const context=vm.createContext({$:id=>nodes[id],directNew:false,directSelected:{day:'TERÇA'},wdGroup:()=>({unit:'BV'}),localForRow:()=>local});
 vm.runInContext(pending,context);
 assert.equal(context.wdDayPending(),true);
 assert.equal(context.wdRequireConfirmedDay(),false);
 assert.match(nodes.wdResult.textContent,/Nenhuma hora foi lançada/);
 nodes.wdMoveEditor.hidden=true;assert.equal(context.wdDayPending(),false);nodes.wdMoveEditor.hidden=false;assert.equal(context.wdDayPending(),true);
 context.directSelected.day='QUINTA';assert.equal(context.wdRequireConfirmedDay(),true);local=[{state:'pending'}];assert.equal(context.wdRequireConfirmedDay(),false);assert.match(nodes.wdResult.textContent,/alteração local pendente/);local=[];
 context.directNew=true;nodes.wdMoveDay.value='SEXTA';assert.equal(context.wdDayPending(),false);
 assert.match(ui,/function submitDirect\(reset=false\)\{if\(!reset&&!wdExecutionChosen\(true\)\)return;if\(!wdRequireConfirmedDay\(\)\)return/);
 assert.match(ui,/function submitNotExecuted\(\)\{if\(!wdExecutionChosen\(true\)\|\|!\$\('wdNotExecuted'\)\.checked\|\|!wdRequireConfirmedDay\(\)\)return/);
 assert.match(ui,/function weeklyVistoriaDraft\(\)\{if\(wdDayPending\(\)\)return null/);
 assert.match(ui,/wdSave'\)\.disabled=!executionChosen\|\|!valid\|\|!fieldsOk\|\|!selected\|\|directBusy\|\|!!waiting\|\|movePending/);
 assert.match(ui,/C\.directRowKey\(v\)===C\.directRowKey\(\{\.\.\.x,day\}\)/);
 assert.match(ui,/directForm\(matches\[0\],false,technician\)/);
 assert.match(ui,/wdStart'\)\.value=entered\.start/);
});
test('conflito de terça não impede horas de quinta após remanejamento confirmado, mas quinta ocupada bloqueia',async()=>{
 const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs'),week=currentProgrammingWeek();
 const slot=(start='',end='')=>({name:'Roger',start,end});
 const row=(os,day,start='',end='')=>({os,day,description:'Serviço '+os,tag:'TESTE',planned_minutes:120,technicians:[slot(start,end)]});
 for(const unit of ['BV','DW']){
  const original=row('40540093','TERÇA'),other=row('40540091','TERÇA','08:00','10:00');
  const group={unit,planned:true,techs:['Roger'],items:[original,other]},jobs=[];
  const db=async(p,o)=>{if(p.includes('select=original_payload'))return [{original_payload:{source_id:'1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',groups:[group]}}];if(p.startsWith('vistoria_weekly_direct_binding?'))return [{unit,week,signature:C.directSignature([group],unit)}];if(p==='vistoria_weekly_direct_jobs'&&o?.method==='POST'){jobs.push(JSON.parse(o.body));return [];}return [];};
  const handler=makeHandler({auth:async()=>tech,db,hoursSync:async()=>({state:'synced'})});
  const body={action:'direct-log',week,id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',unit,planned:true,signature:C.directSignature([group],unit),row_key:C.directRowKey(original),start:'09:00',end:'11:00',technician:'Roger',executed:true};
  assert.equal((await invoke(handler,'POST',body)).status,409);assert.equal(jobs.length,0);
  original.day='QUINTA';
  const moved={...body,signature:C.directSignature([group],unit),row_key:C.directRowKey(original)};
  assert.equal((await invoke(handler,'POST',moved)).status,200);
  assert.equal(jobs[0].target.day,'QUINTA');
  other.day='QUINTA';
  assert.equal((await invoke(handler,'POST',{...moved,id:'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',signature:C.directSignature([group],unit)})).status,409);assert.equal(jobs.length,1);
 }
});

test('painel concilia programadas e corretivas por nome e dia em BV, DW e áreas futuras',async()=>{
 const {reconcileManagerHours}=await import('./weekly-fast-sync.mjs');
 const slot=(name,start='',end='',minutes=0)=>({name,start,end,minutes});
 const row=(os,day,technicians)=>({os,day,technicians,total_minutes:technicians.reduce((n,t)=>n+t.minutes,0)});
 const original={daily:{names:['Roger','Gabriel'],rows:[{day:'QUINTA',cells:[{value:'3:00',color:'#f8dedc'},{value:'0:00',color:'#57bb8a'}]}]},weekend:{names:['Gabriel','Roger'],rows:[{day:'SÁBADO',cells:[{value:'0:00'},{value:'0:00'}]}]},metrics:[{label:'Não Programado N° Ordens',value:'0'},{label:'Não Programado HH',value:'0:00'},{label:'Disponível padrão',value:'99,00'}]};
 for(const unit of ['BV','DW','ÁREA NOVA']){
  const p={unit,planned:true,techs:['Roger','Gabriel'],manager:structuredClone(original),items:[row('1','QUINTA',[slot('Roger','08:00','11:00',180),slot('Gabriel')])]};
  const c={unit,planned:false,techs:['Gabriel','Roger'],items:[row('10508823','QUINTA',[slot('Gabriel'),slot('Roger','11:00','13:00',120)]),row(10509403,'QUINTA',[slot('Gabriel'),slot('Roger','13:00','15:00',120)]),row('10509402','QUINTA',[slot('Gabriel'),slot('Roger','15:00','16:00',60)]),row('4','SÁBADO',[slot('Gabriel','08:00','09:00',60),slot('Roger')])]};
  const result=reconcileManagerHours(p,c);
  assert.equal(result.daily.rows.find(x=>x.day==='QUINTA').cells[0].value,'8:00');
  assert.equal(result.daily.rows.find(x=>x.day==='QUINTA').cells[0].color,'');
  assert.equal(result.daily.rows.find(x=>x.day==='QUINTA').cells[1].color,'#57bb8a');
  assert.equal(result.weekend.rows.find(x=>x.day==='SÁBADO').cells[0].value,'1:00');
  assert.equal(result.metrics[0].value,'4');assert.equal(result.metrics[1].value,'6:00');assert.equal(result.metrics[2].value,'99,00');
  assert.equal(result.validation.state,'corrected');assert.deepEqual(p.manager,original);
  const corrected=reconcileManagerHours({...p,manager:result},c);assert.equal(corrected.validation.state,'ok');
  const invalid=structuredClone(c);invalid.items[0].technicians[1].minutes=60;
  const review=reconcileManagerHours(p,invalid);assert.equal(review.validation.state,'review');assert.equal(review.daily.rows.find(x=>x.day==='QUINTA').cells[0].value,'3:00');assert.equal(review.metrics[1].value,'0:00');
  const ambiguous={...c,techs:['Roger','Roger']};assert.equal(reconcileManagerHours(p,ambiguous).validation.state,'review');
 }
});

test('não execução justificada exige status NÃO, identidade única e semana confirmada',()=>{
 const item={os:'20181141',tag:'FL05-MC6500',day:'SEXTA',executed:'NÃO'};
 const line='Semana '+w+' | OS 20181141 | FL05-MC6500 | SEXTA | Técnico: Roger | Motivo: Serviço remanejado para outra prioridade';
 const g={planned:true,items:[item],manager:{justifications:[line]}};
 assert.equal(C.notExecutedJustification(item,g,w),'Serviço remanejado para outra prioridade');
 assert.equal(C.notExecutedJustification({...item,executed:'SIM'},g,w),'');
 assert.equal(C.notExecutedJustification(item,g,'2026-12-07'),'');
 assert.equal(C.notExecutedJustification(item,{...g,planned:false},w),'');
 assert.equal(C.notExecutedJustification(item,{...g,items:[item,{...item}]},w),'');
 assert.equal(C.notExecutedJustification(item,{...g,manager:{justifications:[line.replace('Técnico:','Diferença HH | Técnico:')]}},w),'');
 assert.equal(C.notExecutedJustification(item,{...g,manager:{justifications:[]}},w),'');
 const ui=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');
 assert.match(ui,/data-not-executed="true"/);assert.match(ui,/Não executada — justificada/);assert.match(ui,/!teamDone&&!notReason/);
});


test('PDF gerencial consulta a origem atual para BV e DW e falha sem dados confirmados',async()=>{
 const {readLiveManager,currentProgrammingWeek}=await import('./api/weekly-v2.mjs');
 const w=currentProgrammingWeek();
 const labels=['Total programado HH','Quantidade de ordens programadas','Ordens concluídas','HH Realizado','Não Programado N° Ordens','Não Programado HH','Aderência à programação','Utilização padrão','Disponível padrão','Aderência ao HH Programado'];
 for(const unit of ['BV','DW']){
  const p=Array.from({length:35},()=>Array(15).fill('')),c=Array.from({length:35},()=>Array(15).fill(''));
  p[0][10]='Utilização Padrão';p[1]=['Ordem','TxtDesc.Oper.','Programação','Loc.instalação','HH Estimado','Executada','Roger','','','Total','Roger','Dias'];
  c[1]=['Ordem','TxtDesc.Oper.','Programação','Loc.instalação','HH','Roger','','','Total'];
  p[2].splice(0,6,'1','Teste','QUINTA','TAG','1','NÃO');p[2][9]='0:00';p[2][11]='QUINTA';p[2][10]='0:00';c[2]=['1','Teste','QUINTA','TAG','1','08:00','09:00','1:00','1:00'];
  labels.forEach((l,i)=>{p[7+i*2][10]=l;p[8+i*2][10]=i===4?'0':i===5?'0:00':'0';});
  p[28][10]='[VT abcdefabcdefabcdefabcdef] Semana '+w+' | OS 1 | TAG | QUINTA | Motivo: teste atualizado';
  p[29][10]='[VT abcdefabcdefabcdefabcdea] Semana '+C.addDays(w,-7)+' | OS 1 | TAG | QUINTA | Motivo: justificativa antiga';
  const names=['Programadas','Corretivas'].map(s=>s+' Instrumentação '+unit);
  const tools={mcp__Google_Drive__get_spreadsheet_metadata:async()=>({result:{sheets:names.map((title,i)=>({properties:{title,sheetId:unit==='BV'?[0,2093958954][i]:[1184093932,839412743][i],gridProperties:{columnCount:15,rowCount:35}}}))}}),mcp__Google_Drive__get_spreadsheet_range:async({sheet_name})=>({result:{values:sheet_name===names[0]?p:c}}),mcp__Google_Drive__get_spreadsheet_cells:async()=>({result:{sheets:[]}})};
  const result=await readLiveManager(unit,tools);assert.match(result.justifications[0],/teste atualizado/);assert.equal(result.justifications.length,1);assert.doesNotMatch(result.justifications.join(' '),/justificativa antiga/);assert.equal(result.daily.rows.find(r=>r.day==='QUINTA').cells[0].value,'1:00');assert.equal(result.metrics[4].value,'1');assert.equal(result.metrics[5].value,'1:00');assert.equal(result.unplanned_orders.length,1);assert.equal(result.unplanned_orders[0].os,'1');assert.equal(result.unplanned_orders[0].description,'Teste');assert.equal(result.unplanned_orders[0].tag,'TAG');assert.equal(result.unplanned_orders[0].total_minutes,60);assert.equal(result.unplanned_orders[0].technicians[0].name,'Roger');
  const handler=makeHandler({auth:async()=>tech,db:async p=>p.includes('vistoria_weekly_direct_binding?')?[{unit,week:w}]:[],liveManager:async u=>{assert.equal(u,unit);return result;}});
  const r=await invoke(handler,'POST',{action:'direct-manager-pdf',unit,week:w});assert.equal(r.status,200);assert.deepEqual(r.body.manager.justifications,result.justifications);
  const fail=await invoke(makeHandler({auth:async()=>tech,db:async p=>p.includes('vistoria_weekly_direct_binding?')?[{unit,week:w}]:[],liveManager:async()=>{throw Error('offline')}}),'POST',{action:'direct-manager-pdf',unit,week:w});assert.equal(fail.status,503);
  assert.equal((await invoke(makeHandler({auth:async()=>null}),'POST',{action:'direct-manager-pdf',unit,week:w})).status,403);
 }
 const ui=readFileSync('weekly-v2-ui.js','utf8');assert.match(ui,/action:'direct-manager-pdf'/);assert.match(ui,/const reportManager=fresh\.confirmed===true\?fresh\.manager:/);assert.match(ui,/await downloadManagerPdf\(unit,reportManager,fresh\.confirmed===true,selectedWeek\)/);
});

test('fila offline mantém lançamentos isolados por conta e por semana e os reenvia com o mesmo identificador',async()=>{
 const store=new Map(),cl=x=>x===undefined?undefined:structuredClone(x);
 let version=0;
 function transaction(){
  let pending=0,aborted=false,closed=false;
  const t={error:null,oncomplete:null,onerror:null,onabort:null,abort(){aborted=true;queueMicrotask(()=>t.onabort?.());}};
  const finish=()=>{if(!pending&&!closed&&!aborted){closed=true;queueMicrotask(()=>t.oncomplete?.());}};
  const request=operation=>{const q={result:null,onsuccess:null};pending++;queueMicrotask(()=>{if(!aborted){try{q.result=cl(operation());q.onsuccess?.();}catch(e){t.error=e;t.onerror?.();}}pending--;finish();});return q;};
  t.objectStore=name=>{const m=store.get(name);return {get:k=>request(()=>m.get(k)),getAll:()=>request(()=>[...m.values()]),put:v=>request(()=>m.set(v.key,cl(v))&&v.key),delete:k=>request(()=>m.delete(k))};};
  t.finish=finish;return t;
 }
 const db={objectStoreNames:{contains:name=>store.has(name)},createObjectStore:name=>store.set(name,new Map()),transaction,close(){}};
 const indexedDB={open(name,v){assert.equal(name,'vistoria-weekly-offline-v1');const q={result:db,onsuccess:null,onupgradeneeded:null};queueMicrotask(()=>{if(v>version){version=v;q.onupgradeneeded?.();}q.onsuccess?.();});return q;}};
 const crypto={randomUUID:()=>globalThis.crypto.randomUUID()};
 function boot(online){const navigator={onLine:online};const ctx={indexedDB,structuredClone,crypto,navigator,VistoriaWeeklyCore:C};vm.runInNewContext(readFileSync('weekly-offline.js','utf8'),ctx);return {O:ctx.VistoriaWeeklyOffline,navigator};}
 let {O,navigator}=boot(false);
 const subject='conta-1',another='conta-2',row={os:'101',tag:'TAG',description:'Teste',day:'SEGUNDA'},id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',body={id,action:'direct-log',unit:'BV',planned:true,row_key:C.directRowKey(row),technician:'Teste',signature:'sig',start:'07:00',end:'08:00'};
 const data={member:{subject},direct:{current_week:w,groups:[]}};
 await O.saveSnapshot(subject,w,data);assert.equal((await O.snapshot(subject,w)).data.member.subject,subject);assert.equal(await O.snapshot(another,w),null);assert.equal(await O.snapshot(subject,'2026-12-07'),null);
 await O.enqueue(subject,w,body,row);
 await assert.rejects(O.enqueue(subject,w,{...body,id:'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'},row),/alteração local pendente/);
 await O.enqueue(another,w,body,row);
 assert.equal((await O.list(subject)).length,1);assert.equal((await O.list(another)).length,1);
 ({O,navigator}=boot(false)); // Fecha e reabre o aplicativo com o mesmo IndexedDB.
 assert.equal((await O.list(subject))[0].id,id);assert.equal((await O.run(subject,()=>assert.fail('sem rede'))).pending,0);
 navigator.onLine=true;let calls=0;
 const request=async(method,week,b)=>{assert.equal(method,'POST');assert.equal(week,w);assert.equal(b.id,id);assert.equal(b.offline_subject,subject);assert.ok(b.offline_recorded_at);calls++;if(calls===1)throw TypeError('rede interrompida');return {state:'pending'};};
 await O.run(subject,request);assert.equal((await O.list(subject))[0].state,'pending');
 await O.run(subject,request);assert.equal(calls,2);assert.equal((await O.list(subject)).length,0);assert.equal((await O.list(another)).length,1);
 await O.enqueue(subject,w,{...body,id:'cccccccc-cccc-4ccc-cccc-cccccccccccc'},row);
 await O.run(subject,async()=>{throw Object.assign(Error('Os horários anteriores mudaram.'),{status:409});});assert.equal((await O.list(subject))[0].state,'conflict');
 await O.run(subject,()=>assert.fail('conflito não pode ser reenviado sozinho'));
 // Old releases stored a transient binding failure as a permanent conflict.
 const retryId='dddddddd-dddd-4ddd-addd-dddddddddddd',row2={...row,os:'102'};
 await O.enqueue(subject,w,{...body,id:retryId,row_key:C.directRowKey(row2)},row2);
 const saved=store.get('jobs').get(JSON.stringify([subject,retryId]));
 store.get('jobs').set(saved.key,{...saved,state:'conflict',detail:'Aguardando atualização da programação vinculada. Nenhum lançamento efetuado.'});
 let attempts=0;
 await O.run(subject,async(method,week,b)=>{assert.equal(b.id,retryId);assert.equal(b.start,'07:00');assert.equal(b.end,'08:00');attempts++;throw Object.assign(Error('Há horas aguardando envio da programação anterior. Confira Envios.'),{status:409});});
 assert.equal((await O.list(subject)).find(j=>j.id===retryId).state,'pending');
 await O.run(subject,async(method,week,b)=>{assert.equal(b.id,retryId);attempts++;return {state:'pending'};});
 assert.equal(attempts,2);assert.deepEqual((await O.list(subject)).map(j=>j.state),['conflict']);assert.equal((await O.list(another)).length,1);
 // A deliberate retry uses the same id and still cannot bypass actual conflict validation.
 assert.equal(await O.retry('outra-conta','cccccccc-cccc-4ccc-cccc-cccccccccccc'),false);assert.equal(await O.retry(subject,'cccccccc-cccc-4ccc-cccc-cccccccccccc'),true);
 await O.run(subject,async(method,week,b)=>{assert.equal(b.id,'cccccccc-cccc-4ccc-cccc-cccccccccccc');throw Object.assign(Error('Os horários anteriores mudaram.'),{status:409});});assert.equal((await O.list(subject))[0].state,'conflict');
 for(const message of ['Programação da área indisponível','Programação indisponível ou equipe em atualização. Horários preservados.','Outro apontamento foi recebido ou a programação mudou. Atualize a lista antes de tentar novamente.','Aguardando atualização da semana na planilha. Nenhum lançamento efetuado.'])assert.equal(O.temporary({status:409,message}),true);
 for(const message of ['Os horários anteriores mudaram.','Já existem horários nesta coluna. Use Editar horas.','OS ambígua ou alterada na planilha. Atualize a lista.'])assert.equal(O.temporary({status:409,message}),false);
});
test('servidor recusa replay de apontamento pertencente a outra conta antes de acessar a planilha',async()=>{
 const handler=makeHandler({auth:async()=>tech,db:async()=>assert.fail('não pode acessar banco ou planilha')});
 const r=await invoke(handler,'POST',{week:w,action:'direct-log',offline_subject:'outra-conta'});
 assert.equal(r.status,403);
});
test('offline preserva fluxo de horas, não execução e remanejamento com confirmação da planilha',()=>{
 const ui=readFileSync('weekly-v2-ui.js','utf8'),off=readFileSync('weekly-offline.js','utf8'),sw=readFileSync('sw.js','utf8'),api=readFileSync('api/weekly-v2.mjs','utf8');
 for(const src of [ui,off,sw])assert.doesNotThrow(()=>new vm.Script(src));
 assert.match(ui,/await O\.enqueue\(subject,w,b,row/);assert.match(ui,/sendOrQueue\(\{action:'direct-not-executed'/);assert.match(ui,/sendOrQueue\(\{action:'direct-move-day'/);assert.match(ui,/sendOrQueue\(b,target\)/);assert.match(ui,/loadWeeklySnapshot\(current\)/);
 assert.match(off,/rebaseDirectSubmission/);assert.match(off,/offline_subject:subject/);assert.match(sw,/vistoria-weekly-offline/);assert.match(api,/offline_subject!==member\.google_subject/);
});


test('renomeação de técnico altera somente os cabeçalhos, sem tocar em HH',async()=>{
 const header=['Ordem','TxtDesc.Oper.','Programação','Loc.instalação','HH Estimado','Executada','Teste A','','','Teste B','','','Total','Teste A','Teste B','Dias'];
 const job={id:rosterTestId,unit:'BV',planned:true,operation:'rename',old_name:'Teste A',new_name:'Nome Novo',expected_techs:['Teste A','Teste B']};const writes=[],states=[];
 const tools={mcp__Google_Drive__get_spreadsheet_metadata:async()=>({result:{sheets:[{properties:{sheetId:0,title:'Programadas Instrumentação BV',gridProperties:{columnCount:16,rowCount:4}}}]}}),mcp__Google_Drive__get_spreadsheet_range:async({range})=>{assert.equal(range,'A2:P2');return {result:{values:[header.slice()]}};},mcp__Google_Drive__batch_update_spreadsheet:async({requests})=>{writes.push(...requests);for(const r of requests){assert.equal(r.updateCells.start.rowIndex,1);assert.equal(r.updateCells.fields,'userEnteredValue');}header[6]='Nome Novo';header[13]='Nome Novo';}};
 const db=async(path,opts)=>path.startsWith('vistoria_weekly_roster_jobs?state=')?[job]:path.startsWith('vistoria_weekly_direct_jobs?')?[]:opts?.method==='PATCH'?(states.push(JSON.parse(opts.body).state),[{id:job.id}]):assert.fail(path);
 const result=await syncWeeklyRoster(tools,async()=>{},db,rosterTestId);assert.equal(result.rosterSynced,1);assert.deepEqual(states,['synced']);assert.deepEqual(writes.map(r=>r.updateCells.start.columnIndex),[6,13]);
});
test('retirada segura bloqueia profissional com horas sem escrever na planilha',async()=>{
 const f=rosterFixture();f.job.operation='remove-empty';const read=f.tools.mcp__Google_Drive__get_spreadsheet_range;
 f.tools.mcp__Google_Drive__get_spreadsheet_range=async args=>args.range==='A3:M4'?{result:{values:[['1','Teste','SEGUNDA','TAG',1,'SIM','07:00','08:00','01:00','','','00:00','01:00']]}}:read(args);
 f.tools.mcp__Google_Drive__get_spreadsheet_cells=async()=>({result:{sheets:[{properties:{sheetId:0},data:[{startColumn:6,rowData:[{values:[{formattedValue:'07:00',userEnteredValue:{numberValue:7/24}},{formattedValue:'08:00',userEnteredValue:{numberValue:8/24}}]}]},{startColumn:5,rowData:[{values:[{formattedValue:'SIM',userEnteredValue:{stringValue:'SIM'}}]}]}]}]}});
 const result=await syncWeeklyRoster(f.tools,f.refresh,f.db,rosterTestId);assert.equal(result.rosterConflicts.length,1);assert.equal(f.writes.length,0);assert.match(result.rosterConflicts[0].reason,/possui horas/);
});

test('justificativas da mesma OS/técnico/dia/semana agrupam sem perder histórico',()=>{
 const base='Semana 2026-11-30 | OS 20181343 | FL05-MC4530-BB72C | QUINTA | Técnico: Douglas | Registrado por: Douglas Rodrigues | Motivo: ';
 const lines=[base+'Falha do programador, foi pedido montagem de andaime, porém não entrou na programação deles.',base+'Falha na programação de andaime pelo PCM.'];
 const records=C.groupManagerJustifications(lines);
 assert.equal(records.length,1);assert.equal(records[0].fields.Motivo,'Falha na programação de andaime pelo PCM.');assert.equal(records[0].history[0].raw,lines[0]);assert.equal(records[0].orderBasis,'source');assert.equal(lines.length,2);
});
test('data explícita determina versão vigente, sem depender da ordem da planilha',()=>{
 const base='Semana 2026-11-30 | OS 20181343 | TAG | QUINTA | Técnico: Douglas | Data/hora: ';
 const records=C.groupManagerJustifications([base+'04/12/2026, 16:00:00 | Motivo: Novo',base+'03/12/2026, 16:00:00 | Motivo: Antigo']);
 assert.equal(records[0].fields.Motivo,'Novo');assert.equal(records[0].history[0].fields.Motivo,'Antigo');assert.equal(records[0].orderBasis,'timestamp');
});
test('não mistura diferentes técnicos, semanas, dias, TAGs, tipos ou registros incompletos',()=>{
 const base='Semana 2026-11-30 | OS 123 | TAG | QUINTA | Técnico: Douglas | Motivo: Teste';
 const list=[base,base.replace('Douglas','Alexandre'),base.replace('QUINTA','SEXTA'),base.replace('2026-11-30','2026-12-07'),base.replace('TAG','TAG2'),base.replace('Técnico:','Diferença HH | Técnico:'),base.replace('QUINTA','Remanejamento programada'), 'OS 123 | Motivo: Manual','OS 123 | Motivo: Manual'];
 assert.equal(C.groupManagerJustifications(list).length,list.length);
});

test('virada do calendário preserva semana confirmada e impede nova justificativa sem renovação da origem',async()=>{
 const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs');const week=currentProgrammingWeek(),old=C.addDays(week,-7);let writes=0;
 const handler=makeHandler({auth:async()=>tech,db:async p=>p.includes('vistoria_weekly_direct_binding?')?[{unit:'BV',week:old,signature:'sig'}]:[],notExecuted:async()=>{writes++;return {state:'synced'};}});
 const result=await invoke(handler,'POST',{week,action:'direct-not-executed',unit:'BV',row_key:'row',signature:'sig',technician:'Roger',reason:'Teste'});
 assert.equal(result.status,409);assert.equal(writes,0);assert.match(result.body.error,/Aguardando atualização/);
});

test('semana vinculada editável depois da virada; outra área pode avançar separadamente',async()=>{
 const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs');const current=currentProgrammingWeek(),old=C.addDays(current,-7);
 const groups=[{unit:'BV',planned:true,techs:['Gabriel'],items:[]}],sig=C.directSignature(groups,'BV');let writes=0;
 const handler=makeHandler({auth:async()=>tech,db:async p=>p.includes('vistoria_weekly_direct_binding?')?[{unit:'BV',week:old,signature:sig}]:p.includes('select=original_payload')?[{original_payload:{source_id:rosterSheetId,groups}}]:[],notExecuted:async()=>{writes++;return {state:'synced'}}});
 const body={week:old,action:'direct-not-executed',unit:'BV',row_key:'row',signature:sig,technician:'Gabriel',reason:'Teste'};
 assert.equal((await invoke(handler,'POST',body)).status,200);assert.equal(writes,1);
 assert.equal((await invoke(handler,'POST',{...body,week:current})).status,409);assert.equal(writes,1);
 groups[0].items.push({os:'NOVA'});assert.equal((await invoke(handler,'POST',body)).status,409);assert.equal(writes,1);
 const fresh={current_week:current,periods:{BV:{week:old,ready:true},DW:{week:current,ready:true}}};
 assert.equal(C.directPeriodReady(fresh,'BV',old),true);assert.equal(C.directPeriodReady(fresh,'BV',current),false);assert.equal(C.directPeriodReady(fresh,'DW',current),true);
});

test('limpa geral de HH com mesmas OS não permite gravar semana antiga',()=>{const old=[{unit:'BV',planned:true,items:[{total_minutes:60},{total_minutes:120}]}],empty=[{unit:'BV',planned:true,items:[{total_minutes:0},{total_minutes:0}]}];assert.equal(C.directMassReset(old,empty,'BV'),true);assert.equal(C.directMassReset(old,empty,'DW'),false);assert.equal(C.directMassReset(old,[{unit:'BV',planned:true,items:[{total_minutes:60},{total_minutes:0}]}],'BV'),false);});
test('Gabriel lança na semana vinculada e nunca na semana seguinte sem confirmação',async()=>{const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs'),current=currentProgrammingWeek(),week=C.addDays(current,-7);const group={unit:'BV',planned:true,techs:['Gabriel'],items:[{os:'101',description:'Teste',day:'SEGUNDA',tag:'TAG',planned_minutes:60,technicians:[{name:'Gabriel',start:'',end:''}]}]};const signature=C.directSignature([group],'BV');let jobs=[];const db=async(p,o)=>{if(p.includes('select=original_payload'))return [{original_payload:{source_id:rosterSheetId,groups:[group]}}];if(p.startsWith('vistoria_weekly_direct_binding?'))return [{unit:'BV',week,signature}];if(p==='vistoria_weekly_direct_jobs'&&o?.method==='POST'){jobs.push(JSON.parse(o.body));return [];}return [];};const handler=makeHandler({auth:async()=>({...tech,technician_name:'Gabriel'}),db,hoursSync:async()=>({state:'synced'})});const b={action:'direct-log',week,id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',unit:'BV',planned:true,signature,row_key:C.directRowKey(group.items[0]),start:'08:00',end:'09:00',technician:'Gabriel'};assert.equal((await invoke(handler,'POST',b)).status,200);assert.equal(jobs[0].week,week);assert.equal((await invoke(handler,'POST',{...b,week:current})).status,409);group.items.push({os:'NEW'});assert.equal((await invoke(handler,'POST',b)).status,409);assert.equal(jobs.length,1);});


test('seletor de semana anterior carrega arquivo de cada área, sem expor programação atual nem habilitar escrita',async()=>{
 const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs'),current=currentProgrammingWeek(),previous=C.addDays(current,-7),missing=C.addDays(current,-14);
 const pair=(unit,os,mins)=>[true,false].map(planned=>({unit,planned,techs:['Edriel'],items:planned?[{os,description:'Atividade',day:'SEGUNDA',tag:'FL05-MC4500',planned_minutes:120,total_minutes:mins,technicians:[{name:'Edriel',start:'07:00',end:'08:00',minutes:mins}]}]:[]}));
 const live=[...pair('BV','NEW-BV',0),...pair('DW','NEW-DW',0)],archives={BV:pair('BV','OLD-BV',60),DW:pair('DW','OLD-DW',120)};
 const bindings=['BV','DW'].map(unit=>({unit,week:current,signature:C.directSignature(live,unit)}));
 const db=async p=>{
  if(p.includes('select=original_payload'))return [{original_payload:{source_id:'1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',groups:live}}];
  if(p.startsWith('vistoria_weekly_direct_binding?'))return bindings;
  if(p.startsWith('vistoria_weekly_manager_archive?')&&p.includes('week=eq.'+previous)){const unit=p.match(/unit=eq\.(BV|DW)/)?.[1];return unit?[{groups:archives[unit],captured_at:previous+'T12:00:00Z'}]:[];}
  return [];
 };
 const handler=makeHandler({auth:async()=>({...tech,role:'admin'}),db});
 const get=async week=>{const o={};await handler({method:'GET',query:{week,direct:'1'},headers:{}},{setHeader(){},status(s){o.status=s;return this},json(b){o.body=b;return this}});assert.equal(o.status,200);return o.body.direct;};
 const past=await get(previous);
 for(const unit of ['BV','DW']){assert.equal(past.periods[unit].week,previous);assert.equal(past.periods[unit].archived,true);assert.equal(past.periods[unit].ready,false);assert.equal(past.groups.find(g=>g.unit===unit&&g.planned).items[0].os,'OLD-'+unit);}
 const absent=await get(missing);assert.ok(absent.groups.every(g=>g.items.length===0));assert.ok(Object.values(absent.periods).every(p=>p.archive_missing&&!p.ready));
 const active=await get(current);assert.ok(Object.values(active.periods).every(p=>p.ready));assert.equal(active.groups.find(g=>g.unit==='BV'&&g.planned).items[0].os,'NEW-BV');
 const ui=readFileSync('weekly-v2-ui.js','utf8');assert.match(ui,/Histórico arquivado/);assert.match(ui,/sourcePeriod\(\)\?\.archived===true/);
});
test('detalhamento gerencial não programado preserva cada registro e distingue zero de indisponível',()=>{const group={unit:'BV',planned:false,items:[{os:'001',description:'Falha de bomba',tag:'TAG-1',day:'TERÇA',total_minutes:0,technicians:[{name:'A',start:'',end:'',minutes:0}]},{os:'001',description:'Reparo em outro dia',tag:'TAG-1',day:'QUINTA',total_minutes:90,technicians:[{name:'[INATIVO] B',start:'08:00',end:'09:30',minutes:90}]},{os:'003',description:'Sem informação',total_minutes:null,technicians:[]}]};const rows=C.managerUnplanned(group);assert.equal(rows.length,3);assert.equal(rows[0].os,'001');assert.equal(rows[0].total_minutes,0);assert.equal(rows[0].technicians.length,0);assert.equal(rows[1].technicians[0].name,'B');assert.equal(rows[1].total_minutes,90);assert.equal(rows[2].total_minutes,null);assert.equal(C.managerUnplanned(null),null);assert.deepEqual(C.managerUnplanned({planned:false,items:[]}),[]);assert.equal(C.managerUnplanned({planned:true,items:[]}),null);const ui=readFileSync('weekly-v2-ui.js','utf8');assert.match(ui,/reportPart='OS não programadas'/);assert.match(ui,/Atividade: '\+item.description/);assert.match(ui,/record\(\{lines,color:amber\}\)/);});

test('fila do aparelho conserva a última consulta válida somente para a mesma conta',async()=>{
 const ui=readFileSync('weekly-v2-ui.js','utf8');
 const source=ui.slice(ui.indexOf(' let localJobsSubject='),ui.indexOf(' async function loadWeeklySnapshot('));
 let subject='conta-a';
 const reads=[];
 const offline={list:()=>new Promise((resolve,reject)=>reads.push({resolve,reject})),reportPending:row=>row};
 const queue=vm.runInNewContext('let localJobs=[];'+source+';({readLocalJobs,rows:()=>localJobs.join(),unavailable:()=>localJobsUnavailable})',{offlineSubject:()=>subject,O:offline});
 const slow=queue.readLocalJobs(),fresh=queue.readLocalJobs();
 reads[1].resolve(['OS-2']);await fresh;
 reads[0].resolve(['OS-1']);await slow;
 assert.equal(queue.rows(),'OS-2');
 const failed=queue.readLocalJobs();reads[2].reject(Error('Falha de leitura'));await failed;
 assert.equal(queue.rows(),'OS-2');assert.equal(queue.unavailable(),true);
 const previous=queue.readLocalJobs();subject='conta-b';
 const next=queue.readLocalJobs();assert.equal(queue.rows(),'');
 reads[4].reject(Error('Falha de leitura'));await next;
 reads[3].resolve(['OS-3']);await previous;
 assert.equal(queue.rows(),'');assert.equal(queue.unavailable(),true);
 const recovered=queue.readLocalJobs();reads[5].resolve([]);await recovered;
 assert.equal(queue.unavailable(),false);
});

// Contingência: o mesmo worker autenticado mantém as rotinas fora da Vercel.
test('manutenção compartilhada respeita horário e distribui tarefas',async()=>{
 const {maintenanceSlot,runMaintenance}=await import('./api/weekly-fast-sync.mjs');
 const at=s=>new Date('2026-12-16T'+s+'Z');
 assert.equal(maintenanceSlot(at('11:05:00')),'pdf');
 assert.equal(maintenanceSlot(at('19:35:00')),'leader');
 assert.equal(maintenanceSlot(at('13:01:00')),'reports');
 assert.equal(maintenanceSlot(at('13:03:00')),'availability');
 assert.equal(maintenanceSlot(at('02:01:00')),null);
 assert.equal(maintenanceSlot(new Date('2026-12-19T13:01:00Z')),null);
 let calls=0;const opts={db:async()=>{throw Error('unexpected DB');},started:100,clock:()=>100,now:at('13:01:00'),report:async(id,{db,now})=>{calls++;assert.equal(id,null);assert.equal(now.toISOString(),at('13:01:00').toISOString());return {sent:2};}};
 assert.deepEqual(await runMaintenance(opts),{task:'reports',state:'ok',sent:2});
 assert.deepEqual(await runMaintenance({...opts,clock:()=>20000}),{task:'reports',state:'budget'});
 assert.deepEqual(await runMaintenance({...opts,now:at('02:01:00')}),{state:'deferred'});
 assert.equal(calls,1);
});

test('lixeira automática mantém a rotina de retenção e trava antes da liberação',async()=>{
 const {maintenanceSlot,runMaintenance,createHandler}=await import('./api/weekly-fast-sync.mjs');
 const now=new Date('2026-12-19T06:10:00Z');
 assert.equal(maintenanceSlot(now),'trash');
 assert.equal(maintenanceSlot(new Date('2026-12-19T06:00:00Z')),null);
 const db=async()=>{throw Error('sem banco real');};
 const result=await runMaintenance({db,started:100,clock:()=>100,now,trash:async opts=>{assert.equal(opts.db,db);assert.equal(opts.budget,45000);return {expired:1,deleted:1,failed:0};}});
 assert.deepEqual(result,{task:'trash',state:'ok',expired:1,deleted:1,failed:0});
 const calls=[];const fakeDb=async p=>{if(p.includes('fast_acquire')){calls.push('acquire');return {mode:'active',lease:'test'};}if(p.includes('fast_finish')){calls.push('finish');return true;}throw Error('sem banco real');};
 const handler=createHandler({db:fakeDb,canEdit:async()=>true,run:async()=>({synced:0,conflicts:[]}),retryRoster:async()=>({rosterSynced:0,rosterConflicts:[]}),maintenanceRun:async()=>{calls.push('maintenance');return {state:'ok'};},archiveSync:async()=>({state:'ok'})});
 let status;await handler({method:'POST',headers:{authorization:'Bearer '+'a'.repeat(64)}},{setHeader(){},status(s){status=s;return this},json(){}});
 assert.equal(status,200);assert.deepEqual(calls,['acquire','finish','maintenance']);
});

test('rotina prioriza HH pendente quando existe referência confirmada',async()=>{
 const {runWeeklyFastSync}=await import('./weekly-fast-sync.mjs');
 const order=[];
 const stats=await runWeeklyFastSync({
  db:async p=>p.includes('direct_jobs')?[{id:'job'}]:[{original_payload:{source_id:'1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',groups:[{}]}}],
  refresh:async()=>{order.push('refresh');return {summary:[]};},
  sync:async()=>{order.push('sync');return {pending:1,synced:1,conflicts:[]};}
 });
 assert.deepEqual(order,['sync','refresh']);assert.equal(stats.synced,1);
});
test('rotina sem referência inicializa a planilha antes de escrever; leitura não escreve',async()=>{
 const {runWeeklyFastSync}=await import('./weekly-fast-sync.mjs');
 const order=[],options={db:async p=>p.includes('direct_jobs')?[{id:'job'}]:[],refresh:async()=>{order.push('refresh');return {summary:[]};},sync:async()=>{order.push('sync');return {pending:0,synced:0,conflicts:[]};}};
 await runWeeklyFastSync(options);assert.deepEqual(order,['refresh','sync']);
 order.length=0;await runWeeklyFastSync({...options,readOnly:true});assert.deepEqual(order,['refresh']);
});

test('salvamento rápido confirma somente após gravar na fila e não aguarda a planilha',async()=>{
 const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs');
 const week=currentProgrammingWeek(),group={unit:'BV',planned:true,techs:['Edriel'],items:[{os:'1',description:'Teste',tag:'TAG',day:'SEGUNDA',planned_minutes:480,technicians:[{name:'Edriel',start:'',end:''}]}]};
 const signature=C.directSignature([group],'BV');let stored=null,writes=0,syncs=0;
 const db=async(p,o)=>{
  if(p.includes('select=original_payload'))return [{original_payload:{source_id:'1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',groups:[group]}}];
  if(p.startsWith('vistoria_weekly_direct_binding?'))return [{unit:'BV',week,signature}];
  if(p==='vistoria_weekly_direct_jobs'&&o?.method==='POST'){writes++;stored={...JSON.parse(o.body),state:'pending',created_at:new Date().toISOString()};return [];}
  if(p.includes('actor=eq.testsubject')&&p.includes('id=eq.'))return stored?[stored]:[];
  return [];
 };
 const handler=makeHandler({auth:async()=>tech,db,hoursSync:async()=>{syncs++;return {state:'synced'};}});
 const b={action:'direct-log',queue_only:true,week,id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',unit:'BV',planned:true,signature,row_key:C.directRowKey(group.items[0]),start:'08:00',end:'16:00',executed:true,technician:'Edriel'};
 const first=await invoke(handler,'POST',b);assert.equal(first.status,200);assert.equal(first.body.state,'pending');assert.equal(first.body.job.id,b.id);assert.equal(first.body.job.end_min-first.body.job.start_min,480);assert.equal(writes,1);assert.equal(syncs,0);
 const repeat=await invoke(handler,'POST',b);assert.equal(repeat.body.state,'pending');assert.equal(writes,1);assert.equal(syncs,0);
});

test('replay offline prevalece nos horários da mesma OS sem apagar os outros lançamentos',async()=>{
 const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs');
 const week=currentProgrammingWeek(),unit='BV',stamp=new Date().toISOString(),name='Roger';
 const row={os:'101',description:'Atividade',tag:'TAG',day:'QUINTA',planned_minutes:60,technicians:[{name,start:'08:00',end:'10:00'},{name:'Douglas',start:'08:00',end:'09:00'}]};
 const other={os:'102',description:'Outra',tag:'TAG',day:'QUINTA',planned_minutes:60,technicians:[{name,start:'12:00',end:'14:00'}]};
 const group={unit,planned:true,techs:[name,'Douglas'],items:[row,other]},signature=C.directSignature([group],unit),jobs=[];
 const db=async(p,o)=>{if(p.includes('select=original_payload'))return [{original_payload:{source_id:rosterSheetId,groups:[group]}}];if(p.startsWith('vistoria_weekly_direct_binding?'))return [{unit,week,signature}];if(p==='vistoria_weekly_direct_jobs'&&o?.method==='POST'){jobs.push(JSON.parse(o.body));return [];}return [];};
 const handler=makeHandler({auth:async()=>tech,db,hoursSync:async()=>({state:'synced'})});
 const base={action:'direct-log',week,id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',unit,planned:true,signature,row_key:C.directRowKey(row),start:'09:00',end:'11:00',technician:name,executed:true};
 const replay={...base,offline_subject:tech.google_subject,offline_recorded_at:stamp};
 assert.equal((await invoke(handler,'POST',base)).status,409);
 assert.equal((await invoke(handler,'POST',replay)).status,200);
 assert.equal(jobs[0].target.offline_priority,true);assert.equal(jobs[0].target.offline_previous_start,'08:00');assert.equal(jobs[0].target.offline_previous_end,'10:00');assert.equal(jobs[0].start_min,540);
 assert.equal((await invoke(handler,'POST',{...replay,edit:true,previous_start:'07:00',previous_end:'08:00'})).status,200);
 assert.equal((await invoke(handler,'POST',{...replay,start:'11:00',end:'13:00'})).status,409);
 assert.equal((await invoke(handler,'POST',{...replay,offline_subject:'outra-conta'})).status,403);
 assert.equal((await invoke(handler,'POST',{...replay,offline_recorded_at:'2020-01-01'})).status,409);
 assert.equal((await invoke(handler,'POST',{...replay,reset:true,previous_start:'07:00',previous_end:'08:00'})).status,409);
 assert.equal(jobs.length,2);assert.equal(row.technicians[1].end,'09:00');
 const fresh={current_week:week,signatures:{BV:signature},groups:[group]};
 assert.equal(C.rebaseDirectSubmission({...replay,signature:'old'},fresh,week,name).signature,signature);
 assert.throws(()=>C.rebaseDirectSubmission(base,fresh,week,name));
 assert.throws(()=>C.rebaseDirectSubmission({...replay,row_key:'missing'},fresh,week,name));
});

test('gravador offline substitui apenas as duas células de horário e preserva fórmulas',async()=>{
 const {registeredAreaSpecs,registeredGroup}=await import('./weekly-area-registry.mjs');
 const {weeklyHHFormulaRepair,weeklyRowFormulaPlan,weeklyFormulaRequests}=await import('./weekly-fast-sync.mjs');
 const source=readFileSync('weekly-fast-sync.mjs','utf8');
 const sync=vm.runInNewContext(source.slice(source.indexOf('async function syncDirectInstrumentation('),source.indexOf('// The queue takes priority'))+'\nsyncDirectInstrumentation',{registeredAreaSpecs,registeredGroup,weeklyHHFormulaRepair,weeklyRowFormulaPlan,weeklyFormulaRequests,weeklyCol:i=>String.fromCharCode(65+i),weeklyLayout:()=>({techs:['Roger','Douglas']}),markerAhead:()=>false});
 const {currentProgrammingWeek}=await import('./api/weekly-v2.mjs');
 const week=currentProgrammingWeek(),name='Programadas BV INTS',unit='BV';
 const row=['101','Atividade','QUINTA','TAG','1','SIM','08:00','10:00','02:00','08:00','09:00','01:00','03:00'];
 const header=['Ordem','','','','HH Estimado','','Roger','','','Douglas','','','Total'];
 const target={os:row[0],description:row[1],day:row[2],tag:row[3],offline_priority:true,work_schedule:{offline_replay:true}};
 const group={unit,name,planned:true,techs:['Roger','Douglas'],items:[{...target,planned_minutes:60}]};
 const signature=C.directSignature([group],unit),job={id:'j1',unit,week,signature,planned:true,technician:'Roger',target,start_min:540,end_min:660,executed:true};
 let ownFormula='=IF(COUNT(G3:H3)<2;0;MOD(H3-G3;1))',repairExpected=false;
 const cell=(v,i)=>({formattedValue:v,userEnteredValue:[8,11,12].includes(i)?{formulaValue:({8:ownFormula,11:'=IF(COUNT(J3:K3)<2;0;MOD(K3-J3;1))',12:'=SUM(I3;L3)'})[i]}:{stringValue:v},...([8,11,12].includes(i)?{effectiveValue:{numberValue:({8:2,11:1,12:3})[i]/24}}:{})});
 let writes=0,final=[];
 const tools={mcp__Google_Drive__get_spreadsheet_metadata:async()=>({result:{sheets:[{properties:{sheetId:0,title:name,gridProperties:{rowCount:3}}}]}}),mcp__Google_Drive__get_spreadsheet_cells:async({ranges})=>({result:{sheets:[{properties:{title:name},data:[{rowData:[{values:ranges[0].includes('!A2:')?header.map((v,i)=>cell(v,i)):row.map(cell)}]}]}]}}),mcp__Google_Drive__get_spreadsheet_range:async({range})=>({result:{values:range.startsWith('A2:')?[header,row]:[row]}}),mcp__Google_Drive__batch_update_spreadsheet:async({requests})=>{writes++;assert.equal(requests.length,1);const u=requests[0].updateCells;if(repairExpected){assert.equal(u.range.startColumnIndex,8);assert.equal(u.range.endColumnIndex,9);ownFormula=u.rows[0].values[0].userEnteredValue.formulaValue;assert.equal(ownFormula,'=IF(COUNT(G3:H3)<2;0;MOD(H3-G3;1))');}else{assert.equal(u.range.startColumnIndex,6);assert.equal(u.range.endColumnIndex,8);row[6]='09:00';row[7]='11:00';}}};
 const db=async(path,opts)=>{if(opts?.method==='PATCH'){final.push(JSON.parse(opts.body));return [job];}if(path.includes('sheet_reference'))return [{original_payload:{source_id:rosterSheetId,groups:[group]}}];if(path.includes('direct_binding'))return [{unit,week,signature}];return [job];};
 const result=await sync(tools,C,db,Date.now()+5000,'j1');assert.equal(result.synced,1,JSON.stringify(result));assert.equal(writes,1);assert.equal(row[9],'08:00');assert.equal(row[10],'09:00');assert.match(final[0].detail,/Prioridade offline.*08:00.*10:00/);
 job.target.offline_priority=false;job.start_min=600;job.end_min=720;const denied=await sync(tools,C,db,Date.now()+5000,'j1');assert.equal(denied.synced,0);assert.equal(writes,1);
 // A replay with hours already saved must repair only the displaced HH formula.
 job.target.offline_priority=true;job.start_min=540;job.end_min=660;repairExpected=true;ownFormula='=IF(COUNT(G5:H5)<2;0;MOD(H5-G5;1))';
 const repaired=await sync(tools,C,db,Date.now()+5000,'j1');assert.equal(repaired.synced,1,JSON.stringify(repaired));assert.equal(writes,2);assert.equal(row[6],'09:00');assert.equal(row[7],'11:00');
 ownFormula='=8/24';const unsafe=await sync(tools,C,db,Date.now()+5000,'j1');assert.equal(unsafe.synced,0);assert.equal(writes,2);assert.match(unsafe.conflicts[0].reason,/Fórmula HH fora do padrão/);
});

// Regression: BVFR semana 53, R3 copied from P5/Q5 (and #REF in later rows).
test('HH detecta e corrige apenas fórmula canônica deslocada, nunca fórmulas desconhecidas',async()=>{
 const {weeklyHHFormulaRepair}=await import('./weekly-fast-sync.mjs');
 const expected='=IF(COUNT(P3:Q3)<2;0;MOD(Q3-P3;1))';
 assert.equal(weeklyHHFormulaRepair(expected,15,3),null);
 assert.equal(weeklyHHFormulaRepair('=IF(COUNT(P5:Q5)<2;0;MOD(Q5-P5;1))',15,3),expected);
 assert.equal(weeklyHHFormulaRepair('=IF(COUNT(#REF!)<2;0;MOD(#REF!-#REF!;1))',15,3),expected);
 assert.throws(()=>weeklyHHFormulaRepair('=IF(COUNT(M3:N3)<2;0;MOD(N3-M3;1))',15,3),/fora do padrão/);
 assert.throws(()=>weeklyHHFormulaRepair('=8/24',15,3),/fora do padrão/);
 assert.throws(()=>weeklyHHFormulaRepair('=IF(COUNT(P5:Q6)<2;0;MOD(Q6-P5;1))',15,3),/fora do padrão/);
 assert.equal(weeklyHHFormulaRepair('=IF(COUNT(AA12:AB12)<2;0;MOD(AB12-AA12;1))',26,12),null);
});

test('conciliação separa o horário vigente de tentativas antigas e nunca usa evidência de outro técnico',async()=>{
 const {weeklyConflictProof}=await import('./weekly-fast-sync.mjs');
 const target={os:'20182205',day:'SEGUNDA',tag:'TAG',description:'Teste'};
 const old={id:'old',week:w,unit:'BVFR',planned:true,technician:'Felip',target,start_min:480,end_min:960,executed:true,state:'conflict',detail:'Verificação pós-escrita não confirmou horários e fórmulas',created_at:'2026-12-29T10:50:00Z'};
 const current={...old,id:'current',end_min:1000,detail:'HH calculado diverge do horário registrado; conferir fórmula na planilha',created_at:'2026-12-29T11:07:00Z'};
 const item={...target,executed:'SIM',total_minutes:520,technicians:[{name:'Felip',start:'08:00:00',end:'16:40',minutes:520},{name:'Outro',start:'',end:'',minutes:0}]};
 assert.equal(weeklyConflictProof(C,current,[old,current],item).kind,'verified');
 assert.equal(weeklyConflictProof(C,old,[old,current],item).kind,'superseded');
 assert.equal(weeklyConflictProof(C,old,[old,{...current,technician:'Outro'}],item),null);
 assert.equal(weeklyConflictProof(C,old,[old,{...current,week:'2027-01-04'}],item),null);
 assert.equal(weeklyConflictProof(C,old,[old,{...current,created_at:'2026-12-29T09:00:00Z'}],item),null);
 assert.equal(weeklyConflictProof(C,old,[old,{...current,detail:'Fórmula desconhecida'}],item),null);
 assert.equal(weeklyConflictProof(C,current,[current],{...item,total_minutes:0}),null);
 assert.equal(weeklyConflictProof(C,current,[current],{...item,executed:'NÃO'}),null);
 assert.equal(weeklyConflictProof(C,old,[old,{...current,state:'synced',target:{...target,conflict_resolution:{kind:'superseded'}}}],item),null);
});
test('revisão não repõe tentativa antiga por cima de horário vigente e histórico identifica resolução',()=>{
 const source=readFileSync('weekly-v2-ui.js','utf8');
 assert.match(source,/Substituído · histórico/);assert.match(source,/Conflito conciliado/);
 assert.match(source,/!C\.directTime\(slot\?\.start\)&&!C\.directTime\(slot\?\.end\)/);
});

test('conciliação programada confirma células reais, encerra duplicidades e repara somente fórmulas conhecidas sem alterar horas',async()=>{
 const {reconcileWeeklyConflicts}=await import('./weekly-fast-sync.mjs');
 const week=C.monday(new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
 const unit='BVFR',name='Programadas BVFR INST',target={os:'20182205',day:'SEGUNDA',tag:'TAG',description:'Teste'};
 const row={...target,row:3,planned_minutes:520,executed:'SIM',total_minutes:520,technicians:[{name:'Felip',start:'08:00',end:'16:40',minutes:520}]};
 const groups=[{unit,name,planned:true,techs:['Felip'],items:[row]},{unit,name:'Corretivas BVFR INST',planned:false,techs:['Felip'],items:[]}],signature=C.directSignature(groups,unit);
 const original={source_id:rosterSheetId,groups},old={id:'old',unit,week,planned:true,technician:'Felip',target,start_min:480,end_min:960,executed:true,state:'conflict',detail:'Verificação pós-escrita não confirmou horários e fórmulas',created_at:'2026-12-29T10:50:00Z'},current={...old,id:'current',end_min:1000,detail:'HH calculado diverge do horário registrado; conferir fórmula na planilha',created_at:'2026-12-29T11:07:00Z'};
 const changes=[];const db=async(p,o)=>{if(o?.method==='PATCH'){changes.push(JSON.parse(o.body));return [{}];}if(p.includes('direct_binding'))return [{unit,week,signature}];return [current,old]};
 const cell=v=>({formattedValue:v,userEnteredValue:{stringValue:v}}),formula=(f,n)=>({formattedValue:'8:40',userEnteredValue:{formulaValue:f},effectiveValue:{numberValue:n/1440}});
 let invalid=true,displaced=false,changed=false,reads=0,writes=0;const tools={mcp__Google_Drive__get_spreadsheet_cells:async()=>{reads++;return {result:{sheets:[{properties:{title:name,sheetId:1000000},data:[{startRow:1,rowData:[{values:['Ordem','','','','HH Estimado','','Felip','','','Total'].map(cell)}]},{startRow:2,rowData:[{values:[...['20182205','Teste','SEGUNDA','TAG','8.67','SIM','08:00',changed?'16:41':'16:40'].map(cell),formula(invalid?'=1':displaced?'=IF(COUNT(G5:H5)<2;0;MOD(H5-G5;1))':'=IF(COUNT(G3:H3)<2;0;MOD(H3-G3;1))',displaced?0:520),formula(displaced?'=SUM(I5)':'=SUM(I3)',displaced?0:520)]}]}]}]}}},mcp__Google_Drive__get_spreadsheet_metadata:async()=>({result:{sheets:[{properties:{title:name,sheetId:1000000,gridProperties:{rowCount:10}}},{properties:{title:'Corretivas BVFR INST',sheetId:1000001,gridProperties:{rowCount:10}}}]}}),mcp__Google_Drive__get_spreadsheet_range:async()=>({result:{values:[['SEMANA '+week+' | PRONTA']]}}),mcp__Google_Drive__batch_update_spreadsheet:async({requests})=>{writes++;assert.deepEqual(requests.map(r=>r.updateCells.range.startColumnIndex),[8,9]);assert.ok(requests.every(r=>r.updateCells.fields==='userEnteredValue'&&r.updateCells.rows[0].values[0].userEnteredValue.formulaValue));displaced=false;}};
 assert.equal(await reconcileWeeklyConflicts(tools,db,original),0);assert.equal(changes.length,0);
 invalid=false;assert.equal(await reconcileWeeklyConflicts(tools,db,original),2);assert.equal(reads,2);
 assert.deepEqual(changes.map(x=>x.target.conflict_resolution.kind),['verified','superseded']);
 assert.ok(changes.every(x=>x.state==='synced'&&x.target.conflict_resolution.verified_end==='16:40'));assert.equal(writes,0);
 changes.length=0;displaced=true;changed=true;assert.equal(await reconcileWeeklyConflicts(tools,db,original),0);assert.equal(writes,0);
 changed=false;assert.equal(await reconcileWeeklyConflicts(tools,db,original),2);assert.equal(writes,1);assert.equal(changes.length,2);
});

test('linha completa corrige referências deslocadas e impede total parcial ou fórmulas desconhecidas',async()=>{
 const {weeklyRowFormulaPlan,weeklyFormulaRequests}=await import('./weekly-fast-sync.mjs');
 const c=Array.from({length:13},()=>({}));const f=(i,formulaValue)=>c[i]={userEnteredValue:{formulaValue}};
 f(8,'=IF(COUNT(G4:H4)<2;0;MOD(H4-G4;1))');f(11,'=IF(COUNT(J3:K3)<2;0;MOD(K3-J3;1))');f(12,'=SUM(I4;L4)');
 const plan=weeklyRowFormulaPlan(c,6,12,3);assert.deepEqual(plan,[{col:8,formula:'=IF(COUNT(G3:H3)<2;0;MOD(H3-G3;1))'},{col:12,formula:'=SUM(I3;L3)'}]);
 assert.deepEqual(weeklyFormulaRequests(plan,0,3).map(r=>r.updateCells.range.startColumnIndex),[8,12]);
 f(12,'=SUM(I3)');assert.throws(()=>weeklyRowFormulaPlan(c,6,12,3),/Total HH fora do padrão/);
 f(12,'=SUM(I3;L3)');f(11,'=1');assert.throws(()=>weeklyRowFormulaPlan(c,6,12,3),/Fórmula HH fora do padrão/);
});
test('solução manual de conflito usa modo de conferência sem reenvio',async()=>{
 let called;const db=async p=>p.includes('actor=eq.testsubject')?[{id:rosterTestId,state:'conflict'}]:[];
 const result=await invoke(makeHandler({auth:async()=>tech,db,hoursSync:async(id,opts)=>{called={id,only:opts.reconcileOnly};return {state:'synced'};}}),'POST',{action:'direct-retry',week:w,id:rosterTestId,reconcile:true});
 assert.equal(result.body.state,'synced');assert.deepEqual(called,{id:rosterTestId,only:true});
});

test('apontamento seleciona a área ativa do técnico antes de seguir a semana, sem substituir escolha manual ou retorno',()=>{
 const ui=readFileSync(new URL('./weekly-v2-ui.js',import.meta.url),'utf8');
 const start=ui.indexOf(' function wdPreferredArea('),end=ui.indexOf(' function sourcePeriod(',start);
 assert.ok(start>=0&&end>start);
 const fields=Object.fromEntries(['wdSearch','wdDay','wdArea','wdFilter'].map(id=>[id,{value:'antigo'}]));
 fields.wdUnit={value:'BV',options:[{value:'BV'},{value:'DW'}],add(o){this.options.push(o);}};
 const ctx={wdInitialAreaPending:true,mode:'live',weeklyReturnContext:null,direct:null,$:id=>fields[id],wdAreaLabel:u=>u,Option:class{constructor(label,value){this.label=label;this.value=value;}}};
 vm.createContext(ctx);vm.runInContext(ui.slice(start,end),ctx);
 const group=(unit,own_tech='Douglas',planned=true,read_only=false)=>({unit,planned,own_tech,read_only,techs:own_tech?[own_tech]:[]});
 ctx.direct={groups:[group('BV',null),group('DW')]};ctx.wdSelectInitialArea();
 assert.equal(fields.wdUnit.value,'DW');assert.equal(fields.wdSearch.value,'');
 fields.wdUnit.value='BV';ctx.wdSelectInitialArea();assert.equal(fields.wdUnit.value,'BV');
 ctx.wdInitialAreaPending=true;ctx.weeklyReturnContext={unit:'BV'};ctx.wdSelectInitialArea();assert.equal(fields.wdUnit.value,'BV');
 ctx.weeklyReturnContext=null;ctx.direct={groups:[group('BV',null),group('BVFR/BVO')]};ctx.wdSelectInitialArea();
 assert.equal(fields.wdUnit.value,'BVFR/BVO');assert.ok(fields.wdUnit.options.some(o=>o.value==='BVFR/BVO'));
 assert.equal(ctx.wdPreferredArea([group('BV'),group('DW')],'DW'),'DW');
 assert.equal(ctx.wdPreferredArea([group('BV','[INATIVO] Douglas'),group('DW','Douglas',true,true)],'BV'),'');
 assert.equal(ctx.wdPreferredArea([group('BV',null)],'BV'),'');
 assert.match(ui,/direct=data\.direct\|\|null;wdSelectInitialArea\(\);if\(mode==='live'&&!cacheUsed&&followSource\(direct\)\)/);
 assert.match(ui,/wdInitialAreaPending=!c&&!wdRefreshContext/);
});
