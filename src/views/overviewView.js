import { dataModel, isClosed, isOverdue, percent, riskRows, today } from '../model.js';
import { button, el } from '../ui.js';
import { flightDeck } from './flightDeck.js';

const dayMs = 86400000;
const roundPercent = (part, total) => total ? Math.round(part / total * 100) : 0;

export function overviewData(data, day = today()) {
  const model = dataModel(data);
  const first = new Date(Date.parse(day) - 6 * dayMs).toISOString().slice(0, 10);
  const last = new Date(Date.parse(day) + 7 * dayMs).toISOString().slice(0, 10);
  const stats = (tasks, updates) => ({
    total: tasks.length,
    done: tasks.filter(task => task.Status === 'Done').length,
    inProgress: tasks.filter(task => task.Status === 'In Progress').length,
    active: tasks.filter(task => !isClosed(task)).length,
    overdue: tasks.filter(task => isOverdue(task, day)).length,
    blocked: tasks.filter(task => task.Status === 'Blocked').length,
    alerts: tasks.filter(task => task.Status === 'Blocked' || isOverdue(task, day)).length,
    upcoming: tasks.filter(task => !isClosed(task) && task.Due_Date >= day && task.Due_Date <= last).length,
    updates: updates.length,
    recent: updates.filter(update => update.Update_Date >= first && update.Update_Date <= day).length,
    latest: updates[0]?.Update_Date || ''
  });
  const projects = model.projects.map(project => {
    const tasks = model.tasks.filter(task => task.Project_ID === project.Project_ID);
    return { project, tasks, ...stats(tasks, model.updates.filter(update => update.Project_ID === project.Project_ID)) };
  }).sort((a, b) => b.total - a.total);
  const phases = new Map();
  for (const { project } of projects) {
    const phase = project.Project_Phase || '未设阶段';
    phases.set(phase, (phases.get(phase) || 0) + 1);
  }
  return { ...stats(model.tasks, model.updates), projects, phases: Object.fromEntries(phases),
    risks: riskRows(model).filter(row => !isClosed({ Status: row.status })).length };
}

function bar(label, value, max, tone) {
  const track = el('span', '', 'overview-track');
  const fill = el('span', '', tone);
  fill.style.width = roundPercent(value, max) + '%';
  track.append(fill);
  track.setAttribute('aria-hidden', 'true');
  const row = el('span', '', 'overview-bar');
  row.append(el('span', label), track, el('strong', String(value), 'mono'));
  return row;
}

export function renderOverview(data, { openProject, openTask, state }) {
  if (!data) return { metrics: [], projects: [], active: 0, risks: 0 };
  const view = overviewData(data);
  const deck = flightDeck(view.projects, state, openTask);
  const completion = roundPercent(view.done, view.total);
  const summaries = [
    ['在册项目', view.projects.length, view.projects.filter(item => item.recent).length + ' 个近 7 日有动态'],
    ['任务总数', view.total, '进行中 ' + view.inProgress + ' · 已完成 ' + view.done],
    ['逾期 / 阻塞预警', view.alerts, '逾期 ' + view.overdue + ' · 阻塞 ' + view.blocked],
    ['动态记录', view.updates, '近 7 日新增 +' + view.recent],
    ['任务完成率', completion + '%', view.done + ' / ' + view.total + ' 项完成']
  ];
  const metrics = summaries.map(([label, value, detail], index) => {
    const card = el('div', '', 'metric overview-metric');
    if (index === 2 && view.alerts) card.classList.add('metric-alert');
    const number = el('strong', String(value));
    const previous = state.metricValues?.[index];
    if (previous !== undefined && previous !== value && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      number.animate([{ opacity: .45, transform: 'translateY(2px)' }, { opacity: 1, transform: 'none' }], 180);
    }
    card.append(el('span', label), number, el('small', detail));
    if (index === 4) {
      const progress = el('progress', '', 'metric-progress');
      progress.value = completion;
      progress.max = 100;
      progress.setAttribute('aria-label', '任务完成率');
      card.append(progress);
    }
    return card;
  });
  state.metricValues = summaries.map(([, value]) => value);
  const maxTasks = Math.max(1, ...view.projects.map(item => item.total));
  const maxRecent = Math.max(1, ...view.projects.map(item => item.recent));
  const projects = view.projects.map(item => {
    const project = item.project;
    const name = project.Project_Name || project.Project_Code || project.Project_ID;
    const displayName = [project.Project_Code !== name ? project.Project_Code : '', name].filter(Boolean).join(' · ');
    const card = el('article', '', 'overview-project');
    const title = el('span', '', 'overview-project-title');
    const focus = button(displayName, () => deck.focusProject(project.Project_ID), 'overview-focus');
    deck.registerProjectButton(project.Project_ID, focus);
    title.append(el('span', project.Project_ID, 'flight-tag'), focus,
      el('span', [project.Project_Phase, project.Project_Status].filter(Boolean).join(' · '), 'muted'));
    card.append(title);
    const owner = [project.Customer, project.Project_Owner].filter(Boolean).join(' · ');
    if (owner) card.append(el('span', owner, 'muted'));
    const avg = item.total ? Math.round(item.tasks.reduce((sum, task) => sum + percent(task.Progress), 0) / item.total) : 0;
    const segments = el('span', '', 'overview-health');
    segments.setAttribute('aria-label', '平均进度 ' + avg + '%');
    for (let i = 0; i < 10; i++) {
      segments.append(el('span', '', i < Math.round(item.done / Math.max(1, item.total) * 10) ? 'done'
        : i < Math.round(avg / 10) ? 'started' : ''));
    }
    card.append(segments);
    card.append(bar('任务体量', item.total, maxTasks, 'volume'),
      bar('近 7 日动态', item.recent, maxRecent, 'activity-fill'),
      el('span', '已完成 ' + item.done + '/' + item.total + ' · 最近动态 ' + (item.latest || '暂无'), 'muted'));
    const pulse = el('span', '逾期 ' + item.overdue + ' · 阻塞 ' + item.blocked + ' · 7 日内到期 ' + item.upcoming,
      item.alerts ? 'overview-pulse is-alert' : 'overview-pulse');
    if (project.Target_Date) pulse.append(' · 项目目标 ' + project.Target_Date);
    const end = el('div', '', 'actions overview-project-end');
    end.append(pulse, button('项目记录', () => openProject(project.Project_ID), 'text-button'));
    card.append(end);
    return card;
  });
  return { ...view, metrics, projects, deck: deck.root };
}
