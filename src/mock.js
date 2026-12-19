import { STANDARD_CATEGORIES } from './categories.js';
import { TABLE_NAMES } from './schema.js';
import { today } from './model.js';

export function mockSnapshot() {
  const data = Object.fromEntries(TABLE_NAMES.map(name => [name, []]));
  data.Category_Master = STANDARD_CATEGORIES.map(row => ({ ...row }));
  const due = today();
  const lastWeek = today(new Date(Date.now() - 7 * 86400000));
  data.Project_Master.push(
    { Project_ID: 'MOCK-P01', Project_Code: 'ALPHA', Project_Name: '样机验证', Project_Phase: 'EVT', Project_Status: '正常', Active: true },
    { Project_ID: 'MOCK-P02', Project_Code: 'BETA', Project_Name: '工装准备', Project_Phase: 'EVT', Project_Status: '风险', Active: true },
    { Project_ID: 'MOCK-P03', Project_Code: 'GAMMA', Project_Name: '小批试产', Project_Phase: 'DVT', Project_Status: '正常', Active: true }
  );
  data.Task_Master.push(
    { Task_ID: 'MOCK-T01', Project_ID: 'MOCK-P01', Task_Name: '确认样机测试项', Status: 'In Progress', Progress: 0.6,
      Task_Type: 'Milestone', Category: 'DOE', DRI: '验证小组', DRI_ID: 'MOCK-D01', Due_Date: due, Record_Version: 1 },
    { Task_ID: 'MOCK-T02', Project_ID: 'MOCK-P02', Task_Name: '核对工装到货时间', Status: 'Blocked', Progress: 0.3,
      Task_Type: 'Risk', Category: '出货', DRI: '采购小组', Due_Date: lastWeek, Record_Version: 1 },
    { Task_ID: 'MOCK-T03', Project_ID: 'MOCK-P03', Task_Name: '归档试产检查表', Status: 'Done', Progress: 1,
      Task_Type: 'Deliverable', Category: '产前准备', DRI: '验证小组', DRI_ID: 'MOCK-D01', Due_Date: due, Record_Version: 1 }
  );
  data.Update_Log.push({ Update_ID: 'MOCK-U01', Project_ID: 'MOCK-P02', Task_ID: 'MOCK-T02', Update_Date: due,
    Fact: '供应商待确认到货时间', Update_Type: 'Blocker', Publish_Status: 'Draft' },
  { Update_ID: 'MOCK-U02', Project_ID: 'MOCK-P01', Task_ID: 'MOCK-T01', Update_Date: due,
    Fact: '完成样机检查项初审', Update_Type: 'Milestone', Publish_Status: 'Published', Boss_Attention: true });
  data.DRI_Master.push({ DRI_ID: 'MOCK-D01', DRI_Name: '验证小组', Entity_Type: 'Internal Team', Active: true });
  data.Resource_Master.push({ Resource_ID: 'MOCK-R01', Resource_Name: '样机检查表模板', Scope: 'Global', Resource_Type: 'Document' });
  return { data, taskRevisions: {} };
}

export function registerMockProject(snapshot, { Project_Code, Project_Name }) {
  const code = Project_Code.trim();
  if (snapshot.data.Project_Master.some(row => row.Project_Code.toLowerCase() === code.toLowerCase())) {
    throw new Error('项目代号已存在');
  }
  snapshot.data.Project_Master.push({
    Project_ID: 'MOCK-' + crypto.randomUUID(), Project_Code: code,
    Project_Name: Project_Name.trim() || code, Project_Status: '正常', Active: true, Record_Version: 1
  });
}


const makeId = kind => 'MOCK-' + kind + '-' + crypto.randomUUID();

