import test from 'node:test';
import assert from 'node:assert/strict';
import {radarReportCounts,aggregateRadar,canReadMaintenanceRadar} from './maintenance-radar-core.mjs';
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
