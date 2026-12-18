import test from 'node:test';
import assert from 'node:assert/strict';
import {archiveData} from '../src/taskArchive.js';
test('PDF orders the visible history, excluding unrelated tasks, archived rows and invisible decisions',()=>{
  const task={Task_ID:'T',Project_ID:'P'};
  const update={...task,Publish_Status:'Published',Update_Date:'2026-12-10'};
  const updates=[
    {...update,Update_ID:'2',Created_At:'2026-12-10T02:00:00Z'},
    {...update,Update_ID:'1',Created_At:'2026-12-10T01:00:00Z'},
    {...update,Update_ID:'0',Update_Date:'2026-12-09',Publish_Status:'Draft'},
    {...update,Task_ID:'T2'}, {...update,Project_ID:'P2'}, {...update,Publish_Status:'Archived'}];
  const ctx={model:{updates,projectById:new Map()},snapshot:{activity:{guide:{pins:[{task:'T',value:'0'}],plans:[{task:'T',dates:[{}]}]}}}};
  const data=archiveData(ctx,task);
  assert.deepEqual(data.items.map(u=>u.Update_ID),['0','1','2']);
  assert.equal(data.internal,true);
  assert.equal(data.dates.length,1);
  const viewer=archiveData({...ctx,readOnly:true},task);
  assert.deepEqual(viewer.items.map(u=>u.Update_ID),['1','2']);
  assert.equal(viewer.decision,undefined);
  assert.equal(viewer.internal,false);
  assert.equal(viewer.dates.length,0);
});
