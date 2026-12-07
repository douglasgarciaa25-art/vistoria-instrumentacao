import {createHash} from 'node:crypto';
import {absenceOn} from './team-availability-core.mjs';
import './weekly-v2-core.js';
const C=globalThis.VistoriaWeeklyCore;
const clean=v=>String(v??'').trim();
const norm=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
/** Only call with a verified, current, full server-side sheet snapshot.
 * No reads or writes to the source spreadsheet. No identity inference from partial names.
 * Missing evidence/inspection requires an explicit requirement, not merely absence of a record.
 * firstSeen is trusted persisted server observation state; never a client-provided timestamp.
 */
export function collectWeeklyIncidents({groups,bindings,members,week,day,observedAt,complete,stable,firstSeen={},availability=[]}={}){
 if(complete!==true||stable!==true||!Array.isArray(groups)||!Array.isArray(bindings)||!Array.isArray(members)||!C.validDate(week)||C.monday(week)!==week||!C.validDate(day)||C.monday(day)!==week||!Number.isFinite(Date.parse(observedAt)))return [];
 const result=[];
 const names=new Map();
 for(const m of members.filter(m=>m.status==='approved'&&clean(m.google_subject)&&clean(m.technician_name))){
  const k=norm(m.technician_name);
  if(!names.has(k))names.set(k,[]);
  names.get(k).push(m.google_subject);
 }
 for(const g of groups){
  if(!g?.planned||g.read_only||!clean(g.unit)||!Array.isArray(g.items)||!Array.isArray(g.techs))continue;
  if(groups.filter(x=>x.unit===g.unit&&x.planned&&!x.read_only).length!==1)continue;
  if(!bindings.some(b=>b.unit===g.unit&&b.week===week&&b.signature===C.directSignature(groups,g.unit)))continue;
  for(const x of g.items){
   const date=C.directDay(week,x.day);
   if(!date||date>day||!clean(x.os)||!clean(x.tag))continue;
   const identity=[g.unit,week,clean(x.os),clean(x.tag),clean(x.day)];
   if(g.items.filter(y=>clean(y.os)===clean(x.os)&&clean(y.tag)===clean(x.tag)&&clean(y.day)===clean(x.day)).length!==1)continue;
   const techs=(Array.isArray(x.technicians)?x.technicians:[]).filter(t=>g.techs.includes(t.name)&&!clean(t.name).startsWith('[INATIVO] ')&&Number(t.minutes)>0);
   const subjects=[...new Set(techs.flatMap(t=>{const found=names.get(norm(t.name))||[];return found.length===1?found:[]}))];
   const base=(kind,ownerSubject)=>{
    const id=hash([...identity,kind,ownerSubject]);
    const past=Object.hasOwn(firstSeen,id)?Date.parse(firstSeen[id]):NaN;
    return {id,kind,ownerSubject,area:g.unit,state:'open',verified:true,firstSeenAt:Number.isFinite(past)&&past<=Date.parse(observedAt)?new Date(past).toISOString():observedAt,os:clean(x.os),tag:clean(x.tag),week,day:date};
   };
   const planned=x.planned_minutes,actual=x.total_minutes;
   if(norm(x.executed)==='sim'&&typeof planned==='number'&&typeof actual==='number'&&Number.isFinite(planned)&&Number.isFinite(actual)&&planned>0&&actual>planned&&subjects.length&&techs.every(t=>names.get(norm(t.name))?.length===1)){
    for(const owner of subjects)result.push({...base('excess_hours',owner),plannedMinutes:planned,executedMinutes:actual});
   }
   // No automatic charge for unexecuted work unless the source explicitly identifies a responsible person.
   if(norm(x.executed)==='nao'&&Array.isArray(g.manager?.justifications)&&clean(x.responsible_technician)){
    const owner=names.get(norm(x.responsible_technician))||[];
    const safe=v=>clean(v).replace(/[\r\n\t]+/g,' ');
    const prefix='Semana '+week+' | OS '+safe(x.os)+' | '+safe(x.tag)+' | '+safe(x.day)+' | Técnico: ';
    // Ambiguous or malformed matching records need human review; do not accuse the technician.
    const matching=g.manager.justifications.filter(j=>typeof j==='string'&&j.startsWith(prefix));
    if(owner.length===1&&matching.length===0&&!absenceOn(availability,owner[0],date))result.push({...base('missing_justification',owner[0]),notExecuted:true,hasJustification:false});
   }
  }
 }
 return result;
}
