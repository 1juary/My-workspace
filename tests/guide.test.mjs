import {test} from 'node:test';
import assert from 'node:assert/strict';
import {taskIndex,matches,inView,similarNames,displayValue} from '../src/guide.js';
import {dataModel} from '../src/model.js';
import {mockSnapshot} from '../src/mock.js';

test('history search keeps scoped task and update ids, resource names and descriptions',()=>{
  const {data}=mockSnapshot();
  data.Update_Log.push({Task_ID:'MOCK-T01',Project_ID:'MOCK-P01',Update_ID:'old',Update_Date:'2025-01-01',Impact:'MAX96717',Next_Step:'确认线束',Image_Description:'连接器方向'});
  data.Update_Resource_Relation.push({Resource_ID:'MOCK-R01',Update_ID:'old'});
  const idx=taskIndex(dataModel(data,'MOCK-P01'),data);
  for(const q of ['max96717','线束','连接器方向','模板'])assert.equal(matches(idx,q).get('MOCK-T01')[0].update,'old');
  assert.equal(matches(idx,'工装').size,0);
});
test('views: exact collaborators, risk date boundaries and closed tasks',()=>{
  const t={Task_ID:'1',DRI:'甲',Collaborators:'小王、李',Due_Date:'2026-12-19',Updated_At:'2026-12-09',Status:'In Progress',Progress:.49};
  const check=(view,me='甲')=>inView(view,t,null,{myDri:me,waits:[{task:'1',value:'客户'}]},'2026-12-16');
  for(const v of ['mine','slow','soon','idle','waiting'])assert.ok(check(v));
  assert.ok(check('partner','小王'));
  assert.equal(check('partner','王'),false);
  assert.equal(check('late'),false);
  t.Status='Done';
  for(const v of ['slow','late','soon','idle']) assert.equal(check(v),false);
  assert.equal(check('waiting'),true,'retired filters show all tasks');
  assert.equal(displayValue('Progress',.65),'65%');
});
test('duplicate suggestions stay inside the chosen project',()=>{
  const tasks=[{Project_ID:'A',Task_Name:'PCB-A 打样'},{Project_ID:'B',Task_Name:'PCBA 打样'}];
  assert.deepEqual(similarNames(tasks,'A','pcba打样'),[tasks[0]]);
});
test('local search on 10000 updates keeps 100 matched source records',()=>{
  const {data}=mockSnapshot();
  for(let i=0;i<10000;i++) data.Update_Log.push({Task_ID:'MOCK-T01',Project_ID:'MOCK-P01',Update_Date:'2026-12-01',Update_ID:'u'+i,Fact:i%100?'normal':'part-id'});
  const idx=taskIndex(dataModel(data),data);
  assert.equal(matches(idx,'part-id').get('MOCK-T01').length,100);
});

import {alerts,offsets} from '../src/schedule.js';
test('schedule signals independent of stars and closed tasks, no invented dates',()=>{
  const task={Status:'Blocked',Task_Type:'Milestone',Progress:.95,Due_Date:'2026-12-18'};
  const plan={initial:'2026-12-11',progressDay:'2026-12-09',statusDay:'2026-12-13',dates:[{after:'2026-12-15'},{after:'2026-12-18'}]};
  assert.deepEqual(offsets(task,plan),{delays:2,delta:7});
  assert.equal(alerts(task,plan,'2026-12-16').length,4);
  assert.equal(alerts(task,undefined,'2026-12-16').length,0);
  assert.equal(alerts({...task,Status:'Done'},plan,'2026-12-16').length,0);
});
