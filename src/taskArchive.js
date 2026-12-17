import {archivePdf} from './archivePdf.js';
import {STATUS_LABEL,percent,today,yes} from './model.js';
import {button,el} from './ui.js';

const ink='292925',grey='69665f',blue='30547b',sage='356753',red='994634';
const types={Progress:'进展',Risk:'风险',Blocker:'阻塞',Decision:'决策',Milestone:'里程碑',General:'一般',Action:'行动项',Deliverable:'交付物'};
const join=items=>items.filter(Boolean).join('   ·   ');
const compare=(a,b)=>String(a||'').localeCompare(String(b||''));
function safeUrl(value){
  try{
    const u=new URL(value);
    if(['https:','http:'].includes(u.protocol)&&!u.username&&!u.password)return u.href;
  }catch{}
  return '';
}

export function archiveData(ctx,task){
  const {model}=ctx;
  const items=model.updates.filter(u=>u.Task_ID===task.Task_ID && u.Project_ID===task.Project_ID &&
    (u.Publish_Status==='Published'||(!ctx.readOnly&&u.Publish_Status==='Draft')))
    .sort((a,b)=>compare(a.Update_Date,b.Update_Date)||compare(a.Created_At,b.Created_At)||compare(a.Update_ID,b.Update_ID));
  const guide=ctx.snapshot?.activity?.guide;
  const pin=guide?.pins.find(p=>p.task===task.Task_ID)?.value;
  const project=model.projectById.get(task.Project_ID);
  return {task,items,project,decision:items.find(u=>u.Update_ID===pin),
    dates:ctx.readOnly?[]:guide?.plans?.find(p=>p.task===task.Task_ID)?.dates||[],
    internal:items.some(u=>u.Publish_Status==='Draft')};
}

async function original(ctx,row){
  const url=row.Image_URL;
  if(/^https:\/\/drive\.google\.com\/file\/d\//.test(url)){
    if(!ctx.fetchDrawerImage)throw Error('需连接工作台读取原图');
    return ctx.fetchDrawerImage(row.Update_ID?'Update':'Task',row.Update_ID||row.Task_ID,url,true);
  }
  if(!safeUrl(url)&&!/^data:image\/(jpeg|png|webp|gif|bmp);base64,/i.test(url))throw Error('图片格式不可用');
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(25000)});
  if(!response.ok)throw Error('原图读取失败');
  return response.blob();
}

