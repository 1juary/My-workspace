import { captureForm, attachForm, resourceEditor, imageEditor } from './forms.js';
import { commandPalette } from './commands.js';
import { dataModel } from './model.js';
import { button, dialog, el, field, panel, table } from './ui.js';
import { renderBoss } from './views/bossView.js';
import { renderCapture } from './views/captureView.js';
import { renderRecords, taskDetails } from './views/recordsView.js';
import { renderRisk } from './views/riskView.js';
import { renderTimeline } from './views/timelineView.js';
import { renderDirectory } from './views/directoryView.js';

const pages = {
  boss: ['BOSS �㱨', renderBoss], records: ['��Ŀ��¼', renderRecords],
  capture: ['���ټ�¼', renderCapture], risk: ['Risk Center', renderRisk],
  timeline: ['��Ŀʱ����', renderTimeline], directory: ['DRI ����Դ��', renderDirectory]
};
const captureTitles = { Project: '�½���Ŀ', Task: '�½�����', Update: '׷�Ӷ�̬' };

export function createWorkspace({ submit, notify, scanDrive, sendMention }) {
  const host = document.getElementById('workbench-view');
  const overview = document.getElementById('overview');
  const queue = document.getElementById('queue');
  const filters = document.getElementById('business-toolbar');
  const project = document.getElementById('project-scope');
  const state = {};
  let scope = '';
  let currentView;
  let snapshot;
  let source;
  let signature = {};
  let drawer;
  let mode;
  const nav = document.getElementById('show-nav');
  const sidebar = document.getElementById('sidebar');
  function showNav(open) {
    nav.setAttribute('aria-expanded', String(open));
    sidebar.dataset.open = String(open);
  }
  nav.addEventListener('click', () => showNav(nav.getAttribute('aria-expanded') !== 'true'));
  sidebar.addEventListener('click', event => { if (event.target.closest('[data-route]')) showNav(false); });
  const route = () => location.hash.slice(1) || 'overview';
  function current() {
    return { snapshot, model: dataModel(snapshot.data, scope), scope, state, submit, notify, openTask, openCapture,
      openAttach, openResource, openImage, openMention, inlineUpdate, removeLink, archiveResource, current, mode, discoverDrive };
  }
  function openCapture(kind, options = {}) {
    if (!snapshot) return notify('������δ����');
    const ctx = current();
    const newest = options.task && ctx.model.allTasks.get(options.task.Task_ID);
    if (options.task && !newest) return notify('�������Ѳ�����');
    let shell;
    const form = captureForm(ctx, kind, { ...options, task: newest, onSaved: () => shell.close() });
    shell = dialog(options.editing ? '�༭����' : options.risk?.flow ? '��ת����' : captureTitles[kind], form);
    shell.acceptImage = form.acceptImage;
    return shell;
  }
  function discoverDrive() {
    if (mode !== 'gas') return notify('���� GAS ���ɨ�� Drive');
    const body = el('div', '', 'view-stack');
    body.append(el('p', '����ɨ����Ŀ��Ŀ¼', 'muted'));
    const shell = dialog('ɨ�� Drive ��Ŀ', body);
    scanDrive().then(result => {
      if (!shell.open) return;
      const folders = [...result.discoveredNew, ...result.linkCandidates];
      body.replaceChildren(table(['Ŀ¼', '����'], folders.map(item => [
        item.folderName, item.needsReview ? '���а󶨣���˶�' : button(item.projectId ? '��������Ŀ' : '�Ǽ���Ŀ', () => {
          const ctx = current();
          const existing = ctx.model.projectById.get(item.projectId);
          shell.close();
          openCapture('Project', { folder: item, projectCode: existing?.Project_Code || item.folderName });
        })
      ]), 'û�д��Ǽǻ���󶨵�Ŀ¼'));
    }).catch(error => { if (shell.open) body.replaceChildren(el('p', error.message, 'error')); });
  }
  function openAttach(kind, id) {
    let shell;
    const form = attachForm(kind, id, async (action, payload) => { await submit(action, payload); shell.close(); });
    shell = dialog('�ҽӱ�����Ŀ¼', form);
  }
  function openResource(row) {
    const form = resourceEditor(current(), row, async payload => {
      await submit('saveResource', payload);
      shell.close();
    });
    const shell = dialog(row ? '�༭��Դ' : '������Դ', form);
  }
  function openMention(update) {
    if (mode !== 'gas') return notify('���� GAS ��ɷ����ʼ�֪ͨ');
    const people = current().model.people.filter(person => String(person.Active).toLowerCase() !== 'false' &&
      /^[a-z0-9]+(?:\.[a-z0-9]+)*(?:\+[a-z0-9._-]+)?@gmail\.com$/i.test(String(person.Email_or_Contact || '').trim()));
    if (!people.length) return notify('���� DRI_Master �в�����Ч�� Gmail ����');
    const recipients = el('fieldset', '', 'recipient-list');
    recipients.append(el('legend', '�ռ��ˣ��ɶ�ѡ��'));
    const uniquePeople = new Map();
    for (const person of people) {
      const email = person.Email_or_Contact.trim().toLowerCase();
      if (!uniquePeople.has(email)) uniquePeople.set(email, person);
    }
    const choices = [...uniquePeople.values()].map(person => {
      const name = person.DRI_Name + ' �� ' + person.Email_or_Contact;
      const control = field(name, 'recipientId', { type: 'checkbox' });
      recipients.append(control.wrapper);
      return { person, input: control.input, name, requestId: null, done: false };
    });
    const message = field('֪ͨ���ԣ���ѡ��', 'message', { type: 'textarea', maxLength: 2000 });
    const consent = field(update.Task_ID ? 'ȷ�Ϸ������񡢹�����Դ���ѷ�����̬������ѡ�еĶ�̬' : 'ȷ�Ϸ���������̬�����ġ�Ӱ�켰��һ��', 'confirm', { type: 'checkbox', required: true });
    const images = field('ͬʱ������Χ�ڵ�ͼƬ��ͼƬ����', 'includeImages', { type: 'checkbox' });
    const follow = update.Task_ID ? field('����ͬ�������ѷ����Ķ�̬', 'followPublished', { type: 'checkbox' }) : null;
    if (follow) follow.input.checked = true;
    const form = el('form', '', 'view-stack');
    const status = el('p', '', 'muted');
    status.setAttribute('role', 'status');
    const send = el('button', '�����ʼ�', 'primary');
    send.type = 'submit';
    const description = update.Task_ID
      ? '�ʼ����Ӹ�����ǰ��̬����ʾ���ԡ�����ͬ���󣬳������ӵ���ˢ��ҳ�漴�ɿ��������ѷ����Ķ�̬��'
      : '�������ӵ��˿��Բ鿴������Ŀ��̬�������ʼ����ԡ�';
    form.append(el('p', update.Publish_Status === 'Draft' ? '������̬���ǲݸ塣' + description : description, 'muted'),
      recipients, message.wrapper, images.wrapper, ...(follow ? [follow.wrapper] : []), consent.wrapper, send, status);
    const results = el('ul', '', 'mention-results');
    form.append(results);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (send.disabled || !form.reportValidity()) return;
      const selected = choices.filter(choice => choice.input.checked && !choice.done);
      if (!selected.length) {
        status.textContent = '�빴ѡ����һλ��δ���͵�ͬ�¡�';
        return;
      }
      send.disabled = true;
      recipients.disabled = true;
      message.input.readOnly = true;
      images.input.disabled = true;
      if (follow) follow.input.disabled = true;
      const text = message.input.value;
      status.textContent = '������һ���͡�';
      for (const choice of selected) {
        const payload = { updateId: update.Update_ID, recipientId: choice.person.DRI_ID,
          message: text, confirmShare: true, includeImages: images.input.checked, followPublished: follow?.input.checked };
        choice.requestId ||= crypto.randomUUID();
        try {
          const result = await sendMention(payload, choice.requestId);
          choice.done = true;
          choice.input.disabled = true;
          const summary = result.notificationStatus === 'sent' ? '���ύ����' : '���ͽ������ʵ��������ϵ�ռ���';
          results.append(el('li', choice.name + ' �� ' + summary));
        } catch (error) {
          results.append(el('li', choice.name + ' �� ' + error.message));
        }
      }
      status.textContent = '���ִ�����ɣ���鿴ÿλ�ռ��˵Ľ����';
      recipients.disabled = false;
      send.disabled = choices.every(choice => choice.done);
    });
    dialog('@ ͬ��', form);
  }
  function openImage(kind, row) {
    const form = imageEditor(kind, row, async payload => {
      await submit('editImage', payload);
      shell.close();
    });
    const shell = dialog('�༭ͼƬ', form);
    shell.acceptImage = form.acceptImage;
  }
  async function removeLink(row) {
    if (!window.confirm('�Ƴ��˴�������' + row.Resource_Name + '����')) return;
    try { await submit('removeResourceLink', { ownerType: row.ownerType, relationId: row.relationId }); }
    catch (error) { notify(error.message); }
  }
  async function archiveResource(row) {
    if (!window.confirm('����ԴĿ¼�����й�����ͼ�Ƴ���' + row.Resource_Name + '����')) return;
    try {
      await submit('archiveRecord', { table: 'Resource_Master', recordId: row.Resource_ID,
        expectedVersion: Number(row.Record_Version || 0) });
    } catch (error) { notify(error.message); }
  }
  function inlineUpdate(host, task) {
    const ctx = current();
    const editor = drawer;
    task = ctx.model.allTasks.get(task.Task_ID);
    if (!task) return notify('�������Ѳ�����');
    const form = captureForm(ctx, 'Update', { task, onSaved: () => {
      editor.dirty = false;
      host.replaceChildren();
      editor.shell.acceptImage = file => openCapture('Update', { task, defaultImage: file });
      render(true);
    } });
    const accept = editor.shell.acceptImage;
    editor.shell.acceptImage = file => { editor.dirty = true; return form.acceptImage(file); };
    host.replaceChildren(form, button('ȡ���༭', () => {
      if (editor.dirty && !window.confirm('������δ����Ķ�̬��')) return;
      editor.dirty = false;
      editor.shell.acceptImage = accept;
      host.replaceChildren();
      render();
    }));
  }
  function openTask(id) {
    const ctx = current();
    const task = ctx.model.allTasks.get(id);
    if (!task) return notify('�������Ѳ�����');
    if (drawer?.shell.open) drawer.shell.close();
    const body = taskDetails(ctx, task);
    function canClose() {
      return !drawer?.dirty || window.confirm('������δ����Ķ�̬��');
    }
    const shell = dialog(task.Task_Name, body, 'task-drawer');
    const onBackdrop = event => {
      const bounds = shell.getBoundingClientRect();
      return event.target === shell && (event.clientX < bounds.left || event.clientX >= bounds.right ||
        event.clientY < bounds.top || event.clientY >= bounds.bottom);
    };
    let startedOnBackdrop = false;
    shell.addEventListener('pointerdown', event => {
      startedOnBackdrop = event.button === 0 && onBackdrop(event);
    });
    shell.addEventListener('pointercancel', () => { startedOnBackdrop = false; });
    shell.addEventListener('click', event => {
      if (startedOnBackdrop && onBackdrop(event) && canClose()) shell.close();
      startedOnBackdrop = false;
    });
    drawer = { id, shell, body };
    shell.addEventListener('cancel', event => { if (!canClose()) event.preventDefault(); });
    shell.addEventListener('click', event => {
      if (event.target.closest('.dialog-heading button') && !canClose()) event.stopImmediatePropagation();
    }, true);
    const markPastedImage = event => {
      if (event.target.closest('.inline-update') && [...(event.clipboardData?.files || [])].some(file => file.type.startsWith('image/'))) drawer.dirty = true;
    };
    shell.addEventListener('paste', markPastedImage, true);
    shell.addEventListener('drop', event => {
      if (event.target.closest('.inline-update') && event.dataTransfer?.files.length) drawer.dirty = true;
    }, true);
    shell.addEventListener('input', event => { if (event.target.closest('.inline-update')) drawer.dirty = true; });
    shell.addEventListener('change', event => { if (event.target.closest('.inline-update')) drawer.dirty = true; });
    shell.acceptImage = file => openCapture('Update', { task, defaultImage: file });
  }
  function navTo(name) {
    if (route() === name) return;
    location.hash = name;
  }
  function render(force = false) {
    const active = route();
    if (active !== 'records' && state.records) state.records.query = '';
    const isPage = Object.hasOwn(pages, active);
    document.getElementById('route-title').textContent = pages[active]?.[0] || (active === 'queue' ? 'ͬ������' : '����̨����');
    overview.hidden = isPage;
    queue.hidden = isPage;
    host.hidden = !isPage;
    filters.hidden = !isPage;
    document.querySelectorAll('[data-route]').forEach(link => {
      if (link.dataset.route === active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (drawer?.shell.open && snapshot && drawer.snapshot !== snapshot && !drawer.body.querySelector('.inline-update form')) {
      const ctx = current();
      const task = ctx.model.allTasks.get(drawer.id);
      if (task) {
        const body = taskDetails(ctx, task);
        drawer.body.replaceWith(body);
        drawer.body = body;
        drawer.snapshot = snapshot;
      } else drawer.shell.close();
    }
    if (!isPage) {
      currentView?.cleanup?.();
      currentView = undefined;
      signature = {};
      return;
    }
    if (!snapshot) {
      currentView?.cleanup?.();
      currentView = undefined;
      signature = {};
      host.replaceChildren(panel('', [el('p', '�ȴ��״ζ�ȡ����', 'muted')]));
      filters.hidden = true;
      return;
    }
    const model = dataModel(snapshot.data, scope);
    const options = [new Option('ȫ����Ŀ', ''), ...model.allProjects.map(row =>
      new Option(row.Project_Code + ' �� ' + row.Project_Name, row.Project_ID))];
    if (!options.some(option => option.value === scope)) scope = '';
    if (signature.snapshot !== snapshot || signature.active !== active || force) {
      project.replaceChildren(...options);
      project.value = scope;
      const pills = el('div', '', 'scope-pills');
      pills.setAttribute('aria-label', '��Ŀɸѡ');
      for (const option of options) {
        const item = button(option.value ? model.projectById.get(option.value)?.Project_Code || option.text : 'ȫ��', () => {
          project.value = option.value;
          project.dispatchEvent(new Event('change'));
        });
        item.setAttribute('aria-pressed', String(option.value === scope));
        pills.append(item);
      }
      filters.querySelector('.scope-pills')?.remove();
      filters.dataset.segmented = String(options.length <= 6);
      if (options.length <= 6) filters.append(pills);
    }
    const unchanged = signature.active === active && signature.scope === scope && signature.source === source;
    if (!force && unchanged && (signature.snapshot === snapshot || active === 'capture')) return;
    currentView?.cleanup?.();
    currentView = pages[active][1](current());
    signature = { active, snapshot, scope, source };
    host.replaceChildren(currentView.content);
  }
  function openCommands() {
    const commands = Object.entries(pages).map(([key, [label]]) => ({ label, run: () => navTo(key) }));
    if (snapshot) {
      for (const [kind, label] of Object.entries(captureTitles)) commands.push({ label, run: () => openCapture(kind) });
      for (const task of current().model.tasks) commands.push({ label: '���� �� ' + task.Task_Name, run: () => openTask(task.Task_ID) });
    }
    commandPalette(commands);
  }
  function acceptGlobal(file) {
    if (!snapshot) return notify('������δ����');
    const opened = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (opened) {
      if (opened.acceptImage) opened.acceptImage(file);
      return;
    }
    if (route() === 'capture' && currentView?.takeImage) currentView.takeImage(file);
    else openCapture('Update', { defaultImage: file });
  }
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (!document.querySelector('dialog[open]')) openCommands();
    }
  });
  document.addEventListener('paste', event => {
    const image = [...(event.clipboardData?.files || [])].find(file => file.type.startsWith('image/'));
    if (image) { event.preventDefault(); acceptGlobal(image); }
  });
  document.addEventListener('dragover', event => {
    if ([...(event.dataTransfer?.types || [])].includes('Files')) event.preventDefault();
  });
  document.addEventListener('drop', event => {
    const files = [...(event.dataTransfer?.files || [])];
    if (files.length) event.preventDefault();
    const image = files.find(file => file.type.startsWith('image/'));
    if (image) acceptGlobal(image);
  });
  window.addEventListener('hashchange', () => render());
  project.addEventListener('change', () => { scope = project.value; render(true); });
  document.getElementById('commands').addEventListener('click', openCommands);
  return {
    render(value, connection, kind) {
      if (source !== connection) {
        scope = '';
        for (const key of Object.keys(state)) delete state[key];
        for (const shell of document.querySelectorAll('dialog[open]')) {
          if (!['settings', 'project-dialog'].includes(shell.id)) shell.close();
        }
      }
      snapshot = value;
      source = connection;
      mode = kind;
      render();
    }
  };
}

