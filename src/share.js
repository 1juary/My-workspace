const LENGTH_LIMIT = 16000;

export function shareUrl(report, base = location.href) {
  const bytes = new TextEncoder().encode(JSON.stringify(report));
  const encoded = btoa(Array.from(bytes, char => String.fromCharCode(char)).join(''))
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  if (encoded.length > LENGTH_LIMIT) throw new Error('内容超过分享链接容量，请筛选项目后重试或导出文件');
  const url = new URL(globalThis.PM_STANDALONE_PREVIEW ? base : './report.html', base);
  url.hash = (report.brief ? 'v2.' : 'v1.') + encoded;
  return url.href;
}

export function parseReport(hash) {
  const briefVersion = hash.startsWith('#v2.');
  const code = briefVersion || hash.startsWith('#v1.') ? hash.slice(4) : '';
  if (!code || code.length > LENGTH_LIMIT || !/^[\w-]+$/.test(code)) throw new Error('汇报链接无效');
  const binary = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
  const report = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, char => char.charCodeAt(0))));
  const validRows = (rows, width) => Array.isArray(rows) && rows.every(row =>
    Array.isArray(row) && row.length === width && row.every(value => typeof value === 'string' ||
      (typeof value === 'number' && Number.isFinite(value))));
  if (!report || !/^\d{4}-\d{2}-\d{2}$/.test(report.day) ||
      !validRows([report.metrics], 4) || !validRows(report.projects, 8) ||
      !validRows(report.risks, 6) || !validRows(report.updates, 6)) throw new Error('汇报链接无效');
  const parsed = { day: report.day, metrics: report.metrics, projects: report.projects, risks: report.risks, updates: report.updates };
  if (report.watched !== undefined) {
    if (!validRows(report.watched, 8)) throw new Error('汇报链接无效');
    parsed.watched = report.watched;
  }
  if (briefVersion) {
    const { brief } = report;
    if (!brief || parsed.updates.length || !validRows(brief.scores, 2) ||
        brief.scores.length !== parsed.projects.length || !validRows(brief.milestones, 3) ||
        !validRows(brief.loads, 6) || brief.loads.length > 10 ||
        !brief.scores.every(([progress, fact]) => typeof fact === 'string' && Number.isInteger(progress) && progress >= 0 && progress <= 100) ||
        !brief.milestones.every(row => row.every(value => typeof value === 'string')) ||
        !brief.loads.every(([name, ...values]) => typeof name === 'string' && values.every(value => Number.isInteger(value) && value >= 0))) {
      throw new Error('汇报链接无效');
    }
    parsed.brief = brief;
  }
  return parsed;
}
