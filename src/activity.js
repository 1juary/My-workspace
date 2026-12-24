import {openWork,receiptStatus} from './myWork.js';
import { avatar } from './avatars.js';
import { button, el } from './ui.js';

function messageFields(form) {
  const group=el('div','','remind-message');
  const purpose=el('select'), note=el('input');
  purpose.name='remindPurpose';
  purpose.setAttribute('aria-label','提醒目的');
  for(const label of ['知会','请确认','请处理','请反馈']) purpose.add(new Option(label,label));
  Object.assign(note,{name:'remindNote',maxLength:300,placeholder:'补充留言（仅被提醒人可见，选填）'});
  note.setAttribute('aria-label','提醒留言');
  group.append(purpose,note);
  group.hidden=true;
  const sync=()=>{group.hidden=!form.querySelector('[name=remindIds]:checked');};
  form.addEventListener('change',sync);
  form.addEventListener('reset',()=>{group.hidden=true;});
  return {group,sync};
}
export function reminderData(data) {
  if(!data.has('remindIds'))return {};
  return {remindIds:data.getAll('remindIds'),...(data.has('remindPurpose')?
    {remindPurpose:data.get('remindPurpose'),remindNote:data.get('remindNote').trim()}: {})};
}

export function picker(form, activity, project, task) {
  if (!activity?.people.length) return;
  const box = el('details','','pm-picker');
  box.open=true;
  form.append(box);
  const message=activity.guide?messageFields(form):null;
  function draw() {
    const summary = el('summary','重点提醒 · 可多选');
    const chosen = new Set(new FormData(form).getAll('remindIds'));
    box.replaceChildren(summary);
    box.hidden = !task();
    if (box.hidden) return;
    function count() {
      const n = box.querySelectorAll(':checked').length;
      summary.textContent = '重点提醒 · ' + (n ? n+' 人' : '可多选');
    }
    for (const u of activity.people) {
      if (u.project !== '*' && u.project !== project() && !u.projects?.includes(project())) continue;
      if (u.role === 'Viewer' && form.elements.Publish_Status.value !== 'Published') continue;
      const label = el('label'), input = el('input');
      Object.assign(input,{type:'checkbox',name:'remindIds',value:u.id,checked:chosen.has(u.id)});
      input.onchange = count;
      label.append(input, avatar(u), u.name);
      box.append(label);
    }
    count();
    if(message){box.append(message.group);message.sync();}
    box.append(el('small',box.childElementCount===1?'当前没有可提醒的成员':'仅站内提醒，对方点击头像后确认已阅。'));
  }
  form.addEventListener('change', e=>{
    if (['Publish_Status','Task_ID','Project_ID'].includes(e.target.name)) draw();
  });
  draw();
  return box;
}

export function addInvite(parent,ctx,task,update) {
  if(ctx.readOnly || !ctx.activityCall || !ctx.snapshot?.activity?.people.length) return;
  const jobs=ctx.reminderJobs||new Map();
  const key=JSON.stringify([task.Task_ID,update?.Update_ID||'']);
  let panel;
  function watch(job){
    const paint=()=>{
      if(jobs.has(key)&&jobs.get(key)!==job)return;
      invite.disabled=!!job.pending;
      invite.lastChild.textContent=job.pending?'发送中…':job.error?'提醒重试':'提醒';
      invite.setAttribute('aria-busy',String(!!job.pending));
      invite.setAttribute('aria-label',job.pending?'正在发送提醒':job.error?'提醒未确认，点击重试':invite.title);
    };
    paint();
    if(job.pending)job.pending.then(paint);
  }
  function toggle(open) {
    if (!panel) {
      panel=remind(ctx,task,update,()=>toggle(false),jobs,key,watch);
      panel.id='invite-'+crypto.randomUUID();
      invite.setAttribute('aria-controls',panel.id);
      (update ? parent.closest('.update-entry-header') : parent).after(panel);
      panel.getBoundingClientRect();
    }
    panel.inert=!open;
    panel.classList.toggle('is-open',open);
    invite.setAttribute('aria-expanded',String(open));
  }
  const invite=button('提醒',()=>toggle(!panel || panel.inert),'pm-invite');
  invite.setAttribute('aria-expanded','false');
  invite.title=update?'站内提醒查看动态，不发邮件':'站内提醒查看任务，不改变负责人';
  invite.setAttribute('aria-label',invite.title);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d','M10 4a2 2 0 0 1 4 0 M5 11a7 7 0 0 1 14 0c0 3 1 5 2 6H3c1-1 2-3 2-6 M9.5 20a3 3 0 0 0 5 0');
  svg.append(path);
  invite.prepend(svg);
  parent.append(invite);
  if(jobs.has(key))watch(jobs.get(key));
}

