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
