import {trackChanges} from './recent.js';
import { renderIdentity } from './avatars.js';
import { memberMode, memberLogin, reloadMember, exitMember, teamManager } from './team.js?v=faces1';
import {queueContext,renderChanges,targetOf} from './queueReview.js';
import { showHelp } from './guide.js';
import { projectView,mergeDelta } from './liveView.js';
import { today } from './model.js';
import { renderOverview } from './views/overviewView.js';

import { createApi } from './api.js';
import { installItems, syncItems } from './items.js';
import { enableImageCache } from './attachments.js';
import { connectionConfig, connectionKey, googleId, loadConfig, saveConfig } from './config.js';
import { mockSnapshot, applyMockWrite } from './mock.js';
import { isArchived } from './schema.js';
import { byQueueOrder, createQueue, enqueue, openStore } from './store.js';
import { createWorkspace } from './workspace.js?v=activity1';

document.getElementById('guide-help').onclick=showHelp;
const toolbarToggle = document.getElementById('toolbar-toggle');
if (toolbarToggle) {
  const closeActions = () => toolbarToggle.setAttribute('aria-expanded', 'false');
  toolbarToggle.addEventListener('click', () => {
    toolbarToggle.setAttribute('aria-expanded', String(toolbarToggle.getAttribute('aria-expanded') !== 'true'));
  });
  document.addEventListener('click', event => {
    if (!toolbarToggle.contains(event.target)) closeActions();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && toolbarToggle.getAttribute('aria-expanded') === 'true') {
      closeActions();
      toolbarToggle.focus();
    }
  });
}

const byId = id => document.getElementById(id);
const settings = byId('settings');
const settingsForm = byId('settings-form');
const projectDialog = byId('project-dialog');
const projectForm = byId('project-form');
const standalonePreview = globalThis.PM_STANDALONE_PREVIEW === true;
let memberConfig;
if (memberMode) {
  byId('mode').dataset.kind = 'busy';
  byId('mode').textContent = '团队登录';
  try { memberConfig = await memberLogin(); }
  catch (err) { byId('startup-help').hidden=false; byId('startup-help').textContent=err.message+'，请刷新重试'; throw err; }
  document.body.dataset.team = memberConfig.profile.role;
  if (memberConfig.profile.project !== '*') document.body.dataset.scoped = 'true';
  window.addEventListener('pageshow', e=>{ if(e.persisted) location.reload(); });
  setTimeout(exitMember, Math.max(1, memberConfig.until-Date.now()));
}
if (!standalonePreview && !memberMode) enableImageCache();
let demoSnapshot = mockSnapshot();
const storeReady = Promise.resolve().then(() => openStore()).catch(() => null);
const actionNames = {
  registerProject: '登记项目', createTask: '新建任务', updateTask: '更新任务',
  createUpdate: '追加动态', editUpdate: '编辑动态', attachResource: '挂接资源', archiveRecord: '归档', saveResource: '保存资源', removeResourceLink: '删除关联', editImage: '编辑图片'
};
const taskReviewFields = {
  Task_Name: '任务名称', Category: '分类', DRI: '负责人', Collaborators: '协作者',
  Start_Date: '开始日期', Due_Date: '截止日期', Task_Type: '类型', Priority: '优先级',
  Status: '状态', Progress: '进度', Sort_Order: '排序', Boss_Attention: 'BOSS 持续关注',
  Status_After_Update: '更新后状态', Progress_After_Update: '更新后进度'
};
let session;
let settingsStep = 1;
let activityTimer;

function node(tag, value, className = '') {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

function showMessage(id, text = '') {
  const element = byId(id);
  element.textContent = text;
  element.hidden = !text;
}

function notify(message) {
  showMessage('activity', message);
  clearTimeout(activityTimer);
  activityTimer = setTimeout(() => showMessage('activity'), 4500);
}

function localTime(timestamp) {
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(timestamp));
}

function isConflict(record) {
  return record.errorCode === 'VERSION_CONFLICT' ||
    (!record.errorCode && record.error === '记录有改动，请刷新并核对后再试');
}

