import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const cloud=readFileSync('google-drive-sync.js','utf8');
const css=readFileSync('cloud-dashboard.css','utf8');
const sw=readFileSync('sw.js','utf8');

test('lista da nuvem inicia recolhida, mantendo título e quantidade visíveis',()=>{
 assert.match(cloud,/const listDisclosure=document\.createElement\('details'\);listDisclosure\.className='cloud-disclosure cloud-reports-disclosure'/);
 assert.match(cloud,/listSummary\.append\(summaryTitle,count\);listDisclosure\.append\(listSummary\);section\.append\(listDisclosure\)/);
 assert.match(cloud,/summaryTitle\.textContent='Mostrar vistorias'/);
 assert.match(cloud,/listDisclosure\.addEventListener\('toggle'/);
 assert.match(cloud,/listDisclosure\.open\?'Ocultar vistorias':'Mostrar vistorias'/);
 assert.match(cloud,/const list=document\.createElement\('div'\);list\.className='cloud-report-list';listDisclosure\.append\(list\)/);
 assert.doesNotMatch(cloud,/listDisclosure\.open\s*=\s*true;?\s*const entries/);
 assert.match(cloud,/count\.textContent=visible\+' de '\+remote\.length\+' vistorias'/);
});
test('pesquisar ou alterar filtros abre a lista para mostrar resultados',()=>{
 assert.match(cloud,/search\.oninput=\(\)=>\{if\(search\.value\.trim\(\)\)listDisclosure\.open=true;filter\(\);\}/);
 assert.match(cloud,/ownership\.onchange=area\.onchange=sort\.onchange=\(\)=>\{listDisclosure\.open=true;filter\(\);\}/);
 assert.match(cloud,/listDisclosure\.open=true;filter\(\);\}catch\(e\)\{techResults\.textContent=e\.message/);
});
test('cartões e operações não são excluídos da interface',()=>{
 assert.match(cloud,/row\.className='cloud-report-card'/);
 assert.match(cloud,/button\(row,'Criar cópia local'/);
 assert.match(cloud,/button\(menu,'Histórico de revisões'/);
 assert.match(cloud,/button\(menu,'Enviar revisão em segundo plano'/);
 assert.match(cloud,/button\(menu,'Mover para lixeira em todos os aparelhos'/);
 assert.match(cloud,/const osPanel=document\.createElement\('details'\)/);
 assert.match(cloud,/const techDetails=document\.createElement\('details'\)/);
});
test('painel recolhível é responsivo e atualizado também offline',()=>{
 assert.match(css,/\.cloud-reports-disclosure>/);
 assert.match(css,/\.cloud-reports-disclosure\[open\]/);
 assert.match(css,/@media\(max-width:760px\)/);
 assert.match(sw,/vistoria-shell-v\d+-[a-z0-9-]+/);
 assert.match(sw,/'\/cloud-dashboard\.css'/);
 assert.match(sw,/'\/google-drive-sync\.js'/);
});
test('pastas e menus da nuvem iniciam fechados e preservam estado na atualização',()=>{
 assert.match(cloud,/d\.open=!!q\|\|disclosureState\.areas\.get\(key\)===true/);
 assert.match(cloud,/folder\.open=!!q\|\|disclosureState\.tags\.get\(folder\.dataset\.cloudTag\)===true/);
 assert.match(cloud,/menu\.open=disclosureState\.menus\.get\(item\.report_id\)===true/);
 assert.match(cloud,/captureCloudReportDisclosures\(target\);const box=/);
 assert.match(cloud,/listDisclosure\.open=disclosureState\.list/);
 assert.doesNotMatch(cloud,/oldGroups\.get\(key\)!==false/);
 const snippet=cloud.slice(cloud.indexOf('const cloudReportDisclosureStates=new Map();'),cloud.indexOf('async function showReports(member,box,status)'));
 const helpers=new Function('vistoriaSituationPreference',snippet+';return {cloudDisclosureState,captureCloudReportDisclosures};')(()=> '__all');
 const a=helpers.cloudDisclosureState('A');
 assert.equal(a.list,false);assert.equal(a.situation,'__all');assert.equal(a.areas.get('britagem')===true,false);
 const section={dataset:{disclosureSubject:'A'},querySelector:()=>({open:true}),querySelectorAll:selector=>selector.includes('data-cloud-area')?[{dataset:{cloudArea:'britagem'},open:true},{dataset:{cloudArea:'moagem'},open:false}]:selector.includes('data-cloud-tag')?[{dataset:{cloudTag:'britagem/RET04'},open:true}]:[{dataset:{reportId:'r1'},querySelector:()=>({open:true})}]};
 helpers.captureCloudReportDisclosures({querySelector:()=>section});
 assert.equal(a.list,true);assert.equal(a.areas.get('britagem'),true);assert.equal(a.areas.get('moagem'),false);assert.equal(a.menus.get('r1'),true);assert.equal(a.tags.get('britagem/RET04'),true);
 assert.equal(helpers.cloudDisclosureState('B').areas.get('britagem')===true,false);
});

test('Situação na nuvem conserva seleção sem abrir pastas automaticamente',()=>{
 assert.match(cloud,/showFinalized\.value=disclosureState\.situation/);
 assert.match(cloud,/vistoriaSetSituation\(showFinalized\.value,showFinalized\)/);
 assert.doesNotMatch(cloud,/vistoriaRevealFinalizedAreas/);
 assert.match(cloud,/vistoriaUpdateSituationCount\(showFinalized,finalizedCount\)/);
 assert.match(cloud,/const match=matchesFilters&&vistoriaVisible\(current,showFinalized\.value\)/);
 assert.match(cloud,/finalFilter\.append\(showFinalized\);controls\.append\(finalFilter\)/);
});


test('pastas mostram criticidade por TAG, sem duplicar registros ou sinalizar pontos corrigidos',()=>{
 const h=readFileSync('history.js','utf8');const src=h.slice(h.indexOf('function vistoriaFolderCounts('),h.indexOf('function vistoriaTagFoldersHtml('));
 const {vistoriaFolderCounts,vistoriaFolderSignals,vistoriaFolderTodayFirst}=new Function('today','vistoriaTechnicalTag','vistoriaPointClosed',src+';return {vistoriaFolderCounts,vistoriaFolderSignals,vistoriaFolderTodayFirst};')(()=> '2026-12-02',v=>String(v||'').trim().toUpperCase(),p=>['Corrigido','Sem pendência'].includes(p?.status));
 const a={id:'a',document:{meta:{date:'2026-12-02'},records:[{tag:'A',priority:'Crítica',status:'Pendente'},{tag:'A',priority:'Crítica',status:'Corrigido'},{tag:'B',status:'Em acompanhamento'},{tag:'A',status:'Pendente'}]}};
 const b={id:'b',document:{meta:{date:'2026-12-01'},records:[{tag:'A',priority:'Crítica',status:'Sem pendência'}]}};
 assert.deepEqual(vistoriaFolderCounts([a,a,b],'A'),{critical:1,pending:1,progress:0,closed:2,other:0,today:1});assert.deepEqual(vistoriaFolderSignals([a],'B'),[['today','1 de hoje'],['progress','1 em acompanhamento']]);assert.deepEqual(vistoriaFolderSignals([b],'A'),[['done','Sem pendências']]);assert.equal(vistoriaFolderCounts([a],'A','2026-12-03').today,0);assert.equal(vistoriaFolderTodayFirst(['A',{rows:[a]}],['A',{rows:[b]}]),-1);
});


test('nuvem compacta preserva ações, status e controles nos grupos recolhidos',()=>{
 assert.match(cloud,/panel\.append\(heading,total,progress,metrics,membersDetails\)/);
 assert.match(cloud,/membersDetails\.insertBefore\(filters,list\)/);
 assert.match(cloud,/team\.before\(diagnostic\)/);
 assert.match(cloud,/membersDetails\.append\(membersTitle,list,note,button\)/);
 assert.match(cloud,/noticeDetails\.append\(noticeTitle,noticeActions,noticeState\)/);
 assert.match(cloud,/panel\.append\(team,advanced\)/);
 assert.match(cloud,/panel\.querySelector\('\.cloud-account-settings'\),\$\('gdrive-sync-diagnostics'\),\$\('gdrive-background-permissions'\),\$\('gdrive-sync-journal'\)/);
 assert.match(css,/#gdrive-now\{grid-column:1\/-1;grid-row:1/);
 assert.match(css,/\.cloud-disclosure>summary\{padding:10px 12px;min-height:44px/);
});


test('painel distingue conexão e confirmação dos serviços sem fabricar percentuais',()=>{
 const block=cloud.slice(cloud.indexOf('  function cloudOverviewState('),cloud.indexOf('  let cloudPendingSnapshot='));
 const state=new Function(block+';return cloudOverviewState;')();
 const stages=[{state:'ok'},{state:'ok'},{state:'running',name:'Áreas'},{state:'waiting'},{state:'waiting'},{state:'waiting'}];
 const result=state({online:true,connected:true,working:true,confirmed:false,alert:false,stages});
 assert.equal(result.percent,33);assert.equal(result.current,'Áreas');assert.equal(result.sync,'running');
 assert.equal(state({online:false,connected:true,working:false,confirmed:true,alert:false,stages}).sync,'offline');
 assert.match(cloud,/connect\.hidden=connected/);
 assert.match(cloud,/cloudPendingSnapshot\.generation===queueGeneration/);
 assert.match(cloud,/details\.hidden=count===0/);
 assert.match(readFileSync('pwa.js','utf8'),/Nenhuma atualização disponível na última verificação/);
});
