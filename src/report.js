import { imagePreview } from './attachments.js';
import { parseReport } from './share.js';
import { reportSections } from './views/bossView.js';
import { el, heading, panel, safeLink } from './ui.js';

const root = document.getElementById('report');
try {
  if (location.hash.startsWith('#task.')) {
    await renderTaskShare(location.hash);
  } else if (location.hash.startsWith('#item.')) {
    const code = location.hash.slice(6);
    if (!/^[\w-]{1,16000}$/.test(code)) throw new Error('������Ч');
    const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
    const item = JSON.parse(new TextDecoder().decode(bytes));
    if (!Array.isArray(item) || ![6, 10, 13].includes(item.length) || item.some(value => typeof value !== 'string')) throw new Error('������Ч');
    const [project, task, date, fact, impact, next, updateImage, updateCaption, taskImage, taskCaption, text, author, sentAt] = item;
    root.append(heading(task || project), el('p', [task && project, date, '��̬����'].filter(Boolean).join(' �� '), 'muted'));
    for (const [label, value] of [['��ʵ', fact], ['Ӱ��', impact], ['��һ��', next]]) {
      if (value) root.append(panel(label, [el('p', value, 'shared-update-text')]));
    }
    if (text) root.append(sharedComment({ text, author, sentAt }));
    for (const [title, url, caption] of [['��̬ͼƬ', updateImage, updateCaption], ['����ͼƬ', taskImage, taskCaption]]) {
      if (!/^https?:\/\//i.test(url || '')) continue;
      const content = [imagePreview(url, title), safeLink(url, '���±�ǩҳ��ԭͼ')];
      if (caption) content.push(el('p', caption, 'shared-update-text'));
      root.append(panel(title, content));
    }
  } else {
    const report = parseReport(location.hash);
    root.append(heading('��Ŀ�㱨'), el('p', '�㱨���� ' + report.day, 'muted'), ...reportSections(report));
  }
} catch {
  root.replaceChildren();
  root.append(heading('��Ŀ�㱨'), el('p', '�㱨������Ч��������', 'error'));
}



async function renderTaskShare(hash) {
  const parts = /^#task\.(.+)\.([\w-]{10,150})\.([a-f0-9-]{36})$/.exec(hash);
  if (!parts) throw new Error('������Ч');
  const [, encodedEndpoint, fileId, secret] = parts;
  const endpoint = decodeURIComponent(encodedEndpoint);
  if (!/^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(endpoint)) throw new Error('������Ч');
  root.append(el('p', '���ڶ�ȡ������ա�', 'muted'));
  const response = await fetch(endpoint, { method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, credentials: 'omit',
    body: JSON.stringify({ action: 'readTaskShare', payload: { fileId, secret } }),
    signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error('�޷���ȡ����');
  const { ok, snapshot } = await response.json();
  if (!ok || !snapshot || !Array.isArray(snapshot.updates)) throw new Error('������Ч');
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
      entry.append(el('strong', '@ ��ע�Ķ�̬'));
    }
    entry.append(el('p', [update.date, update.type, update.status].filter(Boolean).join(' �� '), 'muted'));
    for (const [label, value] of [['��ʵ', update.fact], ['Ӱ��', update.impact], ['��һ��', update.next]]) {
      if (value) entry.append(el('p', label + ' �� ' + value, 'shared-update-text'));
    }
    entry.append(...sharedMedia(update));
    if (entry === selected && snapshot.comment?.text) {
      const row = el('div', '', 'shared-annotation');
      row.append(entry, sharedComment(snapshot.comment));
      timeline.append(row);
    } else {
      timeline.append(entry);
    }
  }
  root.replaceChildren(heading(snapshot.title), el('p', snapshot.project + ' �� �������', 'muted'),
    panel('��������', [details, ...sharedMedia(snapshot)]), panel('��̬��¼', [timeline]));
  if (snapshot.followsPublished) {
    root.children[1].append(' �� ���ѷ�����̬����');
  }
  if (selected) {
    selected.focus({ preventScroll: true });
    selected.scrollIntoView({ block: 'center' });
  }
}

function sharedComment({ text, author, sentAt }) {
  const card = el('aside', '', 'shared-comment');
  card.setAttribute('aria-label', '�ʼ�����');
  const time = el('time', '', 'muted');
  const date = new Date(sentAt);
  if (Number.isFinite(date.getTime())) {
    time.dateTime = sentAt;
    time.textContent = new Intl.DateTimeFormat('zh-CN', {
      dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai'
    }).format(date);
  }
  card.append(el('strong', author || '�ʼ�����'), time, el('p', text, 'shared-update-text'));
  return card;
}

function sharedMedia({ image, resources }) {
  const elements = [];
  if (image?.[0] && /^https?:\/\//i.test(image[0])) {
    const group = el('div', '', 'view-stack');
    group.append(imagePreview(image[0]), safeLink(image[0], '��ԭͼ'));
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
    elements.push(panel('������Դ', [list]));
  }
  return elements;
}