function renderSync(current) {
  if (current.config) workspace.refreshAttention();
  const mode = byId('mode');
  const pending = current.records;
  const problems = [];
  if (!navigator.onLine) problems.push('离线');
  else if (current.error) problems.push(current.live ? '缓存失败' : '同步失败');
  if (current.queueError || (current.queueChecked && !current.queue)) problems.push('本机存储不可用');
  if (pending.some(isConflict)) problems.push('版本冲突，请核对');
  if (pending.some(r => !isConflict(r) && r.state === 'blocked')) problems.push('提交失败');
  else if(navigator.onLine&&pending.some(r=>r.state==='pending'&&r.error))problems.push('等待重试');
  const waiting = pending.some(r=>r.state!=='blocked') ? (navigator.onLine?'同步中 · ':'本机待提交 · ') + pending.filter(r=>r.state!=='blocked').length : '';
  const detail = [current.live && navigator.onLine ? '已连接 GAS' : 'GAS 连接待确认',
    current.savedAt && '数据时间 ' + localTime(current.savedAt),
    current.error, ...new Set(pending.map(r => r.error).filter(Boolean)),
    current.queueChecked && !current.queue && '无法保存任务和动态。请允许本站使用浏览器存储，复制未提交的文字后再刷新。',
    waiting && '请查看同步队列'].filter(Boolean);
  let kind, label;
  if (!current.config) {
    kind = 'mock';
    label = '本地演示模式';
  } else if (problems.length || waiting) {
    kind = problems.length ? 'error' : 'pending';
    label = [...problems, waiting].filter(Boolean).join(' · ');
  } else if (current.refreshing || !current.live || !current.queue || current.reconciling || current.saving || current.guideEdits.length) {
    kind = 'busy';
    label = '同步中';
  } else {
    kind = 'live';
    label = '已同步';
  }
  mode.dataset.kind = kind;
  if (mode.textContent !== label) mode.textContent = label;
  byId('sync-state').textContent = current.config ? [label, ...detail].join('\n') : '演示数据仅保留在当前页面。';
}

function visibleSnapshot(s){
  const memo=s.projection;
  if(memo&&memo.base===s.snapshot&&memo.queue===s.records&&memo.guide===s.guideEdits)return memo.value;
  const value=projectView(s.snapshot,[...s.records,...s.guideEdits]);
  s.projection={base:s.snapshot,queue:s.records,guide:s.guideEdits,value};
  return value;
}
async function cacheConfirmed(s,value){
  if(session!==s)return;
  if(s.live&&s.changesData!==value.data){
    s.changesData=value.data;
    s.changes=trackChanges(s.draftReady,value).catch(()=>{s.changesData=null;return null});
  }
  try{
    if(memberMode){
      if(value.scope)sessionStorage.setItem('pm.confirmed',JSON.stringify({scope:value.scope,until:s.config.until,value,savedAt:s.savedAt}));
    }else if(s.store&&s.key)await s.store.saveSnapshot(s.key,value);
  }catch{
    if(!memberMode)s.error='已读取数据，本地缓存保存失败';
  }
}

function render() {
  const current = session;
  const mock = !current.config;
  renderIdentity(current);
  byId('startup-help').hidden = true;
  byId('commands').disabled = false;
  byId('open-settings').hidden = standalonePreview;
  if (memberConfig) {
    byId('open-settings').textContent = memberConfig.profile.name + ' · 退出';
    byId('open-settings').title = memberConfig.profile.email + ' · ' + memberConfig.profile.role;
  }
  byId('open-settings').disabled = standalonePreview;
  renderSync(current);
  byId('refresh').disabled = mock || Boolean(current.refreshing) || !current.api;
  byId('open-project').disabled = !mock && !current.queue;
  byId('sync-now').disabled = !current.queue || !current.records.length;

  const day = today();
  const view=visibleSnapshot(current);
  const changed = lastSession !== current || lastSnapshot !== view || lastDay !== day;
  if (changed) {
    if (lastSession !== current || lastSnapshot?.data !== view?.data || lastDay !== day) {
      renderDashboard({snapshot:view});
    }
    workspace.render(view, current, mock ? 'mock' : 'gas');
    lastSession = current;
    lastSnapshot = view;
    lastDay = day;
  }
  showMessage('snapshot-info', mock ? '演示数据仅保留在当前页面。' :
    current.savedAt ? '数据更新时间 ' + localTime(current.savedAt) : '等待首次读取数据。');
  const backlog = current.records.length;
  const queueKey = JSON.stringify([Boolean(current.store), current.records.map(r =>
    [r.id, r.state, r.attempts, r.errorCode, r.error, r.retryAt > Date.now()])]);
  if (current.queueKey === queueKey) return;
  current.queueKey = queueKey;
  const blocked = current.records.filter(record => record.state === 'blocked').length;
  byId('queue').hidden = !backlog;
  byId('queue').dataset.alert = String(Boolean(blocked));
  if (!backlog) byId('queue').open = false;
  byId('queue-title').textContent = '同步队列 · ' + backlog + ' 笔待处理' + (blocked ? ' · ' + blocked + ' 笔需核对' : '');
  showMessage('queue-info', mock ? '连接 GAS 后可使用离线写入队列。' :
    !current.store ? '浏览器本地存储不可用，当前仅支持读取。' :
    current.records.length ? '待处理 ' + current.records.length + ' 笔' : '没有待处理的写入。');
  byId('queue-items').replaceChildren(...current.records.map(record => {
    const item = document.createElement('li');
    const subject = record.context?.title || targetOf(record,current.snapshot?.data).title;
    const status = record.state === 'blocked' ? '需要处理' : record.retryAt > Date.now() ? '等待重试' : '待同步';
    item.append(node('span', [actionNames[record.action], subject, status, record.error].filter(Boolean).join(' · ')));
    const review = node('button', isConflict(record)?'对比修改':'查看详情');
    review.type = 'button';
    review.onclick = () => void reviewQueueRecord(current, record);
    item.append(review);
    if (record.state === 'blocked') {
      const discard = node('button', '清除本地记录');
      discard.type = 'button';
      discard.onclick = async () => {
        if (session !== current || !window.confirm('清除此条本地记录？已提交到 Google Sheets 的内容会保留。')) return;
        try {
          if (!await current.queue.discard(record)) throw new Error('队列记录已变化');
          await readQueue(current);
          await flush(current);
        } catch {
          notify('无法清除本地记录');
        }
      };
      item.append(discard);
    }
    return item;
  }));
}

