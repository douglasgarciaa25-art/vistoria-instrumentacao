import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
const env={VERCEL_ORIGIN:'https://vistoria-instrumentacao.vercel.app',RENDER_ORIGIN:'https://vistoria-tecnica-contingencia.onrender.com',PRODUCTION_ENABLED:'false'};
const primary={ok:true,mode:'production',cloud:true};
const standby={ok:true,mode:'standby-operational',cloud:true,connections:{complete:true,database:true,drive:true,weekly:true}};
function setup(v,r,fail=false){const calls=[];globalThis.fetch=async(url,options)=>{const u=new URL(url);calls.push([u.href,options.method]);if(u.pathname==='/healthz'){const d=u.hostname.endsWith('vercel.app')?v:r;return d?Response.json(d):new Response('disabled',{status:402});}if(fail)throw Error('network');return new Response(u.hostname);};return calls;}
const get=path=>new Request('https://gateway.example'+path);
async function health(){const r=await worker.fetch(get('/healthz'),env);return [r.status,await r.json()];}
test('Vercel priority',async()=>{setup(primary,standby);assert.equal((await health())[1].active,'vercel');});
test('Render fallback after Vercel 402',async()=>{setup(null,standby);assert.equal((await health())[1].active,'render');});
test('Reject preview and partial shared connection',async()=>{setup(null,{...standby,mode:'migration-preview'});assert.equal((await health())[0],503);setup(null,{...standby,connections:{...standby.connections,weekly:false}});assert.equal((await health())[0],503);});
test('Return to Vercel after recovery',async()=>{setup(null,standby);assert.equal((await health())[1].active,'render');setup(primary,standby);assert.equal((await health())[1].active,'vercel');});
test('Production switch remains off',async()=>{const calls=setup(null,standby);assert.equal((await worker.fetch(get('/'),env)).status,503);assert.equal(calls.length,0);});
test('Never replay uncertain POST',async()=>{const calls=setup(primary,standby,true);const response=await worker.fetch(new Request('https://gateway.example/api/team',{method:'POST',body:'{}'}),{...env,PRODUCTION_ENABLED:'true'});assert.equal(response.status,503);assert.equal(calls.filter(x=>x[1]==='POST').length,1);});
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
