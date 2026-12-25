
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import {mailOptions,mailLabels} from '../src/mentionComposer.js';

function harness(mailQuota = 1, gmailAuthorized = true) {
  const sheets = new Map();
  const metadata = new Map();
  let nextMetadataId = 1;
  const seedMetadata = (key, data) => {
    const id = nextMetadataId++;
    metadata.set(id, { getId: () => id, getKey: () => key, getValue: () => JSON.stringify(data) });
  };
  const addSheet = (name, id, values = []) => sheets.set(name, { values, notes: [], sheet: {
    getSheetId: () => id, getLastColumn: () => values[0]?.length || 0, getLastRow: () => values.length, getMaxRows: () => 500, getMaxColumns: () => 26,
    getRange: (row, col, count) => ({ getValues: () => values.map(row => [...row]),
      getNotes: () => Array.from({ length: count }, (_, i) => [sheets.get(name).notes[row + i - 1]?.[col - 1] || '']) })
  } });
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
      getId: () => id, getName: () => name, isTrashed: () => false, getUrl: () => 'https://drive.google.com/drive/folders/' + id,
      getParents: () => iterator(parent ? [parent] : []), getFolders: () => iterator(children),
      getFoldersByName: value => iterator(children.filter(child => child.getName() === value)),
      createFolder: value => { const child = folder(value, result); children.push(child); return child; },
      getFiles: () => iterator([...files.values()]),
      getFilesByName: value => iterator(files.has(value) ? [files.get(value)] : []),
      createFile: (blob, content, mime) => {
        if (mime === 'application/json') {
          const file = { getId: () => 'snapshot-' + jsonFiles.size, getName: () => blob,
            setContent: value => { content = value; return file; },
            getMimeType: () => mime, getSize: () => Buffer.byteLength(content), isTrashed: () => false,
            getParents: () => iterator([result]), getBlob: () => ({ getDataAsString: () => content }) };
          const fileId = file.getId();
          file.getId = () => fileId;
          jsonFiles.set(fileId, file);
          files.set(blob, file);
          return file;
        }
        const imageId='image-'+(files.size+1);
        const file = { getId: () => imageId };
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
  let googleClaims;
  let held = false;
  const context = vm.createContext({
    console: { error() {} },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => JSON.parse(text) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperties: () => ({...config}), setProperty: (key,value) => {config[key]=value;}, getProperty: key => config[key], deleteProperty: key => { delete config[key]; } }) },
    CacheService: { getScriptCache: () => ({ get: key => cache.get(key), put: (key, value) => cache.set(key, value), remove: key => cache.delete(key) }) },
    UrlFetchApp: { fetch: (url, options) => {
      assert.equal(url, 'https://oauth2.googleapis.com/token');
      assert.equal(options.followRedirects, false);
      assert.equal(options.payload.redirect_uri, config.VIEWER_WEB_ORIGIN);
      const payload = Buffer.from(JSON.stringify(googleClaims)).toString('base64url');
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ id_token: 'mock.' + payload + '.mock' }) };
    } },
    LockService: { getScriptLock: () => ({ tryLock: () => {if (held) return false; return held=true;}, releaseLock() {held=false;} }) },
    GmailApp: { sendEmail: (to, subject, body, options) => {assert.equal(held,false);mail.push({ to, subject, body, ...options });}, getAliases: () => { if (!gmailAuthorized) throw new Error("Missing Gmail authorization"); return []; } },
    MailApp: { getRemainingDailyQuota: () => mailQuota, sendEmail: message => mail.push(message) },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/test/exec' }) },
    Utilities: {
      getUuid: randomUUID,
      base64Encode: bytes => Buffer.from(bytes).toString("base64"),
      base64EncodeWebSafe: text => Buffer.from(text).toString("base64url"),
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (algorithm, value) => [...createHash(algorithm).update(value).digest()],
      formatDate: () => '2026-12-06', base64Decode: input => [...Buffer.from(input, 'base64')],
      base64DecodeWebSafe: input => [...Buffer.from(input, 'base64url')],
      newBlob: (data, mime, name) => ({ data, mime, name, getBytes: () => Buffer.from(data),
        getDataAsString: () => Buffer.from(data).toString('utf8') })
    },
    DriveApp: { getFolderById: id => folders.get(id), getFileById: id => jsonFiles.get(id) },
    SpreadsheetApp: { openById: () => ({
      getSpreadsheetTimeZone: () => 'America/Los_Angeles',
      getSheetByName: name => sheets.get(name)?.sheet,
      getSheets: () => [...sheets.values()].map(item => item.sheet),
      createDeveloperMetadataFinder: () => ({
        find: () => [...metadata.values()],
        withKey: key => ({ find: () => [...metadata.values()].filter(entry => entry.getKey() === key) })
      })
    }) },
    Sheets: { Spreadsheets: { batchUpdate: ({ requests }) => {
      if (rejectBatch) { rejectBatch = false; throw new Error('Injected Sheets failure'); }
      batches.push(requests);
      const byId = id => [...sheets.values()].find(value => value.sheet.getSheetId() === id);
      const value = cell => cell.userEnteredFormat?.numberFormat?.type==='DATE'
        ? new Date((cell.userEnteredValue.numberValue-25569)*86400000).toISOString().slice(0,10)
        : Object.values(cell.userEnteredValue ?? {})[0] ?? '';
      for (const request of requests) {
        if (request.addSheet) {
          const { title, sheetId, hidden } = request.addSheet.properties;
          if (title !== 'Resource_Folder_Relation') assert.equal(hidden, true);
          addSheet(title, sheetId);
        } else if (request.appendCells) {
          const append = request.appendCells;
          const sheet = byId(append.sheetId);
          for (const row of append.rows) {
            sheet.notes[sheet.values.length] = row.values.map(cell => cell.note || '');
            sheet.values.push(row.values.map(value));
          }
        } else if (request.updateCells) {
          const patch = request.updateCells;
          const start = patch.start;
          const values = byId(start.sheetId).values;
          const row = values[start.rowIndex] ?? (values[start.rowIndex] = []);
          patch.rows[0].values.forEach((cell, index) => {
            const column = start.columnIndex + index;
            if (!patch.fields || patch.fields.includes('userEnteredValue')) row[column] = value(cell);
            if (patch.fields?.split(',').includes('note')) {
              (byId(start.sheetId).notes[start.rowIndex] ||= [])[column] = cell.note || '';
            }
          });
        } else if (request.deleteDimension) {
          const { sheetId, startIndex, endIndex } = request.deleteDimension.range;
          byId(sheetId).values.splice(startIndex, endIndex - startIndex);
          byId(sheetId).notes.splice(startIndex, endIndex - startIndex);
        } else if (request.deleteDeveloperMetadata) {
          metadata.delete(request.deleteDeveloperMetadata.dataFilter.developerMetadataLookup.metadataId);
        } else {
          assert.fail('Unexpected Sheets request: ' + JSON.stringify(request));
        }
      }
    } } }
  });
  vm.runInContext(readFileSync(new URL('../gas/Code.gs', import.meta.url), 'utf8'), context);
  const schema = vm.runInContext('TABLES', context);
  for (const [name, fields] of Object.entries(schema)) addSheet(name, sheets.size + 1, [[...fields]]);
  const rows = table => sheets.get(table).values;
  const seed = (table, data) => rows(table).push(schema[table].map(field => data[field] ?? ''));
  seed('Project_Master', { Project_ID: 'P001', Project_Code: 'Mock Alpha', Drive_Root_Folder_ID: projectFolder.getId(), Record_Version: 1 });
  let seq = 0;
  const uuid = () => '11111111-1111-4111-8111-' + String(++seq).padStart(12, '0');
  const call = (action, payload = {}, id = uuid(), options = {}) => context.doPost({ postData: { contents: JSON.stringify({
    token: config.API_TOKEN, action, client_request_id: id, payload, ...options
  }) } });
  return { context, hold:v=>held=v, emailHtml: context.mentionEmailHtml_, call, seed, rows, uuid, sheets, batches, mail, cache, folders, projectFolder, config, metadata, seedMetadata, addSheet, jsonFiles,
    legacyShare(follow=true) {
      const db=context.database_(config.SPREADSHEET_ID,config.DRIVE_ROOT_FOLDER_ID);
      return context.taskShareUrl_(db,db.tables.Task_Master.byId.get('T1').data,db.tables.Project_Master.byId.get('P001').data,
        'U1',{follow,includeImages:true,comment:{text:'Please review the design'}},'https://example.com/report.html');
    },
    enableExistingTaskShareSync: () => context.enableExistingTaskShareSync(),
    setGoogleClaims: claims => { googleClaims = claims; }, reject: () => { rejectBatch = true; } };
}

test('viewer login checks Google claims and each read enforces current grants without write access', () => {
  const h = harness();
  Object.assign(h.config, { VIEWER_GOOGLE_CLIENT_ID: 'test-client', VIEWER_GOOGLE_CLIENT_SECRET: 'test-secret',
    VIEWER_WEB_ORIGIN: 'https://example.test' });
  const access = [['Google_Email', 'Project_ID', 'Enabled'], ['viewer@gmail.com', '*', true]];
  h.sheets.set('Viewer_Access', { sheet: { getLastRow: () => access.length, getRange: () => ({ getValues: () => access }) } });
  const call = (action, payload) => h.call(action, payload, h.uuid(), { token: undefined });
  const claims = { iss: 'https://accounts.google.com', aud: 'test-client', sub: 'test-sub',
    exp: Date.now() / 1000 + 3600, email_verified: true, email: 'viewer@gmail.com' };
  h.setGoogleClaims({ ...claims, aud: 'different-client' });
  assert.equal(call('viewerLogin', { code: 'mock' }).code, 'UNAUTHORIZED');
  h.setGoogleClaims({ ...claims, email: 'other@gmail.com' });
  assert.equal(call('viewerLogin', { code: 'mock' }).code, 'FORBIDDEN');
  h.setGoogleClaims(claims);
  const login = call('viewerLogin', { code: 'mock' });
  assert.equal(login.ok, true);
  const payload = { session: login.session };
  h.seed('Project_Master', { Project_ID: 'P002' });
  h.seed('Task_Master', { Task_ID: 'T01', Project_ID: 'P001' });
  h.seed('Update_Log', { Update_ID: 'U01', Task_ID: 'T01', Project_ID: 'P001', Publish_Status: 'Published' });
  h.seed('Update_Log', { Update_ID: 'U02', Task_ID: 'T01', Project_ID: 'P001', Publish_Status: 'Draft' });
  h.seed('Update_Log', { Update_ID: 'U03', Task_ID: 'T01', Project_ID: 'P002', Publish_Status: 'Published' });
  const { data } = call('viewerRead', payload);
  assert.equal(data.Project_Master.length, 2);
  assert.equal(Object.hasOwn(data.Project_Master[0], 'Drive_Root_Folder_ID'), false);
  assert.deepEqual(data.Update_Log.map(row => row.Update_ID), ['U01']);
  assert.deepEqual(data.DRI_Master, []);
  assert.equal(call('updateTask', payload).code, 'UNAUTHORIZED');
  access[1][1] = 'P002';
  assert.deepEqual(call('viewerRead', payload).data.Project_Master.map(row => row.Project_ID), ['P002']);
  access[1][2] = false;
  assert.equal(call('viewerRead', payload).code, 'FORBIDDEN');
  assert.equal(call('viewerLogout', payload).ok, true);
  assert.equal(call('viewerRead', payload).code, 'UNAUTHORIZED');
});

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

test('task attention adds one optional column, independent of update attention', () => {
  const h = harness();
  const create = { Project_ID: 'P001', Task_Name: 'Test' };
  const { taskId } = h.call('createTask', create);
  const before = h.call('getBootstrapData');
  assert.equal(before.taskBossAttention, true);
  assert.equal(h.rows('Task_Master')[0].length, 23);
  const edit = { Task_ID: taskId, baseTask: { Project_ID: 'P001', Boss_Attention: '' }, Boss_Attention: true };
  assert.equal(h.call('updateTask', { ...edit, Boss_Attention: 'on' }).code, 'INVALID_INPUT');
  assert.equal(h.call('updateTask', edit).ok, true);
  assert.equal(h.rows('Task_Master')[0][23], 'Boss_Attention');
  assert.equal(h.call('createUpdate', { Project_ID: 'P001', Task_ID: taskId, Fact: 'Test', Boss_Attention: false }).ok, true);
  assert.equal(h.call('getBootstrapData').data.Task_Master[0].Boss_Attention, true);
  assert.equal(h.call('updateTask', { ...edit, Boss_Attention: false }).code, 'VERSION_CONFLICT');
  assert.equal(h.call('updateTask', { ...edit, baseTask: { ...edit.baseTask, Boss_Attention: true }, Boss_Attention: false }).ok, true);
  assert.equal(h.call('getBootstrapData').data.Task_Master[0].Boss_Attention, false);
  const fresh = harness();
  assert.equal(fresh.call('createTask', { ...create, Boss_Attention: true }).ok, true);
  assert.equal(fresh.call('getBootstrapData').data.Task_Master[0].Boss_Attention, true);
  fresh.rows('Task_Master')[0][23] = 'Wrong';
  assert.equal(fresh.call('getBootstrapData').code, 'SCHEMA_MISMATCH');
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
  assert.equal(h.rows('Resource_Master').length, 2);
  assert.equal(h.rows('Update_Resource_Relation').length, 2);
  const [resource] = h.call('getBootstrapData').data.Resource_Master;
  assert.equal(resource.Parent_Folder_URL, 'https://example.com/folder');
  assert.deepEqual(Array.from(h.rows('Resource_Folder_Relation')[1]), [resource.Resource_ID, 'https://example.com/folder', '']);
  const update = parent => {
    const [latest] = h.call('getBootstrapData').data.Resource_Master;
    assert.equal(h.call('saveResource', { ...latest, expectedVersion: latest.Record_Version,
      Parent_Folder_URL: parent }).ok, true);
    assert.equal(h.call('getBootstrapData').data.Resource_Master[0].Parent_Folder_URL, parent);
  };
  update('https://example.com/new-folder');
  update('');
  assert.deepEqual(Array.from(h.rows('Resource_Folder_Relation')[1]), [resource.Resource_ID, '', '']);
});

