import {conversations} from '../conversations.js';
import {dossierButton} from '../dossier.js';
import {proposalButton} from '../proposals.js';
import {changesButton} from '../recent.js';
import {workButton} from '../myWork.js';
import {owns,permitted} from '../access.js';
import {exportPanel} from '../taskArchive.js';
import {scheduleHistory} from '../schedule.js';
import {projectHits,taskIndex,matches,hitList,inView,quickViews,taskGuide,pinButton} from '../guide.js';
import { withFace, markers, addInvite } from '../activity.js';
import { meetingIds, meetingToggleButton, openMeetingModal } from '../meetingMode.js';
import { STATUS, STATUS_LABEL, TASK_TYPES, isClosed, isOverdue, percent, today, yes } from '../model.js';
import { imagePreview, imageUrls } from '../attachments.js';
import { tabs } from '../forms.js';
import { badge, button, lineIcon, clear, dropdown, el, field, heading, panel, resourceList, table, unique } from '../ui.js';

const statusTone = status => status === 'Done' ? 'good' : status === 'Blocked' ? 'risk' : status === 'In Progress' ? 'info' : '';

export function taskStatus(task) {
  return badge(STATUS_LABEL[task.Status] || task.Status, statusTone(task.Status));
}

function statusSelect(task, ctx) {
  if (ctx.readOnly) {
    const label = taskStatus(task);
    label.classList.add('record-status');
    return label;
  }
  const control = el('select', '', 'badge status-badge record-status');
  control.setAttribute('aria-label', '修改状态：' + task.Task_Name);
  const initial = task.Status || '';
  const revision = ctx.snapshot.taskRevisions[task.Task_ID];
  const baseTask = Object.fromEntries(['Project_ID', 'Status', 'Progress', 'Completion_Date']
    .map(key => [key, task[key] ?? '']));
  const statuses = STATUS.includes(initial) ? STATUS : [initial, ...STATUS];
  for (const status of statuses) control.append(new Option(STATUS_LABEL[status] || status || '未设置', status));
  control.value = initial;
  control.dataset.tone = statusTone(initial);
  control.addEventListener('change', async () => {
    const next = control.value;
    if (!STATUS.includes(next) || next === initial) {
      control.value = initial;
      return;
    }
    control.disabled = true;
    control.dataset.tone = statusTone(next);
    try {
      await ctx.submit('updateTask', { Task_ID: task.Task_ID, Status: next,
        expectedVersion: Number(task.Record_Version || 0), expectedRevision: revision, baseTask });
      if (ctx.mode === 'gas') control.title = '等待同步';
    } catch (error) {
      control.disabled = false;
      control.value = initial;
      control.dataset.tone = statusTone(initial);
      ctx.notify(error.message);
    }
  });
  return control;
}

export function freshness(date, day = today(), closed = false) {
  const days = (Date.parse(day) - Date.parse(date)) / 86400000;
  if (!Number.isFinite(days)) return { label: '暂无动态', tone: 'empty' };
  if (days < 0) return { label: '计划 ' + date, tone: 'empty' };
  if (days < 2) return { label: days === 0 ? '今日' : '昨日', tone: 'recent' };
  if (!closed && days >= 7) return { label: days + '天未更', tone: 'stale' };
  return { label: days + '天前', tone: 'week' };
}

export function recordTiming(task, updateDate, day = today()) {
  const closed = isClosed(task);
  const age = freshness(updateDate, day, closed);
  const late = isOverdue(task, day);
  const dueToday = !closed && task.Due_Date === day;
  const label = late ? '逾期' : dueToday ? '今日' : '';
  // Keep the date and its label, but let the blocked status carry the warning.
  let tone = 'normal';
  if (closed) tone = 'closed';
  else if (task.Status !== 'Blocked') {
    if (late) tone = age.tone === 'stale' ? 'overdue-stale' : 'overdue';
    else if (dueToday) tone = 'today';
  }
  return { age, label, tone };
}

function progressCell(task) {
  const value = percent(task.Progress);
  const cell = el('div', '', 'progress-cell mono');
  const bar = el('progress');
  bar.max = 100;
  bar.value = value;
  bar.setAttribute('aria-label', '任务进度');
  cell.append(bar, el('span', value + '%'));
  return cell;
}

function dateCell(date, timing) {
  if (!date) return '—';
  const cell = el('span', '', 'record-due');
  cell.dataset.due = timing.tone;
  const time = el('time', date);
  time.dateTime = date;
  cell.append(time);
  if (timing.label) cell.append(el('span', timing.label, 'record-due-label'));
  return cell;
}

const RECORD_FILTERS = { quick:'', inbox:'', status: '', type: '', dri: '', category: '', overdue: false, grouping: '' };
const RECORD_PREFERENCES = 'pm-workbench.records.preferences';
const RECORD_COLUMNS = ['编号', '任务', '项目', '类型 / 分类', '负责人', '状态', '进度', '截止日期', '最新动态'];
const recordCollator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

const taskCategory = task => [task.Task_Type, task.Category].filter(Boolean).join(' / ');

function categoryCell(task) {
  const label = taskCategory(task);
  if (!label) return '';
  const cell = el('span', '', 'record-category');
  cell.title = label;
  if (task.Task_Type) cell.append(el('span', task.Task_Type, 'record-type'));
  if (task.Task_Type && task.Category) cell.append(el('span', ' / ', 'record-divider'));
  if (task.Category) cell.append(el('span', task.Category, 'record-category-name'));
  return cell;
}