function remind(ctx,task,update,close,jobs,key,watch) {
  const panel=el('div','','pm-strip');
  const clip=el('div');
  panel.append(clip);
  const form = el('form');
  const status = el('input');
  Object.assign(status,{type:'hidden',name:'Publish_Status',value:update?.Publish_Status || 'Published'});
  form.append(status);
  const options=picker(form,ctx.snapshot.activity,()=>task.Project_ID,()=>task.Task_ID);
  const people=el('div','','pm-people');
  people.setAttribute('role','group');
  people.setAttribute('aria-label','重点提醒，可多选');
  people.append(...options.querySelectorAll('label'));
  if (!people.childElementCount) people.append(options.querySelector('small'));
  const message=options.querySelector('.remind-message');
  options.replaceWith(people);
  const error=el('p','','error');
  error.setAttribute('role','alert');
  const previous=jobs.get(key);
  if(previous?.error){
    for(const box of form.querySelectorAll('[name=remindIds]'))box.checked=previous.payload.remindIds.includes(box.value);
    if(message){
      message.querySelector('select').value=previous.payload.remindPurpose||'知会';
      message.querySelector('input').value=previous.payload.remindNote||'';
      message.hidden=!form.querySelector(':checked');
    }
    error.textContent=previous.error;
  }
  const send=button('发送提醒',()=>{
    if(send.disabled||jobs.get(key)?.pending)return;
    const payload={Task_ID:task.Task_ID,...(update?{Update_ID:update.Update_ID}:{}),...reminderData(new FormData(form))};
    if(!payload.remindIds?.length)return;
    const prior=jobs.get(key);
    const id=prior&&JSON.stringify(prior.payload)===JSON.stringify(payload)?prior.id:crypto.randomUUID();
    const job={id,payload};
    jobs.set(key,job);
    send.disabled=true;
    error.textContent='';
    close();
    job.pending=Promise.resolve().then(()=>ctx.activityCall('sendReminder',payload,id)).then(()=>{
      job.pending=null;
      jobs.delete(key);
      form.reset();
      if(!ctx.current||ctx.current().reminderJobs===jobs)ctx.notify('已提醒 '+payload.remindIds.length+' 位同事');
    },e=>{
      job.pending=null;
      job.error=e.message||'未收到发送回执';
      error.textContent=job.error;
      send.disabled=false;
      if(!ctx.current||ctx.current().reminderJobs===jobs)ctx.notify('「'+task.Task_Name+'」提醒未确认，请点“提醒重试”核对');
    });
    watch(job);
  });
  send.classList.add('primary');
  send.disabled=!form.querySelector(':checked');
  form.addEventListener('change',()=>{send.disabled=!form.querySelector(':checked');});
  form.append(send,error);
  if(message)form.append(message);
  clip.append(form);
  return panel;
}

function face(ctx,e,onClick) {
  const b = button('',onClick,'pm-face'+(e.priority?' gold':''));
  b.append(avatar(e.actor));
  b.title = e.actor.name+' · '+(e.purpose||e.label)+' · '+new Date(e.at).toLocaleString()+
    (e.priority?' · 点击头像确认已阅':' · 查看变更');
  b.setAttribute('aria-label',b.title);
  return b;
}

function confirmFace(ctx,e) {
  const b = face(ctx,e,async()=>{
    b.disabled=true;
    try { await ctx.activityCall('markActivity',{ids:[e.id],confirm:true}); }
    catch(err) { ctx.notify(err.message);b.disabled=false; }
  });
  return b;
}

export function withFace(ctx,task,link) {
  const events=ctx.snapshot?.activity?.events.filter(e=>e.task===task.Task_ID);
  if (!events?.length) return link;
  const urgent=events.filter(e=>e.priority);
  const wrap=el('div','','pm-title');
  const open=()=>ctx.openTask(task.Task_ID);
  const b=urgent.length===1 ? confirmFace(ctx,urgent[0]) : face(ctx,urgent[0]||events[0],open);
  if (urgent.length>1) {
    b.title=urgent.length+' 条重点提醒 · 打开任务逐条确认';
    b.setAttribute('aria-label',b.title);
    b.append(el('small',String(urgent.length)));
  }
  wrap.append(b,link);
  return wrap;
}

