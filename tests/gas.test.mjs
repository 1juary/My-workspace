
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

function harness() {
  const sheets = new Map();
  const metadata = new Map();
  const cache = new Map();
  const batches = [];
  const mail = [];
  const folders = new Map();
  const jsonFiles = new Map();
  let rejectBatch = false;
  const iterator = items => {
    let index = 0;
    return { hasNext: () => index < items.length, next: () => items[index++] };
  };
  function folder(name, parent) {
    const id = 'folder-' + folders.size;
    const children = [];
    const files = new Map();
    const result = {
      getId: () => id, getName: () => name, getUrl: () => 'https://drive.google.com/drive/folders/' + id,
      getParents: () => iterator(parent ? [parent] : []), getFolders: () => iterator(children),
      getFoldersByName: value => iterator(children.filter(child => child.getName() === value)),
      createFolder: value => { const child = folder(value, result); children.push(child); return child; },
      getFilesByName: value => iterator(files.has(value) ? [files.get(value)] : []),
      createFile: (blob, content, mime) => {
        if (mime === 'application/json') {
          const file = { getId: () => 'snapshot-' + jsonFiles.size, getName: () => blob,
            getMimeType: () => mime, getSize: () => Buffer.byteLength(content), isTrashed: () => false,
            getParents: () => iterator([result]), getBlob: () => ({ getDataAsString: () => content }) };
          const fileId = file.getId();
          file.getId = () => fileId;
          jsonFiles.set(fileId, file);
          return file;
        }
        const file = { getId: () => 'image-' + files.size };
        files.set(blob.name, file);
        return file;
      },
      fileCount: () => files.size
    };
    folders.set(id, result);
    return result;
  }
  const root = folder('Mock root');
  const projectFolder = root.createFolder('Mock Alpha');
  root.createFolder('Shared reference');
  const config = { API_TOKEN: 'local-test-only', SPREADSHEET_ID: 'mock-sheet', DRIVE_ROOT_FOLDER_ID: root.getId() };
  const context = vm.createContext({
    console: { error() {} },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => JSON.parse(text) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => config[key] }) },
    CacheService: { getScriptCache: () => ({ get: key => cache.get(key), put: (key, value) => cache.set(key, value) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    MailApp: { getRemainingDailyQuota: () => 1, sendEmail: message => mail.push(message) },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/test/exec' }) },
    Utilities: {
      getUuid: () => '11111111-1111-4111-8111-111111111111',
      base64EncodeWebSafe: text => Buffer.from(text).toString("base64url"),
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (algorithm, value) => [...createHash(algorithm).update(value).digest()],
      formatDate: () => '2026-12-06', base64Decode: input => [...Buffer.from(input, 'base64')],
      newBlob: (data, mime, name) => ({ data, mime, name, getBytes: () => Buffer.from(data) })
    },
    DriveApp: { getFolderById: id => folders.get(id), getFileById: id => jsonFiles.get(id) },
    SpreadsheetApp: { openById: () => ({
      getSpreadsheetTimeZone: () => 'America/Los_Angeles',
      getSheetByName: name => sheets.get(name)?.sheet,
      createDeveloperMetadataFinder: () => ({ withKey: key => ({
        find: () => metadata.has(key) ? [{ getValue: () => metadata.get(key) }] : []
      }) })
    }) },
    Sheets: { Spreadsheets: { batchUpdate: ({ requests }) => {
      if (rejectBatch) { rejectBatch = false; throw new Error('Injected Sheets failure'); }
      batches.push(requests);
      const byId = id => [...sheets.values()].find(value => value.sheet.getSheetId() === id);
      const value = cell => Object.values(cell.userEnteredValue ?? {})[0] ?? '';
      for (const request of requests) {
        if (request.appendCells) {
          const append = request.appendCells;
          byId(append.sheetId).values.push(append.rows[0].values.map(value));
        } else if (request.updateCells) {
          const patch = request.updateCells;
          const start = patch.start;
          byId(start.sheetId).values[start.rowIndex][start.columnIndex] = value(patch.rows[0].values[0]);
        } else if (request.deleteDimension) {
          const { sheetId, startIndex, endIndex } = request.deleteDimension.range;
          byId(sheetId).values.splice(startIndex, endIndex - startIndex);
        } else {
          const receipt = request.createDeveloperMetadata.developerMetadata;
          metadata.set(receipt.metadataKey, receipt.metadataValue);
        }
      }
    } } }
  });
  vm.runInContext(readFileSync(new URL('../gas/Code.gs', import.meta.url), 'utf8'), context);
  const schema = vm.runInContext('TABLES', context);
  for (const [name, fields] of Object.entries(schema)) {
    const values = [[...fields]];
    const id = sheets.size + 1;
    sheets.set(name, { values, sheet: {
      getSheetId: () => id, getLastColumn: () => values[0].length, getLastRow: () => values.length,
      getRange: () => ({ getValues: () => values.map(row => [...row]) })
    } });
  }
  const rows = table => sheets.get(table).values;
  const seed = (table, data) => rows(table).push(schema[table].map(field => data[field] ?? ''));
  seed('Project_Master', { Project_ID: 'P001', Project_Code: 'Mock Alpha', Drive_Root_Folder_ID: projectFolder.getId(), Record_Version: 1 });
  let seq = 0;
  const uuid = () => '11111111-1111-4111-8111-' + String(++seq).padStart(12, '0');
  const call = (action, payload = {}, id = uuid(), options = {}) => context.doPost({ postData: { contents: JSON.stringify({
    token: config.API_TOKEN, action, client_request_id: id, payload, ...options
  }) } });
  return { call, seed, rows, uuid, sheets, batches, mail, cache, folders, projectFolder, reject: () => { rejectBatch = true; } };
}