let lastSession, lastSnapshot, lastDay;
function renderDashboard(current) {
  const data = current.snapshot?.data;
  const overview = renderOverview(data, {
    openProject: projectId => workspace.openProjectRecords(projectId),
    openTask: taskId => workspace.openTask(taskId),
    state: current.overviewState ||= {}
  });
  byId('overview-flight-deck').replaceChildren(...(overview.deck ? [overview.deck] : []));
  byId('metrics').replaceChildren(...overview.metrics);
  byId('projects').replaceChildren(...overview.projects);
  byId('projects').dataset.count = overview.projects.length;
  const phases = byId('overview-phases');
  phases.replaceChildren(...Object.entries(overview.phases || {}).map(([phase, count]) =>
    node('span', phase + ' · ' + count + ' 个', 'badge')));
  phases.hidden = !phases.childElementCount;
  const activeTaskCount = byId('nav-active-tasks');
  const unread = new Set(current.snapshot?.activity?.events.map(e=>e.task)).size;
  activeTaskCount.textContent = unread ? unread+' 未读' : overview.active;
  activeTaskCount.hidden = !data;
  showMessage('projects-empty', overview.projects.length ? '' : data ? '暂无在册项目。' : '等待读取项目数据。');
}

async function reviewQueueRecord(current, record) {
  const { payload, action } = record;
  const conflict = isConflict(record);
  const eligible = record.state === 'blocked' && conflict && payload.Task_ID &&
    ['updateTask', 'createUpdate','editUpdate'].includes(action);
  const dialog = node('dialog', '', 'queue-review');
  const form = node('form', '', 'view-stack');
  const panel=node('div','','change-list');
  form.append(node('h2', (conflict?'冲突对比':'提交详情')+' · '+(actionNames[action]||action)),node('p',record.error||''),panel);
  renderChanges(panel,record,current.snapshot);
  const preview = { ...payload };
  if (preview.imageBase64) preview.imageBase64 = '已保留待上传的图片';
  const raw=node('details','');
  raw.append(node('summary','技术明细（JSON）'),node('pre', JSON.stringify(preview, null, 2), 'queue-payload'));
  form.append(raw);
  const download = node('button', '备份 JSON');
  download.type = 'button';
  download.onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }));
    const link = node('a', '');
    link.href = url;
    link.download = 'queue-' + record.id + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const close = node('button', '关闭');
  close.type = 'button';
  close.onclick = () => dialog.close();
  const buttons = node('div', '', 'actions');
  buttons.append(download, close);
  const controls = node('div', '', 'view-stack');
  form.append(controls, buttons);
  form.addEventListener('submit', event => event.preventDefault());
  dialog.append(form);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  if (!conflict||!navigator.onLine||!current.api) return;
  const note = node('p', '正在读取 Sheet 当前值…');
  form.insertBefore(note,panel);
  try {
    const target=targetOf(record,current.snapshot?.data);
    const fresh = await current.api.bootstrap({review:{task:target.tid||'',update:target.uid||''}});
    if (!dialog.open || session !== current) return;
    const slots=renderChanges(panel,record,fresh,true);
    if(!eligible){note.textContent='请核对以上差异，返回对应页面重新编辑。';return;}
    const editing=action==='editUpdate';
    const task = editing ? fresh.data.Update_Log.find(u=>u.Update_ID===payload.Update_ID&&u.Task_ID===payload.Task_ID&&u.Publish_Status!=='Archived') : fresh.data.Task_Master.find(item => item.Task_ID === payload.Task_ID && !isArchived(item));
    if (!task || (action === 'createUpdate' && task.Project_ID !== payload.Project_ID) ||
        (payload.baseTask && task.Project_ID !== payload.baseTask.Project_ID)) {
      note.textContent = '任务已归档、删除或转移项目。请核对上方本地内容和任务归属。';
      return;
    }
    note.textContent = '勾选要采用的本地值，其余字段保留团队当前值。'+(action==='createUpdate'?'新增动态正文将一并提交。':'');
    const reviewFields=editing?{Update_Date:'日期',Update_Type:'动态类型',Publish_Status:'发布范围',Fact:'客观事实',Impact:'影响评估',Next_Step:'下一步行动',Boss_Attention:'BOSS 关注'}:taskReviewFields;
    const choices = Object.entries(reviewFields).flatMap(([key, label]) => {
      const isUpdateField = key.endsWith('_After_Update');
      if ((action === 'createUpdate') !== isUpdateField || !Object.hasOwn(payload, key)) return [];
      const taskKey = key.replace('_After_Update', '');
      const currentValue = task[taskKey] ?? '';
      if (payload[key] === currentValue) return [];
      const checkbox = node('input', '');
      checkbox.type = 'checkbox';
      const slot=slots.get(key);
      if(!slot)return [];
      const row = node('label', '');
      checkbox.setAttribute('aria-label','采用我的'+label);
      row.append(checkbox,node('span','采用我的修改'));
      slot.append(row);
      return [{ key, checkbox }];
    });
    const mediaKeys = ['attachedResource', 'imageBase64', 'Image_URL', 'Image_Description'];
    const media = node('input', '');
    media.type = 'checkbox';
    if (action === 'updateTask' && mediaKeys.some(key => Object.hasOwn(payload, key))) {
      const row = node('label', '', 'queue-review-field');
      row.append(media, node('span', '一并提交本地图片或关联资源'));
      controls.append(row);
    }
    const retry = node('button', '按勾选结果提交', 'primary');
    retry.type = 'button';
    retry.onclick = async () => {
      const selected = choices.filter(({ checkbox }) => checkbox.checked).map(({ key }) => key);
      const next = { ...payload, expectedVersion: Number(task.Record_Version || 0),
        expectedRevision: fresh.taskRevisions[task.Task_ID] };
      if(editing) {
        delete next.expectedVersion;
        delete next.expectedRevision;
        next.baseUpdate=Object.fromEntries(selected.map(k=>[k,task[k]??'']));
      }else{
        next.baseTask=Object.fromEntries(['Project_ID','Completion_Date',...Object.keys(taskReviewFields)].map(k=>[k,task[k]??'']));
      }
      for (const key of Object.keys(reviewFields)) {
        if (action === 'createUpdate' && key === 'Boss_Attention') continue;
        if (!selected.includes(key)) delete next[key];
      }
      if (action === 'updateTask' && !media.checked) mediaKeys.forEach(key => delete next[key]);
      if ((action === 'updateTask'||editing) && !selected.length && !media.checked) {
        note.textContent = '请勾选要提交的内容。若全部保留 Sheet 当前值，可关闭后清除这条本地记录。';
        return;
      }
      retry.disabled = true;
      try {
        if (!await current.queue.resolve(record, next)) throw new Error('这条队列记录已变化，请重新打开核对');
        dialog.close();
        await readQueue(current);
        await flush(current);
      } catch (error) {
        note.textContent = error.message;
        retry.disabled = false;
      }
    };
    if(choices.length||media.isConnected||action==='createUpdate')buttons.prepend(retry);
    else note.textContent='当前没有需要覆盖的字段，核对后可清除本地记录。';
  } catch {
    if (dialog.open) note.textContent = '暂时无法读取 Sheet 当前值，本地记录已保留。';
  }
}

