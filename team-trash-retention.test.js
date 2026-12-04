import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizedCron,purgeExpired} from './api/team-trash-retention.mjs';
import {adminPurgeSelection} from './api/team-reports.mjs';
import {validTrashFile} from './team-drive.mjs';
test('limpeza exige segredo válido',()=>{const secret='x'.repeat(64);assert.equal(authorizedCron({method:'GET',headers:{authorization:'Bearer '+secret}},secret),true);assert.equal(authorizedCron({method:'GET',headers:{}},secret),false);assert.equal(authorizedCron({method:'POST',headers:{authorization:'Bearer '+secret}},secret),false);});
test('validação recusa pasta, propriedade alheia e arquivo de outra vistoria',()=>{const meta={mimeType:'application/json',ownedByMe:true,capabilities:{canDelete:true},parents:['folder'],name:'vistoria_report-001.json'};assert.equal(validTrashFile(meta,'folder','report-001','report'),true);assert.equal(validTrashFile({...meta,name:'vistoria_other.json'},'folder','report-001','report'),false);assert.equal(validTrashFile({...meta,mimeType:'application/vnd.google-apps.folder'},'folder','report-001','report'),false);assert.equal(validTrashFile({...meta,ownedByMe:false},'folder','report-001','report'),false);});
test('registra fotos antes de apagar e recusa vistoria ativa',async()=>{const calls=[],task={report_id:'report-001',file_id:'file-001',kind:'report'};let active=false,recent=false;const db=async(path,options={})=>{calls.push([path,options]);if(path.includes('expire_trash'))return 1;if(path.includes('done_at=is.null&select'))return [task];if(path.includes('report_id=eq.')&&path.includes('select=report_id,purged_at'))return [{purged_at:active?null:'2026-01-01',deleted_at:recent?new Date().toISOString():'2025-12-01'}];if(path.includes('report_id=neq.'))return [];return null;};const inspect=async()=>({photos:['photo-001']});const remove=async()=>{assert.ok(calls.some(([p])=>p.includes('on_conflict=report_id,file_id')));calls.push(['DELETE']);};assert.equal((await purgeExpired({db,inspect,remove})).deleted,1);active=true;calls.length=0;const result=await purgeExpired({db,inspect,remove});assert.equal(result.deleted,0);assert.equal(result.failed,1);assert.ok(!calls.some(([p])=>p==='DELETE'));active=false;recent=true;calls.length=0;assert.equal((await purgeExpired({db,inspect,remove})).deleted,0);assert.ok(!calls.some(([p])=>p==='DELETE'));});

test('exclusão administrativa valida identidade, confirmação e revisões sem tocar nos registros ativos',async()=>{
 const items=[{report_id:'a',revision:2},{report_id:'b',revision:3}],body={items,confirm:'EXCLUIR'},admin={role:'admin',status:'approved',google_subject:'admin'},calls=[];
 const db=async(path,opts)=>{calls.push([path,JSON.parse(opts.body)]);return 2;};
 assert.equal((await adminPurgeSelection({...admin,role:'technician'},body,db)).status,403);
 assert.equal((await adminPurgeSelection(admin,{...body,confirm:false},db)).status,400);
 assert.equal((await adminPurgeSelection(admin,{...body,items:[items[0],items[0]]},db)).status,400);
 assert.equal(calls.length,0);
 assert.equal((await adminPurgeSelection(admin,body,db)).body.count,2);
 assert.deepEqual(calls[0],['rpc/vistoria_admin_purge_trash',{p_actor_subject:'admin',p_items:items}]);
 assert.equal((await adminPurgeSelection(admin,body,async()=>{throw Error('revisão mudou')})).status,409);
});
test('limpeza de arquivo recente somente quando exclusão administrativa já confirmada',async()=>{
 const task={report_id:'a',file_id:'f',kind:'report'};let removed=0;
 const db=async path=>path.includes('done_at=is.null&select')?[task]:path.includes('select=report_id,purged_at')?[{purged_at:new Date().toISOString(),deleted_at:new Date().toISOString(),purge_requested_by:'admin'}]:path.includes('report_id=neq.')?[]:null;
 const r=await purgeExpired({db,inspect:async()=>({}),remove:async()=>{removed++}});
 assert.equal(r.deleted,1);assert.equal(removed,1);
});
