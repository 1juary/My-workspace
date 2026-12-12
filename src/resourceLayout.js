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
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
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
