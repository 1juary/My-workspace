const TABLES = {
  Project_Master: 'Project_ID Project_Code Project_Name Customer Project_Owner Planned_Start_Date Actual_Start_Date Drive_Root_Folder_ID Drive_Root_URL Project_Phase Project_Status Target_Date Actual_Close_Date Active Created_At Created_By Updated_At Updated_By Record_Version Is_Archived'.split(' '),
  Task_Master: 'Task_ID Project_ID Parent_Task_ID Category Task_Name Task_Type DRI Priority Start_Date Due_Date Status Progress Completion_Date Sort_Order Created_At Created_By Updated_At Updated_By Record_Version Is_Archived Image_URL DRI_ID Collaborators'.split(' '),
  Update_Log: 'Update_ID Project_ID Task_ID Update_Date Update_Type Fact Impact Next_Step Status_After_Update Progress_After_Update Boss_Attention Publish_Status Source Created_At Created_By Image_URL'.split(' '),
  DRI_Master: 'DRI_ID DRI_Name Entity_Type Organization Department_Role Email_or_Contact Active Notes Created_At Created_By Updated_At Updated_By Record_Version Is_Archived'.split(' '),
  Resource_Master: 'Resource_ID Resource_Name Resource_Type Category Description Drive_File_ID Link Scope Owner_Project_ID Created_At Created_By Updated_At Updated_By Record_Version Is_Archived'.split(' '),
  Project_Resource_Relation: 'Relation_ID Project_ID Resource_ID Relation_Type Notes Created_At'.split(' '),
  Task_Resource_Relation: 'Relation_ID Task_ID Resource_ID Relation_Type Notes Created_At'.split(' '),
  Update_Resource_Relation: 'Relation_ID Update_ID Resource_ID Relation_Type Notes Created_At'.split(' ')
};


const CATEGORY_HEADERS = ['Category_ID', 'Category_Name', 'Sort_Order', 'Active', 'Notes'];
const STANDARD_CATEGORIES = [
  ["C01", "项目记录", 1, true, "项目级会议纪要、综合追踪与常规事项"],
  ["C02", "备料", 2, true, "BOM、NRE、关键物料/模组寻源与交期追踪"],
  ["C03", "设计DFM", 3, true, "结构、硬件、光学、接口等可制造性设计与评审"],
  ["C04", "设计变更", 4, true, "ECN、原理图/PCB/结构/器件选型变更"],
  ["C05", "制程", 5, true, "SMT、组装、测试等常规制造制程事项"],
  ["C06", "制程变更", 6, true, "产线工艺路线、组装流程或制程参数变更"],
  ["C07", "DOE", 7, true, "实验设计、参数验证与技术攻关测试"],
  ["C08", "可靠性", 8, true, "高低温、老化、跌落、寿命等可靠性与环境测试"],
  ["C09", "产前准备", 9, true, "试产前物料齐套、SOP、产线排期与导入准备"],
  ["C10", "工艺", 10, true, "点胶、AA、焊接、装配等专项工艺开发与优化"],
  ["C11", "品质", 11, true, "IQC/IPQC/OQC、来料检、不良分析与质量管控"],
  ["C12", "设备", 12, true, "生产设备、自动化机台与测试仪器导入/调试"],
  ["C13", "治具", 13, true, "AA治具、测试治具、组装夹具设计与验收"],
  ["C14", "生产过程", 14, true, "试产/量产现场异常、良率追踪与产线问题处理"],
  ["C15", "出货", 15, true, "包装、OBA、物流发运与客户交付验收"],
  ["C16", "规格", 16, true, "产品规格书(ERS)、二代预研、需求冻结与技术标准"]
];

const ACTOR = 'WebWorkbench';
const STATUSES = ['Not Started', 'In Progress', 'Blocked', 'Done', 'Cancelled'];
const RELATIONS = {
  Project: ['Project File', 'Reference', 'Client Doc', 'Deliverable'],
  Task: ['Input', 'Reference', 'Output', 'Attachment'],
  Update: ['Evidence', 'Reference', 'Attachment']
};

function doGet() {
  return json_({ ok: true, service: 'Personal PM Workbench', schemaVersion: '1.2' });
}

function doPost(event) {
  try {
    const raw = event?.postData?.contents;
    if (!raw || raw.length > 7600000) fail_('INVALID_INPUT', '请求为空或超过大小上限');
    let req;
    try { req = JSON.parse(raw); } catch (_) { fail_('INVALID_INPUT', '请求必须为 JSON'); }
    if (!req || typeof req !== 'object' || Array.isArray(req)) fail_('INVALID_INPUT', '请求必须为对象');
    if (req.action === 'readTaskShare') return json_({ ok: true, snapshot: readTaskShare_(req.payload) });
    return json_({ ok: true, ...dispatch_(req) });
  } catch (error) {
    if (!error.code) console.error('Workbench operation failed:', error.name);
    return json_({ ok: false, code: error.code || 'SERVICE_ERROR', error: error.code ? error.message : 'Google 服务操作失败，可用原请求 ID 重试' });
  }
}

