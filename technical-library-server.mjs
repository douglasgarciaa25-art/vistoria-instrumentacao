import {approvedMember,teamDb} from './team-auth.mjs';
import {listTechnicalLibrary,readTechnicalLibrary,uploadTechnicalLibrary,beginLibraryUpload,sendLibraryChunk} from './team-drive.mjs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
 try{
  const member=await approvedMember(req);if(!member)return res.status(403).json({error:'Biblioteca disponível para integrantes aprovados. Conecte sua conta Google na aba Nuvem.'});
  if(req.method==='GET'){
   const canAuthorize=member.role==='admin'&&(await teamDb('vistoria_drive_config?id=eq.1&select=owner_subject'))?.[0]?.owner_subject===member.google_subject;
   if(req.query?.authorize==='1'){if(!canAuthorize)return res.status(403).json({error:'Somente o proprietário da conexão central pode autorizar manuais.'});const developerKey=process.env.VISTORIA_GOOGLE_PICKER_KEY||'',appId=process.env.VISTORIA_GOOGLE_PROJECT_NUMBER||'';if(!developerKey||!/^\d+$/.test(appId))return res.status(503).json({error:'Google Picker ainda não configurado.'});return res.status(200).json({developerKey,appId,folderId:'1tj_4hO1m5pYUq88XyDxc2DufKf_e_X1n'});}

   if(req.query?.id){try{const {meta,response}=await readTechnicalLibrary(String(req.query.id));res.setHeader('Content-Type',meta.mimeType);res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(meta.name));await pipeline(Readable.fromWeb(response.body),res);return;}catch(e){if(res.headersSent){res.end();return;}return res.status(404).json({error:'Não foi possível abrir pela nuvem da equipe. Confira o acesso no Drive.'});}}
   return res.status(200).json({...await listTechnicalLibrary(),canAuthorize});
  }
  if(req.method==='POST'){
   const body=req.body||{};
   if(body.action==='begin'){
    const {name,mimeType,size,category,manufacturer,hash}=body;
    const ext={'application/pdf':'.pdf','text/plain':'.txt','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'.xlsx'}[mimeType];
    if(!ext||typeof name!=='string'||name.length>200||!name.toLowerCase().endsWith(ext)||typeof category!=='string'||category.length>60||typeof manufacturer!=='string'||manufacturer.length>60||!Number.isSafeInteger(size)||size<1||size>50*1024*1024||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))return res.status(400).json({error:'Selecione um PDF, TXT ou XLSX de até 50 MB.'});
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
