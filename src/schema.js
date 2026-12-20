export const TABLE_NAMES = Object.freeze([
  'Project_Master', 'Task_Master', 'Update_Log', 'DRI_Master', 'Resource_Master',
  'Project_Resource_Relation', 'Task_Resource_Relation', 'Update_Resource_Relation'
]);

export const WRITE_ACTIONS = Object.freeze([
  'registerProject', 'createTask', 'updateTask', 'createUpdate', 'editUpdate', 'attachResource', 'archiveRecord', 'saveResource', 'removeResourceLink', 'editImage'
]);

export function validateBootstrap(result) {
  if (result.schemaVersion !== '1.2' || !result.taskRevisions ||
      typeof result.taskRevisions !== 'object' || Array.isArray(result.taskRevisions) ||
      !TABLE_NAMES.every(name => Array.isArray(result.data?.[name]))) {
    throw new Error('服务端未返回完整的 Schema V1.2 数据');
  }
  return { ...(result.activity ? {activity:result.activity} : {}), data: result.data, ...(result.updateRevisions?{updateRevisions:result.updateRevisions}:{}), taskRevisions: result.taskRevisions,
    ...(result.teamEnabled ? {teamEnabled:true} : {}),
    ...(result.workbenchStorage ? { workbenchStorage: true } : {}),
    ...(result.taskBossAttention === true ? { taskBossAttention: true } : {}),
    notificationReceipts: Array.isArray(result.notificationReceipts) ? result.notificationReceipts : [] };
}

export function isArchived(record) {
  return String(record.Is_Archived).trim().toLowerCase() === 'true';
}

