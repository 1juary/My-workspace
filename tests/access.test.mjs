import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {GRANTS,permitted,owns,inScope} from '../src/access.js';
import {MATRIX} from '../src/permissions.js';
import {health} from '../src/admin.js';
test('documented matrix matches role keys and any installed policy copy',()=>{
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
test('health report surfaces mismatched projects without changing records',()=>{
  const data={Update_Log:[{Task_ID:'T',Project_ID:'B'}],Task_Master:[{Task_ID:'T',Project_ID:'A'}],
    DRI_Master:[],Resource_Master:[],Project_Resource_Relation:[],Task_Resource_Relation:[],Update_Resource_Relation:[]};
  const copy=JSON.stringify(data);
  assert.equal(health(data)[0][0],'项目归属不一致');
  assert.equal(JSON.stringify(data),copy);
});