function dispatch_(req) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('API_TOKEN');
  const sheetId = props.getProperty('SPREADSHEET_ID');
  const rootId = props.getProperty('DRIVE_ROOT_FOLDER_ID');
  if (!token || typeof req.token !== 'string' || req.token.length > 512 ||
      !equalDigest_(hash_(req.token), hash_(token))) fail_('UNAUTHORIZED', 'Token 无效');
  if (!sheetId || !rootId) fail_('CONFIGURATION', '服务端未配置 Sheet 或 Drive 根目录');
  if ((req.spreadsheetId && req.spreadsheetId !== sheetId) || (req.driveRootId && req.driveRootId !== rootId)) {
    fail_('TARGET_MISMATCH', '浏览器配置与服务端目标不一致');
  }
  const p = req.payload ?? {};
  if (typeof p !== 'object' || Array.isArray(p)) fail_('INVALID_INPUT', 'payload 必须为对象');
  if (req.action === 'migrateCategoryMaster') return migrateCategoryMaster_(sheetId, rootId, p.dryRun);
  const actions = { registerProject: register_, createTask: createTask_, updateTask: updateTask_,
    createUpdate: createUpdate_, attachResource: attach_, archiveRecord: archive_, saveResource: saveResource_, removeResourceLink: removeResourceLink_, editImage: editImage_, notifyUpdate: prepareUpdateNotification_ };
  if (req.action === 'getBootstrapData' || req.action === 'scanDriveProjects') {
    const db = database_(sheetId, rootId);
    if (req.action === 'getBootstrapData') {
      return { schemaVersion: '1.2', data: { ...Object.fromEntries(Object.entries(db.tables).map(
        ([name, t]) => [name, t.rows.map(row => row.data)])), Category_Master: categoryRows_(db.ss) },
        taskRevisions: Object.fromEntries(db.tables.Task_Master.rows.map(row => [row.data.Task_ID, revision_(row)])) };
    }
    return scan_(db);
  }
  if (!Object.hasOwn(actions, req.action)) fail_('UNKNOWN_ACTION', '未知操作');
  const id = String(req.client_request_id || '').toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
    fail_('INVALID_INPUT', '写入请求需要 UUID v4 类型的 client_request_id');
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('BUSY', '另一笔写入正在处理');
  try {
    const key = 'PM_REQUEST_' + id;
    const digest = hash_(canonical_([req.action, p]));
    const cache = CacheService.getScriptCache();
    const db = database_(sheetId, rootId);
    db.operationKey = id + '-' + digest.slice(0, 12);
    const cached = cache.get(sheetId + ':' + key);
    const metadata = cached || db.ss.createDeveloperMetadataFinder().withKey(key).find()[0]?.getValue();
    if (metadata) {
      const prior = JSON.parse(metadata);
      if (prior.digest !== digest) fail_('REQUEST_CONFLICT', '同一请求 ID 已用于其他内容');
      return { ...prior.result, deduplicated: true };
    }
    const output = actions[req.action](db, p, id);
    const notification = req.action === 'notifyUpdate' ? output : null;
    const result = notification ? { notificationStatus: 'unknown' } : output;
    const journal = JSON.stringify({ digest, result });
    db.requests.push({ createDeveloperMetadata: { developerMetadata: {
      metadataKey: key, metadataValue: journal, location: { spreadsheet: true }, visibility: 'PROJECT'
    } } });
    Sheets.Spreadsheets.batchUpdate({ requests: db.requests }, sheetId);
    try { cache.put(sheetId + ':' + key, journal, 21600); } catch (_) { /* The Sheets receipt remains authoritative. */ }
    if (notification) {
      // Reserve the request before sending so transport retries cannot resend it.
      try {
        MailApp.sendEmail(notification);
        return { notificationStatus: 'sent' };
      } catch (_) {
        return { notificationStatus: 'unknown' };
      }
    }
    return result;
  } finally {
    lock.releaseLock();
  }
}

function database_(sheetId, rootId) {
  const ss = SpreadsheetApp.openById(sheetId);
  const zone = ss.getSpreadsheetTimeZone();
  const tables = {};
  for (const [name, headers] of Object.entries(TABLES)) {
    const sheet = ss.getSheetByName(name);
    if (!sheet || sheet.getLastColumn() !== headers.length) fail_('SCHEMA_MISMATCH', name + ' 的列数不符合 V1.2');
    const values = sheet.getRange(1, 1, sheet.getLastRow(), headers.length).getValues();
    if (headers.some((field, index) => values[0][index] !== field)) fail_('SCHEMA_MISMATCH', name + ' 的表头不符合 V1.2');
    const imageColumn = headers.indexOf("Image_URL") + 1;
    const imageNotes = imageColumn && sheet.getLastRow() > 1
      ? sheet.getRange(2, imageColumn, sheet.getLastRow() - 1, 1).getNotes?.() : null;
    const rows = [];
    const byId = new Map();
    values.slice(1).forEach((cells, index) => {
      if (cells[0] === '') return;
      const data = Object.fromEntries(headers.map((field, col) => [field, cellValue_(cells[col], field, zone)]));
      if (imageNotes?.[index]?.[0]) data.Image_Description = imageNotes[index][0];
      const id = String(cells[0]);
      if (byId.has(id)) fail_('SCHEMA_MISMATCH', name + ' 存在重复主键');
      const row = { data, index: index + 1 };
      rows.push(row);
      byId.set(id, row);
    });
    tables[name] = { sheetId: sheet.getSheetId(), headers, rows, byId };
  }
  const now = new Date();
  return { ss, rootId, tables, requests: [], now: now.toISOString(), today: Utilities.formatDate(now, 'Asia/Shanghai', 'yyyy-MM-dd') };
}

function cellValue_(value, field, zone) {
  if (!(value instanceof Date)) return value;
  return field.endsWith('_Date') ? Utilities.formatDate(value, zone, 'yyyy-MM-dd') : value.toISOString();
}

function scan_(db) {
  const root = DriveApp.getFolderById(db.rootId);
  const iterator = root.getFolders();
  const candidates = [];
  while (iterator.hasNext()) {
    const folder = iterator.next();
    const folderName = folder.getName().trim();
    if (!folderName || /^[._]/.test(folderName) || folderName === '00_PM_Attachments') continue;
    const rows = db.tables.Project_Master.rows;
    const existing = rows.find(({ data }) => data.Drive_Root_Folder_ID === folder.getId()) ||
      rows.find(({ data }) => String(data.Project_Code).trim().toLowerCase() === folderName.toLowerCase());
    const match = existing?.data;
    if (match?.Drive_Root_Folder_ID === folder.getId()) continue;
    candidates.push({ folderName, folderId: folder.getId(), folderUrl: folder.getUrl(),
      projectId: match?.Project_ID || '', needsReview: Boolean(match?.Drive_Root_Folder_ID || archived_(match)) });
  }
  candidates.sort((a, b) => a.folderName.localeCompare(b.folderName));
  return { rootName: root.getName(), discoveredNew: candidates.filter(item => !item.projectId),
    linkCandidates: candidates.filter(item => item.projectId), autoLinked: [] };
}

