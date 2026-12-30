
function weeklyCol(i){let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
// Validate the HH formula's identity, not only its presence. Only repair known
// canonical shapes with an incorrect row (or #REF! due to a displaced range).
export function weeklyHHFormulaRepair(formula,startColumn,row){
 const a=weeklyCol(startColumn),b=weeklyCol(startColumn+1),x=a+row,y=b+row;
 const expected='=IF(COUNT('+x+':'+y+')<2;0;MOD('+y+'-'+x+';1))';
 const f=String(formula??'').replace(/\s/g,'').toUpperCase().replace(/,/g,';');
 if(f===expected)return null;
 if(f==='=IF(COUNT(#REF!)<2;0;MOD(#REF!-#REF!;1))')return expected;
 const m=f.match(/^=IF\(COUNT\(([A-Z]+)(\d+):([A-Z]+)(\d+)\)<2;0;MOD\(([A-Z]+)(\d+)-([A-Z]+)(\d+);1\)\)$/);
 if(m&&m[1]===a&&m[3]===b&&m[5]===b&&m[7]===a&&m[2]===m[4]&&m[2]===m[6]&&m[2]===m[8])return expected;
 throw Error('Fórmula HH fora do padrão na linha '+row+'; nenhum horário alterado.');
}
// Validate every derived column against its canonical reference set.
export function weeklyTotalFormulaRepair(formula,first,total,row){
 const cols=Array.from({length:(total-first)/3},(_,i)=>weeklyCol(first+3*i+2));
 const expected='=SUM('+cols.map(c=>c+row).join(';')+')';
 const f=String(formula??'').replace(/\s/g,'').toUpperCase().replace(/,/g,';');
 if(f===expected)return null;
 const parts=f.match(/^=SUM\(([^()]+)\)$/)?.[1].split(';')||[];
 const refs=parts.map(x=>x.match(/^([A-Z]+)(\d+)$/));
 if(refs.length===cols.length&&refs.every((m,i)=>m&&m[1]===cols[i]&&m[2]===refs[0][2]))return expected;
 throw Error('Fórmula Total HH fora do padrão na linha '+row+'; nenhum horário alterado.');
}
export function weeklyRowFormulaPlan(c,first,total,row){
 const plan=[];for(let i=first;i<total;i+=3){const formula=weeklyHHFormulaRepair(c[i+2]?.userEnteredValue?.formulaValue,i,row);if(formula)plan.push({col:i+2,formula});}
 const formula=weeklyTotalFormulaRepair(c[total]?.userEnteredValue?.formulaValue,first,total,row);if(formula)plan.push({col:total,formula});return plan;
}
export function weeklyFormulaRequests(plan,sheetId,row){return plan.map(({col,formula})=>({updateCells:{range:{sheetId,startRowIndex:row-1,endRowIndex:row,startColumnIndex:col,endColumnIndex:col+1},rows:[{values:[{userEnteredValue:{formulaValue:formula}}]}],fields:'userEnteredValue'}}));}
function weeklySingleRowBatch(requests){
 const base=requests[0]?.updateCells?.range,used=new Set();
 return !!base&&requests.every(({updateCells:u})=>{const r=u?.range;if(!r||u.fields!=='userEnteredValue'||r.sheetId!==base.sheetId||r.startRowIndex!==base.startRowIndex||r.endRowIndex!==r.startRowIndex+1||!Number.isInteger(r.startColumnIndex)||!Number.isInteger(r.endColumnIndex)||r.startColumnIndex<0||r.endColumnIndex>127||r.endColumnIndex<=r.startColumnIndex||u.rows?.length!==1||u.rows[0].values?.length!==r.endColumnIndex-r.startColumnIndex)return false;for(let i=r.startColumnIndex;i<r.endColumnIndex;i++){if(used.has(i))return false;used.add(i);}return true;});
}
function weeklyLayout(header,planned){const start=planned?6:5,str=v=>String(v??'').trim(),total=header.findIndex((v,i)=>i>=start&&str(v)==='Total');if(total<=start||(total-start)%3||total>start+3*40)throw Error('Estrutura das colunas HH alterada');const starts=Array.from({length:(total-start)/3},(_,i)=>start+3*i),techs=starts.map(i=>str(header[i]));const active=techs.filter(x=>x&&!x.startsWith('[INATIVO] ')),norm=x=>x.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');if(new Set(active.map(norm)).size!==active.length)throw Error('Nomes duplicados na equipe');return {start,total,starts,techs,active};}

// Read the native management block, including displayed formula results and conditional colors.
export async function nativeManager(tools,spreadsheet_id,name,values,total){
 const str=v=>String(v??'').trim(), labels=['Total programado HH','Quantidade de ordens programadas','Ordens concluídas','HH Realizado','Não Programado N° Ordens','Não Programado HH','Aderência à programação','Utilização padrão','Disponível padrão','Aderência ao HH Programado'];
 const norm=s=>str(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const base=total+1,day=values[1].findIndex((v,i)=>i>=base&&norm(v)==='dias'),end=values[1].findIndex((v,i)=>i>day&&norm(v)==='dias');if(day<=base||norm(values[0]?.[base])!==norm('Utilização Padrão')||!labels.every((l,i)=>norm(values[7+i*2]?.[base])===norm(l)||(i===9&&str(values[25]?.[base])===','&&/^\d+(?:[,.]\d+)?%$/.test(str(values[26]?.[base])))))return null;
 let styles=[];try{const r=await tools.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id,ranges:["'"+name+"'!"+weeklyCol(base)+"1:"+weeklyCol(end>day?end:day)+"7"],cell_fields:'effectiveFormat(backgroundColor,backgroundColorStyle)'});styles=r.result?.sheets?.find(s=>s.properties?.title===name)?.data?.[0]?.rowData||[]}catch{}
 const color=(r,c)=>{const f=styles[r]?.values?.[c]?.effectiveFormat,b=f?.backgroundColorStyle?.rgbColor||f?.backgroundColor;if(!b||!['red','green','blue'].some(k=>typeof b[k]==='number'))return '';return '#'+['red','green','blue'].map(k=>Math.max(0,Math.min(255,Math.round(Number(b[k]||0)*255))).toString(16).padStart(2,'0')).join('');};
 const originWeek=str(values[0]?.[0]).match(/^SEMANA (\d{4}-\d{2}-\d{2}) \| PRONTA$/i)?.[1];
 const matrix=(cols,dayCol)=>({names:cols.map(i=>str(values[1]?.[base+i])),rows:values.slice(2,7).map((v,i)=>({day:str(v[base+dayCol]),cells:cols.map(c=>({value:str(v[base+c]),color:color(i+2,c)}))})).filter(r=>r.day)});
 return {source_sheet:name,source_range:weeklyCol(base)+'1:'+weeklyCol(end>day?end:day)+'29',metrics:labels.map((label,i)=>({label,value:str(values[8+i*2]?.[base])})),daily:matrix(Array.from({length:day-base},(_,i)=>i),day-base),weekend:end>day?matrix(Array.from({length:end-day-1},(_,i)=>day-base+1+i),end-base):null,justifications:values.slice(28,35).flatMap(r=>r.slice(base)).flatMap(v=>String(v??'').split('\n')).map(v=>str(v).replace(/^\[VT [a-f0-9]{24}\] /,'')).filter(Boolean).filter(v=>!originWeek||C.groupManagerJustifications([v],originWeek).length>0),captured_at:new Date().toISOString()};
}
import {weeklyGoogleRequest,weeklyGoogleCanEdit} from './team-drive.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {teamDb} from './team-auth.mjs';
import {registeredAreaSpecs,registeredWriteIds,registeredGroup,areaTabName,validAreaUnit,fixedAreaIdentity,fixedAreaTabNames} from './weekly-area-registry.mjs';
import './weekly-v2-core.js';
const C=globalThis.VistoriaWeeklyCore;
function markerAhead(marker,week){const m=String(marker||'').trim().toUpperCase().match(/^SEMANA (\d{4}-\d{2}-\d{2}) \| (PRONTA|EM PREPARAÇÃO)$/);return !!m&&C.validDate(m[1])&&C.monday(m[1])===m[1]&&m[1]>week;}
const SOURCE='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
const TABS=new Set(fixedAreaTabNames());
function exact(id){if(id!==SOURCE)throw Error('Fonte não autorizada');}
const AREA_TAB=/^(Programadas|Corretivas) (?:Instrumentação|Área) ([A-ZÀ-ÖØ-Þ0-9][A-ZÀ-ÖØ-Þ0-9 _-]{0,39})$/;
export function discoverAreaTabs(sheets){const pairs=new Map();for(const {properties:p} of sheets||[]){const m=AREA_TAB.exec(p?.title||''),fixed=fixedAreaIdentity(p);if((!m&&!fixed)||p.hidden||!p.gridProperties)continue;const unit=fixed?.unit||m[2],planned=fixed?fixed.planned:m[1]==='Programadas',pair=pairs.get(unit)||{};pair[planned?'planned':'corrective']=p;pairs.set(unit,pair);}return [...pairs].filter(([,p])=>p.planned&&p.corrective).flatMap(([unit,p])=>[true,false].map(planned=>{const t=p[planned?'planned':'corrective'];return [t.title,t.sheetId,t.gridProperties.rowCount,weeklyCol(t.gridProperties.columnCount-1),unit,planned];}));}
function a1(name,range){if(!(TABS.has(name)||AREA_TAB.test(name))||!/^[A-Z]+[0-9]+:[A-Z]+[0-9]+$/.test(range))throw Error('Intervalo fora do escopo');return "'"+name+"'!"+range;}
export function googleAdapter(request=weeklyGoogleRequest){
 return {
  mcp__Google_Drive__get_spreadsheet_metadata:async({spreadsheet_id})=>{exact(spreadsheet_id);return {result:await request('?fields='+encodeURIComponent('spreadsheetId,properties(title),sheets(properties(sheetId,title,hidden,gridProperties(rowCount,columnCount)))'))}},
  mcp__Google_Drive__get_spreadsheet_range:async({spreadsheet_id,sheet_name,range})=>{exact(spreadsheet_id);return {result:await request('/values/'+encodeURIComponent(a1(sheet_name,range))+'?valueRenderOption=FORMATTED_VALUE')}},
  mcp__Google_Drive__get_spreadsheet_cells:async({spreadsheet_id,ranges})=>{exact(spreadsheet_id);for(const r of ranges){const m=r.match(/^'([^']+)'!([A-Z]+\d+:[A-Z]+\d+)$/);if(!m||a1(m[1],m[2])!==r)throw Error('Intervalo não autorizado');}return {result:await request('?includeGridData=true&'+ranges.map(r=>'ranges='+encodeURIComponent(r)).join('&')+'&fields='+encodeURIComponent('sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(formattedValue,userEnteredValue,note,dataValidation,effectiveValue,effectiveFormat(numberFormat,backgroundColor,backgroundColorStyle)))))'))}},
  mcp__Google_Drive__batch_update_spreadsheet:async({spreadsheet_id,requests})=>{exact(spreadsheet_id);if(!Array.isArray(requests)||requests.length>44||(requests.length>3&&!weeklySingleRowBatch(requests))||requests.some(r=>Object.keys(r).length!==1||!r.updateCells||!(r.updateCells.fields==='userEnteredValue'||(r.updateCells.fields==='userEnteredValue,note'&&r.updateCells.range.startColumnIndex===2&&r.updateCells.range.endColumnIndex===3&&r.updateCells.range.endRowIndex===r.updateCells.range.startRowIndex+1))||!Number.isInteger(r.updateCells.range.sheetId)||r.updateCells.range.startRowIndex<2))throw Error('Escrita fora do escopo');const ids=requests.map(r=>r.updateCells.range.sheetId);if(ids.some(id=>![0,2093958954,1184093932,839412743].includes(id))){const meta=await request('?fields='+encodeURIComponent('sheets(properties(sheetId,title,hidden,gridProperties(rowCount,columnCount)))'));const allowed=registeredWriteIds(meta.sheets);if(ids.some(id=>!allowed.has(id)))throw Error('Aba não cadastrada para escrita');}return {result:await request(':batchUpdate',{method:'POST',body:{requests}})}}
 };
}

