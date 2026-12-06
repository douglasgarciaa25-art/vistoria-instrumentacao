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
