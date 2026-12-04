import {readFileSync} from 'node:fs';
import {compileFunction} from 'node:vm';
import {randomUUID,createHash} from 'node:crypto';
import {teamDb} from './team-auth.mjs';
import {canonicalReport} from './team-merge.mjs';
import {checkCentralDrive,readPrivateReport,finalizedPdfSource,readFinalizedPdf,reserveFinalizedPdfId,writeFinalizedPdfResource,hideFinalizedPdfShortcut,finalizedPdfExistingFolders} from './team-drive.mjs';
const eq=encodeURIComponent,hash=x=>createHash('sha256').update(x).digest('hex');
let library;
function pdfLib(){if(!library){const mod={exports:{}};compileFunction(readFileSync(new URL('./pdf-lib.min.js',import.meta.url),'utf8'),['module','exports'])(mod,mod.exports);library=mod.exports;}return library;}
export async function pdfPacket(bytes){
 const lib=pdfLib(),pdf=await lib.PDFDocument.load(bytes),key=lib.PDFName.of('VistoriaEditableV1');
 if(!pdf.catalog.has(key))return null;
 const raw=lib.decodePDFRawStream(pdf.catalog.lookup(key,lib.PDFRawStream)).decode();
 if(raw.length>32*1024*1024)return null;
 const p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
 return p?.format==='vistoria-editable-v1'&&/^[A-Za-z0-9_-]{1,100}$/.test(p.id||'')&&p.document?.meta&&Array.isArray(p.document.records)?p:null;
}
export function classification(doc){
 if(!doc?.records?.length||!doc.records.every(p=>['Corrigido','Sem pendência'].includes(p.status)))return null;
 const pending=doc.pending;if(pending&&pending.editing==null&&(pending.fields?.tag||pending.fields?.problem||pending.fields?.pointWorkOrder||pending.photos?.length))return null;
 const stamp=doc.meta?.finalizedAt;if(typeof stamp!=='string'||!Number.isFinite(Date.parse(stamp)))return null;
 if(doc.meta.reopenedAt&&Date.parse(doc.meta.reopenedAt)>=Date.parse(stamp))return null;
 const area=x=>String(x??'').trim().toUpperCase(),explicit=area(doc.meta.reportArea),points=[...new Set(doc.records.map(p=>area(p.area)).filter(Boolean))];
 const unit=explicit||(points.length===1?points[0]:'');
 if(!['BV','DW'].includes(unit))return null;
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(stamp)),d=new Date(day+'T00:00:00Z');
 d.setUTCDate(d.getUTCDate()+3-(d.getUTCDay()+6)%7);const year=d.getUTCFullYear(),week='Semana '+String(Math.ceil(((d-Date.UTC(year,0,1))/86400000+1)/7)).padStart(2,'0');
 return {year:String(year),week,unit,stamp};
}
export function snapshotHash(doc){const copy=structuredClone(doc);delete copy.meta.sourcePdf;delete copy.meta.sourcePdfName;delete copy.meta.sourcePdfRecovered;delete copy.pending;return hash(canonicalReport(copy));}
export function matchesFinalizedPdf(packet,doc){const classificationNow=classification(doc),classificationPdf=classification(packet?.document);return classificationNow&&classificationPdf&&snapshotHash(doc)===snapshotHash(packet.document)?classificationNow:null;}
const resourceTable='vistoria_final_pdf_resources',mappingTable='vistoria_final_pdf_links',control='vistoria_final_pdf_control?id=eq.1';
export async function syncFinalizedPdfShortcuts({db=teamDb,root=checkCentralDrive,list=finalizedPdfSource,readPdf=readFinalizedPdf,parse=pdfPacket,readReport=readPrivateReport,reserve=reserveFinalizedPdfId,write=writeFinalizedPdfResource,hide=hideFinalizedPdfShortcut,existingFolders=finalizedPdfExistingFolders,deadline=Date.now()+38000,now=()=>new Date()}={}){
 const lease=randomUUID(),stamp=now().toISOString(),until=new Date(Date.parse(stamp)+180000).toISOString();
 const patch=(path,body,rep=false)=>db(path,{method:'PATCH',headers:{Prefer:rep?'return=representation':'return=minimal'},body:JSON.stringify(body)});
 const locked=await patch(control+'&or=(lease_until.is.null,lease_until.lt.'+eq(stamp)+')',{lease,lease_until:until},true);if(locked?.length!==1)return {state:'busy'};
 const canWork=()=>Date.now()<deadline-8000;
 const state={state:'ok',checked:0,linked:0,removed:0,skipped:0,failed:0};
 const rowFor=async id=>(await db('vistoria_report_index?report_id=eq.'+eq(id)+'&select=report_id,revision,drive_file_id,deleted_at,purged_at&limit=1'))[0];
 const same=(a,b)=>a?.revision===b?.revision&&a?.drive_file_id===b?.drive_file_id&&!b?.deleted_at&&!b?.purged_at;
 const linkPath=id=>mappingTable+'?report_id=eq.'+eq(id);
 const save=body=>db(mappingTable+'?on_conflict=report_id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(body)});
 async function reserveResource(key){const path=resourceTable+'?resource_key=eq.'+eq(key);let row=(await db(path))[0];if(!row){if(!canWork())throw Error('Prazo');const file_id=existingFolders[key]?.id||await reserve();const ack=await db(resourceTable+'?on_conflict=resource_key',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify({resource_key:key,file_id})});row=ack?.[0]||(await db(path))[0];}if(!row?.file_id||existingFolders[key]&&row.file_id!==existingFolders[key].id)throw Error('ID persistente ausente ou divergente');return row.file_id;}
 async function resource(key,parent,name){const id=await reserveResource(key);if(!canWork())throw Error('Prazo');await write({id,parent,name});return id;}
 async function deactivate(link){await hide({id:link.shortcut_id,parent:link.parent_id,target:link.target_id});await patch(linkPath(link.report_id)+'&shortcut_id=eq.'+eq(link.shortcut_id),{active:false,ready:false});state.removed++;}
 try{
  // Revalidar atalhos existentes antes de indexar outros. Nunca toca arquivos originais.
  const links=await db(mappingTable+'?active=eq.true&order=report_id.asc&limit=1000');
  const recheck=Number(locked[0].recheck_cursor||0);
  for(let n=0;n<Math.min(links.length,5)&&canWork();n++){
   const i=(recheck+n)%links.length,link=links[i];
   try{const row=await rowFor(link.report_id);if(!row||row.deleted_at||row.purged_at){await deactivate(link);}else if(row.revision!==link.revision){const doc=await readReport(row.drive_file_id);const latest=await rowFor(link.report_id);if(same(row,latest)){if(!classification(doc)||snapshotHash(doc)!==link.snapshot_hash)await deactivate(link);else await patch(linkPath(link.report_id),{revision:row.revision});}}}
   catch{state.failed++;}
   await patch(control+'&lease=eq.'+eq(lease),{recheck_cursor:i+1});
  }
  if(!canWork())return state;
  const files=await list(),central=await root();let cursor=Number(locked[0].scan_cursor||0);
  for(let n=0;n<Math.min(files.length,10)&&canWork();n++){
   const i=cursor%files.length,f=files[i];state.checked++;
   try{
    if(f.mimeType!=='application/pdf'||!(Number(f.size)>0&&Number(f.size)<=24*1024*1024)){state.skipped++;continue;}
    const packet=await parse(await readPdf(f.id));if(!packet){state.skipped++;continue;}
    const row=await rowFor(packet.id);if(!row||row.deleted_at||row.purged_at){state.skipped++;continue;}
    const old=(await db(linkPath(packet.id)))[0];
    if(old?.active&&old.ready&&old.revision===row.revision&&old.target_id===f.id)continue;
    if(old?.active&&old.ready&&old.revision===row.revision&&Date.parse(old.source_created_at)>=Date.parse(f.createdTime))continue;
    const doc=await readReport(row.drive_file_id),c=matchesFinalizedPdf(packet,doc);if(!c){state.skipped++;continue;}
    const rootId=await resource('root',central,'Vistorias finalizadas'),yearId=await resource('year:'+c.year,rootId,c.year),weekId=await resource('week:'+c.year+':'+c.week,yearId,c.week),parent=await resource('unit:'+c.year+':'+c.week+':'+c.unit,weekId,c.unit);
    if(!same(row,await rowFor(packet.id)))continue;
    const key='shortcut:'+packet.id+':'+f.id+':'+c.year+':'+c.week+':'+c.unit;
    const shortcut=await reserveResource(key);
    if(!same(row,await rowFor(packet.id))||!canWork())continue;
    // Registrar a intenção antes de criar o atalho; se o processo cair após a criação,
    // a revalidação sempre conhece seu ID e pode ocultá-lo quando necessário.
    if(old?.active&&old.shortcut_id!==shortcut)await deactivate(old);
    await save({report_id:packet.id,revision:row.revision,shortcut_id:shortcut,parent_id:parent,target_id:f.id,source_created_at:f.createdTime,snapshot_hash:snapshotHash(doc),active:true,ready:false});
    if(!same(row,await rowFor(packet.id))){await deactivate({report_id:packet.id,shortcut_id:shortcut,parent_id:parent,target_id:f.id});continue;}
    await write({id:shortcut,parent,name:f.name,target:f.id});
    if(!same(row,await rowFor(packet.id))){await deactivate({report_id:packet.id,shortcut_id:shortcut,parent_id:parent,target_id:f.id});continue;}
    await patch(linkPath(packet.id)+'&shortcut_id=eq.'+eq(shortcut),{ready:true});
    state.linked++;
   }catch{state.failed++;}
   finally{cursor=i+1;await patch(control+'&lease=eq.'+eq(lease),{scan_cursor:cursor});}
  }
  return state;
 }catch{return {...state,state:'pending'};}finally{await patch(control+'&lease=eq.'+eq(lease),{lease:null,lease_until:null}).catch(()=>{});}
}
