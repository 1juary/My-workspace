import {permitted} from '../access.js';
import { resourceFolderLink } from '../ui.js';
import { resourceShareHash } from '../resourceShareLink.js';
import { loadResourceLayout, saveResourceLayout, orderResources, moveVisibleResources, resourceUrlKey, uniqueResourceUrls, catalogFolderUrls } from '../resourceLayout.js';
import { RESOURCE_ICONS, isFeishuHost, appendResourceSvg, fileMark } from '../resourceIcons.js';
export { resolveResourceIcon } from '../resourceIcons.js';
import { STATUS, STATUS_LABEL, driLoads, isOverdue, today } from '../model.js';
import { tabs } from '../forms.js';
import { isArchived } from '../schema.js';
import { button, dialog, el, field, heading, panel, safeLink, table } from '../ui.js';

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
  const blocked = tasks.filter(task => task.Status === 'Blocked').length;
  const warning = blocked > 0 || overdue > 0;
  return { done, open, overdue, blocked, warning, rate: done + open ? done / (done + open) : null };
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
  const labels = ['完成', '未逾期的待办', '逾期'];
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
  const summary = el('div', '', 'dri-numbers');
  summary.append(el('span', '待办 ' + stats.open), el('span', '完成 ' + stats.done));
  if (stats.overdue) summary.append(el('span', '逾期 ' + stats.overdue, 'dri-late'));
  if (stats.blocked) summary.append(el('span', '阻塞 ' + stats.blocked, 'dri-blocked'));
  bar.title = text + '（取消任务除外）';
  stack.append(summary, bar);
  return stack;
}

function metric(label, value, detail) {
  const card = el('div', '', 'directory-metric');
  card.append(el('span', label), el('strong', value, 'directory-metric-value mono'));
  card.title = detail;
  card.setAttribute('aria-description', detail);
  return card;
}

const unlisted = row => row.id.startsWith('unlisted:');
const inactive = row => String(row.Active).toLowerCase() === 'false';
const entityLabel = row => inactive(row) ? row.entity + ' · 已停用' : row.entity;
const loadFilters = new Map([
  ['全部条件', () => true], ['有任务', row => row.tasks.length > 0], ['有待办', row => row.stats.open > 0],
  ['有逾期', row => row.stats.overdue > 0], ['有阻塞', row => row.stats.blocked > 0],
  ['无任务', row => !row.tasks.length], ['无邮箱', row => !emailOf(row)], ['已停用', inactive]
]);

function contactAction(row, ctx) {
  const email = emailOf(row);
  if (!email) return el('span', '无邮箱', 'muted');
  const copy = copyAction('复制邮箱', email, ctx);
  copy.title = email;
  copy.setAttribute('aria-label', '复制' + row.DRI_Name + '的邮箱');
  return copy;
}

