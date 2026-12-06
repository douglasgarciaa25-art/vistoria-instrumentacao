// Política isolada para os perfis profissionais (issue #165).
// NÃO substitui autenticação, RLS, permissões administrativas ou vínculo de horas.
// Consumir apenas configuração persistida e validada no servidor.
export const PROFILE_DEFAULTS=Object.freeze({
  "technician": [
    "pending",
    "conflict",
    "correction",
    "sync"
  ],
  "leader": [
    "pending",
    "conflict",
    "sync",
    "daily",
    "critical",
    "not_executed"
  ],
  "coordination": [
    "pending",
    "conflict",
    "correction",
    "sync",
    "daily",
    "critical",
    "not_executed",
    "anomaly",
    "recurrence",
    "evidence"
  ],
  "engineering": [
    "anomaly",
    "recurrence",
    "critical",
    "correction"
  ],
  "inspector": [
    "pending",
    "critical",
    "evidence",
    "not_executed",
    "correction"
  ]
});
export const NOTICE_TYPES=Object.freeze([...new Set(Object.values(PROFILE_DEFAULTS).flat())]);
function areaKey(value){return typeof value==="string"?value.normalize("NFC").trim().replace(/\s+/g," ").toLocaleLowerCase("pt-BR"):"";}
export function normalizeProfile(input={}){
  const job=input.job??"technician";
  if(!Object.hasOwn(PROFILE_DEFAULTS,job))throw new Error("Função inválida.");
  const all=job==="coordination"||input.all_areas===true;
  const raw=input.areas??[];
  if(!Array.isArray(raw)||raw.length>500||raw.some(a=>typeof a!=="string"||!areaKey(a)||a.length>160||/[\x00-\x1f<>]/.test(a)))throw new Error("Áreas inválidas.");
  if(input.all_areas!==undefined&&typeof input.all_areas!=="boolean")throw new Error("Escopo inválido.");
  const areas=all?[]:[...new Set(raw.map(areaKey))];
  const overrides=input.notices??{};
  if(!overrides||typeof overrides!=="object"||Array.isArray(overrides)||Object.entries(overrides).some(([k,v])=>!NOTICE_TYPES.includes(k)||typeof v!=="boolean"))throw new Error("Notificações inválidas.");
  const notices=Object.fromEntries(NOTICE_TYPES.map(k=>[k,job==="coordination"?true:(Object.hasOwn(overrides,k)?overrides[k]:PROFILE_DEFAULTS[job].includes(k))]));
  return {job,all_areas:all,areas,notices};
}
export function inProfileScope(profile,area){
  const p=normalizeProfile(profile);
  return p.all_areas||Boolean(areaKey(area)&&p.areas.includes(areaKey(area)));
}
export function canReceiveProfileNotice(member,profile,event){
  if(member?.status!=="approved"||!member.google_subject||!NOTICE_TYPES.includes(event?.kind))return false;
  const p=normalizeProfile(profile);
  if(!p.notices[event.kind])return false;
  if(p.job==="technician")return event.subject===member.google_subject;
  if(p.job==="coordination")return true;
  if(!areaKey(event.area))return false;
  return inProfileScope(p,event.area);
}
export function canManageProfiles(member){return member?.status==="approved"&&member.role==="admin";}