test('confirmed old folder companions preserve independent folders and survive a file rename', () => {
  const h = harness();
  const task = h.call('createTask', { Project_ID: 'P001', Task_Name: 'Test' });
  for (const [id, name, type] of [['R-pair-file', 'Report', 'Document'],
    ['R-pair-folder', 'Report · 所在目录', 'Folder'], ['R-independent', 'Archive', 'Folder']]) {
    h.seed('Resource_Master', { Resource_ID: id, Resource_Name: name, Resource_Type: type, Link: 'https://example.com/' + id,
      Scope: 'Project', Owner_Project_ID: 'P001', Record_Version: 1 });
    h.seed('Task_Resource_Relation', { Relation_ID: 'L-' + id, Task_ID: task.taskId, Resource_ID: id, Relation_Type: 'Input' });
  }
  const read = () => h.call('getBootstrapData').data.Resource_Master;
  const [file, folder, independent] = read();
  assert.equal(file.Parent_Folder_URL, folder.Link);
  assert.equal(folder.Is_Resource_Companion, true);
  assert.equal(independent.Is_Resource_Companion, undefined);
  const result = h.call('saveResource', { ...file, Resource_Name: 'Renamed', Parent_Folder_URL: '',
    expectedVersion: file.Record_Version });
  assert.equal(result.ok, true);
  assert.equal(read()[0].Parent_Folder_URL, '');
  assert.deepEqual(Array.from(h.rows('Resource_Folder_Relation')[1]), ['R-pair-file', '', 'R-pair-folder']);
  assert.equal(read()[1].Is_Resource_Companion, true);
  assert.equal(read().length, 3);
});

