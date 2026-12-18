import test from 'node:test';
import assert from 'node:assert/strict';
import {createCipheriv,createHash,randomBytes} from 'node:crypto';
import handler from './api/personal-session.mjs';
test('sessão persistente: origem, expiração, bloqueio e identidade',async()=>{
 const original=globalThis.fetch;const key='vistoria_drive_client_secret',old=process.env[key];process.env[key]='test-secret';
 const dbKey='my_super_base_secrety_key133',oldDb=process.env[dbKey];process.env[dbKey]='test-only';
 const clientKey='VISTORIA_GOOGLE_CLIENT_ID',oldClient=process.env[clientKey];process.env[clientKey]='test-client';
 let status='approved',calls=0;
 globalThis.fetch=async(url)=>{calls++;if(String(url).includes('vistoria_members'))return Response.json([{google_subject:'test-sub',email:'test@example.invalid',status}]);if(String(url).includes('oauth2.googleapis.com/token'))return Response.json({access_token:'fake',expires_in:3600});throw Error('Unexpected request');};
 function cookie(exp){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',createHash('sha256').update('personal:test-secret').digest(),iv);const encrypted=Buffer.concat([c.update(JSON.stringify({sub:'test-sub',refresh:'fake',exp})),c.final()]);return 'vistoria_personal='+[iv,c.getAuthTag(),encrypted].map(b=>b.toString('base64url')).join('.');}
 async function invoke(cookie,origin='https://vistoria-instrumentacao.vercel.app'){let code,payload;await handler({method:'POST',headers:{cookie,origin}},{setHeader(){},status(s){code=s;return this},json(p){payload=p;return this}});return {code,payload};}
 try{assert.equal((await invoke(cookie(Date.now()+60000),'https://example.invalid')).code,403);assert.equal((await invoke(cookie(Date.now()-1))).code,401);assert.equal((await invoke(cookie(undefined))).code,401);assert.equal(calls,0);status='blocked';assert.equal((await invoke(cookie(Date.now()+60000))).code,403);status='approved';const result=await invoke(cookie(Date.now()+60000));assert.equal(result.code,200);assert.equal(result.payload.subject,'test-sub');}finally{globalThis.fetch=original;if(oldClient===undefined)delete process.env[clientKey];else process.env[clientKey]=oldClient;if(oldDb===undefined)delete process.env[dbKey];else process.env[dbKey]=oldDb;if(old===undefined)delete process.env[key];else process.env[key]=old;}
});


test('autorização pessoal automática funciona no Render, Vercel e gateway apenas para membros aprovados',async()=>{
 const {readFileSync}=await import('node:fs');
 const {runInNewContext}=await import('node:vm');
 const source=readFileSync(new URL('./google-drive-sync.js',import.meta.url),'utf8');
 const start=source.indexOf('  async function tryAutomaticPersistence(){');
 const end=source.indexOf('  async function enablePersistent(){',start);
 assert.ok(start>=0&&end>start);
 for(const origin of ['https://vistoria-tecnica-contingencia.onrender.com','https://vistoria-instrumentacao.vercel.app','https://vistoria-instrumentacao.douglasgarciaa25.workers.dev']){
  const flags=new Map();let approved=false,calls=0;
  const context={location:{origin},PERSISTENCE_ATTEMPT_KEY:'attempt',sessionStorage:{getItem:k=>flags.get(k),setItem:(k,v)=>flags.set(k,v)},teamRequest:async()=>({member:{status:approved?'approved':'pending'}}),enablePersistent:async()=>{calls++;return true;}};
  const attempt=runInNewContext(source.slice(start,end)+'\ntryAutomaticPersistence',context);
  assert.equal(await attempt(),false);assert.equal(calls,0);
  approved=true;assert.equal(await attempt(),true);assert.equal(calls,1);
  assert.equal(await attempt(),false);assert.equal(calls,1);
 }
});

test('reconexão tolera a espera do gateway e preserva a conta em falhas transitórias',async()=>{
 const {readFileSync}=await import('node:fs');
 const {runInNewContext}=await import('node:vm');
 const source=readFileSync(new URL('./google-drive-sync.js',import.meta.url),'utf8');
 const start=source.indexOf('  function personalSessionRejection(');
 const end=source.indexOf('  async function ensureGoogleSession(',start);
 assert.ok(start>=0&&end>start);
 let timeout=0,forgot=0,consent=false;
 const button={};
 const context={appUpdatePriority:false,validToken:()=>false,sessionCheck:null,sessionWanted:()=>true,connecting:false,navigator:{onLine:true},sessionRetryAt:0,sessionGeneration:0,sessionNeedsConsent:false,enabled:false,sessionMessage(){},$:()=>button,sessionIndicator(){},display(){},rememberWeeklySubject(){forgot++},AbortSignal:{timeout(ms){timeout=ms;return undefined}},fetch:async()=>({ok:false,status:503,json:async()=>({})})};
 const restore=runInNewContext(source.slice(start,end)+'\nrestoreSession',context);
 assert.equal(await restore(),false);
 assert.equal(timeout,85000);
 assert.equal(forgot,0);
 assert.equal(context.sessionNeedsConsent,false);
 assert.equal(context.sessionCheck,null);
 assert.equal(button.textContent,'Google — tentando reconectar');
 assert.ok(context.sessionRetryAt>Date.now());
 for(const status of [401,403,429,502,503,504]){
  context.fetch=async()=>({ok:false,status,json:async()=>({})});
  assert.equal(await restore({force:true}),false);
  assert.equal(context.sessionNeedsConsent,false);assert.equal(forgot,0);
 }
 context.fetch=async()=>({ok:false,status:403,json:async()=>({code:'ORIGIN_INVALID',error:'Origem inválida'})});
 assert.equal(await restore({force:true}),false);assert.equal(context.sessionNeedsConsent,false);assert.equal(forgot,0);
 context.fetch=async()=>({ok:false,status:401,json:async()=>({code:'SESSION_MISSING',error:'Sessão não disponível'})});
 assert.equal(await restore({force:true}),false);
 assert.equal(context.sessionNeedsConsent,true);
 assert.equal(forgot,1);
 assert.equal(button.textContent,'Reconectar Google');
 const manual=source.slice(source.indexOf('  async function startConnection()'),start);
 assert.ok(manual.includes('if(sessionWanted()&&!sessionNeedsConsent){await restoreSession({force:true});return;}'));
});


test('verificação Google diferencia token inválido de indisponibilidade e mantém autorização estrita',async()=>{
 const {googleIdentity}=await import('./team-auth.mjs');
 const original=globalThis.fetch,old=process.env.VISTORIA_GOOGLE_CLIENT_ID;
 process.env.VISTORIA_GOOGLE_CLIENT_ID='test-client';
 const req={headers:{authorization:'Bearer fake'}};
 try{
  for(const status of [408,425,429,500,502,503,504]){
   globalThis.fetch=async()=>Response.json({}, {status});
   await assert.rejects(googleIdentity(req),e=>e.status===503);
  }
  globalThis.fetch=async()=>Response.json({}, {status:401});assert.equal(await googleIdentity(req),null);
  globalThis.fetch=async()=>Response.json({aud:'wrong',email_verified:true,sub:'tech',email:'tech@example.invalid'});assert.equal(await googleIdentity(req),null);
  globalThis.fetch=async()=>Response.json({aud:'test-client',email_verified:true,sub:'tech',email:'tech@example.invalid'});assert.equal((await googleIdentity(req)).subject,'tech');
 }finally{globalThis.fetch=original;if(old===undefined)delete process.env.VISTORIA_GOOGLE_CLIENT_ID;else process.env.VISTORIA_GOOGLE_CLIENT_ID=old;}
});

test('fila de biblioteca permanece intacta durante 401/403 genéricos, falhas de rede e resposta incompleta',async()=>{
 const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm');
 const source=readFileSync(new URL('./sw.js',import.meta.url),'utf8');
 const state={subject:'tech',generation:'g',expires:Date.now()+100000};
 let cleared=0,status=401,data={};
 const context={LIB_BG_KEY:'state',libBgSame:()=>true,libBgRead:async()=>state,libBgWrite:async()=>{cleared++},AbortSignal,fetch:async()=>Response.json(data,{status})};
 const run=runInNewContext(source.slice(source.indexOf('async function libBgSession('),source.indexOf('async function libBgWindows('))+';({libBgSession,libBgRequest})',context);
 for(const code of [401,403,429,503,200]){status=code;await assert.rejects(run.libBgSession(state),/temporariamente/);assert.equal(cleared,0);}
 status=403;data={code:'MEMBER_NOT_APPROVED'};assert.equal(await run.libBgSession(state),null);assert.equal(cleared,1);
 status=200;data={subject:'other',access_token:'fake'};assert.equal(await run.libBgSession(state),null);assert.equal(cleared,2);
 status=200;data={subject:'tech',access_token:'fake'};assert.equal((await run.libBgSession(state)).subject,'tech');
 context.fetch=async(url)=>String(url).includes('personal-session')?Response.json(data):Response.json({error:'indisponível'},{status:403});
 await assert.rejects(run.libBgRequest(state),/fila preservada/);assert.equal(cleared,2);
});
test('uma falha de autenticação em apontamento não elimina o técnico offline nem repete a mutação',async()=>{
 const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm');
 const source=readFileSync(new URL('./google-drive-sync.js',import.meta.url),'utf8');
 const start=source.indexOf('  async function weeklyRequest('),end=source.indexOf('  // Busca de OS exata',start);
 let renew=0,writes=0;
 const ctx={ensureGoogleSession:async()=>{},accessToken:'token',sessionGeneration:0,AbortSignal,rememberWeeklySubject:()=>{throw Error('Identidade não deve ser apagada')},recoverGoogleAuthorization:()=>renew++,fetch:async()=>{writes++;return Response.json({error:'Entre com sua conta Google aprovada.'},{status:403});}};
 const request=runInNewContext(source.slice(start,end)+';weeklyRequest',ctx);
 await assert.rejects(request('POST','2026-12-14',{action:'direct-log'}),e=>e.status===403);
 assert.equal(renew,1);assert.equal(writes,1);
});

test('renovação não troca conta em resposta atrasada nem em recusa de uma permissão específica',async()=>{
 const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm');
 const src=readFileSync(new URL('./google-drive-sync.js',import.meta.url),'utf8');
 const ctx={accessToken:'active',expiresAt:1000,enabled:true,sessionWanted:()=>true,sessionNeedsConsent:false,restoreSession:async()=>{ctx.renewed++},renewed:0};
 const renew=runInNewContext(src.slice(src.indexOf('  function recoverGoogleAuthorization('),src.indexOf('  async function restoreSession('))+';recoverGoogleAuthorization',ctx);
 renew('outdated',401);renew('active',403,'Área disponível apenas para consulta.');renew('active',403,'Conta do apontamento local diferente da sessão atual.');
 assert.equal(ctx.renewed,0);assert.equal(ctx.accessToken,'active');
 renew('active',403,'Entre com sua conta Google aprovada.');assert.equal(ctx.renewed,1);assert.equal(ctx.accessToken,'');
});
