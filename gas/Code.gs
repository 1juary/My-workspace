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
    if (req.action === 'readResourceShare') return json_({ ok: true, snapshot: readResourceShare_(req.payload) });
    if (req.action === 'readTaskShare') return json_({ ok: true, snapshot: readTaskShare_(req.payload) });
    if (['viewerConfig', 'viewerLogin', 'viewerRead', 'viewerLogout'].includes(req.action)) {
      return json_({ ok: true, ...viewerDispatch_(req.action, req.payload ?? {}) });
    }
    return json_({ ok: true, ...dispatch_(req) });
  } catch (error) {
    if (!error.code) console.error('Workbench operation failed:', error.name);
    return json_({ ok: false, code: error.code || 'SERVICE_ERROR', error: error.code ? error.message : 'Google 服务操作失败，可用原请求 ID 重试' });
  }
}


// Team credentials live in Script Properties, outside user-editable sheets.
const TEAM_KEY = 'PM_MEMBER_';
function teamAuth_(req, props, rootToken) {
  const token = req.token;
  if (!rootToken || typeof token !== 'string' || !token || token.length > 512) fail_('UNAUTHORIZED','请重新登录');
  if (equalDigest_(hash_(token), hash_(rootToken))) return null;
  const cache = CacheService.getScriptCache();
  const login = req.action === 'teamLogin';
  const key = 'team:' + hash_(token);
  const digest = login ? hash_(token) : cache.get(key);
  const value = digest && props.getProperty(TEAM_KEY + digest);
  if (!value) fail_('UNAUTHORIZED','密钥无效或登录已过期');
  const member = JSON.parse(value);
  delete member.adminLog;
  if (!member.avatar) member.avatar = legacyAvatar_(member);
  if (!member.enabled || !['Editor','Viewer'].includes(member.role)) fail_('UNAUTHORIZED','账号已停用');
  if (login) {
    const session = Utilities.getUuid() + Utilities.getUuid();
    cache.put('team:' + hash_(session), digest, 21600);
    return { ...member, session };
  }
  if (req.action === 'teamLogout') cache.remove(key);
  return member;
}

function legacyAvatar_(member) {
  return String(member.name).trim().toLowerCase() === 'juary_personal' ? 'ox' : 'panda';
}

function teamFields_(p,entries,sheetId,props,id) {
  const name=str_(p.name,'姓名',true,48);
  const email=str_(p.email,'邮箱',true,180).toLowerCase();
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) || /[\r\n<>]/.test(name)) fail_('INVALID_INPUT','请检查姓名和邮箱');
  if(entries.some(([,m])=>m.id!==id && m.enabled && m.email===email))fail_('CONFLICT','邮箱已启用');
  const role=enum_(p.role,['Editor','Viewer'],'角色');
  const project=str_(p.project,'项目',true,160);
  if(project!=='*')find_(database_(sheetId,props.getProperty('DRIVE_ROOT_FOLDER_ID')),'Project_Master',project);
  return {name,email,role,project};
}

function teamAdmin_(action, p, props, sheetId) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) fail_('BUSY','成员配置繁忙，请重试');
  try {
    const entries = Object.entries(props.getProperties()).filter(([key]) => key.startsWith(TEAM_KEY))
      .map(([key, value]) => [key, JSON.parse(value)]);
    if (action === 'teamAdd') {
      const {name,email,role,project}=teamFields_(p,entries,sheetId,props);
      if (typeof p.digest!=='string'||!/^[a-f0-9]{64}$/.test(p.digest) || entries.some(([k])=>k === TEAM_KEY + p.digest)) fail_('CONFLICT','密钥重复');
      const choices=['panda','redPanda','rabbit','dolphin','seal','cat','frog','koala','tiger','chick'];
      const used=new Set(entries.filter(([,m])=>m.enabled).map(([,m])=>m.avatar||legacyAvatar_(m)));
      const avatar=p.avatar==null?choices.find(key=>!used.has(key)):enum_(p.avatar,choices,'成员头像');
      if(!avatar||used.has(avatar))fail_('CONFLICT','头像已被占用，请重新选择');
      const member = { id:Utilities.getUuid(), name,email,role,project,avatar,enabled:true };
      props.setProperty(TEAM_KEY + p.digest, JSON.stringify(member));
      entries.push([TEAM_KEY + p.digest,member]);
    } else if (action !== 'teamList') {
      const entry = entries.find(([,m])=>m.id === p.id);
      if (!entry || !entry[1].enabled) fail_('NOT_FOUND','成员不存在或已停用');
      const [key,old]=entry;
      if((action!=='teamDisable'||p.expected!==undefined||old.revision) && p.expected!==(old.revision||0))
        fail_('CONFLICT','成员信息已变化，请重新打开团队成员后再操作');
      const next={...old,revision:(old.revision||0)+1};
      const changes=[];
      if(action==='teamEdit'){
        const fields=teamFields_(p,entries,sheetId,props,old.id);
        if(old.email!==fields.email && p.confirmEmail!==true)fail_('INVALID_INPUT','请确认新回复邮箱');
        for(const k of Object.keys(fields))if(old[k]!==fields[k])changes.push([old.id,k,old[k],fields[k]]);
        if(!changes.length)fail_('INVALID_INPUT','没有需要保存的更改');
        if(!next.avatar)next.avatar=legacyAvatar_(old);
        Object.assign(next,fields);
      }else if(action==='teamDisable'){
        next.enabled=false;
      }else if(action==='teamRotate'){
        if(typeof p.digest!=='string'||!/^[a-f0-9]{64}$/.test(p.digest)||props.getProperty(TEAM_KEY+p.digest))
          fail_('INVALID_INPUT','新密钥无效或重复');
      }else fail_('FORBIDDEN','不支持的操作');
      if(old.role!==next.role||old.project!==next.project||action==='teamRotate')next.accessRevision=next.revision;
      const audit={at:new Date().toISOString(),actor:'管理员',target:old.name,
        action:({teamEdit:'修改成员',teamDisable:'停用成员',teamRotate:'重置密钥'})[action],changes};
      next.adminLog=[audit,...(old.adminLog||[])].slice(0,5);
      while(next.adminLog.length>1&&JSON.stringify(next).length>2400)next.adminLog.pop();
      if(action==='teamRotate'){
        const destination=TEAM_KEY+p.digest;
        props.setProperty(key,JSON.stringify({...old,enabled:false}));
        try {props.setProperty(destination,JSON.stringify(next));}
        catch(error){props.setProperty(key,JSON.stringify(old));throw error;}
        props.deleteProperty(key);
      }else props.setProperty(key,JSON.stringify(next));
      entry[1]=next;
    }
    if(action!=='teamList'){
      try{CacheService.getScriptCache().put('version:'+sheetId,Utilities.getUuid(),21600);}catch(_){}
    }
    return { avatarPicker:true,memberEditing:true,members:entries.map(([,{adminLog,...m}])=>({...m,avatar:m.avatar || legacyAvatar_(m)})) };
  } finally { lock.releaseLock(); }
}

function teamScope_(db, member) {
  if (!member) return db;
  const tables = db.tables;
  const filter = (name, predicate) => {
    const t = tables[name];
    t.rows = t.rows.filter(row=>predicate(row.data));
    t.byId = new Map(t.rows.map(row=>[String(row.data[t.headers[0]]),row]));
  };
  filter('Project_Master', r=>!archived_(r) && (member.project === '*' || member.project === r.Project_ID));
  filter('Task_Master',r=>!archived_(r) && tables.Project_Master.byId.has(r.Project_ID));
  if (tables.Update_Log) filter('Update_Log',r=>tables.Project_Master.byId.has(r.Project_ID) && (!r.Task_ID || tables.Task_Master.byId.get(r.Task_ID)?.data.Project_ID === r.Project_ID) &&
    (member.role === 'Viewer' ? r.Publish_Status === 'Published' : r.Publish_Status !== 'Archived'));
  db.actor = member.email;
  if (!tables.Resource_Master) return db;
  filter('Resource_Master',r=>!archived_(r) && (r.Scope === 'Global' || tables.Project_Master.byId.has(r.Owner_Project_ID)));
  for (const type of ['Task','Update','Project']) {
    const owner = tables[type === 'Update' ? 'Update_Log' : type + '_Master'];
    filter(type + '_Resource_Relation',r=>owner.byId.has(r[type+'_ID']) && tables.Resource_Master.byId.has(r.Resource_ID));
  }
  if (tables[RESOURCE_FOLDER_TABLE]) filter(RESOURCE_FOLDER_TABLE,r=>tables.Resource_Master.byId.has(r.Resource_ID));
  if (member.role === 'Viewer') {
    tables.DRI_Master.rows = [];
    for (const row of tables.Update_Log.rows) delete row.data.Created_By;
  }
  return db;
}

// Activity, recipient lists and read receipts share the atomic Sheets journal.
function activityPeople_(member) {
  const users = [{id:'admin',name:'管理员',avatar:'penguin',project:'*',role:'Admin'}];
  const props = PropertiesService.getScriptProperties().getProperties();
  for (const [key,raw] of Object.entries(props)) {
    if (!key.startsWith(TEAM_KEY)) continue;
    const u = JSON.parse(raw);
    if (!u.enabled || (member && member.project !== '*' && u.project !== '*' && member.project !== u.project)) continue;
    users.push({id:u.id,name:u.name,avatar:u.avatar || legacyAvatar_(u),role:u.role,project:u.project});
  }
  return users;
}

function activityVisible_(db,event) {
  const task = db.tables.Task_Master.byId.get(event.task)?.data;
  if (!task || archived_(task) || task.Project_ID !== event.project) return false;
  if (!event.update) return true;
  const update = db.tables.Update_Log.byId.get(event.update)?.data;
  return update && update.Task_ID === event.task && update.Project_ID === event.project && update.Publish_Status !== 'Archived';
}


// Preferences and task pointers are journalled alongside the request for atomic retries.
// Read only schedule-related changes for tasks already visible to this account.
function planSnapshot_(db,member,entries) {
  if(member?.role==='Viewer')return [];
  const map=new Map();
  for(const e of entries){
    if(!e.key.startsWith('PM_REQUEST_') || !/"(?:plan|Due_Date|Progress|Status)"/.test(e.value))continue;
    let a;
    try {a=JSON.parse(e.value).audit;} catch(_){continue;}
    if(!a || !['createTask','updateTask','createUpdate'].includes(a.action))continue;
    const taskId=a.plan?.task || (a.action==='createUpdate'?db.tables.Update_Log.byId.get(a.target)?.data.Task_ID:a.target);
    const t=db.tables.Task_Master.byId.get(taskId)?.data;
    if(!t || archived_(t) || (a.plan && a.plan.project!==t.Project_ID))continue;
    const item=map.get(taskId)||{task:taskId,dates:[]};
    const day=a.plan?.day || String(a.at||'').slice(0,10);
    if(a.action==='createTask' && a.plan){
      item.initial=a.plan.due;
      item.progressDay=item.statusDay=day;
    }
    for(const [table,k,before,after] of a.changes||[]){
      if(table!=='Task_Master')continue;
      if(k==='Due_Date' && before!==after){
        if(!item.initial)item.initial=before||after;
        item.dates.push({day,before,after,reason:a.plan?.reason||'',by:a.plan?.by||''});
      }
      if(k==='Progress')item.progressDay=day;
      if(k==='Status')item.statusDay=day;
    }
    map.set(taskId,item);
  }
  return [...map.values()].filter(i=>i.initial||i.dates.length||i.statusDay||i.progressDay);
}

function guideSnapshot_(db,member,entries) {
  const self=member?.id || 'admin';
  let myDri='';
  const pins=new Map(), waits=new Map();
  for(const entry of entries){
    if(entry.key==='PM_DRI_'+self) myDri=JSON.parse(entry.value).value;
    if(!entry.key.startsWith('PM_PIN_') && !entry.key.startsWith('PM_WAIT_')) continue;
    const item=JSON.parse(entry.value);
    const task=db.tables.Task_Master.byId.get(item.task)?.data;
    if(!task || archived_(task) || task.Project_ID!==item.project) continue;
    const pin=entry.key.startsWith('PM_PIN_');
    const list=pin?pins:waits;
    list.delete(item.task);
    if(pin && item.value){
      const u=db.tables.Update_Log.byId.get(item.value)?.data;
      if(!u || u.Task_ID!==item.task || u.Project_ID!==item.project || u.Publish_Status!=='Published' || u.Update_Type!=='Decision'){
        if(member?.role!=='Viewer') list.set(item.task,{task:item.task,version:item.version,value:''});
        continue;
      }
    }
    list.set(item.task,item);
  }
  return {myDri,plans:planSnapshot_(db,member,entries),pins:[...pins.values()],waits:[...waits.values()]};
}

function guideWrite_(db,p,id,action) {
  const member=db.member;
  if(action==='setMyDri'){
    const value=str_(p.value,'负责人',false,1000);
    const names=db.tables.Task_Master.rows.flatMap(r=>[r.data.DRI,...String(r.data.Collaborators||'').split(/[,，、;；\n]/)]);
    if(value && !names.concat(db.tables.DRI_Master.rows.map(r=>r.data.DRI_Name)).some(n=>String(n||'').trim()===value))
      fail_('INVALID_INPUT','请选择可用的负责人');
    db.guide={key:'PM_DRI_'+(member?.id||'admin'),value:JSON.stringify({value})};
    return {};
  }
  const task=find_(db,'Task_Master',p.Task_ID).data;
  if(archived_(task))fail_('NOT_FOUND','任务已归档');
  const pin=action==='setConclusion';
  const key=(pin?'PM_PIN_':'PM_WAIT_')+task.Task_ID;
  const entries=journalEntries_(db.ss,key);
  const prior=entries.length?JSON.parse(entries[entries.length-1].value):null;
  if((prior?.project===task.Project_ID?prior.version:'')!==p.expected)
    fail_('VERSION_CONFLICT','同事已更改，请刷新后核对');
  const value=str_(p.value,'选项',false,300);
  if(pin && value){
    const u=find_(db,'Update_Log',value).data;
    if(u.Task_ID!==task.Task_ID || u.Project_ID!==task.Project_ID || u.Publish_Status!=='Published'||u.Update_Type!=='Decision')
      fail_('INVALID_INPUT','只能选取本任务已发布的决策');
    if(p.fact!==u.Fact)fail_('VERSION_CONFLICT','决策内容已变化，请刷新后核对');
  }
  if(!pin && value)enum_(value,['客户','供应商','其他部门'],'等待对象');
  db.guide={key,value:JSON.stringify({task:task.Task_ID,project:task.Project_ID,value,version:id,at:db.now})};
  return {taskId:task.Task_ID};
}

function activitySnapshot_(db,member,entries) {
  const self = member?.id || 'admin';
  const people = activityPeople_(member);
  const events = [], sent = [];
  for (const entry of entries) {
    if (!entry.key.startsWith('PM_EVENT_')) continue;
    const e = JSON.parse(entry.value);
    if (!activityVisible_(db,e)) continue;
    const {id,task,update,actor,at,label} = e;
    const core = {id,task,update,actor,at,label};
    if (actor.id === self) {
      if (e.focus.length) sent.push({...core,purpose:e.purpose,note:e.note,receipts:e.focus.map(to=>({name:to.name,at:e.read[to.id] || ''}))});
    } else if (e.audience.includes(self) && !e.read[self]) {
      const priority=e.focus.some(u=>u.id===self);
      events.push({...core,priority,...(priority?{purpose:e.purpose,note:e.note}:{})});
    }
  }
  return {self,guide:guideSnapshot_(db,member,entries),people:member?.role==='Viewer'?[]:people.filter(u=>u.id!==self).map(u=>
    member && member.project!=='*' ? {...u,project:member.project} : u),events:events.reverse(),sent:sent.reverse()};
}

function addActivity_(db,action,p,result,id,records) {
  const member = db.member;
  const requested = p.remindIds === undefined ? [] : p.remindIds;
  if (!Array.isArray(requested) || requested.length>100 || requested.some(v=>typeof v!=='string')) fail_('INVALID_INPUT','提醒名单无效');
  const labels = {createTask:'新建任务',updateTask:'修改任务',createUpdate:'追加动态',editUpdate:'编辑动态',
    editImage:'更新图片',attachResource:'关联资料',setConclusion:'更新有效结论',setWaiting:'修改等待对象',sendReminder:'请重点查看'};
  if (!Object.hasOwn(labels,action)) return;
  const keys = (db.changes||[]).map(c=>c[1]).filter(k=>k!=='Completion_Date');
  const explicit = requested.length>0;
  if (action==='sendReminder' && !explicit) fail_('INVALID_INPUT','请选择提醒对象');
  if (!explicit && ['updateTask','editUpdate'].includes(action) && !keys.some(k=>k!=='Boss_Attention') && !p.attachedResource && !p.imageBase64 && p.Image_URL===undefined) return;
  let update = result.updateId || '';
  let task = result.taskId || '';
  if (action==='sendReminder') { task=p.Task_ID;update=p.Update_ID || ''; }
  if (action==='editImage') { if (p.kind==='Task') task=p.recordId; else update=p.recordId; }
  if (action==='attachResource') {
    if(p.ownerType==='Task') task=p.ownerId;
    if(p.ownerType==='Update') update=p.ownerId;
  }
  let published = true;
  if (update) {
    const row = action==='createUpdate'?p:find_(db,'Update_Log',update).data;
    if (task && task!==row.Task_ID) fail_('INVALID_INPUT','动态与任务不匹配');
    task = row.Task_ID;
    const status = action==='editUpdate' && p.Publish_Status!==undefined?p.Publish_Status:row.Publish_Status;
    if (status==='Archived') return;
    published = status==='Published';
  }
  if (!task && !explicit) return;
  const project = action==='createTask'?p.Project_ID:find_(db,'Task_Master',task).data.Project_ID;
  const users = activityPeople_(member);
  const actor = users.find(u=>u.id===(member?.id || 'admin'));
  const audience = users.filter(u=>u.id!==actor.id && (u.project==='*'||u.project===project) && (published || u.role!=='Viewer'));
  const focus = audience.filter(u=>requested.includes(u.id)).map(({id,name})=>({id,name}));
  if (focus.length!==requested.length) fail_('INVALID_INPUT','提醒对象不可用或无权查看，请刷新后重新选择');
  if (!audience.length) return;
  const fields = {Status:'状态',Progress:'进度',Due_Date:'截止日期',DRI:'负责人',Task_Name:'任务名称',Fact:'客观事实',Impact:'影响评估',Next_Step:'下一步行动',Publish_Status:'发布状态',Category:'分类',Priority:'优先级',Start_Date:'开始日期',Collaborators:'协作者',Task_Type:'任务类型',Update_Type:'动态类型',Update_Date:'日期'};
  const detail = ['updateTask','editUpdate'].includes(action)?keys.map(k=>fields[k]).filter(Boolean).join('、'):'';
  const label = detail || labels[action];
  const purpose=explicit?enum_(p.remindPurpose || '知会',['知会','请确认','请处理','请反馈'],'提醒目的'):'';
  const note=explicit?str_(p.remindNote,'提醒留言',false,300):'';
  const event = {id,task,update,project,purpose,note,actor:{id:actor.id,name:actor.name,avatar:actor.avatar},at:db.now,label,
    audience:explicit && (action==='sendReminder'||(action==='editUpdate'&&!keys.length))?focus.map(u=>u.id):audience.map(u=>u.id),focus,read:{}};
  records.push({key:'PM_EVENT_'+id,value:JSON.stringify(event)});
}