async function submitAction(action, payload, draft) {
  const current = session;
  if(draft && draft.connection!==(current.config?current.key:'mock'))throw Error('连接已切换，请重新打开任务');
  if(payload?.Resource_ID?.startsWith('local-')||payload?.relationId?.startsWith('local-')||payload?.recordId?.startsWith('local-'))throw Error('请等资源同步后再编辑');
  if (memberConfig?.profile.role === 'Viewer') throw Error('当前账号仅可查看');
  if (action === 'createUpdate' && payload.baseTask) payload.keepTextOnConflict = true;
  if (!current.config) {
    const next = structuredClone(demoSnapshot);
    applyMockWrite(next, action, payload);
    if(draft)await (await storeReady).writeDraft(draft,null);
    demoSnapshot = next;
    current.snapshot = next;
    render();
    notify('已保存到演示数据');
    return;
  }
  if (!current.queue) throw new Error('未保存。请允许本站使用浏览器存储，复制未提交的文字后再刷新。');
  current.saving = (current.saving || 0) + 1;
  renderSync(current);
  try {
    await enqueue(current.store, current.key, action, payload,crypto.randomUUID(),queueContext(action,payload,current),draft);
    if (session !== current) return;
    if(!navigator.onLine)notify('已保存在本机，联网后同步');
    try { await readQueue(current); }
    catch { notify('已保存本地请求，暂时无法刷新队列'); }
    finally { void flush(current); }
  } finally {
    current.saving--;
    if (session === current) renderSync(current);
  }
}

