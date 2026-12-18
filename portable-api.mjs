import {allowedOrigin} from './app-origin.mjs';
import {Buffer} from 'node:buffer';
export function hostedRevision(env=process.env){
 const refs=[env.RENDER_GIT_COMMIT,env.RAILWAY_GIT_COMMIT_SHA].filter(value=>value!==undefined&&value!=='');
 if(!refs.length||refs.some(value=>typeof value!=='string'||!/^[0-9a-f]{40}$/.test(value)||value!==refs[0]))return null;
 return refs[0];
}
const routes = new Map([
 ['/api/technical-library',['./api/team.mjs',{technicalLibrary:'1'}]],
 ['/api/finalized-pdf-index',['./api/team-trash-retention.mjs',{pdfIndex:'1'}]],
 ['/api/team-push',['./api/team-events.mjs',{push:'1'}]],
 ['/api/weekly-fast-sync',['./api/weekly-v2.mjs',{fast:'1'}]],
 ['/api/weekly-v2',['./api/weekly-v2.mjs',{}]],
 ['/api/weekly-sheet',['./api/weekly-sheet.mjs',{}]],
 ['/api/team-trash-retention',['./api/team-trash-retention.mjs',{}]],
 ['/api/team-events',['./api/team-events.mjs',{}]],
 ['/api/personal-session',['./api/personal-session.mjs',{}]],
 ['/api/team-drive-callback',['./api/team-drive-callback.mjs',{}]],
 ['/api/team-drive-authorize',['./api/team-drive-authorize.mjs',{}]],
 ['/api/team-reports',['./api/team-reports.mjs',{}]],
 ['/api/team',['./api/team.mjs',{}]],
 ['/api/cloud',['./cloud-server.mjs',{}]],
 ['/api/technical-review',['./technical-review-server.mjs',{}]]
]);
const maxBody=4*1024*1024;
export function readiness(env=process.env){
 const origin=env.VISTORIA_PUBLIC_ORIGIN||'';
 let valid=false;try{const u=new URL(origin);valid=u.protocol==='https:'&&u.origin===origin&&!u.username&&!u.password;}catch{}
 const missing=[];
 if(!valid)missing.push('VISTORIA_PUBLIC_ORIGIN');
 if(!env.VISTORIA_GOOGLE_CLIENT_ID)missing.push('VISTORIA_GOOGLE_CLIENT_ID');
 if(!env.my_super_base_secrety_key133&&!env.SUPABASE_SECRET_KEY)missing.push('SUPABASE_SECRET_KEY');
 if(!env.vistoria_drive_client_secret&&!env.VISTORIA_DRIVE_CLIENT_SECRET)missing.push('VISTORIA_DRIVE_CLIENT_SECRET');
 if(!env.VISTORIA_GOOGLE_ALLOWED_EMAILS)missing.push('VISTORIA_GOOGLE_ALLOWED_EMAILS');
 return {configured:missing.length===0,enabled:env.VISTORIA_API_ENABLED==='true'&&missing.length===0,missing};
}
export function matchRoute(url){const route=routes.get(url.pathname);if(!route)return null;const query=Object.create(null);for(const [k,v] of url.searchParams){if(Object.hasOwn(query,k))return null;query[k]=v;}Object.assign(query,route[1]);return {module:route[0],query};}
export function decorate(res){
 res.status=function(code){this.statusCode=code;return this;};
 res.json=function(value){this.setHeader('Content-Type','application/json; charset=utf-8');this.end(JSON.stringify(value));return this;};
 res.send=function(value){if(typeof value==='object'&&!Buffer.isBuffer(value))return this.json(value);if(!this.hasHeader('Content-Type'))this.setHeader('Content-Type','text/plain; charset=utf-8');this.end(value);return this;};
 res.redirect=function(code,location){if(typeof code==='string'){location=code;code=302;}this.statusCode=code;this.setHeader('Location',location);this.end();return this;};
 return res;
}
async function readBody(req){
 let length=0;const chunks=[];
 for await(const c of req){length+=c.length;if(length>maxBody){const e=new Error('too large');e.status=413;throw e;}chunks.push(c);}
 if(!length)return undefined;
 const raw=Buffer.concat(chunks).toString('utf8');
 if(String(req.headers['content-type']||'').split(';')[0].trim()!=='application/json'){const e=new Error('unsupported media type');e.status=415;throw e;}
 try{return JSON.parse(raw);}catch{const e=new Error('invalid JSON');e.status=400;throw e;}
}
export async function dispatch(req,res,url,env=process.env,load=specifier=>import(specifier)){
 decorate(res);res.setHeader('Cache-Control','no-store');
 const route=matchRoute(url);
 if(!route)return res.status(404).json({error:'Rota não encontrada'});
 if(!readiness(env).enabled)return res.status(503).json({error:'Integração em homologação'});
 if(!['GET','HEAD','POST','DELETE','PATCH','PUT'].includes(req.method))return res.status(405).json({error:'Método inválido'});
 const origin=req.headers.origin;
 if(origin&&!allowedOrigin(origin,env))return res.status(403).json({error:'Origem inválida'});
 // Only one scheduler is allowed; automatic jobs remain off in standby.
 if(env.VISTORIA_SCHEDULER_ENABLED!=='true'&&(['/api/team-trash-retention','/api/finalized-pdf-index'].includes(url.pathname)||(route.module==='./api/team-events.mjs'&&route.query.push==='1'&&['retry','pendingLaunch','leader'].some(k=>route.query[k]!==undefined))))return res.status(503).json({error:'Agendador desativado neste servidor'});
 try{req.query=route.query;if(!['GET','HEAD'].includes(req.method))req.body=await readBody(req);const handler=(await load(route.module)).default;if(typeof handler!=='function')throw Error('handler unavailable');await handler(req,res);if(!res.writableEnded&&!res.destroyed)res.end();}
 catch(e){if(!res.headersSent)res.status(e.status||500).json({error:'Requisição não concluída'});else if(!res.writableEnded)res.end();}
}