function compareRecords(a, b, descending) {
  if (a == null || a === '') return b == null || b === '' ? 0 : 1;
  if (b == null || b === '') return -1;
  const result = typeof a === 'number' && typeof b === 'number' ? a - b : recordCollator.compare(a, b);
  return descending ? -result : result;
}

function loadRecordPreferences(mode) {
  try {
    const saved = JSON.parse(localStorage.getItem(RECORD_PREFERENCES + '.' + mode));
    return {
      ...Object.fromEntries(['status', 'type', 'dri', 'category'].map(key =>
        [key, typeof saved?.[key] === 'string' ? saved[key] : ''])),
      overdue: saved?.overdue === true,
      grouping: ['category', 'project'].includes(saved?.grouping) ? saved.grouping : '',
      sortColumn: RECORD_COLUMNS.includes(saved?.sortColumn) ? saved.sortColumn : '',
      sortDescending: saved?.sortDescending === true,
      mode: saved?.mode === 'board' ? 'board' : 'table'
    };
  } catch {
    return { ...RECORD_FILTERS, mode: 'table' };
  }
}

export function renderRecords(ctx) {
  let { model } = ctx;
  const state = ctx.state.records ||= { ...loadRecordPreferences(ctx.mode), query: '' };
  function save() {
    const { query,quick,inbox, ...preferences } = state;
    try { localStorage.setItem(RECORD_PREFERENCES + '.' + ctx.mode, JSON.stringify(preferences)); }
    catch { /* Continue using the current page state. */ }
  }
  const content = el('div', '', 'view-stack records-layout');
  const results = el('div');
  const header = el('div', '', 'filters records-filters');
  const count = el('p', '', 'muted records-count');
  count.setAttribute('role', 'status');
  const selects = [];
  function selector(label, key, options, validOptions = options) {
    const valueOf = option => Array.isArray(option) ? option[0] : option;
    if (state[key] && !validOptions.some(option => valueOf(option) === state[key])) {
      state[key] = '';
      save();
    }
    if (state[key] && !options.some(option => valueOf(option) === state[key])) {
      options = [...options, validOptions.find(option => valueOf(option) === state[key])];
    }
    const wrapper = dropdown(label, [['', '全部'], ...options], value => {
      state[key] = value;
      save();
      draw();
    }, state[key]);
    wrapper.dataset.filter = key;
    selects.push(wrapper.querySelector('select'));
    return wrapper;
  }
  const search = field('搜索任务', '', { type: 'search', value: state.query, placeholder: '任务、动态、资料、负责人' });
  search.input.addEventListener('input', () => { state.query = search.input.value; draw(); });
  const switcher = el('div');
  const latest = new Map();
  let searchIndex;
  function indexUpdates() {
    searchIndex=null;
    latest.clear();
    for (const update of model.updates) {
      if (update.Task_ID && !latest.has(update.Task_ID)) latest.set(update.Task_ID, update);
    }
  }
  indexUpdates();
  let rowKeys = new Map();
  let orderKey;
  let refreshing = false;
  const projectCode = task => model.projectById.get(task.Project_ID)?.Project_Code;
  const groupOf = task => state.grouping === 'project' ? projectCode(task) || '未指定项目' : task.Category || '未分类';
  const sortValues = [
    task => task.Task_ID, task => task.Task_Name, projectCode, taskCategory,
    task => task.DRI, task => STATUS_LABEL[task.Status] || task.Status,
    task => task.Progress == null || task.Progress === '' ? null : percent(task.Progress),
    task => task.Due_Date,
    task => latest.get(task.Task_ID)?.Update_Date
  ];
  function draw(keepTaskAnchor = true) {
    if (content.isConnected && ctx.preserveRecordsLayout) ctx.preserveRecordsLayout(renderResults, keepTaskAnchor);
    else renderResults();
  }
  function renderResults() {
    const day = today();
    const query = state.query.trim().toLowerCase();
    if(query && !searchIndex) searchIndex=taskIndex(model,ctx.snapshot?.data);
    const hits=matches(searchIndex,query);
    content.querySelector('.project-hits')?.remove();
    const projectMatches=projectHits(model,query);
    if(projectMatches)results.after(projectMatches);
    const events=ctx.snapshot?.activity?.events || [];
    const unread=new Set(events.map(e=>e.task));
    const priority=new Set(events.filter(e=>e.priority).map(e=>e.task));
    const rows = model.tasks.filter(task =>
      (!state.inbox || (state.inbox==='urgent'?priority:unread).has(task.Task_ID)) &&
      (!state.status || state.status === task.Status) &&
      (!state.type || state.type === task.Task_Type) &&
      (!state.category || state.category === task.Category) && (!state.overdue || isOverdue(task, day)) &&
      (!state.dri || state.dri === task.DRI) &&
      inView(state.quick,task,latest.get(task.Task_ID),ctx.snapshot?.activity?.guide,day) && (!query || hits.has(task.Task_ID)))
      .sort((a, b) => Number(a.Sort_Order || 0) - Number(b.Sort_Order || 0));
    count.textContent = rows.length + ' 条任务';
    quickViews(count,ctx,state,draw);
    count.append(workButton(ctx,day),changesButton(ctx),dossierButton(ctx));
    const pickedCount = model.tasks.filter(t => meetingIds().has(t.Task_ID)).length;
    const launchBtn = button(pickedCount ? `周会投屏 (${pickedCount})` : '周会投屏', () => openMeetingModal(ctx, () => draw(true)), 'pm-filter meeting-launch-btn' + (pickedCount ? ' meeting-launch' : ''));
    launchBtn.dataset.taskIds = model.tasks.map(t => t.Task_ID).join(',');
    count.append(launchBtn);
    if(projectMatches)count.append(button('项目级动态 '+(projectMatches.childElementCount-1),()=>projectMatches.scrollIntoView({block:'center'}),'pm-filter'));
    if(ctx.snapshot?.activity) for(const [id,label,set] of [['all','未读',unread],['urgent','提醒我的',priority]]) {
      const toggle=button(label+' '+model.tasks.filter(t=>set.has(t.Task_ID)).length,()=>{
        state.inbox=state.inbox===id?'':id;
        draw();
      },'pm-filter');
      toggle.setAttribute('aria-pressed',String(state.inbox===id));
      count.append(toggle);
    }
    content.classList.toggle('records-table-view', state.mode === 'table');
    updateSummary();
    clear(switcher, [tabs([['table', '表格'], ['board', '看板']], state.mode, mode => { state.mode = mode; save(); draw(); })]);
    if (state.mode === 'table') {
      const sortIndex = RECORD_COLUMNS.indexOf(state.sortColumn);
      const value = sortValues[sortIndex];
      if (value) rows.sort((a, b) => compareRecords(value(a), value(b), state.sortDescending) ||
        (sortIndex === 8 && value(a) && value(b) ? compareRecords(latest.get(a.Task_ID)?.Created_At,
          latest.get(b.Task_ID)?.Created_At, state.sortDescending) : 0));
      const groups = new Map();
      for (const task of rows) {
        const key = state.grouping ? groupOf(task) : '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(task);
      }
      const ordered = [...groups.values()].flat();
      const taskTitle = task => {
        const link = button(task.Task_Name, () => ctx.openTask(task.Task_ID,false,false,hits.get(task.Task_ID)?.[0],query), 'text-button');
        link.title = task.Task_Name;
        if(task._sync){
          link.dataset.sync=task._sync;
          link.title+=' · '+syncLabel(task);
        }
        if (task.Image_URL) {
          link.classList.add('record-has-image');
          link.setAttribute('aria-label', task.Task_Name + '，含图片');
        }
        if (yes(task.Boss_Attention)) {
          link.classList.add('record-watched');
          link.title += ' · BOSS 持续关注';
          link.setAttribute('aria-label', (link.getAttribute('aria-label') || task.Task_Name) + '，BOSS 持续关注');
        }
        return hitList(withFace(ctx,task,link),ctx,task,hits.get(task.Task_ID),query);
      };
      const values = task => {
        const update = latest.get(task.Task_ID);
        const timing = recordTiming(task, update?.Update_Date, day);
        const id = el('span', task.Task_ID, 'mono record-id');
        id.title = task.Task_ID;
        return [
          id, taskTitle(task), projectCode(task), categoryCell(task),
          task.DRI, statusSelect(task, ctx), progressCell(task),
          dateCell(task.Due_Date, timing), latestCell(task, update, timing.age)
        ];
      };
      const nextOrder = JSON.stringify([...groups].map(([label, tasks]) => [label, tasks.map(t => t.Task_ID)]));
      const keys = new Map(ordered.map(t => [t.Task_ID, JSON.stringify([t, projectCode(t),
        latest.get(t.Task_ID), hits.get(t.Task_ID),events.filter(e=>e.task===t.Task_ID), ctx.snapshot?.taskRevisions?.[t.Task_ID], day])]));
      if (refreshing && orderKey === nextOrder && results.querySelector('.records-table')) {
        const existing = results.querySelectorAll('tr[data-record-task]');
        ordered.forEach((task, i) => {
          if (rowKeys.get(task.Task_ID) === keys.get(task.Task_ID)) return;
          const row = existing[i];
          const focus = row.contains(document.activeElement) && document.activeElement.classList[0];
          row.dataset.status = task.Status || '';
          values(task).forEach((value, column) => {
            row.cells[column].replaceChildren(value === '' || value == null ? '—' : value);
          });
          if (focus) row.getElementsByClassName(focus)[0]?.focus({ preventScroll: true });
        });
        rowKeys = keys;
        return;
      }
      orderKey = nextOrder;
      rowKeys = keys;
      const recordsTable = table(RECORD_COLUMNS, ordered.map(values));
      recordsTable.classList.add('records-table');
      const tableRows = [...recordsTable.querySelectorAll('tbody tr')];
      tableRows.forEach((row, index) => {
        row.dataset.recordTask = ordered[index].Task_ID;
        row.dataset.status = ordered[index].Status || '';
        row.classList.toggle('record-selected', ctx.getSelectedTaskId?.() === ordered[index].Task_ID);
      });
      if (state.grouping) {
        let index = 0;
        for (const [label, items] of groups) {
          const row = el('tr', '', 'record-group');
          const cell = el('th', label + ' · ' + items.length + ' 项');
          cell.colSpan = RECORD_COLUMNS.length;
          row.append(cell);
          tableRows[index].before(row);
          index += items.length;
        }
      }
      recordsTable.querySelectorAll('thead th').forEach((cell, index) => {
        const label = RECORD_COLUMNS[index];
        const active = index === sortIndex;
        if (active) cell.setAttribute('aria-sort', state.sortDescending ? 'descending' : 'ascending');
        const sort = button(label, () => {
          const scrollLeft = recordsTable.scrollLeft;
          state.sortDescending = active ? !state.sortDescending : index === 8;
          state.sortColumn = label;
          save();
          draw(false);
          const updated = results.querySelector('.records-table');
          updated.scrollLeft = scrollLeft;
          updated.querySelectorAll('thead button')[index]?.focus({ preventScroll: true });
        }, 'table-sort');
        const arrow = el('span', active ? (state.sortDescending ? '↓' : '↑') : '↕');
        arrow.setAttribute('aria-hidden', 'true');
        sort.append(arrow);
        cell.replaceChildren(sort);
      });
      results.replaceChildren(panel('', [recordsTable]));
      return;
    }
    const board = el('div', '', 'kanban');
    const cards = new Map();
    if (refreshing) {
      for (const card of results.querySelectorAll('.kanban-card')) cards.set(card.dataset.recordTask, card);
    }
    const statuses = unique([...STATUS, ...rows.map(row => row.Status)]);
    const other = el('details', '', 'other-lanes');
    other.append(el('summary', '未开始、已取消及其他状态'));
    other.open = !!query || Boolean(state.status && !['In Progress', 'Blocked', 'Done'].includes(state.status));
    for (const status of ['In Progress', 'Blocked', 'Done', ...statuses.filter(status => !['In Progress', 'Blocked', 'Done'].includes(status))]) {
      const tasks = rows.filter(task => task.Status === status);
      const lane = panel((STATUS_LABEL[status] || status) + ' · ' + tasks.length);
      lane.classList.add('lane');
      for (const task of tasks) {
        const summary = [projectCode(task), task.DRI, percent(task.Progress) + '%', task.Due_Date, yes(task.Boss_Attention) ? 'BOSS 关注' : '']
          .filter(Boolean).join(' · ');
        const old = cards.get(task.Task_ID);
        if (!query && !old?.closest(".hit-list") && !ctx.snapshot?.activity && old && old.firstChild?.textContent === task.Task_Name &&
            old.querySelector('.muted').textContent === summary && Boolean(old.dataset.overdue) === isOverdue(task, day)) {
          lane.append(old);
          continue;
        }
        const card = button(task.Task_Name, () => ctx.openTask(task.Task_ID,false,false,hits.get(task.Task_ID)?.[0],query), 'kanban-card');
        card.dataset.recordTask = task.Task_ID;
        if(task._sync)card.dataset.sync=task._sync;
        card.classList.toggle('record-selected', ctx.getSelectedTaskId?.() === task.Task_ID);
        card.append(el('span', summary, 'muted'));
        if (isOverdue(task, day)) card.dataset.overdue = 'true';
        lane.append(hitList(withFace(ctx,task,card),ctx,task,hits.get(task.Task_ID),query));
      }
      if (['In Progress', 'Blocked', 'Done'].includes(status)) board.append(lane);
      else other.append(lane);
    }
    results.replaceChildren(board, other);
  }
  function latestCell(task, update, info) {
    const line = el('div', '', 'record-latest');
    const tag = el('span', info.label, 'record-freshness');
    tag.dataset.freshness = info.tone;
    if (update?.Update_Date) tag.title = update.Update_Date;
    const summary = el('span', update?.Fact || '—', 'task-summary');
    if (update?.Fact) summary.title = update.Fact;
    line.append(tag, summary);
    if (!ctx.readOnly) {
      const actions = el('span', '', 'record-row-end');
      actions.append(
        meetingToggleButton(task.Task_ID, () => draw(true)),
        button('+ 动态', () => ctx.openTask(task.Task_ID, true), 'record-add')
      );
      line.append(actions);
    }
    return line;
  }
  const overdue = field('仅看逾期', '', { type: 'checkbox', value: state.overdue });
  overdue.input.addEventListener('change', () => { state.overdue = overdue.input.checked; save(); draw(); });
  const allTasks = [...model.allTasks.values()];
  const categories = tasks => [...model.categories, ...unique(tasks.map(row => row.Category))
    .filter(value => !model.categories.includes(value)).map(value => [value, value + '（历史分类）'])];
  const grouping = dropdown('分组', [['', '不分组'], ['category', '按分类分组'], ['project', '按项目分组']],
    value => {
      state.grouping = value;
      if (value) state.mode = 'table';
      save();
      draw();
    }, state.grouping);
  selects.push(grouping.querySelector('select'));
  const advanced = el('div', '', 'records-advanced-filters');
  advanced.id = 'records-advanced-filters';
  const dri = selector('负责人', 'dri', unique(model.tasks.map(row => row.DRI)), unique(allTasks.map(row => row.DRI)));
  const more = button('更多筛选', () => {
    fit();
    const open = !header.classList.contains('filters-expanded');
    setMore(open);
    if (open) advanced.querySelector('select').focus({ preventScroll: true });
  }, 'records-more-filters');
  function updateSummary() {
    const active = [...advanced.querySelectorAll('select')].filter(control => control.value);
    const applied = active.map(control => control.closest('label').firstChild.textContent +
      ' · ' + control.selectedOptions[0].text).join('　');
    more.textContent = '更多筛选' + (active.length ? ' (' + active.length + ')' : '');
    more.title = applied || '更多筛选';
    more.classList.toggle('has-filters', Boolean(active.length));
    count.querySelector('.records-applied')?.remove();
    if (applied) {
      const summary = el('span', applied, 'records-applied');
      summary.title = applied;
      count.append(summary);
    }
  }
  function fit() {
    if (!header.isConnected || !header.clientWidth) return;
    const compact = getComputedStyle(header).getPropertyValue('--compact-dri').trim() === '1';
    if (compact === advanced.contains(dri)) return;
    const focused = dri.contains(document.activeElement);
    const expanded = header.classList.contains('filters-expanded');
    if (compact) advanced.prepend(dri);
    else overdue.wrapper.before(dri);
    updateSummary();
    if (focused) {
      setMore(expanded);
      (expanded ? advanced.querySelector('select') : compact ? more : dri.querySelector('select')).focus({ preventScroll: true });
    }
  }
  more.setAttribute('aria-controls', advanced.id);
  function setMore(open) {
    header.classList.toggle('filters-expanded', open);
    more.setAttribute('aria-expanded', String(open));
  }
  setMore(false);
  header.addEventListener('keydown', event => {
    if (event.key === 'Escape' && header.classList.contains('filters-expanded') && more.getClientRects().length) {
      event.stopPropagation();
      setMore(false);
      more.focus({ preventScroll: true });
    }
  });
  header.addEventListener('focusout', event => {
    if (!header.contains(event.relatedTarget)) setMore(false);
  });
  advanced.append(
    selector('类型', 'type', TASK_TYPES),
    selector('分类', 'category', categories(model.tasks), categories(allTasks)),
    grouping,
    button('重置筛选', () => {
      Object.assign(state, RECORD_FILTERS, { query: '' });
      search.input.value = '';
      overdue.input.checked = false;
      for (const select of selects) select.value = '';
      setMore(false);
      more.focus({ preventScroll: true });
      save();
      draw();
    }, 'records-reset'));
  search.wrapper.classList.add('records-task-search');
  header.append(search.wrapper,
    selector('状态', 'status', STATUS.map(status => [status, STATUS_LABEL[status]])), dri, overdue.wrapper, more, advanced);
  const toolbar = heading('项目记录', [switcher, ...(ctx.readOnly ? [] : [button('新建任务', () => ctx.openCapture('Task'), 'primary')])]);
  toolbar.classList.add('records-page-heading');
  content.append(toolbar, header, count, results);
  if (ctx.scope) {
    const project = model.projectById.get(ctx.scope);
    if (project) content.append(panel('项目资源', [
      linkedResources(ctx, model.related('Project', ctx.scope)), ...(!ctx.readOnly ? [button('挂接项目报告', () => ctx.openAttach('Project', ctx.scope))] : [])
    ]));
  }
  function controlsKey(view) {
    const m = view.model;
    return JSON.stringify([m.categories, ...[m.tasks, [...m.allTasks.values()]].map(tasks =>
      [unique(tasks.map(t => t.DRI)), unique(tasks.map(t => t.Category))]),
      view.scope && m.related('Project', view.scope)]);
  }
  function listKey(view) {
    const m = view.model;
    const seen = new Set();
    const recent = [];
    for (const update of m.updates) {
      if (!update.Task_ID || seen.has(update.Task_ID)) continue;
      seen.add(update.Task_ID);
      recent.push([update.Task_ID, update.Fact, update.Update_Date, update.Created_At]);
    }
    return JSON.stringify([today(), m.tasks.map(t => [t, m.projectById.get(t.Project_ID)?.Project_Code,
      view.snapshot?.taskRevisions?.[t.Task_ID]]), recent, view.snapshot?.activity]);
  }
  let lastList = listKey(ctx);
  function refresh(next) {
    if (controlsKey(ctx) !== controlsKey(next)) return false;
    const nextList = listKey(next);
    if (ctx.changes === next.changes && lastList === nextList && next.snapshot?.data===ctx.snapshot?.data) return true;
    lastList = nextList;
    const open = results.querySelector('.other-lanes')?.open;
    ctx = next;
    model = next.model;
    indexUpdates();
    refreshing = true;
    try { draw(); } finally { refreshing = false; }
    if (open !== undefined) results.querySelector('.other-lanes').open = open;
    return true;
  }
  draw();
  const observer = new ResizeObserver(() => {
    if (header.isConnected) fit();
    else observer.disconnect();
  });
  observer.observe(header);
  return { content, refresh, fit, cleanup: () => observer.disconnect() };
}

