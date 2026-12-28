/* Registro cronológico local; o conteúdo original continua no mesmo campo para PDF e sincronização. */
(()=>{
 const keys=['analysisHistory','analysisDraft'];itemKeys.push(...keys);
 const section=document.createElement('details');section.className='advanced analysis-progress';section.open=false;
 section.innerHTML='<summary>Andamento da análise <span class="analysis-count" id="analysisCount">0 etapas</span></summary>'
 +'<div class="analysis-body"><label>Nova etapa<textarea id="analysisDraft" rows="3" placeholder="Descreva o achado, teste ou serviço efetivamente realizado."></textarea></label>'
 +'<button type="button" class="secondary" id="appendAnalysis">Registrar etapa</button><p id="analysisSaveStatus" class="muted" role="status" aria-live="polite"></p>'
 +'<h4>Histórico da análise</h4><div id="analysisTimeline" class="analysis-timeline"></div>'
 +'<details class="analysis-original"><summary>Texto completo do histórico</summary><label>Andamentos registrados<textarea id="analysisHistory" readonly rows="3" placeholder="Nenhum andamento acrescentado."></textarea></label></details></div>';
 $('problem').closest('label').after(section);
 function parseHistory(value){
  return String(value||'').trim().split(/\n\n(?=ANDAMENTO — )/).filter(Boolean).map(part=>{
   const match=part.match(/^ANDAMENTO — ([^\n]+)\n([\s\S]*)$/);
   return match?{stamp:match[1],text:match[2]}:{stamp:'Registro anterior',text:part};
  });
 }
 function paint(){
  const stages=parseHistory($('analysisHistory').value),host=$('analysisTimeline');
  $('analysisCount').textContent=stages.length+' etapa'+(stages.length===1?'':'s');
  host.replaceChildren();
  if(!stages.length){const p=document.createElement('p');p.className='muted';p.textContent='Nenhuma etapa registrada.';host.append(p);return}
  for(const stage of stages.slice().reverse()){
   const card=document.createElement('div');card.className='analysis-stage';
   const time=document.createElement('strong');time.textContent=stage.stamp;
   const text=document.createElement('p');text.textContent=stage.text;
   card.append(time,text);host.append(card);
  }
 }
 function append(text,{clearDraft=false}={}){
  text=String(text||'').trim();if(!text)return false;
  const previous=$('analysisHistory').value.trim();
  const date=new Date().toLocaleString('pt-BR');
  const cleanName=value=>String(value||'').replace(/[\r\n\t]/g,' ').trim().slice(0,120);
  const technician=cleanName(window.VistoriaGoogleDrive?.currentTechnician?.()),responsible=cleanName($('author')?.value);
  const stamp=date+' · '+(technician?'Técnico: '+technician:responsible?'Responsável informado: '+responsible:'Técnico não identificado');
  $('analysisHistory').value=(previous?previous+'\n\n':'')+'ANDAMENTO — '+stamp+'\n'+text;
  if(clearDraft)$('analysisDraft').value='';
  if($('status').value==='Pendente')$('status').value='Em acompanhamento';
  paint();save();
  $('analysisSaveStatus').textContent='Etapa registrada neste formulário. Salve o ponto para confirmar.';
  return true;
 }
 $('analysisDraft').addEventListener('input',()=>{save();$('analysisSaveStatus').textContent=$('analysisDraft').value.trim()?'Etapa ainda não registrada.':''});
 $('appendAnalysis').onclick=()=>{
  if(!append($('analysisDraft').value,{clearDraft:true}))return notify('Descreva o novo achado ou teste realizado.');
  notify('Andamento acrescentado ao rascunho. Salve o ponto para atualizar o relatório.');
 };
 section.addEventListener('toggle',()=>{if(section.open)paint()});
 $('analysisHistory').addEventListener('input',()=>{paint();$('analysisSaveStatus').textContent=$('analysisDraft').value.trim()?'Etapa ainda não registrada.':'';save()});
 const oldReset=reset;reset=function(){const result=oldReset.apply(this,arguments);$('analysisSaveStatus').textContent='';paint();return result};
 const oldFill=fill;fill=function(){const result=oldFill.apply(this,arguments);$('analysisSaveStatus').textContent='';paint();return result};
 // A edição de um ponto já salvo também pode preencher os campos diretamente.
 $('entries').addEventListener('click',e=>{if(e.target.closest('[data-edit]'))queueMicrotask(()=>{$('analysisSaveStatus').textContent='';paint()})});
 document.getElementById('savedPointPicker')?.addEventListener('vistoria-saved-point-opened',()=>{$('analysisSaveStatus').textContent='';paint()});
 window.VistoriaAnalysisProgress=Object.freeze({append,paint,parseHistory});
 paint();
})();
