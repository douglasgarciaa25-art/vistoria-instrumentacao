import {gatewayOrigin} from './app-origin.mjs';
import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {dispatch,readiness} from './portable-api.mjs';
import {connectionStatus,checkConnections} from './production-preflight.mjs';
import {standbyOAuth} from './standby-drive.mjs';
import {execFileSync} from 'node:child_process';

// Standby runtime: operational APIs require successful read-only preflight.
execFileSync(process.execPath,['--test','portable-api.test.mjs'],{stdio:'ignore',timeout:15000});
function operational(){const s=connectionStatus();return readiness().enabled&&s.complete&&s.database===true&&s.drive===true&&s.weekly===true;}
const root=path.dirname(fileURLToPath(import.meta.url));
const files=new Set('index.html apontamento.html privacidade.html termos.html sobre.html sw.js technical-library.js photo-import-worker.js work-hours.js weekly-v2-core.js weekly-offline.js weekly-v2-ui.js background-sync.js point-identity.js point-trash.js management-tools.js voice-dictation.js trash-actions.js export-current.js point-actions.js pdf-import.js analysis-progress.js descritivo-core.js descritivo-guiado.js edit-saved.js workflow.js field-tools.js photo-markup.js photo-order.js enhancements.js layout.css cloud-dashboard.css layout.js google-drive-sync.js team-merge.mjs team-live.mjs history.js form-wizard.js scale-template-static.js scale-template-integrator.js scale-pptx.js pdf-export.js improvements.js pwa.js pdf-lib.min.js manifest.webmanifest vistoria-icon-192.png vistoria-icon-512.png vistoria-logo.svg vistoria-notification-icon.png vistoria-notification-icon-v2.png vistoria-notification-badge-v2.png PDF-LIB-LICENSE.md'.split(' '));
const assets=new Map([
 ['/pdf-preview-assets/5.4.624/engine.mjs','engine'],
 ['/pdf-preview-assets/5.4.624/worker.mjs','worker'],
 ['/pdf-preview-assets/5.4.624/license.txt','license'],
 ['/photo-codec/1.6.7/decoder.js','heic'],
 ['/photo-codec/1.6.7/worker-codec.mjs','heicWorker'],
 ['/photo-codec/1.6.7/license.txt','heicLicense']
]);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.md':'text/plain; charset=utf-8'};
const banner='<div style="position:sticky;top:0;z-index:999999;padding:12px;background:#fff3cd;color:#473300;text-align:center;font:600 14px sans-serif">AMBIENTE DE TESTE — NÃO INSIRA DADOS REAIS. Login e sincronização indisponíveis.</div>';
const server=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Strict-Transport-Security','max-age=31536000');
 res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
 res.setHeader('X-Robots-Tag','noindex, nofollow');
 res.setHeader('Cache-Control','no-store');
 try{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/acesso'){
   if(req.method!=='GET'&&req.method!=='HEAD'){res.statusCode=405;return res.end();}
   const primary='https://vistoria-instrumentacao.vercel.app';
   let available=false;
   try{const r=await fetch(primary+'/healthz',{redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Cache-Control':'no-cache'}});if(r.ok){const d=await r.json();available=d.ok===true&&d.mode==='production'&&d.cloud===true;}}catch{}
   if(available||operational()){res.statusCode=302;res.setHeader('Location',available?primary+'/':'/');res.setHeader('Referrer-Policy','no-referrer');return res.end();}
   res.statusCode=503;res.setHeader('Content-Type','text/plain; charset=utf-8');return res.end('Hospedagens ainda indisponíveis. Preserve seus registros locais e tente novamente.');
  }
  if(url.pathname==='/healthz'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({ok:true,mode:operational()?'standby-operational':'migration-preview',cloud:operational(),publicOrigin:gatewayOrigin()||process.env.VISTORIA_PUBLIC_ORIGIN||null,clientId:process.env.VISTORIA_GOOGLE_CLIENT_ID||null,apiConfigured:readiness().configured,connections:connectionStatus()}));}
  if(['/api/standby-drive-start','/api/standby-drive-callback'].includes(url.pathname))return await standbyOAuth(req,res,url);
  if(url.pathname.startsWith('/api/')){if(!operational()){res.statusCode=503;res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({error:'Aguardando confirmação das conexões compartilhadas'}));}return await dispatch(req,res,url);}
  if(!['GET','HEAD'].includes(req.method)){res.statusCode=405;return res.end();}
  if(assets.has(url.pathname)){
   req.query={asset:assets.get(url.pathname)};
   res.status=function(n){this.statusCode=n;return this;};
   const {default:handler}=await import('./api/pdf-preview-assets.mjs');
   return await handler(req,res);
  }
  const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
  if(!files.has(name)){res.statusCode=404;return res.end('Not found');}
  const file=path.join(root,name);
  const info=await stat(file);
  if(!info.isFile()){res.statusCode=404;return res.end();}
  res.setHeader('Content-Type',mime[path.extname(name)]||'application/octet-stream');
  if(name==='sw.js'){res.setHeader('Service-Worker-Allowed','/');const sw=await readFile(file,'utf8');const version=operational()?'standby-operational-v1':'standby-preview-v1';return res.end(req.method==='HEAD'?undefined:sw.replace(/const CACHE='([^']+)'/,(_,v)=>"const CACHE='"+v+'-'+version+"'"));}
  if(name.endsWith('.html')){
   const html=await readFile(file,'utf8');
   const notice=operational()?'<div style="padding:8px;text-align:center;background:#e5f2ff;color:#153e66;font:600 13px sans-serif">Servidor de contingência. Confira o estado da sincronização.</div>':banner;
   const body=html.replace(/<body\b[^>]*>/i,m=>m+notice);
   res.setHeader('Content-Security-Policy',operational()?"object-src 'none'; base-uri 'self'; frame-ancestors 'none'":"connect-src 'self'; form-action 'none'; frame-ancestors 'none'");
   return res.end(req.method==='HEAD'?undefined:body);
  }
  res.setHeader('Content-Length',String(info.size));
  if(req.method==='HEAD')return res.end();
  const stream=createReadStream(file);stream.on('error',()=>res.destroy());stream.pipe(res);
 }catch(e){if(!res.headersSent)res.statusCode=e?.code==='ENOENT'?404:500;if(!res.writableEnded)res.end('Indisponível');}
});
server.listen(Number(process.env.PORT||10000),'0.0.0.0',()=>{checkConnections().catch(()=>console.info('VISTORIA_PREFLIGHT failed'));});
