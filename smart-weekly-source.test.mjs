import test from 'node:test';
import assert from 'node:assert/strict';
import {collectWeeklyIncidents as collect} from './smart-weekly-source.mjs';
const C=globalThis.VistoriaWeeklyCore;
const week='2026-12-07',day=week,observedAt='2026-12-07T16:00:00Z';
const x={os:'100',tag:'TAG',day:'SEGUNDA',description:'Serviço',executed:'SIM',planned_minutes:60,total_minutes:90,technicians:[{name:'Ana',minutes:90}]};
const member={status:'approved',google_subject:'ana-id',technician_name:'Ana'};
function run(p={},options={}){
 const groups=[{unit:'BV',planned:true,techs:['Ana'],items:[{...x,...p}],manager:{justifications:[]}}];
 return collect({groups,bindings:[{unit:'BV',week,signature:C.directSignature(groups,'BV')}],members:[member],week,day,observedAt,complete:true,stable:true,...options});
}
test('confirmed variance, no spreadsheet mutation',()=>{const r=run();assert.equal(r.length,1);assert.equal(r[0].kind,'excess_hours');assert.equal(r[0].ownerSubject,'ana-id');assert.equal(r[0].executedMinutes,90)});
test('no variance for incomplete, unstable or unbound source',()=>{for(const o of [{complete:false},{stable:false},{bindings:[]}])assert.deepEqual(run({},o),[])});
test('ambiguous, unapproved and missing owner are excluded',()=>{for(const members of [[],[{...member,status:'pending'}],[member,{...member,google_subject:'other'}]])assert.deepEqual(run({},{members}),[])});
test('future days and unexecuted rows do not produce false variance',()=>{assert.deepEqual(run({day:'TERÇA'}),[]);assert.deepEqual(run({executed:'NÃO'}),[])});
test('unexecuted order requires explicit responsible technician',()=>{const r=run({executed:'NÃO',responsible_technician:'Ana'});assert.equal(r[0]?.kind,'missing_justification');assert.equal(r[0]?.ownerSubject,'ana-id')});
test('first observation is stable and ignores future timestamps',()=>{const id=run()[0].id;assert.equal(run({},{firstSeen:{[id]:'2026-12-07T15:00:00Z'}})[0].firstSeenAt,'2026-12-07T15:00:00.000Z');assert.equal(run({},{firstSeen:{[id]:'2026-12-08T00:00:00Z'}})[0].firstSeenAt,observedAt)});