export async function refreshInstrumentation(tools,db){
 const spreadsheet_id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',project_id='qwfsvyqyxpraulmwkfdb';
 const m=(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id})).result;
 const fixedSpecs=registeredAreaSpecs(m.sheets);const specs=[['BV',true,2003,'AH'],['BV',false,1000,'AC'],['DW',true,2003,'AH'],['DW',false,1000,'AC']].map(([unit,planned,rows,col])=>{const entry=fixedSpecs[unit]?.[String(planned)];if(!entry)throw Error('Aba original não confirmada: '+unit);return [entry[1],entry[0],rows,col,unit,planned];});
 const str=v=>String(v??'').trim(),num=v=>{const s=str(v).replace(',','.');return s&&Number.isFinite(Number(s))?Number(s):null},minutes=v=>{const a=str(v).match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);return a?Number(a[1])*60+Number(a[2])+Number(a[3]||0)/60:null;},area=t=>{const a=str(t).toUpperCase().split(/[-_]/).filter(Boolean);return /^FL\d+$/.test(a[0])?(a[1]||'Sem área'):a[0]||'Sem área'};
 const weekTransitions={};
 const registered=registeredAreaSpecs(m.sheets);
 const groups=[],extraSpecs=discoverAreaTabs(m.sheets).filter(s=>!['BV','DW'].includes(s[4])),extraGroups=new Map();
 for(const [name,id,rows,col,unit,planned] of [...specs,...extraSpecs]){const extra=!['BV','DW'].includes(unit),readOnly=extra&&registered[unit]?.[String(planned)]?.[0]!==id;try{
  const p=m.sheets.find(s=>s.properties.sheetId===id)?.properties;
  if(!p||p.title!==name||p.gridProperties.rowCount<rows)throw Error('Estrutura da planilha alterada: '+name);
  const response=await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range:'A1:'+weeklyCol(p.gridProperties.columnCount-1)+p.gridProperties.rowCount});
  const v=response.result?.values;if(!Array.isArray(v)||v[1]?.slice(0,5).join('|')!=='Ordem|TxtDesc.Oper.|Programação|Loc.instalação|'+(planned?'HH Estimado':'HH'))throw Error('Cabeçalho alterado: '+name);
  const {starts,total,techs,active}=weeklyLayout(v[1],planned);
  const items=v.slice(2).map((r,i)=>({r,row:i+3})).filter(x=>str(x.r[0])&&str(x.r[1])).map(({r,row})=>({row,os:str(r[0]),description:str(r[1]),day:str(r[2]),tag:str(r[3]),area:area(r[3]),planned_minutes:num(r[4])===null?null:Math.round(num(r[4])*60),executed:planned?str(r[5]):'',total_minutes:minutes(r[total]),technicians:starts.map((j,k)=>({name:techs[k],start:str(r[j]),end:str(r[j+1]),minutes:minutes(r[j+2])}))}));
  if(!readOnly&&items.length){const lastRow=items[items.length-1].row;const notes=await tools.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id,ranges:["'"+name+"'!C3:C"+lastRow]});const data=notes.result?.sheets?.find(s=>s.properties?.sheetId===id)?.data?.[0];if(!data)throw Error('Notas de remanejamento indisponíveis');for(const item of items){const n=data.rowData?.[item.row-1-(data.startRow??2)]?.values?.[0]?.note;const move=C.readMoveNote(n,item);if(move)item.remanejamento={week:move.week,original:move.original,day:move.day};}}
  const manager=planned?await nativeManager(tools,spreadsheet_id,name,v,total):null;
  // A1 is an explicit operator marker, never infer a week from the calendar alone.
  if(planned){const marker=str(v[0]?.[0]).toUpperCase();weekTransitions[unit]={marker:/^SEMANA \d{4}-\d{2}-\d{2} \| (PRONTA|EM PREPARAÇÃO)$/.test(marker)?marker:'',signature:JSON.stringify([techs,items.map(x=>[x.os,x.description,x.day,x.tag,x.planned_minutes])])};}
  const group={name,unit,planned,techs,active_techs:active,items,read_only:readOnly,...(manager?{manager}:{})};if(extra){if(planned&&!manager)throw Error('Painel gerencial não compatível');const pair=extraGroups.get(unit)||[];pair.push(group);extraGroups.set(unit,pair);}else groups.push(group);
 }catch(e){if(!extra)throw e;extraGroups.delete(unit);}}
 for(const pair of extraGroups.values())if(pair.length===2&&pair.some(g=>g.planned)&&pair.some(g=>!g.planned)){if(pair.some(g=>g.read_only))pair.forEach(g=>g.read_only=true);groups.push(...pair);}
 // The same verified read-only rules apply to all compatible area pairs, including future ones.
 for(const g of groups.filter(x=>x.planned&&x.manager)){try{const other=groups.find(x=>x.unit===g.unit&&!x.planned);if(other)g.manager=reconcileManagerHours(g,other);}catch{g.manager={...g.manager,validation:{state:'review',corrections:0,issues:['Não foi possível conferir o painel; dados originais preservados.']}};}}
 const all=groups.flatMap(g=>g.items),bv=groups.find(g=>g.unit==='BV'&&g.planned);
 const unique=xs=>[...new Set(xs.filter(Boolean))];
 const ref={source_id:spreadsheet_id,source_title:m.properties.title,roster:{},areas:unique(all.map(x=>x.area)),tags:unique(all.map(x=>x.tag)),orders:unique(all.map(x=>x.os)),descriptions:unique(all.map(x=>x.description))};
 const original={source_id:spreadsheet_id,source_title:m.properties.title,groups,week_transitions:weekTransitions,plan:bv.items.map(r=>[r.os,r.description,r.day,r.tag,r.planned_minutes===null?'':String(r.planned_minutes/60)]),logs:[],teams:[],vacations:[],cycles:[]};
 const res=await db('vistoria_weekly_sheet_reference?on_conflict=id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({id:1,payload:ref,updated_at:new Date().toISOString(),original_payload:original,original_updated_at:new Date().toISOString()})});
 return {result:res,original,summary:groups.map(g=>({tab:g.name,operations:g.items.length,hh:g.items.reduce((n,r)=>n+(r.planned_minutes||0),0)/60}))};
}