export function renderDri(ctx) {
  const state = ctx.state.dri ||= { entity: '', view: 'cards', query: '', filter: '全部条件' };
  const content = el('div', '', 'view-stack directory-dri');
  const day = today();
  const loads = driLoads(ctx.model).map(row => ({ ...row, entity: entityType(row.Entity_Type), stats: loadSummary(row.tasks, day) }));
  const registered = loads.filter(row => !unlisted(row));
  const contacts = registered.filter(row => !inactive(row));
  const withRate = registered.filter(row => row.stats.rate !== null);
  const average = withRate.length ? Math.round(100 * withRate.reduce((sum, row) => sum + row.stats.rate, 0) / withRate.length) + '%' : '—';
  const overview = el('div', '', 'directory-metrics');
  const affected = registered.filter(row => row.stats.warning).length;
  overview.append(
    metric('启用中联系人', contacts.length, '全部已登记并启用的个人、团队和外部联系人'),
    metric('在册 · 有待办', registered.filter(row => row.stats.open).length, '当前项目范围内有待办的在册负责人，含阻塞任务'),
    metric('在册 · 逾期或阻塞', affected, '按在册负责人 去重，同一任务可同时逾期和阻塞'),
    metric('平均交付率', average, '有任务的在册负责人 完成率均值，取消任务除外')
  );
  if (affected) overview.children[2].classList.add('directory-metric-risk');

  const toolbar = el('div', '', 'directory-toolbar');
  const search = field('搜索联系人', '', { type: 'search', value: state.query, placeholder: '姓名、组织、职能或邮箱' });
  search.wrapper.classList.add('directory-search');
  const entities = [...new Set([...entityTypes, ...loads.map(row => row.entity)])];
  if (!entities.includes(state.entity)) state.entity = '';
  const entity = field('主体类型', 'entity', { value: state.entity, choices: [['', '全部类型'], ...entities.map(type =>
    [type, type + ' · ' + loads.filter(row => row.entity === type).length])] });
  const filter = field('筛选条件', 'filter', { value: state.filter, choices: [...loadFilters.keys()] });
  const count = el('span', '', 'directory-result-count muted');
  count.setAttribute('role', 'status');
  const switcher = el('div');
  const reset = button('重置', () => {
    search.input.value = entity.input.value = '';
    filter.input.value = '全部条件';
    state.sort = undefined;
    drawResults();
    search.input.focus();
  }, 'dri-reset');
  function drawTabs() {
    switcher.replaceChildren(tabs([['cards', '卡片'], ['table', '任务矩阵']], state.view, value => {
      if (state.view === value) return;
      state.view = value;
      drawTabs();
      drawResults();
      switcher.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
    }));
  }
  search.input.addEventListener('input', drawResults);
  entity.input.addEventListener('change', drawResults);
  filter.input.addEventListener('change', drawResults);
  toolbar.append(search.wrapper, entity.wrapper, filter.wrapper, reset, count, switcher);
  const results = el('div', '', 'dri-results');

  function viewPerson(person) {
    const all = ctx.scope ? driLoads({ ...ctx.model, tasks: [...ctx.model.allTasks.values()]
      .filter(task => ctx.model.projectById.has(task.Project_ID)) }).find(row => row.id === person.id) : person;
    const body = el('div', '', 'view-stack');
    const contact = el('div', '', 'actions');
    contact.append(el('span', person.Email_or_Contact || '未填写联系方式'));
    if (person.Email_or_Contact) contact.append(contactAction(person, ctx));
    body.append(panel('联络信息', [el('p', [entityLabel(person), roleOf(person)].filter(Boolean).join(' · ')), contact]));
    const list = el('div', '', 'dri-tasks');
    const controls = el('div', '', 'actions');
    body.append(controls, list);
    const drawer = dialog(person.DRI_Name || '未命名', body, 'task-drawer directory-drawer');
    function showTasks(allProjects) {
      const tasks = allProjects ? all?.tasks || [] : person.tasks;
      const rank = task => task.Status === 'Blocked' ? 0 : isOverdue(task, day) ? 1 :
        ['Done', 'Cancelled'].includes(task.Status) ? 3 : 2;
      const sorted = [...tasks].sort((a, b) => rank(a) - rank(b) ||
        String(a.Due_Date || '9999').localeCompare(String(b.Due_Date || '9999')));
      controls.replaceChildren();
      if (ctx.scope) {
        const code = ctx.model.projectById.get(ctx.scope)?.Project_Code || '当前项目';
        controls.append(tabs([['scope', code + ' · ' + person.tasks.length], ['all', '全部项目 · ' + (all?.tasks.length || 0)]],
          allProjects ? 'all' : 'scope', key => showTasks(key === 'all')));
      } else controls.append(el('h2', '全部项目任务 · ' + tasks.length));
      list.replaceChildren(workload(loadSummary(tasks, day)));
      if (!tasks.length) list.append(el('p', '当前范围暂无任务', 'muted'));
      for (const task of sorted) {
        const item = button('', () => { drawer.close(); ctx.openTask(task.Task_ID); }, 'dri-task');
        const meta = el('span', '', 'dri-task-meta');
        const late = isOverdue(task, day);
        meta.append(el('span', ctx.model.projectById.get(task.Project_ID)?.Project_Code || '—'),
          el('span', STATUS_LABEL[task.Status] || task.Status, task.Status === 'Blocked' ? 'dri-blocked' : ''),
          el('span', task.Due_Date ? (late ? '逾期 · ' : '截止 ') + task.Due_Date : '未设截止日', late ? 'dri-late' : ''));
        item.append(el('span', task.Task_Name), meta);
        list.append(item);
      }
    }
    showTasks(false);
    drawer.addEventListener('pointerdown', event => {
      if (event.target === drawer && event.clientX < drawer.getBoundingClientRect().left) drawer.close();
    });
  }

  function drawResults() {
    state.query = search.input.value;
    state.entity = entity.input.value;
    state.filter = filter.input.value;
    const query = state.query.trim().toLowerCase();
    const matches = loadFilters.get(state.filter);
    const rows = loads.filter(row => (!state.entity || row.entity === state.entity) && matches(row) &&
      (!query || [row.DRI_Name, row.Organization, row.Department_Role, row.Email_or_Contact, row.DRI_ID].some(value =>
        String(value || '').toLowerCase().includes(query))));
    count.textContent = rows.length + ' / ' + loads.length + ' 位联系人';
    reset.disabled = !state.query && !state.entity && state.filter === '全部条件' && state.sort == null;
    if (!rows.length) {
      results.replaceChildren(el('p', '没有匹配的联系人，请调整条件或重置筛选。', 'empty'));
      return;
    }
    if (state.view === 'table') {
      const values = [row => row.DRI_Name, entityLabel, roleOf, row => row.stats.open, row => row.stats.overdue,
        ...STATUS.map(key => row => row.counts[key] || 0)];
      const value = values[state.sort];
      if (value) rows.sort((a, b) => (state.desc ? -1 : 1) * (state.sort >= 3 ?
        value(a) - value(b) : String(value(a) || '').localeCompare(String(value(b) || ''), 'zh-CN', { numeric: true })));
      const matrix = table(['联系人', '主体类型', '组织 / 职能', '待办', '逾期', ...STATUS.map(key => STATUS_LABEL[key]), '联络'],
        rows.map(row => [button(row.DRI_Name || '未命名', () => viewPerson(row), 'text-button'), entityLabel(row),
          roleOf(row), row.stats.open, el('span', row.stats.overdue, row.stats.overdue ? 'dri-late' : ''),
          ...STATUS.map(key => el('span', row.counts[key] || 0, key === 'Blocked' && row.stats.blocked ? 'dri-blocked' : '')),
          contactAction(row, ctx)]));
      matrix.classList.add('directory-matrix');
      matrix.querySelectorAll('th').forEach((cell, i) => {
        if (!values[i]) return;
        const selected = state.sort === i;
        if (selected) cell.setAttribute('aria-sort', state.desc ? 'descending' : 'ascending');
        const sort = button(cell.textContent, () => {
          const left = matrix.scrollLeft;
          state.desc = selected ? !state.desc : i >= 3;
          state.sort = i;
          drawResults();
          results.querySelector('.directory-matrix').scrollLeft = left;
          results.querySelectorAll('th button')[i].focus({ preventScroll: true });
        }, 'table-sort');
        const arrow = el('span', selected ? (state.desc ? '↓' : '↑') : '↕');
        arrow.setAttribute('aria-hidden', 'true');
        sort.append(arrow);
        cell.replaceChildren(sort);
      });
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
      const name = row.DRI_Name || '未命名';
      const open = button(name, () => viewPerson(row), 'text-button');
      open.title = name;
      title.append(open, el('span', entityLabel(row), 'directory-entity'));
      const role = el('p', roleOf(row) || '未填写组织或职能', 'directory-role muted');
      role.title = role.textContent;
      const actions = el('div', '', 'directory-card-footer');
      const contact = el('span', row.Email_or_Contact || '未填写联系方式', 'muted');
      contact.title = contact.textContent;
      actions.append(contact);
      if (row.Email_or_Contact) actions.append(contactAction(row, ctx));
      card.append(title, role, workload(row.stats), actions);
      grid.append(card);
    }
    results.replaceChildren(grid);
  }

  drawTabs();
  drawResults();
  content.append(heading('项目通讯录 · 任务负荷'), overview, toolbar, results);
  return { content };
}

