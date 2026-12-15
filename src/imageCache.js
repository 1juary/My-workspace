import { openStore } from './store.js';

const LIMIT = 150;
const memory = new Map();
const pending = new Map();
const waiting = [];
let running = 0;
let storage;

function disk() {
  if (new URLSearchParams(location.search).has('team')) return null;
  storage ??= openStore(globalThis.indexedDB).catch(() => null);
  return storage;
}

export function cachedImage(key) {
  const url = memory.get(key);
  if (url) {
    memory.delete(key);
    memory.set(key, url);
  }
  return url;
}

function remember(key, blob) {
  const url = URL.createObjectURL(blob);
  memory.set(key, url);
  if (memory.size > LIMIT) {
    const oldest = memory.keys().next().value;
    URL.revokeObjectURL(memory.get(oldest));
    memory.delete(oldest);
  }
  return url;
}

async function compressThumbnail(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob(
      result => result ? resolve(result) : reject(new Error('Could not encode thumbnail')), 'image/jpeg', 0.82));
  } finally {
    bitmap.close();
  }
}

function drain() {
  while (running < 3 && waiting.length) {
    running++;
    const job = waiting.shift();
    void job().finally(() => { running--; drain(); });
  }
}

export function loadCachedImage(key, fetchBlob, isNeeded = () => true) {
  const hit = cachedImage(key);
  if (hit) return Promise.resolve(hit);
  const existing = pending.get(key);
  if (existing) {
    existing.consumers.push(isNeeded);
    return existing.promise;
  }
  const consumers = [isNeeded];
  const promise = new Promise((resolve, reject) => {
    waiting.push(async () => {
      try {
        if (!consumers.some(needed => needed())) return resolve(undefined);
        const store = await disk();
        const entry = await store?.image(key).catch(() => null);
        if (entry?.blob) return resolve(remember(key, entry.blob));
        if (!consumers.some(needed => needed())) return resolve(undefined);
        const blob = await compressThumbnail(await fetchBlob());
        await store?.saveImage(key, blob, LIMIT).catch(() => {});
        resolve(remember(key, blob));
      } catch (error) {
        reject(error);
      }
    });
  });
  pending.set(key, { promise, consumers });
  const forget = () => pending.delete(key);
  void promise.then(forget, forget);
  drain();
  return promise;
}
