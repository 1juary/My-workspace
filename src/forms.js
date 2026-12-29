import {permitted} from './access.js';
import {scheduleReason} from './schedule.js';
import { personalNote } from './drafts.js';
import { explainSave, progressGuide, similarHint } from './guide.js';
import { picker, reminderData } from './activity.js';
import { fileMark } from './resourceIcons.js';
import { STATUS, STATUS_LABEL, TASK_TYPES, UPDATE_TYPES, RESOURCE_TYPES, RELATION_TYPES, today, percent, yes } from './model.js';
import { imagePicker } from './attachments.js';
import { button, el, field } from './ui.js';

const optionNames = {
  Action:'行动项', Deliverable:'交付物', High:'高', Medium:'中', Low:'低',
  Presentation:'演示文稿', Section:'章节', Spreadsheet:'电子表格', Folder:'文件夹',
  Wiki:'知识库', Document:'文档', WebPage:'网页', Image:'图片',
  'Project File':'项目文件', Reference:'参考资料', 'Client Doc':'客户文档',
  Input:'输入资料', Output:'输出成果', Attachment:'附件', Evidence:'佐证材料',
  Progress:'进展',Risk:'风险',Blocker:'阻塞',Decision:'决策',Milestone:'里程碑',General:'一般'};
const localized = keys => keys.map(key => [key,optionNames[key] || key]);
const updateOptions = localized(UPDATE_TYPES);
const selectStatus = STATUS.map(status => [status, STATUS_LABEL[status]]);
const none = (text = '请选择') => ['', text];
const priorities = ['High', 'Medium', 'Low'];
const projectStatus = ['正常', '风险', '延期', '暂停', '关闭'];
const schemaName = { Project: 'registerProject', Task: 'createTask', Update: 'createUpdate' };

function resourceFields(kind, required = false) {
  const group = el('fieldset', '', 'form-grid resource-fields');
  group.append(el('legend', required ? '关联资源' : '报告与目录链接'));
  const fields = [
    field('资源名称', 'Resource_Name', { required, maxLength: 1000 }),
    field('资源类型', 'Resource_Type', { choices: localized(RESOURCE_TYPES), value: 'Document' }),
    field('报告文件 URL', 'Link', { type: 'url' }),
    field('所在目录 URL', 'Parent_Folder_URL', { type: 'url' }),
    field('关联类型', 'Relation_Type', { choices: localized(RELATION_TYPES[kind]), value: RELATION_TYPES[kind][0] })
  ];
  group.append(...fields.map(control => control.wrapper));
  function read(data) {
    const report = String(data.get('Link') || '').trim();
    const folder = String(data.get('Parent_Folder_URL') || '').trim();
    const name = String(data.get('Resource_Name') || '').trim();
    if (!report && !folder && !required && !name) return undefined;
    if (!report && !folder) throw new Error('请填写报告文件或所在目录链接');
    if (!name) throw new Error('请填写资源名称');
    for (const value of [report, folder].filter(Boolean)) {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('报告与目录需要 HTTP(S) 链接');
    }
    return { Resource_Name: name, Resource_Type: data.get('Resource_Type'), Relation_Type: data.get('Relation_Type'),
      Link: report, Parent_Folder_URL: folder };
  }
  return { group, read };
}

function submitForm(form, caption, submit) {
  const error = el('p', '', 'error');
  error.setAttribute('role', 'alert');
  const send = el('button', caption, 'primary');
  send.type = 'submit';
  const actions = el('div', '', 'dialog-actions');
  actions.append(send);
  form.append(error, actions);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (send.disabled) return;
    send.disabled = true;
    error.textContent = '';
    form.inert=true;
    try { await submit(new FormData(form)); }
    catch (errorValue) { error.textContent = errorValue.message || '保存失败'; }
    finally { form.inert=false; send.disabled = false; }
  });
}

