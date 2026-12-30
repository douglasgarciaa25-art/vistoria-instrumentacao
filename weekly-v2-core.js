/* Apontamento semanal: regras puras, reutilizáveis no cliente e servidor. */
(function(root){
 const clean=(v)=>String(v??'').trim();
 const norm=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
 function monday(d){if(!validDate(d))throw Error('Data inválida');const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()-((x.getUTCDay()+6)%7));return x.toISOString().slice(0,10)}
 function addDays(d,n){const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)}
 function areaFromTag(tag){const parts=clean(tag).toUpperCase().split(/[-_]/).filter(Boolean);return parts[0]==='FL05'?(parts[1]||'Sem área'):parts[0]||'Sem área'}
 function hh(v){const s=clean(v).replace(',','.');if(!/^\d+(?:\.\d+)?$/.test(s))throw Error('HH planejado inválido: '+v);const n=Number(s);if(n<0||n>10000)throw Error('HH planejado fora do limite');return Math.round(n*60)}
 function split(text,sep){const rows=[];let row=[],cell='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++}else quoted=!quoted;}else if(!quoted&&c===sep){row.push(cell);cell='';}else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell='';}else cell+=c;}if(quoted)throw Error('Arquivo com aspas incompletas');row.push(cell);if(row.some(x=>x.trim()))rows.push(row);return rows}
 function parsePlan(text,week){if(monday(week)!==week)throw Error('Selecione a segunda-feira da semana');if(text.length>2e6)throw Error('Arquivo muito grande');const sep=text.includes('\t')?'\t':text.split(/\r?\n/).slice(0,4).join('').includes(';')?';':',';const rows=split(text.replace(/^\uFEFF/,''),sep);const aliases={os:['ordem','os','numerodaos'],description:['txtdescoper','descricao','atividade','descricaoatividade'],tag:['locinstalacao','taglocal','tag','local','localdeinstalacao'],day:['programacao','dia','dataprogramada'],planned:['hh','hhplanejado','horasplanejadas'],area:['area']};let head=-1,ix={};for(let i=0;i<Math.min(8,rows.length);i++){const names=rows[i].map(norm);const cols=Object.fromEntries(Object.entries(aliases).map(([k,a])=>[k,names.findIndex(n=>a.includes(n))]));if(['os','description','planned'].every(k=>cols[k]>=0)){head=i;ix=cols;break;}}if(head<0)throw Error('Cabeçalho necessário: Ordem, TxtDesc.Oper., Programação, Loc.instalação, HH');const days=['segunda','terca','quarta','quinta','sexta','sabado','domingo'];const out=[],errors=[];const seen=new Set();for(let i=head+1;i<rows.length;i++){const r=rows[i],get=k=>clean(r[ix[k]]);if(!get('os')&&!get('description'))continue;try{const os=get('os'),description=get('description'),tag=get('tag');if(!/^[A-Za-z0-9.-]{1,40}$/.test(os)||!description||description.length>500||tag.length>100)throw Error('OS, descrição ou TAG inválida');const day=get('day'),j=days.findIndex(d=>norm(day).startsWith(d));let scheduled=day?j>=0?addDays(week,j):validDate(day)?day:null:null;if(day&&/^\d{2}\/\d{2}\/\d{4}$/.test(day))scheduled=day.split('/').reverse().join('-');if(day&&(!scheduled||!validDate(scheduled)||monday(scheduled)!==week))throw Error('Dia fora da semana');const key=[os,norm(description),norm(tag),scheduled||''].join('|');if(seen.has(key))throw Error('Operação repetida no arquivo');seen.add(key);out.push({os,description,tag,area:get('area')||areaFromTag(tag),scheduled,planned_minutes:hh(get('planned')),week});}catch(e){errors.push('Linha '+(i+1)+': '+e.message)}}if(errors.length)throw Error(errors.slice(0,8).join('\n'));if(!out.length)throw Error('Nenhuma atividade encontrada');return out;}
 function duration(start,end,pause){const time=s=>{if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(s))throw Error('Horário inválido');return Number(s.slice(0,2))*60+Number(s.slice(3))};const a=time(start),b=time(end),p=Number(pause||0),elapsed=(b-a+1440)%1440;if(!Number.isInteger(p)||p<0||p>=elapsed||elapsed>720||elapsed===0)throw Error('Confira início, término e pausa (máximo 12 horas)');return {start_min:a,end_min:a+elapsed,minutes:elapsed-p,pause_minutes:p};}
 function metrics(plans,logs){const sum=(a,k)=>a.reduce((s,x)=>s+Number(x[k]||0),0),planned=sum(plans,'planned_minutes'),programmed=sum(logs.filter(x=>x.plan_id),'minutes'),emergency=sum(logs.filter(x=>!x.plan_id),'minutes');const done=new Set(logs.filter(x=>x.plan_id&&x.status==='Concluída'&&!(x.quality||'').startsWith('REVISAR: sobreposição')).map(x=>x.plan_id));return {planned,programmed,emergency,total:programmed+emergency,done:plans.filter(x=>done.has(x.id)).length,orders:plans.length,areas:group(logs,'area'),technicians:group(logs,'technician'),turns:group(logs,'shift')};}
 function group(rows,key){const m=new Map();for(const r of rows){const n=r[key]||'Não informado';const x=m.get(n)||{name:n,programmed:0,emergency:0};x[r.plan_id?'programmed':'emergency']+=r.minutes;m.set(n,x)}return [...m.values()].sort((a,b)=>b.programmed+b.emergency-a.programmed-a.emergency);}
 function minute(v){const m=clean(v).match(/^([01]?\d|2[0-3]):([0-5]\d)(?::00)?$/);return m?Number(m[1])*60+Number(m[2]):null;}
 function absoluteRange(l){if(!validDate(l.date)||l.start_min==null||l.end_min==null)return null;let a=Number(l.start_min),b=Number(l.end_min);if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a)return null;const base=Date.parse(l.date+'T00:00:00Z')/60000;return [base+a,base+b];}
 function originalLog(l){const a=minute(l.start),b=minute(l.end),offset=l.journey==='19h–07h'&&a!==null&&a<420?1440:0;const start=a===null?null:a+offset,end=a===null||b===null?null:start+(b-a+1440)%1440;return {...l,source:'Planilha',start_min:start,end_min:end,pause_minutes:Number(l.pause)||0,minutes:Math.max(0,Math.round(Number(l.validated||0)*60)),raw_minutes:Number(l.net||0)*60,plan_id:null};}
 function samePerson(a,b){return Boolean(norm(a.technician))&&norm(a.technician)===norm(b.technician)&&(!a.shift||!b.shift||a.shift===b.shift);}
 function overlaps(a,b){const x=absoluteRange(a),y=absoluteRange(b);return samePerson(a,b)&&x&&y&&x[0]<y[1]&&y[0]<x[1];}
 function sameEntry(a,b){const x=absoluteRange(a),y=absoluteRange(b);return samePerson(a,b)&&x&&y&&x[0]===y[0]&&x[1]===y[1]&&norm(a.os)===norm(b.os)&&norm(a.tag)===norm(b.tag)&&norm(a.description)===norm(b.description)&&Number(a.pause_minutes||0)===Number(b.pause_minutes||0);}
 function consolidate(app,original){const history=(original||[]).map(originalLog),out=history.slice(),matched=new Set();let duplicates=0,conflicts=0;for(const r of app||[]){const l={...r,source:'Aplicativo'};const exact=history.map((h,i)=>({h,i})).filter(({h,i})=>!matched.has(i)&&sameEntry(h,l));if(exact.length===1){const {h,i}=exact[0];matched.add(i);out[i]={...h,source:'Planilha + aplicativo',plan_id:l.plan_id||null,report_id:l.report_id||null,app_id:l.id};duplicates++;continue;}if(history.some(h=>overlaps(h,l))){out.push({...l,raw_minutes:Number(l.minutes||0),minutes:0,quality:'REVISAR: sobreposição com planilha',source:'Aplicativo · em revisão'});conflicts++;}else out.push(l);}return {rows:out.sort((a,b)=>String(b.date).localeCompare(String(a.date))||Number(a.start_min||0)-Number(b.start_min||0)),duplicates,conflicts};}
 function directSignature(groups,unit){const g=groups.find(x=>x.unit===unit&&x.planned);if(!g)return '';return JSON.stringify([g.techs,g.items.map(x=>[x.os,x.description,x.day,x.tag,x.planned_minutes])]);}
 function directTechnician(name,techs){const n=norm(name),aliases={douglasrodrigues:'douglas',douglasrodriguesgarcia:'douglas',rogeraraujo:'roger',uriaspaiva:'urias'};const key=aliases[n]||n;const matches=techs.filter(t=>norm(t)===key);return matches.length===1?matches[0]:null;}
 function directHoursConflict(ranges,date,start,end){const clock=n=>String(Math.floor(((n%1440)+1440)%1440/60)).padStart(2,'0')+':'+String(((n%60)+60)%60).padStart(2,'0'),dateLabel=d=>d.split('-').reverse().join('/'),label=dateLabel(date),hit=ranges.find(x=>x[0]<end&&start<x[1]);if(hit){return 'Horário sobreposto em '+label+': '+(hit[4]?'OS '+hit[4]+' · ':'')+clock(hit[0])+'–'+clock(hit[1])+(hit[2]!==date?' (início em '+dateLabel(hit[2])+')':'')+(hit[5]?' · aguardando sincronização':'')+'. Ajuste o horário do técnico.';}const used=ranges.filter(x=>x[2]===date).reduce((n,x)=>n+x[3],0);if(used+end-start>720){return 'Limite de 12 HH em '+label+' ultrapassado. Já apontado: '+Math.floor(used/60)+'h '+String(used%60).padStart(2,'0')+'min; saldo: '+Math.floor(Math.max(0,720-used)/60)+'h '+String(Math.max(0,720-used)%60).padStart(2,'0')+'min.';}return '';}
 function directDay(week,day){const ds=['segunda','terca','quarta','quinta','sexta','sabado','domingo'],i=ds.findIndex(d=>norm(day).startsWith(d));return i<0?null:addDays(week,i);}
 function directTime(v){const m=clean(v).match(/^([01]?\d|2[0-3]):([0-5]\d)(?::00)?$/);return m?String(Number(m[1])).padStart(2,'0')+':'+m[2]:null;}
 // A vistoria herda a área da aba da OS, não o prefixo do TAG.
 function weeklyInspectionContext({source,technician,week,unit,planned,today}){
  if(!source||!validDate(week)||monday(week)!==week)return null;
  const os=clean(source.os),tag=clean(source.tag),description=clean(source.description),name=clean(technician),area=clean(unit);
  if(!os||!tag||!description||!name||!area||typeof planned!=='boolean')return null;
  const date=[source.date,source.scheduled,source.day,directDay(week,source.day),today].find(d=>validDate(d)&&monday(d)===week);
  if(!date)return null;
  return {os,tag,description,technician:name,week,unit:area,area,planned,date,inspectionMode:planned?'routine':'corrective'};
 }
 function directRowKey(r){return JSON.stringify([clean(r.os),clean(r.description),norm(r.day),clean(r.tag)]);}
 // A nota da célula de programação preserva o dia original sem mudar os valores ou fórmulas de HH.
 const moveMarker='[VISTORIA REMANEJAMENTO] ';
 const moveIdentity=r=>JSON.stringify([clean(r.os),clean(r.description),clean(r.tag)]);
 function readMoveNote(note,item,week){for(const line of String(note??'').split('\n').reverse()){if(!line.startsWith(moveMarker))continue;try{const m=JSON.parse(line.slice(moveMarker.length));if(m.identity===moveIdentity(item)&&m.day===item.day&&validDate(m.week)&&(!week||m.week===week)&&directDay(m.week,m.original)&&directDay(m.week,m.day))return m;}catch{}}return null;}
 function writeMoveNote(note,item,day,week){const previous=readMoveNote(note,item,week),m={identity:moveIdentity(item),week,original:previous?.original||item.day,day};const lines=String(note??'').split('\n').filter(line=>!line.startsWith(moveMarker));if(lines.length===1&&!lines[0])lines.pop();lines.push(moveMarker+JSON.stringify(m));const result=lines.join('\n');if(result.length>45000)throw Error('Nota de programação cheia. Nenhuma alteração efetuada.');return result;}

 function differenceJustificationPrefix(week,item,v){const safe=x=>String(x??'').trim().replace(/[\r\n\t]+/g,' ').replace(/\|/g,'/'),hh=n=>Math.floor(Math.abs(n)/60)+':'+String(Math.abs(n)%60).padStart(2,'0');return 'Semana '+safe(week)+' | OS '+safe(item.os)+' | '+safe(item.tag)+' | '+safe(item.day)+' | Diferença HH | Atividade: '+safe(item.description)+' | Previsto: '+hh(v.planned)+' | Realizado: '+hh(v.actual)+' | Diferença: '+(v.difference<0?'-':'+')+hh(v.difference)+' | ';}
 function plannedVariance(planned,actual){if(planned===null||planned===undefined||planned===''||actual===null||actual===undefined||actual===''||!Number.isFinite(Number(planned))||!Number.isFinite(Number(actual))||Number(planned)<0||Number(actual)<0)return null;const p=Math.round(Number(planned)),a=Math.round(Number(actual)),difference=a-p;return {planned:p,actual:a,difference,state:difference>0?'excess':difference<0?'short':'match'};}

 // Group presentation only. Never discard source lines or merge distinct operations.
 function parseManagerJustification(j){
  const raw=String(j??''),parts=raw.split(/\s+\|\s+/),fields={},extra=[];let key='';
  const keys=['Atividade','Dia original','De','Para','Registrado por','Data/hora','Motivo','Técnico','Previsto','Realizado','Diferença'];
  for(const part of parts){const match=part.match(/^(Atividade|Dia original|De|Para|Registrado por|Data\/hora|Motivo|Técnico|Previsto|Realizado|Diferença)\s*:\s*(.*)$/is);
   if(match){key=keys.find(k=>k.toLowerCase()===match[1].toLowerCase());fields[key]=match[2];}
   else if(/^OS\s+/i.test(part)&&!key)fields.os=part;
   else if(/^Semana\s+/i.test(part)&&!key)fields.week=part;
   else if(/^Remanejamento\b/i.test(part)&&!key)fields.type=part;
   else if(/^Diferença HH$/i.test(part)&&!key)fields.type='Diferença HH';
   else if(/^(SEGUNDA|TERÇA|QUARTA|QUINTA|SEXTA|SÁBADO|DOMINGO)(-FEIRA)?$/i.test(part)&&!key)fields.day=part;
   else if(!key&&!fields.tag&&fields.os)fields.tag=part;
   else if(key)fields[key]+=' | '+part;else extra.push(part);
  }
  return {raw,fields,extra,moved:/^Remanejamento\b/i.test(fields.type||'')};
 }
 function managerJustificationTime(value){
  const s=clean(value),m=s.match(/^(\d{2})\/(\d{2})\/(\d{4}),?\s+(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if(m){const d=m[3]+'-'+m[2]+'-'+m[1];if(!validDate(d)||+m[4]>23||+m[5]>59||+(m[6]||0)>59)return null;return Date.parse(d+'T'+m[4]+':'+m[5]+':'+(m[6]||'00')+'-03:00');}
  if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/.test(s)&&Number.isFinite(Date.parse(s)))return Date.parse(s);
  return null;
 }
 // Weekly report boundary: prefer explicit origin week, infer only dated legacy records.
 function managerJustificationWeek(entry){
  const f=entry.fields,explicit=clean(f.week);
  if(explicit){const w=explicit.replace(/^Semana\s+/i,'');return validDate(w)&&monday(w)===w?w:null;}
  const stamp=managerJustificationTime(f['Data/hora']);
  if(stamp===null)return null;
  // Local calendar in Brazil (UTC-03 for the supported operational periods).
  return monday(new Date(stamp-3*3600000).toISOString().slice(0,10));
 }
 function groupManagerJustifications(lines,selectedWeek){
  const groups=new Map(),out=[];
  const keyText=v=>clean(v).normalize('NFC').toLocaleLowerCase('pt-BR').replace(/\s+/g,' ');
  for(const [index,raw] of (Array.isArray(lines)?lines:[]).entries()){
   const entry=parseManagerJustification(raw),f=entry.fields;
   if(selectedWeek!==undefined&&(!validDate(selectedWeek)||monday(selectedWeek)!==selectedWeek||managerJustificationWeek(entry)!==selectedWeek))continue;
   const week=clean(f.week).replace(/^Semana\s+/i,''),os=clean(f.os).replace(/^OS\s+/i,'');
   // Remanejamentos are actual transitions; HH differences are separate operations.
   // Unknown week/technician/tag/day or extra description ambiguity must stay separate.
   const groupable=!entry.moved&&!f.type&&!entry.extra.length&&validDate(week)&&os&&clean(f.tag)&&clean(f.day)&&clean(f['Técnico'])&&clean(f.Motivo);
   if(!groupable){out.push({...entry,history:[]});continue;}
   const key=JSON.stringify([week,os,keyText(f.tag),norm(f.day).replace(/feira$/,''),keyText(f['Técnico']),keyText(f.Atividade)]);
   if(!groups.has(key)){const group={items:[],position:out.length};groups.set(key,group);out.push(null);}
   groups.get(key).items.push({...entry,index,stamp:managerJustificationTime(f['Data/hora'])});
  }
  for(const {items,position} of groups.values()){
   const dated=items.every(e=>e.stamp!==null);
   const ordered=[...items].sort((a,b)=>(dated?a.stamp-b.stamp:0)||a.index-b.index);
   const latest=ordered.at(-1),history=ordered.slice(0,-1).reverse();
   out[position]={...latest,history,orderBasis:dated?'timestamp':'source'};
  }
  return out;
 }

 // Restrict reporting to the actual orders of the requested weekly area; never modify the source.
 function scopeManagerJustifications(lines,groups,selectedWeek){
  const key=v=>clean(v).normalize('NFC').toLocaleLowerCase('pt-BR').replace(/\s+/g,' ');
  const day=v=>norm(v).replace(/feira$/,'');
  const orders=(Array.isArray(groups)?groups:[]).flatMap(g=>(g.items||[]).map(item=>({item,planned:g.planned})));
  const matches=[],latestMoves=new Map();
  for(const [index,raw] of (Array.isArray(lines)?lines:[]).entries()){
   const e=parseManagerJustification(raw),f=e.fields,w=managerJustificationWeek(e);
   if(selectedWeek!==undefined&&w!==selectedWeek)continue;
   const os=key(f.os).replace(/^os\s+/i,''),tag=key(f.tag),type=key(f.type);
   if(!os||!tag||!clean(f.Motivo))continue;
   const rows=orders.filter(({item,planned})=>key(item.os)===os&&key(item.tag)===tag&&(!e.moved||(/\bcorretiva\b/.test(type)?planned===false:/\bprogramada\b/.test(type)?planned===true:true))&&(!f.Atividade||key(item.description)===key(f.Atividade)));
   if(e.moved){
    const current=rows.filter(({item})=>day(item.day)===day(f.Para)&&!!day(f.Para));
    if(!current.length)continue;
    const identity=JSON.stringify([w,os,tag,type,key(f.Atividade),day(f.Para)]);
    const candidate={index,raw,stamp:managerJustificationTime(f['Data/hora'])};
    const prev=latestMoves.get(identity);
    if(!prev||(prev.stamp!==null&&candidate.stamp!==null?candidate.stamp>prev.stamp||candidate.stamp===prev.stamp&&index>prev.index:index>prev.index))latestMoves.set(identity,candidate);
    continue;
   }
   // The present day and execution status prevail over older reasons.
   if(!type){
    if(!rows.some(({item,planned})=>planned===true&&norm(item.executed)==='nao'&&!!day(f.day)&&day(item.day)===day(f.day)))continue;
   }else if(!rows.some(({item,planned})=>planned===true&&!!day(f.day)&&day(item.day)===day(f.day)))continue;
   matches.push({index,raw});
  }
  return [...matches,...latestMoves.values()].sort((a,b)=>a.index-b.index).map(x=>x.raw);
 }
 function notExecutedJustification(item,group,week){
  if(!group?.planned||norm(item?.executed)!=='nao'||!validDate(week)||!clean(item?.os)||!clean(item?.tag)||!clean(item?.day))return '';
  const identity=group.items?.filter(x=>clean(x.os)===clean(item.os)&&clean(x.tag)===clean(item.tag)&&clean(x.day)===clean(item.day));
  if(identity?.length!==1)return '';
  const safe=x=>clean(x).replace(/[\r\n\t]+/g,' ');
  const prefix='Semana '+week+' | OS '+safe(item.os)+' | '+safe(item.tag)+' | '+safe(item.day)+' | Técnico: ';
  const matches=(group.manager?.justifications||[]).filter(x=>typeof x==='string'&&x.startsWith(prefix)&&x.includes(' | Motivo: '));
  if(matches.length!==1)return '';
  return clean(matches[0].slice(matches[0].indexOf(' | Motivo: ')+' | Motivo: '.length));
 }
 function directTeamDone(item,planned){const hh=Number(item?.team_total_minutes??item?.total_minutes);return Number.isFinite(hh)&&hh>0&&(!planned||norm(item?.executed)==='sim');}
 function directTeamSummary(group){
  const rows=group?.items||[],planned=group?.planned===true,done=rows.filter(x=>directTeamDone(x,planned)).length;
  const count=rows.length,minutes=rows.reduce((n,x)=>n+Number(x.team_total_minutes??x.total_minutes??0),0);
  const metrics=group?.manager?.metrics;
  const parseCount=v=>/^\d+$/.test(clean(v))?Number(v):null;
  const parseHH=v=>{const s=clean(v),m=s.match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);if(m)return Number(m[1])*60+Number(m[2])+Number(m[3]||0)/60;return /^\d+(?:[,.]\d+)?$/.test(s)?Number(s.replace(',','.'))*60:null;};
  const native=planned&&Array.isArray(metrics)&&metrics.length===10?{count:parseCount(metrics[1]?.value),done:parseCount(metrics[2]?.value),minutes:parseHH(metrics[3]?.value)}:null;
  const complete=native&&Object.values(native).every(x=>x!==null)&&native.done<=native.count;
  const mismatch=Boolean(complete&&(native.count!==count||native.done!==done||Math.abs(native.minutes-minutes)>0.01));
  const values=complete&&!mismatch?native:{count,done,minutes};
  return {...values,remaining:values.count-values.done,mismatch,source:complete&&!mismatch?'manager':'rows'};
 }
 function activeManager(manager,activeNames){if(!manager)return manager;const active=Array.isArray(activeNames)?new Set(activeNames.filter(n=>clean(n)&&!/^\[INATIVO\]/i.test(clean(n))).map(norm)):null;const matrix=part=>{if(!part||!Array.isArray(part.names)||!Array.isArray(part.rows))return part;const keep=part.names.map((name,i)=>({name,i})).filter(({name})=>clean(name)&&!/^\[INATIVO\]/i.test(clean(name))&&(!active||active.has(norm(name))));return {...part,names:keep.map(x=>x.name),rows:part.rows.map(row=>({...row,cells:keep.map(({i})=>row.cells?.[i]||{value:'',color:''})}))};};return {...manager,daily:matrix(manager.daily),weekend:matrix(manager.weekend)};}
 function managerUnplanned(group){if(!group||group.planned!==false||!Array.isArray(group.items))return null;const minutes=v=>v==null||v===''||!Number.isFinite(Number(v))?null:Number(v);return group.items.map(x=>({os:clean(x.os),description:clean(x.description),tag:clean(x.tag),day:clean(x.day),row:x.row??null,total_minutes:minutes(x.team_total_minutes??x.total_minutes),technicians:(x.technicians||[]).filter(t=>clean(t.name)&&(t.start||t.end||Number(t.minutes)>0)).map(t=>({name:clean(t.name).replace(/^\[INATIVO\]\s*/i,''),start:clean(t.start),end:clean(t.end),minutes:minutes(t.minutes)}))})).filter(x=>x.os&&x.description);}
 function chooseDirectTechnician(own,techs,requested,canManageHours){const n=requested||own;return n&&techs.includes(n)&&!n.startsWith('[INATIVO] ')&&(canManageHours||n===own)?n:null;}
 function plannedWorkedRows(groups,unit){return (groups||[]).filter(g=>g.unit===unit&&g.planned).flatMap(g=>g.items||[]).filter(x=>Number(x.total_minutes)>0||(x.technicians||[]).some(t=>Number(t.minutes)>0)).length;}
 // A reset of all hours across multiple rows is not a normal individual edit. Fail closed until the new period is identified.
 function directMassReset(previous,live,unit){return plannedWorkedRows(previous,unit)>=2&&plannedWorkedRows(live,unit)===0;}
 function directPeriodReady(fresh,unit,week){const p=fresh?.periods?.[unit];return p?p.ready===true&&p.week===week:!fresh?.periods&&fresh?.current_week===week;}
 function rebaseDirectSubmission(body,fresh,week,technician){
 if(!directPeriodReady(fresh,body.unit,week)||!fresh.signatures?.[body.unit]||(fresh.rosterBusy||[]).includes(body.unit))throw Error('Programação indisponível ou equipe em atualização. Horários preservados.');
 const g=fresh.groups?.find(x=>x.unit===body.unit&&x.planned===body.planned);
 if(!g||!(body.technician?g.techs?.includes(technician):g.own_tech===technician))throw Error('Cadastro do técnico alterado. Horários preservados; confira a equipe.');
 if(body.new_corrective){if(g.items.some(x=>directRowKey(x)===directRowKey(body)))throw Error('Esta corretiva já existe. Horários preservados; selecione a OS cadastrada.');}
 else {const rows=g.items.filter(x=>directRowKey(x)===body.row_key);if(rows.length!==1)throw Error('A OS foi alterada ou removida. Horários preservados; confira a atividade.');const slot=rows[0].technicians.find(t=>t.name===technician);const replay=Boolean(!body.reset&&body.offline_subject&&body.offline_recorded_at);if(!slot||(!replay&&((body.edit||body.reset)?(directTime(slot.start)!==body.previous_start||directTime(slot.end)!==body.previous_end):Boolean(slot.start||slot.end))))throw Error('Os horários desta OS foram alterados. Horários preservados; confira o registro antes de editar.');}
 return {...body,signature:fresh.signatures[body.unit]};
 }
 root.VistoriaWeeklyCore={scopeManagerJustifications,managerUnplanned,plannedWorkedRows,directMassReset,directPeriodReady,parseManagerJustification,groupManagerJustifications,notExecutedJustification,directTeamDone,directTeamSummary,activeManager,monday,addDays,areaFromTag,parsePlan,duration,metrics,validDate,originalLog,overlaps,sameEntry,consolidate,directSignature,directTechnician,directDay,directHoursConflict,weeklyInspectionContext,directRowKey,readMoveNote,writeMoveNote,directTime,rebaseDirectSubmission,plannedVariance,differenceJustificationPrefix,chooseDirectTechnician};
})(globalThis);
