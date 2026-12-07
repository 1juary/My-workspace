import { COLORS, STATUS, STATUS_LABEL, activeLoad, driLoads, reportSnapshot, yes } from '../model.js';
import { METRICS, UPDATE_HEADERS, loadLibrary, saveExcel, saveMarkdown } from '../export.js';
import { shareUrl } from '../share.js';
import { badge, button, dialog, el, heading, panel, projectHealthCard, table } from '../ui.js';

export function reportCards(report) {
  const grid = el('div', '', 'metrics');
  METRICS.forEach((label, index) => {
    const card = el('div', '', 'metric');
    card.append(el('span', label), el('strong', String(report.metrics[index])));
    grid.append(card);
  });
  return grid;
}

export function reportSections(report) {
  const projects = el('div', '', 'project-grid');
  for (const row of report.projects) projects.append(projectHealthCard(row));
  if (!projects.childElementCount) projects.append(el('p', '暂无项目', 'empty'));
  const radar = el('div', '', 'radar-grid');
  for (const [date, project, type, fact, impact, next] of report.risks) {
    const card = el('article', '', 'radar-card');
    const top = el('div', '', 'heading');
    top.append(badge(type, type === 'Blocker' ? 'risk' : 'warn'), el('span', [project, date].filter(Boolean).join(' · '), 'mono'));
    card.append(top, el('h3', fact));
    if (impact) card.append(el('p', '影响 · ' + impact, 'risk-fact'));
    if (next) card.append(el('p', '下一步 · ' + next, 'risk-next'));
    radar.append(card);
  }
  if (!radar.childElementCount) radar.append(el('p', '暂无已发布的管理层关注事项', 'empty'));
  const updates = table(UPDATE_HEADERS, report.updates, '暂无已发布动态');
  updates.classList.add('report-updates-table');
  return [
    reportCards(report),
    panel('项目健康度', [projects]),
    panel('管理层风险雷达', [radar]),
    panel('已发布动态', [updates])
  ];
}

export function renderBoss(ctx) {
  const { model, notify } = ctx;
  const report = reportSnapshot(model);
  const charts = [];
  let alive = true;
  const content = el('div', '', 'view-stack');
  const excel = button('导出 Excel', async () => {
    excel.disabled = true;
    try { await saveExcel(report); } catch (error) { notify(error.message); }
    finally { excel.disabled = false; }
  });
  const share = button('生成汇报链接', () => {
    try {
      const url = shareUrl(report);
      const body = el('div', '', 'view-stack');
      const field = el('input');
      field.value = url;
      field.readOnly = true;
      field.setAttribute('aria-label', '汇报链接');
      const copy = button('复制链接', async () => {
        try { await navigator.clipboard.writeText(url); notify('已复制汇报链接'); }
        catch { field.select(); notify('请复制选中的链接'); }
      }, 'primary');
      body.append(el('p', '链接包含当前项目统计和已发布动态。持有链接的人可查看此快照。', 'muted'), field, copy);
      if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
        body.append(el('p', '当前为本机预览。云端部署后，从正式地址生成可转发的链接。', 'muted'));
      }
      dialog('只读汇报链接', body);
    } catch (error) { notify(error.message); }
  });
  const [, , risks, updates] = reportSections(report);
  const entries = model.updates.filter(update => yes(update.Boss_Attention) || ['Risk', 'Blocker'].includes(update.Update_Type));
  const draftCount = entries.filter(update => update.Publish_Status !== 'Published').length;
  if (draftCount) risks.append(el('p', '另有 ' + draftCount + ' 条待发布事项', 'muted'));
  const chartGrid = el('div', '', 'chart-grid');
  const load = driLoads(model).filter(row => activeLoad(row) || Object.values(row.counts).some(Boolean)).slice(0, 10);
  const counts = STATUS.map(status => model.tasks.filter(task => task.Status === status).length);
  const doughnut = el('canvas');
  doughnut.setAttribute('aria-label', '任务状态环形图');
  const stacked = el('canvas');
  stacked.setAttribute('aria-label', '负责人任务状态堆叠图');
  const statusBody = el('div', '', 'chart-area');
  const loadBody = el('div', '', 'chart-area');
  const completion = model.tasks.length ? Math.round((counts[STATUS.indexOf('Done')] || 0) / model.tasks.length * 100) : 0;
  statusBody.append(doughnut);
  loadBody.append(stacked);
  chartGrid.append(panel('任务状态', [statusBody, el('p', STATUS.map((status, i) => STATUS_LABEL[status] + ' ' + counts[i]).join(' · '), 'muted')]),
    panel('DRI 任务负荷', [loadBody, el('p', load.length ? load.map(row => row.DRI_Name + ' ' + activeLoad(row)).join(' · ') : '暂无任务', 'muted')]));
  const conclusion = el('p', '任务完成率 ' + completion + '% · 已完成 ' +
    counts[STATUS.indexOf('Done')] + '/' + model.tasks.length + ' 项 · 管理层关注 ' + report.risks.length + ' 条');
  content.append(heading('BOSS 汇报', [button('导出 Markdown', () => saveMarkdown(report)), excel, share]),
    panel('汇报摘要', [conclusion]), risks, chartGrid, updates);
  loadLibrary('Chart').then(Chart => {
    if (!alive || !content.isConnected) return;
    const options = { responsive: true, maintainAspectRatio: false, animation: false };
    const centerLabel = { id: 'completionLabel', afterDraw(chart) {
      const arc = chart.getDatasetMeta(0).data[0];
      if (!arc) return;
      const { ctx } = chart;
      ctx.save();
      ctx.font = '600 21px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#24211c';
      ctx.fillText(completion + '%', arc.x, arc.y);
      ctx.restore();
    } };
    if (counts.some(Boolean)) charts.push(new Chart(doughnut, { type: 'doughnut', plugins: [centerLabel],
      data: { labels: Object.values(STATUS_LABEL), datasets: [{ data: counts, backgroundColor: COLORS }] }, options: { ...options, cutout: "69%", plugins: { legend: { position: "right" } } } }));
    if (load.length) charts.push(new Chart(stacked, { type: 'bar',
      data: { labels: load.map(row => row.DRI_Name), datasets: STATUS.map((status, index) =>
        ({ label: STATUS_LABEL[status], data: load.map(row => row.counts[status] || 0), backgroundColor: COLORS[index] })) },
      options: { ...options, indexAxis: "y", scales: { x: { stacked: true, ticks: { precision: 0 } }, y: { stacked: true } } } }));
  }).catch(() => { chartGrid.querySelectorAll('.chart-area').forEach(node => { node.hidden = true; }); });
  return { content, cleanup() { alive = false; charts.forEach(chart => chart.destroy()); } };
}

