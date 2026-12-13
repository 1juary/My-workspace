const CDN = {
  Chart: 'https://cdn.jsdelivr.net/npm/chart.js@4.4.9/dist/chart.umd.min.js',
  XLSX: 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'
};
const dependencies = new Map();

export function loadLibrary(name) {
  if (globalThis[name]) return Promise.resolve(globalThis[name]);
  if (!dependencies.has(name)) {
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = CDN[name];
      script.referrerPolicy = 'no-referrer';
      script.onload = () => globalThis[name] ? resolve(globalThis[name]) : reject(new Error(name + ' 加载失败'));
      script.onerror = () => reject(new Error(name + ' 加载失败，请检查网络后重试'));
      document.head.append(script);
    }).catch(error => { dependencies.delete(name); throw error; });
    dependencies.set(name, promise);
  }
  return dependencies.get(name);
}

export const METRICS = ['项目数', '任务数', '阻塞任务', '逾期任务'];
export const PROJECT_HEADERS = ['项目代号', '项目名称', '阶段', '健康度', '目标日期', '任务数', '已完成', '已逾期'];
export const WATCH_HEADERS = ['项目', '任务', '负责人', '状态', '进度', '截止日期', '动态日期', '最新已发布摘要'];
export const UPDATE_HEADERS = ['日期', '项目', '类型', '事实', '影响', '下一步'];

export function createMarkdown(report) {
  const escaped = value => String(value ?? '').replace(/[\\|`*_[\]<>]/g, '\\$&').replace(/\r?\n/g, ' ');
  function grid(headers, rows) {
    return [headers, headers.map(() => '---'), ...rows].map((row, index) =>
      '| ' + (index === 1 ? row : row.map(escaped)).join(' | ') + ' |').join('\n');
  }
  return ['# 项目汇报 · ' + report.day, grid(METRICS, [report.metrics]),
    '## 项目概览', grid(PROJECT_HEADERS, report.projects),
    ...(report.watched?.length ? ['## 持续关注任务', grid(WATCH_HEADERS, report.watched)] : []),
    '## 重点动态', grid(UPDATE_HEADERS, report.risks),
    '## 已发布动态', grid(UPDATE_HEADERS, report.updates)].join('\n\n') + '\n';
}

export function saveMarkdown(report) {
  const blob = new Blob([createMarkdown(report)], { type: 'text/markdown;charset=utf-8' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = '项目汇报_' + report.day + '.md';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function createWorkbook(xlsx, report) {
  const book = xlsx.utils.book_new();
  for (const [name, headers, rows] of [
    ['汇报概览', METRICS, [report.metrics]], ['项目', PROJECT_HEADERS, report.projects],
    ['重点动态', UPDATE_HEADERS, report.risks], ['已发布动态', UPDATE_HEADERS, report.updates],
    ...(report.watched?.length ? [['持续关注任务', WATCH_HEADERS, report.watched]] : [])
  ]) {
    const sheet = xlsx.utils.aoa_to_sheet([headers, ...rows]);
    sheet['!cols'] = headers.map(label => ({ wch: ['事实', '影响', '下一步', '任务', '最新已发布摘要'].includes(label) ? 42 : 16 }));
    xlsx.utils.book_append_sheet(book, sheet, name);
  }
  return book;
}

export async function saveExcel(report) {
  const xlsx = await loadLibrary('XLSX');
  xlsx.writeFile(createWorkbook(xlsx, report), '项目汇报_' + report.day + '.xlsx');
}

