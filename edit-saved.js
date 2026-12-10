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
 const entry=document.createElement('dialog');entry.id='inspectionEntryActions';entry.className='card inspection-entry';entry.setAttribute('aria-labelledby','inspectionEntryTitle');
 const title=document.createElement('h2');title.id='inspectionEntryTitle';title.textContent='Como deseja iniciar?';
 const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary inspection-entry-cancel';cancel.textContent='Cancelar';
 const actions=document.createElement('div');actions.className='inspection-entry-buttons';
 const create=document.createElement('button');create.type='button';create.textContent='+ Nova vistoria';
 const edit=document.createElement('button');edit.type='button';edit.className='secondary';edit.textContent='Editar existente';edit.setAttribute('aria-controls',picker.id);edit.setAttribute('aria-expanded','false');
 actions.append(create,edit);entry.append(title,actions,picker,cancel);document.body.append(entry);
 let pickerExpanded=false,chooserOpen=false;
 function closeChooser(){chooserOpen=false;pickerExpanded=false;setMenu(false,false);if(entry.open)entry.close();entry.hidden=true;}
 entry.addEventListener('close',()=>{if(!entry.open){chooserOpen=false;pickerExpanded=false;setMenu(false,false);entry.hidden=true;}});
 cancel.onclick=closeChooser;
 window.VistoriaChooseInspection=()=>{if(!historyReady||busy||historyBusy)return;chooserOpen=true;pickerExpanded=false;entry.hidden=false;refreshPicker();if(!entry.open)entry.showModal();};
 create.onclick=()=>{if(!historyReady||busy||historyBusy)return notify('Aguarde o carregamento dos formulários.');closeChooser();document.querySelector('[data-view="editor"]')?.click();$('newReport').click();};
 edit.onclick=()=>{pickerExpanded=!pickerExpanded;refreshPicker();if(pickerExpanded){setMenu(true);search.focus();}else setMenu(false);};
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
 #inspectionEntryActions[hidden]{display:none!important}\n #inspectionEntryActions{padding:16px;margin:auto;min-width:0;width:min(420px,calc(100% - 28px));max-height:85dvh;overflow:auto;border:1px solid #ddd5e6;border-radius:16px;background:white;color:#242333;box-sizing:border-box}\n #inspectionEntryActions::backdrop{background:rgba(32,18,48,.48)}\n #inspectionEntryActions h2{font-size:18px;margin:0 0 14px}\n #inspectionEntryActions .inspection-entry-cancel{width:100%;min-height:44px;margin-top:12px}\n #inspectionEntryActions .inspection-entry-buttons{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}\n #inspectionEntryActions .inspection-entry-buttons button{min-width:0;min-height:44px;padding:8px;font-size:13px;margin:0;white-space:normal}\n #inspectionEntryActions #savedPointSearchBox{margin:10px 0 0}\n `;document.head.append(style);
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
  if(isWeeklyReport(weeklyVistoriaReturn,activeReportId)&&!chooserOpen){
   picker.hidden=true;entry.hidden=true;pickerExpanded=false;edit.setAttribute('aria-expanded','false');setMenu(false,false);choices.clear();select.replaceChildren();options.replaceChildren();search.value='';return;
  }
  if(!chooserOpen){entry.hidden=true;return;}
  const current={id:activeReportId,document:{meta:Object.fromEntries(metaKeys.map(k=>[k,$(k).value])),records}};
  const sources=[...(activeReportId?[current]:[]),...historyItems.filter(row=>row.id!==activeReportId)];
  entry.hidden=false;const hasPoints=sources.some(row=>row.document?.records?.length);edit.disabled=!hasPoints;picker.hidden=!hasPoints||!pickerExpanded;edit.setAttribute('aria-expanded',String(!picker.hidden));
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
 function openPoint(i){
  if(!records[i])return false;
  const ticket=window.VistoriaEditorView?.beginPoint?.();
  if(editing!==i)$('entries').onclick({target:{dataset:{edit:String(i)}}});
  refreshPicker();
  if(editing!==i)return false;
  select.dispatchEvent(new CustomEvent('vistoria-saved-point-opened',{bubbles:true}));
  if(!window.VistoriaEditorView?.finishPoint?.(ticket,i))save();return true;
 }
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
  if(!chooserOpen)return;
  const target=choices.get(select.value);if(!target)return;
  const locate=list=>target.pointId?list.findIndex(p=>p.pointId===target.pointId):list.findIndex((p,i)=>i===target.index&&p.tag===target.tag&&p.area===target.area);
  if(target.reportId===activeReportId){const i=locate(records);if(i<0){refreshPicker();return notify('Ponto não encontrado. Atualize a seleção.');}if(openPoint(i)){closeChooser();document.querySelector('[data-view="editor"]')?.click();}return;}
  if(!confirm('Abrir este ponto na vistoria de origem? O relatório atual será salvo antes de trocar.')){refreshPicker();return;}
  guarded(async()=>{
   await persistCurrent();
   const row=await requestResult(db.transaction('reports').objectStore('reports').get(target.reportId));
   if(!row)throw Error('A vistoria de origem não está mais disponível.');
   const i=locate(row.document.records||[]);if(i<0)throw Error('O ponto mudou ou foi excluído. Atualize a seleção.');
   reset();activeReportId=row.id;fill(row.document);
   if(openPoint(i)){closeChooser();document.querySelector('[data-view="editor"]')?.click();}
   await persistCurrent();refreshPicker();
  }).finally(refreshPicker);
 };
 const originalRender=render;render=function(){originalRender();refreshPicker()};
 const originalReset=reset;reset=function(){originalReset();setMenu(false)};
 const originalFill=fill;fill=function(d){originalFill(d);setMenu(false)};
 window.openSavedPointEditor=function(){
  const defaults={condition:'',priority:'Média',status:'Pendente'};
  const pending=editing!==null||photos.length||itemKeys.some(k=>{const el=$(k);if(!el)return false;const value=el.value.trim();if(!value)return false;if(k==='area'&&window.VistoriaAreaDefault?.isInherited())return false;if(el.tagName==='SELECT')return value!==(el.querySelector('option[selected]')||el.options[0])?.value;return value!==(defaults[k]||'')});
  if(!pending&&records.length)openPoint(0);
  refreshPicker();
 };
 window.VistoriaRefreshSavedPointPicker=refreshPicker;
 document.addEventListener('vistoria-history-refreshed',refreshPicker);
 refreshPicker();
})();
