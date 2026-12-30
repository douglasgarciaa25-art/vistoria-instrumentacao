import {createHash} from 'node:crypto';
import {provisionArea,archiveArea} from '../weekly-area-provision.mjs';
import {registeredAreaSpecs,registeredGroup,validAreaUnit} from '../weekly-area-registry.mjs';
import {approvedMember,teamDb} from '../team-auth.mjs';
import '../weekly-v2-core.js';
import fastSyncHandler from './weekly-fast-sync.mjs';
import {runHoursImmediate,moveWeeklyOrderDay,markWeeklyNotExecuted,justifyWeeklyDifference,googleAdapter,nativeManager,reconcileManagerHours} from '../weekly-fast-sync.mjs';
import {runRosterImmediate,pairedRosterTargets} from '../weekly-roster-server.mjs';
import {drainHoursPush} from '../vistoria-push-server.mjs';
async function syncHoursAndNotify(id,options){const result=await runHoursImmediate(id,options);if(result.state==='synced'&&!options.reconcileOnly){try{await drainHoursPush(id,{db:options.db});}catch{/* Notification failure never changes confirmed HH. */}}return result;}
const C=globalThis.VistoriaWeeklyCore;
const roster={'edriel':['A','Eletricista'],'lawander':['A','Instrumentista'],'cristiano':['B','Eletricista'],'aley':['B','Instrumentista'],'jhonatas':['C','Eletricista'],'romulo':['C','Instrumentista'],'elies':['D','Eletricista'],'joao lucas':['D','Instrumentista']};
const clean=(v,n=500)=>String(v??'').trim().slice(0,n);
const normalized=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const eq=v=>encodeURIComponent(String(v));
export const currentProgrammingWeek=(now=new Date())=>C.monday(new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now));
const uuid=v=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
async function pageAll(db,path){const out=[];for(let i=0;i<20;i++){const page=await db(path+'&limit=500&offset='+(i*500));if(!Array.isArray(page))throw Error('Resposta inválida');out.push(...page);if(page.length<500)return out;}throw Error('Semana acima do limite de consulta');}
export async function readLiveManager(unit,tools=googleAdapter()){
 const liveWeek=currentProgrammingWeek();
 const spreadsheet_id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
 if(!validAreaUnit(unit))throw Error('Área inválida.');
 const metadata=(await tools.mcp__Google_Drive__get_spreadsheet_metadata({spreadsheet_id})).result;
 const read=async planned=>{
  const name=registeredAreaSpecs(metadata.sheets)[unit]?.[String(planned)]?.[1];if(!name)throw Error('Área não cadastrada.');
  const sheet=metadata.sheets?.find(s=>s.properties?.title===name)?.properties;
  const columns=sheet?.gridProperties?.columnCount,rows=sheet?.gridProperties?.rowCount;
  if(!Number.isInteger(columns)||columns<10||columns>200||!Number.isInteger(rows)||rows<35||rows>10000)throw Error('Estrutura do painel indisponível.');
  let col='',n=columns;while(n){n--;col=String.fromCharCode(65+n%26)+col;n=Math.floor(n/26);}
  const {values}=(await tools.mcp__Google_Drive__get_spreadsheet_range({spreadsheet_id,sheet_name:name,range:'A1:'+col+rows})).result;
  const header=values?.[1]||[],start=planned?6:5,total=header.findIndex((v,i)=>i>=start&&String(v??'').trim()==='Total');
  if(header.slice(0,5).join('|')!=='Ordem|TxtDesc.Oper.|Programação|Loc.instalação|'+(planned?'HH Estimado':'HH')||total<=start||(total-start)%3)throw Error('Colunas de HH não confirmadas.');
  const str=v=>String(v??'').trim(),minutes=v=>{const m=str(v).match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);return m?Number(m[1])*60+Number(m[2])+Number(m[3]||0)/60:null;};
  const starts=Array.from({length:(total-start)/3},(_,i)=>start+i*3),techs=starts.map(i=>str(header[i])),active_techs=techs.filter(n=>n&&!n.startsWith('[INATIVO] '));
  const items=values.slice(2).filter(r=>str(r[0])&&str(r[1])).map(r=>({os:str(r[0]),description:str(r[1]),day:str(r[2]),tag:str(r[3]),executed:planned?str(r[5]):'',total_minutes:minutes(r[total]),technicians:starts.map((j,k)=>({name:techs[k],start:str(r[j]),end:str(r[j+1]),minutes:minutes(r[j+2])}))}));
  const manager=planned?await nativeManager(tools,spreadsheet_id,name,values,total):null;
  if(planned&&!manager)throw Error('Quadro gerencial não confirmado na planilha.');
  return {unit,planned,techs,active_techs,items,manager};
 };
 const [planned,corrective]=await Promise.all([read(true),read(false)]);
 const manager=C.activeManager(reconcileManagerHours(planned,corrective),planned.active_techs);
 return {...manager,justifications:C.scopeManagerJustifications(manager.justifications,[planned,corrective],liveWeek),unplanned_orders:C.managerUnplanned(corrective)};
}
export function makeHandler({auth=approvedMember,db=teamDb,rosterSync=runRosterImmediate,hoursSync=syncHoursAndNotify,dayMove=moveWeeklyOrderDay,notExecuted=markWeeklyNotExecuted,justifyDifference=justifyWeeklyDifference,liveManager=readLiveManager,areaProvision=provisionArea,areaArchive=archiveArea}={}){
 return async function handler(req,res){
  res.setHeader('Cache-Control','no-store');const reply=(s,b)=>res.status(s).json(b);
  try{
   const member=await auth(req);if(!member)return reply(403,{error:'Entre com sua conta Google aprovada.'});
   if(req.method==='POST'&&req.body?.offline_subject!==undefined&&req.body.offline_subject!==member.google_subject)return reply(403,{error:'Conta do apontamento local diferente da sessão atual.'});
   const admin=member.role==='admin',tech=clean(member.technician_name,120)||clean(member.email,120);
   let sheetRef=null;try{sheetRef=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=payload,updated_at&limit=1'))?.[0]||null;}catch{/* mantém funcionamento se a planilha estiver indisponível */}
   const source=sheetRef?.payload?.source_id==='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk'?sheetRef.payload:null, candidate=(source?.roster||{})[normalized(tech)];const team=Array.isArray(candidate)&&['A','B','C','D','ADM'].includes(candidate[0])&&['Eletricista','Instrumentista','Outro'].includes(candidate[1])?candidate:null;
   const week=String(req.method==='GET'?req.query?.week:req.body?.week||'');
   if(!C.validDate(week)||C.monday(week)!==week)return reply(400,{error:'Informe a segunda-feira da semana.'});
   if(req.method==='POST'&&req.body?.action==='area-create'){
    if(!admin)return reply(403,{error:'Cadastro de áreas reservado ao administrador.'});
    if(week!==currentProgrammingWeek())return reply(409,{error:'Selecione a semana atual para cadastrar uma área.'});
    try{return reply(200,await areaProvision({name:req.body.name,technicians:req.body.technicians,week,actor:member.google_subject},{db}));}catch(e){return reply(409,{error:String(e.message||'Não foi possível cadastrar a área.').slice(0,300)});}
   }
   if(req.method==='POST'&&req.body?.action==='area-archive'){
    if(!admin)return reply(403,{error:'Exclusão de áreas reservada ao administrador.'});
    if(week!==currentProgrammingWeek())return reply(409,{error:'Selecione a semana atual.'});
    const unit=req.body.unit;
    if(!validAreaUnit(unit)||['BV','DW'].includes(unit)||req.body.confirm!==unit)return reply(400,{error:'Área inválida, protegida ou não confirmada.'});
    try{return reply(200,await areaArchive({unit,actor:member.google_subject},{db}));}catch(e){return reply(409,{error:String(e.message||'Não foi possível arquivar a área.').slice(0,300)});}
   }
   if(req.method==='POST'&&req.body?.action==='manager-history-list'){
    const offset=Number(req.body.offset??0);if(!Number.isSafeInteger(offset)||offset<0||offset>10000||offset%40)return reply(400,{error:'Página inválida'});
    const rows=await db('vistoria_weekly_manager_archive?select=week,unit,captured_at&order=week.desc,unit.asc&limit=40&offset='+offset);
    return reply(200,{weeks:rows||[],current_week:currentProgrammingWeek(),next_offset:rows?.length===40?offset+40:null});
   }
   if(req.method==='POST'&&req.body?.action==='manager-history-get'){
    const selected=String(req.body.archive_week||''),unit=String(req.body.unit||'');
    if(!C.validDate(selected)||C.monday(selected)!==selected||(unit!=='ALL'&&!validAreaUnit(unit)))return reply(400,{error:'Selecione semana e área válidas.'});
    const found=await db('vistoria_weekly_manager_archive?select=week,unit,captured_at,groups&week=eq.'+eq(selected)+(unit==='ALL'?'':'&unit=eq.'+eq(unit))+'&order=unit.asc&limit=40');
    const rows=(found||[]).filter(r=>r.week===selected&&(unit==='ALL'||r.unit===unit));
    if(unit!=='ALL'&&!['BV','DW'].includes(unit)&&!rows.length){const source=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;if(!registeredGroup(source?.groups,unit))return reply(400,{error:'Área não cadastrada.'});}
    if(!rows?.length)return reply(404,{error:'Ainda não há arquivo confirmado para esta semana.'});
    if(unit==='ALL'&&(!rows.some(r=>r.unit==='BV')||!rows.some(r=>r.unit==='DW')))return reply(409,{error:'Consolidado indisponível: falta confirmar o arquivo de uma das áreas.'});
    return reply(200,{archives:rows,current_week:currentProgrammingWeek()});
   }
   // Do not attribute the live reused sheet to a different calendar week.
   const archiveFor=async(unit,w)=>(await db('vistoria_weekly_manager_archive?unit=eq.'+eq(unit)+'&week=eq.'+eq(w)+'&select=groups&limit=1'))?.[0]?.groups||[];
   const markerAhead=(transitions,unit,w)=>{const m=String(transitions?.[unit]?.marker||'').match(/^SEMANA (\d{4}-\d{2}-\d{2}) \| (PRONTA|EM PREPARAÇÃO)$/);return !!m&&C.validDate(m[1])&&C.monday(m[1])===m[1]&&m[1]>w;};
   const periodReady=async(b,groups,unit,transitions)=>!!b&&!markerAhead(transitions,unit,b.week)&&(b.week===currentProgrammingWeek()||b.signature===C.directSignature(groups,unit)&&!C.directMassReset(await archiveFor(unit,b.week),groups,unit));
   const bindingFor=async unit=>(await db('vistoria_weekly_direct_binding?unit=eq.'+eq(unit)+'&select=unit,week,signature&limit=1'))?.[0];
   const requireConfirmed=async unit=>{const b=await bindingFor(unit);if(!b||b.week!==week)throw Error('Aguardando atualização da programação da semana na planilha. Nenhum registro alterado.');if(week!==currentProgrammingWeek()){const source=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;if(source?.source_id!=='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk'||!await periodReady(b,source.groups||[],unit))throw Error('Programação alterada. Aguarde a confirmação da nova semana.');}return b;};
   if(req.method==='POST'&&req.body?.action==='direct-manager-pdf'){
    const unit=req.body.unit;if(!validAreaUnit(unit))return reply(400,{error:'Selecione uma área válida.'});
    try{const b=await bindingFor(unit);if(!b||b.week!==week||(week!==currentProgrammingWeek()&&!(await requireConfirmed(unit).catch(()=>null)))){const saved=(await db('vistoria_weekly_manager_archive?unit=eq.'+eq(unit)+'&week=eq.'+eq(week)+'&select=groups&limit=1'))?.[0];const manager=saved?.groups?.find(g=>g.planned)?.manager;if(!manager)return reply(409,{error:'Semana sem arquivo confirmado.'});return reply(200,{manager:{...manager,justifications:C.scopeManagerJustifications(manager.justifications,saved.groups,week),unplanned_orders:C.managerUnplanned(saved.groups.find(g=>g.planned===false&&g.unit===unit))},confirmed:true});}if(week!==currentProgrammingWeek()){const source=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;const g=source?.groups?.find(x=>x.unit===unit&&x.planned);if(!g?.manager||!await periodReady(b,source.groups,unit))return reply(409,{error:'Programação vinculada não confirmada.'});return reply(200,{manager:{...C.activeManager(g.manager,g.techs),justifications:C.scopeManagerJustifications(g.manager.justifications,source.groups.filter(x=>x.unit===unit),week),unplanned_orders:C.managerUnplanned(source.groups.find(x=>x.unit===unit&&x.planned===false))},confirmed:true});}return reply(200,{manager:await liveManager(unit),confirmed:true});}catch(e){return reply(503,{error:'Não foi possível consultar a planilha atual. '+e.message});}
   }
   if(req.method==='POST'&&req.body?.action==='sync-own-status'){
    const own='actor=eq.'+eq(member.google_subject)+'&state=in.(pending,conflict)&select=id,state&order=id.asc';
    let jobs=await pageAll(db,'vistoria_weekly_direct_jobs?'+own);
    let rosterJobs=await pageAll(db,'vistoria_weekly_roster_jobs?'+own);
    if(req.body.retry===true){
     for(const j of jobs.filter(j=>j.state==='pending').slice(0,3)){try{await hoursSync(j.id,{db});}catch{}}
     if(admin)for(const j of rosterJobs.filter(j=>j.state==='pending').slice(0,1)){try{await rosterSync(j.id,{db});}catch{}}
     jobs=await pageAll(db,'vistoria_weekly_direct_jobs?'+own);rosterJobs=await pageAll(db,'vistoria_weekly_roster_jobs?'+own);
    }
    const reference=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload,original_updated_at&limit=1'))?.[0];
    const available=reference?.original_payload?.source_id==='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
    return reply(200,{available,pending:[...jobs,...rosterJobs].filter(j=>j.state==='pending').length,conflicts:[...jobs,...rosterJobs].filter(j=>j.state==='conflict').length});
   }
   if(req.method==='POST'&&req.body?.action==='direct-justify-difference'){
    const b=req.body;
    if(!validAreaUnit(b.unit)||typeof b.signature!=='string'||typeof b.row_key!=='string'||typeof b.technician!=='string'||typeof b.reason!=='string'||!b.reason.trim()||b.reason.trim().length>1000||!Number.isSafeInteger(b.expected_planned)||!Number.isSafeInteger(b.expected_actual)||b.expected_planned<0||b.expected_actual<=0||b.expected_planned===b.expected_actual)return reply(400,{error:'Informe uma justificativa válida para a diferença de HH.'});
    try{await requireConfirmed(b.unit);return reply(200,{ok:true,...await justifyDifference({unit:b.unit,rowKey:b.row_key,week,signature:b.signature,actor:member.google_subject,technician:b.technician,registeredBy:tech,reason:b.reason,expectedPlanned:b.expected_planned,expectedActual:b.expected_actual},{db})});}catch(e){return reply(409,{error:e.message});}
   }
   if(req.method==='POST'&&req.body?.action==='direct-not-executed'){
    const b=req.body;
    if(!validAreaUnit(b.unit)||typeof b.signature!=='string'||typeof b.row_key!=='string'||typeof b.technician!=='string'||typeof b.reason!=='string'||!b.reason.trim()||b.reason.trim().length>1000)return reply(400,{error:'Informe a OS, o técnico e a justificativa (até 1000 caracteres).'});
    if(b.offline_expected_hours!==undefined&&(!Number.isFinite(b.offline_expected_hours)||b.offline_expected_hours<0))return reply(400,{error:'Referência local de HH inválida.'});
    if(b.offline_previous_line!==undefined&&(typeof b.offline_previous_line!=='string'||b.offline_previous_line.length>3000))return reply(400,{error:'Referência local de justificativa inválida.'});
    try{await requireConfirmed(b.unit);return reply(200,{ok:true,...await notExecuted({unit:b.unit,rowKey:b.row_key,week,signature:b.signature,actor:member.google_subject,technician:b.technician,registeredBy:clean(member.technician_name,120),reason:b.reason,...(b.offline_previous_line!==undefined?{offlinePreviousLine:b.offline_previous_line}:{}),...(b.offline_expected_hours!==undefined?{offlineExpectedHours:b.offline_expected_hours}:{})},{db})});}catch(e){return reply(409,{error:e.message});}
   }
   if(req.method==='POST'&&req.body?.action==='direct-move-day'){
    const b=req.body;
    if(!validAreaUnit(b.unit)||typeof b.planned!=='boolean'||typeof b.signature!=='string'||typeof b.row_key!=='string'||!['SEGUNDA','TERÇA','QUARTA','QUINTA','SEXTA','SÁBADO','DOMINGO'].includes(b.day))return reply(400,{error:'Selecione uma OS e um dia da semana atual.'});
    if(typeof b.reason!=='string'||!b.reason.trim()||b.reason.trim().length>1000)return reply(400,{error:'Informe a justificativa do remanejamento (até 1000 caracteres).'});
    try{await requireConfirmed(b.unit);return reply(200,{ok:true,...await dayMove({unit:b.unit,planned:b.planned,rowKey:b.row_key,day:b.day,week,signature:b.signature,actor:member.google_subject,registeredBy:member.technician_name||member.email||member.google_subject,reason:b.reason.trim()},{db})});}catch(e){return reply(409,{error:e.message});}
   }
   if(req.method==='POST'&&req.body?.action==='direct-retry'){
    const id=String(req.body.id||'');if(!uuid(id))return reply(400,{error:'Envio inválido.'});
    const reconcile=req.body.reconcile===true;
     const job=(await db('vistoria_weekly_direct_jobs?id=eq.'+eq(id)+(admin&&reconcile?'':'&actor=eq.'+eq(member.google_subject))+'&select=id,state&limit=1'))?.[0];
    if(!job)return reply(404,{error:'Envio não encontrado.'});
    if(job.state==='conflict'&&reconcile)return reply(200,{ok:true,...await hoursSync(id,{db,reconcileOnly:true})});
     if(job.state!=='pending')return reply(200,{ok:true,state:job.state});
    return reply(200,{ok:true,...await hoursSync(id,{db})});
   }
   if(req.method==='POST'&&req.body?.action==='roster-change'){
    if(!admin)return reply(403,{error:'Gerenciamento de nomes reservado ao administrador.'});
    const b=req.body,unit=b.unit,planned=b.planned,operation=b.operation,old_name=clean(b.old_name,120),new_name=clean(b.new_name,80);
    if(!uuid(String(b.id||''))||!validAreaUnit(unit)||typeof planned!=='boolean'||!['add','remove','replace','remove-empty','rename'].includes(operation))return reply(400,{error:'Solicitação de equipe inválida.'});
    if(['remove-empty','rename'].includes(operation)&&week!==currentProgrammingWeek())return reply(409,{error:'Atualize a semana vigente antes de alterar a equipe.'});
    const previous=(await db('vistoria_weekly_roster_jobs?id=eq.'+eq(b.id)+'&actor=eq.'+eq(member.google_subject)+'&limit=1'))?.[0];if(previous)return reply(200,{ok:true,state:previous.state});
    const p=(await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;
    if(p?.source_id!=='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk')return reply(503,{error:'Planilha correta indisponível.'});
    const g=p.groups?.find(x=>x.unit===unit&&x.planned===planned),names=g?.techs||[],active=names.filter(x=>x&&!x.startsWith('[INATIVO] '));
    if(!g||g.read_only||!registeredGroup(p.groups,unit)||JSON.stringify(names)!==JSON.stringify(b.expected_techs))return reply(409,{error:'Equipe mudou. Atualize a tela.'});
    if(operation!=='add'&&!active.includes(old_name))return reply(400,{error:'Selecione um técnico ativo.'});
    const key=x=>normalized(x).replace(/[^a-z0-9]/g,'');
    if(!['remove','remove-empty'].includes(operation)&&(!/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,79}$/u.test(new_name)||names.some(x=>(operation!=='rename'||x!==old_name)&&key(x.replace(/^\[INATIVO\] /,''))===key(new_name))))return reply(400,{error:'Nome inválido ou já existe na equipe/histórico.'});
    if(['add','replace'].includes(operation)&&names.length>=40)return reply(409,{error:'Limite de colunas atingido.'});
    let targets;try{targets=pairedRosterTargets(p.groups,unit,planned,operation,old_name,new_name);}catch(e){return reply(409,{error:e.message});}
    try{await db('vistoria_weekly_roster_jobs',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({id:b.id,unit,planned,week,operation,old_name:operation==='add'?'':old_name,new_name:['remove','remove-empty'].includes(operation)?'':new_name,expected_techs:targets,actor:member.google_subject})});}catch(e){if(/Falha no banco da equipe: (400|409)/.test(String(e.message)))return reply(409,{error:'Há uma alteração de equipe ou apontamento em andamento. Confira os envios.'});throw e;}
    const result=await rosterSync(b.id,{db});
    return reply(200,{ok:true,state:result.state});
   }
   // Direct spreadsheet workflow, deliberately isolated from the old turn-control model.
   if(req.method==='GET'||['direct-bind','direct-log'].includes(req.body?.action)){
    let direct=null;try{
     const rows=await db('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload,original_updated_at&limit=1'), p=rows?.[0]?.original_payload;
     if(p?.source_id==='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk'){
      const groups=p.groups||[], bindings=await pageAll(db,'vistoria_weekly_direct_binding?order=unit.asc'), allJobs=await pageAll(db,'vistoria_weekly_direct_jobs?week=eq.'+eq(week)+'&order=created_at.desc,id.asc'),jobs=admin?allJobs:allJobs.filter(j=>j.actor===member.google_subject||(registeredGroup(groups,j.unit)&&groups.some(g=>g.unit===j.unit&&g.planned===j.planned&&!g.read_only&&g.techs.includes(j.technician)&&!j.technician.startsWith('[INATIVO] '))));
      const rosterJobs=admin?await pageAll(db,'vistoria_weekly_roster_jobs?order=created_at.desc,id.asc'):[];
      const rosterBusy=await db('vistoria_weekly_roster_jobs?state=eq.pending&select=unit');
      direct={groups,bindings,jobs,week_transitions:p.week_transitions||{},current_week:currentProgrammingWeek(),rosterJobs:rosterJobs.map(({actor,expected_techs,...j})=>j),rosterBusy:(rosterBusy||[]).map(j=>j.unit),updated_at:rows[0].original_updated_at};
     }
    }catch(e){if(req.method==='POST')return reply(503,{error:'Referência direta indisponível. Nenhum lançamento efetuado.'});}
    if(req.method==='GET'){
     if(req.query?.direct==='1'||direct){
      if(!direct)return reply(200,{direct:null,member:{name:tech,admin,subject:member.google_subject},plans:[],logs:[],previousLogs:[]});
      let leaderPendingUnits=[];try{const configs=await db('vistoria_team_leaders?select=area,leader_subject,pending_enabled');leaderPendingUnits=[...new Set(direct.groups.map(g=>g.unit))].filter(unit=>registeredGroup(direct.groups,unit)).filter(unit=>{const cfg=configs.find(x=>x.area===unit)||configs.find(x=>x.area==='ALL');return cfg?.leader_subject===member.google_subject&&cfg.pending_enabled===true;});}catch{/* leader follow-up disabled until confirmed; hours remain available */}
      const periods=Object.fromEntries(await Promise.all([...new Set(direct.groups.map(g=>g.unit))].map(async unit=>{const b=direct.bindings.find(x=>x.unit===unit);return [unit,{week:b?.week||null,ready:await periodReady(b,direct.groups,unit,direct.week_transitions)}];})));
      // A selected historical week must never reuse the currently programmed spreadsheet.
      const visibleGroups=[];for(const [unit,period] of Object.entries(periods)){const groups=direct.groups.filter(g=>g.unit===unit);
       // A later unprogrammed week is empty, never a copy of the still-bound earlier week.
       // Preserve the bound week for automatic navigation and all stored records.
       if(period.week&&week>period.week){
        periods[unit]={...period,ready:false,unprogrammed:true,requested_week:week};
        visibleGroups.push(...groups.map(g=>({...g,items:[],manager:undefined})));
        continue;
       }
       if(period.week&&week<period.week){
        const boundWeek=period.week;let saved;
        try{const rows=await db('vistoria_weekly_manager_archive?unit=eq.'+eq(unit)+'&week=eq.'+eq(week)+'&select=groups,captured_at&limit=1');saved=rows?.[0];}catch{return reply(503,{error:'Histórico temporariamente indisponível. Tente atualizar a semana.'});}
        const pair=saved?.groups;
        const valid=Array.isArray(pair)&&pair.length===2&&pair.every(g=>g.unit===unit&&Array.isArray(g.items)&&Array.isArray(g.techs))&&pair.some(g=>g.planned===true)&&pair.some(g=>g.planned===false);
        periods[unit]={week,ready:false,archived:valid,archive_missing:!valid,bound_week:boundWeek,captured_at:valid?saved.captured_at:null};
        visibleGroups.push(...(valid?pair:groups.map(g=>({...g,items:[],manager:undefined}))));
        continue;
       }
if(period.week&&!period.ready){try{const saved=(await db('vistoria_weekly_manager_archive?unit=eq.'+eq(unit)+'&week=eq.'+eq(period.week)+'&select=groups&limit=1'))?.[0];if(Array.isArray(saved?.groups)&&saved.groups.length===2){visibleGroups.push(...saved.groups);continue;}}catch{}const b=direct.bindings.find(x=>x.unit===unit);if(b.signature!==C.directSignature(direct.groups,unit)){visibleGroups.push(...groups.map(g=>({...g,items:[],manager:undefined})));continue;}}visibleGroups.push(...groups);}
      const safeGroups=visibleGroups.map(g=>({...g,manager:admin?g.manager:(!g.read_only&&g.planned&&registeredGroup(direct.groups,g.unit)&&g.manager?Object.fromEntries(['source_sheet','source_range','captured_at','daily','weekend','metrics','justifications','validation'].filter(k=>Object.hasOwn(g.manager,k)).map(k=>[k,g.manager[k]])):undefined),technicians:undefined,own_tech:C.directTechnician(tech,g.techs),items:g.items.map(x=>({...x,team_total_minutes:x.total_minutes,technicians:admin?x.technicians:x.technicians.filter(t=>registeredGroup(direct.groups,g.unit)&&!g.read_only?g.techs.includes(t.name)&&!t.name.startsWith('[INATIVO] '):C.directTechnician(tech,g.techs)===t.name),total_minutes:admin?x.total_minutes:x.technicians.filter(t=>C.directTechnician(tech,g.techs)===t.name).reduce((n,t)=>n+Number(t.minutes||0),0)}))}));
      return reply(200,{direct:{...direct,periods,groups:safeGroups,...(admin?{area_rosters:direct.groups.map(g=>({unit:g.unit,planned:g.planned,read_only:!!g.read_only,techs:g.techs}))}:{}),signatures:Object.fromEntries([...new Set(direct.groups.map(g=>g.unit))].filter(unit=>registeredGroup(direct.groups,unit)).map(unit=>[unit,C.directSignature(direct.groups,unit)])),bindings:direct.bindings.map(b=>({unit:b.unit,week:b.week,valid:b.signature===C.directSignature(direct.groups,b.unit),confirmed_at:b.confirmed_at})),jobs:direct.jobs.map(j=>({id:j.id,unit:j.unit,week:j.week,planned:j.planned,technician:j.technician,target:j.target,start_min:j.start_min,end_min:j.end_min,state:j.state,can_reconcile:admin||j.actor===member.google_subject,detail:j.detail,created_at:j.created_at,synced_at:j.synced_at}))},member:{name:tech,admin,subject:member.google_subject,leaderPendingUnits},plans:[],logs:[],previousLogs:[]});
     }
    }else{
     if(!direct)return reply(503,{error:'Planilha correta indisponível'});
     const b=req.body,unit=b.unit;if(!registeredGroup(direct.groups,unit))return reply(400,{error:'Selecione uma área cadastrada para apontamento'});
     const signature=C.directSignature(direct.groups,unit);if(!signature)return reply(409,{error:'Programação da área indisponível'});
     const binding=direct.bindings.find(x=>x.unit===unit);
     if(direct.rosterBusy?.includes(unit))return reply(409,{error:'Equipe em atualização. Aguarde a sincronização.'});
     if(b.action==='direct-bind'){
      if(!admin)return reply(403,{error:'Confirmação reservada ao administrador'});
      if(binding?binding.week!==week||markerAhead(direct.week_transitions,unit,binding.week)||(week!==currentProgrammingWeek()&&!(await periodReady(binding,direct.groups,unit,direct.week_transitions))):['BV','DW'].includes(unit)||week!==currentProgrammingWeek()||direct.week_transitions?.[unit]?.marker!=='SEMANA '+week+' | PRONTA'||direct.groups.filter(g=>g.unit===unit).some(g=>g.items.some(x=>Number(x.total_minutes)>0||x.executed||x.technicians.some(t=>t.start||t.end))))return reply(409,{error:'Aguardando atualização da semana na planilha.'});
      if(b.confirm!==true||b.signature!==signature)return reply(409,{error:'A programação mudou. Atualize antes de confirmar a semana.'});
      const waiting=await pageAll(db,'vistoria_weekly_direct_jobs?unit=eq.'+eq(unit)+'&state=eq.pending&order=id.asc');if(waiting.length&&(!binding||binding.week!==week||binding.signature!==signature))return reply(409,{error:'Existem apontamentos aguardando sincronização. Confira antes de trocar a semana.'});
      await db('vistoria_weekly_direct_binding?on_conflict=unit',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({unit,week,signature,confirmed_by:member.google_subject,confirmed_at:new Date().toISOString()})});return reply(200,{ok:true});
     }
     if(!binding||binding.week!==week||markerAhead(direct.week_transitions,unit,binding.week)||(week!==currentProgrammingWeek()&&!(await periodReady(binding,direct.groups,unit,direct.week_transitions))))return reply(409,{error:'Aguardando atualização da programação vinculada. Nenhum lançamento efetuado.'});
     if(!uuid(String(b.id||''))||typeof b.planned!=='boolean')return reply(400,{error:'Lançamento inválido'});
     const acceptedJob=j=>({id:j.id,unit:j.unit,week:j.week,planned:j.planned,technician:j.technician,target:j.target,start_min:j.start_min,end_min:j.end_min,state:j.state,detail:j.detail||'',created_at:j.created_at,synced_at:j.synced_at||null});
     const existingJob=(await db('vistoria_weekly_direct_jobs?id=eq.'+eq(b.id)+'&actor=eq.'+eq(member.google_subject)+'&limit=1'))?.[0];if(existingJob){if(b.queue_only===true&&existingJob.state==='pending')return reply(200,{ok:true,state:'pending',job:acceptedJob(existingJob)});return reply(200,{ok:true,...(existingJob.state==='pending'?await hoursSync(b.id,{db}):{state:existingJob.state})});}
     if(b.signature!==signature)return reply(409,{error:'Programação atualizada. Atualize a lista e tente novamente.'});
     const g=direct.groups.find(x=>x.unit===unit&&x.planned===b.planned);if(!g||g.read_only)return reply(403,{error:'Área disponível apenas para consulta.'});const name=C.chooseDirectTechnician(C.directTechnician(tech,g?.techs||[]),g?.techs||[],b.technician,Boolean(g&&!g.read_only));
     if(!name||name.startsWith('[INATIVO] '))return reply(403,{error:'Selecione um técnico ativo da área.'});
     let target;const resetting=b.reset===true;const submittedAt=new Date(),localStamp=typeof b.offline_recorded_at==='string'?Date.parse(b.offline_recorded_at):NaN;
     const offlinePriority=!resetting&&b.offline_subject===member.google_subject&&Number.isFinite(localStamp)&&localStamp<=submittedAt.getTime()+300000&&localStamp>=submittedAt.getTime()-30*86400000;
     let editing=b.edit===true||resetting;const matched=g.items.filter(x=>C.directRowKey(x)===b.row_key);
     if(b.new_corrective===true&&!b.planned&&!editing){
      const os=clean(b.os,40),description=clean(b.description),tag=clean(b.tag,100),day=clean(b.day,20);
      if(!/^[A-Za-z0-9.-]{1,40}$/.test(os)||!description||!tag||!C.directDay(week,day))return reply(400,{error:'Informe OS, descrição, TAG e dia da corretiva'});
      target={os,description,tag,day,new_corrective:true};
      if(g.items.some(x=>C.directRowKey(x)===C.directRowKey(target)))return reply(409,{error:'Esta corretiva já existe. Selecione a linha cadastrada.'});
     }else{
      if(matched.length!==1)return reply(409,{error:'OS ambígua ou alterada na planilha. Atualize a lista.'});
      const x=matched[0],slot=x.technicians.find(t=>t.name===name);
      if(!slot)return reply(409,{error:'Coluna indisponível.'});
      target={os:x.os,description:x.description,tag:x.tag,day:x.day,row:x.row};
      if(offlinePriority){
       // The replay belongs to the same authenticated account, row and technician.
       // Only replace their own hours; the writer revalidates the live sheet.
       const oldStart=C.directTime(slot.start),oldEnd=C.directTime(slot.end);
       target.offline_priority=true;target.offline_previous_start=oldStart||null;target.offline_previous_end=oldEnd||null;
       editing=true;
      }else if(editing){
       const oldStart=C.directTime(slot.start),oldEnd=C.directTime(slot.end);
       if(!oldStart||!oldEnd||oldStart!==b.previous_start||oldEnd!==b.previous_end)return reply(409,{error:'Os horários anteriores mudaram ou são inválidos. Atualize antes de editar.'});
       target.previous_start=oldStart;target.previous_end=oldEnd;target.edit=true;if(resetting)target.reset=true;
       if(!resetting&&b.start===oldStart&&b.end===oldEnd&&!(g.planned&&b.executed===true&&x.executed!=='SIM'))return reply(400,{error:'Nenhum horário foi alterado.'});
      }else if(slot.start||slot.end)return reply(409,{error:'Já existem horários nesta coluna. Use Editar horas.'});
     }
     const date=C.directDay(week,target.day);if(!date)return reply(400,{error:'Dia da atividade inválido'});
     let d;try{d=C.duration(resetting?target.previous_start:b.start,resetting?target.previous_end:b.end,0);}catch(e){return reply(400,{error:e.message})}
     target.work_schedule={recorded_at:submittedAt.toISOString(),...(Number.isFinite(localStamp)&&localStamp<=submittedAt.getTime()+300000&&localStamp>=submittedAt.getTime()-30*86400000?{client_recorded_at_unverified:new Date(localStamp).toISOString(),offline_replay:true}:{}),activity_date:date,outside_recording_window:!admInHours(submittedAt),outside_activity_window:admActivityOutside(date,d.start_min,d.end_min),note:clean(b.work_schedule_note,1000)};
     // Check hours already recorded in this unit, including across midnight. BV/DW may be duplicate views.
     const base=Date.parse(date+'T00:00:00Z')/60000, a=base+d.start_min,z=base+d.end_min;
     const ranges=[];for(const group of direct.groups.filter(x=>x.unit===unit))for(const item of group.items){if(editing&&group.planned===b.planned&&C.directRowKey(item)===C.directRowKey(target))continue;const t=item.technicians.find(v=>name===v.name),date0=C.directDay(week,item.day);if(!t?.start||!t?.end||!date0)continue;try{const span=C.duration(C.directTime(t.start),C.directTime(t.end),0),epoch=Date.parse(date0+'T00:00:00Z')/60000;ranges.push([epoch+span.start_min,epoch+span.end_min,date0,span.minutes,item.os]);}catch{}}
     const pending=await pageAll(db,'vistoria_weekly_direct_jobs?unit=eq.'+eq(unit)+'&week=eq.'+eq(week)+'&technician=eq.'+eq(name)+'&state=eq.pending&order=id.asc');
     if(pending.some(j=>j.id===b.id))return reply(200,{ok:true,state:'pending'});
     if(pending.some(j=>j.planned===b.planned&&C.directRowKey(j.target)===C.directRowKey(target)))return reply(409,{error:'Esta OS já possui um apontamento aguardando sincronização para você.'});
     for(const j of pending){if(j.target.reset)continue;const day=C.directDay(week,j.target.day);if(day){const epoch=Date.parse(day+'T00:00:00Z')/60000;ranges.push([epoch+j.start_min,epoch+j.end_min,day,j.end_min-j.start_min,j.target.os,true]);}}
     const hoursConflict=!resetting&&C.directHoursConflict(ranges,date,a,z);if(hoursConflict)return reply(409,{error:hoursConflict});
     // Bind automatically only after identity, OS and hours have passed validation.
     // Do not change a binding while a different snapshot still has queued jobs.
     if(!binding||binding.week!==week)return reply(409,{error:'Aguardando atualização da semana na planilha. Nenhum lançamento efetuado.'});
     if(binding.signature!==signature){
      const waiting=await pageAll(db,'vistoria_weekly_direct_jobs?unit=eq.'+eq(unit)+'&state=eq.pending&order=id.asc');
      if(waiting.length)return reply(409,{error:'Há horas aguardando envio da programação anterior. Confira Envios.'});
      await db('vistoria_weekly_direct_binding?on_conflict=unit',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({unit,week,signature,confirmed_by:member.google_subject,confirmed_at:new Date().toISOString()})});
     }
     const queuedJob={id:b.id,unit,week,planned:b.planned,actor:member.google_subject,technician:name,target,start_min:d.start_min,end_min:d.end_min,executed:!resetting&&b.planned&&b.executed===true,signature};
     try{await db('vistoria_weekly_direct_jobs',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(queuedJob)});}catch(e){if(/Falha no banco da equipe: (400|409)/.test(String(e.message)))return reply(409,{error:'Outro apontamento foi recebido ou a programação mudou. Atualize a lista antes de tentar novamente.'});throw e;}
     // Acknowledge only after durable insert; the existing retry and scheduled writer own the sheet write.
     if(b.queue_only===true)return reply(200,{ok:true,state:'pending',job:acceptedJob({...queuedJob,state:'pending',created_at:submittedAt.toISOString()})});
     return reply(200,{ok:true,...await hoursSync(b.id,{db})});
    }
   }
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
const weeklyHandler=makeHandler();
export default async function handler(req,res){if(req.query?.fast==='1')return fastSyncHandler(req,res);return weeklyHandler(req,res);}


