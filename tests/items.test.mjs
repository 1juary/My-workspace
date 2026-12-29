import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {searchItems,token,references,itemCardLines} from '../src/items.js';
test('item card preserves aliases and uses Allocation type labels',()=>{
  assert.deepEqual(itemCardLines({
    Item_ID:'ITM-131',Part_Number:'FL-CF002R009',Alias_Names:'A/B',Item_Type:'RAW',Unit:'pcs',Project_Code:'Bolt'
  }),['料号：ITM-131　图号：FL-CF002R009','别名：A/B','散料/原材 RAW · pcs · 项目：Bolt']);
  assert.deepEqual(itemCardLines({Item_ID:'ITM-143'}),['料号：ITM-143　图号：—']);
  assert.deepEqual(itemCardLines({Item_Type:'SEMI'}),['半成品/模组 SEMI']);
  assert.deepEqual(itemCardLines({Item_Type:'FG',Unit:'套'}),['成品 FG · 套']);
  assert.deepEqual(itemCardLines({Item_Type:'DEV_KIT'}),['开发板/治具 KIT']);
  assert.deepEqual(itemCardLines({Item_Type:'OTHER'}),['OTHER']);
  assert.deepEqual(itemCardLines(),[]);
});
const rows=['Common','A','B'].map((Project_Code,i)=>({Item_ID:'ITM-00'+i,Item_Name:'验证组件'+i,Alias_Names:'样品',Project_Code,Part_Number:'ABC-00'+i,Status:i===2?'Deprecated':'Active'}));
test('material ranking, aliases and punctuation',()=>{
  assert.equal(searchItems(rows,'样品','A')[0],rows[1]);
  assert.equal(searchItems(rows,'abc001')[0],rows[1]);
  assert.equal(searchItems(rows,'ITM-002')[0],rows[2]);
  assert.equal(searchItems(rows,'','B').at(-1),rows[2]);
});
test('reference survives rename, excludes archived and accidental text',()=>{
  const Fact=token(rows[0]);
  const data={Task_Master:[{Task_ID:'A',Task_Name:Fact}],Update_Log:[{Task_ID:'A',Next_Step:Fact},{Task_ID:'B',Fact,Publish_Status:'Archived'},{Task_ID:'C',Fact:rows[0].Item_Name}]};
  assert.deepEqual([...references(data,rows[0].Item_ID)],[['A',2]]);
});
test('catalog restricts project server side even on cache hit and drops extra columns',()=>{
  const cache=new Map(), header=[...Object.keys(rows[0]),'Unit','Item_Type','Private'];
  const ctx=vm.createContext({CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v)})},
    SpreadsheetApp:{openById:id=>({getSheetByName:()=>({getDataRange:()=>({getDisplayValues:()=>id==='db'?[['Project_ID','Project_Code'],['id','A']]:[header,...rows.map(r=>header.map(h=>r[h]||'x'))]})})})}});
  vm.runInContext(readFileSync('gas/Code.gs','utf8'),ctx);
  const get=m=>ctx.itemCatalog_({getProperty:()=>'ref'},'db',m).items;
  assert.equal(get(null).length,3);
  assert.equal(get({project:'id'}).length,2);
  assert.ok(get({project:'id'}).every(x=>x.Project_Code!=='B'&&!('Private' in x)));
  assert.throws(()=>get({project:'missing'}));
});
