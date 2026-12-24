import {el,button,dialog} from './ui.js';
import {dataModel} from './model.js';

const fields={
  Task_Name:'任务名称',DRI:'负责人',Due_Date:'截止日期',Status:'状态',Progress:'进度',Category:'分类',
  Task_Type:'任务类型',Collaborators:'协作人',Update_Type:'动态类型',Update_Date:'动态日期',
  Fact:'客观事实',Impact:'影响评估',Next_Step:'下一步行动',Publish_Status:'发布范围',
  Status_After_Update:'更新后状态',Progress_After_Update:'更新后进度',Boss_Attention:'BOSS 关注'
};
const date=t=>new Date(t).toLocaleString('zh-CN',{hour12:false});
export function capture(model){
  const projects=new Map(model.projects.map(p=>[p.Project_ID,{}]));
  for(const row of [...model.tasks,...model.updates]){
    if(row._sync||!projects.has(row.Project_ID)||row.Update_ID&&row.Task_ID&&!model.taskById.has(row.Task_ID))continue;
    const key=row.Update_ID?'u:'+row.Update_ID:'t:'+row.Task_ID;
    const values={};
    for(const k of Object.keys(fields))if(Object.hasOwn(row,k))values[k]=String(row[k]??'');
    projects.get(row.Project_ID)[key]={values,task:row.Task_ID,update:row.Update_ID,
      version:row.Record_Version,by:row.Updated_By,at:row.Updated_At,created:row.Created_At,author:row.Created_By};
  }
  return projects;
}
export function compare(old,now){
  const rows=[];
  for(const [key,item] of Object.entries(now)){
    const prev=old[key],v=item.values;
    const changes=Object.entries(fields).filter(([k])=>(prev?.values[k]??'')!==(v[k]??''))
      .map(([k,label])=>[label,prev?.values[k]||'—',v[k]||'—']);
    if(prev&&!changes.length)continue;
    const type=item.update?(v.Update_Type==='Decision'?'决策':'动态'):'任务';
    const status=prev?.values.Status;
    const label=v.Status==='Blocked'&&status!=='Blocked'?'任务阻塞':
      status==='Blocked'&&v.Status!=='Blocked'?'解除阻塞':(prev?'修改':'新增')+type;
    const stamped=prev&&item.version&&item.version!==prev.version&&item.at!==prev.at;
    rows.push({key,item,label,changes,by:prev?(stamped?item.by:''):item.author,at:prev?(stamped?item.at:''):item.created});
  }
  return rows;
}

// Only confirmed server snapshots can establish a baseline. Acknowledgments use
// the same compare-and-set transaction as local drafts, in a separate namespace.
export async function trackChanges(ready,snapshot){
  const [connection,store]=await ready;
  if(!store||!connection)throw Error('浏览器存储不可用');
  const model=dataModel(snapshot.data);
  const result=new Map();
  for(const [project,now] of capture(model)){
    const id=JSON.stringify(['pm.changes.v1',connection,snapshot.activity?.self||'admin',project]);
    const saved=await store.snapshot(id);
    let old=saved?.rows||now;
    let version=saved?.version||'';
    let since=saved?.since||Date.now();
    async function write(rows,time){
      const next=crypto.randomUUID();
      await store.writeDraft({id,version},{version:next,rows,since:time});
      version=next;old=rows;since=time;
    }
    if(!saved)await write(now,since);
    else if(Object.keys(old).some(k=>!now[k]))
      await write(Object.fromEntries(Object.entries(old).filter(([k])=>now[k])),since);
    const changes=compare(old,now);
    result.set(project,{changes,get since(){return since},async mark(row){
      if(!changes.length)return;
      const all=!row||changes.length===1;
      await write(all?now:{...old,[row.key]:row.item},all?Date.now():since);
      if(all)changes.length=0;
      else changes.splice(changes.indexOf(row),1);
    }});
  }
  return result;
}

export function changesButton(ctx){
  const pending=ctx.changes;
  const trigger=button('近期变更',open,'pm-filter');
  trigger.title='对比本机上次确认后的变化';
  let groups=[];
  function count(){
    const n=groups.reduce((sum,g)=>sum+g.changes.length,0);
    trigger.textContent='近期变更'+(n?' '+n:'');
  }
  const loaded=pending?.then(map=>{
    if(!map)return;
    groups=ctx.model.projects.map(p=>({project:p,group:map.get(p.Project_ID)}))
      .filter(x=>x.group).map(({project,group})=>({project,group,changes:group.changes}));
    count();
  });
  async function open(){
    await loaded;
    if(!trigger.isConnected)return;
    const body=el('div','','work-body');
    const modal=dialog('近期变更',body,'work-modal');
    const stale=()=>ctx.current().changes!==pending||ctx.current().scope!==ctx.scope;
    const alert=el('small','','work-feedback');
    alert.setAttribute('role','status');
    async function mark(group,row){
      if(body.inert)return;
      if(stale()){alert.textContent='数据已刷新，请重新打开近期变更。';return}
      body.inert=true;
      try{await group.mark(row);count();draw()}
      catch{alert.textContent='查看位置未保存，请刷新后重试。'}
      finally{body.inert=false}
    }
    function draw(){
      const list=el('div','','work-list');
      body.replaceChildren(el('small','对比本机已确认的数据。多次修改合并显示，仅列出当前可见的任务和动态。确认变更不影响提醒。','muted'),alert,list);
      if(!groups.length)list.append(el('p',pending?'无法读取本机记录，请检查浏览器存储后刷新。':'联网同步后开始记录变化。','empty'));
      for(const {project,group,changes} of groups){
        const head=el('div','','work-tabs');
        head.append(el('strong',project.Project_Code+' · '+changes.length),el('small','基准 '+date(group.since),'muted'));
        if(changes.length)head.append(button('确认本项目全部',()=>mark(group)));
        list.append(head);
        if(!changes.length)list.append(el('small','已记录当前状态，暂无新变化。','muted'));
        for(const row of changes){
          const {item,changes:diff,label,by,at}=row;
          const card=el('article','','work-card'),top=el('header');
          top.append(el('span',label),el('strong',ctx.model.taskById.get(item.task)?.Task_Name||'项目级动态'));
          const detail=el('details');
          detail.append(el('summary',diff.map(a=>a[0]).join('、')||'查看记录'));
          for(const [name,before,after] of diff){
            detail.append(el('strong',name));
            if(!label.startsWith('新增'))detail.append(el('p','之前 · '+before,'muted'));
            detail.append(el('p','现在 · '+after,'work-reply'));
          }
          const actions=el('div','','work-tabs');
          if(item.task)actions.append(button('查看原记录 ↗',()=>{
            if(stale()){alert.textContent='数据已刷新，请重新打开。';return}
            modal.close();ctx.current().openTask(item.task,false,true,item.update?{update:item.update}:null,'');
          },'text-button'));
          actions.append(button('已查看',()=>mark(group,row)));
          card.append(top,el('small',[by||'操作人未知',at||'时间未知',item.update||item.task].join(' · '),'muted'),detail,actions);
          list.append(card);
        }
      }
    }
    draw();
  }
  return trigger;
}
