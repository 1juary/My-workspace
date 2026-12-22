import test from 'node:test';
import assert from 'node:assert/strict';
import {differences,queueContext,splitChange,targetOf} from '../src/queueReview.js';
const data={Project_Master:[{Project_ID:'P',Project_Code:'Bolt'}],Task_Master:[
  {Project_ID:'P',Task_ID:'T',Task_Name:'测试任务',Progress:.6,DRI:'A'}],
  Update_Log:[{Task_ID:'T',Update_ID:'U',Fact:'新版',Update_Date:'2026-12-20'}]};
test('show both edited fields and team-only changes',()=>{
  const r={action:'updateTask',payload:{Task_ID:'T',baseTask:{Progress:.4,DRI:'B'},Progress:.7}};
  const rows=differences(r,data);
  assert.equal(rows.find(x=>x.k==='Progress').state,'双方修改');
  assert.equal(rows.find(x=>x.k==='DRI').state,'仅团队修改');
  assert.equal(queueContext(r.action,r.payload,{snapshot:{data},config:{profile:{name:'PM'}}}).actor,'PM');
  assert.equal(targetOf(r,data).title,'Bolt · 测试任务');
});
test('missing update never substitutes task fields, missing original stays unknown',()=>{
  const r={action:'editUpdate',payload:{Task_ID:'T',Update_ID:'U',Fact:'我的版本'}};
  assert.equal(differences(r,data)[0].state,'原值未记录');
  assert.equal(differences(r,{...data,Update_Log:[]})[0].now,undefined);
  assert.equal(differences(r,data)[0].now,'新版');
});
test('new text and conflicting progress remain distinct',()=>{
  const r={action:'createUpdate',payload:{Task_ID:'T',baseTask:{Progress:.3},Fact:'样品',Progress_After_Update:.8}};
  assert.deepEqual(differences(r,data).map(x=>x.state),['双方修改','新增']);
  assert.deepEqual(splitChange('🟢采购3件','🟢采购12件'),['🟢采购','12','件']);
});
