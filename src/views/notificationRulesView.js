import { button, el, field, heading, panel } from '../ui.js';
import { mentionRecipients, mentionPeople } from '../mentionComposer.js';

export function renderNotificationRules(ctx) {
  const { model, notificationRules: call } = ctx;
  const root = el('div', '', 'view-stack notification-rules');
  const status = el('p', '', 'muted');
  status.setAttribute('role', 'status');
  const editor = el('div');
  root.append(heading('通知规则'), status, editor);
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
    const roster = mentionRecipients(mentionPeople(model.people), model.allTasks.get(taskId));
    const missing = roster.prefill(initial);
    const form = el('form', '', 'view-stack notification-editor');
    const detail = el('p', own?.active ? '当前使用独立配置。' : inherited ?
      '当前继承项目名单。启用任务专用名单后，可以单独调整。' : '当前范围没有启用的名单。', 'muted');
    const actions = el('div', '', 'actions');
    const submit = el('button', '保存规则', 'primary');
    submit.type = 'submit';
    actions.append(submit);
    if (taskId && own?.active) actions.append(button('恢复继承项目', () => void save(false)));
    form.append(detail, active.wrapper, roster.envelope, roster.quick, notes.wrapper, actions);
    if (missing) detail.textContent += ' 有联系人已停用、邮箱无效或重复，请核对。';
    content.replaceChildren(form);

    async function save(enabled) {
      if (submit.disabled) return;
      if (enabled && !roster.ids('to').length) {
        status.textContent = '请至少选择一位主送联系人。';
        return;
      }
      const payload = { projectId, taskId, active: enabled, notes: notes.input.value };
      if (enabled) Object.assign(payload, { toIds: roster.ids('to'), ccIds: roster.ids('cc') });
      const key = JSON.stringify(payload);
      if (pending?.key !== key) pending = { key, id: crypto.randomUUID() };
      submit.disabled = project.input.disabled = task.input.disabled = active.input.disabled = notes.input.disabled = true;
      roster.setDisabled(true);
      status.textContent = '正在保存…';
      try {
        const result = await call('saveNotificationRule', payload, pending.id);
        pending = undefined;
        rules = [...rules.filter(rule => rule.projectId !== projectId || rule.taskId !== taskId), result.rule];
        if (root.isConnected) {
          status.textContent = enabled ? '规则已保存。' : taskId ? '已恢复继承。' : '项目默认规则已停用。';
          draw();
        }
      } catch (error) {
        status.textContent = error.message || '保存失败，请重试。';
      } finally {
        submit.disabled = project.input.disabled = task.input.disabled = active.input.disabled = notes.input.disabled = false;
        roster.setDisabled(false);
      }
    }
    form.addEventListener('submit', event => { event.preventDefault(); void save(active.input.checked); });
  }

  project.input.addEventListener('change', () => { fillTasks(); draw(); });
  task.input.addEventListener('change', draw);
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
        status.textContent = error.message || '读取通知规则失败。';
        content.replaceChildren(button('重试', () => void load()));
      }
    }
  }
  void load();
  return { content: root };
}