function stamp(at){
  const d=new Date(at);
  return d.toLocaleString('zh-CN',{...(d.getFullYear()===new Date().getFullYear()?{}:{year:'numeric'}),
    month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
}

function reminderRow(ctx,e){
  const sent=!!e.receipts;
  const row=el('div','',sent?'pm-receipt':'pm-marker gold');
  row.dataset.eventId=e.id;
  if(!sent&&!e.readAt)row.append(confirmFace(ctx,e));
  const content=el('div','','pm-message');
  const meta=el('div','','pm-meta');
  const time=el('time',stamp(e.at));
  time.title=new Date(e.at).toLocaleString();
  const self=ctx.member?.name||(ctx.snapshot.activity.self==='admin'?'管理员':'我');
  const from=e.actor?.name||(sent?self:'未知成员');
  const to=sent?e.receipts.map(r=>r.name||'未知成员').join('、'):self;
  meta.append(el('strong',[from,e.purpose||'重点提醒',to].join(' ')),time);
  content.append(meta);
  if(e.note)content.append(el('div',e.note,'pm-note'));
  if(sent){
    const people=el('div','','pm-people-status');
    for(const r of e.receipts){
      const receipt=el('span',r.name+' '+receiptStatus(r,e.track)+(r.at?' '+stamp(r.at):''));
      if(r.at) receipt.title=new Date(r.at).toLocaleString();
      people.append(receipt);
    }
    content.append(people);
  }else{
    content.append(el('small',e.readAt?'已阅 · 仍需回应':'点击头像确认已阅'));
  }
  if(e.track)content.append(button(sent?'查看反馈':'回应提醒',()=>openWork(ctx,e),'text-button'));
  row.append(content);
  return row;
}

export function markers(parent,ctx,task,update='') {
  const a=ctx.snapshot?.activity;
  if (!a) return;
  const matches=e=>e.task===task.Task_ID && e.update===update;
  const reminders=a.sent.filter(matches);
  for(const e of a.events.filter(matches)){
    if(e.priority){reminders.push(e);continue;}
    const row=el('div',e.actor.name+' · '+e.label+' · '+stamp(e.at),'pm-marker');
    row.dataset.eventId=e.id;
    parent.append(row);
  }
  for(const e of (a.inbox||[]).filter(matches))if(e.readAt&&!e.responses?.at(-1)?.closed) reminders.push(e);
  if(!reminders.length)return;
  reminders.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  const [latest,...older]=reminders;
  parent.append(reminderRow(ctx,latest));
  if(!older.length)return;
  const history=el('details','','pm-history');
  history.dataset.thread=update||'task';
  const pending=older.filter(e=>e.priority).length;
  const waiting=older.filter(e=>e.receipts?.some(r=>e.track?!r.responses?.at(-1)?.closed:!r.at)).length;
  const summary=el('summary','历史提醒 · '+older.length);
  if(pending)summary.append(el('strong',pending+' 条待我确认'));
  if(waiting)summary.append(el('span',waiting+' 条待对方回应'));
  history.append(summary);
  for(const e of older)history.append(reminderRow(ctx,e));
  parent.append(history);
}

export function observe(drawer,ctx,jump=false) {
  drawer.stop?.();
  const body=drawer.body;
  const expanded=drawer.expandedThreads ||= new Set();
  for(const history of body.querySelectorAll('.pm-history')){
    const key=history.dataset.thread;
    history.open=expanded.has(key);
    history.addEventListener('toggle',()=>{
      if(history.open)expanded.add(key);else expanded.delete(key);
    });
  }
  const marker=body.querySelector('.pm-marker.gold') || body.querySelector('.pm-marker');
  const first=marker?.closest('.pm-history:not([open])')?.querySelector('summary')||marker;
  if (!first) return;
  if (jump) requestAnimationFrame(()=>first.scrollIntoView({block:'center'}));
  const visible=new Map();
  for(const row of body.querySelectorAll('.pm-marker:not(.gold)')) visible.set(row,null);
  if(!visible.size) return;
  const timer=setInterval(()=>{
    if (!body.isConnected || !drawer.shell.open) return stop();
    const ids=[];
    for (const [row,start] of visible) {
      const r=row.getBoundingClientRect();
      if(document.hidden || !r.height || !row.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))) {
        visible.set(row,null);
      } else if(start===null) visible.set(row,Date.now());
      else if(Date.now()-start>=800 && ids.length<100) {
        ids.push(row.dataset.eventId);
        visible.delete(row);
        if(!visible.size) stop();
      }
    }
    if(ids.length) ctx.activityCall('markActivity',{ids,confirm:false}).catch(e=>ctx.notify(e.message));
  },300);
  function stop(){clearInterval(timer);}
  drawer.stop=stop;
}
