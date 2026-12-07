const CACHE_NAME = 'pm-workbench-drive-previews-v1';
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 48;
const previewPath = new URL('./__pm_drive_preview__', self.registration.scope);
let writes = Promise.resolve();

function previewUrl(value) {
  const url = new URL(value);
  if (url.origin !== previewPath.origin || url.pathname !== previewPath.pathname ||
      !/^\?id=[\w-]+&size=(w420|w1800)$/.test(url.search)) return null;
  return url;
}

function cacheKey(url) {
  const key = new URL(url);
  key.searchParams.set('day', String(Math.floor(Date.now() / DAY_MS)));
  return key.href;
}

function writeCache(action) {
  writes = writes.then(action).catch(() => {});
  return writes;
}

async function loadImage(url) {
  try {
    const key = cacheKey(url);
    const cache = await caches.open(CACHE_NAME).catch(() => null);
    const hit = await cache?.match(key).catch(() => null);
    if (hit) return hit;

    const drive = new URL('https://drive.google.com/thumbnail');
    drive.searchParams.set('id', url.searchParams.get('id'));
    drive.searchParams.set('sz', url.searchParams.get('size'));
    const response = await fetch(drive, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (cache && (response.ok || response.type === 'opaque')) {
      const copy = response.clone();
      writeCache(async () => {
        await cache.put(key, copy);
        const day = new URL(key).searchParams.get('day');
        const keys = await cache.keys();
        const current = keys.filter(item => new URL(item.url).searchParams.get('day') === day);
        const expired = keys.filter(item => new URL(item.url).searchParams.get('day') !== day);
        await Promise.all([...expired, ...current.slice(0, Math.max(0, current.length - MAX_ENTRIES))]
          .map(item => cache.delete(item)));
      });
    }
    return response;
  } catch {
    return Response.error();
  }
}

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || event.request.destination !== 'image' ||
      event.request.mode !== 'no-cors') return;
  const url = previewUrl(event.request.url);
  if (!url) return;
  let finish;
  const done = new Promise(resolve => { finish = resolve; });
  event.waitUntil(done);
  event.respondWith(loadImage(url).finally(() => finish(writes)));
});

self.addEventListener('message', event => {
  if (event.data?.type !== 'discard-image' || typeof event.data.url !== 'string') return;
  let url;
  try { url = previewUrl(event.data.url); } catch { return; }
  if (url) event.waitUntil(writeCache(async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.delete(cacheKey(url));
  }));
});