test('auth, configuration, exact headers, and scan without writes', () => {
  const h = harness();
  assert.equal(h.call('getBootstrapData', {}, h.uuid(), { token: 'bad' }).code, 'UNAUTHORIZED');
  assert.equal(h.call('getBootstrapData', {}, h.uuid(), { spreadsheetId: 'other' }).code, 'TARGET_MISMATCH');
  assert.equal(Object.keys(h.call('getBootstrapData').data).length, 9);
  assert.deepEqual(h.call('getBootstrapData').data.Category_Master, []);
  assert.equal(h.call('scanDriveProjects').discoveredNew.length, 1);
  assert.equal(h.batches.length, 0);
  h.rows('Task_Master')[0][1] = 'Wrong';
  assert.equal(h.call('getBootstrapData').code, 'SCHEMA_MISMATCH');
});

test('creation validates input and writes a typed task with a lookup formula', () => {
  const h = harness();
  assert.equal(h.call('createTask', { Project_ID: 'P001', Task_Name: 'Bad', Due_Date: '2026-02-30' }).code, 'INVALID_INPUT');
  assert.equal(h.call('createTask', { Project_ID: 'missing', Task_Name: 'Bad' }).code, 'NOT_FOUND');
  const result = h.call('createTask', { Project_ID: 'P001', Task_Name: '=literal', Progress: 75 });
  assert.equal(result.ok, true);
  assert.match(h.rows('Task_Master')[1][21], /XLOOKUP/);
  assert.equal(h.rows('Task_Master')[1][11], 0.75);
  const request = h.batches[0][0].appendCells;
  assert.equal(request.rows[0].values[4].userEnteredValue.stringValue, '=literal');
});

test('dynamic update, resources and task status commit together and survive cache eviction', () => {
  const h = harness();
  const task = h.call('createTask', { Project_ID: 'P001', Task_Name: 'Test' });
  const snapshot = h.call('getBootstrapData');
  const id = h.uuid();
  const payload = { Project_ID: 'P001', Task_ID: task.taskId, Fact: 'Ready', Status_After_Update: 'Done',
    expectedVersion: 1, expectedRevision: snapshot.taskRevisions[task.taskId], attachedResource: {
      Resource_Name: 'Report', Link: 'https://example.com/report', Parent_Folder_URL: 'https://example.com/folder', Relation_Type: 'Evidence'
    } };
  h.reject();
  assert.equal(h.call('createUpdate', payload, id).code, 'SERVICE_ERROR');
  assert.equal(h.rows('Update_Log').length, 1);
  assert.equal(h.call('createUpdate', payload, id).ok, true);
  h.cache.clear();
  assert.equal(h.call('createUpdate', payload, id).deduplicated, true);
  assert.equal(h.call('createUpdate', { ...payload, Fact: 'Changed' }, id).code, 'REQUEST_CONFLICT');
  assert.equal(h.rows('Task_Master')[1][11], 1);
  assert.equal(h.rows('Task_Master')[1][18], 2);
  assert.equal(h.rows('Update_Log').length, 2);
  assert.equal(h.rows('Resource_Master').length, 3);
  assert.equal(h.rows('Update_Resource_Relation').length, 3);
});

