import {button,el,dialog,field} from './ui.js';
import {itemKeywords} from './items.js';
import {percent} from './model.js';

const splitNames = x=>String(x||'').split(/[,，、;；\n]/).map(s=>s.trim()).filter(Boolean);
const fold = x=>String(x||'').toLowerCase();
export function taskIndex(model,data) {
  const filesByOwner=new Map();
  if(data){
    const resources=new Map(model.resources.map(r=>[r.Resource_ID,r]));
    for(const type of ['Task','Update']){
      for(const link of data[type+'_Resource_Relation']||[]){
        const file=resources.get(link.Resource_ID);
        if(!file)continue;
        const key=type+':'+link[type+'_ID'];
        if(!filesByOwner.has(key))filesByOwner.set(key,[]);
        filesByOwner.get(key).push(file);
      }
    }
  }
  const map=new Map();
  function add(task,update,label,text) {
    if (!task || !text) return;
    if(!map.has(task)) map.set(task,[]);
    const readable=String(text).replace(/^<!--pm-grid:.*-->$/gm,'').replace(/^\|[ |:-]+\|$/gm,'');
    map.get(task).push({update,label,text:readable,key:fold(readable)});
    const keywords=itemKeywords(text);
    if(keywords)map.get(task).push({update,label:'关联物料',text:keywords,key:fold(keywords)});
  }
  function files(task,id) {
    const type=id?'Update':'Task';
    const rows=data?filesByOwner.get(type+':'+(id||task))||[]:model.related(type,id||task);
    for(const r of rows){
      add(task,id,'资料',r.Resource_Name);
      add(task,id,'资料说明',r.Description);
    }
  }
  for(const t of model.tasks) {
    for(const [k,label] of Object.entries({Task_Name:'任务',Task_ID:'编号',Category:'分类',DRI:'负责人',Collaborators:'协作',Image_Description:'图片说明'}))
      add(t.Task_ID,'',label,t[k]);
    files(t.Task_ID,'');
  }
  for(const u of model.updates) {
    if(!u.Task_ID || !model.taskById.has(u.Task_ID)) continue;
    for(const [k,label] of Object.entries({Fact:'事实',Impact:'影响',Next_Step:'下一步',Image_Description:'图片说明'}))
      add(u.Task_ID,u.Update_ID,u.Update_Date+' · '+label,u[k]);
    files(u.Task_ID,u.Update_ID);
  }
  return map;
}

export function matches(index,query) {
  const hits=new Map();
  if(query) for(const [id,fields] of index) {
    const found=fields.filter(f=>f.key.includes(query));
    if(found.length) hits.set(id,found);
  }
  return hits;
}

function highlight(root,query) {
  if(!query) return;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const nodes=[];
  while(walker.nextNode()) if(!walker.currentNode.parentElement.closest('button,form,mark,script,style,textarea,select')) nodes.push(walker.currentNode);
  for(const node of nodes){
    const value=node.data, key=fold(value);
    let start=0,i=key.indexOf(query);
    if(i<0) continue;
    const frag=document.createDocumentFragment();
    while(i>=0){
      frag.append(value.slice(start,i),el('mark',value.slice(i,i+query.length)));
      start=i+query.length;
      i=key.indexOf(query,start);
    }
    frag.append(value.slice(start));
    node.replaceWith(frag);
  }
}

export function locate(body,hit,query) {
  if(!hit) return;
  const target=hit.update?[...body.querySelectorAll('[data-update-id]')].find(n=>n.dataset.updateId===hit.update):body;
  if(!target) return;
  if(!hit.update && ['协作','编号'].includes(hit.label)) body.querySelector('.drawer-task-more').open=true;
  highlight(target,query);
  const focus=target.querySelector('mark')||target;
  for(let p=focus.parentElement;p && p!==body;p=p.parentElement) if(p.tagName==='DETAILS') p.open=true;
  requestAnimationFrame(()=>{if(focus.isConnected) focus.scrollIntoView({block:'center'});});
}

export function hitList(content,ctx,t,hits,query) {
  if(!hits?.length) return content;
  const box=el('div','','hit-list');
  box.append(content);
  const extra=el('details');
  if(hits.length>1) extra.append(el('summary','另有 '+(hits.length-1)+' 处匹配'));
  hits.forEach((hit,i)=>{
    const pos=hit.key.indexOf(query),start=Math.max(0,pos-12),end=pos+query.length+26;
    const b=button('',()=>ctx.openTask(t.Task_ID,false,false,hit,query),'hit-line');
    b.append(el('small',hit.label+' · '),(start?'…':'')+hit.text.slice(start,pos),
      el('mark',hit.text.slice(pos,pos+query.length)),hit.text.slice(pos+query.length,end)+(end<hit.text.length?'…':''));
    (i?extra:box).append(b);
  });
  if(hits.length>1) box.append(extra);
  return box;
}

