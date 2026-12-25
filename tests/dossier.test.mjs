import test from 'node:test';
import assert from 'node:assert/strict';
import {projectFacts} from '../src/dossier.js';

test('dossier follows project IDs and only treats pinned published decisions as effective',()=>{
 const project={Project_ID:'p',Project_Name:'old'};
 const t={Project_ID:'p',Task_ID:'1',Task_Type:'Risk'};
 const decision={Project_ID:'p',Task_ID:'1',Update_Type:'Decision',Publish_Status:'Published'};
 const model={projects:[project],tasks:[t,{...t,Project_ID:'other',DRI:'hidden'}],
 updates:[{...decision,Update_ID:'u'},{...decision,Update_ID:'new'},
 {...decision,Publish_Status:'Draft'},{...decision,Project_ID:'other'}],
 related:()=>[{Owner_Project_ID:'other'},{Owner_Project_ID:'p',Link:'javascript:void(0)'}]};
 const guide={pins:[{task:'1',value:'u'}]};
 project.Project_Name='new';
 const facts=projectFacts(model,'p',guide);
 assert.equal(facts.project.Project_Name,'new');
 assert.equal(facts.decisions[0].current.Update_ID,'u');
 assert.equal(facts.decisions[0].others.length,1);
 assert.equal(facts.risks.length,1);
 assert.equal(facts.contacts.length,0);
 assert.equal(facts.docs.length,1);
 assert.equal(projectFacts(model,'other',guide),null);
 assert.equal(projectFacts(model,'p').decisions[0].current,undefined);
});