// Read-only cross-check of the native panel against the actual rows in both tabs.
// Never writes sheet formulas, modifies jobs, or changes the reporting source.
export function reconcileManagerHours(planned,corrective){
 const native=planned?.manager;if(!native||!corrective||planned.unit!==corrective.unit)return native;
 const norm=x=>String(x??'').trim().normalize('NFC').toLocaleLowerCase('pt-BR');
 const days=['SEGUNDA','TERÇA','QUARTA','QUINTA','SEXTA','SÁBADO','DOMINGO'];
 const dayKey=x=>String(x??'').trim().toUpperCase().normalize('NFC');
 const hh=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
 const parse=v=>{const m=String(v??'').trim().match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);return m&&(!m[3]||m[3]==='00')?Number(m[1])*60+Number(m[2]):null;};
 const m=structuredClone(native),issues=[],changes=[];
 const groups=[planned,corrective],names=planned.active_techs||planned.techs||[];
 const keys=names.map(norm);
 const rosterOK=groups.every(g=>Array.isArray(g.techs)&&Array.isArray(g.items)&&g.techs.every(n=>norm(n))&&new Set(g.techs.map(norm)).size===g.techs.length)&&new Set(keys).size===keys.length;
 const sums=new Map(),bad=new Set();let correctiveHH=0,correctiveComplete=true,complete=true;
 if(rosterOK){
  for(const g of groups)for(const row of g.items){
   const day=dayKey(row.day);let total=0,valid=days.includes(day)&&Array.isArray(row.technicians)&&row.technicians.length===g.techs.length;
   const slots=new Map();
   for(const t of row.technicians||[]){
    const k=norm(t.name),a=String(t.start??'').trim(),b=String(t.end??'').trim(),n=t.minutes;
    let ok=g.techs.some(name=>norm(name)===k)&&!slots.has(k);
    if(!a&&!b){ok=ok&&(n===null||n===0);if(ok)slots.set(k,0);}
    else{try{const span=C.duration(C.directTime(a),C.directTime(b),0);ok=ok&&Number.isSafeInteger(n)&&n===span.minutes;}catch{ok=false;}if(ok)slots.set(k,n);}
    if(!ok){valid=false;bad.add(day+'|'+k);}
   }
   for(const k of g.techs.map(norm)){if(!slots.has(k)){valid=false;bad.add(day+'|'+k);}else{const n=slots.get(k);total+=n;if(days.includes(day))sums.set(day+'|'+k,(sums.get(day+'|'+k)||0)+n);}}
   if(!valid||row.total_minutes!==total){complete=false;if(!g.planned)correctiveComplete=false;for(const k of keys)bad.add(day+'|'+k);if(!days.includes(day))for(const d of days)for(const k of keys)bad.add(d+'|'+k);}
   if(!g.planned)correctiveHH+=total;
  }
 }else{complete=false;correctiveComplete=false;issues.push('Equipe ou estrutura de horários ambígua.');}
 if(rosterOK){
  for(const [part,wanted] of [['daily',days.slice(0,5)],['weekend',days.slice(5)]]){
   const original=m[part];
   const oldNames=original?.names||[],oldRows=original?.rows||[];
   const distinct=new Set(oldNames.map(norm)).size===oldNames.length&&new Set(oldRows.map(row=>dayKey(row.day))).size===oldRows.length;
   if(!distinct){issues.push('Cabeçalhos duplicados no quadro '+part+'.');continue;}
   const visible=[...oldNames.filter(n=>keys.includes(norm(n))),...names.filter(n=>!oldNames.some(x=>norm(x)===norm(n)))];
   // Match the technician, never the position of their columns in either source tab.
   m[part]={names:visible,rows:wanted.map(day=>{
    const old=oldRows.find(row=>dayKey(row.day)===day);
    return {day,cells:visible.map(n=>{
     const k=norm(n),cell=old?.cells?.[oldNames.findIndex(x=>norm(x)===k)]||{value:'',color:''};
     if(bad.has(day+'|'+k)||groups.some(g=>!g.techs.some(x=>norm(x)===k))){issues.push('Horas não verificáveis: '+day+' / '+n);return cell;}
     const total=sums.get(day+'|'+k)||0;
     if(parse(cell.value)===total)return cell;
     changes.push({indicator:part,day,technician:n});return {value:hh(total),color:''};
    })};
   })};
  }
  const metrics=m.metrics||[];
  const completed=metrics.find(x=>norm(x.label)===norm('Ordens concluídas'));
   const verifiedDone=planned.items.filter(x=>C.directTeamDone(x,true)).length;
   if(completed&&complete&&String(completed.value).trim()!==String(verifiedDone)){completed.value=String(verifiedDone);changes.push({indicator:'Ordens concluídas'});}
   const count=metrics.find(x=>norm(x.label)===norm('Não Programado N° Ordens'));
  if(count&&String(count.value).trim()!==String(corrective.items.length)){count.value=String(corrective.items.length);changes.push({indicator:'Quantidade de corretivas'});}
  const hours=metrics.find(x=>norm(x.label)===norm('Não Programado HH'));
  if(hours&&correctiveComplete&&parse(hours.value)!==correctiveHH){hours.value=hh(correctiveHH);changes.push({indicator:'HH corretivas'});}
 }
 if(!complete)issues.push('Há horários ou totais não conciliados; os valores não verificáveis foram preservados.');
 m.validation={state:issues.length?'review':changes.length?'corrected':'ok',corrections:changes.length,issues:[...new Set(issues)].slice(0,20)};
 return m;
}

// A failed receipt is historical only when live hours and HH are proven.
// Known displaced formulas may be repaired; reconciliation never writes hours.
export function weeklyConflictProof(C,job,receipts,item){
 const key=C.directRowKey(job.target||{}),same=r=>r.unit===job.unit&&r.week===job.week&&r.planned===job.planned&&r.technician===job.technician&&C.directRowKey(r.target||{})===key;
 const technical=r=>/^(HH calculado diverge|Total de HH da OS diverge|Verificação pós-escrita|Status não confirmado|Fórmula HH fora do padrão|Fórmula Total HH fora do padrão)/i.test(String(r.detail||''));
 const slot=item?.technicians?.find(t=>t.name===job.technician);
 if(!slot||C.directRowKey(item)!==key)return null;
 let duration;try{duration=C.duration(C.directTime(slot.start),C.directTime(slot.end),0);}catch{return null;}
 if(!Number.isFinite(slot.minutes)||Math.abs(slot.minutes-duration.minutes)>0.01||!Number.isFinite(item.total_minutes)||item.technicians.some(t=>!Number.isFinite(t.minutes))||Math.abs(item.total_minutes-item.technicians.reduce((sum,t)=>sum+t.minutes,0))>0.01)return null;
 const matches=r=>same(r)&&!r.target?.reset&&r.target?.conflict_resolution?.kind!=='superseded'&&r.start_min===duration.start_min&&r.end_min===duration.end_min&&(!r.planned||!r.executed||item.executed==='SIM');
 const candidates=receipts.filter(r=>(r.state==='synced'||r.state==='conflict'&&technical(r))&&matches(r)&&Number.isFinite(Date.parse(r.created_at))).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
 const newer=candidates.find(r=>Date.parse(r.created_at)>Date.parse(job.created_at));
 if(technical(job)&&matches(job))return {kind:'verified',proof:job,duration};
 if(newer)return {kind:'superseded',proof:newer,duration};
 return null;
}
function weeklyExpectedItem(C,item){
 const technicians=[];for(const t of item.technicians||[]){const a=C.directTime(t.start),b=C.directTime(t.end);let minutes=0;if(a&&b){try{minutes=C.duration(a,b,0).minutes;}catch{return null;}}else if(t.start||t.end)return null;technicians.push({...t,minutes});}
 return {...item,technicians,total_minutes:technicians.reduce((n,t)=>n+t.minutes,0)};
}
export async function reconcileWeeklyConflicts(tools,db,original,deadline=Date.now()+10000,jobId){
 if(original?.source_id!==SOURCE||!Array.isArray(original.groups)||Date.now()>deadline)return 0;
 const week=C.monday(new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
 const [bindings,conflicts]=await Promise.all([db('vistoria_weekly_direct_binding?week=eq.'+week),db('vistoria_weekly_direct_jobs?state=eq.conflict&week=eq.'+week+(jobId?'&id=eq.'+encodeURIComponent(jobId):'')+'&order=created_at.desc,id.asc&limit=40')]);
 if(!Array.isArray(conflicts)||!conflicts.length)return 0;
 const enc=encodeURIComponent,seen=new Set();let resolved=0;
 const raw=c=>c?.userEnteredValue, val=c=>String(c?.formattedValue??'').trim(),minutes=c=>typeof c?.effectiveValue?.numberValue==='number'?c.effectiveValue.numberValue*1440:NaN;
 for(const j of conflicts){if(Date.now()>deadline||seen.size>=10)break;
  const k=JSON.stringify([j.unit,j.planned,j.technician,C.directRowKey(j.target||{})]);if(seen.has(k))continue;seen.add(k);
  try{
   const bind=bindings.find(b=>b.unit===j.unit),sig=C.directSignature(original.groups,j.unit);
   if(!bind||bind.week!==week||bind.signature!==sig||!registeredGroup(original.groups,j.unit)||markerAhead(original.week_transitions?.[j.unit]?.marker,week))continue;
   const g=original.groups.find(g=>g.unit===j.unit&&g.planned===j.planned&&!g.read_only);
   const n=g?.techs.indexOf(j.technician),items=g?.items.filter(x=>C.directRowKey(x)===C.directRowKey(j.target||{}));
   if(n===undefined||n<0||!items||items.length!==1||g.techs.filter(t=>t===j.technician).length!==1)continue;
   const item=items[0],receipts=await db('vistoria_weekly_direct_jobs?unit=eq.'+enc(j.unit)+'&week=eq.'+week+'&planned=eq.'+j.planned+'&technician=eq.'+enc(j.technician)+'&order=created_at.desc,id.asc&limit=200');
   if(!Array.isArray(receipts))continue;
   const expected=weeklyExpectedItem(C,item);if(!expected)continue;
   const plans=conflicts.filter(x=>x.unit===j.unit&&x.planned===j.planned&&x.technician===j.technician&&C.directRowKey(x.target||{})===C.directRowKey(j.target||{})).map(job=>({job,proof:weeklyConflictProof(C,job,receipts,expected)})).filter(x=>x.proof);
   if(!plans.length)continue;
   const first=g.planned?6:5,ix=first+3*n,total=first+3*g.techs.length,last=weeklyCol(total),row=item.row;
   if(!Number.isInteger(row)||row<3)continue;
   const result=await tools.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id:SOURCE,ranges:["'"+g.name+"'!A2:"+last+"2","'"+g.name+"'!A"+row+":"+last+row],cell_fields:'formattedValue,userEnteredValue,effectiveValue'});
   const sheet=result.result?.sheets?.find(s=>s.properties?.title===g.name),data=sheet?.data||[],header=data.find(d=>d.startRow===1)?.rowData?.[0]?.values;let c=data.find(d=>d.startRow===row-1)?.rowData?.[0]?.values;
   const matchesLive=c=>c&&C.directRowKey({os:val(c[0]),description:val(c[1]),day:val(c[2]),tag:val(c[3])})===C.directRowKey(item)&&(!g.planned||val(c[5])===item.executed)&&expected.technicians.every((t,i)=>{const k=first+3*i;return !raw(c[k])?.formulaValue&&!raw(c[k+1])?.formulaValue&&C.directTime(val(c[k]))===C.directTime(t.start)&&C.directTime(val(c[k+1]))===C.directTime(t.end)&&Boolean(val(c[k]))===Boolean(t.start)&&Boolean(val(c[k+1]))===Boolean(t.end);});
   if(!header||val(header[total])!=='Total'||g.techs.some((t,i)=>val(header[first+3*i])!==t)||!matchesLive(c))continue;
   const repairs=weeklyRowFormulaPlan(c,first,total,row);
   if(repairs.length){
    const metadata=(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id:SOURCE})).result,spec=registeredAreaSpecs(metadata.sheets)[j.unit]?.[String(j.planned)];
    if(!spec||spec[0]!==sheet.properties.sheetId||spec[1]!==g.name)continue;
    const plannedName=registeredAreaSpecs(metadata.sheets)[j.unit]?.true?.[1];if(!plannedName)continue;
    const marker=(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id:SOURCE,sheet_name:plannedName,range:'A1:A1'})).result?.values?.[0]?.[0];
    if(marker&&marker!=='SEMANA '+week+' | PRONTA')continue;
    const reread=async()=>{const s=(await tools.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id:SOURCE,ranges:["'"+g.name+"'!A"+row+":"+last+row],cell_fields:'formattedValue,userEnteredValue,effectiveValue'})).result?.sheets?.find(s=>s.properties?.title===g.name);return s?.data?.find(d=>d.startRow===row-1)?.rowData?.[0]?.values;};
    const before=await reread();if(!matchesLive(before)||Array.from({length:total+1},(_,i)=>i).some(i=>JSON.stringify(raw(before[i])||null)!==JSON.stringify(raw(c[i])||null))||Date.now()>deadline)continue;
    await tools.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id:SOURCE,requests:weeklyFormulaRequests(repairs,spec[0],row)});
    c=await reread();if(!matchesLive(c))continue;
   }
   if(weeklyRowFormulaPlan(c,first,total,row).length)continue;
   const slot=expected.technicians.find(t=>t.name===j.technician),sum=expected.technicians.map((t,i)=>minutes(c[first+3*i+2]));
   if(sum.some((v,i)=>!Number.isFinite(v)||Math.abs(v-expected.technicians[i].minutes)>0.01)||!Number.isFinite(minutes(c[total]))||Math.abs(minutes(c[total])-expected.total_minutes)>0.01)continue;
   for(const {job,proof} of plans){if(Date.now()>deadline)break;
    const at=new Date().toISOString(),start=C.directTime(slot.start),end=C.directTime(slot.end),detail=(proof.kind==='verified'?'Conflito conciliado: horário e HH conferidos na planilha; sem reenvio. ':'Encerrado sem reenvio: tentativa anterior substituída pelo horário confirmado. ')+start+'–'+end;
    const target={...job.target,conflict_resolution:{kind:proof.kind,proof_id:proof.proof.id,original_detail:job.detail,original_checked_at:job.synced_at,verified_start:start,verified_end:end,verified_minutes:proof.duration.minutes,resolved_at:at}};
    const changed=await db('vistoria_weekly_direct_jobs?id=eq.'+enc(job.id)+'&state=eq.conflict',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({state:'synced',target,detail,synced_at:at})});
    if(changed?.length===1)resolved++;
   }
  }catch{/* Keep genuine or unverifiable conflicts in review; never replay hours. */}
 }
 return resolved;
}

