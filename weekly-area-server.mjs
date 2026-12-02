import {randomUUID,randomInt} from 'node:crypto';
import {teamDb} from './team-auth.mjs';
import {weeklyGoogleRequest,weeklyGoogleCanEdit} from './team-drive.mjs';
import {googleAdapter,refreshInstrumentation,discoverAreaTabs} from './weekly-fast-sync.mjs';

const SOURCE='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
export const areaName=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase();
export const validArea=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9 _-]{0,39}$/.test(v)&&v===areaName(v)&&!['BV','DW','__PROTO__','CONSTRUCTOR','PROTOTYPE'].includes(v);
const nameFor=(unit,planned)=>(planned?'Programadas':'Corretivas')+' Instrumentação '+unit;
const column=i=>{let out='';for(i++;i;i=Math.floor((i-1)/26))out=String.fromCharCode(65+(i-1)%26)+out;return out;};
const text=v=>({userEnteredValue:{stringValue:v}});
const formula=v=>({userEnteredValue:{formulaValue:v}});
const number=v=>({userEnteredValue:{numberValue:v}});
const rg=(id,r0,r1,c0,c1)=>({sheetId:id,startRowIndex:r0,endRowIndex:r1,startColumnIndex:c0,endColumnIndex:c1});
const write=(id,row,col,values)=>({updateCells:{start:{sheetId:id,rowIndex:row,columnIndex:col},rows:[{values}],fields:'userEnteredValue'}});
const repeat=(range,cell,fields)=>({repeatCell:{range,cell,fields}});
const fmt=(type,pattern)=>({userEnteredFormat:{numberFormat:{type,pattern}}});
const DAYS=['SEGUNDA','TERÇA','QUARTA','QUINTA','SEXTA','SÁBADO','DOMINGO'];
const labels=['Total programado HH','Quantidade de ordens programadas','Ordens concluídas','HH Realizado','Não Programado N° Ordens','Não Programado HH','Aderência à programação','Utilização padrão','Disponível padrão','Aderência ao HH Programado'];
export function validTeam(names){
 if(!Array.isArray(names)||names.length<1||names.length>20||names.some(n=>typeof n!=='string'||n!==n.trim()||!/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,79}$/u.test(n)))return false;
 const key=n=>areaName(n).replace(/[^A-Z0-9]/g,'');
 return new Set(names.map(key)).size===names.length;
}
// Create empty sheets rather than copying live operations or hours from BV/DW.
// The schedule and staffing targets are explicit inputs; never manufacture real HH.
export function buildAreaRequests(unit,names,ids){
 if(!validArea(unit)||!validTeam(names)||!Array.isArray(ids)||ids.length!==2||ids.some(x=>!Number.isInteger(x)||x<1||x>2147483647)||ids[0]===ids[1])throw Error('Área, equipe ou identificadores inválidos.');
 const requests=[true,false].map((planned,index)=>{const first=planned?6:5,total=first+names.length*3,day=total+1+names.length;return {addSheet:{properties:{sheetId:ids[index],title:nameFor(unit,planned),gridProperties:{rowCount:planned?1000:500,columnCount:Math.max(35,day+names.length+5),frozenRowCount:2,frozenColumnCount:2}}}};});
 for(const [index,planned] of [true,false].entries()){
  const id=ids[index],rows=planned?1000:500,first=planned?6:5,total=first+names.length*3,base=total+1,day=base+names.length,cols=Math.max(35,day+names.length+5);
  const end=rows;
  const header=['Ordem','TxtDesc.Oper.','Programação','Loc.instalação',planned?'HH Estimado':'HH',...(planned?['Executadas']:[]),...names.flatMap(n=>[n,'Término','HH']),'Total'];
  requests.push(write(id,1,0,header.map(text)),repeat(rg(id,1,2,0,total+1),{userEnteredFormat:{backgroundColor:{red:.20,green:.08,blue:.38},textFormat:{bold:true,foregroundColor:{red:1,green:1,blue:1}},wrapStrategy:'WRAP'}},'userEnteredFormat'));
  const val=(c,values)=>({setDataValidation:{range:rg(id,2,end,c,c+1),rule:{condition:{type:'ONE_OF_LIST',values:values.map(userEnteredValue=>({userEnteredValue}))},strict:true,showCustomUi:true}}});
  requests.push(val(2,DAYS));if(planned)requests.push(val(5,['SIM','NÃO']));
  for(let i=0;i<names.length;i++){
   const a=first+i*3,b=a+1,h=a+2;
   requests.push(repeat(rg(id,2,end,a,b+1),fmt('TIME','hh:mm'),'userEnteredFormat.numberFormat'),
    repeat(rg(id,2,end,h,h+1),{...formula('=IF(COUNT('+column(a)+'3:'+column(b)+'3)<2;0;MOD('+column(b)+'3-'+column(a)+'3;1))'),...fmt('TIME','[h]:mm')},'userEnteredValue,userEnteredFormat.numberFormat'));
  }
  requests.push(repeat(rg(id,2,end,total,total+1),{...formula('=SUM('+names.map((_,i)=>column(first+i*3+2)+'3').join(';')+')'),...fmt('TIME','[h]:mm')},'userEnteredValue,userEnteredFormat.numberFormat'));
  if(planned){
   requests.push(write(id,0,base,[text('Utilização Padrão')]),write(id,1,base,[...names.map((_,i)=>formula('='+column(first+i*3)+'2')),text('Dias')]));
   for(let i=0;i<5;i++)requests.push(write(id,2+i,day,[text(DAYS[i])]));
   for(let i=0;i<names.length;i++)requests.push(repeat(rg(id,2,7,base+i,base+i+1),{...formula('=SUMIF($C$3:$C$'+end+';$'+column(day)+'3;$'+column(first+i*3+2)+'$3:$'+column(first+i*3+2)+'$'+end+')'),...fmt('TIME','[h]:mm')},'userEnteredValue,userEnteredFormat.numberFormat'));
   const m=column(base),t=column(total),ref="'"+nameFor(unit,false)+"'!",ct=column(5+names.length*3);
   const vals=['=SUM(E3:E'+end+')','=COUNTA(A3:A'+end+')','=COUNTIF(F3:F'+end+';"SIM")','=SUM('+t+'3:'+t+end+')','=COUNTA('+ref+'A3:A500)','=SUM('+ref+ct+'3:'+ct+'500)','=IFERROR('+m+'13/'+m+'11;0)','=IFERROR('+m+'9/'+m+'25;0)',null,'=IFERROR('+m+'15*24/'+m+'9;0)'];
   // Available planned HH must be explicitly entered by management (blank on creation).
   for(let i=0;i<labels.length;i++){
    requests.push(write(id,7+i*2,base,[text(labels[i])]));
    if(vals[i])requests.push(write(id,8+i*2,base,[formula(vals[i])]));
    if([3,5].includes(i))requests.push(repeat(rg(id,8+i*2,9+i*2,base,base+1),fmt('TIME','[h]:mm'),'userEnteredFormat.numberFormat'));
    if([6,7,9].includes(i))requests.push(repeat(rg(id,8+i*2,9+i*2,base,base+1),fmt('PERCENT','0.00%'),'userEnteredFormat.numberFormat'));
   }
   requests.push(write(id,28,base,[text('Justificativas')]));
  }
  requests.push({updateDimensionProperties:{range:{sheetId:id,dimension:'COLUMNS',startIndex:1,endIndex:2},properties:{pixelSize:320},fields:'pixelSize'}});
 }
 return requests;
}
export function planAreaMutation(sheets,action,unit,next,names,ids){
 if(!validArea(unit)||!['create','rename','archive'].includes(action))throw Error('BV e DW são áreas originais protegidas. Nome ou operação inválida.');
 const props=sheets.map(x=>x.properties||x),titles=new Set(props.map(p=>p.title)),pair=discoverAreaTabs(sheets).filter(x=>x[4]===unit);
 const collides=u=>[true,false].some(p=>titles.has(nameFor(u,p)));
 if(action==='create'){if(collides(unit))throw Error('Nome já utilizado, inclusive por uma aba arquivada.');return buildAreaRequests(unit,names,ids);}
 if(pair.length!==2)throw Error('As duas abas da área devem estar disponíveis.');
 if(action==='rename'&&(!validArea(next)||next===unit||collides(next)))throw Error('Novo nome inválido ou já utilizado.');
 return pair.map(([title,id,,,u,planned])=>({updateSheetProperties:{properties:{sheetId:id,...(action==='rename'?{title:nameFor(next,planned)}:{hidden:true})},fields:action==='rename'?'title':'hidden'}}));
}
// Structural changes are queued so the authorized hourly worker can execute them even
// when the central Google OAuth permission is unavailable. Queue state is the audit record.
const uuid=v=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(String(v||''));
export async function changeWeeklyArea(body,member,{db=teamDb,run=runAreaImmediate,makeId=()=>randomInt(1,2147483647)}={}){
 if(member?.role!=='admin')return {code:403,body:{error:'Somente administrador.'}};
 const operation=String(body.operation||''),unit=areaName(body.unit),next=operation==='rename'?areaName(body.new_unit):'',names=operation==='create'?body.technicians:[];
 if(!uuid(body.id)||!validArea(unit)||!['create','rename','archive'].includes(operation)||(operation==='rename'&&(!validArea(next)||next===unit))||(operation==='create'&&!validTeam(names)))return {code:400,body:{error:'Informe uma área válida e sua equipe. BV/DW originais são protegidas.'}};
 const old=(await db('vistoria_weekly_area_jobs?id=eq.'+encodeURIComponent(body.id)+'&actor=eq.'+encodeURIComponent(member.google_subject)+'&limit=1'))?.[0];
 if(old)return {code:200,body:{ok:true,unit:old.new_unit||old.unit,state:old.state}};
 const ref=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;
 if(ref?.source_id!==SOURCE)return {code:503,body:{error:'Planilha correta indisponível.'}};
 const pair=(ref.groups||[]).filter(g=>g.unit===unit),target=next||unit;
 if(operation==='create'&&pair.length||operation==='rename'&&ref.groups.some(g=>g.unit===target))return {code:409,body:{error:'Nome de área já utilizado.'}};
 const ids=operation==='create'?[makeId(),makeId()]:[true,false].map(p=>pair.find(g=>g.planned===p)?.sheet_id);
 if(ids.some(id=>!Number.isInteger(id)||id<1||[2093958954,1184093932,839412743].includes(id))||ids[0]===ids[1])return {code:409,body:{error:'Identidade das duas abas não confirmada. Atualize a planilha.'}};
 try{await db('vistoria_weekly_area_jobs',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({id:body.id,actor:member.google_subject,operation,unit,new_unit:next,technicians:names,sheet_ids:ids})});}
 catch(e){if(/(400|409)/.test(String(e.message)))return {code:409,body:{error:'Área com envios, histórico reservado ou alteração em andamento.'}};throw e;}
 const result=await run(body.id,{db});
 return {code:200,body:{ok:true,unit:target,state:result.state}};
}
// Called exclusively while the shared synchronization lease is held.
// Verify exact IDs and titles before any mutation and after writing; retries are idempotent.
export async function syncWeeklyArea(tools,db,refresh,jobId){
 const job=(await db('vistoria_weekly_area_jobs?id=eq.'+encodeURIComponent(jobId)+'&state=eq.pending&limit=1'))?.[0];
 if(!job)return {state:'pending'};
 const {operation,unit,new_unit:next,technicians:names,sheet_ids:ids}=job;
 let attempted=false;
 const meta=async()=>{const m=(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id:SOURCE})).result;if(m.spreadsheetId!==SOURCE)throw Error('Fonte divergente');return m;};
 const finish=async(state,detail)=>{const result=await db('vistoria_weekly_area_jobs?id=eq.'+encodeURIComponent(job.id)+'&state=eq.pending',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({state,detail,finished_at:new Date().toISOString()})});if(result?.length!==1)throw Error('Pedido alterado');return {state};};
 try{
  if(!uuid(job.id)||!validArea(unit)||!['create','rename','archive'].includes(operation)||(operation==='rename'&&(!validArea(next)||next===unit))||!Array.isArray(ids)||ids.length!==2||ids.some(id=>!Number.isInteger(id)||id<1||[2093958954,1184093932,839412743].includes(id))||ids[0]===ids[1])throw Error('Pedido inválido');
  if(operation==='create'&&!validTeam(names))throw Error('Equipe inicial inválida');
  const desired=operation==='rename'?next:unit;
  const matches=(m,u,hidden)=>[true,false].every((p,i)=>m.sheets.some(s=>s.properties.sheetId===ids[i]&&s.properties.title===nameFor(u,p)&&Boolean(s.properties.hidden)===hidden));
  let m=await meta(),done=matches(m,desired,operation==='archive');
  if(!done){
   if(operation!=='create'&&!matches(m,unit,false))throw Error('As abas de origem mudaram. Nenhuma escrita efetuada.');
   if(operation==='create'&&m.sheets.some(s=>ids.includes(s.properties.sheetId)))throw Error('Identificador de aba já utilizado');
   const req=planAreaMutation(m.sheets,operation,unit,next,names,ids);
   // Assert only the selected IDs (or the exact new IDs) can be written.
   if(operation!=='create'&&req.some(r=>!ids.includes(r.updateSheetProperties?.properties?.sheetId)))throw Error('Escopo de escrita incorreto');
   attempted=true;
   await tools.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id:SOURCE,requests:req});
   m=await meta();if(!matches(m,desired,operation==='archive'))throw Error('Alteração não confirmada');
  }
  attempted=true;await refresh();
  const verified=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;
  if(verified?.source_id!==SOURCE||!Array.isArray(verified.groups))throw Error('Referência indisponível após alteração');
  const actual=verified.groups.filter(g=>g.unit===desired);
  if(operation==='archive'?actual.length!==0:actual.length!==2||![true,false].every((p,i)=>actual.some(g=>g.planned===p&&g.sheet_id===ids[i]&&g.read_only===false)))throw Error('As abas ainda não foram confirmadas no aplicativo');
  return await finish('synced',operation==='archive'?'Área arquivada; dados e histórico preservados.':operation==='rename'?'As duas abas foram renomeadas; histórico preservado.':'Programadas e Corretivas criadas sem copiar OS ou horas.');
 }catch(e){
  if(attempted||/429|503|timeout|abort|temporar|fetch failed|Google Planilhas|Falha no banco/i.test(String(e.message)))throw e;
  return finish('conflict',String(e.message||e).slice(0,250));
 }
}
export function areaAdapter(request=weeklyGoogleRequest){
 const base=googleAdapter(request);
 return {...base,mcp__Google_Drive__batch_update_spreadsheet:async({spreadsheet_id,requests})=>{
  if(spreadsheet_id!==SOURCE||!Array.isArray(requests)||!requests.length||requests.length>500||requests.some(r=>Object.keys(r).length!==1||!['addSheet','updateSheetProperties','updateCells','repeatCell','setDataValidation','updateDimensionProperties'].includes(Object.keys(r)[0])))throw Error('Escrita de área fora do escopo');
  return {result:await request(':batchUpdate',{method:'POST',body:{requests}})};
 }};
}
export async function runAreaImmediate(jobId,{db=teamDb,request=weeklyGoogleRequest,canEdit=weeklyGoogleCanEdit,refresh=refreshInstrumentation,leaseId=randomUUID}={}){
 const lease=leaseId(),stamp=new Date(),expires=new Date(stamp.getTime()+180000).toISOString();let locked=false;
 try{
  const rows=await db('vistoria_weekly_fast_control?id=eq.1&mode=eq.active&or=(lease_until.is.null,lease_until.lt.'+encodeURIComponent(stamp.toISOString())+')',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({lease,lease_until:expires})});
  if(!rows?.length)return {state:'pending'};locked=true;
  if(!await canEdit())return {state:'pending'};
  return await syncWeeklyArea(areaAdapter(request),db,()=>refresh(googleAdapter(request),db),jobId);
 }catch{return {state:'pending'};}
 finally{if(locked)try{await db('vistoria_weekly_fast_control?id=eq.1&lease=eq.'+encodeURIComponent(lease),{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({lease:null,lease_until:null})});}catch{}}
}
