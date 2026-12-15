// Contingency gateway. Keep production disabled until canonical OAuth is validated.
const hosts={vercel:'vistoria-instrumentacao.vercel.app',render:'vistoria-tecnica-contingencia.onrender.com'};
function origins(env){
 return [['vercel',env.VERCEL_ORIGIN],['render',env.RENDER_ORIGIN]].flatMap(([provider,value])=>{
  try{const u=new URL(value);return u.protocol==='https:'&&u.hostname===hosts[provider]&&!u.port&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash?[{provider,origin:u.origin}]:[];}catch{return [];}
 });
}
async function ready({provider,origin}){
 try{const r=await fetch(origin+'/healthz',{redirect:'error',signal:AbortSignal.timeout(provider === 'render' ? 60000 : 3500),headers:{'Cache-Control':'no-cache, no-store'}});if(!r.ok)return false;
  const d=await r.json();if(d.ok!==true||d.cloud!==true)return false;
  if(provider==='vercel')return d.mode==='production';
  return d.mode==='standby-operational'&&d.connections?.complete===true&&d.connections.database===true&&d.connections.drive===true&&d.connections.weekly===true;
 }catch{return false;}
}
const noStore={'Cache-Control':'no-store'};
export default {async fetch(request,env){
 const u=new URL(request.url);
 const entries=origins(env);
 const enabled=env.PRODUCTION_ENABLED==='true';
 const redirectAccess=env.ACCESS_REDIRECTS==='true' && !enabled;
 if(u.pathname==='/healthz'){
  const results=await Promise.all(entries.map(async entry=>({...entry,ready:await ready(entry)})));
  const active=results.find(entry=>entry.ready);
  return Response.json({ok:!!active,mode:'gateway',enabled,accessMode:enabled?'proxy':redirectAccess?'redirect':'disabled',active:active?.provider??null,available:results.filter(entry=>entry.ready).length,origins:Object.fromEntries(results.map(entry=>[entry.provider,entry.ready]))},{status:active?200:503,headers:noStore});
 }
 const unavailable=()=>new Response('Vistoria Técnica — serviço temporariamente indisponível. Preserve os dados locais.',{status:503,headers:{...noStore,'Content-Type':'text/plain; charset=utf-8'}});
 const entryPage=['/','/acesso','/index.html','/apontamento.html'].includes(u.pathname);
 const safeNavigation=['GET','HEAD'].includes(request.method) && entryPage && !u.search && !request.headers.has('Authorization');
 if(!enabled && !(redirectAccess && safeNavigation))return unavailable();
 let active;
 for(const entry of entries){
  if(await ready(entry)){active=entry;break;}
 }
 if(!active)return unavailable();
 if(redirectAccess){
  const page=u.pathname==='/acesso'?'/':u.pathname;
  return new Response(null,{status:302,headers:{...noStore,Location:new URL(page,active.origin).href,'Referrer-Policy':'no-referrer'}});
 }
 if(request.headers.get('Upgrade'))return new Response('Use atualização por HTTPS.',{status:503,headers:noStore});
 const target=new URL(active.origin);target.pathname=u.pathname;target.search=u.search;
 const headers=new Headers(request.headers);headers.delete('host');headers.delete('x-forwarded-host');headers.delete('x-forwarded-proto');
 try{return await fetch(target,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'manual'});}
 catch{return new Response('Servidor indisponível. Operação não repetida automaticamente; confira o estado antes de reenviar.',{status:503,headers:noStore});}
}};