async function syncDirectInstrumentation(tools,C,db,deadline,jobId){
 const spreadsheet_id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',project_id='qwfsvyqyxpraulmwkfdb';
 const str=v=>String(v??'').trim();
 const p=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))[0]?.original_payload;
 if(p?.source_id!==spreadsheet_id)throw Error('Fonte incorreta. Escrita suspensa.');
 const [bindings,jobs]=await Promise.all([db('vistoria_weekly_direct_binding?order=unit.asc'),db('vistoria_weekly_direct_jobs?state=eq.pending'+(jobId?'&id=eq.'+encodeURIComponent(jobId):'')+'&order=created_at.asc,id.asc&limit=10')]);
 if(!jobs.length)return {pending:0,synced:0,conflicts:[]};
 const meta=(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id})).result;
 const specs=registeredAreaSpecs(meta.sheets);
 const stats={pending:jobs.length,synced:0,conflicts:[]};
 const day=(w,d)=>C.directDay(w,d);
 const hhmm=n=>String(Math.floor((n%1440)/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 async function cells(name,row,col){const r=await tools.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id,ranges:["'"+name+"'!A"+row+":"+col+row],cell_fields:"formattedValue,userEnteredValue,dataValidation,effectiveValue,effectiveFormat(numberFormat)"});const s=r.result.sheets?.find(x=>x.properties.title===name);if(!s?.data?.[0]?.rowData?.[0]?.values)throw Error('Não foi possível confirmar as células');return s.data[0].rowData[0].values;}
 const val=c=>str(c?.formattedValue);
 const raw=c=>c?.userEnteredValue;
 function isBlank(c){return !raw(c)||Object.keys(raw(c)).length===0}
 function checkTime(c){if(raw(c)?.formulaValue)throw Error('Horário contém fórmula');if(!c?.dataValidation)return;const k=c.dataValidation.condition?.type;if(k==='ONE_OF_RANGE'||k==='ONE_OF_LIST')return;throw Error('Validação de horário desconhecida');}
 async function finish(j,state,detail){const rows=await db('vistoria_weekly_direct_jobs?id=eq.'+encodeURIComponent(j.id)+'&state=eq.pending',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({state,detail,synced_at:new Date().toISOString()})});if(!Array.isArray(rows)||rows.length!==1)throw Error('Registro mudou durante a sincronização');}

 for(const j of jobs){if(Date.now()>deadline)break;try{
  const bind=bindings.find(b=>b.unit===j.unit),sig=C.directSignature(p.groups,j.unit);
  if(markerAhead(p.week_transitions?.[j.unit]?.marker,j.week))throw Error('Nova semana em preparação. Apontamento anterior preservado para revisão.');
  if(!bind||bind.week!==j.week||bind.signature!==sig||j.signature!==sig)throw Error('Semana ou programação alterada. Reconfirme antes de lançar.');
  const [id,name]=specs[j.unit]?.[String(j.planned)]||[];const props=meta.sheets.find(s=>s.properties.sheetId===id)?.properties;if(!props||props.title!==name)throw Error('Aba original alterada');
  if(!registeredGroup(p.groups,j.unit))throw Error('Área não cadastrada para escrita');const g=p.groups.find(x=>x.name===name&&!x.read_only),n=g?.techs.indexOf(j.technician);if(n<0||n===undefined)throw Error('Coluna do técnico não encontrada');
  const firstCol=j.planned?6:5,total=firstCol+3*g.techs.length,ix=firstCol+3*n,last=weeklyCol(total);
  const [header,liveResponse]=await Promise.all([cells(name,2,last),tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range:'A3:'+last+props.gridProperties.rowCount})]);if(g.techs.some((t,i)=>val(header[firstCol+3*i])!==t)||val(header[total])!=='Total'||val(header[0])!=='Ordem'||val(header[4])!==(j.planned?'HH Estimado':'HH'))throw Error('Cabeçalho mudou');
  const live=liveResponse.result.values;if(!Array.isArray(live))throw Error('Leitura das linhas indisponível');
  const matches=live.map((r,i)=>({r,row:i+3})).filter(({r})=>C.directRowKey({os:r[0],description:r[1],day:r[2],tag:r[3]})===C.directRowKey(j.target));
  if(matches.length>1)throw Error('OS duplicada/ambígua');
  let row,create=false;
  if(matches.length===1)row=matches[0].row;
  else if(!j.planned&&j.target.new_corrective){
    const empty=live.findIndex(r=>r.slice(0,5).every(x=>!str(x))&&g.techs.every((_,i)=>!str(r[firstCol+i*3])&&!str(r[firstCol+i*3+1])));
    if(empty<0)throw Error('Sem linha livre preparada com fórmulas');
    row=empty+3;create=true;
  }else throw Error('OS foi removida ou alterada');
  const c=await cells(name,row,last);
  if(create){if(c.slice(0,5).some(x=>!isBlank(x))||g.techs.some((_,i)=>!isBlank(c[firstCol+i*3])||!isBlank(c[firstCol+i*3+1])))throw Error('Linha livre foi preenchida por outra pessoa');}
  else if(C.directRowKey({os:val(c[0]),description:val(c[1]),day:val(c[2]),tag:val(c[3])})!==C.directRowKey(j.target))throw Error('Identidade da OS mudou');
  if(!raw(c[ix+2])?.formulaValue||!raw(c[total])?.formulaValue)throw Error('Fórmulas originais de HH não encontradas; nenhum horário alterado');
  const repairs=weeklyRowFormulaPlan(c,firstCol,total,row);
  const resetting=j.target.reset===true,a=hhmm(j.start_min),b=hhmm(j.end_min);
  const already=resetting?isBlank(c[ix])&&isBlank(c[ix+1]):C.directTime(val(c[ix]))===a&&C.directTime(val(c[ix+1]))===b;
  const editing=j.target.edit===true,offlinePriority=!resetting&&j.target.offline_priority===true&&j.target.work_schedule?.offline_replay===true;
  if(offlinePriority){
   if(create||raw(c[ix])?.formulaValue||raw(c[ix+1])?.formulaValue)throw Error('Horários protegidos ou OS inexistente');
  }else if(resetting){if(create||!C.directTime(j.target.previous_start)||!C.directTime(j.target.previous_end)||raw(c[ix])?.formulaValue||raw(c[ix+1])?.formulaValue)throw Error('Exclusão inválida ou horários protegidos');if(!already&&(C.directTime(val(c[ix]))!==j.target.previous_start||C.directTime(val(c[ix+1]))!==j.target.previous_end))throw Error('Horários alterados; nenhuma exclusão efetuada');}
  else if(editing){
   if(create||!C.directTime(j.target.previous_start)||!C.directTime(j.target.previous_end)||raw(c[ix])?.formulaValue||raw(c[ix+1])?.formulaValue)throw Error('Edição inválida ou horários protegidos');
   if(!already&&(C.directTime(val(c[ix]))!==j.target.previous_start||C.directTime(val(c[ix+1]))!==j.target.previous_end))throw Error('Horário alterado na planilha após a solicitação. Nenhum valor sobrescrito.');
  }else if(!already&&(!isBlank(c[ix])||!isBlank(c[ix+1])))throw Error('Horário já preenchido na planilha. Não foi sobrescrito.');
  if(!already){checkTime(c[ix]);checkTime(c[ix+1]);}
  // Revalidate both groups immediately before writing, including hours added since the queue request.
  const spans=[], date=day(j.week,j.target.day);if(!date)throw Error('Dia inválido');
  for(const other of p.groups.filter(x=>x.unit===j.unit)){
   const otherIndex=other.techs.indexOf(j.technician);if(otherIndex<0)continue;
   const ci=(other.planned?6:5)+3*otherIndex, endCol=weeklyCol((other.planned?6:5)+3*other.techs.length), pr=meta.sheets.find(x=>x.properties.title===other.name)?.properties;
   if(!pr)throw Error('Aba correspondente indisponível');
   const rows=(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:other.name,range:'A2:'+endCol+pr.gridProperties.rowCount})).result.values;
   if(!Array.isArray(rows)||str(rows[0]?.[ci])!==j.technician||str(rows[0]?.[(other.planned?6:5)+3*other.techs.length])!=='Total')throw Error('Colunas alteradas');
   if(other.planned){if(j.week!==C.monday(new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())))verifyDelayedProgram(rows,j.unit,sig,await previousBoundGroups(db,j.unit,j.week));if(JSON.stringify(weeklyLayout(rows[0],true).techs)!==JSON.stringify(other.techs))throw Error('Equipe alterada na planilha');const current=rows.slice(1).filter(r=>str(r[0])&&str(r[1])).map(r=>({os:str(r[0]),description:str(r[1]),day:str(r[2]),tag:str(r[3]),planned_minutes:str(r[4])?Math.round(Number(str(r[4]).replace(',','.'))*60):null}));const signature=C.directSignature([{...other,items:current}],j.unit);if(signature!==sig)throw Error('Programação mudou na planilha. Reconfirme a semana.');}
   for(const [i,r] of rows.slice(1).entries()){if(other.name===name&&i+3===row)continue;const d=day(j.week,r[2]);if(!str(r[0])||!d||!str(r[ci])||!str(r[ci+1]))continue;
    const span=C.duration(C.directTime(str(r[ci])),C.directTime(str(r[ci+1])),0),epoch=Date.parse(d+'T00:00:00Z')/60000;spans.push([epoch+span.start_min,epoch+span.end_min,d,span.minutes,str(r[0])]);}
  }
  const epoch=Date.parse(date+'T00:00:00Z')/60000, start=epoch+j.start_min,end=epoch+j.end_min;
  const hoursConflict=!resetting&&C.directHoursConflict(spans,date,start,end);if(hoursConflict)throw Error(hoursConflict);
  const current=await cells(name,row,last);
  const watched=Array.from({length:total+1},(_,i)=>i);if(watched.some(k=>JSON.stringify(raw(current[k])||null)!==JSON.stringify(raw(c[k])||null)))throw Error('A linha mudou durante a conferência');
  const requests=[],write=(col,values)=>requests.push({updateCells:{range:{sheetId:id,startRowIndex:row-1,endRowIndex:row,startColumnIndex:col,endColumnIndex:col+values.length},rows:[{values:values.map(v=>v===null?{}:({userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:v}}))}],fields:'userEnteredValue'}});
  if(create)write(0,[j.target.os,j.target.description,j.target.day,j.target.tag,(j.end_min-j.start_min)/60]);
  if(!already)write(ix,resetting?[null,null]:[j.start_min/1440,(j.end_min%1440)/1440]);
  requests.push(...weeklyFormulaRequests(repairs,id,row));
  const resetStatus=resetting&&j.planned&&g.techs.every((_,i)=>{const k=firstCol+i*3;return k===ix||(isBlank(c[k])&&isBlank(c[k+1]));});
  if(resetStatus&&val(c[5])==='SIM'){if(raw(c[5])?.formulaValue)throw Error('Status contém fórmula');const dv=c[5]?.dataValidation?.condition;if(dv?.type==='ONE_OF_LIST'&&!dv.values?.some(v=>str(v.userEnteredValue).toUpperCase()==='NÃO'))throw Error('Status NÃO não permitido');write(5,['NÃO']);}
  if(j.planned&&j.executed&&val(c[5])!=='SIM'){if(raw(c[5])?.formulaValue)throw Error('Status contém fórmula');const dv=c[5]?.dataValidation?.condition;if(dv?.type==='ONE_OF_LIST'&&!dv.values?.some(v=>str(v.userEnteredValue).toUpperCase()==='SIM'))throw Error('Status SIM não permitido');write(5,['SIM']);}
  if(requests.length){if(p.week_transitions){const liveMarker=(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:specs[j.unit]?.true?.[1],range:'A1:A1'})).result?.values?.[0]?.[0];if(markerAhead(liveMarker,j.week))throw Error('Nova semana em preparação. Nenhum horário foi alterado.');}await tools.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id,requests});}
  const verified=await cells(name,row,last);
  if((resetting?(!isBlank(verified[ix])||!isBlank(verified[ix+1])):(C.directTime(val(verified[ix]))!==a||C.directTime(val(verified[ix+1]))!==b))||!raw(verified[ix+2])?.formulaValue||!raw(verified[total])?.formulaValue||C.directRowKey({os:val(verified[0]),description:val(verified[1]),day:val(verified[2]),tag:val(verified[3])})!==C.directRowKey(j.target))throw Error('Verificação pós-escrita não confirmou horários e fórmulas');
  if(weeklyRowFormulaPlan(verified,firstCol,total,row).length)throw Error('Verificação pós-escrita: referência da fórmula HH não confirmada');
  // A successful write is not sufficient: confirm calculated HH as well.
  const calcMinutes=c=>{const n=c?.effectiveValue?.numberValue;if(typeof n==='number'&&Number.isFinite(n))return n*1440;const m=val(c).match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);return m?Number(m[1])*60+Number(m[2])+Number(m[3]||0)/60:null;};
  const ownHH=calcMinutes(verified[ix+2]);
  if(ownHH===null||Math.abs(ownHH-(resetting?0:j.end_min-j.start_min))>0.01)throw Error('HH calculado diverge do horário registrado; conferir fórmula na planilha');
  const allHH=[];for(let k=j.planned?8:7;k<total;k+=3)allHH.push(calcMinutes(verified[k]));
  for(let k=firstCol,i=0;k<total;k+=3,i++){const start=C.directTime(val(verified[k])),end=C.directTime(val(verified[k+1]));if(start&&end){const m=v=>Number(v.slice(0,2))*60+Number(v.slice(3,5));const expected=(m(end)-m(start)+1440)%1440;if(allHH[i]===null||Math.abs(allHH[i]-expected)>0.01)throw Error('HH calculado diverge do horário registrado; conferir fórmula na planilha');}else if((!val(verified[k])||!val(verified[k+1]))&&allHH[i]!==0)throw Error('HH calculado diverge do horário registrado; conferir fórmula na planilha');}
   const totalHH=calcMinutes(verified[total]);
  if(totalHH===null||allHH.some(v=>v===null)||Math.abs(totalHH-allHH.reduce((n,v)=>n+v,0))>0.01)throw Error('Total de HH da OS diverge da soma dos profissionais; conferir fórmula');
  if(j.planned&&j.executed&&val(verified[5])!=='SIM')throw Error('Status não confirmado');if(resetStatus&&val(verified[5])==='SIM')throw Error('Redefinição do status não confirmada');
  await finish(j,'synced',(resetting?'Horas excluídas · ':offlinePriority&&!already?'Prioridade offline (horário anterior: '+(val(c[ix])||'—')+' – '+(val(c[ix+1])||'—')+') · ':'')+name+' · linha '+row);stats.synced++;
 }catch(e){const msg=String(e.message||e).slice(0,250);if(/Google Planilhas: (401|403|429|5\d\d)|timeout|aborted|Falha no banco|fetch failed/i.test(msg))throw e;await finish(j,'conflict',msg);stats.conflicts.push({unit:j.unit,os:j.target.os,reason:msg});}}
 return stats;
}
// The queue takes priority over the full dashboard refresh when a confirmed
// source snapshot exists. The writer still validates the live sheet and uses
// the same shared lease; a successful write is never assumed from the queue.
export async function runWeeklyFastSync({request=weeklyGoogleRequest,db=teamDb,readOnly=false,deadline=Date.now()+35000,jobId,reconcileOnly=false,refresh=refreshInstrumentation,sync=syncDirectInstrumentation}={}){
 const tools=googleAdapter(request);
 const refreshAndReconcile=async(targetId)=>{const snapshot=await refresh(tools,db);if(snapshot.original&&Date.now()<deadline){try{const resolved=await reconcileWeeklyConflicts(tools,db,snapshot.original,deadline,targetId);if(resolved&&Date.now()<deadline)return await refresh(tools,db);}catch{/* Reconciliation must not prevent pending-hour delivery. */}}return snapshot;};
 if(readOnly){const before=await refresh(tools,db);return {summary:before.summary,pending:0,synced:0,conflicts:[],readOnly:true};}
 if(reconcileOnly&&jobId){const after=await refreshAndReconcile(jobId);return {summary:after.summary,pending:0,synced:0,conflicts:[]};}
 if(jobId){
  const result=await sync(tools,C,db,deadline,jobId);
  if(result.synced>0)await refreshAndReconcile();else if(result.conflicts?.length)await refreshAndReconcile(jobId);
  return {summary:[],...result};
 }
 const queued=await db('vistoria_weekly_direct_jobs?state=eq.pending&select=id&order=created_at.asc,id.asc&limit=1');
 const source=queued?.length?(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload:null;
 if(queued?.length&&source?.source_id===SOURCE&&Array.isArray(source.groups)&&source.groups.length){
  const result=await sync(tools,C,db,deadline);
  const after=await refreshAndReconcile();
  return {summary:after.summary,...result};
 }
 // Bootstrap or an empty queue: refresh the source first. A job may arrive
 // during this refresh, so still check the queue before releasing the lease.
 const before=await refreshAndReconcile();
 const result=await sync(tools,C,db,deadline);
 const after=result.synced>0?await refreshAndReconcile():before;
 return {summary:after.summary,...result};
}

// Immediate save/retry uses exactly the same database lease as the scheduled writer.
// The job is already durably queued and the caller has checked its ownership.
export async function runHoursImmediate(jobId,{db=teamDb,canEdit=weeklyGoogleCanEdit,run=runWeeklyFastSync,reconcileOnly=false,now=()=>new Date(),leaseId=randomUUID}={}){
 const lease=leaseId(),stamp=now(),until=new Date(stamp.getTime()+180000).toISOString();let acquired=false;
 const status=async()=>{const row=(await db('vistoria_weekly_direct_jobs?id=eq.'+encodeURIComponent(jobId)+'&select=state&limit=1'))?.[0];return {state:row?.state||'pending'};};
 try{
  const lock=await db('vistoria_weekly_fast_control?id=eq.1&mode=eq.active&or=(lease_until.is.null,lease_until.lt.'+encodeURIComponent(stamp.toISOString())+')',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({lease,lease_until:until,last_started_at:stamp.toISOString(),last_status:'running'})});
  if(!lock?.length)return await status();acquired=true;
  if(!await canEdit())throw Error('Conta central sem permissão de edição');
  const stats=await run({db,jobId,...(reconcileOnly?{reconcileOnly:true}:{}),deadline:Date.now()+22000});
  await finish('ok',JSON.stringify({synced:stats.synced,conflicts:stats.conflicts?.length||0,immediate:true}));acquired=false;
  return await status();
 }catch(e){if(acquired)try{await finish('error','Envio imediato não concluído; fila preservada.');}catch{}try{return await status();}catch{return {state:'pending'};}}
 async function finish(s,detail){await db('rpc/vistoria_weekly_fast_finish',{method:'POST',body:JSON.stringify({p_lease:lease,p_status:s,p_detail:detail})});}
}

