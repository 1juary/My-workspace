import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, createApi } from '../src/api.js';
import { connectionConfig, connectionKey, loadConfig, saveConfig } from '../src/config.js';
import { mockSnapshot, registerMockProject } from '../src/mock.js';
import { createQueue, enqueue } from '../src/store.js';

const config = connectionConfig({
  url: 'https://script.google.com/macros/s/MockDeployment/exec',
  token: 'test-only',
  spreadsheetId: 'https://docs.google.com/spreadsheets/d/MockSpreadsheet/edit?gid=123',
  driveRootId: 'https://drive.google.com/drive/u/0/folders/MockDriveFolder'
});

function memoryStore() {
  const records = new Map();
  return {
    records,
    requests: async connection => Array.from(records.values()).filter(record => record.connection === connection),
    add: async record => { assert.ok(!records.has(record.id)); records.set(record.id, structuredClone(record)); },
    save: async record => records.set(record.id, structuredClone(record)),
    remove: async id => records.delete(id)
  };
}

test('configuration validates trusted domains, extracts IDs, and scopes by credentials', async () => {
  assert.equal(config.spreadsheetId, 'MockSpreadsheet');
  assert.equal(config.driveRootId, 'MockDriveFolder');
  assert.throws(() => connectionConfig({ ...config, url: 'https://example.com/macros/s/MockDeployment/exec' }));
  assert.throws(() => connectionConfig({ ...config, spreadsheetId: 'https://example.com/spreadsheets/d/MockSpreadsheet/edit' }));
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  saveConfig(config, storage);
  assert.deepEqual(loadConfig(storage), config);
  saveConfig(null, storage);
  assert.equal(loadConfig(storage), null);
  assert.notEqual(await connectionKey(config), await connectionKey({ ...config, token: 'different' }));
});

test('API uses the GAS text/plain JSON contract and validates bootstrap', async () => {
  const snapshot = mockSnapshot();
  const api = createApi(config, async (url, options) => {
    assert.equal(url, config.url);
    assert.equal(options.headers['Content-Type'], 'text/plain;charset=utf-8');
    assert.equal(options.method, 'POST');
    const req = JSON.parse(options.body);
    assert.equal(req.token, config.token);
    assert.equal(req.spreadsheetId, config.spreadsheetId);
    if (req.action === 'registerProject') {
      assert.equal(req.client_request_id, 'test-id');
      return Response.json({ ok: false, code: 'BUSY', error: 'retry' });
    }
    return Response.json({ ok: true, schemaVersion: '1.2', ...snapshot });
  });
  assert.deepEqual(await api.bootstrap(), { ...snapshot, notificationReceipts: [] });
  await assert.rejects(api.call('registerProject', {}, 'test-id'),
    error => error.code === 'BUSY' && error.retryable);
  const broken = createApi(config, async () => Response.json({ ok: true }));
  await assert.rejects(broken.bootstrap(), /Schema V1.2/);
});

test('Demo additions are scoped to the current Mock snapshot', () => {
  const snapshot = mockSnapshot();
  registerMockProject(snapshot, { Project_Code: 'TEST', Project_Name: '' });
  assert.equal(snapshot.data.Project_Master.at(-1).Project_Name, 'TEST');
  assert.equal(mockSnapshot().data.Project_Master.some(row => row.Project_Code === 'TEST'), false);
  assert.throws(() => registerMockProject(snapshot, { Project_Code: 'test', Project_Name: '' }), /已经|已存在/);
});

test('queue retries with the same UUID after reconstruction and isolates targets', async () => {
  const store = memoryStore();
  const id = await enqueue(store, 'A', 'registerProject', { Project_Code: 'TEST' });
  await enqueue(store, 'B', 'registerProject', { Project_Code: 'OTHER' });
  let time = 0;
  const sent = [];
  const api = { call: async (action, payload, requestId) => {
    sent.push([action, payload, requestId]);
    if (sent.length === 1) throw new ApiError('offline', 'NETWORK', true);
  } };
  const options = { store, connection: 'A', api, clock: () => time };
  assert.equal(await createQueue(options).flush(), 0);
  assert.equal(store.records.get(id).retryAt, 2000);
  time = 1000;
  assert.equal(await createQueue(options).flush(), 0);
  time = 2000;
  const queue = createQueue(options);
  await Promise.all([queue.flush(), queue.flush()]);
  assert.deepEqual(sent[0], sent[1]);
  assert.equal(sent[1][2], id);
  assert.equal(store.records.size, 1);
  assert.equal((await store.requests('B')).length, 1);
});

test('queue stops on a server rejection and keeps rejected data for review', async () => {
  const store = memoryStore();
  const id = await enqueue(store, 'A', 'updateTask', { Task_ID: 'T1' });
  store.records.get(id).addedAt = 0;
  await enqueue(store, 'A', 'registerProject', { Project_Code: 'AFTER' });
  let calls = 0;
  const api = { call: async () => { calls++; throw new ApiError('changed', 'VERSION_CONFLICT'); } };
  const queue = createQueue({ store, api, connection: 'A' });
  await queue.flush();
  await queue.flush();
  assert.equal(calls, 1);
  assert.equal(store.records.get(id).state, 'blocked');
  assert.equal(store.records.size, 2);
});