function markActivity_(req,p,member,props,sheetId,rootId) {
  if (!Array.isArray(p.ids)||!p.ids.length||p.ids.length>100|| (p.confirm===true&&p.ids.length!==1)) fail_('INVALID_INPUT','一次只能确认一条重点提醒');
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(5000)) fail_('BUSY','同步繁忙，请重试');
  try {
    if(member&&teamAuth_(req,props,props.getProperty('API_TOKEN')).revision!==member.revision)
      fail_('PROFILE_CHANGED','权限已更新，请刷新');
    const db=teamScope_(database_(sheetId,rootId,'updates'),member);
    const self=member?.id||'admin';
    const ledger=prepareJournal_(db.ss);
    const ids=new Set(p.ids.map(id=>'PM_EVENT_'+id));
    const changes=[];
    for (const entry of ledger.entries) {
      if(!ids.has(entry.key))continue;
      const event=JSON.parse(entry.value);
      if(!activityVisible_(db,event)||!event.audience.includes(self))continue;
      if(event.focus.some(u=>u.id===self)!==(p.confirm===true)) continue;
      ids.delete(entry.key);
      if(event.read[self])continue;
      event.read[self]=db.now;
      changes.push(journalPatch_(ledger.sheetId,entry,event));
    }
    if(ids.size)fail_('FORBIDDEN','提醒已变化，请刷新后确认');
    if(changes.length) {
      Sheets.Spreadsheets.batchUpdate({requests:changes},sheetId);
      try {CacheService.getScriptCache().put('version:'+sheetId,Utilities.getUuid(),21600);} catch(_){}
    }
    return {marked:p.ids};
  } finally {lock.releaseLock();}
}

function teamAllowed_(member,action,p) {
  if (!member || ['getBootstrapData','getDrawerImage','teamLogout','teamVersion','markActivity','setMyDri'].includes(action)) return;
  const allowed = ['setWaiting','setConclusion','sendReminder','createTask','updateTask','createUpdate','editUpdate','attachResource','editImage','notifyUpdateGroup','resolveNotificationRule'];
  if (member.project === '*') allowed.push('saveResource','removeResourceLink');
  if (member.role !== 'Editor' || !allowed.includes(action)) fail_('FORBIDDEN','无此操作权限，请联系管理员');
  if (p.Image_URL && ['createTask','updateTask','createUpdate','editImage'].includes(action)) fail_('FORBIDDEN','请上传图片文件');
  if (action === 'notifyUpdateGroup' && !Array.isArray(p.toIds)) fail_('INVALID_INPUT','请选择收件人');
}

// The account allowlist is independent of the project selector on the client.
// Optional CONTACT_PARTNERS_JSON maps member IDs or project IDs to Partner_ID arrays.
function contactAllowed_(props,member,partner){
  if(!member)return true;
  if(member.role!=='Editor')return false;
  const raw=props.getProperty('CONTACT_PARTNERS_JSON');
  let rules={};
  if(raw)try{rules=JSON.parse(raw)||{};}catch(_){return false;}
  const list=rules[member.id]??rules[member.project];
  return list===undefined?member.project==='*':Array.isArray(list)&&list.includes(partner);
}
function contactDirectory_(props,member){
  if(member && member.role!=='Editor')return [];
  const id=String(props.getProperty('ITEM_MASTER_SPREADSHEET_ID')||'').trim();
  if(!id)fail_('CONFIGURATION','请配置物料表 ITEM_MASTER_SPREADSHEET_ID');
  const book=SpreadsheetApp.openById(id);
  function read(name,fields){
    const sheet=book.getSheetByName(name);
    if(!sheet)fail_('CONFIGURATION','未找到 '+name);
    const rows=sheet.getDataRange().getDisplayValues();
    const header=rows.shift().map(s=>s.trim());
    const keys=fields.split(' ').concat('Is_Archived');
    if(keys.some(k=>header.filter(x=>x===k).length!==1))fail_('CONFIGURATION',name+' 表头异常');
    const seen=new Set(),out=[];
    rows.forEach(row=>{
      const obj={};
      keys.forEach(k=>obj[k]=row[header.indexOf(k)].trim());
      const key=obj[keys[0]];
      if(!key||/^(true|1|是)$/i.test(obj.Is_Archived))return;
      if(seen.has(key))fail_('CONFIGURATION',name+' 编号重复');
      seen.add(key);out.push(obj);
    });
    return out;
  }
  const partners=new Map(read('Partner_Master','Partner_ID Partner_Name').map(p=>[p.Partner_ID,p.Partner_Name]));
  return read('Contact_Master','Contact_ID Partner_ID Contact_Name Role_Title Phone Shipping_Address Is_Default')
    .filter(c=>/^CNT-\d+$/.test(c.Contact_ID)&&c.Contact_Name&&partners.has(c.Partner_ID)&&contactAllowed_(props,member,c.Partner_ID))
    .map(c=>{
      c.Partner_Name=partners.get(c.Partner_ID);
      // The opaque stamp never contains a phone number or address.
      c.stamp=hash_(canonical_([id,c.Contact_ID,c.Partner_ID,c.Contact_Name,c.Partner_Name,c.Phone,c.Shipping_Address])).slice(0,20);
      return c;
    });
}
function savedShipping_(ss,props,member,key){
  if(!/^CNT-\d+@[a-f0-9]{20}$/.test(key))return null;
  const entry=journalEntries_(ss,'PM_SHIP_'+key)[0];
  if(!entry)return null;
  const c=JSON.parse(entry.value);
  return contactAllowed_(props,member,c.Partner_ID)?c:null;
}
function captureShipping_(db,props,p,records){
  const keys=new Set();
  for(const v of [p.Fact,p.Impact,p.Next_Step,p.Image_Description,p.Task_Name]){
    const re=/〔(CNT-\d+@[0-9a-f]{20})｜[^〔〕\r\n]+〕/g;
    let m;while((m=re.exec(String(v||''))))keys.add(m[1]);
  }
  if(!keys.size)return;
  const existing=new Set(journalEntries_(db.ss).map(e=>e.key));
  let directory;
  for(const key of keys){
    if(existing.has('PM_SHIP_'+key))continue;
    if(!directory)directory=contactDirectory_(props,db.member);
    const c=directory.find(r=>r.Contact_ID+'@'+r.stamp===key);
    if(!c)fail_('INVALID_INPUT','收货资料已变更或无权访问，请重新选择联系人');
    records.push({key:'PM_SHIP_'+key,value:JSON.stringify(c)});
  }
}
function contactMail_(value,lookup){
  return String(value||'').replace(/〔(CNT-\d+)(@[a-f0-9]{20})?｜([^〔〕\r\n]+)〕/g,function(_,id,stamp,label){
    if(!stamp)return label;
    if(!lookup)return '【收货人 · '+label+'】';
    const c=lookup(id+stamp);
    if(!c)fail_('FORBIDDEN','无法获取完整收货信息');
    return [c.Partner_Name,c.Contact_Name,c.Phone||'电话未填写',c.Shipping_Address||'地址未填写'].join(' · ');
  });
}

function itemCatalog_(props, sheetId, member) {
  const id = (props.getProperty('ITEM_MASTER_SPREADSHEET_ID') || '').trim();
  if (!id || id === sheetId) fail_('CONFIGURATION','请配置物料表 ITEM_MASTER_SPREADSHEET_ID');
  let project = '*';
  if (member && member.project !== '*') {
    const rows = SpreadsheetApp.openById(sheetId).getSheetByName('Project_Master').getDataRange().getDisplayValues();
    const keys = rows.shift();
    const row = rows.find(r=>r[keys.indexOf('Project_ID')] === member.project);
    project = row && String(row[keys.indexOf('Project_Code')] || '').trim();
    if (!project || project === '*' || row[keys.indexOf('Is_Archived')] === 'TRUE') fail_('FORBIDDEN','项目不可用');
  }
  const cache = CacheService.getScriptCache(), key = 'catalog:v1:'+id;
  const saved = cache.get(key);
  let items;
  if (saved) items = JSON.parse(saved);
  else {
    const sheet = SpreadsheetApp.openById(id).getSheetByName('Item_Master');
    if (!sheet) fail_('CONFIGURATION','找不到 Item_Master');
    const rows = sheet.getDataRange().getDisplayValues();
    const header = rows.shift().map(s=>s.trim());
    const fields = 'Item_ID Item_Name Part_Number Alias_Names Item_Type Unit Project_Code Status'.split(' ');
    if (fields.some(f=>header.filter(x=>x===f).length!==1)) fail_('CONFIGURATION','物料表列名缺失或重复');
    const seen = new Set();
    items = rows.filter(r=>r[header.indexOf('Item_ID')]||r[header.indexOf('Item_Name')]).map(r=>{
      const item = {};
      fields.forEach(f=>item[f]=r[header.indexOf(f)].trim());
      if (!/^ITM-\d+$/.test(item.Item_ID)||seen.has(item.Item_ID)||!item.Item_Name||/[〔〕\r\n]/.test(item.Item_Name))
        fail_('CONFIGURATION','请检查物料编号重复或名称格式');
      seen.add(item.Item_ID);
      return item;
    });
    const json = JSON.stringify(items);
    if(json.length<24000) cache.put(key,json,120);
  }
  return {items:items.filter(r=>project==='*'||r.Project_Code===project||r.Project_Code==='Common')};
}

