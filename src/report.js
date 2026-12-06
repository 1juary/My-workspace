import { parseReport } from './share.js';
import { reportSections } from './views/bossView.js';
import { el, heading, panel } from './ui.js';

const root = document.getElementById('report');
try {
  if (location.hash.startsWith('#item.')) {
    const code = location.hash.slice(6);
    if (!/^[\w-]{1,16000}$/.test(code)) throw new Error('链接无效');
    const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
    const item = JSON.parse(new TextDecoder().decode(bytes));
    if (!Array.isArray(item) || item.length !== 6 || item.some(value => typeof value !== 'string')) throw new Error('链接无效');
    const [project, task, date, fact, impact, next] = item;
    root.append(heading(task || project), el('p', [task && project, date, '动态快照'].filter(Boolean).join(' · '), 'muted'));
    for (const [label, value] of [['事实', fact], ['影响', impact], ['下一步', next]]) {
      if (value) root.append(panel(label, [el('p', value, 'shared-update-text')]));
    }
  } else {
    const report = parseReport(location.hash);
    root.append(heading('项目汇报'), el('p', '汇报日期 ' + report.day, 'muted'), ...reportSections(report));
  }
} catch {
  root.append(heading('项目汇报'), el('p', '汇报链接无效或不完整。', 'error'));
}