export function attachForm(kind, id, submit, ctx) {
  const form = el('form');
  const fields = resourceFields(kind, true);
  const owner=ctx?.snapshot.data[kind==='Update'?'Update_Log':kind+'_Master']?.find(x=>x[kind+'_ID']===id);
  const choices=(ctx?.model.resources||[]).filter(r=>!r.Is_Resource_Companion&&(r.Scope==='Global'||r.Owner_Project_ID===owner?.Project_ID));
  const existing=field('从资源库选择','existing',{choices:[['','手动填写链接'],...choices.map(r=>[r.Resource_ID,r.Resource_Name+' · '+r.Resource_Type])]});
  form.append(existing.wrapper,fields.group);
  existing.input.onchange=()=>{
    for(const control of fields.group.querySelectorAll('input,select')){
      if(control.name==='Relation_Type')continue;
      control.disabled=!!existing.input.value;control.closest('label').hidden=control.disabled;
    }
  };
  submitForm(form, '保存资源', data => submit('attachResource', {
    ownerType: kind, ownerId: id, resource: data.get("existing")?{Resource_ID:data.get("existing"),Relation_Type:data.get("Relation_Type")}:fields.read(data)
  }));
  return form;
}

export function updateEditor(update, submit, activity, member, ctx) {
  const form = el('form', '', 'update-editor');
  const controls = [
    field('日期', 'Update_Date', { type: 'date', value: update.Update_Date || '', required: Boolean(update.Update_Date) }),
    field('动态类型', 'Update_Type', { choices: updateOptions, value: update.Update_Type }),
    field('发布状态', 'Publish_Status', { choices: [['Draft', '团队内部'], ['Published', '已发布']], value: update.Publish_Status }),
    field('客观事实', 'Fact', { type: 'textarea', value: update.Fact || '', required: true, maxLength: 10000 }),
    field('影响评估', 'Impact', { type: 'textarea', value: update.Impact || '', maxLength: 10000 }),
    field('下一步行动', 'Next_Step', { type: 'textarea', value: update.Next_Step || '', maxLength: 10000 }),
    field('BOSS 关注 · 本条动态', 'Boss_Attention', { type: 'checkbox', value: yes(update.Boss_Attention) })
  ];
  const metadata = el('div','','update-meta');
  metadata.append(...controls.slice(0,3).map(c=>c.wrapper));
  form.append(metadata,...controls.slice(3).map(c=>c.wrapper));
  picker(form,activity,()=>update.Project_ID,()=>update.Task_ID);
  function read(data, name) {
    return name === 'Boss_Attention' ? data.has(name) : String(data.get(name) ?? '').trim();
  }
  if(!permitted(member,'boss')){controls.at(-1).wrapper.hidden=true;controls.at(-1).input.disabled=true;}
  const initial = new Map(controls.map(({ input }) => [
    input.name, input.type === 'checkbox' ? !input.disabled && input.checked : input.value.trim()
  ]));
  submitForm(form, '保存修改', async data => {
    const changes = {};
    const baseUpdate = {};
    for (const { input: { name } } of controls) {
      const value = read(data, name);
      if (value === initial.get(name)) continue;
      changes[name] = value;
      baseUpdate[name] = update[name] ?? '';
    }
    Object.assign(changes,reminderData(data));
    if (Object.keys(changes).length) {
      await submit('editUpdate', { Update_ID: update.Update_ID, Task_ID: update.Task_ID, baseUpdate, ...changes },await form.draftTicket?.());
    } else {
      await submit();
    }
  });
  if(ctx)personalNote(form,ctx,null,update);
  explainSave(form);
  return form;
}

