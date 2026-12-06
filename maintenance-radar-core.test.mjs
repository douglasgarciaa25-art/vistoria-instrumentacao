import test from 'node:test';
import assert from 'node:assert/strict';
import {radarReportCounts,aggregateRadar,canReadMaintenanceRadar,radarSimilarPoints,radarSimilarGroups,radarOpenPoints,radarPriorities,radarEquipmentPoints,radarEquipment} from './maintenance-radar-core.mjs';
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

test('operational radar uses explicit priority and calendar deadlines for open points only',()=>{
 const doc={meta:{date:'2026-11-29',reportArea:'BV'},records:[
 {status:'Pendente',priority:'Crítica',deadline:'2026-12-05',tag:'A'},
 {status:'Em acompanhamento',priority:'Alta',deadline:'2026-12-06',tag:'B'},
 {status:'Pendente',priority:'Média',deadline:'2026-12-13',tag:'C'},
 {status:'Pendente',priority:'Baixa',deadline:'2026-12-14',tag:'D'},
 {status:'Pendente',priority:'A definir',deadline:'2026-11-31',tag:'E'},
 {status:'Corrigido',priority:'Crítica',deadline:'2026-12-01'},
 {status:'Sem pendência',priority:'Alta'}]};
 const r=radarPriorities({entries:['a']},new Map([['a',{openPoints:radarOpenPoints(doc)}]]),'2026-12-06');
 assert.deepEqual(r.priority,{crítica:1,alta:1,média:1,baixa:1,indefinida:1});
 assert.deepEqual(r.deadlines,{overdue:1,today:1,next7:1,later:1,undefined:1});
 assert.equal(r.age.days1to7,5);
 assert.deepEqual(r.attention.map(p=>p.tag),['A','B','C']);
 assert.equal(r.complete,true);
});
test('missing or future report dates and unavailable revisions are never classified as old',()=>{
 const points=radarOpenPoints({meta:{date:'2026-12-07'},records:[{status:'Pendente',priority:'Crítica'}]});
 const r=radarPriorities({entries:['a','missing']},new Map([['a',{openPoints:points}]]),'2026-12-06');
 assert.equal(r.complete,false);assert.equal(r.missing,1);assert.equal(r.age.unknown,1);assert.equal(r.deadlines.undefined,1);assert.equal(r.attention[0].report_age,null);
 assert.equal(radarPriorities({entries:[]},new Map(),'2026-02-30').available,false);
});

test('equipment radar keeps equal TAGs in different areas separate and reports documentation gaps',()=>{
 const a={meta:{date:'2026-12-01',reportArea:'BV',workOrder:'10'},records:[{tag:'LIT01',status:'Pendente',priority:'Crítica',problem:'Sem sinal'},{tag:'lit01',status:'Corrigido',completionWork:'Teste',completionDate:'2026-12-02',completionBy:'Técnico'},{tag:'LIT01',status:'Corrigido'},{tag:'',status:'Pendente'}]};
 const b={meta:{reportArea:'DW'},records:[{tag:'LIT01',status:'Sem pendência'}]};
 const counts=new Map([['a',{equipmentPoints:radarEquipmentPoints(a)}],['b',{equipmentPoints:radarEquipmentPoints(b)}]]);
 const r=radarEquipment({entries:['a','b','a']},counts,{a:'report-a',b:'report-b'});
 assert.equal(r.equipment_count,2);assert.equal(r.critical_equipment,1);assert.equal(r.unidentified,1);assert.equal(r.identified_points,4);assert.equal(r.corrected_points,2);assert.equal(r.documentation_review,1);assert.equal(r.equipment[0].area,'BV');assert.equal(r.equipment[0].history[0].report_id,'report-a');
 assert.equal(radarEquipment({entries:['a','missing']},counts).complete,false);
});
test('equipment data with invalid correction date remains for documentation review',()=>{
 const doc={meta:{reportArea:'BV'},records:[{tag:'PT01',status:'Corrigido',completionDate:'2026-02-30',completionWork:'Revisão',completionBy:'Técnico'},{tag:'PT02',status:'A definir'}]};
 const r=radarEquipment({entries:['x']},new Map([['x',{equipmentPoints:radarEquipmentPoints(doc)}]]));
 assert.equal(r.documentation_review,1);assert.equal(r.equipment.find(x=>x.tag==='PT02').unknown,1);
});
