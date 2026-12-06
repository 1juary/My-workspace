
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
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/stub' && req.method === 'POST') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const request = JSON.parse(raw);
    assert.equal(req.headers['content-type'], 'text/plain;charset=utf-8');
    res.setHeader('Content-Type', 'application/json');
    if (request.action === 'getBootstrapData') {
      res.end(JSON.stringify(offline ? { ok: false, code: 'BUSY', error: '模拟离线' } : fixture));
    } else {
      writes.push(request);
      if (!offline) fixture.data.Project_Master.push({ Project_ID: request.client_request_id,
        Project_Code: request.payload.Project_Code, Project_Name: request.payload.Project_Name });
      res.end(JSON.stringify(offline ? { ok: false, code: 'BUSY', error: '模拟离线' } : { ok: true }));
    }
    return;
  }
  const file = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (!/^(index\.html|(?:src(?:\/views)?|styles)\/[\w.-]+)$/.test(file)) { res.writeHead(404).end(); return; }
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
  await until('document.getElementById("mode").textContent.includes("已连接 GAS")');
  assert.equal(await page('document.getElementById("projects").textContent.includes("DEMO4")'), false);

  offline = true;
  await page('document.getElementById("open-project").click()');
  await form({ 'project-code': 'OFFLINE', 'project-name': '离线项目' }, 'document.getElementById("project-form").requestSubmit()');
  await until('document.getElementById("queue-items").textContent.includes("模拟离线")');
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
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await page('document.documentElement.scrollWidth === window.innerWidth'), true);
  await page('document.getElementById("open-settings").click(); document.getElementById("use-mock").click()');
  await until('document.getElementById("mode").textContent.includes("本地演示")');
  assert.equal(await page('document.getElementById("projects").textContent.includes("OFFLINE")'), false);
  assert.equal(errors.length, 0, JSON.stringify(errors));
  console.log('Browser smoke passed: mock/GAS switch, validation, real IndexedDB reload, UUID retry, 390px, no JS console errors.');
} finally {
  socket?.close();
  browser.kill();
  server.closeAllConnections();
  server.close();
  await sleep(300);
  try { await rm(profile, { recursive: true, force: true }); } catch { /* Chromium may still be releasing the profile. */ }
}

