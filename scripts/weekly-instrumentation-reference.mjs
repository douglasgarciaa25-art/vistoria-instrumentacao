async function refreshInstrumentation(tools){
 const spreadsheet_id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',project_id='qwfsvyqyxpraulmwkfdb';
 const m=(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id})).result;
 const specs=[['Programadas Instrumentação BV',0,2003,'AH','BV',true],['Corretivas Instrumentação BV',2093958954,1000,'AC','BV',false],['Programadas Instrumentação DW',1184093932,2003,'AH','DW',true],['Corretivas Instrumentação DW',839412743,1000,'AC','DW',false]];
 const str=v=>String(v??'').trim(),num=v=>{const s=str(v).replace(',','.');return s&&Number.isFinite(Number(s))?Number(s):null},minutes=v=>{const a=str(v).match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);return a?Number(a[1])*60+Number(a[2])+Number(a[3]||0)/60:null;},area=t=>{const a=str(t).toUpperCase().split(/[-_]/).filter(Boolean);return /^FL\d+$/.test(a[0])?(a[1]||'Sem área'):a[0]||'Sem área'};
 const groups=[];
 for(const [name,id,rows,col,unit,planned] of specs){
  const p=m.sheets.find(s=>s.properties.sheetId===id)?.properties;
  if(!p||p.title!==name||p.gridProperties.rowCount<rows)throw Error('Estrutura da planilha alterada: '+name);
  const response=await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range:'A1:'+col+rows});
  const v=response.result?.values;if(!Array.isArray(v)||v[1]?.slice(0,5).join('|')!=='Ordem|TxtDesc.Oper.|Programação|Loc.instalação|'+(planned?'HH Estimado':'HH'))throw Error('Cabeçalho alterado: '+name);
  const starts=planned?[6,9,12,15,18]:[5,8,11,14],total=planned?21:17,techs=starts.map(i=>str(v[1][i]));
  if(techs.some(x=>!x)||str(v[1][total])!=='Total')throw Error('Colunas HH alteradas: '+name);
  const items=v.slice(2).map((r,i)=>({r,row:i+3})).filter(x=>str(x.r[0])&&str(x.r[1])).map(({r,row})=>({row,os:str(r[0]),description:str(r[1]),day:str(r[2]),tag:str(r[3]),area:area(r[3]),planned_minutes:num(r[4])===null?null:Math.round(num(r[4])*60),executed:planned?str(r[5]):'',total_minutes:minutes(r[total]),technicians:starts.map((j,k)=>({name:techs[k],start:str(r[j]),end:str(r[j+1]),minutes:minutes(r[j+2])}))}));
  groups.push({name,unit,planned,techs,items});
 }
 const all=groups.flatMap(g=>g.items),bv=groups.find(g=>g.unit==='BV'&&g.planned);
 const unique=xs=>[...new Set(xs.filter(Boolean))];
 const ref={source_id:spreadsheet_id,source_title:m.properties.title,roster:{},areas:unique(all.map(x=>x.area)),tags:unique(all.map(x=>x.tag)),orders:unique(all.map(x=>x.os)),descriptions:unique(all.map(x=>x.description))};
 const original={source_id:spreadsheet_id,source_title:m.properties.title,groups,plan:bv.items.map(r=>[r.os,r.description,r.day,r.tag,r.planned_minutes===null?'':String(r.planned_minutes/60)]),logs:[],teams:[],vacations:[],cycles:[]};
 const q=x=>"'"+JSON.stringify(x).replace(/'/g,"''")+"'::jsonb";
 const res=await tools.mcp__Supabase__execute_sql({project_id,query:"insert into public.vistoria_weekly_sheet_reference(id,payload,updated_at,original_payload,original_updated_at) values(1,"+q(ref)+",now(),"+q(original)+",now()) on conflict(id) do update set payload=excluded.payload,updated_at=now(),original_payload=excluded.original_payload,original_updated_at=now() returning payload->>'source_title' as source,jsonb_array_length(original_payload->'plan') as bv_programadas"});
 return {result:res,summary:groups.map(g=>({tab:g.name,operations:g.items.length,hh:g.items.reduce((n,r)=>n+(r.planned_minutes||0),0)/60}))};
}