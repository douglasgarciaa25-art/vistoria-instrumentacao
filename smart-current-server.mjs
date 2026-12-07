import {normalizeProfile,inProfileScope,canReceiveProfileNotice} from './professional-profile-core.mjs';
import {absenceOn,ABSENCE_TYPES,readAvailability} from './team-availability-core.mjs';
import {teamDb} from './team-auth.mjs';
import {admDateTime,admWorkday} from './vistoria-push-server.mjs';
import {collectWeeklyIncidents} from './smart-weekly-source.mjs';
import {evaluateSmartNotices} from './smart-notifications-core.mjs';
import './weekly-v2-core.js';
const C=globalThis.VistoriaWeeklyCore;
const SOURCE='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
const REF='vistoria_weekly_sheet_reference?id=eq.1&select=original_payload,original_updated_at&limit=1';
const BIND='vistoria_weekly_direct_binding?select=unit,week,signature&order=unit.asc';
const enc=encodeURIComponent;
// Current, read-only observations. These are intentionally not historical push events.
// Do not infer responsibility or missing reports from incomplete data.
export async function currentSmartHours(subject,{db=teamDb,now=new Date(),workday=admWorkday}={}){
 const {date}=admDateTime(now),week=C.monday(date);
 const unavailable=()=>({available:false,items:[],checked_at:null});
 if(typeof subject!=='string'||!subject)return unavailable();
 const approved=await db('vistoria_members?google_subject=eq.'+enc(subject)+'&status=eq.approved&select=google_subject,technician_name');
 if(approved?.length!==1)return unavailable();
 const [refs,bindings]=await Promise.all([db(REF),db(BIND)]);
 const ref=refs?.[0],observedAt=ref?.original_updated_at,age=+now-Date.parse(observedAt);
 if(ref?.original_payload?.source_id!==SOURCE||!Number.isFinite(age)||age<0||age>90*60000||!Array.isArray(ref.original_payload.groups)||!Array.isArray(bindings))return unavailable();
 // Fetch all approved name mappings; if a page limit is reached, fail closed.
 const members=[];
 for(let offset=0;offset<10000;offset+=200){
  const page=await db('vistoria_members?status=eq.approved&select=google_subject,technician_name,status&order=google_subject.asc&limit=200&offset='+offset);
  if(!Array.isArray(page))return unavailable();
  members.push(...page);if(page.length<200)break;if(offset===9800)return unavailable();
 }
 const [again,bindingsAgain,recheck]=await Promise.all([db(REF),db(BIND),db('vistoria_members?google_subject=eq.'+enc(subject)+'&status=eq.approved&select=google_subject,technician_name')]);
 if(JSON.stringify(ref)!==JSON.stringify(again?.[0])||JSON.stringify(bindings)!==JSON.stringify(bindingsAgain)||JSON.stringify(approved)!==JSON.stringify(recheck))return unavailable();
 const incidents=collectWeeklyIncidents({groups:ref.original_payload.groups,bindings,members,week,day:date,observedAt,complete:true,stable:true}).filter(i=>i.kind==='excess_hours'&&i.ownerSubject===subject);
 const candidates=evaluateSmartNotices({now:now.toISOString(),workday:workday(date),source:{observedAt,complete:true,stable:true},incidents,members:[{subject,approved:true,role:'technician'}]});
 const ids=new Set(candidates.map(x=>x.incidentId));
 return {available:true,checked_at:observedAt,items:incidents.filter(i=>ids.has(i.id)).map(i=>({id:i.id,kind:i.kind,unit:i.area,os:i.os,tag:i.tag,week:i.week,day:i.day,planned:true,technician:approved[0].technician_name,planned_minutes:i.plannedMinutes,executed_minutes:i.executedMinutes}))};
}

