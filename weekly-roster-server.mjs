import {randomUUID} from 'node:crypto';
import {teamDb} from './team-auth.mjs';
import {weeklyGoogleRequest,weeklyGoogleCanEdit} from './team-drive.mjs';
import {googleAdapter,refreshInstrumentation} from './weekly-fast-sync.mjs';
import {registeredAreaSpecs,areaTabName,validAreaUnit} from './weekly-area-registry.mjs';

const SOURCE='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
const LEGACY_TABS=new Map([[0,'Programadas Instrumentação BV'],[2093958954,'Corretivas Instrumentação BV'],[1184093932,'Programadas Instrumentação DW'],[839412743,'Corretivas Instrumentação DW']]);
const exact=id=>{if(id!==SOURCE)throw Error('Fonte não autorizada');};
export function rosterAdapter(request=weeklyGoogleRequest){
 const call=async(stage,suffix,options)=>{try{return await request(suffix,options);}catch(e){const msg=String(e?.message||'');if(/^Google Planilhas: \d{3}$/.test(msg))throw Error(msg+' · '+stage);throw e;}};
 const base=googleAdapter(request),TABS=new Map(LEGACY_TABS);
 const remember=metadata=>{TABS.clear();for(const [id,name] of LEGACY_TABS)TABS.set(id,name);for(const pair of Object.values(registeredAreaSpecs(metadata.sheets)))for(const [id,name] of Object.values(pair))TABS.set(id,name);return metadata;};
 return {...base,
 mcp__Google_Drive__get_spreadsheet_metadata:async({spreadsheet_id,include_conditional_format_rules})=>{exact(spreadsheet_id);return {result:remember(await call('metadados','?fields='+encodeURIComponent('spreadsheetId,properties(title),sheets(properties(sheetId,title,hidden,gridProperties(rowCount,columnCount))'+(include_conditional_format_rules?',conditionalFormats':'')+')')))};},
 mcp__Google_Drive__get_spreadsheet_range:async({spreadsheet_id,sheet_name,range,value_render_option})=>{exact(spreadsheet_id);if(![...TABS.values()].includes(sheet_name)||!/^([A-Z]+[0-9]+):([A-Z]+[0-9]+)$/.test(range))throw Error('Intervalo fora do escopo');return {result:await call('leitura de valores','/values/'+encodeURIComponent("'"+sheet_name+"'!"+range)+'?valueRenderOption='+(value_render_option==='FORMULA'?'FORMULA':'FORMATTED_VALUE'))};},
 mcp__Google_Drive__get_spreadsheet_cells:async({spreadsheet_id,ranges})=>{
  exact(spreadsheet_id);
  if(!Array.isArray(ranges)||!ranges.length||ranges.length>4)throw Error('Intervalos de equipe inválidos');
  for(const r of ranges){const m=r.match(/^'([^']+)'!([A-Z]+\d+:[A-Z]+\d+)$/);if(!m||![...TABS.values()].includes(m[1]))throw Error('Intervalo fora do escopo');}
  const mask='sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(formattedValue,userEnteredValue,note,dataValidation,effectiveValue))))';
  const read=async(rs)=>call('leitura de células','?'+rs.map(r=>'ranges='+encodeURIComponent(r)).join('&')+'&fields='+encodeURIComponent(mask));
  try{return {result:await read(ranges)};}catch(e){
   if(!/^Google Planilhas: 400(?:\b|$)/.test(String(e?.message||''))||ranges.length===1)throw e;
   // Google can reject a combined grid request. Retry only reads, separately,
   // and preserve the full cell fields required for safe preflight and audit.
   const sheets=new Map();
   for(const range of ranges){const result=await read([range]);for(const s of result.sheets||[]){const id=s.properties?.sheetId;if(!TABS.has(id))throw Error('Aba de leitura não confirmada');const prior=sheets.get(id);if(prior)prior.data.push(...(s.data||[]));else sheets.set(id,{...s,data:[...(s.data||[])]});}}
   return {result:{sheets:[...sheets.values()]}};
  }
 },
 mcp__Google_Drive__batch_update_spreadsheet:async({spreadsheet_id,requests})=>{exact(spreadsheet_id);const allowed=new Set(['updateCells','updateDimensionProperties','insertDimension','deleteDimension','copyPaste','repeatCell','addConditionalFormatRule']);if(!Array.isArray(requests)||requests.length>10020||requests.some(r=>{const k=Object.keys(r),v=r[k[0]];if(k.length!==1||!allowed.has(k[0]))return true;const ranges=[v.start,v.range,v.source,v.destination,...(v.rule?.ranges||[])].filter(Boolean);return !ranges.length||ranges.some(x=>!TABS.has(x.sheetId))||new Set(ranges.map(x=>x.sheetId)).size!==1||(k[0]==='deleteDimension'&&(v.range?.dimension!=='COLUMNS'||!Number.isInteger(v.range.startIndex)||!Number.isInteger(v.range.endIndex)||v.range.startIndex<5||v.range.endIndex-v.range.startIndex<1||v.range.endIndex-v.range.startIndex>3));}))throw Error('Escrita de equipe fora do escopo');return {result:await call('gravação em lote',':batchUpdate',{method:'POST',body:{requests}})};}
 };
}

