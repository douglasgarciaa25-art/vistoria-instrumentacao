import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {compileFunction} from 'node:vm';
import {teamDb} from './team-auth.mjs';
import {checkCentralDrive,reserveManagerDriveId,writeManagerDriveResource} from './team-drive.mjs';
import './weekly-v2-core.js';
const C=globalThis.VistoriaWeeklyCore;
const scopeWeek=(rows,week)=>rows.map(a=>({...a,groups:a.groups.map(g=>g.manager?{...g,manager:{...g.manager,justifications:(g.manager.justifications||[]).filter(j=>C.groupManagerJustifications([j],week).length>0)}}:g)}));
const hash=v=>createHash('sha256').update(v).digest('hex');
const eq=encodeURIComponent,FOLDER='application/vnd.google-apps.folder';
let library;
function pdfLib(){if(!library){const mod={exports:{}};compileFunction(readFileSync(new URL('./pdf-lib.min.js',import.meta.url),'utf8'),['module','exports'])(mod,mod.exports);library=mod.exports;}return library;}
export function weekName(week){const d=new Date(week+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(week)||!Number.isFinite(+d)||d.getUTCDay()!==1)throw Error('Semana inválida');d.setUTCDate(d.getUTCDate()+3);const year=d.getUTCFullYear(),n=Math.ceil(((d-Date.UTC(year,0,1))/86400000+1)/7);return {year:String(year),week:'Semana '+String(n).padStart(2,'0')};}
const hh=n=>n==null?'—':String(Math.floor(Number(n)/60)).padStart(2,'0')+':'+String(Math.floor(Number(n)%60)).padStart(2,'0');
export async function createArchivePdf(archives,week){
 const {PDFDocument,StandardFonts,rgb}=pdfLib(),doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 const W=842,H=595,M=36,CW=W-2*M,ink=rgb(.12,.16,.23),accent=rgb(.22,.09,.39),muted=rgb(.35,.37,.42),blue=rgb(.06,.32,.65),white=rgb(1,1,1);
 const title=weekName(week),end=new Date(week+'T00:00:00Z');end.setUTCDate(end.getUTCDate()+6);const format=d=>d.split('-').reverse().join('/');
 let page,y,area='';
 const safe=v=>Array.from(String(v??'')).map(ch=>{if(ch==='\n')return ch;try{font.encodeText(ch);return ch}catch{return '?'}}).join('');
 const addPage=()=>{page=doc.addPage([W,H]);page.drawRectangle({x:0,y:H-64,width:W,height:64,color:accent});page.drawText('VISTORIA TÉCNICA | HISTÓRICO GERENCIAL '+area,{x:M,y:H-29,size:17,font:bold,color:white});page.drawText(title.week+'/'+title.year+' · '+format(week)+' a '+format(end.toISOString().slice(0,10)),{x:M,y:H-47,size:11,font,color:white});y=H-85;};
 const ensure=n=>{if(!page||y-n<42)addPage();};
 const para=(value,size=10,f=font,color=ink,indent=0)=>{const max=CW-indent,draw=line=>{ensure(size+5);page.drawText(line,{x:M+indent,y,size,font:f,color});y-=size+5;};for(const raw of safe(value).split('\n')){let line='';for(let word of raw.split(/\s+/)){if(line&&f.widthOfTextAtSize(line+' '+word,size)>max){draw(line);line='';}while(word&&f.widthOfTextAtSize(word,size)>max){let n=1;while(n<word.length&&f.widthOfTextAtSize(word.slice(0,n+1),size)<=max)n++;draw(word.slice(0,n));word=word.slice(n);}line+=(line?' ':'')+word;}draw(line);}y-=3;};
 for(const a of archives){area=a.unit;addPage();para('Cópia confirmada em '+new Date(a.captured_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}),11,bold);const m=a.groups.find(g=>g.planned)?.manager;para('Indicadores originais da planilha',14,bold,accent);for(const metric of m?.metrics||[])para(metric.label+': '+(metric.value||'—'),11,bold);for(const [name,part] of [['Utilização padrão',m?.daily],['Fim de semana',m?.weekend]]){if(!part?.rows?.length)continue;para(name,13,bold,accent);for(const row of part.rows)para(row.day+' | '+part.names.map((n,i)=>n+': '+(row.cells?.[i]?.value||'—')).join(' · '));}para('Justificativas',13,bold,accent);const justifications=(m?.justifications||[]).filter(j=>C.groupManagerJustifications([j],week).length>0);for(const j of justifications.length?justifications:['Nenhuma justificativa registrada nesta semana.'])para(j);
 for(const group of a.groups){para(group.planned?'OS programadas':'OS corretivas',14,bold,accent);for(const item of group.items||[]){ensure(65);const moved=item.remanejamento?.week===week;const state=group.planned?String(item.executed||'Não informado'):Number(item.total_minutes)>0?'Com horas lançadas':'Sem horas lançadas';para('OS '+item.os+' | '+item.tag+' | '+item.day+' | '+state,11,bold,moved?blue:ink);para(item.description);if(moved)para('Remanejada · dia original: '+item.remanejamento.original,10,bold,blue);para('HH previsto: '+hh(item.planned_minutes)+' | HH realizado: '+hh(item.total_minutes));for(const t of (item.technicians||[]).filter(t=>t.name&&(t.start||t.end||Number(t.minutes)>0)))para(t.name+' | '+(t.start||'—')+' – '+(t.end||'—')+' | '+hh(t.minutes),10,font,muted,12);y-=7;}}
 }
 const pages=doc.getPages();pages.forEach((p,i)=>p.drawText('Página '+(i+1)+' / '+pages.length,{x:W-M-95,y:20,size:9,font,color:muted}));return Buffer.from(await doc.save());
}
export function archiveAssets(rows){const out=[{key:'json',name:'Programação completa.json',mimeType:'application/json',rows}];for(const unit of [...new Set(rows.map(r=>r.unit))]){const subset=rows.filter(r=>r.unit===unit);if(subset.length)out.push({key:unit,name:'Gerencial '+unit+'.pdf',mimeType:'application/pdf',rows:subset});}if(rows.some(r=>r.unit==='BV')&&rows.some(r=>r.unit==='DW'))out.push({key:'ALL',name:'Gerencial Consolidado.pdf',mimeType:'application/pdf',rows});return out;}
export async function syncManagerDrive({db=teamDb,root=checkCentralDrive,reserve=reserveManagerDriveId,write=writeManagerDriveResource,makePdf=createArchivePdf,deadline=Date.now()+35000,now=()=>new Date()}={}){
 const lease=randomUUID(),stamp=now().toISOString(),until=new Date(Date.parse(stamp)+180000).toISOString(),lock='vistoria_weekly_manager_drive_lock?id=eq.1';
 const patch=(path,body,representation=false)=>db(path,{method:'PATCH',headers:{Prefer:representation?'return=representation':'return=minimal'},body:JSON.stringify(body)});
 const locked=await patch(lock+'&or=(lease_until.is.null,lease_until.lt.'+eq(stamp)+')',{lease,lease_until:until},true);if(locked?.length!==1)return {state:'busy'};
 const table='vistoria_weekly_manager_drive_files';
 async function resource(key){const path=table+'?resource_key=eq.'+eq(key);let row=(await db(path))[0];if(!row){const file_id=await reserve();const saved=await db(table+'?on_conflict=resource_key',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify({resource_key:key,file_id})});row=saved?.[0]||(await db(path))[0];}if(!row?.file_id)throw Error('ID persistente indisponível');return row;}
 async function put(key,parent,name,mimeType,digest,getBytes){const row=await resource(key);if(row.content_hash===digest)return row.file_id;if(Date.now()>deadline)throw Error('Prazo da rotina');const bytes=getBytes?await getBytes():undefined;if(Date.now()>deadline)throw Error('Prazo da rotina');await write({id:row.file_id,parent,name,mimeType,bytes});await patch(table+'?resource_key=eq.'+eq(key)+'&file_id=eq.'+eq(row.file_id),{content_hash:digest});return row.file_id;}
 try{const job=(await db('vistoria_weekly_manager_drive_queue?pending=eq.true&order=week.asc&limit=1'))[0];if(!job)return {state:'idle'};const week=job.week,n=weekName(week),rows=await db('vistoria_weekly_manager_archive?week=eq.'+eq(week)+'&order=unit.asc');if(!rows?.length)throw Error('Arquivo semanal ausente');const central=await root();const base=await put('root',central,'Histórico Gerencial',FOLDER,hash(central));const year=await put('year:'+n.year,base,n.year,FOLDER,hash(base));const folder=await put('week:'+week,year,n.week,FOLDER,hash(year));
 for(const a of archiveAssets(scopeWeek(rows,week))){const json=JSON.stringify({week,archives:a.rows}),digest=hash('v2:'+json);await put(week+':'+a.key,folder,a.name,a.mimeType,digest,()=>a.key==='json'?Buffer.from(json):makePdf(a.rows,week));}
 await patch('vistoria_weekly_manager_drive_queue?week=eq.'+eq(week)+'&changed_at=eq.'+eq(job.changed_at),{pending:false});return {state:'synced',week};
 }catch{return {state:'pending'};}finally{await patch(lock+'&lease=eq.'+eq(lease),{lease:null,lease_until:null}).catch(()=>{});}
}
