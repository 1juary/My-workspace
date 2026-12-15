import { captureForm, tabs } from '../forms.js';
import { button, clear, el, heading, panel } from '../ui.js';

const kinds = [['Project', '新建项目'], ['Task', '新建任务'], ['Update', '追加动态']];
const captions = { Project: '创建项目', Task: '创建任务', Update: '保存动态' };

function prepareForm(form, kind) {
  form.dataset.kind = kind;
  const fields = form.elements;
  const send = form.querySelector('button[type=submit]');
  const hint = el('span', '', 'capture-hint muted');
  hint.setAttribute('role', 'status');
  form.querySelector('.dialog-actions').prepend(hint);
  function describe() {
    const draft = fields.Publish_Status?.value === 'Draft';
    send.textContent = draft ? '保存草稿' : captions[kind];
    hint.textContent = kind !== 'Update' ? '星号为必填项' : draft ?
      '草稿不进入 BOSS 汇报' : fields.Boss_Attention.checked ?
        '发布后列入重点动态' : '发布后列入汇报动态';
  }
  const labels = { Fact: '客观事实', Impact: '影响评估', Next_Step: '下一步行动' };
  for (const control of form.querySelectorAll('.form-grid > .field > [name]')) {
    const wrapper = control.closest('label');
    if (labels[control.name]) wrapper.firstChild.textContent = labels[control.name];
    if (control.required) {
      wrapper.firstChild.replaceWith(el('span', wrapper.firstChild.textContent));
      wrapper.classList.add('capture-required');
    }
  }
  const labelsByValue = {
    Action: '行动项', Milestone: '里程碑', Deliverable: '交付物', Risk: '风险', Decision: '决策',
    Progress: '进展', Blocker: '阻塞', General: '一般', High: '高', Medium: '中', Low: '低'
  };
  for (const key of ['Task_Type', 'Update_Type', 'Priority']) {
    for (const option of fields[key]?.options || []) option.text = labelsByValue[option.value] || option.text;
  }
  if (kind === 'Update') {
    fields.Fact.placeholder = '记录已确认的进展、结论或问题';
    fields.Impact.placeholder = '对进度、成本或交付的影响（可选）';
    fields.Next_Step.placeholder = '负责人、行动和完成时间（可选）';
  }
  describe();
  return describe;
}

export function renderCapture(ctx) {
  const content = el('div', '', 'view-stack capture-focus');
  const body = el('div', '', 'view-stack');
  // Keep unfinished forms, including their image pickers, only while this page is mounted.
  const drafts = new Map();
  let form;
  function draw(kind, image) {
    ctx.state.capture = kind;
    const picker = tabs(ctx.member ? kinds.filter(([id])=>id !== 'Project') : kinds, kind, next => { if (next !== kind) draw(next); });
    form = drafts.get(kind);
    if (!form) {
      const entry = captureForm(ctx.current(), kind, { onSaved() {
        drafts.delete(kind);
        if (form === entry) {
          draw(kind);
          form.querySelector('.capture-hint').textContent = ctx.mode === 'gas' ? '已加入同步队列，请查看顶栏状态' : '已保存到演示数据';
        }
      } });
      const describe = prepareForm(entry, kind);
      const remember = () => {
        drafts.set(kind, entry);
        if (entry.querySelector('.capture-hint').textContent.startsWith('已')) describe();
      };
      for (const event of ['input', 'change', 'drop', 'paste']) entry.addEventListener(event, remember);
      if (kind === 'Update') {
        entry.elements.Publish_Status.addEventListener('change', describe);
        entry.elements.Boss_Attention.addEventListener('change', describe);
      }
      form = entry;
    }
    const controls = el('div', '', 'capture-switch');
    controls.append(picker);
    if (ctx.mode === 'gas' && !ctx.member) controls.append(button('扫描 Drive', ctx.discoverDrive));
    clear(body, [controls, panel('', [form])]);
    if (image) {
      drafts.set(kind, form);
      void form.acceptImage(image);
    }
  }
  draw(ctx.state.capture || 'Update', ctx.state.image);
  ctx.state.image = undefined;
  content.append(heading('快速记录'), body);
  return { content, takeImage(file) {
    if (ctx.state.capture === 'Project') draw('Update', file);
    else {
      drafts.set(ctx.state.capture, form);
      void form.acceptImage(file);
    }
  } };
}
