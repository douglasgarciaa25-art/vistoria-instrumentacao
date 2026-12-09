import {randomUUID} from 'node:crypto';
import {teamDb} from './team-auth.mjs';
import {weeklyGoogleRequest,weeklyGoogleCanEdit} from './team-drive.mjs';
import {googleAdapter,refreshInstrumentation} from './weekly-fast-sync.mjs';

const ROWS=500, DAYS=['SEGUNDA','TERÇA','QUARTA','QUINTA','SEXTA','SÁBADO','DOMINGO'];
const METRICS=['Total programado HH','Quantidade de ordens programadas','Ordens concluídas','HH Realizado','Não Programado N° Ordens','Não Programado HH','Aderência à programação','Utilização padrão','Disponível padrão','Aderência ao HH Programado'];
const key=s=>String(s??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ');
const col=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
export function areaSpec(name,technicians){
 const unit=String(name??'').trim().normalize('NFC').toUpperCase().replace(/\s+/g,' ');
 if(!/^[A-ZÀ-ÖØ-Þ0-9][A-ZÀ-ÖØ-Þ0-9 _-]{1,39}$/.test(unit)||['BV','DW','ALL','TODAS','OUTROS'].includes(key(unit)))throw Error('Informe um nome de área novo (2 a 40 caracteres).');
 if(!Array.isArray(technicians)||technicians.length<1||technicians.length>10)throw Error('Informe de 1 a 10 técnicos iniciais.');
 const names=technicians.map(n=>String(n??'').trim().normalize('NFC').replace(/\s+/g,' '));
 if(names.some(n=>!/^[\p{L}][\p{L}\p{M} .'-]{0,79}$/u.test(n)||key(n)==='TOTAL'||key(n)==='DIAS')||new Set(names.map(key)).size!==names.length)throw Error('Os nomes dos técnicos devem ser válidos e distintos.');
 return {unit,names,planned:'Programadas Área '+unit,corrective:'Corretivas Área '+unit};
}
const text=v=>({userEnteredValue:{stringValue:v}}),formula=v=>({userEnteredValue:{formulaValue:v}});
const range=(sheetId,startRowIndex,endRowIndex,startColumnIndex,endColumnIndex)=>({sheetId,startRowIndex,endRowIndex,startColumnIndex,endColumnIndex});
const quote=s=>"'"+s.replace(/'/g,"''")+"'";
export function areaRequests(spec,ids,week){
 const requests=[],additions=[];
 for(const planned of [true,false]){
  const sheetId=ids[planned?'planned':'corrective'],name=spec[planned?'planned':'corrective'],first=planned?6:5,n=spec.names.length,total=first+3*n,base=total+1,width=planned?base+2*n+2:base;
  additions.push({addSheet:{properties:{sheetId,title:name,gridProperties:{rowCount:ROWS,columnCount:width,frozenRowCount:2,frozenColumnCount:first}}}});
  const headers=['Ordem','TxtDesc.Oper.','Programação','Loc.instalação',planned?'HH Estimado':'HH',...(planned?['Executada']:[]),...spec.names.flatMap(n=>[n,'','']),'Total',...(planned?[...spec.names,'Dias',...spec.names,'Dias']:[])];
  const head=Array.from({length:width},()=>({}));head[0]=text(planned?'SEMANA '+week+' | EM PREPARAÇÃO':'Atividades corretivas');if(planned)head[base]=text('Utilização Padrão');
  requests.push({updateCells:{range:range(sheetId,0,2,0,width),rows:[{values:head},{values:headers.map(v=>v?text(v):{})}],fields:'userEnteredValue'}});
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
  const cells=Array.from({length:27},()=>Array.from({length:2*n+2},()=>({})));
  const cr=quote(spec.corrective),pTotal=col(total),cTotal=col(5+3*n);
  const daySum=(k,dayRef)=>{const a=col(first+3*k+2),b=col(5+3*k+2);return formula('=SUMIF($C$3:$C$'+ROWS+';'+dayRef+';$'+a+'$3:$'+a+'$'+ROWS+')+SUMIF('+cr+'!$C$3:$C$'+ROWS+';'+dayRef+';'+cr+'!$'+b+'$3:$'+b+'$'+ROWS+')');};
  for(let d=0;d<5;d++){const r=d+3;cells[d][n]=text(DAYS[d]);for(let k=0;k<n;k++)cells[d][k]=daySum(k,col(base+n)+r);}
  for(let d=0;d<2;d++){const r=d+3;cells[d][2*n+1]=text(DAYS[d+5]);for(let k=0;k<n;k++)cells[d][n+1+k]=daySum(k,col(base+2*n+1)+r);}
  const sumCol=(prefix,c)=>'SUM('+prefix+c+'3:'+c+ROWS+')';
  const vals=[formula('='+sumCol('','E')+'/24'),formula('=COUNTA(A3:A'+ROWS+')'),formula('=COUNTIF(F3:F'+ROWS+';"SIM")'),formula('='+sumCol('',pTotal)),formula('=COUNTA('+cr+'!A3:A'+ROWS+')'),formula('='+sumCol(cr+'!',cTotal)),formula('=IFERROR('+col(base)+'13/'+col(base)+'11;"")'),{}, {},formula('=IFERROR('+col(base)+'15/'+col(base)+'9;"")')];
  // Cross-sheet range qualifier must occur once, at the start of the range.
  vals[5]=formula('=SUM('+cr+'!'+cTotal+'3:'+cTotal+ROWS+')');
  for(let i=0;i<METRICS.length;i++){cells[5+i*2][0]=text(METRICS[i]);cells[6+i*2][0]=vals[i];}
  requests.push({updateCells:{range:range(sheetId,2,29,base,width),rows:cells.map(values=>({values})),fields:'userEnteredValue'}});
  fmt(range(sheetId,2,7,base,width),{numberFormat:{type:'TIME',pattern:'[h]:mm'}});
  for(const r of [9,15,19])fmt(range(sheetId,r-1,r,base,base+1),{numberFormat:{type:'TIME',pattern:'[h]:mm'}});
  for(const r of [21,27])fmt(range(sheetId,r-1,r,base,base+1),{numberFormat:{type:'PERCENT',pattern:'0.0%'}});
 }
 return [...additions,...requests];
}
export async function provisionArea({name,technicians,week,actor},{db=teamDb,request=weeklyGoogleRequest,canEdit=weeklyGoogleCanEdit,refresh=refreshInstrumentation,now=()=>new Date(),leaseId=randomUUID}={}){
 if(!actor)throw Error('Administrador não identificado.');
 const spec=areaSpec(name,technicians);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(week))throw Error('Semana inválida.');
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
  if(existing.length>=28)throw Error('Limite de áreas atingido. Solicite revisão da capacidade.');
  const hours=tabs.find(t=>t.title==='Horários');if(!hours||hours.gridProperties.rowCount<1441)throw Error('Lista de horários minuto a minuto indisponível.');
  const used=new Set(tabs.map(t=>t.sheetId));let next=1000000;const id=()=>{while(used.has(next))next++;used.add(next);return next++;};
  const ids={planned:id(),corrective:id()};
  await request(':batchUpdate',{method:'POST',body:{requests:areaRequests(spec,ids,week)}});
  created=true;
  let refreshed=false;try{const result=await refresh(googleAdapter(request),db);refreshed=[spec.planned,spec.corrective].every(tab=>result?.summary?.some(g=>g.tab===tab));}catch{}
  status='ok';
  return {ok:true,unit:spec.unit,sheets:[spec.planned,spec.corrective],read_only:true,refreshed};
 }finally{try{await db('rpc/vistoria_weekly_fast_finish',{method:'POST',body:JSON.stringify({p_lease:lease,p_status:status,p_detail:JSON.stringify({areaProvision:true,created})})});}catch{}}
}