function linkedResources(ctx, resources, update) {
  const list = resourceList(resources, ctx.readOnly ? null : row => {
    const actions = el('div', '', 'actions');
    const manage=permitted(ctx.member,'resources')&&(!ctx.member||ctx.member.project==='*'||row.Scope==='Project');
    if(manage)actions.append(button('编辑资源', () => update ? ctx.openUpdateEditor(update,'resource',row) : ctx.openResource(row)));
    if(manage||owns(ctx.member,row))actions.append(button('解除关联',()=>ctx.removeLink(row)));
    return actions;
  });
  if (resources.length) list.classList.add('records-linked-resources');
  return list;
}

function notificationBadge(receipts) {
  const names = [...new Set(receipts.filter(item => item.delivery === 'sent').map(item => item.recipient))];
  const label = names.length === 0 ? '✉ 发送待确认' : names.length <= 3
    ? '✉ 已通知：' + names.map(name => '@' + name).join(' · ')
    : '✉ 已发邮件 ' + names.length + ' 人 ▾';
  const wrap = el('span', '', 'notification-badge-wrap');
  const popup = el('div', '', 'notification-popover');
  popup.setAttribute('popover', 'auto');
  const trigger = button(label, () => {
    if (popup.matches(':popover-open')) {
      popup.hidePopover();
      return;
    }
    const bounds = trigger.getBoundingClientRect();
    const above = bounds.top >= window.innerHeight - bounds.bottom;
    popup.style.left = Math.max(8, Math.min(bounds.left, window.innerWidth - 318)) + 'px';
    popup.style.top = above ? 'auto' : (bounds.bottom + 4) + 'px';
    popup.style.bottom = above ? (window.innerHeight - bounds.top + 4) + 'px' : 'auto';
    popup.style.maxHeight = Math.max(40, Math.min(250, (above ? bounds.top : window.innerHeight - bounds.bottom) - 12)) + 'px';
    popup.showPopover({ source: trigger });
  }, 'notification-badge');
  trigger.title = names.length ? names.map(name => '@' + name).join(' · ') : label;
  trigger.setAttribute('aria-expanded', 'false');
  popup.addEventListener('toggle', event => trigger.setAttribute('aria-expanded', String(event.newState === 'open')));
  popup.append(el('strong', '邮件通知记录'));
  const format = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai' });
  const list = el('ul');
  for (const item of [...receipts].sort((a, b) => String(b.sentAt || b.assignedAt).localeCompare(String(a.sentAt || a.assignedAt)))) {
    const time = new Date(item.sentAt || item.assignedAt || '');
    const date = Number.isNaN(time.getTime()) ? '时间未记录' : format.format(time);
    const state = item.delivery !== 'sent' ? '待确认' : item.sentAt ? '发送' : '记录';
    list.append(el('li', '@' + item.recipient + ' · ' + (item.role === 'cc' ? '抄送' : '主送') + ' · ' + state + ' · ' + date));
  }
  popup.append(list);
  wrap.append(trigger, popup);
  return wrap;
}

