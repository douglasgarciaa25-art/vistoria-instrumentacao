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
