import technicalLibraryHandler from '../technical-library-server.mjs';
import {normalizeProfile} from '../professional-profile-core.mjs';
import {registeredGroup,validAreaUnit} from '../weekly-area-registry.mjs';
import {availabilityAction} from '../team-availability-server.mjs';
import {googleIdentity,memberFor,teamDb} from '../team-auth.mjs';
export function summarizeSyncDevices(devices,now=Date.now(),includeCounts=false){
 const times=devices.map(d=>Date.parse(d.checked_at)).filter(Number.isFinite);
 const latest=times.length?new Date(Math.max(...times)).toISOString():null;
 const hasIssues=d=>['pending','failures','conflicts','missing'].some(k=>Number(d[k])>0);
 const recent=d=>Number.isFinite(Date.parse(d.checked_at))&&now-Date.parse(d.checked_at)<=300000&&Date.parse(d.checked_at)<=now+30000;
 const entries=devices.map((d,index)=>({name:'Aparelho '+(index+1),checked_at:d.checked_at||null,state:!recent(d)?'stale':hasIssues(d)?'pending':'confirmed',last_pending:hasIssues(d),...(includeCounts?{counts:Object.fromEntries(['pending','failures','conflicts','missing'].map(k=>[k,Math.max(0,Number(d[k])||0)]))}:{})}));
 const current=devices.filter(recent);
 const oldIssues=devices.some(d=>!recent(d)&&hasIssues(d));
 const confirmed=entries.filter(d=>d.state==='confirmed').length,pending=entries.filter(d=>d.state==='pending').length,stale=entries.filter(d=>d.state==='stale').length;
 const confirmedTimes=devices.filter(d=>!hasIssues(d)).map(d=>Date.parse(d.checked_at)).filter(t=>Number.isFinite(t)&&t<=now+30000);
 return {state:!latest?'unconfirmed':pending?'pending':confirmed?'confirmed':'stale',checked_at:latest,confirmed_at:confirmedTimes.length?new Date(Math.max(...confirmedTimes)).toISOString():null,device_counts:{confirmed,pending,stale},devices:entries,old_pending:oldIssues};
}
export default async function handler(req,res){
 if(req.query?.technicalLibrary==='1')return technicalLibraryHandler(req,res);
 res.setHeader('Cache-Control','no-store');
 const reply=(s,b)=>res.status(s).json(b);
 try{
 const identity=await googleIdentity(req);
 if(!identity)return reply(401,{error:'Entre com Google.'});
 let member=await memberFor(identity);
 const admins=String(process.env.VISTORIA_GOOGLE_ALLOWED_EMAILS||'').toLowerCase().split(/[;,\s]+/);
 if(req.method==='POST'&&req.body?.action==='request'){
 if(!member){
 const admin=admins.includes(identity.email);
 await teamDb('vistoria_members',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify({google_subject:identity.subject,email:identity.email,role:admin?'admin':'technician',status:admin?'approved':'pending'})});
 member=await memberFor(identity);
 }
 if(member?.status==='pending'&&member.role==='technician'){
  const claim=await teamDb('rpc/vistoria_invite_action',{method:'POST',body:JSON.stringify({p_action:'claim',p_actor:identity.subject,p_email:identity.email,p_name:null})});
  if(claim==='claimed')member=await memberFor(identity);
 }
 return reply(200,{member});
 }
 if(req.method==='POST'&&req.body?.action==='availability'){
  const result=await availabilityAction(req.body,member,teamDb);return reply(result.status,result.error?{error:result.error}:result.data);
 }
 if(req.method==='POST'&&req.body?.action==='sync-health'){
  if(member?.status!=='approved')return reply(403,{error:'Acesso à equipe não aprovado.'});
  const {device,pending,failures,conflicts,missing}=req.body;
  if(typeof device!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(device)||![pending,failures,conflicts,missing].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=100000))return reply(400,{error:'Diagnóstico inválido.'});
  await teamDb('vistoria_sync_health?on_conflict=actor_subject,device_id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({actor_subject:identity.subject,device_id:device,checked_at:new Date().toISOString(),pending,failures,conflicts,missing})});
  return reply(200,{ok:true});
 }
 if(req.method==='GET'&&req.query?.health==='summary'){
  if(member?.status!=='approved')return reply(403,{error:'Acesso à equipe não aprovado.'});
  const [members,health,invites]=await Promise.all([
   teamDb('vistoria_members?status=eq.approved&select=google_subject,technician_name'),
   teamDb('vistoria_sync_health?select=actor_subject,checked_at,pending,failures,conflicts,missing&order=checked_at.desc'),
   teamDb('vistoria_user_invites?claimed_at=is.null&revoked_at=is.null&select=technician_name')
  ]);
  return reply(200,{members:[...members.map(m=>({name:m.technician_name||'Técnico sem nome',...summarizeSyncDevices(health.filter(h=>h.actor_subject===m.google_subject),Date.now(),member.role==='admin')})),...invites.map(m=>({name:m.technician_name||'Técnico sem nome',state:'invited',checked_at:null}))]});
 }
 if(req.method==='GET'&&req.query?.health==='1'){
  if(member?.status!=='approved'||member.role!=='admin')return reply(403,{error:'Acesso administrativo necessário.'});
  const [members,health]=await Promise.all([teamDb('vistoria_members?status=eq.approved&select=google_subject,technician_name'),teamDb('vistoria_sync_health?select=actor_subject,device_id,checked_at,pending,failures,conflicts,missing&order=checked_at.desc')]);
  return reply(200,{members:members.map(m=>({name:m.technician_name||'Técnico sem nome',devices:health.filter(h=>h.actor_subject===m.google_subject).map(({checked_at,pending,failures,conflicts,missing})=>({checked_at,pending,failures,conflicts,missing}))}))});
 }
 if(req.method==='POST'&&req.body?.action==='sync-equipment'){
  if(member?.status!=='approved')return reply(403,{error:'Acesso à equipe não aprovado.'});
  const {imports,operations}=req.body;
  const clean=(row)=>{const field=(v,max)=>typeof v==='string'?v.normalize('NFC').trim().slice(0,max):'';const tag=field(row?.tag,160).toLocaleUpperCase('pt-BR').replace(/\s+/g,' '),area=field(row?.area,160),equipment=field(row?.equipment,250);if(!tag||!area||/[\x00-\x1f<>]/.test(tag+area+equipment))throw Error('Cadastro inválido.');return {tag,area,equipment};};
  let incoming,ops;
  try{if(!Array.isArray(imports)||imports.length>500||!Array.isArray(operations)||operations.length>100)throw Error('Lista inválida.');incoming=imports.map(clean);ops=operations.map(row=>{if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row?.id||''))throw Error('Operação inválida.');return {...clean(row),id:row.id};});}catch(e){return reply(400,{error:e.message});}
  const equipment=await teamDb('rpc/vistoria_sync_equipment',{method:'POST',body:JSON.stringify({p_actor:identity.subject,p_imports:incoming,p_operations:ops})});
  return reply(200,{equipment});
 }
 if(req.method==='POST'&&req.body?.action==='sync-areas'){
  if(member?.status!=='approved')return reply(403,{error:'Acesso à equipe não aprovado.'});
  const imports=req.body.imports,operations=req.body.operations;
  const name=v=>typeof v==='string'?v.normalize('NFC').trim().replace(/\s+/g,' '):'';
  const clean=v=>{const n=name(v);if(!n||n.length>80||/[\x00-\x1f<>]/.test(n))throw Error('Área inválida.');return {key:n.toLocaleLowerCase('pt-BR'),name:n};};
  let incoming,ops;
  try{
   if(!Array.isArray(imports)||imports.length>500||!Array.isArray(operations)||operations.length>100)throw Error('Lista inválida.');
   incoming=imports.map(clean);
   ops=operations.map(o=>{if(!o||!['add','delete','rename'].includes(o.action)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(o.id||''))throw Error('Operação inválida.');const source=clean(o.name);if(o.action==='rename'){const target=clean(o.target);if(source.key===target.key)throw Error('Nome de destino igual ao atual.');return {...source,id:o.id,action:o.action,target_key:target.key,target_name:target.name};}return {...source,id:o.id,action:o.action};});
  }catch(e){return reply(400,{error:e.message});}
  const areas=await teamDb('rpc/vistoria_sync_areas',{method:'POST',body:JSON.stringify({p_actor:identity.subject,p_imports:incoming,p_operations:ops})});
  return reply(200,{areas});
 }
 if(req.method==='GET'&&req.query?.list!=='1')return reply(200,{member});
 if(member?.status!=='approved'||member.role!=='admin')return reply(403,{error:'Acesso administrativo necessário.'});
 if(req.method==='GET'&&req.query?.list==='1'&&req.query?.profileAudit==='1'){
  const audit=await teamDb('vistoria_profile_audit?select=actor_subject,target_subject,target_email,previous_profile,next_profile,changed_at&order=changed_at.desc,id.desc&limit=100');
  return reply(200,{audit});
 }
 if(req.method==='POST'&&req.body?.action==='set-professional-profile'){
  const b=req.body;let profile;
  try{profile=normalizeProfile(b.profile);if(profile.job!=='coordination'&&(profile.all_areas||!profile.areas.length))throw Error('Selecione as áreas de atuação.');}catch(e){return reply(400,{error:e.message});}
  const subject=typeof b.subject==='string'?b.subject:'',email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
  if(Boolean(subject)===Boolean(email))return reply(400,{error:'Selecione um usuário.'});
  let scope;
  if(subject){if(!/^[A-Za-z0-9._-]{8,100}$/.test(subject))return reply(400,{error:'Usuário inválido.'});scope='vistoria_members?google_subject=eq.'+encodeURIComponent(subject)+'&status=eq.approved';}
  else{if(email.length>254||! /^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email))return reply(400,{error:'E-mail inválido.'});scope='vistoria_user_invites?email=eq.'+encodeURIComponent(email)+'&claimed_at=is.null&revoked_at=is.null';}
  const updated=await teamDb('rpc/vistoria_save_professional_profile',{method:'POST',body:JSON.stringify({p_actor:identity.subject,p_subject:subject||null,p_email:email||null,p_profile:profile})});
  if(updated!==true)return reply(409,{error:'Cadastro alterado. Atualize a lista.'});
  return reply(200,{ok:true,profile});
 }
 if(req.method==='POST'&&req.body?.action==='set-team-leader'){
  const b=req.body,area=String(b.area||''),subject=String(b.leader_subject||'');
  if((area!=='ALL'&&!validAreaUnit(area))||subject&&!/^[A-Za-z0-9._-]{8,100}$/.test(subject)||['pending_enabled','daily_enabled','critical_enabled'].some(k=>typeof b[k]!=='boolean'))return reply(400,{error:'Configuração inválida.'});
  if(!['ALL','BV','DW'].includes(area)){const snapshot=(await teamDb('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;if(!registeredGroup(snapshot?.groups,area))return reply(409,{error:'Área de apontamento não cadastrada.'});}
  if(subject){const target=await memberFor({subject});if(target?.status!=='approved'||!target.technician_name)return reply(409,{error:'Selecione um técnico aprovado e vinculado.'});}
  await teamDb('vistoria_team_leaders?on_conflict=area',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({area,leader_subject:subject||null,pending_enabled:b.pending_enabled,daily_enabled:b.daily_enabled,critical_enabled:b.critical_enabled,updated_by:identity.subject,updated_at:new Date().toISOString()})});
  return reply(200,{ok:true});
 }
 if(req.method==='GET'){
  const [members,invites]=await Promise.all([teamDb('vistoria_members?select=google_subject,email,role,status,technician_name,requested_at,professional_profile&order=requested_at.desc'),teamDb('vistoria_user_invites?claimed_at=is.null&revoked_at=is.null&select=email,technician_name,created_at,professional_profile&order=created_at.desc')]);
  let leaders=[],leaders_available=true;try{leaders=await teamDb('vistoria_team_leaders?select=area,leader_subject,pending_enabled,daily_enabled,critical_enabled,updated_at&order=area.asc');}catch{leaders_available=false;}
  let profile_areas=['BV','DW'];try{const rows=await teamDb('vistoria_shared_areas?deleted=eq.false&select=name&order=name.asc&limit=500');if(Array.isArray(rows))profile_areas=[...new Set([...profile_areas,...rows.map(x=>x.name).filter(n=>typeof n==='string'&&n.trim())])];}catch{}
  let weekly_areas=['BV','DW'];try{const p=(await teamDb('vistoria_weekly_sheet_reference?id=eq.1&select=original_payload&limit=1'))?.[0]?.original_payload;weekly_areas=[...new Set([...weekly_areas,...(p?.groups||[]).map(g=>g.unit).filter(u=>registeredGroup(p.groups,u))])];}catch{}
  return reply(200,{members,invites,leaders,leaders_available,profile_areas,weekly_areas});
 }
 if(req.method==='POST'&&['invite','revoke-invite'].includes(req.body?.action)){
  const email=String(req.body.email||'').trim().toLowerCase();
  const name=String(req.body.name||'').normalize('NFC').trim().replace(/\s+/g,' ');
  const invite=req.body.action==='invite';
  if(email.length>254||!/^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)||(invite&&(name.length<3||name.length>100||/[\x00-\x1f<>]/.test(name))))return reply(400,{error:'Informe e-mail e nome válidos.'});
  const result=await teamDb('rpc/vistoria_invite_action',{method:'POST',body:JSON.stringify({p_action:invite?'invite':'revoke',p_actor:identity.subject,p_email:email,p_name:invite?name:null})});
  if(['invited','revoked'].includes(result))return reply(200,{ok:true});
  return reply(result==='forbidden'?403:result==='invalid'?400:409,{error:({registered:'Usuário já cadastrado. Utilize a lista de usuários para administrar seu acesso.',exists:'E-mail já autorizado previamente.',missing:'Autorização não encontrada ou já utilizada.',forbidden:'Acesso administrativo necessário.'})[result]||'Não foi possível alterar a autorização.'});
 }
 if(req.method==='POST'&&req.body?.action==='change-invite-email'){
  const clean=v=>typeof v==='string'?v.trim().toLowerCase():'';
  const valid=v=>v.length<=254&&/^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(v);
  const email=clean(req.body.email),newEmail=clean(req.body.newEmail);
  if(!valid(email)||!valid(newEmail)||email===newEmail)return reply(400,{error:'Informe um novo e-mail válido e diferente do atual.'});
  if(admins.includes(newEmail))return reply(409,{error:'E-mail reservado para administrador.'});
  const target='email=eq.'+encodeURIComponent(newEmail);
  const [members,invites]=await Promise.all([teamDb('vistoria_members?'+target+'&select=google_subject,status,role&limit=2'),teamDb('vistoria_user_invites?'+target+'&select=email&limit=1')]);
  if(members.length>1||members.some(m=>m.status!=='pending'||m.role!=='technician')||invites.length)return reply(409,{error:'Este e-mail já possui cadastro ou autorização incompatível. Confira a lista de usuários.'});
  const updated=await teamDb('vistoria_user_invites?email=eq.'+encodeURIComponent(email)+'&claimed_at=is.null&revoked_at=is.null',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({email:newEmail})});
  if(updated.length!==1)return reply(409,{error:'Autorização já utilizada, revogada ou alterada. Atualize a lista.'});
  return reply(200,{ok:true});
 }
 if(req.method==='POST'&&req.body?.action==='rename-invite'){
 const email=String(req.body.email||'').trim().toLowerCase();
 const name=String(req.body.name||'').normalize('NFC').trim().replace(/\s+/g,' ');
 if(email.length>254||!/^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)||name.length<3||name.length>100||/[\x00-\x1f<>]/.test(name))return reply(400,{error:'Informe e-mail e nome válidos.'});
 const key=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const [members,invites]=await Promise.all([teamDb('vistoria_members?status=eq.approved&select=technician_name'),teamDb('vistoria_user_invites?claimed_at=is.null&revoked_at=is.null&select=email,technician_name')]);
 if(members.some(v=>key(v.technician_name)===key(name))||invites.some(v=>v.email!==email&&key(v.technician_name)===key(name)))return reply(409,{error:'Nome já vinculado a outro cadastro.'});
 const updated=await teamDb('vistoria_user_invites?email=eq.'+encodeURIComponent(email)+'&claimed_at=is.null&revoked_at=is.null',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({technician_name:name})});
 if(!updated.length)return reply(409,{error:'Autorização já utilizada, revogada ou alterada. Atualize a lista.'});
 return reply(200,{ok:true});
 }
 if(req.method==='POST'&&req.body?.action==='set-name'){
 const subject=String(req.body.subject||'');
 const name=String(req.body.name||'').normalize('NFC').trim().replace(/\s+/g,' ');
 if(!/^[A-Za-z0-9._-]{8,100}$/.test(subject)||name.length<3||name.length>100||/[\x00-\x1f<>]/.test(name))return reply(400,{error:'Cadastro de técnico inválido'});
 const target=await memberFor({subject});
 if(!target||target.status!=='approved')return reply(404,{error:'Técnico não aprovado'});
 const updated=await teamDb('vistoria_members?google_subject=eq.'+encodeURIComponent(subject)+'&status=eq.approved',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({technician_name:name,name_updated_at:new Date().toISOString(),name_updated_by:identity.subject})});
 if(!updated.length)return reply(409,{error:'Cadastro alterado'});
 return reply(200,{ok:true});
 }
 if(req.method==='POST'&&['approved','blocked'].includes(req.body?.status)){
 const subject=String(req.body.subject||'');
 if(!subject||subject===identity.subject)return reply(400,{error:'Operação inválida.'});
 const target=await memberFor({subject});
 if(!target||target.role==='admin')return reply(403,{error:'Operação não permitida.'});
 await teamDb('vistoria_members?google_subject=eq.'+encodeURIComponent(subject)+'&role=eq.technician',{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({status:req.body.status,decided_at:new Date().toISOString(),decided_by:identity.subject})});
 return reply(200,{ok:true});
 }
 return reply(405,{error:'Operação inválida.'});
 }catch(e){return reply(503,{error:'Não foi possível acessar o cadastro da equipe.'});}
}
