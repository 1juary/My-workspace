import { el } from './ui.js';

export const isFeishuHost = host => /(?:^|\.)(feishu\.cn|larksuite\.com)$/.test(host);

const outlineIcon = paths => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' + paths + '</svg>';

export const RESOURCE_ICONS = {
  folder: { cls: 'icon-folder', tag: 'DIR', svg: outlineIcon('<path d="M3 6a2 2 0 0 1 2-2h4.5l2 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6zM3 10h18"/>') },
  ppt: { cls: 'icon-ppt', tag: 'PPT', svg: outlineIcon('<path d="M3 4h18v12H3zM2 4h20M12 16v4M8 20h8M8 12v-3M12 12V8M16 12v-2"/>') },
  excel: { cls: 'icon-excel', tag: 'XLS', svg: outlineIcon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M9 4v16M15 9v11"/>') },
  word: { cls: 'icon-word', tag: 'DOC', svg: outlineIcon('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5"/>') },
  feishu: { cls: 'icon-feishu', tag: '', svg: '<svg viewBox="0 0 24 24" fill="none"><path d="M8.4 4.2L15.6 4.2L18.2 9.4L13.5 11.8Z" fill="#00D6B9"/><path d="M13.5 11.8L18.2 9.4L21.5 9.4C19.6 13.4 16.4 15.8 12.2 16.2Z" fill="#1456F0"/><path d="M4.2 8.2C6.4 10.6 9.4 11.8 13.5 11.8L12.2 16.2C8.2 16.5 5.4 15.3 4.2 13.6Z" fill="#3370FF"/></svg>' },
  generic: { cls: 'icon-generic', tag: 'WEB', svg: outlineIcon('<circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14.5 14.5 0 0 1 0 18M12 3a14.5 14.5 0 0 0 0 18"/>') }
};

export function resolveResourceIcon(row) {
  const { Resource_Type: type, Resource_Name: name, Link: link } = row;
  if (Object.hasOwn(RESOURCE_ICONS, row.Resource_Icon)) return RESOURCE_ICONS[row.Resource_Icon];
  const filename = String(name ?? '').trim();
  let host = '';
  let path = '';
  try {
    const url = new URL(link);
    host = url.hostname;
    path = url.pathname.toLowerCase();
  } catch { /* Unlinked resources can still match their type or filename. */ }
  if (type === 'Folder' || path.includes('/folders/')) return RESOURCE_ICONS.folder;
  if (type === 'Presentation' || /\.pptx?$/i.test(filename) ||
      (host === 'docs.google.com' && path.startsWith('/presentation'))) return RESOURCE_ICONS.ppt;
  if (type === 'Spreadsheet' || /\.(xlsx?|csv)$/i.test(filename) || /\/(spreadsheets|sheets)\//.test(path)) return RESOURCE_ICONS.excel;
  if (type === 'Document' || /\.(docx?|pdf)$/i.test(filename) || /\/(document|docx)\//.test(path)) return RESOURCE_ICONS.word;
  if (isFeishuHost(host)) return RESOURCE_ICONS.feishu;
  return RESOURCE_ICONS.generic;
}

export function appendResourceSvg(target, icon) {
  target.insertAdjacentHTML('afterbegin', icon.svg);
  target.firstElementChild.setAttribute('aria-hidden', 'true');
  target.firstElementChild.setAttribute('focusable', 'false');
}

export function fileMark(row) {
  const icon = resolveResourceIcon(row);
  const mark = el('span', '', 'res-file ' + icon.cls);
  mark.setAttribute('aria-hidden', 'true');
  appendResourceSvg(mark, icon);
  if (icon.tag) mark.append(el('span', icon.tag, 'icon-subtag mono'));
  return mark;
}

