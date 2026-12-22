import {el,button,field,dialog} from './ui.js';
import {GRANTS} from './access.js';
import {MATRIX} from './permissions.js';

const tables={Project_Master:'项目',Task_Master:'任务',Update_Log:'动态',DRI_Master:'人员',Category_Master:'分类',Resource_Master:'资源'};
const ids={Project_Master:'Project_ID',Task_Master:'Task_ID',Update_Log:'Update_ID',DRI_Master:'DRI_ID',Category_Master:'Category_ID',Resource_Master:'Resource_ID'};
const names={Project_Master:'Project_Name',Task_Master:'Task_Name',Update_Log:'Fact',DRI_Master:'DRI_Name',Category_Master:'Category_Name',Resource_Master:'Resource_Name'};
const gone=r=>String(r.Is_Archived).toLowerCase()==='true'||r.Publish_Status==='Archived';
const definitions={
  Project_Master:[['Project_Name','项目名称'],['Customer','客户'],['Project_Owner','项目负责人'],['Project_Phase','阶段'],['Project_Status','状态',['正常','风险','延期','暂停','关闭']],['Planned_Start_Date','计划开始'],['Actual_Start_Date','实际开始'],['Target_Date','目标日期'],['Actual_Close_Date','实际结案'],['Active','启用'],['Drive_Root_Folder_ID','Drive 目录 ID（不迁移文件）']],
  DRI_Master:[['DRI_Name','姓名'],['Entity_Type','人员类型'],['Organization','公司或组织'],['Department_Role','部门及职务'],['Email_or_Contact','邮箱或联系方式'],['Active','启用'],['Notes','备注']],
  Category_Master:[['Category_Name','分类名称'],['Sort_Order','排序'],['Active','启用'],['Notes','备注']]
};
function grid(headers,rows){
  const table=el('table','','admin-grid');
  const head=table.createTHead().insertRow();
  for(const h of headers)head.append(el('th',h));
  const body=table.createTBody();
  for(const row of rows){
    const tr=body.insertRow();
    for(const cell of row)tr.insertCell().append(cell??'');
  }
  return table;
}
export function health(data){
  const issues=[];
  const tasks=new Map(data.Task_Master.map(r=>[r.Task_ID,r]));
  const people=data.DRI_Master.filter(r=>!gone(r)&&String(r.Active)!=='false');
  const cats=data.Category_Master?.filter(c=>c.Active===true)||[];
  for(const u of data.Update_Log.filter(r=>!gone(r)&&r.Task_ID)){
    const task=tasks.get(u.Task_ID);
    if(!task||task.Project_ID!==u.Project_ID)issues.push([task?'项目归属不一致':'任务不存在','Update_Log',u]);
  }
  for(const t of data.Task_Master.filter(r=>!gone(r))){
    if(t.DRI&&!people.some(p=>p.DRI_Name===t.DRI&&(!t.DRI_ID||t.DRI_ID===p.DRI_ID)))issues.push(['负责人未匹配','Task_Master',t]);
    if(cats.length&&!cats.some(c=>c.Category_Name===t.Category))issues.push(['分类失效','Task_Master',t]);
    if(t.Start_Date&&t.Due_Date&&t.Start_Date>t.Due_Date)issues.push(['日期异常','Task_Master',t]);
    if(t.Status==='Done'&&Number(t.Progress)!==1)issues.push(['已完成但进度异常','Task_Master',t]);
    if(t.Parent_Task_ID&&tasks.get(t.Parent_Task_ID)?.Project_ID!==t.Project_ID)issues.push(['父任务异常','Task_Master',t]);
  }
  for(const [k,col] of [['DRI_Master','Email_or_Contact'],['DRI_Master','DRI_Name'],['Resource_Master','Link']]){
    const seen=new Set();
    for(const row of data[k].filter(r=>!gone(r)&&r[col])){
      const value=String(row[col]).trim().toLowerCase();
      if(seen.has(value))issues.push([k==='DRI_Master'?'人员信息重复':'链接重复',k,row]);
      seen.add(value);
    }
  }
  for(const kind of ['Project','Task','Update']){
    const key=kind==='Update'?'Update_Log':kind+'_Master';
    for(const link of data[kind+'_Resource_Relation']){
      const parent=data[key].find(r=>r[ids[key]]===link[kind+'_ID']);
      const item=data.Resource_Master.find(r=>r.Resource_ID===link.Resource_ID);
      if(!parent||!item||item.Scope==='Project'&&item.Owner_Project_ID!==parent.Project_ID)
        issues.push(['资源关联异常',key,parent||{[names[key]]:link.Relation_ID}]);
    }
  }
  return issues;
}