export function inView(view,t,latest,guide,day) {
  const active=!['Done','Cancelled'].includes(t.Status);
  const me=guide?.myDri;
  const due=t.Due_Date;
  const days=(Date.parse(due)-Date.parse(day))/86400000;
  const last=[latest?.Update_Date,t.Updated_At,t.Created_At].filter(Boolean).map(x=>String(x).slice(0,10)).sort().pop();
  switch(view){
    case 'mine': return !!me && t.DRI?.trim()===me;
    case 'partner': return !!me && splitNames(t.Collaborators).includes(me);
    case 'today':return active && due===day;
    case 'late':return active && days<0;
    case 'soon':return active && days>=0 && days<=3;
    case 'slow':return active && days>=0 && days<=3 && percent(t.Progress)<50;
    case 'idle':return t.Status==='In Progress' && (Date.parse(day)-Date.parse(last))>=7*86400000;
    case 'missing':return active && (!t.DRI?.trim()||!due);
    case 'waiting':return active && guide?.waits.some(x=>x.task===t.Task_ID && x.value);
    default:return true;
  }
}

export function quickViews(count,ctx,state,draw) {
  const guide=ctx.snapshot?.activity?.guide;
  const choices=[['','全部任务'],...(guide?[['mine','我负责的'],['partner','我参与的']]:[]),
    ['today','今日到期'],['late','已逾期'],['soon','3 天内到期'],['slow','3 天内到期且进度不足 50%'],
    ['idle','进行中 · 7 天未更新'],['missing','缺负责人或截止日'],...(guide?[['waiting','待外部反馈']]:[])];
  const select=el('select','','quick-view');
  select.setAttribute('aria-label','任务快捷视图');
  for(const [id,label] of choices) select.add(new Option(label,id));
  select.value=state.quick||'';
  select.onchange=()=>{
    if(['mine','partner'].includes(select.value)&&!guide.myDri){const wanted=select.value;select.value=state.quick||'';return bind(wanted);}
    state.quick=select.value;
    draw();
    count.querySelector('.quick-view')?.focus({preventScroll:true});
  };
  count.append(select);
  function bind(wanted){
    const body=el('div','','view-stack');
    const names=new Set(ctx.model.people.map(p=>p.DRI_Name));
    for(const t of ctx.model.allTasks.values()) for(const n of [t.DRI,...splitNames(t.Collaborators)]) if(n)names.add(n.trim());
    const choice=field('我在项目中的姓名','myDri',{choices:[['','暂不关联'],...[...names].filter(Boolean).sort((a,b)=>a.localeCompare(b,'zh'))],value:guide.myDri});
    const save=button('保存关联',async()=>{
      save.disabled=true;
      try {
        await ctx.activityCall('setMyDri',{value:choice.input.value});
        shell.close();
        if(choice.input.value && typeof wanted==='string')state.quick=wanted;
        if(!choice.input.value && ['mine','partner'].includes(state.quick))state.quick='';
        draw();
      }
      catch(e){save.disabled=false;ctx.notify(e.message);}
    },'primary');
    body.append(choice.wrapper,el('small','仅用于「我负责的 / 我参与的」筛选，不改变任务分工和访问权限。'),save);
    const shell=dialog('关联我的姓名',body);
  }
  if(guide) count.append(button(guide.myDri?'我 · '+guide.myDri:'关联我的姓名',bind,'pm-filter'));
}

export function taskGuide(ctx,task,summary,overview,history) {
  const guide=ctx.snapshot?.activity?.guide;
  if(!guide)return;
  const waiting=guide.waits.find(x=>x.task===task.Task_ID);
  if(ctx.readOnly) {
    if(waiting?.value) summary.append(el('span','等待'+waiting.value));
  } else {
    const control=el('select','','quick-view');
    control.setAttribute('aria-label','待外部反馈，选择后同步给团队');
    for(const x of ['','客户','供应商','其他部门']) control.add(new Option(x?'等待'+x:'无外部等待',x));
    control.value=waiting?.value||'';
    control.onchange=async()=>{
      control.disabled=true;
      try {await ctx.activityCall('setWaiting',{Task_ID:task.Task_ID,expected:waiting?.version||'',value:control.value});}
      catch(e){control.disabled=false;control.value=waiting?.value||'';ctx.notify(e.message);}
    };
    summary.append(control);
  }
  const pin=guide.pins.find(x=>x.task===task.Task_ID);
  const u=history.find(x=>x.Update_ID===pin?.value);
  if(u){
    const panel=el('section','','current-decision');
    panel.append(el('strong','当前有效结论'),el('small',' · '+u.Update_Date),el('p',u.Fact),
      button('查看原始决策',()=>locate(overview.parentElement,{update:u.Update_ID},''),'text-button'));
    overview.append(panel);
  }
}

