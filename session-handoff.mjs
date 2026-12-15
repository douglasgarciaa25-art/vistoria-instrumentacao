import {createHash,createDecipheriv,randomBytes} from 'node:crypto';
import {teamDb,memberFor} from './team-auth.mjs';
const ORIGINS=new Set(['https://vistoria-instrumentacao.vercel.app','https://vistoria-tecnica-contingencia.onrender.com']);
const validSecret=s=>typeof s==='string'&&s.length>0;
const safe=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
export const digest=s=>createHash('sha256').update(s).digest('base64url');
export const newCode=()=>randomBytes(32).toString('base64url');
const table='vistoria_session_handoffs';
export function decodeSession(cookie,secret,now=Date.now()){
 if(!validSecret(secret)||typeof cookie!=='string'||cookie.length>12000)throw Error('session');
 const parts=cookie.split('.');if(parts.length!==3)throw Error('session');
 const [iv,tag,data]=parts.map(x=>Buffer.from(x,'base64url'));
 if(iv.length!==12||tag.length!==16)throw Error('session');
 const decipher=createDecipheriv('aes-256-gcm',createHash('sha256').update('personal:'+secret).digest(),iv);decipher.setAuthTag(tag);
 const session=JSON.parse(Buffer.concat([decipher.update(data),decipher.final()]).toString());
 if(!Number.isSafeInteger(session.exp)||session.exp<=now||typeof session.sub!=='string'||!session.sub||typeof session.refresh!=='string'||!session.refresh)throw Error('session');
 return session;
}
export const cookieValue=req=>String(req.headers.cookie||'').match(/(?:^|;\s*)vistoria_personal=([^;]+)/)?.[1]||'';
export function transferCookie(value,exp,now=Date.now()){return 'vistoria_personal='+value+'; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age='+Math.max(0,Math.min(2592000,Math.floor((exp-now)/1000)));}
export async function issueHandoff({source,target,challenge,credential,secret,db=teamDb,member=memberFor,now=Date.now()}){
 if(!ORIGINS.has(source)||!ORIGINS.has(target)||source===target||!safe(challenge))throw Error('request');
 const session=decodeSession(credential,secret,now);
 if((await member({subject:session.sub}))?.status!=='approved')throw Error('approval');
 const code=newCode();
 await db(table,{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({code_hash:digest(code),challenge,target_origin:target,source_origin:source,credential,expires_at:new Date(now+60000).toISOString()})});
 return code;
}
export async function redeemHandoff({target,code,verifier,secret,existing='',db=teamDb,member=memberFor,now=Date.now()}){
 if(!ORIGINS.has(target)||!safe(code)||!safe(verifier)||!validSecret(secret))throw Error('request');
 // DELETE with representation is atomic: a code can be consumed only once.
 const query=table+'?code_hash=eq.'+digest(code)+'&challenge=eq.'+digest(verifier)+'&target_origin=eq.'+encodeURIComponent(target)+'&expires_at=gt.'+encodeURIComponent(new Date(now).toISOString())+'&select=credential';
 const rows=await db(query,{method:'DELETE',headers:{Prefer:'return=representation'}});
 if(!Array.isArray(rows)||rows.length!==1)throw Error('code');
 const credential=rows[0].credential,session=decodeSession(credential,secret,now);
 if(existing){let local;try{local=decodeSession(existing,secret,now);}catch{}if(local&&local.sub!==session.sub)throw Error('different-account');}
 if((await member({subject:session.sub}))?.status!=='approved')throw Error('approval');
 return {cookie:transferCookie(credential,session.exp,now),subject:session.sub};
}
export function allowedPeer(origin){return [...ORIGINS].find(x=>x!==origin&&ORIGINS.has(origin))||null;}
