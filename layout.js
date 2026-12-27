(()=>{
 const icons={home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',edit:'<path d="M12 20H4V4h10M16 3l5 5-9 9-5 1 1-5z"/>',report:'<path d="M14 2H5v20h14V7zM14 2v6h5M8 12h8M8 16h8"/>',cloud:'<path d="M6 18a5 5 0 0 1-1-10 7 7 0 0 1 13-1 5.5 5.5 0 0 1 0 11M12 10v11m-4-4 4 4 4-4"/>',plus:'<path d="M12 5v14M5 12h14"/>',arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',check:'<path d="m5 12 4 4 10-10"/>'};
 const icon=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[k]+'</svg>';
 const main=document.querySelector('main'),header=document.querySelector('header'),oldLayout=document.querySelector('.layout'),meta=$('meta').closest('.card'),review=$('entries').closest('.card'),backup=$('backup').closest('.card'),cloud=document.createElement('div'),history=$('historyPanel'),install=$('installPanel');
 document.querySelector('.intro').remove();
 // Keyboard users can bypass the repeated header and navigation on every screen.
 main.id='main-content';main.setAttribute('tabindex','-1');
 const skip=document.createElement('a');skip.className='skip-to-content';skip.href='#main-content';skip.textContent='Pular para o conteúdo principal';
 header.before(skip);
 header.innerHTML='<div class="brand">'+header.querySelector('img').outerHTML+'<div><span class="brand-divider"></span><small>MANUTENÇÃO ELÉTRICA E INSTRUMENTAÇÃO</small><h1>Vistoria Técnica</h1></div></div><span id="connectionBadge" class="connection"></span>';
 // Show only the confirmed active server; never infer availability from the URL.
 const serverBadge=document.createElement('span');
 serverBadge.id='serverStatusBadge';serverBadge.setAttribute('role','status');serverBadge.setAttribute('aria-live','polite');
 serverBadge.style.cssText='display:inline-flex;align-items:center;gap:5px;margin-top:3px;font-size:11px;font-weight:600;line-height:1.2;color:inherit;white-space:nowrap;border:0;padding:0';
 const names={vercel:'Vercel',render:'Render',railway:'Railway'};
 const native={'vistoria-instrumentacao.vercel.app':'vercel','vistoria-tecnica-contingencia.onrender.com':'render','vistoria-tecnica-production.up.railway.app':'railway'}[location.hostname];
 const officialUrl='https://vistoria-instrumentacao.douglasgarciaa25.workers.dev/';
 const legacyNotice=document.createElement('div');legacyNotice.hidden=true;legacyNotice.className='card';legacyNotice.style.cssText='margin:8px;padding:10px;border:1px solid #e0b658';
 legacyNotice.append(document.createTextNode('Esta instalação usa um endereço direto do servidor. Não apague os dados deste aplicativo. Se houver registros locais pendentes, mantenha-os neste aparelho até confirmar a sincronização. '));
 const officialLink=document.createElement('a');officialLink.href=officialUrl;officialLink.target='_blank';officialLink.rel='noopener noreferrer';officialLink.textContent='Abrir endereço oficial';legacyNotice.append(officialLink);header.after(legacyNotice);
 const dot=document.createElement('i'),label=document.createElement('b');
 dot.setAttribute('aria-hidden','true');dot.style.cssText='display:block;width:7px;height:7px;border-radius:50%;flex:none';label.style.cssText='display:inline;font:inherit;color:inherit';
 serverBadge.append(dot,label);
 header.querySelector('.brand h1').after(serverBadge);
 let checkingServer=false,serverCheckGeneration=0,statuses={},activeServer=null,serverChecked=false;
 let serverCloudOverview=null,serverLastCheck=null,lastServerCheckAttempt=0;
 function paintServers(){
  const online=navigator.onLine!==false,confirmed=online&&Object.hasOwn(names,activeServer)&&statuses[activeServer]===true;
  const unavailable=online&&!confirmed&&(native?statuses[native]===false:Object.keys(names).every(k=>statuses[k]===false));
  const pending=online&&!confirmed&&!unavailable;
  label.textContent=confirmed?names[activeServer]:pending?(checkingServer||!serverChecked?'Verificando':'Não confirmado'):online?'Indisponível':'Sem internet';
  dot.style.background=confirmed?'#4ade80':pending?'#b9bac5':'#f87171';
  serverBadge.title=confirmed?names[activeServer]+' — servidor ativo':pending?'Disponibilidade ainda não confirmada — nova consulta automática':online?'Servidor indisponível na última consulta':'Sem conexão com a internet';
  serverBadge.setAttribute('aria-label',serverBadge.title);
  if(typeof legacyNotice!=='undefined')legacyNotice.hidden=!native||!unavailable;
  if(serverCloudOverview){
   for(const key of Object.keys(names)){
    const node=serverCloudOverview.querySelector('[data-server="'+key+'"]'),state=statuses[key],active=confirmed&&activeServer===key;
    node.querySelector('.server-state').textContent=active?'● Em uso':state===true?'● Disponível':state===false?'● Indisponível':'● Não confirmado';
    node.querySelector('.server-state').style.color=state===true?'#187448':state===false?'#a33143':'#69707d';
   }
   const total=Object.keys(names).length,available=Object.keys(names).filter(k=>statuses[k]===true).length;
   const both=available===total;
   serverCloudOverview.querySelector('.server-summary').textContent=!online?'Sem internet no aparelho':available?available+' de '+total+' servidores disponíveis':'Disponibilidade ainda não confirmada';
   const compact=serverCloudOverview.parentElement?.querySelector('.server-compact-state');
   if(compact){compact.textContent=!online?'Sem internet':available?available+' de '+total+' online':'Não confirmado';compact.dataset.state=both?'ready':available?'limited':'unknown';}
   serverCloudOverview.querySelector('.server-checked').textContent=serverLastCheck?'Última consulta: '+serverLastCheck.toLocaleTimeString('pt-BR'):'Aguardando consulta de disponibilidade';
  }
 }
 paintServers();
 async function checkServer(retry=false){
  if(checkingServer||navigator.onLine===false||document.visibilityState==='hidden')return;
  checkingServer=true;lastServerCheckAttempt=Date.now();const generation=++serverCheckGeneration,controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),native?15000:65000);
  try{
   const response=await fetch('/healthz',{cache:'no-store',credentials:'same-origin',signal:controller.signal});const data=await response.json().catch(()=>null);
   if(generation!==serverCheckGeneration||navigator.onLine===false)return;
   statuses={};activeServer=null;
   if(data?.mode==='gateway'&&data.origins){
    for(const key of Object.keys(names))statuses[key]=data.origins[key]===true?true:typeof data.probeStatus?.[key]==='number'?false:undefined;
    if(data.enabled===true&&statuses[data.active]===true)activeServer=data.active;
   }else if(native){
    statuses[native]=data&&response.ok?data.ok===true&&data.cloud===true&&(native==='vercel'?data.mode==='production':data.mode==='standby-operational')?true:data.ok===false||data.cloud===false?false:undefined:response.status===402||response.status===503?false:undefined;
    if(statuses[native]===true)activeServer=native;
   }
   serverLastCheck=new Date();serverChecked=true;paintServers();
  }catch{if(generation===serverCheckGeneration){statuses={};activeServer=null;serverChecked=true;}}finally{clearTimeout(timeout);checkingServer=false;paintServers();if(generation!==serverCheckGeneration&&navigator.onLine!==false)void checkServer();else if(!retry&&!activeServer&&navigator.onLine!==false)setTimeout(()=>{if(generation===serverCheckGeneration&&!activeServer)void checkServer(true);},30000);}
 }
 window.addEventListener('offline',()=>{serverCheckGeneration++;statuses={};activeServer=null;paintServers();});window.addEventListener('online',()=>void checkServer());document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&Date.now()-lastServerCheckAttempt>=30000)void checkServer();});setInterval(()=>void checkServer(),300000);void checkServer();
 const nav=document.createElement('nav');nav.className='app-nav';nav.setAttribute('aria-label','Navegação principal');nav.innerHTML=[['home','Início','home'],['editor','Vistoria','edit'],['review','Relatório','report'],['cloud','Nuvem','cloud']].map(([v,t,i])=>'<button type="button" data-view="'+v+'">'+icon(i)+'<span>'+t+'</span></button>').join('');header.after(nav);
 const weeklyLink=document.createElement('button');weeklyLink.type='button';weeklyLink.innerHTML=icon('report')+'<span>Apont.</span>';weeklyLink.setAttribute('aria-label','Abrir apontamento semanal');weeklyLink.dataset.view='weekly';nav.append(weeklyLink);
 const libraryLink=document.createElement('button');libraryLink.type='button';libraryLink.dataset.view='library';libraryLink.setAttribute('aria-label','Abrir biblioteca técnica');libraryLink.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h4v16H4zM10 4h4v16h-4zM16 5l3-1 5 15-4 1z"/></svg><span>Biblioteca</span>';nav.insertBefore(libraryLink,weeklyLink);
 // Measure actual chrome instead of assuming a fixed navigation height.
 function measureAppNavigation(){
  const height=Math.ceil(nav.getBoundingClientRect().height);
  if(height>0)document.documentElement.style.setProperty('--report-nav-height',height+'px');
 }
 measureAppNavigation();
 if(typeof ResizeObserver==='function')new ResizeObserver(measureAppNavigation).observe(nav);
 window.addEventListener('resize',measureAppNavigation,{passive:true});
 const weekly=document.createElement('div');weekly.id='view-weekly';weekly.className='app-view';weekly.hidden=true;weekly.innerHTML='<div class="view-heading"><h2>Apontamento semanal</h2></div>';
 const home=document.createElement('div');home.id='view-home';home.className='app-view';home.innerHTML='<section class="home-field-actions" aria-labelledby="homeFieldTitle"><h2 id="homeFieldTitle" class="home-sr-only">Central de manutenção</h2><div class="home-primary-actions"><button type="button" id="quickNew">'+icon('plus')+'<span>Nova vistoria</span></button><button type="button" id="quickHours">'+icon('report')+'<span>Apontar horas</span></button></div><button type="button" id="continueReport" class="home-continue" hidden>'+icon('edit')+'<span><strong>Continuar última vistoria</strong><small id="homeDraftLabel"></small></span>'+icon('arrow')+'</button></section><div class="metrics"><div><span class="metric-label">Vistorias salvas</span><strong id="metricReports">0</strong><small>Neste aparelho</small></div><div><span class="metric-label">Pontos registrados</span><strong id="metricPoints">0</strong><small>Nas vistorias salvas</small></div><div><span class="metric-label">Acompanhar</span><strong id="metricPending">0</strong><small>Pendentes ou em acompanhamento</small></div></div>';
  // Keep field-mode home uncluttered without hiding any saved-report indicators.
 const homeMetrics=home.querySelector('.metrics');
 const metricsDisclosure=document.createElement('details');metricsDisclosure.className='home-metrics-disclosure';
 const metricsSummary=document.createElement('summary');metricsSummary.textContent='Indicadores deste aparelho';
 metricsDisclosure.append(metricsSummary);homeMetrics.replaceWith(metricsDisclosure);metricsDisclosure.append(homeMetrics);
 metricsDisclosure.open=!window.matchMedia('(max-width:750px)').matches;
 const editor=document.createElement('div');editor.id='view-editor';editor.className='app-view';editor.innerHTML='<div class="view-heading"><div><p class="eyebrow">LEVANTAMENTO EM CAMPO</p><h2>Minha vistoria</h2><p>Identifique o relatório e adicione os pontos inspecionados.</p></div><button type="button" class="secondary" data-go="review">Revisar relatório '+icon('arrow')+'</button></div><div class="editor-steps"><a href="#identification">1. Identificação</a><a href="#form">2. Pontos e fotos</a><button type="button" data-go="review">3. Revisão</button></div>';
 const report=document.createElement('div');report.id='view-review';report.className='app-view';report.innerHTML='<div class="view-heading"><div><h2>Relatório técnico</h2></div><button type="button" class="secondary" data-go="editor">'+icon('plus')+'Adicionar ponto</button></div><div class="report-strip"><span id="currentReference">Vistoria em edição</span><strong><span id="count">0</span> pontos nesta vistoria</strong></div>';
 for(const host of [editor,report]){const back=document.createElement('button');back.type='button';back.dataset.weeklyVistoriaReturn='1';back.className='secondary';back.hidden=true;back.textContent='Salvar vistoria e voltar ao apontamento';back.style.cssText='width:100%;margin:12px 0;min-height:48px';back.onclick=()=>void saveAndReturnWeeklyVistoria();const cancel=document.createElement('button');cancel.type='button';cancel.dataset.weeklyVistoriaReturn='1';cancel.className='secondary';cancel.hidden=true;cancel.textContent='Cancelar e voltar ao apontamento';cancel.style.cssText='width:100%;margin:0 0 12px;min-height:48px';cancel.onclick=()=>void cancelAndReturnWeeklyVistoria();host.append(back,cancel);}
 const reportSummary=document.createElement('section');reportSummary.className='card report-management-summary';reportSummary.setAttribute('aria-labelledby','reportManagementTitle');
 reportSummary.innerHTML='<h3 id="reportManagementTitle">Acompanhamento de todos os pontos</h3><div class="report-management-grid"><div><small>Total de pontos</small><strong id="reportTotal">0</strong></div><div data-kind="done"><small>Finalizados</small><strong id="reportDone">0</strong></div><div data-kind="progress"><small>Em acompanhamento</small><strong id="reportProgress">0</strong></div><div data-kind="pending"><small>Pendentes</small><strong id="reportPending">0</strong></div></div><label for="reportCompletion">Índice de conclusão <strong id="reportCompletionText">—</strong></label><progress id="reportCompletion" max="100" value="0"></progress><p class="muted" id="reportOtherStatus" hidden></p><p class="muted" id="reportManagementHint">Consolidado de todos os pontos das vistorias salvas neste aparelho, inclusive finalizadas e não selecionadas para PDF. Dados de outros dispositivos entram após sincronizar.</p>';
 const general=document.createElement('details');general.className='report-general-disclosure';general.innerHTML='<summary>Indicadores gerais <span id="reportCompactStats"></span></summary>';general.append(reportSummary);report.append(general);
 // Indicadores gerais, uma entrada por vistoria salva; o editor prevalece no relatório aberto.
 // Não altera dados e independe da seleção do PDF ou dos filtros de visualização.
 function reportPointsAcrossSavedReports(savedReports,currentReportId,currentPoints){
  const points=[];let currentSeen=false;
  for(const row of savedReports||[]){
   if(row?.id===currentReportId){
    points.push(...(currentPoints||[]));currentSeen=true;
   }else if(Array.isArray(row?.document?.records))points.push(...row.document.records);
  }
  if(!currentSeen&&Array.isArray(currentPoints)&&currentPoints.length)points.push(...currentPoints);
  return points;
 }
 function reportManagementStats(points){
  const total=points.length,done=points.filter(r=>['Corrigido','Sem pendência'].includes(r.status)).length,progress=points.filter(r=>r.status==='Em acompanhamento').length,pending=points.filter(r=>r.status==='Pendente').length;
  return {total,done,progress,pending,other:total-done-progress-pending,rate:total?Math.round(done/total*1000)/10:null};
 }
 function updateReportSummary(){
  const stats=reportManagementStats(reportPointsAcrossSavedReports(historyItems,activeReportId,records));
  for(const [id,key] of [['reportTotal','total'],['reportDone','done'],['reportProgress','progress'],['reportPending','pending']])$(id).textContent=stats[key];
  $('reportCompletion').value=stats.rate??0;
  $('reportCompactStats').textContent=stats.total?stats.done+'/'+stats.total+' finalizados · '+(stats.rate??0).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%':'Sem pontos';
  $('reportCompletionText').textContent=stats.rate===null?'Sem pontos':stats.rate.toLocaleString('pt-BR',{maximumFractionDigits:1})+'%';
  $('reportOtherStatus').hidden=!stats.other;
  $('reportOtherStatus').textContent=stats.other?stats.other+' ponto(s) com situação não classificada.':'';
 }
 const storage=document.createElement('div');storage.id='view-cloud';storage.className='app-view';storage.innerHTML='<div class="view-heading"><div><p class="eyebrow">GOOGLE DRIVE</p><h2>Nuvem</h2></div></div>';
 cloud.id='googleCloudHost';
 meta.id='identification';home.append(history);editor.append(meta,$('form'));report.append(review);const extras=document.createElement('details');extras.className='card cloud-extras';const extrasTitle=document.createElement('summary');extrasTitle.textContent='Backup';extras.append(extrasTitle,backup);serverCloudOverview=document.createElement('section');serverCloudOverview.className='card';serverCloudOverview.id='serverCloudOverview';
 serverCloudOverview.innerHTML='<h3 style="margin:0 0 6px">Servidores e franquia gratuita</h3><p class="server-summary" style="font-weight:600;margin:6px 0"></p><p class="server-checked muted" style="font-size:12px;margin:6px 0 12px"></p><div style="display:grid;gap:10px"><div data-server="vercel" style="border:1px solid #ddd9e5;border-radius:12px;padding:12px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>Vercel · Principal</strong><strong class="server-state"></strong></div><p style="margin:8px 0 4px">Franquia Hobby: uso não confirmado</p><small>4 horas de CPU ativa e 1 milhão de invocações incluídas, entre outros limites.</small><p style="margin:8px 0 0"><a href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer">Consultar utilização oficial (%)</a></p></div><div data-server="render" style="border:1px solid #ddd9e5;border-radius:12px;padding:12px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>Render · Contingência</strong><strong class="server-state"></strong></div><p style="margin:8px 0 4px">Franquia Free: uso não confirmado</p><small>750 horas de instância por mês, compartilhadas no workspace; há também limites de tráfego e compilação.</small><p style="margin:8px 0 0"><a href="https://dashboard.render.com/" target="_blank" rel="noopener noreferrer">Consultar utilização oficial (%)</a></p></div><div data-server="railway" style="border:1px solid #ddd9e5;border-radius:12px;padding:12px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>Railway · Terceira contingência</strong><strong class="server-state"></strong></div><p style="margin:8px 0 4px">Consumo: uso não confirmado</p><p style="margin:8px 0 0"><a href="https://railway.com/" target="_blank" rel="noopener noreferrer">Consultar utilização oficial</a></p></div></div><p class="muted" style="font-size:12px;margin:12px 0 0">A disponibilidade é consultada pelo mesmo diagnóstico do cabeçalho. Ela não confirma a igualdade de todos os registros; acompanhe a sincronização na nuvem abaixo. Percentuais só podem ser exibidos com dados oficiais da franquia.</p>';
 // Use only recent, explicitly recorded official dashboard readings.
 function hostingQuotaState(record,now){
  if(!record||!Number.isFinite(record.used)||record.used<0||!Number.isFinite(record.limit)||record.limit<=0||!Number.isFinite(record.at)||record.at>now||now-record.at>=86400000||!Number.isFinite(record.periodEnd)||record.periodEnd<=now)return {percent:null,label:record?'Leitura vencida ou inválida; atualizar':'Não informado',color:'#69707d'};
  const percent=record.used/record.limit*100;
  if(!Number.isFinite(percent))return {percent:null,label:'Leitura inválida; atualizar',color:'#69707d'};
  return {percent,label:percent>=95?'Risco crítico de bloqueio':percent>=85?'Economia intensiva':percent>=70?'Atenção preventiva':'Normal',color:percent>=95?'#a33143':percent>=70?'#9a6500':'#187448'};
 }
 // Never infer official quota from availability or per-service telemetry.
 const quotaAlert=document.createElement('p');quotaAlert.className='muted';quotaAlert.setAttribute('role','status');quotaAlert.hidden=true;
 const quotaPeaks=new Map();
 const quotaKey='vistoriaHostingQuotaV1',quotaMetrics={vercel:[['cpu','CPU ativa (h)',4],['invocations','Invocações',1000000],['transfer','Transferência rápida (GB)',100],['origin','Fast Origin Transfer (GB)',10]],render:[['hours','Horas de instância',750],['bandwidth','Tráfego de saída (GB)',null]]};
 let quotaRecords={};try{quotaRecords=JSON.parse(localStorage.getItem(quotaKey)||'{}')||{}}catch{}
 for(const [provider,metrics] of Object.entries(quotaMetrics)){
  const panel=serverCloudOverview.querySelector('[data-server="'+provider+'"]'),intro=panel.querySelector('p'),form=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('div');
  summary.textContent='Informar consumo manualmente';form.append(summary,list);
  const paintQuota=()=>{
   let peak=null,stale=false;
   for(const [key,name,limit] of metrics){
    const row=list.querySelector('[data-metric="'+key+'"]'),record=quotaRecords[provider+':'+key];
    const {percent,label,color}=hostingQuotaState(record,Date.now());
    const state=row.querySelector('output'),bar=row.querySelector('progress');
    state.textContent=percent===null?label:percent.toLocaleString('pt-BR',{maximumFractionDigits:1})+'% · '+label;
    state.style.color=color;
    bar.hidden=percent===null;bar.value=percent===null?0:Math.min(100,percent);bar.style.accentColor=state.style.color;
    if(percent!==null)peak=peak===null?percent:Math.max(peak,percent);else stale=true;
   }
   intro.textContent=peak===null?'Franquia: sem leitura válida':('Maior consumo informado: '+peak.toLocaleString('pt-BR',{maximumFractionDigits:1})+'%'+(stale?' · leitura parcial':'')+' (manual)');
   quotaPeaks.set(provider,peak);
   const warnings=[...quotaPeaks.entries()].filter(([,value])=>value!==null&&value>=70).map(([name,value])=>(name==='vercel'?'Vercel':'Render')+': '+(value>=95?'risco crítico (≥95%)':value>=85?'economia intensiva (≥85%)':'atenção (≥70%)'));
   const warning=warnings.length?'Franquia informada manualmente — '+warnings.join(' · '):'';
   if(quotaAlert.textContent!==warning)quotaAlert.textContent=warning;
   quotaAlert.hidden=!warning;
  };
  for(const [key,name,limit] of metrics){
   const row=document.createElement('div');row.dataset.metric=key;row.style.cssText='margin:10px 0;padding:8px 0;border-top:1px solid #ddd9e5;display:grid;gap:6px';
   const title=document.createElement('strong');title.textContent=name;
   const used=document.createElement('input');used.type='number';used.min='0';used.step='any';used.placeholder='Consumo oficial';used.setAttribute('aria-label',name+' consumo oficial');
   const max=document.createElement('input');max.type='number';max.min='0.000001';max.step='any';max.placeholder='Limite oficial';max.setAttribute('aria-label',name+' limite oficial');if(limit!==null)max.value=String(limit);
   const end=document.createElement('input');end.type='date';end.setAttribute('aria-label','Fim do período informado no painel oficial');
   const endLabel=document.createElement('label');endLabel.textContent='Fim do período oficial';endLabel.append(end);
   const save=document.createElement('button');save.type='button';save.className='secondary';save.textContent='Salvar leitura';
   const result=document.createElement('output');result.setAttribute('aria-live','polite');
   const bar=document.createElement('progress');bar.max=100;bar.style.cssText='width:100%;height:10px';bar.setAttribute('aria-label',name+' porcentagem consumida');
   const old=quotaRecords[provider+':'+key];if(old){used.value=String(old.used);max.value=String(old.limit);if(Number.isFinite(old.periodEnd)){const d=new Date(old.periodEnd-1);end.value=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}}
   save.onclick=()=>{const u=Number(used.value),m=Number(max.value),expiry=Date.parse(end.value+'T00:00:00')+86400000;if(!used.value||!max.value||!end.value||!Number.isFinite(u)||u<0||!Number.isFinite(m)||m<=0||!Number.isFinite(expiry)||expiry<=Date.now()){result.textContent='Preencha consumo, limite positivo e fim do período válido.';return;}quotaRecords[provider+':'+key]={used:u,limit:m,at:Date.now(),periodEnd:expiry};try{localStorage.setItem(quotaKey,JSON.stringify(quotaRecords));}catch{result.textContent='Não foi possível persistir neste aparelho.';return;}paintQuota();};
   row.append(title,used,max,endLabel,save,result,bar);list.append(row);
  }
  const note=document.createElement('small');note.textContent='Leitura manual, salva neste aparelho e válida por até 24 horas; não altera a conta de hospedagem. Confira o período e o limite exibidos no painel oficial.';form.append(note);panel.append(form);paintQuota();
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')paintQuota();});setInterval(()=>{if(document.visibilityState==='visible')paintQuota();},60000);
 }
 const serverDisclosure=document.createElement('details');serverDisclosure.className='card cloud-server-disclosure';serverDisclosure.id='cloudServerDisclosure';
 const serverDisclosureSummary=document.createElement('summary');serverDisclosureSummary.innerHTML='<span>Servidores<small>Diagnóstico automático e consumo</small></span><span class="server-compact-state" aria-live="polite">Verificando…</span>';
 serverCloudOverview.classList.remove('card');serverDisclosureSummary.append(quotaAlert);serverDisclosure.append(serverDisclosureSummary,serverCloudOverview);
 storage.append(cloud,extras,install);storage.append(serverDisclosure);paintServers();oldLayout.remove();main.prepend(home,editor,report,storage);
 // Secondary report settings are kept accessible without crowding the first step.
 const settings=document.createElement('details');settings.className='advanced';settings.innerHTML='<summary>Revisão, aprovações e marca d’água <span>Opcional</span></summary><div class="fields"></div>';
 for(const id of ['revision','watermark','approver','approvalDate','homologator','homologDate','revisionNote'])settings.lastElementChild.append($(id).closest('label'));meta.append(settings);
 const filterGroup=$('filterArea').closest('.fields'),filters=document.createElement('details');filters.className='advanced filters';filters.innerHTML='<summary>Filtros avançados · área e prioridade</summary>';filterGroup.before(filters);filters.append(filterGroup);filters.open=false;filters.id='historyFilters';$('filterStatus').closest('label').hidden=true;
 history.querySelector('.step').textContent='HISTÓRICO';history.querySelector('h2').textContent='Áreas de manutenção';history.querySelector('p.muted').textContent='Abra uma área para consultar suas vistorias.';history.classList.add('history-field-compact');
 const searchLabel=$('historySearch').closest('label');searchLabel.firstChild.textContent='Buscar área, TAG, OS ou descrição';$('historySearch').placeholder='Buscar vistorias…';
 const quickFilters=document.createElement('div');quickFilters.className='home-situation-picker';
 const situationLabel=document.createElement('label');situationLabel.htmlFor='homeSituation';situationLabel.textContent='Situação';
 const situation=document.createElement('select');situation.id='homeSituation';situation.dataset.vistoriaSituation='1';
 for(const [label,value] of [['Todas','__all'],['Pendentes','Pendente'],['Em acompanhamento','Em acompanhamento'],['Finalizadas','__finalized'],['Não finalizadas','']]){
  const option=document.createElement('option');option.value=value;option.textContent=label;situation.append(option);
 }
 // Keep any legacy advanced-only status representable without silently changing the filter.
 for(const value of ['Corrigido','Sem pendência']){const option=document.createElement('option');option.value=value;option.textContent=value;situation.append(option);}
 quickFilters.append(situationLabel,situation);
 situation.addEventListener('change',()=>{vistoriaSetSituation(situation.value,situation);paintHomeFilters();});
 situation.addEventListener('vistoria-situation-refresh',paintHomeFilters);
 const areaControls=document.createElement('div');areaControls.className='home-area-controls home-area-controls-compact';
 const modeControl=document.createElement('button');modeControl.type='button';modeControl.className='secondary';modeControl.innerHTML=icon('report')+'<span>Modo detalhado</span>';modeControl.setAttribute('aria-pressed','false');history.classList.add('home-compact-mode');modeControl.onclick=()=>{const compact=history.classList.toggle('home-compact-mode');modeControl.querySelector('span').textContent=compact?'Modo detalhado':'Modo compacto';modeControl.setAttribute('aria-pressed',String(!compact));};
 const collapse=document.createElement('button');collapse.type='button';collapse.className='secondary';collapse.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 10 5-5 5 5m-10 4 5 5 5-5"/></svg><span>Expandir áreas</span>';
 const homeAreaGroups=()=>Array.from($('historyList').querySelectorAll('details[data-area-group]'));
 function paintHomeAreas(){const groups=homeAreaGroups(),opened=groups.some(group=>group.open);collapse.querySelector('span').textContent=opened?'Recolher áreas':'Expandir áreas';collapse.disabled=groups.length===0;collapse.setAttribute('aria-expanded',String(opened));}
 collapse.onclick=()=>{const groups=homeAreaGroups(),close=groups.some(group=>group.open);for(const group of groups){group.open=!close;vistoriaAreaOpen.set(group.dataset.areaGroup,!close);}if(close){for(const group of $('historyList').querySelectorAll('details[data-tag-group]'))group.open=false;for(const key of vistoriaAreaOpen.keys())vistoriaAreaOpen.set(key,false);for(const key of vistoriaTagOpen.keys())vistoriaTagOpen.set(key,false);}paintHomeAreas();};
 areaControls.append(modeControl,collapse);searchLabel.after(quickFilters,areaControls,filters);
 // Move the original action nodes, retaining IDs and existing handlers.
 const originalActions=$('newReport').parentElement;
 const documents=document.createElement('details');documents.className='history-documents';documents.id='historyDocuments';
 const documentsTitle=document.createElement('summary');documentsTitle.textContent='Documentos e exportação';
 const documentsActions=document.createElement('div');documentsActions.className='history-document-actions';documentsActions.id='historyDocumentActions';
 documents.append(documentsTitle,documentsActions);filters.after(documents);
 documentsActions.append($('pdfAll'),$('backupAll'));
 $('newReport').hidden=true; // Quick action at the top continues to invoke this original control.
 $('saveReport').hidden=true;originalActions.classList.add('history-save-actions');
 documents.after(originalActions);
 const homeFilterStyle=document.createElement('style');homeFilterStyle.textContent='#view-home .home-situation-picker{display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px;align-items:center;margin:10px 0 6px}#view-home .home-situation-picker label{margin:0;font-size:13px;font-weight:600}#view-home .home-situation-picker select{width:100%;min-width:0;margin:0;min-height:44px;border-radius:10px;font-size:14px}#view-home .home-area-controls-compact{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:8px 0 12px}#view-home .home-area-controls-compact button{display:flex;justify-content:center;align-items:center;gap:6px;border-radius:10px;min-height:44px;white-space:normal;line-height:1.2;padding:8px 4px}#view-home .home-area-controls-compact svg{width:17px;height:17px;flex:none}';document.head.append(homeFilterStyle);
 function paintHomeFilters(){const current=$('filterStatus').value;situation.value=current;const finalized=Array.from($('filterStatus').options).find(o=>o.value==='__finalized');if(finalized)situation.querySelector('option[value="__finalized"]').textContent=finalized.textContent;paintHomeAreas();}
 $('filterStatus').addEventListener('input',paintHomeFilters);$('filterStatus').addEventListener('change',paintHomeFilters);$('historyList').addEventListener('toggle',paintHomeAreas,true);document.addEventListener('vistoria-history-refreshed',paintHomeFilters);new MutationObserver(paintHomeFilters).observe($('historyList'),{childList:true});
 // Default to Todas for first-time use only; preserve the technician's saved preference.
 try{if(localStorage.getItem(VISTORIA_SITUATION_KEY)===null&&localStorage.getItem('vistoria-show-finalizadas-v1')===null){vistoriaSaveSituation('__all');$('filterStatus').value='__all';}}catch{}
 paintHomeFilters();
 $('pdfAll').classList.add('secondary');$('saveReport').textContent='Salvar vistoria aberta';$('pdf').innerHTML=icon('report')+'Baixar relatório em PDF';
 // Keep the primary PDF action visible; secondary formats stay available on demand.
 const formats=document.createElement('details');formats.className='report-formats advanced';
 const formatsSummary=document.createElement('summary');formatsSummary.textContent='Outros formatos de exportação';
 const formatsActions=document.createElement('div');formatsActions.className='actions';
 const wordButton=$('word');wordButton.parentElement.insertAdjacentElement('afterend',formats);
 formats.append(formatsSummary,formatsActions);formatsActions.append(wordButton);

 backup.querySelector('p').textContent='Baixe uma cópia editável com os registros e fotos. Para levar os dados a outro aparelho, conecte o Google Drive ou restaure o arquivo.';
 const current=document.createElement('div');current.className='current-bar';current.innerHTML='<div><span class="current-dot"></span><span id="activeLabel">Vistoria em edição</span></div><button type="button" class="secondary" id="quickSave">'+icon('check')+'Salvar</button>';editor.insertBefore(current,meta);
 main.append(weekly);
 const library=document.createElement('div');library.id='view-library';library.className='app-view';library.hidden=true;
 const libraryScript=document.createElement('script');libraryScript.src='/technical-library.js';libraryScript.onload=()=>window.VistoriaLibrary?.mount(library);document.head.append(libraryScript);
 library.innerHTML='<div class="view-heading"><h2>Biblioteca Técnica</h2></div><p>Carregando biblioteca…</p>';main.append(library);
 const navigationKey='vistoria.navigation.session.v1',validViews=new Set(['home','editor','review','cloud','weekly','library']);let savedNavigation=null;try{savedNavigation=JSON.parse(sessionStorage.getItem(navigationKey)||'null');}catch{}let activeView='home';
 function saveNavigation(){try{sessionStorage.setItem(navigationKey,JSON.stringify({view:activeView,entry:editor.dataset.inspectionEntry==='choose'?'choose':'form',scroll:Math.max(0,window.scrollY||0)}));}catch{}}
 window.addEventListener('pagehide',saveNavigation);document.addEventListener('visibilitychange',()=>{if(document.hidden)saveNavigation();});
 function show(view,focus=false,entryMode='form'){if(!validViews.has(view))view='home';activeView=view;if(view==='editor'){editor.dataset.inspectionEntry=entryMode;window.VistoriaInspectionEntry?.[entryMode==='choose'?'choose':'show']?.();}if(view==='home'&&home.hidden)filters.open=false;updateWeeklyVistoriaReturn();for(const el of [home,editor,report,storage,weekly,library])el.hidden=el.id!=='view-'+view;nav.querySelectorAll('button').forEach(b=>{const active=b.dataset.view===view;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});if(focus){window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});const heading=$('view-'+view).querySelector('h2');heading.setAttribute('tabindex','-1');heading.focus({preventScroll:true})}saveNavigation();update();if(view==='weekly')document.dispatchEvent(new Event('vistoria-weekly-open'));if(view==='library')window.VistoriaLibrary?.refresh();}
 nav.addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(b)show(b.dataset.view,true,b.dataset.view==='editor'&&e.isTrusted?'choose':'form')});
 main.addEventListener('click',e=>{const b=e.target.closest('[data-go]');if(b)show(b.dataset.go,true)});
 function homeDraftEligible(doc){
  if(!doc||doc.meta?.finalizedAt)return false;
  const p=doc.pending;
  const meaningful=!!(!doc.records?.length&&doc.meta?.title?.trim()&&doc.meta.title.trim()!=='Relatório de vistoria técnica'||p?.fields?.tag||p?.fields?.problem||p?.fields?.pointWorkOrder||p?.photos?.length);
  return p?.editing!=null||meaningful||(!doc.records?.length&&!!(doc.meta?.workOrder||doc.meta?.objective||doc.meta?.conclusion||doc.meta?.number&&!/^RV-\d{4}-[A-F0-9]+$/i.test(doc.meta.number)));
 }
 function updateHomeDraft(){
  const button=$('continueReport'),saveButton=$('saveReport');if(!historyReady||!activeReportId){button.hidden=true;saveButton.hidden=true;return;}
  const doc=data(),row=historyItems.find(r=>r.id===activeReportId);
  const stamp=Date.parse(row?.updated||'');
  const expired=row&&vistoriaLocalDraft(row)&&!saveTimer&&Number.isFinite(stamp)&&Date.now()-stamp>=24*60*60*1000;
  button.hidden=!!expired||!homeDraftEligible(doc);
  saveButton.hidden=!!expired||!!doc.meta?.finalizedAt||!(homeDraftEligible(doc)||doc.records?.length);
  if(!button.hidden)$('homeDraftLabel').textContent='Rascunho disponível · '+(vistoriaReportArea(doc)||doc.pending?.fields?.area||'Sem área definida');
 }
 $('quickNew').onclick=()=>{if(!historyReady||busy||historyBusy)return notify('Aguarde o carregamento dos formulários.');show('editor',true,'choose')};
 $('quickHours').onclick=()=>show('weekly',true);
 $('continueReport').onclick=()=>{updateHomeDraft();if($('continueReport').hidden||busy||historyBusy)return;const p=data().pending;show('editor',true);if(p?.editing!=null||p?.fields?.tag||p?.fields?.problem||p?.photos?.length)$('form').scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});};
 $('quickSave').onclick=()=>$('saveReport').click();
 document.addEventListener('vistoria-dirty',updateHomeDraft);document.addEventListener('vistoria-saved',updateHomeDraft);
 ['newReport','clear'].forEach(id=>$(id).addEventListener('click',()=>{if(historyReady&&!busy)show('editor',true)}));
 history.addEventListener('click',e=>{const b=e.target.closest('[data-open-report],[data-duplicate-report]');if(b&&historyReady&&!busy&&!historyBusy)show('editor',true)},true);
 $('entries').addEventListener('click',e=>{if(e.target.closest('[data-edit],[data-duplicate-item]'))show('editor',true)},true);
 function update(){updateReportSummary();updateHomeDraft();const docs=historyItems.map(r=>r.document),points=reportPointsAcrossSavedReports(historyItems,activeReportId,records);$('metricReports').textContent=docs.length;$('metricPoints').textContent=points.length;$('metricPending').textContent=points.filter(r=>['Pendente','Em acompanhamento'].includes(r.status)).length;$('count').textContent=records.length;const label=$('number').value||'Vistoria em edição';$('activeLabel').textContent=label;$('currentReference').textContent=label;
 document.querySelectorAll('.badge').forEach(b=>{b.dataset.tone=/Crítica|Alta/.test(b.textContent)?'urgent':/Corrigido|Sem pendência/.test(b.textContent)?'good':'neutral'})}
 for(const el of [$('historyList'),$('entries')])new MutationObserver(update).observe(el,{childList:true,subtree:true});$('number').addEventListener('input',update);document.addEventListener('vistoria-history-refreshed',update);
 function connection(){const el=$('connectionBadge'),online=navigator.onLine!==false,sending=online&&!!window.VistoriaWeeklyOffline?.isRunning?.();el.classList.toggle('offline',!online);el.classList.toggle('sending',sending);el.setAttribute('role','status');el.setAttribute('aria-live','polite');el.title=online?'Rede disponível; a confirmação de envios aparece nos respectivos painéis.':'Sem rede; alterações locais aguardam reconexão.';el.innerHTML=online?'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 8a14 14 0 0 1 18 0M6 12a9 9 0 0 1 12 0M9 16a4 4 0 0 1 6 0"/><circle cx="12" cy="20" r="1" fill="currentColor" stroke="none"/></svg>':'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m3 3 18 18M9 5a14 14 0 0 1 12 3M3 8l1-1M6 12l2-1M9 16a4 4 0 0 1 6 0"/><circle cx="12" cy="20" r="1" fill="currentColor" stroke="none"/></svg>';const label=document.createElement('span');label.textContent=!online?'Offline':sending?'Enviando':'Online';el.append(label);}addEventListener('online',connection);addEventListener('offline',connection);addEventListener('vistoria-weekly-offline',connection);connection();const explicitWeekly=new URLSearchParams(location.search).get('apontamento')==='1'&&performance.getEntriesByType('navigation')[0]?.type!=='reload';const restoreView=explicitWeekly?'weekly':validViews.has(savedNavigation?.view)?savedNavigation.view:'home';const restoreEntry=savedNavigation?.entry==='choose'?'choose':'form';const restoreScroll=explicitWeekly?0:Math.max(0,Number(savedNavigation?.scroll)||0);const startView=()=>{show(restoreView,false,restoreEntry);if(restoreView!=='weekly'&&restoreScroll)requestAnimationFrame(()=>{if(activeView===restoreView)window.scrollTo({top:restoreScroll,behavior:'instant'});});};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startView,{once:true});else startView();
 navigator.serviceWorker?.addEventListener('message',event=>{if(event.data?.type==='VISTORIA_HOURS_NOTIFICATION_OPEN'&&confirm('Abrir apontamento semanal? A vistoria em edição permanece no formulário.'))show('weekly',true);});
})();
