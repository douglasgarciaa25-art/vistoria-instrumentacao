import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';

test('scripts da interface são válidos e Drive é carregado',()=>{
 const html=readFileSync('index.html','utf8');
 const refs=html.split('<script src="').slice(1).map(part=>part.split('"')[0]);
 assert.ok(refs.length>=10);
 for(const path of refs) assert.ok(existsSync(path),'Arquivo ausente: '+path);
 assert.ok(refs.indexOf('google-drive-sync.js')>refs.indexOf('layout.js'));
 const inline=html.split('<script>')[1]?.split('</script>')[0];
 assert.ok(inline,'Código principal não encontrado');
 assert.doesNotThrow(()=>new vm.Script(inline));
});

test('cache offline inclui a integração Google Drive',()=>{
 const sw=readFileSync('sw.js','utf8');
 assert.ok(sw.includes('/google-drive-sync.js'));
 assert.ok(sw.includes("event.request.mode==='navigate'"));
});

test('dependências batem com lockfile e servidor',()=>{
 const pkg=JSON.parse(readFileSync('package.json','utf8'));
 const lock=JSON.parse(readFileSync('package-lock.json','utf8'));
 assert.equal(pkg.name,lock.name);
 assert.equal(pkg.version,lock.version);
 assert.equal(pkg.dependencies['@vercel/blob'],lock.packages[''].dependencies['@vercel/blob']);
 assert.ok(readFileSync('cloud-server.mjs','utf8').includes("req.method==='DELETE'&&action==='delete'"));
});


test('OS textual opcional e seletores de fotos independentes',()=>{
 const html=readFileSync('index.html','utf8');
 const history=readFileSync('history.js','utf8');
 const pdf=readFileSync('pdf-export.js','utf8');
 assert.match(html, /id="workOrder" inputmode="numeric"/);
 assert.match(html, /id="pointWorkOrder" inputmode="numeric"/);
 assert.match(html, /id="photos" multiple accept=/);
 assert.match(html, /id="camera" accept="image\/\*" capture="environment"/);
 assert.ok(history.includes('v.pointWorkOrder'));
 assert.ok(pdf.includes('r.pointWorkOrder||m.workOrder'));
 const keys=['workOrder','pointWorkOrder'];
 const fixture={workOrder:'00010505291',pointWorkOrder:'00002'};
 assert.deepEqual(JSON.parse(JSON.stringify(fixture)),fixture);
 for(const key of keys) assert.equal(typeof fixture[key],'string');
});


test('assistente compacto em cinco seções mantém controles originais e dados',()=>{
 const html=readFileSync('index.html','utf8');
 const wizard=readFileSync('form-wizard.js','utf8');
 const sw=readFileSync('sw.js','utf8');
 assert.ok(html.includes('<script src="form-wizard.js"></script>'));
 assert.ok(html.indexOf('voice-dictation.js')<html.indexOf('form-wizard.js'),'Guia deve carregar após os complementos');
 assert.match(wizard,/title:'Identificação'/);
 assert.match(wizard,/title:'Condição encontrada'/);
 assert.match(wizard,/title:'Diagnóstico e impacto'/);
 assert.match(wizard,/title:'Plano de ação'/);
 assert.match(wizard,/title:'Fotos e salvar'/);
 assert.ok(wizard.includes('tag:0')&&wizard.includes('problem:1')&&wizard.includes('analysisDraft:2')&&wizard.includes('action:3'));
 assert.ok(wizard.includes("const oldReset=reset")&&wizard.includes("const oldFill=fill"),'Troca de vistoria deve reiniciar etapa sem apagar dados');
 assert.ok(wizard.includes("event.preventDefault();event.stopImmediatePropagation()"),'Não pode salvar antes da última etapa');
 assert.ok(wizard.includes("form.addEventListener('invalid'"),'Campo obrigatório de outra etapa precisa ficar visível');
 assert.ok(sw.includes("'/form-wizard.js'"));
 assert.ok(!wizard.includes('indexedDB.deleteDatabase('));
 assert.ok(!wizard.includes('localStorage.clear('));
 assert.ok(!wizard.includes('fetch('));
});

test('guia por etapas não altera módulos da equipe nem PDF',()=>{
 const wizard=readFileSync('form-wizard.js','utf8');
 assert.ok(!wizard.includes('team-reports'));
 assert.ok(!/VistoriaGoogleDrive\?\.(?:sync|disconnect|weeklyRequest|reviewTechnical)/.test(wizard));
 assert.ok(!wizard.includes('exportReportDocuments'));
 assert.ok(wizard.includes("form.querySelector('.photo')"));
 assert.ok(wizard.includes("document.getElementById('savedPointPicker')"));
 assert.ok(wizard.includes("index===3&&document.getElementById('status')?.value==='Corrigido'"));
});


test('assistente mostra somente uma seção por vez com opções extras acessíveis',()=>{
 const wizard=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(wizard),'Assistente deve ser JavaScript válido');
 assert.ok(wizard.includes("node.dataset.wizardHidden=String(config.step!==current"));
 assert.ok(wizard.includes("config.optional&&!expanded[current]"));
 assert.ok(wizard.includes("more.setAttribute('aria-expanded',String(expanded[current]))"));
 assert.ok(wizard.includes("more.addEventListener('click'"));
 assert.ok(wizard.includes("const optionalIds=new Set(['pointWorkOrder','equipment','priority','owner','deadline'])"));
 assert.ok(wizard.includes("child.classList.contains('guided-description')"));
 assert.ok(wizard.includes("child.classList.contains('technical-review')"));
 assert.ok(wizard.includes("if(child.classList.contains('photo'))group.set(child,{step:4,optional:false})"));
 assert.ok(wizard.includes("child.classList.contains('completion')"));
 assert.ok(wizard.includes("child.querySelector?.('#inspectionType')"));
 assert.ok(wizard.includes("revealFilledOptions()"));
});

test('campos gerais podem ser abertos e os erros trazem o campo à vista',()=>{
 const wizard=readFileSync('form-wizard.js','utf8');
 const sw=readFileSync('sw.js','utf8');
 assert.ok(wizard.includes('reportFields.hidden=false'));
 assert.ok(wizard.includes("node.classList.toggle('compact-report-secondary-hidden',true)"));
 assert.ok(wizard.includes('setReportExpanded(true)'));
 assert.ok(wizard.includes('oldSteps.hidden=true'));
 assert.ok(wizard.includes("setReportExpanded(false);return result"));
 assert.ok(wizard.includes("if(!validate(step)){event.preventDefault();event.stopImmediatePropagation();return}"));
 assert.ok(wizard.includes("form.addEventListener('invalid'"));
 assert.ok(wizard.includes("expanded[stage]=true"));
 assert.ok(wizard.includes("input.focus({preventScroll:true})"));
 assert.ok(wizard.includes("index===3&&document.getElementById('status')?.value==='Corrigido'"));
 assert.match(sw,/vistoria-shell-v\d+-[a-z0-9-]+/);
 assert.match(sw,/'\/form-wizard\.js'/);
 assert.ok(!wizard.includes('fetch('),'Assistente não deve depender de rede');
 assert.ok(!wizard.includes('localStorage.clear('),'Assistente não deve limpar dados');
 assert.ok(!wizard.includes('indexedDB.deleteDatabase('),'Assistente não deve excluir a base');
});


test('assistente sinaliza etapas essenciais sem alterar valores dos campos',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/function stageReady\(index\)/);
 assert.match(source,/essentials=\{0:\['tag','area'\],1:\['problem'\]\}/);
 assert.match(source,/ready===true\?' ✓'/);
 assert.match(source,/campos essenciais preenchidos/);
 assert.match(source,/form\.addEventListener\('input'/);
 assert.match(source,/form\.addEventListener\('change'/);
 assert.match(source,/setStep\(index,true\)/);
});

test('assistente localiza campos essenciais pendentes sem alterar conteúdo',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/function requiredFields\(index\)/);
 assert.match(source,/function missingFields\(\)/);
 assert.match(source,/wizardGoPending/);
 assert.match(source,/openField\(target\.id,target\.index\)/);
 assert.match(source,/role="status" aria-live="polite"/);
 assert.match(source,/pending\.find\(item=>item\.index>=current\)\|\|pending\[0\]/);
});

test('assistente detalha pendências por etapa e orienta botão de navegação',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/const stagePending=pending\.filter\(item=>item\.index===current\)\.length/);
 assert.match(source,/Preencher próximo campo desta etapa/);
 assert.match(source,/Ir para próxima etapa pendente/);
 assert.match(source,/const count=pending\.filter\(item=>item\.index===i\)\.length/);
});

test('assistente mantém foco acessível e respeita movimento reduzido',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/id="wizardTitle" tabindex="-1"/);
 assert.match(source,/wizard\.querySelector\('#wizardTitle'\)\.focus\(\{preventScroll:true\}\)/);
 assert.match(source,/prefers-reduced-motion: reduce/);
 assert.match(source,/const required=requiredFields\(index\)/);
});

test('assistente anuncia mudança de etapa para leitores de tela',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/id="wizardCounter" role="status" aria-live="polite" aria-atomic="true"/);
 assert.match(source,/setAttribute\('aria-valuetext','Etapa '/);
 assert.match(source,/id="wizardTitle" tabindex="-1"/);
});

test('seletor de etapas aceita setas e Home/End sem salvar dados',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/\.wizard-steps'\)\.addEventListener\('keydown'/);
 assert.match(source,/event\.key==='ArrowRight'/);
 assert.match(source,/event\.key==='ArrowLeft'/);
 assert.match(source,/event\.key==='Home'/);
 assert.match(source,/event\.key==='End'/);
 assert.match(source,/stepButtons\[target\]\.focus\(\)/);
});

test('assistente revela metadados inválidos e mantém OS em um único campo principal',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/reportToggle\.setAttribute\('aria-controls','meta'\)/);
 assert.match(source,/const general=\$\('workOrder'\)\.value\.trim\(\),specific=pointOs\.value\.trim\(\)/);
 assert.match(source,/const different=!!specific&&specific!==general/);
 assert.match(source,/reportAreaPicker\.replaceChildren/);
 assert.match(source,/reportFields\?\.contains\(event\.target\)\|\|reportExtra\?\.contains\(event\.target\)/);
 assert.match(source,/setReportExpanded\(true\);\s*return;/);
});

test('assistente identifica campo essencial pendente e limpa alerta após correção',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/input\.setAttribute\('aria-invalid','true'\)/);
 assert.match(source,/if\(String\(event\.target\.value\|\|''\)\.trim\(\)\)event\.target\.removeAttribute\('aria-invalid'\)/);
 assert.match(source,/form\.querySelectorAll\('\[aria-invalid="true"\]'\)/);
});

test('assistente limpa erros de ponto anterior ao carregar outro ponto',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 const fillBody=source.slice(source.indexOf('fill=function(){const result=oldFill'),source.indexOf(" document.getElementById('savedPointPicker')?.addEventListener",source.indexOf('fill=function(){const result=oldFill')));
 assert.match(fillBody,/oldFill\.apply\(this,arguments\)/);
 assert.match(fillBody,/form\.querySelectorAll\('\[aria-invalid="true"\]'\)\.forEach\(el=>el\.removeAttribute\('aria-invalid'\)\)/);
 assert.match(fillBody,/switchInspectionMode\(typeField\.value==='Rotina',\{restore:true\}\)/);
 const calls=[],errors=[{removeAttribute:k=>calls.push(k)},{removeAttribute:k=>calls.push(k)}];
 const ctx={oldFill:()=>42,inheritedArea:'',editing:null,$:()=>({value:'Área'}),applyReportArea:()=>{},switchInspectionMode:()=>{},typeField:{value:'Rotina'},form:{querySelectorAll:()=>errors},expanded:[],revealFilledOptions:()=>{},setStep:()=>{},setReportExpanded:()=>{}};
 vm.createContext(ctx);vm.runInContext(fillBody,ctx);
 assert.equal(ctx.fill(),42);assert.deepEqual(calls,['aria-invalid','aria-invalid']);
});


