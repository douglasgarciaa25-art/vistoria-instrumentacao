// Maintenance radar counts points, not notifications or hours. Reading a notice
// never implies correction. Unknown status and missing revisions stay explicit.
const text=v=>typeof v==='string'?v.trim().normalize('NFC').replace(/\s+/g,' ').slice(0,160):'';
const key=v=>text(v).toLocaleLowerCase('pt-BR');
const blank=()=>({total:0,critical:0,pending:0,corrected:0,clear:0,unknown:0});
const add=(a,b)=>{for(const k of Object.keys(blank()))a[k]+=b[k];};
export function radarReportCounts(doc){
 if(!Array.isArray(doc?.records))throw Error('Revisão sem pontos');
 const areas=new Map();
 for(const p of doc.records){
  const area=text(p?.area)||text(doc?.meta?.reportArea)||'Área não identificada',id=key(area);
  if(!areas.has(id))areas.set(id,{area,...blank()});
  const c=areas.get(id);c.total++;
  const status=key(p?.status);
  if(status==='corrigido')c.corrected++;
  else if(status==='sem pendência')c.clear++;
  else if(['pendente','em acompanhamento'].includes(status)){c.pending++;if(key(p?.priority)==='crítica')c.critical++;}
  else c.unknown++;
 }
 return [...areas.values()];
}
export function aggregateRadar(plan,counts){
 const totals=blank(),areas=new Map();let missing=0;
 for(const id of plan.entries){
  const rows=id&&counts.get(id)?.radar;
  if(!Array.isArray(rows)){missing++;continue;}
  for(const row of rows){
   const k=key(row.area);if(!areas.has(k))areas.set(k,{area:row.area,...blank()});
   add(areas.get(k),row);add(totals,row);
  }
 }
 const complete=missing===0;
 const rate=c=>complete&&c.total&&c.unknown===0?Math.round(100*c.pending/c.total):null;
 return {complete,missing,reports:plan.entries.length,totals,areas:[...areas.values()].map(c=>({...c,pending_rate:rate(c)})).sort((a,b)=>b.critical-a.critical||b.pending-a.pending||a.area.localeCompare(b.area,'pt-BR')),pending_rate:rate(totals)};
}
export function canReadMaintenanceRadar(member){return member?.status==='approved'&&member.role==='admin';}

// Similarity is a review cue, not a diagnosed repeated failure.
// Only distinct saved point IDs with distinct OSs, exact area/TAG/problem
// and a valid explicit report date are considered. Never count revisions.
export function radarSimilarPoints(doc){
 if(!Array.isArray(doc?.records))return [];
 const day=text(doc.meta?.date);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day+'T12:00:00Z'))||new Date(Date.parse(day+'T12:00:00Z')).toISOString().slice(0,10)!==day)return [];
 return doc.records.flatMap(p=>{
  const exact=v=>typeof v==='string'&&v.length<=4000?v.trim().normalize('NFC').replace(/\s+/g,' '):'';
  const pointId=exact(p?.pointId),area=exact(p?.area)||exact(doc?.meta?.reportArea),tag=exact(p?.tag),problem=exact(p?.problem),os=exact(p?.pointWorkOrder)||exact(doc?.meta?.workOrder);
  if(!/^[a-zA-Z0-9:_-]{8,160}$/.test(pointId)||!area||!tag||!problem||!os||key(p?.status)==='sem pendência')return [];
  return [{pointId,area,tag,problem,os,day}];
 });
}
export function radarSimilarGroups(plan,counts,day){
 const cutoff=Date.parse(day+'T12:00:00Z');
 if(!Number.isFinite(cutoff)||plan.entries.some(id=>!id||!Array.isArray(counts.get(id)?.similar)))return {available:false,groups:[]};
 const groups=new Map(),seen=new Set();
 for(const id of new Set(plan.entries))for(const p of counts.get(id).similar){
  const at=Date.parse(p.day+'T12:00:00Z');if(!Number.isFinite(at)||at>cutoff||cutoff-at>29*86400000)continue;
  const pid=p.pointId;if(seen.has(pid))continue;seen.add(pid);
  const k=JSON.stringify([p.area.toLocaleLowerCase('pt-BR'),p.tag.toLocaleLowerCase('pt-BR'),p.problem.toLocaleLowerCase('pt-BR')]);
  if(!groups.has(k))groups.set(k,{area:p.area,tag:p.tag,orders:new Set(),days:new Set(),count:0});
  const g=groups.get(k);g.orders.add(p.os.toLocaleLowerCase('pt-BR'));g.days.add(p.day);g.count++;
 }
 return {available:true,groups:[...groups.values()].filter(g=>g.count>=3&&g.orders.size>=3&&g.days.size>=2).map(g=>({area:g.area,tag:g.tag,count:g.count,orders:g.orders.size})).sort((a,b)=>b.count-a.count||a.tag.localeCompare(b.tag,'pt-BR'))};
}

