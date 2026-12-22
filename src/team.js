import {GRANTS} from './access.js';
import { avatar, avatarPicker } from './avatars.js';
import { createApi } from './api.js';
import { deploymentUrl } from './config.js';
import { button, dialog, el, field } from './ui.js';

export const memberMode = new URLSearchParams(location.search).has('team');
const sessionKey = 'pm.member.session.v2';
const address = () => location.pathname + '?team#records';
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');

function clearMemberData(){
  const id=JSON.parse(sessionStorage.getItem(sessionKey)||'null')?.profile?.id;
  sessionStorage.removeItem('pm.confirmed');
  for(const k of Object.keys(sessionStorage))if(k.startsWith('["pm.note",')){
    try{if(id&&JSON.parse(k)[2]===id)sessionStorage.removeItem(k);}catch{}
  }
}

export function reloadMember(){
  clearMemberData();
  location.reload();
}

export function exitMember() {
  clearMemberData();
  sessionStorage.removeItem(sessionKey);
  location.replace(address());
  if (location.search === '?team') location.reload();
}

export async function memberLogin() {
  const saved = JSON.parse(sessionStorage.getItem(sessionKey) || 'null');
  if (saved && saved.until > Date.now()) {
    try {
      const {scope,profile}=await createApi(saved).call('teamVersion');
      if(profile && profile.revision!==saved.profile.revision){
        clearMemberData();
        saved.profile=profile;
        sessionStorage.setItem(sessionKey,JSON.stringify(saved));
      }
      return {...saved,verifiedScope:scope};
    } catch (e) {
      if (e.code !== 'UNAUTHORIZED') throw e;
    }
  }
  clearMemberData();
  sessionStorage.removeItem(sessionKey);
  const form = el('form','','view-stack');
  const input = field('个人访问密钥','memberKey',{type:'password',required:true});
  input.input.autocomplete = 'off';
  const msg = el('p','','error');
  const send = el('button','登录','primary');
  send.type = 'submit';
  form.append(el('p','请使用管理员单独发给你的密钥。请在个人浏览器配置文件内使用。','muted'),input.wrapper,msg,send);
  const shell = dialog('团队登录',form);
  shell.addEventListener('cancel',e=>e.preventDefault());
  shell.querySelector('button').hidden = true;
  return new Promise(resolve=>{
    form.onsubmit = async event=>{
      event.preventDefault();
      send.disabled = true;
      try {
        const found = /^PM2\.([\w-]+)\.([a-f0-9]{64})$/.exec(input.input.value.trim());
        if (!found) throw Error('请粘贴完整的 PM2 个人密钥');
        const url = deploymentUrl('https://script.google.com/macros/s/'+found[1]+'/exec');
        const {member} = await createApi({url, token:found[2]}).call('teamLogin');
        const {session,...profile} = member;
        const config = {url, token:session, profile, until:Date.now()+6*3600000};
        sessionStorage.setItem(sessionKey, JSON.stringify(config));
        input.input.value = '';
        shell.close();
        resolve(config);
      } catch(error) {msg.textContent = error.message;}
      finally {send.disabled = false;}
    };
  });
}

