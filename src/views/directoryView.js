import { STATUS, STATUS_LABEL, activeLoad, driLoads } from '../model.js';
import { button, dropdown, el, heading, panel, safeLink, table, unique } from '../ui.js';

export function renderDri(ctx) {
  const state = ctx.state.dri ||= { entity: '' };
  const content = el('div', '', 'view-stack');
  const people = el('div');
  const loads = driLoads(ctx.model);
  function drawPeople() {
    const rows = loads.filter(row => !state.entity || row.Entity_Type === state.entity);
    const matrix = table(['DRI', '实体类型', '组织 / 职责', '在办', ...STATUS.map(key => STATUS_LABEL[key])],
      rows.map(row => [row.DRI_Name, row.Entity_Type, [row.Organization, row.Department_Role].filter(Boolean).join(' / '),
        activeLoad(row), ...STATUS.map(key => row.counts[key] || 0)]));
    matrix.classList.add('dri-table');
    people.replaceChildren(matrix);
  }
  drawPeople();
  content.append(heading('DRI'), panel('DRI 负荷矩阵', [
    dropdown('实体类型', [['', '全部'], ...unique(loads.map(row => row.Entity_Type))],
      value => { state.entity = value; drawPeople(); }, state.entity), people
  ]));
  return { content };
}

export function renderResources(ctx) {
  const state = ctx.state.resources ||= { scope: '', type: '' };
  const content = el('div', '', 'view-stack');
  const resources = el('div');
  function drawResources() {
    const rows = ctx.model.resources.filter(row => (!state.scope || row.Scope === state.scope) &&
      (!state.type || row.Resource_Type === state.type));
    const listing = table(['资源', '类型', '范围', '所属项目', '说明', '操作'], rows.map(row => [
      row.Link ? safeLink(row.Link, row.Resource_Name) : row.Resource_Name, row.Resource_Type,
      row.Scope === 'Global' ? '全局' : '项目', ctx.model.projectById.get(row.Owner_Project_ID)?.Project_Code, row.Description,
      (() => {
        const actions = el('div', '', 'actions');
        actions.append(button('编辑', () => ctx.openResource(row)), button('删除', () => ctx.archiveResource(row)));
        return actions;
      })()
    ]));
    listing.classList.add('resources-table');
    resources.replaceChildren(listing);
  }
  drawResources();
  const filters = el('div', '', 'filters');
  filters.append(dropdown('范围', [['', '全部'], ['Global', '全局'], ['Project', '项目']],
    value => { state.scope = value; drawResources(); }, state.scope),
  dropdown('类型', [['', '全部'], ...unique(ctx.model.resources.map(row => row.Resource_Type))],
    value => { state.type = value; drawResources(); }, state.type));
  content.append(heading('资源库', [button('新增资源', () => ctx.openResource(), 'primary')]),
    panel('资源目录', [filters, resources]));
  return { content };
}

