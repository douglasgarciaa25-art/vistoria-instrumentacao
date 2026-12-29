/* Vistoria Técnica — Google Drive Sync (2026-11-10)
   Add this script AFTER the app's original scripts, particularly history.js,
   shared-cloud.js and layout.js. Client-only: an OAuth token is held in memory.
   No client secrets, refresh tokens, or report data are sent to our servers.
*/
(() => {
  'use strict';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email';
  const API = 'https://www.googleapis.com/drive/v3/files';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  const ROOT_FOLDER = 'Vistoria Técnica';
  const PREFIX = 'vistoria_';
  const STORE = 'vistoria-google-drive';
  const CLIENT_KEY = STORE + ':clientId';
  const CONNECTED_KEY = STORE + ':connectionWanted';
  const PERSISTENCE_ATTEMPT_KEY = STORE + ':persistenceAttempt';
  const FOLDER_KEY = STORE + ':folderId';
  const SYNC_KEY = STORE + ':syncMap';
  let accessToken = '', expiresAt = 0, googleAccount = '', running = false;
  let folderId = '', photosId = '', pdfsId = '', scheduled = null, authClient = null;
  let connecting = false;
  let enabled = false, lastStatus = '', hadErrors = false;
  let sessionCheck = null, sessionRetryAt=0, sessionGeneration=0, sessionNeedsConsent=false;
  const sessionWanted=()=>localStorage.getItem(CONNECTED_KEY)==='1';
  const WEEKLY_SUBJECT=STORE+':weekly-subject';
  const weeklyOfflineSubject=()=>{try{return sessionWanted()?localStorage.getItem(WEEKLY_SUBJECT)||'':'';}catch{return '';}};
  function rememberWeeklySubject(subject){let changed=false;try{const next=typeof subject==='string'?subject:'',old=localStorage.getItem(WEEKLY_SUBJECT)||'';changed=old!==next;if(next)localStorage.setItem(WEEKLY_SUBJECT,next);else localStorage.removeItem(WEEKLY_SUBJECT);}catch{}if(changed)window.dispatchEvent(new Event('vistoria-weekly-account'));}
  let persistentSessionConfirmed=false;
  function paintPersistentConnection(){
    const button=$('gdrive-persistent');
    const status=$('cloud-persistent-state');
    const connected=validToken();
    if(button)button.hidden=!connected||persistentSessionConfirmed;
    if(status)status.hidden=!connected||!persistentSessionConfirmed;
  }
  function sessionIndicator(active){
    persistentSessionConfirmed=Boolean(active);
    paintPersistentConnection();
  }
  const PHOTOS_KEY=STORE+':photoSynced';
  let photoSynced={}, syncScope=''; // Estado de envio vinculado à pasta/conta do Drive.
  let syncMap = {}, remoteItems = [];
  const $ = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const display = (message, isError = false) => {
    lastStatus = message;
    const target = $('gdrive-status');
    if (target) { target.textContent = message; target.style.color = isError ? '#a23c28' : ''; }
    document.dispatchEvent(new CustomEvent('vistoria-google-status'));
  };
  const quotaError=e=>e?.name==='QuotaExceededError';
  const storageFailure=e=>quotaError(e)?'Armazenamento do navegador cheio. Libere espaço no dispositivo e tente sincronizar novamente.':e?.message||e?.name||'O navegador não informou o motivo.';
  async function syncFailureDetail(error){
    if(!quotaError(error))return storageFailure(error);
    const account=queueMember?.google_subject;
    try{
      reducedSnapshotCache=true;
      const count=await releaseDuplicateBases(account);
      if(count)return 'Espaço recuperado no cache de '+count+' vistorias. Nova tentativa automática.';
    }catch{}
    try{
      const estimate=await navigator.storage.estimate();
      if(estimate.quota)return storageFailure(error)+' Uso local estimado: '+Math.ceil(estimate.usage/1048576)+' de '+Math.ceil(estimate.quota/1048576)+' MB.';
    }catch{}
    return storageFailure(error);
  }
  const logError = async e => { console.warn('[Vistoria / Google Drive]', e); hadErrors=true; display('Falha no Google Drive: '+await syncFailureDetail(e),true); };
  const sessionMessage = message => { const target = $('gdrive-session-status'); if(target) target.textContent = message; };
  const validToken = () => Boolean(accessToken && Date.now() < expiresAt - 120000);
  function loadScope(id) {
    if (syncScope===id) return;
    syncScope=id;
    try { syncMap=JSON.parse(localStorage.getItem(SYNC_KEY+':'+id)||'{}'); }
    catch (_) { syncMap={}; }
    try { photoSynced=JSON.parse(localStorage.getItem(PHOTOS_KEY+':'+id)||'{}'); }
    catch (_) { photoSynced={}; }
  }
  function saveMap() { if(syncScope)localStorage.setItem(SYNC_KEY+':'+syncScope,JSON.stringify(syncMap)); }
  function savePhotoMap() { if(syncScope)localStorage.setItem(PHOTOS_KEY+':'+syncScope,JSON.stringify(photoSynced)); }
  function ensureDb() {
    if (typeof db === 'undefined' || !db || !historyReady) throw Error('Aguarde o carregamento das vistorias locais.');
  }
  function idbReq(request) { return new Promise((resolve, reject) => { request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error); }); }
  function txDone(tx) { return new Promise((resolve, reject) => { tx.oncomplete=()=>resolve(); tx.onerror=event=>reject(event?.target?.error||tx.error||Error('Falha ao gravar no aparelho.')); tx.onabort=()=>reject(tx.error||Error('Gravação local interrompida.')); }); }
  let reducedSnapshotCache=false;
  async function releaseDuplicateBases(account){
    if(!account||queueMember?.google_subject!==account)return 0;
    const prefix='team-sync-base:'+account+':';
    const keys=await idbReq(db.transaction('draft').objectStore('draft').getAllKeys(IDBKeyRange.bound(prefix,prefix+'\uffff')));
    let released=0;
    for(const key of keys){
      if(queueMember?.google_subject!==account)break;
      // Compare both stored documents inside the same transaction as the cache replacement.
      const tx=db.transaction(['draft','reports'],'readwrite'),done=txDone(tx),draft=tx.objectStore('draft');
      const cached=draft.get(key),saved=tx.objectStore('reports').get(key.slice(prefix.length));
      saved.onsuccess=()=>{
        const base=cached.result,doc=saved.result?.document;
        if(!doc||!base?.document||queueMember?.google_subject!==account)return;
        if(JSON.stringify(base.document)!==JSON.stringify(doc))return;
        draft.put({revision:base.revision,hash:base.hash},key);
        released++;
      };
      await done;
    }
    return released;
  }
  async function withStorageRecovery(write){
    try{return await write();}catch(error){
      if(!quotaError(error))throw error;
      reducedSnapshotCache=true;
      if(!await releaseDuplicateBases(queueMember?.google_subject))throw error;
      return write();
    }
  }
  async function reports() { ensureDb(); return readReportRows(); }
  async function putReport(row) {
    ensureDb();
    await withStorageRecovery(async()=>{
      const tx=db.transaction('reports','readwrite'),done=txDone(tx);
      tx.objectStore('reports').put(row);
      await done;
    });
    if (typeof refreshHistory === 'function') await refreshHistory();
  }
  async function digest(value) {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
  }
  function assertReady() {
    if (!navigator.onLine) throw Error('Sem internet: os registros continuam salvos no aparelho.');
    if (!validToken()) {
      enabled = false;
      if(sessionWanted()&&!sessionNeedsConsent){void restoreSession();throw Error('Conexão Google em renovação automática. Registros locais preservados.');}
      throw Error('Autorização Google necessária. Toque em "Conectar Google Drive".');
    }
  }
  async function request(url, opts = {}) {
    assertReady();
    const headers = new Headers(opts.headers || {});
    headers.set('Authorization', 'Bearer ' + accessToken);
    const response = await fetch(url, {...opts, headers, cache:'no-store',signal:opts.signal||AbortSignal.timeout(60000)});
    if (response.status === 401) {
      recoverGoogleAuthorization(headers.get('Authorization')?.slice(7),401);
      throw Error('Sessão Google em renovação. Os registros permanecem salvos; tente sincronizar novamente.');
    }
    if (!response.ok) {
      const msg = await response.text();
      let detail = msg;
      try { detail = JSON.parse(msg)?.error?.message || msg; } catch (_) {}
      throw Object.assign(Error(`Drive ${response.status}: ${String(detail).slice(0,240)}`),{status:response.status});
    }
    return response;
  }
  async function api(url, options) { return (await request(url, options)).json(); }
  async function listFolder(parent) {
    const found=[];
    let page = '';
    do {
      const q = `'${parent.replace(/'/g,"\\'")}' in parents and trashed = false`;
      const url = new URL(API);
      url.searchParams.set('q',q);
      url.searchParams.set('fields','nextPageToken,files(id,name,mimeType,modifiedTime,appProperties,parents)');
      url.searchParams.set('pageSize','1000');
      if (page) url.searchParams.set('pageToken',page);
      const response = await api(url.href);
      found.push(...(response.files||[])); page=response.nextPageToken||'';
    } while (page);
    return found;
  }
  async function createFolder(name, parent='root') {
    return api(API+'?fields=id,name,mimeType', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({name,mimeType:'application/vnd.google-apps.folder',parents:[parent]})});
  }
  async function ensureFolder() {
    if (folderId) return folderId;
    let id = localStorage.getItem(FOLDER_KEY)||'';
    if (id) {
      try {
        const r=await api(`${API}/${encodeURIComponent(id)}?fields=id,name,trashed,parents`);
        if (!r.trashed && r.name===ROOT_FOLDER) folderId=id;
      } catch (_) { id=''; }
    }
    if (!folderId) {
      const existing=(await listFolder('root')).filter(f=>f.mimeType==='application/vnd.google-apps.folder'&&f.name===ROOT_FOLDER);
      folderId=existing[0]?.id || (await createFolder(ROOT_FOLDER,'root')).id;
    }
    localStorage.setItem(FOLDER_KEY, folderId);
    return folderId;
  }
  async function ensureSubfolder(kind) {
    if (kind==='Fotos' && photosId) return photosId;
    if (kind==='PDFs' && pdfsId) return pdfsId;
    const found=await listFolder(await ensureFolder());
    const id=found.find(f=>f.name===kind&&f.mimeType==='application/vnd.google-apps.folder')?.id || (await createFolder(kind,folderId)).id;
    if(kind==='Fotos') photosId=id; else pdfsId=id;
    return id;
  }
  async function resumableUpload(id, content, mimeType, metadata) {
    const blob=content instanceof Blob?content:new Blob([content],{type:mimeType});
    const base=id?`${UPLOAD}/${encodeURIComponent(id)}`:UPLOAD;
    const start=await request(`${base}?uploadType=resumable&fields=id,name,modifiedTime,appProperties`,{
      method:id?'PATCH':'POST',
      headers:{'Content-Type':'application/json; charset=UTF-8','X-Upload-Content-Type':mimeType,'X-Upload-Content-Length':String(blob.size)},
      body:JSON.stringify(metadata)
    });
    const location=start.headers.get('Location');
    if(!location)throw Error('Drive não retornou a URL para envio de arquivo grande.');
    // Reuse this upload session after transient errors; never guess which bytes arrived.
    // Keep Google's signed session URL only in memory.
    const token=accessToken,chunkSize=4*1024*1024;
    let offset=0,retries=0,probe=false;
    const sessionOK=()=>{assertReady();if(token!==accessToken)throw Error('Conta Google alterada durante envio');};
    const readOffset=(response,maximum)=>{
      const header=response.headers.get('Range');
      if(!header)return 0;
      const match=/^bytes=0-(\d+)$/.exec(header);
      const next=match?Number(match[1])+1:NaN;
      if(!Number.isSafeInteger(next)||next<=0||next>maximum||next>blob.size)throw Error('Recibo de bytes do Drive inválido.');
      return next;
    };
    while(offset<blob.size){
      sessionOK();
      const end=Math.min(offset+chunkSize,blob.size)-1;
      let response;
      try{
        response=await fetch(location,{
          method:'PUT',signal:AbortSignal.timeout(60000),
          headers:{'Authorization':'Bearer '+token,'Content-Type':mimeType,'Content-Range':probe?'bytes */'+blob.size:`bytes ${offset}-${end}/${blob.size}`},
          body:probe?new Blob([]):blob.slice(offset,end+1)
        });
      }catch(e){
        sessionOK();if(++retries>3)throw Error('Envio do Drive interrompido. Dados preservados para nova tentativa.');
        probe=true;continue;
      }
      sessionOK();
      if(response.ok){const receipt=await response.json();if(!receipt?.id)throw Error('Recibo final do Drive inválido.');return receipt;}
      if(response.status===308){
        const next=readOffset(response,probe?blob.size:end+1);
        if(next>offset){offset=next;retries=0;}
        else if(++retries>3)throw Error('Drive não confirmou avanço do envio. Dados preservados.');
        else if(probe&&next<offset)throw Error('Drive retornou uma confirmação anterior; nova tentativa necessária.');
        probe=false;continue;
      }
      if([408,429,500,502,503,504].includes(response.status)&&++retries<=3){probe=true;continue;}
      throw Error('Envio grande interrompido (HTTP '+response.status+'). Dados preservados.');
    }
    throw Error('Google Drive não confirmou o recibo final do arquivo.');
  }
  async function createData(name, content, mimeType, parent, appProperties={}) {
    const boundary='vistoria_'+crypto.randomUUID().replace(/-/g,'');
    const metadata={name,mimeType,parents:[parent],appProperties};
    const size=content instanceof Blob?content.size:new Blob([content]).size;
    if(size>5*1024*1024)return resumableUpload(null,content,mimeType,metadata);
    const body=new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      JSON.stringify(metadata),
      `\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
      content,
      `\r\n--${boundary}--\r\n`
    ],{type:`multipart/related; boundary=${boundary}`});
    const u=new URL(UPLOAD);u.searchParams.set('uploadType','multipart');u.searchParams.set('fields','id,name,modifiedTime,appProperties');
    return api(u.href,{method:'POST',body,headers:{'Content-Type':`multipart/related; boundary=${boundary}`}});
  }
  async function updateData(remoteId, content, hash) {
    if(new Blob([content]).size>5*1024*1024)return resumableUpload(remoteId,content,'application/json',{appProperties:{hash}});
    const url=`${UPLOAD}/${encodeURIComponent(remoteId)}?uploadType=media&fields=id,modifiedTime`;
    await api(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:content});
    return api(`${API}/${encodeURIComponent(remoteId)}?fields=id,modifiedTime,appProperties`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({appProperties:{hash}})});
  }
  async function downloadJson(id, expectedReportId) {
    const r=await request(`${API}/${encodeURIComponent(id)}?alt=media`);
    const doc=await r.json();
    if(doc.app!=='vistoria-tecnica'||doc.version!==1||!doc.document||!Array.isArray(doc.document.records)||!doc.document.meta) {
      throw Error('Arquivo remoto incompatível com a Vistoria Técnica.');
    }
    if(expectedReportId && doc.reportId!==expectedReportId)throw Error('Identificador da vistoria no Drive não confere com o arquivo.');
    return doc;
  }
  async function uploadPhotos(row) {
    const photoHashes=await digest((row.document.records||[]).flatMap(r=>(r.photos||[]).map(p=>p.src)));
    if(photoSynced[row.id]===photoHashes)return;
    const entries=[];
    (row.document.records||[]).forEach((r, i) => (r.photos||[]).forEach((photo,j)=>entries.push({photo,i,j,tag:String(r.tag||'ponto').slice(0,24)})));
    if (!entries.length) {photoSynced[row.id]=photoHashes;savePhotoMap();return;}
    const parent=await ensureSubfolder('Fotos');
    const existing=new Set((await listFolder(parent)).map(f=>f.name));
    for (const item of entries) {
      if (!/^data:image\/(?:jpeg|jpg|png|webp);base64,/.test(item.photo.src||'')) continue;
      const hash=await digest(item.photo.src);
      const type=item.photo.src.split(';',1)[0].split(':')[1];
      const extension=type==='image/png'?'png':type==='image/webp'?'webp':'jpg';
      const name=`foto_${row.id}_${item.i+1}_${item.j+1}_${hash.slice(0,12)}.${extension}`;
      if(existing.has(name)) continue;
      const raw=atob(item.photo.src.split(',')[1]);
      const buffer=new Uint8Array(raw.length);
      for(let n=0;n<raw.length;n++)buffer[n]=raw.charCodeAt(n);
      await createData(name,new Blob([buffer],{type}),type,parent,{reportId:String(row.id),hash});
      existing.add(name);
    }
    photoSynced[row.id]=photoHashes;savePhotoMap();
  }
  async function savePdf(blob,name) {
    if (!enabled || !validToken() || !navigator.onLine) return;
    try {
      const parent=await ensureSubfolder('PDFs');
      const timestamp=new Date().toISOString().replace(/[:.]/g,'-');
      const safe=String(name||'Relatorio.pdf').replace(/[\\/:*?"<>|]/g,'-').slice(0,120);
      await createData(`${timestamp}_${safe}`,blob,'application/pdf',parent);
      display('PDF baixado e copiado para a pasta PDFs no Google Drive.');
    } catch(e) { logError(e); }
  }
  // A new report without committed points remains a local draft. Never classify an existing shared report or deletion history as a draft.
  function localOnlyDraft(row,previous){return !previous&&!isTeamReport(row?.id)&&Array.isArray(row?.document?.records)&&row.document.records.length===0&&!row.document.deletedPoints?.length;}
  function validate(row) { return typeof row?.id==='string' && !!row.document?.meta && Array.isArray(row.document.records) && (typeof valid!=='function'||valid(row.document)) && (typeof checkPending!=='function'||checkPending(row.document)); }
  // Atualização solicitada: não iniciar novos ciclos; concluir a unidade de trabalho atual.
  let appUpdatePriority=false;
  async function sync(receiveOnly=false) {
    if(appUpdatePriority||manualReportPriority)return;
    if (!enabled || running) return;
    if (!navigator.onLine) { display('Offline: vistorias preservadas no aparelho.'); return; }
    if (!validToken()) { enabled=false; void restoreSession(); return; }
    if (typeof historyReady==='undefined'||!historyReady) return;
    if ((historyBusy || busy)&&receiveOnly!==true) { display('Aguardando conclusão do preenchimento antes de sincronizar.'); return; }
    running=true;
    let sent=0,received=0,conflicts=0,invalid=0;
    try {
      await ensureFolder();
      // Nunca reutilizar hashes de outro Drive. Evita sobrescrever arquivos de outra conta.
      loadScope(folderId);
      // Do not upload the draft until the main app commits it to IndexedDB.
      if (typeof persistCurrent==='function' && !historyBusy && !busy){if(saveTimer)await persistCurrent();else if(typeof persistQueue!=='undefined')await persistQueue;}
      let local=await reports();
      const removedIds=new Set([
        ...(await idbReq(db.transaction('trash').objectStore('trash').getAllKeys())),
        ...(await idbReq(db.transaction('draft').objectStore('draft').getAllKeys()))
          .filter(key=>typeof key==='string'&&key.startsWith('deleted-report:'))
          .map(key=>key.slice('deleted-report:'.length))
      ]);
      const items=await listFolder(folderId);
      remoteItems=items.filter(f=>f.name.startsWith(PREFIX)&&f.name.endsWith('.json')&&f.mimeType==='application/json');
      const remotes=new Map(remoteItems.filter(f=>f.appProperties?.reportId).map(f=>[f.appProperties.reportId,f]));
      for (const remote of remoteItems) {
        if(appUpdatePriority)return;
        if (!remote.appProperties?.reportId) continue;
        const id=remote.appProperties.reportId;
        // Exclusão local não pode ser desfeita silenciosamente pelo backup no Drive.
        if(removedIds.has(id))continue;
        const current=local.find(r=>r.id===id);
        if (current) continue;
        const packet=await downloadJson(remote.id,id);
        if (!validate({id,document:packet.document})) {invalid++;continue;}
        await putReport({id,updated:packet.savedAt||new Date().toISOString(),document:packet.document});
        syncMap[id]=remote.appProperties.hash||await digest(packet.document);saveMap();received++;
      }
      if(receiveOnly===true){display('Busca de originais no Drive concluída.');return;}
      local=await reports();
      for (const row of local) {
        if(appUpdatePriority)return;
        if (isTeamReport(row.id)||localOnlyDraft(row,null)) continue;
        if (!validate(row)){invalid++;continue;}
        const docHash=await digest(row.document);
        const remote=remotes.get(String(row.id));
        if (!remote) {
          display('Enviando vistoria '+(row.document.meta.number||row.id)+'…');
          const content=JSON.stringify({app:'vistoria-tecnica',version:1,reportId:row.id,savedAt:row.updated,document:row.document});
          await createData(`${PREFIX}${row.id}.json`,content,'application/json',folderId,{reportId:String(row.id),hash:docHash});
          syncMap[row.id]=docHash;saveMap();sent++;
          await uploadPhotos(row);
          continue;
        }
        const remoteHash=remote.appProperties?.hash;
        if (remoteHash===docHash) { syncMap[row.id]=docHash;saveMap(); await uploadPhotos(row); continue; }
        const last=syncMap[row.id];
        if (last && last===remoteHash) {
          // Compare metadata again immediately before an update to reduce stale writes.
          const check=await api(`${API}/${encodeURIComponent(remote.id)}?fields=id,appProperties`);
          if (check.appProperties?.hash!==remoteHash) { conflicts++; continue; }
          const content=JSON.stringify({app:'vistoria-tecnica',version:1,reportId:row.id,savedAt:row.updated,document:row.document});
          await updateData(remote.id,content,docHash);
          syncMap[row.id]=docHash;saveMap();sent++;
          await uploadPhotos(row);
        } else if (last && last===docHash) {
          // Mudança veio de outro aparelho; não reenviar o rascunho antigo por cima dela.
          const active=row.id===activeReportId;
          if(active&&!await activeMatchesSaved(row.id,docHash)){conflicts++;continue;}
          const scope=folderId,packet=await downloadJson(remote.id,row.id);
          if (!validate({id:row.id,document:packet.document})) {invalid++;continue;}
          if(scope!==folderId||scope!==syncScope||!validToken()){conflicts++;continue;}
          const latest=await idbReq(db.transaction('reports').objectStore('reports').get(row.id));
          if(!latest||await digest(latest.document)!==docHash){conflicts++;continue;}
          if(active&&!await activeMatchesSaved(row.id,docHash)){conflicts++;continue;}
          const updated=packet.savedAt||new Date().toISOString();
          if(active){
            const tx=db.transaction(['reports','draft'],'readwrite');
            tx.objectStore('reports').put({id:row.id,updated,document:packet.document});
            tx.objectStore('draft').put({...structuredClone(packet.document),reportId:row.id},'current');
            await txDone(tx);
            reset();fill(structuredClone(packet.document));
            if(typeof refreshHistory==='function')await refreshHistory();
          }else{
            await putReport({id:row.id,updated,document:packet.document});
          }
          syncMap[row.id]=remoteHash;saveMap();received++;
        } else {
          // Duas edições divergentes: preservar ambas sem avançar a base para a remota.
          // O marcador bloqueia reenvio automático e cópias repetidas do mesmo conflito.
          const marker='conflito:'+remoteHash+':'+docHash;
          if(syncMap[row.id]===marker){conflicts++;continue;}
          const scope=folderId,packet=await downloadJson(remote.id,row.id);
          if(!validate({id:row.id,document:packet.document})){invalid++;continue;}
          if(scope!==folderId||scope!==syncScope||!validToken()){conflicts++;continue;}
          const current=await idbReq(db.transaction('reports').objectStore('reports').get(row.id));
          if(!current||await digest(current.document)!==docHash){conflicts++;continue;}
          const cloneId=crypto.randomUUID(),copy=structuredClone(packet.document);
          copy.meta={...copy.meta,title:(copy.meta.title||'Vistoria')+' (versão remota preservada)'};
          await putReport({id:cloneId,updated:new Date().toISOString(),document:copy});
          syncMap[row.id]=marker;saveMap();conflicts++;
        }
      }
      const now=new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
      display(`${conflicts||invalid?'Drive parcialmente sincronizado':'Drive sincronizado'} às ${now}. Enviadas: ${sent}; recebidas: ${received}; divergências preservadas: ${conflicts}; registros para revisão: ${invalid}.`);
      hadErrors=conflicts>0||invalid>0;
      return !hadErrors&&validToken();
    } catch(e) { logError(e); }
    finally { running=false; window.VistoriaScheduleDraftCleanup?.(); }
  }
  function schedule(delay=3500) {
    if (!enabled) return;
    clearTimeout(scheduled); scheduled=setTimeout(()=>{if(fullSyncRunning){schedule(1000);return;}void sync();},delay);
  }
  function loadGoogleScript() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    return new Promise((resolve,reject)=>{
      const existing=document.getElementById('vistoria-gis');
      if(existing) {existing.addEventListener('load',resolve,{once:true});existing.addEventListener('error',()=>reject(Error('Erro ao carregar login Google.')),{once:true});return;}
      const script=document.createElement('script');script.id='vistoria-gis';
      script.src='https://accounts.google.com/gsi/client';script.async=true;
      script.onload=resolve;script.onerror=()=>reject(Error('Não foi possível carregar a biblioteca Google.'));
      document.head.append(script);
    });
  }
  async function startConnection() {
    if (running || connecting) return;
    if (validToken()) { enabled=true; await syncTeam(); void sync(); return; }
    if(sessionCheck){await sessionCheck;return;}
    // Transient failures must not force a new OAuth authorization or change the active account.
    if(sessionWanted()&&!sessionNeedsConsent){await restoreSession({force:true});return;}
    const clientId=$('gdrive-client-id')?.value.trim();
    if (!/^\d+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId||'')) {
      display('Informe um ID do cliente OAuth do Google válido.',true);return;
    }
    localStorage.setItem(CLIENT_KEY,clientId);
    try {
      if(!window.google?.accounts?.oauth2){
        display('Preparando acesso ao Google. Toque em Conectar novamente.');
        loadGoogleScript().then(()=>display('Login Google pronto. Toque em Conectar Google Drive.')).catch(logError);
        return;
      }
      connecting=true;
      authClient=window.google.accounts.oauth2.initTokenClient({client_id:clientId,scope:SCOPE,callback:async token=>{
        connecting=false;
        if (!token?.access_token) { display('Autorização não concedida.',true); return; }
        sessionGeneration++;sessionNeedsConsent=false;sessionRetryAt=0;sessionIndicator(false);
        rememberWeeklySubject('');accessToken=token.access_token;
        expiresAt=Date.now()+(Number(token.expires_in||3600)*1000);
        localStorage.setItem(CONNECTED_KEY,'1');
        enabled=true;folderId='';photosId='';pdfsId='';
        syncScope='';syncMap={};photoSynced={};
        $('gdrive-disconnect').hidden=false;
        $('gdrive-connect').textContent='Google Drive conectado';
        display('Conectado ao Google Drive. Preparando pasta na raiz…');
        sessionMessage('Drive conectado nesta sessão. Para continuar conectado depois de fechar o aplicativo, toque em “Manter conta conectada” e autorize o acesso offline uma vez.');
        // Solicite autorização offline uma vez por aba, somente para membros aprovados.
        if(await tryAutomaticPersistence())return;
        await syncTeam();
        await showTeam();
        void sync();
        if(fullSyncRequested)void synchronizeEverything(true);
      },error_callback:()=>{connecting=false;display('A janela do Google foi fechada ou bloqueada. Toque em Reconectar para tentar novamente.',true)}});
      authClient.requestAccessToken({prompt:localStorage.getItem(CONNECTED_KEY)==='1'?'':'consent'});
    }catch(e){connecting=false;logError(e)}
  }
  // Só o endpoint de sessão, com um motivo explícito, pode exigir nova autorização.
  function personalSessionRejection(status,result){
    const reason=String(result?.code||'');
    const error=String(result?.error||'');
    if(status===401){
      if(['SESSION_MISSING','SESSION_INVALID','SESSION_EXPIRED','GOOGLE_REAUTH_REQUIRED'].includes(reason))return 'login';
      if(!reason&&['Sessão não disponível','Sessão inválida','Renove a autorização Google','Google exige nova autorização'].includes(error))return 'login';
    }
    if(status===403&&(reason==='MEMBER_NOT_APPROVED'||!reason&&error==='Conta não aprovada'))return 'blocked';
    return '';
  }
  function recoverGoogleAuthorization(token,status,message){
    if(token!==accessToken||!sessionWanted()||sessionNeedsConsent)return;
    if(status!==401&&!(status===403&&/^(?:Entre com sua conta Google aprovada|Conta Google aprovada necessária|Conta não aprovada|Acesso não aprovado|Acesso à equipe não aprovado)\.?$/i.test(String(message||''))))return;
    accessToken='';expiresAt=0;enabled=false;
    void restoreSession();
  }
  async function restoreSession({force=false}={}){
    if(appUpdatePriority)return false;
    if(validToken())return true;
    if(sessionCheck)return sessionCheck;
    if(!sessionWanted()||connecting||!navigator.onLine||(!force&&Date.now()<sessionRetryAt))return false;
    const generation=sessionGeneration;
    sessionMessage('Restaurando a conexão Google…');
    $('gdrive-connect').textContent='Restaurando conexão Google…';
    sessionCheck=(async()=>{
      try{
        const response=await fetch('/api/personal-session',{method:'POST',cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(85000)});
        const result=await response.json().catch(()=>({}));
        if(generation!==sessionGeneration||!sessionWanted())return false;
        if(!response.ok||!result.access_token){
          const rejection=personalSessionRejection(response.status,result);
          enabled=false;sessionNeedsConsent=Boolean(rejection);
          sessionRetryAt=Date.now()+(sessionNeedsConsent?300000:30000);
          if(sessionNeedsConsent){rememberWeeklySubject('');sessionIndicator(false);}
          if(sessionNeedsConsent){
            $('gdrive-connect').textContent='Reconectar Google';
            sessionMessage(rejection==='blocked'?'Conta não aprovada. Confira o acesso com o administrador.':'Autorize “Manter conectado” uma vez para renovar a sessão.');
            display('Google precisa de autorização. Vistorias locais preservadas.',true);
          }else{
            $('gdrive-connect').textContent='Google — tentando reconectar';
            sessionMessage('Conexão temporariamente indisponível. Nova tentativa automática.');
            display('Aguardando reconexão Google. Vistorias locais preservadas.');
          }
          return false;
        }
        accessToken=result.access_token;rememberWeeklySubject(result.subject||'');
        expiresAt=Date.now()+Number(result.expires_in||3600)*1000;
        enabled=true;sessionNeedsConsent=false;sessionRetryAt=0;sessionIndicator(true);
        try{sessionStorage.removeItem(PERSISTENCE_ATTEMPT_KEY);}catch{}
        $('gdrive-connect').textContent='Google Drive conectado';
        $('gdrive-disconnect').hidden=false;
        sessionMessage('Conexão automática ativa enquanto a autorização Google estiver válida.');
        display('Conta Google reconectada automaticamente: '+(result.email||'conta autorizada'));
        // Do not make requests wait for reports, photos or the team UI.
        Promise.resolve().then(async()=>{if(generation!==sessionGeneration||!validToken())return;await synchronizeEverything(false);if(generation===sessionGeneration&&validToken())void showTeam();}).catch(()=>{});
        return true;
      }catch(e){
        if(generation!==sessionGeneration||!sessionWanted())return false;
        sessionRetryAt=Date.now()+30000;
        $('gdrive-connect').textContent='Google — tentando reconectar';
        sessionMessage('Não foi possível verificar a sessão agora. Nova tentativa automática.');
        display('Aguardando reconexão Google. Vistorias locais preservadas.');
        return false;
      }finally{sessionCheck=null;}
    })();
    return sessionCheck;
  }
  async function ensureGoogleSession(){
    if(validToken())return;
    if(!navigator.onLine)throw Error('Sem internet. Seus registros continuam salvos.');
    if(await restoreSession())return;
    if(validToken())return;
    if(sessionWanted()&&!sessionNeedsConsent)throw Error('Não foi possível renovar a conexão Google agora. Tente atualizar em instantes.');
    throw Object.assign(Error('Autorize sua conta Google na aba Nuvem.'),{code:'GOOGLE_LOGIN_REQUIRED'});
  }
  async function tryAutomaticPersistence(){
    // Personal offline authorization is available on every approved application origin.
    // The per-tab guard below prevents repeated OAuth redirects; the server still validates membership and origin.
    try{
      if(sessionStorage.getItem(PERSISTENCE_ATTEMPT_KEY))return false;
      const {member}=await teamRequest('POST',{action:'request'});
      if(member?.status!=='approved')return false;
      sessionStorage.setItem(PERSISTENCE_ATTEMPT_KEY,'1');
      return await enablePersistent();
    }catch{return false;}
  }
  async function enablePersistent(){
    try{
      assertReady();
      sessionMessage('Abrindo autorização do Google para manter a conta conectada entre acessos…');
      const r=await fetch('/api/team-drive-authorize?personal=1',{method:'POST',cache:'no-store',credentials:'same-origin',headers:{Authorization:'Bearer '+accessToken}});
      const d=await r.json().catch(()=>({}));
      if(!r.ok||!d.url)throw Error(d.error||'Autorização indisponível');
      if(typeof historyReady!=='undefined'&&historyReady&&typeof persistCurrent==='function'){
       if(saveTimer)await persistCurrent();else if(typeof persistQueue!=='undefined')await persistQueue;
      }
      location.assign(d.url);
      return true;
    }catch(e){display(e.message,true);sessionMessage('Falha ao ativar conexão automática: '+e.message);return false;}
  }
  function disconnect() {
    stopTeamLive();
    const token=accessToken;
    const disconnectingSubject=queueMember?.google_subject;
    if(disconnectingSubject)localStorage.removeItem('vistoria-push-active:'+disconnectingSubject);
    if('serviceWorker' in navigator)void navigator.serviceWorker.getRegistration().then(async reg=>{const sub=await reg?.pushManager?.getSubscription();if(!sub)return;const subscription=sub.toJSON();await sub.unsubscribe();if(token)await fetch('/api/team-push',{method:'DELETE',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({subscription}),cache:'no-store'});}).catch(()=>{});
    queueMember=null;++queueGeneration;$('gdrive-queue')?.replaceChildren();clearSharedTrashIndex();
    sessionGeneration++;sessionNeedsConsent=false;sessionRetryAt=0;sessionIndicator(false);
    localStorage.removeItem(CONNECTED_KEY);rememberWeeklySubject('');
    try{sessionStorage.removeItem(PERSISTENCE_ATTEMPT_KEY);}catch{}
    if(disconnectingSubject)void window.VistoriaBackground?.clearFor(disconnectingSubject).catch(()=>{});
    void fetch('/api/personal-session',{method:'DELETE',cache:'no-store',credentials:'same-origin'}).catch(()=>{});
    accessToken='';expiresAt=0;enabled=false;clearTimeout(scheduled);
    $('gdrive-disconnect').hidden=true;
    $('gdrive-connect').textContent='Conectar Google';
    googleAccount='';folderId='';photosId='';pdfsId='';syncScope='';syncMap={};photoSynced={};remoteItems=[];
    setTeamSyncStatus('');
    fullSyncState='pending';fullSyncRequested=false;frontTeamOutcome=null;frontOtherConfirmation=null;frontFailureGate.reset();lastFrontCheck=null;resetFrontStages();paintFrontSyncAlert();
    ++teamViewGeneration;$('gdrive-team-users')?.replaceChildren();if($('gdrive-team-status'))$('gdrive-team-status').textContent='Conta desconectada';
    if(token&&window.google?.accounts?.oauth2)window.google.accounts.oauth2.revoke(token,()=>{});
    display('Desconectado. Arquivos já enviados continuam no Google Drive.');
    sessionMessage('Conexão automática desativada neste aparelho.');
  }
  // HTTP 200 without valid JSON is a transport failure, never an acknowledged write.
  async function teamJsonRequest(url,options){
    const token=accessToken;
    const attempts=options.method==='GET'?3:1;
    for(let attempt=0;attempt<attempts;attempt++){
      if(accessToken!==token||!validToken()||navigator.onLine===false)throw Error('Conexão alterada; registro preservado.');
      try{
        const response=await fetch(url,{...options,redirect:'error'});
        const data=await response.json().catch(()=>null);
        if(!data||typeof data!=='object'||Array.isArray(data)){
          throw Object.assign(Error('Resposta da equipe inválida; nova tentativa automática.'),{status:response.ok?503:response.status,uncertain:true});
        }
        if(!response.ok)recoverGoogleAuthorization(token,response.status,data.error);
        return {response,data};
      }catch(e){
        if(attempt===attempts-1||[401,403,404,409].includes(e?.status))throw e;
        await new Promise(resolve=>setTimeout(resolve,350*(attempt+1)));
      }
    }
  }
  async function teamRequest(method='GET',body=null,list=false){
    assertReady();
    const {response,data}=await teamJsonRequest('/api/team'+(list?'?list=1':''),{method,cache:'no-store',signal:AbortSignal.timeout(45000),headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    if(!response.ok||data.error)throw Object.assign(Error(data.error||'Falha no cadastro.'),{status:response.status});
    return data;
  }
  async function reportRequest(method='GET',id='',body=null,history=false,trash=false,version=null,part=null,downloadRevision=null,stateOnly=false){
    assertReady();
    if(method==='POST'&&body?.document){const bytes=new TextEncoder().encode(JSON.stringify(body.document));if(bytes.length>3000000){if(bytes.length>60000000)throw Error('Relatório acima de 60 MB. Reduza as fotos.');const {member}=await teamRequest();if(member?.status!=='approved')throw Error('Acesso não aprovado');const uploadToken=accessToken,uploadSubject=member.google_subject;const checkUploadSession=()=>{if(accessToken!==uploadToken||!validToken()||queueMember?.google_subject!==uploadSubject)throw Error('Sessão alterada durante o envio em partes');};checkUploadSession();const hash=await digest(body.document);const queueKey='vistoria-upload:'+member.google_subject+':'+id;let pending;try{pending=JSON.parse(localStorage.getItem(queueKey)||'null');}catch{}if(!pending||pending.hash!==hash||pending.revision!==body.revision||Date.now()-pending.created>86400000){pending={upload_id:crypto.randomUUID(),hash,revision:body.revision,created:Date.now()};localStorage.setItem(queueKey,JSON.stringify(pending));}const upload_id=pending.upload_id;const size=750000;const total=Math.ceil(bytes.length/size);checkUploadSession();const staged=await reportRequest('POST',id,{action:'upload-status',upload_id,revision:body.revision});if(!Array.isArray(staged.parts)||staged.parts.length>total||staged.parts.some(p=>!Number.isSafeInteger(p)||p<0||p>=total)||new Set(staged.parts).size!==staged.parts.length)throw Error('Recibo de partes inválido');const received=new Set(staged.parts);for(let part=0;part<total;part++){checkUploadSession();if(received.has(part))continue;const chunk=bytes.subarray(part*size,(part+1)*size);let binary='';for(let i=0;i<chunk.length;i+=8192)binary+=String.fromCharCode(...chunk.subarray(i,i+8192));const ack=await reportRequest('POST',id,{action:'upload-part',upload_id,part,payload:btoa(binary),revision:body.revision});if(ack?.ok!==true)throw Error('Parte não confirmada');setTeamSyncStatus('Enviando relatório: '+(part+1)+'/'+total);}const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');checkUploadSession();const result=await reportRequest('POST',id,{action:'upload-finish',upload_id,total,revision:body.revision,sha256,...(body.deletedAt?{deletedAt:body.deletedAt}:{})});if(result.content_sha256!==undefined&&result.content_sha256!==hash)throw Error('Integridade do recibo de envio em partes não confirmada');localStorage.removeItem(queueKey);return result;}}
    const {response:r,data:d}=await teamJsonRequest('/api/team-reports'+(id?'?id='+encodeURIComponent(id)+(history?'&history=1':version!==null?'&version='+encodeURIComponent(version):'')+(part!==null?'&part='+part+'&revision='+encodeURIComponent(downloadRevision):'')+(stateOnly==='trash-details'?'&trash-details=1':stateOnly==='receipt'?'&receipt=1':stateOnly?'&state=1':''):(trash==='state'?'?trash-state=1':trash?'?trash=1':'')),{method,cache:'no-store',signal:AbortSignal.timeout(60000),headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    if(!r.ok||d.error)throw Object.assign(Error(d.error||'Falha na vistoria compartilhada'),{status:r.status});if(d.segmented){if(!Number.isInteger(d.total)||d.total<1||d.total>80)throw Error('Quantidade de partes inválida');const chunks=[];let length=0;for(let i=0;i<d.total;i++){const p=await reportRequest('GET',id,null,false,false,version,i,d.revision);if(p.part!==i||p.total!==d.total||p.revision!==d.revision)throw Error('Download inconsistente');const chunk=Uint8Array.from(atob(p.payload),c=>c.charCodeAt(0));chunks.push(chunk);length+=chunk.length;}const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}const document=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(d.content_sha256!==undefined&&await digest(document)!==d.content_sha256)throw Error('Integridade do download em partes não confirmada');return {...d,document};}if(d.document&&d.content_sha256!==undefined&&await digest(d.document)!==d.content_sha256)throw Error('Integridade do download não confirmada');if(method==='POST'&&body?.document&&d.content_sha256!==undefined&&await digest(body.document)!==d.content_sha256)throw Error('Integridade do recibo não confirmada');return d;
  }
  // Alertas por ID de vistoria, somente após confirmação do servidor.
  const noticeMemory=new Map();
  function noticeKey(account){return 'vistoria-new-notices:v1:'+account;}
  function noticeIds(account){try{const raw=localStorage.getItem(noticeKey(account));if(raw!==null)return new Set(JSON.parse(raw));}catch{}return noticeMemory.get(account)||null;}
  function saveNoticeIds(account,ids){noticeMemory.set(account,ids);try{localStorage.setItem(noticeKey(account),JSON.stringify([...ids]));}catch{}}
  function seedNoticeIds(account,remote,baseline){if(noticeIds(account)!==null)return;saveNoticeIds(account,new Set([...remote.map(x=>x.report_id),...Object.keys(baseline),...(sharedTrashAccount===account?sharedTrashIndex.map(x=>x.report_id):[])]));}
  function newReportNotice(account,id,doc,direction){
    const ids=noticeIds(account)||new Set();if(ids.has(id))return;ids.add(id);saveNoticeIds(account,ids);if(window.VistoriaWorkHours&&!window.VistoriaWorkHours.inHours())return;
    const tags=[...new Set((doc?.records||[]).map(p=>p.tag).filter(Boolean))].slice(0,3);
    const detail=[tags.join(' · ')||doc?.meta?.title||'Vistoria',doc?.meta?.author].filter(Boolean).join(' — ');
    const title=direction==='sent'?'Nova vistoria enviada à equipe':'Nova vistoria sincronizada';
    const host=$('gdrive-new-notice-feed');
    if(host){
      const row=document.createElement('div');row.style.cssText='display:flex;gap:12px;align-items:center;justify-content:space-between;border:1px solid #93c5fd;border-radius:8px;background:#eff6ff;color:#1e3a8a;padding:10px;margin:6px 0;pointer-events:auto;';
      const msg=document.createElement('span');msg.textContent=title+' · '+detail;
      const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='secondary';dismiss.textContent='×';dismiss.setAttribute('aria-label','Dispensar notificação');dismiss.onclick=()=>row.remove();row.append(msg,dismiss);host.prepend(row);
      while(host.children.length>5)host.lastElementChild.remove();setTimeout(()=>row.remove(),12000);
    }else if(typeof notify==='function')notify(title+' · '+detail);
    // Sem dados industriais na tela bloqueada.
    if(!localStorage.getItem('vistoria-push-active:'+account)&&'Notification' in window&&Notification.permission==='granted'&&'serviceWorker' in navigator)void navigator.serviceWorker.getRegistration().then(reg=>reg?.showNotification(title,{body:'Abra o Vistoria Técnica para consultar.',icon:'/vistoria-notification-icon-v2.png',badge:'/vistoria-notification-badge-v2.png',tag:'vistoria-new-'+id,renotify:false})).catch(()=>{});
  }
  let teamRunning=false;
  // Um salvamento ocorrido durante a sincronização não pode perder seu envio.
  const TEAM_SYNC_INTERVAL=5000;
  function syncPollDelay(healthy,streamReady=false){return healthy?(streamReady?120000:60000):10000;}
  function catalogPollDelay(){return fullSyncState==='confirmed'?120000:15000;}
  let teamLive=null,teamLiveLoading=false,lastTeamPoll=0;
  async function connectTeamLive(){
    if(!validToken()||navigator.onLine===false||document.visibilityState!=='visible')return;
    if(!teamLive&&!teamLiveLoading){teamLiveLoading=true;try{const {createTeamLive}=await import('./team-live.mjs');teamLive=createTeamLive({token:()=>validToken()?accessToken:'',visible:()=>document.visibilityState==='visible',online:()=>navigator.onLine!==false,onChange:()=>scheduleTeamSync(100)});}catch{}finally{teamLiveLoading=false}}
    if(teamLive)void teamLive.start();
  }
  function stopTeamLive(){teamLive?.stop();}
  let teamSyncTimer=null;
  function scheduleTeamSync(delay=500){
    if(!validToken()||navigator.onLine===false)return;
    if(teamSyncTimer!==null)clearTimeout(teamSyncTimer);
    teamSyncTimer=setTimeout(()=>{
      teamSyncTimer=null;
      if(!validToken()||navigator.onLine===false)return;
      if(teamRunning||fullSyncRunning){scheduleTeamSync(1000);return;}
      void syncTeam();
    },delay);
  }
  function setTeamSyncStatus(message){const status=$('gdrive-team-sync-result');if(status)status.textContent=message;}
  const TEAM_IDS='vistoria-team-known-ids';
  const LOCAL_COPY_IDS='vistoria-team-local-copy-ids';
  function rememberTeamIds(remote){const ids=new Set(JSON.parse(localStorage.getItem(TEAM_IDS)||'[]')),copies=new Set(JSON.parse(localStorage.getItem(LOCAL_COPY_IDS)||'[]'));for(const item of remote){ids.add(item.report_id);copies.delete(item.report_id);}localStorage.setItem(TEAM_IDS,JSON.stringify([...ids]));localStorage.setItem(LOCAL_COPY_IDS,JSON.stringify([...copies]));}
  function isTeamReport(id){return JSON.parse(localStorage.getItem(TEAM_IDS)||'[]').includes(id);}
  function isLocalCopy(id){return JSON.parse(localStorage.getItem(LOCAL_COPY_IDS)||'[]').includes(id);}
  function rememberLocalCopy(id){const copies=new Set(JSON.parse(localStorage.getItem(LOCAL_COPY_IDS)||'[]'));copies.add(id);localStorage.setItem(LOCAL_COPY_IDS,JSON.stringify([...copies]));const ids=new Set(JSON.parse(localStorage.getItem(TEAM_IDS)||'[]'));ids.add(id);localStorage.setItem(TEAM_IDS,JSON.stringify([...ids]));}
  function isSharedTrashReport(id){return isTeamReport(id)&&!isLocalCopy(id);}
  let sharedTrashIndex=[],sharedTrashAccount=null,sharedTrashStamp=null;
  const trashSummaries=new Map();let trashSummaryBusy=false;
  const trashSummaryKey=(account,item)=>account+':'+item.report_id+':'+item.revision;
  async function trashSummaryFor(item,member){
    const account=member.google_subject,token=accessToken,key=trashSummaryKey(account,item),cached=trashSummaries.get(key);
    if(cached&&cached.retryAt>Date.now())return cached.data;
    const data=await reportRequest('GET',item.report_id,null,false,false,null,null,null,'trash-details');
    if(accessToken!==token||!validToken()||data.report_id!==item.report_id||data.revision!==item.revision)throw Error('Resumo desatualizado');
    trashSummaries.set(key,{data,retryAt:data.partial?Date.now()+60000:Infinity});return data;
  }
  async function loadTrashSummaries(member){
    if(trashSummaryBusy)return;trashSummaryBusy=true;
    const account=member.google_subject,token=accessToken;
    try{
      const targets=sharedTrashIndex.filter(x=>!x.purged_at&&(!trashSummaries.has(trashSummaryKey(account,x))||trashSummaries.get(trashSummaryKey(account,x)).retryAt<=Date.now())).slice(0,3);
      await Promise.allSettled(targets.map(async item=>{try{await trashSummaryFor(item,member);}catch{if(accessToken===token&&queueMember?.google_subject===account)trashSummaries.set(trashSummaryKey(account,item),{data:null,retryAt:Date.now()+60000});}}));
      if(accessToken===token&&queueMember?.google_subject===account&&targets.length)await window.refreshTrash?.();
    }finally{trashSummaryBusy=false;}
  }
  function clearSharedTrashIndex(){sharedTrashIndex=[];sharedTrashAccount=null;sharedTrashStamp=null;trashSummaries.clear();void window.refreshTrash?.();}
  function validTrashIndex(rows){return Array.isArray(rows)&&new Set(rows.map(x=>x?.report_id)).size===rows.length&&rows.every(x=>x&&Number.isFinite(Date.parse(x.deleted_at))&&Number.isSafeInteger(x.revision)&&x.revision>0&&/^[a-zA-Z0-9_-]{1,100}$/.test(x.report_id));}
  function unresolvedTrashCount(index,local){const deleted=new Set(index.map(x=>x.report_id));return local.filter(x=>deleted.has(x.id)).length;}
  async function syncSharedTrashIndex(member){
    const token=accessToken,account=member.google_subject;
    const packet=await reportRequest('GET','',null,false,'state');
    if(!validTrashIndex(packet.reports))throw Error('Índice da lixeira inválido ou duplicado');
    if(accessToken!==token||queueMember?.google_subject!==account||!validToken())return;
    sharedTrashIndex=packet.reports;sharedTrashAccount=account;sharedTrashStamp=new Date().toISOString();rememberTeamIds(sharedTrashIndex);
    const keys=new Set(sharedTrashIndex.filter(x=>!x.purged_at).map(x=>trashSummaryKey(account,x)));for(const key of trashSummaries.keys())if(!keys.has(key))trashSummaries.delete(key);
    void loadTrashSummaries(member).catch(()=>{});
    const local=await idbReq(db.transaction('trash').objectStore('trash').getAll());
    for(const row of local){const item=sharedTrashIndex.find(x=>x.report_id===row.id);if(item&&accessToken===token&&queueMember?.google_subject===account){await markTeamTrash(row.id,account,item.revision);if(item.purged_at)await expireLocalTeamTrash(item,member);}}
  }
  let queueRunning=false,queueMember=null,queueGeneration=0;
  let syncRecordFailures=new Map(),lastHealthReport=0,lastHealthSignature='',healthReportQueue=Promise.resolve();
  async function publishSyncHealth(member,counts){
   const subject=member.google_subject,token=accessToken,generation=queueGeneration;
   if(!validToken()||queueMember?.google_subject!==subject)return;
   const signature=JSON.stringify([subject,counts.pending,counts.failures,counts.conflicts,counts.missing]);
   // Serialize writes so an older diagnosis cannot overwrite a newer one
   // from this session. Only unchanged diagnostics are rate-limited.
   const run=async()=>{
    if(!validToken()||accessToken!==token||queueGeneration!==generation||queueMember?.google_subject!==subject)return;
    if(signature===lastHealthSignature&&Date.now()-lastHealthReport<30000)return;
    try{
     const key='vistoria-sync-device-v1';let device=localStorage.getItem(key);if(!device){device=crypto.randomUUID();localStorage.setItem(key,device);}
     await teamRequest('POST',{action:'sync-health',device,...counts});
     if(accessToken===token&&queueGeneration===generation&&queueMember?.google_subject===subject){lastHealthReport=Date.now();lastHealthSignature=signature;}
    }catch{lastHealthReport=0;lastHealthSignature='';}
   };
   healthReportQueue=healthReportQueue.then(run,run);return healthReportQueue;
  }
  function paintSyncCards(states){
   for(const card of document.querySelectorAll('[data-area-report-id]')){
    const id=card.dataset.areaReportId;let line=card.querySelector('[data-report-sync-indicator]');
    if(card.dataset.localDraft==='true'&&!syncRecordFailures.has(id)){line?.remove();card.querySelector('[data-retry-report]')?.remove();continue;}
    if(!line){line=document.createElement('p');line.dataset.reportSyncIndicator='1';line.style.cssText='font-size:12px;font-weight:700;margin:5px 0';card.querySelector('h3')?.after(line);}
    const error=syncRecordFailures.get(id),state=states.get(id)||'Aguardando confirmação';
    const confirmed=state.startsWith('Revisão confirmada')&&!error;
    const awaiting=Boolean(error&&/^(Envio em partes:|Envio em fila;|Envio em partes em andamento|Revisão anterior confirmada)/.test(error));
    const editorWaiting=Boolean(error&&editorSyncIssue(id+': '+error));
    line.style.color=error&&!editorWaiting&&!awaiting?'#b91c1c':confirmed?'#167344':'#9a580a';
    line.textContent=editorWaiting?'● Recuperação do salvamento · dados preservados':awaiting?'● '+error:error?'● Falha no envio · '+error:confirmed?'● Sincronizada · '+state:'● '+state;
    let retry=card.querySelector('[data-retry-report]');if(!confirmed&&(error||state.includes('pendente')||state.includes('aguardando envio'))){if(!retry){retry=document.createElement('button');retry.type='button';retry.className='secondary';retry.dataset.retryReport=id;retry.textContent='Sincronizar esta vistoria';retry.onclick=()=>retryReportNow(id,retry);line.after(retry)}}else retry?.remove();
   }
  }
  // A edição local salva prevalece nos conflitos. CAS, histórico e recibo
  // protegem contra gravações concorrentes e perda de versões.
  async function publishLocalConflict(account,row,remote,job=null){
    const id=row.id,token=accessToken,hash=await digest(row.document);
    const sessionOK=()=>token===accessToken&&validToken()&&queueMember?.google_subject===account&&!appUpdatePriority;
    const check=async()=>{
      const latest=await idbReq(db.transaction('reports').objectStore('reports').get(id));
      const marker=await idbReq(db.transaction('draft').objectStore('draft').get('deleted-report:'+id));
      if(!sessionOK()||marker||!latest||await digest(latest.document)!==hash||!await activeMatchesSaved(id,hash))throw Error('Registro local alterado ou indisponível; nova tentativa necessária.');
    };
    if(!validate(row)||remote?.deleted_at||remote?.purged_at)throw Error('Registro inválido ou excluído; envio bloqueado.');
    await check();
    const revision=remote?.revision??0;
    const packet=remote?await reportRequest('GET',id):null;
    if(packet&&(packet.revision!==revision||!packet.document))throw Object.assign(Error('Revisão remota mudou; nova tentativa necessária.'),{status:409});
    const queue=window.VistoriaBackground;
    const pending=(await queue?.list?.()||[]).find(j=>j.subject===account&&j.id===id&&['pending','conflict'].includes(j.state));
    if(pending&&(pending.leaseUntil>Date.now()||(job&&pending.generation!==job.generation)))throw Error('Envio anterior em andamento; nova tentativa necessária.');
    await check();
    const tx=db.transaction('draft','readwrite'),done=txDone(tx);
    tx.objectStore('draft').put({reportId:id,account,remoteRevision:revision,local:row.document,remote:packet?.document??null,queuedConflict:pending??null,reason:'local-conflict-priority',created:new Date().toISOString()},'team-conflict:'+account+':'+id+':'+crypto.randomUUID());
    await done;
    if(pending&&(!queue.holdForOverwrite||!await queue.holdForOverwrite(pending)))throw Error('Fila alterada; nova tentativa necessária.');
    await check();
    let confirmed=revision;
    let equal=false;
    if(packet){try{equal=await canonicalReceiptMatches(id,revision,row.document);}catch(e){if(e?.status!==404)throw e;}}
    if(!equal){
      await check();
      try{
        const receipt=await reportRequest('POST',id,{document:row.document,revision});
        if(receipt.revision!==revision+1||!sessionOK())throw Error('Recibo do envio local não confirmado.');
        confirmed=receipt.revision;
      }catch(e){
        // A resposta pode ter se perdido após a gravação: conferir antes de reenviar.
        if(e?.status===409||!sessionOK())throw e;
        const state=await teamState(id).catch(()=>null);
        if(!state||state.deleted_at||state.purged_at||state.revision<=revision||!await canonicalReceiptMatches(id,state.revision,row.document))throw e;
        confirmed=state.revision;
      }
    }
    if(!await canonicalReceiptMatches(id,confirmed,row.document)||!sessionOK())throw Error('Conteúdo local ainda não confirmado na nuvem.');
    if(pending){
      const cleared=pending.hash===hash&&confirmed>pending.revision?await queue.confirmConflict(pending,confirmed):await queue.discardConflict({...pending,state:'conflict'});
      if(!cleared)throw Error('Fila alterada; cópias preservadas.');
    }
    if(!sessionOK())throw Error('Sessão alterada após o envio.');
    const key='vistoria-team-baseline:'+account,latest=JSON.parse(localStorage.getItem(key)||'{}');
    latest[id]={revision:confirmed,hash};localStorage.setItem(key,JSON.stringify(latest));
    rememberTeamIds([{report_id:id}]);await rememberTeamSnapshot(account,id,confirmed,row.document);
    syncRecordFailures.delete(id);markTeamRenewed(id,confirmed);
    return {revision:confirmed,hash};
  }
  // Reenvio individual: prioridade explícita à versão local, com histórico e recibo.
  let manualReportPriority=null;
  async function retryReportNow(id,button){
   if(!validToken()||navigator.onLine===false)return notify('Conecte-se à internet e à conta Google.');
   if(manualReportPriority)return notify('Já existe um envio individual solicitado.');
   if(appUpdatePriority)return notify('Atualização do aplicativo em andamento.');
   const token=accessToken,account=queueMember?.google_subject;
   if(!account)return notify('Conta da equipe não confirmada.');
   const sessionOK=()=>accessToken===token&&validToken()&&queueMember?.google_subject===account&&!appUpdatePriority;
   manualReportPriority=id;let ownsTeamLock=false;button.disabled=true;button.textContent='Envio priorizado · aguardando operação atual…';
   try{
    // Reservar a próxima janela de envio; não interromper uma gravação em curso.
    const waitDeadline=Date.now()+25000;
    while(teamRunning||fullSyncRunning||running||historyBusy||busy){
     if(Date.now()>=waitDeadline)throw Error('Operação atual ainda em andamento; envio salvo para nova tentativa automática.');
     if(!sessionOK()||navigator.onLine===false)throw Error('Conexão alterada; registro preservado.');
     await new Promise(resolve=>setTimeout(resolve,250));
    }
    if(!sessionOK())throw Error('Sessão alterada.');
    teamRunning=true;ownsTeamLock=true;button.textContent='Conferindo e enviando…';
    if(saveTimer)await persistCurrent();else await persistQueue;
    if(!sessionOK())throw Error('Sessão alterada.');
    const approved=(await teamRequest()).member;if(!sessionOK()||approved?.status!=='approved'||approved.google_subject!==account)throw Error('Conta não confirmada.');
    const row=await idbReq(db.transaction('reports').objectStore('reports').get(id));
    if(!row||!validate(row))throw Error('Registro local indisponível ou inválido.');
    const hash=await digest(row.document);
    if(!await activeMatchesSaved(id,hash))throw Error('Salve e feche a edição antes de enviar.');
    const marker=await idbReq(db.transaction('draft').objectStore('draft').get('deleted-report:'+id));if(marker)throw Error('Registro na lixeira; envio bloqueado.');
    const remote=await teamState(id).catch(e=>{if(e?.status===404)return null;throw e});
    if(!sessionOK())throw Error('Sessão alterada.');
    if(remote?.deleted_at||remote?.purged_at)throw Error('Registro excluído na nuvem; envio bloqueado.');
    const key='vistoria-team-baseline:'+account,baseline=JSON.parse(localStorage.getItem(key)||'{}');
    const previous=baseline[id];
    if(!remote&&isTeamReport(id)&&previous?.revision>0)throw Error('Registro compartilhado ausente; conferir lixeira antes de recriar.');
    let receipt;
    if(remote&&previous){
      const job=(await window.VistoriaBackground?.list?.()||[]).find(j=>j.subject===account&&j.id===id&&['pending','conflict'].includes(j.state));
      if(job&&(!job.document||job.integrityError||await digest(job.document)!==job.hash))throw Error('Fila anterior protegida; integridade não confirmada.');
      receipt=await syncLatestSavedFields(approved,row,previous,baseline,key,job||null);
    }else if(remote){
      if(!await canonicalReceiptMatches(id,remote.revision,row.document))throw Error('Base de comparação ausente; alterações preservadas para revisão.');
      if(!sessionOK())throw Error('Sessão alterada.');
      baseline[id]={revision:remote.revision,hash};localStorage.setItem(key,JSON.stringify(baseline));
      await rememberTeamSnapshot(account,id,remote.revision,row.document);receipt={revision:remote.revision};
    }else{
      receipt=await publishLocalConflict(account,row,null);
    }
    if(!sessionOK())throw Error('Recibo não confirmado neste aparelho.');
    notify('Envio confirmado na nuvem — revisão '+receipt.revision+'.');
   }catch(e){syncRecordFailures.set(id,e?.message||'Envio não confirmado');notify(e?.message||'Envio não confirmado; dados preservados.');}
   finally{if(ownsTeamLock)teamRunning=false;manualReportPriority=null;button.disabled=false;button.textContent='Sincronizar esta vistoria';if(sessionOK()){await showPendingQueue(queueMember);scheduleTeamSync(1000);}}
  }
  async function showPendingQueue(member){
    const host=$('gdrive-queue');if(!host||queueRunning||!member)return;
    const generation=queueGeneration;
    queueRunning=true;
    try{
      const baseline=JSON.parse(localStorage.getItem('vistoria-team-baseline:'+member.google_subject)||'{}');
      const local=await reports();const pending=[],states=new Map();
      const jobs=window.VistoriaBackground?.list?await window.VistoriaBackground.list():[];
      const outstanding=new Set(jobs.filter(j=>j.subject===member.google_subject&&['pending','conflict'].includes(j.state)).map(j=>j.id));
      for(const item of local){
        const prev=baseline[item.id];
        if(localOnlyDraft(item,prev)){states.set(item.id,'Rascunho local · sem pontos salvos · não é falha de envio');continue;}
        if(prev){const changed=await digest(item.document)!==prev.hash;states.set(item.id,changed?(navigator.onLine?'Alteração pendente':'Salva offline'):'Revisão confirmada · '+prev.revision);if(changed)pending.push(item);else if(!outstanding.has(item.id))syncRecordFailures.delete(item.id);}
        else if(isTeamReport(item.id))states.set(item.id,'Aguardando confirmação da revisão');
        else if(item.document?.records?.length||item.document?.deletedPoints?.length){states.set(item.id,validate(item)?'Salva no aparelho · aguardando envio':'Registro local precisa de revisão para sincronizar');pending.push(item);}
      }
      if(generation!==queueGeneration)return;
      cloudPendingSnapshot={generation,subject:member.google_subject,count:pending.length};paintCloudPending();
      paintSyncCards(states);
      for(const card of document.querySelectorAll('.cloud-report-card[data-report-id]')){const label=card.querySelector('[data-team-sync-status]');if(label)label.textContent=states.get(card.dataset.reportId)||'Aguardando confirmação';}
      host.replaceChildren();
      const title=document.createElement('p');title.textContent=pending.length+' vistoria(s) com alterações locais a verificar na sincronização.';host.append(title);
      for(const item of pending){const row=document.createElement('p');row.textContent=[item.document.meta?.workOrder?'OS '+item.document.meta.workOrder:'',item.document.meta?.number||item.document.meta?.title||item.id,syncRecordFailures.get(item.id)||states.get(item.id)||'Aguardando envio',navigator.onLine?'':'Sem internet'].filter(Boolean).join(' · ');host.append(row);}
    }catch{if(generation===queueGeneration){cloudPendingSnapshot=null;paintCloudPending();host.textContent='Não foi possível consultar as alterações locais.';}}finally{queueRunning=false;if(generation!==queueGeneration&&queueMember)void showPendingQueue(queueMember);}
  }
  // Não sobrescrever nem publicar dados digitados que ainda não foram salvos.
  // Same JSON values, ignoring only object-property order, never array order.
  function sameEditorDocument(a,b){
    if(JSON.stringify(a)===JSON.stringify(b))return true;
    const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
    return canonical(a)===canonical(b);
  }
  // Legacy schema permits these specific optional strings to be absent.
  // Rendering turns absent strings into ''. Keep all actual values and all
  // other fields exact, including photos, histories, IDs and pending editing.
  function sameLegacyEditorProjection(live,stored){
    // Copy only the containers being normalized; large photo arrays are not cloned.
    const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
    const withDefaults=(obj,keys)=>{
      const result={...obj};
      for(const key of keys)if(result[key]===undefined)result[key]='';
      return result;
    };
    const normalize=doc=>{
      if(!object(doc))return doc;
      const copy={...doc};
      // The point-trash renderer initializes a missing legacy array to [].
      // Never equate null, invalid entries or a nonempty trash with an empty array.
      if(doc.deletedPoints===undefined)copy.deletedPoints=[];
      if(object(doc.meta))copy.meta=withDefaults(doc.meta,['sourcePdf','sourcePdfName','sourcePdfRecovered']);
      if(object(doc.pending)&&object(doc.pending.fields))copy.pending={...doc.pending,fields:withDefaults(doc.pending.fields,['completionDate','completionWork','completionBy','analysisHistory','analysisDraft'])};
      return copy;
    };
    return sameEditorDocument(normalize(live),normalize(stored));
  }
  // A rotina can derive presentation fields on fill. Trust that projection only
  // for the same ID, exact source revision and unchanged rendered snapshot.
  let editorProjection=null,editorOrigin=null;
  const editorGuardReasons=new Map();
  function rememberEditorProjection(id,source,rendered){
    editorProjection=id?{id,source:JSON.stringify(source),rendered:JSON.stringify(rendered)}:null;
    editorOrigin=id?{id,source:JSON.stringify(source)}:null;
  }
  function consultationSource(id,live){
    if(!editorProjection||editorProjection.id!==id||JSON.stringify(live)!==editorProjection.rendered)return null;
    return JSON.parse(editorProjection.source);
  }
  // Selecting an existing point changes only the editor's working copy.
  // Require a proven source before treating selection as consultation.
  function beginPointConsultation(){
    if(!historyReady||busy||saveTimer||!activeReportId)return null;
    const live=structuredClone(data()),id=activeReportId;
    const source=consultationSource(id,live)||((typeof historyItems!=='undefined')?historyItems.find(r=>r.id===id)?.document:null);
    if(!source||(!consultationSource(id,live)&&!sameEditorDocument(live,source)))return null;
    return {id,source:structuredClone(source),before:live};
  }
  function finishPointConsultation(ticket,index){
    if(!ticket||activeReportId!==ticket.id||saveTimer||busy||editing!==index)return false;
    const live=data(),strip=d=>{const copy={...d};delete copy.pending;return copy;};
    if(!sameEditorDocument(strip(ticket.before),strip(live)))return false;
    rememberEditorProjection(ticket.id,ticket.source,live);
    return true;
  }
  // Recover a legacy consultation that was opened before this version.
  // The working point must exactly equal the existing saved point; no actual
  // field, photo, metadata, or record changes can be classified as consultation.
  function unchangedPointConsultation(live,stored){
    const pending=live?.pending,index=pending?.editing;
    if(!Number.isInteger(index)||index<0||!Array.isArray(stored?.records)||!stored.records[index])return false;
    const point=stored.records[index],fields=pending.fields;
    if(!fields||typeof fields!=='object'||!Array.isArray(pending.photos)||!sameEditorDocument(pending.photos,point.photos||[]))return false;
    if(!Object.keys(fields).length||Object.keys(fields).some(key=>String(fields[key]??'')!==String(point[key]??'')))return false;
    const strip=d=>{const copy={...d};delete copy.pending;return copy;};
    return sameEditorDocument(strip(live),strip(stored));
  }
  function editorMatchesStoredDocument(id,live,stored){
    if(sameEditorDocument(live,stored))return true;
    return !!editorProjection&&editorProjection.id===id&&
      sameEditorDocument(JSON.parse(editorProjection.source),stored)&&
      JSON.stringify(live)===editorProjection.rendered;
  }
  function rememberDurableEditor(id,doc){
    if(activeReportId===id){const source=JSON.stringify(doc);editorOrigin={id,source};editorProjection={id,source,rendered:source};}
  }
  // Diagnostic names only: no field values, photos, or personal details.
  function editorDifferencePaths(live,stored){
    const paths=[];
    const walk=(a,b,path)=>{
      if(paths.length>=8||sameEditorDocument(a,b))return;
      if(a&&b&&typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b)){
        for(const k of new Set([...Object.keys(a),...Object.keys(b)]))walk(a[k],b[k],path.concat(k));
      }else if(Array.isArray(a)&&Array.isArray(b)&&path[0]==='records'&&path.length===1&&a.length===b.length){
        for(let i=0;i<a.length;i++)walk(a[i],b[i],path.concat(String(i+1)));
      }else paths.push(path.join('.')||'documento');
    };
    walk(live,stored,[]);return paths;
  }
  // If the editor still contains precisely its known origin or its captured
  // consultation projection, a newer durable row can be displayed safely.
  // Never reload over an unproven edit; this operation does not write a row.
  function canRefreshUneditedEditor(id,live,stored,origin){
    if(!origin||origin.id!==id||!stored||sameEditorDocument(live,stored))return false;
    const source=JSON.parse(origin.source),projected=consultationSource(id,live);
    return sameEditorDocument(live,source)||!!projected&&sameEditorDocument(projected,source);
  }
  // Retry actual persistence, not just a network check, when the local
  // editor's source is verified. The transaction checks this source again.
  async function recoverEditorCheckpoint(){
    if(globalThis.window?.VistoriaExplicitEdit?.active())return false;
    if(!historyReady||historyBusy||busy||saveTimer||!activeReportId||!editorOrigin)return false;
    const id=activeReportId,origin=editorOrigin;
    if(origin.id!==id)return false;
    const live=structuredClone(data()),snapshot=JSON.stringify(live);
    const row=await idbReq(db.transaction('reports').objectStore('reports').get(id));
    if(activeReportId!==id||historyBusy||busy||saveTimer||editorOrigin!==origin||JSON.stringify(data())!==snapshot)return false;
    if(!row)return false;
    if(JSON.stringify(row.document)!==origin.source){
      if(!canRefreshUneditedEditor(id,live,row.document,origin)||!validate(row))return false;
      // No async operation between the last editor check and the reload.
      reset();fill(structuredClone(row.document));
      const status=$('saveState');if(status)status.textContent='Consulta atualizada com a revisão local mais recente.';
      return true;
    }
    if(editorMatchesStoredDocument(id,live,row.document)||unchangedPointConsultation(live,row.document))return false;
    return await persistCurrent({id,expected:origin.source,snapshot})===true;
  }
  async function activeMatchesSaved(id,savedHash) {
    if(typeof activeReportId==='undefined'||activeReportId!==id)return true;
    if(globalThis.window?.VistoriaExplicitEdit?.active())return false;
    const reason=message=>{if(typeof editorGuardReasons!=='undefined')editorGuardReasons.set(id,message);};
    if(saveTimer||historyBusy||busy||!historyReady){reason(saveTimer?'Salvamento local agendado':historyBusy?'Operação no histórico em andamento':busy?'Processamento de arquivo ou formulário em andamento':'Armazenamento local ainda indisponível');return false;}
    const snapshot=JSON.stringify(data()),live=JSON.parse(snapshot);
    const unchanged=()=>activeReportId===id&&!saveTimer&&!historyBusy&&!busy&&historyReady&&JSON.stringify(data())===snapshot;
    if(await digest(live)===savedHash){const ok=unchanged();reason(ok?'Conteúdo confirmado':'Formulário mudou durante a conferência');return ok;}
    // A different key order is not an edit. The actual durable row must
    // still match the expected hash and contain exactly the same values.
    if(!unchanged()||typeof db==='undefined'||!db||typeof idbReq!=='function'){reason('Formulário alterado ou armazenamento indisponível durante a conferência');return false;}
    const row=await idbReq(db.transaction('reports').objectStore('reports').get(id));
    if(!row||await digest(row.document)!==savedHash){reason('Revisão local mudou durante a conferência');return false;}
    if(!unchanged()){reason('Formulário mudou durante a leitura local');return false;}
    if(typeof editorMatchesStoredDocument==='function'&&editorMatchesStoredDocument(id,live,row.document))return true;
    if(typeof unchangedPointConsultation==='function'&&unchangedPointConsultation(live,row.document)){
      rememberEditorProjection(id,row.document,live);
      return true;
    }
    if(sameLegacyEditorProjection(live,row.document)){
      rememberEditorProjection(id,row.document,live);
      return true;
    }
    const equal=typeof sameEditorDocument==='function'&&sameEditorDocument(live,row.document);
    if(!equal){
      const fields=typeof editorDifferencePaths==='function'?editorDifferencePaths(live,row.document):[];
      const originStatus=typeof editorOrigin==='undefined'||editorOrigin?.id!==id?'origem não registrada':editorOrigin.source===JSON.stringify(row.document)?'origem coincide com registro':'registro local diferente da origem';
      reason('Formulário e registro local divergem; '+originStatus+(fields.length?'. Campos: '+fields.join(', '):''));
    }
    return equal;
  }
  // Renovação atômica: uma única linha por ID; o rascunho atual acompanha a revisão.
  // Sem base comprovada, guarda o original na área de conflitos, não em outra vistoria.
  async function replaceTeamLocal(item,original,document,member,archive=null,legacyRestore=false){
    const id=item.report_id,account=member.google_subject,token=accessToken;
    const expected=original?JSON.stringify(original.document):null;
    const activeAtStart=activeReportId===id;
    if(typeof persistQueue!=='undefined')await persistQueue.catch(()=>{});
    if(activeAtStart&&!await activeMatchesSaved(id,original?await digest(original.document):null))return false;
    const sessionOK=()=>queueMember?.google_subject===account&&validToken()&&accessToken===token;
    const editorOK=()=>activeReportId!==id||(!saveTimer&&!historyBusy&&!busy&&historyReady&&expected!==null&&(typeof editorMatchesStoredDocument==='function'?editorMatchesStoredDocument(id,data(),original.document):sameEditorDocument(data(),original.document)));
    if(!sessionOK()||!editorOK())return false;
    const tx=db.transaction(['reports','draft','trash'],'readwrite'),done=txDone(tx),store=tx.objectStore('reports'),draft=tx.objectStore('draft'),trash=tx.objectStore('trash');
    let changed=false;
    const request=store.get(id);
    request.onsuccess=()=>{
      const latest=request.result;
      if((latest?JSON.stringify(latest.document):null)!==expected||!sessionOK()||!editorOK())return;
      const current=draft.get('current');
      current.onsuccess=()=>{
        if(!sessionOK()||!editorOK())return;
        // Não substituir o rascunho de outra vistoria aberto em outra aba.
        if(activeReportId===id&&current.result?.reportId&&current.result.reportId!==id)return;
        const marker=draft.get('deleted-report:'+id);
        marker.onsuccess=()=>{
          // A legacy local deletion is never undone by a routine cloud download.
          if(marker.result&&!canRestoreTeamTrash(marker.result,item,account)&&!(legacyRestore===true&&marker.result===true&&!original))return;
          if(!sessionOK()||!editorOK())return;
          const deleted=trash.get(id);
          deleted.onsuccess=()=>{
            if(!sessionOK()||!editorOK())return;
            if(archive)draft.put(archive,'team-conflict:'+account+':'+id+':'+crypto.randomUUID());
            if(deleted.result){draft.put(deleted.result,'team-trash-archive:'+account+':'+id+':'+crypto.randomUUID());if(JSON.stringify(deleted.result.document)!==JSON.stringify(document))draft.put({reportId:id,account,remoteRevision:item.revision,local:deleted.result.document,remote:document,choices:[],reason:'restored-team-trash',created:new Date().toISOString()},'team-conflict:'+account+':'+id+':'+crypto.randomUUID());}
            trash.delete(id);draft.delete('deleted-report:'+id);
            store.put({id,updated:item.updated_at||new Date().toISOString(),document});
            if(current.result?.reportId===id||activeReportId===id)draft.put({...structuredClone(document),reportId:id},'current');
            changed=true;
          };
        };
      };
    };
    try{await done;}catch(error){
      if(!quotaError(error)||!sessionOK())throw error;
      reducedSnapshotCache=true;
      if(!await releaseDuplicateBases(account))throw error;
      return sessionOK()&&replaceTeamLocal(item,original,document,member,archive,legacyRestore);
    }
    if(!changed)return false;
    // Se o usuário digitou durante o commit, a edição ativa prevalece e será conciliada no próximo ciclo.
    if(activeReportId===id&&sessionOK()&&editorOK()){
      reset();fill(structuredClone(document));
      const saved=$('saveState');if(saved)saved.textContent='Vistoria atualizada automaticamente da nuvem.';
    }
    return true;
  }
  function canRestoreTeamTrash(marker,item,account){
    return !!marker&&marker.account===account&&Number.isSafeInteger(marker.revision)&&Number(item.revision)>marker.revision;
  }
  async function expireLocalTeamTrash(item,member){
    const id=item.report_id,account=member.google_subject,token=accessToken;
    if(!item.purged_at||!validToken()||queueMember?.google_subject!==account)return false;
    const tx=db.transaction(['reports','trash','draft'],'readwrite'),done=txDone(tx);
    const store=tx.objectStore('reports'),trash=tx.objectStore('trash'),draft=tx.objectStore('draft');
    let changed=false;const live=store.get(id);
    live.onsuccess=()=>{if(live.result||activeReportId===id||accessToken!==token||queueMember?.google_subject!==account)return;const marker=draft.get('deleted-report:'+id);marker.onsuccess=()=>{if(marker.result?.account!==account||marker.result.revision!==item.revision)return;trash.delete(id);draft.put({...marker.result,purged:true},'deleted-report:'+id);changed=true;};};
    await done;return changed;
  }
  async function markTeamTrash(id,account,revision){
    const tx=db.transaction(['reports','trash','draft'],'readwrite'),done=txDone(tx);
    const store=tx.objectStore('reports'),trash=tx.objectStore('trash'),draft=tx.objectStore('draft');
    const current=store.get(id);
    current.onsuccess=()=>{
      // Existing live records are moved atomically by applyTeamTrash.
      if(current.result)return;
      const marker=draft.get('deleted-report:'+id);
      marker.onsuccess=()=>{
        if(Number.isSafeInteger(marker.result?.revision)&&marker.result.revision>Number(revision))return;
        draft.put({account,revision:Number(revision)},'deleted-report:'+id);
        const old=trash.get(id);
        old.onsuccess=()=>{if(old.result)trash.put({...old.result,teamTrash:true,teamRevision:Number(revision)});};
      };
    };
    await done;
  }
  // Never infer deletion from a missing listing: require an authenticated tombstone.
  async function applyTeamTrash(item,row,member){
    const id=item.report_id,account=member.google_subject,token=accessToken;
    if(!item.deleted_at||!row||!historyReady)return false;
    if(typeof persistQueue!=='undefined')await persistQueue.catch(()=>{});
    const expected=JSON.stringify(row.document);
    const sessionOK=()=>queueMember?.google_subject===account&&validToken()&&accessToken===token;
    const editorOK=()=>activeReportId!==id||(!saveTimer&&!historyBusy&&!busy&&JSON.stringify(data())===expected);
    if(!sessionOK()||!editorOK())return false;
    const tx=db.transaction(['reports','trash','draft'],'readwrite'),done=txDone(tx);
    const store=tx.objectStore('reports'),trash=tx.objectStore('trash'),draft=tx.objectStore('draft');
    let changed=false,closed=false;
    const req=store.get(id);
    req.onsuccess=()=>{
      const latest=req.result;if(!latest||JSON.stringify(latest.document)!==expected||!sessionOK()||!editorOK())return;
      const current=draft.get('current');
      current.onsuccess=()=>{
        if(!sessionOK()||!editorOK())return;
        if(current.result?.reportId===id&&JSON.stringify(current.result.records)!==JSON.stringify(latest.document.records))return;
        trash.put({...latest,deletedAt:item.deleted_at,teamTrash:true,teamRevision:item.revision});
        draft.put({account,revision:Number(item.revision)},'deleted-report:'+id);
        store.delete(id);
        if(current.result?.reportId===id)draft.delete('current');
        changed=true;closed=activeReportId===id;
      };
    };
    await done;
    if(changed&&closed&&activeReportId===id&&sessionOK()&&editorOK()){blankReport();await persistCurrent();}
    if(changed){await refreshHistory();await window.refreshTrash?.();}
    return changed;
  }
  const teamState=id=>reportRequest('GET',id,null,false,false,null,null,null,true);
  window.VistoriaTeamTrash={
    known:isSharedTrashReport,
    getIndex(){return sharedTrashAccount===queueMember?.google_subject?{items:sharedTrashIndex.filter(x=>!x.purged_at).map(x=>({...x,...(trashSummaries.get(trashSummaryKey(sharedTrashAccount,x))?.data||{})})).sort((a,b)=>Date.parse(b.deleted_at)-Date.parse(a.deleted_at)),stamp:sharedTrashStamp,admin:queueMember?.status==='approved',canPurge:queueMember?.status==='approved'&&queueMember?.role==='admin'&&validToken()}:{items:[],stamp:null,admin:false,canPurge:false};},
    async sync(){if(!validToken()||navigator.onLine===false)throw Error('Conecte-se à equipe para atualizar a lixeira.');if(teamRunning){scheduleTeamSync(500);return;}await syncTeam();},
    async purge(items){
      if(!validToken()||navigator.onLine===false)throw Error('Conecte-se à equipe para excluir definitivamente.');
      if(!Array.isArray(items)||!items.length||items.length>500)throw Error('Selecione de 1 a 500 vistorias da lixeira.');
      const token=accessToken,{member}=await teamRequest();
      if(member?.status!=='approved'||member.role!=='admin'||accessToken!==token)throw Error('Operação reservada ao administrador.');
      const result=await reportRequest('POST','',{action:'admin-purge-trash',confirm:'EXCLUIR',items:items.map(({report_id,revision})=>({report_id,revision}))});
      if(result.count!==items.length||accessToken!==token)throw Error('Exclusão não confirmada neste aparelho. Atualize a lixeira.');
      await syncSharedTrashIndex(member);await window.refreshTrash?.();scheduleTeamSync(100);
      notify(result.count+' vistoria(s) excluída(s) da equipe. Limpeza dos arquivos programada.');
    },
    async move(id){
      if(!validToken()||navigator.onLine===false)throw Error('Conecte-se à equipe para mover a vistoria em todos os aparelhos.');
      const {member}=await teamRequest();
      if(member?.status!=='approved')throw Error('Acesso à equipe não aprovado.');
      let state;
      try{state=await teamState(id);}
      catch(error){
        // A cópia legada pode ter sido marcada como compartilhada sem existir no servidor.
        // Só a resposta autenticada de ausência autoriza oferecer a lixeira local.
        if(error.status!==404||error.message!=='Vistoria não encontrada')throw error;
        const local=(await reports()).find(row=>row.id===id);
        if(!local)throw error;
        rememberLocalCopy(id);
        return window.VistoriaLocalTrash.move(id);
      }

      await persistCurrent();
      const result=state.deleted_at?state:await reportRequest('DELETE',id,{revision:state.revision});
      await markTeamTrash(id,member.google_subject,result.revision);
      await syncTeam();await showTeam();await window.refreshTrash?.();
      notify('Vistoria movida para a lixeira da equipe. Os aparelhos conectados receberão a alteração.');
    },
    async restore(id){
      if(!validToken()||navigator.onLine===false)throw Error('Conecte-se à equipe para restaurar a vistoria.');
      const {member}=await teamRequest();
      if(member?.status!=='approved')throw Error('Acesso à equipe não aprovado.');
      const state=await teamState(id);
      if(state.purged_at||(state.deleted_at&&Date.parse(state.deleted_at)<=Date.now()-30*86400000))throw Error('Prazo de restauração de 30 dias encerrado.');
      if(state.deleted_at)await reportRequest('POST',id,{action:'restore',revision:state.revision});
      // O marcador fica até o recebimento atômico da revisão restaurada.
      await syncTeam();await showTeam();await window.refreshTrash?.();
      notify('Restauração da equipe confirmada. A vistoria retornará com o mesmo ID.');
    }
  };
  function markTeamRenewed(id,revision,archived=false){
    for(const card of document.querySelectorAll('.cloud-report-card')){
      if(card.dataset.reportId!==id)continue;
      const status=card.querySelector('[data-team-renewal]');
      if(status)status.textContent=archived?'Atualizada · versão local anterior preservada para revisão':'Local atualizado · Rev. '+revision;
    }
  }
  // O Drive antigo removia src e o recolocava no fim do objeto. Recuperar a
  // ordem histórica somente quando o SHA-256 original confirma todos os bytes.
  async function confirmedTeamBase(document,expectedHash){
    if(await digest(document)===expectedHash)return true;
    if(!/^[a-f0-9]{64}$/.test(expectedHash||''))return false;
    const groups=[...(document.records||[]).map(r=>r.photos),...(document.deletedPoints||[]).map(x=>x.point?.photos),document.pending?.photos].filter(Array.isArray);
    if(!groups.some(g=>g.some(p=>p&&typeof p.src==='string')))return false;
    for(let position=0;position<6;position++){
      const copy=structuredClone(document);
      const photos=[...(copy.records||[]).map(r=>r.photos),...(copy.deletedPoints||[]).map(x=>x.point?.photos),copy.pending?.photos].filter(Array.isArray);
      for(const group of photos)for(let i=0;i<group.length;i++){
        const p=group[i];if(!p||typeof p.src!=='string')continue;
        const entries=Object.entries(p).filter(([key])=>key!=='src');
        entries.splice(position,0,['src',p.src]);group[i]=Object.fromEntries(entries);
      }
      if(await digest(copy)===expectedHash)return true;
    }
    return false;
  }
  const teamSnapshotKey=(account,id)=>'team-sync-base:'+account+':'+id;
  async function rememberTeamSnapshot(account,id,revision,document){
    try{if(reducedSnapshotCache||queueMember?.google_subject!==account)return;const hash=await digest(document);if(queueMember?.google_subject!==account)return;const tx=db.transaction('draft','readwrite'),done=txDone(tx);tx.objectStore('draft').put({revision,hash,document},teamSnapshotKey(account,id));await done;}catch{}
  }
  // A base local somente é confiável quando conta, revisão e hash original coincidem.
  async function recoverVerifiedTeamBase(account,id,previous){
    if(!previous||!Number.isSafeInteger(previous.revision)||previous.revision<1||!previous.hash||!validToken()||queueMember?.google_subject!==account)return null;
    const token=accessToken;
    const sessionOK=()=>token===accessToken&&validToken()&&queueMember?.google_subject===account;
    try{
      const cached=await idbReq(db.transaction('draft').objectStore('draft').get(teamSnapshotKey(account,id)));
      if(cached?.document&&cached.revision===previous.revision&&cached.hash===previous.hash&&await confirmedTeamBase(cached.document,previous.hash)&&sessionOK())return {revision:cached.revision,document:cached.document,source:'local'};
    }catch{}
    if(!sessionOK())return null;
    try{
      const packet=await reportRequest('GET',id,null,false,false,previous.revision);
      if(packet.revision===previous.revision&&packet.document&&await confirmedTeamBase(packet.document,previous.hash)&&sessionOK())return {...packet,source:'remote'};
    }catch(e){if(e?.status!==404)throw e;}
    return null;
  }
  // Uma revisão posterior pode conter outras edições. Confirmar o envio antigo
  // apenas por igualdade de conteúdo em uma revisão autenticada, nunca pela revisão numérica.
  async function canonicalReceiptMatches(id,revision,document){
    const receipt=await reportRequest('GET',id,null,false,false,revision,null,null,'receipt');
    if(receipt.report_id!==id||receipt.revision!==revision||!/^[a-f0-9]{64}$/.test(receipt.canonical_sha256||''))return false;
    const {canonicalReport}=await import('./team-merge.mjs');
    const bytes=new TextEncoder().encode(canonicalReport(document));
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    return hash===receipt.canonical_sha256;
  }
  async function verifiedQueuedReceipt(job,item,account,token){
    const sessionOK=()=>token===accessToken&&validToken()&&queueMember?.google_subject===account&&job.subject===account;
    if(!sessionOK()||!item||item.report_id!==job.id||item.revision<=job.revision)return null;
    const revisions=[...new Set([item.revision,job.revision+1])];
    for(const revision of revisions){
      if(!sessionOK())return null;
      try{
        const validJob=job.document&&!job.integrityError&&await digest(job.document)===job.hash;
        if(validJob){
          try{if(await canonicalReceiptMatches(job.id,revision,job.document)&&sessionOK())return {revision,document:job.document};}catch(e){if(e?.status!==404)throw e;}
        }
        const packet=await reportRequest('GET',job.id,null,false,false,revision);
        if(packet.revision===revision&&packet.document&&(await confirmedTeamBase(packet.document,job.hash)||(validJob&&sameEditorDocument(packet.document,job.document)))&&sessionOK())return {revision,document:validJob?job.document:packet.document};
      }catch(e){if(e?.status!==404)throw e;}
    }
    return null;
  }
  async function verifyIncorporatedQueue(job,item,account,token,previous){
    const sessionOK=()=>!appUpdatePriority&&token===accessToken&&validToken()&&queueMember?.google_subject===account&&job.subject===account;
    if(!sessionOK()||!item||item.report_id!==job.id||item.revision<=job.revision||!job.document||job.integrityError||!validate({id:job.id,document:job.document})||await digest(job.document)!==job.hash)return null;
    const packet=await reportRequest('GET',job.id);
    if(!sessionOK()||packet.revision!==item.revision||!validate({id:job.id,document:packet.document}))return null;
    const {queuedChangesAlreadyIncluded}=await import('./team-merge.mjs');
    let included=queuedChangesAlreadyIncluded(null,job.document,packet.document);
    let base=null;
    if(!included){
      const reference=previous?.revision===job.revision?previous:job.baseHash?{revision:job.revision,hash:job.baseHash}:null;
      if(reference)base=await recoverVerifiedTeamBase(account,job.id,reference);
      included=!!base&&queuedChangesAlreadyIncluded(base.document,job.document,packet.document);
    }
    if(!included||!sessionOK())return null;
    // Guardar originais antes de liberar a fila. O histórico local é separado
    // do relatório ativo; não substituir nem rebasear edições locais ainda pendentes.
    const tx=db.transaction('draft','readwrite'),done=txDone(tx);
    tx.objectStore('draft').put({reportId:job.id,account,baseRevision:job.revision,remoteRevision:packet.revision,local:job.document,remote:packet.document,...(base?{base:base.document}:{}),choices:[],reason:'queued-changes-already-incorporated',created:new Date().toISOString()},'team-conflict:'+account+':'+job.id+':queue-'+job.generation);
    await done;
    return sessionOK()?packet:null;
  }
  async function recoverPendingReceipt(job,item,account,token){
    const queue=window.VistoriaBackground;
    if(!queue?.confirmReceipt||job.subject!==account||job.leaseUntil>Date.now()||!job.document||job.integrityError||!item||item.deleted_at||item.revision<=job.revision)return null;
    if(await digest(job.document)!==job.hash)return null;
    const sessionOK=()=>token===accessToken&&validToken()&&queueMember?.google_subject===account;
    if(!sessionOK())return null;
    const packet=await verifiedQueuedReceipt(job,item,account,token);
    if(!packet||!sessionOK())return null;
    if(!await queue.confirmReceipt(job,packet.revision))return null;
    syncRecordFailures.delete(job.id);
    return packet;
  }
  async function prepareTeamPatch(account,id,previous,next){
    try{
      const module=await import('./team-merge.mjs');
      const base=await recoverVerifiedTeamBase(account,id,previous);
      if(!base)return null;
      const changes=module.buildReportDelta(base.document,next);if(!changes?.length)return null;
      const hash=async d=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(module.canonicalReport(d)))),b=>b.toString(16).padStart(2,'0')).join('');
      const patch={action:'patch-fields',revision:previous.revision,baseHash:await hash(base.document),resultHash:await hash(next),changes};
      return new TextEncoder().encode(JSON.stringify(patch)).length<Math.min(3000000,new TextEncoder().encode(JSON.stringify(next)).length)?patch:null;
    }catch{return null;}
  }
  async function enqueueSharedSnapshot(account,row,previous,hash){
    if(!window.VistoriaBackground?.putIfAbsent||!previous||!validate(row)||queueMember?.google_subject!==account)return false;
    if(new TextEncoder().encode(JSON.stringify(row.document)).length>60000000)return false;
    const saved=await window.VistoriaBackground.putIfAbsent({id:row.id,subject:account,document:row.document,revision:previous.revision,baseHash:previous.hash||'',hash,editedAt:row.updated,state:'pending',generation:crypto.randomUUID()});
    if(saved&&navigator.serviceWorker)void navigator.serviceWorker.ready.then(reg=>reg.sync?.register('vistoria-background')).catch(()=>{});
    return saved;
  }
  async function queueOfflineEdits(includeSavedChanges=false){
    if(!queueMember?.google_subject||!window.VistoriaBackground?.putIfAbsent)return;
    const account=queueMember.google_subject,base=JSON.parse(localStorage.getItem('vistoria-team-baseline:'+account)||'{}');
    for(const row of await reports()){
      if(queueMember?.google_subject!==account)return;
      const previous=base[row.id];
      if(!previous){
       if(isTeamReport(row.id)||localOnlyDraft(row,previous)||!validate(row)||!row.document.records?.length)continue;
       const marker=await idbReq(db.transaction('draft').objectStore('draft').get('deleted-report:'+row.id));if(marker)continue;
       const hash=await digest(row.document);if(queueMember?.google_subject!==account)return;
       await enqueueSharedSnapshot(account,row,{revision:0},hash);
      }else if(navigator.onLine===false||includeSavedChanges){
       const hash=await digest(row.document);if(hash!==previous.hash)await enqueueSharedSnapshot(account,row,previous,hash);
      }
    }
  }
  async function sendTeamRevision(account,row,previous,hash,directOnly=false){
    const id=row.id,token=accessToken,patch=await prepareTeamPatch(account,id,previous,row.document);
    if(queueMember?.google_subject!==account||accessToken!==token||!validToken())throw Error('Sessão alterada durante preparação');
    if(!await activeMatchesSaved(id,hash)){const error=Error('Edição ou sessão alterada durante preparação');error.editorPending=true;throw error;}
    if(queueMember?.google_subject!==account||accessToken!==token||!validToken())throw Error('Sessão alterada durante preparação');
    let receipt;
    if(patch){
      try{receipt=await reportRequest('POST',id,patch);}
      catch(e){if(![400,413].includes(e?.status))throw e;}
      if(receipt&&(receipt.hash!==patch.resultHash||receipt.revision!==previous.revision+1))throw Error('Recibo dos campos alterados inválido');
    }
    if(!receipt){
      const byteLength=new TextEncoder().encode(JSON.stringify(row.document)).length;
      if(byteLength>60000000)throw Error('Vistoria acima de 60 MB: todas as fotos permanecem no aparelho; envio ainda não suportado.');
      if(byteLength>3000000){
        const queue=window.VistoriaBackground;
        if(!directOnly&&queue?.putIfAbsent&&queue?.run&&queue?.list){
          await enqueueSharedSnapshot(account,row,previous,hash);
          await queue.run(account,async()=>!appUpdatePriority&&queueMember?.google_subject===account&&accessToken===token&&validToken()?{subject:account,access_token:token}:null,id);
          const job=(await queue.list()).find(j=>j.subject===account&&j.id===id);
          if(job?.state==='sent'&&job.hash===hash&&job.revision===previous.revision&&job.newRevision===previous.revision+1)receipt={revision:job.newRevision,content_sha256:hash};
          else if(job?.state==='conflict')throw Error('Revisão em conflito: alterações locais preservadas; confira a sincronização da equipe.');
          else if(job)throw Error(job.lastError?'Envio pendente: '+job.lastError+'; alterações locais preservadas.':job.state==='sent'?'Revisão anterior confirmada; nova alteração aguardando sincronização.':'Envio em partes em andamento ou pendente de confirmação; alterações locais preservadas.');
        }
        if(!receipt){
          if(queueMember?.google_subject!==account||accessToken!==token||!validToken()||!await activeMatchesSaved(id,hash))throw Error('Edição ou sessão alterada; alterações locais preservadas.');
          receipt=await reportRequest('POST',id,{document:row.document,revision:previous.revision});
        }
      }else receipt=await reportRequest('POST',id,{document:row.document,revision:previous.revision});
    }
    if(receipt.revision!==previous.revision+1)throw Error('Recibo da revisão inválido');
    if(!patch&&receipt.content_sha256!==undefined&&receipt.content_sha256!==hash)throw Error('Integridade da revisão enviada não confirmada');
    return receipt;
  }
  async function repairTeamPacket(id,packet){
    if(validate({id,document:packet.document}))return;
    const {repairLegacyReport}=await import('./team-merge.mjs');
    const repaired=repairLegacyReport(packet.document,metaKeys,itemKeys);
    if(repaired&&validate({id,document:repaired})){packet.originalDocument=packet.document;packet.document=repaired;}
  }
  let areaSyncRunning=false,areaSyncAgain=false,lastAreaSync=0,areaSyncError='';
  async function syncSharedAreas(force=false){
   if(appUpdatePriority)return;
   if(!validToken()||navigator.onLine===false||typeof vistoriaAreaSyncSnapshot!=='function')return;
   if(!force&&fullSyncRunning)return;
   if(areaSyncRunning){if(!force)return;const token=accessToken;for(let i=0;i<150&&areaSyncRunning;i++)await new Promise(resolve=>setTimeout(resolve,200));if(areaSyncRunning||token!==accessToken||!validToken())return false;return syncSharedAreas(true);}
   // The shared area directory is independent of report sync and professional profiles.
   if(!force&&Date.now()-lastAreaSync<(areaSyncError?10000:catalogPollDelay()))return;
   areaSyncRunning=true;lastAreaSync=Date.now();areaSyncError='';const token=accessToken;
   try{
    const sent=vistoriaAreaSyncSnapshot();
    const result=await teamRequest('POST',{action:'sync-areas',...sent});
    if(token===accessToken&&validToken()){vistoriaApplySharedAreas(result.areas,sent);if(vistoriaAreaSyncSnapshot().operations.length)throw Error('Ainda há alterações de áreas aguardando envio');return true;}
   }catch(e){areaSyncError=e.message;console.warn('Catálogo de áreas: sincronização pendente',e.message);}
   finally{areaSyncRunning=false;if(areaSyncAgain){areaSyncAgain=false;void syncSharedAreas(true);}}
  }
  // Importação segura de lixeira antiga: nunca sobrescrever ou excluir um ID já ativo no servidor.
  async function syncLegacyLocalTrash(member,remote,failed){
   const token=accessToken,account=member.google_subject;
   const active=new Set(remote.map(x=>x.report_id));
   const rows=await idbReq(db.transaction('trash').objectStore('trash').getAll());
   let changed=false;
   for(const row of rows){
    if(token!==accessToken||!validToken()||queueMember?.google_subject!==account)break;
    if(row.teamTrash||isLocalCopy(row.id)||active.has(row.id)||isTeamReport(row.id)||!validate(row)||!row.document.records?.length||!(Date.parse(row.deletedAt)>Date.now()-30*86400000))continue;
    try{
     // Confirmar que o registro ainda está na lixeira; nunca transmitir uma cópia já restaurada.
     const latest=await idbReq(db.transaction('trash').objectStore('trash').get(row.id));
     if(!latest||JSON.stringify(latest)!==JSON.stringify(row))continue;
     const receipt=await reportRequest('POST',row.id,{action:'import-trash',revision:0,deletedAt:row.deletedAt,document:row.document});
     if(token!==accessToken||queueMember?.google_subject!==account)break;
     if(!Number.isSafeInteger(receipt.revision)||receipt.revision<2)throw Error('Lixeira não confirmada.');
     rememberTeamIds([{report_id:row.id}]);await markTeamTrash(row.id,account,receipt.revision);changed=true;
    }catch(e){failed('Lixeira '+row.id,e);}
   }
   if(changed)await syncSharedTrashIndex(member);
  }
  let equipmentSyncRunning=false,equipmentSyncAgain=false,lastEquipmentSync=0,equipmentSyncError='';
  async function syncSharedEquipment(force=false){
   if(appUpdatePriority)return;
   if(!validToken()||navigator.onLine===false||!window.VistoriaEquipmentSync)return;
   if(!force&&fullSyncRunning)return;
   if(equipmentSyncRunning){if(!force)return;const token=accessToken;for(let i=0;i<150&&equipmentSyncRunning;i++)await new Promise(resolve=>setTimeout(resolve,200));if(equipmentSyncRunning||token!==accessToken||!validToken())return false;return syncSharedEquipment(true);}
   if(!force&&Date.now()-lastEquipmentSync<catalogPollDelay())return;
   equipmentSyncRunning=true;lastEquipmentSync=Date.now();equipmentSyncError='';const token=accessToken;
   try{
    const sent=await window.VistoriaEquipmentSync.snapshot();if(!sent)throw Error('Cadastro local ainda não carregado');
    for(let i=0;i<Math.max(1,sent.imports.length);i+=500){
     if(token!==accessToken||!validToken())return;
     const part={imports:sent.imports.slice(i,i+500),operations:i===0?sent.operations:[]};
     const result=await teamRequest('POST',{action:'sync-equipment',...part});
     if(!Array.isArray(result.equipment))throw Error('Servidor não confirmou o cadastro');
     if(token===accessToken&&validToken())await window.VistoriaEquipmentSync.apply(result.equipment,part);
    }
    const remaining=await window.VistoriaEquipmentSync.snapshot();
    if(!remaining||remaining.operations.length)throw Error('Ainda há alterações de cadastro aguardando envio');
    return token===accessToken&&validToken();
   }catch(e){equipmentSyncError=e.message;console.warn('Cadastro de equipamentos: sincronização pendente',e.message);}
   finally{equipmentSyncRunning=false;if(equipmentSyncAgain){equipmentSyncAgain=false;void syncSharedEquipment(true);}}
  }
  // Conciliar por campo contra base comprovada; a revisão mais recente vence
  // somente quando ambos alteraram o mesmo campo.
  const explicitSavedIds=new Set();
  async function syncLatestSavedFields(member,row,previous,baseline,key,job=null){
    const account=member.google_subject,id=row.id,token=accessToken;
    const sessionOK=()=>!appUpdatePriority&&(!manualReportPriority||manualReportPriority===id)&&accessToken===token&&validToken()&&queueMember?.google_subject===account;
    if(!previous||!validate(row)||!sessionOK())throw Error('Base de alterações indisponível; cópia local preservada.');
    let hash=await digest(row.document);
    const check=async()=>{
      const latest=await idbReq(db.transaction('reports').objectStore('reports').get(id));
      const marker=await idbReq(db.transaction('draft').objectStore('draft').get('deleted-report:'+id));
      if(!sessionOK()||marker||!latest||await digest(latest.document)!==hash||!await activeMatchesSaved(id,hash))throw Error('Alteração local ainda aberta ou modificada; nova tentativa automática.');
    };
    await check();
    const queue=window.VistoriaBackground;
    if(job){
      if(!queue?.holdForOverwrite||!queue?.discardConflict||job.leaseUntil>Date.now())throw Error('Envio anterior em andamento.');
      const tx=db.transaction('draft','readwrite'),done=txDone(tx);
      tx.objectStore('draft').put({reportId:id,account,local:row.document,queuedConflict:job,reason:'latest-fields-queued-rebase',created:new Date().toISOString()},'team-conflict:'+account+':'+id+':'+crypto.randomUUID());
      await done;
      if(!sessionOK()||!await queue.holdForOverwrite(job))throw Error('Fila alterada; dados preservados.');
    }
    for(let attempt=0;attempt<3;attempt++){
      await check();
      const state=await teamState(id);
      if(!state||state.report_id!==id||state.deleted_at||state.purged_at||!Number.isSafeInteger(state.revision)||state.revision<previous.revision)throw Error('Revisão remota indisponível; dados preservados.');
      if(state.revision!==previous.revision){
        const current=await reportRequest('GET',id);
        if(current.revision!==state.revision)continue;
        if(!validate({id,document:current.document}))throw Error('Revisão remota inválida; dados preservados.');
        const base=await recoverVerifiedTeamBase(account,id,previous);
        if(!base||base.revision!==previous.revision||!await confirmedTeamBase(base.document,previous.hash))throw Error('Revisão-base não comprovada; edição preservada.');
        const {resolveLatestReport}=await import('./team-merge.mjs');
        const merged=resolveLatestReport(base.document,row.document,current.document,row.updated,state.updated_at);
        if(merged.conflicts.length)throw Error('Campos simultaneamente alterados ou sem data comprovada: '+merged.conflicts.map(c=>c.path.join('.')).slice(0,5).join(', ')+'. Versões preservadas.');
        if(!validate({id,document:merged.document}))throw Error('Conciliação inválida; dados preservados.');
        const archive={reportId:id,account,baseRevision:previous.revision,remoteRevision:state.revision,base:base.document,local:row.document,remote:current.document,choices:merged.choices,reason:'latest-field-resolution',created:new Date().toISOString()};
        await check();
        const updated=Date.parse(row.updated)>Date.parse(state.updated_at)?row.updated:state.updated_at;
        if(!await replaceTeamLocal({...state,updated_at:updated},row,merged.document,member,archive))throw Error('Registro mudou durante a conciliação.');
        const saved=await idbReq(db.transaction('reports').objectStore('reports').get(id));
        if(!saved||!sessionOK())throw Error('Conciliação local não confirmada.');
        row=saved;hash=await digest(row.document);
        previous={revision:state.revision,hash:await digest(current.document)};
        baseline[id]=previous;localStorage.setItem(key,JSON.stringify(baseline));
        await rememberTeamSnapshot(account,id,previous.revision,current.document);
      }
      try{
        await check();
        let revision=previous.revision;
        if(hash!==previous.hash){
          const receipt=await sendTeamRevision(account,row,previous,hash,true);
          revision=receipt.revision;
        }
        if(!sessionOK()||!await canonicalReceiptMatches(id,revision,row.document))throw Error('Recibo dos campos alterados não confirmado; dados preservados.');
        baseline[id]={revision,hash};localStorage.setItem(key,JSON.stringify(baseline));
        await rememberTeamSnapshot(account,id,revision,row.document);
        if(job&&!await queue.discardConflict({...job,state:'conflict'}))throw Error('Envio confirmado; fila anterior aguardando revisão.');
        syncRecordFailures.delete(id);const explicitlySaved=explicitSavedIds.delete(id);markTeamRenewed(id,revision);if(explicitlySaved)notify('Alterações sincronizadas com a equipe · revisão '+revision+'.');
        return {revision,hash};
      }catch(e){if(e?.status!==409||attempt===2)throw e;}
    }
    throw Error('Revisão mudou durante o envio; nova tentativa automática.');
  }
  async function prioritizeLatestSavedFields(member,remote,baseline,key){
    const account=member.google_subject,token=accessToken,queue=window.VistoriaBackground;
    const pending=new Map((await queue?.list?.()||[]).filter(j=>j.subject===account&&['pending','conflict'].includes(j.state)).map(j=>[j.id,j]));
    const remoteById=new Map(remote.map(x=>[x.report_id,x]));
    const rows=(await reports()).filter(r=>baseline[r.id]&&remoteById.has(r.id)&&!(pending.get(r.id)?.leaseUntil>Date.now())).sort((a,b)=>String(b.updated||'').localeCompare(String(a.updated||'')));
    let sent=0,attempted=0;
    for(const row of rows){
      if(attempted>=3||appUpdatePriority||manualReportPriority||token!==accessToken||!validToken())break;
      const hash=await digest(row.document);
      if(hash===baseline[row.id].hash){explicitSavedIds.delete(row.id);continue;}
      if(!await activeMatchesSaved(row.id,hash))continue;
      attempted++;
      for(const card of document.querySelectorAll('[data-area-report-id]'))if(card.dataset.areaReportId===row.id){const line=card.querySelector('[data-report-sync-indicator]');if(line)line.textContent='● Enviando alterações salvas…';}
      try{
        const job=pending.get(row.id);
        if(job&&(!job.document||job.integrityError||await digest(job.document)!==job.hash))throw Error('Fila anterior protegida; integridade não confirmada.');
        const result=await syncLatestSavedFields(member,row,baseline[row.id],baseline,key,job||null);
        remoteById.get(row.id).revision=result.revision;sent++;
      }catch(e){syncRecordFailures.set(row.id,e.message||'Alterações aguardando confirmação.');}
    }
    if(sent){await refreshHistory();await showPendingQueue(member);}
    return sent;
  }
  async function syncTeam(receiveOnly=false){
    if(appUpdatePriority||manualReportPriority)return;
    if(teamRunning||!validToken()||navigator.onLine===false)return;
    teamRunning=true;
    const runToken=accessToken;
    const setResult=message=>{if(accessToken===runToken)setTeamSyncStatus(message);};
    let teamSent=0,teamReceived=0,teamConflicts=0,teamDeferred=0,teamRecovered=0,trashPending=0,trashFailures=0,trashChecked=false;const trashDetails=[];
    const conflictFields=[],failures=[],deferredDetails=[],conflictRecords=[];
    const recordConflict=(id,doc,reason)=>conflictRecords.push({id,label:conflictReportLabel(id,doc),reason:String(reason||'Revisão não confirmada').slice(0,600)});
    const defer=(id,reason)=>{const detail=id+': '+reason;if(deferredDetails.includes(detail))return;teamDeferred++;deferredDetails.push(detail);syncRecordFailures.set(id,reason);};
    let temporaryFailures=0;
    const failed=(id,e)=>{
      if(e?.syncPause)throw e;
      teamDeferred++;failures.push(id+': '+(e?.message||storageFailure(e)));if(typeof syncRecordFailures!=='undefined')syncRecordFailures.set(id,e?.message||storageFailure(e));
      // Não repetir dezenas de downloads quando a rede ou o serviço inteiro falha.
      const temporary=[402,408,425,429,502,503,504].includes(e?.status)||['AbortError','TimeoutError'].includes(e?.name)||/Failed to fetch|NetworkError|Load failed/i.test(e?.message||'');
      if(accessToken!==runToken||!validToken()||navigator.onLine===false||temporary&&++temporaryFailures>=2)throw Object.assign(Error('Conexão instável; vistorias preservadas para nova tentativa automática.'),{syncPause:true});
    };
    const trashFailed=(id,e)=>{trashFailures++;trashPending++;trashDetails.push(id+': '+(e?.message||'Falha na lixeira'));failed(id,e);};
    if(typeof syncRecordFailures!=='undefined')syncRecordFailures.clear();
    try{
      // Finish the existing local autosave before taking the team snapshot. Never force-close an editor.
      if(typeof historyReady!=='undefined'&&historyReady&&!historyBusy&&!busy&&typeof persistQueue!=='undefined'){
        if(saveTimer)await persistCurrent();else await persistQueue;
        if(typeof recoverEditorCheckpoint==='function')await recoverEditorCheckpoint();
      }
      if(accessToken!==runToken||!validToken())return;
      const {member}=await teamRequest();
      if(accessToken!==runToken)return;
      if(member?.status!=='approved'){rememberWeeklySubject('');queueMember=null;++queueGeneration;$('gdrive-queue')?.replaceChildren();if(typeof clearSharedTrashIndex==='function')clearSharedTrashIndex();setResult('Sincronização indisponível: conta não aprovada.');return;}
      if(queueMember?.google_subject!==member.google_subject){++queueGeneration;if(typeof clearSharedTrashIndex==='function')clearSharedTrashIndex();}
      queueMember=member;rememberWeeklySubject(member.google_subject);
      if(typeof syncSharedAreas==='function')void syncSharedAreas();
      if(typeof syncSharedEquipment==='function')void syncSharedEquipment();
      let {reports:remote}=await reportRequest();
      if(accessToken!==runToken)return;
      rememberTeamIds(remote);
      const key='vistoria-team-baseline:'+member.google_subject;
      const baseline=JSON.parse(localStorage.getItem(key)||'{}');
      if(receiveOnly!==true&&typeof prioritizeLatestSavedFields==='function')teamSent+=await prioritizeLatestSavedFields(member,remote,baseline,key);
      if(typeof syncSharedTrashIndex==='function'){try{await syncSharedTrashIndex(member);trashChecked=sharedTrashAccount===member.google_subject;if(receiveOnly!==true&&typeof syncLegacyLocalTrash==='function')await syncLegacyLocalTrash(member,remote,trashFailed);}catch(e){trashChecked=false;trashFailed('Lixeira da equipe',e);}}
      if(accessToken!==runToken||!validToken())return;
      seedNoticeIds(member.google_subject,remote,baseline);
      // A fila também roda com o aplicativo aberto; o service worker só roda após fechar as janelas.
      if(receiveOnly!==true&&window.VistoriaBackground?.run){
        try{
          const jobs=await window.VistoriaBackground.list();
          for(const job of jobs.filter(j=>j.subject===member.google_subject&&j.state==='pending')){
            if(accessToken!==runToken||manualReportPriority||appUpdatePriority)break;
            try{const packet=await recoverPendingReceipt(job,remote.find(x=>x.report_id===job.id),member.google_subject,runToken);
              if(packet){if(baseline[job.id]?.revision===job.revision||(!baseline[job.id]&&job.revision===0)){baseline[job.id]={revision:packet.revision,hash:job.hash};localStorage.setItem(key,JSON.stringify(baseline));await rememberTeamSnapshot(member.google_subject,job.id,packet.revision,packet.document);}teamRecovered++;}
            }catch{}
          }
          const pending=(await window.VistoriaBackground.list()).some(j=>j.subject===member.google_subject&&j.state==='pending');
          if(pending&&accessToken===runToken&&!manualReportPriority&&!appUpdatePriority){await window.VistoriaBackground.run(member.google_subject,async()=>!manualReportPriority&&!appUpdatePriority&&accessToken===runToken&&validToken()&&queueMember?.google_subject===member.google_subject?{subject:member.google_subject,access_token:runToken}:null);if(accessToken===runToken){const latest=await reportRequest();remote=latest.reports;rememberTeamIds(remote);}}
        }catch(e){failures.push('Fila automática: '+e.message);}
      }
      if(accessToken!==runToken||!validToken())return;
      const background=window.VistoriaBackground?await window.VistoriaBackground.list():[];
      for(const job of background)if(job.subject===member.google_subject&&job.state==='sent'&&!job.incorporated&&(baseline[job.id]?.revision===job.revision||(!baseline[job.id]&&job.revision===0&&remote.some(x=>x.report_id===job.id&&x.revision>=job.newRevision)))){baseline[job.id]={revision:job.newRevision,hash:job.hash};localStorage.setItem(key,JSON.stringify(baseline));}
      const queued=new Set(background.filter(j=>j.subject===member.google_subject&&j.state==='pending').map(j=>j.id));
      let queuedConflicts=background.filter(j=>j.subject===member.google_subject&&(j.state==='conflict'||(j.state==='pending'&&remote.some(item=>item.report_id===j.id&&item.revision>j.revision))));
      const resolvedQueueReasons=new Map();
      if(receiveOnly!==true&&window.VistoriaBackground?.confirmConflict){
        const outstanding=[];
        for(const job of queuedConflicts){
          const item=remote.find(x=>x.report_id===job.id);
          try{if(item&&item.revision>job.revision&&accessToken===runToken&&queueMember?.google_subject===member.google_subject){
            const packet=await verifiedQueuedReceipt(job,item,member.google_subject,runToken);
            if(packet&&accessToken===runToken&&queueMember?.google_subject===member.google_subject&&validToken()&&await window.VistoriaBackground.confirmReceipt(job,packet.revision)){
              if(baseline[job.id]?.revision===job.revision||(!baseline[job.id]&&job.revision===0)){baseline[job.id]={revision:packet.revision,hash:job.hash};localStorage.setItem(key,JSON.stringify(baseline));await rememberTeamSnapshot(member.google_subject,job.id,packet.revision,packet.document);}queued.delete(job.id);syncRecordFailures.delete(job.id);teamRecovered++;continue;
            }
            const incorporated=await verifyIncorporatedQueue(job,item,member.google_subject,runToken,baseline[job.id]);
            if(incorporated&&job.state==='conflict'&&!appUpdatePriority&&accessToken===runToken&&queueMember?.google_subject===member.google_subject&&validToken()&&await window.VistoriaBackground.confirmConflict(job,incorporated.revision,true)){syncRecordFailures.delete(job.id);teamRecovered++;continue;}
          }}catch{}
          try{
            if(!appUpdatePriority&&!manualReportPriority&&accessToken===runToken&&queueMember?.google_subject===member.google_subject&&validToken()){
              const row=await idbReq(db.transaction('reports').objectStore('reports').get(job.id));
              const localHash=row?await digest(row.document):null;
              const previous=baseline[job.id];
              const validJob=job.document&&!job.integrityError&&await digest(job.document)===job.hash;
              // A fila é prova de intenção de envio; uma base igual não impede recuperar
              // um conflito cujo conteúdo ainda é exatamente a cópia salva neste aparelho.
              // Se a fila é antiga e o local coincide com a base, só liberar quando a
              // nuvem comprovar esse mesmo conteúdo, sem sobrescrever revisão mais nova.
              const sameQueued=validJob&&localHash===job.hash;
              const dirtyLocal=!!previous&&localHash!==previous.hash;
              const alreadyCurrent=!!(row&&item&&previous&&localHash===previous.hash&&await canonicalReceiptMatches(job.id,item.revision,row.document).catch(()=>false));
              if(row&&validJob&&(sameQueued||dirtyLocal||alreadyCurrent)){
                const state=await teamState(job.id).catch(e=>{if(e?.status===404&&job.revision===0&&!previous&&!isTeamReport(job.id))return null;throw e;});
                if(!state?.deleted_at&&!state?.purged_at){
                  if(previous&&localHash===previous.hash&&state?.revision>previous.revision&&!alreadyCurrent)throw Error('Cópia local sem alteração; revisão da nuvem mais recente preservada.');
                  if(!previous)throw Error('Base da fila não comprovada; versões preservadas.');
                  const result=await syncLatestSavedFields(member,row,previous,baseline,key,job);
                  baseline[job.id]={revision:result.revision,hash:result.hash};localStorage.setItem(key,JSON.stringify(baseline));
                  if(item)item.revision=result.revision;else remote.push({report_id:job.id,revision:result.revision});
                  queued.delete(job.id);teamRecovered++;teamSent++;continue;
                }
              }else resolvedQueueReasons.set(job.id,!row?'Vistoria local não encontrada.':!validJob?'Integridade da fila antiga não confirmada; dados preservados.':'Fila antiga sem alteração local comprovada.');
            }
          }catch(e){resolvedQueueReasons.set(job.id,e?.message||'Nova tentativa automática necessária.');}
          outstanding.push(job);
        }queuedConflicts=outstanding;
      }
      // Uma exclusão confirmada não é um conflito de envio: manter a fila arquivada
      // até um membro aprovado restaurar a vistoria; nunca apagar o documento pendente.
      const held=typeof sharedTrashIndex!=='undefined'&&sharedTrashAccount===member.google_subject?new Set(sharedTrashIndex.map(x=>x.report_id)):new Set();
      // Envios retidos por exclusão confirmada não são pendências ativas.
      for(const id of queued)if(!held.has(id)){const job=background.find(j=>j.subject===member.google_subject&&j.id===id&&j.state==='pending');defer(id,job?.lastError?'Envio pendente: '+job.lastError:job?.total?'Envio em partes: '+(job.progress||0)+'/'+job.total+'; aguardando confirmação.':'Envio em fila; aguardando recibo da equipe.');}
      const visibleConflicts=queuedConflicts.filter(j=>j.state==='conflict'&&!held.has(j.id));
      if(visibleConflicts.length){if(typeof syncRecordFailures!=='undefined')for(const job of visibleConflicts)syncRecordFailures.set(job.id,resolvedQueueReasons.get(job.id)||'Envio em conflito; registro preservado');teamConflicts+=visibleConflicts.length;for(const job of visibleConflicts)recordConflict(job.id,job.document,resolvedQueueReasons.get(job.id)||'Envio em conflito: alterações ainda não comprovadas na nuvem');conflictFields.push('Fila: '+visibleConflicts.length+' envio(s) exigem revisão; versões preservadas');for(const job of visibleConflicts.slice(0,2)){const label=[job.document?.meta?.number,job.document?.meta?.workOrder?'OS '+job.document.meta.workOrder:'',...new Set((job.document?.records||[]).map(p=>p.tag).filter(Boolean))].filter(Boolean).slice(0,4).join(' · ');conflictFields.push((label||job.id)+' — envio '+job.id+': alterações ainda não comprovadas na nuvem');}}
      let local=await reports();
      const remoteIdsForTrash=new Set(remote.map(x=>x.report_id));
      for(const row of local){
        if(appUpdatePriority||manualReportPriority)return;
        if(remoteIdsForTrash.has(row.id)||!isSharedTrashReport(row.id))continue;
        try{
          // O índice recém-validado contém tombstones autenticados. Consultar individualmente apenas IDs ausentes.
          const indexed=trashChecked&&sharedTrashAccount===member.google_subject?sharedTrashIndex.find(x=>x.report_id===row.id):null;
          const state=indexed||await teamState(row.id);
          if(state.report_id===row.id&&state.deleted_at){
            if(await applyTeamTrash(state,row,member)){teamReceived++;if(state.purged_at&&typeof expireLocalTeamTrash==='function')await expireLocalTeamTrash(state,member);}else {teamDeferred++;trashPending++;trashDetails.push(row.id+': exclusão aguardando preservação da edição local');}
          }
        }catch(e){trashFailed(row.id,e);}
      }
      local=await reports();
      await showPendingQueue(member);
      // Enviar primeiro as vistorias locais novas; uma fila de downloads não deve atrasar o envio.
      if(receiveOnly!==true){
        const remoteIds=new Set(remote.map(x=>x.report_id));
        for(const item of local){
          if(appUpdatePriority||manualReportPriority)return;
          if(queueMember?.google_subject!==member.google_subject||!validToken()||accessToken!==runToken)break;
          if(remoteIds.has(item.id)||held.has(item.id)||queued.has(item.id)||(typeof queuedConflicts!=='undefined'&&queuedConflicts.some(j=>j.id===item.id))||isTeamReport(item.id)||baseline[item.id])continue;
          if(localOnlyDraft(item,baseline[item.id]))continue;
          if(!validate(item)){failed(item.id,Error('Vistoria local incompatível. Dados preservados para revisão.'));continue;}
          try{
            const hash=await digest(item.document);
            const latest=await idbReq(db.transaction('reports').objectStore('reports').get(item.id));
            if(!latest||await digest(latest.document)!==hash){defer(item.id,'A vistoria mudou durante o envio; nova tentativa automática.');continue;}
            const marker=await idbReq(db.transaction('draft').objectStore('draft').get('deleted-report:'+item.id));
            if(marker){defer(item.id,'Marca de exclusão local; aguarda conferência da lixeira.');continue;}
            if(!await activeMatchesSaved(item.id,hash)){defer(item.id,'Editor aberto ou alteração ainda não salva; salve e feche a vistoria para sincronizar.');continue;}
            if(accessToken!==runToken||!validToken()||queueMember?.google_subject!==member.google_subject)break;
            const d=await reportRequest('POST',item.id,{document:item.document,revision:0});
            if(d.revision!==1)throw Error('Recibo de criação inválido.');
            if(d.content_sha256!==undefined&&d.content_sha256!==hash)throw Error('Integridade da criação não confirmada.');
            if(accessToken!==runToken||queueMember?.google_subject!==member.google_subject)break;
            rememberTeamIds([{report_id:item.id}]);remoteIdsForTrash.add(item.id);
            baseline[item.id]={revision:d.revision,hash};
            localStorage.setItem(key,JSON.stringify(baseline));teamSent++;
            if(typeof rememberTeamSnapshot==='function')await rememberTeamSnapshot(member.google_subject,item.id,d.revision,item.document);
            newReportNotice(member.google_subject,item.id,item.document,'sent');
          }catch(e){failed(item.id,e);}
        }
      }
      // A revisão recebida deve atualizar também a vistoria que está aberta.
      for(const item of remote){
        if(appUpdatePriority||manualReportPriority)return;
        if(queueMember?.google_subject!==member.google_subject||!validToken()||accessToken!==runToken)break;
        try{
        const marker=await idbReq(db.transaction('draft').objectStore('draft').get('deleted-report:'+item.report_id));
        let legacyRestore=false;
        if(marker&&!canRestoreTeamTrash(marker,item,member.google_subject)){
          // Uma marca booleana antiga não pode prevalecer sobre a vistoria compartilhada ativa.
          // Confirmar o estado e a revisão no servidor, nunca inferir a partir da listagem.
          if(marker===true&&!local.some(x=>x.id===item.report_id)&&!queued.has(item.report_id)&&isSharedTrashReport(item.report_id)){
            const state=await teamState(item.report_id);
            legacyRestore=state.report_id===item.report_id&&!state.deleted_at&&state.revision===item.revision;
          }
          if(!legacyRestore){teamDeferred++;conflictFields.push(item.report_id+': na lixeira local; confirme a remoção da equipe ou restaure manualmente');continue;}
        }
        let previous=baseline[item.report_id];
        const row=local.find(x=>x.id===item.report_id);
        if(receiveOnly===true&&row)continue;
        const localHash=row?await digest(row.document):null;
        if(row&&previous?.revision===item.revision&&localHash===previous.hash)continue;
        // Uma fila ainda em transmissão pode carregar a revisão anterior: aguardar recibo.
        if(queued.has(item.report_id))continue;
        if(row&&!previous&&receiveOnly!==true){
          // A lost local baseline may be recovered only from an account-scoped snapshot independently verified on the server.
          try{
            const cached=await idbReq(db.transaction('draft').objectStore('draft').get(teamSnapshotKey(member.google_subject,item.report_id)));
            if(cached?.document&&Number.isSafeInteger(cached.revision)&&cached.revision>=1&&cached.revision<=item.revision&&typeof cached.hash==='string'&&await confirmedTeamBase(cached.document,cached.hash)&& (localHash===cached.hash||queuedConflicts.some(j=>j.id===item.report_id&&j.subject===member.google_subject&&j.revision===cached.revision&&j.baseHash===cached.hash&&j.hash===localHash&&!j.integrityError))){
              const historical=await reportRequest('GET',item.report_id,null,false,false,cached.revision);
              if(historical.revision===cached.revision&&historical.document&&await confirmedTeamBase(historical.document,cached.hash)&&accessToken===runToken&&validToken()&&queueMember?.google_subject===member.google_subject){
                previous={revision:cached.revision,hash:cached.hash};baseline[item.report_id]=previous;localStorage.setItem(key,JSON.stringify(baseline));
              }
            }
          }catch{}
        }
        // Uma cópia local sem baseline pode ser uma revisão antiga intacta.
        // Só reconstruir a base por igualdade integral com uma revisão autenticada.
        if(row&&!previous&&receiveOnly!==true&&await activeMatchesSaved(item.report_id,localHash)){
          try{
            const audit=await reportRequest('GET',item.report_id,null,true);
            const revisions=[...new Set((audit.history||[]).filter(e=>e.available&&Number.isSafeInteger(e.revision)&&e.revision>0&&e.revision<item.revision).map(e=>e.revision))].sort((a,b)=>b-a).slice(0,12);
            for(const revision of revisions){
              if(accessToken!==runToken||!validToken()||queueMember?.google_subject!==member.google_subject)break;
              let packet;try{packet=await reportRequest('GET',item.report_id,null,false,false,revision);}catch(e){if(e?.status===404)continue;throw e;}
              if(packet.revision!==revision||!packet.document)continue;
              // Ordem de chaves ou serialização de fotos pode variar sem alterar o conteúdo.
              if(!await confirmedTeamBase(packet.document,localHash)&&!await canonicalReceiptMatches(item.report_id,revision,row.document).catch(()=>false))continue;
              const latestLocal=await idbReq(db.transaction('reports').objectStore('reports').get(item.report_id));
              if(!latestLocal||await digest(latestLocal.document)!==localHash||!await activeMatchesSaved(item.report_id,localHash)||accessToken!==runToken||!validToken()||queueMember?.google_subject!==member.google_subject)break;
              previous={revision,hash:localHash};
              baseline[item.report_id]=previous;localStorage.setItem(key,JSON.stringify(baseline));
              await rememberTeamSnapshot(member.google_subject,item.report_id,revision,latestLocal.document);
              teamRecovered++;break;
            }
          }catch{}
        }
        if(row&&!previous){
          const received=await reportRequest('GET',item.report_id);
           if(!validate({id:item.report_id,document:received.document}))await repairTeamPacket(item.report_id,received);
           if(!validate({id:item.report_id,document:received.document})||received.revision!==item.revision){teamDeferred++;continue;}
          if(queueMember?.google_subject!==member.google_subject||!validToken()){teamDeferred++;continue;}
          const latest=await idbReq(db.transaction('reports').objectStore('reports').get(item.report_id));
          if(!latest||await digest(latest.document)!==localHash){teamDeferred++;continue;}
          const receivedHash=await digest(received.originalDocument||received.document);
          if(receivedHash===localHash||(!received.originalDocument&&await canonicalReceiptMatches(item.report_id,received.revision,row.document).catch(()=>false))){
            if(accessToken!==runToken||!validToken()||queueMember?.google_subject!==member.google_subject||!await activeMatchesSaved(item.report_id,localHash)){teamDeferred++;continue;}
            const verifiedLocal=await idbReq(db.transaction('reports').objectStore('reports').get(item.report_id));
            if(!verifiedLocal||await digest(verifiedLocal.document)!==localHash||accessToken!==runToken||queueMember?.google_subject!==member.google_subject||!validToken()){teamDeferred++;continue;}
            baseline[item.report_id]={revision:received.revision,hash:localHash};
            localStorage.setItem(key,JSON.stringify(baseline));await rememberTeamSnapshot(member.google_subject,item.report_id,received.revision,verifiedLocal.document);markTeamRenewed(item.report_id,received.revision);teamRecovered++;
            continue;
          }
          // Sem base, não inferir quais campos são alterações locais.
          // Sem comprovação da origem, preservar a edição local ativa e não promover uma cópia antiga.
          teamConflicts++;recordConflict(item.report_id,row.document,'Base de comparação ausente; versão local preservada');conflictFields.push(item.report_id+': alterações locais preservadas; base de comparação ausente');
          continue;
        }
        // Uma revisão remota e uma edição local podem ter avançado ao mesmo tempo.
        if(row&&localHash!==previous.hash){
          if(previous.revision!==item.revision){
            // Conciliação automática inclusive com editor aberto, se estiver integralmente salvo.
            if(!await activeMatchesSaved(item.report_id,localHash)){defer(item.report_id,'Editor aberto ou alteração ainda não salva; salve e feche a vistoria para sincronizar.');continue;}
            try{
              const current=await reportRequest('GET',item.report_id);
              if(current.revision!==item.revision)throw Error('Revisão remota alterada; nova tentativa automática');
              if(!validate({id:item.report_id,document:current.document}))await repairTeamPacket(item.report_id,current);
               if(!validate({id:item.report_id,document:current.document}))throw Error('Revisão remota inválida; originais preservados');
              if(!current.originalDocument&&await confirmedTeamBase(current.document,localHash)){
                if(!await replaceTeamLocal(item,row,current.document,member)){teamDeferred++;continue;}
                baseline[item.report_id]={revision:current.revision,hash:await digest(current.document)};
                localStorage.setItem(key,JSON.stringify(baseline));await rememberTeamSnapshot(member.google_subject,item.report_id,current.revision,current.document);teamReceived++;markTeamRenewed(item.report_id,current.revision);
                if(typeof refreshHistory==='function')await refreshHistory();
                continue;
              }
              // A base conhecida e o hash diferente comprovam edição local salva.
              // Não promover cópias sem alteração nem enviar durante consulta somente leitura.
              if(receiveOnly!==true){
                const result=await syncLatestSavedFields(member,row,previous,baseline,key);
                baseline[item.report_id]={revision:result.revision,hash:result.hash};localStorage.setItem(key,JSON.stringify(baseline));
                item.revision=result.revision;teamSent++;teamRecovered++;continue;
              }
              const base=await recoverVerifiedTeamBase(member.google_subject,item.report_id,previous);
               const remoteHash=await digest(current.originalDocument||current.document);
               const archive={reportId:item.report_id,account:member.google_subject,baseRevision:previous.revision,remoteRevision:current.revision,local:row.document,remote:current.originalDocument||current.document,choices:[],created:new Date().toISOString()};
               if(!base||base.revision!==previous.revision||!await confirmedTeamBase(base.document,previous.hash)){
                 // Sem base comum verificável, não presumir quais campos mudaram.
                 // Não descartar edição pendente quando a base não pode ser confirmada.
                 // A versão publicada continua no Drive; a local fica ativa e não é enviada às cegas.
                 teamConflicts++;recordConflict(item.report_id,row.document,'Revisão-base não confirmada; versão local preservada');conflictFields.push(item.report_id+': edição local preservada; revisão-base não confirmada');
                 continue;
               }
               const {autoResolveReport,repairLegacyReport}=await import('./team-merge.mjs');
               const baseDocument=current.originalDocument?repairLegacyReport(base.document,metaKeys,itemKeys)||base.document:base.document;
               const merged=autoResolveReport(baseDocument,row.document,current.document);
              if(merged.conflicts.length){
                teamConflicts++;
                recordConflict(item.report_id,row.document,'Campos divergentes: '+merged.conflicts.slice(0,8).map(c=>c.path.join('.')||'identidade/base').join(', '));
                conflictFields.push(item.report_id+': '+merged.conflicts.slice(0,8).map(c=>c.path.join('.')||'identidade/base').join(', '));
                continue;
              }
              if(!validate({id:item.report_id,document:merged.document}))throw Error('Conciliação inválida');
              const archived=Boolean(merged.choices.length||current.originalDocument);
               if(archived){archive.reason=merged.choices.length?'automatic-field-resolution':'legacy-schema-repair';archive.choices=merged.choices;archive.base=base.document;}
               if(!await replaceTeamLocal(item,row,merged.document,member,archived?archive:null)){teamDeferred++;continue;}
               if(archived)teamRecovered++;
              // O hash de referência continua sendo o conteúdo remoto confirmado.
              // O envio seguinte usa o CAS original para publicar apenas sobre essa revisão.
              baseline[item.report_id]={revision:current.revision,hash:remoteHash};
              localStorage.setItem(key,JSON.stringify(baseline));await rememberTeamSnapshot(member.google_subject,item.report_id,current.revision,current.originalDocument||current.document);teamReceived++;
              markTeamRenewed(item.report_id,current.revision,archived);
              if(typeof refreshHistory==='function')await refreshHistory();
            }catch(e){
              teamConflicts++;recordConflict(item.report_id,row.document,e?.message||'Base ou revisão não confirmada');conflictFields.push(item.report_id+': '+(e?.message||'base ou revisão não confirmada'));
            }
          }
          continue;
        }
        const active=typeof activeReportId!=='undefined'&&activeReportId===item.report_id;
        if(active&&!await activeMatchesSaved(item.report_id,localHash)){defer(item.report_id,'Editor aberto ou alteração ainda não salva; salve e feche a vistoria para sincronizar.');continue;}
        const d=await reportRequest('GET',item.report_id);
         if(!validate({id:item.report_id,document:d.document}))await repairTeamPacket(item.report_id,d);
         if(!validate({id:item.report_id,document:d.document})||d.revision!==item.revision){teamDeferred++;continue;}
         const remoteHash=await digest(d.originalDocument||d.document);
         const archive=d.originalDocument?{reportId:item.report_id,account:member.google_subject,baseRevision:previous?.revision??null,remoteRevision:d.revision,local:row?.document||d.document,remote:d.originalDocument,choices:[],reason:'legacy-schema-repair',created:new Date().toISOString()}:null;
         if(!await replaceTeamLocal(item,row,d.document,member,archive,legacyRestore)){teamDeferred++;continue;}
         if(archive)teamRecovered++;
        baseline[item.report_id]={revision:d.revision,hash:remoteHash};
        localStorage.setItem(key,JSON.stringify(baseline));teamReceived++;
        if(!row&&!previous&&!marker&&!legacyRestore&&receiveOnly!==true&&accessToken===runToken&&queueMember?.google_subject===member.google_subject)newReportNotice(member.google_subject,item.report_id,d.document,'received');
         if(typeof rememberTeamSnapshot==='function')await rememberTeamSnapshot(member.google_subject,item.report_id,d.revision,d.originalDocument||d.document);
        markTeamRenewed(item.report_id,d.revision);
        if(typeof refreshHistory==='function')await refreshHistory();
        }catch(e){failed(item.report_id,e);}
      }
      if(accessToken!==runToken||!validToken())return;
      // Consulta para importar PDF nunca envia alterações nem certifica a sincronização completa.
      if(receiveOnly===true&&(teamDeferred||teamConflicts))setResult('Recebimento parcial para PDF. Pendências: '+teamDeferred+'; conflitos: '+teamConflicts+'.'+(failures.length?' '+failures.slice(0,8).join(' | '):''));
      if(receiveOnly===true){await refreshHistory();return;}
      for(const item of remote){
        if(appUpdatePriority||manualReportPriority)return;
        if(queued.has(item.report_id))continue;
        if(queueMember?.google_subject!==member.google_subject||!validToken()||accessToken!==runToken)break;
        try{
        const previous=baseline[item.report_id];
        if(!previous||previous.revision!==item.revision)continue;
        const row=await idbReq(db.transaction('reports').objectStore('reports').get(item.report_id));
        if(!row)continue;
        const hash=await digest(row.document);
        if(hash===previous.hash)continue;
        if(!await activeMatchesSaved(item.report_id,hash)){defer(item.report_id,'Editor aberto ou alteração ainda não salva; salve e feche a vistoria para sincronizar.');continue;}
          const d=await sendTeamRevision(member.google_subject,row,previous,hash);
          if(accessToken!==runToken||queueMember?.google_subject!==member.google_subject)break;
          baseline[item.report_id]={revision:d.revision,hash};
          localStorage.setItem(key,JSON.stringify(baseline));teamSent++;
          await rememberTeamSnapshot(member.google_subject,item.report_id,d.revision,row.document);
          markTeamRenewed(item.report_id,d.revision);
        }catch(e){if(e?.editorPending)defer(item.report_id,'Editor aberto ou alteração ainda não salva; salve e feche a vistoria para sincronizar.');else failed(item.report_id,e);if(e?.status===409&&typeof scheduleTeamSync==='function')scheduleTeamSync(500);}
      }
      if(accessToken!==runToken||!validToken())return;
      await showPendingQueue(member);
      if(typeof window.refreshTrash==='function')await window.refreshTrash();
      const finalLocal=await reports(),localIds=new Set(finalLocal.map(row=>row.id));
      if(typeof unresolvedTrashCount==='function'&&sharedTrashAccount===member.google_subject){const count=unresolvedTrashCount(sharedTrashIndex,finalLocal);if(count)trashFailed('Lixeira da equipe',Error(count+' registro(s) excluído(s) no servidor ainda ativo(s) neste aparelho; revisão necessária.'));}
      const missing=[...remoteIdsForTrash].filter(id=>!localIds.has(id)).length;
      if(typeof publishSyncHealth==='function')void publishSyncHealth(member,{pending:teamDeferred,failures:failures.length,conflicts:teamConflicts,missing});
      const moment=new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
      setResult((teamConflicts||teamDeferred||missing?'Sincronização parcial':'Equipe sincronizada')+' às '+moment+
        '. Neste aparelho: '+finalLocal.length+'; na equipe: '+remoteIdsForTrash.size+'; ainda não recebidas: '+missing+
        '. Enviadas: '+teamSent+'; recebidas: '+teamReceived+'; conflitos: '+teamConflicts+'; pendentes: '+teamDeferred+'.'+
         (teamRecovered?' Resolvidas automaticamente: '+teamRecovered+'. Versões originais disponíveis no histórico local.':'')+
        (failures.length?' Falhas (nova tentativa automática): '+failures.slice(0,8).join(' | ')+(failures.length>8?' | e outras '+(failures.length-8):'')+'.':'')+
        (deferredDetails.length?' Pendências: '+deferredDetails.slice(0,5).join(' | ')+'.':'')+
        (conflictFields.length?' Campos em conflito: '+conflictFields.join(' | ')+'. Versões preservadas.':''));
      const outcome={member,pending:teamDeferred,failures:failures.length,conflicts:teamConflicts,missing,conflictRecords,recovered:teamRecovered,details:[...failures,...deferredDetails,...conflictFields].slice(0,100),trash:{checked:trashChecked,pending:trashPending,failures:trashFailures,details:trashDetails.slice(0,8)}};
      if(typeof rememberFrontTeamOutcome==='function')rememberFrontTeamOutcome(outcome,runToken);
      if(typeof scheduleEditorRecovery==='function')scheduleEditorRecovery(outcome,runToken);
      return outcome;
    }catch(e){setResult('Equipe: sincronização pendente — '+(e.message||await syncFailureDetail(e)));if(typeof rememberFrontTeamOutcome==='function')rememberFrontTeamOutcome(null,runToken);if(e?.syncPause)return {paused:true};}
    finally{teamRunning=false;window.VistoriaScheduleDraftCleanup?.();}
  }
  window.addEventListener('online',()=>{if(validToken())void syncTeam();else void restoreSession();});

  // PDF emitido a partir da resposta autenticada do servidor; não confundir com assinatura digital.
  async function downloadVerifiedClosures(reportId,events){
    const closures=(events||[]).filter(e=>e.action==='completed');
    if(!closures.length)throw Error('Esta vistoria ainda não tem baixas autenticadas.');
    const pdf=await PDFLib.PDFDocument.create(),font=await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
    const safe=v=>String(v??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7E]/g,'?');
    let page=pdf.addPage([595,842]),y=800;
    const draw=(value,size=11)=>{const line=safe(value);if(y<65){page=pdf.addPage([595,842]);y=800;}page.drawText(line.slice(0,105),{x:42,y,size,font,color:PDFLib.rgb(0.08,0.15,0.2)});y-=size+9;};
    draw('VISTORIA TECNICA - COMPROVANTE DE BAIXAS',15);draw('Relatorio: '+reportId);draw('Emissao: '+new Date().toLocaleString('pt-BR'));draw('Origem: historico autenticado do servidor da equipe');draw('Documento de consulta; nao e uma assinatura digital.');y-=16;
    for(const e of closures){draw('OS: '+(e.work_order_snapshot||'Nao informada')+' | TAG: '+(e.tag_snapshot||'Nao informada'));draw('Tecnico cadastrado: '+(e.actor_name||'Nao registrado'));draw('Conta autenticada: '+(e.actor_email||'Nao registrada'));draw('Baixa: '+new Date(e.occurred_at).toLocaleString('pt-BR')+' | Revisao: '+e.revision);draw('Identificador permanente: '+e.point_id);y-=10;}
    const bytes=await pdf.save();download(new Blob([bytes],{type:'application/pdf'}),'Comprovante-baixas-'+reportId.slice(0,45)+'.pdf');
  }
  const cloudReportDisclosureStates=new Map();
  function cloudDisclosureState(subject){
    if(!cloudReportDisclosureStates.has(subject))cloudReportDisclosureStates.set(subject,{list:false,situation:vistoriaSituationPreference(),areas:new Map(),tags:new Map(),menus:new Map()});
    return cloudReportDisclosureStates.get(subject);
  }
  function captureCloudReportDisclosures(root){
    const section=root?.querySelector('.cloud-team-reports[data-disclosure-subject]');
    if(!section)return;
    const state=cloudDisclosureState(section.dataset.disclosureSubject);
    const list=section.querySelector('.cloud-reports-disclosure');
    if(list)state.list=list.open;
    for(const folder of section.querySelectorAll('details[data-cloud-area]'))state.areas.set(folder.dataset.cloudArea,folder.open);for(const folder of section.querySelectorAll('details[data-cloud-tag]'))state.tags.set(folder.dataset.cloudTag,folder.open);
    for(const card of section.querySelectorAll('.cloud-report-card[data-report-id]')){
      const menu=card.querySelector('.cloud-report-menu');if(menu)state.menus.set(card.dataset.reportId,menu.open);
    }
  }
  async function showReports(member,box,status){
    const section=document.createElement('section');section.className='cloud-team-reports';section.dataset.disclosureSubject=member.google_subject;const disclosureState=cloudDisclosureState(member.google_subject);disclosureState.situation=vistoriaSituationPreference();box.append(section);
    const heading=document.createElement('h4');heading.textContent='Vistorias compartilhadas';section.append(heading);const hint=document.createElement('p');hint.className='cloud-subtitle';hint.textContent='As alterações salvas são enviadas automaticamente. Com internet e o aplicativo aberto, os avisos de atualização acionam a sincronização; a consulta periódica permanece como segurança, mantendo o mesmo ID.';const queueDetails=document.createElement('details');queueDetails.className='cloud-disclosure cloud-queue-details';const queueTitle=document.createElement('summary');queueTitle.textContent='Envios e sincronização automática';queueDetails.append(queueTitle,hint);section.append(queueDetails);
    const autoLabel=document.createElement('p');autoLabel.textContent='✓ Compartilhamento automático de vistorias de trabalho e lixeira da equipe ativo. Cópias de segurança locais permanecem separadas.';queueDetails.append(autoLabel);

    const queuePanel=document.createElement('div');queuePanel.setAttribute('role','status');queueDetails.append(queuePanel);
    const refreshBackground=async()=>{if(!window.VistoriaBackground)return;const jobs=(await window.VistoriaBackground.list()).filter(j=>j.subject===member.google_subject);queuePanel.replaceChildren();for(const job of jobs){const line=document.createElement('p');line.textContent='Vistoria '+(job.document?.meta?.number||job.id)+(job.document?.meta?.workOrder?' · OS '+job.document.meta.workOrder:'')+' — '+(job.state==='sent'?(job.incorporated?'Alterações confirmadas na nuvem; originais no histórico':'Enviada'):job.state==='conflict'?'Conflito: revisar antes de reenviar':'Pendente'+(job.total?' ('+(job.progress||0)+'/'+job.total+' partes)':''));queuePanel.append(line);if(job.state==='pending'){const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancelar envio pendente';cancel.onclick=async()=>{try{if(!confirm('Cancelar somente o envio? O relatório local será preservado. Um envio já iniciado pode ter sido concluído.'))return;const current=await teamRequest();if(current.member?.google_subject!==job.subject)throw Error('Conta alterada');const removed=await window.VistoriaBackground.cancel(job);status.textContent=removed?'Envio retirado da fila. Confira a revisão remota se já estava em andamento.':'Fila alterada; atualize a situação.';await refreshBackground();}catch(e){status.textContent=e.message;}};queuePanel.append(cancel);}}};
    await refreshBackground();
    const refreshButton=document.createElement('button');refreshButton.type='button';refreshButton.textContent='Atualizar situação dos envios';refreshButton.onclick=()=>refreshBackground().catch(e=>{status.textContent=e.message});queueDetails.append(refreshButton);
    const retryButton=document.createElement('button');retryButton.type='button';retryButton.textContent='Reagendar envios pendentes';retryButton.onclick=async()=>{
      retryButton.disabled=true;
      try{
        if(!window.VistoriaBackground||!navigator.serviceWorker)throw Error('Sincronização em segundo plano indisponível.');
        const current=await teamRequest();
        if(!current.member?.google_subject||current.member.google_subject!==member.google_subject)throw Error('Conta alterada; abra novamente a equipe.');
        const session=await fetch('/api/personal-session',{method:'POST',cache:'no-store',credentials:'same-origin'});
        if(!session.ok||(await session.json()).subject!==member.google_subject)throw Error('Ative Manter conta conectada para reagendar.');
        const pending=(await window.VistoriaBackground.list()).filter(j=>j.subject===member.google_subject&&j.state==='pending');
        if(!pending.length){status.textContent='Não há envios pendentes desta conta.';return;}
        const reg=await navigator.serviceWorker.ready;
        if(!reg.sync?.register)throw Error('Este navegador não permite reagendar envios em segundo plano. Os relatórios permanecem salvos.');
        await reg.sync.register('vistoria-background');
        status.textContent=pending.length+' envio(s) pendente(s) reagendado(s) para quando o navegador permitir.';
        await refreshBackground();
      }catch(error){status.textContent=error.message;}
      finally{retryButton.disabled=false;}
    };queueDetails.append(retryButton);
    const {reports:remote}=await reportRequest();
    rememberTeamIds(remote);
    const local=await reports();
    const archiveKeys=await idbReq(db.transaction('draft').objectStore('draft').getAllKeys());
    const searchLabel=document.createElement('label');searchLabel.className='cloud-search-label';searchLabel.textContent='Buscar vistoria';section.insertBefore(searchLabel,queueDetails);const search=document.createElement('input');search.type='search';search.placeholder='Pesquisar TAG, OS, título ou referência';search.setAttribute('aria-label','Buscar vistoria compartilhada');searchLabel.append(search);

    // Consulta autenticada, sob demanda, também nos relatórios que só existem no Drive central.
    const osPanel=document.createElement('details');const osTitle=document.createElement('summary');
    osTitle.textContent='Pesquisar OS em todas as vistorias da equipe (incluindo as não salvas neste aparelho)';
    osPanel.append(osTitle);osPanel.className='cloud-disclosure';section.append(osPanel);
    const osInput=document.createElement('input');osInput.type='search';osInput.placeholder='Ex.: 00010505291';
    osInput.setAttribute('aria-label','Número da OS na nuvem');osPanel.append(osInput);
    const osMode=document.createElement('select');osMode.setAttribute('aria-label','Tipo da pesquisa por OS');
    for(const [value,label] of [['partial','OS contém o número'],['exact','OS exatamente igual']]){
      const o=document.createElement('option');o.value=value;o.textContent=label;osMode.append(o);
    }osPanel.append(osMode);
    const osStart=document.createElement('button');osStart.type='button';osStart.textContent='Pesquisar OS da equipe';osPanel.append(osStart);
    const osMore=document.createElement('button');osMore.type='button';osMore.className='secondary';osMore.textContent='Procurar nas próximas 20 vistorias';osMore.hidden=true;osPanel.append(osMore);
    const osResult=document.createElement('div');osResult.setAttribute('aria-live','polite');osPanel.append(osResult);
    let osCursor=0,osQuery='',osQueryMode='',osBusy=false,osGeneration=0;
    osInput.oninput=osMode.onchange=()=>{++osGeneration;osMore.hidden=true;osCursor=0;};
    async function searchRemoteOs(fresh){
      if(osBusy)return;
      const query=osInput.value.trim(),mode=osMode.value;
      if(query.length<2||query.length>80){osResult.textContent='Digite ao menos dois caracteres da OS.';return;}
      if(fresh){osCursor=0;osResult.replaceChildren();osQuery=query;osQueryMode=mode;}
      if(query!==osQuery||mode!==osQueryMode)return;
      const generation=osGeneration,view=teamViewGeneration,token=accessToken;
      osBusy=true;osStart.disabled=osMore.disabled=true;osMore.hidden=true;
      try{
        const {member:current}=await teamRequest();
        if(current?.google_subject!==member.google_subject)throw Error('Conta Google alterada. Atualize a equipe.');
        const r=await fetch('/api/team-reports?os='+encodeURIComponent(query)+'&match='+mode+'&offset='+osCursor,{cache:'no-store',headers:{Authorization:'Bearer '+token}});
        const d=await r.json().catch(()=>({error:'Servidor indisponível'}));
        if(!r.ok||d.error)throw Error(d.error||'Falha na busca de OS');
        if(generation!==osGeneration||view!==teamViewGeneration||token!==accessToken||!validToken())return;
        for(const match of d.matches||[]){
          const line=document.createElement('div');line.style.cssText='border-top:1px solid #ddd;padding:10px 0';
          const p=document.createElement('p');
          p.textContent='OS '+match.os+' — '+(match.scope==='report'?'Cabeçalho do relatório':'Ponto '+(match.tag||'TAG não informada'))+' — Revisão '+match.revision;
          line.append(p);
          const open=document.createElement('button');open.type='button';open.className='secondary';open.textContent='Criar cópia local para consultar';
          open.onclick=async()=>{
            open.disabled=true;
            try{
              if(!validToken())throw Error('Conecte a conta antes de consultar');
              const copy=await reportRequest('GET',match.report_id);
              const copyId=crypto.randomUUID();rememberLocalCopy(copyId);
              await putReport({id:copyId,updated:new Date().toISOString(),document:structuredClone(copy.document)});
              status.textContent='Cópia local criada, sem modificar o relatório da equipe.';
            }catch(e){status.textContent=e.message;}finally{open.disabled=false;}
          };
          line.append(open);osResult.append(line);
        }
        if(!d.matches?.length){const p=document.createElement('p');p.textContent='Nenhuma OS correspondente nesta página.';osResult.append(p);}
        if(d.truncated){const p=document.createElement('p');p.textContent='Resultados limitados nesta página. Refine a OS.';osResult.append(p);}
        osCursor=d.next_offset;osMore.hidden=osCursor===null;
        if(osCursor===null){const done=document.createElement('p');done.textContent='Busca concluída em todas as páginas consultadas.';osResult.append(done);}
      }catch(e){if(generation===osGeneration&&view===teamViewGeneration)osResult.textContent='Não foi possível concluir a busca: '+e.message;}
      finally{osBusy=false;osStart.disabled=osMore.disabled=false;}
    }
    osStart.onclick=()=>searchRemoteOs(true);
    osMore.onclick=()=>searchRemoteOs(false);

     const techDetails=document.createElement('details');techDetails.className='cloud-disclosure';const techTitle=document.createElement('summary');techTitle.textContent='Pesquisar por técnico que finalizou';techDetails.append(techTitle);section.append(techDetails);let verifiedReports=null;
     const tech=document.createElement('input');tech.type='search';tech.placeholder='Pesquisar baixas pelo nome cadastrado do técnico';tech.setAttribute('aria-label','Pesquisar técnico autenticado');techDetails.append(tech);
     const verifyButton=document.createElement('button');verifyButton.type='button';verifyButton.textContent='Pesquisar baixa autenticada';techDetails.append(verifyButton);
     const clearTech=document.createElement('button');clearTech.type='button';clearTech.className='secondary';clearTech.textContent='Limpar filtro do técnico';techDetails.append(clearTech);
     const techResults=document.createElement('div');techResults.setAttribute('aria-live','polite');techDetails.append(techResults);
     verifyButton.onclick=async()=>{if(tech.value.trim().length<3){techResults.textContent='Informe pelo menos três letras.';return;}verifyButton.disabled=true;try{const r=await fetch('/api/team-reports?technician='+encodeURIComponent(tech.value.trim()),{headers:{Authorization:'Bearer '+accessToken},cache:'no-store'});const d=await r.json();if(!r.ok)throw Error(d.error||'Falha na consulta');verifiedReports=new Set(d.matches.map(x=>x.report_id));techResults.replaceChildren();for(const match of d.matches){const p=document.createElement('p');p.textContent=(match.actor_name||'Não registrado')+' — '+(match.tag_snapshot||'TAG não informada')+' — OS '+(match.work_order_snapshot||'Não informada')+' — '+new Date(match.occurred_at).toLocaleString('pt-BR');techResults.append(p);}if(!d.matches.length)techResults.textContent='Nenhuma baixa autenticada encontrada.';listDisclosure.open=true;filter();}catch(e){techResults.textContent=e.message;}finally{verifyButton.disabled=false}};
     clearTech.onclick=()=>{verifiedReports=null;tech.value='';techResults.replaceChildren();filter()};
    const filterDetails=document.createElement('details');filterDetails.className='cloud-disclosure';filterDetails.open=false;const filterTitle=document.createElement('summary');filterTitle.textContent='Filtros e ordenação';filterDetails.append(filterTitle);section.append(filterDetails);const controls=document.createElement('div');controls.className='cloud-filter-grid';filterDetails.append(controls);const makeFilter=(label,opts)=>{const el=document.createElement('select');el.setAttribute('aria-label',label);for(const [value,text] of opts){const o=document.createElement('option');o.value=value;o.textContent=text;el.append(o)}controls.append(el);return el;};const ownership=makeFilter('Responsável',[['all','Todas'],['mine','Minhas'],['team','Da equipe']]);const area=makeFilter('Área',[['','Todas as áreas'],...vistoriaAreaCatalog(local).map(a=>[a,a])]);const sort=makeFilter('Ordenação',[['recent','Mais recentes'],['old','Mais antigas'],['tag','TAG A–Z']]);const count=document.createElement('small');count.className='cloud-result-count';count.setAttribute('aria-live','polite');
     const listDisclosure=document.createElement('details');listDisclosure.className='cloud-disclosure cloud-reports-disclosure';
     const listSummary=document.createElement('summary');listSummary.className='cloud-reports-summary';
     const summaryTitle=document.createElement('span');summaryTitle.className='cloud-reports-summary-title';summaryTitle.textContent='Mostrar vistorias';
     listSummary.append(summaryTitle,count);listDisclosure.append(listSummary);section.append(listDisclosure);listDisclosure.open=disclosureState.list;summaryTitle.textContent=listDisclosure.open?'Ocultar vistorias':'Mostrar vistorias';
     listDisclosure.addEventListener('toggle',()=>{summaryTitle.textContent=listDisclosure.open?'Ocultar vistorias':'Mostrar vistorias';});
     const finalFilter=document.createElement('label');finalFilter.textContent='Situação';const showFinalized=document.createElement('select');showFinalized.dataset.vistoriaSituation='1';showFinalized.innerHTML='<option value="">Não finalizadas</option><option value="__all">Todas</option><option value="__finalized">Finalizadas</option><option>Pendente</option><option>Em acompanhamento</option><option>Corrigido</option><option>Sem pendência</option>';showFinalized.value=disclosureState.situation;finalFilter.append(showFinalized);controls.append(finalFilter);const createArea=document.createElement('button');createArea.type='button';createArea.className='secondary';createArea.textContent='+ Criar área';createArea.onclick=vistoriaCreateArea;listDisclosure.append(createArea);
     const entries=[];const filter=()=>{const q=search.value.trim().toLocaleLowerCase('pt-BR');let visible=0,finalizedCount=0;for(const e of entries){const current=historyItems.find(r=>r.id===e.row.dataset.reportId)?.document;const matchesFilters=(!verifiedReports||verifiedReports.has(e.row.dataset.reportId))&&e.text.toLocaleLowerCase('pt-BR').includes(q)&&(ownership.value==='all'||ownership.value===(e.mine?'mine':'team'))&&(!area.value||vistoriaAreaKey(vistoriaReportArea(current))===vistoriaAreaKey(area.value));if(matchesFilters)finalizedCount+=vistoriaClosedPointCount(current);const match=matchesFilters&&vistoriaVisible(current,showFinalized.value);e.row.style.display=match?'grid':'none';if(match)visible++;}vistoriaUpdateSituationCount(showFinalized,finalizedCount);const ordered=[...entries].sort((a,b)=>sort.value==='tag'?a.tag.localeCompare(b.tag,'pt-BR'):sort.value==='old'?a.date-b.date:b.date-a.date);const selectedArea=area.value;const options=vistoriaAreaCatalog();area.replaceChildren(...[['','Todas as áreas'],...options.map(n=>[n,n])].map(([v,n])=>{const o=document.createElement('option');o.value=v;o.textContent=n;return o}));area.value=options.includes(selectedArea)?selectedArea:'';
      for(const d of list.querySelectorAll(':scope > details[data-cloud-area]'))disclosureState.areas.set(d.dataset.cloudArea,d.open);
      for(const folder of list.querySelectorAll('details[data-cloud-tag]'))disclosureState.tags.set(folder.dataset.cloudTag,folder.open);const grouped=vistoriaGroupRows(ordered.map(e=>({document:historyItems.find(r=>r.id===e.row.dataset.reportId)?.document,entry:e})),[]);
      const blocks=grouped.map(([key,group])=>{const d=document.createElement('details');d.className='vistoria-area-group';d.dataset.cloudArea=key;d.open=!!q||disclosureState.areas.get(key)===true;const summary=document.createElement('summary'),name=document.createElement('span'),n=document.createElement('small');name.textContent=group.name;n.textContent=group.rows.filter(r=>r.entry.row.style.display!=='none').length+' vistoria(s)';name.append(vistoriaFolderSignalsDom(group.rows.filter(r=>r.entry.row.style.display!=='none')));summary.append(name,n);const body=document.createElement('div');body.className='vistoria-area-body cloud-area-body';if(key){const rename=document.createElement('button');rename.type='button';rename.className='secondary';rename.textContent='Renomear área';rename.onclick=()=>vistoriaEditFolder('rename',key,'');body.append(rename);const remove=document.createElement('button');remove.type='button';remove.className='danger';remove.textContent='Excluir área';remove.onclick=()=>vistoriaDeleteArea(key);body.append(remove);}const used=new Set();for(const [tag,tg] of vistoriaGroupTags(group.rows,showFinalized.value).sort(vistoriaFolderTodayFirst)){const folder=document.createElement('details');folder.className='vistoria-tag-group';folder.dataset.cloudTag=vistoriaTagFolderKey(key,tag);folder.open=!!q||disclosureState.tags.get(folder.dataset.cloudTag)===true;folder.style.cssText='margin:8px 0 8px 12px;border:1px solid var(--line);border-radius:8px;padding:10px';const title=document.createElement('summary');title.textContent='📁 '+vistoriaFolderName(key,tag,tg.rows)+' · '+tg.rows.filter(r=>r.entry.row.style.display!=='none').length+' vistoria(s)';const visibleRows=tg.rows.filter(r=>r.entry.row.style.display!=='none');title.append(vistoriaFolderSignalsDom(visibleRows,tag));folder.classList.toggle('vistoria-folder-today',vistoriaFolderCounts(visibleRows,tag).today>0);folder.append(title);if(tag){const tools=document.createElement('div');tools.className='actions';for(const [action,label] of [['rename','Renomear pasta'],['move','Mover para área'],['delete','Excluir pasta']]){const control=document.createElement('button');control.type='button';control.className=action==='delete'?'danger':'secondary';control.textContent=label;control.onclick=()=>action==='delete'?vistoriaDeleteFolder(key,tag):vistoriaEditFolder(action,key,tag);tools.append(control);}folder.append(tools);}folder.hidden=!tg.rows.some(r=>r.entry.row.style.display!=='none');for(const r of tg.rows){const row=r.entry.row;if(!used.has(row)){used.add(row);folder.append(row);}else{const link=document.createElement('button');link.type='button';link.className='secondary';link.style.display=row.style.display==='none'?'none':'block';link.textContent='Ver vistoria: '+(r.document?.meta?.number||r.document?.meta?.date||r.entry.tag);link.onclick=()=>{const parent=row.closest('details[data-cloud-tag]');if(parent)parent.open=true;row.scrollIntoView({behavior:'smooth',block:'center'});};folder.append(link);}}body.append(folder);}d.append(summary,body);d.hidden=!group.rows.some(r=>r.entry.row.style.display!=='none');return d;});list.replaceChildren(...blocks);count.textContent=visible+' de '+remote.length+' vistorias'+(visible===0?' — nenhuma encontrada':'');};search.oninput=()=>{if(search.value.trim())listDisclosure.open=true;filter();};ownership.onchange=area.onchange=sort.onchange=()=>{listDisclosure.open=true;filter();};const list=document.createElement('div');list.className='cloud-report-list';listDisclosure.append(list);const folderTools=document.createElement('div');folderTools.className='cloud-folder-tools';const expand=document.createElement('button');expand.type='button';expand.className='secondary';expand.textContent='Expandir áreas';const collapse=document.createElement('button');collapse.type='button';collapse.className='secondary';collapse.textContent='Recolher áreas';expand.onclick=()=>{for(const folder of list.querySelectorAll('details[data-cloud-area]')){if(!folder.hidden){folder.open=true;disclosureState.areas.set(folder.dataset.cloudArea,true);}}};collapse.onclick=()=>{for(const folder of list.querySelectorAll('details[data-cloud-area],details[data-cloud-tag]')){folder.open=false;if(folder.dataset.cloudArea!==undefined)disclosureState.areas.set(folder.dataset.cloudArea,false);if(folder.dataset.cloudTag!==undefined)disclosureState.tags.set(folder.dataset.cloudTag,false);}};folderTools.append(expand,collapse);list.before(folderTools);showFinalized.onchange=()=>{listDisclosure.open=true;disclosureState.situation=showFinalized.value;vistoriaSetSituation(showFinalized.value,showFinalized);filter();};showFinalized.addEventListener('vistoria-situation-refresh',()=>{disclosureState.situation=showFinalized.value;filter();});list.addEventListener('vistoria-status-refresh',filter);
    const button=(parent,label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){status.textContent=e.message}finally{b.disabled=false}};parent.append(b);};
    for(const item of remote){
      const row=document.createElement('article');row.className='cloud-report-card';row.dataset.reportId=item.report_id;list.append(row);
      const doc=local.find(x=>x.id===item.report_id)?.document;
      const label=[doc?.meta?.title,doc?.meta?.number,...(doc?.records||[]).map(p=>p.tag),item.report_id].filter(Boolean).join(' — ');
      const title=document.createElement('strong');title.className='cloud-report-title';const tags=[...new Set((doc?.records||[]).map(p=>p.tag).filter(Boolean))];title.textContent=[doc?.meta?.title,tags.join(' · ')].filter(Boolean).join(' — ')||'Vistoria compartilhada';row.append(title);const meta=document.createElement('small');meta.className='cloud-report-meta';meta.textContent=[doc?.meta?.number||item.report_id.slice(0,8),'Rev. '+item.revision,item.updated_at?new Date(item.updated_at).toLocaleString('pt-BR'):'',item.owner_subject===member.google_subject?'Minha vistoria':'Equipe'].filter(Boolean).join(' · ');row.append(meta);
      const technician=document.createElement('small');technician.className='cloud-report-meta report-technician';technician.dataset.reportTechnician='1';technician.textContent='Técnico: '+(String(doc?.meta?.author||'').trim()||'Não informado');row.append(technician);
      const inspectionStatus=document.createElement('div');inspectionStatus.dataset.vistoriaStatus='1';inspectionStatus.innerHTML=vistoriaStatusHtml(doc);row.append(inspectionStatus);
      const finalize=document.createElement('button');finalize.type='button';finalize.className='secondary vistoria-finalize-action';finalize.dataset.finalizeCloudReport=item.report_id;finalize.textContent=vistoriaStatusAction(doc);finalize.disabled=!doc;finalize.hidden=!!doc&&!doc.records?.length;finalize.onclick=()=>setVistoriaFinalized(item.report_id);row.append(finalize);const areaLabel=document.createElement('small');areaLabel.dataset.reportAreaLabel='1';areaLabel.className='cloud-report-meta';areaLabel.textContent=vistoriaReportArea(doc)||'Sem área definida';row.append(areaLabel);const move=document.createElement('button');move.type='button';move.className='secondary';move.dataset.moveCloudArea=item.report_id;move.textContent='Mover para área';move.disabled=!doc;move.onclick=()=>vistoriaMoveArea(item.report_id);row.append(move);
      const renewal=document.createElement('small');renewal.dataset.teamRenewal='1';renewal.className='cloud-report-meta';
      const archivePrefix='team-conflict:'+member.google_subject+':'+item.report_id+':';
      renewal.textContent=archiveKeys.some(k=>typeof k==='string'&&k.startsWith(archivePrefix))?'Versões anteriores preservadas · consultar histórico local':'Renovação automática ativa';
      row.append(renewal);
      const syncLabel=document.createElement('small');syncLabel.className='cloud-report-meta';syncLabel.dataset.teamSyncStatus='1';syncLabel.textContent='Verificando sincronização…';row.append(syncLabel);
      entries.push({row,mine:item.owner_subject===member.google_subject,areas:(doc?.records||[]).map(p=>p.area),date:Date.parse(item.updated_at)||0,tag:title.textContent,text:label+' '+JSON.stringify(doc?.meta||{})+' '+(doc?.records||[]).map(p=>[p.pointWorkOrder,p.tag,p.area,p.os,p.order].filter(Boolean).join(' ')).join(' ')});
      const menu=document.createElement('details');menu.className='cloud-report-menu';menu.open=disclosureState.menus.get(item.report_id)===true;const summary=document.createElement('summary');summary.textContent='Histórico e outras ações';menu.append(summary);row.append(menu);button(menu,'Renomear vistoria',()=>vistoriaRenameReport(item.report_id));
      // O botão é apenas uma alternativa; o mesmo fluxo roda sozinho.
      button(menu,'Atualizar da nuvem (mesmo ID)',async()=>{
        if(!validToken())throw Error('Conecte sua conta Google novamente.');
        if(teamRunning){status.textContent='Atualização automática em andamento.';return;}
        await syncTeam();
      });
      button(menu,'Revisar conflitos desta vistoria',async()=>{
        if(teamRunning||activeReportId===item.report_id)throw Error('Feche a edição e aguarde a sincronização antes de resolver conflitos.');
        const previousPanel=row.querySelector('[data-team-conflict]');if(previousPanel){previousPanel.remove();return;}
        const account=member.google_subject,key='vistoria-team-baseline:'+account;
        const original=await idbReq(db.transaction('reports').objectStore('reports').get(item.report_id));
        const baseline=JSON.parse(localStorage.getItem(key)||'{}')[item.report_id];
        if(!original||!baseline)throw Error('Não existe uma revisão-base local confirmada. Nenhum dado foi alterado.');
        const originalHash=await digest(original.document);
        const [base,latest]=await Promise.all([recoverVerifiedTeamBase(account,item.report_id,baseline),reportRequest('GET',item.report_id)]);
        if(!base||base.revision!==baseline.revision||!await confirmedTeamBase(base.document,baseline.hash)||latest.revision===baseline.revision)throw Error('Não há base verificável para conciliar automaticamente. As duas versões foram preservadas.');
        const {mergeReport}=await import('./team-merge.mjs');
        const result=mergeReport(base.document,original.document,latest.document);
        if(!result.conflicts.length){await syncTeam();return;}
        const panel=document.createElement('div');panel.dataset.teamConflict='1';row.append(panel);
        const title=document.createElement('p');title.textContent='Escolha o valor de cada campo em conflito. As duas versões originais serão guardadas no aparelho.';panel.append(title);
        if(result.conflicts.some(c=>!['same-field','delete-edit'].includes(c.reason))){title.textContent='Conflito de identidade ou ordem dos pontos: revisão técnica necessária. Nenhum dado foi substituído.';return;}
        const selections=[];
        for(const conflict of result.conflicts){
          const label=document.createElement('label');label.textContent=conflict.path.join(' / ');
          const select=document.createElement('select');select.setAttribute('aria-label',conflict.path.join(' / '));
          for(const [value,text] of [['','Selecione a versão'],['local','Neste aparelho: '+conflict.local],['remote','Na nuvem: '+conflict.remote]]){
            const opt=document.createElement('option');opt.value=value;opt.textContent=text;select.append(opt);
          }
          label.append(select);panel.append(label);selections.push({path:conflict.path,select});
        }
        button(panel,'Aplicar escolhas ao mesmo ID',async()=>{
          if(teamRunning||activeReportId===item.report_id)throw Error('Aguarde a sincronização e feche a edição.');
          if(selections.some(x=>!x.select.value))throw Error('Escolha uma versão para todos os campos.');
          if(!confirm('Confirmar a conciliação? Os documentos originais serão preservados no histórico local de conflitos.'))return;
          teamRunning=true;
          try{
            const currentMember=(await teamRequest()).member;
            if(currentMember?.google_subject!==account||currentMember.status!=='approved'||!validToken())throw Error('Conta alterada.');
            const current=await reportRequest('GET',item.report_id);
            if(current.revision!==latest.revision||await digest(current.document)!==await digest(latest.document))throw Error('A nuvem recebeu nova revisão. Reabra a comparação.');
            if(window.VistoriaBackground&&(await window.VistoriaBackground.list()).some(j=>j.id===item.report_id&&j.subject===account&&j.state==='pending'))throw Error('Existe um envio pendente. Aguarde a fila.');
            const resolved=mergeReport(base.document,original.document,latest.document,new Map(selections.map(x=>[JSON.stringify(x.path),x.select.value])));
            if(resolved.conflicts.length||!validate({id:item.report_id,document:resolved.document}))throw Error('Conciliação incompatível; originais mantidos.');
            const remoteHash=await digest(latest.document);
            const tx=db.transaction(['reports','draft'],'readwrite'),done=txDone(tx),store=tx.objectStore('reports');
            let changed=false;const req=store.get(item.report_id);
            req.onsuccess=()=>{
              const currentLocal=req.result,nowBaseline=JSON.parse(localStorage.getItem(key)||'{}')[item.report_id];
              if(!currentLocal||JSON.stringify(currentLocal.document)!==JSON.stringify(original.document)||nowBaseline?.hash!==baseline.hash||nowBaseline?.revision!==baseline.revision||activeReportId===item.report_id||queueMember?.google_subject!==account||!validToken())return;
              const archive={reportId:item.report_id,account,baseRevision:base.revision,remoteRevision:latest.revision,local:original.document,remote:latest.document,choices:selections.map(x=>({path:x.path,choice:x.select.value})),created:new Date().toISOString()};
              tx.objectStore('draft').put(archive,'team-conflict:'+account+':'+item.report_id+':'+crypto.randomUUID());
              store.put({id:item.report_id,document:resolved.document,updated:archive.created});changed=true;
            };
            await done;if(!changed)throw Error('A vistoria mudou durante a operação. Reabra a comparação.');
            const map=JSON.parse(localStorage.getItem(key)||'{}');map[item.report_id]={revision:latest.revision,hash:remoteHash};localStorage.setItem(key,JSON.stringify(map));
            panel.remove();if(typeof refreshHistory==='function')await refreshHistory();status.textContent='Conciliação salva no mesmo ID; envio condicionado à revisão confirmada.';
          }finally{teamRunning=false;}
          await syncTeam();
        });
      });
      button(menu,'Consultar versões locais de conflitos',async()=>{
        const host=row.querySelector('[data-conflict-archive]');if(host){host.remove();return;}
        const panel=document.createElement('div');panel.dataset.conflictArchive='1';row.append(panel);
        const store=db.transaction('draft').objectStore('draft');
        const [keys,values]=await Promise.all([idbReq(store.getAllKeys()),idbReq(store.getAll())]);
        if(queueMember?.google_subject!==member.google_subject||!validToken()){panel.remove();return;}
        const prefix='team-conflict:'+member.google_subject+':'+item.report_id+':';
        const archived=values.filter((v,i)=>typeof keys[i]==='string'&&keys[i].startsWith(prefix)&&v?.account===member.google_subject&&v.reportId===item.report_id);
        if(!archived.length)panel.textContent='Sem conflitos resolvidos neste aparelho.';
        const {revisionChanges}=await import('./team-merge.mjs');
        for(const entry of archived){
          const details=document.createElement('details'),heading=document.createElement('summary');heading.textContent=new Date(entry.created).toLocaleString('pt-BR')+' · revisão '+entry.remoteRevision;details.append(heading);
          for(const change of revisionChanges(entry.local,entry.remote)){const p=document.createElement('p');p.textContent=change.path.join(' / ')+': aparelho '+change.before+' | nuvem '+change.after;details.append(p);}
          button(details,'Exportar versões originais (JSON)',async()=>{
            const session=(await teamRequest()).member;if(session?.google_subject!==entry.account||session.status!=='approved')throw Error('Conta alterada.');
            const url=URL.createObjectURL(new Blob([JSON.stringify(entry)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='conflito-'+item.report_id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
          });panel.append(details);
        }
      });
      button(menu,'Histórico de revisões',async()=>{const d=await reportRequest('GET',item.report_id,null,true);const prior=row.querySelector('[data-team-history]');if(prior){prior.remove();return;}const details=document.createElement('div');details.dataset.teamHistory='1';for(const event of d.history||[]){const p=document.createElement('p');p.textContent='Revisão '+event.revision+' — '+({create:'Criação',update:'Atualização',delete:'Exclusão',restore:'Restauração'}[event.action]||event.action)+' — '+new Date(event.occurred_at).toLocaleString('pt-BR')+' — Técnico cadastrado: '+(event.actor_name||'Não registrado')+' — Conta: '+(event.actor_email||'Não registrada');details.append(p);
        if(event.available&&event.action==='update'){
          const previous=(d.history||[]).find(e=>e.available&&e.revision===event.revision-1);
          if(previous)button(details,'Ver campos alterados na revisão '+event.revision,async()=>{
            const prior=p.nextElementSibling;
            if(prior?.dataset.fieldChanges===String(event.revision)){prior.remove();return;}
            const [before,after]=await Promise.all([reportRequest('GET',item.report_id,null,false,false,previous.revision),reportRequest('GET',item.report_id,null,false,false,event.revision)]);
            if(before.revision!==previous.revision||after.revision!==event.revision)throw Error('Revisão histórica não confirmada.');
            const {revisionChanges}=await import('./team-merge.mjs');
            const panel=document.createElement('div');panel.dataset.fieldChanges=String(event.revision);
            const changes=revisionChanges(before.document,after.document);
            if(!changes.length)panel.textContent='Nenhuma diferença de conteúdo.';
            for(const change of changes){const line=document.createElement('p');line.textContent=change.path.join(' / ')+': '+change.before+' → '+change.after;panel.append(line);}
            p.after(panel);
          });
        }
        if(event.available)button(details,'Copiar revisão '+event.revision,async()=>{const d=await reportRequest('GET',item.report_id,null,false,false,event.revision);const copyId=crypto.randomUUID();rememberLocalCopy(copyId);await putReport({id:copyId,updated:new Date().toISOString(),document:structuredClone(d.document)});status.textContent='Revisão recuperada como cópia local, sem substituir o original.';});}for(const event of d.pointHistory||[]){const p=document.createElement('p');const action={created:'Inclusão',edited:'Edição',completed:'Finalização',reopened:'Reabertura',deleted:'Exclusão',restored:'Restauração'}[event.action]||event.action;p.textContent='Equipamento '+(event.tag_snapshot||event.point_id)+' — OS '+(event.work_order_snapshot||'Não informada')+' — '+action+' — '+new Date(event.occurred_at).toLocaleString('pt-BR')+' — Técnico: '+(event.actor_name||'Não registrado')+' — Conta: '+(event.actor_email||'Não registrada');details.append(p);}if((d.pointHistory||[]).some(e=>e.action==='completed'))button(details,'Baixar PDF de baixas autenticadas',()=>downloadVerifiedClosures(item.report_id,d.pointHistory));if(!details.childElementCount)details.textContent='Sem histórico registrado.';row.append(details)});
      button(menu,'Enviar revisão em segundo plano',async()=>{
        if(!window.VistoriaBackground||!navigator.serviceWorker)throw Error('Segundo plano indisponível neste navegador.');
        const reg=await navigator.serviceWorker.ready;if(!reg.sync)throw Error('Este navegador não oferece sincronização em segundo plano.');
        const session=await fetch('/api/personal-session',{method:'POST',cache:'no-store'});if(!session.ok||(await session.json()).subject!==member.google_subject)throw Error('Ative Manter conta conectada primeiro.');
        if(activeReportId===item.report_id)throw Error('Feche a edição antes de enfileirar.');
        const localRow=(await reports()).find(x=>x.id===item.report_id);
        const baseline=JSON.parse(localStorage.getItem('vistoria-team-baseline:'+member.google_subject)||'{}')[item.report_id];
        if(!localRow||!validate(localRow)||baseline?.revision!==item.revision)throw Error('Sincronize a revisão atual primeiro.');
        const hash=await digest(localRow.document);if(hash===baseline.hash)throw Error('Nenhuma alteração pendente.');
        if(new TextEncoder().encode(JSON.stringify(localRow.document)).length>60000000)throw Error('Segundo plano disponível até 60 MB.');
        if(!confirm('Autoriza enviar esta revisão para a equipe após fechar o aplicativo?'))return;
        await window.VistoriaBackground.put({id:item.report_id,subject:member.google_subject,document:localRow.document,revision:item.revision,hash,state:'pending',generation:crypto.randomUUID()});
        try{await reg.sync.register('vistoria-background');status.textContent='Revisão enfileirada. O navegador poderá enviar após fechar o aplicativo.';}catch{status.textContent='Revisão salva na fila, mas o agendamento falhou. Use Reagendar envios pendentes quando disponível.';}
      });
      button(row,'Criar cópia local',async()=>{const d=await reportRequest('GET',item.report_id);const copy=structuredClone(d.document);const copyId=crypto.randomUUID();rememberLocalCopy(copyId);await putReport({id:copyId,updated:new Date().toISOString(),document:copy});status.textContent='Cópia local criada; original compartilhado preservado.'});
      button(menu,'Mover para lixeira em todos os aparelhos',async()=>{if(confirm('Mover esta vistoria para a lixeira de toda a equipe? As fotos e o histórico serão preservados.'))await window.VistoriaTeamTrash.move(item.report_id)});
      for(const b of row.querySelectorAll('button')){b.classList.add('cloud-report-action');if(b.textContent==='Mover para lixeira em todos os aparelhos')b.classList.add('danger');}
    }
    filter();void showPendingQueue(member);
    if(member.status==='approved'){
      const trash=document.createElement('details');trash.className='cloud-disclosure cloud-team-trash';const heading=document.createElement('summary');heading.textContent='Lixeira da equipe';trash.append(heading);section.append(trash);
      const content=document.createElement('div');trash.append(content);
      trash.addEventListener('toggle',async()=>{if(!trash.open)return;content.textContent='Carregando…';try{const d=await reportRequest('GET','',null,false,true);content.replaceChildren();if(!d.reports.length)content.textContent='Nenhuma vistoria excluída.';for(const item of [...d.reports].sort((a,b)=>Date.parse(b.deleted_at)-Date.parse(a.deleted_at))){const row=document.createElement('div');const label=document.createElement('p');const remaining=Math.max(0,Math.ceil((Date.parse(item.deleted_at)+30*86400000-Date.now())/86400000));label.textContent='Identificação a consultar · Excluída em '+new Date(item.deleted_at).toLocaleString('pt-BR')+' · '+remaining+' dia(s) restantes';row.append(label);content.append(row);void trashSummaryFor(item,member).then(summary=>{if(!summary||!row.isConnected)return;label.textContent=[summary.tags?.join(' · '),summary.title,summary.number].filter(Boolean).join(' — ')||'Vistoria sem identificação';label.textContent+=' · Excluída por '+(summary.deleted_by||'Não registrado')+' em '+new Date(item.deleted_at).toLocaleString('pt-BR')+' · '+remaining+' dia(s) restantes';}).catch(()=>{});button(row,'Consultar auditoria',async()=>{const d=await reportRequest('GET',item.report_id,null,true);const previous=row.querySelector('[data-trash-audit]');if(previous){previous.remove();return;}const details=document.createElement('div');details.dataset.trashAudit='1';for(const event of d.history||[]){const p=document.createElement('p');p.textContent=({create:'Criação',update:'Atualização',delete:'Exclusão',restore:'Restauração'}[event.action]||event.action)+' — '+new Date(event.occurred_at).toLocaleString('pt-BR')+' — Técnico: '+(event.actor_name||'Não registrado')+' — '+(event.actor_email||'Conta não registrada');details.append(p);}if(!details.childElementCount)details.textContent='Sem histórico registrado.';row.append(details);});if(remaining>0)button(row,'Restaurar vistoria',async()=>{if(!confirm('Restaurar esta vistoria para a equipe?'))return;await reportRequest('POST',item.report_id,{action:'restore',revision:item.revision});await syncTeam();await showTeam();});}}catch(e){content.textContent=e.message;}});
    }
    const sharePanel=document.createElement('details');sharePanel.className='cloud-disclosure cloud-share-local';const shareTitle=document.createElement('summary');shareTitle.textContent='Compartilhar vistoria deste aparelho';sharePanel.append(shareTitle);section.append(sharePanel);const select=document.createElement('select');select.setAttribute('aria-label','Vistoria local para compartilhar');sharePanel.append(select);
    for(const item of local){const option=document.createElement('option');option.value=item.id;const meta=item.document?.meta||{};const tags=[...new Set((item.document?.records||[]).map(p=>p.tag).filter(Boolean))];const date=new Date(item.updated);option.textContent=[meta.title||'Vistoria',tags.slice(0,3).join(', '),Number.isNaN(date.getTime())?'':date.toLocaleString('pt-BR'),String(item.id).slice(0,8)].filter(Boolean).join(' — ');select.append(option)}
    button(sharePanel,'Compartilhar vistoria local selecionada',async()=>{
      const item=(await reports()).find(x=>x.id===select.value);if(!item)throw Error('Selecione uma vistoria');
      const existing=remote.find(x=>x.report_id===item.id);
      if(existing&&!confirm('Publicar nova revisão da vistoria selecionada?'))return;
      const key='vistoria-team-baseline:'+member.google_subject;
      const baseline=JSON.parse(localStorage.getItem(key)||'{}');
      seedNoticeIds(member.google_subject,remote,baseline);
      if(existing&&baseline[item.id]?.revision!==existing.revision)throw Error('Existe uma revisão remota diferente. Sincronize e compare os campos antes de publicar.');
      const d=await reportRequest('POST',item.id,{document:item.document,revision:existing?.revision||0});
      rememberTeamIds([{report_id:item.id}]);
      baseline[item.id]={revision:d.revision,hash:await digest(item.document)};
      localStorage.setItem(key,JSON.stringify(baseline));if(!existing)newReportNotice(member.google_subject,item.id,item.document,'sent');await showTeam();
    });
  }
  let fullSyncState='pending',fullSyncRequested=false,fullSyncRunning=false,fullSyncEpoch=0,fullSyncAt=0,fullSyncTimer=null,fullSyncDetail='';
  // A falha de um serviço isolado ou uma operação ainda em curso não gera alerta.
  const FRONT_RETRY_MS=30000,FRONT_ALERT_MS=120000,FRONT_ALERT_FAILURES=3,FRONT_NOTICE_MS=300000;
  function createFrontFailureGate(now=()=>Date.now()){
   let first=null,last=null,count=0;
   return {
    record(){const t=now();if(last===null||t-last>=FRONT_RETRY_MS){if(first===null)first=t;last=t;count++;}},
    reset(){first=null;last=null;count=0;},
    status(){const elapsed=first===null?0:Math.max(0,now()-first);const confirmedSpan=first===null||last===null?0:Math.max(0,last-first);const alert=count>=FRONT_ALERT_FAILURES&&confirmedSpan>=FRONT_ALERT_MS;return {count,elapsed,alert,notice:alert&&confirmedSpan>=FRONT_NOTICE_MS};}
   };
  }
  const frontFailureGate=createFrontFailureGate();
  let frontCheckRunning=false,lastFrontCheck=null,frontVisit=0;
  function resetFrontVisit(){
   frontVisit++;frontFailureGate.reset();lastFrontCheck=null;paintFrontSyncAlert();
   // O aviso anterior não representa o novo período de verificação.
   if(navigator.serviceWorker)void navigator.serviceWorker.getRegistration().then(async reg=>{for(const notice of await reg?.getNotifications({tag:'vistoria-sync-pending'})||[])notice.close();}).catch(()=>{});
  }
  function noteFrontFailure(detail,visit=frontVisit){
   if(visit!==frontVisit||document.visibilityState!=='visible'||navigator.onLine===false||!validToken())return;
   fullSyncState='pending';fullSyncDetail=detail;frontFailureGate.record();appendSyncJournal('failed',detail);paintFrontSyncAlert();
  }
  let frontTeamOutcome=null,frontOtherConfirmation=null;
  const SYNC_DIAGNOSTIC_VERSION='v333-biblioteca';
  let frontStageAt=0,frontWaitReason='';
  function frontBlocker(){if(appUpdatePriority)return 'Atualização do aplicativo em andamento';if(connecting||sessionCheck)return 'Restaurando conexão Google';if(!historyReady)return 'Carregando registros locais';if(historyBusy||busy)return 'Aguardando conclusão da operação local';if(running)return 'Google Drive / fotos em andamento';if(teamRunning)return 'Vistorias e lixeira em andamento';if(areaSyncRunning)return 'Áreas em andamento';if(equipmentSyncRunning)return 'Cadastro de equipamentos em andamento';return '';}
  function frontProgressText(current,percent,started,now=Date.now()){const seconds=started?Math.max(0,Math.floor((now-started)/1000)):0;return (current||'Verificando serviços')+' · '+percent+'% verificado'+(seconds>=30?' · '+seconds+' s'+(seconds>=90?' · etapa demorada; aguardando retorno seguro':''):'');}
  const frontServices=['Google / conexão automática','Vistorias','Áreas','TAGs / equipamentos','Google Drive / fotos','Apontamentos','Lixeira','Biblioteca Técnica'];
  let frontStages=frontServices.map(name=>({name,state:'waiting'}));
  function syncJournalKey(){const subject=queueMember?.google_subject;return subject?'vistoria-sync-journal:'+subject:null;}
  function readSyncJournal(){try{const key=syncJournalKey();if(!key)return [];const rows=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(rows)?rows.slice(0,40):[];}catch{return [];}}
  function syncIssueCategory(detail){const d=String(detail||'');if(/integridade|sha-256|recibo/i.test(d))return 'Integridade ou confirmação';if(/conflito|divergência/i.test(d))return 'Conflito de revisão';if(/timeout|tempo limite|network|fetch|rede|aborted/i.test(d))return 'Rede ou tempo limite';if(/google|autorização/i.test(d))return 'Conexão Google';if(/apontamento|planilha/i.test(d))return 'Apontamentos';return 'Serviço pendente';}
  function appendSyncJournal(kind,detail=''){try{const key=syncJournalKey();if(!key)return;const stage=frontStages.filter(x=>x.state==='pending'||x.state==='running').map(x=>x.name).join(', ');const record={at:Date.now(),kind,stage,reason:kind==='failed'?syncIssueCategory(detail):''};const rows=readSyncJournal(),last=rows[0];if(last&&last.kind===record.kind&&last.stage===record.stage&&last.reason===record.reason&&record.at-last.at<30000)return;localStorage.setItem(key,JSON.stringify([record,...rows].slice(0,40)));}catch{}}
  function paintSyncJournal(){const el=$('gdrive-sync-journal');if(!el||!el.open)return;const host=el.querySelector('[data-journal-rows]');host.replaceChildren();const rows=readSyncJournal();if(!rows.length){const p=document.createElement('p');p.className='muted';p.textContent='Nenhum diagnóstico registrado nesta conta e aparelho.';host.append(p);return;}for(const row of rows){const p=document.createElement('p');p.className='muted';p.textContent=new Date(row.at).toLocaleString('pt-BR')+' · '+({attempt:'Tentativa',failed:'Falha',confirmed:'Confirmado',recovered:'Recuperado'}[row.kind]||'Verificação')+(row.stage?' · '+row.stage:'')+(row.reason?' · '+row.reason:'');host.append(p);}}
  function markFrontStage(index,state,detail=''){frontStages[index]={name:frontServices[index],state,detail};if(state==='running')frontStageAt=Date.now();paintFrontSyncAlert();}
  function resetFrontStages(){frontStages=frontServices.map(name=>({name,state:'waiting'}));frontStageAt=0;frontWaitReason='';}
  function lastFrontConfirmation(){try{const n=Number(localStorage.getItem('vistoria-last-sync:'+queueMember?.google_subject));return Number.isFinite(n)&&n>0?n:0;}catch{return 0;}}
  function frontDiagnosticsHtml(id){return '<details id="'+id+'" class="cloud-disclosure sync-diagnostics"><summary>Detalhes da sincronização</summary><p data-sync-last class="muted"></p><p data-sync-version class="muted"></p><progress data-sync-progress max="'+frontServices.length+'" value="0" aria-label="Etapas verificadas"></progress><p data-sync-progress-label class="muted"></p><div data-sync-stages></div><section data-sync-conflicts></section><div data-sync-issues></div></details>';}
  function cloudOverviewState({online,connected,working,confirmed,alert,stages}){
   const count=stages.filter(x=>x.state==='ok').length;
   return {connection:!online?'offline':connected?'connected':'disconnected',sync:!online?'offline':!connected?'waiting':working?'running':confirmed?'confirmed':alert?'pending':'waiting',count,total:stages.length,percent:stages.length?Math.round(100*count/stages.length):0,current:stages.find(x=>x.state==='running')?.name||''};
  }
  let cloudPendingSnapshot=null;
  function paintCloudPending(){
   const value=$('cloud-local-pending'),host=$('gdrive-queue');if(!value||!host)return;
   const known=cloudPendingSnapshot&&cloudPendingSnapshot.generation===queueGeneration&&cloudPendingSnapshot.subject===queueMember?.google_subject&&validToken();
   const count=known?cloudPendingSnapshot.count:null;
   value.textContent=count===null?'—':String(count);
   value.dataset.state=count===null?'unknown':count?'pending':'clear';
   const details=host.closest('.cloud-local-queue');
   if(details){details.hidden=count===0;const title=details.querySelector('summary');if(title)title.textContent=count===null?'Alterações locais pendentes':'Alterações locais pendentes ('+count+')';}
  }
  function cloudTeamPresentation(members){
   const counts={confirmed:0,pending:0,stale:0,unconfirmed:0,invited:0};
   for(const member of members)counts[Object.hasOwn(counts,member.state)?member.state:'unconfirmed']++;
   const rank={pending:0,unconfirmed:1,stale:2,invited:3,confirmed:4};
   return {counts,ordered:[...members].sort((a,b)=>(rank[a.state]??1)-(rank[b.state]??1)||String(a.name||'').localeCompare(String(b.name||''),'pt-BR'))};
  }
  function paintCloudActivity(){
   const host=$('cloud-recent-activity');if(!host)return;
   host.replaceChildren();
   const rows=validToken()?readSyncJournal().slice(0,3):[];
   for(const row of rows){const p=document.createElement('p');p.className='cloud-activity-row';p.dataset.state=row.kind;const label=document.createElement('span');label.textContent=({attempt:'Verificação iniciada',failed:'Falha registrada',confirmed:'Sincronização confirmada',recovered:'Sincronização recuperada'}[row.kind]||'Verificação')+(row.stage?' · '+row.stage:'');const time=document.createElement('small');time.textContent=new Date(row.at).toLocaleString('pt-BR');p.append(label,time);host.append(p);}
   if(!rows.length){const p=document.createElement('p');p.className='muted';p.textContent='Sem atividade recente confirmada nesta conta e aparelho.';host.append(p);}
  }
  function paintCloudOverview(confirmed,alert){
   if(!$('cloud-connection-state'))return;
   const online=navigator.onLine!==false,connected=validToken(),working=fullSyncRunning||frontPermissionBusy;
   const result=cloudOverviewState({online,connected,working,confirmed,alert,stages:frontStages});
   const connection=$('cloud-connection-state');if(connection){connection.dataset.state=result.connection;connection.textContent=!online?'Sem internet':connected?'Conectado':connecting||sessionCheck||sessionWanted()&&!sessionNeedsConsent?'Reconectando…':'Desconectado';}
   const connect=$('gdrive-connect');if(connect)connect.hidden=connected;
   paintPersistentConnection();
   const button=$('gdrive-now');if(button){button.disabled=working;button.textContent=working?'Sincronizando…':'Sincronizar agora';}
   const last=$('cloud-last-sync'),stamp=connected&&queueMember?lastFrontConfirmation():0;
   if(last)last.textContent=stamp?(confirmed?'Última sincronização completa: ':'Última confirmação anterior: ')+new Date(stamp).toLocaleString('pt-BR'):'Sem confirmação completa nesta conta.';
   const bar=$('cloud-overview-progress');if(bar){bar.value=connected&&online?result.percent:0;}
   const label=$('cloud-overview-stage');if(label){label.dataset.state=result.sync;label.textContent=!online?'Aguardando internet':!connected?(sessionWanted()&&!sessionNeedsConsent?'Aguardando reconexão automática':'Aguardando conexão'):working?frontProgressText(result.current,result.percent,frontStageAt):confirmed?'Todos os serviços confirmados':alert?'Sincronização com pendências · '+result.count+'/'+result.total+' confirmados':frontWaitReason?frontWaitReason+' · '+result.count+'/'+result.total+' confirmados':result.count+' de '+result.total+' serviços confirmados';}
   if(!connected){const metric=$('cloud-team-count');if(metric){metric.textContent='—';metric.dataset.state='unknown';}}
   const device=$('cloud-device-state');if(device){device.dataset.state=result.sync;device.textContent=({confirmed:'Confirmado',pending:'Com pendências',running:'Verificando',waiting:'A confirmar',offline:'Sem internet'}[result.sync]||'A confirmar');}
   const attention=$('cloud-attention');if(attention){attention.hidden=!alert||!online||!connected;const reason=$('cloud-attention-reason');if(reason)reason.textContent=fullSyncDetail||'Pendência confirmada. Consulte os detalhes da sincronização.';}
   const conflict=$('cloud-conflict-count');if(conflict){const outcome=frontTeamOutcome?.team;const known=connected&&online&&!working&&outcome&&Number.isFinite(outcome.conflicts);conflict.textContent=known?String(outcome.conflicts):'—';conflict.dataset.state=known?(outcome.conflicts?'pending':'clear'):'unknown';}
   paintCloudPending();paintCloudActivity();
  }
  function editorSyncIssue(detail){
   const match=/^([A-Za-z0-9_-]{1,100}): Editor aberto ou alteração ainda não salva; salve e feche a vistoria para sincronizar\.$/.exec(String(detail||''));
   return match?match[1]:null;
  }
  // Three quick retries, isolated by authenticated account and report IDs.
  // The ordinary poll and saved-event queue continue afterwards.
  let editorRecoveryState=null;
  function scheduleEditorRecovery(team,token){
    if(!editorOnlyPending(team)){editorRecoveryState=null;return;}
    if(token!==accessToken||!validToken()||navigator.onLine===false)return;
    const key=queueMember?.google_subject+':'+team.details.map(editorSyncIssue).sort().join(',');
    if(!editorRecoveryState||editorRecoveryState.key!==key)editorRecoveryState={key,attempts:0};
    if(editorRecoveryState.attempts>=3)return;
    editorRecoveryState.attempts++;
    scheduleTeamSync(1500*editorRecoveryState.attempts);
  }
  function editorOnlyPending(team){
   return Boolean(team&&team.pending>0&&team.failures===0&&team.conflicts===0&&team.missing===0&&frontTrashOK(team)&&Array.isArray(team.details)&&team.details.length===team.pending&&team.details.every(editorSyncIssue));
  }
  function syncReportLabel(id){
   const saved=typeof historyItems!=='undefined'?historyItems.find(row=>row.id===id)?.document:null;
   let doc=saved;
   if(typeof activeReportId!=='undefined'&&activeReportId===id&&historyReady){try{doc=data();}catch{}}
   const points=[...(doc?.records||[]),doc?.pending?.fields||{}];
   const tags=[...new Set(points.map(p=>String(p.tag||'').trim()).filter(Boolean))];
   const orders=[...new Set([doc?.meta?.workOrder,...points.map(p=>p.pointWorkOrder||p.workOrder)].map(v=>String(v||'').trim()).filter(Boolean))];
   return [tags.length?tags.slice(0,2).join(' / ')+(tags.length>2?' +'+(tags.length-2):''):'TAG não informada',orders.length?'OS '+orders.slice(0,2).join(' / ')+(orders.length>2?' +'+(orders.length-2):''):'OS não informada',doc?.meta?.reportArea||'',!tags.length&&!orders.length?(doc?.meta?.number||id):''].filter(Boolean).join(' · ');
  }
  let editorSyncActionBusy=false;
  async function resolveEditorSync(id,save){
   if(editorSyncActionBusy||busy||historyBusy||!historyReady){notify('Aguarde a operação atual.');return;}
   const token=accessToken,account=queueMember?.google_subject;
   if(!account||!validToken()||frontTeamOutcome?.token!==token||!frontTeamOutcome.team?.details?.some(d=>editorSyncIssue(d)===id)){notify('Atualize o diagnóstico antes de continuar.');return;}
   editorSyncActionBusy=true;paintFrontSyncAlert();
   try{
    if(save){
     if(activeReportId!==id)throw Error('Abra a vistoria indicada antes de salvar.');
     await persistCurrent();
     if(accessToken!==token||queueMember?.google_subject!==account||!validToken())throw Error('Conta alterada. Confira os dados salvos.');
     const saved=await idbReq(db.transaction('reports').objectStore('reports').get(id));
     if(!saved||!await activeMatchesSaved(id,await digest(saved.document)))throw Error('Ainda existem alterações em edição. Revise e salve novamente.');
     if(navigator.onLine===false){notify('Vistoria salva neste aparelho. O envio será retomado com internet.');return;}
     scheduleTeamSync(100);
     if(!fullSyncRunning&&!frontCheckRunning)void synchronizeEverything(false);
     notify('Vistoria salva. Sincronização solicitada; confira a confirmação no diagnóstico.');
    }else{
     if(activeReportId!==id){await openSavedReportReview(id);if(activeReportId!==id)throw Error('Não foi possível abrir a vistoria.');}
     document.querySelector('button[data-view="editor"]')?.click();
    }
   }catch(e){notify(e.message||'Não foi possível concluir. Os dados foram preservados.');}
   finally{editorSyncActionBusy=false;paintFrontSyncAlert();}
  }
  function conflictReportLabel(id,doc){
   const points=[...(Array.isArray(doc?.records)?doc.records:[]),doc?.pending?.fields||{}];
   const tags=[...new Set(points.map(p=>String(p?.tag||'').trim()).filter(Boolean))];
   const orders=[...new Set([doc?.meta?.workOrder,...points.map(p=>p?.pointWorkOrder||p?.workOrder)].map(v=>String(v||'').trim()).filter(Boolean))];
   return [orders.length?'OS '+orders.join(' / '):'OS não informada',tags.length?tags.join(' / '):'TAG não informada',doc?.meta?.reportArea,doc?.meta?.number||id].filter(Boolean).join(' · ');
  }
  async function reviewLocalConflict(id){
   const token=accessToken,account=queueMember?.google_subject;
   if(!account||!validToken()||busy||historyBusy||!historyReady||frontTeamOutcome?.token!==token||!frontTeamOutcome.team?.conflictRecords?.some(c=>c.id===id)){notify('Atualize o diagnóstico neste aparelho antes de abrir a vistoria.');return;}
   try{
    const saved=await idbReq(db.transaction('reports').objectStore('reports').get(id));
    if(!saved||accessToken!==token||queueMember?.google_subject!==account||!validToken())throw Error('Registro local indisponível. Dados preservados.');
    if(activeReportId!==id){await openSavedReportReview(id);if(activeReportId!==id)throw Error('Não foi possível abrir a vistoria.');}
    if(accessToken===token&&queueMember?.google_subject===account&&validToken())document.querySelector('button[data-view="editor"]')?.click();
   }catch(e){notify(e.message||'Não foi possível abrir a vistoria.');}
  }
  // User-selected cloud version, only on this browser/device. No delete API or tombstone.
  let cloudResetBusy=false;
  async function restoreConflictCopies(ids){
   const token=accessToken,account=queueMember?.google_subject,member=queueMember;
   const confirmedIds=new Set(frontTeamOutcome?.token===token?(frontTeamOutcome.team?.conflictRecords||[]).map(c=>c.id):[]);
   ids=[...new Set(ids)].filter(id=>confirmedIds.has(id));
   const sessionOK=()=>account&&validToken()&&accessToken===token&&queueMember?.google_subject===account;
   if(!ids.length||!sessionOK()||navigator.onLine===false||cloudResetBusy||teamRunning||fullSyncRunning||frontCheckRunning||running||busy||historyBusy||!historyReady||appUpdatePriority){notify('Atualize o diagnóstico, feche a edição e tente novamente com internet.');return;}
   if(ids.includes(activeReportId)){notify('Feche a vistoria em edição antes de substituir sua cópia local.');return;}
   if(!confirm('Substituir '+ids.length+' vistoria(s) local(is) pela versão da nuvem? Alterações locais não enviadas deixarão de ser a versão ativa. Os originais serão guardados no histórico local de conflitos. Nenhuma vistoria será excluída da nuvem ou de outros aparelhos.'))return;
   cloudResetBusy=true;teamRunning=true;paintFrontDiagnostics();
   let restored=0;const failed=[];
   try{
    if(typeof persistQueue!=='undefined')await persistQueue;
    const approved=(await teamRequest()).member;
    if(!sessionOK()||approved?.google_subject!==account||approved.status!=='approved')throw Error('Conta alterada ou sem autorização.');
    const list=await reportRequest('GET'),items=new Map((list.reports||[]).map(i=>[i.report_id,i]));
    const key='vistoria-team-baseline:'+account;
    for(const id of ids){
     if(!sessionOK())break;
     try{
      if(activeReportId===id||historyBusy||busy)throw Error('Feche a edição.');
      const item=items.get(id);if(!item||!Number.isSafeInteger(item.revision)||item.revision<1)throw Error('Cópia ativa na nuvem não confirmada.');
      const original=await idbReq(db.transaction('reports').objectStore('reports').get(id));
      if(!original)throw Error('Cópia local não encontrada.');
      const packet=await reportRequest('GET',id);
      if(packet.revision!==item.revision||!validate({id,document:packet.document}))throw Error('Versão remota inválida ou alterada. Atualize o diagnóstico.');
      const hash=await digest(packet.document);
      if(packet.content_sha256&&packet.content_sha256!==hash)throw Error('Integridade da cópia remota não confirmada.');
      const state=await teamState(id);
      if(!sessionOK()||state.report_id!==id||state.deleted_at||state.revision!==item.revision)throw Error('Revisão da nuvem mudou ou está na lixeira.');
      const marker=await idbReq(db.transaction('draft').objectStore('draft').get('deleted-report:'+id));
      if(marker)throw Error('Existe uma exclusão local pendente; revise a lixeira.');
      const bg=window.VistoriaBackground;
      if(!bg?.list||!bg?.discardConflict)throw Error('Atualize o aplicativo para usar esta recuperação.');
      const jobs=(await bg.list()).filter(j=>j.subject===account&&j.id===id);
      if(jobs.some(j=>j.state==='pending'||j.leaseUntil>Date.now()))throw Error('Envio em andamento. Aguarde.');
      const queued=jobs.filter(j=>j.state==='conflict');
      const archive={reportId:id,account,local:original.document,remote:packet.document,queuedConflicts:queued,remoteRevision:item.revision,choices:[],reason:'explicit-local-cloud-restore',created:new Date().toISOString()};
      // Reserve the baseline write without advancing it before the local transaction commits.
      const map=JSON.parse(localStorage.getItem(key)||'{}');
      localStorage.setItem(key,JSON.stringify(map));
      if(!sessionOK()||activeReportId===id||busy||historyBusy)throw Error('Edição ou conta alterada.');
      if(!await replaceTeamLocal(item,original,packet.document,member,archive))throw Error('Cópia local mudou; backup e substituição não confirmados.');
      if(!sessionOK())throw Error('Conta alterada após a substituição; confira o diagnóstico.');
      const latestMap=JSON.parse(localStorage.getItem(key)||'{}');latestMap[id]={revision:item.revision,hash};localStorage.setItem(key,JSON.stringify(latestMap));
      await rememberTeamSnapshot(account,id,item.revision,packet.document);
      rememberTeamIds([item]);markTeamRenewed(id,item.revision,true);
      for(const job of queued){if(!sessionOK()||!await bg.discardConflict(job))throw Error('A fila mudou. Cópia substituída; confira o envio preservado.');}
      const verified=await idbReq(db.transaction('reports').objectStore('reports').get(id));
      if(!verified||await digest(verified.document)!==hash)throw Error('Verificação local não confirmada.');
      restored++;
     }catch(e){failed.push(id+': '+(e.message||'Falha na recuperação'));}
    }
    if(typeof refreshHistory==='function')await refreshHistory();
   }catch(e){failed.push(e.message||'Recuperação interrompida.');}
   finally{teamRunning=false;cloudResetBusy=false;paintFrontDiagnostics();}
   if(sessionOK()){
    notify(restored+' vistoria(s) recuperada(s) neste aparelho.'+(failed.length?' '+failed.length+' pendência(s): '+failed[0]:' Originais guardados no histórico local.'));
    lastFrontCheck=null;void synchronizeEverything(false);
   }
  }
  // Prioridade local explícita em lote. A mesma rotina de envio individual
  // arquiva os dois originais, usa a revisão atual e exige recibo por vistoria.
  async function publishConflictCopies(ids){
   const token=accessToken,account=queueMember?.google_subject;
   const allowed=new Set(frontTeamOutcome?.token===token?(frontTeamOutcome.team?.conflictRecords||[]).map(c=>c.id):[]);
   ids=[...new Set(ids)].filter(id=>allowed.has(id));
   const sessionOK=()=>account&&validToken()&&accessToken===token&&queueMember?.google_subject===account&&!appUpdatePriority;
   if(!ids.length||!sessionOK()||navigator.onLine===false||cloudResetBusy||teamRunning||fullSyncRunning||frontCheckRunning||running||busy||historyBusy||!historyReady||manualReportPriority){notify('Feche a edição e atualize o diagnóstico com internet.');return;}
   if(ids.includes(activeReportId)){notify('Feche a vistoria em edição antes do envio em lote.');return;}
   if(!confirm('Enviar '+ids.length+' vistoria(s) deste aparelho como versão principal da equipe? A versão atual de cada vistoria na nuvem será preservada no histórico. Registros excluídos ou alterados durante o envio não serão sobrescritos.'))return;
   cloudResetBusy=true;teamRunning=true;manualReportPriority='conflict-batch';paintFrontDiagnostics();
   let sent=0;const failed=[];
   try{
    if(typeof persistQueue!=='undefined')await persistQueue;
    const approved=(await teamRequest()).member;
    if(!sessionOK()||approved?.google_subject!==account||approved.status!=='approved')throw Error('Conta alterada ou sem autorização.');
    for(const id of ids){
     if(!sessionOK()||navigator.onLine===false)break;
     try{
      if(activeReportId===id||historyBusy||busy)throw Error('Vistoria em edição.');
      const row=await idbReq(db.transaction('reports').objectStore('reports').get(id));
      if(!row||!validate(row))throw Error('Cópia local inválida ou indisponível.');
      const state=await teamState(id);
      if(!sessionOK()||state?.report_id!==id||!Number.isSafeInteger(state.revision)||state.revision<1||state.deleted_at||state.purged_at)throw Error('Versão ativa na nuvem não confirmada.');
      await publishLocalConflict(account,row,state);sent++;
     }catch(e){syncRecordFailures.set(id,e?.message||'Envio não confirmado');failed.push(id+': '+(e?.message||'Envio não confirmado'));}
    }
   }catch(e){failed.push(e?.message||'Envio interrompido');}
   finally{manualReportPriority=null;teamRunning=false;cloudResetBusy=false;paintFrontDiagnostics();}
   if(sessionOK()){notify(sent+' de '+ids.length+' vistorias confirmadas na nuvem.'+(failed.length?' '+failed.length+' pendência(s): '+failed[0]:' Originais preservados.'));lastFrontCheck=null;void synchronizeEverything(false);}
  }
  function paintConflictRecords(host,team){
   if(!host)return;
   const records=Array.isArray(team?.conflictRecords)?team.conflictRecords:[];
   const working=fullSyncRunning||teamRunning||frontCheckRunning;
   // This list is local to the current authenticated account/device.
   const signature=JSON.stringify([queueMember?.google_subject||'',team?.conflicts??null,team?.recovered??null,records,working,!!validToken(),navigator.onLine!==false,!!historyBusy,!!busy]);
   if(host.dataset.renderKey===signature)return;host.dataset.renderKey=signature;host.replaceChildren();
   const heading=document.createElement('strong');heading.textContent='Conflitos neste aparelho';host.append(heading);
   const summary=document.createElement('p');summary.className='muted';
   summary.textContent=working?'Conferência em andamento; aguarde o resultado atualizado.':!team?'Ainda sem diagnóstico confirmado neste aparelho.':team.conflicts?team.conflicts+' ocorrência(s) na última conferência. As versões foram preservadas.':'Nenhum conflito na última conferência deste aparelho.';
   if(team?.recovered)summary.textContent+=' Recuperações automáticas nesta conferência: '+team.recovered+'.';host.append(summary);
   const retry=document.createElement('button');retry.type='button';retry.className='secondary';retry.textContent='Tentar resolver e conferir';retry.disabled=working||!validToken()||navigator.onLine===false||historyBusy||busy;retry.onclick=()=>{if(!validToken()||navigator.onLine===false||fullSyncRunning||teamRunning||frontCheckRunning)return;lastFrontCheck=null;void synchronizeEverything(false);};host.append(retry);
   if(records.length){
    const publishAll=document.createElement('button');publishAll.type='button';publishAll.className='primary';publishAll.textContent='Enviar todas as versões deste celular';publishAll.disabled=working||cloudResetBusy||!validToken()||navigator.onLine===false||historyBusy||busy;publishAll.onclick=()=>void publishConflictCopies(records.map(c=>c.id));host.append(publishAll);
    const restoreAll=document.createElement('button');restoreAll.type='button';restoreAll.className='secondary';restoreAll.textContent='Substituir todas as cópias locais em conflito pela nuvem';restoreAll.disabled=working||cloudResetBusy||!validToken()||navigator.onLine===false||historyBusy||busy;restoreAll.onclick=()=>void restoreConflictCopies(records.map(c=>c.id));host.append(restoreAll);
    const hint=document.createElement('p');hint.className='muted';hint.textContent='Somente neste aparelho. A versão local original ficará no histórico de conflitos; nenhum registro da equipe será excluído.';host.append(hint);
   }
   const groups=new Map();for(const c of records){if(!groups.has(c.id))groups.set(c.id,{label:c.label,reasons:new Set()});groups.get(c.id).reasons.add(c.reason);}
   for(const [id,c] of groups){
    const card=document.createElement('div');card.className='cloud-disclosure';card.style.cssText='padding:10px;margin-top:8px;border:1px solid #d2b879;border-radius:8px';
    const title=document.createElement('strong');title.textContent=c.label;card.append(title);
    for(const reason of c.reasons){const p=document.createElement('p');p.className='sync-stage';p.dataset.state='pending';p.textContent='Aguardando resolução · '+reason;card.append(p);}
    const open=document.createElement('button');open.type='button';open.className='secondary';open.textContent='Abrir vistoria';open.disabled=!validToken()||historyBusy||busy;open.onclick=()=>void reviewLocalConflict(id);card.append(open);const force=document.createElement('button');force.type='button';force.className='primary';force.textContent='Enviar versão deste celular';force.disabled=working||!validToken()||navigator.onLine===false||historyBusy||busy;force.onclick=()=>void retryReportNow(id,force);card.append(force);const restore=document.createElement('button');restore.type='button';restore.className='secondary';restore.textContent='Usar versão da nuvem neste aparelho';restore.disabled=working||cloudResetBusy||!validToken()||navigator.onLine===false||historyBusy||busy;restore.onclick=()=>void restoreConflictCopies([id]);card.append(restore);host.append(card);
   }
  }
  function paintFrontDiagnostics(){
   for(const id of ['front-sync-diagnostics','gdrive-sync-diagnostics']){const el=$(id);if(!el)continue;const last=lastFrontConfirmation();el.querySelector('[data-sync-last]').textContent=last?(fullSyncState==='confirmed'&&frontStages.every(x=>x.state==='ok')?'Última sincronização completa: ':'Última confirmação anterior: ')+new Date(last).toLocaleString('pt-BR'):'Sem confirmação completa neste aparelho.';
    const versionLine=el.querySelector('[data-sync-version]');if(versionLine){let verifiedVersion='';try{if(queueMember?.google_subject)verifiedVersion=localStorage.getItem('vistoria-sync-version:'+queueMember.google_subject)||'';}catch{}versionLine.textContent=verifiedVersion===SYNC_DIAGNOSTIC_VERSION&&fullSyncState==='confirmed'&&frontStages.every(x=>x.state==='ok')?'Verificação desta versão concluída.':'Verificação atual aguardando confirmação de todos os serviços.';}
    const done=frontStages.filter(x=>x.state==='ok').length;el.querySelector('[data-sync-progress]').value=done;el.querySelector('[data-sync-progress-label]').textContent=done+' de '+frontStages.length+' serviços confirmados';
    const host=el.querySelector('[data-sync-stages]');host.replaceChildren();for(const stage of frontStages){const line=document.createElement('p');line.className='sync-stage';line.dataset.state=stage.state;line.textContent=({ok:'✓ Confirmado',running:'Verificando',pending:'Pendente',editing:'Aguardando salvar edição',waiting:'A verificar'}[stage.state]||'A verificar')+' — '+stage.name+(stage.detail?' · '+stage.detail:'');host.append(line);}
    const team=validToken()&&frontTeamOutcome?.token===accessToken&&frontTeamOutcome.team?.member?.google_subject===queueMember?.google_subject?frontTeamOutcome.team:null;paintConflictRecords(el.querySelector('[data-sync-conflicts]'),team);
    const issues=el.querySelector('[data-sync-issues]');if(issues){issues.replaceChildren();for(const [label,details] of [['Vistorias e equipe',team?.details],['Lixeira',team?.trash?.details]])for(const detail of details||[]){
      const reportId=label==='Vistorias e equipe'?editorSyncIssue(detail):null;
      const line=document.createElement('p');line.className='sync-stage';line.dataset.state=reportId?'editing':'pending';
      if(!reportId){line.textContent=label+': '+detail;issues.append(line);continue;}
      const card=document.createElement('div');card.style.cssText='border:1px solid #e4d6b6;border-radius:10px;padding:10px;margin:8px 0;background:#fffbf2;color:#694b16';
      const title=document.createElement('strong');title.textContent=syncReportLabel(reportId);
      line.textContent='O aplicativo tenta salvar e sincronizar automaticamente. Se continuar aguardando, abra a vistoria indicada. Não é uma falha de rede.';
      const actions=document.createElement('div');actions.style.cssText='display:flex;gap:8px;flex-wrap:wrap';
      for(const [caption,save] of [['Abrir vistoria',false],['Salvar e sincronizar',true]]){if(save&&activeReportId!==reportId)continue;const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=caption;b.style.cssText='flex:1 1 130px;min-height:44px;margin:0';b.disabled=editorSyncActionBusy||busy||historyBusy||!historyReady;b.onclick=()=>void resolveEditorSync(reportId,save);actions.append(b);}
      const cause=document.createElement('p');cause.className='sync-stage';cause.textContent='Diagnóstico local: '+(editorGuardReasons.get(reportId)||'aguardando nova conferência');
      card.append(title,line,cause,actions);issues.append(card);
    }}
   }
  }
  const frontTeamOK=team=>Boolean(team&&[team.pending,team.failures,team.conflicts,team.missing].every(n=>n===0));
  function frontTeamDescription(team){return team?'Equipe: '+team.pending+' pendência(s), '+team.failures+' falha(s), '+team.conflicts+' conflito(s), '+team.missing+' não recebida(s).'+(team.details?.length?' '+team.details.join(' | '):''):'Equipe: confirmação ainda indisponível. Confira a Nuvem.';}
  function frontTrashOK(team){return Boolean(team?.trash?.checked&&team.trash.pending===0&&team.trash.failures===0);}
  function frontReportsOK(team){return Boolean(team&&Math.max(0,team.pending-(team.trash?.pending||0))===0&&Math.max(0,team.failures-(team.trash?.failures||0))===0&&team.conflicts===0&&team.missing===0);}
  function markTeamStages(team){markFrontStage(1,frontReportsOK(team)?'ok':editorOnlyPending(team)?'editing':'pending');markFrontStage(6,frontTrashOK(team)?'ok':'pending');}
  function rememberFrontTeamOutcome(team,token){
   if(token!==accessToken||!validToken())return;
   frontTeamOutcome={team,token,at:Date.now()};
   if(fullSyncRunning)return;
   markTeamStages(team);
   if(!frontTeamOK(team)||team?.trash&&!frontTrashOK(team)){fullSyncState='pending';fullSyncDetail=frontTeamDescription(team);if(editorOnlyPending(team)&&frontOtherConfirmation?.ok){frontFailureGate.reset();fullSyncDetail='Vistoria aguardando recuperação automática do salvamento; dados preservados.';}return;}
   const other=frontOtherConfirmation;
   if(other&&other.token===token&&other.epoch===fullSyncEpoch&&Date.now()-other.at<=300000&&other.ok){confirmFrontSync();paintFrontSyncAlert();}
  }
  function confirmFrontSync(){
   const wasFailing=frontFailureGate.status().count>0;
   if(fullSyncState!=='confirmed')appendSyncJournal(wasFailing?'recovered':'confirmed');
   fullSyncState='confirmed';fullSyncAt=Math.min(Date.now(),frontOtherConfirmation?.at??Date.now());fullSyncDetail='';frontFailureGate.reset();frontStages=frontServices.map((name,i)=>({name,state:'ok',detail:frontStages[i]?.detail||''}));
   try{if(queueMember?.google_subject){localStorage.setItem('vistoria-last-sync:'+queueMember.google_subject,String(fullSyncAt));localStorage.setItem('vistoria-sync-version:'+queueMember.google_subject,SYNC_DIAGNOSTIC_VERSION);}}catch{}
   if(navigator.serviceWorker)void navigator.serviceWorker.getRegistration().then(async reg=>{for(const notice of await reg?.getNotifications({tag:'vistoria-sync-pending'})||[])notice.close();}).catch(()=>{});
  }
  function invalidateFullSync(){
   fullSyncEpoch++;frontOtherConfirmation=null;fullSyncState='pending';paintFrontSyncAlert();
   clearTimeout(fullSyncTimer);fullSyncTimer=setTimeout(()=>{if(validToken()&&document.visibilityState==='visible')void synchronizeEverything(false);},5000);
  }
  function paintFrontSyncAlert(){
   const panel=$('front-sync-alert'),mark=$('front-sync-mark'),button=$('front-sync-now');
   const verified=fullSyncState==='confirmed'&&validToken()&&navigator.onLine!==false&&Date.now()-fullSyncAt<=300000;
   const connected=navigator.onLine!==false&&validToken();
   const diagnosis=frontFailureGate.status(),ok=verified||!diagnosis.alert||!connected||document.visibilityState!=='visible';
   if(panel)panel.hidden=ok;if(mark)mark.hidden=ok;
   paintFrontDiagnostics();paintSyncJournal();paintCloudOverview(verified,diagnosis.alert);
   const cloudStatus=$('gdrive-front-check');if(cloudStatus){cloudStatus.textContent=verified?'Sincronização confirmada neste aparelho.':navigator.onLine===false?'Offline — dados preservados, aguardando internet.':!validToken()?'Aguardando conexão com Google.':fullSyncRunning?frontProgressText(frontStages.find(x=>x.state==='running')?.name,Math.round(100*frontStages.filter(x=>x.state==='ok').length/frontStages.length),frontStageAt):frontWaitReason?frontWaitReason+'; nova conferência automática.':diagnosis.alert?'Pendência confirmada após '+diagnosis.count+' tentativas sem sucesso.':diagnosis.count?'Nova tentativa automática em até 30 segundos. ('+diagnosis.count+' verificação(ões) sem sucesso)':'Verificando a sincronização; aguarde a confirmação.';}
   if(button){button.disabled=fullSyncRunning||frontPermissionBusy;button.textContent=fullSyncRunning||frontPermissionBusy?'Sincronizando…':'Sincronizar agora';}
   const message=$('front-sync-message');if(message)message.textContent=fullSyncRunning?'Verificando Google, equipe e apontamentos…':navigator.onLine===false?'Sem internet. Seus dados permanecem salvos no aparelho.':!validToken()?'Conecte ou restaure sua conta Google para sincronizar.':(fullSyncDetail||'Confira a sincronização de todos os serviços neste aparelho.')+(diagnosis.alert?' Verificações sem sucesso: '+diagnosis.count+'.':'');
  }
  async function notifyOwnSyncPending(){
   if(document.visibilityState!=='visible'||navigator.onLine===false||!validToken()||!frontFailureGate.status().notice||!queueMember||!window.VistoriaWorkHours?.inHours()||!('Notification' in window)||Notification.permission!=='granted'||!navigator.serviceWorker)return;
   const key='vistoria-sync-reminder:'+queueMember.google_subject;
   try{
    if(Date.now()-Number(localStorage.getItem(key)||0)<3600000)return;
    const visit=frontVisit,reg=await navigator.serviceWorker.getRegistration();
    if(!reg||visit!==frontVisit||document.visibilityState!=='visible'||navigator.onLine===false||!validToken()||fullSyncState==='confirmed'||!frontFailureGate.status().notice)return;
    localStorage.setItem(key,String(Date.now()));
    await reg.showNotification('Sincronização pendente',{body:'Confira a conexão e as alterações pendentes no Vistoria Técnica.',icon:'/vistoria-notification-icon-v2.png',badge:'/vistoria-notification-badge-v2.png',tag:'vistoria-sync-pending',renotify:false});
   }catch{}
  }
  // Background Sync is a browser capability, not Android's battery permission.
  let frontPermissionBusy=false,frontEnableNotices=null;
  function backgroundPermissionGuide(){
   const ua=navigator.userAgent||'';
   if(/Android/i.test(ua))return 'Android: Configurações > Aplicativos > Vistoria Técnica (ou o navegador utilizado) > Bateria. Se disponível, escolha Sem restrições ou Permitir atividade em segundo plano. Confira também Dados em segundo plano. No Chrome, confira Configurações do site > Sincronização em segundo plano, se disponível. Os nomes variam conforme o aparelho.';
   if(/iPhone|iPad|iPod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1))return 'iPhone/iPad: mantenha o aplicativo na Tela de Início e confira Ajustes > Notificações. O iOS pode suspender o aplicativo fechado; abra-o para retomar a sincronização.';
   return 'Confira as permissões do site e mantenha o navegador autorizado a funcionar em segundo plano, quando essa opção existir.';
  }
  async function checkBackgroundPermissions(requestRegistration=false){
   let state='unsupported';
   try{
    const reg=await navigator.serviceWorker?.getRegistration();
    if(reg?.sync?.register){
     state='supported';
     try{const p=await navigator.permissions?.query({name:'background-sync'});if(p?.state==='denied')state='denied';else if(p?.state==='granted')state='granted';else if(p?.state==='prompt')state='prompt';}catch{}
     // Register only a harmless resume event; the authenticated queue remains independent.
     if(requestRegistration&&state!=='denied'){
      try{await reg.sync.register('vistoria-resume');state='registered';}
      catch(e){state=e?.name==='NotAllowedError'?'denied':'unconfirmed';}
     }
    }
   }catch{state='unconfirmed';}
   const notices=typeof Notification==='undefined'?'unsupported':Notification.permission;
   const labels={unsupported:'Segundo plano não disponível neste navegador; sincroniza ao abrir.',supported:'Segundo plano disponível; o sistema decide quando executar.',granted:'Segundo plano permitido pelo navegador.',prompt:'Segundo plano disponível; o navegador poderá pedir autorização.',denied:'Segundo plano bloqueado no navegador.',registered:'Sincronização em segundo plano solicitada ao navegador.',unconfirmed:'Não foi possível confirmar o segundo plano agora.'};
   const noticeLabels={unsupported:'Avisos do sistema indisponíveis.',default:'Avisos ainda não autorizados.',denied:'Avisos bloqueados; libere nas configurações.',granted:'Permissão de avisos concedida.'};
   for(const id of ['front-sync-permissions','gdrive-background-permissions']){
    const el=$(id);if(!el)continue;el.querySelector('[data-background-status]').textContent=labels[state]+' '+(noticeLabels[notices]||'');el.querySelector('[data-background-guide]').textContent=backgroundPermissionGuide();
    if(requestRegistration&&(state==='denied'||state==='unsupported'||state==='unconfirmed'||notices==='denied'))el.open=true;
   }
   return {state,notices};
  }
  function backgroundPermissionDetails(id){
   return '<details id="'+id+'" class="cloud-disclosure"><summary>Permissões e segundo plano</summary><p data-background-status role="status" class="muted">Verificando permissões deste aparelho…</p><p data-background-guide class="muted"></p><p class="muted">O aplicativo não consegue alterar a configuração de bateria do celular. Não é necessário liberar notificações para sincronizar os dados.</p></details>';
  }
  async function synchronizeFromButton(){
   if(frontPermissionBusy||fullSyncRunning)return;
   frontPermissionBusy=true;for(const id of ['front-sync-diagnostics','gdrive-sync-diagnostics']){const el=$(id);if(el)el.open=true;}paintFrontSyncAlert();
   try{
    // Must be invoked directly by the user's click, before any asynchronous network request.
    if(typeof Notification!=='undefined'&&Notification.permission==='default'&&typeof Notification.requestPermission==='function'){
     try{await Notification.requestPermission();}catch{}
    }
    // Check the actual registration, not merely the presence of the API.
    await synchronizeEverything(true);
    await checkBackgroundPermissions(true);
    if(typeof Notification!=='undefined'&&Notification.permission==='granted'&&validToken()&&frontEnableNotices)void frontEnableNotices();
   }finally{frontPermissionBusy=false;paintFrontSyncAlert();}
  }
  function setupFrontSyncAlert(){
   const host=$('view-home'),nav=document.querySelector('[data-view="cloud"]');
   if(host&&!$('front-sync-alert')){
    const panel=document.createElement('section');panel.id='front-sync-alert';panel.className='front-sync-alert';
    panel.innerHTML='<div class="front-sync-head"><span class="front-sync-symbol" aria-hidden="true">!</span><div><strong>Sincronização pendente</strong><p id="front-sync-message" role="status"></p></div></div><button type="button" id="front-sync-now">Sincronizar agora</button>';
    panel.insertAdjacentHTML('beforeend',frontDiagnosticsHtml('front-sync-diagnostics')+backgroundPermissionDetails('front-sync-permissions'));
    host.prepend(panel);$('front-sync-now').onclick=()=>void synchronizeFromButton();
   }
   if(nav&&!$('front-sync-mark')){const mark=document.createElement('span');mark.id='front-sync-mark';mark.className='front-sync-mark';mark.textContent='!';mark.setAttribute('aria-label','Sincronização não confirmada');nav.append(mark);}
   paintFrontSyncAlert();void checkBackgroundPermissions();
   if(validToken())void synchronizeEverything(false);
  }
  // Background Sync is requested only for the authenticated account's durable queue.
  // The browser/OS decides when (or whether) a background event can run.
  async function armBackgroundSync(member){
   if(!member||!persistentSessionConfirmed||queueMember?.google_subject!==member.google_subject||!validToken())return false;
   if(!navigator.serviceWorker||!window.VistoriaBackground)return false;
   try{
    const reg=await navigator.serviceWorker.getRegistration();
    if(!reg?.sync?.register)return false;
    if(!validToken()||queueMember?.google_subject!==member.google_subject)return false;
    const pending=(await window.VistoriaBackground.list()).some(j=>j.subject===member.google_subject&&j.state==='pending');
    if(!validToken()||queueMember?.google_subject!==member.google_subject)return false;
    if(pending)await reg.sync.register('vistoria-background');
    return true;
   }catch{return false;}
  }
  async function ensurePersistentForSync(){
   if(persistentSessionConfirmed)return true;
   // A temporary error is not a reason to revoke an otherwise valid session.
   const r=await fetch('/api/personal-session',{method:'POST',cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(85000)});
   const saved=await r.json().catch(()=>({}));
   if(r.ok){
    const current=await teamRequest();
    if(!saved.subject||saved.subject!==current.member?.google_subject)throw Error('Conta Google da conexão automática diferente da conta atual.');
    sessionIndicator(true);return true;
   }
   const rejection=personalSessionRejection(r.status,saved);
   if(rejection==='login'){
    if(typeof historyBusy!=='undefined'&&historyBusy||typeof busy!=='undefined'&&busy)throw Error('Conclua a operação antes de autorizar a conexão automática.');
    if(await enablePersistent())return false;
    throw Error('Não foi possível ativar a conexão automática. Autorize o Google novamente.');
   }
   throw Error(rejection==='blocked'?'Confira a autorização da conta na equipe.':'Conexão automática temporariamente indisponível.');
  }
  async function synchronizeEverything(interactive=false){
   if(appUpdatePriority||manualReportPriority)return;
   if(fullSyncRunning)return;
   const visit=frontVisit;
   if(navigator.onLine===false){frontFailureGate.reset();paintFrontSyncAlert();return;}
   if(!validToken()){
    if(!interactive)return;
    fullSyncRequested=true;
    if(!sessionWanted()){await startConnection();return;}
    if(!await restoreSession({force:true})){
     if(sessionNeedsConsent)await startConnection();else paintFrontSyncAlert();return;
    }
   }
   if(!validToken())return;
   const previousOther=frontOtherConfirmation;
   const retryTeamOnly=!interactive&&previousOther?.ok&&previousOther.token===accessToken&&previousOther.epoch===fullSyncEpoch&&Date.now()-previousOther.at<240000&&fullSyncState!=='confirmed'&&!saveTimer&&persistentSessionConfirmed;
   fullSyncRequested=false;fullSyncRunning=true;fullSyncState='pending';frontWaitReason='';frontStageAt=Date.now();appendSyncJournal('attempt');paintFrontSyncAlert();
   const token=accessToken;
   const waitIdle=async()=>{for(let i=0;i<100&&(running||teamRunning||areaSyncRunning||equipmentSyncRunning);i++)await new Promise(resolve=>setTimeout(resolve,200));return !(running||teamRunning||areaSyncRunning||equipmentSyncRunning);};
   try{
    if(!await waitIdle()||historyBusy||busy||!historyReady){frontWaitReason=frontBlocker()||'Aguardando disponibilidade dos serviços';return;}
    if(appUpdatePriority||manualReportPriority){frontWaitReason=manualReportPriority?'Envio individual priorizado':'Atualização em andamento';return;}
    fullSyncDetail='';frontTeamOutcome=null;if(!retryTeamOnly){frontOtherConfirmation=null;resetFrontStages();frontStageAt=Date.now();}
    if(retryTeamOnly){
     markFrontStage(1,'running');markFrontStage(6,'running');const team=await syncTeam();if(manualReportPriority)return;if(team?.paused)throw Error('Vistorias: conexão instável; nova tentativa automática.');markTeamStages(team);
     if(token!==accessToken||previousOther.epoch!==fullSyncEpoch||!validToken())return;
     if(editorOnlyPending(team)){fullSyncState='pending';fullSyncDetail='Vistoria aguardando salvamento ou conferência local.';frontFailureGate.reset();return;}
     if(!frontTeamOK(team)||!frontTrashOK(team))throw Error(frontTeamDescription(team));
     confirmFrontSync();return;
    }
    if(saveTimer)await persistCurrent();else if(typeof persistQueue!=='undefined')await persistQueue;
    markFrontStage(0,'running');
    if(interactive&&!await ensurePersistentForSync())return;
    markFrontStage(0,persistentSessionConfirmed?'ok':'pending');
    const epoch=fullSyncEpoch;
    // Apontamentos pequenos e pendentes têm prioridade sobre relatórios com fotos.
    const core=window.VistoriaWeeklyCore;
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    markFrontStage(5,'running');let weekly={available:false,pending:0,conflicts:0};
    try{if(core)weekly=await weeklyRequest('POST',core.monday(today),{action:'sync-own-status',retry:interactive||persistentSessionConfirmed});}catch{}
    const weeklyOk=weekly.available===true&&weekly.pending===0&&weekly.conflicts===0;markFrontStage(5,weeklyOk?'ok':'pending');
    if(token!==accessToken||!validToken())return;
    if(appUpdatePriority||manualReportPriority)return;
    markFrontStage(1,'running');markFrontStage(6,'running');let team=await syncTeam();if(manualReportPriority)return;if(team?.paused)throw Error('Vistorias: conexão instável; nova tentativa automática.');markTeamStages(team);
    const firstTeamLocal=frontTeamOK(team)&&frontTrashOK(team)?await digest(await reports()):null;
    if(appUpdatePriority||manualReportPriority)return;
    if(!await waitIdle())return;
    markFrontStage(2,'running');const areas=await syncSharedAreas(true);markFrontStage(2,areas?'ok':'pending');
    if(appUpdatePriority||manualReportPriority)return;
    markFrontStage(3,'running');const equipment=await syncSharedEquipment(true);markFrontStage(3,equipment?'ok':'pending');
    if(!await waitIdle()||historyBusy||busy)return;
    if(appUpdatePriority||manualReportPriority)return;
    markFrontStage(4,'running');enabled=true;const drive=await sync();markFrontStage(4,drive?'ok':'pending');

    // O Drive e as filas podem completar alterações durante a primeira passagem.
    // Confirmar novamente depois dos demais serviços, usando o último resultado real.
    if(appUpdatePriority||manualReportPriority)return;
    if(queueMember&&token===accessToken&&validToken())await armBackgroundSync(queueMember);
    if(!await waitIdle()||token!==accessToken||!validToken())return;
    // Uma confirmação recente e sem alterações locais não precisa repetir a lixeira inteira.
    if(firstTeamLocal===null||firstTeamLocal!==await digest(await reports())||epoch!==fullSyncEpoch){markFrontStage(1,'running');markFrontStage(6,'running');frontTeamOutcome=null;team=await syncTeam();}
    if(team?.paused)throw Error('Vistorias: conexão instável; nova tentativa automática.');
    if(frontTeamOutcome?.token===token)team=frontTeamOutcome.team;
    const teamOk=frontTeamOK(team)&&frontTrashOK(team);markTeamStages(team);
    if(appUpdatePriority||manualReportPriority||token!==accessToken||!validToken())return;
    markFrontStage(7,'running');
    let library={ok:false,detail:'Biblioteca ainda indisponível'};
    try{if(window.VistoriaLibrary?.checkSync)library=await window.VistoriaLibrary.checkSync();}catch(e){library={ok:false,detail:e.message||'Falha de conferência'};}
    if(token!==accessToken||epoch!==fullSyncEpoch||!validToken())return;
    markFrontStage(7,library.ok?'ok':'pending',library.detail);
    frontOtherConfirmation={token,epoch,at:Date.now(),ok:!!(persistentSessionConfirmed&&areas&&equipment&&drive&&weeklyOk&&library.ok)};
    const missing=[!persistentSessionConfirmed?'Ativar conexão automática com Google':null,!teamOk?frontTeamDescription(team):null,!areas?'Áreas'+(areaSyncError?' — '+areaSyncError:''):null,!equipment?'TAGs/equipamentos'+(equipmentSyncError?' — '+equipmentSyncError:''):null,!drive?'Google Drive/fotos':null,!weeklyOk?'Apontamentos: '+(weekly.available?'':'referência indisponível; ')+Number(weekly.pending||0)+' pendência(s), '+Number(weekly.conflicts||0)+' conflito(s)':null,!library.ok?'Biblioteca Técnica: '+library.detail:null].filter(Boolean);
    if(token!==accessToken||epoch!==fullSyncEpoch||!validToken())return;
    if(editorOnlyPending(team)&&frontOtherConfirmation.ok){fullSyncState='pending';fullSyncDetail='Vistoria aguardando salvamento ou conferência local.';frontFailureGate.reset();return;}
    if(missing.length)throw Error('Aguardando: '+missing.join(', ')+'.');
    confirmFrontSync();
    if(interactive)notify('Sincronização confirmada neste aparelho.');
   }catch(e){if(token===accessToken&&visit===frontVisit){frontStages=frontStages.map(x=>x.state==='running'?{...x,state:'pending'}:x);noteFrontFailure(e.message||'Sincronização não confirmada.',visit);void notifyOwnSyncPending();}}
   finally{fullSyncRunning=false;window.VistoriaScheduleDraftCleanup?.();frontStageAt=0;frontStages=frontStages.map(x=>x.state==='running'?{...x,state:'waiting'}:x);if(fullSyncState!=='confirmed'&&frontWaitReason)lastFrontCheck=null;paintFrontSyncAlert();if(interactive&&validToken())void showTeam();}
  }
  // Um ciclo de diagnóstico por vez; não contar consultas parciais, operações em curso
  // nem uma mesma falha repetida em vários serviços no mesmo intervalo.
  async function checkFrontSync(){
   if(document.visibilityState!=='visible'||frontCheckRunning||fullSyncRunning||frontPermissionBusy||manualReportPriority)return;
   if(appUpdatePriority||historyBusy||busy||!historyReady||connecting){frontWaitReason=frontBlocker();paintFrontSyncAlert();return;}
   frontWaitReason='';
   const t=Date.now();if(lastFrontCheck!==null&&t-lastFrontCheck<FRONT_RETRY_MS)return;
   if(fullSyncState==='confirmed'&&validToken()&&navigator.onLine!==false&&t-fullSyncAt<240000)return;
   frontCheckRunning=true;lastFrontCheck=t;
   const generation=sessionGeneration,visit=frontVisit;
   try{
    if(navigator.onLine===false){frontFailureGate.reset();return;}
    if(!validToken()){
     frontFailureGate.reset();
     if(sessionWanted()&&!sessionNeedsConsent)await restoreSession();
     if(generation!==sessionGeneration||visit!==frontVisit||document.visibilityState!=='visible')return;
     if(!validToken()){
      if(sessionCheck||connecting)return;
      fullSyncDetail=sessionNeedsConsent||!sessionWanted()?'Autorize ou reconecte sua conta Google.':'Conexão Google temporariamente indisponível.';
      return;
     }
    }
    await synchronizeEverything(false);
   }finally{frontCheckRunning=false;paintFrontSyncAlert();if(frontFailureGate.status().notice)void notifyOwnSyncPending();}
  }
  const cloudTeamUi=new Map();
  function createTeamSyncSummary(host,subject){
   const panel=document.createElement('section');panel.className='cloud-sync-summary';panel.id='gdrive-team-health';
   const heading=document.createElement('h4');heading.textContent='Sincronização da equipe';
   const total=document.createElement('p');total.className='cloud-sync-total';total.setAttribute('role','status');total.textContent='Consultando confirmação dos técnicos…';
   const progress=document.createElement('progress');progress.className='cloud-sync-progress';progress.max=1;progress.value=0;progress.setAttribute('aria-label','Proporção de técnicos sincronizados');
   const list=document.createElement('div');list.className='cloud-sync-people';
   const note=document.createElement('p');note.className='muted';note.textContent='Aparelhos sem diagnóstico há mais de 5 minutos ficam inativos neste indicador. Pendências antigas permanecem no histórico; pendências recentes continuam sinalizadas.';
   const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='Atualizar situação';
   const membersDetails=document.createElement('details');membersDetails.className='cloud-disclosure cloud-members-details';
   const membersTitle=document.createElement('summary');membersTitle.textContent='Ver situação dos técnicos';membersDetails.append(membersTitle,list,note,button);
   const metrics=document.createElement('div');metrics.className='cloud-member-metrics';
   const filters=document.createElement('div');filters.className='cloud-member-filters';filters.setAttribute('role','group');filters.setAttribute('aria-label','Filtrar técnicos');
   const ui=cloudTeamUi.get(subject)||{open:false,filter:'all'};cloudTeamUi.set(subject,ui);
   membersDetails.open=ui.open;membersDetails.addEventListener('toggle',()=>{if(panel.isConnected)ui.open=membersDetails.open;});
   const filterRows=()=>{for(const row of list.children)row.hidden=ui.filter!=='all'&&row.dataset.state!==ui.filter;for(const b of filters.children)b.setAttribute('aria-pressed',String(b.dataset.filter===ui.filter));};
   for(const [key,title] of [['all','Todos'],['pending','Pendências'],['confirmed','Confirmados'],['stale','Sem confirmação recente'],['unconfirmed','Sem diagnóstico'],['invited','Primeiro acesso']]){const b=document.createElement('button');b.type='button';b.className='secondary';b.dataset.filter=key;b.textContent=title;b.onclick=()=>{ui.filter=key;filterRows();};filters.append(b);}
   membersDetails.insertBefore(filters,list);
   panel.append(heading,total,progress,metrics,membersDetails);host.append(panel);
   let running=false;
   const labels={confirmed:'Sincronizado',pending:'Com pendências',stale:'Sem confirmação recente',unconfirmed:'Sem diagnóstico recebido',invited:'Aguardando primeiro acesso'};
   async function refresh(){
    if(running||!panel.isConnected||!validToken())return;
    const token=accessToken;running=true;button.disabled=true;
    try{
     const response=await fetch('/api/team?health=summary',{cache:'no-store',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token}});
     const result=await response.json();if(!response.ok||!Array.isArray(result.members))throw Error('Consulta indisponível');
     if(!panel.isConnected||token!==accessToken)return;
     const members=result.members;
     const {counts,ordered}=cloudTeamPresentation(members);
     const count=counts.confirmed;
     metrics.replaceChildren();for(const [state,label] of [['confirmed','Confirmados'],['pending','Pendências'],['stale','Sem confirmação recente'],['unconfirmed','Sem diagnóstico'],['invited','Primeiro acesso']]){const cell=document.createElement('div');cell.dataset.state=state;const n=document.createElement('strong');n.textContent=counts[state];const small=document.createElement('small');small.textContent=label;cell.append(n,small);metrics.append(cell);}
     progress.max=Math.max(1,members.length);progress.value=count;
     const metric=$('cloud-team-count');if(metric){metric.textContent=count+'/'+members.length;metric.dataset.state=members.length&&count===members.length?'clear':'unknown';}
     total.dataset.state=members.length&&count===members.length?'confirmed':'pending';
     total.textContent=count+' de '+members.length+' técnicos sincronizados'+(members.length&&count===members.length?' — todos confirmados':'');
     list.replaceChildren();
     for(const m of ordered){
      const row=document.createElement('div');row.className='cloud-sync-person';row.dataset.state=Object.hasOwn(labels,m.state)?m.state:'unconfirmed';
      const dot=document.createElement('span');dot.className='cloud-sync-dot';dot.setAttribute('aria-hidden','true');
      const detail=document.createElement('div');const name=document.createElement('strong');name.textContent=m.name;
      const status=document.createElement('span');status.className='cloud-sync-label';status.textContent=m.state==='pending'&&m.device_counts?.confirmed?'Sincronização parcial — outro aparelho com pendências':labels[row.dataset.state];
      const date=document.createElement('small');date.textContent=m.confirmed_at?'Última confirmação: '+new Date(m.confirmed_at).toLocaleString('pt-BR'):m.checked_at?'Último diagnóstico: '+new Date(m.checked_at).toLocaleString('pt-BR'):'Sem confirmação de sincronização';
      detail.append(name,status,date);
      if(m.old_pending){const warning=document.createElement('small');warning.className='muted';warning.textContent='Aparelho sem confirmação recente: última leitura com pendências. Isso não confirma que continuam abertas; confira o aparelho ao reconectar.';detail.append(warning);}
      if(Array.isArray(m.devices)&&m.devices.length){
       const devices=document.createElement('details');devices.className='cloud-disclosure sync-device-details';const summary=document.createElement('summary');const counts=m.device_counts||{confirmed:m.devices.filter(d=>d.state==='confirmed').length,pending:m.devices.filter(d=>d.state==='pending').length,stale:m.devices.filter(d=>d.state==='stale').length};summary.textContent=m.devices.length+' aparelho(s) · '+counts.confirmed+' confirmado(s)'+(counts.pending?' · '+counts.pending+' com pendências':'')+(counts.stale?' · '+counts.stale+' sem confirmação recente':'');devices.append(summary);
       for(const d of m.devices){const line=document.createElement('p');line.className='muted';line.textContent=d.name+' — '+(d.state==='stale'?(d.last_pending?'Sem confirmação recente; pendências históricas não revalidadas':'Sem confirmação recente'):labels[d.state]||'Sem diagnóstico')+(d.checked_at?' · '+new Date(d.checked_at).toLocaleString('pt-BR'):'')+(d.counts?' · Pendências: '+d.counts.pending+'; falhas: '+d.counts.failures+'; conflitos: '+d.counts.conflicts+'; não recebidas: '+d.counts.missing:'');devices.append(line);}
       detail.append(devices);
      }
      row.append(dot,detail);list.append(row);
     }
     filterRows();
    }catch(e){if(panel.isConnected&&token===accessToken){metrics.replaceChildren();total.dataset.state='unconfirmed';total.textContent='Não foi possível verificar a equipe';progress.value=0;list.replaceChildren();const metric=$('cloud-team-count');if(metric){metric.textContent='—';metric.dataset.state='unknown';}}}
    finally{running=false;button.disabled=false;}
   }
   panel.refreshSyncSummary=refresh;button.onclick=refresh;void refresh();
  }
  function attachTeamAvailability(box,member,{personal=false}={}){
    const labels={active:'Ativo',vacation:'Férias',day_off:'Folga',leave:'Licença',absence:'Afastamento'};
    const el=(tag,t)=>{const e=document.createElement(tag);if(t)e.textContent=t;return e;};
    const panel=el('details');panel.className='cloud-disclosure';panel.id=personal?'vn-team-availability':'team-availability';panel.append(el('summary',personal?'Minha disponibilidade · férias e ausências':'Férias e disponibilidade da equipe'));
    const body=el('div');body.style.cssText='display:grid;gap:12px;padding:12px;min-width:0';panel.append(body);box.append(panel);
    let pending=false;
    const say=el('p');say.setAttribute('role','status');say.setAttribute('aria-live','polite');
    const btn=el('button','Atualizar situação');btn.type='button';btn.className='secondary';
    const content=el('div');content.style.cssText='display:grid;gap:10px;min-width:0';
    body.append(el('p','Registre sua ausência. A equipe pode consultar as datas; a administração pode ajustar qualquer técnico. Não altera horas ou cadastro da planilha.'),btn,say,content);
    const req=async(operation,data={})=>{const account=weeklyOfflineSubject();if(account!==member.google_subject||!panel.isConnected)throw Error('Conta alterada. Abra a disponibilidade novamente.');await ensureGoogleSession();if(weeklyOfflineSubject()!==account||!panel.isConnected)throw Error('Conta alterada.');const result=await teamRequest('POST',{action:'availability',operation,...data});if(weeklyOfflineSubject()!==account||!panel.isConnected)throw Error('Conta alterada.');if(operation!=='list')document.dispatchEvent(new CustomEvent('vistoria-availability-changed',{detail:{subject:account}}));return result;};
    const fmt=d=>String(d||'').split('-').reverse().join('/');
    const control=(title,node)=>{const label=el('label',title);label.style.cssText='display:grid;gap:5px;min-width:0';node.style.cssText='width:100%;min-width:0;min-height:42px;box-sizing:border-box';label.append(node);return label;};
    async function load(){
      if(pending||!panel.isConnected)return;
      pending=true;btn.disabled=true;say.textContent='Consultando situação da equipe…';
      try{
        const data=await req('list');if(!panel.isConnected)return;if(!Array.isArray(data.members)||!data.today)throw Error('Resposta de disponibilidade inválida.');
        content.replaceChildren();
        const form=el('form');form.style.cssText='display:grid;gap:8px;padding:12px;border:1px solid currentColor;border-radius:10px';form.append(el('strong','Cadastrar ausência'));
        const who=el('select');for(const m of data.members.filter(x=>x.editable&&(!personal||x.own))){const opt=new Option(m.name+(m.own?' (você)':''),m.subject);opt.selected=m.own;who.add(opt);}
        const kind=el('select');for(const k of ['vacation','day_off','leave','absence'])kind.add(new Option(labels[k],k));
        const start=el('input'),end=el('input');start.type=end.type='date';start.required=end.required=true;start.value=end.value=data.today;end.min=data.today;if(member.role!=='admin')start.min=data.today;
        start.addEventListener('change',()=>{end.min=start.value>data.today?start.value:data.today;if(end.value<end.min)end.value=end.min;});
        const save=el('button','Salvar período');save.type='submit';const duration=el('small');duration.setAttribute('aria-live','polite');
        const preview=()=>{const a=Date.parse(start.value),b=Date.parse(end.value);duration.textContent=Number.isFinite(a)&&Number.isFinite(b)&&b>=a?((b-a)/86400000+1)+' dia(s) · retorno em '+fmt(new Date(b+86400000).toISOString().slice(0,10)):'Selecione um período válido.';};start.addEventListener('change',preview);end.addEventListener('change',preview);preview();
        form.append(control('Técnico',who),control('Situação',kind),control('Início',start),control('Último dia',end),duration,el('small','A situação volta automaticamente a Ativo ao término do período.'),save);
        form.onsubmit=async e=>{e.preventDefault();if(pending||!who.value)return;if(!confirm('Confirmar '+labels[kind.value]+' de '+fmt(start.value)+' até '+fmt(end.value)+'?'))return;pending=true;save.disabled=true;try{await req('add',{subject:who.value,kind:kind.value,start_date:start.value,end_date:end.value});pending=false;await load();}catch(err){say.textContent=err.message;}finally{pending=false;save.disabled=false;}};
        if(who.options.length)content.append(form);
        content.append(el('strong',(personal?'Meus períodos':'Situação da equipe')+' · '+fmt(data.today)));
        for(const m of data.members.filter(m=>!personal||m.own).sort((a,b)=>Number(b.own)-Number(a.own)||a.name.localeCompare(b.name,'pt-BR'))){
          const row=el('div');row.style.cssText='display:grid;gap:6px;padding:10px;border:1px solid #a2a2a280;border-radius:10px;overflow-wrap:anywhere';
          row.append(el('strong',m.name+(m.own?' (você)':'')),el('span',(m.state==='active'?'● ':'◉ ')+(labels[m.state]||'Situação desconhecida')));
          for(const p of [...m.periods].sort((a,b)=>b.start_date.localeCompare(a.start_date))){
            const ended=p.cancelled_on||p.end_date<data.today;
            const line=el('div');line.style.cssText='display:grid;gap:4px;padding-top:5px';line.append(el('small',labels[p.kind]+' · '+fmt(p.start_date)+' a '+fmt(p.end_date)+(p.cancelled_on?' · Encerrada em '+fmt(p.cancelled_on):p.end_date<data.today?' · Encerrada':p.start_date>data.today?' · Programada':' · Em andamento')));
            if(!ended&&m.editable&&p.id){const cancel=el('button',p.start_date>data.today?'Cancelar período':'Encerrar ausência hoje');cancel.type='button';cancel.className='secondary';cancel.onclick=async()=>{if(pending||!confirm('Confirmar encerramento? O registro continuará no histórico.'))return;pending=true;cancel.disabled=true;try{await req('cancel',{subject:m.subject,id:p.id});pending=false;await load();}catch(err){say.textContent=err.message;}finally{pending=false;cancel.disabled=false;}};line.append(cancel);}
            row.append(line);
          }
          content.append(row);
        }
        say.textContent='Situação consultada na nuvem.';
      }catch(e){say.textContent=e.message+' · Atualize para tentar novamente.';}finally{pending=false;btn.disabled=false;}
    }
    btn.onclick=()=>void load();panel.addEventListener('toggle',()=>{if(panel.open)void load();});return panel;
  }
  let areaPanelOpen=false,areaCreating=false,areaRosterBusy=false;
  function cloudAreaWeek(){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));const d=new Date(p.year+'-'+p.month+'-'+p.day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);}
  function attachCloudAreaAdmin(box,member,generation){
    if(member?.status!=='approved'||member.role!=='admin')return;
    const make=(tag,label)=>{const el=document.createElement(tag);if(label)el.textContent=label;return el;};
    const panel=make('details');panel.id='cloud-area-admin';panel.className='cloud-disclosure';panel.open=areaPanelOpen;panel.append(make('summary','Gerenciar áreas'));
    const body=make('div');body.className='ua-stack cloud-area-body';panel.append(body);box.append(panel);
    const heading=make('strong','Áreas de apontamento');const list=make('div');list.className='cloud-area-list';const listStatus=make('p','Abra para consultar as áreas.');listStatus.setAttribute('role','status');body.append(heading,list,listStatus);
    const refresh=make('button','Atualizar áreas');refresh.type='button';refresh.className='secondary';body.append(refresh);
    const form=make('form');form.className='ua-invite';const formHeading=make('strong','Criar nova área');const hint=make('p','Cria as abas Programadas e Corretivas, com equipe e fórmulas próprias. Não copia OS ou horas existentes.');hint.className='ua-sub';form.append(formHeading,hint);
    const nameLabel=make('label','Nome da área'),name=make('input');name.type='text';name.maxLength=40;name.minLength=2;name.required=true;name.placeholder='Ex.: DW Elétrica';name.autocomplete='off';nameLabel.append(name);
    const techLabel=make('label','Técnicos iniciais (um por linha)'),tech=make('textarea');tech.rows=3;tech.maxLength=809;tech.required=true;tech.placeholder='Nome do profissional';techLabel.append(tech);
    const save=make('button','Criar nova área');save.type='submit';const resultStatus=make('p');resultStatus.setAttribute('role','status');resultStatus.setAttribute('aria-live','polite');form.append(nameLabel,techLabel,save,resultStatus);body.append(form);
    const current=()=>generation===teamViewGeneration&&panel.isConnected;
    let loading=false,loaded=false,archiving=false;
    async function removeArea(unit,button){
      if(!current()||archiving||areaCreating||areaRosterBusy||loading)return;
      if(navigator.onLine===false){listStatus.textContent='Conecte à internet para excluir a área.';return;}
      if(!window.confirm('Excluir '+unit+' da lista de apontamento? As duas abas serão arquivadas e ocultadas na planilha. Horas, históricos e vistorias serão preservados.'))return;
      archiving=true;lockAreaControls(true);listStatus.textContent='Arquivando '+unit+'…';
      try{
        const result=await weeklyRequest('POST',cloudAreaWeek(),{action:'area-archive',unit,confirm:unit});
        if(!result.ok||!result.archived)throw Error('Exclusão da lista não confirmada.');
        if(!current())return;
        await loadAreas();listStatus.textContent=unit+' removida do apontamento. Abas e registros preservados.';
      }catch(e){if(current()){await loadAreas();listStatus.textContent=e.message||'Não foi possível excluir a área. Confira a lista.';}}
      finally{archiving=false;if(current())lockAreaControls(false);}
    }
    const rosterOpen=new Set(), historyOpen=new Set(), rosterRequests=new Map();
    const rosterOperations={add:'Adicionar técnico',replace:'Substituir técnico',remove:'Excluir técnico',rename:'Editar nome do técnico','remove-empty':'Retirar técnico sem horas'};
    const activeNames=g=>(g?.techs||[]).filter(n=>typeof n==='string'&&n&&!n.startsWith('[INATIVO] '));
    const areaBusy=()=>loading||archiving||areaCreating||areaRosterBusy;
    function lockAreaControls(busy){
      save.disabled=busy;refresh.disabled=busy;
      list.querySelectorAll('fieldset,button').forEach(el=>{el.disabled=busy||el.dataset.unavailable==='true';});
    }
    function createRosterPanel(unit,pair,direct,canEdit){
      const scope=make('details');scope.className='cloud-area-roster';scope.open=rosterOpen.has(unit);
      scope.append(make('summary','Gerenciar técnicos'));
      scope.addEventListener('toggle',()=>{if(scope.open)rosterOpen.add(unit);else rosterOpen.delete(unit);});
      const names=[...new Set(pair.flatMap(activeNames))],retired=[...new Set(pair.flatMap(g=>(g.techs||[]).filter(n=>typeof n==='string'&&n.startsWith('[INATIVO] '))))];
      const roster=make('ul');roster.className='cloud-area-names';
      for(const n of names){
        const only=pair.filter(g=>activeNames(g).includes(n));
        const suffix=only.length===1?' · '+(only[0].planned?'Programadas':'Corretivas'):'';
        roster.append(make('li',n+suffix));
      }
      scope.append(make('strong','Equipe atual'),roster);
      if(!names.length)scope.append(make('small','Nenhum técnico ativo confirmado.'));
      if(retired.length){const old=make('details');old.append(make('summary','Técnicos arquivados ('+retired.length+')'),make('p',retired.map(n=>n.slice(10)).join(' · ')));scope.append(old);}
      const pending=(direct.rosterBusy||[]).includes(unit);
      const status=make('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
      const fieldset=make('fieldset');fieldset.className='cloud-area-fields';
      const opLabel=make('label','Operação'),op=make('select');
      for(const [v,l] of Object.entries(rosterOperations)){const item=make('option',l);item.value=v;op.append(item);}
      opLabel.append(op);
      const oldLabel=make('label','Técnico atual'),old=make('select');oldLabel.append(old);
      for(const n of names){const item=make('option',n);item.value=n;old.append(item);}
      const newLabel=make('label','Nome do técnico'),fresh=make('input');fresh.type='text';fresh.maxLength=80;fresh.autocomplete='off';newLabel.append(fresh);
      const submit=make('button','Sincronizar alteração com a planilha');submit.type='button';
      fieldset.append(opLabel,oldLabel,newLabel,submit);
      const fields=()=>{oldLabel.hidden=op.value==='add';newLabel.hidden=['remove','remove-empty'].includes(op.value);old.disabled=oldLabel.hidden;fresh.disabled=newLabel.hidden;};
      op.onchange=fields;fields();
      if(!canEdit||pending){fieldset.dataset.unavailable='true';fieldset.disabled=true;status.textContent=pending?'Equipe em sincronização. Atualize a lista para acompanhar.':'Programadas e Corretivas não estão confirmadas para edição. Atualize a lista.';}
      const jobs=(direct.rosterJobs||[]).filter(j=>j.unit===unit);
      const history=make('details');history.open=historyOpen.has(unit);history.addEventListener('toggle',()=>{if(history.open)historyOpen.add(unit);else historyOpen.delete(unit);});
      history.append(make('summary','Histórico de alterações ('+jobs.length+')'));
      if(!jobs.length)history.append(make('small','Nenhuma alteração registrada.'));
      for(const j of jobs){
        const entry=make('div');entry.className='cloud-area-history';
        const label=rosterOperations[j.operation]||'Alteração de equipe';
        entry.append(make('strong',label+' · '+[j.old_name,j.new_name].filter(Boolean).join(' → ')));
        const state=({pending:'Aguardando sincronização',synced:'Sincronizado',conflict:'Conflito — revisar'})[j.state]||j.state;
        const date=j.finished_at||j.created_at;
        const formatted=date&&Number.isFinite(Date.parse(date))?new Date(date).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}):'';
        entry.append(make('small',[state,formatted,j.detail].filter(Boolean).join(' · ')));history.append(entry);
      }
      scope.append(fieldset,status,history);
      submit.onclick=async()=>{
        if(!current()||areaBusy()||!canEdit||pending)return;
        if(navigator.onLine===false){status.textContent='Conecte-se à internet para alterar a equipe.';return;}
        const operation=op.value,old_name=operation==='add'?'':old.value,new_name=['remove','remove-empty'].includes(operation)?'':fresh.value.trim();
        if(operation!=='add'&&!old_name||!['remove','remove-empty'].includes(operation)&&(!/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,79}$/u.test(new_name)||/^(total|dias)$/i.test(new_name))){status.textContent='Selecione o técnico e informe um nome válido.';return;}
        // Pick a live source tab containing the selected technician; pairedRosterTargets validates both.
        const g=operation==='add'?pair.find(x=>x.planned):pair.find(x=>activeNames(x).includes(old_name));
        if(!g){status.textContent='Equipe alterada. Atualize a lista.';return;}
        const key=n=>n.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
        if(new_name&&pair.some(x=>(x.techs||[]).some(n=>!(operation==='rename'&&key(n)===key(old_name))&&key(n.replace(/^\[INATIVO\] /,''))===key(new_name)))){status.textContent='Nome já existe na equipe ou no histórico.';return;}
        if(operation==='rename'&&new_name===old_name){status.textContent='Informe um nome diferente.';return;}
        if(['remove','remove-empty'].includes(operation)&&pair.some(x=>activeNames(x).includes(old_name)&&activeNames(x).length<=1)){status.textContent='Mantenha pelo menos um técnico ativo em cada aba.';return;}
        const confirmText=operation==='remove'?'As horas do técnico serão retiradas dos totais da semana, com auditoria preservada. OS sem outro apontamento poderão voltar para NÃO.':operation==='remove-empty'?'A retirada será recusada se houver horas registradas.':operation==='rename'?'O nome atual será corrigido nas duas abas, mantendo as horas.':'As horas anteriores serão preservadas.';
        if(!window.confirm(rosterOperations[operation]+' '+[old_name,new_name].filter(Boolean).join(' → ')+' em Programadas e Corretivas de '+vistoriaCanonicalAreaName(unit)+'? '+confirmText))return;
        const body={action:'roster-change',unit,planned:g.planned,operation,old_name,new_name,expected_techs:g.techs};
        const week=cloudAreaWeek(),fingerprint=JSON.stringify([member.google_subject,week,body]);
        if(!rosterRequests.has(fingerprint))rosterRequests.set(fingerprint,crypto.randomUUID());
        body.id=rosterRequests.get(fingerprint);
        areaRosterBusy=true;lockAreaControls(true);status.textContent='Enviando alteração…';
        try{
          const r=await weeklyRequest('POST',week,body);
          if(!r.ok)throw Error('Alteração não confirmada.');
          rosterRequests.delete(fingerprint);
          if(!current())return;
          rosterOpen.add(unit);historyOpen.add(unit);
          await loadAreas();
          listStatus.textContent=r.state==='synced'?'Equipe sincronizada com Programadas e Corretivas.':r.state==='conflict'?'Alteração recusada. Confira o motivo no histórico da área.':'Alteração registrada. Aguarde a confirmação da planilha e atualize a lista.';
        }catch(e){if(current()){status.textContent=e.message||'Não foi possível confirmar. Atualize e confira o histórico antes de tentar novamente.';if(e.status===409){await loadAreas();listStatus.textContent=e.message;}}}
        finally{areaRosterBusy=false;if(current())lockAreaControls(false);}
      };
      return scope;
    }
    async function loadAreas(){
      if(loading||!current())return;
      loading=true;lockAreaControls(true);listStatus.textContent='Consultando áreas…';
      try{
        const data=await weeklyRequest('GET',cloudAreaWeek());
        if(!current())return;
        if(data.member?.admin!==true||!Array.isArray(data.direct?.groups))throw Error('Áreas indisponíveis.');
        const direct=data.direct,live=Array.isArray(direct.area_rosters),groups=live?direct.area_rosters:direct.groups,units=[...new Set(groups.map(g=>g.unit).filter(Boolean))];
        list.replaceChildren();
        for(const unit of units){
          const pair=groups.filter(g=>g.unit===unit),planned=pair.find(g=>g.planned),corrective=pair.find(g=>!g.planned);
          const row=make('div');row.className='cloud-area-row';
          const names=[...new Set(pair.flatMap(activeNames))],editable=live&&!!planned&&!!corrective&&!pair.some(g=>g.read_only);
          row.append(make('strong',vistoriaCanonicalAreaName(unit)),make('small',names.length+' técnico(s) · '+(editable?'Programadas e Corretivas':'Somente consulta')));
          row.append(createRosterPanel(unit,pair,direct,editable));
          if(!['BV','DW'].includes(unit)&&editable){
            const remove=make('button','Excluir área');remove.type='button';remove.className='secondary';remove.style.cssText='color:#a32424;border:1px solid #d9a4a4;margin-top:6px';
            if((direct.rosterBusy||[]).includes(unit)){remove.dataset.unavailable='true';remove.disabled=true;}
            remove.onclick=()=>void removeArea(unit,remove);row.append(remove);
          }else if(['BV','DW'].includes(unit)){row.append(make('small','Área original protegida contra exclusão'));}
          list.append(row);
        }
        listStatus.textContent=units.length?units.length+' área(s) encontrada(s).':'Nenhuma área encontrada.';loaded=true;
      }catch(e){if(current()){list.replaceChildren();loaded=false;listStatus.textContent=e.message||'Não foi possível consultar as áreas.';}}
      finally{loading=false;if(current())lockAreaControls(archiving||areaCreating||areaRosterBusy);}
    }
    refresh.onclick=()=>{if(!areaBusy())void loadAreas();};
    panel.addEventListener('toggle',()=>{if(!current())return;areaPanelOpen=panel.open;if(panel.open&&!loaded)void loadAreas();});
    form.onsubmit=async e=>{e.preventDefault();if(!current()||areaCreating||archiving||areaRosterBusy||loading)return;if(navigator.onLine===false){resultStatus.textContent='Conecte à internet para cadastrar a área.';return;}const areaName=name.value.trim(),technicians=tech.value.split(/\n/).map(x=>x.trim()).filter(Boolean);if(!areaName||technicians.length<1||technicians.length>10){resultStatus.textContent='Informe o nome e de 1 a 10 técnicos.';return;}if(!window.confirm('Criar duas novas abas vazias para '+areaName+'?'))return;areaCreating=true;lockAreaControls(true);name.disabled=true;tech.disabled=true;resultStatus.textContent='Criando área…';try{const result=await weeklyRequest('POST',cloudAreaWeek(),{action:'area-create',name:areaName,technicians});if(!result.ok)throw Error('Criação não confirmada.');if(!current())return;name.value='';tech.value='';resultStatus.textContent=result.refreshed&&!result.read_only&&result.shared!==false?'Área criada e vinculada à semana.': 'Abas criadas. Atualize a lista e confira o vínculo antes de lançar horas.';await loadAreas();}catch(e){if(current())resultStatus.textContent=e.message||'Não foi possível cadastrar a área. Confira a lista antes de tentar novamente.';}finally{areaCreating=false;if(current()){lockAreaControls(false);name.disabled=false;tech.disabled=false;}}};
    if(!document.getElementById('cloud-area-css')){const style=make('style');style.id='cloud-area-css';style.textContent='#gdrive-panel .cloud-area-body{display:grid;gap:10px;padding:12px;min-width:0}#gdrive-panel .cloud-area-list{display:grid;gap:6px}#gdrive-panel .cloud-area-row{display:grid;gap:3px;padding:10px;border:1px solid #ddd7e7;border-radius:10px;overflow-wrap:anywhere}#gdrive-panel .cloud-area-row small{font-size:12px;opacity:.8}#gdrive-panel .cloud-area-body form{display:grid;gap:10px;min-width:0}#gdrive-panel .cloud-area-body label{display:grid;gap:5px;min-width:0;margin:0!important;font-size:13px}#gdrive-panel .cloud-area-body input,#gdrive-panel .cloud-area-body textarea{width:100%;min-width:0;max-width:100%;box-sizing:border-box;margin:0!important;padding:10px 12px;font:inherit}#gdrive-panel .cloud-area-body button{min-height:44px;width:100%}#gdrive-panel .cloud-area-body [role=status]{font-size:12px;overflow-wrap:anywhere;margin:0}#gdrive-panel .cloud-area-body [role=status]:empty{display:none}#gdrive-panel .cloud-area-roster{margin-top:6px;padding:8px;border:1px solid #ddd7e7;border-radius:8px}#gdrive-panel .cloud-area-roster summary{cursor:pointer;font-weight:700;padding:8px 2px}#gdrive-panel .cloud-area-names{padding-left:18px;margin:6px 0 10px}#gdrive-panel .cloud-area-fields{display:grid;gap:10px;border:0;padding:0;min-width:0;margin:8px 0}#gdrive-panel .cloud-area-fields label[hidden]{display:none!important}#gdrive-panel .cloud-area-fields select{width:100%;box-sizing:border-box;padding:10px;font:inherit;min-width:0}#gdrive-panel .cloud-area-history{display:grid;gap:4px;padding:8px 0;border-bottom:1px solid #ddd7e7}';document.head.append(style);}
    if(panel.open)void loadAreas();
  }
  let teamViewGeneration=0,adminPanelOpen=false;
  async function showTeam(){
    const generation=++teamViewGeneration;
    const target=$('gdrive-team-users'),status=$('gdrive-team-status');
    if(!target||!status)return;
    const metric=$('cloud-team-count');if(metric){metric.textContent='—';metric.dataset.state='unknown';}
    captureCloudReportDisclosures(target);const box=document.createElement('div');target.replaceChildren(box);
    try{
      const {member}=await teamRequest('POST',{action:'request'});
      if(generation!==teamViewGeneration)return;
      status.textContent=member?.status==='approved'?'Equipe conectada · '+(member.technician_name||member.email||'Conta Google aprovada'):member?.status==='blocked'?'Acesso à equipe bloqueado.':'Solicitação enviada. Aguarde aprovação.';
      if(member?.status!=='approved'){setTeamSyncStatus('');return;}
      createTeamSyncSummary(box,member.google_subject);
      attachTeamAvailability(box,member);
      try{await showReports(member,box,status)}catch(e){status.textContent=e.message;}
      if(member.role!=='admin')return;
      const adminPanel=document.createElement('details');adminPanel.className='cloud-disclosure cloud-admin-panel';const adminTitle=document.createElement('summary');adminTitle.textContent='Administração de usuários';adminPanel.append(adminTitle);adminPanel.open=adminPanelOpen;adminPanel.addEventListener('toggle',()=>{if(adminPanel.isConnected)adminPanelOpen=adminPanel.open});box.append(adminPanel);attachCloudAreaAdmin(box,member,generation);const authorize=document.createElement('button');authorize.type='button';authorize.textContent='Autorizar Google Drive da equipe';
      authorize.onclick=async()=>{try{const r=await fetch('/api/team-drive-authorize',{method:'POST',headers:{Authorization:'Bearer '+accessToken}});const d=await r.json();if(!r.ok)throw Error(d.error);location.assign(d.url)}catch(e){status.textContent=e.message}};
      const adminBody=document.createElement('div');adminBody.className='ua-body';adminPanel.append(adminBody);
      const adminIntro=document.createElement('div');adminIntro.className='ua-intro';const adminIntroTitle=document.createElement('strong');adminIntroTitle.textContent='Gerenciar equipe';const adminIntroText=document.createElement('p');adminIntroText.textContent='Cadastre técnicos, organize a liderança e controle o acesso.';adminIntro.append(adminIntroTitle,adminIntroText);adminBody.append(adminIntro);
      const adminMetrics=document.createElement('div');adminMetrics.className='ua-metrics';adminBody.append(adminMetrics);
      const integrations=document.createElement('details');integrations.className='cloud-disclosure ua-section';const integrationTitle=document.createElement('summary');integrationTitle.textContent='Conexões e permissões Google';integrations.append(integrationTitle);const integrationBody=document.createElement('div');integrationBody.className='ua-stack';integrations.append(integrationBody);integrationBody.append(authorize);
      const weeklyAccess=document.createElement('button');weeklyAccess.type='button';weeklyAccess.textContent='Autorizar / verificar planilha de apontamentos';integrationBody.append(weeklyAccess);
      const weeklyStatus=document.createElement('p');weeklyStatus.setAttribute('role','status');integrationBody.append(weeklyStatus);
      const checkWeekly=async()=>{const r=await fetch('/api/team-drive-authorize?weekly=1',{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+accessToken}});const d=await r.json();if(!r.ok)throw Error(d.error||'Verificação indisponível');return d;};
      weeklyAccess.onclick=async()=>{weeklyAccess.disabled=true;try{
        const d=await checkWeekly();weeklyStatus.textContent=d.detail;
        if(d.authorized)return;
        if(!d.picker){weeklyStatus.textContent+=' Google Picker ainda precisa ser configurado pela administração.';return;}
        if(!window.gapi){await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://apis.google.com/js/api.js';script.onload=resolve;script.onerror=()=>reject(Error('Google Picker indisponível'));document.head.append(script);});}
        await new Promise((resolve,reject)=>window.gapi.load('picker',{callback:resolve,onerror:()=>reject(Error('Google Picker indisponível')),timeout:10000,ontimeout:()=>reject(Error('Tempo limite do Google Picker'))}));
        const p=window.google.picker,view=new p.DocsView(p.ViewId.SPREADSHEETS).setMode(p.DocsViewMode.LIST);
        new p.PickerBuilder().addView(view).setOAuthToken(accessToken).setDeveloperKey(d.picker.developerKey).setAppId(d.picker.appId).setOrigin(location.origin).setTitle('Selecione Apontamento Semanal BV-27/26').setCallback(async response=>{
          if(response.action!==p.Action.PICKED)return;
          if(response.docs?.[0]?.id!==d.spreadsheetId){weeklyStatus.textContent='Selecione somente a planilha oficial de apontamentos.';return;}
          try{const result=await checkWeekly();weeklyStatus.textContent=result.detail;}catch(e){weeklyStatus.textContent=e.message;}
        }).build().setVisible(true);
      }catch(e){weeklyStatus.textContent=e.message;}finally{weeklyAccess.disabled=false;}};

      const addUser=document.createElement('button');addUser.type='button';addUser.className='ua-add';addUser.textContent='+ Adicionar usuário';addUser.setAttribute('aria-expanded','false');adminBody.append(addUser);
      const inviteForm=document.createElement('form');inviteForm.hidden=true;inviteForm.className='ua-invite';adminBody.append(inviteForm);const inviteHeading=document.createElement('strong');inviteHeading.textContent='Novo usuário';inviteForm.append(inviteHeading);
      const emailLabel=document.createElement('label');emailLabel.textContent='E-mail da conta Google';const emailInput=document.createElement('input');emailInput.type='email';emailInput.required=true;emailInput.maxLength=254;emailInput.autocomplete='off';emailInput.placeholder='tecnico@exemplo.com';emailLabel.append(emailInput);inviteForm.append(emailLabel);
      const rosterPanel=document.createElement('div');rosterPanel.className='ua-roster';const rosterStatus=document.createElement('p');rosterStatus.setAttribute('role','status');const rosterRefresh=document.createElement('button');rosterRefresh.type='button';rosterRefresh.className='secondary';rosterRefresh.textContent='Atualizar lista de técnicos';rosterPanel.append(rosterStatus,rosterRefresh);
      let rosterNames=[],rosterReady=false,rosterBusy=false,rosterSnapshot=null,areaWriteBusy=false;const rosterSelects=[],areaEditors=[];
      const rosterKey=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
      const rosterWeek=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));const d=new Date(p.year+'-'+p.month+'-'+p.day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);};
      function supportedRosterUnits(d){const g=d?.groups||[];return [...new Set(g.map(x=>x.unit))].filter(u=>[true,false].every(p=>g.some(x=>x.unit===u&&x.planned===p&&!x.read_only&&Array.isArray(x.techs)&&x.techs.length)));}
      function rosterGroups(d,unit){return [true,false].map(planned=>(d?.groups||[]).find(g=>g.unit===unit&&g.planned===planned&&!g.read_only));}
      function rosterNamesFor(g,name){if(!g)return [];const active=(g.techs||[]).filter(n=>n&&!n.startsWith('[INATIVO] '));const linked=window.VistoriaWeeklyCore?.directTechnician(name,active);const k=rosterKey(linked||name);return k?active.filter(n=>rosterKey(n)===k):[];}
      function rosterAreaState(d,unit,name){const pair=rosterGroups(d,unit),matches=pair.map(g=>rosterNamesFor(g,name));if(matches.some(a=>a.length>1))return 'ambiguous';return matches.every(a=>a.length===1)?'present':matches.some(a=>a.length===1)?'partial':'absent';}
      async function freshRoster(){const w=rosterWeek(),d=await weeklyRequest('GET',w);if(generation!==teamViewGeneration||!adminPanel.isConnected)throw Error('Cadastro atualizado. Abra novamente a administração.');if(d.member?.admin!==true||d.direct?.current_week!==w||!Array.isArray(d.direct?.groups))throw Error('Equipe do apontamento indisponível.');return {week:w,direct:d.direct};}
      function rosterEditor(container,getName,existing=false){
        const label=document.createElement('label');label.textContent=existing?'Alterar áreas de apontamento':'Incluir no apontamento de horas';const sel=document.createElement('select');sel.setAttribute('aria-label',label.textContent);label.append(sel);container.append(label);
        const desc=document.createElement('p');desc.className='ua-sub';container.append(desc);const refresh=document.createElement('button');refresh.type='button';refresh.className='secondary';refresh.textContent='Atualizar áreas disponíveis';refresh.onclick=()=>void loadRoster();container.append(refresh);
        let initialized=false;
        const paint=()=>{const units=supportedRosterUnits(rosterSnapshot?.direct),name=getName(),previous=sel.value;sel.replaceChildren(new Option(existing?'Manter áreas atuais':'Não cadastrar no apontamento',existing?'keep':'none'),...units.map(u=>new Option(vistoriaCanonicalAreaName(u),u)));if(units.length>1)sel.append(new Option(units.map(vistoriaCanonicalAreaName).join(' + '),units.join('|')));if(existing)sel.append(new Option('Retirar de todas as áreas','none'));if(initialized&&[...sel.options].some(o=>o.value===previous))sel.value=previous;else sel.value=existing?'keep':'none';initialized=true;
          const current=units.map(u=>({u,state:rosterAreaState(rosterSnapshot?.direct,u,name)})).filter(x=>x.state!=='absent');desc.textContent=existing?(!rosterSnapshot?'Áreas ainda não verificadas.':current.length?'Atual: '+current.map(x=>x.u+(x.state==='present'?'':' (revisar)')).join(' · '):'Sem vínculo localizado no apontamento.'):'Opcional. O cadastro de acesso funciona mesmo sem área de apontamento.';if(!units.length)desc.textContent+=' Nenhuma área de edição confirmada.';refresh.hidden=!!units.length;};
        areaEditors.push(paint);paint();return {sel,desc,paint};
      }
      async function changeRosterAreas(name,desired,removeOthers,progress){
        if(areaWriteBusy)throw Error('Outra alteração de equipe está em andamento.');areaWriteBusy=true;const results=[];
        try{let snap=await freshRoster();const units=supportedRosterUnits(snap.direct);if(desired.some(u=>!units.includes(u))||removeOthers&&!units.length)throw Error('Área de apontamento indisponível.');
          const changes=[...desired.map(unit=>({unit,operation:'add'})),...(removeOthers?units.filter(unit=>!desired.includes(unit)).map(unit=>({unit,operation:'remove'})):[])];
          for(const {unit,operation} of changes){
            snap=await freshRoster();if(!supportedRosterUnits(snap.direct).includes(unit))throw Error(unit+': área indisponível.');
            const pair=rosterGroups(snap.direct,unit),matches=pair.map(g=>rosterNamesFor(g,name));if(matches.some(a=>a.length>1))throw Error(unit+': nome ambíguo. Revise o cadastro antes de alterar.');
            const index=operation==='add'?matches.findIndex(a=>!a.length):matches.findIndex(a=>a.length);if(index<0){results.push(unit+': '+(operation==='add'?'já cadastrado':'sem vínculo'));continue;}
            if(snap.direct.rosterBusy?.includes(unit))throw Error(unit+': há uma alteração de equipe em andamento.');
            const g=pair[index],old=matches[index][0]||'',other=matches[1-index][0]||'',newName=other||name;
            if(operation==='add'&&!/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,79}$/u.test(newName))throw Error('O nome usado na planilha deve ter até 80 caracteres e conter letras, espaços, ponto, apóstrofo ou hífen.');
            if(operation==='remove'&&!confirm('Retirar '+name+' do apontamento '+unit+'? A retirada somente será permitida se não houver horários nem histórico na semana atual.')){results.push(unit+': retirada cancelada');continue;}
            if(operation==='remove'&&matches.some((a,i)=>a.length&&a[0]!==old&&rosterKey(a[0])!==rosterKey(old)))throw Error(unit+': nomes diferentes nas abas; revise a equipe.');
            progress.textContent='Sincronizando '+unit+'… '+results.join(' · ');
            const request={action:'roster-change',id:crypto.randomUUID(),unit,planned:g.planned,operation:operation==='remove'?'remove-empty':operation,old_name:operation==='remove'?old:'',new_name:operation==='add'?newName:'',expected_techs:g.techs};
            const result=await weeklyRequest('POST',snap.week,request);
            if(result.state!=='synced')throw Error(unit+': '+(result.state==='pending'?'solicitação registrada; aguarde confirmação em Envios':'alteração não confirmada; revise os envios')+'. Nenhuma próxima área foi alterada.');
            results.push(unit+': '+(operation==='add'?'incluído':'retirado'));
          }
          return results;
        }catch(e){throw Error((results.length?results.join(' · ')+'. ':'')+(e.message||'Não foi possível sincronizar as áreas.'));
        }finally{areaWriteBusy=false;}
      }
      const manualRosterValue='__NEW_TECHNICIAN__';
      function populateRoster(select,existing=''){const previous=select.value||existing,manual=select.dataset.allowManual==='1';select.replaceChildren(new Option(rosterReady?'Selecione o técnico':manual?'Selecione ou cadastre um técnico':'Carregue a equipe do apontamento',''));for(const n of rosterNames)select.append(new Option(n,n));if(manual)select.append(new Option('+ Cadastrar novo técnico',manualRosterValue));if(previous&&previous!==manualRosterValue&&!rosterNames.includes(previous)){const o=new Option(previous+' · cadastro atual (fora da lista)',previous);o.disabled=true;select.append(o);}if(previous)select.value=previous;select.disabled=!rosterReady&&!manual;if(manual)select.dispatchEvent(new Event('change'));}
      function registerRosterSelect(select,existing=''){rosterSelects.push({select,existing});populateRoster(select,existing);}
      async function loadRoster(){if(rosterBusy)return;rosterBusy=true;rosterRefresh.disabled=true;rosterStatus.textContent='Consultando técnicos ativos na planilha…';const token=accessToken;try{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));const now=p.year+'-'+p.month+'-'+p.day;const date=new Date(now+'T12:00:00Z');date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);const w=date.toISOString().slice(0,10),data=await weeklyRequest('GET',w);if(token!==accessToken||generation!==teamViewGeneration)throw Error('Conta alterada');if(data.direct?.current_week!==w||!Array.isArray(data.direct?.groups))throw Error('Equipe da semana ainda não confirmada.');rosterSnapshot=data;const groups=data.direct.groups;rosterNames=[...new Set(groups.flatMap(g=>(g.techs||[]).filter(n=>typeof n==='string'&&n.trim()&&!n.startsWith('[INATIVO] '))))].sort((a,b)=>a.localeCompare(b,'pt-BR'));rosterReady=rosterNames.length>0;rosterStatus.textContent=rosterReady?rosterNames.length+' técnicos disponíveis no apontamento.':'Nenhum técnico ativo localizado.';}catch(e){rosterReady=false;rosterSnapshot=null;rosterStatus.textContent='Não foi possível confirmar a equipe: '+e.message;}finally{rosterBusy=false;rosterRefresh.disabled=false;for(const {select,existing} of rosterSelects)populateRoster(select,existing);for(const paint of areaEditors)paint();}}
      rosterRefresh.onclick=()=>void loadRoster();
      const nameLabel=document.createElement('label');nameLabel.textContent='Técnico';const nameInput=document.createElement('select');nameInput.required=true;nameInput.dataset.allowManual='1';nameLabel.append(nameInput);inviteForm.append(nameLabel);
      const manualNameLabel=document.createElement('label');manualNameLabel.textContent='Nome completo do novo técnico';manualNameLabel.hidden=true;const manualName=document.createElement('input');manualName.type='text';manualName.minLength=3;manualName.maxLength=100;manualName.placeholder='Digite o nome do técnico';manualName.autocomplete='off';manualNameLabel.append(manualName);inviteForm.append(manualNameLabel);
      const manualHint=document.createElement('p');manualHint.className='muted';manualHint.textContent='Escolha abaixo se o novo técnico também deve entrar na planilha de horas.';manualHint.hidden=true;inviteForm.append(manualHint);
      nameInput.addEventListener('change',()=>{const manual=nameInput.value===manualRosterValue;manualNameLabel.hidden=!manual;manualHint.hidden=!manual;manualName.disabled=!manual;manualName.required=manual;});registerRosterSelect(nameInput);
      const inviteProfileBox=document.createElement('details');inviteProfileBox.className='ua-member-edit';const inviteProfileTitle=document.createElement('summary');inviteProfileTitle.textContent='Função e notificações (opcional)';inviteProfileBox.append(inviteProfileTitle);const inviteProfileBody=document.createElement('div');inviteProfileBox.append(inviteProfileBody);inviteForm.append(inviteProfileBox);
      const inviteAreas=rosterEditor(inviteForm,()=>nameInput.value===manualRosterValue?manualName.value:nameInput.value);nameInput.addEventListener('change',inviteAreas.paint);manualName.addEventListener('change',inviteAreas.paint);
      const hint=document.createElement('p');hint.textContent='O acesso será liberado quando o técnico entrar com exatamente esta conta Google verificada.';inviteForm.append(hint);
      const inviteSubmit=document.createElement('button');inviteSubmit.type='submit';inviteSubmit.textContent='Autorizar usuário';const inviteActions=document.createElement('div');inviteActions.className='ua-actions';const cancelInvite=document.createElement('button');cancelInvite.type='button';cancelInvite.className='secondary';cancelInvite.textContent='Cancelar';inviteActions.append(cancelInvite,inviteSubmit);inviteForm.append(inviteActions);
      const inviteStatus=document.createElement('p');inviteStatus.setAttribute('role','status');inviteForm.append(inviteStatus);
      function toggleInvite(open){inviteForm.hidden=!open;addUser.setAttribute('aria-expanded',String(open));addUser.textContent=open?'− Fechar cadastro':'+ Adicionar usuário';if(open){emailInput.focus();if(!rosterReady)void loadRoster();}else addUser.focus();}addUser.onclick=()=>toggleInvite(inviteForm.hidden);cancelInvite.onclick=()=>toggleInvite(false);
      inviteForm.onsubmit=async e=>{e.preventDefault();if(inviteSubmit.disabled)return;inviteSubmit.disabled=true;cancelInvite.disabled=true;addUser.disabled=true;try{const manual=nameInput.value===manualRosterValue;const normalizeName=v=>String(v||'').normalize('NFC').trim().replace(/\s+/g,' ');const nameKey=v=>normalizeName(v).toLocaleLowerCase('pt-BR');let name=normalizeName(manual?manualName.value:nameInput.value);if(!manual&&(!rosterReady||!rosterNames.includes(nameInput.value)))throw Error('Selecione um técnico da planilha ou cadastre um novo.');if(name.length<3||name.length>100||/[\x00-\x1f<>]/.test(name))throw Error('Informe um nome válido.');const match=rosterReady&&rosterNames.find(n=>nameKey(n)===nameKey(name));if(match)name=match;if(members.some(v=>v.status==='approved'&&nameKey(v.technician_name)===nameKey(name))||invites.some(v=>nameKey(v.technician_name)===nameKey(name)))throw Error('Este técnico já possui outra conta ou autorização.');const desired=inviteAreas.sel.value==='none'?[]:inviteAreas.sel.value.split('|');if(desired.length&&(!/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,79}$/u.test(name)||desired.some(u=>!supportedRosterUnits(rosterSnapshot?.direct).includes(u))))throw Error('Confira o nome e as áreas selecionadas.');
        if(desired.length&&!confirm('Autorizar '+name+' e incluir no apontamento '+desired.join(' + ')+'?'))return;
        const chosenProfile=inviteProfileBox.open?inviteProfile.value():null;await teamRequest('POST',{action:'invite',email:emailInput.value,name});let result='Usuário pré-autorizado. Basta entrar com a conta Google cadastrada.';
        if(chosenProfile){try{await teamRequest('POST',{action:'set-professional-profile',email:emailInput.value,profile:chosenProfile});result+=' Função profissional salva.';}catch(err){result+=' Perfil não salvo: '+err.message+'. Configure no cartão do usuário.';}}
        if(desired.length){try{const done=await changeRosterAreas(name,desired,false,inviteStatus);result+=' '+done.join(' · ');}catch(err){result+=' Cadastro de acesso salvo; apontamento: '+err.message+' Use Alterar áreas no cartão do usuário para concluir.';}}
        adminPanelOpen=true;await showTeam();status.textContent=result;}catch(err){inviteStatus.textContent=err.message}finally{inviteSubmit.disabled=false;cancelInvite.disabled=false;addUser.disabled=false}};
      const healthPanel=document.createElement('details');healthPanel.className='cloud-disclosure ua-section';const healthTitle=document.createElement('summary');healthTitle.textContent='Sincronização por técnico';healthPanel.append(healthTitle);const healthBody=document.createElement('div');healthPanel.append(healthBody);adminBody.append(healthPanel);
      healthPanel.addEventListener('toggle',async()=>{if(!healthPanel.open)return;healthBody.textContent='Consultando…';try{const response=await fetch('/api/team?health=1',{cache:'no-store',headers:{Authorization:'Bearer '+accessToken}});const result=await response.json();if(!response.ok)throw Error(result.error||'Consulta indisponível');healthBody.replaceChildren();for(const m of result.members){const row=document.createElement('p');row.textContent=m.name+' — '+(!m.devices.length?'Sem diagnóstico recebido':m.devices.map(d=>new Date(d.checked_at).toLocaleString('pt-BR')+' · '+d.pending+' pendências, '+d.failures+' falhas, '+d.conflicts+' conflitos, '+d.missing+' não recebidas'+(Date.now()-Date.parse(d.checked_at)>300000?' (último diagnóstico antigo)':'')).join(' | '));healthBody.append(row);}}catch(e){healthBody.textContent=e.message;}});
      const {members,invites=[],leaders=[],leaders_available=false,profile_areas=['BV','DW'],weekly_areas=['BV','DW']}=await teamRequest('GET',null,true);
      const leaderPanel=document.createElement('details');leaderPanel.className='cloud-disclosure ua-section cloud-leader-panel';leaderPanel.open=false;const leaderTitle=document.createElement('summary');leaderTitle.textContent='Configuração da equipe · Líder';leaderPanel.append(leaderTitle);adminBody.insertBefore(leaderPanel,healthPanel);
      const leaderForm=document.createElement('form');leaderForm.className='cloud-leader-form';leaderPanel.append(leaderForm);
      if(!document.getElementById('cloud-leader-layout-css')){const style=document.createElement('style');style.id='cloud-leader-layout-css';style.textContent='#gdrive-panel .cloud-leader-panel{padding:0!important;min-width:0;overflow:hidden}#gdrive-panel .cloud-leader-form{display:grid!important;grid-template-columns:minmax(0,1fr);gap:12px;padding:14px;margin:0;min-width:0;box-sizing:border-box}#gdrive-panel .cloud-leader-form .leader-field{display:grid!important;grid-template-columns:minmax(0,1fr);gap:5px;min-width:0;margin:0!important;font-size:13px;line-height:1.35}#gdrive-panel .cloud-leader-form select{width:100%!important;min-width:0!important;max-width:100%;min-height:46px;margin:0!important;font-size:15px;box-sizing:border-box;padding:10px 12px}#gdrive-panel .leader-notices{display:grid;gap:0;border:1px solid #ddd7e7;border-radius:10px;overflow:hidden;min-width:0}#gdrive-panel .leader-notices-title{font-size:13px;font-weight:700;margin:0 0 6px}#gdrive-panel .cloud-leader-form .leader-notice{display:grid!important;grid-template-columns:minmax(0,1fr) 22px!important;align-items:center;gap:12px!important;padding:10px 12px;margin:0!important;min-width:0;cursor:pointer;font-size:13px;line-height:1.35;box-sizing:border-box}#gdrive-panel .leader-notice+.leader-notice{border-top:1px solid #e5e0ec}#gdrive-panel .leader-notice input[type=checkbox]{appearance:auto!important;-webkit-appearance:checkbox!important;grid-column:2;grid-row:1;width:18px!important;height:18px!important;min-width:18px!important;max-width:18px!important;min-height:18px!important;padding:0!important;margin:0!important;justify-self:center;accent-color:#351463;box-shadow:none!important;pointer-events:auto!important;position:static!important;opacity:1!important;cursor:pointer;touch-action:manipulation}#gdrive-panel .leader-notice-text{grid-column:1;grid-row:1;min-width:0;overflow-wrap:anywhere}#gdrive-panel .leader-notice-text strong{display:block;font-weight:600}#gdrive-panel .leader-notice-text small{display:block;font-size:11px;font-weight:400;opacity:.8;margin-top:2px}#gdrive-panel .leader-notice.is-disabled{opacity:.65;cursor:default}#gdrive-panel .cloud-leader-form .leader-hint{font-size:12px;line-height:1.4;margin:0!important}#gdrive-panel .cloud-leader-form .leader-save{width:100%;min-height:44px;margin:0!important}#gdrive-panel .cloud-leader-form .leader-status{font-size:12px;margin:0!important;overflow-wrap:anywhere}#gdrive-panel .leader-status:empty{display:none}';document.head.append(style);}
      const leaderField=(title,el)=>{const label=document.createElement('label');label.className='leader-field';label.textContent=title;label.append(el);leaderForm.append(label);return el;};
      const leaderArea=leaderField('Área de responsabilidade',document.createElement('select'));leaderArea.append(new Option('Todas as áreas · padrão','ALL'),...weekly_areas.map(u=>new Option(u,u)));
      const leaderCurrent=document.createElement('div');leaderCurrent.className='leader-current';leaderCurrent.style.cssText='display:grid;gap:8px;padding:10px 12px;border:1px solid #ddd7e7;border-radius:10px;min-width:0';const leaderCurrentName=document.createElement('strong');leaderCurrentName.style.cssText='font-size:14px;overflow-wrap:anywhere';const leaderCurrentActions=document.createElement('div');leaderCurrentActions.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px';const changeLeader=document.createElement('button');changeLeader.type='button';changeLeader.className='secondary';changeLeader.textContent='Alterar líder';const removeLeader=document.createElement('button');removeLeader.type='button';removeLeader.className='secondary';removeLeader.textContent='Remover líder';for(const b of [changeLeader,removeLeader])b.style.cssText='width:100%;min-height:44px;margin:0;padding:8px;font-size:13px;white-space:normal';leaderCurrentActions.append(changeLeader,removeLeader);leaderCurrent.append(leaderCurrentName,leaderCurrentActions);leaderForm.append(leaderCurrent);
      const leaderSelect=leaderField('Selecionar líder da equipe',document.createElement('select'));
      const leaderOptions=members.filter(m=>m.status==='approved'&&m.technician_name).sort((a,b)=>a.technician_name.localeCompare(b.technician_name,'pt-BR'));
      leaderSelect.append(new Option('Sem líder designado',''),...leaderOptions.map(m=>new Option(m.technician_name,m.google_subject)));
      const notices=document.createElement('div');const noticesTitle=document.createElement('p');noticesTitle.className='leader-notices-title';noticesTitle.textContent='Notificações do líder';notices.append(noticesTitle);const noticeList=document.createElement('div');noticeList.className='leader-notices';notices.append(noticeList);leaderForm.append(notices);
      const checks={};for(const [k,label] of [['pending_enabled','Vistorias e relatórios pendentes'],['daily_enabled','Resumo diário da equipe'],['critical_enabled','Pendências críticas']]){const el=document.createElement('input');el.type='checkbox';checks[k]=el;const l=document.createElement('label');l.className='leader-notice';el.id='cloud-leader-'+k;l.htmlFor=el.id;const span=document.createElement('span');span.className='leader-notice-text';const title=document.createElement('strong');title.textContent=label;span.append(title);if(k!=='pending_enabled'){const small=document.createElement('small');small.textContent=k==='daily_enabled'?'Dias úteis, a partir das 16h · horário de Brasília':'Pontos críticos em aberto · durante o expediente';span.append(small);}l.append(span,el);noticeList.append(l);}
      const leaderHint=document.createElement('p');leaderHint.className='muted leader-hint';leaderForm.append(leaderHint);
      const leaderSave=document.createElement('button');leaderSave.type='submit';leaderSave.className='leader-save';leaderSave.textContent='Salvar configuração';leaderForm.append(leaderSave);const leaderStatus=document.createElement('p');leaderStatus.className='leader-status';leaderStatus.setAttribute('role','status');leaderForm.append(leaderStatus);
      const getLeaderConfig=()=>leaders.find(x=>x.area===leaderArea.value);
      const effectiveLeader=()=>getLeaderConfig()||(leaderArea.value==='ALL'?undefined:leaders.find(x=>x.area==='ALL'));
      const leaderName=id=>leaderOptions.find(x=>x.google_subject===id)?.technician_name||'Líder não aprovado ou sem cadastro';
      function paintLeader(){const cfg=getLeaderConfig(),effective=effectiveLeader();const inherited=!cfg&&!!effective;leaderCurrentName.textContent=effective?.leader_subject?'Líder atual: '+leaderName(effective.leader_subject)+(inherited?' · padrão geral':''):'Nenhum líder designado';changeLeader.textContent=effective?.leader_subject?'Alterar líder':'Designar líder';changeLeader.disabled=!leaders_available;removeLeader.disabled=!leaders_available||!effective?.leader_subject;leaderSelect.value=leaderOptions.some(x=>x.google_subject===effective?.leader_subject)?effective.leader_subject:'';for(const [k,el] of Object.entries(checks))el.checked=effective?.[k]??(k==='pending_enabled');leaderHint.textContent=leaderArea.value==='ALL'?'Padrão utilizado nas áreas sem configuração específica.':'A configuração desta área prevalece sobre o padrão geral.';leaderStatus.textContent=!leaders_available?'Configuração indisponível. Atualize a equipe.':cfg?.leader_subject&&!leaderSelect.value?'O líder anterior não está mais aprovado. Selecione outro.':'';leaderSelect.disabled=!leaders_available;leaderSave.disabled=!leaders_available;for(const el of Object.values(checks))el.disabled=!leaders_available;}
      changeLeader.onclick=()=>{leaderSelect.focus();if(typeof leaderSelect.showPicker==='function')try{leaderSelect.showPicker();}catch{}};
      removeLeader.onclick=()=>{leaderSelect.value='';leaderForm.requestSubmit();};
      leaderArea.onchange=paintLeader;paintLeader();
      leaderForm.onsubmit=async e=>{e.preventDefault();if(!leaders_available||generation!==teamViewGeneration)return;const payload={action:'set-team-leader',area:leaderArea.value,leader_subject:leaderSelect.value,...Object.fromEntries(Object.entries(checks).map(([k,el])=>[k,el.checked]))};const current=effectiveLeader()?.leader_subject||'';const next=payload.leader_subject;if(current!==next){const areaLabel=leaderArea.options[leaderArea.selectedIndex].text;const question=next?'Confirmar '+(current?'a troca de '+leaderName(current)+' por ':'a designação de ')+leaderName(next)+' em '+areaLabel+'?':'Remover '+leaderName(current)+' da liderança de '+areaLabel+'?';if(!confirm(question)){paintLeader();return;}}leaderSave.disabled=true;leaderArea.disabled=true;leaderSelect.disabled=true;changeLeader.disabled=true;removeLeader.disabled=true;for(const el of Object.values(checks))el.disabled=true;try{await teamRequest('POST',payload);const i=leaders.findIndex(x=>x.area===payload.area);if(i>=0)leaders[i]={...payload};else leaders.push({...payload});paintLeader();leaderStatus.textContent=current!==next?(next?'Líder atualizado na nuvem.':'Líder removido da área. Nenhuma conta foi excluída.'):'Configuração salva na nuvem.';}catch(err){leaderStatus.textContent=err.message;}finally{leaderArea.disabled=false;leaderSelect.disabled=false;leaderSave.disabled=false;changeLeader.disabled=false;removeLeader.disabled=!effectiveLeader()?.leader_subject;for(const el of Object.values(checks))el.disabled=!leaders_available;}};
      const listPanel=document.createElement('details');listPanel.className='cloud-disclosure ua-section';listPanel.open=true;const listTitle=document.createElement('summary');listTitle.textContent='Usuários cadastrados · '+(members.length+invites.length);listPanel.append(listTitle);const listBody=document.createElement('div');listBody.className='ua-stack';listPanel.append(listBody);listBody.append(rosterPanel);
      const metrics=[['Aprovados',members.filter(m=>m.status==='approved').length],['Aguardando',members.filter(m=>m.status==='pending').length+invites.length],['Bloqueados',members.filter(m=>m.status==='blocked').length]];
      const filterBox=document.createElement('div');filterBox.className='ua-filters';const searchLabel=document.createElement('label');searchLabel.textContent='Buscar usuário';const userSearch=document.createElement('input');userSearch.type='search';userSearch.placeholder='Nome ou e-mail';searchLabel.append(userSearch);const stateLabel=document.createElement('label');stateLabel.textContent='Situação';const userState=document.createElement('select');userState.append(new Option('Todos os usuários','all'),new Option('Aprovados','approved'),new Option('Aguardando acesso','waiting'),new Option('Bloqueados','blocked'));stateLabel.append(userState);filterBox.append(searchLabel,stateLabel);listBody.append(filterBox);const memberList=document.createElement('div');memberList.className='ua-member-list';listBody.append(memberList);const noUsers=document.createElement('p');noUsers.className='ua-sub';noUsers.hidden=true;noUsers.textContent='Nenhum usuário encontrado.';listBody.append(noUsers);
      const entries=[];const fold=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');function filterUsers(){const q=fold(userSearch.value).trim(),state=userState.value;let count=0;for(const item of entries){const ok=(!q||item.search.includes(q))&&(state==='all'||state===item.state||(state==='waiting'&&['pending','invited'].includes(item.state)));item.row.hidden=!ok;if(ok)count++;}noUsers.hidden=!!count;}
      userSearch.oninput=filterUsers;userState.onchange=filterUsers;
      for(const [label,count] of metrics){const el=document.createElement('button');el.type='button';el.className='secondary ua-metric';const n=document.createElement('strong');n.textContent=count;const t=document.createElement('small');t.textContent=label;el.append(n,t);el.onclick=()=>{userState.value=label==='Aprovados'?'approved':label==='Bloqueados'?'blocked':'waiting';listPanel.open=true;filterUsers();listPanel.scrollIntoView({block:'nearest'});};adminMetrics.append(el);}
      function userCard(name,email,state,role){const row=document.createElement('div');row.className='ua-member';const head=document.createElement('div');head.className='ua-member-head';const identity=document.createElement('div');identity.className='ua-identity';const title=document.createElement('strong');title.textContent=name||'Nome não registrado';const sub=document.createElement('small');sub.textContent=email||'';identity.append(title,sub);if(role==='admin'){const roleLabel=document.createElement('small');roleLabel.textContent='Administrador';identity.append(roleLabel);}const badge=document.createElement('span');badge.className='ua-state';badge.dataset.state=state;badge.textContent=({approved:'Aprovado',pending:'Pendente',blocked:'Bloqueado',invited:'Pré-autorizado'})[state]||state;head.append(identity,badge);row.append(head);entries.push({row,state,search:fold((name||'')+' '+(email||''))});return row;}
      adminBody.insertBefore(listPanel,leaderPanel);adminBody.append(integrations);
      const profileJobs={technician:'Técnico',leader:'Líder',inspector:'Inspetor',engineering:'Engenheiro',coordination:'Coordenador'};
      const profileNotices={critical:'Anomalias críticas',daily:'Resumo diário',pending:'Pendências',conflict:'Conflitos',correction:'Correções',sync:'Sincronização',not_executed:'OS não executadas',anomaly:'Anomalias',recurrence:'Reincidências',evidence:'Evidências'};
      const profileDefaults={technician:['pending','conflict','correction','sync'],leader:['pending','conflict','sync','daily','critical','not_executed'],inspector:['pending','critical','evidence','not_executed','correction'],engineering:['anomaly','recurrence','critical','correction'],coordination:Object.keys(profileNotices)};
      function professionalEditor(container,initial){
        const field=document.createElement('label');field.textContent='Função profissional';const job=document.createElement('select');job.append(...Object.entries(profileJobs).map(([k,v])=>new Option(v,k)));job.value=Object.hasOwn(profileJobs,initial?.job)?initial.job:'technician';field.append(job);container.append(field);
        const scope=document.createElement('div');const scopeTitle=document.createElement('strong');scopeTitle.textContent='Áreas de responsabilidade';scope.append(scopeTitle);container.append(scope);
        const areaKey=v=>String(v||'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');const catalog=new Map();
        for(const name of profile_areas)if(areaKey(name))catalog.set(areaKey(name),name);
        for(const name of initial?.areas||[])if(areaKey(name)&&!catalog.has(areaKey(name)))catalog.set(areaKey(name),name+' (vínculo anterior)');
        const chosen=new Set((initial?.areas||[]).map(areaKey)),areaInputs=[];
        for(const [key,name] of [...catalog.entries()].sort((a,b)=>a[1].localeCompare(b[1],'pt-BR'))){const row=document.createElement('label');row.style.cssText='display:flex!important;align-items:center;justify-content:space-between;padding:8px;gap:8px';const title=document.createElement('span');title.textContent=name;const input=document.createElement('input');input.type='checkbox';input.checked=chosen.has(key);input.style.cssText='appearance:auto!important;width:20px!important;height:20px!important;min-height:20px!important;padding:0!important;flex:none;accent-color:#351463';input.onchange=()=>{if(input.checked)chosen.add(key);else chosen.delete(key);};areaInputs.push(input);row.append(title,input);scope.append(row);}
        
        const note=document.createElement('p');note.className='ua-sub';container.append(note);
        const checks=document.createElement('div');checks.className='leader-notices';container.append(checks);
        const inputs={};for(const [k,label] of Object.entries(profileNotices)){
          const row=document.createElement('label');row.className='leader-notice';row.style.cssText='display:flex!important;align-items:center;justify-content:space-between;gap:8px;padding:8px';const title=document.createElement('span');title.textContent=label+(['critical','daily'].includes(k)?'':' · central');const input=document.createElement('input');input.type='checkbox';input.style.cssText='appearance:auto!important;width:20px!important;height:20px!important;min-height:20px!important;padding:0!important;flex:none;accent-color:#351463';inputs[k]=input;row.append(title,input);checks.append(row);
        }
        function paint(reset=false){const global=job.value==='coordination';scope.hidden=global;for(const input of areaInputs)input.disabled=global;note.textContent=global?'Todas as áreas atuais e futuras. Todas as notificações especiais selecionadas.':'Selecione uma ou mais áreas. A função não altera a planilha nem a permissão administrativa.';for(const [k,input] of Object.entries(inputs)){if(reset)input.checked=global||profileDefaults[job.value].includes(k);input.disabled=global;}}
        paint(true);if(initial?.notices&&job.value!=='coordination')for(const [k,input] of Object.entries(inputs))if(typeof initial.notices[k]==='boolean')input.checked=initial.notices[k];
        job.onchange=()=>paint(true);const state=document.createElement('p');state.className='ua-sub';state.textContent='Alertas críticos e resumo diário das áreas de apontamento por perfil; pendências, anomalias, correções, evidências e reincidências na central de alertas atuais. OS não executadas, sincronização e conflitos também aparecem na central quando a fonte está confirmada. As categorias da central não são enviadas por push automaticamente.';container.append(state);
        return {value:()=>{const global=job.value==='coordination';const areas=global?[]:[...chosen];if(!global&&!areas.length)throw Error('Informe pelo menos uma área de responsabilidade.');return {job:job.value,all_areas:global,areas,notices:Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.checked]))};}};
      }
      function attachProfessionalEditor(row,m,invited=false){
        const roleLabel=document.createElement('p');roleLabel.className='ua-sub';const paintRole=()=>{const p=m.professional_profile;roleLabel.textContent=p?(profileJobs[p.job]||'Função')+' · '+(p.job==='coordination'?'Todas as áreas':(p.areas||[]).join(', ').toLocaleUpperCase('pt-BR')):'Função não configurada';};paintRole();row.append(roleLabel);
        const edit=document.createElement('details');edit.className='ua-member-edit';const title=document.createElement('summary');title.textContent='Função e notificações · '+(profileJobs[m.professional_profile?.job]||'Não configurado');edit.append(title);
        const body=document.createElement('div');edit.append(body);const editor=professionalEditor(body,m.professional_profile);const save=document.createElement('button');save.type='button';save.textContent='Salvar função e notificações';const note=document.createElement('p');note.setAttribute('role','status');body.append(save,note);
        const saved=document.createElement('p');saved.className='ua-sub';saved.setAttribute('role','status');saved.setAttribute('aria-live','polite');saved.style.cssText='color:#267347;font-weight:600;margin:6px 0';saved.hidden=true;row.append(saved);
        edit.addEventListener('toggle',()=>{if(edit.open)saved.hidden=true;});
        save.onclick=async()=>{
          if(save.disabled||generation!==teamViewGeneration||!adminPanel.isConnected)return;
          if(navigator.onLine===false){note.textContent='Conecte à internet para salvar a função.';return;}
          const current=()=>generation===teamViewGeneration&&adminPanel.isConnected&&edit.isConnected;
          const original=save.textContent;save.disabled=true;save.textContent='Salvando…';note.textContent='';saved.hidden=true;
          try{
            const profile=editor.value();
            const result=await teamRequest('POST',{action:'set-professional-profile',...(invited?{email:m.email}:{subject:m.google_subject}),profile});
            if(!current())return;
            if(result?.ok!==true||!result.profile||!Object.hasOwn(profileJobs,result.profile.job))throw Error('Salvamento não confirmado. Atualize a lista e tente novamente.');
            m.professional_profile=result.profile;paintRole();title.textContent='Função e notificações · '+profileJobs[result.profile.job];
            edit.open=false;saved.textContent='✓ Função e notificações salvas.';saved.hidden=false;
          }catch(e){if(current()){note.textContent=e.message||'Não foi possível salvar a configuração.';edit.open=true;}}
          finally{save.disabled=false;save.textContent=original;}
        };row.append(edit);
      }
      function attachAreaEditor(row,name){const edit=document.createElement('details');edit.className='ua-member-edit';const title=document.createElement('summary');title.textContent='Alterar áreas de apontamento';edit.append(title);const body=document.createElement('div');edit.append(body);const editor=rosterEditor(body,()=>name,true);const save=document.createElement('button');save.type='button';save.textContent='Salvar áreas';const note=document.createElement('p');note.setAttribute('role','status');body.append(save,note);save.onclick=async()=>{if(editor.sel.value==='keep')return;if(!name){note.textContent='Cadastre o nome do técnico primeiro.';return;}const target=editor.sel.value==='none'?[]:editor.sel.value.split('|');save.disabled=true;editor.sel.disabled=true;try{const results=await changeRosterAreas(name,target,true,note);note.textContent=results.join(' · ')||'Nenhuma alteração necessária.';await loadRoster();editor.sel.value='keep';}catch(e){note.textContent=e.message;await loadRoster();}finally{save.disabled=false;editor.sel.disabled=false;}};row.append(edit);}
      async function renameRosterName(oldName,newName,progress){
        if(!oldName)return [];
        if(areaWriteBusy)throw Error('Outra alteração de equipe está em andamento.');areaWriteBusy=true;const done=[];
        try{let snap=await freshRoster();const units=supportedRosterUnits(snap.direct);if(!units.length)throw Error('Não foi possível conferir as áreas de apontamento.');
          for(const unit of units){
            snap=await freshRoster();const pair=rosterGroups(snap.direct,unit),matches=pair.map(g=>rosterNamesFor(g,oldName));
            if(matches.some(x=>x.length>1))throw Error(unit+': nome ambíguo na planilha.');
            const index=matches.findIndex(x=>x.length&&x[0]!==newName);if(index<0)continue;
            if(!/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,79}$/u.test(newName))throw Error('Nome para apontamento inválido (até 80 caracteres).');
            const g=pair[index],old=matches[index][0];if(snap.direct.rosterBusy?.includes(unit))throw Error(unit+': alteração de equipe em andamento.');
            progress.textContent='Atualizando nome em '+unit+'…';
            const result=await weeklyRequest('POST',snap.week,{action:'roster-change',id:crypto.randomUUID(),unit,planned:g.planned,operation:'rename',old_name:old,new_name:newName,expected_techs:g.techs});
            if(result.state!=='synced')throw Error(unit+': '+(result.state==='pending'?'renomeação registrada; confira Envios antes de salvar o nome da conta':'renomeação não confirmada. Confira Envios.'));
            done.push(unit);
          }
          return done;
        }catch(e){throw Error((done.length?'Planilha atualizada em '+done.join(', ')+'. ':'')+e.message);}finally{areaWriteBusy=false;}
      }
      function attachInviteEmailEditor(row,inv){
        const edit=document.createElement('details');edit.className='ua-member-edit';
        const title=document.createElement('summary');title.textContent='Editar e-mail';
        const body=document.createElement('div'),label=document.createElement('label'),input=document.createElement('input');
        label.textContent='E-mail da conta Google';input.type='email';input.value=inv.email||'';input.maxLength=254;input.autocomplete='off';input.autocapitalize='none';input.required=true;label.append(input);
        const help=document.createElement('p');help.className='ua-sub';help.textContent='Corrija o e-mail antes do primeiro acesso. Nome, função, áreas e apontamentos permanecem. O e-mail antigo deixa de ter autorização.';
        const save=document.createElement('button');save.type='button';save.textContent='Salvar e-mail';
        const note=document.createElement('p');note.setAttribute('role','status');body.append(label,help,save,note);edit.append(title,body);row.append(edit);
        save.onclick=async()=>{const newEmail=input.value.trim().toLowerCase();if(newEmail===inv.email)return;if(!input.checkValidity()||!/^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(newEmail)){note.textContent='Informe um e-mail válido.';return;}if(!confirm('Alterar a autorização de '+inv.email+' para '+newEmail+'?'))return;save.disabled=true;try{await teamRequest('POST',{action:'change-invite-email',email:inv.email,newEmail});adminPanelOpen=true;await showTeam();status.textContent='E-mail atualizado. A nova conta Google está pré-autorizada.';}catch(e){note.textContent=e.message;save.disabled=false;}};
      }
      function attachNameEditor(row,m,invited=false){const edit=document.createElement('details');edit.className='ua-member-edit';const title=document.createElement('summary');title.textContent='Editar nome';edit.append(title);const body=document.createElement('div');edit.append(body);const label=document.createElement('label');label.textContent='Nome do técnico';const input=document.createElement('input');input.type='text';input.value=m.technician_name||'';input.maxLength=100;input.minLength=3;label.append(input);const help=document.createElement('p');help.className='ua-sub';help.textContent='Atualiza o nome na planilha das áreas vinculadas, sem alterar horários, e depois salva o cadastro da conta.';const save=document.createElement('button');save.type='button';save.textContent='Salvar nome';const note=document.createElement('p');note.setAttribute('role','status');body.append(label,help,save,note);save.onclick=async()=>{const name=input.value.normalize('NFC').trim().replace(/\s+/g,' ');if(name===m.technician_name)return;if(name.length<3||name.length>100||/[\x00-\x1f<>]/.test(name)){note.textContent='Informe um nome válido.';return;}if(members.some(v=>(invited||v.google_subject!==m.google_subject)&&v.status==='approved'&&rosterKey(v.technician_name)===rosterKey(name))||invites.some(v=>(!invited||v.email!==m.email)&&rosterKey(v.technician_name)===rosterKey(name))){note.textContent='Nome já vinculado a outro cadastro.';return;}if(!confirm('Alterar o nome de '+(m.technician_name||'novo técnico')+' para '+name+' na conta e nas áreas vinculadas da planilha? Os horários serão preservados.'))return;save.disabled=true;try{const areas=await renameRosterName(m.technician_name,name,note);await teamRequest('POST',invited?{action:'rename-invite',email:m.email,name}:{action:'set-name',subject:m.google_subject,name});adminPanelOpen=true;await showTeam();status.textContent='Nome atualizado'+(areas.length?' na planilha '+areas.join(' e ')+' e na conta.':'.');}catch(e){note.textContent=e.message;save.disabled=false;}};row.append(edit);}
      const auditPanel=document.createElement('details');auditPanel.className='cloud-disclosure ua-section';const auditTitle=document.createElement('summary');auditTitle.textContent='Histórico de funções e notificações';const auditBody=document.createElement('div');auditBody.className='ua-stack';auditPanel.append(auditTitle,auditBody);adminBody.insertBefore(auditPanel,healthPanel);
      auditPanel.addEventListener('toggle',async()=>{if(!auditPanel.open)return;const token=accessToken,session=sessionGeneration;auditBody.textContent='Consultando histórico…';try{const response=await fetch('/api/team?list=1&profileAudit=1',{cache:'no-store',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+token}});const data=await response.json();if(token!==accessToken||session!==sessionGeneration||generation!==teamViewGeneration)return;if(!response.ok||!Array.isArray(data.audit))throw Error(data.error||'Histórico indisponível.');auditBody.replaceChildren();const name=id=>members.find(m=>m.google_subject===id)?.technician_name||'Usuário cadastrado';const describe=p=>p?(profileJobs[p.job]||p.job)+' · '+(p.all_areas?'Todas as áreas':(p.areas||[]).join(', '))+' · alertas: '+Object.entries(p.notices||{}).filter(([,v])=>v).map(([k])=>profileNotices[k]||k).join(', '):'Sem perfil';for(const item of data.audit){const row=document.createElement('p');row.textContent=new Date(item.changed_at).toLocaleString('pt-BR')+' · '+name(item.actor_subject)+' → '+(item.target_email||name(item.target_subject))+' | '+describe(item.previous_profile)+' → '+describe(item.next_profile);auditBody.append(row);}if(!data.audit.length)auditBody.textContent='Nenhuma alteração registrada após a ativação do histórico.';}catch(e){if(token===accessToken&&generation===teamViewGeneration)auditBody.textContent=e.message;}});
      const preview=document.createElement('details');preview.className='cloud-disclosure ua-section';const previewTitle=document.createElement('summary');previewTitle.textContent='Prévia de destinatários e teste de notificação';const previewBody=document.createElement('div');previewBody.className='ua-stack';preview.append(previewTitle,previewBody);adminBody.insertBefore(preview,healthPanel);
      const previewArea=document.createElement('select');previewArea.setAttribute('aria-label','Área do alerta');previewArea.append(...profile_areas.map(n=>new Option(n,n)));const previewKind=document.createElement('select');previewKind.setAttribute('aria-label','Tipo de alerta');previewKind.append(new Option('Anomalia crítica','critical'),new Option('Resumo diário','daily'));const previewList=document.createElement('div');const previewNote=document.createElement('p');previewNote.className='ua-sub';previewNote.textContent='Simulação da configuração cadastrada, sem enviar alertas. A entrega depende da inscrição dos aparelhos.';previewBody.append(previewNote,previewArea,previewKind,previewList);
      const keyArea=v=>String(v||'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
      function paintRecipients(){previewList.replaceChildren();const area=keyArea(previewArea.value),kind=previewKind.value;const eligible=members.filter(m=>{if(m.status!=='approved')return false;const p=m.professional_profile;if(p){if(p.job==='technician')return false;if(kind==='daily'&&!weekly_areas.some(u=>keyArea(u)===area))return false;return (p.job==='coordination'||p.notices?.[kind]===true)&&(p.job==='coordination'||p.all_areas===true||(p.areas||[]).some(v=>keyArea(v)===area));}if(!weekly_areas.some(u=>keyArea(u)===area))return false;const cfg=leaders.find(x=>keyArea(x.area)===area)||leaders.find(x=>x.area==='ALL');return cfg?.leader_subject===m.google_subject&&cfg[kind==='critical'?'critical_enabled':'daily_enabled']===true;});const title=document.createElement('strong');title.textContent=eligible.length+' destinatário(s) previstos';previewList.append(title);for(const m of eligible){const p=document.createElement('p');p.textContent=(m.technician_name||m.email)+' · '+(profileJobs[m.professional_profile?.job]||'Líder designado');previewList.append(p);}}
      previewArea.onchange=paintRecipients;previewKind.onchange=paintRecipients;preview.addEventListener('toggle',()=>{if(preview.open)paintRecipients();});paintRecipients();
      const testUser=document.createElement('select');testUser.setAttribute('aria-label','Usuário para teste');testUser.append(new Option('Selecione um usuário aprovado',''),...members.filter(m=>m.status==='approved').map(m=>new Option(m.technician_name||m.email,m.google_subject)));const sendTest=document.createElement('button');sendTest.type='button';sendTest.className='secondary';sendTest.textContent='Enviar notificação de teste';const testResult=document.createElement('p');testResult.setAttribute('role','status');sendTest.disabled=true;testUser.onchange=()=>{sendTest.disabled=!testUser.value;};previewBody.append(testUser,sendTest,testResult);
      sendTest.onclick=async()=>{const subject=testUser.value;if(!subject||generation!==teamViewGeneration||!confirm('Enviar uma notificação de teste para o usuário selecionado?'))return;sendTest.disabled=true;const token=accessToken,session=sessionGeneration;try{const response=await fetch('/api/team-push?adminTest=1',{method:'POST',cache:'no-store',signal:AbortSignal.timeout(45000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({subject})});const result=await response.json();if(token!==accessToken||session!==sessionGeneration||generation!==teamViewGeneration)return;if(!response.ok||result.subject!==subject)throw Error(result.error||'Teste indisponível.');testResult.textContent='Aceitas pelo serviço de push: '+result.accepted+' · limite de intervalo: '+result.limited+' · falhas: '+result.failed+'. A entrega precisa ser confirmada no aparelho.';}catch(e){if(token===accessToken&&generation===teamViewGeneration)testResult.textContent=e.message;}finally{sendTest.disabled=!testUser.value;}};
      const inviteProfile=professionalEditor(inviteProfileBody,null);
      for(const inv of invites){
        const row=userCard(inv.technician_name,inv.email,'invited');const info=document.createElement('p');info.className='ua-sub';info.textContent='Aguardando primeiro acesso com a conta cadastrada.';row.append(info);attachProfessionalEditor(row,inv,true);attachNameEditor(row,inv,true);attachInviteEmailEditor(row,inv);attachAreaEditor(row,inv.technician_name);
        const revoke=document.createElement('button');revoke.type='button';revoke.textContent='Cancelar autorização';revoke.onclick=async()=>{if(!confirm('Cancelar a autorização de '+inv.email+'?'))return;revoke.disabled=true;try{await teamRequest('POST',{action:'revoke-invite',email:inv.email});adminPanelOpen=true;await showTeam()}catch(err){status.textContent=err.message;revoke.disabled=false}};revoke.className='secondary';row.append(revoke);memberList.append(row);
      }
      for(const m of members){
        const row=userCard(m.technician_name,m.email,m.status,m.role);
        if(m.status==='approved'){attachProfessionalEditor(row,m);attachNameEditor(row,m);attachAreaEditor(row,m.technician_name);const edit=document.createElement('details');edit.className='ua-member-edit';const editTitle=document.createElement('summary');editTitle.textContent='Alterar vínculo com apontamento';edit.append(editTitle);const editBody=document.createElement('div');edit.append(editBody);const label=document.createElement('label');label.textContent='Técnico vinculado à conta';const select=document.createElement('select');registerRosterSelect(select,m.technician_name||'');label.append(select);const b=document.createElement('button');b.type='button';b.textContent='Salvar vínculo do técnico';b.onclick=async()=>{const name=select.value;if(!rosterReady||!rosterNames.includes(name)){status.textContent='Carregue a equipe e selecione um técnico ativo.';return;}if(name===m.technician_name)return;if(members.some(v=>v.google_subject!==m.google_subject&&v.status==='approved'&&v.technician_name===name)||invites.some(v=>v.technician_name===name)){status.textContent='Este técnico já possui outra conta ou autorização. Confira o cadastro antes de alterar.';return;}if(!confirm('Vincular '+name+' à conta '+m.email+'?'))return;b.disabled=true;try{await teamRequest('POST',{action:'set-name',subject:m.google_subject,name});adminPanelOpen=true;await showTeam()}catch(e){status.textContent=e.message;b.disabled=false;}};editBody.append(label,b);row.append(edit);}
        if(m.role!=='admin')for(const [label,value] of [['Aprovar','approved'],['Remover acesso','blocked']].filter(([,value])=>m.status!==value)){
          const b=document.createElement('button');b.type='button';b.textContent=label;b.className=value==='blocked'?'secondary':'';b.onclick=async()=>{if(!confirm((value==='blocked'?'Remover o acesso de ':'Aprovar o acesso de ')+(m.technician_name||m.email)+'? O histórico de serviços será preservado.'))return;b.disabled=true;try{await teamRequest('POST',{subject:m.google_subject,status:value});await showTeam()}catch(e){status.textContent=e.message;b.disabled=false}};row.append(b);
        }
        memberList.append(row);
      }
      if(!document.getElementById('ua-layout-css')){const style=document.createElement('style');style.id='ua-layout-css';style.textContent="#gdrive-panel .ua-body{display:grid;gap:12px;margin:0!important;padding:12px;min-width:0;box-sizing:border-box}#gdrive-panel .ua-intro{display:grid;gap:4px}#gdrive-panel .ua-intro strong{font-size:17px}#gdrive-panel .ua-body p{line-height:1.4;margin:0;overflow-wrap:anywhere}#gdrive-panel .ua-intro p,#gdrive-panel .ua-sub{font-size:12px;opacity:.8}#gdrive-panel .ua-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}#gdrive-panel .ua-metric{display:grid;gap:3px;padding:10px 3px!important;margin:0!important;border:1px solid #ddd7e7;border-radius:10px;text-align:center;min-width:0;white-space:normal}#gdrive-panel .ua-metric strong{font-size:21px}#gdrive-panel .ua-metric small{font-size:10px;overflow-wrap:anywhere}#gdrive-panel .ua-section{margin:0!important;min-width:0;overflow:hidden}#gdrive-panel .ua-stack{display:grid;gap:10px;padding:12px;margin:0!important;min-width:0;box-sizing:border-box}#gdrive-panel .ua-body [hidden]{display:none!important}#gdrive-panel .ua-stack>button,#gdrive-panel .ua-add,#gdrive-panel .ua-roster button{width:100%;min-height:44px;margin:0!important}#gdrive-panel .ua-invite{display:grid;gap:12px;min-width:0;padding:12px;border:1px solid #ddd7e7;border-radius:12px;margin:0!important}#gdrive-panel .ua-invite label,#gdrive-panel .ua-member-edit label,#gdrive-panel .ua-filters label{display:grid!important;grid-template-columns:minmax(0,1fr);gap:5px;min-width:0;font-size:13px;margin:0!important}#gdrive-panel .ua-invite input,#gdrive-panel .ua-invite select,#gdrive-panel .ua-member-edit select,#gdrive-panel .ua-member-edit input,#gdrive-panel .ua-filters input,#gdrive-panel .ua-filters select{width:100%!important;min-width:0!important;max-width:100%;min-height:44px;box-sizing:border-box;margin:0!important;padding:10px 12px;font-size:14px}#gdrive-panel .ua-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}#gdrive-panel .ua-actions button{width:100%;min-height:44px;margin:0!important;white-space:normal;font-size:13px;padding:8px}#gdrive-panel .ua-roster{display:grid;gap:6px;padding:10px;border:1px solid #ddd7e7;border-radius:10px;min-width:0}#gdrive-panel .ua-roster p{font-size:12px}#gdrive-panel .ua-filters,#gdrive-panel .ua-member-list{display:grid;gap:8px;min-width:0}#gdrive-panel .ua-member{display:grid;gap:9px;padding:12px;border:1px solid #ddd7e7;border-radius:11px;min-width:0}#gdrive-panel .ua-member-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;min-width:0}#gdrive-panel .ua-identity{display:grid;gap:3px;min-width:0;flex:1}#gdrive-panel .ua-identity strong{font-size:14px;overflow-wrap:anywhere}#gdrive-panel .ua-identity small{font-size:11px;overflow-wrap:anywhere;opacity:.85}#gdrive-panel .ua-state{font-size:10px;padding:4px 6px;border:1px solid currentColor;border-radius:6px;flex:none;max-width:38%;overflow-wrap:anywhere}#gdrive-panel .ua-state[data-state=approved]{color:#23764c}#gdrive-panel .ua-state[data-state=blocked]{color:#b23a40}#gdrive-panel .ua-state[data-state=pending],#gdrive-panel .ua-state[data-state=invited]{color:#8c641b}#gdrive-panel .ua-member-edit{margin:0!important;padding:0;border:0;min-width:0;background:transparent;box-shadow:none}#gdrive-panel .ua-member-edit summary{font-size:12px;padding:7px 0;cursor:pointer;background:transparent;color:inherit}#gdrive-panel .ua-member-edit>div{margin:0!important;display:grid;gap:8px;padding-top:8px}#gdrive-panel .ua-member-edit button,#gdrive-panel .ua-member>button{width:100%;min-height:42px;margin:0!important;font-size:13px;white-space:normal}#gdrive-panel .ua-body [role=status]:empty{display:none!important}";document.head.append(style);}
      filterUsers();if(adminPanel.open)void loadRoster();adminPanel.addEventListener('toggle',()=>{if(adminPanel.open&&!rosterReady)void loadRoster();});
    }catch(e){status.textContent=e.message;}
  }
  function setup() {
    if (!document.body || $('gdrive-panel')) return;
    const panel=document.createElement('section');
    panel.id='gdrive-panel';panel.className='card';
    panel.className='card cloud-dashboard';
     panel.innerHTML=`<div class="cloud-intro">
         <div class="cloud-mark" aria-hidden="true">☁</div>
         <div><h3>Google Drive</h3>
           <p id="cloud-connection-state" role="status" data-state="disconnected">Verificando conexão…</p>
           <strong id="cloud-persistent-state" role="status" hidden>Conexão automática ativa</strong>
         </div>
       </div>
       <div class="cloud-primary-actions">
         <button id="gdrive-connect" type="button">Conectar Google</button>
         <button id="gdrive-now" type="button" class="secondary">Sincronizar agora</button>
         <button id="gdrive-persistent" type="button" class="secondary" hidden>Manter conectado</button>
       </div>
       <p id="gdrive-status" class="cloud-connection-status" role="status" aria-live="polite">Desconectado. Conecte sua conta Google para sincronizar.</p><p id="gdrive-front-check" class="muted" role="status"></p>
       <div class="cloud-overview"><p id="cloud-last-sync" class="muted"></p><progress id="cloud-overview-progress" max="100" value="0" aria-label="Percentual de serviços confirmados"></progress><p id="cloud-overview-stage" role="status"></p><div class="cloud-overview-metrics"><div><small>Técnicos sincronizados</small><strong id="cloud-team-count">—</strong></div><div><small>Vistorias locais a verificar</small><strong id="cloud-local-pending">—</strong></div></div></div>
       <details class="cloud-disclosure cloud-account-settings">
         <summary>Detalhes e configurações da conexão</summary>
         <p id="gdrive-session-status" class="muted" role="status" aria-live="polite">Para permanecer conectado, autorize “Manter conectado” uma vez.</p>
         <button id="gdrive-disconnect" type="button" class="danger" hidden>Desconectar conta</button>
         <details class="cloud-disclosure cloud-oauth-settings"><summary>Configuração avançada do Google</summary>
           <label for="gdrive-client-id">ID do cliente OAuth (Google Cloud)</label>
           <input id="gdrive-client-id" type="text" autocomplete="off" spellcheck="false" placeholder="123456789-...apps.googleusercontent.com">
         </details>
         <p class="muted">Os relatórios locais permanecem disponíveis offline. O Google pode solicitar nova autorização quando necessário.</p>
       </details>`+frontDiagnosticsHtml('gdrive-sync-diagnostics')+backgroundPermissionDetails('gdrive-background-permissions')+'<details id="gdrive-sync-journal" class="cloud-disclosure"><summary>Histórico técnico deste aparelho</summary><p class="muted">Últimos 40 eventos, somente nesta conta e aparelho.</p><div data-journal-rows></div></details>';
     const anchor=document.getElementById('googleCloudHost')||document.getElementById('view-cloud')||document.querySelector('main');
    if(anchor)anchor.prepend(panel);
    const team=document.createElement('section');
    team.className='cloud-team-panel';
     team.innerHTML='<div class="cloud-section-head"><div><h3>Minha equipe</h3></div><button type="button" class="secondary" id="gdrive-team-refresh">Atualizar</button><button type="button" id="gdrive-team-local-sync" aria-label="Sincronizar vistorias locais com a equipe">Sincronizar com a equipe</button></div><p id="gdrive-team-status" class="cloud-team-status" role="status" aria-live="polite"></p><p id="gdrive-team-sync-result" class="cloud-team-status" role="status" aria-live="polite"></p><details class="cloud-disclosure cloud-local-queue"><summary>Alterações locais pendentes</summary><div id="gdrive-queue" role="status" aria-live="polite"></div></details><div id="gdrive-team-users"></div>';
    // Preserve all existing diagnostic controls and IDs inside one optional section.
    const advanced=document.createElement('details');advanced.className='cloud-disclosure cloud-advanced-group';
    const advancedTitle=document.createElement('summary');advancedTitle.textContent='Conexão e diagnóstico';advanced.append(advancedTitle);
    for(const node of [panel.querySelector('.cloud-account-settings'),$('gdrive-sync-diagnostics'),$('gdrive-background-permissions'),$('gdrive-sync-journal')])if(node)advanced.append(node);
    panel.append(team,advanced);
    const tabs=document.createElement('nav');tabs.className='cloud-workspace-tabs';tabs.setAttribute('aria-label','Central da nuvem');
    const root=panel.closest('#view-cloud')||panel;
    const buttons=new Map();
    function setCloudTab(tab){root.dataset.cloudTab=tab;for(const [key,b] of buttons)b.setAttribute('aria-pressed',String(key===tab));}
    for(const [key,label] of [['sync','Sincronização'],['reports','Vistorias'],['tools','Ferramentas']]){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=label;b.onclick=()=>setCloudTab(key);tabs.append(b);buttons.set(key,b);}
    team.before(tabs);
    const diagnostic=$('gdrive-sync-diagnostics');if(diagnostic){diagnostic.classList.add('cloud-workspace-diagnostics');team.before(diagnostic);}
    const activity=document.createElement('details');activity.className='cloud-disclosure cloud-recent-activity';activity.innerHTML='<summary>Atividade recente neste aparelho</summary><div id="cloud-recent-activity"></div>';team.after(activity);
    const attention=document.createElement('section');attention.id='cloud-attention';attention.className='cloud-attention';attention.hidden=true;attention.innerHTML='<strong>Precisa de atenção</strong><p id="cloud-attention-reason"></p><button type="button" class="secondary">Revisar pendência</button>';tabs.after(attention);attention.querySelector('button').onclick=()=>{setCloudTab('sync');if(diagnostic){diagnostic.open=true;diagnostic.scrollIntoView({block:'start'});}};
    setCloudTab('sync');
    function openConflictDiagnostics(retry=false){
     document.querySelector('[data-view="cloud"]')?.click();setCloudTab('sync');if(diagnostic){diagnostic.open=true;paintFrontDiagnostics();diagnostic.scrollIntoView({block:'start'});}
     if(retry&&navigator.onLine===false){notify('Conecte à internet para tentar resolver os conflitos.');return;}
     if(!validToken()){if(retry)notify('Conecte sua conta Google para sincronizar.');return;}
     if(fullSyncRunning||teamRunning||frontCheckRunning||busy||historyBusy){if(retry)notify('Conferência em andamento ou edição aberta. Confira o diagnóstico e tente novamente.');return;}
     lastFrontCheck=null;
     if(retry){notify('Tentando recuperar e conferir os registros deste aparelho.');void synchronizeEverything(false);}
     else void checkFrontSync();
    }
    window.VistoriaOpenConflictDiagnostics=openConflictDiagnostics;
    const hero=panel.querySelector('.cloud-intro');if(hero){const heading=hero.querySelector('h3');if(heading){heading.textContent='Central da nuvem';const subtitle=document.createElement('small');subtitle.className='cloud-google-label';subtitle.textContent='Google Drive · Equipe compartilhada';heading.after(subtitle);}}
    const overview=panel.querySelector('.cloud-overview-metrics');if(overview){const addMetric=(label,id)=>{const cell=document.createElement('div'),title=document.createElement('small'),value=document.createElement('strong');title.textContent=label;value.id=id;value.textContent='—';cell.append(title,value);overview.append(cell);};addMetric('Meu aparelho','cloud-device-state');addMetric('Conflitos de vistorias','cloud-conflict-count');}

    const version=document.createElement('footer');version.className='cloud-app-version';version.innerHTML='<strong>Versão do aplicativo</strong><p id="cloud-version-number">Verificando versão…</p><p id="cloud-version-status" role="status"></p>';panel.append(version);
    document.dispatchEvent(new Event('vistoria-cloud-version-ready'));
    const noticeFeed=document.createElement('div');noticeFeed.id='gdrive-new-notice-feed';noticeFeed.setAttribute('role','log');noticeFeed.setAttribute('aria-live','polite');noticeFeed.style.cssText='position:fixed;top:12px;right:12px;left:auto;width:min(390px,calc(100vw - 24px));max-height:75vh;overflow:auto;z-index:1000;pointer-events:none;';document.body.append(noticeFeed);
    const noticeButton=document.createElement('button');noticeButton.type='button';noticeButton.className='secondary';
    const testNotice=document.createElement('button');testNotice.type='button';testNotice.className='secondary';testNotice.textContent='Testar notificação';
    const noticeState=document.createElement('p');noticeState.className='muted';noticeState.setAttribute('role','status');
    const appleMobile=()=>/iPad|iPhone|iPod/i.test(navigator.userAgent||'')||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
    const appleInstalled=()=>navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
    const appleNeedsInstall=()=>appleMobile()&&!appleInstalled();
    const appleInstallText='No iPhone/iPad (iOS 16.4 ou superior), abra no Safari, toque em Compartilhar → Adicionar à Tela de Início, ative Abrir como App da Web se aparecer e abra pelo novo ícone. Depois entre na equipe e ative as notificações.';
    const pushSupported=()=>!appleNeedsInstall()&&('Notification' in window)&&('serviceWorker' in navigator)&&('PushManager' in window);
    async function pushRequest(method='GET',body=null){
      assertReady();const r=await fetch('/api/team-push',{method,cache:'no-store',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
      const data=await r.json();if(!r.ok)throw Error(data.error||'Notificações indisponíveis');return data;
    }
    // A solicitação é por aparelho e conta aprovada; não é uma barreira ao trabalho offline.
    let headerNoticeButton=null,headerApprovedToken='',headerApprovalAt=0,headerApprovalRequest=0,headerApprovalInFlight='';
    function headerNoticeMode({approved,confirmed,permission,install,supported,checked=false,online=true}){
      if(!approved)return 'hidden';
      if(confirmed&&permission==='granted')return 'hidden';
      if(install)return 'install';
      if(!supported)return 'unsupported';
      if(permission==='denied')return 'blocked';
      if(permission==='granted'&&(!checked||!online))return 'hidden';
      return 'activate';
    }
    function paintHeaderNotice(){
      if(!headerNoticeButton)return;
      const permission=typeof Notification==='undefined'?'unsupported':Notification.permission;
      const mode=headerNoticeMode({approved:validToken()&&headerApprovedToken===accessToken,confirmed:noticeActive&&noticeConfirmedToken===accessToken,permission,install:appleNeedsInstall(),supported:pushSupported(),checked:noticeCheckedToken===accessToken,online:navigator.onLine!==false});
      headerNoticeButton.hidden=mode==='hidden';headerNoticeButton.dataset.mode=mode;
      headerNoticeButton.disabled=noticeBusy;
      headerNoticeButton.textContent=noticeBusy?'Ativando avisos…':mode==='install'?'Instalar para ativar avisos':mode==='blocked'?'Liberar notificações':mode==='unsupported'?'Como ativar notificações':'Ativar notificações';
      headerNoticeButton.setAttribute('aria-label',headerNoticeButton.textContent);
    }
    async function verifyHeaderNoticeApproval(force=false){
      if(!headerNoticeButton)return;
      const token=accessToken,generation=sessionGeneration;
      if(!validToken()){headerApprovedToken='';headerApprovalInFlight='';++headerApprovalRequest;paintHeaderNotice();return;}
      if(headerApprovedToken!==token)paintHeaderNotice();
      if(navigator.onLine===false)return;
      if(headerApprovalInFlight===token||(!force&&headerApprovedToken===token&&Date.now()-headerApprovalAt<60000))return;
      const seq=++headerApprovalRequest;headerApprovalInFlight=token;
      try{
        const {member}=await teamRequest();
        if(seq!==headerApprovalRequest||token!==accessToken||generation!==sessionGeneration||!validToken())return;
        headerApprovedToken=member?.status==='approved'?token:'';headerApprovalAt=Date.now();
        paintHeaderNotice();
        if(headerApprovedToken===token)void refreshNoticeState(true);
      }catch{if(seq===headerApprovalRequest&&token===accessToken){paintHeaderNotice();}}
      finally{if(seq===headerApprovalRequest)headerApprovalInFlight='';}
    }
    let noticeActive=false,noticeBusy=false,noticeCheck=0,lastNoticeCheck=0,lastNoticeToken='',noticeConfirmedToken='',noticeCheckedToken='';
    function noticeButtonState(active=false,message='',checked=false){
      noticeCheckedToken=checked?accessToken:'';
      noticeActive=Boolean(active);noticeConfirmedToken=noticeActive?accessToken:'';
      const supported=pushSupported();
      noticeButton.disabled=!supported||noticeBusy;
      noticeButton.textContent=!supported?'Notificações do sistema indisponíveis':noticeActive?'✓ Notificações ativas':'Ativar notificações em segundo plano';
      noticeButton.classList.toggle('secondary',!noticeActive);
      noticeButton.dataset.active=String(noticeActive);
      noticeButton.style.background=noticeActive?'#2456a6':'';
      noticeButton.style.color=noticeActive?'#fff':'';
      testNotice.disabled=!supported||noticeBusy||!noticeActive;
      if(message)noticeState.textContent=message;
      if(typeof paintHeaderNotice==='function')paintHeaderNotice();
    }
    const vapidKey=publicKey=>Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(publicKey.length/4)*4,'=')),c=>c.charCodeAt(0));
    function matchesVapid(sub,publicKey){
      if(!publicKey||!sub?.options?.applicationServerKey)return false;
      const key=vapidKey(publicKey),existing=new Uint8Array(sub.options.applicationServerKey);
      return existing.length===key.length&&!existing.some((v,i)=>v!==key[i]);
    }
    async function refreshNoticeState(force=false){
      if(noticeBusy)return;
      const token=accessToken;
      if(!pushSupported()){++noticeCheck;noticeButtonState(false,appleNeedsInstall()?appleInstallText:appleMobile()?'Web Push indisponível neste iPhone/iPad. Verifique se o iOS/iPadOS é 16.4 ou superior e abra pelo ícone instalado.':'Este aparelho não oferece notificações em segundo plano.');return;}
      if(Notification.permission!=='granted'){++noticeCheck;noticeButtonState(false,Notification.permission==='denied'?(typeof appleMobile==='function'&&appleMobile()?'Abra Ajustes → Notificações → Vistoria Técnica e permita os alertas.':'Notificações bloqueadas nas configurações do aparelho.'):'Notificações ainda não autorizadas neste aparelho.');return;}
      if(!validToken()||!navigator.onLine){++noticeCheck;noticeButtonState(false,'Conecte-se à equipe para confirmar as notificações deste aparelho.');return;}
      if(!force&&token===lastNoticeToken&&Date.now()-lastNoticeCheck<30000)return;
      lastNoticeToken=token;lastNoticeCheck=Date.now();const check=++noticeCheck;
      const current=()=>check===noticeCheck&&token===accessToken&&validToken()&&navigator.onLine&&Notification.permission==='granted';
      if(!noticeActive)noticeState.textContent='Verificando notificações deste aparelho…';
      try{
        const reg=await navigator.serviceWorker.getRegistration(),sub=await reg?.pushManager?.getSubscription();
        if(!current())return;
        if(!reg?.pushManager){noticeButtonState(false,'Aguardando o serviço de notificações deste aparelho.');return;}
        if(!sub){noticeButtonState(false,'Notificações ainda não ativadas neste aparelho.',true);return;}
        const result=await pushRequest('POST',{action:'status',subscription:sub.toJSON()});
        if(!current())return;
        const active=result.active===true&&matchesVapid(sub,result.publicKey);
        noticeButtonState(active,active?'Notificações em segundo plano ativas neste aparelho.':'Inscrição não confirmada. Ative as notificações novamente.',true);
      }catch(e){if(current())noticeButtonState(false,'Não foi possível confirmar as notificações. '+(e.message||''));}
    }
    noticeButtonState();
    noticeButton.onclick=async()=>{
      if(noticeActive){await refreshNoticeState(true);return;}
      if(noticeBusy||!pushSupported())return;
      ++noticeCheck;noticeBusy=true;noticeButtonState(false);
      let success=false;
      try{
        if(Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted')throw Error('Permita notificações nas configurações do navegador ou aparelho.');
        const token=accessToken,{member}=await teamRequest();if(member?.status!=='approved')throw Error('Conta ainda não aprovada.');
        const {publicKey}=await pushRequest(),reg=await navigator.serviceWorker.ready;
        let sub=await reg.pushManager.getSubscription();
        const key=vapidKey(publicKey);
        if(sub&&!matchesVapid(sub,publicKey)){await sub.unsubscribe();sub=null;}
        if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        if(token!==accessToken||!validToken())throw Error('Conta alterada. Ative novamente.');
        await pushRequest('POST',{subscription:sub.toJSON()});
        if(token!==accessToken||!validToken())throw Error('Conta alterada. Ative novamente.');
        localStorage.setItem('vistoria-push-active:'+member.google_subject,'1');success=true;
      }catch(e){noticeState.textContent=e.message||'Não foi possível ativar.';notify(noticeState.textContent);}
      finally{noticeBusy=false;noticeButtonState(success,success?'Notificações cadastradas. Verificando…':'',success);if(success){await refreshNoticeState(true);if(noticeActive)notify(noticeState.textContent);}else void refreshNoticeState(true);}
    };
    testNotice.onclick=async()=>{
      if(noticeBusy||!noticeActive)return;
      ++noticeCheck;noticeBusy=true;noticeButtonState(noticeActive);
      let message='';
      try{const sub=await(await navigator.serviceWorker.ready).pushManager.getSubscription();if(!sub)throw Error('Ative as notificações primeiro.');await pushRequest('POST',{action:'test',subscription:sub.toJSON()});message='Teste aceito pelo servidor. Confira a central de notificações.';}catch(e){message=e.message||'Falha no teste.';}
      finally{noticeBusy=false;await refreshNoticeState(true);if(noticeActive&&message)noticeState.textContent=message;}
    };
    document.addEventListener('vistoria-google-status',()=>void refreshNoticeState());
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){void refreshNoticeState(true);void checkBackgroundPermissions();}});
    addEventListener('online',()=>void refreshNoticeState(true));
    addEventListener('offline',()=>void refreshNoticeState(true));
    navigator.permissions?.query({name:'notifications'}).then(permission=>{permission.addEventListener('change',()=>void refreshNoticeState(true));}).catch(()=>{});
    setInterval(()=>{if(document.visibilityState==='visible'){void refreshNoticeState();void verifyHeaderNoticeApproval();}},120000);
    setInterval(()=>{if(document.visibilityState==='visible'&&!$('view-cloud')?.hidden)void $('gdrive-team-health')?.refreshSyncSummary?.();},60000);
    void refreshNoticeState(true);
    const noticeActions=document.createElement('div');
    noticeActions.className='cloud-notification-actions';
    noticeActions.style.cssText='display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin:12px 0;';
    for(const button of [noticeButton,testNotice]){
      button.style.cssText='width:100%;min-width:0;min-height:48px;margin:0;white-space:normal;text-align:center;';
    }
    noticeActions.append(noticeButton,testNotice);
    const noticeDetails=document.createElement('details');noticeDetails.className='cloud-disclosure cloud-notice-details';
    const noticeTitle=document.createElement('summary');noticeTitle.textContent='Notificações';noticeDetails.append(noticeTitle,noticeActions,noticeState);
    if(appleMobile()){
      const iosHelp=document.createElement('div');iosHelp.className='muted';iosHelp.setAttribute('role','note');
      const heading=document.createElement('strong');heading.textContent=appleNeedsInstall()?'Ative os alertas no iPhone/iPad':'Notificações no iPhone/iPad';
      const instructions=document.createElement('p');instructions.textContent=appleNeedsInstall()?appleInstallText:'Toque em Ativar notificações em segundo plano, permita os alertas e use Testar notificação. Se necessário, confira Ajustes → Notificações e o modo Foco. O recebimento depende de conexão e permissões do iOS.';
      iosHelp.append(heading,instructions);noticeDetails.insertBefore(iosHelp,noticeActions);if(appleNeedsInstall())noticeDetails.open=true;
    }
    team.append(noticeDetails);
    const header=document.querySelector('body>header');
    if(header){
      headerNoticeButton=document.createElement('button');headerNoticeButton.type='button';headerNoticeButton.id='vistoria-header-enable-notices';headerNoticeButton.className='vn-enable-notices';headerNoticeButton.hidden=true;
      headerNoticeButton.textContent='Ativar notificações';header.append(headerNoticeButton);
      headerNoticeButton.onclick=()=>{
        if(!validToken()||headerApprovedToken!==accessToken||noticeBusy)return;
        const mode=headerNoticeButton.dataset.mode;
        if(mode==='install'){notify(appleInstallText);return;}
        if(mode==='unsupported'){notify('Use um navegador atualizado com suporte a notificações. No iPhone/iPad, instale pela Tela de Início.');return;}
        if(mode==='blocked'){notify(appleMobile()?'Abra Ajustes → Notificações → Vistoria Técnica e permita os alertas.':'Abra as permissões deste site no navegador, permita Notificações e confira as configurações de notificações do sistema.');return;}
        if(navigator.onLine===false){notify('Conecte-se à internet para confirmar as notificações deste aparelho.');return;}
        if(noticeConfirmedToken!==accessToken)noticeButtonState(false);
        // A chamada ocorre dentro do clique, preservando a autorização exigida pelo navegador.
        void noticeButton.onclick();
      };
      const refreshHeader=()=>{paintHeaderNotice();void verifyHeaderNoticeApproval();};
      document.addEventListener('vistoria-google-status',refreshHeader);
      window.addEventListener('vistoria-weekly-account',()=>{headerApprovedToken='';headerApprovalInFlight='';++headerApprovalRequest;paintHeaderNotice();void verifyHeaderNoticeApproval(true);});
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshHeader();});
      addEventListener('online',refreshHeader);addEventListener('offline',paintHeaderNotice);
      addEventListener('pageshow',refreshHeader);
      refreshHeader();
    }
    $('gdrive-team-refresh').onclick=async()=>{await syncTeam();await showTeam();};
    $('gdrive-team-local-sync').onclick=async()=>{const button=$('gdrive-team-local-sync'),status=$('gdrive-team-sync-result');if(teamRunning||historyBusy||busy)return notify('Aguarde a operação atual.');if(!validToken())return notify('Conecte sua conta Google antes de sincronizar com a equipe.');if(!navigator.onLine)return notify('Sem internet. As vistorias locais permanecem salvas.');if(!confirm('Enviar as vistorias locais ainda não compartilhadas para a equipe aprovada? As vistorias abertas serão preservadas e poderão ser enviadas após fechar a edição.'))return;button.disabled=true;try{await persistCurrent();const {member}=await teamRequest();if(member?.status!=='approved')throw Error('Sua conta precisa estar aprovada na equipe.');localStorage.setItem('vistoria-team-auto:'+member.google_subject,'1');status.textContent='Sincronizando vistorias locais com a equipe…';await syncTeam();await showTeam();}catch(e){status.textContent='Não foi possível sincronizar: '+e.message;}finally{button.disabled=false;}};
    $('gdrive-client-id').value=localStorage.getItem(CLIENT_KEY)||'176075378816-q3bad015gckijtjocifmod48al6m1e8q.apps.googleusercontent.com';
    loadGoogleScript().catch(()=>{}); // Precarrega; a autorização só ocorre após o clique do usuário.
    $('gdrive-connect').addEventListener('click',startConnection);
    $('gdrive-persistent').addEventListener('click',enablePersistent);
    frontEnableNotices=async()=>{if(!noticeActive&&!noticeBusy&&pushSupported()&&validToken())await noticeButton.onclick();};
    $('gdrive-now').addEventListener('click',()=>void synchronizeFromButton());
    $('gdrive-sync-journal')?.addEventListener('toggle',paintSyncJournal);
    setupFrontSyncAlert();
    $('gdrive-disconnect').addEventListener('click',disconnect);
    document.addEventListener('vistoria-saved',()=>{if(!running)schedule();if(!fullSyncRunning)invalidateFullSync();});
    document.addEventListener('vistoria-dirty',()=>invalidateFullSync());
    // Explicit save emits this only after IndexedDB readback and editor unlock.
    // Use normal revision-aware synchronization; never force-overwrite another technician.
    document.addEventListener('vistoria-explicit-edit-saved',event=>{
      if(event.detail?.id)explicitSavedIds.add(event.detail.id);
      invalidateFullSync();
      if(queueMember)void showPendingQueue(queueMember);
      scheduleTeamSync(100);
    });
    function resume(){
      if(validToken()){enabled=true;void checkFrontSync();schedule(1000);scheduleTeamSync(1500);return;}
      enabled=false;
      if(sessionWanted()){
        $('gdrive-disconnect').hidden=false;
        if(!navigator.onLine){
          sessionMessage('Offline. A conta será verificada quando a internet voltar.');
          display('Offline: vistorias locais disponíveis.');
          return;
        }
        void restoreSession();
      }
    }
    document.addEventListener('vistoria-areas-dirty',()=>{invalidateFullSync();void syncSharedAreas(true);});
    document.addEventListener('vistoria-equipment-dirty',()=>{invalidateFullSync();void syncSharedEquipment(true);});
    setInterval(()=>{if(document.visibilityState==='visible')void syncSharedEquipment();},5000);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&!fullSyncRunning)void refreshSharedAreaCatalog();});
    // Refresh when entering the screens that consume the shared catalog, even with a confirmed report sync.
    function refreshSharedAreaCatalog(){if(fullSyncRunning||areaSyncRunning||!validToken()||navigator.onLine===false||Date.now()-lastAreaSync<5000)return;return syncSharedAreas(true);}
    document.addEventListener('click',e=>{if(e.target?.closest?.('[data-view="home"],[data-view="editor"],[data-view="weekly"],#quickNew,#compactReportAreaPicker'))void refreshSharedAreaCatalog();},true);
    document.addEventListener('focusin',e=>{if(e.target?.id==='compactReportAreaPicker')void refreshSharedAreaCatalog();});
    addEventListener('online',()=>{if(!fullSyncRunning)void refreshSharedAreaCatalog();});
    setInterval(()=>{if(document.visibilityState==='visible')void syncSharedAreas();},5000);
    addEventListener('online',resume);
    addEventListener('online',()=>{resetFrontVisit();void checkFrontSync();});
    addEventListener('offline',()=>{resetFrontVisit();invalidateFullSync();stopTeamLive();if(queueMember){void showPendingQueue(queueMember);void queueOfflineEdits().catch(()=>{});}});
    document.addEventListener('vistoria-saved',()=>{if(queueMember){void showPendingQueue(queueMember);void queueOfflineEdits().catch(()=>{});}});
    document.addEventListener('vistoria-history-refreshed',()=>{if(queueMember)void showPendingQueue(queueMember);});
    document.addEventListener('visibilitychange',()=>{resetFrontVisit();if(document.visibilityState==='visible'){resume();void connectTeamLive();void checkFrontSync();}else{stopTeamLive();if(queueMember&&persistentSessionConfirmed){const member=queueMember;void (async()=>{if(typeof persistQueue!=='undefined')await persistQueue;if(queueMember?.google_subject!==member.google_subject)return;await queueOfflineEdits(true);await armBackgroundSync(member);})().catch(()=>{});}}});
    addEventListener('pageshow',event=>{if(event.persisted&&document.visibilityState==='visible'){resetFrontVisit();resume();void checkFrontSync();}});
    if(new URLSearchParams(location.search).get('drivePersonal')==='authorized')localStorage.setItem(CONNECTED_KEY,'1');
    resume();
    setInterval(()=>{if(document.visibilityState==='visible'){if(validToken()){if(!fullSyncRunning&&fullSyncState!=='confirmed')void sync();}else void restoreSession();}},90000);
    setInterval(()=>{if(document.visibilityState==='visible'&&navigator.onLine!==false){if(!validToken()){stopTeamLive();if(sessionWanted())void restoreSession();return;}void connectTeamLive();if(!fullSyncRunning&&!teamRunning&&teamSyncTimer===null&&Date.now()-lastTeamPoll>=syncPollDelay(fullSyncState==='confirmed',Boolean(teamLive?.isReady()))){lastTeamPoll=Date.now();void syncTeam();}}else stopTeamLive();},TEAM_SYNC_INTERVAL);
    void checkFrontSync();
    setInterval(()=>{if(document.visibilityState==='visible'){paintFrontSyncAlert();void checkFrontSync();}},5000);
    void connectTeamLive();
    document.addEventListener('vistoria-saved',()=>{if(validToken())scheduleTeamSync(500);else if(sessionWanted()&&navigator.onLine!==false)void restoreSession();if('serviceWorker' in navigator)navigator.serviceWorker.ready.then(reg=>reg.sync?.register('vistoria-resume')).catch(()=>{});});
    // Link de notificação só abre após confirmar acesso e existência no servidor.
    function notificationTarget(id){
      if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(id))return;
      const host=$('gdrive-new-notice-feed');if(!host)return;
      const existing=Array.from(host.children).find(el=>el.dataset.notificationReport===id);if(existing)return;
      const row=document.createElement('div');row.dataset.notificationReport=id;row.style.cssText='background:#eff6ff;color:#1e3a8a;border:1px solid #93c5fd;border-radius:8px;padding:12px;margin:6px 0;pointer-events:auto;';
      const label=document.createElement('p');label.textContent='Nova vistoria recebida. Abra para consultar.';
      const open=document.createElement('button');open.type='button';open.textContent='Abrir vistoria';
      const close=document.createElement('button');close.type='button';close.className='secondary';close.textContent='Dispensar';close.onclick=()=>row.remove();
      open.onclick=async()=>{open.disabled=true;try{
        await ensureGoogleSession();const token=accessToken;const {member}=await teamRequest();
        if(member?.status!=='approved')throw Error('Acesso à equipe não aprovado.');
        const state=await teamState(id);if(state.report_id!==id||state.deleted_at||state.purged_at)throw Error('Vistoria indisponível.');
        if(teamRunning)throw Error('Sincronização em andamento. Toque novamente após concluir.');
        await syncTeam(true);
        if(!validToken()||accessToken!==token||queueMember?.google_subject!==member.google_subject)throw Error('Conta alterada.');
        const local=(await reports()).find(r=>r.id===id);
        if(!local)throw Error('Vistoria ainda não recebida. Tente novamente.');
        if(historyBusy||busy||!historyReady)throw Error('Conclua a operação atual antes de abrir.');
        if(activeReportId&&activeReportId!==id&&!confirm('Salvar a edição atual antes de abrir a nova vistoria?'))return;
        await guarded(async()=>{await persistCurrent();if(!validToken()||accessToken!==token||queueMember?.google_subject!==member.google_subject)throw Error('Conta alterada.');const current=await idbReq(db.transaction('reports').objectStore('reports').get(id));if(!current)throw Error('Vistoria indisponível.');reset();activeReportId=id;fill(current.document);await persistCurrent();document.dispatchEvent(new CustomEvent('vistoria-review-opened',{detail:{reportId:id}}));document.querySelector('[data-view="review"]')?.click();row.remove();});
      }catch(e){label.textContent=e.message||'Não foi possível abrir a vistoria.';}finally{open.disabled=false;}};
      row.append(label,open,close);host.prepend(row);
    }
    navigator.serviceWorker?.addEventListener('message',event=>{if(event.data?.type==='VISTORIA_SYNC_NOTIFICATION_OPEN'){paintFrontSyncAlert();if(!historyBusy&&!busy&&editing===null)document.querySelector('[data-view="home"]')?.click();}if(event.data?.type==='VISTORIA_RESUME'){resume();if(validToken())void synchronizeEverything(false);}if(event.data?.type==='VISTORIA_NOTIFICATION_OPEN')notificationTarget(event.data.reportId);});
    const notified=new URLSearchParams(location.search).get('vistoria');if(notified){notificationTarget(notified);const url=new URL(location.href);url.searchParams.delete('vistoria');history.replaceState(history.state,'',url.href);}
    if(typeof window.download==='function') {
      const original=window.download;
      window.download=function(blob,name){const result=original.apply(this,arguments);if(/\.pdf$/i.test(String(name)))void savePdf(blob,name);return result;};
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup,{once:true});
  else setup();
  async function reviewTechnical(field,text){
    await ensureGoogleSession();
    const response=await fetch('/api/technical-review',{
      method:'POST',
      cache:'no-store',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+accessToken},
      body:JSON.stringify({field,text}),
      signal:AbortSignal.timeout(45000)
    });
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(payload.error||'Revisão técnica indisponível no momento.');
    return payload;
  }
  async function weeklyRequest(method,week,body){
    await ensureGoogleSession();const token=accessToken,generation=sessionGeneration;
    const r=await fetch('/api/weekly-v2?week='+encodeURIComponent(week),{method,cache:'no-store',signal:AbortSignal.timeout(120000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify({...body,week})}:{})});
    const d=await r.json().catch(()=>({error:'Serviço de apontamento indisponível.'}));
    if(token!==accessToken||generation!==sessionGeneration)throw Object.assign(Error('Conta alterada. Atualize a semana.'),{status:403});
    if(!r.ok||d.error){recoverGoogleAuthorization(token,r.status,d.error);throw Object.assign(Error(d.error||'Falha no apontamento.'),{status:r.status});}
    if(method==='GET'&&d.member?.subject){rememberWeeklySubject(d.member.subject);try{await window.VistoriaWeeklyOffline?.saveSnapshot(d.member.subject,week,d);}catch{/* A falha do cache nunca impede o fluxo online. */}}
    return d;
  }
  // Busca de OS exata na equipe, sem carregar fotos nem criar cópias.
  async function weeklyFindInspection(os){
    await ensureGoogleSession();const token=accessToken;const {member}=await teamRequest();
    if(member?.status!=='approved')throw Error('Acesso à equipe não aprovado.');
    let offset=0;const found=new Map();
    do{
      const r=await fetch('/api/team-reports?os='+encodeURIComponent(os)+'&match=exact&offset='+offset,{cache:'no-store',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(25000)});
      const d=await r.json().catch(()=>({}));
      if(token!==accessToken||!validToken())throw Error('Conta alterada.');
      if(!r.ok||!Array.isArray(d.matches))throw Error(d.error||'Não foi possível verificar as vistorias da equipe.');
      for(const m of d.matches)if(m.report_id)found.set(m.report_id,{id:m.report_id,remote:true,revision:m.revision});
      if(found.size)return [...found.values()];
      if(d.truncated)throw Error('Busca incompleta. Atualize antes de criar uma vistoria.');
      if(d.next_offset==null)return [];
      if(!Number.isSafeInteger(d.next_offset)||d.next_offset<=offset||d.next_offset>100000)throw Error('Busca incompleta.');
      offset=d.next_offset;
    }while(true);
  }
  // Consulta em lote: uma leitura por relatório/página, não uma varredura por OS.
  async function weeklyInspectionBadges(orders,onPage){
    await ensureGoogleSession();const token=accessToken;const {member}=await teamRequest();
    if(member?.status!=='approved'||token!==accessToken)throw Error('Conta não aprovada.');
    const keys=[...new Set(orders.map(v=>String(v??'').trim()).filter(v=>v.length>=2&&v.length<=80&&/^[\p{L}\p{N} ._/-]+$/u.test(v)))];
    for(let i=0;i<keys.length;i+=100){
      let offset=0;
      do{
        const r=await fetch('/api/team-reports?os-list='+encodeURIComponent(keys.slice(i,i+100).join(','))+'&offset='+offset,{cache:'no-store',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(25000)});
        const d=await r.json().catch(()=>({}));
        if(token!==accessToken||!validToken())throw Error('Conta alterada.');
        if(!r.ok||!Array.isArray(d.matches))throw Error(d.error||'Consulta de vistorias indisponível.');
        if(d.truncated)throw Error('Consulta de vistorias incompleta. Nenhuma cobrança pode ser confirmada.');
        onPage(d.matches);
        if(d.next_offset==null)break;
        if(!Number.isSafeInteger(d.next_offset)||d.next_offset<=offset||d.next_offset>100000)throw Error('Consulta incompleta.');
        offset=d.next_offset;
      }while(true);
    }
  }
  async function weeklyReceiveInspection(id){
    await ensureGoogleSession();const token=accessToken;const {member}=await teamRequest();
    if(member?.status!=='approved'||token!==accessToken)throw Error('Conta alterada ou não aprovada.');
    const state=await teamState(id);
    if(state.deleted_at||state.purged_at||state.report_id!==id)throw Error('Vistoria indisponível.');
    if((await reports()).some(row=>row.id===id))return;
    // A recepção normal preserva o mesmo ID, revisão, fotos e conflitos.
    if(teamRunning)throw Error('Sincronização em andamento. Toque novamente após concluir.');
    await syncTeam(true);
    if(token!==accessToken||!validToken()||queueMember?.google_subject!==member.google_subject)throw Error('Conta alterada.');
    if(!(await reports()).some(row=>row.id===id))throw Error('Vistoria ainda não recebida. Tente novamente.');
  }
  async function teamIndicatorTrend(){
    if(!navigator.onLine)throw Error('Sem internet.');
    await ensureGoogleSession();const token=accessToken,generation=sessionGeneration;
    const response=await fetch('/api/team-reports?trend=1',{cache:'no-store',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(65000)});
    if(generation!==sessionGeneration||token!==accessToken||!validToken())return null;
    if(!response.ok)throw Error(response.status===403?'Conta sem acesso aprovado.':'Consulta histórica indisponível (HTTP '+response.status+').');
    return response.json();
  }

  function setupNotificationCenter(){
    const badge=$('connectionBadge');if(!badge||$('vistoria-notification-bell'))return;
    const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;};
    const style=make('style');style.textContent=`
    body>header .vn-actions{display:flex;align-items:center;gap:7px;flex:none}
    body>header .vn-bell{position:relative;display:grid;place-items:center;background:#ffffff20;color:white;border:1px solid #ffffff50;border-radius:12px;min-width:40px;min-height:40px;padding:7px;margin:0}
    .vn-bell svg{width:22px;height:22px}.vn-bell .vn-count{position:absolute;right:-5px;top:-6px;background:#a51e44;color:white;border:2px solid #4c2377;border-radius:16px;min-width:20px;padding:1px 4px;font-size:11px;line-height:15px;text-align:center;font-weight:700}
    #vn-dialog{border:0;border-radius:20px;background:#f8f7fb;color:#291a3e;width:min(520px,calc(100% - 24px));max-height:84dvh;padding:0;box-shadow:0 18px 65px #0005}
    #vn-dialog::backdrop{background:#180b30a8}#vn-dialog .vn-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:18px;background:#351463;color:white}
    #vn-dialog h2{font-size:20px;margin:0;color:white}#vn-dialog .vn-close{background:#ffffff22;color:white;border:0;font-size:21px;padding:4px 12px;border-radius:10px}
    #vn-dialog .vn-body{padding:14px;display:grid;gap:10px}#vn-dialog .vn-toolbar{display:flex;gap:6px;flex-wrap:wrap}
    #vn-dialog .vn-toolbar button{font-size:12px;padding:8px 10px;background:white;color:#351463;border:1px solid #ded8e7;border-radius:10px}
    #vn-dialog .vn-toolbar button[aria-pressed=true]{background:#351463;color:white}#vn-dialog .vn-status{font-size:12px;color:#62566f;margin:0}
    #vn-dialog .vn-list{display:grid;gap:8px}#vn-dialog .vn-row{display:grid;grid-template-columns:36px minmax(0,1fr) 14px;align-items:center;gap:10px;text-align:left;background:white;color:#291a3e;border:1px solid #e3deea;border-radius:12px;padding:12px;width:100%}
    #vn-dialog .vn-row[data-unread=true]{border-left:4px solid #7042a5;background:#f2ecfc}#vn-dialog .vn-symbol{display:grid;place-items:center;background:#e9dff7;border-radius:10px;height:36px;font-size:19px}
    #vn-dialog .vn-labels{display:grid;gap:3px;min-width:0}#vn-dialog .vn-labels strong{font-size:14px}#vn-dialog .vn-labels small{font-size:12px;font-weight:400;overflow-wrap:anywhere;color:#60576d}#vn-dialog .vn-more{font-size:13px;background:#351463;color:white}
    #vn-dialog [hidden],.vn-bell [hidden]{display:none!important}
    @media(max-width:480px){body>header .vn-actions{gap:5px}body>header .vn-bell{min-width:35px;min-height:35px;padding:6px}body>header .brand{min-width:0;gap:8px}body>header .brand>div{min-width:0;padding-left:10px}body>header .brand h1{font-size:16px}body>header .brand small{font-size:8px;letter-spacing:.65px}body>header .brand>img{width:49px!important;height:49px!important}}
    
    /* The old mobile header rule hides every span; override it explicitly. */
    body>header .vn-bell{overflow:visible!important;flex:none;min-width:42px;min-height:42px;width:42px;height:42px}
    body>header .vn-bell .vn-count:not([hidden]){display:grid!important;place-items:center;z-index:2;top:-6px;right:-6px;min-width:22px;height:20px;padding:0 4px;border:2px solid #42196a;border-radius:12px;background:#bd2853;color:#fff;line-height:1;font-size:10px;font-weight:800;white-space:nowrap}
    body>header .vn-bell .vn-count[hidden]{display:none!important}
    @media screen{body>header{position:sticky;top:0;z-index:20;overflow:visible;box-shadow:0 3px 10px #24103b18}html{scroll-padding-top:calc(var(--vn-header-height,80px) + 12px)}}
    @media screen and (min-width:751px){body>.app-nav{top:var(--vn-header-height,100px)}html{scroll-padding-top:calc(var(--vn-header-height,100px) + var(--report-nav-height,68px) + 12px)}}
    @media(max-width:750px){body>header{padding:10px 14px;gap:8px;justify-content:space-between}body>header .brand{min-width:0;flex:1;gap:8px}body>header .brand>img{width:46px!important;height:46px!important;flex:none}body>header .brand>div{padding-left:8px;min-width:0}body>header .brand small{font-size:7px;letter-spacing:.45px;line-height:1.3}body>header .brand h1{font-size:clamp(13px,3.9vw,17px);line-height:1.15;letter-spacing:-.3px}body>header .vn-actions{gap:7px}body>header .vn-bell{width:40px;height:40px;min-width:40px;min-height:40px}body>header .connection{padding:6px;gap:3px;font-size:10px}}
    @media(max-width:340px){body>header{padding-inline:10px}body>header .brand>img{width:36px!important;height:36px!important}body>header .brand small{font-size:6px}body>header .vn-actions{gap:5px}}
    @media print{body>header .vn-bell{display:none!important}body>header{position:static}}
    #vn-dialog[open]{display:flex;flex-direction:column;overflow:hidden;max-height:86dvh}
    #vn-dialog .vn-head{padding:12px 16px;flex:none}#vn-dialog h2{font-size:18px}#vn-dialog .vn-close{width:36px;min-height:36px;height:36px;padding:0;line-height:1}
    #vn-dialog .vn-body{display:flex;flex-direction:column;min-height:0;overflow:hidden;padding:10px 12px;gap:8px}
    #vn-dialog .vn-toolbar{display:flex;flex-wrap:wrap;gap:5px;flex:none}
    #vn-dialog .vn-toolbar button{flex:1 1 0;min-width:0;width:auto;min-height:36px;padding:5px 6px;font-size:11px;line-height:1.2;white-space:normal}
    #vn-dialog .vn-summary{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none}
    #vn-dialog .vn-mark-all{border:0;background:transparent;color:#563583;text-decoration:underline;font-size:11px;min-height:36px;padding:4px 0;width:auto;flex:none}
    #vn-dialog .vn-mark-all:disabled{opacity:.45}
    #vn-dialog .vn-list{overflow-y:auto;overscroll-behavior:contain;min-height:0;display:flex;flex-direction:column;gap:6px;padding:1px 2px 4px}
    #vn-dialog .vn-row{flex:none;grid-template-columns:30px minmax(0,1fr) 11px;gap:8px;padding:9px 10px;border-radius:10px;line-height:1.28;min-height:0;white-space:normal}
    #vn-dialog .vn-symbol{height:30px;font-size:16px;border-radius:8px}
    #vn-dialog .vn-labels{gap:2px}#vn-dialog .vn-labels strong{font-size:13px}#vn-dialog .vn-labels small{font-size:11px;line-height:1.3}
    #vn-dialog .vn-more{flex:none;min-height:36px;padding:6px;font-size:12px}
    #vn-dialog .vn-toolbar button{flex:1 1 22%;min-width:70px}
    #vn-dialog .vn-search{width:100%;box-sizing:border-box;min-height:36px;padding:7px 10px;border:1px solid #ded8e7;border-radius:10px;background:white;color:#291a3e;font-size:13px}
    #vn-dialog .vn-row[data-priority=high]{border-left:4px solid #b42335}#vn-dialog .vn-row[data-priority=high] .vn-symbol{background:#fee4e2;color:#b42335}#vn-dialog .vn-priority{color:#b42335!important;font-weight:700!important}
    #vn-dialog .vn-row[data-priority=medium] .vn-symbol{background:#fef0c7;color:#8a5200}#vn-dialog .vn-row[data-priority=hours] .vn-symbol{background:#e0eaff;color:#2454a1}#vn-dialog .vn-row[data-priority=summary] .vn-symbol{background:#d8f3e7;color:#176447}
    #vn-dialog .vn-tools{border:1px solid #ded8e7;border-radius:10px;padding:7px 10px;background:white;font-size:12px;flex:none;max-height:28dvh;overflow:auto}#vn-dialog .vn-tools summary{cursor:pointer;font-weight:700;color:#351463}#vn-dialog .vn-metrics{display:grid;gap:5px;margin:8px 0}#vn-dialog .vn-stat-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}#vn-dialog .vn-stat-grid>div{display:grid;padding:6px;background:#f2ecfc;border-radius:8px}#vn-dialog .vn-stat-grid strong{font-size:17px}#vn-dialog .vn-stat-grid small{font-size:10px}#vn-dialog .vn-day{font-size:11px;font-weight:700;color:#62566f;margin:5px 2px 0}#vn-dialog .vn-event{flex:none;min-width:0}#vn-dialog .vn-event-controls{display:flex;gap:5px;justify-content:flex-end;margin-top:3px}#vn-dialog .vn-inline{width:auto;min-height:34px;background:white;border:1px solid #ded8e7;border-radius:8px;padding:5px 9px;font-size:11px;color:#351463}#vn-dialog .vn-tools .vn-inline{margin-bottom:6px}
    /* Central compacta: uma única rolagem para alertas atuais e histórico. */
    #vn-dialog[open]{max-height:90vh;max-height:90dvh;box-sizing:border-box;overflow:hidden}
    #vn-dialog .vn-head{padding:9px 14px}
    #vn-dialog .vn-close{width:44px;height:44px;min-height:44px;flex:none}
    #vn-dialog .vn-body{flex:1 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:10px 12px calc(12px + env(safe-area-inset-bottom,0px));gap:8px}
    #vn-dialog .vn-body>*{flex:none;min-width:0}
    #vn-dialog .vn-toolbar{flex-wrap:wrap;gap:6px;padding:0 0 4px}
    #vn-dialog .vn-toolbar button{flex:0 0 auto;min-width:0;min-height:44px;width:auto;padding:7px 12px;font-size:12px;white-space:nowrap}
    #vn-dialog .vn-body>label.vn-status{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;align-items:center;font-size:12px}
    #vn-dialog .vn-body>label.vn-status select{width:100%;min-width:0;min-height:44px;margin:0;padding:6px 8px;font-size:13px}
    #vn-dialog .vn-search{min-height:44px;margin:0;font-size:16px}
    #vn-dialog .vn-tools{max-height:none;overflow:visible;padding:8px 10px}
    #vn-dialog .vn-summary{flex-wrap:wrap;gap:2px 10px}
    #vn-dialog .vn-summary .vn-status{flex:1 1 140px;overflow-wrap:anywhere}
    #vn-dialog .vn-list{overflow:visible;min-height:auto;flex:none;gap:7px;padding:0}
    #vn-dialog .vn-row{height:auto;max-height:none;min-height:44px;overflow:visible;align-items:start;white-space:normal}
    #vn-dialog .vn-labels strong,#vn-dialog .vn-labels small{overflow-wrap:anywhere;white-space:normal}
    #vn-dialog .vn-event-controls{flex-wrap:wrap}
    #vn-dialog .vn-more{align-self:center;width:auto;min-height:44px;padding:7px 16px;margin:3px 0 0;background:transparent;color:#351463;border:1px solid #ded8e7}
    @media(max-width:600px){#vn-dialog{width:calc(100% - 16px);border-radius:16px}#vn-dialog[open]{max-height:94vh;max-height:94dvh}#vn-dialog .vn-body{padding-inline:10px}}
    /* Seções expansíveis e densidade visual sem reduzir a área de toque. */
    #vn-dialog .vn-head{padding:4px 12px}
    #vn-dialog .vn-close{border-radius:9px}
    #vn-dialog .vn-body{gap:6px;padding-block-start:8px}
    #vn-dialog .vn-toolbar{gap:5px;padding-block-end:0}
    #vn-dialog .vn-toolbar button{min-height:44px;padding:5px 9px;font-size:12px;margin:0}
    #vn-dialog .vn-body>label.vn-status{gap:6px}
    #vn-dialog .vn-search{padding-block:5px}
    #vn-dialog .vn-tools{padding:6px 9px}
    #vn-dialog .vn-tools>summary{min-height:32px;align-content:center}
    #vn-dialog .vn-summary{padding-block:0}
    #vn-dialog .vn-list{gap:5px}
    #vn-dialog .vn-row{gap:7px;padding:7px 9px;margin:0}
    #vn-dialog .vn-labels{gap:1px}
    #vn-dialog .vn-group{border:1px solid #ded8e7;background:#fff;border-radius:10px;min-width:0;padding:0}
    #vn-dialog .vn-group>summary{display:flex;align-items:center;gap:7px;min-height:44px;padding:8px 10px;cursor:pointer;list-style:none;font-size:13px;color:#351463;font-weight:700}
    #vn-dialog .vn-group>summary::-webkit-details-marker{display:none}
    #vn-dialog .vn-group>summary::before{content:'▸';flex:none}
    #vn-dialog .vn-group[open]>summary::before{content:'▾'}
    #vn-dialog .vn-group>summary .vn-group-title{flex:1;min-width:0;overflow-wrap:anywhere}
    #vn-dialog .vn-group-count{flex:none;font-size:11px;font-weight:700;background:#f2ecfc;color:#351463;border-radius:12px;padding:3px 8px;white-space:nowrap}
    #vn-dialog .vn-group>.vn-list{padding:0 7px 7px}
    #vn-dialog .vn-history-title{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:5px 0 0;padding:7px 2px 3px;border-top:1px solid #ded8e7;font-size:13px;color:#351463}
    /* Primary filters remain visible; advanced tools no longer push the history below the fold. */
    #vn-dialog .vn-toolbar{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}
    #vn-dialog .vn-toolbar button{width:100%;min-width:0;min-height:44px;padding:5px 3px;font-size:12px;line-height:1.2;white-space:normal;overflow-wrap:anywhere}
    #vn-dialog .vn-options{border:1px solid #ded8e7;border-radius:10px;background:white;min-width:0}
    #vn-dialog .vn-options>summary{display:flex;align-items:center;gap:6px;min-height:44px;padding:8px 10px;list-style:none;cursor:pointer;color:#351463;font-size:12px;font-weight:700}
    #vn-dialog .vn-options>summary::-webkit-details-marker{display:none}
    #vn-dialog .vn-options>summary::before{content:'▸';flex:none}
    #vn-dialog .vn-options[open]>summary::before{content:'▾'}
    #vn-dialog .vn-options-label{flex:1;min-width:0;overflow-wrap:anywhere}
    #vn-dialog .vn-options-content{display:grid;gap:6px;padding:0 8px 8px;min-width:0}
    #vn-dialog .vn-options-content>.vn-toolbar{grid-template-columns:repeat(2,minmax(0,1fr))}
    #vn-dialog .vn-options-content>label.vn-status{display:grid;grid-template-columns:minmax(0,1fr);gap:4px}
    #vn-dialog .vn-options-content>label.vn-status select{width:100%;min-width:0;min-height:44px;margin:0;font-size:16px}
    #vn-dialog .vn-options-content .vn-inline{max-width:100%;white-space:normal;min-height:44px}
    #vn-dialog .vn-options-content .vn-tools>summary{min-height:44px}
    @media(max-width:340px){#vn-dialog .vn-toolbar{grid-template-columns:repeat(2,minmax(0,1fr))}}
    `;document.head.append(style);
    const header=badge.closest('header');
    if(header&&typeof ResizeObserver==='function'){const measure=()=>document.documentElement.style.setProperty('--vn-header-height',header.offsetHeight+'px');new ResizeObserver(measure).observe(header);measure();}

    const actions=make('div','','vn-actions');badge.before(actions);actions.append(badge);
    const bell=make('button','','vn-bell');bell.id='vistoria-notification-bell';bell.type='button';bell.setAttribute('aria-label','Notificações');bell.setAttribute('aria-haspopup','dialog');
    bell.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>';const count=make('strong','','vn-count');count.hidden=true;bell.append(count);actions.append(bell);
    const dialog=make('dialog');dialog.id='vn-dialog';dialog.setAttribute('aria-labelledby','vn-title');const head=make('div','','vn-head'),title=make('h2','Notificações');title.id='vn-title';const close=make('button','×','vn-close');close.type='button';close.setAttribute('aria-label','Fechar notificações');close.onclick=()=>dialog.close();head.append(title,close);const body=make('div','','vn-body'),toolbar=make('div','','vn-toolbar'),all=make('button','Todas'),unread=make('button','Não lidas'),reportsFilter=make('button','Vistorias'),hoursFilter=make('button','Apontamentos'),leaderFilter=make('button','Liderança'),criticalFilter=make('button','Críticas'),pendingFilter=make('button','Pendências'),markAll=make('button','Marcar todas como lidas','vn-mark-all'),status=make('p','','vn-status'),summary=make('div','','vn-summary'),list=make('div','','vn-list'),more=make('button','Mostrar mais','vn-more');status.setAttribute('role','status');for(const b of [all,unread,reportsFilter,hoursFilter,leaderFilter,criticalFilter,pendingFilter,markAll,more])b.type='button';toolbar.append(all,unread,pendingFilter,criticalFilter,reportsFilter,hoursFilter,leaderFilter);summary.append(status,markAll);body.append(toolbar,summary,list,more);dialog.append(head,body);document.body.append(dialog);
    let subject='',events=[],pending=new Set(),filter='all',limit=30,loading=false,last=0,message='',epoch=0,techFilter='',noticeAdmin=false,noticeRoster=[];
    let currentFollowup=null,focusedNotice='',startupNotice=null;
    let currentSmartHoursView=null,smartRequest=0,smartLoading=false,smartLast=0,searchText='',snoozed={},diagnosticRequest=0;
    let profileCurrent=null,profileRequest=0,profileLoading=false,profileLast=0;
    let opsCurrent=null,opsRequest=0,opsLoading=false,opsLast=0;
    const availabilityFilter=make('button','Disponibilidade');availabilityFilter.type='button';toolbar.append(availabilityFilter);
    const personalAvailabilityHost=make('div');const personalAvailabilityButton=make('button','Minha disponibilidade · cadastrar ausência','vn-inline');personalAvailabilityButton.type='button';personalAvailabilityHost.append(personalAvailabilityButton);toolbar.after(personalAvailabilityHost);
    let availabilityOpening=false;
    async function openPersonalAvailability(){
      account();if(availabilityOpening)return;const current=subject,version=epoch;if(!current||!navigator.onLine){message='Conecte sua conta Google para cadastrar ausências.';paint();return;}
      const existing=personalAvailabilityHost.querySelector('details');if(existing){existing.open=true;existing.scrollIntoView({block:'nearest'});return;}
      availabilityOpening=true;personalAvailabilityButton.disabled=true;
      try{await ensureGoogleSession();const {member}=await teamRequest();if(epoch!==version||weeklyOfflineSubject()!==current)return;if(member?.status!=='approved'||member.google_subject!==current)throw Error('Acesso à equipe não aprovado.');const panel=attachTeamAvailability(personalAvailabilityHost,member,{personal:true});panel.open=true;panel.scrollIntoView({block:'nearest'});}catch(e){if(epoch===version){message=e.message;paint();}}finally{availabilityOpening=false;personalAvailabilityButton.disabled=false;}
    }
    personalAvailabilityButton.onclick=()=>void openPersonalAvailability();
    const isLeaderEvent=e=>['leader_daily','leader_critical','weekly_ready','weekly_pending'].includes(e?.kind);
    const search=make('input');search.type='search';search.placeholder='Buscar OS, TAG, área ou técnico';search.setAttribute('aria-label','Buscar notificações');search.className='vn-search';toolbar.after(search);search.oninput=()=>{searchText=search.value;limit=30;if(searchText.trim())resetNoticeGroups(true);body.scrollTop=0;paint();};
    const matchesSearch=(...values)=>{const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();return norm(searchText).trim().split(/\s+/).every(term=>norm(values.join(' ')).includes(term));};
    function noticeGroup(title){
      const panel=make('details','','vn-group'),heading=make('summary'),label=make('span',title,'vn-group-title'),total=make('span','0','vn-group-count'),items=make('div','','vn-list');panel.hidden=true;items.hidden=true;heading.append(label,total);panel.append(heading,items);return {panel,items,total};
    }
    const activeGroup=noticeGroup('Registros técnicos pendentes'),smartGroup=noticeGroup('Alertas de horas'),profileGroup=noticeGroup('Alertas técnicos'),opsGroup=noticeGroup('Alertas operacionais');
    const groups=[profileGroup,opsGroup,activeGroup,smartGroup];
    const activeFollowup=activeGroup.items,smartFollowup=smartGroup.items,profileFollowup=profileGroup.items,opsFollowup=opsGroup.items;
    const historyTitle=make('h3','','vn-history-title'),historyCount=make('span','0','vn-group-count');
    historyTitle.append(make('span','Histórico de notificações'),historyCount);
    summary.after(...groups.map(g=>g.panel),historyTitle);
    function updateNoticeGroup(group,count,partial=false){
      group.panel.hidden=group.items.hidden;group.total.textContent=String(count)+(partial?' · parcial':'');group.total.setAttribute('aria-label',count+' alerta(s)'+(partial?', cobertura parcial':''));
    }
    function resetNoticeGroups(open=false){for(const group of groups)group.panel.open=open;}
    const techLabel=make('label','Filtrar técnico','vn-status'),techSelect=make('select');techSelect.setAttribute('aria-label','Filtrar notificações por técnico');techLabel.append(techSelect);techLabel.hidden=true;toolbar.after(techLabel);techSelect.onchange=()=>{techFilter=techSelect.value;limit=30;if(techFilter)resetNoticeGroups(true);body.scrollTop=0;paint();};
    const toolsPanel=make('details');toolsPanel.className='vn-tools';const toolsTitle=make('summary','Resumo e diagnóstico');const metrics=make('div','','vn-metrics'),diagnostic=make('p','Verifique a inscrição deste aparelho.','vn-status'),diagButton=make('button','Verificar notificações deste aparelho','vn-inline');diagButton.type='button';diagnostic.setAttribute('role','status');toolsPanel.append(toolsTitle,metrics,diagButton,diagnostic);summary.before(toolsPanel);
    let radarRequest=0,radarData=null,radarLoading=false,radarError='';
    const maintenanceRadarPanel=make('details');maintenanceRadarPanel.className='vn-tools';maintenanceRadarPanel.hidden=true;
    const radarTitle=make('summary','Radar inteligente de manutenção'),radarBody=make('div','','vn-metrics'),radarReload=make('button','Atualizar radar','vn-inline');radarReload.type='button';
    maintenanceRadarPanel.append(radarTitle,radarBody,radarReload);toolsPanel.after(maintenanceRadarPanel);
    // Keep the existing buttons and handlers; only relocate secondary controls.
    const noticeOptions=make('details','','vn-options'),noticeOptionsSummary=make('summary'),noticeOptionsLabel=make('span','Mais filtros e ferramentas','vn-options-label'),noticeOptionsActive=make('span','','vn-group-count'),noticeOptionsContent=make('div','','vn-options-content'),secondaryToolbar=make('div','','vn-toolbar');
    noticeOptionsActive.hidden=true;noticeOptionsSummary.append(noticeOptionsLabel,noticeOptionsActive);
    secondaryToolbar.append(reportsFilter,hoursFilter,leaderFilter,availabilityFilter);
    noticeOptionsContent.append(secondaryToolbar,techLabel,personalAvailabilityHost,toolsPanel,maintenanceRadarPanel);
    noticeOptions.append(noticeOptionsSummary,noticeOptionsContent);search.after(noticeOptions);
    let reliabilityQuery='';
    function renderReliability(data){
      const section=make('section','','vn-metrics');
      section.append(make('strong','Central de confiabilidade por equipamento'));
      if(!data.complete||data.unidentified)section.append(make('p','Cobertura parcial: '+data.missing+' vistoria(s) indisponível(is), '+data.unidentified+' ponto(s) sem área ou TAG.','vn-status'));
      const grid=make('div','','vn-stat-grid');
      for(const [name,value] of [['TAGs identificadas por área',data.equipment_count],['Com pontos críticos',data.critical_equipment],['Pontos corrigidos registrados',data.corrected_points],['Correções com dados a revisar',data.documentation_review]]){
        const cell=make('div');cell.append(make('strong',String(value)),make('small',name));grid.append(cell);
      }
      section.append(grid,make('p','Revisão de documentação: data, executante ou descrição da correção ausentes. Não comprova falta de foto nem eficácia da intervenção.','vn-status'));
      const search=make('input');search.type='search';search.placeholder='Buscar TAG, OS, área ou falha';search.setAttribute('aria-label','Buscar equipamento no radar');search.value=reliabilityQuery;search.style.width='100%';
      const list=make('div','','vn-metrics');
      function results(){
        const q=reliabilityQuery.trim().normalize('NFC').toLocaleLowerCase('pt-BR');
        const rows=(data.equipment||[]).filter(g=>!q||[g.area,g.tag,...g.equipment,...g.history.flatMap(h=>[h.os,h.problem])].some(v=>String(v||'').normalize('NFC').toLocaleLowerCase('pt-BR').includes(q)));
        list.replaceChildren(make('p',rows.length+' equipamento(s) na seleção · ordenados por criticidade','vn-status'));
        for(const g of rows.slice(0,30)){
          const item=make('details');item.append(make('summary',g.area+' · '+g.tag+' · '+g.critical+' crítico(s)'));
          item.append(make('p',g.total+' ponto(s) · '+g.open+' aberto(s) · '+g.corrected+' corrigido(s) · '+g.orders+' OS distintas','vn-status'));
          if(g.equipment.length)item.append(make('p',g.equipment.join(' / '),'vn-status'));
          if(g.documentationReview)item.append(make('p',g.documentationReview+' correção(ões) com documentação a revisar.','vn-status'));
          for(const h of g.history){
            const row=make('div','','vn-event');row.append(make('strong',[h.date||'Data não informada',h.os?'OS '+h.os:'',h.status||'Situação não informada'].filter(Boolean).join(' · ')),make('p',h.problem||'Descrição não informada','vn-status'));
            if(h.report_id){
              const btn=make('button','Abrir vistoria');btn.type='button';btn.onclick=async()=>{
                const current=subject,version=epoch;
                try{
                  if(!noticeAdmin||!current||navigator.onLine===false||weeklyOfflineSubject()!==current)throw Error('Acesso gerencial indisponível.');
                  if(!historyReady||historyBusy||busy)throw Error('Conclua a operação atual.');
                  if(activeReportId&&activeReportId!==h.report_id&&!confirm('Salvar a edição atual antes de abrir a vistoria?'))return;
                  await ensureGoogleSession();const token=accessToken;const member=(await teamRequest()).member;
                  if(member?.role!=='admin'||member?.status!=='approved'||member.google_subject!==current||version!==epoch)throw Error('Acesso não aprovado.');
                  const state=await teamState(h.report_id);if(state.report_id!==h.report_id||state.deleted_at||state.purged_at)throw Error('Vistoria indisponível.');
                  if(!(await reports()).some(r=>r.id===h.report_id)){if(teamRunning)throw Error('Sincronização em andamento. Tente novamente.');await syncTeam(true);}
                  if(token!==accessToken||version!==epoch||weeklyOfflineSubject()!==current||!(await reports()).some(r=>r.id===h.report_id))throw Error('Vistoria ainda não disponível neste aparelho.');
                  await openSavedReportReview(h.report_id);if(activeReportId===h.report_id)dialog.close();else throw Error('Não foi possível abrir a vistoria.');
                }catch(e){if(version===epoch){const msg=make('p',e.message||'Vistoria indisponível.','vn-status');row.append(msg);}}
              };row.append(btn);
            }
            item.append(row);
          }
          if(g.total>g.history.length)item.append(make('p','Histórico resumido: até 20 pontos por TAG.','vn-status'));
          list.append(item);
        }
        if(rows.length>30)list.append(make('p','Exibindo 30 resultados. Refine a pesquisa.','vn-status'));
      }
      search.oninput=()=>{reliabilityQuery=search.value;results();};section.append(search,list);
      if(data.equipment_count>data.displayed)section.append(make('p','Consulta limitada aos 200 equipamentos mais prioritários.','vn-status'));
      section.append(make('p','Base: vistorias ativas. Não representa inventário completo nem previsão de falhas.','vn-status'));
      radarBody.append(section);results();
    }
    function renderRadar(){
      maintenanceRadarPanel.hidden=!noticeAdmin||!subject;
      if(maintenanceRadarPanel.hidden){radarBody.replaceChildren();return;}
      radarReload.disabled=radarLoading||navigator.onLine===false;
      radarBody.replaceChildren();
      if(navigator.onLine===false){radarBody.append(make('p','Sem internet. Consulte o radar após reconectar.','vn-status'));return;}
      if(radarLoading){radarBody.append(make('p','Conferindo registros da equipe…','vn-status'));return;}
      if(!radarData||radarData.subject!==subject){radarBody.append(make('p',radarError||'Abra para consultar os registros atuais.','vn-status'));return;}
      const data=radarData,t=data.totals;
      if(!t)return;
      radarBody.append(make('p','Pontos de vistorias ativas · '+new Date(data.generated_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}),'vn-status'));
      const grid=make('div','','vn-stat-grid');
      for(const [name,value] of [['Críticos abertos',t.critical],['Pendentes / em acompanhamento',t.pending],['Corrigidos',t.corrected],['Sem pendência',t.clear]]){const cell=make('div');cell.append(make('strong',String(value)),make('small',name));grid.append(cell);}
      radarBody.append(grid);
      if(!data.complete||t.unknown)radarBody.append(make('p','Cobertura parcial: '+data.missing+' vistoria(s) indisponível(is); '+t.unknown+' ponto(s) com situação desconhecida. Os números são somente dos registros verificados.','vn-status'));
      for(const area of data.areas||[]){
        const row=make('div','','vn-event');row.append(make('strong',area.area),make('p',area.critical+' crítico(s) · '+area.pending+' aberto(s) · '+area.corrected+' corrigido(s)','vn-status'));
        if(Number.isFinite(area.pending_rate)){const bar=make('progress');bar.max=100;bar.value=area.pending_rate;bar.style.width='100%';bar.setAttribute('aria-label','Percentual de pontos pendentes em '+area.area);row.append(bar,make('small',area.pending_rate+'% de pontos pendentes','vn-status'));}
        radarBody.append(row);
      }
      if(data.reliability)renderReliability(data.reliability);
      const priorityData=data.priorities;
      if(priorityData?.available){
        const section=make('section','','vn-metrics');
        section.append(make('strong','Atenção operacional'));
        if(!priorityData.complete)section.append(make('p','Contagem parcial · registros indisponíveis.','vn-status'));
        const priorityGrid=make('div','','vn-stat-grid');
        for(const [name,k,color] of [['Crítica','crítica','#b91c1c'],['Alta','alta','#c2410c'],['Média','média','#854d0e'],['Baixa','baixa','#15803d'],['A definir / não aplicável','indefinida','#64748b']]){
          const cell=make('div');cell.style.borderLeft='4px solid '+color;cell.append(make('strong',String(priorityData.priority[k]??0)),make('small',name));priorityGrid.append(cell);
        }
        section.append(priorityGrid,make('strong','Prazos das pendências'));
        const deadlineGrid=make('div','','vn-stat-grid');
        for(const [name,k] of [['Vencidas','overdue'],['Vencem hoje','today'],['Próximos 7 dias','next7'],['Mais de 7 dias','later'],['Sem prazo válido','undefined']]){
          const cell=make('div');cell.append(make('strong',String(priorityData.deadlines[k]??0)),make('small',name));deadlineGrid.append(cell);
        }
        section.append(deadlineGrid,make('strong','Idade pela data da vistoria'));
        for(const [name,k] of [['Hoje','sameDay'],['1–7 dias','days1to7'],['8–15 dias','days8to15'],['16–30 dias','days16to30'],['Acima de 30 dias','over30'],['Data desconhecida','unknown']]){
          section.append(make('p',name+': '+(priorityData.age[k]??0),'vn-status'));
        }
        section.append(make('p','Idade de referência, não tempo confirmado de abertura. Prazos são dias corridos e não geram cobranças automáticas.','vn-status'));
        if(priorityData.attention_total){
          const attention=make('details');attention.append(make('summary','Lista de atenção · '+priorityData.attention_total+' ponto(s)'));
          for(const item of priorityData.attention||[]){
            const row=make('div','','vn-event');const date=item.remaining===null?'Sem prazo':item.remaining<0?'Vencida há '+(-item.remaining)+' dia(s)':item.remaining===0?'Vence hoje':'Vence em '+item.remaining+' dia(s)';
            row.append(make('strong',[item.area,item.tag].filter(Boolean).join(' · ')),make('p',[item.os?'OS '+item.os:'',item.priority,date].filter(Boolean).join(' · '),'vn-status'));attention.append(row);
          }
          if(priorityData.attention_total>(priorityData.attention||[]).length)attention.append(make('p','Exibindo os primeiros 50 pontos em ordem de prioridade.','vn-status'));
          section.append(attention);
        }
        radarBody.append(section);
      }
      radarBody.append(make('p','Ocorrências semelhantes · últimos 30 dias','vn-status'));
      if(data.similar?.available===true){
        const similar=data.similar.groups||[];
        radarBody.append(make('p',similar.length?similar.length+' grupo(s) para análise técnica.':'Nenhum grupo identificado entre os registros elegíveis.','vn-status'));
        for(const g of similar.slice(0,20))radarBody.append(make('p',g.area+' · '+g.tag+' · '+g.count+' pontos em '+g.orders+' OS distintas','vn-status'));
      }else radarBody.append(make('p','Cobertura insuficiente para comparar ocorrências.','vn-status'));
      radarBody.append(make('p','Comparação de registros ativos com data, TAG, descrição e OS identificadas. Sem diagnóstico automático de reincidência. Leitura de notificação não conta como resolução.','vn-status'));
    }
    async function loadRadar(){
      if(!noticeAdmin||!subject||radarLoading||navigator.onLine===false)return;
      const request=++radarRequest,version=epoch,current=subject;radarLoading=true;radarData=null;radarError='';renderRadar();
      try{
        await ensureGoogleSession();const token=accessToken,generation=sessionGeneration;
        const response=await fetch('/api/team-reports?radar=1',{cache:'no-store',signal:AbortSignal.timeout(65000),headers:{Authorization:'Bearer '+token}});
        const data=await response.json();
        if(request!==radarRequest||version!==epoch||weeklyOfflineSubject()!==current||token!==accessToken||generation!==sessionGeneration)return;
        if(!response.ok||data.subject!==current||!data.totals||!Array.isArray(data.areas))throw Error('Radar indisponível ou acesso não autorizado.');
        radarData=data;
      }catch{if(request===radarRequest&&version===epoch)radarError='Não foi possível confirmar os registros do radar.';}
      finally{if(request===radarRequest&&version===epoch){radarLoading=false;renderRadar();}}
    }
    radarReload.onclick=()=>void loadRadar();
    maintenanceRadarPanel.addEventListener('toggle',()=>{if(maintenanceRadarPanel.open)void loadRadar();});
    const snoozeFilter=make('button','Adiadas');snoozeFilter.type='button';secondaryToolbar.append(snoozeFilter);snoozeFilter.onclick=()=>selectFilter('snoozed');
    const cacheKey=()=>STORE+':notifications:'+subject;
    const isSnoozed=e=>e.kind!=='leader_critical'&&Number(snoozed[e.event_id])>Date.now();
    function deferEvent(e,minutes){if(!subject||weeklyOfflineSubject()!==subject||e.kind==='leader_critical'||!isUnread(e)||!events.some(x=>x.event_id===e.event_id))return;snoozed[e.event_id]=Date.now()+minutes*60000;store();paint();}
    function restoreEvent(e){if(!subject||weeklyOfflineSubject()!==subject)return;delete snoozed[e.event_id];store();paint();}
    function noticeStats(items,now=Date.now()){const week=items.filter(e=>{const t=Date.parse(e.event_at||e.sent_at);return Number.isFinite(t)&&t<=now&&now-t<=7*86400000;});return [week.length,week.filter(e=>Boolean(e.sent_at)).length,week.filter(e=>Boolean(e.read_at)).length,week.filter(e=>!e.read_at).length];}
    async function checkDevice(){account();const current=subject,version=epoch,req=++diagnosticRequest;const currentCheck=()=>req===diagnosticRequest&&version===epoch&&weeklyOfflineSubject()===current;diagButton.disabled=true;diagnostic.textContent='Verificando aparelho…';try{if(!current||!validToken())throw Error('Conecte a conta Google da equipe.');if(navigator.onLine===false)throw Error('Sem internet: não é possível confirmar a inscrição.');if(!('Notification' in window)||!('PushManager' in window)||!navigator.serviceWorker)throw Error('Este aparelho não oferece Web Push.');if(Notification.permission!=='granted')throw Error(Notification.permission==='denied'?'Permissão bloqueada no aparelho.':'Permissão ainda não concedida.');const reg=await navigator.serviceWorker.getRegistration(),sub=await reg?.pushManager?.getSubscription();if(!sub)throw Error('Inscrição ausente. Ative as notificações na aba Nuvem.');await ensureGoogleSession();if(!currentCheck())return;const token=accessToken,generation=sessionGeneration;const res=await fetch('/api/team-push',{method:'POST',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action:'status',subscription:sub.toJSON()})});const d=await res.json();if(!currentCheck()||token!==accessToken||generation!==sessionGeneration)return;if(!res.ok)throw Error('Servidor não confirmou a inscrição.');diagnostic.textContent=d.active===true?'Inscrição ativa e confirmada no servidor. Isso não comprova entrega: use o teste na aba Nuvem.':'Inscrição não confirmada. Reative as notificações na aba Nuvem.';}catch(e){if(currentCheck())diagnostic.textContent=e.message||'Não foi possível verificar.';}finally{if(currentCheck())diagButton.disabled=false;}}
    diagButton.onclick=()=>void checkDevice();
    function store(){if(subject)try{localStorage.setItem(cacheKey(),JSON.stringify({events,pending:[...pending],snoozed}));}catch{}}
    function account(){const next=weeklyOfflineSubject();if(next===subject)return;noticeOptions.open=false;resetNoticeGroups();radarRequest++;radarData=null;radarLoading=false;radarError='';reliabilityQuery='';maintenanceRadarPanel.open=false;const initial=!subject&&!!next;epoch++;subject=next;personalAvailabilityHost.querySelector('details')?.remove();events=[];pending=new Set();acknowledging.clear();snoozed={};diagnosticRequest++;diagButton.disabled=false;diagnostic.textContent='Verifique a inscrição deste aparelho.';toolsPanel.open=false;last=0;message='';techFilter='';searchText='';search.value='';noticeAdmin=false;noticeRoster=[];currentFollowup=null;smartLast=0;smartLoading=false;focusedNotice='';currentSmartHoursView=null;smartRequest++;profileCurrent=null;profileRequest++;profileLoading=false;profileLast=0;opsCurrent=null;opsRequest++;opsLoading=false;opsLast=0;if(subject)try{const c=JSON.parse(localStorage.getItem(cacheKey())||'{}');events=Array.isArray(c.events)?c.events:[];pending=new Set(Array.isArray(c.pending)?c.pending:[]);snoozed=Object.fromEntries(Object.entries(c.snoozed||{}).filter(([id,t])=>typeof id==='string'&&Number.isFinite(t)&&t>Date.now()&&t<=Date.now()+24*3600000));}catch{}if(initial&&startupNotice){focusedNotice=startupNotice.id;filter=startupNotice.filter;startupNotice=null;}else if(!initial)startupNotice=null;paint();}
    const isUnread=n=>!n.resolved_at&&!n.read_at&&!pending.has(n.event_id);
    const acknowledging=new Set();
    async function acknowledgeCritical(e){
      account();if(!subject||e.kind!=='leader_critical'||e.acknowledged_at||acknowledging.has(e.event_id)||!events.some(x=>x.event_id===e.event_id))return;
      if(navigator.onLine===false){message='Conecte à internet para confirmar ciência.';paint();return;}
      const current=subject,version=epoch,id=e.event_id;acknowledging.add(id);paint();
      try{
        await ensureGoogleSession();const token=accessToken,generation=sessionGeneration;
        const response=await fetch('/api/team-push?acknowledge=1',{method:'POST',cache:'no-store',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({id})});
        const data=await response.json();
        if(epoch!==version||weeklyOfflineSubject()!==current||token!==accessToken||generation!==sessionGeneration)return;
        if(!response.ok||data.subject!==current||data.event_id!==id||!Number.isFinite(Date.parse(data.acknowledged_at)))throw Error('Ciência não confirmada pelo servidor.');
        const event=events.find(x=>x.event_id===id);if(event)event.acknowledged_at=data.acknowledged_at;
        store();message='Ciência registrada. A pendência técnica continua independente da leitura.';void refresh(true);
      }catch(err){if(epoch===version)message=err.message||'Não foi possível registrar ciência.';}
      finally{if(epoch===version){acknowledging.delete(id);paint();}}
    }

    const fmtDate=x=>{try{return new Date(x).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'});}catch{return '';}};
    function paint(){
      const scroll=body.scrollTop;
      renderRadar();
      const n=events.filter(e=>isUnread(e)&&!isSnoozed(e)).length;const deferred=events.filter(e=>isUnread(e)&&isSnoozed(e)).length;count.textContent=n>99?'99+':String(n);count.hidden=!n;bell.setAttribute('aria-label','Notificações'+(n?' · '+n+' não lidas':''));
      availabilityFilter.setAttribute('aria-pressed',String(filter==='availability'));all.setAttribute('aria-pressed',String(filter==='all'));unread.setAttribute('aria-pressed',String(filter==='unread'));reportsFilter.setAttribute('aria-pressed',String(filter==='report'));hoursFilter.setAttribute('aria-pressed',String(filter==='hours'));leaderFilter.setAttribute('aria-pressed',String(filter==='leader'));criticalFilter.setAttribute('aria-pressed',String(filter==='critical'));pendingFilter.setAttribute('aria-pressed',String(filter==='pending'));snoozeFilter.setAttribute('aria-pressed',String(filter==='snoozed'));snoozeFilter.textContent='Adiadas'+(deferred?' ('+deferred+')':'');markAll.disabled=!events.some(isUnread);
      const stats=noticeStats(events.filter(e=>!techFilter||e.technician===techFilter));metrics.replaceChildren(make('p','Últimos 7 dias · histórico autorizado desta conta','vn-status'));const statGrid=make('div','','vn-stat-grid');for(const [idx,name] of ['Registradas','Envio registrado','Leitura confirmada','Sem leitura confirmada'].entries()){const cell=make('div');cell.append(make('strong',String(stats[idx])),make('small',name));statGrid.append(cell);}metrics.append(statGrid,make('p','Leitura não significa resolução. Envio não comprova recebimento.','vn-status'));
      status.textContent=message||(!subject?'Conecte sua conta Google na aba Nuvem.':navigator.onLine===false?'Offline · histórico salvo neste aparelho.':loading?'Atualizando histórico…':events.length?events.length+' notificações · '+n+' não lidas'+(deferred?' · '+deferred+' adiadas':''):'Nenhuma notificação registrada.');
      techLabel.hidden=!noticeAdmin;const names=[...new Set([...noticeRoster,...events.map(e=>e.technician)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));if(!names.includes(techFilter))techFilter='';const optKey=JSON.stringify(names);if(techSelect.dataset.names!==optKey){techSelect.replaceChildren(new Option('Todos os técnicos',''),...names.map(n=>new Option(n,n)));techSelect.dataset.names=optKey;}techSelect.value=techFilter;
      const extraCategory={report:'Vistorias',hours:'Apontamentos',leader:'Liderança',availability:'Disponibilidade',snoozed:'Adiadas'}[filter];
      noticeOptionsActive.textContent=[extraCategory,techFilter].filter(Boolean).join(' · ');noticeOptionsActive.hidden=!extraCategory&&!techFilter;
      smartFollowup.replaceChildren();
      const smart=currentSmartHoursView?.subject===subject&&navigator.onLine!==false&&Date.now()-currentSmartHoursView.at<120000&&['all','hours','pending'].includes(filter)?currentSmartHoursView:null;
      const smartItems=(smart?.items||[]).filter(x=>(!techFilter||x.technician===techFilter)&&matchesSearch(x.os,x.tag,x.unit,x.technician,'horas acima do planejado'));smartFollowup.hidden=!smartItems.length;
      if(smart&&!smartFollowup.hidden){
        smartFollowup.append(make('p','Alertas inteligentes · horas acima do planejado','vn-status'));
        for(const item of smartItems){
          const row=make('button','','vn-row');row.type='button';row.dataset.priority='medium';const labels=make('span','','vn-labels');
          const hh=v=>(v/60).toLocaleString('pt-BR',{maximumFractionDigits:2})+' HH';
          labels.append(make('strong','OS '+item.os+' · '+item.unit),make('small',[item.tag,item.technician].filter(Boolean).join(' · ')),make('small','Planejado: '+hh(item.planned_minutes)+' · Executado: '+hh(item.executed_minutes)),make('small','Conferência atual · abrir apontamento'));
          row.append(make('span','!','vn-symbol'),labels,make('span','›'));row.onclick=()=>{try{if(weeklyOfflineSubject()!==subject||navigator.onLine===false)throw Error('Atualize os alertas desta conta.');window.VistoriaOpenHoursNotification(item);dialog.close();}catch(err){message=err.message;paint();}};smartFollowup.append(row);
        }
      }
      opsFollowup.replaceChildren();
      const opsView=opsCurrent?.subject===subject&&navigator.onLine&&Date.now()-opsCurrent.at<150000&&['all','pending','leader','hours'].includes(filter)?opsCurrent:null;
      const opsLabels={not_executed:'OS não executada',sync:'Sincronização a verificar',conflict:'Conflito informado pelo aparelho'};
      const opsItems=(opsView?.items||[]).filter(item=>(!techFilter||item.technician===techFilter)&&matchesSearch(item.unit,item.tag,item.os,item.technician,opsLabels[item.kind],item.detail));
      opsFollowup.hidden=!opsView||(!opsItems.length&&opsView.complete);
      if(!opsFollowup.hidden){opsFollowup.append(make('p','Alertas operacionais do seu perfil · conferência atual','vn-status'));if(!opsView.complete)opsFollowup.append(make('small','Fonte indisponível ou cobertura parcial. Nenhuma cobrança presumida.','vn-status'));for(const item of opsItems){const actionable=item.kind==='not_executed'||['sync','conflict'].includes(item.kind);const row=make(actionable?'button':'div','','vn-row');if(actionable)row.type='button';row.dataset.priority='medium';const labels=make('span','','vn-labels');labels.append(make('strong',opsLabels[item.kind]),make('small',[item.unit,item.tag,item.os?'OS '+item.os:'',item.technician,item.count!=null?item.count+' ocorrência(s) informada(s)':''].filter(Boolean).join(' · ')),make('small',item.detail));row.append(make('span','!','vn-symbol'),labels);if(item.kind==='not_executed'){row.append(make('span','›'));row.onclick=()=>{try{if(opsCurrent!==opsView||weeklyOfflineSubject()!==subject||!navigator.onLine)throw Error('Atualize os alertas desta conta.');window.VistoriaOpenHoursNotification(item);dialog.close();}catch(err){message=err.message;paint();}};}else if(['sync','conflict'].includes(item.kind)){labels.append(make('small',item.own===true?(item.kind==='conflict'?'Tentar resolver e conferir neste aparelho':'Abrir diagnóstico deste aparelho'):'Consultar orientação'));row.append(make('span','›'));row.onclick=()=>{if(opsCurrent!==opsView||weeklyOfflineSubject()!==subject||!navigator.onLine){message='Atualize os alertas desta conta.';paint();return;}if(item.own!==true){message='O detalhe está no aparelho que informou o conflito. Peça ao técnico para abrir Nuvem → Detalhes da sincronização.';paint();return;}dialog.close();window.VistoriaOpenConflictDiagnostics?.(item.kind==='conflict');};}opsFollowup.append(row);}}
      profileFollowup.replaceChildren();
      const profileView=profileCurrent?.subject===subject&&navigator.onLine&&Date.now()-profileCurrent.at<150000&&['all','pending','leader'].includes(filter)&&!techFilter?profileCurrent:null;
      const profileLabels={pending:'Ponto pendente',anomaly:'Anomalia de prioridade alta ou crítica',evidence:'Revisar documentação da correção',correction:'Correção registrada',recurrence:'Possível reincidência'};
      const profileItems=(profileView?.items||[]).filter(item=>matchesSearch(item.area,item.tag,item.os,profileLabels[item.kind],item.detail));
      profileFollowup.hidden=!profileView||(!profileItems.length&&profileView.complete);
      if(!profileFollowup.hidden){profileFollowup.append(make('p','Alertas técnicos do seu perfil · conferência atual','vn-status'));if(!profileView.complete)profileFollowup.append(make('small','Cobertura parcial ou indisponível. Não presume ausência de pendências.','vn-status'));for(const item of profileItems){const row=make('button','','vn-row');row.type='button';row.dataset.priority=item.kind==='anomaly'?'high':'medium';const labels=make('span','','vn-labels');labels.append(make('strong',profileLabels[item.kind]),make('small',[item.area,item.tag,item.os?'OS '+item.os:''].filter(Boolean).join(' · ')),make('small',item.detail));row.append(make('span','!','vn-symbol'),labels,make('span','›'));row.onclick=()=>{if(profileCurrent!==profileView||weeklyOfflineSubject()!==subject||!navigator.onLine){message='Atualize os alertas desta conta.';paint();return;}void openEvent({kind:'report',available:true,report_id:item.report_id});};profileFollowup.append(row);}}
      activeFollowup.replaceChildren();const follow=currentFollowup?.subject===subject&&navigator.onLine&&Date.now()-currentFollowup.at<120000&&['all','pending'].includes(filter)?currentFollowup.notices.filter(x=>(!techFilter||x.technician===techFilter)&&matchesSearch(x.os,x.tag,x.unit,x.technician,'registros técnicos pendentes')):[];activeFollowup.hidden=!follow.length; if(follow.length){activeFollowup.append(make('p','Acompanhamento atual · '+currentFollowup.unit,'vn-status'));for(const item of follow){const row=make('button','','vn-row');row.type='button';row.dataset.priority='medium';const sym=make('span','!','vn-symbol'),labels=make('span','','vn-labels');labels.append(make('strong','Registros técnicos pendentes'),make('small',item.technician+' · '+item.count+' OS · '+item.unit),make('small','Abrir primeira OS pendente · lançamento não bloqueado'));row.append(sym,labels,make('span','›'));row.onclick=()=>{try{window.VistoriaOpenHoursNotification(item);dialog.close();}catch(e){message=e.message;paint();}};activeFollowup.append(row);}}
      updateNoticeGroup(activeGroup,follow.length);updateNoticeGroup(smartGroup,smartItems.length);updateNoticeGroup(profileGroup,profileItems.length,!!profileView&&!profileView.complete);updateNoticeGroup(opsGroup,opsItems.length,!!opsView&&!opsView.complete);
      const rows=events.filter(x=>(filter==='snoozed'?isUnread(x)&&isSnoozed(x):!isSnoozed(x))&&(!noticeAdmin||!techFilter||x.technician===techFilter)&&matchesSearch(x.os,x.tag,x.unit,x.technician,x.kind==='leader_critical'?'pendência crítica':x.kind==='weekly_pending'?'pendências de lançamento de horas':x.kind==='weekly_ready'?'nova programação semanal '+String(x.payload?.week||''):x.kind==='leader_daily'?'resumo diário':x.kind==='report'?'nova vistoria':x.kind==='availability'?['disponibilidade',x.payload?.title,x.payload?.absence,x.payload?.start_date,x.payload?.end_date].join(' '):'apontamento de horas')&&(filter==='all'||(filter==='unread'?isUnread(x):filter==='leader'?isLeaderEvent(x):filter==='critical'?x.kind==='leader_critical':filter==='pending'?false:filter==='snoozed'?true:x.kind===filter)));list.replaceChildren();historyCount.textContent=String(rows.length);historyTitle.hidden=filter==='pending';
      let dayGroup='';for(const e of rows.slice(0,limit)){
        const d=new Date(e.event_at||e.sent_at),day=Number.isFinite(+d)?d.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'long'}):'Sem data';if(day!==dayGroup){dayGroup=day;list.append(make('p',day,'vn-day'));}
        const row=make('button','','vn-row');row.type='button';row.dataset.unread=String(isUnread(e));row.dataset.eventId=e.event_id;
        const pendingLaunch=e.kind==='weekly_pending',weekly=e.kind==='weekly_ready',daily=e.kind==='leader_daily',critical=e.kind==='leader_critical',availability=e.kind==='availability',p=e.payload||{};row.dataset.priority=critical?'high':daily||availability||weekly||pendingLaunch?'summary':e.kind==='hours'?'hours':'report';
        const sym=make('span',pendingLaunch?'!':weekly?'▦':daily?'▥':critical?'!':availability?'◉':e.kind==='report'?'▤':'◷','vn-symbol');sym.setAttribute('aria-hidden','true');
        const headingText=pendingLaunch?'Pendências de lançamento de horas':weekly?'Nova programação semanal':availability?(p.title||'Disponibilidade atualizada'):daily?'Resumo diário da equipe':critical?(e.resolved_at?'Pendência crítica encerrada':p.escalated?'Escalonamento · pendência crítica':'Pendência crítica'):e.kind==='report'?'Nova vistoria':'Apontamento de horas';
        const detailText=pendingLaunch?[e.unit,p.count+' OS programadas sem horas registradas','Conferência a partir das 15h30'].join(' · '):weekly?[e.unit,'Semana de '+String(p.week||'').split('-').reverse().join('/'),p.planned+' programadas',p.corrective+' corretivas'].join(' · '):availability?[e.technician,p.absence,[p.start_date,p.end_date].map(d=>String(d||'').split('-').reverse().join('/')).join(' a ')].filter(Boolean).join(' · '):daily?[e.unit,p.executed==null?'Apontamentos ainda não confirmados':p.executed+' OS executada(s)',p.hh_minutes!=null?(p.hh_minutes/60).toLocaleString('pt-BR',{maximumFractionDigits:2})+' HH':'',p.technicians!=null?p.technicians+' técnico(s)':''].filter(Boolean).join(' · '):critical?[e.unit,p.count+' ponto(s) crítico(s)',e.os?'OS '+e.os:'',e.tag].filter(Boolean).join(' · '):[e.technician,e.unit,e.os?'OS '+e.os:'',e.tag].filter(Boolean).join(' · ')||'Registro da equipe';
        const labels=make('span','','vn-labels'),heading=make('strong',headingText),detail=make('small',detailText),when=make('small',fmtDate(e.event_at||e.sent_at)+(e.sent_at?'':isLeaderEvent(e)?' · Disponível na central':' · Aviso no celular pendente')+(e.available?'':' · registro indisponível'));labels.append(heading,detail);
        if(pendingLaunch)labels.append(make('small','Confira os apontamentos da equipe; aviso não atribui responsabilidade individual.'));
        if(weekly)labels.append(make('small','Programadas e corretivas liberadas · histórico anterior preservado'));
        if(availability&&['registered','before_start','started'].includes(p.phase))labels.append(make('small','Confira a cobertura e remaneje as OS quando necessário.'));
        if(daily){labels.append(make('small',p.coverage_confirmed?p.completed+' vistoria(s) concluída(s) · '+p.pending+' OS sem vistoria concluída':'Cobertura de relatórios não confirmada · sem cobrança presumida'));if(p.source_at)labels.append(make('small','Planilha conferida até '+fmtDate(p.source_at)));labels.append(make('small','Consultar painel atual da área'));}
        if(critical)labels.append(make('small',e.resolved_at?'Encerramento documentado em '+fmtDate(e.resolved_at):p.escalated?'Cobrança escalonada · ponto ainda aberto':'Prioridade alta · situação na última verificação · abrir vistoria','vn-priority'));
        labels.append(when);if(pending.has(e.event_id))labels.append(make('small','Leitura aguardando sincronização'));else if(e.read_at)labels.append(make('small','Leitura confirmada em '+fmtDate(e.read_at)));if(isSnoozed(e))labels.append(make('small','Adiada neste aparelho até '+fmtDate(snoozed[e.event_id])));if(e.kind==='leader_critical')labels.append(make('small',e.acknowledged_at?'Ciência confirmada em '+fmtDate(e.acknowledged_at):e.resolved_at?'Cobrança encerrada':'Aguardando confirmação de ciência'));row.append(sym,labels,make('span','›'));row.onclick=()=>void openEvent(e);const wrap=make('div','','vn-event');wrap.append(row);if(isUnread(e)){const controls=make('div','','vn-event-controls');const read=make('button','Confirmar leitura','vn-inline');read.type='button';read.onclick=()=>mark([e.event_id]);controls.append(read);if(e.kind!=='leader_critical'){const later=make('button',isSnoozed(e)?'Mostrar agora':'Adiar 1 h','vn-inline');later.type='button';later.onclick=()=>isSnoozed(e)?restoreEvent(e):deferEvent(e,60);controls.append(later);}wrap.append(controls);}if(e.kind==='leader_critical'&&!e.resolved_at&&!e.acknowledged_at){const controls=make('div','','vn-event-controls');const ack=make('button',acknowledging.has(e.event_id)?'Confirmando…':'Confirmar ciência','vn-inline');ack.type='button';ack.disabled=acknowledging.has(e.event_id)||navigator.onLine===false;ack.onclick=()=>void acknowledgeCritical(e);controls.append(ack);wrap.append(controls);}list.append(wrap);
      }if(!rows.length&&smartFollowup.hidden&&activeFollowup.hidden&&profileFollowup.hidden&&opsFollowup.hidden)list.append(make('p',filter==='pending'?'Nenhuma pendência disponível nesta conferência. Isso não confirma ausência de pendências.':filter==='unread'?'Nenhuma notificação não lida.':filter==='snoozed'?'Nenhuma notificação adiada neste aparelho.':'Nenhuma notificação nesta categoria.','vn-status'));more.hidden=rows.length<=limit;body.scrollTop=scroll;if(focusedNotice&&dialog.open){const index=rows.findIndex(e=>e.event_id===focusedNotice);if(index>=limit){limit=index+1;paint();return;}const target=[...list.querySelectorAll('[data-event-id]')].find(el=>el.dataset.eventId===focusedNotice);if(target){focusedNotice='';target.scrollIntoView({block:'nearest'});target.focus({preventScroll:true});}}
    }
    async function api(method,ids){
      await ensureGoogleSession();const token=accessToken,generation=sessionGeneration;
      const res=await fetch('/api/team-push?history=1',{method,cache:'no-store',signal:AbortSignal.timeout(45000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify({ids})}:{})});
      const d=await res.json();if(token!==accessToken||generation!==sessionGeneration)throw Error('Conta alterada.');if(!res.ok||d.error)throw Error(d.error||'Histórico indisponível.');return d;
    }
    async function refresh(force=false){
      account();if(loading||navigator.onLine===false||!subject||!validToken()||(!force&&Date.now()-last<45000))return;
      loading=true;last=Date.now();message='';const current=subject,version=epoch;paint();
      try{for(const ids of [...pending].reduce((a,x,i)=>{if(i%500===0)a.push([]);a[a.length-1].push(x);return a;},[])){
        const d=await api('POST',ids);if(epoch!==version||d.subject!==current)throw Error('Conta alterada.');for(const id of ids){pending.delete(id);const e=events.find(x=>x.event_id===id);if(e&&!e.read_at)e.read_at=new Date().toISOString();}store();
      }
      const d=await api('GET');if(epoch!==version||d.subject!==current)throw Error('Conta alterada.');if(!Array.isArray(d.events))throw Error('Histórico inválido.');events=d.availabilityIncomplete?[...d.events.filter(e=>e.kind!=='availability'),...events.filter(e=>e.kind==='availability')].sort((a,b)=>String(b.event_at||'').localeCompare(String(a.event_at||''))):d.events;if(d.availabilityIncomplete)message='Histórico de disponibilidade temporariamente indisponível.';const unreadIds=new Set(events.filter(isUnread).map(e=>e.event_id));snoozed=Object.fromEntries(Object.entries(snoozed).filter(([id,t])=>unreadIds.has(id)&&t>Date.now()));store();
      }catch(e){if(epoch===version)message='Não foi possível atualizar. Histórico local preservado.';}finally{loading=false;paint();if(epoch!==version)void refresh(true);}
    }
    function mark(ids){if(!subject||weeklyOfflineSubject()!==subject)return;for(const id of ids){if(events.some(e=>e.event_id===id)){pending.add(id);delete snoozed[id];}}store();paint();void refresh(true);}
    async function openEvent(e){
      const current=subject,version=epoch;if(!current||!e.available){message='O registro original não está mais disponível.';paint();return;}
      if(e.kind==='hours'&&typeof window.VistoriaOpenHoursNotification!=='function'){message='Atualize o aplicativo para abrir o apontamento.';paint();return;}
      try{
        if(e.kind==='availability'){mark([e.event_id]);return;}
        if(e.kind==='report'||e.kind==='leader_critical'){
          if(!historyReady||historyBusy||busy)throw Error('Conclua a operação atual antes de abrir a vistoria.');
          if(activeReportId&&activeReportId!==e.report_id&&!confirm('Salvar a edição atual antes de abrir a vistoria?'))return;
          if(navigator.onLine!==false){await ensureGoogleSession();const token=accessToken;const member=(await teamRequest()).member;if(member?.status!=='approved'||member.google_subject!==current)throw Error('Acesso não aprovado.');const state=await teamState(e.report_id);if(state.report_id!==e.report_id||state.deleted_at||state.purged_at)throw Error('Vistoria indisponível.');if(!(await reports()).some(r=>r.id===e.report_id)){if(teamRunning)throw Error('Sincronização em andamento. Tente novamente.');await syncTeam(true);}if(token!==accessToken||epoch!==version)throw Error('Conta alterada.');}
          if(epoch!==version||weeklyOfflineSubject()!==current||!(await reports()).some(r=>r.id===e.report_id))throw Error('Vistoria ainda não disponível neste aparelho.');
          await openSavedReportReview(e.report_id);if(activeReportId!==e.report_id)throw Error('Não foi possível abrir a vistoria.');
        }else if(['weekly_ready','weekly_pending'].includes(e.kind)){if(epoch!==version||weeklyOfflineSubject()!==current)throw Error('Conta alterada.');if(typeof window.VistoriaOpenWeeklyReady!=='function')throw Error('Atualize o aplicativo para abrir a programação.');window.VistoriaOpenWeeklyReady(e);}else if(e.kind==='leader_daily'){if(epoch!==version||weeklyOfflineSubject()!==current)throw Error('Conta alterada.');if(typeof window.VistoriaOpenLeaderSummary!=='function')throw Error('Atualize o aplicativo para abrir o painel.');window.VistoriaOpenLeaderSummary(e);}else{if(epoch!==version||weeklyOfflineSubject()!==current)throw Error('Conta alterada.');window.VistoriaOpenHoursNotification(e);}
        if(epoch===version){mark([e.event_id]);dialog.close();}
      }catch(err){if(epoch===version){message=err.message||'Não foi possível abrir a notificação.';paint();}}
    }
    async function refreshProfileOps(force=false){
      account();if(opsLoading||!subject||!navigator.onLine||!validToken()||(!force&&Date.now()-opsLast<90000))return;
      const version=epoch,current=subject,request=++opsRequest;opsLoading=true;opsLast=Date.now();
      const valid=()=>request===opsRequest&&version===epoch&&weeklyOfflineSubject()===current;
      try{await ensureGoogleSession();if(!valid())return;const token=accessToken,generation=sessionGeneration;const res=await fetch('/api/team-push?profileOps=1',{cache:'no-store',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token}});const data=await res.json();if(!valid()||token!==accessToken||generation!==sessionGeneration)return;
        if(!res.ok||data.subject!==current)throw Error('Conferência indisponível');
        opsCurrent=data.configured===false?null:{subject:current,at:Date.now(),complete:data.available===true&&data.weekly_available===true&&data.sync_available===true,items:data.available===true&&Array.isArray(data.items)?data.items.filter(x=>['not_executed','sync','conflict'].includes(x.kind)):[]};
      }catch{if(valid())opsCurrent={subject:current,at:Date.now(),complete:false,items:[]};}finally{if(valid()){opsLoading=false;paint();}}
    }
    async function refreshProfileCurrent(force=false){
      account();if(profileLoading||!subject||!navigator.onLine||!validToken()||(!force&&Date.now()-profileLast<90000))return;
      const version=epoch,current=subject,request=++profileRequest;profileLoading=true;profileLast=Date.now();
      const valid=()=>request===profileRequest&&version===epoch&&weeklyOfflineSubject()===current;
      try{await ensureGoogleSession();if(!valid())return;const token=accessToken,generation=sessionGeneration;const res=await fetch('/api/team-reports?profileNotices=1',{cache:'no-store',signal:AbortSignal.timeout(55000),headers:{Authorization:'Bearer '+token}});const data=await res.json();if(!valid()||token!==accessToken||generation!==sessionGeneration)return;
        if(!res.ok||data.subject!==current)throw Error('Conferência indisponível');
        profileCurrent=data.configured===false?null:{subject:current,at:Date.now(),complete:data.available===true&&data.complete===true,items:data.available===true&&Array.isArray(data.items)?data.items.filter(x=>['pending','anomaly','evidence','correction','recurrence'].includes(x.kind)&&/^[A-Za-z0-9_-]{1,100}$/.test(x.report_id)):[]};
      }catch{if(valid())profileCurrent={subject:current,at:Date.now(),complete:false,items:[]};}finally{if(valid()){profileLoading=false;paint();}}
    }
    async function refreshSmartCurrent(force=false){
      account();if(smartLoading||!subject||navigator.onLine===false||!validToken()||(!force&&Date.now()-smartLast<45000))return;
      const version=epoch,current=subject,request=++smartRequest;smartLoading=true;smartLast=Date.now();
      try{
        await ensureGoogleSession();const token=accessToken,generation=sessionGeneration;
        const res=await fetch('/api/team-push?smart=1',{cache:'no-store',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token}});
        const data=await res.json();
        if(request!==smartRequest||version!==epoch||weeklyOfflineSubject()!==current||token!==accessToken||generation!==sessionGeneration)return;
        if(res.ok&&data.subject===current&&data.available===true&&Array.isArray(data.items))currentSmartHoursView={subject:current,at:Date.now(),items:data.items.filter(x=>x.kind==='excess_hours'&&Number.isFinite(x.planned_minutes)&&Number.isFinite(x.executed_minutes)&&x.executed_minutes>x.planned_minutes)};else currentSmartHoursView=null;
      }catch{if(request===smartRequest&&version===epoch)currentSmartHoursView=null;}finally{if(request===smartRequest&&version===epoch){smartLoading=false;paint();}}
    }
    bell.onclick=()=>{account();resetNoticeGroups();noticeOptions.open=false;filter='all';searchText='';search.value='';limit=30;message='';body.scrollTop=0;paint();if(!dialog.open)dialog.showModal();void refresh(true);void refreshSmartCurrent(true);void refreshProfileCurrent(true);void refreshProfileOps(true);const version=epoch,current=subject;if(current&&navigator.onLine&&validToken())void (async()=>{try{const {member}=await teamRequest();if(epoch!==version||weeklyOfflineSubject()!==current)return;noticeAdmin=member?.role==='admin'&&member?.status==='approved';if(noticeAdmin){const {members=[]}=await teamRequest('GET',null,true);if(epoch!==version||weeklyOfflineSubject()!==current)return;noticeRoster=members.filter(m=>m.status==='approved').map(m=>m.technician_name).filter(Boolean);}paint();}catch{if(epoch===version){noticeAdmin=false;noticeRoster=[];techFilter='';paint();}}})();};
    const selectFilter=value=>{filter=value;resetNoticeGroups(value==='pending');limit=30;body.scrollTop=0;paint();};all.onclick=()=>selectFilter('all');availabilityFilter.onclick=()=>selectFilter('availability');unread.onclick=()=>selectFilter('unread');reportsFilter.onclick=()=>selectFilter('report');hoursFilter.onclick=()=>selectFilter('hours');leaderFilter.onclick=()=>selectFilter('leader');criticalFilter.onclick=()=>selectFilter('critical');pendingFilter.onclick=()=>{selectFilter('pending');void refreshSmartCurrent();};const loadMore=()=>{if(more.hidden)return;limit+=30;paint();};more.onclick=loadMore;body.addEventListener('scroll',()=>{if(dialog.open&&!more.hidden&&body.scrollTop>0&&body.scrollHeight-body.clientHeight-body.scrollTop<120)loadMore();},{passive:true});markAll.onclick=()=>mark(events.filter(e=>isUnread(e)&&(!noticeAdmin||!techFilter||e.technician===techFilter)).map(e=>e.event_id));
    document.addEventListener('vistoria-followup-current',e=>{account();const d=e.detail;if(d?.subject!==subject||!Array.isArray(d.notices))return;currentFollowup=d; if(dialog.open)paint();});
    window.addEventListener('vistoria-weekly-account',()=>{account();void refresh(true);});window.addEventListener('online',()=>{void refresh(true);if(dialog.open)void refreshSmartCurrent(true);});window.addEventListener('offline',()=>{smartRequest++;smartLoading=false;currentSmartHoursView=null;profileRequest++;profileLoading=false;profileCurrent=null;opsRequest++;opsLoading=false;opsCurrent=null;paint();});
    document.addEventListener('vistoria-availability-changed',e=>{const current=e.detail?.subject;if(!current||current!==weeklyOfflineSubject())return;void refresh(true);void (async()=>{try{await ensureGoogleSession();if(weeklyOfflineSubject()!==current)return;await fetch('/api/team-push?availabilityDispatch=1',{method:'POST',cache:'no-store',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+accessToken}});}catch{}})();});
    document.addEventListener('vistoria-google-status',()=>void refresh());document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh(true);});
    function openAvailabilityNotice(id){if(!/^availability:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(String(id||'')))return;bell.click();filter='availability';focusedNotice=id;if(!subject)startupNotice={id,filter:'availability'};paint();void refresh(true);}
    function openLeaderNotice(id){if(!/^leader:[0-9a-f]{64}$/.test(String(id||'')))return;bell.click();filter='leader';focusedNotice=id;if(!subject)startupNotice={id,filter:'leader'};paint();void refresh(true);}
    function openHoursNotice(id){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(String(id||'')))return;bell.click();filter='hours';focusedNotice='hours:'+id;if(!subject)startupNotice={id:focusedNotice,filter:'hours'};const existing=events.find(e=>e.event_id===focusedNotice);if(existing&&isSnoozed(existing))restoreEvent(existing);paint();void refresh(true);}
    navigator.serviceWorker?.addEventListener('message',e=>{if(e.data?.type==='VISTORIA_AVAILABILITY_NOTIFICATION_OPEN')openAvailabilityNotice(e.data.noticeId);else if(e.data?.type==='VISTORIA_LEADER_NOTIFICATION_OPEN')openLeaderNotice(e.data.noticeId);else if(e.data?.type==='VISTORIA_HOURS_NOTIFICATION_OPEN'&&e.data.jobId)openHoursNotice(e.data.jobId);else if(['VISTORIA_NOTIFICATION_OPEN','VISTORIA_HOURS_NOTIFICATION_OPEN','VISTORIA_RESUME'].includes(e.data?.type))void refresh(true);});
    try{const url=new URL(location.href),id=url.searchParams.get('leaderNotice'),hh=url.searchParams.get('hoursNotice'),av=url.searchParams.get('availabilityNotice');if(id||hh||av){url.searchParams.delete('availabilityNotice');url.searchParams.delete('leaderNotice');url.searchParams.delete('hoursNotice');history.replaceState(history.state,'',url.pathname+url.search+url.hash);if(av)openAvailabilityNotice(av);else if(id)openLeaderNotice(id);else openHoursNotice(hh);}}catch{}
    setInterval(()=>{if(!document.hidden){void refresh();if(dialog.open){paint();void refreshSmartCurrent();void refreshProfileCurrent();void refreshProfileOps();}}},90000);account();void refresh(true);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setupNotificationCenter,{once:true});else setupNotificationCenter();
  document.addEventListener('vistoria-dirty',()=>{editorProjection=null;});
  window.VistoriaEditorView={remember:rememberEditorProjection,rememberSaved:rememberDurableEditor,source:consultationSource,beginPoint:beginPointConsultation,finishPoint:finishPointConsultation};
  window.VistoriaLibraryAuthorize=async(refresh,status,pendingIds=[])=>{await ensureGoogleSession();const t=accessToken,g=sessionGeneration;const response=await window.VistoriaLibraryRequest('GET',null,'?authorize=1');const d=await response.json();if(!window.gapi)await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://apis.google.com/js/api.js';s.onload=resolve;s.onerror=()=>reject(Error('Google Picker indisponível'));document.head.append(s);});await new Promise((resolve,reject)=>window.gapi.load('picker',{callback:resolve,onerror:()=>reject(Error('Google Picker indisponível')),timeout:10000,ontimeout:()=>reject(Error('Tempo limite do Google Picker'))}));if(t!==accessToken||g!==sessionGeneration)throw Error('Conta alterada');const p=window.google.picker,view=new p.DocsView(p.ViewId.DOCS).setMode(p.DocsViewMode.LIST).setMimeTypes('application/pdf,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');const ids=[...new Set(pendingIds)].filter(id=>typeof id==='string'&&/^[A-Za-z0-9_-]{10,200}$/.test(id));if(ids.length&&typeof view.setFileIds==='function')view.setFileIds(ids.join(','));else view.setParent(d.folderId);new p.PickerBuilder().addView(view).enableFeature(p.Feature.MULTISELECT_ENABLED).setOAuthToken(t).setDeveloperKey(d.developerKey).setAppId(d.appId).setOrigin(location.origin).setLocale('pt_BR').setTitle('Selecione todos os manuais pendentes e confirme').setCallback(async r=>{if(r.action!==p.Action.PICKED||t!==accessToken||g!==sessionGeneration)return;status('Conferindo autorização de '+(r.docs?.length||0)+' documentos selecionados…');await refresh();}).build().setVisible(true);};
  window.VistoriaLibraryRequest=async(method='GET',body=null,query='')=>{await ensureGoogleSession();const t=accessToken,g=sessionGeneration;const r=await fetch('/api/technical-library'+query,{method,cache:'no-store',signal:AbortSignal.timeout(90000),headers:{Authorization:'Bearer '+t,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});if(t!==accessToken||g!==sessionGeneration)throw Error('Conta alterada');if(!r.ok){const d=await r.json().catch(()=>({}));const error=Error(d.error||'Biblioteca indisponível');error.status=r.status;throw error;}return r;};
  window.VistoriaGoogleDrive={currentInspectionAreas:()=>queueMember?.status==='approved'&&queueMember.google_subject===weeklyOfflineSubject()&&!queueMember.professional_profile?.all_areas?structuredClone(queueMember.professional_profile?.areas||[]):[],currentTechnician:()=>queueMember?.status==='approved'&&queueMember.google_subject===weeklyOfflineSubject()?String(queueMember.technician_name||'').trim():'',teamIndicatorTrend,canReadIndicatorTrend:()=>validToken(),indicatorSession:()=>sessionGeneration,weeklyOfflineSubject,sync,disconnect,reviewTechnical,weeklyRequest,weeklyFindInspection,weeklyReceiveInspection,weeklyInspectionBadges,markPdfLocal:rememberLocalCopy,receiveForPdf:async()=>{await syncTeam(true);await sync(true);},setUpdatePriority:value=>{appUpdatePriority=!!value;if(!appUpdatePriority){schedule(500);scheduleTeamSync(500);void checkFrontSync();}},isReportSyncBusy:()=>running||teamRunning||fullSyncRunning,isSyncBusy:()=>running||teamRunning||fullSyncRunning||frontCheckRunning||frontPermissionBusy||areaSyncRunning||equipmentSyncRunning||connecting||!!sessionCheck,getState:()=>({enabled,folderId,lastStatus,hadErrors})};
})();
