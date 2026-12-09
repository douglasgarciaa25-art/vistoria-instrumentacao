import {canReceiveProfileNotice,inProfileScope} from './professional-profile-core.mjs';
import {createHash} from 'node:crypto';
import {evaluateSmartNotices} from './smart-notifications-core.mjs';
import {teamDb} from './team-auth.mjs';
import {readPrivateReport} from './team-drive.mjs';
import {config,sendNotification,admDateTime,admInHours,admWorkday} from './vistoria-push-server.mjs';
import './weekly-v2-core.js';
const C=globalThis.VistoriaWeeklyCore;
import {validAreaUnit,registeredGroup} from './weekly-area-registry.mjs';
const UNITS=['BV','DW'], enc=encodeURIComponent;
const activeUnits=groups=>[...new Set([...UNITS,...(groups||[]).filter(g=>!g.read_only&&registeredGroup(groups,g.unit)).map(g=>g.unit)])];
const norm=x=>String(x??'').trim().normalize('NFC').toLocaleLowerCase('pt-BR');
const closed=p=>['Corrigido','Sem pendência'].includes(p?.status);
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const osKey=x=>{const v=norm(x);return v.length>=2&&v.length<=80?v:'';};
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const eventId=(subject,kind,unit,day,reportId='')=>'leader:'+hash([subject,kind,unit,day,reportId]);
export function effectiveLeader(configs,unit){return configs.find(x=>x.area===unit)||configs.find(x=>x.area==='ALL')||null;}
export function criticalPoints(doc){return (Array.isArray(doc?.records)?doc.records:[]).filter(p=>p?.priority==='Crítica'&&!closed(p));}
function explicitUnit(v){const u=String(v??'').trim().toUpperCase();return UNITS.includes(u)?u:null;}
export function pointUnit(doc,p,orders){
 const reportUnit=explicitUnit(doc?.meta?.reportArea),area=explicitUnit(p?.area);
 if(reportUnit&&area&&reportUnit!==area)return null;
 if(area||reportUnit)return area||reportUnit;
 const os=osKey(p?.pointWorkOrder||doc?.meta?.workOrder);
 const units=os&&orders?.get(os);
 return units?.size===1?[...units][0]:null;
}
function closedReport(doc){const p=doc?.pending;return Array.isArray(doc?.records)&&doc.records.length>0&&doc.records.every(closed)&&!(p&&p.editing==null&&(p.fields?.tag||p.fields?.problem||p.fields?.pointWorkOrder||p.photos?.length));}
export function reportOs(doc){const out=new Set();if(!Array.isArray(doc?.records)||!doc.records.length)return out;for(const x of [doc.meta?.workOrder,...doc.records.map(p=>p.pointWorkOrder)]){const k=osKey(x);if(k)out.add(k);}return out;}
export function dailyStats(groups,unit,day,week,documents,complete){
 const items=new Map(),minutesByTech=new Map();
 for(const g of groups.filter(x=>x.unit===unit&&!x.read_only))for(const x of g.items||[]){
  if(C.directDay(week,x.day)!==day)continue;
  const key=osKey(x.os);if(!key)continue;
  const slots=(x.technicians||[]).filter(t=>g.techs?.includes(t.name)&&!String(t.name).startsWith('[INATIVO] ')&&Number(t.minutes)>0);
  const executed=g.planned?String(x.executed||'').trim().toUpperCase()==='SIM'&&slots.length>0:slots.length>0;
  for(const t of slots)minutesByTech.set(t.name,(minutesByTech.get(t.name)||0)+Number(t.minutes));
  if(executed&&!items.has(key))items.set(key,x);
 }
 const finalOs=new Set(),linkedOs=new Set();
 if(complete)for(const doc of documents){for(const k of reportOs(doc)){linkedOs.add(k);if(closedReport(doc))finalOs.add(k);}}
 const keys=[...items.keys()],done=complete?keys.filter(k=>finalOs.has(k)).length:null,linked=complete?keys.filter(k=>linkedOs.has(k)).length:null;
 return {executed:keys.length,completed:done,pending:complete?keys.length-done:null,linked,hh_minutes:[...minutesByTech.values()].reduce((a,b)=>a+b,0),technicians:minutesByTech.size};
}
async function rowsAll(db,path,max=10000){
 const rows=[];for(let offset=0;offset<max;offset+=200){const page=await db(path+'&limit=200&offset='+offset);if(!Array.isArray(page))throw Error('Consulta incompleta');rows.push(...page);if(page.length<200)return rows;}throw Error('Limite de consulta excedido');
}
async function configsAndMembers(db){
 const configs=await db('vistoria_team_leaders?select=area,leader_subject,pending_enabled,daily_enabled,critical_enabled');
 if(!Array.isArray(configs))throw Error('Configuração indisponível');
 const eligible=(configs||[]).filter(x=>x.leader_subject&&(x.daily_enabled||x.critical_enabled));
 if(!eligible.length)return {configs,approved:new Set()};
 const members=await db('vistoria_members?status=eq.approved&select=google_subject,technician_name');
 return {configs,approved:new Set((members||[]).filter(x=>x.technician_name).map(x=>x.google_subject))};
}
async function persistEvent(db,event){
 const rows=await db('vistoria_leader_notices?on_conflict=event_id',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(event)});
 return Array.isArray(rows)&&rows.length>0;
}
async function loadProfessionalMembers(db){
 return rowsAll(db,'vistoria_members?status=eq.approved&professional_profile=not.is.null&select=google_subject,status,professional_profile&order=google_subject.asc');
}
function eligibleProfile(member,kind,area){
 try{return member?.professional_profile?.job!=='technician'&&!!member?.professional_profile&&canReceiveProfileNotice(member,member.professional_profile,{kind,area});}catch{return false;}
}
function confirmedArea(doc,p,orders){
 const unit=pointUnit(doc,p,orders);
 if(unit)return unit;
 const a=String(doc.meta?.reportArea||'').trim().normalize('NFC'),b=String(p?.area||'').trim().normalize('NFC');
 if(a&&b&&norm(a)!==norm(b))return null;
 const area=a||b;
 return area&&area.length<=160&&!/[\x00-\x1f<>]/.test(area)?area.toLocaleUpperCase('pt-BR'):null;
}
export function profileCriticalTargets(doc,members,orders){
 const groups=new Map();
 for(const p of criticalPoints(doc)){
  if(!['Pendente','Em acompanhamento'].includes(p.status))continue;
  const unit=confirmedArea(doc,p,orders);if(!unit)continue;
  if(!groups.has(unit))groups.set(unit,[]);groups.get(unit).push(p);
 }
 const result=[];
 for(const [unit,points] of groups)for(const m of members||[])if(eligibleProfile(m,'critical',unit))result.push({subject:m.google_subject,unit,points});
 return result;
}
const permanentPointId=p=>typeof p?.pointId==='string'&&/^[A-Za-z0-9:_-]{8,160}$/.test(p.pointId)?p.pointId:null;
export function documentedResolution(p){
 const date=String(p?.completionDate||'');
 const evidence=(p?.photos||[]).some(photo=>typeof photo?.src==='string'&&/^data:image\/(jpeg|png|webp);base64,/i.test(photo.src)&&/\b(ap[oó]s|depois|corre[cç][aã]o conclu[ií]da)\b/i.test(String(photo.caption||'')));
 return !!permanentPointId(p)&&p.status==='Corrigido'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date+'T00:00:00Z').toISOString().slice(0,10)===date&&!!String(p.completionWork||'').trim()&&!!String(p.completionBy||'').trim()&&evidence;
}
export function elapsedAdmMinutes(first,now){
 const start=new Date(first),end=new Date(now);if(!Number.isFinite(+start)||!Number.isFinite(+end)||end<start)return 0;
 const a=admDateTime(start),b=admDateTime(end);let day=a.date,total=0;
 for(let i=0;i<370&&day<=b.date;i++){
  if(admWorkday(day))total+=Math.max(0,Math.min(1050,day===b.date?b.minutes:1050)-Math.max(390,day===a.date?a.minutes:390));
  if(total>=120)return total;
  const next=new Date(day+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+1);day=next.toISOString().slice(0,10);
 }
 return total;
}
export function criticalIncidentKey(subject,id,unit,pointId,escalation=false){return hash([subject,id,norm(unit),pointId,escalation?'escalated':'initial']);}
async function registerIncident(db,event,revision){
 const eid=await db('rpc/vistoria_register_professional_notice',{method:'POST',body:JSON.stringify({p_event:event,p_revision:revision})});
 return typeof eid==='string'&&/^leader:[0-9a-f]{64}$/.test(eid)?eid:null;
}
async function activeNotice(db,event){
 if(!event.incident_key)return true;
 const rows=await db('vistoria_leader_notices?event_id=eq.'+enc(event.event_id)+'&resolved_at=is.null&select=event_id');
 if(rows?.length!==1)return false;
 const state=await db('vistoria_report_index?report_id=eq.'+enc(event.report_id)+'&deleted_at=is.null&purged_at=is.null&select=revision');
 return state?.length===1&&Number(state[0].revision)===event.currentRevision;
}
export function weeklyReadyRecipient(member,event){
 if(member?.status!=='approved'||!member.google_subject||!validAreaUnit(event?.unit))return false;
 if(member.role==='admin')return true;
 if(member.professional_profile){try{return inProfileScope(member.professional_profile,event.unit);}catch{return false;}}
 return event.payload?.legacy_roster===true;
}
async function stillAuthorized(db,event){
 if(['weekly_ready','weekly_pending'].includes(event.kind)){
  const member=(await db('vistoria_members?google_subject=eq.'+enc(event.recipient_subject)+'&status=eq.approved&select=google_subject,status,role,professional_profile'))?.[0];
  return weeklyReadyRecipient(member,event);
 }
 const [members,cfg]=await Promise.all([db('vistoria_members?google_subject=eq.'+enc(event.recipient_subject)+'&status=eq.approved&select=google_subject,status,professional_profile'),db('vistoria_team_leaders?select=area,leader_subject,daily_enabled,critical_enabled')]);
 const member=members?.[0];
 if(member?.professional_profile)return eligibleProfile(member,event.kind==='leader_daily'?'daily':'critical',event.unit);
 if(event.payload?.professional_profile===true)return false;
 const match=effectiveLeader(cfg||[],event.unit);
 return !!members?.length&&match?.leader_subject===event.recipient_subject&&match[event.kind==='leader_daily'?'daily_enabled':'critical_enabled']===true;
}
async function deliverEvent(event,{db=teamDb,send=sendNotification,vapid=config(),now=new Date()}={}){
 if(!vapid||!admInHours(now)||!await stillAuthorized(db,event)||!await activeNotice(db,event))return 0;
 const subs=await db('vistoria_push_subscriptions?owner_subject=eq.'+enc(event.recipient_subject)+'&select=endpoint_hash,subscription');
 let sent=0;
 for(const sub of subs||[]){
  if(!admInHours(new Date(+now)))break;
  const claim=await db('vistoria_leader_notice_deliveries?on_conflict=event_id,endpoint_hash',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify({event_id:event.event_id,endpoint_hash:sub.endpoint_hash})});
  if(!claim?.length)continue;
  const scope='vistoria_leader_notice_deliveries?event_id=eq.'+enc(event.event_id)+'&endpoint_hash=eq.'+enc(sub.endpoint_hash);
  try{
   if(!await stillAuthorized(db,event)||!await activeNotice(db,event)){await db(scope,{method:'DELETE'});break;}
   const active=await db('vistoria_push_subscriptions?owner_subject=eq.'+enc(event.recipient_subject)+'&endpoint_hash=eq.'+enc(sub.endpoint_hash)+'&select=subscription');
   if(!active?.length){await db(scope,{method:'DELETE'});continue;}
   await send(active[0].subscription,{kind:event.kind==='weekly_pending'?'weekly-pending':event.kind==='weekly_ready'?'weekly-ready':event.kind==='leader_daily'?'leader-daily':'leader-critical',noticeId:event.event_id},{vapid});
   sent++;
  }catch(e){
   // Failed deliveries can be retried on the next authorized execution.
   try{await db(scope,{method:'DELETE'});}catch{}
   if([404,410].includes(e?.statusCode))try{await db('vistoria_push_subscriptions?owner_subject=eq.'+enc(event.recipient_subject)+'&endpoint_hash=eq.'+enc(sub.endpoint_hash),{method:'DELETE'});}catch{}
   continue;
  }
  // Do not release the successful claim if writing the receipt fails.
  try{await db(scope,{method:'PATCH',body:JSON.stringify({sent_at:now.toISOString()})});}catch{}
 }
 if(sent)try{await db('vistoria_leader_notices?event_id=eq.'+enc(event.event_id),{method:'PATCH',body:JSON.stringify({sent_at:now.toISOString()})});}catch{}
 return sent;
}
async function createAndDeliver(event,options){
 const created=await persistEvent(options.db,event);
 const sent=await deliverEvent(event,options);
 return {created:created?1:0,sent};
}
function criticalEvent(doc,id,unit,subject,day,now,orders){
 const points=criticalPoints(doc).filter(p=>pointUnit(doc,p,orders)===unit);
 if(!points.length||!validId(id))return null;
 return {event_id:eventId(subject,'leader_critical',unit,day,id),recipient_subject:subject,kind:'leader_critical',unit,event_day:day,event_at:now.toISOString(),report_id:id,payload:{count:points.length,os:String(doc.meta?.workOrder||points[0]?.pointWorkOrder||'').slice(0,80),tag:String(points[0]?.tag||'').slice(0,100)}};
}
export async function notifyLeaderCriticalReport(id,doc,{db=teamDb,send=sendNotification,vapid=config(),now=new Date(),configs,approved,orders,professionalMembers,revision}={}){
 const managed=Number.isSafeInteger(revision)&&revision>0;
 if(managed){const corrected=(doc.records||[]).filter(documentedResolution).map(permanentPointId);if(corrected.length)await db('rpc/vistoria_resolve_professional_notices',{method:'POST',body:JSON.stringify({p_report_id:id,p_revision:revision,p_point_ids:corrected})});}
 if(!criticalPoints(doc).length)return {created:0,sent:0};
 if(!configs||!approved)({configs,approved}=await configsAndMembers(db));
 if(!professionalMembers)try{professionalMembers=await loadProfessionalMembers(db);}catch{professionalMembers=[];}
 const configured=new Set(professionalMembers.map(m=>m.google_subject));
 const day=admDateTime(now).date;let created=0,sent=0;
 for(const unit of UNITS){const cfg=effectiveLeader(configs,unit);if(!cfg?.critical_enabled||!approved.has(cfg.leader_subject)||configured.has(cfg.leader_subject))continue;
  const event=criticalEvent(doc,id,unit,cfg.leader_subject,day,now,orders);if(!event)continue;
  // Route only verified critical reports to the already authorized area leader.
  // New role recipients require a verified server-side role configuration, not client flags.
  const candidates=evaluateSmartNotices({now:now.toISOString(),workday:admInHours(now),incidents:[{
   id,area:unit,kind:'critical_anomaly',state:'open',verified:true,explicitCritical:true,firstSeenAt:now.toISOString()
  }],members:[{subject:cfg.leader_subject,role:'leader',approved:approved.has(cfg.leader_subject),areas:[unit]}]});
  const candidate=candidates.find(n=>n.recipient===cfg.leader_subject);if(!candidate)continue;
  // Outside the ADM window retain critical incidents in the authorized history only.
  if(candidate.channel==='history_only'){created+=await persistEvent(db,event)?1:0;continue;}
  const result=await createAndDeliver(event,{db,send,vapid,now});created+=result.created;sent+=result.sent;
 }
 for(const {subject,unit,points} of profileCriticalTargets(doc,professionalMembers,orders)){
  if(!validId(id))continue;
  for(const point of points){
   const pointId=permanentPointId(point);
   if(!managed||!pointId)continue; // no inferred identity, no repeated day-keyed alert
   const key=criticalIncidentKey(subject,id,unit,pointId);
   const event={event_id:'leader:'+hash([key,revision]),incident_key:key,recipient_subject:subject,kind:'leader_critical',unit,event_day:day,event_at:now.toISOString(),report_id:id,payload:{professional_profile:true,point_id:pointId,count:1,os:String(point.pointWorkOrder||doc.meta?.workOrder||'').slice(0,80),tag:String(point.tag||'').slice(0,100)}};
   if(!await stillAuthorized(db,event))continue;
   const registered=await registerIncident(db,event,revision);if(!registered)continue;
   if(registered===event.event_id)created++;
   event.event_id=registered;event.currentRevision=revision;
   if(admInHours(now))sent+=await deliverEvent(event,{db,send,vapid,now});
   // One escalation per unresolved cycle, after two hours of the ADM workday.
   // Delivery is evaluated at the next verified report save or existing scheduled scan.
   const target=professionalMembers.find(m=>m.google_subject===subject);
   if(admInHours(now)&&['leader','coordination'].includes(target?.professional_profile?.job)){
    const existing=await db('vistoria_leader_notices?event_id=eq.'+enc(registered)+'&resolved_at=is.null&select=event_at');
    if(existing?.length===1&&elapsedAdmMinutes(existing[0].event_at,now)>=120){
     const escalationKey=criticalIncidentKey(subject,id,unit,pointId,true);
     const escalated={...event,event_id:'leader:'+hash([escalationKey,revision]),incident_key:escalationKey,event_at:now.toISOString(),payload:{...event.payload,escalated:true}};
     const eid=await registerIncident(db,escalated,revision);
     if(eid){escalated.event_id=eid;sent+=await deliverEvent(escalated,{db,send,vapid,now});}
    }
   }

  }
 }

 return {created,sent};
}
export async function drainLeaderNotices({db=teamDb,read=readPrivateReport,send=sendNotification,vapid=config(),now=new Date(),deadline=Date.now()+42000}={}){
 if(!admInHours(now))return {created:0,sent:0,deferred:true};
 const {configs,approved}=await configsAndMembers(db);
 let professionalMembers=[];try{professionalMembers=await loadProfessionalMembers(db);}catch{}
 const configured=new Set(professionalMembers.map(m=>m.google_subject));
 const day=admDateTime(now).date,week=C.monday(day);
 let snapshot=null,groups=[],bindings=[],orders=new Map();
 try{
  const ref=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload,original_updated_at&limit=1'))?.[0];
  if(ref?.original_payload?.source_id==='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk'&&Number.isFinite(Date.parse(ref.original_updated_at))&&+now-Date.parse(ref.original_updated_at)>=-60000&&+now-Date.parse(ref.original_updated_at)<=90*60000){
   snapshot=ref;groups=Array.isArray(ref.original_payload.groups)?ref.original_payload.groups:[];bindings=await db('vistoria_weekly_direct_binding?select=unit,week,signature');
   for(const g of groups.filter(g=>activeUnits(groups).includes(g.unit)&&bindings.some(b=>b.unit===g.unit&&b.week===week&&b.signature===C.directSignature(groups,g.unit))))for(const x of g.items||[]){const key=osKey(x.os);if(key){if(!orders.has(key))orders.set(key,new Set());orders.get(key).add(g.unit);}}
  }
 }catch{snapshot=null;groups=[];bindings=[];orders=new Map();}
 const units=activeUnits(groups),active=units.map(unit=>({unit,cfg:effectiveLeader(configs,unit)})).filter(({cfg})=>cfg&&approved.has(cfg.leader_subject)&&!configured.has(cfg.leader_subject)&&(cfg.daily_enabled||cfg.critical_enabled));
 for(const unit of units)for(const m of professionalMembers)if(eligibleProfile(m,'daily',unit))active.push({unit,cfg:{leader_subject:m.google_subject,daily_enabled:true,professional_profile:true}});
 if(!active.length&&!professionalMembers.some(m=>m.professional_profile?.notices?.critical===true))return {created:0,sent:0,noLeader:true};
 const index=await rowsAll(db,'vistoria_report_index?deleted_at=is.null&purged_at=is.null&select=report_id,drive_file_id,revision&order=report_id.asc');
 let complete=true;const documents=[];
 for(let i=0;i<index.length;i+=5){
  if(Date.now()>deadline-12000){complete=false;break;}
  const batch=await Promise.allSettled(index.slice(i,i+5).map(async row=>({id:row.report_id,doc:await read(row.drive_file_id,{withPhotos:false})})));
  for(const item of batch){if(item.status==='fulfilled'&&Array.isArray(item.value.doc?.records))documents.push(item.value);else complete=false;}
 }
 if(documents.length!==index.length)complete=false;
 // Do not infer missing reports from a partial scan or a changed revision index.
 if(complete){try{const recheck=await rowsAll(db,'vistoria_report_index?deleted_at=is.null&purged_at=is.null&select=report_id,drive_file_id,revision&order=report_id.asc');complete=JSON.stringify(index)===JSON.stringify(recheck);}catch{complete=false;}}
 let created=0,sent=0;
 const options={db,send,vapid,now};
 // Daily summary first; incomplete or stale sources are clearly labeled, never guessed.
 if(admDateTime(now).minutes>=960)for(const {unit,cfg} of active.filter(x=>x.cfg.daily_enabled)){
  if(Date.now()>deadline-6000)break;
  const fresh=!!snapshot&&bindings.some(b=>b.unit===unit&&b.week===week&&b.signature===C.directSignature(groups,unit))&&groups.some(g=>g.unit===unit&&g.planned&&!g.read_only);
  const stats=fresh?dailyStats(groups,unit,day,week,documents.map(x=>x.doc),complete):{executed:null,completed:null,pending:null,linked:null,hh_minutes:null,technicians:null};
  const event={event_id:eventId(cfg.leader_subject,'leader_daily',unit,day),recipient_subject:cfg.leader_subject,kind:'leader_daily',unit,event_day:day,event_at:now.toISOString(),report_id:null,payload:{...stats,professional_profile:cfg.professional_profile===true,week,source_at:fresh?snapshot.original_updated_at:null,coverage_confirmed:fresh&&complete}};
  const result=await createAndDeliver(event,options);created+=result.created;sent+=result.sent;
 }
 // Criticals must be explicitly classified in a saved, active report. Reconfirm the revision before notifying.
 if(active.some(x=>x.cfg.critical_enabled)||professionalMembers.some(m=>m.professional_profile?.notices?.critical===true))for(const {id,doc} of documents){
  if(Date.now()>deadline-6000)break;
  try{
   const current=(await db('vistoria_report_index?report_id=eq.'+enc(id)+'&deleted_at=is.null&purged_at=is.null&select=revision'))?.[0];
   if(!current||current.revision!==index.find(x=>x.report_id===id)?.revision)continue;
   const result=await notifyLeaderCriticalReport(id,doc,{...options,configs,approved,orders,professionalMembers,revision:current.revision});created+=result.created;sent+=result.sent;
  }catch{/* one report does not prevent others */}
 }
 return {created,sent,complete,scanned:documents.length};
}
// One area-level reminder; no assumption that a particular technician owns an OS.
export function pendingLaunchRows(groups,unit,day,week){
 return (groups.find(g=>g.unit===unit&&g.planned&&!g.read_only)?.items||[]).filter(x=>
  C.directDay(week,x.day)===day&&!!osKey(x.os)&&Number(x.planned_minutes)>0&&
  !['NÃO','NAO','SIM'].includes(String(x.executed||'').trim().toUpperCase())&&
  (x.total_minutes===null||x.total_minutes===0)&&Array.isArray(x.technicians)&&
  x.technicians.every(t=>!String(t.start||'').trim()&&!String(t.end||'').trim()&&(t.minutes===null||t.minutes===0)));
}
export async function drainPendingLaunchNotices({db=teamDb,send=sendNotification,vapid=config(),now=new Date(),deadline=Date.now()+12000}={}){
 const {date:day,minutes}=admDateTime(now);
 if(!admInHours(now)||minutes<930)return {created:0,sent:0,deferred:true};
 const week=C.monday(day);
 const snapshot=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload,original_updated_at&limit=1'))?.[0],p=snapshot?.original_payload;
 const age=+now-Date.parse(snapshot?.original_updated_at);
 if(p?.source_id!=='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk'||!Array.isArray(p.groups)||!Number.isFinite(age)||age< -60000||age>15*60000)return {created:0,sent:0,stale:true};
 const bindings=await db('vistoria_weekly_direct_binding?select=unit,week,signature'),members=await rowsAll(db,'vistoria_members?status=eq.approved&select=google_subject,status,role,technician_name,professional_profile&order=google_subject.asc');
 let created=0,sent=0;
 for(const unit of activeUnits(p.groups)){
  if(Date.now()>=deadline)break;
  const group=p.groups.find(g=>g.unit===unit&&g.planned&&!g.read_only);
  const transition=p.week_transitions?.[unit];
  if(!group||transition?.marker!=='SEMANA '+week+' | PRONTA'||!bindings?.some(b=>b.unit===unit&&b.week===week))continue;
  // The ready marker and rows come from the same refresh. The binding can predate an edit within this week.
  if(transition.signature!==C.directSignature(p.groups,unit))continue;
  const pending=await db('vistoria_weekly_direct_jobs?unit=eq.'+enc(unit)+'&week=eq.'+enc(week)+'&state=neq.synced&select=id&limit=1');
  if(!Array.isArray(pending)||pending.length)continue;
  const count=pendingLaunchRows(p.groups,unit,day,week).length;if(!count)continue;
  for(const m of members){
   if(Date.now()>=deadline)break;
   const legacy=m.professional_profile==null&&m.role!=='admin'&&!!norm(m.technician_name)&&(group.active_techs||group.techs||[]).some(t=>norm(t)===norm(m.technician_name));
   const event={event_id:eventId(m.google_subject,'weekly_pending',unit,day),recipient_subject:m.google_subject,kind:'weekly_pending',unit,event_day:day,event_at:now.toISOString(),report_id:null,payload:{week,count,source_at:snapshot.original_updated_at,legacy_roster:legacy}};
   if(!weeklyReadyRecipient(m,event))continue;
   try{const result=await createAndDeliver(event,{db,send,vapid,now});created+=result.created;sent+=result.sent;}catch{}
  }
 }
 return {created,sent};
}
export async function drainWeeklyReadyNotices({db=teamDb,send=sendNotification,vapid=config(),now=new Date(),deadline=Date.now()+8000}={}){
 if(!vapid||!admInHours(now))return {sent:0,deferred:true};
 const week=C.monday(admDateTime(now).date);
 const events=await rowsAll(db,'vistoria_leader_notices?kind=eq.weekly_ready&event_day=eq.'+enc(week)+'&select=event_id,recipient_subject,kind,unit,event_day,payload&order=event_id.asc');
 let sent=0;for(const event of events){if(Date.now()>=deadline)break;try{sent+=await deliverEvent(event,{db,send,vapid,now});}catch{}}
 return {sent};
}
export async function leaderHistory(subject,{db=teamDb}={}){
 const rows=await rowsAll(db,'vistoria_leader_notices?recipient_subject=eq.'+enc(subject)+'&select=event_id,kind,unit,event_day,event_at,report_id,payload,read_at,sent_at,acknowledged_at,resolved_at,incident_key&order=event_at.desc,event_id.asc');
 // Historical entries are retained, but profile-only content is visible only
 // while the recipient is still approved and authorized for that area/category.
 let current=null;
 if(rows.some(r=>['weekly_ready','weekly_pending'].includes(r.kind)||r.payload?.professional_profile===true))current=(await db('vistoria_members?google_subject=eq.'+enc(subject)+'&status=eq.approved&select=google_subject,status,role,professional_profile'))?.[0]||null;
 return rows.filter(r=>['weekly_ready','weekly_pending'].includes(r.kind)?weeklyReadyRecipient(current,r):r.payload?.professional_profile!==true||eligibleProfile(current,r.kind==='leader_daily'?'daily':'critical',r.unit)).map(r=>({...r,available:true,os:r.payload?.os||'',tag:r.payload?.tag||'',week:r.payload?.week||null}));
}
export async function markLeaderRead(subject,ids,{db=teamDb}={}){
 for(let i=0;i<ids.length;i+=100)await db('vistoria_leader_notices?recipient_subject=eq.'+enc(subject)+'&event_id=in.('+ids.slice(i,i+100).map(enc).join(',')+')&read_at=is.null',{method:'PATCH',body:JSON.stringify({read_at:new Date().toISOString()})});
}

 // Acknowledgment is not ordinary reading and never closes the technical issue.
export async function acknowledgeLeaderNotice(subject,id,{db=teamDb,now=new Date()}={}){
 if(typeof subject!=='string'||!subject||typeof id!=='string'||!/^leader:[0-9a-f]{64}$/.test(id))return null;
 const scope='vistoria_leader_notices?recipient_subject=eq.'+enc(subject)+'&event_id=eq.'+enc(id)+'&kind=eq.leader_critical';
 const rows=await db(scope+'&select=event_id,recipient_subject,kind,unit,payload,acknowledged_at');
 const event=rows?.[0];if(rows?.length!==1||event.recipient_subject!==subject||event.kind!=='leader_critical'||!await stillAuthorized(db,event))return null;
 if(event.acknowledged_at)return event.acknowledged_at;
 const changed=await db(scope+'&acknowledged_at=is.null&select=acknowledged_at',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({acknowledged_at:now.toISOString()})});
 if(changed?.[0]?.acknowledged_at)return changed[0].acknowledged_at;
 return (await db(scope+'&select=acknowledged_at'))?.[0]?.acknowledged_at||null;
}
