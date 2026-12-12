import assert from 'node:assert/strict';
import test from 'node:test';
import { orderResources, moveVisibleResources, uniqueResourceUrls, catalogFolderUrls } from '../src/resourceLayout.js';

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

test('deduplication keeps the first matching URL but preserves document sections and query routes', () => {
  const rows = [
    ['first', 'https://EXAMPLE.com:443/report'],
    ['duplicate', 'https://example.com/report'],
    ['section', 'https://example.com/report#section-2'],
    ['query', 'https://example.com/report?tab=2'],
    ['invalid-one', ''],
    ['invalid-two', '']
  ].map(([Resource_ID, Link]) => ({ Resource_ID, Link }));
  assert.deepEqual(uniqueResourceUrls(rows).map(row => row.Resource_ID),
    ['first', 'section', 'query', 'invalid-one', 'invalid-two']);
  assert.equal(rows.length, 6);
});

test('catalog groups document and slide links and gets its folder from another task alias', () => {
  const url = 'https://docs.google.com/presentation/d/example-id/edit';
  const rows = [
    { Resource_ID: 'manual', Link: url + '?usp=drive_link', Resource_Type: 'Presentation' },
    { Resource_ID: 'task', Link: url + '?slide=id.p2#slide=id.p2', Resource_Type: 'Document' },
    { Resource_ID: 'folder', Link: 'https://drive.google.com/drive/folders/example-folder', Resource_Type: 'Folder' },
    { Resource_ID: 'section', Link: url + '#slide=id.p3', Resource_Type: 'Section' }
  ];
  const data = { Task_Resource_Relation: [
    { Relation_ID: 'L-test-file', Task_ID: 'T060', Resource_ID: 'task', Relation_Type: 'Input' },
    { Relation_ID: 'L-test-folder', Task_ID: 'T060', Resource_ID: 'folder', Relation_Type: 'Input' }
  ] };
  assert.deepEqual(uniqueResourceUrls(rows).map(row => row.Resource_ID), ['manual', 'folder', 'section']);
  assert.equal(catalogFolderUrls(data, rows).get('google-file:example-id'), rows[2].Link);
  rows[1].Parent_Folder_URL = '';
  assert.equal(catalogFolderUrls(data, rows).has('google-file:example-id'), false);
  const sheet = 'https://example.feishu.cn/sheets/example';
  assert.equal(uniqueResourceUrls([{ Link: sheet + '?sheet=one' }, { Link: sheet }]).length, 1);
});