function register_(db, p, id) {
  const code = str_(p.Project_Code, 'Project_Code', true, 120);
  if (/[\\/]/.test(code) || /^[._]/.test(code) || code === '00_PM_Attachments') fail_('INVALID_INPUT', '项目代号不能用作目录名称');
  const table = db.tables.Project_Master;
  const matches = table.rows.filter(row => String(row.data.Project_Code).trim().toLowerCase() === code.toLowerCase());
  if (matches.length > 1) fail_('CONFLICT', '项目代号重复，需在表中核对');
  const existing = matches[0];
  const folderId = str_(p.Drive_Root_Folder_ID, 'Drive_Root_Folder_ID');
  const projectId = existing?.data.Project_ID || 'P-' + id;
  const status = enum_(p.Project_Status ?? '正常', ['正常', '风险', '延期', '暂停', '关闭'], 'Project_Status');
  const fields = { Project_ID: projectId, Project_Code: code, Project_Name: str_(p.Project_Name, 'Project_Name') || code,
    Customer: str_(p.Customer, 'Customer'), Project_Owner: str_(p.Project_Owner, 'Project_Owner'),
    Planned_Start_Date: date_(p.Planned_Start_Date), Actual_Start_Date: date_(p.Actual_Start_Date),
    Project_Phase: str_(p.Project_Phase, 'Project_Phase'), Project_Status: status,
    Target_Date: date_(p.Target_Date), Actual_Close_Date: date_(p.Actual_Close_Date),
    Active: bool_(p.Active ?? true, 'Active'), ...audit_(db), Is_Archived: false };
  if (existing && (!folderId || existing.data.Drive_Root_Folder_ID || archived_(existing.data))) {
    fail_('CONFLICT', '该项目代号已存在或已归档');
  }
  const resourceIds = p.attachedResource ? addResource_(db, 'Project', projectId, projectId, p.attachedResource, id) : [];
  const linked = folderId ? projectFolder_(db, folderId) : null;
  if (linked && table.rows.some(row => row !== existing && row.data.Drive_Root_Folder_ID === folderId)) {
    fail_('CONFLICT', '该目录已绑定其他项目');
  }
  if (existing) {
    patch_(db, 'Project_Master', existing, { ...version_(db, existing), Drive_Root_Folder_ID: folderId, Drive_Root_URL: linked.getUrl() });
  } else {
    const folder = linked || subfolder_(DriveApp.getFolderById(db.rootId), code);
    if (table.rows.some(row => row.data.Drive_Root_Folder_ID === folder.getId())) {
      fail_('CONFLICT', '该目录已绑定其他项目');
    }
    append_(db, 'Project_Master', { ...fields, Drive_Root_Folder_ID: folder.getId(), Drive_Root_URL: folder.getUrl() });
  }
  return { projectId, resourceIds };
}

function createTask_(db, p, id) {
  const project = find_(db, 'Project_Master', p.Project_ID);
  const taskId = 'T-' + id;
  const projectId = project.data.Project_ID;
  const parent = str_(p.Parent_Task_ID, 'Parent_Task_ID');
  if (parent && find_(db, 'Task_Master', parent).data.Project_ID !== projectId) fail_('INVALID_INPUT', '父任务必须属于同一项目');
  const fields = taskFields_(p);
  validateCategory_(db, fields.Category);
  fields.Status = fields.Status || 'Not Started';
  fields.Progress = fields.Progress ?? 0;
  if (fields.Status === 'Done') { fields.Progress = 1; fields.Completion_Date = db.today; }
  checkTaskDates_(fields);
  const taskName = str_(p.Task_Name, 'Task_Name', true);
  const resourceIds = p.attachedResource ? addResource_(db, 'Task', taskId, projectId, p.attachedResource, id) : [];
  const imageUrl = image_(db, project, 'Tasks', p, db.today);
  append_(db, 'Task_Master', { Task_ID: taskId, Project_ID: projectId, Parent_Task_ID: parent,
    Category: '项目记录', Task_Name: taskName, Task_Type: 'Action', Priority: 'Medium',
    ...fields, Image_URL: imageUrl, Image_Description: imageNote_(p, imageUrl), ...audit_(db), Is_Archived: false });
  return { taskId, resourceIds };
}

function updateTask_(db, p, id) {
  const task = find_(db, 'Task_Master', p.Task_ID);
  const project = find_(db, 'Project_Master', task.data.Project_ID);
  checkRevision_(task, p);
  const fields = taskFields_(p);
  if (p.Category !== undefined) validateCategory_(db, fields.Category);
  if (p.Task_Name !== undefined) fields.Task_Name = str_(p.Task_Name, 'Task_Name', true);
  checkTaskDates_({ ...task.data, ...fields });
  applyStatus_(fields, task.data, db.today);
  const resourceIds = p.attachedResource ? addResource_(db, 'Task', task.data.Task_ID, project.data.Project_ID, p.attachedResource, id) : [];
  if (p.imageBase64 || p.Image_URL !== undefined) {
    const url = image_(db, project, 'Tasks', p, db.today);
    patchImage_(db, 'Task_Master', task, url, imageNote_(p, url));
  }
  patch_(db, 'Task_Master', task, { ...fields, ...version_(db, task) });
  return { taskId: task.data.Task_ID, resourceIds };
}

