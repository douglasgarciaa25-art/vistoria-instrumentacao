import {randomUUID} from 'node:crypto';
import {teamDb} from './team-auth.mjs';
import {weeklyGoogleRequest,weeklyGoogleCanEdit} from './team-drive.mjs';
import {googleAdapter,refreshInstrumentation} from './weekly-fast-sync.mjs';
import {validAreaUnit,registeredGroup,registeredAreaSpecs,officialAreaTabName,fixedAreaUnits} from './weekly-area-registry.mjs';
import './weekly-v2-core.js';
const C=globalThis.VistoriaWeeklyCore;

const ROWS=500, DAYS=['SEGUNDA','TERÇA','QUARTA','QUINTA','SEXTA','SÁBADO','DOMINGO'];
const METRICS=['Total programado HH','Quantidade de ordens programadas','Ordens concluídas','HH Realizado','Não Programado N° Ordens','Não Programado HH','Aderência à programação','Utilização padrão','Disponível padrão','Aderência ao HH Programado'];
const key=s=>String(s??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ');
const col=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
export function areaSpec(name,technicians){
 const unit=String(name??'').trim().normalize('NFC').toUpperCase().replace(/\s+/g,' ');
 if(!validAreaUnit(unit)||fixedAreaUnits.includes(unit)||['BV INTS','DW INTS','BVFR INST'].includes(unit))throw Error('Informe um nome de área novo (2 a 40 caracteres).');
 if(!Array.isArray(technicians)||technicians.length<1||technicians.length>10)throw Error('Informe de 1 a 10 técnicos iniciais.');
 const names=technicians.map(n=>String(n??'').trim().normalize('NFC').replace(/\s+/g,' '));
 if(names.some(n=>!/^[\p{L}][\p{L}\p{M} .'-]{0,79}$/u.test(n)||key(n)==='TOTAL'||key(n)==='DIAS')||new Set(names.map(key)).size!==names.length)throw Error('Os nomes dos técnicos devem ser válidos e distintos.');
 return {unit,names,planned:'Programadas Área '+unit,corrective:'Corretivas Área '+unit};
}
const text=v=>({userEnteredValue:{stringValue:v}}),formula=v=>({userEnteredValue:{formulaValue:v}});
const range=(sheetId,startRowIndex,endRowIndex,startColumnIndex,endColumnIndex)=>({sheetId,startRowIndex,endRowIndex,startColumnIndex,endColumnIndex});
const quote=s=>"'"+s.replace(/'/g,"''")+"'";

// Visual template adapted from the original DW worksheet; no cell contents are changed.
export function areaStyleRequests(sheetId,planned,n,rows){
 if(!Number.isInteger(sheetId)||!Number.isInteger(n)||n<1||n>40||rows<35)throw Error('Estrutura de área inválida');
 const first=planned?6:5,total=first+3*n,base=total+1,width=planned?base+2*n+2:base,req=[];
 const rgb=(red,green,blue)=>({red,green,blue});
 const white=rgb(1,1,1),ink=rgb(.12,.16,.22),blue=rgb(0,.439,.753),gray=rgb(.816,.808,.808),light=rgb(.839,.863,.894),green=rgb(.776,.937,.808);
 const edge={style:'SOLID',color:rgb(.72,.75,.79)},strong={style:'SOLID',color:rgb(.47,.51,.56)};
 const fmt=(r,f)=>req.push({repeatCell:{range:r,cell:{userEnteredFormat:f},fields:Object.keys(f).map(k=>'userEnteredFormat.'+k).join(',')}});
 const font=(size=11,bold=false,color=ink)=>({fontFamily:'Calibri',fontSize:size,bold,foregroundColor:color});
 const align={horizontalAlignment:'CENTER',verticalAlignment:'MIDDLE',wrapStrategy:'WRAP'};
 const border=(r,b=edge,inner=true)=>req.push({updateBorders:{range:r,top:b,bottom:b,left:b,right:b,...(inner?{innerHorizontal:b,innerVertical:b}:{})}});
 const merge=(r)=>req.push({mergeCells:{range:r,mergeType:'MERGE_ALL'}});
 const size=(dimension,startIndex,endIndex,pixelSize)=>req.push({updateDimensionProperties:{range:{sheetId,dimension,startIndex,endIndex},properties:{pixelSize},fields:'pixelSize'}});
 const cond=(ranges,condition,format)=>req.push({addConditionalFormatRule:{index:0,rule:{ranges,booleanRule:{condition,format}}}});
 const gradient=(ranges,zero,mid)=>req.push({addConditionalFormatRule:{index:0,rule:{ranges,gradientRule:{minpoint:{type:'NUMBER',value:'00:00',color:zero},midpoint:{type:'NUMBER',value:'04:00',color:mid},maxpoint:{type:'NUMBER',value:'08:00',color:rgb(.34117648,.73333335,.5411765)}}}}});
 const duration={type:'TIME',pattern:'[h]:mm'},time={type:'TIME',pattern:'hh:mm'};
 req.push({updateSheetProperties:{properties:{sheetId,gridProperties:{hideGridlines:true}},fields:'gridProperties.hideGridlines'}});
 fmt(range(sheetId,0,1,0,width),{...align,backgroundColor:light,textFormat:font(11,true)});
 fmt(range(sheetId,1,2,0,width),{...align,backgroundColor:blue,textFormat:font(11,true,white)});
 fmt(range(sheetId,2,rows,0,base),{...align,textFormat:font()});
 fmt(range(sheetId,2,rows,1,2),{horizontalAlignment:'LEFT'});
 border(range(sheetId,0,2,0,base));border(range(sheetId,2,rows,0,base));
 size('COLUMNS',0,1,132);size('COLUMNS',1,2,330);size('COLUMNS',2,3,115);size('COLUMNS',3,4,180);size('COLUMNS',4,first,105);
 size('COLUMNS',first,total,88);size('COLUMNS',total,total+1,100);size('ROWS',0,1,64);size('ROWS',1,2,32);
 for(let i=0;i<n;i++){const j=first+3*i;fmt(range(sheetId,2,rows,j,j+2),{...align,textFormat:font(11,true),numberFormat:time});fmt(range(sheetId,2,rows,j+2,j+3),{...align,backgroundColor:gray,textFormat:font(11,true),numberFormat:duration});}
 fmt(range(sheetId,2,rows,total,total+1),{...align,backgroundColor:green,textFormat:font(11,true,rgb(0,.38,0)),numberFormat:duration});
 gradient([range(sheetId,2,rows,total,total+1)],white,rgb(.671,.867,.773));
 if(!planned)return req;
 const end=base+n+1,weekend=base+n+1;
 cond([range(sheetId,0,1,0,1)],{type:'TEXT_CONTAINS',values:[{userEnteredValue:'| PRONTA'}]},{backgroundColor:rgb(.82,.937,.859),textFormat:{bold:true,foregroundColor:rgb(.078,.337,.176)}});
 cond([range(sheetId,0,1,0,1)],{type:'TEXT_CONTAINS',values:[{userEnteredValue:'| EM PREPARAÇÃO'}]},{backgroundColor:rgb(1,.918,.749),textFormat:{bold:true,foregroundColor:rgb(.478,.259,.039)}});
 const statusRange=[range(sheetId,2,rows,5,6)];
 cond(statusRange,{type:'TEXT_EQ',values:[{userEnteredValue:'SIM'}]},{backgroundColor:green,textFormat:{bold:true,foregroundColor:rgb(0,.38,0)}});
 cond(statusRange,{type:'TEXT_EQ',values:[{userEnteredValue:'NÃO'}]},{backgroundColor:rgb(1,.83,.83),textFormat:{bold:true,foregroundColor:rgb(.55,.1,.1)}});
 size('COLUMNS',base,width,118);
 merge(range(sheetId,0,1,base,width));fmt(range(sheetId,0,1,base,width),{...align,backgroundColor:light,textFormat:font(13,true)});border(range(sheetId,0,1,base,width),strong,false);
 border(range(sheetId,1,7,base,end));border(range(sheetId,1,4,weekend,width));
 fmt(range(sheetId,2,7,base,base+n),{...align,textFormat:font(11,true),numberFormat:duration});
 fmt(range(sheetId,2,4,weekend,weekend+n),{...align,textFormat:font(11,true),numberFormat:duration});
 for(const r of [range(sheetId,2,7,base+n,end),range(sheetId,2,4,width-1,width)])fmt(r,{...align,backgroundColor:gray,textFormat:font(11,true)});
 gradient([range(sheetId,2,7,base,base+n),range(sheetId,2,4,weekend,weekend+n)],rgb(.9019608,.4862745,.4509804),white);
 for(let row=8;row<=28;row++){
  const r=range(sheetId,row-1,row,base,end);merge(r);
  const label=row%2===0,numberFormat=[9,25].includes(row)?{type:'NUMBER',pattern:'#,##0.00'}:[15,19].includes(row)?duration:[21,23,27].includes(row)?{type:'PERCENT',pattern:'0.00%'}:{type:'NUMBER',pattern:'0'};
  fmt(r,{...align,backgroundColor:label?gray:white,textFormat:font(label?11:14,true),...(label?{}:{numberFormat})});border(r,strong,false);
 }
 size('ROWS',7,28,n===1?36:27);
 const justification=range(sheetId,28,35,base,width);fmt(justification,{backgroundColor:white,horizontalAlignment:'LEFT',verticalAlignment:'TOP',wrapStrategy:'WRAP',textFormat:font()});border(justification,strong,false);
 return req;
}

// Every new scheduling area uses the same independent week-transition controls.
export function weeklyHeaderRequests(sheetId,week){
 const date=new Date(week+'T12:00:00Z');
 if(!Number.isFinite(date.getTime())||date.getUTCDay()!==1||date.toISOString().slice(0,10)!==week)throw Error('Semana inválida para cabeçalho.');
 const label=d=>{const t=new Date(d);t.setUTCDate(t.getUTCDate()+3);const y=t.getUTCFullYear();const first=new Date(Date.UTC(y,0,1,12));const w=Math.ceil(((t-first)/86400000+1)/7);return 'Semana '+String(w).padStart(2,'0')+'/'+y+' | '+d.toISOString().slice(0,10);};
 const weeks=Array.from({length:56},(_,i)=>label(new Date(date.getTime()+i*604800000)));
 const rgb=(red,green,blue)=>({red,green,blue});
 const format=(backgroundColor,foregroundColor,bold=true,size=11,horizontalAlignment='CENTER')=>({backgroundColor,textFormat:{fontFamily:'Arial',fontSize:size,bold,foregroundColor},horizontalAlignment,verticalAlignment:'MIDDLE',wrapStrategy:'WRAP'});
 const control=format(rgb(.898,.937,1),rgb(.098,.227,.376)),ready=format(rgb(.82,.937,.859),rgb(.078,.337,.176)),info=format(rgb(.949,.957,.976),rgb(.157,.239,.337),false,9);
 const note='CONTROLE DE TRANSIÇÃO SEMANAL — VISTORIA TÉCNICA. Cada área tem controles independentes. Selecione EM PREPARAÇÃO antes de alterar a semana ou limpar atividades. Selecione PRONTA somente quando a programação estiver completa.';
 const validation=(values,inputMessage)=>({condition:{type:'ONE_OF_LIST',values:values.map(userEnteredValue=>({userEnteredValue}))},strict:true,showCustomUi:true,inputMessage});
 const values=[
  {...formula('="SEMANA "&RIGHT(B1;10)&" | "&C1'),userEnteredFormat:control,note:'Marcador automático do aplicativo. Não edite A1.'},
  {...text(weeks[0]),userEnteredFormat:control,dataValidation:validation(weeks,'Selecione a semana da programação.'),note:'Altere C1 para EM PREPARAÇÃO antes de escolher a nova semana.'},
  {...text('PRONTA'),userEnteredFormat:ready,dataValidation:validation(['EM PREPARAÇÃO','PRONTA'],'Escolha a situação da programação.'),note},
  {...text('1. Em preparação\n2. Escolha a semana\n3. Atualize as OS\n4. Pronta ao concluir'),userEnteredFormat:{...info,horizontalAlignment:'LEFT'},note},
  {...text('POR QUE?\nPreservar o histórico e as horas da semana anterior.'),userEnteredFormat:info,note},
  {...text('FINALIDADE\nLiberar a nova programação no Vistoria Técnica.'),userEnteredFormat:info,note}
 ];
 const rules=['PRONTA','EM PREPARAÇÃO'].map((state,i)=>({addConditionalFormatRule:{index:0,rule:{ranges:[range(sheetId,0,1,0,1),range(sheetId,0,1,2,3)],booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:'=$C$1="'+state+'"'}]},format:{backgroundColor:i?rgb(1,.918,.749):rgb(.82,.937,.859),textFormat:{bold:true,foregroundColor:i?rgb(.478,.259,.039):rgb(.078,.337,.176)}}}}}}));
 return [{updateCells:{range:range(sheetId,0,1,0,6),rows:[{values}],fields:'userEnteredValue,userEnteredFormat,dataValidation,note'}},{updateDimensionProperties:{range:{sheetId,dimension:'ROWS',startIndex:0,endIndex:1},properties:{pixelSize:96},fields:'pixelSize'}},...rules];
}

export function areaRequests(spec,ids,week){
 const requests=[],additions=[];
 for(const planned of [true,false]){
  const sheetId=ids[planned?'planned':'corrective'],name=spec[planned?'planned':'corrective'],first=planned?6:5,n=spec.names.length,total=first+3*n,base=total+1,width=planned?base+2*n+2:base;
  additions.push({addSheet:{properties:{sheetId,title:name,gridProperties:{rowCount:ROWS,columnCount:width,frozenRowCount:2,frozenColumnCount:first}}}});
  const headers=['Ordem','TxtDesc.Oper.','Programação','Loc.instalação',planned?'HH Estimado':'HH',...(planned?['Executada']:[]),...spec.names.flatMap(n=>[n,'','']),'Total',...(planned?[...spec.names,'Dias',...spec.names,'Dias']:[])];
  const head=Array.from({length:width},()=>({}));head[0]=text(planned?'SEMANA '+week+' | PRONTA':'Atividades corretivas');if(planned)head[base]=text('Utilização Padrão');
  const headerCells=headers.map(v=>v?text(v):{});if(planned)for(let i=0;i<n;i++){const link=formula('='+col(first+3*i)+'2');headerCells[base+i]=link;headerCells[base+n+1+i]=link;}
  requests.push({updateCells:{range:range(sheetId,0,2,0,width),rows:[{values:head},{values:headerCells}],fields:'userEnteredValue'}});
  for(let i=0;i<n;i++)requests.push({mergeCells:{range:range(sheetId,1,2,first+3*i,first+3*i+3),mergeType:'MERGE_ALL'}});
  const rows=Array.from({length:ROWS-2},(_,i)=>{const r=i+3,values=Array.from({length:3*n+1},()=>({}));for(let k=0;k<n;k++){const j=first+3*k,a=col(j)+r,b=col(j+1)+r;values[3*k+2]=formula('=IF(COUNT('+a+':'+b+')<2;0;MOD('+b+'-'+a+';1))');}values[3*n]=formula('=SUM('+Array.from({length:n},(_,k)=>col(first+3*k+2)+r).join(';')+')');return {values};});
  requests.push({updateCells:{range:range(sheetId,2,ROWS,first,total+1),rows,fields:'userEnteredValue'}});
  const fmt=(r,f)=>requests.push({repeatCell:{range:r,cell:{userEnteredFormat:f},fields:'userEnteredFormat'}});
  fmt(range(sheetId,0,2,0,width),{backgroundColor:{red:.11,green:.30,blue:.52},textFormat:{bold:true,foregroundColor:{red:1,green:1,blue:1}},wrapStrategy:'WRAP'});
  for(let i=0;i<n;i++){const j=first+3*i;fmt(range(sheetId,2,ROWS,j,j+2),{numberFormat:{type:'TIME',pattern:'hh:mm'}});fmt(range(sheetId,2,ROWS,j+2,j+3),{numberFormat:{type:'TIME',pattern:'[h]:mm'},backgroundColor:{red:.92,green:.92,blue:.92}});requests.push({setDataValidation:{range:range(sheetId,2,ROWS,j,j+2),rule:{condition:{type:'ONE_OF_RANGE',values:[{userEnteredValue:"='Horários'!$C$2:$C$1441"}]},strict:false,showCustomUi:true}}});}
  fmt(range(sheetId,2,ROWS,total,total+1),{numberFormat:{type:'TIME',pattern:'[h]:mm'},backgroundColor:{red:.9,green:.9,blue:.9}});
  requests.push({setDataValidation:{range:range(sheetId,2,ROWS,2,3),rule:{condition:{type:'ONE_OF_LIST',values:DAYS.map(userEnteredValue=>({userEnteredValue}))},strict:true,showCustomUi:true}}});
  if(planned)requests.push({setDataValidation:{range:range(sheetId,2,ROWS,5,6),rule:{condition:{type:'ONE_OF_LIST',values:['SIM','NÃO'].map(userEnteredValue=>({userEnteredValue}))},strict:true,showCustomUi:true}}});
  requests.push({updateDimensionProperties:{range:{sheetId,dimension:'COLUMNS',startIndex:1,endIndex:2},properties:{pixelSize:320},fields:'pixelSize'}});
  if(!planned)continue;
  const cells=Array.from({length:33},()=>Array.from({length:2*n+2},()=>({})));
  const cr=quote(spec.corrective),pTotal=col(total),cTotal=col(5+3*n);
  const daySum=(k,dayRef)=>{const a=col(first+3*k+2),b=col(5+3*k+2);return formula('=SUMIF($C$3:$C$'+ROWS+';'+dayRef+';$'+a+'$3:$'+a+'$'+ROWS+')+SUMIF('+cr+'!$C$3:$C$'+ROWS+';'+dayRef+';'+cr+'!$'+b+'$3:$'+b+'$'+ROWS+')');};
  for(let d=0;d<5;d++){const r=d+3;cells[d][n]=text(DAYS[d]);for(let k=0;k<n;k++)cells[d][k]=daySum(k,col(base+n)+r);}
  for(let d=0;d<2;d++){const r=d+3;cells[d][2*n+1]=text(DAYS[d+5]);for(let k=0;k<n;k++)cells[d][n+1+k]=daySum(k,col(base+2*n+1)+r);}
  const sumCol=(prefix,c)=>'SUM('+prefix+c+'3:'+c+ROWS+')';
  const vals=[formula('='+sumCol('','E')),formula('=COUNTA(A3:A'+ROWS+')'),formula('=COUNTIF(F3:F'+ROWS+';"SIM")'),formula('='+sumCol('',pTotal)),formula('=COUNTA('+cr+'!A3:A'+ROWS+')'),formula('='+sumCol(cr+'!',cTotal)),formula('=IFERROR('+col(base)+'13/'+col(base)+'11;"")'),formula('=IFERROR('+col(base)+'9/'+col(base)+'25;"")'), {},formula('=IFERROR('+col(base)+'15*24/'+col(base)+'9;"")')];
  // Cross-sheet range qualifier must occur once, at the start of the range.
  vals[5]=formula('=SUM('+cr+'!'+cTotal+'3:'+cTotal+ROWS+')');
  for(let i=0;i<METRICS.length;i++){cells[5+i*2][0]=text(METRICS[i]);cells[6+i*2][0]=vals[i];}
  cells[25][0]=text('Justificativas');
  requests.push({updateCells:{range:range(sheetId,2,35,base,width),rows:cells.map(values=>({values})),fields:'userEnteredValue'}});
  requests.push({mergeCells:{range:range(sheetId,28,35,base,width),mergeType:'MERGE_ALL'}});
  fmt(range(sheetId,28,35,base,width),{wrapStrategy:'WRAP',verticalAlignment:'TOP'});
  fmt(range(sheetId,2,7,base,width),{numberFormat:{type:'TIME',pattern:'[h]:mm'}});
  for(const r of [15,19])fmt(range(sheetId,r-1,r,base,base+1),{numberFormat:{type:'TIME',pattern:'[h]:mm'}});
  for(const r of [9,25])fmt(range(sheetId,r-1,r,base,base+1),{numberFormat:{type:'NUMBER',pattern:'#,##0.00'}});
  requests.push({updateCells:{range:range(sheetId,24,25,base,base+1),rows:[{values:[{note:'Informe as HH disponíveis da equipe na semana. O valor depende da escala e das ausências; não é estimado automaticamente.'}]}],fields:'note'}});
  for(const r of [21,23,27])fmt(range(sheetId,r-1,r,base,base+1),{numberFormat:{type:'PERCENT',pattern:'0.0%'}});
 }
 return [...additions,...requests,...areaStyleRequests(ids.planned,true,spec.names.length,ROWS),...areaStyleRequests(ids.corrective,false,spec.names.length,ROWS),...weeklyHeaderRequests(ids.planned,week)];
}
export async function provisionArea({name,technicians,week,actor},{db=teamDb,request=weeklyGoogleRequest,canEdit=weeklyGoogleCanEdit,refresh=refreshInstrumentation,now=()=>new Date(),leaseId=randomUUID}={}){
 if(!actor)throw Error('Administrador não identificado.');
 const spec=areaSpec(name,technicians);
 if(!C.validDate(week)||C.monday(week)!==week)throw Error('Semana inválida.');
 const stamp=now(),lease=leaseId(),until=new Date(stamp.getTime()+180000).toISOString();
 const lock=await db('vistoria_weekly_fast_control?id=eq.1&mode=eq.active&or=(lease_until.is.null,lease_until.lt.'+encodeURIComponent(stamp.toISOString())+')',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({lease,lease_until:until,last_started_at:stamp.toISOString(),last_status:'running'})});
 if(!lock?.length)throw Error('Sincronização em andamento. Tente novamente.');
 let status='error',created=false;
 try{
  if(!await canEdit())throw Error('Conta central sem permissão de edição.');
  const metadata=await request('?fields='+encodeURIComponent('sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))'));
  const tabs=(metadata.sheets||[]).map(s=>s.properties);
  const existing=tabs.filter(t=>/^(Programadas|Corretivas) (Instrumentação|Área) /i.test(t.title));
  if(existing.some(t=>key(t.title.replace(/^(Programadas|Corretivas) (Instrumentação|Área) /i,''))===key(spec.unit)))throw Error('A área já existe ou possui uma aba parcialmente cadastrada. Nenhum dado alterado.');
  if(tabs.some(t=>[spec.planned,spec.corrective].some(n=>key(t.title)===key('Arquivo '+n))))throw Error('Existe um arquivo desta área. Preserve o histórico ou solicite reativação.');
  if(existing.length>=28)throw Error('Limite de áreas atingido. Solicite revisão da capacidade.');
  const hours=tabs.find(t=>t.title==='Horários');if(!hours||hours.gridProperties.rowCount<1441)throw Error('Lista de horários minuto a minuto indisponível.');
  const used=new Set(tabs.map(t=>t.sheetId));let next=1000000;const id=()=>{while(used.has(next))next++;used.add(next);return next++;};
  const ids={planned:id(),corrective:id()};
  await request(':batchUpdate',{method:'POST',body:{requests:areaRequests(spec,ids,week)}});
  created=true;
  let refreshed=false,bound=false,shared=false;
  try{
   const result=await refresh(googleAdapter(request),db);
   refreshed=[spec.planned,spec.corrective].every(tab=>result?.summary?.some(g=>g.tab===tab));
   if(!refreshed)throw Error('Par de abas ainda não confirmado.');
   const snapshot=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;
   if(!registeredGroup(snapshot?.groups,spec.unit)||snapshot.week_transitions?.[spec.unit]?.marker!=='SEMANA '+week+' | PRONTA')throw Error('Cadastro não confirmado na referência.');
   const signature=C.directSignature(snapshot.groups,spec.unit);
   const pair=snapshot.groups.filter(g=>g.unit===spec.unit);
   if(!signature||pair.some(g=>g.items.length||JSON.stringify(g.techs)!==JSON.stringify(spec.names)))throw Error('Nova área divergiu do cadastro inicial.');
   await db('vistoria_weekly_direct_binding?on_conflict=unit',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify({unit:spec.unit,week,signature,confirmed_by:actor,confirmed_at:new Date().toISOString()})});
   const binding=(await db('vistoria_weekly_direct_binding?unit=eq.'+encodeURIComponent(spec.unit)+'&select=unit,week,signature&limit=1'))?.[0];
   bound=binding?.week===week&&binding.signature===signature;
   const areaKey=spec.unit.toLocaleLowerCase('pt-BR');
   await db('vistoria_shared_areas?on_conflict=area_key',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify({area_key:areaKey,name:spec.unit,deleted:false,actor_subject:actor,updated_at:new Date().toISOString()})});
   const area=(await db('vistoria_shared_areas?area_key=eq.'+encodeURIComponent(areaKey)+'&select=name,deleted&limit=1'))?.[0];
   shared=!!area&&!area.deleted;
   if(bound&&shared)await refresh(googleAdapter(request),db);
  }catch{/* Abas não são apagadas automaticamente após falha parcial. */}
  status=refreshed&&bound&&shared?'ok':'error';
  return {ok:true,unit:spec.unit,sheets:[spec.planned,spec.corrective],read_only:!bound,refreshed,shared,bound};
 }finally{try{await db('rpc/vistoria_weekly_fast_finish',{method:'POST',body:JSON.stringify({p_lease:lease,p_status:status,p_detail:JSON.stringify({areaProvision:true,created})})});}catch{}}
}

 // Remove an optional area from active scheduling without deleting spreadsheet data.
 export async function archiveArea({unit,actor},{db=teamDb,request=weeklyGoogleRequest,canEdit=weeklyGoogleCanEdit,refresh=refreshInstrumentation,now=()=>new Date(),leaseId=randomUUID}={}){
  if(!actor||!validAreaUnit(unit)||['BV','DW'].includes(unit))throw Error('Área original protegida ou área inválida.');
  const stamp=now(),lease=leaseId(),until=new Date(stamp.getTime()+180000).toISOString();
  const lock=await db('vistoria_weekly_fast_control?id=eq.1&mode=eq.active&or=(lease_until.is.null,lease_until.lt.'+encodeURIComponent(stamp.toISOString())+')',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({lease,lease_until:until,last_started_at:stamp.toISOString(),last_status:'running'})});
  if(!lock?.length)throw Error('Sincronização em andamento. Tente novamente.');
  let status='error',archived=false;
  let names=['Programadas Área '+unit,'Corretivas Área '+unit],archives=names.map(n=>'Arquivo '+n);
  const meta=()=>request('?fields='+encodeURIComponent('sheets(properties(sheetId,title,hidden,gridProperties(rowCount,columnCount)))'));
  const pending=async()=>{for(const table of ['vistoria_weekly_direct_jobs','vistoria_weekly_roster_jobs']){const rows=await db(table+'?unit=eq.'+encodeURIComponent(unit)+'&state=in.(pending,conflict)&select=id&limit=1');if(!Array.isArray(rows)||rows.length)throw Error('Há envios pendentes ou conflitos nesta área. Resolva-os antes de excluir.');}};
  try{
   if(!await canEdit())throw Error('Conta central sem permissão de edição.');
   await pending();
   const metadata=await meta(),tabs=(metadata.sheets||[]).map(s=>s.properties),pair=registeredAreaSpecs(metadata.sheets)[unit];
   if(pair?.true&&pair?.false){names=[pair.true[1],pair.false[1]];archives=names.map(n=>'Arquivo '+n);}
   else if(fixedAreaUnits.includes(unit)){const official=[officialAreaTabName(unit,true),officialAreaTabName(unit,false)];if(official.every(n=>tabs.some(t=>t.title==='Arquivo '+n&&t.hidden)))archives=official.map(n=>'Arquivo '+n);}
   const active=names.map(n=>tabs.find(t=>t.title===n)),old=archives.map(n=>tabs.find(t=>t.title===n));
   if(active.every(t=>!t)&&old.every(t=>t?.hidden===true)){archived=true;}
   else{
    if(active.some(t=>!t||t.hidden||!t.gridProperties)||old.some(Boolean)||active[0].sheetId===active[1].sheetId)throw Error('Par de abas não confirmado; nenhum dado alterado.');
    // Renaming preserves sheet IDs, cell values, formulas and links between sheets.
    await pending();
    await request(':batchUpdate',{method:'POST',body:{requests:active.map((t,i)=>({updateSheetProperties:{properties:{sheetId:t.sheetId,title:archives[i],hidden:true},fields:'title,hidden'}}))}});
    const after=((await meta()).sheets||[]).map(s=>s.properties);
    if(!active.every((t,i)=>after.some(a=>a.sheetId===t.sheetId&&a.title===archives[i]&&a.hidden===true)))throw Error('Arquivamento não confirmado. Confira as abas na planilha.');
    archived=true;
   }
   await refresh(googleAdapter(request),db);
   const snapshot=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;
   if(!Array.isArray(snapshot?.groups)||snapshot.groups.some(g=>g.unit===unit)||!['BV','DW'].every(u=>snapshot.groups.some(g=>g.unit===u)))throw Error('Abas arquivadas, mas atualização da lista não confirmada. Atualize a lista.');
   status='ok';
   // Keep the historical binding, archived reports and shared inspection area intact.
   return {ok:true,unit,archived:true,sheets:archives};
  }finally{try{await db('rpc/vistoria_weekly_fast_finish',{method:'POST',body:JSON.stringify({p_lease:lease,p_status:status,p_detail:JSON.stringify({areaArchive:true,unit,archived})})});}catch{}}
 }
