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
 function historicalEquipment(rows,tag,reportId,pointIndex){
  const key=exactTag(tag);if(!key||!Array.isArray(rows))return null;
  let latest=null,order='';
  for(const row of rows){const doc=row?.document;if(!Array.isArray(doc?.records))continue;
   for(const [index,point] of doc.records.entries()){
    if((row.id===reportId&&index===pointIndex)||exactTag(point?.tag)!==key)continue;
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
 root.VistoriaDescritivo=Object.freeze({PARTS,clean,compose,historicalEquipment,suggest,reviewRecord});
})(typeof window!=='undefined'?window:globalThis);