function createUpdate_(db, p, id) {
  const project = find_(db, 'Project_Master', p.Project_ID);
  const projectId = project.data.Project_ID;
  const task = p.Task_ID ? find_(db, 'Task_Master', p.Task_ID) : null;
  if (task && task.data.Project_ID !== projectId) fail_('INVALID_INPUT', '任务不属于该项目');
  const updateId = 'U-' + id;
  const day = date_(p.Update_Date) || db.today;
  const status = p.Status_After_Update ? enum_(p.Status_After_Update, STATUSES, 'Status_After_Update') : '';
  const progress = p.Progress_After_Update === undefined || p.Progress_After_Update === '' ? '' : progress_(p.Progress_After_Update);
  const fact = str_(p.Fact, 'Fact', true, 10000);
  const impact = str_(p.Impact, 'Impact', false, 10000);
  const next = str_(p.Next_Step, 'Next_Step', false, 10000);
  const type = enum_(p.Update_Type ?? 'Progress', ['Progress', 'Risk', 'Blocker', 'Decision', 'Milestone', 'General'], 'Update_Type');
  const publish = enum_(p.Publish_Status ?? 'Draft', ['Draft', 'Published', 'Archived'], 'Publish_Status');
  const boss = bool_(p.Boss_Attention ?? false, 'Boss_Attention');
  if (task && (status || progress !== '')) {
    checkRevision_(task, p);
    const fields = {};
    if (status) fields.Status = status;
    if (progress !== '') fields.Progress = progress;
    applyStatus_(fields, task.data, day);
    patch_(db, 'Task_Master', task, { ...fields, ...version_(db, task) });
  }
  const resourceIds = p.attachedResource ? addResource_(db, 'Update', updateId, projectId, p.attachedResource, id) : [];
  const imageUrl = image_(db, project, 'Updates', p, day);
  append_(db, 'Update_Log', { Update_ID: updateId, Project_ID: projectId, Task_ID: task?.data.Task_ID || '',
    Update_Date: day, Update_Type: type, Fact: fact, Impact: impact, Next_Step: next,
    Status_After_Update: status, Progress_After_Update: status === 'Done' || (task?.data.Status === 'Done' && !status && progress !== '') ? 1 : progress,
    Boss_Attention: boss, Publish_Status: publish, Source: ACTOR, Created_At: db.now, Created_By: ACTOR, Image_URL: imageUrl, Image_Description: imageNote_(p, imageUrl) });
  return { updateId, resourceIds };
}


function attach_(db, p, id) {
  const kind = enum_(p.ownerType, Object.keys(RELATIONS), 'ownerType');
  const owner = find_(db, kind === 'Update' ? 'Update_Log' : kind + '_Master', p.ownerId);
  const project = find_(db, 'Project_Master', owner.data.Project_ID);
  const resourceIds = addResource_(db, kind, owner.data[kind + '_ID'], project.data.Project_ID, p.resource, id);
  return { resourceIds };
}

function addResource_(db, kind, ownerId, projectId, resource, id) {
  if (!resource || typeof resource !== 'object' || Array.isArray(resource)) fail_('INVALID_INPUT', '缺少资源对象');
  const name = str_(resource.Resource_Name, 'Resource_Name', true);
  const type = enum_(resource.Resource_Type ?? 'Document',
    ['Presentation', 'Section', 'Spreadsheet', 'Folder', 'Wiki', 'Document', 'WebPage', 'Image'], 'Resource_Type');
  const relation = enum_(resource.Relation_Type ?? RELATIONS[kind][0], RELATIONS[kind], 'Relation_Type');
  const notes = str_(resource.Notes, 'Notes', false, 10000);
  const category = str_(resource.Category, 'Category');
  const description = str_(resource.Description, 'Description', false, 10000);
  const link = link_(resource.Link);
  const folder = link_(resource.Parent_Folder_URL);
  if (!link && !folder) fail_('INVALID_INPUT', '需要报告或目录链接');
  const entries = [];
  if (link) entries.push([link, type, name, 'file']);
  if (folder && folder !== link) entries.push([folder, 'Folder', name + ' · 所在目录', 'folder']);
  return entries.map(([url, resourceType, resourceName, suffix]) => {
    const resources = db.tables.Resource_Master.rows;
    const existing = resources.find(({ data }) => !archived_(data) && data.Link === url &&
      data.Resource_Type === resourceType && data.Scope === 'Project' && data.Owner_Project_ID === projectId);
    const resourceId = existing?.data.Resource_ID || 'R-' + id + '-' + suffix;
    if (!existing) {
      const driveId = url.match(/^https:\/\/(?:drive|docs)\.google\.com\/[^?#]*\/(?:d|folders)\/([\w-]+)/)?.[1] || '';
      append_(db, 'Resource_Master', { Resource_ID: resourceId, Resource_Name: resourceName, Resource_Type: resourceType,
        Category: category, Description: description, Drive_File_ID: driveId, Link: url, Scope: 'Project',
        Owner_Project_ID: projectId, ...audit_(db), Is_Archived: false });
    }
    const table = kind + '_Resource_Relation';
    const ownerField = kind + '_ID';
    if (!db.tables[table].rows.some(({ data }) =>
      data[ownerField] === ownerId && data.Resource_ID === resourceId && data.Relation_Type === relation)) {
      append_(db, table, { Relation_ID: 'L-' + id + '-' + suffix, [ownerField]: ownerId, Resource_ID: resourceId,
        Relation_Type: relation, Notes: notes, Created_At: db.now });
    }
    return resourceId;
  });
}

function archive_(db, p) {
  const table = enum_(p.table, ['Project_Master', 'Task_Master', 'DRI_Master', 'Resource_Master'], 'table');
  const row = find_(db, table, p.recordId, true);
  if (!archived_(row.data)) {
    checkRevision_(row, p, table === 'Task_Master');
    patch_(db, table, row, { Is_Archived: true, ...version_(db, row) });
  }
  return { recordId: p.recordId, table };
}

function projectFolder_(db, id) {
  const folder = DriveApp.getFolderById(id);
  const parents = folder.getParents();
  while (parents.hasNext()) {
    if (parents.next().getId() === db.rootId) return folder;
  }
  fail_('INVALID_INPUT', '项目目录须为已配置 Drive 根目录的一级子目录');
}

function subfolder_(parent, name) {
  const folders = parent.getFoldersByName(name);
  if (!folders.hasNext()) return parent.createFolder(name);
  const folder = folders.next();
  if (folders.hasNext()) fail_('CONFLICT', 'Drive 中存在同名目录，需先确认目标');
  return folder;
}

function image_(db, project, kind, p, day) {
  if (!p.imageBase64) return link_(p.Image_URL);
  const data = typeof p.imageBase64 === 'string' &&
    p.imageBase64.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!data || data[2].length > 7000000 || data[2].length % 4 !== 0) fail_('INVALID_INPUT', '截图须为 JPEG、PNG 或 WebP，且不超过约 5 MB');
  const bytes = Utilities.base64Decode(data[2]);
  const signature = bytes.slice(0, 12).map(b => b & 255);
  const valid = data[1] === 'jpeg' ? signature.slice(0, 3).join() === '255,216,255' :
    data[1] === 'png' ? signature.slice(0, 8).join() === '137,80,78,71,13,10,26,10' :
    signature.slice(0, 4).join() === '82,73,70,70' && signature.slice(8, 12).join() === '87,69,66,80';
  if (!valid) fail_('INVALID_INPUT', '截图内容与声明格式不一致');
  const stem = str_(p.imageFilename, 'imageFilename', false, 200)
    .replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 90) || 'Screenshot';
  const filename = stem + '_' + db.operationKey + '.' + (data[1] === 'jpeg' ? 'jpg' : data[1]);
  const existingId = project.data.Drive_Root_Folder_ID;
  const folder = existingId ? projectFolder_(db, existingId) :
    subfolder_(DriveApp.getFolderById(db.rootId), str_(project.data.Project_Code, 'Project_Code', true));
  if (!existingId) {
    if (db.tables.Project_Master.rows.some(row => row !== project && row.data.Drive_Root_Folder_ID === folder.getId())) {
      fail_('CONFLICT', '该目录已绑定其他项目');
    }
    patch_(db, 'Project_Master', project, { Drive_Root_Folder_ID: folder.getId(), Drive_Root_URL: folder.getUrl(), ...version_(db, project) });
  }
  let target = subfolder_(subfolder_(folder, '00_PM_Attachments'), kind);
  if (kind === 'Updates') target = subfolder_(target, day.slice(0, 7));
  const files = target.getFilesByName(filename);
  const file = files.hasNext() ? files.next() : target.createFile(Utilities.newBlob(bytes, 'image/' + data[1], filename));
  return 'https://drive.google.com/file/d/' + file.getId() + '/view';
}

