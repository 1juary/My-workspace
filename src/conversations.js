import {button,dialog,el} from './ui.js';
import {mentionPeople} from './mentionComposer.js';

export function addresses(items,parent,mode,self=[]){
  const first=items.find(m=>m.sent);
  const sender=parent.reply.length?parent.reply:parent.from;
  const seen=new Set(self.filter(Boolean).map(x=>x.toLowerCase()));
  const unique=list=>list.filter(x=>!seen.has(x)&&seen.add(x));
  const to=unique(mode==='original'?first.to:mode==='one'?sender:[...sender,...parent.to]);
  const cc=unique(mode==='original'?first.cc:mode==='one'?[]:parent.cc);
  return {to,cc};
}

export function recipientDiff(original,to,cc){
  const after=[...to,...cc],before=[...original.to,...original.cc];
  const changes=[['新增',after.filter(x=>!before.includes(x))],['移除',before.filter(x=>!after.includes(x))],
    ['改主送',to.filter(x=>original.cc.includes(x))],['改抄送',cc.filter(x=>original.to.includes(x))]];
  return changes.filter(([,list])=>list.length).map(([k,list])=>k+'：'+list.join('、')).join('\n');
}

export function historySources(snapshot,update){
  const times=new Map();
  for(const r of snapshot.notificationReceipts||[]){
    if(!update.Task_ID||r.taskId!==update.Task_ID||!r.updateId)continue;
    const time=Date.parse(r.sentAt||r.assignedAt);
    if(Number.isFinite(time))times.set(r.updateId,Math.max(times.get(r.updateId)||0,time));
  }
  return snapshot.data.Update_Log.filter(u=>u.Task_ID===update.Task_ID&&u.Project_ID===update.Project_ID&&
    u.Publish_Status!=='Archived'&&!u._sync&&times.has(u.Update_ID))
    .sort((a,b)=>times.get(b.Update_ID)-times.get(a.Update_ID));
}

