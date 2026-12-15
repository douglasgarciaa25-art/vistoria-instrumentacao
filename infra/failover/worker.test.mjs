import test from 'node:test';
import assert from 'node:assert/strict';
import {healthy,route} from './worker.mjs';
const c={publicOrigin:'https://app.example.com',release:'r1'};
const d={ok:true,cloud:true,publicOrigin:c.publicOrigin,release:c.release,mode:'production'};
test('health requires same release, public origin and operational mode',()=>{
 assert.equal(healthy(d,c,0),true);
 assert.equal(healthy({...d,release:'old'},c,0),false);
 assert.equal(healthy({...d,publicOrigin:'https://wrong.example.com'},c,0),false);
 assert.equal(healthy({...d,mode:'migration-preview'},c,1),false);
});
for(const [name,h,method,path,status,expected] of [
 ['primary priority',[true,true],'GET','/',200,[0]],
 ['standby before write',[false,true],'POST','/api/weekly-v2',503,[1]],
 ['retry static page',[true,true],'GET','/',503,[0,1]],
 ['never repeat write',[true,true],'POST','/api/weekly-v2',503,[0]],
 ['never repeat OAuth callback',[true,true],'GET','/api/team-drive-callback',503,[0]],
 ['both unavailable',[false,false],'GET','/',200,[]]
])test(name,async()=>{const calls=[];await route(h,async i=>{calls.push(i);return {status:i===0?status:200}},method,path);assert.deepEqual(calls,expected);});