const normalized=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLowerCase();
export function profileWeeklyItems(member,profile,groups,bindings,members,week,day,availability=[]){
 const result=[];
 if(!C.validDate(day)||C.monday(day)!==week||!Array.isArray(groups)||!Array.isArray(bindings)||!Array.isArray(members))return result;
 const p=normalizeProfile(profile);
 for(const g of groups){
  if(!g.planned||g.read_only||!g.unit||!Array.isArray(g.items)||groups.filter(x=>x.unit===g.unit&&x.planned&&!x.read_only).length!==1||!bindings.some(b=>b.unit===g.unit&&b.week===week&&b.signature===C.directSignature(groups,g.unit)))continue;
  for(const row of g.items){
   const date=C.directDay(week,row.day),os=String(row.os||'').trim(),tag=String(row.tag||'').trim();
   if(!date||date>day||!os||!tag||normalized(row.executed)!=='nao'||g.items.filter(x=>String(x.os||'').trim()===os&&String(x.tag||'').trim()===tag&&x.day===row.day).length!==1)continue;
   const named=normalized(row.responsible_technician),owners=named?members.filter(x=>x.status==='approved'&&normalized(x.technician_name)===named):[];
   const owner=owners.length===1?owners[0]:null;
   const absence=owner&&absenceOn(availability,owner.google_subject,date);
   if(p.job==='technician'&&(absence||!inProfileScope(p,g.unit)))continue;
   if(!canReceiveProfileNotice(member,p,{kind:'not_executed',area:g.unit,subject:owner?.google_subject}))continue;
   result.push({kind:'not_executed',unit:g.unit,os,tag,week,day:row.day,planned:true,detail:absence?'Responsável em '+ABSENCE_TYPES[absence.kind].toLowerCase()+' na data da OS; verificar remanejamento, sem cobrança pessoal.':'OS marcada como não executada na programação; confira a justificativa. Não é uma atribuição de culpa.'});
  }
 }
 return result;
}
export function profileSyncItems(member,profile,members,health,now){
 const p=normalizeProfile(profile),rows=[];
 for(const target of members){
  if(target.status!=='approved')continue;
  const own=target.google_subject===member.google_subject;
  let area='';try{const q=normalizeProfile(target.professional_profile||{});if(!q.all_areas&&q.areas.length===1)area=q.areas[0];}catch{}
  // An entire device has no reliable per-area diagnosis. For peers, only a single
  // explicit assigned area or global coordination is sufficient.
  if(!own&&p.job!=='coordination'&&!area)continue;
  if(!own&&p.job==='technician')continue;
  const current=health.filter(h=>h.actor_subject===target.google_subject&&Number.isFinite(Date.parse(h.checked_at))&&+now-Date.parse(h.checked_at)>=0&&+now-Date.parse(h.checked_at)<=300000);
  if(!current.length)continue;
  const sum=keys=>current.reduce((total,h)=>total+keys.reduce((s,k)=>s+(Number.isSafeInteger(h[k])&&h[k]>0?h[k]:0),0),0);
  for(const [kind,count] of [['sync',sum(['pending','failures','missing'])],['conflict',sum(['conflicts'])]]){
   if(!count||!p.notices[kind])continue;
   if(!own&&!canReceiveProfileNotice(member,p,{kind,area,subject:target.google_subject}))continue;
   rows.push({kind,unit:area,own,technician:String(target.technician_name||'Usuário da equipe').slice(0,100),count,detail:kind==='sync'?'Aparelho informou pendências, falhas ou registros não recebidos nos últimos 5 minutos.':'Aparelho informou conflitos nos últimos 5 minutos. Confira a situação atual.'});
  }
 }
 return rows;
}
export async function currentProfileOperations(subject,{db=teamDb,now=new Date()}={}){
 const unavailable={configured:true,available:false,weekly_available:false,sync_available:false,items:[]};
 const scope='vistoria_members?google_subject=eq.'+enc(subject)+'&status=eq.approved&select=google_subject,status,technician_name,professional_profile';
 const initial=(await db(scope))?.[0];
 if(!initial)return unavailable;
 if(!initial.professional_profile)return {...unavailable,configured:false};
 let profile;try{profile=normalizeProfile(initial.professional_profile);}catch{return unavailable;}
 const members=[];
 for(let offset=0;offset<10000;offset+=200){
  const page=await db('vistoria_members?status=eq.approved&select=google_subject,status,technician_name,professional_profile&order=google_subject.asc&limit=200&offset='+offset);
  if(!Array.isArray(page))return unavailable;members.push(...page);if(page.length<200)break;if(offset===9800)return unavailable;
 }
 let weekly_available=!profile.notices.not_executed,sync_available=!profile.notices.sync&&!profile.notices.conflict;const items=[];
 const {date}=admDateTime(now),week=C.monday(date);
 if(profile.notices.not_executed)try{
  const [refs,bindings]=await Promise.all([db(REF),db(BIND)]),ref=refs?.[0],age=+now-Date.parse(ref?.original_updated_at);
  if(ref?.original_payload?.source_id===SOURCE&&Number.isFinite(age)&&age>=0&&age<=90*60000&&Array.isArray(ref.original_payload.groups)&&Array.isArray(bindings)){
   const [again,b2]=await Promise.all([db(REF),db(BIND)]);
   if(JSON.stringify(ref)===JSON.stringify(again?.[0])&&JSON.stringify(bindings)===JSON.stringify(b2)){
    const availability=await readAvailability(db,week,date);
    weekly_available=true;items.push(...profileWeeklyItems(initial,profile,ref.original_payload.groups,bindings,members,week,date,availability));
   }
  }
 }catch{}
 if(profile.notices.sync||profile.notices.conflict)try{
  const health=[];const cutoff=new Date(+now-300000).toISOString();
  for(let offset=0;offset<10000;offset+=200){const page=await db('vistoria_sync_health?checked_at=gte.'+enc(cutoff)+'&select=actor_subject,device_id,checked_at,pending,failures,conflicts,missing&order=actor_subject.asc,device_id.asc&limit=200&offset='+offset);if(!Array.isArray(page))throw Error('Diagnóstico incompleto');health.push(...page);if(page.length<200)break;if(offset===9800)throw Error('Limite de diagnóstico');}
  items.push(...profileSyncItems(initial,profile,members,health,now));sync_available=true;
 }catch{}
 const current=(await db(scope))?.[0];
 if(JSON.stringify(initial)!==JSON.stringify(current))return unavailable;
 return {configured:true,available:true,weekly_available,sync_available,items:items.slice(0,100)};
}
