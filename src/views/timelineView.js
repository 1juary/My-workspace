import { timelineEvents, today } from '../model.js';
import { badge, button, dropdown, el, heading, panel, unique } from '../ui.js';

// The adapter accepts normalized timeline records when Calendar integration is added.
export function calendarEvents(events) {
  return events.map(event => ({ summary: event.title, start: { date: event.date },
    projectId: event.projectId, taskId: event.task?.Task_ID || '' }));
}

export function renderTimeline(ctx) {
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
  content.append(heading('项目时间轴'), panel('截止日期分布', [months.length ? sprint : el('p', '暂无日期', 'muted')]), frame, panel('', [rows]));
  return { content };
}