export function pinButton(ctx,task,u,tools){
  const guide=ctx.snapshot?.activity?.guide;
  if(!guide || u.Update_Type!=='Decision'||u.Publish_Status!=='Published')return;
  const prior=guide.pins.find(x=>x.task===task.Task_ID);
  const remove=prior?.value===u.Update_ID;
  const pin=button(remove?'取消有效结论':'设为有效结论',async()=>{
    if(!remove && prior?.value && !confirm('替换本任务当前结论？原决策仍保留在历史动态中。'))return;
    pin.disabled=true;
    try {await ctx.activityCall('setConclusion',{Task_ID:task.Task_ID,value:remove?'':u.Update_ID,expected:prior?.version||'',fact:u.Fact});}
    catch(e){pin.disabled=false;ctx.notify(e.message);}
  });
  tools.append(pin);
}

export function explainSave(form) {
  const info=el('small','','save-impact');
  info.setAttribute('role','status');
  const actions=form.querySelector('.dialog-actions');
  actions.prepend(info);
  function draw(){
    const f=form.elements;
    const internal=f.Publish_Status.value==='Draft';
    const lines=[internal?'项目编辑成员可见，不进汇报':'授权成员可见，可进入汇报'];
    if(f.Boss_Attention.checked && !internal)lines.push('BOSS 重点');
    const status=f.Status_After_Update;
    const progress=f.Progress_After_Update;
    if(f.Task_ID?.value && status){
      if(status.value)lines.push('任务改为'+status.selectedOptions[0].text);
      if(progress.value!=='' && (progress.value!==progress.dataset.start || status.value==='Done'))lines.push('任务进度 '+progress.value+'%');
    }
    const count=form.querySelectorAll('[name=remindIds]:checked').length;
    if(count)lines.push('站内提醒 '+count+' 人');
    lines.push('不发邮件');
    info.textContent=lines.join(' · ');
  }
  form.addEventListener('input',draw);
  form.addEventListener('change',draw);
  draw();
}

// Explicit personal notes are tab-local. Never restore task state, recipients or attachments.
export function personalNote(form,ctx){
  const row=el('div','','personal-note');
  const msg=el('small','只存本标签页的三段正文，关页即失效。');
  const names=['Fact','Impact','Next_Step'];
  const f=form.elements;
  function key(){
    return JSON.stringify(['pm.note',ctx.draftScope,ctx.snapshot.activity?.self,f.Project_ID.value,f.Task_ID.value]);
  }
  function safely(action){return ()=>{try{action();}catch{msg.textContent='浏览器存储不可用，请先复制正文。';}};}
  const save=button('存个人草稿',safely(()=>{
    if(!f.Project_ID.value){msg.textContent='请先选择项目。';return;}
    const values=names.map(k=>f[k].value);
    if(!values.some(x=>x.trim())){msg.textContent='请先填写正文。';return;}
    if(sessionStorage.getItem(key())&&!confirm('替换该任务或项目下已有的个人草稿？'))return;
    sessionStorage.setItem(key(),JSON.stringify(values));
    restore.hidden=remove.hidden=false;
    msg.textContent='已存本标签页，仅三段文字，未提交。';
  }),'text-button');
  const restore=button('恢复',safely(()=>{
    const values=JSON.parse(sessionStorage.getItem(key()));
    if(!values)return;
    if(names.some(n=>f[n].value)&&!confirm('用个人草稿替换当前三段正文？'))return;
    names.forEach((name,i)=>{f[name].value=values[i];f[name].dispatchEvent(new Event('input',{bubbles:true}));});
    msg.textContent='已恢复文字，请核对后再提交。';
  }),'text-button');
  const remove=button('清除',safely(()=>{
    if(confirm('清除本标签页中的这份草稿？')) {sessionStorage.removeItem(key());check();}
  }),'text-button');
  const check=safely(()=>{
    restore.hidden=remove.hidden=!sessionStorage.getItem(key());
    msg.textContent=restore.hidden?'仅保存正文，关闭标签页即失效。':'本标签页有个人草稿，提交后可手动清除。';
  });
  row.append(save,restore,remove,msg);
  form.querySelector('.form-grid').after(row);
  form.addEventListener('change',e=>{if(['Project_ID','Task_ID'].includes(e.target.name))check();});
  check();
}

