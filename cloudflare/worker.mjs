// Contingency gateway: never treats a preview as production or retries writes.
const allowedHosts=new Set(['vistoria-instrumentacao.vercel.app','vistoria-tecnica-contingencia.onrender.com']);
function origins(env){
 return [env.RENDER_ORIGIN,env.GCP_ORIGIN,env.VERCEL_ORIGIN,env.KOYEB_ORIGIN].filter(Boolean).flatMap(v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash&&(allowedHosts.has(u.hostname)||u.hostname.endsWith('.run.app')||u.hostname.endsWith('.koyeb.app'))?[u.origin]:[]}catch{return []}});
}
async function ready(origin){
 try{const r=await fetch(origin+'/healthz',{redirect:'error',signal:AbortSignal.timeout(3500),headers:{'Cache-Control':'no-cache'}});if(!r.ok)return false;const d=await r.json();return d.ok===true&&d.mode==='production'&&d.cloud===true;}catch{return false;}
}
export default {async fetch(request,env){
 const u=new URL(request.url);
 const pool=origins(env);
 const results=await Promise.all(pool.map(async origin=>({origin,ready:await ready(origin)})));
 const active=results.find(x=>x.ready);
 if(u.pathname==='/healthz')return Response.json({ok:!!active,mode:'gateway',available:results.filter(x=>x.ready).length},{status:active?200:503,headers:{'Cache-Control':'no-store'}});
 // Gateway remains disabled until canonical OAuth origin and all end-to-end tests are approved.
 if(env.PRODUCTION_ENABLED!=='true'||!active)return new Response('Vistoria Técnica — contingência em preparação. Preserve os dados locais.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
 if(request.headers.get('Upgrade'))return new Response('Use atualização por HTTPS.',{status:503});
 const target=new URL(u.pathname+u.search,active.origin);
 if(target.origin!==active.origin)return new Response('Invalid path',{status:400});
 const headers=new Headers(request.headers);headers.delete('host');headers.delete('x-forwarded-host');headers.delete('x-forwarded-proto');
 try{return await fetch(target,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'manual'});}
 catch{return new Response('Servidor indisponível. Operação não repetida automaticamente; confira o estado antes de reenviar.',{status:503,headers:{'Cache-Control':'no-store'}});}
}};
