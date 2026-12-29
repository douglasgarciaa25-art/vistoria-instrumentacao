import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const context={};
vm.runInNewContext(readFileSync('descritivo-core.js','utf8'),context);
const {PARTS,clean,compose}=context.VistoriaDescritivo;

test('guia utiliza somente as seis categorias técnicas e não inventa conteúdo',()=>{
 assert.equal(PARTS.length,6);
 assert.equal(compose({}),'');
 assert.equal(compose(null),'');
 assert.equal(compose({hypothesis:'Pode ser perda de ar.'}),'Hipóteses ainda não confirmadas: Pode ser perda de ar.');
 assert.equal(compose({condition:'Válvula em dupla ação',work:'Nenhum serviço executado.'}),
  'Condição observada: Válvula em dupla ação\n\nServiços efetivamente executados: Nenhum serviço executado.');
});
test('limpeza mantém TAGs, valores, ressalvas e quebras importantes',()=>{
 assert.equal(clean('  MC4530 LCV203 \r\n  19 mA \n\n\n causa não confirmada  '),
 'MC4530 LCV203 \n 19 mA \n\n causa não confirmada');
 assert.equal(compose({checks:'Não foi testado.',findings:'Apenas teste visual.'}).includes('Não foi testado.'),true);
});
test('50 cenários de composição não alteram fatos ou criam outras informações',()=>{
 for(let i=0;i<50;i++){
  const key=PARTS[i%PARTS.length].key;
  const value='TAG-'+String(i).padStart(3,'0')+' | '+(i%2===0?'4–20 mA':'Sem confirmação')+' | '+i;
  const input={[key]:value};
  const before=JSON.stringify(input);
  const output=compose(input);
  assert.equal(output,PARTS[i%PARTS.length].label+': '+value,'cenário '+i);
  assert.equal(JSON.stringify(input),before,'entrada imutável '+i);
  assert.equal(output.includes('Realizado com sucesso'),false,'sem confirmação inventada '+i);
 }
});
test('interface exige inclusão explícita, permite desfazer e limpa entre pontos',()=>{
 const js=readFileSync('descritivo-guiado.js','utf8');
 const html=readFileSync('index.html','utf8');
 const sw=readFileSync('sw.js','utf8');
 assert.ok(html.includes('<script src="descritivo-core.js"></script><script src="descritivo-guiado.js"></script>'));
 assert.ok(sw.includes("'/descritivo-core.js'")&&sw.includes("'/descritivo-guiado.js'"));
 assert.ok(js.includes('guidedApply'));
 assert.ok(js.includes('guidedUndo'));
 assert.ok(js.includes('lastApplied.previous'));
 assert.ok(js.includes("field.dispatchEvent(new Event('input'"));
 assert.ok(js.includes('reset=function()')&&js.includes('fill=function()'));
 assert.ok(js.includes('sem enviar informações para a IA'));
});