test('relatório mantém PDF principal e Word acessível em formatos recolhíveis',()=>{
 const source=readFileSync('layout.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/\$\('pdf'\)\.innerHTML=icon\('report'\)\+'Baixar relatório em PDF'/);
 assert.match(source,/document\.createElement\('details'\)/);
 assert.match(source,/formatsSummary\.textContent='Outros formatos de exportação'/);
 assert.match(source,/formatsActions\.append\(wordButton\)/);
 assert.match(source,/const wordButton=\$\('word'\)/);
 assert.ok(!source.includes('wordButton.remove()'));
});


test('formatos recolhíveis do relatório têm toque amplo e foco visível no Android',()=>{
 const css=readFileSync('layout.css','utf8');
 assert.match(css,/#view-review \.report-formats>summary\{[^}]*min-height:48px/);
 assert.match(css,/#view-review \.report-formats>summary:focus-visible\{[^}]*outline:3px/);
 assert.match(css,/#view-review \.report-formats>\.actions button\{[^}]*min-height:46px/);
 assert.match(css,/@media\(max-width:750px\)\{#view-review \.report-formats>\.actions\{[^}]*grid-template-columns:minmax\(0,1fr\)/);
});


test('início recolhe indicadores no modo campo sem perder contagens nem acessibilidade',()=>{
 const js=readFileSync('layout.js','utf8');
 const css=readFileSync('layout.css','utf8');
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.match(js,/home\.querySelector\('\.metrics'\)/);
 assert.match(js,/metricsDisclosure=document\.createElement\('details'\)/);
 assert.match(js,/metricsDisclosure\.append\(homeMetrics\)/);
 assert.match(js,/metricsDisclosure\.open=!window\.matchMedia\('\(max-width:750px\)'\)\.matches/);
 assert.match(js,/\$\('metricReports'\)\.textContent=docs\.length/);
 assert.match(css,/\.home-metrics-disclosure>summary:focus-visible/);
 assert.match(css,/\.home-metrics-disclosure>summary\{[^}]*min-height:48px/);
});


test('navegação entre telas respeita movimento reduzido sem perder foco',()=>{
 const js=readFileSync('layout.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.match(js,/window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches\?'instant':'smooth'/);
 assert.match(js,/heading\.focus\(\{preventScroll:true\}\)/);
});

test('atalho acessível pula navegação sem alterar dados ou estado da vistoria',()=>{
 const js=readFileSync('layout.js','utf8');
 const css=readFileSync('layout.css','utf8');
 assert.match(js,/main\.id='main-content'/);
 assert.match(js,/skip\.href='#main-content'/);
 assert.match(js,/skip\.textContent='Pular para o conteúdo principal'/);
 assert.match(js,/header\.before\(skip\)/);
 assert.match(css,/\.skip-to-content:focus-visible/);
 assert.match(css,/\.skip-to-content\{[^}]*translateY\(-180%\)/);
});


test('modo campo mantém botões do visualizador de fotos legíveis e com toque de 48px',()=>{
 const css=readFileSync('layout.css','utf8');
 assert.match(css,/@media\(max-width:750px\)\{\.photo-viewer button\{min-height:48px;font-size:14px;line-height:1\.4;padding:12px 14px\}/);
 assert.match(css,/\.photo-viewer \.actions button\{white-space:normal\}/);
});

test('pastas e arrastar preservam a identidade e exclusão encaminha vistorias para a lixeira',()=>{
 const h=readFileSync('history.js','utf8'),css=readFileSync('layout.css','utf8');
 assert.doesNotThrow(()=>new vm.Script(h));
 assert.match(h,/async function vistoriaMoveArea\(id,destination\)/);
 assert.ok(h.includes('vistoriaMoveArea(id,target)'));
 const selector=h.slice(h.indexOf('function vistoriaFolderDeleteSelection'),h.indexOf('async function vistoriaDeleteFolder'));
 const ctx={vistoriaAreaKey:v=>v.toLowerCase(),vistoriaReportArea:d=>d.meta.reportArea,vistoriaTechnicalTag:v=>v.toUpperCase()};
 vm.createContext(ctx);vm.runInContext(selector,ctx);
 const rows=[{id:'A',document:{meta:{reportArea:'Moagem'},records:[{tag:'RET04'}]}},{id:'B',document:{meta:{reportArea:'Moagem'},records:[{tag:'BL01'}]}},{id:'C',document:{meta:{reportArea:'Britagem'},records:[{tag:'RET04'}]}}];
 assert.deepEqual(Array.from(ctx.vistoriaFolderDeleteSelection(rows,'moagem','RET04'),r=>r.id),['A']);
 assert.deepEqual(Array.from(ctx.vistoriaFolderDeleteSelection(rows,'moagem'),r=>r.id),['A','B']);
 const deletion=h.slice(h.indexOf('async function vistoriaDeleteFolder'),h.indexOf('async function vistoriaMoveArea'));
 assert.match(deletion,/if\(!confirm\(/);
 assert.match(deletion,/VistoriaTeamTrash\.move\(row\.id\)/);
 assert.match(deletion,/VistoriaLocalTrash\.move\(row\.id,\{confirmed:true\}\)/);
 assert.match(deletion,/!tag&&!remaining\.length&&!failed\.length/);
 assert.doesNotMatch(deletion,/\.delete\(row\.id\)/);
 assert.ok(h.includes("store.put({...latest,updated:new Date().toISOString(),document:next})"));
 for(const name of ['data-review-report','data-open-report','data-finalize-report','data-move-report-area','data-duplicate-report','data-remove-report'])assert.ok(h.includes(name));
 assert.ok(h.includes('class="report-more"'));
 assert.ok(css.includes('#historyList{display:flex;flex-direction:column'));
});

test('Mais opções mantém estado por ID e não recria a lista em sincronizações idênticas',()=>{
 const source=readFileSync('history.js','utf8');
 const snippet=source.slice(source.indexOf('const vistoriaMoreOpen=new Set();'),source.indexOf('function vistoriaAreaName'));
 const ctx=vm.createContext({});
 vm.runInContext(snippet+';globalThis.replaceHistory=vistoriaReplaceHistoryMarkup;',ctx);
 const makeMenu=(id,open=false)=>({open,closest:()=>({dataset:{areaReportId:id}})});
 let menus=[],writes=0;
 const host={querySelectorAll:()=>menus,set innerHTML(value){writes++;menus=value==='filtered'?[makeMenu('B')]:[makeMenu('A'),makeMenu('B')]}};
 ctx.replaceHistory(host,'original');
 menus[0].open=true;
 const original=menus[0];
 ctx.replaceHistory(host,'original');
 assert.equal(writes,1);assert.equal(menus[0],original);assert.equal(menus[0].open,true);
 ctx.replaceHistory(host,'updated');
 assert.equal(menus[0].open,true);assert.equal(menus[1].open,false);
 ctx.replaceHistory(host,'filtered');
 ctx.replaceHistory(host,'returned');
 assert.equal(menus[0].open,true);
 menus[0].open=false;
 ctx.replaceHistory(host,'final');
 assert.equal(menus[0].open,false);
 assert.match(source,/vistoriaReplaceHistoryMarkup\(host,markup\)/);
});

test('áreas locais iniciam recolhidas, abrem na busca e preservam escolha explícita',()=>{
 const source=readFileSync('history.js','utf8');
 assert.match(source,/vistoriaAreaOpen\.get\(key\)===true\?'open':''/);
 assert.match(source,/query\|\|vistoriaAreaOpen\.get\(key\)===true\?'open':''/);
 assert.match(source,/vistoriaAreaOpen\.set\(d\.dataset\.areaGroup,d\.open\)/);
 const expression=source.match(/query\|\|vistoriaAreaOpen\.get\(key\)===true\?'open':''/)[0];
 const evaluate=new Function('vistoriaAreaOpen','key','query=""','return '+expression);
 const state=new Map();
 assert.equal(evaluate(state,'britagem'),'');
 state.set('britagem',true);assert.equal(evaluate(state,'britagem'),'open');
 assert.equal(evaluate(state,'moagem'),'');
 assert.equal(evaluate(state,'moagem','RET04'),'open');
 state.set('britagem',false);assert.equal(evaluate(state,'britagem'),'');
});

test('Situação substitui a caixa e preserva áreas e pastas',()=>{
 const source=readFileSync('history.js','utf8'), cloud=readFileSync('google-drive-sync.js','utf8'), html=readFileSync('index.html','utf8');
 const snippet=source.slice(source.indexOf('function vistoriaAllPointsClosed'),source.indexOf('function refreshVistoriaCloudStatuses'));
 const {visible,points}=new Function('window',snippet+';return {visible:vistoriaVisible,points:vistoriaHistoryPoints};')({});
 const mixed={meta:{},records:[{status:'Pendente'},{status:'Corrigido'},{status:'Em acompanhamento'},{status:'Sem pendência'}]};
 assert.equal(points(mixed,'__all').length,4);
 assert.deepEqual(points(mixed,'__finalized').map(p=>p.status),['Corrigido','Sem pendência']);
 assert.deepEqual(points(mixed,'').map(p=>p.status),['Pendente','Em acompanhamento']);
 assert.deepEqual(points(mixed,'Pendente').map(p=>p.status),['Pendente']);
 assert.equal(visible(mixed,'__finalized'),true);
 assert.equal(visible({meta:{},records:[{status:'Pendente'}]},'__finalized'),false);
 assert.match(html,/<select id="filterStatus">.*value="__finalized"/);
 assert.doesNotMatch(source,/showFinalizedReports|vistoriaRevealFinalizedAreas/);
 assert.doesNotMatch(cloud,/showFinalizedReports|vistoriaRevealFinalizedAreas/);
 assert.match(cloud,/disclosureState\.areas\.set\(d\.dataset\.cloudArea,d\.open\)/);
 assert.match(cloud,/disclosureState\.tags\.set\(folder\.dataset\.cloudTag,folder\.open\)/);
});

test('filtro de finalizadas reconhece pontos corrigidos antigos sem excluir os dados',()=>{
 const source=readFileSync('history.js','utf8');
 const snippet=source.slice(source.indexOf('function vistoriaAllPointsClosed'),source.indexOf('function refreshVistoriaCloudStatuses'));
 const {visible,status,count,points}=new Function('window',snippet+';return {visible:vistoriaVisible,status:vistoriaReportStatus,count:vistoriaClosedPointCount,points:vistoriaHistoryPoints};')({});
 const docs=[
  {meta:{finalizedAt:'2026-11-24T12:00:00Z'},records:[{status:'Corrigido'}]},
  {meta:{},records:[{status:'Corrigido'}]},
  {meta:{},records:[{status:'Pendente'}]},
  {meta:{finalizedAt:'2026-11-24T12:00:00Z'},records:[{status:'Sem pendência'}]},
  {meta:{},records:[]}
 ];
 const before=JSON.stringify(docs);
 assert.deepEqual(docs.map(d=>status(d).kind),['done','done','pending','done','progress']);
 assert.deepEqual(docs.filter(d=>visible(d,false)),[docs[2],docs[4]]);
 assert.deepEqual(docs.filter(d=>visible(d,true)),docs);
 assert.deepEqual(docs.filter(d=>visible(d,false)),[docs[2],docs[4]]);
 const mixed={meta:{},records:[{status:'Corrigido',tag:'A'},{status:'Pendente',tag:'B'},{status:'Em acompanhamento',tag:'C'}]};
 const original=JSON.stringify(mixed);
 assert.equal(count(mixed),1);
 assert.equal(visible(mixed,false),true);
 assert.deepEqual(points(mixed,false).map(p=>p.tag),['B','C']);
 assert.deepEqual(points(mixed,true).map(p=>p.tag),['A','B','C']);
 assert.equal(JSON.stringify(mixed),original);
 assert.equal(JSON.stringify(docs),before);
});


test('arquivos obrigatórios do cache offline são publicados pelo Vercel',()=>{
 const sw=readFileSync('sw.js','utf8');
 const config=JSON.parse(readFileSync('vercel.json','utf8'));
 const files=sw.match(/const FILES=\[([^\]]+)\]/)[1].match(/'[^']+'/g).map(x=>x.slice(1,-1));
 const statics=config.builds.filter(x=>x.use==='@vercel/static').map(x=>x.src);
 for(const path of files){
  const file=path==='/'?'index.html':path.slice(1);
  assert.ok(statics.some(src=>src===file||(src.startsWith('*.')&&!file.includes('/')&&file.endsWith(src.slice(1)))),file+' precisa ser publicado');
 }
 assert.ok(files.includes('/team-merge.mjs'));
 assert.ok(statics.includes('team-merge.mjs'));
 const html=readFileSync('index.html','utf8');
 for(const [,src] of html.matchAll(/<script[^>]*src=["']([^"']+)["']/g))assert.ok(files.includes('/'+src.replace(/^\//,'')),src+' deve estar no cache');
});

test('indicadores do relatório consolidam todos os pontos existentes, sem depender do relatório aberto',()=>{
 const layout=readFileSync('layout.js','utf8');
 const start=layout.indexOf(' function reportPointsAcrossSavedReports(');
 const end=layout.indexOf(' function updateReportSummary(){',start);
 assert.ok(start>0&&end>start,'Funções de consolidação devem existir');
 const scope=vm.runInNewContext(layout.slice(start,end)+';({collect:reportPointsAcrossSavedReports,stats:reportManagementStats})');
 const rows=[
  {id:'vistoria-a',document:{records:[{tag:'A',status:'Corrigido'},{tag:'B',status:'Pendente'}]}},
  {id:'vistoria-b',document:{records:[{tag:'C',status:'Em acompanhamento'},{tag:'D',status:'Sem pendência'}]}},
  {id:'vistoria-c',document:{records:[{tag:'E',status:'Pendente'}]}}
 ];
 const before=JSON.stringify(rows);
 const all=scope.collect(rows,'vistoria-vazia',[]);
 assert.equal(all.length,5,'Resumo deve incluir pontos mesmo com relatório atual vazio');
 let stats=scope.stats(all);
 assert.equal(stats.total,5);
 assert.equal(stats.done,2);
 assert.equal(stats.progress,1);
 assert.equal(stats.pending,2);
 assert.equal(stats.rate,40);
 assert.equal(JSON.stringify(rows),before,'Consolidar não altera as vistorias');
 const current=[{tag:'A',status:'Corrigido'},{tag:'B',status:'Corrigido'}];
 const adjusted=scope.collect(rows,'vistoria-a',current);
 stats=scope.stats(adjusted);
 assert.equal(stats.total,5,'Não duplica a vistoria em edição');
 assert.equal(stats.done,3,'Usa situação mais recente do ponto atual');
 assert.equal(stats.rate,60);
 assert.equal(scope.collect(rows,'nova',current).length,7,'Inclui nova vistoria ainda não salva no histórico');
 assert.equal(scope.stats([]).rate,null,'Sem registros mantém o estado vazio');
 assert.match(layout,/reportManagementStats\(reportPointsAcrossSavedReports\(historyItems,activeReportId,records\)\)/);
 assert.match(layout,/Indicadores gerais/);
 assert.match(layout,/Acompanhamento de todos os pontos/);
 assert.match(layout,/pontos nesta vistoria/);
 assert.match(layout,/não selecionadas para PDF/);
 assert.match(layout,/\$\('metricPoints'\)\.textContent=points\.length/);
});


test('identidade pública própria e transparência OAuth permanecem acessíveis',()=>{
 const html=readFileSync('index.html','utf8');
 const layout=readFileSync('layout.js','utf8');
 const privacy=readFileSync('privacidade.html','utf8');
 const about=readFileSync('sobre.html','utf8');
 const sw=readFileSync('sw.js','utf8');
 const header=html.match(/<header>[\s\S]*?<\/header>/)[0];
 assert.match(header,/alt="Logotipo Vistoria Técnica"/);
 assert.doesNotMatch(header,/CMOC/);
 const footer=html.match(/<footer id="vistoria-legal"[\s\S]*?<\/footer>/)[0];
 for(const required of ['Google Drive','sincronizar','/sobre.html','/sobre.html#uso-google','/privacidade.html','/termos.html'])assert.ok(footer.includes(required),required);
 assert.doesNotMatch(html,/id="app-public-info"/);
 assert.doesNotMatch(layout,/app-public-info/);
 assert.ok(footer.length<1000,'Rodapé compacto');
 const info=about.match(/<section[^>]*id="app-public-info"[^>]*>[\s\S]*?<\/section>/)[0];
 for(const required of ['Google','drive.file','backup','sincronização','/privacidade.html','/termos.html','id="uso-google"'])assert.ok(info.includes(required),required);
 assert.doesNotMatch(about,/<script/i);
 assert.match(sw,/'\/sobre.html'/);
 assert.match(privacy,/sem login/);
 assert.match(privacy,/Uso Limitado/);
 assert.match(readFileSync('google2fd58006cf13a852.html','utf8'),/google-site-verification: google2fd58006cf13a852.html/);
});


test('Identidade pública própria: ícones PNG, cabeçalho, manifesto e cache coerentes',()=>{
 const manifest=JSON.parse(readFileSync('manifest.webmanifest','utf8'));
 const html=readFileSync('index.html','utf8');
 const about=readFileSync('sobre.html','utf8');
 const sw=readFileSync('sw.js','utf8');
 assert.equal(manifest.id,'/');
 assert.equal(manifest.start_url,'/');
 assert.equal(manifest.scope,'/');
 for(const size of [192,512]){
  const path='/vistoria-icon-'+size+'.png';
  assert.ok(manifest.icons.some(icon=>icon.src===path&&icon.sizes===size+'x'+size&&icon.type==='image/png'));
  const png=readFileSync('.'+path);
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),size);
  assert.equal(png.readUInt32BE(20),size);
  assert.ok(sw.includes(path));
 }
 for(const source of [html,about]) assert.ok(source.includes('src="/vistoria-icon-192.png" alt="Logotipo Vistoria Técnica"'));
 assert.ok(html.includes('rel="apple-touch-icon" href="/vistoria-icon-192.png"'));
});


test('modo rápido preserva o formulário e modo guiado é alternável',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/Preenchimento rápido/);
 assert.match(source,/Preenchimento guiado/);
 assert.match(source,/localStorage\.setItem\('vistoria\.formMode'/);
 assert.match(source,/if\(quickMode\)\{\s*for\(const node of group\.keys\(\)\)node\.dataset\.wizardHidden='false'/);
 assert.match(source,/if\(!quickMode&&current<steps\.length-1\)/);
});
test('seleção entre vistorias mantém IDs e referências e não exporta pontos não selecionados',()=>{
 const source=readFileSync('workflow.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 const section=source.slice(source.indexOf(' const pointKey='),source.indexOf(' const otherPreview='));
 const snapshot=source.slice(source.indexOf(' function selectedReportSnapshot('),source.indexOf(' function initialPointSelection('));
 const match=source.slice(source.indexOf(' function reportPointMatches('),source.indexOf(' function reportPointDetails('));
 const active={meta:{number:'RV-A',workOrder:'123',title:'Vistoria'},records:[{pointId:'shared',status:'Corrigido'},{pointId:'other',status:'Pendente'}]};
 const other={meta:{number:'RV-B',workOrder:'456',title:'Vistoria'},records:[{pointId:'shared',status:'Pendente'}]};

 const context={data:()=>active,activeReportId:'a',historyItems:[{id:'a',document:active},{id:'b',document:other}],selectedPoints:new Set(),window:{},structuredClone};
 const result=vm.runInNewContext(section+snapshot+match+
  "\nselectedPoints.add(pointKey('b','shared')); const rows=scopedRows(); const docs=selectedSnapshots(); ({total:rows.length,selected:docs.length,ref:docs[0].meta.number,points:docs[0].records.length,pending:rows.filter(row=>reportPointMatches(row.r,'','Pendente')).length})",context);
 assert.equal(result.total,3);assert.equal(result.selected,1);assert.equal(result.ref,'RV-B');assert.equal(result.points,1);assert.equal(result.pending,2);
 assert.doesNotMatch(source,/id="reportScope"/);
 assert.match(source,/Origem: <strong>Todas as vistorias/);
 const legacy={meta:{number:'RV-C',title:'Vistoria'},records:[{tag:'LEGADO'},{pointId:'duplicate-id'},{pointId:'duplicate-id'}]};
 context.historyItems.push({id:'c',document:legacy});
 const before=JSON.stringify(legacy);
 const recovered=vm.runInContext("selectedPoints.clear(); const legacyRows=scopedRows().filter(row=>row.id==='c'); for(const row of legacyRows)selectedPoints.add(row.key); ({count:legacyRows.length,keys:new Set(legacyRows.map(row=>row.key)).size,exported:selectedSnapshots()[0].records.length})",context);
 assert.equal(recovered.count,3);assert.equal(recovered.keys,3);assert.equal(recovered.exported,3);assert.equal(JSON.stringify(legacy),before);
});


test('indicadores usam exclusivamente o cadastro de áreas das vistorias',()=>{
 const source=readFileSync('management-tools.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 const fn=source.slice(source.indexOf('function indicatorFilter('),source.indexOf('function rows()'));
 const apply=new Function(fn+';return indicatorFilter;')();
 const data=[{area:'BV',p:{area:'Concentração BV',tag:'C210'}},{area:'BV',p:{area:'C240'}},{area:'BVO',p:{area:'Britagem'}},{area:'LX',p:{area:'BV'}}];
 const original=JSON.stringify(data);
 assert.equal(apply(data,'bv').length,2);
 assert.equal(apply(data,'bvo').length,1);
 assert.equal(apply(data,'lx').length,1);
 assert.equal(apply(data,'').length,4);
 assert.equal(apply(data,'c240').length,0);
 assert.equal(JSON.stringify(data),original);
 assert.match(source,/vistoriaAreaCatalog\(\)/);
 assert.match(source,/area:vistoriaReportArea\(doc\)/);
 assert.match(source,/window\.VistoriaAllReportRows\(\)/);
 assert.match(source,/vistoria-history-refreshed/);
 assert.match(source,/\.\.\.rows\(\)\.map/);
 assert.doesNotMatch(source,/const sub=control|const equipment=control|const status=control/);
});
test('modo rápido organiza seções e mantém os controles originais',()=>{
 const wizard=readFileSync('form-wizard.js','utf8'),css=readFileSync('layout.css','utf8');
 assert.doesNotThrow(()=>new vm.Script(wizard));
 assert.match(wizard,/form.dataset.fillMode=quickMode\?'quick':'guided'/);
 assert.match(wizard,/label.before\(heading\)/);
 assert.match(wizard,/heading.hidden=!quickMode/);
 assert.match(wizard,/submitRow\?\.classList.add\('quick-save-row'\)/);
 assert.match(css,/#view-editor\[data-fill-mode="quick"\]\{max-width:1120px/);
 assert.match(css,/quick-save-row\{position:sticky/);
 assert.match(css,/indicator-grid\{display:grid/);
});

 test('painel e plano usam a mesma origem do relatório e atualizam após sincronização',()=>{
 const workflow=readFileSync('workflow.js','utf8'),management=readFileSync('management-tools.js','utf8'),history=readFileSync('history.js','utf8'),layout=readFileSync('layout.js','utf8');
 for(const source of [workflow,management,history,layout])assert.doesNotThrow(()=>new vm.Script(source));
 const start=workflow.indexOf(' const pointKey='),end=workflow.indexOf(' function selectedRows()',start);
 const saved=[{id:'a',document:{meta:{reportArea:'BV'},records:[{pointId:'a1',status:'Pendente'},{pointId:'a2',status:'Pendente'}]}},{id:'b',document:{meta:{reportArea:'BVO',finalizedAt:'2026-11-28'},records:[{pointId:'b1',status:'Corrigido'}],deletedPoints:[{point:{pointId:'b2'}}]}}];
 const current={meta:{reportArea:'BV'},records:[{pointId:'a1',status:'Corrigido'},{pointId:'a3',status:'Em acompanhamento'},{pointId:'a4',status:'Pendente'}]};
 const context={window:{},data:()=>current,activeReportId:'a',historyItems:saved};
 vm.runInNewContext(workflow.slice(start,end),context);
 const rows=context.window.VistoriaAllReportRows();
 assert.equal(rows.length,4);assert.equal(rows.filter(x=>x.r.status==='Corrigido').length,2);assert.equal(rows.filter(x=>x.id==='a').length,3);assert.ok(!rows.some(x=>x.r.pointId==='b2'));
 assert.match(workflow,/actionRows=scopedRows\(\)/);assert.match(history,/dispatchEvent\(new CustomEvent\('vistoria-history-refreshed'\)\)/);assert.match(layout,/vistoria-history-refreshed/);
 });

 test('prévia consolidada não mostra aviso vazio do editor quando há pontos de outra vistoria',()=>{
 const source=readFileSync('workflow.js','utf8');
 const start=source.indexOf(' function renderSelectedPreview(){'),end=source.indexOf(' function selectedReportSnapshot(',start);
 const placeholder={hidden:false},emptySelection={hidden:false},makeSummary={disabled:true},otherPreview={replaceChildren(){},append(){}};
 const element=()=>({append(){},textContent:'',className:''});
 const context={$:id=>id==='entries'?{querySelectorAll:selector=>selector===':scope > .empty'?[placeholder]:[]}:makeSummary,records:[],selectedPoints:new Set(['other']),activeReportId:'empty',selectedRows:()=>[{id:'other',r:{tag:'TAG',photos:[]},doc:{meta:{}},i:0}],otherPreview,emptySelection,document:{createElement:element},reportPointDetails:()=>[]};
 vm.runInNewContext(source.slice(start,end)+';renderSelectedPreview()',context);
 assert.equal(placeholder.hidden,true);assert.equal(emptySelection.hidden,true);assert.equal(makeSummary.disabled,false);
 context.selectedPoints.clear();context.selectedRows=()=>[];vm.runInNewContext(source.slice(start,end)+';renderSelectedPreview()',context);
 assert.equal(placeholder.hidden,true);assert.equal(emptySelection.hidden,false);assert.equal(makeSummary.disabled,true);
 });


test('Ver relatório seleciona automaticamente apenas os pontos da vistoria aberta',()=>{
 const source=readFileSync('workflow.js','utf8'),history=readFileSync('history.js','utf8');
 const start=source.indexOf(' function selectOpenedReportPoints('),end=source.indexOf(' function selectOpenedReport(',start);
 const select=new Function(source.slice(start,end)+';return selectOpenedReportPoints')();
 const rows=[{id:'a',key:'a1'},{id:'b',key:'b1'},{id:'b',key:'b2'}];
 const selected=new Set(['b1']);
 select(rows,'a',selected);assert.deepEqual([...selected],['a1']);
 selected.clear();assert.equal(selected.size,0);
 select(rows,'b',selected);assert.deepEqual([...selected],['b1','b2']);
 select(rows,'c',selected);assert.equal(selected.size,0);
 assert.match(history,/dispatchEvent\(new CustomEvent\('vistoria-review-opened'/);
 assert.match(source,/addEventListener\('vistoria-review-opened'/);
});

test('rotina incompleta ou não conforme salva o ponto sem bloquear nem concluir indevidamente',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 const resultFn=source.slice(source.indexOf(' function routineResult('),source.indexOf(' function updateRoutineFields('));
 const submit=source.slice(source.indexOf(" form.addEventListener('submit',event=>{"),source.indexOf(" form.addEventListener('input',event=>{",source.indexOf(" form.addEventListener('submit',event=>{")));
 let listener,values=[],saved,blocked=0;
 const fields={tag:{value:'TAG-01'},area:{value:'BV'},status:{value:''}};
 const ctx={cfProfile:'Balança CF estática',observationPrefix:'Observação: ',routine:true,editing:null,form:{addEventListener:(name,fn)=>listener=fn},$:id=>fields[id],statusChoice:{value:'Corrigido'},access:{value:'available'},profileSelect:{value:'Geral'},routineObservation:{value:'Evidência registrada'},scaleError:{value:''},routineValues:()=>values,updateRoutineFields:()=>{saved=ctx.routineResult(values,ctx.routineObservation.value,ctx.access.value,'A definir',ctx.statusChoice.value,{},ctx.editing!==null);fields.status.value=saved.status;},notify(){},routineManual:false,showRoutineUI(){},photos:[{src:'foto-original'}]};
 vm.runInNewContext(resultFn+submit,ctx);
 const run=(status,items)=>{ctx.statusChoice.value=status;values=items;blocked=0;listener({preventDefault(){blocked++},stopImmediatePropagation(){blocked++}});assert.equal(blocked,0);assert.equal(ctx.photos[0].src,'foto-original');return saved;};
 assert.equal(run('Corrigido',[{label:'Proteção',value:'Não conforme'}]).status,'Pendente');assert.equal(ctx.statusChoice.value,'Pendente');assert.match(saved.problem,/Proteção/);
 assert.equal(run('Sem pendência',[{label:'Limpeza',value:'Não verificado'}]).status,'Pendente');assert.equal(ctx.statusChoice.value,'Pendente');
 assert.equal(run('Em acompanhamento',[{label:'Limpeza',value:'Não verificado'}]).status,'Em acompanhamento');
 assert.equal(run('Pendente',[{label:'Limpeza',value:'Não verificado'}]).status,'Pendente');
 assert.equal(run('Corrigido',[{label:'Limpeza',value:'Conforme'}]).status,'Corrigido');
 assert.equal(run('Sem pendência',[{label:'Limpeza',value:'Conforme'}]).status,'Sem pendência');
 assert.match(saved.problem,/Evidência registrada/);
 ctx.editing=0;
 const nonconforming=[{label:'Proteção',value:'Não conforme'}],before=JSON.stringify(nonconforming);
 assert.equal(run('Corrigido',nonconforming).status,'Corrigido');assert.equal(ctx.statusChoice.value,'Corrigido');assert.equal(saved.condition,'Necessita correção');assert.match(saved.problem,/Alertas técnicos preservados/);assert.equal(JSON.stringify(nonconforming),before);
 assert.equal(run('Sem pendência',[{label:'Limpeza',value:'Não verificado'}]).status,'Sem pendência');assert.equal(saved.condition,'Requer avaliação');
 fields.tag.value='';listener({preventDefault(){blocked++},stopImmediatePropagation(){blocked++}});assert.equal(blocked,2);
});

test('painel retirado: todos os itens não aplicáveis permitem encerrar sem declarar equipamento conforme',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 const ctx={observationPrefix:'Observação: '};
 vm.runInNewContext(source.slice(source.indexOf(' function routineResult('),source.indexOf(' function updateRoutineFields(')),ctx);
 const items=[{label:'Alimentação',value:'Não se aplica'},{label:'Aterramento',value:'Não se aplica'}];
 const run=(chosen='Corrigido',values=items,access='available',assessment={})=>ctx.routineResult(values,'Painel retirado',access,'Não se aplica',chosen,assessment);
 const fixed=run();assert.equal(fixed.status,'Corrigido');assert.equal(fixed.open,false);assert.equal(fixed.condition,'Não se aplica');assert.match(fixed.problem,/todos os itens marcados como não aplicáveis/);assert.match(fixed.problem,/Painel retirado/);
 assert.equal(run('Sem pendência').status,'Sem pendência');assert.equal(run('Não executado').status,'Pendente');
 assert.equal(run('Corrigido',[...items,{value:'Não verificado'}]).status,'Pendente');assert.equal(run('Corrigido',[...items,{value:'Não conforme'}]).status,'Pendente');
 assert.equal(run('Corrigido',items,'blocked').status,'Pendente');assert.equal(run('Corrigido',[]).status,'Pendente');assert.equal(run('Corrigido',items,'available',{outside:true}).status,'Pendente');assert.equal(run('Corrigido',items,'available',{unassessed:true}).status,'Pendente');
 assert.equal(run('Sem pendência',[...items,{value:'Conforme'}]).status,'Sem pendência');
 assert.match(readFileSync('index.html','utf8'),/<select id="condition">[^]*?<option>Não se aplica<\/option><\/select>/);
});

test('catálogo de áreas compartilhado recebe pastas vazias, preserva fila local e não ressuscita exclusões',()=>{
 const source=readFileSync('history.js','utf8');
 const fn=source.slice(source.indexOf('const VISTORIA_AREA_PENDING_KEY='),source.indexOf('function vistoriaRememberArea('));
 const store=new Map([['areas',JSON.stringify(['BV','BRIT BVFR'])]]),events=[];let refresh=0,n=0;
 const ctx={VISTORIA_AREA_KEY:'areas',localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},vistoriaAreaName:v=>String(v||'').trim(),vistoriaAreaKey:v=>String(v||'').trim().toLowerCase(),crypto:{randomUUID:()=>String(++n)},document:{dispatchEvent:e=>events.push(e)},CustomEvent:class{},historyReady:true,vistoriaRefreshAreaOptions(){refresh++},renderHistory(){},refreshVistoriaCloudStatuses(){}};
 vm.runInNewContext(source.slice(source.indexOf('const VISTORIA_AREA_ALIAS_KEY='),source.indexOf('function vistoriaCanonicalAreaName('))+source.slice(source.indexOf('function vistoriaCanonicalAreaName('),source.indexOf('function vistoriaCanonicalAreaName(')+source.slice(source.indexOf('function vistoriaCanonicalAreaName(')).indexOf('\n}')+2)+'\n'+fn,ctx);
 const snapshot=ctx.vistoriaAreaSyncSnapshot();
 ctx.vistoriaApplySharedAreas([{name:'BV INTS',deleted:false},{name:'BVFR/BVO',deleted:true},{name:'DW INTS',deleted:false}],snapshot);
 assert.deepEqual(JSON.parse(store.get('areas')),['BV INTS','DW INTS']);assert.equal(refresh,1);
 ctx.vistoriaQueueAreaChange('add','LX');const sent=ctx.vistoriaAreaSyncSnapshot();ctx.vistoriaQueueAreaChange('delete','BV');
 ctx.vistoriaApplySharedAreas([{name:'BV INTS',deleted:false},{name:'DW INTS',deleted:false},{name:'LX',deleted:false}],sent);
 assert.deepEqual(JSON.parse(store.get('areas')),['DW INTS','LX']);assert.equal(ctx.vistoriaAreaSyncSnapshot().operations.length,1);assert.equal(ctx.vistoriaAreaSyncSnapshot().operations[0].action,'delete');
 assert.equal(events.length,2);assert.match(source,/vistoriaQueueAreaChange\('add',name\)/);
 const api=readFileSync('api/team.mjs','utf8');assert.match(api,/rpc\/vistoria_sync_areas/);assert.match(api,/if\(member\?\.status!=='approved'\)return reply\(403/);
});

test('cadastro compartilhado de equipamentos mantém alterações explícitas e dados de TAG',()=>{
 const src=readFileSync('field-tools.js','utf8'),api=readFileSync('api/team.mjs','utf8'),cloud=readFileSync('google-drive-sync.js','utf8');
 assert.match(src,/window\.VistoriaEquipmentSync=/);assert.match(src,/await writeCatalog\(row\)/);assert.match(src,/for\(const \{id,\.\.\.row\} of pending\)/);
 assert.match(api,/rpc\/vistoria_sync_equipment/);assert.match(cloud,/action:'sync-equipment'/);
});


test('TAG da OS não equivale a cadastro: abre identificação somente quando ausência é confirmada',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 const normalizeTag=v=>String(v||'').trim().toUpperCase().replace(/\s+/g,' ');
 const ctx={normalizeTag};
 vm.runInNewContext(source.slice(source.indexOf(' function routineRegistrationState('),source.indexOf(' function routineSearchText(')),ctx);
 const known=[{tag:'FL05-MC4530-ML28B',area:'BV',equipment:'Motor'}],current={tag:'FL05-MC4530-ML03C',area:'BV',equipment:''};
 assert.equal(ctx.routineRegistrationState(known,known[0].tag.toLowerCase(),'ready'),'registered');
 assert.equal(ctx.routineRegistrationState(known,current.tag,'ready'),'new');
 assert.equal(ctx.routineRegistrationState(known,current.tag,'loading'),'unknown');
 assert.equal(ctx.routineRegistrationState(known,current.tag,'error'),'unknown');
 assert.equal(ctx.routineRegistrationState(known,'','ready'),'empty');
 assert.equal(ctx.routineSelectedTag(known,current.tag),'');
 assert.equal(ctx.routineSelectedTag(known,known[0].tag),known[0].tag);
 assert.equal(ctx.routineSelectedTag(known,''),'');
 assert.match(source,/if\(!tagMenuOpen\)routineTagSearch\.value=selectedTag/);
 assert.match(source,/available=routineCatalog/);
 const fields={tag:{value:current.tag},area:{value:'BV'},equipment:{value:''}};
 const flow={normalizeTag,routine:true,weeklyCatalogTag:current.tag,routineCatalog:known,catalogState:'loading',routineManual:false,$:id=>fields[id],profileSelect:{value:'Geral'},checklistValues:()=>[],setRoutineProfile(){},inferRoutineProfile(){return 'Geral'},drawRoutine(){},fillScaleFromTag(){},updateRoutineFields(){},showRoutineUI(){},save(){}};
 vm.runInNewContext(source.slice(source.indexOf(' function applyWeeklyRegisteredTag('),source.indexOf(' function drawRoutine(')),flow);
 flow.applyWeeklyRegisteredTag();assert.equal(flow.routineManual,false);
 flow.catalogState='ready';flow.applyWeeklyRegisteredTag();assert.equal(flow.routineManual,true);
 flow.routineCatalog=[...known,{...current,equipment:'Motor'}];flow.applyWeeklyRegisteredTag();assert.equal(flow.routineManual,false);assert.equal(fields.equipment.value,'Motor');
});


test('seletor de vistorias existentes fica oculto apenas no relatório aberto pelo apontamento',()=>{
 const source=readFileSync('edit-saved.js','utf8'),history=readFileSync('history.js','utf8');
 const predicate=source.slice(source.indexOf(' function isWeeklyReport('),source.indexOf(' function refreshPicker('));
 const ctx={};vm.runInNewContext(predicate,ctx);
 assert.equal(ctx.isWeeklyReport({reportId:'a'},'a'),true);
 assert.equal(ctx.isWeeklyReport({reportId:'a',existing:true},'a'),true);
 assert.equal(ctx.isWeeklyReport({reportId:'a'},'b'),false);
 assert.equal(ctx.isWeeklyReport(null,'a'),false);
 assert.equal(ctx.isWeeklyReport({reportId:null},null),false);
 assert.match(source,/if\(isWeeklyReport\(weeklyVistoriaReturn,activeReportId\)&&entryMode==='form'\)\{\s*picker.hidden=true/);
 assert.match(history,/window\.VistoriaRefreshSavedPointPicker\?\.\(\)/);
});


test('Filtros ficam recolhidos no início e situação permanece dentro do grupo',()=>{
 const layout=readFileSync('layout.js','utf8'),cloud=readFileSync('google-drive-sync.js','utf8');
 assert.match(layout,/filters\.append\(filterGroup\);filters\.open=false/);
 assert.match(layout,/if\(view==='home'&&home\.hidden\)filters\.open=false/);
 assert.match(cloud,/filterDetails\.open=false/);
 assert.match(cloud,/finalFilter\.append\(showFinalized\);controls\.append\(finalFilter\)/);
});


test('rotina mantém layout original e reduz somente espaçamento dos textos',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.match(source,/#routinePanel>h3:first-child\{margin:0;line-height:1\.3\}/);
 assert.match(source,/#routinePanel>h3:first-child\+p\.muted\{margin:0;line-height:1\.4\}/);
 assert.match(source,/Basta selecionar a TAG para iniciar a vistoria/);
 assert.doesNotMatch(source,/syncRoutinePhotoPosition/);
});


test('rascunhos sem pontos são separados sem retirar registros compartilhados ou histórico de exclusões',()=>{
 const source=readFileSync('history.js','utf8');
 const block=source.slice(source.indexOf('function vistoriaLocalDraft('),source.indexOf('function vistoriaReportStatus('));
 const classify=new Function('window',block+';return vistoriaLocalDraft;')({VistoriaTeamTrash:{known:id=>id==='shared'}});
 assert.equal(classify({id:'local',document:{records:[],pending:{photos:['foto']}}}),true);
 assert.equal(classify({id:'shared',document:{records:[]}}),false);
 assert.equal(classify({id:'local',document:{records:[],deletedPoints:[{id:'p'}]}}),false);
 assert.equal(classify({id:'local',document:{records:[{}]}}),false);
 assert.match(source,/rows\.filter\(vistoriaLocalDraft\)/);
 assert.match(source,/data-local-drafts/);
 assert.match(source,/Descartar rascunho/);
 assert.match(readFileSync('google-drive-sync.js','utf8'),/card\.dataset\.localDraft==='true'/);
});


test('início retoma somente uma vistoria com rascunho real, inclusive fotos ou ponto em edição',()=>{
 const src=readFileSync('layout.js','utf8');
 const eligible=new Function(src.slice(src.indexOf(' function homeDraftEligible('),src.indexOf(' function updateHomeDraft('))+';return homeDraftEligible;')();
 assert.equal(eligible(null),false);
 assert.equal(eligible({meta:{number:'RV-2026-ABC'},records:[],pending:{fields:{}}}),false);
 assert.equal(eligible({meta:{finalizedAt:'2026-12-04'},records:[],pending:{fields:{tag:'A'}}}),false);
 assert.equal(eligible({meta:{workOrder:'000123'},records:[],pending:{fields:{}}}),true);
 assert.equal(eligible({meta:{},records:[{}],pending:{editing:0,fields:{}}}),true);
 assert.equal(eligible({meta:{},records:[{}],pending:{editing:null,fields:{},photos:[{}]}}),true);
 assert.equal(eligible({meta:{},records:[{}],pending:{editing:null,fields:{},photos:[]}}),false);
 assert.match(src,/id="continueReport" class="home-continue" hidden/);
 assert.match(src,/24\*60\*60\*1000/);
 assert.match(src,/quickHours'\)\.onclick=\(\)=>show\('weekly',true\)/);
});
test('conclusão por área usa pontos e mantém áreas novas sem percentual inventado',()=>{
 const src=readFileSync('history.js','utf8');
 const calc=new Function('vistoriaAreaKey','vistoriaReportArea','vistoriaLocalDraft','vistoriaPointClosed',src.slice(src.indexOf('function vistoriaAreaCompletion('),src.indexOf('function vistoriaGroupRows('))+';return {stats:vistoriaAreaCompletion,html:vistoriaAreaCompletionHtml};')(x=>String(x||'').toLowerCase(),d=>d.meta.reportArea,r=>!r.document.records.length,p=>['Corrigido','Sem pendência'].includes(p.status));
 const row=(a,...states)=>({document:{meta:{reportArea:a},records:states.map(status=>({status}))}});
 const data=[row('BV','Corrigido','Pendente'),row('BV','Sem pendência'),row('DW','Em acompanhamento'),row('NOVA')];
 const before=JSON.stringify(data);
 assert.deepEqual(calc.stats(data,'bv'),{total:3,done:2,rate:67});
 assert.deepEqual(calc.stats(data,'dw'),{total:1,done:0,rate:0});
 assert.deepEqual(calc.stats(data,'nova'),{total:0,done:0,rate:null});
 assert.match(calc.html(data,'bv'),/max="3" value="2"/);
 assert.doesNotMatch(calc.html(data,'nova'),/<progress/);
 assert.equal(JSON.stringify(data),before);
});
test('gráfico geral pondera todos os pontos e não médias de áreas',()=>{
 const src=readFileSync('management-tools.js','utf8');
 const stats=new Function(src.slice(src.indexOf('function homeIndicatorStats('),src.indexOf('function update()'))+';return homeIndicatorStats;')();
 assert.deepEqual(stats([]),{total:0,done:0,rate:null});
 assert.deepEqual(stats(['Corrigido','Sem pendência','Pendente','Em acompanhamento','Outro'].map(status=>({p:{status}}))),{total:5,done:2,rate:40});
 assert.match(src,/ring\.setAttribute\('aria-label'/);
});
test('filtros rápidos usam situação existente sem modificar registros',()=>{
 const src=readFileSync('layout.js','utf8'),css=readFileSync('layout.css','utf8');
 assert.match(src,/vistoriaSetSituation\(situation\.value,situation\)/);
 assert.match(src,/situation\.dataset\.vistoriaSituation='1'/);
 assert.match(src,/situation\.value=current/);
 assert.match(src,/modeControl\.onclick=.*home-compact-mode/);
 assert.match(src,/vistoriaAreaOpen\.set\(key,false\)/);
 assert.match(src,/\.home-situation-picker select/);
});


test('checklist compacto conta os quatro estados sem modificar respostas, inclusive N/A',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 const stats=new Function(source.slice(source.indexOf(' function routineVisualStats('),source.indexOf(' let routineViewFilter='))+';return routineVisualStats;')();
 const rows=['Conforme','Não conforme','Não se aplica','Não verificado'].map(value=>({value}));
 const original=JSON.stringify(rows);
 const result=stats(rows);
 assert.equal(result.total,4);assert.equal(result.answered,3);assert.equal(result.percent,75);assert.equal(result.next,3);
 assert.equal(result.counts['Não conforme'],1);
 assert.equal(stats([{value:'Não se aplica'}]).percent,100);
 assert.equal(stats([{value:'Não se aplica'}]).next,-1);
 assert.equal(stats([]).answered,0);
 assert.equal(JSON.stringify(rows),original);
});
test('checklist compacto inclui balanças e mantém quatro respostas',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/const compact=access\.value!=='blocked'/);
 assert.match(source,/const compact=true;/);
 assert.match(source,/routineScaleFields'\)\.hidden=!profileSelect\.value\.startsWith\('Balança'\)/);
 assert.match(source,/routineProgress\.hidden=!compact/);
 assert.match(source,/for\(const v of \['Conforme','Não conforme','Não se aplica','Não verificado'\]\)/);
 assert.match(source,/else label\.append\(input,document\.createTextNode\(v\)\)/);
 assert.match(source,/updateRoutineFields\(\);save\(\);if\(compact\)paintRoutineProgress\(\)/);
 assert.match(source,/row\?\.scrollIntoView/);
 assert.match(source,/data-routine-compact="true"\]>\.quick-save-row\{position:sticky/);
});


test('central de relatório agrupa pela área geral e preserva pontos de áreas novas ou sem cadastro',()=>{
 const source=readFileSync('workflow.js','utf8');
 const history=readFileSync('history.js','utf8'),ctx={localStorage:{getItem:()=>null}};
 vm.runInNewContext(history.slice(history.indexOf('function vistoriaAreaName('),history.indexOf('function vistoriaReportArea(')),ctx);
 const group=new Function('vistoriaCanonicalAreaName',source.slice(source.indexOf(' function reportAreaGroups('),source.indexOf(' function setReportTab('))+';return reportAreaGroups;')(ctx.vistoriaCanonicalAreaName);
 const rows=[{key:'a',r:{area:'Flotação'},doc:{meta:{reportArea:'BV'}}},{key:'b',r:{area:'DW'},doc:{meta:{}}},{key:'c',r:{},doc:{meta:{}}},{key:'d',r:{area:'Nova área'},doc:{meta:{}}},{key:'e',r:{area:'BRIT BVFR'},doc:{meta:{}}},{key:'f',r:{area:'BRIT/BVO'},doc:{meta:{}}},{key:'g',r:{area:'BVFR INST'},doc:{meta:{}}},{key:'h',r:{area:'DW ELÉTRICA'},doc:{meta:{}}}];
 const original=JSON.stringify(rows);
 const groups=new Map(group(rows));
 assert.equal(groups.get('BV INTS')[0].key,'a');assert.equal(groups.get('DW INTS')[0].key,'b');assert.deepEqual(groups.get('BVFR/BVO').map(r=>r.key),['e','f']);assert.equal(groups.get('BVFR INST')[0].key,'g');assert.equal(groups.get('DW ELÉTRICA')[0].key,'h');assert.equal(groups.get('Sem área')[0].key,'c');assert.equal(groups.get('Nova área')[0].key,'d');assert.equal(JSON.stringify(rows),original);
 const screenshotAreas=[['BRIT BVFR',1],['BRIT/BVO',6],['BV',23],['BV INTS',7],['BVFR INST',4],['BVO',3],['C210',2],['DW',5],['DW ELÉTRICA',1]];
 const screenshotRows=screenshotAreas.flatMap(([name,n])=>Array.from({length:n},(_,i)=>({key:name+'-'+i,r:{area:name},doc:{meta:{}}})));
 const consolidated=new Map(group(screenshotRows));
 assert.deepEqual(Object.fromEntries([...consolidated].map(([name,points])=>[name,points.length])),{'BV INTS':30,'BVFR INST':4,'BVFR/BVO':12,'DW ELÉTRICA':1,'DW INTS':5});assert.equal([...consolidated.values()].flat().length,52);
});
test('filtrar situação mantém seleção e exportador original da central de relatórios',()=>{
 const source=readFileSync('workflow.js','utf8');
 const selectedPoints=new Set(['a','b']);
 let filtered=0;
 const ctx={initialSelectionPending:true,selectedPoints,filterReport:()=>filtered++};
 vm.runInNewContext(source.slice(source.indexOf(' function applyScopeOrStatus('),source.indexOf(" $('reportStatusFilter').onchange=applyScopeOrStatus"))+';applyScopeOrStatus();',ctx);
 assert.equal(filtered,1);assert.equal(selectedPoints.size,2);assert.equal(ctx.initialSelectionPending,false);
 assert.match(source,/const available=new Set\(rows\.map\(row=>row\.key\)\)/);
 assert.match(source,/exportReportDocuments\(snapshots,\[\],\{preview:true\}\)/);
 assert.match(source,/toolsPanel\.append\(exec,extras\)/);
 assert.match(source,/reportInlineReady=true;setReportTab\('points'\)/);
 assert.doesNotThrow(()=>new vm.Script(source));
});


test('nuvem distingue confirmação recente, pendências e ausência de diagnóstico sem alterar membros',()=>{
 const source=readFileSync('google-drive-sync.js','utf8');
 const present=new Function(source.slice(source.indexOf('  function cloudTeamPresentation('),source.indexOf('  function paintCloudActivity('))+';return cloudTeamPresentation;')();
 const members=[{name:'A',state:'confirmed'},{name:'B',state:'stale'},{name:'C',state:'pending'},{name:'D',state:'invited'},{name:'E',state:'unconfirmed'},{name:'F',state:'unknown'}];
 const original=JSON.stringify(members),result=present(members);
 assert.equal(result.counts.confirmed,1);assert.equal(result.counts.pending,1);assert.equal(result.counts.stale,1);assert.equal(result.counts.invited,1);assert.equal(result.counts.unconfirmed,2);assert.equal(result.ordered[0].state,'pending');assert.equal(JSON.stringify(members),original);
 assert.equal(present([]).counts.confirmed,0);
});
test('abas da nuvem mantêm controles originais e atividade deriva do histórico real',()=>{
 const source=readFileSync('google-drive-sync.js','utf8'),css=readFileSync('layout.css','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/validToken\(\)\?readSyncJournal\(\)\.slice\(0,3\):\[\]/);
 assert.match(source,/attention\.hidden=!alert\|\|!online\|\|!connected/);
 assert.match(source,/root\.dataset\.cloudTab=tab/);
 assert.match(source,/captureCloudReportDisclosures\(target\)/);
 assert.match(source,/frontTeamOutcome\?\.team/);
 assert.match(css,/data-cloud-tab="tools"/);
 assert.match(css,/data-cloud-tab="reports"/);
});

test('cabeçalho de apontamento usa HH da planilha sem inventar valores individuais',()=>{
 const source=readFileSync('weekly-v2-ui.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 const parse=new Function(source.slice(source.indexOf(' function wdHeaderParseHH('),source.indexOf(' function wdHeaderScope('))+';return wdHeaderParseHH;')();
 assert.equal(parse('168:00'),10080);assert.equal(parse('2:30:00'),150);assert.equal(parse('1,5'),90);assert.equal(parse('0:00'),0);assert.equal(parse(''),null);assert.equal(parse('—'),null);assert.equal(parse('1:99'),null);
 const paint=source.slice(source.indexOf(' function wdPaintHeader('),source.indexOf(" $('wdHeaderDays').addEventListener"));
 const currentExpr=paint.match(/,current=([^;]+);/)[1];
 const current=new Function('mode','direct','loadedWeek','w','period','return '+currentExpr);
 const week='2026-12-07',other='2026-12-14';
 assert.equal(current('live',{},week,week,{week}),true);
 assert.equal(current('live',{},week,week,{week:other}),false);
 assert.equal(current('live',{},other,week,{week}),false);
 assert.equal(current('live',{},week,week,{week,archive_missing:true}),false);
 assert.match(paint,/metrics\[0\]\?\.value/);assert.match(paint,/metrics\[3\]\?\.value/);
 const summary=new Function(source.slice(source.indexOf(' function wdHeaderSummary('),source.indexOf(' function wdPaintHeader('))+';return wdHeaderSummary;')();
 const entry=(os,day,minutes)=>({os,day,technicians:[{name:'A',minutes},{name:'B',minutes:600}]});
 const groups=[{planned:true,items:[entry('1','SEGUNDA',120),entry('1','TERÇA',60)]},{planned:false,items:[entry('2','SEGUNDA',30),entry('3','TERÇA',0)]}];
 assert.deepEqual(summary(groups,'A',''),{planned:180,corrective:30,total:210,orders:2});
 assert.deepEqual(summary(groups,'A','TERÇA'),{planned:60,corrective:0,total:60,orders:1});
 assert.match(source,/activePanel==='direct'&&wdTab==='activities'/);
 assert.match(source,/\$\('wdDay'\)\.value=b\.dataset\.wdHeaderDay;renderDirectRows\(\)/);
 assert.match(source,/directForm\(x,false\)/);
});

test('visual dos indicadores mantém controles e cálculo reais',()=>{
 const src=readFileSync('management-tools.js','utf8'),css=readFileSync('layout.css','utf8');
 assert.match(src,/indicatorIcon\(tone\)/);
 assert.match(src,/csv\.onclick=/);
 assert.match(src,/filter\.onchange=update/);
 assert.match(src,/const data=rows\(\)/);
 assert.match(css,/#view-home \.maintenance-indicators \.indicator-export/);
 assert.match(css,/@media\(max-width:370px\)/);
});

test('evolução mostra somente medições válidas registradas, sem inventar histórico',()=>{
 const src=readFileSync('management-tools.js','utf8');
 const series=new Function(src.slice(src.indexOf('function indicatorTrendSeries('),src.indexOf('function indicatorRecentRows('))+';return indicatorTrendSeries;')();
 assert.deepEqual(series([], '2026-12-05',81),[{day:'2026-12-05',rate:81}]);
 assert.deepEqual(series([{day:'2026-12-04',rate:70},{day:'2026-12-05',rate:80},{day:'2026-12-06',rate:90},{day:'bad',rate:0}], '2026-12-05',81),[{day:'2026-12-04',rate:70},{day:'2026-12-05',rate:81}]);
 assert.deepEqual(series([], '2026-12-05',null),[]);
 assert.match(src,/indicatorRecentRows\(historyItems,filter\.value\)/);
});

test('histórico compacto mantém os comandos originais e unifica situação',()=>{
 const src=readFileSync('layout.js','utf8'),pdf=readFileSync('pdf-import.js','utf8'),html=readFileSync('index.html','utf8');
 assert.doesNotThrow(()=>new vm.Script(src));
 assert.doesNotThrow(()=>new vm.Script(pdf));
 assert.match(src,/documentsActions\.append\(\$\('pdfAll'\),\$\('backupAll'\)\)/);
 assert.match(src,/\$\('newReport'\)\.hidden=true/);
 assert.match(readFileSync('edit-saved.js','utf8'),/\$\('newReport'\)\.click\(\)/);
 assert.match(src,/\$\('filterStatus'\)\.closest\('label'\)\.hidden=true/);
 assert.match(src,/vistoriaSetSituation\(situation\.value,situation\)/);
 assert.match(src,/\$\('quickSave'\)\.onclick=\(\)=>\$\('saveReport'\)\.click\(\)/);
 assert.match(pdf,/if\(documentHost\)documentHost\.append\(label\)/);
 assert.match(pdf,/Como funciona a importação/);
 assert.equal((html.match(/id="newReport"/g)||[]).length,1);
});

test('evolução usa revisões reais, área histórica e não calcula dias incompletos',()=>{
 const src=readFileSync('api/team-reports.mjs','utf8'),ui=readFileSync('management-tools.js','utf8');
 const f=new Function(src.slice(src.indexOf('const trendAreaName='),src.indexOf('const trendRevisionCache=')).replaceAll('export function','function')+';return {trendReportCounts,trendDayPlans,trendAggregate};')();
 const counts=new Map([['v1',f.trendReportCounts({meta:{reportArea:'BV'},records:[{status:'Pendente'},{status:'Corrigido'}]})],['v2',f.trendReportCounts({meta:{reportArea:'DW'},records:[{status:'Corrigido'},{status:'Sem pendência'}]})]]);
 const plans=f.trendDayPlans([{report_id:'r',drive_file_id:'v2'}],[{report_id:'r',revision:1,action:'create',occurred_at:'2026-12-04T10:00:00Z',drive_file_id:'v1'}],['2026-12-04','2026-12-05']);
 assert.equal(f.trendAggregate(plans[0],counts).scopes[0].rate,50);
 assert.equal(f.trendAggregate(plans[1],counts).scopes[0].rate,100);
 assert.equal(f.trendAggregate(plans[0],counts).scopes[1].scope,'area:bv');
 assert.equal(f.trendAggregate({day:'2026-12-04',entries:['v1',null]},counts).scopes[0].rate,null);
 assert.match(ui,/last>first\?30\+282\*/);
 assert.doesNotMatch(ui,/series\.length<2/);
 assert.match(src,/if\(!m\)return reply\(403/);
});

test('cabeçalho e navegação mantêm o tema roxo em todas as abas',()=>{
 const css=readFileSync('layout.css','utf8'),html=readFileSync('index.html','utf8'),src=readFileSync('layout.js','utf8');
 assert.match(html,/<body><header>/);
 assert.match(src,/header\.after\(nav\)/);
 assert.match(css,/body>header\{background:linear-gradient\(115deg,#251043/);
 assert.match(css,/body>header \.brand h1,body>header \.brand small\{color:#fff\}/);
 assert.match(html,/header \.brand h1\{color:#fff\}/);
 assert.doesNotMatch(html,/header \.brand h1\{color:#073955\}/);
 assert.match(css,/body>\.app-nav\{background:linear-gradient\(120deg,#251043/);
 assert.match(css,/body>\.app-nav button\.active\{color:#fff/);
 assert.doesNotMatch(css,/body:has\(#view-home:not\(\[hidden\]\)\)\s+(?:header|\.app-nav)/);
});

test('histórico da equipe é consultado após conexão sem depender de syncTeam e informa falhas',()=>{
 const ui=readFileSync('management-tools.js','utf8'),cloud=readFileSync('google-drive-sync.js','utf8'),api=readFileSync('api/team-reports.mjs','utf8');
 assert.match(cloud,/canReadIndicatorTrend:\(\)=>validToken\(\)/);
 assert.match(cloud,/async function teamIndicatorTrend\(\)\{[\s\S]*?await ensureGoogleSession\(\)/);
 assert.match(ui,/document\.addEventListener\('vistoria-google-status'/);
 assert.doesNotMatch(ui,/Atualizar histórico da equipe/);
 assert.match(ui,/Nova tentativa automática/);
 assert.match(ui,/window\.addEventListener\('online',\(\)=>\{trendNextAt=0/);
 assert.match(ui,/document\.addEventListener\('visibilitychange'/);
 assert.match(ui,/trendNextAt=Date\.now\(\)\+\(complete\?60000:indicatorTrendRetryDelay\(trendFailures\)\)/);
 const retry=new Function(ui.slice(ui.indexOf('function indicatorTrendRetryDelay('),ui.indexOf('function refreshSharedTrend('))+';return indicatorTrendRetryDelay;')();
 assert.deepEqual([1,2,3,4,5,20].map(retry),[15000,30000,60000,120000,120000,120000]);
 assert.match(ui,/trendFailure=e\?\.message/);
 assert.match(api,/if\(!m\)return reply\(403/);
 assert.match(api,/await load\(ids\[0\]\)/);
});

test('últimas vistorias abre a revisão salva pelo identificador, independente dos filtros',async()=>{
 const ui=readFileSync('management-tools.js','utf8'),history=readFileSync('history.js','utf8'),css=readFileSync('layout.css','utf8');
 assert.match(ui,/const item=el\('button'\);item\.type='button';item\.className='indicator-recent-row'/);
 assert.match(ui,/item\.onclick=\(\)=>void openSavedReportReview\(row\.id\)/);
 assert.match(ui,/item\.dataset\.reportId=row\.id/);
 assert.match(history,/if\(button\)void openSavedReportReview\(button\.dataset\.reviewReport\)/);
 assert.match(css,/\.indicator-recent-row:focus-visible/);
 const events=[],row={id:'saved-1',document:{records:[{}]}};
 const getOpen=new Function('guarded','persistCurrent','requestResult','db','reset','fill','document','CustomEvent','notify','events','row', 'let activeReportId=null;let records=[];'+history.slice(history.indexOf('function openSavedReportReview('),history.indexOf("$('historyList').addEventListener('click',e=>{",history.indexOf('function openSavedReportReview(')))+';return {openSavedReportReview,getActive:()=>activeReportId};');
 const dbMock={transaction:()=>({objectStore:()=>({get:id=>{events.push('get:'+id);return id===row.id?row:null;}})})};
 const opener=getOpen(async f=>f(),async()=>events.push('persist'),async v=>v,dbMock,()=>events.push('reset'),()=>events.push('fill'),{dispatchEvent:()=>events.push('event'),querySelector:()=>({click:()=>events.push('navigate')})},class {},()=>{},events,row);
 await opener.openSavedReportReview(row.id);
 assert.equal(opener.getActive(),row.id);
 assert.deepEqual(events,['persist','get:saved-1','reset','fill','persist','event','navigate']);
 await assert.rejects(()=>opener.openSavedReportReview('missing'),/não encontrada/);
 assert.equal(opener.getActive(),row.id);
});

test('sinal de internet permanece no cabeçalho global e reage à conexão e à fila local',()=>{
 const js=readFileSync('layout.js','utf8'),css=readFileSync('layout.css','utf8');
 assert.match(js,/id="connectionBadge"/);assert.match(js,/addEventListener\('online',connection\)/);assert.match(js,/addEventListener\('offline',connection\)/);assert.match(js,/addEventListener\('vistoria-weekly-offline',connection\)/);assert.match(css,/body>header \.connection\.offline/);
});

test('today completion matches actual device counts while prior cloud observations are preserved',()=>{
 const src=readFileSync('management-tools.js','utf8');
 const current=new Function(src.slice(src.indexOf('function indicatorCurrentSeries('),src.indexOf('function indicatorRecentRows('))+';return indicatorCurrentSeries;')();
 const days=[{day:'2026-12-05',missing:0,scopes:[{scope:'all',total:41,done:34,rate:83},{scope:'area:bv',total:23,done:20,rate:87}]},{day:'2026-12-06',missing:0,scopes:[{scope:'all',total:41,done:34,rate:83},{scope:'area:bv',total:23,done:20,rate:87}]}];
 const before=JSON.stringify(days);
 const all=current(days,'all','2026-12-06',{total:42,done:34,rate:81});
 assert.equal(all.confirmed,false);assert.equal(all.source[0].rate,83);assert.equal(all.source.at(-1).rate,81);assert.equal(all.source.at(-1).local,true);
 const bv=current(days,'area:bv','2026-12-06',{total:24,done:20,rate:83});
 assert.equal(bv.source.at(-1).rate,83);assert.equal(bv.cloud.rate,87);
 const match=current(days,'all','2026-12-06',{total:41,done:34,rate:83});assert.equal(match.confirmed,true);assert.equal(match.source.at(-1).local,false);
 const empty=current(days,'area:bv','2026-12-06',{total:0,done:0,rate:null});assert.equal(empty.source.at(-1).rate,null);
 assert.equal(JSON.stringify(days),before);
});

test('layout keeps five navigation items and action docks within the viewport',()=>{
 const js=readFileSync('layout.js','utf8'),css=readFileSync('layout.css','utf8'),cloud=readFileSync('google-drive-sync.js','utf8');
 assert.match(js,/getBoundingClientRect\(\)\.height/);
 assert.match(js,/setProperty\('--report-nav-height',height\+'px'\)/);
 assert.match(js,/new ResizeObserver\(measureAppNavigation\)\.observe\(nav\)/);
 assert.match(css,/body>\.app-nav button\{flex:1 1 0;min-width:0;padding-inline:2px\}/);
 assert.match(css,/padding-bottom:calc\(var\(--report-nav-height,88px\) \+ 12px\)/);
 assert.match(cloud,/var\(--vn-header-height,100px\) \+ var\(--report-nav-height,68px\)/);
 assert.match(css,/@media screen and \(max-height:480px\)\{\s*body>header,body>\.app-nav\{position:static!important/);
 assert.match(css,/#view-weekly #wdForm \.wd-time-fields\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);
});


test('corretiva compacta preserva ações e evita rodapé sobreposto',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 for(const id of ['correctiveTagResults','correctiveGroup','correctiveProfile','deleteEditingPoint','wizardQuickMode','wizardGuidedMode'])assert.ok(source.includes(id));
 assert.match(source,/corrective-qr-button/);
 assert.match(source,/measureInspectionHeader/);
 assert.match(source,/quick-save-row\{position:static;bottom:auto/);
 assert.match(source,/saveHint\.hidden=routine\|\|!quickMode/);
});


test('troca de tipo confirma uma única vez, nunca ao restaurar ou inicializar',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(source));
 const policy=source.slice(source.indexOf(' function inspectionModeConfirmation('),source.indexOf(' function switchInspectionMode('));
 const ctx=vm.createContext({});vm.runInContext(policy,ctx);
 for(const [next,current,hasChecklistData,expected] of [[true,false,true,true],[true,false,false,false],[true,true,true,false],[false,true,true,true],[false,true,false,false],[false,false,true,false]])assert.equal(Boolean(ctx.inspectionModeConfirmation(next,current,hasChecklistData)),expected);
 assert.match(source,/hasMarks\|\|hasRoutineMeasurements/);
 assert.doesNotMatch(source,/if\(!\$\('tag'\)\.value\)routineObservation\.value=/);
 const guard=source.slice(source.indexOf(' function switchInspectionMode('),source.indexOf('  const oldProblem=',source.indexOf(' function switchInspectionMode(')));
 assert.equal((guard.match(/\bconfirm\(/g)||[]).length,1);
 assert.match(guard,/if\(!restore&&!initialize\)/);
 const weekly=source.slice(source.indexOf('window.VistoriaSetWeeklyInspectionMode='),source.indexOf("$('routineMode').onclick="));
 assert.match(weekly,/if\(editing!==null\)return;/);
 assert.match(weekly,/switchInspectionMode\(true,\{initialize:true\}\)/);
 assert.match(source,/if\(event.isTrusted\)switchInspectionMode\(true\)/);
 assert.match(source,/if\(event.isTrusted\)switchInspectionMode\(false\)/);
});


test('OS do ponto fica recolhida se igual à geral e não altera valores antigos',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 const snippet=source.slice(source.indexOf(' function refreshPointOs(){'),source.indexOf(' pointOsToggle.addEventListener'));
 const general={value:'000123'},pointOs={value:'000123'};
 let hidden=null;
 const pointOsLabel={classList:{toggle:(name,value)=>{hidden=value}}};
 const pointOsToggle={hidden:false,setAttribute(){}};
 const ctx={pointOs,pointOsLabel,pointOsToggle,activeReportId:'R1',editing:null,pointOsManual:false,pointOsContext:'',$:()=>general};
 vm.createContext(ctx);vm.runInContext(snippet,ctx);
 ctx.refreshPointOs();assert.equal(hidden,true);assert.equal(pointOsToggle.hidden,true);
 pointOs.value='000456';ctx.refreshPointOs();assert.equal(hidden,false);assert.equal(pointOs.value,'000456');
 pointOs.value='';ctx.refreshPointOs();assert.equal(hidden,true);
 ctx.pointOsManual=true;ctx.refreshPointOs();assert.equal(hidden,true);
 ctx.activeReportId='R2';ctx.refreshPointOs();assert.equal(hidden,true);
});

test('setor da vistoria mantém opções de instrumentação e elétrica e preferências por técnico',()=>{const s=readFileSync('form-wizard.js','utf8');assert.ok(s.includes("sectorChoices=['Instrumentação e Automação','Elétrica']"));assert.ok(s.includes("'vistoria.sector.'+subject"));assert.ok(s.includes("reportToggle.hidden=true"));assert.ok(s.includes("if(reportExtra)reportExtra.hidden=true"));assert.ok(s.includes("$('conclusion').closest('label').before(objectiveLabel)"));});


test('catálogo do setor separa famílias e mantém opções compartilhadas',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 const start=source.indexOf(' const routineGroups='),end=source.indexOf(' for(const [group,base,profiles,extra=[]]',start);
 const groups=new Function(source.slice(start,end)+';return sectorGroups;')();
 const e=groups('Elétrica').map(row=>row[0]),i=groups('Instrumentação e Automação').map(row=>row[0]);
 assert.ok(e.includes('Motores elétricos'));assert.ok(e.includes('Proteção e manobra'));assert.ok(e.includes('Grandezas elétricas / Energia'));
 assert.ok(!e.includes('Vazão'));assert.ok(i.includes('Vazão'));assert.ok(i.includes('Peso / Massa'));assert.ok(!i.includes('Motores elétricos'));
});
test('TAG unificada e área herdada não removem os campos de persistência',()=>{
 const s=readFileSync('form-wizard.js','utf8');
 assert.ok(s.includes("tag.placeholder='Buscar ou digitar nova TAG'"));
 assert.ok(s.includes("tag.addEventListener('input',search)"));
 assert.ok(s.includes("pointOsToggle.hidden=true"));
 assert.ok(s.includes("compact-point-area-hidden"));
 assert.ok(s.includes("vistoriaCanonicalAreaName(value)"));
});


test('editor apresenta nova vistoria e edição antes da identificação e preserva abertura pelo apontamento',()=>{
 const edit=readFileSync('edit-saved.js','utf8'),wizard=readFileSync('form-wizard.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(edit));assert.doesNotThrow(()=>new vm.Script(wizard));
 assert.ok(edit.includes('identification.before(entry)'));
 assert.ok(edit.includes("create.textContent='+ Nova vistoria'"));
 assert.ok(edit.includes("edit.textContent='Editar existente'"));
 assert.ok(edit.includes("picker.hidden=!pickerExpanded"));
 assert.ok(edit.includes("editor.dataset.inspectionEntry=mode"));
 assert.ok(edit.includes("data-inspection-entry='choose'"));
 assert.ok(edit.includes("data-inspection-entry='search'"));
 const layout=readFileSync('layout.js','utf8');assert.ok(layout.includes("show('editor',true,'choose')"));
 assert.ok(edit.includes("picker.hidden=true;entry.hidden=true"));
 assert.ok(wizard.includes("identification.before(typeSection)"));
 assert.ok(wizard.includes("02 / IDENTIFICAÇÃO DO RELATÓRIO"));
});

 test('escolha explícita não cria rascunho antes do clique e abertura direta mantém formulário',()=>{const edit=readFileSync('edit-saved.js','utf8'),layout=readFileSync('layout.js','utf8'),history=readFileSync('history.js','utf8');assert.ok(layout.includes("show('editor',true,'choose')"));assert.ok(edit.includes("window.VistoriaInspectionEntry={choose:()=>setEntryMode('choose'),show:()=>setEntryMode('form')}"));assert.ok(edit.includes("entryMode==='search'?'choose':'search'"));assert.ok(history.includes("window.VistoriaInspectionEntry?.show();"));assert.ok(layout.includes("entryMode='form'"));});


test('cancelar ou descartar ponto recolhe formulário sem excluir pontos salvos',()=>{
 const source=readFileSync('point-actions.js','utf8');
 const start=source.indexOf(' function retractAfterCancel(){'),end=source.indexOf(" const cancel=$('cancel')",start);
 let chosen=0,scroll=0;const context={weeklyVistoriaReturn:null,activeReportId:'A',window:{VistoriaInspectionEntry:{choose:()=>chosen++},scrollTo:()=>scroll++},$:()=>({scrollIntoView(){}})};
 vm.runInNewContext(source.slice(start,end)+';retractAfterCancel()',context);assert.equal(chosen,1);assert.equal(scroll,1);
 context.weeklyVistoriaReturn={reportId:'A'};vm.runInNewContext(source.slice(start,end)+';retractAfterCancel()',context);assert.equal(chosen,1);
 assert.match(source,/originalCancel\?\.call\(this,event\);\s*retractAfterCancel\(\)/);
 assert.match(source,/reset\(\);render\(\);save\(\);retractAfterCancel\(\)/);
});

test('healthz usa função existente e recusa métodos de escrita',async()=>{
 const config=JSON.parse(readFileSync('vercel.json','utf8'));
 const route=config.routes.find(r=>r.src==='/healthz');
 assert.equal(route.dest,'/api/team-events.mjs?availability=1');
 assert.equal(config.builds.filter(b=>b.use==='@vercel/node').length,12);
 const {default:handler}=await import('./api/team-events.mjs');
 const response={headers:{},setHeader(k,v){this.headers[k]=v;},status(v){this.code=v;return this;},json(v){this.body=v;return this;}};
 await handler({method:'POST',query:{availability:'1'}},response);
 assert.equal(response.code,405);
 assert.deepEqual(response.body,{ok:false});
 assert.equal(response.headers['Cache-Control'],'no-store');
});


test('indicador não confunde consulta inconclusiva com servidor offline',()=>{
 const source=readFileSync('layout.js','utf8');
 const start=source.indexOf(' function paintServers(){'),end=source.indexOf('\n paintServers();',start);
 assert.ok(start>=0&&end>start);
 const context={navigator:{onLine:true},names:{render:'Render',vercel:'Vercel'},native:'render',statuses:{},activeServer:null,serverChecked:true,checkingServer:false,serverCloudOverview:null,label:{},dot:{style:{}},serverBadge:{setAttribute(){}}};
 const paint=vm.runInNewContext(source.slice(start,end)+'\npaintServers',context);
 paint();assert.equal(context.label.textContent,'Não confirmado');
 context.checkingServer=true;paint();assert.equal(context.label.textContent,'Verificando');
 context.checkingServer=false;context.statuses.render=false;paint();assert.equal(context.label.textContent,'Indisponível');
 context.statuses.render=true;context.activeServer='render';paint();assert.equal(context.label.textContent,'Render');
 context.navigator.onLine=false;paint();assert.equal(context.label.textContent,'Sem internet');
});


test('Balança CF estática tem perfil próprio, checklist estático e PowerPoint conjunto com TAGs diferentes',()=>{
 const form=readFileSync('form-wizard.js','utf8'),ppt=readFileSync('scale-pptx.js','utf8');
 assert.doesNotThrow(()=>new vm.Script(form));assert.doesNotThrow(()=>new vm.Script(ppt));
 assert.match(form,/"Balança estática","Balança CF estática","Célula de carga"/);
 assert.match(form,/"Balança CF estática":\[/);
 assert.match(form,/isStaticProfile=profile=>\['Balança estática','Balança CF estática'\]/);
 assert.match(ppt,/stat:\['Balança estática','Balança CF estática'\]\.includes\(a.profile\)/);
 assert.match(ppt,/scaleSecondWrap'\)\.hidden=!currentCF\(\)/);
 const distinct=new Function(ppt.slice(ppt.indexOf('const scaleNameKey='),ppt.indexOf('function refreshRoles(){'))+';return distinctStaticScale;')();
 assert.equal(distinct({tag:'CF-01',name:'Balança 1'},{tag:'CF-02',name:'Balança 2',stat:true,cf:true}),true);
 assert.equal(distinct({tag:'CF-01',name:'Balança 1'},{tag:'cf-01',name:'Balança 2',stat:true,cf:true}),false);
 assert.equal(distinct({tag:'CF-01',name:'Balança 1'},{tag:'OUTRA',name:'Balança 2',stat:true,cf:false}),false);
 assert.match(ppt,/Salve e selecione o outro integrador do CF/);
 assert.equal(distinct({tag:'CF-01',name:'BL01',os:'123'},{tag:'CF-01',name:'BL02',os:'123',stat:true,cf:true}),true);
 assert.equal(distinct({tag:'CF-01',name:'BL01',os:'123'},{tag:'CF-01',name:'BL02',os:'456',stat:true,cf:true}),false);
 assert.equal(distinct({tag:'CF-01',name:'BL01',os:'123'},{tag:'CF-01',name:'BL01',os:'123',stat:true,cf:true}),false);
 assert.match(form,/const visible=different&&!\(\$\('routineProfile'\)\?\.value==='Balança CF estática'/);
});


test('CF oferece dois formulários no mesmo editor e salva pelo fluxo original',()=>{
 const s=readFileSync('form-wizard.js','utf8');assert.doesNotThrow(()=>new vm.Script(s));
 for(const id of ['cf2Checklist','cf2Reference','cf2Indicated','cf2Photos','cfPairSave'])assert.ok(s.includes(id));
 assert.match(s,/cfHeaderOs/);assert.match(s,/name:'BL02'/);assert.match(s,/\$\('scaleName'\)\.value='BL01'/);assert.doesNotMatch(s,/cf2Tag|cf2Os/);
 assert.match(s,/form\.requestSubmit\(\);\s*if\(activeReportId!==id\|\|records\.length!==count\+1\)return/);
 assert.match(s,/records\.length===count\+2/);
});


test('CF gera legendas por TAG e vínculo preservando complementos',()=>{
 const s=readFileSync('form-wizard.js','utf8'),p=readFileSync('scale-pptx.js','utf8');
 const ctx={window:{}};vm.runInNewContext(s.slice(s.indexOf(' const cfCaptionRole='),s.indexOf(' cfSecond.innerHTML=')),ctx);
 const c=ctx.window.VistoriaCFPhotoCaption;
 const x=c.make('Zero indicado','CF-02','Após ajuste');assert.equal(x,'[Calibração: Zero indicado] TAG CF-02 — Zero indicado | Após ajuste');assert.equal(c.role(x),'Zero indicado');assert.equal(c.note(x),'Após ajuste');assert.equal(c.note('[Calibração: Peso indicado]'),'');assert.equal(c.note(c.make('Peso indicado','CF-01')),'');assert.equal(c.note('observação antiga'),'observação antiga');
 assert.ok(s.includes('cf2Camera'));assert.ok(p.includes('dataset.cfCaptionRole=role'));assert.doesNotThrow(()=>new vm.Script(s));assert.doesNotThrow(()=>new vm.Script(p));
});


test('CF reúne fotos por balança, navegação e exportação consolidada direta',()=>{
 const s=readFileSync('form-wizard.js','utf8'),p=readFileSync('scale-pptx.js','utf8');assert.doesNotThrow(()=>new vm.Script(s));assert.doesNotThrow(()=>new vm.Script(p));
 for(const id of ['cfGo1','cfGo2','cfNext','cfPhotoAnchor'])assert.ok(s.includes(id),id);
 for(const id of ['cfExportPdf','cfExportPpt','savedCFPair','showCaptions'])assert.ok(p.includes(id),id);
});


test('CF herda a OS do cabeçalho sem campo ou exibição duplicada',()=>{
 const s=readFileSync('form-wizard.js','utf8');
 const fields={workOrder:{value:' 10505291 '}};
 const ctx={$:id=>fields[id]};
 vm.runInNewContext(s.slice(s.indexOf(' function cfHeaderOs(){'),s.indexOf('\n',s.indexOf(' function cfHeaderOs(){'))),ctx);
 assert.equal(ctx.cfHeaderOs(),'10505291');
 fields.workOrder.value='10505300';assert.equal(ctx.cfHeaderOs(),'10505300');
 fields.workOrder.value='';assert.equal(ctx.cfHeaderOs(),'');
 assert.match(s,/os=cfHeaderOs\(\),firstOs=os/);
 assert.doesNotMatch(s,/cfFirstOs|cfRefreshSharedOs|cf2Os/);
});


test('CF posiciona fotos após BL02 e geração conjunta na última etapa',()=>{
 const s=readFileSync('form-wizard.js','utf8'),p=readFileSync('scale-pptx.js','utf8');
 assert.ok(s.indexOf('routinePanel.append(cfSecond)')<s.indexOf('routinePanel.append(cfEvidence)'));
 assert.ok(s.indexOf('routinePanel.append(cfEvidence)')<s.indexOf('routinePanel.append(cfFinal)'));
 assert.ok(s.includes("cfEvidence.append($('cf2Evidence'))"));
 assert.ok(s.includes("$('cf1Evidence').append(photo)"));
 assert.ok(s.includes('if(saveCFPair())void window.VistoriaCFExport(true)'));
 assert.ok(s.includes('if(saveCFPair())void window.VistoriaCFExport(false)'));
 assert.ok(p.includes("pair?$('cf1Evidence'):scaleFields"));
 assert.ok(p.includes('window.VistoriaCFExport=exportSavedCF'));
 assert.doesNotThrow(()=>new vm.Script(s));assert.doesNotThrow(()=>new vm.Script(p));
});


test('CF usa quatro etapas principais e padroniza os resultados dos integradores',()=>{
 const s=readFileSync('form-wizard.js','utf8');
 assert.ok(s.includes('1 · Integrador BL01'));assert.ok(s.includes('2 · Integrador BL02'));
 assert.ok(s.includes("resultTitle.textContent='Resultado · '+integrator"));
 assert.ok(s.includes('Resultado · BL02'));assert.ok(s.includes('id="cf2Outcome"'));
 assert.ok(s.includes('#form #routineOutcome,#form #cf2Outcome'));
 assert.ok(s.includes('3 · Evidências fotográficas'));assert.ok(s.includes('4 · Finalizar e gerar relatórios'));
 assert.ok(s.includes('cfSecondProgress();cfSecondOutcome();'));
 assert.doesNotMatch(s,/<h4>4 · Resultado<\/h4>/);
 assert.doesNotThrow(()=>new vm.Script(s));
});


test('CF preenche histórico separado por integrador sem copiar medições atuais',()=>{
 const s=readFileSync('form-wizard.js','utf8');
 assert.ok(s.includes("previousScale('BL02')"));
 assert.ok(s.includes("String(m.calibration.name||'').trim().toUpperCase()!==integrator"));
 const a=s.slice(s.indexOf(' function cfPrefillSecond(){'),s.indexOf(' const cfRecord='));
 for(const id of ['cf2Model','cf2Reference','cf2Limit','cf2Unit'])assert.ok(a.includes(id));
 assert.doesNotMatch(a,/put\('cf2(?:Indicated|Error|InitialZero|FinalZero|Status|Observation)'/);
 assert.doesNotThrow(()=>new vm.Script(s));
});

test('TAGs de rotina e corretiva respeitam a área selecionada e o histórico de localização',()=>{
 const source=readFileSync('form-wizard.js','utf8'),ctx={};
 vm.runInNewContext(source.slice(source.indexOf(' function equipmentInInspectionArea('),source.indexOf(' const areaCanonical=')),ctx);
 const canonical=v=>String(v||'').trim().toUpperCase().replace(/^BV$/,'BV INTS');
 const row={tag:'C215_TC01',area:'Britagem'};
 const rows=[{document:{meta:{reportArea:'BV INTS'},records:[{tag:row.tag,area:row.area}]}}];
 assert.equal(ctx.equipmentInInspectionArea(row,'BV',rows,canonical),true);
 assert.equal(ctx.equipmentInInspectionArea(row,'DW INTS',rows,canonical),false);
 assert.equal(ctx.equipmentInInspectionArea(row,'',rows,canonical),false);
 assert.equal(ctx.equipmentInInspectionArea({tag:'OUTRA',area:'DW INTS'},'DW INTS',[],canonical),true);
 assert.equal(ctx.inspectionAreaDefault(['BV','BV INTS'],canonical),'BV INTS');
 assert.equal(ctx.inspectionAreaDefault(['BV','DW INTS'],canonical),'');
 assert.equal(ctx.inspectionAreaDefault([],canonical),'');
 assert.match(source,/rows\.filter\(row=>scopedEquipment\(row\)/);
 assert.match(source,/available=routineCatalog\.filter\(scopedEquipment\)/);
});
test('rotina nova requer escolha explícita; segunda balança não é salva sem situação ou justificativa',()=>{
 const source=readFileSync('form-wizard.js','utf8');
 assert.match(source,/id="routineStatus"><option value="">Selecione a situação/);
 assert.match(source,/id="cf2Status"><option value="">Selecione a situação/);
 assert.match(source,/if\(!statusChoice\.value\)/);
 assert.match(source,/statusChoice\.value==='Não executado'&&!routineObservation\.value\.trim\(\)/);
 assert.match(source,/if\(!\$\('cf2Status'\)\.value\)throw Error/);
 assert.match(source,/\$\('cf2Status'\)\.value==='Não executado'&&!\$\('cf2Observation'\)\.value\.trim\(\)/);
});

test('edição explícita confirma o ponto durável e encerra a sessão antes de atualizar lista e fila',async()=>{
 const src=readFileSync('edit-saved.js','utf8'),snippet=src.slice(src.indexOf(' function explicitPointConfirmed('),src.indexOf(' async function discardExplicitEdit('));
 const point={pointId:'point-1234',status:'Pendente',problem:'Acúmulo de material',photos:[{src:'evidencia',caption:'Antes'}]};
 for(const persisted of [true,false]){
  const calls=[],fields={submit:{},cancel:{}};
  const ctx={records:[point],structuredClone,editSession:{id:'report-1',pointId:point.pointId,index:0,ready:true,committing:false},
   inSession:()=>!!ctx.editSession,$:id=>fields[id],db:{transaction:()=>({objectStore:()=>({get:()=>({})})})},
   requestResult:async()=>({document:{records:[persisted?structuredClone(point):{...point,problem:'Anterior'}],pending:{editing:null}}}),
   persistCurrent:async()=>calls.push('persist'),paintEditActions(){},renderHistory(){assert.equal(ctx.editSession,null);calls.push('history');},
   document:{dispatchEvent:e=>{if(e.type==='vistoria-explicit-edit-saved'){assert.equal(ctx.editSession,null);calls.push('sync');}},querySelector:()=>({click:()=>calls.push('home')})},
   CustomEvent:class{constructor(type,init){this.type=type;this.detail=init?.detail;}},returnFromWeeklyVistoria:()=>false,navigator:{onLine:true},notify:m=>calls.push(m)};
  vm.runInNewContext(snippet,ctx);
  await ctx.finishExplicitEdit();
  if(persisted){assert.deepEqual(calls.slice(0,4),['persist','history','sync','home']);assert.match(calls.at(-1),/salvas no aparelho · Pendente.*Aguardando confirmação/);}
  else{assert.equal(ctx.editSession.committing,false);assert.ok(!calls.includes('sync'));assert.match(calls.at(-1),/Não foi possível confirmar/);}
 }
 const cloud=readFileSync('google-drive-sync.js','utf8');
 assert.match(cloud,/addEventListener\('vistoria-explicit-edit-saved',[\s\S]*?scheduleTeamSync\(100\)/);
});

test('situação da rotina explica divergência de fechamento sem alterar checklist',()=>{
 const src=readFileSync('form-wizard.js','utf8'),ctx={observationPrefix:'Observação: '};
 vm.runInNewContext(src.slice(src.indexOf(' function routineResult('),src.indexOf(' function updateRoutineFields(')),ctx);
 const checks=[{label:'Limpeza',value:'Não conforme'},{label:'Sensor',value:'Não verificado'}],before=JSON.stringify(checks),assessment={outside:true};
 const result=ctx.routineResult(checks,'Acúmulo','available','Crítica','Sem pendência',assessment);
 const message=ctx.routineOutcomeText(result,checks,assessment,'Sem pendência','available','Selecione');
 assert.match(message,/Ao salvar, será Pendente/);assert.match(message,/1 item\(ns\) não conforme/);assert.match(message,/1 item\(ns\) não verificado/);assert.match(message,/erro fora do limite/);
 assert.equal(JSON.stringify(checks),before);
 const good=[{value:'Conforme'}];
 assert.match(ctx.routineOutcomeText(ctx.routineResult(good,'','available','Baixa','Sem pendência',{}),good,{},'Sem pendência','available','Selecione'),/Executado \/ sem pendência/);
});

test('edição CF mantém situação mais recente com checklist completo e critério ausente, sem inventar medições',()=>{
 const src=readFileSync('form-wizard.js','utf8'),ctx={observationPrefix:'Observação: '};
 vm.runInNewContext(src.slice(src.indexOf(' function routineResult('),src.indexOf(' function updateRoutineFields(')),ctx);
 const checks=Array.from({length:8},(_,i)=>({label:'Item '+i,value:'Conforme',errorPercent:'0,1',limit:''})),before=JSON.stringify(checks);
 for(const status of ['Sem pendência','Corrigido','Pendente','Em acompanhamento']){
  const result=ctx.routineResult(checks,'Muito acúmulo de material.','available','Crítica',status,{unassessed:true},true);
  assert.equal(result.status,status);assert.equal(result.priority,'Crítica');assert.equal(result.condition,'Requer avaliação');
  assert.match(result.problem,/Muito acúmulo de material/);assert.equal(JSON.stringify(checks),before);
  if(['Sem pendência','Corrigido'].includes(status)){assert.match(result.problem,/medição ou critério incompleto/);assert.match(ctx.routineOutcomeText(result,checks,{unassessed:true},status,'available','Selecione'),/situação definida pelo técnico/);}
 }
 assert.equal(ctx.routineResult(checks,'','available','Crítica','Sem pendência',{unassessed:true}).status,'Pendente');
 assert.match(src,/statusChoice.value,assessment,editing!==null/);
});
