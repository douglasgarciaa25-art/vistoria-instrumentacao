/* Assistente de campo: uma seção por vez, mantendo campos, fotos e salvamento originais. */
(()=>{
 'use strict';
 const form=document.getElementById('form');
 if(!form||document.getElementById('vistoriaWizard'))return;
 const fields=[...form.children].find(el=>el.classList.contains('fields'));
 const photo=form.querySelector('.photo');
 if(!fields||!photo||!document.getElementById('submit'))return;

 const steps=[
  {title:'Identificação',question:'Qual equipamento será inspecionado?',hint:'Informe a TAG e a localização. OS e detalhes adicionais continuam disponíveis.',more:'OS, equipamento e ferramentas adicionais'},
  {title:'Condição encontrada',question:'O que foi encontrado em campo?',hint:'Registre a condição e descreva o fato observado, sem supor causas.',more:'Prioridade e recursos de revisão técnica'},
  {title:'Diagnóstico e impacto',question:'O que foi testado e qual o resultado?',hint:'Informe as consequências. Testes, histórico, checklist e descritivo guiado são opcionais.',more:'Testes, histórico, checklist e descritivo guiado'},
  {title:'Plano de ação',question:'O que deve ser feito ou foi realizado?',hint:'Indique a ação necessária. Prazos, responsáveis e conclusão podem ser detalhados.',more:'Responsável, prazo e conclusão da pendência'},
  {title:'Fotos e salvar',question:'Deseja registrar evidências?',hint:'Adicione fotos da câmera ou da galeria e salve este ponto.',more:''}
 ];
 const fieldSteps={
  tag:0,pointWorkOrder:0,area:0,equipment:0,
  condition:1,priority:1,status:1,problem:1,
  analysisHistory:2,analysisDraft:2,impact:2,
  action:3,owner:3,deadline:3
 };
 const optionalIds=new Set(['pointWorkOrder','equipment','priority','owner','deadline']);
 const group=new Map();
 let last=0,lastOptional=false;
 for(const child of [...fields.children]){
  const input=child.matches('label')?child.querySelector('input[id],select[id],textarea[id]'):null;
  if(input&&Object.prototype.hasOwnProperty.call(fieldSteps,input.id)){
   last=fieldSteps[input.id];lastOptional=optionalIds.has(input.id);
  }
  if(child.querySelector?.('#analysisDraft')||child.classList.contains('guided-description')){
   last=2;lastOptional=true;
  }
  if(child.classList.contains('technical-review'))lastOptional=true;
  group.set(child,{step:last,optional:lastOptional});
 }
 for(const child of [...form.children]){
  if(child===fields)continue;
  if(child.classList.contains('photo'))group.set(child,{step:4,optional:false});
  else if(child.classList.contains('completion'))group.set(child,{step:3,optional:true});
  else if(child.querySelector?.('#inspectionType'))group.set(child,{step:2,optional:true});
  else if(child.classList.contains('actions')&&child.querySelector('#submit'))group.set(child,{step:4,optional:false});
 }

 // Agrupa visualmente sem recriar controles, valores ou eventos.
 const quickHeadings=[];
 const quickSections=[['1. Identificação do equipamento','tag'],['2. Problema e diagnóstico','condition'],['3. Impacto e consequências','impact'],['4. Ação e acompanhamento','action']];
 for(const [title,id] of quickSections){
  const label=document.getElementById(id)?.closest('label');
  if(!label||label.parentElement!==fields)continue;
  const heading=document.createElement('h3');heading.className='quick-section-title';heading.textContent=title;heading.hidden=true;label.before(heading);quickHeadings.push(heading);
 }
 // Catálogo único: a corretiva mantém os textos técnicos livres e o campo equipment persistido.
 let correctiveEquipmentUI=null,correctiveEquipmentLast=null;
 function installCorrectiveEquipment(){
  const equipment=$('equipment'),label=equipment.closest('label');
  const box=document.createElement('div');box.className='corrective-equipment-picker';
  box.innerHTML='<label>Grandeza / família<select id="correctiveGroup"></select></label><label>Tipo de instrumento / equipamento<select id="correctiveProfile"></select></label><p class="muted">Selecione o tipo ou use a descrição manual para informar modelo e detalhes específicos.</p>';
  label.before(box);group.set(box,{step:0,optional:false});group.set(label,{step:0,optional:false});
  const family=box.querySelector('#correctiveGroup'),profile=box.querySelector('#correctiveProfile');
  const classificationHint=document.createElement('p');classificationHint.className='muted classification-hint';classificationHint.hidden=true;box.append(classificationHint);
  let familySignature='';
  function refreshFamilies(keep=''){const rows=sectorGroups();const extra=routineGroups.find(row=>row[0]===keep);const visible=extra&&!rows.includes(extra)?[...rows,extra]:rows;const signature=JSON.stringify(visible.map(row=>row[0]));if(signature!==familySignature){familySignature=signature;family.replaceChildren(new Option('Selecionar família',''),...visible.map(row=>new Option(row[0],row[0])));}family.value=keep;}
  refreshFamilies();
  const manual='__manual__';
  function options(selected=''){
   const row=routineGroups.find(row=>row[0]===family.value);
   profile.replaceChildren(new Option('Selecionar tipo',''),...(row?.[2]||[]).map(p=>new Option(p,p)),new Option('Outro / descrição manual',manual));
   profile.value=selected;
  }
  label.classList.add('corrective-equipment-manual');
  // Preserva descrições legadas e só altera o valor mediante seleção explícita.
  family.addEventListener('change',()=>{options();label.dataset.manual='true';});
  profile.addEventListener('change',()=>{
   if(profile.value===manual){label.dataset.manual='true';equipment.focus();return;}
   if(!profile.value)return;
   if(equipment.value.trim()&&equipment.value.trim()!==profile.value&&!confirm('Substituir a descrição atual do equipamento pelo tipo selecionado?')){correctiveEquipmentLast=null;sync();return;}
   equipment.value=profile.value;correctiveEquipmentLast=$('sector').value+'|'+equipment.value.trim();label.dataset.manual='false';
   equipment.dispatchEvent(new Event('input',{bubbles:true}));
  });
  function sync(){
   const value=equipment.value.trim();
   const key=$('sector').value+'|'+value;
   if(key===correctiveEquipmentLast)return;
   correctiveEquipmentLast=key;
   const row=sectorGroups().find(row=>row[2].includes(value))||routineGroups.find(row=>row[2].includes(value));
   const inferred=value?inferRoutineProfile(value):'';
   const suggested=row||sectorGroups().find(row=>row[2].includes(inferred));
   refreshFamilies(suggested?.[0]||'');
   options(row?value:value?manual:'');
   label.dataset.manual=String(Boolean(value&&!row));
   classificationHint.hidden=!value||!!row||!inferred||inferred==='Geral';classificationHint.textContent=classificationHint.hidden?'':'Tipo sugerido pelo equipamento: '+inferred+'. Confira antes de selecionar.';
  }
  equipment.addEventListener('input',()=>{if(!routine&&label.dataset.manual==='true'){correctiveEquipmentLast=$('sector').value+'|'+equipment.value.trim();profile.value=manual;}});
  form.querySelector('.tag-fill')?.addEventListener('click',()=>sync());
  $('tag').addEventListener('change',()=>sync());
  correctiveEquipmentUI={box,sync,label};
  sync();
 }
 // Busca de TAG cadastrada na corretiva, com o mesmo catálogo da rotina.
 let correctiveTagUI=null;
 // Área organizacional: respeita aliases e o vínculo dos pontos já salvos.
 function equipmentInInspectionArea(row,selected,reports,canonical){
  const areaKey=value=>String(canonical(value)||'').trim().toLocaleLowerCase('pt-BR');
  const target=areaKey(selected),tagKey=value=>String(value||'').trim().toLocaleUpperCase('pt-BR').replace(/\s+/g,' ');
  if(!target||!tagKey(row?.tag))return false;
  if(areaKey(row.area)===target)return true;
  return (reports||[]).some(report=>areaKey(report.document?.meta?.reportArea)===target&&
   (report.document?.records||[]).some(point=>tagKey(point.tag)===tagKey(row.tag)&&areaKey(point.area)===areaKey(row.area)));
 }
 function inspectionAreaDefault(areas,canonical){
  const names=[...new Map((Array.isArray(areas)?areas:[]).map(canonical).filter(Boolean).map(n=>[n.toLocaleLowerCase('pt-BR'),n])).values()];
  return names.length===1?names[0]:'';
 }
 const areaCanonical=value=>typeof vistoriaCanonicalAreaName==='function'?vistoriaCanonicalAreaName(value):String(value||'').trim();
 const scopedEquipment=row=>equipmentInInspectionArea(row,$('reportArea').value,historyItems,areaCanonical);
 let correctiveCatalog=[];
 function installCorrectiveTag(){
  const tag=$('tag'),label=tag.closest('label'),oldFill=form.querySelector('.tag-fill');
  const panel=document.createElement('div');panel.className='corrective-tag-panel';panel.hidden=true;panel.id='correctiveTagResults';
  const qr=[...fields.children].find(node=>node.matches('button')&&node.textContent.trim()==='Ler QR Code da TAG');
  if(qr){qr.classList.add('corrective-qr-button');qr.setAttribute('aria-label','Ler QR Code da TAG');qr.title='Ler QR Code da TAG';label.classList.add('corrective-tag-with-qr');}
  if(qr){label.after(qr);qr.after(panel);}else label.after(panel);
  group.set(panel,{step:0,optional:false});label.classList.add('corrective-tag-label');oldFill?.classList.add('corrective-tag-legacy');
  tag.placeholder='Buscar ou digitar nova TAG';tag.setAttribute('aria-controls',panel.id);tag.removeAttribute('list');
  let rows=[],loading=false,loaded=false,open=false,selecting=false,limit=30;
  const normalize=v=>String(v||'').trim().toUpperCase();
  function close(){open=false;panel.hidden=true;tag.setAttribute('aria-expanded','false');}
  function draw(){
   panel.hidden=!open||routine;tag.setAttribute('aria-expanded',String(open&&!routine));if(!open||routine)return;
   panel.replaceChildren();const results=document.createElement('div');results.className='corrective-tag-results';
   const query=normalize(tag.value);const items=rows.filter(row=>scopedEquipment(row)&&normalize(row.tag).includes(query));
   for(const row of items.slice(0,limit)){
    const button=document.createElement('button');button.type='button';button.className='secondary';
    const name=document.createElement('strong');name.textContent=row.tag;
    const detail=document.createElement('small');detail.textContent=[row.area,row.equipment].filter(Boolean).join(' · ');
    button.append(name,detail);button.addEventListener('pointerdown',event=>event.preventDefault());button.onclick=()=>{
     if(editing!==null&&tag.value.trim()&&normalize(tag.value)!==normalize(row.tag)&&!confirm('Trocar a TAG deste ponto? Os textos e fotos serão mantidos.'))return;
     selecting=true;tag.value=row.tag;$('area').value=row.area||$('area').value;$('equipment').value=row.equipment||'';
     if(row.area)window.VistoriaAreaDefault?.markSpecific();
     correctiveEquipmentLast=null;correctiveEquipmentUI?.sync();close();tag.dispatchEvent(new Event('input',{bubbles:true}));selecting=false;save();tag.blur();
    };results.append(button);
   }
   if(items.length>limit){const more=document.createElement('button');more.type='button';more.textContent='Mostrar mais TAGs';more.addEventListener('pointerdown',event=>event.preventDefault());more.onclick=()=>{limit+=30;draw();};results.append(more);}
   if(!items.length){const message=document.createElement('p');message.className='muted';message.textContent=!$('reportArea').value.trim()?'Selecione a área da vistoria primeiro.':loading?'Carregando cadastro…':query?(rows.some(row=>normalize(row.tag)===query)?'TAG não vinculada à área selecionada. Confira a área.':'Nenhuma TAG da área encontrada. Digite uma nova TAG se necessário.'):loaded?'Nenhuma TAG cadastrada nesta área.':'Cadastro indisponível. Digite a TAG manualmente.';results.append(message);}
   panel.append(results);
  }
  async function load(){if(loading)return;loading=true;draw();try{rows=(await window.exportEquipmentCatalog?.()||[]).sort((a,b)=>a.tag.localeCompare(b.tag,'pt-BR'));correctiveCatalog=rows;loaded=true;}catch{loaded=false;}finally{loading=false;draw();}}
  function search(){if(routine||selecting)return;open=true;limit=30;draw();if(!loaded)void load();}
  // A TAG digitada pode não ter cadastro atualizado; use apenas histórico exato e campos vazios do novo ponto.
  const historyHint=document.createElement('p');historyHint.className='muted tag-history-hint';historyHint.setAttribute('role','status');historyHint.hidden=true;
  panel.after(historyHint);group.set(historyHint,{step:0,optional:false});
  const readHistory=()=>$('reportArea').value.trim()?window.VistoriaDescritivo?.historicalEquipment(typeof historyItems==='undefined'?[]:historyItems,tag.value,typeof activeReportId==='undefined'?null:activeReportId,editing,{reportArea:$('reportArea').value,area:$('area').value,canonical:areaCanonical}):null;
  tag.addEventListener('input',()=>{historyHint.hidden=true;});
  tag.addEventListener('change',()=>{
   if(routine||editing!==null||!tag.value.trim())return;
   const past=readHistory();if(!past)return;
   const equipment=$('equipment');
   if(!equipment.value.trim()){
    equipment.value=past.equipment;correctiveEquipmentLast=null;correctiveEquipmentUI?.sync();
    equipment.dispatchEvent(new Event('input',{bubbles:true}));save();
    historyHint.textContent='Equipamento recuperado do histórico'+(past.date?' ('+past.date.split('-').reverse().join('/')+')':'')+'. Confira identificação e família.';historyHint.hidden=false;
   }else if(equipment.value.trim()===past.equipment){
    historyHint.textContent='Identificação compatível com histórico. Confira a família sugerida.';historyHint.hidden=false;
   }
  });
  form.addEventListener('reset',()=>{historyHint.hidden=true;});
  tag.addEventListener('focus',search);tag.addEventListener('click',()=>{if(!open)search();});tag.addEventListener('input',search);
  tag.addEventListener('keydown',event=>{if(!routine&&event.key==='Escape')close();});
  tag.addEventListener('focusout',event=>{if(!panel.contains(event.relatedTarget))close();});
  document.addEventListener('pointerdown',event=>{if(event.target!==tag&&!panel.contains(event.target))close();});
  document.addEventListener('equipment-saved',()=>{loaded=false;if(open)void load();});
  correctiveTagUI={panel,label,qr,historyHint,close,isOpen:()=>open,refresh:draw};
 }
 function showCorrectiveEquipment(){
  if(!correctiveEquipmentUI)return;
  correctiveEquipmentUI.box.hidden=routine;
  if(correctiveTagUI){correctiveTagUI.panel.hidden=routine||!correctiveTagUI.isOpen();if(routine){correctiveTagUI.close();correctiveTagUI.historyHint.hidden=true;}else {const {label,panel,qr}=correctiveTagUI;if(qr&&label.nextElementSibling!==qr)label.after(qr);const anchor=qr||label;if(anchor.nextElementSibling!==panel)anchor.after(panel);}}
  if(routine)correctiveEquipmentLast=null;
  else {const {box,label,sync}=correctiveEquipmentUI;if(box.nextSibling!==label)label.before(box);sync();}
 }
 const analysis=document.getElementById('analysisDraft')?.closest('details');
 const editor=document.getElementById('view-editor');
 const submitRow=document.getElementById('submit').closest('.actions');
 submitRow?.classList.add('quick-save-row');
 const saveHint=document.createElement('p');saveHint.className='corrective-save-hint';saveHint.setAttribute('role','status');saveHint.hidden=true;submitRow?.prepend(saveHint);
 // Revisão de qualidade apenas para novos pontos. Todas as orientações são consultivas.
 const qualityReview=document.createElement('details');
 qualityReview.id='pointQualityReview';qualityReview.className='point-quality-review';qualityReview.hidden=true;
 qualityReview.innerHTML='<summary><span>Revisão do preenchimento</span> <b data-quality-count></b></summary><p class="muted">Sugestões para melhorar o relatório. Não impedem o salvamento; informe somente fatos conhecidos.</p><p data-quality-score></p><progress data-quality-progress max="100" value="0" aria-label="Completude do preenchimento"></progress><div data-quality-list></div>';
 submitRow?.before(qualityReview);group.set(qualityReview,{step:4,optional:false});
 const priorityAid=document.createElement('details');priorityAid.className='field-aid-entry';priorityAid.hidden=true;
 priorityAid.innerHTML='<summary>Avaliar prioridade (opcional)</summary><label>Consequência informada<select data-priority-impact><option value="">Selecione</option><option value="limitado">Limitada</option><option value="relevante">Relevante</option><option value="critico">Crítica</option></select></label><label>Urgência informada<select data-priority-urgency><option value="">Selecione</option><option value="planejado">Pode ser programada</option><option value="breve">Tratamento breve</option><option value="imediato">Tratamento imediato</option></select></label><p data-priority-output role="status" class="muted"></p><button type="button" class="secondary" data-priority-apply disabled>Aplicar sugestão</button>';
 qualityReview.querySelector('[data-quality-list]').before(priorityAid);
 let priorityKey='',duplicateKey='',duplicateSource=null,duplicateRows=[];
 const impactChoice=priorityAid.querySelector('[data-priority-impact]'),urgencyChoice=priorityAid.querySelector('[data-priority-urgency]'),priorityOutput=priorityAid.querySelector('[data-priority-output]'),priorityApply=priorityAid.querySelector('[data-priority-apply]');
 function paintPriorityAdvice(){
  const suggestion=window.VistoriaDescritivo?.prioritySuggestion?.(impactChoice.value,urgencyChoice.value)||'';
  priorityOutput.textContent=suggestion?'Sugestão consultiva: '+suggestion+'. Confirme conforme a matriz de criticidade e procedimento aplicáveis da unidade.':'Selecione a consequência e a urgência constatadas.';
  priorityApply.disabled=!suggestion;return suggestion;
 }
 impactChoice.onchange=urgencyChoice.onchange=paintPriorityAdvice;
 priorityApply.onclick=()=>{
  if(priorityAid.hidden||editing!==null)return;
  const suggestion=paintPriorityAdvice(),field=routine?priorityChoice:$('priority');
  if(!suggestion||!field||!confirm('Aplicar prioridade '+suggestion+'? Confirme conforme a classificação vigente da unidade.'))return;
  field.value=suggestion;field.dispatchEvent(new Event('change',{bubbles:true}));save();paintQualityReview();
 };
 let qualitySignature='',qualityVisible=false;
 function paintQualityReview(){
  const api=window.VistoriaDescritivo;
  if(!api?.reviewRecord)return;
  const value=id=>String($(id)?.value||'');
  const point=Object.fromEntries(['tag','area','equipment','pointWorkOrder','condition','status','priority','problem','impact','action','owner','deadline','completionDate','completionWork','completionBy','inspectionType'].map(id=>[id,value(id)]));
  const context={editing:editing!==null,workOrder:value('workOrder'),photos:typeof photos!=='undefined'?photos:[],...(routine?{checks:routineValues(),statusChoice:statusChoice.value,observation:routineObservation.value}:{} )};
  const items=api.reviewRecord(point,context);
  const org=value('reportArea'),scopeKey=JSON.stringify([activeReportId,editing,point.tag,org,point.area,routine,point.pointWorkOrder||context.workOrder,routine?profileSelect.value:'']);
  const pending=['Pendente','Em acompanhamento'].includes(point.status);
  priorityAid.hidden=editing!==null||!point.tag.trim()||!pending;
  if(priorityKey!==scopeKey){priorityKey=scopeKey;impactChoice.value='';urgencyChoice.value='';priorityAid.open=false;paintPriorityAdvice();}
  const source=typeof historyItems==='undefined'?[]:historyItems;
  const profile=routine?profileSelect.value:'',integrator=profile==='Balança CF estática'?value('scaleName')||'BL01':'';
  const dupKey=JSON.stringify([scopeKey,integrator,records.length]);
  if(editing===null&&api.possibleDuplicates){
   if(duplicateKey!==dupKey||duplicateSource!==source){duplicateKey=dupKey;duplicateSource=source;
    const rows=source.filter(r=>r.id!==activeReportId).concat({id:activeReportId,document:{meta:{reportArea:org,workOrder:context.workOrder,date:value('date')},records}});
    duplicateRows=api.possibleDuplicates(rows,point,{reportArea:org,area:point.area,workOrder:context.workOrder,profile,integrator,reportId:activeReportId,pointIndex:editing,canonical:areaCanonical});
   }
   if(duplicateRows.length)items.unshift({field:'tag',message:'Possível registro repetido: '+duplicateRows.length+' ponto(s) da mesma TAG, área, OS e tipo de vistoria. Confira o histórico antes de salvar.'});
  }
  const score=api.fillingScore?.(point,context);if(score){qualityReview.querySelector('[data-quality-score]').textContent='Completude: '+score.percent+'% · '+score.done+' de '+score.total+' critérios. Critérios consultivos, não uma nota de qualidade técnica.';qualityReview.querySelector('[data-quality-progress]').value=score.percent;}
  const visible=editing===null&&!!point.tag.trim()&&!(routine&&profileSelect.value==='Balança CF estática'&&document.getElementById('cfSecondPanel')&&!document.getElementById('cfSecondPanel').hidden);
  qualityReview.hidden=!visible;
  if(visible&&!qualityVisible)qualityReview.open=true;
  if(!visible)qualityReview.open=false;
  qualityVisible=visible;
  const signature=JSON.stringify(items);if(signature===qualitySignature)return;qualitySignature=signature;
  qualityReview.querySelector('[data-quality-count]').textContent=items.length?items.length+' para conferir':'Sem alertas';
  qualityReview.dataset.hasAlerts=String(!!items.length);
  const list=qualityReview.querySelector('[data-quality-list]');list.replaceChildren();
  for(const item of items){
   const button=document.createElement('button');button.type='button';button.className='secondary quality-item';button.textContent=item.message;
   button.addEventListener('click',()=>{
    const id=item.field;
    if(id==='photo'){if(!routine&&!quickMode)setStep(4,true);photo.scrollIntoView({block:'center'});return;}
    if(id==='workOrder'){const target=$('workOrder');target?.scrollIntoView({block:'center'});target?.focus({preventScroll:true});return;}
    if(routine){const target=id==='equipment'?$('routineProfile'):$(id);target?.scrollIntoView({block:'center'});target?.focus({preventScroll:true});return;}
    quickExtrasOpen=true;const index=fieldSteps[id]??3;
    if(id==='equipment'&&correctiveEquipmentUI?.box){const target=$('correctiveProfile');expanded[index]=true;setStep(index,true);target?.scrollIntoView({block:'center'});target?.focus({preventScroll:true});return;}
    openField(id,index);
   });list.append(button);
  }
  if(!items.length){const p=document.createElement('p');p.className='muted';p.textContent='Nenhum alerta pelos critérios de preenchimento. A avaliação técnica continua sendo sua.';list.append(p);}
 }
 // Ferramentas consultivas locais; não criam dados, não baixam fotos antigas e não fazem consultas de rede.
 const fieldAid=document.createElement('details');fieldAid.className='point-quality-review field-aid';fieldAid.hidden=true;
 fieldAid.innerHTML='<summary><span>Histórico da TAG</span><b data-history-count></b></summary><div data-history-content></div>';
 $('tag').closest('label').parentElement.append(fieldAid);group.set(fieldAid,{step:0,optional:false});
 const diagnosticAid=document.createElement('details');diagnosticAid.className='point-quality-review';diagnosticAid.hidden=true;
 diagnosticAid.innerHTML='<summary><span>Roteiro de verificação</span><b>Opcional</b></summary><p class="muted">Use como referência; registre apenas verificações autorizadas e efetivamente realizadas. O checklist existente continua separado.</p><ul data-prompts></ul><div data-checklist-suggestion></div>';
 $('problem').closest('label').after(diagnosticAid);group.set(diagnosticAid,{step:1,optional:false});
 const evidenceAid=document.createElement('details');evidenceAid.className='point-quality-review';evidenceAid.hidden=true;
 evidenceAid.innerHTML='<summary><span>Comparar fotos antes / depois</span><b data-evidence-count></b></summary><p class="muted">Classifique as fotos somente se corresponderem ao antes ou depois da intervenção. A classificação fica na legenda.</p><div data-evidence-labels></div><div data-evidence-preview></div>';
 photo.append(evidenceAid);
 const make=(tag,text,cls)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
 const btn=(label,handler)=>{const el=make('button',label,'secondary quality-item');el.type='button';el.onclick=handler;return el;};
 const fieldText=id=>String($(id)?.value||'').trim();
 let histSignature='',histSource=null,histKey='',histData=null,promptSignature='',evidenceSignature='',evidenceSource=null;
 function paintFieldAid(){
  const api=window.VistoriaDescritivo;if(!api?.tagHistory)return;
  const tag=fieldText('tag'),area=fieldText('area'),reportArea=fieldText('reportArea');
  fieldAid.hidden=!tag||editing!==null;
  if(fieldAid.hidden){fieldAid.open=false;histSignature='';fieldAid.querySelector('[data-history-content]').replaceChildren();}
  else{
   const source=typeof historyItems==='undefined'?[]:historyItems;
   const key=JSON.stringify([tag,area,reportArea,activeReportId,editing]);
   if(histSource!==source||histKey!==key){histSource=source;histKey=key;histData=api.tagHistory(source,tag,{area,reportArea,canonical:areaCanonical,reportId:typeof activeReportId==='undefined'?null:activeReportId,pointIndex:editing});}
   const data=histData;
   const signature=JSON.stringify([key,fieldText('equipment'),data]);if(signature!==histSignature){
    histSignature=signature;const target=fieldAid.querySelector('[data-history-content]');target.replaceChildren();
    fieldAid.querySelector('[data-history-count]').textContent=data.ambiguous?'Conferir área':data.entries.length+' ponto(s)';
    target.append(make('p','Histórico disponível neste aparelho. Dados anteriores não comprovam a condição atual.','muted'));
    if(data.ambiguous)target.append(make('p','A mesma TAG aparece em áreas diferentes. Selecione a área correta para consultar.'));
    if(!data.ambiguous&&!data.entries.length)target.append(make('p','Nenhum ponto histórico compatível na base local.'));
    if(data.recurring.length)target.append(make('p','Temas repetidos em registros com condição anormal (não são causas confirmadas): '+data.recurring.map(x=>x.label+' · '+x.count+' vistorias').join('; ')));
    for(const e of data.entries.slice(0,8)){
     const card=make('div','','field-aid-entry');card.append(make('strong',[e.date,e.status,e.os?'OS '+e.os:''].filter(Boolean).join(' · ')||'Registro anterior'));
     for(const [title,value] of [['Equipamento',e.equipment],['Área',e.area],['Condição',e.problem],['Encaminhamento',e.action],['Serviço registrado',e.work]])if(value)card.append(make('p',title+': '+value));
     if(e.equipment&&!routine&&!fieldText('equipment'))card.append(btn('Usar identificação do equipamento',()=>{
      if(editing!==null||fieldText('equipment')||fieldText('tag')!==tag||fieldText('area')!==area||fieldText('reportArea')!==reportArea)return;
      $('equipment').value=e.equipment;correctiveEquipmentLast=null;correctiveEquipmentUI?.sync();$('equipment').dispatchEvent(new Event('input',{bubbles:true}));save();
     }));
     target.append(card);
    }
    if(data.entries.length>8)target.append(make('p','Exibindo os 8 registros mais recentes. O histórico completo permanece na aba Início.','muted'));
   }
  }
  diagnosticAid.hidden=routine||editing!==null||!tag;
  if(!diagnosticAid.hidden){
   const data=api.diagnosticPrompts(fieldText('equipment'),fieldText('problem'));const active=fieldText('inspectionType');
   const sig=JSON.stringify([data,active]);if(sig!==promptSignature){
    promptSignature=sig;const ul=diagnosticAid.querySelector('[data-prompts]');ul.replaceChildren(...data.prompts.map(p=>make('li',p)));
    const target=diagnosticAid.querySelector('[data-checklist-suggestion]');target.replaceChildren();
    if(data.checklist&&!active&&[...$('inspectionType').options].some(o=>o.value===data.checklist)){
     target.append(btn('Abrir checklist '+data.checklist,()=>{
      if(routine||editing!==null||fieldText('inspectionType')||fieldText('checklistData'))return;
      $('inspectionType').value=data.checklist;$('inspectionType').dispatchEvent(new Event('change',{bubbles:true}));save();
      const holder=$('inspectionType').closest('.wide');if(!quickMode)setStep(2,true);holder?.scrollIntoView({block:'center'});
     }));
    }
   }
  }
 }
 function paintEvidenceAid(){
  const api=window.VistoriaDescritivo;if(!api?.evidenceGroups)return;
  const currentPhotos=typeof photos==='undefined'?[]:photos;
  evidenceAid.hidden=editing!==null||routine||!currentPhotos.length;
  if(evidenceAid.hidden){evidenceAid.open=false;evidenceSource=null;evidenceSignature='';evidenceAid.querySelector('[data-evidence-labels]').replaceChildren();evidenceAid.querySelector('[data-evidence-preview]').replaceChildren();return;}
  const g=api.evidenceGroups(currentPhotos);evidenceAid.querySelector('[data-evidence-count]').textContent=g.before.length+' antes · '+g.after.length+' depois';
  const sig=JSON.stringify(currentPhotos.map(p=>p.caption));if(evidenceSource===currentPhotos&&sig===evidenceSignature)return;
  evidenceSignature=sig;evidenceSource=currentPhotos;
  const labels=evidenceAid.querySelector('[data-evidence-labels]'),preview=evidenceAid.querySelector('[data-evidence-preview]');labels.replaceChildren();preview.replaceChildren();
  for(const [i,p] of currentPhotos.entries()){
   const row=make('div','','field-aid-entry');row.append(make('strong','Foto '+(i+1)+(p.caption?' · '+p.caption:'')));
   for(const [role,label] of [['before','Antes'],['after','Depois']])row.append(btn(label,()=>{
    if(photos!==currentPhotos||photos[i]!==p||editing!==null||routine)return;
    const caption=api.evidenceCaption(p.caption,role);
    if(caption===p.caption)return;p.caption=caption;
    const input=$('thumbs')?.querySelector('[data-caption="'+i+'"]');if(input)input.value=caption;
    save();paintEvidenceAid();paintQualityReview();
   }));labels.append(row);
  }
  if(g.before.length&&g.after.length){
   const grid=make('div','','evidence-comparison');
   for(const [role,label] of [['before','Antes'],['after','Depois']]){
    const box=make('div');box.append(make('strong',label));
    const select=make('select');select.setAttribute('aria-label','Selecionar foto '+label);
    for(const i of g[role])select.append(new Option('Foto '+(i+1),String(i)));
    const img=make('img');img.alt='Evidência '+label.toLowerCase();img.loading='lazy';
    const update=()=>{const src=String(currentPhotos[Number(select.value)]?.src||'');if(/^data:image\/(?:jpeg|png|webp|gif);base64,/i.test(src))img.src=src;else img.removeAttribute('src');};
    select.onchange=update;box.append(select,img);grid.append(box);update();
   }preview.append(grid);
  }else preview.append(make('p','Classifique uma foto de cada momento para comparar lado a lado.','muted'));
 }
 function installPolish(){
  for(const id of ['problem','impact','action','completionWork','routineObservation']){
   const field=$(id);if(!field)continue;
   const button=btn('Revisar texto e acentuação',()=>{
    if(editing!==null)return;const api=window.VistoriaDescritivo;const next=api?.polish(field.value);if(next===undefined||next===field.value)return notify('Nenhum ajuste de formatação necessário.');
    if(!confirm('Confira a acentuação e a formatação abaixo antes de aplicar. O conteúdo técnico deve permanecer igual.\n\n'+next))return;
    field.value=next;field.dispatchEvent(new Event('input',{bubbles:true}));save();
   });button.classList.add('polish-field');field.closest('label')?.append(button);field.spellcheck=true;
  }
 }
 const style=document.createElement('style');
 style.textContent=[
  '#identification #meta[hidden],#identification > details[hidden],#view-editor .editor-steps[hidden],#form .wizard-pending[hidden],#form .wizard-pending button[hidden]{display:none!important}',
  '#form [data-wizard-hidden="true"],#form .wizard-footer button[hidden],#form .wizard-more[hidden]{display:none!important}',
  '#form .wizard-box{margin:8px 0 14px;background:transparent;border:0;border-radius:0;padding:0;box-shadow:none}',
  '#form .wizard-eyebrow{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:11px;color:#6f607c;font-weight:700;letter-spacing:.3px}',
  '#form .wizard-title{font-size:19px;line-height:1.28;color:#321653;margin:7px 0 4px;font-weight:700}',
  '#form .wizard-question{margin:0;font-size:13px;color:#372b43;font-weight:650}',
  '#form .wizard-caption{font-size:12px;color:#696173;line-height:1.55;margin:6px 0 0}',
  '#form .wizard-progress{width:100%;height:5px;accent-color:#351463;margin:5px 0 2px}',
  '#form .wizard-pending{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:10px;font-size:12px;color:#59476b}',
  '#form .wizard-pending button{min-height:40px;padding:8px 12px;font-size:12px}',
  '#form .wizard-navigation{margin:8px 0 0;border-top:0;padding-top:0}',
  '#form .wizard-navigation summary{cursor:pointer;font-size:12px;color:#513c64;font-weight:650}',
  '#form .wizard-steps{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-top:11px}',
  '#form .wizard-steps button{min-height:39px;font-size:11px;padding:8px 9px;line-height:1.3;background:#f5f1f8;color:#4b3a5a;border:1px solid #e4dcea;text-align:left;justify-content:flex-start}',
  '#form .wizard-steps button[aria-current="step"]{background:#351463;color:#fff;border-color:#351463}',
  '#form .wizard-more{width:100%;margin-top:14px;min-height:42px;justify-content:space-between;text-align:left;background:#f4f0f8;color:#462d60;border:1px solid #e7dff0;font-size:12px}',
  '#form .wizard-more[aria-expanded="true"]{background:#eae1f4}',
  '#form .wizard-footer{display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:center;margin-top:16px;padding-top:15px;border-top:1px solid #e9e5ee}',
  '#form .wizard-footer button{min-width:0;width:100%;min-height:47px}',
  '#form .wizard-footer p{grid-column:1/-1;grid-row:1;font-size:11px;line-height:1.45;color:#747082;margin:0}',
  '#form>.fields{row-gap:12px}',
  '#form > .step[hidden],#form > p.muted[hidden]{display:none!important}',
  '#form > .wizard-more{margin:0 0 12px;min-height:40px}',
  '#form .wizard-pending{margin-top:5px}',
  '#form .wizard-caption{margin-top:3px}',
  '#form .wizard-footer{margin-top:12px;padding-top:10px}',
  '#form .wizard-footer button:disabled{opacity:.45}',
  '@media(max-width:600px){#form>.fields{grid-template-columns:minmax(0,1fr)}#form .wizard-title{font-size:18px}#form .wizard-footer button{min-height:48px}}',
  '#form .photo .thumbs{margin-top:12px}',
  '@media(min-width:760px){#form .wizard-steps{grid-template-columns:repeat(3,minmax(0,1fr))}}',
  '#identification .wizard-meta-toggle{width:100%;text-align:left;justify-content:flex-start;line-height:1.4;font-size:12px;min-height:46px}',
  '#identification #meta{margin-top:15px}',
  '@media(max-width:450px){#form .wizard-box{padding:0}#form .wizard-title{font-size:18px}#form .wizard-steps button{font-size:11px}#form .wizard-footer{gap:8px}}'
 ].join('\n');
 document.head.append(style);

 const wizard=document.createElement('section');
 wizard.id='vistoriaWizard';wizard.className='wizard-box';
 wizard.setAttribute('aria-label','Assistente de preenchimento em campo');
 wizard.innerHTML='<div class="wizard-eyebrow"><span>PREENCHIMENTO DO PONTO</span><span id="wizardCounter" role="status" aria-live="polite" aria-atomic="true">Etapa 1 de 5</span></div>'
  +'<progress class="wizard-progress" max="5" value="1" aria-label="Progresso do preenchimento"></progress>'
  +'<h3 class="wizard-title" id="wizardTitle" tabindex="-1"></h3>'
  +'<p class="wizard-question" id="wizardQuestion"></p>'
  +'<p class="wizard-caption" id="wizardCaption"></p>'
  +'<div class="wizard-pending"><span id="wizardPendingCount" role="status" aria-live="polite"></span><button type="button" class="secondary" id="wizardGoPending" hidden>Ir para próximo pendente</button></div>'
  +'<details class="wizard-navigation" id="wizardNavigation"><summary>Ir para outra etapa</summary><div class="wizard-steps" role="group" aria-label="Selecionar etapa"></div></details>'
  +'<button type="button" class="secondary wizard-more" id="wizardMore" aria-expanded="false" hidden></button>';
 fields.before(wizard);
 const modeBar=document.createElement('div');
 modeBar.className='wizard-mode-bar corrective-fill-bar';
 modeBar.setAttribute('role','group');
 modeBar.setAttribute('aria-label','Modo de preenchimento');
 modeBar.innerHTML='<button type="button" class="secondary" id="wizardQuickMode" aria-label="Preenchimento rápido">Rápido</button><button type="button" class="secondary" id="wizardGuidedMode" aria-label="Preenchimento guiado">Guiado</button>';
 wizard.before(modeBar);
 const quickExtras=document.createElement('button');quickExtras.type='button';quickExtras.className='secondary quick-extras-toggle';quickExtras.setAttribute('aria-expanded','false');quickExtras.textContent='Mostrar campos complementares';modeBar.after(quickExtras);
 let quickExtrasOpen=false;
 function paintQuickExtras(enabled){
  quickExtras.hidden=!enabled;quickExtras.setAttribute('aria-expanded',String(quickExtrasOpen));quickExtras.textContent=quickExtrasOpen?'Recolher campos complementares':'Mostrar campos complementares';
  for(const id of ['pointWorkOrder','owner','deadline']){
   const field=document.getElementById(id),holder=field?.closest('label');if(holder)holder.dataset.quickExtraHidden=String(enabled&&!quickExtrasOpen&&!field.value.trim()&&!holder.contains(document.activeElement));
  }
 }
 quickExtras.onclick=()=>{quickExtrasOpen=!quickExtrasOpen;render()};
 style.textContent+='\n#form .wizard-mode-bar{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}#form .wizard-mode-bar button{flex:1;min-height:44px}#form .wizard-mode-bar button[aria-pressed="true"]{background:#351463;color:white}#form .wizard-box[hidden],#form .wizard-footer[hidden]{display:none!important}';

 // Rotina: aproveita os campos persistidos e o checklist já exportado nos relatórios.
 const routineProfiles={
 'Geral':['Identificação e TAG','Fixação e integridade física','Limpeza e conservação','Cabos e conexões (quando aplicável)','Indicação ou sinal (quando verificado)','Danos ou vazamentos aparentes'],
 "Instrumento / transmissor":["TAG e identificação","Fixação, suporte e alinhamento","Limpeza da haste ou elemento sensor","Integridade dos conduletes e prensa-cabos","Cabos e conexões","Alimentação (quando verificada)","Indicação local (quando verificada)","Sinal no supervisório e coerência com o processo (quando verificados)","Faixa de medição (quando conferida)","Vazamentos aparentes"],
 "Painel / CLP":["Identificação e sinalização","Limpeza externa","Limpeza interna (somente com acesso autorizado)","Organização dos cabos e canaletas (quando acessíveis)","Portas, fechaduras e vedação","Prensa-cabos e entradas","Aterramento visível","Ventilação (quando verificada)","Comunicação e alarmes (quando consultados)"],
 "Balança integradora":["TAG e identificação","Limpeza e acúmulo de material na estrutura e roletes","Células de carga, suportes e interferências mecânicas","Sensor de velocidade, roda dentada e alinhamento","Cabos e caixa de junção","Integrador, display e teclado","Indicação de vazão e velocidade (quando verificada)","Comunicação e coerência com o CLP (quando verificadas)","Zero (somente se verificado)","Span ou calibração (somente se executados)"],
 "Balança dinâmica":["TAG e identificação","Limpeza e integridade da estrutura de pesagem","Células de carga, suportes e interferências mecânicas","Sensor de velocidade e alinhamento (quando aplicável)","Cabos e caixa de junção","Indicador e comunicação (quando verificados)","Indicação em movimento (quando verificada)","Zero (somente se verificado)","Aferição dinâmica (somente se executada)"],
 "Balança estática":["TAG e identificação","Limpeza e integridade da plataforma","Células de carga e apoios","Cabos e caixa de junção","Indicador, display e teclado","Indicação de peso (quando verificada)","Zero (somente se verificado)","Calibração (somente se executada)"],
 "Balança CF estática":["TAG e identificação","Limpeza e integridade da plataforma","Células de carga e apoios","Cabos e caixa de junção","Indicador, display e teclado","Indicação de peso (quando verificada)","Zero (somente se verificado)","Calibração (somente se executada)"],
 "Válvula / posicionador":["TAG e identificação","Fixação e integridade do conjunto","Alimentação pneumática (quando aplicável e verificada)","Mangueiras e conexões","Vazamentos aparentes","Acúmulo de material e obstruções","Posicionador e indicação de posição","Movimentação (somente se testada)"],
 'Analisador de pH':['Identificação e integridade','Alimentação e display (quando verificados)','Limpeza e conservação do eletrodo','Cabos e conexões','Indicação local e no supervisório (quando verificadas)','Calibração (somente se executada)'],
 'Medidor de vazão':['TAG e identificação','Integridade do sensor e transmissor','Cabos, conexões e aterramento visível','Indicação de vazão e comunicação (quando verificadas)','Condição da instalação e vazamentos aparentes'],
 'Inversor / acionamento':['Identificação e integridade','Ventilação e limpeza externa','Cabos e conexões acessíveis','Indicação de alarmes ou falhas','Indicação de frequência ou estado (quando verificada)'],
 'Rede industrial':['Identificação dos dispositivos','Integridade de cabos e conectores','Fixação e proteção','Indicação de comunicação e alarmes','Diagnóstico (quando consultado)'],
 'Chave / detector':['TAG e identificação','Fixação e alinhamento','Integridade e limpeza','Cabos, conectores e vedação','Indicação ou atuação (somente se testada)']
 };
 // Catálogo extensível por grandeza; os perfis legados mantêm nomes e checklists.
 const routineGroups=[["Geral / Outros","Geral",["Geral","Instrumento / transmissor","Chave / detector","Outro instrumento"]],["Pressão / Vácuo","Instrumento / transmissor",["Instrumento de pressão (geral)","Transmissor de pressão relativa","Transmissor de pressão absoluta","Transmissor de pressão diferencial","Transmissor de vácuo","Manômetro","Vacuômetro","Pressostato","Chave de pressão diferencial","Selo diafragma","Sensor de pressão piezorresistivo","Sensor de pressão capacitivo","Sensor de pressão piezoelétrico","Outro instrumento de pressão"],["Tomadas de pressão, linhas de impulso e manifold (quando aplicável)","Condição de vedação e vazamentos aparentes","Zero e resposta à pressão (somente se verificados)"]],["Vazão","Medidor de vazão",["Medidor de vazão","Medidor eletromagnético","Medidor Coriolis (vazão)","Medidor ultrassônico (vazão)","Medidor ultrassônico clamp-on","Medidor Vortex","Medidor de turbina","Rotâmetro","Placa de orifício","Tubo Venturi","Tubo Pitot","Bocal de vazão","Medidor mássico térmico","Medidor de deslocamento positivo","Medidor de engrenagens ovais","Medidor de disco nutante","Medidor de pistão oscilante","Medidor de palhetas","Medidor de área variável","Medidor de canal aberto","Calha Parshall","Vertedor de vazão","Medidor multifásico","Chave de fluxo","Medidor de sólidos em queda","Outro medidor de vazão"],["Condição da montagem e trecho de medição (quando aplicável)","Totalização, zero e diagnóstico (somente se verificados)"]],["Temperatura","Instrumento / transmissor",["Instrumento de temperatura (geral)","Sensor PT100","Sensor PT1000","Termopar","Termistor NTC / PTC","Transmissor de temperatura","Termômetro bimetálico","Termômetro de expansão","Pirômetro infravermelho","Câmera termográfica","Termostato","Chave de temperatura","Poço termométrico","Outro instrumento de temperatura"],["Elemento sensor, poço e conexões (quando aplicável)","Compensação e coerência térmica (quando verificadas)"]],["Nível","Instrumento / transmissor",["Instrumento de nível (geral)","Radar de nível sem contato","Radar de onda guiada","Ultrassônico de nível","Transmissor hidrostático","Transmissor de nível por pressão diferencial","Sensor capacitivo de nível","Chave de nível vibratória","Chave de nível capacitiva","Chave de nível por boia","Chave de nível condutiva","Chave de nível óptica","Chave de nível por pá rotativa","Chave de nível por membrana","Nível radiométrico","Nível por laser","Nível por borbulhamento","Nível por deslocador","Nível magnético","Nível magnetostritivo","Indicador de nível visual","Outro instrumento de nível"],["Montagem, referência de nível e obstruções aparentes","Eco, indicação ou atuação (quando verificados)"]],["Peso / Massa","Instrumento / transmissor",["Balança integradora","Balança dinâmica","Balança estática","Balança CF estática","Célula de carga","Indicador / integrador de pesagem","Dosador gravimétrico","Sistema de pesagem rodoviária","Sistema de pesagem de silo","Sistema de pesagem de plataforma","Sistema de pesagem de correia","Sistema de pesagem de batelada","Sistema de pesagem de caçamba","Sistema de pesagem de ponte rolante","Sistema de pesagem de ensacadeira","Sistema de pesagem de laboratório","Outro instrumento de pesagem"],["Suportes, apoios e interferências mecânicas","Conexões da célula de carga e indicação (quando aplicável)","Zero e resposta à carga (somente se verificados)"]],["Densidade","Instrumento / transmissor",["Densímetro (geral)","Densímetro radiométrico","Densímetro Coriolis","Densímetro vibratório","Densímetro hidrostático","Densímetro ultrassônico","Densímetro de tubo oscilante","Densímetro de garfo vibratório","Densímetro óptico","Outro densímetro"],["Condição externa do sensor e instalação (sem intervenção em fonte radioativa)","Indicação, compensação e comparação com referência (somente se verificadas)"]],["pH","Analisador de pH",["Analisador de pH","Eletrodo de pH","Sensor digital de pH","Transmissor de pH","pHmetro portátil / bancada","Outro instrumento de pH"],["Condição do eletrodo e sistema de referência (quando aplicável)","Compensação de temperatura (quando verificada)"]],["Condutividade / Salinidade","Instrumento / transmissor",["Condutivímetro","Sensor condutivo de dois eletrodos","Sensor condutivo de quatro eletrodos","Sensor de condutividade indutivo","Sensor de resistividade","Analisador de salinidade","Analisador de sólidos dissolvidos (TDS)","Outro instrumento de condutividade"],["Condição dos eletrodos ou elemento indutivo","Constante de célula e compensação térmica (quando conferidas)"]],["Umidade / Ponto de orvalho","Instrumento / transmissor",["Medidor de umidade (geral)","Sensor de umidade relativa","Medidor de umidade por micro-ondas","Medidor de umidade por infravermelho","Medidor de umidade capacitivo","Medidor de umidade resistivo","Medidor de umidade gravimétrico","Analisador de umidade em sólidos","Higrômetro","Transmissor de ponto de orvalho","Outro instrumento de umidade"],["Condição do elemento sensível e proteção","Coerência da leitura e compensação (quando verificadas)"]],["Velocidade / Rotação","Instrumento / transmissor",["Sensor de velocidade (geral)","Encoder incremental","Encoder absoluto","Tacômetro","Sensor indutivo de rotação","Sensor Hall de rotação","Sensor óptico de rotação","Chave de velocidade / subvelocidade","Sensor de velocidade de correia","Outro instrumento de velocidade"],["Alinhamento, distância e fixação do alvo","Indicação ou pulsos (somente se verificados)"]],["Vibração","Instrumento / transmissor",["Medidor de vibração (geral)","Acelerômetro","Sensor piezoelétrico de vibração","Transmissor de vibração","Sensor de proximidade de eixo","Sensor de velocidade vibratória","Chave de vibração","Analisador de vibração","Outro instrumento de vibração"],["Fixação e orientação do sensor","Sinal e condição vibratória (quando verificados)"]],["Posição / Deslocamento / Distância","Instrumento / transmissor",["Sensor de posição (geral)","Sensor LVDT","Sensor RVDT","Sensor potenciométrico","Sensor magnetostritivo de posição","Sensor laser de distância","Sensor ultrassônico de distância","Sensor de proximidade indutivo","Sensor de proximidade capacitivo","Sensor de proximidade magnético","Sensor fotoelétrico","Chave fim de curso","Resolver","Inclinômetro","Outro instrumento de posição"],["Alinhamento, folga e alvo (quando aplicáveis)","Resposta, curso ou atuação (somente se testados)"]],["Força / Torque / Deformação","Instrumento / transmissor",["Sensor de força","Transdutor de torque","Torquímetro","Extensômetro","Dinamômetro","Outro instrumento de força / torque"],["Condição da montagem e acoplamento","Zero e resposta ao esforço (somente se verificados)"]],["Viscosidade / Reologia","Instrumento / transmissor",["Viscosímetro rotacional","Viscosímetro vibratório","Viscosímetro capilar","Viscosímetro de esfera","Reômetro","Outro instrumento de viscosidade"],["Condição do elemento de medição e temperatura","Comparação com referência (somente se realizada)"]],["Turbidez / Sólidos suspensos","Instrumento / transmissor",["Turbidímetro","Nefelômetro","Sensor óptico de turbidez","Analisador de sólidos suspensos","Sensor de claridade / transparência","Outro instrumento de turbidez"],["Condição e limpeza das superfícies ópticas","Coerência e referência (quando verificadas)"]],["Granulometria / Partículas","Instrumento / transmissor",["Analisador granulométrico a laser","Analisador por imagem","Analisador granulométrico ultrassônico","Contador de partículas","Analisador por peneiramento","Outro analisador granulométrico"],["Amostragem, superfícies de leitura e limpeza","Diagnóstico e resultado (quando verificados)"]],["Concentração / Composição / Teor","Instrumento / transmissor",["Refratômetro","Analisador de teor de sólidos","Analisador de polpa","Analisador XRF","Analisador XRD","Espectrômetro NIR","Espectrômetro Raman","Espectrofotômetro","Analisador de composição online","Analisador de concentração química","Analisador de cor","Analisador de Brix","Outro analisador de composição"],["Condição externa do sistema de amostragem e análise","Diagnóstico e comparação com referência (somente se verificados)"]],["Análise de gases / Emissões","Instrumento / transmissor",["Analisador de gases (geral)","Analisador de oxigênio (O₂)","Analisador de monóxido de carbono (CO)","Analisador de dióxido de carbono (CO₂)","Analisador de sulfeto de hidrogênio (H₂S)","Analisador de metano (CH₄)","Analisador de amônia (NH₃)","Analisador de NOx","Analisador de SO₂","Analisador de hidrogênio (H₂)","Analisador de cloro gasoso","Detector de gás combustível (LEL)","Detector multigás","Detector de gás tóxico","Analisador de VOC","Analisador de gases por infravermelho","Analisador por célula eletroquímica","Analisador de oxigênio por zircônia","Analisador paramagnético","Cromatógrafo de gases","Analisador de emissão de partículas","Opacímetro","Outro analisador de gases"],["Condição externa da amostragem e filtros acessíveis","Alarmes, diagnóstico e teste funcional (somente se verificados conforme procedimento)"]],["Análise de líquidos / Qualidade da água","Instrumento / transmissor",["Analisador ORP / potencial redox","Sensor de oxigênio dissolvido","Analisador de cloro residual","Analisador de ozônio","Analisador de fluoreto","Analisador de nitrato","Analisador de amônio","Analisador de fosfato","Analisador de sílica","Analisador de sódio","Analisador de dureza","Analisador de alcalinidade","Analisador TOC","Analisador DQO","Analisador DBO","Analisador de óleo em água","Analisador de íons seletivos","Outro analisador de líquidos"],["Condição do sensor e sistema de amostragem","Reagentes, referência e diagnóstico (quando aplicáveis e verificados)"]],["Grandezas elétricas / Energia","Instrumento / transmissor",["Transmissor de corrente","Transmissor de tensão","Transmissor de potência","Medidor de energia","Multimedidor elétrico","Amperímetro","Voltímetro","Ohmímetro","Frequencímetro","Medidor de fator de potência","Transformador de corrente (TC)","Transformador de potencial (TP)","Analisador de qualidade de energia","Sensor de corrente Hall","Medidor de isolamento","Medidor de aterramento","Medidor de resistência","Outro instrumento elétrico"],["Condição externa e identificação das conexões (sem acesso energizado não autorizado)","Indicação e coerência das grandezas (quando verificadas)"]],["Radiação","Instrumento / transmissor",["Detector de radiação","Monitor de área radiológico","Dosímetro","Detector Geiger-Müller","Detector de cintilação","Detector de nêutrons","Outro monitor radiológico"],["Condição externa e sinalização (sem intervenção em fontes)","Diagnóstico e registros autorizados (quando verificados)"]],["Corrosão / Erosão","Instrumento / transmissor",["Sonda de corrosão por resistência elétrica","Sonda de polarização linear","Monitor de erosão","Medidor de perda de espessura","Outro instrumento de corrosão"],["Condição externa da sonda e conexões","Indicação de tendência (quando verificada)"]],["Luminosidade / Óptica","Instrumento / transmissor",["Luxímetro","Fotocélula","Sensor de luminosidade","Radiômetro óptico","Sensor UV","Sensor infravermelho","Outro instrumento óptico"],["Limpeza e condição da superfície óptica","Indicação ou atuação (quando verificada)"]],["Acústica / Ruído","Instrumento / transmissor",["Decibelímetro","Dosímetro de ruído","Microfone industrial","Sensor de emissão acústica","Detector ultrassônico de vazamento","Outro instrumento acústico"],["Condição do elemento acústico","Indicação e diagnóstico (quando verificados)"]],["Espessura / Dimensão / Volume","Instrumento / transmissor",["Medidor de espessura ultrassônico","Medidor de espessura a laser","Medidor de espessura radiométrico","Sensor dimensional","Scanner 3D","Medidor de volume","Outro instrumento dimensional"],["Alinhamento, referência e condição do elemento sensor","Comparação dimensional (somente se verificada)"]],["Segurança / Detecção","Chave / detector",["Detector de metais","Detector de rasgo de correia","Chave de desalinhamento de correia","Chave de emergência por cabo","Detector de chama","Detector de fumaça","Detector de incêndio","Barreira fotoelétrica de segurança","Scanner de segurança","Sensor de presença","Outro detector de segurança"],["Condição externa, sinalização e integridade","Atuação e intertravamento (somente se testados conforme procedimento)"]],["Automação / Controle","Painel / CLP",["Painel / CLP","Rede industrial","Inversor / acionamento","Válvula / posicionador","IHM","CLP / PLC","Remota de entradas e saídas","Módulo de entrada analógica","Módulo de saída analógica","Módulo de entrada digital","Módulo de saída digital","Controlador PID","Controlador de processo","Fonte de alimentação","Barreira intrínseca","Isolador galvânico","Conversor de sinal","Conversor I/P","Switch industrial","Gateway industrial","Rádio industrial","Fibra óptica / conversor","Válvula de controle","Válvula on/off","Válvula solenoide","Posicionador eletropneumático","Posicionador digital","Atuador pneumático","Atuador elétrico","Atuador hidráulico","Servoacionamento","Soft starter","Outro equipamento de automação"],["Integridade externa, alimentação e conexões acessíveis","Estado, comunicação ou atuação (somente se verificados)"]]];
 const electricalGroups=[["Motores elétricos","Geral",["Motor de indução","Motor síncrono","Motor CC","Motorredutor","Motor de média tensão"],["Condição externa, ventilação e fixação","Caixa de ligação e cabos (quando acessíveis)","Ruído, vibração e aquecimento (quando verificados)"]],["Proteção e manobra","Geral",["Disjuntor","Contator","Relé de proteção","Relé térmico","Fusível","Chave seccionadora","Chave de partida"],["Identificação, fixação e integridade externa","Indicação de estado e alarmes (quando verificados)"]],["Painéis e distribuição","Painel / CLP",["CCM","Quadro de distribuição","Painel elétrico","Cubículo de média tensão","Barramento","Transformador","Subestação"],["Integridade das portas e sinalização","Condição externa e aterramento visível"]],["Acionamentos elétricos","Inversor / acionamento",["Inversor de frequência","Soft starter","Servoacionamento","Partida direta"],["Ventilação, alarmes e indicação (quando verificados)"]],["Cabos e infraestrutura","Geral",["Cabo de potência","Cabo de comando","Eletrocalha","Eletroduto","Caixa de passagem","Aterramento","SPDA"],["Integridade aparente, identificação e fixação"]],["Alimentação e iluminação","Geral",["Fonte de alimentação","UPS / nobreak","Banco de baterias","Luminária","Tomada industrial","Banco de capacitores"],["Integridade externa, identificação e indicação (quando verificada)"]]];
 routineGroups.push(...electricalGroups);
 const electricalNames=new Set(electricalGroups.map(row=>row[0]));
 const electricalShared=new Set(['Geral / Outros','Grandezas elétricas / Energia','Automação / Controle','Segurança / Detecção']);
 function sectorGroups(value=$('sector').value){
  return routineGroups.filter(row=>value==='Elétrica'?(electricalNames.has(row[0])||electricalShared.has(row[0])):!electricalNames.has(row[0]));
 }
 for(const [group,base,profiles,extra=[]] of routineGroups){
  for(const profile of profiles){
   if(!routineProfiles[profile]){
    const template=group==='Automação / Controle'&&/v[aá]lvula|posicionador|atuador|conversor I\/P/i.test(profile)?'Válvula / posicionador':group==='Automação / Controle'&&/switch|gateway|r[aá]dio|fibra/i.test(profile)?'Rede industrial':group==='Automação / Controle'&&/servoacionamento|soft starter/i.test(profile)?'Inversor / acionamento':base;
    routineProfiles[profile]=[...new Set([...routineProfiles[template],...extra])];
   }
  }
 }
 const normalizeProfileName=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 // Checklists específicos por tecnologia, sem alterar a família de pesagem.
 const technologyDefaults={"Pressão / Vácuo":["Conexão ao processo e integridade da vedação","Obstrução ou vazamento aparente na tomada de pressão","Indicação de pressão e coerência com referência (se verificadas)"],"Vazão":["Sentido do fluxo e condição da montagem","Conexões de processo, suportação e vazamentos aparentes","Indicação de vazão e totalização (quando verificadas)"],"Temperatura":["Condição do elemento de medição e montagem","Proteção contra calor, umidade e danos mecânicos","Indicação de temperatura e coerência com processo (se verificadas)"],"Nível":["Montagem, posição e referência de nível","Acúmulo de material ou interferências aparentes","Indicação ou atuação e coerência com nível real (se verificadas)"],"Densidade":["Condição externa da instalação e trecho de medição","Indicação de densidade e unidade configurada (quando conferidas)","Comparação com referência ou amostra representativa (se realizada)"],"pH":["Condição do sensor e referência (quando aplicável)","Coerência da indicação de pH e temperatura (quando verificadas)","Calibração com soluções tampão (somente se executada)"],"Condutividade / Salinidade":["Condição da célula e instalação","Faixa, unidade e compensação de temperatura (quando conferidas)","Comparação com padrão adequado (somente se realizada)"],"Umidade / Ponto de orvalho":["Condição do elemento sensível e proteção","Representatividade do local ou amostra","Indicação de umidade ou ponto de orvalho (quando verificada)"],"Velocidade / Rotação":["Fixação, alinhamento e integridade do alvo (quando aplicáveis)","Coerência de pulsos ou indicação de velocidade (se verificada)"],"Vibração":["Fixação, orientação e superfície de montagem","Indicação de vibração e unidade (quando verificadas)"],"Posição / Deslocamento / Distância":["Fixação, referência, alinhamento e alvo","Curso, distância ou posição indicada (quando verificados)"],"Força / Torque / Deformação":["Montagem e ausência de esforços parasitas aparentes","Zero e resposta ao esforço (somente se verificados)"],"Viscosidade / Reologia":["Condição do elemento de medição e amostra","Temperatura e indicação de viscosidade (quando conferidas)"],"Turbidez / Sólidos suspensos":["Limpeza das superfícies de leitura e condição da amostra","Indicação e comparação com referência (quando verificadas)"],"Granulometria / Partículas":["Condição do sistema de amostragem e alimentação","Limpeza do caminho de medição e resultado (quando verificados)"],"Concentração / Composição / Teor":["Condição do sistema de amostragem e análise","Indicação, unidade e referência de composição (quando verificadas)"],"Análise de gases / Emissões":["Entradas de amostragem, filtros e condição externa","Indicação, alarmes e diagnóstico (quando verificados)","Verificação funcional com referência adequada (somente se autorizada e executada)"],"Análise de líquidos / Qualidade da água":["Condição da amostragem e conexões de processo","Indicação, unidade e comparação com referência (quando verificadas)"],"Grandezas elétricas / Energia":["Integridade externa e identificação das conexões acessíveis","Indicação, unidade e relação de transformação (quando aplicável e verificada)"],"Radiação":["Integridade externa, sinalização e identificação radiológica","Diagnóstico e registros autorizados (quando verificados)"],"Corrosão / Erosão":["Condição externa da sonda e ponto de monitoramento","Indicação e tendência de desgaste (quando verificadas)"],"Luminosidade / Óptica":["Limpeza e condição da janela óptica","Alinhamento, incidência e indicação (quando verificadas)"],"Acústica / Ruído":["Condição do elemento acústico e proteção","Posicionamento e indicação (quando verificados)"],"Espessura / Dimensão / Volume":["Condição da superfície, alvo ou referência dimensional","Indicação e comparação com referência (quando verificadas)"],"Segurança / Detecção":["Integridade externa e identificação da função de segurança","Alarme, atuação e intertravamento (somente se testados conforme procedimento autorizado)"],"Automação / Controle":["Fixação, ventilação ou proteção conforme o equipamento","Condição externa de conexões acessíveis","Indicação de estado e diagnóstico (quando verificados)"]};
 const technologyRules=[["Pressão / Vácuo","manometro|vacuometro",["Vidro, ponteiro, escala e legibilidade","Posição de repouso e retorno do ponteiro (quando verificados)"]],["Pressão / Vácuo","diferencial",["Linhas de impulso de alta e baixa pressão","Manifold e condição externa das válvulas de bloqueio/equalização"]],["Pressão / Vácuo","transmissor",["Alimentação, sinal de saída e indicação no supervisório (quando verificados)","Faixa configurada e diagnóstico (quando conferidos)"]],["Pressão / Vácuo","pressostato|chave",["Ponto de atuação e rearme (somente se testados)"]],["Pressão / Vácuo","selo diafragma",["Diafragma e capilar acessíveis, sem deformação aparente"]],["Vazão","eletromagnetico",["Aterramento/equipotencialização conforme projeto","Eletrodos e revestimento (somente se acessíveis com isolamento autorizado)","Condição de tubo cheio e diagnóstico de tubo vazio (quando verificados)"]],["Vazão|Densidade","coriolis",["Suportes e ausência de tensões mecânicas aparentes","Diagnóstico dos tubos de medição, ganho de excitação e zero (quando conferidos)"]],["Vazão","ultrassonico",["Qualidade do sinal e trajeto acústico (quando conferidos)"]],["Vazão","clamp-on",["Fixação, espaçamento e acoplamento dos transdutores","Dados de diâmetro e material da tubulação (quando conferidos)"]],["Vazão","vortex",["Trechos retos e vibração externa aparente","Condição do corpo gerador de vórtices (se acessível de forma autorizada)"]],["Vazão","turbina|engrenagens|disco nutante|pistao|palhetas|deslocamento positivo",["Filtro e condição mecânica externa do conjunto","Resposta a pulsos e totalização (quando verificadas)"]],["Vazão","rotametro|area variavel",["Posição de instalação, tubo e escala","Flutuador e liberdade de movimento (quando observáveis)"]],["Vazão","orificio|venturi|pitot|bocal",["Tomadas de pressão e linhas de impulso","Condição do elemento primário (somente se acessível com isolamento autorizado)"]],["Vazão","termico",["Condição do elemento térmico e depósitos aparentes","Configuração do gás (quando conferida)"]],["Vazão","canal aberto|parshall|vertedor",["Geometria do canal/calha, sedimentos e obstruções","Referência de altura e relação nível-vazão (quando conferidas)"]],["Vazão","multifasico",["Condições de escoamento e diagnóstico de fases (quando verificados)"]],["Vazão","chave de fluxo",["Ponto de atuação e retorno (somente se testados)"]],["Vazão","solidos em queda",["Acúmulo no elemento sensor e condição da passagem de sólidos"]],["Temperatura","pt100|pt1000|termistor",["Ligação do elemento resistivo e integridade dos terminais","Resistência e coerência com temperatura (somente se medidas)"]],["Temperatura","termopar",["Polaridade e tipo de termopar/cabo de compensação (quando conferidos)","Continuidade ou sinal em mV (somente se medidos)"]],["Temperatura","transmissor",["Tipo de entrada e faixa configurada (quando conferidos)","Alimentação e saída de sinal (quando verificadas)"]],["Temperatura","pirômetro|pirometro|termografica",["Janela óptica, campo de visão e distância de medição","Emissividade configurada (quando conferida)"]],["Temperatura","termostato|chave",["Ponto de atuação, rearme e indicação (somente se testados)"]],["Temperatura","poco termometrico",["Fixação, vedação e integridade externa do poço"]],["Temperatura","bimetalico|expansao",["Visor, escala e ponteiro em condição de leitura"]],["Nível","radar de nivel|radar de onda",["Condição da antena ou sonda e depósitos aparentes","Zona de medição e qualidade do eco (quando conferidas)"]],["Nível","ultrassonico",["Face do transdutor e obstáculos no percurso acústico","Zona morta e qualidade do eco (quando conferidas)"]],["Nível","hidrostatico|pressao diferencial",["Tomada de pressão, linha de impulso ou respiro conforme instalação","Referência de zero e densidade configurada (quando conferidas)"]],["Nível","capacitiv|condutiv",["Sonda, isolamento e depósitos aparentes","Sensibilidade e atuação (somente se verificadas)"]],["Nível","vibratoria",["Garfo vibratório e acúmulo de material (se acessíveis)","Atuação e retorno (somente se testados)"]],["Nível","boia|deslocador|magnetico",["Condição do mecanismo, câmara e indicador (quando acessíveis)","Movimento ou resposta ao nível (somente se verificados)"]],["Nível","pa rotativa|membrana",["Condição externa da pá ou membrana","Atuação e retorno (somente se testados)"]],["Nível","laser|optica",["Janela óptica, alinhamento e obstáculos"]],["Nível","borbulhamento",["Condição externa da linha de purga e do suprimento","Indicação de vazão de purga (quando verificada)"]],["Nível","magnetostritivo",["Condição da guia, sonda e flutuador (quando acessíveis)"]],["Nível","visual",["Visor, escala e legibilidade","Conexões e vedação aparentes"]],["Nível|Densidade|Espessura / Dimensão / Volume","radiometrico",["Sinalização, suportes e integridade externa do conjunto — sem intervenção na fonte","Diagnóstico do detector (somente por procedimento autorizado)"]],["Densidade","vibratorio|tubo oscilante|garfo",["Condição externa do elemento vibratório e depósitos aparentes","Frequência/diagnóstico e compensação térmica (quando conferidos)"]],["Densidade","hidrostatico",["Tomadas de pressão e referência geométrica (quando conferidas)"]],["Densidade","ultrassonico|optico",["Trajeto de leitura, acoplamento ou janela óptica conforme tecnologia"]],["pH","eletrodo|sensor|analisador|phmetro",["Bulbo, junção de referência e hidratação conforme modelo (quando acessíveis)","Inclinação e offset do eletrodo (quando disponibilizados e conferidos)"]],["pH","transmissor|analisador",["Diagnóstico e compensação de temperatura (quando conferidos)"]],["Condutividade / Salinidade","eletrodos",["Eletrodos e depósitos aparentes","Constante de célula (quando conferida)"]],["Condutividade / Salinidade","indutivo",["Abertura do sensor toroidal e depósitos aparentes"]],["Umidade / Ponto de orvalho","micro-ondas|infravermelho",["Janela de medição e representatividade do produto"]],["Umidade / Ponto de orvalho","ponto de orvalho",["Condição da linha de amostragem e condensação aparente"]],["Umidade / Ponto de orvalho","gravimetrico",["Condição da câmara e referência de massa (quando verificadas)"]],["Velocidade / Rotação","encoder|tacometro",["Acoplamento, eixo e folga (quando acessíveis)","Pulsos, sentido de rotação e resolução (quando verificados)"]],["Velocidade / Rotação","indutivo|hall|optico|chave|correia",["Distância do sensor ao alvo e integridade da roda/alvo","Atuação de velocidade ou subvelocidade (somente se testada)"]],["Vibração","acelerometro|piezoeletrico",["Integridade do cabo e fixação do acelerômetro","Faixa de frequência e sensibilidade (quando conferidas)"]],["Vibração","proximidade",["Folga de montagem e indicação de gap (quando conferidas)"]],["Posição / Deslocamento / Distância","lvdt|rvdt|potenciometrico|resolver",["Acoplamento, curso livre e conexões","Resposta ao deslocamento ou ângulo (somente se verificada)"]],["Posição / Deslocamento / Distância","laser|fotoeletrico",["Janela óptica, alinhamento e alvo"]],["Posição / Deslocamento / Distância","ultrassonico",["Face acústica e obstáculos no percurso"]],["Posição / Deslocamento / Distância","proximidade|fim de curso",["Distância ao alvo, fixação e repetibilidade de atuação (quando testada)"]],["Força / Torque / Deformação","torque|torquimetro",["Acoplamento e sentido de medição (quando conferidos)"]],["Força / Torque / Deformação","extensometro",["Condição da colagem/proteção e cabeamento acessível"]],["Viscosidade / Reologia","rotacional|reometro",["Condição do rotor/geometria de medição e velocidade (quando conferida)"]],["Viscosidade / Reologia","capilar",["Condição do capilar e obstruções aparentes"]],["Turbidez / Sólidos suspensos","nefelometro|optico|turbidimetro",["Janela óptica, bolhas e depósitos aparentes"]],["Granulometria / Partículas","laser|imagem",["Janela óptica, foco ou alinhamento (quando verificáveis)"]],["Granulometria / Partículas","peneiramento",["Integridade das peneiras e acúmulo de material"]],["Concentração / Composição / Teor","refratometro|brix",["Prisma e depósitos aparentes","Compensação térmica (quando conferida)"]],["Concentração / Composição / Teor","xrf|xrd",["Proteções e sinalização do analisador — sem intervenção em partes radiológicas","Diagnóstico autorizado e condição externa da janela/amostragem"]],["Concentração / Composição / Teor","nir|raman|espectro|cor",["Condição externa da janela óptica e referência do método (quando conferida)"]],["Análise de gases / Emissões","detector",["Entradas de difusão e integridade das proteções","Teste funcional com gás apropriado (somente se executado conforme procedimento)"]],["Análise de gases / Emissões","cromatografo",["Condição externa das linhas e suprimento de gás (quando aplicável)","Diagnóstico e estabilidade do método (quando conferidos)"]],["Análise de gases / Emissões","infravermelho|opacimetro|particulas",["Condição externa da óptica e purga (quando aplicáveis)"]],["Análise de gases / Emissões","zirconia|paramagnetico|eletroquimica",["Diagnóstico específico da célula de medição (quando disponibilizado)"]],["Análise de líquidos / Qualidade da água","orp|redox|ions|fluoreto|nitrato|amonio|sodio",["Condição do eletrodo e referência (quando aplicáveis)"]],["Análise de líquidos / Qualidade da água","oxigenio",["Condição da membrana ou capa óptica conforme modelo","Compensação de temperatura (quando conferida)"]],["Análise de líquidos / Qualidade da água","toc|dqo|dbo|fosfato|silica|dureza|alcalinidade|cloro|ozonio",["Condição dos reagentes e linha de amostragem conforme modelo (quando acessíveis)"]],["Grandezas elétricas / Energia","transformador de corrente|transformador de potencial",["Identificação da relação, polaridade e classe (quando conferidas)","Condição externa do circuito secundário — sem abertura de TC energizado"]],["Grandezas elétricas / Energia","energia|potencia|multimedidor",["Configuração de fases e relações TC/TP (quando conferidas)"]],["Grandezas elétricas / Energia","isolamento|aterramento|resistencia",["Integridade das pontas e cabos de teste","Validade da verificação metrológica (quando conferida)"]],["Corrosão / Erosão","resistencia eletrica|polarizacao",["Conexões da sonda e diagnóstico de tendência (quando consultados)"]],["Espessura / Dimensão / Volume","ultrassonico",["Transdutor, acoplamento e referência de velocidade acústica (quando conferidos)"]],["Espessura / Dimensão / Volume","laser|scanner",["Janela óptica, alinhamento e referência do alvo"]],["Segurança / Detecção","metais",["Bobina/sensor, abertura e acúmulo de material","Teste funcional com corpo de prova aprovado (somente se realizado)"]],["Segurança / Detecção","rasgo|desalinhamento|cabo",["Suportes, cabo/alavanca e condição mecânica externa","Atuação e rearme (somente se testados com autorização)"]],["Segurança / Detecção","chama|fumaca|incendio",["Janela ou entrada do detector e obstruções aparentes"]],["Segurança / Detecção","fotoeletrica|scanner|presenca",["Alinhamento, área de detecção e obstáculos aparentes"]],["Automação / Controle","valvula|posicionador|atuador|conversor i/p",["Integridade do conjunto, haste/acoplamento e indicação de posição (quando aplicáveis)","Suprimento de energia/ar e vazamentos aparentes conforme tecnologia","Resposta de comando e realimentação (somente se testadas)"]],["Automação / Controle","pneumatic|posicionador|conversor i/p",["Filtro-regulador, mangueiras e conexões pneumáticas (quando aplicáveis)"]],["Automação / Controle","hidraulico",["Conexões hidráulicas e vazamentos aparentes"]],["Automação / Controle","solenoide|eletrico",["Condição externa da bobina ou motor e conectores"]],["Automação / Controle","switch|gateway|radio|fibra|rede",["Portas, conectores, LEDs e alimentação (quando verificados)","Diagnóstico do enlace e falhas de comunicação (quando consultados)"]],["Automação / Controle","clp|remota|modulo",["Identificação dos módulos e canais","LEDs de estado e diagnóstico de entradas/saídas (quando conferidos)"]],["Automação / Controle","ihm",["Tela, interface e comunicação (quando verificadas)"]],["Automação / Controle","pid|controlador",["Indicação de PV, SP e saída (quando aplicáveis e conferidas)","Modo de controle e alarmes (quando conferidos)"]],["Automação / Controle","fonte|barreira|isolador|conversor de sinal",["Identificação de entrada e saída e conexão conforme projeto","Indicação ou sinal de saída (somente se verificado)"]],["Automação / Controle","servoacionamento|soft starter|inversor",["Ventilação, dissipação térmica e condição externa","Alarmes, estado e parâmetros monitorados (quando conferidos)"]]];
 for(const [family,,profiles] of routineGroups){
  if(family==='Peso / Massa'||family==='Geral / Outros')continue;
  const base=technologyDefaults[family];
  if(!base)continue;
  for(const profile of profiles){
   // Preserva os modelos especializados de automação existentes.
   if(['Painel / CLP','Rede industrial','Inversor / acionamento','Válvula / posicionador'].includes(profile))continue;
   const name=normalizeProfileName(profile);
   const mechanical=/^(manometro|vacuometro|rotametro|placa de orificio|tubo venturi|tubo pitot|bocal de vazao|calha parshall|vertedor de vazao|termometro bimetalico|termometro de expansao|poco termometrico|indicador de nivel visual|selo diafragma)$/.test(name);
   const items=['TAG e identificação','Fixação e integridade externa'];
   if(!mechanical)items.push('Cabos, conectores e vedação (quando aplicáveis)');
   items.push(...base);
   for(const [families,pattern,checks] of technologyRules){
    if(families.split('|').includes(family)&&new RegExp(pattern).test(name))items.push(...checks);
   }
   routineProfiles[profile]=[...new Set(items)];
  }
 }

 function inferRoutineProfile(name){
  const s=String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const exact=routineGroups.flatMap(row=>row[2]).find(p=>normalizeProfileName(p)===s.trim());if(exact)return exact;
  if(/balanca|pesagem/.test(s)&&/\bcf\b|concentrado\s+final/.test(s))return 'Balança CF estática';
  if(/balanca|pesagem|ramsey|microcont|magcom/.test(s))return /estatica|plataforma|rodoviaria/.test(s)?'Balança estática':/dinamica/.test(s)?'Balança dinâmica':'Balança integradora';
  if(/\bph\b|eletrodo|phmetro/.test(s))return 'Analisador de pH';
  if(/painel|clp|plc|remota|quadro/.test(s))return 'Painel / CLP';
  if(/valvula|posicionador|atuador/.test(s))return 'Válvula / posicionador';
  if(/vazao|flowmeter|magnetico/.test(s))return 'Medidor de vazão';
  if(/inversor|acionamento|cfw|soft.start/.test(s))return 'Inversor / acionamento';
  if(/profibus|switch|ethernet|rede|modbus/.test(s))return 'Rede industrial';
  if(/densimetro|densidade/.test(s))return 'Densímetro (geral)';
  if(/pressao|manometro|pressostato|vacuo/.test(s))return 'Instrumento de pressão (geral)';
  if(/temperatura|termopar|pt100|termometro/.test(s))return 'Instrumento de temperatura (geral)';
  if(/nivel|radar/.test(s))return 'Instrumento de nível (geral)';
  if(/condutiv/.test(s))return 'Condutivímetro';
  if(/umidade|higrometro/.test(s))return 'Medidor de umidade (geral)';
  if(/vibracao|acelerometro/.test(s))return 'Medidor de vibração (geral)';
  if(/velocidade|rotacao|tacometro/.test(s))return 'Sensor de velocidade (geral)';
  if(/posicao|deslocamento|proximidade/.test(s))return 'Sensor de posição (geral)';
  if(/turbidez|turbidimetro/.test(s))return 'Turbidímetro';
  if(/chave|detector|fim.de.curso/.test(s))return 'Chave / detector';
  if(/instrumento|sensor|transmissor|nivel|pressao|temperatura|densimetro|termopar/.test(s))return 'Instrumento / transmissor';
  return 'Geral';
 }
 inspectionLists.Rotina=routineProfiles.Geral;
 const typeField=$('inspectionType');
 const routineOption=document.createElement('option');routineOption.value='Rotina';routineOption.textContent='Rotina';typeField.append(routineOption);
 const routinePanel=document.createElement('section');routinePanel.id='routinePanel';routinePanel.hidden=true;
 routinePanel.innerHTML='<h3>Vistoria de rotina</h3><p class="muted">Selecione o equipamento e marque somente o que foi verificado.</p><div id="routineTagBox"><label for="routineTagSearch">Selecione a TAG do equipamento</label><p>Basta selecionar a TAG para iniciar a vistoria.</p><div class="routine-tag-input"><input id="routineTagSearch" type="search" autocomplete="off" placeholder="Selecionar TAG" aria-controls="routineTagOptions" aria-expanded="false"><button type="button" id="routineTagToggle" aria-label="Mostrar TAGs cadastradas" aria-controls="routineTagOptions" aria-expanded="false">▾</button></div><div id="routineTagOptions" role="group" aria-label="TAGs cadastradas" hidden></div><select id="routineEquipment" hidden aria-hidden="true" tabindex="-1"><option value="">Selecionar equipamento</option></select></div><p id="routineEquipmentInfo" class="muted"></p><button type="button" class="secondary" id="routineOtherEquipment">Cadastrar nova TAG / editar identificação</button><div id="routineInlineIdentification" hidden></div><p id="routineNewTagHint" class="muted">Uma nova TAG será cadastrada ao salvar a vistoria com TAG e área.</p><label>Grandeza / família<select id="routineGroup"></select></label><label>Tipo de instrumento / equipamento<select id="routineProfile"></select></label><label>Disponibilidade do equipamento<select id="routineAccess"><option value="available">Disponível para inspeção</option><option value="blocked">Indisponível / inspeção não realizada</option></select></label><div id="routineChecklist"></div><div id="routineScaleFields" hidden><h3>Dados da calibração / aferição</h3><label>Nome da balança (opcional)<input id="scaleName" maxlength="60" placeholder="Ex.: RET04, BL01"></label><label>Integrador / indicador<input id="scaleModel" maxlength="80" placeholder="Ex.: Magcon M3000, Alfa 3103C"></label><label>Atividade<select id="scaleActivity"><option value="verification">Verificação / aferição</option><option value="calibration">Calibração / ajuste</option></select></label><div id="scaleConstants"><label>Constante de zero antes<input id="scaleZeroBefore" inputmode="decimal" placeholder="Ex.: 20144"></label><label>Constante de zero após<input id="scaleZeroAfter" inputmode="decimal" placeholder="Ex.: 20099"></label><label>Constante de escala antes<input id="scaleSpanBefore" inputmode="decimal" placeholder="Ex.: 3850"></label><label>Constante de escala após<input id="scaleSpanAfter" inputmode="decimal" placeholder="Ex.: 3854"></label><p class="muted">Digite constantes sem separador de milhar. Não preencha valores que não foram verificados.</p></div><div id="scaleStaticZero" hidden><label>Indicação sem carga antes do zero (opcional)<input id="scaleInitialZero" inputmode="decimal" placeholder="Ex.: -0,3"></label><label>Indicação sem carga após o zero / verificação<input id="scaleFinalZero" inputmode="decimal" placeholder="Ex.: 0,0"></label></div><label>Valor padrão (opcional)<input id="routineReference" inputmode="decimal" placeholder="Ex.: 17,976"></label><label>Valor indicado (mesma unidade)<input id="routineIndicated" inputmode="decimal" placeholder="Ex.: 17,984"></label><label>Unidade<select id="routineUnit"><option>kg</option><option>t</option><option>t/h</option><option>kg/h</option></select></label><label>Erro medido (%) — manual ou calculado<input id="routineScaleError" inputmode="decimal" placeholder="Ex.: -0,0259"></label><label>Limite de aceitação ± % (opcional)<input id="routineLimit" inputmode="decimal" placeholder="Conforme critério técnico"></label><p id="routineErrorResult" class="muted"></p><p class="muted">Informe o erro somente se medido. A conformidade deve ser marcada conforme o critério técnico aplicável.</p></div><h3 class="routine-result-title">Resultado da vistoria</h3><label>Prioridade<select id="routinePriority"><option>A definir</option><option>Baixa</option><option>Média</option><option>Alta</option><option>Crítica</option><option>Não se aplica</option></select></label><label>Situação<select id="routineStatus"><option value="">Selecione a situação</option><option value="Não executado">Não executado</option><option value="Pendente">Pendente</option><option value="Em acompanhamento">Em acompanhamento</option><option value="Sem pendência">Executado / sem pendência</option><option value="Corrigido">Corrigido (registro anterior)</option></select></label><label>Observação (opcional)<textarea id="routineObservation" rows="3" placeholder="Descreva anormalidades ou informações complementares."></textarea></label><p class="muted routine-result-hint">Não se aplica: não impede a conclusão. Não verificado ou não executado: requer acompanhamento.</p><p id="routineOutcome" role="status" class="muted"></p><button id="routineFollowup" type="button" class="secondary" hidden>Salvar rotina e abrir pendência corretiva</button>';
 modeBar.before(routinePanel);
 const typeBar=document.createElement('div');typeBar.className='wizard-mode-bar inspection-type-bar';typeBar.setAttribute('role','group');typeBar.setAttribute('aria-label','Tipo de vistoria');
 typeBar.innerHTML='<button type="button" class="secondary" id="routineMode" aria-label="Vistoria de rotina">Rotina</button><button type="button" class="secondary" id="correctiveMode" aria-label="Vistoria corretiva">Corretiva</button>';
 const typeSection=document.createElement('section');typeSection.id='inspectionTypeSection';typeSection.className='card inspection-type-section';
 const typeTitle=document.createElement('div');typeTitle.className='step';typeTitle.textContent='01 / TIPO DE VISTORIA';typeSection.append(typeTitle,typeBar);
 const identification=$('identification');if(identification){identification.before(typeSection);const caption=identification.querySelector('.step');if(caption)caption.textContent='02 / IDENTIFICAÇÃO DO RELATÓRIO';}else routinePanel.before(typeSection);
 const typeStyle=document.createElement('style');typeStyle.textContent='#inspectionTypeSection{padding:12px;margin:10px 0}#inspectionTypeSection .step{margin:0 0 8px}#inspectionTypeSection .inspection-type-bar{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;padding:4px;margin:0;background:#eee9f4;border-radius:12px}#inspectionTypeSection .inspection-type-bar button{min-width:0;min-height:44px;padding:7px 8px;margin:0;font-size:14px;border:0;border-radius:9px;box-shadow:none;background:transparent;color:#514461}#inspectionTypeSection .inspection-type-bar button[aria-pressed="true"]{background:#351463;color:white}';document.head.append(typeStyle);
 const routineSelect=$('routineEquipment'),routineObservation=$('routineObservation'),routineInfo=$('routineEquipmentInfo');
 const profileSelect=$('routineProfile'),scaleError=$('routineScaleError'),groupSelect=$('routineGroup');
 function refreshRoutineFamilies(keep=''){const rows=sectorGroups();const extra=routineGroups.find(row=>row[0]===keep);const visible=extra&&!rows.includes(extra)?[...rows,extra]:rows;const signature=JSON.stringify(visible.map(row=>row[0]));if(groupSelect.dataset.signature!==signature){groupSelect.dataset.signature=signature;groupSelect.replaceChildren(...visible.map(row=>new Option(row[0],row[0])));}groupSelect.value=keep;}
 function setRoutineProfile(profile){
  const row=sectorGroups().find(r=>r[2].includes(profile))||routineGroups.find(r=>r[2].includes(profile))||routineGroups[0];
  refreshRoutineFamilies(row[0]);
  profileSelect.replaceChildren(...row[2].map(p=>new Option(p,p)));
  profileSelect.value=row[2].includes(profile)?profile:row[2][0];
 }
 setRoutineProfile('Geral');
 groupSelect.onchange=()=>{
  const row=routineGroups.find(r=>r[0]===groupSelect.value)||routineGroups[0];
  setRoutineProfile(row[2][0]);profileSelect.onchange?.();
 };
 const routineTagSearch=$('routineTagSearch'),inlineIdentification=$('routineInlineIdentification');
 const identityLabels=['tag','area','equipment'].map(id=>$(id).closest('label'));
 const identityAnchors=identityLabels.map(label=>{const anchor=document.createComment('Identificação original');label.before(anchor);return anchor;});
 function syncRoutineIdentification(){
  if(routine){for(const label of identityLabels)if(label.parentElement!==inlineIdentification)inlineIdentification.append(label);inlineIdentification.hidden=!routineManual;}
  else {identityLabels.forEach((label,i)=>{if(label.parentElement===inlineIdentification)identityAnchors[i].after(label);});inlineIdentification.hidden=true;}
 }
 const tagBox=$('routineTagBox'),tagOptions=$('routineTagOptions'),tagToggle=$('routineTagToggle');
 let tagMenuOpen=false,tagMenuQuery='';
 function setTagMenu(open){
  tagMenuOpen=open;tagMenuQuery='';
  tagOptions.hidden=!open;routineTagSearch.setAttribute('aria-expanded',String(open));tagToggle.setAttribute('aria-expanded',String(open));
  tagToggle.setAttribute('aria-label',open?'Fechar lista de TAGs':'Mostrar TAGs cadastradas');
  refreshEquipmentChoice();
  if(open){routineTagSearch.select();void loadRoutineCatalog();}
 }
 function chooseRoutineTag(tag){
  routineSelect.value=tag;
  routineSelect.onchange();
  setTagMenu(false);routineTagSearch.blur();
 }
 routineTagSearch.addEventListener('focus',()=>{if(!tagMenuOpen)setTagMenu(true);});
 routineTagSearch.addEventListener('click',()=>{if(!tagMenuOpen)setTagMenu(true);});
 routineTagSearch.addEventListener('input',()=>{
  if(!tagMenuOpen){tagMenuOpen=true;tagOptions.hidden=false;routineTagSearch.setAttribute('aria-expanded','true');tagToggle.setAttribute('aria-expanded','true');tagToggle.setAttribute('aria-label','Fechar lista de TAGs');}
  tagMenuQuery=routineTagSearch.value;refreshEquipmentChoice();
 });
 tagToggle.addEventListener('click',()=>{if(tagMenuOpen)setTagMenu(false);else{setTagMenu(true);routineTagSearch.focus();}});
 tagBox.addEventListener('focusout',event=>{if(tagMenuOpen&&event.relatedTarget&&!tagBox.contains(event.relatedTarget))setTagMenu(false);});
 document.addEventListener('pointerdown',event=>{if(tagMenuOpen&&!tagBox.contains(event.target))setTagMenu(false);});
 tagBox.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&tagMenuOpen){event.preventDefault();routineTagSearch.focus();setTagMenu(false);return;}
  if(event.target===routineTagSearch&&event.key==='Enter'){
   event.preventDefault();if(!tagMenuOpen){setTagMenu(true);return;}
   const options=[...tagOptions.querySelectorAll('button')],exact=options.find(b=>normalizeTag(b.dataset.tag)===normalizeTag(routineTagSearch.value));
   if(exact||options.length===1)(exact||options[0]).click();return;
  }
  if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;
  if(event.target===routineTagSearch&&!tagMenuOpen)setTagMenu(true);
  if(!tagMenuOpen)return;
  const options=[...tagOptions.querySelectorAll('button')];if(!options.length)return;
  const i=options.indexOf(event.target);
  event.preventDefault();
  if(i<0)options[event.key==='ArrowDown'?0:options.length-1].focus();
  else if(event.key==='ArrowUp'&&i===0)routineTagSearch.focus();
  else options[Math.max(0,Math.min(options.length-1,i+(event.key==='ArrowDown'?1:-1)))].focus();
 });
 const access=$('routineAccess'),priorityChoice=$('routinePriority'),statusChoice=$('routineStatus'),reference=$('routineReference'),indicated=$('routineIndicated'),unit=$('routineUnit'),limit=$('routineLimit');
 let routine=false,routineManual=false,routineCatalog=[],catalogRequest=0,legacyRoutineLabels=null,followupRequested=false,weeklyCatalogTag='',catalogState='idle';
 const isStaticProfile=profile=>['Balança estática','Balança CF estática'].includes(profile);
 const scaleFields={name:'scaleName',model:'scaleModel',activity:'scaleActivity',zeroBefore:'scaleZeroBefore',zeroAfter:'scaleZeroAfter',spanBefore:'scaleSpanBefore',spanAfter:'scaleSpanAfter',initialZero:'scaleInitialZero',finalZero:'scaleFinalZero'};
 let scalePrefillTag='';
 const scalePrefill=document.createElement('div');scalePrefill.className='muted';scalePrefill.setAttribute('role','status');
 const scaleHistoryButton=document.createElement('button');scaleHistoryButton.type='button';scaleHistoryButton.className='secondary';scaleHistoryButton.textContent='Reaproveitar dados anteriores da TAG';
 const sameConstants=document.createElement('button');sameConstants.type='button';sameConstants.className='secondary';sameConstants.textContent='Sem ajuste: repetir constantes verificadas';
 $('scaleName').closest('label').before(scalePrefill,scaleHistoryButton);$('scaleConstants').append(sameConstants);
 function previousScale(integrator=$('scaleName').value==='BL02'?'BL02':'BL01'){
  const tag=normalizeTag($('tag').value),profile=profileSelect.value;
  if(!tag||!profile.startsWith('Balança')||!$('reportArea').value.trim())return [];
  const rows=[];
  for(const row of historyItems||[]){
   const doc=row.document;if(!doc)continue;
   for(const [index,p] of (doc.records||[]).entries()){
    if(row.id===activeReportId&&index===editing)continue;
    if(normalizeTag(p.tag)!==tag||!window.VistoriaDescritivo?.matchesHistoryArea(doc,p,{reportArea:$('reportArea').value,area:$('area').value,canonical:areaCanonical}))continue;
    let list;try{list=typeof p.checklistData==='string'?JSON.parse(p.checklistData):p.checklistData}catch{continue}
    const m=Array.isArray(list)?list.find(x=>x?.profile===profile&&x?.access!=='blocked'&&x?.calibration):null;
    if(!m||m.statusChoice==='Não executado')continue;
    if(profile==='Balança CF estática'&&String(m.calibration.name||'').trim().toUpperCase()!==integrator)continue;
    rows.push({m,date:String(doc.meta?.date||''),updated:String(row.updated||'')});
   }
  }
  return rows.sort((a,b)=>b.date.localeCompare(a.date)||b.updated.localeCompare(a.updated));
 }
 const scaleHistoryAid=document.createElement('details');scaleHistoryAid.className='point-quality-review';scaleHistoryAid.hidden=true;
 scaleHistoryAid.innerHTML='<summary>Histórico de medições da TAG</summary><p class="muted">Somente medições anteriores com padrão e indicação registrados na mesma área, perfil e integrador. Não substituem a medição atual.</p><div data-measurement-history></div>';
 scaleHistoryButton.after(scaleHistoryAid);
 let measureKey='',measureSource=null,measureRendered='';
 function paintScaleHistory(){
  const profile=profileSelect.value,tag=$('tag').value.trim(),org=$('reportArea').value.trim();
  const key=JSON.stringify([activeReportId,editing,profile,tag,org,$('area').value,$('scaleName').value,unit.value,$('cf2Unit')?.value||'']);
  scaleHistoryAid.hidden=!routine||!profile.startsWith('Balança')||!tag||!org||access.value==='blocked';
  if(measureKey!==key){measureKey=key;scaleHistoryAid.open=false;measureRendered='';}
  if(scaleHistoryAid.hidden||!scaleHistoryAid.open)return;
  const source=typeof historyItems==='undefined'?[]:historyItems;
  if(measureRendered===key&&measureSource===source)return;
  measureSource=source;measureRendered=key;
  const target=scaleHistoryAid.querySelector('[data-measurement-history]');target.replaceChildren();
  const api=window.VistoriaDescritivo;
  for(const name of profile==='Balança CF estática'?['BL01','BL02']:['']){
   if(name)target.append(make('strong',name));
   const items=api?.calibrationMeasurements?.(previousScale(name||undefined),name==='BL02'?$('cf2Unit')?.value||'':unit.value)||[];
   if(!items.length){target.append(make('p','Sem medições compatíveis registradas nesta unidade de medida.','muted'));continue;}
   for(const m of items){
    const box=make('div','','field-aid-entry'),fmt=n=>n.toLocaleString('pt-BR',{maximumFractionDigits:6});
    box.append(make('strong',m.date||'Data não informada'),make('p','Padrão '+fmt(m.reference)+' '+m.unit+' · Indicado '+fmt(m.indicated)+' '+m.unit),make('p','Erro '+fmt(m.error)+'% · '+(m.limit===null?'Limite não registrado':'Limite ±'+fmt(m.limit)+'% · '+(Math.abs(m.error)<=m.limit?'Dentro do limite registrado':'Fora do limite registrado'))));
    target.append(box);
   }
  }
 }
 scaleHistoryAid.addEventListener('toggle',()=>{if(scaleHistoryAid.open)paintScaleHistory();});
 function fillScaleFromTag(){
  if(!profileSelect.value.startsWith('Balança')||access.value==='blocked'||editing!==null)return;
  const tag=$('tag').value.trim();if(!tag)return;
  scalePrefillTag=normalizeTag(tag);
  const past=previousScale(),latest=past[0];
  const put=(el,value)=>{if(!el.value.trim()&&value!==undefined&&value!==null&&String(value).trim())el.value=String(value)};
  put($('scaleName'),profileSelect.value==='Balança CF estática'?'BL01':past.find(r=>r.m.calibration.name)?.m.calibration.name||tag);
  put($('scaleModel'),past.find(r=>r.m.calibration.model)?.m.calibration.model);
  const standard=past.find(r=>Number.isFinite(decimal(r.m.reference))&&decimal(r.m.reference)>0&&[...unit.options].some(o=>o.value===r.m.unit));
  if(standard&&!reference.value&&!indicated.value&&!scaleError.value&&!limit.value){unit.value=standard.m.unit;put(reference,standard.m.reference);}
  if(profileSelect.value==='Balança CF estática'){
   put(limit,past.find(r=>r.m.unit===unit.value&&Number.isFinite(decimal(r.m.limit))&&decimal(r.m.limit)>=0)?.m.limit);
   if(!cfSecond.hidden)cfPrefillSecond();
  }
  scalePrefill.textContent=latest?'Último registro compatível: '+(latest.date||'data não registrada')+'. Zero final: '+(latest.m.calibration.zeroAfter||'não informado')+' · Escala final: '+(latest.m.calibration.spanAfter||'não informada')+'. Dados históricos são apenas referência; confirme em campo.':'Identificação preenchida pela TAG. Não há histórico estruturado compatível para os demais campos.';
 }
 scaleHistoryButton.onclick=()=>{
  if(editing!==null)return notify('O ponto salvo não será preenchido automaticamente.');
  fillScaleFromTag();
  const last=previousScale()[0],d=last?.m.calibration;
  if(!d){updateRoutineFields();save();return notify('Sem histórico de calibração compatível para esta TAG.');}
  const valid=v=>String(v??'').trim()!==''&&Number.isFinite(decimal(v));
  const options=[];
  if(!isStaticProfile(profileSelect.value)){
   if(valid(d.zeroAfter)&&!$('scaleZeroBefore').value.trim())options.push(['scaleZeroBefore',d.zeroAfter,'Zero anterior final']);
   if(valid(d.spanAfter)&&!$('scaleSpanBefore').value.trim())options.push(['scaleSpanBefore',d.spanAfter,'Escala anterior final']);
  }
  if(valid(last.m.limit)&&decimal(last.m.limit)>=0&&!limit.value.trim()&&last.m.unit===unit.value)options.push(['routineLimit',last.m.limit,'Limite anterior (%)']);
  if(options.length&&confirm('Confirme que os valores abaixo correspondem ao equipamento e ao procedimento atual antes de preencher:\n'+options.map(x=>x[2]+': '+x[1]).join('\n'))){
   for(const [id,v] of options)$(id).value=String(v);
  }
  updateRoutineFields();save();
 };
 sameConstants.onclick=()=>{
  const pairs=[['scaleZeroBefore','scaleZeroAfter'],['scaleSpanBefore','scaleSpanAfter']].filter(([before,after])=>$(before).value.trim()&&Number.isFinite(decimal($(before).value))&&!$(after).value.trim());
  if(!pairs.length)return notify('Informe as constantes verificadas antes do ajuste ou revise os campos já preenchidos.');
  if(!confirm('Confirma que as constantes foram verificadas e permaneceram sem alteração?'))return;
  for(const [before,after] of pairs)$(after).value=$(before).value;
  updateRoutineFields();save();
 };
 function readScaleDetails(){return Object.fromEntries(Object.entries(scaleFields).map(([k,id])=>[k,$(id).value.trim()]));}
 function fillScaleDetails(d={}){for(const [k,id] of Object.entries(scaleFields))$(id).value=k==='activity'?(d[k]==='calibration'?'calibration':'verification'):(d[k]??'');}
 const decimal=s=>/^[+-]?\d+(?:[,.]\d+)?$/.test(String(s).trim())?Number(String(s).replace(',','.')):NaN;
 function scaleAssessment(ref,ind,manual,tol){
  const a=decimal(ref),b=decimal(ind),m=decimal(manual),t=decimal(tol);
  const hasPair=String(ref).trim()!==''&&String(ind).trim()!=='';
  const manualOnly=!String(ind).trim()&&Number.isFinite(m)&&(!String(ref).trim()||Number.isFinite(a)&&a>0);
  const error=hasPair&&Number.isFinite(a)&&a>0&&Number.isFinite(b)?(b-a)/a*100:manualOnly?m:NaN;
  return {error,valid:(manualOnly||!String(ref).trim()&&!String(ind).trim()||hasPair&&Number.isFinite(a)&&a>0&&Number.isFinite(b))&&(!String(manual).trim()||Number.isFinite(m))&&(!String(tol).trim()||Number.isFinite(t)&&t>=0),outside:Number.isFinite(error)&&Number.isFinite(t)&&t>=0&&Math.abs(error)>t,unassessed:Number.isFinite(error)&&!Number.isFinite(t)};
 }
 function scaleState(){return scaleAssessment(reference.value,indicated.value,scaleError.value,limit.value)}
 function resetRoutineExtras(){scalePrefillTag='';scalePrefill.textContent='';fillScaleDetails();access.value='available';priorityChoice.value='A definir';statusChoice.value='';reference.value='';indicated.value='';unit.value='kg';limit.value='';scaleError.value='';$('routineOutcome').textContent='';$('routineErrorResult').textContent='';$('routineFollowup').hidden=true;}

 const normalizeTag=s=>String(s||'').trim().toLocaleUpperCase('pt-BR').replace(/\s+/g,' ');
 const observationPrefix='Observação: ';
 function routineValues(){
  const old=checklistValues(),profile=profileSelect.value||'Geral',scale=profile.startsWith('Balança');
  const meta={access:access.value,priorityChoice:priorityChoice.value,statusChoice:statusChoice.value,observation:routineObservation.value,...(scale?{errorPercent:scaleError.value,reference:reference.value,indicated:indicated.value,unit:unit.value,limit:limit.value,calibration:readScaleDetails()}:{})};
  return (legacyRoutineLabels||routineProfiles[profile]||routineProfiles.Geral).map(label=>({type:'Rotina',profile,label,value:access.value==='blocked'?'Não verificado':old.find(v=>v.label===label)?.value||'Não verificado',...meta}));
 }
 function routineResult(values,observation,accessState='available',chosenPriority='A definir',chosenStatus='auto',assessment={},preferTechnician=false){
  const blocked=accessState==='blocked',abnormal=values.some(x=>x.value==='Não conforme')||!!assessment.outside;
  const allNotApplicable=!blocked&&values.length>0&&values.every(x=>x.value==='Não se aplica');
  const incomplete=blocked||!values.length||values.some(x=>!['Conforme','Não conforme','Não se aplica'].includes(x.value))||!!assessment.unassessed||assessment.valid===false;
  const notExecuted=chosenStatus==='Não executado';
  const open=!chosenStatus||notExecuted||abnormal||incomplete;
  let status=!chosenStatus||notExecuted?'Pendente':chosenStatus==='auto'?(open?'Pendente':'Sem pendência'):chosenStatus;
  const manualOverride=preferTechnician&&open&&['Sem pendência','Corrigido'].includes(status);
  if(open&&['Sem pendência','Corrigido'].includes(status)&&!manualOverride)status='Pendente';
  const result={condition:blocked?'Requer avaliação':abnormal?'Necessita correção':(incomplete||notExecuted)?'Requer avaliação':allNotApplicable?'Não se aplica':'Em boas condições',status,priority:chosenPriority,problem:(blocked?'Rotina: equipamento indisponível / inspeção não realizada.':notExecuted?'Rotina: não executada.':abnormal?'Rotina: anormalidade identificada.':incomplete?'Rotina: verificação incompleta.':allNotApplicable?'Rotina: todos os itens marcados como não aplicáveis.':'Rotina: itens aplicáveis verificados e conformes.')};
  const failures=values.filter(x=>x.value==='Não conforme').map(x=>x.label);
  if(failures.length)result.problem+='\nNão conformidades: '+failures.join('; ')+'.';
  if(observation.trim())result.problem+='\n'+observationPrefix+observation.trim();
  if(manualOverride){
   const warnings=[];
   if(blocked)warnings.push('equipamento indisponível');
   if(values.some(x=>!['Conforme','Não conforme','Não se aplica'].includes(x.value))||!values.length)warnings.push('checklist incompleto');
   if(failures.length)warnings.push('não conformidades registradas');
   if(assessment.outside)warnings.push('erro fora do limite');
   if(assessment.unassessed||assessment.valid===false)warnings.push('medição ou critério incompleto');
   result.problem+='\nSituação definida pelo técnico na edição: '+status+'. Alertas técnicos preservados: '+warnings.join('; ')+'.';
  }
  return {...result,open,abnormal,notExecuted,manualOverride};
 }
 function routineOutcomeText(result,values,assessment,chosenStatus,accessState,emptyMessage){
  if(!chosenStatus)return emptyMessage;
  const status=result.notExecuted?'Não executado':result.status==='Sem pendência'?'Executado / sem pendência':result.status;
  const reasons=[];
  if(accessState==='blocked')reasons.push('equipamento indisponível');
  const failed=values.filter(x=>x.value==='Não conforme').length;
  const incomplete=values.filter(x=>!['Conforme','Não conforme','Não se aplica'].includes(x.value)).length;
  if(failed)reasons.push(failed+' item(ns) não conforme(s)');
  if(incomplete||!values.length)reasons.push(incomplete?incomplete+' item(ns) não verificado(s)':'checklist não verificado');
  if(assessment.outside)reasons.push('erro fora do limite');
  if(assessment.unassessed||assessment.valid===false)reasons.push('medição ou critério incompleto');
  if(result.notExecuted)reasons.push('rotina não executada');
  const mismatch=['Sem pendência','Corrigido'].includes(chosenStatus)&&result.status==='Pendente';
  return (result.manualOverride?'Ao salvar, será '+status+' (situação definida pelo técnico; alertas preservados).':mismatch?'Ao salvar, será Pendente (não é possível concluir com verificações em aberto).':'Situação registrada: '+status)+(reasons.length?' · Motivo: '+reasons.join('; ')+'.':result.open?' · Requer tratamento ou complementação.':'');
 }
 function updateRoutineFields(){
  if(!routine)return;
  const isScale=profileSelect.value.startsWith('Balança'),assessment=isScale&&access.value!=='blocked'?scaleState():{};
  const values=routineValues(),result=routineResult(values,routineObservation.value,access.value,priorityChoice.value,statusChoice.value,assessment,editing!==null);
  $('routineErrorResult').dataset.result='';
   if(isScale&&access.value!=='blocked'){
   const d=readScaleDetails(),isStatic=isStaticProfile(profileSelect.value);
   if(d.name)result.problem+='\nBalança: '+d.name;
   if(d.model)result.problem+='\nIndicador / integrador: '+d.model;
   if(d.activity==='calibration')result.problem+='\nAtividade informada: calibração / ajuste.';
   if(isStatic){
    if(d.initialZero!=='')result.problem+='\nZero indicado antes: '+d.initialZero+' '+unit.value;
    if(d.finalZero!=='')result.problem+='\nZero indicado após / verificado: '+d.finalZero+' '+unit.value;
   }else{
    for(const [label,a,b] of [['Constante de zero',d.zeroBefore,d.zeroAfter],['Constante de escala',d.spanBefore,d.spanAfter]])if(a!==''||b!=='')result.problem+='\n'+label+': '+(a||'Não registrado')+' → '+(b||'Não registrado')+(a!==''&&b!==''&&Number.isFinite(decimal(a))&&Number.isFinite(decimal(b))?' (variação '+String(Number((decimal(b)-decimal(a)).toPrecision(12))).replace('.',',')+')':'');
   }
   if(reference.value.trim())result.problem+='\nValor padrão: '+reference.value.trim()+' '+unit.value;
   if(indicated.value.trim())result.problem+='\nValor indicado: '+indicated.value.trim()+' '+unit.value;
   if(Number.isFinite(assessment.error))result.problem+='\nErro medido: '+assessment.error.toFixed(6).replace(/\.?0+$/,'').replace('.',',')+' %';
   if(limit.value.trim())result.problem+='\nLimite de aceitação: ± '+limit.value.trim()+' %';
   if(assessment.outside)result.problem+='\nErro fora do critério informado.';
   $('routineErrorResult').textContent=Number.isFinite(assessment.error)?'Erro: '+assessment.error.toFixed(6).replace(/\.?0+$/,'').replace('.',',')+' %'+(assessment.outside?' — fora do limite informado':assessment.unassessed?' — critério não informado':' — dentro do limite informado'):'Informe valores válidos ou o erro medido.';
  }
  if(isScale&&access.value!=='blocked')$('routineErrorResult').dataset.result=assessment.outside?'outside':assessment.unassessed?'unknown':Number.isFinite(assessment.error)&&assessment.valid?'inside':'unknown';
   $('checklistData').value=JSON.stringify(values);
  for(const key of ['condition','status','priority','problem'])$(key).value=result[key];
  if(!$('tag').value.trim()&&!routineObservation.value.trim()&&access.value==='available'&&!values.some(x=>x.value!=='Não verificado')&&!reference.value.trim()&&!indicated.value.trim()&&!scaleError.value.trim())$('problem').value='';
  $('routineOutcome').textContent=routineOutcomeText(result,values,assessment,statusChoice.value,access.value,'Selecione a situação da rotina.');
  $('routineFollowup').hidden=!result.abnormal||access.value==='blocked';
  if(typeof paintQualityReview==='function')paintQualityReview();
  const messages=window.VistoriaDescritivo?.reviewRecord?.({tag:$('tag').value,equipment:$('equipment').value,inspectionType:'Rotina',condition:result.condition,status:result.status,priority:result.priority},{editing:editing!==null,workOrder:$('workOrder').value,checks:values,statusChoice:statusChoice.value,observation:routineObservation.value})||[];
  const warnings=messages.filter(x=>x.field.startsWith('routine')).map(x=>x.message);
  if(warnings.length&&profileSelect.value==='Balança CF estática')$('routineOutcome').textContent+=' '+warnings.join(' ');
 }
 // Somente registros confirmados no catálogo aparecem no seletor azul.
 function routineRegistrationState(catalog,tag,state){
  const key=normalizeTag(tag);
  if(!key)return 'empty';
  if(catalog.some(row=>normalizeTag(row.tag)===key))return 'registered';
  return state==='ready'?'new':'unknown';
 }
 function routineSelectedTag(catalog,tag){
  const key=normalizeTag(tag);
  return key?(catalog.find(row=>normalizeTag(row.tag)===key)?.tag||''):'';
 }
 function routineSearchText(value){return normalizeTag(value).replace(/[\s\-_.\/]+/g,'');}
 function refreshEquipmentChoice(){
  const tag=normalizeTag($('tag').value);
  const query=routineSearchText(tagMenuQuery),available=routineCatalog.filter(scopedEquipment);
  const matches=available.filter(r=>normalizeTag(r.tag)===tag||routineSearchText([r.tag,r.area,r.equipment].join(' ')).includes(query));
   routineSelect.replaceChildren(new Option('Selecionar equipamento',''),...matches.map(r=>new Option(r.tag+' — '+r.area+(r.equipment?' · '+r.equipment:''),r.tag)));
  const registered=available.find(r=>normalizeTag(r.tag)===tag);
  const selectedTag=routineSelectedTag(available,tag);
  routineSelect.value=selectedTag;
  const registration=routineRegistrationState(available,tag,catalogState);
   const otherArea=tag&&routineCatalog.some(r=>normalizeTag(r.tag)===tag)&&!registered;
  $('routineOtherEquipment').textContent=registration==='registered'?'Editar identificação':registration==='new'?'Cadastrar esta TAG':registration==='unknown'?'Editar identificação / conferir cadastro':'Cadastrar nova TAG';
  const hint=$('routineNewTagHint');hint.hidden=registration==='registered';
  hint.textContent=otherArea?'TAG cadastrada em outra área. Confira a área selecionada.':registration==='new'?'TAG ainda não cadastrada. Confira os dados abaixo. O cadastro será criado ao salvar a vistoria.':registration==='unknown'?(catalogState==='error'?'Não foi possível conferir o cadastro. Abra a lista para tentar novamente.':'Conferindo se a TAG já está cadastrada…'):'Uma nova TAG será cadastrada ao salvar a vistoria com TAG e área.';
  if(!tagMenuOpen)routineTagSearch.value=selectedTag;
  if(tagMenuOpen){
   const list=available.filter(r=>routineSearchText([r.tag,r.area,r.equipment].join(' ')).includes(query));
   tagOptions.replaceChildren(...list.map(r=>{
    const button=document.createElement('button');button.type='button';button.className='routine-tag-option';button.dataset.tag=r.tag;
    button.setAttribute('aria-pressed',String(normalizeTag(r.tag)===tag));button.textContent=r.tag;
    const detail=document.createElement('small');detail.textContent=[r.area,r.equipment].filter(Boolean).join(' · ');button.append(detail);
    button.addEventListener('click',()=>chooseRoutineTag(r.tag));return button;
   }));
   if(!list.length){const empty=document.createElement('p');empty.textContent=!$('reportArea').value.trim()?'Selecione a área da vistoria primeiro.':catalogState==='loading'?'Carregando TAGs cadastradas…':catalogState==='error'?'Cadastro indisponível. Tente novamente.':'Nenhuma TAG encontrada. Confira a pesquisa ou informe uma nova TAG.';tagOptions.append(empty);}
  }else tagOptions.replaceChildren();
  routineInfo.hidden=!registered;
  routineInfo.textContent=registered?[registered.tag,$('area').value,$('equipment').value,'Cadastro localizado'].filter(Boolean).join(' · '):'';
 }
 async function loadRoutineCatalog(){
  if(!historyReady||!window.exportEquipmentCatalog){catalogState='idle';refreshEquipmentChoice();return;}
  const request=++catalogRequest;catalogState='loading';refreshEquipmentChoice();
  try{const result=await window.exportEquipmentCatalog();if(request!==catalogRequest)return;routineCatalog=(result||[]).sort((a,b)=>a.tag.localeCompare(b.tag,'pt-BR'));catalogState='ready';applyWeeklyRegisteredTag();if(routine&&profileSelect.value==='Balança CF estática'&&editing===null&&!cfPairSaving){const row=routineCatalog.find(r=>normalizeTag(r.tag)===normalizeTag($('tag').value));if(row){if(!$('area').value.trim())$('area').value=row.area||'';if(!$('equipment').value.trim())$('equipment').value=row.equipment||'';}fillScaleFromTag();updateRoutineFields();}refreshEquipmentChoice();}catch{if(request!==catalogRequest)return;catalogState='error';refreshEquipmentChoice();}
 }
 // Presentation only: the four original values, profile labels and persisted checklist remain unchanged.
 function routineVisualStats(values){
  const counts={'Conforme':0,'Não conforme':0,'Não se aplica':0,'Não verificado':0};
  for(const item of values){const value=Object.hasOwn(counts,item.value)?item.value:'Não verificado';counts[value]++;}
  const total=values.length,answered=total-counts['Não verificado'];
  return {counts,total,answered,percent:total?Math.round(100*answered/total):0,next:values.findIndex(item=>!['Conforme','Não conforme','Não se aplica'].includes(item.value))};
 }
 let routineViewFilter='all';
 const routineValueOptions=[['Conforme','✓'],['Não conforme','✕'],['Não se aplica','N/A'],['Não verificado','—']];
 const routineProgress=document.createElement('section');routineProgress.className='routine-visual-summary';routineProgress.hidden=true;
 routineProgress.innerHTML='<div class="routine-visual-heading"><strong>Checklist de rotina</strong><b data-routine-percent></b></div><p data-routine-count role="status" aria-live="polite"></p><progress max="100" value="0" aria-label="Itens avaliados"></progress><div class="routine-visual-filters" role="group" aria-label="Filtrar itens"></div><div class="routine-visual-next"><button type="button" class="secondary" data-routine-next>Próximo item a avaliar</button><button type="button" class="secondary" data-routine-all>Todos os itens</button></div>';
 $('routineChecklist').before(routineProgress);
 const routineFilterButtons=new Map();
 for(const [value,label] of [['Conforme','Conforme'],['Não conforme','Não conforme'],['Não se aplica','N/A'],['Não verificado','A avaliar']]){
  const button=document.createElement('button');button.type='button';button.className='secondary';button.dataset.routineFilter=value;button.append(document.createElement('strong'),document.createTextNode(label));button.onclick=()=>{routineViewFilter=routineViewFilter===value?'all':value;paintRoutineProgress();};routineProgress.querySelector('.routine-visual-filters').append(button);routineFilterButtons.set(value,button);
 }
 function paintRoutineProgress(){
  const compact=access.value!=='blocked';
  routineProgress.hidden=!compact;if(!compact)return;
  const stats=routineVisualStats(routineValues());
  routineProgress.querySelector('[data-routine-percent]').textContent=stats.percent+'%';
  routineProgress.querySelector('[data-routine-count]').textContent=stats.answered+' de '+stats.total+' itens avaliados';
  routineProgress.querySelector('progress').value=stats.percent;
  for(const [value,button] of routineFilterButtons){button.firstChild.textContent=stats.counts[value];button.setAttribute('aria-pressed',String(routineViewFilter===value));}
  const rows=[...$('routineChecklist').querySelectorAll('.routine-check')];
  for(const row of rows){const checked=row.querySelector('input:checked');row.hidden=routineViewFilter!=='all'&&checked?.value!==routineViewFilter;row.dataset.routineValue=checked?.value||'Não verificado';}
  const next=routineProgress.querySelector('[data-routine-next]');next.disabled=stats.next<0;next.textContent=stats.next<0?'Todos os itens avaliados':'Próximo item a avaliar';
  routineProgress.querySelector('[data-routine-all]').hidden=routineViewFilter==='all';
 }
 routineProgress.querySelector('[data-routine-all]').onclick=()=>{routineViewFilter='all';paintRoutineProgress();};
 routineProgress.querySelector('[data-routine-next]').onclick=()=>{const stats=routineVisualStats(routineValues());if(stats.next<0)return;routineViewFilter='all';paintRoutineProgress();const row=$('routineChecklist').querySelectorAll('.routine-check')[stats.next];row?.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});row?.querySelector('input')?.focus({preventScroll:true});};
 function applyWeeklyRegisteredTag(){
  if(!routine||!weeklyCatalogTag||normalizeTag($('tag').value)!==weeklyCatalogTag)return;
  const row=routineCatalog.find(r=>normalizeTag(r.tag)===weeklyCatalogTag);
  if(!row){if(catalogState!=='ready')return;routineManual=true;showRoutineUI();return;}
  weeklyCatalogTag='';
  if(!$('area').value.trim())$('area').value=row.area||$('reportArea').value.trim();
  if(!$('equipment').value.trim()&&row.equipment){
   $('equipment').value=row.equipment;
   if(!checklistValues().some(x=>x.value!=='Não verificado')&&profileSelect.value==='Geral'){
    setRoutineProfile(inferRoutineProfile(row.equipment));drawRoutine();
   }
  }
  routineManual=!$('area').value.trim();fillScaleFromTag();updateRoutineFields();showRoutineUI();save();
 }
 function drawRoutine(){
  const values=routineValues();$('routineScaleFields').hidden=!profileSelect.value.startsWith('Balança')||access.value==='blocked';$('routineChecklist').hidden=access.value==='blocked';$('scaleConstants').hidden=isStaticProfile(profileSelect.value);$('scaleStaticZero').hidden=!isStaticProfile(profileSelect.value);
  const compact=true;
  routineViewFilter='all';
  $('routineChecklist').classList.toggle('routine-compact-checklist',compact);
  form.dataset.routineCompact=String(compact);
  $('routineChecklist').replaceChildren(...values.map((item,i)=>{
   const group=document.createElement('fieldset');group.className='routine-check';
   const legend=document.createElement('legend');legend.textContent=item.label;group.append(legend);
   for(const v of ['Conforme','Não conforme','Não se aplica','Não verificado']){
    const label=document.createElement('label');const input=document.createElement('input');input.type='radio';input.name='routine-check-'+i;input.value=v;input.checked=item.value===v;
    input.onchange=()=>{if(!input.checked)return;const next=routineValues();next[i].value=v;$('checklistData').value=JSON.stringify(next);updateRoutineFields();save();if(compact)paintRoutineProgress();};
    if(compact){input.setAttribute('aria-label',item.label+': '+v);label.title=v;label.dataset.routineChoice=v;label.append(input,document.createTextNode(routineValueOptions.find(option=>option[0]===v)[1]));}
    else label.append(input,document.createTextNode(v));
    group.append(label);
   }return group;
  }));
  paintRoutineProgress();
 }

 // Editor duplo CF: a segunda balança possui controles próprios e é salva
 // pelo mesmo fluxo de submissão e identidade dos demais pontos.
 const cfProfile='Balança CF estática';
 const cfFirst=document.createElement('section');cfFirst.id='cfFirstPanel';cfFirst.hidden=true;
 cfFirst.innerHTML='<h3>1 · Integrador BL01</h3><p class="muted">TAG geral: <strong id="cfFirstTag">Selecione acima</strong></p><p id="cfPairHint" class="muted"></p>';
 $('routineAccess').closest('label').before(cfFirst);
 const cfSecond=document.createElement('section');cfSecond.id='cfSecondPanel';cfSecond.hidden=true;
 const cfOptions=['Conforme','Não conforme','Não se aplica','Não verificado'];
 const cfSymbols=['✓','✕','N/A','—'];
 const cfRoles=['Conjunto de pesagem','Zero indicado','Peso indicado'];
 const cfCaptionRole=caption=>String(caption||'').match(/^\[Calibração: ([^\]]+)\]/)?.[1]||'';
 function cfCaptionNote(caption){
  const body=String(caption||'').replace(/^\[Calibração: [^\]]+\]\s*/,'');
  return body.replace(/^TAG [^\r\n]*? — (?:Conjunto de pesagem|Zero indicado|Peso indicado)(?: \| |$)/,'').trim();
 }
 function cfCaption(role,tag,note=''){
  const clean=String(note||'').trim();
  return '[Calibração: '+role+'] TAG '+(String(tag||'').trim()||'a informar')+' — '+role+(clean?' | '+clean:'');
 }
 window.VistoriaCFPhotoCaption={role:cfCaptionRole,note:cfCaptionNote,make:cfCaption};
 cfSecond.innerHTML='<h3>2 · Integrador BL02</h3><p class="muted">Mesmo TAG e mesma OS do BL01. Checklist, medições e fotos independentes.</p><h4>Identificação</h4><p>Identificação do integrador: <strong>BL02</strong></p><p id="cf2Prefill" class="muted" role="status"></p><label>Indicador / integrador<input id="cf2Model"></label><label>Atividade<select id="cf2Activity"><option value="verification">Verificação / aferição</option><option value="calibration">Calibração / ajuste</option></select></label><h4>Checklist</h4><p class="muted">✓ Conforme · ✕ Não conforme · N/A Não se aplica · — A avaliar</p><p id="cf2ProgressText" role="status" class="muted">0 de 8 itens avaliados</p><progress id="cf2Progress" max="100" value="0" aria-label="Progresso do checklist da balança 2"></progress><div id="cf2Checklist" class="routine-compact-checklist"></div><h4>Aferição</h4><label>Zero antes<input id="cf2InitialZero" inputmode="decimal"></label><label>Zero após<input id="cf2FinalZero" inputmode="decimal"></label><label>Peso padrão<input id="cf2Reference" inputmode="decimal"></label><label>Peso indicado<input id="cf2Indicated" inputmode="decimal"></label><label>Unidade<select id="cf2Unit"><option>kg</option><option>t</option><option>t/h</option><option>kg/h</option></select></label><label>Erro medido (%) — opcional<input id="cf2Error" inputmode="decimal"></label><label>Limite de aceitação ± %<input id="cf2Limit" inputmode="decimal"></label><p id="cf2Result" class="muted"></p><h3 class="routine-result-title">Resultado · BL02</h3><label>Prioridade<select id="cf2Priority"><option>A definir</option><option>Baixa</option><option>Média</option><option>Alta</option><option>Crítica</option><option>Não se aplica</option></select></label><label>Situação<select id="cf2Status"><option value="">Selecione a situação</option><option value="Não executado">Não executado</option><option value="Pendente">Pendente</option><option value="Em acompanhamento">Em acompanhamento</option><option value="Sem pendência">Executado / sem pendência</option><option value="Corrigido">Corrigido (registro anterior)</option></select></label><label>Observação (opcional)<textarea id="cf2Observation" rows="3" placeholder="Descreva anormalidades ou informações complementares."></textarea></label><p class="muted routine-result-hint">Não se aplica: não impede a conclusão. Não verificado ou não executado: requer acompanhamento.</p><p id="cf2Outcome" role="status" class="muted"></p><div id="cf2Evidence"><h4>Fotos · BL02</h4><p class="muted">Escolha o tipo de evidência. A legenda é preenchida automaticamente com a TAG e o vínculo; acrescente detalhes se necessário.</p><label>Tipo de evidência<select id="cf2PhotoRole"></select></label><label class="filebtn">Galeria / Google Fotos<input id="cf2File" type="file" accept="image/*" multiple hidden></label><label class="filebtn secondary">Tirar foto agora<input id="cf2Camera" type="file" accept="image/*" capture="environment" hidden></label><div id="cf2Photos" class="thumbs"></div></div>';
 routinePanel.append(cfSecond);
 const cfEvidence=document.createElement('section');cfEvidence.id='cfEvidence';cfEvidence.hidden=true;
 cfEvidence.innerHTML='<h3>3 · Evidências fotográficas</h3><p class="muted">Anexe ou vincule várias fotos ao integrador correto. As legendas acompanham as evidências no PDF e no slide.</p><div id="cf1Evidence"><h4>Fotos · BL01</h4></div>';
 routinePanel.append(cfEvidence);cfEvidence.append($('cf2Evidence'));
 const cfFinal=document.createElement('section');cfFinal.id='cfFinal';cfFinal.hidden=true;
 cfFinal.innerHTML='<h3>4 · Finalizar e gerar relatórios</h3><p class="muted">Confira BL01, BL02 e as fotos. Gere uma apresentação gerencial CMOC ou um PDF com os dois integradores, sem preencher os dados novamente.</p><button id="cfPairSave" type="button">Salvar BL01 e BL02</button><button id="cfPairPpt" type="button">Salvar e gerar PowerPoint (.pptx)</button><button id="cfPairPdf" class="secondary" type="button">Salvar e gerar PDF consolidado</button>';
 routinePanel.append(cfFinal);
 const cfNav=document.createElement('div');cfNav.id='cfNav';cfNav.hidden=true;
 cfNav.innerHTML='<strong>Concentrado final · duas balanças</strong><div class="cf-nav-grid"><button type="button" class="secondary" id="cfGo1">1 · BL01</button><button type="button" class="secondary" id="cfGo2">2 · BL02</button><button type="button" class="secondary" id="cfGoPhotos">3 · Fotos</button><button type="button" class="secondary" id="cfGoReports">4 · Relatórios</button></div>';
 cfFirst.before(cfNav);
 const cfPhotoAnchor=document.createComment('posição original das fotos');photo.before(cfPhotoAnchor);
 const cfNext=document.createElement('button');cfNext.id='cfNext';cfNext.type='button';cfNext.className='secondary';cfNext.textContent='Continuar para BL02';cfNext.hidden=true;cfSecond.before(cfNext);
 const cfJump=target=>target.scrollIntoView({block:'start',behavior:'smooth'});
 $('cfGo1').onclick=()=>cfJump(cfFirst);$('cfGo2').onclick=cfNext.onclick=()=>cfJump(cfSecond);$('cfGoPhotos').onclick=()=>cfJump(cfEvidence);$('cfGoReports').onclick=()=>cfJump(cfFinal);
 const cfSecondPhotoTag=()=>[$('tag').value.trim(),'BL02'].filter(Boolean).join(' / ');

 for(const role of cfRoles)$('cf2PhotoRole').append(new Option(role,role));
 for(const [i,item] of routineProfiles[cfProfile].entries()){
  const field=document.createElement('fieldset');field.className='routine-check';const legend=document.createElement('legend');legend.textContent=item;field.append(legend);
  for(const [j,v] of cfOptions.entries()){const label=document.createElement('label'),input=document.createElement('input');input.type='radio';input.name='cf2-check-'+i;input.value=v;input.defaultChecked=v==='Não verificado';input.checked=input.defaultChecked;input.setAttribute('aria-label',item+': '+v);label.title=v;label.dataset.routineChoice=v;label.append(input,document.createTextNode(cfSymbols[j]));field.append(label);}
  $('cf2Checklist').append(field);
 }
 let cfPhotos=[],cfPairSaving=false,cfDraftReport=null,cfPrefillKey='',cfAutoValues=new Map();
 function cfPrefillSecond(){
  if(editing!==null||cfPairSaving||cfSecond.hidden||profileSelect.value!==cfProfile)return;
  const tag=normalizeTag($('tag').value);if(!tag)return;
  const key=String(activeReportId)+'|'+tag;
  if(cfPrefillKey!==key){for(const [id,v] of cfAutoValues){if($(id).value===v)$(id).value=id==='cf2Unit'?'kg':'';}cfAutoValues.clear();cfPrefillKey=key;}
  const past=previousScale('BL02');
  const put=(id,value)=>{const el=$(id);if(!el.value.trim()&&value!==undefined&&value!==null&&String(value).trim()){el.value=String(value);cfAutoValues.set(id,el.value);}};
  put('cf2Model',past.find(r=>r.m.calibration.model)?.m.calibration.model);
  const standard=past.find(r=>Number.isFinite(decimal(r.m.reference))&&decimal(r.m.reference)>0&&[...$('cf2Unit').options].some(o=>o.value===r.m.unit));
  if(standard&&!$('cf2Reference').value&&!$('cf2Indicated').value&&!$('cf2Error').value&&!$('cf2Limit').value){$('cf2Unit').value=standard.m.unit;cfAutoValues.set('cf2Unit',standard.m.unit);put('cf2Reference',standard.m.reference);}
  put('cf2Limit',past.find(r=>r.m.unit===$('cf2Unit').value&&Number.isFinite(decimal(r.m.limit))&&decimal(r.m.limit)>=0)?.m.limit);
  $('cf2Prefill').textContent=past.length?'Dados anteriores do BL02 ('+(past[0].date||'sem data')+'). Confirme modelo, padrão e limite em campo.':'Sem histórico compatível do BL02 para esta TAG.';
 }
 const cfRecord=p=>{try{return JSON.parse(p.checklistData||'[]')[0]?.profile===cfProfile}catch{return false}};
 function cfPaintPhotos(){
  const host=$('cf2Photos');host.replaceChildren();
  for(const [i,p] of cfPhotos.entries()){
   const box=document.createElement('div'),img=document.createElement('img'),cap=document.createElement('small'),note=document.createElement('input'),remove=document.createElement('button');
   const role=cfCaptionRole(p.caption)||'Conjunto de pesagem';
   img.src=p.src;img.alt='Foto '+(i+1)+' da segunda balança';cap.textContent='TAG '+(cfSecondPhotoTag()||'a informar')+' — '+role;
   note.value=cfCaptionNote(p.caption);note.placeholder='Complemento da legenda (opcional)';note.setAttribute('aria-label','Complemento da legenda da foto '+(i+1));
   note.oninput=()=>{p.caption=cfCaption(role,cfSecondPhotoTag(),note.value);};
   remove.type='button';remove.className='danger';remove.textContent='Remover';remove.onclick=()=>{if(!busy){cfPhotos.splice(i,1);cfPaintPhotos();}};
   const link=document.createElement('select');link.setAttribute('aria-label','Vínculo da foto BL02 '+(i+1));for(const choice of cfRoles)link.append(new Option(choice,choice));link.value=role;link.onchange=()=>{p.caption=cfCaption(link.value,cfSecondPhotoTag(),note.value);cfPaintPhotos();};
   box.append(img,cap,link,note,remove);host.append(box);
  }
 }
 function cfPaint(){
  const active=routine&&profileSelect.value===cfProfile;
  const saved=records.filter(cfRecord);
  cfFirst.hidden=!active;cfSecond.hidden=!active||editing!==null||saved.length>0;
  const pair=!cfSecond.hidden;cfNav.hidden=!pair;cfNext.hidden=!pair;form.dataset.cfPair=String(pair);
  cfEvidence.hidden=!pair;cfFinal.hidden=!pair;
  if(pair){if(photo.parentElement!==$('cf1Evidence'))$('cf1Evidence').append(photo);photo.dataset.cfPhoto='first';}
  else{if(photo.parentElement===$('cf1Evidence'))cfPhotoAnchor.after(photo);delete photo.dataset.cfPhoto;}
  window.VistoriaCFPhotoLayout?.(pair);
  if(cfDraftReport!==activeReportId){cfDraftReport=activeReportId;cfPhotos=[];cfPaintPhotos();}
  $('scaleName').readOnly=active&&(pair||['BL01','BL02'].includes($('scaleName').value));
  const resultTitle=routinePanel.querySelector('.routine-result-title');
  if(!active){resultTitle.textContent='Resultado da vistoria';return;}
  if(pair&&!cfPairSaving){$('scaleName').value='BL01';cfPrefillSecond();}
  const integrator=$('scaleName').value||'CF';
  cfFirst.querySelector('h3').textContent=(pair?'1 · ':'')+'Integrador '+integrator;
  resultTitle.textContent='Resultado · '+integrator;
  $('cfFirstTag').textContent=$('tag').value.trim()||'Selecione acima';
  cfSecondProgress();cfSecondOutcome();
  $('cfPairHint').textContent=cfSecond.hidden?(saved.length+' ponto(s) CF já registrado(s) nesta vistoria. Cada integrador tem seu próprio checklist.'):'Preencha o checklist e a aferição do BL01; depois avance para BL02. As fotos ficam na etapa 3.';
 }
 function cfHeaderOs(){return $('workOrder').value.trim();}
 $('tag').addEventListener('change',()=>{for(const p of cfPhotos){const role=cfCaptionRole(p.caption);if(role)p.caption=cfCaption(role,cfSecondPhotoTag(),cfCaptionNote(p.caption));}cfPaintPhotos();});
 function cfSecondAssessment(){return scaleAssessment($('cf2Reference').value,$('cf2Indicated').value,$('cf2Error').value,$('cf2Limit').value);}
 function cfSecondProgress(){const stats=routineVisualStats(routineProfiles[cfProfile].map((label,i)=>({label,value:cfSecond.querySelector('input[name="cf2-check-'+i+'"]:checked')?.value||'Não verificado'})));$('cf2Progress').value=stats.percent;$('cf2ProgressText').textContent=stats.answered+' de '+stats.total+' itens avaliados · '+stats.percent+'%';}
 function cfSecondOutcome(){
  const values=routineProfiles[cfProfile].map((label,i)=>({label,value:cfSecond.querySelector('input[name="cf2-check-'+i+'"]:checked')?.value||'Não verificado'}));
  const result=routineResult(values,$('cf2Observation').value,'available',$('cf2Priority').value,$('cf2Status').value,cfSecondAssessment());
  $('cf2Outcome').textContent=routineOutcomeText(result,values,cfSecondAssessment(),$('cf2Status').value,'available','Selecione a situação da balança BL02.');
  const warnings=window.VistoriaDescritivo?.reviewRecord?.({tag:$('tag').value,equipment:'Balança CF estática',inspectionType:'Rotina',condition:result.condition,status:result.status,priority:result.priority},{editing:editing!==null,workOrder:$('workOrder').value,checks:values,statusChoice:$('cf2Status').value,observation:$('cf2Observation').value})||[];
  const notes=warnings.filter(x=>x.field.startsWith('routine')).map(x=>x.message);
  if(notes.length)$('cf2Outcome').textContent+=' '+notes.join(' ');
 }
 cfSecond.addEventListener('input',()=>{cfSecondProgress();cfSecondOutcome();const a=cfSecondAssessment();$('cf2Result').textContent=Number.isFinite(a.error)?'Erro: '+a.error.toFixed(6).replace(/\.?0+$/,'').replace('.',',')+' %':a.valid?'Informe as medições.':'Confira os valores informados.';});
 $('cf2File').onchange=$('cf2Camera').onchange=async event=>{
  const picker=event.currentTarget,files=Array.from(picker.files||[]),role=$('cf2PhotoRole').value,id=activeReportId,tag=cfSecondPhotoTag();picker.value='';
  if(!files.length||busy||cfSecond.hidden)return;
  if(cfPhotos.length+files.length>8)return notify('Limite de 8 fotos para a segunda balança.');
  busy++;$('submit').disabled=true;$('cfPairSave').disabled=true;
  try{const next=[];for(const file of files){const p=await compress(file);if(id!==activeReportId||cfSecond.hidden||tag!==cfSecondPhotoTag())throw Error('A balança mudou. Selecione as fotos novamente.');p.caption=cfCaption(role,tag);next.push(p);}cfPhotos.push(...next);cfPaintPhotos();}
  catch(e){notify(e.message);}finally{busy--;$('submit').disabled=busy>0;$('cfPairSave').disabled=false;}
 };
 function cfSnapshot(){
  const tag=$('tag').value.trim(),os=cfHeaderOs(),firstOs=os;
  if(!tag)throw Error('Informe o TAG geral do CF.');
  if(!os)throw Error('Informe o número da OS no cabeçalho da vistoria.');
  if(!$('cf2Status').value)throw Error('Selecione a situação da balança BL02.');
  if($('cf2Status').value==='Não executado'&&!$('cf2Observation').value.trim())throw Error('Informe a justificativa da balança BL02 não executada.');
  const a=cfSecondAssessment();if(!a.valid||['cf2InitialZero','cf2FinalZero'].some(id=>$(id).value.trim()&&!Number.isFinite(decimal($(id).value))))throw Error('Confira os dados de aferição da balança 2.');
  const calibration={name:'BL02',model:$('cf2Model').value.trim(),activity:$('cf2Activity').value,initialZero:$('cf2InitialZero').value.trim(),finalZero:$('cf2FinalZero').value.trim(),zeroBefore:'',zeroAfter:'',spanBefore:'',spanAfter:''};
  const meta={type:'Rotina',profile:cfProfile,access:'available',priorityChoice:$('cf2Priority').value,statusChoice:$('cf2Status').value,observation:$('cf2Observation').value,reference:$('cf2Reference').value,indicated:$('cf2Indicated').value,unit:$('cf2Unit').value,errorPercent:$('cf2Error').value,limit:$('cf2Limit').value,calibration};
  const checks=routineProfiles[cfProfile].map((label,i)=>({...meta,label,value:cfSecond.querySelector('input[name="cf2-check-'+i+'"]:checked')?.value||'Não verificado'}));
  return {tag,os,firstOs,checks,photos:cfPhotos.map(p=>({...p,caption:cfCaption(cfCaptionRole(p.caption)||'Conjunto de pesagem',tag+' / BL02',cfCaptionNote(p.caption))})),area:$('area').value.trim()||$('reportArea').value.trim(),equipment:'Balança CF estática'};
 }
 function saveCFPair(){
  if(busy||cfPairSaving||cfSecond.hidden||window.VistoriaExplicitEdit?.active?.())return;
  let second;try{second=cfSnapshot();}catch(e){return notify(e.message);}
  const id=activeReportId,count=records.length;cfPairSaving=true;
  try{
   $('pointWorkOrder').value=second.firstOs;$('scaleName').value='BL01';
   for(const p of photos){const role=cfCaptionRole(p.caption);if(role)p.caption=cfCaption(role,$('tag').value+' / BL01',cfCaptionNote(p.caption));}
   form.requestSubmit();
   if(activeReportId!==id||records.length!==count+1)return;
   // O primeiro ponto foi validado e salvo pelo formulário original.
   $('tag').value=second.tag;$('area').value=second.area;$('equipment').value=second.equipment;$('pointWorkOrder').value=second.os;$('inspectionType').value='Rotina';$('checklistData').value=JSON.stringify(second.checks);
   switchInspectionMode(true,{restore:true});photos=second.photos;thumbs();updateRoutineFields();showRoutineUI();
   form.requestSubmit();
   if(records.length===count+2){cfPhotos=[];cfPaintPhotos();notify('BL01 e BL02 salvos na mesma vistoria.');return true;}
   else notify('Balança 1 salva. Confira e salve o formulário da balança 2.');
  }finally{cfPairSaving=false;}
  return false;
 }
 $('cfPairSave').onclick=()=>saveCFPair();
 $('cfPairPpt').onclick=()=>{if(!window.VistoriaCFExport)return notify('A apresentação ainda não está disponível.');if(saveCFPair())void window.VistoriaCFExport(true);};
 $('cfPairPdf').onclick=()=>{if(!window.VistoriaCFExport)return notify('O relatório ainda não está disponível.');if(saveCFPair())void window.VistoriaCFExport(false);};
 style.textContent+='\n#form #cfFirstPanel,#form #cfSecondPanel{display:grid;gap:10px;padding:12px;border:1px solid #d9cce8;border-radius:12px;background:#faf7ff}#form #cfFirstPanel h3,#form #cfSecondPanel h3{margin:0;color:#351463}#form #cfSecondPanel h4{margin:6px 0;color:#351463}#form #cfSecondPanel .filebtn{width:100%;text-align:center}#form #cfSecondPanel .thumbs img{max-width:100%;object-fit:contain}#form #cfNav{padding:12px;background:#edf5ff;border:1px solid #94b5de;border-radius:12px;display:grid;gap:8px}#form .cf-nav-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}#form .cf-nav-grid button{min-height:48px;white-space:normal;margin:0}#form [data-cf-photo=first]>strong:after{content:" · BL01"}#form #cfEvidence,#form #cfFinal{display:grid;gap:12px;padding:12px;border:1px solid #d9cce8;border-radius:12px;scroll-margin-top:80px}#form #cfEvidence[hidden],#form #cfFinal[hidden]{display:none!important}#form #cf1Evidence,#form #cf2Evidence{display:grid;gap:8px;padding:10px;border:1px solid #e4dbea;border-radius:10px}#form #cfFinal button{min-height:48px}#form[data-cf-pair=true] #scalePhotoJump,#form[data-cf-pair=true] #scaleTemplateState{display:none!important}#form[data-cf-pair=true] #scaleSecondWrap,#form[data-cf-pair=true] #scalePowerPoint,#form[data-cf-pair=true] #scalePowerPointState,#form[data-cf-pair=true] #submit{display:none!important}#form #cfPairSave,#form #cfNext{min-height:50px}#form #cfFirstPanel,#form #cfSecondPanel{scroll-margin-top:80px}';

 function showRoutineUI(){
  cfPaint();
  refreshRoutineFamilies(groupSelect.value);syncRoutineIdentification();
  form.dataset.inspectionMode=routine?'routine':'corrective';$('problem').required=!routine;
  form.dataset.routineManual=String(routineManual);
  routinePanel.hidden=!routine;modeBar.hidden=routine;
  $('routineMode').setAttribute('aria-pressed',String(routine));
  $('correctiveMode').setAttribute('aria-pressed',String(!routine));
  if(routine){wizard.hidden=true;footer.hidden=true;more.hidden=true;for(const node of group.keys())node.dataset.wizardHidden='false';for(const h of quickHeadings)h.hidden=true;}
  showCorrectiveEquipment();
 }
 function inspectionModeConfirmation(next,current,hasChecklistData){
  if(next===current||!hasChecklistData)return '';
  return next
   ? 'Trocar para rotina? As marcações do checklist serão substituídas. O texto atual será mantido como observação.'
   : 'Trocar para corretiva? As marcações ou medições da rotina serão substituídas. As observações serão mantidas.';
 }
 function switchInspectionMode(next,{restore=false,initialize=false}={}){
  if(!restore&&next===routine)return;
  if(!restore&&!initialize){
   const hasMarks=checklistValues().some(x=>x.value!=='Não verificado');
   const hasRoutineMeasurements=routine&&profileSelect.value.startsWith('Balança')&&([reference,indicated,limit,scaleError].some(el=>el.value.trim())||Object.entries(readScaleDetails()).some(([key,value])=>!['name','model','activity'].includes(key)&&value!==''));
   const message=inspectionModeConfirmation(next,routine,hasMarks||hasRoutineMeasurements||(routine&&access.value==='blocked'));
   if(message&&!confirm(message))return;
  }
  const oldProblem=$('problem').value;
  routine=next;routineManual=false;weeklyCatalogTag='';setTagMenu(false);
  if(routine){
   typeField.value='Rotina';
   routineObservation.value=restore?(oldProblem.split('\n'+observationPrefix).slice(1).join('\n'+observationPrefix).split('\nErro medido: ')[0]):oldProblem;
   if(!restore)$('checklistData').value='';
   const saved=checklistValues(),savedProfile=saved[0]?.profile;legacyRoutineLabels=restore&&saved.length?saved.map(x=>x.label).filter(Boolean):null;
   setRoutineProfile(routineProfiles[savedProfile]?savedProfile:inferRoutineProfile($('equipment').value));resetRoutineExtras();if(restore){const m=saved[0]||{};access.value=m.access||'available';priorityChoice.value=m.priorityChoice||$('priority').value||'A definir';statusChoice.value=Object.hasOwn(m,'statusChoice')&&m.statusChoice!=='auto'?m.statusChoice:(saved.length?$('status').value:'');reference.value=m.reference||'';indicated.value=m.indicated||'';unit.value=m.unit||'kg';limit.value=m.limit||'';scaleError.value=m.errorPercent||'';fillScaleDetails(m.calibration||{});if(typeof m.observation==='string')routineObservation.value=m.observation;}
   if(!restore&&editing===null&&$('tag').value.trim())weeklyCatalogTag=normalizeTag($('tag').value);
   drawRoutine();refreshEquipmentChoice();void loadRoutineCatalog();
   if(!restore&&$('tag').value){fillScaleFromTag();updateRoutineFields();}else if(restore){const assessment=profileSelect.value.startsWith('Balança')&&access.value!=='blocked'?scaleState():{};const preview=routineResult(routineValues(),routineObservation.value,access.value,priorityChoice.value,statusChoice.value,assessment,editing!==null);$('routineOutcome').textContent=preview.manualOverride?routineOutcomeText(preview,routineValues(),assessment,statusChoice.value,access.value,'Selecione a situação da rotina.'):'Situação registrada: '+(statusChoice.value==='Não executado'?'Não executado':$('status').value);$('routineFollowup').hidden=!saved.some(x=>x.value==='Não conforme')&&!scaleState().outside;}
  }else if(!restore&&typeField.value==='Rotina'){
   typeField.value='';$('checklistData').value='';renderChecklist();
   $('problem').value=routineObservation.value;
  }
  render();showRoutineUI();if(!restore)save();
 }
 // Apenas para uma vistoria nova vinculada ao apontamento. Não bloqueia a troca manual.
 window.VistoriaSetWeeklyInspectionMode=function(planned){
  if(editing!==null)return;
  routine=false;routineManual=false;typeField.value='';$('checklistData').value='';$('problem').value='';routineObservation.value='';
  if(planned){switchInspectionMode(true,{initialize:true});weeklyCatalogTag=normalizeTag($('tag').value);routineManual=false;applyWeeklyRegisteredTag();showRoutineUI();refreshEquipmentChoice();}
  else{renderChecklist();switchInspectionMode(false,{restore:true});setStep(0);}
 };
 $('routineMode').onclick=event=>{if(event.isTrusted)switchInspectionMode(true);};
 $('correctiveMode').onclick=event=>{if(event.isTrusted)switchInspectionMode(false);};
 routineSelect.onchange=()=>{
  const row=routineCatalog.find(r=>r.tag===routineSelect.value&&scopedEquipment(r));if(!row)return;
  if($('tag').value&&normalizeTag($('tag').value)!==normalizeTag(row.tag)&&!confirm('Substituir a identificação do equipamento? As marcações e observações serão reiniciadas. Revise as fotos antes de salvar.')){refreshEquipmentChoice();return;}
  const changed=normalizeTag($('tag').value)!==normalizeTag(row.tag);if(changed){$('checklistData').value='';routineObservation.value='';resetRoutineExtras();legacyRoutineLabels=null;setRoutineProfile(inferRoutineProfile(row.equipment));}
  weeklyCatalogTag='';$('tag').value=row.tag;$('area').value=row.area||(!changed?$('area').value:'')||$('reportArea').value.trim();$('equipment').value=row.equipment||(!changed?$('equipment').value:'')||'';inheritedArea=row.area?'':$('area').value;routineManual=!$('area').value.trim();fillScaleFromTag();drawRoutine();updateRoutineFields();refreshEquipmentChoice();showRoutineUI();save();
 };
 profileSelect.onchange=()=>{if(checklistValues().some(x=>x.value!=='Não verificado')&&!confirm('Trocar o tipo de equipamento e reiniciar as marcações?')){setRoutineProfile(checklistValues()[0]?.profile||'Geral');return;}legacyRoutineLabels=null;$('checklistData').value='';scaleError.value='';reference.value='';indicated.value='';limit.value='';fillScaleDetails();fillScaleFromTag();drawRoutine();updateRoutineFields();showRoutineUI();save();};
 for(const el of [scaleError,reference,indicated,unit,limit,priorityChoice,statusChoice,...Object.values(scaleFields).map(id=>$(id))])el.addEventListener(el.tagName==='SELECT'?'change':'input',()=>{updateRoutineFields();save()});
 access.onchange=()=>{if(access.value==='blocked'&&checklistValues().some(x=>x.value!=='Não verificado')&&!confirm('Registrar inspeção não realizada e limpar as marcações deste ponto?')){access.value='available';return;}if(access.value==='blocked'){$('checklistData').value='';fillScaleDetails();reference.value='';indicated.value='';scaleError.value='';limit.value='';}drawRoutine();updateRoutineFields();save();};
 $('routineFollowup').onclick=()=>{followupRequested=true;form.requestSubmit();followupRequested=false;};
 const previousPointSubmit=form.onsubmit;
 form.onsubmit=function(event){
  const createFollowup=routine&&followupRequested,index=editing===null?records.length:editing,originalCount=records.length;
  const result=previousPointSubmit.call(this,event);
  if(!createFollowup||!records[index]||records[index].inspectionType!=='Rotina'||(records.length===originalCount&&editing!==null))return result;
  const source=records[index],sourceId=source.pointId;
  if(!sourceId)return result;
  const marker='Origem: rotina '+sourceId;
  if(records.some(p=>p.inspectionType!=='Rotina'&&String(p.analysisHistory||'').includes(marker))){notify('Já existe uma corretiva vinculada a esta rotina.');return result;}
  routine=false;reset();typeField.value='';$('tag').value=source.tag;$('area').value=source.area;$('equipment').value=source.equipment||'';$('pointWorkOrder').value=source.pointWorkOrder||'';$('priority').value=source.priority||'A definir';$('condition').value='Necessita correção';$('status').value='Pendente';$('problem').value=source.problem;$('analysisHistory').value=marker;
  photos=structuredClone(source.photos||[]);thumbs();renderChecklist();changeMode(true);save();notify('Rotina salva. Complete e salve a corretiva vinculada; os dados e fotos foram reaproveitados.');
  return result;
 };
 $('routineOtherEquipment').onclick=()=>{weeklyCatalogTag='';routineManual=!routineManual;showRoutineUI();if(routineManual)$('tag').focus();};
 routineObservation.oninput=()=>{updateRoutineFields();save();};
 for(const id of ['tag','area','equipment'])$(id).addEventListener('input',()=>{if(routine){refreshEquipmentChoice();updateRoutineFields();}});
 $('tag').addEventListener('change',()=>{
  if(!routine||editing!==null)return;
  const tag=normalizeTag($('tag').value);
  if(scalePrefillTag&&tag!==scalePrefillTag){
   $('checklistData').value='';legacyRoutineLabels=null;resetRoutineExtras();
   routineObservation.value='';
   const row=routineCatalog.find(r=>normalizeTag(r.tag)===tag);
   if(row){$('area').value=row.area||$('area').value;$('equipment').value=row.equipment||'';setRoutineProfile(inferRoutineProfile(row.equipment));}
   notify('TAG alterada: dados da balança reiniciados. Revise as fotos antes de salvar.');
  }
  fillScaleFromTag();drawRoutine();updateRoutineFields();save();
 });
 $('equipment').addEventListener('change',()=>{if(routine&&!checklistValues().some(x=>x.value!=='Não verificado')){legacyRoutineLabels=null;setRoutineProfile(inferRoutineProfile($('equipment').value));$('checklistData').value='';scaleError.value='';fillScaleFromTag();drawRoutine();updateRoutineFields();save();}});
 document.addEventListener('equipment-saved',()=>{if(routine)void loadRoutineCatalog();});
 document.addEventListener('vistoria-history-refreshed',()=>{if(routine)void loadRoutineCatalog();});
 style.textContent+='\n#form [hidden]{display:none!important}#form #routinePanel{margin:12px 0;display:grid;gap:10px}#form .routine-check{border:1px solid #ddd4e5;border-radius:10px;padding:10px;margin:8px 0;display:grid;grid-template-columns:1fr 1fr;gap:8px}#form .routine-check legend{font-size:13px;font-weight:700;padding:0 5px}#form .routine-check label{display:flex;align-items:center;gap:5px;font-size:12px;min-height:40px}#form .routine-check input{width:18px;height:18px;margin:0;accent-color:#351463}#form[data-inspection-mode="routine"]>.fields{display:none!important}#form[data-inspection-mode="routine"][data-routine-manual="true"]>.fields{display:grid!important}#form[data-inspection-mode="routine"][data-routine-manual="true"]>.fields>*{display:none!important}#form[data-inspection-mode="routine"][data-routine-manual="true"]>.fields>label:has(#tag),#form[data-inspection-mode="routine"][data-routine-manual="true"]>.fields>label:has(#area),#form[data-inspection-mode="routine"][data-routine-manual="true"]>.fields>label:has(#equipment){display:block!important}#form[data-inspection-mode="routine"]>.wide:has(#inspectionType),#form[data-inspection-mode="routine"]>.completion{display:none!important}';
 style.textContent+=`
#form #routineTagBox{background:#edf5ff;border:1px solid #4385d4;border-radius:12px;padding:14px;min-width:0;color:#174b92}
#form #routineTagBox>label{color:#174b92;font-size:17px;font-weight:800;margin:0}
#form #routineTagBox>p{color:#174b92;font-size:13px;margin:6px 0 12px}
#form .routine-tag-input{display:flex;align-items:stretch;border:1px solid #4385d4;border-radius:9px;background:white;overflow:hidden}
#form .routine-tag-input:focus-within{outline:2px solid #4385d4;outline-offset:2px}
#form #routineTagSearch{flex:1;min-width:0;width:100%;margin:0;border:0;border-radius:0;background:white;color:#174b92;font-size:16px;min-height:48px;padding:10px}
#form #routineTagSearch::placeholder{color:#456b96;opacity:1}
#form #routineTagToggle{flex:0 0 48px;min-width:0;width:48px;min-height:48px;margin:0;padding:0;background:white;color:#174b92;border:0;border-left:1px solid #c3d8f1;border-radius:0;font-size:22px;box-shadow:none}
#form #routineTagOptions{max-height:250px;overflow:auto;overscroll-behavior:contain;margin-top:6px;border:1px solid #c3d8f1;border-radius:9px;background:white}
#form #routineTagOptions .routine-tag-option{display:block;width:100%;margin:0;padding:10px 12px;min-height:48px;text-align:left;white-space:normal;overflow-wrap:anywhere;color:#174b92;background:white;border:0;border-bottom:1px solid #e4edf8;border-radius:0;box-shadow:none;font-size:15px}
#form #routineTagOptions .routine-tag-option[aria-pressed="true"],#form #routineTagOptions .routine-tag-option:focus-visible{background:#dcecff;outline:2px solid #4385d4;outline-offset:-2px}
#form #routineTagOptions small{display:block;color:#52657c;font-size:12px;font-weight:400;margin-top:3px}
#form #routineTagOptions>p{padding:12px;margin:0;color:#456b96;font-size:13px}
`;
 style.textContent+=` 
#form #routineInlineIdentification:not([hidden]){display:grid;gap:10px;padding:12px;border:1px solid #ddd4e5;border-radius:12px}
#form #routinePanel #scaleConstants,#form #routinePanel #scaleStaticZero{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
#form #routinePanel #scaleConstants>p,#form #routinePanel #scaleConstants>button{grid-column:1/-1}
#form #routinePanel #routineScaleFields{display:grid;gap:12px;padding:14px;border:1px solid #ddd4e5;border-radius:12px}
#form #routinePanel .routine-check label{min-height:48px;border:1px solid #e1d9e8;border-radius:9px;padding:8px;cursor:pointer}
#form #routinePanel .routine-check label:has(input:checked){background:#ede6f5;border-color:#75539c;font-weight:700}
#form #routinePanel .routine-check label:has(input[value="Conforme"]:checked){background:#e5f3e9;border-color:#36804b;color:#205d31}
#form #routinePanel .routine-check label:has(input[value="Não conforme"]:checked){background:#fae8e8;border-color:#b83c3c;color:#902323}
#form #routineErrorResult[data-result="inside"]{color:#205d31;background:#e5f3e9;padding:10px;border-radius:8px;font-weight:700}
#form #routineErrorResult[data-result="outside"]{color:#902323;background:#fae8e8;padding:10px;border-radius:8px;font-weight:700}
#form #routineErrorResult[data-result="unknown"]{color:#694d19;background:#fff2d5;padding:10px;border-radius:8px}
`;
 style.textContent+=`
#form #routinePanel .routine-result-title{font-size:16px;color:#351463;margin:12px 0 0;padding-top:10px;border-top:1px solid #e6e4ec}
#form #routinePanel>label:has(#routinePriority),#form #routinePanel>label:has(#routineStatus),#form #routinePanel>label:has(#routineObservation),#form #cfSecondPanel>label:has(#cf2Priority),#form #cfSecondPanel>label:has(#cf2Status),#form #cfSecondPanel>label:has(#cf2Observation){margin:0;font-size:13px;line-height:1.3}
#form #routinePriority,#form #routineStatus,#form #cf2Priority,#form #cf2Status{min-height:44px;margin-top:5px;padding:9px 11px;font-size:15px;line-height:1.35}
#form #routineStatus,#form #cf2Status{background:#f3f4f6;color:#414b5a;border-color:#c9cdd4;border-left:5px solid #8993a0}
#form #routineStatus:has(option[value="Pendente"]:checked),#form #cf2Status:has(option:checked[value="Pendente"]){background:#fff3f1;color:#902923;border-color:#dcb3ae;border-left-color:#b84036}
#form #routineStatus:has(option[value="Em acompanhamento"]:checked),#form #cf2Status:has(option:checked[value="Em acompanhamento"]){background:#fff8e5;color:#795411;border-color:#e6cc91;border-left-color:#c58a22}
#form #routineStatus:has(option[value="Sem pendência"]:checked),#form #cf2Status:has(option:checked[value="Sem pendência"]){background:#edf7ef;color:#24643a;border-color:#a9cfb3;border-left-color:#348552}
#form #routineStatus:has(option[value="Corrigido"]:checked),#form #cf2Status:has(option:checked[value="Corrigido"]){background:#edf5ff;color:#174b92;border-color:#a8c7eb;border-left-color:#4385d4}
#form #routineObservation,#form #cf2Observation{margin-top:5px;min-height:72px;padding:10px 11px;font-size:15px;line-height:1.4}
#form #routinePanel .routine-result-hint{margin:0;font-size:12px;line-height:1.4}
#form #routineOutcome,#form #cf2Outcome{margin:0;padding:8px 10px;border-radius:8px;background:#f4f3f6;color:#51485e;font-size:12px;line-height:1.4}
#form[data-inspection-mode="routine"]>.photo{padding:12px;margin-top:10px;border-radius:12px}
#form[data-inspection-mode="routine"]>.photo>strong{font-size:15px}
#form[data-inspection-mode="routine"]>.photo>p.muted{font-size:12px;line-height:1.35;margin:5px 0 8px}
#form[data-inspection-mode="routine"]>.photo>.actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0}
#form[data-inspection-mode="routine"]>.photo .filebtn{min-height:44px;padding:8px;font-size:12px;text-align:center;line-height:1.3}
#form[data-inspection-mode="routine"]>.photo .thumbs:empty{margin:0}
#form[data-inspection-mode="routine"]>.quick-save-row{display:flex;flex-wrap:wrap;gap:4px;padding-block:7px;margin-top:10px}
#form[data-inspection-mode="routine"]>.quick-save-row #submit{flex:1 0 100%;min-height:46px;padding:10px 12px}
#form[data-inspection-mode="routine"]>.quick-save-row #deleteEditingPoint{flex:1 0 100%;min-height:44px;padding:7px 10px;font-size:12px;line-height:1.25;background:transparent;color:#a33e27;border:1px solid transparent;box-shadow:none}
#form[data-inspection-mode="routine"]>.quick-save-row #deleteEditingPoint:focus-visible{outline:2px solid #a33e27;outline-offset:2px}
`;
 // Checklist compacto para todas as famílias; campos técnicos de calibração permanecem separados.
 style.textContent+=`
#form .routine-visual-summary{display:grid;gap:6px;background:#f8f5fb;border:1px solid #e2d8eb;border-radius:12px;padding:10px}
#form .routine-visual-heading{display:flex;justify-content:space-between;gap:10px;align-items:center;color:#351463}
#form .routine-visual-heading b{color:#246f47;font-size:20px}
#form .routine-visual-summary p{font-size:12px;margin:0;color:#6b6079}
#form .routine-visual-summary progress{width:100%;height:6px;accent-color:#277c50}
#form .routine-visual-filters{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}
#form .routine-visual-filters button{display:grid;gap:2px;justify-items:center;min-height:54px;padding:5px 2px;font-size:10px;line-height:1.25;overflow-wrap:anywhere;border:1px solid #e5dfeb;background:white;color:#51465d}
#form .routine-visual-filters button strong{font-size:20px}
#form .routine-visual-filters button[data-routine-filter="Conforme"]{color:#216739}
#form .routine-visual-filters button[data-routine-filter="Não conforme"]{color:#a32f36}
#form .routine-visual-filters button[data-routine-filter="Não verificado"]{color:#865b14}
#form .routine-visual-filters button[aria-pressed="true"]{outline:2px solid #75539c;outline-offset:-2px}
#form .routine-visual-next{display:flex;flex-wrap:wrap;gap:5px}
#form .routine-visual-next button{flex:1;min-height:44px;padding:6px;font-size:12px}
#form #routinePanel .routine-compact-checklist .routine-check{grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:5px 0 8px;border:0;border-bottom:1px solid #e5dfeb;border-radius:0;margin:4px 0}
#form #routinePanel .routine-compact-checklist .routine-check legend{padding:4px 0;font-size:13px;line-height:1.35}
#form #routinePanel .routine-compact-checklist .routine-check label{position:relative;justify-content:center;min-height:44px;padding:4px;font-size:14px;line-height:1.2}
#form #routinePanel .routine-compact-checklist .routine-check input{position:absolute;opacity:0;width:100%;height:100%;inset:0;cursor:pointer}
#form #routinePanel .routine-compact-checklist .routine-check label:focus-within{outline:2px solid #75539c;outline-offset:1px}
#form #routinePanel .routine-compact-checklist .routine-check label[data-routine-choice="Não se aplica"]:has(input:checked){background:#e8e4ed;color:#554b62;border-color:#887b95}
#form #routinePanel .routine-compact-checklist .routine-check label[data-routine-choice="Não verificado"]:has(input:checked){background:#fff6df;color:#865b14;border-color:#c5a35e}
#form[data-inspection-mode="routine"][data-routine-compact="true"]>.quick-save-row{position:sticky;bottom:0;z-index:9;background:white;box-shadow:0 -4px 12px #25123b14;border-top:1px solid #e5dfeb}
@media(max-width:750px){#form[data-inspection-mode="routine"][data-routine-compact="true"]>.quick-save-row{bottom:var(--report-nav-height,calc(69px + env(safe-area-inset-bottom,0px)))}}
`;
 // Apenas espaçamento dos textos introdutórios da rotina; sem mover controles.
 style.textContent+=`
#form #routinePanel>h3:first-child{margin:0;line-height:1.3}
#form #routinePanel>h3:first-child+p.muted{margin:0;line-height:1.4}
#form #routineTagBox>p{margin:3px 0 6px;line-height:1.4}
`;
  let quickMode=true;
 try{quickMode=localStorage.getItem('vistoria.formMode')!=='guided'}catch{}
 function changeMode(quick){
  quickMode=quick;
  if(quick&&analysis&&!document.getElementById('analysisDraft')?.value.trim())analysis.open=false;
  try{localStorage.setItem('vistoria.formMode',quick?'quick':'guided')}catch{}
  render();
 }
 modeBar.querySelector('#wizardQuickMode').onclick=()=>changeMode(true);
 modeBar.querySelector('#wizardGuidedMode').onclick=()=>changeMode(false);
 const nav=wizard.querySelector('.wizard-navigation');
 const stepButtons=steps.map((step,index)=>{
  const button=document.createElement('button');
  button.type='button';
  button.textContent=(index+1)+'. '+step.title;
  button.setAttribute('aria-label','Abrir etapa '+(index+1)+': '+step.title);
  button.addEventListener('click',()=>{setStep(index,true);nav.open=false});
  nav.querySelector('.wizard-steps').append(button);
  return button;
 });
 // Navegação acessível no seletor de etapas, sem mudar o formulário ou salvar dados.
 nav.querySelector('.wizard-steps').addEventListener('keydown',event=>{
  const index=stepButtons.indexOf(document.activeElement);
  if(index<0)return;
  let target=index;
  if(event.key==='ArrowRight'||event.key==='ArrowDown')target=(index+1)%stepButtons.length;
  else if(event.key==='ArrowLeft'||event.key==='ArrowUp')target=(index-1+stepButtons.length)%stepButtons.length;
  else if(event.key==='Home')target=0;
  else if(event.key==='End')target=stepButtons.length-1;
  else return;
  event.preventDefault();
  stepButtons[target].focus();
 });
 const more=wizard.querySelector('#wizardMore');
 // A ação de opções fica junto aos campos, sem ocupar o cabeçalho.
 const footer=document.createElement('div');
 footer.className='wizard-footer';
 footer.innerHTML='<button type="button" class="secondary" id="wizardBack">Voltar</button>'
  +'<p id="wizardHint">As alterações permanecem no rascunho.</p>'
  +'<button type="button" id="wizardNext">Avançar</button>';
 form.append(footer);
 // Mantém as opções imediatamente antes dos campos que elas revelam.
 fields.before(more);
 const intro=form.querySelector(':scope > p.muted');
 if(intro)intro.hidden=true;
 const sectionLabel=form.querySelector(':scope > .step');
 if(sectionLabel)sectionLabel.hidden=true;
 const back=footer.querySelector('#wizardBack');
 const next=footer.querySelector('#wizardNext');
 const expanded=steps.map(()=>false);
 const essentials={0:['tag','area'],1:['problem']};
 function requiredFields(index){
  return index===3&&document.getElementById('status')?.value==='Corrigido'
   ?['completionDate','completionWork']:(essentials[index]||[]);
 }
 function missingFields(){
  return steps.flatMap((_,index)=>requiredFields(index)
   .filter(id=>{const field=document.getElementById(id);return field&&!String(field.value||'').trim()})
   .map(id=>({id,index})));
 }
 function stageReady(index){
  const ids=requiredFields(index);
  return ids?.length?ids.every(id=>String(document.getElementById(id)?.value||'').trim()):null;
 }
 let current=0;
 // Identificação compacta: os controles e IDs originais permanecem como fonte persistida.
 const reportPanel=document.getElementById('identification');
 const reportFields=document.getElementById('meta');
 const reportExtra=reportPanel?.querySelector(':scope > details.advanced');
 let reportExpanded=false,reportToggle=null,reportAreaPicker=null,reportAreaManual=false;
 let reportSecondary=[],reportAreaSignature='',sectorPicker=null;
 const sectorInput=$('sector'),sectorChoices=['Instrumentação e Automação','Elétrica'];
 function preferredSector(){try{const subject=window.VistoriaGoogleDrive?.weeklyOfflineSubject?.();const value=subject?localStorage.getItem('vistoria.sector.'+subject):'';return sectorChoices.includes(value)?value:sectorChoices[0];}catch{return sectorChoices[0];}}
 function refreshSectorPicker(){if(!sectorPicker)return;const value=sectorInput.value.trim();const choices=[...sectorChoices,...(value&&!sectorChoices.includes(value)?[value]:[])];const signature=JSON.stringify(choices);if(sectorPicker.dataset.signature!==signature){sectorPicker.replaceChildren(new Option('Selecionar setor',''),...choices.map(n=>new Option(n,n)));sectorPicker.dataset.signature=signature;}sectorPicker.value=value;}
 const reportAreaInput=$('reportArea'),reportAreaList=$('vistoriaAreaOptions');
 const pointOs=$('pointWorkOrder'),pointOsLabel=pointOs.closest('label');
 let pointOsManual=false,pointOsContext='';
 const pointOsToggle=document.createElement('button');
 pointOsToggle.type='button';pointOsToggle.className='secondary compact-point-os-toggle';
 pointOsToggle.textContent='+ Informar OS diferente para este ponto';
 pointOsToggle.setAttribute('aria-controls','pointWorkOrder');
 pointOsLabel.before(pointOsToggle);group.set(pointOsToggle,{step:0,optional:false});
 // Só mostra um segundo campo quando o ponto realmente possui outra OS, ou por escolha explícita.
 function refreshPointOs(){
  const general=$('workOrder').value.trim(),specific=pointOs.value.trim();
  const context=String(activeReportId||'')+'|'+String(editing??'novo');
  if(context!==pointOsContext){pointOsContext=context;pointOsManual=false;}
  const different=!!specific&&specific!==general;
  const visible=different&&!($('routineProfile')?.value==='Balança CF estática'&&$('inspectionType')?.value==='Rotina');
  pointOsLabel.classList.toggle('compact-point-os-hidden',!visible);
  pointOsToggle.hidden=true;
  pointOsToggle.setAttribute('aria-expanded',String(visible));
 }
 pointOsToggle.addEventListener('click',()=>{pointOsManual=true;expanded[0]=true;render();pointOs.focus();});
 profileSelect.addEventListener('change',refreshPointOs);
 function refreshReportAreaPicker(){
  if(!reportAreaPicker)return;
  const canonical=value=>typeof vistoriaCanonicalAreaName==='function'?vistoriaCanonicalAreaName(value):String(value||'').trim();
  const value=canonical(reportAreaInput.value);
  const names=[...new Set([...Array.from(reportAreaList.options,o=>canonical(o.value)),value].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  const signature=JSON.stringify(names);
  if(signature!==reportAreaSignature){
   reportAreaSignature=signature;
   reportAreaPicker.replaceChildren(new Option('Selecione a área',''),...names.map(n=>new Option(n,n)),new Option('Outra área / digitar…','__vistoria_manual_area__'));
  }
  reportAreaPicker.value=reportAreaManual?'__vistoria_manual_area__':value;
  reportAreaInput.classList.toggle('compact-area-source-hidden',!reportAreaManual);
 }
 if(reportPanel&&reportFields){
  reportToggle=document.createElement('button');
  reportToggle.type='button';reportToggle.id='wizardReportToggle';
  reportToggle.className='secondary wizard-meta-toggle wide';
  reportToggle.setAttribute('aria-controls','meta');
  const core=['sector','reportArea','workOrder','date','author'].map(id=>$(id).closest('label'));
  // A descrição importada da OS permanece editável na revisão do relatório.
  const objectiveLabel=$('objective').closest('label');
  objectiveLabel.firstChild.textContent='Descrição da OS / objetivo (opcional)';
  $('conclusion').closest('label').before(objectiveLabel);
  const sectorLabel=sectorInput.closest('label');sectorPicker=document.createElement('select');sectorPicker.id='compactSectorPicker';sectorPicker.setAttribute('aria-label','Setor da vistoria');sectorInput.before(sectorPicker);sectorInput.classList.add('compact-area-source-hidden');
  sectorPicker.addEventListener('change',()=>{sectorInput.value=sectorPicker.value;try{const subject=window.VistoriaGoogleDrive?.weeklyOfflineSubject?.();if(subject&&sectorChoices.includes(sectorInput.value))localStorage.setItem('vistoria.sector.'+subject,sectorInput.value);}catch{}sectorInput.dispatchEvent(new Event('input',{bubbles:true}));sectorInput.dispatchEvent(new Event('change',{bubbles:true}));correctiveEquipmentLast=null;render();});
  refreshSectorPicker();
  reportToggle.hidden=true;
  reportSecondary=[...reportFields.children].filter(node=>node.matches('label')&&!core.includes(node));
  reportFields.prepend(...core,reportToggle);
  reportToggle.addEventListener('click',()=>setReportExpanded(!reportExpanded));
  const areaLabel=reportAreaInput.closest('label');
  areaLabel.firstChild.textContent='Área da vistoria';
  reportAreaPicker=document.createElement('select');reportAreaPicker.id='compactReportAreaPicker';
  reportAreaPicker.setAttribute('aria-label','Selecionar área da vistoria');
  reportAreaInput.before(reportAreaPicker);
  reportAreaPicker.addEventListener('change',()=>{
   const next=reportAreaPicker.value;
   reportAreaManual=next==='__vistoria_manual_area__';
   if(reportAreaManual){refreshReportAreaPicker();reportAreaInput.focus();return;}
   if(next!==reportAreaInput.value&&editing===null){$('area').value=next;inheritedArea=next;}
    reportAreaInput.value=next;
   reportAreaInput.dispatchEvent(new Event('input',{bubbles:true}));
   reportAreaInput.dispatchEvent(new Event('change',{bubbles:true}));
  });
  reportAreaInput.addEventListener('blur',()=>{if(reportAreaInput.value.trim()){reportAreaManual=false;refreshReportAreaPicker();}});
  if(typeof MutationObserver==='function')new MutationObserver(refreshReportAreaPicker).observe(reportAreaList,{childList:true,subtree:true});
  const oldSteps=document.querySelector('#view-editor .editor-steps');
  if(oldSteps)oldSteps.hidden=true;
  ['title','date','number','workOrder','reportArea','author','pointWorkOrder','sector'].forEach(id=>$(id)?.addEventListener('input',refreshReportSummary));
  setReportExpanded(false);
 }
 function refreshReportSummary(){
  if(!reportToggle)return;
  reportToggle.textContent=reportExpanded?'− Ocultar dados complementares':'+ Dados complementares do relatório';
  refreshReportAreaPicker();refreshSectorPicker();refreshPointOs();refreshCompactPointArea();
 }
 function refreshCompactPointArea(){const general=$('reportArea').value.trim(),point=$('area');point.closest('label').classList.toggle('compact-point-area-hidden',Boolean(general)||!point.value.trim());}
 function setReportExpanded(open){
  if(!reportToggle)return;
  reportExpanded=Boolean(open);
  reportFields.hidden=false;
  for(const node of reportSecondary)node.classList.toggle('compact-report-secondary-hidden',true);
  if(reportExtra)reportExtra.hidden=true;
  reportToggle.setAttribute('aria-expanded','false');
  refreshReportSummary();
 }
 document.getElementById('newReport')?.addEventListener('click',()=>setReportExpanded(false));
 document.getElementById('clear')?.addEventListener('click',()=>setReportExpanded(false));
 const compactMetaStyle=document.createElement('style');
 compactMetaStyle.textContent='#identification .compact-report-secondary-hidden,#identification .compact-area-source-hidden,#form .compact-point-os-hidden,#form .compact-point-os-toggle[hidden]{display:none!important}#identification #meta{gap:10px 12px}#identification #meta>label{min-width:0}#identification #meta input,#identification #meta select{min-height:44px;font-size:16px}#identification #wizardReportToggle{display:none!important}#form .compact-point-os-toggle{grid-column:1/-1;min-height:38px;font-size:12px;text-align:left}';
 compactMetaStyle.textContent+=' #form .compact-point-area-hidden,#form .compact-point-os-toggle{display:none!important} #form .corrective-tag-panel[hidden]{display:none!important} #form .corrective-tag-results{max-height:250px;overflow:auto} @media(max-width:750px){#identification{padding:13px}#identification #meta{gap:7px}#identification #meta input,#identification #meta select{padding:9px 10px;min-height:44px;margin-top:4px}#form .wizard-mode-bar{margin:7px 0}#form .quick-section-title{margin:6px 0 2px!important;padding:8px 10px!important}}';
 document.head.append(compactMetaStyle);

 function hasFilled(node){
  return [...node.querySelectorAll('input[id],select[id],textarea[id]')].some(input=>{
   if(input.readOnly&&input.id!=='analysisHistory')return false;
   const value=String(input.value||'').trim();
   return Boolean(value)&&!['A definir','Sem checklist','Não se aplica'].includes(value);
  });
 }
 function revealFilledOptions(){
  for(const [node,config] of group){
   if(config.optional&&hasFilled(node))expanded[config.step]=true;
  }
  if(document.getElementById('status')?.value==='Corrigido')expanded[3]=true;
 }
 function render(){
  refreshReportSummary();
  syncRoutineIdentification();
  showCorrectiveEquipment();
  const discard=$('deleteEditingPoint');
  if(discard)discard.textContent=routine?'Excluir ponto em edição / descartar novo ponto':editing===null?'Descartar novo ponto':'Excluir ponto';
  saveHint.hidden=routine||!quickMode;
  if(!saveHint.hidden){const count=missingFields().length;const message=count?`${count} ${count===1?'campo essencial pendente':'campos essenciais pendentes'}`:'Campos essenciais preenchidos. Confira antes de salvar.';if(saveHint.textContent!==message)saveHint.textContent=message;}
  paintQuickExtras(!routine&&quickMode);
  form.dataset.newPoint=String(editing===null);paintQualityReview();paintFieldAid();paintEvidenceAid();paintScaleHistory();
  if(routine){showRoutineUI();return;}
  form.dataset.inspectionMode='corrective';$('problem').required=true;routinePanel.hidden=true;modeBar.hidden=false;$('routineMode').setAttribute('aria-pressed','false');$('correctiveMode').setAttribute('aria-pressed','true');
  form.dataset.fillMode=quickMode?'quick':'guided';
  if(editor)editor.dataset.fillMode=form.dataset.fillMode;
  for(const heading of quickHeadings)heading.hidden=!quickMode;
  wizard.hidden=quickMode;
  footer.hidden=quickMode;
  modeBar.querySelector('#wizardQuickMode').setAttribute('aria-pressed',String(quickMode));
  modeBar.querySelector('#wizardGuidedMode').setAttribute('aria-pressed',String(!quickMode));
  if(quickMode){
   for(const node of group.keys())node.dataset.wizardHidden='false';
   more.hidden=true;
   return;
  }
  for(const [node,config] of group){
   node.dataset.wizardHidden=String(config.step!==current||(config.optional&&!expanded[current]));
  }
  wizard.querySelector('progress').value=current+1;
  wizard.querySelector('progress').setAttribute('aria-valuetext','Etapa '+(current+1)+' de '+steps.length+': '+steps[current].title);
  wizard.querySelector('#wizardCounter').textContent='Etapa '+(current+1)+' de '+steps.length;
  wizard.querySelector('#wizardTitle').textContent=steps[current].title;
  wizard.querySelector('#wizardQuestion').textContent=steps[current].question;
  wizard.querySelector('#wizardCaption').textContent=steps[current].hint;
  const pending=missingFields();
  const stagePending=pending.filter(item=>item.index===current).length;
  // Evita mensagens repetidas: o atalho aparece apenas quando há pendências.
  wizard.querySelector('.wizard-pending').hidden=!pending.length;
  wizard.querySelector('#wizardPendingCount').textContent=pending.length
   ?pending.length+' campo(s) essencial(is) pendente(s)':'Campos essenciais preenchidos';
  wizard.querySelector('#wizardGoPending').hidden=!pending.length;
  wizard.querySelector('#wizardGoPending').textContent=stagePending
   ?'Preencher próximo campo desta etapa':'Ir para próxima etapa pendente';
  stepButtons.forEach((button,i)=>{
   const ready=stageReady(i);
   const count=pending.filter(item=>item.index===i).length;
   button.textContent=(i+1)+'. '+steps[i].title+(count?' · '+count+' pendente(s)':ready===true?' ✓':'');
   button.setAttribute('aria-label','Abrir etapa '+(i+1)+': '+steps[i].title+(count?', '+count+' campos essenciais pendentes':ready===true?', campos essenciais preenchidos':''));
   if(i===current)button.setAttribute('aria-current','step');
   else button.removeAttribute('aria-current');
  });
  const hasOptions=[...group.values()].some(config=>config.step===current&&config.optional);
  more.hidden=!hasOptions;
  more.setAttribute('aria-expanded',String(expanded[current]));
  more.textContent=(expanded[current]?'− Ocultar':'＋ Mostrar')+' campos adicionais';
  more.title=steps[current].more;
  back.disabled=current===0;
  next.textContent=current===steps.length-2?'Ir para fotos':'Avançar';
  next.hidden=current===steps.length-1;
  footer.querySelector('#wizardHint').textContent=current===steps.length-1
   ?'Confira as fotos e toque em Adicionar ao relatório ou Salvar alteração.'
   :'Rascunho mantido ao avançar ou voltar.';
 }
 function setStep(index,scroll=false){
  current=Math.max(0,Math.min(steps.length-1,index));
  render();
  if(scroll){
   if(quickMode)return;
   wizard.querySelector('#wizardTitle').focus({preventScroll:true});
   wizard.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
  }
 }
 function openField(id,index){
  if(id==='area'&&!$('area').value.trim()&&!$('reportArea').value.trim()){reportAreaPicker?.scrollIntoView({block:'center'});reportAreaPicker?.focus();notify('Selecione a área da vistoria.');return;}
  expanded[index]=true;
  setStep(index,true);
  const input=document.getElementById(id);
  const details=input?.closest('details');
  if(details)details.open=true;
  if(quickMode&&input)input.scrollIntoView({block:'center'});
  if(input)input.focus({preventScroll:true});
  if(typeof notify==='function')notify('Preencha: '+(input?.closest('label')?.textContent||id).trim().slice(0,90));
 }
 function validate(index){
  const required=requiredFields(index);
  for(const id of required){
   const input=document.getElementById(id);
   if(input&&!String(input.value||'').trim()){
    input.setAttribute('aria-invalid','true');
    openField(id,index);
    return false;
   }
  }
  return true;
 }
 wizard.querySelector('#wizardGoPending').addEventListener('click',()=>{
  const pending=missingFields();
  if(!pending.length)return;
  const target=pending.find(item=>item.index>=current)||pending[0];
  openField(target.id,target.index);
 });
 back.addEventListener('click',()=>setStep(current-1,true));
 next.addEventListener('click',()=>{if(validate(current))setStep(current+1,true)});
 more.addEventListener('click',()=>{expanded[current]=!expanded[current];render()});
 // Valida novas escolhas antes de salvar; mantém a edição histórica sem reclassificar TAGs antigas.
 form.addEventListener('submit',function validateInspectionChoices(event){
  const stop=(message,field)=>{event.preventDefault();event.stopImmediatePropagation();notify(message);field?.scrollIntoView({block:'center'});field?.focus();};
  if(routine){
   if(!statusChoice.value){stop('Selecione a situação da rotina (executada, pendente ou não executada).',statusChoice);return;}
   if(statusChoice.value==='Não executado'&&!routineObservation.value.trim()){stop('Informe a justificativa da rotina não executada.',routineObservation);return;}
  }else if(editing===null&&$('status').value==='Sem pendência'&&['Necessita correção','Requer avaliação'].includes($('condition').value)){
   stop('A condição informada exige acompanhamento ou correção. Confira a situação.',$('status'));return;
  }
  if(editing!==null&&normalizeTag(records[editing]?.tag)===normalizeTag($('tag').value))return;
  const known=[...routineCatalog,...correctiveCatalog].filter(row=>normalizeTag(row.tag)===normalizeTag($('tag').value));
  if(known.length&&$('reportArea').value.trim()&&!known.some(scopedEquipment)){
   stop('Esta TAG está cadastrada em outra área. Confira a área ou escolha uma TAG vinculada.',$('reportArea'));return;
  }
 },true);
 form.addEventListener('submit',event=>{
  if(routine&&profileSelect.value===cfProfile&&!cfPairSaving&&!cfSecond.hidden){event.preventDefault();event.stopImmediatePropagation();$('cfPairSave').scrollIntoView({block:'center'});notify('Preencha a segunda balança e use Salvar as duas balanças CF.');return;}
  if(routine){
   if(!$('area').value.trim()&&!$('reportArea').value.trim()){event.preventDefault();event.stopImmediatePropagation();reportAreaPicker?.scrollIntoView({block:'center'});reportAreaPicker?.focus();notify('Selecione a área da vistoria.');return;}
   if(!$('tag').value.trim()||!$('area').value.trim()){event.preventDefault();event.stopImmediatePropagation();routineManual=true;showRoutineUI();notify('Selecione um equipamento cadastrado ou informe TAG e área.');return;}
   if(profileSelect.value.startsWith('Balança')&&scaleError.value.trim()&&!/^[+-]?\d+(?:[,.]\d+)?$/.test(scaleError.value.trim())){event.preventDefault();event.stopImmediatePropagation();notify('Informe o erro percentual como número, por exemplo -0,0259.');scaleError.focus();return;}
   if(statusChoice.value==='Não executado'&&typeof editing!=='undefined'&&editing===null&&access.value!=='blocked'&&!routineObservation.value.trim()){event.preventDefault();event.stopImmediatePropagation();notify('Informe o motivo da não execução. Se a inspeção foi parcial, selecione Pendente.');routineObservation.focus();return;}
   if(access.value==='blocked'&&!routineObservation.value.trim()){event.preventDefault();event.stopImmediatePropagation();notify('Informe o motivo da inspeção não realizada.');routineObservation.focus();return;}
   if(access.value!=='blocked'&&profileSelect.value.startsWith('Balança')&&Object.entries(readScaleDetails()).some(([key,v])=>!['name','model','activity'].includes(key)&&v!==''&&!Number.isFinite(decimal(v)))){event.preventDefault();event.stopImmediatePropagation();notify('Confira os valores de zero e escala: use números sem separador de milhar.');return;}
   if(editing===null&&access.value!=='blocked'&&profileSelect.value.startsWith('Balança')&&!scaleState().valid){event.preventDefault();event.stopImmediatePropagation();notify('Confira os valores de referência, indicação, erro e limite. O padrão deve ser positivo.');return;}
   // Uma inspeção parcial, inclusive sem itens verificados, pode ser registrada como pendente.
   // Salvar é independente de encerrar: preservar o checklist, fotos e observações.
   updateRoutineFields();
   if(editing===null&&['Sem pendência','Corrigido'].includes(statusChoice.value)&&$('status').value==='Pendente'){
    statusChoice.value='Pendente';updateRoutineFields();
   }
   return;
  }
  if(!quickMode&&current<steps.length-1){
   event.preventDefault();event.stopImmediatePropagation();
   if(validate(current))setStep(current+1,true);
   return;
  }
  for(let step=0;step<steps.length-1;step++){
   if(!validate(step)){event.preventDefault();event.stopImmediatePropagation();return}
  }
  if(editing===null&&['Necessita correção','Requer avaliação'].includes($('condition').value)&&$('status').value==='Sem pendência'&&!confirm('A condição selecionada exige avaliação/correção, mas a situação está sem pendência. Confirma que não existe ação em aberto?')){
   event.preventDefault();event.stopImmediatePropagation();openField('status',1);
  }
 },true);
 form.addEventListener('input',event=>{
  if(event.target.matches('input,textarea,select')){
   if(String(event.target.value||'').trim())event.target.removeAttribute('aria-invalid');
   render();
  }
 });
 form.addEventListener('change',event=>{
  if(event.target.matches('input,textarea,select')){
   if(String(event.target.value||'').trim())event.target.removeAttribute('aria-invalid');
   render();
  }
 });
 form.addEventListener('invalid',event=>{
  if(event.target===$('area')&&!$('reportArea').value.trim()){event.preventDefault();reportAreaPicker?.scrollIntoView({block:'center'});reportAreaPicker?.focus();notify('Selecione a área da vistoria.');return;}
  if(reportFields?.contains(event.target)||reportExtra?.contains(event.target)){
   setReportExpanded(true);
   return;
  }
  if(routine){routineManual=true;showRoutineUI();return;}
  const first=[...form.elements].find(el=>el.willValidate&&el.validity&&!el.validity.valid);
  if(event.target!==first)return;
  const holder=[...group.keys()].find(node=>node.contains(event.target));
  const stage=holder?group.get(holder).step:0;
  expanded[stage]=true;
  setStep(stage,true);
 },true);
 document.getElementById('status')?.addEventListener('change',()=>{
  if(document.getElementById('status').value==='Corrigido')expanded[3]=true;
  render();
 });

 // A área geral é um valor inicial, não substitui a localização técnica já registrada.
 let inheritedArea='';
 function inheritedPointArea(current,previous,general,isEditing){
  if(isEditing)return current;
  return !String(current||'').trim()||current===previous?String(general||'').trim():current;
 }
 function applyReportArea(){
  const field=$('area'),general=$('reportArea').value.trim(),old=field.value;
  const next=inheritedPointArea(old,inheritedArea,general,editing!==null);
  if(editing===null&&(!old.trim()||old===inheritedArea)){field.value=next;inheritedArea=next;}
  refreshCompactPointArea();if(routine)refreshEquipmentChoice();correctiveTagUI?.refresh?.();
 }
 window.VistoriaAreaDefault={
  isInherited:()=>editing===null&&!!inheritedArea&&$('area').value===inheritedArea,
   matchesEquipment:scopedEquipment,
  markSpecific:()=>{inheritedArea='';if(routine)refreshEquipmentChoice();}
 };
 $('reportArea').addEventListener('change',()=>{applyReportArea();save();});
 $('area').addEventListener('input',()=>{inheritedArea='';});
 const oldBlankReport=blankReport;
 blankReport=function(){const result=oldBlankReport.apply(this,arguments);$('author').value=window.VistoriaGoogleDrive?.currentTechnician?.()||'';$('sector').value=preferredSector();$('company').value='CMOC Brasil — Unidade Nióbio Planta';$('watermark').value='';$('reportArea').value=inspectionAreaDefault(window.VistoriaGoogleDrive?.currentInspectionAreas?.(),areaCanonical);reportAreaManual=false;pointOsManual=false;setReportExpanded(false);inheritedArea='';$('area').value='';applyReportArea();refreshReportSummary();if(routine)refreshEquipmentChoice();return result;};
 const oldReset=reset;
 reset=function(){const keep=routine;const result=oldReset.apply(this,arguments);quickExtrasOpen=false;if(!cfPairSaving){cfPhotos=[];cfPrefillKey='';cfAutoValues.clear();cfPaintPhotos();cfSecondProgress();}pointOsManual=false;weeklyCatalogTag='';setTagMenu(false);routine=false;routineObservation.value='';routineManual=false;legacyRoutineLabels=null;profileSelect.value='Geral';resetRoutineExtras();expanded.fill(false);if(keep){routine=true;typeField.value='Rotina';drawRoutine();refreshEquipmentChoice();}form.querySelectorAll('[aria-invalid="true"]').forEach(el=>el.removeAttribute('aria-invalid'));inheritedArea='';applyReportArea();setStep(0);return result};
 const oldFill=fill;
 fill=function(){const result=oldFill.apply(this,arguments);quickExtrasOpen=false;if(typeof correctiveTagUI!=='undefined'&&correctiveTagUI)correctiveTagUI.historyHint.hidden=true;reportAreaManual=false;pointOsManual=false;inheritedArea='';if(editing===null&&$('area').value.trim()===$('reportArea').value.trim())inheritedArea=$('area').value;applyReportArea();switchInspectionMode(typeField.value==='Rotina',{restore:true});form.querySelectorAll('[aria-invalid="true"]').forEach(el=>el.removeAttribute('aria-invalid'));expanded.fill(false);revealFilledOptions();setStep(0);setReportExpanded(false);return result};
 const fillWithView=fill;
 fill=function(document){
  const source=document?structuredClone(document):null;
  const result=fillWithView.apply(this,arguments);
  if(source){delete source.reportId;window.VistoriaEditorView?.remember?.(activeReportId,source,data());}
  return result;
 };
 document.getElementById('savedPointPicker')?.addEventListener('vistoria-saved-point-opened',()=>{
  if(correctiveTagUI)correctiveTagUI.historyHint.hidden=true;
  switchInspectionMode(typeField.value==='Rotina',{restore:true});revealFilledOptions();setStep(0);
 });
 document.getElementById('entries')?.addEventListener('click',event=>{
  const action=event.target.closest('[data-edit],[data-duplicate-item]');
  if(action){
   const index=action.dataset.edit===undefined?null:Number(action.dataset.edit);
   const ticket=index===null?null:window.VistoriaEditorView?.beginPoint?.();
   queueMicrotask(()=>{
    switchInspectionMode(typeField.value==='Rotina',{restore:true});expanded.fill(false);
    revealFilledOptions();
    setStep(0);
    if(ticket)window.VistoriaEditorView?.finishPoint?.(ticket,index);
   });
  }
 },true);
 if(quickMode&&analysis&&!document.getElementById('analysisDraft')?.value.trim())analysis.open=false;
 window.VistoriaScaleChecklist={current(){if(!routine||!profileSelect.value.startsWith('Balança')||access.value==='blocked')throw Error('Selecione uma balança disponível na vistoria de rotina.');updateRoutineFields();if(!scaleState().valid)throw Error('Confira peso padrão, indicação, erro e limite.');const details=readScaleDetails();if(Object.entries(details).some(([k,v])=>!['name','model','activity'].includes(k)&&v!==''&&!Number.isFinite(decimal(v))))throw Error('Confira as constantes e indicações de zero.');return {meta:Object.fromEntries(metaKeys.map(k=>[k,$(k).value])),point:{...Object.fromEntries(itemKeys.map(k=>[k,$(k).value])),photos:structuredClone(photos)},editing};}};
 installCorrectiveEquipment();
 installCorrectiveTag();
 correctiveTagUI?.historyHint.after(fieldAid);
 installPolish();
 document.addEventListener('vistoria-history-refreshed',paintFieldAid);
 $('thumbs')?.addEventListener('input',()=>{paintEvidenceAid();paintQualityReview()});
 style.textContent+='\n#form .field-aid{grid-column:1/-1}#form .field-aid-entry{border-top:1px solid #e5ddec;margin-top:8px;padding:8px 0;overflow-wrap:anywhere}#form .field-aid-entry button{margin:4px}#form .point-quality-review progress{width:100%;accent-color:#513275}#form .point-quality-review li{font-size:13px;line-height:1.5;margin:5px 0}#form[data-new-point=false] .polish-field{display:none!important}#form .polish-field{font-size:12px;min-height:44px;margin:4px 0}#form .evidence-comparison{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}#form .evidence-comparison img{width:100%;max-height:240px;object-fit:contain}#form .evidence-comparison select{min-width:0;width:100%}';
 const qualityPlaceholders={problem:'Descreva o defeito ou a condição observada, a localização e o teste ou valor, se disponível.',impact:'Ex.: perda de indicação confirmada ou possível impacto a avaliar.',action:'Próximo passo proposto. Não registre aqui intervenção já executada.',completionWork:'O que foi feito? Qual teste/resultado confirmou a correção, se verificado?',routineObservation:'Anormalidade, motivo de não execução ou próximo passo, se conhecido.'};
 for(const [id,hint] of Object.entries(qualityPlaceholders)){const el=$(id);if(el)el.placeholder=hint;}
 if(typeof MutationObserver==='function'){const thumbsNode=photo.querySelector('.thumbs');if(thumbsNode)new MutationObserver(()=>{paintQualityReview();paintEvidenceAid()}).observe(thumbsNode,{childList:true,subtree:true});}
 $('workOrder')?.addEventListener('input',paintQualityReview);
 style.textContent+='\n#form .point-quality-review{margin:10px 0;padding:12px;border:1px solid #e0d6ea;border-radius:12px;background:#faf7fc}#form .point-quality-review[hidden]{display:none!important}#form .point-quality-review summary{display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;font-size:14px;font-weight:700;color:#452665}#form .point-quality-review summary b{font-size:11px;padding:4px 7px;background:#ece5f5;border-radius:7px;white-space:nowrap}#form .point-quality-review[data-has-alerts=true] summary b{background:#fff1d7;color:#75521a}#form .point-quality-review p{font-size:12px;line-height:1.45;margin:8px 0}#form .point-quality-review [data-quality-list]{display:grid;gap:6px}#form .point-quality-review .quality-item{min-height:44px;text-align:left;white-space:normal;line-height:1.4;font-size:13px;padding:9px 10px;color:#4d365e;background:white;border:1px solid #e5ddec;box-shadow:none;margin:0}';
 style.textContent+="\n #form .corrective-equipment-picker[hidden]{display:none!important}\n #form[data-inspection-mode=\"corrective\"] .corrective-equipment-picker{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 14px;grid-column:1/-1}\n #form[data-inspection-mode=\"corrective\"] .corrective-equipment-picker label{margin:0;min-width:0}\n #form[data-inspection-mode=\"corrective\"] .corrective-equipment-picker p{grid-column:1/-1;margin:0;font-size:12px}\n #form[data-inspection-mode=\"corrective\"] .corrective-equipment-manual[data-manual=\"false\"]{display:none!important}\n #form[data-inspection-mode=\"corrective\"] .corrective-equipment-manual[data-manual=\"true\"]{grid-column:1/-1}\n #form[data-inspection-mode=\"corrective\"] .corrective-equipment-picker select{min-height:44px}\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields{gap:9px 12px}\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#area),#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#pointWorkOrder){grid-column:span 3}\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"] .quick-section-title{background:#f3eef9;border:0;border-radius:8px;padding:10px 12px;margin:12px 0 3px;font-size:15px}\n #form[data-inspection-mode=\"corrective\"] textarea{min-height:110px;resize:vertical;line-height:1.5}\n #form[data-inspection-mode=\"corrective\"] #problem,#form[data-inspection-mode=\"corrective\"] #action,#form[data-inspection-mode=\"corrective\"] #completionWork,#form[data-inspection-mode=\"corrective\"] #analysisDraft{min-height:145px}\n #form[data-inspection-mode=\"corrective\"] .tag-fill{min-height:42px}\n #form[data-inspection-mode=\"corrective\"] .photo .filebtn{min-height:44px;display:inline-flex;align-items:center;justify-content:center}\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.quick-save-row{flex-wrap:wrap}\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.quick-save-row #submit{flex:1 0 100%;min-height:48px}\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.quick-save-row #deleteEditingPoint{flex:1 0 100%;background:transparent;color:#9c3729;border:0;min-height:40px;font-size:12px}\n @media(max-width:750px){#form[data-inspection-mode=\"corrective\"] .corrective-equipment-picker{grid-template-columns:minmax(0,1fr)}#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#area),#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#pointWorkOrder){grid-column:1/-1}}\n ";
 style.textContent+="\n #form .corrective-tag-panel[hidden],#form #correctiveTagResults[hidden]{display:none!important}\n #form[data-inspection-mode=\"corrective\"] .corrective-tag-legacy{display:none!important}\n #form[data-inspection-mode=\"corrective\"] .corrective-tag-label{grid-column:1/-1;background:#edf5ff;border:1px solid #4385d4;border-radius:10px;padding:12px;color:#174b92;font-weight:750}\n #form[data-inspection-mode=\"corrective\"] .corrective-tag-label input{background:white;margin-top:6px}\n #form .corrective-tag-panel{grid-column:1/-1;min-width:0}\n #form .corrective-tag-actions{display:flex;gap:8px;flex-wrap:wrap}\n #form .corrective-tag-actions button{flex:1 1 160px;min-height:44px}\n #form .corrective-tag-panel p{font-size:12px;margin:7px 0}\n #form #correctiveTagResults{border:1px solid #d9e2f0;border-radius:10px;padding:10px;margin-top:8px;background:white}\n #form .corrective-tag-results{max-height:260px;overflow:auto;display:grid;gap:5px;margin-top:8px}\n #form .corrective-tag-results button{display:flex;flex-direction:column;align-items:flex-start;gap:4px;text-align:left;min-height:48px;white-space:normal}\n #form .corrective-tag-results small{font-size:12px;font-weight:400}\n ";
 style.textContent+="\n/* Formulário corretivo de campo: mantém os controles e eventos originais. */\n#form[data-inspection-mode=\"corrective\"]{min-width:0}\n#form .inspection-type-bar,#form .corrective-fill-bar{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;padding:4px;margin:8px 0;background:#eee9f4;border-radius:12px}\n#form .inspection-type-bar button,#form .corrective-fill-bar button{min-width:0;min-height:44px;padding:7px 8px;font-size:14px;line-height:1.25;border:0;border-radius:9px;box-shadow:none;background:transparent;color:#514461}\n#form .inspection-type-bar button[aria-pressed=\"true\"],#form .corrective-fill-bar button[aria-pressed=\"true\"]{background:#351463;color:white}\n#form .corrective-fill-bar{grid-template-columns:minmax(0,1.25fr) repeat(2,minmax(0,1fr));align-items:center;background:transparent;padding:0;margin:8px 0 12px}\n#form .corrective-fill-bar:before{content:'Preenchimento';font-size:12px;font-weight:650;color:#514461}\n#form .corrective-fill-bar button{background:#f0ebf6;border:1px solid #e2d9ed;font-size:13px}\n#form .corrective-fill-bar button[aria-pressed=\"true\"]{background:#351463;border-color:#351463;color:white}\n#form[data-inspection-mode=\"corrective\"]>.fields{gap:9px 10px;min-width:0}\n#form[data-inspection-mode=\"corrective\"] .quick-section-title{display:block;background:#f3eef9;border:1px solid #e8e0f1;border-radius:10px;padding:9px 11px;font-size:14px;line-height:1.35;margin:12px 0 3px}\n#form[data-inspection-mode=\"corrective\"] .quick-section-title[hidden]{display:none!important}\n#form[data-inspection-mode=\"corrective\"] .corrective-tag-label{background:transparent;border:0;padding:0;border-radius:0;font-size:13px;color:#174b92}\n#form[data-inspection-mode=\"corrective\"] .corrective-tag-label input{margin-top:5px;border:1px solid #789ac5;background:#f4f9ff;min-height:46px;font-size:16px}\n#form[data-inspection-mode=\"corrective\"] .corrective-tag-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}\n#form[data-inspection-mode=\"corrective\"] .corrective-tag-actions button{min-width:0;min-height:44px;margin:0;padding:8px 6px;font-size:13px;line-height:1.25;border-radius:9px;white-space:normal}\n#form[data-inspection-mode=\"corrective\"] #correctiveTagNew{background:#fff;color:#351463;border:1px solid #ded4e9}\n#form[data-inspection-mode=\"corrective\"] .corrective-tag-panel p{font-size:12px;line-height:1.4;margin:5px 0 2px}\n#form[data-inspection-mode=\"corrective\"] .corrective-equipment-picker{gap:8px 10px}\n#form[data-inspection-mode=\"corrective\"] .corrective-equipment-picker p{font-size:12px;line-height:1.35}\n#form[data-inspection-mode=\"corrective\"] :is(input:not([type=\"checkbox\"]):not([type=\"radio\"]):not([type=\"file\"]):not([type=\"hidden\"]),select){min-width:0;max-width:100%;min-height:44px}\n#form[data-inspection-mode=\"corrective\"] :is(#problem,#impact,#action,#completionWork,#analysisDraft){min-height:140px;max-width:100%;resize:vertical;line-height:1.5}\n#form[data-inspection-mode=\"corrective\"] .photo{border:1px solid #e3ddeb;border-radius:12px;padding:12px;background:#faf8fd;margin-top:12px}\n#form[data-inspection-mode=\"corrective\"] .photo .actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}\n#form[data-inspection-mode=\"corrective\"] .photo .filebtn{min-width:0;min-height:46px;padding:9px 6px;white-space:normal;text-align:center;font-size:13px}\n#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.quick-save-row{position:static;bottom:auto;z-index:auto;margin:14px 0 0;padding:12px 0 0;box-shadow:none;display:flex;flex-wrap:wrap;gap:8px;border-radius:0}\n#form[data-inspection-mode=\"corrective\"]>.quick-save-row .corrective-save-hint{flex:1 0 100%;margin:0;font-size:12px;color:#64576f;line-height:1.4}\n#form[data-inspection-mode=\"corrective\"]>.quick-save-row .corrective-save-hint[hidden]{display:none!important}\n#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.quick-save-row #submit{min-height:48px;width:100%;min-width:0;border-radius:10px}\n#form[data-inspection-mode=\"corrective\"]>.quick-save-row #deleteEditingPoint{background:transparent;color:#a33e27;border:0;box-shadow:none;min-height:44px;font-size:13px;text-decoration:underline;text-underline-offset:3px}\n#form[data-inspection-mode=\"corrective\"] :is(button,input,select,textarea):focus-visible{outline:2px solid #6446a0;outline-offset:2px}\n#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>.corrective-tag-with-qr{grid-column:span 5!important;align-self:end}\n#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>.corrective-qr-button{grid-column:span 1;align-self:end;justify-self:stretch;width:100%;min-height:46px;padding:6px;font-size:0;line-height:1;border-radius:9px;background:#eee8f6;color:#351463}\n#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>.corrective-qr-button:before{content:'QR';font-size:13px;font-weight:750}\n#form[data-inspection-mode=\"corrective\"] #correctiveTagResults{padding:8px;min-width:0}\n#form[data-inspection-mode=\"corrective\"] .corrective-tag-results button{overflow-wrap:anywhere}\n@media screen and (max-width:750px){\n body:has(#view-editor:not([hidden]))>header{padding:8px 12px;gap:8px}\n body:has(#view-editor:not([hidden]))>header .brand{gap:8px;min-width:0}\n body:has(#view-editor:not([hidden]))>header .brand>img{width:44px!important;height:44px!important;flex:none}\n body:has(#view-editor:not([hidden]))>header .brand>div{min-width:0;padding-left:8px}\n body:has(#view-editor:not([hidden]))>header .brand h1{font-size:16px;line-height:1.2}\n body:has(#view-editor:not([hidden]))>header .brand small{font-size:8px;letter-spacing:.3px;line-height:1.2}\n #view-editor #form,#view-editor #identification,#form #vistoriaWizard,#form :is(input,textarea,select){scroll-margin-top:calc(var(--inspection-header-offset,0px) + 12px)}\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]{padding:12px}\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields{grid-template-columns:repeat(6,minmax(0,1fr));gap:9px 8px}\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#area),#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#pointWorkOrder),#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#owner),#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#deadline){grid-column:span 3!important}\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#condition),#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#priority),#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#status){grid-column:1/-1!important}\n #form[data-inspection-mode=\"corrective\"]>.fields>label{font-size:13px;line-height:1.35}\n #form[data-inspection-mode=\"corrective\"] :is(input:not([type=\"checkbox\"]):not([type=\"radio\"]):not([type=\"file\"]):not([type=\"hidden\"]),select,textarea){font-size:16px}\n}\n@media screen and (max-width:340px){\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#area),#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#pointWorkOrder),#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#owner),#form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>label:has(#deadline){grid-column:1/-1!important}\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>.corrective-tag-with-qr{grid-column:span 4!important}\n #form[data-inspection-mode=\"corrective\"][data-fill-mode=\"quick\"]>.fields>.corrective-qr-button{grid-column:span 2}\n}\n";
 const appHeader=document.querySelector('body>header');
 function measureInspectionHeader(){if(!appHeader)return;const position=getComputedStyle(appHeader).position;const height=['fixed','sticky'].includes(position)?Math.ceil(appHeader.getBoundingClientRect().height):0;document.documentElement.style.setProperty('--inspection-header-offset',height+'px');}
 if(appHeader&&typeof ResizeObserver==='function')new ResizeObserver(measureInspectionHeader).observe(appHeader);
 window.addEventListener('resize',measureInspectionHeader);measureInspectionHeader();
 render();
})();
