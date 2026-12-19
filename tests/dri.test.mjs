import test from 'node:test';
import assert from 'node:assert/strict';
import {driTrigger, searchDris, installItems} from '../src/items.js';

const people=[
  {DRI_ID:'D01',DRI_Name:'小李',Organization:'甲方',Department_Role:'结构'},
  {DRI_ID:'D02',DRI_Name:'小李',Organization:'乙方',Department_Role:'光学'},
  {DRI_ID:'D03',DRI_Name:'小王',Active:'FALSE'},
  {DRI_ID:'D04',DRI_Name:'小杨',Is_Archived:true},
  {DRI_ID:'D05',DRI_Name:' '}
];
test('DRI lookup includes people without mail, filters inactive and archived rows',()=>{
  assert.deepEqual(searchDris(people,'小李'),people.slice(0,2));
  for(const q of ['乙方','光学','d02'])assert.deepEqual(searchDris(people,q),[people[1]]);
  assert.equal(searchDris(people,'').length,2);
});
test('DRI trigger accepts Chinese text and ignores email, URL and finished mentions',()=>{
  assert.equal(driTrigger('请＠小李')[1],'小李');
  assert.equal(driTrigger('@')[1],'');
  for(const s of ['a@example.com','https://example.org/@x','@小李 ','@小李，','##小李','#物料'])
    assert.equal(driTrigger(s),null);
});
test('composition and Enter insert just the name at the cursor without API calls',t=>{
  const handlers={},rect=()=>({top:100,bottom:140,left:10});
  const session={snapshot:{data:{DRI_Master:people}}};
  let menu;
  globalThis.innerWidth=900;globalThis.innerHeight=700;
  globalThis.document={
    addEventListener:(key,fn)=>handlers[key]=fn, body:{append:m=>menu=m},
    createElement:()=>({dataset:{},style:{},append(){},remove(){menu=null},click(){this.onclick()},
      querySelector(){},setAttribute(){},getBoundingClientRect:rect})
  };
  t.after(()=>{delete globalThis.document;delete globalThis.innerHeight;delete globalThis.innerWidth});
  installItems(()=>session);
  const target={value:'请@光核对',selectionStart:3,selectionEnd:3,isConnected:true,
    matches:()=>true,closest:()=>null,getBoundingClientRect:rect,focus(){},
    setRangeText(v,i,j){this.value=this.value.slice(0,i)+v+this.value.slice(j);this.selectionStart=this.selectionEnd=i+v.length},
    dispatchEvent(){handlers.input({target})}};
  handlers.input({target,isComposing:true});assert.ok(!menu);
  handlers.compositionend({target});assert.ok(menu);
  handlers.keydown({target,key:'Enter',preventDefault(){},stopImmediatePropagation(){}});
  assert.equal(target.value,'请@小李 核对');assert.ok(!menu);
});

test('DRI lookup supports pinyin, initials and partial spellings',()=>{
  const rows=[{DRI_Name:'王小明'},{DRI_Name:'李工'}];
  for(const q of ['wxm','wangxiaoming','xiaom'])assert.deepEqual(searchDris(rows,q),[rows[0]]);
});
