import {createHash} from 'node:crypto';
import {approvedMember,teamDb} from '../team-auth.mjs';
import '../weekly-v2-core.js';
const C=globalThis.VistoriaWeeklyCore;
const roster={'edriel':['A','Eletricista'],'lawander':['A','Instrumentista'],'cristiano':['B','Eletricista'],'aley':['B','Instrumentista'],'jhonatas':['C','Eletricista'],'romulo':['C','Instrumentista'],'elies':['D','Eletricista'],'joao lucas':['D','Instrumentista']};
const clean=(v,n=500)=>String(v??'').trim().slice(0,n);
const normalized=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const eq=v=>encodeURIComponent(String(v));
const uuid=v=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
async function pageAll(db,path){const out=[];for(let i=0;i<20;i++){const page=await db(path+'&limit=500&offset='+(i*500));if(!Array.isArray(page))throw Error('Resposta inválida');out.push(...page);if(page.length<500)return out;}throw Error('Semana acima do limite de consulta');}
export function makeHandler({auth=approvedMember,db=teamDb}={}){
 return async function handler(req,res){
  res.setHeader('Cache-Control','no-store');const reply=(s,b)=>res.status(s).json(b);
  try{
   const member=await auth(req);if(!member)return reply(403,{error:'Entre com sua conta Google aprovada.'});
   const admin=member.role==='admin',tech=clean(member.technician_name,120)||clean(member.email,120);
   let sheetRef=null;try{sheetRef=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=payload,updated_at&limit=1'))?.[0]||null;}catch{/* mantém funcionamento se a planilha estiver indisponível */}
   const source=sheetRef?.payload?.source_id==='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk'?sheetRef.payload:null, candidate=(source?.roster||{})[normalized(tech)];const team=Array.isArray(candidate)&&['A','B','C','D','ADM'].includes(candidate[0])&&['Eletricista','Instrumentista','Outro'].includes(candidate[1])?candidate:null;
   const week=String(req.method==='GET'?req.query?.week:req.body?.week||'');
   if(!C.validDate(week)||C.monday(week)!==week)return reply(400,{error:'Informe a segunda-feira da semana.'});
   if(req.method==='GET'){
    const previousWeek=C.addDays(week,-7), visibility=admin?'':'&actor_subject=eq.'+eq(member.google_subject);
    const [plans,logs,previousLogs]=await Promise.all([pageAll(db,'vistoria_weekly_plans?week=eq.'+eq(week)+'&order=scheduled.asc.nullslast,id.asc'),pageAll(db,'vistoria_weekly_logs?week=eq.'+eq(week)+(admin?'':'&actor_subject=eq.'+eq(member.google_subject))+'&order=date.desc,id.asc'),pageAll(db,'vistoria_weekly_logs?week=eq.'+eq(previousWeek)+visibility+'&order=date.desc,id.asc')]);
    const refList=k=>Array.isArray(source?.[k])?source[k].filter(v=>typeof v==='string').slice(0,1000):[];
    let original=null;try{const row=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload,original_updated_at&limit=1'))?.[0],p=row?.original_payload;if(p?.source_id==='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk'){const all=Array.isArray(p.logs)?p.logs:[],visible=all.filter(l=>admin||normalized(l.technician)===normalized(tech));const previous=C.addDays(week,-7);original={source_id:p.source_id,source_title:p.source_title,groups:(p.groups||[]).map(g=>({...g,items:g.items.map(x=>({...x,technicians:admin?x.technicians:x.technicians.filter(t=>normalized(t.name)===normalized(tech)),total_minutes:admin?x.total_minutes:x.technicians.filter(t=>normalized(t.name)===normalized(tech)).reduce((n,t)=>n+(t.minutes||0),0)}))})),updated_at:row.original_updated_at,plan:Array.isArray(p.plan)?p.plan:[],logs:visible.filter(l=>l.date>=week&&l.date<C.addDays(week,7)),previous:visible.filter(l=>l.date>=previous&&l.date<week),teams:Array.isArray(p.teams)?p.teams:[],vacations:admin&&Array.isArray(p.vacations)?p.vacations:[],cycles:Array.isArray(p.cycles)?p.cycles:[]};}}catch{/* mantém apontamento em caso de falha da referência */}
    return reply(200,{plans,logs,previousLogs,original,member:{name:tech,admin,shift:team?.[0]||'',specialty:team?.[1]||''},sheetReference:{updated_at:source?sheetRef?.updated_at:null,source_title:source?.source_title||null,areas:refList('areas'),tags:refList('tags'),orders:refList('orders'),descriptions:refList('descriptions')}});
   }
   if(req.method!=='POST')return reply(405,{error:'Método inválido'});
   const b=req.body||{};
   if(b.action==='import'){
    if(!admin)return reply(403,{error:'Importação reservada à administração.'});
    if(typeof b.csv!=='string'||b.csv.length>2000000)return reply(400,{error:'Arquivo inválido.'});
    let rows;try{rows=C.parsePlan(b.csv,week);}catch(e){return reply(400,{error:e.message})}
    if(rows.length>1500)return reply(400,{error:'Limite de 1500 operações por arquivo.'});
    const records=rows.map(r=>({...r,operation_key:createHash('sha256').update(JSON.stringify([r.os,normalized(r.description),normalized(r.tag),r.scheduled])).digest('hex'),created_by:member.google_subject}));
    await db('vistoria_weekly_plans?on_conflict=week,operation_key',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,missing=default,return=minimal'},body:JSON.stringify(records)});
    return reply(200,{ok:true,imported:records.length});
   }
   if(b.action==='log'){
    if(!uuid(String(b.id||''))||!C.validDate(b.date)||C.monday(b.date)!==week)return reply(400,{error:'Data ou ID inválido.'});
    const shift=team?.[0]||clean(b.shift),specialty=team?.[1]||clean(b.specialty);
    if(!['A','B','C','D','ADM'].includes(shift)||!['Eletricista','Instrumentista','Outro'].includes(specialty)||!['Concluída','Em andamento','Pendente'].includes(b.status))return reply(400,{error:'Confira turno, especialidade e situação.'});
    let d;try{d=C.duration(b.start,b.end,b.pause);}catch(e){return reply(400,{error:e.message})}
    let os=clean(b.os,40),description=clean(b.description),tag=clean(b.tag,100),area=clean(b.area,120)||C.areaFromTag(tag),plan_id=null;
    if(b.plan_id){
     if(!uuid(b.plan_id))return reply(400,{error:'Operação inválida'});
     const plan=(await db('vistoria_weekly_plans?id=eq.'+eq(b.plan_id)+'&week=eq.'+eq(week)+'&limit=1'))[0];
     if(!plan)return reply(404,{error:'OS planejada não encontrada nesta semana'});
     ({os,description,tag,area}=plan);plan_id=plan.id;
    }
    if(!/^[A-Za-z0-9.-]{1,40}$/.test(os)||!description)return reply(400,{error:'Informe OS e descrição'});
    const report_id=clean(b.report_id,100);
    if(report_id&&!/^[A-Za-z0-9_-]{1,100}$/.test(report_id))return reply(400,{error:'ID de vistoria inválido'});
    const payload={id:b.id,week,plan_id,os,description,tag,area,date:b.date,actor_subject:member.google_subject,technician:tech,shift,specialty,...d,status:b.status,notes:clean(b.notes,2000),impact:clean(b.impact,120)||'Não informado',report_id};
    delete payload.minutes;
    // Existing sheet rows are reference-only; prevent a new overlapping entry before the database validation.
    let historic=null;try{historic=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;historic=historic?.source_id==='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk'?historic.logs:null;}catch{/* database still checks app entries */}
    if(Array.isArray(historic)){
      const original=historic.map(C.originalLog).filter(h=>normalized(h.technician)===normalized(tech));
      const collision=original.some(h=>C.overlaps(h,payload));
      if(collision)return reply(409,{error:'Já existe apontamento nesse horário na planilha original. Confira o histórico consolidado antes de registrar novamente.'});
      const existing=await pageAll(db,'vistoria_weekly_logs?actor_subject=eq.'+eq(member.google_subject)+'&date=eq.'+eq(payload.date)+'&order=id.asc');
      const unique=C.consolidate(existing.filter(l=>l.id!==payload.id),historic.filter(h=>normalized(h.technician)===normalized(tech)&&h.date===payload.date));
      const used=unique.rows.reduce((n,h)=>n+Number(h.minutes||0),0);
      if(used+d.minutes>720)return reply(409,{error:'O HH existente na planilha mais este lançamento ultrapassa 12 horas no plantão.'});
    }
    try{const saved=await db('rpc/vistoria_weekly_insert_log',{method:'POST',body:JSON.stringify({p:payload})});return reply(200,{ok:true,log:saved})}
    catch(e){return reply(409,{error:'Apontamento não confirmado. Confira sobreposição de horários e limite de 12 HH ou tente novamente.'})}
   }
   return reply(400,{error:'Ação inválida'});
  }catch(e){console.warn('[Apontamento]',e.message);return reply(503,{error:'Módulo semanal indisponível. Nenhum dado foi confirmado.'})}
 };
}
export default makeHandler();
