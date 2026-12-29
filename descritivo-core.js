/* Compositor local de relatos: preserva integralmente os fatos escritos pela equipe. */
(function(root){
 'use strict';
 const PARTS=Object.freeze([
  Object.freeze({key:'condition',label:'Condição observada'}),
  Object.freeze({key:'checks',label:'Testes e verificações realizados'}),
  Object.freeze({key:'findings',label:'Resultados confirmados'}),
  Object.freeze({key:'hypothesis',label:'Hipóteses ainda não confirmadas'}),
  Object.freeze({key:'work',label:'Serviços efetivamente executados'}),
  Object.freeze({key:'next',label:'Pendências e próximos passos'})
 ]);
 function clean(value){
  return String(value==null?'':value).trim()
   .replace(/\r\n?/g,'\n')
   .replace(/[ \t]+/g,' ')
   .replace(/\n{3,}/g,'\n\n');
 }
 function compose(input){
  if(!input||typeof input!=='object'||Array.isArray(input))return '';
  return PARTS.map(part=>{
   const value=clean(input[part.key]);
   return value?part.label+': '+value:'';
  }).filter(Boolean).join('\n\n');
 }
 function exactTag(value){return clean(value).toLocaleUpperCase('pt-BR').replace(/\s+/g,' ')}
 // A área organizacional tem precedência sobre a localização física.
 // Registros antigos sem área organizacional só entram se a localização coincidir.
 function matchesHistoryArea(doc,point,{reportArea='',area='',canonical=v=>v}={}){
  const key=v=>fold(canonical(v));
  const org=key(reportArea),specific=key(area),savedOrg=key(doc?.meta?.reportArea),savedPoint=key(point?.area);
  if(org)return savedOrg?savedOrg===org:savedPoint===org;
  return specific?savedPoint===specific||!savedPoint&&savedOrg===specific:true;
 }
 function historicalEquipment(rows,tag,reportId,pointIndex,scope){
  const key=exactTag(tag);if(!key||!Array.isArray(rows))return null;
  let latest=null,order='';
  for(const row of rows){const doc=row?.document;if(!Array.isArray(doc?.records))continue;
   for(const [index,point] of doc.records.entries()){
    if((row.id===reportId&&index===pointIndex)||exactTag(point?.tag)!==key||scope&&!matchesHistoryArea(doc,point,scope))continue;
    const equipment=clean(point?.equipment);if(!equipment)continue;
    const date=String(doc.meta?.date||''),rank=date+'|'+String(row.updated||'');
    if(!latest||rank>order){order=rank;latest={equipment,date,area:clean(point?.area)}}
   }
  }
  return latest;
 }
 function suggest(problem){
  const source=clean(problem);if(!source)return {impact:'',action:''};
  const normalized=source.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const topics=[
   [/\bnivel\b|haste.*sensor/,'Possível comprometimento da medição ou controle de nível.','Avaliar a condição do sistema de medição de nível.'],
   [/\bar\b|pneumat|posicionador|atuador/,'Possível comprometimento da atuação pneumática.','Solicitar avaliação da alimentação e dos componentes pneumáticos.'],
   [/\btrav[a-z]*\b|obstrui|obstruc|acumulo|material/,'Possível restrição ao funcionamento do equipamento.','Avaliar a interferência mecânica ou acúmulo de material conforme o procedimento da unidade.'],
   [/comunicac|profibus|modbus|ethernet|switch|rede/,'Possível perda de disponibilidade ou confiabilidade da comunicação.','Solicitar avaliação da comunicação e dos registros de diagnóstico.'],
   [/\bpressao\b|vazamento/,'Possível impacto na confiabilidade da medição ou do processo.','Avaliar a condição da medição e possíveis perdas.'],
   [/\bvazao\b/,'Possível comprometimento da indicação de vazão.','Avaliar a condição e confiabilidade da medição de vazão.'],
   [/temperatura|pt100|termopar/,'Possível comprometimento da indicação de temperatura.','Avaliar a condição do sistema de medição de temperatura.'],
   [/balanca|pesagem|celula de carga/,'Possível comprometimento da confiabilidade da pesagem.','Avaliar a condição do sistema de pesagem.'],
   [/\bph\b|eletrodo/,'Possível comprometimento da indicação de pH.','Avaliar a condição do analisador, do eletrodo e da indicação de pH.'],
   [/densimet|densidade/,'Possível comprometimento da indicação de densidade.','Avaliar a integridade do sistema de medição de densidade.'],
   [/velocidade|tacomet/,'Possível comprometimento da indicação de velocidade.','Avaliar os registros e a confiabilidade da medição de velocidade.'],
   [/painel|condulete|corrosao|enferruj|vedacao|poeira|sujeira/,'Possível comprometimento da integridade da instalação ou da manutenção.','Avaliar a condição da instalação e sua proteção conforme os procedimentos autorizados.']
  ].filter(topic=>topic[0].test(normalized)).slice(0,3);
  return {
   impact:topics.length?topics.map(topic=>topic[1]).join(' ')+' Impactos a confirmar em campo.':'Impacto ainda não confirmado. Avaliar as consequências da condição observada para a operação.',
   action:topics.length?topics.map(topic=>topic[2]).join(' ')+' Definir a intervenção após diagnóstico e conforme os procedimentos autorizados.':'Avaliar a condição observada e definir a ação necessária após confirmação do diagnóstico.'
  };
 }
 // Revisão consultiva, derivada dos 71 pontos reais em 28/12/2026.
 // Não altera o documento, não cria fatos e nunca bloqueia o salvamento.
 function fold(value){return clean(value).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();}
 function missing(value){return !clean(value)||/^(a definir|nao informado[a]?|nao se aplica|-)$/i.test(fold(value));}
 function generic(value){return /^(?:(?:servico|atividade|trabalho)\s+)?(?:realizado|finalizado|concluido|corrigido|executado|feito|ok|limpeza|calibracao|afericao)[.!\s]*$/.test(fold(value));}
 function reviewRecord(point,context={}){
  if(!point||!clean(point.tag)||context.editing)return [];
  const out=[],add=(field,message)=>out.push({field,message});
  const routine=point.inspectionType==='Rotina',status=clean(point.status),condition=clean(point.condition);
  const open=['Pendente','Em acompanhamento'].includes(status),corrected=status==='Corrigido',normal=condition==='Em boas condições';
  const abnormal=['Necessita correção','Requer avaliação'].includes(condition),closed=status==='Sem pendência';
  const observed=fold(point.problem),impact=fold(point.impact),action=fold(point.action),work=fold(point.completionWork);
  if(missing(point.equipment))add('equipment','Informe o tipo, modelo ou função do equipamento.');
  if(missing(point.pointWorkOrder)&&missing(context.workOrder))add('workOrder','Informe a OS geral, se houver; não invente um número.');
  if(routine){
   const checks=Array.isArray(context.checks)?context.checks:[],choice=clean(context.statusChoice),obs=clean(context.observation);
   const assessed=checks.some(x=>['Conforme','Não conforme','Não se aplica'].includes(x?.value));
   if(choice==='Não executado'&&assessed)add('routineStatus','Há itens avaliados, mas a situação está como não executado. Confira o resultado.');
   if((choice==='Não executado'||open)&&!obs)add('routineObservation','Registre o motivo da não execução ou da pendência e o próximo passo, se conhecido.');
   if(open&&missing(point.priority))add('routinePriority','Defina a prioridade da pendência conforme seu impacto.');
   if(closed&&/\b(danificad[oa]|quebrad[oa]|trav[a-z]+|sujeira|suj[oa]|acumulo|sem alimentacao|sem comunicacao)\b/.test(fold(obs)))add('routineStatus','A observação cita uma anormalidade. Confira se foi resolvida ou se deve ficar pendente.');
  }else{
   if(clean(point.problem)&&(observed.split(/\s+/).length<4||generic(point.problem)))add('problem','Detalhe o que foi observado, onde e, se aplicável, o valor ou teste.');
   if(abnormal&&closed)add('status','Condição exige avaliação/correção, mas a situação está sem pendência. Confira se foi realmente resolvida.');
   if(normal&&/\b(sem comunicacao|sem alimentacao|sem sensor|danificad[oa]|quebrad[oa]|trav[a-z]+|falta de|fora do padrao)\b/.test(observed))add('condition','O relato menciona falha ou falta de componente. Confira a condição selecionada.');
   if((abnormal||open)&&missing(point.impact))add('impact','Registre o impacto observado ou potencial; se desconhecido, indique que ainda não foi avaliado.');
   if(open&&missing(point.action))add('action','Registre próximo passo ou ação proposta, sem afirmar execução.');
   if(open&&missing(point.priority))add('priority','Defina a prioridade conforme consequência e urgência.');
   if(open&&missing(point.owner))add('owner','Indique o responsável pelo encaminhamento, se definido.');
   if(open&&missing(point.deadline))add('deadline','Informe o prazo combinado, se definido.');
   if(action&&/^(?:servico realizado|realizad[oa]s? |executad[oa]s? |foi realizado|feito |implementad[oa]s? )/.test(action)&&!work)add('action','Separe serviço já executado de ação futura; use o histórico ou a conclusão para o que foi feito.');
   if(action&&work&&action===work)add('action','A ação recomendada e o serviço executado estão iguais. Confira se representam momentos diferentes.');
   if(clean(point.problem)&&impact&&observed===impact)add('impact','O impacto repete a condição. Registre a consequência, se conhecida.');
   if(corrected){
    if(missing(point.completionWork)||generic(point.completionWork))add('completionWork','Descreva a intervenção específica e o resultado da verificação, quando realizado.');
    if(missing(point.completionDate))add('completionDate','Informe a data da correção.');
    if(missing(point.completionBy))add('completionBy','Identifique quem executou a correção, se conhecido.');
   }
  }
  const photos=Array.isArray(context.photos)?context.photos:[];
  if(photos.some(x=>!clean(x?.caption)))add('photo','Há evidência sem legenda. Identifique o que a foto demonstra, quando possível.');
  return out;
 }
 // Histórico consultivo: usa apenas registros já disponíveis ao usuário neste aparelho.
 const faultTopics=[
  ['Comunicação',/\b(?:comunicacao|profibus|modbus|rede|switch|ethernet)\b/,'Estado do sinal, indicação e diagnóstico registrados'],
  ['Alimentação',/\b(?:alimentacao|tensao|fonte|pneumatic[oa]|ar comprimido)\b/,'Condição da alimentação e registros disponíveis'],
  ['Interferência e obstrução',/\b(?:trav\w*|obstru\w*|acumulo|material|sujeira)\b/,'Localização, condição visual e interferência observada'],
  ['Medição e indicação',/\b(?:medicao|indicacao|sensor|calibracao|leitura|nivel|vazao|pressao|temperatura|densidade|ph)\b/,'Indicação, unidade e comparação efetivamente observadas'],
  ['Integridade',/\b(?:danificad[oa]|quebrad[oa]|corrosao|vazamento|vedacao|cabo|conector)\b/,'Condição física, localização e evidência visual']
 ];
 function topics(value){const v=fold(value);return faultTopics.filter(x=>x[1].test(v));}
 function tagHistory(rows,tag,{area='',reportArea='',canonical=v=>v,reportId=null,pointIndex=null}={}){
  const key=exactTag(tag),scope=fold(reportArea||area);if(!key||!Array.isArray(rows))return {entries:[],recurring:[],ambiguous:false};
  const entries=[],seen=new Set();
  for(const row of rows){
   const doc=row?.document;if(!row?.id||!Array.isArray(doc?.records))continue;
   for(const [index,p] of doc.records.entries()){
    if(!p||exactTag(p.tag)!==key||(row.id===reportId&&index===pointIndex))continue;
    const a=clean(p.area||doc.meta?.reportArea);
    if(scope&&!matchesHistoryArea(doc,p,{area,reportArea,canonical}))continue;
    const id=String(row.id)+'|'+String(p.pointId||p.id||index);
    if(seen.has(id))continue;seen.add(id);
    entries.push({id,reportId:String(row.id),date:clean(doc.meta?.date),updated:clean(row.updated),area:a,equipment:clean(p.equipment),condition:clean(p.condition),status:clean(p.status),problem:clean(p.problem),action:clean(p.action),work:clean(p.completionWork),os:clean(p.pointWorkOrder||doc.meta?.workOrder)});
   }
  }
  entries.sort((a,b)=>b.date.localeCompare(a.date)||b.updated.localeCompare(a.updated));
  const areas=new Set(entries.map(x=>fold(x.area)));const ambiguous=!scope&&areas.size>1;
  if(ambiguous)return {entries:[],recurring:[],ambiguous:true};
  const recurring=faultTopics.map(([label,re])=>{
   const matches=entries.filter(e=>['Necessita correção','Requer avaliação'].includes(e.condition)&&re.test(fold(e.problem)));
   return {label,count:new Set(matches.map(e=>e.reportId)).size};
  }).filter(x=>x.count>=2).sort((a,b)=>b.count-a.count);
  return {entries,recurring,ambiguous:false};
 }
 // Aviso consultivo: OS e TAG exatas; não confunde corretiva, rotina e integradores CF.
 function possibleDuplicates(rows,point,context={}){
  const tag=exactTag(point?.tag),os=clean(point?.pointWorkOrder||context.workOrder);
  if(!tag||!os||!clean(context.reportArea||context.area))return [];
  const routine=point?.inspectionType==='Rotina',profile=clean(context.profile),integrator=exactTag(context.integrator);
  const out=[],seen=new Set();
  for(const row of Array.isArray(rows)?rows:[]){
   const doc=row?.document;if(!row?.id||!Array.isArray(doc?.records))continue;
   for(const [index,p] of doc.records.entries()){
    if(!p||(row.id===context.reportId&&index===context.pointIndex)||exactTag(p.tag)!==tag||clean(p.pointWorkOrder||doc.meta?.workOrder)!==os||(p.inspectionType==='Rotina')!==routine||!matchesHistoryArea(doc,p,context))continue;
    if(profile==='Balança CF estática'){
     let checks;try{checks=typeof p.checklistData==='string'?JSON.parse(p.checklistData):p.checklistData}catch{continue}
     const meta=Array.isArray(checks)?checks.find(x=>x?.profile===profile&&x.calibration):null;
     if(!integrator||!meta||exactTag(meta.calibration.name)!==integrator)continue;
    }
    const id=String(row.id)+'|'+String(p.pointId||p.id||index);
    if(seen.has(id))continue;seen.add(id);
    out.push({id,date:clean(doc.meta?.date),os,status:clean(p.status),area:clean(p.area||doc.meta?.reportArea)});
   }
  }
  return out.sort((a,b)=>b.date.localeCompare(a.date));
 }
 // Somente medições realmente registradas, com padrão positivo e unidade explícita.
 function calibrationMeasurements(rows,desiredUnit=''){
  const decimal=v=>/^[+-]?\d+(?:[,.]\d+)?$/.test(String(v??'').trim())?Number(String(v).replace(',','.')):NaN;
  const result=[];
  for(const row of Array.isArray(rows)?rows:[]){
   const m=row?.m;if(!m||m.access==='blocked'||m.statusChoice==='Não executado')continue;
   const unit=clean(m.unit),reference=decimal(m.reference),indicated=decimal(m.indicated),limit=decimal(m.limit);
   if(!unit||desiredUnit&&unit!==desiredUnit||!(reference>0)||!Number.isFinite(indicated))continue;
   const error=(indicated-reference)/reference*100;if(!Number.isFinite(error))continue;
   result.push({date:clean(row.date),reference,indicated,unit,error,limit:Number.isFinite(limit)&&limit>=0?limit:null});
  }
  return result.slice(0,5);
 }
 // A sugestão depende de escolhas explícitas, não interpreta texto técnico como evidência.
 function prioritySuggestion(impact,urgency){
  if(!['limitado','relevante','critico'].includes(impact)||!['planejado','breve','imediato'].includes(urgency))return '';
  if(impact==='critico')return 'Crítica';
  if(urgency==='imediato'||impact==='relevante'&&urgency==='breve')return 'Alta';
  if(impact==='relevante'||urgency==='breve')return 'Média';
  return 'Baixa';
 }
 function diagnosticPrompts(equipment,problem){
  const eq=fold(equipment);const prompts=['Condição observada: localização e componente','Teste ou verificação realizada: resultado e unidade, se disponíveis'];
  if(/valvula|posicionador|atuador/.test(eq))prompts.push('Comando e indicação de posição, somente se observados');
  if(/sensor|transmissor|balanca|analisador|medidor/.test(eq))prompts.push('Identificação, indicação e referência, somente se conferidas');
  if(/rede|switch|clp|inversor|painel/.test(eq))prompts.push('Estado externo e registros de diagnóstico, somente se consultados');
  prompts.push(...topics(problem).map(x=>x[2]),'Impacto confirmado ou ainda não avaliado','Próximo passo ou serviço realizado, em campos separados');
  const checklist=/valvula|posicionador|atuador/.test(eq)?'Válvula':/rede|switch|gateway|profibus|modbus/.test(eq)?'Rede':/painel|clp|inversor/.test(eq)?'Painel':/sensor|transmissor|medidor|analisador|balanca/.test(eq)?'Instrumento':'';
  return {prompts:[...new Set(prompts)],checklist};
 }
 function polish(value){
  const original=String(value??'');
  // Acentuação conservadora, espaços e pontuação; mantém números, unidades e negações. Revisão humana antes de aplicar.
  const words={nivel:'nível',valvula:'válvula',alimentacao:'alimentação',comunicacao:'comunicação',pressao:'pressão',vazao:'vazão',calibracao:'calibração',medicao:'medição',indicacao:'indicação',conexao:'conexão',conexoes:'conexões',posicao:'posição',diagnostico:'diagnóstico',correcao:'correção',manutencao:'manutenção',pneumatico:'pneumático',pneumatica:'pneumática',inspecao:'inspeção',tecnico:'técnico',tecnica:'técnica'};
  return original.replace(/(?<![\p{L}\p{N}_/-])(?:nivel|valvula|alimentacao|comunicacao|pressao|vazao|calibracao|medicao|indicacao|conexao|conexoes|posicao|diagnostico|correcao|manutencao|pneumatico|pneumatica|inspecao|tecnico|tecnica)(?![\p{L}\p{N}_/-])/giu,word=>{
   const fixed=words[word.toLowerCase()];return word===word.toUpperCase()?fixed.toUpperCase():word[0]===word[0].toUpperCase()?fixed[0].toUpperCase()+fixed.slice(1):fixed;
  }).replace(/[ \t]+([,;])/g,'$1').replace(/[ \t]{2,}/g,' ').replace(/[ \t]+$/gm,'').trim();
 }
 function fillingScore(point,context={}){
  // Indicador de completude, não de confiabilidade técnica. Só critérios aplicáveis.
  const has=v=>!!clean(v),routine=point.inspectionType==='Rotina',open=['Pendente','Em acompanhamento'].includes(point.status),corrected=point.status==='Corrigido';
  const criteria=[['Identificação',has(point.tag)&&has(point.equipment)],['OS informada',!missing(point.pointWorkOrder)||!missing(context.workOrder)]];
  if(routine){
   const checks=Array.isArray(context.checks)?context.checks:[];
   if(context.statusChoice!=='Não executado')criteria.push(['Checklist avaliado',checks.length>0&&checks.every(x=>['Conforme','Não conforme','Não se aplica'].includes(x.value))]);
   if(open||context.statusChoice==='Não executado')criteria.push(['Observação',has(context.observation)]);
  }else{
   criteria.push(['Condição descrita',has(point.problem)&&fold(point.problem).split(/\s+/).length>=4]);
   if(open||['Necessita correção','Requer avaliação'].includes(point.condition))criteria.push(['Impacto',!missing(point.impact)]);
   if(open)criteria.push(['Ação',!missing(point.action)],['Prioridade',!missing(point.priority)],['Responsável',!missing(point.owner)],['Prazo',!missing(point.deadline)]);
   if(corrected)criteria.push(['Serviço executado',has(point.completionWork)&&!generic(point.completionWork)],['Data',has(point.completionDate)],['Executor',has(point.completionBy)]);
  }
  if(Array.isArray(context.photos)&&context.photos.length)criteria.push(['Legendas',context.photos.every(p=>has(p?.caption))]);
  const done=criteria.filter(x=>x[1]).length;
  return {done,total:criteria.length,percent:Math.round(100*done/criteria.length)};
 }
 function evidenceGroups(photos){
  const result={before:[],after:[],other:[]};
  for(const [i,p] of (Array.isArray(photos)?photos:[]).entries()){
   const c=fold(p?.caption),role=/^(?:\[antes\]|antes(?:\s*[:·–-]|$))/.test(c)?'before':/^(?:\[(?:depois|apos)\]|(?:depois|apos)(?:\s*[:·–-]|$))/.test(c)?'after':'other';
   result[role].push(i);
  }
  return result;
 }
 function evidenceCaption(c,role){
  const old=clean(c),prefix=role==='before'?'Antes':role==='after'?'Depois':'';
  if(!prefix)return old;
  const rest=old.replace(/^(?:\[(?:antes|depois|ap[oó]s)\]\s*|(?:antes|depois|ap[oó]s)(?:\s*[:·–-]\s*|$))/i,'');
  return prefix+(rest?': '+rest:'');
 }
 root.VistoriaDescritivo=Object.freeze({PARTS,clean,compose,historicalEquipment,matchesHistoryArea,possibleDuplicates,calibrationMeasurements,prioritySuggestion,suggest,reviewRecord,tagHistory,diagnosticPrompts,polish,fillingScore,evidenceGroups,evidenceCaption});
})(typeof window!=='undefined'?window:globalThis);
