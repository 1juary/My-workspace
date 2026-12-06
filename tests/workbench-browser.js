window.__appErrors = [];
window.addEventListener('error', event => { if (event.message) window.__appErrors.push(event.message); });
window.addEventListener('unhandledrejection', event => window.__appErrors.push(String(event.reason)));
window.Chart = class { destroy() {} };
window.XLSX = { utils: { book_new: () => [], aoa_to_sheet: rows => rows, book_append_sheet: (book, sheet) => book.push(sheet) }, writeFile: book => { window.__xlsxWorks = book.length; } };

addEventListener('load', async () => {
  const output = document.createElement('output');
  output.id = 'workbench-check';
  document.body.append(output);
  const get = id => document.getElementById(id);
  const view = () => get('workbench-view');
  const openDialog = () => [...document.querySelectorAll('dialog[open]')].at(-1);
  const check = (value, message) => { if (!value) throw new Error(message); };
  const click = (root, label) => {
    const node = [...root.querySelectorAll('button')].find(button => button.textContent.trim() === label);
    check(node, 'button missing: ' + label);
    node.click();
  };
  function route(page) {
    location.hash = page;
    dispatchEvent(new HashChangeEvent('hashchange'));
  }
  async function waitUntil(condition, description) {
    for (let index = 0; index < 80; index++) {
      if (condition()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error(description);
  }
  function set(form, key, value) { form.elements.namedItem(key).value = value; }
  try {
    check(get('mode').dataset.kind === 'mock', 'local demo startup');
    route('boss');
    check(view().textContent.includes('完成样机检查项初审'), 'boss includes published entry');
    check(!view().textContent.includes('供应商待确认到货时间'), 'boss leaked draft');
    click(view(), '导出 Excel');
    await waitUntil(() => window.__xlsxWorks === 4, 'xlsx four sheets');
    click(view(), '生成汇报链接');
    check(openDialog().querySelector('input').value.includes('/report.html#v1.'), 'read-only link');
    openDialog().close();
    localStorage.setItem('pm-workbench.records.preferences.mock', JSON.stringify({
      mode: 'board', status: 'Blocked', category: 'obsolete', overdue: true, query: 'obsolete'
    }));
    route('records');
    const recordFilters = view().querySelector('.filters');
    const [status, , categoryFilter] = recordFilters.querySelectorAll('select');
    check(status.value === 'Blocked' && categoryFilter.value === '' &&
      recordFilters.querySelector('[type=checkbox]').checked && view().querySelector('.kanban'),
      'restores valid filters and view while dropping obsolete choices');
    const query = recordFilters.querySelector('[type=search]');
    check(query.value === '', 'stored search is ignored');
    query.value = 'temporary search';
    query.dispatchEvent(new Event('input'));
    route('boss');
    route('records');
    check(view().querySelector('.filters input[type=search]').value === '', 'search clears when returning');
    click(view(), '重置筛选');
    const savedFilters = JSON.parse(localStorage.getItem('pm-workbench.records.preferences.mock'));
    check(savedFilters.mode === 'board' && savedFilters.status === '' && savedFilters.overdue === false,
      'reset clears saved filters and keeps view');
    check(view().querySelectorAll('.kanban > .lane').length === 3 && view().querySelectorAll('.lane').length === 5, 'three primary lanes and two accessible statuses');
    const task = [...view().querySelectorAll('.kanban-card')].find(node => node.textContent.includes('核对工装'));
    task.click();
    const drawer = openDialog();
    const inside = drawer.getBoundingClientRect().left + 15;
    function pointer(type, x) {
      drawer.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 20, button: 0, bubbles: true }));
    }
    pointer('pointerdown', inside);
    pointer('click', inside);
    check(drawer.open, 'inside click keeps drawer open');
    if (!window.__testNarrow) {
      pointer('pointerdown', inside);
      pointer('click', 10);
      check(drawer.open, 'drag from drawer does not close it');
      pointer('pointerdown', 10);
      pointer('click', 10);
      check(!drawer.open, 'backdrop click closes drawer');
      task.click();
    }
    click(openDialog(), '追加动态');
    const form = openDialog().querySelector('.inline-update form');
    check(form && document.querySelectorAll('dialog[open]').length === 1, 'inline update opens without nested dialog');
    const clipboard = new DataTransfer();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const png = atob(canvas.toDataURL('image/png').split(',')[1]);
    clipboard.items.add(new File([Uint8Array.from(png, character => character.charCodeAt(0))], 'smoke.png', { type: 'image/png' }));
    form.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
    await waitUntil(() => form.querySelector('.image-button img'), 'clipboard preview');
    const nativeConfirm = window.confirm;
    window.confirm = () => false;
    click(openDialog(), '关闭');
    window.confirm = nativeConfirm;
    check(form.isConnected && openDialog()?.classList.contains('task-drawer'), 'unsaved image keeps drawer open');
    set(form, 'Fact', '冒烟检查：完成到货验证');
    set(form, 'Status_After_Update', 'Done');
    form.elements.Status_After_Update.dispatchEvent(new Event('change'));
    check(form.elements.Progress_After_Update.value === '100', 'status/progress linkage');
    set(form, 'Resource_Name', '模拟报告');
    set(form, 'Link', 'https://example.com/report');
    set(form, 'Parent_Folder_URL', 'https://example.com/folder');
    form.requestSubmit();
    await waitUntil(() => openDialog()?.querySelector('.update-entry h3')?.textContent.includes('冒烟检查'), 'drawer appended update');
    check(openDialog().textContent.includes('模拟报告 · 所在目录'), 'directory relation rendered');
    check(openDialog().querySelector('.update-entry .image-button'), 'saved screenshot preview');
    openDialog().close();
    route('capture');
    click(view(), '新建任务');
    const category = view().querySelector('select[name="Category"]');
    check(category?.required && category.options.length === 17, '16 required task categories');
    check(category.options[1].value === '项目记录' && category.options[16].value === '规格', 'category order');
    check(!category.checkValidity(), 'empty category rejected');
    category.value = 'DOE';
    check(category.checkValidity(), 'standard category accepted');
    click(view(), '新建项目');
    const project = view().querySelector('form');
    set(project, 'Project_Code', 'SMOKE');
    set(project, 'Project_Name', '浏览器验证项目');
    project.requestSubmit();
    await waitUntil(() => get('project-scope').textContent.includes('SMOKE'), 'new project listed');
    route('risk');
    check(view().textContent.includes('核对工装到货时间'), 'risk center includes task signal');
    click(view(), '流转');
    const flow = openDialog().querySelector('form');
    set(flow, 'Fact', '恢复验证');
    set(flow, 'Status_After_Update', 'In Progress');
    flow.requestSubmit();
    await waitUntil(() => !openDialog() && view().textContent.includes('进行中'), 'risk transition');
    route('timeline');
    check(view().textContent.includes('截止日期分布') && view().textContent.includes('里程碑'), 'timeline milestones');
    route('directory');
    check(view().textContent.includes('验证小组') && view().textContent.includes('模拟报告'), 'DRI and resource directory');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    check(openDialog()?.textContent.includes('快捷命令'), 'Ctrl+K');
    openDialog().close();
    if (window.__testNarrow) {
      check(innerWidth < 600, 'expected narrow media query');
      check(document.documentElement.scrollWidth <= innerWidth, 'narrow page overflow');
    }
    check(window.__appErrors.length === 0, window.__appErrors.join('; '));
    output.textContent = 'PASS six views, drawer, screenshot, report directory and shortcut';
  } catch (error) { output.textContent = 'FAIL ' + error.message; }
});

