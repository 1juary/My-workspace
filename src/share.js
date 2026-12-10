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


const RESOURCE_ENDPOINTS = {
  r1: 'https://script.google.com/macros/s/AKfycbzM_ypYM8wguytFfRWCorUx5EANuaG9IOAb6t5uIP65n7DPDbFMsbwABbqrR3s8c7SznQ/exec'
};
const RESOURCE_FILE_ID = /^[\w-]{10,150}$/;
const RESOURCE_SECRET = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function encodeResourceSecret(secret) {
  const bytes = secret.replace(/-/g, '').match(/../g);
  return btoa(bytes.map(byte => String.fromCharCode(parseInt(byte, 16))).join(''))
    .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export function resourceShareHash(endpoint, { fileId, secret }) {
  if (endpoint === RESOURCE_ENDPOINTS.r1 && RESOURCE_FILE_ID.test(fileId) && RESOURCE_SECRET.test(secret)) {
    return ['r1', fileId, encodeResourceSecret(secret)].join('.');
  }
  return ['resources', encodeURIComponent(endpoint), fileId, secret].join('.');
}

export function parseResourceShareHash(hash) {
  const short = /^#(r1)\.([\w-]{10,150})\.([\w-]{22})$/.exec(hash);
  if (short) {
    const [, version, fileId, code] = short;
    const binary = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const hex = Array.from(binary, byte => byte.charCodeAt(0).toString(16).padStart(2, '0')).join('');
    const secret = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    if (RESOURCE_SECRET.test(secret) && encodeResourceSecret(secret) === code) {
      return { endpoint: RESOURCE_ENDPOINTS[version], fileId, secret };
    }
  }
  const long = /^#resources\.(.+)\.([\w-]{10,150})\.([a-f0-9-]{36})$/.exec(hash);
  if (long) {
    const [, encoded, fileId, secret] = long;
    const endpoint = decodeURIComponent(encoded);
    if (/^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(endpoint)) {
      return { endpoint, fileId, secret };
    }
  }
  throw new Error('资源分享链接无效');
}
