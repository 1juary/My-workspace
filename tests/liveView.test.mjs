import test from 'node:test';
import assert from 'node:assert/strict';
import {projectView,mergeDelta} from '../src/liveView.js';
import {mockSnapshot} from '../src/mock.js';
import {createQueue} from '../src/store.js';

const snap=mockSnapshot();
const {Task_ID,Project_ID}=snap.data.Task_Master[0];
const rec=(id,action,payload,state='pending')=>({id,action,payload:{Project_ID,Task_ID,...payload},state,addedAt:Date.now(),attempts:0,retryAt:0});
test('queued changes overlay immutable data, retry and reconcile by stable request IDs',()=>{
  const records=[rec('1','createUpdate',{Fact:'验收',Progress_After_Update:.85,Publish_Status:'Published'}),
    rec('2','editUpdate',{Update_ID:'U-1',Fact:'整改'}),rec('3','updateTask',{DRI:'张三'})];
  const before=JSON.stringify(snap);
  const a=projectView(snap,records);
  assert.equal(a.data.Task_Master[0].Progress,.85);
  assert.equal(a.data.Task_Master[0].DRI,'张三');
  assert.equal(a.data.Update_Log.at(-1).Fact,'整改');
  assert.equal(projectView(a,records).data.Update_Log.length,a.data.Update_Log.length);
  assert.equal(JSON.stringify(snap),before);
  assert.equal(projectView(snap,[]),snap);
});
test('one conflict suspends dependent rows, never other tasks',()=>{
  const b=snap.data.Task_Master[1];
  const result=projectView(snap,[rec('1','updateTask',{Progress:.2},'blocked'),rec('2','updateTask',{Progress:.1}),
    rec('3','updateTask',{Task_ID:b.Task_ID,Status:'Done'})]);
  assert.equal(result.data.Task_Master[0]._sync,'blocked');
  assert.equal(result.data.Task_Master[0].Progress,snap.data.Task_Master[0].Progress);
  assert.equal(result.data.Task_Master[1].Progress,1);
});
test('overlays support new tasks, image previews, linked URLs and conclusion',()=>{
  const view=projectView({...snap,activity:{guide:{waits:[],pins:[]}}},[
    rec('n','createTask',{Task_ID:undefined,Task_Name:'test',imageBase64:'data:image/png;base64,AA'}),
    rec('m','createUpdate',{Task_ID:'T-n',Fact:'test',attachedResource:{Link:'https://example.org'}}),
    rec('g','setConclusion',{Task_ID:'T-n',value:'U-m'})]);
  assert.equal(view.data.Task_Master.at(-1).Image_URL,'data:image/png;base64,AA');
  assert.equal(view.data.Update_Resource_Relation.at(-1).Update_ID,'U-m');
  assert.equal(view.activity.guide.pins[0].value,'U-m');
});
test('delta fallback for old servers, duplicates, partial conflicts and stale task versions',()=>{
  const r=rec('id','updateTask',{Progress:.7});
  const row={...snap.data.Task_Master[0],Record_Version:8,Progress:.7};
  const ok={delta:{version:'id',rows:[{table:'Task_Master',row,revision:'r8'}]}};
  const merged=mergeDelta(snap,r,ok);
  assert.equal(merged.taskRevisions[Task_ID],'r8');
  for(const result of [{},{...ok,deduplicated:true},{...ok,pendingProgress:true}])
    assert.equal(mergeDelta(snap,r,result),null);
  assert.equal(mergeDelta(merged,r,{delta:{version:'id',rows:[{table:'Task_Master',row:{...row,Record_Version:7},revision:'r7'}]}}),null);
});
test('100 simultaneous drains, 200 writes, one network interruption and retry',async()=>{
  const rows=new Map(Array.from({length:200},(_,i)=>[String(i),rec(String(i),'createUpdate',{Fact:String(i)})]));
  const receipts=new Set(),writes=new Set();
  const store={requests:async()=>[...rows.values()],remove:async id=>rows.delete(id),save:async r=>rows.set(r.id,r)};
  let retry=true,now=0;
  const q=createQueue({store,connection:'test',clock:()=>now,exclusive:fn=>fn(),onCommit:r=>receipts.add(r.id),
    api:{call:async(a,p,id)=>{writes.add(id);if(retry&&id==='80'){retry=false;throw Object.assign(Error('断网'),{retryable:true});}return {};}}});
  await Promise.all(Array.from({length:100},()=>q.flush()));
  assert.ok(rows.size>0);now=100000;
  await q.flush();assert.equal(rows.size,0);assert.equal(receipts.size,200);assert.equal(writes.size,200);
});
test('projection stress: 500 tasks, 10000 history entries, 100 queued edits',()=>{
  const make=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
  const base={data:{Task_Master:make(500,i=>({Task_ID:'T'+i})),Update_Log:make(10000,i=>({Update_ID:'U'+i,Task_ID:'T'+i%500}))}};
  const edits=make(100,i=>rec('q'+i,'editUpdate',{Task_ID:'T'+i,Update_ID:'U'+i,Fact:'更新'+i}));
  const start=performance.now();
  for(let i=0;i<50;i++)assert.equal(projectView(base,edits).data.Update_Log[99].Fact,'更新99');
  console.log('projection mean ms',((performance.now()-start)/50).toFixed(2));
});

