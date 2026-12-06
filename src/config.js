const CONFIG_KEY = 'pm-workbench.connection.v1';
const ID = /^[\w-]{10,}$/;

export function googleId(input, type) {
  const value = input.trim();
  if (ID.test(value)) return value;
  const sheets = type === 'sheet';
  const message = sheets ? '请输入 Google Sheets 链接或 ID' : '请输入 Google Drive 文件夹链接或 ID';
  let url;
  try { url = new URL(value); } catch { throw new Error(message); }
  const match = sheets
    ? url.pathname.match(/^\/spreadsheets\/d\/([\w-]+)(?:\/|$)/)
    : url.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)(?:\/|$)/);
  if (url.protocol === 'https:' && url.hostname === (sheets ? 'docs.google.com' : 'drive.google.com') &&
      match && ID.test(match[1])) return match[1];
  throw new Error(message);
}

export function deploymentUrl(input) {
  const url = new URL(input.trim());
  if (url.origin !== 'https://script.google.com' || url.username || url.password ||
      url.search || url.hash || !/^\/(?:a\/macros\/[^/]+\/s|macros\/s)\/[\w-]+\/exec$/.test(url.pathname)) {
    throw new Error('请输入以 /exec 结尾的 Google Apps Script 部署地址');
  }
  return url.href;
}

export function connectionConfig(input) {
  let url;
  try { url = deploymentUrl(input.url); } catch { throw new Error('请输入以 /exec 结尾的 Google Apps Script 部署地址'); }
  const token = input.token.trim();
  if (!token || token.length > 512) throw new Error('请输入部署配置中的 API Token');
  return { url, token, spreadsheetId: googleId(input.spreadsheetId, 'sheet'),
    driveRootId: googleId(input.driveRootId, 'drive') };
}

export function loadConfig(storage = localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(CONFIG_KEY));
    return saved ? connectionConfig(saved) : null;
  } catch {
    return null;
  }
}

export function saveConfig(config, storage = localStorage) {
  if (config) storage.setItem(CONFIG_KEY, JSON.stringify(config));
  else storage.removeItem(CONFIG_KEY);
}

export async function connectionKey(config) {
  const value = JSON.stringify([config.url, config.spreadsheetId, config.driveRootId, config.token]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

