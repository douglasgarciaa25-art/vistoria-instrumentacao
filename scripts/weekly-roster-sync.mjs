// Scheduled worker shares the same structural deletion logic as the immediate API.
// This file is self-contained for the scheduled Code Mode runner.
function planRosterRemoval({sheetId,first,old,names,rows,oldCells,statusCells,planned,jobId}){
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

function planRosterStructure({sheetId,first,old,names,header,formulas,planned,operation,newName,removalInputs,removal,end}){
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
function rosterReconcileTargets(groups,unit){
 const key=x=>String(x??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const p=groups.find(g=>g.unit===unit&&g.planned===true)?.techs,c=groups.find(g=>g.unit===unit&&g.planned===false)?.techs;
 if(!Array.isArray(p)||!Array.isArray(c)||!p.length||!c.length||[...p,...c].some(n=>typeof n!=='string'||!key(n)||n.startsWith('[INATIVO] '))||new Set(p.map(key)).size!==p.length||new Set(c.map(key)).size!==c.length)return null;
 const missing=p.find(n=>!c.some(m=>key(m)===key(n))),extra=c.find(n=>!p.some(m=>key(m)===key(n)));
 if(!missing&&!extra)return null;
 const operation=missing?'add':'remove',old_name=missing?'':extra,new_name=missing||'';
 if(missing&&c.length>=40)return null;
 return {unit,planned:false,operation,old_name,new_name,expected_techs:[{planned:false,operation,old_name,new_name,expected_techs:c},{planned:true,operation:'noop',old_name:'',new_name:'',expected_techs:p}]};
}

function pairedRosterTargets(groups,unit,planned,operation,oldName,newName){
 const key=x=>String(x??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 return [planned,!planned].map(p=>{
  const g=groups.find(x=>x.unit===unit&&x.planned===p),names=g?.techs;
  if(!Array.isArray(names)||!names.length||names.some(n=>typeof n!=='string'))throw Error('As duas abas da área precisam estar disponíveis.');
  const active=names.filter(n=>!n.startsWith('[INATIVO] '));
  const old=active.find(n=>key(n)===key(oldName)),fresh=active.find(n=>key(n)===key(newName));
  const archived=names.some(n=>n.startsWith('[INATIVO] ')&&key(n.slice(10))===key(newName));
  let op=operation;
  if(operation==='remove'&&!old)op='noop';
  if(operation==='add'&&fresh)op='noop';
  if(operation==='replace'&&!old)op=fresh?'noop':'add';
  if(operation==='replace'&&old&&fresh)throw Error('Novo técnico já ativo na outra aba; revise a substituição.');
  if(['add','replace'].includes(op)&&(archived||(op==='add'&&names.length>=40)))throw Error('Nome arquivado ou limite atingido na outra aba.');
  return {planned:p,operation:op,old_name:old||'',new_name:newName||'',expected_techs:names};
 });
}

// Restricted to the four original instrumentation tabs. Preserves historical hours in audit notes.
async function syncWeeklyRosterJob(tools,refresh,db,jobId){
 const spreadsheet_id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',project_id='qwfsvyqyxpraulmwkfdb';
 const str=v=>String(v??'').trim(),norm=v=>str(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,''),col=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
 const specs={BV:{true:[0,'Programadas Instrumentação BV'],false:[2093958954,'Corretivas Instrumentação BV']},DW:{true:[1184093932,'Programadas Instrumentação DW'],false:[839412743,'Corretivas Instrumentação DW']}};
 const meta=async(includeRules=false)=>(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id,include_conditional_format_rules:includeRules})).result;
 const values=async(name,range,formula=false)=>(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range,value_render_option:formula?'FORMULA':'FORMATTED_VALUE'})).result.values||[];
 const jobs=await db('vistoria_weekly_roster_jobs?state=eq.pending&id=eq.'+encodeURIComponent(jobId)+'&limit=1');const result={rosterSynced:0,rosterConflicts:[]};
 const finish=async(j,state,detail)=>{const rows=await db('vistoria_weekly_roster_jobs?id=eq.'+encodeURIComponent(j.id)+'&state=eq.pending',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({state,detail,finished_at:new Date().toISOString()})});if(rows?.length!==1)throw Error('Registro mudou durante a sincronização');};
 for(const j of jobs){
  let writeAttempted=false,writeCompleted=false;
  try{
   if(!['add','remove','replace'].includes(j.operation))throw Error('Operação inválida');
   if((await db('vistoria_weekly_direct_jobs?unit=eq.'+encodeURIComponent(j.unit)+'&state=eq.pending&select=id&limit=1')).length)continue;
   const pair=Array.isArray(j.expected_techs)&&j.expected_techs.length===2&&j.expected_techs.every(t=>t&&typeof t==='object'&&!Array.isArray(t));
   const targets=pair?j.expected_techs:[{planned:j.planned,operation:j.operation,old_name:j.old_name,new_name:j.new_name,expected_techs:j.expected_techs}];
   if(pair&&(targets[0].planned!==j.planned||targets[1].planned!==!j.planned||targets[0].operation!==j.operation))throw Error('Escopo de equipe inválido');
   const plans=[];
   for(const target of targets){
    if(typeof target.planned!=='boolean'||!['add','remove','replace','noop'].includes(target.operation)||!Array.isArray(target.expected_techs)||target.expected_techs.some(n=>typeof n!=='string'))throw Error('Aba ou equipe inválida');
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
   const [id,name]=specs[j.unit]?.[String(j.planned)]||[];if(id===undefined)throw Error('Aba inválida');
   const m=await meta(j.operation!=='remove'),sheet=m.sheets.find(s=>s.properties.sheetId===id),p=sheet?.properties;if(p?.title!==name)throw Error('Aba original alterada');
   const first=j.planned?6:5,readHeader=async()=>{const r=(await values(name,'A2:'+col(p.gridProperties.columnCount-1+0)+'2'))[0]||[];return r;},h=await readHeader();
   const parse=h=>{const t=h.findIndex((v,i)=>i>=first&&str(v)==='Total');if(t<=first||(t-first)%3)throw Error('Estrutura de HH não reconhecida');return {t,names:Array.from({length:(t-first)/3},(_,i)=>str(h[first+i*3]))}};
   const {t,names}=parse(h),expected=j.expected_techs;if(!Array.isArray(expected)||expected.length<1||expected.length>40)throw Error('Equipe de origem inválida');
   const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
   if(j.operation==='noop'){if(!equal(names,expected))throw Error('Equipe da outra aba mudou. Atualize antes de tentar novamente.');return {requests:[],removed:0,reset:0,preflight:async()=>{if(!equal(parse(await readHeader()).names,expected))throw Error('Equipe da outra aba mudou');},verify:async()=>{if(!equal(parse(await readHeader()).names,expected))throw Error('Equipe da outra aba mudou');}};}
   const old=expected.indexOf(j.old_name),fresh=str(j.new_name),archive='[INATIVO] '+j.old_name;
   if(['remove','replace'].includes(j.operation)&&(old<0||!j.old_name||j.old_name.startsWith('[INATIVO] ')))throw Error('Técnico de origem inválido');
   if(['add','replace'].includes(j.operation)&&(!/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,79}$/u.test(fresh)||expected.some(x=>norm(x.replace(/^\[INATIVO\] /,''))===norm(fresh))))throw Error('Nome inválido ou já existente (inclusive histórico)');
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
   if(j.operation!=='add'){removalInputs=await readRemoval();removal=planRosterRemoval(removalInputs);structureInputs=await readStructure();const plan=planRosterStructure({sheetId:id,first,old,names,header:h,formulas:structureInputs,planned:j.planned,operation:j.operation,newName:fresh,removalInputs,removal,end});requests.push(...plan.requests);}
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

async function syncWeeklyRoster(tools,refresh){
 const project_id='qwfsvyqyxpraulmwkfdb';
 const sql=async query=>{const r=await tools.mcp__Supabase__execute_sql({project_id,query}),x=JSON.parse(r.text).result,m=x.match(/(?:^|\n)<untrusted-data-[^>\n]+>\r?\n([\s\S]*?)\r?\n<\/untrusted-data-[^>\n]+>/);if(!m)throw Error('Banco indisponível');return JSON.parse(m[1]);};
 const q=v=>"'"+String(v).replace(/'/g,"''")+"'";
 // This worker is invoked under the existing shared synchronization lease.
 // Read the current sheet headers rather than trust a cached roster.
 const spreadsheet_id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
 const meta=(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id})).result;
 const col=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
 for(const unit of ['BV','DW']){
  const busy=await sql("select id from public.vistoria_weekly_roster_jobs where unit="+q(unit)+" and state='pending' union all select id from public.vistoria_weekly_direct_jobs where unit="+q(unit)+" and state='pending' limit 1");if(busy.length)continue;
  const groups=[];
  for(const planned of [true,false]){
   const name=(planned?'Programadas':'Corretivas')+' Instrumentação '+unit,p=meta.sheets?.find(s=>s.properties?.title===name)?.properties;if(!p)break;
   const h=(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range:'A2:'+col(p.gridProperties.columnCount-1)+'2',value_render_option:'FORMATTED_VALUE'})).result.values?.[0]||[];
   const first=planned?6:5,t=h.findIndex((v,i)=>i>=first&&String(v).trim()==='Total');if(t<=first||(t-first)%3)break;
   groups.push({unit,planned,techs:Array.from({length:(t-first)/3},(_,i)=>String(h[first+i*3]??'').trim())});
  }
  const j=rosterReconcileTargets(groups,unit);if(!j)continue;
  // Do not repeatedly retry an identical conflict; a changed roster or manual request can resolve it.
  const target=q(JSON.stringify(j.expected_techs))+'::jsonb';
  await sql("insert into public.vistoria_weekly_roster_jobs(id,unit,planned,week,operation,old_name,new_name,expected_techs,actor) select gen_random_uuid(),"+q(unit)+",false,date_trunc('week',now() at time zone 'America/Sao_Paulo')::date,"+q(j.operation)+","+q(j.old_name)+","+q(j.new_name)+","+target+",'system:roster-reconcile' where not exists(select 1 from public.vistoria_weekly_roster_jobs where unit="+q(unit)+" and (state='pending' or (state='conflict' and expected_techs="+target+"))) and not exists(select 1 from public.vistoria_weekly_direct_jobs where unit="+q(unit)+" and state='pending') on conflict do nothing returning id");
 }
 const jobs=await sql("select id from public.vistoria_weekly_roster_jobs where state='pending' order by created_at,id limit 8");
 const result={rosterSynced:0,rosterConflicts:[]};
 const db=async(path,opts)=>{
  const p=new URLSearchParams(path.split('?')[1]||'');
  if(path.startsWith('vistoria_weekly_roster_jobs?state='))return sql("select * from public.vistoria_weekly_roster_jobs where state='pending' and id="+q(p.get('id').slice(3))+"::uuid limit 1");
  if(path.startsWith('vistoria_weekly_direct_jobs?'))return sql("select id from public.vistoria_weekly_direct_jobs where state='pending' and unit="+q(p.get('unit').slice(3))+" limit 1");
  if(path.startsWith('vistoria_weekly_roster_jobs?id=')&&opts?.method==='PATCH'){const x=JSON.parse(opts.body);if(!['synced','conflict'].includes(x.state))throw Error('Estado inválido');return sql("update public.vistoria_weekly_roster_jobs set state="+q(x.state)+",detail="+q(x.detail)+",finished_at=now() where state='pending' and id="+q(p.get('id').slice(3))+"::uuid returning id");}
  throw Error('Ação fora do escopo');
 };
 for(const j of jobs){const r=await syncWeeklyRosterJob(tools,refresh,db,j.id);result.rosterSynced+=r.rosterSynced;result.rosterConflicts.push(...r.rosterConflicts);}
 return result;
}
