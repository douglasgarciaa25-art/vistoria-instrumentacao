import test from 'node:test';
import assert from 'node:assert/strict';
import {radarReportCounts,aggregateRadar,canReadMaintenanceRadar,radarSimilarPoints,radarSimilarGroups} from './maintenance-radar-core.mjs';
const doc={meta:{reportArea:'BV'},records:[{area:'BV',status:'Pendente',priority:'Crítica'},{area:'bv',status:'Em acompanhamento'},{area:'DW',status:'Corrigido',priority:'Crítica'},{status:'Sem pendência'}]};
test('radar counts real points, including only open criticals',()=>{
 const rows=radarReportCounts(doc),r=aggregateRadar({entries:['a']},new Map([['a',{radar:rows}]]));
 assert.deepEqual(r.totals,{total:4,critical:1,pending:2,corrected:1,clear:1,unknown:0});
 assert.equal(r.areas[0].area,'BV');assert.equal(r.areas[0].total,3);assert.equal(r.areas[0].pending_rate,67);assert.equal(r.pending_rate,50);
});
test('missing report revision is explicit and suppresses percentage',()=>{const r=aggregateRadar({entries:['a','missing']},new Map([['a',{radar:radarReportCounts(doc)}]]));assert.equal(r.complete,false);assert.equal(r.missing,1);assert.equal(r.pending_rate,null);assert.ok(r.areas.every(x=>x.pending_rate===null));});
test('unknown status does not count as pending or corrected',()=>{const r=aggregateRadar({entries:['a']},new Map([['a',{radar:radarReportCounts({records:[{status:'',priority:'Crítica'}]})}]]));assert.equal(r.totals.unknown,1);assert.equal(r.totals.critical,0);assert.equal(r.pending_rate,null);});
test('empty reports are distinguished from missing data',()=>{const r=aggregateRadar({entries:[]},new Map());assert.equal(r.complete,true);assert.equal(r.totals.total,0);assert.equal(r.pending_rate,null);});
test('management radar requires approved admin',()=>{assert.equal(canReadMaintenanceRadar({status:'approved',role:'admin'}),true);for(const m of [null,{status:'blocked',role:'admin'},{status:'approved',role:'technician'}])assert.equal(canReadMaintenanceRadar(m),false);});

test('similar occurrences need distinct points, orders and explicit dates',()=>{
 const doc=(id,os,date,problem='Falha de sinal')=>({meta:{date,reportArea:'BV',workOrder:os},records:[{pointId:id,tag:'LIT01',problem,status:'Pendente'}]});
 const counts=new Map([['a',{similar:radarSimilarPoints(doc('point-001','100','2026-12-01'))}],['b',{similar:radarSimilarPoints(doc('point-002','200','2026-12-02'))}],['c',{similar:radarSimilarPoints(doc('point-003','300','2026-12-03'))}],['d',{similar:radarSimilarPoints(doc('point-001','100','2026-12-01'))}]]);
 assert.deepEqual(radarSimilarGroups({entries:['a','b','c','d']},counts,'2026-12-06'),{available:true,groups:[{area:'BV',tag:'LIT01',count:3,orders:3}]});
 assert.deepEqual(radarSimilarGroups({entries:['a','b','d']},counts,'2026-12-06').groups,[]);
 assert.equal(radarSimilarGroups({entries:['a','missing']},counts,'2026-12-06').available,false);
 assert.deepEqual(radarSimilarGroups({entries:['a','b','c']},counts,'2027-02-01').groups,[]);
 assert.deepEqual(radarSimilarPoints(doc('point-004','400','2026-11-31')),[]);
});
