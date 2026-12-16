import { avatar } from './avatars.js';
import { button, el } from './ui.js';

export function picker(form, activity, project, task) {
  if (!activity?.people.length) return;
  const box = el('details','','pm-picker');
  box.open=true;
  form.append(box);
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
      if (u.project !== '*' && u.project !== project()) continue;
      if (u.role === 'Viewer' && form.elements.Publish_Status.value !== 'Published') continue;
      const label = el('label'), input = el('input');
      Object.assign(input,{type:'checkbox',name:'remindIds',value:u.id,checked:chosen.has(u.id)});
      input.onchange = count;
      label.append(input, avatar(u), u.name);
      box.append(label);
    }
    count();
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
  let panel;
  function toggle(open) {
    if (!panel) {
      panel=remind(ctx,task,update,()=>toggle(false));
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
  invite.title=update?'提醒同事查看这条动态':'提醒同事查看这项任务';
  invite.setAttribute('aria-label',invite.title);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d','M10 4a2 2 0 0 1 4 0 M5 11a7 7 0 0 1 14 0c0 3 1 5 2 6H3c1-1 2-3 2-6 M9.5 20a3 3 0 0 0 5 0');
  svg.append(path);
  invite.prepend(svg);
  parent.append(invite);
}

function remind(ctx,task,update,close) {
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
  options.replaceWith(people);
  const error=el('p','','error');
  error.setAttribute('role','alert');
  let requestId=crypto.randomUUID();
  const send = button('发送提醒',async()=>{
    const remindIds=new FormData(form).getAll('remindIds');
    if (send.disabled || !remindIds.length) return;
    send.disabled=true;
    const inputs=form.querySelectorAll("input");
    inputs.forEach(input=>input.disabled=true);
    try {
      await ctx.activityCall('sendReminder',{Task_ID:task.Task_ID,...(update ? {Update_ID:update.Update_ID} : {}),remindIds},requestId);
      form.reset();
      requestId=crypto.randomUUID();
      inputs.forEach(input=>input.disabled=false);
      error.textContent='';
      close();
      ctx.notify('已提醒 '+remindIds.length+' 位同事');
    } catch(e) { error.textContent=e.message;inputs.forEach(input=>input.disabled=false);send.disabled=false; }
  });
  send.classList.add('primary');
  send.disabled=true;
  form.addEventListener('change',()=>{requestId=crypto.randomUUID();send.disabled=!form.querySelector(':checked');});
  form.append(send,error);
  clip.append(form);
  return panel;
}

function face(ctx,e,onClick) {
  const b = button('',onClick,'pm-face'+(e.priority?' gold':''));
  b.append(avatar(e.actor));
  b.title = e.actor.name+' · '+e.label+' · '+new Date(e.at).toLocaleString()+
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

export function markers(parent,ctx,task,update='') {
  const a=ctx.snapshot?.activity;
  if (!a) return;
  const matches=e=>e.task===task.Task_ID && e.update===update;
  for (const e of a.events.filter(matches)) {
    const row=el('div','','pm-marker');
    row.dataset.eventId=e.id;
    if (e.priority) {
      row.classList.add('gold');
      row.append(confirmFace(ctx,e));
    }
    row.append(e.actor.name+' · '+e.label+' · '+new Date(e.at).toLocaleString()+
      (e.priority?' · 点击头像确认已阅':''));
    parent.append(row);
  }
  for (const e of a.sent.filter(matches)) {
    parent.append(el('small','重点提醒 '+new Date(e.at).toLocaleString()+' · '+
      e.receipts.map(r=>r.name+(r.at?' 已阅 '+new Date(r.at).toLocaleString():' 待确认')).join(' / '),'pm-receipt'));
  }
}

export function observe(drawer,ctx,jump=false) {
  drawer.stop?.();
  const body=drawer.body;
  const first=body.querySelector('.pm-marker.gold') || body.querySelector('.pm-marker');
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
