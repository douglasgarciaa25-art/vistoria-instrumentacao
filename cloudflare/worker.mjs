// Contingency gateway. Keep production disabled until canonical OAuth is validated.
const publicOrigin='https://vistoria-instrumentacao.douglasgarciaa25.workers.dev';
const clientId='176075378816-q3bad015gckijtjocifmod48al6m1e8q.apps.googleusercontent.com';
const hosts={vercel:'vistoria-instrumentacao.vercel.app',render:'vistoria-tecnica-contingencia.onrender.com',railway:'vistoria-tecnica-production.up.railway.app'};
function origins(env){
 return [['vercel',env.VERCEL_ORIGIN],['render',env.RENDER_ORIGIN],['railway',env.RAILWAY_ORIGIN]].flatMap(([provider,value])=>{
  try{const u=new URL(value);return u.protocol==='https:'&&u.hostname===hosts[provider]&&!u.port&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash?[{provider,origin:u.origin}]:[];}catch{return [];}
 });
}
// Optional release approval pin. It is enabled only after operators validate
// the actual deployed pair and its shared data/session compatibility.
function releaseApproval(env){
 const raw=env.APPROVED_RELEASES;
 if(raw===undefined||raw===null)return {required:false,valid:true,pins:{}};
 try{
  const pins=JSON.parse(raw);
  if(!pins||typeof pins!=='object'||Array.isArray(pins)||Object.keys(pins).length===0)throw Error('invalid release pins');
  for(const [key,value] of Object.entries(pins)){
   const revisions=Array.isArray(value)?value:[value];
   if(!Object.hasOwn(hosts,key)||revisions.length===0||revisions.length>2||new Set(revisions).size!==revisions.length||revisions.some(revision=>typeof revision!=='string'||!/^[0-9a-f]{40}$/.test(revision)))throw Error('invalid release pins');
   pins[key]=revisions;
  }
  return {required:true,valid:true,pins};
 }catch{return {required:true,valid:false,pins:{}};}
}
async function probe({provider,origin},proxy,approval){
 try{
  const response=await fetch(origin+'/healthz',{
   redirect:'manual',
   signal:AbortSignal.timeout(provider==='vercel'?3500:60000),
   headers:{Accept:'application/json','Cache-Control':'no-cache, no-store'}
  });
  if(!response.ok)return {ready:false,status:response.status};
  const data=await response.json();
  const modeReady=provider==='vercel'
   ? data.mode==='production'
   : data.mode==='standby-operational' && ['complete','database','drive','weekly'].every(key=>data.connections?.[key]===true);
  const authReady=proxy ? data.publicOrigin===publicOrigin && data.clientId===clientId : provider!=='railway' || data.publicOrigin===origin;
  const releaseReady=!approval.required||(approval.valid&&Object.hasOwn(approval.pins,provider)&&approval.pins[provider].includes(data.revision));
  return {ready:data.ok===true && data.cloud===true && modeReady && authReady && releaseReady,status:response.status,releaseReady};
 }catch(error){
  const reason=['TimeoutError','AbortError','SyntaxError','TypeError'].includes(error.name)?error.name:'fetch-error';
  return {ready:false,status:reason};
 }
}
// Cache only public readiness metadata, never sessions or application responses.
// Isolate-local, short-lived; no cross-request I/O promises or persistent storage.
const readinessCache=new Map();
export function clearReadinessCache(){readinessCache.clear();}
const readinessKey=(entry,proxy,approval)=>entry.provider+'|'+entry.origin+'|'+String(proxy)+'|'+(!approval.required?'legacy':approval.valid?(approval.pins[entry.provider]||'unapproved'):'invalid');
async function cachedProbe(entry,proxy,approval){
 const key=readinessKey(entry,proxy,approval),saved=readinessCache.get(key);
 if(saved&&saved.until>Date.now())return saved.result;
 const result=await probe(entry,proxy,approval);
 readinessCache.set(key,{result,until:Date.now()+(result.ready?10000:5000)});
 return result;
}
function invalidateReadiness(entry,proxy,approval){readinessCache.delete(readinessKey(entry,proxy,approval));}
const noStore={'Cache-Control':'no-store'};
export default {async fetch(request,env){
 const u=new URL(request.url);
 const entries=origins(env),approval=releaseApproval(env);
 const production=env.PRODUCTION_ENABLED==='true';
 // Pre-deploy admission check: read-only, exact revision, no secrets or pin list.
 // Fail closed on malformed or absent approval; never route the candidate here.
 if(u.pathname==='/__release-check'){
  const revision=u.searchParams.get('revision')||'';
  const provider=u.searchParams.get('provider')||'';
  const valid=u.origin===publicOrigin && request.method==='GET' &&
   [...u.searchParams.keys()].length===2 && u.searchParams.getAll('revision').length===1 &&
   u.searchParams.getAll('provider').length===1 && /^[0-9a-f]{40}$/.test(revision) &&
   Object.hasOwn(hosts,provider);
  const approved=valid && production && approval.required && approval.valid &&
   entries.some(entry=>entry.provider===provider) && Object.hasOwn(approval.pins,provider) &&
   approval.pins[provider].includes(revision);
  return Response.json({approved:!!approved},{status:approved?200:403,headers:noStore});
 }

 const entryProxy=env.CANONICAL_ENTRY==='true' && u.origin===publicOrigin;
 const cleanEntryQuery=!u.search || (u.searchParams.getAll('utm_source').length===1 && u.searchParams.get('utm_source')==='chatgpt.com' && [...u.searchParams.keys()].every(key=>key==='utm_source'));
 if(!production && entryProxy && u.pathname==='/acesso' && cleanEntryQuery && ['GET','HEAD'].includes(request.method) && !request.headers.has('Authorization') && (!request.headers.has('Origin') || request.headers.get('Origin')===publicOrigin)){
  return new Response(null,{status:303,headers:{...noStore,Location:'/', 'Set-Cookie':'__Host-vistoria_gateway=1; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000'}});
 }
 const enrolled=entryProxy && (request.headers.get('Cookie')||'').split(';').some(value=>value.trim()==='__Host-vistoria_gateway=1');
 // Scheduled sync is server-to-server; no browser cookie is required.
 // The selected origin validates the bearer against the shared database lease.
 const syncPath=u.origin===publicOrigin && u.pathname==='/api/weekly-fast-sync' && request.method==='POST';
 const syncAuthorized=syncPath && (production||entryProxy) && !u.search && !request.headers.has('Origin') && /^Bearer [a-f0-9]{64}$/.test(request.headers.get('Authorization')||'');
 if(syncPath&&!syncAuthorized)return new Response('Não autorizado',{status:403,headers:noStore});
 const enabled=production || enrolled || syncAuthorized;
 const redirectAccess=env.ACCESS_REDIRECTS==='true' && !enabled;
 if(u.pathname==='/healthz'){
  const results=await Promise.all(entries.map(async entry=>({...entry,...await cachedProbe(entry,enabled,approval)})));
  const active=results.find(entry=>entry.ready);
  return Response.json({ok:!!active,mode:'gateway',enabled,canonicalEntry:entryProxy,releaseApprovalRequired:approval.required,releaseApprovalValid:approval.valid,releaseEligible:Object.fromEntries(results.map(entry=>[entry.provider,entry.releaseReady===true])),accessMode:enabled?'proxy':redirectAccess?'redirect':'disabled',active:active?.provider??null,available:results.filter(entry=>entry.ready).length,probeStatus:Object.fromEntries(results.map(entry=>[entry.provider,entry.status])),origins:Object.fromEntries(results.map(entry=>[entry.provider,entry.ready]))},{status:active?200:503,headers:noStore});
 }
 const unavailable=()=>new Response('Vistoria Técnica — serviço temporariamente indisponível. Preserve os dados locais.',{status:503,headers:{...noStore,'Content-Type':'text/plain; charset=utf-8'}});
 const entryPage=['/','/acesso','/index.html','/apontamento.html'].includes(u.pathname);
 const safeNavigation=['GET','HEAD'].includes(request.method) && entryPage && !u.search && !request.headers.has('Authorization');
 if(!enabled && !(redirectAccess && safeNavigation))return unavailable();
 if(enabled && (u.origin!==publicOrigin || (request.headers.has('Origin') && request.headers.get('Origin')!==publicOrigin)))return new Response('Origem inválida',{status:403,headers:noStore});
 if(enabled && ['/api/standby-drive-start','/api/standby-drive-callback'].includes(u.pathname))return new Response('Operação administrativa indisponível',{status:403,headers:noStore});
 if(enabled && request.headers.get('Upgrade'))return new Response('Use atualização por HTTPS.',{status:503,headers:noStore});
 const path=u.pathname==='/acesso'?'/':u.pathname;
 const publicRead=['GET','HEAD'].includes(request.method) && !u.search &&
  (path==='/' || /^\/[a-zA-Z0-9_-]+\.(?:html|js|mjs|css|png|svg|webmanifest)$/.test(path));
 const headers=new Headers(request.headers);
 headers.delete('host');
 headers.delete('x-forwarded-host');
 headers.delete('x-forwarded-proto');
 // Probe in priority order. Do not wake every standby on normal traffic.
 for(const entry of entries){
  const result=await cachedProbe(entry,enabled,approval);
  if(!result.ready)continue;
  const target=new URL(entry.origin);
  target.pathname=path;
  target.search=u.search;
  if(redirectAccess)return new Response(null,{status:302,headers:{...noStore,Location:target.href,'Referrer-Policy':'no-referrer'}});
  try{
   const response=await fetch(target,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'manual'});
   if(response.status===402||response.status>=500)invalidateReadiness(entry,enabled,approval);
   if(!publicRead || (response.status!==402 && response.status<500))return response;
   if(response.body)await response.body.cancel().catch(()=>{});
  }catch{
   invalidateReadiness(entry,enabled,approval);
   if(!publicRead)return unavailable();
  }
 }
 return unavailable();
}};
