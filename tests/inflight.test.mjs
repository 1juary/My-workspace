import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../src/api.js';

test('overlapping reads share a request and writes separate read generations',async()=>{
  let calls=0;
  const api=createApi({},async()=>Response.json({ok:true,n:++calls}));
  const read=()=>api.call('getDrawerImage',{id:1});
  const a=read(),b=read();
  const write=()=>api.call('editImage',{id:1},'same');
  const c=write(),d=write(),e=read();
  assert.equal(calls,3);
  assert.deepEqual(await a,await b);
  assert.deepEqual(await c,await d);
  assert.notEqual((await a).n,(await e).n);
  await write();
  assert.equal(calls,4);
});

test('failed calls are evicted and differing payloads reach the server',async()=>{
  let calls=0;
  const api=createApi({},async()=>{
    if(++calls===1)throw Error('lost');
    return Response.json({ok:true});
  });
  await assert.rejects(api.call('teamList'));
  await api.call('teamList');
  await Promise.all([1,2].map(n=>api.call('adminWrite',{n},'same')));
  assert.equal(calls,4);
});
