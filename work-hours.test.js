import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const s=readFileSync(new URL('./work-hours.js',import.meta.url),'utf8');
const warning={hidden:false};
const ctx={window:{confirm:()=>true,prompt:()=> 'Registro posterior'},document:{getElementById:()=>warning,addEventListener(){}},setInterval(){}};
vm.runInNewContext(s,ctx);
const f=ctx.window.VistoriaWorkHours;
test('horário ADM Brasil: bordas e fim de semana',()=>{
 for(const [date,expected] of [['2026-12-03T09:29:00Z',false],['2026-12-03T09:30:00Z',true],['2026-12-03T20:29:00Z',true],['2026-12-03T20:30:00Z',false],['2026-12-05T15:00:00Z',false],['2026-12-25T15:00:00Z',false]])assert.equal(f.inHours(new Date(date)),expected,date);
});
test('cancelar registro não altera ponto e registro posterior preserva auditoria existente',()=>{
 const rec={},prev={workScheduleAudit:[{note:'anterior'}]};
 ctx.window.confirm=()=>false;assert.equal(f.point(rec,prev,'2026-12-05'),false);assert.equal(rec.workScheduleAudit,undefined);
 ctx.window.confirm=()=>true;assert.equal(f.point(rec,prev,'2026-12-05'),true);assert.equal(rec.workScheduleAudit.length,2);assert.equal(rec.workScheduleAudit[1].note,'Registro posterior');assert.equal(prev.workScheduleAudit.length,1);
});

test('calendário de descanso de Ouvidor, datas móveis e nacionais',()=>{
 for(const date of ['2027-10-19','2028-06-13','2027-07-26','2027-03-26','2027-05-27','2027-09-07'])assert.equal(f.inHours(new Date(date+'T15:00:00Z')),false,date);
 assert.equal(f.inHours(new Date('2027-10-20T15:00:00Z')),true);
});
