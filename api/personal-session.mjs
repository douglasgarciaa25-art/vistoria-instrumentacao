import {allowedOrigin} from '../app-origin.mjs';
import {createHash,createDecipheriv,createCipheriv,randomBytes} from 'node:crypto';
import {memberFor} from '../team-auth.mjs';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(!allowedOrigin(req.headers.origin))return res.status(403).json({error:'Origem inválida',code:'ORIGIN_INVALID'});
 if(req.method==='DELETE'){res.setHeader('Set-Cookie','vistoria_personal=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0');return res.status(200).json({ok:true});}
 if(req.method!=='POST')return res.status(405).json({error:'Método inválido'});
 try{
 const secret=process.env.vistoria_drive_client_secret||process.env.VISTORIA_DRIVE_CLIENT_SECRET;
 const cookie=String(req.headers.cookie||'').match(/(?:^|;\s*)vistoria_personal=([^;]+)/)?.[1];
 if(!secret||!process.env.VISTORIA_GOOGLE_CLIENT_ID)return res.status(503).json({error:'Renovação temporariamente indisponível'});
 if(!cookie)return res.status(401).json({error:'Sessão não disponível',code:'SESSION_MISSING'});
 let session;
 try{
 const [iv,tag,encrypted]=cookie.split('.').map(x=>Buffer.from(x,'base64url'));
 const decipher=createDecipheriv('aes-256-gcm',createHash('sha256').update('personal:'+secret).digest(),iv);decipher.setAuthTag(tag);
 session=JSON.parse(Buffer.concat([decipher.update(encrypted),decipher.final()]).toString());
 }catch{return res.status(401).json({error:'Sessão inválida',code:'SESSION_INVALID'});}
 if(!Number.isSafeInteger(session.exp)||session.exp<=Date.now()||!session.sub||!session.refresh)return res.status(401).json({error:'Renove a autorização Google',code:'SESSION_EXPIRED'});
 const member=await memberFor({subject:session.sub});
 if(member?.status!=='approved')return res.status(403).json({error:'Conta não aprovada',code:'MEMBER_NOT_APPROVED'});
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:process.env.VISTORIA_GOOGLE_CLIENT_ID,client_secret:secret,refresh_token:session.refresh,grant_type:'refresh_token'}),signal:AbortSignal.timeout(10000)});
 const token=await response.json().catch(()=>({}));
 if(!response.ok){if(token.error==='invalid_grant')return res.status(401).json({error:'Google exige nova autorização',code:'GOOGLE_REAUTH_REQUIRED'});return res.status(503).json({error:'Google temporariamente indisponível'});}
 if(!token.access_token)return res.status(503).json({error:'Renovação temporariamente indisponível'});
 // Sliding 30-day session: extend only after successful Google refresh and approval check.
 // Rotate the encrypted cookie if Google supplies a replacement refresh token.
 const refresh=token.refresh_token||session.refresh;
 if(refresh!==session.refresh||session.exp-Date.now()<23*86400000){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',createHash('sha256').update('personal:'+secret).digest(),iv);
 const encrypted=Buffer.concat([cipher.update(JSON.stringify({sub:session.sub,refresh,exp:Date.now()+2592000000}),'utf8'),cipher.final()]);
 const credential=[iv,cipher.getAuthTag(),encrypted].map(b=>b.toString('base64url')).join('.');
 res.setHeader('Set-Cookie','vistoria_personal='+credential+'; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000');
 }
 return res.status(200).json({access_token:token.access_token,expires_in:token.expires_in,email:member.email,subject:member.google_subject});
 }catch{return res.status(503).json({error:'Renovação temporariamente indisponível'});}
}
