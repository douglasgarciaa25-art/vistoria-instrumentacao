
function weeklyCol(i){let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
function weeklyLayout(header,planned){const start=planned?6:5,str=v=>String(v??'').trim(),total=header.findIndex((v,i)=>i>=start&&str(v)==='Total');if(total<=start||(total-start)%3||total>start+3*40)throw Error('Estrutura das colunas HH alterada');const starts=Array.from({length:(total-start)/3},(_,i)=>start+3*i),techs=starts.map(i=>str(header[i]));const active=techs.filter(x=>x&&!x.startsWith('[INATIVO] ')),norm=x=>x.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');if(new Set(active.map(norm)).size!==active.length)throw Error('Nomes duplicados na equipe');return {start,total,starts,techs,active};}

async function syncDirectInstrumentation(tools,C){
 const spreadsheet_id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',project_id='qwfsvyqyxpraulmwkfdb';
 const q=v=>"'"+String(v).replace(/'/g,"''")+"'",str=v=>String(v??'').trim();
 const markerAhead=(marker,week)=>{const m=str(marker).toUpperCase().match(/^SEMANA (\d{4}-\d{2}-\d{2}) \| (PRONTA|EM PREPARAÇÃO)$/);return !!m&&C.validDate(m[1])&&C.monday(m[1])===m[1]&&m[1]>week;};
 async function sql(query){const r=await tools.mcp__Supabase__execute_sql({project_id,query});const a=typeof r.text==='string'?JSON.parse(r.text):r;const x=a.result;if(Array.isArray(x))return x;const m=typeof x==='string'&&x.match(/(?:^|\n)<untrusted-data-[^>\n]+>\r?\n([\s\S]*?)\r?\n<\/untrusted-data-[^>\n]+>/);if(!m)throw Error('SQL sem confirmação');return JSON.parse(m[1]);}
 const p=(await sql("select original_payload from public.vistoria_weekly_sheet_reference where id=1"))[0]?.original_payload;
 if(p?.source_id!==spreadsheet_id)throw Error('Fonte incorreta. Escrita suspensa.');
 const bindings=await sql("select * from public.vistoria_weekly_direct_binding"),jobs=await sql("select * from public.vistoria_weekly_direct_jobs where state='pending' order by created_at,id limit 100");
 const meta=(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id})).result;
 const specs={BV:{true:[0,'Programadas Instrumentação BV'],false:[2093958954,'Corretivas Instrumentação BV']},DW:{true:[1184093932,'Programadas Instrumentação DW'],false:[839412743,'Corretivas Instrumentação DW']}};
 const stats={pending:jobs.length,synced:0,conflicts:[]};
 const day=(w,d)=>C.directDay(w,d);
 const hhmm=n=>String(Math.floor((n%1440)/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 async function cells(name,row,col){const r=await tools.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id,ranges:["'"+name+"'!A"+row+":"+col+row],cell_fields:"formattedValue,userEnteredValue,dataValidation,effectiveValue,effectiveFormat(numberFormat)"});const s=r.result.sheets?.find(x=>x.properties.title===name);if(!s?.data?.[0]?.rowData?.[0]?.values)throw Error('Não foi possível confirmar as células');return s.data[0].rowData[0].values;}
 const val=c=>str(c?.formattedValue);
 const raw=c=>c?.userEnteredValue;
 function isBlank(c){return !raw(c)||Object.keys(raw(c)).length===0}
 function checkTime(c){if(raw(c)?.formulaValue)throw Error('Horário contém fórmula');if(!c?.dataValidation)return;const k=c.dataValidation.condition?.type;if(k==='ONE_OF_RANGE'||k==='ONE_OF_LIST')return;throw Error('Validação de horário desconhecida');}
 async function finish(j,state,detail){await sql("update public.vistoria_weekly_direct_jobs set state="+q(state)+",detail="+q(detail)+",synced_at=now() where id="+q(j.id)+"::uuid and state='pending' returning id");}
 for(const j of jobs){try{
  const bind=bindings.find(b=>b.unit===j.unit),sig=C.directSignature(p.groups,j.unit);
  if(markerAhead(p.week_transitions?.[j.unit]?.marker,j.week))throw Error('Nova semana em preparação. Apontamento anterior preservado para revisão.');
  if(!bind||bind.week!==j.week||bind.signature!==sig||j.signature!==sig)throw Error('Semana ou programação alterada. Reconfirme antes de lançar.');
  const [id,name]=specs[j.unit]?.[String(j.planned)]||[];const props=meta.sheets.find(s=>s.properties.sheetId===id)?.properties;if(!props||props.title!==name)throw Error('Aba original alterada');
  const g=p.groups.find(x=>x.name===name),n=g?.techs.indexOf(j.technician);if(n<0||n===undefined)throw Error('Coluna do técnico não encontrada');
  const firstCol=j.planned?6:5,total=firstCol+3*g.techs.length,ix=firstCol+3*n,last=weeklyCol(total);
  const header=await cells(name,2,last);if(val(header[ix])!==j.technician||val(header[total])!=='Total'||val(header[0])!=='Ordem'||val(header[4])!==(j.planned?'HH Estimado':'HH'))throw Error('Cabeçalho mudou');
  const live=(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range:'A3:'+last+props.gridProperties.rowCount})).result.values;if(!Array.isArray(live))throw Error('Leitura das linhas indisponível');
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
  const resetting=j.target.reset===true,a=hhmm(j.start_min),b=hhmm(j.end_min);
  const already=resetting?isBlank(c[ix])&&isBlank(c[ix+1]):C.directTime(val(c[ix]))===a&&C.directTime(val(c[ix+1]))===b;
  const editing=j.target.edit===true;
  if(resetting){if(create||!C.directTime(j.target.previous_start)||!C.directTime(j.target.previous_end)||raw(c[ix])?.formulaValue||raw(c[ix+1])?.formulaValue)throw Error('Exclusão inválida ou horários protegidos');if(!already&&(C.directTime(val(c[ix]))!==j.target.previous_start||C.directTime(val(c[ix+1]))!==j.target.previous_end))throw Error('Horários alterados; nenhuma exclusão efetuada');}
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
   if(other.planned){if(JSON.stringify(weeklyLayout(rows[0],true).techs)!==JSON.stringify(other.techs))throw Error('Equipe alterada na planilha');const current=rows.slice(1).filter(r=>str(r[0])&&str(r[1])).map(r=>({os:str(r[0]),description:str(r[1]),day:str(r[2]),tag:str(r[3]),planned_minutes:str(r[4])?Math.round(Number(str(r[4]).replace(',','.'))*60):null}));const signature=C.directSignature([{...other,items:current}],j.unit);if(signature!==sig)throw Error('Programação mudou na planilha. Reconfirme a semana.');}
   for(const [i,r] of rows.slice(1).entries()){if(other.name===name&&i+3===row)continue;const d=day(j.week,r[2]);if(!str(r[0])||!d||!str(r[ci])||!str(r[ci+1]))continue;
    const span=C.duration(C.directTime(str(r[ci])),C.directTime(str(r[ci+1])),0),epoch=Date.parse(d+'T00:00:00Z')/60000;spans.push([epoch+span.start_min,epoch+span.end_min,d,span.minutes]);}
  }
  const epoch=Date.parse(date+'T00:00:00Z')/60000, start=epoch+j.start_min,end=epoch+j.end_min;
  if(!resetting&&(spans.some(x=>x[0]<end&&start<x[1])||spans.filter(x=>x[2]===date).reduce((n,x)=>n+x[3],0)+j.end_min-j.start_min>720))throw Error('Sobreposição ou limite de 12 HH na planilha');
  const current=await cells(name,row,last);
  const watched=resetting?Array.from({length:total+1},(_,i)=>i):[0,1,2,3,4,5,ix,ix+1,ix+2,total];if(watched.some(k=>JSON.stringify(raw(current[k])||null)!==JSON.stringify(raw(c[k])||null)))throw Error('A linha mudou durante a conferência');
  const requests=[],write=(col,values)=>requests.push({updateCells:{range:{sheetId:id,startRowIndex:row-1,endRowIndex:row,startColumnIndex:col,endColumnIndex:col+values.length},rows:[{values:values.map(v=>v===null?{}:({userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:v}}))}],fields:'userEnteredValue'}});
  if(create)write(0,[j.target.os,j.target.description,j.target.day,j.target.tag,(j.end_min-j.start_min)/60]);
  if(!already)write(ix,resetting?[null,null]:[j.start_min/1440,(j.end_min%1440)/1440]);
  const resetStatus=resetting&&j.planned&&g.techs.every((_,i)=>{const k=firstCol+i*3;return k===ix||(isBlank(c[k])&&isBlank(c[k+1]));});
  if(resetStatus&&val(c[5])==='SIM'){if(raw(c[5])?.formulaValue)throw Error('Status contém fórmula');const dv=c[5]?.dataValidation?.condition;if(dv?.type==='ONE_OF_LIST'&&!dv.values?.some(v=>str(v.userEnteredValue).toUpperCase()==='NÃO'))throw Error('Status NÃO não permitido');write(5,['NÃO']);}
  if(j.planned&&j.executed&&val(c[5])!=='SIM'){if(raw(c[5])?.formulaValue)throw Error('Status contém fórmula');const dv=c[5]?.dataValidation?.condition;if(dv?.type==='ONE_OF_LIST'&&!dv.values?.some(v=>str(v.userEnteredValue).toUpperCase()==='SIM'))throw Error('Status SIM não permitido');write(5,['SIM']);}
  if(requests.length){if(p.week_transitions){const liveMarker=(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:'Programadas Instrumentação '+j.unit,range:'A1:A1'})).result?.values?.[0]?.[0];if(markerAhead(liveMarker,j.week))throw Error('Nova semana em preparação. Nenhum horário foi alterado.');}await tools.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id,requests});}
  const verified=await cells(name,row,last);
  if((resetting?(!isBlank(verified[ix])||!isBlank(verified[ix+1])):(C.directTime(val(verified[ix]))!==a||C.directTime(val(verified[ix+1]))!==b))||!raw(verified[ix+2])?.formulaValue||!raw(verified[total])?.formulaValue||C.directRowKey({os:val(verified[0]),description:val(verified[1]),day:val(verified[2]),tag:val(verified[3])})!==C.directRowKey(j.target))throw Error('Verificação pós-escrita não confirmou horários e fórmulas');
  // A successful write is not sufficient: confirm calculated HH as well.
  const calcMinutes=c=>{const n=c?.effectiveValue?.numberValue;if(typeof n==='number'&&Number.isFinite(n))return n*1440;const m=val(c).match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);return m?Number(m[1])*60+Number(m[2])+Number(m[3]||0)/60:null;};
  const ownHH=calcMinutes(verified[ix+2]);
  if(ownHH===null||Math.abs(ownHH-(resetting?0:j.end_min-j.start_min))>0.01)throw Error('HH calculado diverge do horário registrado; conferir fórmula na planilha');
  const allHH=[];for(let k=j.planned?8:7;k<total;k+=3)allHH.push(calcMinutes(verified[k]));
  const totalHH=calcMinutes(verified[total]);
  if(totalHH===null||allHH.some(v=>v===null)||Math.abs(totalHH-allHH.reduce((n,v)=>n+v,0))>0.01)throw Error('Total de HH da OS diverge da soma dos profissionais; conferir fórmula');
  if(j.planned&&j.executed&&val(verified[5])!=='SIM')throw Error('Status não confirmado');if(resetStatus&&val(verified[5])==='SIM')throw Error('Redefinição do status não confirmada');
  await finish(j,'synced',(resetting?'Horas excluídas · ':'')+name+' · linha '+row);stats.synced++;
 }catch(e){const msg=String(e.message||e).slice(0,250);if(/Google Planilhas: (401|403|429|5\d\d)|timeout|aborted|Falha no banco|fetch failed|rate limit|temporarily unavailable/i.test(msg))throw e;await finish(j,'conflict',msg);stats.conflicts.push({unit:j.unit,os:j.target.os,reason:msg});}}
 return stats;
}