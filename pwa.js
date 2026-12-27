(()=>{
 const button=document.getElementById('installApp'),help=document.getElementById('installHelp'),state=document.getElementById('offlineState'),panel=document.getElementById('installPanel');let prompt;
 const appleMobile=/iPad|iPhone|iPod/i.test(navigator.userAgent||'')||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 const appleHelp='Para receber alertas (iOS/iPadOS 16.4+), abra no Safari → Compartilhar → Adicionar à Tela de Início. Ative Abrir como App da Web se aparecer. Abra pelo novo ícone e, em Nuvem → Notificações, toque em Ativar e depois Testar notificação.';
 if(installed)panel.hidden=true;
 else if(appleMobile){button.textContent='Como instalar no iPhone/iPad';help.textContent=appleHelp;}
 function network(){state.textContent=navigator.onLine?'Nuvem disponível com conexão à internet.':'Sem internet. Continue preenchendo neste aparelho; salve na nuvem quando a conexão voltar.'}
 network();addEventListener('online',network);addEventListener('offline',network);
 addEventListener('beforeinstallprompt',event=>{event.preventDefault();prompt=event;button.textContent='Baixar / instalar aplicativo';help.textContent='Toque para instalar Vistoria Técnica diretamente no celular.'});
 button.addEventListener('click',async()=>{if(!prompt){help.textContent=appleMobile?appleHelp:'No Chrome, toque em ⋮ → Instalar aplicativo (ou Adicionar à tela inicial).';return}const pending=prompt;prompt=null;button.disabled=true;try{await pending.prompt();const result=await pending.userChoice;button.textContent=result.outcome==='accepted'?'Instalação solicitada':'Baixar / instalar aplicativo';if(result.outcome!=='accepted')help.textContent='Você pode tentar pelo menu de instalação do navegador.'}catch{help.textContent='Instalação direta indisponível. Use o menu de instalação do navegador.'}finally{button.disabled=false}});
 addEventListener('appinstalled',()=>{panel.hidden=true;prompt=null});
 // Um único controle de atualização, independente do painel de instalação.
 if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).then(reg=>{
  if(!reg)throw Error('Registro offline indisponível');
  const sw=navigator.serviceWorker;
  let action=null,updating=false,shownController=null,shownWorker=null,observed=null,versionChecked=false,versionError=false,activeVersion='',checkedAt=0,versionWorker=null,checkInFlight=null;
  let lastInteraction=Date.now(),nextAutoAttempt=lastInteraction+20000;
  const markInteraction=()=>{lastInteraction=Date.now();};
  document.addEventListener('pointerdown',markInteraction,true);
  document.addEventListener('keydown',markInteraction,true);
  function paintVersion(){
   const number=document.getElementById('cloud-version-number'),status=document.getElementById('cloud-version-status');
   if(number)number.textContent=activeVersion?'Versão do cache ativo: '+activeVersion:'Versão do cache ativo: não confirmada';
   if(status){const available=Boolean(reg.waiting||reg.installing);status.setAttribute('data-state',available?'available':versionChecked&&!versionError?'checked':'unknown');status.textContent=updating?'Atualizando aplicativo…':reg.waiting?'Nova versão disponível — use Atualizar aplicativo no topo.':reg.installing?'Preparando nova versão…':navigator.onLine===false?'Offline — verificação de atualização indisponível.':versionError?'Não foi possível verificar novas versões.':versionChecked?'Nenhuma atualização disponível na última verificação.':'Verificando novas versões…';if(checkedAt&&!updating&&!available)status.textContent+=' Última verificação: '+new Date(checkedAt).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})+'.';}
  }
  function readActiveVersion(){
   const worker=sw.controller;
   if(worker===versionWorker)return;
   versionWorker=worker;activeVersion='';paintVersion();
   if(!worker||typeof MessageChannel!=='function')return;
   const channel=new MessageChannel();
   let timeout=setTimeout(()=>channel.port1.close(),2500);
   channel.port1.onmessage=event=>{
    clearTimeout(timeout);channel.port1.close();
    if(sw.controller!==worker)return;
    const version=event.data?.version;
    if(event.data?.type==='VISTORIA_APP_VERSION'&&/^v[0-9]+$/.test(version)){const revision=event.data?.revision;activeVersion=version+(/^[0-9a-f]{16}$/.test(revision||'')?' · '+revision.slice(0,8):'');}
    paintVersion();
   };
   try{worker.postMessage({type:'GET_VISTORIA_APP_VERSION'},[channel.port2]);}catch{clearTimeout(timeout);channel.port1.close();}
  }
  function checkVersion(){
   readActiveVersion();
   if(checkInFlight)return checkInFlight;
   if(checkedAt&&Date.now()-checkedAt<30000)return Promise.resolve();
   checkInFlight=Promise.resolve().then(()=>reg.update()).then(()=>{checkedAt=Date.now();versionChecked=true;versionError=false;},()=>{versionError=true;}).finally(()=>{checkInFlight=null;paintVersion();});
   return checkInFlight;
  }
  sw.addEventListener('controllerchange',readActiveVersion);
  readActiveVersion();
  document.addEventListener('vistoria-cloud-version-ready',paintVersion);
  const message=text=>{help.textContent=text;if(typeof notify==='function')notify(text);};
  const ready=()=>{
   paintVersion();if(!reg.waiting||updating)return;
   if(!action){
    action=document.createElement('button');action.type='button';action.id='vistoria-update';action.className='secondary';action.style.margin='8px';action.style.fontSize='12px';
    (document.querySelector('header')||document.body).append(action);
    action.addEventListener('click',apply);
   }
   shownController=sw.controller;shownWorker=reg.waiting;
   action.hidden=false;action.disabled=false;action.textContent='Atualizar aplicativo';
   action.setAttribute('aria-label','Salvar vistoria e atualizar aplicativo');
  };
  function waitForActivation(worker,before){
   return new Promise((resolve,reject)=>{
    let timer=null,finished=false;
    const finish=error=>{if(finished)return;finished=true;if(timer!==null)clearTimeout(timer);sw.removeEventListener('controllerchange',check);worker.removeEventListener('statechange',check);if(error)reject(error);else resolve();};
    const check=()=>{if(sw.controller&&(sw.controller===worker||sw.controller!==before))finish();else if(worker.state==='redundant')finish(Error('A nova versão foi substituída. Tente novamente.'));};
    sw.addEventListener('controllerchange',check);worker.addEventListener('statechange',check);
    timer=setTimeout(()=>finish(Error('Atualização não confirmada. Seus dados estão salvos. Tente novamente.')),15000);
    try{worker.postMessage({type:'ACTIVATE_UPDATE'});check();}catch(error){finish(error);}
   });
  }
  async function apply(){
   if(updating)return;
   if(typeof historyReady==='undefined'||!historyReady||typeof persistCurrent!=='function'){message('Aguarde o carregamento das vistorias antes de atualizar.');return;}
   if((typeof busy!=='undefined'&&busy)||(typeof historyBusy!=='undefined'&&historyBusy)){message('Conclua a operação em andamento e tente novamente.');return;}
   const weekly=document.getElementById('view-weekly'),hours=document.getElementById('wdForm');
   if(weekly?.hidden===false&&hours?.hidden===false){message('Salve ou feche o lançamento de horas antes de atualizar.');return;}
   const cloud=typeof window!=='undefined'?window.VistoriaGoogleDrive:null;
   const main=document.querySelector('main'),wasInert=main?.inert;
   updating=true;paintVersion();action.disabled=true;action.textContent='Salvando…';if(main)main.inert=true;
   let reloading=false;
   try{
    cloud?.setUpdatePriority?.(true);
    if(cloud?.isSyncBusy?.()||(typeof cloudWorking!=='undefined'&&cloudWorking)){
     action.textContent='Priorizando atualização…';
     for(let attempt=0;attempt<150&&(cloud?.isSyncBusy?.()||(typeof cloudWorking!=='undefined'&&cloudWorking));attempt++)await new Promise(resolve=>setTimeout(resolve,200));
     if(cloud?.isSyncBusy?.()||(typeof cloudWorking!=='undefined'&&cloudWorking))throw Error('Ainda há uma operação de sincronização protegida. Seus dados estão preservados; tente atualizar novamente.');
    }
    if((typeof busy!=='undefined'&&busy)||(typeof historyBusy!=='undefined'&&historyBusy))throw Error('Conclua a operação em andamento e tente novamente.');
    action.textContent='Salvando…';await persistCurrent();
    action.textContent='Atualizando…';
    if(!reg.waiting&&sw.controller===shownController&&shownWorker?.state!=='activated'&&navigator.onLine!==false)await reg.update();
    const worker=reg.waiting;
    if(worker)await waitForActivation(worker,sw.controller);
    else if(!(sw.controller&&(sw.controller!==shownController||shownWorker?.state==='activated')))throw Error('Nova versão ainda não disponível. Tente novamente.');
    reloading=true;location.reload();
   }catch(error){action.textContent='Tentar atualizar';message(error?.message||'Não foi possível atualizar. Tente novamente.');}
   finally{if(!reloading){cloud?.setUpdatePriority?.(false);updating=false;paintVersion();action.disabled=false;if(main)main.inert=wasInert;}}
  }
  const watch=()=>{const worker=reg.installing;if(worker&&worker!==observed){observed=worker;worker.addEventListener('statechange',ready);}ready();};
  // Automatic updates only from the home screen, after the editor and sync are idle.
  // Never reload an open inspection or hours entry.
  function autoUpdateSafe(){
   const home=document.getElementById('view-home'),hours=document.getElementById('wdForm');
   const now=Date.now();
   if(document.readyState!=='complete'||now<nextAutoAttempt||now-lastInteraction<20000||location.search||location.hash)return false;
   return document.visibilityState==='visible'&&navigator.onLine!==false&&home?.hidden===false&&(!hours||hours.hidden===true)&&
    typeof historyReady!=='undefined'&&historyReady&&
    typeof saveTimer!=='undefined'&&!saveTimer&&typeof busy!=='undefined'&&!busy&&
    typeof historyBusy!=='undefined'&&!historyBusy&&typeof editing!=='undefined'&&editing===null&&
    typeof window!=='undefined'&&typeof window.VistoriaGoogleDrive?.isSyncBusy==='function'&&
    !window.VistoriaGoogleDrive.isSyncBusy()&&!(typeof cloudWorking!=='undefined'&&cloudWorking);
  }
  function autoApply(){
   if(reg.waiting&&!updating&&action&&autoUpdateSafe()){
    nextAutoAttempt=Date.now()+60000; // Não repetir a cada 2s se a tentativa falhar.
    void apply();
   }
  }
  reg.addEventListener('updatefound',watch);watch();if(navigator.onLine!==false)void checkVersion();
  if(typeof setInterval==='function'){setInterval(autoApply,2000);setInterval(()=>{if(document.visibilityState==='visible'&&navigator.onLine!==false)void checkVersion();},300000);}
  addEventListener('online',()=>void checkVersion());
  // Detecta atualizações instaladas enquanto o usuário estava em outro aplicativo.
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){markInteraction();watch();if(navigator.onLine!==false)void checkVersion();}});
 }).catch(()=>{state.textContent='Modo offline indisponível. O aplicativo funciona com internet.'});
})();
