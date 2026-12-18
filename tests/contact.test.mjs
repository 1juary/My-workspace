import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {searchItems,searchContacts,references,contactText,hasShipping} from '../src/items.js';
const row={Contact_ID:'CNT-001',Partner_ID:'PRT-002',Partner_Name:'示例公司',Contact_Name:'王工',Role_Title:'FAE',Phone:'000-TEST',Shipping_Address:'浙江省杭州市滨江区滨安路1168号1号楼10层',Is_Default:'TRUE',Is_Archived:'FALSE'};
test('fuzzy matching handles address segments, company, roles and full width digits',()=>{
  for(const q of ['杭州 滨安 １１６８','滨江滨安路','示例 王工','FAE 杭州','滨安1168','CNT001'])assert.equal(searchContacts([row],q)[0],row,q);
  assert.equal(searchContacts([row],'杭州 1186').length,0);
  const item={Item_Name:'相机',Item_ID:'ITM-001',Alias_Names:'测试镜头 / Orbit Sensor；模组件'};
  for(const q of ['Orbit sensor','测试头','模组'])assert.equal(searchItems([item],q)[0],item);
  assert.equal(searchItems([item],'镜头Orbit').length,0);
});
function backend(){
  const props={getProperty:k=>k==='ITEM_MASTER_SPREADSHEET_ID'?'source':null};
  const records=[];
  const person={...row};
  const data={Contact_Master:[person],Partner_Master:[person]};
  const ctx=vm.createContext({SpreadsheetApp:{openById:()=>({getSheetByName:k=>({getDataRange:()=>({getDisplayValues:()=>[Object.keys(data[k][0]),...data[k].map(x=>Object.values(x))]})})})}});
  vm.runInContext(readFileSync('gas/Code.gs','utf8'),ctx);
  ctx.journalEntries_=(_,key)=>records.filter(e=>!key||e.key===key);
  ctx.hash_=s=>createHash('sha256').update(s).digest('hex');
  return {props,ctx,records,person};
}
test('directory permissions, archived contacts and restricted projects',()=>{
  const {props,ctx,person}=backend();
  const list=m=>ctx.contactDirectory_(props,m);
  assert.equal(list(null).length,1);
  assert.equal(list({role:'Editor',project:'*'}).length,1);
  assert.equal(list({role:'Viewer',project:'*'}).length,0);
  assert.equal(list({role:'Editor',project:'P'}).length,0);
  props.getProperty=k=>k==='CONTACT_PARTNERS_JSON'?'{"P":["PRT-002"]}':'source';
  assert.equal(list({role:'Editor',project:'P'}).length,1);
  person.Is_Archived='TRUE';assert.equal(list(null).length,0);
});
test('shipping snapshots survive edits and deletion, stay private in email and PDF by default',()=>{
  const {props,ctx,person,records}=backend();
  const key='CNT-001@'+ctx.contactDirectory_(props,null)[0].stamp;
  const Fact='寄到〔'+key+'｜示例公司 · 王工〕';
  const payload={Fact};
  ctx.captureShipping_({},props,payload,records);
  person.Shipping_Address='新址';
  ctx.captureShipping_({},props,payload,records);
  assert.equal(records.length,1);
  const saved=ctx.savedShipping_({},props,null,key);
  assert.equal(saved.Shipping_Address,row.Shipping_Address);
  assert.equal(ctx.savedShipping_({},props,{role:'Viewer'},key),null);
  assert.ok(hasShipping(payload));
  assert.equal(references({Task_Master:[],Update_Log:[{Task_ID:'T',Fact}]},'CNT-001').size,1);
  for(const text of [contactText(Fact),ctx.contactMail_(Fact,null)])assert.doesNotMatch(text,/1168|000-TEST|CNT-/);
  for(const text of [contactText(Fact,{[key]:saved}),ctx.contactMail_(Fact,()=>saved)])assert.match(text,/000-TEST.*1168/);
  assert.throws(()=>ctx.captureShipping_({},props,{Fact:Fact.replace(key,'CNT-001@'+'a'.repeat(20))},records));
});