const UPDATE_LABELS = {
  Progress: '进展', Risk: '风险', Blocker: '阻塞', Decision: '决策', Milestone: '里程碑', General: '一般',
  Draft: '团队内部', Published: '已发布'
};

function attentionButton(ctx, row, isTask) {
  const action = isTask ? 'updateTask' : 'editUpdate';
  const key = isTask ? 'Task_ID' : 'Update_ID';
  const id = row[key];
  const label = isTask ? 'BOSS 持续关注此任务' : 'BOSS 关注此条动态';
  const star = button('', toggle, 'attention-star');
  star.dataset.attention = action + ':' + id;
  star.setAttribute('aria-label', label);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', 'M12 2.5 15 8.7 22 9.7 17 14.6 18.2 21.5 12 18.2 5.8 21.5 7 14.6 2 9.7 9 8.7Z');
  svg.append(path);
  star.append(svg);
  let saving = false;
  let active;
  function paint() {
    const pending = ctx.pendingAttention?.(action, key, id);
    const blocked = pending && (pending.state === 'blocked' || pending.error);
    const unsupported = isTask && ctx.mode === 'gas' && !ctx.snapshot.taskBossAttention;
    active = yes(row.Boss_Attention);
    const pressed = saving ? !active : pending && !blocked ? pending.payload.Boss_Attention : active;
    star.disabled = Boolean(unsupported || saving || pending);
    star.setAttribute('aria-pressed', String(pressed));
    star.setAttribute('aria-busy', String(Boolean(saving || (pending && !blocked))));
    star.title = unsupported ? '请先更新 GAS 并刷新数据' : blocked ? '关注未同步，请查看同步队列' :
      saving || pending ? '关注设置待同步' : (pressed ? '取消' : '设置') + label + ' · 不发邮件' +
        (!isTask && row.Publish_Status === 'Draft' ? '（团队内部草稿不会自动发布）' : '');
  }
  async function toggle() {
    if (star.disabled) return;
    const base = { Boss_Attention: row.Boss_Attention ?? '' };
    const payload = isTask ? {
      Task_ID: id, expectedVersion: Number(row.Record_Version || 0),
      expectedRevision: ctx.snapshot.taskRevisions[id], baseTask: { Project_ID: row.Project_ID, ...base }
    } : { Task_ID: row.Task_ID, Update_ID: id, baseUpdate: base };
    payload.Boss_Attention = !active;
    saving = true;
    paint();
    try {
      await ctx.submit(action, payload);
    } catch (error) {
      ctx.notify(error.message || '关注设置保存失败');
    } finally {
      saving = false;
      paint();
    }
  }
  star.refreshAttention = updated => {
    if (updated) row = updated;
    paint();
  };
  paint();
  return star;
}

