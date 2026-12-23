import {paintTables,bindTables} from './updateTables.js';
import {summaryOf} from './gridCodec.js';
import {paintItems} from './items.js';
export function el(tag, text = '', className = '') {
  const node = document.createElement(tag);
  if (text !== '') node.textContent = text;
  if (className) node.className = className;
  if(typeof text==='string'&&text.includes('|')&&text.includes('---')){
    if(['p','h3'].includes(tag)&&paintTables(node,text))return node;
    if(['span','summary','button','small'].includes(tag))node.textContent=text=summaryOf(text);
  }
  if(text)paintItems(node,text);
  return node;
}

export function button(text, handler, className = '') {
  const node = el('button', text, className);
  node.type = 'button';
  node.addEventListener('click', handler);
  return node;
}

export function clear(node, children = []) { node.replaceChildren(...children); }

export function heading(title, actions = []) {
  const row = el('div', '', 'heading page-heading');
  row.append(el('h1', title));
  if (actions.length) {
    const tray = el('div', '', 'actions');
    tray.append(...actions);
    row.append(tray);
  }
  return row;
}

export function panel(title, children = []) {
  const section = el('section', '', 'panel');
  if (title) section.append(el('h2', title));
  section.append(...children);
  return section;
}

export function table(headers, rows, empty = '暂无记录') {
  if (!rows.length) return el('p', empty, 'empty');
  const scroll = el('div', '', 'scroll-table');
  scroll.tabIndex = 0;
  const tableNode = el('table');
  const head = tableNode.createTHead().insertRow();
  for (const name of headers) {
    const cell = el('th', name);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = tableNode.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) {
      const cell = row.insertCell();
      if (value instanceof Node) cell.append(value);
      else if(typeof value==='string'&&value.includes('|')&&paintTables(cell,value))continue;
      else cell.textContent = value === '' || value == null ? '—' : String(value);
    }
  }
  scroll.append(tableNode);
  return scroll;
}

export function badge(text, color = '') {
  const node = el('span', text || '—', 'badge status-badge');
  if (color) node.dataset.tone = color;
  return node;
}

export function field(label, name, options = {}) {
  const { choices, type = 'text', value = '', required = false, placeholder = '', min, max, maxLength, step } = options;
  const wrapper = el('label', label, 'field');
  const input = el(choices ? 'select' : type === 'textarea' ? 'textarea' : 'input');
  if (input.tagName === 'INPUT') input.type = type;
  input.name = name;
  input.required = required;
  if (min !== undefined) input.min = min;
  if (max !== undefined) input.max = max;
  if (maxLength !== undefined) input.maxLength = maxLength;
  if (step !== undefined) input.step = step;
  if (type === 'checkbox') input.checked = Boolean(value);
  if (choices) {
    for (const choice of choices) {
      const [key, text] = Array.isArray(choice) ? choice : [choice, choice];
      const option = el('option', text);
      option.value = key;
      input.append(option);
    }
  }
  if (type !== 'checkbox') input.value = value;
  input.placeholder = placeholder;
  wrapper.append(input);
  if(type==='textarea'&&['Fact','Impact','Next_Step'].includes(name))bindTables(input);
  return { wrapper, input };
}

export function safeLink(value, label) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return el('span', label || '链接不可用');
    const link = el('a', label || url.hostname);
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  } catch { return el('span', label || '链接不可用'); }
}

export function dropdown(label, values, onChange, selected = '') {
  const control = field(label, '', { choices: values, value: selected });
  control.input.addEventListener('change', () => onChange(control.input.value));
  return control.wrapper;
}

export function unique(values) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
}

export function dialog(title, body, className = '', { modal = true, parent = document.body } = {}) {
  const shell = el('dialog', '', className);
  const bar = el('div', '', 'heading dialog-heading');
  const label = el('h2', title);
  label.id = 'modal-heading-' + crypto.randomUUID();
  shell.setAttribute('aria-labelledby', label.id);
  bar.append(label, button('关闭', () => shell.close()));
  shell.append(bar, body);
  shell.addEventListener('close', () => shell.remove(), { once: true });
  parent.append(shell);
  if (modal) shell.showModal();
  else shell.show();
  return shell;
}

export function lineIcon(path) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [attr, value] of Object.entries({
    viewBox:'0 0 24 24', width:16, height:16, fill:'none', stroke:'currentColor',
    'stroke-linejoin':'round', 'stroke-linecap':'round', 'stroke-width':1.8, 'aria-hidden':'true'
  })) svg.setAttribute(attr, value);
  const shape = document.createElementNS(ns, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

export function resourceFolderLink(resource) {
  if (!resource.Parent_Folder_URL || resource.Parent_Folder_URL === resource.Link) return null;
  const folder = safeLink(resource.Parent_Folder_URL, '打开所在目录');
  if (folder.tagName !== 'A') return null;
  folder.className = 'linked-resource-folder';
  folder.title = '打开所在目录';
  folder.setAttribute('aria-label', '打开所在目录 · ' + resource.Resource_Name);
  folder.append(lineIcon('M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 3h18'));
  return folder;
}

export function resourceList(resources, controls) {
  if (!resources.length) return el('p', '暂无关联资源', 'muted');
  const list = el('ul', '', 'plain-list');
  for (const resource of resources) {
    const row = el('li');
    const label = el('div', '', 'linked-resource-name');
    label.append(safeLink(resource.Link, resource.Resource_Name));
    const folder = resourceFolderLink(resource);
    if (folder) label.append(folder);
    row.append(label, el('span', resource.relation || resource.Resource_Type, 'muted'));
    if (controls && resource.relationId) row.append(controls(resource));
    list.append(row);
  }
  return list;
}


export function projectHealthCard([code, name, phase, status, date, count, done, late]) {
  const card = el('article', '', 'spec-card');
  const top = el('div', '', 'heading');
  top.append(el('strong', code, 'mono'), badge(status, status === '正常' ? 'good' : 'warn'));
  const segments = el('div', '', 'health-segments');
  segments.setAttribute('aria-hidden', 'true');
  const filled = count ? Math.round(done * 10 / count) : 0;
  for (let i = 0; i < 10; i++) segments.append(el('span', '', i < filled ? 'filled' : ''));
  card.append(top, el('h3', name), el('p', [phase, date].filter(Boolean).join(' · '), 'muted'),
    segments, el('p', '已完成 ' + done + ' / ' + count + (late == null ? '' : ' · 已逾期 ' + late), 'mono'));
  return card;
}
