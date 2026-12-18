
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { TABLE_NAMES } from '../src/schema.js';

const fixture = { schemaVersion: '1.2', ok: true, taskRevisions: {}, data: Object.fromEntries(TABLE_NAMES.map(name => [name, []])) };
let offline = false;
const writes = [];
const viewerData = structuredClone(fixture.data);
viewerData.Project_Master.push({ Project_ID: 'P001', Project_Code: 'Demo' });
viewerData.Task_Master.push({ Project_ID: 'P001', Task_ID: 'T001', Task_Name: 'Viewer test task', Status: 'In Progress' });
viewerData.Update_Log.push({ Project_ID: 'P001', Task_ID: 'T001', Update_ID: 'U001', Publish_Status: 'Published', Fact: 'Published test update' });
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/stub' && req.method === 'POST') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const request = JSON.parse(raw);
    assert.equal(req.headers['content-type'], 'text/plain;charset=utf-8');
    res.setHeader('Content-Type', 'application/json');
    if (request.action.startsWith('viewer')) {
      assert.equal(request.token, undefined);
      const replies = {
        viewerConfig: { clientId: 'demo', origin: url },
        viewerLogin: { session: 'browser-test', email: 'viewer@example.test' },
        viewerRead: { data: viewerData },
        viewerLogout: {}
      };
      res.end(JSON.stringify({ ok: true, ...replies[request.action] }));
    } else if (request.action === 'getBootstrapData') {
      res.end(JSON.stringify(offline ? { ok: false, code: 'BUSY', error: '模拟离线' } : fixture));
    } else {
      writes.push(request);
      if (!offline) fixture.data.Project_Master.push({ Project_ID: request.client_request_id,
        Project_Code: request.payload.Project_Code, Project_Name: request.payload.Project_Name });
      res.end(JSON.stringify(offline ? { ok: false, code: 'BUSY', error: '模拟离线' } : { ok: true }));
    }
    return;
  }
  if (pathname === '/viewer-config.json') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ url: 'https://script.google.com/macros/s/MockDeployment/exec' }));
    return;
  }
  if (pathname === '/mock-google.js') {
    res.setHeader('Content-Type', 'text/javascript');
    res.end("window.google = {accounts: {oauth2: {initCodeClient: options => ({requestCode: () => options.callback({code: 'test-code'})})}}};");
    return;
  }
  const file = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (!/^((?:index|viewer)\.html|(?:src(?:\/views)?|styles)\/[\w.-]+)$/.test(file)) { res.writeHead(404).end(); return; }
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
  try {
    let content = await readFile(new URL('../' + file, import.meta.url), 'utf8');
    if (file === 'styles/base.css') content = content.replace(/^@import[^;\n]*[^\n]*\n/, '');
    res.writeHead(200, { 'Content-Type': types[extname(file)] + '; charset=utf-8' }).end(content);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + server.address().port;
const profile = await mkdtemp(join(tmpdir(), 'pm-workbench-browser-'));
const browser = spawn(process.argv[2] || process.env.BROWSER_PATH || 'chrome', [
  '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
], { stdio: 'ignore', windowsHide: true });
let browserError;
browser.on('error', error => { browserError = error; });
let socket;
const errors = [];
try {
  let port;
  for (let index = 0; index < 100 && !port; index++) {
    if (browserError) throw browserError;
    if ((await readdir(profile)).includes('DevToolsActivePort')) {
      [port] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
    } else await sleep(100);
  }
  assert.ok(port, 'Chromium did not expose DevTools');
  const pages = await fetch('http://127.0.0.1:' + port + '/json/list', {
    signal: AbortSignal.timeout(5000)
  }).then(result => result.json());
  socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const pending = new Map();
  let sequence = 0;
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown' || message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params);
    }
  });
  function cdp(method, params = {}) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function page(expression) {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  async function until(expression) {
    for (let index = 0; index < 160; index++) {
      if (await page(expression)) return;
      await sleep(100);
    }
    throw new Error('Timed out waiting for ' + expression);
  }
  async function form(entries, submit) {
    await page('Object.entries(' + JSON.stringify(entries) + ').forEach(([id, value]) => document.getElementById(id).value = value); ' + submit);
  }
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
    const append = document.head ? document.head.append : Element.prototype.append;
    Element.prototype.append = function (...nodes) {
      for (const node of nodes) {
        if (node?.src === 'https://accounts.google.com/gsi/client') node.src = '/mock-google.js';
      }
      return append.apply(this, nodes);
    };
    const actualFetch = window.fetch.bind(window);
    window.fetch = (target, options) => actualFetch(
      String(target).startsWith('https://script.google.com/') ? '/stub' : target, options
    );
  ` });
  await cdp('Page.navigate', { url });
  await until('document.getElementById("mode")?.textContent.includes("本地演示")');
  await page('document.getElementById("open-project").click()');
  await form({ 'project-code': 'DEMO4', 'project-name': '新增演示项目' }, 'document.getElementById("project-form").requestSubmit()');
  await until('document.getElementById("projects").textContent.includes("DEMO4")');
  assert.equal(writes.length, 0);
  await page('document.getElementById("open-settings").click()');
  await form({ 'spreadsheet-id': 'https://example.com/spreadsheets/d/MockSheet123/edit', 'drive-root-id': 'MockFolder123' },
    'document.getElementById("settings-form").requestSubmit()');
  await until('document.getElementById("settings-error").textContent.includes("Google Sheets")');
  await form({ 'spreadsheet-id': 'https://docs.google.com/spreadsheets/d/MockSheet123/edit?gid=123', 'drive-root-id': 'https://drive.google.com/drive/folders/MockFolder123' },
    'document.getElementById("settings-form").requestSubmit()');
  await form({ 'gas-url': 'https://script.google.com/macros/s/MockDeployment/exec', 'api-token': 'fixture-only' },
    'document.getElementById("settings-form").requestSubmit()');
  await until('document.getElementById("mode").textContent === "已同步"');
  assert.ok(await page('document.getElementById("sync-state").textContent.includes("已连接 GAS")'));
  assert.equal(await page('document.getElementById("projects").textContent.includes("DEMO4")'), false);

  offline = true;
  await page('document.getElementById("open-project").click()');
  await form({ 'project-code': 'OFFLINE', 'project-name': '离线项目' }, 'document.getElementById("project-form").requestSubmit()');
  await until('document.getElementById("queue-items").textContent.includes("模拟离线")');
  assert.match(await page('document.getElementById("mode").textContent'), /提交失败.*待提交/);
  const first = writes[0];
  assert.equal(first.spreadsheetId, 'MockSheet123');
  assert.equal(first.driveRootId, 'MockFolder123');
  await cdp('Page.reload');
  await until('document.getElementById("queue-items")?.textContent.includes("OFFLINE")');
  await until('document.getElementById("snapshot-info").textContent.includes("数据更新时间")');
  offline = false;
  await until('document.getElementById("projects").textContent.includes("OFFLINE")');
  assert.equal(writes.at(-1).client_request_id, first.client_request_id);
  assert.equal(await page('document.getElementById("queue-items").children.length'), 0);
  await until('document.getElementById("mode").textContent === "已同步"');

  const projectId = fixture.data.Project_Master[0].Project_ID;
  const tasks = fixture.data.Task_Master;
  for (const [id, name] of [['short', 'BOM'], ['long', 'Cascade_V01_'.repeat(18)]]) {
    fixture.data.Resource_Master.push({ Resource_ID: id, Resource_Name: name,
      Scope: 'Global', Link: 'https://example.com/' + id });
    fixture.data.Task_Resource_Relation.push({ Relation_ID: id, Task_ID: 'T1', Resource_ID: id, Relation_Type: 'Output' });
  }
  for (let index = 0; index < 36; index++) {
    tasks.push({ Task_ID: `T${index}`, Project_ID: projectId, Sort_Order: index,
      Task_Name: index % 2 ? `长任务 ${index} · ${'多机联调与物料验证'.repeat(8)}` : `短任务 ${index}`,
      Status: index % 3 === 0 ? 'Done' : 'In Progress', Task_Type: 'Action', Progress: 50,
      Due_Date: '2025-12-31' });
  }
  await page('document.getElementById("refresh").click(); location.hash = "records"');
  await until('document.querySelectorAll("[data-record-task]").length === 36');
  await page(`
    window.recordRow = id => document.querySelector('[data-record-task="' + id + '"]');
    window.recordsTable = () => document.querySelector('.records-table');
    window.recordGeometry = id => {
      const row = recordRow(id).getBoundingClientRect();
      return { x: row.left, y: row.top, height: row.height,
        header: recordsTable().querySelector('thead').getBoundingClientRect().top };
    };
  `);
  for (const width of [1840, 1180]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await page('window.scrollTo(0, 0)');
    const geometry = await page('[recordGeometry("T0"), recordGeometry("T1")]');
    await page('recordRow("T1").querySelector("button").click()');
    await until('document.querySelector(".records-drawer[open]")');
    assert.equal(await page(`
      (() => {
        const panel = document.querySelector('.drawer-task-resources');
        const rows = [...panel.querySelectorAll('li')];
        const rect = (row, selector) => row.querySelector(selector).getBoundingClientRect();
        const aligned = () => rows.every(row =>
          rect(row, 'button:first-child').top === rect(row, 'button:last-child').top &&
          rect(row, 'button:last-child').right === rect(rows[0], 'button:last-child').right &&
          row.scrollWidth <= row.clientWidth + 1);
        const wide = aligned() && rect(rows[1], 'a').height > rect(rows[0], 'a').height;
        panel.style.width = '18rem';
        const narrow = aligned() && rect(rows[1], '.actions').top >= rect(rows[1], 'a').bottom;
        panel.style.removeProperty('width');
        return wide && narrow;
      })()
    `), true, `resource title wrapping and stable actions at ${width}px`);
    assert.deepEqual(await page(`[...document.querySelectorAll('.drawer-task-actions button')].map(button => button.textContent)`),
      ['追加动态', '编辑任务', '挂接报告', '编辑任务图片']);
    assert.equal(await page('document.querySelector(".drawer-task-more").open'), false);
    await page('document.querySelector(".drawer-task-more summary").click()');
    assert.equal(await page('document.querySelector(".drawer-task-more[open] dd:last-child").textContent'), 'T1');
    assert.equal(await page(`
      (() => {
        const { cells } = recordRow('T1');
        const title = cells[1].querySelector('button');
        const status = cells[5].querySelector('select');
        const date = cells[7].querySelector('time');
        const available = cell => cell.clientWidth - parseFloat(getComputedStyle(cell).paddingLeft) -
          parseFloat(getComputedStyle(cell).paddingRight);
        return title.scrollWidth > title.clientWidth && title.title === title.textContent &&
          status.selectedOptions[0].text === '进行中' && status.getBoundingClientRect().width < available(cells[5]) &&
          date.textContent === '2025-12-31' && date.getBoundingClientRect().width <= available(cells[7]) &&
          cells[7].textContent.includes('逾期');
      })()
    `), true, `readable task, status and date at ${width}px`);
    assert.deepEqual(await page('[recordGeometry("T0"), recordGeometry("T1")]'), geometry, `open at ${width}px`);
    await page(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))`);
    assert.equal(await page('recordRow("T2").classList.contains("record-selected")'), true);
    assert.deepEqual(await page('[recordGeometry("T0"), recordGeometry("T1")]'), geometry, `switch at ${width}px`);
    await page('document.querySelector(".records-drawer[open] .dialog-heading button").click()');
    await until('!document.body.classList.contains("records-split-open")');
    assert.deepEqual(await page('[recordGeometry("T0"), recordGeometry("T1")]'), geometry, `close at ${width}px`);
  }
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1180, height: 800, deviceScaleFactor: 1, mobile: false });
  const longRowHeight = await page('recordGeometry("T15").height');
  await page(`
    window.scrollTo(0, window.scrollY + recordGeometry('T15').y - document.querySelector('.toolbar').offsetHeight + 5);
    recordRow('T15').querySelector('button').click();
    recordsTable().scrollLeft = 70;
  `);
  const anchorTop = await page('recordGeometry("T15").y');
  const tableLeft = await page('recordsTable().scrollLeft');
  assert.ok(tableLeft > 0);
  tasks.unshift({ ...tasks[0], Task_ID: 'T-new', Task_Name: '同步新增任务', Sort_Order: -1 });
  await page('document.getElementById("refresh").click()');
  await until('recordRow("T-new")');
  assert.ok(Math.abs(await page('recordGeometry("T15").y') - anchorTop) <= 1);
  assert.equal(await page('recordGeometry("T15").height'), longRowHeight);
  assert.equal(await page('recordsTable().scrollLeft'), tableLeft);
  assert.equal(await page('recordRow("T15").classList.contains("record-selected")'), true);
  await page('document.querySelector(".records-drawer[open] .dialog-heading button").click()');
  await until('!document.body.classList.contains("records-split-open")');
  assert.ok(Math.abs(await page('recordGeometry("T15").y') - anchorTop) <= 1);
  await page('recordRow("T15").querySelector("button").click(); recordsTable().scrollLeft = ' + tableLeft);
  await page(`
    const search = document.querySelector('.records-task-search input');
    search.value = '长任务';
    search.dispatchEvent(new Event('input', { bubbles: true }));
  `);
  assert.equal(await page('document.querySelectorAll("[data-record-task]").length'), 18);
  assert.equal(await page('recordGeometry("T15").height'), longRowHeight);
  assert.equal(await page('recordsTable().scrollLeft'), tableLeft);
  await page('recordsTable().querySelector("thead button").click(); recordsTable().querySelector("thead button").click()');
  assert.equal(await page('recordsTable().querySelector("tbody tr").dataset.recordTask'), 'T35');
  assert.equal(await page('recordGeometry("T15").height'), longRowHeight);
  assert.equal(await page('recordsTable().scrollLeft'), tableLeft);
  assert.equal(await page('recordRow("T15").classList.contains("record-selected")'), true);
  await page('document.querySelector(".records-drawer[open] .dialog-heading button").click(); location.hash = ""');
  await until('!document.body.classList.contains("records-split-open") && !document.getElementById("overview").hidden');

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await page('document.documentElement.scrollWidth === window.innerWidth'), true);
  await page('document.getElementById("open-settings").click(); document.getElementById("use-mock").click()');
  await until('document.getElementById("mode").textContent.includes("本地演示")');
  assert.equal(await page('document.getElementById("projects").textContent.includes("OFFLINE")'), false);
  await cdp('Page.navigate', { url: url + '/viewer.html' });
  await until('document.querySelector("#viewer-sign-in")?.disabled === false');
  await page('document.querySelector("#viewer-sign-in").click()');
  await until('document.querySelector("#viewer-content").textContent.includes("Viewer test task")');
  await page('document.querySelector("#viewer-content .text-button").click()');
  await until('document.querySelector("#viewer-task[open]").textContent.includes("Published test update")');
  assert.equal(await page('document.querySelectorAll("#viewer-task-body button").length'), 0);
  assert.equal(await page('document.querySelector("#viewer-content .heading .primary") === null'), true);
  await page('document.querySelector("#viewer-task").close(); document.querySelector("#viewer-logout").click()');
  await until('document.querySelector("#viewer-content").childElementCount === 0');
  assert.equal(errors.length, 0, JSON.stringify(errors));
  console.log('Browser smoke passed: mock/GAS switch, validation, real IndexedDB reload, UUID retry, records split layout, 390px, no JS console errors.');
} finally {
  socket?.close();
  browser.kill();
  server.closeAllConnections();
  server.close();
  await sleep(300);
  try { await rm(profile, { recursive: true, force: true }); } catch { /* Chromium may still be releasing the profile. */ }
}

