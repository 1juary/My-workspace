import { isClosed, isOverdue, percent, STATUS_LABEL, today } from '../model.js';
import { button, el } from '../ui.js';

const dayMs = 86400000;
const time = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? Date.parse(value) : NaN;
const tones = { done: '#256D4B', overdue: '#C44536', open: '#C2781A', milestone: '#F2CF4D', target: '#181714' };
const filters = [
  ['all', '全部'], ['overdue', '仅逾期'], ['open', '未完成'], ['milestone', '仅里程碑']
];

function svgNode(tag, attributes = {}, label) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (label) node.textContent = label;
  return node;
}

function interactive(node, label, action) {
  node.setAttribute('role', 'button');
  node.setAttribute('tabindex', '0');
  node.setAttribute('aria-label', label);
  node.addEventListener('click', action);
  node.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    action();
  });
}

export function flightDeck(projects, state, openTask) {
  const root = el('section', '', 'panel flight-deck');
  const heading = el('header', '', 'flight-header');
  const title = el('div', '', 'actions');
  title.append(el('span', 'FLIGHT-DECK', 'flight-tag'), el('h2', '全项目进度轨道 · 任务脉冲时间轴'));
  const controls = el('div', '', 'actions');
  const clear = button('取消项目聚焦', () => focusProject(''));
  const filterGroup = el('div', '', 'flight-filters');
  filterGroup.setAttribute('role', 'group');
  filterGroup.setAttribute('aria-label', '节点筛选');
  const filterButtons = filters.map(([key, label]) => button(label, () => { state.filter = key; draw(); }));
  filterGroup.append(...filterButtons);
  controls.append(clear, filterGroup);
  heading.append(title, controls);
  const chart = el('div', '', 'flight-chart');
  const footer = el('footer', '', 'flight-footer');
  for (const [key, label] of [['done', '已完成'], ['open', '未完成'], ['overdue', '已逾期'],
    ['milestone', '里程碑'], ['target', '项目目标日']]) {
    const item = el('span', '', 'flight-legend');
    const mark = el('span', '', 'flight-mark ' + key);
    mark.style.backgroundColor = tones[key];
    item.append(mark, el('span', label));
    footer.append(item);
  }
  root.append(heading, chart, footer);
  if (!projects.some(({ project }) => project.Project_ID === state.project)) state.project = '';

  const code = project => project.Project_Code || project.Project_Name || project.Project_ID;
  const day = today();
  const now = time(day);
  const dates = [now, ...projects.flatMap(({ project, tasks }) =>
    [time(project.Target_Date), ...tasks.map(task => time(task.Due_Date))])].filter(Number.isFinite);
  const min = Math.min(...dates) - 10 * dayMs;
  const max = Math.max(...dates) + 10 * dayMs;
  const width = 1240, left = 152, right = 36, top = 36, bottom = 33;
  const x = ms => left + (ms - min) / (max - min) * (width - left - right);
  const projectButtons = [];

  function focusProject(id) {
    state.project = state.project === id ? '' : id;
    draw();
  }
  function draw() {
    clear.hidden = !state.project;
    filterButtons.forEach((item, i) => item.setAttribute('aria-pressed',
      String(filters[i][0] === (state.filter || 'all'))));
    for (const [id, control] of projectButtons) control.setAttribute('aria-pressed', String(id === state.project));
    if (!projects.length) {
      chart.replaceChildren(el('p', '暂无项目排期', 'muted'));
      return;
    }
    const lanes = projects.map(({ project, tasks, done, overdue }) => {
      const buckets = new Map();
      for (const task of tasks) {
        const due = time(task.Due_Date);
        if (!Number.isFinite(due)) continue;
        const col = Math.round(x(due) / 11) * 11;
        if (!buckets.has(col)) buckets.set(col, []);
        buckets.get(col).push(task);
      }
      return { project, buckets, done, overdue, total: tasks.length,
        height: Math.max(74, 26 + 11 * Math.max(0, ...Array.from(buckets.values(), items => items.length))) };
    });
    const height = top + bottom + lanes.reduce((sum, lane) => sum + lane.height, 0);
    const svg = svgNode('svg', { viewBox: `0 0 ${width} ${height}`, class: 'flight-svg', 'aria-label': '按项目与任务截止日期排列的星轨时间轴' });
    const add = (tag, attrs, label, parent = svg) => {
      const element = svgNode(tag, attrs, label);
      parent.append(element);
      return element;
    };
    const line = (x1, y1, x2, y2, cls, parent) => add('line', { x1, y1, x2, y2, class: cls }, '', parent);
    const nowX = x(now);
    add('rect', { x: left, y: top, width: nowX - left, height: height - top - bottom, class: 'flight-past' });
    const month = new Date(min);
    month.setUTCDate(1);
    const monthStep = Math.max(1, Math.ceil((max - min) / (240 * dayMs)));
    while (month.getTime() <= max) {
      const ms = month.getTime();
      if (ms >= min) {
        line(x(ms), top, x(ms), height - bottom, 'flight-gridline');
        add('text', { x: x(ms) + 4, y: height - 10, class: 'flight-meta' }, month.toISOString().slice(0, 7));
      }
      month.setUTCMonth(month.getUTCMonth() + monthStep);
    }
    line(nowX, 25, nowX, height - bottom, 'flight-today');
    add('rect', { x: nowX - 43, y: 4, width: 86, height: 20, rx: 3, class: 'flight-today-tag' });
    add('text', { x: nowX, y: 18, 'text-anchor': 'middle', class: 'flight-today-label' }, 'TODAY ' + day.slice(5));
    let offset = top;
    for (const { project, buckets, done, overdue, total, height: rowHeight } of lanes) {
      const center = offset + rowHeight / 2;
      const selected = !state.project || state.project === project.Project_ID;
      const group = add('g', { class: selected ? 'flight-lane' : 'flight-lane muted-lane' });
      line(0, offset, width, offset, 'flight-divider');
      const label = add('g', { class: 'flight-control flight-lane-label' }, '', group);
      add('rect', { x: 0, y: center - 22, width: left - 6, height: 44, fill: 'transparent' }, '', label);
      add('text', { x: 7, y: center - 3, class: 'flight-project-label' }, [...code(project)].slice(0, 12).join(''), label);
      add('text', { x: 7, y: center + 14, class: 'flight-meta' },
        [project.Project_Phase, done + '/' + total, overdue ? '逾期 ' + overdue : ''].filter(Boolean).join(' · '), label);
      interactive(label, '聚焦 ' + code(project), () => {
        focusProject(project.Project_ID);
        [...chart.querySelectorAll('.flight-lane-label')]
          .find(node => node.getAttribute('aria-label') === '聚焦 ' + code(project))?.focus();
      });
      label.setAttribute('aria-pressed', String(state.project === project.Project_ID));
      const target = time(project.Target_Date);
      const last = Math.max(nowX, ...buckets.keys(), Number.isFinite(target) ? x(target) : 0);
      line(left, center, last + 4, center, 'flight-spine', group);
      if (Number.isFinite(target)) {
        const dot = add('g', {}, '', group);
        add('circle', { cx: x(target), cy: center, r: 7, fill: '#FAF8F4', stroke: tones.target }, '', dot);
        add('circle', { cx: x(target), cy: center, r: 2.5, fill: tones.overdue }, '', dot);
        add('title', {}, code(project) + ' · 目标交付日 ' + project.Target_Date, dot);
      }
      for (const [col, tasks] of buckets) {
        tasks.forEach((task, index) => {
          const y = center + (index - (tasks.length - 1) / 2) * 11;
          const late = isOverdue(task, day);
          const milestone = task.Task_Type === 'Milestone';
          const visible = selected && (state.filter === 'overdue' ? late
            : state.filter === 'open' ? !isClosed(task)
            : state.filter === 'milestone' ? milestone : true);
          const fill = milestone ? tones.milestone : task.Status === 'Done' ? tones.done : late ? tones.overdue : tones.open;
          const dot = milestone
            ? add('rect', { x: col - 4, y: y - 4, width: 8, height: 8, transform: `rotate(45 ${col} ${y})`, stroke: tones.target, fill }, '', group)
            : add('circle', { cx: col, cy: y, r: late ? 4.8 : 4.2, fill, stroke: '#F4F1EB' }, '', group);
          dot.setAttribute('class', visible ? 'flight-point flight-control' : 'flight-point is-dimmed');
          const tip = [task.Task_Name, task.Task_ID, STATUS_LABEL[task.Status] || task.Status,
            task.DRI, '进度 ' + percent(task.Progress) + '%', '截止 ' + task.Due_Date, late ? '已逾期' : ''].filter(Boolean).join(' · ');
          if (visible) {
            add('title', {}, tip, dot);
            interactive(dot, tip, () => openTask(task.Task_ID));
          }
        });
      }
      offset += rowHeight;
    }
    chart.replaceChildren(svg);
  }
  draw();
  return { root, focusProject, registerProjectButton(id, control) {
    projectButtons.push([id, control]);
    control.setAttribute('aria-pressed', String(id === state.project));
  } };
}
