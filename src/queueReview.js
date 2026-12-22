import {displayValue} from './guide.js';
import {referenceText} from './items.js';

const labels={
  Task_Name:'任务名称',Category:'分类',DRI:'负责人',Collaborators:'协作者',Start_Date:'开始日期',Due_Date:'截止日期',
  Task_Type:'任务类型',Priority:'优先级',Status:'状态',Progress:'进度',Completion_Date:'完成日期',Sort_Order:'排序',
  Boss_Attention:'BOSS 关注',Status_After_Update:'更新后状态',Progress_After_Update:'更新后进度',
  Update_Date:'动态日期',Update_Type:'动态类型',Publish_Status:'发布范围',Fact:'客观事实',Impact:'影响评估',Next_Step:'下一步行动',
  Resource_Name:'资源名称',Resource_Type:'资源类型',Link:'资源链接',Description:'资源说明',Parent_Folder_URL:'所在目录',
  Resource_Icon:'图标',Scope:'资源范围',Image_URL:'图片',Image_Description:'图片说明',Schedule_Reason:'调整原因',
  Project_Code:'项目代号',Project_Name:'项目名称',Project_Phase:'阶段',Project_Status:'项目状态',Relation_Type:'关联类型'
};
const node=(tag,text='',cls='')=>{
  const el=document.createElement(tag);el.textContent=text;el.className=cls;return el;
};
function time(value){
  if(!value||!Number.isFinite(new Date(value).getTime()))return '时间未记录';
  return new Date(value).toLocaleString('zh-CN',{hour12:false});
}
export function targetOf(record,data={}){
  const p=record.payload,kind=p.kind||p.ownerType||p.table?.split('_')[0];
  const id=p.recordId||p.ownerId||p.baseLink?.[kind+'_ID'];
  const uid=p.Update_ID||(kind==='Update'&&id);
  const update=uid&&data.Update_Log?.find(u=>u.Update_ID===uid);
  const tid=p.Task_ID||update?.Task_ID||(kind==='Task'&&id);
  const task=tid&&data.Task_Master?.find(t=>t.Task_ID===tid);
  const resource=data.Resource_Master?.find(r=>r.Resource_ID===(p.Resource_ID||(kind==='Resource'&&id)));
  const project=data.Project_Master?.find(r=>r.Project_ID===(task?.Project_ID||update?.Project_ID||p.Project_ID||resource?.Owner_Project_ID));
  const row=uid?update:resource||task;
  const name=task?.Task_Name||p.baseTask?.Task_Name||p.Task_Name||resource?.Resource_Name||p.Resource_Name||p.Project_Name;
  return {row,tid,uid,title:[project?.Project_Code||p.Project_Code,name||tid||uid,update?.Update_Date&&update.Update_Date+' 动态'].filter(Boolean).join(' · ')};
}
export function queueContext(action,payload,current){
  const {row,title}=targetOf({action,payload},current.snapshot?.data);
  const actor=current.config?.profile?.name||current.config?.profile?.email||'管理员';
  const base={};
  if(row&&['saveResource','updateTask','editImage'].includes(action)&&
    (payload.expectedVersion===undefined||Number(row.Record_Version||0)===payload.expectedVersion)){
    for(const k in labels)if(Object.hasOwn(payload,k)||k==='Image_URL'&&payload.imageBase64)base[k]=row[k]??'';
  }
  return {actor,title,base};
}
export function differences(record,data){
  const {payload:p,action}=record;
  const {row}=targetOf(record,data);
  const base={...record.context?.base,...p.baseTask,...p.baseUpdate};
  if(action==='editImage')Object.assign(base,{Image_URL:p.previousUrl,Image_Description:p.previousDescription});
  const values={...p};
  if(p.imageBase64)values.Image_URL='待上传 '+(Array.isArray(p.imageBase64)?p.imageBase64.length:1)+' 张';
  const rows=[];
  for(const [key,label] of Object.entries(labels)){
    const k=key.replace('_After_Update','');
    const local=Object.hasOwn(values,key);
    const add=action==='createTask'||action==='registerProject'||action==='createUpdate'&&k===key||action==='saveResource'&&!p.Resource_ID;
    const before=add?'':base[k],now=add?'':row?(row[k]??''):undefined;
    if(!local&&(key!==k||before===undefined||now===undefined||before===now||action==='createUpdate'))continue;
    const after=local?values[key]:before;
    if(local&&before===after&&now===before)continue;
    if(add&&(after===''||after===undefined))continue;
    const state=!local?'仅团队修改':add?'新增':now===undefined?'未获取当前值':now===after?'双方一致':
      before===undefined?'原值未记录':now===before?'本地修改':before===after?'仅团队修改':'双方修改';
    rows.push({key,k,label,before,now,after,state,local,add});
  }
  return rows;
}
export function splitChange(a,b){
  const x=Array.from(a),y=Array.from(b);
  let i=0,j=0;
  while(i<x.length&&i<y.length&&x[i]===y[i])i++;
  while(j<x.length-i&&j<y.length-i&&x[x.length-1-j]===y[y.length-1-j])j++;
  return [y.slice(0,i).join(''),y.slice(i,y.length-j).join(''),j?y.slice(-j).join(''):''];
}
function text(k,v,data){
  if(v===undefined)return '未记录';
  if(k==='Update_Type')return ({Progress:'进展',Risk:'风险',Blocker:'阻塞',Decision:'决策',Milestone:'里程碑',General:'一般'})[v]||String(v);
  if(k==='Image_URL'&&v&&!String(v).startsWith('待上传'))return String(v).split('\n').filter(Boolean).length+' 张 · '+v;
  return referenceText(displayValue(k,v),data).replace(/〔(?:ITM|CNT)-[^｜〕]+｜([^〕]+)〕/g,'$1');
}
export function renderChanges(panel,record,snapshot,fresh=false){
  const data=snapshot?.data,p=record.payload;
  const {title,tid,uid,row}=targetOf(record,data);
  const rows=differences(record,data);
  const head=node('header');
  head.append(node('h3',title||record.context?.title||'待同步记录'),
    node('small',[tid,uid].filter(Boolean).join(' · ')),
    node('p',[record.context?.actor||'本机提交人未记录',time(record.addedAt)+' 入队',record.failedAt&&time(record.failedAt)+' 最近失败'].filter(Boolean).join(' · ')));
  if(row?.Updated_At)head.append(node('small','整条记录最后更新 · '+(row.Updated_By||'未记录')+' · '+time(row.Updated_At)));
  const conflicts=rows.filter(r=>r.state==='双方修改').length;
  head.append(node('p',(fresh?'已核对线上数据':'本机快照，尚未核对线上数据')+' · '+rows.length+' 个字段'+(conflicts?' · '+conflicts+' 个双方修改':'')));
  panel.replaceChildren(head);
  const slots=new Map();
  for(const r of rows){
    const block=node('section','','change-block');
    const heading=node('div','','change-name');
    heading.append(node('strong',r.label),node('small',r.state,r.state==='双方修改'?'collision':''));
    const author=fresh&&snapshot.fieldAuthors?.[r.k];
    if(author&&!r.add&&r.now!==r.before)heading.append(node('small','最近记录 · '+author.actor+' · '+time(author.at)));
    if(fresh&&!author&&!r.add&&r.before!==undefined&&r.now!==undefined&&r.now!==r.before)
      heading.append(node('small','字段修改人及时间未确认'));
    const cells=node('div','','change-cells');
    for(const [name,value,cls] of [['编辑前',r.before,'base'],[fresh?'团队当前':'本机快照',r.now,'team'],['我的修改',r.after,'mine']]){
      if(r.add&&cls!=='mine')continue;
      const cell=node('div','',cls);
      cell.append(node('small',name));
      const str=text(r.k,value,data);
      if(r.before!==undefined&&value!==undefined&&!r.add&&cls!=='base'&&r.before!==value){
        const original=text(r.k,r.before,data);
        const oldLines=original.split('\n'),lines=str.split('\n');
        const highlight=(before,after)=>{
          const [a,b,c]=splitChange(before,after);
          cell.append(a,node('mark',b||'〔删除〕'),c);
        };
        if(original===str)cell.append(str);
        else if(lines.length!==oldLines.length)highlight(original,str);
        else lines.forEach((line,i)=>{
          if(i)cell.append('\n');
          if(oldLines[i]===line)cell.append(line);
          else highlight(oldLines[i],line);
        });
      }else cell.append(str);
      cells.append(cell);
    }
    if(r.add)cells.classList.add('single');
    block.append(heading,cells);panel.append(block);
    if(r.local)slots.set(r.key,heading);
  }
  const linked=p.attachedResource||p.resource||p.baseLink;
  if(linked)panel.append(node('p','关联资源 · '+[linked.Resource_Name||linked.Resource_ID,linked.Link,linked.Relation_Type].filter(Boolean).join(' · ')));
  if(record.savedUpdateId)panel.append(node('p','动态正文已保存，本次只核对任务状态和进度。'));
  return slots;
}