export function teamManager(api, config, projects) {
  const box = el('div','','view-stack');
  const members = el('div','','view-stack');
  const status = el('p','','muted');
  const name = field('姓名','name',{required:true,maxLength:48});
  const email = field('回复邮箱','email',{required:true,type:'email'});
  const role = field('角色','role',{choices:[['Viewer','只读成员'],['Editor','编辑成员']],value:'Viewer'});
  const project = field('项目范围','project',{choices:[['','请选择'],...projects.map(p=>[p.Project_ID,p.Project_Code]),['*','全部项目（含以后新增）']],required:true});
  function accessFields(container,member={}){
    const role=container.querySelector('[name=role]'),scope=container.querySelector('[name=project]');
    const extra=el('details'),permissions=el('fieldset','','view-stack');
    extra.append(el('summary','追加授权项目（可多选）'));
    permissions.append(el('legend','额外权限 · 默认关闭'));
    function option(parent,name,value,label,on){
      const line=el('label'),input=el('input');
      Object.assign(input,{type:'checkbox',name,value,checked:on,defaultChecked:on});
      line.append(input,' '+label);parent.append(line);
      return input;
    }
    const list=projects.map(p=>option(extra,'projects',p.Project_ID,p.Project_Code,member.projects?.includes(p.Project_ID)&&member.project!==p.Project_ID));
    const grants=Object.entries(GRANTS).map(([k,label])=>option(permissions,'grants',k,label,!!member.grants?.includes(k)));
    const refresh=()=>{
      extra.hidden=!scope.value||scope.value==='*';
      for(const c of list)c.parentElement.hidden=extra.hidden||c.value===scope.value;
      for(const c of grants)c.parentElement.hidden=role.value!=='Editor'&&c.value!=='pdf';
    };
    role.addEventListener('change',refresh);scope.addEventListener('change',refresh);
    container.addEventListener('reset',()=>setTimeout(refresh));refresh();
    container.querySelector('.actions,.avatar-picker').before(extra,permissions);
  }
  function memberPayload(form){
    const fd=new FormData(form),data=Object.fromEntries(fd);
    data.projects=data.project==='*'?[]:fd.getAll('projects').filter(id=>id!==data.project);
    data.grants=fd.getAll('grants').filter(k=>data.role==='Editor'||k==='pdf');
    return data;
  }
  const form = el('form','','view-stack');
  const submit = el('button','创建独立密钥','primary');
  submit.type='submit';
  const secret = el('textarea');
  secret.readOnly = true;
  secret.hidden = true;
  secret.setAttribute('aria-label','新成员密钥');
  const link = el('a','团队登录入口');
  link.href = address();
  link.target = '_blank';
  link.rel = 'noopener';
  form.append(name.wrapper,email.wrapper,role.wrapper,project.wrapper,avatarPicker(),submit);
  accessFields(form);
  const picker=form.querySelector('.avatar-picker');
  let currentRows=[],ready=false;
  function availability(){
    const used=new Set(currentRows.filter(m=>m.enabled).map(m=>m.avatar));
    const radios=[...picker.querySelectorAll('input')];
    for(const radio of radios){
      const taken=used.has(radio.value);
      radio.disabled=taken;
      radio.parentElement.title=taken?'已被其他成员使用':'';
      radio.parentElement.classList.toggle('taken',taken);
      if(taken)radio.checked=false;
    }
    const free=radios.filter(r=>!r.disabled);
    if(free.length&&!free.some(r=>r.checked))free[0].checked=true;
    picker.disabled=!ready;
    submit.disabled=!ready||!free.length;
    picker.querySelector('legend').textContent=!ready?'正在确认可用头像…':free.length?
      '成员头像 · 灰色已占用 · 创建后不可更改':'所有头像均已占用，暂无可用头像';
  }
  availability();
  const history = el('div','','view-stack');
  const audit = button('查看最近操作',async()=>{
    try {
      const {entries} = await api.call('teamAudit');
      history.replaceChildren(...entries.map(item=>{
        const d = el('details');
        d.append(el('summary',[new Date(item.at).toLocaleString(),item.actor,item.action,item.target].join(' · ')));
        for (const [,k,from,to] of item.changes) d.append(el('p',k+'  '+from+' → '+to));
        return d;
      }));
      if (!entries.length) history.append(el('p','尚无操作记录'));
    } catch(e){status.textContent=e.message;}
  });
  const create=el('details','','team-create');
  create.append(el('summary','＋ 新增成员'),form);
  const heading=el('strong','正在加载成员…');
  const top=el('div','','actions');
  top.append(heading,link,button('角色权限表',async()=>{
    try{const {showRoleTable}=await import('./permissionTable.js?v=roles2');showRoleTable();}
    catch{status.textContent='权限表加载失败，请刷新后重试。';}
  }));
  status.setAttribute('role','status');
  let editable=false,busy=false,editing=null;
  function hideKey(){secret.value='';secret.hidden=true;}
  function closeEdit(){
    if(editing?.dirty&&!confirm('放弃当前成员尚未保存的修改？'))return false;
    editing?.remove();editing=null;return true;
  }
  let pendingChange;
  async function change(action,payload,issue=false){
    if(busy)return;
    busy=true;hideKey();status.textContent='正在保存…';
    box.querySelectorAll('button,input,select').forEach(x=>x.disabled=true);
    try{
      const key=JSON.stringify([action,payload]);
      if(pendingChange?.key!==key)pendingChange={key,id:crypto.randomUUID(),
        token:issue?hex(crypto.getRandomValues(new Uint8Array(32))):null};
      const {token,id}=pendingChange;
      payload={...payload};
      if(issue){
        payload.digest=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))));
      }
      const result=await api.call(action,payload,id);
      pendingChange=null;
      draw(result.members);
      if(action==='teamAdd'){form.reset();create.open=false;}
      if(issue){
        secret.value='PM2.'+config.url.split('/').at(-2)+'.'+token;
        secret.hidden=false;
        status.textContent='新密钥仅显示一次，请私下发送给本人。';
        secret.focus();secret.select();
      }else status.textContent=action==='teamDisable'?'已停用':'已保存，成员下次同步时更新权限。';
    }catch(e){
      if(action==='teamAdd'&&e.code==='CONFLICT'){
        try{draw((await api.call('teamList')).members);}catch{ready=false;}
      }
      status.textContent=e.message;status.scrollIntoView({block:'nearest'});}
    finally{
      busy=false;
      box.querySelectorAll('button,input,select').forEach(x=>x.disabled=false);
      availability();
    }
  }
  function edit(m,card){
    if(busy||!closeEdit())return;
    hideKey();status.textContent='';
    const editor=el('form','','team-editor');
    editing=editor;
    editor.oninput=()=>editor.dirty=true;
    const controls=[name,email,role,project].map(c=>{
      const copy=c.wrapper.cloneNode(true);
      const input=copy.querySelector('input,select');
      input.value=m[input.name];
      return copy;
    });
    const buttons=el('div','','actions');
    const save=el('button','保存修改','primary');save.type='submit';
    const reset=button('重置密钥',()=>{
      if(editor.dirty){status.textContent='请先保存或取消当前修改。';return;}
      if(confirm('重置 '+m.name+' 的密钥？旧密钥和已有会话将失效。'))
        change('teamRotate',{id:m.id,expected:m.revision||0},true);
    });
    buttons.append(reset,button('取消',closeEdit),save);
    editor.append(...controls,buttons);accessFields(editor,m);card.append(editor);
    editor.onsubmit=e=>{
      e.preventDefault();
      const data=memberPayload(editor);
      if(data.email.trim().toLowerCase()!==m.email){
        if(!confirm('邮件回复地址将从 '+m.email+' 改为 '+data.email+'，确认已核实？'))return;
        data.confirmEmail=true;
      }
      if((data.role!==m.role||data.project!==m.project||editor.dirty)&&
        !confirm('确认调整 '+m.name+' 的访问权限？在线页面将刷新，未保存内容可能丢失。'))return;
      change('teamEdit',{id:m.id,expected:m.revision||0,...data});
    };
    editor.elements.role.focus({preventScroll:true});
    editor.scrollIntoView({block:'nearest'});
  }
  function draw(rows){
    currentRows=rows;
    editing=null;members.replaceChildren();
    heading.textContent='在用成员 · '+rows.filter(m=>m.enabled).length;
    for(const m of rows){
      const card=el('section','','team-card');
      const row=el('div','','team-row');
      const identity=el('div','','team-identity');
      identity.append(el('strong',m.name),el('small',m.email,'muted'));
      const scope=m.project==='*'?'全部项目':(m.projects||[m.project]).map(id=>projects.find(p=>p.Project_ID===id)?.Project_Code||id).join('、');
      row.append(avatar(m),identity,el('span',(m.role==='Editor'?'编辑':'只读')+' · '+scope,'team-scope'));
      if(m.enabled){
        if(editable)row.append(button('编辑权限',()=>edit(m,card)));
        if(editable)row.append(button('停用',()=>{
          if(closeEdit()&&confirm('停用 '+m.email+'？原密钥将失效。'))
            change('teamDisable',{id:m.id,expected:m.revision||0});
        }));
      }else row.append(el('small','已停用','muted'));
      card.append(row);members.append(card);
    }
  }
  form.onsubmit=e=>{
    e.preventDefault();
    if(!submit.disabled&&closeEdit())change('teamAdd',memberPayload(form),true);
  };
  box.classList.add('team-admin');
  box.append(top,status,secret,members,create,el('small','编辑成员可查看授权项目内的团队动态。发信、导出等需单独授权。','muted'),audit,history);
  const shell=dialog('团队成员',box);
  shell.addEventListener('close',hideKey);
  api.call('teamList').then(r=>{
    if(r.policyVersion!==1){
      create.hidden=true;submit.disabled=true;
      draw(r.members);
      status.textContent='当前 GAS 未启用新版授权。请先更新后端，暂不可更改成员。';
      return;
    }
    editable=!!r.memberEditing;
    draw(r.members);
    ready=!!r.avatarPicker;
    availability();
    if(!editable)status.textContent='请先更新 GAS 部署，再编辑现有成员权限。';
  }).catch(e=>{status.textContent=e.message;});
}
