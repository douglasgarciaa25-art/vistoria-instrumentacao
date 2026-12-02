import {randomUUID} from 'node:crypto';
import {teamDb} from './team-auth.mjs';
import {weeklyGoogleRequest,weeklyGoogleCanEdit} from './team-drive.mjs';
import {googleAdapter,refreshInstrumentation} from './weekly-fast-sync.mjs';

const SOURCE='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
const TABS=new Map([[0,'Programadas Instrumentação BV'],[2093958954,'Corretivas Instrumentação BV'],[1184093932,'Programadas Instrumentação DW'],[839412743,'Corretivas Instrumentação DW']]);
const exact=id=>{if(id!==SOURCE)throw Error('Fonte não autorizada');};
export function rosterAdapter(request=weeklyGoogleRequest){
 const base=googleAdapter(request);
 return {...base,
 mcp__Google_Drive__get_spreadsheet_metadata:async({spreadsheet_id,include_conditional_format_rules})=>{exact(spreadsheet_id);return {result:await request('?fields='+encodeURIComponent('spreadsheetId,properties(title),sheets(properties(sheetId,title,hidden,gridProperties(rowCount,columnCount))'+(include_conditional_format_rules?',conditionalFormats':'')+')'))};},
 mcp__Google_Drive__get_spreadsheet_range:async({spreadsheet_id,sheet_name,range,value_render_option})=>{exact(spreadsheet_id);if(![...TABS.values()].includes(sheet_name)||!/^([A-Z]+[0-9]+):([A-Z]+[0-9]+)$/.test(range))throw Error('Intervalo fora do escopo');return {result:await request('/values/'+encodeURIComponent("'"+sheet_name+"'!"+range)+'?valueRenderOption='+(value_render_option==='FORMULA'?'FORMULA':'FORMATTED_VALUE'))};},
 mcp__Google_Drive__batch_update_spreadsheet:async({spreadsheet_id,requests})=>{exact(spreadsheet_id);const allowed=new Set(['updateCells','updateDimensionProperties','insertDimension','copyPaste','repeatCell','addConditionalFormatRule']);if(!Array.isArray(requests)||requests.length>20||requests.some(r=>{const k=Object.keys(r),v=r[k[0]];if(k.length!==1||!allowed.has(k[0]))return true;const ranges=[v.start,v.range,v.source,v.destination,...(v.rule?.ranges||[])].filter(Boolean);return !ranges.length||ranges.some(x=>!TABS.has(x.sheetId))||new Set(ranges.map(x=>x.sheetId)).size!==1;}))throw Error('Escrita de equipe fora do escopo');return {result:await request(':batchUpdate',{method:'POST',body:{requests}})};}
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
 }catch{if(acquired)try{await finish('error','Sincronização rápida não concluída; fila preservada.');}catch{}return {state:'pending'};}
 async function finish(status,detail){await db('rpc/vistoria_weekly_fast_finish',{method:'POST',body:JSON.stringify({p_lease:lease,p_status:status,p_detail:detail})});}
}

