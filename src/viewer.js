import { createApi } from './api.js';
import { deploymentUrl } from './config.js';
import { dataModel } from './model.js';
import { dropdown } from './ui.js';
import { renderRecords, taskDetails } from './views/recordsView.js';

const signIn = document.querySelector('#viewer-sign-in');
const refresh = document.querySelector('#viewer-refresh');
const logout = document.querySelector('#viewer-logout');
const status = document.querySelector('#viewer-status');
const content = document.querySelector('#viewer-content');
const drawer = document.querySelector('#viewer-task');
const taskTitle = document.querySelector('#viewer-task-title');
const taskBody = document.querySelector('#viewer-task-body');
const state = {};
let api;
let session;
let email;
let scope = '';

function draw(data) {
  const model = dataModel(data, scope);
  const ctx = { model, scope, state, mode: 'viewer', readOnly: true, openTask(id) {
    const task = model.taskById.get(id);
    if (!task) return;
    taskTitle.textContent = task.Task_Name;
    taskBody.replaceChildren(taskDetails(ctx, task));
    drawer.showModal();
  } };
  const projects = model.allProjects.map(row => [row.Project_ID, row.Project_Code || row.Project_Name]);
  content.replaceChildren(dropdown('项目', [['', '全部项目'], ...projects], value => {
    scope = value;
    draw(data);
  }, scope), renderRecords(ctx).content);
}

function clearViewer() {
  session = undefined;
  email = undefined;
  scope = '';
  delete state.records;
  if (drawer.open) drawer.close();
  content.replaceChildren();
  taskTitle.textContent = '';
  taskBody.replaceChildren();
  signIn.hidden = false;
  refresh.hidden = true;
  logout.hidden = true;
}

async function loadRecords() {
  const current = session;
  refresh.disabled = true;
  try {
    const { data } = await api.call('viewerRead', { session: current });
    if (session !== current) return;
    if (scope && !data.Project_Master.some(project => project.Project_ID === scope)) scope = '';
    draw(data);
    status.textContent = email + ' · 只读';
    signIn.hidden = true;
    refresh.hidden = false;
    logout.hidden = false;
  } catch (error) {
    if (session !== current) return;
    clearViewer();
    status.textContent = error.code === 'FORBIDDEN' ? '此账号没有阅读权限。' : '无法读取项目，请重新登录。';
  } finally {
    refresh.disabled = false;
  }
}

refresh.addEventListener('click', loadRecords);
logout.addEventListener('click', async () => {
  const current = session;
  clearViewer();
  status.textContent = '已退出。';
  try { await api.call('viewerLogout', { session: current }); }
  catch { /* The local session has already been discarded. */ }
});
drawer.addEventListener('click', event => {
  if (event.target === drawer) drawer.close();
});

try {
  const configResponse = await fetch('./viewer-config.json', { cache: 'no-store' });
  if (!configResponse.ok) throw new Error('Viewer configuration missing');
  const config = await configResponse.json();
  api = createApi({ url: deploymentUrl(config.url) });
  const { clientId, origin } = await api.call('viewerConfig');
  if (origin !== location.origin) throw new Error('Origin mismatch');
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
  const client = google.accounts.oauth2.initCodeClient({
    client_id: clientId,
    scope: 'openid email',
    ux_mode: 'popup',
    select_account: true,
    callback: async response => {
      if (!response.code) {
        signIn.disabled = false;
        status.textContent = 'Google 登录未完成。';
        return;
      }
      try {
        ({ session, email } = await api.call('viewerLogin', { code: response.code }));
        await loadRecords();
      } catch (error) {
        status.textContent = error.code === 'FORBIDDEN' ? '此账号没有阅读权限。' : 'Google 登录失败，请重试。';
      } finally {
        signIn.disabled = false;
      }
    },
    error_callback: () => {
      signIn.disabled = false;
      status.textContent = 'Google 登录窗口未完成。';
    }
  });
  signIn.addEventListener('click', () => {
    signIn.disabled = true;
    client.requestCode();
  });
  signIn.disabled = false;
  status.textContent = '请使用已获授权的 Gmail 账号登录。';
} catch {
  status.textContent = '登录入口未配置或暂时无法连接，请联系工作台管理员。';
}
