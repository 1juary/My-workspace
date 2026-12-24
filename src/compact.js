import {el,button} from './ui.js';

function optionalText(f,field){
  const options=el('div','','compact-options');
  const panels=el('div','','compact-panels');
  const fold=(name,section,filled)=>{
    const toggle=button(name,()=>show(section.hidden),'compact-toggle');
    section.id='extra-'+crypto.randomUUID();
    toggle.setAttribute('aria-controls',section.id);
    function show(open){
      section.hidden=!open;
      toggle.setAttribute('aria-expanded',String(open));
    }
    function update(){
      toggle.textContent=name+(filled()?' · 已填':'');
    }
    show(!!filled());
    update();
    options.append(toggle);
    panels.append(section);
    section.addEventListener('input',update);
    section.addEventListener('change',update);
    section.addEventListener('invalid',()=>show(true),true);
    return {show,update};
  };
  const impact=fold('影响评估',field('Impact'),()=>f.Impact.value.trim());
  const next=fold('下一步',field('Next_Step'),()=>f.Next_Step.value.trim());
  f.Impact.placeholder='对交期、成本或质量的影响';
  f.Next_Step.placeholder='谁在什么时候完成什么？';
  return {options,panels,fold,impact,next};
}

export function compactHistory(form,shortcuts={}){
  form.classList.add('compact-update');
  const {Impact,Next_Step,Fact}=form.elements;
  const f={Impact,Next_Step,Fact};
  const field=name=>f[name].closest('label');
  const {options,panels,impact,next}=optionalText(f,field);
  form.addEventListener('input',e=>{
    if(e.target===f.Impact&&f.Impact.value)impact.show(true);
    if(e.target===f.Next_Step&&f.Next_Step.value)next.show(true);
  });
  if(shortcuts.image)options.append(button('图片',shortcuts.image,'compact-toggle'));
  if(shortcuts.attach)options.append(button('报告链接',shortcuts.attach,'compact-toggle'));
  field('Fact').after(options,panels);
}

export function compactUpdate(form){
  form.classList.add('compact-update');
  const f=Object.fromEntries([...form.elements].filter(x=>x.name).map(x=>[x.name,x]));
  const field=name=>f[name].closest('label');
  const rename=(name,label)=>{field(name).firstChild.textContent=label;};
  const grid=form.querySelector('.form-grid');
  // Project and task are already fixed by the surrounding drawer.
  form.querySelector('.form-intro').remove();
  grid.hidden=true;
  const meta=el('div','','compact-meta');
  rename('Update_Type','类型');
  rename('Update_Date','日期');
  rename('Publish_Status','范围');
  meta.append(field('Update_Type'),field('Update_Date'),field('Publish_Status'));
  const fact=field('Fact');
  f.Fact.placeholder='记录已确认的进展、问题或结论…';
  const {options,panels,fold,impact,next}=optionalText(f,field);
  const zone=form.querySelector('.drop-zone');
  const image=fold('图片',zone,()=>zone.querySelector('.image-button'));
  new MutationObserver(()=>{image.update();if(zone.querySelector('.image-button'))image.show(true);})
    .observe(zone,{childList:true,subtree:true});
  const accept=form.acceptImage;
  form.acceptImage=file=>{image.show(true);return accept(file);};
  form.addEventListener('paste',e=>{
    if(e.clipboardData?.files.length) image.show(true);
  });
  const report=form.querySelector(':scope > .optional-fields');
  report.open=true;
  report.querySelector('summary').remove();
  fold('报告链接',report,()=>f.Link.value||f.Parent_Folder_URL.value||f.Resource_Name.value);
  const status=el('div','','compact-status');
  rename('Status_After_Update','任务状态');
  rename('Progress_After_Update','进度 %');
  status.append(field('Status_After_Update'),field('Progress_After_Update'));
  const watch=field('Boss_Attention');
  rename('Boss_Attention','BOSS 关注');
  const actions=form.querySelector('.dialog-actions');
  const error=actions.previousElementSibling;
  const members=form.querySelector('.pm-picker');
  const note=form.querySelector('.personal-note');
  const guide=form.querySelector('.progress-guide');
  const secondary=el('div','','compact-secondary');
  secondary.append(watch,guide);
  const save=actions.querySelector('[type=submit]');
  function describe(){
    save.textContent=f.Publish_Status.value==='Published'?'发布动态':'保存内部记录';
  }
  f.Publish_Status.addEventListener('change',describe);
  describe();
  form.addEventListener('input',e=>{
    if(e.target===f.Impact && f.Impact.value)impact.show(true);
    if(e.target===f.Next_Step && f.Next_Step.value)next.show(true);
  });
  f.Update_Type.addEventListener('change',()=>{
    if(['Risk','Blocker'].includes(f.Update_Type.value))impact.show(true);
  });
  form.append(meta,fact,options,panels,status,secondary,...(members?[members]:[]),note,error,actions);
  form.addEventListener('invalid',e=>{
    if(e.target.closest('.drop-zone'))image.show(true);
  },true);
}
