// Never persist the projection as a server snapshot. Rows are copied on write.
import {today} from './model.js';
const taskFields='Task_Name Task_Type Category Status Progress Priority Start_Date Due_Date DRI Collaborators Boss_Attention Parent_Task_ID'.split(' ');
const updateFields='Update_Date Update_Type Publish_Status Fact Impact Next_Step Boss_Attention Status_After_Update Progress_After_Update'.split(' ');
const editable=(obj,fields)=>Object.fromEntries(fields.filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
export function projectView(snapshot,records){
  if(!snapshot||!records.length)return snapshot;
  const data={...snapshot.data},view={...snapshot,data};
  const tasks=data.Task_Master=data.Task_Master.slice(),updates=data.Update_Log=data.Update_Log.slice();
  const ti=new Map(tasks.map((r,i)=>[r.Task_ID,i])),ui=new Map(updates.map((r,i)=>[r.Update_ID,i]));
  const blocked=new Set();
  function mark(row,state){
    if(row&&row._sync!=='blocked')row._sync=state;
  }
  for(const rec of records){
    const {action:a,payload:p}=rec,id=rec.requestId||rec.id;
    const day=today(new Date(rec.addedAt));
    const uid=a==='createUpdate'?'U-'+id:p.Update_ID||(p.kind==='Update'?p.recordId:p.ownerType==='Update'?p.ownerId:'');
    let u=updates[ui.get(uid)];
    const tid=a==='createTask'?'T-'+id:p.Task_ID||u?.Task_ID||(p.kind==='Task'?p.recordId:p.ownerType==='Task'?p.ownerId:'');
    let t=tasks[ti.get(tid)];
    if(t)t=tasks[ti.get(tid)]={...t};
    if(u)u=updates[ui.get(uid)]={...u};
    if(rec.state==='blocked'||(tid&&blocked.has(tid))){
      if(tid)blocked.add(tid);
      mark(t,'blocked');mark(u,'blocked');continue;
    }
    const state=rec.error?'retry':'pending';
    // A concurrent refresh may have observed our write before its response arrived.
    if((a==='createTask'&&t)||(a==='createUpdate'&&u)){mark(t,state);mark(u,state);continue;}
    if(a==='createTask'&&!t){
      t={Project_ID:p.Project_ID,Task_ID:tid,Status:'Not Started',Progress:0,Record_Version:1,Created_At:new Date(rec.addedAt).toISOString()};
      ti.set(tid,tasks.push(t)-1);
    }
    if(a==='createUpdate'&&!u){
      u={Task_ID:tid,Project_ID:p.Project_ID,Update_ID:uid,Update_Date:day,Publish_Status:'Draft',Created_At:new Date(rec.addedAt).toISOString(),...editable(p,updateFields)};
      ui.set(uid,updates.push(u)-1);
    }
    if(a==='editUpdate'&&u)Object.assign(u,editable(p,updateFields));
    if(t&&['createTask','updateTask','createUpdate'].includes(a)){
      const old=t.Status;
      if(a==='createUpdate'){
        if(p.Status_After_Update)t.Status=p.Status_After_Update;
        if(p.Progress_After_Update!=null&&p.Progress_After_Update!=='')t.Progress=p.Progress_After_Update;
      }else Object.assign(t,editable(p,taskFields));
      if(t.Status==='Done'){t.Progress=1;t.Completion_Date=t.Completion_Date||p.Update_Date||day;}
      else if(old==='Done'){t.Completion_Date='';if(p.Progress==null&&p.Progress_After_Update==null)t.Progress=0;}
    }
    mark(t,state);mark(u,state);
    const target=u||t;
    if(target&&(p.imageBase64||p.Image_URL!==undefined||a==='editImage')){
      target.Image_URL=(Array.isArray(p.imageBase64)?p.imageBase64.join('\n'):p.imageBase64)|| (p.Image_URL??target.Image_URL);
      target.Image_Description=p.Image_Description||'';
    }
    const file=p.attachedResource||(a==='attachResource'?p.resource:null);
    if(file&&target&&(file.Link||file.Parent_Folder_URL)){
      const kind=u?'Update':'Task',key=kind+'_Resource_Relation',rid='local-'+id;
      data.Resource_Master=[...data.Resource_Master,{...file,Resource_ID:rid,Scope:'Project',Owner_Project_ID:target.Project_ID,
        Link:file.Link||file.Parent_Folder_URL,Resource_Type:file.Link?file.Resource_Type:'Folder',_sync:state}];
      data[key]=[...data[key],{Relation_ID:rid,Resource_ID:rid,[kind+'_ID']:uid||tid,Relation_Type:file.Relation_Type}];
    }
    if(['setWaiting','setConclusion'].includes(a)&&snapshot.activity?.guide){
      const guide=view.activity.guide,key=a==='setWaiting'?'waits':'pins';
      const list=guide[key].filter(x=>x.task!==tid);
      list.push({task:tid,value:p.value,version:p.expected});
      view.activity={...view.activity,guide:{...guide,[key]:list}};
    }
  }
  return view;
}

export function mergeDelta(snapshot,record,result){
  const d=result?.delta;
  if(!snapshot||!d||result.deduplicated||result.pendingProgress||d.version!== (record.requestId||record.id)||!d.rows?.length)return null;
  const data={...snapshot.data},taskRevisions={...snapshot.taskRevisions},updateRevisions={...snapshot.updateRevisions};
  for(const {table,row,revision} of d.rows){
    if(!['Task_Master','Update_Log'].includes(table)||!row)return null;
    const key=table==='Task_Master'?'Task_ID':'Update_ID';
    if(!row[key]||!data.Project_Master.some(p=>p.Project_ID===row.Project_ID))return null;
    const i=data[table].findIndex(r=>r[key]===row[key]);
    const list=data[table]=data[table].slice();
    if(key==='Task_ID'){
      if(!revision||Number(list[i]?.Record_Version||0)>Number(row.Record_Version))return null;
      taskRevisions[row.Task_ID]=revision;
    }
    if(key==='Update_ID'&&revision)updateRevisions[row.Update_ID]=revision;
    if(i<0)list.push(row);else list[i]=row;
  }
  return {...snapshot,data,taskRevisions,...(snapshot.updateRevisions?{updateRevisions}:{})};
}

