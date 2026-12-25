import test from 'node:test';
import assert from 'node:assert/strict';
import {addresses,recipientDiff} from '../src/conversations.js';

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