export function similarNames(tasks,project,name){
  const clean=s=>String(s||'').toLowerCase().replace(/[\s._/()（）-]/g,'');
  const q=clean(name);
  if(q.length<2)return [];
  const pairs=s=>new Set(Array.from({length:s.length-1},(_,i)=>s.slice(i,i+2)));
  const a=pairs(q);
  return tasks.filter(t=>t.Project_ID===project).map(t=>{
    const x=clean(t.Task_Name), b=pairs(x);
    const score=x===q?2:x.length>=2&&(x.includes(q)||q.includes(x))?1:
      2*[...a].filter(k=>b.has(k)).length/(a.size+b.size);
    return {t,score};
  }).filter(r=>r.score>=.52).sort((a,b)=>b.score-a.score).slice(0,3).map(r=>r.t);
}
export function similarHint(form,ctx) {
  const f=form.elements;
  const hint=el('div','','similar-hint');
  f.Task_Name.closest('label').after(hint);
  function update(){
    const tasks=similarNames([...ctx.model.allTasks.values()],f.Project_ID.value,f.Task_Name.value);
    hint.hidden=!tasks.length;
    hint.replaceChildren(el('small','已有相似任务，可查看或追加动态，也可以继续新建。'));
    for(const task of tasks) {
      const open=compose=>{
        const parent=form.closest('dialog');
        if(parent){
          if(!confirm('将关闭新建窗口，放弃尚未提交的输入？'))return;
          parent.close();
        }
        ctx.openTask(task.Task_ID,compose);
      };
      const row=el('div');
      row.append(button(task.Task_Name,()=>open(false),'text-button'),button('追加动态',()=>open(true),'text-button'));
      hint.append(row);
    }
  }
  f.Task_Name.addEventListener('input',update);
  f.Project_ID.addEventListener('change',update);
  update();
}

const templates={
  硬件:['方案确认','原理图完成','布板完成','制板完成','贴片完成','上电验证','功能验收'],
  结构:['需求确认','方案评审','图纸冻结','手板制作','试装','问题验证','验收'],
  软件:['范围确认','接口定义','核心开发','单元测试','联调','回归','验收'],
  采购:['规格确认','询价','定点','下单','发货','到货','验收'],
  样机:['计划确认','备料','齐套','组装','调试','复检','交付'],
  测试:['范围确认','用例评审','环境就绪','首轮测试','缺陷复核','回归','报告确认']
};
export function progressGuide(form,ctx){
  const f=form.elements;
  const progress=f.Progress||f.Progress_After_Update;
  if(!progress)return;
  const details=el('details','','progress-guide');
  const type=el('select'), steps=el('div');
  type.setAttribute('aria-label','进度参考模板');
  for(const label of Object.keys(templates))type.add(new Option(label,label));
  function draw(){
    steps.replaceChildren(...templates[type.value].map((stage,i)=>{
      const value=[10,25,40,55,70,85,100][i];
      return button(stage+' '+value+'%',()=>{
        if(progress.disabled||progress.readOnly)return;
        progress.value=value;
        progress.dispatchEvent(new Event('input',{bubbles:true}));
      },'pm-filter');
    }));
  }
  function choose(){
    const category=f.Category?.value||ctx.model.allTasks.get(f.Task_ID?.value)?.Category||'';
    type.value=Object.keys(templates).find(k=>category.includes(k))||'硬件';
    details.hidden=Boolean(f.Progress_After_Update&&!f.Task_ID.value);
    draw();
  }
  type.onchange=draw;
  form.addEventListener('change',e=>{if(['Task_ID','Category','Project_ID'].includes(e.target.name))choose();});
  details.append(el('summary','进度参考 · 可选'),type,el('small',' 示例权重，点击填入百分比，可手动调整。'),steps);
  form.querySelector('.form-grid').after(details);
  choose();
}

export function displayValue(key,value){
  if(value==null||value==='')return '空';
  if(key==='Progress'&&Number.isFinite(Number(value)))return percent(value)+'%';
  if(key==='Status')return ({'In Progress':'进行中','Not Started':'未开始',Done:'完成',Blocked:'阻塞',Cancelled:'已取消'})[value]||value;
  if(key==='Publish_Status')return value==='Draft'?'团队内部':'已发布';
  if(typeof value==='boolean')return value?'是':'否';
  return String(value);
}

