import { STATUS, STATUS_LABEL, driLoads, isOverdue, today } from '../model.js';
import { tabs } from '../forms.js';
import { isArchived } from '../schema.js';
import { badge, button, dialog, dropdown, el, field, heading, panel, safeLink, table, unique } from '../ui.js';

const entityTypes = ['内部个人', '内部团队', '供应商', '客户'];
function entityType(value) {
  const key = String(value || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (['internal individual', 'internal person', 'individual', '内部个人'].includes(key)) return entityTypes[0];
  if (['internal team', 'team', '内部团队'].includes(key)) return entityTypes[1];
  if (['supplier', 'vendor', '供应商'].includes(key)) return entityTypes[2];
  if (['customer', 'client', '客户'].includes(key)) return entityTypes[3];
  return value || '未分类';
}

export function loadSummary(tasks, day = today()) {
  const done = tasks.filter(task => task.Status === 'Done').length;
  const overdue = tasks.filter(task => isOverdue(task, day)).length;
  const open = tasks.filter(task => !['Done', 'Cancelled'].includes(task.Status)).length;
  const warning = tasks.some(task => task.Status === 'Blocked' || isOverdue(task, day));
  return { done, open, overdue, warning, rate: done + open ? done / (done + open) : null };
}

function copyAction(label, value, ctx) {
  return button(label, async () => {
    try {
      await navigator.clipboard.writeText(value);
      ctx.notify('已复制到剪贴板');
    } catch {
      ctx.notify('复制失败，请手动复制');
    }
  });
}

const roleOf = row => [row.Organization, row.Department_Role].filter(Boolean).join(' / ');
const emailOf = row => String(row.Email_or_Contact || '').trim().match(/[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+/)?.[0];

function workload(stats) {
  const bar = el('div', '', 'directory-load-bar');
  const counts = [stats.done, stats.open - stats.overdue, stats.overdue];
  const labels = ['完成', '在办', '逾期'];
  const text = counts.map((count, index) => labels[index] + ' ' + count).join(' · ');
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', text);
  counts.forEach((count, index) => {
    if (!count) return;
    const segment = el('span');
    segment.dataset.segment = String(index);
    segment.style.flexGrow = count;
    bar.append(segment);
  });
  const stack = el('div', '', 'directory-load');
  stack.append(bar, el('small', text, 'muted'));
  return stack;
}

function metric(label, value, detail) {
  const card = panel(label, [el('strong', value, 'directory-metric-value mono'), ...(detail ? [el('small', detail, 'muted')] : [])]);
  card.classList.add('directory-metric');
  return card;
}

export function renderDri(ctx) {
  const state = ctx.state.dri ||= { entity: '', view: 'cards', assigned: false };
  const content = el('div', '', 'view-stack');
  const filters = el('div', '', 'directory-controls');
  const results = el('div');
  const day = today();
  const loads = driLoads(ctx.model).map(row => ({ ...row, entity: entityType(row.Entity_Type), stats: loadSummary(row.tasks, day) }));
  const contacts = loads.filter(row => !row.id.startsWith('unlisted:') && String(row.Active).toLowerCase() !== 'false');
  const withRate = loads.filter(row => row.stats.rate !== null && !row.id.startsWith('unlisted:'));
  const average = withRate.length ? Math.round(100 * withRate.reduce((sum, row) => sum + row.stats.rate, 0) / withRate.length) + '%' : '—';
  const registeredLoad = loads.filter(row => !row.id.startsWith('unlisted:'));
  const overview = el('div', '', 'directory-metrics');
  overview.append(
    metric('在册主体分布', contacts.length, entityTypes.map(type => type + ' ' + contacts.filter(row => row.entity === type).length).join(' · ')),
    metric('当前背负任务主体', registeredLoad.filter(row => row.stats.open).length, '含未开始、进行中及阻塞'),
    metric('逾期 / 阻塞预警主体', registeredLoad.filter(row => row.stats.warning).length),
    metric('平均交付率', average, '各有任务主体的完成率均值，取消任务除外')
  );
  let drawer;
  function viewPerson(person) {
    const all = driLoads({ ...ctx.model, tasks: [...ctx.model.allTasks.values()]
      .filter(task => ctx.model.projectById.has(task.Project_ID)) }).find(row => row.id === person.id);
    const tasks = all?.tasks || person.tasks;
    const body = el('div', '', 'view-stack');
    const contact = el('div', '', 'actions');
    if (person.Email_or_Contact) contact.append(el('span', person.Email_or_Contact));
    const email = emailOf(person);
    if (email) contact.append(copyAction('复制邮箱', email, ctx));
    body.append(panel('联络信息', [el('p', [person.entity, roleOf(person)].filter(Boolean).join(' · ')), contact]));
    const list = tasks.length ? table(['任务', '项目', '状态', '截止日期'], tasks.map(task => [
      button(task.Task_Name, () => {
        drawer.close();
        ctx.openTask(task.Task_ID);
      }, 'text-button'),
      ctx.model.projectById.get(task.Project_ID)?.Project_Code,
      STATUS_LABEL[task.Status] || task.Status,
      isOverdue(task, day) ? badge(task.Due_Date, 'risk') : task.Due_Date
    ])) : el('p', '暂无任务', 'muted');
    body.append(panel('全部项目任务 · ' + tasks.length, [list]));
    drawer = dialog(person.DRI_Name, body, 'task-drawer directory-drawer');
    drawer.addEventListener('pointerdown', event => {
      if (event.target !== drawer) return;
      const bounds = drawer.getBoundingClientRect();
      if (event.clientX < bounds.left) drawer.close();
    });
  }

  function draw() {
    const assigned = field('仅看有任务', '', { type: 'checkbox', value: state.assigned });
    assigned.input.addEventListener('change', () => { state.assigned = assigned.input.checked; draw(); });
    const view = tabs([['cards', '负荷卡片墙'], ['table', '精密矩阵表']], state.view,
      value => { state.view = value; draw(); });
    const entities = [...new Set([...entityTypes, ...loads.map(row => row.entity)])];
    filters.replaceChildren(view, assigned.wrapper,
      tabs([['', '全部主体'], ...entities.map(type => [type, type])], state.entity, value => { state.entity = value; draw(); }));
    const rows = loads.filter(row => (!state.entity || row.entity === state.entity) && (!state.assigned || row.tasks.length));
    if (!rows.length) {
      results.replaceChildren(el('p', '暂无符合条件的 DRI', 'muted'));
      return;
    }
    if (state.view === 'table') {
      const matrix = table(['DRI', '主体类型', '组织 / 职能', '负荷', ...STATUS.map(key => STATUS_LABEL[key]), '联络'],
        rows.map(row => [button(row.DRI_Name, () => viewPerson(row), 'text-button'), row.entity,
          roleOf(row), workload(row.stats), ...STATUS.map(key => row.counts[key] || 0),
          emailOf(row) ? copyAction('复制邮箱', emailOf(row), ctx) : '—']));
      matrix.classList.add('directory-matrix');
      results.replaceChildren(matrix);
      return;
    }
    const grid = el('div', '', 'directory-grid');
    for (const row of rows) {
      const card = el('article', '', 'panel directory-card directory-person');
      card.addEventListener('click', event => {
        if (!event.target.closest('button')) viewPerson(row);
      });
      const title = el('div', '', 'directory-card-title');
      title.append(el('span', Array.from(row.DRI_Name || '—').slice(0, 2).join(''), 'directory-avatar mono'),
        button(row.DRI_Name || '未命名', () => viewPerson(row), 'text-button'), badge(row.entity));
      card.append(title, el('p', roleOf(row) || '—', 'muted'), workload(row.stats));
      const actions = el('div', '', 'actions');
      if (row.stats.warning) actions.append(badge('逾期 / 阻塞', 'risk'));
      const email = emailOf(row);
      if (email) actions.append(copyAction('复制邮箱', email, ctx));
      card.append(actions);
      grid.append(card);
    }
    results.replaceChildren(grid);
  }

  draw();
  content.append(heading('DRI 负荷'), overview, filters, results);
  return { content };
}

const fileTypes = {
  Presentation: ['PPT 汇报', 'presentation'], Spreadsheet: ['表格 BOM', 'spreadsheet'],
  Folder: ['文件夹', 'folder'], Wiki: ['Wiki', 'wiki'], Section: ['文档章节', 'document'],
  Document: ['文档', 'document'], WebPage: ['网页', 'web'], Image: ['图片', 'image']
};

export function resourcePlatform(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const matches = domain => host === domain || host.endsWith('.' + domain);
    if (matches('drive.google.com') || matches('docs.google.com')) return 'Google Drive';
    if (matches('feishu.cn') || matches('larksuite.com')) return 'Feishu 飞书';
    if (matches('docs.qq.com') || matches('doc.weixin.qq.com')) return '腾讯文档';
  } catch { return ''; }
  return 'Web';
}

function resourceTags(row) {
  const [label, tone] = fileTypes[row.Resource_Type] || [row.Resource_Type || '资料', 'web'];
  const type = badge(label);
  type.classList.add('directory-file-type');
  type.dataset.fileType = tone;
  const platform = resourcePlatform(row.Link);
  return [type, ...(platform ? [badge(platform)] : [])];
}

const featured = /allocation\s*&\s*order\s*list|物料追踪|cascade.*(?:项目文件夹|project folder)/i;

export function renderResources(ctx) {
  const state = ctx.state.resources ||= { scope: '', type: '', view: 'cards' };
  const content = el('div', '', 'view-stack');
  const results = el('div');
  const shelf = el('div', '', 'directory-grid');
  const view = el('div');
  const filters = el('div', '', 'filters');
  function actionsFor(row, link, editable) {
    const actions = el('div', '', 'actions directory-resource-actions');
    if (link.tagName === 'A') actions.append(safeLink(link.href, '打开资料'), copyAction('复制链接', link.href, ctx));
    if (editable) actions.append(button('编辑', () => ctx.openResource(row)), button('删除', () => ctx.archiveResource(row)));
    return actions;
  }
  function cardFor(row, editable = true) {
    const card = el('article', '', 'panel directory-card');
    const link = safeLink(row.Link, row.Resource_Name);
    const tags = el('div', '', 'actions');
    tags.append(...resourceTags(row));
    card.append(tags, el('h3'), actionsFor(row, link, editable));
    card.querySelector('h3').append(link);
    if (editable && row.Description) card.append(el('p', row.Description, 'muted'));
    return card;
  }
  function draw() {
    view.replaceChildren(tabs([['cards', '资料卡片库'], ['table', '高密度目录表']], state.view,
      value => { state.view = value; draw(); }));
    const rows = ctx.model.resources.filter(row => (!state.scope || row.Scope === state.scope) &&
      (!state.type || row.Resource_Type === state.type));
    if (!rows.length) {
      results.replaceChildren(el('p', '暂无符合条件的资源', 'muted'));
      return;
    }
    if (state.view === 'cards') {
      const grid = el('div', '', 'directory-grid');
      grid.append(...rows.map(row => cardFor(row)));
      results.replaceChildren(grid);
      return;
    }
    const listing = table(['资源', '类型 / 来源', '范围', '所属项目', '说明', '操作'], rows.map(row => {
      const link = safeLink(row.Link, row.Resource_Name);
      const tags = el('div', '', 'actions');
      tags.append(...resourceTags(row));
      return [link, tags, row.Scope === 'Global' ? '全局' : '项目',
        ctx.model.projectById.get(row.Owner_Project_ID)?.Project_Code, row.Description, actionsFor(row, link, true)];
    }));
    listing.classList.add('resources-table', 'directory-resource-table');
    results.replaceChildren(listing);
  }

  const all = ctx.snapshot.data.Resource_Master.filter(row => row.Scope === 'Global' || featured.test(row.Resource_Name))
    .filter(row => !isArchived(row) && safeLink(row.Link, row.Resource_Name).tagName === 'A');
  for (const project of ctx.model.allProjects.filter(row => /^cascade$/i.test(row.Project_Code))) {
    const link = safeLink(project.Drive_Root_URL);
    if (link.tagName === 'A' && !all.some(row => row.Link === link.href)) {
      all.push({ Resource_Name: project.Project_Code + ' 项目文件夹', Resource_Type: 'Folder', Link: link.href });
    }
  }
  const top = [...all.filter(row => featured.test(row.Resource_Name)),
    ...all.filter(row => !featured.test(row.Resource_Name))].slice(0, 6);
  shelf.append(...top.map(row => cardFor(row, false)));
  filters.append(dropdown('范围', [['', '全部'], ['Global', '全局'], ['Project', '项目']],
    value => { state.scope = value; draw(); }, state.scope),
  dropdown('类型', [['', '全部'], ...unique(ctx.model.resources.map(row => row.Resource_Type))],
    value => { state.type = value; draw(); }, state.type), view);
  draw();
  content.append(heading('资源库', [button('新增资源', () => ctx.openResource(), 'primary')]));
  content.append(panel('全局高频置顶资料架', [top.length ? shelf : el('p', '暂无可置顶的全局资料', 'muted')]));
  content.append(panel('资源目录', [filters, results]));
  return { content };
}
