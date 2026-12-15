// Contingency gateway. Keep production disabled until canonical OAuth is validated.
const hosts={vercel:'vistoria-instrumentacao.vercel.app',render:'vistoria-tecnica-contingencia.onrender.com'};
function origins(env){
 return [['vercel',env.VERCEL_ORIGIN],['render',env.RENDER_ORIGIN]].flatMap(([provider,value])=>{
  try{const u=new URL(value);return u.protocol==='https:'&&u.hostname===hosts[provider]&&!u.port&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash?[{provider,origin:u.origin}]:[];}catch{return [];}
 });
}
async function ready({provider,origin}){
 try{const r=await fetch(origin+'/healthz',{redirect:'error',signal:AbortSignal.timeout(3500),headers:{'Cache-Control':'no-cache, no-store'}});if(!r.ok)return false;
  const d=await r.json();if(d.ok!==true||d.cloud!==true)return false;
  if(provider==='vercel')return d.mode==='production';
  return d.mode==='standby-operational'&&d.connections?.complete===true&&d.connections.database===true&&d.connections.drive===true&&d.connections.weekly===true;
 }catch{return false;}
}
const noStore={'Cache-Control':'no-store'};
export default {async fetch(request,env){
 const u=new URL(request.url);
 const results=await Promise.all(origins(env).map(async entry=>({...entry,ready:await ready(entry)})));
 const active=results.find(x=>x.ready),enabled=env.PRODUCTION_ENABLED==='true';
 if(u.pathname==='/healthz')return Response.json({ok:!!active,mode:'gateway',enabled,active:active?.provider??null,available:results.filter(x=>x.ready).length,origins:Object.fromEntries(results.map(x=>[x.provider,x.ready]))},{status:active?200:503,headers:noStore});
 if(!enabled||!active)return new Response('Vistoria Técnica — contingência em preparação. Preserve os dados locais.',{status:503,headers:{...noStore,'Content-Type':'text/plain; charset=utf-8'}});
 if(request.headers.get('Upgrade'))return new Response('Use atualização por HTTPS.',{status:503,headers:noStore});
 const target=new URL(active.origin);target.pathname=u.pathname;target.search=u.search;
 const headers=new Headers(request.headers);headers.delete('host');headers.delete('x-forwarded-host');headers.delete('x-forwarded-proto');
 try{return await fetch(target,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'manual'});}
 catch{return new Response('Servidor indisponível. Operação não repetida automaticamente; confira o estado antes de reenviar.',{status:503,headers:noStore});}
}};
