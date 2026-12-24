import {button,dialog,el,field} from './ui.js';
import {pinButton} from './guide.js';
import {permitted} from './access.js';

const forTask=(ctx,t)=>ctx.snapshot.activity?.guide?.proposals?.filter(c=>c.task===t.Task_ID&&c.project===t.Project_ID);
export function proposalButton(ctx,t){
  const cards=forTask(ctx,t);
  const pending=cards?.filter(c=>c.state==='open').length;
  return button('待议与决策'+(pending?' · '+pending:''),()=>{
    if(!cards)return ctx.notify('请更新 GAS 后刷新页面');
    if(t._sync)return ctx.notify('请等待任务同步完成');
    show(ctx,t);
  });
}

function show(ctx,t){
  const body=el('div','','work-body');
  const shell=dialog('待议与决策 · '+t.Task_Name,body,'work-modal');
  const feedback=el('small','','work-feedback');
  feedback.setAttribute('role','status');
  const self=ctx.snapshot.activity.self;
  const drafts=new Map();
  function draw(){
    const current=ctx.current(),activity=current.snapshot.activity;
    const cards=forTask(current,t)||[];
    const list=el('div','','work-list');
    body.replaceChildren(el('small','讨论仅本项目编辑和管理员可见。拍板后，结论和决策依据会发布到任务动态。','muted'),feedback,list);
    function form(parent,op,label,card){
      const f=el('form','','work-card');
      const slot=op+'-'+(card?.id||'new');
      const draft=drafts.get(slot)||{};
      f.addEventListener('input',e=>{
        if(e.target.name){draft[e.target.name]=e.target.value;drafts.set(slot,draft)}
      });
      const submit=el('button',label,'primary');
      submit.type='submit';
      f.append(submit);parent.append(f);
      let previous,request;
      f.onsubmit=async event=>{
        event.preventDefault();
        if(body.inert)return;
        const p={Task_ID:t.Task_ID,Project_ID:t.Project_ID,op,...Object.fromEntries(new FormData(f))};
        if(card)Object.assign(p,{cardId:card.id,expected:card.version});
        if(op==='decide'&&!confirm('确认采用「'+p.choice+'」并发布决策动态？'+(p.follow?.trim()?'同时创建后续子任务。':'')))return;
        if(op==='cancel'&&!confirm('撤销此待议事项并保留讨论记录？'))return;
        const key=JSON.stringify(p);
        if(previous!==key){previous=key;request=crypto.randomUUID()}
        body.inert=true;feedback.textContent='保存中…';
        try{
          await current.activityCall('proposal',p,request);
          if(!shell.open)return;
          const saved=forTask(ctx.current(),t)?.some(c=>c.version===request);
          feedback.textContent=saved?label+'成功':'已提交，请刷新查看当前状态。';
          if(saved){drafts.delete(slot);draw()}else list.replaceChildren();
        }catch(e){feedback.textContent=e.message||'未收到回执，请重试'}
        finally{body.inert=false}
      };
      return (title,name,opts={})=>{
        const control=field(title,name,{...opts,value:draft[name]||''});
        submit.before(control.wrapper);
        return control.input;
      };
    }
    const add=el('details','','work-card');
    add.open=!cards.length||drafts.has('open-new');
    add.append(el('summary','＋ 发起待议事项'));list.append(add);
    const input=form(add,'open','发起议题');
    input('待议问题','question',{required:true,maxLength:500});
    input('备选方案 · 至少两项，每行一个','options',{type:'textarea',required:true,maxLength:3000});
    input('推荐方案及理由（可选）','reason',{type:'textarea',maxLength:1500});
    const people=activity.people.filter(p=>p.role!=='Viewer'&&(p.project==='*'||p.project===t.Project_ID||p.projects?.includes(t.Project_ID)));
    input('决策人','owner',{required:true,choices:[['','请选择'],[self,'我本人'],...people.map(p=>[p.id,p.name])]});
    input('期望决策日（可选）','due',{type:'date'});
    for(const c of [...cards].sort((a,b)=>Number(b.state==='open')-Number(a.state==='open'))){
      const article=el('article','','work-card'),header=el('header');
      const state={open:'待议',decided:'已决策',cancelled:'已撤销',inactive:'决策已失效',edited:'原动态已修改'}[c.state];
      header.append(el('span',state),el('strong',c.question));
      article.append(header,el('small','发起 '+c.author+' · 决策人 '+c.ownerName+(c.due?' · 期望 '+c.due:''),'muted'));
      list.append(article);
      const history=el('details');
      history.open=c.state==='open';
      history.append(el('summary','备选方案与讨论 · '+c.messages.length));
      c.options.forEach((s,i)=>history.append(el('p',(i+1)+'. '+s)));
      if(c.reason)history.append(el('p','推荐理由 · '+c.reason,'work-reply'));
      for(const m of c.messages)history.append(el('p',m.by+' · '+new Date(m.at).toLocaleString()+'\n'+m.text,'work-reply'));
      article.append(history);
      if(c.state!=='open'){
        if(c.fact)article.append(el('p','拍板时记录 · '+c.by+' · '+new Date(c.at).toLocaleString()+'\n'+c.fact,'work-reply'));
        const actions=el('div','','work-tabs');
        const u=current.model.updates.find(x=>x.Update_ID===c.update&&x.Task_ID===t.Task_ID);
        if(u){
          actions.append(button('查看决策动态 ↗',()=>{shell.close();current.openTask(t.Task_ID,false,true,{update:c.update},'')}));
          if(c.state==='decided'&&permitted(current.member,'conclusion'))pinButton(current,t,u,actions);
        }
        if(c.child&&current.model.taskById.has(c.child))actions.append(button('后续任务 ↗',()=>{shell.close();current.openTask(c.child)}));
        article.append(actions);
        continue;
      }
      const reply=el('details');reply.append(el('summary','追问或补充'));article.append(reply);
      form(reply,'comment','提交讨论',c)('讨论内容','message',{required:true,type:'textarea',maxLength:1500});
      if(self===c.owner){
        const decide=el('details');decide.open=drafts.has('decide-'+c.id);decide.append(el('summary','拍板并发布决策'));article.append(decide);
        const choose=form(decide,'decide','确认并发布',c);
        choose('最终方案','choice',{required:true,choices:[['','请明确选择'],...c.options.map(v=>[v,v])]});
        choose('决策依据（将发布）','explanation',{required:true,type:'textarea',maxLength:1500});
        const follow=choose('新建后续子任务（留空不创建）','follow',{maxLength:400});
        const dri=choose('行动负责人','dri'),due=choose('行动截止日','deadline',{type:'date'});
        follow.oninput=()=>{dri.required=!!follow.value.trim();dri.closest('label').hidden=due.closest('label').hidden=!dri.required};
        follow.oninput();
      }
      if(self==='admin'||self===c.owner||self===c.creator){
        const cancel=el('details');cancel.append(el('summary','撤销议题'));article.append(cancel);
        form(cancel,'cancel','确认撤销',c);
      }
    }
  }
  draw();
}
