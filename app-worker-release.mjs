import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

// Fingerprint the exact public offline shell, not a manually incremented number
// or provider-specific commit. Identical source files give identical releases.
export async function buildAppWorker(root,{variant=''}={}){
 const source=await readFile(join(root,'sw.js'),'utf8');
 const filesLine=source.match(/^const FILES=\[(.*)\];$/m);
 if(!filesLine)throw Error('Manifesto offline ausente');
 const files=[...new Set([...filesLine[1].matchAll(/'([^']+)'/g)].map(m=>m[1]).filter(p=>p!=='/'))].sort();
 if(!files.includes('/index.html')||!files.length)throw Error('Manifesto offline inválido');
 const hash=createHash('sha256');
 hash.update(source);
 for(const file of files){
  if(!/^\/[A-Za-z0-9_.-]+$/.test(file))throw Error('Arquivo offline inválido');
  const bytes=await readFile(join(root,file.slice(1)));
  hash.update('\0'+file+'\0'+bytes.length+'\0');hash.update(bytes);
 }
 const revision=hash.digest('hex').slice(0,16);
 const suffix='-build-'+revision+(variant?'-'+variant:'');
 const worker=source.replace(/^const CACHE='([^']+)';/m,(_,name)=>"const CACHE='"+name+suffix+"';");
 if(worker===source)throw Error('Identificador de cache ausente');
 return {worker,revision};
}
const snapshots=new Map();
export function appWorkerSnapshot(root,variant=''){
 const key=root+'|'+variant;
 if(!snapshots.has(key)){
  const pending=buildAppWorker(root,{variant}).catch(error=>{snapshots.delete(key);throw error;});
  snapshots.set(key,pending);
 }
 return snapshots.get(key);
}
export async function serveAppWorker(req,res,root,variant=''){
 res.setHeader('Cache-Control','no-store, max-age=0');
 res.setHeader('Service-Worker-Allowed','/');
 res.setHeader('Content-Type','application/javascript; charset=utf-8');
 if(!['GET','HEAD'].includes(req.method)){res.statusCode=405;res.setHeader('Allow','GET, HEAD');return res.end();}
 try{const {worker,revision}=await appWorkerSnapshot(root,variant);res.setHeader('X-Vistoria-Build',revision);res.statusCode=200;return res.end(req.method==='HEAD'?undefined:worker);}
 catch{res.statusCode=503;return res.end(req.method==='HEAD'?undefined:'// Não foi possível preparar a versão offline.');}
}
