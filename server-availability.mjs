import {gatewayOrigin,nativeOrigin} from './app-origin.mjs';
import {teamDb} from './team-auth.mjs';
import {checkCentralDrive,weeklyGoogleCanEdit} from './team-drive.mjs';
let cached=null, pending=null;
async function verify(){
 try {
  const rows=await teamDb('vistoria_members?select=status&limit=1');
  if(!Array.isArray(rows)||!await checkCentralDrive()||!await weeklyGoogleCanEdit())return false;
  return true;
 } catch{return false;}
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='GET')return res.status(405).json({ok:false});
 if(!cached||Date.now()-cached.at>30000){
  if(!pending)pending=verify().then(ok=>{cached={ok,at:Date.now()};return ok;}).finally(()=>{pending=null;});
  await pending;
 }
 return res.status(cached.ok?200:503).json({ok:cached.ok,mode:'production',cloud:cached.ok,publicOrigin:gatewayOrigin()||nativeOrigin(),clientId:process.env.VISTORIA_GOOGLE_CLIENT_ID||null,revision:/^[0-9a-f]{40}$/.test(process.env.VERCEL_GIT_COMMIT_SHA||'')?process.env.VERCEL_GIT_COMMIT_SHA:null});
}
