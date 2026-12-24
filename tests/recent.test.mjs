import test from 'node:test';
import assert from 'node:assert/strict';
import {compare,trackChanges} from '../src/recent.js';
const task={Project_ID:'P',Task_ID:'T',Task_Name:'Test',DRI:'甲',Status:'In Progress',Due_Date:'2026-12-15',Updated_At:'2026-12-01',Record_Version:1};
function fixture(){
 const map=new Map();
 const store={snapshot:async id=>map.get(id),writeDraft:async({id,version},s)=>{
   if((map.get(id)?.version||'')!==version)throw Error('conflict');
   map.set(id,s);
 }};
 const data={Task_Master:[{...task}],Project_Master:[{Project_ID:'P'},{Project_ID:'Q'}],Update_Log:[],DRI_Master:[],Resource_Master:[],Category_Master:[]};
 const load=async(self='admin')=>(await trackChanges(['db',store],{data,activity:{self}})).get('P');
 return {load,data};
}
test('baseline isolates people and handles same day updates, direct edits and decisions',async()=>{
 const {load,data}=fixture();
 assert.equal((await load()).changes.length,0);
 Object.assign(data.Task_Master[0],{DRI:'乙',Due_Date:'2026-12-17',Status:'Blocked',Updated_By:'stale'});
 data.Update_Log.push({Project_ID:'P',Task_ID:'T',Update_ID:'U',Update_Type:'Decision',Fact:'A'});
 const g=await load(),other=await load();
 assert.deepEqual(g.changes.map(r=>r.label),['任务阻塞','新增决策']);
 assert.equal(g.changes[0].by,'');
 assert.deepEqual(g.changes[0].changes[0],['负责人','甲','乙']);
 assert.equal((await load('new')).changes.length,0);
 await g.mark(g.changes[0]);
 await assert.rejects(other.mark(),/conflict/);
 assert.equal((await load()).changes.length,1);
 await g.mark();
 Object.assign(data.Task_Master[0],{Status:'In Progress',Updated_At:'2026-12-02',Updated_By:'abc',Record_Version:2});
 data.Update_Log[0].Fact='B';
 const next=await load();
 assert.equal(next.changes[0].label,'解除阻塞');
 assert.equal(next.changes[0].by,'abc');
 assert.deepEqual(next.changes[1].changes,[['客观事实','A','B']]);
 data.Task_Master=[];
 assert.equal((await load()).changes.length,0);
});
test('new tasks are detected without exposing removed rows',()=>{
 assert.equal(compare({'t:old':{}},{'t:new':{values:{Task_Name:'new'}}})[0].label,'新增任务');
});