async function readQueue(current) {
  if (!current.store || !current.key) return;
  const sequence=current.queueRead=(current.queueRead||0)+1;
  let records;
  try {
    records = (await current.store.requests(current.key)).sort(byQueueOrder);
  } catch (error) {
    current.queueError = true;
    if (session === current) renderSync(current);
    throw error;
  }
  if(sequence!==current.queueRead)return;
  const recovered = current.queueError;
  current.queueError = false;
  const changed = records.length !== current.records.length ||
    records.some((record, index) => record.id !== current.records[index].id ||
      record.attempts !== current.records[index].attempts || record.state !== current.records[index].state);
  if(changed)current.records = records;
  if (changed && session === current) render();
  else if (recovered && session === current) renderSync(current);
}

async function refresh(current = session) {
  if (!current.api || current.refreshing || session !== current) return current.refreshing;
  current.refreshing = (async () => {
    try {
      const snapshot = await current.api.bootstrap();
      if(current!==session)return;
      if(memberMode&&current.snapshot?.scope&&snapshot.scope&&current.snapshot.scope!==snapshot.scope){reloadMember();return;}
      // Bootstrap contains business tables, optimistic concurrency tokens and mail receipts.
      // Reuse unchanged tables even when a mail receipt or revision has changed.
      const previous = current.snapshot;
      if (previous && JSON.stringify(previous.data) === JSON.stringify(snapshot.data)) {
        snapshot.data = previous.data;
      }
      if (!previous || previous.syncVersion!==snapshot.syncVersion || previous.scope!==snapshot.scope || JSON.stringify(previous.activity)!==JSON.stringify(snapshot.activity) || previous.data !== snapshot.data || previous.teamEnabled !== snapshot.teamEnabled || previous.taskBossAttention !== snapshot.taskBossAttention || previous.workbenchStorage !== snapshot.workbenchStorage ||
          JSON.stringify(previous.taskRevisions) !== JSON.stringify(snapshot.taskRevisions) ||
          JSON.stringify(previous.notificationReceipts) !== JSON.stringify(snapshot.notificationReceipts)) {
        current.snapshot = snapshot;
      }
      current.seenVersion=snapshot.syncVersion??current.seenVersion;
      current.lastFull=Date.now();current.checkExtras=false;
      current.savedAt = new Date().toISOString();
      current.live = true;
      if(session===current)void syncItems(current);
      current.error = '';
      await cacheConfirmed(current,snapshot);
    } catch (error) {
      current.live = false;
      current.error = error.message;
    } finally {
      current.refreshing = null;
      if (session === current) render();
    }
  })();
  render();
  return current.refreshing;
}

async function flush(current = session) {
  if(!current.queue||current!==session)return;
  if(current.draining){current.again=true;return current.draining;}
  current.draining=(async()=>{
    try{
      do{
        current.again=false;
        const completed=await current.queue.flush();
        if(current!==session)return;
        const hadReceipts=completed||current.acks.length;
        if(hadReceipts){
          current.reconciling=true;
          await current.refreshing;
          if(current!==session)return;
          // Delayed refreshes finish before a receipt is applied, never afterwards.
          let next=current.snapshot;
          let full=!next||!current.live;
          for(const [record,result] of current.acks){
            if(full)break;
            const delta=result?.delta;
            if(!delta||delta.before!==next.syncVersion){full=true;break;}
            const merged=mergeDelta(next,record,result);
            if(!merged){full=true;break;}
            next={...merged,syncVersion:delta.version};
            // Activity and plan metadata are stored outside the business rows.
            if(record.payload.Due_Date!==undefined||record.action==='createTask'||
              record.payload.Publish_Status==='Draft'||record.payload.Update_Type==='Decision'||record.action==='editUpdate'&&record.payload.Update_Type||
              ['Status','Progress','Progress_After_Update','Status_After_Update'].some(k=>record.payload[k]!==undefined&&record.payload[k]!==''))current.checkExtras=true;
          }
          if(full){
            await refresh(current);
            if(!current.live)return;
          }else{
            current.snapshot=next;
            current.seenVersion=next.syncVersion;
            current.savedAt=new Date().toISOString();
            await cacheConfirmed(current,next);
          }
          current.acks.length=0;
        }
        const previous=current.records;
        await readQueue(current);
        if(!hadReceipts&&!current.records.length&&previous.some(r=>r.state==='pending')&&navigator.onLine)await refresh(current);
        if(!hadReceipts&&current.records.some(r=>r.state==='blocked'&&!previous.some(p=>p.id===r.id&&p.state==='blocked')))await refresh(current);
        current.reconciling=false;
        if(session===current)renderSync(current);
      }while(current.again&&session===current);
    }catch{
      current.queueError=true;
      if(session===current)notify('同步暂不可用，记录保留在本机，刷新后可重试');
    }finally{
      current.draining=null;current.reconciling=false;
      if(session===current)renderSync(current);
    }
  })();
  return current.draining;
}