export function adminConsole(api,guard,refresh,members){
  const root=el('div','','admin-root'),tabs=el('div','','actions'),bar=el('div','','actions');
  const status=el('p','正在读取管理数据…','muted'),area=el('div','','admin-area');
  const shell=dialog('系统管理',root,'pm-admin');
  const search=el('input');search.placeholder='搜索名称、编号、负责人…';search.type='search';
  root.append(tabs,bar,status,area);
  let state,active='权限表',busy=false;
  const project=id=>state.data.Project_Master.find(p=>p.Project_ID===id)?.Project_Code||id;
  const label=(k,r)=>[r.Project_ID&&project(r.Project_ID),r.Update_Date,String(r[names[k]]||r[ids[k]]||'').slice(0,100)].filter(Boolean).join(' · ');
  const matches=v=>String(v).toLowerCase().includes(search.value.trim().toLowerCase());
  async function reload(){
    if(busy)return;
    busy=true;status.textContent='正在刷新…';
    try{state=await api.call('adminOverview');render();}
    catch(e){status.textContent='管理数据读取失败，请核对 GAS 版本。'+e.message;}
    finally{busy=false;}
  }
  function edit(k,r,action){
    const data=state.data,form=el('form','','view-stack'),fields=el('div','','form-grid'),error=el('p','','error');
    const titles={save:r?'编辑':'新增',archive:'归档',restore:'恢复',move:'调整归属',transfer:'批量转派',merge:'合并'};
    const title=titles[action]+tables[k];
    const version=state.version;
    const modal=dialog(title,form,'pm-admin-edit');
    const controls={};
    const add=([key,name,choices])=>{
      const c=field(name,key,{type:key==='Active'?'checkbox':key.endsWith('_Date')?'date':key==='Sort_Order'?'number':key==='Notes'?'textarea':'text',
        choices,value:r?.[key]??(key==='Active'?true:key==='Sort_Order'?0:''),required:[names[k],'target','Project_ID'].includes(key)});
      controls[key]=c.input;fields.append(c.wrapper);return c.input;
    };
    if(r)form.append(el('strong',label(k,r)));
    const options=(name,filter=()=>true)=>data[name].filter(x=>!gone(x)&&x!==r&&filter(x)).map(x=>[x[ids[name]],label(name,x)]);
    if(action==='save')definitions[k].forEach(add);
    if(action==='transfer'||action==='merge')add(['target','目标'+tables[k],[['','请选择'],...options(k,x=>String(x.Active)!=='false'&&(k!=='Task_Master'||x.Project_ID===r.Project_ID))]]);
    if(action==='move'){
      const p=add(['Project_ID','所属项目',options('Project_Master')]);
      const isTask=k==='Task_Master',key=isTask?'Parent_Task_ID':'Task_ID';
      const parent=add([key,isTask?'父任务':'所属任务',[]]);
      function choices(){
        parent.replaceChildren(new Option(isTask?'无父任务':'项目级动态',''));
        for(const [id,title] of options('Task_Master',t=>t.Project_ID===p.value))parent.add(new Option(title,id));
        if([...parent.options].some(o=>o.value===r[key]))parent.value=r[key];
      }
      p.onchange=choices;choices();
      if(!isTask&&r.Task_ID){
        const task=data.Task_Master.find(t=>t.Task_ID===r.Task_ID);
        if(task&&task.Project_ID!==r.Project_ID)form.append(button('按原任务修正项目为 '+project(task.Project_ID),()=>{p.value=task.Project_ID;choices();}));
      }
    }
    if(r&&k==='Task_Master'){
      const updates=data.Update_Log.filter(u=>u.Task_ID===r.Task_ID);
      const count=data.Task_Resource_Relation.filter(l=>l.Task_ID===r.Task_ID).length+data.Update_Resource_Relation.filter(l=>updates.some(u=>u.Update_ID===l.Update_ID)).length;
      form.append(el('p','涉及 '+updates.length+' 条动态、'+count+' 个资料关联。跨项目移动会改变阅读范围，附件不搬迁。','muted'));
    }
    if(r&&['DRI_Master','Category_Master'].includes(k)){
      const n=data.Task_Master.filter(t=>k==='DRI_Master'?t.DRI===r.DRI_Name:t.Category===r.Category_Name).length;
      form.append(el('p','当前关联 '+n+' 条任务。改名、转派或合并会同步变更关联任务。','muted'));
    }
    if(action==='merge')form.append(el('p',k==='Task_Master'?'动态与资源将移至目标，原任务归档。目标任务状态与进度不变，恢复原任务不撤销合并。':'关联任务将转到目标，原条目停用。恢复启用不会自动撤销合并。','muted'));
    if(k==='Resource_Master'){
      const n=['Project','Task','Update'].reduce((total,kind)=>total+data[kind+'_Resource_Relation'].filter(x=>x.Resource_ID===r.Resource_ID).length,0);
      form.append(el('p','涉及 '+n+' 处关联，仅影响工作台展示，不删除源文件。'));
    }
    if(k==='Update_Log')form.append(el('p','不回滚原任务的进度，不撤销已发邮件。恢复时沿用原发布范围，未知状态按团队内部处理。','muted'));
    const reason=field('操作原因','reason',{required:action!=='save',maxLength:300});
    const submit=el('button','确认'+titles[action],'primary');submit.type='submit';
    form.append(fields,reason.wrapper,error,submit);
    let pendingWrite;
    form.onsubmit=async e=>{
      e.preventDefault();if(busy)return;
      const values=Object.fromEntries(Object.entries(controls).map(([key,c])=>[key,c.type==='checkbox'?c.checked:c.value]));
      if(!confirm(title+'将写入共享数据库，确认继续？'))return;
      busy=true;submit.disabled=true;
      try{
        await guard();
        const payload={version,table:k,recordId:r?.[ids[k]],action,fields:values,reason:reason.input.value};
        const key=JSON.stringify(payload);
        if(pendingWrite?.key!==key)pendingWrite={key,id:crypto.randomUUID()};
        await api.call('adminWrite',payload,pendingWrite.id);
        modal.close();busy=false;await Promise.all([refresh(),reload()]);
      }catch(e){error.textContent=e.message;submit.disabled=false;}
      finally{busy=false;}
    };
  }
  function render(){
    const data=state?.data;
    area.replaceChildren();bar.replaceChildren(search,button('刷新',reload),button('成员授权',members));
    for(const b of tabs.children)b.classList.toggle('primary',b.textContent===active);
    if(active==='权限表'){
      status.textContent='“可授权”默认关闭。在成员授权中按人员勾选，项目范围与功能权限分别生效。';
      area.append(grid(['模块','操作','管理员','编辑','只读','说明'],MATRIX.filter(row=>matches(row.join(' '))).map(row=>row.map(c=>Object.hasOwn(GRANTS,c)?'可授权':c))));
      return;
    }
    if(!data){status.textContent='请先部署新版 GAS，再点击刷新。';return;}
    if(active==='日志'){
      const rows=state.log.filter(l=>matches(JSON.stringify(l)));
      status.textContent='最近 300 次业务写入。成员权限变更见成员授权中的操作历史。';
      area.append(grid(['时间','操作人','操作','目标及变动'],rows.map(l=>{
        const detail=el('details');detail.append(el('summary',l.target||'详情'));
        if(l.reason)detail.append(el('p',l.reason));
        for(const [,key,a,b] of l.changes)detail.append(el('p',key+'：'+a+' → '+b));
        if(l.history)detail.append(el('pre',JSON.stringify(l.history,null,2)));
        return [new Date(l.at).toLocaleString(),l.actor,l.action,detail];
      })));return;
    }
    const key=Object.keys(tables).find(k=>tables[k]===active);
    if(['Category_Master','DRI_Master'].includes(key)&&data[key])bar.append(button('新增'+active,()=>edit(key,null,'save'),'primary'));
    const trash=active==='回收站';
    const rows=(active==='体检'?health(data):Object.keys(tables).filter(k=>trash||k===key).flatMap(k=>(data[k]||[]).filter(r=>gone(r)===trash).map(r=>[tables[k],k,r])))
      .filter(([issue,k,r])=>matches(issue+' '+label(k,r)+' '+JSON.stringify(r)));
    status.textContent=rows.length+' 条'+(active==='体检'?' · 仅读取数据，不自动修复':key==='Project_Master'?' · 新项目请从快速记录登记':key==='Category_Master'&&!data[key]?' · 请先初始化分类字典':'');
    area.append(grid(['类型','名称 / 内容','状态','操作'],rows.map(([issue,k,r])=>{
      const actions=el('div','','actions'),add=(title,op)=>actions.append(button(title,()=>edit(k,r,op)));
      if(r[ids[k]]){
        if(trash)add('恢复','restore');
        else{
          if(definitions[k])add('编辑','save');
          if(k==='Task_Master'||k==='Update_Log')add('调整归属','move');
          if(k==='DRI_Master')add('转派','transfer');
          if(['Task_Master','DRI_Master','Category_Master'].includes(k))add('合并','merge');
          if(k!=='Category_Master')add('归档','archive');
        }
      }
      const title=el('div',label(k,r));title.append(el('small',r[ids[k]]||'','muted'));
      return [issue,title,trash?'已归档':r.Status||r.Project_Status||r.Publish_Status||(String(r.Active)==='false'?'停用':'在用'),actions];
    })));
  }
  for(const name of ['权限表',...Object.values(tables),'体检','回收站','日志'])tabs.append(button(name,()=>{active=name;search.value='';render();}));
  search.oninput=()=>{render();search.focus();};
  render();void reload();
  return shell;
}