export function resourcePlatform(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const matches = domain => host === domain || host.endsWith('.' + domain);
    if (matches('drive.google.com') || matches('docs.google.com')) return 'Google Drive';
    if (isFeishuHost(host)) return 'Feishu 飞书';
    if (matches('docs.qq.com') || matches('doc.weixin.qq.com')) return '腾讯文档';
  } catch { return ''; }
  return 'Web';
}

const featured = [
  /^allocation\s*&\s*order\s*list$/i,
  /^物料追踪\.xlsx$/i,
  /^cascade\s*(?:项目总?文件夹|project folder)$/i
];

const resourceTypes = {
  Presentation: ['PPT 汇报', 'PPT'], Spreadsheet: ['表格 BOM', 'XLS'],
  Folder: ['文件夹', 'DIR'], Wiki: ['Wiki', 'WEB'], Document: ['文档', 'DOC'],
  Section: ['文档章节', 'SEC'], WebPage: ['网页', 'WEB'], Image: ['图片', 'DOC']
};

const clean = value => String(value ?? '').trim();
export function resourceDescription(row) {
  const description = clean(row.Description);
  return description === clean(row.Resource_Name) ? '' : description;
}

export function resourceMatches(row, { scope, type, query, includeSections }) {
  if (scope && row.Scope !== scope) return false;
  if (type === 'reading' ? !['Wiki', 'Document'].includes(row.Resource_Type) : type && row.Resource_Type !== type) return false;
  if (!includeSections && row.Resource_Type === 'Section' && type !== 'Section') return false;
  const search = clean(query).toLowerCase();
  return !search || [row.Resource_Name, row.Description, row.Category].some(value => clean(value).toLowerCase().includes(search));
}

