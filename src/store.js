import { WRITE_ACTIONS } from './schema.js';

const DB_NAME = 'pm-workbench';
const STORES = ['snapshots', 'requests'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function openStore(factory = indexedDB) {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORES) db.createObjectStore(name, { keyPath: 'id' });
      request.transaction.objectStore('requests').createIndex('connection', 'connection');
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('请关闭旧版工作台页面后刷新'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(makeStore(db));
    };
  });
}

function makeStore(db) {
  function run(name, mode, execute) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(name, mode);
      const request = execute(transaction.objectStore(name));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || request.error || new Error('本地存储事务已中止'));
    });
  }
  return {
    snapshot: key => run('snapshots', 'readonly', store => store.get(key)),
    saveSnapshot: (id, value) => run('snapshots', 'readwrite',
      store => store.put({ id, value, savedAt: new Date().toISOString() })),
    requests: key => run('requests', 'readonly', store => store.index('connection').getAll(key)),
    add: record => run('requests', 'readwrite', store => store.add(record)),
    save: record => run('requests', 'readwrite', store => store.put(record)),
    remove: id => run('requests', 'readwrite', store => store.delete(id)),
    close: () => db.close()
  };
}

export async function enqueue(store, connection, action, payload, requestId = crypto.randomUUID()) {
  if (!WRITE_ACTIONS.includes(action) || !UUID.test(requestId)) throw new Error('写入操作或请求 ID 无效');
  const record = { id: requestId, connection, action, payload, state: 'pending', attempts: 0,
    addedAt: Date.now(), retryAt: 0, error: '' };
  await store.add(record);
  return requestId;
}

export function byQueueOrder(a, b) {
  return a.addedAt - b.addedAt || a.id.localeCompare(b.id);
}

export function createQueue({ store, connection, api, active = () => true, clock = Date.now, exclusive }) {
  let running;
  async function drain() {
    const records = (await store.requests(connection)).sort(byQueueOrder);
    let completed = 0;
    for (const record of records) {
      if (!active() || record.state === 'blocked' || record.retryAt > clock()) break;
      try {
        await api.call(record.action, record.payload, record.id);
      } catch (error) {
        const attempts = record.attempts + 1;
        const retryable = error.retryable === true;
        const delay = Math.min(60000, 2000 * 2 ** Math.min(attempts - 1, 5));
        await store.save({ ...record, attempts, error: error.message,
          state: retryable ? 'pending' : 'blocked', retryAt: retryable ? clock() + delay : 0 });
        break;
      }
      await store.remove(record.id);
      completed++;
    }
    return completed;
  }

  const lock = exclusive ?? (async job => {
    if (globalThis.navigator?.locks) {
      return navigator.locks.request('pm-workbench-write:' + connection, job);
    }
    return job();
  });
  return {
    async flush() {
      if (!running) running = Promise.resolve().then(() => lock(drain)).finally(() => { running = undefined; });
      return running;
    }
  };
}

