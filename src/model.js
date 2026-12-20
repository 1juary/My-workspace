import { getActiveCategories } from './categories.js';
import { isArchived } from './schema.js';

export const STATUS = ['Not Started', 'In Progress', 'Blocked', 'Done', 'Cancelled'];
export const STATUS_LABEL = { 'Not Started': '未开始', 'In Progress': '进行中', Blocked: '阻塞', Done: '完成', Cancelled: '取消' };
export const COLORS = ['#837a6e', '#1e5bff', '#c44536', '#2a6f4e', '#b8ae9f'];
export const TASK_TYPES = ['Action', 'Milestone', 'Deliverable', 'Risk', 'Decision'];
export const UPDATE_TYPES = ['Progress', 'Risk', 'Blocker', 'Decision', 'Milestone', 'General'];
export const RESOURCE_TYPES = ['Presentation', 'Section', 'Spreadsheet', 'Folder', 'Wiki', 'Document', 'WebPage', 'Image'];
export const RELATION_TYPES = { Project: ['Project File', 'Reference', 'Client Doc', 'Deliverable'],
  Task: ['Input', 'Reference', 'Output', 'Attachment'], Update: ['Evidence', 'Reference', 'Attachment'] };

export function today(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function isClosed(task) { return ['Done', 'Cancelled'].includes(task.Status); }
export function isOverdue(task, day = today()) { return Boolean(task.Due_Date && task.Due_Date < day && !isClosed(task)); }
export function yes(value) { return value === true || String(value).toLowerCase() === 'true'; }
export function percent(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(Math.min(100, Math.max(0, number <= 1 ? number * 100 : number))) : 0;
}

export function dataModel(data, scope = '') {
  const allProjects = data.Project_Master.filter(row => !isArchived(row));
  const projects = allProjects.filter(row => !scope || row.Project_ID === scope);
  const projectById = new Map(allProjects.map(row => [row.Project_ID, row]));
  const ids = new Set(projects.map(row => row.Project_ID));
  const tasks = data.Task_Master.filter(row => !isArchived(row) && ids.has(row.Project_ID));
  const allTasks = new Map(data.Task_Master.filter(row => !isArchived(row)).map(row => [row.Task_ID, row]));
  const taskById = new Map(tasks.map(row => [row.Task_ID, row]));
  const updates = data.Update_Log.filter(row => ids.has(row.Project_ID) && row.Publish_Status !== 'Archived')
    .sort((a, b) => String(b.Update_Date || '').localeCompare(String(a.Update_Date || '')) ||
      String(b.Created_At || '').localeCompare(String(a.Created_At || '')));
  const people = data.DRI_Master.filter(row => !isArchived(row));
  const resources = data.Resource_Master.filter(row => !isArchived(row) &&
    (!scope || row.Scope === 'Global' || ids.has(row.Owner_Project_ID)));
  const resourceById = new Map(resources.map(row => [row.Resource_ID, row]));
  function related(type, id) {
    const linked = data[type + '_Resource_Relation']
      .filter(row => row[type + '_ID'] === id && resourceById.has(row.Resource_ID))
      .map(row => ({ ...resourceById.get(row.Resource_ID), relation: row.Relation_Type, relationId: row.Relation_ID, ownerType: type }));
    const hidden = new Set();
    for (const folder of linked) {
      if (folder.Resource_Type !== 'Folder') continue;
      const peers = linked.filter(row => row.relation === folder.relation && row.Owner_Project_ID === folder.Owner_Project_ID);
      const pairedId = folder.relationId?.endsWith('-folder') ? folder.relationId.replace(/-folder$/, '-file') : null;
      const exact = pairedId && peers.find(row => row.Resource_Type !== 'Folder' && row.relationId === pairedId);
      const base=String(folder.Resource_Name||'').replace(/\s*·\s*所在目录$/,'');
      const matches = exact ? [exact] : peers.filter(row => row.Resource_Type !== 'Folder' &&
        (row.Legacy_Folder_Resource_ID===folder.Resource_ID||(base!==folder.Resource_Name&&row.Resource_Name===base)));
      if (matches.length !== 1 || peers.some(row => row !== folder && row.Resource_Type === 'Folder' &&
        row.Resource_Name === folder.Resource_Name)) continue;
      const [file] = matches;
      if (!Object.hasOwn(file, 'Parent_Folder_URL')) file.Parent_Folder_URL = folder.Link;
      hidden.add(folder);
    }
    return linked.filter(row => !hidden.has(row));
  }
  return { categories: getActiveCategories(data), allProjects, projects, tasks, updates, people, resources, projectById, taskById, allTasks, related };
}

export function driLoads(model) {
  const known = new Map(model.people.map(person => [person.DRI_ID, person]));
  const byName = new Map(model.people.map(person => [String(person.DRI_Name || '').trim(), person]));
  const labels = new Map(model.people.map(person => [person.DRI_ID, person]));
  const counts = new Map();
  const assignments = new Map();
  for (const task of model.tasks) {
    const name = String(task.DRI || '').trim();
    const person = known.get(task.DRI_ID) || byName.get(name);
    const id = person?.DRI_ID || 'unlisted:' + name;
    if (!labels.has(id)) labels.set(id, { DRI_Name: name || '未分配', Entity_Type: '未登记' });
    if (!counts.has(id)) counts.set(id, {});
    const bucket = counts.get(id);
    bucket[task.Status] = (bucket[task.Status] || 0) + 1;
    if (!assignments.has(id)) assignments.set(id, []);
    assignments.get(id).push(task);
  }
  return [...labels].map(([id, person]) => ({ ...person, id, counts: counts.get(id) || {}, tasks: assignments.get(id) || [] }))
    .sort((a, b) => activeLoad(b) - activeLoad(a) || String(a.DRI_Name).localeCompare(String(b.DRI_Name)));
}

export function activeLoad(row) {
  return (row.counts['Not Started'] || 0) + (row.counts['In Progress'] || 0) + (row.counts.Blocked || 0);
}

export function riskRows(model) {
  const signals = new Map();
  const standalone = new Map();
  for (const update of model.updates) {
    if (!['Risk', 'Blocker'].includes(update.Update_Type)) continue;
    if (update.Task_ID && model.taskById.has(update.Task_ID)) {
      if (!signals.has(update.Task_ID)) signals.set(update.Task_ID, update);
    } else if (!update.Task_ID) {
      const key = JSON.stringify([update.Project_ID, update.Update_Type, update.Fact]);
      if (!standalone.has(key)) standalone.set(key, { projectId: update.Project_ID, title: update.Fact, type: update.Update_Type,
        status: update.Status_After_Update || '未记录', impact: update.Impact, next: update.Next_Step, update });
    }
  }
  const linked = model.tasks.filter(task => task.Task_Type === 'Risk' || task.Status === 'Blocked' || signals.has(task.Task_ID))
    .map(task => {
      const update = signals.get(task.Task_ID);
      return { projectId: task.Project_ID, title: task.Task_Name,
        type: task.Status === 'Blocked' ? 'Blocker' : update?.Update_Type || 'Risk',
        status: task.Status, impact: update?.Impact, next: update?.Next_Step, task, update };
    });
  return [...linked, ...standalone.values()];
}

export function watchedTasks(model, day) {
  const rank = task => isClosed(task) ? 3 : task.Status === 'Blocked' ? 0 : isOverdue(task, day) ? 1 : 2;
  return model.tasks.filter(task => yes(task.Boss_Attention)).sort((a, b) =>
    rank(a) - rank(b) || (a.Due_Date || '9999').localeCompare(b.Due_Date || '9999'));
}

export function reportSnapshot(model, day = today()) {
  const metrics = [model.projects.length, model.tasks.length,
    model.tasks.filter(task => task.Status === 'Blocked').length, model.tasks.filter(task => isOverdue(task, day)).length];
  const latest = new Map();
  for (const update of model.updates) {
    if (update.Publish_Status === 'Published' && update.Task_ID && !latest.has(update.Task_ID) &&
        model.taskById.get(update.Task_ID)?.Project_ID === update.Project_ID) latest.set(update.Task_ID, update);
  }
  const watched = watchedTasks(model, day).map(task => {
    const update = latest.get(task.Task_ID);
    const fact = Array.from(String(update?.Fact || '').trim());
    return [model.projectById.get(task.Project_ID)?.Project_Code || '', task.Task_Name || '', task.DRI || '',
      STATUS_LABEL[task.Status] || task.Status || '', percent(task.Progress) + '%', task.Due_Date || '',
      update?.Update_Date || '', fact.length > 80 ? fact.slice(0, 80).join('') + '…' : fact.join('')];
  });
  return { day, metrics, watched,
    projects: model.projects.map(project => {
      const tasks = model.tasks.filter(task => task.Project_ID === project.Project_ID);
      return [project.Project_Code || '', project.Project_Name || '', project.Project_Phase || '',
        project.Project_Status || '', project.Target_Date || '', tasks.length,
        tasks.filter(task => task.Status === 'Done').length, tasks.filter(task => isOverdue(task, day)).length];
    }),
    risks: model.updates.filter(update => update.Publish_Status === 'Published' && yes(update.Boss_Attention))
      .map(update => [update.Update_Date || '', model.projectById.get(update.Project_ID)?.Project_Code || '',
        update.Update_Type || '', update.Fact || '', update.Impact || '', update.Next_Step || '']),
    updates: model.updates.filter(update => update.Publish_Status === 'Published')
      .map(update => [update.Update_Date || '', model.projectById.get(update.Project_ID)?.Project_Code || '',
        update.Update_Type || '', update.Fact || '', update.Impact || '', update.Next_Step || ''])
  };
}

export function timelineEvents(model, day = today()) {
  const tasks = model.tasks.filter(task => task.Due_Date).map(task => ({
    date: task.Due_Date, projectId: task.Project_ID, title: task.Task_Name, task,
    kind: task.Task_Type === 'Milestone' ? '里程碑' : '任务截止', overdue: isOverdue(task, day)
  }));
  const targets = model.projects.filter(project => project.Target_Date).map(project => ({
    date: project.Target_Date, projectId: project.Project_ID, title: project.Project_Name,
    kind: '项目目标', overdue: project.Target_Date < day && !['关闭', '暂停'].includes(project.Project_Status)
  }));
  return [...tasks, ...targets].sort((a, b) => a.date.localeCompare(b.date));
}