// Dates are calendar days in the site's local timezone. A report date is
// explicitly labeled as a reference date, never a verified opening timestamp.
function calendarDay(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
 const n=Date.parse(value+'T12:00:00Z');
 return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===value?n:null;
}
const PRIORITIES=['crítica','alta','média','baixa'];
export function radarOpenPoints(doc){
 if(!Array.isArray(doc?.records))throw Error('Revisão sem pontos');
 return doc.records.filter(p=>['pendente','em acompanhamento'].includes(key(p?.status))).map(p=>({
  priority:PRIORITIES.includes(key(p.priority))?key(p.priority):'indefinida',
  area:text(p.area)||text(doc.meta?.reportArea)||'Área não identificada',
  tag:text(p.tag),os:text(p.pointWorkOrder)||text(doc.meta?.workOrder),
  deadline:calendarDay(p.deadline)!==null?p.deadline:null,
  reportDate:calendarDay(doc.meta?.date)!==null?doc.meta.date:null,
  pointId:text(p.pointId)
 }));
}
export function radarPriorities(plan,counts,day){
 const now=calendarDay(day);
 const priority={crítica:0,alta:0,média:0,baixa:0,indefinida:0};
 const deadlines={overdue:0,today:0,next7:0,later:0,undefined:0};
 const age={sameDay:0,days1to7:0,days8to15:0,days16to30:0,over30:0,unknown:0};
 const rows=[];let missing=0;
 if(now===null)return {available:false};
 for(const id of plan.entries){
  const points=id&&counts.get(id)?.openPoints;
  if(!Array.isArray(points)){missing++;continue;}
  for(const p of points){
   const level=Object.hasOwn(priority,p.priority)?p.priority:'indefinida';priority[level]++;
   const due=calendarDay(p.deadline),start=calendarDay(p.reportDate);
   const remaining=due===null?null:(due-now)/86400000;
   const elapsed=start===null?null:(now-start)/86400000;
   const dueBucket=remaining===null?'undefined':remaining<0?'overdue':remaining===0?'today':remaining<=7?'next7':'later';deadlines[dueBucket]++;
   const ageBucket=elapsed===null||elapsed<0?'unknown':elapsed===0?'sameDay':elapsed<=7?'days1to7':elapsed<=15?'days8to15':elapsed<=30?'days16to30':'over30';age[ageBucket]++;
   if(level==='crítica'||['overdue','today','next7'].includes(dueBucket))rows.push({area:p.area,tag:p.tag,os:p.os,priority:level,deadline:p.deadline,remaining,report_age:elapsed!==null&&elapsed>=0?elapsed:null});
  }
 }
 const rank=p=>{const i=PRIORITIES.indexOf(p);return i<0?4:i;};
 rows.sort((a,b)=>rank(a.priority)-rank(b.priority)||(a.remaining??Infinity)-(b.remaining??Infinity)||(b.report_age??-1)-(a.report_age??-1)||a.area.localeCompare(b.area,'pt-BR'));
 return {available:true,complete:missing===0,missing,priority,deadlines,age,attention_total:rows.length,attention:rows.slice(0,50)};
}

// Reliability overview uses active saved reports, not an equipment registry.
// No predictive diagnosis or assertion of effective correction is inferred.
export function radarEquipmentPoints(doc){
 if(!Array.isArray(doc?.records))throw Error('Revisão sem pontos');
 return doc.records.map(p=>({
  area:text(p?.area)||text(doc.meta?.reportArea),tag:text(p?.tag),equipment:text(p?.equipment),
  os:text(p?.pointWorkOrder)||text(doc.meta?.workOrder),
  problem:text(p?.problem),status:key(p?.status),priority:key(p?.priority),
  date:calendarDay(doc.meta?.date)!==null?doc.meta.date:null,
  completionDate:calendarDay(p?.completionDate)!==null?p.completionDate:null,
  completionWork:!!text(p?.completionWork),completionBy:!!text(p?.completionBy)
 }));
}
export function radarEquipment(plan,counts,reportIds={}){
 const groups=new Map();let missing=0,unidentified=0;
 for(const id of new Set(plan.entries)){
  const points=id&&counts.get(id)?.equipmentPoints;
  if(!Array.isArray(points)){missing++;continue;}
  for(const p of points){
   if(!p.area||!p.tag){unidentified++;continue;}
   const identity=JSON.stringify([key(p.area),key(p.tag)]);
   if(!groups.has(identity))groups.set(identity,{area:p.area,tag:p.tag,equipment:new Set(),orders:new Set(),total:0,open:0,critical:0,corrected:0,documentationReview:0,unknown:0,history:[]});
   const g=groups.get(identity);g.total++;
   if(p.equipment)g.equipment.add(p.equipment);if(p.os)g.orders.add(key(p.os));
   if(['pendente','em acompanhamento'].includes(p.status)){g.open++;if(p.priority==='crítica')g.critical++;}
   else if(p.status==='corrigido'){g.corrected++;if(!p.completionDate||!p.completionWork||!p.completionBy)g.documentationReview++;}
   else if(p.status!=='sem pendência')g.unknown++;
   g.history.push({date:p.date,os:p.os,problem:p.problem,status:p.status,report_id:reportIds[id]||null});
  }
 }
 const rows=[...groups.values()].sort((a,b)=>b.critical-a.critical||b.open-a.open||b.total-a.total||a.tag.localeCompare(b.tag,'pt-BR'));
 const total=rows.reduce((a,g)=>a+g.total,0);
 return {complete:missing===0,missing,unidentified,equipment_count:rows.length,critical_equipment:rows.filter(g=>g.critical>0).length,identified_points:total,corrected_points:rows.reduce((a,g)=>a+g.corrected,0),documentation_review:rows.reduce((a,g)=>a+g.documentationReview,0),displayed:Math.min(rows.length,200),equipment:rows.slice(0,200).map(g=>({...g,equipment:[...g.equipment].slice(0,5),orders:g.orders.size,history:g.history.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,20)}))};
}
