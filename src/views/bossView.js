import {summaryOf} from '../gridCodec.js';
import {exceptionPanel} from '../schedule.js';
import { STATUS, STATUS_LABEL, activeLoad, driLoads, percent, reportSnapshot, watchedTasks, yes } from '../model.js';
import { METRICS, UPDATE_HEADERS, loadLibrary, saveExcel, saveMarkdown } from '../export.js';
import { shareUrl } from '../share.js';
import { badge, button, dialog, el, heading, panel, projectHealthCard, table } from '../ui.js';

const chartColors = ['#837a6e', '#345da8', '#a34036', '#39694f', '#b8ae9f'];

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
    if (impact) card.append(el('p', '影响\n' + impact, 'risk-fact'));
    if (next) card.append(el('p', '下一步\n' + next, 'risk-next'));
    radar.append(card);
  }
  if (!radar.childElementCount) radar.append(el('p', '暂无已发布的管理层关注事项', 'empty'));
  const updates = table(UPDATE_HEADERS, report.updates, '暂无已发布动态');
  updates.classList.add('report-updates-table');
  return [
    reportCards(report),
    panel('项目健康度', [projects]),
    ...watchPanels(report),
    panel('管理层风险雷达', [radar]),
    panel('已发布动态', [updates])
  ];
}

function executiveHero(report, completion, done) {
  const [, total, blocked, overdue] = report.metrics;
  const target = report.projects.map(row => row[4]).filter(day => day && day >= report.day).sort()[0];
  const hero = el('section', '', 'boss-hero');
  hero.setAttribute('aria-label', '任务概况');
  const fields = [
    ['任务完成率', total ? completion + '%' : '—', total ? '完成 ' + done + ' / ' + total : '暂无任务'],
    ['逾期任务', overdue, '', overdue > 0],
    ['阻塞任务', blocked, '', blocked > 0],
    ['持续关注任务', report.watched?.length || 0, '重点动态 ' + report.risks.length + ' 条'],
    ['最近目标日', target || '待定']
  ];
  for (const [label, value, note, alert] of fields) {
    const metric = el('div', '', alert ? 'boss-stat is-alert' : 'boss-stat');
    metric.append(el('span', label), el('strong', String(value), 'mono'));
    if (note) metric.append(el('small', note));
    hero.append(metric);
  }
  return hero;
}

const types = new Map([['Blocker', '阻塞'], ['Risk', '风险'], ['Decision', '决策'],
  ['Progress', '进展'], ['Milestone', '里程碑'], ['General', '一般']]);

function watchPanels(report, ctx) {
  if (!report.watched?.length) return [];
  const tasks = ctx && watchedTasks(ctx.model, report.day);
  const rows = report.watched.map(([project, title, dri, status, progress, due, date, fact], i) => {
    const name = el('div', '', 'boss-watch-name');
    name.append(el('small', project, 'muted'),
      ctx ? button(title, () => ctx.openTask(tasks[i].Task_ID), 'text-button') : el('strong', title));
    const late = due && due < report.day && ![STATUS_LABEL.Done, STATUS_LABEL.Cancelled].includes(status);
    const state = el('span', [status, progress].filter(Boolean).join(' · '), status === STATUS_LABEL.Blocked ? 'is-alert' : '');
    const deadline = el('span', due ? due + (late ? ' · 逾期' : '') : '待定', late ? 'is-alert' : '');
    const summary = el('div', '', 'boss-watch-summary');
    if (date) summary.append(el('small', date, 'mono muted'));
    summary.append(el('span', fact || '暂无已发布动态', fact ? '' : 'muted'));
    return [name, dri, state, deadline, summary];
  });
  const list = table(['项目 / 任务', '负责人', '状态与进度', '截止日期', '最新已发布摘要'], rows);
  list.classList.add('boss-watch');
  return [panel('持续关注任务 · ' + rows.length + ' 项', [list])];
}

