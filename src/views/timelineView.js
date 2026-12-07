import { isClosed, isOverdue, percent, STATUS_LABEL, timelineEvents, today } from '../model.js';
import { tabs } from '../forms.js';
import { badge, button, dropdown, el, heading, panel, unique } from '../ui.js';

// The adapter accepts normalized timeline records when Calendar integration is added.
export function calendarEvents(events) {
  return events.map(event => ({ summary: event.title, start: { date: event.date },
    projectId: event.projectId, taskId: event.task?.Task_ID || '' }));
}

function deadlineView(ctx) {
  const state = ctx.state.timeline ||= { month: '', kind: '', warning: '' };
  const content = el('div', '', 'view-stack');
  const events = timelineEvents(ctx.model);
  const months = unique(events.map(event => event.date.slice(0, 7)));
  const sprint = el('div', '', 'timeline-months');
  const rows = el('div');
  const frame = el('div', '', 'filters');
  function draw() {
    const counts = new Map(months.map(month => [month, events.filter(event => event.date.startsWith(month)).length]));
    const max = Math.max(1, ...counts.values());
    const monthButtons = months.map(month => {
      const count = counts.get(month);
      const monthButton = button(month + ' · ' + count, () => {
        state.month = state.month === month ? '' : month;
        monthControl.querySelector('select').value = state.month;
        draw();
      }, 'month-chip');
      monthButton.setAttribute('aria-pressed', String(state.month === month));
      const bar = el('span', '', 'month-track');
      const fill = el('span');
      fill.style.width = (count / max * 100) + '%';
      bar.append(fill);
      monthButton.append(bar);
      return monthButton;
    });
    sprint.replaceChildren(...monthButtons);
    const visible = events.filter(event => (!state.month || event.date.startsWith(state.month)) &&
      (!state.kind || state.kind === event.kind) && (!state.warning || event.overdue));
    rows.replaceChildren();
    for (const month of months) {
      const group = visible.filter(event => event.date.startsWith(month));
      if (!group.length) continue;
      const list = el('section', '', 'history-rail');
      list.append(el('h3', month, 'mono'));
      for (const event of group) {
        const item = el('article', '', 'timeline-item');
        item.dataset.milestone = String(event.kind === '里程碑');
        item.dataset.overdue = String(event.overdue);
        item.append(el('time', event.date, 'mono'), badge(event.kind),
          el('span', ctx.model.projectById.get(event.projectId)?.Project_Code || '', 'mono'),
          event.task ? button(event.title, () => ctx.openTask(event.task.Task_ID), 'text-button') : el('strong', event.title));
        if (event.overdue) item.append(badge('已逾期', 'risk'));
        else if (event.date === today()) item.append(badge('今日到期', 'warn'));
        list.append(item);
      }
      rows.append(list);
    }
    if (!visible.length) rows.append(el('p', '暂无符合筛选条件的事项', 'muted'));
  }
  if (state.month && !months.includes(state.month)) state.month = '';
  const monthControl = dropdown('月份', [['', '全部'], ...months], value => { state.month = value; draw(); }, state.month);
  frame.append(monthControl,
    dropdown('事项类型', [['', '全部'], '项目目标', '里程碑', '任务截止'], value => { state.kind = value; draw(); }, state.kind),
    dropdown('预警', [['', '全部'], ['overdue', '仅逾期']], value => { state.warning = value; draw(); }, state.warning));
  draw();
  content.append(panel('截止日期分布', [months.length ? sprint : el('p', '暂无日期', 'muted')]), frame, panel('', [rows]));
  return content;
}

const DAY = 86400000;
const isoDay = day => new Date(day * DAY).toISOString().slice(0, 10);

function dateDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)) return null;
  const date = value.slice(0, 10);
  const number = Date.parse(date) / DAY;
  return Number.isInteger(number) && isoDay(number) === date ? number : null;
}

export function taskSpan(task) {
  const start = dateDay(task.Start_Date);
  const end = dateDay(task.Due_Date);
  if (start === null && end === null) return { note: '未填写起止日期' };
  if (start !== null && end !== null && end < start) return { note: '截止早于开始' };
  return { start: start ?? end, end: end ?? start, complete: start !== null && end !== null,
    note: start === null ? '缺开始日期' : end === null ? '缺截止日期' : '' };
}

export function peakOverlap(rows) {
  const changes = new Map();
  for (const { task, span } of rows) {
    if (isClosed(task) || !span.complete) continue;
    changes.set(span.start, (changes.get(span.start) || 0) + 1);
    changes.set(span.end + 1, (changes.get(span.end + 1) || 0) - 1);
  }
  let active = 0;
  let peak = 0;
  let day = null;
  for (const [date, change] of [...changes].sort(([a], [b]) => a - b)) {
    active += change;
    if (active > peak) { peak = active; day = date; }
  }
  return { count: peak, day };
}

