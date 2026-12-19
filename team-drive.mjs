import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {teamDb} from './team-auth.mjs';
import {canonicalReport} from './team-merge.mjs';
import {standbyCredential} from './standby-drive.mjs';
export const reportContentHash=document=>createHash('sha256').update(canonicalReport(document),'utf8').digest('hex');
async function config(){const rows=await teamDb('vistoria_drive_config?id=eq.1&select=folder_id,credential');return rows[0];}
const API='https://www.googleapis.com/drive/v3/files';
let cached=null;
async function token(){
 if(cached&&cached.expires>Date.now()+60000)return cached.value;
 const {VISTORIA_GOOGLE_CLIENT_ID:client_id,VISTORIA_DRIVE_REFRESH_TOKEN:envRefresh}=process.env;
 const client_secret=process.env.vistoria_drive_client_secret||process.env.VISTORIA_DRIVE_CLIENT_SECRET;
 let refresh_token=envRefresh||await standbyCredential();
 if(!refresh_token&&client_secret){
 const c=await config();
 if(c){const [iv,tag,data]=c.credential.split('.').map(x=>Buffer.from(x,'base64url'));const d=createDecipheriv('aes-256-gcm',createHash('sha256').update(client_secret).digest(),iv);d.setAuthTag(tag);refresh_token=Buffer.concat([d.update(data),d.final()]).toString('utf8');}
 }
 if(!client_id||!client_secret||!refresh_token)throw Error('Drive central não autorizado');
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id,client_secret,refresh_token,grant_type:'refresh_token'}),signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Não foi possível renovar autorização Drive');
 const d=await r.json();if(!d.access_token)throw Error('Token Drive ausente');
 cached={value:d.access_token,expires:Date.now()+Number(d.expires_in||3600)*1000};return cached.value;
}
async function drive(url,options={}){
 const r=await fetch(url,{...options,headers:{...options.headers,Authorization:'Bearer '+await token()},signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error('Drive central: '+r.status);return r;
}
export async function checkCentralDrive(){
 const id=process.env.VISTORIA_DRIVE_FOLDER_ID||(await config())?.folder_id;
 if(!id)throw Error('Pasta central não configurada');
 const r=await drive(API+'/'+encodeURIComponent(id)+'?fields=id,mimeType,trashed,capabilities(canAddChildren)');
 const d=await r.json();
 if(d.trashed||d.mimeType!=='application/vnd.google-apps.folder'||!d.capabilities?.canAddChildren)throw Error('Pasta central inválida ou sem permissão');
 return d.id;
}
async function createJsonFile(reportId,document,folder){
 folder=folder||await checkCentralDrive();
 const boundary='vistoria_'+crypto.randomUUID();
 const metadata={name:'vistoria_'+reportId+'.json',mimeType:'application/json',parents:[folder]};
 const json=JSON.stringify(document);
 const body='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(metadata)+'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n' +json+'\r\n--'+boundary+'--\r\n';
 const r=await drive('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,md5Checksum',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
 const receipt=await r.json();
 const expected=createHash('md5').update(json,'utf8').digest('hex');
 if(!receipt.id||receipt.md5Checksum!==expected)throw Error('Integridade do arquivo no Drive não confirmada');
 return receipt.id;
}
async function readJsonFile(fileId){
 const r=await drive(API+'/'+encodeURIComponent(fileId)+'?alt=media');return r.json();
}

// Bounded concurrency: preserve reference order and wait for all in-flight operations on error.
async function drivePhotoPool(items,work){
 const results=new Array(items.length);let cursor=0,failure=null;
 const worker=async()=>{while(!failure&&cursor<items.length){const index=cursor++;try{results[index]=await work(items[index],index)}catch(e){failure=e;}}};
 await Promise.all(Array.from({length:Math.min(4,items.length)},worker));
 if(failure)throw failure;return results;
}
export async function createPrivateReport(reportId,document){
 const folder=await checkCentralDrive();
 const copy=JSON.parse(JSON.stringify(document));
 const groups=[...copy.records.map(r=>r.photos),...(copy.deletedPoints||[]).map(x=>x.point?.photos),copy.pending?.photos].filter(Array.isArray);
 const photos=groups.flat().filter(photo=>typeof photo?.src==='string'&&/^data:image\/(jpeg|png|webp);base64,/i.test(photo.src));
 const refs=await drivePhotoPool(photos,async(photo,index)=>{
  const file=await createJsonFile(reportId+'_foto',{src:photo.src},folder);
  delete photo.src;photo.teamPhotoIndex=index;return file;
 });
 return createJsonFile(reportId,{format:'vistoria-team-v2',document:copy,photos:refs,contentSha256:reportContentHash(document)},folder);
}
// The manifest hash is recorded only after every photo write passes its Drive MD5 check.
export async function readReportReceipt(fileId){
 const packet=await readJsonFile(fileId);
 if(packet.format!=='vistoria-team-v2'||!packet.document?.meta||!Array.isArray(packet.document.records)||!Array.isArray(packet.photos)||!/^[a-f0-9]{64}$/.test(packet.contentSha256||''))return null;
 return {canonical_sha256:packet.contentSha256,photo_count:packet.photos.length};
}
export async function readPrivateReport(fileId,{withPhotos=true}={}){
 const packet=await readJsonFile(fileId);
 if(packet.format!=='vistoria-team-v2')return packet;
 const doc=packet.document;
 const groups=[...doc.records.map(r=>r.photos),...(doc.deletedPoints||[]).map(x=>x.point?.photos),doc.pending?.photos].filter(Array.isArray);
 if(withPhotos)await drivePhotoPool(groups.flat().filter(photo=>Number.isInteger(photo?.teamPhotoIndex)),async photo=>{
  const id=packet.photos[photo.teamPhotoIndex];
  if(!id)throw Error('Referência de foto ausente');
  const data=await readJsonFile(id);
  if(typeof data.src!=='string')throw Error('Foto inválida');
  photo.src=data.src;delete photo.teamPhotoIndex;
 });
 if(withPhotos&&packet.contentSha256!==undefined&&reportContentHash(doc)!==packet.contentSha256)throw Error('Integridade SHA-256 da vistoria ou das fotos não confirmada');
 return doc;
}

export function validTrashFile(meta,folder,reportId,kind){
 return !!meta&&meta.mimeType==='application/json'&&meta.ownedByMe===true&&meta.capabilities?.canDelete===true&&Array.isArray(meta.parents)&&meta.parents.length===1&&meta.parents[0]===folder&&meta.name==='vistoria_'+reportId+(kind==='photo'?'_foto':'')+'.json';
}
export async function inspectExpiredFile(task){
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(task.report_id)||!['report','photo'].includes(task.kind)||!/^[A-Za-z0-9_-]{8,200}$/.test(task.file_id))throw Error('Identidade inválida');
 const folder=await checkCentralDrive();
 let meta;
 try{meta=await (await drive(API+'/'+encodeURIComponent(task.file_id)+'?fields=id,name,mimeType,ownedByMe,parents,capabilities(canDelete)')).json();}
 catch(e){if(task.verified_at&&e.message==='Drive central: 404')return {missing:true,photos:[]};throw e;}
 if(meta.id!==task.file_id||!validTrashFile(meta,folder,task.report_id,task.kind))throw Error('Arquivo fora do escopo autorizado');
 if(task.kind==='photo')return {photos:[]};
 const packet=await readJsonFile(task.file_id);
 if(packet.format!=='vistoria-team-v2'){if(!packet.meta||!Array.isArray(packet.records))throw Error('Revisão não reconhecida');return {photos:[]};}
 if(!packet.document?.meta||!Array.isArray(packet.document.records)||!Array.isArray(packet.photos)||packet.photos.some(id=>typeof id!=='string'||!/^[A-Za-z0-9_-]{8,200}$/.test(id)||id===task.file_id))throw Error('Referências de fotos inválidas');
 return {photos:[...new Set(packet.photos)]};
}
export async function removeExpiredFile(id){try{await drive(API+'/'+encodeURIComponent(id),{method:'DELETE'});}catch(e){if(e.message!=='Drive central: 404')throw e;}}

/* Restricted to the existing weekly instrumentation workbook. No token leaves the server. */
export async function weeklyGoogleRequest(suffix='',options={}){
 const root='https://sheets.googleapis.com/v4/spreadsheets/1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
 if(typeof suffix!=='string'||!(suffix===''||suffix.startsWith('?')||suffix.startsWith('/values/')||suffix===':batchUpdate'))throw Error('Operação de planilha fora do escopo');
 const method=options.method||'GET';
 if((method!=='GET'&&method!=='POST')||(method==='POST'&&suffix!==':batchUpdate'))throw Error('Método de planilha inválido');
 const response=await fetch(root+suffix,{method,headers:{Authorization:'Bearer '+await token(),'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify(options.body)}:{}),signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error('Google Planilhas: '+response.status);
 return response.json();
}

export async function weeklyGoogleCanEdit(){
 const id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
 const r=await drive(API+'/'+encodeURIComponent(id)+'?fields=id,mimeType,trashed,capabilities(canEdit)');
 const d=await r.json();return d.id===id&&!d.trashed&&d.mimeType==='application/vnd.google-apps.spreadsheet'&&d.capabilities?.canEdit===true;
}

/* Gerencial: arquivos privados, IDs reservados antes da criação e conferência do conteúdo. */
export async function reserveManagerDriveId(){
 const data=await (await drive(API+'/generateIds?count=1&space=drive&type=files')).json();
 const id=data.ids?.[0];if(!/^[A-Za-z0-9_-]{8,200}$/.test(id||''))throw Error('ID de arquivo não reservado');return id;
}
export async function writeManagerDriveResource({id,parent,name,mimeType,bytes}){
 if(!/^[A-Za-z0-9_-]{8,200}$/.test(id||'')||!/^[A-Za-z0-9_-]{8,200}$/.test(parent||'')||!['application/vnd.google-apps.folder','application/pdf','application/json'].includes(mimeType))throw Error('Recurso gerencial inválido');
 const meta={id,name,mimeType,parents:[parent],appProperties:{vistoria:'weekly-manager-v1'}};
 const fields='id,name,parents,mimeType,trashed,appProperties,md5Checksum';
 let old;try{old=await (await drive(API+'/'+encodeURIComponent(id)+'?fields='+encodeURIComponent(fields))).json();}catch(e){if(e.message!=='Drive central: 404')throw e;}
 if(old&&(old.trashed||old.id!==id||old.name!==name||old.mimeType!==mimeType||old.parents?.length!==1||old.parents[0]!==parent||old.appProperties?.vistoria!=='weekly-manager-v1'))throw Error('Recurso gerencial fora da pasta autorizada');
 if(mimeType==='application/vnd.google-apps.folder'){
  if(!old){const created=await (await drive(API+'?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(meta)})).json();if(created.id!==id)throw Error('Pasta gerencial não confirmada');}return id;
 }
 const content=Buffer.from(bytes),hash=createHash('md5').update(content).digest('hex');
 if(old?.md5Checksum===hash)return id;
 const upload='https://www.googleapis.com/upload/drive/v3/files';
 let receipt;
 if(old){receipt=await (await drive(upload+'/'+encodeURIComponent(id)+'?uploadType=media&fields=id,md5Checksum',{method:'PATCH',headers:{'Content-Type':mimeType},body:content})).json();}
 else{const boundary='gerencial_'+crypto.randomUUID();const body=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(meta)+'\r\n--'+boundary+'\r\nContent-Type: '+mimeType+'\r\n\r\n'),content,Buffer.from('\r\n--'+boundary+'--\r\n')]);receipt=await (await drive(upload+'?uploadType=multipart&fields=id,md5Checksum',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body})).json();}
 if(receipt.id!==id||receipt.md5Checksum!==hash)throw Error('Integridade do arquivo gerencial não confirmada');return id;
}

/* Organizador de atalhos: fonte fixa verificada; nunca move, reescreve ou exclui PDF original. */
const FINAL_PDF_SOURCE='16XToaSYTtpAZKPUe0n5vobt6nU0kwbCH',FINAL_PDF_PARENT='1Tw-pWS9rM2K_PBzL9z1wCC1I2U2WG_HB';
const SHORTCUT='application/vnd.google-apps.shortcut',FOLDER='application/vnd.google-apps.folder',FINAL_MARK='finalized-pdf-index-v1';
const fileIdOK=id=>/^[A-Za-z0-9_-]{8,200}$/.test(id||'');
async function finalMeta(id){if(!fileIdOK(id))throw Error('ID inválido');return (await drive(API+'/'+encodeURIComponent(id)+'?fields='+encodeURIComponent('id,name,mimeType,trashed,parents,size,createdTime,modifiedTime,shortcutDetails,appProperties'))).json();}
export async function finalizedPdfSource(){
 const source=await finalMeta(FINAL_PDF_SOURCE);
 if(source.trashed||source.mimeType!==FOLDER||source.name!=='PDFs'||source.parents?.length!==1||source.parents[0]!==FINAL_PDF_PARENT)throw Error('Pasta PDF original não confirmada');
 const out=[];let page='';
 do{const u=new URL(API);u.searchParams.set('q',"'"+FINAL_PDF_SOURCE+"' in parents and trashed = false and mimeType = 'application/pdf'");u.searchParams.set('fields','nextPageToken,files(id,name,mimeType,parents,size,createdTime,modifiedTime)');u.searchParams.set('orderBy','createdTime desc');u.searchParams.set('pageSize','100');if(page)u.searchParams.set('pageToken',page);const data=await (await drive(u.href)).json();out.push(...(data.files||[]));page=data.nextPageToken||'';if(out.length>1000)throw Error('Limite de catálogo; requer paginação adicional');}while(page);
 return out;
}
export async function readFinalizedPdf(id){
 const f=await finalMeta(id);if(f.trashed||f.mimeType!=='application/pdf'||f.parents?.length!==1||f.parents[0]!==FINAL_PDF_SOURCE||!(Number(f.size)>0&&Number(f.size)<=24*1024*1024))throw Error('PDF original fora do escopo ou tamanho');
 const response=await drive(API+'/'+encodeURIComponent(id)+'?alt=media');const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length!==Number(f.size))throw Error('PDF alterado durante leitura');return bytes;
}
export async function reserveFinalizedPdfId(){const r=await (await drive(API+'/generateIds?count=1&space=drive&type=files')).json();const id=r.ids?.[0];if(!fileIdOK(id))throw Error('ID não confirmado');return id;}
// Pastas criadas e verificadas no Drive em 04/12/2026. Não alterar seus metadados.
export const finalizedPdfExistingFolders=Object.freeze({
  "root": {
    "id": "1dIsZ0XMfBgWHeSI6WOa6HdNu1MVDI3KS",
    "parent": "1-C5IkghBYJZDNfmKjPS4Toj3LtxxrWMU",
    "name": "Vistorias finalizadas"
  },
  "year:2026": {
    "id": "1gA7BSFU0lv8PFvB6-J-QrjXWY-Tp7b0t",
    "parent": "1dIsZ0XMfBgWHeSI6WOa6HdNu1MVDI3KS",
    "name": "2026"
  },
  "week:2026:Semana 49": {
    "id": "13iqEQjOg-C1VdyNPXmKw14wrQTFlcoei",
    "parent": "1gA7BSFU0lv8PFvB6-J-QrjXWY-Tp7b0t",
    "name": "Semana 49"
  },
  "unit:2026:Semana 49:BV": {
    "id": "12m4brUz3mr0iTVT7tL1b1QKTsAE8cDcd",
    "parent": "13iqEQjOg-C1VdyNPXmKw14wrQTFlcoei",
    "name": "BV"
  },
  "unit:2026:Semana 49:DW": {
    "id": "1nbV3rB6F3VYETpnH0ymVTyRmo-FdBWZ3",
    "parent": "13iqEQjOg-C1VdyNPXmKw14wrQTFlcoei",
    "name": "DW"
  }
});
export async function writeFinalizedPdfResource({id,parent,name,target}){
 if(!fileIdOK(id)||!fileIdOK(parent)||target&&!fileIdOK(target))throw Error('Recurso de índice inválido');
 const mimeType=target?SHORTCUT:FOLDER;
 let old;try{old=await finalMeta(id);}catch(e){if(e.message!=='Drive central: 404')throw e;}
 const known=Object.values(finalizedPdfExistingFolders).find(x=>x.id===id);
 // A exceção vale apenas para os cinco IDs de pastas previamente verificados.
 // Atalhos sempre exigem marcação do organizador; pastas existentes nunca são escritas.
 if(known){if(target||known.parent!==parent||known.name!==name||!old||old.trashed||old.mimeType!==FOLDER||old.id!==id||old.name!==name||old.parents?.length!==1||old.parents[0]!==parent)throw Error('Pasta pré-criada fora do escopo');return id;}
 const valid=f=>f.id===id&&f.mimeType===mimeType&&f.appProperties?.vistoria===FINAL_MARK&&f.parents?.length===1&&f.parents[0]===parent&&f.name===name&&(!target||f.shortcutDetails?.targetId===target);
 if(old){if(!valid(old))throw Error('Recurso fora do escopo do índice');if(old.trashed){if(!target)throw Error('Pasta do índice removida');await drive(API+'/'+encodeURIComponent(id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:false})});}return id;}
 if(target){const f=await finalMeta(target);if(f.trashed||f.mimeType!=='application/pdf'||f.parents?.length!==1||f.parents[0]!==FINAL_PDF_SOURCE)throw Error('PDF original não confirmado');}
 const data={id,name,mimeType,parents:[parent],appProperties:{vistoria:FINAL_MARK},...(target?{shortcutDetails:{targetId:target}}:{})};
 const saved=await (await drive(API+'?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})).json();if(saved.id!==id)throw Error('Recurso não confirmado');const verified=await finalMeta(id);if(!valid(verified)||verified.trashed)throw Error('Índice não confirmado');return id;
}
export async function hideFinalizedPdfShortcut({id,parent,target}){
 let f;try{f=await finalMeta(id);}catch(e){if(e.message==='Drive central: 404')return;throw e;}
 if(f.mimeType!==SHORTCUT||f.appProperties?.vistoria!==FINAL_MARK||f.parents?.length!==1||f.parents[0]!==parent||f.shortcutDetails?.targetId!==target)throw Error('Somente atalho criado pelo organizador pode ser retirado');
 if(!f.trashed)await drive(API+'/'+encodeURIComponent(id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true})});
}

/* Biblioteca técnica: acesso restrito pela API da equipe; nunca altera relatórios. */
const LIBRARY_SOURCE='1tj_4hO1m5pYUq88XyDxc2DufKf_e_X1n';
const LIBRARY_MARK='technical-library-v1';
const LIBRARY_FIELDS='id,name,mimeType,parents,trashed,size,modifiedTime,appProperties';
const libraryTypes=new Set(['application/pdf','text/plain','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
async function libraryListQuery(q){const files=[];let page='';do{const u=new URL(API);u.searchParams.set('q',q+' and trashed = false');u.searchParams.set('fields','nextPageToken,files('+LIBRARY_FIELDS+')');u.searchParams.set('pageSize','100');if(page)u.searchParams.set('pageToken',page);const d=await(await drive(u.href)).json();files.push(...(d.files||[]));page=d.nextPageToken||'';if(files.length>2000)throw Error('Biblioteca excede limite de consulta');}while(page);return files;}
function librarySeed(){try{return JSON.parse(process.env.VISTORIA_LIBRARY_SEED||'[]').filter(x=>fileIdOK(x.id)&&typeof x.name==='string'&&libraryTypes.has(x.mimeType));}catch{return [];}}
async function libraryMeta(id){if(!fileIdOK(id))throw Error('Documento inválido');return(await drive(API+'/'+encodeURIComponent(id)+'?fields='+encodeURIComponent(LIBRARY_FIELDS))).json();}
async function libraryFolders(root){return libraryListQuery("'"+root+"' in parents and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='vistoria' and value='"+LIBRARY_MARK+"' }");}
async function libraryFolder(root){const found=await libraryFolders(root);if(found.length)return found.sort((a,b)=>a.id.localeCompare(b.id))[0].id;const data=await(await drive(API+'?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Biblioteca Técnica',mimeType:'application/vnd.google-apps.folder',parents:[root],appProperties:{vistoria:LIBRARY_MARK}})})).json();if(!fileIdOK(data.id))throw Error('Pasta biblioteca não confirmada');return data.id;}
export async function listTechnicalLibrary(){const index=new Map(librarySeed().map(f=>[f.id,{...f,source:'drive-link'}]));let sourceVerified=false,teamVerified=false;try{const files=await libraryListQuery("'"+LIBRARY_SOURCE+"' in parents");sourceVerified=librarySeed().every(seed=>files.some(f=>f.id===seed.id));for(const f of files)if(libraryTypes.has(f.mimeType))index.set(f.id,{...f,source:'shared'});}catch{}const missing=[...index.values()].filter(f=>f.source!=='shared');for(let i=0;i<missing.length;i+=5){await Promise.all(missing.slice(i,i+5).map(async seed=>{try{const f=await libraryMeta(seed.id);if(!f.trashed&&f.parents?.includes(LIBRARY_SOURCE)&&libraryTypes.has(f.mimeType))index.set(f.id,{...f,source:'shared'});}catch{}}));}sourceVerified=librarySeed().every(seed=>index.get(seed.id)?.source==='shared');try{const root=await checkCentralDrive();const folders=await libraryFolders(root);for(const folder of folders){const files=await libraryListQuery("'"+folder.id+"' in parents");for(const f of files)if(libraryTypes.has(f.mimeType)&&f.appProperties?.vistoria===LIBRARY_MARK)index.set(f.id,{...f,source:'shared'});}teamVerified=true;}catch{}const sharedNames=new Set([...index.values()].filter(f=>f.source==='shared').map(f=>f.name.normalize('NFC').trim().toLowerCase()+'|'+f.mimeType));return {sourceVerified,teamVerified,files:[...index.values()].filter(f=>f.source==='shared'||!sharedNames.has(f.name.normalize('NFC').trim().toLowerCase()+'|'+f.mimeType)).map(f=>({id:f.id,name:f.name,mimeType:f.mimeType,size:Number(f.size)||null,modifiedTime:f.modifiedTime||null,source:f.source,category:f.appProperties?.category||'',manufacturer:f.appProperties?.manufacturer||''}))};}
export async function readTechnicalLibrary(id,range=null){const m=await libraryMeta(id);if(m.trashed||!libraryTypes.has(m.mimeType))throw Error('Documento indisponível');let allowed=m.parents?.includes(LIBRARY_SOURCE);if(!allowed&&m.appProperties?.vistoria===LIBRARY_MARK){const root=await checkCentralDrive();const folders=await libraryFolders(root);allowed=folders.some(f=>m.parents?.includes(f.id));}if(!allowed)throw Error('Documento fora da biblioteca');const size=Number(m.size);if(!range)return {meta:m,response:await drive(API+'/'+encodeURIComponent(id)+'?alt=media')};const {offset,limit}=range;if(!Number.isSafeInteger(size)||size<1||offset>=size)throw Error('Intervalo inválido');const end=Math.min(size-1,offset+limit-1);const response=await drive(API+'/'+encodeURIComponent(id)+'?alt=media',{headers:{Range:'bytes='+offset+'-'+end}});if(response.status!==206||response.headers.get('content-range')!=='bytes '+offset+'-'+end+'/'+size){await response.body?.cancel().catch(()=>{});throw Error('Intervalo não confirmado pelo Drive');}return {meta:m,response,range:{offset,end,size}};}
export async function uploadTechnicalLibrary({name,category,manufacturer,bytes}){const root=await checkCentralDrive();const parent=await libraryFolder(root);const hash=createHash('md5').update(bytes).digest('hex');const files=await libraryListQuery("'"+parent+"' in parents and appProperties has { key='hash' and value='"+hash+"' }");if(files.length)return {id:files[0].id,duplicate:true};const boundary='biblioteca_'+crypto.randomUUID();const meta={name,mimeType:'application/pdf',parents:[parent],appProperties:{vistoria:LIBRARY_MARK,category,manufacturer,hash}};const body=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(meta)+'\r\n--'+boundary+'\r\nContent-Type: application/pdf\r\n\r\n'),bytes,Buffer.from('\r\n--'+boundary+'--\r\n')]);const receipt=await(await drive('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,md5Checksum',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body})).json();if(!fileIdOK(receipt.id)||receipt.md5Checksum!==hash)throw Error('Envio não confirmado');return {id:receipt.id,duplicate:false};}

