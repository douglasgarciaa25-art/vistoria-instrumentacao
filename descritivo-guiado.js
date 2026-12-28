/* Montador guiado: somente dados digitados; não utiliza IA ou rede. */
(()=>{
 'use strict';
 const api=window.VistoriaDescritivo;
 const anchor=document.getElementById('analysisDraft')?.closest('details');
 if(!api||!anchor)return;
 const section=document.createElement('details');
 section.className='card guided-description';
 section.innerHTML='<summary>Descritivo técnico guiado <span class="guide-count" id="guidedCount">0/6</span></summary>'
  +'<p class="muted">Monte seu relato por etapas, somente com fatos informados. Hipóteses separadas dos resultados confirmados; composição no aparelho, sem enviar informações para a IA.</p>'
  +'<p id="guidedProgress" class="muted" role="status" aria-live="polite">0 de 6 etapas preenchidas</p>'
  +'<progress id="guidedBar" value="0" max="6" aria-label="Progresso do descritivo"></progress>'
  +'<div id="guidedSteps" class="guided-steps" role="group" aria-label="Etapas do descritivo"></div>'
  +'<div class="fields" id="guidedFields"></div>'
  +'<div class="guided-nav"><button type="button" class="secondary" id="guidedPrev">Anterior</button><button type="button" class="secondary" id="guidedNext">Próxima pendente</button></div>'
  +'<details class="guide-preview"><summary>Prévia do descritivo</summary><label>Texto montado no aparelho<textarea id="guidedPreview" rows="5" readonly placeholder="Descreva pelo menos uma etapa acima."></textarea></label></details>'
  +'<div class="fields"><label>Onde acrescentar<select id="guidedTarget"><option value="analysisHistory">Registrar etapa no andamento</option><option value="analysisDraft">Rascunho do andamento</option><option value="problem">Condição encontrada</option><option value="impact">Impacto / consequência</option><option value="action">Ação recomendada</option><option value="completionWork">Serviço realizado</option><option value="conclusion">Conclusão</option></select></label></div>'
  +'<div class="actions"><button type="button" id="guidedApply">Registrar etapa no andamento</button><button type="button" class="secondary" id="guidedUndo" hidden>Desfazer inclusão</button><button type="button" class="secondary" id="guidedClear">Limpar guia</button></div>'
  +'<p id="guidedStatus" class="muted" role="status" aria-live="polite"></p>';
 anchor.after(section);

 const fields=section.querySelector('#guidedFields');
 const fieldInputs={},stepButtons=[],stepLabels=[];
 const steps=section.querySelector('#guidedSteps');
 let currentStep=0,conditionManual=false;
 const hints={
  condition:'Qual condição foi observada? Informe equipamento, TAG e sintomas, se conhecidos.',
  checks:'Quais testes ou inspeções foram realmente realizados?',
  findings:'Quais resultados foram confirmados? Informe medições e unidades sem alterar os valores.',
  hypothesis:'O que ainda é apenas uma possibilidade, sem confirmação?',
  work:'Qual atividade foi efetivamente executada? Não inclua serviços planejados.',
  next:'O que ainda precisa ser verificado ou executado, e por quem?'
 };
 for(const [index,part] of api.PARTS.entries()){
  const panel=document.createElement('div');panel.className='guided-step-panel';const label=document.createElement('label');
  label.className='wide';
  label.textContent=part.label;
  const step=document.createElement('button');step.type='button';step.className='secondary';step.textContent=String(index+1);step.setAttribute('aria-label',part.label);step.title=part.label;step.onclick=()=>showStep(index,true);steps.append(step);stepButtons.push(step);stepLabels.push(panel);
  const field=document.createElement('textarea');
  field.rows=2;
  field.placeholder=hints[part.key];
  field.setAttribute('aria-label',part.label);
  field.dataset.guidePart=part.key;
  label.append(field);panel.append(label);
  if(part.key==='condition'){const use=document.createElement('button');use.type='button';use.className='secondary guide-use-condition';use.textContent='Usar condição encontrada';use.onclick=()=>{const source=document.getElementById('problem')?.value.trim();if(!source){status.textContent='Preencha a condição encontrada primeiro.';return}if(field.value.trim()&&field.value.trim()!==source&&!confirm('Substituir apenas a resposta desta etapa pela condição encontrada?'))return;field.value=source;conditionManual=false;updatePreview();field.focus()};panel.append(use);}
  fields.append(panel);
  fieldInputs[part.key]=field;
 }
 const progress=section.querySelector('#guidedProgress');
 const preview=section.querySelector('#guidedPreview');
 const target=section.querySelector('#guidedTarget');
 const status=section.querySelector('#guidedStatus');
 const undoButton=section.querySelector('#guidedUndo');
 let lastApplied=null;
 const context=()=>({report:typeof activeReportId==='undefined'?null:activeReportId,point:typeof editing==='undefined'?null:editing});
 const sameContext=(a,b)=>a.report===b.report&&a.point===b.point;
 function showStep(index,focus=false){currentStep=Math.max(0,Math.min(index,api.PARTS.length-1));stepLabels.forEach((label,i)=>label.hidden=i!==currentStep);stepButtons.forEach((button,i)=>{button.setAttribute('aria-current',i===currentStep?'step':'false');button.classList.toggle('guide-step-active',i===currentStep)});section.querySelector('#guidedPrev').disabled=currentStep===0;if(focus)fieldInputs[api.PARTS[currentStep].key].focus();}
 function updateTarget(){section.querySelector('#guidedApply').textContent=target.value==='analysisHistory'?'Registrar etapa no andamento':'Acrescentar ao campo';}
 target.addEventListener('change',updateTarget);
 function updatePreview(){
  const values={};
  for(const part of api.PARTS)values[part.key]=fieldInputs[part.key].value;
  preview.value=api.compose(values);
  const completed=api.PARTS.filter(part=>values[part.key].trim()).length;
  progress.textContent=`${completed} de ${api.PARTS.length} etapas preenchidas`;
  section.querySelector('#guidedCount').textContent=completed+'/'+api.PARTS.length;
  section.querySelector('#guidedBar').value=completed;
  stepButtons.forEach((button,i)=>button.classList.toggle('guide-step-done',!!values[api.PARTS[i].key].trim()));
  status.textContent=preview.value?'Prévia atualizada. Confira os fatos antes de acrescentar.':'';
 }
 function seedCondition(){
  if(!section.open||conditionManual)return;const source=document.getElementById('problem')?.value.trim()||'';
  if(fieldInputs.condition.value!==source){fieldInputs.condition.value=source;updatePreview()}
 }
 section.addEventListener('toggle',()=>{if(section.open)seedCondition()});
 document.getElementById('problem')?.addEventListener('input',seedCondition);
 fieldInputs.condition.addEventListener('input',()=>{conditionManual=true});
 function clearGuide(){
  conditionManual=false;
  for(const field of Object.values(fieldInputs))field.value='';
  preview.value='';
  progress.textContent=`0 de ${api.PARTS.length} etapas preenchidas`;
  section.querySelector('#guidedCount').textContent='0/'+api.PARTS.length;section.querySelector('#guidedBar').value=0;stepButtons.forEach(button=>button.classList.remove('guide-step-done'));showStep(0);
  lastApplied=null;
  undoButton.hidden=true;
  status.textContent='';
 }
 for(const field of Object.values(fieldInputs))field.addEventListener('input',updatePreview);
 section.querySelector('#guidedNext').addEventListener('click',()=>{
  const pending=api.PARTS.find(part=>!fieldInputs[part.key].value.trim());
  if(!pending){status.textContent='Todas as perguntas estão preenchidas. Confira a prévia antes de acrescentar.';preview.closest('details').open=true;preview.focus();return;}
  showStep(api.PARTS.indexOf(pending));fieldInputs[pending.key].focus();
  status.textContent='Próxima pergunta pendente: '+pending.label+'.';
 });
 section.querySelector('#guidedPrev').addEventListener('click',()=>showStep(currentStep-1,true));
 section.querySelector('#guidedApply').addEventListener('click',()=>{
  const text=preview.value.trim();
  if(!text){
   status.textContent='Preencha pelo menos uma etapa do descritivo.';
   showStep(0);fieldInputs[api.PARTS[0].key]?.focus();
   return;
  }
  const field=document.getElementById(target.value);
  if(!field){status.textContent='O campo de destino não está disponível.';return}
  const previous=field.value;
  const initialOnly=!conditionManual&&fieldInputs.condition.value.trim()===(document.getElementById('problem')?.value.trim()||'')&&api.PARTS.slice(1).every(part=>!fieldInputs[part.key].value.trim());
  if(initialOnly&&(target.value==='analysisHistory'||target.value==='problem')){status.textContent='A condição inicial já está registrada. Informe uma nova etapa ou resultado para evitar duplicação.';showStep(1,true);return;}
  if(target.value==='analysisHistory'){
   const analysis=window.VistoriaAnalysisProgress;
   if(!analysis){status.textContent='Andamento indisponível.';return}
   if(analysis.parseHistory(previous).at(-1)?.text.trim()===text){status.textContent='Esta etapa já é a última registrada.';return}
   const statusField=document.getElementById('status'),statusBefore=statusField.value;
   if(!analysis.append(text))return;
   lastApplied={id:target.value,previous,updated:field.value,context:context(),statusBefore,statusAfter:statusField.value};
   undoButton.hidden=false;status.textContent='Etapa registrada no andamento. Salve o ponto para confirmar.';return;
  }
  if(previous.trimEnd().endsWith(text)){
   status.textContent='Este descritivo já foi acrescentado ao campo selecionado.';
   return;
  }
  const updated=previous.trimEnd()?(previous.trimEnd()+'\n\n'+text):text;
  if(target.value==='problem')conditionManual=true;
  field.value=updated;
  field.dispatchEvent(new Event('input',{bubbles:true}));
  lastApplied={id:target.value,previous,updated,context:context()};
  undoButton.hidden=false;
  status.textContent='Descritivo acrescentado sem apagar o conteúdo anterior. Confira e salve o ponto normalmente.'+
    (target.value==='analysisDraft'?' Depois toque em "Registrar etapa" no andamento.':'');
 });
 undoButton.addEventListener('click',()=>{
  if(!lastApplied)return;
  const field=document.getElementById(lastApplied.id);
  if(!field||field.value!==lastApplied.updated||!sameContext(lastApplied.context,context())||(lastApplied.id==='analysisHistory'&&document.getElementById('status').value!==lastApplied.statusAfter)){
   status.textContent='O texto de destino mudou. Desfazer automaticamente não é seguro.';
   undoButton.hidden=true;lastApplied=null;return;
  }
  field.value=lastApplied.previous;
  if(lastApplied.id==='analysisHistory'){document.getElementById('status').value=lastApplied.statusBefore;window.VistoriaAnalysisProgress?.paint();}
  field.dispatchEvent(new Event('input',{bubbles:true}));
  lastApplied=null;
  undoButton.hidden=true;
  status.textContent='Inclusão desfeita. O conteúdo anterior foi restaurado.';
 });
 section.querySelector('#guidedClear').addEventListener('click',()=>{
  if(Object.values(fieldInputs).some(field=>field.value.trim())&&!confirm('Limpar apenas os campos do guia? Os relatos já acrescentados não serão apagados.'))return;
  clearGuide();conditionManual=true;
 });
 // Evita transportar um rascunho do guia ao abrir outra vistoria ou outro ponto.
 const oldReset=reset;
 reset=function(){clearGuide();return oldReset.apply(this,arguments)};
 const oldFill=fill;
 fill=function(){clearGuide();const result=oldFill.apply(this,arguments);seedCondition();return result};
 // A troca direta de ponto não passa necessariamente por reset/fill.
 let beforeEdit=null;
 document.getElementById('entries').addEventListener('click',e=>{if(e.target.closest('[data-edit]'))beforeEdit=context()},true);
 document.getElementById('entries').addEventListener('click',e=>{if(e.target.closest('[data-edit]')){const before=beforeEdit;queueMicrotask(()=>{if(before&&!sameContext(before,context())){clearGuide();seedCondition()}})}});
 document.getElementById('savedPointPicker')?.addEventListener('vistoria-saved-point-opened',()=>{clearGuide();seedCondition()});
 showStep(0);updateTarget();updatePreview();
 // Sugestões locais e opcionais: não entram no relatório sem confirmação.
 const suggestionPanels=[];
 for(const [id,label] of [['impact','Sugerir impacto potencial'],['action','Sugerir ação recomendada']]){
  const field=document.getElementById(id);if(!field)continue;
  const panel=document.createElement('details');panel.className='technical-suggestion';
  const summary=document.createElement('summary');summary.textContent=label;
  const note=document.createElement('p');note.className='suggestion-note';note.textContent='Sugestão para revisão — não é diagnóstico confirmado.';
  const previewText=document.createElement('p');previewText.className='technical-suggestion-text';
  const apply=document.createElement('button');apply.type='button';apply.className='secondary';apply.textContent='Usar sugestão';
  const feedback=document.createElement('p');feedback.setAttribute('role','status');feedback.className='muted';
  panel.append(summary,note,previewText,apply,feedback);field.closest('label').after(panel);
  let snapshot=null;
  function refresh(){
   const problem=document.getElementById('problem')?.value.trim()||'';
   const text=api.suggest(problem)[id];snapshot={problem,text,context:context()};
   previewText.textContent=text||'Preencha a condição encontrada para gerar uma sugestão.';
   apply.disabled=!text;apply.textContent=field.value.trim()?'Acrescentar sugestão':'Usar sugestão';feedback.textContent='';
  }
  panel.addEventListener('toggle',()=>{if(panel.open)refresh()});
  document.getElementById('problem')?.addEventListener('input',()=>{if(panel.open)refresh();else snapshot=null});
  field.addEventListener('input',()=>{if(panel.open)apply.textContent=field.value.trim()?'Acrescentar sugestão':'Usar sugestão'});
  apply.onclick=()=>{
   if(!snapshot?.text||!sameContext(snapshot.context,context())||snapshot.problem!==(document.getElementById('problem')?.value.trim()||'')){refresh();feedback.textContent='A condição mudou. Confira a nova sugestão.';return;}
   if(field.value.includes(snapshot.text)){feedback.textContent='Sugestão já incluída.';return}
   field.value=field.value.trimEnd()?(field.value.trimEnd()+'\n\n'+snapshot.text):snapshot.text;
   field.dispatchEvent(new Event('input',{bubbles:true}));
   feedback.textContent='Sugestão incluída. Confira e edite antes de salvar.';
  };
  suggestionPanels.push(()=>{snapshot=null;panel.open=false;feedback.textContent='';});
 }
 const priorReset=reset;reset=function(){for(const clear of suggestionPanels)clear();return priorReset.apply(this,arguments)};
 const priorFill=fill;fill=function(){for(const clear of suggestionPanels)clear();return priorFill.apply(this,arguments)};
 document.getElementById('entries').addEventListener('click',e=>{if(e.target.closest('[data-edit],[data-duplicate-item]'))for(const clear of suggestionPanels)clear()});
})();
