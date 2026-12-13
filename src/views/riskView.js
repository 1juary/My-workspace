import { STATUS, STATUS_LABEL, riskRows, isClosed, isOverdue, yes } from '../model.js';
import { badge, button, dropdown, el, heading, panel } from '../ui.js';

export function renderRisk(ctx) {
  const state = ctx.state.risk ||= { type: '', status: '', level: '' };
  const content = el('div', '', 'view-stack');
  const results = el('div', '', 'radar-grid');
  const filters = el('div', '', 'filters');
  const risks = riskRows(ctx.model);
  function draw() {
    const rows = risks.filter(row => (!state.type || state.type === row.type) &&
      (!state.status || (state.status === 'active' ? !isClosed({ Status: row.status }) : state.status === row.status)) &&
      (!state.level || state.level === (row.task ? 'task' : 'project')));
    results.replaceChildren(...rows.map(row => {
      const card = el('article', '', 'radar-card');
      const meta = el('div', '', 'actions');
      meta.append(badge(row.type, row.type === 'Blocker' ? 'risk' : 'warn'),
        el('span', ctx.model.projectById.get(row.projectId)?.Project_Code || '', 'mono'),
        el('span', STATUS_LABEL[row.status] || row.status, 'muted'));
      const action = button('流转', () => ctx.openCapture('Update', { task: row.task, projectId: row.projectId,
        risk: { type: row.type, fact: row.task ? '' : row.title, impact: row.impact, next: row.next, flow: true } }));
      card.append(meta, el('h3', row.title));
      if (row.impact) card.append(el('p', '影响 · ' + row.impact, 'risk-fact'));
      if (row.next) card.append(el('p', '下一步 · ' + row.next, 'risk-next'));
      if (row.task) card.append(button('打开任务', () => ctx.openTask(row.task.Task_ID), 'text-button'));
      card.append(action);
      return card;
    }));
    if (!rows.length) results.append(el('p', '暂无符合筛选条件的风险', 'muted'));
  }
  function filter(label, name, options) {
    return dropdown(label, options, value => { state[name] = value; draw(); }, state[name]);
  }
  filters.append(filter('信号类型', 'type', [['', '全部'], 'Risk', 'Blocker']),
    filter('状态', 'status', [['', '全部'], ['active', '待处理'], ...STATUS.map(status => [status, STATUS_LABEL[status]])]),
    filter('来源', 'level', [['', '全部'], ['task', '任务'], ['project', '项目动态']]));
  const stats = el('div', '', 'metrics');
  const active = risks.filter(row => !isClosed({ Status: row.status }));
  for (const [label, value] of [
    ['阻塞', active.filter(row => row.type === 'Blocker').length],
    ['风险', active.filter(row => row.type === 'Risk').length],
    ['BOSS 关注', active.filter(row => yes(row.task?.Boss_Attention) || yes(row.update?.Boss_Attention)).length],
    ['逾期任务', ctx.model.tasks.filter(task => isOverdue(task)).length]
  ]) {
    const metric = el('div', '', 'metric');
    metric.append(el('span', label), el('strong', String(value)));
    stats.append(metric);
  }
  draw();
  content.append(heading('Risk Center', [button('追加风险动态', () => ctx.openCapture('Update',
    { risk: { type: 'Risk' }, projectId: ctx.scope }), 'primary')]), stats, filters, panel('', [results]));
  return { content };
}

