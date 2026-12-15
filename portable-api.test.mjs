import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readiness,matchRoute} from './portable-api.mjs';
test('disabled without explicit configuration',()=>{assert.equal(readiness({VISTORIA_API_ENABLED:'true'}).enabled,false);});
test('requires deliberate activation',()=>{
 const env={VISTORIA_PUBLIC_ORIGIN:'https://example.com',VISTORIA_GOOGLE_CLIENT_ID:'fake',SUPABASE_SECRET_KEY:'fake',VISTORIA_DRIVE_CLIENT_SECRET:'fake',VISTORIA_GOOGLE_ALLOWED_EMAILS:'fake'};
 assert.equal(readiness(env).configured,true);
 assert.equal(readiness(env).enabled,false);
 assert.equal(readiness({...env,VISTORIA_API_ENABLED:'true'}).enabled,true);
});
test('rewrites cannot be overridden with query parameters',()=>{
 const route=matchRoute(new URL('https://example.com/api/weekly-fast-sync?fast=0'));
 assert.equal(route.module,'./api/weekly-v2.mjs');assert.equal(route.query.fast,'1');
});
test('rejects duplicate query keys and arbitrary files',()=>{
 assert.equal(matchRoute(new URL('https://example.com/api/team?x=1&x=2')),null);
 assert.equal(matchRoute(new URL('https://example.com/api/../team-auth.mjs')),null);
});