function platformMark(url, compact = false) {
  const platform = resourcePlatform(url);
  const mark = el(compact ? 'small' : 'span', platform, compact ? 'mono' : 'res-chip');
  if (platform.startsWith('Feishu ')) {
    mark.classList.add('res-platform');
    appendResourceSvg(mark, RESOURCE_ICONS.feishu);
  }
  return mark;
}

function segments(label, choices, value, onChange) {
  const group = el('div', '', 'res-segments');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  const controls = choices.map(([key, name]) => {
    const control = button(name, () => {
      for (const [id, item] of controls) item.setAttribute('aria-pressed', String(id === key));
      onChange(key);
    });
    control.setAttribute('aria-pressed', String(key === value));
    group.append(control);
    return [key, control];
  });
  return group;
}

function openResourceSharing(ctx, catalog, shelf, state) {
  const catalogIds = new Set(catalog.map(row => row.Resource_ID));
  const pinnedIds = new Set(shelf.map(row => row.Resource_ID));
  const rows = [...catalog, ...shelf.filter(row => !catalogIds.has(row.Resource_ID))];
  const { scope, type, view, query, includeSections } = state;
  const body = el('div', '', 'view-stack res-share-form');
  const title = field('清单名称', '', { value: '项目资料清单' });
  const existing = el('select');
  existing.setAttribute('aria-label', '创建或更新已有分享');
  const details = field('同时分享资源说明与分类', '', { type: 'checkbox' });
  const folders = field('同时分享所在目录链接', '', { type: 'checkbox' });
  const listing = el('fieldset');
  listing.append(el('legend', '选择要分享的资料'));
  if (!rows.length) listing.append(el('p', '当前筛选没有可分享的链接。', 'muted'));
  const choices = el('div', '', 'res-share-choices');
  const selected = rows.map(row => {
    const id = row.Resource_ID;
    const suffix = !catalogIds.has(id) ? '（置顶 · 筛选之外）' : pinnedIds.has(id) ? '（置顶）' : '';
    const choice = field(row.Resource_Name + suffix, '', { type: 'checkbox', value: catalogIds.has(id) });
    choices.append(choice.wrapper);
    return [row.Resource_ID, choice.input];
  });
  const status = el('p', '', 'muted');
  status.setAttribute('role', 'status');
  const output = el('div', '', 'res-share-output');
  output.hidden = true;
  const actions = el('div', '', 'actions');
  let shares = [];
  let pending;
  async function changeShare(action,payload){
    const key=JSON.stringify([action,payload]);
    if(pending?.key!==key)pending={key,id:crypto.randomUUID()};
    const result=await ctx.resourceShare(action,payload,pending.id);
    pending=null;
    return result;
  }
  let endpoint;
  const selectedShare = () => shares.find(share => share.fileId === existing.value);
  function display(share) {
    const link = new URL('./report.html', location.href);
    link.hash = resourceShareHash(endpoint, share);
    const input = el('input');
    input.readOnly = true;
    input.value = link.href;
    input.setAttribute('aria-label', '客户分享链接');
    input.addEventListener('focus', () => input.select());
    const copy = copyAction('复制分享链接', link.href, {
      notify: message => { status.textContent = message; }
    });
    const links = el('div', '', 'actions');
    links.append(copy, safeLink(link.href, '打开分享页面'));
    output.replaceChildren(input, links);
    output.hidden = false;
  }
  let busy = false;
  async function run(action) {
    busy = true;
    existing.disabled = save.disabled = revoke.disabled = true;
    status.textContent = '';
    try { await action(); }
    catch (error) { status.textContent = error.message; }
    finally {
      existing.disabled = false;
      busy = false;
      updateSelection();
      revoke.disabled = !selectedShare();
    }
  }
  async function refresh(fileId = '') {
    ({ shares, endpoint } = await ctx.resourceShare('listResourceShares'));
    showShares(fileId);
  }
  function showShares(fileId=''){
    existing.replaceChildren(new Option('新建分享', ''), ...shares.map(share => new Option(share.title, share.fileId)));
    existing.value = shares.some(share => share.fileId === fileId) ? fileId : '';
  }
  existing.addEventListener('change', () => {
    const share = selectedShare();
    revoke.disabled = !share;
    output.hidden = true;
    if (share) {
      title.input.value = share.title;
      display(share);
      status.textContent = '保存会用当前勾选的资料替换这条链接的清单。';
    } else status.textContent = '';
    save.textContent = share ? '更新原链接' : '生成分享链接';
  });
  const save = button('生成分享链接', () => run(async () => {
    const ids = selected.filter(([, input]) => input.checked).map(([id]) => id);
    if (!ids.length) throw new Error('请至少勾选一项资料');
    const selectedIds = new Set(ids);
    const layout = {
      pinnedIds: [...pinnedIds].filter(id => selectedIds.has(id)),
      catalogIds: ids.filter(id => catalogIds.has(id)),
      scope, type, view, query, includeSections
    };
    const result = await changeShare('saveResourceShare', {
      title: title.input.value, ids, layout, includeDetails: details.input.checked,
      includeFolders: folders.input.checked, existing: selectedShare()
    });
    endpoint = result.endpoint;
    display(result.share);
    shares=[result.share,...shares.filter(s=>s.fileId!==result.share.fileId)];
    showShares(result.share.fileId);
    save.textContent = '更新原链接';
    status.textContent = '分享已保存。';
  }), 'primary');
  const revoke = button('撤销此分享', () => {
    if (!window.confirm('撤销后，客户将无法再通过这个网址查看清单。确定撤销？')) return;
    void run(async () => {
      const target=selectedShare();
      await changeShare('revokeResourceShare', target);
      shares=shares.filter(s=>s.fileId!==target.fileId);
      output.hidden = true;
      showShares();
      save.textContent = '生成分享链接';
      status.textContent = '分享已撤销。';
    });
  });
  const selection = el('div', '', 'res-share-selection');
  const selectionCount = el('span', '', 'muted');
  selectionCount.setAttribute('role', 'status');
  const selectAll = button('全选', () => {
    const checked = selected.some(([, input]) => !input.checked);
    for (const [, input] of selected) input.checked = checked;
    updateSelection();
  });
  function updateSelection() {
    const count = selected.filter(([, input]) => input.checked).length;
    selectionCount.textContent = `已选 ${count} / ${rows.length} 项`;
    selectAll.textContent = count === rows.length ? '清空选择' : '全选';
    save.disabled = busy || count === 0;
  }
  choices.addEventListener('change', updateSelection);
  if (rows.length) {
    selection.append(selectionCount, selectAll);
    listing.append(selection, choices);
  }
  const settings = el('div', '', 'res-share-settings');
  settings.append(existing, title.wrapper, details.wrapper, folders.wrapper);
  actions.append(save, revoke);
  body.append(el('p', '持有链接的人可查看清单。原文件仍按各自的权限开放。', 'muted'),
    settings,
    el('p', '目录可能包含未选中的资料，能否打开取决于目录本身的权限。', 'muted'),
    listing, actions, output, status);
  updateSelection();
  dialog('分享当前筛选', body, 'res-share-dialog');
  void run(() => refresh());
}

