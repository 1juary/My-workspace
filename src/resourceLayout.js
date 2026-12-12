const STORAGE_KEY = 'pm_resource_layout_prefs_v1';
let sessionPrefs;

const cleanIds = ids => Array.isArray(ids)
  ? [...new Set(ids.filter(id => typeof id === 'string' && id))]
  : [];

export function loadResourceLayout(defaultPins) {
  if (sessionPrefs) return sessionPrefs;
  let data;
  try { data = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { /* Session fallback. */ }
  const prefs = {
    pinnedIds: Array.isArray(data?.pinnedIds) ? cleanIds(data.pinnedIds) : cleanIds(defaultPins),
    customOrder: cleanIds(data?.customOrder)
  };
  if (!Array.isArray(data?.pinnedIds)) saveResourceLayout(prefs);
  return prefs;
}

export function saveResourceLayout(prefs) {
  sessionPrefs = prefs;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch { /* Keep session state. */ }
}

export function orderResources(rows, customOrder) {
  if (!customOrder.length) return rows;
  const rank = new Map(customOrder.map((id, index) => [id, index]));
  return [...rows].sort((a, b) =>
    (rank.get(a.Resource_ID) ?? Infinity) - (rank.get(b.Resource_ID) ?? Infinity));
}

export function moveVisibleResources(order, visible, source, target) {
  const from = visible.indexOf(source);
  const to = visible.indexOf(target);
  if (from < 0 || to < 0 || from === to) return order;
  const moved = [...visible];
  moved.splice(from, 1);
  moved.splice(to, 0, source);
  const visibleSet = new Set(visible);
  let index = 0;
  return order.map(id => visibleSet.has(id) ? moved[index++] : id);
}

export function resourceUrlKey(row) {
  try {
    const url = new URL(row?.Link);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    if (row.Resource_Type === 'Section') return url.href;
    const google = url.hostname === 'docs.google.com'
      ? /^\/(?:presentation|document|spreadsheets)\/d\/([\w-]+)(?:\/|$)/.exec(url.pathname)
      : url.hostname === 'drive.google.com' ? /^\/file\/d\/([\w-]+)(?:\/|$)/.exec(url.pathname) : null;
    if (google) return 'google-file:' + google[1];
    const feishu = /\.(?:feishu\.cn|larksuite\.com)$/.test(url.hostname)
      && /^\/(sheets|docx|docs|base)\/([\w-]+)\/?$/.exec(url.pathname);
    if (feishu) return url.hostname + ':' + feishu[1] + ':' + feishu[2];
    return url.href;
  } catch {
    return '';
  }
}

export function catalogFolderUrls(data, rows) {
  const byId = new Map(rows.map(row => [row.Resource_ID, row]));
  const legacy = new Map();
  for (const kind of ['Project', 'Task', 'Update']) {
    const owner = kind + '_ID';
    const relations = data[kind + '_Resource_Relation'] || [];
    const byRelation = new Map(relations.map(row => [row.Relation_ID, row]));
    for (const link of relations) {
      if (!link.Relation_ID?.endsWith('-file')) continue;
      const match = byRelation.get(link.Relation_ID.replace(/-file$/, '-folder'));
      if (!match || match[owner] !== link[owner] || match.Relation_Type !== link.Relation_Type) continue;
      const file = byId.get(link.Resource_ID);
      const folder = byId.get(match.Resource_ID);
      if (!file || file.Resource_Type === 'Folder' || folder?.Resource_Type !== 'Folder' ||
          file.Scope !== folder.Scope || file.Owner_Project_ID !== folder.Owner_Project_ID) continue;
      if (!legacy.has(file.Resource_ID)) legacy.set(file.Resource_ID, new Set());
      legacy.get(file.Resource_ID).add(folder.Link);
    }
  }
  const byUrl = new Map();
  for (const row of rows) {
    const key = resourceUrlKey(row);
    if (!key) continue;
    const folders = Object.hasOwn(row, 'Parent_Folder_URL')
      ? [row.Parent_Folder_URL] : legacy.get(row.Resource_ID) || [];
    if (!byUrl.has(key)) byUrl.set(key, new Set());
    for (const folder of folders) if (folder) byUrl.get(key).add(folder);
  }
  return new Map([...byUrl].filter(([, urls]) => urls.size === 1).map(([key, urls]) => [key, [...urls][0]]));
}

export function uniqueResourceUrls(rows) {
  const keys = new Set();
  return rows.filter(row => {
    const key = resourceUrlKey(row);
    if (!key) return true;
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
}
