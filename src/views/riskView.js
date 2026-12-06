import { STATUS, STATUS_LABEL, riskRows, isClosed } from '../model.js';
import { badge, button, dropdown, el, heading, panel, table } from '../ui.js';

export function renderRisk(ctx) {
  const state = ctx.state.risk ||= { type: '', status: '', level: '' };
  const content = el('div', '', 'view-stack');
  const results = el('div');
  const filters = el('div', '', 'filters');
  const risks = riskRows(ctx.model);
  function draw() {
    const rows = risks.filter(row => (!state.type || state.type === row.type) &&
      (!state.status || (state.status === 'active' ? !isClosed({ Status: row.status }) : state.status === row.status)) &&
      (!state.level || state.level === (row.task ? 'task' : 'project')));
    results.replaceChildren(table(['风险 / 阻塞', '项目', '类型', '状态', '影响', '下一步', '操作'],
      rows.map(row => [
        row.task ? button(row.title, () => ctx.openTask(row.task.Task_ID), 'text-button') : row.title,
        ctx.model.projectById.get(row.projectId)?.Project_Code,
        badge(row.type, row.type === 'Blocker' ? 'risk' : 'warn'), STATUS_LABEL[row.status] || row.status,
        row.impact, row.next, button('流转', () => ctx.openCapture('Update', { task: row.task, projectId: row.projectId,
          risk: { type: row.type, fact: row.task ? '' : row.title, impact: row.impact, next: row.next, flow: true } }))
      ])));
  }
  function filter(label, name, options) {
    return dropdown(label, options, value => { state[name] = value; draw(); }, state[name]);
  }
  filters.append(filter('信号类型', 'type', [['', '全部'], 'Risk', 'Blocker']),
    filter('状态', 'status', [['', '全部'], ['active', '待处理'], ...STATUS.map(status => [status, STATUS_LABEL[status]])]),
    filter('来源', 'level', [['', '全部'], ['task', '任务'], ['project', '项目动态']]));
  draw();
  content.append(heading('Risk Center', [button('追加风险动态', () => ctx.openCapture('Update',
    { risk: { type: 'Risk' }, projectId: ctx.scope }), 'primary')]), filters, panel('', [results]));
  return { content };
}