// Shared lease with the scheduled synchronization. Never enable before the scheduled worker
// has been moved to this same lock. In probe mode no spreadsheet write is performed.
export async function runRosterImmediate(jobId,{db=teamDb,request=weeklyGoogleRequest,canEdit=weeklyGoogleCanEdit,run=syncWeeklyRoster,refresh=refreshInstrumentation,now=()=>new Date(),leaseId=randomUUID}={}){
 const lease=leaseId(),stamp=now(),expires=new Date(stamp.getTime()+180000).toISOString();
 let acquired=false;
 try{
 const path='vistoria_weekly_fast_control?id=eq.1&mode=in.(active,probe)&or=(lease_until.is.null,lease_until.lt.'+encodeURIComponent(stamp.toISOString())+')';
 const lock=await db(path,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({lease,lease_until:expires,last_started_at:stamp.toISOString(),last_status:'running'})});
 if(!lock?.length)return {state:'pending'};
 acquired=true;
 if(!await canEdit())throw Error('Conta central sem permissão de edição');
 const tools=rosterAdapter(request);
 if(lock[0].mode==='probe'){
  await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id:SOURCE});
  await finish('probe_ok','Acesso central e leitura confirmados; nenhuma escrita.');
  return {state:'pending'};
 }
 const result=await run(tools,()=>refresh(googleAdapter(request),db),db,jobId);
 await finish('ok',JSON.stringify({rosterSynced:result.rosterSynced,conflicts:result.rosterConflicts.length}));
 return {state:result.rosterSynced?'synced':result.rosterConflicts.length?'conflict':'pending'};
 }catch(e){if(acquired)try{const msg=String(e?.message||'');const safe=msg.match(/^Google Planilhas: \d{3}(?: · (?:metadados|leitura de valores|leitura de células|gravação em lote))?/);await finish('error',safe?safe[0]+'; fila preservada.':'Sincronização rápida não concluída; fila preservada.');}catch{}return {state:'pending'};}
 async function finish(status,detail){await db('rpc/vistoria_weekly_fast_finish',{method:'POST',body:JSON.stringify({p_lease:lease,p_status:status,p_detail:detail})});}
}


