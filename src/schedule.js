import {el,button,field} from './ui.js';
import {percent,today} from './model.js';

export function scheduleReason(form,task){
  const due=form.elements.Due_Date;
  const reason=field('调整原因','Schedule_Reason',{maxLength:300,placeholder:'例如：连接器到货推迟，已协调替代料'});
  reason.wrapper.classList.add('schedule-reason');
  due.closest('label').after(reason.wrapper);
  function sync(){
    const changed=due.value!==task.Due_Date;
    const later=!due.value||due.value>task.Due_Date;
    reason.wrapper.hidden=!changed;
    reason.input.disabled=!changed;
    reason.input.required=changed && later;
    reason.wrapper.firstChild.textContent=(due.value?'原定 '+task.Due_Date:'移除 '+task.Due_Date)+' · 调整原因'+(later?'（必填）':'（可选）');
  }
  due.addEventListener('input',sync);
  due.addEventListener('change',sync);
  sync();
}

const days=(a,b)=>(Date.parse(a)-Date.parse(b))/86400000;
export function offsets(task,plan){
  let previous=plan?.initial;
  let delays=0;
  for(const item of plan?.dates||[]){
    const prior=item.before||previous;
    if(item.after && prior && item.after>prior)delays++;
    previous=item.after||prior;
  }
  return {delays,delta:days(task.Due_Date,plan?.initial)};
}

export function scheduleHistory(more,task,plan){
  if(!plan?.dates.length)return;
  const box=el('div','','schedule-history');
  const {delays,delta}=offsets(task,plan);
  box.append(el('strong','最早记录 '+(plan.initial||'未定')+' · 延期 '+delays+' 次'+
    (delta>0?' · 比原计划晚 '+delta+' 天':delta<0?' · 提前 '+(-delta)+' 天':'')));
  for(const change of [...plan.dates].reverse()){
    box.append(el('p',[change.day,change.by,(change.before||'未定')+' → '+(change.after||'未定'),change.reason].filter(Boolean).join(' · ')));
  }
  more.append(box);
}

export function alerts(task,plan,day=today()){
  if(['Done','Cancelled'].includes(task.Status))return [];
  const result=[];
  const due=days(task.Due_Date,day);
  const {delays,delta}=offsets(task,plan);
  const progress=percent(task.Progress);
  if(due<0)result.push('逾期 '+(-due)+' 天');
  if(delays>=2)result.push('延期 '+delays+' 次');
  if(!task.Due_Date && plan?.initial)result.push('已清空截止日期');
  if(delta>0 && task.Task_Type==='Milestone')result.push('里程碑延后 '+delta+' 天');
  if(task.Status==='Blocked' && days(day,plan?.statusDay)>=3)result.push('阻塞已达 3 天');
  if(progress===100) result.push('进度已满，状态未完成');
  else if(progress>=90 && days(day,plan?.progressDay)>=7)result.push('高进度停滞 7 天以上');
  if(due>=0 && due<=3 && progress<50)result.push('3 天内到期，进度不足 50%');
  return result;
}

export function exceptionPanel(ctx,day){
  const plans=new Map(ctx.snapshot?.activity?.guide?.plans?.map(p=>[p.task,p]));
  const rows=ctx.model.tasks.map(t=>({t,flags:alerts(t,plans.get(t.Task_ID),day)}))
    .filter(r=>r.flags.length).sort((a,b)=>b.flags.length-a.flags.length||String(a.t.Due_Date).localeCompare(String(b.t.Due_Date)));
  if(!rows.length)return [];
  const box=el('details','','panel boss-disclosure schedule-alerts');
  box.append(el('summary','系统提示 · '+rows.length+' 项需核对'),el('small','按当前项目范围自动识别，与星标无关。仅在工作台显示。'));
  for(const {t,flags} of rows){
    const row=el('div');
    row.append(button(t.Task_Name,()=>ctx.openTask(t.Task_ID),'text-button'),
      el('small',[ctx.model.projectById.get(t.Project_ID)?.Project_Code,t.DRI,t.Due_Date].filter(Boolean).join(' · ')),
      el('span',flags.join(' / ')));
    box.append(row);
  }
  return [box];
}
