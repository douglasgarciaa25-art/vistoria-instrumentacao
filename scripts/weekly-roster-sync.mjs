// Restricted to the four original instrumentation tabs. Preserves historical hours.
async function syncWeeklyRoster(tools,refresh){
 const spreadsheet_id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',project_id='qwfsvyqyxpraulmwkfdb';
 const sql=async query=>{const r=await tools.mcp__Supabase__execute_sql({project_id,query}),x=JSON.parse(r.text).result,m=x.match(/(?:^|\n)<untrusted-data-[^>\n]+>\r?\n([\s\S]*?)\r?\n<\/untrusted-data-[^>\n]+>/);if(!m)throw Error('Banco indisponível');return JSON.parse(m[1])};
 const q=v=>"'"+String(v).replace(/'/g,"''")+"'",str=v=>String(v??'').trim(),norm=v=>str(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,''),col=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
 const specs={BV:{true:[0,'Programadas Instrumentação BV'],false:[2093958954,'Corretivas Instrumentação BV']},DW:{true:[1184093932,'Programadas Instrumentação DW'],false:[839412743,'Corretivas Instrumentação DW']}};
 const meta=async()=>(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id,include_conditional_format_rules:true})).result;
 const values=async(name,range,formula=false)=>(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range,value_render_option:formula?'FORMULA':'FORMATTED_VALUE'})).result.values||[];
 const jobs=await sql("select * from public.vistoria_weekly_roster_jobs where state='pending' order by created_at,id limit 8");const result={rosterSynced:0,rosterConflicts:[]};
 const finish=async(j,state,detail)=>sql("update public.vistoria_weekly_roster_jobs set state="+q(state)+",detail="+q(detail)+",finished_at=now() where id="+q(j.id)+"::uuid and state='pending' returning id");
 for(const j of jobs){
  try{
   const [id,name]=specs[j.unit]?.[String(j.planned)]||[];if(id===undefined)throw Error('Aba inválida');
   if((await sql("select count(*)::int as n from public.vistoria_weekly_direct_jobs where unit="+q(j.unit)+" and state='pending'"))[0].n)continue;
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
   await tools.mcp__Google_Drive__batch_update_spreadsheet({spreadsheet_id,requests});
   const m2=await meta(),p2=m2.sheets.find(s=>s.properties.sheetId===id).properties,h2=(await values(name,'A2:'+col(p2.gridProperties.columnCount-1)+'2'))[0]||[],l2=parse(h2);
   if(!equal(l2.names,desired))throw Error('Cabeçalho pós-escrita divergiu; revisar manualmente');
   if(j.operation!=='remove'){const f=(await values(name,col(l2.t)+'3:'+col(l2.t)+'3',true))[0]?.[0];if(!str(f).includes(col(l2.t-1)+'3'))throw Error('Total pós-escrita não inclui novo técnico');}
   await refresh(tools);await finish(j,'synced','Equipe confirmada na planilha; históricos preservados');result.rosterSynced++;
  }catch(e){const msg=String(e.message||e).slice(0,300);if(/timeout|429|temporarily|5\d\d|rate limit|fetch failed|Google Planilhas: (401|403)|Banco indisponível/i.test(msg))throw e;await finish(j,'conflict',msg);result.rosterConflicts.push({unit:j.unit,reason:msg});}
 }
 return result;
}
