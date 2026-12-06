import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeProfile,inProfileScope,canReceiveProfileNotice,canManageProfiles,NOTICE_TYPES} from './professional-profile-core.mjs';

const m={status:'approved',google_subject:'synthetic-user',role:'technician'};
test('coordenação inclui áreas futuras e todas as notificações especiais',()=>{
 assert.equal(normalizeProfile({job:'coordination',all_areas:false,areas:['BV']}).all_areas,true);
 assert.equal(inProfileScope({job:'coordination'},'Área nova'),true);
 for(const kind of NOTICE_TYPES)assert.equal(canReceiveProfileNotice(m,{job:'coordination',notices:{[kind]:false}},{kind,area:'Área nova'}),true);
});
test('engenharia e inspetor respeitam escopo e categoria',()=>{
 assert.equal(canReceiveProfileNotice(m,{job:'engineering',areas:['BV']},{kind:'anomaly',area:'bv'}),true);
 assert.equal(canReceiveProfileNotice(m,{job:'engineering',areas:['BV']},{kind:'anomaly',area:'DW'}),false);
 assert.equal(canReceiveProfileNotice(m,{job:'inspector',all_areas:true},{kind:'evidence',area:'DW'}),true);
 assert.equal(inProfileScope({job:'engineering'},'BV'),false);
});
test('técnico recebe somente eventos próprios; líder aceita personalização',()=>{
 assert.equal(canReceiveProfileNotice(m,{}, {kind:'pending',subject:m.google_subject}),true);
 assert.equal(canReceiveProfileNotice(m,{}, {kind:'pending',subject:'other'}),false);
 assert.equal(canReceiveProfileNotice(m,{job:'leader',areas:['BV'],notices:{daily:false}},{kind:'daily',area:'BV'}),false);
});
test('função profissional não concede administração, e bloqueio impede entrega',()=>{
 assert.equal(canManageProfiles(m),false);
 assert.equal(canManageProfiles({...m,role:'admin'}),true);
 assert.equal(canManageProfiles({...m,role:'admin',status:'blocked'}),false);
 assert.equal(canReceiveProfileNotice({...m,status:'blocked'},{job:'coordination'},{kind:'critical'}),false);
 assert.equal(canReceiveProfileNotice(m,{job:'coordination'},{kind:'unknown'}),false);
});
test('configuração malformada é recusada',()=>{
 for(const input of [{job:'admin'},{job:'engineering',all_areas:'true'},{areas:['']},{notices:{critical:'yes'}},{notices:{unknown:true}}])assert.throws(()=>normalizeProfile(input));
});

test('current technical alerts respect personal ownership, shared areas and enabled categories',async()=>{
 const {reportNoticePoints,profileCurrentNotices}=await import('./professional-current-notices.mjs');
 const doc={meta:{reportArea:'BV',date:'2026-12-07',workOrder:'OS1'},records:[
 {pointId:'point-0001',tag:'TAG1',status:'Pendente',priority:'Alta',problem:'Falha'},
 {pointId:'point-0002',tag:'TAG2',status:'Corrigido',completionDate:'2026-12-07',completionWork:'Ajuste',completionBy:'Teste',photos:[]},
 {pointId:'point-0003',tag:'TAG3',area:'DW',status:'Pendente',priority:'Crítica'},
 {pointId:'point-0004',tag:'TAG4',status:'Corrigido',completionDate:'2026-12-07',completionWork:'Ajuste',completionBy:'Teste',photos:[{teamPhotoIndex:1,caption:'Depois'}]}
 ]};
 const rows=reportNoticePoints(doc).map(p=>({...p,report_id:'r1',owner_subject:'owner'}));
 assert.equal(rows.length,3);
 const member={google_subject:'owner',status:'approved'};
 const result=profileCurrentNotices(member,{job:'technician',areas:['bv'],notices:{pending:true,correction:true,evidence:true}},rows,'2026-12-07');
 assert.deepEqual(result.map(x=>x.kind).sort(),['correction','correction','evidence','pending']);
 assert.equal(profileCurrentNotices({...member,google_subject:'other'},{job:'technician',areas:['bv']},rows,'2026-12-07').length,0);
 assert.equal(profileCurrentNotices(member,{job:'engineering',areas:['dw']},rows,'2026-12-07').length,0);
 assert.ok(profileCurrentNotices(member,{job:'coordination'},rows,'2026-12-07').some(x=>x.kind==='anomaly'));
});
test('recurrence is only a complete-coverage review cue based on distinct points and orders',async()=>{
 const {profileCurrentNotices}=await import('./professional-current-notices.mjs');
 const m={google_subject:'owner',status:'approved'},p={job:'engineering',areas:['bv']};
 const rows=[1,2,3].map(i=>({report_id:'r'+i,point_id:'point-00'+i,area:'BV',tag:'TAG',os:'OS'+i,problem:'falha',status:'pendente',priority:'baixa',report_date:i===1?'2026-12-06':'2026-12-07',owner_subject:'owner'}));
 assert.equal(profileCurrentNotices(m,p,rows,'2026-12-07',{complete:false}).filter(x=>x.kind==='recurrence').length,0);
 assert.equal(profileCurrentNotices(m,p,rows,'2026-12-07',{complete:true}).filter(x=>x.kind==='recurrence').length,1);
 assert.equal(profileCurrentNotices(m,p,[rows[0],rows[0],rows[2]],'2026-12-07',{complete:true}).filter(x=>x.kind==='recurrence').length,0);
});
