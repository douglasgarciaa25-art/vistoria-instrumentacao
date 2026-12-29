import {reportNoticePoints,profileCurrentNotices} from '../professional-current-notices.mjs';
import {radarReportCounts,aggregateRadar,canReadMaintenanceRadar,radarSimilarPoints,radarSimilarGroups,radarOpenPoints,radarPriorities,radarEquipmentPoints,radarEquipment} from '../maintenance-radar-core.mjs';
import {createHash} from 'node:crypto';
import {drainPush} from '../vistoria-push-server.mjs';
import {notifyLeaderCriticalReport} from '../leader-notices-server.mjs';
import {approvedMember,teamDb} from '../team-auth.mjs';
import {pointChanges} from '../point-audit-core.mjs';
import {applyReportDelta,canonicalReport} from '../team-merge.mjs';
import {parseTeamOsQuery,parseTeamOsBatch,scanTeamOsPage} from '../team-os-search.mjs';
import {createPrivateReport,readPrivateReport,readReportReceipt} from '../team-drive.mjs';
// Resumo da revisão excluída, sem transferir fotos nem o documento completo.
export async function trashSummary(row,{db=teamDb,read=readPrivateReport}={}){
 const clean=(v,n=180)=>typeof v==='string'?v.trim().slice(0,n):'';
 const result={report_id:row.report_id,revision:row.revision,title:'',number:'',tags:[],point_count:null,deleted_by:null};
 const id=encodeURIComponent(row.report_id);
 const [doc,audit]=await Promise.allSettled([
  row.drive_file_id?read(row.drive_file_id,{withPhotos:false}):Promise.resolve(null),
  db('vistoria_audit?report_id=eq.'+id+'&action=eq.delete&revision=eq.'+encodeURIComponent(row.revision)+'&select=actor_name,actor_subject&order=occurred_at.desc&limit=1')
 ]);
 if(doc.status==='fulfilled'&&doc.value){
  const d=doc.value;
  result.title=clean(d.meta?.title);result.number=clean(d.meta?.number,100);
  const points=Array.isArray(d.records)?d.records:[];
  const removed=Array.isArray(d.deletedPoints)?d.deletedPoints.map(x=>x?.point):[];
  result.tags=[...new Set([...points,...removed].map(p=>clean(p?.tag,80)).filter(Boolean))].slice(0,20);
  result.work_orders=[...new Set([d.meta?.workOrder,d.pending?.fields?.pointWorkOrder,...points.map(p=>p?.pointWorkOrder),...removed.map(p=>p?.pointWorkOrder)].map(v=>clean(v,100)).filter(Boolean))];
  result.inspection_date=clean(d.meta?.date,10);
  if(d.pending?.fields?.tag&&!result.tags.includes(d.pending.fields.tag))result.tags.push(clean(d.pending.fields.tag,80));
  result.point_count=points.length;
 }
 if(audit.status==='fulfilled'&&audit.value?.[0]){
  const event=audit.value[0];
  result.deleted_by=clean(event.actor_name)||null;
  if(!result.deleted_by&&event.actor_subject){
   try{const members=await db('vistoria_members?google_subject=eq.'+encodeURIComponent(event.actor_subject)+'&select=email&limit=1');result.deleted_by=clean(members?.[0]?.email)||null;}catch{}
  }
 }
 result.partial=doc.status==='rejected'||audit.status==='rejected'||!result.deleted_by;
 return result;
}
export async function adminPurgeSelection(member,body,db=teamDb){
 if(member?.status!=='approved'||member.role!=='admin')return {status:403,body:{error:'Exclusão definitiva reservada ao administrador.'}};
 const items=body?.items;
 if(body?.confirm!=='EXCLUIR'||!Array.isArray(items)||items.length<1||items.length>500||items.some(x=>typeof x?.report_id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(x.report_id)||!Number.isSafeInteger(x.revision)||x.revision<1)||new Set(items.map(x=>x.report_id)).size!==items.length)return {status:400,body:{error:'Confirme a seleção da lixeira.'}};
 try{
  const count=await db('rpc/vistoria_admin_purge_trash',{method:'POST',body:JSON.stringify({p_actor_subject:member.google_subject,p_items:items.map(({report_id,revision})=>({report_id,revision}))})});
  if(count!==items.length)throw Error('Seleção não confirmada');
  return {status:200,body:{ok:true,count,cleanup:'pending'}};
 }catch{return {status:409,body:{error:'Lixeira alterada ou exclusão não confirmada. Sincronize e confira a seleção.'}};}
}
// Historical rates come from actual immutable report revisions, not audit-event counts.
const trendAreaName=v=>String(v||'').normalize('NFC').trim().replace(/\s+/g,' ').slice(0,80);
const trendAreaKey=v=>trendAreaName(v).toLocaleLowerCase('pt-BR');
export function trendReportCounts(doc){
 if(!doc||!Array.isArray(doc.records))throw Error('Revisão sem pontos');
 const names=[...new Set(doc.records.map(p=>trendAreaKey(p?.area)).filter(Boolean))];
 const area=trendAreaKey(doc.meta?.reportArea)||(names.length===1?names[0]:'');
 return {area,total:doc.records.length,done:doc.records.filter(p=>['Corrigido','Sem pendência'].includes(p?.status)).length};
}
export function trendDayPlans(index,audit,days){
 const byId=new Map();for(const e of audit){if(!byId.has(e.report_id))byId.set(e.report_id,[]);byId.get(e.report_id).push(e);}
 for(const list of byId.values())list.sort((a,b)=>Number(b.revision)-Number(a.revision)||Number(b.id)-Number(a.id));
 return days.map((day,i)=>{
  const current=i===days.length-1,cutoff=Date.parse(day+'T00:00:00-03:00')+86400000;
  const entries=[];
  for(const row of index){
   if(row.deleted_at||row.purged_at)continue;
   if(current){entries.push(row.drive_file_id||null);continue;}
   const e=(byId.get(row.report_id)||[]).find(x=>Date.parse(x.occurred_at)<cutoff);
   if(e&&e.action!=='delete')entries.push(e.drive_file_id||null);
   else if(!e&&Date.parse(row.updated_at)<cutoff)entries.push(null);
  }
  return {day,entries};
 });
}
export function trendAggregate(plan,counts){
 const scopes=new Map([['all',{scope:'all',total:0,done:0}]]);let missing=0;
 for(const id of plan.entries){
  const c=id&&counts.get(id);if(!c){missing++;continue;}
  const key='area:'+c.area;
  if(!scopes.has(key))scopes.set(key,{scope:key,total:0,done:0});
  for(const k of ['all',key]){const s=scopes.get(k);s.total+=c.total;s.done+=c.done;}
 }
 return {day:plan.day,missing,reports:plan.entries.length,scopes:[...scopes.values()].map(s=>({...s,rate:!missing&&s.total?Math.round(100*s.done/s.total):null}))};
}
const trendRevisionCache=new Map();let trendCache=null,trendPending=null;
async function readTrendPages(path,limit){
 const rows=[];for(let offset=0;offset<limit;offset+=500){const page=await teamDb(path+'&limit=500&offset='+offset);if(!Array.isArray(page))throw Error('Histórico inválido');rows.push(...page);if(page.length<500)return rows;}throw Error('Histórico excede limite de consulta');
}
const PROFILE_INDEX_QUERY='vistoria_report_index?deleted_at=is.null&purged_at=is.null&select=report_id,drive_file_id,updated_at,owner_subject,revision&order=report_id.asc';
async function buildTeamTrend(){
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const days=Array.from({length:7},(_,i)=>new Date(Date.parse(day+'T12:00:00Z')-(6-i)*86400000).toISOString().slice(0,10));
 const index=await readTrendPages(PROFILE_INDEX_QUERY,2000);
 const audit=await readTrendPages('vistoria_audit?select=id,report_id,action,revision,occurred_at,drive_file_id&order=id.asc',10000);
 const plans=trendDayPlans(index,audit,days),ids=[...new Set(plans.flatMap(p=>p.entries).filter(Boolean))];
 if(ids.length>200)throw Error('Histórico excede limite de versões');
 const counts=new Map();let cursor=0;
 const load=async id=>{try{let c=trendRevisionCache.get(id);if(!c){const doc=await readPrivateReport(id,{withPhotos:false});c={...trendReportCounts(doc),radar:radarReportCounts(doc),similar:radarSimilarPoints(doc),openPoints:radarOpenPoints(doc),equipmentPoints:radarEquipmentPoints(doc),noticePoints:reportNoticePoints(doc)};trendRevisionCache.set(id,c);if(trendRevisionCache.size>1000)trendRevisionCache.delete(trendRevisionCache.keys().next().value);}counts.set(id,c);}catch(e){console.warn('[trend] revisão indisponível',String(e?.message||'Falha de leitura').slice(0,100));}};
 // Establish the central Drive token before concurrent downloads to avoid parallel refreshes.
 if(ids.length){await load(ids[0]);cursor=1;}
 await Promise.all(Array.from({length:Math.min(8,ids.length)},async()=>{while(cursor<ids.length)await load(ids[cursor++]);}));
 const profileRows=index.flatMap(row=>(counts.get(row.drive_file_id)?.noticePoints||[]).map(p=>({...p,report_id:row.report_id,owner_subject:row.owner_subject})));
 const profileComplete=index.every(row=>Array.isArray(counts.get(row.drive_file_id)?.noticePoints));
 return {profileRows,profileIndex:index,profileComplete,days:plans.map(p=>trendAggregate(p,counts)),radar:{...aggregateRadar(plans.at(-1),counts),similar:radarSimilarGroups(plans.at(-1),counts,day),priorities:radarPriorities(plans.at(-1),counts,day),reliability:radarEquipment(plans.at(-1),counts,Object.fromEntries(index.filter(r=>r.drive_file_id).map(r=>[r.drive_file_id,r.report_id])))},scope:'active-team-reports',generated_at:new Date().toISOString()};
}
async function teamTrend(){
 if(trendCache&&Date.now()-trendCache.at<60000)return trendCache.data;
 if(!trendPending)trendPending=buildTeamTrend().then(data=>{trendCache={at:Date.now(),data};return data;}).finally(()=>{trendPending=null;});
 return trendPending;
}
// Revisões do Drive são imutáveis. Reutilizar os bytes de um único relatório grande
// por instância reduz releituras das mesmas fotos durante o download segmentado.
let largeDownload=null;
async function readDownloadBytes(fileId,partRequested){
 const now=Date.now();
 if(partRequested&&largeDownload?.fileId===fileId&&largeDownload.expires>now){
  largeDownload.expires=now+120000;return largeDownload.value;
 }
 const document=await readPrivateReport(fileId);
 const bytes=Buffer.from(JSON.stringify(document),'utf8');
 const value={document,bytes,content_sha256:createHash('sha256').update(bytes).digest('hex')};
 if(bytes.length>3000000&&bytes.length<=60000000)largeDownload={fileId,expires:now+120000,value:{bytes,content_sha256:value.content_sha256}};
 return value;
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 const reply=(s,b)=>res.status(s).json(b);
 try{
 const m=await approvedMember(req);
 if(!m)return reply(403,{error:'Acesso não aprovado'});
 if(req.method==='GET'&&req.query?.profileNotices==='1'){
  const subject=m.google_subject,scope='vistoria_members?google_subject=eq.'+encodeURIComponent(subject)+'&status=eq.approved&select=google_subject,status,professional_profile';
  const unavailable=()=>reply(200,{subject,available:false,items:[],complete:false});
  const initial=(await teamDb(scope))?.[0];if(!initial?.professional_profile)return reply(200,{subject,available:true,items:[],complete:true,configured:false});
  const data=await teamTrend();
  const [current,index]=await Promise.all([teamDb(scope),readTrendPages(PROFILE_INDEX_QUERY,2000)]);
  if(current?.length!==1||JSON.stringify(initial)!==JSON.stringify(current[0])||JSON.stringify(index)!==JSON.stringify(data.profileIndex))return unavailable();
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  return reply(200,{subject,available:true,configured:true,complete:data.profileComplete,items:profileCurrentNotices(current[0],current[0].professional_profile,data.profileRows,day,{complete:data.profileComplete}),generated_at:data.generated_at});
 }
 if(req.method==='GET'&&req.query?.radar==='1'){
  if(!canReadMaintenanceRadar(m))return reply(403,{error:'Radar gerencial reservado ao administrador.'});
  const data=await teamTrend();
  const currentMember=await approvedMember(req);
  if(currentMember?.google_subject!==m.google_subject||!canReadMaintenanceRadar(currentMember))return reply(403,{error:'Acesso não aprovado'});
  return reply(200,{subject:m.google_subject,...data.radar,generated_at:data.generated_at});
 }
 if(req.method==='GET'&&req.query?.trend==='1'){try{const data=await teamTrend();console.info('[trend] consulta concluída',data.days.map(d=>({day:d.day,reports:d.reports,missing:d.missing})));const {radar,profileRows,profileIndex,profileComplete,...trend}=data;return reply(200,trend);}catch(e){console.warn('[trend] consulta falhou',String(e?.message||'Falha histórica').slice(0,160));return reply(503,{error:'Histórico temporariamente indisponível'});}}
 if(req.method==='POST'&&req.body?.action==='admin-purge-trash'){const result=await adminPurgeSelection(m,req.body);return reply(result.status,result.body);}
 const id=String(req.query?.id||req.body?.id||'');
 const valid=/^[a-zA-Z0-9_-]{1,100}$/.test(id);
 const base='vistoria_report_index';
 if(req.method==='GET'&&!id){
 if(req.query?.os!==undefined||req.query?.['os-list']!==undefined){
  let args;
  try{args=req.query?.['os-list']!==undefined?parseTeamOsBatch(req.query['os-list'],Number(req.query.offset??0)):parseTeamOsQuery(req.query.os,req.query.match==='exact'?'exact':req.query.match===undefined||req.query.match==='partial'?'partial':'invalid',Number(req.query.offset??0));}
  catch(e){return reply(400,{error:e.message});}
  // Páginas pequenas: evita varredura ilimitada e consulta somente arquivos já visíveis à equipe aprovada.
  const rows=await teamDb(base+'?deleted_at=is.null&select=report_id,drive_file_id,revision&order=report_id.asc&limit=20&offset='+args.offset);
  const {matches,truncated}=await scanTeamOsPage(rows,args,file=>readPrivateReport(file,{withPhotos:false}));
  return reply(200,{matches,truncated,scanned:rows.length,next_offset:rows.length===20?args.offset+rows.length:null});
 }
 if(req.query?.technician!==undefined){
 const term=String(req.query.technician||'').normalize('NFC').trim();
 if(term.length<3||term.length>80||/[\x00-\x1f*(),]/.test(term))return reply(400,{error:'Informe ao menos 3 letras do nome cadastrado'});
 const query='vistoria_point_audit?actor_name=ilike.'+encodeURIComponent('*'+term+'*')+'&action=eq.completed&select=report_id,point_id,tag_snapshot,work_order_snapshot,actor_name,occurred_at&order=occurred_at.desc&limit=100';
 return reply(200,{matches:await teamDb(query)});
 }
 const trashState=req.query?.['trash-state']==='1';
 if(trashState)return reply(200,{reports:await teamDb(base+'?deleted_at=not.is.null&select=report_id,revision,deleted_at,purged_at,purge_completed_at&order=report_id.asc')});
 const trash=req.query?.trash==='1';

 return reply(200,{reports:await teamDb(base+'?deleted_at='+ (trash?'not.is.null':'is.null')+'&purged_at=is.null&select=report_id,owner_subject,revision,updated_at,deleted_at&order=updated_at.desc')});
 }
 if(!valid)return reply(400,{error:'Identificador inválido'});
 const filter=base+'?report_id=eq.'+encodeURIComponent(id);
 const old=(await teamDb(filter))[0];
 if(req.method==='GET'){
 if(req.query?.state==='1')return old?reply(200,{report_id:id,revision:old.revision,...(old.updated_at?{updated_at:old.updated_at}:{}),deleted_at:old.deleted_at||null,...(old.purged_at?{purged_at:old.purged_at,purge_completed_at:old.purge_completed_at||null}:{})}):reply(404,{error:'Vistoria não encontrada'});
 if(old?.purged_at)return reply(410,{error:'Prazo de 30 dias encerrado'});
 if(req.query?.['trash-details']==='1'){
  if(!old?.deleted_at)return reply(404,{error:'Vistoria não está na lixeira'});
  const summary=await trashSummary(old);
  const latest=(await teamDb(filter))[0];
  if(!latest?.deleted_at||latest.purged_at||latest.revision!==old.revision)return reply(409,{error:'Estado da lixeira alterado'});
  return reply(200,summary);
 }
 if(!old||(old.deleted_at&&!(req.query?.history==='1')))return reply(404,{error:'Vistoria não encontrada'});
 if(req.query?.history==='1'){const history=await teamDb('vistoria_audit?report_id=eq.'+encodeURIComponent(id)+'&select=action,revision,occurred_at,actor_subject,actor_name,drive_file_id&order=occurred_at.desc');const pointHistory=await teamDb('vistoria_point_audit?report_id=eq.'+encodeURIComponent(id)+'&select=point_id,action,revision,occurred_at,actor_subject,actor_name,tag_snapshot,work_order_snapshot,previous_status,current_status&order=occurred_at.desc&limit=500');const members=await teamDb('vistoria_members?select=google_subject,email');const names=new Map(members.map(v=>[v.google_subject,v.email]));return reply(200,{history:history.map(({drive_file_id,...event})=>({...event,actor_email:names.get(event.actor_subject)||null,available:!!drive_file_id})),pointHistory:pointHistory.map(event=>({...event,actor_email:names.get(event.actor_subject)||null}))});}
 let fileId=old.drive_file_id;let selectedRevision=old.revision;
 if(req.query?.version){const version=String(req.query.version);if(!/^\d{1,12}$/.test(version))return reply(400,{error:'Revisão inválida'});const requested=Number(version);if(requested===old.revision&&old.drive_file_id){fileId=old.drive_file_id;}else{const events=await teamDb('vistoria_audit?report_id=eq.'+encodeURIComponent(id)+'&revision=eq.'+version+'&select=drive_file_id');const file=events.find(e=>e.drive_file_id)?.drive_file_id;if(!file)return reply(404,{error:'Conteúdo desta revisão não está indexado'});fileId=file;}selectedRevision=requested;}
 if(req.query?.receipt==='1'){
  const receipt=await readReportReceipt(fileId);
  if(!receipt)return reply(404,{error:'Recibo de conteúdo indisponível'});
  const latest=(await teamDb(filter))[0];
  if(!latest||latest.deleted_at||latest.purged_at||latest.revision!==old.revision)return reply(409,{error:'Revisão alterada durante confirmação'});
  return reply(200,{report_id:id,revision:selectedRevision,...receipt});
 }
 const {document,bytes,content_sha256}=await readDownloadBytes(fileId,req.query?.part!==undefined);
 if(req.query?.part!==undefined){const part=Number(req.query.part);const total=Math.ceil(bytes.length/750000);if(String(req.query.revision)!==String(selectedRevision))return reply(409,{error:'Revisão alterada durante download'});if(!Number.isInteger(part)||part<0||part>=total)return reply(400,{error:'Parte inválida'});return reply(200,{payload:bytes.subarray(part*750000,(part+1)*750000).toString('base64'),part,total,revision:selectedRevision});}
 if(bytes.length>3000000)return reply(200,{segmented:true,total:Math.ceil(bytes.length/750000),revision:selectedRevision,owner:old.owner_subject,content_sha256});
 return reply(200,{document,revision:selectedRevision,owner:old.owner_subject});
 }
 // A equipe aprovada pode revisar; a criação mantém o autor autenticado e exclusão/restauração exigem conta aprovada e revisão confirmada.
 if(req.method==='DELETE'){

 if(!old||old.deleted_at)return reply(404,{error:'Vistoria não encontrada'});
 if(req.body?.revision!==undefined&&Number(req.body.revision)!==old.revision)return reply(409,{error:'Revisão alterada'});
 const revision=await teamDb('rpc/vistoria_change_report_state',{method:'POST',body:JSON.stringify({p_report_id:id,p_actor_subject:m.google_subject,p_expected_revision:old.revision,p_action:'delete'})});
 if(!Number.isSafeInteger(revision)||revision<1)return reply(409,{error:'Revisão alterada'});
 return reply(200,{ok:true,revision});
 }
 if(req.method!=='POST')return reply(405,{error:'Método inválido'});
 if(req.body?.action==='restore'){

 if(old?.purged_at||(old?.deleted_at&&Date.parse(old.deleted_at)<=Date.now()-30*86400000))return reply(410,{error:'Prazo de 30 dias encerrado'});
 if(!old?.deleted_at)return reply(404,{error:'Vistoria não está na lixeira'});
 if(Number(req.body.revision)!==old.revision)return reply(409,{error:'Revisão alterada'});
 const revision=await teamDb('rpc/vistoria_change_report_state',{method:'POST',body:JSON.stringify({p_report_id:id,p_actor_subject:m.google_subject,p_expected_revision:old.revision,p_action:'restore'})});
 if(!Number.isSafeInteger(revision)||revision<1)return reply(409,{error:'Revisão alterada'});
 return reply(200,{revision});
 }
 const importingTrash=req.body?.deletedAt!==undefined;
 const deletedAt=importingTrash?Date.parse(req.body.deletedAt):null;
 if(importingTrash&&(old||Number(req.body.revision)!==0||!['import-trash','upload-finish'].includes(req.body?.action)))return reply(409,{error:'Vistoria já existe ou operação inválida'});
 if(importingTrash&&(!Number.isFinite(deletedAt)||deletedAt<=Date.now()-30*86400000||deletedAt>Date.now()+300000))return reply(400,{error:'Data de exclusão inválida ou prazo encerrado'});
 let doc=req.body?.document;
 let deltaReceipt=null;
 if(req.body?.action==='patch-fields'){
  if(!old?.drive_file_id||old.deleted_at||Number(req.body.revision)!==old.revision)return reply(409,{error:'Versão desatualizada'});
  if(!/^[a-f0-9]{64}$/.test(req.body.baseHash||'')||!/^[a-f0-9]{64}$/.test(req.body.resultHash||'')||Buffer.byteLength(JSON.stringify(req.body),'utf8')>3000000)return reply(400,{error:'Alterações inválidas'});
  const hash=d=>createHash('sha256').update(canonicalReport(d)).digest('hex');
  const source=await readPrivateReport(old.drive_file_id);
  if(hash(source)!==req.body.baseHash)return reply(409,{error:'Conteúdo da revisão-base não confirmado'});
  try{doc=applyReportDelta(source,req.body.changes);deltaReceipt=hash(doc);}catch{return reply(400,{error:'Campos alterados inválidos'});}
  if(deltaReceipt!==req.body.resultHash)return reply(400,{error:'Integridade das alterações não confirmada'});
 }
 if(['upload-part','upload-finish','upload-status'].includes(req.body?.action)){
 const upload=String(req.body.upload_id||'');if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(upload))return reply(400,{error:'Envio inválido'});
 if(old?.deleted_at||Number(req.body.revision)!==(old?.revision||0))return reply(409,{error:'Versão desatualizada'});
 const ownerScope='vistoria_upload_parts?owner_subject=eq.'+encodeURIComponent(m.google_subject);const cutoff=new Date(Date.now()-86400000).toISOString();await teamDb(ownerScope+'&created_at=lt.'+encodeURIComponent(cutoff),{method:'DELETE'});
 const scope='vistoria_upload_parts?owner_subject=eq.'+encodeURIComponent(m.google_subject)+'&report_id=eq.'+encodeURIComponent(id)+'&upload_id=eq.'+upload;
 if(req.body.action==='upload-status'){const parts=await teamDb(scope+'&select=part&order=part.asc');return reply(200,{parts:parts.map(p=>p.part)});}
 if(req.body.action==='upload-part'){
 const {part,payload}=req.body;if(!Number.isInteger(part)||part<0||part>79||typeof payload!=='string'||payload.length>1000000||! /^[A-Za-z0-9+/=]+$/.test(payload))return reply(400,{error:'Parte inválida'});
 const existing=await teamDb(ownerScope+'&select=report_id,upload_id,part&limit=241');if(existing.length>=240&&!existing.some(p=>p.report_id===id&&p.upload_id===upload&&p.part===part))return reply(429,{error:'Limite de envios temporários atingido. Conclua os envios pendentes.'});
 await teamDb('vistoria_upload_parts?on_conflict=owner_subject,report_id,upload_id,part',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({owner_subject:m.google_subject,report_id:id,upload_id:upload,part,payload})});return reply(200,{ok:true});
 }
 const total=req.body.total;if(!Number.isInteger(total)||total<1||total>80)return reply(400,{error:'Quantidade inválida'});
 const staged=await teamDb(scope+'&select=part&order=part.asc');
 if(!Array.isArray(staged)||staged.length!==total||staged.some((p,i)=>p.part!==i))return reply(409,{error:'Envio incompleto'});
 try{
  // Ler em páginas pequenas evita respostas de dezenas de MB da API do banco.
  const chunks=new Array(total);
  for(let start=0;start<total;start+=12){
   const ranges=[];for(let from=start;from<Math.min(start+12,total);from+=4)ranges.push([from,Math.min(from+3,total-1)]);
   await Promise.all(ranges.map(async([from,to])=>{
    const rows=await teamDb(scope+'&select=part,payload&order=part.asc&part=gte.'+from+'&part=lte.'+to);
    if(!Array.isArray(rows)||rows.length!==to-from+1||rows.some((p,i)=>p.part!==from+i))throw Error('Envio incompleto');
    for(const p of rows){
     if(typeof p.payload!=='string'||p.payload.length>1000000)throw Error('Parte inválida');
     const chunk=Buffer.from(p.payload,'base64');
     if(!chunk.length||chunk.length>750000||(p.part<total-1&&chunk.length!==750000))throw Error('Tamanho de parte inválido');
     chunks[p.part]=chunk;
    }
   }));
  }
  const bytes=Buffer.concat(chunks);
  if(bytes.length>60000000)return reply(400,{error:'Vistoria acima de 60 MB'});
  if(!/^[a-f0-9]{64}$/.test(req.body.sha256||'')||createHash('sha256').update(bytes).digest('hex')!==req.body.sha256)return reply(400,{error:'Integridade do envio inválida'});
  doc=JSON.parse(bytes.toString('utf8'));
 }catch{return reply(400,{error:'Documento inválido ou incompleto'});}
 }

 if(!doc||typeof doc!=='object'||Array.isArray(doc)||!doc.meta||!Array.isArray(doc.records)||Buffer.byteLength(JSON.stringify(doc),'utf8')>(['upload-finish','patch-fields'].includes(req.body?.action)?60000000:3500000))return reply(400,{error:'Documento inválido ou grande demais'});
 if(old?.deleted_at||Number(req.body.revision)!==(old?.revision||0))return reply(409,{error:'Versão desatualizada'});
 // Somente diferenças entre IDs permanentes recebem autoria verificável.
 let events;
 try{const previous=old?.drive_file_id?await readPrivateReport(old.drive_file_id,{withPhotos:false}):null;events=pointChanges(previous,doc);}
 catch(e){return reply(400,{error:'Não foi possível validar os identificadores dos pontos'});}
 const os=typeof doc.meta.workOrder==='string'?doc.meta.workOrder.trim():'';
 const uniqueCreation=!old&&!importingTrash&&os.length>0&&os.length<=80;
 const file=await createPrivateReport(id,doc);
 // CAS + auditoria do relatório e dos pontos numa única transação PostgreSQL.
 const revision=importingTrash?await teamDb('rpc/vistoria_import_deleted_report',{method:'POST',body:JSON.stringify({p_report_id:id,p_actor_subject:m.google_subject,p_drive_file_id:file,p_events:events,p_deleted_at:new Date(deletedAt).toISOString()})}):uniqueCreation?await teamDb('rpc/vistoria_commit_unique_os',{method:'POST',body:JSON.stringify({p_report_id:id,p_actor_subject:m.google_subject,p_drive_file_id:file,p_events:events,p_os:os})}):await teamDb(old&&old.owner_subject!==m.google_subject&&m.role!=='admin'?'rpc/vistoria_commit_collaborative_report':'rpc/vistoria_commit_report',{method:'POST',body:JSON.stringify({p_report_id:id,p_actor_subject:m.google_subject,p_owner_subject:old?.owner_subject||m.google_subject,p_expected_revision:old?.revision||0,p_drive_file_id:file,p_events:events})});
 if(revision===-1)return reply(409,{error:'Já existe uma vistoria ativa vinculada à OS. O registro local foi preservado para revisão.'});
 if(!Number.isSafeInteger(revision)||revision<1)return reply(409,{error:'Revisão alterada durante o envio'});
 if(req.body?.action==='upload-finish'){try{await teamDb('vistoria_upload_parts?owner_subject=eq.'+encodeURIComponent(m.google_subject)+'&report_id=eq.'+encodeURIComponent(id)+'&upload_id=eq.'+encodeURIComponent(req.body.upload_id),{method:'DELETE'});}catch{}}
 // Apenas a criação confirmada dispara o outbox; falhas de push não desfazem o registro.
 if(!importingTrash&&!old&&revision===1){try{await drainPush(id);}catch{}}
 // Não condicionar o salvamento da vistoria ao sucesso de uma notificação.
 if(!importingTrash&&doc.records.some(p=>p?.priority==='Crítica'||p?.status==='Corrigido')){try{await notifyLeaderCriticalReport(id,doc,{revision});}catch{}}
 return reply(200,{revision,...(deltaReceipt?{hash:deltaReceipt}:{}),content_sha256:createHash('sha256').update(JSON.stringify(doc),'utf8').digest('hex')});
 }catch{return reply(503,{error:'Não foi possível concluir a operação da equipe'});}
}
