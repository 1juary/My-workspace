// Human-readable fallback survives export, offline use and catalog renames.
export const token = r=>'〔'+r.Item_ID+'｜'+r.Item_Name+'〕';
const pattern=/〔(ITM-\d+)｜([^〔〕\r\n]+)〕/g;
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s_./()\-]+/g,'');
export function searchItems(rows,q,project){
  const words=q.trim().split(/\s+/).map(norm);
  const ranked=[];
  for(const r of rows){
    const fields=[r.Item_ID,r.Part_Number,r.Item_Name,r.Alias_Names].map(norm);
    if(!words.every(w=>fields.some(v=>v.includes(w))))continue;
    const score=(r.Status==='Deprecated'?100:0)+(norm(q)&&fields.includes(norm(q))?-20:0)
      +(project&&project===r.Project_Code?0:r.Project_Code==='Common'?2:4)
      +(fields.some(v=>v.startsWith(words[0]))?0:1);
    ranked.push({r,score});
  }
  return ranked.sort((a,b)=>a.score-b.score).map(x=>x.r);
}
export function references(data,id){
  const key='〔'+id+'｜',found=new Map();
  const has=(row,fields)=>fields.some(k=>String(row[k]||'').includes(key));
  for(const t of data.Task_Master)if(has(t,['Task_Name','Image_Description']))found.set(t.Task_ID,1);
  for(const u of data.Update_Log||[])if(u.Publish_Status!=='Archived'&&u.Task_ID&&has(u,['Fact','Impact','Next_Step','Image_Description']))
    found.set(u.Task_ID,(found.get(u.Task_ID)||0)+1);
  return found;
}
let owner,items=[],pending,at=0,error='',getSession,openTask,popup,input,choose,idx=0,options=[],legacy=new Map();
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
  if(s!==owner){close();owner=s;accept([]);pending=null;at=0;error='';}
  if(!s?.api||pending||(!force&&Date.now()-at<600000))return pending;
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
  }).finally(()=>{if(owner===s){pending=null;if(input)show(input);}});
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
function details(el,id,name,guess){
  close();
  const r=items.find(x=>x.Item_ID===id);
  const menu=make('div','','item-menu');
  menu.setAttribute('role','dialog');
  menu.append(make('strong',name),make('small',[id,r?.Part_Number,r?.Project_Code,r?.Item_Type,r?.Unit,r?.Status==='Deprecated'?'已弃用':r?.Status==='Active'?'正常':''].filter(Boolean).join(' · ')));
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
  const data=getSession()?.snapshot?.data;
  if(data){
    const hits=references(data,id);
    const rows=data.Task_Master.filter(t=>hits.has(t.Task_ID)&&String(t.Is_Archived).toLowerCase()!=='true');
    menu.append(make('small','关联任务 · '+rows.length));
    for(const t of rows)menu.append(action(t.Task_Name.replace(pattern,'$2'),()=>{close();openTask(t.Task_ID);}));
  }
  anchor(el,menu);
}

export function paintItems(node,s){
  if(typeof s!=='string'||!['P','SPAN','DIV','H1','H2','H3','STRONG','BUTTON','LI','TD','SMALL'].includes(node.tagName))return;
  const canGuess=node.tagName==='P'&&legacy.size&&s.length<20000;
  if(!s.includes('〔ITM-')&&!canGuess)return;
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
function highlight(){
  options.forEach((b,i)=>b.setAttribute('aria-selected',String(i===idx)));
  options[idx]?.scrollIntoView({block:'nearest'});
}
function show(el){
  if(!el?.matches?.(selector)||!el.isConnected||el.hidden)return;
  close();
  const end=el.selectionStart;
  const match=el.value.slice(0,end).match(/[#＃]([^#＃\n〔〕，。；]{0,65})$/);
  if(!match||end!==el.selectionEnd||/https?:\/\/\S*$/i.test(el.value.slice(0,end)))return;
  const s=getSession();
  if(!s?.config)return;
  syncItems(s);
  input=el;
  const pid=el.form?.elements.Project_ID?.value;
  const project=s.snapshot?.data.Project_Master.find(p=>p.Project_ID===pid)?.Project_Code;
  const menu=make('div','','item-menu');
  menu.onmousedown=e=>e.preventDefault();
  const results=searchItems(items,match[1],project);
  menu.append(make('small',error||(pending&&!items.length?'正在读取物料…':results.length?'物料 · '+results.length+'　↑↓ 选择　回车插入':'未找到物料，请试试料号或别名')));
  choose=r=>{
    if(!r||s!==getSession()||el.value.slice(match.index,end)!==match[0])return;
    const value=token(r);
    if(el.maxLength>0&&el.value.length-match[0].length+value.length>el.maxLength){
      menu.firstChild.textContent='超出字段长度限制，请精简正文';return;
    }
    close();el.focus();el.setRangeText(value,match.index,end,'end');
    el.dispatchEvent(new Event('input',{bubbles:true}));
  };
  for(const r of results){
    const b=action('',()=>choose?.(r));b.className='item-option';
    b.append(make('strong',r.Item_Name),make('small',[r.Item_ID,r.Part_Number,r.Project_Code].filter(Boolean).join(' · ')));
    if(r.Status==='Deprecated')b.prepend(make('em','已弃用 '));
    menu.append(b);options.push(b);
  }
  const retry=action('刷新物料',()=>{syncItems(s,true);menu.firstChild.textContent='正在刷新…';});
  menu.append(retry);
  anchor(el,menu);highlight();
}
export function installItems(session,open){
  getSession=session;openTask=open;
  document.addEventListener('focusin',e=>{
    if(e.target.matches(selector)&&!e.target.placeholder)e.target.placeholder='输入 # 搜索物料名称、料号或别名';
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
    if(e.target!==input||['Tab','ArrowLeft','ArrowRight','Home','End'].includes(e.key)){close();return;}
    if(!options.length||!['ArrowDown','ArrowUp','Enter'].includes(e.key)||e.shiftKey||e.ctrlKey||e.metaKey)return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.key==='Enter')options[idx].click();
    else{idx=(idx+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;highlight();}
  },true);
}

