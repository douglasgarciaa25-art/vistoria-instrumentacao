import test from 'node:test';
import assert from 'node:assert/strict';
import {currentSmartHours} from './smart-current-server.mjs';
const C=globalThis.VistoriaWeeklyCore,week='2026-12-07',now=new Date('2026-12-07T16:00:00Z');
const groups=[{unit:'BV',planned:true,techs:['Ana','Bia'],items:[{os:'100',tag:'TAG',day:'SEGUNDA',description:'Serviço',executed:'SIM',planned_minutes:60,total_minutes:90,technicians:[{name:'Ana',minutes:90}]},{os:'200',tag:'TAG2',day:'SEGUNDA',description:'Outro',executed:'SIM',planned_minutes:60,total_minutes:90,technicians:[{name:'Bia',minutes:90}]}],manager:{justifications:[]}}];
const members=[{google_subject:'a',technician_name:'Ana',status:'approved'},{google_subject:'b',technician_name:'Bia',status:'approved'}];
function mock({stale=false,changed=false,revoked=false}={}){
 let reads=0,auth=0;
 return async path=>{
 if(path.includes('weekly_sheet_reference'))return [{original_payload:{source_id:'1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk',groups},original_updated_at:stale?'2026-12-07T12:00:00Z':changed&&++reads>1?'2026-12-07T15:59:00Z':now.toISOString()}];
 if(path.includes('weekly_direct_binding'))return [{unit:'BV',week,signature:C.directSignature(groups,'BV')}];
 if(path.includes('google_subject=eq.'))return revoked&&++auth>1?[]:members.filter(m=>path.includes('google_subject=eq.'+m.google_subject+'&')).map(({google_subject,technician_name})=>({google_subject,technician_name}));
 if(path.includes('vistoria_members?status='))return members;
 throw Error('Unexpected query '+path);
 };
}
test('current smart hours is scoped to authenticated subject',async()=>{const r=await currentSmartHours('a',{db:mock(),now,workday:()=>true});assert.equal(r.available,true);assert.deepEqual(r.items.map(i=>i.os),['100']);assert.equal(r.items[0].executed_minutes,90)});
test('stale, changed and revoked observations fail closed',async()=>{for(const options of [{stale:true},{changed:true},{revoked:true}]){const r=await currentSmartHours('a',{db:mock(options),now,workday:()=>true});assert.equal(r.available,false);assert.deepEqual(r.items,[])}});
test('unknown user and rest day receive no alerts',async()=>{assert.deepEqual((await currentSmartHours('c',{db:mock(),now,workday:()=>true})).items,[]);assert.deepEqual((await currentSmartHours('a',{db:mock(),now,workday:()=>false})).items,[])});

test('unexecuted OS alerts require explicit status, stable binding and area authorization',async()=>{
 const {profileWeeklyItems}=await import('./smart-current-server.mjs');
 const g=[{...groups[0],items:[{...groups[0].items[0],executed:'NÃO',responsible_technician:'Ana'},{...groups[0].items[1],executed:'NÃO'}]}];
 const b=[{unit:'BV',week,signature:C.directSignature(g,'BV')}];
 const coordinator={google_subject:'c',status:'approved'};
 assert.equal(profileWeeklyItems(coordinator,{job:'coordination'},g,b,members,week,week).length,2);
 assert.equal(profileWeeklyItems(coordinator,{job:'inspector',areas:['DW']},g,b,members,week,week).length,0);
 assert.equal(profileWeeklyItems(members[0],{job:'technician',areas:['BV'],notices:{not_executed:true}},g,b,members,week,week).length,1);
 assert.equal(profileWeeklyItems(members[0],{job:'technician',areas:['BV'],notices:{not_executed:true}},g,[],members,week,week).length,0);
});
test('current device diagnosis excludes stale readings and ambiguous area attribution',async()=>{
 const {profileSyncItems}=await import('./smart-current-server.mjs');
 const roster=[{...members[0],professional_profile:{job:'technician',areas:['BV']}},{...members[1],professional_profile:{job:'technician',areas:['BV','DW']}}];
 const health=[{actor_subject:'a',checked_at:now.toISOString(),pending:1,conflicts:2},{actor_subject:'a',checked_at:'2026-12-06T12:00:00Z',pending:100},{actor_subject:'b',checked_at:now.toISOString(),missing:1}];
 const leader={google_subject:'l',status:'approved'};
 assert.deepEqual(profileSyncItems(leader,{job:'leader',areas:['BV']},roster,health,now).map(x=>[x.kind,x.count]),[['sync',1],['conflict',2]]);
 assert.equal(profileSyncItems(leader,{job:'coordination'},roster,health,now).length,3);
 assert.equal(profileSyncItems(leader,{job:'leader',areas:['DW']},roster,health,now).length,0);
});
