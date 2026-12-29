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
  function checkStaticResults(root) {
    for (const item of root.querySelectorAll('tbody tr, .panel, .overview-metric, .directory-card, .res-card')) {
      const style = getComputedStyle(item);
      check(style.animationName === 'none' && style.animationDelay === '0s', 'unexpected entry animation');
    }
  }
  try {
    check(get('mode').dataset.kind === 'mock', 'local demo startup');
    checkStaticResults(get('overview'));
    route('notifications');
    check(view().textContent.includes('连接 GAS 后可管理通知规则'), 'notification rules in demo mode');
    check(get('business-toolbar').hidden, 'no duplicate scope controls on rules');
    const { renderNotificationRules } = await import(new URL('src/views/notificationRulesView.js', document.baseURI));
    const testRules = renderNotificationRules({
      mode: 'gas',
      model: {
        allProjects: [{ Project_ID: 'P', Project_Code: 'Demo' }],
        allTasks: new Map([['T', { Project_ID: 'P', Task_ID: 'T', Task_Name: '测试任务' }]]),
        people: [{ DRI_ID: 'D', DRI_Name: '测试', Email_or_Contact: 'demo@example.com' }]
      },
      notificationRules: async () => ({ rules: [{ projectId: 'P', taskId: '', active: true, toIds: ['D'] }] })
    }).content;
    view().append(testRules);
    await waitUntil(() => testRules.querySelector('form'), 'rule editor ready');
    const scope = testRules.querySelector('[name=taskId]');
    scope.value = 'T';
    scope.dispatchEvent(new Event('change'));
    check(testRules.querySelector('.chip-input').disabled && testRules.querySelector('.footer-summary').textContent.includes('主送 1'),
      'inherited recipients are visible and read only');
    testRules.querySelector('[name=active]').click();
    check(!testRules.querySelector('.chip-input').disabled, 'enable dedicated list');
    testRules.remove();
    checkStaticResults(view());
    route('boss');
    check(view().textContent.includes('完成样机检查项初审'), 'boss includes published entry');
    check(!view().textContent.includes('供应商待确认到货时间'), 'boss leaked draft');
    check(view().querySelector('.boss-hero').textContent.includes('任务完成率') &&
      view().querySelector('.boss-scorecard').textContent.includes('平均进度'), 'distinct progress metrics');
    check(view().querySelectorAll('.boss-scorecard').length === 3, 'all projects in brief');
    view().querySelector('.boss-scorecard').click();
    check(view().querySelectorAll('.boss-scorecard').length === 1, 'focus project in brief');
    view().querySelector('.boss-scorecard[aria-pressed=true]').click();
    check(view().querySelectorAll('.boss-scorecard').length === 3, 'restore all projects');
    click(view(), '导出 Excel');
    await waitUntil(() => window.__xlsxWorks === 4, 'xlsx four sheets');
    click(view(), '生成汇报链接');
    check(openDialog().querySelector('input').value.includes('/report.html#v2.'), 'read-only link');
    openDialog().close();
    localStorage.setItem('pm-workbench.records.preferences.mock', JSON.stringify({
      mode: 'board', status: 'Blocked', category: 'obsolete', overdue: true, query: 'obsolete'
    }));
    route('records');
    const recordFilters = view().querySelector('.filters');
    const status = recordFilters.querySelector('[data-filter=status] select');
    const categoryFilter = recordFilters.querySelector('[data-filter=category] select');
    check(status.value === 'Blocked' && categoryFilter.value === '' &&
      recordFilters.querySelector('[type=checkbox]').checked && view().querySelector('.kanban'),
      'restores valid filters and view while dropping obsolete choices');
    const query = recordFilters.querySelector('[type=search]');
    check(query.value === '', 'stored search is ignored');
    query.value = 'temporary search';
    query.dispatchEvent(new Event('input'));
    route('boss');
    route('records');
    check(view().querySelector('.filters input[type=search]').value === 'temporary search', 'search is retained when returning');
    click(view(), '重置筛选');
    check(view().querySelector('.filters input[type=search]').value === '', 'explicit reset clears search');
    const savedFilters = JSON.parse(localStorage.getItem('pm-workbench.records.preferences.mock'));
    check(savedFilters.mode === 'board' && savedFilters.status === '' && savedFilters.overdue === false,
      'reset clears saved filters and keeps view');
    check(view().querySelectorAll('.kanban > .lane').length === 3 && view().querySelectorAll('.lane').length === 5, 'three primary lanes and two accessible statuses');
    click(view(), '表格');
    const search = view().querySelector('.records-task-search input');
    search.value='样机检查项初审';
    search.dispatchEvent(new Event('input'));
    check(view().querySelector('.hit-line mark')?.textContent===search.value,'historical search match');
    view().querySelector('.hit-line').click();
    check(openDialog().querySelector('[data-update-id="MOCK-U02"] mark')?.textContent===search.value,'search focus');
    const searchDrawer = openDialog();
    const drawerClosed = new Promise(resolve => searchDrawer.addEventListener('close', resolve, { once: true }));
    searchDrawer.close();
    await drawerClosed;
    search.value='';
    search.dispatchEvent(new Event('input'));
    const more = view().querySelector('.records-more-filters');
    const advanced = view().querySelector('.records-advanced-filters');
    const firstTop = () => view().querySelector('[data-record-task]').getBoundingClientRect().top;
    const beforeMore = firstTop();
    more.click();
    check(advanced.contains(document.activeElement) && firstTop() === beforeMore, 'more filters opens without shifting tasks');
    const typeFilter = advanced.querySelector('[data-filter=type] select');
    typeFilter.value = 'Milestone';
    typeFilter.dispatchEvent(new Event('change'));
    check(more.textContent.includes('(1)') && view().querySelector('.records-applied').textContent.includes('Milestone'),
      'hidden filter is counted and identified');
    typeFilter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    check(document.activeElement === more && !advanced.offsetWidth, 'Escape restores focus to more filters');
    more.click();
    click(advanced, '重置筛选');
    check(!advanced.offsetWidth && !typeFilter.value && !more.classList.contains('has-filters'), 'reset closes and clears');
    const toggle = get('toggle-sidebar');
    if (toggle.offsetWidth) {
      toggle.click();
      check(get('sidebar').offsetWidth < 90 && get('sidebar').querySelector('[aria-current]').title === '项目记录',
        'compact sidebar retains current route');
      toggle.click();
      check(get('sidebar').offsetWidth > 90, 'expand sidebar');
    }
    const statusFilter = view().querySelector('.records-filters select');
    const inactiveColor = getComputedStyle(statusFilter).color;
    statusFilter.value = 'Blocked';
    statusFilter.dispatchEvent(new Event('change'));
    check(getComputedStyle(statusFilter).color !== inactiveColor && view().querySelectorAll('[data-record-task]').length === 1,
      'applied status is distinct and filters results');
    click(view(), '重置筛选');
    check(statusFilter.value === '' && getComputedStyle(statusFilter).color === inactiveColor, 'reset clears filter emphasis');
    search.focus();
    const table = () => view().querySelector('.records-table');
    table().scrollLeft = 40;
    const left = table().scrollLeft;
    for (const value of ['核', '核对', '核对工装', '']) {
      search.value = value;
      search.dispatchEvent(new Event('input'));
      check(document.activeElement === search && table().scrollLeft === left, 'search focus and horizontal position');
      checkStaticResults(view());
    }
    for (let i = 0; i < 2; i++) {
      const sort = [...table().querySelectorAll('.table-sort')].find(button => button.offsetWidth);
      check(sort, 'visible sort control');
      sort.click();
      const sorted = table().querySelector('th[aria-sort]');
      check(document.activeElement === sorted.querySelector('.table-sort'), 'sort focus');
      check(sorted.getAttribute('aria-sort') === (i ? 'descending' : 'ascending') &&
        getComputedStyle(sorted.querySelector('.table-sort span')).opacity === '1', 'active sort is visible');
      checkStaticResults(view());
    }
    const record = id => view().querySelector('[data-record-task="' + id + '"]');
    const active = record('MOCK-T01');
    check(active.querySelector('.record-id').title === 'MOCK-T01' &&
      active.querySelector('.record-category-name').textContent === 'DOE', 'full record ID and category');
    const title = active.querySelector('.text-button');
    check(title.title === title.textContent && Number(getComputedStyle(title).fontWeight) >= 500, 'readable record title');
    check(active.querySelector('select.record-status').value === 'In Progress', 'inline status control');
    const fills = ['MOCK-T01', 'MOCK-T02', 'MOCK-T03'].map(id => {
      const bar = record(id).querySelector('progress');
      const compact = matchMedia('(max-width: 515px)').matches;
      check(compact ? getComputedStyle(bar).display === 'none' && /\d+%/.test(bar.parentElement.textContent)
        : bar.getBoundingClientRect().height === 4, 'responsive progress indicator');
      return getComputedStyle(bar).getPropertyValue('--record-fill').trim();
    });
    check(fills.every(Boolean) && new Set(fills).size === 3, 'separate active, blocked and complete progress colors');
    check(getComputedStyle(active.querySelector('.record-freshness')).backgroundColor === 'rgba(0, 0, 0, 0)',
      'recent updates have no background');
    const blocked = record('MOCK-T02');
    check(active.querySelector('[data-due="today"] .record-due-label')?.textContent === '今日',
      'due today has a visible label');
    check(blocked.querySelector('[data-due="normal"] .record-due-label')?.textContent === '逾期' &&
      blocked.querySelector('time').dateTime === blocked.querySelector('time').textContent,
      'blocked status takes priority without hiding overdue date');
    check(record('MOCK-T03').querySelector('[data-due="closed"]') &&
      record('MOCK-T03').querySelector('.record-freshness').textContent === '暂无动态',
      'closed record without updates has no follow-up reminder');
    const add = active.querySelector('.record-add');
    // The latest-update column is hidden at compact breakpoints; the drawer action is tested below.
    if (add.offsetWidth) {
      add.focus();
      check(document.activeElement === add && getComputedStyle(add).opacity === '1', 'keyboard access to add update');
    }
    click(view(), '看板');
    const task = [...view().querySelectorAll('.kanban-card')].find(node => node.textContent.includes('核对工装'));
    task.click();
    check(getComputedStyle(openDialog()).animationName === 'none', 'drawer opens without a slide');
    for (const key of ['ArrowDown', 'ArrowUp']) {
      const previous = view().querySelector('.record-selected');
      document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      check(previous !== view().querySelector('.record-selected'), 'keyboard task switch');
      check(getComputedStyle(openDialog()).animationName === 'none', 'no slide when switching tasks');
      checkStaticResults(openDialog());
    }
    const drawer = openDialog();
    check(drawer.querySelector('.task-details').lastElementChild.matches('.task-archive') && drawer.querySelector('.task-archive button').textContent==='导出 PDF','task PDF at drawer bottom');
    for(const label of ['编辑任务','挂接报告','编辑任务图片']){
      click(drawer.querySelector('.drawer-task-actions'),label);
      const sheet=openDialog();
      check(sheet!==drawer && sheet.scrollWidth<=sheet.clientWidth+1,label+' width');
      const submit=sheet.querySelector('.dialog-actions .primary');
      check(submit && submit.getBoundingClientRect().bottom<=sheet.getBoundingClientRect().bottom,label+' visible save');
      sheet.close();
    }
    check(drawer.querySelector('.latest-update h2')?.textContent === '最新动态' &&
      !drawer.querySelector('.history-heading'), 'single update has no empty history section');
    const inside = drawer.getBoundingClientRect().left + 15;
    function pointer(type, x) {
      const target = drawer.matches(':modal') || x === inside ? drawer : document.querySelector('main');
      target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 20, button: 0, bubbles: true }));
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
    const originalSearch = view().querySelector('.records-task-search input');
    const untouchedTitle = record('MOCK-T01');
    openDialog().querySelector('.drawer-task-more').open = true;
    check(form && document.querySelectorAll('dialog[open]').length === 1, 'inline update opens without nested dialog '+window.__appErrors.join(' '));
    const star = area => openDialog().querySelector(area + ' .attention-star');
    async function toggleStar(area, expected) {
      const icon = star(area);
      check(icon?.getAttribute('aria-pressed') === String(!expected) && !icon.disabled, 'initial star ' + area);
      icon.click();
      await waitUntil(() => star(area)?.getAttribute('aria-pressed') === String(expected) && !star(area).disabled, 'toggle ' + area);
    }
    check(form.elements.Publish_Status.value==='Published','drawer defaults to published');
    check(!form.elements.Project_ID.offsetWidth&&!form.elements.Task_ID.offsetWidth,'hide duplicate context');
    check(form.elements.Fact.offsetWidth>form.clientWidth*.85 && !form.elements.Impact.offsetWidth,'full width fact');
    const compactWidth=()=>form.scrollWidth<=form.clientWidth+2;
    check(compactWidth(),'compact drawer width '+[form.scrollWidth,form.clientWidth]);
    click(form,'影响评估');
    check(form.elements.Impact.offsetWidth,'expand assessment');
    form.elements.Impact.value='模拟影响';
    form.elements.Impact.dispatchEvent(new Event('input',{bubbles:true}));
    click(form,'影响评估 · 已填');
    check(!form.elements.Impact.offsetWidth && new FormData(form).get('Impact')==='模拟影响','fold keeps text');
    click(form,'报告链接');
    check(form.elements.Link.offsetWidth && compactWidth(),'open report');
    click(form,'报告链接');
    const progressSlider=form.querySelector('input[type=range]');
    for(const [input,expected] of [['45.72','46'],['45.12','45'],['0','0'],['100','100']]){
      progressSlider.value=input;
      progressSlider.dispatchEvent(new Event('input',{bubbles:true}));
      check(form.elements.Progress_After_Update.value===expected,'integer progress '+input);
    }
    set(form, 'Fact', '保留输入');
    await toggleStar('.drawer-task-actions', true);
    await toggleStar('.latest-update', true);
    check(form.isConnected && form.elements.Fact.value === '保留输入', 'star preserves unsaved draft');
    await toggleStar('.drawer-task-actions', false);
    check(star('.latest-update').getAttribute('aria-pressed') === 'true', 'update attention is independent');
    const clipboard = new DataTransfer();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const png = atob(canvas.toDataURL('image/png').split(',')[1]);
    clipboard.items.add(new File([Uint8Array.from(png, character => character.charCodeAt(0))], 'smoke.png', { type: 'image/png' }));
    form.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
    await waitUntil(() => form.querySelector('.image-button img'), 'clipboard preview');
    check(form.querySelector('.drop-zone').offsetWidth,'paste reveals image');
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
    await waitUntil(() => openDialog()?.querySelector('.update-entry [data-kind="fact"] p')?.textContent.includes('冒烟检查'), 'drawer appended update');
    const past = openDialog().querySelector('.past-update');
    check(originalSearch.isConnected && untouchedTitle.isConnected, 'update preserves filters and other task controls');
    check(openDialog().querySelector('.drawer-task-more').open, 'refresh preserves expanded task details');
    check(openDialog().querySelectorAll('.latest-update').length === 1 &&
      past?.textContent.includes('供应商待确认到货时间') && past.getClientRects().length &&
      past.querySelectorAll('.update-actions > button').length === 3 && past.querySelector('.update-pencil'),
      'previous update stays visible with all actions');
    check(star('.past-update').title.includes('草稿') && star('.latest-update').getAttribute('aria-pressed') === 'false',
      'history star remains attached to the original draft');
    await toggleStar('.past-update', false);
    await toggleStar('.latest-update', true);
    check(star('.latest-update').nextElementSibling.matches('.update-pencil'), 'star next to pencil');
    await toggleStar('.latest-update', false);
    {
      const d=openDialog(),entry=d.querySelector('.past-update'),key=entry.dataset.updateId;
      const grip=d.querySelector('.drawer-resize');
      const width=()=>Number(grip.getAttribute('aria-valuenow'));
      const readWidth=grip&&width();
      if(grip&&!view().querySelector('.records-table'))click(view(),'表格');
      d.scrollTop+=entry.getBoundingClientRect().top-innerHeight*.45;
      const beforeEdit=entry.getBoundingClientRect().top;
      const cards=[...d.querySelectorAll('.past-update')];
      cards.forEach((card,i)=>{
        const line=getComputedStyle(card,'::before');
        if(i===cards.length-1)check(line.content==='none','timeline ends at last node');
        else {
          const spacing=cards[i+1].getBoundingClientRect().top-card.getBoundingClientRect().top;
          check(Math.abs(parseFloat(line.height)-spacing)<2,'continuous timeline');
        }
      });
      entry.querySelector('.update-pencil').click();
      const anchored=()=>Math.abs(entry.getBoundingClientRect().top-beforeEdit)<2;
      check(anchored(),'history stays in place on click');
      await new Promise(resolve=>setTimeout(resolve,330));
      check(anchored(),'history stays in place after entering edit mode '+beforeEdit+' -> '+entry.getBoundingClientRect().top);
      const edit=entry.querySelector('.update-editor');
      check(edit&&openDialog()===d&&d.classList.contains('drawer-editing'),'history inline');
      if(grip){
        check(width()===readWidth,'reading and editing share drawer width');
        grip.setPointerCapture=()=>{};
        grip.dispatchEvent(new PointerEvent('pointerdown',{button:0,clientX:100}));
        grip.dispatchEvent(new PointerEvent('pointermove',{clientX:65}));
        grip.dispatchEvent(new PointerEvent('lostpointercapture'));
        check(width()>readWidth && localStorage.getItem('pm.drawer.edit')===String(width()),'persist resized drawer width');
      }
      for(const name of ['Impact','Next_Step']){
        const input=edit.elements[name],panel=input.closest('label');
        const toggle=edit.querySelector('[aria-controls="'+panel.id+'"]');
        check(panel.hidden===!input.value.trim(),name+' initial');
        const initial=panel.hidden,value=input.value;
        toggle.click();check(panel.hidden!==initial,name+' toggle');
        toggle.click();check(panel.hidden===initial&&input.value===value,name+' retain');
      }
      const field=edit.elements.Fact;
      field.value='编辑历史验证';field.dispatchEvent(new Event('input',{bubbles:true}));
      await toggleStar('.latest-update',true);
      check(field.isConnected&&field.value==='编辑历史验证','refresh protects history');
      field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true,cancelable:true}));
      await waitUntil(()=>!edit.isConnected,'save history');
      check(openDialog()===d&&d.querySelector('.past-update').textContent.includes('编辑历史验证')&&d.querySelector('.past-update').dataset.updateId===key,'save matching row');
      if(grip){
        const resizedWidth = Number(localStorage.getItem('pm.drawer.edit'));
        check(width()===resizedWidth,'reading retains resized drawer width');
        d.querySelector('.past-update .update-pencil').click();
        check(width()===resizedWidth,'editing retains resized drawer width');
        grip.dispatchEvent(new MouseEvent('dblclick'));
        check(!localStorage.getItem('pm.drawer.edit') && width()===readWidth,'reset shared drawer width');
        click(d.querySelector('.update-editor'),'取消编辑');
      }
      await toggleStar('.latest-update',false);
    }
    for(const [label,field] of [['编辑动态图片','Image_Description'],['挂接动态报告','Link'],['编辑资源','Resource_Name']]){
      const shell=openDialog();
      click(shell.querySelector('.update-entry .linked-resource-folder').closest('.update-entry'),label);
      const form=shell.querySelector('.editing-entry form');
      check(openDialog()===shell && form?.elements[field],label+' inline '+window.__appErrors.join(';')+' '+form?.textContent.slice(0,60)+' '+openDialog()?.className);
      click(form,'取消编辑');
    }
    const folder = openDialog().querySelector('.update-entry .linked-resource-folder');
    check(folder?.href === 'https://example.com/folder' && folder.getAttribute('aria-label').includes('模拟报告'),
      'directory relation rendered');
    check(openDialog().querySelector('.update-entry .image-button'), 'saved screenshot preview');
    openDialog().close();
    route('capture');
    check(get('business-toolbar').hidden, 'capture owns the project selector');
    click(view(), '追加动态');
    const draftFact = view().querySelector('[name=Fact]');
    const publication=draftFact.form.elements.Publish_Status;
    check(publication.value==='Published','quick entry defaults to published');
    publication.value='Draft';
    publication.dispatchEvent(new Event('change',{bubbles:true}));
    const draftText = '保留未提交的输入〔ITM-152｜Breeze〕';
    draftFact.value = draftText;
    draftFact.dispatchEvent(new Event('input', { bubbles: true }));
    click(view(), '新建任务');
    click(view(), '追加动态');
    check(view().querySelector('[name=Fact]').value === draftFact.value &&
      view().querySelector('.capture-hint').textContent.includes('团队内部'), 'retain draft across capture tabs');
    const draft=draftFact.form;
    set(draft,'Project_ID','MOCK-P01');
    draft.elements.Project_ID.dispatchEvent(new Event('change',{bubbles:true}));
    set(draft,'Task_ID','MOCK-T01');
    draft.elements.Task_ID.dispatchEvent(new Event('change',{bubbles:true}));
    check(draft.querySelector('.save-impact').textContent.includes('编辑成员可见'),'internal visibility');
    draftFact.value = draftText;
    draftFact.dispatchEvent(new Event('input', { bubbles: true }));
    await waitUntil(() => draft.querySelector('.personal-note small').textContent.includes('已自动保存至本机'), 'automatic local draft');
    route('boss');
    route('capture');
    const reopened = view().querySelector('[name=Fact]').form;
    set(reopened,'Project_ID','MOCK-P01');
    reopened.elements.Project_ID.dispatchEvent(new Event('change',{bubbles:true}));
    set(reopened,'Task_ID','MOCK-T01');
    reopened.elements.Task_ID.dispatchEvent(new Event('change',{bubbles:true}));
    await waitUntil(() => reopened.querySelector('.personal-note button:not([hidden])')?.textContent === '恢复草稿', 'local draft ready to restore');
    click(reopened,'恢复草稿');
    check(reopened.elements.Fact.value===draftText && new FormData(reopened).get('Fact')===draftText &&
      reopened.querySelector('.pg-reference-material')?.textContent==='Breeze','recover local draft with material reference');
    reopened.querySelector('.progress-guide').open=true;
    reopened.querySelector('.progress-guide button').click();
    check(reopened.elements.Progress_After_Update.value==='10'&&reopened.querySelector('.save-impact').textContent.includes('10%'),'progress preview');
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
    click(view(), '截止日期');
    check(view().textContent.includes('截止日期分布') && view().textContent.includes('里程碑'), 'timeline milestones');
    route('dri');
    checkStaticResults(view());
    check(view().textContent.includes('验证小组') && !view().textContent.includes('模拟报告'), 'separate DRI directory');
    const driQuery = view().querySelector('.directory-search input');
    driQuery.value = '采购';
    driQuery.dispatchEvent(new Event('input'));
    check(view().querySelectorAll('.directory-person').length === 1, 'DRI name search');
    click(view(), '任务矩阵');
    check(view().querySelectorAll('.directory-matrix tbody tr').length === 1, 'matrix retains DRI search');
    click(view(), '重置');
    const overdueSort = view().querySelectorAll('.directory-matrix th button')[4];
    overdueSort.click();
    check(view().querySelector('.directory-matrix [aria-sort=descending]'), 'sort matrix by overdue');
    click(view(), '卡片');
    const scopePicker = get('project-scope');
    scopePicker.value = 'MOCK-P03';
    scopePicker.dispatchEvent(new Event('change'));
    click(view(), '验证小组');
    check(openDialog().querySelectorAll('.dri-task').length === 1, 'DRI drawer follows project scope');
    openDialog().querySelectorAll('.tabs button')[1].click();
    check(openDialog().querySelectorAll('.dri-task').length === 2, 'all projects in DRI drawer');
    [...openDialog().querySelectorAll('.dri-task')].find(item => item.textContent.includes('确认样机测试项')).click();
    check(openDialog().textContent.includes('完成样机检查项初审'), 'cross-project task includes its own updates');
    openDialog().close();
    scopePicker.value = '';
    scopePicker.dispatchEvent(new Event('change'));
    route('resources');
    checkStaticResults(view());
    check(view().textContent.includes('模拟报告') && !view().textContent.includes('负荷矩阵'), 'separate resource directory');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    check(openDialog()?.textContent.includes('快捷命令'), 'Ctrl+K');
    openDialog().close();
    if (window.__testNarrow) {
      const toggle = get('toolbar-toggle');
      toggle.click();
      check(get('toolbar-actions').getBoundingClientRect().width > 0, 'compact toolbar exposes actions');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      check(toggle.getAttribute('aria-expanded') === 'false', 'compact toolbar closes with Escape');
      check(innerWidth < 600, 'expected narrow media query');
      check(document.documentElement.scrollWidth <= innerWidth, 'narrow page overflow');
    }
    route('records');
    click(view(), '表格');
    record('MOCK-T01').querySelector('.text-button').click();
    for (const enabled of [true, false]) {
      click(openDialog(), '编辑任务');
      const form = openDialog().querySelector('form');
      const watch = form.elements.Boss_Attention;
      check(watch.checked !== enabled, 'task attention initial value');
      watch.click();
      form.requestSubmit();
      await waitUntil(() => !form.closest('dialog[open]'), 'save task flag');
      openDialog()?.close();
      route('boss');
      check(Boolean(view().querySelector('.boss-watch')) === enabled, 'watch list follows task flag');
      check(view().querySelector('.boss-decisions').textContent.includes('完成样机检查项初审'), 'flagged update remains independent');
      if (enabled) {
        check(document.documentElement.scrollWidth <= innerWidth, 'watch list fits viewport');
        click(view().querySelector('.boss-watch'), '确认样机测试项');
        check(star('.drawer-task-actions').getAttribute('aria-pressed') === 'true', 'watched task opens in drawer');
        await toggleStar('.latest-update', false);
        check(star('.drawer-task-actions').getAttribute('aria-pressed') === 'true', 'task stays watched');
        await toggleStar('.latest-update', true);
      }
    }
    check(window.__appErrors.length === 0, window.__appErrors.join('; '));
    output.textContent = 'PASS workbench views, search, motion, drawer, screenshot, report directory and shortcut';
  } catch (error) { output.textContent = 'FAIL ' + error.message; }
});