async function activate(config) {
  const current = { config, acks:[], guideEdits:[], snapshot: config ? null : demoSnapshot, records: [], error: '', live: false };
  current.draftReady=Promise.all([config?connectionKey(memberMode ? {...config,token:config.profile.id+(config.profile.accessRevision?'@'+config.profile.accessRevision:'')} : config):'mock',storeReady]);
  if(memberMode&&config?.verifiedScope){
    try{
      const cached=JSON.parse(sessionStorage.getItem('pm.confirmed'));
      if(cached?.scope===config.verifiedScope&&cached.until===config.until&&config.until>Date.now()){
        current.snapshot=cached.value;current.savedAt=cached.savedAt;
      }else sessionStorage.removeItem('pm.confirmed');
    }catch{}
  }
  session = current;
  syncItems(current);
  if (projectDialog.open) projectDialog.close();
  render();
  if (!config) return;
  current.api = createApi(config);
  if (memberMode) {
    const api = current.api;
    const checked = async (...args)=>{
      try { return await api.call(...args); }
      catch(e){ if(e.code==='PROFILE_CHANGED')reloadMember();else if(e.code==='UNAUTHORIZED') exitMember(); throw e; }
    };
    current.api = {member:true,call:checked,bootstrap:async options=>{
      try{return await api.bootstrap(options);}
      catch(e){if(e.code==='PROFILE_CHANGED')reloadMember();else if(e.code==='UNAUTHORIZED') exitMember();throw e;}
    }};
  }
  // Let a slow or blocked browser database coexist with live reads.
  const refreshWhileOpening = setTimeout(() => { void refresh(current); }, 600);
  try {
    [current.key, current.store] = await current.draftReady;
    if (session !== current) return;
    if (current.store) {
      const cached = !memberMode && await current.store.snapshot(current.key);
      if (cached && !current.snapshot) {
        current.snapshot = cached.value;
        current.savedAt = cached.savedAt;
      } else if (!memberMode && current.live) {
        await current.store.saveSnapshot(current.key, current.snapshot);
      }
      await readQueue(current);
      current.queue = createQueue({ store: current.store, connection: current.key, api: current.api,
        onCommit:(record,result)=>current.acks.push([record,result]),
        active: () => session === current && navigator.onLine });
    }
  } catch {
    current.store = null;
  } finally {
    clearTimeout(refreshWhileOpening);
    current.queueChecked = true;
  }
  if (session !== current) return;
  render();
  if (!current.live) void refresh(current);
  void flush(current);
}

function setSettingsStep(step) {
  settingsStep = step;
  for (const [id, visible] of [['settings-target', step === 1], ['settings-endpoint', step === 2]]) {
    const panel = byId(id);
    panel.hidden = !visible;
    for (const input of panel.querySelectorAll('input')) input.disabled = !visible;
  }
  byId('previous-step').hidden = step === 1;
  byId('settings-submit').textContent = step === 1 ? '下一步' : '保存并连接';
  showMessage('settings-error');
}