export function conversations(ctx,update,closeCompose,direct){
  const body=el('div','','work-body'),shell=dialog('邮件会话 · 当前任务',body,'work-modal');
  const status=el('p','','muted'),list=el('div','','work-list');
  body.append(status,list);
  status.setAttribute('role','status');
  list.style.overflowWrap='anywhere';
  const call=(op,args={})=>ctx.notificationRules('mailConversation',{updateId:update.Update_ID,op,...args});
  let revision=0;
  async function page(load){
    const version=++revision;
    list.replaceChildren();
    status.textContent='正在读取邮件…';
    try{
      const draw=await load();
      if(version!==revision||!shell.open)return;
      status.textContent='';
      draw();
    }catch(e){
      if(version!==revision)return;
      status.textContent=e.message;
      list.append(button('返回会话列表',home));
    }
  }
  const date=at=>new Date(at).toLocaleString();
  const card=()=>{
    const box=el('section','','panel');
    box.style.cssText='padding:12px;display:grid;gap:8px;min-width:0';
    list.append(box);
    return box;
  };
  const end=()=>{shell.close();closeCompose?.();};
  function home(){
    page(async()=>{
      const {records}=await call('list');
      return ()=>{
        status.textContent='仅显示本账号关联的邮件。私人邮箱收到的回复可能不在这里。';
        if(!closeCompose)list.append(button('新建独立邮件',()=>{end();ctx.openMention(update);}),
          button('手动录入私人邮箱回复',()=>{
            const input=el('textarea');
            input.placeholder='仅填可共享的内容，注明回复人和日期';
            input.rows=5;
            input.maxLength=9000;
            const block=card();
            block.append(input,button('带入团队动态草稿',()=>{
              if(!input.value.trim())return;
              end();
              ctx.openCapture('Update',{task:ctx.model.allTasks.get(update.Task_ID),mailQuote:input.value.trim()+'\n来源：手动摘录邮件回复'});
            }));
            input.focus();
          }));
        if(!ctx.member)list.append(button('关联历史邮件',search));
        const groups=new Map();
        for(const r of records){
          if(!groups.has(r.thread))groups.set(r.thread,[]);
          groups.get(r.thread).push(r);
        }
        if(!groups.size)list.append(el('p','暂无已关联会话。若之前发过邮件，请先由管理员关联历史邮件。'));
        for(const [id,rows] of [...groups].reverse()){
          const last=rows[rows.length-1];
          const active=rows.some(r=>r.update===update.Update_ID);
          card().append(el('strong',last.subject),el('small',(active?'本条动态':'同一任务')+' · 已关联 '+rows.length+' 封 · '+date(last.at),'muted'),
            button('直接追加最新一封',()=>quick(id,last.id),'primary'),button('查看原件与回复',()=>thread(id)));
        }
      };
    });
  }
  function search(){
    const sources=historySources(ctx.snapshot,update);
    ++revision;
    list.replaceChildren(button('返回',home));
    if(!sources.length){
      status.textContent='该任务没有可检索的历史发信记录。请刷新工作台，或返回查看已关联的会话。';
      return;
    }
    const label=el('label','选择发过邮件的动态（最近发送优先）','field');
    const select=el('select');
    select.style.maxWidth='100%';
    for(const row of sources){
      const title=[row.Update_Date,row.Update_ID===update.Update_ID?'当前动态':'',String(row.Fact||'').trim().slice(0,42)||row.Update_ID].filter(Boolean).join(' · ');
      select.append(new Option(title,row.Update_ID));
    }
    label.append(select);
    list.append(label);
    const lookup=async()=>{
      const version=++revision,sourceId=select.value;
      while(list.lastChild!==label)list.lastChild.remove();
      status.textContent='正在查找所选动态的已发送邮件…';
      try{
        const {items}=await call('search',{updateId:sourceId});
        if(version!==revision||!shell.open)return;
        status.textContent='请核对原件。关联后可在原会话中追加当前动态（'+(update.Update_Date||update.Update_ID)+'）。';
        if(!items.length)list.append(el('p','该动态没有匹配的未关联邮件。可切换其他动态，或返回查看已关联会话。'));
        for(const item of items)render(item,null,null,sourceId);
      }catch(e){
        if(version!==revision||!shell.open)return;
        status.textContent=e.message;
        list.append(button('重试',lookup));
      }
    };
    select.onchange=lookup;
    void lookup();
  }
    function useMessage(m,items,mailbox,mode,confirmed=false){
      const first=items.find(x=>x.sent);
      const target=addresses(items,m,mode,[mailbox,ctx.member?.email]);
      const directory=new Map(mentionPeople(ctx.model.people).map(x=>[x.Email_or_Contact.trim().toLowerCase(),x.DRI_ID]));
      const missing=[...target.to,...target.cc].filter(x=>!directory.has(x));
      if(missing.length&&!confirm('以下邮箱不在有效通讯录中，不会自动加入。请核对后手动选择：\n'+missing.join('\n')))return;
      if(closeCompose&&!confirmed&&!confirm('将按所选会话重填收件人和发送选项，保留当前留言。继续？'))return;
      const ids=list=>list.map(x=>directory.get(x)).filter(Boolean);
      const memo=closeCompose?.();shell.close();
      ctx.openMention(update,{thread:m.thread,parent:m.id,latest:items.at(-1).id,subject:first.subject,
        memo,previous:m.sent?m:null,first,toIds:ids(target.to),ccIds:ids(target.cc),noteOnly:mode!=='original',mode});
    }
  async function quick(id,messageId,confirmed=false){
    status.textContent='正在读取原名单…';
    try{
      const {items,mailbox}=await call('thread',{thread:id});
      if(!shell.open)return;
      const prior=items.find(x=>x.sent&&x.id===messageId);
      if(!prior)throw Error('原邮件不可用，请返回查看其他会话');
      status.textContent='';
      useMessage(prior,items,mailbox,'original',confirmed);
    }catch(e){status.textContent=e.message;}
  }
  function thread(id){
    page(async()=>{
      const {items,mailbox}=await call('thread',{thread:id});
      return ()=>{
        list.append(button('返回',home),button('刷新回复',()=>thread(id)));
        const first=items.find(m=>m.sent);
        if(!first){status.textContent='原件不可用';return;}
        const replies=items.filter(m=>!m.sent);
        const summary=card();
        summary.append(el('strong',first.subject),el('small','可见回复 '+replies.length+' 条 · 不代表已读或任务完成','muted'));
        for(const role of ['to','cc'])for(const email of first[role]){
          const count=replies.filter(m=>m.from.includes(email)).length;
          summary.append(el('div',(role==='to'?'主送　':'抄送　')+email+' · '+(count?'已回复 '+count+' 次':'暂未收到回复')));
        }
        for(const item of [...items].reverse())render(item,items,mailbox);
      };
    });
  }
  function render(m,items,mailbox,sourceId){
    const box=card(),content=el('div'),actions=el('div','','update-actions');
    const label=m.sent?({initial:'首次发送',followup:'追加动态',note:'追加留言',linked:'已关联原件'}[m.kind]||'已发送'):m.privateReply?'单独回复':'收到回复';
    box.append(el('strong',date(m.at)+' · '+label),el('div',m.subject),el('small','发件人 '+m.from.join(', ')+' ｜ 主送 '+m.to.join(', ')+' ｜ 抄送 '+(m.cc.join(', ')||'无'),'muted'),content,actions);
    if(m.update){
      const source=ctx.snapshot?.data?.Update_Log?.find(u=>u.Update_ID===m.update);
      box.append(el('small',(m.update===update.Update_ID?'本次动态':'关联动态')+' · '+(source?.Update_Date||m.update),'muted'));
    }
    if(items&&!m.sent){
      const first=items.find(x=>x.sent);
      const participants=new Set([...first.to,...first.cc,...first.from,...first.reply,mailbox,ctx.member?.email?.toLowerCase()]);
      const added=[...new Set([...m.from,...m.to,...m.cc,...m.reply].filter(x=>!participants.has(x)))];
      if(added.length)box.append(el('small','原名单外参与人：'+added.join('、'),'risk'));
      if(m.privateReply)box.append(el('small','单独回复，引用到动态前请确认分享范围。','muted'));
    }
    const args={thread:m.thread,messageId:m.id,...(!items?{candidate:m.id,updateId:sourceId}:{})};
    const append=mode=>useMessage(m,items,mailbox,mode);
    const open=button('查看完整邮件',async()=>{
      open.disabled=true;
      content.textContent='正在读取原件…';
      try{
        const data=await call('detail',args);
        if(!box.isConnected)return;
        content.replaceChildren();
        if(m.sent&&data.html){
          const frame=el('iframe','','mail-preview-frame');
          frame.title='已发送原件';
          frame.setAttribute('sandbox','');
          frame.style.cssText='width:100%;height:390px;border:1px solid #dde5ef';
          const doc=document.implementation.createHTMLDocument('');
          const template=doc.createElement('template');
          template.innerHTML=data.html;
          template.content.querySelectorAll('script,iframe,object,embed,form,meta,base,link,style,svg,video,audio').forEach(x=>x.remove());
          template.content.querySelectorAll('*').forEach(x=>{
            for(const a of [...x.attributes])if(!['style','width','height','align','valign','colspan','rowspan','alt','cellpadding','cellspacing','src'].includes(a.name))x.removeAttribute(a.name);
            if(x.hasAttribute('src')&&(x.tagName!=='IMG'||!x.getAttribute('src').startsWith('cid:')))x.removeAttribute('src');
          });
          const draw=()=>{frame.srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src '+ "'none'; style-src 'unsafe-inline'; img-src data:" +'">'+template.innerHTML;};
          draw();
          content.append(frame);
          if(data.media.length){
            const load=button('加载内嵌图片（'+data.media.length+'）',async()=>{
              load.disabled=true;
              try{
                for(const img of template.content.querySelectorAll('img[src^="cid:"]')){
                  if(!box.isConnected)return;
                  const image=data.media.indexOf(img.getAttribute('src').slice(4));
                  if(image<0)continue;
                  const part=await call('image',{...args,image});
                  img.src='data:'+part.mime+';base64,'+part.data.replace(/-/g,'+').replace(/_/g,'/');
                  draw();
                }
                load.remove();
              }catch(e){load.textContent=e.message+' · 重试';load.disabled=false;}
            });
            content.append(load);
          }
        }else{
          const inert=document.createElement('template');
          inert.innerHTML=data.html||'';
          inert.content.querySelectorAll('script,style,head').forEach(n=>n.remove());
          const text=data.text||inert.content.textContent||'请在邮箱中查看原件';
          const view=el('div',text);
          view.style.cssText='white-space:pre-wrap;max-height:340px;overflow:auto';
          content.append(view);
          if(!m.sent){
            const excerpt=el('textarea');
            excerpt.value=text.split(/\n(?:>|On .+wrote:|发件人[:：]|-{3,}Original Message)/i)[0].trim().slice(0,9000);
            excerpt.style.width='100%';
            excerpt.rows=4;
            content.append(el('p','引用前请删去签名、他人邮件和私人内容。保存后团队成员可能可见。'),excerpt,
              button('引用到动态',()=>{
                if(!excerpt.value.trim()||!confirm('将选中内容带入团队动态编辑器？请核对可见范围后再保存。'))return;
                end();
                ctx.openCapture('Update',{task:ctx.model.allTasks.get(update.Task_ID),mailQuote:excerpt.value.trim()+'\n来源：邮件回复 · '+date(m.at)+' · '+m.from.join(', ')});
              }));
          }
        }
        open.remove();
      }catch(e){content.textContent=e.message;open.disabled=false;}
    });
        if(!items){
          const id=crypto.randomUUID();
          const link=button(closeCompose?'关联并追加':'确认关联此邮件',async()=>{
            if(!closeCompose&&!confirm('确认将原件关联到所选的历史动态？当前动态不会自动发送。'))return;
            if(closeCompose&&!confirm('关联该历史动态并使用原主抄送名单，保留当前留言。不会自动发送。'))return;
            link.disabled=true;
            try{await ctx.notificationRules('linkConversation',{updateId:sourceId,candidate:m.id,confirmLink:true},id);if(shell.open){if(closeCompose)await quick(m.thread,m.id,true);else thread(m.thread);}}
            catch(e){status.textContent=e.message;link.disabled=false;}
          });
          actions.append(link);
        }
    actions.append(open);
    if(!ctx.member){
      const link=el('a','在 Gmail 中查看');
      link.href='https://mail.google.com/mail/u/0/#all/'+encodeURIComponent(m.id);
      link.target='_blank';
      link.rel='noopener noreferrer';
      actions.append(link);
    }
    if(items){
      actions.append(button('按原名单追加',()=>append('original')));
      if(!m.sent)actions.append(button('回复此人',()=>append('one')),button('回复全部',()=>append('all')));
    }
  }
  if(direct==='search')search();
  else if(direct)void quick(direct.thread,direct.id);
  else home();
}