// Deletion is scoped to the selected tab and the technician's own two input columns.
// Notes in the archived columns keep the original values for audit without counting their HH.
export function planRosterRemoval({sheetId,first,old,names,rows,oldCells,statusCells,planned,jobId}){
 const requests=[],changed=[],reset=[];
 const raw=c=>c?.userEnteredValue;
 const has=c=>!!raw(c)&&Object.keys(raw(c)).length>0;
 const str=v=>String(v??'').trim();
 const norm=v=>str(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
 const col=first+old*3;
 const note=(c,kind)=>[c?.note,'[Vistoria auditoria '+jobId+'] '+JSON.stringify({kind,original:raw(c)})].filter(Boolean).join('\n');
 const write=(r,c,values)=>({updateCells:{range:{sheetId,startRowIndex:r,endRowIndex:r+1,startColumnIndex:c,endColumnIndex:c+values.length},rows:[{values}],fields:'userEnteredValue,note'}});
 for(let i=0;i<rows.length;i++){
  const row=rows[i]||[], pair=oldCells[i]||[], start=pair[0],end=pair[1];
  if(!has(start)&&!has(end)){if(str(row[col])||str(row[col+1]))throw Error('Não foi possível confirmar os horários originais');continue;}
  if(raw(start)?.formulaValue||raw(end)?.formulaValue)throw Error('Horário do técnico contém fórmula; revisão manual necessária');
  if(str(row[col])!==str(start?.formattedValue)||str(row[col+1])!==str(end?.formattedValue))throw Error('Horários alterados durante a conferência');
  requests.push(write(i+2,col,[start,end].map(c=>has(c)?{note:note(c,'hora removida')}:c?.note?{note:c.note}:{})));
  changed.push(i+3);
  // Preserve execution if any other professional still has a start, finish or positive HH.
  const other=names.some((_,k)=>k!==old&&(str(row[first+3*k])||str(row[first+3*k+1])||!['','0','00:00','0:00','00:00:00','0:00:00'].includes(str(row[first+3*k+2]))));
  if(!planned||other||!str(row[0])||!str(row[1]))continue;
  const status=statusCells[i]?.[0];if(str(row[5])!==str(status?.formattedValue))throw Error('Status alterado durante a conferência');
  if(norm(status?.formattedValue)==='NAO')continue;
  if(raw(status)?.formulaValue)throw Error('Status Executadas contém fórmula; revisão manual necessária');
  const validation=status?.dataValidation?.condition;
  const allowed=validation?.type==='ONE_OF_LIST'?validation.values?.find(v=>norm(v.userEnteredValue)==='NAO')?.userEnteredValue:null;
  if(validation&&validation.type!=='ONE_OF_LIST')throw Error('Validação de Executadas não reconhecida');
  if(validation&&!allowed)throw Error('Opção NÃO não permitida em Executadas');
  requests.push(write(i+2,5,[{userEnteredValue:{stringValue:allowed||'NÃO'},note:note(status,'status anterior')}]));
  reset.push(i+3);
 }
 return {requests,changed,reset};
}

export function planRosterStructure({sheetId,first,old,names,header,formulas,planned,operation,newName,removalInputs,removal,end}){
 const req=[],norm=v=>String(v??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,''),col=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
 const t=first+names.length*3,c=first+old*3,remaining=operation==='remove'?names.filter((_,i)=>i!==old):names.map((n,i)=>i===old?newName:n);
 if(!remaining.length)throw Error('Mantenha pelo menos um técnico na área.');
 const put=(r,k,v)=>({updateCells:{range:{sheetId,startRowIndex:r,endRowIndex:r+1,startColumnIndex:k,endColumnIndex:k+1},rows:[{values:[{userEnteredValue:v.startsWith('=')?{formulaValue:v}:{stringValue:v}}]}],fields:'userEnteredValue'}});
 const rep=(r1,r2,k,f)=>({repeatCell:{range:{sheetId,startRowIndex:r1,endRowIndex:r2,startColumnIndex:k,endColumnIndex:k+1},cell:{userEnteredValue:{formulaValue:f}},fields:'userEnteredValue'}});
 const del=(a,b)=>({deleteDimension:{range:{sheetId,dimension:'COLUMNS',startIndex:a,endIndex:b}}});
 // Validate canonical HH formulas in surviving columns before changing structure.
 for(let r=2;r<end;r++)for(let k=0;k<names.length;k++){if(k===old)continue;const a=col(first+k*3)+(r+1),b=col(first+k*3+1)+(r+1);if(String(formulas[r]?.[first+k*3+2]??'').replace(/\s/g,'').toUpperCase()!==`=IF(COUNT(${a}:${b})<2;0;MOD(${b}-${a};1))`)throw Error('Fórmula HH fora do padrão; nenhuma coluna removida.');}
 // Archive the original inputs and old audit notes in a surviving OS cell.
 for(let i=0;i<removalInputs.oldCells.length;i++){
  const pair=removalInputs.oldCells[i]||[],prior=removalInputs.orderCells[i]?.[0]?.note,entries=pair.map(x=>({value:x?.userEnteredValue,note:x?.note}));
  if(!entries.some(x=>x.value||x.note))continue;
  const entry=JSON.stringify({job:removalInputs.jobId,technician:names[old],operation,inputs:entries,hh:removalInputs.rows[i]?.[c+2]??''});
  const note=[prior,'[Vistoria auditoria] '+entry].filter(Boolean).join('\n');
  if(note.length>45000)throw Error('Limite de histórico da OS; exporte a auditoria antes de excluir.');
  req.push({updateCells:{range:{sheetId,startRowIndex:i+2,endRowIndex:i+3,startColumnIndex:0,endColumnIndex:1},rows:[{values:[{note}]}],fields:'note'}});
 }
 for(const r of removal.requests){const k=r.updateCells.range.startColumnIndex;if(k===5&&planned)req.push(r);else if(operation==='replace'){req.push({...r,updateCells:{...r.updateCells,rows:[{values:[{},{}]}]}});}}
 const deletes=[];let daily=-1,weekend=[],days=[];
 if(planned){
  daily=header.findIndex((v,i)=>i>t&&String(v).trim()==='Dias');
  if(daily!==t+1+names.length||names.some((n,i)=>norm(n)!==norm(header[t+1+i])))throw Error('Quadro gerencial não corresponde à equipe.');
  const last=header.findIndex((v,i)=>i>daily&&String(v).trim()==='Dias');
  if(last>daily){weekend=header.slice(daily+1,last).map(v=>String(v??'').trim());days=formulas.slice(2,7).map(row=>String(row?.[last]??'').trim());}
  if(operation==='remove'){
   // Remove only the last daily slot, preserving merged managerial anchor and its external references.
   deletes.push([daily-1,daily]);
   const count=weekend.filter(n=>norm(n)===norm(names[old])).length;
   if(count>1)throw Error('Nomes duplicados no quadro de fim de semana.');
   if(count)deletes.push([last-1,last]);
   weekend=weekend.filter(n=>norm(n)!==norm(names[old]));
  }else weekend=weekend.map(n=>norm(n)===norm(names[old])?newName:n);
 }
 if(operation==='remove')deletes.push([c,c+3]);
 for(const [a,b] of deletes.sort((x,y)=>y[0]-x[0]))req.push(del(a,b));
 const total=first+remaining.length*3;
 if(operation==='remove'){
  req.push(put(0,first,'HH Real'));
  req.push(rep(2,end,total,`=SUM(${remaining.map((_,i)=>col(first+3*i+2)+'3').join(';')})`));
 }else req.push(put(1,c,newName));
 if(planned){
  const base=total+1,day=base+remaining.length;
  req.push(put(0,base,'Utilização Padrão'));
  for(let i=0;i<remaining.length;i++){
   const k=first+3*i,hh=col(k+2);
   req.push(put(1,base+i,'='+col(k)+'2'),rep(2,7,base+i,`=SUMIF($C$3:$C${end};${col(day)}3;${hh}$3:${hh}${end})`));
  }
  const wd=col(day+1+weekend.length);
  for(let i=0;i<weekend.length;i++){
   const k=remaining.findIndex(n=>norm(n)===norm(weekend[i]));
   if(k<0)throw Error('Técnico do fim de semana não pertence à equipe; revise o quadro.');
   const hh=col(first+3*k+2);
   req.push(put(1,day+1+i,'='+col(first+3*k)+'2'));
   for(let r=0;r<days.length;r++)if(days[r])req.push(put(r+2,day+1+i,`=SUMIF($C$3:$C${end};${wd}${r+3};${hh}$3:${hh}${end})`));
  }
 }
 return {requests:req,remaining,total};
}

// One job covers both tabs of a single area; never copy hours or OS between tabs.
// Programadas is the authoritative roster for the area. Reconcile one difference at a time.
// Never move hours or orders between sheets; use the existing audited roster job.
export function rosterReconcileTargets(groups,unit){
 const key=x=>String(x??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const p=groups.find(g=>g.unit===unit&&g.planned===true)?.techs,c=groups.find(g=>g.unit===unit&&g.planned===false)?.techs;
 if(!Array.isArray(p)||!Array.isArray(c)||!p.length||!c.length||[...p,...c].some(n=>typeof n!=='string'||!key(n)||n.startsWith('[INATIVO] '))||new Set(p.map(key)).size!==p.length||new Set(c.map(key)).size!==c.length)return null;
 const missing=p.find(n=>!c.some(m=>key(m)===key(n))),extra=c.find(n=>!p.some(m=>key(m)===key(n)));
 if(!missing&&!extra)return null;
 const operation=missing?'add':'remove',old_name=missing?'':extra,new_name=missing||'';
 if(missing&&c.length>=40)return null;
 return {unit,planned:false,operation,old_name,new_name,expected_techs:[{planned:false,operation,old_name,new_name,expected_techs:c},{planned:true,operation:'noop',old_name:'',new_name:'',expected_techs:p}]};
}

export function pairedRosterTargets(groups,unit,planned,operation,oldName,newName){
 const key=x=>String(x??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 return [planned,!planned].map(p=>{
  const g=groups.find(x=>x.unit===unit&&x.planned===p),names=g?.techs;
  if(!Array.isArray(names)||!names.length||names.some(n=>typeof n!=='string'))throw Error('As duas abas da área precisam estar disponíveis.');
  const active=names.filter(n=>!n.startsWith('[INATIVO] '));
  const old=active.find(n=>key(n)===key(oldName)),fresh=active.find(n=>key(n)===key(newName));
  const archived=names.some(n=>n.startsWith('[INATIVO] ')&&key(n.slice(10))===key(newName));
  let op=operation;
  if(['remove','remove-empty','rename'].includes(operation)&&!old)op='noop';
  if(operation==='add'&&fresh)op='noop';
  if(operation==='replace'&&!old)op=fresh?'noop':'add';
  if(operation==='replace'&&old&&fresh)throw Error('Novo técnico já ativo na outra aba; revise a substituição.');
  if(op==='rename'&&((fresh&&fresh!==old)||archived))throw Error('Nome já existe na outra aba ou no histórico.');
  if(['add','replace'].includes(op)&&(archived||(op==='add'&&names.length>=40)))throw Error('Nome arquivado ou limite atingido na outra aba.');
  return {planned:p,operation:op,old_name:old||'',new_name:newName||'',expected_techs:names};
 });
}

// Restricted to the four original instrumentation tabs. Preserves historical hours in audit notes.
export async function syncWeeklyRoster(tools,refresh,db,jobId){
 const spreadsheet_id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',project_id='qwfsvyqyxpraulmwkfdb';
 const str=v=>String(v??'').trim(),norm=v=>str(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,''),col=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
 const meta=async(includeRules=false)=>(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id,include_conditional_format_rules:includeRules})).result;
 const values=async(name,range,formula=false)=>(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range,value_render_option:formula?'FORMULA':'FORMATTED_VALUE'})).result.values||[];
 const jobs=await db('vistoria_weekly_roster_jobs?state=eq.pending&id=eq.'+encodeURIComponent(jobId)+'&limit=1');const result={rosterSynced:0,rosterConflicts:[]};
 const finish=async(j,state,detail)=>{const rows=await db('vistoria_weekly_roster_jobs?id=eq.'+encodeURIComponent(j.id)+'&state=eq.pending',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({state,detail,finished_at:new Date().toISOString()})});if(rows?.length!==1)throw Error('Registro mudou durante a sincronização');};
 for(const j of jobs){
  let writeAttempted=false,writeCompleted=false;
  try{
   if(!['add','remove','replace','remove-empty','rename'].includes(j.operation))throw Error('Operação inválida');
   if((await db('vistoria_weekly_direct_jobs?unit=eq.'+encodeURIComponent(j.unit)+'&state=eq.pending&select=id&limit=1')).length)continue;
   const pair=Array.isArray(j.expected_techs)&&j.expected_techs.length===2&&j.expected_techs.every(t=>t&&typeof t==='object'&&!Array.isArray(t));
   const targets=pair?j.expected_techs:[{planned:j.planned,operation:j.operation,old_name:j.old_name,new_name:j.new_name,expected_techs:j.expected_techs}];
   if(pair&&(targets[0].planned!==j.planned||targets[1].planned!==!j.planned||targets[0].operation!==j.operation))throw Error('Escopo de equipe inválido');
   const plans=[];
   for(const target of targets){
    if(typeof target.planned!=='boolean'||!['add','remove','replace','remove-empty','rename','noop'].includes(target.operation)||!Array.isArray(target.expected_techs)||target.expected_techs.some(n=>typeof n!=='string'))throw Error('Aba ou equipe inválida');
    plans.push(await prepare({...j,...target,id:j.id,unit:j.unit}));
   }
   for(const plan of plans)await plan.preflight();
   const requests=plans.flatMap(p=>p.requests);
   if(requests.length){writeAttempted=true;await tools.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id,requests});writeCompleted=true;}
   for(const plan of plans)await plan.verify();
   await refresh(tools);const removed=plans.reduce((n,p)=>n+p.removed,0),reset=plans.reduce((n,p)=>n+p.reset,0);
   await finish(j,'synced',j.operation==='remove'?'Equipe removida; '+removed+' apontamentos retirados, '+reset+' OS reabertas; auditoria preservada'+(pair?' · Programadas e Corretivas':''):'Equipe confirmada na planilha; históricos preservados'+(pair?' · Programadas e Corretivas':''));
   result.rosterSynced++;
  }catch(e){const msg=String(e.message||e).slice(0,300);if((writeAttempted&&(writeCompleted||!/^Google Planilhas: 400(?:\b|$)/.test(msg)))||/timeout|abort|429|temporarily|5\d\d|rate limit|fetch failed|Google Planilhas: (401|403)|Banco indisponível|Falha no banco|Registro mudou/i.test(msg))throw e;await finish(j,'conflict',msg);result.rosterConflicts.push({unit:j.unit,reason:msg});}
 }
 return result;
 async function prepare(j){
   const m=await meta(j.operation!=='remove'),[id,name]=registeredAreaSpecs(m.sheets)[j.unit]?.[String(j.planned)]||[];if(id===undefined)throw Error('Aba inválida');
   const sheet=m.sheets.find(s=>s.properties.sheetId===id),p=sheet?.properties;if(p?.title!==name)throw Error('Aba original alterada');
   const first=j.planned?6:5,readHeader=async()=>{const r=(await values(name,'A2:'+col(p.gridProperties.columnCount-1+0)+'2'))[0]||[];return r;},h=await readHeader();
   const parse=h=>{const t=h.findIndex((v,i)=>i>=first&&str(v)==='Total');if(t<=first||(t-first)%3)throw Error('Estrutura de HH não reconhecida');return {t,names:Array.from({length:(t-first)/3},(_,i)=>str(h[first+i*3]))}};
   const {t,names}=parse(h),expected=j.expected_techs;if(!Array.isArray(expected)||expected.length<1||expected.length>40)throw Error('Equipe de origem inválida');
   const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
   if(j.operation==='noop'){if(!equal(names,expected))throw Error('Equipe da outra aba mudou. Atualize antes de tentar novamente.');return {requests:[],removed:0,reset:0,preflight:async()=>{if(!equal(parse(await readHeader()).names,expected))throw Error('Equipe da outra aba mudou');},verify:async()=>{if(!equal(parse(await readHeader()).names,expected))throw Error('Equipe da outra aba mudou');}};}
   const old=expected.indexOf(j.old_name),fresh=str(j.new_name),archive='[INATIVO] '+j.old_name;const safeRemove=j.operation==='remove-empty';if(safeRemove)j={...j,operation:'remove'};
   if(['remove','replace','rename'].includes(j.operation)&&(old<0||!j.old_name||j.old_name.startsWith('[INATIVO] ')))throw Error('Técnico de origem inválido');
   if(['add','replace'].includes(j.operation)&&(!/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,79}$/u.test(fresh)||expected.some(x=>norm(x.replace(/^\[INATIVO\] /,''))===norm(fresh))))throw Error('Nome inválido ou já existente (inclusive histórico)');
   if(j.operation==='rename'&&(!/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,79}$/u.test(fresh)||expected.some((x,i)=>i!==old&&norm(x.replace(/^\[INATIVO\] /,''))===norm(fresh))))throw Error('Nome inválido ou duplicado na planilha.');
   if(j.operation==='rename'){
    const desired=expected.map((n,i)=>i===old?fresh:n),c=first+old*3;
    if(!equal(names,expected)&&!equal(names,desired))throw Error('Equipe alterada na planilha. Atualize antes de tentar novamente.');
    const already=equal(names,desired),day=h.findIndex((v,i)=>i>t&&str(v)==='Dias'),manager=t+1+old;
    if(j.planned&&(day!==t+1+expected.length||str(h[manager])!==(already?fresh:j.old_name)))throw Error('Cabeçalho gerencial não confirmado; nenhuma alteração realizada.');
    const write=(column,userEnteredValue)=>({updateCells:{start:{sheetId:id,rowIndex:1,columnIndex:column},rows:[{values:[{userEnteredValue}]}],fields:'userEnteredValue'}});
    const requests=already?[]:[write(c,{stringValue:fresh}),...(j.planned?[write(manager,{formulaValue:'='+col(c)+'2'})]:[])];
    const preflight=async()=>{const now=await readHeader();if(!equal(parse(now).names,already?desired:expected)||(j.planned&&str(now[manager])!==(already?fresh:j.old_name)))throw Error('Cabeçalho mudou durante a conferência');};
    const verify=async()=>{const now=await readHeader();if(!equal(parse(now).names,desired)||(j.planned&&str(now[manager])!==fresh))throw Error('Nome não confirmado na planilha');};
    return {requests,removed:0,reset:0,preflight,verify};
   }
   const desired=expected.slice();if(j.operation==='remove'){desired.splice(old,1);if(!desired.length)throw Error('Mantenha pelo menos um técnico na área.');}else if(j.operation==='replace')desired[old]=fresh;else desired.push(fresh);
   if(equal(names,desired)){return {requests:[],removed:0,reset:0,preflight:async()=>{},verify:async()=>{if(!equal(parse(await readHeader()).names,desired))throw Error('Equipe mudou após confirmação');}};}
   if(!equal(names,expected))throw Error('Equipe alterada na planilha. Atualize antes de tentar novamente.');
   const prepared=await values(name,col(t)+'3:'+col(t)+p.gridProperties.rowCount,true);
   const count=prepared.length;if(!count||count>5000||prepared.some((r,i)=>{const f=str(r[0]);if(!f)return true;const cols=expected.map((_,k)=>col(first+2+k*3)+(i+3));return f.replace(/\s/g,'').toUpperCase()!=='=SUM('+cols.join(';')+')';}))throw Error('Fórmulas do Total não seguem o padrão validado; nenhuma alteração realizada.');
   const end=2+count,rg=(a,b,c,d)=>({sheetId:id,startRowIndex:a,endRowIndex:b,startColumnIndex:c,endColumnIndex:d});
   const insert=(c,n)=>({insertDimension:{range:{sheetId:id,dimension:'COLUMNS',startIndex:c,endIndex:c+n},inheritFromBefore:true}});
   const paste=(a,b,c,d,aa,bb,cc,dd,type)=>({copyPaste:{source:rg(a,b,c,d),destination:rg(aa,bb,cc,dd),pasteType:type,pasteOrientation:'NORMAL'}});
   const write=(r,c,v)=>({updateCells:{start:{sheetId:id,rowIndex:r,columnIndex:c},rows:[{values:[{userEnteredValue:v.startsWith('=')?{formulaValue:v}:{stringValue:v}}]}],fields:'userEnteredValue'}});
   const repeat=(a,b,c,d,f)=>({repeatCell:{range:rg(a,b,c,d),cell:{userEnteredValue:{formulaValue:f}},fields:'userEnteredValue'}});
   const format=(a,b,c,d,type,pattern)=>({repeatCell:{range:rg(a,b,c,d),cell:{userEnteredFormat:{numberFormat:{type,pattern}}},fields:'userEnteredFormat.numberFormat'}});
   const hide=(c,d,on)=>({updateDimensionProperties:{range:{sheetId:id,dimension:'COLUMNS',startIndex:c,endIndex:d},properties:{hiddenByUser:on},fields:'hiddenByUser'}});
   const requests=[];
   let removal=null,removalInputs=null,structureInputs=null;
   const readRemoval=async()=>{
    const c=first+old*3;
    const rows=await values(name,'A3:'+col(t)+end);
    const ranges=["'"+name+"'!"+col(c)+"3:"+col(c+1)+p.gridProperties.rowCount,"'"+name+"'!A3:A"+end,...(j.planned?["'"+name+"'!F3:F"+end]:[])];
    const result=await tools.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id,ranges,cell_fields:'formattedValue,userEnteredValue,note,dataValidation,effectiveValue'});
    const data=result.result.sheets?.find(x=>x.properties.sheetId===id)?.data||[];
    const grid=k=>(data.find(x=>(x.startColumn||0)===k)?.rowData||[]).map(x=>x.values||[]);
    const oldCells=grid(c);if(oldCells.slice(end-2).some(pair=>pair.some(x=>x?.userEnteredValue||x?.note)))throw Error('Há dados históricos fora das linhas de HH; revise antes de excluir.');return {sheetId:id,first,old,names,rows,oldCells:oldCells.slice(0,end-2),orderCells:grid(0),statusCells:j.planned?grid(5):[],planned:j.planned,jobId:j.id};
   };
   const readStructure=async()=>values(name,'A1:'+col(p.gridProperties.columnCount-1)+end,true);
   if(j.operation!=='add'){removalInputs=await readRemoval();removal=planRosterRemoval(removalInputs);if(safeRemove&&(removal.changed.length||removalInputs.oldCells.some(pair=>pair.some(c=>c?.note))||removalInputs.rows.some(row=>!['','0','00:00','0:00','00:00:00','0:00:00'].includes(str(row[first+old*3+2])))))throw Error('Técnico possui horas ou histórico nesta semana. Retirada bloqueada para preservar os registros.');structureInputs=await readStructure();const plan=planRosterStructure({sheetId:id,first,old,names,header:h,formulas:structureInputs,planned:j.planned,operation:j.operation,newName:fresh,removalInputs,removal,end});requests.push(...plan.requests);}
   if(j.operation==='add'){
    if(expected.length>=40)throw Error('Limite de colunas da equipe');
    requests.push(insert(t,3),paste(1,2,t-3,t,1,2,t,t+3,'PASTE_NORMAL'),write(1,t,fresh),hide(t,t+3,false),paste(2,end,t-3,t,2,end,t,t+3,'PASTE_FORMAT'),paste(2,end,t-3,t-1,2,end,t,t+2,'PASTE_DATA_VALIDATION'),format(2,end,t,t+2,'TIME','hh:mm'),format(2,end,t+2,t+3,'TIME','[h]:mm'),repeat(2,end,t+2,t+3,'=IF(COUNT('+col(t)+'3:'+col(t+1)+'3)<2;0;MOD('+col(t+1)+'3-'+col(t)+'3;1))'),repeat(2,end,t+3,t+4,'=SUM('+[...expected.map((_,i)=>col(first+2+i*3)+'3'),col(t+2)+'3'].join(';')+')'));
    if(j.planned){const day=h.findIndex((v,i)=>i>t&&str(v)==='Dias');if(day<=t+1)throw Error('Matriz de utilização não encontrada');const d=day+3,dayCol=col(d+1),hh=col(t+2);requests.push(insert(d,1),paste(1,7,d-1,d,1,7,d,d+1,'PASTE_FORMAT'),write(1,d,'='+col(t)+'2'),repeat(2,7,d,d+1,'=SUMIF($C$3:$C$'+end+';$'+dayCol+'3;$'+hh+'$3:$'+hh+'$'+end+')'),format(2,7,d,d+1,'TIME','[h]:mm'));const rule=sheet.conditionalFormats?.find(r=>r.gradientRule&&r.ranges?.some(x=>x.startColumnIndex<=day-1&&x.endColumnIndex>day-1&&x.startRowIndex===2));if(rule)requests.push({addConditionalFormatRule:{rule:{ranges:[rg(2,7,d,d+1)],gradientRule:rule.gradientRule},index:0}});}
   }
   // Re-read before committing; reject concurrent edits instead of overwriting them.
   const preflight=async()=>{if(!equal(parse(await readHeader()).names,expected))throw Error('Cabeçalho mudou durante a conferência');
   if(removal&&(!equal(await readRemoval(),removalInputs)||!equal(await readStructure(),structureInputs)))throw Error('Horários, status ou fórmulas mudaram durante a conferência');
   };
   const verify=async()=>{
   const m2=await meta(),p2=m2.sheets.find(s=>s.properties.sheetId===id).properties,h2=(await values(name,'A2:'+col(p2.gridProperties.columnCount-1)+'2'))[0]||[],l2=parse(h2);
   if(!equal(l2.names,desired))throw Error('Cabeçalho pós-escrita divergiu; revisar manualmente');
   const f=(await values(name,col(l2.t)+'3:'+col(l2.t)+'3',true))[0]?.[0];const wanted='=SUM('+desired.map((_,i)=>col(first+3*i+2)+'3').join(';')+')';if(str(f).replace(/\s/g,'').toUpperCase()!==wanted)throw Error('Total pós-escrita divergiu');
   if(removal&&j.operation==='replace'){const check=await readRemoval();for(const row of removal.changed){const pair=check.oldCells[row-3]||[];if(pair.some(c=>c.userEnteredValue&&Object.keys(c.userEnteredValue).length)||!['','0','00:00','0:00','00:00:00','0:00:00'].includes(str(check.rows[row-3]?.[first+old*3+2])))throw Error('Horários ou HH não foram eliminados');}for(const row of removal.reset){if(str(check.statusCells[row-3]?.[0]?.formattedValue).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()!=='NAO')throw Error('Status NÃO não confirmado');}}
   if(j.planned&&j.operation!=='add'){const day=h2.findIndex((v,i)=>i>l2.t&&str(v)==='Dias');if(day!==l2.t+1+desired.length||desired.some((n,i)=>str(h2[l2.t+1+i])!==n))throw Error('Quadro gerencial pós-escrita divergiu');}if(removal&&j.operation==='remove'&&removal.reset.length){const statuses=await values(name,'F3:F'+end);for(const row of removal.reset)if(str(statuses[row-3]?.[0]).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()!=='NAO')throw Error('Status NÃO não confirmado');}
   };return {requests,preflight,verify,removed:removal?.changed.length||0,reset:removal?.reset.length||0};
 }
}
