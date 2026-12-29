import {pmBlocks,markdown,grid,clipboardBlocks,widths} from './gridCodec.js';
import {paintItems,matchMaterial,token,editorReferences} from './items.js';

function node(tag,cls='',text=''){
  const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;
}
function btn(label,click){
  const b=node('button','',label);b.type='button';b.onclick=click;return b;
}
const display=s=>s.replace(/〔ITM-\d+｜([^〕]+)〕/g,'$1');
const tsv=g=>g.rows.map(row=>row.map(v=>{
  const s=display(v);
  return /[\t\n"]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;
}).join('\t')).join('\n');
function frame(g,edit){
  const box=node('div','pm-grid'),tools=node('div','pg-tools'),scroll=node('div','pg-scroll');
  const table=node('table','pg-data'),cols=node('colgroup'),body=node('tbody');
  table.append(cols,body);scroll.append(table);box.append(tools,scroll);
  const copy=btn('复制表格',async()=>{
    try{await navigator.clipboard.writeText(tsv(g));copy.textContent='已复制';}
    catch{copy.textContent='复制失败';}
    setTimeout(()=>copy.textContent='复制表格',1600);
  });
  const zoom=btn(edit?'放大编辑 ↗':'放大查看 ↗',()=>{
    const place=document.createComment('grid'),d=node('dialog','pg-dialog');
    const finish=btn(edit?'完成编辑':'关闭',()=>d.close());
    const bar=node('div','pg-head');bar.append(node('strong','','动态表格'),finish);
    const editor=box.closest(".pg-edit");if(editor)editor.activeDialog=d;box.before(place);d.append(bar,box);document.body.append(d);
    d.onclose=()=>{place.replaceWith(box);d.remove();zoom.focus({preventScroll:true});};
    d.showModal();
  });
  tools.append(zoom,copy);
  let ri=0,ci=0,expanded=!!edit;
  function layout(){
    const w=widths(g),total=w.reduce((a,b)=>a+b,0);
    const min=Math.max(w.length*58,Math.min(w.length*130,total*52/Math.min(...w)));
    table.style.width=g.scale+'%';
    table.style.minWidth=Math.round(min)+'px';
    Array.from(cols.children).forEach((c,j)=>c.style.width=w[j]/total*100+'%');
    Array.from(body.rows).forEach((tr,i)=>tr.style.height=(g.heights[i]||32)+'px');
  }
  function handle(mode,i,j){
    const grip=node('span','pg-grip '+mode);
    grip.title=({x:'拖动调整列宽',y:'拖动调整行高',all:'拖动调整表格宽度'})[mode]+'，双击恢复';
    grip.ondblclick=()=>{if(mode==='x')g.cols[j]=0;else if(mode==='y')g.heights[i]=0;else g.scale=100;layout();edit.save();};
    grip.onpointerdown=e=>{
      e.preventDefault();grip.setPointerCapture(e.pointerId);
      const w=Array.from(body.rows[0].cells,c=>Math.round(c.getBoundingClientRect().width));
      const h=body.rows[i].offsetHeight,scale=g.scale;
      grip.onpointermove=p=>{
        const dx=Math.round(p.clientX-e.clientX);
        if(mode==='x'){
          g.cols=w.slice();
          const shift=Math.min(j+1<w.length?w[j+1]-52:1200-w[j],Math.max(52-w[j],dx));
          g.cols[j]+=shift;
          if(j+1<w.length)g.cols[j+1]-=shift;
          else g.scale=Math.max(30,Math.min(300,scale+Math.round(shift*100/scroll.clientWidth)));
        }else if(mode==='y')g.heights[i]=Math.max(32,Math.min(900,h+Math.round(p.clientY-e.clientY)));
        else g.scale=Math.max(30,Math.min(300,scale+Math.round(dx*100/scroll.clientWidth)));
        layout();
      };
      grip.onlostpointercapture=()=>{grip.onpointermove=null;edit.save();};
    };
    return grip;
  }
  function draw(){
    cols.replaceChildren(...g.cols.map(()=>node('col')));body.replaceChildren();
    g.rows.forEach((r,i)=>{
      const tr=body.insertRow();tr.hidden=!expanded&&i>=8;
      r.forEach((v,j)=>{
        const c=node(!i&&g.header?'th':'td',g.right[j]?'pg-number':'');
        tr.append(c);
        if(!edit){c.textContent=v;paintItems(c,v);return;}
        const a=node('textarea','pg-input');
        a.rows=1;a.value=v;a.dataset.material='';a.setAttribute('aria-label','第'+(i+1)+'行 第'+(j+1)+'列');
        a.onfocus=()=>{ri=i;ci=j;};
        a.oninput=()=>{r[j]=a.value;edit.save();};
        a.onpaste=e=>{
          let blocks;
          try{blocks=clipboardBlocks(e.clipboardData);}catch(err){e.preventDefault();e.stopPropagation();alert(err.message);return;}
          if(!blocks)return;
          e.preventDefault();e.stopPropagation();
          if(blocks.length!==3||blocks[0]||blocks[2]){alert('请在表格外粘贴混合正文');return;}
          const data=blocks[1].rows,n=Math.max(g.cols.length,j+data[0].length);
          if(n>64||Math.max(g.rows.length,i+data.length)*n>3000){alert('表格过大，请分段粘贴');return;}
          if(!confirm('从当前单元格开始覆盖 '+data.length+' 行 × '+data[0].length+' 列？'))return;
          while(g.cols.length<n){g.cols.push(0);g.right.push(false);g.rows.forEach(row=>row.push(''));}
          while(g.rows.length<i+data.length){g.rows.push(Array(n).fill(''));g.heights.push(0);}
          data.forEach((row,k)=>row.forEach((s,l)=>g.rows[i+k][j+l]=s));draw();edit.save();
        };
        c.append(a,handle('x',i,j),handle('y',i,j));
        if(i===g.rows.length-1&&j===r.length-1)c.append(handle('all',i,j));
      });
    });
    layout();
  }
  if(edit){
    const more=node('div','pg-more');more.hidden=true;tools.append(btn('更多 ⋯',()=>more.hidden=!more.hidden),more);
    const change=(label,fn)=>more.append(btn(label,()=>{fn();ri=Math.min(ri,g.rows.length-1);ci=Math.min(ci,g.cols.length-1);draw();edit.save();}));
    change('下方加行',()=>{if((g.rows.length+1)*g.cols.length>3000)return;g.rows.splice(ri+1,0,Array(g.cols.length).fill(''));g.heights.splice(ri+1,0,0);});
    change('右侧加列',()=>{if(g.cols.length>=64||(g.cols.length+1)*g.rows.length>3000)return;g.rows.forEach(r=>r.splice(ci+1,0,''));g.cols.splice(ci+1,0,0);g.right.splice(ci+1,0,false);});
    change('删行',()=>{if(g.rows.length>1){g.rows.splice(ri,1);g.heights.splice(ri,1);}});
    change('删列',()=>{if(g.cols.length>1){g.rows.forEach(r=>r.splice(ci,1));g.cols.splice(ci,1);g.right.splice(ci,1);}});
    change('切换表头',()=>g.header=!g.header);
    change('重置布局',()=>{g.scale=100;g.cols.fill(0);g.heights.fill(0);});
    more.append(btn('删除表格',()=>{if(confirm('删除此表格？')){box.closest('.pg-dialog')?.close();edit.remove();}}));
    const candidates=[];
    g.rows.forEach((row,i)=>row.forEach((s,j)=>{const item=matchMaterial(s);if(item)candidates.push({row,j,item,s});}));
    if(candidates.length){
      const tip=node('div','pg-tip','匹配到 '+candidates.length+' 格物料 ');
      tip.append(btn('一键关联',()=>{for(const a of candidates)if(a.row[a.j]===a.s)a.row[a.j]=token(a.item);tip.remove();draw();edit.save();}),btn('忽略',()=>tip.remove()));box.append(tip);
    }
  }else if(g.rows.length>8){
    const toggle=btn('展开全部 '+g.rows.length+' 行',()=>{expanded=!expanded;toggle.textContent=expanded?'收起':'展开全部 '+g.rows.length+' 行';draw();});
    box.append(toggle);
  }
  draw();return box;
}
export function paintTables(el,value){
  const parts=pmBlocks(value);
  if(parts.length===1)return false;
  el.replaceChildren();el.classList.add('pg-prose');
  for(const part of parts){
    if(typeof part==='string'){const s=node('span','',part);paintItems(s,part);el.append(s);}
    else el.append(frame(part));
  }
  return true;
}

function referenceEditor(input){
  const shell=node('pm-reference-editor');
  const mirror=node('div','pg-reference-mirror');
  mirror.setAttribute('aria-hidden','true');
  const canvas=node('div');
  mirror.append(canvas);
  input.before(shell);
  shell.append(input,mirror);

  function followScroll(){
    canvas.style.transform=`translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`;
  }

  function align(){
    if(mirror.hidden||!input.clientWidth)return;
    const style=getComputedStyle(input);
    // The font shorthand can be empty when the input has non-default font longhands.
    for(const property of ['fontFamily','fontSize','fontWeight','fontStyle','fontStretch',
      'fontVariant','fontKerning','fontFeatureSettings','fontVariationSettings',
      'lineHeight','letterSpacing','wordSpacing','textAlign','textIndent','textTransform',
      'tabSize','padding','whiteSpace','overflowWrap','wordBreak','direction','color']){
      mirror.style[property]=style[property];
    }
    mirror.style.left=input.offsetLeft+input.clientLeft+'px';
    mirror.style.top=input.offsetTop+input.clientTop+'px';
    mirror.style.width=input.clientWidth+'px';
    mirror.style.height=input.clientHeight+'px';
    followScroll();
  }

  let ranges=[],composing=false;
  function render(){
    const value=input.value;
    ranges=editorReferences(value);
    const show=ranges.length>0&&!composing;
    mirror.hidden=!show;
    shell.classList.toggle('pg-references-visible',show);
    if(!show){canvas.replaceChildren();return;}
    const content=document.createDocumentFragment();
    let end=0;
    for(const range of ranges){
      content.append(value.slice(end,range.start),node('span','pg-reference-'+range.kind,value.slice(range.start,range.end)));
      end=range.end;
    }
    content.append(value.slice(end),value.endsWith('\n')?'\u200b':'');
    canvas.replaceChildren(content);
    align();
  }
  const observer=new ResizeObserver(align);
  shell.observe=()=>{observer.observe(input);render();};
  shell.unobserve=()=>observer.disconnect();
  input.addEventListener('input',render);
  input.addEventListener('focus',render);
  input.addEventListener('compositionstart',()=>{composing=true;render();});
  input.addEventListener('compositionend',()=>{composing=false;render();});
  input.addEventListener('scroll',followScroll,{passive:true});
  input.addEventListener('keydown',event=>{
    if(event.isComposing||event.keyCode===229||event.ctrlKey||event.metaKey||event.altKey||
      !['Backspace','Delete'].includes(event.key))return;
    const {selectionStart:start,selectionEnd:end}=input;
    const touched=ranges.filter(range=>start===end
      ? event.key==='Backspace'?range.start<start&&start<=range.end:range.start<=start&&start<range.end
      : range.start<end&&range.end>start);
    if(touched.length)input.setSelectionRange(Math.min(start,touched[0].start),Math.max(end,touched.at(-1).end));
  });
  if(shell.isConnected)shell.observe();
  return shell;
}

if(typeof customElements!=='undefined'&&!customElements.get('pm-reference-editor')){
  customElements.define('pm-reference-editor',class extends HTMLElement{
    connectedCallback(){this.observe?.();}
    disconnectedCallback(){this.unobserve?.();}
  });
}

export function bindTables(input){
  const editor=referenceEditor(input);
  let parts,host,internal=false,last=input.value;
  const past=[],future=[];
  const serialize=()=>parts.map(p=>typeof p==='string'?p:markdown(p)).filter((v,i)=>v||i>0&&i<parts.length-1).join('\n');
  function commit(value,remember=true){
    if(value===last)return;
    if(value.length>input.maxLength){
      alert('此字段最多 10000 字符，已保留修改前的内容。请拆分表格。');render();return;
    }
    if(remember){past.push(last);if(past.length>60)past.shift();future.length=0;}
    input.value=last=value;
    internal=true;input.dispatchEvent(new Event('input',{bubbles:true}));internal=false;
  }
  function travel(back){
    const source=back?past:future;
    if(!source.length)return;
    (back?future:past).push(last);commit(source.pop(),false);render();
  }
  function paste(e,k){
    let blocks;
    try{blocks=clipboardBlocks(e.clipboardData);}
    catch(err){e.preventDefault();e.stopPropagation();alert(err.message);return;}
    if(!blocks)return;
    e.preventDefault();e.stopPropagation();
    const t=e.target;
    if(blocks.some(b=>typeof b!=='string'&&b.rows.length*b.cols.length>3000)){alert('表格过大，请分段粘贴');return;}
    blocks[0]=t.value.slice(0,t.selectionStart)+blocks[0];
    blocks[blocks.length-1]+=t.value.slice(t.selectionEnd);
    parts.splice(k,1,...blocks);
    commit(serialize());render();
    host?.querySelectorAll('.pg-paragraph')[Math.floor((k+blocks.length-1)/2)]?.focus({preventScroll:true});
  }
  function render(){
    host?.activeDialog?.close();
    host?.remove();host=null;
    parts=pmBlocks(input.value);editor.hidden=input.hidden=parts.length>1;
    if(!input.hidden)return;
    host=node('div','pg-edit');editor.after(host);
    const save=()=>commit(serialize());
    parts.forEach((p,k)=>{
      if(typeof p==='string'){
        const t=node('textarea','pg-paragraph');t.value=p;t.rows=1;t.dataset.material='';
        t.placeholder=k?'继续输入…':input.placeholder||'输入正文…';
        t.setAttribute('aria-label',t.placeholder);
        t.oninput=()=>{parts[k]=t.value;save();};t.onpaste=e=>paste(e,k);host.append(t);referenceEditor(t);
      }else host.append(frame(p,{save,remove(){
        parts.splice(k-1,3,[parts[k-1],parts[k+1]].filter(Boolean).join('\n'));save();render();
      }}));
    });
    const undo=node('div','pg-history');
    undo.append(btn('撤销',()=>travel(true)),btn('重做',()=>travel(false)));
    host.append(undo);
    host.onkeydown=e=>{
      if(!(e.ctrlKey||e.metaKey)||e.isComposing||!['z','y'].includes(e.key.toLowerCase()))return;
      e.preventDefault();travel(e.key.toLowerCase()==='z'&&!e.shiftKey);
    };
  }
  input.onpaste=e=>{last=input.value;parts=[last];paste(e,0);};
  input.addEventListener('input',()=>{
    if(internal)return;
    last=input.value;past.length=future.length=0;
    if(host||!input.matches(":focus")&&last.includes('---'))render();else parts=[last];
  });
  input.addEventListener('keydown',e=>{
    if(!host&&past.length&&(e.ctrlKey||e.metaKey)&&e.key==='z'&&!e.shiftKey){
      e.preventDefault();travel(true);return;
    }
    if(!host&&future.length&&(e.ctrlKey||e.metaKey)&&(e.key==='y'||e.shiftKey&&e.key.toLowerCase()==='z')){
      e.preventDefault();travel(false);
    }
  });
  render();
}

