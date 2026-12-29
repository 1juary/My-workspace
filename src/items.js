import {permitted} from './access.js';
import { pinyinKeys } from './driPinyin.js';
import { isArchived } from './schema.js';
// Human-readable fallback survives export, offline use and catalog renames.
export const token = r=>'〔'+r.Item_ID+'｜'+r.Item_Name+'〕';
const pattern=/〔(ITM-\d+)｜([^〔〕\r\n]+)〕/g;
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s_./()\-，,、;；·：:]+/g,'');
const aliases=r=>String(r.Alias_Names||'').split(/[/／,，、;；|\n]+/).map(x=>x.trim()).filter(Boolean);
const numbers=s=>s.match(/\d+/g)||[];
function rank(q,fields){
  const words=String(q).normalize('NFKC').split(/[\s,，、]+/).map(norm).filter(Boolean);
  if(!words.length)return 0;
  const values=fields.filter(Boolean).map(norm);
  let total=0;
  for(const w of words){
    let best=Infinity;
    for(const v of values){
      if(v===w)best=0;
      else if(v.startsWith(w))best=Math.min(best,1);
      else if(v.includes(w))best=Math.min(best,2);
      else if(w.length>=2&&numbers(w).every(n=>v.includes(n))){
        let end=-1,start=-1;
        for(const c of w){end=v.indexOf(c,end+1);if(end<0)break;if(start<0)start=end;}
        if(end>=0&&end-start<Math.max(14,w.length*4))best=Math.min(best,4);
      }
    }
    if(!Number.isFinite(best))return Infinity;
    total+=best;
  }
  return total;
}
export function searchItems(rows,q,project){
  const ranked=[];
  for(const r of rows){
    const names=aliases(r);
    const fields=[r.Item_ID,r.Part_Number,r.Item_Name,...names];
    const score=rank(q,fields);
    if(!Number.isFinite(score))continue;
    ranked.push({r,score:(r.Status==='Deprecated'?10000:0)+score*5+
      (project&&project===r.Project_Code?0:r.Project_Code==='Common'?1:2)});
  }
  return ranked.sort((a,b)=>a.score-b.score).map(x=>x.r);
}
export function searchDris(rows,q){
  return rows.filter(r=>!isArchived(r)&&String(r.Active).trim().toLowerCase()!=='false'&&String(r.DRI_Name||'').trim())
     .map(r=>{
      const direct=rank(q,[r.DRI_Name,r.Organization,r.Department_Role,r.DRI_ID]);
      const py=/[a-z]/i.test(q)?rank(q,[...pinyinKeys(r.DRI_Name),...pinyinKeys(r.Organization),...pinyinKeys(r.Department_Role)]):Infinity;
      return {r,score:Math.min(direct,py+5)};
    })
    .filter(x=>Number.isFinite(x.score)).sort((a,b)=>a.score-b.score).map(x=>x.r);
}
export function driTrigger(prefix){
  if(/https?:\/\/\S*$/i.test(prefix))return null;
  return prefix.match(/(?<![a-zA-Z0-9._%+@＠-])[@＠]([^@＠#＃\s〔〕，。；、：！？,;:!?]{0,65})$/u);
}
export function searchContacts(rows,q){
  return rows.map(r=>{
    const address=r.Shipping_Address||'';
    const fields=[r.Contact_ID,r.Contact_Name,r.Partner_Name,r.Role_Title,address,
      address.replace(/[省市区县镇街道号楼室]/g,''),r.Partner_Name+r.Contact_Name];
    const score=rank(q,fields);
    return {r,score:score*2+(/^true$/i.test(r.Is_Default)?0:1)};
  }).filter(x=>Number.isFinite(x.score)).sort((a,b)=>a.score-b.score).map(x=>x.r);
}


// Contact data stays in this authenticated tab. Only the reference goes into prose.
const contactPattern=/〔(CNT-\d+)(@[a-f0-9]{20})?｜([^〔〕\r\n]+)〕/g;
let directory=[],loading=null,expires=0,contactError='',filter='all';
function resetContacts(){
  directory=[];loading=null;expires=0;contactError='';filter='all';
}
async function contacts(s,force=false){
  if(!s?.api||s!==owner||s.config?.profile?.role==='Viewer')return;
  if(loading)return loading;
  if(!force&&Date.now()<expires)return;
  loading=s.api.call('contactCatalog').then(result=>{
    if(s!==owner)return;
    if(!Array.isArray(result.contacts))throw Error();
    directory=result.contacts;contactError='';expires=Date.now()+300000;
  }).catch(e=>{
    if(s!==owner)return;
    directory=[];expires=Date.now()+30000;
    contactError=e.code==='CONFIGURATION'?e.message:'联系人暂不可用，请刷新或检查 GAS 版本';
  }).finally(()=>{if(s===owner){loading=null;if(input)show(input,popup?.dataset.tab);}});
  return loading;
}
const personLabel=r=>[r.Partner_Name,r.Contact_Name].filter(Boolean).join(' · ').replace(/[〔〕\r\n|｜]/g,' ');
const recipientText=c=>[c.Contact_Name,c.Phone||'电话未填写',c.Shipping_Address||'地址未填写'].join('\n');
const cardKey=c=>c.Contact_ID+'@'+c.stamp;
export const hasShipping=u=>[u.Fact,u.Impact,u.Next_Step].some(x=>/〔CNT-\d+@[a-f0-9]{20}｜/.test(x||''));
export function contactText(value,cards={}){
  return String(value??'').replace(contactPattern,(_,id,stamp,label)=>{
    if(!stamp)return label;
    const c=cards[id+stamp];
    return c?personLabel(c)+' · '+(c.Phone||'电话未填写')+' · '+(c.Shipping_Address||'地址未填写'):'【收货人 · '+label+'】';
  });
}
export async function shippingCards(rows){
  const s=getSession?.();
  const keys=[...new Set(rows.flatMap(u=>[u.Fact,u.Impact,u.Next_Step].flatMap(v=>
    Array.from(String(v||'').matchAll(contactPattern),m=>m[2]?m[1]+m[2]:null).filter(Boolean))))];
  const cards={};
  for(let i=0;i<keys.length;i+=50){
    const result=await s.api.call('contactHistory',{keys:keys.slice(i,i+50)});
    if(s!==getSession())throw Error('账号已切换');
    Object.assign(cards,result.cards);
  }
  if(keys.some(k=>!cards[k]))throw Error('部分收货信息不可用，请取消勾选完整收货信息后重试');
  return cards;
}
async function contactDetails(el,id,stamp,label){
  close();
  const s=getSession(),menu=make('div','','item-menu contact-info');
  const state=make('small','正在核对联系人…');
  menu.append(make('strong',label),state);anchor(el,menu);
  const info=(c,caption)=>{
    const section=make('div','','shipping-info');
    section.append(make('small',caption),make('strong',c.Contact_Name+'　'+(c.Phone||'电话未填写')),
      make('div',c.Shipping_Address||'地址未填写'));
    const copy=action('复制收货信息',async()=>{
      try{await navigator.clipboard.writeText(recipientText(c));copy.textContent='已复制';}
      catch{copy.textContent='请手动复制';}
    });
    section.append(copy);return section;
  };
  try{
    const key=id+stamp;
    const [live,res]=await Promise.all([s.api.call('contactDetail',{id}).catch(()=>({})),stamp?s.api.call('contactHistory',{keys:[key]}):null]);
    if(s!==owner||popup!==menu)return;
    const latest=live.contact;
    const saved=res?.cards?.[key]||(stamp&&latest?.stamp===stamp.slice(1)?latest:null);
    state.textContent=[id,latest?.Role_Title].filter(Boolean).join(' · ');
    if(saved)menu.append(info(saved,'记录时的收货信息'));
    if(stamp&&!saved)menu.append(make('small','历史地址暂不可用或尚未同步'));
    if(!stamp&&latest)menu.append(info(latest,'当前联系方式'));
    if(!latest)menu.append(make('small','联系人已归档或当前账号无权查看'));
    if(stamp&&latest&&cardKey(latest)!==key){
      const changed=make('details','');
      changed.append(make('summary','资料已变更 · 查看最新信息'),info(latest,'当前联系方式'));menu.append(changed);
    }
  }catch{if(popup===menu)state.textContent='无法读取联系方式，请联网后重试';}
  if(popup!==menu||s!==owner)return;
  anchor(el,menu);
}
function contactChip(id,stamp,label,interactive){
  const c=make('span','','contact-chip'+(stamp?' shipping-chip':''));
  if(stamp)c.append(make('small','收货人'));
  c.append(label);
  if(interactive&&getSession&&permitted(getSession()?.config?.profile,'shipping')){
    c.tabIndex=0;c.setAttribute('role','button');
    if(stamp)c.append(make('small','查看地址 ↗'));
    c.onclick=e=>{e.stopPropagation();void contactDetails(c,id,stamp||'',label);};
    c.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();e.stopPropagation();c.click();}};
  }
  return c;
}

export function references(data,id){
  const key='〔'+id+'｜',found=new Map();
  const has=(row,fields)=>fields.some(k=>String(row[k]||'').includes(key)||String(row[k]||'').includes('〔'+id+'@'));
  for(const t of data.Task_Master)if(has(t,['Task_Name','Image_Description']))found.set(t.Task_ID,1);
  for(const u of data.Update_Log||[])if(u.Publish_Status!=='Archived'&&u.Task_ID&&has(u,['Fact','Impact','Next_Step','Image_Description']))
    found.set(u.Task_ID,(found.get(u.Task_ID)||0)+1);
  return found;
}
let owner,items=[],pending,at=0,error='',getSession,popup,input,choose,idx=0,options=[],legacy=new Map();
export function itemKeywords(text){
  if(typeof text!=='string'||!text.includes('〔ITM-'))return '';
  return Array.from(text.matchAll(pattern),m=>{
    const r=items.find(x=>x.Item_ID===m[1]);
    return r?[r.Item_Name,r.Part_Number,r.Alias_Names].filter(Boolean).join(' '):'';
  }).join(' ');
}
function accept(rows){
  items=rows;
  legacy=new Map();
  for(const r of rows)for(const v of [r.Part_Number,r.Item_Name]){
    if(!v||v.length<5||!/[0-9]/.test(v))continue;
    legacy.set(v,legacy.has(v)&&legacy.get(v)!==r?null:r);
  }
}
export function syncItems(s,force=false){
  if(s!==owner){close();resetContacts();owner=s;accept([]);pending=null;at=0;error='';}
  if(!s?.api||s.config?.profile?.role==='Viewer'||pending||(!force&&Date.now()-at<600000))return pending;
  at=Date.now();
  const key='item-catalog:'+s.key;
  const store=!s.config?.profile&&s.key?s.store:null;
  pending=(async()=>{
    if(!items.length&&store){
      const cached=await store.snapshot(key).catch(()=>null);
      if(owner===s&&cached?.value)accept(cached.value);
    }
    if(s!==owner)return;
    const result=await s.api.call('itemCatalog');
    if(s!==owner)return;
    if(!Array.isArray(result.items))throw Error();
    accept(result.items);error='';
    if(store)await store.saveSnapshot(key,items).catch(()=>{});
  })().catch(e=>{
    if(owner!==s)return;
    if(['UNAUTHORIZED','FORBIDDEN'].includes(e.code))accept([]);
    error=items.length?'当前使用缓存':e.code==='CONFIGURATION'?e.message:'物料库暂不可用，请检查连接和 GAS 部署';
    at=Date.now()-570000;
  }).finally(()=>{if(owner===s){pending=null;if(input)show(input,popup?.dataset.tab);}});
  return pending;
}
function make(tag,str,cls){
  const n=document.createElement(tag);n.textContent=str;if(cls)n.className=cls;return n;
}
function action(title,fn){
  const b=make('button',title);b.type='button';b.onclick=fn;return b;
}
function close(){
  popup?.remove();popup=input=choose=null;idx=0;options=[];
}
function anchor(el,menu){
  popup=menu;
  (el.closest('dialog')||document.body).append(menu);
  const r=el.getBoundingClientRect(),w=innerWidth,h=innerHeight;
  menu.style.left=Math.max(8,Math.min(w-menu.offsetWidth-10,r.left))+'px';
  const above=r.top>h-r.bottom;
  menu.style.maxHeight=Math.min(320,Math.max(130,above?r.top-12:h-r.bottom-12))+'px';
  menu.style.top=Math.max(6,Math.min(h-menu.offsetHeight-6,above?r.top-menu.offsetHeight-5:r.bottom+5))+'px';
}
const itemTypes=new Map([
  ['FG','成品 FG'],['SEMI','半成品/模组 SEMI'],
  ['RAW','散料/原材 RAW'],['DEV_KIT','开发板/治具 KIT']
]);
export function itemCardLines(r){
  if(!r)return [];
  const drawing=String(r.Part_Number||'').trim();
  const alias=String(r.Alias_Names||'').trim();
  const type=String(r.Item_Type||'').trim();
  // The existing catalog API returns Allocation's Drawing_Number as Part_Number.
  return [
    r.Item_ID && '料号：'+r.Item_ID+'　图号：'+(drawing||'—'),
    alias && '别名：'+alias,
    [itemTypes.get(type)||type,r.Unit,r.Project_Code && '项目：'+r.Project_Code].filter(Boolean).join(' · ')
  ].filter(Boolean);
}
function appendItemMetadata(node,item){
  for(const line of itemCardLines(item))node.append(make('small',line,'item-material-meta'));
}
function details(el,id,name,guess){
  close();
  const r=items.find(x=>x.Item_ID===id);
  const menu=make('div','','item-menu');
  menu.setAttribute('role','dialog');
  menu.append(make('strong',name));
  appendItemMetadata(menu,r||{Item_ID:id});
  if(guess)menu.append(make('small','历史文本匹配，未绑定'));
  if(!r)menu.append(make('small','保留记录时的名称，当前目录未找到此项'));
  if(r&&name!==r.Item_Name)menu.append(make('small','当前名称 · '+r.Item_Name));
  const copy=(label,value)=>action(label,async e=>{
    const b=e.currentTarget;
    try{await navigator.clipboard.writeText(value);b.textContent='已复制';}catch{b.textContent='请手动复制';}
  });
  menu.append(copy('复制名称',r?.Item_Name||name));
  if(r)menu.append(action('查看物料 ↗',async e=>{
    const b=e.currentTarget,s=getSession();
    b.disabled=true;b.textContent='正在定位…';
    const status=make('small','正在查询物料所在行…');
    b.after(status);
    try{
      const {url}=await s.api.call('itemLocation',{id});
      if(getSession()!==s||popup!==menu||!b.isConnected)return;
      if(!/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+\/edit#gid=\d+&range=A([1-9]\d*):J\1$/.test(url))throw Error();
      const tab=window.open(url,'_blank');
      if(tab){tab.opener=null;b.textContent='查看物料 ↗';status.remove();}
      else{
        const a=make('a','打开物料表 ↗');a.href=url;a.target='_blank';a.rel='noopener noreferrer';b.replaceWith(a);
        status.textContent='已定位，浏览器拦截了新窗口，请点击上方链接。';
      }
    }catch(err){
      b.textContent='重新定位';
      status.textContent=err.code==='NOT_FOUND'?'物料编号已变化，请刷新物料库。':
        err.code==='FORBIDDEN'?'当前账号无法查看该物料。':'未能获取物料地址，请重试。';
      setTimeout(()=>status.remove(),6000);
    }
    finally{b.disabled=false;}
  }));
  anchor(el,menu);
}

let openReference;
const refPattern=/〔(TASK|UPDATE):([a-zA-Z0-9_.-]+)〕/g;
export function referenceTrigger(prefix){
  return prefix.match(/(\[{2,3}|【{2,3})([^\[\]【】〔〕\n，。；]{0,65})$/);
}
export function referenceRows(data={},kind,query='',id=''){
  const projects=new Map((data.Project_Master||[]).filter(r=>!isArchived(r)).map(r=>[r.Project_ID,r]));
  const tasks=new Map((data.Task_Master||[]).filter(r=>!isArchived(r)&&projects.has(r.Project_ID)).map(r=>[r.Task_ID,r]));
  const target=id&&kind==='UPDATE'?data.Update_Log?.find(u=>u.Update_ID===id):null;
  const updates=(data.Update_Log||[]).filter(u=>(!id||u.Task_ID===(target?.Task_ID||id))&&u.Publish_Status==='Published'&&tasks.has(u.Task_ID)&&
    tasks.get(u.Task_ID).Project_ID===u.Project_ID).sort((a,b)=>String(b.Update_Date).localeCompare(String(a.Update_Date))||
    String(b.Created_At).localeCompare(String(a.Created_At)));
  const latest=new Map();
  for(const u of updates)if(!latest.has(u.Task_ID))latest.set(u.Task_ID,u);
  const dynamic=kind==='UPDATE', result=[];
  const words=query.trim().split(/\s+/).map(norm);
  for(const row of dynamic?updates:id?[tasks.get(id)].filter(Boolean):tasks.values()){
    const key=dynamic?row.Update_ID:row.Task_ID;
    if(!key||!/^[\w.-]+$/.test(key)||(id&&id!==key))continue;
    const task=tasks.get(row.Task_ID),p=projects.get(task.Project_ID),u=dynamic?row:latest.get(task.Task_ID);
    const project=p.Project_Code||p.Project_Name||task.Project_ID;
    const date=String(u?.Update_Date||'').slice(0,10);
    const title=String(task.Task_Name||task.Task_ID).replace(pattern,'$2');
    const info=[task.DRI,task.Status,date].filter(Boolean).join(' · ');
    const summary=String(u?.Fact||u?.Impact||u?.Next_Step||'').replace(pattern,'$2').replace(refPattern,'[引用]').replace(/\s+/g,' ').slice(0,95);
    if(query&&!words.every(w=>norm([project,p.Project_Name,title,info,key,dynamic?[row.Fact,row.Impact,row.Next_Step].join(' '):''].join(' ')).includes(w)))continue;
    result.push({key,task:task.Task_ID,update:dynamic?key:'',label:project+' · '+title+(dynamic?' · '+date+' 动态':''),info,summary});
    if(result.length===20||id)break;
  }
  return result;
}
export function referenceText(value,data){
  return String(value??'').replace(refPattern,(_,kind,id)=>referenceRows(data,kind,'',id)[0]?.label||'【引用不可用】');
}
function referenceChip(kind,id,interactive){
  const find=()=>referenceRows(getSession?.()?.snapshot?.data,kind,'',id)[0];
  const row=find();
  if(!row)return make('span','【引用不可用】','muted');
  const c=make('span','↗ '+row.label,'item-ref dri-ref');
  if(!interactive)return c;
  c.tabIndex=0;c.setAttribute('role','link');
  const hide=()=>{if(popup?.refOwner===c)close();};
  c.onfocus=c.onmouseenter=()=>{
    const r=find();if(!r||input)return;
    close();
    const menu=make('div','','item-menu');menu.refOwner=c;
    menu.style.pointerEvents='none';
    menu.append(make('strong',r.label),make('small',r.info),make('p',r.summary));
    anchor(c,menu);
  };
  c.onblur=c.onmouseleave=hide;
  c.onclick=e=>{e.stopPropagation();hide();const r=find();if(r)openReference?.(r.task,r.update);};
  c.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();c.click();}};
  return c;
}
// Keep editor offsets in the stored text so the native selection and IME stay in sync.
export function editorReferences(value){
  const ranges=[];
  const formats=[
    [pattern,'material'],[contactPattern,'contact'],[refPattern,'reference']
  ];
  for(const [format,kind] of formats){
    for(const match of value.matchAll(format)){
      ranges.push({start:match.index,end:match.index+match[0].length,kind});
    }
  }
  const names=(getSession?.()?.snapshot?.data?.DRI_Master||[])
    .map(r=>String(r.DRI_Name||'').trim()).filter(Boolean).sort((a,b)=>b.length-a.length);
  for(const match of value.matchAll(/@/g)){
    const start=match.index;
    if(/[a-z0-9._%+-]/i.test(value[start-1]||'')||/https?:\/\/\S*$/i.test(value.slice(0,start)))continue;
    const name=names.find(n=>value.startsWith(n,start+1)&&!/[a-z0-9_]/i.test(value[start+1+n.length]||''));
    if(name)ranges.push({start,end:start+1+name.length,kind:'person'});
  }
  ranges.sort((a,b)=>a.start-b.start||b.end-a.end);
  let end=0;
  return ranges.filter(range=>{
    if(range.start<end)return false;
    end=range.end;
    return true;
  });
}
export function paintItems(node,s){
  if(typeof s!=='string'||!['P','SPAN','DIV','H1','H2','H3','STRONG','BUTTON','LI','TD','TH','SMALL'].includes(node.tagName))return;
  const canGuess=node.tagName==='P'&&legacy.size&&s.length<20000;
  if(!s.includes('〔ITM-')&&!s.includes('〔CNT-')&&!s.includes('〔TASK:')&&!s.includes('〔UPDATE:')&&!canGuess&&!s.includes('@'))return;
  const frag=document.createDocumentFragment();
  function chip(id,name,guess=false){
    const r=items.find(x=>x.Item_ID===id);
    const c=make('span',name,'item-ref'+(guess?' inferred':'')+(r?.Status==='Deprecated'?' retired':''));
    c.title=(guess?'可能匹配 · ':'')+id+(r?.Status==='Deprecated'?' · 已弃用':'');
    if(getSession&&node.tagName!=='BUTTON'){
      c.tabIndex=0;c.setAttribute('role','button');
      c.onclick=e=>{e.stopPropagation();details(c,id,name,guess);};
      c.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();c.click();}};
    }
    frag.append(c);
  }
  function plain(t){
    let start=0;
    for(const m of t.matchAll(refPattern)){
      contactsText(t.slice(start,m.index));
      frag.append(referenceChip(m[1],m[2],node.tagName!=='BUTTON'));
      start=m.index+m[0].length;
    }
    contactsText(t.slice(start));
  }
  function contactsText(t){
    let offset=0;
    for(const m of t.matchAll(contactPattern)){
      legacyText(t.slice(offset,m.index));
      frag.append(contactChip(m[1],m[2],m[3],node.tagName!=='BUTTON'));
      offset=m.index+m[0].length;
    }
    legacyText(t.slice(offset));
  }
  function legacyText(t){
    if(!t.includes('@'))return addText(t);
    const names=(getSession?.()?.snapshot?.data?.DRI_Master||[]).map(r=>String(r.DRI_Name||'').trim()).filter(Boolean).sort((a,b)=>b.length-a.length);
    let pos=0;
    for(const m of t.matchAll(/@/g)){
      if(m.index<pos||/[a-z0-9._%+-]/i.test(t[m.index-1]||'')||/https?:\/\/\S*$/i.test(t.slice(0,m.index)))continue;
      const name=names.find(n=>t.startsWith(n,m.index+1)&&!/[a-z0-9_]/i.test(t[m.index+1+n.length]||''));
      if(!name)continue;
      addText(t.slice(pos,m.index));
      frag.append(make('span','@'+name,'item-ref dri-ref'));
      pos=m.index+name.length+1;
    }
    addText(t.slice(pos));
  }
  function addText(t){
    if(!canGuess){frag.append(t);return;}
    let pos=0;
    for(const match of t.matchAll(/https?:\/\/\S+|[A-Za-z0-9][A-Za-z0-9._-]{4,}/g)){
      const item=legacy.get(match[0]);
      if(!item)continue;
      frag.append(t.slice(pos,match.index));chip(item.Item_ID,match[0],true);pos=match.index+match[0].length;
    }
    frag.append(t.slice(pos));
  }
  let pos=0;
  for(const m of s.matchAll(pattern)){
    plain(s.slice(pos,m.index));chip(m[1],m[2]);pos=m.index+m[0].length;
  }
  plain(s.slice(pos));
  if(frag.childElementCount)node.replaceChildren(frag);
}
export function matchMaterial(value){
  const v=value.trim().toLowerCase();
  if(!v)return;
  const matches=items.filter(r=>r.Status==='Active'&&[r.Item_ID,r.Part_Number,r.Item_Name].some(s=>s&&s.toLowerCase()===v));
  if(matches.length===1)return matches[0];
}
const selector='textarea[data-material],input[name=Task_Name],textarea[name=Fact],textarea[name=Impact],textarea[name=Next_Step],textarea[name=Image_Description]';
const positions=new Map();
function highlight(){
  options.forEach((b,i)=>b.setAttribute('aria-selected',String(i===idx)));
  const active=options[idx];
  if(!active||!popup)return;
  const bounds=popup.getBoundingClientRect(),row=active.getBoundingClientRect();
  const top=popup.querySelector('.reference-tabs')?.getBoundingClientRect().bottom||bounds.top;
  if(row.bottom>bounds.bottom-7)popup.scrollTop+=row.bottom-bounds.bottom+7;
  else if(row.top<top)popup.scrollTop-=top-row.top+4;
}
function show(el,selected){
  if(!el?.matches?.(selector)||!el.isConnected||el.hidden)return;
  const same=input===el&&popup?.dataset.lookup===el.value.slice(0,el.selectionStart);
  if(same)positions.set(filter,{idx,scroll:popup.scrollTop,key:options[idx]?.dataset.key});
  else positions.clear();
  const previous=input===el&&popup?.dataset.tab;
  close();
  const end=el.selectionStart;
  const dri=driTrigger(el.value.slice(0,end));
  const ref=el.matches('textarea[data-material],textarea[name=Fact],textarea[name=Impact],textarea[name=Next_Step]')&&referenceTrigger(el.value.slice(0,end));
  const match=ref||dri||el.value.slice(0,end).match(/([#＃]{1,2})([^#＃\n〔〕，。；]{0,65})$/);
  if(!match||end!==el.selectionEnd||/https?:\/\/\S*$/i.test(el.value.slice(0,end)))return;
  const s=getSession();
  if(!s||(!ref&&!dri&&!s.config))return;
  if(!dri&&!ref)syncItems(s);
  input=el;
  const pid=el.form?.elements.Project_ID?.value;
  const menu=make('div','','item-menu');
  menu.dataset.lookup=el.value.slice(0,end);
  menu.onmousedown=e=>e.preventDefault();
  const status=make('small','');
  if(ref){
    const kind=ref[1].length===3?'UPDATE':'TASK';
    const rows=referenceRows(s.snapshot?.data,kind,ref[2]);
    status.textContent=(kind==='TASK'?'引用任务 · 再输入 [ 搜动态':'引用已发布动态')+(rows.length?'　↑↓ 选择　回车插入':' · 没有匹配项');
    menu.append(status);
    for(const r of rows){
      const b=action('',()=>insert('〔'+kind+':'+r.key+'〕'));
      b.className='item-option';
      b.append(make('strong',r.label),make('small',r.info));
      if(kind==='UPDATE')b.append(make('small',r.summary));
      menu.append(b);options.push(b);
    }
    anchor(el,menu);highlight();return;
  }
  if(dri){
    filter='dri';
    const rows=searchDris(s.snapshot?.data?.DRI_Master||[],dri[1]);
    status.textContent=rows.length?'负责人 · 姓名 / 拼音 / 首字母 · ↑↓ 选择　回车插入　仅引用，不发通知':'没有匹配的负责人';
    menu.append(status);
    for(const r of rows){
      const name=String(r.DRI_Name).trim();
      const b=action('',()=>insert('@'+name+' '));
      b.className='item-option';
      b.dataset.key=r.DRI_ID;
      b.append(make('strong','@'+name),make('small',[r.Organization,r.Department_Role,r.DRI_ID].filter(Boolean).join(' · ')));
      menu.append(b);options.push(b);
    }
    anchor(el,menu);highlight();return;
  }
  const project=s.snapshot?.data.Project_Master.find(p=>p.Project_ID===pid)?.Project_Code;
  const query=match[2],only=match[1].length===2;
  filter=selected||(only&&match[2]===''?'contacts':previous)||(only?'contacts':'all');
  if(selected||previous)menu.dataset.tab=filter;
  const allow=el.name!=='Task_Name'&&el.name!=='Image_Description';
  if(!allow)filter='items';
  else if(filter!=='items')void contacts(s);
  const results=filter==='contacts'?[]:searchItems(items,query,project);
  const people=allow&&filter!=='items'?searchContacts(directory,query):[];
  const tabs=make('div','','reference-tabs');
  for(const [id,label] of [['all','全部'],['items','物料'],['contacts','联系人']]){
    const tab=action(label,()=>show(el,id));tab.setAttribute('aria-pressed',String(filter===id));tabs.append(tab);
  }
  if(allow){
    tabs.append(make('small','← → 分类　↑ ↓ 选择　↵ 插入','reference-keys'));
    menu.append(tabs);
  }
  menu.append(status);
  status.textContent=results.length||people.length?
    [results.length?'物料 '+results.length:'',people.length?'联系人 '+people.length:'',people.length?'Shift+回车 插入收货卡':'↑↓ 选择　回车插入'].filter(Boolean).join(' · '):
    (loading&&allow||pending&&filter!=='contacts'?'正在查询…':filter==='contacts'?contactError||'没有匹配的联系人，请试试公司、姓名或街道':error||'没有匹配项');
  function insert(value){
    if(s!==getSession()||el.value.slice(match.index,end)!==match[0])return;
    if(el.maxLength>0&&el.value.length-match[0].length+value.length>el.maxLength){
      status.textContent='超出字段长度限制，请精简正文';return;
    }
    close();el.focus();el.setRangeText(value,match.index,end,'end');
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }
  choose=r=>{if(r)insert(token(r));};
  const addPerson=r=>{
    const line=make('div','','contact-choice');
    const name=personLabel(r);
    const b=action('',()=>insert('〔'+r.Contact_ID+'｜'+name+'〕'));b.className='item-option';
    b.append(make('strong',name),make('small',[r.Role_Title,r.Shipping_Address||'地址未填写',!r.hasPhone?'缺电话':''].filter(Boolean).join(' · ')));
    const ship=action('收货卡',async()=>{
      if(ship.hidden||!permitted(getSession()?.config?.profile,'shipping'))return;
      ship.disabled=true;ship.textContent='核对中…';
      try{
        const {contact:c}=await s.api.call('contactDetail',{id:r.Contact_ID});
        if(popup!==menu||getSession()!==s)return;
        if(!c?.Shipping_Address||!c.stamp)throw Error();
        if(confirm('请核对收货信息\n\n'+c.Partner_Name+'\n'+recipientText(c)+'\n\n保存动态时将保留这份收货资料。'))
          insert('〔'+cardKey(c)+'｜'+personLabel(c)+'〕');
      }catch{status.textContent='未获取到收货地址，请刷新目录后重试';}
      finally{ship.disabled=false;ship.textContent='收货卡';}
    });
    ship.hidden=!permitted(getSession()?.config?.profile,'shipping');ship.className='shipping-action';ship.disabled=!r.Shipping_Address;
    b.dataset.key=r.Contact_ID;
    b.ship=ship;line.append(b,ship);menu.append(line);options.push(b);
  };
  const addItem=r=>{
    const b=action('',()=>choose?.(r));b.className='item-option';
    b.dataset.key=r.Item_ID;
    b.append(make('strong',r.Item_Name));
    appendItemMetadata(b,r);
    if(r.Status==='Deprecated')b.prepend(make('em','已弃用 '));
    menu.append(b);options.push(b);
  };
  const first=query&&people.length&&(!results.length||rank(query,[people[0].Contact_Name,people[0].Partner_Name])===0)?0:query?3:5;
  results.slice(0,first).forEach(addItem);
  people.slice(0,4).forEach(addPerson);
  results.slice(first).forEach(addItem);
  people.slice(4).forEach(addPerson);
  if(contactError&&filter==='all'&&allow)menu.append(make('small',contactError));
  menu.append(action(allow?'刷新目录':'刷新物料',()=>{
    if(allow)void contacts(s,true);syncItems(s,true);status.textContent='正在刷新…';
  }));
  menu.dataset.pending=String(!options.length&&!!(loading||pending));
  anchor(el,menu);
  const saved=positions.get(filter);
  if(saved){
    const byKey=options.findIndex(o=>o.dataset.key===saved.key);
    idx=byKey>=0?byKey:Math.max(0,Math.min(saved.idx,options.length-1));
    menu.scrollTop=saved.scroll;
  }
  highlight();
}
export function installItems(session,navigate){
  openReference=navigate;
  getSession=session;
  document.addEventListener('focusin',e=>{
    if(e.target.matches(selector)&&!e.target.placeholder)e.target.placeholder='输入 @ 搜索负责人，# 搜索物料，## 搜索联系人'+(e.target.matches('textarea[data-material],textarea[name=Fact],textarea[name=Impact],textarea[name=Next_Step]')?'，[[ 任务，[[[ 动态':'');
  });
  document.addEventListener('input',e=>{if(!e.isComposing)show(e.target);});
  document.addEventListener('compositionend',e=>show(e.target));
  document.addEventListener('pointerdown',e=>{if(!popup?.contains(e.target))close();},true);
  document.addEventListener('scroll',e=>{if(popup&&!popup.contains(e.target)&&e.target!==input)close();},true);
  document.addEventListener('close',e=>{if(popup&&e.target.contains(popup))close();},true);
  document.addEventListener('keydown',e=>{
    if(!popup||e.isComposing||e.keyCode===229)return;
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();return;}
    if(!input)return;
    const horizontal=e.key==='ArrowLeft'||e.key==='ArrowRight';
    if(e.target===input&&horizontal&&popup.querySelector('.reference-tabs')&&!e.shiftKey&&!e.ctrlKey&&!e.altKey&&!e.metaKey){
      const tabs=['all','items','contacts'];
      e.preventDefault();e.stopImmediatePropagation();
      show(input,tabs[(tabs.indexOf(filter)+(e.key==='ArrowRight'?1:2))%3]);return;
    }
    if(e.target!==input||horizontal||['Tab','Home','End'].includes(e.key)){close();return;}
    const shippingAction=options[idx]?.ship;
    if(e.shiftKey&&e.key==='Enter'&&shippingAction&&!shippingAction.hidden&&!shippingAction.disabled){
      e.preventDefault();e.stopImmediatePropagation();shippingAction.click();return;
    }
    if(e.key==='Enter'&&popup.dataset.pending==='true'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();e.stopImmediatePropagation();return;}
    if(!options.length||!['ArrowDown','ArrowUp','Enter'].includes(e.key)||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey)return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.key==='Enter')options[idx].click();
    else{idx=(idx+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;highlight();}
  },true);
}

