import {button,dialog,el,field,safeLink} from './ui.js';
import {isClosed,isOverdue,STATUS_LABEL} from './model.js';

const fields={background:'项目背景',goal:'目标',constraints:'设计约束',baseline:'硬件基线',source:'来源'};
const common={standard:'通用规范',source:'来源'};
export function projectFacts(model,id,guide={}){
  const project=model.projects.find(p=>p.Project_ID===id);
  if(!project)return null;
  const tasks=model.tasks.filter(t=>t.Project_ID===id);
  const pins=new Map((guide.pins||[]).map(p=>[p.task,p.value]));
  const updates=model.updates.filter(u=>u.Project_ID===id&&u.Publish_Status==='Published');
  const decisions=tasks.map(t=>{
    const entries=updates.filter(u=>u.Task_ID===t.Task_ID&&u.Update_Type==='Decision');
    const current=entries.find(u=>u.Update_ID===pins.get(t.Task_ID));
    return {t,current,others:entries.filter(u=>u!==current)};
  }).filter(d=>d.current||d.others.length);
  const docs=model.related('Project',id).filter(r=>r.Scope==='Global'||r.Owner_Project_ID===id);
  const contacts=[...new Set([project.Project_Owner,...tasks.map(t=>t.DRI)].filter(Boolean))];
  return {project,contacts,docs,decisions,
    milestones:tasks.filter(t=>t.Task_Type==='Milestone'),
    risks:tasks.filter(t=>!isClosed(t)&&(t.Task_Type==='Risk'||t.Status==='Blocked'||isOverdue(t)))};
}

export function dossierButton(ctx){
  return button('项目档案',()=>{
    const projects=ctx.model.projects;
    if(!projects.length)return ctx.notify('暂无可见项目');
    const body=el('div','','work-body');
    const shell=dialog('项目档案',body,'work-modal');
    const picker=field('项目','project',{choices:projects.map(p=>[p.Project_ID,[p.Project_Code,p.Project_Name].filter(Boolean).join(' · ')||p.Project_ID]),value:projects[0].Project_ID});
    const list=el('div','','work-list');
    body.append(picker.wrapper,list);
    picker.input.onchange=draw;
    function draw(){
      const live=ctx.current(),id=picker.input.value,guide=live.snapshot.activity?.guide;
      const facts=projectFacts(live.model,id,guide);
      list.replaceChildren();
      if(!facts)return shell.close();
      const {project,contacts,docs,decisions,milestones,risks}=facts;
      function section(title){
        const card=el('section','','panel');
        card.style.cssText='padding:14px;overflow-wrap:anywhere;white-space:pre-wrap';
        card.append(el('strong',title));
        list.append(card);
        return card;
      }
      function line(parent,name,value){
        const item=el('div');
        item.style.marginTop='7px';
        item.append(el('span',name+'　','muted'),typeof value==='string'?document.createTextNode(value):value);
        parent.append(item);
      }
      function jump(t){
        return button(t.Task_Name,()=>{shell.close();live.openTask(t.Task_ID);});
      }
      const spec=section('规范');
      if(!guide?.dossiers)line(spec,'手工档案','需更新 GAS 并刷新后查看，以下为已有项目记录。');
      else for(const global of [true,false]){
        const labels=global?common:fields;
        const row=guide.dossiers.find(r=>r.project===(global?'':id));
        const title=global?'通用规范 · 所有项目可见':'项目补充 · 本项目可见';
        const block=el('div');
        block.style.cssText='margin-top:12px;border-top:1px solid #dde5ee;padding-top:10px';
        block.append(el('b',title));
        spec.append(block);
        if(row){
          for(const [key,name] of Object.entries(labels))if(row.data[key])line(block,name,row.data[key]);
          line(block,row.actor,new Date(row.at).toLocaleString());
        }else line(block,'状态','尚未维护');
        if(!live.member&&!live.readOnly&&live.mode==='gas'){
          block.append(button('编辑'+title.split(' · ')[0],()=>{
            const form=el('div','','work-body');
            const editor=dialog(title,form,'work-modal');
            const inputs=Object.entries(labels).map(([key,name])=>field(name,key,{type:'textarea',value:row?.data[key]||'',maxLength:800}));
            const msg=el('p','','muted');
            let last='',requestId;
            const save=button('保存',async()=>{
              const payload={global,Project_ID:global?'':id,expected:row?.version||''};
              for(const {input} of inputs)payload[input.name]=input.value.trim();
              const signature=JSON.stringify(payload);
              if(last!==signature){last=signature;requestId=crypto.randomUUID();}
              save.disabled=true;
              msg.textContent='正在保存…';
              try{
                await live.activityCall('saveDossier',payload,requestId);
                editor.close();
                if(shell.open)draw();
              }catch(e){msg.textContent=e.message;save.disabled=false;}
            },'primary');
            form.append(...inputs.map(i=>i.wrapper),msg,save);
          }));
          if(row?.history?.length){
            const log=el('details');
            log.append(el('summary','查看前 '+row.history.length+' 个版本'));
            for(const prior of row.history){
              log.append(el('hr'),el('b',prior.actor+' · '+new Date(prior.at).toLocaleString()));
              for(const [key,name] of Object.entries(labels))line(log,name,prior.data[key]||'—');
            }
            block.append(log);
          }
        }
      }
      const status=section('现状');
      line(status,'项目主表',[project.Project_Phase,project.Project_Status,project.Target_Date].filter(Boolean).join(' · ')||'暂无阶段信息');
      line(status,'负责人及任务联系人',contacts.join('、')||'暂无');
      for(const [name,rows] of [['里程碑',milestones],['风险与阻塞（含逾期）',risks]]){
        line(status,name,String(rows.length));
        for(const t of rows)line(status,[t.Due_Date,STATUS_LABEL[t.Status]].filter(Boolean).join(' · '),jump(t));
      }
      line(status,'有效决策',String(decisions.filter(d=>d.current).length));
      for(const {t,current,others} of decisions){
        line(status,current?'已设为有效':'未指定有效结论',jump(t));
        if(current)line(status,current.Update_Date||'',current.Fact||'—');
        if(others.length){
          const details=el('details');
          details.append(el('summary','其他已发布决策 '+others.length+' 条 · 不作为有效结论'));
          for(const u of others)line(details,u.Update_Date||'',u.Fact||'—');
          status.append(details);
        }
      }
      const sources=section('资料 · 项目关联资源');
      if(!docs.length)line(sources,'状态','暂无项目级资料');
      for(const r of docs){
        const link=safeLink(r.Link,r.Resource_Name);
        line(sources,link.tagName==='A'?(r.relation||'资料'):'链接不可用',link);
        if(r.Parent_Folder_URL)line(sources,'目录',safeLink(r.Parent_Folder_URL,'打开所在目录'));
      }
      sources.append(el('small','链接访问权限和有效期以来源网站为准。','muted'));
    }
    draw();
  },'pm-filter');
}