function find_(db, table, key, allowArchived = false) {
  const row = db.tables[table].byId.get(str_(key, TABLES[table][0], true));
  if (!row || (!allowArchived && archived_(row.data))) fail_('NOT_FOUND', '对应记录不存在或已归档');
  return row;
}

function append_(db, table, fields) {
  const { sheetId, headers } = db.tables[table];
  const values = headers.map(field => {
    if (table === 'Task_Master' && field === 'DRI_ID') {
      const formulaValue = '=IF(INDEX(G:G,ROW())="","",IFERROR(XLOOKUP(INDEX(G:G,ROW()),DRI_Master!$B$2:$B,DRI_Master!$A$2:$A,""),""))';
      return { userEnteredValue: { formulaValue } };
    }
    const cell = cell_(field, fields[field]);
    if (field === "Image_URL" && fields.Image_Description) cell.note = fields.Image_Description;
    return cell;
  });
  db.requests.push({ appendCells: { sheetId, rows: [{ values }], fields: 'userEnteredValue,userEnteredFormat.numberFormat,note' } });
}

function patch_(db, table, row, fields) {
  const { sheetId, headers } = db.tables[table];
  for (const [field, value] of Object.entries(fields)) {
    const columnIndex = headers.indexOf(field);
    const cell = cell_(field, value);
    db.requests.push({ updateCells: { start: { sheetId, rowIndex: row.index, columnIndex },
      rows: [{ values: [cell] }], fields: cell.userEnteredFormat ? 'userEnteredValue,userEnteredFormat.numberFormat' : 'userEnteredValue' } });
  }
}

function cell_(field, value) {
  if (value === '' || value === undefined) return {};
  if (field.endsWith('_Date')) {
    const serial = Date.parse(value + 'T00:00:00Z') / 86400000 + 25569;
    return { userEnteredValue: { numberValue: serial }, userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'yyyy-mm-dd' } } };
  }
  if (field === 'Progress' || field === 'Progress_After_Update') {
    return { userEnteredValue: { numberValue: value }, userEnteredFormat: { numberFormat: { type: 'PERCENT', pattern: '0.##%' } } };
  }
  if (typeof value === 'number') return { userEnteredValue: { numberValue: value } };
  if (typeof value === 'boolean') return { userEnteredValue: { boolValue: value } };
  return { userEnteredValue: { stringValue: value } };
}

function taskFields_(p) {
  const fields = {};
  for (const field of ['Category', 'DRI', 'Collaborators']) if (p[field] !== undefined) fields[field] = str_(p[field], field);
  for (const field of ['Start_Date', 'Due_Date']) if (p[field] !== undefined) fields[field] = date_(p[field]);
  if (p.Task_Type !== undefined) fields.Task_Type = enum_(p.Task_Type, ['Action', 'Milestone', 'Deliverable', 'Risk', 'Decision'], 'Task_Type');
  if (p.Priority !== undefined) fields.Priority = enum_(p.Priority, ['High', 'Medium', 'Low'], 'Priority');
  if (p.Status !== undefined) fields.Status = enum_(p.Status, STATUSES, 'Status');
  if (p.Progress !== undefined) fields.Progress = progress_(p.Progress);
  if (p.Sort_Order !== undefined) {
    if (!Number.isSafeInteger(p.Sort_Order) || p.Sort_Order < 0) fail_('INVALID_INPUT', 'Sort_Order 须为非负整数');
    fields.Sort_Order = p.Sort_Order;
  }
  return fields;
}

function checkTaskDates_(fields) {
  if (fields.Start_Date && fields.Due_Date && fields.Start_Date > fields.Due_Date) {
    fail_('INVALID_INPUT', '截止日期不得早于开始日期');
  }
}

function applyStatus_(fields, old, day) {
  const status = fields.Status ?? old.Status;
  if (status === 'Done' && (fields.Status !== undefined || fields.Progress !== undefined)) {
    fields.Progress = 1;
    if (!old.Completion_Date) fields.Completion_Date = day;
  } else if (old.Status === 'Done' && fields.Status !== undefined) {
    fields.Completion_Date = '';
    if (fields.Progress === undefined) fields.Progress = 0;
  }
}

function audit_(db) {
  return { Created_At: db.now, Created_By: ACTOR, Updated_At: db.now, Updated_By: ACTOR, Record_Version: 1 };
}

function version_(db, row) {
  return { Updated_At: db.now, Updated_By: ACTOR, Record_Version: Number(row.data.Record_Version || 0) + 1 };
}