test('guia vazio orienta e posiciona foco no primeiro campo técnico',()=>{
 const js=readFileSync('descritivo-guiado.js','utf8');
 assert.match(js,/if\(!text\)\{[\s\S]*?status\.textContent='Preencha pelo menos uma etapa do descritivo\.';[\s\S]*?fieldInputs\[api\.PARTS\[0\]\.key\]\?\.focus\(\);[\s\S]*?return;/);
});

test('contador de progresso do guia é acessível e reiniciado sem tocar no relato salvo',()=>{
 const js=readFileSync('descritivo-guiado.js','utf8');
 assert.match(js,/id="guidedProgress"[^>]*role="status" aria-live="polite"/);
 assert.match(js,/api\.PARTS\.filter\(part=>values\[part\.key\]\.trim\(\)\)\.length/);
 assert.match(js,/progress\.textContent=\x60\$\{completed\} de \$\{api\.PARTS\.length\} etapas preenchidas\x60/);
 assert.match(js,/progress\.textContent=\x600 de \$\{api\.PARTS\.length\} etapas preenchidas\x60/);
});

test('atalho de navegação mantém a ordem técnica e não altera os campos',()=>{
 const js=readFileSync('descritivo-guiado.js','utf8');
 assert.ok(js.includes('id="guidedNext"'));
 assert.match(js,/api\.PARTS\.find\(part=>!fieldInputs\[part\.key\]\.value\.trim\(\)\)/);
 assert.match(js,/fieldInputs\[pending\.key\]\.focus\(\)/);
 assert.match(js,/if\(!pending\)\{status\.textContent=.*?preview\.focus\(\);return;/);
 assert.ok(js.includes('Próxima pergunta pendente: '));
});

const helpers=context.VistoriaDescritivo;
const row=(id,reportArea,point,date='2026-12-29')=>({id,document:{meta:{reportArea,date,workOrder:'00123'},records:[point]}});
test('histórico só sugere equipamento da área organizacional selecionada',()=>{
 const point={tag:'MC01',area:'Flotação',equipment:'Transmissor'};
 const rows=[row('bv','BV INST',point,'2026-12-25'),row('dw','DW INST',{...point,equipment:'Válvula'})];
 const scope={reportArea:'BV INST',area:'Flotação'};
 assert.equal(helpers.historicalEquipment(rows,'MC01',null,null,scope).equipment,'Transmissor');
 assert.equal(helpers.historicalEquipment(rows,'MC01',null,null,{reportArea:'Outra'}),null);
 assert.equal(helpers.matchesHistoryArea({meta:{}},{area:'BV INST'},scope),true);
});
test('duplicidade exige mesma TAG, OS, área, tipo e integrador, sem alterar registros',()=>{
 const p={tag:'MC01',area:'Flotação',inspectionType:'Rotina',status:'Executado',pointWorkOrder:'00123',checklistData:JSON.stringify([{profile:'Balança CF estática',calibration:{name:'BL01'}}])};
 const rows=[row('one','BV INST',p),row('two','DW INST',p),row('three','BV INST',{...p,pointWorkOrder:'123'}),row('four','BV INST',{...p,inspectionType:'Corretiva'}),row('five','BV INST',{...p,checklistData:JSON.stringify([{profile:'Balança CF estática',calibration:{name:'BL02'}}])})];
 const before=JSON.stringify(rows);
 const ctx={reportArea:'BV INST',profile:'Balança CF estática',integrator:'BL01'};
 assert.equal(helpers.possibleDuplicates(rows,p,ctx).length,1);
 assert.equal(helpers.possibleDuplicates(rows,p,{...ctx,reportId:'one',pointIndex:0}).length,0);
 assert.equal(helpers.possibleDuplicates(rows,{...p,pointWorkOrder:''},ctx).length,0);
 assert.equal(JSON.stringify(rows),before);
});
test('histórico de calibração usa apenas medições reais, compatíveis e executadas',()=>{
 const m={reference:'17,976',indicated:'18,016',unit:'kg',limit:'0,5'};
 const rows=[{m,date:'2026-12-29'},{m:{...m,unit:'t'}},{m:{...m,access:'blocked'}},{m:{...m,statusChoice:'Não executado'}},{m:{...m,indicated:'',error:'0.1'}}];
 const out=helpers.calibrationMeasurements(rows,'kg');
 assert.equal(out.length,1);
 assert.equal(out[0].reference,17.976);
 assert.ok(Math.abs(out[0].error-0.2225189141077)<0.000001);
 assert.equal(out[0].limit,0.5);
});
test('prioridade só é sugerida com duas respostas explícitas e legenda não é duplicada',()=>{
 assert.equal(helpers.prioritySuggestion('critico',''),'');
 assert.equal(helpers.prioritySuggestion('limitado','planejado'),'Baixa');
 assert.equal(helpers.prioritySuggestion('relevante','breve'),'Alta');
 assert.equal(helpers.prioritySuggestion('critico','imediato'),'Crítica');
 assert.equal(helpers.evidenceCaption('[Antes] Sensor','before'),'Antes: Sensor');
 assert.equal(helpers.evidenceGroups([{caption:'[Depois] Sensor'}]).after.length,1);
});
