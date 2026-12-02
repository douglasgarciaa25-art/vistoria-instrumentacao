import test from 'node:test';
import assert from 'node:assert/strict';
import {weeklyFileAccess} from './api/team-drive-authorize.mjs';
const owner={role:'admin',google_subject:'owner'},id='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';
const cfg={db:async()=>[{owner_subject:'owner'}],request:async()=>({spreadsheetId:id}),env:{VISTORIA_GOOGLE_PICKER_KEY:'test-key',VISTORIA_GOOGLE_PROJECT_NUMBER:'123'},canEdit:async()=>true};
test('planilha: confirma identidade, leitura e edição sem escrever',async()=>{const x=await weeklyFileAccess(owner,cfg);assert.equal(x.body.authorized,true);assert.equal(x.body.spreadsheetId,id);assert.equal(x.body.picker.appId,'123');});
test('planilha: somente proprietário administrador pode verificar',async()=>{assert.equal((await weeklyFileAccess({...owner,google_subject:'other'},cfg)).code,403);assert.equal((await weeklyFileAccess({...owner,role:'technician'},cfg)).code,403);});
test('planilha: 404, acesso somente leitura, ID divergente e Picker ausente',async()=>{assert.equal((await weeklyFileAccess(owner,{...cfg,canEdit:async()=>{throw Error('Drive central: 404')}})).body.authorized,false);assert.equal((await weeklyFileAccess(owner,{...cfg,canEdit:async()=>false})).body.authorized,false);assert.equal((await weeklyFileAccess(owner,{...cfg,request:async()=>({spreadsheetId:'other'})})).body.authorized,false);assert.equal((await weeklyFileAccess(owner,{...cfg,env:{}})).body.picker,null);});
