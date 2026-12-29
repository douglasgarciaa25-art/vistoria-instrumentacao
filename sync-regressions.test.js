import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const file=name=>readFileSync(name,'utf8');

test('Situação lembra opção escolhida após sair, recarregar e voltar para Nuvem',async()=>{
 const vm=await import('node:vm');
 const source=file('history.js'),cloud=file('google-drive-sync.js');
 const snippet=source.slice(source.indexOf("const VISTORIA_SITUATION_KEY="),source.indexOf('const vistoriaAreaOpen'));
 const state=new Map();
 const storage={getItem:key=>state.get(key)??null,setItem:(key,value)=>state.set(key,value)};
 const run=()=>vm.runInNewContext(snippet+';({read:vistoriaSituationPreference,save:vistoriaSaveSituation})',{localStorage:storage});
 assert.equal(run().read(),'');
 state.set('vistoria-show-finalizadas-v1','1');
 assert.equal(run().read(),'__all','Migra a preferência anterior');
 for(const mode of ['__all','__finalized','Pendente','Em acompanhamento','Corrigido','Sem pendência','']){
  assert.equal(run().save(mode),mode);
  assert.equal(run().read(),mode);
 }
 assert.equal(vm.runInNewContext(snippet+';vistoriaSituationPreference()',{localStorage:{getItem(){throw Error('storage bloqueado')}}}),'');
 assert.match(source,/\$\('filterStatus'\)\.value=vistoriaSituationPreference\(\)/);
 assert.match(source,/vistoriaSaveSituation\(value\)/);
 assert.match(cloud,/situation:vistoriaSituationPreference\(\)/);
 assert.match(cloud,/disclosureState\.situation=vistoriaSituationPreference\(\)/);
 assert.match(cloud,/vistoriaSetSituation\(showFinalized\.value,showFinalized\)/);
});
test('PWA guarda todos os scripts efetivamente usados no modo offline',()=>{
 const scripts=[...file('index.html').matchAll(/<script src="([^"]+)"/g)].map(match=>match[1]);
 const sw=file('sw.js');
 assert.ok(scripts.length>=15);
 for(const src of scripts)assert.ok(sw.includes("'/" + src + "'"),'Script sem cache offline: '+src);
 assert.match(sw,/fetch\(event\.request,\{cache:'no-store'\}\)/);
 assert.match(sw,/cache\.addAll\(FILES\.map\(path=>new Request\(path,\{cache:'reload'\}\)\)\)/);
 assert.match(sw,/caches\.match\(url\.pathname,\{cacheName:CACHE\}\)/);
});
test('salvamento local usa fila e captura ID com dados do mesmo formulário',()=>{
 const src=file('history.js');
 assert.match(src,/persistQueue\.catch\(\(\)=>\{\}\)\.then\(task\)/);
 assert.match(src,/structuredClone\(data\(\)\),savingId=activeReportId/);
 assert.match(src,/reportId:savingId/);
});
test('Drive mantém exclusões locais e isola hashes por pasta',()=>{
 const src=file('google-drive-sync.js');
 assert.match(src,/removedIds\.has\(id\)/);
 assert.match(src,/deleted-report:/);
 assert.match(src,/loadScope\(folderId\)/);
 assert.match(src,/SYNC_KEY\+':'\+syncScope/);
 assert.match(src,/PHOTOS_KEY\+':'\+syncScope/);
 assert.match(src,/doc\.reportId!==expectedReportId/);
});
test('nuvem compartilhada não sobrescreve alterações de outra aba',()=>{
 const src=file('shared-cloud.js');
 assert.match(src,/startingHashes=new Map/);
 assert.match(src,/const latest=await rows\(\)/);
 assert.match(src,/Outra aba alterou as vistorias/);
 assert.match(src,/erasedKeys\.filter/);
 assert.match(src,/\.\.\.trashedIds/);
});

test('PDF registra aviso quando o arquivo de origem falha',()=>{
 const src=file('pdf-export.js');
 assert.match(src,/sourcePdfFailed=true;sourcePdfWarnings\+\+/);
 assert.match(src,/O PDF de origem não pôde ser incorporado/);
});


test('equipe pesquisa OS individual com zeros iniciais e sem confundir com referência',()=>{
 const source=file('google-drive-sync.js');
 assert.match(source,/p\.pointWorkOrder,p\.tag,p\.area/);
 const fixture={meta:{number:'RV-001',workOrder:'0001020'},records:[{tag:'C550_CF02',pointWorkOrder:'00000035',area:'Flotação'}]};
 const haystack=[fixture.meta.title,fixture.meta.number,JSON.stringify(fixture.meta),
  ...fixture.records.map(p=>[p.pointWorkOrder,p.tag,p.area].join(' '))].join(' ').toLocaleLowerCase('pt-BR');
 assert.ok(haystack.includes('00000035'));
 assert.ok(haystack.includes('0001020'));
 assert.ok(!haystack.includes('9999999'));
});
test('logout não limpa a fila global e é limitado à conta autenticada',()=>{
 const drive=file('google-drive-sync.js');
 const background=file('background-sync.js');
 assert.match(drive,/clearFor\(disconnectingSubject\)/);
 assert.doesNotMatch(drive,/VistoriaBackground\?\.clear\(\)/);
 assert.match(background,/keyFor\(job.subject,job.id\)/);
 assert.match(background,/const clearFor=subject/);
 assert.match(background,/leaseUntil/);
});

