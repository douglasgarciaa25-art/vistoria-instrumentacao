(()=>{'use strict';
const el=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e};
const home=document.getElementById('view-home');if(!home)return;
// Decorative icons only: counts, filtering and CSV continue to use the existing data.
const indicatorIconPaths={chart:'<path d="M3 3v18h18M7 17v-5h3v5M12 17V8h3v9M17 17V4h3v13"/>',area:'<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',total:'<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Zm0 0v6h6M8 13h8M8 17h5"/>',pending:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/>',progress:'<path d="M20 7v5h-5M4 17v-5h5M5 8a8 8 0 0 1 13-3l2 2M4 17l2 2a8 8 0 0 0 13-3"/>',done:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',critical:'<path d="m10.3 4-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0ZM12 9v4m0 4h.01"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>'};
function indicatorIcon(kind){
 const node=document.createElement('span');node.className='indicator-icon';node.setAttribute('aria-hidden','true');
 node.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false">'+indicatorIconPaths[kind]+'</svg>';return node;
}
const panel=el('section');panel.className='card';const heading=el('h2');heading.className='indicator-heading';heading.append(indicatorIcon('chart'),el('span','Indicadores de manutenção'));panel.append(heading);
panel.classList.add('maintenance-indicators');
panel.append(el('p','Pontos registrados neste aparelho, incluindo vistorias recebidas pela sincronização.'));
const holder=el('label');holder.className='indicator-area';const areaLabel=el('span');areaLabel.className='indicator-area-label';areaLabel.append(indicatorIcon('area'),el('span','Área da vistoria'));holder.append(areaLabel);
const filter=el('select');filter.setAttribute('aria-label','Área dos indicadores');holder.append(filter);
const summary=el('div');summary.className='indicator-grid home-indicator-summary';summary.setAttribute('aria-live','polite');panel.append(summary);
const csv=el('button');csv.type='button';csv.className='indicator-export';csv.append(indicatorIcon('download'),el('span','Exportar indicadores para Excel (CSV)'));const controls=el('div');controls.className='indicator-controls';controls.append(holder,csv);panel.append(controls);
const trend=el('section');trend.className='card indicator-trend';const trendHeading=el('h2');trendHeading.append(indicatorIcon('chart'),el('span','Evolução da conclusão'));trend.append(trendHeading);const trendBody=el('div');trend.append(trendBody);
const recent=el('section');recent.className='card indicator-recent';const recentHeading=el('div');recentHeading.className='indicator-recent-heading';const recentTitle=el('h2','Últimas vistorias');const all=el('button','Ver todas →');all.type='button';all.className='secondary';all.onclick=()=>{document.getElementById('historyPanel')?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});};recentHeading.append(recentTitle,all);recent.append(recentHeading);const recentBody=el('div');recent.append(recentBody);
const anchor=home.querySelector('.home-metrics-disclosure')||home.querySelector('.metrics');anchor.after(panel,trend);document.getElementById('historyPanel').before(recent);
function indicatorRows(){return window.VistoriaAllReportRows().map(({r:p,doc})=>({p,m:doc.meta,area:vistoriaReportArea(doc)}))}
function indicatorFilter(data,area){
 const key=v=>String(v||'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
 return data.filter(row=>!area||key(row.area)===area);
}
function rows(){return indicatorFilter(indicatorRows(),filter.value)}
function homeIndicatorStats(data){const total=data.length,done=data.filter(x=>['Corrigido','Sem pendência'].includes(x.p.status)).length;return {total,done,rate:total?Math.round(100*done/total):null};}
// A evolução usa somente medições efetivamente registradas neste aparelho; não reconstrói o passado.
function indicatorTrendSeries(saved,day,rate){
 const valid=Array.isArray(saved)?saved.filter(v=>v&&typeof v.day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v.day)&&v.day<day&&Number.isInteger(v.rate)&&v.rate>=0&&v.rate<=100):[];
 const byDay=new Map(valid.map(v=>[v.day,v.rate]));if(Number.isInteger(rate)&&rate>=0&&rate<=100)byDay.set(day,rate);
 return [...byDay].sort(([a],[b])=>a.localeCompare(b)).slice(-7).map(([day,rate])=>({day,rate}));
}
// Preserve verified historical revisions, but never display a stale team
// observation as today's device value. Mark a different population explicitly.
function indicatorCurrentSeries(days,scope,day,stats){
 const historical=(Array.isArray(days)?days:[]).filter(d=>d&&/^\d{4}-\d{2}-\d{2}$/.test(d.day)&&d.day<day).map(d=>({day:d.day,rate:d.scopes?.find(s=>s.scope===scope)?.rate??null,missing:d.missing}));
 const cloudDay=(days||[]).find(d=>d?.day===day),cloud=cloudDay?.scopes?.find(s=>s.scope===scope);
 const confirmed=!!cloudDay&&!cloudDay.missing&&!!cloud&&cloud.total===stats.total&&cloud.done===stats.done&&cloud.rate===stats.rate;
 const current={day,rate:stats.rate,local:!confirmed,missing:0};
 return {source:[...historical,current].sort((a,b)=>a.day.localeCompare(b.day)).slice(-7),confirmed,cloud:cloudDay&&!cloudDay.missing&&Number.isInteger(cloud?.total)&&Number.isInteger(cloud?.done)?cloud:null};
}
function indicatorRecentRows(saved,area){
 return (saved||[]).filter(row=>row?.document?.records?.length&&(!area||vistoriaAreaKey(vistoriaReportArea(row.document))===area)).slice().sort((a,b)=>String(b.updated||'').localeCompare(String(a.updated||''))).slice(0,3);
}
let sharedTrend=null,trendNextAt=0,trendLoading=false,trendFailure='',trendSession=null,trendFailures=0;
function indicatorTrendRetryDelay(failures){return Math.min(120000,15000*2**Math.min(3,Math.max(0,failures-1)));}
function refreshSharedTrend(){
 const client=window.VistoriaGoogleDrive,session=client?.indicatorSession?.();
 if(trendSession!==session){sharedTrend=null;trendNextAt=0;trendFailure='';trendFailures=0;trendSession=session;}
 if(!client?.canReadIndicatorTrend?.()){sharedTrend=null;trendNextAt=0;return;}
 if(trendLoading||!navigator.onLine||document.visibilityState==='hidden'||home.hidden||Date.now()<trendNextAt)return;
 trendLoading=true;trendFailure='';
 let complete=false;
 client.teamIndicatorTrend().then(result=>{
  if(session!==client.indicatorSession())return;
  if(result?.scope==='active-team-reports'&&Array.isArray(result.days)){
   sharedTrend=result;complete=result.days.length>0&&result.days.every(d=>!d.missing);
   if(!complete)trendFailure='Histórico parcialmente disponível.';
  }else trendFailure='Histórico ainda não confirmado.';
 }).catch(e=>{if(session===client.indicatorSession())trendFailure=e?.message||'Falha na consulta histórica.';}).finally(()=>{
  trendLoading=false;
  if(session===client.indicatorSession()){
   trendFailures=complete?0:trendFailures+1;
   trendNextAt=Date.now()+(complete?60000:indicatorTrendRetryDelay(trendFailures));
  }
  updateTrend(rows());
 });
}
function appendTrendStatus(){
 if(trendLoading)trendBody.append(el('p','Consultando revisões da equipe…'));
 else if(trendFailure)trendBody.append(el('p',trendFailure+' Nova tentativa automática.'));
 else if(!navigator.onLine)trendBody.append(el('p','Histórico atualizado automaticamente ao reconectar.'));
 else if(!window.VistoriaGoogleDrive?.canReadIndicatorTrend?.())trendBody.append(el('p','Aguardando conexão com o Google.'));
}
function updateTrend(data){
 const stats=homeIndicatorStats(data),rate=stats.rate;let saved={};const key='vistoria-indicator-trend-v1';
 try{const raw=JSON.parse(localStorage.getItem(key)||'{}');if(raw&&typeof raw==='object'&&!Array.isArray(raw))saved=raw;}catch{}
 const scope='area:'+filter.value,localSeries=indicatorTrendSeries(saved[scope],today(),rate);
 try{saved[scope]=localSeries;const keys=Object.keys(saved);for(const k of keys.slice(0,Math.max(0,keys.length-80)))delete saved[k];localStorage.setItem(key,JSON.stringify(saved));}catch{}
 refreshSharedTrend();
 const shared=!!sharedTrend&&window.VistoriaGoogleDrive?.canReadIndicatorTrend?.();
 const scopeKey=filter.value?'area:'+filter.value:'all';
 const comparison=shared?indicatorCurrentSeries(sharedTrend.days,scopeKey,today(),stats):null;
 const source=shared?comparison.source:localSeries;
 const series=source.filter(v=>Number.isInteger(v.rate)&&v.rate>=0&&v.rate<=100);
 trendBody.replaceChildren();
 if(!series.length){trendBody.append(el('p',shared?'Sem medições completas nesta área no período.':'Sem pontos registrados nesta área.'));appendTrendStatus();return;}
 const label=el('strong',rate===null?'—':rate+'%');label.className='indicator-trend-current';trendBody.append(label);
 const ns='http://www.w3.org/2000/svg';const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 320 115');svg.setAttribute('role','img');svg.setAttribute('aria-label','Evolução da conclusão: '+series.map(v=>v.day+' '+v.rate+'%').join(', '));
 const add=(tag,attrs,label)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(label)n.textContent=label;svg.append(n);return n;};
 const dayNum=d=>Date.parse(d+'T12:00:00Z');const first=dayNum(source[0].day),last=dayNum(source[source.length-1].day);const x=i=>last>first?30+282*(dayNum(series[i].day)-first)/(last-first):171,y=v=>94-v*.8;
 for(const value of [0,50,100]){add('line',{x1:30,x2:312,y1:y(value),y2:y(value),stroke:'#e3e1e9'});add('text',{x:0,y:y(value)+3,fill:'#746c80','font-size':9},value+'%');}
 const pts=series.map((v,i)=>x(i)+','+y(v.rate));let segment=[];
 const drawSegment=()=>{if(segment.length>1){const points=segment.map(i=>pts[i]);add('polygon',{points:x(segment[0])+',94 '+points.join(' ')+' '+x(segment[segment.length-1])+',94',fill:'#dff2e5'});add('polyline',{points:points.join(' '),fill:'none',stroke:'#168548','stroke-width':2.5,'stroke-linejoin':'round'});}segment=[];};
 for(const v of source){if(v.rate===null||v.local){drawSegment();continue;}const i=series.indexOf(v);if(i>=0)segment.push(i);else drawSegment();}drawSegment();
 series.forEach((v,i)=>{add('circle',{cx:x(i),cy:y(v.rate),r:3,fill:'#fff',stroke:v.local?'#946200':'#168548','stroke-width':2});add('text',{x:x(i),y:109,'text-anchor':i===0?'start':i===series.length-1?'end':'middle',fill:'#62596e','font-size':9},v.day.slice(8,10)+'/'+v.day.slice(5,7));});
 trendBody.append(svg,el('p',shared?'Histórico das vistorias atualmente ativas da equipe · revisões reais dos dias anteriores.':'Medições deste aparelho · histórico da equipe ainda não confirmado.'));
 if(shared&&comparison&&!comparison.confirmed){
  const cloud=comparison.cloud;
  trendBody.append(el('p','Hoje: '+stats.done+'/'+stats.total+' pontos finalizados neste aparelho'+(cloud?' · nuvem: '+cloud.done+'/'+cloud.total+' ('+(cloud.rate??'—')+'%)':' · medição da nuvem ainda não confirmada')+'. O ponto de hoje fica separado até a conferência da sincronização.'));
 }

 if(shared&&source.some(v=>v.missing))trendBody.append(el('p','Dias com revisões indisponíveis não têm percentual calculado.'));
 appendTrendStatus();
}
function updateRecent(){
 recentBody.replaceChildren();
 for(const row of indicatorRecentRows(historyItems,filter.value)){
  const doc=row.document,points=doc.records,stat=vistoriaReportStatus(doc);const item=el('button');item.type='button';item.className='indicator-recent-row';item.dataset.reportId=row.id;item.setAttribute('aria-label','Abrir vistoria '+(points[0]?.tag||doc.meta?.number||doc.meta?.title||row.id));item.onclick=()=>void openSavedReportReview(row.id);
  const main=el('div');main.className='indicator-recent-meta';main.append(el('strong',points[0]?.tag||doc.meta?.number||doc.meta?.title||'Vistoria'),el('small',[vistoriaReportArea(doc)||'Área não informada',doc.meta?.date||''].filter(Boolean).join(' · ')));
  const badge=el('span',stat.label);badge.className='indicator-recent-status';badge.dataset.kind=stat.kind;const arrow=el('span','›');arrow.className='indicator-recent-arrow';arrow.setAttribute('aria-hidden','true');item.append(indicatorIcon('total'),main,badge,arrow);recentBody.append(item);
 }
 if(!recentBody.childElementCount)recentBody.append(el('p','Nenhuma vistoria registrada nesta área.'));
}
function update(){
 const old=filter.value;
 const catalog=[...vistoriaAreaCatalog(),...indicatorRows().map(row=>row.area)];
 const unique=new Map(catalog.map(name=>[vistoriaAreaKey(name),vistoriaAreaName(name)]).filter(([key])=>key));
 const choices=[['','Todas as áreas'],...unique];
 if(filter.options.length!==choices.length||choices.some(([value,label],i)=>filter.options[i]?.value!==value||filter.options[i]?.text!==label)){
  filter.replaceChildren(...choices.map(([value,label])=>new Option(label,value)));
  filter.value=unique.has(old)?old:'';
 }
 const data=rows();summary.replaceChildren();csv.disabled=!data.length;
 const {total,done,rate}=homeIndicatorStats(data);
 const ring=el('div');ring.className='home-conclusion-ring';ring.style.setProperty('--completion',(rate??0)+'%');ring.setAttribute('role','img');ring.setAttribute('aria-label',rate===null?'Sem pontos registrados':'Conclusão: '+rate+'%');const inner=el('div');inner.append(indicatorIcon('done'),el('strong',rate===null?'—':rate+'%'),el('small','Conclusão'));ring.append(inner);summary.append(ring);
 for(const [label,count,tone] of [['Total de pontos',data.length,'total'],['Pendentes',data.filter(x=>x.p.status==='Pendente').length,'pending'],['Em acompanhamento',data.filter(x=>x.p.status==='Em acompanhamento').length,'progress'],['Finalizados',done,'done'],['Alta ou crítica em aberto',data.filter(x=>!['Corrigido','Sem pendência'].includes(x.p.status)&&/alta|crítica/i.test(x.p.priority)).length,'critical']]){
  const card=el('div');card.className='indicator-stat';card.dataset.tone=tone;const caption=el('span',label);caption.className='indicator-caption';card.append(indicatorIcon(tone),caption,el('strong',String(count)));summary.append(card);
 }
 const completion=el('div');completion.className='indicator-completion';completion.append(el('span','Índice de conclusão'),el('strong',data.length?(100*done/data.length).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%':'—'));
 const meter=el('progress');meter.max=Math.max(1,data.length);meter.value=done;meter.setAttribute('aria-label','Índice de conclusão');completion.append(meter);completion.classList.add('home-sr-only');summary.append(completion);
 updateTrend(data);updateRecent();
}
document.addEventListener('vistoria-google-status',()=>{if(!home.hidden)updateTrend(rows());});
setInterval(()=>{if(document.visibilityState==='visible'&&!home.hidden)updateTrend(rows());},15000);
window.addEventListener('online',()=>{trendNextAt=0;if(!home.hidden)updateTrend(rows());});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&!home.hidden)updateTrend(rows());});
filter.onchange=update;for(const event of ['vistoria-saved','vistoria-history-refreshed','vistoria-dirty'])document.addEventListener(event,update);new MutationObserver(update).observe(document.getElementById('historyList'),{childList:true});new MutationObserver(update).observe(document.getElementById('entries'),{childList:true});update();
const cell=v=>{let s=String(v??'');if(/^[\s]*[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
csv.onclick=()=>{const table=[['OS / referência','Data','TAG','Área da vistoria','Localização do ponto','Equipamento','Prioridade','Situação','Responsável','Prazo','Condição','Ação'],...rows().map(({p,m,area})=>[p.pointWorkOrder||m.workOrder||m.number,m.date,p.tag,area,p.area,p.equipment,p.priority,p.status,p.owner,p.deadline,p.problem,p.action])];download(new Blob(['\ufeff'+table.map(row=>row.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),'Indicadores-'+(filter.selectedOptions[0]?.textContent||'Todas as áreas').replace(/[^\p{L}\p{N}_-]+/gu,'-')+'-'+today()+'.csv')};
// O ditado é controlado por voice-dictation.js para evitar botões e captações duplicados.
const tag=document.getElementById('tag');
if(tag&&'BarcodeDetector' in window&&navigator.mediaDevices?.getUserMedia){
 const scan=el('button','Ler QR Code da TAG');scan.type='button';scan.className='secondary';tag.closest('label').after(scan);
 scan.onclick=async()=>{let stream,closed=false;const dialog=el('dialog');const video=el('video');video.autoplay=true;video.playsInline=true;video.style.width='100%';const stop=el('button','Cancelar leitura');stop.type='button';dialog.append(video,stop);document.body.append(dialog);const report=activeReportId,point=editing,original=tag.value;
 const close=()=>{closed=true;stream?.getTracks().forEach(t=>t.stop());dialog.remove()};stop.onclick=close;dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
 try{dialog.showModal();stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});if(closed){stream.getTracks().forEach(t=>t.stop());return}video.srcObject=stream;await video.play();const detector=new BarcodeDetector({formats:['qr_code']});const tick=async()=>{if(closed)return;try{const codes=await detector.detect(video);if(closed)return;const value=codes[0]?.rawValue;if(value){close();if(activeReportId!==report||editing!==point||tag.value!==original)return notify('O ponto mudou. Leitura descartada.');if(value.length>120||/[\r\n]/.test(value)||/^https?:/i.test(value))return notify('QR Code não contém uma TAG simples.');tag.value=value.trim();tag.dispatchEvent(new Event('input',{bubbles:true}));tag.dispatchEvent(new Event('change',{bubbles:true}));save();return}setTimeout(tick,300)}catch{close();notify('Não foi possível ler o QR Code.')}};tick()}catch{close();notify('Câmera ou leitura QR indisponível.')}};
}
})();