import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {GRANTS,permitted,owns,inScope} from '../src/access.js';
import {MATRIX} from '../src/permissions.js';

test('published permission table matches policy keys',()=>{
  execFileSync(process.execPath,['scripts/permissions.mjs','--check']);
  for(const key of Object.keys(GRANTS)){
    assert.ok(MATRIX.some(row=>row[3]===key));
    assert.ok(permitted(null,key));
    assert.equal(permitted({role:'Editor'},key),false);
    assert.ok(permitted({role:'Editor',grants:[key]},key));
    assert.equal(permitted({role:'Viewer',grants:[key]},key),key==='pdf');
  }
  assert.equal(owns({id:'a',email:'a@a.test'},{Created_By:'a@a.test'}),false);
  assert.ok(inScope({project:'A',projects:['A','B']},'B'));
});
