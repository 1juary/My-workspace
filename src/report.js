import { renderResources } from './views/directoryView.js?v=resource-layout-1';
import { imagePreview } from './attachments.js';
import { parseReport } from './share.js';
import { parseResourceShareHash } from './resourceShareLink.js';
import { bossBriefSections, reportSections } from './views/bossView.js';
import { el, heading, panel, safeLink } from './ui.js';

const root = document.getElementById('report');
root.replaceChildren();
try {
  if (location.hash.startsWith('#resources.') || location.hash.startsWith('#r1.')) {
    await renderResourceShare(location.hash);
  } else if (location.hash.startsWith('#task.')) {
    await renderTaskShare(location.hash);
  } else if (location.hash.startsWith('#item.')) {
    const code = location.hash.slice(6);
    if (!/^[\w-]{1,16000}$/.test(code)) throw new Error('链接无效');
    const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
    const item = JSON.parse(new TextDecoder().decode(bytes));
    if (!Array.isArray(item) || ![6, 10, 13].includes(item.length) || item.some(value => typeof value !== 'string')) throw new Error('链接无效');
    const [project, task, date, fact, impact, next, updateImage, updateCaption, taskImage, taskCaption, text, author, sentAt] = item;
    root.append(heading(task || project), el('p', [task && project, date, '动态快照'].filter(Boolean).join(' · '), 'muted'));
    for (const [label, value] of [['事实', fact], ['影响', impact], ['下一步', next]]) {
      if (value) root.append(panel(label, [el('p', value, 'shared-update-text')]));
    }
    if (text) root.append(sharedComment({ text, author, sentAt }));
    for (const [title, url, caption] of [['动态图片', updateImage, updateCaption], ['任务图片', taskImage, taskCaption]]) {
      if (!/^https?:\/\//i.test(url || '')) continue;
      const content = url.split('\n').map(src=>imagePreview(src,title));
      if (caption) content.push(el('p', caption, 'shared-update-text'));
      root.append(panel(title, content));
    }
  } else {
    const report = parseReport(location.hash);
    if (report.brief) {
      root.classList.add('view-stack', 'boss-brief');
      root.append(heading('BOSS 汇报'), ...bossBriefSections(report));
    } else {
      root.append(heading('项目汇报'), el('p', '汇报日期 ' + report.day, 'muted'), ...reportSections(report));
    }
  }
} catch {
  root.replaceChildren();
  if (root.classList.contains('resource-share-report')) {
    root.append(heading('资料清单'), el('p', '无法读取资料清单。链接可能不完整、已撤销，或网络暂时不可用。', 'error'));
  } else {
    root.append(heading('项目汇报'), el('p', '汇报链接无效或不完整。', 'error'));
  }
}



async function renderResourceShare(hash) {
  document.documentElement.classList.add('aw');
  root.classList.add('resource-share-report');
  document.title = '资料清单';
  const { endpoint, fileId, secret } = parseResourceShareHash(hash);
  root.append(el('p', '正在读取资料清单…', 'muted'));
  const response = await fetch(endpoint, {
    method: 'POST', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(25000),
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'readResourceShare', payload: { fileId, secret } })
  });
  if (!response.ok) throw new Error('无法读取资料清单');
  const { ok, snapshot } = await response.json();
  if (!ok || !Array.isArray(snapshot?.rows)) throw new Error('分享已撤销或链接无效');
  document.title = snapshot.title || '资料清单';
  const rows = snapshot.rows.map(([name, type, url, meta]) => ({
    Resource_ID: meta?.id, Resource_Name: name, Resource_Type: type, Link: url, Scope: meta?.scope,
    Owner_Project_ID: meta?.project, Resource_Icon: meta?.icon,
    Description: meta?.description, Category: meta?.category, Parent_Folder_URL: meta?.parentFolderUrl
  }));
  const projectById = new Map(rows.filter(row => row.Owner_Project_ID)
    .map(row => [row.Owner_Project_ID, { Project_Code: row.Owner_Project_ID }]));
  const layout = snapshot.layout?.version === 1 && Array.isArray(snapshot.layout.pinnedIds) &&
    Array.isArray(snapshot.layout.catalogIds) ? snapshot.layout : undefined;
  const status = el('p', '', 'share-copy-status');
  status.setAttribute('role', 'status');
  let copyFeedbackTimer;
  const { content } = renderResources({
    notify: message => {
      clearTimeout(copyFeedbackTimer);
      status.textContent = message;
      copyFeedbackTimer = setTimeout(() => { status.textContent = ''; }, 3000);
    },
    state: { resources: layout ? { ...layout } :
      { scope: '', type: '', view: 'cards', query: '', includeSections: true } },
    model: { resources: rows, projectById },
    snapshot: { data: { Resource_Master: rows } }
  }, { readOnly: true, layout });
  const header = el('header', '', 'res-share-heading');
  header.append(el('h1', document.title), el('span', '只读分享', 'res-chip'));
  root.replaceChildren(header, content, status);
}