test('legacy attachment can reference an independently cataloged folder by relation IDs', () => {
  const h = harness();
  const task = h.call('createTask', { Project_ID: 'P001', Task_Name: 'Test' });
  for (const [id, type, name] of [['R-report-file', 'Document', 'Report'], ['R028', 'Folder', 'Shared folder']]) {
    h.seed('Resource_Master', { Resource_ID: id, Resource_Name: name, Resource_Type: type,
      Link: 'https://example.com/' + id, Scope: 'Project', Owner_Project_ID: 'P001', Record_Version: 1 });
  }
  for (const [suffix, id] of [['file', 'R-report-file'], ['folder', 'R028']]) {
    h.seed('Task_Resource_Relation', { Relation_ID: 'L-attach-' + suffix, Task_ID: task.taskId,
      Resource_ID: id, Relation_Type: 'Input' });
  }
  const [report, folder] = h.call('getBootstrapData').data.Resource_Master;
  assert.equal(report.Parent_Folder_URL, folder.Link);
  assert.equal(report.Legacy_Folder_Resource_ID, 'R028');
  assert.equal(folder.Is_Resource_Companion, undefined);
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

test('task field edits merge unrelated changes and reject overlapping writes', () => {
  const h = harness();
  const { taskId } = h.call('createTask', { Project_ID: 'P001', Task_Name: 'Test', DRI: 'Before' });
  const baseTask = h.call('getBootstrapData').data.Task_Master[0];
  const cells = h.rows('Task_Master')[1];
  cells[6] = 'Edited in Sheets';
  assert.equal(h.call('updateTask', { Task_ID: taskId, Task_Name: 'Web title', baseTask }).ok, true);
  assert.equal(cells[4], 'Web title');
  assert.equal(cells[6], 'Edited in Sheets');
  assert.equal(h.call('updateTask', { Task_ID: taskId, DRI: 'Different web edit', baseTask }).code, 'VERSION_CONFLICT');
  assert.equal(cells[6], 'Edited in Sheets');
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
  h.sheets.set('Category_Master', { sheet: { getSheetId: () => 101, getLastRow: () => rows.length, getLastColumn: () => 5,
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

test('resource project changes preserve IDs and reject incompatible project, task and update references', () => {
  const h = harness();
  h.seed('Project_Master', { Project_ID: 'P002', Project_Name: 'Second project' });
  h.seed('Task_Master', { Task_ID: 'TREF', Project_ID: 'P001' });
  h.seed('Update_Log', { Update_ID: 'UREF', Project_ID: 'P001' });
  const payload = { Resource_Name: 'Shared', Resource_Type: 'Document', Link: 'https://example.com/report',
    Scope: 'Project', Owner_Project_ID: 'P001' };
  const created = h.call('saveResource', payload);
  assert.equal(created.ok, true);
  const move = { ...payload, Resource_ID: created.resourceId, Owner_Project_ID: 'P002', expectedVersion: 1 };
  assert.equal(h.call('saveResource', move).resourceId, created.resourceId);
  for (const [kind, ownerId] of [['Project', 'P001'], ['Task', 'TREF'], ['Update', 'UREF']]) {
    h.seed(kind + '_Resource_Relation', { Relation_ID: kind + '-link', Resource_ID: created.resourceId,
      [kind + '_ID']: ownerId });
  }
  const global = { ...move, Scope: 'Global', Owner_Project_ID: '', expectedVersion: 2 };
  assert.equal(h.call('saveResource', global).ok, true);
  const before = h.batches.length;
  const rejected = h.call('saveResource', { ...move, expectedVersion: 3 });
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /P001.*TREF.*UREF/);
  assert.equal(h.batches.length, before);
  assert.equal(h.call('saveResource', { ...move, Owner_Project_ID: 'P001', expectedVersion: 3 }).resourceId, created.resourceId);
  for (const kind of ['Project', 'Task', 'Update']) assert.equal(h.rows(kind + '_Resource_Relation').length, 2);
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
  h.seed('DRI_Master', { DRI_ID: 'D2', DRI_Name: 'Invalid', Email_or_Contact: 'reviewer@', Active: true });
  const id = h.uuid();
  const payload = { updateId: 'U1', recipientId: 'D1', confirmShare: true, message: 'Please review' };
  assert.equal(h.call('notifyUpdate', { ...payload, confirmShare: false }).code, 'INVALID_INPUT');
  assert.equal(h.call('notifyUpdate', { ...payload, recipientId: 'D2' }).code, 'INVALID_INPUT');
  assert.equal(h.call('notifyUpdate', payload, id).notificationStatus, 'sent');
  assert.equal(h.call('notifyUpdate', payload, id).deduplicated, true);
  assert.equal(h.mail.length, 1);
  const message = h.mail[0];
  assert.equal(message.to, 'reviewer@gmail.com');
  for(const part of [message.body,message.htmlBody]){
    assert.match(part,/Check fit/);
    assert.match(part,/Please review/);
    assert.match(part,/内含保密资料，未经许可，请勿转发/);
    assert.doesNotMatch(part,/Private update|image\.png|report\.html|#item\.|qr_code|扫码/);
  }
  assert.equal(h.call('notifyUpdate', { ...payload, includeImages: true }).notificationStatus, 'sent');
  assert.match(h.mail[1].body,/image\.png/);
  assert.equal(h.jsonFiles.size,0);
});

test('old task links still open a token-scoped snapshot with the whole task and highlighted update', () => {
  const h = harness();
  h.seed('DRI_Master', { DRI_ID: 'D1', DRI_Name: 'Reviewer', Email_or_Contact: 'reviewer@gmail.com', Active: true });
  h.seed('Task_Master', { Task_ID: 'T1', Task_Name: 'Review DFM', Project_ID: 'P001', Image_URL: 'https://example.com/task.png' });
  h.seed('Update_Log', { Update_ID: 'U1', Task_ID: 'T1', Project_ID: 'P001', Fact: 'Selected', Publish_Status: 'Draft' });
  h.seed('Update_Log', { Update_ID: 'U2', Task_ID: 'T1', Project_ID: 'P001', Fact: 'History', Publish_Status: 'Published' });
  h.seed('Update_Log', { Update_ID: 'U3', Task_ID: 'T1', Project_ID: 'P001', Fact: 'Archived', Publish_Status: 'Archived' });
  h.seed('Update_Log', { Update_ID: 'U4', Task_ID: 'T2', Project_ID: 'P001', Fact: 'Other task' });
  const [, fileId, secret] = /\.([\w-]+)\.([a-f0-9-]{36})$/.exec(h.legacyShare());
  const got = h.call('readTaskShare', { fileId, secret }, h.uuid(), { token: '' });
  assert.equal(got.ok, true);
  assert.equal(got.snapshot.highlighted, 'U1');
  assert.deepEqual(got.snapshot.updates.map(row => row.id), ['U1', 'U2']);
  assert.equal(got.snapshot.image[0], 'https://example.com/task.png');
  assert.equal(got.snapshot.comment.text, 'Please review the design');
  assert.equal(got.snapshot.followsPublished, true);
  h.seed('Update_Log', { Update_ID: 'U5', Task_ID: 'T1', Project_ID: 'P001', Fact: 'New draft', Publish_Status: 'Draft' });
  h.seed('Update_Log', { Update_ID: 'U6', Task_ID: 'T1', Project_ID: 'P001', Fact: 'New published update', Publish_Status: 'Published' });
  const refreshed = h.call('readTaskShare', { fileId, secret });
  assert.deepEqual(refreshed.snapshot.updates.map(row => row.id), ['U1', 'U2', 'U6']);
  assert.equal(refreshed.snapshot.highlighted, 'U1');
  assert.deepEqual(refreshed.snapshot.comment, got.snapshot.comment);
  assert.equal(h.mail.length, 0);
  assert.equal(h.call('readTaskShare', { fileId, secret: '0'.repeat(36) }).code, 'NOT_FOUND');
});

test('editing a dynamic preserves its identity and rejects overlapping changes', () => {
  const h = harness();
  h.seed('Task_Master', { Task_ID: 'T1', Project_ID: 'P001', Status: 'In Progress' });
  h.seed('Update_Log', { Update_ID: 'U1', Task_ID: 'T1', Project_ID: 'P001', Fact: 'Before',
    Impact: 'Changed in Sheets', Status_After_Update: 'Done', Publish_Status: 'Draft' });
  const payload = { Update_ID: 'U1', Task_ID: 'T1', Fact: 'Revised', baseUpdate: { Fact: 'Before' } };
  assert.equal(h.call('editUpdate', payload).ok, true);
  const { data } = h.call('getBootstrapData');
  assert.equal(data.Update_Log.length, 1);
  assert.equal(data.Update_Log[0].Fact, 'Revised');
  assert.equal(data.Update_Log[0].Impact, 'Changed in Sheets');
  assert.equal(data.Update_Log[0].Status_After_Update, 'Done');
  assert.equal(data.Task_Master[0].Status, 'In Progress');
  assert.equal(h.call('editUpdate', { ...payload, Fact: 'Conflicting edit' }).code, 'VERSION_CONFLICT');
});

test('task assignments track each recipient and completion persists without sending another email', () => {
  const h = harness();
  h.seed('Task_Master', { Task_ID: 'T1', Project_ID: 'P001' });
  h.seed('Update_Log', { Update_ID: 'U1', Task_ID: 'T1', Project_ID: 'P001', Publish_Status: 'Published' });
  for (const recipientId of ['D1', 'D2']) {
    h.seed('DRI_Master', { DRI_ID: recipientId, DRI_Name: recipientId, Email_or_Contact: 'reviewer' + recipientId + '@gmail.com' });
    assert.equal(h.call('notifyUpdate', { recipientId, updateId: 'U1', confirmShare: true }).notificationStatus, 'sent');
  }
  const get = () => h.call('listTaskAssignments', { taskId: 'T1' }).assignments;
  assert.deepEqual(get().map(row => [row.recipient, row.delivery, row.completedAt]), [['D1', 'sent', ''], ['D2', 'sent', '']]);
  const payload = { taskId: 'T1', assignmentId: get()[0].id };
  const done = h.call('completeAssignment', payload).assignment;
  assert.ok(done.completedAt);
  assert.equal(get()[1].completedAt, '');
  assert.equal(h.call('completeAssignment', payload).assignment.completedAt, done.completedAt);
  assert.equal(h.mail.length, 2);
  assert.equal(h.call('listTaskAssignments', { taskId: 'T1' }, h.uuid(), { token: '' }).code, 'UNAUTHORIZED');
});

test('a fixed link can opt into updates without changing its URL or sending mail', () => {
  const h = harness();
  h.seed('DRI_Master', { DRI_ID: 'D1', DRI_Name: 'Reviewer', Email_or_Contact: 'reviewer@gmail.com', Active: true });
  h.seed('Task_Master', { Task_ID: 'T1', Project_ID: 'P001' });
  h.seed('Update_Log', { Update_ID: 'U1', Task_ID: 'T1', Project_ID: 'P001', Publish_Status: 'Published' });
  const url = h.legacyShare(false);
  const [, fileId, secret] = /\.([\w-]+)\.([a-f0-9-]{36})$/.exec(url);
  h.seed('Update_Log', { Update_ID: 'U2', Task_ID: 'T1', Project_ID: 'P001', Publish_Status: 'Published' });
  assert.deepEqual(h.call('readTaskShare', { fileId, secret }).snapshot.updates.map(row => row.id), ['U1']);
  h.config.TASK_SHARE_TO_SYNC = url;
  h.enableExistingTaskShareSync();
  assert.deepEqual(h.call('readTaskShare', { fileId, secret }).snapshot.updates.map(row => row.id), ['U1', 'U2']);
  assert.equal(h.config.TASK_SHARE_TO_SYNC, undefined);
  assert.equal(h.mail.length, 0);
});

test('group notifications send one email and assign tasks only to To recipients', () => {
  const h = harness(3);
  h.seed('Task_Master', { Task_ID: 'T1', Project_ID: 'P001' });
  h.seed('Update_Log', { Update_ID: 'U1', Task_ID: 'T1', Project_ID: 'P001', Publish_Status: 'Draft', Fact: 'Current fact', Impact: 'Current impact', Next_Step: 'Current next step' });
  h.seed('Update_Log', { Update_ID: 'U2', Task_ID: 'T1', Project_ID: 'P001', Publish_Status: 'Published', Fact: 'Published prior update' });
  h.seed('Update_Log', { Update_ID: 'U3', Task_ID: 'T1', Project_ID: 'P001', Publish_Status: 'Draft', Fact: 'Private draft' });
  for (const id of ['U4', 'U5']) {
    h.seed('Update_Log', { Update_ID: id, Task_ID: 'T1', Project_ID: 'P001', Publish_Status: 'Published', Fact: 'Published ' + id });
  }
  const recipients = { D1: 'd1@company.example', D2: 'd2@gmail.com', D3: 'd3@outlook.com', D4: 'a@example.com,b@example.com' };
  for (const [id, email] of Object.entries(recipients)) {
    h.seed('DRI_Master', { DRI_ID: id, DRI_Name: id, Email_or_Contact: email });
  }
  const payload = { updateId: 'U1', toIds: ['D1', 'D2'], ccIds: ['D3'], subject: '[Demo · T1] Update', message: '<test>', confirmShare: true };
  assert.equal(h.call('notifyUpdateGroup', { ...payload, toIds: [] }).code, 'INVALID_INPUT');
  assert.equal(h.call('notifyUpdateGroup', { ...payload, ccIds: ['D1'] }).code, 'INVALID_INPUT');
  assert.equal(h.call('notifyUpdateGroup', { ...payload, ccIds: ['D4'] }).code, 'INVALID_INPUT');
  const id = h.uuid();
  const sent = h.call('notifyUpdateGroup', payload, id);
  assert.equal(sent.notificationStatus, 'sent');
  assert.deepEqual(sent.notificationReceipts.map(row => [row.recipient, row.role]),
    [['D1', 'to'], ['D2', 'to'], ['D3', 'cc']]);
  assert.ok(sent.notificationReceipts.every(row => row.sentAt && row.delivery === 'sent'));
  assert.deepEqual(h.call('getBootstrapData').notificationReceipts, sent.notificationReceipts);
  h.call('notifyUpdateGroup', payload, id);
  assert.equal(h.mail.length, 1);
  assert.equal(h.mail[0].to, 'd1@company.example,d2@gmail.com');
  assert.equal(h.mail[0].cc, 'd3@outlook.com');
  assert.equal(h.mail[0].subject, payload.subject);
  assert.match(h.mail[0].htmlBody, /&lt;test&gt;/);
  assert.match(h.mail[0].htmlBody, /Current fact.*Current impact.*Current next step.*Published prior update/);
  assert.match(h.mail[0].htmlBody, /Published U4/);
  assert.match(h.mail[0].htmlBody, /Published U5/);
  assert.doesNotMatch(h.mail[0].htmlBody, /Private draft|cid:|qr_code|report\.html/);
  assert.deepEqual(h.call('listTaskAssignments', { taskId: 'T1' }).assignments.map(row =>
    [row.recipient, row.delivery]), [['D1', 'sent'], ['D2', 'sent']]);
});

test('group notifications with unavailable Gmail create no assignments and send no mail', () => {
  const h = harness(3, false);
  const result = h.call('notifyUpdateGroup', { toIds: ['D1'], ccIds: ['D2'], updateId: 'U1', confirmShare: true });
  assert.equal(result.code, 'GMAIL_UNAVAILABLE');
  assert.equal(h.mail.length, 0);
  assert.deepEqual(h.call('listTaskAssignments', { taskId: 'T1' }).assignments, []);
});

test('a failed first batch keeps legacy metadata; a 14-recipient retry migrates it without duplicate mail', () => {
  const h = harness(100);
  const taskId = 'T1';
  const key = 'PM_ASSIGN_' + createHash('sha256').update(taskId).digest('hex');
  const old = { id: 'old', taskId, completedAt: '2026-12-07', delivery: 'sent' };
  h.seedMetadata(key, old);
  h.seedMetadata(key, [{ ...old, id: 'old-batch', completedAt: '' }]);
  h.seedMetadata('Other_App', { keep: true });
  const priorId = h.uuid();
  const task = { Project_ID: 'P001', Task_Name: 'Already written' };
  const canonical = JSON.stringify(['createTask', { Project_ID: 'P001', Task_Name: 'Already written' }]);
  h.seedMetadata('PM_REQUEST_' + priorId, {
    digest: createHash('sha256').update(canonical).digest('hex'), result: { taskId }
  });
  h.seed('Task_Master', { Task_ID: taskId, Project_ID: 'P001', Task_Name: 'Existing task' });
  h.seed('Update_Log', { Update_ID: 'U1', Task_ID: taskId, Project_ID: 'P001', Fact: 'Update' });
  const toIds = Array.from({ length: 14 }, (_, i) => 'D' + i);
  for (const id of toIds) h.seed('DRI_Master', { DRI_ID: id, DRI_Name: id, Email_or_Contact: id + '@example.com' });
  const payload = { updateId: 'U1', toIds, confirmShare: true };
  const requestId = h.uuid();
  h.reject();
  assert.equal(h.call('notifyUpdateGroup', payload, requestId).ok, false);
  assert.equal(h.metadata.size, 4);
  assert.equal(h.sheets.has('_PM_Journal'), false);
  assert.equal(h.mail.length, 0);
  assert.equal(h.call('notifyUpdateGroup', payload, requestId).notificationStatus, 'sent');
  assert.deepEqual([...h.metadata.values()].map(entry => entry.getKey()), ['Other_App']);
  assert.equal(h.call('createTask', task, priorId).deduplicated, true);
  h.cache.clear();
  assert.equal(h.call('notifyUpdateGroup', payload, requestId).deduplicated, true);
  assert.equal(h.mail.length, 1);
  const { assignments } = h.call('listTaskAssignments', { taskId });
  assert.equal(new Set(assignments.map(item => item.id)).size, 16);
  assert.deepEqual(assignments[0], old);
  assert.ok(assignments.slice(2).every(item => item.delivery === 'sent'));
  assert.equal(h.call('getBootstrapData').notificationReceipts.length, 14);
  assert.ok(h.call('completeAssignment', { taskId, assignmentId: 'old-batch' }).assignment.completedAt);
});

test('notification rules inherit, override and restore project defaults without sending mail', () => {
  const h = harness();
  h.addSheet('Notification_Rules', 102, [['Rule_ID', 'Project_ID', 'Task_ID', 'To_DRI_IDs',
    'Cc_DRI_IDs', 'Active', 'Notes', 'Updated_At'], ['', '', '', '', '', false]]);
  h.seed('Task_Master', { Task_ID: 'T1', Project_ID: 'P001' });
  h.seed('Task_Master', { Task_ID: 'T2', Project_ID: 'P002' });
  for (const id of ['D1', 'D2']) h.seed('DRI_Master', { DRI_ID: id, Email_or_Contact: id + '@example.com', Active: true });
  h.seed('DRI_Master', { DRI_ID: 'D3', Email_or_Contact: 'D1@example.com', Active: true });
  const project = { projectId: 'P001', toIds: ['D1'], ccIds: ['D2'], active: true };
  const scope = { projectId: 'P001', taskId: 'T1' };
  assert.equal(h.call('saveNotificationRule', { ...project, taskId: 'T2' }).code, 'INVALID_INPUT');
  assert.equal(h.call('saveNotificationRule', { ...project, ccIds: ['D3'] }).code, 'INVALID_INPUT');
  const requestId = h.uuid();
  assert.equal(h.call('saveNotificationRule', project, requestId).ok, true);
  h.cache.clear();
  assert.equal(h.call('saveNotificationRule', project, requestId).deduplicated, true);
  assert.equal(h.call('resolveNotificationRule', scope).source, 'project');
  const saved = h.call('saveNotificationRule', { ...scope, toIds: ['D2'], ccIds: [], active: true }).rule;
  const resolved = h.call('resolveNotificationRule', scope);
  assert.deepEqual([resolved.source, resolved.toIds, resolved.ccIds], ['task', ['D2'], []]);
  const dri = h.rows('DRI_Master');
  dri[2][dri[0].indexOf('Active')] = false;
  const invalid = h.call('resolveNotificationRule', scope);
  assert.deepEqual([invalid.source, invalid.toIds, invalid.ignoredIds], ['task', [], ['D2']]);
  assert.equal(h.call('saveNotificationRule',{...scope,active:false,expectedRevision:''}).code,'VERSION_CONFLICT');
  const disabled=h.call('saveNotificationRule',{...scope,expectedRevision:saved.revision,active:false}).rule;
  assert.equal(disabled.ruleId,saved.ruleId);
  assert.equal(h.call('saveNotificationRule',{...scope,active:true,expectedRevision:saved.revision}).code,'VERSION_CONFLICT');
  assert.equal(h.call('listNotificationRules').rules.find(r=>r.ruleId===saved.ruleId).revision,disabled.revision);
  assert.equal(h.call('resolveNotificationRule', scope).source, 'project');
  assert.equal(h.call('listNotificationRules').rules.length, 2);
  assert.equal(h.mail.length, 0);
});

test('workbench root separates uploads and shares while preserving project links', () => {
  const h = harness();
  const root = h.folders.get(h.config.DRIVE_ROOT_FOLDER_ID);
  const system = root.createFolder('WB');
  h.config.WORKBENCH_ROOT_FOLDER_ID = system.getId();
  const attachments = system.createFolder('03. Attachments');
  const shares = system.createFolder('02. Shares');
  assert.equal(h.call('getBootstrapData').workbenchStorage, true);
  const imageBase64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=';
  assert.ok(h.call('createTask', {Project_ID:'P001', Task_Name:'Photo', imageBase64}).ok);
  assert.equal(attachments.getFoldersByName('Mock Alpha').next().getFoldersByName('Tasks').next().fileCount(), 1);
  assert.equal(h.projectFolder.getFoldersByName('00_PM_Attachments').hasNext(), false);
  h.seed('Resource_Master', {Resource_ID:'R', Resource_Name:'R', Link:'https://example.com/r', Resource_Type:'Document', Scope:'Global'});
  const share = h.call('saveResourceShare', {title:'Demo',ids:['R']}).share;
  assert.ok(share);
  assert.ok(shares.getFoldersByName('_PM_Resource_Shares').hasNext());
  assert.ok(h.call('readResourceShare', share).ok);
  assert.equal(h.call('listResourceShares').shares.length, 1);
});

test('drawer image endpoint serves only the current authorized Drive attachment', () => {
  const h = harness();
  const url = 'https://drive.google.com/file/d/image-1/view';
  h.seed('Task_Master', { Task_ID: 'T1', Project_ID: 'P001', Image_URL: url });
  const blob = { getContentType: () => 'image/jpeg', getBytes: () => [255, 216, 255] };
  const file = { isTrashed: () => false, getMimeType: () => 'image/jpeg',
    getParents: () => {
      let pending = true;
      return { hasNext: () => pending, next: () => { pending = false; return h.projectFolder; } };
    },
    getSize:()=>4,getBlob:()=>({...blob,getBytes:()=>[255,216,255,1]}),getThumbnail: () => blob };
  h.jsonFiles.set('image-1', file);
  const payload = { kind: 'Task', id: 'T1', url };
  assert.deepEqual(h.call('getDrawerImage', payload), { ok: true, base64: '/9j/', mimeType: 'image/jpeg' });
  assert.deepEqual(h.call('getDrawerImage',{...payload,original:true}),{ok:true,base64:'/9j/AQ==',mimeType:'image/jpeg',original:true});
  assert.equal(h.call('getDrawerImage',{...payload,original:true},h.uuid(),{token:''}).code,'UNAUTHORIZED');
  assert.equal(h.call('getDrawerImage', { ...payload, url: url.replace('image-1', 'other') }).code, 'NOT_FOUND');
  assert.equal(h.call('getDrawerImage', payload, h.uuid(), { token: '' }).code, 'UNAUTHORIZED');
  const reader=newUser(h,80,'P001','Viewer');
  const originalThumb=file.getThumbnail;
  assert.equal(reader.call('getDrawerImage',payload).base64,'/9j/');
  file.getThumbnail=()=>null;
  assert.equal(reader.call('getDrawerImage',payload).code,'NOT_FOUND');
  file.getThumbnail=originalThumb;
  const separate = h.folders.get(h.config.DRIVE_ROOT_FOLDER_ID);
  h.config.DRIVE_ROOT_FOLDER_ID = h.projectFolder.getId();
  h.config.WORKBENCH_ROOT_FOLDER_ID = separate.getId();
  const images = separate.createFolder('03. Attachments').createFolder('Alpha');
  file.getParents = () => images.getParents();
  assert.equal(h.call('getDrawerImage', payload).ok, true);
  file.getParents = () => ({ hasNext: () => false });
  assert.equal(h.call('getDrawerImage', payload).code, 'NOT_FOUND');
});


test('resource shares include folder shortcuts only when selected and preserve the existing link', () => {
  const h = harness();
  const scope = { Scope: 'Project', Owner_Project_ID: 'P001', Resource_Type: 'Presentation' };
  const url = 'https://docs.google.com/presentation/d/evt-report/edit';
  h.seed('Resource_Master', { ...scope, Resource_ID: 'R-main', Resource_Name: 'Report', Link: url });
  h.seed('Resource_Master', { ...scope, Resource_ID: 'R-alias', Resource_Name: 'Report slide', Link: url + '#slide=id.p2' });
  const folder = 'https://drive.google.com/drive/folders/report-folder';
  assert.equal(h.call('saveResource', { ...scope, Resource_ID: 'R-alias', Resource_Name: 'Report slide',
    Link: url + '#slide=id.p2', Parent_Folder_URL: folder, expectedVersion: 0 }).ok, true);
  const payload = { title: 'Shared report', ids: ['R-main'] };
  const nonce=h.uuid();
  const first = h.call('saveResourceShare', payload,nonce).share;
  assert.equal(h.call('saveResourceShare',payload,nonce).deduplicated,true);
  assert.equal(h.call('listResourceShares').shares.length,1);
  assert.ok(first);
  const read = () => h.call('readResourceShare', { fileId: first.fileId, secret: first.secret }).snapshot.rows;
  assert.equal(read()[0][3].parentFolderUrl, undefined);
  const changed = h.call('saveResourceShare', { ...payload, includeFolders: true, existing: first }).share;
  assert.equal(changed.fileId,first.fileId);
  assert.equal(changed.secret,first.secret);
  assert.notEqual(changed.revision,first.revision);
  assert.equal(read().length, 1);
  assert.equal(read()[0][3].parentFolderUrl, folder);
  assert.equal(h.call('saveResourceShare',{...payload,existing:first}).code,'VERSION_CONFLICT');
  assert.equal(h.call('revokeResourceShare',first).code,'VERSION_CONFLICT');
  h.call('saveResourceShare', { ...payload, existing: changed });
  assert.equal(read()[0][3].parentFolderUrl, undefined);
});

test('task and update images have no external click target when embedded', () => {
  const { emailHtml } = harness();
  const snap = { highlighted: 'U', updates: [{id:'U',fact:'Test'}] };
  const url = 'https://example.com/image';
  const html = emailHtml(snap, '', 'https://example.com/report', {
    task: [{url, cid:'task_pic',caption:'Board <1>'}], update:[{url, cid:'update_pic'}]
  });
  assert.match(html, /src="cid:task_pic"/);
  assert.match(html, /src="cid:update_pic"/);
  assert.match(html, /Board &lt;1&gt;/);
  assert.ok(!html.includes(url));
  assert.ok(emailHtml(snap, '', 'https://example.com/report', {update:[{url,cid:''}]}).includes(url));
});

function newUser(h,i,project='P001',role='Editor',grants=[],projects=[]) {
  const token = createHash('sha256').update(randomUUID()).digest('hex');
  const email = 'demo'+i+'@example.com';
  const digest = createHash('sha256').update(token).digest('hex');
  const add = h.call('teamAdd',{name:'User'+i,role,email,project,digest,grants,projects});
  assert.equal(add.ok,true,add.error);
  assert.ok(!JSON.stringify(add).includes(digest));
  const login = h.call('teamLogin',{},h.uuid(),{token});
  assert.ok(login.ok,login.error);
  const call = (action,payload={},id=h.uuid())=>h.call(action,payload,id,{token:login.member.session});
  return {call,email,id:login.member.id,token,session:login.member.session};
}

test('admin member edits keep identity, block stale grants and rotate sessions',()=>{
  const h=harness(), v=newUser(h,30,'*','Viewer'), b=newUser(h,31);
  const p={id:v.id,email:v.email,name:'Test User',role:'Editor',project:'P001',expected:0};
  assert.equal(v.call('teamEdit',p).code,'FORBIDDEN');
  assert.equal(b.call('teamRotate',p).code,'FORBIDDEN');
  assert.equal(h.call('teamEdit',{...p,role:'Admin'}).code,'INVALID_INPUT');
  assert.equal(h.call('teamEdit',{...p,email:b.email}).code,'CONFLICT');
  assert.equal(h.call('teamEdit',{...p,email:'x@example.org'}).code,'INVALID_INPUT');
  assert.equal(h.call('teamEdit',{...p,project:'unknown'}).ok,false);
  const before=v.call('teamVersion').scope;
  const changes=Array.from({length:16},()=>h.call('teamEdit',{...p,avatar:'penguin'}));
  assert.equal(changes.filter(r=>r.ok).length,1,JSON.stringify(changes[0]));
  assert.equal(changes.filter(r=>r.code==='CONFLICT').length,15);
  const login=token=>h.call('teamLogin',{},h.uuid(),{token});
  const m=login(v.token).member;
  assert.equal(m.id,v.id);assert.equal(m.avatar,'panda');assert.equal(m.role,'Editor');
  assert.equal(m.adminLog,undefined);
  assert.notEqual(v.call('teamVersion').scope,before);
  assert.equal(h.call('createTask',{},h.uuid(),{token:v.session,memberRevision:0}).code,'PROFILE_CHANGED');
  assert.ok(h.call('teamEdit',{...p,expected:1,role:'Viewer',email:'x@example.org',confirmEmail:true}).ok);
  assert.equal(v.call('createTask',{}).code,'FORBIDDEN');
  const key=randomUUID(), digest=createHash('sha256').update(key).digest('hex');
  assert.ok(h.call('teamRotate',{id:v.id,expected:2,digest}).ok);
  assert.equal(v.call('teamVersion').code,'UNAUTHORIZED');
  assert.equal(login(v.token).code,'UNAUTHORIZED');
  assert.equal(login(key).member.id,v.id);
  const log=h.call('teamAudit').entries;
  assert.equal(log.length,3);assert.ok(!JSON.stringify(log).includes(digest));
});

test('team isolation, grants, session revocation and audit',()=>{
  const h=harness();
  h.seed('Project_Master',{Project_ID:'P002'});
  h.seed('Task_Master',{Task_ID:'T2',Project_ID:'P002',Task_Name:'private'});
  h.seed('Update_Log',{Project_ID:'P001',Update_ID:'U',Publish_Status:'Draft'});
  const a=newUser(h,1),v=newUser(h,2,'P001','Viewer');
  assert.equal(v.call('getBootstrapData').data.Update_Log.length,0);
  assert.equal(v.call('createTask',{}).code,'FORBIDDEN');
  const view=a.call('getBootstrapData');
  assert.equal(view.data.Project_Master.length,1);
  assert.ok(!JSON.stringify(view).includes('private'));
  assert.equal(a.call('updateTask',{Task_ID:'T2',Progress:1}).code,'NOT_FOUND');
  assert.equal(a.call('createTask',{Project_ID:'P002',Task_Name:'test'}).code,'NOT_FOUND');
  for(const action of ['teamList','teamAudit','teamDisable','teamAdd','registerProject','saveNotificationRule','archiveRecord','listResourceShares','scanDriveProjects']) assert.equal(a.call(action).code,'FORBIDDEN');
  const task=a.call('createTask',{Project_ID:'P001',Task_Name:'demo',Created_By:'Admin'});
  assert.ok(task.ok,task.error);
  assert.equal(a.call('getBootstrapData').data.Task_Master[0].Created_By,a.email);
  assert.equal(h.call('teamAudit').entries[0].actor,a.email);
  h.call('teamDisable',{id:a.id});
  assert.equal(a.call('getBootstrapData').code,'UNAUTHORIZED');
  v.call('teamLogout');
  assert.equal(v.call('getBootstrapData').code,'UNAUTHORIZED');
});

test('Reply-To from verified member record and lock released for mail',()=>{
  const h=harness(), a=newUser(h,1,'*','Editor',['mail']);
  h.seed('DRI_Master',{DRI_ID:'D1',DRI_Name:'Demo',Email_or_Contact:'demo@gmail.com'});
  h.seed('Update_Log',{Project_ID:'P001',Update_ID:'U1',Publish_Status:'Published',Fact:'test'});
  const r=a.call('notifyUpdateGroup',{updateId:'U1',confirmShare:true,toIds:['D1'],replyTo:'wrong@example.com'});
  assert.equal(r.notificationStatus,'sent',r.error);
  assert.equal(h.mail[0].replyTo,a.email);
});

for (const n of [2,5,10]) test('shared snapshot contention '+n+' editors',()=>{
  const h=harness();
  const users=Array.from({length:n},(_,i)=>newUser(h,i));
  const task={Task_ID:'T1',Project_ID:'P001',Task_Name:'Demo',Progress:0,Status:'In Progress',Completion_Date:''};
  h.seed('Task_Master',task);
  const started=performance.now();
  for(let round=0;round<10;round++){
    const baseTask=users[0].call('getBootstrapData').data.Task_Master[0];
    const batch=users.map((user,i)=>({user,id:h.uuid(),p:{Project_ID:'P001',Task_ID:'T1',Fact:'row '+round+'-'+i,baseTask,
      Progress_After_Update:(round*n+i+1)/101,keepTextOnConflict:true}}));
    h.hold(true);
    assert.equal(batch[0].user.call('createUpdate',batch[0].p,batch[0].id).code,'BUSY');
    h.hold(false);
    let conflicts=0;
    for(const {user,p,id} of batch){
      const r=user.call('createUpdate',p,id);
      assert.equal(r.ok,true,r.error);
      if(r.pendingProgress) conflicts++;
      assert.equal(user.call('createUpdate',p,id).deduplicated,true);
    }
    assert.equal(conflicts,n-1);
    assert.equal(h.rows('Task_Master')[1][11],batch[0].p.Progress_After_Update);
  }
  assert.equal(h.rows('Update_Log').length,10*n+1);
  console.log('team simulation',n,10*n,'writes plus retries',Math.round(performance.now()-started),'ms');
});


test('concurrent clients over loopback: 10 sessions, retries and stale progress',async()=>{
  const {createServer}=await import('node:http');
  const h=harness(), users=Array.from({length:10},(_,i)=>newUser(h,i));
  const task={Task_ID:'T1',Project_ID:'P001',Status:'In Progress',Progress:0,Completion_Date:''};
  h.seed('Task_Master',task);
  const server=createServer(async(req,res)=>{
    let body='';
    for await(const part of req)body+=part;
    const {i,id,p}=JSON.parse(body);
    const result=users[i].call('createUpdate',p,id);
    res.end(JSON.stringify(result));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const uri='http://127.0.0.1:'+server.address().port;
    const timings=[];
    for(let round=0;round<10;round++){
      const baseTask=users[0].call('getBootstrapData').data.Task_Master[0];
      const requests=users.map((_,i)=>JSON.stringify({i,id:h.uuid(),p:{Project_ID:'P001',Task_ID:'T1',Fact:'row '+round+'-'+i,baseTask,
        Progress_After_Update:(round*10+i+1)/101,keepTextOnConflict:true}}));
      const results=await Promise.all([...requests,...requests].map(async body=>{
        const start=performance.now();
        const r=await (await fetch(uri,{method:'POST',body})).json();
        timings.push(performance.now()-start);
        assert.ok(r.ok,r.error);
        return r;
      }));
      assert.equal(results.filter(r=>r.deduplicated).length,10);
      assert.equal(results.filter(r=>!r.deduplicated&&!r.pendingProgress).length,1);
    }
    assert.equal(new Set(h.rows('Update_Log').slice(1).map(row=>row[0])).size,100);
    assert.equal(h.rows('Update_Log').length,101);
    timings.sort((a,b)=>a-b);
    console.log('loopback 200 requests p95 ms',Math.ceil(timings[189]));
  } finally {server.closeAllConnections();server.close();}
});

test('creation-only avatars and legacy ox without token reissue',()=>{
  const h=harness();
  const digest=createHash('sha256').update('test-user').digest('hex');
  const record={name:'Test',email:'test@example.com',role:'Editor',project:'*',digest};
  assert.equal(h.call('teamAdd',{...record,avatar:'ox'}).code,'INVALID_INPUT');
  assert.equal(h.call('teamAdd',{...record,avatar:'rabbit'}).members[0].avatar,'rabbit');
  assert.equal(h.call('teamLogin',{},h.uuid(),{token:'test-user'}).member.avatar,'rabbit');
  const key='PM_MEMBER_'+digest;
  const legacy=JSON.parse(h.config[key]);delete legacy.avatar;legacy.name='Juary_personal';
  h.config[key]=JSON.stringify(legacy);
  assert.equal(h.call('teamList').members[0].avatar,'ox');
  assert.equal(h.call('teamLogin',{},h.uuid(),{token:'test-user'}).member.avatar,'ox');
});

test('personal activity: explicit confirmation, automatic reads, retries and independent receipts',()=>{
  const h=harness(),a=newUser(h,1),b=newUser(h,2),v=newUser(h,3,'P001','Viewer');
  h.seed('Task_Master',{Task_ID:'T1',Project_ID:'P001',Task_Name:'test'});
  const read=x=>x.call('getBootstrapData',{}).activity;
  const created=h.call('createUpdate',{Project_ID:'P001',Task_ID:'T1',Fact:'test',Publish_Status:'Published',remindIds:[a.id,b.id]});
  assert.ok(created.ok,created.error);
  const id=read(a).events[0].id;
  assert.equal(read(h).events.length,0);
  assert.equal(read(v).events[0].priority,false);
  assert.equal(a.call('markActivity',{ids:[id],confirm:false}).ok,false);
  assert.ok(v.call('markActivity',{ids:[id],confirm:false}).ok);
  for(let i=0;i<2;i++) assert.ok(a.call('markActivity',{ids:[id],confirm:true}).ok);
  assert.equal(read(a).events.length,0);
  assert.equal(read(b).events[0].priority,true);
  assert.equal(read(h).sent[0].receipts.filter(r=>r.at).length,1);
  const extra={Task_ID:'T1',Update_ID:created.updateId,remindIds:[b.id]};
  const request=h.uuid();
  const res=a.call('sendReminder',extra,request);
  assert.ok(a.call('sendReminder',extra,request).deduplicated);
  assert.ok(res.ok,res.error);
  assert.equal(read(b).events.length,2);
  assert.equal(read(v).events.length,0);
  assert.equal(a.call('sendReminder',{...extra,remindIds:[a.id]}).ok,false);
  assert.equal(v.call('sendReminder',extra).ok,false);
});

test('activity respects project, publication and BOSS-only changes',()=>{
  const h=harness();
  h.seed('Project_Master',{Project_ID:'P002'});
  h.seed('Task_Master',{Task_ID:'T',Project_ID:'P001',Task_Name:'test'});
  const a=newUser(h,11),other=newUser(h,12,'P002'),v=newUser(h,13,'P001','Viewer');
  const read=x=>x.call('getBootstrapData',{}).activity;
  const draft={Project_ID:'P001',Task_ID:'T',Fact:'private',Publish_Status:'Draft',Boss_Attention:false};
  for (const u of [other,v]) assert.equal(h.call('createUpdate',{...draft,remindIds:[u.id]}).ok,false);
  const created=h.call('createUpdate',draft);
  assert.ok(created.ok,created.error);
  const edit=h.call('editUpdate',{Task_ID:'T',Update_ID:created.updateId,Boss_Attention:true,baseUpdate:{Boss_Attention:false}});
  assert.ok(edit.ok,edit.error);
  assert.equal(read(a).events.length,1);
  assert.equal(read(other).events.length,0);
  assert.equal(read(v).events.length,0);
  assert.equal(read(h).events.length,0);
});

test('quick reminders: 10 clients, 200 sends including retries and 100 receipts without business edits',async()=>{
  const {createServer}=await import('node:http');
  const h=harness(),users=Array.from({length:10},(_,i)=>newUser(h,i));
  h.seed('Task_Master',{Task_ID:'T1',Project_ID:'P001',Task_Name:'unchanged'});
  h.seed('Update_Log',{Task_ID:'T1',Project_ID:'P001',Update_ID:'U1',Fact:'unchanged',Publish_Status:'Published'});
  const state=()=>JSON.stringify([h.rows('Task_Master'),h.rows('Update_Log')]);
  const before=state();
  const server=createServer(async(req,res)=>{
    let body='';
    for await(const part of req)body+=part;
    const {i,id,p,action}=JSON.parse(body);
    res.end(JSON.stringify(users[i].call(action,p,id)));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const uri='http://127.0.0.1:'+server.address().port;
    const post=async job=>{
      const r=await (await fetch(uri,{method:'POST',body:JSON.stringify(job)})).json();
      assert.ok(r.ok,r.error);
    };
    for(let round=0;round<10;round++){
      const jobs=users.map((_,i)=>({i,id:h.uuid(),action:'sendReminder',p:{Task_ID:'T1',
        ...(round%2?{Update_ID:'U1'}:{}),remindIds:[users[(i+1)%10].id]}}));
      await Promise.all([...jobs,...jobs].map(post));
    }
    const read=u=>u.call('getBootstrapData').activity;
    const pending=users.flatMap((u,i)=>{
      const a=read(u);
      assert.equal(a.events.length,10);
      assert.equal(a.events.filter(e=>e.update==='U1').length,5);
      return a.events.map(e=>({i,id:h.uuid(),action:'markActivity',p:{ids:[e.id],confirm:true}}));
    });
    await Promise.all(pending.map(post));
    for(const u of users){
      const a=read(u);
      assert.equal(a.events.length,0);
      assert.equal(a.sent.length,10);
      assert.ok(a.sent.every(e=>e.receipts[0].at));
    }
    assert.equal(state(),before);
  } finally {server.closeAllConnections();server.close();}
});

test('guided collaboration: per-account aliases, scoped decisions, message privacy and concurrent changes',()=>{
  const h=harness(),a=newUser(h,1,'P001','Editor',['conclusion']),b=newUser(h,2,'P001','Editor',['conclusion']),v=newUser(h,3,'P001','Viewer');
  h.seed('Task_Master',{Task_ID:'T1',Project_ID:'P001',Task_Name:'test',DRI:'王',Collaborators:'李、陈'});
  const read=x=>x.call('getBootstrapData',{}).activity;
  const created=a.call('createUpdate',{Project_ID:'P001',Task_ID:'T1',Fact:'two',Update_Type:'Decision',Publish_Status:'Published',remindIds:[b.id],remindPurpose:'请确认',remindNote:'check'});
  assert.ok(created.ok,created.error);
  assert.equal(read(b).events[0].note,'check');
  assert.equal(read(v).events[0].note,undefined);
  assert.ok(v.call('setMyDri',{value:'李'}).ok);
  assert.equal(read(v).guide.myDri,'李');
  assert.equal(read(b).guide.myDri,'');
  const pin={Task_ID:'T1',value:created.updateId,expected:'',fact:'two'};
  assert.equal(v.call('setConclusion',pin).ok,false);
  assert.equal(a.call('setConclusion',{...pin,fact:'stale'}).ok,false);
  const result=a.call('setConclusion',pin);
  assert.ok(result.ok,result.error);
  assert.equal(read(v).guide.pins[0].value,created.updateId);
  assert.equal(b.call('setConclusion',pin).ok,false);
  assert.ok(b.call('setConclusion',{...pin,value:'',expected:read(b).guide.pins[0].version}).ok);
  assert.equal(read(a).guide.pins[0].value,'');
  assert.ok(b.call('setWaiting',{Task_ID:'T1',expected:'',value:'客户'}).ok);
  assert.equal(read(a).guide.waits[0].value,'客户');
  assert.equal(a.call('setWaiting',{Task_ID:'T1',expected:'',value:'供应商'}).ok,false);
});

test('schedule changes require reasons, preserve baseline, isolate viewers and deduplicate',()=>{
  const h=harness(), a=newUser(h,1),v=newUser(h,2,'P001','Viewer');
  h.seed('Task_Master',{Task_ID:'T1',Project_ID:'P001',Task_Name:'PCB',Due_Date:'2026-12-11'});
  const change=(from,to,why)=>({Task_ID:'T1',Due_Date:to,Schedule_Reason:why,baseTask:{Project_ID:'P001',Due_Date:from}});
  const read=x=>x.call('getBootstrapData',{}).activity.guide.plans;
  assert.equal(a.call('updateTask',change('2026-12-11','2026-12-15',' ')).ok,false);
  assert.equal(a.call('updateTask',change('2026-12-11','','')).ok,false);
  const id=h.uuid();
  for(let i=0;i<2;i++){
    const r=a.call('updateTask',change('2026-12-11','2026-12-15','缺料'),id);
    assert.ok(r.ok,r.error);
  }
  const second=a.call('updateTask',change('2026-12-15','2026-12-18','改版'));
  assert.ok(second.ok,JSON.stringify([second,a.call('getBootstrapData').data.Task_Master[0].Due_Date]));
  assert.equal(read(a)[0].initial,'2026-12-11');
  assert.equal(read(a)[0].dates.length,2);
  assert.equal(read(a)[0].dates[1].reason,'改版');
  assert.equal(read(v).length,0);
});

test('write delta follows the committed sheet, auth scope and deduplication',()=>{
  const h=harness(),opts={delta:true};
  const first=h.call('getBootstrapData');
  const id=h.uuid(),payload={Project_ID:'P001',Task_Name:'试产',Progress:.35};
  const created=h.call('createTask',payload,id,opts);
  assert.ok(created.delta,JSON.stringify(created));
  const tid=created.taskId;
  assert.equal(created.delta.before,first.syncVersion);
  assert.equal(created.delta.version,id);
  assert.equal(created.delta.rows[0].revision,h.call('getBootstrapData').taskRevisions[tid]);
  const replay=h.call('createTask',payload,id,opts);
  assert.ok(replay.deduplicated);assert.ok(!replay.delta);
  const update=h.call('createUpdate',{Project_ID:'P001',Task_ID:tid,Fact:'已送样',Publish_Status:'Published',
    Progress_After_Update:.6,baseTask:{Project_ID:'P001',Status:'Not Started',Progress:.35,Completion_Date:''}},h.uuid(),opts);
  assert.ok(update.delta,JSON.stringify(update));
  assert.equal(update.delta.before,id);
  const fresh=h.call('getBootstrapData');
  assert.equal(update.delta.rows.length,2);
  assert.equal(update.delta.rows[0].revision,fresh.taskRevisions[tid]);
  assert.equal(update.delta.rows[1].row.Fact,fresh.data.Update_Log[0].Fact);
  const conflict=h.call('createUpdate',{Task_ID:tid,Project_ID:'P001',Fact:'冲突仍保留',keepTextOnConflict:true,
    Progress_After_Update:.75,baseTask:{Project_ID:'P001',Status:'Not Started',Progress:.35,Completion_Date:''}},h.uuid(),opts);
  assert.ok(conflict.pendingProgress);assert.ok(!conflict.delta);
});

const mailDefaults=Object.fromEntries(mailOptions.map(([key,,enabled])=>[key,enabled]));
function staticFixture(){
  const h=harness();
  const item='〔ITM-003｜HiddenSensor〕',key='CNT-001@0123456789abcdef0123';
  const ship='〔'+key+'｜VendorA · Alex〕';
  const contact='〔CNT-003｜VendorB · Sam〕';
  const base={Task_ID:'T1',Project_ID:'P001'};
  h.seed('DRI_Master',{DRI_ID:'D1',DRI_Name:'Demo',Email_or_Contact:'demo@example.com'});
  h.seed('Task_Master',{...base,Task_Name:'Review '+item,Image_URL:'https://example.com/task.png',Image_Description:item});
  h.seed('Update_Log',{...base,Update_ID:'U1',Fact:'CurrentFact '+item+' '+contact+' '+ship,
    Impact:'ImpactValue',Next_Step:'NextStep',Image_URL:'https://example.com/current.png',Publish_Status:'Published'});
  h.seed('Update_Log',{...base,Update_ID:'U2',Fact:'PriorFact '+item+' '+ship,Publish_Status:'Published'});
  h.seed('Update_Log',{...base,Update_ID:'U3',Fact:'NeverShow',Publish_Status:'Draft'});
  h.seed('Update_Log',{...base,Update_ID:'U4',Fact:'NeverShow',Publish_Status:'Archived'});
  for(const kind of ['Task','Update']){
    h.seed('Resource_Master',{Resource_ID:kind,Resource_Name:kind+'Doc '+item,Link:'https://example.com/'+kind+'Doc'});
    h.seed(kind+'_Resource_Relation',{Relation_ID:kind,Task_ID:'T1',Update_ID:'U1',Resource_ID:kind});
  }
  h.addSheet('_PM_Journal',500,[['Key','Payload'],['PM_SHIP_'+key,JSON.stringify({
    Partner_Name:'VendorA',Contact_Name:'Alex',Phone:'000-TEST',Shipping_Address:'TestStreet'
  })]]);
  return {h,p:{...mailDefaults,confirmStatic:true,updateId:'U1',toIds:['D1'],subject:'Task '+item,message:'Memo '+item}};
}

test('static mail preview matches delivery and omits sensitive references and task access',()=>{
  const {h,p}=staticFixture();
  assert.deepEqual(mailDefaults,{includeCurrent:true,includeHistory:true,includeImages:true,includeResources:true,
    includeMaterials:true,includeContacts:true,includeShipping:false});
  const preview=h.call('previewStaticMail',p);
  assert.equal(preview.ok,true);
  assert.equal(h.mail.length,0);assert.equal(h.batches.length,0);
  assert.equal(h.call('notifyUpdateGroup',p).notificationStatus,'sent');
  const sent=h.mail[0];
  assert.equal(preview.html,sent.htmlBody);assert.equal(preview.subject,mailLabels(p.subject,p));
  assert.doesNotMatch(JSON.stringify(sent),/NeverShow|000-TEST|TestStreet|ITM-003|CNT-|report\.html|qr_code|扫码|交互网页/);
  for(const part of [sent.body,sent.htmlBody]){
    for(const value of ['HiddenSensor','VendorB','CurrentFact','Memo','ImpactValue','NextStep','PriorFact','current.png','task.png','TaskDoc','UpdateDoc','内含保密资料，未经许可，请勿转发'])
      assert.ok(part.includes(value),value);
  }
  for(const part of [sent.htmlBody,sent.body]){
    assert.ok(part.indexOf('NextStep')<part.indexOf('current.png'));
    assert.ok(part.indexOf('current.png')<part.indexOf('UpdateDoc'));
    assert.ok(part.indexOf('task.png')<part.indexOf('TaskDoc'));
  }
  assert.equal(h.jsonFiles.size,0);
});
test('all 16 combinations of static mail content switches apply to both formats',()=>{
  for(let mask=0;mask<16;mask++){
    const {h,p}=staticFixture();
    const [current,history,images,resources]=[1,2,4,8].map(bit=>!!(mask&bit));
    const result=h.call('notifyUpdateGroup',{...p,includeCurrent:current,includeHistory:history,includeImages:images,includeResources:resources});
    if(!mask){assert.equal(result.code,'INVALID_INPUT');assert.equal(h.mail.length,0);continue;}
    assert.equal(result.notificationStatus,'sent');
    for(const part of [h.mail[0].body,h.mail[0].htmlBody]){
      for(const [key,visible] of [['Memo',current],['CurrentFact',current],['NextStep',current],['PriorFact',history],['task.png',images],
        ['current.png',images&&current],['TaskDoc',resources],['UpdateDoc',resources&&current]])
        assert.equal(part.includes(key),visible,mask+' '+key);
      assert.doesNotMatch(part,/NeverShow|000-TEST|TestStreet/);
    }
    assert.equal(h.jsonFiles.size,0);
  }
});
test('shipping cards expand only on the highlighted update with explicit consent',()=>{
  for(const flag of ['includeMaterials','includeContacts','includeShipping']){
    const {h,p}=staticFixture();
    assert.equal(h.call('notifyUpdateGroup',{...p,includeMaterials:false,includeContacts:false,[flag]:true}).notificationStatus,'sent');
    for(const part of [h.mail[0].body,h.mail[0].htmlBody]){
      assert.equal(part.includes('HiddenSensor'),flag==='includeMaterials');
      assert.equal(part.includes('VendorB'),flag==='includeContacts');
      assert.equal((part.match(/000-TEST/g)||[]).length,flag==='includeShipping'?1:0);
      assert.equal(part.includes('TestStreet'),flag==='includeShipping');
      assert.doesNotMatch(part,/CNT-001|ITM-003/);
    }
  }
});
test('preview uses embedded image data without external delivery and disabling images removes MIME parts',()=>{
  const {h,p}=staticFixture();
  const url='https://drive.google.com/file/d/image-1/view';
  h.rows('Task_Master')[1][h.rows('Task_Master')[0].indexOf('Image_URL')]=url;
  h.jsonFiles.set('image-1',{isTrashed:()=>false,getSize:()=>3,getMimeType:()=>'image/png',
    getParents:()=>({hasNext:()=>true,next:()=>h.folders.get(h.config.DRIVE_ROOT_FOLDER_ID)}),
    getBlob:()=>({getBytes:()=>[1,2,3],getContentType:()=>'image/png'})});
  assert.match(h.call('previewStaticMail',p).html,/data:image\/png;base64,AQID/);
  assert.equal(h.mail.length,0);
  h.call('notifyUpdateGroup',p);
  assert.deepEqual(Object.keys(h.mail[0].inlineImages),['thumb_0']);
  h.call('notifyUpdateGroup',{...p,includeImages:false});
  assert.equal(h.mail[1].inlineImages,undefined);
  assert.doesNotMatch(h.mail[1].body+h.mail[1].htmlBody,/image-1|current\.png|cid:/);
});

test('adjacent mail references use three colors without disclosing IDs or marking email addresses',()=>{
  const {h,p}=staticFixture();
  const message='〔ITM-003｜Widget〕〔CNT-003｜VendorB · Sam〕@Demo test@Demo.com';
  const data={...p,message,includeMaterials:true,includeContacts:true};
  const preview=h.call('previewStaticMail',data);
  assert.match(preview.html,/#edf3f1[^>]*>Widget<\/span><span[^>]+#f1eff6[^>]*>VendorB · Sam<\/span><span[^>]+#eaf2ff[^>]*>@Demo<\/span> test@Demo.com/);
  assert.doesNotMatch(preview.html,/<details|<summary|引用资料|提及的 DRI|物料名称：|demo@example.com/i);
  h.call('notifyUpdateGroup',data);
  assert.equal(h.mail[0].htmlBody,preview.html);
  assert.doesNotMatch(JSON.stringify(h.mail[0]),/ITM-003|CNT-003|[\uE000-\uE003]/);
  assert.doesNotMatch(h.mail[0].body,/引用资料/);
  assert.match(h.mail[0].body,/WidgetVendorB · Sam@Demo/);
});

test('multi-image task and update uploads preserve order and allow only their own saved files',()=>{
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=';
  for(const kind of ['Task','Update']){
    const h=harness(),table=kind==='Task'?'Task_Master':'Update_Log';
    const base={Project_ID:'P001',...(kind==='Task'?{Task_Name:'Photo'}:{Fact:'Photo'})};
    assert.equal(h.call('create'+kind,{...base,imageBase64:Array(7).fill(png)}).code,'INVALID_INPUT');
    const id=h.uuid(),input={...base,imageBase64:[png,png,png]};
    h.reject();
    assert.equal(h.call('create'+kind,input,id).code,'SERVICE_ERROR');
    const created=h.call('create'+kind,input,id,{delta:true});
    assert.equal(created.ok,true);
    const revisions=kind==='Task'?'taskRevisions':'updateRevisions';
    const target=created.taskId||created.updateId;
    assert.equal(created.delta.rows[0].revision,h.call('getBootstrapData')[revisions][target]);
    const col=h.rows(table)[0].indexOf('Image_URL'),row=h.rows(table)[1],urls=row[col].split('\n');
    assert.equal(new Set(urls).size,3);
    const edit={kind,recordId:row[0],previousUrl:row[col],previousDescription:''};
    assert.equal(h.call('editImage',{...edit,imageBase64:['https://example.com/foreign.png']}).code,'INVALID_INPUT');
    assert.equal(h.call('editImage',{...edit,imageBase64:[urls[0],urls[2],png]}).ok,true);
    const after=h.rows(table)[1][col].split('\n');
    assert.deepEqual(after.slice(0,2),[urls[0],urls[2]]);
    assert.equal(after.length,3);
    assert.equal(h.call('editImage',{...edit,Image_URL:''}).code,'VERSION_CONFLICT');
    const caption=h.call('editImage',{...edit,previousUrl:after.join('\n'),Image_Description:'说明'},h.uuid(),{delta:true});
    assert.equal(caption.delta.rows[0].row.Image_Description,'说明');
    assert.equal(caption.delta.rows[0].revision,h.call('getBootstrapData')[revisions][target]);
    const cleared=h.call('editImage',{...edit,previousUrl:after.join('\n'),previousDescription:'说明',Image_URL:''},h.uuid(),{delta:true});
    assert.equal(cleared.delta.rows[0].revision,h.call('getBootstrapData')[revisions][target]);
    assert.ok(!h.rows(table)[1][col]);
  }
});
test('six photos per group use two compact rows in mail and respect the image switch',()=>{
  const {h,p}=staticFixture();
  for(const table of ['Task_Master','Update_Log']){
    const rows=h.rows(table);
    rows[1][rows[0].indexOf('Image_URL')]=Array.from({length:6},(_,i)=>{
      const id=table+'-'+i;
      h.jsonFiles.set(id,{isTrashed:()=>false,getSize:()=>3,getMimeType:()=>'image/png',
        getParents:()=>({hasNext:()=>true,next:()=>h.folders.get(h.config.DRIVE_ROOT_FOLDER_ID)}),
        getBlob:()=>({getBytes:()=>[1,2,3],getContentType:()=>'image/png'})});
      return 'https://drive.google.com/file/d/'+id+'/view';
    }).join('\n');
  }
  const preview=h.call('previewStaticMail',p);
  assert.equal((preview.html.match(/data:image\/png;base64,AQID/g)||[]).length,12);
  h.call('notifyUpdateGroup',p);
  const mail=h.mail[0];
  assert.equal(Object.keys(mail.inlineImages).length,12);
  assert.doesNotMatch(mail.htmlBody,/<a\b[^>]*>\s*<img src="cid:/i);
  assert.doesNotMatch(preview.html,/<a\b[^>]*>\s*<img src="data:/i);
  assert.equal((mail.body.match(/drive.google.com/g)||[]).length,12);
  assert.equal((mail.htmlBody.match(/height="90"/g)||[]).length,12);
  h.call('notifyUpdateGroup',{...p,includeImages:false});
  assert.doesNotMatch(h.mail[1].htmlBody+h.mail[1].body,/drive.google.com|cid:/);
  const task=h.rows('Task_Master');
  task[1][task[0].indexOf('Image_URL')]='https://drive.google.com/file/d/Update_Log-0/view';
  const repeated=h.call('previewStaticMail',{...p,fullHistory:true});
  assert.equal(repeated.fullHistory,true);
  assert.equal(repeated.html.split('data:image/png;base64,AQID').length-1,7);
  assert.doesNotMatch(repeated.html,/src="cid:/);
});

test('full mail includes published history only, without disclosing saved shipping details',()=>{
  const {h,p}=staticFixture();
  const input={...p,fullHistory:true,confirmFullHistory:true};
  h.seed('Update_Log',{Update_ID:'U5',Task_ID:'T1',Project_ID:'P001',Publish_Status:'Published',
    Fact:'Older'+'.'.repeat(460)+'EndOfFacts',Impact:'PriorImpact <script>bad</script>',Next_Step:'PriorNext',
    Image_URL:'https://example.com/p1.png\nhttps://example.com/p2.png',Image_Description:'OldPhoto'});
  assert.equal(h.call('editImage',{kind:'Update',recordId:'U5',previousUrl:'https://example.com/p1.png\nhttps://example.com/p2.png',
    previousDescription:'',Image_Description:'OldPhoto'}).ok,true);
  h.seed('Resource_Master',{Resource_ID:'R5',Resource_Name:'OldWeb',Link:'https://example.com/site'});
  h.seed('Update_Resource_Relation',{Relation_ID:'R5',Update_ID:'U5',Resource_ID:'R5'});
  assert.equal(h.call('notifyUpdateGroup',{...p,fullHistory:true}).code,'INVALID_INPUT');
  const preview=h.call('previewStaticMail',input);
  assert.equal(preview.fullHistory,true);
  assert.equal(h.call('notifyUpdateGroup',input).notificationStatus,'sent');
  assert.equal(h.mail[0].htmlBody,preview.html);
  assert.doesNotMatch(preview.html,/<script>/);
  for(const body of [preview.html,h.mail[0].body]){
    for(const word of ['EndOfFacts','PriorImpact','PriorNext','OldWeb','example.com/site','p1.png','p2.png','OldPhoto'])assert.ok(body.includes(word),word);
    const positions=['PriorImpact','PriorNext','p1.png','p2.png','example.com/site'].map(word=>body.indexOf(word));
    assert.deepEqual(positions,[...positions].sort((a,b)=>a-b));
    assert.doesNotMatch(body,/NeverShow|000-TEST|TestStreet/);
  }
  const excluded=h.call('previewStaticMail',{...input,includeImages:false,includeResources:false,includeContacts:false});
  assert.match(excluded.html,/PriorImpact/);
  assert.doesNotMatch(excluded.html,/OldWeb|p1.png|p2.png|OldPhoto|VendorA|VendorB/);
  assert.doesNotMatch(h.call('previewStaticMail',p).html,/EndOfFacts|PriorImpact|PriorNext|OldWeb|p1.png/);
  assert.doesNotMatch(h.call('previewStaticMail',{...input,includeHistory:false}).html,/Older|PriorImpact|PriorNext|OldWeb|p1.png/);
});
test('oversized full mail fails without sending a truncated history',()=>{
  const {h,p}=staticFixture();
  for(let i=0;i<25;i++)h.seed('Update_Log',{Update_ID:'H'+i,Task_ID:'T1',Project_ID:'P001',Publish_Status:'Published',Impact:'情况'.repeat(650)});
  assert.equal(h.call('notifyUpdateGroup',{...p,fullHistory:true,confirmFullHistory:true}).code,'INVALID_INPUT');
  assert.equal(h.mail.length,0);
});

test('resource rows align inside history and attach only matching directory icons',()=>{
  const {h,p}=staticFixture();
  for(const [id,name,type] of [['R-file','TestReport','Document'],['R-folder','TestReport · 所在目录','Folder'],['Archive','Independent','Folder']]){
    h.seed('Resource_Master',{Resource_ID:id,Resource_Name:name,Resource_Type:type,Link:'https://example.com/'+id,Scope:'Project',Owner_Project_ID:'P001'});
    h.seed('Update_Resource_Relation',{Relation_ID:'L-'+id,Resource_ID:id,Update_ID:'U2',Relation_Type:'Evidence'});
  }
  h.addSheet('Resource_Folder_Relation',501,[['Resource_ID','Parent_Folder_URL','Legacy_Folder_Resource_ID'],
    ['Task','https://example.com/task-parent',''],['Update','https://example.com/current-parent','']]);
  const data={...p,fullHistory:true,confirmFullHistory:true};
  const {html}=h.call('previewStaticMail',data);
  assert.equal((html.match(/&#128193;/gu)||[]).length,3);
  assert.equal((html.match(/TestReport/g)||[]).length,1);
  assert.match(html,/href="https:\/\/example.com\/R-folder"[^>]*>&#128193; 目录<\/a>/u);
  assert.match(html,/Independent/);
  assert.doesNotMatch(html,/TestReport · 所在目录/);
  assert.doesNotMatch(html.slice(html.indexOf('PriorFact'),html.indexOf('TestReport')),/sheet-pad/);
  assert.equal(h.call('notifyUpdateGroup',data).notificationStatus,'sent');
  assert.equal(h.mail[0].htmlBody,html);
  assert.match(h.mail[0].body,/TestReport：https:\/\/example.com\/R-file\n  所在目录：https:\/\/example.com\/R-folder/);
  assert.doesNotMatch(h.call('previewStaticMail',{...data,includeResources:false}).html,/📁|TestReport|Independent|task-parent/u);
});

test('only expressly selected published cross-project history on the same task enters the mail',()=>{
  const {h,p}=staticFixture();
  h.seed('Project_Master',{Project_ID:'P002',Project_Code:'Other'});
  for(const [id,task,status] of [['Cross','T1','Published'],['Unrelated','T2','Published'],['DraftExtra','T1','Draft'],['NotChosen','T1','Published']]){
    h.seed('Update_Log',{Project_ID:'P002',Task_ID:task,Update_ID:id,Update_Date:'2026-12-09',Fact:id+'Fact',Impact:id+'Impact',Publish_Status:status});
  }
  const data={...p,confirmStatic:false,fullHistory:true,extraHistoryIds:['Cross']};
  assert.doesNotMatch(h.call('previewStaticMail',{...p,fullHistory:true}).html,/CrossFact/);
  const preview=h.call('previewStaticMail',data);
  assert.match(preview.html,/CrossFact/);
  assert.match(preview.html,/CrossImpact/);
  assert.doesNotMatch(preview.html,/NotChosenFact|UnrelatedFact|DraftExtraFact/);
  for(const id of ['Unrelated','DraftExtra','U1','unknown']){
    assert.equal(h.call('previewStaticMail',{...data,extraHistoryIds:[id]}).code,'INVALID_INPUT');
  }
  assert.equal(h.call('notifyUpdateGroup',data).code,'INVALID_INPUT');
  assert.equal(h.call('notifyUpdateGroup',{...data,confirmExtraHistory:true}).notificationStatus,'sent');
  assert.equal(h.mail[0].htmlBody,preview.html);
});

test('role grants, stable author identity, multi-project isolation and revocation',()=>{
 const h=harness();
 for(const id of ['P002','P003'])h.seed('Project_Master',{Project_ID:id,Project_Code:id});
 const a=newUser(h,11,'P001','Editor',[],['P002']),b=newUser(h,12),v=newUser(h,13,'P001','Viewer');
 const view=a.call('getBootstrapData');
 assert.deepEqual(Array.from(view.data.Project_Master,x=>x.Project_ID),['P001','P002']);
 assert.equal(a.call('createTask',{Project_ID:'P003',Task_Name:'X'}).code,'NOT_FOUND');
 for(const call of ['adminWrite','adminOverview','previewStaticMail','setConclusion','teamList','saveResource','contactDetail'])
   assert.equal(a.call(call,{}).code,'FORBIDDEN',call);
 assert.equal(v.call('itemCatalog',{}).code,'FORBIDDEN');
 const task=a.call('createTask',{Task_Name:'Demo',Project_ID:'P001'}).taskId;
 const u=a.call('createUpdate',{Project_ID:'P001',Task_ID:task,Fact:'Hello',Publish_Status:'Published'}).updateId;
 const edit={Task_ID:task,Update_ID:u,Fact:'New',baseUpdate:{Fact:'Hello'}};
 assert.equal(b.call('editUpdate',edit).code,'FORBIDDEN');
 assert.equal(b.call('editImage',{kind:'Update',recordId:u,previousUrl:'',previousDescription:''}).code,'FORBIDDEN');
 assert.equal(a.call('editUpdate',edit).ok,true);
 assert.equal(a.call('editUpdate',{...edit,Boss_Attention:true}).code,'FORBIDDEN');
 const data=v.call('getBootstrapData').data;
 assert.equal(data.Update_Log[0].Fact,'New');
 assert.ok(!('Created_By' in data.Task_Master[0])&&!('Owner_Member_ID' in data.Update_Log[0])&&!('Drive_Root_Folder_ID' in data.Project_Master[0]));
 const change={id:b.id,name:'User12',email:b.email,role:'Editor',project:'P001',expected:0,grants:['others']};
 assert.ok(h.call('teamEdit',change).ok);
 assert.ok(b.call('editUpdate',{...edit,Fact:'2',baseUpdate:{Fact:'New'}}).ok);
 assert.ok(h.call('teamEdit',{...change,expected:1,grants:[]}).ok);
 assert.equal(b.call('editUpdate',edit).code,'FORBIDDEN');
 const expected=a.call('getBootstrapData').updateRevisions[u];
 assert.equal(b.call('withdrawUpdate',{Update_ID:u,expected}).code,'FORBIDDEN');
 assert.ok(a.call('withdrawUpdate',{Update_ID:u,expected}).ok);
 assert.equal(v.call('getBootstrapData').data.Update_Log.length,0);
 const version=h.call('adminOverview').version;
 assert.ok(h.call('adminWrite',{action:'restore',recordId:u,table:'Update_Log',version}).ok);
 assert.equal(v.call('getBootstrapData').data.Update_Log.length,1);
});
test('admin edit, transfer, archive, stale version guard and recovery',()=>{
 const h=harness();
 const write=(table,action,recordId,fields={},version=h.call('adminOverview').version)=>h.call('adminWrite',{table,action,recordId,fields,version,reason:'test'});
 const version=h.call('adminOverview').version;
 const p=write('Project_Master','save','P001',{Project_Name:'New',Active:true,Project_Status:'正常'});
 assert.ok(p.ok,p.error);
 assert.equal(write('Project_Master','save','P001',{},version).code,'VERSION_CONFLICT');
 const a=write('DRI_Master','save','',{DRI_Name:'One',Active:true}),b=write('DRI_Master','save','',{DRI_Name:'Two',Active:true});
 assert.ok(a.ok&&b.ok);
 const t=h.call('createTask',{Project_ID:'P001',Task_Name:'A',DRI:'One'}).taskId;
 assert.equal(write('DRI_Master','archive',a.recordId).code,'CONFLICT');
 assert.ok(write('DRI_Master','transfer',a.recordId,{target:b.recordId}).ok);
 assert.equal(h.call('getBootstrapData').data.Task_Master[0].DRI,'Two');
 assert.ok(write('DRI_Master','archive',a.recordId).ok);
 assert.ok(write('DRI_Master','restore',a.recordId).ok);
 assert.equal(write('Task_Master','move',t,{Project_ID:'P001',Parent_Task_ID:t}).code,'INVALID_INPUT');
 assert.ok(write('Task_Master','archive',t).ok);
 assert.ok(write('Task_Master','restore',t).ok);
});

test('permission bounds on sharing, reused resources, own links and read-only original access',()=>{
 const h=harness(),a=newUser(h,21),b=newUser(h,22),v=newUser(h,23,'P001','Viewer');
 const id=a.call('createTask',{Project_ID:'P001',Task_Name:'A'}).taskId;
 const obj={ownerType:'Task',ownerId:id,resource:{Resource_Name:'Demo',Link:'https://example.com/demo',Relation_Type:'Input'}};
 assert.ok(a.call('attachResource',obj).ok);
 const link=h.call('getBootstrapData').data.Task_Resource_Relation[0];
 assert.equal(b.call('attachResource',{...obj,resource:{...obj.resource,Parent_Folder_URL:'https://example.com/other'}}).code,'FORBIDDEN');
 const unlink={ownerType:'Task',relationId:link.Relation_ID};
 assert.equal(b.call('removeResourceLink',unlink).code,'FORBIDDEN');
 assert.ok(a.call('removeResourceLink',unlink).ok);
 assert.equal(v.call('getDrawerImage',{original:true}).code,'FORBIDDEN');
 assert.equal(a.call('notifyUpdateGroup',{toIds:[]}).code,'FORBIDDEN');
 assert.equal(a.call('getBootstrapData').data.Resource_Master.length,1);
});
test('admin category rename, merge and transfer are atomic with related tasks and updates',()=>{
 const h=harness();
 h.addSheet('Category_Master',511,[['Category_ID','Category_Name','Sort_Order','Active','Notes'],['A','Alpha',1,true,''],['B','Beta',2,true,'']]);
 h.seed('Project_Master',{Project_ID:'P002',Project_Name:'Second'});
 const write=(table,action,recordId,fields)=>h.call('adminWrite',{version:h.call('adminOverview').version,table,action,recordId,fields,reason:'check'});
 const task=h.call('createTask',{Project_ID:'P001',Task_Name:'demo',Category:'Alpha'}).taskId;
 const u=h.call('createUpdate',{Project_ID:'P001',Task_ID:task,Fact:'test',Publish_Status:'Published'}).updateId;
 const read=()=>h.call('getBootstrapData').data;
 assert.ok(write('Category_Master','save','A',{Category_Name:'ABC',Sort_Order:1,Active:true}).ok);
 assert.equal(read().Task_Master[0].Category,'ABC');
 assert.ok(write('Category_Master','merge','A',{target:'B'}).ok);
 assert.equal(read().Task_Master[0].Category,'Beta');
 assert.ok(write('Task_Master','move',task,{Project_ID:'P002'}).ok);
 assert.equal(read().Update_Log[0].Project_ID,'P002');
 const target=h.call('createTask',{Project_ID:'P002',Task_Name:'dest',Category:'Beta'}).taskId;
 assert.ok(write('Task_Master','merge',task,{target}).ok);
 assert.equal(read().Update_Log.find(r=>r.Update_ID===u).Task_ID,target);
});

test('static mail resolves scoped published references and masks missing targets',()=>{
  const {h,p}=staticFixture();
  h.seed('Update_Log',{Update_ID:'URef',Task_ID:'T1',Project_ID:'P001',Publish_Status:'Published',Update_Date:'2026-12-21',
    Fact:'CheckRef 〔TASK:T1〕 / 〔UPDATE:URef〕 / 〔TASK:Missing〕'});
  const preview=h.call('previewStaticMail',{...p,fullHistory:true});
  assert.match(preview.html,/CheckRef/);
  assert.match(preview.html,/2026-12-21 动态/);
  assert.match(preview.html,/【引用不可用】/);
  assert.doesNotMatch(preview.html,/〔TASK:|〔UPDATE:/);
});

test('member retries preserve the last change without exposing its receipt',()=>{
  const h=harness(),id=h.uuid();
  const p={name:'Alice',role:'Editor',email:'alice@example.com',project:'P001',digest:'b'.repeat(64)};
  const first=h.call('teamAdd',p,id);
  assert.ok(first.ok,first.error);
  const second=h.call('teamAdd',p,id);
  assert.ok(second.deduplicated);
  assert.deepEqual(second.members,first.members);
  assert.ok(!JSON.stringify(second).includes('lastWrite'));
  assert.equal(h.call('teamAdd',{...p,name:'Another'},id).code,'REQUEST_CONFLICT');
  const disable={id:first.members.find(m=>m.name==='Alice').id,expected:0},next=h.uuid();
  assert.ok(h.call('teamDisable',disable,next).ok);
  assert.ok(h.call('teamDisable',disable,next).deduplicated);
});

test('personal DRI selection compares the previously displayed name',()=>{
  const h=harness();
  h.seed('DRI_Master',{DRI_ID:'D1',DRI_Name:'Alice'});
  const id=h.uuid(),p={expected:'',value:'Alice'};
  assert.ok(h.call('setMyDri',p,id).ok);
  assert.ok(h.call('setMyDri',p,id).deduplicated);
  assert.equal(h.call('setMyDri',{expected:'',value:''}).code,'VERSION_CONFLICT');
  assert.ok(h.call('setMyDri',{expected:'Alice',value:''}).ok);
});

test('queue review returns field authors only for scoped records and never raw journal history',()=>{
  const h=harness(),a=newUser(h,1);
  h.seed('Project_Master',{Project_ID:'P002'});
  const other=h.call('createTask',{Project_ID:'P002',Task_Name:'Other'}).taskId;
  const id=h.call('createTask',{Project_ID:'P001',Task_Name:'Initial'}).taskId;
  for(const [task,project] of [[other,'P002'],[id,'P001']]){
    const data=h.call('getBootstrapData');
    const t=data.data.Task_Master.find(x=>x.Task_ID===task);
    assert.ok(h.call('updateTask',{Task_ID:task,Task_Name:'Changed',baseTask:{Task_Name:t.Task_Name,Project_ID:project}}).ok);
  }
  assert.deepEqual(a.call('getBootstrapData',{review:{task:other}}).fieldAuthors,{});
  const authors=a.call('getBootstrapData',{review:{task:id}}).fieldAuthors;
  assert.equal(authors.Task_Name.actor,'管理员');
  assert.deepEqual(Object.keys(authors.Task_Name).sort(),['actor','at']);
  assert.equal(a.call('getBootstrapData').fieldAuthors,undefined);
});

test('reminder receipts match the sender snapshot and replay only once',()=>{
  const h=harness(),b=newUser(h,1);
  h.seed('Task_Master',{Task_ID:'T1',Project_ID:'P001',Task_Name:'demo'});
  h.seed('Update_Log',{Update_ID:'U1',Task_ID:'T1',Project_ID:'P001',Publish_Status:'Published'});
  for(const Update_ID of [undefined,'U1']){
    const before=h.call('getBootstrapData').syncVersion;
    const p={Task_ID:'T1',Update_ID,remindIds:[b.id],remindNote:'demo'},id=h.uuid();
    const result=h.call('sendReminder',p,id,{delta:true});
    assert.equal(result.before,before);
    assert.equal(result.version,id);
    assert.deepEqual(result.sentReminder,h.call('getBootstrapData').activity.sent[0]);
    assert.ok(h.call('sendReminder',p,id,{delta:true}).deduplicated);
  }
  assert.equal(b.call('getBootstrapData').activity.events.length,2);
});

test('work inbox: per-person state, explicit read, idempotent reply, version conflict and privacy',()=>{
  const h=harness(),a=newUser(h,1),b=newUser(h,2),other=newUser(h,3),viewer=newUser(h,4,'P001','Viewer');
  h.seed('Task_Master',{Task_ID:'T1',Project_ID:'P001',Task_Name:'demo'});
  const get=x=>x.call('getBootstrapData').activity;
  const id=h.uuid();
  const result=h.call('sendReminder',{Task_ID:'T1',remindPurpose:'请处理',remindIds:[a.id,b.id,viewer.id]},id,{delta:true});
  assert.deepEqual(result.sentReminder,get(h).sent[0]);
  assert.ok(a.call('markActivity',{ids:[id],confirm:true}).ok);
  assert.equal(get(a).events.length,0);
  assert.ok(get(a).inbox[0].readAt);
  const p={Task_ID:'T1',eventId:id,status:'接受',expected:''};
  assert.equal(other.call('respondReminder',p).code,'FORBIDDEN');
  assert.equal(h.call('respondReminder',p).code,'FORBIDDEN');
  assert.equal(a.call('respondReminder',{...p,Task_ID:'wrong'}).code,'FORBIDDEN');
  const req=h.uuid();
  const before=h.batches.length;
  const r=a.call('respondReminder',p,req);
  assert.ok(r.ok,r.error);
  assert.ok(a.call('respondReminder',p,req).deduplicated);
  assert.equal(h.batches.length,before+1);
  assert.equal(a.call('respondReminder',{...p,status:'完成',text:'done'}).code,'VERSION_CONFLICT');
  const version=h.uuid();
  assert.ok(a.call('respondReminder',{...p,status:'反馈阻塞',expected:req,text:'waiting'},version).ok);
  const finish={...p,status:'完成',text:'ready',expected:version};
  assert.ok(a.call('respondReminder',finish).ok);
  assert.equal(a.call('respondReminder',finish).code,'VERSION_CONFLICT');
  assert.equal(get(h).sent[0].receipts.find(x=>x.name==='User1').responses.length,3);
  assert.equal(get(b).inbox[0].responses.length,0);
  assert.equal(get(other).inbox.length,0);
  assert.ok(viewer.call('respondReminder',{...p,status:'完成',text:'confirmed'}).ok);
  assert.equal(get(viewer).events.length,0);
  assert.equal(get(viewer).inbox[0].responses[0].closed,true);
  assert.equal(h.rows('Update_Log').length,1); // header only
  assert.equal(h.mail.length,0);
});
test('work inbox: purpose validation, publication, private note and archive checks',()=>{
  const h=harness(),a=newUser(h,1),viewer=newUser(h,2,'P001','Viewer');
  h.seed('Task_Master',{Task_ID:'T1',Project_ID:'P001',Task_Name:'demo'});
  const send=purpose=>{
    const id=h.uuid();
    const res=h.call('createUpdate',{Project_ID:'P001',Task_ID:'T1',Fact:'body',Publish_Status:'Published',remindIds:[a.id],remindPurpose:purpose,remindNote:'private'},id);
    assert.ok(res.ok,res.error);
    return {eventId:id,Task_ID:'T1',Update_ID:res.updateId,expected:''};
  };
  const ack=send('知会');
  assert.equal(a.call('respondReminder',{...ack,status:'接受'}).code,'FORBIDDEN');
  assert.equal(a.call('getBootstrapData').activity.inbox.length,0);
  const p=send('请确认'),req=h.uuid();
  assert.equal(a.call('respondReminder',{...p,status:'完成',text:'x'}).code,'INVALID_INPUT');
  assert.ok(a.call('respondReminder',{...p,status:'补充说明',text:'please clarify'},req).ok);
  assert.ok(a.call('respondReminder',{...p,status:'不同意',text:'no',expected:req}).ok);
  assert.ok(!JSON.stringify(viewer.call('getBootstrapData').activity).includes('private'));
  const feedback=send('请反馈');
  assert.equal(a.call('respondReminder',{...feedback,status:'已反馈',text:' '}).code,'INVALID_INPUT');
  assert.ok(a.call('respondReminder',{...feedback,status:'已反馈',text:'ok'}).ok);
  const hidden=send('请确认');
  const edit=h.call('withdrawUpdate',{Update_ID:hidden.Update_ID,expected:h.call('getBootstrapData').updateRevisions[hidden.Update_ID]});
  assert.ok(edit.ok,edit.error);
  assert.equal(a.call('respondReminder',{...hidden,status:'确认'}).code,'FORBIDDEN');
});

test('proposal ownership, discussion, atomic decision, replay and withdrawal',()=>{
 const h=harness(),a=newUser(h,1),b=newUser(h,2),v=newUser(h,3,'P001','Viewer');
 h.seed('Task_Master',{Task_ID:'T1',Project_ID:'P001',Task_Name:'demo',Category:'项目记录'});
 const list=u=>u.call('getBootstrapData').activity.guide.proposals;
 const send=(u,p,id=h.uuid())=>u.call('proposal',{Task_ID:'T1',Project_ID:'P001',...p},id);
 const init={op:'open',owner:b.id,question:'Q',options:'A\nB',reason:'internal'};
 assert.equal(send(v,init).ok,false);
 assert.equal(send(a,{...init,owner:v.id}).ok,false);
 const result=send(a,init);assert.ok(result.ok,result.error);
 const cardId=result.cardId;
 assert.equal(list(v).length,0);
 const first=list(b)[0];
 const choice={op:'decide',cardId,expected:first.version,choice:'B',explanation:'ok',follow:'review',dri:'QA'};
 assert.equal(send(a,choice).code,'FORBIDDEN');
 assert.ok(send(a,{op:'comment',cardId,expected:first.version,message:'why'}).ok);
 assert.equal(send(b,choice).code,'VERSION_CONFLICT');
 const updated=list(b)[0]; assert.equal(updated.messages[0].text,'why');
 choice.expected=updated.version;
 assert.equal(send(b,{...choice,choice:'Z'}).ok,false);
 const id=h.uuid(),done=send(b,choice,id);assert.ok(done.ok,done.error);
 assert.ok(send(b,choice,id).deduplicated);
 assert.equal(send(b,choice).ok,false);
 assert.equal(h.rows('Update_Log').length,2);
 assert.equal(h.rows('Task_Master').length,3);
 assert.equal(list(a)[0].update,done.updateId);
 assert.equal(list(a)[0].state,'decided');
 assert.ok(!JSON.stringify(v.call('getBootstrapData').activity).includes('internal'));
 assert.ok(h.call('withdrawUpdate',{Update_ID:done.updateId,expected:h.call('getBootstrapData').updateRevisions[done.updateId]}).ok);
 assert.equal(list(a)[0].state,'inactive');
 const second=send(a,init);
 assert.ok(send(a,{op:'cancel',cardId:second.cardId,expected:second.cardId}).ok);
 assert.equal(list(a)[0].state,'cancelled');
});

test('project dossiers: scope, administrator, conflicting versions, audit and replay',()=>{
 const h=harness();
 h.seed('Project_Master',{Project_ID:'P002',Project_Code:'Other'});
 const v=newUser(h,1,'P001','Viewer'), e=newUser(h,2,'P001','Editor');
 const list=u=>u.call('getBootstrapData').activity.guide.dossiers;
 const p={Project_ID:'P001',expected:'',baseline:'A'};
 const id=h.uuid();
 for(const user of [e,v])assert.equal(user.call('saveDossier',p).code,'FORBIDDEN');
 const first=h.call('saveDossier',p,id);
 assert.ok(first.ok,first.error);
 assert.equal(h.call('saveDossier',p,id).deduplicated,true);
 assert.equal(h.call('saveDossier',p).code,'VERSION_CONFLICT');
 assert.ok(h.call('saveDossier',{...p,expected:id,baseline:'B'}).ok);
 assert.ok(h.call('saveDossier',{...p,Project_ID:'P002',baseline:'secret'}).ok);
 assert.ok(h.call('saveDossier',{global:true,expected:'',standard:'common'}).ok);
 assert.equal(list(h).find(r=>r.project==='P001').history[0].data.baseline,'A');
 for(const user of [v,e]){
   const rows=list(user);
   assert.equal(rows.length,2);
   assert.equal(rows.find(r=>!r.project).data.standard,'common');
   assert.equal(rows.find(r=>r.project==='P001').data.baseline,'B');
   assert.ok(!JSON.stringify(rows).includes('secret'));
   assert.ok(rows.every(r=>!r.history));
 }
});

test('conversation mail: immutable originals, scoped replies, MIME threading, no blind retries',()=>{
 const {h,p}=staticFixture(),out=[],messages=[];
 const mock=(id,sent,refs='')=>({id,threadId:'th1',internalDate:Date.now(),labelIds:[sent?'SENT':'INBOX'],payload:{
  mimeType:'text/html',body:{data:Buffer.from('frozen '+id).toString('base64url'),size:10},
  headers:Object.entries({From:sent?'owner@test.org':'demo@example.com',To:sent?'demo@example.com':'owner@test.org',
    Subject:sent?'Status':'Re: Status','Message-ID':'<'+id+'@test.org>',References:refs}).map(([name,value])=>({name,value}))}});
 h.context.pmGmail_=(path,data)=>{
  if(path==='profile')return {emailAddress:'owner@test.org'};
  if(path==='messages/send'){
   out.push(data);
   const sent=mock('out'+out.length,true);
   messages.push(sent);
   return sent;
  }
  if(path.startsWith('threads/th1?'))return {messages};
  if(path.startsWith('messages?'))return {messages:messages.filter(m=>m.labelIds.includes('SENT'))};
  if(path.startsWith('messages/'))return messages.find(m=>path.startsWith('messages/'+m.id+'?'));
  throw Error(path);
 };
 h.context.checkConversationAuthorization();
 const send={...p,subject:'Status',trackConversation:true};
 const id=h.uuid();
 const first=h.call('sendConversation',send,id);
 assert.equal(first.notificationStatus,'sent',JSON.stringify(first));
 assert.equal(h.call('sendConversation',send,id).deduplicated,true);
 assert.equal(out.length,1);
 const read=x=>h.call('mailConversation',{updateId:'U2',thread:'th1',...x});
 assert.equal(read({op:'list'}).records.length,1);
 assert.equal(read({thread:'unknown'}).code,'FORBIDDEN');
 const detail=read({messageId:'out1'});assert.equal(detail.html,'frozen out1',JSON.stringify(detail));
 messages.push(mock('hidden',false,'<other@test.org>'),mock('reply',false,'<out1@test.org>'));
 assert.equal(read({}).items.length,2);
 assert.equal(read({messageId:'hidden'}).code,'FORBIDDEN');
 const note={...send,thread:'th1',parent:'reply',latest:'reply',updateId:'U2',noteOnly:true,message:'<follow>',confirmRecipients:['demo@example.com','']};
 assert.equal(h.call('sendConversation',{...note,latest:'out1'}).code,'VERSION_CONFLICT');
 assert.equal(h.call('sendConversation',{...note,confirmRecipients:[]}).code,'VERSION_CONFLICT');
 const quoted={...note,parent:'out1',noteOnly:false,quotedMail:'Previous <img> & report'};
 const previous=h.call('previewStaticMail',quoted);
 assert.match(previous.html,/Previous &lt;img&gt; &amp; report/);
 assert.ok(previous.html.indexOf('PriorFact')<previous.html.indexOf('Previous &lt;img&gt;'));
 assert.equal(h.call('previewStaticMail',{...quoted,parent:'reply'}).code,'FORBIDDEN');
 assert.equal(h.call('sendConversation',{...quoted,quotedMail:'x'.repeat(10001)}).ok,false);
 const preview=h.call('previewStaticMail',note);
 assert.match(preview.html,/&lt;follow&gt;/);
 assert.doesNotMatch(preview.html,/CurrentFact|PriorFact/);
 const result=h.call('sendConversation',note);
 assert.equal(result.notificationStatus,'sent',JSON.stringify(result));
 assert.equal(out[1].threadId,'th1');
 const raw=Buffer.from(out[1].raw,'base64url').toString();
 assert.match(raw,/In-Reply-To: <reply@test.org>/);
 assert.match(raw,/References: <out1@test.org>/);
 assert.ok(raw.includes(Buffer.from(preview.html).toString('base64').slice(0,60)));
 assert.equal(read({op:'list'}).records.length,2);
 const other=newUser(h,2,'P001','Editor',['mail']);
 assert.equal(other.call('mailConversation',{op:'list',updateId:'U1'}).records.length,0);
 assert.equal(other.call('mailConversation',{op:'search',updateId:'U1'}).code,'FORBIDDEN');
 const legacy=mock('historical',true);
 legacy.internalDate=Date.parse(first.notificationReceipts[0].sentAt);
 messages.push(legacy);
 const found=h.call('mailConversation',{op:'search',updateId:'U1'});
 assert.equal(found.items[0].id,'historical');
 assert.equal(h.call('linkConversation',{updateId:'U1',candidate:'fake',confirmLink:true}).ok,false);
 assert.ok(h.call('linkConversation',{updateId:'U1',candidate:'historical',confirmLink:true}).ok);
 const viewer=newUser(h,3,'P001','Viewer');
 assert.equal(viewer.call('mailConversation',{updateId:'U2',op:'list'}).code,'FORBIDDEN');
});

test('Gmail authorization distinguishes service, scope and policy errors without exposing response data',()=>{
 const h=harness();
 h.context.ScriptApp.getOAuthToken=()=> 'fake';
 for(const reason of ['SERVICE_DISABLED','ACCESS_TOKEN_SCOPE_INSUFFICIENT','domainPolicy']){
   h.context.UrlFetchApp={fetch:()=>({getResponseCode:()=>403,getContentText:()=>JSON.stringify({error:{message:'sensitive',details:[{reason}]}})})};
   assert.throws(()=>h.context.checkConversationAuthorization(),e=>e.message.includes(reason)&&!e.message.includes('sensitive'));
   assert.notEqual(h.config.PM_MAIL_READY,'1');
 }
});
