
function weeklyCol(i){let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
function weeklyLayout(header,planned){const start=planned?6:5,str=v=>String(v??'').trim(),total=header.findIndex((v,i)=>i>=start&&str(v)==='Total');if(total<=start||(total-start)%3||total>start+3*40)throw Error('Estrutura das colunas HH alterada');const starts=Array.from({length:(total-start)/3},(_,i)=>start+3*i),techs=starts.map(i=>str(header[i]));const active=techs.filter(x=>x&&!x.startsWith('[INATIVO] ')),norm=x=>x.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');if(new Set(active.map(norm)).size!==active.length)throw Error('Nomes duplicados na equipe');return {start,total,starts,techs,active};}

// Read the native management block, including displayed formula results and conditional colors.
async function nativeManager(tools,spreadsheet_id,name,values,total){
 const str=v=>String(v??'').trim(), labels=['Total programado HH','Quantidade de ordens programadas','Ordens concluídas','HH Realizado','Não Programado N° Ordens','Não Programado HH','Aderência à programação','Utilização padrão','Disponível padrão','Aderência ao HH Programado'];
 const norm=s=>str(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const base=total+1,day=values[1].findIndex((v,i)=>i>=base&&norm(v)==='dias'),end=values[1].findIndex((v,i)=>i>day&&norm(v)==='dias');if(day<=base||norm(values[0]?.[base])!==norm('Utilização Padrão')||!labels.every((l,i)=>norm(values[7+i*2]?.[base])===norm(l)))return null;
 let styles=[];try{const r=await tools.mcp__Google_Drive__get_spreadsheet_cells({spreadsheet_id,ranges:["'"+name+"'!"+weeklyCol(base)+"1:"+weeklyCol(end>day?end:day)+"7"],cell_fields:'effectiveFormat(backgroundColor,backgroundColorStyle)'});styles=r.result?.sheets?.find(s=>s.properties?.title===name)?.data?.[0]?.rowData||[]}catch{}
 const color=(r,c)=>{const f=styles[r]?.values?.[c]?.effectiveFormat,b=f?.backgroundColorStyle?.rgbColor||f?.backgroundColor;if(!b||!['red','green','blue'].some(k=>typeof b[k]==='number'))return '';return '#'+['red','green','blue'].map(k=>Math.max(0,Math.min(255,Math.round(Number(b[k]||0)*255))).toString(16).padStart(2,'0')).join('');};
 const matrix=(cols,dayCol)=>({names:cols.map(i=>str(values[1]?.[base+i])),rows:values.slice(2,7).map((v,i)=>({day:str(v[base+dayCol]),cells:cols.map(c=>({value:str(v[base+c]),color:color(i+2,c)}))})).filter(r=>r.day)});
 return {source_sheet:name,source_range:weeklyCol(base)+'1:'+weeklyCol(end>day?end:day)+'29',metrics:labels.map((label,i)=>({label,value:str(values[8+i*2]?.[base])})),daily:matrix(Array.from({length:day-base},(_,i)=>i),day-base),weekend:end>day?matrix(Array.from({length:end-day-1},(_,i)=>day-base+1+i),end-base):null,justifications:values.slice(28,35).flatMap(r=>r.slice(base)).map(str).filter(Boolean).slice(0,20),captured_at:new Date().toISOString()};
}
const AREA_TAB=/^(Programadas|Corretivas) Instrumentação ([A-Z0-9][A-Z0-9 _-]{0,39})$/;
function discoverAreaTabs(sheets){const pairs=new Map();for(const {properties:p} of sheets||[]){const m=AREA_TAB.exec(p?.title||'');if(!m||p.hidden||!p.gridProperties)continue;const unit=m[2],planned=m[1]==='Programadas',pair=pairs.get(unit)||{};pair[planned?'planned':'corrective']=p;pairs.set(unit,pair);}return [...pairs].filter(([,p])=>p.planned&&p.corrective).flatMap(([unit,p])=>[true,false].map(planned=>{const t=p[planned?'planned':'corrective'];return [t.title,t.sheetId,t.gridProperties.rowCount,weeklyCol(t.gridProperties.columnCount-1),unit,planned];}));}
function areaSpecs(sheets){
 const original=Object.assign(Object.create(null),{BV:{true:[0,'Programadas Instrumentação BV'],false:[2093958954,'Corretivas Instrumentação BV']},DW:{true:[1184093932,'Programadas Instrumentação DW'],false:[839412743,'Corretivas Instrumentação DW']}});
 for(const [name,id,,,unit,planned] of discoverAreaTabs(sheets||[])){
  if(unit==='BV'||unit==='DW')continue;
  if(!Object.hasOwn(original,unit))original[unit]={};
  original[unit][String(planned)]=[id,name];
 }
 return original;
}
async function refreshInstrumentation(tools){
 const spreadsheet_id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',project_id='qwfsvyqyxpraulmwkfdb';
 const m=(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id})).result;
 const specs=[['Programadas Instrumentação BV',0,2003,'AH','BV',true],['Corretivas Instrumentação BV',2093958954,1000,'AC','BV',false],['Programadas Instrumentação DW',1184093932,2003,'AH','DW',true],['Corretivas Instrumentação DW',839412743,1000,'AC','DW',false]];
 const str=v=>String(v??'').trim(),num=v=>{const s=str(v).replace(',','.');return s&&Number.isFinite(Number(s))?Number(s):null},minutes=v=>{const a=str(v).match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);return a?Number(a[1])*60+Number(a[2])+Number(a[3]||0)/60:null;},area=t=>{const a=str(t).toUpperCase().split(/[-_]/).filter(Boolean);return /^FL\d+$/.test(a[0])?(a[1]||'Sem área'):a[0]||'Sem área'};
 const groups=[],extraSpecs=discoverAreaTabs(m.sheets).filter(s=>!['BV','DW'].includes(s[4])),extraGroups=new Map();
 for(const [name,id,rows,col,unit,planned] of [...specs,...extraSpecs]){const extra=!['BV','DW'].includes(unit);try{
  const p=m.sheets.find(s=>s.properties.sheetId===id)?.properties;
  if(!p||p.title!==name||p.gridProperties.rowCount<rows)throw Error('Estrutura da planilha alterada: '+name);
  const response=await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range:'A1:'+weeklyCol(p.gridProperties.columnCount-1)+p.gridProperties.rowCount});
  const v=response.result?.values;if(!Array.isArray(v)||v[1]?.slice(0,5).join('|')!=='Ordem|TxtDesc.Oper.|Programação|Loc.instalação|'+(planned?'HH Estimado':'HH'))throw Error('Cabeçalho alterado: '+name);
  const {starts,total,techs,active}=weeklyLayout(v[1],planned);
  const items=v.slice(2).map((r,i)=>({r,row:i+3})).filter(x=>str(x.r[0])&&str(x.r[1])).map(({r,row})=>({row,os:str(r[0]),description:str(r[1]),day:str(r[2]),tag:str(r[3]),area:area(r[3]),planned_minutes:num(r[4])===null?null:Math.round(num(r[4])*60),executed:planned?str(r[5]):'',total_minutes:minutes(r[total]),technicians:starts.map((j,k)=>({name:techs[k],start:str(r[j]),end:str(r[j+1]),minutes:minutes(r[j+2])}))}));
  const manager=planned?await nativeManager(tools,spreadsheet_id,name,v,total):null;
  const group={name,unit,planned,sheet_id:id,techs,active_techs:active,items,read_only:false,...(manager?{manager}:{})};if(extra){if(planned&&!manager)throw Error('Painel gerencial não compatível');const pair=extraGroups.get(unit)||[];pair.push(group);extraGroups.set(unit,pair);}else groups.push(group);
 }catch(e){if(!extra)throw e;extraGroups.delete(unit);}}
 for(const pair of extraGroups.values())if(pair.length===2&&pair.some(g=>g.planned)&&pair.some(g=>!g.planned))groups.push(...pair);
 const all=groups.flatMap(g=>g.items),bv=groups.find(g=>g.unit==='BV'&&g.planned);
 const unique=xs=>[...new Set(xs.filter(Boolean))];
 const ref={source_id:spreadsheet_id,source_title:m.properties.title,roster:{},areas:unique(all.map(x=>x.area)),tags:unique(all.map(x=>x.tag)),orders:unique(all.map(x=>x.os)),descriptions:unique(all.map(x=>x.description))};
 const original={source_id:spreadsheet_id,source_title:m.properties.title,groups,plan:bv.items.map(r=>[r.os,r.description,r.day,r.tag,r.planned_minutes===null?'':String(r.planned_minutes/60)]),logs:[],teams:[],vacations:[],cycles:[]};
 const q=x=>"'"+JSON.stringify(x).replace(/'/g,"''")+"'::jsonb";
 const res=await tools.mcp__Supabase__execute_sql({project_id,query:"insert into public.vistoria_weekly_sheet_reference(id,payload,updated_at,original_payload,original_updated_at) values(1,"+q(ref)+",now(),"+q(original)+",now()) on conflict(id) do update set payload=excluded.payload,updated_at=now(),original_payload=excluded.original_payload,original_updated_at=now() returning payload->>'source_title' as source,jsonb_array_length(original_payload->'plan') as bv_programadas"});
 return {result:res,summary:groups.map(g=>({tab:g.name,operations:g.items.length,hh:g.items.reduce((n,r)=>n+(r.planned_minutes||0),0)/60}))};
}
