import test from 'node:test';
import assert from 'node:assert/strict';
import {myWork,receiptStatus} from '../src/myWork.js';
import {draftKey} from '../src/drafts.js';

const day='2026-12-24';
const model={tasks:['a','b','c','d','e'].map((Task_ID,i)=>({
  Task_ID, DRI:i===4?'乙':'甲',Due_Date:i===0?'2026-12-23':day,Status:['Active','Active','Done','Cancelled','Active'][i]
}))};
const base={task:'a',priority:true,at:day};
test('my work isolates visible tasks, deduplicates and keeps read actions pending',()=>{
  const request={...base,id:'r',track:true,readAt:day,responses:[{status:'反馈阻塞',closed:false}]};
  const groups=myWork(model,{inbox:[request,{...request,id:'hidden',task:'z'}],
    events:[{...base,id:'r'},{...base,id:'legacy',readAt:day},{...base,id:'info'},{...base,priority:false}]},day);
  assert.deepEqual(groups.pending.map(x=>x.event.id),['r','info']);
  assert.deepEqual(groups.closed.map(x=>x.event.id),['legacy']);
  assert.equal(groups.due.length,0);
  assert.deepEqual(myWork(model,{guide:{myDri:'甲'}},day).due.map(x=>[x.task.Task_ID,x.late]),[['a',true],['b',false]]);
});
test('sender waits for every tracked response, while legacy receipts end at read',()=>{
  const first={at:day,responses:[{status:'完成',closed:true}]},second={at:day};
  const sent=[{...base,track:true,receipts:[first,second]},{...base,receipts:[second]}];
  assert.equal(receiptStatus(second,true),'已阅待处理');
  assert.equal(receiptStatus(second,false),'已阅');
  assert.equal(myWork(model,{sent}).sent.length,1);
  second.responses=[{status:'接受',closed:false},{status:'完成',closed:true}];
  assert.equal(receiptStatus(second,true),'完成');
  assert.equal(myWork(model,{sent}).closed.length,2);
});
test('draft keys isolate connections, users, projects, tasks and individual edits',()=>{
  const sample=['db','member','project','task','update'];
  const keys=sample.map((_,i)=>draftKey(...sample.map((s,j)=>i===j?'':s)));
  assert.equal(new Set([...keys,draftKey(...sample)]).size,6);
  assert.notEqual(draftKey('a','b:c','d'),draftKey('a:b','c','d'));
});
