import {imageUrls,imagePreview} from './attachments.js';
import {conversations,recipientDiff} from './conversations.js';
import {previewMail} from './mailPreview.js';
import {permitted} from './access.js';
import {drawerLayout} from './drawerEdit.js';
import {hasShipping} from './items.js';
import {compactUpdate,compactHistory} from './compact.js';
import {locate} from './guide.js';
import { observe } from './activity.js';
import { mentionRecipients, mailOptions, mailLabels, mentionPeople } from './mentionComposer.js';
import { captureForm, attachForm, resourceEditor, imageEditor, updateEditor } from './forms.js';
import { commandPalette } from './commands.js';
import { dataModel, today } from './model.js';
import { button, dialog, el, field, panel, table } from './ui.js';
import { renderBoss } from './views/bossView.js';
import { renderCapture } from './views/captureView.js';
import { renderRecords, taskDetails } from './views/recordsView.js?v=activity1';
import { renderRisk } from './views/riskView.js';
import { renderTimeline } from './views/timelineView.js';
import { renderDri, renderResources } from './views/directoryView.js';

import { renderNotificationRules } from './views/notificationRulesView.js';

const pages = {
  notifications: ['通知规则', renderNotificationRules],
  boss: ['BOSS 汇报', renderBoss], records: ['项目记录', renderRecords],
  capture: ['快速记录', renderCapture], risk: ['Risk Center', renderRisk],
  timeline: ['项目时间轴', renderTimeline], dri: ['项目通讯录', renderDri], resources: ['资源库', renderResources]
};
const captureTitles = { Project: '新建项目', Task: '新建任务', Update: '追加动态' };

