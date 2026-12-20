import {readFileSync,writeFileSync} from 'node:fs';
import {GRANTS} from '../src/access.js';
import {MATRIX} from '../src/permissions.js';
const gas=new URL('../gas/Code.gs',import.meta.url);
const doc=new URL('../docs/PERMISSIONS.md',import.meta.url);
const source=readFileSync(gas,'utf8').replaceAll('\r\n','\n');
const rules=readFileSync(new URL('../src/access.js',import.meta.url),'utf8').replaceAll('\r\n','\n').split('\n').slice(1).join('\n').replaceAll('export ','');
const start=source.indexOf('const GRANTS ='),end=source.indexOf('function memberFields_(');
const hasRoles=start>=0&&end>start;
if(!hasRoles){
  if(process.argv.includes('--require-gas'))throw Error('请切换到配套的本地 GAS 版本');
  console.warn('当前仓库未包含配套的私有 GAS，仅读取前端权限定义生成文档。');
}
const updated=hasRoles?source.slice(0,start)+rules.trimEnd()+'\n\n'+source.slice(end):source;
const text=[
  '# PM Workbench 成员权限表','',
  '> 此表描述配套新版 GAS 生效后的功能。请使用工作区中的最新版 Code.gs，公开仓库中的旧 GAS 不适用于本次升级。','',
  '管理员通过「连接配置 → 系统管理 → 成员授权」分配项目和独立权限。指定项目可多选，全部项目包含今后新建项目。角色与人员目录相互独立。','',
  '下表适用于成员密钥登录。旧版 Google 只读分享另按 Viewer_Access 控制。授权操作均限于成员可访问的项目。','',
  '| 模块 | 操作 | 管理员 | 编辑成员 | 只读成员 | 说明 |',
  '|---|---|---|---|---|---|',
  ...MATRIX.map(row=>'| '+row.map(c=>Object.hasOwn(GRANTS,c)?'可授权（'+c+'）':c).join(' | ')+' |'),
  '','## 发布和维护','',
  '1. 先备份表格和当前部署版本。将本地 gas/Code.gs 更新到原 Apps Script 项目，更新现有部署以保留 URL。前端和后端均升级后再使用新操作。',
  '2. 原成员的账号及原有项目范围保留。没有显式授权的额外权限一律关闭。逐一核对原编辑成员的发信、PDF、收货资料、资源维护、BOSS 关注及有效结论权限。',
  '3. 收货资料还受 CONTACT_PARTNERS_JSON 限制。局部授权成员需要配置允许的合作方。PDF 开关控制工作台导出和原图接口，不能阻止截图或访问原先有权查看的 Drive 链接。',
  '4. 新动态和新关联的编号单元格备注保存不可变成员编号。老记录没有可靠的成员编号时由管理员维护。修改他人动态的授权不包括代替本人撤回。撤回不撤销已发邮件或自动回滚进度。',
  '5. 合并和转移前检查目标项目、相关人员及资料。任务合并只迁移动态和关联，保留目标任务字段和进度，原任务归档。恢复原任务不会撤销合并。存在冲突时先解除重复关联或调整子任务、通知规则。转移不移动文件或更改云盘共享。',
  '6. 权限表数据来自 src/permissions.js，授权判断来自 src/access.js。修改后执行 node scripts/permissions.mjs，运行 node --test tests/*.test.mjs，并再次部署 GAS。此表不保存姓名、账号、密钥或成员的实时授权。',
  '','## 存储和日志','',
  '延用原有主表。成员角色、项目范围和独立授权保存在脚本属性。分类管理依赖现有 Category_Master。业务日志读取 _PM_Journal 最近 300 条写入，历史动态编辑保留被修改字段的原值。成员权限变更另见成员授权中的操作历史。操作日志不等同于整库备份。',''
].join('\n');
if(process.argv.includes('--check')){
  if(source!==updated||readFileSync(doc,'utf8').replaceAll('\r\n','\n')!==text)throw Error('权限定义已变化，请执行 node scripts/permissions.mjs');
}else{
  writeFileSync(doc,text);
  if(source!==updated)writeFileSync(gas,updated);
}
