import {timingSafeEqual} from 'node:crypto';
import {syncFinalizedPdfShortcuts} from '../finalized-pdf-index.mjs';
export const config={maxDuration:60};
export function authorizedFinalizedCron(req,secret){if(req.method!=='GET'||typeof secret!=='string'||secret.length<32)return false;const a=Buffer.from(String(req.headers?.authorization||'')),b=Buffer.from('Bearer '+secret);return a.length===b.length&&timingSafeEqual(a,b);}
export function createFinalizedHandler({sync=syncFinalizedPdfShortcuts,secret=process.env.CRON_SECRET}={}){return async(req,res)=>{res.setHeader('Cache-Control','no-store');if(!authorizedFinalizedCron(req,secret))return res.status(403).json({error:'Acesso não autorizado'});try{return res.status(200).json(await sync());}catch{return res.status(503).json({error:'Índice de PDFs pendente. Nenhuma vistoria foi alterada.'});}};}
export default createFinalizedHandler();
