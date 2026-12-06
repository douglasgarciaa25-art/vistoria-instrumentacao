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
