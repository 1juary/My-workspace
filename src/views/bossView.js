import { COLORS, STATUS, STATUS_LABEL, activeLoad, driLoads, percent, reportSnapshot, yes } from '../model.js';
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

function executiveHero(report, completion, done) {
  const [, total, blocked, overdue] = report.metrics;
  const target = report.projects.map(row => row[4]).filter(day => day && day >= report.day).sort()[0];
  const hero = el('section', '', 'boss-hero');
  const summary = el('div');
  summary.append(el('span', 'EXECUTIVE VERDICT · ' + report.day, 'boss-eyebrow'),
    el('h2', total ? '整体完成 ' + completion + '%，' + overdue + ' 项任务逾期' : '当前范围暂无任务'),
    el('p', blocked + ' 项任务阻塞 · ' + report.risks.length + ' 条已发布关注事项'));
  const stats = el('div', '', 'boss-hero-stats');
  const readings = el('div', '', 'boss-readings');
  for (const [label, value] of [['任务完成率', completion + '%'], ['最近目标日', target || '待定'], ['已发布关注', String(report.risks.length)]]) {
    const reading = el('div');
    reading.append(el('span', label), el('strong', value, 'mono'));
    readings.append(reading);
  }
  const stack = el('div', '', 'boss-status-strip');
  const legend = el('div', '', 'actions boss-strip-legend');
  for (const [label, value, color] of [['已完成', done, 'done'], ['其他', total - done - overdue, 'other'], ['逾期', overdue, 'overdue']]) {
    const segment = el('span', '', color);
    segment.style.flexGrow = String(value);
    stack.append(segment);
    legend.append(el('span', label + ' ' + value));
  }
  stack.setAttribute('aria-hidden', 'true');
  stats.append(readings, stack, legend);
  hero.append(summary, stats);
  return hero;
}

function executiveRisks(report, draftCount) {
  const grid = el('div', '', 'boss-decisions');
  for (const [date, project, type, fact, impact, next] of report.risks) {
    const card = el('article', '', 'boss-decision');
    const meta = el('div', '', 'heading');
    const tags = el('div', '', 'actions');
    tags.append(badge(project || '项目'), badge(type || '关注', type === 'Blocker' ? 'risk' : 'warn'));
    meta.append(tags, el('span', date, 'mono muted'));
    card.append(meta, el('h3', fact || '关注事项'));
    if (next) {
      const ask = el('div', '', 'boss-ask');
      ask.append(el('strong', '下一步'), el('p', next));
      card.append(ask);
    }
    if (impact) {
      const context = el('details', '', 'boss-background');
      context.append(el('summary', '展开影响'), el('p', impact));
      card.append(context);
    }
    grid.append(card);
  }
  if (!report.risks.length) grid.append(el('p', '暂无已发布关注事项', 'muted'));
  const section = panel('管理层关注与协调事项 · ' + report.risks.length + ' 条', [grid]);
  if (draftCount) section.append(el('p', '另有 ' + draftCount + ' 条未发布记录', 'muted'));
  return section;
}

function projectScores(model, compact = false) {
  return model.projects.map(project => {
    const tasks = model.tasks.filter(task => task.Project_ID === project.Project_ID);
    const average = Math.round(tasks.reduce((sum, task) => sum + percent(task.Progress), 0) / Math.max(1, tasks.length));
    const latest = model.updates.find(update => update.Project_ID === project.Project_ID && update.Publish_Status === 'Published');
    const fact = String(latest?.Fact || '');
    const characters = Array.from(fact);
    return [average, compact && characters.length > 120 ? characters.slice(0, 120).join('') + '…' : fact];
  });
}

function recentMilestones(report) {
  const start = new Date(Date.parse(report.day) - 6 * 86400000).toISOString().slice(0, 10);
  return report.updates.filter(([day, , type]) => type === 'Milestone' && day >= start && day <= report.day)
    .map(([day, project, , fact]) => [day, project, fact]);
}

function topLoads(model) {
  return driLoads(model).filter(row => activeLoad(row) || Object.values(row.counts).some(Boolean)).slice(0, 10);
}

function loadValues(rows) {
  return rows.map(row => [String(row.DRI_Name || ''), ...STATUS.map(status => row.counts[status] || 0)]);
}

function drawLoadChart(Chart, canvas, rows) {
  return new Chart(canvas, {
    type: 'bar',
    data: {
      labels: rows.map(row => row[0]),
      datasets: STATUS.map((status, index) => ({
        label: STATUS_LABEL[status],
        data: rows.map(row => row[index + 1]),
        backgroundColor: COLORS[index]
      }))
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, indexAxis: 'y',
      scales: { x: { stacked: true, ticks: { precision: 0 } }, y: { stacked: true } }
    }
  });
}

export function bossShareSnapshot(model, report = reportSnapshot(model)) {
  return { ...report, updates: [], brief: { scores: projectScores(model, true),
    milestones: recentMilestones(report),
    loads: loadValues(topLoads(model))
  } };
}

function milestonesPanel(milestones) {
  const wins = el('ul', '', 'boss-milestones');
  for (const [day, project, fact] of milestones) {
    const item = el('li');
    item.append(el('small', [day, project].filter(Boolean).join(' · '), 'mono muted'), el('p', fact));
    wins.append(item);
  }
  return panel('近 7 日已发布里程碑', [milestones.length ? wins : el('p', '暂无已发布里程碑', 'muted')]);
}

