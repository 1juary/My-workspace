import { avatar, avatarPicker } from './avatars.js';
import { createApi } from './api.js';
import { deploymentUrl } from './config.js';
import { button, dialog, el, field } from './ui.js';

export const memberMode = new URLSearchParams(location.search).has('team');
const sessionKey = 'pm.member.session.v2';
const address = () => location.pathname + '?team#records';
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');

export function exitMember() {
  sessionStorage.removeItem(sessionKey);
  sessionStorage.removeItem('pm.confirmed');
  location.replace(address());
  if (location.search === '?team') location.reload();
}

export async function memberLogin() {
  const saved = JSON.parse(sessionStorage.getItem(sessionKey) || 'null');
  if (saved && saved.until > Date.now()) {
    try {
      const {scope}=await createApi(saved).call('teamVersion');
      return {...saved,verifiedScope:scope};
    } catch (e) {
      if (e.code !== 'UNAUTHORIZED') throw e;
    }
  }
  sessionStorage.removeItem(sessionKey);
  sessionStorage.removeItem('pm.confirmed');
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
  submit.disabled=true;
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
  const draw = rows=>{
    members.replaceChildren();
    for (const m of rows) {
      const row=el('div','','actions');
      row.append(avatar(m),el('span',[m.name,m.email,m.role,m.project==='*'?'全部项目':projects.find(p=>p.Project_ID===m.project)?.Project_Code || m.project].join(' · ')));
      if (m.enabled) row.append(button('停用',async()=>{
        if (!confirm('停用 '+m.email+'？原密钥将失效，恢复访问需创建新密钥。')) return;
        try {draw((await api.call('teamDisable',{id:m.id})).members);secret.hidden=true;secret.value='';status.textContent='已停用';}
        catch(e){status.textContent=e.message;}
      }));
      else row.append(el('span','已停用','muted'));
      members.append(row);
    }
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled=true;
    try {
      const token=hex(crypto.getRandomValues(new Uint8Array(32)));
      const digest=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))));
      const result=await api.call('teamAdd',{...Object.fromEntries(new FormData(form)),digest});
      secret.value='PM2.'+config.url.split('/').at(-2)+'.'+token;
      secret.hidden=false;
      status.textContent='已创建。密钥仅在此显示一次，请私下发送给本人，切勿发到群里。';
      secret.focus();secret.select();draw(result.members);
      form.reset();
    } catch(err){status.textContent=err.message;}
    finally {submit.disabled=false;}
  };
  box.append(link,el('p','成员无需管理员 Token。编辑者可查看草稿并向通讯录成员发信，邮件由工作台代发，回复到登记邮箱。请先核实邮箱。','muted'),form,status,secret,members,audit,history);
  dialog('团队成员',box);
  api.call('teamList').then(r=>{
    draw(r.members);
    submit.disabled=!r.avatarPicker;
    if(!r.avatarPicker)status.textContent='请先更新 GAS 后再创建带头像的成员，已有成员可以继续登录。';
  }).catch(e=>{status.textContent=e.message;});
}

