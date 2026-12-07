import {absenceOn,localDay} from './team-availability-core.mjs';
// Pure evaluation engine. Trusted server adapters must verify incidents, source coverage, workday, scope and identity; never accept these flags from clients. Atomic outbox uniqueness is required before delivery.
export function evaluateSmartNotices(input){
 const {now,workday,source,incidents=[],members=[],previous=[],availability=[]}=input||{};
 const time=Date.parse(now);
 if(!Number.isFinite(time)||typeof workday!=="boolean")return [];
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(time)).map(x=>[x.type,x.value]));
 const minute=Number(p.hour)*60+Number(p.minute),inHours=workday&&minute>=390&&minute<1050;
 const rules={
  missing_inspection:{priority:"medium",delay:30,escalate:120,roles:["technician"],coverage:true},
  due_inspection:{priority:"medium",delay:0,roles:["technician"],coverage:true},
  critical_anomaly:{priority:"high",delay:0,roles:["technician","leader","coordination","engineering","inspector"]},
  recurring_failure:{priority:"medium",delay:0,roles:["engineering","inspector","leader","coordination"],coverage:true},
  excess_hours:{priority:"medium",delay:0,roles:["technician","leader"],coverage:true},
  missing_justification:{priority:"medium",delay:30,escalate:120,roles:["technician"],coverage:true},
  missing_evidence:{priority:"medium",delay:30,escalate:120,roles:["technician","inspector"],coverage:true},
  sync_failure:{priority:"medium",delay:10,roles:["technician"]},
  hours_conflict:{priority:"medium",delay:0,roles:["technician","leader"]},
  draft_expiry:{priority:"low",delay:0,roles:["technician"]}
 };
 const valid=x=>typeof x==="string"&&x.length>0&&x.length<=150;
 const sent=new Set(previous.filter(x=>["sent","queued"].includes(x?.status)).map(x=>x.key)),out=[];
 const sourceTime=Date.parse(source?.observedAt);
 const fresh=source?.complete===true&&source?.stable===true&&Number.isFinite(sourceTime)&&time-sourceTime>=0&&time-sourceTime<=90*60000;
 for(const i of incidents){
  if(!i||!Object.hasOwn(rules,i.kind))continue;
  const r=rules[i.kind];
  if(['missing_inspection','due_inspection','missing_justification','missing_evidence'].includes(i.kind)&&absenceOn(availability,i.ownerSubject,i.day||localDay(new Date(time))))continue;
  if(!valid(i.id)||!valid(i.area)||i.state!=="open"||i.verified!==true)continue;
  if(r.coverage&&!fresh)continue;
  const first=Date.parse(i.firstSeenAt),age=(time-first)/60000;
  if(!Number.isFinite(age)||age<r.delay)continue;
  if(i.kind==="missing_inspection"&&(i.requiresInspection!==true||i.executed!==true||i.hasInspection!==false))continue;
  if(i.kind==="due_inspection"||i.kind==="draft_expiry"){const due=(Date.parse(i.dueAt)-time)/60000;if(!Number.isFinite(due)||due<0||due>(i.kind==="draft_expiry"?120:60))continue;}
  if(i.kind==="critical_anomaly"&&i.explicitCritical!==true)continue;
  if(i.kind==="recurring_failure"&&(!(i.distinctOccurrences>=3)||i.windowDays!==30||i.sameFailureConfirmed!==true))continue;
  if(i.kind==="excess_hours"&&!(Number.isFinite(i.executedMinutes)&&Number.isFinite(i.plannedMinutes)&&i.plannedMinutes>0&&i.executedMinutes>i.plannedMinutes))continue;
  if(i.kind==="missing_justification"&&(i.notExecuted!==true||i.hasJustification!==false))continue;
  if(i.kind==="missing_evidence"&&(i.corrected!==true||i.evidenceRequired!==true||i.hasEvidence!==false))continue;
  if(i.kind==="sync_failure"&&(i.online!==true||i.currentSession!==true||!(i.failedAttempts>=3)))continue;
  if(i.kind==="hours_conflict"&&i.confirmedConflict!==true)continue;
  if(!inHours&&i.kind!=="critical_anomaly")continue;
  const roles=new Set(r.roles);
  if(r.escalate&&age>=r.escalate){roles.add("leader");roles.add("coordination");}
  if(roles.has("leader")||roles.has("inspector")||roles.has("engineering"))roles.add("coordination");
  for(const m of members){
   if(m?.approved!==true||!valid(m.subject)||!roles.has(m.role))continue;
   if(m.role==="technician"&&m.subject!==i.ownerSubject)continue;
   if(m.role!=="technician"&&m.role!=="coordination"&&m.allAreas!==true&&!(Array.isArray(m.areas)&&m.areas.includes(i.area)))continue;
   if(m.preferences?.[i.kind]===false&&m.role!=="coordination")continue;
   const key=JSON.stringify([i.kind,i.area,i.id,m.subject]);
   if(sent.has(key))continue;
   sent.add(key);
   out.push({key,kind:i.kind,incidentId:i.id,area:i.area,recipient:m.subject,priority:r.priority,channel:inHours?"push_and_history":"history_only"});
  }
 }
 return out;
}