function dispatch_(req) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('API_TOKEN');
  const sheetId = props.getProperty('SPREADSHEET_ID');
  const rootId = props.getProperty('DRIVE_ROOT_FOLDER_ID');
  if (typeof req.action !== 'string') fail_('INVALID_INPUT','操作格式无效');
  const member = teamAuth_(req, props, token);
  if (req.action === 'teamLogin') {
    if (!member) fail_('UNAUTHORIZED','请使用成员密钥');
    return {member};
  }
  if (req.action === 'teamLogout') return {};
  if (req.action === 'teamAudit' && !member) {
    const admin=Object.entries(props.getProperties()).filter(([k])=>k.startsWith(TEAM_KEY))
      .flatMap(([,v])=>JSON.parse(v).adminLog||[]);
    const recent=journalEntries_(SpreadsheetApp.openById(sheetId)).filter(e=>e.key.startsWith('PM_REQUEST_'))
      .slice(-60).map(e=>JSON.parse(e.value).audit).filter(Boolean).reverse();
    return {entries:recent.concat(admin).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,60)};
  }
  if (req.action === 'teamVersion') return {profile:member,scope:member?hash_(canonical_([sheetId,rootId,member.id,member.role,member.project])):'',version: CacheService.getScriptCache().get('version:'+sheetId) || ''};
  if(member && req.memberRevision!==undefined && req.memberRevision!==(member.revision||0))
    fail_('PROFILE_CHANGED','权限已更新，请刷新');
  if (!sheetId || !rootId) fail_('CONFIGURATION', '服务端未配置 Sheet 或 Drive 根目录');
  if ((req.spreadsheetId && req.spreadsheetId !== sheetId) || (req.driveRootId && req.driveRootId !== rootId)) {
    fail_('TARGET_MISMATCH', '浏览器配置与服务端目标不一致');
  }
  const p = req.payload ?? {};
  if (typeof p !== 'object' || Array.isArray(p)) fail_('INVALID_INPUT', 'payload 必须为对象');
  if(req.action==='contactCatalog')return {contacts:contactDirectory_(props,member).map(c=>{
    const {Phone,stamp,...index}=c;return {...index,hasPhone:!!Phone};
  })};
  if(req.action==='contactDetail'){
    const contact=contactDirectory_(props,member).find(c=>c.Contact_ID===p.id);
    return {contact:contact||null};
  }
  if(req.action==='contactHistory'){
    if(!Array.isArray(p.keys)||p.keys.length>50)fail_('INVALID_INPUT','请分批查看收货信息');
    const ss=SpreadsheetApp.openById(sheetId),cards={};
    for(const key of new Set(p.keys)){
      if(typeof key!=='string')continue;
      const c=savedShipping_(ss,props,member,key);
      if(c)cards[key]=c;
    }
    return {cards};
  }
  if (req.action === 'itemCatalog') return itemCatalog_(props,sheetId,member);
  if (req.action === 'itemLocation') {
    if (!itemCatalog_(props,sheetId,member).items.some(r=>r.Item_ID===p.id))
      fail_('FORBIDDEN','当前物料不可用');
    const book = SpreadsheetApp.openById(props.getProperty('ITEM_MASTER_SPREADSHEET_ID').trim());
    const tab = book.getSheetByName('Item_Master');
    const rows = tab.getDataRange().getDisplayValues();
    const head = rows.shift();
    const hits = rows.map((r,i)=>r[head.indexOf('Item_ID')]===p.id?i+2:0).filter(Boolean);
    if(hits.length!==1)fail_('NOT_FOUND','物料编号已更改，请刷新物料库');
    return {url:'https://docs.google.com/spreadsheets/d/'+book.getId()+'/edit#gid='+tab.getSheetId()+'&range=A'+hits[0]+':J'+hits[0]};
  }
  teamAllowed_(member, req.action, p);
  if(req.action==='markActivity') return markActivity_(req,p,member,props,sheetId,rootId);
  if (['teamAdd','teamDisable','teamList','teamEdit','teamRotate'].includes(req.action)) return teamAdmin_(req.action, p, props, sheetId);
  if (['saveResourceShare', 'listResourceShares', 'revokeResourceShare'].includes(req.action)) {
    return resourceShareAdmin_(req.action, p, sheetId, rootId);
  }
  if (req.action === 'getDrawerImage') return drawerImage_(teamScope_(database_(sheetId, rootId,'updates'),member), p);
  if (req.action === 'migrateCategoryMaster') return migrateCategoryMaster_(sheetId, rootId, p.dryRun);
  if (req.action === 'listNotificationRules' || req.action === 'resolveNotificationRule') {
    const db = teamScope_(database_(sheetId, rootId),member);
    const rules = notificationRules_(db);
    if (req.action === 'listNotificationRules') return { rules: rules.rows.map(({ data }) => data) };
    const { projectId, taskId } = notificationScope_(db, p);
    return resolveNotificationRule_(db, rules, projectId, taskId);
  }
  if (req.action === 'listTaskAssignments') {
    const taskId = str_(p.taskId, 'Task_ID', true, 150);
    const ss = SpreadsheetApp.openById(sheetId);
    return { assignments: journalEntries_(ss, taskAssignmentKey_(taskId)).map(entry => JSON.parse(entry.value)).filter(item => item.taskId && item.role !== 'cc') };
  }
  if (req.action === 'completeAssignment') {
    const taskId = str_(p.taskId, 'Task_ID', true, 150);
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) fail_('BUSY', '另一笔写入正在处理');
    try {
      const ss = SpreadsheetApp.openById(sheetId);
      const key = taskAssignmentKey_(taskId);
      const journal = prepareJournal_(ss);
      const entry = journal.entries.find(item => item.key === key && JSON.parse(item.value).role !== 'cc' && JSON.parse(item.value).id === p.assignmentId);
      if (!entry) fail_('NOT_FOUND', '找不到这条指派');
      const assignment = JSON.parse(entry.value);
      if (!assignment.completedAt) {
        assignment.completedAt = new Date().toISOString();
        journal.requests.push(journalPatch_(journal.sheetId, entry, assignment));
      }
      if (journal.requests.length) Sheets.Spreadsheets.batchUpdate({ requests: journal.requests }, sheetId);
      return { assignment };
    } finally {
      lock.releaseLock();
    }
  }
  const guideAction=(db,p,id)=>guideWrite_(db,p,id,req.action);
  const actions = {setMyDri:guideAction,setConclusion:guideAction,setWaiting:guideAction, sendReminder:()=>({}), registerProject: register_, createTask: createTask_, updateTask: updateTask_,
    createUpdate: createUpdate_, editUpdate: editUpdate_, attachResource: attach_, archiveRecord: archive_, saveResource: saveResource_, removeResourceLink: removeResourceLink_, editImage: editImage_, notifyUpdateGroup: prepareUpdateNotification_, notifyUpdate: prepareUpdateNotification_,
    saveNotificationRule: saveNotificationRule_ };
  if (req.action === 'getBootstrapData' || req.action === 'scanDriveProjects') {
    const syncVersion=CacheService.getScriptCache().get('version:'+sheetId)||'';
    const db = teamScope_(database_(sheetId, rootId),member);
    if (req.action === 'getBootstrapData') {
      const entries = journalEntries_(db.ss);
      return { syncVersion, scope:member?hash_(canonical_([sheetId,rootId,member.id,member.role,member.project])):'', activity:activitySnapshot_(db,member,entries), schemaVersion: '1.2', teamEnabled:true, taskBossAttention: true, workbenchStorage: Boolean(props.getProperty('WORKBENCH_ROOT_FOLDER_ID')), data: { ...Object.fromEntries(Object.entries(db.tables).map(
        ([name, t]) => [name, t.rows.map(row => row.data)])), Category_Master: categoryRows_(db.ss) },
        notificationReceipts: member?.role === 'Viewer' ? [] : bootstrapNotificationReceipts_(db,entries),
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
  let held = true;
  try {
    if (member && teamAuth_(req, props, token).revision!==member.revision) fail_('PROFILE_CHANGED','权限已更新，请刷新');
    const key = 'PM_REQUEST_' + id;
    const digest = hash_(canonical_(member ? [member.id, req.action, p] : [req.action, p]));
    const cache = CacheService.getScriptCache();
    const cached = cache.get(sheetId + ':' + key);
    const metadata = cached || journalEntries_(SpreadsheetApp.openById(sheetId), key)[0]?.value;
    if (metadata) {
      const prior = JSON.parse(metadata);
      if (prior.digest !== digest) fail_('REQUEST_CONFLICT', '同一请求 ID 已用于其他内容');
      return { ...prior.result, deduplicated: true };
    }
    const basic = !p.attachedResource && ['createTask','updateTask','createUpdate','editUpdate','editImage'].includes(req.action);
    const narrow = basic ? (['createTask','updateTask'].includes(req.action) ? 'tasks' : 'updates') : '';
    const db = teamScope_(database_(sheetId, rootId, narrow),member);
    if (member && req.action === 'updateTask' && p.baseTask && !Object.hasOwn(p.baseTask,'Project_ID')) fail_('VERSION_CONFLICT','请刷新任务');
    const before=cache.get('version:'+sheetId)||'';
    if(req.delta===true && basic && !p.remindIds?.length && !p.imageBase64 && p.Image_URL===undefined &&
      req.action!=='editImage' && p.Publish_Status!=='Archived') db.deltaRows=[];
    db.operationKey = id + '-' + digest.slice(0, 12);
    db.actor = member?.email || 'Admin';
    db.member = member;
    if (req.action === 'notifyUpdateGroup') {
      try {
        GmailApp.getAliases();
      } catch (error) {
        console.error('Gmail authorization check failed:', error.name);
        fail_('GMAIL_UNAVAILABLE', '无法访问 Gmail。请在 Apps Script 编辑器运行 checkMailAuthorization，完成发信账号授权后重试。');
      }
    }
    const output = actions[req.action](db, p, id);
    const notification = ['notifyUpdate', 'notifyUpdateGroup'].includes(req.action) ? output : null;
    const result = notification ? { notificationStatus: 'unknown' } : output;
    const audit = { at:db.now, actor:db.actor, action:req.action,
      target: p.Update_ID || p.updateId || p.recordId || output.updateId || p.Task_ID || output.taskId || output.resourceId || output.projectId || '',
      changes:db.changes || [] };
    if(req.action==='createTask'||(db.changes||[]).some(c=>c[0]==='Task_Master'&&['Due_Date','Status','Progress'].includes(c[1]))){
      audit.plan={task:p.Task_ID||output.taskId,project:db.tables.Task_Master.byId.get(p.Task_ID)?.data.Project_ID||p.Project_ID,
        day:db.today,due:p.Due_Date||'',reason:db.scheduleReason||'',by:member?.name||'管理员'};
    }
    const journal = JSON.stringify({ digest, result, audit });
    const ledger = prepareJournal_(db.ss, false, db.newFolderSheetId);
    const records = [{ key, value: journal }, ...(db.assignments || []).map(assignment => ({
      key: taskAssignmentKey_(assignment.taskId), value: JSON.stringify(assignment)
    }))];
    if(['createTask','createUpdate','editUpdate','updateTask','editImage'].includes(req.action))
      captureShipping_(db,props,p,records);
    if(db.guide) records.push(db.guide);
    addActivity_(db,req.action,p,output,id,records);
    db.requests.push(...ledger.requests, journalAppend_(ledger.sheetId, records));
    Sheets.Spreadsheets.batchUpdate({ requests: db.requests }, sheetId);
    try { cache.put(sheetId + ':' + key, journal, 21600); } catch (_) { /* The Sheets receipt remains authoritative. */ }
    try { cache.put('version:'+sheetId, id, 21600); } catch (_) {}
    if (notification) {
      lock.releaseLock();
      held = false;
      // Reserve the request before sending so transport retries cannot resend it.
      try {
        if (req.action === 'notifyUpdateGroup') {
          const { to, subject, body, cc, htmlBody, inlineImages } = notification;
          GmailApp.sendEmail(to, subject, body, { ...(member ? {name:member.name + ' · PM Workbench',replyTo:member.email} : {}), ...(cc ? { cc } : {}), htmlBody, ...(inlineImages ? { inlineImages } : {}) });
        } else {
          MailApp.sendEmail(notification);
        }
        const sentAt = new Date().toISOString();
        const receipts = (db.assignments || []).map(item => ({ ...item, sentAt, delivery: 'sent' }));
        if (receipts.length) {
          try {
            held = lock.tryLock(5000);
            if (!held) throw Error('Busy');
            const ss = SpreadsheetApp.openById(sheetId);
            const journalSheet = ss.getSheetByName(PM_JOURNAL_SHEET);
            const byId = new Map(receipts.map(receipt => [receipt.id, receipt]));
            const requests = journalEntries_(ss, taskAssignmentKey_(db.assignments[0].taskId)).flatMap(entry => {
              const assignment = JSON.parse(entry.value);
              return byId.has(assignment.id)
                ? [journalPatch_(journalSheet.getSheetId(), entry, byId.get(assignment.id))] : [];
            });
            if (requests.length) Sheets.Spreadsheets.batchUpdate({ requests }, sheetId);
          } catch (_) { /* Keep persisted assignments with unconfirmed delivery. */ }
        }
        return { notificationStatus: 'sent', notificationReceipts: receipts };
      } catch (error) {
        console.error('Notification send failed:', req.action, id, error.name);
        return { notificationStatus: 'unknown' };
      }
    }
    // Keep the idempotency receipt small. Replays use the full read path.
    if(db.deltaRows?.length && !result.pendingProgress){
      try{
        const rows=db.deltaRows.map(({table,row})=>table==='Task_Master'?
          {table,row,revision:revision_({data:row})}:{table,row});
        return {...result,delta:{before,version:id,rows}};
      }catch(_){ /* the batch already committed */ }
    }
    return result;
  } finally {
    if (held) lock.releaseLock();
  }
}

function viewerConfig_() {
  const props = PropertiesService.getScriptProperties();
  const clientId = props.getProperty('VIEWER_GOOGLE_CLIENT_ID');
  const clientSecret = props.getProperty('VIEWER_GOOGLE_CLIENT_SECRET');
  const origin = props.getProperty('VIEWER_WEB_ORIGIN');
  const sheetId = props.getProperty('SPREADSHEET_ID');
  if (!clientId || !clientSecret || !/^https:\/\/[a-z0-9.-]+$/i.test(origin ?? '') || !sheetId) {
    fail_('VIEWER_CONFIG', 'Viewer sign-in is not configured');
  }
  return { clientId, clientSecret, origin, sheetId };
}

function viewerClaims_(idToken, clientId) {
  let claims;
  try {
    // The ID token comes directly from Google's HTTPS token endpoint after code exchange.
    const parts = idToken.split('.');
    if (parts.length !== 3) throw new Error('Invalid ID token');
    const bytes = Utilities.base64DecodeWebSafe(parts[1].padEnd(Math.ceil(parts[1].length / 4) * 4, '='));
    claims = JSON.parse(Utilities.newBlob(bytes).getDataAsString('UTF-8'));
  } catch (_) {
    fail_('UNAUTHORIZED', 'Google account could not be verified');
  }
  const email = String(claims?.email ?? '').toLowerCase();
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims?.iss) ||
      claims.aud !== clientId || (claims.azp && claims.azp !== clientId) ||
      typeof claims.sub !== 'string' || !claims.sub || !Number.isFinite(claims.exp) ||
      claims.exp <= Date.now() / 1000 || claims.email_verified !== true || !/^[^\s@]+@gmail\.com$/.test(email)) {
    fail_('UNAUTHORIZED', 'Google account could not be verified');
  }
  return email;
}

function viewerGrants_(ss, email) {
  const sheet = ss.getSheetByName('Viewer_Access');
  if (!sheet) fail_('VIEWER_CONFIG', 'Viewer_Access is missing');
  const [header, ...rows] = sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), 3).getValues();
  if (header.join(',') !== 'Google_Email,Project_ID,Enabled') fail_('VIEWER_CONFIG', 'Viewer_Access headers are invalid');
  const grants = new Set(rows.filter(([address, , enabled]) => enabled === true &&
    String(address).trim().toLowerCase() === email).map(([, project]) => String(project).trim()).filter(Boolean));
  if (!grants.size) fail_('FORBIDDEN', 'This Google account has no viewer access');
  return grants;
}

function viewerDispatch_(action, payload) {
  const { clientId, clientSecret, origin, sheetId } = viewerConfig_();
  if (action === 'viewerConfig') return { clientId, origin };
  const cache = CacheService.getScriptCache();
  if (action === 'viewerLogin') {
    const code = payload?.code;
    if (typeof code !== 'string' || !code || code.length > 4096) fail_('UNAUTHORIZED', 'Invalid Google authorization code');
    const response = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
      method: 'post', followRedirects: false, muteHttpExceptions: true,
      payload: { code, client_id: clientId, client_secret: clientSecret, redirect_uri: origin, grant_type: 'authorization_code' }
    });
    if (response.getResponseCode() !== 200) fail_('UNAUTHORIZED', 'Google sign-in failed. Please sign in again.');
    const email = viewerClaims_(JSON.parse(response.getContentText()).id_token, clientId);
    viewerGrants_(SpreadsheetApp.openById(sheetId), email);
    const session = Utilities.getUuid() + Utilities.getUuid();
    cache.put('viewer:' + hash_(session), email, 3600);
    return { session, email };
  }
  const session = payload?.session;
  if (typeof session !== 'string' || !/^[a-f0-9-]{72}$/i.test(session)) fail_('UNAUTHORIZED', 'Please sign in again');
  const key = 'viewer:' + hash_(session);
  if (action === 'viewerLogout') {
    cache.remove(key);
    return {};
  }
  const email = cache.get(key);
  if (!email) fail_('UNAUTHORIZED', 'Viewer session expired. Please sign in again.');
  const grants = viewerGrants_(SpreadsheetApp.openById(sheetId), email);
  return { data: viewerData_(database_(sheetId, ''), grants) };
}

function viewerData_(db, grants) {
  const rows = name => db.tables[name].rows.map(row => row.data);
  const pick = (records, fields) => records.map(row =>
    Object.fromEntries(fields.split(' ').map(key => [key, row[key] ?? ''])));
  const projects = rows('Project_Master').filter(row => !archived_(row) && (grants.has('*') || grants.has(row.Project_ID)));
  const projectIds = new Set(projects.map(row => row.Project_ID));
  const tasks = rows('Task_Master').filter(row => !archived_(row) && projectIds.has(row.Project_ID));
  const taskProjects = new Map(tasks.map(row => [row.Task_ID, row.Project_ID]));
  const updates = rows('Update_Log').filter(row => row.Publish_Status === 'Published' && projectIds.has(row.Project_ID) &&
    (!row.Task_ID || taskProjects.get(row.Task_ID) === row.Project_ID));
  const updateProjects = new Map(updates.map(row => [row.Update_ID, row.Project_ID]));
  const resources = new Map(rows('Resource_Master').filter(row => !archived_(row)).map(row => [row.Resource_ID, row]));
  const links = {};
  const resourceIds = new Set();
  for (const [type, parentProject] of [['Project', id => projectIds.has(id) ? id : undefined],
    ['Task', id => taskProjects.get(id)], ['Update', id => updateProjects.get(id)]]) {
    const name = type + '_Resource_Relation';
    const parent = type + '_ID';
    const related = rows(name).filter(row => {
      const project = parentProject(row[parent]);
      const resource = resources.get(row.Resource_ID);
      return project && resource && (resource.Scope === 'Global' || resource.Owner_Project_ID === project);
    });
    related.forEach(row => resourceIds.add(row.Resource_ID));
    links[name] = pick(related, 'Relation_ID ' + parent + ' Resource_ID Relation_Type');
  }
  return {
    Project_Master: pick(projects, 'Project_ID Project_Code Project_Name Project_Phase Project_Status Target_Date'),
    Task_Master: pick(tasks, 'Task_ID Project_ID Category Task_Name Task_Type Status Progress Start_Date Due_Date Priority DRI Collaborators Sort_Order Image_URL Image_Description'),
    Update_Log: pick(updates, 'Update_ID Project_ID Task_ID Update_Date Update_Type Fact Impact Next_Step Publish_Status Image_URL Image_Description'),
    Resource_Master: pick([...resourceIds].map(id => resources.get(id)), 'Resource_ID Resource_Name Resource_Type Link Scope Owner_Project_ID'),
    DRI_Master: [],
    ...links,
    Category_Master: pick(categoryRows_(db.ss), 'Category_Name Sort_Order Active')
  };
}

const RESOURCE_FOLDER_TABLE = 'Resource_Folder_Relation';
const RESOURCE_FOLDER_HEADERS = ['Resource_ID', 'Parent_Folder_URL', 'Legacy_Folder_Resource_ID'];
const PARENT_FOLDER_NOTE = 'PM_PARENT_FOLDER_URL=';

function database_(sheetId, rootId, narrow = '') {
  const ss = SpreadsheetApp.openById(sheetId);
  const zone = ss.getSpreadsheetTimeZone();
  const tables = {};
  const schemas = narrow ? {Project_Master: TABLES.Project_Master, Task_Master: TABLES.Task_Master,
    ...(narrow === 'updates' ? {Update_Log:TABLES.Update_Log} : {})} : ss.getSheetByName(RESOURCE_FOLDER_TABLE)
    ? { ...TABLES, [RESOURCE_FOLDER_TABLE]: RESOURCE_FOLDER_HEADERS } : TABLES;
  for (const [name, baseHeaders] of Object.entries(schemas)) {
    const sheet = ss.getSheetByName(name);
    const headers = name === 'Task_Master' && sheet?.getLastColumn() === baseHeaders.length + 1
      ? [...baseHeaders, 'Boss_Attention'] : baseHeaders;
    if (!sheet || sheet.getLastColumn() !== headers.length) fail_('SCHEMA_MISMATCH', name + ' 的列数不符合 V1.2');
    const values = sheet.getRange(1, 1, sheet.getLastRow(), headers.length).getValues();
    if (headers.some((field, index) => values[0][index] !== field)) fail_('SCHEMA_MISMATCH', name + ' 的表头不符合 V1.2');
    const imageColumn = headers.indexOf("Image_URL") + 1;
    const imageNotes = imageColumn && sheet.getLastRow() > 1
      ? sheet.getRange(2, imageColumn, sheet.getLastRow() - 1, 1).getNotes?.() : null;
    const linkNotes = name === 'Resource_Master' && values.length > 1
      ? sheet.getRange(2, headers.indexOf('Link') + 1, values.length - 1, 1).getNotes?.() : null;
    const resourceNotes = name === 'Resource_Master' && values.length > 1
      ? sheet.getRange(2, headers.indexOf('Resource_Type') + 1, values.length - 1, 1).getNotes?.() : null;
    const rows = [];
    const byId = new Map();
    values.slice(1).forEach((cells, index) => {
      if (cells[0] === '') return;
      const data = Object.fromEntries(headers.map((field, col) => [field, cellValue_(cells[col], field, zone)]));
      if (imageNotes?.[index]?.[0]) data.Image_Description = imageNotes[index][0];
      const id = String(cells[0]);
      if (byId.has(id)) fail_('SCHEMA_MISMATCH', name + ' 存在重复主键');
      const row = { data, index: index + 1 };
      if (name === 'Resource_Master') {
        row.linkNote = linkNotes?.[index]?.[0] || '';
        const parent = row.linkNote.split('\n').find(line => line.startsWith(PARENT_FOLDER_NOTE));
        if (parent !== undefined) data.Parent_Folder_URL = parent.slice(PARENT_FOLDER_NOTE.length);
        row.resourceTypeNote = resourceNotes?.[index]?.[0] || '';
        const icon = RESOURCE_ICON_NOTE.exec(row.resourceTypeNote);
        if (icon) data.Resource_Icon = icon[1];
      }
      rows.push(row);
      byId.set(id, row);
    });
    tables[name] = { sheetId: sheet.getSheetId(), headers, rows, byId };
  }
  const folderRelations = narrow ? new Map() : resolveResourceFolders_(tables);
  const now = new Date();
  return { ss, rootId, tables, folderRelations, requests: [], now: now.toISOString(), today: Utilities.formatDate(now, 'Asia/Shanghai', 'yyyy-MM-dd') };
}