function syncLabel(row){
  return row._sync==='blocked'?'需核对':row._sync==='retry'?'等待重试':'待同步';
}
function syncIndicator(row){
  const b=button(syncLabel(row),()=>{
    const queue=document.getElementById('queue');
    if(queue&&!queue.hidden&&!document.querySelector('dialog:modal')){
      queue.open=true;queue.scrollIntoView({block:'nearest'});
    }
  },'local-sync-badge');
  b.dataset.sync=row._sync;
  b.title='本机修改 · 查看顶部同步队列';
  return b;
}
export function taskDetails(ctx, task) {
  const { model } = ctx;
  const body = el('div', '', 'view-stack task-details');
  const overview = el('div', '', 'drawer-task-overview');
  const actions = el('div', '', 'actions drawer-task-actions');
  const editor = el('div', '', 'inline-update');
  actions.append(button('追加动态', () => { if (!editor.firstChild) ctx.inlineUpdate(editor, task); }, 'primary'),
    button('编辑任务', () => ctx.openCapture('Task', { task, editing: true })),
    button('挂接报告', () => ctx.openAttach('Task', task.Task_ID)));
  const project = model.projectById.get(task.Project_ID);
  const summary = el('div', '', 'drawer-task-summary');
  if (project?.Project_Code || project?.Project_Name) {
    const projectLabel = badge(project.Project_Code || project.Project_Name);
    projectLabel.classList.add('drawer-task-project');
    projectLabel.title = project.Project_Name || project.Project_Code;
    summary.append(projectLabel);
  }
  summary.append(taskStatus(task));
  if(task._sync)summary.append(syncIndicator(task));

  for (const [label, value] of [
    ['负责人', task.DRI], ['进度', percent(task.Progress) + '%'], ['截止', task.Due_Date]
  ]) {
    if (!value) continue;
    const item = el('span', label + ' ');
    if (label === '进度') item.classList.add('summary-progress');
    const detail = el('strong', value, label === '负责人' ? '' : 'mono');
    item.append(detail);
    summary.append(item);
  }
  const more = el('details', '', 'drawer-task-more');
  const info = el('dl', '', 'task-meta');
  for (const [label, value] of [
    ...(!ctx.readOnly && task.Updated_By ? [['最近修改', [task.Updated_By,task.Updated_At].filter(Boolean).join(' · ')]] : []),
    ['项目全称', project?.Project_Name !== project?.Project_Code ? project?.Project_Name : ''],
    ['优先级', task.Priority], ['协作者', task.Collaborators], ['任务 ID', task.Task_ID]
  ]) {
    if (value) info.append(el('dt', label), el('dd', value));
  }
  more.append(el('summary', '更多信息'), info);
  scheduleHistory(more,task,ctx.snapshot?.activity?.guide?.plans?.find(p=>p.task===task.Task_ID));
  markers(overview,ctx,task);
  overview.append(summary, ...(!ctx.readOnly ? [actions] : []), more);
  body.append(overview, ...(!ctx.readOnly ? [editor] : []));
  function photos(row,kind){
    const urls=imageUrls(row.Image_URL),taskImage=kind==='Task';
    const strip=el('div','','photo-strip');
    if(urls.length>1)strip.tabIndex=0;
    urls.forEach((url,i)=>{
      const title=(taskImage?'任务图片':'动态图片')+' '+(i+1)+' / '+urls.length;
      const preview=imagePreview(url,title,{drawer:true,idle:!taskImage,
        fetchDrive:ctx.fetchDrawerImage&&(()=>ctx.fetchDrawerImage(kind,row[kind+'_ID'],url))});
      if(taskImage)preview.classList.add('drawer-task-image');
      preview.title=title;preview.setAttribute('aria-label',title);
      if(urls.length>1&&preview.lastChild?.nodeType===Node.TEXT_NODE)preview.lastChild.remove();
      strip.append(preview);
    });
    return urls.length===1?strip.firstChild:strip;
  }
  if(task.Image_URL)body.append(photos(task,'Task'));
  if (task.Image_Description) body.append(el('p', task.Image_Description, 'muted'));
  if(!ctx.readOnly&&ctx.mode==='gas'&&ctx.snapshot.activity)actions.append(proposalButton(ctx,task));
  actions.append(button('编辑任务图片', () => ctx.openImage('Task', task)));
  addInvite(actions,ctx,task);
  if(!ctx.readOnly&&ctx.mode==='gas'&&ctx.snapshot.updateRevisions&&permitted(ctx.member,'archive'))actions.append(button('归档任务',async()=>{
    if(!confirm('归档任务及其动态？管理员可以恢复。'))return;
    try{await ctx.activityCall('archiveRecord',{table:'Task_Master',recordId:task.Task_ID,expectedVersion:Number(task.Record_Version||0),expectedRevision:ctx.snapshot.taskRevisions[task.Task_ID]});}
    catch(e){ctx.notify(e.message);}
  }));
  if (!ctx.readOnly&&permitted(ctx.member,"boss")) actions.append(attentionButton(ctx, task, true));
  if (!ctx.readOnly) actions.append(meetingToggleButton(task.Task_ID, () => ctx.refresh?.()));
  const resources = model.related('Task', task.Task_ID);
  const resourcePanel = panel('关联资源', [linkedResources(ctx, resources)]);
  resourcePanel.classList.add('drawer-task-resources');
  resourcePanel.classList.toggle('is-empty', !resources.length);
  body.append(resourcePanel);
  const history = model.updates.filter(update => update.Task_ID === task.Task_ID);
  taskGuide(ctx,task,summary,overview,history);
  const receiptsByUpdate = new Map();
  if (!ctx.readOnly && ctx.mode === 'gas') {
    for (const receipt of ctx.snapshot.notificationReceipts || []) {
      if (receipt.taskId !== task.Task_ID || !receipt.updateId || !receipt.recipient) continue;
      if (!receiptsByUpdate.has(receipt.updateId)) receiptsByUpdate.set(receipt.updateId, []);
      receiptsByUpdate.get(receipt.updateId).push(receipt);
    }
  }
  const list = el('section', '', 'task-updates');
  if (!history.length) list.append(el('h2', '动态记录'), el('p', '暂无动态', 'muted'));
  for (const [index, update] of history.entries()) {
    if (index === 1) list.append(el('h2', '历史动态 · ' + (history.length - 1), 'history-heading'));
    const entry = el('article', '', index === 0 ? 'update-entry latest-update' : 'update-entry past-update');
    entry.dataset.updateId = update.Update_ID;
    const header = el('div', '', 'update-entry-header');
    if (index === 0) header.append(el('h2', '最新动态'));
    if(update._sync)header.append(syncIndicator(update));
    const meta = [update.Update_Type, update.Publish_Status].map(value => UPDATE_LABELS[value] || value);
    if (!ctx.readOnly && update.Created_By && update.Created_By !== 'WebWorkbench') meta.push(update.Created_By);
    if(index===0) header.append(el('p', [update.Update_Date, ...meta].filter(Boolean).join(' · '), 'muted'));
    else {
      entry.dataset.type=update.Update_Type;
      const line=el('p','','muted');
      const date=String(update.Update_Date||'');
      const short=date.startsWith(new Date().getFullYear()+'-')?date.slice(5,10).replace('-','月')+'日':date;
      const stamp=el('time',short);
      stamp.title=date;
      line.append(stamp,el('span',meta[0]||'动态','history-type'));
      if(update.Publish_Status!=='Published'&&meta[1])line.append(el('span',meta[1],'history-status'));
      if(meta[2]){
        const author=el('span',meta[2]==='Admin'?'管理员':meta[2].split('@')[0],'history-author');
        author.title=meta[2];
        line.append(author);
      }
      header.prepend(line);
    }
    if (!ctx.readOnly && ctx.openUpdateEditor) {
      const edit = button('', () => ctx.openUpdateEditor(update), 'update-pencil');
      edit.append(lineIcon('M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1 1-5Zm10-10 4 4'));
      edit.title = '编辑动态';
      edit.setAttribute('aria-label', '编辑动态');
      const tools = el('div', '', 'update-tools');
      addInvite(tools,ctx,task,update);
      if(permitted(ctx.member,'boss'))tools.append(attentionButton(ctx,update,false));
      if(owns(ctx.member,update)||permitted(ctx.member,'others'))tools.append(edit);
      header.append(tools);
    }
    entry.append(header);
    const thread=el('div','','history-thread');
    markers(index?thread:entry,ctx,task,update.Update_ID);
    if(thread.querySelector('.pm-marker.gold'))entry.append(thread);
    const details = el('div', '', 'update-details');
    for (const [kind, label, value] of [
      ['fact', '客观事实', update.Fact],
      ['impact', '影响评估', update.Impact],
      ['next', '下一步行动', update.Next_Step]
    ]) {
      if (!value?.trim()) continue;
      const section = el('div', '', 'update-detail');
      section.dataset.kind = kind;
      const heading = el('h3', label, 'update-detail-label');
      heading.append(el('span', kind.toUpperCase(), 'update-label-en'));
      section.append(heading, el('p', value));
      details.append(section);
    }
    if (details.childElementCount) entry.append(details);
    const resources = model.related('Update', update.Update_ID);
    const media=el('section','','history-media');
    const count=resources.length+imageUrls(update.Image_URL).length;
    if(count||update.Image_Description){
      media.append(el('h3','相关资料'+(count?' · '+count:'')));
      entry.append(media);
    }
    if(update.Image_URL)media.append(photos(update,'Update'));
    if (update.Image_Description) media.append(el('p', update.Image_Description, 'muted'));
    if (resources.length) media.append(linkedResources(ctx, resources, update));
    for(const link of media.querySelectorAll('.linked-resource-name a'))link.title=link.href;
    const preview=media.querySelector(':scope > .drawer-image-button');
    if(preview){
      preview.setAttribute('aria-label','查看图片');
      preview.title='查看图片';
      if(preview.lastChild?.nodeType===Node.TEXT_NODE)preview.lastChild.remove();
    }
    if(thread.childElementCount&&!thread.parentNode)entry.append(thread);
    if (!ctx.readOnly) {
      const tools = el('div', '', 'update-actions');
      tools.append(
        button('邮件通知', () => ctx.openMention(update)),
        button('编辑动态图片', () => ctx.openUpdateEditor(update,'image')),
        button('挂接动态报告', () => ctx.openUpdateEditor(update,'attach'), 'update-attach')
      );
      if(index){
        ['邮件通知','图片','挂接报告'].forEach((title,i)=>{
          const action=tools.children[i];
          action.title=action.textContent;
          action.textContent=title;
        });
      }
      if(!owns(ctx.member,update)&&!permitted(ctx.member,'others'))tools.children[1].remove();
      if(!permitted(ctx.member,'mail'))tools.children[0].remove();
      if(permitted(ctx.member,'conclusion'))pinButton(ctx,task,update,tools);
      if(ctx.mode==='gas'&&ctx.snapshot.updateRevisions&&owns(ctx.member,update)&&!update._sync)tools.append(button('撤回',async()=>{
        if(!confirm('撤回这条动态？原任务进度及已发邮件保持不变。管理员可在回收站恢复。'))return;
        try{await ctx.activityCall('withdrawUpdate',{Update_ID:update.Update_ID,expected:ctx.snapshot.updateRevisions?.[update.Update_ID]});}
        catch(e){ctx.notify(e.message);}
      }));
      entry.append(tools);
      const receipts = receiptsByUpdate.get(update.Update_ID);
      if(ctx.mode==='gas'&&permitted(ctx.member,'mail')&&ctx.snapshot.activity?.guide?.mailConversations&&update.Task_ID&&!update._sync)tools.append(button('邮件会话',()=>conversations(ctx,update)));
      if (receipts?.length) tools.append(notificationBadge(receipts));
    }
    list.append(entry);
  }
  body.append(list);
  if(ctx.current&&permitted(ctx.member,'pdf'))body.append(exportPanel(ctx,task));
  return body;
}