function executiveRisks(report, draftCount) {
  const grid = el('div', '', 'boss-decisions');
  // Keep the published order within each priority and leave the export snapshot intact.
  const priority = row => ['Blocker', 'Risk', 'Decision'].includes(row[2]) ? 0 : 1;
  const rows = [...report.risks].sort((a, b) => priority(a) - priority(b));
  const rest = el('details', '', 'boss-rest');
  rest.append(el('summary', '其余关注事项 · ' + Math.max(0, rows.length - 5) + ' 条'));
  rows.forEach(([date, project, type, fact, impact, next], index) => {
    const item = el('article', '', 'boss-decision');
    const meta = el('div', '', 'boss-meta');
    meta.append(el('strong', project || '项目'), el('span', types.get(type) || type || '关注',
      type === 'Blocker' || type === 'Risk' ? 'is-alert' : 'muted'), el('time', date, 'mono muted'));
    const body = el('div', '', 'boss-copy');
    const text = String(fact || '关注事项');
    body.append(el('h3', text));
    for (const [label, value] of [['影响评估', impact], ['下一步行动', next]]) {
      if (!value) continue;
      const line = el('div', '', 'boss-detail');
      if (label === '下一步行动') line.classList.add('boss-next');
      line.append(el('strong', label), el('p', value));
      body.append(line);
    }
    if ([text, impact, next].some(v => v && (v.length > 100 || String(v).split('\n').length > 3))) {
      body.classList.add('is-short');
      const toggle = button('展开全文', () => {
        const short = body.classList.toggle('is-short');
        toggle.textContent = short ? '展开全文' : '收起全文';
        toggle.setAttribute('aria-expanded', String(!short));
      }, 'boss-expand');
      toggle.setAttribute('aria-expanded', 'false');
      body.append(toggle);
    }
    item.append(meta, body);
    (index < 5 ? grid : rest).append(item);
  });
  if (rows.length > 5) grid.append(rest);
  if (!rows.length) grid.append(el('p', '暂无已发布重点动态', 'muted'));
  const section = panel('重点动态 · ' + rows.length + ' 条', [grid]);
  if (rows.some(row => priority(row) === 0)) {
    section.querySelector('h2').append(el('span', '阻塞、风险和决策优先', 'boss-order muted'));
  }
  if (draftCount) section.append(el('p', '另有 ' + draftCount + ' 条重点动态未发布', 'muted'));
  return section;
}