async function previousBoundGroups(db,unit,week){const row=(await db('vistoria_weekly_manager_archive?unit=eq.'+encodeURIComponent(unit)+'&week=eq.'+encodeURIComponent(week)+'&select=groups&limit=1'))?.[0];return row?.groups||[];}
function verifyDelayedProgram(rows,unit,signature,previous=[]){const str=v=>String(v??'').trim(),layout=weeklyLayout(rows[0],true);const items=rows.slice(1).filter(r=>str(r[0])&&str(r[1])).map(r=>({os:str(r[0]),description:str(r[1]),day:str(r[2]),tag:str(r[3]),planned_minutes:str(r[4])?Math.round(Number(str(r[4]).replace(',','.'))*60):null,total_minutes:(()=>{const m=str(r[layout.total]).match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);return m?Number(m[1])*60+Number(m[2])+Number(m[3]||0)/60:0;})()}));const groups=[{unit,planned:true,techs:layout.techs,items}];if(C.directMassReset(previous,groups,unit)||C.directSignature(groups,unit)!==signature)throw Error('Programação original mudou. Aguarde confirmação da nova semana.');}
/* Reprogramação de OS sem horas: uma única célula da programação original.
 * A mesma trava é usada pelo apontamento imediato e pelo sincronizador agendado. */
