import {canReceiveProfileNotice,normalizeProfile,inProfileScope} from './professional-profile-core.mjs';
const text=(v,n=160)=>typeof v==='string'?v.normalize('NFC').trim().replace(/\s+/g,' ').slice(0,n):'';
const key=v=>text(v,4000).toLocaleLowerCase('pt-BR');
const date=v=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(v||''))return null;const n=Date.parse(v+'T12:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v?n:null;};
const unit=v=>['bv','dw'].includes(key(v))?key(v):'';
const photoReference=p=>!!p&&(Number.isInteger(p.teamPhotoIndex)&&p.teamPhotoIndex>=0||typeof p.src==='string'&&/^data:image\/(jpeg|png|webp);base64,/i.test(p.src));
export function reportNoticePoints(doc){
 if(!Array.isArray(doc?.records))throw Error('Relatório inválido');
 const reportArea=text(doc.meta?.reportArea);
 const reportDate=text(doc.meta?.date,10);
 return doc.records.flatMap(p=>{
  const point_id=text(p?.pointId),pointArea=text(p?.area);
  if(!/^[A-Za-z0-9:_-]{8,160}$/.test(point_id))return [];
  if(unit(reportArea)&&unit(pointArea)&&unit(reportArea)!==unit(pointArea))return [];
  const area=reportArea||pointArea;if(!area)return [];
  const problem=typeof p.problem==='string'&&p.problem.length<=4000?key(p.problem):'';
  const status=key(p.status),priority=key(p.priority),completionDate=text(p.completionDate,10);
  const documented=date(completionDate)!==null&&!!text(p.completionWork)&&!!text(p.completionBy);
  const hasAfterReference=Array.isArray(p.photos)&&p.photos.some(photo=>photoReference(photo)&&/\b(ap[oó]s|depois|corre[cç][aã]o conclu[ií]da)\b/i.test(String(photo.caption||'')));
  return [{point_id,area,point_area:pointArea,tag:text(p.tag),os:text(p.pointWorkOrder||doc.meta?.workOrder,100),status,priority,problem,report_date:reportDate,completion_date:completionDate,documented,has_after_reference:hasAfterReference}];
 });
}
export function profileCurrentNotices(member,profile,rows,day,{complete=false,max=100}={}){
 const now=date(day);if(now===null||member?.status!=='approved'||!profile||!Array.isArray(rows))return [];
 let p;try{p=normalizeProfile(profile);}catch{return [];}
 const permitted=(kind,row)=>{
  if(p.job==='technician'&&!inProfileScope(p,row.area))return false;
  return canReceiveProfileNotice(member,p,{kind,area:row.area,subject:row.owner_subject});
 };
 const items=[],seen=new Set(),push=(kind,row,detail)=>{
  if(!permitted(kind,row))return;
  const id=JSON.stringify([kind,row.report_id,row.point_id]);
  if(seen.has(id))return;seen.add(id);
  items.push({id,kind,report_id:row.report_id,point_id:row.point_id,area:row.area,tag:row.tag,os:row.os,detail});
 };
 const groups=new Map(),used=new Set();
 for(const row of rows){
  if(!row?.report_id||!row.point_id||!row.area)continue;
  const open=['pendente','em acompanhamento'].includes(row.status);
  if(open)push('pending',row,'Ponto em aberto em vistoria salva');
  if(open&&['alta','crítica'].includes(row.priority))push('anomaly',row,'Prioridade '+row.priority+' registrada');
  if(row.status==='corrigido'){
   if(!row.documented||!row.has_after_reference)push('evidence',row,'Revisar dados e identificação da evidência após a correção');
   const when=date(row.completion_date);if(row.documented&&when!==null&&when<=now&&now-when<=6*86400000)push('correction',row,'Correção registrada em '+row.completion_date);
  }
  const when=date(row.report_date);
  if(!complete||!row.tag||!row.os||!row.problem||row.status==='sem pendência'||when===null||when>now||now-when>29*86400000||used.has(row.point_id))continue;
  used.add(row.point_id);
  const k=JSON.stringify([key(row.area),key(row.tag),row.problem]);
  if(!groups.has(k))groups.set(k,[]);
  groups.get(k).push(row);
 }
 if(complete)for(const group of groups.values()){
  if(group.length<3||new Set(group.map(r=>key(r.os))).size<3||new Set(group.map(r=>r.report_date)).size<2)continue;
  const row=group.filter(r=>permitted('recurrence',r)).sort((a,b)=>b.report_date.localeCompare(a.report_date))[0];
  if(row)push('recurrence',row,group.length+' registros semelhantes em 30 dias; investigar, sem diagnóstico presumido');
 }
 const rank={anomaly:0,pending:1,evidence:2,recurrence:3,correction:4};
 return items.sort((a,b)=>(rank[a.kind]??99)-(rank[b.kind]??99)||a.area.localeCompare(b.area)||a.tag.localeCompare(b.tag)).slice(0,max);
}