byId('open-settings').onclick = () => {
  if (memberMode) {
    if (session.records.length && !confirm('仍有待同步记录，请使用同一密钥重新登录继续处理。确认退出？')) return;
    void session.api.call('teamLogout').catch(()=>{}).finally(exitMember);
    byId('open-settings').disabled=true;
    return;
  }
  byId('admin-console').hidden=!session.live||!session.snapshot?.teamEnabled;
  byId('team-manage').hidden = !session.live || !session.snapshot?.teamEnabled;
  settingsForm.reset();
  for (const [field, value] of Object.entries(session.config || {})) settingsForm.elements.namedItem(field).value = value;
  setSettingsStep(1);
  settings.showModal();
};
byId('previous-step').onclick = () => {
  setSettingsStep(1);
  byId('spreadsheet-id').focus();
};
byId('use-mock').onclick = () => {
  try {
    saveConfig(null);
    settings.close();
    void activate(null);
  } catch {
    showMessage('settings-error', '浏览器无法清除本地连接配置');
  }
};
settingsForm.onsubmit = event => {
  event.preventDefault();
  const field = name => settingsForm.elements.namedItem(name).value;
  try {
    if (settingsStep === 1) {
      googleId(field('spreadsheetId'), 'sheet');
      googleId(field('driveRootId'), 'drive');
      setSettingsStep(2);
      byId('gas-url').focus();
      return;
    }
    const config = connectionConfig(Object.fromEntries(
      ['spreadsheetId', 'driveRootId', 'url', 'token'].map(name => [name, field(name)])));
    saveConfig(config);
    settings.close();
    void activate(config);
  } catch (error) {
    showMessage('settings-error', error.message);
  }
};

byId('open-project').onclick = () => {
  projectForm.reset();
  showMessage('project-error');
  projectDialog.showModal();
};
projectForm.onsubmit = async event => {
  event.preventDefault();
  const current = session;
  const submit = projectForm.querySelector('[type=submit]');
  if (submit.disabled) return;
  submit.disabled = true;
  try {
    const payload = Object.fromEntries(new FormData(projectForm));
    payload.Project_Code = payload.Project_Code.trim();
    payload.Project_Name = payload.Project_Name.trim();
    if (!payload.Project_Code || /^[._]/.test(payload.Project_Code) || /[\\/]/.test(payload.Project_Code) ||
        payload.Project_Code === '00_PM_Attachments') throw new Error('请输入可用作目录名的项目代号');
    await submitAction('registerProject', payload);
    if (session === current) projectDialog.close();
  } catch (error) {
    showMessage('project-error', error.message);
  } finally {
    submit.disabled = false;
  }
};