export async function moveWeeklyOrderDay({unit,planned,rowKey,day,week,signature,actor,registeredBy,reason},{db=teamDb,request=weeklyGoogleRequest,canEdit=weeklyGoogleCanEdit,refresh=refreshInstrumentation,now=()=>new Date(),leaseId=randomUUID}={}){
 const allowedDays=['SEGUNDA','TERÇA','QUARTA','QUINTA','SEXTA','SÁBADO','DOMINGO'];
 const safe=v=>String(v??'').trim().replace(/[\r\n\t]+/g,' ').replace(/\|/g,'/');
 const why=typeof reason==='string'?safe(reason):'';
 if(!why||reason.trim().length>1000)throw Error('Informe a justificativa obrigatória do remanejamento (até 1000 caracteres).');
 if(!validAreaUnit(unit)||typeof planned!=='boolean'||!allowedDays.includes(day)||!C.validDate(week)||C.monday(week)!==week||!actor||typeof rowKey!=='string')throw Error('Solicitação de alteração inválida.');
 const delayedWeek=week!==C.monday(new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now()));
 const lease=leaseId(),stamp=now(),until=new Date(stamp.getTime()+180000).toISOString();
 const lock=await db('vistoria_weekly_fast_control?id=eq.1&mode=eq.active&or=(lease_until.is.null,lease_until.lt.'+encodeURIComponent(stamp.toISOString())+')',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({lease,lease_until:until,last_started_at:stamp.toISOString(),last_status:'running'})});
 if(!lock?.length)throw Error('Sincronização em andamento. Tente novamente.');
 let written=false,success=false;
 const tools=googleAdapter(request),spreadsheet_id=SOURCE,str=v=>String(v??'').trim();
 const key=r=>C.directRowKey({os:r[0],description:r[1],day:r[2],tag:r[3]});
 const busyJobs=async()=>{
  const pending=await db('vistoria_weekly_direct_jobs?unit=eq.'+unit+'&state=in.(pending,conflict)&select=state,target,planned&limit=500');
  const roster=await db('vistoria_weekly_roster_jobs?unit=eq.'+unit+'&state=eq.pending&select=id&limit=1');
  if(!Array.isArray(pending)||!Array.isArray(roster)||roster.length||pending.some(j=>j.state==='pending'||(j.planned===planned&&C.directRowKey(j.target||{})===rowKey)))throw Error('Há envios ou alterações de equipe em aberto. Resolva antes de mudar o dia.');
 };
 try{
  if(!await canEdit())throw Error('Conta central sem permissão de edição.');
  await busyJobs();
   if(delayedWeek){const binding=(await db('vistoria_weekly_direct_binding?unit=eq.'+unit+'&select=week,signature&limit=1'))?.[0];if(binding?.week!==week||binding.signature!==signature)throw Error('Programação vinculada alterada. Nenhum registro modificado.');}
  const original=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;
  if(markerAhead(original?.week_transitions?.[unit]?.marker,week))throw Error('Nova semana em preparação. Nenhum registro alterado.');
  if(original?.source_id!==SOURCE||C.directSignature(original.groups,unit)!==signature)throw Error('Programação atualizada. Recarregue a lista.');
  const g=original.groups.find(x=>x.unit===unit&&x.planned===planned&&!x.read_only);
  const found=g?.items.filter(x=>C.directRowKey(x)===rowKey)||[];
  if(found.length!==1)throw Error('OS não encontrada ou ambígua.');
  const target=found[0];
  if(target.day===day){success=true;return {state:'synced',day};}
  if(target.executed==='SIM'||target.technicians?.some(t=>t.start||t.end||Number(t.minutes)>0)||Number(target.total_minutes)>0)throw Error('Esta OS possui horas ou conclusão registrada. O dia não foi alterado.');
  const nextKey=C.directRowKey({...target,day});
  const meta=(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id})).result;
  const ids=registeredAreaSpecs(meta.sheets),[id,name]=ids[unit]?.[String(planned)]||[];if(!registeredGroup(original.groups,unit)||id===undefined)throw Error('Área não cadastrada para escrita');
  const prop=meta.sheets.find(x=>x.properties.sheetId===id&&x.properties.title===name)?.properties;
  if(!prop||g.name!==name)throw Error('Aba original indisponível.');
  const all=(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range:'A2:'+weeklyCol(prop.gridProperties.columnCount-1)+prop.gridProperties.rowCount})).result.values;
  if(!Array.isArray(all)||all[0]?.slice(0,5).join('|')!=='Ordem|TxtDesc.Oper.|Programação|Loc.instalação|'+(planned?'HH Estimado':'HH'))throw Error('Cabeçalho da planilha alterado.');
  if(delayedWeek){const previous=await previousBoundGroups(db,unit,week);if(planned)verifyDelayedProgram(all,unit,signature,previous);else{const pn=ids[unit]?.true?.[1],pp=meta.sheets.find(x=>x.properties.title===pn)?.properties;if(!pp)throw Error('Programação indisponível');const rows=(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:pn,range:'A2:'+weeklyCol(pp.gridProperties.columnCount-1)+pp.gridProperties.rowCount})).result.values;verifyDelayedProgram(rows,unit,signature,previous);}}
   const layout=weeklyLayout(all[0],planned),last=weeklyCol(layout.total);
  if(JSON.stringify(layout.techs)!==JSON.stringify(g.techs))throw Error('Equipe alterada.');
  const matches=all.slice(1).map((r,i)=>({r,row:i+3})).filter(x=>key(x.r)===rowKey);
  if(matches.length!==1||all.slice(1).some(r=>key(r)===nextKey))throw Error('OS duplicada ou alterada. Atualize a lista.');
  const {row}=matches[0];
  const read=async()=>{const result=(await tools.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id,ranges:["'"+name+"'!A"+row+":"+last+row]})).result;const values=result.sheets?.find(x=>x.properties.sheetId===id)?.data?.[0]?.rowData?.[0]?.values;if(!Array.isArray(values))throw Error('Linha indisponível.');return values;};
  const raw=x=>x?.userEnteredValue||null,display=x=>str(x?.formattedValue),rowKeyOf=values=>key(values.map(display));
  const check=values=>{
   if(rowKeyOf(values)!==rowKey||!raw(values[2])?.stringValue||raw(values[2])?.formulaValue)throw Error('Dia ou identidade da OS mudou.');
   if(planned&&display(values[5]).toUpperCase()==='SIM'||layout.starts.some(i=>raw(values[i])||raw(values[i+1])))throw Error('Já existem horários ou conclusão na planilha.');
   const condition=values[2]?.dataValidation?.condition;
   if(condition&&(condition.type!=='ONE_OF_LIST'||!condition.values?.some(v=>str(v.userEnteredValue)===day)))throw Error('Dia não permitido pela validação original da planilha.');
  };
  // O painel gerencial fica na aba Programadas, inclusive para remanejamentos de Corretivas.
  const [managerId,managerName]=ids[unit].true;
  const managerMeta=await request('?fields='+encodeURIComponent('sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)),merges)'));
  const managerSheet=managerMeta.sheets?.find(x=>x.properties?.sheetId===managerId&&x.properties?.title===managerName);
  if(!managerSheet)throw Error('Painel gerencial indisponível. Dia não alterado.');
  const managerValues=(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:managerName,range:'A1:'+weeklyCol(managerSheet.properties.gridProperties.columnCount-1)+'29'})).result.values;
  if(managerValues?.[1]?.slice(0,6).join('|')!=='Ordem|TxtDesc.Oper.|Programação|Loc.instalação|HH Estimado|Executada')throw Error('Cabeçalho do painel alterado.');
  const managerBase=weeklyLayout(managerValues[1],true).total+1;
  if(str(managerValues[27]?.[managerBase]).toLowerCase()!=='justificativas'||(managerSheet.merges||[]).filter(m=>m.startRowIndex===28&&m.startColumnIndex===managerBase&&m.endRowIndex>28&&m.endColumnIndex>managerBase).length!==1)throw Error('Quadro de justificativas não confirmado. Dia não alterado.');
  const anchor=weeklyCol(managerBase)+'29';
  const readJustification=async()=>{
   const result=(await tools.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id,ranges:["'"+managerName+"'!"+anchor+":"+anchor]})).result;
   const grid=result.sheets?.find(x=>x.properties?.sheetId===managerId)?.data?.find(d=>d.startRow===28&&d.startColumn===managerBase);
   if(!grid)throw Error('Quadro de justificativas indisponível.');
   const v=grid.rowData?.[0]?.values?.[0]?.userEnteredValue||{};
   if(Object.keys(v).some(k=>k!=='stringValue'))throw Error('Quadro de justificativas protegido ou não textual.');
   return v.stringValue||'';
  };
  const first=await read();check(first);const firstJustification=await readJustification();await busyJobs();const current=await read();check(current);
  if(await readJustification()!==firstJustification)throw Error('Justificativas alteradas durante a conferência. Tente novamente.');
  if(current.some((v,i)=>JSON.stringify(raw(v))!==JSON.stringify(raw(first[i])))||String(current[2]?.note??'')!==String(first[2]?.note??''))throw Error('Linha modificada durante a conferência.');
  const moveNote=C.writeMoveNote(current[2]?.note,target,day,week);
  const originalDay=C.readMoveNote(current[2]?.note,target,week)?.original||target.day;
  const eventKey=createHash('sha256').update(JSON.stringify([week,unit,planned,target.os,target.tag,target.description,target.day,day,lease])).digest('hex').slice(0,24);
  const line='Semana '+week+' | OS '+safe(target.os)+' | '+safe(target.tag)+' | Remanejamento '+(planned?'programada':'corretiva')+' | Atividade: '+safe(target.description)+' | Dia original: '+safe(originalDay)+' | De: '+safe(target.day)+' | Para: '+day+' | Registrado por: '+safe(registeredBy||actor)+' | Data/hora: '+stamp.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+' | Motivo: '+why;
  const justification=mergeWeeklyJustification(firstJustification,eventKey,line);
  // Lote atômico: dia, nota e justificativa no painel; nenhuma alteração de HH ou status.
  await tools.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id,requests:[{updateCells:{range:{sheetId:id,startRowIndex:row-1,endRowIndex:row,startColumnIndex:2,endColumnIndex:3},rows:[{values:[{userEnteredValue:{stringValue:day},note:moveNote}]}],fields:'userEnteredValue,note'}},{updateCells:{range:{sheetId:managerId,startRowIndex:28,endRowIndex:29,startColumnIndex:managerBase,endColumnIndex:managerBase+1},rows:[{values:[{userEnteredValue:{stringValue:justification}}]}],fields:'userEnteredValue'}}]});written=true;
  const verified=await read();
  if(await readJustification()!==justification||rowKeyOf(verified)!==nextKey||verified[2]?.note!==moveNote||Array.from({length:layout.total+1},(_,i)=>i).some(i=>i!==2&&JSON.stringify(raw(verified[i]))!==JSON.stringify(raw(current[i]))))throw Error('Mudança efetuada, mas a conferência da linha precisa ser revisada na planilha.');
  await refresh(tools,db);
  // Não sobrescrever uma vinculação alterada por outra operação.
  const updated=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;
  const newSignature=C.directSignature(updated?.groups||[],unit);
  if(!updated?.groups?.find(x=>x.unit===unit&&x.planned===true)?.manager?.justifications?.includes(line)||!updated?.groups?.find(x=>x.unit===unit&&x.planned===planned)?.items.some(x=>C.directRowKey(x)===nextKey))throw Error('Dia alterado na planilha; referência ainda não confirmada.');
  if(planned&&newSignature&&newSignature!==signature)await db('vistoria_weekly_direct_binding?unit=eq.'+unit+'&week=eq.'+encodeURIComponent(week)+'&signature=eq.'+encodeURIComponent(signature),{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({signature:newSignature,confirmed_by:actor,confirmed_at:new Date().toISOString()})});
  success=true;return {state:'synced',day};
 }catch(e){if(written)throw Error('A planilha recebeu a alteração. Recarregue e confira o dia antes de tentar novamente. '+e.message);throw e;}
 finally{await db('rpc/vistoria_weekly_fast_finish',{method:'POST',body:JSON.stringify({p_lease:lease,p_status:success?'ok':'error',p_detail:success?'Dia da OS confirmado':'Alteração de dia não confirmada; conferir programação'})}).catch(()=>{});}
}

