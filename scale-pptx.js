/* Exportação local, editável, a partir dos modelos CMOC de sete slides.
   O modelo é importado uma vez por aparelho; fotos e dados não saem do navegador. */
(()=>{
'use strict';
const MIME='application/vnd.openxmlformats-officedocument.presentationml.presentation';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const u16=(b,o)=>new DataView(b.buffer,b.byteOffset,b.byteLength).getUint16(o,true);
const u32=(b,o)=>new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(o,true);
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0});
function crc32(b){let c=0xffffffff;for(const v of b)c=crcTable[(c^v)&255]^(c>>>8);return (c^0xffffffff)>>>0}
async function unzip(buffer){
 const b=new Uint8Array(buffer);if(b.length>30e6||b.length<22)throw Error('Modelo PPTX inválido ou muito grande.');
 let end=b.length-22;while(end>=Math.max(0,b.length-65557)&&u32(b,end)!==0x06054b50)end--;
 if(end<0||u32(b,end)!==0x06054b50||u16(b,end+4)||u16(b,end+6))throw Error('Arquivo PPTX inválido.');
 const count=u16(b,end+10),size=u32(b,end+12),offset=u32(b,end+16);
 if(count>2000||offset+size>end)throw Error('Estrutura do modelo inválida.');
 const entries=new Map();let pos=offset,total=0;
 for(let i=0;i<count;i++){
  if(pos+46>b.length||u32(b,pos)!==0x02014b50)throw Error('Diretório PPTX inválido.');
  const flag=u16(b,pos+8),method=u16(b,pos+10),crc=u32(b,pos+16),packed=u32(b,pos+20),length=u32(b,pos+24),nl=u16(b,pos+28),extra=u16(b,pos+30),comment=u16(b,pos+32),local=u32(b,pos+42);
  if(pos+46+nl+extra+comment>b.length||flag&1||![0,8].includes(method)||local+30>b.length||u32(b,local)!==0x04034b50)throw Error('Modelo PPTX não suportado.');
  const name=dec.decode(b.subarray(pos+46,pos+46+nl));pos+=46+nl+extra+comment;
  if(name.startsWith('/')||name.split('/').includes('..')||name.includes('\\')||entries.has(name)||/vbaProject|activeX|embeddings\//i.test(name))throw Error('Modelo contém partes não permitidas.');
  total+=length;if(total>80e6||length>30e6)throw Error('Modelo descompactado muito grande.');
  const start=local+30+u16(b,local+26)+u16(b,local+28);if(start+packed>b.length)throw Error('Parte PPTX inválida.');
  let bytes=b.slice(start,start+packed);
  if(method===8){
   if(typeof DecompressionStream!=='function')throw Error('Atualize o navegador para abrir modelos PowerPoint.');
   const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),chunks=[];let n=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>length)throw Error('Parte PPTX excedeu o tamanho esperado.');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
   bytes=new Uint8Array(n);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
  }
  if(bytes.length!==length||crc32(bytes)!==crc)throw Error('Modelo PPTX corrompido.');
  entries.set(name,bytes);
 }
 return entries;
}
function zip(entries){
 const local=[],central=[];let offset=0,csize=0;
 for(const [name,bytes] of entries){
  const n=enc.encode(name),crc=crc32(bytes),h=new Uint8Array(30+n.length),v=new DataView(h.buffer);
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,bytes.length,true);v.setUint32(22,bytes.length,true);v.setUint16(26,n.length,true);h.set(n,30);
  const d=new Uint8Array(46+n.length),w=new DataView(d.buffer);
  w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint16(14,33,true);w.setUint32(16,crc,true);w.setUint32(20,bytes.length,true);w.setUint32(24,bytes.length,true);w.setUint16(28,n.length,true);w.setUint32(42,offset,true);d.set(n,46);
  local.push(h,bytes);central.push(d);offset+=h.length+bytes.length;csize+=d.length;
 }
 const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.size,true);v.setUint16(10,entries.size,true);v.setUint32(12,csize,true);v.setUint32(16,offset,true);
 return new Blob([...local,...central,end],{type:MIME});
}
const num=s=>{const t=String(s??'').trim();return /^[+-]?\d+(?:[,.]\d+)?$/.test(t)&&Number.isFinite(Number(t.replace(',','.')))?Number(t.replace(',','.')):null};
const fmt=(n,d=6)=>n===null||!Number.isFinite(n)?'—':n.toLocaleString('pt-BR',{maximumFractionDigits:d});
const zh=(n,d=6)=>n===null||!Number.isFinite(n)?'—':Number(n.toFixed(d)).toString();
const sign=n=>n===null?'—':(n>0?'+':'')+fmt(n);
const measure=(v,u)=>v===null?'—':fmt(v)+' '+u;
const measureZh=(v,u)=>v===null?'—':zh(v)+' '+u;
const err=(n,stat=false)=>n===null?'Não registrado':n.toLocaleString('pt-BR',{minimumFractionDigits:stat?2:4,maximumFractionDigits:Math.abs(n)<.01?6:4})+'%';
const errZh=(n,stat=false)=>n===null?'未记录':n.toLocaleString('en-US',{useGrouping:false,minimumFractionDigits:stat?2:4,maximumFractionDigits:Math.abs(n)<.01?6:4})+'%';
const dates=d=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(d||''))throw Error('Informe a data da vistoria.');const [y,m,day]=d.split('-').map(Number),date=new Date(Date.UTC(y,m-1,day));if(date.getUTCFullYear()!==y||date.getUTCMonth()+1!==m||date.getUTCDate()!==day)throw Error('Data inválida.');return {short:d.split('-').reverse().join('/'),dateLong:date.toLocaleDateString('pt-BR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}),dateZh:y+'年'+m+'月'+day+'日'}};
function pointInfo(p,meta){
 let a;try{a=JSON.parse(p.checklistData||'[]')[0]}catch{}
 if(!a?.profile?.startsWith('Balança')||a.access==='blocked')throw Error('Selecione uma balança de rotina disponível.');
 if(!String(p.tag||'').trim())throw Error('Informe o TAG da balança.');
 const d=a.calibration||{},reference=num(a.reference),indicated=num(a.indicated),manual=num(a.errorPercent);
 if((String(a.reference||'').trim()||String(a.indicated||'').trim())&&(!(reference>0)||indicated===null))throw Error('Informe padrão positivo e leitura na mesma unidade.');
 const calculated=reference>0&&indicated!==null;
 const error=calculated?(indicated-reference)/reference*100:manual,limit=num(a.limit);
 if(error===null)throw Error('Informe a aferição (padrão e leitura) ou o erro efetivamente medido.');
 return {tag:p.tag.trim(),name:d.name||p.tag.trim(),model:d.model||'Não informado',modelZh:d.model||'未记录',area:p.area||meta.reportArea||'Não informada',os:p.pointWorkOrder||meta.workOrder||'Não informada',osZh:p.pointWorkOrder||meta.workOrder||'未记录',stat:['Balança estática','Balança CF estática'].includes(a.profile),cf:a.profile==='Balança CF estática',activity:d.activity==='calibration'?'calibration':'verification',reference,indicated,calculated,error,limit,unit:['kg','t','t/h','kg/h'].includes(a.unit)?a.unit:'kg',zeroBefore:num(d.zeroBefore),zeroAfter:num(d.zeroAfter),spanBefore:num(d.spanBefore),spanAfter:num(d.spanAfter),initialZero:num(d.initialZero),finalZero:num(d.finalZero),photos:p.photos||[],status:p.status||'',priority:p.priority||''};
}
function assessment(p,cn=false){if(p.limit===null)return cn?'未记录验收限值':'Critério de aceitação não informado';return Math.abs(p.error)>p.limit?(cn?'超出记录的限值 ±'+zh(p.limit)+'%':'Fora do limite informado (±'+fmt(p.limit)+'%)'):(cn?'在记录的限值 ±'+zh(p.limit)+'% 内':'Dentro do limite informado (±'+fmt(p.limit)+'%)')}
function formula(p,cn=false){return p.calculated?(cn?'[('+zh(p.indicated)+' − '+zh(p.reference)+') ÷ '+zh(p.reference)+'] × 100 = '+errZh(p.error,p.stat):'[('+fmt(p.indicated)+' − '+fmt(p.reference)+') ÷ '+fmt(p.reference)+'] × 100 = '+err(p.error,p.stat)):(cn?'记录误差 '+errZh(p.error,p.stat)+'（未重新计算）':'Erro informado: '+err(p.error,p.stat)+' (não recalculado)')}
function integrator(meta,p){
 const date=dates(meta.date),title=p.activity==='calibration'?'CALIBRAÇÃO':'VERIFICAÇÃO',titleZh=p.activity==='calibration'?'校准':'核验';
 const z=p.zeroBefore!==null&&p.zeroAfter!==null?p.zeroAfter-p.zeroBefore:null,s=p.spanBefore!==null&&p.spanAfter!==null?p.spanAfter-p.spanBefore:null;
 const zeroArrow=fmt(p.zeroBefore)+' → '+fmt(p.zeroAfter),spanArrow=fmt(p.spanBefore)+' → '+fmt(p.spanAfter);
 const result=err(p.error),resultZh=errZh(p.error),act=p.activity==='calibration'?'Calibração / ajuste':'Verificação / aferição';
 const header=p.name+' • '+p.tag+' • '+date.short;
 const trace='Zero: '+zeroArrow+'; Escala: '+spanArrow+'. Valores registrados no checklist.';
 const traceZh='零点：'+zh(p.zeroBefore)+' → '+zh(p.zeroAfter)+'；标定系数：'+zh(p.spanBefore)+' → '+zh(p.spanAfter)+'。数据来自检查表。';
 return {...date,title:title+' DA BALANÇA '+p.name+' | '+p.tag,titleZh:p.name+' 皮带秤'+titleZh+'报告 | '+p.tag,subtitle:'OS '+p.os+' • '+p.model,subtitleZh:'工单 '+p.osZh+' • '+p.modelZh,header,techHeader:p.name+' • '+p.model+' • Antes e após / 调整前后',adjustCount:String(Number(z!==null&&z!==0)+Number(s!==null&&s!==0)).padStart(2,'0'),os:p.os,zeroBefore:fmt(p.zeroBefore),zeroAfter:fmt(p.zeroAfter),zeroArrow,zeroDelta:sign(z),spanBefore:fmt(p.spanBefore),spanAfter:fmt(p.spanAfter),spanArrow,spanDelta:sign(s),intro:act+' da '+p.name+' ('+p.tag+'), no integrador '+p.model+'. Erro '+(p.calculated?'calculado':'informado')+': '+result+'.',introZh:p.name+'（'+p.tag+'）'+titleZh+'，积算仪 '+p.modelZh+'。误差：'+resultZh+'。',trace,traceZh,photosIntro:'Registros de zero e escala antes e após, quando informados.',photosIntroZh:'零点常数和标定系数前后记录（如已提供）。',photoFooter:'Evidências do checklist • '+date.short,error:result,formulaPt:formula(p),formulaZh:formula(p,true),conclusion:act+' registrada para '+p.name+'. '+trace+' Erro: '+result+'. '+assessment(p)+'.',conclusionZh:p.name+' '+titleZh+'记录。'+traceZh+'误差：'+resultZh+'。'+assessment(p,true)+'。',errorPt:formula(p),errorZh:formula(p,true),osLabel:'OS '+p.os,osZh:'工单编号 · '+date.dateZh,osDescription:'Instrumentação • '+p.area+' • '+(meta.author||'Técnico não informado')};
}
function staticMap(meta,points){
 const date=dates(meta.date),p=points[0],names=points.map(x=>x.name).join(' / '),models=[...new Set(points.map(x=>x.model))].join(' / '),modelsZh=[...new Set(points.map(x=>x.modelZh))].join(' / '),refs=[...new Set(points.map(x=>measure(x.reference,x.unit)))].join(' / '),refsZh=[...new Set(points.map(x=>measureZh(x.reference,x.unit)))].join(' / '),header='Verificação de pesagem • '+date.short,headerZh='称重核验 • '+date.dateZh;
 const zeroSummary=points.map(x=>x.name+': '+(x.initialZero===null?'':measure(x.initialZero,x.unit)+' antes → ')+measure(x.finalZero,x.unit)).join('; ');
 const zeroSummaryZh=points.map(x=>x.name+'：'+(x.initialZero===null?'':measureZh(x.initialZero,x.unit)+' → ')+measureZh(x.finalZero,x.unit)).join('；');
 const massSummary=points.map(x=>x.name+': '+measure(x.reference,x.unit)+' → '+measure(x.indicated,x.unit)).join('; ');
 const massSummaryZh=points.map(x=>x.name+'：'+measureZh(x.reference,x.unit)+' → '+measureZh(x.indicated,x.unit)).join('；');
 const conclusion=points.map(x=>x.name+': zero '+measure(x.finalZero,x.unit)+', erro '+err(x.error,true)+'. '+assessment(x)).join('; ')+'.';
 const conclusionZh=points.map(x=>x.name+'：零点 '+measureZh(x.finalZero,x.unit)+'，误差 '+errZh(x.error,true)+'。'+assessment(x,true)).join('；')+'。';
 const id=points.map(x=>x.name+' ('+x.tag+')'+(x.cf?' · OS '+x.os:'')).join('; '),group=p.area;
 const map={...date,title:'VERIFICAÇÃO DAS BALANÇAS | '+names,titleZh:'静态秤 '+names+' 称重核验报告',subtitle:models+' • '+refs+' • OS '+[...new Set(points.map(x=>x.os))].join(' / '),subtitleZh:modelsZh+' • '+refsZh+' • 工单 '+[...new Set(points.map(x=>x.osZh))].join(' / '),header,headerZh,count:String(points.length).padStart(2,'0'),referenceSummary:refs,referenceSummaryZh:refsZh,intro:'Verificação de '+names+' em '+group+'. Indicador: '+models+'.',introZh:group+' '+names+' 静态秤核验；显示仪 '+modelsZh+'。',conclusion,conclusionZh,identification:id+' • '+models,identificationZh:id+' • '+modelsZh,zeroSummary,zeroSummaryZh,massHeading:'Aferição com padrão',massHeadingZh:'标准砝码核验',massSummary,massSummaryZh,photoDescription:'Registros dos conjuntos de pesagem, quando disponíveis.',groupName:group+' — '+names,groupNameZh:'静态秤 '+names,photosIntro:'Indicação sem carga e leitura com padrão, quando registradas.',photosIntroZh:'空载零点与参考砝码示值（如已记录）。',photosFooter:names+' • zero e aferição',photosFooterZh:names+' 零点及砝码核验',resultTitle:'RESULTADOS DA AFERIÇÃO | '+date.short,formulaPt:points.map(x=>x.name+': '+formula(x)).join(' • '),formulaZh:points.map(x=>x.name+'：'+formula(x,true)).join('；'),conclusionTitle:names+' — verificação do zero e aferição',conclusionTitleZh:names+' — 零点及砝码核验',credit:'Instrumentação • '+(meta.author||'Técnico não informado')};
 for(let i=1;i<=2;i++){const x=points[i-1];Object.assign(map,{['tag'+i]:x?(x.cf?x.name+' · '+x.tag:x.name):'—',['zeroLabel'+i]:x?x.name+' · zero sem massa':'Não selecionada',['massLabel'+i]:x?x.name+' · com padrão':'Não selecionada',['zero'+i]:x?measure(x.finalZero,x.unit):'—',['reference'+i]:x?measure(x.reference,x.unit):'—',['indicated'+i]:x?measure(x.indicated,x.unit):'—',['difference'+i]:x&&x.calculated?measure(x.indicated-x.reference,x.unit):'—',['error'+i]:x?err(x.error,true):'—'});}
 return map;
}
const slots={
 integrator:[['image40.jpg','Zero antes',1.1],['image41.jpg','Zero após',1.1],['image42.jpg','Escala antes',1.1],['image43.jpg','Escala após',1.1],['image44.jpg','Ordem de serviço',3.18182],['image45.jpg','Peso indicado',2.99145]],
 static:[['image46.jpg','Conjunto de pesagem',.75,0],['image47.jpg','Conjunto de pesagem',.75,1],['image48.jpg','Zero indicado',1.26415,0],['image49.jpg','Peso indicado',1.26415,0],['image50.jpg','Zero indicado',1.26415,1],['image51.jpg','Peso indicado',1.26415,1]]
};
const marker=role=>'[Calibração: '+role+']';
const isRole=(photo,role)=>String(photo?.caption||'').startsWith(marker(role));
const xmlText=s=>String(s??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
function validateTemplate(parts,kind){
 if(!parts.has('[Content_Types].xml')||!parts.has('ppt/presentation.xml'))throw Error('Modelo PowerPoint inválido.');
 const slides=[...parts.keys()].filter(k=>/^ppt\/slides\/slide\d+\.xml$/.test(k));if(slides.length!==7)throw Error('Selecione o modelo CMOC de sete slides preparado para o aplicativo.');
 const all=slides.map(k=>dec.decode(parts.get(k))).join('');
 if(!all.includes('{{title}}')||!all.includes(kind==='static'?'{{reference2}}':'{{zeroBefore}}')||slots[kind].some(([file])=>!parts.has('ppt/media/'+file)))throw Error('Modelo incorreto. Utilize o modelo preparado para este tipo de balança.');
 for(const [name,bytes] of parts)if(name.endsWith('.rels')&&/TargetMode\s*=\s*["']External["']/i.test(dec.decode(bytes)))throw Error('Modelo contém vínculos externos.');
 return slides;
}
async function renderPhoto(linked,ratio,showCaptions=false){
 const selected=(linked||[]).filter(photo=>photo?.src&&/^data:image\/jpeg;base64,/.test(photo.src));
 const canvas=document.createElement('canvas');canvas.width=selected.length>1?1600:1000;canvas.height=Math.round(canvas.width/ratio);
 const ctx=canvas.getContext('2d');ctx.fillStyle='#f0eef4';ctx.fillRect(0,0,canvas.width,canvas.height);
 if(selected.length){
  const cols=Math.min(selected.length,Math.max(1,Math.ceil(Math.sqrt(selected.length*ratio)))),rows=Math.ceil(selected.length/cols),gap=selected.length>1?12:0;
  const cw=canvas.width/cols,ch=canvas.height/rows;
  for(const [i,photo] of selected.entries()){
   const im=new Image();im.src=photo.src;await im.decode();
   const caption=showCaptions?String(photo.caption||'').replace(/^\[Calibração: [^\]]+\]\s*/,'').trim():'';
   const capHeight=caption?Math.min(ch*.22,90):0;
   const f=Math.min((cw-gap)/im.naturalWidth,Math.max(1,ch-gap-capHeight)/im.naturalHeight),w=im.naturalWidth*f,h=im.naturalHeight*f;
   const inRow=Math.min(cols,selected.length-Math.floor(i/cols)*cols);
   const x=(canvas.width-inRow*cw)/2+(i%cols)*cw+(cw-w)/2,y=Math.floor(i/cols)*ch+(ch-capHeight-h)/2;
   ctx.drawImage(im,x,y,w,h);
   if(caption){const cellX=(canvas.width-inRow*cw)/2+(i%cols)*cw;ctx.fillStyle='#514461';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold '+Math.max(12,Math.min(24,Math.floor(capHeight*.42)))+'px Arial';const label=caption.length>140?caption.slice(0,137)+'…':caption;ctx.fillText(label,cellX+cw/2,Math.floor(i/cols)*ch+ch-capHeight/2,cw-12);}
  }
 }else{ctx.fillStyle='#665d76';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 30px Arial';ctx.fillText('Sem foto vinculada',canvas.width/2,canvas.height/2);}
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.91));if(!blob)throw Error('Não foi possível preparar as fotos.');return new Uint8Array(await blob.arrayBuffer());
}
async function buildPresentation(template,meta,points,kind){
 const parts=await unzip(await template.arrayBuffer()),slides=validateTemplate(parts,kind),map=kind==='static'?staticMap(meta,points):integrator(meta,points[0]);
 for(const name of slides){
  let xml=dec.decode(parts.get(name));xml=xml.replace(/\{\{(\w+)\}\}/g,(_,k)=>{if(!Object.prototype.hasOwnProperty.call(map,k))throw Error('Campo do modelo não reconhecido: '+k);return xmlText(map[k]);});
  if(kind==='integrator'&&!points[0].calculated)xml=xml.replace(/Erro calculado \/ 计算误差/g,'Erro informado / 已记录误差');
  if(kind==='integrator'&&points[0].activity==='verification')xml=xml.replace(/BALANÇA ATENDIDA/g,'BALANÇA VERIFICADA').replace(/Abrangência da calibração/g,'Abrangência da verificação').replace(/Registros fotográficos da calibração/g,'Registros fotográficos da verificação').replace(/ERRO DE CALIBRAÇÃO/g,'ERRO DE AFERIÇÃO');
  parts.set(name,enc.encode(xml));
 }
 for(const [file,role,ratio,index=0] of slots[kind])parts.set('ppt/media/'+file,await renderPhoto(points[index]?.photos.filter(p=>isRole(p,role)),ratio,Boolean(points[index]?.cf)));
 return zip(parts);
}
const scaleFields=document.getElementById('routineScaleFields');if(!scaleFields||!window.VistoriaScaleChecklist)return;
const section=document.createElement('details');section.className='routine-presentation';section.open=true;
section.innerHTML='<summary><b>Gerar apresentação gerencial (PowerPoint)</b></summary><p class="muted">Modelo CMOC, 7 slides, português e chinês. Preencha os dados acima e vincule as fotos abaixo. O arquivo é gerado no aparelho.</p><p id="scaleTemplateState" class="muted"></p><button type="button" class="secondary" id="scalePhotoJump">Adicionar fotos da câmera, Google Fotos ou galeria</button><div id="scalePhotoRoles"></div><label id="scaleSecondWrap" hidden>Outro integrador do CF<select id="scaleSecond"></select><small class="muted">Preencha e salve as duas balanças CF no formulário duplo; BL01 e BL02 compartilham TAG e OS, com checklist, medições e fotos individuais. Gere o PDF e PowerPoint consolidados. Lance as horas uma única vez.</small></label><button type="button" id="scalePowerPoint">Gerar PowerPoint (.pptx)</button><p id="scalePowerPointState" role="status" class="muted"></p>';
scaleFields.append(section);
window.VistoriaCFPhotoLayout=function(pair){const target=pair?$('cf1Evidence'):scaleFields;if(target&&section.parentElement!==target)target.append(section);section.querySelector('summary b').textContent=pair?'Vincular fotos do BL01':'Gerar apresentação gerencial (PowerPoint)';section.open=true;};
window.VistoriaCFPhotoLayout($('form').dataset.cfPair==='true');
const currentKind=()=>['Balança estática','Balança CF estática'].includes($('routineProfile').value)?'static':'integrator';
const currentCF=()=>$('routineProfile').value==='Balança CF estática';
const templateCache=new Map();
async function getTemplate(kind){
 if(templateCache.has(kind))return templateCache.get(kind);
 const encoded=window.VistoriaScaleTemplates?.[kind];
 if(!encoded)throw Error('Modelo CMOC indisponível. Atualize o aplicativo com internet.');
 const binary=atob(encoded),bytes=new Uint8Array(binary.length);
 for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
 const blob=new Blob([bytes],{type:MIME});
 validateTemplate(await unzip(await blob.arrayBuffer()),kind);
 templateCache.set(kind,blob);return blob;
}
async function refreshTemplateState(){
 const kind=currentKind(),state=$('scaleTemplateState');
 try{await getTemplate(kind);if(kind===currentKind())state.textContent='Modelo CMOC '+(kind==='static'?'de aferição estática':'de calibração integradora')+' selecionado automaticamente.';}
 catch(e){if(kind===currentKind())state.textContent=e.message;}
}
const scaleNameKey=value=>String(value||'').trim().toLocaleLowerCase('pt-BR').replace(/\s+/g,' ');
function distinctStaticScale(first,second){if(!second.stat||!second.cf||!scaleNameKey(first.tag)||!scaleNameKey(second.tag))return false;const a=scaleNameKey(first.name),b=scaleNameKey(second.name);if(scaleNameKey(first.tag)!==scaleNameKey(second.tag))return true;return ((a==='bl01'&&b==='bl02')||(a==='bl02'&&b==='bl01'))&&!!scaleNameKey(first.os)&&scaleNameKey(first.os)===scaleNameKey(second.os);}
function refreshRoles(){
 window.VistoriaCFPhotoLayout($('form').dataset.cfPair==='true');
 const kind=currentKind(),host=$('scalePhotoRoles');host.replaceChildren();
 if(!photos.length){const p=document.createElement('p');p.className='muted';p.textContent='Selecione uma ou mais fotos do Google Fotos / galeria em cada campo ou use as evidências já adicionadas.';host.append(p);}
 for(const role of [...new Set(slots[kind].map(s=>s[1]))]){
  const linked=photos.map((p,i)=>({p,i})).filter(({p})=>isRole(p,role));
  const label=document.createElement('label'),select=document.createElement('select');label.textContent=role+' — '+linked.length+' '+(linked.length===1?'foto vinculada':'fotos vinculadas');select.append(new Option('Adicionar foto existente…',''));
  for(const [i,p] of photos.entries())if(!isRole(p,role))select.append(new Option('Foto '+(i+1)+(p.caption?' — '+p.caption.slice(0,80):''),String(i)));
  select.disabled=select.options.length===1;
  select.onchange=()=>{if(busy)return;const choice=select.value;if(choice!==''&&photos[Number(choice)]){const p=photos[Number(choice)];p.caption=currentCF()&&window.VistoriaCFPhotoCaption?window.VistoriaCFPhotoCaption.make(role,$('tag').value,window.VistoriaCFPhotoCaption.note(p.caption)):marker(role)+' '+String(p.caption||'').replace(/^\[Calibração: [^\]]+\]\s*/,'');thumbs();save();}};
  label.append(select);host.append(label);
  for(const {p,i} of linked){
   const row=document.createElement('div');row.style.cssText='display:flex;align-items:center;gap:8px;margin:4px 0';
   const name=document.createElement('span');name.textContent='Foto '+(i+1)+(currentCF()?' · '+String(p.caption||'').replace(/^\[Calibração: [^\]]+\]\s*/,''):'');name.style.flex='1';
   const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='Desvincular';remove.setAttribute('aria-label','Desvincular foto '+(i+1)+' de '+role);
   remove.onclick=()=>{if(busy||!photos.includes(p)||!isRole(p,role))return;p.caption=currentCF()&&window.VistoriaCFPhotoCaption?window.VistoriaCFPhotoCaption.note(p.caption):p.caption.slice(marker(role).length).trim();thumbs();save();};
   row.append(name,remove);host.append(row);
  }
  const picker=document.createElement('input');picker.type='file';picker.accept='image/*';picker.multiple=true;picker.hidden=true;
  const pick=document.createElement('button');pick.type='button';pick.className='secondary';pick.textContent='Vincular fotos do Google Fotos / galeria';pick.setAttribute('aria-label','Vincular uma ou mais fotos do Google Fotos ou galeria: '+role);
  pick.style.cssText='width:100%;margin:6px 0 14px;min-height:44px';
  let context;
  const samePoint=()=>context&&context.photos===photos&&context.report===activeReportId&&context.editing===editing&&context.tag===$('tag').value&&context.kind===currentKind()&&context.profile===$('routineProfile').value;
  pick.onclick=()=>{
   if(busy)return notify('Aguarde a importação da foto anterior.');
   if(photos.length>=8)return notify('Limite de 8 fotos por registro. Remova uma foto ou vincule uma já adicionada.');
   context={photos,report:activeReportId,editing,tag:$('tag').value,kind:currentKind(),profile:$('routineProfile').value};
   picker.value='';picker.click();
  };
  picker.onchange=async()=>{
   const files=Array.from(picker.files||[]);picker.value='';if(!files.length)return;
   if(!samePoint())return notify('O ponto mudou. Selecione as fotos novamente.');
   if(busy)return notify('Aguarde a importação anterior e tente novamente.');
   const remaining=8-photos.length;
   if(files.length>remaining)return notify('Limite de 8 fotos por registro. Você pode adicionar '+remaining+' agora.');
   busy++;$('submit').disabled=true;pick.disabled=true;
   try{
    const imported=[];
    for(const file of files){
     const photo=await compress(file);
     if(!samePoint())throw Error('O ponto mudou. Selecione as fotos novamente.');
     photo.caption=currentCF()&&window.VistoriaCFPhotoCaption?window.VistoriaCFPhotoCaption.make(role,context.tag):marker(role);imported.push(photo);
    }
    if(!samePoint())throw Error('O ponto mudou. Selecione as fotos novamente.');
    if(photos.length+imported.length>8)throw Error('Limite de 8 fotos por registro.');
    photos.push(...imported);thumbs();save();
    notify(imported.length+' '+(imported.length===1?'foto vinculada':'fotos vinculadas')+': '+role+'.');
   }catch(e){notify(e.message||'Não foi possível importar as fotos.');}
   finally{busy--;$('submit').disabled=busy>0;pick.disabled=false;}
  };
  host.append(pick,picker);
 }
 const select=$('scaleSecond'),old=select.value;select.replaceChildren(new Option(currentCF()?'Selecione o outro integrador do CF':'Somente a balança atual',''));
 $('scaleSecondWrap').hidden=!currentCF();
 if(currentCF())for(const [i,p] of records.entries()){if(i===editing)continue;try{const info=pointInfo(p,{workOrder:$('workOrder').value});const first={tag:$('tag').value,name:$('scaleName').value||$('tag').value,os:$('pointWorkOrder').value||$('workOrder').value};if(distinctStaticScale(first,info))select.append(new Option(info.tag+' · '+info.name+' · OS '+info.os,String(i)));}catch{}}
 if(old&&[...select.options].some(o=>o.value===old))select.value=old;else if(currentCF()&&select.options.length===2)select.selectedIndex=1;
}
$('scalePhotoJump').onclick=()=>$('form').querySelector('.photo')?.scrollIntoView({behavior:'smooth',block:'start'});
$('routineProfile').addEventListener('change',()=>{refreshRoles();void refreshTemplateState()});
const originalThumbs=thumbs;thumbs=function(){const v=originalThumbs.apply(this,arguments);if(currentCF()&&window.VistoriaCFPhotoCaption){for(const input of $('thumbs').querySelectorAll('[data-caption]')){const p=photos[Number(input.dataset.caption)],role=window.VistoriaCFPhotoCaption.role(p?.caption);if(!role)continue;const label=document.createElement('small');label.textContent='TAG '+($('tag').value.trim()||'a informar')+' / '+($('scaleName').value||'BL01')+' — '+role;input.before(label);input.value=window.VistoriaCFPhotoCaption.note(p.caption);input.placeholder='Complemento da legenda (opcional)';input.dataset.cfCaptionRole=role;}}refreshRoles();return v};
$('thumbs').addEventListener('input',event=>{const input=event.target,role=input.dataset?.cfCaptionRole;if(!role||!currentCF()||!window.VistoriaCFPhotoCaption)return;const p=photos[Number(input.dataset.caption)];if(!p)return;event.stopImmediatePropagation();p.caption=window.VistoriaCFPhotoCaption.make(role,$('tag').value+' / '+($('scaleName').value||'BL01'),input.value);save();},true);
const originalFill=fill;fill=function(){const v=originalFill.apply(this,arguments);refreshRoles();void refreshTemplateState();return v};
const originalReset=reset;reset=function(){const v=originalReset.apply(this,arguments);$('scaleSecond').value='';refreshRoles();void refreshTemplateState();return v};
$('scaleName').addEventListener('change',refreshRoles);
$('entries').addEventListener('click',event=>{if(event.target.closest('[data-edit],[data-duplicate-item]'))queueMicrotask(()=>{refreshRoles();void refreshTemplateState();});},true);
$('routineMode').addEventListener('click',()=>{refreshRoles();void refreshTemplateState()});
$('routineEquipment').addEventListener('change',()=>{refreshRoles();void refreshTemplateState()});
$('savedPointPicker')?.addEventListener('vistoria-saved-point-opened',()=>{refreshRoles();void refreshTemplateState()});
$('scalePowerPoint').onclick=async()=>{
 const button=$('scalePowerPoint'),status=$('scalePowerPointState');button.disabled=true;
 try{
  const current=window.VistoriaScaleChecklist.current(),p=pointInfo(current.point,current.meta),kind=p.stat?'static':'integrator',points=[p];
  if(p.cf){if($('scaleSecond').value==='')throw Error('Salve e selecione o outro integrador do CF para gerar a apresentação conjunta.');const other=records[Number($('scaleSecond').value)];if(!other||Number($('scaleSecond').value)===current.editing)throw Error('Selecione outro ponto de balança válido.');const q=pointInfo(other,current.meta);if(!distinctStaticScale(p,q))throw Error('Selecione BL01 e BL02 com o mesmo TAG e OS.');points.push(q);}
  const template=await getTemplate(kind);if(!template)throw Error('Modelo CMOC indisponível. Atualize o aplicativo.');
  status.textContent='Preparando apresentação...';
  const result=await buildPresentation(template,current.meta,points,kind),filename=('Calibracao-'+points.map(x=>x.name).join('-')+'-'+current.meta.date).replace(/[^a-zA-Z0-9À-ÿ._-]/g,'_').slice(0,150)+'.pptx';
  const url=URL.createObjectURL(result),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  status.textContent='PowerPoint gerado com os dados do checklist. Confira as evidências antes de enviar.';save();
 }catch(e){status.textContent=e.message;notify(e.message)}finally{button.disabled=false;}
};

const cfExports=document.createElement('section');cfExports.id='cfExports';cfExports.className='card';cfExports.hidden=true;
cfExports.innerHTML='<h3>Relatórios · Concentrado final</h3><p id="cfExportTags" class="muted"></p><div class="actions"><button type="button" id="cfExportPdf">PDF das duas balanças</button><button type="button" id="cfExportPpt">PowerPoint das duas balanças</button></div><p id="cfExportState" class="muted" role="status"></p>';
$('entries').before(cfExports);
function savedCFPair(){const items=records.map((p,i)=>({p,i})).filter(({p})=>{try{return JSON.parse(p.checklistData||'[]')[0]?.profile==='Balança CF estática'}catch{return false}});if(items.length!==2)return [];const info=({p})=>({tag:p.tag,name:JSON.parse(p.checklistData||'[]')[0]?.calibration?.name,os:p.pointWorkOrder||$('workOrder').value,stat:true,cf:true});return distinctStaticScale(info(items[0]),info(items[1]))?items.sort((a,b)=>String(info(a).name).localeCompare(String(info(b).name))):[];}
function paintCFExports(){const pair=savedCFPair();cfExports.hidden=pair.length!==2;if(pair.length===2)$('cfExportTags').textContent=pair.map(({p})=>(JSON.parse(p.checklistData||'[]')[0]?.calibration?.name||p.tag)).join(' + ')+' · '+[...new Set(pair.map(({p})=>p.tag))].join(' / ')+' · OS '+[...new Set(pair.map(({p})=>p.pointWorkOrder||$('workOrder').value||'não informada'))].join(' / ');}
async function exportSavedCF(asPpt){
 const pair=savedCFPair();if(pair.length!==2)return notify('Salve BL01 e BL02 na mesma vistoria.');
 if(window.VistoriaExplicitEdit?.active?.())return notify('Salve ou descarte a edição atual antes de exportar.');
 const snapshot=structuredClone(data()),button=$(asPpt?'cfExportPpt':'cfExportPdf'),status=$('cfExportState');button.disabled=true;status.textContent='Preparando arquivo…';
 try{if(asPpt){const points=pair.map(({i})=>pointInfo(snapshot.records[i],snapshot.meta));const result=await buildPresentation(await getTemplate('static'),snapshot.meta,points,'static');const url=URL.createObjectURL(result),a=document.createElement('a');a.href=url;a.download=('CF-'+points.map(x=>x.tag).join('-')+'-'+snapshot.meta.date).replace(/[^a-zA-Z0-9À-ÿ._-]/g,'_')+'.pptx';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}else{snapshot.records=pair.map(({i})=>snapshot.records[i]);snapshot.exportPointNumbers=pair.map(({i})=>i+1);delete snapshot.pending;snapshot.meta.sourcePdf='';snapshot.meta.sourcePdfName='';await exportReportDocuments([snapshot]);}status.textContent='Confira o arquivo gerado.';}catch(e){status.textContent=e.message;notify(e.message);}finally{button.disabled=false;}
}
window.VistoriaCFExport=exportSavedCF;
$('cfExportPdf').onclick=()=>void exportSavedCF(false);$('cfExportPpt').onclick=()=>void exportSavedCF(true);
const cfPriorRender=render;render=function(){const v=cfPriorRender.apply(this,arguments);paintCFExports();return v;};paintCFExports();

refreshRoles();void refreshTemplateState();document.addEventListener('vistoria-history-refreshed',()=>{void refreshTemplateState();paintCFExports();});
})();
