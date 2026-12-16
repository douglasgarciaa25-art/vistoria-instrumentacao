import {createHash,createHmac,randomBytes,createCipheriv,createDecipheriv,timingSafeEqual} from 'node:crypto';
import {teamDb,memberFor} from './team-auth.mjs';
const ORIGIN='https://vistoria-tecnica-contingencia.onrender.com';
const CALLBACK=ORIGIN+'/api/standby-drive-callback';
const SHEET='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
const TABLE='vistoria_standby_drive';
const COOKIE='vistoria_standby_oauth';
function key(){const s=process.env.VISTORIA_STANDBY_ENCRYPTION_KEY||'';if(s.length<43||s===process.env.vistoria_drive_client_secret||s===process.env.SUPABASE_SECRET_KEY)throw Error('standby-key-required');return createHash('sha256').update('vistoria-standby-v1:'+s).digest();}
function seal(text){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key(),iv);const data=Buffer.concat([c.update(text,'utf8'),c.final()]);return [iv,c.getAuthTag(),data].map(x=>x.toString('base64url')).join('.');}
function unseal(text){const [iv,tag,data]=text.split('.').map(x=>Buffer.from(x,'base64url'));const d=createDecipheriv('aes-256-gcm',key(),iv);d.setAuthTag(tag);return Buffer.concat([d.update(data),d.final()]).toString('utf8');}
async function original(){const r=await teamDb('vistoria_drive_config?id=eq.1&select=folder_id,owner_subject');if(r.length!==1||!r[0].folder_id||!r[0].owner_subject)throw Error('original-config-required');return r[0];}
export async function standbyCredential(){if(process.env.VISTORIA_PUBLIC_ORIGIN!==ORIGIN)return null;const old=await original();const rows=await teamDb(TABLE+'?provider=eq.render&select=owner_subject,folder_id,credential');if(!rows.length)return null;const r=rows[0];if(r.owner_subject!==old.owner_subject||r.folder_id!==old.folder_id)throw Error('standby-owner-mismatch');return unseal(r.credential);}
function cookie(v,age){return COOKIE+'='+v+'; Path=/api/standby-drive-callback; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;}
function sign(p){return createHmac('sha256',key()).update(p).digest('base64url');}
function equal(a,b){const x=Buffer.from(a||''),y=Buffer.from(b||'');return x.length===y.length&&timingSafeEqual(x,y);}
async function get(url,token){const r=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('google-resource-unavailable');return r.json();}
function credentials(){const client_id=process.env.VISTORIA_GOOGLE_CLIENT_ID,client_secret=process.env.vistoria_drive_client_secret||process.env.VISTORIA_DRIVE_CLIENT_SECRET;if(!client_id||!client_secret)throw Error('oauth-config');return {client_id,client_secret};}
async function exchange(params){const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...credentials(),...params}),signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('oauth-exchange');return r.json();}
async function validate(access,owner){const u=await get('https://openidconnect.googleapis.com/v1/userinfo',access);if(u.sub!==owner.owner_subject||u.email_verified!==true)throw Error('wrong-owner');const m=await memberFor({subject:u.sub});if(m?.status!=='approved'||m.role!=='admin')throw Error('not-approved-admin');
 const base='https://www.googleapis.com/drive/v3/files/';
 const folder=await get(base+encodeURIComponent(owner.folder_id)+'?fields=id,mimeType,trashed,capabilities(canAddChildren)',access);
 if(folder.id!==owner.folder_id||folder.trashed||folder.mimeType!=='application/vnd.google-apps.folder'||!folder.capabilities?.canAddChildren)throw Error('wrong-folder');
 const sheet=await get(base+SHEET+'?fields=id,mimeType,trashed,capabilities(canEdit)',access);
 if(sheet.id!==SHEET||sheet.trashed||sheet.mimeType!=='application/vnd.google-apps.spreadsheet'||!sheet.capabilities?.canEdit)throw Error('wrong-sheet');
 const data=await get('https://sheets.googleapis.com/v4/spreadsheets/'+SHEET+'?fields=spreadsheetId',access);if(data.spreadsheetId!==SHEET)throw Error('wrong-sheet');
}
export async function standbyOAuth(req,res,url){
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Type','text/plain; charset=utf-8');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='GET'||process.env.VISTORIA_PUBLIC_ORIGIN!==ORIGIN||process.env.VISTORIA_STANDBY_OAUTH_ENABLED!=='true'){res.statusCode=503;return res.end('Autorização de contingência desativada.');}
 try{key();credentials();}catch{res.statusCode=503;return res.end('Configure a chave privada de criptografia do Render antes de autorizar.');}
 try{
 if(url.pathname==='/api/standby-drive-start'){
  const verifier=randomBytes(32).toString('base64url'),nonce=randomBytes(24).toString('base64url');
  const p=Buffer.from(JSON.stringify({nonce,exp:Date.now()+600000})).toString('base64url');
  res.setHeader('Set-Cookie',cookie(seal(JSON.stringify({verifier,nonce})),600));
  const params=new URLSearchParams({client_id:credentials().client_id,redirect_uri:CALLBACK,response_type:'code',scope:'openid email https://www.googleapis.com/auth/drive.file',access_type:'offline',prompt:'consent select_account',state:p+'.'+sign(p),code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});
  res.statusCode=303;res.setHeader('Location','https://accounts.google.com/o/oauth2/v2/auth?'+params);return res.end();
 }
 res.setHeader('Set-Cookie',cookie('',0));
 const [p,s]=String(url.searchParams.get('state')||'').split('.');
 if(!p||!s||!equal(s,sign(p)))throw Error('invalid-state');
 const state=JSON.parse(Buffer.from(p,'base64url').toString());
 const raw=String(req.headers.cookie||'').match(/(?:^|;\s*)vistoria_standby_oauth=([^;]+)/)?.[1];
 const local=JSON.parse(unseal(raw||''));if(!equal(state.nonce,local.nonce)||!Number.isFinite(state.exp)||state.exp<Date.now())throw Error('invalid-state');
 const code=url.searchParams.get('code');if(!code)throw Error('no-code');
 const owner=await original();
 const t=await exchange({code,grant_type:'authorization_code',redirect_uri:CALLBACK,code_verifier:local.verifier});
 if(!t.refresh_token||!t.access_token)throw Error('no-refresh');
 await validate(t.access_token,owner);
 const refreshed=await exchange({refresh_token:t.refresh_token,grant_type:'refresh_token'});
 if(!refreshed.access_token)throw Error('refresh-failed');
 await validate(refreshed.access_token,owner);
 const latest=await original();if(latest.owner_subject!==owner.owner_subject||latest.folder_id!==owner.folder_id)throw Error('changed-original');
 await teamDb(TABLE,{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({provider:'render',owner_subject:owner.owner_subject,folder_id:owner.folder_id,credential:seal(refreshed.refresh_token||t.refresh_token),updated_at:new Date().toISOString()})});
 return res.end('Autorização do Render confirmada para a pasta e a planilha originais. A credencial da Vercel não foi alterada. Volte ao aplicativo.');
 }catch{res.statusCode=400;return res.end('Autorização não concluída. Use a conta proprietária original e confira a permissão para a pasta e a planilha. Nenhuma credencial da Vercel foi alterada.');}
}
