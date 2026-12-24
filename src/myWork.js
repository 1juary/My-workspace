import {button, dialog, el} from './ui.js';
import {today} from './model.js';

const options = {
  '请确认':['确认','不同意','补充说明'],
  '请处理':['接受','反馈阻塞','完成'],
  '请反馈':['已反馈']
};
const stamp = at => new Date(at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const ended = (item,tracked) => tracked ? Boolean(item.responses?.at(-1)?.closed) : !!(item.readAt||item.at);
export function receiptStatus(receipt, tracked) {
  return receipt.responses?.at(-1)?.status || (receipt.at ? (tracked?'已阅待处理':'已阅') : '未读');
}

// All lookups start with the visible project set, independent of list search and status filters.
export function myWork(model,activity={},day=today()) {
  const tasks=new Map(model.tasks.map(t=>[t.Task_ID,t]));
  const groups={pending:[],sent:[],due:[],closed:[]};
  const inbox=new Map((activity.inbox||[]).map(e=>[e.id,e]));
  for(const e of activity.events||[]) if(e.priority&&!inbox.has(e.id))inbox.set(e.id,e);
  for(const event of inbox.values()){
    const task=tasks.get(event.task);
    if(!task)continue;
    const done=event.track ? ended(event,true) : !!event.readAt;
    groups[done?'closed':'pending'].push({task,event,done});
  }
  for(const event of activity.sent||[]){
    const task=tasks.get(event.task);
    if(!task)continue;
    const done=event.receipts.every(r=>ended(r,event.track));
    groups[done?'closed':'sent'].push({task,event,done,sent:true});
  }
  const me=activity.guide?.myDri;
  for(const task of tasks.values()) {
    if(me&&task.DRI?.trim()===me&&task.Due_Date&&task.Due_Date<=day&&!['Done','Cancelled'].includes(task.Status))
      groups.due.push({task,late:task.Due_Date<day});
  }
  groups.due.sort((a,b)=>a.task.Due_Date.localeCompare(b.task.Due_Date));
  for(const key of ['pending','sent','closed'])groups[key].sort((a,b)=>Date.parse(b.event.at)-Date.parse(a.event.at));
  return groups;
}

export function workButton(ctx,day){
  const {pending,due}=myWork(ctx.model,ctx.snapshot.activity,day);
  const b=button('我的待办 '+(pending.length+due.length),()=>openWork(ctx),'pm-filter work-open');
  b.title='待回应 '+pending.length+' 条 · 本人今日到期或逾期 '+due.length+' 项';
  return b;
}

export function openWork(ctx,initial){
  const body=el('div','','work-body');
  const shell=dialog('我的待办',body,'work-modal');
  const notes=new Map();
  let tab=initial?.receipts?'sent':'pending',filter='',busy=false,focusId=initial?.id;
  const feedback=el('div','','work-feedback');
  feedback.setAttribute('role','status');
  const tabs={pending:'待我回应',sent:'我发出的',due:'到期任务',closed:'已结束'};
  function draw(){
    if(!shell.open)return;
    const current=ctx.current(), {model,snapshot}=current;
    const groups=myWork(model,snapshot.activity);
    if(focusId)tab=Object.keys(groups).find(k=>groups[k].some(r=>r.event?.id===focusId))||tab;
    const bar=el('div','','work-tabs');
    for(const [key,label] of Object.entries(tabs)){
      const b=button(label+' '+groups[key].length,()=>{tab=key;filter='';feedback.textContent='';draw()});
      b.setAttribute('aria-pressed',String(tab===key));bar.append(b);
    }
    const list=el('div','','work-list');
    body.replaceChildren(bar,feedback,list);
    if(current.mode==='gas'&&snapshot.activity&&!Array.isArray(snapshot.activity.inbox))
      list.append(el('small','当前服务仅支持已阅回执，更新 GAS 后可处理新提醒。','muted'));
    const rows=groups[tab];
    const labels=tab==='pending'?{'':'全部','请确认':'待确认','请处理':'待处理','请反馈':'待反馈','知会':'未读知会'}:
      tab==='due'?{'':'全部',today:'今日到期',late:'已逾期'}:null;
    const match=(row,k)=>!k||(row.event?(row.event.purpose||'知会')===k:(row.late?'late':'today')===k);
    if(labels){
      const filters=el('div','','work-tabs work-sub');
      for(const [k,label] of Object.entries(labels)){
        const b=button(label+' '+rows.filter(r=>match(r,k)).length,()=>{filter=k;draw()});
        b.setAttribute('aria-pressed',String(filter===k));filters.append(b);
      }
      bar.after(filters);
    }
    if(tab==='due'&&!snapshot.activity?.guide?.myDri) list.append(el('p','请先在项目记录中「关联我的姓名」，再查看本人到期任务。','empty'));
    function history(parent,items){
      for(const reply of items||[]){
        parent.append(el('p',stamp(reply.at)+' · '+reply.status+(reply.text?'　'+reply.text:''),'work-reply'));
      }
    }
    for(const {task,event:e,done,sent,late} of rows.filter(r=>match(r,filter))){
      const card=el('article','','work-card');
      const project=model.projectById.get(task.Project_ID);
      const jump=button(task.Task_Name+' ↗',()=>{
        shell.close();
        current.openTask(task.Task_ID,false,true,e?.update?{update:e.update}:null,'');
      },'text-button');
      const meta=el('header');
      meta.append(el('span',project?.Project_Code||task.Project_ID),jump);
      card.append(meta);
      list.append(card);
      if(!e){
        card.append(el('p',(late?'逾期':'今日到期')+' · '+task.Due_Date,late?'error':'muted'));continue;
      }
      card.dataset.reminder=e.id;
      const who=sent?'我发出':e.actor.name;
      card.append(el('small',[who,e.purpose||'知会',stamp(e.at),e.update?'动态':'任务'].join(' · '),'muted'));
      if(e.note)card.append(el('p',e.note,'work-note'));
      if(sent){
        for(const r of e.receipts){
          card.append(el('p',r.name+' · '+receiptStatus(r,e.track)+(r.at?'　已阅 '+stamp(r.at):''),'work-person'));
          history(card,r.responses);
        }
        continue;
      }
      history(card,e.responses);
      if(done)continue;
      const actions=el('div','','work-tabs');
      const entry=notes.get(e.id)||{text:''};
      notes.set(e.id,entry);
      const response=el('textarea');
      response.maxLength=500;response.rows=2;response.value=entry.text;
      response.placeholder='回复发起人（确认、接受可不填）';
      response.setAttribute('aria-label','回复 '+task.Task_Name);
      response.oninput=()=>{entry.text=response.value};
      async function send(status){
        if(busy)return;
        const text=response.value.trim();
        const read=!status;
        if(!read&&!text&&!['确认','接受'].includes(status)){
          feedback.textContent='请先填写回复内容。';response.focus();return;
        }
        const payload=read?{ids:[e.id],confirm:true}:{eventId:e.id,Task_ID:e.task,Update_ID:e.update||'',
          status,text,expected:e.responses?.at(-1)?.version||''};
        const signature=JSON.stringify(payload);
        if(entry.signature!==signature){entry.signature=signature;entry.request=crypto.randomUUID()}
        busy=true;body.inert=true;feedback.textContent='提交中…';
        try{
          await current.activityCall(read?'markActivity':'respondReminder',payload,entry.request);
          if(!read){
            notes.delete(e.id);
            const updated=ctx.current().snapshot.activity?.inbox?.find(item=>item.id===e.id);
            if(!updated?.responses?.some(r=>r.version===entry.request)){
              feedback.textContent='回复已提交，请刷新查看最新回执。';
              actions.replaceChildren();response.readOnly=true;
              return;
            }
          }
          feedback.textContent=read?'已确认阅读。':'已回复 · '+status;
          draw();
        }catch(err){
          feedback.textContent=err.message||'未收到回执，请重试';
        }finally{busy=false;body.inert=false}
      }
      if(!e.readAt)actions.append(button('标记已阅',()=>send('')));
      if(e.track){
        const last=e.responses?.at(-1);
        card.append(response);
        for(const s of options[e.purpose]||[]){
          if(s==='接受'&&last?.status==='接受')continue;
          actions.append(button(s==='已反馈'?'提交反馈':s,()=>send(s),['确认','完成','已反馈'].includes(s)?'primary':''));
        }
      }
      card.append(actions);
    }
    if(!list.childElementCount) list.append(el('p','当前项目范围内暂无此类事项','empty'));
    if(focusId){
      const node=[...list.children].find(c=>c.dataset.reminder===focusId);
      node?.scrollIntoView({block:'nearest'});focusId=null;
    }
  }
  draw();
}
