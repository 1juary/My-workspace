// The generated Apps Script copy is checked by tests/access.test.mjs.
export const GRANTS = {
  others:'修改他人的动态及图片',
  archive:'归档任务',
  resources:'维护资源及解除他人关联',
  boss:'设置 BOSS 关注',
  conclusion:'设置有效结论',
  mail:'发送邮件及预览',
  pdf:'导出任务 PDF',
  shipping:'查看完整收货资料'
};
export function permitted(m,key){
  if(!m)return true;
  if(!Object.hasOwn(GRANTS,key)||!(m.role==='Editor'||(m.role==='Viewer'&&key==='pdf')))return false;
  return Array.isArray(m.grants)&&m.grants.includes(key);
}
export function inScope(m,id){
  return !m||m.project==='*'||m.project===id||!!m.projects?.includes(id);
}
export function owns(m,row){
  return !m||!!(m.id&&row?.Owner_Member_ID===m.id);
}