export async function buildTaskPdf(ctx,task,progress=()=>{}){
  const {items,project,decision,dates,internal}=archiveData(ctx,task);
  const pdf=archivePdf();
  const images=new Map(),failed=[];
  const all=[task,...items];
  const sources=new Set(all.map(row=>row.Image_URL).filter(Boolean));
  const hidden=new Set([...sources].map(safeUrl).filter(Boolean));
  const day=today();
  let p,y,section='';
  const left=45,right=550;
  const text=(s,x,top,size,color=ink,url)=>pdf.text(p,String(s),x,top,size,color,url);
  const box=(x,top,w,h,color)=>pdf.box(p,x,top,w,h,color);
  function page(){
    p=pdf.page();y=74;
    box(left,30,12,12,'e6ba27');
    text('PM WORKBENCH    /    任务履历',65,40,10);
    text(internal?'含团队内部记录':'项目记录',466,40,9,internal?red:grey);
    box(left,53,505,.7,'cecac0');
    if(section){text(section+'   /   续',left,y,9,grey);y+=22;}
  }
  function room(height){if(y+height>783)page();}
  function paragraph(value,{x=left,size=10.8,color=ink,url='',gap=6}={}){
    if(!value)return;
    const step=size*1.62;
    let line=[],w=0;
    function flush(){
      room(step);
      let at=x;
      for(const segment of line){
        const end=text(segment.s,at,y,size,segment.link?blue:color,segment.link);
        if(segment.link)box(at,y+2,end-at,.5,'8da5ba');
        at=end;
      }
      y+=step;line=[];w=0;
    }
    function add(str,link=''){
      for(const c of str){
        if(c==='\n'){flush();continue;}
        const cw=pdf.width(c,size);
        if(w && w+cw>right-x)flush();
        if(!line.length||line.at(-1).link!==link)line.push({s:'',link});
        line.at(-1).s+=c;
        w+=cw;
      }
    }
    const s=String(value).replace(/\r\n?/g,'\n').replace(/\t/g,'    ');
    if(url)add(s,url);
    else{
      let pos=0;
      for(const m of s.matchAll(/https?:\/\/[^\s<>"，。；、！？【】（）]+/gi)){
        const raw=m[0].replace(/[.,;:!?)\]]+$/,'');
        add(s.slice(pos,m.index));
        const target=safeUrl(raw);
        if(target&&hidden.has(target))add('〔见内嵌图片〕');
        else add(raw,target);
        pos=m.index+raw.length;
      }
      add(s.slice(pos));
    }
    if(line.length)flush();
    y+=gap;
  }
  function part(label,value,color=grey){
    if(!value)return;
    room(36);text(label,left,y,9.5,color);
    paragraph(value,{x:111,gap:7});
  }
  function heading(name){
    section='';
    room(64);section=name;
    box(left,y-13,505,23,'f1efe9');box(left,y-13,3,23,'597795');
    text(name,left+10,y+2,11,blue);y+=30;
  }
  async function attachments(row){
    const kind=row.Update_ID?'Update':'Task';
    const files=ctx.model.related(kind,row.Update_ID||row.Task_ID);
    for(const r of files){
      for(const [name,link] of [[r.Resource_Name||'关联资料',r.Link],['所在目录',r.Parent_Folder_URL]]){
        const target=safeUrl(link);
        if(!target||hidden.has(target))continue;
        room(38);
        paragraph(name,{x:61,size:10,color:blue,url:target,gap:0});
        paragraph(link,{x:61,size:8.5,url:target,gap:6});
      }
    }
    if(row.Image_URL){
      if(!images.has(row.Image_URL)){
        progress('读取原图 '+(images.size+1)+' / '+sources.size);
        try{
          const img=await pdf.picture(await original(ctx,row));
          images.set(row.Image_URL,img);
        }catch(error){
          if(error.message.includes('更新 GAS'))throw error;
          images.set(row.Image_URL,null);
        }
      }
      const img=images.get(row.Image_URL);
      if(!img){
        failed.push(row.Update_Date||'任务');
        paragraph('图片未能嵌入，请核对原图访问权限或文件大小。',{color:red});
      }else{
        const scale=Math.min(1,481/img.w,580/img.h);
        const w=img.w*scale,h=img.h*scale;
        room(h+40);
        box(left,y-6,505,h+12,'f5f4ef');
        pdf.draw(p,img,left+(505-w)/2,y,w,h);
        y+=h+23;
      }
    }
    part('图片说明',row.Image_Description);
  }
  page();
  paragraph(join([project?.Project_Code,project?.Project_Name,task.Category,types[task.Task_Type]||task.Task_Type]),{color:grey,size:10});
  paragraph(task.Task_Name,{size:19,gap:5});
  paragraph(join([STATUS_LABEL[task.Status]||task.Status,'进度 '+percent(task.Progress)+'%',task.DRI&&'负责人 '+task.DRI,
    task.Due_Date&&'截止 '+task.Due_Date,yes(task.Boss_Attention)&&'重点跟踪']),{color:sage,size:11});
  paragraph(join([task.Task_ID,task.Start_Date&&'开始 '+task.Start_Date,task.Completion_Date&&'完成 '+task.Completion_Date,
    items.length+' 条动态']),{size:9,color:grey});
  part('协作人员',task.Collaborators);
  if(decision)part('当前结论',decision.Fact,sage);
  section='任务资料';
  await attachments(task);
  if(dates.length){
    heading('计划调整');
    for(const d of dates)paragraph(join([d.day,d.by,(d.before||'未定')+' → '+(d.after||'未定'),d.reason]),{size:10});
  }
  if(!items.length)paragraph('暂无可见动态。',{color:grey});
  for(const [index,u] of items.entries()){
    // Keep a short update with its image on a fresh page when space is tight.
    if(u.Image_URL && y>540 && [u.Fact,u.Impact,u.Next_Step].join('').length<300){
      section='';page();
    }
    heading(join([String(index+1).padStart(2,'0'),u.Update_Date||'日期未填',types[u.Update_Type]||'动态',
      u.Publish_Status==='Published'?'已发布':'团队内部',yes(u.Boss_Attention)&&'重点',
      STATUS_LABEL[u.Status_After_Update],u.Progress_After_Update!=null&&u.Progress_After_Update!==''?percent(u.Progress_After_Update)+'%':'']));
    if(!ctx.readOnly && u.Created_By && u.Created_By!=='WebWorkbench')part('记录人',u.Created_By);
    part('客观事实',u.Fact);
    part('影响评估',u.Impact,red);
    part('下一步行动',u.Next_Step,blue);
    await attachments(u);
    y+=9;
  }
  progress('生成 PDF…');
  pdf.pages.forEach((item,i)=>{
    p=item;
    box(left,795,505,.6,'cecac0');
    text('导出日期  '+day+'     /     PM Workbench',left,813,8.5,grey);
    text((i+1)+'   /   '+pdf.pages.length,491,813,9,grey);
  });
  return {blob:pdf.finish(),failed};
}

export function exportPanel(ctx,task){
  const panel=el('footer','','task-archive');
  const status=el('small','','muted');
  const {items,internal}=archiveData(ctx,task);
  const idle=items.length+' 条已载入动态 · '+(internal?'含团队内部记录 · ':'')+'按时间顺序';
  status.textContent=idle;
  status.setAttribute('role','status');
  const run=button('导出 PDF',async()=>{
    if(run.disabled)return;
    run.disabled=true;
    status.textContent='整理记录…';
    try{
      const {blob,failed}=await buildTaskPdf(ctx,task,s=>status.textContent=s);
      if(failed.length&&!confirm(failed.length+' 张图片无法读取（'+failed.slice(0,4).join('、')+'）。仍要导出标明缺图的 PDF 吗？')){
        status.textContent='已取消，未下载缺图版本。';
        return;
      }
      const link=el('a');
      link.href=URL.createObjectURL(blob);
      link.download=String(task.Task_Name||'任务').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,84)+'_任务履历_'+today()+(failed.length?'_缺图':'')+'.pdf';
      document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
      status.textContent=failed.length?'已生成，缺 '+failed.length+' 张图':idle+' · 已生成';
    }catch(error){status.textContent=error.message||'导出失败，请重试';}
    finally{run.disabled=false;}
  });
  panel.append(status,run);
  return panel;
}
