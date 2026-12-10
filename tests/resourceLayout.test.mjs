import assert from 'node:assert/strict';
import test from 'node:test';
import { orderResources, moveVisibleResources } from '../src/resourceLayout.js';

test('filtered reordering preserves hidden positions and new resources appear at the end', () => {
  const rows = ['A', 'B', 'C', 'D'].map(Resource_ID => ({ Resource_ID }));
  const databaseOrder = rows.map(row => row.Resource_ID);
  const next = moveVisibleResources(databaseOrder, ['A', 'C', 'D'], 'D', 'A');
  assert.deepEqual(next, ['D', 'B', 'A', 'C']);
  assert.deepEqual(orderResources([{ Resource_ID: 'NEW' }, ...rows], next).map(row => row.Resource_ID),
    ['D', 'B', 'A', 'C', 'NEW']);
  assert.deepEqual(rows.map(row => row.Resource_ID), ['A', 'B', 'C', 'D']);
  assert.deepEqual(orderResources(rows, []), rows);
});

test('default pins migrate once, explicit empty pins persist, and denied storage keeps session edits', async () => {
  const key = 'pm_resource_layout_prefs_v1';
  const data = new Map([[key, JSON.stringify({customOrder: ['B']})]]);
  globalThis.localStorage = {
    getItem: name => data.get(name) ?? null,
    setItem: (name, value) => data.set(name, value)
  };
  try {
    const first = await import('../src/resourceLayout.js?first');
    assert.deepEqual(first.loadResourceLayout(['A']), { pinnedIds: ['A'], customOrder: ['B'] });
    first.saveResourceLayout({ pinnedIds: [], customOrder: ['B'] });
    const reload = await import('../src/resourceLayout.js?reload');
    assert.deepEqual(reload.loadResourceLayout(['A']), { pinnedIds: [], customOrder: ['B'] });
    globalThis.localStorage = { getItem() { throw Error('denied'); }, setItem() { throw Error('denied'); } };
    const denied = await import('../src/resourceLayout.js?denied');
    const prefs = denied.loadResourceLayout(['A']);
    prefs.pinnedIds.push('B');
    denied.saveResourceLayout(prefs);
    assert.deepEqual(denied.loadResourceLayout(['A']).pinnedIds, ['A', 'B']);
  } finally {
    delete globalThis.localStorage;
  }
});
