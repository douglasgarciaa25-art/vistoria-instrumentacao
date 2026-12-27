import test, {beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import worker, {clearReadinessCache} from './worker.mjs';
beforeEach(()=>clearReadinessCache());
const env={VERCEL_ORIGIN:'https://vistoria-instrumentacao.vercel.app',RENDER_ORIGIN:'https://vistoria-tecnica-contingencia.onrender.com',PRODUCTION_ENABLED:'false'};
const canonical='https://vistoria-instrumentacao.douglasgarciaa25.workers.dev';
const shared={publicOrigin:canonical,clientId:'176075378816-q3bad015gckijtjocifmod48al6m1e8q.apps.googleusercontent.com'};
const primary={...shared,ok:true,mode:'production',cloud:true};
const standby={...shared,ok:true,mode:'standby-operational',cloud:true,connections:{complete:true,database:true,drive:true,weekly:true}};
function setup(v,r,fail=false){clearReadinessCache();const calls=[];globalThis.fetch=async(url,options)=>{const u=new URL(url);calls.push([u.href,options.method]);if(u.pathname==='/healthz'){const d=u.hostname.endsWith('vercel.app')?v:r;return d?Response.json(d):new Response('disabled',{status:402});}if(fail)throw Error('network');return new Response(u.hostname);};return calls;}
const get=path=>new Request(canonical+path);
async function health(){const r=await worker.fetch(get('/healthz'),env);return [r.status,await r.json()];}
test('Vercel priority',async()=>{setup(primary,standby);assert.equal((await health())[1].active,'vercel');});
test('Render fallback after Vercel 402',async()=>{setup(null,standby);assert.equal((await health())[1].active,'render');});
test('Reject preview and partial shared connection',async()=>{setup(null,{...standby,mode:'migration-preview'});assert.equal((await health())[0],503);setup(null,{...standby,connections:{...standby.connections,weekly:false}});assert.equal((await health())[0],503);});
test('Return to Vercel after recovery',async()=>{setup(null,standby);assert.equal((await health())[1].active,'render');setup(primary,standby);assert.equal((await health())[1].active,'vercel');});
test('Production switch remains off',async()=>{const calls=setup(null,standby);assert.equal((await worker.fetch(get('/'),env)).status,503);assert.equal(calls.length,0);});
test('Never replay uncertain POST',async()=>{const calls=setup(primary,standby,true);const response=await worker.fetch(new Request(canonical+'/api/team',{method:'POST',body:'{}'}),{...env,PRODUCTION_ENABLED:'true'});assert.equal(response.status,503);assert.equal(calls.filter(x=>x[1]==='POST').length,1);});
test('Reject substituted external origins',async()=>{const calls=setup(primary,standby);const response=await worker.fetch(get('/healthz'),{...env,VERCEL_ORIGIN:'https://evil.example',RENDER_ORIGIN:'https://evil.run.app'});assert.equal(response.status,503);assert.equal(calls.length,0);});

test('Serve the primary without waiting for the standby',async()=>{
 const calls=setup(primary,standby);
 const response=await worker.fetch(get('/'),{...env,PRODUCTION_ENABLED:'true'});
 assert.equal(await response.text(),'vistoria-instrumentacao.vercel.app');
 assert.deepEqual(calls.map(([url])=>new URL(url).hostname),['vistoria-instrumentacao.vercel.app','vistoria-instrumentacao.vercel.app']);
});

test('Allow standby health to take longer than the primary timeout',async()=>{
 const budgets=[];
 const original=AbortSignal.timeout;
 try{
  AbortSignal.timeout=ms=>{budgets.push(ms);return original(ms);};
  setup(null,standby);
  const response=await worker.fetch(get('/'),{...env,PRODUCTION_ENABLED:'true'});
  assert.equal(await response.text(),'vistoria-tecnica-contingencia.onrender.com');
  assert.deepEqual(budgets,[3500,60000]);
 }finally{AbortSignal.timeout=original;}
});

test('Open the operational host and preserve its existing login origin',async()=>{
 const entryEnv={...env,ACCESS_REDIRECTS:'true'};
 for(const [v,expected] of [[null,env.RENDER_ORIGIN],[primary,env.VERCEL_ORIGIN]]){
  setup(v,standby);
  const response=await worker.fetch(get('/acesso'),entryEnv);
  assert.equal(response.status,302);
  assert.equal(response.headers.get('Location'),expected+'/');
  assert.equal(response.headers.get('Cache-Control'),'no-store');
 }
});
test('Never redirect API traffic, OAuth parameters, or writes in entry mode',async()=>{
 const calls=setup(primary,standby);
 for(const request of [get('/api/team'),get('/?code=test'),new Request('https://gateway.example/',{method:'POST'}),new Request('https://gateway.example/',{headers:{Authorization:'Bearer example'}})]){
  const response=await worker.fetch(request,{...env,ACCESS_REDIRECTS:'true'});
  assert.equal(response.status,503);
  assert.equal(response.headers.has('Location'),false);
 }
 assert.equal(calls.length,0);
});

test('A shared session is forwarded once to Railway when both higher priorities are unavailable',async()=>{
 const railway='https://vistoria-tecnica-production.up.railway.app';
 const attempts=[];
 globalThis.fetch=async(url,options)=>{
  const u=new URL(url);
  if(u.pathname==='/healthz')return u.origin===railway?Response.json(standby):new Response(null,{status:503});
  attempts.push([u.origin,options.headers.get('cookie'),options.headers.get('authorization')]);
  return new Response(null,{status:204});
 };
 const response=await worker.fetch(new Request(canonical+'/api/team',{method:'POST',headers:{Cookie:'vistoria_personal=test',Authorization:'Bearer test',Origin:canonical},body:'{}'}),{...env,RAILWAY_ORIGIN:railway,PRODUCTION_ENABLED:'true'});
 assert.equal(response.status,204);
 assert.deepEqual(attempts,[[railway,'vistoria_personal=test','Bearer test']]);
});
test('Proxy refuses a healthy server with a different OAuth origin or client',async()=>{
 for(const mismatch of [{publicOrigin:env.RENDER_ORIGIN},{clientId:'another-client'}]){
  const calls=setup(null,{...standby,...mismatch});
  assert.equal((await worker.fetch(get('/'),{...env,PRODUCTION_ENABLED:'true'})).status,503);
  assert.equal(calls.length,2);
 }
});

test('Keep the app at the gateway if the primary fails after its probe',async()=>{
 for(const failure of ['network',402,502]){
  clearReadinessCache();
  const pages=[];
  globalThis.fetch=async(url)=>{
   const u=new URL(url);
   if(u.pathname==='/healthz')return Response.json(u.origin===env.VERCEL_ORIGIN?primary:standby);
   pages.push(u.href);
   if(u.origin===env.VERCEL_ORIGIN){
    if(failure==='network')throw Error('connection lost');
    return new Response(null,{status:failure});
   }
   return new Response('Vistoria');
  };
  const response=await worker.fetch(get('/acesso'),{...env,PRODUCTION_ENABLED:'true'});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Location'),null);
  assert.deepEqual(pages,[env.VERCEL_ORIGIN+'/',env.RENDER_ORIGIN+'/']);
 }
});

test('An OAuth callback is never retried on another origin',async()=>{
 const calls=setup(primary,standby,true);
 const response=await worker.fetch(get('/api/team-drive-callback?code=example'),{...env,PRODUCTION_ENABLED:'true'});
 assert.equal(response.status,503);
 assert.equal(calls.filter(([url])=>new URL(url).pathname==='/api/team-drive-callback').length,1);
});

test('Canonical entry keeps this browser on the Worker for later pages and API calls',async()=>{
 const settings={...env,ACCESS_REDIRECTS:'true',CANONICAL_ENTRY:'true'};
 const calls=setup(null,standby);
 const entry=await worker.fetch(get('/acesso'),settings);
 assert.equal(entry.status,303);
 assert.equal(entry.headers.get('Location'),'/');
 const cookie=entry.headers.get('Set-Cookie');
 assert.match(cookie,/^__Host-vistoria_gateway=1; Secure; HttpOnly; SameSite=Lax; Path=\//);
 const root=await worker.fetch(new Request(canonical+'/',{headers:{Cookie:cookie.split(';')[0]}}),settings);
 assert.equal(root.status,200);
 assert.equal(root.headers.get('Location'),null);
 assert.equal(await root.text(),'vistoria-tecnica-contingencia.onrender.com');
 assert.ok(calls.length);
 const foreign=await worker.fetch(new Request('https://unrelated.example/acesso'),settings);
 assert.equal(foreign.headers.get('Set-Cookie'),null);
});


test('Canonical access tolerates the ChatGPT link tracking parameter only',async()=>{
 const settings={...env,ACCESS_REDIRECTS:'true',CANONICAL_ENTRY:'true'};
 setup(null,standby);
 const entry=await worker.fetch(get('/acesso?utm_source=chatgpt.com'),settings);
 assert.equal(entry.status,303);
 assert.equal(entry.headers.get('Location'),'/');
 assert.match(entry.headers.get('Set-Cookie'),/^__Host-vistoria_gateway=1;/);
 for(const path of ['/acesso?utm_source=chatgpt.com&code=example','/acesso?utm_source=chatgpt.com&utm_source=other','/acesso?code=example']){
  const response=await worker.fetch(get(path),settings);
  assert.equal(response.status,503);
  assert.equal(response.headers.get('Set-Cookie'),null);
 }
});


test('Reuse recent readiness for multiple requests without waking standby',async()=>{
 const calls=setup(primary,standby);
 const settings={...env,PRODUCTION_ENABLED:'true',RAILWAY_ORIGIN:'https://vistoria-tecnica-production.up.railway.app'};
 for(const path of ['/','/layout.js','/layout.css'])assert.equal((await worker.fetch(get(path),settings)).status,200);
 assert.equal(calls.filter(([url])=>url.endsWith('/healthz')).length,1);
 assert.ok(calls.every(([url])=>url.startsWith(env.VERCEL_ORIGIN)));
});
test('Readiness cache does not reuse redirect-mode authorization for proxy mode',async()=>{
 const calls=setup(null,{...standby,publicOrigin:env.RENDER_ORIGIN});
 assert.equal((await health())[1].active,'render');
 assert.equal((await worker.fetch(get('/'),{...env,PRODUCTION_ENABLED:'true'})).status,503);
 assert.equal(calls.filter(([url])=>url.endsWith('/healthz')).length,4);
});
test('A failed cached primary is invalidated and only public reads fail over',async()=>{
 let primaryUp=true,primaryProbes=0;const writes=[];
 globalThis.fetch=async(url,options)=>{
  const u=new URL(url),isPrimary=u.origin===env.VERCEL_ORIGIN;
  if(u.pathname==='/healthz'){if(isPrimary)primaryProbes++;return isPrimary?(primaryUp?Response.json(primary):new Response(null,{status:503})):Response.json(standby);}
  if(options.method==='POST')writes.push(u.origin);
  return isPrimary&&!primaryUp?new Response(null,{status:503}):new Response(u.origin);
 };
 const settings={...env,PRODUCTION_ENABLED:'true'};
 assert.equal((await worker.fetch(get('/'),settings)).status,200);primaryUp=false;
 assert.equal((await worker.fetch(new Request(canonical+'/api/team',{method:'POST',body:'{}'}),settings)).status,503);
 assert.deepEqual(writes,[env.VERCEL_ORIGIN]);
 assert.equal(await (await worker.fetch(get('/'),settings)).text(),env.RENDER_ORIGIN);
 assert.equal(primaryProbes,2);
});


test('Scheduled sync can use canonical failover without a browser cookie',async()=>{
 const calls=setup(null,standby);
 const settings={...env,CANONICAL_ENTRY:'true'};
 const url=canonical+'/api/weekly-fast-sync';
 const response=await worker.fetch(new Request(url,{method:'POST',headers:{Authorization:'Bearer '+'a'.repeat(64)},body:'{}'}),settings);
 assert.equal(response.status,200);
 assert.equal(await response.text(),'vistoria-tecnica-contingencia.onrender.com');
 assert.equal(calls.filter(x=>x[1]==='POST').length,1);
});
test('Scheduled sync denies missing token, browser origin and query parameters',async()=>{
 const calls=setup(primary,standby);
 const settings={...env,CANONICAL_ENTRY:'true'};
 const url=canonical+'/api/weekly-fast-sync',auth={Authorization:'Bearer '+'a'.repeat(64)};
 for(const [u,headers] of [[url,{}],[url,{...auth,Origin:canonical}],[url+'?x=1',auth]])assert.equal((await worker.fetch(new Request(u,{method:'POST',headers,body:'{}'}),settings)).status,403);
 assert.equal(calls.length,0);
});
test('Scheduled sync does not replay a request with uncertain outcome',async()=>{
 const calls=setup(primary,standby,true);
 const response=await worker.fetch(new Request(canonical+'/api/weekly-fast-sync',{method:'POST',headers:{Authorization:'Bearer '+'a'.repeat(64)},body:'{}'}),{...env,CANONICAL_ENTRY:'true'});
 assert.equal(response.status,503);
 assert.equal(calls.filter(x=>x[1]==='POST').length,1);
});

test('Approved pair rejects an outdated Vercel until its exact release is validated',async()=>{
 const v='a'.repeat(40),r='b'.repeat(40);
 const settings={...env,PRODUCTION_ENABLED:'true',APPROVED_RELEASES:JSON.stringify({vercel:v,render:r})};
 setup({...primary,revision:'c'.repeat(40)},{...standby,revision:r});
 assert.equal(await (await worker.fetch(get('/'),settings)).text(),new URL(env.RENDER_ORIGIN).hostname);
 setup({...primary,revision:v},{...standby,revision:r});
 assert.equal(await (await worker.fetch(get('/'),settings)).text(),new URL(env.VERCEL_ORIGIN).hostname);
});
test('Approved pair prevents failover to an old or unidentified Render',async()=>{
 const v='a'.repeat(40),r='b'.repeat(40),settings={...env,PRODUCTION_ENABLED:'true',APPROVED_RELEASES:JSON.stringify({vercel:v,render:r})};
 for(const revision of [undefined,'c'.repeat(40)]){
  const calls=setup(null,{...standby,revision});
  assert.equal((await worker.fetch(new Request(canonical+'/api/team',{method:'POST',body:'{}'}),settings)).status,503);
  assert.equal(calls.filter(([,method])=>method==='POST').length,0);
 }
 setup(null,{...standby,revision:r});
 assert.equal(await (await worker.fetch(get('/'),settings)).text(),new URL(env.RENDER_ORIGIN).hostname);
});
test('Configured release approval fails closed for invalid pins and unknown origins',async()=>{
 for(const raw of ['','not-json','{}',JSON.stringify({render:'bad'}),JSON.stringify({unknown:'a'.repeat(40)})]){
  const calls=setup(primary,standby);
  assert.equal((await worker.fetch(get('/'),{...env,PRODUCTION_ENABLED:'true',APPROVED_RELEASES:raw})).status,503);
  assert.equal(calls.filter(([url])=>!url.endsWith('/healthz')).length,0);
 }
});
test('Release approval does not reuse an earlier permissive readiness cache',async()=>{
 setup({...primary,revision:'a'.repeat(40)},{...standby,revision:'b'.repeat(40)});
 assert.equal((await worker.fetch(get('/'),{...env,PRODUCTION_ENABLED:'true'})).status,200);
 assert.equal((await worker.fetch(get('/'),{...env,PRODUCTION_ENABLED:'true',APPROVED_RELEASES:JSON.stringify({vercel:'c'.repeat(40),render:'d'.repeat(40)})})).status,503);
});


test('Rolling release permits only the two explicitly approved revisions on Railway',async()=>{
 const old='a'.repeat(40),next='b'.repeat(40),railway='https://vistoria-tecnica-production.up.railway.app';
 const settings={...env,PRODUCTION_ENABLED:'true',RAILWAY_ORIGIN:railway,APPROVED_RELEASES:JSON.stringify({railway:[old,next]})};
 for(const revision of [old,next,'c'.repeat(40),null]){
  clearReadinessCache();globalThis.fetch=async(url)=>{const u=new URL(url);if(u.pathname==='/healthz')return Response.json({...standby,mode:u.origin===env.VERCEL_ORIGIN?'production':'standby-operational',revision});return new Response(u.hostname);};
  const response=await worker.fetch(get('/'),settings);assert.equal(response.status,[old,next].includes(revision)?200:503);if(response.ok)assert.equal(await response.text(),new URL(railway).hostname);
 }
});
test('Invalid rolling approvals fail closed',async()=>{
 const a='a'.repeat(40),b='b'.repeat(40),c='c'.repeat(40);
 for(const pins of [[],[a,a],[a,b,c],[a,'bad']]){setup(primary,standby);const r=await worker.fetch(get('/'),{...env,PRODUCTION_ENABLED:'true',APPROVED_RELEASES:JSON.stringify({vercel:pins})});assert.equal(r.status,503);}
});
