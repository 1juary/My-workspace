import test from 'node:test';
import assert from 'node:assert/strict';
import {referenceRows,referenceText,referenceTrigger} from '../src/items.js';

const data={Project_Master:[{Project_ID:'P',Project_Code:'Orbit'}],
  Task_Master:[{Project_ID:'P',Task_ID:'T-1',Task_Name:'新版模组'}],
  Update_Log:['Published','Draft','Archived'].map((Publish_Status,i)=>({
    Publish_Status,Task_ID:'T-1',Update_ID:'U-'+i,Project_ID:'P',Update_Date:'2026-12-10',Fact:'样品测试'
  }))};
test('inline task and update lookup',()=>{
  assert.equal(referenceTrigger('请看[[Orbit')[1],'[[');
  assert.equal(referenceTrigger('请看[[[测试')[1],'[[[');
  assert.equal(referenceTrigger('【【【测试')[2],'测试');
  assert.equal(referenceTrigger('〔UPDATE:U-0〕'),null);
  assert.equal(referenceRows(data,'TASK','orbit 模组')[0].key,'T-1');
  assert.deepEqual(referenceRows(data,'UPDATE','Orbit 测试').map(r=>r.key),['U-0']);
});
test('references follow current names and hide inaccessible targets',()=>{
  assert.equal(referenceText('〔TASK:T-1〕',data),'Orbit · 新版模组');
  assert.equal(referenceText('〔UPDATE:U-0〕',data),'Orbit · 新版模组 · 2026-12-10 动态');
  assert.equal(referenceText('〔UPDATE:U-1〕',data),'【引用不可用】');
  assert.equal(referenceText('〔TASK:T-1〕',{...data,Project_Master:[]}), '【引用不可用】');
});
