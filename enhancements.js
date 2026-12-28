(()=>{
 const selected=new Set();
 const main=document.querySelector('main');
 const protection=document.createElement('section');protection.className='protection-strip';protection.setAttribute('aria-live','polite');protection.innerHTML='<span id="localProtection">Carregando salvamento…</span><span id="cloudProtection">Conferindo última cópia…</span>';main.prepend(protection);
 const overdue=document.createElement('div');overdue.innerHTML='<span class="metric-label">Prazos vencidos</span><strong id="metricOverdue">0</strong><small>Pontos que precisam de atenção</small>';document.querySelector('.metrics').append(overdue);
 const bulk=document.createElement('div');bulk.className='selection-bar';bulk.innerHTML='<span id="selectionCount">Nenhuma vistoria selecionada</span><div class="actions"><button type="button" id="selectVisible" class="secondary">Selecionar visíveis</button><button type="button" id="clearSelection" class="secondary">Limpar seleção</button><button type="button" id="pdfSelected" disabled>PDF das selecionadas</button></div>'; $('historyList').before(bulk);
 const trash=document.createElement('details');trash.className='card trash-panel';trash.innerHTML='<summary>Lixeira <span id="trashCount">0</span></summary><div class="trash-toolbar"><button type="button" id="syncTrash" class="secondary">Sincronizar lixeiras</button><span class="trash-retention">Prazo: 30 dias</span></div><p class="muted" id="trashSyncState"></p><div id="trashList"><details class="trash-group" open><summary>Deste aparelho <span id="trashLocalCount" class="trash-count">0</span></summary><div id="trashLocalItems"></div></details><details class="trash-group"><summary>Da equipe <span id="trashTeamCount" class="trash-count">0</span></summary><div id="trashTeamItems"></div></details></div><details class="trash-bulk"><summary>Ações da lixeira</summary><div class="trash-bulk-actions"><button type="button" id="emptyTrash" class="danger" disabled>Esvaziar cópias locais</button><button type="button" id="emptyTeamTrash" class="danger" hidden disabled>Esvaziar lixeira da equipe</button></div></details>';$('historyPanel').after(trash);
 const isOverdue=r=>/^\d{4}-\d{2}-\d{2}$/.test(r.deadline||'')&&r.deadline<today()&&['Pendente','Em acompanhamento'].includes(r.status);
 // Considere somente cartões realmente visíveis, inclusive dentro das pastas de TAG.
 function visibleReportChecks(){return Array.from($('historyList').querySelectorAll('[data-select-report]')).filter(c=>{
  for(let node=c;node&&node!==$('historyList');node=node.parentElement){
   if(node.hidden||node.style.display==='none'||(node.tagName==='DETAILS'&&!node.open))return false;
  }
  return c.getClientRects().length>0;
 });}
 function toggleVisibleReportIds(selection,ids){
  const unique=[...new Set(ids)];
  const all=unique.length>0&&unique.every(id=>selection.has(id));
  for(const id of unique){if(all)selection.delete(id);else selection.add(id);}
  return !all;
 }
 function updateSelectionButton(){
  const ids=[...new Set(visibleReportChecks().map(c=>c.dataset.selectReport))];
  const all=ids.length>0&&ids.every(id=>selected.has(id));
  $('selectVisible').textContent=all?'Desmarcar visíveis':'Selecionar visíveis';
  $('selectVisible').disabled=!ids.length;
 }
 function decorate(){
  const byId=new Map(historyItems.map(row=>[row.id,row]));
  // Uma vistoria pode aparecer em mais de uma pasta; todas as caixas refletem o mesmo ID.
  for(const entry of $('historyList').querySelectorAll('[data-area-report-id]')){
   const row=byId.get(entry.dataset.areaReportId);if(!row)continue;
   if(!entry.querySelector('[data-select-report]')){
    const label=document.createElement('label');label.className='select-report';label.innerHTML='<input type="checkbox" data-select-report="'+esc(row.id)+'"> Selecionar para PDF';entry.prepend(label);
    const late=row.document.records.filter(isOverdue).length;
    if(late){const p=document.createElement('p');p.className='deadline-alert';p.textContent=late+' ponto(s) com prazo vencido';entry.insertBefore(p,entry.querySelector('.actions'));}
   }
  }
  for(const id of [...selected])if(!byId.has(id))selected.delete(id);
  for(const check of $('historyList').querySelectorAll('[data-select-report]'))check.checked=selected.has(check.dataset.selectReport);
  $('selectionCount').textContent=selected.size?selected.size+' vistoria(s) selecionada(s)':'Nenhuma vistoria selecionada';
  $('pdfSelected').disabled=!selected.size;
  $('metricOverdue').textContent=historyItems.flatMap(r=>r.document.records).filter(isOverdue).length;
  updateSelectionButton();
 }
 const originalHistory=renderHistory;renderHistory=function(){originalHistory();decorate()};
 function deadlines(){$('entries').querySelectorAll('.entry').forEach((entry,i)=>{const r=records[i];if(!r)return;const p=document.createElement('p');p.className=isOverdue(r)?'deadline-alert':'deadline-detail';p.textContent=(isOverdue(r)?'Prazo vencido · ':'')+(r.deadline?'Prazo: '+datefmt(r.deadline)+' · ':'')+'Responsável: '+(r.owner||'A definir');entry.insertBefore(p,entry.querySelector('.actions'))})}
 const originalRender=render;render=function(){originalRender();deadlines()};deadlines();decorate();
 $('historyList').addEventListener('change',e=>{const id=e.target.dataset.selectReport;if(!id)return;if(e.target.checked)selected.add(id);else selected.delete(id);decorate()});
 $('selectVisible').onclick=()=>{toggleVisibleReportIds(selected,visibleReportChecks().map(c=>c.dataset.selectReport));decorate()};$('clearSelection').onclick=()=>{selected.clear();decorate()};
 $('historyList').addEventListener('toggle',updateSelectionButton,true);
 $('pdfSelected').onclick=()=>guarded(async()=>{if(!selected.size)return;await persistCurrent();const rows=historyItems.filter(r=>selected.has(r.id)).sort((a,b)=>(a.document.meta.date||'').localeCompare(b.document.meta.date||'')||a.updated.localeCompare(b.updated)),docs=rows.map(r=>structuredClone(r.document));if(!docs.length)return notify('Selecione pelo menos uma vistoria.');const button=$('pdfSelected');button.disabled=true;button.textContent='Gerando PDF…';try{await exportReportDocuments(docs,rows.map(r=>r.id))}finally{button.textContent='PDF das selecionadas';decorate()}});
 let teamPurgeBusy=false;
 async function confirmTeamPurge(items){if(teamPurgeBusy||!items.length||!window.VistoriaTeamTrash?.getIndex().canPurge)return;if(items.length>500){notify('Limite de 500 por operação. Exclua individualmente e tente novamente.');return;}if(!confirm('Excluir definitivamente '+items.length+' vistoria(s) da lixeira de toda a equipe? Não será possível restaurá-las. Vistorias ativas não serão afetadas.'))return;teamPurgeBusy=true;try{await window.refreshTrash();await window.VistoriaTeamTrash.purge(items);}catch(e){notify(e.message);}finally{teamPurgeBusy=false;await window.refreshTrash();}}
 $('emptyTeamTrash').onclick=()=>{const index=window.VistoriaTeamTrash?.getIndex();if(index?.canPurge)void confirmTeamPurge(index.items);};
 $('trashList').addEventListener('click',e=>{const b=e.target.closest('[data-purge-team-trash]');if(!b)return;e.preventDefault();const index=window.VistoriaTeamTrash?.getIndex(),item=index?.items.find(x=>x.report_id===b.dataset.purgeTeamTrash);if(index?.canPurge&&item)void confirmTeamPurge([item]);});
 window.refreshTrash=async()=>{
  if(!historyReady)return;
  const rows=await requestResult(db.transaction('trash').objectStore('trash').getAll());
  const index=window.VistoriaTeamTrash?.getIndex?.()||{items:[],stamp:null,admin:false};
  const shared=new Map(index.items.map(x=>[x.report_id,x]));
  const local=rows.filter(r=>!r.teamTrash&&!window.VistoriaTeamTrash?.known(r.id)&&!shared.has(r.id));
  const byId=new Map(rows.map(r=>[r.id,r]));
  const cached=rows.filter(r=>!local.includes(r)&&!shared.has(r.id));
  const format=(d)=>esc(new Date(d||0).toLocaleString('pt-BR'));
  const remaining=d=>Math.max(0,Math.ceil((Date.parse(d)+30*86400000-Date.now())/86400000));
  const show=(id,row,item,team)=>{
   const doc=row?.document,localTags=[...new Set([...(doc?.records||[]).map(p=>p.tag),doc?.pending?.fields?.tag].filter(Boolean))];
   const tags=item?.tags?.length?item.tags:localTags,title=item?.title||doc?.meta?.title||'',number=item?.number||doc?.meta?.number||'';
   const date=item?.deleted_at||row?.deletedAt,days=remaining(date),count=item?.point_count??doc?.records?.length;
   const heading=tags.length?tags.join(' · '):title||number||'Vistoria sem identificação';
   const orders=[...new Set([...(item?.work_orders||[]),doc?.meta?.workOrder,doc?.pending?.fields?.pointWorkOrder,...(doc?.records||[]).map(p=>p.pointWorkOrder)].filter(Boolean))];
   const inspected=item?.inspection_date||doc?.meta?.date;
   const description=[orders.length?'OS '+orders.join(', '):'',inspected?'Vistoria em '+inspected.split('-').reverse().join('/'):'',title!==heading?title:'',number!==heading?number:''].filter(Boolean).join(' · ');
   return '<article class="entry trash-item" data-trash-scope="'+(team?'team':'local')+'"><div class="trash-item-head"><h3>'+esc(heading)+'</h3><span class="trash-days'+(days<=7?' trash-days-soon':'')+'">'+days+' d restantes</span></div>'+(description?'<p>'+esc(description)+'</p>':'')+(!team&&row?.draftExpired?'<p class="trash-archived">Rascunho arquivado após 24h · restaurável no prazo</p>':'')+'<p class="muted">'+(Number.isInteger(count)?count+' ponto(s) · ':'')+'Excluída em '+format(date)+'</p>'+(team?'<p class="muted">Excluída por: '+esc(item?.deleted_by||'Não registrado')+'</p>':'')+'<div class="trash-item-actions">'+((!team||index.admin)&&days>0?'<button type="button" data-restore-trash="'+esc(id)+'">'+(team?'Restaurar na equipe':'Restaurar')+'</button>':'<p class="muted">Restauração indisponível ou prazo encerrado.</p>')+(team&&item&&index.canPurge?'<button type="button" class="danger" data-purge-team-trash="'+esc(id)+'">Excluir definitivamente</button>':'')+'</div></article>';
  };
  $('trashCount').textContent=local.length+shared.size+cached.length;$('emptyTrash').disabled=local.length===0;const emptyTeam=$('emptyTeamTrash');emptyTeam.hidden=!index.canPurge;emptyTeam.disabled=!index.canPurge||shared.size===0||teamPurgeBusy;
  $('trashSyncState').textContent=index.stamp?'Lixeira da equipe consultada em '+new Date(index.stamp).toLocaleTimeString('pt-BR'):'Lixeira compartilhada: aguardando conexão e confirmação.';
  const sortAndShow=items=>items.sort((a,b)=>Date.parse(b.item?.deleted_at||b.row?.deletedAt)-Date.parse(a.item?.deleted_at||a.row?.deletedAt)).map(x=>show(x.id,x.row,x.item,x.team)).join('');
  $('trashLocalCount').textContent=local.length;$('trashTeamCount').textContent=shared.size+cached.length;
  $('trashLocalItems').innerHTML=sortAndShow(local.map(row=>({id:row.id,row,item:null,team:false})))||'<p class="muted trash-empty">Nenhuma vistoria neste aparelho.</p>';
  $('trashTeamItems').innerHTML=sortAndShow([...Array.from(shared.values(),item=>({id:item.report_id,row:byId.get(item.report_id),item,team:true})),...cached.map(row=>({id:row.id,row,item:null,team:true}))])||'<p class="muted trash-empty">'+(index.stamp?'Nenhuma vistoria da equipe.':'Aguardando consulta da equipe.')+'</p>';
 };
 $('syncTrash').onclick=async()=>{const b=$('syncTrash');b.disabled=true;try{if(!window.VistoriaTeamTrash?.sync)throw Error('Sincronização da equipe indisponível.');await window.VistoriaTeamTrash.sync();await window.refreshTrash()}catch(e){notify(e.message)}finally{b.disabled=false}};
 $('emptyTrash').onclick=()=>guarded(async()=>{
 const button=$('emptyTrash');button.disabled=true;
 try{
  const ids=(await requestResult(db.transaction('trash').objectStore('trash').getAll())).filter(r=>!r.teamTrash&&!window.VistoriaTeamTrash?.known(r.id)).map(r=>r.id);
  if(!ids.length){await window.refreshTrash();return notify('A lixeira já está vazia.')}
  if(!confirm('Excluir definitivamente os '+ids.length+' formulário(s) da lixeira deste aparelho e suas fotos? Não será possível desfazer. As vistorias ativas e as cópias na nuvem serão mantidas.'))return;
  const t=db.transaction('trash','readwrite');const store=t.objectStore('trash');
  ids.forEach(id=>store.delete(id));await transactionDone(t);
  await window.refreshTrash();notify('Formulários excluídos definitivamente da lixeira deste aparelho.');
 }finally{button.disabled=$('trashCount').textContent==='0'}
 });
 trash.addEventListener('toggle',()=>{if(trash.open)window.refreshTrash().catch(e=>notify(e.message))});
 $('trashList').onclick=e=>{const id=e.target.dataset.restoreTrash;if(!id)return;if(window.VistoriaTeamTrash?.known(id)){if(confirm('Restaurar esta vistoria em todos os aparelhos da equipe?'))window.VistoriaTeamTrash.restore(id).catch(e=>notify(e.message));return;}guarded(async()=>{const row=await requestResult(db.transaction('trash').objectStore('trash').get(id));if(!row)return;const t=db.transaction(['trash','reports','draft'],'readwrite');t.objectStore('reports').put({id,updated:new Date().toISOString(),document:row.document});t.objectStore('trash').delete(id);t.objectStore('draft').delete('deleted-report:'+id);await transactionDone(t);await refreshHistory();await window.refreshTrash();notify('Formulário restaurado. Abra-o em Suas vistorias.')})};
 async function cloudStatus(){
  const drive=window.VistoriaGoogleDrive?.getState();
  $('cloudProtection').textContent=drive?.enabled?
   'Google Drive conectado — confira o status de sincronização na aba Nuvem':
   'Google Drive: conecte na aba Nuvem para sincronizar';
 }
 document.addEventListener('vistoria-google-status',()=>cloudStatus().catch(()=>{}));
 document.addEventListener('vistoria-dirty',()=>{$('cloudProtection').textContent='Alterações locais: aguardando sincronização com Google Drive'});
 document.addEventListener('vistoria-saved',()=>{cloudStatus().catch(()=>{$('cloudProtection').textContent='Não foi possível conferir a cópia na nuvem'});if(!trash.open&&$('trashList').childElementCount===0)window.refreshTrash().catch(()=>{})});
 const saveState=$('saveState');
 function showLocalSaveState(){
  const status=saveState.textContent;
  const labels={
   'Formulário salvo automaticamente neste navegador.':'Salvo no aparelho',
   'Alterações pendentes de salvamento…':'Salvando no aparelho…',
   'Vistoria consultada · nenhuma alteração pendente.':'Vistoria aberta · sem alterações pendentes'
  };
  $('localProtection').textContent=labels[status]||status;
 }
 new MutationObserver(showLocalSaveState).observe(saveState,{childList:true,characterData:true,subtree:true});
 showLocalSaveState();
 if(historyReady){cloudStatus().catch(()=>{});window.refreshTrash().catch(()=>{})}
})();
