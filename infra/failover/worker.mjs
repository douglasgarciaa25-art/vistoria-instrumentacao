function healthy(data,c,i){return data?.ok===true&&data.cloud===true&&data.publicOrigin===c.publicOrigin&&data.release===c.release&&data.mode===(i===0?'production':'standby-operational');}

function safeRetry(method,path){return ['GET','HEAD'].includes(method)&&(path==='/'||path==='/index.html'||path==='/apontamento.html'||/^\/[a-zA-Z0-9_.-]+\.(js|mjs|css|png|svg|webmanifest|html)$/.test(path));}

function unavailableStatus(s){return [402,502,503,504,521,522,523,524].includes(s);}

async function route(health,send,method,path){const candidates=health.flatMap((ok,i)=>ok?[i]:[]);for(let j=0;j<candidates.length;j++){try{const r=await send(candidates[j]);if(!unavailableStatus(r.status)||!safeRetry(method,path)||j===candidates.length-1)return r;if(r.body)await r.body.cancel().catch(()=>{});}catch(e){if(!safeRetry(method,path)||j===candidates.length-1)throw e;}}return null;}
export {healthy,safeRetry,unavailableStatus,route};
const origins=['https://vistoria-instrumentacao.vercel.app','https://vistoria-tecnica-contingencia.onrender.com'];
const cache=new Map();
async function probe(c,i){
 const key=c.publicOrigin+'|'+c.release+'|'+i,old=cache.get(key);
 if(old&&old.until>Date.now())return old.ok;
 let ok=false;try{const r=await fetch(origins[i]+'/healthz',{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(3500)});if(r.ok)ok=healthy(await r.json(),c,i);}catch{}
 cache.set(key,{ok,until:Date.now()+(ok?5000:2000)});return ok;
}
function offline(){return new Response('Servidores temporariamente indisponíveis. Preserve seus registros locais.',{status:503,headers:{'Cache-Control':'no-store','Retry-After':'5','Content-Type':'text/plain; charset=utf-8'}});}
export default {async fetch(request,env){
 try{
 const c={publicOrigin:env.PUBLIC_ORIGIN,release:env.RELEASE_ID},url=new URL(request.url);
 if(!c.release||!c.publicOrigin||new URL(c.publicOrigin).origin!==c.publicOrigin||!c.publicOrigin.startsWith('https://')||origins.includes(c.publicOrigin))return offline();
 if(url.origin!==c.publicOrigin||(request.headers.get('Origin')&&request.headers.get('Origin')!==c.publicOrigin))return new Response('Origem inválida',{status:403});
 if(url.pathname==='/acesso')return Response.redirect(c.publicOrigin+'/',302);
 if(['/api/standby-drive-start','/api/standby-drive-callback'].includes(url.pathname))return new Response('Acesso administrativo apenas no servidor de contingência.',{status:403});
 const health=await Promise.all(origins.map((_,i)=>probe(c,i)));
 const result=await route(health,async i=>{
  const upstream=new URL(origins[i]);upstream.pathname=url.pathname;upstream.search=url.search;
  const headers=new Headers(request.headers);
  for(const h of ['host','forwarded','x-forwarded-host','x-forwarded-proto','x-forwarded-for','x-original-url','x-rewrite-url','connection','transfer-encoding'])headers.delete(h);
  const init={method:request.method,headers,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(25000)};
  if(!['GET','HEAD'].includes(request.method))init.body=request.body;
  const key=c.publicOrigin+'|'+c.release+'|'+i;
  try{const r=await fetch(upstream,init);if(unavailableStatus(r.status))cache.delete(key);return r;}catch(e){cache.delete(key);throw e;}
 },request.method,url.pathname);
 if(!result)return offline();
 const headers=new Headers(result.headers);headers.set('Cache-Control','no-store');
 const redirect=headers.get('Location');
 if(redirect){const dest=new URL(redirect,c.publicOrigin);if(origins.includes(dest.origin)){dest.host=new URL(c.publicOrigin).host;headers.set('Location',dest.href);}else if(dest.origin!==c.publicOrigin&&dest.origin!=='https://accounts.google.com')return offline();}
 return new Response(result.body,{status:result.status,statusText:result.statusText,headers});
 }catch{return offline();}
}};
