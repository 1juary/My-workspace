import { resourceFolderLink } from '../ui.js';
import { resourceShareHash } from '../resourceShareLink.js';
import { loadResourceLayout, saveResourceLayout, orderResources, moveVisibleResources, resourceUrlKey, uniqueResourceUrls, catalogFolderUrls } from '../resourceLayout.js';
import { RESOURCE_ICONS, isFeishuHost, appendResourceSvg, fileMark } from '../resourceIcons.js';
export { resolveResourceIcon } from '../resourceIcons.js';
import { STATUS, STATUS_LABEL, driLoads, isOverdue, today } from '../model.js';
import { tabs } from '../forms.js';
import { isArchived } from '../schema.js';
import { badge, button, dialog, el, field, heading, panel, safeLink, table } from '../ui.js';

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
  const content = el('div', '', 'view-stack directory-dri');
  const toolbar = el('div', '', 'directory-toolbar');
  const filters = el('div', '', 'directory-controls');
  const search = field('搜索 DRI', '', { type: 'search', value: state.query || '', placeholder: '搜索姓名、组织或职能' });
  search.wrapper.classList.add('directory-search');
  const count = el('p', '', 'directory-result-count muted');
  count.setAttribute('role', 'status');
  search.input.addEventListener('input', () => { state.query = search.input.value; drawResults(); });
  toolbar.append(search.wrapper, filters, count);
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
    metric('有待办任务', registeredLoad.filter(row => row.stats.open).length, '在册主体 · 含未开始、进行中及阻塞'),
    metric('有逾期或阻塞', registeredLoad.filter(row => row.stats.warning).length, '在册主体'),
    metric('平均交付率', average, '各有任务主体的完成率均值，取消任务除外')
  );
  overview.children[2].classList.add('directory-metric-risk');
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
    const view = tabs([['cards', '卡片'], ['table', '任务矩阵']], state.view,
      value => { state.view = value; draw(); });
    const entities = [...new Set([...entityTypes, ...loads.map(row => row.entity)])];
    filters.replaceChildren(view, assigned.wrapper,
      tabs([['', '全部主体'], ...entities.map(type => [type, type])], state.entity, value => { state.entity = value; draw(); }));
    drawResults();
  }

  function drawResults() {
    const query = (state.query || '').trim().toLowerCase();
    const rows = loads.filter(row => (!state.entity || row.entity === state.entity) &&
      (!state.assigned || row.tasks.length) &&
      (!query || [row.DRI_Name, row.Organization, row.Department_Role].some(value =>
        String(value || '').toLowerCase().includes(query))));
    count.textContent = rows.length + ' 个主体';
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
      const name = row.DRI_Name || '未命名';
      const avatar = el('span', Array.from(name).slice(0, /[\\u3000-\\u9fff]/.test(name[0]) ? 1 : 2).join(''), 'directory-avatar');
      avatar.setAttribute('aria-hidden', 'true');
      const identity = el('div', '', 'directory-identity');
      const open = button(name, () => viewPerson(row), 'text-button');
      open.title = name;
      identity.append(open, el('span', row.entity, 'directory-entity'));
      title.append(avatar, identity);
      const role = el('p', roleOf(row), 'directory-role muted');
      role.title = role.textContent;
      card.append(title, role, workload(row.stats));
      const actions = el('div', '', 'directory-card-footer');
      if (row.stats.warning) actions.append(badge('逾期 / 阻塞', 'risk'));
      const email = emailOf(row);
      if (email) actions.append(copyAction('复制邮箱', email, ctx));
      card.append(actions);
      grid.append(card);
    }
    results.replaceChildren(grid);
  }

  draw();
  content.append(heading('DRI 负荷'), overview, toolbar, results);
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
  const body = el('div', '', 'view-stack');
  const title = field('清单名称', '', { value: '项目资料清单' });
  const existing = el('select');
  existing.setAttribute('aria-label', '创建或更新已有分享');
  const details = field('同时分享资源说明与分类', '', { type: 'checkbox' });
  const folders = field('同时分享所在目录链接', '', { type: 'checkbox' });
  const listing = el('fieldset');
  listing.append(el('legend', '选择要分享的资料'));
  if (!rows.length) listing.append(el('p', '当前筛选没有可分享的链接。', 'muted'));
  const selected = rows.map(row => {
    const id = row.Resource_ID;
    const suffix = !catalogIds.has(id) ? '（置顶 · 筛选之外）' : pinnedIds.has(id) ? '（置顶）' : '';
    const choice = field(row.Resource_Name + suffix, '', { type: 'checkbox', value: catalogIds.has(id) });
    listing.append(choice.wrapper);
    return [row.Resource_ID, choice.input];
  });
  const status = el('p', '', 'muted');
  status.setAttribute('role', 'status');
  const output = el('div', '', 'actions');
  const actions = el('div', '', 'actions');
  let shares = [];
  let endpoint;
  const selectedShare = () => shares.find(share => share.fileId === existing.value);
  function display(share) {
    const link = new URL('./report.html', location.href);
    link.hash = resourceShareHash(endpoint, share);
    const input = el('input');
    input.readOnly = true;
    input.value = link.href;
    input.setAttribute('aria-label', '客户分享链接');
    output.replaceChildren(input, copyAction('复制分享链接', link.href, ctx), safeLink(link.href, '预览客户页面'));
  }
  async function run(action) {
    existing.disabled = save.disabled = revoke.disabled = true;
    status.textContent = '';
    try { await action(); }
    catch (error) { status.textContent = error.message; }
    finally {
      existing.disabled = false;
      save.disabled = !rows.length;
      revoke.disabled = !selectedShare();
    }
  }
  async function refresh(fileId = '') {
    ({ shares, endpoint } = await ctx.resourceShare('listResourceShares'));
    existing.replaceChildren(new Option('新建分享', ''), ...shares.map(share => new Option(share.title, share.fileId)));
    existing.value = shares.some(share => share.fileId === fileId) ? fileId : '';
  }
  existing.addEventListener('change', () => {
    const share = selectedShare();
    revoke.disabled = !share;
    output.replaceChildren();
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
    const result = await ctx.resourceShare('saveResourceShare', {
      title: title.input.value, ids, layout, includeDetails: details.input.checked,
      includeFolders: folders.input.checked, existing: selectedShare()
    });
    endpoint = result.endpoint;
    display(result.share);
    await refresh(result.share.fileId);
    save.textContent = '更新原链接';
    status.textContent = '分享已保存。';
  }), 'primary');
  const revoke = button('撤销此分享', () => {
    if (!window.confirm('撤销后，客户将无法再通过这个网址查看清单。确定撤销？')) return;
    void run(async () => {
      await ctx.resourceShare('revokeResourceShare', selectedShare());
      output.replaceChildren();
      await refresh();
      save.textContent = '生成分享链接';
      status.textContent = '分享已撤销。';
    });
  });
  actions.append(save, revoke);
  body.append(el('p', '持有链接的人可查看清单。原文件仍按各自的权限开放。', 'muted'),
    existing, title.wrapper, details.wrapper, folders.wrapper,
    el('p', '目录可能包含未选中的资料，能否打开取决于目录本身的权限。', 'muted'),
    listing, actions, output, status);
  dialog('分享当前筛选', body);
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
    pinned.replaceChildren(el('h2', '置顶资料架'),
      rows.length ? shelf : el('p', '暂无置顶资料', 'muted'));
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
    const interactive = 'a,button,input,select,textarea,[role="button"]';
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
    if (!readOnly && row.Resource_ID) {
      const isPinned = prefs.pinnedIds.includes(row.Resource_ID);
      const pin = button(isPinned ? '📌 已置顶' : '📌 置顶', () => togglePin(row.Resource_ID), 'res-pin-action');
      pin.setAttribute('aria-pressed', String(isPinned));
      actions.append(pin);
    }
    if (!readOnly) actions.append(button('编辑', () => ctx.openResource(row), 'res-manage'),
      button('删除', () => ctx.archiveResource(row), 'res-manage res-delete'));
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
    counts.textContent = matches.length + ' 项资料';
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
    results.replaceChildren(listing);
  }

  const controls = el('div', '', 'res-controls');
  const left = el('div', '', 'res-control-group res-control-filters');
  const secondary = el('div', '', 'res-control-secondary');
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
  left.append(search.wrapper, segments('资源范围', [['', '全部范围'], ['Global', 'Global 公共'], ['Project', 'Project 项目专属']],
    state.scope, value => { state.scope = value; draw(); }), type);
  right.append(segments('资源视图', [['cards', '资料卡片库'], ['table', '高密度目录表']], state.view,
    value => { state.view = value; draw(); }));
  if (!readOnly) right.append(reset, button('＋ 新增资源', () => ctx.openResource(), 'primary'));
  if (!readOnly && ctx.mode === 'gas' && ctx.resourceShare) {
    right.prepend(button('分享当前筛选', () => {
      const catalog = filteredRows().filter(row => resourceUrlKey(row));
      const byUrl = new Map(catalog.map(row => [resourceUrlKey(row), row]));
      const shelfRows = pinnedRows().filter(row => resourceUrlKey(row))
        .map(row => byUrl.get(resourceUrlKey(row)) ?? row);
      return openResourceSharing(ctx, catalog, shelfRows, state);
    }));
  }
  secondary.append(section.wrapper, right);
  controls.append(left, secondary);
  drawShelf();
  draw();
  if (!readOnly || layout || pinnedRows().length) content.append(pinned);
  content.append(controls, counts, results);
  return { content };
}