export function applyMockWrite(snapshot, action, payload) {
  const { data, taskRevisions } = snapshot;
  const copy = { ...payload };
  const image =(Array.isArray(copy.imageBase64)?copy.imageBase64.join('\n'):copy.imageBase64);
  delete copy.imageBase64;
  delete copy.imageFilename;
  delete copy.expectedVersion;
  delete copy.expectedRevision;
  delete copy.baseTask;
  delete copy.baseUpdate;
  delete copy.attachedResource;
  let kind;
  let ownerId;
  let projectId = copy.Project_ID;
  let resource = payload.attachedResource;

  function changeTask(task, fields) {
    if (!task) throw new Error('未找到任务');
    if (fields.Status === 'Done') fields.Progress = 1;
    Object.assign(task, fields);
    task.Record_Version = Number(task.Record_Version || 0) + 1;
    taskRevisions[task.Task_ID] = makeId('REV');
  }
  if (action === 'saveResource') {
    const row = data.Resource_Master.find(item => item.Resource_ID === copy.Resource_ID);
    if (row) Object.assign(row, copy, { Record_Version: Number(row.Record_Version || 0) + 1 });
    else data.Resource_Master.push({ ...copy, Resource_ID: makeId('R'), Record_Version: 1 });
    return;
  }
  if (action === 'removeResourceLink') {
    const table = copy.ownerType + '_Resource_Relation';
    data[table] = data[table].filter(row => row.Relation_ID !== copy.relationId);
    return;
  }
  if (action === 'editUpdate') {
    const row = data.Update_Log.find(item => item.Update_ID === copy.Update_ID && item.Task_ID === copy.Task_ID);
    if (!row || row.Publish_Status === 'Archived') throw new Error('找不到这条动态');
    Object.assign(row, copy);
    return;
  }
  if (action === 'archiveRecord' && copy.table === 'Resource_Master') {
    const row = data.Resource_Master.find(item => item.Resource_ID === copy.recordId);
    if (row) row.Is_Archived = true;
    return;
  }
  if (action === 'editImage') {
    const table = copy.kind === 'Task' ? 'Task_Master' : 'Update_Log';
    const row = data[table].find(item => item[copy.kind + '_ID'] === copy.recordId);
    if (!row || (row.Image_URL || '') !== copy.previousUrl ||
        (row.Image_Description || '') !== copy.previousDescription) throw new Error('图片已变更，请刷新后编辑');
    const url = image || (copy.Image_URL ?? row.Image_URL) || '';
    const fields = { Image_URL: url, Image_Description: url ? copy.Image_Description : '' };
    if (copy.kind === 'Task') changeTask(row, fields);
    else Object.assign(row, fields);
    return;
  }
  if (action === 'registerProject') {
    registerMockProject(snapshot, { ...copy, Project_Name: copy.Project_Name || '' });
    const row = data.Project_Master.at(-1);
    const { Project_Name, ...rest } = copy;
    Object.assign(row, rest);
    kind = 'Project';
    ownerId = projectId = row.Project_ID;
  } else if (action === 'createTask') {
    kind = 'Task';
    ownerId = makeId('T');
    data.Task_Master.push({ ...copy, Task_ID: ownerId, Image_URL: image || '', Record_Version: 1 });
    taskRevisions[ownerId] = makeId('REV');
  } else if (action === 'updateTask') {
    kind = 'Task';
    ownerId = copy.Task_ID;
    const task = data.Task_Master.find(row => row.Task_ID === ownerId);
    if (image) copy.Image_URL = image;
    changeTask(task, copy);
    projectId = task.Project_ID;
  } else if (action === 'createUpdate') {
    kind = 'Update';
    ownerId = makeId('U');
    data.Update_Log.push({ ...copy, Update_ID: ownerId, Image_URL: image || '', Created_At: new Date().toISOString() });
    if (copy.Task_ID && (copy.Status_After_Update || copy.Progress_After_Update !== undefined)) {
      const fields = {};
      if (copy.Status_After_Update) fields.Status = copy.Status_After_Update;
      if (copy.Progress_After_Update !== undefined) fields.Progress = copy.Progress_After_Update;
      changeTask(data.Task_Master.find(row => row.Task_ID === copy.Task_ID), fields);
    }
  } else if (action === 'attachResource') {
    kind = copy.ownerType;
    ownerId = copy.ownerId;
    resource = copy.resource;
    const owner = data[kind === 'Update' ? 'Update_Log' : kind + '_Master'].find(row => row[kind + '_ID'] === ownerId);
    if (!owner) throw new Error('未找到关联记录');
    projectId = owner.Project_ID;
  } else throw new Error('演示模式不支持该操作');

  if (resource) {
    const entries = [];
    if (resource.Link) entries.push([resource.Link, resource.Resource_Type || 'Document', resource.Resource_Name]);
    else if (resource.Parent_Folder_URL) entries.push([resource.Parent_Folder_URL, 'Folder', resource.Resource_Name]);
    for (const [link, type, name] of entries) {
      const id = makeId('R');
      data.Resource_Master.push({ Resource_ID: id, Resource_Name: name, Resource_Type: type,
        Link: link, Owner_Project_ID: projectId, Scope: 'Project',
        ...(resource.Link && resource.Parent_Folder_URL && resource.Parent_Folder_URL !== link
          ? { Parent_Folder_URL: resource.Parent_Folder_URL } : {}) });
      data[kind + '_Resource_Relation'].push({ Relation_ID: makeId('L'), [kind + '_ID']: ownerId, Resource_ID: id,
        Relation_Type: resource.Relation_Type });
    }
  }
}

