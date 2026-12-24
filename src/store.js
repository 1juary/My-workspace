import { WRITE_ACTIONS } from './schema.js';

const DB_NAME = 'pm-workbench';
const STORES = ['snapshots', 'requests'];
const IMAGE_STORE = 'image_thumbs_v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function openStore(factory = indexedDB) {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          const store = db.createObjectStore(name, { keyPath: 'id' });
          if (name === 'requests') store.createIndex('connection', 'connection');
        }
      }
      db.createObjectStore(IMAGE_STORE, { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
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
  // Personal drafts use a separate key namespace in snapshots. Move a draft to the
  // outbox in one transaction, without deleting a newer edit from another tab.
  function writeDraft({id,version},value,record){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(record?['snapshots','requests']:['snapshots'],'readwrite');
      const drafts=tx.objectStore('snapshots');
      const read=drafts.get(id);
      let conflict=false;
      read.onsuccess=()=>{
        conflict=(read.result?.version||'')!==version;
        if(conflict&&!record){tx.abort();return;}
        if(record)tx.objectStore('requests').add(record);
        if(!conflict){
          if(value)drafts.put({id,...value});
          else drafts.delete(id);
        }
      };
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error||Error('另一窗口已更新草稿，请重新打开核对'));
    });
  }
  return {
    writeDraft,
    image: id => run(IMAGE_STORE, 'readwrite', store => {
      const read = store.get(id);
      read.onsuccess = () => {
        if (read.result) store.put({ ...read.result, updatedAt: Date.now() });
      };
      return read;
    }),
    saveImage: (id, blob, limit = 150) => run(IMAGE_STORE, 'readwrite', store => {
      const write = store.put({ id, blob, size: blob.size, updatedAt: Date.now() });
      const count = store.count();
      count.onsuccess = () => {
        let excess = count.result - limit;
        if (excess <= 0) return;
        const oldest = store.index('updatedAt').openCursor();
        oldest.onsuccess = () => {
          const cursor = oldest.result;
          if (!cursor || excess <= 0) return;
          cursor.delete();
          excess--;
          cursor.continue();
        };
      };
      return write;
    }),
    snapshot: key => run('snapshots', 'readonly', store => store.get(key)),
    saveSnapshot: (id, value) => run('snapshots', 'readwrite',
      store => store.put({ id, value, savedAt: new Date().toISOString() })),
    requests: key => run('requests', 'readonly', store => store.index('connection').getAll(key)),
    add: (record,draft) => draft ? writeDraft(draft,null,record) : run('requests', 'readwrite', store => store.add(record)),
    save: record => run('requests', 'readwrite', store => store.put(record)),
    remove: id => run('requests', 'readwrite', store => store.delete(id)),
    close: () => db.close()
  };
}

export async function enqueue(store, connection, action, payload, requestId = crypto.randomUUID(), context, draft) {
  if (!WRITE_ACTIONS.includes(action) || !UUID.test(requestId)) throw new Error('写入操作或请求 ID 无效');
  const record = { id: requestId, connection, action, payload, state: 'pending', attempts: 0,
    ...(context?{context}:{}), addedAt: Date.now(), retryAt: 0, error: '' };
  await store.add(record,draft);
  return requestId;
}

export function byQueueOrder(a, b) {
  return a.addedAt - b.addedAt || a.id.localeCompare(b.id);
}

function writeScope({ action, payload }) {
  if (['updateTask', 'createUpdate', 'editUpdate'].includes(action) && payload.Task_ID && !payload.attachedResource) {
    return 'task:' + payload.Task_ID;
  }
  if (action === 'createUpdate' && !payload.Task_ID && payload.Project_ID && !payload.attachedResource) {
    return 'project-updates:' + payload.Project_ID;
  }
  return '';
}

export function createQueue({ store, connection, api, active = () => true, clock = Date.now, exclusive, onCommit }) {
  let running;
  async function drain() {
    const records = (await store.requests(connection)).sort(byQueueOrder);
    const suspended = new Set();
    let completed = 0;
    for (const record of records) {
      if (!active()) break;
      const scope = writeScope(record);
      if (scope && suspended.has(scope)) continue;
      if (!scope && suspended.size) break;
      if (record.state === 'blocked' || record.retryAt > clock()) {
        if (!scope) break;
        suspended.add(scope);
        continue;
      }
      let result;
      try {
        result = await api.call(record.action, record.payload, record.requestId || record.id);
        if (record.action === 'createUpdate' && result?.pendingProgress) {
          const p = record.payload;
          const payload = {Task_ID:p.Task_ID, baseTask:p.baseTask};
          if (p.Status_After_Update) payload.Status = p.Status_After_Update;
          if (p.Progress_After_Update !== undefined && p.Progress_After_Update !== '') payload.Progress = p.Progress_After_Update;
          await store.save({...record, action:'updateTask', payload, requestId:crypto.randomUUID(),savedUpdateId:result.updateId,failedAt:clock(),
            error:'动态已保存，进度或状态冲突，请核对',errorCode:'VERSION_CONFLICT',state:'blocked'});
          onCommit?.(record,result);
          suspended.add(scope);
          completed++;
          if (!scope) break;
          continue;
        }
      } catch (error) {
        if (error.code === 'UNAUTHORIZED' && api.member) break;
        const attempts = record.attempts + 1;
        const retryable = error.retryable === true;
        const delay = Math.min(60000, 2000 * 2 ** Math.min(attempts - 1, 5));
        await store.save({ ...record, attempts, failedAt:clock(), error: error.message, errorCode: error.code,
          state: retryable ? 'pending' : 'blocked', retryAt: retryable ? clock() + delay : 0 });
        if (!scope || retryable || ['UNAUTHORIZED', 'TARGET_MISMATCH', 'CONFIGURATION'].includes(error.code)) break;
        suspended.add(scope);
        continue;
      }
      await store.remove(record.id);
      onCommit?.(record,result);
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
  async function changeBlocked(record, change) {
    return lock(async () => {
      const latest = (await store.requests(connection)).find(item => item.id === record.id);
      if (!active() || !latest || latest.state !== 'blocked' || latest.attempts !== record.attempts ||
          latest.requestId !== record.requestId) return false;
      await change(latest);
      return true;
    });
  }
  return {
    resolve(record, payload) {
      return changeBlocked(record, latest => store.save({ ...latest, payload, requestId: crypto.randomUUID(),
        state: 'pending', attempts: 0, retryAt: 0, failedAt:0, error: '', errorCode: '' }));
    },
    discard(record) {
      return changeBlocked(record, latest => store.remove(latest.id));
    },
    async flush() {
      if (!running) running = Promise.resolve().then(() => lock(drain)).finally(() => { running = undefined; });
      return running;
    }
  };
}