export function captureForm(ctx, kind, options = {}) {
  const { model, snapshot, submit } = ctx;
  const { task, projectId, risk, folder, projectCode, editing = false, defaultImage, onSaved = () => {} } = options;
  const form = el('form', '', 'capture-form');
  const fields = el('div', '', 'form-grid');
  const values = [];
  const add = (label, name, config) => {
    values.push(name);
    const control = field(label, name, config);
    fields.append(control.wrapper);
    return control.input;
  };
  let project;
  let taskSelect;
  let parentSelect;
  let status;
  let progress;
  let appliedStatus = 'Not Started';
  const originalStatus = task?.Status || '';
  if (kind !== 'Project') {
    project = add('项目', 'Project_ID', { required: true, choices: [none(), ...model.allProjects.map(row => [row.Project_ID, row.Project_Code + ' · ' + row.Project_Name])],
      value: task?.Project_ID || projectId || ctx.scope || (model.allProjects.length === 1 ? model.allProjects[0].Project_ID : '') });
    if (task || risk?.flow) project.disabled = true;
  }
  if (kind === 'Project') {
    add('项目代号', 'Project_Code', { required: true, maxLength: 120, value: projectCode || '' });
    if (folder) fields.append(el('p', 'Drive 目录 · ' + folder.folderName, 'muted'));
    add('项目名称', 'Project_Name', { maxLength: 1000 });
    add('客户', 'Customer', { maxLength: 1000 });
    add('项目负责人', 'Project_Owner', { maxLength: 1000 });
    add('项目阶段', 'Project_Phase', { maxLength: 1000 });
    add('项目状态', 'Project_Status', { choices: projectStatus, value: '正常' });
    add('计划开始', 'Planned_Start_Date', { type: 'date' });
    add('目标日期', 'Target_Date', { type: 'date' });
  } else if (kind === 'Task') {
    add('任务名称', 'Task_Name', { required: true, value: task?.Task_Name, maxLength: 1000 });
    add('类型', 'Task_Type', { choices: localized(TASK_TYPES), value: task?.Task_Type || 'Action' });
    if (!editing) parentSelect = add('父任务', 'Parent_Task_ID', { choices: [none('无')] });
    const category = task?.Category || '';
    const choices = [none('请选择分类'), ...model.categories];
    const legacy = category && !model.categories.includes(category);
    if (legacy) choices.push([category, category + '（历史分类）']);
    const categorySelect = add('分类', 'Category', { choices, value: category, required: true });
    if (legacy) categorySelect.selectedOptions[0].disabled = true;
    const dri = add('负责人', 'DRI', { value: task?.DRI || '', maxLength: 1000 });
    const list = el('datalist');
    list.id = 'dri-options-' + crypto.randomUUID();
    for (const person of model.people) {
      const option = el('option');
      option.value = person.DRI_Name;
      list.append(option);
    }
    form.append(list);
    dri.setAttribute('list', list.id);
    add('协作人员', 'Collaborators', { value: task?.Collaborators || '', maxLength: 1000 });
    add('优先级', 'Priority', { choices: localized(priorities), value: task?.Priority || 'Medium' });
    add('开始日期', 'Start_Date', { type: 'date', value: task?.Start_Date || '' });
    add('截止日期', 'Due_Date', { type: 'date', value: task?.Due_Date || '' });
    status = add('状态', 'Status', { choices: selectStatus, value: originalStatus || 'Not Started' });
    progress = add('进度（%）', 'Progress', { type: 'number', min: 0, max: 100, step: 'any', value: percent(task?.Progress) });
    const watch = add('BOSS 关注 · 持续跟踪任务', 'Boss_Attention', { type: 'checkbox', value: yes(task?.Boss_Attention) });
    watch.disabled = ctx.mode === 'gas' && !snapshot.taskBossAttention;
    watch.parentElement.append(el('small', watch.disabled ? '请先更新 GAS 并刷新数据' :
      '汇报和分享链接将展示任务、负责人、进度及最新已发布摘要。', 'muted'));
  } else {
    taskSelect = add('关联任务', 'Task_ID', { choices: [none('项目级动态')] });
    if (task || risk?.flow) taskSelect.disabled = true;
    const kindField = add('动态类型', 'Update_Type', { choices: updateOptions, value: risk?.type || 'Progress' });
    if (risk) kindField.disabled = true;
    add('日期', 'Update_Date', { required: true, type: 'date', value: today() });
    const fact = add('客观事实', 'Fact', { type: 'textarea', required: true, maxLength: 10000, value: options.mailQuote || risk?.fact || '' });
    if (risk?.flow && !task) fact.readOnly = true;
    add('影响评估', 'Impact', { type: 'textarea', value: risk?.impact || '', maxLength: 10000 });
    add('下一步行动', 'Next_Step', { type: 'textarea', value: risk?.next || '', maxLength: 10000 });
    status = add('更新后状态', 'Status_After_Update', { choices: [none('保持现状'), ...selectStatus] });
    progress = add('更新后进度（%）', 'Progress_After_Update', { type: 'number', min: 0, max: 100, step: 'any' });
    add('发布状态', 'Publish_Status', { choices: [['Draft', '团队内部'], ['Published', '已发布']], value: options.mailQuote?'Draft':'Published' });
    add('BOSS 关注 · 本条动态', 'Boss_Attention', { type: 'checkbox' });
  }
  function setTaskChoices() {
    const control = taskSelect || parentSelect;
    if (!control) return;
    const candidates = [...model.allTasks.values()].filter(row => row.Project_ID === project.value);
    control.replaceChildren(new Option(taskSelect ? '项目级动态' : '无', ''),
      ...candidates.map(row => new Option(row.Task_Name, row.Task_ID)));
    if (task) control.value = task.Task_ID;
  }
  let startingProgress = '';
  function resetUpdateProgress() {
    const linked = model.allTasks.get(taskSelect.value);
    startingProgress = linked ? String(percent(linked.Progress)) : '';
    progress.dataset.start=startingProgress;
    progress.value = status.value === 'Done' ? '100' : startingProgress;
    progress.dispatchEvent(new Event('input'));
  }
  project?.addEventListener('change', () => {
    setTaskChoices();
    if (taskSelect) resetUpdateProgress();
  });
  setTaskChoices();
  if (taskSelect) {
    resetUpdateProgress();
    taskSelect.addEventListener('change', resetUpdateProgress);
  }
  status?.addEventListener('change', () => {
    if (status.value === 'Done') { progress.value = 100; progress.readOnly = true; }
    else {
      if (appliedStatus === 'Done') progress.value = kind === 'Task' ? 0 : startingProgress;
      progress.readOnly = false;
    }
    appliedStatus = status.value;
  });
  if (status) {
    appliedStatus = status.value;
    if (status.value === 'Done') { progress.value = 100; progress.readOnly = true; }
  }
  if (progress) {
    const slider = el('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.step = '1';
    slider.setAttribute('aria-label', '调整进度百分比');
    const sync = () => { slider.value = progress.value || '0'; slider.disabled = progress.readOnly; };
    progress.addEventListener('input', sync);
    status.addEventListener('change', sync);
    slider.addEventListener('input', () => { progress.value = slider.value; });
    progress.after(slider);
    sync();
  }
  const image = kind === 'Project' ? null : imagePicker(editing?task?.Image_URL:'',editing&&ctx.fetchDrawerImage?(url=>ctx.fetchDrawerImage('Task',task.Task_ID,url)):null);
  form.acceptImage = file => image?.accept(file);
  if (image && defaultImage) void image.accept(defaultImage);
  if (image) {
    const description = el('details', '', 'optional-fields');
    description.append(el('summary', '图片描述（可选）'), field('图片描述', 'Image_Description', { type: 'textarea', maxLength: 2000 }).wrapper);
    image.zone.append(description);
    const destination = el('p', '', 'muted');
    const updateDate = fields.querySelector('[name=Update_Date]');
    function showDestination() {
      const code = model.projectById.get(project.value)?.Project_Code;
      const month = (updateDate?.value || today()).slice(0, 7);
      destination.textContent = code ? (snapshot.workbenchStorage ? 'PM-Workbench/03. Attachments/' + code + '/' : code + '/00_PM_Attachments/') + (kind === 'Task' ? 'Tasks' : 'Updates/' + month) : '选择项目后显示图片保存路径';
    }
    project.addEventListener('change', showDestination);
    updateDate?.addEventListener('change', showDestination);
    showDestination();
    image.zone.prepend(destination);
    form.addEventListener('paste', event => {
      const file = [...(event.clipboardData?.files || [])].filter(item => item.type.startsWith('image/'));
      if (file.length) { event.preventDefault(); event.stopPropagation(); void image.accept(file); }
    });
  }
  const resources = resourceFields(kind);
  const intro=kind==='Update'?'记录已有事项的进展、问题或结论。未选任务时，记录归属项目。':
    kind==='Task'?(editing?'修改任务分工与计划。过程进展请用「追加动态」。':'为需要持续跟踪的事项指定负责人和完成目标。'):'为一组相关任务建立项目。';
  form.append(el('small',intro,'form-intro'),fields);
  if(taskSelect) picker(form,snapshot.activity,()=>project.value,()=>taskSelect.value);
  if (image) form.append(image.zone);
  const extras = el('details', '', 'optional-fields');
  extras.append(el('summary', '附加报告和目录链接（可选）'), resources.group);
  form.append(extras);
  if(!permitted(ctx.member,'boss')&&form.elements.Boss_Attention){
    form.elements.Boss_Attention.disabled=true;
    form.elements.Boss_Attention.closest('label').hidden=true;
  }
  const trackDates=editing && task?.Due_Date && snapshot.activity?.guide?.plans;
  if(trackDates)scheduleReason(form,task);
  const initialValues = editing ? new FormData(form) : null;
  submitForm(form, '保存', async data => {
    const payload = {};
    for (const name of values) {
      const value = data.get(name);
      if (value !== null) payload[name] = typeof value === 'string' ? value.trim() : value;
    }
    if (kind === 'Project' && (!payload.Project_Code || /^[._]/.test(payload.Project_Code) ||
        /[\\/]/.test(payload.Project_Code) || payload.Project_Code === '00_PM_Attachments')) {
      throw new Error('请输入可用作目录名称的项目代号');
    }
    if (folder) payload.Drive_Root_Folder_ID = folder.folderId;
    if (project) payload.Project_ID = project.value;
    if (kind === 'Update') {
      payload.Task_ID = taskSelect.value;
      Object.assign(payload,reminderData(data));
      if (status.value !== 'Done' && payload.Progress_After_Update !== '' &&
          startingProgress !== '' && Number(payload.Progress_After_Update) === Number(startingProgress)) {
        delete payload.Progress_After_Update;
      }
      payload.Update_Type = risk?.type || payload.Update_Type;
      payload.Boss_Attention = data.has('Boss_Attention');
      if (!payload.Fact) throw new Error('请填写事实');
      if (risk?.flow && !payload.Status_After_Update) throw new Error('请选择流转后的状态');
    }
    if (kind === 'Task') {
      if (!form.elements.Boss_Attention.disabled) payload.Boss_Attention = data.has('Boss_Attention');
      if (!model.categories.includes(payload.Category)) throw new Error('请从分类下拉框选择有效分类');
      if (!payload.Task_Name) throw new Error('请填写任务名称');
      if (payload.Start_Date && payload.Due_Date && payload.Start_Date > payload.Due_Date) throw new Error('截止日期不得早于开始日期');
      if (editing) {
        delete payload.Project_ID;
        payload.Task_ID = task.Task_ID;
      }
    }
    for (const key of ['Progress', 'Progress_After_Update']) {
      if (payload[key] === '') delete payload[key];
      else if (payload[key] !== undefined) payload[key] = Number(payload[key]) / 100;
    }
    if (initialValues) {
      for (const name of values) {
        if (name === 'Project_ID' || !Object.hasOwn(payload, name)) continue;
        const before = initialValues.get(name);
        const normalized = name === 'Boss_Attention' ? initialValues.has(name) :
          name === 'Progress' ? Number(before) / 100 : before?.trim();
        if (payload[name] === normalized) delete payload[name];
      }
    }
    if(trackDates && payload.Due_Date!==undefined){
      const reason=String(data.get('Schedule_Reason')||'').trim();
      if((!payload.Due_Date||payload.Due_Date>task.Due_Date)&&!reason)throw new Error('请填写截止日期调整原因');
      if(reason)payload.Schedule_Reason=reason;
    }
    const linked = editing ? task : model.allTasks.get(payload.Task_ID);
    if (linked && (editing || payload.Status_After_Update || payload.Progress_After_Update !== undefined)) {
      payload.expectedVersion = Number(linked.Record_Version || 0);
      payload.expectedRevision = snapshot.taskRevisions[linked.Task_ID];
      payload.baseTask = Object.fromEntries([
        'Project_ID', 'Task_Name', 'Category', 'DRI', 'Collaborators', 'Start_Date', 'Due_Date',
        'Task_Type', 'Priority', 'Status', 'Progress', 'Sort_Order', 'Completion_Date', 'Boss_Attention'
      ].map(key => [key, linked[key] ?? '']));
    }
    Object.assign(payload, image?.read());
    if (payload.imageBase64) payload.Image_Description = data.get("Image_Description") || (editing?task?.Image_Description:"") || "";
    const attached = resources.read(data);
    if (attached) payload.attachedResource = attached;
    if (editing && !Object.keys(payload).some(key =>
      !['Task_ID', 'expectedVersion', 'expectedRevision', 'baseTask'].includes(key))) {
      onSaved();
      return;
    }
    await submit(editing ? 'updateTask' : schemaName[kind], payload,await form.draftTicket?.());
    onSaved();
  });
  if(kind==='Task'&&!editing) similarHint(form,ctx);
  if(kind!=='Project') progressGuide(form,ctx);
  if(kind==='Update'){
    if(!risk?.flow) personalNote(form,ctx,image);
    explainSave(form);
  }
  return form;
}

export function tabs(items, selected, onChange) {
  const group = el('div', '', 'actions tabs');
  for (const [id, label] of items) {
    const control = button(label, () => onChange(id));
    control.setAttribute('aria-pressed', String(id === selected));
    group.append(control);
  }
  return group;
}


export function resourceEditor(ctx, row, save) {
  const form = el('form');
  const controls = [
    field('资源名称', 'Resource_Name', { value: row?.Resource_Name, required: true }),
    field('资源类型', 'Resource_Type', { choices: localized(RESOURCE_TYPES), value: row?.Resource_Type || 'Document' }),
    field('链接', 'Link', { type: 'url', value: row?.Link, required: true }),
    field('所在目录 URL（可选）', 'Parent_Folder_URL', { type: 'url', value: row?.Parent_Folder_URL,
      placeholder: '留空可移除所在目录链接' }),
    field('分类', 'Category', { value: row?.Category }),
    field('说明', 'Description', { type: 'textarea', value: row?.Description }),
    field('所属项目', 'Owner_Project_ID', { value: row ? (row.Scope === 'Global' ? '' : row.Owner_Project_ID || '') : ctx.scope,
      choices: [['', '全局'], ...ctx.model.allProjects.map(project => [project.Project_ID, project.Project_Name])] })
  ];
  const icon = field('资源图标', 'Resource_Icon', {
    value: row?.Resource_Icon || '',
    choices: [['', '自动识别'], ['folder', '文件夹'], ['ppt', 'PPT'], ['excel', 'Excel'],
      ['word', 'Word / 文档'], ['feishu', '飞书'], ['generic', '通用图标']]
  });
  const preview = el('div', '', 'actions');
  preview.append(el('span', '图标预览', 'muted'));
  function refreshIcon() {
    const [name, type, link] = controls;
    const mark = fileMark({ Resource_Name: name.input.value, Resource_Type: type.input.value,
      Link: link.input.value, Resource_Icon: icon.input.value });
    preview.replaceChildren(preview.firstChild, mark);
  }
  for (const control of [...controls.slice(0, 3), icon]) control.input.addEventListener('input', refreshIcon);
  refreshIcon();
  if(ctx.member?.project&&ctx.member.project!=='*'){
    controls[6].input.replaceChildren(new Option(controls[6].input.selectedOptions[0].textContent,row.Owner_Project_ID));
  }
  const grid = el('div','','resource-editor form-grid');
  grid.append(controls[0].wrapper,controls[1].wrapper,controls[2].wrapper,controls[3].wrapper,
    controls[4].wrapper,controls[6].wrapper,icon.wrapper,preview,controls[5].wrapper);
  form.append(grid);
  submitForm(form, '保存资源', data => {
    const payload = Object.fromEntries(data);
    payload.Parent_Folder_URL = payload.Parent_Folder_URL.trim();
    if (payload.Parent_Folder_URL) {
      const url = new URL(payload.Parent_Folder_URL);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('所在目录需要 HTTP(S) 链接');
      if (url.href === new URL(payload.Link).href) throw new Error('所在目录链接须与资源链接不同');
    }
    payload.Scope = payload.Owner_Project_ID ? 'Project' : 'Global';
    if (row) Object.assign(payload, { Resource_ID: row.Resource_ID, expectedVersion: Number(row.Record_Version || 0) });
    if(row){
      const count=['Project','Task','Update'].reduce((n,k)=>n+ctx.snapshot.data[k+'_Resource_Relation'].filter(r=>r.Resource_ID===row.Resource_ID).length,0);
      if(count>1&&!confirm('修改会同时影响 '+count+' 处关联，确认保存？'))return;
    }
    return save(payload);
  });
  return form;
}

export function imageEditor(kind, row, save, fetchDrive) {
  const form = el('form');
  const picker = imagePicker(row.Image_URL,fetchDrive && (url=>fetchDrive(kind,row[kind+"_ID"],url)));
  const description = field('图片描述', 'Image_Description', { type: 'textarea', maxLength: 2000,
    value: row.Image_Description || '' });
  form.append(picker.zone, description.wrapper);
  form.acceptImage = picker.accept;
  submitForm(form, '保存图片', data => {
    const image = picker.read();
    if (!row.Image_URL && !image.imageBase64) throw new Error('请选择图片');
    return save({ kind, recordId: row[kind + '_ID'], previousUrl: row.Image_URL || '',
      previousDescription: row.Image_Description || '', Image_Description: data.get('Image_Description'), ...image });
  });
  return form;
}