async function renderTaskShare(hash) {
  const parts = /^#task\.(.+)\.([\w-]{10,150})\.([a-f0-9-]{36})$/.exec(hash);
  if (!parts) throw new Error('链接无效');
  const [, encodedEndpoint, fileId, secret] = parts;
  const endpoint = decodeURIComponent(encodedEndpoint);
  if (!/^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(endpoint)) throw new Error('链接无效');
  root.append(el('p', '正在读取任务快照…', 'muted'));
  const response = await fetch(endpoint, { method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, credentials: 'omit',
    body: JSON.stringify({ action: 'readTaskShare', payload: { fileId, secret } }),
    signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error('无法读取任务');
  const { ok, snapshot } = await response.json();
  if (!ok || !snapshot || !Array.isArray(snapshot.updates)) throw new Error('链接无效');
  const details = el('dl', '', 'task-meta');
  for (const [label, value] of snapshot.details) {
    if (value !== '' && value != null) details.append(el('dt', label), el('dd', String(value)));
  }
  const timeline = el('div', '', 'view-stack history-rail');
  let selected;
  for (const update of snapshot.updates) {
    const entry = el('article', '', 'update-entry');
    if (update.id === snapshot.highlighted) {
      selected = entry;
      entry.classList.add('mentioned-update');
      entry.tabIndex = -1;
      entry.append(el('strong', '@ 关注的动态'));
    }
    entry.append(el('p', [update.date, update.type, update.status].filter(Boolean).join(' · '), 'muted'));
    for (const [label, value] of [['事实', update.fact], ['影响', update.impact], ['下一步', update.next]]) {
      if (value) entry.append(el('p', label + (value.includes('|')?'\n':' · ') + value, 'shared-update-text'));
    }
    entry.append(...sharedMedia(update));
    if (entry === selected && snapshot.comment?.text) {
      root.classList.add('task-report-with-comment');
      const row = el('div', '', 'shared-annotation');
      row.append(entry, sharedComment(snapshot.comment));
      timeline.append(row);
    } else {
      timeline.append(entry);
    }
  }
  root.replaceChildren(heading(snapshot.title), el('p', snapshot.project + ' · 任务快照', 'muted'),
    panel('任务资料', [details, ...sharedMedia(snapshot)]), panel('动态记录', [timeline]));
  if (snapshot.followsPublished) {
    root.children[1].append(' · 随已发布动态更新');
  }
  if (selected) {
    selected.focus({ preventScroll: true });
    selected.scrollIntoView({ block: 'center' });
  }
}

function sharedComment({ text, author, sentAt }) {
  const card = el('aside', '', 'shared-comment');
  card.setAttribute('aria-label', '邮件留言');
  const time = el('time', '', 'muted');
  const date = new Date(sentAt);
  if (Number.isFinite(date.getTime())) {
    time.dateTime = sentAt;
    time.textContent = new Intl.DateTimeFormat('zh-CN', {
      dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai'
    }).format(date);
  }
  card.append(el('strong', author || '邮件留言'), time, el('p', text, 'shared-update-text'));
  return card;
}

function sharedMedia({ image, resources }) {
  const elements = [];
  if (image?.[0] && /^https?:\/\//i.test(image[0])) {
    const group = el('div', '', 'view-stack');
    for(const url of image[0].split('\n'))group.append(imagePreview(url),safeLink(url,'打开原图'));
    if (image[1]) group.append(el('p', image[1], 'shared-update-text'));
    elements.push(group);
  }
  if (resources?.length) {
    const list = el('ul', '', 'plain-list');
    for (const [name, url] of resources) {
      const item = el('li');
      item.append(safeLink(url, name));
      list.append(item);
    }
    elements.push(panel('关联资源', [list]));
  }
  return elements;
}
