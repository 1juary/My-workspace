import { captureForm, tabs } from '../forms.js';
import { button, clear, el, heading, panel } from '../ui.js';

export function renderCapture(ctx) {
  const content = el('div', '', 'view-stack capture-focus');
  const body = el('div', '', 'view-stack');
  let form;
  function draw(kind, image) {
    ctx.state.capture = kind;
    const picker = tabs([['Project', '新建项目'], ['Task', '新建任务'], ['Update', '追加动态']],
      kind, next => draw(next));
    form = captureForm(ctx.current(), kind, { defaultImage: image, onSaved: () => draw(kind) });
    clear(body, [picker, panel('', [form])]);
  }
  draw(ctx.state.capture || 'Update', ctx.state.image);
  ctx.state.image = undefined;
  content.append(heading('快速记录', ctx.mode === 'gas' ? [button('扫描 Drive', ctx.discoverDrive)] : []), body);
  return { content, takeImage(file) {
    if (ctx.state.capture === 'Project') draw('Update', file);
    else void form.acceptImage(file);
  } };
}