export function bossBriefSections(report) {
  const done = report.projects.reduce((sum, row) => sum + row[6], 0);
  const completion = report.metrics[1] ? Math.round(done / report.metrics[1] * 100) : 0;
  const grid = el('div', '', 'chart-grid');
  const { milestones, loads, scores } = report.brief;
  const fallback = table(['DRI', ...STATUS.map(status => STATUS_LABEL[status])], loads, '暂无数据');
  const loadPanel = panel('DRI 任务负荷', [fallback]);
  if (loads.length) {
    const chartArea = el('div', '', 'chart-area');
    const canvas = el('canvas');
    canvas.setAttribute('aria-label', '负责人任务状态堆叠图');
    chartArea.append(canvas);
    loadLibrary('Chart').then(Chart => {
      if (!loadPanel.isConnected) return;
      fallback.before(chartArea);
      drawLoadChart(Chart, canvas, loads);
      fallback.hidden = true;
    }).catch(() => chartArea.remove());
  }
  grid.append(milestonesPanel(milestones), loadPanel);
  return [executiveHero(report, completion, done), executiveRisks(report, 0),
    executiveProjects(report, scores), grid];
}

function executiveProjects(report, projectSummaries, ctx) {
  const scores = el('div', '', 'boss-scorecards');
  report.projects.forEach(([code, name, phase, status, target, total, done, overdue], i) => {
    const [average, fact] = projectSummaries[i];
    const days = target ? Math.round((Date.parse(target) - Date.parse(report.day)) / 86400000) : NaN;
    const project = ctx?.model.projects[i];
    const card = project ? button('', () => ctx.selectProject(project.Project_ID), 'boss-scorecard') :
      el('article', '', 'boss-scorecard');
    if (project) card.setAttribute('aria-pressed', String(ctx.scope === project.Project_ID));
    const top = el('span', '', 'boss-score-top');
    top.append(el('strong', [code, name !== code ? name : ''].filter(Boolean).join(' · ')),
      badge(Number.isFinite(days) ? days < 0 ? '目标日已过' : 'T−' + days + ' 天' : '目标待定', days <= 10 ? 'warn' : ''));
    const middle = el('span', '', 'boss-score-main');
    const ring = el('span', '', 'boss-ring mono');
    ring.style.setProperty('--boss-progress', average + '%');
    ring.setAttribute('aria-label', '平均进度 ' + average + '%');
    ring.append(el('strong', average + '%'));
    const details = el('span', '', 'boss-score-details');
    details.append(el('span', [phase, status].filter(Boolean).join(' · '), 'muted'),
      el('span', '已完成 ' + done + '/' + total + ' · 逾期 ' + overdue),
      el('span', '目标日 ' + (target || '待定'), 'mono muted'));
    middle.append(ring, details);
    card.append(top, middle, el('span', fact || '暂无已发布动态', 'boss-score-note'));
    scores.append(card);
  });
  if (!report.projects.length) scores.append(el('p', '暂无项目', 'muted'));
  return panel('各项目战报速览', [scores]);
}

export function renderBoss(ctx) {
  const { model, notify } = ctx;
  const report = reportSnapshot(model);
  const charts = [];
  let alive = true;
  const content = el('div', '', 'view-stack boss-brief');
  const excel = button('导出 Excel', async () => {
    excel.disabled = true;
    try { await saveExcel(report); } catch (error) { notify(error.message); }
    finally { excel.disabled = false; }
  });
  const share = button('生成汇报链接', () => {
    try {
      const url = shareUrl(bossShareSnapshot(model, report));
      const body = el('div', '', 'view-stack');
      const field = el('input');
      field.value = url;
      field.readOnly = true;
      field.setAttribute('aria-label', '汇报链接');
      const copy = button('复制链接', async () => {
        try { await navigator.clipboard.writeText(url); notify('已复制汇报链接'); }
        catch { field.select(); notify('请复制选中的链接'); }
      }, 'primary');
      body.append(el('p', '链接包含当前筛选范围的 BOSS 汇报摘要。持有链接的人可查看此只读快照。', 'muted'), field, copy);
      if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
        body.append(el('p', '当前为本机预览。云端部署后，从正式地址生成可转发的链接。', 'muted'));
      }
      dialog('只读汇报链接', body);
    } catch (error) { notify(error.message); }
  });

  const draftCount = model.updates.filter(update =>
    yes(update.Boss_Attention) && update.Publish_Status !== 'Published').length;
  const chartGrid = el('div', '', 'chart-grid');
  const load = topLoads(model);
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
  chartGrid.append(milestonesPanel(recentMilestones(report)),
    panel('DRI 任务负荷', [loadBody, el('p', load.length ? load.map(row => row.DRI_Name + ' ' + activeLoad(row)).join(' · ') : '暂无数据', 'muted')]));
  const statusPanel = el('details', '', 'panel boss-disclosure');
  statusPanel.append(el('summary', '查看任务状态分布'), statusBody,
    el('p', STATUS.map((status, i) => STATUS_LABEL[status] + ' ' + counts[i]).join(' · '), 'muted'));
  const updates = el('details', '', 'panel boss-disclosure');
  const feed = table(UPDATE_HEADERS, report.updates, '暂无已发布动态');
  feed.classList.add('report-updates-table');
  updates.append(el('summary', '展开完整已发布动态 · ' + report.updates.length + ' 条'), feed);
  content.append(heading('BOSS 汇报', [button('导出 Markdown', () => saveMarkdown(report)), excel, share]),
    executiveHero(report, completion, counts[STATUS.indexOf('Done')]), executiveRisks(report, draftCount),
    executiveProjects(report, projectScores(model), ctx), chartGrid, statusPanel, updates);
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
    if (load.length) charts.push(drawLoadChart(Chart, stacked, loadValues(load)));
  }).catch(() => { chartGrid.querySelectorAll('.chart-area').forEach(node => { node.hidden = true; }); });
  return { content, cleanup() { alive = false; charts.forEach(chart => chart.destroy()); } };
}

