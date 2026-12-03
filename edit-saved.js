/* Select an existing point across synchronized reports without copying its ID or evidence. */
(()=>{
 const picker=document.createElement('details');picker.className='wide';picker.id='savedPointSearchPanel';
 const summary=document.createElement('summary');summary.textContent='Buscar vistoria para edição';picker.append(summary);
 const heading=document.createElement('label');heading.textContent='Ponto salvo para editar';
 const select=document.createElement('select');select.id='savedPointPicker';heading.append(select);
 const filterLabel=document.createElement('label');filterLabel.textContent='Buscar ponto salvo (TAG, área ou OS)';
 const search=document.createElement('input');search.type='search';search.placeholder='Todas as vistorias';filterLabel.append(search);
 picker.append(filterLabel,heading);$('formTitle').after(picker);
 const normalize=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();
 let choices=new Map();
 const keyFor=(reportId,point,index)=>JSON.stringify([reportId,point.pointId||'',index]);
 function refreshPicker(){
  const current={id:activeReportId,document:{meta:Object.fromEntries(metaKeys.map(k=>[k,$(k).value])),records}};
  const sources=[...(activeReportId?[current]:[]),...historyItems.filter(row=>row.id!==activeReportId)];
  picker.hidden=!sources.some(row=>row.document?.records?.length);
  const query=normalize(search.value);choices=new Map();
  const placeholder=new Option('Selecione um ponto salvo','');
  select.replaceChildren(placeholder);
  let selectedKey='';
  for(const row of sources){
   const doc=row.document,meta=doc?.meta||{},points=doc?.records||[];
   const group=document.createElement('optgroup');
   group.label=(row.id===activeReportId?'Vistoria atual':'Vistoria')+' · '+(meta.number||meta.title||'Sem referência');
   for(const [index,point] of points.entries()){
    const key=keyFor(row.id,point,index);
    if(row.id===activeReportId&&editing===index)selectedKey=key;
    if(query&&!normalize([point.tag,point.area,point.equipment,point.pointWorkOrder,meta.workOrder,meta.number,meta.reportArea].join(' ')).includes(query)&&key!==selectedKey)continue;
    choices.set(key,{reportId:row.id,pointId:point.pointId||'',index,tag:point.tag,area:point.area});
    group.append(new Option([point.tag||'Sem TAG',point.area,point.pointWorkOrder||meta.workOrder?'OS '+(point.pointWorkOrder||meta.workOrder):''].filter(Boolean).join(' — '),key));
   }
   if(group.children.length)select.append(group);
  }
  select.value=choices.has(selectedKey)?selectedKey:'';
  placeholder.textContent=choices.size?'Selecione um ponto salvo':'Nenhum ponto encontrado';
 }
 function openPoint(i){
  if(!records[i])return false;
  if(editing!==i)$('entries').onclick({target:{dataset:{edit:String(i)}}});
  refreshPicker();
  if(editing!==i)return false;
  picker.open=false;
  select.dispatchEvent(new CustomEvent('vistoria-saved-point-opened',{bubbles:true}));
  save();return true;
 }
 search.addEventListener('input',refreshPicker);
 select.onchange=()=>{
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
 const originalReset=reset;reset=function(){originalReset();picker.open=false;refreshPicker()};
 const originalFill=fill;fill=function(d){originalFill(d);picker.open=false;refreshPicker()};
 window.openSavedPointEditor=function(){
  const defaults={condition:'',priority:'Média',status:'Pendente'};
  const pending=editing!==null||photos.length||itemKeys.some(k=>{const el=$(k);if(!el)return false;const value=el.value.trim();if(!value)return false;if(k==='area'&&window.VistoriaAreaDefault?.isInherited())return false;if(el.tagName==='SELECT')return value!==(el.querySelector('option[selected]')||el.options[0])?.value;return value!==(defaults[k]||'')});
  if(!pending&&records.length)openPoint(0);
  refreshPicker();
 };
 document.addEventListener('vistoria-history-refreshed',refreshPicker);
 refreshPicker();
})();
