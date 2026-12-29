/* Select an existing point across synchronized reports without copying its ID or evidence. */
(()=>{
 const picker=document.createElement('div');picker.className='wide';picker.id='savedPointSearchBox';
 const heading=document.createElement('label');heading.htmlFor='savedPointSearch';heading.textContent='Editar vistoria existente';
 const inputRow=document.createElement('div');inputRow.className='saved-point-input';
 const search=document.createElement('input');search.id='savedPointSearch';search.type='search';search.autocomplete='off';search.placeholder='Selecionar ponto salvo';search.setAttribute('aria-controls','savedPointOptions');search.setAttribute('aria-expanded','false');
 const toggle=document.createElement('button');toggle.type='button';toggle.textContent='▾';toggle.setAttribute('aria-label','Mostrar pontos salvos');toggle.setAttribute('aria-controls','savedPointOptions');toggle.setAttribute('aria-expanded','false');
 inputRow.append(search,toggle);
 const hint=document.createElement('p');hint.textContent='Pesquise por TAG, área ou OS.';
 const options=document.createElement('div');options.id='savedPointOptions';options.hidden=true;options.setAttribute('role','group');options.setAttribute('aria-label','Pontos salvos');
 const select=document.createElement('select');select.id='savedPointPicker';select.hidden=true;select.tabIndex=-1;select.setAttribute('aria-hidden','true');
 picker.append(heading,inputRow,options,hint,select);
 const entry=document.createElement('section');entry.id='inspectionEntryActions';entry.className='card inspection-entry';
 const actions=document.createElement('div');actions.className='inspection-entry-buttons';
 const create=document.createElement('button');create.type='button';create.textContent='+ Nova vistoria';
 const edit=document.createElement('button');edit.type='button';edit.className='secondary';edit.textContent='Editar existente';edit.setAttribute('aria-controls',picker.id);edit.setAttribute('aria-expanded','false');
 const intro=document.createElement('p');intro.className='inspection-entry-caption';intro.textContent='Como deseja iniciar?';const empty=document.createElement('p');empty.className='inspection-entry-empty';empty.textContent='Selecione uma opção acima para começar.';empty.setAttribute('role','status');
 actions.append(create,edit);entry.append(intro,actions,picker,empty);
 const identification=$('identification');const editor=$('view-editor');if(identification)identification.before(entry);else $('formTitle').before(entry);
 const glyph=path=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg>';
 create.innerHTML=glyph('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M12 9v7m-3.5-3.5h7"/>')+'<strong>Nova vistoria</strong><small>Iniciar um registro</small>';
 edit.innerHTML=glyph('<path d="M14 2H5v20h9M14 2v6h5l-5-6M19 8v3"/><circle cx="16" cy="16" r="3"/><path d="m18 18 3 3"/>')+'<strong>Editar existente</strong><small>Buscar TAG ou OS</small>';
 let pickerExpanded=false,entryMode='choose';
 function setEntryMode(mode){entryMode=mode;pickerExpanded=mode==='search';if(editor)editor.dataset.inspectionEntry=mode;setMenu(false,false);refreshPicker();}
 window.VistoriaInspectionEntry={choose:()=>setEntryMode('choose'),show:()=>setEntryMode('form')};
 create.onclick=()=>{if(!historyReady||busy||historyBusy)return notify('Aguarde o carregamento dos formulários.');$('newReport').click();};
 edit.onclick=()=>{if(!historyReady||busy||historyBusy)return;setEntryMode(entryMode==='search'?'choose':'search');if(pickerExpanded){setMenu(true);search.focus();}};
 const style=document.createElement('style');style.textContent=`
 #inspectionEntryActions #savedPointSearchBox{background:#f3f4f6;border:1px solid #b7bcc5;border-radius:12px;padding:12px;margin:8px 0 14px;min-width:0;color:#374151}
 #inspectionEntryActions #savedPointSearchBox[hidden],#inspectionEntryActions #savedPointSearchBox [hidden]{display:none!important}
 #inspectionEntryActions #savedPointSearchBox>label{color:#374151;font-size:15px;font-weight:750;margin:0 0 8px}
 #inspectionEntryActions .saved-point-input{display:flex;align-items:stretch;background:white;border:1px solid #b7bcc5;border-radius:9px;overflow:hidden}
 #inspectionEntryActions .saved-point-input:focus-within{outline:2px solid #68768a;outline-offset:2px}
 #inspectionEntryActions #savedPointSearch{flex:1;min-width:0;width:100%;min-height:46px;padding:10px;margin:0;border:0;border-radius:0;background:white;color:#374151;font-size:16px}
 #inspectionEntryActions #savedPointSearch::placeholder{color:#64748b;opacity:1}
 #inspectionEntryActions .saved-point-input>button{flex:0 0 46px;width:46px;min-width:0;min-height:46px;padding:0;margin:0;border:0;border-left:1px solid #d8dce2;border-radius:0;background:white;color:#374151;box-shadow:none;font-size:22px}
 #inspectionEntryActions #savedPointSearchBox>p{color:#526071;font-size:12px;margin:7px 0 0}
 #inspectionEntryActions #savedPointOptions{max-height:250px;overflow:auto;overscroll-behavior:contain;margin-top:6px;border:1px solid #b7bcc5;border-radius:9px;background:white}
 #inspectionEntryActions #savedPointOptions button{display:block;width:100%;min-height:46px;padding:10px 12px;margin:0;border:0;border-bottom:1px solid #e4e7ec;border-radius:0;background:white;color:#374151;text-align:left;white-space:normal;overflow-wrap:anywhere;box-shadow:none;font-size:14px}
 #inspectionEntryActions #savedPointOptions button[aria-pressed="true"],#inspectionEntryActions #savedPointOptions button:focus-visible{background:#e5e9ef;outline:2px solid #68768a;outline-offset:-2px}
 #inspectionEntryActions #savedPointOptions small{display:block;color:#64748b;font-size:12px;font-weight:400;margin-top:3px}
 #inspectionEntryActions #savedPointOptions>p{padding:12px;margin:0;color:#64748b;font-size:13px}
 #inspectionEntryActions{padding:12px;margin:10px 0;min-width:0}\n #inspectionEntryActions .inspection-entry-buttons{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}\n #inspectionEntryActions .inspection-entry-buttons button{min-width:0;min-height:44px;padding:8px;font-size:13px;margin:0;white-space:normal}\n #inspectionEntryActions #savedPointSearchBox{margin:10px 0 0}\n #view-editor[data-inspection-entry='choose']>:not(.view-heading):not(#inspectionEntryActions),#view-editor[data-inspection-entry='search']>:not(.view-heading):not(#inspectionEntryActions){display:none!important}\n #view-editor:not([data-inspection-entry='form'])>.view-heading [data-go='review'],#view-editor:not([data-inspection-entry='form'])>.view-heading p:not(.eyebrow){display:none!important}\n #inspectionEntryActions .inspection-entry-caption{font-size:13px;color:#665775;margin:0 0 10px}\n #inspectionEntryActions .inspection-entry-buttons button{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:5px;min-height:108px;padding:13px;text-align:left;border-radius:12px;border:1px solid #e1d6eb;background:#f3eff8;color:#351463;box-shadow:none}\n #inspectionEntryActions .inspection-entry-buttons button:first-child,#inspectionEntryActions .inspection-entry-buttons button[aria-pressed='true']{background:#351463;color:white;border-color:#351463}\n #inspectionEntryActions .inspection-entry-buttons button:first-child:has(+button[aria-pressed='true']){background:#f3eff8;color:#351463;border-color:#e1d6eb}\n #inspectionEntryActions .inspection-entry-buttons svg{width:25px;height:25px;flex:none}\n #inspectionEntryActions .inspection-entry-buttons strong{font-size:14px;line-height:1.25}\n #inspectionEntryActions .inspection-entry-buttons small{font-size:11px;line-height:1.3;opacity:.85;font-weight:400}\n #inspectionEntryActions .inspection-entry-empty{text-align:center;color:#776787;font-size:13px;padding:30px 8px 20px;margin:0}\n #inspectionEntryActions [hidden]{display:none!important}\n `;document.head.append(style);
 let menuOpen=false,menuQuery='';
 function setMenu(open,refresh=true){
  menuOpen=open;menuQuery='';options.hidden=!open;
  search.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'Fechar lista de pontos':'Mostrar pontos salvos');
  if(open)search.value='';
  if(refresh)refreshPicker();
 }
 function choose(key){select.value=key;setMenu(false,false);search.blur();select.onchange();refreshPicker();}
 const normalize=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();
 let choices=new Map();
 const keyFor=(reportId,point,index)=>JSON.stringify([reportId,point.pointId||'',index]);
 function isWeeklyReport(context,reportId){return Boolean(context&&reportId&&context.reportId===reportId);}
 function refreshPicker(){
  if(isWeeklyReport(weeklyVistoriaReturn,activeReportId)&&entryMode==='form'){
   picker.hidden=true;entry.hidden=true;if(editor)editor.dataset.inspectionEntry='form';pickerExpanded=false;edit.setAttribute('aria-expanded','false');setMenu(false,false);choices.clear();select.replaceChildren();options.replaceChildren();search.value='';return;
  }
  const current={id:activeReportId,document:{meta:Object.fromEntries(metaKeys.map(k=>[k,$(k).value])),records}};
  const sources=[...(activeReportId?[current]:[]),...historyItems.filter(row=>row.id!==activeReportId)];
  entry.hidden=false;edit.disabled=!historyReady;picker.hidden=!pickerExpanded;empty.hidden=entryMode!=='choose';create.setAttribute('aria-pressed',String(entryMode==='form'&&editing===null));edit.setAttribute('aria-pressed',String(entryMode==='search'||(entryMode==='form'&&editing!==null)));edit.setAttribute('aria-expanded',String(!picker.hidden));
  const query=normalize(menuQuery);choices=new Map();
  const placeholder=new Option('Selecione um ponto salvo','');
  select.replaceChildren(placeholder);
  let selectedKey='';const visible=[];
  for(const row of sources){
   const doc=row.document,meta=doc?.meta||{},points=doc?.records||[];
   const group=document.createElement('optgroup');
   group.label=(row.id===activeReportId?'Vistoria atual':'Vistoria')+' · '+(meta.number||meta.title||'Sem referência');
   for(const [index,point] of points.entries()){
    const key=keyFor(row.id,point,index);
    if(row.id===activeReportId&&editing===index)selectedKey=key;
    if(query&&!normalize([point.tag,point.area,point.equipment,point.pointWorkOrder,meta.workOrder,meta.number,meta.reportArea].join(' ')).includes(query)&&key!==selectedKey)continue;
    choices.set(key,{reportId:row.id,pointId:point.pointId||'',index,tag:point.tag,area:point.area});
    const label=[point.tag||'Sem TAG',point.area,point.pointWorkOrder||meta.workOrder?'OS '+(point.pointWorkOrder||meta.workOrder):''].filter(Boolean).join(' — ');
    group.append(new Option(label,key));visible.push({key,label,group:group.label});
   }
   if(group.children.length)select.append(group);
  }
  select.value=choices.has(selectedKey)?selectedKey:'';
  placeholder.textContent=choices.size?'Selecione um ponto salvo':'Nenhum ponto encontrado';
  if(!menuOpen)search.value=choices.get(selectedKey)?.tag||'';
  if(menuOpen){
   options.replaceChildren(...visible.map(item=>{
    const button=document.createElement('button');button.type='button';button.dataset.key=item.key;button.textContent=item.label;button.setAttribute('aria-pressed',String(item.key===selectedKey));
    const detail=document.createElement('small');detail.textContent=item.group;button.append(detail);button.addEventListener('click',()=>choose(item.key));return button;
   }));
   if(!visible.length){const empty=document.createElement('p');empty.textContent='Nenhum ponto encontrado.';options.append(empty);}
  }else options.replaceChildren();
 }
 // Existing points are a private working copy until the technician explicitly saves.
 let editSession=null;
 const autoSave=save, durableSave=persistCurrent;
 const inSession=()=>editSession&&editSession.id===activeReportId;
 window.VistoriaExplicitEdit={active:()=>!!inSession()};
 save=function(){if(inSession()){if(!editSession.committing)$('saveState').textContent='Edição não salva · confirme ou descarte as alterações.';return;}return autoSave.apply(this,arguments);};
 persistCurrent=async function(){if(inSession()&&(!editSession.committing||editSession.discarding))return false;return durableSave.apply(this,arguments);};
 function paintEditActions(){
  const active=!!inSession(),form=$('form');
  form.classList.toggle('explicit-point-edit',active);
  if(active){
   $('submit').textContent='Salvar alterações';$('cancel').textContent='Descartar alterações';$('cancel').hidden=false;
   $('saveState').textContent='Edição não salva · confirme ou descarte as alterações.';
  }
 }
 function openPoint(i){
  if(!records[i])return false;
  if(inSession()){if(editSession.index===i)return true;notify('Salve ou descarte a edição atual antes de abrir outro ponto.');return false;}
  const row=historyItems.find(r=>r.id===activeReportId);
  if(!row){notify('Vistoria salva não encontrada. Atualize o histórico.');return false;}
  const ticket=window.VistoriaEditorView?.beginPoint?.();
  clearTimeout(saveTimer);saveTimer=null;
  editSession={id:activeReportId,index:i,pointId:records[i].pointId,source:structuredClone(row.document),committing:false,ready:false};
  reset();
  editing=i;
  itemKeys.forEach(k=>$(k).value=records[i][k]??'');
  photos=structuredClone(records[i].photos||[]);thumbs();
  $('formTitle').textContent='Editar ocorrência';
  if(typeof renderChecklist==='function')renderChecklist();
  setEntryMode('form');
  select.dispatchEvent(new CustomEvent('vistoria-saved-point-opened',{bubbles:true}));
  window.VistoriaEditorView?.finishPoint?.(ticket,i);
  paintEditActions();refreshPicker();return true;
 }
 // Conferência de leitura após a transação: o mesmo ponto, com fotos e situação.
 function explicitPointConfirmed(row,expected,index){
  if(!row?.document||!expected||row.document.pending?.editing!=null)return false;
  const saved=row.document.records?.[index];
  return !!saved&&JSON.stringify(saved)===JSON.stringify(expected);
 }
 async function finishExplicitEdit(){
  const session=editSession;if(!inSession()||session.committing||!session.ready)return;
  session.committing=true;$('submit').disabled=true;$('cancel').disabled=true;
  let expected;
  try{
   expected=structuredClone(records[session.index]);
   if(!expected||session.pointId&&expected.pointId!==session.pointId)throw Error('O ponto original não foi identificado. As alterações foram preservadas.');
   document.dispatchEvent(new CustomEvent('vistoria-dirty'));
   await persistCurrent();
   const row=await requestResult(db.transaction('reports').objectStore('reports').get(session.id));
   if(!explicitPointConfirmed(row,expected,session.index))throw Error('Gravação local ainda não confirmada. Tente salvar novamente.');
  }catch(e){session.committing=false;paintEditActions();notify('Não foi possível confirmar o salvamento. Tente novamente: '+e.message);return;}
  finally{$('submit').disabled=false;$('cancel').disabled=false;}
  // A fila e a lista precisam ver a sessão ENCERRADA, não a cópia em edição.
  editSession=null;paintEditActions();$('cancel').hidden=true;
  renderHistory();
  document.dispatchEvent(new CustomEvent('vistoria-explicit-edit-saved',{detail:{id:session.id}}));
  if(!returnFromWeeklyVistoria(session.id))document.querySelector('[data-view="home"]')?.click();
  const original=session.source?.records?.[session.index];
  const changed=original?new Set([...Object.keys(original),...Object.keys(expected)]):null;
  const count=changed?[...changed].filter(k=>JSON.stringify(original[k])!==JSON.stringify(expected[k])).length:null;
  notify('Alterações salvas no aparelho · '+(expected.status||'Situação preservada')+'. '+(count===null?'':count+' campo(s) alterado(s). ')+(navigator.onLine===false?'Envio automático ao reconectar.':'Aguardando confirmação da equipe.'));
 }
 async function discardExplicitEdit(){
  const session=editSession;if(!inSession()||session.committing||busy||historyBusy)return;
  if(!confirm('Descartar as alterações desta edição? A vistoria salva será preservada.'))return;
  session.committing=true;session.discarding=true;
  try{
   const row=await requestResult(db.transaction('reports').objectStore('reports').get(session.id));
   if(!row)throw Error('Vistoria não encontrada no armazenamento local.');
   clearTimeout(saveTimer);saveTimer=null;
   reset();fill(structuredClone(row.document));
   clearTimeout(saveTimer);saveTimer=null;
   editSession=null;paintEditActions();render();renderHistory();
   if(!returnFromWeeklyVistoria(session.id))document.querySelector('[data-view="home"]')?.click();
   notify('Alterações descartadas. Vistoria original preservada.');
  }catch(e){session.committing=false;session.discarding=false;paintEditActions();notify(e.message);}
 }
 // Capture the action after the original validation and point-ID preserving handlers.
 const explicitSubmit=$('form').onsubmit;
 $('form').onsubmit=function(event){
  if(!inSession())return explicitSubmit.call(this,event);
  if(editSession.committing||editSession.ready){event.preventDefault();if(editSession.ready)void finishExplicitEdit();return;}
  const session=editSession;
  const result=explicitSubmit.call(this,event);
  if(editing===null){session.ready=true;queueMicrotask(()=>void finishExplicitEdit());}
  else paintEditActions();
  return result;
 };
 $('cancel').addEventListener('click',event=>{if(inSession()){event.preventDefault();event.stopImmediatePropagation();void discardExplicitEdit();}},true);
 $('submit').addEventListener('click',event=>{if(inSession()&&editSession.ready){event.preventDefault();event.stopImmediatePropagation();void finishExplicitEdit();}},true);
 document.addEventListener('click',event=>{
  if(!inSession())return;
  const b=event.target.closest('button');if(!b)return;
  if(b.id==='quickSave'||b.id==='saveReport'){event.preventDefault();event.stopImmediatePropagation();if(editSession.ready)void finishExplicitEdit();else $('submit').click();return;}
  if(editSession.committing)return;
  if(b.matches('[data-view]:not([data-view="editor"]),[data-go],[data-open-report],[data-review-report],[data-finalize-report],[data-edit],[data-duplicate-item],[data-weekly-vistoria-return]')||b===create||b===edit||['newReport','clear','deleteEditingPoint'].includes(b.id)){
   event.preventDefault();event.stopImmediatePropagation();notify('Salve ou descarte as alterações antes de sair da edição.');
  }
 },true);
 $('entries').addEventListener('click',event=>{const b=event.target.closest('[data-edit]');if(!b)return;event.preventDefault();event.stopImmediatePropagation();openPoint(Number(b.dataset.edit));},true);
 const explicitStyle=document.createElement('style');
 explicitStyle.textContent='#form.explicit-point-edit>.quick-save-row:not([data-wizard-hidden="true"]){display:flex!important;flex-wrap:wrap;gap:8px}#form.explicit-point-edit>.quick-save-row #submit,#form.explicit-point-edit>.quick-save-row #cancel{display:block!important;flex:1 0 100%;min-height:48px;width:100%}#form.explicit-point-edit>.quick-save-row #deleteEditingPoint{display:none!important}';
 document.head.append(explicitStyle);
 search.addEventListener('focus',()=>{if(!menuOpen)setMenu(true);});
 search.addEventListener('click',()=>{if(!menuOpen)setMenu(true);});
 search.addEventListener('input',()=>{const value=search.value;if(!menuOpen)setMenu(true,false);search.value=value;menuQuery=value;refreshPicker();});
 toggle.addEventListener('click',()=>{if(menuOpen)setMenu(false);else setMenu(true);});
 picker.addEventListener('focusout',event=>{if(menuOpen&&event.relatedTarget&&!picker.contains(event.relatedTarget))setMenu(false);});
 document.addEventListener('pointerdown',event=>{if(menuOpen&&!picker.contains(event.target))setMenu(false);});
 picker.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&menuOpen){event.preventDefault();setMenu(false);toggle.focus();return;}
  const buttons=[...options.querySelectorAll('button')];
  if(event.target===search&&event.key==='Enter'){event.preventDefault();if(!menuOpen)setMenu(true);else if(buttons.length===1)buttons[0].click();return;}
  if(!['ArrowDown','ArrowUp'].includes(event.key))return;
  if(!menuOpen)setMenu(true);
  const list=[...options.querySelectorAll('button')];if(!list.length)return;
  event.preventDefault();const i=list.indexOf(event.target);
  if(i<0)list[event.key==='ArrowDown'?0:list.length-1].focus();
  else if(i===0&&event.key==='ArrowUp')toggle.focus();
  else list[Math.max(0,Math.min(list.length-1,i+(event.key==='ArrowDown'?1:-1)))].focus();
 });
 select.onchange=()=>{
  if(isWeeklyReport(weeklyVistoriaReturn,activeReportId)&&entryMode==='form')return;
  const target=choices.get(select.value);if(!target)return;
  const locate=list=>target.pointId?list.findIndex(p=>p.pointId===target.pointId):list.findIndex((p,i)=>i===target.index&&p.tag===target.tag&&p.area===target.area);
  if(target.reportId===activeReportId){const i=locate(records);if(i<0){refreshPicker();return notify('Ponto não encontrado. Atualize a seleção.');}openPoint(i);return;}
  if(!confirm('Abrir este ponto na vistoria de origem? O relatório atual será salvo antes de trocar.')){refreshPicker();return;}
  guarded(async()=>{
   await persistCurrent();
   const row=await requestResult(db.transaction('reports').objectStore('reports').get(target.reportId));
   if(!row)throw Error('A vistoria de origem não está mais disponível.');
   const i=locate(row.document.records||[]);if(i<0)throw Error('O ponto mudou ou foi excluído. Atualize a seleção.');
   reset();activeReportId=row.id;fill(row.document);
   openPoint(i);
   await persistCurrent();refreshPicker();
  }).finally(refreshPicker);
 };
 const originalRender=render;render=function(){originalRender();refreshPicker()};
 const originalReset=reset;reset=function(){originalReset();setMenu(false)};
 const originalFill=fill;fill=function(d){originalFill(d);setMenu(false)};
 window.openSavedPointEditor=function(){
  if(records.length)openPoint(Number.isInteger(editing)&&records[editing]?editing:0);
  refreshPicker();
 };
 window.VistoriaRefreshSavedPointPicker=refreshPicker;
 document.addEventListener('vistoria-history-refreshed',refreshPicker);
 setEntryMode(editor?.dataset.inspectionEntry==='form'?'form':'choose');
})();