export function createWorkspace({ activityCall, submit, notify, scanDrive, resourceShare, notificationRules, sendMention, fetchDrawerImage }) {
  const host = document.getElementById('workbench-view');
  const workspace = host.closest('.workspace');
  const toolbar = workspace.querySelector('.toolbar');
  const overview = document.getElementById('overview');
  const filters = document.getElementById('business-toolbar');
  const project = document.getElementById('project-scope');
  const state = {};
  let scope = '';
  let currentView;
  let snapshot;
  let source;
  let signature = {};
  let drawer;
  let mode;
  const nav = document.getElementById('show-nav');
  const sidebar = document.getElementById('sidebar');
  const narrowNav = window.matchMedia('(max-width:760px)');
  const shade = button('', () => showNav(false), 'nav-shade');
  shade.hidden = true;
  shade.tabIndex = -1;
  shade.setAttribute('aria-label', '关闭菜单');
  sidebar.after(shade);
  const rail = button('收起', () => {
    if (narrowNav.matches) return showNav(false);
    const position = recordsScroll();
    document.body.classList.toggle('sidebar-compact');
    syncRail();
    if (document.body.classList.contains('records-split-open')) measureRecordsLayout();
    currentView?.fit?.();
    if (route() === 'records') restoreRecordsScroll(position);
  });
  rail.id = 'toggle-sidebar';
  rail.setAttribute('aria-controls', 'sidebar');
  sidebar.querySelector('.brand').append(rail);
  for (const link of sidebar.querySelectorAll('[data-route]')) {
    const label = [...link.childNodes].find(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (!label) continue;
    link.title = label.textContent.trim();
    label.replaceWith(el('span', link.title, 'nav-label'));
  }
  function showNav(open) {
    if (!open && sidebar.dataset.open !== 'true') return;
    workspace.inert = open;
    shade.hidden = !open;
    nav.setAttribute('aria-expanded', String(open));
    sidebar.dataset.open = String(open);
    if (open) rail.focus();
    else if (narrowNav.matches && !document.querySelector('dialog[open]')) nav.focus();
  }
  function syncRail() {
    showNav(false);
    const compact = !narrowNav.matches && document.body.classList.contains('sidebar-compact');
    rail.textContent = narrowNav.matches ? '关闭' : compact ? '展开' : '收起';
    rail.title = rail.textContent + '侧边栏';
    rail.setAttribute('aria-label', rail.title);
    rail.setAttribute('aria-expanded', String(!compact));
  }
  syncRail();
  narrowNav.addEventListener('change', syncRail);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && sidebar.dataset.open === 'true' && !event.isComposing && !document.querySelector('dialog:modal')) {
      event.preventDefault();
      showNav(false);
    }
  });
  nav.addEventListener('click', () => showNav(nav.getAttribute('aria-expanded') !== 'true'));
  sidebar.addEventListener('click', event => { if (event.target.closest('[data-route],#guide-help,#commands')) showNav(false); });
  const route = () => {
    const name = location.hash.slice(1);
    const profile = source?.config?.profile;
    if (profile && (profile.role === 'Viewer' || name === 'notifications' ||
        (profile.project !== '*' && ['directory','resources'].includes(name)))) return 'records';
    if (name === 'directory') return 'resources';
    return Object.hasOwn(pages, name) ? name : 'overview';
  };
  function current() {
    return { changes:source?.changes, draftReady:source?.draftReady, reminderJobs:source&&(source.reminderJobs??=new Map()), activityCall, readOnly:source?.config?.profile?.role === 'Viewer', member:source?.config?.profile, snapshot, model: dataModel(snapshot.data, scope), scope, state, submit, notify, openTask, openCapture,
      openAttach, openResource, openImage, openMention, openUpdateEditor, inlineUpdate, removeLink, archiveResource, current, mode, discoverDrive, resourceShare:source?.config?.profile ? null : resourceShare, notificationRules, fetchDrawerImage: mode === 'gas' ? fetchDrawerImage : null,
      syncPending:id=>source?.saving||source?.reconciling||(!id?source?.records?.length||source?.guideEdits?.length:
        dataModel(snapshot.data).allTasks.get(id)?._sync),
      pendingAttention: (action, key, id) => source.records?.findLast(record =>
        record.action === action && record.payload[key] === id && Object.hasOwn(record.payload, 'Boss_Attention')),
      getSelectedTaskId: () => drawer?.shell.open ? drawer.id : '', preserveRecordsLayout,
      selectProject: id => { project.value = id; project.dispatchEvent(new Event('change')); } };
  }

  function beginEditor(d,form,cancel){
    d.cancelEdit=cancel;
    d.layout(true);
    form.addEventListener('input',()=>{d.dirty=true;});
    form.addEventListener('change',()=>{d.dirty=true;});
    form.addEventListener('keydown',event=>{
      if(event.isComposing||event.keyCode===229||event.key!=='Enter'||!(event.ctrlKey||event.metaKey))return;
      event.preventDefault();form.requestSubmit();
    });
    form.querySelector('[type=submit]').before(button('取消编辑',()=>cancel(false),'cancel-inline'));
  }
  function openUpdateEditor(update,section='text',resource){
    const d=drawer;
    if(!d?.shell.open||current().readOnly)return;
    const id=update.Update_ID;
    const entryFor=()=>[...d.body.querySelectorAll('[data-update-id]')].find(x=>x.dataset.updateId===id);
    const clickedTop=entryFor()?.getBoundingClientRect().top;
    if(d.cancelEdit&&!d.cancelEdit(false))return;
    const entry=entryFor();
    const original=taskContext(d.id).model.updates.find(u=>u.Update_ID===id&&u.Task_ID===d.id);
    if(!entry||!original)return notify('这条动态已不可用，请刷新查看');
    const offset=clickedTop??entry.getBoundingClientRect().top;
    const accept=d.shell.acceptImage;
    if(resource?._sync)return notify('请等资源同步后再编辑');
    if(section==='image'&&original._sync&&original.Image_URL?.includes('data:'))return notify('图片正在上传，请同步后再编辑');
    async function save(action,payload,draft){
      if(action)await submit(action,payload,draft);
      finish(true);
    }
    let form;
    if(section==='image')form=imageEditor('Update',original,payload=>save('editImage',payload),current().fetchDrawerImage);
    else if(section==='attach')form=attachForm('Update',id,save,current());
    else if(section==='resource')form=resourceEditor(current(),resource,payload=>save('saveResource',payload));
    else {
      form=updateEditor(original,save,snapshot.activity,current().member,current());
      compactHistory(form,{
        image:()=>openUpdateEditor(original,'image'),
        attach:()=>openUpdateEditor(original,'attach')
      });
    }
    form.classList.add('update-editor');
    entry.querySelector('.update-entry-header').dataset.caption={
      image:'编辑动态图片',attach:'挂接动态报告',resource:'编辑关联资源',text:'编辑动态'
    }[section];
    function finish(saved){
      if(drawer!==d||!d.shell.open)return false;
      if(!saved&&form.querySelector('[type=submit]').disabled&&warning.hidden)return false;
      if(!saved&&d.dirty&&!window.confirm('放弃尚未保存的动态修改？'))return false;
      d.dirty=false;d.cancelEdit=null;d.editing=null;d.shell.acceptImage=accept;
      d.body.style.paddingBlock=previousPadding;
      entry.classList.remove('editing-entry');entry.removeChild(form);d.layout(false);
      refreshDrawer();
      const restore=()=>{
        if(drawer!==d||d.cancelEdit)return;
        const row=entryFor();
        if(!row)return;
        d.shell.scrollTop+=row.getBoundingClientRect().top-offset;
        row.querySelector('.update-pencil')?.focus({preventScroll:true});
      };
      restore();
      const after=d.shell.scrollTop;
      setTimeout(()=>{if(Math.abs(d.shell.scrollTop-after)<2&&document.activeElement===entryFor()?.querySelector('.update-pencil'))restore();},240);
      return true;
    }
    d.editing=original;
    d.shell.acceptImage=form.acceptImage ? file=>{d.dirty=true;return form.acceptImage(file);} : ()=>notify('请用「编辑动态图片」修改图片');
    const warning=el('small','','edit-conflict');warning.hidden=true;warning.setAttribute('role','status');
    form.prepend(warning);
    entry.classList.add('editing-entry');
    entry.append(form);
    beginEditor(d,form,finish);
    // Anchor the edited row once after replacing its content.
    const shell=d.shell;
    const heading=shell.querySelector('.dialog-heading').getBoundingClientRect().bottom;
    const target=offset<heading-32 ? heading+8 : offset;
    const previousPadding=d.body.style.paddingBlock;
    const style=getComputedStyle(d.body);
    let start=parseFloat(style.paddingTop),end=parseFloat(style.paddingBottom);
    const delta=entry.getBoundingClientRect().top-target;
    if(Math.abs(delta)>.5){
      // At either scroll limit, reserve only the missing space for this edit.
      const desired=shell.scrollTop+delta;
      const extra=desired-(shell.scrollHeight-shell.clientHeight);
      if(desired<0||extra>0){
        start+=Math.max(0,-desired);
        end+=Math.max(0,extra);
        d.body.style.paddingBlock=start+'px '+end+'px';
      }
      shell.scrollTop=desired;
    }
    form.querySelector('[name=Fact],input[name=Resource_Name],textarea[name=Image_Description]')?.focus({preventScroll:true});
  }

  function openCapture(kind, options = {}) {
    if (source?.config?.profile && (kind==='Project' || source.config.profile.role==='Viewer')) return notify('此操作需要更高权限');
    if (!snapshot) return notify('数据尚未就绪');
    const ctx = current();
    const newest = options.task && ctx.model.allTasks.get(options.task.Task_ID);
    if (options.task && !newest) return notify('该任务已不可用');
    let shell;
    const form = captureForm(ctx, kind, { ...options, task: newest, onSaved: () => shell.close() });
    shell = dialog(options.editing ? '编辑任务' : options.risk?.flow ? '流转风险' : captureTitles[kind], form);
    shell.acceptImage = form.acceptImage;
    return shell;
  }
  function discoverDrive() {
    if (mode !== 'gas') return notify('连接 GAS 后可扫描 Drive');
    const body = el('div', '', 'view-stack');
    body.append(el('p', '正在扫描项目根目录', 'muted'));
    const shell = dialog('扫描 Drive 项目', body);
    scanDrive().then(result => {
      if (!shell.open) return;
      const folders = [...result.discoveredNew, ...result.linkCandidates];
      body.replaceChildren(table(['目录', '操作'], folders.map(item => [
        item.folderName, item.needsReview ? '已有绑定，需核对' : button(item.projectId ? '绑定已有项目' : '登记项目', () => {
          const ctx = current();
          const existing = ctx.model.projectById.get(item.projectId);
          shell.close();
          openCapture('Project', { folder: item, projectCode: existing?.Project_Code || item.folderName });
        })
      ]), '没有待登记或待绑定的目录'));
    }).catch(error => { if (shell.open) body.replaceChildren(el('p', error.message, 'error')); });
  }
  function openAttach(kind, id) {
    let shell;
    const form = attachForm(kind, id, async (action, payload) => { await submit(action, payload); shell.close(); },current());
    shell = dialog('挂接报告与目录', form);
  }
  function openResource(row) {
    if(row?._sync)return notify('请等资源同步后再编辑');
    const form = resourceEditor(current(), row, async payload => {
      await submit('saveResource', payload);
      shell.close();
    });
    const shell = dialog(row ? '编辑资源' : '新增资源', form);
  }
  function openMention(update,reply=null) {
    if(update._sync||current().syncPending(update.Task_ID))return notify('任务有未同步的修改，请同步后再发送');
    if (mode !== 'gas') return notify('连接 GAS 后可发送邮件通知');
    const people = mentionPeople(current().model.people);
    if (!people.length) return notify('请在 DRI_Master 中补充有效的邮箱地址');
    const ctx = current();
    const task = ctx.model.allTasks.get(update.Task_ID);
    const project = ctx.model.projectById.get(update.Project_ID);
    const projectName = project?.Project_Code?.trim() || project?.Project_Name?.trim() || update.Project_ID;
    const taskTitle = task?.Task_Name || '项目动态';
    const tracked=!!(task&&ctx.snapshot.activity?.guide?.mailConversations);
    if(reply&&!tracked)return notify('请更新 GAS 并刷新后再追加');
    const recipients = mentionRecipients(people, task);
    const subjectFor=scope=>mailLabels('['+projectName+'] '+taskTitle+' · 进展同步',scope).slice(0,160);
    const subject = field('主题', 'subject', {
      value: subjectFor({}), maxLength: 160, required: true
    });
    subject.wrapper.classList.add('env-row');
    subject.input.classList.add('subject-input');
    recipients.envelope.append(subject.wrapper);
    const message = field('通知留言（可选）', 'message', { type: 'textarea', maxLength: 2000 });
    const checks = Object.fromEntries(mailOptions.map(([key,label,value])=>[key,field(label,key,{type:'checkbox',value})]));
    const published=task?ctx.snapshot.data.Update_Log.filter(r=>r.Task_ID===task.Task_ID&&
      r.Publish_Status==='Published'&&r.Update_ID!==update.Update_ID):[];
    const localHistory=published.filter(r=>r.Project_ID===update.Project_ID);
    const extraBox=el('div','','options-strip mail-sensitive');
    const extra=(ctx.member?[]:published).filter(r=>r.Project_ID!==update.Project_ID&&ctx.model.projectById.has(r.Project_ID)).map(row=>{
      const project=ctx.model.projectById.get(row.Project_ID);
      const label='附带 '+row.Update_Date+' · '+(project.Project_Code||row.Project_ID)+' 的动态';
      const entry=field(label,'extra-'+row.Update_ID,{type:'checkbox',value:false});
      entry.wrapper.classList.add('opt-check');
      entry.wrapper.prepend(entry.input);
      entry.wrapper.title=String(row.Fact||'').slice(0,120);
      extraBox.append(entry.wrapper);
      entry.input.onchange=()=>updateOptions();
      return {row,label,input:entry.input};
    });
    if(extra.length)extraBox.prepend(el('strong','以下动态归属其他项目，默认不发送'));
    const selectedExtra=()=>extra.filter(e=>e.input.checked&&checks.includeHistory.input.checked);
    let history=localHistory;
    const scopeValues=()=>Object.fromEntries(Object.entries(checks).map(([key,{input,wrapper}])=>[key,!wrapper.hidden&&input.checked]));
    const form = el('form', '', 'view-stack');
    const status = el('p', '', 'muted mail-status');
    status.setAttribute('role', 'status');
    const send = el('button', '发送邮件', 'primary');
    send.type = 'submit';
    const compose = el('div');
    const body = el('div', '', 'mail-body-wrap');
    message.input.classList.add('mail-textarea');
    const quoted = el('div', '', 'quoted-card');
    quoted.append(el('strong', '本次动态 · ' + (update.Update_Date || '')),
      el('p', update.Fact || ''));
    const options = el('div', '', 'options-strip');
    const sensitive = el('div','','options-strip mail-sensitive');
    for (const [key,,,needsConfirmation] of mailOptions) {
      const {wrapper,input}=checks[key];
      wrapper.classList.add('opt-check');
      wrapper.prepend(input);
      (needsConfirmation?sensitive:options).append(wrapper);
    }
    const hint=el('small','','muted');
    const full=button('全量通知',()=>{
      const next=full.getAttribute('aria-pressed')!=='true';
      full.setAttribute('aria-pressed',String(next));
      if(next)checks.includeHistory.input.checked=true;
      updateOptions();
    },'mail-full');
    full.setAttribute('aria-pressed','false');
    full.hidden=!published.length;
    full.title='展开已发布历史动态，不改变收件人或直接发送';
    function updateOptions(){
      extraBox.hidden=!extra.length||!checks.includeHistory.input.checked;
      if(extraBox.hidden)for(const e of extra)e.input.checked=false;
      history=localHistory.concat(selectedExtra().map(e=>e.row));
      if(!checks.includeHistory.input.checked)full.setAttribute('aria-pressed','false');
      const expanded=full.getAttribute('aria-pressed')==='true';
      full.textContent=expanded?'✓ 全量通知':'全量通知';
      hint.textContent=(expanded?'历史 '+history.length+' 条已发布动态将展示事实、影响和下一步。图片和关联资源按上方勾选范围附带。':'历史仅含已发布摘要，图片和资源取自任务及本次动态。')+'邮件不含工作台入口，请核对收件人及敏感信息。';
      const enabled=checks.includeCurrent.input.checked;
      checks.includeHistory.wrapper.hidden=!task;
      checks.includeHistory.wrapper.title='已发布历史动态 '+history.length+' 条';
      message.wrapper.hidden=quoted.hidden=!enabled;
      const refs=[projectName,taskTitle,subject.input.value];
      if(enabled)refs.push(update.Fact,update.Impact,update.Next_Step,message.input.value);
      if(checks.includeHistory.input.checked)refs.push(...history.map(row=>row.Fact));
      if(checks.includeImages.input.checked)refs.push(task?.Image_Description,enabled&&update.Image_Description);
      if(checks.includeResources.input.checked){
        if(task)refs.push(...ctx.model.related('Task',task.Task_ID).map(r=>r.Resource_Name));
        if(enabled)refs.push(...ctx.model.related('Update',update.Update_ID).map(r=>r.Resource_Name));
      }
      if(expanded)for(const row of history){
        refs.push(row.Impact,row.Next_Step);
        if(checks.includeImages.input.checked)refs.push(row.Image_Description);
        if(checks.includeResources.input.checked)refs.push(...ctx.model.related('Update',row.Update_ID).map(r=>r.Resource_Name));
      }
      checks.includeMaterials.wrapper.hidden=!refs.some(s=>/〔ITM-/.test(s));
      checks.includeContacts.wrapper.hidden=!refs.some(s=>/〔CNT-/.test(s));
      checks.includeShipping.wrapper.hidden=!permitted(ctx.member,"shipping")||!enabled||!hasShipping(update);
      if(checks.includeShipping.wrapper.hidden)checks.includeShipping.input.checked=false;
      sensitive.hidden=Array.from(sensitive.children).every(w=>w.hidden);
      const scope=scopeValues();
      if(!customSubject)subject.input.value=subjectFor(scope);
      else {
        // If a generated title was edited, undo its expanded labels on opt-out too.
        for(const token of (projectName+' '+taskTitle).match(/〔(?:ITM|CNT)-\d+(?:@[a-f0-9]{20})?｜[^〔〕\r\n]+〕/g)||[]){
          const name=mailLabels(token,{includeMaterials:true,includeContacts:true});
          const label=mailLabels(token,scope);
          if(name!==label&&lastScope&&mailLabels(token,lastScope)===name)
            subject.input.value=subject.input.value.replaceAll(name,()=>label).slice(0,160);
        }
      }
      if(reply)subject.input.value=reply.subject;
      lastScope=scope;
      const quote=String(update.Fact||'').replace(/〔(?:ITM|CNT)-[^〔〕]+〕/g,t=>{
        const label=mailLabels(t,scope);
        return label.startsWith('【')?label:t;
      });
      quoted.querySelector('p').replaceWith(el('p',quote));
    }
    let customSubject=false,lastScope;
    subject.input.oninput=()=>{customSubject=true;updateOptions();};
    message.input.oninput=updateOptions;
    for(const {input} of Object.values(checks))input.onchange=updateOptions;
    updateOptions();
    body.append(message.wrapper,quoted,options,extraBox,sensitive,hint);
    const prior=reply?.previous;
    const quoteToggle=field('正文末尾附上上次邮件文字','quotePrevious',{type:'checkbox'});
    const excerpt=field('历史文字摘录（可删减，不含图片和附件）','quotedMail',{type:'textarea',maxLength:10000});
    let preparing=false;
    if(prior){
      const box=el('section','','quoted-card');
      const note=el('small','正在读取上次已发邮件…','muted');
      const heading=el('strong','上次发送 · '+new Date(prior.at).toLocaleString()+' · 主送 '+prior.to.length+' 人 / 抄送 '+prior.cc.length+' 人');
      box.append(heading,el('div',prior.subject),note);
      body.append(box);
      preparing=true;
      const load=async()=>{
        try{
          const data=await notificationRules('mailConversation',{op:'detail',thread:prior.thread,messageId:prior.id,updateId:update.Update_ID});
          const template=document.createElement('template');
          template.innerHTML=data.html||'';
          template.content.querySelectorAll('head,style,script,blockquote').forEach(n=>n.remove());
          template.content.querySelectorAll('br,div,p,tr').forEach(n=>n.after('\n'));
          const raw=(data.text||template.content.textContent||'').split(/\n—— 上次邮件 · /)[0].trim();
          if(!raw){note.textContent='未取得可引用的正文，本次仅发新内容。';return;}
          const capable=ctx.snapshot.activity.guide.mailQuote;
          excerpt.input.value=raw.slice(0,10000);
          excerpt.input.rows=5;
          excerpt.input.style.cssText='width:100%;height:112px;resize:vertical';
          excerpt.input.readOnly=!capable;
          const priorSet=new Set([...prior.to,...prior.cc]);
          const allowed=()=>['to','cc'].every(role=>recipients.ids(role).every(id=>priorSet.has(people.find(p=>p.DRI_ID===id)?.Email_or_Contact.trim().toLowerCase())));
          const toggle=quoteToggle.input;
          const details=el('details');
          details.append(el('summary','查看上次邮件文字'),excerpt.wrapper);
          quoteToggle.wrapper.classList.add('opt-check');
          if(capable)box.append(quoteToggle.wrapper);
          box.append(details);
          toggle.checked=!!capable&&allowed()&&raw.length<=10000&&reply.mode==='original';
          details.open=toggle.checked;
          toggle.onchange=()=>{if(toggle.checked)details.open=true;};
          note.textContent=!capable?'当前仅供查看。更新 GAS 后可附上历史文字。':
            (raw.length>10000?'仅显示前 10000 字。':'')+'摘录按原文发送，不受物料和联系人选项影响。新增收件人时不可引用。';
        }catch(e){note.textContent='无法读取上次邮件，仅发送新内容。'+e.message;}
        finally{preparing=false;}
      };
      void load();
    }
    function draft(){
      const scope=scopeValues();
      const thread=reply?{thread:reply.thread,parent:reply.parent,latest:reply.latest,noteOnly:only.input.checked}:{};
      if(quoteToggle.input.checked)thread.quotedMail=excerpt.input.value.trim();
      if(thread.noteOnly)return {...thread,extraHistoryIds:[],fullHistory:false,updateId:update.Update_ID,subject:reply.subject,message:message.input.value,includeCurrent:false,includeHistory:false,includeImages:false,includeResources:false};
      return {...thread,extraHistoryIds:selectedExtra().map(e=>e.row.Update_ID),fullHistory:full.getAttribute('aria-pressed')==='true',updateId:update.Update_ID,subject:subject.input.value,message:scope.includeCurrent?message.input.value:'',...scope};
    }
    const ruleStatus = el('p', '正在加载默认收件人…', 'mention-rule-status muted');
    ruleStatus.setAttribute('role', 'status');
    const clearList=button('清空主送和抄送',()=>{
      recipients.clearRecipients();
      status.textContent='';
      ruleStatus.textContent='请手动选择收件人，默认名单不变。';
    },'mail-clear');
    const ruleBar=el('div','','mail-rule-bar');
    ruleBar.append(ruleStatus,clearList);
    const switchThread=direct=>conversations(ctx,update,()=>{shell.close();return message.input.value;},direct);
    if(tracked)ruleBar.append(button(reply?'切换会话':'追加到已有会话',()=>switchThread(),'mail-clear'));
    const only=field('仅追加留言（不含动态、历史、图片及资源）','noteOnly',{type:'checkbox',value:!!reply?.noteOnly});
    const scopeBar=el('div','','mail-scope-bar');
    scopeBar.append(full,options);
    sensitive.before(scopeBar);
    if(reply){
      subject.input.readOnly=true;
      recipients.prefill(reply);
      message.input.value=reply.memo||'';
      checks.includeHistory.input.checked=false;
      checks.includeImages.input.checked=false;
      checks.includeResources.input.checked=false;
      ruleStatus.textContent='原会话追加 · 不引用私人回复';
      const extras=el('div');
      extras.append(quoted,scopeBar,sensitive,extraBox,hint);
      body.prepend(only.wrapper);
      body.append(extras);
      only.input.onchange=()=>{
        updateOptions();
        extras.hidden=only.input.checked;
        message.input.required=only.input.checked;
        if(only.input.checked)message.wrapper.hidden=false;
      };
      only.input.onchange();
    }
    if(tracked&&!reply){
      const recent=el('div','','mail-rule-bar');
      recent.hidden=true;
      compose.append(recent);
      void notificationRules('mailConversation',{op:'list',updateId:update.Update_ID}).then(({records})=>{
        if(!shell.open||send.disabled)return;
        const sorted=[...records].sort((a,b)=>b.at-a.at);
        if(sorted.length){
          const last=sorted[0];
          const label=el('span','最近会话 · '+new Date(last.at).toLocaleDateString()+'　'+last.subject);
          label.style.cssText='min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
          label.title=last.subject;
          recent.append(label,button('追加至此会话',()=>switchThread(last),'mail-clear'));
        }else if(!ctx.member&&ctx.snapshot.notificationReceipts?.some(r=>r.taskId===update.Task_ID)){
          recent.append(el('span','此任务曾发过邮件，可沿用原会话。'),button('选择历史邮件',()=>switchThread('search'),'mail-clear'));
        }else return;
        recent.hidden=false;
      }).catch(()=>{ /* Manual conversation picker remains available. */ });
    }
    compose.append(ruleBar, recipients.envelope, recipients.quick, body);
    const preview = el('div', '', 'mail-body-wrap');
    preview.hidden = true;
    const frame = el('iframe', '', 'mail-preview-frame');
    frame.title = '邮件正文预览';
    frame.setAttribute('sandbox', '');
    const previewMeta = el('p', '', 'muted');
    const gallery=el('div');
    preview.append(previewMeta, gallery, frame);
    const header = el('header', '', 'mail-header');
    const heading = el('div', '', 'mail-header-left');
    const title = el('div');
    title.append(el('h2', '邮件通知 · 发送动态邮件', 'mail-title'), el('div', [projectName, update.Task_ID, taskTitle].filter(Boolean).join(' · '), 'mail-sub'));
    heading.append(el('span', '@', 'mail-icon-badge'), title);
    const nav = el('div', '', 'mail-header-actions');
    let previewVersion=0;
    async function showPreview(open) {
      const version=++previewVersion;
      frame.srcdoc='';
      gallery.replaceChildren();
      status.textContent='';
      compose.hidden = open;
      preview.hidden = !open;
      editTab.classList.toggle('active', !open);
      previewTab.classList.toggle('active', open);
      if (!open) return;
      previewMeta.textContent='正在生成静态邮件预览…';
      try {
        if(preparing)throw Error('上次邮件正在读取，请稍后重新预览');
        const request=draft();
        const groups=[];
        function collect(kind,row,label){
          const urls=imageUrls(row?.Image_URL);
          if(urls.length)groups.push({kind,id:row[kind+'_ID'],label,urls});
        }
        if(request.includeImages){
          collect('Task',task,'任务');
          if(request.includeCurrent)collect('Update',update,'本次动态');
          if(request.fullHistory && request.includeHistory)
            history.forEach((row,i)=>collect('Update',row,'历史 '+(i+1)+' · '+row.Update_Date));
        }
        const count=groups.reduce((n,g)=>n+g.urls.length,0);
        const {result,separate}=await previewMail(request,count,notificationRules,
          ()=>version===previewVersion&&shell.open);
        if(request.extraHistoryIds.length&&!result.extraHistoryIds)throw Error('请先部署支持跨项目历史的 GAS');
        if(request.fullHistory&&!result.fullHistory)throw Error('请先部署支持全量通知的 GAS');
        if(version!==previewVersion||!shell.open)return;
        if(!result.html)throw Error('请更新 GAS 后再预览');
        previewMeta.textContent='主题  '+result.subject+' ｜ '+recipients.summary();
        frame.srcdoc=result.html;
        if(separate){
          previewMeta.textContent+=' ｜ 轻量预览，图片单独查看。发送时仍按原设置处理图片和图注。';
          for(const {kind,id,label,urls} of groups){
            const group=el('details');
            group.append(el('summary',label+' · 查看图片（'+urls.length+'）'));
            group.ontoggle=()=>{
              if(!group.open||group.children.length>1)return;
              const strip=el('div');
              strip.style.cssText='display:flex;overflow-x:auto;gap:6px;max-width:100%';
              urls.forEach((url,i)=>strip.append(imagePreview(url,label+' '+(i+1),{
                drawer:true,idle:true,fetchDrive:()=>ctx.fetchDrawerImage(kind,id,url)
              })));
              group.append(strip);
            };
            gallery.append(group);
          }
        }
      } catch(error) {
        if(version===previewVersion)previewMeta.textContent='预览失败，'+error.message;
      }
    }
    const editTab = button('编辑邮件', () => showPreview(false), 'header-tab-btn active');
    const previewTab = button('邮件效果预览', () => showPreview(true), 'header-tab-btn');
    const close = button('关闭', () => shell.close(), 'header-close-btn');
    nav.append(editTab, previewTab, close);
    header.append(heading, nav);
    const footer = el('footer', '', 'mail-footer');
    send.classList.add('btn', 'btn-send');
    footer.append(recipients.counts, send, status);
    form.classList.remove('view-stack');
    form.append(header, compose, preview, footer);
    form.addEventListener('invalid', () => showPreview(false), true);
    form.addEventListener('keydown', event => {
      if (!event.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    let pending;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (send.disabled || !form.reportValidity()) return;
      if(preparing){status.textContent='上次邮件读取中，请稍后核对再发送。';return;}
      const ids = recipients.ids;
      const toIds = ids('to');
      const ccIds = ids('cc');
      if (!toIds.length || toIds.length + ccIds.length > 50) {
        status.textContent = '请至少选择一位主送，每封邮件最多 50 位收件人。';
        return;
      }
      // Older GAS requires confirmShare. Never let it silently send a public link.
      const payload = {...draft(),toIds,ccIds,confirmStatic:true,trackConversation:tracked};
      if(reply){
        const emails=ids=>ids.map(id=>people.find(r=>r.DRI_ID===id).Email_or_Contact.trim());
        const to=emails(toIds),cc=emails(ccIds);
        payload.confirmRecipients=[to.join(','),cc.join(',')];
        if(quoteToggle.input.checked&&!payload.quotedMail){status.textContent='请填写历史摘录或取消引用。';return;}
        if(payload.quotedMail&&[...to,...cc].some(x=>![...prior.to,...prior.cc].includes(x.toLowerCase()))){
          status.textContent='本次有新增收件人，请取消历史正文引用，避免转发原件信息。';return;
        }
        const diff=recipientDiff(reply.first,to.map(x=>x.toLowerCase()),cc.map(x=>x.toLowerCase()));
        if(!confirm(['追加至 '+reply.subject,'主送：'+to.join(', '),'抄送：'+(cc.join(', ')||'无'),diff||'与原名单一致',payload.noteOnly?'追加留言':'包含本次勾选的内容',payload.quotedMail?'附上历史原文摘录 '+payload.quotedMail.length+' 字（含原有敏感信息，请确认已核对）':'不附历史邮件正文','确认发送？'].join('\n')))return;
      }
      if(payload.fullHistory){delete payload.confirmStatic;payload.confirmFullHistory=true;}
      if(payload.extraHistoryIds.length){
        delete payload.confirmStatic;
        delete payload.confirmFullHistory;
        payload.confirmExtraHistory=true;
      }
      const sensitiveFields=mailOptions.filter(([key,,,needsConfirmation])=>needsConfirmation&&payload[key]).map(([,label])=>label);
      sensitiveFields.push(...selectedExtra().map(e=>e.label));
      if(payload.fullHistory)sensitiveFields.unshift("全量通知 · "+history.length+" 条已发布历史动态");
      if(sensitiveFields.length&&!confirm('以下信息将发给全部主送和抄送人，确认发送？\n'+sensitiveFields.join('\n')))return;
      const signature = JSON.stringify(payload);
      if (pending?.signature !== signature) pending = { signature, id: crypto.randomUUID() };
      send.disabled = true;
      for(const e of extra)e.input.disabled=true;
      quoteToggle.input.disabled=excerpt.input.disabled=true;
      only.input.disabled=true;
      clearList.disabled=full.disabled=true;
      recipients.setDisabled(true);
      message.input.readOnly = subject.input.readOnly = true;
      for(const {input} of Object.values(checks))input.disabled=true;
      editTab.disabled=previewTab.disabled=true;
      status.textContent = '正在发送邮件…';
      try {
        const result = await sendMention(payload, pending.id);
        status.textContent = result.notificationStatus === 'sent'
          ? '已提交发送。' : '发送结果待核实，请先联系收件人确认。';
        if (result.notificationStatus === 'sent') recipients.remember();
        if(result.indexPending)status.textContent='已发出，会话索引未保存，请联系管理员关联原件，勿重发。';
      } catch (error) {
        if(tracked&&['NETWORK','TIMEOUT','BAD_JSON','HTTP'].includes(error.code)){
          status.textContent='发送结果待核实。请先检查已发送邮件及会话，勿重新发送。';
          return;
        }
        status.textContent = error.message==='请确认分享此条动态'?'请先更新并重新部署静态邮件版 GAS。邮件未发送。':error.message;
        send.disabled = false;
        for(const e of extra)e.input.disabled=false;
        clearList.disabled=full.disabled=false;
        recipients.setDisabled(false);
        quoteToggle.input.disabled=excerpt.input.disabled=false;
        only.input.disabled=false;
        message.input.readOnly=false;
        subject.input.readOnly=!!reply;
        for(const {input} of Object.values(checks))input.disabled=false;
        editTab.disabled=previewTab.disabled=false;
      }
    });
    if (ctx.member) form.prepend(el('p', '工作台代发 · 回复至 ' + ctx.member.email,'muted'));
    const shell = dialog('邮件通知', form, 'mail-modal');
    if (notificationRules&&!reply) {
      void notificationRules('resolveNotificationRule', {
        projectId: update.Project_ID, taskId: update.Task_ID || ''
      }).then(rule => {
        if (!shell.open) return;
        if (recipients.hasEdited()) {
          ruleStatus.textContent = '保留当前手动选择。';
          return;
        }
        const missing = recipients.prefill(rule) + (rule.ignoredIds?.length || 0);
        const label = { project: '已预填项目默认名单', task: '已预填任务专用名单', none: '未配置默认名单' };
        ruleStatus.textContent = label[rule.source] + (missing ? ' · 已跳过 ' + missing + ' 位不可用联系人' : '');
      }).catch(() => {
        if (shell.open) ruleStatus.textContent = '无法加载默认名单，可以手动选择收件人。';
      });
    } else ruleStatus.hidden = !reply;
  }
  function openImage(kind, row) {
    if(row?._sync&&row.Image_URL?.includes('data:'))return notify('图片正在上传，请同步后再编辑');
    const form = imageEditor(kind, row, async payload => {
      await submit('editImage', payload);
      shell.close();
    },current().fetchDrawerImage);
    const shell = dialog('编辑图片', form);
    shell.acceptImage = form.acceptImage;
  }
  async function removeLink(row) {
    if(row?._sync)return notify('请等资源同步后再删除关联');
    if (!window.confirm('移除此处关联「' + row.Resource_Name + '」？')) return;
    try { await submit('removeResourceLink', { ownerType: row.ownerType, relationId: row.relationId,
      baseLink:snapshot.data[row.ownerType+'_Resource_Relation'].find(r=>r.Relation_ID===row.relationId) }); }
    catch (error) { notify(error.message); }
  }
  async function archiveResource(row) {
    if(row?._sync)return notify('请等资源同步后再归档');
    if (source?.config?.profile) return notify('请联系管理员归档资源');
    const refs=['Project','Task','Update'].reduce((n,k)=>n+snapshot.data[k+'_Resource_Relation'].filter(r=>r.Resource_ID===row.Resource_ID).length,0);
    if (!window.confirm('归档「'+row.Resource_Name+'」将影响 '+refs+' 处关联。可在回收站恢复，源文件不会被删除。确认归档？')) return;
    try {
      await submit('archiveRecord', { table: 'Resource_Master', recordId: row.Resource_ID,
        expectedVersion: Number(row.Record_Version || 0) });
    } catch (error) { notify(error.message); }
  }
  function inlineUpdate(host, task) {
    const ctx = current();
    const editor = drawer;
    if(editor.cancelEdit&&!editor.cancelEdit(false))return;
    host=editor.body.querySelector('.inline-update');
    task = ctx.model.allTasks.get(task.Task_ID);
    if (!task) return notify('该任务已不可用');
    const form = captureForm(ctx, 'Update', { task, onSaved: () => {
      if(drawer!==editor)return;
      editor.cancelEdit=null;editor.layout(false);
      editor.dirty = false;
      host.replaceChildren();
      editor.shell.scrollTop=0;
      editor.shell.acceptImage = file => openCapture('Update', { task, defaultImage: file });
      render();
    } });
    const accept = editor.shell.acceptImage;
    editor.shell.acceptImage = file => { editor.dirty = true; return form.acceptImage(file); };
    compactUpdate(form);
    host.replaceChildren(form);
    beginEditor(editor,form,()=>{
      if(form.querySelector('[type=submit]').disabled)return false;
      if (editor.dirty && !window.confirm('放弃尚未保存的动态？')) return false;
      editor.cancelEdit=null;editor.layout(false);
      editor.dirty = false;
      editor.shell.acceptImage = accept;
      host.replaceChildren();
      render();return true;
    });
    form.querySelector('[name="Fact"]')?.focus();
  }
  function markSelectedTask(scroll = false) {
    for (const row of host.querySelectorAll('[data-record-task]')) {
      const selected = drawer?.shell.open && row.dataset.recordTask === drawer.id;
      row.classList.toggle('record-selected', Boolean(selected));
      if (selected && scroll) row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
  function recordsScroll(keepTaskAnchor = true) {
    const table = host.querySelector('.records-table-view .records-table');
    const anchors = new Map();
    const top = toolbar.getBoundingClientRect().bottom;
    if (keepTaskAnchor && table && table.getBoundingClientRect().top < top) {
      for (const row of table.querySelectorAll('[data-record-task]')) {
        const bounds = row.getBoundingClientRect();
        if (bounds.top >= window.innerHeight) break;
        if (bounds.bottom > top) anchors.set(row.dataset.recordTask, bounds.top);
      }
    }
    return { left: window.scrollX, top: window.scrollY, tableLeft: table?.scrollLeft ?? 0, anchors };
  }
  function restoreRecordsScroll(position) {
    const table = host.querySelector('.records-table-view .records-table');
    let top = position.top;
    if (table) {
      table.scrollLeft = position.tableLeft;
      if (position.anchors.size) {
        const rows = new Map(Array.from(table.querySelectorAll('[data-record-task]'), row => [row.dataset.recordTask, row]));
        for (const [id, previousTop] of position.anchors) {
          const row = rows.get(id);
          if (!row) continue;
          top = window.scrollY + row.getBoundingClientRect().top - previousTop;
          break;
        }
      }
    }
    window.scrollTo({ left: position.left, top, behavior: 'instant' });
  }
  function measureRecordsLayout() {
    const records = host.querySelector('.records-table-view');
    if (!records) return;
    // Measure the full-width layout, including freshly rendered rows, before applying split styles.
    const split = document.body.classList.contains('records-split-open');
    document.body.classList.remove('records-split-open');
    try {
      const height = node => node.getBoundingClientRect().height + 'px';
      const filterHeight = height(records.querySelector('.records-filters'));
      const toolbarHeight = height(toolbar);
      const rows = [...records.querySelectorAll('.records-table tr')];
      const heights = rows.map(height);
      workspace.style.setProperty('--records-filter-height', filterHeight);
      workspace.style.setProperty('--records-toolbar-height', toolbarHeight);
      rows.forEach((row, index) => row.style.setProperty('--records-row-height', heights[index]));
    } finally {
      document.body.classList.toggle('records-split-open', split);
    }
  }
  function preserveRecordsLayout(change, keepTaskAnchor = true) {
    if (!drawer?.shell.open || !document.body.classList.contains('records-split-open')) {
      const position = keepTaskAnchor && host.querySelector('.records-table-view') && recordsScroll();
      const left = host.querySelector('.records-table')?.scrollLeft;
      change();
      if (position) restoreRecordsScroll(position);
      else if (left) {
        const table = host.querySelector('.records-table');
        if (table) table.scrollLeft = left;
      }
      return;
    }
    const position = recordsScroll(keepTaskAnchor);
    change();
    if (host.querySelector('.records-table-view')) {
      measureRecordsLayout();
      restoreRecordsScroll(position);
    }
  }
  function drawerKey(ctx, task) {
    const { model } = ctx;
    const id = task.Task_ID;
    const history = model.updates.filter(u => u.Task_ID === id);
    return JSON.stringify([task, ctx.snapshot.activity?.guide?.proposals?.filter(c=>c.task===id),ctx.snapshot.activity?.inbox?.filter(e=>e.task===id),ctx.snapshot.activity?.guide?.plans?.find(p=>p.task===id),ctx.snapshot.activity?.guide?.pins.find(x=>x.task===id),ctx.snapshot.activity?.guide?.waits.find(x=>x.task===id),ctx.snapshot.activity?.events.filter(e=>e.task===id), ctx.snapshot.activity?.sent.filter(e=>e.task===id), ctx.snapshot.activity?.people, ctx.snapshot.taskRevisions[id], model.projectById.get(task.Project_ID),
      model.related('Task', id), history.map(u => [u, model.related('Update', u.Update_ID)]),
      ctx.snapshot.notificationReceipts?.filter(r => r.taskId === id)]);
  }

  function taskContext(id) {
    const ctx = current();
    const task = ctx.model.allTasks.get(id);
    if (task && scope && task.Project_ID !== scope) {
      // The DRI drawer can open a task outside the current project filter.
      ctx.model = dataModel(snapshot.data, task.Project_ID);
      ctx.scope = task.Project_ID;
    }
    return ctx;
  }

  function refreshDrawer() {
    const { shell, body, id } = drawer;
    const ctx = taskContext(id);
    const task = ctx.model.allTasks.get(id);
    if(drawer.editing){
      const old=drawer.editing;
      const row=ctx.model.updates.find(u=>u.Update_ID===old.Update_ID&&u.Task_ID===id);
      const warning=body.querySelector('.edit-conflict');
      if(warning){
        const changed=!task||!row||['Fact','Impact','Next_Step','Image_URL','Image_Description','Update_Type','Update_Date','Publish_Status','Boss_Attention'].some(k=>old[k]!==row[k]);
        warning.hidden=!changed;
        warning.textContent=!changed?'':!task||!row?'原记录已不可用，请复制正文后取消编辑。':'同事已更新这条动态。你的输入已保留，保存时会核对冲突字段。';
        if(!task||!row)body.querySelector('.update-editor [type=submit]').disabled=true;
      }
    }
    if (!task&&!drawer.dirty&&!drawer.editing) return shell.close();
    if (drawer.editing || body.querySelector('.inline-update form')) {
      // Keep unsaved input mounted while refreshing the independent stars.
      const rows = new Map(ctx.model.updates.filter(u => u.Task_ID === id).map(u => ['editUpdate:' + u.Update_ID, u]));
      rows.set('updateTask:' + id, task);
      for (const star of body.querySelectorAll('.attention-star')) star.refreshAttention(rows.get(star.dataset.attention));
      return;
    }
    const key = drawerKey(ctx, task);
    if (key === drawer.key) return;
    const top = shell.scrollTop;
    const left = shell.scrollLeft;
    const clip = shell.querySelector('.dialog-heading').getBoundingClientRect().bottom;
    const anchor = [...body.querySelectorAll('[data-update-id]')].find(e => e.getBoundingClientRect().bottom > clip);
    const offset = anchor?.getBoundingClientRect().top;
    const focusKey = document.activeElement?.dataset.attention;
    const next = taskDetails(ctx, task);
    next.querySelector('.drawer-task-more').open = body.querySelector('.drawer-task-more').open;
    shell.querySelector('.dialog-heading h2').replaceWith(el('h2',task.Task_Name));
    body.replaceWith(next);
    if (focusKey) [...next.querySelectorAll('.attention-star')].find(star =>
      star.dataset.attention === focusKey)?.focus({ preventScroll: true });
    drawer.body = next;
    observe(drawer,ctx);
    drawer.key = key;
    shell.acceptImage = file => openCapture('Update', { task, defaultImage: file });
    shell.scrollLeft = left;
    shell.scrollTop = top;
    if (top && anchor && offset < shell.getBoundingClientRect().bottom) {
      const match = [...next.querySelectorAll('[data-update-id]')].find(e => e.dataset.updateId === anchor.dataset.updateId);
      if (match) shell.scrollTop += match.getBoundingClientRect().top - offset;
    }
  }

  function openTask(id, compose = false, followSelection = false, hit, query) {
    const ctx = taskContext(id);
    const task = ctx.model.allTasks.get(id);
    if (!task) return notify('该任务已不可用');
    const split = route() === 'records' && window.matchMedia('(min-width: 1180px)').matches;
    const records = split && host.querySelector('.records-table-view');
    const scrollBeforeOpen = records && recordsScroll();
    const switching = drawer?.shell.open;
    if (switching) {
      if (drawer.dirty && !window.confirm('放弃未保存的动态？')) return;
      drawer.shell.close();
    }
    const body = taskDetails(ctx, task);
    function canClose() {
      return !drawer?.dirty || window.confirm('放弃尚未保存的动态？');
    }
    if (records && !document.body.classList.contains('records-split-open')) measureRecordsLayout();
    const drawerClass = split ? 'task-drawer records-drawer' : 'task-drawer';
    const shell = dialog(task.Task_Name, body, switching ? drawerClass + ' task-switch' : drawerClass,
      { modal: !split, parent: split ? workspace : document.body });
    const onBackdrop = event => {
      if (split) {
        return !document.querySelector('dialog:modal') &&
          !event.target.closest('dialog, .records-advanced-filters, button, a, input, select, textarea, label, summary, [contenteditable], [role="button"], [role="tab"]') &&
          event.clientX < shell.getBoundingClientRect().left;
      }
      const bounds = shell.getBoundingClientRect();
      return event.target === shell && (event.clientX < bounds.left || event.clientX >= bounds.right ||
        event.clientY < bounds.top || event.clientY >= bounds.bottom);
    };
    const pointerSurface = split ? document : shell;
    const pointerListeners = new AbortController();
    const pointerOptions = { signal: pointerListeners.signal };
    let startedOnBackdrop = false;
    pointerSurface.addEventListener('pointerdown', event => {
      startedOnBackdrop = shell.open && event.button === 0 && onBackdrop(event);
    }, pointerOptions);
    pointerSurface.addEventListener('pointercancel', () => { startedOnBackdrop = false; }, pointerOptions);
    pointerSurface.addEventListener('click', event => {
      if (shell.open && startedOnBackdrop && onBackdrop(event) &&
          (!split || !window.getSelection()?.toString()) && canClose()) shell.close();
      startedOnBackdrop = false;
    }, pointerOptions);
    drawer = { id, shell, body, key: drawerKey(ctx, task),layout:drawerLayout(shell,pointerListeners.signal) };
    const activeDrawer=drawer;
    shell.addEventListener('keydown',event=>{
      if(event.key!=='Escape'||event.isComposing||event.keyCode===229||event.defaultPrevented||!activeDrawer.cancelEdit)return;
      event.preventDefault();event.stopPropagation();activeDrawer.cancelEdit(false);
    });
    window.addEventListener('beforeunload',event=>{
      if(activeDrawer.dirty&&shell.open){event.preventDefault();event.returnValue='';}
    },pointerOptions);
    observe(drawer,ctx,!compose&&!hit);
    locate(body,hit,query);
    document.body.classList.toggle('records-split-open', split);
    currentView?.fit?.();
    markSelectedTask(!records);
    if (scrollBeforeOpen) restoreRecordsScroll(scrollBeforeOpen);
    if (records && followSelection) {
      const row = records.querySelector('.record-selected');
      if (row) {
        const bounds = row.getBoundingClientRect();
        const top = toolbar.getBoundingClientRect().bottom;
        const distance = bounds.top < top ? bounds.top - top : Math.max(0, bounds.bottom - window.innerHeight);
        if (distance) window.scrollBy({ top: distance, behavior: 'instant' });
      }
    }
    shell.addEventListener('close', () => {
      pointerListeners.abort();
      if (drawer?.shell !== shell) return;
      const position = split && route() === 'records' && host.querySelector('.records-table-view') && recordsScroll();
      drawer = undefined;
      document.body.classList.remove('records-split-open','drawer-hide-latest','drawer-resizing');
      document.body.style.removeProperty('--pm-drawer-width');
      for (const property of ['--records-filter-height', '--records-toolbar-height']) {
        workspace.style.removeProperty(property);
      }
      for (const row of host.querySelectorAll('.records-table tr')) row.style.removeProperty('--records-row-height');
      currentView?.fit?.();
      const more = host.querySelector('.records-more-filters[aria-expanded="true"]');
      more?.click();
      markSelectedTask();
      if (position) restoreRecordsScroll(position);
    });
    shell.addEventListener('cancel', event => { if (!canClose()) event.preventDefault(); });
    shell.addEventListener('click', event => {
      if (event.target.closest('.dialog-heading button') && !canClose()) event.stopImmediatePropagation();
    }, true);
    const markPastedImage = event => {
      if (event.target.closest('.inline-update') && [...(event.clipboardData?.files || [])].some(file => file.type.startsWith('image/'))) drawer.dirty = true;
    };
    shell.addEventListener('paste', markPastedImage, true);
    shell.addEventListener('drop', event => {
      if (event.target.closest('.inline-update') && event.dataTransfer?.files.length) drawer.dirty = true;
    }, true);
    shell.addEventListener('input', event => { if (event.target.closest('.inline-update')) drawer.dirty = true; });
    shell.addEventListener('change', event => { if (event.target.closest('.inline-update')) drawer.dirty = true; });
    shell.acceptImage = file => openCapture('Update', { task, defaultImage: file });
    if (compose && !ctx.readOnly) inlineUpdate(body.querySelector('.inline-update'), task);
  }
  function navTo(name) {
    if (route() === name) return;
    location.hash = name;
  }
  function render(force = false) {
    const active = route();
    if (drawer?.shell.open && drawer.shell.classList.contains('records-drawer')) {
      const showSplit = active === 'records';
      if (drawer.shell.hidden === showSplit) {
        drawer.shell.hidden = !showSplit;
        document.body.classList.toggle('records-split-open', showSplit);
        if (showSplit) window.dispatchEvent(new Event('resize'));
        else document.body.classList.remove('drawer-hide-latest');
      }
    }
    const isPage = Object.hasOwn(pages, active);
    document.getElementById('route-title').textContent = pages[active]?.[0] || '工作台概览';
    host.closest('main').classList.toggle('records-main', isPage && active !== 'capture');
    overview.hidden = isPage;
    host.hidden = !isPage;
    // These editors select the project inside the form. A second selector can discard edits.
    filters.hidden = !isPage || active === 'notifications' || active === 'capture';
    document.querySelectorAll('[data-route]').forEach(link => {
      if (link.dataset.route === active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (drawer?.shell.open && snapshot) refreshDrawer();
    if (!isPage) {
      currentView?.cleanup?.();
      currentView = undefined;
      signature = {};
      return;
    }
    if (!snapshot) {
      currentView?.cleanup?.();
      currentView = undefined;
      signature = {};
      host.replaceChildren(panel('', [el('p', '等待首次读取数据', 'muted')]));
      filters.hidden = true;
      return;
    }
    const model = dataModel(snapshot.data, scope);
    const options = [new Option('全部项目', ''), ...model.allProjects.map(row =>
      new Option(row.Project_Code + ' · ' + row.Project_Name, row.Project_ID))];
    if (!options.some(option => option.value === scope)) scope = '';
    const projectsKey = JSON.stringify(options.map(option => [option.value, option.text]));
    if (signature.projectsKey !== projectsKey || signature.active !== active || force) {
      project.replaceChildren(...options);
      project.value = scope;
      const pills = el('div', '', 'scope-pills');
      pills.setAttribute('aria-label', '项目筛选');
      for (const option of options) {
        const item = button(option.value ? model.projectById.get(option.value)?.Project_Code || option.text : '全部', () => {
          project.value = option.value;
          project.dispatchEvent(new Event('change'));
        });
        item.setAttribute('aria-pressed', String(option.value === scope));
        pills.append(item);
      }
      filters.querySelector('.scope-pills')?.remove();
      filters.dataset.segmented = String(options.length <= 6);
      if (options.length <= 6) filters.append(pills);
    }
    const day = today();
    const unchanged = signature.active === active && signature.scope === scope && signature.source === source;
    // Preserve the mounted rule editor while background sync replaces the snapshot.
    if (!force && unchanged &&
        ((signature.changes === source?.changes && signature.snapshot === snapshot && signature.day === day) || active === 'capture' || active === 'notifications')) {
      signature.snapshot = snapshot;
      signature.projectsKey = projectsKey;
      return;
    }
    if (!force && unchanged && active === 'records' && currentView.refresh(current())) {
      signature = { active, snapshot, scope, source, projectsKey, day, changes:source?.changes };
      return;
    }
    // A refreshed snapshot replaces the search field even when its query is unchanged.
    const searchSelector = active === 'dri' ? '.directory-search input' : '.records-task-search input';
    const search = unchanged && ['records', 'dri'].includes(active) && host.querySelector(searchSelector + ':focus');
    const matrixLeft = unchanged && active === 'dri' && host.querySelector('.directory-matrix')?.scrollLeft;
    const expanded = unchanged && active === 'records' && host.querySelector('.filters-expanded');
    const lanes = unchanged && active === 'records' && host.querySelector('.other-lanes[open]');
    const selection = search && [search.selectionStart, search.selectionEnd, search.selectionDirection];
    currentView?.cleanup?.();
    currentView = pages[active][1](current());
    signature = { active, snapshot, scope, source, projectsKey, day, changes:source?.changes };
    preserveRecordsLayout(() => host.replaceChildren(currentView.content));
    markSelectedTask();
    currentView.fit?.();
    if (expanded) host.querySelector('.records-more-filters')?.click();
    if (lanes) host.querySelector('.other-lanes')?.setAttribute('open', '');
    if (matrixLeft && host.querySelector('.directory-matrix')) host.querySelector('.directory-matrix').scrollLeft = matrixLeft;
    if (selection) {
      const nextSearch = host.querySelector(searchSelector);
      nextSearch.focus({ preventScroll: true });
      nextSearch.setSelectionRange(...selection);
    }
  }
  function openCommands() {
    if (source?.config?.profile?.role==='Viewer') return;
    const commands = Object.entries(pages).map(([key, [label]]) => ({ label, run: () => navTo(key) }));
    if (snapshot) {
      for (const [kind, label] of Object.entries(captureTitles)) commands.push({ label, run: () => openCapture(kind) });
      for (const task of current().model.tasks) commands.push({ label: '任务 · ' + task.Task_Name, run: () => openTask(task.Task_ID) });
    }
    commandPalette(commands);
  }
  function acceptGlobal(file) {
    if (!snapshot) return notify('数据尚未就绪');
    const opened = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (opened) {
      if (opened.acceptImage) opened.acceptImage(file);
      return;
    }
    if (route() === 'capture' && currentView?.takeImage) currentView.takeImage(file);
    else openCapture('Update', { defaultImage: file });
  }
  document.addEventListener('keydown', event => {
    if (!event.defaultPrevented && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey &&
        drawer?.shell.open && route() === 'records' && ['ArrowUp', 'ArrowDown'].includes(event.key) &&
        !event.target.closest?.('input, select, textarea, [contenteditable], [role="combobox"]') &&
        [...document.querySelectorAll('dialog[open]')].at(-1) === drawer.shell) {
      const ids = [...host.querySelectorAll('[data-record-task]')].map(row => row.dataset.recordTask);
      const position = ids.indexOf(drawer.id);
      if (position >= 0 && ids.length > 1) {
        event.preventDefault();
        openTask(ids[(position + (event.key === 'ArrowDown' ? 1 : -1) + ids.length) % ids.length], false, true);
        return;
      }
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (!document.querySelector('dialog[open]')) openCommands();
    }
  });
  document.addEventListener('paste', event => {
    const image = [...(event.clipboardData?.files || [])].filter(file => file.type.startsWith('image/'));
    if (image.length) { event.preventDefault(); acceptGlobal(image); }
  });
  document.addEventListener('dragover', event => {
    if ([...(event.dataTransfer?.types || [])].includes('Files')) event.preventDefault();
  });
  document.addEventListener('drop', event => {
    const files = [...(event.dataTransfer?.files || [])];
    if (files.length) event.preventDefault();
    const image = files.filter(file => file.type.startsWith('image/'));
    if (image.length) acceptGlobal(image);
  });
  window.addEventListener('hashchange', () => render());
  project.addEventListener('change', () => { scope = project.value; render(true); });
  document.getElementById('commands').addEventListener('click', openCommands);
  return {
    openTask,
    openReference(id,update){
      const ctx=taskContext(id),task=ctx.model.allTasks.get(id);
      if(!task)return notify('引用不可用');
      const body=taskDetails({...ctx,readOnly:true},task);
      const shell=dialog(task.Task_Name,body,'task-drawer');
      shell.querySelector('.dialog-heading button').textContent='← 返回';
      if(update){
        const entry=[...body.querySelectorAll('[data-update-id]')].find(n=>n.dataset.updateId===update);
        if(entry)entry.style.outline='2px solid #d5a532';
        locate(body,{update},'');
      }
    },
    refreshAttention() {
      if (!drawer?.shell.open || source.reconciling) return;
      for (const star of drawer.body.querySelectorAll('.attention-star')) star.refreshAttention();
    },
    openProjectRecords(projectId) {
      scope = projectId;
      if (route() === 'records') render(true);
      else navTo('records');
    },
    render(value, connection, kind) {
      if (source !== connection) {
        scope = '';
        for (const key of Object.keys(state)) delete state[key];
        for (const shell of document.querySelectorAll('dialog[open]')) {
          if (!['settings', 'project-dialog'].includes(shell.id)) shell.close();
        }
      }
      snapshot = value;
      source = connection;
      mode = kind;
      render();
    }
  };
}

