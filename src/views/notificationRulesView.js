import { button, el, field, heading, panel } from '../ui.js';
import { mentionRecipients, mentionPeople } from '../mentionComposer.js';

export function renderNotificationRules(ctx) {
  const { model, notificationRules: call } = ctx;
  const root = el('div', '', 'view-stack notification-rules');
  const status = el('p', '', 'rule-status muted');
  status.setAttribute('role', 'status');
  const editor = el('div');
  root.append(heading('通知规则'), el('p', '设置邮件通知时预填的收件人。保存规则不会发送邮件。', 'muted'), status, editor);
  if (ctx.mode !== 'gas' || !call || !model.allProjects.length) {
    status.textContent = ctx.mode !== 'gas' ? '连接 GAS 后可管理通知规则。' : '请先创建项目。';
    return { content: root };
  }

  const project = field('项目', 'projectId', { value: ctx.scope || model.allProjects[0].Project_ID,
    choices: model.allProjects.map(row => [row.Project_ID, [row.Project_Code, row.Project_Name].filter(Boolean).join(' · ')]) });
  const task = field('适用范围', 'taskId', { choices: [['', '项目默认']] });
  const selectors = el('div', '', 'notification-selectors');
  selectors.append(project.wrapper, task.wrapper);
  const content = el('div');
  let rules = [];
  let pending;
  let dirty = false;
  let selectedProject = project.input.value;
  let selectedTask = '';
  function feedback(text, kind = '') {
    status.textContent = text;
    status.dataset.kind = kind;
  }
  editor.append(panel('', [selectors, content]));

  function fillTasks() {
    const tasks = [...model.allTasks.values()].filter(row => row.Project_ID === project.input.value);
    task.input.replaceChildren(new Option('项目默认', ''), ...tasks.map(row =>
      new Option(row.Task_Name + ' · ' + row.Task_ID, row.Task_ID)));
  }

  function draw() {
    const projectId = project.input.value;
    const taskId = task.input.value;
    const scoped = rules.filter(rule => rule.projectId === projectId);
    const own = scoped.find(rule => rule.taskId === taskId);
    const fallback = scoped.find(rule => !rule.taskId && rule.active);
    const inherited = taskId && !own?.active && fallback;
    const initial = own?.active ? own : inherited || own;
    const active = field(taskId ? '启用任务专用名单' : '启用项目默认名单', 'active',
      { type: 'checkbox', value: own?.active ?? !taskId });
    const notes = field('备注（可选）', 'notes', { value: own?.notes ?? '', maxLength: 1000 });
    const people = mentionPeople(model.people);
    function markChanged() {
      dirty = true;
      feedback('有未保存的修改', 'pending');
    }
    const roster = mentionRecipients(people, model.allTasks.get(taskId), { onChange: markChanged, showReply: false });
    let draft = initial;
    let missing = roster.prefill(initial);
    const form = el('form', '', 'view-stack notification-editor');
    const detail = el('p', '', 'rule-source');
    const source = el('div', '', 'rule-heading');
    source.append(active.wrapper, detail);
    const actions = el('div', '', 'actions rule-actions');
    const submit = el('button', '保存规则', 'primary');
    submit.type = 'submit';
    actions.append(submit);
    const restore = button('恢复继承项目', () => void save(false));
    if (taskId && own?.active && fallback) actions.prepend(restore);
    const warning = el('p', '', 'rule-warning');
    const summary = el('div', '', 'rule-summary');
    summary.append(el('h2', '收件人'), roster.counts);
    form.append(source, summary, roster.envelope, warning, roster.quick, notes.wrapper, actions);
    actions.prepend(status);
    function syncEditor() {
      const enabled = active.input.checked;
      detail.textContent = enabled ? (own?.active ? (taskId ? '使用任务专用名单' : '适用于未单独配置的任务') : '保存后启用名单') :
        taskId && fallback ? '继承项目默认名单 · 只读' : '未启用默认收件人';
      if (!enabled && own?.active) detail.textContent = taskId && fallback ?
        '保存后恢复项目默认名单' : '保存后停用此名单';
      roster.setDisabled(!enabled);
      roster.quick.hidden = !enabled || !people.length;
      restore.hidden = !enabled;
      submit.disabled = !enabled && !own?.active;
      notes.input.disabled = submit.disabled;
      warning.textContent = missing ? '部分联系人已停用、邮箱无效或重复，请核对名单。' :
        enabled && !people.length ? '暂无可用邮箱，请先在项目通讯录中补充联系人邮箱。' : '';
    }
    active.input.addEventListener('change', () => {
      if (!active.input.checked) draft = { toIds: roster.ids('to'), ccIds: roster.ids('cc') };
      missing = roster.prefill(active.input.checked ? draft : taskId ? fallback : null);
      syncEditor();
      if (!active.input.checked && !own?.active) {
        dirty = false;
        feedback('');
      } else markChanged();
    });
    if (!active.input.checked) missing = roster.prefill(taskId ? fallback : null);
    roster.envelope.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target.matches('input') && !event.isComposing) event.preventDefault();
    });
    notes.input.addEventListener('input', markChanged);
    syncEditor();
    content.replaceChildren(form);

    async function save(enabled) {
      if (submit.disabled) return;
      const query = [...roster.envelope.querySelectorAll('input')].find(input => input.value.trim());
      if (enabled && query) {
        feedback('请从候选名单选择联系人，或清空搜索文字。', 'error');
        query.focus();
        return;
      }
      if (enabled && !roster.ids('to').length) {
        feedback('请至少选择一位主送联系人。', 'error');
        roster.envelope.querySelector('input').focus();
        return;
      }
      if (enabled && roster.ids('to').length + roster.ids('cc').length > 50) {
        feedback('主送和抄送合计最多 50 人。', 'error');
        return;
      }
      const payload = { projectId, taskId, expectedRevision:own?.revision||'', active: enabled, notes: notes.input.value };
      if (enabled) Object.assign(payload, { toIds: roster.ids('to'), ccIds: roster.ids('cc') });
      const key = JSON.stringify(payload);
      if (pending?.key !== key) pending = { key, id: crypto.randomUUID() };
      submit.disabled = project.input.disabled = task.input.disabled = active.input.disabled = notes.input.disabled = true;
      roster.setDisabled(true);
      restore.disabled = true;
      feedback('正在保存…');
      try {
        const result = await call('saveNotificationRule', payload, pending.id);
        pending = undefined;
        rules = [...rules.filter(rule => rule.projectId !== projectId || rule.taskId !== taskId), result.rule];
        if (root.isConnected) {
          dirty = false;
          feedback(enabled ? '规则已保存' : taskId && fallback ? '已恢复继承' : '规则已停用', 'success');
          draw();
        }
      } catch (error) {
        feedback(error.message || '保存失败，请重试。', 'error');
      } finally {
        submit.disabled = project.input.disabled = task.input.disabled = active.input.disabled = notes.input.disabled = false;
        restore.disabled = false;
        if (form.isConnected) syncEditor();
      }
    }
    form.addEventListener('submit', event => { event.preventDefault(); void save(active.input.checked); });
  }

  function switchScope(event) {
    if (dirty && !window.confirm('切换范围会放弃未保存的名单和备注，继续吗？')) {
      project.input.value = selectedProject;
      task.input.value = selectedTask;
      return;
    }
    if (event.target === project.input) fillTasks();
    selectedProject = project.input.value;
    selectedTask = task.input.value;
    dirty = false;
    pending = undefined;
    feedback('');
    draw();
  }
  project.input.addEventListener('change', switchScope);
  task.input.addEventListener('change', switchScope);
  fillTasks();
  async function load() {
    status.textContent = '正在读取规则…';
    project.input.disabled = task.input.disabled = true;
    content.replaceChildren();
    try {
      rules = (await call('listNotificationRules')).rules;
      if (!root.isConnected) return;
      status.textContent = '';
      project.input.disabled = task.input.disabled = false;
      draw();
    } catch (error) {
      if (root.isConnected) {
        feedback(error.message || '读取通知规则失败。', 'error');
        content.replaceChildren(button('重试', () => void load()));
      }
    }
  }
  void load();
  return { content: root };
}