function resolveResourceFolders_(tables) {
  const resources = tables.Resource_Master;
  const persisted = tables[RESOURCE_FOLDER_TABLE]?.byId || new Map();
  const relations = new Map();
  const owners = new Map();
  const pairedFolders = new Map();
  for (const kind of ['Project', 'Task', 'Update']) {
    const table = tables[kind + '_Resource_Relation'];
    for (const { data } of table.rows) {
      if (data.Relation_ID.endsWith('-file')) {
        const pair = table.byId.get(data.Relation_ID.replace(/-file$/, '-folder'))?.data;
        if (pair && pair[kind + '_ID'] === data[kind + '_ID'] && pair.Relation_Type === data.Relation_Type) {
          if (!pairedFolders.has(data.Resource_ID)) pairedFolders.set(data.Resource_ID, new Set());
          pairedFolders.get(data.Resource_ID).add(pair.Resource_ID);
        }
      }
      if (!owners.has(data.Resource_ID)) owners.set(data.Resource_ID, new Set());
      owners.get(data.Resource_ID).add(JSON.stringify([kind, data[kind + '_ID'], data.Relation_Type]));
    }
  }
  for (const { data } of resources.rows) {
    if (archived_(data)) continue;
    const saved = persisted.get(data.Resource_ID)?.data;
    const paired = pairedFolders.get(data.Resource_ID);
    const generatedId = data.Resource_ID.endsWith('-file') ? data.Resource_ID.replace(/-file$/, '-folder') : '';
    const candidateId = paired?.size === 1 ? [...paired][0] : paired?.size ? '' : generatedId;
    const candidate = resources.byId.get(candidateId)?.data;
    const parentOwners = owners.get(data.Resource_ID) || new Set();
    const candidateOwners = candidate ? owners.get(candidate.Resource_ID) : null;
    const legacy = candidate && !archived_(candidate) && candidate.Resource_Type === 'Folder' &&
      candidate.Scope === data.Scope && candidate.Owner_Project_ID === data.Owner_Project_ID &&
      candidateOwners && [...candidateOwners].some(key => parentOwners.has(key)) ? candidate : null;
    const legacyId = saved?.Legacy_Folder_Resource_ID || legacy?.Resource_ID || '';
    const parent = saved ? saved.Parent_Folder_URL : data.Parent_Folder_URL ?? legacy?.Link;
    if (parent === undefined && !legacyId) continue;
    const folder = resources.byId.get(legacyId)?.data;
    const folderOwners = owners.get(legacyId);
    if (folder && legacyId === generatedId && folderOwners?.size && [...folderOwners].every(key => parentOwners.has(key))) {
      folder.Is_Resource_Companion = true;
    }
    data.Parent_Folder_URL = parent || '';
    if (legacyId) data.Legacy_Folder_Resource_ID = legacyId;
    relations.set(data.Resource_ID, { Resource_ID: data.Resource_ID,
      Parent_Folder_URL: data.Parent_Folder_URL, Legacy_Folder_Resource_ID: legacyId });
  }
  return relations;
}

function ensureResourceFolderTable_(db, resourceId = '') {
  let table = db.tables[RESOURCE_FOLDER_TABLE];
  if (!table) {
    const ids = new Set(db.ss.getSheets().map(sheet => sheet.getSheetId()));
    let sheetId = 1;
    while (ids.has(sheetId)) sheetId++;
    table = { sheetId, headers: RESOURCE_FOLDER_HEADERS, byId: new Map() };
    db.tables[RESOURCE_FOLDER_TABLE] = table;
    db.newFolderSheetId = sheetId;
    db.requests.push({ addSheet: { properties: {
      sheetId, title: RESOURCE_FOLDER_TABLE, gridProperties: { columnCount: RESOURCE_FOLDER_HEADERS.length }
    } } });
    append_(db, RESOURCE_FOLDER_TABLE, Object.fromEntries(RESOURCE_FOLDER_HEADERS.map(key => [key, key])));
    for (const [id, relation] of db.folderRelations) {
      if (id !== resourceId) append_(db, RESOURCE_FOLDER_TABLE, relation);
    }
  }
  return table;
}

function saveResourceFolder_(db, resourceId, parent) {
  const table = ensureResourceFolderTable_(db, resourceId);
  const existing = table.byId.get(resourceId);
  if (existing) patch_(db, RESOURCE_FOLDER_TABLE, existing, { Parent_Folder_URL: parent });
  else append_(db, RESOURCE_FOLDER_TABLE, { Resource_ID: resourceId, Parent_Folder_URL: parent,
    Legacy_Folder_Resource_ID: db.folderRelations.get(resourceId)?.Legacy_Folder_Resource_ID || '' });
}