document.querySelectorAll('[data-close]').forEach(button => {
  button.onclick = () => byId(button.dataset.close).close();
});
settings.addEventListener('close', () => settingsForm.reset());
byId('refresh').onclick = () => void refresh();
byId('sync-now').onclick = () => void flush();
window.addEventListener('online', () => { void refresh(); void flush(); });
window.addEventListener('offline', () => {
  if (session.config) {
    session.live = false;
    session.error = '浏览器离线，写入将暂存';
    render();
  }
});
window.addEventListener('storage', event => {
  if (!memberMode && event.storageArea === localStorage) {
    const config = loadConfig();
    if (JSON.stringify(config) !== JSON.stringify(session.config)) void activate(config);
  }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && navigator.onLine) {
    if(!session.live||!session.snapshot?.teamEnabled||Date.now()-session.lastFull>=300000)void refresh();
    else void pollVersion();
    void flush();
  }
});
window.setInterval(() => { if (navigator.onLine) void flush(); }, 5000);
window.setInterval(() => {
  if(!document.hidden&&navigator.onLine&&(!session.live||!session.snapshot?.teamEnabled||Date.now()-session.lastFull>=300000))void refresh();
},60000);
const workspace = createWorkspace({ submit: submitAction, notify, activityCall: async(action,payload,id=crypto.randomUUID())=>{
  const current=session;
  const preview=['setWaiting','setConclusion'].includes(action);
  if(['sendReminder','setConclusion','setWaiting'].includes(action)&&visibleSnapshot(current)?.data.Task_Master.find(t=>t.Task_ID===payload.Task_ID)?._sync)
    throw Error('请等任务同步完成后再操作');
  if(preview){
    current.guideEdits=[...current.guideEdits,{action,payload,id,addedAt:Date.now()}];render();
  }
  try{
    const result=await current.api.call(action,payload,id);
    if(action==='sendReminder'){
      if(current!==session)return;
      const snap=current.snapshot,entry=result.sentReminder;
      if(entry?.id===id&&result.version===id&&result.before&&result.before===snap?.syncVersion&&
         current.live&&!current.refreshing&&!current.reconciling&&snap.activity?.sent){
        current.snapshot={...snap,syncVersion:id,activity:{...snap.activity,
          sent:[entry,...snap.activity.sent.filter(e=>e.id!==id)]}};
        current.seenVersion=id;
        void cacheConfirmed(current,current.snapshot);
        render();
      }else{
        // A committed reminder must not wait for a full read or be retried if that read fails.
        void Promise.resolve(current.refreshing).then(()=>refresh(current));
      }
      return;
    }
    await current.refreshing;
    if(current!==session)return;
    const snap=current.snapshot;
    if(action==='markActivity'&&result.before&&result.version&&result.before===snap?.syncVersion&&
       current.live&&!current.reconciling&&snap.activity?.events&&Array.isArray(result.marked)){
      const marked=new Set(result.marked);
      current.snapshot={...snap,syncVersion:result.version,activity:{...snap.activity,
        ...(snap.activity.inbox?{inbox:snap.activity.inbox.map(e=>marked.has(e.id)?{...e,readAt:new Date().toISOString()}:e)}:{}),
        events:snap.activity.events.filter(e=>!marked.has(e.id))}};
      current.seenVersion=result.version;
      render();
      await cacheConfirmed(current,current.snapshot);
      return;
    }
    await refresh(current);
  }finally{
    if(preview){
      current.guideEdits=current.guideEdits.filter(r=>r.id!==id);
      if(session===current)render();
    }
  }
}, resourceShare: async (action, payload, id) => {
  if (!session.api || !navigator.onLine) throw new Error('请先连接 GAS');
  const endpoint = session.config.url;
  const result = await session.api.call(action, payload, id);
  return { ...result, endpoint };
}, notificationRules: async (action, payload, id) => {
  if (!session.api || !navigator.onLine) throw new Error('请联网并连接 GAS 后管理通知规则');
  return session.api.call(action, payload, id);
}, fetchDrawerImage: async (kind, id, url, original=false) => {
  const result = await session.api.call('getDrawerImage', { kind, id, url, original });
  if(original && !result.original)throw new Error('请先更新 GAS 以支持导出原图');
  const bytes = Uint8Array.from(atob(result.base64), char => char.charCodeAt(0));
  return new Blob([bytes], { type: result.mimeType });
}, sendMention: async (payload, id) => {
  const current = session;
  if (!current.api || !navigator.onLine) throw new Error('请联网并连接 GAS 后再发送');
  const live=visibleSnapshot(current)?.data;
  const target=live?.Update_Log.find(u=>u.Update_ID===payload.updateId);
  if(live?.Task_Master.find(t=>t.Task_ID===target?.Task_ID)?._sync)throw Error('任务尚未同步，请稍后发送');
  if(visibleSnapshot(current)?.data.Update_Log.find(u=>u.Update_ID===payload.updateId)?._sync)throw Error('该动态尚未同步，请稍后发送');
  const result = await current.api.call(payload.trackConversation?'sendConversation':'notifyUpdateGroup', payload, id);
  if (session === current && current.snapshot && result.notificationReceipts?.length) {
    const receipts = new Map((current.snapshot.notificationReceipts || []).map(item => [item.id, item]));
    for (const item of result.notificationReceipts) receipts.set(item.id, item);
    current.snapshot = { ...current.snapshot, notificationReceipts: [...receipts.values()] };
    render();
  }
  return result;
},
scanDrive: () => {
  if (!session.api) throw new Error('GAS 连接尚未就绪');
  return session.api.call('scanDriveProjects');
} });
byId('admin-console').onclick=async()=>{
  if(memberMode||!session.live)return;
  const current=session;
  settings.close();
  const {adminConsole}=await import('./admin.js?v=atomic1');
  adminConsole(current.api,async()=>{
    if(current!==session||current.records.length||current.draining)throw Error('请等待同步完成并核对当前连接');
    await current.refreshing;
  },()=>refresh(current),()=>byId('team-manage').click());
};
byId('team-manage').onclick = ()=>{
  settings.close();
  teamManager(session.api, session.config, session.snapshot.data.Project_Master.filter(p=>!isArchived(p)));
};
let checking = false;
async function pollVersion(){
  const s = session;
  if (checking || (s?.draining&&s.records.length) || s?.refreshing || !s?.api || document.hidden || !navigator.onLine || !s.snapshot?.teamEnabled) return;
  checking = true;
  try {
    const {version,scope,profile} = await s.api.call('teamVersion');
    if(memberMode&&session===s&&profile&&profile.revision!==s.config.profile.revision){reloadMember();return;}
    if(memberMode&&session===s&&scope&&s.snapshot?.scope&&scope!==s.snapshot.scope){reloadMember();return;}
    if (session === s && !s.draining && (s.checkExtras || !s.live || (version && version !== s.seenVersion))) {
      await refresh(s);
      if (s.live && s.snapshot?.syncVersion===undefined) s.seenVersion = version;
    }
  } catch { /* Full refresh is the fallback. */ }
  finally { checking = false; }
}
window.setInterval(pollVersion,15000+Math.floor(Math.random()*3000));
installItems(()=>session,(id,update)=>workspace.openReference(id,update));
void activate(memberConfig || (standalonePreview ? null : loadConfig()));