/* Resumable uploads: each approved user can add documents to the app-created private library. */
const LIB_CHUNK=2*1024*1024,LIB_MAX=50*1024*1024;
function librarySessionKey(){const secret=process.env.vistoria_drive_client_secret||process.env.VISTORIA_DRIVE_CLIENT_SECRET;if(!secret)throw Error('Conexão central não configurada');return createHash('sha256').update('library-resumable-v1:'+secret).digest();}
function encodeLibrarySession(v){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',librarySessionKey(),iv),bytes=Buffer.concat([cipher.update(JSON.stringify(v),'utf8'),cipher.final()]);return [iv,cipher.getAuthTag(),bytes].map(b=>b.toString('base64url')).join('.');}
function decodeLibrarySession(raw,subject){if(typeof raw!=='string'||raw.length>4096)throw Error('Sessão inválida');const [iv,tag,bytes]=raw.split('.').map(x=>Buffer.from(x,'base64url'));const decipher=createDecipheriv('aes-256-gcm',librarySessionKey(),iv);decipher.setAuthTag(tag);const v=JSON.parse(Buffer.concat([decipher.update(bytes),decipher.final()]).toString('utf8'));if(v.subject!==subject||v.expires<Date.now()||!fileIdOK(v.id)||!Number.isSafeInteger(v.size)||v.size<1||v.size>LIB_MAX||!libraryTypes.has(v.mimeType))throw Error('Sessão expirada ou conta alterada');const u=new URL(v.url);if(u.protocol!=='https:'||u.hostname!=='www.googleapis.com'||u.pathname!=='/upload/drive/v3/files'||!u.searchParams.has('upload_id'))throw Error('Sessão inválida');return v;}
export async function beginLibraryUpload({subject,name,mimeType,size,category,manufacturer,hash}){
 if(!Number.isSafeInteger(size)||size<1||size>LIB_MAX||!libraryTypes.has(mimeType)||! /^[a-f0-9]{64}$/.test(hash))throw Error('Arquivo inválido');
 const root=await checkCentralDrive(),parent=await libraryFolder(root);
 const matches=await libraryListQuery("'"+parent+"' in parents and appProperties has { key='sha256' and value='"+hash+"' }");
 if(matches.some(f=>Number(f.size)===size&&f.mimeType===mimeType)){const m=matches.find(f=>Number(f.size)===size&&f.mimeType===mimeType);return {id:m.id,duplicate:true,done:true};}
 const id=await reserveManagerDriveId();
 const meta={id,name,mimeType,parents:[parent],appProperties:{vistoria:LIBRARY_MARK,category,manufacturer,sha256:hash}};
 const response=await drive('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size,mimeType,sha256Checksum',{method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':mimeType,'X-Upload-Content-Length':String(size)},body:JSON.stringify(meta)});
 const url=response.headers.get('location');if(!url)throw Error('Sessão de envio não confirmada');
 const v={url,id,parent,subject,size,mimeType,hash,expires:Date.now()+2*60*60*1000};const session=encodeLibrarySession(v);decodeLibrarySession(session,subject);return {session,offset:0,chunkSize:LIB_CHUNK};
}
export async function sendLibraryChunk({subject,session,offset,bytes}){
 const v=decodeLibrarySession(session,subject);
 if(!Number.isSafeInteger(offset)||offset<0||offset>=v.size||offset%LIB_CHUNK!==0||bytes.length!==Math.min(LIB_CHUNK,v.size-offset))throw Error('Parte inválida');
 if(offset===0&&v.mimeType==='application/pdf'&&bytes.subarray(0,5).toString()!=='%PDF-')throw Error('PDF inválido');
 if(offset===0&&v.mimeType==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'&&bytes.subarray(0,2).toString()!=='PK')throw Error('Planilha inválida');
 const headers={'Authorization':'Bearer '+await token(),'Content-Type':v.mimeType,'Content-Length':String(bytes.length),'Content-Range':'bytes '+offset+'-'+(offset+bytes.length-1)+'/'+v.size};
 const response=await fetch(v.url,{method:'PUT',headers,body:bytes,redirect:'manual',signal:AbortSignal.timeout(30000)});
 if(response.status===308){const range=response.headers.get('range')||'',end=range.match(/^bytes=0-(\d+)$/i),next=end?Number(end[1])+1:0;if(next<0||next>=v.size||next%LIB_CHUNK!==0)throw Error('Progresso não confirmado');return {offset:next,done:false};}
 if(response.ok||response.status===404){let m;try{m=await libraryMeta(v.id);}catch{throw Error('Envio não confirmado. Selecione o arquivo e tente novamente.');}if(m.id!==v.id||m.trashed||!m.parents?.includes(v.parent)||Number(m.size)!==v.size||m.mimeType!==v.mimeType||m.appProperties?.sha256!==v.hash)throw Error('Arquivo não confirmado');const verification=await(await drive(API+'/'+encodeURIComponent(v.id)+'?fields=sha256Checksum')).json();if(verification.sha256Checksum!==v.hash)throw Error('Integridade do arquivo não confirmada');return {id:v.id,offset:v.size,done:true};}
 throw Error('Falha no envio. Tente novamente.');
}