// Run from the Apps Script editor to materialize confirmed legacy links before the first resource edit.
function initializeResourceFolderRelations() {
  const props = PropertiesService.getScriptProperties();
  const sheetId = props.getProperty('SPREADSHEET_ID');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('BUSY', '另一项写入正在处理');
  try {
    const db = database_(sheetId, props.getProperty('DRIVE_ROOT_FOLDER_ID'));
    const table = ensureResourceFolderTable_(db);
    if (!db.newFolderSheetId) {
      for (const [id, relation] of db.folderRelations) {
        if (!table.byId.has(id)) append_(db, RESOURCE_FOLDER_TABLE, relation);
      }
    }
    if (db.requests.length) Sheets.Spreadsheets.batchUpdate({ requests: db.requests }, sheetId);
    return { relations: db.folderRelations.size, changed: db.requests.length > 0 };
  } finally {
    lock.releaseLock();
  }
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

// Add the optional trailing column in the same locked batch as the first opt-in.
function prepareTaskAttention_(db, fields) {
  const table = db.tables.Task_Master;
  if (fields.Boss_Attention === undefined || table.headers.includes('Boss_Attention')) return;
  if (!fields.Boss_Attention) {
    delete fields.Boss_Attention;
    return;
  }
  const width = table.headers.length;
  if (db.ss.getSheetByName('Task_Master').getMaxColumns() === width) {
    db.requests.push({ appendDimension: { sheetId: table.sheetId, dimension: 'COLUMNS', length: 1 } });
  }
  table.headers = [...table.headers, 'Boss_Attention'];
  patch_(db, 'Task_Master', { index: 0 }, { Boss_Attention: 'Boss_Attention' });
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
  prepareTaskAttention_(db, fields);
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
  const fields = taskFields_(p);
  if (p.Category !== undefined) validateCategory_(db, fields.Category);
  if (p.Task_Name !== undefined) fields.Task_Name = str_(p.Task_Name, 'Task_Name', true);
  if (p.imageBase64 || p.Image_URL !== undefined || p.attachedResource) checkRevision_(task, p);
  else checkTaskWrite_(task, p, fields);
  prepareTaskAttention_(db, fields);
  checkTaskDates_({ ...task.data, ...fields });
  if(fields.Due_Date!==undefined && task.data.Due_Date && fields.Due_Date!==task.data.Due_Date){
    const required=!fields.Due_Date || fields.Due_Date>task.data.Due_Date;
    db.scheduleReason=str_(p.Schedule_Reason,'调整原因',false,300);
    if(required && !db.scheduleReason)fail_('INVALID_INPUT','推迟或清空截止日期时请填写调整原因');
  }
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
  let pendingProgress = false;
  if (task && (status || progress !== '')) {
    const fields = {};
    if (status) fields.Status = status;
    if (progress !== '') fields.Progress = progress;
    try { checkTaskWrite_(task, p, fields); }
    catch (error) {
      if (error.code !== 'VERSION_CONFLICT' || p.keepTextOnConflict !== true ||
          p.baseTask?.Project_ID !== projectId || !['Progress','Status','Completion_Date'].every(k=>Object.hasOwn(p.baseTask,k))) throw error;
      pendingProgress = true;
    }
    if (!pendingProgress) {
      applyStatus_(fields, task.data, day);
      patch_(db, 'Task_Master', task, { ...fields, ...version_(db, task) });
    }
  }
  const resourceIds = p.attachedResource ? addResource_(db, 'Update', updateId, projectId, p.attachedResource, id) : [];
  const imageUrl = image_(db, project, 'Updates', p, day);
  append_(db, 'Update_Log', { Update_ID: updateId, Project_ID: projectId, Task_ID: task?.data.Task_ID || '',
    Update_Date: day, Update_Type: type, Fact: fact, Impact: impact, Next_Step: next,
    Status_After_Update: pendingProgress ? '' : status, Progress_After_Update: pendingProgress ? '' : status === 'Done' || (task?.data.Status === 'Done' && !status && progress !== '') ? 1 : progress,
    Boss_Attention: boss, Publish_Status: publish, Source: ACTOR, Created_At: db.now, Created_By: db.actor || ACTOR, Image_URL: imageUrl, Image_Description: imageNote_(p, imageUrl) });
  return { updateId, resourceIds, ...(pendingProgress ? {pendingProgress:true} : {}) };
}


function editUpdate_(db, p) {
  const row = find_(db, 'Update_Log', p.Update_ID);
  if (row.data.Publish_Status === 'Archived') fail_('NOT_FOUND', '动态已归档');
  if (row.data.Task_ID !== p.Task_ID) fail_('INVALID_INPUT', '动态所属任务已变更');
  const validators = {
    Update_Date: value => date_(value) || fail_('INVALID_INPUT', '请选择动态日期'),
    Update_Type: value => enum_(value, ['Progress', 'Risk', 'Blocker', 'Decision', 'Milestone', 'General'], 'Update_Type'),
    Publish_Status: value => enum_(value, ['Draft', 'Published'], 'Publish_Status'),
    Fact: value => str_(value, 'Fact', true, 10000),
    Impact: value => str_(value, 'Impact', false, 10000),
    Next_Step: value => str_(value, 'Next_Step', false, 10000),
    Boss_Attention: value => bool_(value, 'Boss_Attention')
  };
  const fields = {};
  for (const [key, validate] of Object.entries(validators)) {
    if (!Object.hasOwn(p, key)) continue;
    const value = validate(p[key]);
    const current = row.data[key] ?? '';
    if (current === value) continue;
    if (!p.baseUpdate || !Object.hasOwn(p.baseUpdate, key) || current !== p.baseUpdate[key]) {
      fail_('VERSION_CONFLICT', '动态已被修改，请刷新并核对后再编辑');
    }
    fields[key] = value;
  }
  if (Object.keys(fields).length) patch_(db, 'Update_Log', row, fields);
  return { updateId: row.data.Update_ID };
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
  else entries.push([folder, 'Folder', name, 'folder']);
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
    if (link && folder && folder !== link && (!existing || existing.data.Parent_Folder_URL !== folder ||
        !db.tables[RESOURCE_FOLDER_TABLE]?.byId.has(resourceId))) {
      saveResourceFolder_(db, resourceId, folder);
      if (existing) patch_(db, 'Resource_Master', existing, version_(db, existing));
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

function storageFolder_(name) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('WORKBENCH_ROOT_FOLDER_ID');
  if (!id) return null;
  if (id === props.getProperty('DRIVE_ROOT_FOLDER_ID')) fail_('CONFIGURATION', '工作台目录和项目根目录不能相同');
  const folders = DriveApp.getFolderById(id).getFoldersByName(name);
  if (!folders.hasNext()) fail_('CONFIGURATION', '缺少目录 ' + name);
  const folder = folders.next();
  if (folders.hasNext() || folder.isTrashed()) fail_('CONFIGURATION', '请检查工作台目录 ' + name);
  return folder;
}

function shareRoot_(rootId) {
  return storageFolder_('02. Shares') || DriveApp.getFolderById(rootId);
}

function shareParent_(folder, rootId) {
  return folderHasParent_(folder, rootId) || folderHasParent_(folder, shareRoot_(rootId).getId());
}

function checkWorkbenchStorage() {
  const props = PropertiesService.getScriptProperties();
  const db = database_(props.getProperty('SPREADSHEET_ID'), props.getProperty('DRIVE_ROOT_FOLDER_ID'));
  const rows = [...db.tables.Task_Master.rows, ...db.tables.Update_Log.rows];
  let count = 0;
  for (const { data } of rows) {
    if (!data.Image_URL) continue;
    const id = data.Image_URL.split('/file/d/')[1]?.split('/')[0];
    if (!id) continue;
    const file = DriveApp.getFileById(id);
    if (file.isTrashed() || !file.getMimeType().startsWith('image/')) throw new Error('图片失效 ' + id);
    count++;
  }
  console.log('读取成功，任务 ' + db.tables.Task_Master.rows.length + '，动态 ' + db.tables.Update_Log.rows.length +
    '，图片 ' + count + '，附件目录 ' + storageFolder_('03. Attachments').getId() + '，分享目录 ' + storageFolder_('02. Shares').getId());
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
  const storage = storageFolder_('03. Attachments');
  let attachmentRoot;
  if (storage) {
    attachmentRoot = subfolder_(storage, str_(project.data.Project_Code, 'Project_Code', true));
  } else {
    const existingId = project.data.Drive_Root_Folder_ID;
    const folder = existingId ? projectFolder_(db, existingId) :
      subfolder_(DriveApp.getFolderById(db.rootId), str_(project.data.Project_Code, 'Project_Code', true));
    if (!existingId) {
      if (db.tables.Project_Master.rows.some(row => row !== project && row.data.Drive_Root_Folder_ID === folder.getId())) {
        fail_('CONFLICT', '该目录已绑定其他项目');
      }
      patch_(db, 'Project_Master', project, { Drive_Root_Folder_ID: folder.getId(), Drive_Root_URL: folder.getUrl(), ...version_(db, project) });
    }
    attachmentRoot = subfolder_(folder, '00_PM_Attachments');
  }
  let target = subfolder_(attachmentRoot, kind);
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
  if(db.deltaRows && ['Task_Master','Update_Log'].includes(table)){
    const row=Object.fromEntries(headers.map(k=>[k,fields[k]??'']));
    if(fields.Image_Description)row.Image_Description=fields.Image_Description;
    db.deltaRows.push({table,row});
  }
  const values = headers.map(field => {
    if (table === 'Task_Master' && field === 'DRI_ID') {
      const formulaValue = '=IF(INDEX(G:G,ROW())="","",IFERROR(XLOOKUP(INDEX(G:G,ROW()),DRI_Master!$B$2:$B,DRI_Master!$A$2:$A,""),""))';
      return { userEnteredValue: { formulaValue } };
    }
    const cell = cell_(field, fields[field]);
    if (field === "Image_URL" && fields.Image_Description) cell.note = fields.Image_Description;
    if (table === 'Resource_Master' && field === 'Resource_Type' && fields.Resource_Icon) {
      cell.note = '[PM Resource Icon: ' + fields.Resource_Icon + ']';
    }
    return cell;
  });
  db.requests.push({ appendCells: { sheetId, rows: [{ values }], fields: 'userEnteredValue,userEnteredFormat.numberFormat,note' } });
}

function patch_(db, table, row, fields) {
  if(row.data && db.deltaRows && ['Task_Master','Update_Log'].includes(table)){
    const data={...row.data,...fields};
    if(fields.DRI!==undefined&&fields.DRI!==row.data.DRI)data.DRI_ID='';
    db.deltaRows.push({table,row:data});
  }
  if (row.data && ['Task_Master','Update_Log','Resource_Master'].includes(table)) {
    for (const [field,value] of Object.entries(fields)) {
      if (!['Updated_By','Updated_At','Record_Version'].includes(field) && value !== row.data[field]) {
        if (!db.changes) db.changes = [];
        db.changes.push([table,field,String(row.data[field] ?? '').slice(0,400),String(value ?? '').slice(0,400)]);
      }
    }
  }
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
  if (p.Boss_Attention !== undefined) fields.Boss_Attention = bool_(p.Boss_Attention, 'Boss_Attention');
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
  return { Created_At: db.now, Created_By: db.actor || ACTOR, Updated_At: db.now, Updated_By: db.actor || ACTOR, Record_Version: 1 };
}

function version_(db, row) {
  return { Updated_At: db.now, Updated_By: db.actor || ACTOR, Record_Version: Number(row.data.Record_Version || 0) + 1 };
}

function revision_(row) {
  // DRI_ID is a derived lookup and is never written by a task edit.
  const { DRI_ID, ...data } = row.data;
  if (data.Boss_Attention === '') delete data.Boss_Attention;
  return hash_(canonical_(data));
}

function checkRevision_(row, p, checkSnapshot = true) {
  if (!Number.isSafeInteger(p.expectedVersion) || p.expectedVersion !== Number(row.data.Record_Version || 0) ||
      (checkSnapshot && p.expectedRevision !== revision_(row))) {
    fail_('VERSION_CONFLICT', '记录有改动，请刷新并核对后再试');
  }
}

function checkTaskWrite_(row, p, fields) {
  if (!p.baseTask) return checkRevision_(row, p);
  const keys = new Set(['Project_ID', ...Object.keys(fields)]);
  if ('Status' in fields || 'Progress' in fields) {
    for (const key of ['Status', 'Progress', 'Completion_Date']) keys.add(key);
  }
  if ([...keys].every(key => Object.hasOwn(p.baseTask, key) &&
    (p.baseTask[key] === (row.data[key] ?? '') ||
      (Object.hasOwn(fields, key) && fields[key] === row.data[key])))) return;
  fail_('VERSION_CONFLICT', '记录有改动，请刷新并核对后再试');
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

const RESOURCE_ICON_NOTE = /(?:^|\n)\[PM Resource Icon: (folder|ppt|excel|word|feishu|generic)\]$/;

function checkResourceProjectReferences_(db, resourceId, projectId) {
  const conflicts = [];
  const sources = [
    ['Project', '项目', 'Project_Master'],
    ['Task', '任务', 'Task_Master'],
    ['Update', '更新', 'Update_Log']
  ];
  for (const [kind, label, table] of sources) {
    for (const { data: relation } of db.tables[kind + '_Resource_Relation'].rows) {
      if (relation.Resource_ID !== resourceId) continue;
      const ownerId = String(relation[kind + '_ID'] || '');
      const owner = db.tables[table].byId.get(ownerId)?.data;
      if (owner?.Project_ID === projectId) continue;
      const project = db.tables.Project_Master.byId.get(String(owner?.Project_ID))?.data;
      const projectLabel = project?.Project_Name || owner?.Project_ID || '归属未知';
      conflicts.push(label + ' ' + (ownerId || relation.Relation_ID) + '（' + projectLabel + '）');
    }
  }
  if (!conflicts.length) return;
  const sample = conflicts.slice(0, 5).join('、');
  fail_('INVALID_INPUT', '该资源仍有 ' + conflicts.length + ' 条与目标项目不符的引用：' + sample +
    (conflicts.length > 5 ? '等' : '') + '。请先解除相关引用，或选择全局。');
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
  const icon = p.Resource_Icon === undefined ? undefined :
    enum_(p.Resource_Icon, ['', 'folder', 'ppt', 'excel', 'word', 'feishu', 'generic'], 'Resource_Icon');
  const parent = Object.hasOwn(p, 'Parent_Folder_URL') ? link_(p.Parent_Folder_URL) : undefined;
  if (parent && parent === fields.Link) fail_('INVALID_INPUT', '所在目录链接须与资源链接不同');
  const resourceId = p.Resource_ID || 'R-' + id;
  if (p.Resource_ID) {
    const row = find_(db, table, resourceId);
    checkRevision_(row, p, false);
    if (scope === 'Project' && (row.data.Scope !== scope || row.data.Owner_Project_ID !== fields.Owner_Project_ID)) {
      checkResourceProjectReferences_(db, resourceId, fields.Owner_Project_ID);
    }
    if (parent !== undefined && (parent || db.folderRelations.has(resourceId))) {
      saveResourceFolder_(db, resourceId, parent);
    }
    patch_(db, table, row, { ...fields, ...version_(db, row) });
    if (icon !== undefined && icon !== (row.data.Resource_Icon || '')) {
      const { sheetId, headers } = db.tables[table];
      const otherNote = row.resourceTypeNote.replace(RESOURCE_ICON_NOTE, '');
      const note = [otherNote, icon && '[PM Resource Icon: ' + icon + ']'].filter(Boolean).join('\n');
      db.requests.push({ updateCells: {
        start: { sheetId, rowIndex: row.index, columnIndex: headers.indexOf('Resource_Type') },
        rows: [{ values: [note ? { note } : {}] }], fields: 'note'
      } });
    }
  } else {
    append_(db, table, { Resource_ID: resourceId, ...fields, Resource_Icon: icon, ...audit_(db), Is_Archived: false });
    if (parent) saveResourceFolder_(db, resourceId, parent);
  }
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

function taskAssignmentKey_(taskId) {
  return 'PM_ASSIGN_' + hash_(taskId);
}

const PM_JOURNAL_SHEET = '_PM_Journal';
const PM_JOURNAL_HEADERS = ['Key', 'Payload'];

function journalEntries_(ss, key) {
  const sheet = ss.getSheetByName(PM_JOURNAL_SHEET);
  if (sheet) {
    if (key && sheet.getLastRow() > 200 && sheet.createTextFinder) {
      const hits = sheet.createTextFinder(key).matchEntireCell(true).matchCase(true).findAll();
      return hits.filter(cell=>cell.getColumn()===1).map(cell=>({key,
        value:sheet.getRange(cell.getRow(),2).getValue(),rowIndex:cell.getRow()-1}));
    }
    const values = sheet.getRange(1, 1, sheet.getLastRow(), 2).getValues();
    if (PM_JOURNAL_HEADERS.some((header, index) => values[0]?.[index] !== header)) {
      fail_('SCHEMA_MISMATCH', PM_JOURNAL_SHEET + ' 表头不正确');
    }
    return values.slice(1).flatMap(([entryKey, value], index) =>
      entryKey && (!key || entryKey === key) ? [{ key: entryKey, value, rowIndex: index + 1 }] : []);
  }
  const finder = ss.createDeveloperMetadataFinder();
  return legacyJournalEntries_((key ? finder.withKey(key) : finder).find());
}

function bootstrapNotificationReceipts_(db,entries=journalEntries_(db.ss)) {
  return entries.flatMap(entry => {
    if (!entry.key.startsWith('PM_ASSIGN_')) return [];
    const item = JSON.parse(entry.value);
    const update = db.tables.Update_Log.byId.get(item.updateId)?.data;
    return update && update.Publish_Status !== 'Archived' ? [item] : [];
  });
}

function legacyJournalEntries_(metadata) {
  return metadata.flatMap(entry => {
    const key = entry.getKey();
    if (!/^PM_(REQUEST|ASSIGN)_/.test(key)) return [];
    try {
      const parsed = JSON.parse(entry.getValue());
      const assignments = key.startsWith('PM_ASSIGN_');
      const items = assignments && Array.isArray(parsed) ? parsed : [parsed];
      if (!items.length || !items.every(item => item && (assignments ? item.id && (item.taskId || item.updateId) : item.digest && item.result))) return [];
      return items.map(item => ({ key, value: JSON.stringify(item), metadataId: entry.getId() }));
    } catch (_) {
      return [];
    }
  });
}

function prepareJournal_(ss, readEntries = true, reservedSheetId) {
  const sheet = ss.getSheetByName(PM_JOURNAL_SHEET);
  if (sheet) return { sheetId: sheet.getSheetId(), entries: readEntries ? journalEntries_(ss) : [], requests: [] };

  const usedIds = new Set([...ss.getSheets().map(tab => tab.getSheetId()), reservedSheetId]);
  let sheetId = 1;
  while (usedIds.has(sheetId)) sheetId++;
  const entries = journalEntries_(ss).map((entry, index) => ({ ...entry, rowIndex: index + 1 }));
  const requests = [
    { addSheet: { properties: { sheetId, title: PM_JOURNAL_SHEET, hidden: true, gridProperties: { columnCount: 2 } } } },
    journalAppend_(sheetId, [{ key: PM_JOURNAL_HEADERS[0], value: PM_JOURNAL_HEADERS[1] }, ...entries]),
    ...[...new Set(entries.map(entry => entry.metadataId))].map(metadataId => ({
      deleteDeveloperMetadata: { dataFilter: { developerMetadataLookup: { metadataId } } }
    }))
  ];
  return { sheetId, entries, requests };
}

function journalAppend_(sheetId, entries) {
  return { appendCells: { sheetId, fields: 'userEnteredValue', rows: entries.map(({ key, value }) => ({
    values: [key, value].map(text => ({ userEnteredValue: { stringValue: text } }))
  })) } };
}

function journalPatch_(sheetId, entry, data) {
  return { updateCells: {
    start: { sheetId, rowIndex: entry.rowIndex, columnIndex: 1 },
    fields: 'userEnteredValue',
    rows: [{ values: [{ userEnteredValue: { stringValue: JSON.stringify(data) } }] }]
  } };
}

const NOTIFICATION_RULE_HEADERS = [
  'Rule_ID', 'Project_ID', 'Task_ID', 'To_DRI_IDs', 'Cc_DRI_IDs', 'Active', 'Notes', 'Updated_At'
];

function notificationRules_(db) {
  const sheet = db.ss.getSheetByName('Notification_Rules');
  if (!sheet) fail_('SCHEMA_MISMATCH', '缺少 Notification_Rules 工作表');
  const values = sheet.getRange(1, 1, Math.max(1, sheet.getLastRow()), NOTIFICATION_RULE_HEADERS.length).getValues();
  if (NOTIFICATION_RULE_HEADERS.some((field, i) => values[0]?.[i] !== field)) {
    fail_('SCHEMA_MISMATCH', 'Notification_Rules 表头不正确');
  }
  const rows = [];
  const scopes = new Map();
  const ruleIds = new Set();
  let emptyIndex;
  values.slice(1).forEach((cells, i) => {
    if (!cells.some((value, col) => value !== '' && !(col === 5 && value === false))) {
      if (emptyIndex === undefined) emptyIndex = i + 1;
      return;
    }
    const [id, projectId, taskId, to, cc, active, notes, updatedAt] = cells;
    const data = {
      ruleId: String(id).trim(), projectId: String(projectId).trim(), taskId: String(taskId).trim(),
      toIds: String(to).split(',').map(id => id.trim()).filter(Boolean),
      ccIds: String(cc).split(',').map(id => id.trim()).filter(Boolean),
      active: String(active).toLowerCase() === 'true', notes: String(notes),
      updatedAt: cellValue_(updatedAt, 'Updated_At', db.ss.getSpreadsheetTimeZone())
    };
    const key = JSON.stringify([data.projectId, data.taskId]);
    if (!data.projectId || scopes.has(key) || (data.ruleId && ruleIds.has(data.ruleId))) {
      fail_('SCHEMA_MISMATCH', 'Notification_Rules 第 ' + (i + 2) + ' 行缺少项目或存在重复规则');
    }
    const row = { data, index: i + 1 };
    rows.push(row);
    scopes.set(key, row);
    if (data.ruleId) ruleIds.add(data.ruleId);
  });
  return { sheetId: sheet.getSheetId(), headers: NOTIFICATION_RULE_HEADERS, rows, scopes,
    emptyIndex: emptyIndex ?? values.length, maxRows: sheet.getMaxRows() };
}

function notificationScope_(db, p) {
  const projectId = str_(p.projectId, 'Project_ID', true, 150);
  const taskId = str_(p.taskId, 'Task_ID', false, 150);
  find_(db, 'Project_Master', projectId);
  if (taskId && find_(db, 'Task_Master', taskId).data.Project_ID !== projectId) {
    fail_('INVALID_INPUT', '任务不属于所选项目');
  }
  return { projectId, taskId };
}

function notificationRecipient_(db, id) {
  const person = db.tables.DRI_Master.byId.get(id)?.data;
  if (!person || archived_(person) || String(person.Active).toLowerCase() === 'false') return null;
  const email = String(person.Email_or_Contact ?? '').trim();
  return email.length <= 254 && EMAIL_ADDRESS_PATTERN_.test(email) ? { person, email } : null;
}

const EMAIL_ADDRESS_PATTERN_ = /^[a-z0-9!#$%&'*+/=?^_\x60{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_\x60{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

function saveNotificationRule_(db, p, id) {
  const { projectId, taskId } = notificationScope_(db, p);
  const rules = notificationRules_(db);
  const prior = rules.scopes.get(JSON.stringify([projectId, taskId]));
  if (typeof p.active !== 'boolean') fail_('INVALID_INPUT', '请选择是否启用规则');
  const toIds = p.toIds ?? prior?.data.toIds ?? [];
  const ccIds = p.ccIds ?? prior?.data.ccIds ?? [];
  if (!Array.isArray(toIds) || !Array.isArray(ccIds) || toIds.length + ccIds.length > 50 ||
      [...toIds, ...ccIds].some(value => typeof value !== 'string' || !value.trim() || value.length > 150) ||
      (p.active && !toIds.length)) fail_('INVALID_INPUT', '启用规则须有主送，主送和抄送合计最多 50 人');
  const notes = str_(p.notes ?? prior?.data.notes, 'Notes', false, 1000);
  const rule = { ruleId: prior?.data.ruleId || 'NR-' + id, projectId, taskId,
    toIds: toIds.map(id => id.trim()), ccIds: ccIds.map(id => id.trim()), active: p.active, notes, updatedAt: db.now };
  const ids = [...rule.toIds, ...rule.ccIds];
  if (new Set(ids).size !== ids.length) fail_('INVALID_INPUT', '联系人重复出现在主送或抄送');
  if (rule.active) {
    const recipients = ids.map(id => notificationRecipient_(db, id));
    if (recipients.some(value => !value)) fail_('INVALID_INPUT', '规则包含停用或邮箱无效的联系人');
    if (new Set(recipients.map(({ email }) => email.toLowerCase())).size !== ids.length) {
      fail_('INVALID_INPUT', '主送或抄送包含重复邮箱');
    }
  }
  const index = prior?.index ?? rules.emptyIndex;
  if (index >= rules.maxRows) db.requests.push({ appendDimension: { sheetId: rules.sheetId, dimension: 'ROWS', length: 100 } });
  const values = [rule.ruleId, projectId, taskId, rule.toIds.join(','), rule.ccIds.join(','), rule.active, notes, db.now];
  db.requests.push({ updateCells: { start: { sheetId: rules.sheetId, rowIndex: index, columnIndex: 0 },
    rows: [{ values: values.map((value, i) => cell_(rules.headers[i], value)) }], fields: 'userEnteredValue' } });
  return { rule };
}

function resolveNotificationRule_(db, rules, projectId, taskId) {
  const exact = taskId ? rules.scopes.get(JSON.stringify([projectId, taskId]))?.data : null;
  const fallback = rules.scopes.get(JSON.stringify([projectId, '']))?.data;
  const rule = exact?.active ? exact : fallback?.active ? fallback : null;
  const ignoredIds = [];
  const seen = new Set();
  const valid = ids => ids.filter(id => {
    const email = notificationRecipient_(db, id)?.email.toLowerCase();
    if (!email || seen.has(email)) {
      ignoredIds.push(id);
      return false;
    }
    seen.add(email);
    return true;
  });
  return { source: rule ? (rule.taskId ? 'task' : 'project') : 'none', ruleId: rule?.ruleId || '',
    toIds: valid(rule?.toIds || []), ccIds: valid(rule?.ccIds || []), ignoredIds };
}

function prepareUpdateNotification_(db, p, id) {
  const update = find_(db, 'Update_Log', p.updateId).data;
  if (update.Publish_Status === 'Archived') fail_('NOT_FOUND', '动态已归档');
  if (p.confirmShare !== true) fail_('INVALID_INPUT', '请确认分享此条动态');
  const toIds = p.toIds ?? [p.recipientId];
  const ccIds = p.ccIds ?? [];
  if (!Array.isArray(toIds) || !Array.isArray(ccIds) || !toIds.length ||
      toIds.length + ccIds.length > 50) fail_('INVALID_INPUT', '请选择主送，每封邮件最多 50 位收件人');
  const seen = new Set();
  function resolveRecipient(recipientId) {
    const id = str_(recipientId, 'DRI_ID', true);
    const recipient = notificationRecipient_(db, id);
    if (!recipient) fail_('INVALID_INPUT', '仅可向人员目录中的有效邮箱地址发送');
    const { email } = recipient;
    const key = email.toLowerCase();
    if (seen.has(key)) fail_('INVALID_INPUT', '收件人重复，请检查主送和抄送');
    seen.add(key);
    return recipient;
  }
  const to = toIds.map(resolveRecipient);
  const cc = ccIds.map(resolveRecipient);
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
  if (remaining < seen.size) fail_('MAIL_QUOTA', '今日邮件发送额度已用完');
  const message = str_(p.message, '留言', false, 2000);
  const comment = message ? { text: message, author: '项目负责人', sentAt: db.now } : null;
  const base = 'https://1juary.github.io/My-workspace/report.html';
  let mailSnapshot = task
    ? taskShareSnapshot_(db, task, project, update.Update_ID, p.includeImages === true)
    : { project: snapshot[0], title: '项目动态', highlighted: update.Update_ID, details: [], resources: [], image: [],
      updates: [{ id: update.Update_ID, date: update.Update_Date, type: update.Update_Type,
        fact: update.Fact, impact: update.Impact, next: update.Next_Step,
        resources: taskShareResources_(db, 'Update', update.Update_ID),
        image: p.includeImages === true ? [update.Image_URL, update.Image_Description] : [] }] };
  let url;
  if (task) {
    url = taskShareUrl_(db, task, project, update.Update_ID, { includeImages: p.includeImages === true, follow: p.followPublished !== false, comment, snapshot: mailSnapshot }, base);
  } else {
    if (comment) {
      if (snapshot.length === 6) snapshot.push('', '', '', '');
      snapshot.push(comment.text, comment.author, comment.sentAt);
    }
    const encoded = Utilities.base64EncodeWebSafe(JSON.stringify(snapshot), Utilities.Charset.UTF_8).replace(/=+$/, '');
    if (encoded.length > 16000) fail_('INVALID_INPUT', '动态内容过长，无法生成网页链接');
    url = base + '#item.' + encoded;
  }
  db.assignments = [...to.map(item => ({ ...item, role: 'to' })), ...cc.map(item => ({ ...item, role: 'cc' }))]
    .map(({ person, email, role }, index) => ({
      id: index === 0 ? id : Utilities.getUuid(), taskId: task?.Task_ID || '', updateId: update.Update_ID,
      recipient: String(person.DRI_Name || email).slice(0, 150), role, assignedAt: db.now,
      completedAt: '', delivery: 'unknown'
    }));
  const defaultSubject = '[PM 工作台] ' + snapshot[0] + (snapshot[1] ? ' · ' + snapshot[1] : '');
  const subject = str_(p.subject, '邮件主题', false, 160).replace(/[\r\n]+/g, ' ').trim() ||
    defaultSubject.replace(/[\r\n]+/g, ' ').slice(0, 160);
  // Expand only the addressed message, after the external snapshot has been isolated.
  const lookup=p.includeShipping===true?key=>savedShipping_(db.ss,PropertiesService.getScriptProperties(),db.member,key):null;
  mailSnapshot={...mailSnapshot,updates:mailSnapshot.updates.map(item=>{
    const copy={...item};
    for(const key of ['fact','impact','next'])copy[key]=contactMail_(item[key],item.id===mailSnapshot.highlighted?lookup:null);
    return copy;
  })};
  const focused = mailSnapshot.updates.find(item => item.id === mailSnapshot.highlighted);
  const body = [snapshot[0] + (snapshot[1] ? ' · ' + snapshot[1] : ''), message,
    ...mailSnapshot.details.filter(([, value]) => value).map(([label, value]) => label + '：' + String(value).slice(0, 160)),
    ...[['客观事实', focused?.fact], ['影响', focused?.impact], ['下一步', focused?.next]]
      .filter(([, value]) => value).map(([label, value]) => label + '：' + String(value).slice(0, 4500)),
    ...[...mailSnapshot.resources, ...(focused?.resources || [])].slice(0, 8)
      .filter(([, href]) => /^https?:\/\//i.test(href) && href.length <= 1500).map(([name, href]) => String(name).slice(0, 140) + '：' + href),
    '打开完整交互网页：' + url].filter(Boolean).join('\n\n');
  const notification = { to: to.map(item => item.email).join(','), subject, body,
    ...(cc.length ? { cc: cc.map(item => item.email).join(',') } : {}) };
  if (!p.toIds) return notification;
  const inlineImages = {};
  const images = { task: [], update: [] };
  const added = new Set();
  for (const [kind, image] of [['update', focused?.image], ['task', mailSnapshot.image]]) {
    const [source, caption] = image || [];
    if (!source || source.length > 1500 || !/^https?:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#][^\s\\]*)?$/i.test(source) || added.has(source)) continue;
    added.add(source);
    const blob = mentionEmailImage_(source, db.rootId);
    const cid = blob ? 'thumb_' + Object.keys(inlineImages).length : '';
    if (blob) inlineImages[cid] = blob;
    images[kind].push({ url: source, caption, cid });
  }
  const qrBlob = mentionEmailQrBlob_(url);
  if (qrBlob) {
    inlineImages.qr_code = qrBlob;
    images.qrCid = 'qr_code';
  }
  let htmlBody = mentionEmailHtml_(mailSnapshot, message, url, images);
  for (const limit of [2400, 900, 300]) {
    if (Utilities.newBlob(htmlBody).getBytes().length <= 80000) break;
    htmlBody = mentionEmailHtml_(mailSnapshot, message, url, images, limit);
  }
  if (Utilities.newBlob(htmlBody).getBytes().length > 80000) {
    fail_('INVALID_INPUT', '已发布动态过多，完整邮件超过正文大小限制，请改用任务分享链接');
  }
  return { ...notification, htmlBody, ...(Object.keys(inlineImages).length ? { inlineImages } : {}) };
}


function drawerImage_(db, p) {
  const table = { Task: 'Task_Master', Update: 'Update_Log' };
  if (!Object.hasOwn(table, p.kind)) fail_('INVALID_INPUT', '图片记录类型无效');
  const row = find_(db, table[p.kind], p.id).data;
  const url = str_(p.url, 'Image_URL', true, 2048);
  const match = /^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)\/view(?:[?#].*)?$/.exec(url);
  if (!match || row.Image_URL !== url || row.Publish_Status === 'Archived') {
    fail_('NOT_FOUND', '图片不存在或已更换');
  }
  const file = DriveApp.getFileById(match[1]);
  const imageType = /^image\/(jpeg|png|webp|gif|bmp)$/;
  if (file.isTrashed() || !imageType.test(file.getMimeType())) fail_('NOT_FOUND', '图片不可用');
  let parents = file.getParents();
  const attachmentsId = storageFolder_('03. Attachments')?.getId();
  for (let depth = 0; depth < 12 && parents.hasNext(); depth++) {
    const folder = parents.next();
    if (folder.getId() === db.rootId || folder.getId() === attachmentsId) {
      const thumbnail = p.original===true ? null : file.getThumbnail();
      const blob = thumbnail || (file.getSize() <= 5 * 1024 * 1024 ? file.getBlob() : null);
      if (!blob || !imageType.test(blob.getContentType())) break;
      const bytes = blob.getBytes();
      if (!bytes.length || bytes.length > 5 * 1024 * 1024) break;
      return { base64: Utilities.base64Encode(bytes), mimeType: blob.getContentType(), ...(p.original===true?{original:true}:{}) };
    }
    parents = folder.getParents();
  }
  fail_('NOT_FOUND', p.original===true?'原图不可用或超过 5 MB':'工作台目录内的缩略图不可用');
}

function mentionEmailImage_(url, rootId) {
  const match = /^https:\/\/drive\.google\.com\/(?:file\/d\/([\w-]+)(?:[/?#]|$)|(?:open|uc)\?id=([\w-]+)(?:[&#]|$))/.exec(url);
  if (!match || !rootId) return null;
  try {
    const file = DriveApp.getFileById(match[1] || match[2]);
    if (file.isTrashed() || file.getSize() > 1500000 || !/^image\/(png|jpeg|gif|webp)$/.test(file.getMimeType())) return null;
    let parents = file.getParents();
    const attachmentsId = storageFolder_('03. Attachments')?.getId();
    for (let depth = 0; depth < 8 && parents.hasNext(); depth++) {
      const folder = parents.next();
      if (folder.getId() === rootId || folder.getId() === attachmentsId) {
        const blob = file.getBlob();
        return blob.getBytes().length <= 1500000 ? blob : null;
      }
      parents = folder.getParents();
    }
  } catch (_) { /* Fall back to the original link. */ }
  return null;
}

/**
 * 零外部依赖的本地 ISO/IEC 18004 QR Code 1-bit PNG 生成器（支持 V1~V14，直接编码分享网页链接）。
 * 不调用任何第三方二维码接口，避免分享密钥外泄，单张 PNG 仅约 4~6 KB。
 */
function mentionEmailQrBlob_(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  try {
    const rawSigned = Utilities.newBlob(text, 'text/plain', 'u.txt').getBytes();
    const bytes = rawSigned.map(b => b & 255);
    const VERSIONS = [
      null,
      { ec: 7,  blocks: [[1, 19]], align: [] },
      { ec: 10, blocks: [[1, 34]], align: [6, 18] },
      { ec: 15, blocks: [[1, 55]], align: [6, 22] },
      { ec: 20, blocks: [[1, 80]], align: [6, 26] },
      { ec: 26, blocks: [[1, 108]], align: [6, 30] },
      { ec: 18, blocks: [[2, 68]], align: [6, 34] },
      { ec: 20, blocks: [[2, 78]], align: [6, 22, 38] },
      { ec: 24, blocks: [[2, 97]], align: [6, 24, 42] },
      { ec: 30, blocks: [[2, 116]], align: [6, 26, 46] },
      { ec: 18, blocks: [[2, 68], [2, 69]], align: [6, 28, 50] },
      { ec: 20, blocks: [[4, 81]], align: [6, 30, 54] },
      { ec: 24, blocks: [[2, 92], [2, 93]], align: [6, 32, 58] },
      { ec: 26, blocks: [[4, 107]], align: [6, 34, 62] },
      { ec: 30, blocks: [[3, 115], [1, 116]], align: [6, 26, 46, 66] }
    ];
    let ver = 1;
    for (; ver < VERSIONS.length; ver++) {
      const cap = VERSIONS[ver].blocks.reduce((s, [n, k]) => s + n * k, 0);
      const headerBits = 4 + (ver <= 9 ? 8 : 16);
      if (headerBits + bytes.length * 8 <= cap * 8) break;
    }
    if (ver >= VERSIONS.length) return null;
    const spec = VERSIONS[ver];
    const totalData = spec.blocks.reduce((s, [n, k]) => s + n * k, 0);

    const bits = [];
    const pushBits = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    pushBits(4, 4);
    pushBits(bytes.length, ver <= 9 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);
    pushBits(0, Math.min(4, totalData * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const dataCw = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      dataCw.push(v);
    }
    for (let pad = 0; dataCw.length < totalData; pad++) dataCw.push(pad % 2 === 0 ? 0xEC : 0x11);

    const exp = new Array(512), log = new Array(256);
    for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; }
    for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
    let gen = [1];
    for (let i = 0; i < spec.ec; i++) {
      const next = new Array(gen.length + 1).fill(0);
      for (let j = 0; j < gen.length; j++) {
        next[j] ^= gen[j];
        if (gen[j]) next[j + 1] ^= exp[log[gen[j]] + i];
      }
      gen = next;
    }
    const dataBlocks = [], ecBlocks = [];
    let offset = 0;
    for (const [count, len] of spec.blocks) {
      for (let b = 0; b < count; b++) {
        const blk = dataCw.slice(offset, offset + len);
        offset += len;
        const rem = new Array(spec.ec).fill(0);
        for (let i = 0; i < blk.length; i++) {
          const f = blk[i] ^ rem.shift();
          rem.push(0);
          if (f) {
            const lf = log[f];
            for (let j = 0; j < spec.ec; j++) if (gen[j + 1]) rem[j] ^= exp[lf + log[gen[j + 1]]];
          }
        }
        dataBlocks.push(blk);
        ecBlocks.push(rem);
      }
    }
    const stream = [];
    const maxLen = Math.max(...dataBlocks.map(b => b.length));
    for (let i = 0; i < maxLen; i++) for (const b of dataBlocks) if (i < b.length) stream.push(b[i]);
    for (let i = 0; i < spec.ec; i++) for (const b of ecBlocks) stream.push(b[i]);

    const size = 17 + 4 * ver;
    const mat = Array.from({ length: size }, () => new Array(size).fill(0));
    const func = Array.from({ length: size }, () => new Array(size).fill(0));
    const setMod = (r, c, v) => { mat[r][c] = v ? 1 : 0; func[r][c] = 1; };

    const drawFinder = (r0, c0) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const rr = r0 + r, cc = c0 + c;
          if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
          const on = (r >= 0 && r <= 6 && c >= 0 && c <= 6) &&
            (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
          setMod(rr, cc, on);
        }
      }
    };
    drawFinder(0, 0); drawFinder(0, size - 7); drawFinder(size - 7, 0);
    for (let i = 8; i < size - 8; i++) { setMod(6, i, i % 2 === 0); setMod(i, 6, i % 2 === 0); }
    for (const r0 of spec.align) {
      for (const c0 of spec.align) {
        if (func[r0][c0]) continue;
        for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) {
          setMod(r0 + r, c0 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
        }
      }
    }
    for (let i = 0; i <= 8; i++) if (i !== 6) { func[8][i] = 1; func[i][8] = 1; }
    for (let i = 0; i < 8; i++) { func[8][size - 1 - i] = 1; func[size - 1 - i][8] = 1; }
    setMod(size - 8, 8, 1);

    if (ver >= 7) {
      let d = ver << 12;
      for (let i = 5; i >= 0; i--) if ((d >> (i + 12)) & 1) d ^= 0x1F25 << i;
      const vBits = (ver << 12) | d;
      for (let k = 0; k < 18; k++) {
        const bit = (vBits >> k) & 1;
        setMod(size - 11 + (k % 3), Math.floor(k / 3), bit);
        setMod(Math.floor(k / 3), size - 11 + (k % 3), bit);
      }
    }

    let bitIdx = 0, dir = -1;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let row = dir === -1 ? size - 1 : 0; dir === -1 ? row >= 0 : row < size; row += dir) {
        for (let dx = 0; dx < 2; dx++) {
          const c = col - dx;
          if (!func[row][c]) {
            const byteI = bitIdx >> 3;
            mat[row][c] = byteI < stream.length ? ((stream[byteI] >> (7 - (bitIdx & 7))) & 1) : 0;
            bitIdx++;
          }
        }
      }
      dir = -dir;
    }

    const maskCond = [
      (r, c) => (r + c) % 2 === 0,
      (r) => r % 2 === 0,
      (r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];
    let bestMat = null, bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const cand = mat.map((row, r) => row.map((v, c) => (!func[r][c] && maskCond[m](r, c)) ? (v ^ 1) : v));
      let f = ((1 << 3) | m) << 10;
      for (let i = 4; i >= 0; i--) if ((f >> (i + 10)) & 1) f ^= 0x537 << i;
      const fmt = (((1 << 3) | m) << 10 | f) ^ 0x5412;
      for (let i = 0; i < 6; i++) cand[8][i] = (fmt >> (14 - i)) & 1;
      cand[8][7] = (fmt >> 8) & 1; cand[8][8] = (fmt >> 7) & 1; cand[7][8] = (fmt >> 6) & 1;
      for (let i = 0; i < 6; i++) cand[5 - i][8] = (fmt >> (5 - i)) & 1;
      for (let i = 0; i < 7; i++) cand[size - 1 - i][8] = (fmt >> (14 - i)) & 1;
      for (let i = 0; i < 8; i++) cand[8][size - 8 + i] = (fmt >> (7 - i)) & 1;

      let score = 0, dark = 0;
      for (let r = 0; r < size; r++) {
        let runR = 1, runC = 1;
        for (let c = 0; c < size; c++) {
          dark += cand[r][c];
          if (c > 0) {
            if (cand[r][c] === cand[r][c - 1]) { runR++; if (runR === 5) score += 3; else if (runR > 5) score++; } else runR = 1;
            if (cand[c][r] === cand[c - 1][r]) { runC++; if (runC === 5) score += 3; else if (runC > 5) score++; } else runC = 1;
          }
          if (r > 0 && c > 0 && cand[r][c] === cand[r - 1][c] && cand[r][c] === cand[r][c - 1] && cand[r][c] === cand[r - 1][c - 1]) score += 3;
        }
      }
      score += Math.abs(Math.round((dark * 100) / (size * size)) - 50) * 2;
      if (score < bestScore) { bestScore = score; bestMat = cand; }
    }

    const quiet = 3;
    const total = size + quiet * 2;
    const scale = Math.max(3, Math.ceil(180 / total));
    const W = total * scale;
    const rowBytes = Math.ceil(W / 8);
    const raw = [];
    for (let y = 0; y < W; y++) {
      raw.push(0);
      const mr = Math.floor(y / scale) - quiet;
      const line = new Array(rowBytes).fill(0xFF);
      if (mr >= 0 && mr < size) {
        for (let mc = 0; mc < size; mc++) {
          if (!bestMat[mr][mc]) continue;
          const x0 = (mc + quiet) * scale;
          for (let dx = 0; dx < scale; dx++) {
            const x = x0 + dx;
            line[x >> 3] &= ~(1 << (7 - (x & 7)));
          }
        }
      }
      for (let i = 0; i < rowBytes; i++) raw.push(line[i]);
    }

    const zlib = [0x78, 0x01];
    for (let pos = 0; pos < raw.length; pos += 65535) {
      const len = Math.min(65535, raw.length - pos);
      const isLast = pos + len >= raw.length;
      zlib.push(isLast ? 1 : 0, len & 0xFF, (len >> 8) & 0xFF, (~len) & 0xFF, ((~len) >> 8) & 0xFF);
      for (let i = 0; i < len; i++) zlib.push(raw[pos + i]);
    }
    let s1 = 1, s2 = 0;
    for (let i = 0; i < raw.length; i++) { s1 = (s1 + raw[i]) % 65521; s2 = (s2 + s1) % 65521; }
    const adler = ((s2 << 16) | s1) >>> 0;
    zlib.push((adler >>> 24) & 0xFF, (adler >>> 16) & 0xFF, (adler >>> 8) & 0xFF, adler & 0xFF);

    const crcTable = new Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      crcTable[n] = c >>> 0;
    }
    const pushU32 = (arr, v) => arr.push((v >>> 24) & 0xFF, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF);
    const png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    const addChunk = (type, data) => {
      pushU32(png, data.length);
      const tBytes = [type.charCodeAt(0), type.charCodeAt(1), type.charCodeAt(2), type.charCodeAt(3)];
      let crc = 0xFFFFFFFF;
      for (const b of tBytes) { png.push(b); crc = crcTable[(crc ^ b) & 0xFF] ^ (crc >>> 8); }
      for (const b of data) { png.push(b); crc = crcTable[(crc ^ b) & 0xFF] ^ (crc >>> 8); }
      pushU32(png, (crc ^ 0xFFFFFFFF) >>> 0);
    };
    const ihdr = [];
    pushU32(ihdr, W); pushU32(ihdr, W);
    ihdr.push(1, 0, 0, 0, 0);
    addChunk('IHDR', ihdr);
    addChunk('IDAT', zlib);
    addChunk('IEND', []);

    const signed = png.map(b => (b > 127 ? b - 256 : b));
    return Utilities.newBlob(signed, 'image/png', 'qr.png');
  } catch (err) {
    console.error('QR generation fallback:', err.message);
    return null;
  }
}

/**
 * 仅需复制本函数，覆盖替换你 GAS 代码.gs 中的 mentionEmailHtml_() 即可。
 * 修复与优化点：
 * 1. 移除多余 Markdown 围栏、?. / ??、arguments 及参数二次赋值，兼容全部 JS 检查器与 GAS 运行时。
 * 2. 票面统一为柔和浅灰白 #FAFAFA (rgb(250, 250, 250))，接缝采用 12px×20px 内凹半圆撕口与 2px dashed 虚线。
 * 3. 「本次动态 · YYYY-MM-DD」与「@ 留言批注」同行置顶在虚线上方，正文三段统一左对齐。
 * 4. 底部二维码放大至 156×156px（建议同步确认 mentionEmailQrBlob_ 中 scale 为 Math.max(5, Math.ceil(320 / total))）。
 */
// This codec is also embedded in the Apps Script mail renderer.
function pmBlocks(value){
  const lines=String(value||'').replace(/\r\n?/g,'\n').split('\n'),out=[''];
  function row(s){
    if(!s||!s.includes('|'))return [];
    const cells=[''];
    const raw=s.trim().replace(/^\|/,'');
    for(let i=0;i<raw.length;i++){
      const ch=raw[i];
      if(ch==='|'&&i===raw.length-1)break;
      if(ch==='|'){cells.push('');continue;}
      if(ch==='\\'&&/[\\|]/.test(raw[i+1]||''))i++;
      cells[cells.length-1]+=raw[i];
    }
    return cells.map(x=>x.trim().replace(/<br\s*\/?>/gi,'\n').replace(/&lt;/g,'<').replace(/&amp;/g,'&'));
  }
  let start=0;
  for(let i=0;i<lines.length;i++){
    const sep=row(lines[i+1]);
    if(sep.length&&sep.every(x=>/^:?-{3,}:?$/.test(x))){
      const first=row(lines[i]);
      if(first.length===sep.length&&first.length<=64){
        out[out.length-1]=lines.slice(start,i).join("\n");
        const rows=[first];i++;
        while(i+1<lines.length){
          const next=row(lines[i+1]);
          if(next.length!==first.length)break;
          rows.push(next);i++;
        }
        const m=/^<!--pm-grid:(\{.*\})-->$/.exec(lines[i+1]||'');
        let meta={};
        if(m)try{meta=JSON.parse(m[1])||{};i++;}catch{}
        const valid=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max?v:0;
        const g={rows,header:meta.header!==false,cols:first.map((_,j)=>valid(meta.cols?.[j],1200)),
          heights:rows.map((_,j)=>valid(meta.heights?.[j],900)),scale:valid(meta.scale,300)||100,
          right:sep.map(c=>c.endsWith(':'))};
        out.push(g,'');start=i+1;continue;
      }
    }
  }
  out[out.length-1]=lines.slice(start).join('\n');
  return out;
}
function summaryOf(value){
  return pmBlocks(value).map(x=>typeof x==='string'?x:'〔表格 '+x.rows.length+'行 × '+x.rows[0].length+'列〕').join(' ').trim();
}
function mailGrid(value,escape,cap){
  const blocks=pmBlocks(value);
  if(blocks.length===1)return escape(value);
  if(String(value).length>cap)return escape(summaryOf(value).slice(0,cap))+' …（请打开任务查看完整表格）';
  return blocks.map(g=>{
    if(typeof g==='string')return escape(g);
    const weights=g.cols.map(v=>v||110),sum=weights.reduce((a,b)=>a+b,0);
    return '<table style="border-collapse:collapse;width:100%;table-layout:fixed;margin:8px 0;font-size:12px">'+g.rows.map((row,i)=>
      '<tr>'+row.map((c,j)=>{
        const tag=!i&&g.header?'th':'td';
        return '<'+tag+' style="vertical-align:top;word-break:break-word;overflow-wrap:anywhere;border:1px solid #e2ded6;padding:5px;text-align:'+
          (g.right[j]?'right':'left')+';background:'+(tag==='th'?'#f0eee8':'#fffefb')+';width:'+(weights[j]*100/sum).toFixed(2)+'%">'+escape(c)+'</'+tag+'>';
      }).join('')+'</tr>').join('')+'</table>';
  }).join('');
}

function mentionEmailHtml_(snapshot, message, url, images, limit, extraLimit) {
  let subject = '';
  let rawSnapshot = snapshot;
  let rawMessage = message;
  let rawUrl = url;
  let rawImages = images;
  let textLimit = (typeof limit === 'number' && Number.isFinite(limit)) ? limit : 4500;

  // 兼容旧版 5~6 参数调用签名：(subject, snapshot, message, url, images, limit)
  if (typeof snapshot === 'string' && message && typeof message === 'object') {
    subject = snapshot;
    rawSnapshot = message;
    rawMessage = url;
    rawUrl = images;
    rawImages = limit;
    textLimit = (typeof extraLimit === 'number' && Number.isFinite(extraLimit)) ? extraLimit : 4500;
  }

  const snap = (rawSnapshot && typeof rawSnapshot === 'object')
    ? rawSnapshot
    : {
        project: '',
        title: subject || '',
        highlighted: 'single',
        details: [],
        resources: [],
        updates: [{ id: 'single', date: '', type: 'Progress', fact: String(rawSnapshot == null ? '' : rawSnapshot) }]
      };
  const safeImages = (rawImages && typeof rawImages === 'object') ? rawImages : { task: [], update: [] };

  const FONT = "'Inter',Arial,'Microsoft YaHei','微软雅黑',sans-serif";
  const MONO = "'JetBrains Mono',Consolas,Monaco,monospace";

  const esc = function (value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char];
    });
  };
  const clip = function (value, max) {
    const text = String(value == null ? '' : value);
    return text.length > max ? text.slice(0, max) + '…' : text;
  };
  const prose = function (value, max) {
    const cap = (typeof max === 'number' && Number.isFinite(max)) ? max : textLimit;
    const safeCell = cell=>esc(clip(contactMail_(cell,null), cap)).replace(/〔(ITM-\d+)｜([^〔〕\r\n]+)〕/g,
      '<span style="background:#edf3f1;color:#315e52;border:1px solid #d1e2dc;border-radius:4px;padding:1px 4px;font-family:monospace" title="$1">$2</span>').replace(/\r\n|\r|\n/g, '<br>');
    return mailGrid(value,safeCell,cap);
  };
  const safe = function (value) {
    return typeof value === 'string' && /^https?:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#][^\s\\]*)?$/i.test(value);
  };
  const a = function (label, href, style) {
    const linkStyle = style || 'color:#2B59C3;text-decoration:none;font-weight:600';
    return safe(href)
      ? '<a href="' + esc(href) + '" target="_blank" style="' + linkStyle + '">' + label + '</a>'
      : label;
  };
  const table = function (rows, style) {
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;' + (style || '') + '">' + rows + '</table>';
  };

  // 深色信头专用状态胶囊（参考图同款：绿底白字圆角徽章）
  const headerStatusPill = function (val) {
    const v = String(val || '—');
    if (v === 'Done' || v === 'In Progress') {
      return '<span style="display:inline-block;padding:2.5px 10px;border-radius:5px;background:#246A47;color:#FFFFFF;font-weight:700;font-size:11.5px;line-height:1.4;margin-right:14px;vertical-align:middle;white-space:nowrap;">● ' + esc(v) + '</span>';
    }
    if (v === 'Blocked') {
      return '<span style="display:inline-block;padding:2.5px 10px;border-radius:5px;background:#B53B2E;color:#FFFFFF;font-weight:700;font-size:11.5px;line-height:1.4;margin-right:14px;vertical-align:middle;white-space:nowrap;">● ' + esc(v) + '</span>';
    }
    return '<span style="display:inline-block;padding:2.5px 10px;border-radius:5px;background:#35322C;color:#E6E1D9;font-weight:700;font-size:11.5px;line-height:1.4;margin-right:14px;vertical-align:middle;white-space:nowrap;">● ' + esc(v) + '</span>';
  };

  const details = (Array.isArray(snap.details) ? snap.details : []).filter(function (item) {
    return Array.isArray(item);
  });
  const getDetail = function (label) {
    const found = details.find(function (pair) { return pair[0] === label; });
    return (found && found[1] != null) ? String(found[1]).trim() : '';
  };

  const rawTaskId = getDetail('任务编号');
  const shortTaskId = rawTaskId ? rawTaskId.slice(0, 10).toUpperCase() : 'PM-DISPATCH';
  const statusVal = getDetail('状态');
  const driVal = getDetail('负责人');
  const progVal = getDetail('进度');
  const dueVal = getDetail('截止日期');

  const headerMetaParts = [];
  if (statusVal) {
    headerMetaParts.push(headerStatusPill(statusVal));
  }
  if (driVal) {
    headerMetaParts.push(
      '<span style="display:inline-block;margin-right:14px;vertical-align:middle;white-space:nowrap;">' +
        '<span style="color:#A39D93;margin-right:5px;">负责人</span>' +
        '<strong style="color:#FAF8F4;font-weight:700;">' + esc(driVal) + '</strong>' +
      '</span>'
    );
  }
  if (progVal) {
    headerMetaParts.push(
      '<span style="display:inline-block;margin-right:14px;vertical-align:middle;white-space:nowrap;">' +
        '<span style="color:#A39D93;margin-right:5px;">进度</span>' +
        '<strong style="font-family:' + MONO + ';color:#F2CF4D;font-weight:700;">' + esc(progVal) + '</strong>' +
      '</span>'
    );
  }
  if (dueVal) {
    headerMetaParts.push(
      '<span style="display:inline-block;vertical-align:middle;white-space:nowrap;">' +
        '<span style="color:#A39D93;margin-right:5px;">截止</span>' +
        '<strong style="font-family:' + MONO + ';color:#FAF8F4;font-weight:700;">' + esc(dueVal) + '</strong>' +
      '</span>'
    );
  }
  const headerMetaHtml = headerMetaParts.length
    ? '<div style="margin-top:14px;padding-top:12px;border-top:1px solid #2E2C27;font-size:12.5px;line-height:1.9;">' +
        headerMetaParts.join('') +
      '</div>'
    : '';

  const resourcesStrip = function (label, list) {
    const links = (Array.isArray(list) ? list : [])
      .filter(function (item) { return Array.isArray(item) && safe(item[1]) && item[1].length <= 1500; })
      .slice(0, textLimit > 1000 ? 8 : 3)
      .map(function (entry) {
        return a(prose(entry[0] || '打开资源', 140) + ' ↗', entry[1], 'display:inline-block;padding:2px 9px;border-radius:4px;background:#F4F6FA;border:1px solid #DCE4F2;color:#2B59C3;text-decoration:none;font-weight:600;margin:2px 8px 2px 0;line-height:1.5;');
      });
    if (!links.length) return '';
    return '<div class="sheet-pad" style="padding:12px 24px 0;">' +
      '<div style="padding:8px 14px;background:#FFFFFF;border:1px solid #E5E5E5;border-radius:8px;font-size:12px;line-height:1.6;">' +
        '<span style="font-size:11px;font-weight:700;color:#8E8A84;letter-spacing:0.05em;margin-right:10px;vertical-align:middle;">' + esc(label) + '</span>' +
        links.join('') +
      '</div>' +
    '</div>';
  };

  const gallery = function (list, maxHeight) {
    const capH = maxHeight || 340;
    return (Array.isArray(list) ? list : []).map(function (img) {
      if (!img || typeof img !== 'object') return '';
      const source = img.url;
      const caption = img.caption;
      const cid = img.cid;
      const text = prose(caption || '', 180);
      const note = cid ? (text ? text + '<br>' : '') + '<span style="color:#696969;">可尝试点击图片放大查看</span>' :
        a(text || '打开图片链接 ↗', source);
      return '<div style="margin-top:12px;padding:10px;background:#FFFFFF;border:1px solid #E5E5E5;border-radius:8px;text-align:center;">' +
        (cid ? '<img src="cid:' + esc(cid) + '" alt="' + esc(clip(caption || '现场图片', 120)) +
          '" style="max-width:100%;max-height:' + capH + 'px;width:auto;height:auto;margin:0 auto;border-radius:5px;border:1px solid #E5E5E5;display:block;">' : '') +
        '<div style="margin-top:' + (cid ? '8px' : '0') + ';font-size:12px;text-align:left;">' + note + '</div></div>';
    }).join('');
  };

  const updatesList = Array.isArray(snap.updates) ? snap.updates : [];
  const update = updatesList.find(function (item) { return item && item.id === snap.highlighted; }) || updatesList[0] || null;
  const history = updatesList.filter(function (item) { return item && item.id !== snap.highlighted && item.status === 'Published'; });
  const historyLimit = Math.min(350, Math.floor(Math.min(12000, textLimit * 5) / Math.max(1, history.length)));

  const cleanNext = (update && update.next) ? String(update.next).replace(/^下一步\s*[:：]\s*/i, '') : '';

  // 提取或自动生成「本次动态 · YYYY-MM-DD」放到「@ 留言批注」右侧、虚线上方
  let cleanMessage = String(rawMessage == null ? '' : rawMessage).trim();
  let noteDateLabel = (update && update.date) ? ('本次动态 · ' + update.date) : '';
  const leadingNoteHeader = /^本次动态\s*[·・\-:：]\s*([^\r\n]+)(?:\r\n|\r|\n)*/.exec(cleanMessage);
  if (leadingNoteHeader) {
    noteDateLabel = '本次动态 · ' + leadingNoteHeader[1].trim();
    const stripped = cleanMessage.slice(leadingNoteHeader[0].length).trim();
    if (stripped) cleanMessage = stripped;
  }

  const updateResources = (update && Array.isArray(update.resources)) ? update.resources : [];
  const mainUpdateCard = update
    ? '<div style="background:#FFFFFF;border:1px solid #E2E2E2;border-top:3.5px solid #181714;border-radius:10px;padding:16px 18px;text-align:left;">' +
        '<div style="margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid #EFEFEF;line-height:1.6;">' +
          '<span style="display:inline-block;padding:2.5px 8px;border-radius:4px;background:#181714;color:#FFFFFF;font-size:11px;font-weight:700;margin-right:8px;white-space:nowrap;">★ 本次提到的动态</span>' +
          '<span style="display:inline-block;font-family:' + MONO + ';font-size:11.5px;font-weight:600;color:#6E6A63;white-space:nowrap;">' + prose(update.date, 20) + (update.type ? ' · ' + prose(update.type, 40) : '') + '</span>' +
        '</div>' +
        '<div>' +
          '<div style="font-size:11px;font-weight:700;color:#5B564E;letter-spacing:0.05em;margin-bottom:5px;">' +
            '<span style="display:inline-block;width:6px;height:6px;border-radius:1.5px;background:#5B564E;margin-right:6px;vertical-align:middle;"></span>客观事实 <span style="font-family:' + MONO + ';font-weight:600;opacity:0.72;">(FACT)</span>' +
          '</div>' +
          '<div style="font-size:13.5px;line-height:1.7;color:#181714;">' + prose(update.fact) + '</div>' +
        '</div>' +
        (update.impact
          ? '<div style="margin-top:13px;padding-top:12px;border-top:1px dashed #E2DDD4;">' +
              '<div style="font-size:11px;font-weight:700;color:#B53B2E;letter-spacing:0.05em;margin-bottom:5px;">' +
                '<span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#C44536;margin-right:6px;vertical-align:middle;"></span>影响评估 <span style="font-family:' + MONO + ';font-weight:600;opacity:0.75;">(IMPACT)</span>' +
              '</div>' +
              '<div style="font-size:13.5px;line-height:1.7;color:#181714;">' + prose(update.impact) + '</div>' +
            '</div>'
          : '') +
        (cleanNext
          ? '<div style="margin-top:13px;padding-top:12px;border-top:1px dashed #E2DDD4;">' +
              '<div style="font-size:11px;font-weight:700;color:#2B59C3;letter-spacing:0.05em;margin-bottom:5px;">' +
                '<span style="display:inline-block;color:#2B59C3;font-size:11px;line-height:1;margin-right:5px;">▸</span>下一步行动 <span style="font-family:' + MONO + ';font-weight:600;opacity:0.75;">(NEXT)</span>' +
              '</div>' +
              '<div style="font-size:13.5px;line-height:1.7;color:#181714;">' + prose(cleanNext) + '</div>' +
            '</div>'
          : '') +
        (updateResources.length
          ? '<div style="margin-top:12px;font-size:12px;line-height:1.6;">' +
              updateResources
                .filter(function (item) { return Array.isArray(item) && safe(item[1]); })
                .map(function (entry) { return a(prose(entry[0], 140) + ' ↗', entry[1], 'display:inline-block;padding:2px 9px;border-radius:4px;background:#F4F6FA;border:1px solid #DCE4F2;color:#2B59C3;text-decoration:none;font-weight:600;margin:2px 8px 2px 0;line-height:1.5;'); })
                .join('') +
            '</div>'
          : '') +
        gallery(safeImages.update, 340) +
      '</div>'
    : '';

  const stickyNoteCard = cleanMessage
    ? '<div style="background:#FDF9E7;border:1.5px solid #E7D68C;border-top:3.5px solid #E5C243;border-radius:10px;padding:14px 16px;text-align:left;">' +
        '<div style="padding-bottom:9px;margin-bottom:10px;border-bottom:1px dashed #E2CE7A;line-height:1.5;">' +
          '<span style="display:inline-block;padding:2px 7px;border-radius:4px;background:#181714;color:#F2CF4D;font-size:10.5px;font-weight:700;margin-right:7px;vertical-align:middle;white-space:nowrap;">@ 留言批注</span>' +
          (noteDateLabel ? '<span style="display:inline-block;font-family:' + MONO + ';font-size:11px;font-weight:600;color:#7C661A;vertical-align:middle;white-space:nowrap;">' + esc(noteDateLabel) + '</span>' : '') +
        '</div>' +
        '<div style="font-size:13.5px;line-height:1.68;color:#181714;font-weight:500;">' + prose(cleanMessage, Math.min(textLimit, 2000)) + '</div>' +
      '</div>'
    : '';

  let stageHtml = '';
  if (update && cleanMessage) {
    stageHtml = '<div class="sheet-pad" style="padding:10px 24px 0;">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="rtl" style="border-collapse:collapse;">' +
        '<tr>' +
          '<td class="split-col sticky-col" width="36%" align="left" valign="top" dir="ltr" style="padding-left:14px;text-align:left;">' + stickyNoteCard + '</td>' +
          '<td class="split-col" width="64%" align="left" valign="top" dir="ltr" style="text-align:left;">' + mainUpdateCard + '</td>' +
        '</tr>' +
      '</table>' +
    '</div>';
  } else if (update) {
    stageHtml = '<div class="sheet-pad" style="padding:10px 24px 0;">' + mainUpdateCard + '</div>';
  } else if (cleanMessage) {
    stageHtml = '<div class="sheet-pad" style="padding:10px 24px 0;">' + stickyNoteCard + '</div>';
  }

  const historyHtml = history.length
    ? '<div class="sheet-pad" style="padding:16px 24px 0;">' +
        '<div style="font-size:11px;font-weight:700;color:#8E8A84;letter-spacing:0.06em;margin-bottom:8px;">全部已发布动态（' + history.length + ' 条）</div>' +
        '<div style="background:#FFFFFF;border:1px solid #E5E5E5;border-radius:10px;overflow:hidden;">' +
          table(history.map(function (item, idx) {
            return '<tr><td style="padding:11px 14px;' + (idx < history.length - 1 ? 'border-bottom:1px solid #EEEEEE;' : '') + 'font-size:12.5px;line-height:1.6;">' +
              '<div style="margin-bottom:5px;">' +
                '<span style="display:inline-block;font-family:' + MONO + ';font-size:11px;font-weight:700;padding:2px 7px;border-radius:4px;background:#F0F0EE;color:#3F3B35;white-space:nowrap;">' + prose(item.date, 20) + ' · ' + prose(item.type, 40) + '</span>' +
              '</div>' +
              '<div style="color:#3F3B35;">' + prose(item.fact, historyLimit) + '</div>' +
            '</td></tr>';
          }).join('')) +
        '</div>' +
      '</div>'
    : '';

  const qrBlockHtml = safeImages.qrCid
    ? '<div style="font-family:' + MONO + ';font-size:10.5px;color:#7C7A75;letter-spacing:0.16em;margin-bottom:10px;">' + esc(shortTaskId) + ' · 扫码直达网页</div>' +
      '<div style="display:inline-block;padding:10px;background:#FFFFFF;border:1px solid #E2E2E2;border-radius:10px;margin-bottom:16px;line-height:0;">' +
        a('<img src="cid:' + esc(safeImages.qrCid) + '" width="156" height="156" alt="扫码打开交互网页" style="width:156px;height:156px;display:block;border:0;image-rendering:pixelated;image-rendering:crisp-edges;">', rawUrl, 'display:block;text-decoration:none') +
      '</div>'
    : '<div style="font-family:' + MONO + ';font-size:10.5px;color:#7C776E;letter-spacing:0.2em;margin-bottom:12px;">' + esc(shortTaskId) + '</div>';

  // 经典工单票两侧内凹半圆撕口（12px×20px）+ 2px 加粗长虚线（100% Gmail 兼容）
  const ticketNotchRow = function () {
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">' +
      '<tr>' +
        '<td width="12" valign="middle" style="width:12px;background:#FAFAFA;padding:0;font-size:0;line-height:0;">' +
          '<div style="width:12px;height:20px;background:#FFFFFF;border:1.5px solid #D4D4D4;border-left:0;border-radius:0 12px 12px 0;box-sizing:border-box;"></div>' +
        '</td>' +
        '<td valign="middle" style="background:#FAFAFA;padding:0 10px;">' +
          '<div style="border-top:2px dashed #D8D6D2;height:0;font-size:0;line-height:0;">&nbsp;</div>' +
        '</td>' +
        '<td width="12" align="right" valign="middle" style="width:12px;background:#FAFAFA;padding:0;font-size:0;line-height:0;">' +
          '<div style="width:12px;height:20px;background:#FFFFFF;border:1.5px solid #D4D4D4;border-right:0;border-radius:12px 0 0 12px;box-sizing:border-box;"></div>' +
        '</td>' +
      '</tr>' +
    '</table>';
  };

  const segTopStyle = 'background:#FAFAFA;border:1.5px solid #D4D4D4;border-bottom:0;border-radius:16px 16px 0 0;';
  const segMidStyle = 'background:#FAFAFA;border-left:1.5px solid #D4D4D4;border-right:1.5px solid #D4D4D4;padding-top:4px;';
  const segBotStyle = 'background:#FAFAFA;border:1.5px solid #D4D4D4;border-top:0;border-bottom:3px solid #C6C6C6;border-radius:0 0 16px 16px;';
  const hasTaskImages = Array.isArray(safeImages.task) && safeImages.task.length > 0;

  return '<style>@media only screen and (max-width:680px){' +
    '.outer-pad{padding:8px 4px!important;}' +
    '.poster-pad{padding:10px 10px 0!important;}' +
    '.sheet-pad{padding-left:14px!important;padding-right:14px!important;}' +
    '.split-col{display:block!important;width:100%!important;padding-left:0!important;padding-right:0!important;}' +
    '.sticky-col{margin-bottom:12px!important;}' +
    '}</style>' +
    '<div class="outer-pad" style="margin:0;padding:16px 10px 24px;background:transparent;">' +
      '<div style="max-width:860px;margin:0 auto;font-family:' + FONT + ';color:#181714;">' +

        '<div style="' + segTopStyle + '">' +
          '<div class="poster-pad" style="padding:14px 14px 0;">' +
            '<div style="background:#181714;border-radius:12px;padding:18px 20px;">' +
              (snap.project ? '<div><span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#F2CF4D;color:#181714;font-family:' + MONO + ';font-size:10.5px;font-weight:700;letter-spacing:0.05em;">' + esc(String(snap.project).toUpperCase()) + '</span></div>' : '') +
              '<div style="margin-top:' + (snap.project ? '10px' : '0') + ';font-size:18.5px;font-weight:700;line-height:1.38;color:#FAF8F4;">' + prose(snap.title || subject, 180) + '</div>' +
              headerMetaHtml +
            '</div>' +
          '</div>' +
          resourcesStrip('关联资源', snap.resources) +
          (hasTaskImages ? '<div class="sheet-pad" style="padding:0 24px;">' + gallery(safeImages.task, 260) + '</div>' : '') +
          '<div style="height:16px;font-size:0;line-height:0;">&nbsp;</div>' +
        '</div>' +

        ticketNotchRow() +

        '<div style="' + segMidStyle + '">' +
          stageHtml +
          historyHtml +
          '<div style="height:16px;font-size:0;line-height:0;">&nbsp;</div>' +
        '</div>' +

        ticketNotchRow() +

        '<div style="' + segBotStyle + '">' +
          '<div class="sheet-pad" style="padding:14px 24px 24px;text-align:center;">' +
            qrBlockHtml +
            '<div>' +
              a('打开完整交互网页 ↗', rawUrl, 'display:inline-block;background:#F2CF4D;border:1px solid #C9A626;color:#181714;padding:10px 24px;border-radius:8px;text-decoration:none;font-weight:700;font-size:13px;white-space:nowrap;') +
            '</div>' +
            '<div style="margin-top:10px;font-size:11px;color:#9B9489;">PM Workbench · 项目进展简报</div>' +
          '</div>' +
        '</div>' +

      '</div>' +
    '</div>';
}

// Run in the Apps Script editor to verify or grant MailApp access without sending email.
function checkMailAuthorization() {
  GmailApp.getAliases();
  const remaining = MailApp.getRemainingDailyQuota();
  console.log('MailApp remaining recipients today: ' + remaining);
  return remaining;
}

const TASK_SHARE_FOLDER = '_PM_Task_Shares';
const TASK_SHARE_NAME = /^PM-Task-Share-[a-f0-9-]{36}\.json$/;

function taskShareResources_(db, kind, id) {
  return db.tables[kind + '_Resource_Relation'].rows
    .filter(({ data }) => data[kind + '_ID'] === id)
    .map(({ data }) => db.tables.Resource_Master.byId.get(String(data.Resource_ID))?.data)
    .filter(row => row && !archived_(row))
    .map(row => [String(row.Resource_Name || ''), String(row.Link || '')]);
}

function taskShareSnapshot_(db, task, project, highlighted, includeImages) {
  const image = row => includeImages ? [String(row.Image_URL || ''), String(row.Image_Description || '')] : [];
  const updates = db.tables.Update_Log.rows.map(row => row.data)
    .filter(row => row.Task_ID === task.Task_ID && row.Project_ID === task.Project_ID && (row.Publish_Status === 'Published' || (row.Update_ID === highlighted && row.Publish_Status !== 'Archived')))
    .sort((a, b) => String(b.Update_Date || '').localeCompare(String(a.Update_Date || '')) ||
      String(b.Created_At || '').localeCompare(String(a.Created_At || '')))
    .map(row => ({
      id: row.Update_ID, date: row.Update_Date, type: row.Update_Type, status: row.Publish_Status,
      fact: row.Fact, impact: row.Impact, next: row.Next_Step,
      image: image(row), resources: taskShareResources_(db, 'Update', row.Update_ID)
    }));
  return {
    title: task.Task_Name, project: project.Project_Name || project.Project_Code, highlighted,
    details: [['任务编号', task.Task_ID], ['状态', task.Status], ['进度', task.Progress === '' ? '' : Math.round(task.Progress * 100) + '%'],
      ['负责人', task.DRI], ['优先级', task.Priority], ['截止日期', task.Due_Date], ['协作者', task.Collaborators]],
    image: image(task), resources: taskShareResources_(db, 'Task', task.Task_ID), updates
  };
}

function taskShareUrl_(db, task, project, highlighted, options, base) {
  const { includeImages, follow, comment } = options;
  const snapshot = options.snapshot || taskShareSnapshot_(db, task, project, highlighted, includeImages);
  snapshot.comment = comment;
  if (follow) snapshot.follow = { taskId: task.Task_ID, projectId: project.Project_ID, includeImages };
  const secret = Utilities.getUuid();
  const name = 'PM-Task-Share-' + secret + '.json';
  const endpoint = ScriptApp.getService().getUrl()?.replace(/\/dev$/, '/exec');
  if (!endpoint) fail_('CONFIGURATION', '请先部署工作台 Web 应用');
  const json = JSON.stringify(snapshot);
  if (Utilities.newBlob(json).getBytes().length > 2000000) fail_('INVALID_INPUT', '任务快照超过分享大小上限');
  const folder = subfolder_(shareRoot_(db.rootId), TASK_SHARE_FOLDER);
  const file = folder.createFile(name, json, 'application/json');
  return base + '#task.' + encodeURIComponent(endpoint) + '.' + file.getId() + '.' + secret;
}

function readTaskShare_(payload) {
  const file = taskShareFile_(payload);
  const snapshot = JSON.parse(file.getBlob().getDataAsString('UTF-8'));
  if (!snapshot.follow) return snapshot;
  const { taskId, projectId, includeImages } = snapshot.follow;
  const props = PropertiesService.getScriptProperties();
  const db = database_(props.getProperty('SPREADSHEET_ID'), props.getProperty('DRIVE_ROOT_FOLDER_ID'));
  const task = find_(db, 'Task_Master', taskId).data;
  if (task.Project_ID !== projectId) fail_('NOT_FOUND', '任务已移出原项目');
  const project = find_(db, 'Project_Master', projectId).data;
  const latest = taskShareSnapshot_(db, task, project, '', includeImages === true);
  const original = snapshot.updates.find(row => row.id === snapshot.highlighted);
  const updates = latest.updates.filter(row => row.id !== snapshot.highlighted);
  if (original) updates.unshift(original);
  updates.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  return { ...latest, highlighted: snapshot.highlighted, comment: snapshot.comment, updates, followsPublished: true };
}

// Run in the Apps Script editor after setting TASK_SHARE_TO_SYNC to one existing #task URL.
function enableExistingTaskShareSync() {
  const props = PropertiesService.getScriptProperties();
  const link = props.getProperty('TASK_SHARE_TO_SYNC') || '';
  const parts = /#task\..+\.([\w-]{10,150})\.([a-f0-9-]{36})$/.exec(link.trim());
  if (!parts) fail_('INVALID_INPUT', '请填写一个有效的任务分享网址');
  const file = taskShareFile_({ fileId: parts[1], secret: parts[2] });
  const snapshot = JSON.parse(file.getBlob().getDataAsString('UTF-8'));
  if (!snapshot.follow) {
    const taskId = snapshot.details?.[0]?.[1];
    const db = database_(props.getProperty('SPREADSHEET_ID'), props.getProperty('DRIVE_ROOT_FOLDER_ID'));
    const task = find_(db, 'Task_Master', taskId).data;
    const original = find_(db, 'Update_Log', snapshot.highlighted).data;
    if (original.Task_ID !== task.Task_ID || original.Project_ID !== task.Project_ID) {
      fail_('INVALID_INPUT', '原动态与任务不一致');
    }
    snapshot.follow = { taskId, projectId: task.Project_ID, includeImages: snapshot.image?.length === 2 };
    const json = JSON.stringify(snapshot);
    if (Utilities.newBlob(json).getBytes().length > 2000000) fail_('INVALID_INPUT', '任务快照超出允许大小');
    file.setContent(json);
  }
  props.deleteProperty('TASK_SHARE_TO_SYNC');
}

function taskShareFile_(payload) {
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
    const parent = parents.next();
    if (parent.getId() === rootId ||
        (parent.getName() === TASK_SHARE_FOLDER && !parent.isTrashed() && shareParent_(parent, rootId))) {
      return file;
    }
  }
  fail_('NOT_FOUND', '分享链接无效');
}


function folderHasParent_(folder, id) {
  const parents = folder.getParents();
  while (parents.hasNext()) {
    if (parents.next().getId() === id) return true;
  }
  return false;
}

function organizeTaskShareSnapshots() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('BUSY', '正在处理另一项请求，请稍后重试');
  try {
    const rootId = PropertiesService.getScriptProperties().getProperty('DRIVE_ROOT_FOLDER_ID');
    if (!rootId) fail_('CONFIGURATION', '未配置 Drive 根目录');
    const root = DriveApp.getFolderById(rootId);
    const destination = subfolder_(shareRoot_(rootId), TASK_SHARE_FOLDER);
    const files = root.getFiles();
    const pending = [];
    while (files.hasNext()) {
      const file = files.next();
      if (!file.isTrashed() && file.getMimeType() === 'application/json' && TASK_SHARE_NAME.test(file.getName())) {
        pending.push(file);
      }
    }
    for (const file of pending) file.moveTo(destination);
    console.log('已迁移任务快照：' + pending.length);
    return pending.length;
  } finally {
    lock.releaseLock();
  }
}

const RESOURCE_SHARE_FOLDER = '_PM_Resource_Shares';
const RESOURCE_SHARE_NAME = /^PM-Resource-Share-([a-f0-9-]{36})\.json$/;

function resourceShareFile_(payload, rootId) {
  const { fileId, secret } = payload || {};
  if (!rootId || typeof fileId !== 'string' || !/^[\w-]{10,150}$/.test(fileId) ||
      typeof secret !== 'string' || !/^[a-f0-9-]{36}$/.test(secret)) fail_('NOT_FOUND', '分享已撤销或链接无效');
  let file;
  try { file = DriveApp.getFileById(fileId); } catch (_) { fail_('NOT_FOUND', '分享已撤销或链接无效'); }
  if (!file.isTrashed() && file.getName() === 'PM-Resource-Share-' + secret + '.json' &&
      file.getMimeType() === 'application/json' && file.getSize() <= 2000000) {
    const parents = file.getParents();
    while (parents.hasNext()) {
      const parent = parents.next();
      if (!parent.isTrashed() && parent.getName() === RESOURCE_SHARE_FOLDER && shareParent_(parent, rootId)) return file;
    }
  }
  fail_('NOT_FOUND', '分享已撤销或链接无效');
}

function readResourceShare_(payload) {
  const rootId = PropertiesService.getScriptProperties().getProperty('DRIVE_ROOT_FOLDER_ID');
  const { title, rows, layout } = JSON.parse(resourceShareFile_(payload, rootId).getBlob().getDataAsString('UTF-8'));
  return layout ? { title, rows, layout } : { title, rows };
}

function resourceShareLayout_(input, ids) {
  if (input == null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) fail_('INVALID_INPUT', '资源库布局格式无效');
  const allowed = new Set(ids);
  const selectedIds = list => {
    if (!Array.isArray(list) || list.length > ids.length || list.some(id => !allowed.has(id))) {
      fail_('INVALID_INPUT', '布局只可包含已勾选的资料');
    }
    return [...new Set(list)];
  };
  return {
    version: 1,
    pinnedIds: selectedIds(input.pinnedIds),
    catalogIds: selectedIds(input.catalogIds),
    scope: ['Global', 'Project'].includes(input.scope) ? input.scope : '',
    type: ['Presentation', 'Spreadsheet', 'Folder', 'reading', 'Section', 'WebPage', 'Image'].includes(input.type) ? input.type : '',
    view: input.view === 'table' ? 'table' : 'cards',
    query: typeof input.query === 'string' ? input.query.slice(0, 2000) : '',
    includeSections: input.includeSections === true
  };
}

function resourceShareDocumentKey_(row) {
  const href = String(row.Link || '').trim();
  if (!href || row.Resource_Type === 'Section') return href;
  const url = /^https?:\/\/([^/?#]+)([^?#]*)/i.exec(href);
  if (!url) return href;
  const host = url[1].toLowerCase();
  const path = url[2];
  const google = host === 'docs.google.com'
    ? /^\/(?:presentation|document|spreadsheets)\/d\/([\w-]+)(?:\/|$)/.exec(path)
    : host === 'drive.google.com' ? /^\/file\/d\/([\w-]+)(?:\/|$)/.exec(path) : null;
  if (google) return 'google-file:' + google[1];
  const feishu = /\.(?:feishu\.cn|larksuite\.com)$/.test(host)
    && /^\/(sheets|docx|docs|base)\/([\w-]+)\/?$/.exec(path);
  return feishu ? host + ':' + feishu[1] + ':' + feishu[2] : href;
}

function resourceShareAdmin_(action, p, sheetId, rootId) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('BUSY', '分享正在处理中，请重试');
  try {
    if (action === 'listResourceShares') {
      const folders = shareRoot_(rootId).getFoldersByName(RESOURCE_SHARE_FOLDER);
      const shares = [];
      if (!folders.hasNext()) return { shares };
      const files = folders.next().getFiles();
      while (files.hasNext()) {
        const file = files.next();
        const match = RESOURCE_SHARE_NAME.exec(file.getName());
        if (file.isTrashed() || !match || file.getMimeType() !== 'application/json') continue;
        const { title } = JSON.parse(file.getBlob().getDataAsString('UTF-8'));
        shares.push({ title, fileId: file.getId(), secret: match[1] });
      }
      return { shares };
    }
    if (action === 'revokeResourceShare') {
      resourceShareFile_(p, rootId).setTrashed(true);
      return {};
    }
    const title = str_(p.title, '清单名称', true, 120);
    if (!Array.isArray(p.ids) || !p.ids.length || p.ids.length > 200 ||
        p.ids.some(id => typeof id !== 'string' || id.length > 150)) fail_('INVALID_INPUT', '请选择 1 至 200 项资料');
    const db = database_(sheetId, rootId);
    const available = new Map(db.tables.Resource_Master.rows.map(({ data }) => [data.Resource_ID, data]));
    const ids = [...new Set(p.ids)];
    const layout = resourceShareLayout_(p.layout, ids);
    const folders = new Map();
    if (p.includeFolders === true) {
      for (const row of available.values()) {
        if (archived_(row) || !row.Parent_Folder_URL) continue;
        const key = resourceShareDocumentKey_(row);
        if (!key) continue;
        if (!folders.has(key)) folders.set(key, new Set());
        folders.get(key).add(row.Parent_Folder_URL);
      }
    }
    const rows = ids.map(id => {
      const row = available.get(id);
      if (!row || archived_(row) || !String(row.Link || '').trim()) fail_('NOT_FOUND', '所选资料已归档或缺少链接，请刷新后重试');
      const project = db.tables.Project_Master.byId.get(String(row.Owner_Project_ID))?.data;
      const meta = { scope: row.Scope, project: project?.Project_Code || '', icon: row.Resource_Icon || '' };
      if (layout) meta.id = id;
      if (p.includeFolders === true) {
        const alternatives = folders.get(resourceShareDocumentKey_(row));
        const parent = link_(row.Parent_Folder_URL || (alternatives?.size === 1 ? [...alternatives][0] : ''));
        if (parent && parent !== row.Link) meta.parentFolderUrl = parent;
      }
      if (p.includeDetails === true) {
        meta.description = row.Description;
        meta.category = row.Category;
      }
      return [row.Resource_Name, row.Resource_Type, link_(row.Link), meta];
    });
    const contents = JSON.stringify(layout ? { title, rows, layout } : { title, rows });
    if (Utilities.newBlob(contents).getBytes().length > 2000000) fail_('INVALID_INPUT', '清单过大，请减少资料数量');
    const secret = p.existing ? p.existing.secret : Utilities.getUuid();
    const file = p.existing ? resourceShareFile_(p.existing, rootId).setContent(contents) :
      subfolder_(shareRoot_(rootId), RESOURCE_SHARE_FOLDER)
        .createFile('PM-Resource-Share-' + secret + '.json', contents, 'application/json');
    return { share: { title, fileId: file.getId(), secret } };
  } finally {
    lock.releaseLock();
  }
}
