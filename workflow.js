(()=>{
 const normalize=s=>String(s||'').trim().toLocaleLowerCase('pt-BR');
 function newReference(){const stamp=($('date').value||today()).slice(0,4),seed=(activeReportId||newId()).replace(/-/g,'').toUpperCase();let length=12,ref;do{ref='RV-'+stamp+'-'+seed.slice(0,length);length+=2}while(historyItems.some(r=>r.id!==activeReportId&&r.document.meta.number===ref)&&length<=32);return ref}
 const numberHelp=document.createElement('small');numberHelp.className='muted';numberHelp.textContent='Referência gerada automaticamente ao preencher. Você pode editar.';$('number').after(numberHelp);
 const originalPersist=persistCurrent;persistCurrent=async function(recovery=null){if(recovery)return originalPersist(recovery);if(historyReady&&activeReportId&&!$('number').value.trim()&&hasContent(data())&&!window.VistoriaEditorView?.source?.(activeReportId,data())){$('number').value=newReference();$('number').dispatchEvent(new Event('change'))}return originalPersist()};
 const originalBlank=blankReport;blankReport=function(){originalBlank();$('number').value=newReference()};
 const plan=document.createElement('details');plan.className='card action-plan';plan.innerHTML='<summary>Plano de ação</summary><p class="muted">Pendências de todas as vistorias salvas neste aparelho, organizadas por prazo e prioridade. Cópias recuperadas aparecem como versões separadas.</p><div class="fields"><label>Responsável<input id="planOwner" placeholder="Nome ou equipe"></label><label>Prioridade<select id="planPriority"><option value="">Todas</option><option>Crítica</option><option>Alta</option><option>Média</option><option>Baixa</option><option>A definir</option></select></label><label>Prazo<select id="planDeadline"><option value="">Todos</option><option value="late">Vencidos</option><option value="today">Para hoje</option><option value="none">Sem prazo</option></select></label></div><p id="planCount" class="muted" aria-live="polite"></p><div id="planList"></div>';$('historyPanel').before(plan);
 const late=r=>r.deadline&&r.deadline<today();let actionRows=[];
 function refreshPlan(){const owner=normalize($('planOwner').value),priority=$('planPriority').value,deadline=$('planDeadline').value,rank={'Crítica':0,'Alta':1,'Média':2,'Baixa':3};actionRows=scopedRows().map(({r,i,id,doc})=>({record:r,index:i,id,ref:doc.meta.number||doc.meta.title})).filter(({record:r})=>['Pendente','Em acompanhamento'].includes(r.status)&&(!owner||normalize(r.owner||'A definir').includes(owner))&&(!priority||r.priority===priority)&&(!deadline||(deadline==='late'?late(r):deadline==='today'?r.deadline===today():!r.deadline))).sort((a,b)=>Number(!!late(b.record))-Number(!!late(a.record))||(rank[a.record.priority]??4)-(rank[b.record.priority]??4)||(a.record.deadline||'9999').localeCompare(b.record.deadline||'9999'));
 $('planCount').textContent=actionRows.length+' pendência(s) encontrada(s)';$('planList').innerHTML=actionRows.map(({record:r,ref},i)=>'<article class="entry"><div class="plan-title"><h3>'+esc(r.tag)+' · '+esc(r.area)+'</h3><span class="badge">'+esc(r.priority)+'</span></div><p>'+esc(r.problem)+'</p><p><b>Ação:</b> '+esc(r.action||'A definir')+'</p><p class="'+(late(r)?'deadline-alert':'muted')+'">'+esc(r.owner||'Responsável a definir')+' · '+(r.deadline?(late(r)?'Vencido: ':'Prazo: ')+esc(datefmt(r.deadline)):'Sem prazo')+'</p><p class="muted">'+esc(ref)+' · '+esc(r.status)+'</p><button type="button" class="secondary" data-plan-open="'+i+'">Abrir ponto para tratar</button></article>').join('')||'<p class="empty">Nenhuma pendência com estes filtros.</p>'}
 ['planOwner','planPriority','planDeadline'].forEach(id=>$(id).addEventListener('input',refreshPlan));plan.addEventListener('toggle',()=>{if(plan.open)refreshPlan()});
 $('planList').onclick=e=>{const i=e.target.dataset.planOpen;if(i===undefined)return;const target=actionRows[+i];if(!target)return;guarded(async()=>{await persistCurrent();const row=await requestResult(db.transaction('reports').objectStore('reports').get(target.id));if(!row)return notify('Esta vistoria não está mais no histórico.');reset();activeReportId=row.id;fill(row.document);await persistCurrent();document.querySelector('[data-view="review"]').click();const button=$('entries').querySelector('[data-edit="'+target.index+'"]');if(button)button.click()})};
 const search=document.createElement('div');search.className='report-search';search.innerHTML='<div class="report-filters"><p class="muted report-origin">Origem: <strong>Todas as vistorias</strong></p><label>Buscar ponto<input type="search" id="reportSearch" placeholder="TAG, OS, área ou descrição"></label><label>Situação<select id="reportStatusFilter"><option value="">Todos os pontos</option><option value="Pendente">Pendentes</option><option value="Em acompanhamento">Em acompanhamento</option><option value="finalizados">Finalizados</option></select></label></div><p id="reportSearchCount" class="muted" aria-live="polite"></p>';$('entries').before(search);
 function reportPointMatches(r,query,status){
  const normalized=String(query||'').trim().toLocaleLowerCase('pt-BR');
  const closed=['Corrigido','Sem pendência'].includes(r.status);
  const statusMatches=!status||(status==='finalizados'?closed:r.status===status);
  return statusMatches&&(!normalized||[r.tag,r.pointWorkOrder,r.area,r.equipment,r.problem,r.action].join(' ').toLocaleLowerCase('pt-BR').includes(normalized));
 }
 function reportPointDetails(r){
  return [['Condição',r.condition],['Diagnóstico / testes',r.analysisDraft],['Histórico de análise',r.analysisHistory],['Impacto',r.impact],['Ação recomendada / realizada',r.action],['Responsável',r.owner],['Prazo',r.deadline],['Serviço realizado',r.completionWork],['Data de conclusão',r.completionDate],['Concluído por',r.completionBy]].filter(([,v])=>String(v??'').trim());
 }
 let filterReportId, initialSelectionPending=true;
 let reportInlineReady=false,reportTab='points',reportCompact=true;
 const reportAreaOpen=new Map(),reportDetailOpen=new Set();
 const reportTabs=new Map(),reportPanels=new Map();
 const selectedPoints=new Set();
 const selectionBar=document.createElement('section');selectionBar.className='report-selection';
 selectionBar.innerHTML='<p id="pointSelectionCount" role="status"></p><button type="button" class="secondary" id="togglePointSelection" aria-haspopup="dialog">Selecionar pontos</button><input type="checkbox" id="onlySelectedPoints" checked hidden><button type="button" id="pdfSelectedPoints" disabled>Baixar PDF</button>';
 search.before(selectionBar);
 const selectionDialog=document.createElement('dialog');selectionDialog.id='reportSelectionDialog';selectionDialog.className='report-selection-dialog';selectionDialog.setAttribute('aria-labelledby','selectionDialogTitle');
 selectionDialog.innerHTML='<div class="selection-dialog-head"><h2 id="selectionDialogTitle">Selecionar pontos</h2><button type="button" class="secondary" id="closePointSelection" aria-label="Fechar seleção">Fechar</button></div><div id="selectionDialogFilters"></div><div class="actions" id="selectionTools"><button type="button" class="secondary" id="selectVisiblePoints">Selecionar visíveis</button><button type="button" class="secondary" id="clearPointSelection">Limpar seleção</button></div><div id="selectionDialogList"></div><div class="selection-dialog-footer"><span id="selectionDialogCount" role="status"></span><button type="button" id="confirmPointSelection">Concluir seleção</button></div>';
 document.body.append(selectionDialog);$('selectionDialogFilters').append(search);
 const dock=document.createElement('div');dock.className='report-export-dock';dock.append($('pdfSelectedPoints'));$('view-review').insertBefore(dock,$('entries').closest('.card'));
 const emptySelection=document.createElement('p');emptySelection.className='report-empty-selection';emptySelection.textContent='Escolha os pontos para montar a prévia.';$('entries').before(emptySelection);
 const pointKey=(reportId,pointId)=>JSON.stringify([reportId,pointId]);
 const currentKey=r=>pointKey(activeReportId,r.pointId);
 function scopedRows(){
  const active=data(), result=[];
  const add=(id,source)=>{
   // Registros antigos ainda não abertos podem não ter pointId. Normaliza somente
   // uma cópia de leitura, sem escrever no histórico ou alterar a sincronização.
   const points=source.records||[], used=new Set();
   const normalized=points.map((r,i)=>{
    if(!r||typeof r!=='object')return r;
    let key=typeof r.pointId==='string'&&r.pointId.trim()?r.pointId:'';
    if(!key||used.has(key)){
     key='legacy:'+String(id||'unknown')+':'+(i+1);
     while(used.has(key))key+=':legacy';
    }
    used.add(key);
    return key===r.pointId?r:{...r,pointId:key};
   });
   const doc={...source,records:normalized};
   for(const [i,r] of normalized.entries())if(r?.pointId)result.push({r,i,id,doc,key:pointKey(id,r.pointId)});
  };
  add(activeReportId,active);
  for(const row of historyItems)if(row.id!==activeReportId&&row.document)add(row.id,row.document);
  return result;
 }
 window.VistoriaAllReportRows=scopedRows;
 function selectedRows(){return scopedRows().filter(row=>selectedPoints.has(row.key))}
 window.VistoriaReportSelection=()=>selectedRows().map(({r})=>r);
 window.VistoriaSelectedReportRows=selectedRows;
 function selectedSnapshots(){
  const groups=new Map();
  for(const row of selectedRows()){
   if(!groups.has(row.id))groups.set(row.id,{doc:row.doc,ids:new Set()});
   groups.get(row.id).ids.add(row.r.pointId);
  }
  return [...groups.values()].map(({doc,ids})=>selectedReportSnapshot(doc,ids)).filter(Boolean);
 }
 const otherPreview=document.createElement('div');
 otherPreview.id='otherSelectedPoints';
 $('entries').after(otherPreview);
 function renderSelectedPreview(){
  // O estado vazio do editor não representa o consolidado de todas as vistorias.
  for(const placeholder of $('entries').querySelectorAll(':scope > .empty'))placeholder.hidden=true;
  $('entries').querySelectorAll('.entry').forEach((entry,i)=>{
   const r=records[i];entry.hidden=!r||!selectedPoints.has(currentKey(r));
  });
  otherPreview.replaceChildren();
  for(const row of selectedRows().filter(row=>row.id!==activeReportId)){
   const {r,doc,i}=row, article=document.createElement('article');article.className='entry';
   const h=document.createElement('h3');h.textContent='Ponto '+String(i+1).padStart(2,'0')+' · '+(r.tag||'TAG não informada');article.append(h);
   const source=document.createElement('p');source.className='muted';source.textContent=[doc.meta?.number,doc.meta?.workOrder?'OS '+doc.meta.workOrder:'',r.area,r.status,r.priority].filter(Boolean).join(' · ');article.append(source);
   const problem=document.createElement('p');problem.textContent=r.problem||'Sem descrição';article.append(problem);
   for(const [label,value] of reportPointDetails(r)){const p=document.createElement('p');p.textContent=label+': '+value;article.append(p)}
   if(r.photos?.length){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent='Ver fotos / comparar';b.onclick=()=>openPhotos(r.photos,r.tag);article.append(b)}
   otherPreview.append(article);
  }
  emptySelection.hidden=selectedPoints.size>0;
  $('makeSummary').disabled=!selectedPoints.size;
 }
 function selectedReportSnapshot(doc,ids){
  const indices=doc.records.map((r,i)=>ids.has(r.pointId)?i:-1).filter(i=>i>=0);
  if(!indices.length)return null;
  const snapshot=structuredClone({...doc,records:indices.map(i=>doc.records[i])});
  delete snapshot.pending;
  delete snapshot.exportPointNumber;
  snapshot.exportPointNumbers=indices.map(i=>i+1);
  snapshot.meta.sourcePdf='';snapshot.meta.sourcePdfName='';
  if(indices.length!==doc.records.length)snapshot.meta.conclusion='';
  snapshot.meta.title=(snapshot.meta.title||'Relatório de vistoria técnica')+' — '+indices.length+' ponto(s) selecionado(s)';
  return snapshot;
 }
 function initialPointSelection(points,ids,pending){
  if(!pending||!points.length)return pending;
  if(points.length===1){if(!points[0].pointId)return true;ids.add(points[0].pointId)}
  return false;
 }
 function updatePointSelection(){
  const rows=scopedRows();
  const available=new Set(rows.map(row=>row.key));
  for(const id of selectedPoints)if(!available.has(id))selectedPoints.delete(id);
  if(initialSelectionPending&&rows.length){if(rows.length===1&&!$('reportStatusFilter').value)selectedPoints.add(rows[0].key);initialSelectionPending=false}
  $('pointSelectionCount').textContent=selectedPoints.size+' / '+rows.length+' '+(rows.length===1?'ponto':'pontos');
  const dockCount=$('reportDockCount');if(dockCount){const chosen=rows.filter(row=>selectedPoints.has(row.key));dockCount.textContent=chosen.length+' de '+rows.length+' pontos selecionados · '+chosen.reduce((sum,row)=>sum+(Array.isArray(row.r.photos)?row.r.photos.length:0),0)+' fotos';}
  $('selectionDialogCount').textContent=selectedPoints.size+' selecionado(s)';
  $('togglePointSelection').textContent=selectedPoints.size?'Alterar seleção':'Selecionar pontos';
  $('clearPointSelection').disabled=!selectedPoints.size;
  $('pdfSelectedPoints').disabled=!selectedPoints.size;const previewControl=$('previewSelectedPdf');if(previewControl)previewControl.disabled=!selectedPoints.size;
  $('entries').querySelectorAll('.entry').forEach((entry,i)=>{
   const r=records[i];if(!r)return;
   let input=entry.querySelector('[data-select-point]');
   if(!input){const label=document.createElement('label');label.className='report-selection-check';input=document.createElement('input');input.type='checkbox';label.append(input,document.createTextNode(' Incluir no relatório selecionado'));entry.prepend(label)}
   input.dataset.selectPoint=r.pointId?currentKey(r):'';input.disabled=!r.pointId;
   input.checked=!!r.pointId&&selectedPoints.has(currentKey(r));
   input.setAttribute('aria-label','Selecionar ponto '+(i+1)+' '+(r.tag||''));
  });
 }
 function selectOpenedReportPoints(rows,reportId,selection){
  selection.clear();
  for(const row of rows)if(row.id===reportId)selection.add(row.key);
 }
 function selectOpenedReport(reportId){
  if(reportId!==activeReportId)return;
  filterReportId=reportId;initialSelectionPending=false;
  $('onlySelectedPoints').checked=true;$('reportSearch').value='';$('reportStatusFilter').value='';
  if(selectionDialog.open)selectionDialog.close();
  selectOpenedReportPoints(scopedRows(),reportId,selectedPoints);
  invalidateSummary();filterReport();
 }
 document.addEventListener('vistoria-review-opened',event=>selectOpenedReport(event.detail?.reportId));
 function filterReport(){
  if(filterReportId!==activeReportId){filterReportId=activeReportId;selectedPoints.clear();initialSelectionPending=true;invalidateSummary();$('onlySelectedPoints').checked=true;$('reportSearch').value='';$('reportStatusFilter').value='';if(selectionDialog.open)selectionDialog.close()}
  updatePointSelection();
  renderSelectedPreview();
  const total=scopedRows().length;
  emptySelection.textContent=total?'Escolha os pontos para montar a prévia.':'Nenhum ponto disponível neste escopo.';
  $('togglePointSelection').disabled=false;
  if(selectionDialog.open||reportInlineReady&&reportTab==='points')renderSelectionDialog();
 }
 function selectableRows(){
  const q=$('reportSearch').value,status=$('reportStatusFilter').value;
  return scopedRows().filter(({r,doc})=>reportPointMatches({...r,area:[r.area,doc.meta?.reportArea,vistoriaCanonicalAreaName(doc.meta?.reportArea||r.area)].filter(Boolean).join(' '),pointWorkOrder:[r.pointWorkOrder,doc.meta?.workOrder,doc.meta?.number].filter(Boolean).join(' ')},q,status));
 }
 function reportAreaGroups(rows,canonical=vistoriaCanonicalAreaName){
  const grouped=new Map();
  // Mesmo catálogo e aliases da tela Início: agrupar apenas a visualização, sem regravar OS/pontos.
  for(const row of rows){
   const area=canonical(row.doc?.meta?.reportArea)||canonical(row.r?.area)||'Sem área';
   const key=area.toLocaleLowerCase('pt-BR');
   if(!grouped.has(key))grouped.set(key,{area,rows:[]});
   grouped.get(key).rows.push(row);
  }
  return [...grouped.values()].map(g=>[g.area,g.rows]).sort(([a],[b])=>a.localeCompare(b,'pt-BR',{numeric:true}));
 }
 function setReportTab(tab){
  if(!reportPanels.has(tab))return;
  reportTab=tab;
  for(const [key,panel] of reportPanels){panel.hidden=key!==tab;reportTabs.get(key).setAttribute('aria-pressed',String(key===tab));}
  if(tab==='points')renderSelectionDialog();
  if(tab==='preview')renderSelectedPreview();
 }
 function renderSelectionDialog(){
  const rows=selectableRows(),list=$('selectionDialogList');
  const active=document.activeElement,focusKey=active?.dataset?.dialogPoint;
  list.replaceChildren();
  if(reportInlineReady){
   const searching=Boolean($('reportSearch').value.trim()||$('reportStatusFilter').value);
   for(const [area,groupRows] of reportAreaGroups(rows)){
    const card=document.createElement('section');card.className='report-area-card';
    const header=document.createElement('div');header.className='report-area-heading';
    const mark=document.createElement('input');mark.type='checkbox';mark.checked=groupRows.every(row=>selectedPoints.has(row.key));mark.indeterminate=!mark.checked&&groupRows.some(row=>selectedPoints.has(row.key));mark.setAttribute('aria-label','Selecionar pontos visíveis de '+area);
    mark.onchange=()=>{initialSelectionPending=false;for(const row of groupRows){if(mark.checked)selectedPoints.add(row.key);else selectedPoints.delete(row.key);}invalidateSummary();filterReport();};
    const toggle=document.createElement('button');toggle.type='button';toggle.className='secondary report-area-toggle';
    const title=document.createElement('strong');title.textContent=area;
    const summary=document.createElement('small');summary.textContent=groupRows.length+' visível(is) · '+groupRows.filter(row=>selectedPoints.has(row.key)).length+' selecionado(s)';
    toggle.append(title,summary);
    const content=document.createElement('div');content.className='report-area-content';
    const open=reportAreaOpen.has(area)?reportAreaOpen.get(area):searching;content.hidden=!open;toggle.setAttribute('aria-expanded',String(open));
    toggle.onclick=()=>{reportAreaOpen.set(area,content.hidden);content.hidden=!content.hidden;toggle.setAttribute('aria-expanded',String(!content.hidden));};
    header.append(mark,toggle);card.append(header,content);
    for(const {r,i,doc,key} of groupRows){
     const item=document.createElement('article');item.className='report-compact-point';
     const label=document.createElement('label');label.className='selection-dialog-row';
     const input=document.createElement('input');input.type='checkbox';input.dataset.dialogPoint=key;input.checked=selectedPoints.has(key);input.setAttribute('aria-label','Selecionar '+(r.tag||'ponto '+(i+1)));
     const info=document.createElement('span'),name=document.createElement('strong');name.textContent=r.tag||'TAG não informada';
     const status=document.createElement('small');status.className='report-point-status';status.dataset.status=r.status||'';status.textContent=r.status||'Sem situação';
     const extra=document.createElement('small');extra.className='report-point-meta';extra.textContent=[r.equipment,r.pointWorkOrder||doc.meta?.workOrder?'OS '+(r.pointWorkOrder||doc.meta?.workOrder):'',doc.meta?.number].filter(Boolean).join(' · ');
     info.append(name,status,extra);label.append(input,info);
     const details=document.createElement('details');details.className='report-inline-detail';details.open=reportDetailOpen.has(key);
     const more=document.createElement('summary');more.textContent=(r.photos?.length||0)+' fotos · Detalhes';details.append(more);
     const fillDetails=()=>{if(details.children.length>1)return;const problem=document.createElement('p');problem.textContent=r.problem||'Sem descrição';details.append(problem);for(const [field,value] of reportPointDetails(r)){const p=document.createElement('p');p.textContent=field+': '+value;details.append(p);}if(r.photos?.length){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent='Ampliar / comparar fotos';b.onclick=()=>openPhotos(r.photos,r.tag);details.append(b);}};
     if(details.open)fillDetails();details.ontoggle=()=>{if(details.open){reportDetailOpen.add(key);fillDetails();}else reportDetailOpen.delete(key);};
     item.append(label,details);content.append(item);
    }
    list.append(card);
   }
  }else{
  for(const {r,i,doc,key} of rows){
   const label=document.createElement('label');label.className='selection-dialog-row';
   const input=document.createElement('input');input.type='checkbox';input.dataset.dialogPoint=key;input.checked=selectedPoints.has(key);
   const text=document.createElement('span');const title=document.createElement('strong');title.textContent='Ponto '+String(i+1).padStart(2,'0')+' · '+(r.tag||'TAG não informada');
   const info=document.createElement('small');info.textContent=[doc.meta?.number,doc.meta?.workOrder?'OS '+doc.meta.workOrder:'',r.area,r.equipment,r.status,r.priority].filter(Boolean).join(' · ');text.append(title,info);label.append(input,text);list.append(label);
  }
  }
  if(focusKey){const input=[...list.querySelectorAll('[data-dialog-point]')].find(el=>el.dataset.dialogPoint===focusKey);input?.focus({preventScroll:true});}
  $('reportSearchCount').textContent=rows.length+' de '+scopedRows().length+' pontos disponíveis';
  if(!rows.length){const message=document.createElement('p');message.className='muted';message.textContent='Nenhum ponto encontrado.';list.append(message)}
  const visibleSelected=rows.filter(row=>selectedPoints.has(row.key)).length;
  const outside=selectedPoints.size-visibleSelected;
  $('selectionDialogCount').textContent=selectedPoints.size+' selecionado(s)'+(outside?' · '+outside+' fora da busca atual':'');
  $('selectVisiblePoints').disabled=!rows.length;
 }

 function addReportDetails(){
  $('entries').querySelectorAll('.entry').forEach((entry,i)=>{
   const r=records[i],actions=entry.querySelector('.actions');if(!r||!actions||entry.querySelector('.report-point-details'))return;
   const rows=reportPointDetails(r);if(!rows.length)return;
   const details=document.createElement('details');details.className='report-point-details';
   const summary=document.createElement('summary');summary.textContent='Ver detalhes técnicos';details.append(summary);
   const dl=document.createElement('dl');
   for(const [label,value] of rows){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=String(value);dl.append(dt,dd)}
   details.append(dl);entry.insertBefore(details,actions);
  });
 }
 $('reportSearch').oninput=filterReport;
 function applyScopeOrStatus(){
  initialSelectionPending=false;
  // Filtros alteram somente a lista; não excluem pontos selecionados do PDF.
  filterReport();
 }
 $('reportStatusFilter').onchange=applyScopeOrStatus;

 $('onlySelectedPoints').onchange=filterReport;
 $('togglePointSelection').onclick=()=>{if(reportInlineReady)setReportTab('points');else if(selectionDialog.children.length)selectionDialog.showModal();else return notify('Seleção de pontos indisponível. Reabra o aplicativo.');filterReport()};
 $('closePointSelection').onclick=$('confirmPointSelection').onclick=()=>{if(reportInlineReady)setReportTab('preview');else selectionDialog.close();};
 $('selectionDialogList').addEventListener('change',e=>{const id=e.target.dataset.dialogPoint;if(!id)return;initialSelectionPending=false;if(e.target.checked)selectedPoints.add(id);else selectedPoints.delete(id);invalidateSummary();filterReport()});
 function invalidateSummary(){const field=$('summaryText');if(field)field.value='';}
 $('entries').addEventListener('change',e=>{const input=e.target;if(!input.matches('[data-select-point]')||!input.dataset.selectPoint)return;const id=input.dataset.selectPoint;initialSelectionPending=false;if(input.checked)selectedPoints.add(id);else selectedPoints.delete(id);invalidateSummary();filterReport()});
 $('selectVisiblePoints').onclick=()=>{initialSelectionPending=false;for(const {key} of selectableRows())selectedPoints.add(key);invalidateSummary();filterReport()};
 $('clearPointSelection').onclick=()=>{selectedPoints.clear();$('onlySelectedPoints').checked=true;initialSelectionPending=false;invalidateSummary();filterReport()};
 const previewButton=document.createElement('button');previewButton.type='button';previewButton.className='secondary';previewButton.id='previewSelectedPdf';previewButton.textContent='Visualizar PDF';dock.prepend(previewButton);
 function generateSelectedPdf(preview=false){return guarded(async()=>{
  const snapshots=selectedSnapshots();
  if(!snapshots.length)return notify('Selecione pelo menos um ponto já registrado.');
  const pending=data().pending;
  if(pending&&(pending.editing!==null&&pending.editing!==undefined||pending.fields?.tag||pending.fields?.problem||pending.photos?.length)){
   if(!confirm('Existem alterações no formulário ainda não aplicadas. O PDF selecionado utilizará somente os pontos já registrados. Continuar?'))return;
  }
  const button=$('pdfSelectedPoints');button.disabled=true;
  try{if(preview)await exportReportDocuments(snapshots,[],{preview:true});else await exportReportDocuments(snapshots)}finally{filterReport()}
 });}
 $('pdfSelectedPoints').onclick=()=>generateSelectedPdf();previewButton.onclick=()=>{if(reportInlineReady)setReportTab('preview');return generateSelectedPdf(true);};
 document.addEventListener('vistoria-saved',filterReport);document.addEventListener('vistoria-history-refreshed',filterReport);
 document.addEventListener('DOMContentLoaded',()=>{
  const report=$('view-review'),review=$('entries').closest('.card'),formats=report.querySelector('.report-formats'),actions=formats?.querySelector('.actions');
  review.classList.add('report-preview-card');
  const heading=review.querySelector('h2');if(heading)heading.textContent='Prévia do relatório';
  const step=review.querySelector('.step');if(step)step.hidden=true;
  if(actions){for(const id of ['pdf','pdfAllPoints']){const button=$(id);if(button)actions.append(button)}const title=formats.querySelector('summary');if(title)title.textContent='Exportação completa e outros formatos';}
  const conclusion=$('conclusion')?.closest('label');
  const extras=document.createElement('details');extras.className='report-extras';extras.innerHTML='<summary>Mais opções</summary>';report.append(extras);
  if(conclusion){const details=document.createElement('details');details.className='advanced report-conclusion';details.innerHTML='<summary>Conclusão / observações gerais</summary>';const tools=conclusion.nextElementSibling;details.append(conclusion);if(tools?.classList.contains('technical-review'))details.append(tools);extras.append(details);}
  const ai=document.createElement('details');ai.className='advanced report-ai';ai.innerHTML='<summary>Ferramentas de revisão com IA</summary>';for(const id of ['reportFullReview','reportFullReviewPanel']){const node=$(id);if(node)ai.append(node)}extras.append(ai);
  const trash=$('deleted-points-panel');if(trash)extras.append(trash);
  if(formats)extras.append(formats);extras.append(audit);
  const exec=$('makeSummary').closest('details');exec.classList.add('report-executive');report.insertBefore(exec,extras);
  report.insertBefore(dock,review);
  const tabs=document.createElement('nav');tabs.className='report-workspace-tabs';tabs.setAttribute('aria-label','Área do relatório');
  for(const [key,label] of [['points','Pontos'],['preview','Visualização'],['tools','Ferramentas']]){
   const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=label;button.onclick=()=>setReportTab(key);tabs.append(button);reportTabs.set(key,button);
   const panel=document.createElement('section');panel.className='report-workspace-panel';panel.dataset.reportPanel=key;reportPanels.set(key,panel);
  }
  const pointsPanel=reportPanels.get('points'),previewPanel=reportPanels.get('preview'),toolsPanel=reportPanels.get('tools');
  report.insertBefore(tabs,dock);for(const panel of reportPanels.values())report.insertBefore(panel,dock);
  const selector=document.createElement('div');selector.className='card report-inline-selection report-selection-dialog';pointsPanel.append(selector);selector.append(...selectionDialog.children);
  selector.querySelector('.selection-dialog-head').hidden=true;const selectionFooter=selector.querySelector('.selection-dialog-footer');selectionFooter.hidden=false;
  const viewControls=document.createElement('div');viewControls.className='report-view-controls';
  const compact=document.createElement('button');compact.type='button';compact.className='secondary';compact.textContent='Modo detalhado';compact.onclick=()=>{reportCompact=!reportCompact;selector.classList.toggle('report-compact-mode',reportCompact);compact.textContent=reportCompact?'Modo detalhado':'Modo compacto';};
  selector.classList.add('report-compact-mode');
  const collapse=document.createElement('button');collapse.type='button';collapse.className='secondary';collapse.textContent='Recolher áreas';collapse.onclick=()=>{const groups=reportAreaGroups(selectableRows());const allOpen=groups.every(([area])=>reportAreaOpen.get(area)===true);for(const [area] of groups)reportAreaOpen.set(area,!allOpen);collapse.textContent=allOpen?'Expandir áreas':'Recolher áreas';renderSelectionDialog();};
  viewControls.append(compact,collapse);selector.querySelector('#selectionTools').after(viewControls);
  const chips=document.createElement('div');chips.className='report-filter-chips';
  for(const [value,label] of [['','Todos'],['Pendente','Pendentes'],['Em acompanhamento','Acomp.'],['finalizados','Finalizados']]){
   const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=label;button.dataset.reportFilter=value;button.onclick=()=>{$('reportStatusFilter').value=value;applyScopeOrStatus();};chips.append(button);
  }
  $('reportStatusFilter').closest('label').hidden=true;$('reportStatusFilter').closest('label').after(chips);
  const updateChips=()=>{for(const button of chips.children)button.setAttribute('aria-pressed',String(button.dataset.reportFilter===$('reportStatusFilter').value));};
  const previousRender=renderSelectionDialog;renderSelectionDialog=function(){previousRender();updateChips();};
  const previewTitle=document.createElement('p');previewTitle.className='report-preview-guide';previewTitle.textContent='Confira os pontos selecionados. Visualizar PDF abre o documento real, com zoom e navegação entre páginas.';
  previewPanel.append(previewTitle,review);
  toolsPanel.append(exec,extras);
  const count=document.createElement('p');count.id='reportDockCount';count.setAttribute('role','status');dock.prepend(count);
  selectionBar.hidden=true;
  selectionDialog.remove();
  reportInlineReady=true;setReportTab('points');
  const note=[...review.children].find(el=>el.matches('p.muted')&&el.textContent.startsWith('PDF:'));if(note&&formats)formats.append(note);
  const nav=document.querySelector('.app-nav');if(nav&&typeof ResizeObserver!=='undefined'){const setOffset=()=>document.documentElement.style.setProperty('--report-nav-height',nav.getBoundingClientRect().height+'px');new ResizeObserver(setOffset).observe(nav);setOffset()}
  filterReport();
 });
 // A single viewer serves current records and TAG history, without changing the source files.
 const viewer=document.createElement('dialog');viewer.className='photo-viewer';viewer.innerHTML='<div class="viewer-head"><h2 id="viewerTitle">Fotos da vistoria</h2><button type="button" id="closeViewer" class="secondary">Fechar</button></div><div class="actions"><button type="button" id="viewerSingle">Foto ampliada</button><button type="button" id="viewerCompare" class="secondary">Antes / depois</button><button type="button" id="viewerZoom" class="secondary">Ampliar detalhe</button></div><div id="singlePhoto"><label>Foto<select id="viewerPhoto"></select></label><div class="photo-zoom"><img id="viewerImage" alt=""></div><p id="viewerCaption" class="muted"></p></div><div id="comparePhotos" hidden><p class="muted">Escolha as fotos para comparar. As legendas Antes/Depois sugerem a seleção.</p><div class="compare-grid"><div><label>Antes<select id="viewerBefore"></select></label><img id="beforeImage" alt="Antes da intervenção"></div><div><label>Depois<select id="viewerAfter"></select></label><img id="afterImage" alt="Depois da intervenção"></div></div></div>';document.body.append(viewer);let viewerPhotos=[];
 function displayPhoto(){const p=viewerPhotos[+$('viewerPhoto').value];if(!p)return;$('viewerImage').src=p.src;$('viewerImage').alt=p.caption||'Evidência da vistoria';$('viewerCaption').textContent=p.caption||'Sem legenda';$('viewerImage').classList.remove('zoomed');$('viewerZoom').textContent='Ampliar detalhe'}
 function displayCompare(){for(const [select,img] of [['viewerBefore','beforeImage'],['viewerAfter','afterImage']]){const p=viewerPhotos[+$(select).value];if(p){$(img).src=p.src;$(img).alt=p.caption||'Evidência'}}}
 function openPhotos(list,title){if(!list.length)return notify('Este ponto não possui fotos.');viewerPhotos=list;$('viewerTitle').textContent=title||'Fotos da vistoria';const options=list.map((p,i)=>'<option value="'+i+'">Foto '+(i+1)+' — '+esc(p.caption||'Sem legenda')+'</option>').join('');for(const id of ['viewerPhoto','viewerBefore','viewerAfter'])$(id).innerHTML=options;$('viewerBefore').value=Math.max(0,list.findIndex(p=>/^\[Antes\]/.test(p.caption)));const after=list.findIndex(p=>/^\[Depois\]/.test(p.caption));$('viewerAfter').value=after<0?Math.min(1,list.length-1):after;$('viewerCompare').disabled=list.length<2;$('singlePhoto').hidden=false;$('comparePhotos').hidden=true;$('viewerZoom').hidden=false;displayPhoto();displayCompare();viewer.showModal()}
 $('viewerPhoto').onchange=displayPhoto;$('viewerBefore').onchange=displayCompare;$('viewerAfter').onchange=displayCompare;$('closeViewer').onclick=()=>viewer.close();$('viewerSingle').onclick=()=>{$('singlePhoto').hidden=false;$('comparePhotos').hidden=true;$('viewerZoom').hidden=false};$('viewerCompare').onclick=()=>{$('singlePhoto').hidden=true;$('comparePhotos').hidden=false;$('viewerZoom').hidden=true};$('viewerZoom').onclick=()=>{const zoom=$('viewerImage').classList.toggle('zoomed');$('viewerZoom').textContent=zoom?'Ajustar à tela':'Ampliar detalhe'};
 function photoButtons(){$('entries').querySelectorAll('.entry').forEach((entry,i)=>{const r=records[i];if(!r)return;const actions=entry.querySelector('.actions');if(!actions)return;if(r.photos.length){const b=document.createElement('button');b.type='button';b.className='secondary';b.dataset.viewPhotos=i;b.textContent='Ver fotos / comparar';actions.append(b)}const menu=document.createElement('details');menu.className='report-point-actions';const label=document.createElement('summary');label.textContent='Ações do ponto';actions.before(menu);menu.append(label,actions)})}
 $('entries').addEventListener('click',e=>{if(e.target.dataset.viewPhotos!==undefined){const r=records[+e.target.dataset.viewPhotos];if(r)openPhotos(r.photos,r.tag)}});
 const originalRender=render;render=function(){originalRender();filterReport();addReportDetails();photoButtons()};filterReport();addReportDetails();photoButtons();
 const historyPhotos=$('tagHistoryList');if(historyPhotos)historyPhotos.addEventListener('click',e=>{if(e.target.tagName!=='IMG')return;const entry=e.target.closest('.entry');openPhotos([...entry.querySelectorAll('figure')].map(f=>({src:f.querySelector('img').src,caption:f.querySelector('figcaption').textContent})),entry.querySelector('h3').textContent)});
 for(const event of ['vistoria-saved','vistoria-history-refreshed','vistoria-dirty'])document.addEventListener(event,()=>{if(plan.open)refreshPlan()});refreshPlan();
 // Export review uses the actual documents passed to the PDF exporter, including bulk exports.
 const audit=document.createElement('details');audit.className='card';audit.innerHTML='<summary>Revisão antes de exportar</summary><p class="muted">Confira os campos faltantes e os pontos ainda não adicionados. Avisos não impedem a emissão, mas devem ser revisados.</p><button type="button" id="auditReport" class="secondary">Conferir vistoria aberta</button><div id="auditResults" aria-live="polite"></div>';$('view-review').append(audit);
 function inspect(d){const issues=[],m=d.meta||{};for(const [key,label] of [['number','Referência'],['date','Data'],['author','Responsável']])if(!String(m[key]||'').trim())issues.push(label+' não preenchido');if(!d.records.length)issues.push('Nenhum ponto adicionado');d.records.forEach((r,i)=>{const tag=r.tag||'Ponto '+(i+1);for(const [key,label] of [['tag','TAG'],['area','Área'],['problem','Condição encontrada']])if(!String(r[key]||'').trim())issues.push(tag+': '+label+' não preenchido');if(['Pendente','Em acompanhamento'].includes(r.status)){for(const [key,label] of [['action','Ação'],['owner','Responsável pela ação'],['deadline','Prazo']])if(!String(r[key]||'').trim())issues.push(tag+': '+label+' a definir')}if(r.status==='Corrigido'&&(!r.completionDate||!r.completionWork))issues.push(tag+': conclusão sem data ou serviço descrito');if(!r.photos.length)issues.push(tag+': sem foto de evidência');if(r.inspectionType!=='Rotina'&&r.status==='Sem pendência'&&['Necessita correção','Requer avaliação'].includes(r.condition))issues.push(tag+': condição incompatível com encerramento sem pendência');if(r.inspectionType!=='Rotina'&&r.status==='Corrigido'&&r.photos.length&&!r.photos.some(p=>/^\s*\[Depois\]|\bapós\b|\bdepois\b/i.test(p.caption||'')))issues.push(tag+': confira a evidência identificada como depois da correção');if(r.inspectionType==='Rotina'){let checks=[];try{checks=JSON.parse(r.checklistData||'[]')}catch{}const first=Array.isArray(checks)?checks[0]:null;if(first?.statusChoice==='Não executado'&&!String(first.observation||'').trim())issues.push(tag+': faltou a justificativa da rotina não executada')}});const pending=d.pending;if(pending&&(pending.fields?.tag||pending.fields?.problem||pending.photos?.length))issues.push(pending.editing!==null&&pending.editing!==undefined?'Existe uma edição ainda não aplicada ao ponto':'Existe um ponto preenchido ainda não adicionado');return issues}
 function drawAudit(docs){const counts=new Map();for(const d of docs){const key=normalize(d.meta.number);if(key)counts.set(key,(counts.get(key)||0)+1)}const result=docs.map((d,i)=>{const issues=inspect(d);if(counts.get(normalize(d.meta.number))>1)issues.push('Referência repetida no conjunto selecionado');return {label:d.meta.number||'Vistoria '+(i+1),issues}});$('auditResults').innerHTML=result.map(r=>'<div class="entry"><h3>'+esc(r.label)+'</h3>'+(r.issues.length?'<ul>'+r.issues.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ul>':'<p class="completion-detail">Campos verificados sem pendências de preenchimento.</p>')+'</div>').join('');return result}
 $('auditReport').onclick=()=>{const snapshots=selectedSnapshots();if(!snapshots.length)return notify('Selecione os pontos antes de revisar.');drawAudit(snapshots);audit.open=true};
 const exportPdf=exportReportDocuments;exportReportDocuments=async function(documents,ids=[],options={}){const result=drawAudit(documents),warnings=result.reduce((n,r)=>n+r.issues.length,0);if(warnings){audit.open=true;if(audit.parentElement?.tagName==='DETAILS')audit.parentElement.open=true;document.querySelector('[data-view="review"]').click();if(!confirm('A revisão encontrou '+warnings+' aviso(s) de preenchimento em '+documents.length+' vistoria(s).\n\nCancelar: revisar os detalhes na tela.\nOK: gerar o PDF mesmo assim, apenas com os pontos já adicionados.'))return}return exportPdf(documents,ids,options)};
 const originalWord=$('word').onclick;$('word').onclick=()=>guarded(async()=>{await persistCurrent();const result=drawAudit([data()]);if(result[0].issues.length){audit.open=true;if(audit.parentElement?.tagName==='DETAILS')audit.parentElement.open=true;if(!confirm('A revisão encontrou '+result[0].issues.length+' aviso(s). Gerar o Word mesmo assim?'))return}return originalWord()});
})();