export function showHelp(){
  const body=el('div','','help-list');
  body.append(el('p','从「项目记录」开始，先选项目，再查任务。只读成员可以查看记录并确认提醒。'));
  for(const [q,a] of [
    ['今天先看什么？','在任务数旁关联自己的姓名，选择「我负责的」或「我参与的」。再按今日到期、逾期或「提醒我的」查看。姓名关联只影响筛选。'],
    ['怎样粘贴表格？','复制 Excel、Word 或 Markdown 表格，在三段动态正文按 Ctrl+V。拖动分隔线调整宽高，双击恢复。选中单元格再打开更多，可增删行列。公式只保留结果，合并区域只在左上角保留内容。'],
    ['如何引用收货地址？','动态正文或表格里输入 ##，按公司、姓名、职务、城市、街道或门牌号组合搜索。回车插入联系人，Shift + 回车核对收货卡。保存后点击卡片复制当时的信息。外链不展示卡片电话和地址。'],
    ['怎样编辑历史动态？','点动态右侧铅笔即可原位修改。Ctrl + Enter 保存，Esc 取消。桌面可拖动抽屉左边缘，双击恢复默认宽度。阅读和编辑分别记忆宽度。'],
    ['怎样引用物料？','在任务名称、动态正文或图片说明输入 # 加名称、料号、编号或别名。用左右键切换分类，上下键选择，回车插入，Esc 退出。编辑时请保留完整的〔编号｜名称〕。保存后点击浅绿标签查看料号和关联任务。虚线仅提示历史匹配，橙色表示已弃用。'],
    ['怎样查找历史资料？','搜索任务名、料号、动态正文、资源名称或图片说明。点击匹配片段定位，查不到时先重置筛选。搜索不读取附件内部文字。'],
    ['新建任务还是追加动态？','新目标建任务，已有进展追加动态。编辑用于修正原记录。已出现的问题可选阻塞，潜在的交期、质量或成本影响可选风险。'],
    ['如何分工和转交？','在任务中点「编辑任务」，修改负责人。协作人员用顿号或逗号分隔。通讯录记录也可以是供应商，不代表有登录权限。'],
    ['草稿、团队内部和发布有何区别？','个人草稿只留在当前标签页，关闭即失效，不上传图片。团队内部（原草稿）对项目编辑成员可见，仍会同步你修改的进度和状态。发布后只读成员也能查看，BOSS 关注用于重点汇报。'],
    ['怎么提醒同事或通知供应商？','铃铛发送站内提醒，可附目的和留言。金色头像需本人点击确认，已阅只表示看到。邮件通知会实际发信，请核对收件人和附件。分享链接用于只读查看。'],
    ['如何维护项目结论？','动态类型选「决策」并发布，再从这条动态设为有效结论。替换后仍能查到原动态。编辑来源会同步改变结论，重要变更建议新增决策。'],
    ['如何判断任务需要跟进？','选择 3 天内到期、进度不足 50%、7 天未更新或信息不完整等视图。任务摘要可选择等待客户、供应商或其他部门。进度参考仅作建议。'],
    ['保存成功了吗？','顶栏显示已同步才表示提交完成。离线时记录暂存本机，请使用同一浏览器和账号继续同步。若同事同时修改，请在同步队列核对两版内容。'],
    ['找不到某个入口？','个人姓名关联、有效结论、等待对象和留言需要管理员更新 GAS。项目与角色权限也会影响可见范围。']
  ]){
    const item=el('details');
    item.append(el('summary',q),el('p',a));
    body.append(item);
  }
  dialog('使用帮助',body);
}

export function projectHits(model,query){
  if(!query)return null;
  const group=el('section','','project-hits');
  for(const u of model.updates) {
    if(u.Task_ID)continue;
    const text=[u.Fact,u.Impact,u.Next_Step,u.Image_Description].filter(Boolean);
    if(!text.some(t=>fold(t).includes(query)))continue;
    const item=el('details');
    item.append(el('summary',[model.projectById.get(u.Project_ID)?.Project_Code,u.Update_Date,u.Fact].filter(Boolean).join(' · ')));
    for(const t of text) item.append(el('p',t));
    highlight(item,query);
    group.append(item);
  }
  if(!group.childElementCount)return null;
  group.prepend(el('h3','项目级动态 · '+group.childElementCount));
  return group;
}
