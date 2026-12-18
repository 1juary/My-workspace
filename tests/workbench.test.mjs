
import assert from 'node:assert/strict';
import test from 'node:test';
import { mockSnapshot, applyMockWrite } from '../src/mock.js';
import { dataModel, riskRows, reportSnapshot, timelineEvents, driLoads } from '../src/model.js';
import { shareUrl, parseReport } from '../src/share.js';
import { createMarkdown, createWorkbook } from '../src/export.js';
import { calendarEvents } from '../src/views/timelineView.js';
import { bossShareSnapshot } from '../src/views/bossView.js';
import { recordTiming } from '../src/views/recordsView.js';
import { driveImage } from '../src/attachments.js';

test('records distinguish due today, ordinary overdue and overdue with a week of inactivity', () => {
  const day = '2026-12-13';
  const late = { Status: 'In Progress', Due_Date: '2026-12-12' };
  for (const [date, label] of [[day, '今日'], ['2026-12-12', '昨日'], ['2026-12-07', '6天前'], [undefined, '暂无动态']]) {
    const timing = recordTiming(late, date, day);
    assert.equal(timing.label, '逾期');
    assert.equal(timing.tone, 'overdue');
    assert.equal(timing.age.label, label);
  }
  const stale = '2026-12-06';
  assert.deepEqual(recordTiming(late, stale, day), {
    age: { label: '7天未更', tone: 'stale' }, label: '逾期', tone: 'overdue-stale'
  });
  const today = recordTiming({ ...late, Due_Date: day }, stale, day);
  assert.equal(today.tone, 'today');
  assert.equal(today.label, '今日');
  for (const Due_Date of ['', '2026-12-14']) {
    const normal = recordTiming({ ...late, Due_Date }, stale, day);
    assert.equal(normal.label, '');
    assert.equal(normal.tone, 'normal');
    assert.equal(normal.age.label, '7天未更');
  }
});

test('blocked tasks keep the overdue label and age without another highlighted date', () => {
  const task = { Status: 'Blocked', Due_Date: '2026-12-10' };
  const timing = recordTiming(task, '2026-12-04', '2026-12-13');
  assert.equal(timing.label, '逾期');
  assert.equal(timing.tone, 'normal');
  assert.equal(timing.age.label, '9天未更');
});

test('closed records show neutral history, even when overdue or due today', () => {
  for (const Status of ['Done', 'Cancelled']) {
    for (const Due_Date of ['2026-12-01', '2026-12-13']) {
      const task = { Status, Due_Date };
      const timing = recordTiming(task, '2026-11-30', '2026-12-13');
      assert.equal(timing.tone, 'closed');
      assert.equal(timing.label, '');
      assert.equal(timing.age.label, '13天前');
      assert.notEqual(timing.age.tone, 'stale');
      assert.equal(recordTiming(task, undefined, '2026-12-13').age.label, '暂无动态');
    }
  }
});

test('dashboard and share snapshot include published prose only and scoped project counts', () => {
  const snapshot = mockSnapshot();
  const model = dataModel(snapshot.data, 'MOCK-P01');
  const report = reportSnapshot(model, '2026-12-06');
  assert.equal(report.projects.length, 1);
  assert.equal(report.metrics[1], 1);
  assert.equal(report.updates[0][3], '完成样机检查项初审');
  const url = new URL(shareUrl(report, 'https://example.com/repo/index.html#boss'));
  assert.equal(url.pathname, '/repo/report.html');
  assert.deepEqual(parseReport(url.hash), report);
  assert.doesNotMatch(JSON.stringify(report), /供应商待确认|Image_URL|Task_ID|DRI_ID/);
  assert.throws(() => parseReport('#v1.Zm9v'));
  assert.throws(() => shareUrl({ ...report, updates: [['x'.repeat(17000)]] }, url));
});

test('BOSS attention requires an explicit flag and a published update', () => {
  const snapshot = mockSnapshot();
  snapshot.data.Update_Log = [
    ['Risk', false, 'Published', 'Unflagged risk'],
    ['Blocker', '', 'Published', 'Unflagged blocker'],
    ['Progress', true, 'Published', 'Flagged progress'],
    ['Risk', 'TRUE', 'Published', 'Flagged risk'],
    ['Progress', true, 'Draft', 'Flagged draft']
  ].map(([Update_Type, Boss_Attention, Publish_Status, Fact], index) => ({
    Update_ID: 'u' + index, Project_ID: 'MOCK-P01', Update_Date: '2026-12-06',
    Update_Type, Boss_Attention, Publish_Status, Fact
  }));
  const report = reportSnapshot(dataModel(snapshot.data, 'MOCK-P01'), '2026-12-06');
  assert.deepEqual(report.risks.map(row => row[3]), ['Flagged progress', 'Flagged risk']);
  assert.equal(report.updates.length, 4);
});

