import {el,button} from './ui.js';

export function draftKey(connection,user,project,task='',update=''){
  return JSON.stringify(['pm.draft.v1',connection,user,project,task,update]);
}

const textNames=['Fact','Impact','Next_Step'];
const time=ms=>new Date(ms).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});

// Each binding owns its revision. Never apply a late read to a newly selected task.
export function personalNote(form,ctx,image,editing){
  const f=form.elements;
  const row=el('div','','personal-note');
  const msg=el('small');
  msg.setAttribute('role','status');
  const user=ctx.snapshot.activity?.self||ctx.member?.id||'admin';
  const fields=image?[...textNames,'Image_Description']:textNames;
  const initial=fields.map(k=>editing?.[k]||'');
  let current,applying=false;
  const restore=button('恢复草稿',()=>apply(current));
  const discard=button('丢弃草稿',()=>remove(current));
  row.append(msg,restore,discard);
  (form.querySelector('.form-grid')||form.querySelector('.update-meta')).after(row);
  function show(state,message,canRestore=false,canRemove=false){
    if(current!==state)return;
    msg.textContent=message;
    restore.hidden=!canRestore;
    discard.hidden=!canRemove;
  }
  function content(){
    return {values:fields.map(k=>f[k].value),photos:image?.draftPhotos()||[]};
  }
  function changed(value){
    return value.photos.length>0||value.values.some((v,i)=>v!==initial[i]);
  }
  function fill(value){
    applying=true;
    try{
      if(image)image.restorePhotos(value.photos);
      fields.forEach((key,i)=>{
        f[key].value=value.values[i]||'';
        f[key].dispatchEvent(new Event('input',{bubbles:true}));
      });
      if(value.photos.length)form.querySelector('.drop-zone')?.dispatchEvent(new Event('change',{bubbles:true}));
    }finally{applying=false}
  }
  function bind(){
    const project=editing?.Project_ID||f.Project_ID?.value||'';
    const task=editing?.Task_ID||f.Task_ID?.value||'';
    const revision=editing?ctx.snapshot.updateRevisions?.[editing.Update_ID]:ctx.snapshot.taskRevisions?.[task];
    const state={project,task,revision,version:'',loaded:null,dirty:false};
    const prev=current;
    if(prev&&prev.project===project&&prev.task===task)return;
    current=state;
    if(prev?.project)fill({values:initial,photos:[]});
    if(!project){show(state,'选择项目后自动保存正文与图片到本机。');return;}
    show(state,'正在检查个人草稿…');
    state.ready=Promise.resolve(ctx.draftReady).then(async ([connection,store])=>{
      if(!store||!connection)throw Error();
      state.store=store;
      state.connection=connection;
      state.id=draftKey(connection,user,project,task,editing?.Update_ID);
      let saved=await store.snapshot(state.id);
      // One-time import of the previous tab-only text note for the same owner.
      if(!saved&&!editing){
        const key=JSON.stringify(['pm.note',connection,ctx.snapshot.activity?.self,project,task]);
        let legacy;
        try{legacy=JSON.parse(sessionStorage.getItem(key));}catch{}
        if(Array.isArray(legacy)&&legacy.length===3&&legacy.every(v=>typeof v==='string')){
          saved={values:[...legacy,''],photos:[],version:crypto.randomUUID(),at:Date.now()};
          await store.writeDraft(state,saved);
          try{sessionStorage.removeItem(key);}catch{}
        }
      }
      if(saved){
        state.version=saved.version;
        state.loaded=saved;
        const warning=saved.revision!==revision?' · 原记录已变化，请核对':'';
        show(state,'本机草稿 '+time(saved.at)+' · '+saved.photos.length+' 张图片'+warning+'。恢复或丢弃后继续自动保存。',true,true);
      }else if(!state.dirty)show(state,editing?'正文自动保存至本机。':'正文与已处理图片自动保存至本机。');
    }).catch(()=>{
      state.store=null;
      show(state,'无法访问本机草稿，请先复制正文。');
    });
    if(!prev?.project&&changed(content()))schedule();
  }
  function schedule(){
    const state=current;
    if(applying||!state?.project)return;
    state.dirty=true;
    state.next=content();
    if(state.writing)return;
    state.writing=state.ready.then(async()=>{
      while(state.next&&state.store&&!state.loaded){
        const value=state.next;
        state.next=null;
        const next=changed(value)?{...value,revision:state.revision,version:crypto.randomUUID(),at:Date.now()}:null;
        if(!next&&!state.version)continue;
        await state.store.writeDraft(state,next);
        state.version=next?.version||'';
        show(state,next?'已自动保存至本机 · '+time(next.at):'已清空本机草稿',false,!!next);
      }
    }).catch(err=>{
      show(state,err.name==='QuotaExceededError'?'本机空间不足，草稿未保存，请先复制正文。':'草稿保存失败，请复制正文并重新打开核对。');
    }).finally(()=>{state.writing=null});
  }
  function apply(state){
    if(!state.loaded)return;
    if(changed(content())&&!confirm('恢复将替换当前正文和图片，继续吗？'))return;
    try{fill(state.loaded)}catch(err){show(state,err.message,true,true);return}
    state.loaded=null;state.next=null;
    show(state,'已恢复，请核对原记录、发布范围、进度和提醒对象。',false,true);
  }
  async function remove(state){
    if(!confirm('删除这份本机草稿？当前表单文字和图片将保留。'))return;
    try{
      await state.writing;
      await state.store.writeDraft(state,null);
      state.version='';state.loaded=null;
      show(state,'草稿已丢弃，再次编辑将重新保存。');
      if(state.next&&state===current)schedule();
    }catch{show(state,'草稿已变化或无法清除，请重新打开核对。')}
  }
  if(image){
    const lockSelection=()=>{
      for(const control of [f.Project_ID,f.Task_ID])if(control)control.inert=image.processing();
    };
    image.zone.addEventListener('processing',lockSelection);
    image.zone.addEventListener('change',lockSelection);
    lockSelection();
  }
  form.addEventListener('input',e=>{if(fields.includes(e.target.name))schedule()});
  form.addEventListener('change',e=>{
    if(['Project_ID','Task_ID'].includes(e.target.name))bind();
    if(e.target===image?.zone)schedule();
  });
  form.draftTicket=async()=>{
    const state=current;
    await state.ready;
    await state.writing;
    if(state.loaded||!state.version)return;
    return {connection:state.connection,id:state.id,version:state.version};
  };
  bind();
}
