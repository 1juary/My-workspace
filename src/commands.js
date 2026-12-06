import { button, dialog, el, field } from './ui.js';

export function commandPalette(commands) {
  const body = el('div', '', 'view-stack');
  const input = field('查找命令或任务', 'command', { type: 'search' });
  const list = el('div', '', 'command-list');
  let modal;
  let options = [];
  let selected = 0;
  function draw() {
    const query = input.input.value.trim().toLowerCase();
    options = commands.filter(command => command.label.toLowerCase().includes(query)).slice(0, 12);
    selected = 0;
    list.replaceChildren(...options.map((command, index) => button(command.label, () => run(index))));
    if (!options.length) list.append(el('p', '没有匹配结果', 'empty'));
    highlight();
  }
  function highlight() {
    for (const [index, option] of [...list.querySelectorAll('button')].entries()) {
      option.classList.toggle('command-active', index === selected);
    }
    list.children[selected]?.scrollIntoView({ block: 'nearest' });
  }
  function run(index) {
    if (!options[index]) return;
    modal.close();
    options[index].run();
  }
  input.input.addEventListener('input', draw);
  input.input.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); run(selected); }
    if (options.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      selected = (selected + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      highlight();
    }
  });
  body.append(input.wrapper, list);
  modal = dialog('快捷命令', body);
  draw();
  input.input.focus();
}