function admDateTime(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
 return {date:p.year+'-'+p.month+'-'+p.day,minutes:Number(p.hour)*60+Number(p.minute)};
}
function admWorkday(date){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
 const day=new Date(date+'T12:00:00Z').getUTCDay();
 return day>=1&&day<=5&&!admRestDay(date);
}
// Calendário de descanso preventivo: Ouvidor/GO. Não equivale ao ponto oficial.
function admRestDay(date){
 const fixed=['01-01','04-21','05-01','06-13','07-26','09-07','10-12','10-19','11-02','11-15','11-20','12-25'];
 if(fixed.includes(date.slice(5)))return true;
 // Transferência do expediente estadual em 2026; incluída por precaução.
 if(date==='2026-07-20')return true;
 const y=Number(date.slice(0,4)),a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),v=h+l-7*m+114;
 const easter=Date.UTC(y,Math.floor(v/31)-1,v%31+1);
 // Sexta-feira da Paixão e Corpus Christi: proteger descanso; confirmar calendário da empresa.
 return [-2,60].some(offset=>new Date(easter+offset*86400000).toISOString().slice(0,10)===date);
}
function admInHours(now=new Date()){
 const t=admDateTime(now);return admWorkday(t.date)&&t.minutes>=390&&t.minutes<1050;
}
function admActivityOutside(date,start,end){
 return !admWorkday(date)||start<390||end>1050;
}
