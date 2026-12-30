import {approvedMember,teamDb} from './team-auth.mjs';
import {listTechnicalLibrary,readTechnicalLibrary,uploadTechnicalLibrary,beginLibraryUpload,sendLibraryChunk} from './team-drive.mjs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
async function importedLibrary(){const rows=await teamDb('vistoria_library_import?verified=eq.true&select=id,name,mime_type,size_bytes,sha256');return rows.map(m=>({id:m.id,name:m.name,mimeType:m.mime_type,size:m.size_bytes,sha256:m.sha256,source:'shared',category:'',manufacturer:''}));}
async function importedFile(id,res,range=null){
 if(!/^[A-Za-z0-9_-]{10,200}$/.test(id))return false;
 const rows=await teamDb('vistoria_library_import?verified=eq.true&id=eq.'+encodeURIComponent(id)+'&select=id,name,mime_type,size_bytes,sha256');
 const m=rows?.[0];if(!m)return false;
 const count=Math.ceil(m.size_bytes/786432);
 if(range){const size=Number(m.size_bytes),{offset,limit}=range;if(!Number.isSafeInteger(size)||offset>=size)throw Error('Intervalo inválido');const end=Math.min(size-1,offset+limit-1);const pieces=[];for(let i=Math.floor(offset/786432);i<=Math.floor(end/786432);i++){const row=(await teamDb('vistoria_library_import_part?id=eq.'+encodeURIComponent(id)+'&part=eq.'+i+'&select=data'))?.[0];if(typeof row?.data!=='string'||!row.data.startsWith(String.fromCharCode(92)+'x')||!/^[0-9a-f]+$/i.test(row.data.slice(2)))throw Error('Parte indisponível');const bytes=Buffer.from(row.data.slice(2),'hex');if(bytes.length!==Math.min(786432,size-i*786432))throw Error('Parte incompleta');pieces.push(bytes.subarray(Math.max(0,offset-i*786432),Math.min(bytes.length,end-i*786432+1)));}const data=Buffer.concat(pieces);if(data.length!==end-offset+1)throw Error('Parte incompleta');res.setHeader('Content-Type',m.mime_type);res.setHeader('Content-Range','bytes '+offset+'-'+end+'/'+size);res.setHeader('Content-Length',String(data.length));res.status(206).end(data);return true;}
 const parts=async function*(){let total=0;for(let i=0;i<count;i++){const row=(await teamDb('vistoria_library_import_part?id=eq.'+encodeURIComponent(id)+'&part=eq.'+i+'&select=data'))?.[0];if(!row||typeof row.data!=='string'||!row.data.startsWith(String.fromCharCode(92)+'x')||!/^[0-9a-f]+$/i.test(row.data.slice(2)))throw Error('Parte indisponível');const bytes=Buffer.from(row.data.slice(2),'hex');if(bytes.length!==Math.min(786432,m.size_bytes-total))throw Error('Parte incompleta');total+=bytes.length;yield bytes;}if(total!==m.size_bytes)throw Error('Arquivo incompleto');};
 res.setHeader('Content-Type',m.mime_type);res.setHeader('Content-Length',String(m.size_bytes));res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(m.name));await pipeline(Readable.from(parts()),res);return true;
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
 try{
  const member=await approvedMember(req);if(!member)return res.status(403).json({error:'Biblioteca disponível para integrantes aprovados. Conecte sua conta Google na aba Nuvem.'});
  if(req.method==='GET'){
   const canAuthorize=member.role==='admin'&&(await teamDb('vistoria_drive_config?id=eq.1&select=owner_subject'))?.[0]?.owner_subject===member.google_subject;
   if(req.query?.authorize==='1'){if(!canAuthorize)return res.status(403).json({error:'Somente o proprietário da conexão central pode autorizar manuais.'});const developerKey=process.env.VISTORIA_GOOGLE_PICKER_KEY||'',appId=process.env.VISTORIA_GOOGLE_PROJECT_NUMBER||'';if(!developerKey||!/^\d+$/.test(appId))return res.status(503).json({error:'Google Picker ainda não configurado.'});return res.status(200).json({developerKey,appId,folderId:'1tj_4hO1m5pYUq88XyDxc2DufKf_e_X1n'});}

   if(req.query?.id){try{const id=String(req.query.id);let range=null;if(req.query.offset!==undefined||req.query.limit!==undefined){const offset=Number(req.query.offset),limit=Number(req.query.limit);if(!/^\d+$/.test(String(req.query.offset))||!/^\d+$/.test(String(req.query.limit))||!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>1048576)return res.status(400).json({error:'Intervalo inválido.'});range={offset,limit};}
   if(await importedFile(id,res,range))return;const {meta,response,range:actual}=await readTechnicalLibrary(id,range);res.setHeader('Content-Type',meta.mimeType);res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(meta.name));if(actual){const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length!==actual.end-actual.offset+1)throw Error('Parte incompleta do Drive');res.setHeader('Content-Range','bytes '+actual.offset+'-'+actual.end+'/'+actual.size);res.setHeader('Content-Length',String(bytes.length));return res.status(206).end(bytes);}await pipeline(Readable.fromWeb(response.body),res);return;}catch(e){console.warn('library-download-failed',String(e?.message||'Falha').slice(0,120));if(res.headersSent){res.end();return;}return res.status(503).json({error:'Não foi possível baixar o documento. Tente novamente.'});}}
   const library=await listTechnicalLibrary();const imported=await importedLibrary();
   const byId=new Map(library.files.map(f=>[f.id,f]));
   const identity=f=>String(f.name).normalize('NFC').trim().toLowerCase()+'|'+f.mimeType;
   const sameBytes=(a,b)=>identity(a)===identity(b)&&Number(a.size)>0&&Number(a.size)===Number(b.size);
   for(const f of imported){
    const same=[...byId.values()].find(x=>x.source==='shared'&&x.storage!=='import'&&sameBytes(x,f));
    if(same){if(same.id!==f.id)byId.delete(f.id);}
    else byId.set(f.id,{...f,storage:'import'});
   }
   const entries=[...byId.values()];
   const shared=entries.filter(f=>f.source==='shared');
   const files=entries.filter(f=>f.source==='shared'||!shared.some(s=>s.id===f.id||sameBytes(s,f)));
   let brandAliases=[],canRenameBrand=false;try{brandAliases=await teamDb('vistoria_library_brand_alias?select=brand_key,display_name&order=brand_key&limit=2000');canRenameBrand=member.role==='admin';}catch(e){console.warn('library-brand-alias-unavailable');}
   return res.status(200).json({...library,files,canAuthorize,brandAliases,canRenameBrand,confirmedCount:files.filter(f=>f.source==='shared').length,pendingCount:files.filter(f=>f.source!=='shared').length});
  }
  if(req.method==='POST'){
   const body=req.body||{};
   if(body.action==='rename-brand'){
    if(member.role!=='admin')return res.status(403).json({error:'Somente administradores podem editar nomes de fabricantes.'});
    const valid=v=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=60&&!/[\u0000-\u001f\u007f]/.test(v);
    if(!valid(body.brandKey)||!valid(body.displayName)||['todos','documentos'].includes(body.displayName.trim().toLowerCase()))return res.status(400).json({error:'Informe um nome válido de até 60 caracteres.'});
    const brand_key=body.brandKey,display_name=body.displayName.trim();
    const rows=await teamDb('vistoria_library_brand_alias?on_conflict=brand_key',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=representation'},body:JSON.stringify({brand_key,display_name,updated_at:new Date().toISOString()})});
    if(rows?.[0]?.brand_key!==brand_key||rows[0].display_name!==display_name)throw Error('Renomeação não confirmada');
    return res.status(200).json({brand_key,display_name});
   }
   if(body.action==='begin'){
    const {name,mimeType,size,category,manufacturer,hash}=body;
    const ext={'application/pdf':'.pdf','text/plain':'.txt','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'.xlsx'}[mimeType];
    if(!ext||typeof name!=='string'||name.length>200||!name.toLowerCase().endsWith(ext)||typeof category!=='string'||category.length>60||typeof manufacturer!=='string'||manufacturer.length>60||!Number.isSafeInteger(size)||size<1||size>50*1024*1024||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))return res.status(400).json({error:'Selecione um PDF, TXT ou XLSX de até 50 MB.'});
    const imported=await teamDb('vistoria_library_import?verified=eq.true&sha256=eq.'+hash+'&size_bytes=eq.'+size+'&select=id,mime_type');
    const existing=imported.find(f=>f.mime_type===mimeType);
    if(existing)return res.status(200).json({id:existing.id,duplicate:true,done:true});
    return res.status(200).json(await beginLibraryUpload({subject:member.google_subject,name:name.trim(),mimeType,size,category:category.trim(),manufacturer:manufacturer.trim(),hash}));
   }
   if(body.action==='chunk'){
    if(typeof body.data!=='string'||body.data.length>2800000||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.data))return res.status(400).json({error:'Parte de arquivo inválida.'});
    return res.status(200).json(await sendLibraryChunk({subject:member.google_subject,session:body.session,offset:body.offset,bytes:Buffer.from(body.data,'base64')}));
   }
   const {name,category,manufacturer,data}=req.body||{};
   if(typeof name!=='string'||!name.trim()||name.length>150||!name.toLowerCase().endsWith('.pdf')||typeof category!=='string'||category.length>60||typeof manufacturer!=='string'||manufacturer.length>60||typeof data!=='string'||data.length>4000000||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))return res.status(400).json({error:'Selecione um PDF de até 3 MB e preencha os dados.'});
   const bytes=Buffer.from(data,'base64');if(bytes.length>3000000||bytes.subarray(0,5).toString()!=='%PDF-')return res.status(400).json({error:'Arquivo PDF inválido ou maior que 3 MB.'});
   return res.status(200).json(await uploadTechnicalLibrary({name:name.trim(),category:category.trim(),manufacturer:manufacturer.trim(),bytes}));
  }
  return res.status(405).json({error:'Método indisponível'});
 }catch(e){return res.status(503).json({error:'Não foi possível confirmar a operação na biblioteca compartilhada. Tente atualizar ou utilize a pasta do Drive.'});}
}
