import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hostedRevision,readiness,matchRoute,dispatch} from './portable-api.mjs';
test('disabled without explicit configuration',()=>{assert.equal(readiness({VISTORIA_API_ENABLED:'true'}).enabled,false);});
test('requires deliberate activation',()=>{
 const env={VISTORIA_PUBLIC_ORIGIN:'https://example.com',VISTORIA_GOOGLE_CLIENT_ID:'fake',SUPABASE_SECRET_KEY:'fake',VISTORIA_DRIVE_CLIENT_SECRET:'fake',VISTORIA_GOOGLE_ALLOWED_EMAILS:'fake'};
 assert.equal(readiness(env).configured,true);
 assert.equal(readiness(env).enabled,false);
 assert.equal(readiness({...env,VISTORIA_API_ENABLED:'true'}).enabled,true);
});
test('rewrites cannot be overridden with query parameters',()=>{
 const route=matchRoute(new URL('https://example.com/api/weekly-fast-sync?fast=0'));
 assert.equal(route.module,'./api/weekly-v2.mjs');assert.equal(route.query.fast,'1');
});
test('rejects duplicate query keys and arbitrary files',()=>{
 assert.equal(matchRoute(new URL('https://example.com/api/team?x=1&x=2')),null);
 assert.equal(matchRoute(new URL('https://example.com/api/../team-auth.mjs')),null);
});

test('standby cannot run duplicate scheduler through aliases',async()=>{
 const env={VISTORIA_PUBLIC_ORIGIN:'https://example.com',VISTORIA_GOOGLE_CLIENT_ID:'fake',SUPABASE_SECRET_KEY:'fake',VISTORIA_DRIVE_CLIENT_SECRET:'fake',VISTORIA_GOOGLE_ALLOWED_EMAILS:'fake',VISTORIA_API_ENABLED:'true',VISTORIA_SCHEDULER_ENABLED:'false'};
 for(const path of ['/api/team-push?retry=1','/api/team-events?push=1&retry=1','/api/team-trash-retention','/api/finalized-pdf-index']){
  let status,body;const res={setHeader(){},set statusCode(v){status=v},end(v){body=v}};
  await dispatch({method:'GET',headers:{}},res,new URL('https://example.com'+path),env,()=>{throw Error('scheduler must not load')});
  assert.equal(status,503);assert.match(body,/Agendador desativado/);
 }
});

test('Only the configured gateway and native origin share browser authorization',async()=>{
 const {allowedOrigin,gatewayOrigin}=await import('./app-origin.mjs');
 const canonical='https://vistoria-instrumentacao.douglasgarciaa25.workers.dev';
 const native='https://vistoria-tecnica-contingencia.onrender.com';
 const env={VISTORIA_PUBLIC_ORIGIN:native,VISTORIA_CANONICAL_ORIGIN:canonical};
 assert.equal(gatewayOrigin(env),canonical);
 assert.equal(allowedOrigin(native,env),true);
 assert.equal(allowedOrigin(canonical,env),true);
 assert.equal(allowedOrigin(canonical,{VISTORIA_PUBLIC_ORIGIN:native}),false);
 assert.equal(allowedOrigin('https://foreign.example',{...env,VISTORIA_CANONICAL_ORIGIN:'https://foreign.example'}),false);
 assert.equal(allowedOrigin(null,env),false);
});

test('rotinas comuns funcionam no runtime de contingência sem gravações de teste',async()=>{
 const {maintenanceSlot,runMaintenance}=await import('./api/weekly-fast-sync.mjs');
 const now=new Date('2026-12-16T13:01:00Z');
 assert.equal(maintenanceSlot(now),'reports');
 assert.equal(maintenanceSlot(new Date('2026-12-16T02:01:00Z')),null);
 assert.equal(maintenanceSlot(new Date('2026-12-16T11:05:00Z')),'pdf');
 const out=await runMaintenance({started:1,clock:()=>1,now,db:async()=>{throw Error('unexpected database')},report:async()=>({sent:2})});
 assert.deepEqual(out,{task:'reports',state:'ok',sent:2});
});

test('retenção de lixeira está disponível na contingência sem excluir dados de teste',async()=>{
 const {maintenanceSlot,runMaintenance}=await import('./api/weekly-fast-sync.mjs');
 const now=new Date('2026-12-19T06:10:00Z');
 assert.equal(maintenanceSlot(now),'trash');
 const db=async()=>{throw Error('no real DB')};
 const result=await runMaintenance({db,started:1,clock:()=>1,now,trash:async opts=>{assert.equal(opts.db,db);return {expired:0,deleted:0,failed:0}}});
 assert.deepEqual(result,{task:'trash',state:'ok',expired:0,deleted:0,failed:0});
});


test('hosted revision accepts a native Railway or Render commit and fails closed otherwise',()=>{
 const same='a'.repeat(40),other='b'.repeat(40);
 for(const env of [{RAILWAY_GIT_COMMIT_SHA:same},{RENDER_GIT_COMMIT:same},{RENDER_GIT_COMMIT:same,RAILWAY_GIT_COMMIT_SHA:same}])assert.equal(hostedRevision(env),same);
 for(const env of [{},{RAILWAY_GIT_COMMIT_SHA:'short'},{RENDER_GIT_COMMIT:same,RAILWAY_GIT_COMMIT_SHA:other},{RENDER_GIT_COMMIT:'bad',RAILWAY_GIT_COMMIT_SHA:same}])assert.equal(hostedRevision(env),null);
});