export function renderResources(ctx, { readOnly = false, layout } = {}) {
  const state = ctx.state.resources ||= { scope: '', type: '', view: 'cards', query: '', includeSections: false };
  const content = el('div', '', 'view-stack resources-page');
  const results = el('div', '', 'res-results');
  const shelf = el('div', '', 'res-pinned-grid');
  const counts = el('p', '', 'res-count mono');
  counts.setAttribute('role', 'status');
  const available = ctx.snapshot.data.Resource_Master.filter(row => !isArchived(row));
  const defaults = featured.map(pattern => available.find(row =>
    pattern.test(clean(row.Resource_Name)) && safeLink(row.Link, row.Resource_Name).tagName === 'A')).filter(Boolean);
  const prefs = readOnly ? null : loadResourceLayout(defaults.map(row => row.Resource_ID));
  const byId = new Map(available.map(row => [row.Resource_ID, row]));
  const folderUrls = catalogFolderUrls(ctx.snapshot.data, available);
  const folderLinkFor = row => resourceFolderLink({
    ...row, Parent_Folder_URL: row.Parent_Folder_URL || folderUrls.get(resourceUrlKey(row))
  });
  const pinned = el('section', '', 'res-pinned-section');
  const reset = readOnly ? null : button('重置顺序', () => {
    prefs.customOrder = [];
    saveResourceLayout(prefs);
    draw();
    ctx.notify('已恢复默认顺序');
  });
  let drag = null;

  const pinnedRows = () => {
    const ids = prefs?.pinnedIds ?? layout?.pinnedIds;
    return uniqueResourceUrls(ids ? ids.map(id => byId.get(id)).filter(Boolean) : defaults);
  };

  function togglePin(id) {
    const index = prefs.pinnedIds.indexOf(id);
    if (index < 0) prefs.pinnedIds.push(id);
    else {
      const key = resourceUrlKey(byId.get(id));
      prefs.pinnedIds = prefs.pinnedIds.filter(pinnedId => pinnedId !== id &&
        (!key || resourceUrlKey(byId.get(pinnedId)) !== key));
    }
    saveResourceLayout(prefs);
    drawShelf();
    draw();
    ctx.notify(index < 0 ? '已置顶至顶部资料架' : '已取消置顶');
  }

  function drawShelf() {
    const rows = pinnedRows();
    shelf.replaceChildren(...rows.map(pinnedCard));
    pinned.hidden = rows.length === 0;
    pinned.replaceChildren(el('h2', '置顶资料'), shelf);
  }

  function clearDrag() {
    drag?.card.classList.remove('is-dragging');
    drag?.target?.classList.remove('drag-over');
    drag = null;
  }

  function makeDraggable(card, id, group) {
    if (readOnly || !id) return;
    card.draggable = true;
    card.dataset.resourceId = id;
    const handle = el('span', '⋮⋮', 'res-drag-handle');
    handle.title = '拖拽排序';
    handle.setAttribute('aria-hidden', 'true');
    card.append(handle);
    const interactive = 'a,button,input,select,textarea,[popover],[role="button"]';
    let fromControl = false;
    card.addEventListener('pointerdown', event => {
      fromControl = Boolean(event.target.closest(interactive));
    });
    card.addEventListener('dragstart', event => {
      if (fromControl || event.target.closest(interactive) || !event.dataTransfer) {
        event.preventDefault();
        return;
      }
      clearDrag();
      drag = { card, id, group };
      event.dataTransfer.setData('text/plain', id);
      event.dataTransfer.effectAllowed = 'move';
      card.classList.add('is-dragging');
    });
    card.addEventListener('dragend', clearDrag);
    card.addEventListener('dragover', event => {
      if (drag?.group !== group || drag.id === id) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      drag.target?.classList.remove('drag-over');
      drag.target = card;
      card.classList.add('drag-over');
    });
    card.addEventListener('dragleave', event => {
      if (!card.contains(event.relatedTarget)) card.classList.remove('drag-over');
    });
    card.addEventListener('drop', event => {
      if (drag?.group !== group || drag.id === id) return;
      event.preventDefault();
      const visible = [...card.parentElement.children]
        .map(node => node.dataset.resourceId).filter(Boolean);
      const order = group === 'pinned' ? prefs.pinnedIds :
        orderResources(available, prefs.customOrder).map(row => row.Resource_ID).filter(Boolean);
      const next = moveVisibleResources(order, visible, drag.id, id);
      clearDrag();
      if (group === 'pinned') {
        prefs.pinnedIds = next;
        drawShelf();
      } else {
        prefs.customOrder = next;
        draw();
      }
      saveResourceLayout(prefs);
    });
  }


  function titleLink(row) {
    const link = safeLink(row.Link, row.Resource_Name);
    link.classList.add('res-title');
    link.title = clean(row.Resource_Name);
    return link;
  }

  function ownershipChip(row) {
    const project = ctx.model.projectById.get(row.Owner_Project_ID)?.Project_Code;
    if (!row.Scope) return el('span', '共享资料', 'res-chip');
    const ownership = el('span', row.Scope === 'Global' ? '全局' : project || '项目', 'res-chip');
    ownership.dataset.global = String(row.Scope === 'Global');
    return ownership;
  }

  function metadata(row) {
    const line = el('div', '', 'res-meta');
    line.append(ownershipChip(row));
    if (row.Link) line.append(platformMark(row.Link));
    if (row.Resource_ID) {
      const id = el('span', row.Resource_ID, 'res-id mono');
      id.title = row.Resource_ID;
      line.append(id);
    }
    return line;
  }

  function headingFor(row) {
    const head = el('div', '', 'res-head');
    const details = el('div', '', 'res-head-text');
    details.append(titleLink(row), metadata(row));
    head.append(fileMark(row), details);
    return head;
  }

  function actionsFor(row) {
    const actions = el('div', '', 'res-actions');
    const open = safeLink(row.Link, '打开 ↗');
    if (open.tagName === 'A') {
      open.classList.add('res-open');
      open.setAttribute('aria-label', '打开 ' + row.Resource_Name);
      actions.append(copyAction('复制链接', open.href, ctx), open);
    }
    const folder = folderLinkFor(row);
    if (folder) actions.append(folder);
    const management = [];
    if (!readOnly && row.Resource_ID) {
      const isPinned = prefs.pinnedIds.includes(row.Resource_ID);
      const pin = button(isPinned ? '📌 已置顶' : '📌 置顶', () => togglePin(row.Resource_ID), 'res-pin-action');
      pin.setAttribute('aria-pressed', String(isPinned));
      management.push(pin);
    }
    if (!readOnly&&permitted(ctx.member,'resources')) management.push(button('编辑', () => ctx.openResource(row)));
    if (!readOnly && !ctx.member) management.push(
      button('归档', () => ctx.archiveResource(row), 'res-delete'));
    if (management.length) {
      const popup = el('div', '', 'res-more-popup');
      popup.setAttribute('popover', 'auto');
      const trigger = button('更多', () => {
        if (popup.matches(':popover-open')) {
          popup.hidePopover();
          return;
        }
        const bounds = trigger.getBoundingClientRect();
        const above = bounds.top > window.innerHeight - bounds.bottom;
        popup.style.right = Math.max(8, window.innerWidth - bounds.right) + 'px';
        popup.style.top = above ? 'auto' : (bounds.bottom + 4) + 'px';
        popup.style.bottom = above ? (window.innerHeight - bounds.top + 4) + 'px' : 'auto';
        popup.showPopover({ source: trigger });
      }, 'res-more');
      trigger.setAttribute('aria-label', '更多操作 · ' + row.Resource_Name);
      trigger.setAttribute('aria-expanded', 'false');
      popup.addEventListener('toggle', event => trigger.setAttribute('aria-expanded', String(event.newState === 'open')));
      popup.addEventListener('click', () => {
        if (popup.matches(':popover-open')) popup.hidePopover();
      }, { capture: true });
      popup.append(...management);
      actions.append(trigger, popup);
    }
    return actions;
  }

  function cardFor(row) {
    const card = el('article', '', 'res-card');
    const footer = el('div', '', 'res-footer');
    const category = el('span', clean(row.Category), 'res-category mono');
    category.title = clean(row.Category);
    footer.append(category, actionsFor(row));
    card.append(headingFor(row));
    const description = resourceDescription(row);
    if (description) card.append(el('p', description, 'res-description'));
    card.append(footer);
    makeDraggable(card, row.Resource_ID, 'catalog');
    return card;
  }

  function pinnedCard(row) {
    const card = el('article', '', 'res-pinned');
    const link = safeLink(row.Link, '');
    link.classList.add('res-pinned-link');
    const details = el('div', '', 'res-head-text');
    details.append(el('strong', row.Resource_Name, 'res-pinned-title'));
    const description = resourceDescription(row);
    if (description) details.append(el('small', description, 'res-pinned-description'));
    const arrow = el('span', '↗', 'res-pinned-arrow');
    arrow.setAttribute('aria-hidden', 'true');
    link.replaceChildren(fileMark(row), details, arrow);
    const copy = copyAction('⧉', link.href, ctx);
    copy.classList.add('res-pinned-copy');
    copy.setAttribute('aria-label', '复制链接 · ' + row.Resource_Name);
    copy.title = '复制链接';
    card.append(link);
    const controls = el('div', '', 'res-pinned-tools');
    if (link.tagName === 'A') controls.append(copy);
    const folder = folderLinkFor(row);
    if (folder) controls.append(folder);
    if (!readOnly) {
      const unpin = button('×', () => togglePin(row.Resource_ID), 'res-pinned-remove');
      unpin.title = '取消置顶';
      unpin.setAttribute('aria-label', '取消置顶 · ' + row.Resource_Name);
      controls.append(unpin);
    }
    card.append(controls);
    makeDraggable(card, row.Resource_ID, 'pinned');
    return card;
  }

  const catalogIds = layout ? new Set(layout.catalogIds) : null;
  const filteredRows = () => {
    const rows = orderResources(ctx.model.resources, prefs?.customOrder || []);
    if (catalogIds && ['scope', 'type', 'query', 'includeSections'].every(key => layout[key] === state[key])) {
      return uniqueResourceUrls(rows.filter(row => catalogIds.has(row.Resource_ID)));
    }
    return uniqueResourceUrls(rows.filter(row => !row.Is_Resource_Companion && resourceMatches(row, state)));
  };

  function draw() {
    if (reset) reset.hidden = !prefs.customOrder.length;
    const matches = filteredRows();
    const pinnedUrls = new Set(pinnedRows().map(resourceUrlKey).filter(Boolean));
    const rows = matches.filter(row => !pinnedUrls.has(resourceUrlKey(row)));
    const pinnedCount = matches.length - rows.length;
    counts.textContent = pinnedCount
      ? `目录 ${rows.length} 项 · 置顶命中 ${pinnedCount} 项`
      : `${rows.length} 项资料`;
    if (!rows.length) {
      results.replaceChildren(el('p', matches.length ? '匹配的资料均在置顶资料架中' : '暂无符合条件的资源', 'empty'));
      return;
    }
    if (state.view === 'cards') {
      const grid = el('div', '', 'res-grid');
      grid.append(...rows.map(cardFor));
      results.replaceChildren(grid);
      return;
    }
    const listing = table(['资料名称', '类型 / 平台', '归属项目', '用途说明', '操作'], rows.map(row => {
      const title = el('div', '', 'res-head');
      title.append(fileMark(row), titleLink(row));
      const kind = el('div', '', 'res-table-kind');
      kind.append(el('strong', resourceTypes[row.Resource_Type]?.[0] || row.Resource_Type),
        platformMark(row.Link, true));
      return [title, kind, ownershipChip(row), resourceDescription(row), actionsFor(row)];
    }));
    listing.classList.add('res-table');
    listing.setAttribute('aria-label', '资源目录表');
    results.replaceChildren(listing);
  }

  const controls = el('div', '', 'res-controls');
  const primary = el('div', '', 'res-control-group res-control-primary');
  const filters = el('div', '', 'res-control-group res-control-filters');
  const right = el('div', '', 'res-control-group res-control-right');
  const search = field('搜索资料', '', { type: 'search', value: state.query || '', placeholder: '搜索文档名、说明、分类…' });
  search.wrapper.classList.add('res-search');
  search.input.addEventListener('input', () => { state.query = search.input.value; draw(); });
  const section = field('包含 PPT 章节切片', '', { type: 'checkbox', value: state.includeSections });
  section.wrapper.classList.add('res-section-toggle');
  section.input.addEventListener('change', () => { state.includeSections = section.input.checked; draw(); });
  function syncSection() {
    section.input.checked = state.type === 'Section' || Boolean(state.includeSections);
    section.input.disabled = state.type === 'Section';
  }
  const types = [['', '全部类型'], ['Presentation', 'PPT 汇报'], ['Spreadsheet', '表格 BOM'],
    ['Folder', '文件夹'], ['reading', 'Wiki / 文档'], ['Section', '文档章节'],
    ['WebPage', '网页'], ['Image', '图片']];
  const type = segments('资源类型', types, state.type, value => { state.type = value; syncSection(); draw(); });
  syncSection();
  filters.append(segments('资源范围', [['', '全部范围'], ['Global', '公共'], ['Project', '项目专属']],
    state.scope, value => { state.scope = value; draw(); }), type, section.wrapper);
  right.append(segments('资源视图', [['cards', '卡片'], ['table', '目录表']], state.view,
    value => { state.view = value; draw(); }));
  if (!readOnly) right.append(reset);
  if(!readOnly&&permitted(ctx.member,'resources'))right.append(button('＋ 新增资源',()=>ctx.openResource(),'primary'));
  if (!readOnly && ctx.mode === 'gas' && ctx.resourceShare) {
    right.prepend(button('分享当前筛选', () => {
      const catalog = filteredRows().filter(row => resourceUrlKey(row));
      const byUrl = new Map(catalog.map(row => [resourceUrlKey(row), row]));
      const shelfRows = pinnedRows().filter(row => resourceUrlKey(row))
        .map(row => byUrl.get(resourceUrlKey(row)) ?? row);
      return openResourceSharing(ctx, catalog, shelfRows, state);
    }));
  }
  primary.append(search.wrapper, right);
  controls.append(primary, filters);
  content.append(controls);
  drawShelf();
  draw();
  content.append(pinned, counts, results);
  return { content };
}