test('watched tasks retain only the latest published summary across shares and exports', () => {
  const { data } = mockSnapshot();
  data.Task_Master[0].Boss_Attention = true;
  data.Task_Master[1].Boss_Attention = 'TRUE';
  data.Task_Master[2].Boss_Attention = 'FALSE';
  data.Update_Log.push({ ...data.Update_Log[1], Publish_Status: 'Draft', Update_Date: '2099-01-01', Fact: 'private' });
  const model = dataModel(data);
  const report = reportSnapshot(model);
  assert.deepEqual(report.watched.map(row => row[7]), ['', '完成样机检查项初审']);
  assert.equal(report.risks.length, 1);
  const brief = bossShareSnapshot(model, report);
  const url = new URL(shareUrl(brief, 'https://example.com/'));
  assert.deepEqual(parseReport(url.hash), brief);
  assert.doesNotMatch(JSON.stringify(brief), /private|供应商待确认|MOCK-T/);
  assert.match(createMarkdown(report), /核对工装到货时间/);
  const book = createWorkbook({ utils: { book_new: () => [], aoa_to_sheet: rows => rows,
    book_append_sheet: (book, sheet) => book.push(sheet) } }, report);
  assert.deepEqual(book[4].slice(1), report.watched);
  data.Task_Master[0].Boss_Attention = false;
  const scoped = reportSnapshot(dataModel(data, 'MOCK-P01'));
  assert.equal(scoped.watched.length, 0);
  assert.equal(scoped.risks.length, 1);
});

test('risk flow uses latest project-level transition and links task signals', () => {
  const snapshot = mockSnapshot();
  for (const [Update_ID, Update_Date, Status_After_Update] of [
    ['p1', '2026-12-01', 'Blocked'], ['p2', '2026-12-02', 'Done']
  ]) snapshot.data.Update_Log.push({ Update_ID, Update_Date, Project_ID: 'MOCK-P02', Task_ID: '',
    Update_Type: 'Risk', Fact: '通用风险', Status_After_Update, Publish_Status: 'Draft' });
  const rows = riskRows(dataModel(snapshot.data, 'MOCK-P02'));
  assert.equal(rows.length, 2);
  assert.equal(rows.find(row => !row.task).status, 'Done');
  assert.equal(rows.find(row => row.task).type, 'Blocker');
});

test('timeline distinguishes done, overdue and milestone and adapts for Calendar', () => {
  const snapshot = mockSnapshot();
  for (const task of snapshot.data.Task_Master) task.Due_Date = '2026-12-01';
  const model = dataModel(snapshot.data);
  const events = timelineEvents(model, '2026-12-06');
  assert.equal(events.find(event => event.task.Task_ID === 'MOCK-T03').overdue, false);
  assert.equal(events.find(event => event.task.Task_ID === 'MOCK-T01').kind, '里程碑');
  assert.equal(events.find(event => event.task.Task_ID === 'MOCK-T02').overdue, true);
  assert.deepEqual(calendarEvents(events)[0].start, { date: '2026-12-01' });
  assert.equal(driLoads(model).find(row => row.DRI_Name === '验证小组').counts.Done, 1);
});

test('mock update appends history, updates task state and keeps the parent directory on its report', () => {
  const snapshot = mockSnapshot();
  applyMockWrite(snapshot, 'createUpdate', { Task_ID: 'MOCK-T02', Project_ID: 'MOCK-P02',
    Fact: '已完成', Status_After_Update: 'Done', Publish_Status: 'Published',
    attachedResource: { Resource_Name: '报告', Resource_Type: 'Document', Link: 'https://example.com/report',
      Parent_Folder_URL: 'https://example.com/folder', Relation_Type: 'Evidence' } });
  const task = snapshot.data.Task_Master[1];
  assert.equal(task.Record_Version, 2);
  assert.equal(task.Progress, 1);
  assert.equal(snapshot.data.Update_Log.length, 3);
  const updateId = snapshot.data.Update_Log.at(-1).Update_ID;
  const resources = dataModel(snapshot.data, 'MOCK-P02').related('Update', updateId);
  assert.deepEqual(resources.map(row => row.Resource_Type), ['Document']);
  assert.equal(resources[0].Parent_Folder_URL, 'https://example.com/folder');
});

test('Markdown and Excel render the same whitelisted cells', () => {
  const report = reportSnapshot(dataModel(mockSnapshot().data), '2026-12-06');
  report.risks[0][3] = '风险 | 已公开\n第二行';
  const md = createMarkdown(report);
  assert.ok(md.includes('风险 \\| 已公开 第二行'));
  assert.doesNotMatch(md, /供应商待确认到货时间/);
  const xlsx = { utils: { book_new: () => [], aoa_to_sheet: rows => ({ rows }),
    book_append_sheet: (book, sheet, name) => book.push([name, sheet.rows]) } };
  const book = createWorkbook(xlsx, report);
  assert.equal(book.length, 4);
  assert.equal(book[2][1][1][3], report.risks[0][3]);
});

test('screenshot previews reject script URLs and translate Drive file links', () => {
  assert.equal(driveImage('javascript:alert(1)'), '');
  assert.equal(driveImage('https://drive.google.com/file/d/mock_id/view'), 'https://drive.google.com/thumbnail?id=mock_id&sz=w420');
});

