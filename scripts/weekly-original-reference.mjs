async function refreshOriginal(tools){
 const spreadsheet_id='1AfjdNWwQrrhsfbapjSa60LSSGDEhcoDausz8ViB5muA',project_id='qwfsvyqyxpraulmwkfdb';
 const m=(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id})).result;
 const specs=[['Programadas Elétrica ',1839491564,1001,5],['Registrar atividades',876251126,996,32],['Equipes de Turno',876251125,100,3],['Férias e Cobertura',876251132,105,10],['Escala 4x3',876251131,8,12]];
 for(const [name,id,rows,cols] of specs){const p=m.sheets.find(s=>s.properties.sheetId===id)?.properties;if(!p||p.title!==name||p.gridProperties.rowCount<rows||p.gridProperties.columnCount<cols)throw Error('Estrutura original alterada: '+name);}
 const read=async (name,range)=>{const r=await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name==='Programadas Elétrica '?null:name,range:name==='Programadas Elétrica '?"'Programadas Elétrica '!"+range:range});if(!Array.isArray(r.result.values))throw Error('Leitura indisponível: '+name);return r.result.values;};
 const [p,l,e,f,c]=await Promise.all([read(specs[0][0],'A1:E1001'),read(specs[1][0],'A1:AF996'),read(specs[2][0],'A1:C100'),read(specs[3][0],'A1:J105'),read(specs[4][0],'A1:L8')]);
 const str=v=>String(v??'').trim(),number=v=>{const s=str(v);if(!s)return null;const n=Number(s.replace(/\.(?=\d{3},)/g,'').replace(',','.'));return Number.isFinite(n)?n:null;};
 const date=v=>{const s=str(v);const x=/^\d{2}\/\d{2}\/\d{4}$/.test(s)?s.split('/').reverse().join('-'):s;return /^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x?x:null;};
 if(p[1]?.slice(0,5).join('|')!=='Ordem|TxtDesc.Oper.|Programação|Loc.instalação|HH'||l[0]?.[0]!=='Data do plantão'||l[0]?.[24]!=='HH validado (auto)'||e[0]?.[0]!=='Turno'||f[3]?.[0]!=='Profissional titular'||c[3]?.[0]!=='Turno')throw Error('Cabeçalho original alterado');
 const plan=p.slice(2).filter(r=>str(r[0])||str(r[1])).map(r=>Array.from({length:5},(_,i)=>str(r[i])));
 const logs=l.slice(1).filter(r=>str(r[0])&&str(r[1])).map((r,i)=>({date:date(r[0]),technician:str(r[1]),shift:str(r[3]),specialty:str(r[4]),journey:str(r[5]),occurrence:str(r[6]),os:str(r[7]),tag:str(r[8]),description:str(r[9]),start:str(r[10]),end:str(r[11]),pause:number(r[12])??0,status:str(r[14]),notes:str(r[15]),impact:str(r[16]),gross:number(r[13]),net:number(r[23]),validated:number(r[24]),deducted:number(r[25]),balance:number(r[26]),quality:str(r[27]),area:str(r[31])}));if(logs.some(x=>!x.date))throw Error('Data inválida em registro original');
 const teams=e.slice(1).filter(r=>['A','B','C','D'].includes(str(r[0]))).map(r=>({shift:str(r[0]),electrician:str(r[1]),instrumentalist:str(r[2])}));
 const vacations=f.slice(4).filter(r=>str(r[0])).map(r=>({technician:str(r[0]),shift:str(r[1]),specialty:str(r[2]),start:date(r[3]),end:date(r[4]),replacement:str(r[5]),status:str(r[6]),coverage:number(r[7]),notes:str(r[8]),quality:str(r[9])}));
 const cycles=c.slice(4).filter(r=>['A','B','C','D'].includes(str(r[0]))).map(r=>({shift:str(r[0]),base:date(r[1]),days:r.slice(2,9).map(str),quality:str(r[11])}));
 const payload={plan,logs,teams,vacations,cycles},q=JSON.stringify(payload).replace(/'/g,"''");
 const r=await tools.mcp__Supabase__execute_sql({project_id,query:"update public.vistoria_weekly_sheet_reference set original_payload='"+q+"'::jsonb,original_updated_at=now() where id=1 returning jsonb_array_length(original_payload->'plan') as planos,jsonb_array_length(original_payload->'logs') as apontamentos,original_updated_at"});
 return r;
}