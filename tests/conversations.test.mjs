import test from 'node:test';
import assert from 'node:assert/strict';
import {historySources,addresses,recipientDiff} from '../src/conversations.js';

const me='sender@example.org',a='a@example.org',b='b@example.org',c='c@example.org',d='d@example.org';
const original={to:[a,b],cc:[c],sent:true};
const reply={from:[c],reply:[],to:[me,b],cc:[b,d],sent:false};

test('original, sender and reply-all have separate scopes and never duplicate addresses',()=>{
 const choose=mode=>addresses([original,reply],reply,mode,[me]);
 assert.deepEqual(choose('original'),{to:[a,b],cc:[c]});
 assert.deepEqual(choose('one'),{to:[c],cc:[]});
 assert.deepEqual(choose('all'),{to:[c,b],cc:[d]});
 assert.deepEqual(addresses([original],{...reply,reply:[d]},'one',[me]),{to:[d],cc:[]});
});
test('a private reply does not pull original recipients back into reply-all',()=>{
 assert.deepEqual(addresses([original],{...reply,to:[me],cc:[]},'all',[me]),{to:[c],cc:[]});
});
test('recipient review covers added and removed addresses and role switches',()=>{
 const diff=recipientDiff(original,[c,d],[a]);
 for(const label of ['新增','移除','改主送','改抄送'])assert.ok(diff.includes(label));
 assert.equal(recipientDiff(original,[b,a],[c]),'');
});

test('unsent update can use previously mailed updates, scoped and sorted by latest receipt',()=>{
 const current={Task_ID:'T',Project_ID:'P',Update_ID:'new'};
 const rows=[current,...['old','second','archived','other','outside'].map(Update_ID=>({...current,Update_ID}))];
 rows[3].Publish_Status='Archived';
 rows[4].Task_ID='other';
 rows[5].Project_ID='other';
 const snap={data:{Update_Log:rows},notificationReceipts:rows.slice(1).map((u,i)=>({taskId:'T',updateId:u.Update_ID,sentAt:'2026-12-1'+i}))};
 assert.deepEqual(historySources(snap,current).map(r=>r.Update_ID),['second','old']);
 snap.notificationReceipts.push({updateId:'old',taskId:'T',assignedAt:'2026-12-24'});
 assert.deepEqual(historySources(snap,current).map(r=>r.Update_ID),['old','second']);
 assert.equal(historySources({...snap,notificationReceipts:[]},current).length,0);
});
