import {absenceOn,localDay,canEditAvailability,validatePeriod,readAvailability} from './team-availability-core.mjs';
export async function availabilityAction(body,actor,db,now=new Date()){
 if(actor?.status!=='approved')return {status:403,error:'Acesso à equipe não aprovado.'};
 const today=localDay(now),op=body?.operation;
 if(op==='list'){
  const members=[];for(let offset=0;offset<10000;offset+=250){const page=await db('vistoria_members?status=eq.approved&select=google_subject,technician_name&order=google_subject.asc&limit=250&offset='+offset);if(!Array.isArray(page))throw Error('Lista incompleta');members.push(...page);if(page.length<250)break;if(offset===9750)throw Error('Limite da equipe');}
  const from=new Date(Date.parse(today)-90*86400000).toISOString().slice(0,10),to=new Date(Date.parse(today)+730*86400000).toISOString().slice(0,10),periods=await readAvailability(db,from,to);
  return {status:200,data:{today,members:members.map(m=>{const own=m.google_subject===actor.google_subject,editable=canEditAvailability(actor,m.google_subject),current=absenceOn(periods,m.google_subject,today);return {name:m.technician_name||(own?'Minha conta':'Usuário da equipe'),own,editable,subject:editable?m.google_subject:null,state:current?.kind||'active',periods:periods.filter(p=>p.subject===m.google_subject).map(p=>({id:editable?p.id:null,kind:p.kind,start_date:p.start_date,end_date:p.end_date,cancelled_on:p.cancelled_on}))};})}};
 }
 if(!['add','cancel'].includes(op))return {status:400,error:'Operação inválida.'};
 const target=typeof body.subject==='string'?body.subject:actor.google_subject;
 if(!canEditAvailability(actor,target))return {status:403,error:'Você pode alterar apenas a sua disponibilidade.'};
 if(!/^[A-Za-z0-9._-]{1,100}$/.test(target))return {status:400,error:'Usuário inválido.'};
 let period={},id=null;
 try{if(op==='add'){period=validatePeriod(body,today);if(actor.role!=='admin'&&period.start_date<today)throw Error('Para lançamento retroativo, solicite à administração.');}else{if(typeof body.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id))throw Error('Registro inválido.');id=body.id;}}catch(e){return {status:400,error:e.message};}
 const result=await db('rpc/vistoria_change_availability',{method:'POST',body:JSON.stringify({p_actor:actor.google_subject,p_subject:target,p_operation:op,p_kind:period.kind||null,p_start:period.start_date||null,p_end:period.end_date||null,p_id:id})});
 const errors={forbidden:'Sem permissão para alterar esse técnico.',overlap:'Já existe uma ausência nesse período.',invalid:'Período inválido ou encerrado.',missing:'Registro não encontrado ou já encerrado.'};
 if(result!=='ok')return {status:result==='forbidden'?403:409,error:errors[result]||'Não foi possível confirmar a alteração.'};
 return {status:200,data:{ok:true}};
}
