/* Persistent multi-report history. Uses the same database to migrate the previous draft. */
let activeReportId=null,historyItems=[],historyReady=false,historyBusy=false,saveTimer=null;
let weeklyVistoriaReturn=null;
function updateWeeklyVistoriaReturn(){for(const b of document.querySelectorAll('[data-weekly-vistoria-return]'))b.hidden=!(weeklyVistoriaReturn&&weeklyVistoriaReturn.reportId===activeReportId);if(typeof window!=='undefined')window.VistoriaRefreshSavedPointPicker?.();}
function returnFromWeeklyVistoria(id){if(!weeklyVistoriaReturn||weeklyVistoriaReturn.reportId!==id||activeReportId!==id)return false;return navigateWeeklyVistoria(weeklyVistoriaReturn);}
function navigateWeeklyVistoria(context,options={}){if(!context||weeklyVistoriaReturn!==context)return false;const nav=document.querySelector('button[data-view="weekly"]');if(!nav)return false;weeklyVistoriaReturn=null;updateWeeklyVistoriaReturn();document.dispatchEvent(new CustomEvent('vistoria-weekly-return',{detail:{...context,...options}}));nav.click();return true;}
function maybeReturnFinalizedWeekly(id,doc){if(weeklyVistoriaReturn?.existing&&weeklyVistoriaReturn.initialFinalized)return;if(weeklyVistoriaReturn?.reportId!==id||activeReportId!==id||!doc?.meta?.finalizedAt||!vistoriaAllPointsClosed(doc)||vistoriaHasNewDraft(doc))return;const visible=['view-editor','view-review'].some(v=>$(v)&&!$(v).hidden);if(visible)returnFromWeeklyVistoria(id);}
async function saveAndReturnWeeklyVistoria(){await guarded(async()=>{const id=activeReportId;if(weeklyVistoriaReturn?.reportId!==id)return;const doc=data();if(!weeklyVistoriaReturn.existing&&(!doc.records.length||vistoriaHasNewDraft(doc)||doc.pending?.editing!=null))throw Error('Adicione ou salve o ponto antes de voltar ao apontamento.');await persistCurrent();if(returnFromWeeklyVistoria(id))notify('Vistoria salva. Você voltou ao apontamento.');});}
// Cancelar não altera horas nem finaliza a vistoria. Rascunhos com trabalho já realizado são preservados.
let weeklyVistoriaCancelling=false;
async function cancelAndReturnWeeklyVistoria(){
 const context=weeklyVistoriaReturn,id=activeReportId;
 if(!context||context.reportId!==id||weeklyVistoriaCancelling||busy||historyBusy)return false;
 const doc=data(),shared=!!window.VistoriaTeamTrash?.known(id);
 const preserve=context.existing||shared||!!doc.records?.length||!!doc.pending?.photos?.length||!context.initialDocument||JSON.stringify(doc)!==context.initialDocument;
 if(context.existing&&JSON.stringify(doc)===context.initialDocument)return navigateWeeklyVistoria(context,{cancelled:true,existing:true,draftPreserved:true});
 if(!window.confirm(preserve?'Cancelar a vistoria e voltar ao apontamento? O rascunho e os pontos já registrados serão preservados.':'Cancelar esta nova vistoria e voltar ao apontamento? A vistoria não iniciada será movida para a lixeira.'))return false;
 weeklyVistoriaCancelling=true;
 try{
  if(preserve){
   await persistCurrent();
   if(activeReportId!==id)return false;
  }else{
   // A vistoria vazia não é enviada automaticamente à equipe. Usar a lixeira existente.
   await window.VistoriaLocalTrash.move(id,{confirmed:true});
   const remaining=await requestResult(db.transaction('reports').objectStore('reports').get(id));
   if(remaining||activeReportId===id)throw Error('Não foi possível cancelar a vistoria. Tente novamente.');
  }
  if(navigateWeeklyVistoria(context,{cancelled:true,draftPreserved:preserve})){
   notify(preserve?'Vistoria cancelada. Rascunho preservado; continue o apontamento.':'Vistoria cancelada. Continue o apontamento.');
   return true;
  }
  return false;
 }catch(e){notify('Não foi possível cancelar: '+e.message);return false;}
 finally{weeklyVistoriaCancelling=false;}
}
function savedEvent(){if(typeof document.dispatchEvent==='function')document.dispatchEvent(new CustomEvent('vistoria-saved'))}
const newId=()=>crypto.randomUUID();
const hasContent=d=>d.records.length||(d.meta.title?.trim()&&d.meta.title.trim()!=='Relatório de vistoria técnica')||(d.meta.number&&!/^RV-\d{4}-[A-F0-9]+$/i.test(d.meta.number))||d.meta.workOrder||d.pending?.fields?.pointWorkOrder||d.meta.objective||d.meta.conclusion||d.pending?.fields?.tag||d.pending?.fields?.problem||d.pending?.photos?.length||d.deletedPoints?.length||['equipment','impact','action','owner','deadline','checklistData','analysisHistory','analysisDraft','completionWork','completionBy','completionDate'].some(k=>String(d.pending?.fields?.[k]??'').trim())||['revision','revisionNote','approver','approvalDate','homologator','homologDate','folderLabels','finalizedAt','reopenedAt'].some(k=>String(d.meta?.[k]??'').trim());
function transactionDone(t){return new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onerror=()=>reject(t.error||Error('Falha de armazenamento'));t.onabort=()=>reject(t.error||Error('Gravação cancelada'))})}
function requestResult(r){return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
/* Gravações sequenciais: uma conclusão atrasada nunca sobrescreve a edição seguinte. */
let persistQueue=Promise.resolve();
async function persistCurrent(recovery=null){
 if(recovery&&(!historyReady||!db||saveTimer||historyBusy||busy||activeReportId!==recovery.id||JSON.stringify(data())!==recovery.snapshot))return false;
 clearTimeout(saveTimer);saveTimer=null;
 if(!historyReady||!db)throw Error('Armazenamento indisponível. Baixe uma cópia antes de sair.');
 // Captura o formulário e seu ID juntos, antes de qualquer operação assíncrona.
 const snapshot=structuredClone(data()),savingId=activeReportId;
 const consultation=window.VistoriaEditorView?.source?.(savingId,snapshot);
 if(!consultation&&snapshot.meta.finalizedAt&&(!vistoriaAllPointsClosed(snapshot)||vistoriaHasNewDraft(snapshot))){if(recovery)return false;snapshot.meta.finalizedAt='';$('finalizedAt').value='';}
 const task=async()=>{
  const t=db.transaction(['draft','reports'],'readwrite'),draft=t.objectStore('draft'),store=t.objectStore('reports');
  let changed=false,viewOnly=false,newer=null,blocked=false,recoverySkipped=false;
  const deletion=draft.get('deleted-report:'+savingId);
  deletion.onsuccess=()=>{
   if(deletion.result){blocked=true;return;}
   const prior=store.get(savingId);
   prior.onsuccess=()=>{
    const row=prior.result;
    if(recovery&&(!row||JSON.stringify(row.document)!==recovery.expected||activeReportId!==savingId||saveTimer||historyBusy||busy||JSON.stringify(data())!==recovery.snapshot||!hasContent(snapshot))){recoverySkipped=true;return;}
    // A consultation never republishes reconstructed fields or overwrites a newer local revision.
    if(row&&(consultation||JSON.stringify(row.document)===JSON.stringify(snapshot))){
     viewOnly=true;
     draft.put({...row.document,reportId:savingId},'current');
     if(consultation&&JSON.stringify(row.document)!==JSON.stringify(consultation))newer=structuredClone(row.document);
     return;
    }
    draft.put({...snapshot,reportId:savingId},'current');
    if(hasContent(snapshot)){store.put({id:savingId,updated:new Date().toISOString(),document:snapshot});changed=true;}
    else if(row){store.delete(savingId);changed=true;}
   };
  };
  await transactionDone(t);
  if(recoverySkipped||(recovery&&blocked))return false;
  if(blocked)throw Error('Vistoria na lixeira. Restaure antes de editar.');
  if(changed&&savingId===activeReportId&&!saveTimer&&JSON.stringify(data())===JSON.stringify(snapshot))window.VistoriaEditorView?.rememberSaved?.(savingId,snapshot);
  if(newer&&savingId===activeReportId&&!saveTimer&&JSON.stringify(data())===JSON.stringify(snapshot)&&window.VistoriaEditorView?.source?.(savingId,data())){
   reset();fill(newer);
  }
  if(savingId===activeReportId&&!saveTimer)$('saveState').textContent=viewOnly?'Vistoria consultada · nenhuma alteração pendente.':'Formulário salvo automaticamente neste navegador.';
  await refreshHistory();
  if(changed)savedEvent();
  updateWeeklyVistoriaReturn();
  if(!viewOnly)maybeReturnFinalizedWeekly(savingId,snapshot);
  return changed;
 };
 const pending=persistQueue.catch(()=>{}).then(task);
 persistQueue=pending;
 return pending;
}
function save(){clearTimeout(saveTimer);$('saveState').textContent='Alterações pendentes de salvamento…';if(typeof document.dispatchEvent==='function')document.dispatchEvent(new CustomEvent('vistoria-dirty'));saveTimer=setTimeout(()=>persistCurrent().catch(e=>{$('saveState').textContent=e.message;notify(e.message)}),450)}
if(typeof document.addEventListener==='function'){const flush=()=>{if(saveTimer&&historyReady)persistCurrent().catch(e=>notify(e.message))};document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flush()});if(typeof window!=='undefined')window.addEventListener('pagehide',flush)}
// Organização por área, independente da área técnica dos pontos.
const VISTORIA_AREA_KEY='vistoria-report-areas-v1';
const VISTORIA_SITUATION_KEY='vistoria-situation-v1';
function vistoriaSituationPreference(){
 try{const saved=localStorage.getItem(VISTORIA_SITUATION_KEY);if(['','__all','__finalized','Pendente','Em acompanhamento','Corrigido','Sem pendência'].includes(saved))return saved;return localStorage.getItem('vistoria-show-finalizadas-v1')==='1'?'__all':'';}catch{return '';}
}
function vistoriaSaveSituation(value){
 try{localStorage.setItem(VISTORIA_SITUATION_KEY,value);}catch{}
 return value;
}
function vistoriaSetSituation(value,source){
 vistoriaSaveSituation(value);
 const local=$('filterStatus');if(local)local.value=value;
 for(const select of document.querySelectorAll('select[data-vistoria-situation]')){if(select===source)continue;select.value=value;select.dispatchEvent(new Event('vistoria-situation-refresh'));}
 renderHistory();
}
function vistoriaUpdateSituationCount(select,count){
 const option=Array.from(select?.options||[]).find(o=>o.value==='__finalized');
 if(option)option.textContent='Finalizadas ('+count+' pontos)';
}
const vistoriaAreaOpen=new Map();
// Keep the user's disclosure state across refreshes, filters and moves by report ID.
const vistoriaMoreOpen=new Set();
let vistoriaDraftsOpen=false,vistoriaProtectedDraftsOpen=false;
let vistoriaHistoryMarkup=null;
function vistoriaReplaceHistoryMarkup(host,markup){
 for(const menu of host.querySelectorAll('details.report-more')){
  const id=menu.closest('[data-area-report-id]')?.dataset.areaReportId;
  if(id){if(menu.open)vistoriaMoreOpen.add(id);else vistoriaMoreOpen.delete(id);}
 }
 // Sync/autosave often refresh the exact same list. Keep its actual DOM, including focus and drag state.
 if(vistoriaHistoryMarkup===markup)return;
 const focused=typeof document!=='undefined'?document.activeElement:null;
 const focusedCard=focused?.closest?.('[data-area-report-id]');
 const focusedId=focusedCard?.dataset.areaReportId;
 const focusedAction=focused&&focusedCard?Array.from(focused.attributes||[]).find(a=>a.name.startsWith('data-'))?.name:null;
 const focusedSummary=focused?.matches?.('.report-more>summary');
 host.innerHTML=markup;vistoriaHistoryMarkup=markup;
 for(const menu of host.querySelectorAll('details.report-more')){
  const id=menu.closest('[data-area-report-id]')?.dataset.areaReportId;
  menu.open=vistoriaMoreOpen.has(id);
 }
 if(focusedId){
  const card=Array.from(host.querySelectorAll('[data-area-report-id]')).find(el=>el.dataset.areaReportId===focusedId);
  const next=focusedSummary?card?.querySelector('.report-more>summary'):focusedAction?card?.querySelector('['+focusedAction+']'):null;
  next?.focus({preventScroll:true});
 }
}
function vistoriaAreaName(value){return String(value||'').normalize('NFC').trim().replace(/\s+/g,' ').slice(0,80);}
function vistoriaAreaKey(value){return vistoriaAreaName(value).toLocaleLowerCase('pt-BR');}
// Shared rename aliases preserve report IDs, evidence and unsynchronized edits.
const VISTORIA_AREA_ALIAS_KEY='vistoria-shared-area-aliases-v1';
// Confirmed catalog names are also available on a freshly installed or offline device.
const VISTORIA_STANDARD_AREAS=new Map([['bv','BV INTS'],['dw','DW INTS'],['bvfr','BVFR INST'],['bvfr brit','BVFR/BVO'],['brit bvfr','BVFR/BVO'],['brit/bvo','BVFR/BVO'],['bvo','BVFR/BVO'],['britagem','BVFR/BVO'],['c210','BVFR/BVO'],['c240','BVFR/BVO']]);
const VISTORIA_STANDARD_LABELS=new Map(['BV INTS','DW INTS','BVFR INST','BVFR/BVO'].map(n=>[vistoriaAreaKey(n),n]));
let vistoriaAliasRaw=null,vistoriaAliasMap=new Map();
function vistoriaCanonicalAreaName(value){
 const initial=vistoriaAreaName(value);if(!initial)return '';
 let raw='[]';try{raw=localStorage.getItem(VISTORIA_AREA_ALIAS_KEY)||'[]';}catch{}
 if(raw!==vistoriaAliasRaw){
  vistoriaAliasRaw=raw;vistoriaAliasMap=new Map();
  try{for(const pair of JSON.parse(raw)){if(Array.isArray(pair)&&pair.length===2&&typeof pair[0]==='string'&&typeof pair[1]==='string'&&vistoriaAreaKey(pair[1]))vistoriaAliasMap.set(pair[0],pair[1]);}}catch{}
 }
 let name=initial;const seen=new Set();
 while(true){const key=vistoriaAreaKey(name),target=vistoriaAliasMap.get(key)||VISTORIA_STANDARD_AREAS.get(key);if(!target)break;if(seen.has(key)||seen.size>=100)return initial;seen.add(key);name=target;}
 return VISTORIA_STANDARD_LABELS.get(vistoriaAreaKey(name))||name;
}
function vistoriaReportArea(doc){
 const explicit=vistoriaCanonicalAreaName(doc?.meta?.reportArea);
 if(explicit)return explicit;
 const names=[...new Map((doc?.records||[]).map(p=>{const name=vistoriaCanonicalAreaName(p.area);return [vistoriaAreaKey(name),name];}).filter(([k])=>k)).values()];
 return names.length===1?names[0]:'';
}
function vistoriaAreaCatalog(rows=historyItems,custom){
 let saved=custom;
 if(!saved){try{saved=JSON.parse(localStorage.getItem(VISTORIA_AREA_KEY)||'[]')}catch{saved=[]}}
 const names=[...(Array.isArray(saved)?saved:[]),...rows.flatMap(r=>[vistoriaReportArea(r.document),])];
 const unique=new Map();for(const value of names){const name=vistoriaCanonicalAreaName(value),key=vistoriaAreaKey(name);if(key&&!unique.has(key))unique.set(key,name);}
 return [...unique.values()].sort((a,b)=>a.localeCompare(b,'pt-BR'));
}
function vistoriaAreaCompletion(rows,key){
 const points=rows.filter(r=>vistoriaAreaKey(vistoriaReportArea(r.document))===key&&!vistoriaLocalDraft(r)).flatMap(r=>r.document.records||[]);
 const total=points.length,done=points.filter(vistoriaPointClosed).length;
 return {total,done,rate:total?Math.round(100*done/total):null};
}
function vistoriaAreaCompletionHtml(rows,key){
 const {total,done,rate}=vistoriaAreaCompletion(rows,key);
 return '<span class="home-area-progress"><span class="home-area-progress-label">'+(rate===null?'Sem pontos':done+'/'+total+' pontos · '+rate+'%')+'</span>'+(rate===null?'':'<progress max="'+total+'" value="'+done+'" aria-label="Conclusão da área: '+rate+'%"></progress>')+'</span>';
}
function vistoriaGroupRows(rows,catalog){
 const groups=new Map(catalog.map(name=>[vistoriaAreaKey(name),{name,rows:[]}]));
 for(const row of rows){const area=vistoriaReportArea(row.document),key=vistoriaAreaKey(area);if(!groups.has(key))groups.set(key,{name:area||'Sem área definida',rows:[]});groups.get(key).rows.push(row);}
 return [...groups.entries()].sort(([a,x],[b,y])=>a===b?0:!a?1:!b?-1:x.name.localeCompare(y.name,'pt-BR'));
}
// Pastas de equipamento: referências ao mesmo ID, sem duplicar a vistoria.
const vistoriaTagOpen=new Map();
function vistoriaGroupTags(rows,showFinalized){
 const groups=new Map();
 for(const row of rows){
  const points=row.document?vistoriaHistoryPoints(row.document,showFinalized):[];
  const tags=new Set(points.map(p=>String(p.tag||'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleUpperCase('pt-BR')).filter(Boolean));
  if(!tags.size)tags.add('');
  for(const key of tags){
   if(!groups.has(key))groups.set(key,{name:key||'Sem TAG definida',rows:[]});
   groups.get(key).rows.push(row);
  }
 }
 return [...groups.entries()].sort(([a,x],[b,y])=>a===b?0:!a?1:!b?-1:x.name.localeCompare(y.name,'pt-BR'));
}
function vistoriaTagFolderKey(area,tag){return JSON.stringify([area,tag])}
function vistoriaAreaTodayHtml(rows){const count=new Set(rows.filter(r=>vistoriaIsToday(r)).map(r=>r.id)).size;return count?`<p class="vistoria-area-today" role="status">${count} ${count===1?'vistoria executada hoje':'vistorias executadas hoje'} nesta área</p>`:'';}
function vistoriaPointWasExecuted(p){
 if(!p)return false;
 const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
 if(normalize(p.status)==='nao executado')return false;
 const problem=normalize(p.problem);
 if(/^(?:rotina:\s*)?(?:nao executad[oa]|inspecao nao realizada|equipamento indisponivel\s*\/\s*inspecao nao realizada)\b/.test(problem))return false;
 if(p.inspectionType!=='Rotina')return Boolean(String(p.tag||'').trim()&&String(p.problem||'').trim());
 let list;try{list=typeof p.checklistData==='string'?JSON.parse(p.checklistData):p.checklistData;}catch{return false;}
 if(!Array.isArray(list)||!list.length)return false;
 if(list.some(item=>item?.access==='blocked'||normalize(item?.statusChoice)==='nao executado'))return false;
 return list.some(item=>['Conforme','Não conforme'].includes(item?.value));
}
function vistoriaIsToday(row,day=today()){return row?.document?.meta?.date===day&&Array.isArray(row.document.records)&&row.document.records.some(vistoriaPointWasExecuted);}
function vistoriaTodayFirst(a,b){return Number(vistoriaLaunchedToday(b))-Number(vistoriaLaunchedToday(a));}
function vistoriaFolderCounts(rows,tag=null,day=today()){
 const result={critical:0,pending:0,progress:0,closed:0,other:0,today:0},seen=new Set();
 for(const row of rows||[]){
  const doc=row?.document;if(!Array.isArray(doc?.records))continue;
  const id=row.id||row.entry?.row?.dataset?.reportId||doc;if(seen.has(id))continue;seen.add(id);
  const points=doc.records.filter(p=>tag===null||vistoriaTechnicalTag(p?.tag)===tag);
  if(points.length&&doc.meta?.date===day)result.today++;
  for(const p of points){
   if(vistoriaPointClosed(p)){result.closed++;continue;}
   if(p?.priority==='Crítica')result.critical++;
   else if(p?.status==='Pendente')result.pending++;
   else if(p?.status==='Em acompanhamento')result.progress++;
   else result.other++;
  }
 }
 return result;
}
function vistoriaFolderSignals(rows,tag=null){
 const c=vistoriaFolderCounts(rows,tag),labels=[];
 if(c.today)labels.push(['today',c.today+' de hoje']);
 if(c.critical)labels.push(['critical',c.critical+' '+(c.critical===1?'crítico':'críticos')]);
 if(c.pending)labels.push(['pending',c.pending+' '+(c.pending===1?'pendente':'pendentes')]);
 if(c.progress)labels.push(['progress',c.progress+' em acompanhamento']);
 if(c.other)labels.push(['other',c.other+' a revisar']);
 if(c.closed&&!c.critical&&!c.pending&&!c.progress&&!c.other)labels.push(['done','Sem pendências']);
 return labels;
}
function vistoriaFolderSignalsHtml(rows,tag=null){
 const labels=vistoriaFolderSignals(rows,tag);
 return labels.length?'<div class="vistoria-folder-signals" aria-label="Situação dos pontos">'+labels.map(([kind,label])=>'<span class="vistoria-folder-signal" data-signal="'+kind+'">'+esc(label)+'</span>').join('')+'</div>':'';
}
function vistoriaFolderSignalsDom(rows,tag=null){
 const box=document.createElement('div');box.className='vistoria-folder-signals';box.setAttribute('aria-label','Situação dos pontos');
 for(const [kind,label] of vistoriaFolderSignals(rows,tag)){const span=document.createElement('span');span.className='vistoria-folder-signal';span.dataset.signal=kind;span.textContent=label;box.append(span);}
 return box;
}
function vistoriaLaunchedToday(row,day=today()){return row?.document?.meta?.date===day&&Array.isArray(row.document.records)&&row.document.records.length>0;}
function vistoriaFolderTodayFirst(a,b){return Number(vistoriaFolderCounts(b[1].rows,b[0]).today>0)-Number(vistoriaFolderCounts(a[1].rows,a[0]).today>0);}
function vistoriaTagFoldersHtml(area,rows,showFinalized,card,searching){
 return vistoriaGroupTags(rows,showFinalized).sort(vistoriaFolderTodayFirst).map(([tag,group])=>{
  const key=vistoriaTagFolderKey(area,tag);
  return `<details class="vistoria-tag-group${vistoriaFolderCounts(group.rows,tag).today?' vistoria-folder-today':''}" data-tag-group="${esc(key)}" style="margin:8px 0 8px 12px;border:1px solid var(--line);border-radius:8px;padding:10px" ${searching||vistoriaTagOpen.get(key)===true?'open':''}><summary><b>📁 ${esc(vistoriaFolderName(area,tag,group.rows))}</b> <small>${group.rows.length} vistoria(s)</small>${vistoriaFolderSignalsHtml(group.rows,tag)}</summary><div>${tag?`<div class="actions"><button type="button" class="secondary" data-folder-rename="${esc(key)}">Renomear pasta</button><button type="button" class="secondary" data-folder-move="${esc(key)}">Mover para área</button><button type="button" class="danger" data-folder-delete="${esc(key)}">Excluir pasta</button></div>`:''}${[...group.rows].sort(vistoriaTodayFirst).map(card).join('')}</div></details>`;
 }).join('');
}

// Nomes de pastas são metadados de organização; o TAG técnico não é alterado.
function vistoriaTechnicalTag(value){return String(value||'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleUpperCase('pt-BR')}
function vistoriaFolderLabels(doc){try{const value=JSON.parse(doc?.meta?.folderLabels||'[]');return new Map(Array.isArray(value)?value.filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&typeof x[1]==='string'):[])}catch{return new Map()}}
function vistoriaFolderName(area,tag,rows){
 for(const row of [...rows,...historyItems]){if(vistoriaAreaKey(vistoriaReportArea(row.document))!==area)continue;const name=vistoriaFolderLabels(row.document).get(tag);if(name)return name;}
 return tag||'Sem TAG definida';
}
async function vistoriaRenameReport(id){
 return guarded(async()=>{
  await persistCurrent();
  const previous=await requestResult(db.transaction('reports').objectStore('reports').get(id));
  if(!previous)throw Error('Sincronize a vistoria antes de renomear.');
  const value=prompt('Novo nome da vistoria:',previous.document.meta.title||'Relatório de vistoria técnica');
  if(value===null)return;
  const title=String(value).trim().slice(0,160);
  if(!title)throw Error('Informe o nome da vistoria.');
  if(title===previous.document.meta.title)return;
  const tx=db.transaction(['reports','draft'],'readwrite'),done=transactionDone(tx),store=tx.objectStore('reports'),draft=tx.objectStore('draft');
  const [latest,marker,current]=await Promise.all([requestResult(store.get(id)),requestResult(draft.get('deleted-report:'+id)),requestResult(draft.get('current'))]);
  if(!latest||marker||JSON.stringify(latest.document)!==JSON.stringify(previous.document)){tx.abort();await done.catch(()=>{});throw Error('A vistoria foi alterada. Atualize e tente novamente.');}
  const next={...latest.document,meta:{...latest.document.meta,title}};
  store.put({...latest,updated:new Date().toISOString(),document:next});
  if(current?.reportId===id)draft.put({...current,meta:{...current.meta,title}},'current');
  await done;
  if(activeReportId===id)$('title').value=title;
  await refreshHistory();savedEvent();notify('Vistoria renomeada. ID e evidências preservados.');
 });
}
async function vistoriaEditFolder(action,area,tag){
 return guarded(async()=>{
  await persistCurrent();
  const rows=historyItems.filter(r=>vistoriaAreaKey(vistoriaReportArea(r.document))===area&&(!tag||r.document.records.some(p=>vistoriaTechnicalTag(p.tag)===tag)));
  const currentName=tag?vistoriaFolderName(area,tag,rows):vistoriaAreaCatalog().find(a=>vistoriaAreaKey(a)===area)||'';
  const moving=action==='move';
  const value=prompt(moving?'Área de destino (existente ou nova):\n'+vistoriaAreaCatalog().join(' · '):'Novo nome da pasta:',moving?'':currentName);
  if(value===null)return;
  const name=vistoriaAreaName(value);if(!name)throw Error('Informe um nome válido.');
  if(moving&&rows.some(r=>r.document.records.some(p=>vistoriaTechnicalTag(p.tag)!==tag)))throw Error('Há vistorias com outros TAGs nesta pasta. Mova essas vistorias individualmente para não deslocar outros equipamentos.');
  const destination=vistoriaAreaKey(name);
  if(!tag&&!moving&&destination!==area&&vistoriaAreaCatalog().some(a=>vistoriaAreaKey(a)===destination))throw Error('Já existe uma área com esse nome.');
  if(!moving&&tag&&historyItems.some(r=>vistoriaAreaKey(vistoriaReportArea(r.document))===area&&r.document.records.some(p=>{const k=vistoriaTechnicalTag(p.tag);return k&&k!==tag&&vistoriaAreaKey(vistoriaFolderName(area,k,[r]))===destination})))throw Error('Já existe uma pasta de equipamento com esse nome.');
  if(moving&&destination===area)return;
  if(!confirm((moving?'Mover a pasta e suas vistorias para ':'Renomear a pasta para ')+name+'? '+rows.length+' vistoria(s) serão atualizadas, inclusive as finalizadas. Fotos, IDs e TAGs técnicos serão preservados.'))return;
  if(!moving&&!tag&&destination!==area){
   // A rename is one shared catalog operation, not an edit of every report.
   // Leave existing reports untouched, including ones absent on this device.
   vistoriaQueueAreaChange('rename',currentName||area,name);
   notify('Renomeação enviada para sincronização com a equipe.');return;
  }
  const tx=db.transaction(['reports','draft'],'readwrite'),done=transactionDone(tx),store=tx.objectStore('reports'),draft=tx.objectStore('draft');
  const latestRows=await requestResult(store.getAll()),active=await requestResult(draft.get('current'));
  const changes=[];
  for(const row of rows){
   const latest=latestRows.find(r=>r.id===row.id);
   if(!latest||JSON.stringify(latest.document)!==JSON.stringify(row.document)){tx.abort();await done.catch(()=>{});throw Error('Uma vistoria foi alterada. Tente novamente.');}
   const marker=await requestResult(draft.get('deleted-report:'+row.id));
   if(marker){tx.abort();await done.catch(()=>{});throw Error('Uma vistoria foi excluída. Atualize a lista.');}
   const meta={...latest.document.meta};
   if(moving||!tag)meta.reportArea=name;
   else{const labels=vistoriaFolderLabels(latest.document);labels.set(tag,name);meta.folderLabels=JSON.stringify([...labels]);}
   changes.push({...latest,updated:new Date().toISOString(),document:{...latest.document,meta}});
  }
  for(const row of changes){store.put(row);if(active?.reportId===row.id)draft.put({...active,meta:row.document.meta},'current');}
  await done;
  const current=changes.find(r=>r.id===activeReportId);if(current){$('reportArea').value=current.document.meta.reportArea||'';$('folderLabels').value=current.document.meta.folderLabels||'';}
  if(moving||!tag){
   if(!tag&&!moving){let saved=[];try{saved=JSON.parse(localStorage.getItem(VISTORIA_AREA_KEY)||'[]')}catch{};localStorage.setItem(VISTORIA_AREA_KEY,JSON.stringify((Array.isArray(saved)?saved:[]).filter(a=>vistoriaAreaKey(a)!==area)));vistoriaAreaOpen.delete(area);}
   vistoriaRememberArea(name);if(!tag&&!moving&&destination!==area)vistoriaQueueAreaChange('delete',currentName||area);vistoriaQueueAreaChange('add',name);vistoriaAreaOpen.set(destination,true);
  }
  await refreshHistory();savedEvent();notify(moving?'Pasta movida.':'Pasta renomeada.');
 });
}
function vistoriaRefreshAreaOptions(){
 const list=$('vistoriaAreaOptions');if(!list)return;
 list.replaceChildren(...vistoriaAreaCatalog().map(name=>{const o=document.createElement('option');o.value=name;return o;}));
}
const VISTORIA_AREA_PENDING_KEY='vistoria-shared-area-operations-v1';
function vistoriaReadAreaArray(key){try{const rows=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(rows)?rows:[];}catch{return [];}}
function vistoriaQueueAreaChange(action,value,target){
 const name=vistoriaAreaName(value);if(!name)return;
 const pending=vistoriaReadAreaArray(VISTORIA_AREA_PENDING_KEY);
 pending.push({id:crypto.randomUUID(),action,name,...(action==='rename'?{target:vistoriaAreaName(target)}:{})});
 localStorage.setItem(VISTORIA_AREA_PENDING_KEY,JSON.stringify(pending));
 document.dispatchEvent(new CustomEvent('vistoria-areas-dirty'));
}
function vistoriaAreaSyncSnapshot(){
 const names=new Map();
 for(const raw of vistoriaReadAreaArray(VISTORIA_AREA_KEY)){const name=vistoriaCanonicalAreaName(raw);if(name)names.set(vistoriaAreaKey(name),name);}
 return {imports:[...names.values()],operations:vistoriaReadAreaArray(VISTORIA_AREA_PENDING_KEY).slice(0,100)};
}
function vistoriaApplySharedAreas(remote,sent){
 if(!Array.isArray(remote)||remote.some(row=>!row||!vistoriaAreaKey(row.name)||typeof row.deleted!=='boolean')||new Set(remote.map(row=>vistoriaAreaKey(row.name))).size!==remote.length)throw Error('Catálogo compartilhado inválido.');
 const done=new Set(sent.operations.map(o=>o.id)),pending=vistoriaReadAreaArray(VISTORIA_AREA_PENDING_KEY).filter(o=>!done.has(o.id));
 const known=new Set(sent.imports.map(vistoriaAreaKey)),merged=new Map();
 const remoteByKey=new Map(remote.map(row=>[vistoriaAreaKey(row.name),row]));
 const aliases=[];
 for(const row of remote){if(!row.renamed_to)continue;const from=vistoriaAreaKey(row.name),target=remoteByKey.get(row.renamed_to);if(!row.deleted||!target||from===vistoriaAreaKey(target.name))throw Error('Vínculo de renomeação incompleto. Catálogo local preservado.');aliases.push([from,vistoriaAreaName(target.name)]);}
 // Old names are permanent aliases. Never discard a confirmed mapping after a partial response.
 let prior=[];try{prior=JSON.parse(localStorage.getItem(VISTORIA_AREA_ALIAS_KEY)||'[]');}catch{}
 const incomingAliases=new Map(aliases);
 if(Array.isArray(prior)&&prior.some(pair=>Array.isArray(pair)&&pair.length===2&&!incomingAliases.has(pair[0])))throw Error('Resposta sem renomeações já confirmadas. Catálogo local preservado.');
 const aliasJson=JSON.stringify(aliases.sort((a,b)=>a[0].localeCompare(b[0]))),aliasChanged=localStorage.getItem(VISTORIA_AREA_ALIAS_KEY)!==aliasJson;
 localStorage.setItem(VISTORIA_AREA_ALIAS_KEY,aliasJson);
 for(const row of remote)if(!row.deleted&&vistoriaAreaKey(row.name))merged.set(vistoriaAreaKey(row.name),vistoriaAreaName(row.name));
 // Preserve local changes made while the request was in flight.
 for(const name of vistoriaReadAreaArray(VISTORIA_AREA_KEY)){const canonical=vistoriaCanonicalAreaName(name),key=vistoriaAreaKey(canonical);if(key&&!known.has(key)&&!remoteByKey.get(key)?.deleted)merged.set(key,canonical);}
 for(const op of pending){const canonical=vistoriaCanonicalAreaName(op.name),key=vistoriaAreaKey(canonical);if(op.action==='delete')merged.delete(key);else if(op.action==='add'&&key)merged.set(key,canonical);}
 // Normalize every entry again, including edits arriving while the catalog was in flight.
 const canonical=new Map();
 for(const value of merged.values()){const name=vistoriaCanonicalAreaName(value),key=vistoriaAreaKey(name),row=remoteByKey.get(key);if(key&&(!row?.deleted||pending.some(op=>op.action==='add'&&vistoriaAreaKey(op.name)===key&&!row.renamed_to)))canonical.set(key,name);}
 const names=[...canonical.values()].sort((a,b)=>a.localeCompare(b,'pt-BR'));
 localStorage.setItem(VISTORIA_AREA_PENDING_KEY,JSON.stringify(pending));
 const next=JSON.stringify(names);
 if(aliasChanged||localStorage.getItem(VISTORIA_AREA_KEY)!==next){localStorage.setItem(VISTORIA_AREA_KEY,next);vistoriaRefreshAreaOptions();if(historyReady){renderHistory();refreshVistoriaCloudStatuses();}}
 for(const op of sent.operations.filter(o=>o.action==='rename')){
  const actual=vistoriaCanonicalAreaName(op.name),wanted=vistoriaCanonicalAreaName(op.target);
  if(vistoriaAreaKey(actual)!==vistoriaAreaKey(wanted))notify('Renomeação de '+op.name+' não aplicada: o catálogo mudou em outro aparelho. Nome atual: '+actual+'.');
  else notify('Área sincronizada como '+actual+' em todos os aparelhos conectados.');
 }
}
function vistoriaRememberArea(value){
 const name=vistoriaCanonicalAreaName(value);if(!name)throw Error('Informe o nome da área.');
 const match=vistoriaAreaCatalog().find(a=>vistoriaAreaKey(a)===vistoriaAreaKey(name));
 let saved;try{saved=JSON.parse(localStorage.getItem(VISTORIA_AREA_KEY)||'[]')}catch{saved=[]}
 if(!Array.isArray(saved))saved=[];
 if(!saved.some(a=>vistoriaAreaKey(a)===vistoriaAreaKey(name)))localStorage.setItem(VISTORIA_AREA_KEY,JSON.stringify([...saved,match||name]));
 return match||name;
}
function vistoriaCreateArea(){
 const value=prompt('Nome da nova área (ex.: Britagem, Moagem, Flotação):');if(value===null)return;
 try{const name=vistoriaRememberArea(value);vistoriaQueueAreaChange('add',name);renderHistory();refreshVistoriaCloudStatuses();notify('Área disponível: '+name+' · sincronização com a equipe.');}catch(e){notify(e.message);}
}
// Excluir uma pasta significa mover suas vistorias para a lixeira, nunca apagar definitivamente.
let vistoriaFolderDeleteBusy=false;
function vistoriaFolderDeleteSelection(rows,area,tag=''){
 return rows.filter(r=>vistoriaAreaKey(vistoriaReportArea(r.document))===area&&(!tag||r.document.records.some(p=>vistoriaTechnicalTag(p.tag)===tag)));
}
async function vistoriaDeleteFolder(area,tag=''){
 if(vistoriaFolderDeleteBusy||historyBusy||busy||!historyReady)return notify('Aguarde a conclusão da operação atual.');
 if(!area&&!tag)return;
 vistoriaFolderDeleteBusy=true;
 try{
  await persistCurrent();
  const selected=vistoriaFolderDeleteSelection(historyItems,area,tag);
  const name=tag?vistoriaFolderName(area,tag,selected):vistoriaAreaCatalog().find(a=>vistoriaAreaKey(a)===area)||area;
  const mixed=tag?selected.filter(r=>r.document.records.some(p=>vistoriaTechnicalTag(p.tag)!==tag)).length:0;
  const shared=selected.filter(r=>window.VistoriaTeamTrash?.known(r.id)).length;
  if(!confirm('Excluir '+name+'? '+selected.length+' vistoria(s), inclusive finalizadas, serão movidas para a lixeira com fotos e histórico. '+(shared?shared+' vistoria(s) compartilhada(s) serão excluídas em todos os aparelhos e poderão ser restauradas durante 30 dias. ':'')+(mixed?'ATENÇÃO: '+mixed+' vistoria(s) também contêm outros TAGs e serão movidas integralmente. ':'')+'Nenhuma exclusão definitiva será realizada agora.'))return;
  const failed=[];
  for(const row of selected){
   try{
    const latest=await requestResult(db.transaction('reports').objectStore('reports').get(row.id));
    if(!latest)continue;
    if(JSON.stringify(latest.document)!==JSON.stringify(row.document))throw Error('Vistoria alterada durante a operação.');
    if(window.VistoriaTeamTrash?.known(row.id))await window.VistoriaTeamTrash.move(row.id);
    else if(window.VistoriaLocalTrash?.move)await window.VistoriaLocalTrash.move(row.id,{confirmed:true});
    else throw Error('Lixeira indisponível.');
   }catch(e){failed.push(row.id);}
  }
  await refreshHistory();
  const remaining=vistoriaFolderDeleteSelection(historyItems,area,tag);
  if(!tag&&!remaining.length&&!failed.length){
   let saved=[];try{saved=JSON.parse(localStorage.getItem(VISTORIA_AREA_KEY)||'[]')}catch{}
   localStorage.setItem(VISTORIA_AREA_KEY,JSON.stringify((Array.isArray(saved)?saved:[]).filter(a=>vistoriaAreaKey(a)!==area)));
   vistoriaAreaOpen.delete(area);vistoriaQueueAreaChange('delete',name);
  }
  renderHistory();refreshVistoriaCloudStatuses();await window.refreshTrash?.();
  notify(failed.length||remaining.length?'Exclusão parcial: '+remaining.length+' vistoria(s) ainda nesta pasta. Confira a sincronização e tente novamente.':'Pasta excluída. '+selected.length+' vistoria(s) encaminhadas à lixeira.');
 }catch(e){notify('Não foi possível excluir a pasta: '+e.message);}
 finally{vistoriaFolderDeleteBusy=false;}
}
async function vistoriaDeleteArea(key){if(key)return vistoriaDeleteFolder(key);}
async function vistoriaMoveArea(id,destination){
 return guarded(async()=>{
  await persistCurrent();
  const previous=await requestResult(db.transaction('reports').objectStore('reports').get(id));
  if(!previous)throw Error('Sincronize a vistoria antes de mover.');
  const current=vistoriaReportArea(previous.document),names=vistoriaAreaCatalog();
  const value=destination===undefined?prompt('Área de destino (escolha uma existente ou digite uma nova):\n'+names.join(' · '),current):destination;
  if(value===null)return;
  const area=vistoriaRememberArea(value);
  if(vistoriaAreaKey(area)===vistoriaAreaKey(current)&&previous.document.meta.reportArea)return;
  const tx=db.transaction(['reports','draft'],'readwrite'),done=transactionDone(tx),store=tx.objectStore('reports'),draft=tx.objectStore('draft');
  let changed=false;
  const req=store.get(id);
  req.onsuccess=()=>{
   const latest=req.result;if(!latest||JSON.stringify(latest.document)!==JSON.stringify(previous.document))return;
   const marker=draft.get('deleted-report:'+id);
   marker.onsuccess=()=>{
    if(marker.result)return;
    const next={...latest.document,meta:{...latest.document.meta,reportArea:area}};
    const current=draft.get('current');
    current.onsuccess=()=>{
     store.put({...latest,updated:new Date().toISOString(),document:next});
     if(current.result?.reportId===id)draft.put({...current.result,meta:{...current.result.meta,reportArea:area}},'current');
     changed=true;
    };
   };
  };
  await done;if(!changed)throw Error('A vistoria foi alterada. Tente novamente.');
  if(activeReportId===id)$('reportArea').value=area;
  await refreshHistory();savedEvent();notify('Vistoria movida para '+area+'. Os pontos e o ID foram preservados.');
 });
}

// Após salvar um ponto como Corrigido, conclui automaticamente a vistoria apenas
// quando TODOS os pontos estão encerrados. Não descarta rascunhos nem altera fotos/IDs.
function vistoriaFinalizeOnSavedCorrection(savedStatus,doc,stamp){
 if(savedStatus!=='Corrigido'||!doc?.records?.length)return false;
 if(!vistoriaAllPointsClosed(doc)||vistoriaHasNewDraft(doc)||doc.pending?.editing!=null)return false;
 if(doc.meta?.finalizedAt)return false;
 doc.meta.finalizedAt=stamp;
 doc.meta.reopenedAt='';
 return true;
}
// Finalização da vistoria: no clique, salva a edição aberta, marca pontos como corrigidos e preserva evidências.
function vistoriaAllPointsClosed(doc){
 return !!doc?.records?.length&&doc.records.every(vistoriaPointClosed);
}
function vistoriaPointClosed(p){return ['Corrigido','Sem pendência'].includes(p?.status);}
function vistoriaClosedPointCount(doc){return (doc?.records||[]).filter(vistoriaPointClosed).length;}
function vistoriaPointMatchesSituation(p,mode){
 if(mode===true||mode==='__all')return true;
 if(mode==='__finalized')return vistoriaPointClosed(p);
 if(!mode)return !vistoriaPointClosed(p);
 return p?.status===mode;
}
function vistoriaHistoryPoints(doc,show){return (doc?.records||[]).filter(p=>vistoriaPointMatchesSituation(p,show));}
function vistoriaHasNewDraft(doc){
 const p=doc?.pending;
 return !!p&&p.editing==null&&!!(p.fields?.tag||p.fields?.problem||p.fields?.pointWorkOrder||p.photos?.length);
}
// Zero points do not constitute a completed inspection. Preserve deletion history and shared IDs.
function vistoriaLocalDraft(row){
 const doc=row?.document;
 return Array.isArray(doc?.records)&&doc.records.length===0&&!doc.deletedPoints?.length&&!window.VistoriaTeamTrash?.known(row.id);
}
// Only abandoned, exclusively local drafts are eligible for automatic cleanup.
const VISTORIA_DRAFT_TTL=24*60*60*1000;
function vistoriaDraftExpired(row,now,protectedIds,activeId){
 const stamp=Date.parse(row?.updated||'');
 return !!row?.id&&row.id!==activeId&&!protectedIds.has(row.id)&&vistoriaLocalDraft(row)&&!row.document.meta?.finalizedAt&&row.document.pending?.editing==null&&Number.isFinite(stamp)&&stamp<=now-VISTORIA_DRAFT_TTL;
}
// A login, library/area check or front indicator must not indefinitely block local cleanup.
function vistoriaDraftSyncBusy(){
 const cloud=window.VistoriaGoogleDrive;
 return cloud?.isReportSyncBusy?.()??cloud?.isSyncBusy?.()??false;
}
function vistoriaDraftProtectedIds(){
 const localCopies=new Set(JSON.parse(localStorage.getItem('vistoria-team-local-copy-ids')||'[]'));
 // Explicitly local copies are not shared reports. Team/queue/conflict evidence still vetoes expiry.
 return new Set(JSON.parse(localStorage.getItem('vistoria-team-known-ids')||'[]').filter(id=>!localCopies.has(id)));
}
// A verified personal Drive backup is not a pending synchronization. Local archival preserves the cloud file.
function vistoriaDraftStorageProtection(storage,protectedIds){
 const reasons=new Map([...protectedIds].map(id=>[id,'Vínculo com a equipe: protegido.']));
 for(let i=0;i<storage.length;i++){
  const key=storage.key(i);
  if(key?.startsWith('vistoria-team-baseline:')){
   for(const id of Object.keys(JSON.parse(storage.getItem(key)||'{}'))){protectedIds.add(id);reasons.set(id,'Histórico de revisão da equipe: protegido.');}
  }else if(key?.startsWith('vistoria-google-drive:syncMap:')||key==='vistoria-google-drive:syncMap'){
   for(const [id,value] of Object.entries(JSON.parse(storage.getItem(key)||'{}'))){
    // A hash is evidence of a completed personal backup; a conflict marker or unknown format is not.
    if(typeof value==='string'&&/^[a-f0-9]{64}$/.test(value))continue;
    protectedIds.add(id);reasons.set(id,'Conflito ou histórico do Drive sem confirmação: protegido.');
   }
  }else if(key?.startsWith('vistoria-upload:')){
   const id=key.split(':').at(-1);protectedIds.add(id);reasons.set(id,'Evidência de envio: protegido.');
  }
 }
 return reasons;
}
let draftCleanupRunning=false,draftCleanupTimer=null,draftCleanupStatus='Aguardando verificação local.';
const draftCleanupReasons=new Map();
function paintDraftCleanupStatus(){
 for(const el of document.querySelectorAll('[data-draft-cleanup-status]'))el.textContent=draftCleanupStatus;
 for(const el of document.querySelectorAll('[data-draft-cleanup-reason]'))el.textContent=draftCleanupReasons.get(el.dataset.draftCleanupReason)||'';
}
function scheduleDraftCleanup(){
 // Do not keep postponing the first available idle window on frequent sync events.
 if(draftCleanupTimer!==null)return;
 draftCleanupTimer=setTimeout(()=>{draftCleanupTimer=null;void expireLocalDrafts();},0);
}
if(typeof window!=='undefined')window.VistoriaScheduleDraftCleanup=scheduleDraftCleanup;
async function expireLocalDrafts({startup=false}={}){
 if(draftCleanupRunning||!db||(!startup&&!historyReady)||!window.VistoriaTeamTrash||!window.VistoriaBackground?.list)return 0;
 if((!startup&&(historyBusy||busy||saveTimer))||vistoriaDraftSyncBusy()){
  draftCleanupStatus='Limpeza aguardando salvamento ou sincronização.';paintDraftCleanupStatus();return 0;
 }
 draftCleanupRunning=true;
 try{
  if(!startup)await persistQueue.catch(()=>{});
  const protectedIds=vistoriaDraftProtectedIds();
  const protectionReasons=vistoriaDraftStorageProtection(localStorage,protectedIds);
  // Read only queue keys where possible, not all pending photos/documents at once.
  const queue=window.VistoriaBackground;
  const queueIds=queue.listIds?await queue.listIds():(await window.VistoriaBackground.list()).map(job=>job.id);
  for(const id of queueIds){protectedIds.add(id);protectionReasons.set(id,'Fila ou recibo de sincronização: protegido.');}
  if((!startup&&(historyBusy||busy||saveTimer))||vistoriaDraftSyncBusy()){
   draftCleanupStatus='Limpeza aguardando salvamento ou sincronização.';paintDraftCleanupStatus();return 0;
  }
  const now=Date.now(),tx=db.transaction(['reports','draft','trash'],'readwrite'),done=transactionDone(tx),store=tx.objectStore('reports'),draft=tx.objectStore('draft'),trash=tx.objectStore('trash');
  let count=0;const current=draft.get('current'),keys=draft.getAllKeys(),trashed=trash.getAllKeys(),reasons=new Map();
  // Cursor avoids cloning all reports and their photos in one huge IndexedDB response.
  trashed.onsuccess=()=>{
   const currentId=current.result?.reportId,trashIds=new Set(trashed.result||[]);
   const protectedKeys=(keys.result||[]).filter(k=>typeof k==='string'&&/^(?:team-sync-base:|team-conflict:|team-trash-archive:|deleted-report:)/.test(k));
   const request=store.openCursor();
   request.onsuccess=()=>{
    const cursor=request.result;if(!cursor)return;
    const row=cursor.value;
    try{
     if((!startup&&(historyBusy||busy||saveTimer))||vistoriaDraftSyncBusy()){tx.abort();return;}
     if(vistoriaLocalDraft(row)){
      const stamp=Date.parse(row.updated||'');
      if(row.id===activeReportId||row.id===currentId)reasons.set(row.id,'Rascunho aberto: protegido.');
      else if(protectedIds.has(row.id))reasons.set(row.id,protectionReasons.get(row.id)||'Vínculo com a equipe: protegido.');
      else if(trashIds.has(row.id))reasons.set(row.id,'Cópia já na lixeira: requer revisão.');
      else if(protectedKeys.some(k=>k.endsWith(':'+row.id)||k.includes(':'+row.id+':')))reasons.set(row.id,'Base de revisão ou conflito registrado: protegido.');
      else if(!Number.isFinite(stamp))reasons.set(row.id,'Data de última alteração indisponível: preservado.');
      else if(stamp>now-VISTORIA_DRAFT_TTL)reasons.set(row.id,'Aguardando 24h desde a última alteração.');
      else if(vistoriaDraftExpired(row,now,protectedIds,activeReportId)&&!(row.id===currentId||trashIds.has(row.id))&&!window.VistoriaTeamTrash.known(row.id)){
       trash.put({...row,deletedAt:new Date(now).toISOString(),draftExpired:true});
       cursor.delete();draft.put(true,'deleted-report:'+row.id);count++;
      }else reasons.set(row.id,'Registro em edição ou com histórico: preservado.');
     }
     cursor.continue();
    }catch(e){try{tx.abort();}catch{}}
   };
  };
  await done;
  const reasonsChanged=JSON.stringify([...draftCleanupReasons])!==JSON.stringify([...reasons]);
  draftCleanupReasons.clear();for(const [id,reason] of reasons)draftCleanupReasons.set(id,reason);
  draftCleanupStatus='Última verificação: '+new Date(now).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})+' · '+count+' movido(s) para a lixeira.';
  if(count&&!startup){await refreshHistory();if(window.refreshTrash)await window.refreshTrash();savedEvent();notify(count+' rascunho(s) com mais de 24 horas movido(s) para a lixeira local.');}
  if(!count&&!startup&&reasonsChanged&&historyReady&&!historyBusy&&!busy)renderHistory();
  paintDraftCleanupStatus();return count;
 }catch(e){draftCleanupStatus='Limpeza adiada: armazenamento ou sincronização indisponível. Os dados foram preservados.';paintDraftCleanupStatus();console.warn('Limpeza de rascunhos adiada:',e);return 0;}
 finally{draftCleanupRunning=false;}
}
function vistoriaReportStatus(doc){
 if(!doc||!Array.isArray(doc.records))return {kind:'unknown',label:'Status indisponível'};
 if(doc.records.some(p=>p?.status==='Pendente'))return {kind:'pending',label:'Pendente'};
 if(vistoriaAllPointsClosed(doc)&&!vistoriaHasNewDraft(doc))return doc.meta?.reopenedAt&&!doc.meta?.finalizedAt?{kind:'progress',label:'Em revisão'}:{kind:'done',label:'Finalizada'};
 if(!doc.records.length)return {kind:'progress',label:'Não iniciada'};
 return {kind:'progress',label:'Em acompanhamento'};
}
function vistoriaStatusHtml(doc){
 const {kind,label}=vistoriaReportStatus(doc);
 const closed=vistoriaClosedPointCount(doc);
 return '<span class="vistoria-status" data-status-kind="'+kind+'" data-finalized-points="'+closed+'"><span class="vistoria-status-dot" aria-hidden="true"></span>'+label+(closed?' · '+closed+' ponto(s) finalizado(s)':'')+'</span>';
}
function vistoriaStatusAction(doc){
 return vistoriaReportStatus(doc).kind==='done'?'Reabrir vistoria':'Marcar como finalizada';
}
function vistoriaVisible(doc,showFinalized){
 if(showFinalized===true||showFinalized==='__all')return true;
 if(!showFinalized)return vistoriaReportStatus(doc).kind!=='done';
 return (doc?.records||[]).some(p=>vistoriaPointMatchesSituation(p,showFinalized));
}
function refreshVistoriaCloudStatuses(){
 const lists=new Set();
 for(const card of document.querySelectorAll('.cloud-report-card[data-report-id]')){
  const indicator=card.querySelector('[data-vistoria-status]'),button=card.querySelector('[data-finalize-cloud-report]');
  if(!indicator)continue;
  const row=historyItems.find(r=>r.id===card.dataset.reportId),doc=row?.document;
  indicator.innerHTML=vistoriaStatusHtml(doc);
  if(button){button.textContent=vistoriaStatusAction(doc);button.disabled=!doc;button.hidden=!!doc&&!doc.records?.length;}const area=card.querySelector('[data-report-area-label]');if(area)area.textContent=vistoriaReportArea(doc)||'Sem área definida';const move=card.querySelector('[data-move-cloud-area]');if(move)move.disabled=!doc;
  const list=card.closest('.cloud-report-list');if(list)lists.add(list);
 }
 for(const list of lists)list.dispatchEvent(new Event('vistoria-status-refresh'));
}
function vistoriaPrepareFinalization(doc,stamp){
  if(!doc?.records?.length)throw Error('Adicione pelo menos um ponto antes de finalizar a vistoria.');
  const next=structuredClone(doc);
  if(vistoriaHasNewDraft(next))throw Error('Salve o novo ponto antes de finalizar. Nenhum rascunho será descartado.');
  const edit=next.pending?.editing;
  if(edit!=null){
    if(!Number.isInteger(edit)||!next.records[edit])throw Error('Não foi possível identificar o ponto em edição. Salve o ponto antes de finalizar.');
    const fields=next.pending.fields||{},updated={...next.records[edit]};
    for(const key of itemKeys)if(Object.prototype.hasOwnProperty.call(fields,key))updated[key]=String(fields[key]??'').trim();
    if(!updated.tag||!updated.area||!updated.problem)throw Error('Informe TAG, área e condição encontrada no ponto em edição antes de finalizar.');
    updated.photos=structuredClone(next.pending.photos??updated.photos??[]);
    next.records[edit]=updated;
  }
  next.records=next.records.map(point=>{
    if(vistoriaPointClosed(point))return point;
    return {...point,status:'Corrigido',completionDate:point.completionDate||today()};
  });
  next.meta={...next.meta,finalizedAt:stamp,reopenedAt:''};
  next.pending={...next.pending,editing:null,photos:[],fields:Object.fromEntries(itemKeys.map(key=>[key,'']))};
  return next;
}
async function setVistoriaFinalized(id){
 return guarded(async()=>{
  await persistCurrent();
  const previous=await requestResult(db.transaction('reports').objectStore('reports').get(id));
  if(!previous)throw Error('Vistoria não encontrada neste aparelho. Sincronize a nuvem.');
  const reopen=vistoriaReportStatus(previous.document).kind==='done';
  if(reopen){
   if(!confirm('Abrir esta vistoria para reavaliar os pontos? Altere a situação do ponto que precisa ser reaberto.'))return;
   const reopened=structuredClone(previous.document);reopened.meta.finalizedAt='';reopened.meta.reopenedAt=new Date().toISOString();
   reset();activeReportId=previous.id;fill(reopened);
   if(window.openSavedPointEditor)window.openSavedPointEditor();
   await persistCurrent();
   notify('Vistoria aberta. Altere a situação do ponto para reabrir a pendência.');
   ($('identification')||$('meta')).scrollIntoView({behavior:'smooth'});
   return;
  }
  const stamp=new Date().toISOString();
  const next=vistoriaPrepareFinalization(previous.document,stamp);
  const tx=db.transaction(['reports','draft'],'readwrite'),done=transactionDone(tx),store=tx.objectStore('reports'),draft=tx.objectStore('draft');
  let changed=false;
  const req=store.get(id);
  req.onsuccess=()=>{
   const latest=req.result;
   if(!latest||JSON.stringify(latest.document)!==JSON.stringify(previous.document))return;
   const marker=draft.get('deleted-report:'+id);
   marker.onsuccess=()=>{
    if(marker.result)return;
    const current=draft.get('current');
    current.onsuccess=()=>{
     store.put({...latest,updated:new Date().toISOString(),document:next});
     if(current.result?.reportId===id)draft.put({...next,reportId:id},'current');
     changed=true;
    };
   };
  };
  await done;
  if(!changed)throw Error('A vistoria foi alterada durante a operação. Atualize e tente novamente.');
  if(activeReportId===id){reset();fill(next);}
  await refreshHistory();savedEvent();
  notify('Vistoria finalizada e pontos marcados como corrigidos. Use Mostrar finalizadas para consultá-la.');
  maybeReturnFinalizedWeekly(id,next);
 });
}
function readReportRows(){
 // Read large photo reports individually within one consistent IndexedDB transaction.
 return new Promise((resolve,reject)=>{
  const rows=[],tx=db.transaction('reports'),cursor=tx.objectStore('reports').openCursor();
  cursor.onsuccess=()=>{const entry=cursor.result;if(entry){rows.push(entry.value);entry.continue();}};
  tx.oncomplete=()=>resolve(rows);
  tx.onabort=()=>reject(tx.error||cursor.error||Error('Leitura local interrompida.'));
 });
}
async function refreshHistory(){const rows=await readReportRows();historyItems=rows.sort((a,b)=>b.updated.localeCompare(a.updated));renderHistory();vistoriaRefreshAreaOptions();refreshVistoriaCloudStatuses();document.dispatchEvent(new CustomEvent('vistoria-history-refreshed'))}
// History must work even if the optional checklist script is not yet loaded or cached.
function vistoriaHistoryMatchesFilters(d,status=$('filterStatus')?.value){
 const area=String($('filterArea')?.value||'').trim().toLowerCase(),priority=$('filterPriority')?.value||'',anyStatus=!status||status==='__all';
 return (!area&&!priority&&anyStatus)||(d?.records||[]).some(r=>(!area||String(r.area||'').toLowerCase().includes(area)||vistoriaReportArea(d).toLowerCase().includes(area))&&(!priority||r.priority===priority)&&(status==='__all'||vistoriaPointMatchesSituation(r,status)));
}
function renderHistory(){const query=$('historySearch').value.trim().toLocaleLowerCase('pt-BR');const matching=historyItems.filter(r=>vistoriaHistoryMatchesFilters(r.document,'__all')).filter(r=>[r.document.meta.author,r.document.meta.title,r.document.meta.number,r.document.meta.workOrder,r.document.meta.date,vistoriaReportArea(r.document),r.document.meta.objective,r.document.pending?.fields?.pointWorkOrder,r.document.pending?.fields?.tag,...r.document.records.flatMap(v=>[v.tag,v.area,v.pointWorkOrder,v.completionBy,v.owner,v.equipment,v.problem])].join(' ').toLocaleLowerCase('pt-BR').includes(query));const showFinalized=$('filterStatus').value;const rows=matching.filter(r=>vistoriaHistoryMatchesFilters(r.document,showFinalized)&&vistoriaVisible(r.document,showFinalized)).sort(vistoriaTodayFirst);vistoriaUpdateSituationCount($('filterStatus'),matching.reduce((sum,r)=>sum+vistoriaClosedPointCount(r.document),0));const host=$('historyList');for(const d of host.querySelectorAll('details[data-area-group]'))vistoriaAreaOpen.set(d.dataset.areaGroup,d.open);for(const d of host.querySelectorAll('details[data-tag-group]'))vistoriaTagOpen.set(d.dataset.tagGroup,d.open);const drafts=rows.filter(vistoriaLocalDraft);const previousDrafts=host.querySelector('details[data-local-drafts]');if(previousDrafts)vistoriaDraftsOpen=previousDrafts.open;const previousProtected=host.querySelector('details[data-protected-drafts]');if(previousProtected)vistoriaProtectedDraftsOpen=previousProtected.open;const catalog=vistoriaAreaCatalog();const groups=vistoriaGroupRows(rows.filter(r=>!vistoriaLocalDraft(r)),catalog);const card=r=>{const d=r.document,draft=vistoriaLocalDraft(r),draftTitle=d.meta.title||'Relatório de vistoria',remotePreserved=draft&&/\s*\(versão remota preservada\)$/i.test(draftTitle);return `<div class="entry${vistoriaLaunchedToday(r)?' vistoria-today':''}" data-area-report-id="${esc(r.id)}"${draft?' data-local-draft="true"':''}><span class="area-drag-handle" draggable="true" title="Arraste para outra área" aria-hidden="true">⠿</span><h3>${esc(remotePreserved?draftTitle.replace(/\s*\(versão remota preservada\)$/i,'')||'Relatório de vistoria':draftTitle)}</h3>${remotePreserved?'<span class="draft-remote-label">Versão remota preservada</span>':''}${vistoriaLaunchedToday(r)?'<span class="vistoria-today-label">'+(vistoriaIsToday(r)?'Executada hoje':'Vistoria de hoje')+'</span>':''}<p class="report-reference">${esc(d.meta.number||'')}</p><p class="report-technician"><b>Técnico:</b> ${esc(String(d.meta.author||'').trim()||'Não informado')}${draft?' · '+esc(datefmt(d.meta.date)):''}</p>${draft?'<span class="vistoria-local-draft-label">Rascunho local · 0 pontos</span>':vistoriaStatusHtml(d)+vistoriaFolderSignalsHtml([r])}${draft?`<p class="muted draft-protection-reason" data-draft-cleanup-reason="${esc(r.id)}">${esc(draftCleanupReasons.get(r.id)||'')}</p><p class="muted draft-last-change">Última alteração: ${esc(Number.isFinite(Date.parse(r.updated))?new Date(r.updated).toLocaleString('pt-BR'):'não informada')}</p>`:''}${draft?(r.id===activeReportId&&window.VistoriaExplicitEdit?.active()?'<p class="draft-active"><b>Em edição</b></p>':''):`<p>${esc(datefmt(d.meta.date))} · ${d.records.length} ponto(s)${r.id===activeReportId&&window.VistoriaExplicitEdit?.active()?' · <b>Em edição</b>':''}</p><p class="muted">${esc(vistoriaHistoryPoints(d,showFinalized).map(v=>v.tag).slice(0,5).join(' · '))}</p>`}<div class="actions">${draft?'':`<button type="button" data-review-report="${esc(r.id)}">Ver relatório</button>`}<button type="button" class="secondary" data-open-report="${esc(r.id)}">${draft?'Continuar rascunho':'Abrir / editar'}</button>${d.records.length?`<button type="button" class="secondary vistoria-finalize-action" data-finalize-report="${esc(r.id)}">${vistoriaStatusAction(d)}</button>`:''}${draft?`<button type="button" class="danger" data-remove-report="${esc(r.id)}">Descartar rascunho</button>`:''}<details class="report-more"><summary>Mais opções</summary><div class="report-more-actions"><button type="button" class="secondary" data-rename-report="${esc(r.id)}">Renomear vistoria</button><button type="button" class="secondary" data-move-report-area="${esc(r.id)}">Mover para área</button><button type="button" class="secondary" data-duplicate-report="${esc(r.id)}">Duplicar vistoria</button><button type="button" class="danger" data-remove-report="${esc(r.id)}">Mover para lixeira</button></div></details></div></div>`};const markup=groups.length?groups.map(([key,group])=>`<details class="vistoria-area-group" data-area-group="${esc(key)}" ${query||vistoriaAreaOpen.get(key)===true?'open':''}><summary><span class="vistoria-area-summary-title">${esc(group.name)}${vistoriaFolderSignalsHtml(group.rows)}${vistoriaAreaCompletionHtml(historyItems,key)}</span><small class="vistoria-area-count">${group.rows.length} vistoria(s)</small></summary><div class="vistoria-area-body">${vistoriaAreaTodayHtml(group.rows)}${key?`<div class="area-folder-actions"><button type="button" class="secondary" data-rename-area="${esc(key)}">Renomear área</button><button type="button" class="danger" data-delete-area="${esc(key)}">Excluir área</button></div>`:''}${vistoriaTagFoldersHtml(key,group.rows,showFinalized,card,!!query)||'<p class="muted">Nenhuma vistoria visível nesta área.</p>'}</div></details>`).join(''):`<p class="empty">${query?'Nenhum formulário encontrado.':'Seus formulários aparecerão aqui ao preencher a vistoria.'}</p>`;const protectedDrafts=drafts.filter(r=>Date.parse(r.updated)<=Date.now()-VISTORIA_DRAFT_TTL&&draftCleanupReasons.has(r.id)&&!draftCleanupReasons.get(r.id).startsWith('Aguardando'));const protectedIds=new Set(protectedDrafts.map(r=>r.id));const normalDrafts=drafts.filter(r=>!protectedIds.has(r.id));const draftSection=(rows,protectedGroup)=>rows.length?`<details class="vistoria-area-group vistoria-drafts-group" ${protectedGroup?'data-protected-drafts':'data-local-drafts'} ${query||(protectedGroup?vistoriaProtectedDraftsOpen:vistoriaDraftsOpen)?'open':''}><summary><span class="vistoria-area-summary-title">${protectedGroup?'Rascunhos protegidos':'Rascunhos'}</span><small class="vistoria-area-count">${rows.length} rascunho(s)</small></summary><div class="vistoria-area-body"><p class="muted" data-draft-cleanup-status>${esc(draftCleanupStatus)}</p>${protectedGroup?'<p class="muted">Registro protegido: a limpeza automática aguarda segurança dos dados.</p>':'<p class="muted draft-retention-note">Rascunhos sem pontos: arquivo automático após 24h sem alteração.</p>'}${rows.map(card).join('')}</div></details>`:'';vistoriaReplaceHistoryMarkup(host,(groups.length||!drafts.length?markup:'')+draftSection(normalDrafts,false)+draftSection(protectedDrafts,true));vistoriaRefreshAreaOptions()}
function blankReport(){records=[];reset();$('title').value='Relatório de vistoria técnica';['reportArea','folderLabels','finalizedAt','reopenedAt','number','workOrder','objective','conclusion','revision','approver','approvalDate','homologator','homologDate','revisionNote'].forEach(k=>$(k).value='');$('date').value=today();activeReportId=newId();render()}
async function guarded(action){if(busy||historyBusy)return notify('Aguarde a operação em andamento.');if(!historyReady)return notify('O armazenamento ainda não está disponível.');historyBusy=true;try{await action()}catch(e){notify('Não foi possível concluir: '+e.message)}finally{historyBusy=false}}
async function createNew(){await guarded(async()=>{await persistCurrent();const listed=historyItems.some(row=>row.id===activeReportId);blankReport();await persistCurrent();notify(listed?'Nova vistoria aberta. A anterior permanece na lista.':'Nova vistoria aberta.');window.VistoriaInspectionEntry?.show();($('inspectionTypeSection')||$('identification')||$('meta')).scrollIntoView({behavior:'smooth'})})}
// OS exata, inclusive nos pontos e no rascunho; não depende do técnico que lançou horas.
function weeklyLocalInspectionMatches(rows,os){
 const norm=v=>String(v??'').trim().normalize('NFC').toLocaleLowerCase('pt-BR'),key=norm(os);
 if(!key)return [];
 return (rows||[]).filter(row=>{const d=row?.document;return !!row?.id&&!!d&&[d.meta?.workOrder,d.pending?.fields?.pointWorkOrder,...(d.records||[]).map(p=>p.pointWorkOrder)].some(v=>norm(v)===key);}).map(row=>({id:row.id,author:row.document.meta?.author||'',number:row.document.meta?.number||'',draft:weeklyInspectionNeedsEditor(row.document),closed:!weeklyInspectionNeedsEditor(row.document)&&row.document.records?.length>0&&row.document.records.every(vistoriaPointClosed),remote:!!window.VistoriaTeamTrash?.known(row.id)}));
}
// A vistoria pode ter pontos já salvos e, ainda assim, um ponto em rascunho.
function weeklyInspectionNeedsEditor(doc){
 const p=doc?.pending;
 return !doc?.records?.length||!!(p&&(p.editing!=null||p.fields?.tag||p.fields?.problem||p.fields?.pointWorkOrder||p.photos?.length));
}
async function lookupWeeklyInspections(entry){
 if(!historyReady||!db)throw Error('Histórico local indisponível.');
 const rows=await requestResult(db.transaction('reports').objectStore('reports').getAll());
 const local=weeklyLocalInspectionMatches(rows,entry.os);
 // Priorizar a vistoria já registrada no aparelho, sem duplicar.
 if(local.length)return local;
 if(!window.VistoriaGoogleDrive?.weeklyFindInspection)throw Error('Consulta da equipe indisponível.');
 return await window.VistoriaGoogleDrive.weeklyFindInspection(entry.os);
}
async function openExistingWeeklyVistoria(entry,match){
 if(!historyReady||!db)throw Error('Histórico local indisponível.');
 // A vistoria já armazenada deve abrir inclusive sem internet, mesmo sendo compartilhada.
 const local=await requestResult(db.transaction('reports').objectStore('reports').get(match.id));
 if(!local&&match.remote)await window.VistoriaGoogleDrive.weeklyReceiveInspection(match.id);
 let opened=false;
 await guarded(async()=>{
  if(activeReportId!==match.id)await persistCurrent();
  const row=await requestResult(db.transaction('reports').objectStore('reports').get(match.id));
  if(!row||!weeklyLocalInspectionMatches([row],entry.os).length)throw Error('Vistoria alterada ou indisponível. Atualize a consulta.');
  if(activeReportId!==match.id){reset();activeReportId=row.id;fill(structuredClone(row.document));}
  weeklyVistoriaReturn={reportId:row.id,week:entry.week,unit:entry.unit,planned:entry.planned,os:entry.os,tag:entry.tag,draft:entry.draft||null,existing:true,initialFinalized:!!row.document.meta?.finalizedAt,initialDocument:JSON.stringify(data())};
  updateWeeklyVistoriaReturn();
  const draft=weeklyInspectionNeedsEditor(data());
  if(draft){
   // Não chamar openSavedPointEditor: isso pode substituir o ponto pendente pelo primeiro salvo.
   document.querySelector('button[data-view="editor"]')?.click();
   window.VistoriaInspectionEntry?.show();
  }else{
   document.dispatchEvent(new CustomEvent('vistoria-review-opened',{detail:{reportId:row.id}}));
   document.querySelector('button[data-view="review"]')?.click();
  }
  opened=true;
  notify(draft?'Rascunho aberto para continuar a edição.':'Vistoria existente aberta. Nenhuma cópia foi criada.');
 });
 return opened;
}
// Optional action from the hours form: preserve the previous report first.
async function createVistoriaFromWeekly(entry){
 const os=String(entry?.os??'').trim(),tag=String(entry?.tag??'').trim(),objective=String(entry?.description??'').trim(),technician=String(entry?.technician??'').trim();
 if(!os||!tag||!objective||!technician){notify('OS, TAG, descrição ou técnico indisponível.');return false;}
 let opened=false;
 await guarded(async()=>{
  await persistCurrent();
  const localRows=await requestResult(db.transaction('reports').objectStore('reports').getAll());
  if(weeklyLocalInspectionMatches(localRows,os).length)throw Error('Já existe uma vistoria para esta OS. Volte e abra a existente.');
  blankReport();
  $('workOrder').value=os;
  $('pointWorkOrder').value=os;
  $('tag').value=tag;
  $('objective').value=objective;
  $('author').value=technician;
  const officialArea=vistoriaCanonicalAreaName(entry.area||entry.unit);
  if(officialArea&&$('reportArea'))$('reportArea').value=officialArea;
  if(officialArea&&$('area'))$('area').value=officialArea;
  if(entry.date&&$('date'))$('date').value=entry.date;
  if(typeof window!=='undefined'&&typeof window.VistoriaSetWeeklyInspectionMode==='function')window.VistoriaSetWeeklyInspectionMode(entry.inspectionMode==='routine'||(entry.inspectionMode==null&&entry.planned===true));
  render();
  await persistCurrent();
  opened=true;
  weeklyVistoriaReturn={reportId:activeReportId,week:entry.week,unit:entry.unit,planned:entry.planned,os,tag,draft:entry.draft||null};
  updateWeeklyVistoriaReturn();
  document.querySelector('button[data-view="editor"]')?.click();
  for(const id of ['workOrder','pointWorkOrder','tag','objective','author','reportArea','area','date'])$(id)?.dispatchEvent(new Event('input',{bubbles:true}));
  if(typeof data==='function')weeklyVistoriaReturn.initialDocument=JSON.stringify(data());
  notify('Vistoria aberta com os dados da OS. Confira a área, a data, o técnico e o tipo de vistoria; todos podem ser alterados.');
 });
 return opened;
}
$('newReport').onclick=createNew;$('clear').onclick=createNew;
$('saveReport').onclick=()=>guarded(async()=>{await persistCurrent();notify('Formulário salvo.')});
$('filterStatus').value=vistoriaSituationPreference();
const dailyStyle=document.createElement('style');dailyStyle.textContent='.vistoria-area-today{margin:8px 0 12px;padding:9px 12px;border:1px solid #93c5fd;border-radius:8px;background:#eff6ff;color:#1e3a8a;font-size:13px;font-weight:700}#historyList .entry.vistoria-today{outline:2px solid #2563eb;outline-offset:0;border-top:1px solid #93c5fd;border-right:1px solid #93c5fd;border-bottom:1px solid #93c5fd;border-radius:8px;background:#eff6ff;padding:14px;margin:10px 0}#historyList .vistoria-tag-today-label{display:inline-block;background:#dbeafe;color:#1e40af;font-size:11px;font-weight:700;border:1px solid #93c5fd;border-radius:5px;padding:3px 6px;white-space:nowrap}.vistoria-today-label{display:inline-block;font-size:12px;font-weight:700;background:#dbeafe;color:#1e40af;padding:4px 8px;border-radius:5px;margin-bottom:5px}';document.head.append(dailyStyle);
let vistoriaLastDay=today();function vistoriaRefreshDay(){const day=today();if(day!==vistoriaLastDay){vistoriaLastDay=day;renderHistory();}}
setInterval(vistoriaRefreshDay,30000);setInterval(()=>void expireLocalDrafts(),15000);document.addEventListener('visibilitychange',()=>{if(!document.hidden){vistoriaRefreshDay();void expireLocalDrafts();}});window.addEventListener('focus',()=>{vistoriaRefreshDay();void expireLocalDrafts();});
const areaTools=document.createElement('div');areaTools.className='vistoria-area-tools';
const createAreaButton=document.createElement('button');createAreaButton.type='button';createAreaButton.className='secondary';createAreaButton.textContent='+ Criar área';createAreaButton.onclick=vistoriaCreateArea;
const areaHint=document.createElement('small');areaHint.className='muted';areaHint.textContent='Áreas e vistorias são compartilhadas automaticamente com a equipe conectada.';
areaTools.append(createAreaButton,areaHint);$('historyList').before(areaTools);
const areaHistory=$('historyList');
areaHistory.addEventListener('click',ev=>{const b=ev.target.closest('[data-folder-delete]');if(!b)return;ev.preventDefault();ev.stopImmediatePropagation();const [area,tag]=JSON.parse(b.dataset.folderDelete);vistoriaDeleteFolder(area,tag);},true);
areaHistory.addEventListener('click',ev=>{const b=ev.target.closest('[data-rename-report]');if(!b)return;ev.preventDefault();ev.stopImmediatePropagation();vistoriaRenameReport(b.dataset.renameReport);},true);
areaHistory.addEventListener('click',ev=>{
 const b=ev.target.closest('[data-folder-rename],[data-folder-move],[data-rename-area]');if(!b)return;
 ev.preventDefault();ev.stopImmediatePropagation();
 if(b.dataset.renameArea!==undefined)return vistoriaEditFolder('rename',b.dataset.renameArea,'');
 const [area,tag]=JSON.parse(b.dataset.folderRename||b.dataset.folderMove);
 vistoriaEditFolder(b.dataset.folderMove?'move':'rename',area,tag);
},true);
areaHistory.addEventListener('click',ev=>{const b=ev.target.closest('[data-delete-area]');if(!b)return;ev.preventDefault();ev.stopImmediatePropagation();vistoriaDeleteArea(b.dataset.deleteArea)},true);
let draggedAreaReport=null;
function clearAreaDrag(){draggedAreaReport=null;areaHistory.querySelectorAll('.area-drop-target').forEach(el=>el.classList.remove('area-drop-target'))}
areaHistory.addEventListener('dragstart',ev=>{
 const handle=ev.target.closest('.area-drag-handle'),card=handle?.closest('[data-area-report-id]');
 if(!card||!ev.dataTransfer)return;
 draggedAreaReport=card.dataset.areaReportId;ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',draggedAreaReport);
});
areaHistory.addEventListener('dragover',ev=>{
 const folder=ev.target.closest('details[data-area-group]');
 if(!draggedAreaReport||!folder?.dataset.areaGroup||!ev.dataTransfer)return;
 ev.preventDefault();ev.dataTransfer.dropEffect='move';
 areaHistory.querySelectorAll('.area-drop-target').forEach(el=>{if(el!==folder)el.classList.remove('area-drop-target')});
 folder.classList.add('area-drop-target');
});
areaHistory.addEventListener('dragleave',ev=>{const folder=ev.target.closest('details[data-area-group]');if(folder&&!folder.contains(ev.relatedTarget))folder.classList.remove('area-drop-target')});
areaHistory.addEventListener('dragend',clearAreaDrag);
areaHistory.addEventListener('drop',ev=>{
 const folder=ev.target.closest('details[data-area-group]'),id=draggedAreaReport;
 if(!id||!folder?.dataset.areaGroup){clearAreaDrag();return;}
 ev.preventDefault();const target=vistoriaAreaCatalog().find(a=>vistoriaAreaKey(a)===folder.dataset.areaGroup);clearAreaDrag();
 if(target&&historyItems.some(r=>r.id===id))vistoriaMoveArea(id,target);
});
$('historyList').addEventListener('click',ev=>{const b=ev.target.closest('[data-move-report-area]');if(!b)return;ev.preventDefault();ev.stopImmediatePropagation();vistoriaMoveArea(b.dataset.moveReportArea)},true);
$('reportArea').addEventListener('change',()=>{if($('reportArea').value.trim()){try{$('reportArea').value=vistoriaRememberArea($('reportArea').value)}catch(err){notify(err.message)}}save()});
$('historyList').addEventListener('click',e=>{const b=e.target.closest('[data-finalize-report]');if(!b)return;e.preventDefault();e.stopImmediatePropagation();setVistoriaFinalized(b.dataset.finalizeReport)},true);
$('historySearch').oninput=renderHistory;
$('historyList').onclick=e=>{const open=e.target.dataset.openReport,remove=e.target.dataset.removeReport;if(open)guarded(async()=>{await persistCurrent();const row=await requestResult(db.transaction('reports').objectStore('reports').get(open));if(!row)throw Error('Formulário não encontrado.');reset();activeReportId=row.id;fill(row.document);if(window.openSavedPointEditor)window.openSavedPointEditor();await persistCurrent();notify(row.document.records.length?'Vistoria aberta para edição. Salve ou descarte as alterações.':'Rascunho aberto.');($('identification')||$('meta')).scrollIntoView({behavior:'smooth'})});if(remove)guarded(async()=>{const row=historyItems.find(r=>r.id===remove);if(!row||!confirm('Mover para a lixeira o formulário '+(row.document.meta.number||row.document.meta.title)+' e suas fotos? Você poderá restaurá-los.'))return;await persistCurrent();const latest=await requestResult(db.transaction('reports').objectStore('reports').get(remove));const t=db.transaction(['reports','trash'],'readwrite');t.objectStore('trash').put({...latest,deletedAt:new Date().toISOString()});t.objectStore('reports').delete(remove);await transactionDone(t);if(remove===activeReportId){blankReport();await persistCurrent()}else await refreshHistory();notify('Formulário movido para a lixeira.');if(typeof window!=='undefined'&&window.refreshTrash)await window.refreshTrash()})};
const backupLimit=150*1024*1024;
function buildBackup(rows,equipment,limit=backupLimit){
 const manifest={type:'vistoria-archive',version:1,equipment,reportIds:rows.map(row=>row.id)};
 const documents=rows.map(row=>new Blob([JSON.stringify(row.document)]));
 const prefix=JSON.stringify(manifest).slice(0,-1)+',"reports":[';
 const segments=[prefix];
 documents.forEach((doc,i)=>{if(i)segments.push(',');segments.push(doc);});
 const file=new Blob([...segments,']}'],{type:'application/json'});
 if(file.size<=limit)return [{name:'Vistorias-completas-'+today()+'.json',file}];
 // One JSON record per line allows restoration without parsing the entire archive at once.
 const lines=[JSON.stringify(manifest),'\n'];
 for(const doc of documents)lines.push(doc,'\n');
 const stream=new Blob(lines),chunkSize=limit-512,total=Math.ceil(stream.size/chunkSize),id=newId();
 return Array.from({length:total},(_,index)=>{
  const header=JSON.stringify({type:'vistoria-parte',id,index,total})+'\n';
  return {name:'Vistorias-'+today()+'-'+id.slice(0,8)+'-'+(index+1)+'-de-'+total+'.parte',file:new Blob([header,stream.slice(index*chunkSize,(index+1)*chunkSize)])};
 });
}
function offerBackup(parts){
 if(parts.length===1){download(parts[0].file,parts[0].name);return;}
 const dialog=document.createElement('dialog'),heading=document.createElement('h2'),help=document.createElement('p'),close=document.createElement('button');
 heading.textContent='Backup em '+parts.length+' partes';help.textContent='Baixe todas as partes. Para restaurar, selecione os arquivos juntos em Restaurar cópia.';dialog.append(heading,help);
 const urls=[];
 for(const part of parts){const a=document.createElement('a');a.href=URL.createObjectURL(part.file);urls.push(a.href);a.download=part.name;a.textContent='Baixar '+part.name;const line=document.createElement('p');line.append(a);dialog.append(line);}
 close.type='button';close.textContent='Fechar';close.onclick=()=>dialog.close();dialog.append(close);
 dialog.addEventListener('close',()=>{urls.forEach(url=>URL.revokeObjectURL(url));dialog.remove();},{once:true});document.body.append(dialog);dialog.showModal();
}
$('backupAll').onclick=()=>guarded(async()=>{
 await persistCurrent();
 const rows=await readReportRows(),equipment=window.exportEquipmentCatalog?await window.exportEquipmentCatalog():[];
 const parts=buildBackup(rows,equipment);offerBackup(parts);
 notify(parts.length===1?'Cópia de todos os formulários gerada.':'Selecione todas as partes do backup para baixar.');
});
async function readBackup(files){
 if(files.some(f=>f.size>backupLimit))throw Error('Cada arquivo da cópia deve ter até 150 MB.');
 if(files.length===1&&!files[0].name.endsWith('.parte')){
  const value=JSON.parse(await files[0].text());
  return value.type==='vistoria-archive'&&value.version===1?value:{reports:[value]};
 }
 const parts=new Map();let id,total;
 for(const file of files){
  const prefix=new Uint8Array(await file.slice(0,512).arrayBuffer()),line=prefix.indexOf(10);
  if(line<0)throw Error('Cabeçalho de backup inválido.');
  const h=JSON.parse(new TextDecoder().decode(prefix.slice(0,line)));
  if(h.type!=='vistoria-parte'||typeof h.id!=='string'||!Number.isSafeInteger(h.total)||h.total<1||!Number.isSafeInteger(h.index)||h.index<0||h.index>=h.total||parts.has(h.index)||(parts.size&&(h.id!==id||h.total!==total)))throw Error('Selecione somente as partes de uma mesma cópia, sem repetições.');
  id=h.id;total=h.total;parts.set(h.index,file.slice(line+1));
 }
 if(parts.size!==total)throw Error('Selecione as '+total+' partes. Foram recebidas '+parts.size+'.');
 const body=new Blob(Array.from({length:total},(_,i)=>parts.get(i)));
 const reader=body.stream().getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let segments=[],manifest;const reports=[];
 const accept=line=>{const v=JSON.parse(line);if(manifest)reports.push(v);else manifest=v;};
 try{
  for(;;){
   const {done,value}=await reader.read(),lines=decoder.decode(value,{stream:!done}).split('\n');
   for(let i=0;i<lines.length-1;i++){segments.push(lines[i]);accept(segments.join(''));segments=[];}
   if(lines.at(-1))segments.push(lines.at(-1));
   if(done)break;
  }
 }finally{reader.releaseLock();}
 if(segments.length||manifest?.type!=='vistoria-archive'||manifest.version!==1||!Array.isArray(manifest.reportIds)||manifest.reportIds.length!==reports.length)throw Error('Backup incompleto.');
 return {...manifest,reports};
}
function backupCanonical(value){
 return JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
}
async function backupHash(doc){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(backupCanonical(doc)));
 return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
}
function backupDifferences(oldDoc,doc){
 const changed=[];
 for(const k of new Set([...Object.keys(oldDoc.meta||{}),...Object.keys(doc.meta||{})])){
  if(oldDoc.meta?.[k]!==doc.meta?.[k])changed.push(({title:'título',number:'referência',workOrder:'OS',author:'autor',reportArea:'área',date:'data',objective:'objetivo',conclusion:'conclusão'})[k]||k);
 }
 for(const [key,label] of [['records','pontos ou fotos'],['pending','rascunho'],['deletedPoints','histórico de pontos removidos']])if(backupCanonical(oldDoc[key])!==backupCanonical(doc[key]))changed.push(label);
 return changed.join(', ')||'demais dados do relatório';
}
async function restoreBackup(files){
 const backup=await readBackup(files),docs=backup.reports;
 if(!Array.isArray(docs)||!docs.every(d=>valid(d)&&checkPending(d))||(!docs.length&&!Array.isArray(backup.equipment)))throw Error('Cópia inválida ou incompatível.');
 await persistCurrent();
 const initialEditor=activeReportId,initialSnapshot=JSON.stringify(data());
 const local=await readReportRows(),existing=new Map(local.map(r=>[r.id,r.updated])),bySource=new Map(),byNumber=new Map(),hashes=new Set();
 const origins=await requestResult(db.transaction('draft').objectStore('draft').get('backup-origins'))||{};
 for(const row of local){
  hashes.add(await backupHash(row.document));bySource.set(row.id,row.document);
  if(origins[row.id])bySource.set(origins[row.id],row.document);
  if(row.document.meta.number)byNumber.set(row.document.meta.number,row.document);
 }
 const imported=[];let identical=0,skipped=0;
 for(const [i,doc] of docs.entries()){
  const hash=await backupHash(doc);if(hashes.has(hash)){identical++;continue;}
  const source=backup.reportIds?.[i],other=bySource.get(source)||byNumber.get(doc.meta.number);
  if(other&&!confirm('Vistoria '+(doc.meta.number||doc.meta.title)+' com diferenças em '+backupDifferences(other,doc)+'. Importar como uma cópia separada? Cancelar mantém a versão existente.')){skipped++;continue;}
  const id=newId();imported.push({id,updated:new Date().toISOString(),document:doc});hashes.add(hash);
  if(typeof source==='string'){origins[id]=source;bySource.set(source,doc);}if(doc.meta.number)byNumber.set(doc.meta.number,doc);
 }
 if(imported.length){
  // Recheck the snapshot under a write lock so concurrent imports cannot duplicate reports.
  const tx=db.transaction(['reports','draft'],'readwrite'),done=transactionDone(tx),reports=tx.objectStore('reports'),cursor=reports.openCursor();
  let changed=false,seen=0;
  cursor.onsuccess=()=>{const entry=cursor.result;
   if(entry){if(!existing.has(entry.key)||existing.get(entry.key)!==entry.value.updated){changed=true;tx.abort();return;}seen++;entry.continue();return;}
   if(seen!==existing.size){changed=true;tx.abort();return;}
   for(const row of imported)reports.add(row);tx.objectStore('draft').put(origins,'backup-origins');
  };
  try{await done;}catch(e){if(changed)throw Error('O histórico mudou durante a conferência. Selecione a cópia novamente.');throw e;}
  if(initialEditor===activeReportId&&initialSnapshot===JSON.stringify(data())){
   const last=imported.at(-1);reset();activeReportId=last.id;fill(last.document);await persistCurrent();
  }else await refreshHistory();
 }
 if(window.importEquipmentCatalog&&Array.isArray(backup.equipment))await window.importEquipmentCatalog(backup.equipment);
 notify(imported.length+' importada(s) · '+identical+' idêntica(s) · '+skipped+' diferença(s) mantida(s) apenas no aparelho.');
}
function checkPending(d){if(!d.pending)return true;const p=d.pending;return p.fields&&itemKeys.every(k=>typeof p.fields[k]==='string'||(['pointWorkOrder','inspectionType','checklistData','completionDate','completionWork','completionBy','analysisHistory','analysisDraft'].includes(k)&&p.fields[k]===undefined))&&Array.isArray(p.photos)&&p.photos.length<=50&&p.photos.every(v=>typeof v.caption==='string'&&typeof v.src==='string'&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(v.src))&&(p.editing===null||Number.isInteger(p.editing)&&p.editing>=0&&p.editing<d.records.length)}
$('restore').onchange=async e=>{const files=Array.from(e.target.files||[]);if(!files.length)return;try{await guarded(()=>restoreBackup(files));}finally{e.target.value='';}};
// Block typing only while loading the previous draft so it cannot overwrite new input.
document.querySelector('main').inert=true;
function showHistoryLoadError(message){
 document.querySelector('main').inert=false;
 $('saveState').textContent=message;
 notify(message);
}
try{const req=indexedDB.open('vistoria-douglas-v1',3);req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains('trash'))d.createObjectStore('trash',{keyPath:'id'});if(!d.objectStoreNames.contains('draft'))d.createObjectStore('draft');if(!d.objectStoreNames.contains('reports'))d.createObjectStore('reports',{keyPath:'id'})};req.onsuccess=async()=>{db=req.result;db.onversionchange=()=>{db.close();historyReady=false;showHistoryLoadError('Atualização detectada. Recarregue a página.')};try{await expireLocalDrafts({startup:true});const old=await requestResult(db.transaction('draft').objectStore('draft').get('current'));activeReportId=old?.reportId||newId();if(old){reset();fill(old)}historyReady=true;await persistCurrent();scheduleDraftCleanup()}catch(e){showHistoryLoadError('Não foi possível carregar os formulários: '+e.message)}finally{document.querySelector('main').inert=false}};req.onerror=()=>showHistoryLoadError('Armazenamento indisponível. Use Baixar cópia.');req.onblocked=()=>showHistoryLoadError('Feche outras abas deste aplicativo e recarregue para liberar o histórico.');}catch(e){showHistoryLoadError('Armazenamento indisponível. Use Baixar cópia.')}

// Load the chosen document before navigating, preserving the previous draft.
function openSavedReportReview(id){
 return guarded(async()=>{
  await persistCurrent();
  const row=await requestResult(db.transaction('reports').objectStore('reports').get(id));
  if(!row)throw Error('Vistoria não encontrada. Atualize a lista.');
  reset();activeReportId=row.id;fill(row.document);
  await persistCurrent();
  document.dispatchEvent(new CustomEvent('vistoria-review-opened',{detail:{reportId:row.id}}));
  const tab=document.querySelector('[data-view="review"]');
  if(tab)tab.click();
  notify(records.length?'Relatório da vistoria selecionada aberto.':'Esta vistoria ainda não possui pontos adicionados ao relatório.');
 });
}
$('historyList').addEventListener('click',e=>{
 const button=e.target.closest('[data-review-report]');
 if(button)void openSavedReportReview(button.dataset.reviewReport);
});
