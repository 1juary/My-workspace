import {permitted} from './access.js';
import {hasShipping,shippingCards,referenceText,contactText} from './items.js';
import {pmBlocks,summaryOf,widths} from './gridCodec.js';
import {archivePdf} from './archivePdf.js';
import {STATUS_LABEL,percent,today,yes} from './model.js';
import {button,el} from './ui.js';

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
  const sources=new Set(all.flatMap(row=>String(row.Image_URL||'').split('\n')).filter(Boolean));
  const hidden=new Set([...sources].map(safeUrl).filter(Boolean));
  const day=today();
  // GAS mentionEmailHtml_ uses an 860 CSS-pixel ticket. Keep that coordinate
  // system for all layout, applying a single scale when writing PDF points.
  const k=.64,ox=(595-860*k)/2,oy=22,limit=1155;
  const dark='181714',gold='f2cf4d',muted='6e6a63',white='ffffff',blue='2b59c3',red='b53b2e';
  const X=x=>ox+x*k,Y=y=>oy+y*k;
  let p,y;
  const width=(s,size,style)=>[...s].reduce((n,c)=>n+pdf.width(c,size,style),0);
  const text=(s,x,base,size,color=dark,style='regular',link='')=>
    pdf.text(p,s,X(x),Y(base),size*k,color,link,style);
  function path(cmd,fill,stroke,line=1,dash=[]){
    pdf.path(p,cmd.map(([op,...v])=>[op,...v.map((n,i)=>i%2?Y(n):X(n))]),fill,stroke,line*k,dash.map(v=>v*k));
  }
  function rect(x,t,w,h,r,fill,stroke,line){
    const b=t+h,z=x+w,a=r*.552285;
    path([['m',x+r,t],['l',z-r,t],['c',z-r+a,t,z,t+r-a,z,t+r],['l',z,b-r],
      ['c',z,b-r+a,z-r+a,b,z-r,b],['l',x+r,b],['c',x+r-a,b,x,b-r+a,x,b-r],
      ['l',x,t+r],['c',x,t+r-a,x+r-a,t,x+r,t],['h']],fill,stroke,line);
  }
  const rule=(x,t,z,color,line=1,dash=[])=>path([['m',x,t],['l',z,t]],null,color,line,dash);
  function tear(t){
    rule(22,t,838,'d8d6d2',2,[10,6]);
    for(const [x,d] of [[0,1],[860,-1]]){
      const arc=[['m',x,t-10],['c',x+7*d,t-10,x+12*d,t-6,x+12*d,t],
        ['c',x+12*d,t+6,x+7*d,t+10,x,t+10]];
      path([...arc,['l',x-d*2,t+10],['l',x-d*2,t-10]],white);
      path(arc,null,'d4d4d4',1.5);
    }
  }
  function pill(label,x,t,bg,fg,size=11,pad=8,style='bold',link='',border){
    const w=width(label,size,style)+2*pad;
    rect(x,t,w,22,4,bg,border);
    text(label,x+pad,t+15,size,fg,style,link);
    return w;
  }
  function lines(value,max,size=13.5,style='regular'){
    const out=[];
    let line=[],w=0;
    const flush=()=>{out.push(line);line=[];w=0;};
    function add(str,url=''){
      for(const c of str){
        if(c==='\n'){flush();continue;}
        const cw=pdf.width(c,size,style);
        if(w && w+cw>max)flush();
        if(!line.length||line.at(-1).url!==url)line.push({s:'',url});
        line.at(-1).s+=c;
        w+=cw;
      }
    }
    const s=contactText(referenceText(value,ctx.snapshot?.data),ctx.shippingCards).replace(/\r\n?/g,'\n').replace(/\t/g,'    ');
    let pos=0;
    for(const m of s.matchAll(/〔(ITM-\d+)｜([^〔〕\r\n]+)〕|https?:\/\/[^\s<>"，。；、！？【】（）〔〕]+/gi)){
      const raw=m[0].replace(/[.,;:!?)\]]+$/,'');
      add(s.slice(pos,m.index));
      if(m[1]){
        const label=m[2],span=width(label,12,'bold')+26;
        if(size===13.5&&span<=max){
          if(w+span>max)flush();
          line.push({s:label,span,material:true,url:null});w+=span;
        }else add(label);
        pos=m.index+m[0].length;continue;
      }
      const url=safeUrl(raw);
      if(url&&hidden.has(url))add('〔见内嵌图片〕');
      else if(url&&size===13.5){
        const name=short(new URL(url).host,320,12,'bold')+' ↗';
        const span=width(name,12,'bold')+26;
        if(w+span>max)flush();
        line.push({s:name,url,span});w+=span;
      }else add(raw,url);
      pos=m.index+raw.length;
    }
    add(s.slice(pos));if(line.length)flush();
    return out;
  }
  function drawLine(row,x,t,size,color,style){
    for(const item of row){
      if(item.span){
        if(item.material)pill(item.s,x+4,t-15,'edf3f1','315e52',12,9,'bold','','d1e2dc');
        else pill(item.s,x+4,t-15,'f4f6fa',blue,12,9,'bold',item.url,'dce4f2');
        x+=item.span;continue;
      }
      text(item.s,x,t,size,item.url?blue:color,style,item.url);
      x+=width(item.s,size,style);
    }
  }
  function short(s,max,size,style){
    if(width(s,size,style)<=max)return s;
    let out='',n=width('…',size,style);
    for(const c of s){n+=pdf.width(c,size,style);if(n>max)break;out+=c;}
    return out+'…';
  }
  const code=(project?.Project_Code||project?.Project_Name||task.Project_ID||'PM').toUpperCase();
  const title=(task.Task_Name||'任务履历').replace(/〔ITM-\d+｜([^〔〕\r\n]+)〕/g,'$1');
  const ident=task.Task_ID||'PM-DISPATCH';
  const label=short(code,495,10.5,'mono');
  function open(first=false){
    if(p)p.end=y;
    p=pdf.page();y=14;
    const titles=lines(title,790,18.5,'bold');
    const count=first?Math.min(16,titles.length):1;
    const h=first?113+count*25.5:58;
    rect(14,y,832,h,12,dark);
    const tag=pill(label,34,y+17,gold,dark,10.5,8,'mono');
    const corner=internal?'含团队内部记录':'项目进展简报';
    text(corner,826-width(corner,11,'bold'),y+32,11,internal?gold:'e6e1d9','bold');
    if(!first){
      text(short(title,655-tag,15,'bold'),48+tag,y+33,15,'faf8f4','bold');
      y+=h+16;
      return;
    }
    for(let i=0;i<count;i++)drawLine(titles[i],34,y+66+i*25.5,18.5,'faf8f4','bold');
    const t=y+h-46;
    rule(34,t,826,'2e2c27');
    const status=task.Status||'—';
    let x=34+pill('● '+status,34,t+12,status==='Blocked'?red:['Done','In Progress'].includes(status)?'246a47':'35322c',white,11.5,10)+16;
    for(const [key,value,color,style] of [['负责人',task.DRI||'—','faf8f4','bold'],['进度',percent(task.Progress)+'%',gold,'mono'],['截止',task.Due_Date||'—','faf8f4','mono']]){
      text(key,x,t+28,12.5,'a39d93');
      x+=width(key,12.5)+6;
      const v=short(value,225,12.5,style);
      text(v,x,t+28,12.5,color,style);x+=width(v,12.5,style)+20;
    }
    y+=h+12;
    for(const row of titles.slice(count)){room(26);drawLine(row,32,y+18,18.5,dark,'bold');y+=26;}
  }
  function room(h){if(y+h>limit)open();}
  function finishPage(page,i){
    p=page;
    const end=Math.min(1244,page.end+86);
    const ops=p.ops;
    p.ops=[];
    rect(0,2,860,end,16,'c6c6c6');
    rect(0,0,860,end,16,'fafafa','d4d4d4',1.5);
    p.ops.push(...ops);
    tear(end-68);
    const id=short(ident.toUpperCase(),480,11,'mono');
    text(id,430-width(id,11,'mono')/2,end-36,11,'7c776e','mono');
    const foot='PM Workbench   ·   任务履历   /   '+day;
    text(foot,430-width(foot,11)/2,end-15,11,'817b72');
    pill((i+1)+' / '+pdf.pages.length,755,end-43,gold,dark,11,10,'mono');
  }

  function resources(row,blocks,inside){
    const files=ctx.model.related(row.Update_ID?'Update':'Task',row.Update_ID||row.Task_ID);
    const links=[];
    for(const r of files){
      for(const [name,href] of [[r.Resource_Name,r.Link],['所在目录',r.Parent_Folder_URL]]){
        const url=safeUrl(href);
        if(hidden.has(url)||(!url&&(!inside||!name||name==='所在目录')))continue;
        const label=String(name||'').trim().replace(/\s+/g,' ');
        const title=!label||safeUrl(label)?(url?new URL(url).host:'关联资料'):label;
        const parts=lines(title,inside?730:660,12,'bold');
        parts.forEach((part,i)=>links.push({name:part.map(v=>v.s).join('')+(url&&i===parts.length-1?' ↗':''),url}));
      }
    }
    if(!links.length)return;

    const start=inside?42:111;
    let x=start,group=[];
    function flush(){
      if(!group.length)return;
      const pills=group;
      blocks.push({h:inside?32:54,draw:t=>{
        if(!inside)rect(24,t,812,42,8,white,'e5e5e5');
        if(!inside)text('关联资源',39,t+26,11,'8e8a84','bold');
        for(const a of pills)pill(a.name,a.x,t+(inside?3:10),'f4f6fa',blue,12,9,'bold',a.url,'dce4f2');
      }});
      group=[];x=start;
    }
    for(const item of links){
      const w=width(item.name,12,'bold')+18;
      if(x+w>817)flush();
      group.push({...item,x});x+=w+8;
    }
    flush();
  }
  async function media(row,blocks,inside){
    const start=blocks.length,photos=[];
    for(const url of String(row.Image_URL||'').split('\n').filter(Boolean)){
      if(!images.has(url)){
        progress('读取原图 '+(images.size+1)+' / '+sources.size);
        try{images.set(url,await pdf.picture(await original(ctx,{...row,Image_URL:url})));}
        catch(error){
          if(error.message.includes('更新 GAS'))throw error;
          images.set(url,null);
        }
      }
      const img=images.get(url);
      if(!img)failed.push(row.Update_Date||'任务');
      photos.push(img);
    }
    // Each row is a single pagination block. Wide screenshots get more space.
    const columns=photos.length===4?2:3;
    const left=inside?42:24,gap=9,pad=7;
    for(let i=0;i<photos.length;i+=columns){
      const group=photos.slice(i,i+columns);
      const ratios=group.map(img=>img?Math.max(.8,Math.min(2.2,img.w/img.h)):1);
      const available=860-2*left-gap*(group.length-1)-2*pad*group.length;
      const maxHeight=photos.length===1?224:photos.length===2?196:photos.length===3?180:156;
      const height=Math.min(maxHeight,available/ratios.reduce((a,b)=>a+b,0));
      const widths=ratios.map(r=>r*height+2*pad);
      blocks.push({h:height+2*pad+gap,draw:t=>{
        let x=left;
        group.forEach((img,n)=>{
          const width=widths[n],top=t+4;
          rect(x,top,width,height+2*pad,6,white,'e5e5e5');
          if(img){
            const scale=Math.min(1,(width-2*pad)/img.w,height/img.h);
            const w=img.w*scale,h=img.h*scale;
            pdf.draw(p,img,X(x+(width-w)/2),Y(top+pad+(height-h)/2),w*k,h*k);
          }else text('图片未能嵌入',x+pad,top+height/2+10,12,red);
          x+=width+gap;
        });
      }});
    }
    for(const line of lines(row.Image_Description,760,12)){
      blocks.push({h:20,draw:t=>drawLine(line,inside?52:35,t+13,12,'696969')});
    }
    resources(row,blocks,inside);
    if(inside&&blocks.length>start){
      const content=blocks.splice(start);
      heading(blocks,'相关资料  (RESOURCES)',blue,null,content[0].h);
      blocks.push(...content);
    }
  }
  function plain(value){
    for(const row of lines(value,795,12)){
      room(22);drawLine(row,32,y+14,12,muted);y+=22;
    }
  }
  function note(label,value){
    const rows=lines(value,775);
    while(rows.length){
      room(95);
      const chunk=rows.splice(0,Math.floor((limit-y-66)/23));
      const h=55+chunk.length*23;
      rect(24,y,812,h,10,'fdf9e7','e7d68c',1.5);
      rule(32,y+1,828,'e5c243',3.5);
      pill(label,40,y+12,dark,gold);
      rule(40,y+42,820,'e2ce7a',1,[4,3]);
      chunk.forEach((row,i)=>drawLine(row,40,y+62+i*23,13.5,dark));
      y+=h+11;
    }
  }
  function pdfGrid(blocks,g){
    const weights=widths(g);
    // Divide wide sheets into readable groups, repeating the identifier column.
    for(let start=0;start<weights.length;){
      const ids=start?[0]:[];
      while(start<weights.length&&ids.length<8)ids.push(start++);
      const sum=ids.reduce((n,j)=>n+weights[j],0);
      const span=Math.max(ids.length*70,Math.min(774,774*g.scale/100));
      const sizes=ids.map(j=>54+(span-54*ids.length)*weights[j]/sum);
      let header;
      g.rows.forEach((row,i)=>{
        const head=!i&&g.header;
        const cells=ids.map((j,k)=>lines(row[j],sizes[k]-12,12,head?'bold':'regular'));
        const count=Math.max(1,...cells.map(c=>c.length));
        for(let n=0;n<count;n+=22){
          const h=Math.max(28,Math.min(22,count-n)*18+10,n?0:Math.min(380,g.heights[i]));
          const block={h,draw:t=>{
            let x=42;
            cells.forEach((cell,k)=>{
              const w=sizes[k];
              rect(x,t,w,h,0,head?'f0eee8':'fffefb','dedbd2',.8);
              const style=head?'bold':'regular';
              cell.slice(n,n+22).forEach((line,b)=>{
                const left=g.right[ids[k]]?x+w-6-line.reduce((a,v)=>a+width(v.s,12,style),0):x+6;
                drawLine(line,left,t+18+b*18,12,dark,style);
              });
              x+=w;
            });
          }};
          if(head&&count<=22){header=block;if(g.rows.length>1)block.keep=28;}
          else if(!head)block.repeat=header;
          blocks.push(block);
        }
      });
      blocks.push({h:9,draw:()=>{}});
    }
  }
  function section(blocks,label,value,color,symbol){
    if(!value)return;
    heading(blocks,label,color,symbol,23);
    for(const part of pmBlocks(value)){
      if(typeof part!=='string')pdfGrid(blocks,part);
      else if(part)for(const row of lines(part,774))blocks.push({h:23,draw:t=>drawLine(row,42,t+15,13.5,dark)});
    }
  }
  function heading(blocks,label,color,symbol,keep){
    const gap=blocks.length?26:0;
    blocks.push({h:gap+25,keep,draw:t=>{
      if(gap)rule(42,t+13,818,'e2ddd4',1,[4,3]);
      if(symbol==='next')path([['m',43,t+gap+5],['l',50,t+gap+9],['l',43,t+gap+13]],blue);
      else rect(42,t+gap+6,6,6,symbol==='risk'?3:1.5,color);
      text(label,55,t+gap+13,11,color,'bold');
    }});
  }
  function card(u,index,blocks){
    const latest=index===items.length-1;
    const meta=join([u.Update_Date||'日期未填',types[u.Update_Type]||'动态',
      u.Publish_Status==='Published'?'已发布':'团队内部',yes(u.Boss_Attention)&&'重点',
      STATUS_LABEL[u.Status_After_Update],u.Progress_After_Update!=null&&u.Progress_After_Update!==''?percent(u.Progress_After_Update)+'%':'']);
    const total=blocks.reduce((n,b)=>n+b.h,80);
    if(total<limit-90 && y+total>limit)open();
    let offset=0;
    while(offset<blocks.length){
      const repeated=blocks[offset].repeat;
      room(80+(repeated?.h||0)+blocks[offset].h+(blocks[offset].keep||0));
      let h=62+(repeated?.h||0),end=offset;
      while(end<blocks.length && y+h+blocks[end].h+(blocks[end].keep||0)+18<=limit)h+=blocks[end++].h;
      if(end===offset)throw Error('内容过高，无法分页');
      rect(24,y,812,h+16,10,white,'e2e2e2');
      rule(32,y+1,828,dark,3.5);
      const title=(latest?'★ 最新动态':'动态 '+String(index+1).padStart(2,'0'))+(offset?' · 续':'');
      const tag=pill(title,42,y+15,dark,white);
      text(meta,52+tag,y+30,11.5,muted,'mono');
      rule(42,y+47,818,'efefef');
      let t=y+62;
      if(repeated){repeated.draw(t);t+=repeated.h;}
      for(const block of blocks.slice(offset,end)){block.draw(t);t+=block.h;}
      y+=h+30;offset=end;
    }
  }
  open(true);
  plain(join([project?.Project_Name!==code&&project?.Project_Name,task.Category,types[task.Task_Type]||task.Task_Type,
    task.Start_Date&&'开始 '+task.Start_Date,task.Completion_Date&&'完成 '+task.Completion_Date,
    yes(task.Boss_Attention)&&'重点跟踪',items.length+' 条动态']));
  if(task.Collaborators)plain('协作人员   '+task.Collaborators);
  if(task.DRI && width(task.DRI,12.5,'bold')>225)plain('负责人   '+task.DRI);
  const top=[];
  await media(task,top,false);
  for(const block of top){room(block.h);block.draw(y);y+=block.h;}
  if(decision)note('当前有效结论',summaryOf(decision.Fact));
  if(dates.length)note('计划调整',dates.map(d=>join([d.day,d.by,(d.before||'未定')+' → '+(d.after||'未定'),d.reason])).join('\n'));
  if(!items.length)plain('暂无可见动态。');
  for(const [index,u] of items.entries()){
    const blocks=[];
    section(blocks,'客观事实  (FACT)',u.Fact||'—','5b564e');
    section(blocks,'影响评估  (IMPACT)',u.Impact,red,'risk');
    section(blocks,'下一步行动  (NEXT)',u.Next_Step,blue,'next');
    await media(u,blocks,true);
    if(!ctx.readOnly && u.Created_By && u.Created_By!=='WebWorkbench'){
      for(const line of lines('记录人   '+u.Created_By,770,11)){
        blocks.push({h:22,draw:t=>drawLine(line,42,t+16,11,muted)});
      }
    }
    if(!index && y+blocks.reduce((n,b)=>n+b.h,124)<limit){tear(y+17);y+=41;}
    card(u,index,blocks);
  }
  p.end=y;
  progress('生成 PDF…');
  pdf.pages.forEach(finishPage);
  return {blob:pdf.finish(),failed};
}

export function exportPanel(ctx,task){
  const panel=el('footer','','task-archive');
  const status=el('small','','muted');
  const {items,internal}=archiveData(ctx,task);
  const idle=items.length+' 条已载入动态 · '+(internal?'含团队内部记录 · ':'')+'按时间顺序';
  status.textContent=idle;
  status.setAttribute('role','status');
  const include=el('input');include.type='checkbox';
  if(!ctx.readOnly&&permitted(ctx.member,'shipping')&&items.some(hasShipping)){
    const option=el('label','','shipping-export');option.append(include,'含完整收货电话和地址');panel.append(option);
  }
  const run=button('导出 PDF',async()=>{
    if(run.disabled)return;
    if(ctx.syncPending?.(task.Task_ID)){status.textContent='此任务有待同步或冲突的修改，请核对后再导出。';return;}
    run.disabled=true;
    status.textContent='整理记录…';
    try{
      const cards=include.checked?await shippingCards(items):{};
      const {blob,failed}=await buildTaskPdf({...ctx,shippingCards:cards},task,s=>status.textContent=s);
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