test('manual edit conflicts with cached revision and soft archive preserves the row', () => {
  const h = harness();
  const task = h.call('createTask', { Project_ID: 'P001', Task_Name: 'Test' });
  const before = h.call('getBootstrapData');
  h.rows('Task_Master')[1][4] = 'Edited in Sheets';
  assert.equal(h.call('updateTask', { Task_ID: task.taskId, Status: 'Blocked', expectedVersion: 1,
    expectedRevision: before.taskRevisions[task.taskId] }).code, 'VERSION_CONFLICT');
  const after = h.call('getBootstrapData');
  assert.equal(h.call('archiveRecord', { table: 'Task_Master', recordId: task.taskId, expectedVersion: 1,
    expectedRevision: after.taskRevisions[task.taskId] }).ok, true);
  assert.equal(h.rows('Task_Master')[1][19], true);
});

test('Drive image is created lazily and reused when the Sheets write fails', () => {
  const h = harness();
  const id = h.uuid();
  const payload = { Project_ID: 'P001', Fact: 'Image',
    imageBase64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=' };
  h.reject();
  assert.equal(h.call('createUpdate', payload, id).code, 'SERVICE_ERROR');
  assert.equal(h.call('createUpdate', payload, id).ok, true);
  const targets = [...h.folders.values()].filter(folder => folder.getName() === '2026-12');
  assert.equal(targets.length, 1);
  assert.equal(targets[0].fileCount(), 1);
  assert.match(h.rows('Update_Log')[1][15], /^https:\/\/drive\.google\.com\/file\/d\//);
});


test('Category dictionary sorts enabled choices and rejects invalid task writes', () => {
  const h = harness();
  const rows = [['Category_ID', 'Category_Name', 'Sort_Order', 'Active', 'Notes'],
    ['C03', '设计DFM', 3, true, ''], ['C02', '备料', 2, true, ''], ['C01', '项目记录', 1, false, '']];
  h.sheets.set('Category_Master', { sheet: { getLastRow: () => rows.length, getLastColumn: () => 5,
    getRange: () => ({ getValues: () => rows }) } });
  assert.deepEqual(h.call('getBootstrapData').data.Category_Master.map(row => row.Category_Name),
    ['项目记录', '备料', '设计DFM']);
  assert.match(h.call('createTask', { Project_ID: 'P001', Task_Name: 'Invalid', Category: '项目记录' }).error,
    /Invalid Category/);
  assert.equal(h.call('createTask', { Project_ID: 'P001', Task_Name: 'Valid', Category: '备料' }).ok, true);
});

test('Category migration preview changes known values and retains unknown and archived rows', () => {
  const h = harness();
  h.seed('Task_Master', { Task_ID: 'T1', Category: '摄像头及光学', Task_Name: '模组采购' });
  h.seed('Task_Master', { Task_ID: 'T2', Category: '未识别' });
  h.seed('Task_Master', { Task_ID: 'T3', Category: '软件联调', Is_Archived: true });
  const preview = h.call('migrateCategoryMaster', { dryRun: true });
  assert.equal(preview.ok, true);
  assert.equal(preview.missing.length, 16);
  assert.deepEqual(preview.changes.map(row => [row.Task_ID, row.to]), [['T1', '备料']]);
  assert.deepEqual(preview.unknown.map(row => row.Task_ID), ['T2']);
  assert.equal(h.batches.length, 0);
  assert.equal(h.sheets.has('Category_Master'), false);
});

test('resource writes and unlink persist independently in Sheets', () => {
  const h = harness();
  const payload = { Resource_Name: 'Report', Resource_Type: 'Document', Link: 'https://example.com/report', Scope: 'Global' };
  const created = h.call('saveResource', payload);
  assert.equal(created.ok, true);
  assert.equal(h.call('saveResource', { ...payload, Resource_ID: created.resourceId, Resource_Name: 'Renamed', expectedVersion: 1 }).ok, true);
  h.seed('Project_Resource_Relation', { Relation_ID: 'L1', Resource_ID: created.resourceId, Project_ID: 'P001' });
  assert.equal(h.call('removeResourceLink', { ownerType: 'Project', relationId: 'L1' }).ok, true);
  assert.equal(h.rows('Project_Resource_Relation').length, 1);
  assert.equal(h.rows('Resource_Master')[1][1], 'Renamed');
  assert.equal(h.call('archiveRecord', { table: 'Resource_Master', recordId: created.resourceId, expectedVersion: 2 }).ok, true);
});

test('editing an existing update picture writes only its image cell and note', () => {
  const h = harness();
  h.seed('Update_Log', { Update_ID: 'U1', Project_ID: 'P001', Fact: 'Keep', Image_URL: 'https://example.com/old.png' });
  const payload = { kind: 'Update', recordId: 'U1', previousUrl: 'https://example.com/old.png',
    previousDescription: '', Image_URL: 'https://example.com/new.png', Image_Description: 'New' };
  assert.equal(h.call('editImage', payload).ok, true);
  const request = h.batches.at(-1)[0].updateCells;
  assert.equal(request.fields, 'userEnteredValue,note');
  assert.equal(request.rows[0].values[0].note, 'New');
  assert.equal(h.rows('Update_Log')[1][5], 'Keep');
  assert.equal(h.call('editImage', payload).code, 'VERSION_CONFLICT');
});

test('mentions send only the selected update and reserve the request before sending', () => {
  const h = harness();
  h.seed('DRI_Master', { DRI_ID: 'D1', DRI_Name: 'Reviewer', Email_or_Contact: 'reviewer@gmail.com', Active: true });
  h.seed('Update_Log', { Update_ID: 'U1', Project_ID: 'P001', Fact: 'Check fit', Impact: 'Review', Publish_Status: 'Draft', Image_URL: 'https://example.com/image.png' });
  h.seed('Update_Log', { Update_ID: 'U2', Project_ID: 'P001', Fact: 'Private update' });
  h.seed('DRI_Master', { DRI_ID: 'D2', DRI_Name: 'Outside', Email_or_Contact: 'reviewer@example.com', Active: true });
  const id = h.uuid();
  const payload = { updateId: 'U1', recipientId: 'D1', confirmShare: true, message: 'Please review' };
  assert.equal(h.call('notifyUpdate', { ...payload, confirmShare: false }).code, 'INVALID_INPUT');
  assert.equal(h.call('notifyUpdate', { ...payload, recipientId: 'D2' }).code, 'INVALID_INPUT');
  assert.equal(h.call('notifyUpdate', payload, id).notificationStatus, 'sent');
  assert.equal(h.call('notifyUpdate', payload, id).deduplicated, true);
  assert.equal(h.mail.length, 1);
  const message = h.mail[0];
  assert.equal(message.to, 'reviewer@gmail.com');
  const encoded = message.body.split('#item.').at(-1);
  assert.deepEqual(JSON.parse(Buffer.from(encoded, 'base64url').toString()), ['Mock Alpha', '', '', 'Check fit', 'Review', '']);
  assert.equal(h.call('notifyUpdate', { ...payload, includeImages: true }).notificationStatus, 'sent');
  const withImage = h.mail[1].body.split('#item.').at(-1);
  assert.deepEqual(JSON.parse(Buffer.from(withImage, 'base64url').toString()).slice(6),
    ['https://example.com/image.png', '', '', '']);
});

test('task mail opens a token-scoped snapshot with the whole task and highlighted update', () => {
  const h = harness();
  h.seed('DRI_Master', { DRI_ID: 'D1', DRI_Name: 'Reviewer', Email_or_Contact: 'reviewer@gmail.com', Active: true });
  h.seed('Task_Master', { Task_ID: 'T1', Task_Name: 'Review DFM', Project_ID: 'P001', Image_URL: 'https://example.com/task.png' });
  h.seed('Update_Log', { Update_ID: 'U1', Task_ID: 'T1', Project_ID: 'P001', Fact: 'Selected', Publish_Status: 'Draft' });
  h.seed('Update_Log', { Update_ID: 'U2', Task_ID: 'T1', Project_ID: 'P001', Fact: 'History', Publish_Status: 'Published' });
  h.seed('Update_Log', { Update_ID: 'U3', Task_ID: 'T1', Project_ID: 'P001', Fact: 'Archived', Publish_Status: 'Archived' });
  h.seed('Update_Log', { Update_ID: 'U4', Task_ID: 'T2', Project_ID: 'P001', Fact: 'Other task' });
  const result = h.call('notifyUpdate', { updateId: 'U1', recipientId: 'D1', confirmShare: true, includeImages: true });
  assert.equal(result.notificationStatus, 'sent');
  const [, fileId, secret] = /\.([\w-]+)\.([a-f0-9-]{36})$/.exec(h.mail[0].body);
  const got = h.call('readTaskShare', { fileId, secret }, h.uuid(), { token: '' });
  assert.equal(got.ok, true);
  assert.equal(got.snapshot.highlighted, 'U1');
  assert.deepEqual(got.snapshot.updates.map(row => row.id), ['U1', 'U2']);
  assert.equal(got.snapshot.image[0], 'https://example.com/task.png');
  assert.equal(h.call('readTaskShare', { fileId, secret: '0'.repeat(36) }).code, 'NOT_FOUND');
});
