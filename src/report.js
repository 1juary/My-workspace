import { parseReport } from './share.js';
import { reportSections } from './views/bossView.js';
import { el, heading } from './ui.js';

const root = document.getElementById('report');
try {
  const report = parseReport(location.hash);
  root.append(heading('项目汇报'), el('p', '汇报日期 ' + report.day, 'muted'), ...reportSections(report));
} catch {
  root.append(heading('项目汇报'), el('p', '汇报链接无效或不完整。', 'error'));
}