function revision_(row) {
  // DRI_ID is a derived lookup and is never written by a task edit.
  const { DRI_ID, ...data } = row.data;
  return hash_(canonical_(data));
}

function checkRevision_(row, p, checkSnapshot = true) {
  if (!Number.isSafeInteger(p.expectedVersion) || p.expectedVersion !== Number(row.data.Record_Version || 0) ||
      (checkSnapshot && p.expectedRevision !== revision_(row))) {
    fail_('VERSION_CONFLICT', '记录有改动，请刷新并核对后再试');
  }
}

function archived_(row) {
  return row?.Is_Archived === true || String(row?.Is_Archived).trim().toUpperCase() === 'TRUE';
}

function str_(value, field, required = false, max = 1000) {
  const text = typeof value === 'string' ? value.trim() : '';
  if ((value != null && typeof value !== 'string') || text.length > max || (required && !text)) {
    fail_('INVALID_INPUT', field + ' 格式无效或为空');
  }
  return text;
}

function enum_(value, options, field) {
  if (!options.includes(value)) fail_('INVALID_INPUT', field + ' 不在允许范围内');
  return value;
}

function bool_(value, field) {
  if (typeof value !== 'boolean') fail_('INVALID_INPUT', field + ' 须为布尔值');
  return value;
}

function date_(value) {
  const day = str_(value, '日期', false, 10);
  if (!day) return '';
  const parsed = new Date(day + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== day) fail_('INVALID_INPUT', '日期须为有效的 YYYY-MM-DD');
  return day;
}

function link_(value) {
  const url = str_(value, '链接', false, 3000);
  if (url && !/^https?:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#][^\s\\]*)?$/i.test(url)) fail_('INVALID_INPUT', '链接须为有效的 HTTP(S) 地址');
  return url;
}

function progress_(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) fail_('INVALID_INPUT', '进度须为 0–100 的数值');
  return value > 1 ? value / 100 : value;
}

function hash_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(byte => (byte & 255).toString(16).padStart(2, '0')).join('');
}

function equalDigest_(a, b) {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function canonical_(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical_).join(',') + ']';
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical_(value[key])).join(',') + '}';
}

function fail_(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}


function categoryRows_(ss) {
  const sheet = ss.getSheetByName('Category_Master');
  if (!sheet || !sheet.getLastRow()) return [];
  const [headers, ...rows] = sheet.getRange(1, 1, sheet.getLastRow(), CATEGORY_HEADERS.length).getValues();
  if (sheet.getLastColumn() !== CATEGORY_HEADERS.length ||
      CATEGORY_HEADERS.some((field, index) => headers[index] !== field)) {
    fail_('SCHEMA_MISMATCH', 'Category_Master 表头不符合预期');
  }
  return rows.filter(row => row[0] !== '').sort((a, b) => Number(a[2]) - Number(b[2]))
    .map(row => Object.fromEntries(CATEGORY_HEADERS.map((field, index) => [field, row[index]])));
}

function validateCategory_(db, value) {
  const enabled = categoryRows_(db.ss).filter(row => row.Active === true);
  if (enabled.length && !enabled.some(row => row.Category_Name === value)) {
    fail_('INVALID_INPUT', 'Invalid Category: ' + (value || '（空白）') + '，请从 Category_Master 中选择');
  }
}

function categoryTarget_(value, name) {
  if (STANDARD_CATEGORIES.some(row => row[1] === value)) return value;
  const dfm = ['功能小板', '结构及硬件', '头环结构', '腕部硬件', '数据接口',
    '无线通信', '五合一解串板', '项目管理', '音频系统', 'Orbit 串行板及 IMU', '摄像头模组'];
  if (dfm.includes(value)) return '设计DFM';
  if (value === '摄像头及光学') return /备料|采购|交期/.test(name) ? '备料' : '设计DFM';
  if (['软件联调', '图像处理'].includes(value)) return 'DOE';
  if (value === '软件升级') return '设计变更';
  if (value === '二代预研') return '规格';
  return null;
}

function categoryFormulaChecks_(ss) {
  return ['BOSS_汇报视图', '项目记录_只读视图'].map(name => {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return { name, ok: false, missing: true };
    const errors = [];
    sheet.getDataRange().getDisplayValues().forEach((row, r) => row.forEach((value, c) => {
      if (/^#(?:REF!|N\/A|VALUE!|ERROR!|DIV\/0!|NAME\?|NUM!|NULL!|SPILL!|CALC!)$/.test(value)) {
        errors.push({ row: r + 1, column: c + 1, value });
      }
    }));
    return { name, ok: errors.length === 0, errors };
  });
}