/** Preserve manually entered lines; identify app-owned lines by a stable weekly OS key. */
export function mergeWeeklyJustification(existing,key,line){
 const marker='[VT '+key+'] ';
 const lines=String(existing??'').split('\n');
 const previous=lines.filter(v=>v.startsWith(marker));
 if(previous.length>1)throw Error('Justificativa duplicada na planilha. Revise antes de editar.');
 if(previous.length===1&&previous[0]===marker+line)return String(existing);
 const next=lines.filter(v=>!v.startsWith(marker));
 if(next.length===1&&next[0]==='')next.pop();
 next.push(marker+line);
 const out=next.join('\n');
 if(out.length>45000)throw Error('Quadro de justificativas cheio. Nenhuma alteração efetuada.');
 return out;
}
export async function markWeeklyNotExecuted({unit,rowKey,week,signature,actor,technician,registeredBy,reason,varianceOnly=false,expectedPlanned,expectedActual,offlinePreviousLine,offlineExpectedHours},{db=teamDb,request=weeklyGoogleRequest,canEdit=weeklyGoogleCanEdit,refresh=refreshInstrumentation,now=()=>new Date(),leaseId=randomUUID}={}){
 const clean=v=>String(v??'').trim().replace(/[\r\n\t]+/g,' ');
 const why=clean(reason);
 if(!why||why.length>1000||!actor||!validAreaUnit(unit)||!rowKey||!signature)throw Error('Informe uma justificativa válida (até 1000 caracteres).');
 const delayedWeek=week!==C.monday(new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now()));
 const lease=leaseId(),stamp=now(),until=new Date(stamp.getTime()+180000).toISOString();
 const lock=await db('vistoria_weekly_fast_control?id=eq.1&mode=eq.active&or=(lease_until.is.null,lease_until.lt.'+encodeURIComponent(stamp.toISOString())+')',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({lease,lease_until:until,last_started_at:stamp.toISOString(),last_status:'running'})});
 if(!lock?.length)throw Error('Sincronização em andamento. Tente novamente.');
 let ok=false,written=false;
 try{
  if(!await canEdit())throw Error('Conta central sem permissão de edição.');
  const pending=await db('vistoria_weekly_direct_jobs?unit=eq.'+unit+'&state=eq.pending&select=id&limit=1');
  const roster=await db('vistoria_weekly_roster_jobs?unit=eq.'+unit+'&state=eq.pending&select=id&limit=1');
  if(!Array.isArray(pending)||!Array.isArray(roster)||pending.length||roster.length)throw Error('Existem envios em andamento. Tente novamente.');
   if(delayedWeek){const binding=(await db('vistoria_weekly_direct_binding?unit=eq.'+unit+'&select=week,signature&limit=1'))?.[0];if(binding?.week!==week||binding.signature!==signature)throw Error('Programação vinculada alterada. Nenhum registro modificado.');}
  const original=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;
  if(markerAhead(original?.week_transitions?.[unit]?.marker,week))throw Error('Nova semana em preparação. Nenhum registro alterado.');
  if(original?.source_id!==SOURCE||C.directSignature(original.groups,unit)!==signature)throw Error('Programação atualizada. Recarregue a lista.');
  const g=original.groups.find(x=>x.unit===unit&&x.planned&&!x.read_only);
  if(!g?.techs.includes(technician)||technician.startsWith('[INATIVO] '))throw Error('Selecione um técnico ativo.');
  const target=g.items.filter(x=>C.directRowKey(x)===rowKey);
  if(target.length!==1)throw Error('OS não encontrada ou ambígua.');
  const tools=googleAdapter(request),spreadsheet_id=SOURCE;
  const meta=await request('?fields='+encodeURIComponent('sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)),merges)'));
  const [id,name]=registeredAreaSpecs(meta.sheets)[unit]?.true||[];if(!registeredGroup(original.groups,unit)||id===undefined)throw Error('Área não cadastrada para escrita');
  const sheet=meta.sheets?.find(x=>x.properties?.sheetId===id&&x.properties?.title===name);
  if(!sheet)throw Error('Aba indisponível.');
  const v=(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range:'A1:'+weeklyCol(sheet.properties.gridProperties.columnCount-1)+sheet.properties.gridProperties.rowCount})).result.values;
  if(v?.[1]?.slice(0,6).join('|')!=='Ordem|TxtDesc.Oper.|Programação|Loc.instalação|HH Estimado|Executada')throw Error('Cabeçalho da planilha alterado.');
  if(delayedWeek)verifyDelayedProgram(v.slice(1),unit,signature,await previousBoundGroups(db,unit,week));
   const layout=weeklyLayout(v[1],true),base=layout.total+1;
  if(!layout.active.includes(technician)||clean(v[27]?.[base]).toLowerCase()!=='justificativas')throw Error('Quadro de justificativas não localizado.');
  const merged=(sheet.merges||[]).filter(m=>m.startRowIndex===28&&m.startColumnIndex===base&&m.endRowIndex>28&&m.endColumnIndex>base);
  if(merged.length!==1)throw Error('Mesclagem do quadro de justificativas não confirmada.');
  const matches=v.slice(2).map((r,i)=>({r,row:i+3})).filter(x=>C.directRowKey({os:x.r[0],description:x.r[1],day:x.r[2],tag:x.r[3]})===rowKey);
  if(matches.length!==1)throw Error('OS alterada na planilha.');
  const row=matches[0].row,anchor=weeklyCol(base)+'29',ranges=["'"+name+"'!A"+row+":"+weeklyCol(layout.total)+row,"'"+name+"'!"+anchor+":"+anchor];
  const read=async()=>{const result=(await tools.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id,ranges})).result;
   const data=result.sheets?.find(s=>s.properties.sheetId===id)?.data||[];
   const entry=data.find(d=>d.startRow===row-1&&(d.startColumn||0)===0)?.rowData?.[0]?.values;
   const anchorData=data.find(d=>d.startRow===28&&d.startColumn===base);
   const cell=anchorData?.rowData?.[0]?.values?.[0]||{};
   if(!entry||!anchorData)throw Error('Não foi possível confirmar a OS.');
   return {entry,cell};
  };
  const val=c=>clean(c?.formattedValue),raw=c=>c?.userEnteredValue||{};
  const check=({entry,cell})=>{
   if(C.directRowKey({os:val(entry[0]),description:val(entry[1]),day:val(entry[2]),tag:val(entry[3])})!==rowKey)throw Error('OS alterada durante a conferência.');
   if(!varianceOnly&&val(entry[5]).toUpperCase()==='SIM')throw Error('Esta OS já está concluída pela equipe.');
   if(raw(entry[5]).formulaValue||raw(cell).formulaValue||Object.keys(raw(cell)).some(k=>k!=='stringValue'))throw Error('Não é seguro alterar o quadro ou status.');
   const dv=entry[5]?.dataValidation?.condition;
   if(!varianceOnly&&dv&&(dv.type!=='ONE_OF_LIST'||!dv.values?.some(x=>clean(x.userEnteredValue)==='NÃO')))throw Error('Status NÃO não permitido na planilha.');
  };
  const liveVariance=entry=>{const p=val(entry[4]).replace(',','.'),m=val(entry[layout.total]).match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);return C.plannedVariance(p&&Number.isFinite(Number(p))?Number(p)*60:null,m?Number(m[1])*60+Number(m[2])+Number(m[3]||0)/60:null);};
  const first=await read();check(first);
  if(offlineExpectedHours!==undefined){const rawHH=val(first.entry[layout.total]),m=rawHH.match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/),actual=m?Number(m[1])*60+Number(m[2])+Number(m[3]||0)/60:rawHH===''?0:NaN;if(!Number.isFinite(actual)||Math.abs(actual-offlineExpectedHours)>0.02)throw Error('Horas da OS alteradas desde o registro offline. Confira antes de justificar.');}
  const variance=varianceOnly?liveVariance(first.entry):null;
  if(varianceOnly&&(!variance||variance.actual<=0||variance.state==='match'||variance.planned!==expectedPlanned||variance.actual!==expectedActual))throw Error('Horas alteradas ou sem diferença. Atualize a lista antes de justificar.');
  const t=target[0],key=createHash('sha256').update(JSON.stringify([week,t.os,t.tag,t.day,t.description,...(varianceOnly?['difference-hh']:[])])).digest('hex').slice(0,24);
  const line=varianceOnly?C.differenceJustificationPrefix(week,t,variance)+'Técnico: '+clean(technician)+(registeredBy?' | Registrado por: '+clean(registeredBy):'')+' | Motivo: '+why:'Semana '+week+' | OS '+clean(t.os)+' | '+clean(t.tag)+' | '+clean(t.day)+' | Técnico: '+clean(technician)+(registeredBy?' | Registrado por: '+clean(registeredBy):'')+' | Motivo: '+why;
  const existingText=raw(first.cell).stringValue||'';
  if(offlinePreviousLine!==undefined){
   const marker='[VT '+key+'] ',previous=String(existingText).split('\n').filter(v=>v.startsWith(marker)).map(v=>v.slice(marker.length));
   if(previous.length>1||((previous[0]||'')!==offlinePreviousLine&&(previous[0]||'')!==line))throw Error('Justificativa alterada por outro técnico. Confira antes de reenviar.');
  }
  const next=mergeWeeklyJustification(existingText,key,line);
  const current=await read();check(current);
  if(JSON.stringify(current.entry.map(raw))!==JSON.stringify(first.entry.map(raw))||JSON.stringify(raw(current.cell))!==JSON.stringify(raw(first.cell)))throw Error('Planilha modificada durante a conferência. Tente novamente.');
  const write=(r,c,value)=>({updateCells:{range:{sheetId:id,startRowIndex:r,endRowIndex:r+1,startColumnIndex:c,endColumnIndex:c+1},rows:[{values:[{userEnteredValue:{stringValue:value}}]}],fields:'userEnteredValue'}});
  const writes=[];if(!varianceOnly&&val(current.entry[5])!=='NÃO')writes.push(write(row-1,5,'NÃO'));if(raw(current.cell).stringValue!==next)writes.push(write(28,base,next));
  if(writes.length){await tools.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id,requests:writes});written=true;}
  const verified=await read();if((varianceOnly?JSON.stringify(verified.entry.map(raw))!==JSON.stringify(first.entry.map(raw))||JSON.stringify(liveVariance(verified.entry))!==JSON.stringify(variance):val(verified.entry[5])!=='NÃO')||raw(verified.cell).stringValue!==next)throw Error('Não foi possível confirmar status e justificativa.');
  await refresh(tools,db);ok=true;return {state:'synced'};
 }catch(e){if(written)throw Error('Alteração enviada à planilha; recarregue e confira antes de tentar novamente. '+e.message);throw e;}
 finally{await db('rpc/vistoria_weekly_fast_finish',{method:'POST',body:JSON.stringify({p_lease:lease,p_status:ok?'ok':'error',p_detail:ok?(varianceOnly?'Justificativa de diferença HH confirmada':'Justificativa de não execução confirmada'):'Justificativa não confirmada'})}).catch(()=>{});}
}

export const justifyWeeklyDifference=(args,options)=>markWeeklyNotExecuted({...args,varianceOnly:true},options);