function ganttView(ctx, state) {
  const content = el('div', '', 'view-stack');
  const controls = el('div', '', 'gantt-controls');
  const groupControls = el('div', '', 'gantt-control-set');
  const zoomControls = el('div', '', 'gantt-control-set');
  const results = el('div');
  const currentDate = today();
  const currentDay = dateDay(currentDate);
  const people = new Map(ctx.model.people.map(person => [String(person.DRI_ID || ''), person.DRI_Name]));
  const entries = ctx.model.tasks.map(task => ({
    task, span: taskSpan(task), overdue: isOverdue(task, currentDate),
    project: ctx.model.projectById.get(task.Project_ID)?.Project_Code || task.Project_ID || '未分配项目',
    dri: (task.DRI_ID && people.get(String(task.DRI_ID))) || String(task.DRI || '').trim() || '未分配',
    category: String(task.Category || '').trim() || '未分类'
  }));
  const categories = new Map(ctx.model.categories.map((name, index) => [name, index]));
  let scroller;
  function showToday() {
    const marker = scroller?.querySelector('.gantt-today-label');
    if (marker) scroller.scrollLeft += marker.getBoundingClientRect().left - scroller.getBoundingClientRect().left -
      scroller.querySelector('.gantt-fixed').offsetWidth - 32;
  }
  const jump = button('定位今天', showToday, 'primary');

  function choices(key, options, label) {
    const group = tabs(options, state[key], value => {
      state[key] = value;
      [...group.children].forEach((control, index) =>
        control.setAttribute('aria-pressed', String(options[index][0] === value)));
      draw();
    });
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    return group;
  }

  function draw() {
    const scrollLeft = scroller?.scrollLeft || 0;
    const scrollTop = scroller?.scrollTop || 0;
    const rows = entries.filter(row => state.filter === 'overdue' ? row.overdue :
      state.filter !== 'open' || !isClosed(row.task));
    jump.disabled = !rows.length;
    if (!rows.length) {
      results.replaceChildren(el('p', '暂无符合筛选条件的任务', 'empty'));
      scroller = null;
      return;
    }
    const groups = new Map();
    let first = currentDay - 7;
    let last = currentDay + 14;
    for (const row of rows) {
      if (row.span.start !== undefined) {
        first = Math.min(first, row.span.start);
        last = Math.max(last, row.span.end);
      }
      const key = state.group === 'project' ? row.task.Project_ID || row.project : row[state.group];
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    const days = last - first + 1;
    const pixels = Math.min(state.zoom === 'detail' ? 22 : 14, 12000 / days);
    const scale = 100 / days;
    const x = date => (date - first) * scale;
    const todayX = x(currentDay + .5);
    const table = el('table', '', 'gantt-table');
    table.dataset.zoom = state.zoom;
    table.style.setProperty('--gantt-width', Math.max(490, days * pixels) + 'px');
    table.style.setProperty('--gantt-today', todayX + '%');
    const head = table.createTHead().insertRow();
    const label = el('th', '任务 / 起止日期', 'gantt-fixed');
    label.scope = 'col';
    const dates = el('th', '', 'gantt-axis');
    dates.scope = 'col';
    const tick = (day, title, className) => {
      const node = el('span', title, className + ' mono');
      node.style.left = x(day) + '%';
      dates.append(node);
    };
    const step = Math.max(7, Math.ceil(56 / (pixels * 7)) * 7);
    const monday = first + (7 - ((first + 3) % 7 + 7) % 7) % 7;
    table.style.setProperty('--gantt-week', (step * scale) + '%');
    table.style.setProperty('--gantt-week-offset', x(monday) + '%');
    for (let day = monday; day <= last; day += step) tick(day, isoDay(day).slice(5), 'gantt-week-label');
    const monthStride = Math.max(1, Math.ceil(80 / (30 * pixels)));
    const month = new Date(first * DAY);
    month.setUTCDate(1);
    while (month.getTime() / DAY <= last) {
      tick(Math.max(first, month.getTime() / DAY), month.toISOString().slice(0, 7), 'gantt-month-label');
      month.setUTCMonth(month.getUTCMonth() + monthStride);
    }
    tick(currentDay + .5, '今天 ' + currentDate.slice(5), 'gantt-today-label');
    dates.setAttribute('aria-label', '时间范围 ' + isoDay(first) + ' 至 ' + isoDay(last));
    head.append(label, dates);
    const ordered = [...groups.values()].sort((a, b) => {
      const aName = a[0][state.group], bName = b[0][state.group];
      if (state.group === 'category') {
        const order = (categories.get(aName) ?? Infinity) - (categories.get(bName) ?? Infinity);
        if (order) return order;
      }
      return aName.localeCompare(bName, 'zh-CN');
    });
    for (const items of ordered) {
      const body = table.createTBody();
      const group = body.insertRow();
      group.className = 'gantt-group';
      const title = el('th', items[0][state.group] + ' · ' + items.length + ' 项', 'gantt-fixed');
      const track = group.insertCell();
      track.className = 'gantt-track';
      group.prepend(title);
      if (state.group === 'dri' && items[0].dri !== '未分配') {
        const peak = peakOverlap(items);
        if (peak.count >= 2) title.append(badge('峰值 ' + peak.count + ' 项 · ' + isoDay(peak.day).slice(5),
          peak.count >= 4 ? 'risk' : 'warn'));
      }
      items.sort((a, b) => (a.span.start ?? Infinity) - (b.span.start ?? Infinity) ||
        (a.span.end ?? Infinity) - (b.span.end ?? Infinity));
      for (const item of items) {
        const { task, span } = item;
        const row = body.insertRow();
        row.className = 'gantt-task';
        const name = row.insertCell();
        name.className = 'gantt-fixed';
        const period = [task.Start_Date, task.Due_Date].map(value => dateDay(value) === null ? '—' : String(value).slice(0, 10)).join(' → ');
        const taskButton = button(task.Task_Name, () => ctx.openTask(task.Task_ID), 'text-button gantt-title');
        taskButton.title = task.Task_Name;
        const meta = el('div', '', 'gantt-meta mono');
        const owner = el('span', [item.project, item.dri].join(' · '));
        owner.title = owner.textContent;
        const shortPeriod = span.complete ? isoDay(span.start).slice(5) + '～' + isoDay(span.end).slice(5) :
          [span.start === undefined ? '' : isoDay(span.start).slice(5), span.note].filter(Boolean).join(' · ');
        const dateLabel = el('span', shortPeriod);
        dateLabel.title = [period, span.note].filter(Boolean).join(' · ');
        meta.append(owner, dateLabel);
        name.append(taskButton, meta);
        const timeline = row.insertCell();
        timeline.className = 'gantt-track';
        if (span.start === undefined) continue;
        const progress = percent(task.Progress);
        const bar = button('', () => ctx.openTask(task.Task_ID),
          'gantt-bar' + (span.complete ? '' : ' gantt-date-point'));
        bar.dataset.tone = task.Status === 'Done' ? 'good' :
          task.Status === 'Cancelled' ? 'muted' : task.Status === 'Blocked' || item.overdue ? 'risk' : 'info';
        bar.style.left = x(span.start + (span.complete ? 0 : .5)) + '%';
        if (span.complete) bar.style.width = ((span.end - span.start + 1) * scale) + '%';
        const description = [task.Task_Name, period, progress + '%', STATUS_LABEL[task.Status] || task.Status,
          item.overdue ? '已逾期' : '', span.note].filter(Boolean).join(' · ');
        bar.title = description;
        bar.setAttribute('aria-label', description);
        if (span.complete) {
          const fill = el('span', '', 'gantt-fill');
          fill.style.width = progress + '%';
          bar.append(fill, el('span', progress + '% · ' + item.dri, 'gantt-percent mono'));
        }
        timeline.append(bar);
      }
    }
    scroller = el('div', '', 'gantt-scroll');
    scroller.tabIndex = 0;
    scroller.setAttribute('aria-label', '任务甘特图，可横向滚动');
    scroller.append(table);
    results.replaceChildren(scroller);
    scroller.scrollLeft = scrollLeft;
    scroller.scrollTop = scrollTop;
  }

  groupControls.append(el('span', '分组维度', 'gantt-control-label mono'),
    choices('group', [['project', '按项目'], ['dri', '按 DRI'], ['category', '按分类']], '分组维度'),
    choices('filter', [['', '全部任务'], ['open', '仅未完成'], ['overdue', '仅逾期']], '任务筛选'));
  zoomControls.append(el('span', '时间刻度', 'gantt-control-label mono'),
    choices('zoom', [['standard', '标准'], ['detail', '放大看细节']], '时间刻度'), jump);
  controls.append(groupControls, zoomControls);
  draw();
  content.append(controls, results);
  return content;
}

export function renderTimeline(ctx) {
  const state = ctx.state.timelineView ||= { mode: 'gantt', group: 'project', filter: '', zoom: 'standard' };
  const content = el('div', '', 'view-stack');
  const toolbar = el('div');
  const body = el('div');
  const views = [['gantt', '甘特跨度图'], ['deadlines', '截止日期']];
  function select(mode) {
    state.mode = mode;
    toolbar.replaceChildren(tabs(views, mode, select));
    body.replaceChildren(mode === 'gantt' ? ganttView(ctx, state) : deadlineView(ctx));
  }
  select(state.mode);
  content.append(heading('项目时间轴'), toolbar, body);
  return { content };
}