function migrateCategoryMaster_(sheetId, rootId, dryRun) {
  if (typeof dryRun !== 'boolean') fail_('INVALID_INPUT', 'dryRun 必须明确指定 true 或 false');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('BUSY', '另一个操作正在执行');
  try {
    const db = database_(sheetId, rootId);
    const sheet = db.ss.getSheetByName('Category_Master');
    const existing = categoryRows_(db.ss);
    const ids = new Set(existing.map(row => row.Category_ID));
    const dictionaryConflicts = existing.filter(row => {
      const standard = STANDARD_CATEGORIES.find(entry => entry[0] === row.Category_ID);
      return !standard || standard.some((value, index) => value !== row[CATEGORY_HEADERS[index]]);
    });
    const missing = STANDARD_CATEGORIES.filter(row => !ids.has(row[0]));
    const changes = [];
    const unknown = [];
    for (const row of db.tables.Task_Master.rows) {
      if (archived_(row.data)) continue;
      const { Task_ID, Task_Name, Category } = row.data;
      const next = categoryTarget_(Category, Task_Name);
      if (next === null) unknown.push({ Task_ID, Task_Name, Category });
      else if (next !== Category) changes.push({ Task_ID, Task_Name, from: Category, to: next });
    }
    const result = { dryRun, createSheet: !sheet, missing, changes, unknown, dictionaryConflicts,
      duplicateIds: existing.length !== ids.size, validationRange: 'D2:D1000' };
    if (!dryRun) {
      if (dictionaryConflicts.length || result.duplicateIds) fail_('SCHEMA_MISMATCH', '请先处理 Category_Master 冲突');
      const category = sheet || db.ss.insertSheet('Category_Master');
      if (!category.getLastRow()) category.getRange(1, 1, 1, 5).setValues([CATEGORY_HEADERS]);
      if (missing.length) category.getRange(category.getLastRow() + 1, 1, missing.length, 5).setValues(missing);
      category.getRange(1, 1, 1, 5).setFontWeight('bold');
      category.setFrozenRows(1);
      SpreadsheetApp.flush();
      for (const change of changes) {
        patch_(db, 'Task_Master', find_(db, 'Task_Master', change.Task_ID), { Category: change.to });
      }
      if (db.requests.length) Sheets.Spreadsheets.batchUpdate({ requests: db.requests }, sheetId);
      const taskSheet = db.ss.getSheetByName('Task_Master');
      if (taskSheet.getMaxRows() < 1000) taskSheet.insertRowsAfter(taskSheet.getMaxRows(), 1000 - taskSheet.getMaxRows());
      if (category.getMaxRows() < 100) category.insertRowsAfter(category.getMaxRows(), 100 - category.getMaxRows());
      const validation = SpreadsheetApp.newDataValidation()
        .requireValueInRange(category.getRange('B2:B100'), true).setAllowInvalid(false).build();
      taskSheet.getRange('D2:D1000').setDataValidation(validation);
      SpreadsheetApp.flush();
    }
    result.formulaChecks = categoryFormulaChecks_(db.ss);
    return result;
  } finally {
    lock.releaseLock();
  }
}

function runCategoryMigrationDryRun() { return runCategoryMigration_(true); }
function runCategoryMigrationApply() { return runCategoryMigration_(false); }

function runCategoryMigration_(dryRun) {
  const props = PropertiesService.getScriptProperties();
  const result = migrateCategoryMaster_(props.getProperty('SPREADSHEET_ID'),
    props.getProperty('DRIVE_ROOT_FOLDER_ID'), dryRun);
  console.log(JSON.stringify(result));
  return result;
}

function imageNote_(p, url) {
  return url ? str_(p.Image_Description, 'Image_Description', false, 2000) : '';
}

function editImage_(db, p) {
  const kind = enum_(p.kind, ['Task', 'Update'], 'kind');
  const table = kind === 'Task' ? 'Task_Master' : 'Update_Log';
  const row = find_(db, table, p.recordId);
  if (row.data.Publish_Status === 'Archived') fail_('NOT_FOUND', '动态已归档');
  if ((row.data.Image_URL || '') !== p.previousUrl || (row.data.Image_Description || '') !== p.previousDescription) {
    fail_('VERSION_CONFLICT', '图片已变更，请刷新后编辑');
  }
  const project = find_(db, 'Project_Master', row.data.Project_ID);
  const url = p.imageBase64 || p.Image_URL !== undefined
    ? image_(db, project, kind === 'Task' ? 'Tasks' : 'Updates', p, row.data.Update_Date || db.today)
    : row.data.Image_URL || '';
  patchImage_(db, table, row, url, imageNote_(p, url));
  if (kind === 'Task') patch_(db, table, row, version_(db, row));
  return { recordId: p.recordId };
}

function patchImage_(db, table, row, url, description) {
  const cell = cell_('Image_URL', url);
  if (description) cell.note = description;
  const { sheetId, headers } = db.tables[table];
  db.requests.push({ updateCells: { start: { sheetId, rowIndex: row.index, columnIndex: headers.indexOf('Image_URL') },
    rows: [{ values: [cell] }], fields: 'userEnteredValue,note' } });
}