test('sincronização da equipe recebe revisão da vistoria aberta sem perder o rascunho',()=>{
 const src=file('google-drive-sync.js');
 assert.match(src,/async function activeMatchesSaved\(id,savedHash\)/);
 assert.match(src,/if\(active&&!await activeMatchesSaved\(item\.report_id,localHash\)\)/);
 assert.match(src,/db\.transaction\(\['reports','draft','trash'\],'readwrite'\)/);
 assert.match(src,/draft\.put\(\{\.\.\.structuredClone\(document\),reportId:id\},'current'\)/);
 assert.match(src,/reset\(\);fill\(structuredClone\(document\)\)/);
 assert.doesNotMatch(src,/if\(typeof activeReportId!=='undefined'&&activeReportId===item\.report_id\)continue;/);
});
test('sincronização da equipe permite envio de alteração em vistoria aberta já salva',()=>{
 const src=file('google-drive-sync.js');
 assert.match(src,/if\(!await activeMatchesSaved\(item\.report_id,hash\)\)\{defer\(item\.report_id,[^;]+;\s*salve e feche a vistoria para sincronizar\.'\);continue;\}/);
 assert.match(src,/sendTeamRevision\(member\.google_subject,row,previous,hash\)/);
 assert.match(src,/receipt\.hash!==patch\.resultHash/);
 assert.match(src,/Sincronização parcial/);
 assert.match(src,/Atualizar da nuvem \(mesmo ID\)/);
 assert.doesNotMatch(src,/\(cópia local preservada\)/);
});
test('guarda de edição ativa bloqueia alterações não salvas mas não bloqueia relatório fechado',async()=>{
 const vm=await import('node:vm');
 const src=file('google-drive-sync.js');
 const found=src.match(/  async function activeMatchesSaved\(id,savedHash\) \{[\s\S]*?\n  \}/);
 assert.ok(found,'função de segurança não encontrada');
 const context={activeReportId:'vistoria-a',saveTimer:null,historyBusy:false,busy:0,historyReady:true,digest:async d=>d.hash,data:()=>({hash:'rev-2'})};
 const decide=vm.runInNewContext('('+found[0].trim()+')',context);
 assert.equal(await decide('vistoria-b','rev-1'),true);
 assert.equal(await decide('vistoria-a','rev-2'),true);
 assert.equal(await decide('vistoria-a','rev-1'),false);
 context.saveTimer=42;
 assert.equal(await decide('vistoria-a','rev-2'),false);
 context.saveTimer=null;context.busy=1;
 assert.equal(await decide('vistoria-a','rev-2'),false);
});

test('Drive pessoal atualiza relatório e rascunho quando chega revisão no editor aberto',()=>{
 const src=file('google-drive-sync.js');
 assert.match(src,/const active=row\.id===activeReportId;/);
 assert.match(src,/if\(active&&!await activeMatchesSaved\(row\.id,docHash\)\)\{conflicts\+\+;continue;\}/);
 assert.match(src,/tx\.objectStore\('reports'\)\.put\(\{id:row\.id,updated,document:packet\.document\}\)/);
 assert.match(src,/tx\.objectStore\('draft'\)\.put\(\{\.\.\.structuredClone\(packet\.document\),reportId:row\.id\},'current'\)/);
});
test('Drive pessoal não envia cópia antiga após conflito sem baseline',()=>{
 const src=file('google-drive-sync.js');
 assert.match(src,/const marker='conflito:'\+remoteHash\+':'\+docHash/);
 assert.match(src,/if\(syncMap\[row\.id\]===marker\)\{conflicts\+\+;continue;\}/);
 assert.match(src,/syncMap\[row\.id\]=marker;saveMap\(\);conflicts\+\+/);
 assert.doesNotMatch(src,/syncMap\[row\.id\]=remoteHash;saveMap\(\);conflicts\+\+/);
});

test('equipe não sobrescreve edição local divergente quando não há baseline',()=>{
 const src=file('google-drive-sync.js');
 assert.match(src,/if\(row&&!previous\)\{/);
 assert.match(src,/const received=await reportRequest\('GET',item\.report_id\)/);
 assert.match(src,/receivedHash===localHash\|\|\(!received\.originalDocument&&await canonicalReceiptMatches/);
 assert.match(src,/baseline\[item\.report_id\]=\{revision:received\.revision,hash:localHash\}/);
 assert.match(src,/if\(!latest\|\|await digest\(latest\.document\)!==localHash\)\{teamDeferred\+\+;continue;\}/);
 assert.match(src,/alterações locais preservadas; base de comparação ausente/);
 assert.match(src,/edição local preservada; revisão-base não confirmada/);
 const withoutBase=src.slice(src.indexOf('if(row&&!previous){'),src.indexOf('// Uma revisão remota e uma edição local'));
 assert.doesNotMatch(withoutBase,/replaceTeamLocal\(/);
 assert.match(src,/if\(archive\)draft\.put\(archive,'team-conflict:'/);
 assert.match(src,/store\.put\(\{id,updated:item\.updated_at/);
 assert.match(src,/Campos em conflito/);
});
test('interface móvel separa título e botões de sincronização da equipe',()=>{
 const cloud=file('google-drive-sync.js');
 const css=file('cloud-dashboard.css');
 assert.match(cloud,/aria-label="Sincronizar vistorias locais com a equipe">Sincronizar com a equipe/);
 assert.match(css,/\.cloud-section-head\{display:grid;grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/);
 assert.match(css,/\.cloud-section-head>div\{grid-column:1\/-1/);
 assert.match(css,/#gdrive-team-local-sync\{grid-column:2\}/);
});


test('renovação automática consulta equipe a cada cinco segundos e usa fluxo único no botão',()=>{
 const src=file('google-drive-sync.js');
 assert.match(src,/const TEAM_SYNC_INTERVAL=5000/);
 assert.match(src,/void connectTeamLive\(\)/);
 assert.match(src,/Date\.now\(\)-lastTeamPoll>=syncPollDelay/);
 assert.match(src,/TEAM_SYNC_INTERVAL\);/);
 assert.match(src,/if\(validToken\(\)\)scheduleTeamSync\(500\)/);
 const manual=src.slice(src.indexOf("button(menu,'Atualizar da nuvem (mesmo ID)'"),src.indexOf("button(menu,'Revisar conflitos desta vistoria'"));
 assert.match(manual,/await syncTeam\(\)/);
 assert.doesNotMatch(manual,/crypto\.randomUUID|confirm\(|store\.put/);
});

test('renovação transacional preserva ID, rascunho, originais e edição concorrente',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const found=src.match(/  async function replaceTeamLocal\(item,original,document,member,archive=null,legacyRestore=false\)\{[\s\S]*?\n  \}/);
 assert.ok(found);
 const id='qa-vistoria',old={meta:{title:'Anterior'},records:[]},next={meta:{title:'Nova'},records:[]};
 const row={id,document:old},member={google_subject:'tech'};
 async function run({changed=false,active=true,dirty=false,archive=null,otherDraft=false}={}){
   const reports=new Map([[id,structuredClone(row)]]),draft=new Map([['current',{...structuredClone(old),reportId:otherDraft?'outra':id}]]);
   let pending=0,settle,filled=null;
   const db={transaction(names){
     assert.deepEqual(Array.from(names),['reports','draft','trash']);
     const promise=new Promise(r=>settle=r);
     const stores={reports,draft,trash:new Map()};
     const tx={promise,objectStore(name){const map=stores[name];return {get(key){const req={};pending++;queueMicrotask(()=>{req.result=map.get(key);req.onsuccess();if(!--pending)settle()});return req;},put(value,key){map.set(key??value.id,structuredClone(value));},delete(key){map.delete(key);}}}};
     if(changed)reports.set(id,{id,document:{meta:{title:'Outra edição'},records:[]}});
     return tx;
   }};
   const context={db,txDone:t=>t.promise,activeReportId:active?id:'outra',accessToken:'token',queueMember:member,validToken:()=>true,saveTimer:dirty?1:null,historyBusy:false,busy:0,historyReady:true,data:()=>old,digest:async d=>JSON.stringify(d),activeMatchesSaved:async()=>!dirty,sameEditorDocument:(a,b)=>JSON.stringify(a)===JSON.stringify(b),persistQueue:Promise.resolve(),reset(){},fill(d){filled=d;},$:()=>null,structuredClone,crypto:{randomUUID:()=> 'archive-001'},canRestoreTeamTrash:()=>false};
   const replace=vm.runInNewContext('('+found[0].trim()+')',context);
   const result=await replace({report_id:id,updated_at:'2026-11-24T00:00:00Z'},row,next,member,archive);
   return {result,reports,draft,filled};
 }
 let r=await run({archive:{local:old,remote:next}});
 assert.equal(r.result,true);assert.equal(r.reports.size,1);assert.deepEqual(r.reports.get(id).document,next);assert.equal(r.draft.get('current').reportId,id);assert.deepEqual(r.filled,next);
 assert.deepEqual(r.draft.get('team-conflict:tech:'+id+':archive-001').local,old);
 r=await run({changed:true});assert.equal(r.result,false);assert.equal(r.reports.get(id).document.meta.title,'Outra edição');
 r=await run({dirty:true});assert.equal(r.result,false);assert.deepEqual(r.reports.get(id).document,old);
 r=await run({otherDraft:true});assert.equal(r.result,false);assert.equal(r.draft.get('current').reportId,'outra');
 r=await run({active:false});assert.equal(r.result,true);assert.deepEqual(r.reports.get(id).document,next);assert.equal(r.filled,null);
});

test('lixeira da equipe só aplica remoção confirmada pelo servidor e preserva o mesmo ID',()=>{
 const src=file('google-drive-sync.js');
 assert.match(src,/state\.report_id===row\.id&&state\.deleted_at/);
 assert.match(src,/trash\.put\(\{\.\.\.latest,deletedAt:item\.deleted_at/);
 assert.match(src,/draft\.put\(\{account,revision:Number\(item\.revision\)\},'deleted-report:'\+id\)/);
 assert.match(src,/trash\.delete\(id\);draft\.delete\('deleted-report:'\+id\)/);
 assert.match(file('trash-actions.js'),/VistoriaTeamTrash\.move\(id\)/);
 assert.match(file('enhancements.js'),/VistoriaTeamTrash\.restore\(id\)/);
});

test('uma exclusão local antiga não é revertida por download automático',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const fn=src.match(/  function canRestoreTeamTrash\(marker,item,account\)\{[\s\S]*?\n  \}/);
 const canRestore=vm.runInNewContext('('+fn[0].trim()+')');
 assert.equal(canRestore(true,{revision:3},'admin'),false);
 assert.equal(canRestore({account:'admin',revision:3},{revision:3},'admin'),false);
 assert.equal(canRestore({account:'admin',revision:3},{revision:4},'other'),false);
 assert.equal(canRestore({account:'admin',revision:3},{revision:4},'admin'),true);
 assert.match(src,/if\(marker.result&&!canRestoreTeamTrash\(marker.result,item,account\)&&!\(legacyRestore===true&&marker.result===true&&!original\)\)return/);
 assert.match(src,/legacyRestore=state.report_id===item.report_id&&!state.deleted_at&&state.revision===item.revision/);
});

test('cópia local antiga ausente na equipe oferece apenas a lixeira local',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const fn=src.match(/async move\(id\)\{[\s\S]*?\n    \},\n    async restore/)[0].replace(/,\n    async restore$/,'');
 const events=[];
 let error=Object.assign(Error('Vistoria não encontrada'),{status:404});
 const context={validToken:()=>true,navigator:{onLine:true},teamRequest:async()=>({member:{status:'approved',role:'member'}}),teamState:async()=>{throw error},reports:async()=>[{id:'copy'}],rememberLocalCopy:id=>events.push(['local',id]),window:{VistoriaLocalTrash:{move:async id=>events.push(['trash',id])}}};
 const move=vm.runInNewContext('({'+fn+'}).move',context);
 await move('copy');
 assert.deepEqual(events,[['local','copy'],['trash','copy']]);
 events.length=0;
 error=Object.assign(Error('Vistoria não encontrada'),{status:503});
 await assert.rejects(move('copy'),/Vistoria não encontrada/);
 assert.deepEqual(events,[]);
 error=Object.assign(Error('Vistoria não encontrada'),{status:404});
 context.reports=async()=>[];
 await assert.rejects(move('copy'),/Vistoria não encontrada/);
 assert.deepEqual(events,[]);
});
test('cópias locais não são confundidas com lixeira compartilhada',()=>{
 const src=file('google-drive-sync.js');
 assert.match(src,/known:isSharedTrashReport/);
 assert.match(src,/isTeamReport\(id\)&&!isLocalCopy\(id\)/);
 assert.equal((src.match(/rememberLocalCopy\(copyId\)/g)||[]).length,3);
 assert.match(src,/copies\.delete\(item\.report_id\)/);
 assert.match(file('trash-actions.js'),/window\.VistoriaLocalTrash=\{move:moveLocal\}/);
});

test('status geral conclui automaticamente quando todos os pontos estão encerrados',async()=>{
 const vm=await import('node:vm'),src=file('history.js'),code=src.slice(src.indexOf('function vistoriaAllPointsClosed'),src.indexOf('function refreshVistoriaCloudStatuses'));
 const ctx=vm.createContext({window:{}});vm.runInContext(code,ctx);
 const d=(statuses,finalizedAt='',pending)=>({meta:{finalizedAt},records:statuses.map(status=>({status})),pending});
 assert.equal(ctx.vistoriaReportStatus(d(['Pendente','Corrigido'],'2026-11-24')).kind,'pending');
 assert.equal(ctx.vistoriaReportStatus(d(['Em acompanhamento','Corrigido'])).kind,'progress');
 assert.equal(ctx.vistoriaReportStatus(d(['Corrigido','Sem pendência'])).label,'Finalizada');
  const preservedRemote=d(['Corrigido'],'',{editing:0,fields:{tag:'',problem:''}});
  preservedRemote.meta.title='Relatório de vistoria técnica (versão remota preservada)';
  const before=JSON.stringify(preservedRemote);
  assert.equal(ctx.vistoriaReportStatus(preservedRemote).label,'Finalizada','Editor antigo não impede finalização de ponto já corrigido');
  assert.equal(ctx.vistoriaStatusAction(preservedRemote),'Reabrir vistoria');
  assert.equal(ctx.vistoriaVisible(preservedRemote,false),false);
  assert.equal(JSON.stringify(preservedRemote),before,'Classificação não modifica nem duplica a vistoria');
  const newDraft=d(['Corrigido'],'',{editing:null,fields:{tag:'Nova TAG',problem:'Novo ponto'}});
  assert.equal(ctx.vistoriaReportStatus(newDraft).kind,'progress','Um novo ponto não salvo continua pendente de registro');
  assert.equal(ctx.vistoriaVisible(d(['Corrigido']),false),false);
  assert.equal(ctx.vistoriaStatusAction(d(['Corrigido'])),'Reabrir vistoria');
  assert.equal(ctx.vistoriaReportStatus({meta:{reopenedAt:'2026-11-26T10:00:00Z'},records:[{status:'Corrigido'}]}).label,'Em revisão');
  assert.equal(ctx.vistoriaVisible({meta:{reopenedAt:'2026-11-26T10:00:00Z'},records:[{status:'Corrigido'}]},false),true);
 const done=d(['Corrigido','Sem pendência'],'2026-11-24');
 assert.equal(ctx.vistoriaReportStatus(done).kind,'done');
 assert.equal(ctx.vistoriaVisible(done,false),false);
 assert.equal(ctx.vistoriaVisible(done,true),true);
 assert.equal(ctx.vistoriaStatusAction(done),'Reabrir vistoria');
 assert.equal(ctx.vistoriaVisible(d(['Pendente'],'2026-11-24'),false),true);
 assert.equal(ctx.vistoriaVisible(d(['Corrigido'],'2026-11-24',{editing:null,fields:{tag:'novo'}}),false),true);
 assert.equal(ctx.vistoriaReportStatus(undefined).kind,'unknown');
});
test('salvar um ponto Corrigido finaliza automaticamente só quando todos estão encerrados',async()=>{
 const vm=await import('node:vm'),src=file('history.js'),html=file('index.html');
 const snippet=src.slice(src.indexOf('function vistoriaFinalizeOnSavedCorrection'),src.indexOf('function refreshVistoriaCloudStatuses'));
 const ctx=vm.createContext({window:{}});
 vm.runInContext(snippet,ctx);
 const stamp='2026-11-26T13:00:00Z';
 const doc=(statuses,pending={editing:null,fields:{}})=>({
  meta:{finalizedAt:''},records:statuses.map((status,i)=>({pointId:'id-'+i,tag:'T'+i,status,photos:[{src:'foto'+i}]})),pending
 });
 const mixed=doc(['Corrigido','Pendente']);
 assert.equal(ctx.vistoriaFinalizeOnSavedCorrection('Corrigido',mixed,stamp),false);
 assert.equal(mixed.meta.finalizedAt,'');
 assert.equal(ctx.vistoriaReportStatus(mixed).kind,'pending');
 const completed=doc(['Corrigido','Sem pendência']);
 const original=JSON.stringify(completed.records);
 assert.equal(ctx.vistoriaFinalizeOnSavedCorrection('Corrigido',completed,stamp),true);
 assert.equal(completed.meta.finalizedAt,stamp);
 assert.equal(ctx.vistoriaReportStatus(completed).kind,'done');
 assert.equal(JSON.stringify(completed.records),original,'Fotos e identidade dos pontos não devem mudar');
 assert.equal(ctx.vistoriaFinalizeOnSavedCorrection('Corrigido',completed,stamp),false,'Não sobrescreve a data anterior');
 assert.equal(ctx.vistoriaFinalizeOnSavedCorrection('Pendente',doc(['Corrigido']),stamp),false);
 assert.equal(ctx.vistoriaFinalizeOnSavedCorrection('Sem pendência',doc(['Corrigido']),stamp),false);
 assert.equal(ctx.vistoriaFinalizeOnSavedCorrection('Corrigido',doc([]),stamp),false);
 assert.equal(ctx.vistoriaFinalizeOnSavedCorrection('Corrigido',doc(['Corrigido'],{editing:0,fields:{}}),stamp),false);
 assert.equal(ctx.vistoriaFinalizeOnSavedCorrection('Corrigido',doc(['Corrigido'],{editing:null,fields:{tag:'Rascunho'}}),stamp),false);
 assert.match(html,/const autoFinalized=vistoriaFinalizeOnSavedCorrection\(r\.status,snapshot,new Date\(\)\.toISOString\(\)\)/);
 assert.match(html,/if\(autoFinalized\)\{\$\('finalizedAt'\)\.value=snapshot\.meta\.finalizedAt/);
 assert.match(html,/render\(\);save\(\);notify\(autoFinalized\?/);
});
test('um clique finaliza a vistoria e registra pontos como corrigidos sem perder a edição',async()=>{
 const vm=await import('node:vm'),src=file('history.js');
 const snippet=src.slice(src.indexOf('function vistoriaAllPointsClosed'),src.indexOf('async function setVistoriaFinalized'));
 const ctx=vm.createContext({window:{},itemKeys:['tag','area','problem','status','completionDate','completionWork'],structuredClone,today:()=> '2026-11-26'});
 vm.runInContext(snippet,ctx);
 const original={meta:{title:'Vistoria'},records:[{tag:'C270 BA01',area:'Moagem',problem:'Condição',status:'Pendente',photos:[{src:'original'}]}],pending:{editing:0,fields:{tag:'C270 BA01',area:'Moagem',problem:'Reparo executado',status:'Pendente'},photos:[{src:'foto nova'}]}};
 const next=ctx.vistoriaPrepareFinalization(original,'2026-11-26T12:00:00Z');
 assert.equal(next.records[0].status,'Corrigido');
 assert.equal(next.records[0].problem,'Reparo executado');
 assert.equal(next.records[0].photos[0].src,'foto nova');
 assert.equal(next.records[0].completionDate,'2026-11-26');
 assert.equal(next.pending.editing,null);
 assert.equal(next.pending.photos.length,0);
 assert.equal(next.meta.finalizedAt,'2026-11-26T12:00:00Z');
 assert.equal(original.records[0].status,'Pendente');
 assert.equal(ctx.vistoriaReportStatus(next).kind,'done');
 assert.equal(ctx.vistoriaStatusAction(next),'Reabrir vistoria');
 assert.equal(ctx.vistoriaReportStatus(original).kind,'pending');
 const clean={meta:{},records:[{tag:'A',status:'Sem pendência'}],pending:{editing:null,fields:{}}};
 assert.equal(ctx.vistoriaPrepareFinalization(clean,'2026-11-26').records[0].status,'Sem pendência');
 assert.throws(()=>ctx.vistoriaPrepareFinalization({meta:{},records:[{tag:'A',status:'Pendente'}],pending:{editing:null,fields:{tag:'B'}}},'2026-11-26'),/Salve o novo ponto/);
 assert.throws(()=>ctx.vistoriaPrepareFinalization({meta:{},records:[],pending:{editing:null,fields:{}}},'2026-11-26'),/pelo menos um ponto/);
});
test('finalização persiste no mesmo relatório, atualiza o editor e sincroniza',()=>{
 const src=file('history.js'),cloud=file('google-drive-sync.js'),html=file('index.html');
 assert.match(src,/const next=vistoriaPrepareFinalization\(previous.document,stamp\)/);
 assert.match(src,/next\.records=next\.records\.map/);
 assert.match(src,/if\(activeReportId===id\)\{reset\(\);fill\(next\);\}/);
 assert.match(src,/store\.put\(\{\.\.\.latest,updated:new Date\(\)\.toISOString\(\),document:next\}\)/);
 assert.match(src,/await refreshHistory\(\);savedEvent\(\)/);
 assert.match(cloud,/vistoriaVisible\(current,showFinalized\.value\)/);
 assert.match(cloud,/finalize\.onclick=\(\)=>setVistoriaFinalized\(item\.report_id\)/);
 assert.match(html,/"finalizedAt"\]\.includes\(k\)/);
 assert.match(file('layout.css'),/\.vistoria-status-dot\{/);
});

test('organização por área é única, respeita área explícita e preserva pontos técnicos',async()=>{
 const vm=await import('node:vm'),src=file('history.js'),code=src.slice(src.indexOf('const VISTORIA_AREA_KEY'),src.indexOf('function vistoriaRefreshAreaOptions'));
 const ctx=vm.createContext({});vm.runInContext(code,ctx);
 const rows=[{id:'a',document:{meta:{reportArea:'Moagem'},records:[{area:'Britagem'}]}},{id:'b',document:{meta:{},records:[{area:'flotação'},{area:' Flotação '}]}},{id:'c',document:{meta:{},records:[{area:'A'},{area:'B'}]}}];
 assert.equal(ctx.vistoriaReportArea(rows[0].document),'Moagem');
 assert.equal(ctx.vistoriaAreaKey(ctx.vistoriaReportArea(rows[1].document)),'flotação');
 assert.equal(ctx.vistoriaReportArea(rows[2].document),'');
 const catalog=ctx.vistoriaAreaCatalog(rows,[' MOAGEM ','moagem','Nova']);
 assert.equal(catalog.filter(a=>ctx.vistoriaAreaKey(a)==='moagem').length,1);
 const groups=ctx.vistoriaGroupRows(rows,catalog);
 assert.equal(groups.flatMap(([,g])=>g.rows).length,3);
 assert.ok(groups.some(([,g])=>g.name==='Nova'&&!g.rows.length));
 assert.equal(rows[0].document.records[0].area,'Britagem');
});
test('área de organização persistida no mesmo ID e exibida nas listas',()=>{
 const src=file('history.js'),cloud=file('google-drive-sync.js');
 assert.match(src,/meta:\{\.\.\.latest\.document\.meta,reportArea:area\}/);
 assert.match(src,/data-move-report-area/);
 assert.match(src,/vistoriaGroupRows\(rows,catalog\)/);
 assert.match(cloud,/vistoriaGroupRows\(ordered\.map/);
 assert.match(file('index.html'),/id="reportArea"/);
});


test('falha de download isolada não bloqueia outra vistoria e é recuperada no próximo ciclo',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const code=src.slice(src.indexOf('  async function syncTeam('),src.indexOf("  window.addEventListener('online'"));
 const remote=['falha','ok'].map(report_id=>({report_id,revision:1}));
 const local=new Map(),cache=new Map(),messages=[];
 const member={status:'approved',google_subject:'tech'};
 let fail=true;const subjects=[];
 const context={appUpdatePriority:false,manualReportPriority:null,teamRunning:false,accessToken:'token',navigator:{onLine:true},validToken:()=>true,queueMember:null,queueGeneration:0,rememberWeeklySubject:s=>subjects.push(s),
  teamRequest:async()=>({member}),reportRequest:async(method,id)=>{if(!id)return {reports:remote};if(id==='falha'&&fail)throw Error('Drive temporariamente indisponível');return {revision:1,document:{hash:id}};},
  rememberTeamIds:()=>{},seedNoticeIds:()=>{},newReportNotice:()=>{},localStorage:{getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v)},window:{},reports:async()=>[...local.values()],isSharedTrashReport:()=>false,showPendingQueue:async()=>{},
  db:{transaction:()=>({objectStore:()=>({get:key=>local.get(key)})})},idbReq:async v=>v,digest:async d=>d.hash,validate:()=>true,
  replaceTeamLocal:async(item,row,document)=>{local.set(item.report_id,{id:item.report_id,document});return true;},
  markTeamRenewed:()=>{},refreshHistory:async()=>{},setTeamSyncStatus:m=>messages.push(m),$:()=>null};
 vm.createContext(context);await vm.runInContext(code+';syncTeam()',context);
 assert.equal(local.size,1);assert.ok(local.has('ok'));assert.match(messages.at(-1),/Sincronização parcial/);assert.match(messages.at(-1),/ainda não recebidas: 1/);assert.match(messages.at(-1),/falha: Drive temporariamente indisponível/);
 fail=false;await vm.runInContext('syncTeam()',context);
 assert.equal(local.size,2);assert.match(messages.at(-1),/Equipe sincronizada/);assert.match(messages.at(-1),/ainda não recebidas: 0/);assert.deepEqual(subjects,['tech','tech']);
});
test('resultado de sincronização permanece separado do cadastro de equipe',()=>{
 const src=file('google-drive-sync.js');
 assert.match(src,/id="gdrive-team-sync-result"/);
 assert.match(src,/function setTeamSyncStatus\(message\)\{const status=\$\('gdrive-team-sync-result'\)/);
 assert.match(src,/gdrive-team-refresh'\)\.onclick=async\(\)=>\{await syncTeam\(\);await showTeam\(\);\}/);
 assert.doesNotMatch(src,/Sincronização solicitada\. Confira a fila/);
});


test('base antiga com foto reordenada só é recuperada com hash original comprovado',async()=>{
 const vm=await import('node:vm'),{createHash}=await import('node:crypto'),src=file('google-drive-sync.js');
 const code=src.slice(src.indexOf('  async function confirmedTeamBase('),src.indexOf('  async function syncTeam('));
 const digest=async d=>createHash('sha256').update(JSON.stringify(d)).digest('hex');
 const verify=vm.runInNewContext(code+';confirmedTeamBase',{digest,structuredClone});
 const original={meta:{title:'Teste'},records:[{photos:[{src:'data:image/jpeg;base64,AAAA',caption:'foto'}]}]};
 const returned={meta:{title:'Teste'},records:[{photos:[{caption:'foto',src:'data:image/jpeg;base64,AAAA'}]}]};
 assert.equal(await verify(returned,await digest(original)),true);
 returned.records[0].photos[0].caption='alterada';
 assert.equal(await verify(returned,await digest(original)),false);
});
test('fila automática em primeiro plano respeita conta e consulta PDF sem envio',()=>{
 const src=file('google-drive-sync.js'),worker=file('background-sync.js');
 assert.match(src,/if\(receiveOnly!==true&&window\.VistoriaBackground\?\.run\)/);
 assert.match(src,/await window\.VistoriaBackground\.run\(member\.google_subject,async\(\)=>!manualReportPriority&&!appUpdatePriority&&accessToken===runToken&&validToken\(\)&&queueMember\?\.google_subject===member\.google_subject/);
 assert.match(worker,/expectedSubject!==null&&auth\.subject!==expectedSubject/);
});

test('salvamentos consecutivos são agrupados e nenhum envio é perdido durante sincronização',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const code=src.slice(src.indexOf('  let teamRunning=false;'),src.indexOf('  function setTeamSyncStatus('));
 const timers=new Map();let next=0,called=0;
 const context=vm.createContext({navigator:{onLine:true},validToken:()=>true,fullSyncRunning:false,
  setTimeout:(cb,delay)=>{const id=++next;timers.set(id,{cb,delay});return id;},
  clearTimeout:id=>timers.delete(id),syncTeam:async()=>{called++;}});
 vm.runInContext(code,context);
 const fire=()=>{const [id,job]=timers.entries().next().value;timers.delete(id);job.cb();};
 vm.runInContext('teamRunning=true;scheduleTeamSync(500);scheduleTeamSync(500)',context);
 assert.equal(timers.size,1);fire();assert.equal(called,0);assert.equal(timers.size,1);
 vm.runInContext('teamRunning=false',context);fire();assert.equal(called,1);assert.equal(timers.size,0);
 vm.runInContext('scheduleTeamSync(500)',context);context.navigator.onLine=false;fire();assert.equal(called,1);
});

test('lixeira compartilhada tem consulta própria e exclusão definitiva local não remove dados da equipe',()=>{const src=file('google-drive-sync.js');assert.match(src,/trash-state=1/);assert.match(src,/await syncSharedTrashIndex\(member\)/);assert.match(src,/await markTeamTrash\(row.id,account,item.revision\)/);assert.match(file('trash-actions.js'),/!r.teamTrash&&!window.VistoriaTeamTrash\?\.known\(r.id\)/);assert.match(file('enhancements.js'),/Sincronizar lixeiras/);});

test('sincronização automática da equipe inclui lixeira legada sem recriar nem excluir registros ativos',async()=>{
 const vm=await import('node:vm');
 const src=readFileSync('google-drive-sync.js','utf8');
 const fn=src.slice(src.indexOf('  async function syncLegacyLocalTrash('),src.indexOf('  let equipmentSyncRunning='));
 const row=(id,extra={})=>({id,document:{records:[{}]},deletedAt:new Date().toISOString(),...extra});
 const rows=[row('new'),row('active'),row('private'),row('old',{deletedAt:'2020-01-01'}),row('shared',{teamTrash:true}),row('empty',{document:{records:[]}})];
 const calls=[],marks=[],errors=[];let refreshed=0;
 const ctx={accessToken:'token',validToken:()=>true,queueMember:{google_subject:'member'},db:{transaction:()=>({objectStore:()=>({getAll:()=>rows,get:id=>rows.find(r=>r.id===id)})})},idbReq:async v=>v,isLocalCopy:id=>id==='private',isTeamReport:()=>false,validate:()=>true,reportRequest:async(method,id,body)=>{calls.push({method,id,body});return {revision:2};},rememberTeamIds(){},markTeamTrash:async(...args)=>marks.push(args),syncSharedTrashIndex:async()=>{refreshed++},Date,Number,JSON,Set};
 vm.runInNewContext(fn,ctx);
 await ctx.syncLegacyLocalTrash({google_subject:'member'},[{report_id:'active'}],(...a)=>errors.push(a));
 assert.equal(calls.length,1);assert.equal(calls[0].id,'new');assert.equal(calls[0].body.action,'import-trash');assert.equal(calls[0].body.deletedAt,rows[0].deletedAt);assert.equal(marks.length,1);assert.equal(refreshed,1);assert.equal(errors.length,0);
 const api=readFileSync('api/team-reports.mjs','utf8');assert.match(api,/rpc\/vistoria_import_deleted_report/);assert.match(api,/!importingTrash&&!old&&revision===1/);
 assert.match(src,/Compartilhamento automático de vistorias de trabalho e lixeira da equipe ativo/);
});

test('nova vistoria salva é enviada antes dos downloads e não depende de sincronização pessoal',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const fn=src.slice(src.indexOf('      // Enviar primeiro as vistorias locais novas'),src.indexOf('      // A revisão recebida deve atualizar'));
 const doc={meta:{workOrder:'40512301'},records:[{tag:'FL05-MC5025'}]},row={id:'new',document:doc};
 const local=[row,{id:'bad',document:doc},{id:'empty',document:{records:[]}},{id:'trash',document:doc},{id:'already',document:doc}];
 const uploaded=[],errors=[],base={},notices=[],known=[],snapshots=[];
 const ctx={appUpdatePriority:false,manualReportPriority:null,receiveOnly:false,remote:[{report_id:'already'}],local,held:new Set(['trash']),queued:new Set(),isTeamReport:()=>false,localOnlyDraft:(row,previous)=>!previous&&Array.isArray(row.document?.records)&&row.document.records.length===0&&!row.document.deletedPoints?.length,baseline:base,member:{google_subject:'alex'},queueMember:{google_subject:'alex'},validToken:()=>true,accessToken:'t',runToken:'t',validate:r=>r.id!=='bad',digest:async d=>JSON.stringify(d),db:{transaction:store=>({objectStore:()=>({get:id=>store==='reports'?local.find(r=>r.id===id):null})})},idbReq:async v=>v,activeMatchesSaved:async()=>true,reportRequest:async(method,id,body)=>{uploaded.push({method,id,body});return {revision:1}},rememberTeamIds:v=>known.push(v),remoteIdsForTrash:new Set(),localStorage:{setItem(){}},key:'base',teamSent:0,teamDeferred:0,rememberTeamSnapshot:async(...a)=>snapshots.push(a),newReportNotice:(...a)=>notices.push(a),failed:(...a)=>errors.push(a)};
 await vm.runInNewContext('(async()=>{'+fn+'})()',ctx);
 assert.equal(uploaded.length,1);assert.equal(uploaded[0].id,'new');assert.equal(uploaded[0].body.revision,0);assert.equal(base.new.revision,1);assert.equal(snapshots.length,1);assert.equal(notices.length,1);assert.equal(errors.length,1);assert.equal(errors[0][0],'bad');
 assert.match(src,/await syncTeam\(\);\s*await showTeam\(\);\s*void sync\(\)/);
 assert.match(src,/else if\(sessionWanted\(\)&&navigator.onLine!==false\)void restoreSession\(\)/);
 assert.ok(src.indexOf('      // Enviar primeiro as vistorias locais novas')<src.indexOf('      // A revisão recebida deve atualizar'));
});

test('diagnóstico por aparelho é autenticado, administração restrita e nova OS tem proteção transacional',()=>{
 const api=file('api/team.mjs'),reports=file('api/team-reports.mjs'),cloud=file('google-drive-sync.js');
 assert.match(api,/action==='sync-health'/);assert.match(api,/actor_subject:identity.subject/);assert.match(api,/req.query\?\.health==='1'/);
 assert.match(api,/member.role!=='admin'/);assert.match(reports,/rpc\/vistoria_commit_unique_os/);assert.match(reports,/revision===-1/);
 assert.match(cloud,/function paintSyncCards/);assert.match(cloud,/Sem diagnóstico recebido/);assert.match(cloud,/function publishSyncHealth/);
});

test('fila automática contempla vistoria nova e verifica lixeira antes do envio em segundo plano',()=>{
 const src=file('google-drive-sync.js'),worker=file('background-sync.js');
 assert.match(src,/enqueueSharedSnapshot\(account,row,\{revision:0\},hash\)/);
 assert.match(src,/job.revision===0&&remote.some/);
 assert.match(worker,/job.revision===0&&!await creationStillLive\(job.id\)/);
 assert.match(worker,/objectStore\('draft'\).get\('deleted-report:'/);
});


test('resumo da nuvem distingue confirmações, pendências e aparelhos sem diagnóstico recente',async()=>{
 const {summarizeSyncDevices}=await import('./api/team.mjs');
 const now=Date.parse('2026-12-03T20:00:00Z');
 const clean={checked_at:'2026-12-03T19:59:00Z',pending:0,failures:0,conflicts:0,missing:0};
 assert.equal(summarizeSyncDevices([],now).state,'unconfirmed');
 assert.equal(summarizeSyncDevices([clean],now).state,'confirmed');
 assert.equal(summarizeSyncDevices([{...clean,pending:1}],now).state,'pending');
 assert.equal(summarizeSyncDevices([{...clean,checked_at:'2026-12-03T19:00:00Z'}],now).state,'stale');
 assert.equal(summarizeSyncDevices([clean,{...clean,missing:1}],now).state,'pending');
 assert.equal(summarizeSyncDevices([clean,{...clean,checked_at:'2026-12-03T19:00:00Z'}],now).state,'confirmed');
 const api=file('api/team.mjs'),cloud=file('google-drive-sync.js');
 const route=api.slice(api.indexOf("req.query?.health==='summary'"),api.indexOf("req.query?.health==='1'"));
 assert.match(route,/member\?\.status!=='approved'/);assert.match(route,/member.role==='admin'/);
 assert.match(route,/state:'invited'/);assert.match(route,/name:m.technician_name/);
 assert.ok(cloud.indexOf('createTeamSyncSummary(box);')<cloud.indexOf("if(member.role!=='admin')return;"));
});


test('alerta frontal exige confirmação de todos os serviços e preserva pendências',async()=>{
 const cloud=file('google-drive-sync.js'),api=file('api/weekly-v2.mjs'),sw=file('sw.js');
 assert.match(cloud,/function synchronizeEverything\(interactive=false\)/);
 assert.match(cloud,/const areas=await syncSharedAreas\(true\)/);assert.match(cloud,/const equipment=await syncSharedEquipment\(true\)/);
 assert.match(cloud,/const drive=await sync\(\)/);
 assert.match(cloud,/action:'sync-own-status',retry:interactive/);
 assert.match(cloud,/if\(missing.length\)throw Error/);
 assert.match(cloud,/if\(panel\)panel.hidden=ok;if\(mark\)mark.hidden=ok/);
 assert.match(cloud,/VistoriaWorkHours\?\.inHours\(\)/);
 assert.match(api,/action==='sync-own-status'/);
 assert.match(api,/actor=eq\.'\+eq\(member.google_subject\)/);
 assert.match(sw,/syncPending=tag==='vistoria-sync-pending'/);
});


test('alerta frontal sai após equipe confirmar sem ocultar conflitos ou pendências dos demais serviços',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf("  let fullSyncState="),src.indexOf("  async function notifyOwnSyncPending"));
 const context={accessToken:'t',validToken:()=>true,navigator:{onLine:true},document:{visibilityState:'visible'},$:()=>null,clearTimeout(){},setTimeout(){return 1;}};
 vm.createContext(context);vm.runInContext(block,context);
 const check=code=>vm.runInContext(code,context);
 const ok={pending:0,failures:0,conflicts:0,missing:0};
 context.ok=ok;
 check("frontOtherConfirmation={token:'t',epoch:fullSyncEpoch,at:Date.now(),ok:true};rememberFrontTeamOutcome({...ok,pending:1},'t')");
 assert.equal(check('fullSyncState'),'pending');
 check("rememberFrontTeamOutcome(ok,'t')");assert.equal(check('fullSyncState'),'confirmed');
 check("rememberFrontTeamOutcome({...ok,conflicts:1},'t')");assert.equal(check('fullSyncState'),'pending');
 check("frontOtherConfirmation.ok=false;rememberFrontTeamOutcome(ok,'t')");assert.equal(check('fullSyncState'),'pending');
 check("invalidateFullSync();rememberFrontTeamOutcome(ok,'t')");assert.equal(check('fullSyncState'),'pending');
 assert.match(src,/for\(const id of queued\)if\(!held.has\(id\)\)\{[^]*?defer\(id,/);
 assert.match(src,/frontTeamOutcome=null;team=await syncTeam\(\)/);
});

test('confirmação de equipamentos aguarda chamada concorrente e não declara sucesso com fila pendente',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  let equipmentSyncRunning='),src.indexOf('  async function syncTeam('));
 const queue=[];let calls=0,release;
 const first=new Promise(resolve=>{release=resolve;});
 const context={appUpdatePriority:false,manualReportPriority:null,accessToken:'t',validToken:()=>true,navigator:{onLine:true},fullSyncRunning:false,console:{warn(){}},setTimeout,window:{VistoriaEquipmentSync:{snapshot:async()=>({imports:[{tag:'T',area:'BV'}],operations:[...queue]}),apply:async()=>{}}},teamRequest:async()=>{calls++;if(calls===1)await first;return {equipment:[]};}};
 vm.createContext(context);vm.runInContext(block,context);
 const a=context.syncSharedEquipment(true),b=context.syncSharedEquipment(true);release();
 assert.equal(await a,true);assert.equal(await b,true);assert.equal(calls,2);
 queue.push({id:'pending'});assert.notEqual(await context.syncSharedEquipment(true),true);
 assert.match(vm.runInContext('equipmentSyncError',context),/aguardando envio/);
});

test('botão de sincronização autoriza sessão persistente e agenda somente envios da conta atual',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  function personalSessionRejection('),src.indexOf('  function recoverGoogleAuthorization('))+src.slice(src.indexOf('  async function armBackgroundSync('),src.indexOf('  async function synchronizeEverything('));
 let registered=[],jobs=[],status=200,subject='tech',confirmed=false;
 const context={persistentSessionConfirmed:true,queueMember:{google_subject:'tech'},validToken:()=>true,navigator:{serviceWorker:{getRegistration:async()=>({sync:{register:async t=>registered.push(t)}})}},window:{VistoriaBackground:{list:async()=>jobs}},fetch:async()=>({ok:status===200,status,json:async()=>status===401?{code:'SESSION_MISSING'}:{subject}}),AbortSignal,teamRequest:async()=>({member:{google_subject:'tech'}}),sessionIndicator:v=>{confirmed=v},enablePersistent:async()=>true,historyBusy:false,busy:false};
 vm.createContext(context);vm.runInContext(block,context);
 const member={google_subject:'tech'};
 jobs=[{subject:'other',state:'pending'}];assert.equal(await context.armBackgroundSync(member),true);assert.equal(registered.length,0);
 jobs.push({subject:'tech',state:'pending'});assert.equal(await context.armBackgroundSync(member),true);assert.deepEqual(registered,['vistoria-background']);
 context.persistentSessionConfirmed=false;assert.equal(await context.armBackgroundSync(member),false);
 assert.equal(await context.ensurePersistentForSync(),true);assert.equal(confirmed,true);
 subject='other';await assert.rejects(context.ensurePersistentForSync(),/diferente/);
 status=401;assert.equal(await context.ensurePersistentForSync(),false);
 status=503;await assert.rejects(context.ensurePersistentForSync(),/temporariamente/);
 assert.match(src,/if\(interactive&&!await ensurePersistentForSync\(\)\)return/);
 assert.match(src,/await queueOfflineEdits\(true\)/);
 assert.match(file('sw.js'),/result\?\.authenticated&&result.pending>0/);
});


test('botão solicita avisos no clique, verifica segundo plano e não bloqueia dados se recusado',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  let frontPermissionBusy='),src.indexOf('  function setupFrontSyncAlert('));
 const events=[];let allowed='granted',blocked=false;
 const el={open:false,fields:{},querySelector(key){return this.fields[key]||(this.fields[key]={textContent:''});}};
 const context={fullSyncRunning:false,paintFrontSyncAlert(){},validToken:()=>true,$:()=>el,Notification:{permission:'default',requestPermission:async()=>{events.push('permission');context.Notification.permission='denied';return 'denied';}},navigator:{userAgent:'Android',permissions:{query:async()=>({state:allowed})},serviceWorker:{getRegistration:async()=>({sync:{register:async tag=>{events.push(tag);if(blocked){const e=Error('blocked');e.name='NotAllowedError';throw e;}}}})}},synchronizeEverything:async interactive=>{assert.equal(interactive,true);events.push('sync');}};
 vm.createContext(context);vm.runInContext(block,context);
 await context.synchronizeFromButton();
 assert.deepEqual(events,['permission','sync','vistoria-resume']);
 assert.match(el.fields['[data-background-guide]'].textContent,/Sem restrições/);
 assert.match(el.fields['[data-background-status]'].textContent,/Avisos bloqueados/);
 assert.equal(el.open,true);
 allowed='denied';const state=await context.checkBackgroundPermissions(true);assert.equal(state.state,'denied');assert.equal(events.length,3);
 allowed='granted';blocked=true;assert.equal((await context.checkBackgroundPermissions(true)).state,'denied');
 delete context.navigator.serviceWorker;assert.equal((await context.checkBackgroundPermissions(true)).state,'unsupported');
});


test('alerta de sincronização exige 3 falhas distintas confirmadas ao longo de 2 minutos e aviso após 5 minutos',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  const FRONT_RETRY_MS='),src.indexOf('  const frontFailureGate='));
 let clock=0;
 const context={now:()=>clock};
 vm.createContext(context);vm.runInContext(block+';globalThis.gate=createFrontFailureGate(now);',context);
 const gate=context.gate;
 assert.equal(gate.status().alert,false);
 gate.record();gate.record();assert.equal(gate.status().count,1);
 clock=30000;gate.record();assert.equal(gate.status().count,2);
 clock=60000;gate.record();assert.equal(gate.status().count,3);assert.equal(gate.status().alert,false);
 clock=120000;assert.equal(gate.status().alert,false); // tempo sozinho não confirma falha
 gate.record();assert.equal(gate.status().alert,true);assert.equal(gate.status().notice,false);
 clock=300000;assert.equal(gate.status().notice,false);gate.record();assert.equal(gate.status().notice,true);
 gate.reset();assert.equal(gate.status().count,0);assert.equal(gate.status().alert,false);assert.equal(gate.status().notice,false);
 gate.record();clock+=120000;gate.record();assert.equal(gate.status().alert,false); // só duas falhas
 clock+=30000;gate.record();assert.equal(gate.status().alert,true);
 assert.match(src,/verified\|\|!diagnosis.alert/);
 assert.match(src,/frontFailureGate.status\(\).notice/);
 assert.match(src,/if\(!await waitIdle\(\)\|\|historyBusy\|\|busy\|\|!historyReady\)\{frontWaitReason=frontBlocker\(\).*?return;/);
});
test('verificações completas são espaçadas e offline, sem sessão ou em operação não contam como falha',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  async function checkFrontSync('),src.indexOf('  function createTeamSyncSummary('));
 let clock=0,failures=0,runs=0;
 const context={appUpdatePriority:false,manualReportPriority:null,frontWaitReason:'',frontBlocker:()=> 'Operação local em andamento',Date:{now:()=>clock},document:{visibilityState:'visible'},navigator:{onLine:false},frontCheckRunning:false,fullSyncRunning:false,frontPermissionBusy:false,historyBusy:false,busy:false,historyReady:true,connecting:false,lastFrontCheck:null,FRONT_RETRY_MS:30000,frontVisit:0,fullSyncState:'pending',fullSyncAt:0,sessionGeneration:1,validToken:()=>false,sessionWanted:()=>false,sessionNeedsConsent:false,sessionCheck:null,frontFailureGate:{status:()=>({notice:false}),reset(){}},noteFrontFailure:()=>failures++,paintFrontSyncAlert(){},synchronizeEverything:async()=>runs++};
 vm.createContext(context);vm.runInContext(block,context);
 await context.checkFrontSync();await context.checkFrontSync();assert.equal(failures,0);
 clock=30000;context.busy=true;await context.checkFrontSync();assert.equal(failures,0);
 context.busy=false;await context.checkFrontSync();assert.equal(failures,0);
 clock=60000;context.navigator.onLine=true;await context.checkFrontSync();assert.equal(failures,0);
 clock=90000;context.validToken=()=>true;await context.checkFrontSync();assert.equal(runs,1);
 context.fullSyncRunning=true;clock=120000;await context.checkFrontSync();assert.equal(runs,1);assert.equal(failures,0);
 context.fullSyncRunning=false;context.appUpdatePriority=true;clock=150000;await context.checkFrontSync();assert.equal(runs,1);assert.equal(failures,0);
});

test('retorno ao aplicativo reinicia tolerância e ignora falhas concluídas de uma visita antiga',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  const FRONT_RETRY_MS='),src.indexOf('  let frontTeamOutcome='));
 let clock=0;
 const context={Date:{now:()=>clock},navigator:{onLine:true},validToken:()=>true,document:{visibilityState:'visible'},fullSyncState:'pending',fullSyncDetail:'',paintFrontSyncAlert(){},resetFrontStages(){},appendSyncJournal(){}};
 vm.createContext(context);vm.runInContext(block,context);
 const exec=code=>vm.runInContext(code,context);
 exec("noteFrontFailure('offline')");clock=60000;exec("noteFrontFailure('offline')");clock=120000;exec("noteFrontFailure('offline')");
 assert.equal(exec('frontFailureGate.status().alert'),true);
 const visit=exec('frontVisit');
 context.document.visibilityState='hidden';exec('resetFrontVisit()');
 clock=180000;exec("noteFrontFailure('offline')");assert.equal(exec('frontFailureGate.status().count'),0);
 context.document.visibilityState='visible';exec('resetFrontVisit()');
 exec("noteFrontFailure('falha antiga',"+visit+")");assert.equal(exec('frontFailureGate.status().count'),0);
 exec("noteFrontFailure('offline')");assert.equal(exec('frontFailureGate.status().count'),1);
 assert.equal(exec('frontFailureGate.status().alert'),false);assert.equal(exec('lastFrontCheck'),null);
 clock=210000;exec("noteFrontFailure('offline')");clock=300000;exec("noteFrontFailure('offline')");assert.equal(exec('frontFailureGate.status().alert'),true);
 context.navigator.onLine=false;exec('resetFrontVisit()');exec("noteFrontFailure('offline')");assert.equal(exec('frontFailureGate.status().count'),0);
 context.navigator.onLine=true;context.validToken=()=>false;exec("noteFrontFailure('sem sessão')");assert.equal(exec('frontFailureGate.status().count'),0);
 assert.match(src,/visibilitychange',\(\)=>\{resetFrontVisit\(\)/);
 assert.match(src,/pageshow',event=>\{if\(event.persisted/);
});

test('diagnóstico integral não confirma registros incompatíveis nem operações de áreas não recebidas',()=>{
 const src=file('google-drive-sync.js');
 const drive=src.slice(src.indexOf('  async function sync(receiveOnly=false)'),src.indexOf('  function schedule('));
 assert.match(drive,/if \(!validate\(row\)\)\{invalid\+\+;continue;\}/);
 assert.match(drive,/hadErrors=conflicts>0\|\|invalid>0/);
 assert.match(src,/vistoriaAreaSyncSnapshot\(\).operations.length\)throw Error/);
 assert.match(src,/if\(!await waitIdle\(\)\|\|historyBusy\|\|busy\)return;\s*if\(appUpdatePriority(?:\|\|manualReportPriority)?\)return;\s*markFrontStage\(4,'running'\);enabled=true;const drive=await sync\(\)/);
 assert.match(src,/if\(!fullSyncRunning&&!teamRunning&&teamSyncTimer===null/);
});

test('aparelhos sem comunicação recente preservam histórico de pendências sem acusar falha atual',async()=>{
 const {summarizeSyncDevices}=await import('./api/team.mjs');
 const now=Date.parse('2026-12-03T20:00:00Z');
 const current={checked_at:'2026-12-03T19:59:00Z',pending:0,failures:0,conflicts:0,missing:0};
 const old={...current,checked_at:'2026-12-03T19:00:00Z',conflicts:2};
 const result=summarizeSyncDevices([current,old],now);
 assert.equal(result.state,'confirmed');assert.equal(result.old_pending,true);
 assert.equal(summarizeSyncDevices([old],now).state,'stale');
 assert.equal(result.devices[0].state,'confirmed');assert.equal(result.devices[1].state,'stale');assert.equal(result.devices[1].last_pending,true);
 assert.equal(summarizeSyncDevices([old,{...current,conflicts:1}],now).state,'pending');
 assert.doesNotMatch(JSON.stringify(result),/device_id|actor_subject/);
});
test('diagnóstico tem progresso por confirmação e limites de rede sem desbloqueio artificial',()=>{
 const src=file('google-drive-sync.js');
 assert.match(src,/frontStages.filter\(x=>x.state==='ok'\).length/);
 assert.match(src,/vistoria-last-sync:/);
 assert.match(src,/signal:opts.signal\|\|AbortSignal.timeout\(60000\)/);
 assert.match(src,/signal:AbortSignal.timeout\(45000\)/);
 assert.match(src,/signal:AbortSignal.timeout\(120000\)/);
 assert.match(src,/markFrontStage\(5,weeklyOk\?'ok':'pending'\)/);
 assert.match(src,/frontStages.map\(x=>x.state==='running'\?\{...x,state:'pending'\}/);
 assert.match(file('pwa.js'),/home\?\.hidden===false&&\(!hours\|\|hours.hidden===true\)/);
 assert.match(file('pwa.js'),/cloud\?\.setUpdatePriority\?\.\(true\)/);assert.match(file('pwa.js'),/if\(cloud\?\.isSyncBusy\?\.\(\)/);
});

test('histórico técnico é limitado, isolado por conta e não grava dados das vistorias',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  function syncJournalKey('),src.indexOf('  function markFrontStage('));
 const storage=new Map();let clock=1000;
 const ctx={queueMember:{google_subject:'A'},frontStages:[{name:'Google Drive / fotos',state:'pending'}],Date:{now:()=>clock},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}};
 vm.createContext(ctx);vm.runInContext(block,ctx);
 ctx.appendSyncJournal('failed','Erro de integridade do relatório ID-secreto');
 ctx.appendSyncJournal('failed','Erro de integridade do relatório ID-secreto');
 assert.equal(ctx.readSyncJournal().length,1);assert.equal(ctx.readSyncJournal()[0].reason,'Integridade ou confirmação');
 assert.doesNotMatch(JSON.stringify(ctx.readSyncJournal()),/ID-secreto/);
 for(let i=0;i<45;i++){clock+=31000;ctx.appendSyncJournal('attempt');}
 assert.equal(ctx.readSyncJournal().length,40);
 ctx.queueMember={google_subject:'B'};assert.equal(ctx.readSyncJournal().length,0);
});
test('hash canônico inclui fotos e independe da ordem das chaves',async()=>{
 const {reportContentHash}=await import('./team-drive.mjs');
 const a={meta:{title:'Teste'},records:[{photos:[{src:'data:image/png;base64,AAAA',caption:'foto'}]}]};
 const b={records:[{photos:[{caption:'foto',src:'data:image/png;base64,AAAA'}]}],meta:{title:'Teste'}};
 assert.equal(reportContentHash(a),reportContentHash(b));
 b.records[0].photos[0].src='data:image/png;base64,BBBB';
 assert.notEqual(reportContentHash(a),reportContentHash(b));
 const drive=file('team-drive.mjs'),api=file('api/team-reports.mjs'),cloud=file('google-drive-sync.js');
 assert.match(drive,/contentSha256:reportContentHash\(document\)/);
 assert.match(drive,/reportContentHash\(doc\)!==packet.contentSha256/);
 assert.match(api,/content_sha256:createHash\('sha256'\)/);
 assert.match(cloud,/await digest\(document\)!==d.content_sha256/);
 assert.match(cloud,/result.content_sha256!==hash/);
});

test('lixeira exige índice válido e identifica registros excluídos ainda ativos sem apagá-los',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  function validTrashIndex('),src.indexOf('  async function syncSharedTrashIndex('));
 const ctx={};vm.createContext(ctx);vm.runInContext(block,ctx);
 const deleted={report_id:'abc-123',revision:2,deleted_at:'2026-12-03T12:00:00Z'};
 assert.equal(ctx.validTrashIndex([deleted]),true);assert.equal(ctx.validTrashIndex([deleted,deleted]),false);
 assert.equal(ctx.validTrashIndex([{...deleted,revision:0}]),false);assert.equal(ctx.validTrashIndex([{...deleted,deleted_at:'inválida'}]),false);
 const local=[{id:'abc-123',document:{meta:{title:'Preservar'}}},{id:'def'}];
 assert.equal(ctx.unresolvedTrashCount([deleted],local),1);assert.equal(local.length,2);
 assert.equal(ctx.unresolvedTrashCount([deleted],[local[1]]),0);
});
test('consultas ociosas usam intervalos maiores e apontamentos precedem relatórios pesados',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  function syncPollDelay('),src.indexOf('  let teamLive='));
 const ctx={fullSyncState:'confirmed'};vm.createContext(ctx);vm.runInContext(block,ctx);
 assert.equal(ctx.syncPollDelay(true,true),120000);assert.equal(ctx.syncPollDelay(true,false),60000);
 assert.equal(ctx.syncPollDelay(false,false),10000);assert.equal(ctx.catalogPollDelay(),120000);
 ctx.fullSyncState='pending';assert.equal(ctx.catalogPollDelay(),15000);
 const cycle=src.slice(src.indexOf('  async function synchronizeEverything('),src.indexOf('  async function checkFrontSync('));
 assert.ok(cycle.indexOf("weeklyRequest('POST'")<cycle.indexOf('let team=await syncTeam()'));
 assert.match(src,/vistoria-sync-version:/);
 assert.match(src,/void checkFrontSync\(\)/);
});
test('diagnóstico detalhado por aparelho é reservado à administração',async()=>{
 const {summarizeSyncDevices}=await import('./api/team.mjs');const now=Date.parse('2026-12-03T20:00:00Z');
 const d={checked_at:'2026-12-03T19:59:00Z',pending:2,failures:1,conflicts:0,missing:3,device_id:'private'};
 assert.equal(summarizeSyncDevices([d],now).devices[0].counts,undefined);
 const admin=summarizeSyncDevices([d],now,true).devices[0];
 assert.deepEqual(admin.counts,{pending:2,failures:1,conflicts:0,missing:3});
 assert.doesNotMatch(JSON.stringify(admin),/private|device_id/);
});
test('envio grande consulta bytes confirmados antes de retomar após falha de rede',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  async function resumableUpload('),src.indexOf('  async function createData('));
 const ranges=[];let calls=0;
 const ctx={Blob,AbortSignal,UPLOAD:'https://example.invalid',accessToken:'test',assertReady(){},request:async()=>({headers:{get:()=> 'https://example.invalid/session'}}),
 fetch:async(url,opts)=>{ranges.push(opts.headers['Content-Range']);calls++;if(calls===1)throw Error('network');if(calls===2)return {ok:false,status:308,headers:{get:()=> 'bytes=0-4194303'}};return {ok:true,json:async()=>({id:'stored'})};}};
 vm.createContext(ctx);vm.runInContext(block,ctx);
 const result=await ctx.resumableUpload(null,new Blob([new Uint8Array(5000000)]),'image/png',{});
 assert.equal(result.id,'stored');assert.deepEqual(ranges,['bytes 0-4194303/5000000','bytes */5000000','bytes 4194304-4999999/5000000']);
});


test('diagnóstico separa vistorias e lixeira sem confirmar índice não verificado',()=>{
 const src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  function frontTrashOK('),src.indexOf('  function markTeamStages('));
 const check=new Function(block+';return {frontTrashOK,frontReportsOK};')();
 const result={pending:1,failures:1,conflicts:0,missing:0,trash:{checked:true,pending:1,failures:1}};
 assert.equal(check.frontReportsOK(result),true);assert.equal(check.frontTrashOK(result),false);
 assert.equal(check.frontTrashOK({...result,trash:{checked:false,pending:0,failures:0}}),false);
 assert.equal(check.frontReportsOK({...result,missing:1}),false);
 assert.match(src,/const state=indexed\|\|await teamState\(row.id\)/);
 assert.match(src,/firstTeamLocal!==await digest\(await reports\(\)\)/);
 assert.match(src,/if\(retryTeamOnly\)/);
});


test('recuperação da revisão-base usa somente snapshot da conta com revisão e hash comprovados',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  async function recoverVerifiedTeamBase('),src.indexOf('  async function prepareTeamPatch('));
 let cached={revision:4,hash:'original',document:{hash:'original'}},calls=[];
 const ctx={accessToken:'t',validToken:()=>true,queueMember:{google_subject:'a'},teamSnapshotKey:(a,id)=>a+':'+id,db:{transaction:()=>({objectStore:()=>({get:()=>cached})})},idbReq:async v=>v,confirmedTeamBase:async(d,h)=>d.hash===h,reportRequest:async(...args)=>{calls.push(args);return {revision:4,document:{hash:'original'}};}};
 vm.createContext(ctx);vm.runInContext(block,ctx);
 assert.equal((await ctx.recoverVerifiedTeamBase('a','r',{revision:4,hash:'original'})).source,'local');assert.equal(calls.length,0);
 cached.document.hash='alterado';
 assert.equal((await ctx.recoverVerifiedTeamBase('a','r',{revision:4,hash:'original'})).source,'remote');assert.equal(calls.length,1);
 assert.equal(await ctx.recoverVerifiedTeamBase('b','r',{revision:4,hash:'original'}),null);
 ctx.reportRequest=async()=>({revision:4,document:{hash:'errado'}});
 assert.equal(await ctx.recoverVerifiedTeamBase('a','r',{revision:4,hash:'original'}),null);
});
test('fila em conflito só recebe confirmação por conteúdo exato na revisão atual ou histórica',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  async function verifiedQueuedReceipt('),src.indexOf('  async function prepareTeamPatch('));
 const ctx={accessToken:'t',validToken:()=>true,queueMember:{google_subject:'a'},confirmedTeamBase:async(d,h)=>d.hash===h,reportRequest:async(...a)=>({revision:a[5],document:{hash:a[5]===5?'queued':'newer'}})};
 vm.createContext(ctx);vm.runInContext(block,ctx);
 const job={id:'r',subject:'a',revision:4,hash:'queued'},item={report_id:'r',revision:8};
 assert.equal((await ctx.verifiedQueuedReceipt(job,item,'a','t')).revision,5);
 assert.equal(await ctx.verifiedQueuedReceipt({...job,hash:'absent'},item,'a','t'),null);
 assert.equal(await ctx.verifiedQueuedReceipt({...job,subject:'b'},item,'a','t'),null);
});

test('adiamento identifica a vistoria, preserva edição e informa a causa no diagnóstico',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const code=src.slice(src.indexOf('const defer=(id,reason)=>'),src.indexOf('    const failed=(id,e)=>'));
 const ctx={teamDeferred:0,deferredDetails:[],syncRecordFailures:new Map()};vm.createContext(ctx);vm.runInContext(code+"defer('vistoria-1','Editor ainda não salvo');",ctx);
 assert.equal(ctx.teamDeferred,1);assert.equal(ctx.deferredDetails[0],'vistoria-1: Editor ainda não salvo');assert.equal(ctx.syncRecordFailures.get('vistoria-1'),'Editor ainda não salvo');
 assert.match(src,/details:\[\.\.\.failures,\.\.\.deferredDetails,\.\.\.conflictFields\]/);
 assert.match(src,/fullSyncState==='confirmed'&&frontStages.every\(x=>x.state==='ok'\)/);
 assert.match(src,/Última confirmação anterior:/);
 assert.match(src,/syncRecordFailures.get\(item.id\)\|\|states.get\(item.id\)/);
});

test('rascunho novo sem pontos não entra no Drive ou na fila, mas registros compartilhados e exclusões são preservados',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const snippet=src.slice(src.indexOf('  function localOnlyDraft('),src.indexOf('  function validate(row)'));
 const isDraft=vm.runInNewContext(snippet+';localOnlyDraft',{isTeamReport:id=>id==='shared'});
 const row={id:'new',document:{records:[],pending:{fields:{tag:'TAG'}}}};
 assert.equal(isDraft(row,null),true);
 assert.equal(isDraft({...row,id:'shared'},null),false);
 assert.equal(isDraft(row,{revision:1}),false);
 assert.equal(isDraft({...row,document:{records:[],deletedPoints:[{}]}},null),false);
 assert.equal(isDraft({...row,document:{records:[{}]}},null),false);
 assert.match(src,/if \(isTeamReport\(row.id\)\|\|localOnlyDraft\(row,null\)\) continue;/);
 assert.match(src,/if\(localOnlyDraft\(item,prev\)\)\{states.set\(item.id,'Rascunho local/);
});

test('limpeza após 24h atinge somente rascunho local abandonado e preserva registro recuperável',async()=>{
 const vm=await import('node:vm'),src=file('history.js');
 const snippet=src.slice(src.indexOf('function vistoriaLocalDraft('),src.indexOf('let draftCleanupRunning='));
 const expired=vm.runInNewContext(snippet+';vistoriaDraftExpired',{window:{VistoriaTeamTrash:{known:id=>id==='shared'}}});
 const now=Date.parse('2026-12-04T12:00:00Z'),row={id:'local',updated:'2026-12-03T12:00:00Z',document:{records:[],pending:{fields:{tag:'TAG'}}}},none=new Set();
 assert.equal(expired(row,now,none,null),true);
 assert.equal(expired(row,now-1,none,null),false);
 assert.equal(expired(row,now,none,'local'),false);
 assert.equal(expired(row,now,new Set(['local']),null),false);
 assert.equal(expired({...row,id:'shared'},now,none,null),false);
 assert.equal(expired({...row,updated:'invalid'},now,none,null),false);
 assert.equal(expired({...row,document:{records:[{}]}},now,none,null),false);
 assert.equal(expired({...row,document:{records:[],deletedPoints:[{}]}},now,none,null),false);
 assert.equal(expired({...row,document:{records:[],meta:{finalizedAt:'2026-12-03'}}},now,none,null),false);
 assert.equal(expired({...row,document:{records:[],pending:{editing:0}}},now,none,null),false);
 assert.equal(expired({...row,document:{records:[],pending:{fields:{problem:'observação'},photos:[{src:'foto'}]}}},now,none,null),true);
 assert.match(src,/row.id===currentId\|\|trashIds.has\(row.id\)/);
 assert.match(src,/vistoria-google-drive:syncMap:/);
 assert.match(src,/team-sync-base:\|team-conflict:/);
 assert.match(src,/if\(row&&\(consultation\|\|JSON\.stringify\(row\.document\)===JSON\.stringify\(snapshot\)\)\)\{/);
 assert.match(src,/if\(changed\)savedEvent\(\)/);
 assert.match(src,/trash.put\(\{\.\.\.row,deletedAt:new Date\(now\).toISOString\(\),draftExpired:true\}\)/);
 assert.match(src,/window.VistoriaBackground.list\(\)/);
 assert.match(src,/await expireLocalDrafts\(\{startup:true\}\)/);
});

test('rascunhos locais não ficam bloqueados por checagens de login ou marca de cópia local',async()=>{
 const vm=await import('node:vm'),src=file('history.js');
 const snippet=src.slice(src.indexOf('function vistoriaDraftSyncBusy('),src.indexOf('let draftCleanupRunning='));
 const storage={'vistoria-team-known-ids':'["shared","local-copy"]','vistoria-team-local-copy-ids':'["local-copy"]'};
 const cloud={isReportSyncBusy:()=>false,isSyncBusy:()=>true};
 const helpers=vm.runInNewContext(snippet+';({busy:vistoriaDraftSyncBusy,protectedIds:vistoriaDraftProtectedIds})',{window:{VistoriaGoogleDrive:cloud},localStorage:{getItem:key=>storage[key]}});
 assert.equal(helpers.busy(),false);
 cloud.isReportSyncBusy=()=>true;assert.equal(helpers.busy(),true);
 assert.deepEqual([...helpers.protectedIds()],['shared']);
 const drive=file('google-drive-sync.js');
 assert.match(drive,/isReportSyncBusy:\(\)=>running\|\|teamRunning\|\|fullSyncRunning/);
 assert.match(drive,/finally\{teamRunning=false;window.VistoriaScheduleDraftCleanup\?\.\(\);\}/);
 assert.match(src,/historyReady=true;await persistCurrent\(\);scheduleDraftCleanup\(\)/);
});

test('indicador distingue confirmação recente, conflito em outro aparelho e histórico antigo',async()=>{
 const {summarizeSyncDevices}=await import('./api/team.mjs');
 const now=Date.parse('2026-12-04T14:50:00Z');
 const clean={checked_at:'2026-12-04T14:49:59Z',pending:0,failures:0,conflicts:0,missing:0};
 const issue={...clean,checked_at:'2026-12-04T14:48:00Z',conflicts:2};
 const mixed=summarizeSyncDevices([clean,issue],now);
 assert.equal(mixed.state,'pending');assert.deepEqual(mixed.device_counts,{confirmed:1,pending:1,stale:0});
 const after=summarizeSyncDevices([clean,issue],now+181000);
 assert.equal(after.state,'confirmed');assert.equal(after.old_pending,true);assert.deepEqual(after.device_counts,{confirmed:1,pending:0,stale:1});
 assert.equal(after.confirmed_at,clean.checked_at.replace('Z','.000Z'));
 assert.equal(summarizeSyncDevices([issue],now).confirmed_at,null);
 const ui=file('google-drive-sync.js');assert.match(ui,/Sincronização parcial — outro aparelho com pendências/);assert.match(ui,/última leitura com pendências/);
});

test('diagnóstico alterado não fica preso no intervalo de 30 segundos e envios mantêm ordem',async()=>{
 const vm=await import('node:vm');
 const source=file('google-drive-sync.js');
 const start=source.indexOf('let syncRecordFailures=new Map(),lastHealthReport=0,');
 const end=source.indexOf('function paintSyncCards',start);
 assert.ok(start>=0&&end>start);
 const sent=[];let release;
 const context={accessToken:'token',queueGeneration:1,queueMember:{google_subject:'a'},validToken:()=>true,localStorage:{getItem:()=> 'device'},teamRequest:async(_,body)=>{sent.push(body.pending);if(sent.length===1)await new Promise(resolve=>{release=resolve;});}};
 const publish=vm.runInNewContext(source.slice(start,end)+';publishSyncHealth',context);
 const member={google_subject:'a'},counts={pending:1,failures:0,conflicts:0,missing:0};
 const first=publish(member,counts),second=publish(member,{...counts,pending:0});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(sent,[1]);release();await Promise.all([first,second]);
 assert.deepEqual(sent,[1,0]);
 await publish(member,{...counts,pending:0});assert.deepEqual(sent,[1,0]);
 context.queueMember={google_subject:'b'};await publish(member,counts);assert.deepEqual(sent,[1,0]);
});

 test('sincronização inteligente conclui autosave antes de consultar a equipe, sem remover guarda',()=>{
 const src=file('google-drive-sync.js'),start=src.indexOf('  async function syncTeam('),end=src.indexOf('const {member}=await teamRequest();',start),block=src.slice(start,end);
 assert.match(block,/if\(saveTimer\)await persistCurrent\(\);else await persistQueue/);
 assert.match(src,/if\(saveTimer\|\|historyBusy\|\|busy\|\|!historyReady\)\{reason\(/);
 assert.match(src,/if\(active&&!await activeMatchesSaved\(item.report_id,localHash\)\)\{defer/);
 assert.match(src,/não é falha de envio/);
 });

 test('histórico possui filtros próprios mesmo sem improvements.js',async()=>{
 const vm=await import('node:vm'),src=file('history.js');
 const snippet=src.slice(src.indexOf('function vistoriaHistoryMatchesFilters('),src.indexOf('function renderHistory(){'));
 const fields={filterStatus:{value:'__all'},filterArea:{value:''},filterPriority:{value:''}};
 const fn=vm.runInNewContext(snippet+';vistoriaHistoryMatchesFilters',{$:k=>fields[k],vistoriaReportArea:d=>d.meta?.reportArea||'',vistoriaPointMatchesSituation:(p,s)=>!s?p.status!=='Corrigido':p.status===s});
 const d={meta:{reportArea:'BV'},records:[{area:'Britagem',priority:'Alta',status:'Pendente'}]};
 assert.equal(fn(d,'__all'),true);fields.filterArea.value='DW';assert.equal(fn(d,'__all'),false);
 fields.filterArea.value='BV';assert.equal(fn(d,'Pendente'),true);fields.filterPriority.value='Baixa';assert.equal(fn(d,'Pendente'),false);
 fields.filterArea.value='';fields.filterPriority.value='';assert.equal(fn({records:[]},'__all'),true);
 assert.doesNotMatch(src,/\bmatchesFilters\(r\.document/);
 assert.match(file('sw.js'),/if\(saved\)return saved;/);
 });

 test('editor checks exact durable values and rejects changes during asynchronous hashing',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  function sameEditorDocument('),src.indexOf('  // Renovação atômica:'));
 let live={a:1,b:[2,3]},row={id:'a',document:{b:[2,3],a:1}};
 const context={activeReportId:'a',saveTimer:null,historyBusy:false,busy:0,historyReady:true,data:()=>live,digest:async d=>JSON.stringify(d),db:{transaction:()=>({objectStore:()=>({get:()=>row})})},idbReq:async x=>x};
 const guard=vm.runInNewContext(block+';activeMatchesSaved',context);
 assert.equal(await guard('a',JSON.stringify(row.document)),true);
 live={a:1,b:[3,2]};assert.equal(await guard('a',JSON.stringify(row.document)),false);
 live={a:1,b:[2,3]};assert.equal(await guard('a','wrong hash'),false);
 context.digest=async d=>{context.saveTimer=1;return JSON.stringify(d);};
 assert.equal(await guard('a',JSON.stringify(live)),false);
 context.saveTimer=null;context.digest=async d=>{live={a:9,b:[2,3]};return JSON.stringify(d);};
 const before=JSON.stringify(live);assert.equal(await guard('a',before),false);
 });
 test('recuperação automática tem limite e preserva a classificação de conflito real',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  let editorRecoveryState=null;'),src.indexOf('  function syncReportLabel('));
 const retries=[],context={accessToken:'t',validToken:()=>true,navigator:{onLine:true},queueMember:{google_subject:'tech'},editorSyncIssue:s=>s==='editor'?'a':null,frontTrashOK:t=>t.trash?.checked===true,scheduleTeamSync:d=>retries.push(d)};
 const retry=vm.runInNewContext(block+';scheduleEditorRecovery',context),team={pending:1,failures:0,conflicts:0,missing:0,details:['editor'],trash:{checked:true}};
 for(let i=0;i<5;i++)retry(team,'t');
 assert.deepEqual(retries,[1500,3000,4500]);
 retry({...team,conflicts:1},'t');assert.equal(retries.length,3);
 retry(team,'t');assert.equal(retries.length,4);
 context.queueMember.google_subject='other';retry(team,'t');assert.equal(retries.length,5);
 context.navigator.onLine=false;retry(team,'t');assert.equal(retries.length,5);
 });

 test('projeção de rotina não é edição quando origem e formulário são comprovadamente os mesmos',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  function sameEditorDocument('),src.indexOf('  // Renovação atômica:'));
 const context={activeReportId:'a',saveTimer:null,historyBusy:false,busy:0,historyReady:true};
 let source={meta:{workOrder:'40538289'},records:[{tag:'CF14B'}],pending:{fields:{area:''}}};
 let rendered=JSON.parse(JSON.stringify(source));rendered.pending.fields.area='BV';
 let live=rendered,row={id:'a',document:source};
 Object.assign(context,{data:()=>live,digest:async d=>JSON.stringify(d),db:{transaction:()=>({objectStore:()=>({get:()=>row})})},idbReq:async x=>x});
 const f=vm.runInNewContext(block+';({rememberEditorProjection,activeMatchesSaved,editorMatchesStoredDocument})',context);
 const hash=JSON.stringify(source);
 assert.equal(await f.activeMatchesSaved('a',hash),false);
 f.rememberEditorProjection('a',source,rendered);
 assert.equal(await f.activeMatchesSaved('a',hash),true);
 assert.equal(f.editorMatchesStoredDocument('b',live,source),false);
 live=JSON.parse(JSON.stringify(rendered));live.records[0].tag='OUTRO';assert.equal(await f.activeMatchesSaved('a',hash),false);
 live=rendered;row={id:'a',document:{...source,meta:{workOrder:'OUTRA'}}};assert.equal(await f.activeMatchesSaved('a',hash),false);
 row={id:'a',document:source};context.saveTimer=1;assert.equal(await f.activeMatchesSaved('a',hash),false);
 assert.match(file('form-wizard.js'),/VistoriaEditorView\?\.remember\?\.\(activeReportId,source,data\(\)\)/);
 assert.match(src,/vistoria-dirty',\(\)=>\{editorProjection=null;\}/);
 });

test('consultar uma vistoria não altera a revisão nem dispara evento de envio',async()=>{
 const vm=await import('node:vm'),src=file('history.js');
 const code=src.slice(src.indexOf('let persistQueue=Promise.resolve();'),src.indexOf('function save(){'));
 const saved={id:'a',updated:'original',document:{meta:{number:'OS'},records:[{tag:'TAG'}],pending:{fields:{area:''}}}};
 let row=structuredClone(saved),live=structuredClone(saved.document),viewSource=structuredClone(saved.document),events=0,reportWrites=0,draftWrites=0;
 live.pending.fields.area='BV';
 const context={activeReportId:'a',historyReady:true,saveTimer:null,clearTimeout(){},structuredClone,data:()=>live,hasContent:()=>true,window:{VistoriaEditorView:{source:()=>viewSource}},db:{transaction:()=>{
  const requests=[];let done;
  const store={get:()=>{const r={result:row};requests.push(r);return r;},put:r=>{row=r;reportWrites++;},delete:()=>{row=null;reportWrites++;}};
  const draft={get:()=>{const r={result:undefined};requests.push(r);return r;},put:()=>{draftWrites++;}};
  const tx={objectStore:k=>k==='reports'?store:draft,complete:()=>{while(requests.length)requests.shift().onsuccess();}};
  return tx;
 }},transactionDone:async tx=>tx.complete(),$:()=>({}),refreshHistory:async()=>{},savedEvent:()=>events++,updateWeeklyVistoriaReturn(){},maybeReturnFinalizedWeekly(){},reset(){},fill(d){live=d;}};
 const persist=vm.runInNewContext(code+';persistCurrent',context);
 await persist();assert.deepEqual(row,saved);assert.equal(reportWrites,0);assert.equal(events,0);assert.equal(draftWrites,1);
 viewSource=null;live=structuredClone(saved.document);live.records[0].tag='NOVO';await persist();assert.equal(row.document.records[0].tag,'NOVO');assert.equal(reportWrites,1);assert.equal(events,1);
 viewSource=structuredClone(row.document);live=structuredClone(row.document);row={...row,document:{...row.document,records:[{tag:'OUTRO TÉCNICO'}]}};await persist();assert.equal(row.document.records[0].tag,'OUTRO TÉCNICO');assert.equal(reportWrites,1);assert.equal(events,1);
 assert.match(file('form-wizard.js'),/if\(!restore&&editing===null&&\$\('tag'\)\.value\.trim\(\)\)weeklyCatalogTag/);
});

test('selecionar ponto salvo para olhar não cria alteração; recuperação legada exige todos os valores',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const code=src.slice(src.indexOf('  function sameEditorDocument('),src.indexOf('  // Renovação atômica:'));
 const stored={meta:{workOrder:'40538289'},records:[{tag:'CF14B',area:'BV',status:'Pendente',photos:[{src:'data:image/x',caption:'antes'}]}],pending:{editing:null,fields:{tag:'',area:'',status:'Pendente'},photos:[]}};
 let live=structuredClone(stored),row={id:'a',document:stored};
 const ctx={activeReportId:'a',historyReady:true,busy:0,historyBusy:false,saveTimer:null,editing:null,historyItems:[row],structuredClone,data:()=>live,digest:async d=>JSON.stringify(d),db:{transaction:()=>({objectStore:()=>({get:()=>row})})},idbReq:async x=>x};
 const f=vm.runInNewContext(code+';({beginPointConsultation,finishPointConsultation,activeMatchesSaved,unchangedPointConsultation,consultationSource})',ctx);
 const ticket=f.beginPointConsultation();
 const point=stored.records[0];live.pending={editing:0,fields:{tag:point.tag,area:point.area,status:point.status},photos:structuredClone(point.photos)};ctx.editing=0;
 assert.equal(f.finishPointConsultation(ticket,0),true);assert.equal(await f.activeMatchesSaved('a',JSON.stringify(stored)),true);
 assert.equal(f.unchangedPointConsultation(live,stored),true);
 live.pending.fields.status='Corrigido';assert.equal(f.unchangedPointConsultation(live,stored),false);assert.equal(await f.activeMatchesSaved('a',JSON.stringify(stored)),false);
 live.pending.fields.status='Pendente';live.pending.photos[0].caption='alterada';assert.equal(f.unchangedPointConsultation(live,stored),false);
 live.pending.photos=structuredClone(point.photos);live.meta.workOrder='OUTRA';assert.equal(f.unchangedPointConsultation(live,stored),false);
 assert.match(file('edit-saved.js'),/window\.VistoriaEditorView\?\.finishPoint\?\.\(ticket,i\)/);assert.match(file('edit-saved.js'),/editSession=\{id:activeReportId/);
});

test('recovery saves a verified editor only and never overwrites a newer local row',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js'),code=src.slice(src.indexOf('  function sameEditorDocument('),src.indexOf('  // Renovação atômica:'));
 const origin={meta:{number:'OS'},records:[{tag:'CF14B'}],pending:{editing:null,fields:{tag:''},photos:[]}};
 let row={id:'a',document:structuredClone(origin)},live=structuredClone(origin),calls=[];
 const ctx={activeReportId:'a',historyReady:true,historyBusy:false,busy:0,saveTimer:null,structuredClone,data:()=>live,db:{transaction:()=>({objectStore:()=>({get:()=>row})})},idbReq:async x=>x,persistCurrent:async o=>{calls.push(o);return true;}};
 const f=vm.runInNewContext(code+';({rememberEditorProjection,rememberDurableEditor,recoverEditorCheckpoint})',ctx);
 f.rememberEditorProjection('a',origin,origin);assert.equal(await f.recoverEditorCheckpoint(),false);
 live=structuredClone(origin);live.records[0].tag='EDITADO';assert.equal(await f.recoverEditorCheckpoint(),true);assert.equal(calls.length,1);assert.equal(calls[0].expected,JSON.stringify(origin));
 row={id:'a',document:{...origin,records:[{tag:'OUTRO'}]}};assert.equal(await f.recoverEditorCheckpoint(),false);assert.equal(calls.length,1);
 row={id:'a',document:origin};ctx.saveTimer=1;assert.equal(await f.recoverEditorCheckpoint(),false);ctx.saveTimer=null;ctx.activeReportId='b';assert.equal(await f.recoverEditorCheckpoint(),false);
 assert.match(file('history.js'),/JSON\.stringify\(row\.document\)!==recovery\.expected/);
 assert.match(file('history.js'),/if\(recoverySkipped\|\|\(recovery&&blocked\)\)return false/);
});

test('consulta comprovadamente intacta acompanha nova revisão local sem gravar nem perder edição',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js'),code=src.slice(src.indexOf('  function sameEditorDocument('),src.indexOf('  // Renovação atômica:'));
 const original={meta:{number:'OS'},records:[{tag:'CF14B',problem:'Original',photos:[]}],pending:{editing:null,fields:{tag:''},photos:[]}};
 const newer=structuredClone(original);newer.records[0].problem='Atualizado por outro técnico';
 let row={id:'a',document:newer},live=structuredClone(original),reloads=0,writes=0;
 const ctx={activeReportId:'a',historyReady:true,historyBusy:false,busy:0,saveTimer:null,structuredClone,data:()=>live,db:{transaction:()=>({objectStore:()=>({get:()=>row})})},idbReq:async x=>x,validate:()=>true,persistCurrent:async()=>{writes++;return true;},reset(){},fill(d){reloads++;live=d;},$:()=>null};
 const f=vm.runInNewContext(code+';({rememberEditorProjection,rememberDurableEditor,recoverEditorCheckpoint,editorDifferencePaths,canRefreshUneditedEditor})',ctx);
 f.rememberEditorProjection('a',original,live);
 assert.equal(await f.recoverEditorCheckpoint(),true);assert.equal(reloads,1);assert.equal(writes,0);assert.deepEqual(live,newer);
 live=structuredClone(original);live.records[0].problem='Minha edição';f.rememberEditorProjection('a',original,original);assert.equal(await f.recoverEditorCheckpoint(),false);assert.equal(reloads,1);assert.equal(writes,0);
 assert.deepEqual(Array.from(f.editorDifferencePaths(live,newer)),['records.1.problem']);
 live=structuredClone(original);f.rememberDurableEditor('a',original);ctx.saveTimer=1;assert.equal(await f.recoverEditorCheckpoint(),false);ctx.saveTimer=null;ctx.activeReportId='b';assert.equal(await f.recoverEditorCheckpoint(),false);
});

test('v254: campos opcionais legados vazios nao reabrem pendencia, sem relaxar revisao ou perder edicao',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js'),code=src.slice(src.indexOf('  function sameEditorDocument('),src.indexOf('  // Renovação atômica:'));
 const stored={version:1,meta:{number:'40538289'},records:[{tag:'FL05-MC4530-CF14B',photos:[{src:'fixture',caption:'Original'}]}],pending:{editing:null,fields:{tag:''},photos:[]}};
 const rendered=structuredClone(stored),metaKeys=['sourcePdf','sourcePdfName','sourcePdfRecovered'],pendingKeys=['completionDate','completionWork','completionBy','analysisHistory','analysisDraft'];
 for(const k of metaKeys)rendered.meta[k]='';
 for(const k of pendingKeys)rendered.pending.fields[k]='';
 let row={document:stored},live=structuredClone(stored);
 const ctx={activeReportId:'a',historyReady:true,historyBusy:false,busy:0,saveTimer:null,structuredClone,data:()=>live,db:{transaction:()=>({objectStore:()=>({get:()=>row})})},idbReq:async x=>x,digest:async x=>JSON.stringify(x)};
 const f=vm.runInNewContext(code+';({activeMatchesSaved,consultationSource})',ctx),hash=JSON.stringify(stored);
 assert.equal(await f.activeMatchesSaved('a',hash),true);
 live=structuredClone(rendered);assert.equal(await f.activeMatchesSaved('a',hash),true);
 assert.equal(JSON.stringify(f.consultationSource('a',live)),hash);
 for(const [path,keys] of [['meta',metaKeys],['pending',pendingKeys]])for(const key of keys){
  live=structuredClone(rendered);(path==='meta'?live.meta:live.pending.fields)[key]='valor real';
  assert.equal(await f.activeMatchesSaved('a',hash),false,key);
 }
 for(const mutate of [x=>x.records[0].photos[0].caption='editada',x=>x.records[0].tag='outra',x=>x.pending.fields.tag='rascunho',x=>x.pending.editing=0,x=>x.meta.sourcePdf=null]){
  live=structuredClone(rendered);mutate(live);assert.equal(await f.activeMatchesSaved('a',hash),false);
 }
 live=structuredClone(rendered);ctx.saveTimer=1;assert.equal(await f.activeMatchesSaved('a',hash),false);ctx.saveTimer=null;
 row={document:structuredClone(stored)};row.document.records[0].tag='revisao de outro tecnico';assert.equal(await f.activeMatchesSaved('a',hash),false);
});

test('v256: lixeira legada ausente equivale somente a lista vazia sem perder pontos ou fotos',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js'),code=src.slice(src.indexOf('  function sameEditorDocument('),src.indexOf('  // Renovação atômica:'));
 const stored={version:1,meta:{number:'40538289'},records:[{tag:'FL05-MC4530-CF14B',photos:[]}],pending:{editing:null,fields:{tag:''},photos:[]}};
 const rendered=structuredClone(stored);rendered.deletedPoints=[];
 for(const key of ['sourcePdf','sourcePdfName','sourcePdfRecovered'])rendered.meta[key]='';
 let row={document:stored},live=structuredClone(stored);
 const ctx={activeReportId:'a',historyReady:true,historyBusy:false,busy:0,saveTimer:null,structuredClone,data:()=>live,db:{transaction:()=>({objectStore:()=>({get:()=>row})})},idbReq:async x=>x,digest:async x=>JSON.stringify(x)};
 const f=vm.runInNewContext(code+';({activeMatchesSaved,consultationSource})',ctx),hash=JSON.stringify(stored);
 assert.equal(await f.activeMatchesSaved('a',hash),true);
 live=structuredClone(rendered);assert.equal(await f.activeMatchesSaved('a',hash),true);
 assert.equal(JSON.stringify(f.consultationSource('a',live)),hash);
 const trash={point:{tag:'OLD',photos:[{caption:'evidence',src:'fixture'}]},deletedAt:'2026-12-07T00:00:00Z'};
 for(const value of [[trash],null,{},'']){live=structuredClone(rendered);live.deletedPoints=value;assert.equal(await f.activeMatchesSaved('a',hash),false);}
 live=structuredClone(rendered);live.meta.sourcePdf='real';assert.equal(await f.activeMatchesSaved('a',hash),false);
 live=structuredClone(rendered);live.pending.fields.tag='real';assert.equal(await f.activeMatchesSaved('a',hash),false);
 const withTrash=structuredClone(stored);withTrash.deletedPoints=[trash];row={document:withTrash};
 live=structuredClone(rendered);assert.equal(await f.activeMatchesSaved('a',JSON.stringify(withTrash)),false);
 live.deletedPoints=structuredClone([trash]);assert.equal(await f.activeMatchesSaved('a',JSON.stringify(withTrash)),true);
 live.deletedPoints[0].point.photos[0].caption='changed';assert.equal(await f.activeMatchesSaved('a',JSON.stringify(withTrash)),false);
 live=structuredClone(rendered);assert.equal(await f.activeMatchesSaved('a',hash),false);
 row={document:stored};ctx.saveTimer=1;assert.equal(await f.activeMatchesSaved('a',hash),false);
 assert.equal(Object.hasOwn(stored,'deletedPoints'),false);
});

test('base ausente só é reconstruída após conferir a revisão histórica e o conteúdo local',()=>{
 const src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('// Uma cópia local sem baseline'),src.indexOf('// Sem base, não inferir'));
 assert.match(block,/audit\.history/);
 assert.match(block,/e\.available/);
 assert.match(block,/packet\.revision!==revision/);
 assert.match(block,/confirmedTeamBase\(packet\.document,localHash\)/);
 assert.match(block,/digest\(latestLocal\.document\)!==localHash/);
 assert.match(block,/accessToken!==runToken/);
 assert.match(block,/previous=\{revision,hash:localHash\}/);
 assert.match(block,/rememberTeamSnapshot/);
});

test('forçar envio publica integralmente a vistoria local sobre revisão remota e mantém fila até recibo',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const code=src.slice(src.indexOf('  async function publishLocalConflict('),src.indexOf('  // Reenvio individual:'));
 const local={meta:{number:'OS'},records:[{tag:'CF14B',status:'Corrigido',photos:[{src:'local-photo'}]}]},remote={meta:{number:'OS'},records:[{tag:'CF14B',status:'Pendente',photos:[]}]},row={id:'a',document:local},hash=JSON.stringify(local);
 let cloud=remote,revision=7,confirm=true;const events=[],cache=new Map();
 const job={id:'a',subject:'tech',state:'pending',generation:'g',revision:4,hash,document:local};
 const ctx={accessToken:'t',queueMember:{google_subject:'tech'},appUpdatePriority:false,validToken:()=>true,validate:()=>true,digest:async d=>JSON.stringify(d),activeMatchesSaved:async()=>true,crypto:{randomUUID:()=> 'archive'},db:{transaction:()=>({objectStore:name=>({get:k=>name==='reports'?row:null,put:v=>events.push(['archive',v])})})},idbReq:async v=>v,txDone:async()=>{},window:{VistoriaBackground:{list:async()=>[job],holdForOverwrite:async()=>{events.push(['hold']);return true},confirmConflict:async()=>{events.push(['clear']);return true},discardConflict:async()=>{throw Error('unexpected discard')}}},reportRequest:async(method,id,body)=>{if(method==='GET')return {document:cloud,revision};events.push(['send',body]);assert.equal(body.revision,revision);cloud=body.document;return {revision:++revision}},canonicalReceiptMatches:async(id,rev,doc)=>confirm&&rev===revision&&JSON.stringify(doc)===JSON.stringify(cloud),localStorage:{getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v)},rememberTeamIds(){},rememberTeamSnapshot:async()=>{},syncRecordFailures:new Map(),markTeamRenewed(){}};
 const send=vm.runInNewContext(code+';publishLocalConflict',ctx);
 confirm=false;await assert.rejects(send('tech',row,{revision:7}),/não confirmado/);assert.equal(events.some(e=>e[0]==='clear'),false);assert.equal(cache.size,0);
 confirm=true;await send('tech',row,{revision:8});assert.equal(revision,8);assert.deepEqual(cloud,local);assert.equal(events.filter(e=>e[0]==='send').length,1);assert.equal(events[0][1].remote,remote);assert.equal(events.at(-1)[0],'clear');assert.equal(JSON.parse(cache.get('vistoria-team-baseline:tech')).a.revision,8);
 await assert.rejects(send('tech',row,{revision:8,deleted_at:'2026-12-12'}),/excluído/);
});

test('equipe recupera resposta HTTP 200 não JSON sem reenviar POST às cegas',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  async function teamJsonRequest('),src.indexOf('  async function teamRequest('));
 let calls=0,invalid=2;const options={method:'GET'};
 const ctx={accessToken:'token',recoverGoogleAuthorization(){},validToken:()=>true,navigator:{onLine:true},setTimeout:fn=>fn(),fetch:async()=>{calls++;return calls<=invalid?new Response('<html>erro</html>',{status:200}):Response.json({revision:9});}};
 const run=vm.runInNewContext(block+';teamJsonRequest',ctx);
 assert.equal((await run('/api/team-reports',options)).data.revision,9);assert.equal(calls,3);
 calls=0;invalid=1;await assert.rejects(run('/api/team-reports',{method:'POST'}),e=>e.status===503&&e.uncertain===true);assert.equal(calls,1);
});
test('envio manual não fica aguardando operação indefinidamente e fila pendente divergente entra na resolução automática',()=>{
 const src=file('google-drive-sync.js');
 assert.match(src,/const waitDeadline=Date.now\(\)\+25000/);
 assert.match(src,/if\(Date.now\(\)>=waitDeadline\)throw Error/);
 assert.match(src,/j.state==='pending'&&remote.some\(item=>item.report_id===j.id&&item.revision>j.revision\)/);
 assert.match(src,/queued.delete\(job.id\);teamRecovered\+\+;teamSent\+\+/);
});

test('fila pendente reservada e substituída por edição local mais recente é baixada somente após recibo',async()=>{
 const vm=await import('node:vm'),src=file('google-drive-sync.js');
 const code=src.slice(src.indexOf('  async function publishLocalConflict('),src.indexOf('  // Reenvio individual:'));
 const row={id:'a',document:{meta:{number:'OS'},records:[{tag:'A',status:'Corrigido'}]}},old={meta:{number:'OS'},records:[{tag:'A',status:'Pendente'}]};
 const job={id:'a',subject:'tech',state:'pending',generation:'g',revision:4,hash:JSON.stringify(old),document:old};
 let remote=old,revision=7,held=false,discarded=false,archive=null;
 const ctx={accessToken:'t',queueMember:{google_subject:'tech'},appUpdatePriority:false,validToken:()=>true,validate:()=>true,digest:async d=>JSON.stringify(d),activeMatchesSaved:async()=>true,crypto:{randomUUID:()=> 'archive'},db:{transaction:()=>({objectStore:name=>({get:()=>name==='reports'?row:null,put:v=>{archive=v;}})})},idbReq:async v=>v,txDone:async()=>{},window:{VistoriaBackground:{list:async()=>[job],holdForOverwrite:async()=>{held=true;return true;},confirmConflict:async()=>false,discardConflict:async j=>{assert.equal(j.state,'conflict');assert.equal(j.generation,job.generation);assert.ok(held&&archive&&revision===8);discarded=true;return true;}}},reportRequest:async(method,id,body)=>{if(method==='GET')return {document:remote,revision};remote=body.document;return {revision:++revision};},canonicalReceiptMatches:async(id,rev,doc)=>rev===revision&&JSON.stringify(doc)===JSON.stringify(remote),localStorage:{getItem:()=>null,setItem(){}},rememberTeamIds(){},rememberTeamSnapshot:async()=>{},syncRecordFailures:new Map(),markTeamRenewed(){}};
 const send=vm.runInNewContext(code+';publishLocalConflict',ctx);
 await send('tech',row,{revision:7});assert.ok(discarded);assert.deepEqual(archive.queuedConflict.document,old);assert.deepEqual(remote,row.document);
});

test('recuperação de base por recibo canônico exige confirmação e conserva alterações locais reais',()=>{
 const src=file('google-drive-sync.js');
 const historical=src.slice(src.indexOf('// Uma cópia local sem baseline'),src.indexOf('if(row&&!previous){'));
 assert.match(historical,/canonicalReceiptMatches\(item\.report_id,revision,row\.document\)/);
 const current=src.slice(src.indexOf('if(row&&!previous){'),src.indexOf('// Uma revisão remota e uma edição local'));
 assert.match(current,/!received\.originalDocument&&await canonicalReceiptMatches/);
 assert.match(current,/digest\(verifiedLocal\.document\)!==localHash/);
 assert.doesNotMatch(current,/publishLocalConflict|replaceTeamLocal/);
});
test('envio em lote deduplica conflitos, exige confirmação e não recria exclusões',()=>{
 const src=file('google-drive-sync.js');
 const block=src.slice(src.indexOf('  async function publishConflictCopies('),src.indexOf('  function paintConflictRecords('));
 assert.match(block,/new Set\(ids\)/);
 assert.match(block,/allowed\.has\(id\)/);
 assert.match(block,/if\(!confirm\(/);
 assert.match(block,/state\.deleted_at\|\|state\.purged_at/);
 assert.match(block,/await publishLocalConflict\(account,row,state\);sent\+\+/);
 assert.match(block,/manualReportPriority=null;teamRunning=false;cloudResetBusy=false/);
 assert.match(src,/Enviar todas as versões deste celular/);
});

 test('limpeza de rascunhos percorre IndexedDB sem clonar todos os relatórios ou filas e mostra a última edição real',()=>{
 const h=file('history.js'),b=file('background-sync.js'),section=h.slice(h.indexOf('async function expireLocalDrafts('),h.indexOf('function vistoriaReportStatus('));
 assert.match(section,/store.openCursor\(\)/);assert.doesNotMatch(section,/store.getAll\(\)/);assert.match(section,/queue.listIds/);assert.match(section,/cursor.delete\(\)/);assert.match(section,/trash.put\(/);assert.match(section,/await done/);assert.match(b,/const listIds=.*getAllKeys\(\)/);assert.match(h,/Última alteração:/);assert.match(h,/data-draft-cleanup-reason/);
 });

test('backup pessoal confirmado não bloqueia arquivamento local; conflito, equipe e envio protegem',async()=>{
 const vm=await import('node:vm'),src=file('history.js');const fn=src.slice(src.indexOf('function vistoriaDraftStorageProtection('),src.indexOf('let draftCleanupRunning='));const run=vm.runInNewContext(fn+';vistoriaDraftStorageProtection');const storage={'vistoria-google-drive:syncMap:test':JSON.stringify({copy:'a'.repeat(64),conflict:'conflito:a:b',unknown:'x'}),'vistoria-team-baseline:test':JSON.stringify({team:{revision:1}}),'vistoria-upload:active':'{}'};const keys=Object.keys(storage),ids=new Set(['shared']),reasons=run({length:keys.length,key:i=>keys[i],getItem:k=>storage[k]},ids);assert.equal(ids.has('copy'),false);for(const id of ['conflict','unknown','team','active','shared'])assert.equal(ids.has(id),true);assert.match(reasons.get('conflict'),/Conflito/);assert.match(src,/Rascunhos protegidos/);assert.match(src,/for\(const id of queueIds\)\{protectedIds.add\(id\)/);
});

 test('lixeira separa cópias locais e equipe sem perder ações nem permissões',()=>{const e=file('enhancements.js'),a=file('trash-actions.js'),c=file('layout.css');assert.match(e,/id="trashLocalItems"/);assert.match(e,/id="trashTeamItems"/);assert.match(e,/class="trash-bulk"/);assert.match(e,/\$\('trashLocalItems'\)\.innerHTML=sortAndShow\(local\.map/);assert.match(e,/\$\('trashTeamItems'\)\.innerHTML=sortAndShow\(\[\.\.\.Array\.from\(shared\.values/);assert.match(e,/emptyTeam\.hidden=!index\.canPurge/);assert.match(e,/team&&item&&index\.canPurge/);assert.match(e,/data-restore-trash/);assert.match(a,/row\.dataset\.trashScope==='team'/);assert.match(a,/row\.querySelector\('\.trash-item-actions'\)\|\|row/);assert.match(c,/\.trash-panel button\[hidden\]\{display:none!important\}/);});

 test('rascunhos compactos preservam identificação, proteção, seleção e ações',()=>{const h=file('history.js'),c=file('layout.css'),e=file('enhancements.js');assert.match(h,/remotePreserved\?'<span class="draft-remote-label">Versão remota preservada/);assert.match(h,/Rascunho local · 0 pontos/);assert.match(h,/data-draft-cleanup-reason/);assert.match(h,/Última alteração:/);assert.match(h,/arquivo automático após 24h sem alteração/);assert.match(h,/Continuar rascunho/);assert.match(h,/Descartar rascunho/);assert.match(h,/data-open-report/);assert.match(h,/data-remove-report/);assert.match(e,/Selecionar para PDF/);assert.match(c,/\.draft-protection-reason:empty\{display:none!important\}/);assert.match(c,/\[data-local-draft="true"\] \.actions\{display:grid!important;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);});

 test('renderiza rascunho protegido, preserva referência e escapa conteúdo',async()=>{const vm=await import('node:vm'),src=file('history.js'),start=src.indexOf('const card=r=>{const d=r.document,draft=vistoriaLocalDraft(r)'),end=src.indexOf(';const markup=groups.length',start);assert.ok(start>=0&&end>start);const escape=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');const card=vm.runInNewContext(src.slice(start,end)+';card',{esc:escape,vistoriaLocalDraft:r=>r.document.records.length===0,vistoriaLaunchedToday:()=>false,datefmt:v=>v,draftCleanupReasons:new Map([['sample','Protegido <teste>']]),activeReportId:'',window:{},vistoriaStatusHtml:()=>'',vistoriaFolderSignalsHtml:()=>'',vistoriaHistoryPoints:()=>[],vistoriaStatusAction:()=>'',showFinalized:''});const h=card({id:'sample',updated:'2026-12-04T10:51:18Z',document:{meta:{title:'Relatório de vistoria técnica (versão remota preservada)',number:'RV-TESTE',author:'Técnico teste',date:'2026-11-30'},records:[]}});assert.match(h,/<h3>Relatório de vistoria técnica<\/h3>/);assert.match(h,/Versão remota preservada/);assert.match(h,/RV-TESTE/);assert.match(h,/Protegido &lt;teste&gt;/);assert.match(h,/data-open-report="sample"/);assert.match(h,/data-remove-report="sample"/);assert.match(h,/Última alteração:/);assert.doesNotMatch(h,/data-review-report/);});

 test('andamento mantém texto original, datas e histórico, e guia não substitui rascunho existente',async()=>{const vm=await import('node:vm'),a=file('analysis-progress.js'),g=file('descritivo-guiado.js'),start=a.indexOf(' function parseHistory('),end=a.indexOf(' function paint(',start);const parse=vm.runInNewContext(a.slice(start,end)+';parseHistory');const history='Registro antigo\n\nANDAMENTO — 28/12/2026, 10:00:00\nTeste com 4 mA\n\nSegunda linha\n\nANDAMENTO — 28/12/2026, 11:00:00\nHipótese não confirmada';const rows=parse(history);assert.equal(rows.length,3);assert.equal(rows[0].text,'Registro antigo');assert.equal(rows[1].text,'Teste com 4 mA\n\nSegunda linha');assert.equal(rows[2].text,'Hipótese não confirmada');assert.match(a,/itemKeys\.push\(\.\.\.keys\)/);assert.match(a,/if\(clearDraft\)\$\('analysisDraft'\)\.value=''/);assert.match(a,/if\(\$\('status'\)\.value==='Pendente'\)/);assert.match(g,/Usar condição encontrada/);assert.match(g,/analysis\.append\(text\)/);assert.match(g,/sameContext\(lastApplied\.context,context\(\)\)/);assert.match(g,/statusBefore/);assert.match(g,/guide-step-done/);assert.match(g,/field\.value=lastApplied\.previous/);});

 test('desfazer atualiza feedback do andamento sem apagar o rascunho avulso',()=>{const a=file('analysis-progress.js'),g=file('descritivo-guiado.js');assert.match(a,/\$\('analysisHistory'\)\.addEventListener\('input',\(\)=>\{paint\(\);\$\('analysisSaveStatus'\)\.textContent=\$\('analysisDraft'\)\.value\.trim\(\)\?'Etapa ainda não registrada\.':'';save\(\)\}\)/);assert.match(g,/field\.value=lastApplied\.previous;[\s\S]*?field\.dispatchEvent\(new Event\('input'/);});

 test('preenchimento integrado usa TAG exata, não reconstitui diagnósticos e mantém confirmação do técnico',async()=>{const vm=await import('node:vm'),context={};vm.runInNewContext(file('descritivo-core.js'),context);const api=context.VistoriaDescritivo,rows=[{id:'old',updated:'2026-12-01',document:{meta:{date:'2026-12-01'},records:[{tag:'TAG-1',equipment:'Sensor antigo'},{tag:'TAG-10',equipment:'Outro'}]}},{id:'new',updated:'2026-12-02',document:{meta:{date:'2026-12-02'},records:[{tag:'TAG-1',equipment:'Sensor de nível'}]}}];assert.equal(api.historicalEquipment(rows,' tag-1 ').equipment,'Sensor de nível');assert.equal(api.historicalEquipment(rows,'TAG-1','new',0).equipment,'Sensor antigo');assert.equal(api.historicalEquipment(rows,'TAG'),null);const x=api.suggest('Sem sensor de nível, sem alimentação de ar, célula travada com material');assert.match(x.impact,/Possível comprometimento da medição/);assert.match(x.impact,/a confirmar em campo/);assert.match(x.action,/após diagnóstico/);assert.equal(api.suggest('').impact,'');const g=file('descritivo-guiado.js'),w=file('form-wizard.js'),a=file('analysis-progress.js');assert.match(g,/if\(!section.open\|\|conditionManual\)return/);assert.match(g,/fieldInputs\.condition\.value=source/);assert.match(g,/Sugestão para revisão — não é diagnóstico confirmado/);assert.match(g,/if\(field\.value\.includes\(snapshot\.text\)\)/);assert.match(w,/if\(routine\|\|editing!==null\|\|!tag\.value\.trim\(\)\)return/);assert.match(w,/if\(!equipment\.value\.trim\(\)\)/);assert.match(w,/!quickExtrasOpen&&!field\.value\.trim\(\)/);assert.match(a,/currentTechnician/);assert.match(a,/Responsável informado:/);});

 test('condição inicial reaproveitada não é registrada novamente como etapa sem informação nova',()=>{const g=file('descritivo-guiado.js');assert.match(g,/initialOnly=!conditionManual/);assert.match(g,/api\.PARTS\.slice\(1\)\.every/);assert.match(g,/if\(initialOnly&&\(target\.value==='analysisHistory'\|\|target\.value==='problem'\)\)/);assert.match(g,/A condição inicial já está registrada/);});

test('revisão de qualidade sinaliza lacunas reais sem reescrever dados nem penalizar rotina normal',async()=>{
 const vm=await import('node:vm'),context={};vm.runInNewContext(file('descritivo-core.js'),context);const a=context.VistoriaDescritivo;
 const point={tag:'TESTE-A',condition:'Necessita correção',status:'Sem pendência',priority:'A definir',problem:'Sujo'};
 const original=JSON.stringify(point);const issues=Array.from(a.reviewRecord(point,{photos:[{caption:''}]}),x=>x.field);
 for(const id of ['equipment','workOrder','status','problem','impact','photo'])assert.ok(issues.includes(id),id);
 assert.equal(JSON.stringify(point),original);assert.equal(a.reviewRecord(point,{editing:true}).length,0);assert.equal(a.reviewRecord({tag:''}).length,0);
 const routine={tag:'TESTE-R',equipment:'Sensor',inspectionType:'Rotina',condition:'Em boas condições',priority:'Baixa',status:'Sem pendência',problem:'Rotina: itens aplicáveis verificados e conformes.'};
 assert.equal(a.reviewRecord(routine,{workOrder:'123',checks:[{value:'Conforme'}],statusChoice:'Sem pendência'}).length,0);
 const routinePending={...routine,status:'Pendente',priority:'A definir'};
 const review=Array.from(a.reviewRecord(routinePending,{workOrder:'123',checks:[{value:'Conforme'}],statusChoice:'Não executado'}),x=>x.field);
 for(const id of ['routineStatus','routineObservation','routinePriority'])assert.ok(review.includes(id));
 const resolved={tag:'TESTE-C',equipment:'Válvula',pointWorkOrder:'123',condition:'Necessita correção',status:'Corrigido',problem:'Válvula sem atuação observada',impact:'Perda de atuação',completionWork:'Serviço finalizado',completionDate:'2026-12-28'};
 const last=Array.from(a.reviewRecord(resolved),x=>x.field);assert.ok(last.includes('completionWork'));assert.ok(last.includes('completionBy'));
 const pending={...resolved,status:'Pendente',completionWork:'',priority:'A definir'};
 const open=Array.from(a.reviewRecord(pending),x=>x.field);for(const id of ['action','owner','deadline','priority'])assert.ok(open.includes(id));
 assert.match(a.suggest('eletrodo de pH quebrado').impact,/pH/);assert.match(a.suggest('densímetro com erro de leitura').impact,/densidade/);
 const w=file('form-wizard.js');assert.match(w,/editing===null&&!!point.tag.trim/);assert.match(w,/if\(editing===null&&\['Necessita correção','Requer avaliação'\]/);assert.match(w,/if\(statusChoice.value==='Não executado'&&typeof editing/);assert.match(w,/Não impedem o salvamento/);
});

test('assistência local distingue TAG e área, exclui o ponto em edição e não presume causa',async()=>{
 const vm=await import('node:vm'),ctx={};vm.runInNewContext(file('descritivo-core.js'),ctx);const api=ctx.VistoriaDescritivo;
 const make=(id,date,area,records)=>({id,updated:date,document:{meta:{date,reportArea:area},records}});
 const p={tag:'TAG-1',equipment:'Sensor',condition:'Requer avaliação',problem:'Sem comunicação',status:'Pendente'};
 const rows=[make('a','2026-12-20','BV',[p]),make('b','2026-12-21','BV',[p,{...p,tag:'TAG-10'}]),make('c','2026-12-22','DW',[p])];
 assert.equal(api.tagHistory(rows,'TAG-1').ambiguous,true);
 const hist=api.tagHistory(rows,' tag-1 ',{area:'BV'});assert.equal(hist.entries.length,2);assert.equal(hist.entries[0].reportId,'b');assert.equal(hist.recurring[0].count,2);assert.equal(api.tagHistory(rows,'TAG-1',{area:'BV',reportId:'b',pointIndex:0}).entries.length,1);
 assert.equal(api.tagHistory(rows,'TAG',{area:'BV'}).entries.length,0);
 assert.equal(api.diagnosticPrompts('Válvula de controle','sem alimentação').checklist,'Válvula');assert.ok(api.diagnosticPrompts('Sensor','sem comunicação').prompts.length>=4);
 assert.equal(api.polish(' Sem alimentacao ,  nivel 4,20 mA — TAG-NIVEL ')[0],'S');
 assert.equal(api.polish('Sem alimentacao ,  nivel 4,20 mA — TAG-NIVEL'),'Sem alimentação, nível 4,20 mA — TAG-NIVEL');
 const photos=[{caption:'Antes: sensor'},{caption:'Depois: instalação'},{caption:'Foto geral'}];const g=api.evidenceGroups(photos);assert.equal(g.before[0],0);assert.equal(g.after[0],1);assert.equal(g.other[0],2);assert.equal(api.evidenceCaption('Antes: sensor','after'),'Depois: sensor');
 const score=api.fillingScore({...p,pointWorkOrder:'123'},{photos});assert.ok(score.percent>0&&score.percent<100);
 const complete=api.fillingScore({tag:'X',equipment:'Sensor',pointWorkOrder:'123',inspectionType:'Rotina',condition:'Em boas condições',status:'Sem pendência'},{checks:[{value:'Conforme'}],statusChoice:'Sem pendência'});assert.equal(complete.percent,100);
 assert.equal(rows[0].document.records[0].problem,'Sem comunicação');assert.equal(photos[0].caption,'Antes: sensor');
 const w=file('form-wizard.js');assert.match(w,/vistoria-history-refreshed/);assert.match(w,/photos!==currentPhotos\|\|photos\[i\]!==p/);assert.match(w,/Confira a acentuação/);assert.match(w,/Não são causas confirmadas|não são causas confirmadas/);
});

test('conciliação por campo preserva alterações independentes e usa horário da revisão em conflito',async()=>{
 const {resolveLatestReport,buildReportDelta}=await import('./team-merge.mjs');
 const base={version:1,meta:{author:'Original'},records:[{pointId:'point-123',status:'Pendente',problem:'Antes',action:'Original',photos:[{src:'original'}]}]};
 const local=structuredClone(base),remote=structuredClone(base);
 local.records[0].problem='Novo problema';local.records[0].status='Corrigido';
 remote.records[0].action='Ação de outro técnico';remote.records[0].status='Em acompanhamento';
 const localLatest=resolveLatestReport(base,local,remote,'2026-12-29T09:27:01Z','2026-12-29T09:26:00Z');
 assert.equal(localLatest.document.records[0].status,'Corrigido');
 assert.equal(localLatest.document.records[0].action,'Ação de outro técnico');
 assert.equal(localLatest.document.records[0].problem,'Novo problema');
 assert.deepEqual(buildReportDelta(remote,localLatest.document).map(x=>x.key).sort(),['problem','status']);
 const remoteLatest=resolveLatestReport(base,local,remote,'2026-12-29T09:25:00Z','2026-12-29T09:26:00Z');
 assert.equal(remoteLatest.document.records[0].status,'Em acompanhamento');
 assert.equal(remoteLatest.document.records[0].problem,'Novo problema');
 assert.ok(resolveLatestReport(base,local,remote,'','2026-12-29T09:26:00Z').conflicts.length);
 local.records[0].photos=[{src:'a'}];remote.records[0].photos=[{src:'b'}];
 assert.ok(resolveLatestReport(base,local,remote,'2026-12-29T09:27:00Z','2026-12-29T09:26:00Z').conflicts.length);
});

test('conflito 409 relê nuvem e envia campos conciliados antes de confirmar',async()=>{
 const vm=await import('node:vm'),merge=await import('./team-merge.mjs'),src=file('google-drive-sync.js');
 const code=src.slice(src.indexOf('  const explicitSavedIds=new Set();'),src.indexOf('  async function prioritizeLatestSavedFields(')).replace("await import('./team-merge.mjs')","merge");
 const base={version:1,meta:{title:'T'},records:[{pointId:'point-123',problem:'original',action:'original'}]};
 let row={id:'r',updated:'2026-12-29T09:28:00Z',document:structuredClone(base)};
 row.document.records[0].problem='local';
 let cloud=structuredClone(base),revision=1,sends=0,archive,receiptChecked=false;
 const digest=async d=>JSON.stringify(d),baseline={r:{revision:1,hash:JSON.stringify(base)}};
 const ctx={merge,accessToken:'t',queueMember:{google_subject:'tech'},appUpdatePriority:false,manualReportPriority:null,validToken:()=>true,validate:()=>true,digest,activeMatchesSaved:async()=>true,window:{},db:{transaction:()=>({objectStore:name=>({get:()=>name==='reports'?row:null})})},idbReq:async v=>v,teamState:async()=>({report_id:'r',revision,updated_at:'2026-12-29T09:27:00Z'}),reportRequest:async()=>({revision,document:structuredClone(cloud)}),recoverVerifiedTeamBase:async()=>({revision:1,document:base}),confirmedTeamBase:async(d,h)=>await digest(d)===h,replaceTeamLocal:async(item,old,doc,member,a)=>{archive=a;row={...row,document:doc};return true;},localStorage:{setItem(){}},rememberTeamSnapshot:async()=>{},sendTeamRevision:async(account,saved,prev)=>{sends++;if(sends===1){cloud.records[0].action='outra pessoa';revision=2;throw Object.assign(Error('Versão desatualizada'),{status:409});}assert.equal(prev.revision,2);cloud=structuredClone(saved.document);return {revision:++revision};},canonicalReceiptMatches:async(id,rev,doc)=>{receiptChecked=true;return rev===revision&&JSON.stringify(doc)===JSON.stringify(cloud);},syncRecordFailures:new Map(),markTeamRenewed(){}};
 const fn=vm.runInNewContext(code+';syncLatestSavedFields',ctx);
 const result=await fn({google_subject:'tech'},row,baseline.r,baseline,'key');
 assert.equal(result.revision,3);assert.equal(sends,2);assert.ok(receiptChecked&&archive);
 assert.equal(cloud.records[0].problem,'local');assert.equal(cloud.records[0].action,'outra pessoa');
});