// Restricted to the four original instrumentation tabs. Preserves historical hours.
export async function syncWeeklyRoster(tools,refresh,db,jobId){
 const spreadsheet_id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',project_id='qwfsvyqyxpraulmwkfdb';
 const str=v=>String(v??'').trim(),norm=v=>str(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,''),col=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
 const specs={BV:{true:[0,'Programadas Instrumentação BV'],false:[2093958954,'Corretivas Instrumentação BV']},DW:{true:[1184093932,'Programadas Instrumentação DW'],false:[839412743,'Corretivas Instrumentação DW']}};
 const meta=async()=>(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id,include_conditional_format_rules:true})).result;
 const values=async(name,range,formula=false)=>(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range,value_render_option:formula?'FORMULA':'FORMATTED_VALUE'})).result.values||[];
 const jobs=await db('vistoria_weekly_roster_jobs?state=eq.pending&id=eq.'+encodeURIComponent(jobId)+'&limit=1');const result={rosterSynced:0,rosterConflicts:[]};
 const finish=async(j,state,detail)=>{const rows=await db('vistoria_weekly_roster_jobs?id=eq.'+encodeURIComponent(j.id)+'&state=eq.pending',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({state,detail,finished_at:new Date().toISOString()})});if(rows?.length!==1)throw Error('Registro mudou durante a sincronização');};
 for(const j of jobs){
  let writeAttempted=false;
  try{
   if(!['add','remove','replace'].includes(j.operation))throw Error('Operação inválida');
   const [id,name]=specs[j.unit]?.[String(j.planned)]||[];if(id===undefined)throw Error('Aba inválida');
   if((await db('vistoria_weekly_direct_jobs?unit=eq.'+encodeURIComponent(j.unit)+'&state=eq.pending&select=id&limit=1')).length)continue;
   const m=await meta(),sheet=m.sheets.find(s=>s.properties.sheetId===id),p=sheet?.properties;if(p?.title!==name)throw Error('Aba original alterada');
   const first=j.planned?6:5,readHeader=async()=>{const r=(await values(name,'A2:'+col(p.gridProperties.columnCount-1+0)+'2'))[0]||[];return r;},h=await readHeader();
   const parse=h=>{const t=h.findIndex((v,i)=>i>=first&&str(v)==='Total');if(t<=first||(t-first)%3)throw Error('Estrutura de HH não reconhecida');return {t,names:Array.from({length:(t-first)/3},(_,i)=>str(h[first+i*3]))}};
   const {t,names}=parse(h),expected=j.expected_techs;if(!Array.isArray(expected)||expected.length<1||expected.length>40)throw Error('Equipe de origem inválida');
   const old=expected.indexOf(j.old_name),fresh=str(j.new_name),archive='[INATIVO] '+j.old_name;
   if(['remove','replace'].includes(j.operation)&&(old<0||!j.old_name||j.old_name.startsWith('[INATIVO] ')))throw Error('Técnico de origem inválido');
   if(['add','replace'].includes(j.operation)&&(!/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,79}$/u.test(fresh)||expected.some(x=>norm(x.replace(/^\[INATIVO\] /,''))===norm(fresh))))throw Error('Nome inválido ou já existente (inclusive histórico)');
   const desired=expected.slice();if(j.operation!=='add')desired[old]=archive;if(j.operation!=='remove')desired.push(fresh);
   const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
   if(equal(names,desired)){await refresh(tools);await finish(j,'synced','Equipe confirmada na planilha');result.rosterSynced++;continue;}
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
   if(j.operation!=='add'){const c=first+old*3;requests.push(write(1,c,archive),hide(c,c+3,true));if(j.planned){const managerIdx=h.findIndex((v,i)=>i>t&&str(v)==='Dias');const ix=t+1+old;if(managerIdx>ix&&str(h[ix])===j.old_name)requests.push(write(1,ix,'='+col(c)+'2'));}}
   if(j.operation!=='remove'){
    if(expected.length>=40)throw Error('Limite de colunas da equipe');
    requests.push(insert(t,3),paste(1,2,t-3,t,1,2,t,t+3,'PASTE_NORMAL'),write(1,t,fresh),hide(t,t+3,false),paste(2,end,t-3,t,2,end,t,t+3,'PASTE_FORMAT'),paste(2,end,t-3,t-1,2,end,t,t+2,'PASTE_DATA_VALIDATION'),format(2,end,t,t+2,'TIME','hh:mm'),format(2,end,t+2,t+3,'TIME','[h]:mm'),repeat(2,end,t+2,t+3,'=IF(COUNT('+col(t)+'3:'+col(t+1)+'3)<2;0;MOD('+col(t+1)+'3-'+col(t)+'3;1))'),repeat(2,end,t+3,t+4,'=SUM('+[...expected.map((_,i)=>col(first+2+i*3)+'3'),col(t+2)+'3'].join(';')+')'));
    if(j.planned){const day=h.findIndex((v,i)=>i>t&&str(v)==='Dias');if(day<=t+1)throw Error('Matriz de utilização não encontrada');const d=day+3,dayCol=col(d+1),hh=col(t+2);requests.push(insert(d,1),paste(1,7,d-1,d,1,7,d,d+1,'PASTE_FORMAT'),write(1,d,'='+col(t)+'2'),repeat(2,7,d,d+1,'=SUMIF($C$3:$C$'+end+';$'+dayCol+'3;$'+hh+'$3:$'+hh+'$'+end+')'),format(2,7,d,d+1,'TIME','[h]:mm'));const rule=sheet.conditionalFormats?.find(r=>r.gradientRule&&r.ranges?.some(x=>x.startColumnIndex<=day-1&&x.endColumnIndex>day-1&&x.startRowIndex===2));if(rule)requests.push({addConditionalFormatRule:{rule:{ranges:[rg(2,7,d,d+1)],gradientRule:rule.gradientRule},index:0}});}
   }
   // Re-read the exact old header just before committing. No times are cleared or reassigned.
   if(!equal(parse(await readHeader()).names,expected))throw Error('Cabeçalho mudou durante a conferência');
   writeAttempted=true;
   await tools.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id,requests});
   const m2=await meta(),p2=m2.sheets.find(s=>s.properties.sheetId===id).properties,h2=(await values(name,'A2:'+col(p2.gridProperties.columnCount-1)+'2'))[0]||[],l2=parse(h2);
   if(!equal(l2.names,desired))throw Error('Cabeçalho pós-escrita divergiu; revisar manualmente');
   if(j.operation!=='remove'){const f=(await values(name,col(l2.t)+'3:'+col(l2.t)+'3',true))[0]?.[0];if(!str(f).includes(col(l2.t-1)+'3'))throw Error('Total pós-escrita não inclui novo técnico');}
   await refresh(tools);await finish(j,'synced','Equipe confirmada na planilha; históricos preservados');result.rosterSynced++;
  }catch(e){const msg=String(e.message||e).slice(0,300);if(writeAttempted||/timeout|abort|429|temporarily|5\d\d|rate limit|fetch failed|Google Planilhas: (401|403)|Banco indisponível|Falha no banco|Registro mudou/i.test(msg))throw e;await finish(j,'conflict',msg);result.rosterConflicts.push({unit:j.unit,reason:msg});}
 }
 return result;
}