function projectScores(model, compact = false) {
  return model.projects.map(project => {
    const tasks = model.tasks.filter(task => task.Project_ID === project.Project_ID);
    const average = Math.round(tasks.reduce((sum, task) => sum + percent(task.Progress), 0) / Math.max(1, tasks.length));
    const latest = model.updates.find(update => update.Project_ID === project.Project_ID && update.Publish_Status === 'Published');
    const fact = summaryOf(latest?.Fact || '');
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
        backgroundColor: chartColors[index]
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
  return [el('p', '汇报日期 ' + report.day, 'muted'), executiveHero(report, completion, done),
    executiveProjects(report, scores), ...watchPanels(report), executiveRisks(report, 0), grid];
}

function executiveProjects(report, projectSummaries, ctx) {
  const scores = el('div', '', 'boss-scorecards');
  report.projects.forEach(([code, name, phase, status, target, total, done, overdue], i) => {
    const [average, fact] = projectSummaries[i];
    const days = target ? Math.round((Date.parse(target) - Date.parse(report.day)) / 86400000) : NaN;
    const project = ctx?.model.projects[i];
    const selected = project && ctx.scope === project.Project_ID;
    const card = project ? button('', () => ctx.selectProject(selected ? '' : project.Project_ID), 'boss-scorecard') :
      el('article', '', 'boss-scorecard');
    if (project) {
      card.setAttribute('aria-pressed', String(selected));
      card.title = selected ? '返回全部项目' : '仅看此项目';
    }
    const top = el('span', '', 'boss-score-top');
    top.append(el('strong', [code, name !== code ? name : ''].filter(Boolean).join(' · ')),
      el('span', [phase, status].filter(Boolean).join(' · '), 'muted'));
    const progress = el('span', '', 'boss-progress');
    const track = el('span', '', 'boss-track');
    const fill = el('span');
    fill.style.width = average + '%';
    track.append(fill);
    progress.append(el('span', '平均进度'), track, el('strong', total ? average + '%' : '—', 'mono'));
    const details = el('span', '', 'boss-score-details');
    details.append(el('span', '完成 ' + done + '/' + total),
      el('span', '逾期 ' + overdue, overdue ? 'is-alert' : ''),
      el('span', target ? '目标 ' + target + (days < 0 ? ' · 已过' : days === 0 ? ' · 今天' : ' · 剩 ' + days + ' 天') : '目标待定', 'muted'));
    const note = el('span', fact || '暂无已发布动态', 'boss-score-note');
    if (fact) note.title = fact;
    card.append(top, progress, details, note);
    scores.append(card);
  });
  if (!report.projects.length) scores.append(el('p', '暂无项目', 'muted'));
  return panel('项目进展', [scores]);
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
      body.append(el('p', '链接包含当前筛选范围的汇报摘要，包括持续关注任务及其负责人。持有链接的人可查看此只读快照。', 'muted'), field, copy);
      if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
        body.append(el('p', '当前为本机预览。云端部署后，从正式地址生成可转发的链接。', 'muted'));
      }
      dialog('只读汇报链接', body);
    } catch (error) { notify(error.message); }
  });

  share.classList.add('primary');
  const confirmed=e=>{
    if(ctx.syncPending?.()){e.stopImmediatePropagation();notify('请等修改同步完成后再导出或分享');}
  };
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
  loadBody.hidden = !load.length;
  statusBody.hidden = !counts.some(Boolean);
  chartGrid.append(milestonesPanel(recentMilestones(report)),
    panel('DRI 任务负荷', [loadBody, el('p', load.length ? '活跃任务 · ' + load.map(row => row.DRI_Name + ' ' + activeLoad(row)).join(' · ') : '暂无数据', 'muted')]));
  const statusPanel = el('details', '', 'panel boss-disclosure');
  statusPanel.append(el('summary', '查看任务状态分布'), statusBody,
    el('p', STATUS.map((status, i) => STATUS_LABEL[status] + ' ' + counts[i]).join(' · '), 'muted'));
  const updates = el('details', '', 'panel boss-disclosure');
  const feed = table(UPDATE_HEADERS, report.updates, '暂无已发布动态');
  feed.classList.add('report-updates-table');
  updates.append(el('summary', '完整已发布动态 · ' + report.updates.length + ' 条'), feed);
  const actions = heading('BOSS 汇报', [button('导出 Markdown', () => saveMarkdown(report)), excel, share]);
  actions.querySelector('.actions').prepend(el('span', '汇报日期 ' + report.day, 'boss-date muted'));
  actions.addEventListener('click',confirmed,true);
  content.append(actions,
    executiveHero(report, completion, counts[STATUS.indexOf('Done')]), executiveProjects(report, projectScores(model), ctx),
    ...exceptionPanel(ctx,report.day), ...watchPanels(report, ctx), executiveRisks(report, draftCount), chartGrid, statusPanel, updates);
  const expanded = ctx.state.bossExpanded ||= {};
  for (const [key, section] of [['status', statusPanel], ['updates', updates], ['rest', content.querySelector('.boss-rest')]]) {
    if (!section) continue;
    section.open = Boolean(expanded[key]);
    section.addEventListener('toggle', () => { if (alive) expanded[key] = section.open; });
  }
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
      data: { labels: Object.values(STATUS_LABEL), datasets: [{ data: counts, backgroundColor: chartColors }] }, options: { ...options, cutout: "69%", plugins: { legend: { position: "right" } } } }));
    if (load.length) charts.push(drawLoadChart(Chart, stacked, loadValues(load)));
  }).catch(() => { loadBody.hidden = statusBody.hidden = true; });
  return { content, cleanup() { alive = false; charts.forEach(chart => chart.destroy()); } };
}

