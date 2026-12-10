/* Explicit deletion in the editor, without requiring valid form fields. */
(()=>{
 function removePoint(index){
  if(busy||historyBusy)return notify('Aguarde a operação atual.');
  if(!records[index])return;
  if(!confirm('Excluir este ponto e suas fotos?'))return;
  records.splice(index,1);
  if(editing===index)reset();else if(editing!==null&&editing>index)editing--;
  render();save();notify('Ponto excluído.');
 }
 function retractAfterCancel(){
  // O apontamento mantém seu retorno próprio; não ocultar os controles desse fluxo.
  if(weeklyVistoriaReturn?.reportId===activeReportId)return;
  window.VistoriaInspectionEntry?.choose();
  const entry=$('inspectionEntryActions');
  if(entry)entry.scrollIntoView({block:'start',behavior:'auto'});
  window.scrollTo({top:0,behavior:'auto'});
 }
 const cancel=$('cancel'),originalCancel=cancel.onclick;
 cancel.onclick=function(event){
  if(busy||historyBusy)return notify('Aguarde a operação atual.');
  originalCancel?.call(this,event);
  retractAfterCancel();
 };
 const button=document.createElement('button');button.type='button';button.id='deleteEditingPoint';button.className='danger';
 button.textContent='Excluir ponto em edição / descartar novo ponto';$('cancel').after(button);
 button.onclick=()=>{
  if(editing!==null)return removePoint(editing);
  if(busy||historyBusy)return notify('Aguarde a operação atual.');
  if(!confirm('Descartar os campos e fotos do novo ponto ainda não adicionado?'))return;
  reset();render();save();retractAfterCancel();notify('Novo ponto descartado.');
 };
 const previous=$('entries').onclick;
 $('entries').onclick=e=>{const index=e.target.dataset.delete;if(index!==undefined)return removePoint(Number(index));return previous(e)};
})();