function saveResource_(db, p, id) {
  const table = 'Resource_Master';
  const scope = enum_(p.Scope, ['Global', 'Project'], 'Scope');
  const fields = {
    Resource_Name: str_(p.Resource_Name, 'Resource_Name', true),
    Resource_Type: enum_(p.Resource_Type,
      ['Presentation', 'Section', 'Spreadsheet', 'Folder', 'Wiki', 'Document', 'WebPage', 'Image'], 'Resource_Type'),
    Category: str_(p.Category, 'Category'), Description: str_(p.Description, 'Description', false, 10000),
    Link: link_(p.Link), Scope: scope,
    Owner_Project_ID: scope === 'Project' ? find_(db, 'Project_Master', p.Owner_Project_ID).data.Project_ID : ''
  };
  if (!fields.Link) fail_('INVALID_INPUT', '请填写资源链接');
  fields.Drive_File_ID = fields.Link.match(/^https:\/\/(?:drive|docs)\.google\.com\/[^?#]*\/(?:d|folders)\/([\w-]+)/)?.[1] || '';
  const resourceId = p.Resource_ID || 'R-' + id;
  if (p.Resource_ID) {
    const row = find_(db, table, resourceId);
    checkRevision_(row, p, false);
    if (row.data.Scope !== fields.Scope || row.data.Owner_Project_ID !== fields.Owner_Project_ID) {
      fail_('INVALID_INPUT', '已有资源的归属不可修改');
    }
    patch_(db, table, row, { ...fields, ...version_(db, row) });
  } else append_(db, table, { Resource_ID: resourceId, ...fields, ...audit_(db), Is_Archived: false });
  return { resourceId };
}

function removeResourceLink_(db, p) {
  const kind = enum_(p.ownerType, Object.keys(RELATIONS), 'ownerType');
  const table = kind + '_Resource_Relation';
  const row = find_(db, table, p.relationId, true);
  db.requests.push({ deleteDimension: { range: {
    sheetId: db.tables[table].sheetId, dimension: 'ROWS', startIndex: row.index, endIndex: row.index + 1
  } } });
  return { relationId: p.relationId };
}

function prepareUpdateNotification_(db, p) {
  const update = find_(db, 'Update_Log', p.updateId).data;
  if (update.Publish_Status === 'Archived') fail_('NOT_FOUND', '动态已归档');
  if (p.confirmShare !== true) fail_('INVALID_INPUT', '请确认分享此条动态');
  const person = find_(db, 'DRI_Master', p.recipientId).data;
  const email = str_(person.Email_or_Contact, '邮箱', true, 254);
  if (String(person.Active).toLowerCase() === 'false' || !/^[a-z0-9]+(?:\.[a-z0-9]+)*(?:\+[a-z0-9._-]+)?@gmail\.com$/i.test(email)) {
    fail_('INVALID_INPUT', '请在人员目录中设置有效的 Gmail 邮箱');
  }
  const project = find_(db, 'Project_Master', update.Project_ID).data;
  const task = update.Task_ID ? find_(db, 'Task_Master', update.Task_ID).data : null;
  if (task && task.Project_ID !== update.Project_ID) fail_('INVALID_INPUT', '动态的任务归属已变更，请刷新');
  const snapshot = [project.Project_Name || project.Project_Code, task?.Task_Name || '',
    update.Update_Date || '', update.Fact || '', update.Impact || '', update.Next_Step || ''].map(String);
  if (p.includeImages === true) {
    snapshot.push(link_(update.Image_URL), String(update.Image_Description || ''),
      link_(task?.Image_URL), String(task?.Image_Description || ''));
  }

  let remaining;
  try {
    remaining = MailApp.getRemainingDailyQuota();
  } catch (error) {
    console.error('MailApp quota check failed:', error.message);
    fail_('MAIL_UNAVAILABLE', '发信服务不可用。请在 GAS 编辑器运行 checkMailAuthorization 并检查执行日志');
  }
  if (remaining < 1) fail_('MAIL_QUOTA', '今日邮件发送额度已用完');
  const base = 'https://1juary.github.io/My-workspace/report.html';
  let url;
  if (task) {
    url = taskShareUrl_(db, task, project, update.Update_ID, p.includeImages === true, base);
  } else {
    const encoded = Utilities.base64EncodeWebSafe(JSON.stringify(snapshot), Utilities.Charset.UTF_8).replace(/=+$/, '');
    if (encoded.length > 16000) fail_('INVALID_INPUT', '动态内容过长，无法生成网页链接');
    url = base + '#item.' + encoded;
  }
  const message = str_(p.message, '留言', false, 2000);
  return { to: email, subject: ('[PM 工作台] ' + snapshot[0] + (snapshot[1] ? ' · ' + snapshot[1] : '')).replace(/[\r\n]+/g, ' ').slice(0, 160),
    body: [person.DRI_Name + '，请查看这条项目动态。', message, '打开事项页面：' + url].filter(Boolean).join('\n\n') };
}


// Run in the Apps Script editor to verify or grant MailApp access without sending email.
function checkMailAuthorization() {
  const remaining = MailApp.getRemainingDailyQuota();
  console.log('MailApp remaining recipients today: ' + remaining);
  return remaining;
}

function taskShareUrl_(db, task, project, highlighted, includeImages, base) {
  const related = (kind, id) => db.tables[kind + '_Resource_Relation'].rows
    .filter(({ data }) => data[kind + '_ID'] === id)
    .map(({ data }) => db.tables.Resource_Master.byId.get(String(data.Resource_ID))?.data)
    .filter(row => row && !archived_(row))
    .map(row => [String(row.Resource_Name || ''), String(row.Link || '')]);
  const image = row => includeImages ? [String(row.Image_URL || ''), String(row.Image_Description || '')] : [];
  const updates = db.tables.Update_Log.rows.map(row => row.data)
    .filter(row => row.Task_ID === task.Task_ID && row.Project_ID === task.Project_ID && row.Publish_Status !== 'Archived')
    .sort((a, b) => String(b.Update_Date || '').localeCompare(String(a.Update_Date || '')) ||
      String(b.Created_At || '').localeCompare(String(a.Created_At || '')))
    .map(row => ({
      id: row.Update_ID, date: row.Update_Date, type: row.Update_Type, status: row.Publish_Status,
      fact: row.Fact, impact: row.Impact, next: row.Next_Step,
      image: image(row), resources: related('Update', row.Update_ID)
    }));
  const snapshot = {
    title: task.Task_Name, project: project.Project_Name || project.Project_Code, highlighted,
    details: [['任务编号', task.Task_ID], ['状态', task.Status], ['进度', task.Progress === '' ? '' : Math.round(task.Progress * 100) + '%'],
      ['负责人', task.DRI], ['优先级', task.Priority], ['截止日期', task.Due_Date], ['协作者', task.Collaborators]],
    image: image(task), resources: related('Task', task.Task_ID), updates
  };
  const secret = Utilities.getUuid();
  const name = 'PM-Task-Share-' + secret + '.json';
  const endpoint = ScriptApp.getService().getUrl()?.replace(/\/dev$/, '/exec');
  if (!endpoint) fail_('CONFIGURATION', '请先部署工作台 Web 应用');
  const json = JSON.stringify(snapshot);
  if (Utilities.newBlob(json).getBytes().length > 2000000) fail_('INVALID_INPUT', '任务快照超过分享大小上限');
  const file = DriveApp.getFolderById(db.rootId).createFile(name, json, 'application/json');
  return base + '#task.' + encodeURIComponent(endpoint) + '.' + file.getId() + '.' + secret;
}

function readTaskShare_(payload) {
  const { fileId, secret } = payload || {};
  if (typeof fileId !== 'string' || !/^[\w-]{10,150}$/.test(fileId) ||
      typeof secret !== 'string' || !/^[a-f0-9-]{36}$/.test(secret)) fail_('NOT_FOUND', '分享链接无效');
  let file;
  try { file = DriveApp.getFileById(fileId); } catch (_) { fail_('NOT_FOUND', '分享链接无效'); }
  const rootId = PropertiesService.getScriptProperties().getProperty('DRIVE_ROOT_FOLDER_ID');
  if (file.isTrashed() || file.getName() !== 'PM-Task-Share-' + secret + '.json' ||
      file.getMimeType() !== 'application/json' || file.getSize() > 2000000) fail_('NOT_FOUND', '分享链接无效');
  const parents = file.getParents();
  while (parents.hasNext()) {
    if (parents.next().getId() === rootId) return JSON.parse(file.getBlob().getDataAsString('UTF-8'));
  }
  fail_('NOT_FOUND', '分享链接无效');
}
