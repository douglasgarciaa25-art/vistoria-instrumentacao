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
   [/balanca|pesagem|celula de carga/,'Possível comprometimento da confiabilidade da pesagem.','Avaliar a condição do sistema de pesagem.']
  ].filter(topic=>topic[0].test(normalized)).slice(0,3);
  return {
   impact:topics.length?topics.map(topic=>topic[1]).join(' ')+' Impactos a confirmar em campo.':'Impacto ainda não confirmado. Avaliar as consequências da condição observada para a operação.',
   action:topics.length?topics.map(topic=>topic[2]).join(' ')+' Definir a intervenção após diagnóstico e conforme os procedimentos autorizados.':'Avaliar a condição observada e definir a ação necessária após confirmação do diagnóstico.'
  };
 }
 root.VistoriaDescritivo=Object.freeze({PARTS,clean,compose,historicalEquipment,suggest});
})(typeof window!=='undefined'?window:globalThis);
