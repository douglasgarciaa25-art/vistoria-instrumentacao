import {allowedOrigin,nativeOrigin} from '../app-origin.mjs';
import {createHmac,randomBytes} from 'node:crypto';
import {approvedMember,teamDb} from '../team-auth.mjs';
import {weeklyGoogleCanEdit,weeklyGoogleRequest} from '../team-drive.mjs';
const WEEKLY_ID='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
export async function weeklyFileAccess(member,{db=teamDb,canEdit=weeklyGoogleCanEdit,request=weeklyGoogleRequest,env=process.env}={}){
 if(member?.role!=='admin')return {code:403,body:{error:'Somente administrador'}};
 const config=(await db('vistoria_drive_config?id=eq.1&select=owner_subject'))?.[0];
 if(!config||config.owner_subject!==member.google_subject)return {code:403,body:{error:'Use a conta proprietária da conexão central da equipe.'}};
 const pickerKey=env.VISTORIA_GOOGLE_PICKER_KEY||'',appId=env.VISTORIA_GOOGLE_PROJECT_NUMBER||'';
 const base={spreadsheetId:WEEKLY_ID,picker:pickerKey&&/^\d+$/.test(appId)?{developerKey:pickerKey,appId}:null};
 try{if(!await canEdit())return {code:200,body:{...base,authorized:false,detail:'A conta central não tem permissão de edição.'}};const sheet=await request('?fields=spreadsheetId');if(sheet?.spreadsheetId!==WEEKLY_ID)throw Error('Planilha divergente');return {code:200,body:{...base,authorized:true,detail:'Leitura da planilha e permissão de edição verificadas. Nenhum apontamento alterado.'}};}catch(e){const msg=String(e?.message||'');return {code:200,body:{...base,authorized:false,detail:/404/.test(msg)?'A planilha ainda não foi autorizada para o aplicativo (404).':/403/.test(msg)?'Acesso negado à planilha (403).':'Não foi possível confirmar a conexão central.'}};}
}

export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Método inválido'});
 try{
 const member=await approvedMember(req);
 if(req.query?.weekly==='1'){const result=await weeklyFileAccess(member);return res.status(result.code).json(result.body);}
 const personal=req.query?.personal==='1';
 if(!member||(!personal&&member.role!=='admin'))return res.status(403).json({error:'Somente administrador'});
 if(!personal&&process.env.VISTORIA_PUBLIC_ORIGIN==='https://vistoria-tecnica-contingencia.onrender.com')return res.status(200).json({url:process.env.VISTORIA_PUBLIC_ORIGIN+'/api/standby-drive-start'});
 const secret=process.env.vistoria_drive_client_secret||process.env.VISTORIA_DRIVE_CLIENT_SECRET;
 const client=process.env.VISTORIA_GOOGLE_CLIENT_ID;
 if(!secret||!client)return res.status(503).json({error:'OAuth não configurado'});
 const origin=req.headers.origin??nativeOrigin();
 if(!allowedOrigin(origin))return res.status(403).json({error:'Origem inválida'});
 const nonce=randomBytes(24).toString('hex');
 const payload=Buffer.from(JSON.stringify({sub:member.google_subject,personal,nonce,origin,exp:Date.now()+600000})).toString('base64url');
 const state=payload+'.'+createHmac('sha256',secret).update(payload).digest('base64url');
 res.setHeader('Set-Cookie','vistoria_drive_nonce='+nonce+'; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=600');
 const params=new URLSearchParams({client_id:client,redirect_uri:origin+'/api/team-drive-callback',response_type:'code',scope:'https://www.googleapis.com/auth/drive.file openid email',access_type:'offline',prompt:'consent',state,login_hint:member.email});
 return res.status(200).json({url:'https://accounts.google.com/o/oauth2/v2/auth?'+params});
 }catch{return res.status(503).json({error:'Falha ao iniciar autorização'});}
}
