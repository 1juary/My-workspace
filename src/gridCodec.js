// This codec is also embedded in the Apps Script mail renderer.
export function pmBlocks(value){
  const lines=String(value||'').replace(/\r\n?/g,'\n').split('\n'),out=[''];
  function row(s){
    if(!s||!s.includes('|'))return [];
    const cells=[''];
    const raw=s.trim().replace(/^\|/,'');
    for(let i=0;i<raw.length;i++){
      const ch=raw[i];
      if(ch==='|'&&i===raw.length-1)break;
      if(ch==='|'){cells.push('');continue;}
      if(ch==='\\'&&/[\\|]/.test(raw[i+1]||''))i++;
      cells[cells.length-1]+=raw[i];
    }
    return cells.map(x=>x.trim().replace(/<br\s*\/?>/gi,'\n').replace(/&lt;/g,'<').replace(/&amp;/g,'&'));
  }
  let start=0;
  for(let i=0;i<lines.length;i++){
    const sep=row(lines[i+1]);
    if(sep.length&&sep.every(x=>/^:?-{3,}:?$/.test(x))){
      const first=row(lines[i]);
      if(first.length===sep.length&&first.length<=64){
        out[out.length-1]=lines.slice(start,i).join("\n");
        const rows=[first];i++;
        while(i+1<lines.length){
          const next=row(lines[i+1]);
          if(next.length!==first.length)break;
          rows.push(next);i++;
        }
        const m=/^<!--pm-grid:(\{.*\})-->$/.exec(lines[i+1]||'');
        let meta={};
        if(m)try{meta=JSON.parse(m[1])||{};i++;}catch{}
        const valid=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max?v:0;
        const g={rows,header:meta.header!==false,cols:first.map((_,j)=>valid(meta.cols?.[j],1200)),
          heights:rows.map((_,j)=>valid(meta.heights?.[j],900)),scale:valid(meta.scale,300)||100,
          right:sep.map(c=>c.endsWith(':'))};
        out.push(g,'');start=i+1;continue;
      }
    }
  }
  out[out.length-1]=lines.slice(start).join('\n');
  return out;
}
export function summaryOf(value){
  return pmBlocks(value).map(x=>typeof x==='string'?x:'〔表格 '+x.rows.length+'行 × '+x.rows[0].length+'列〕').join(' ').trim();
}
export function mailGrid(value,escape,cap){
  const blocks=pmBlocks(value);
  if(blocks.length===1)return escape(value);
  if(String(value).length>cap)return escape(summaryOf(value).slice(0,cap))+' …（请打开任务查看完整表格）';
  return blocks.map(g=>{
    if(typeof g==='string')return escape(g);
    const weights=g.cols.map(v=>v||110),sum=weights.reduce((a,b)=>a+b,0);
    return '<table style="border-collapse:collapse;width:100%;table-layout:fixed;margin:8px 0;font-size:12px">'+g.rows.map((row,i)=>
      '<tr>'+row.map((c,j)=>{
        const tag=!i&&g.header?'th':'td';
        return '<'+tag+' style="vertical-align:top;word-break:break-word;overflow-wrap:anywhere;border:1px solid #e2ded6;padding:5px;text-align:'+
          (g.right[j]?'right':'left')+';background:'+(tag==='th'?'#f0eee8':'#fffefb')+';width:'+(weights[j]*100/sum).toFixed(2)+'%">'+escape(c)+'</'+tag+'>';
      }).join('')+'</tr>').join('')+'</table>';
  }).join('');
}

const escapeCell=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/[\\|]/g,'\\$&').replace(/\r?\n/g,'<br>');
export function markdown(g){
  const line=r=>'| '+r.join(' | ')+' |';
  const body=g.rows.map(r=>line(r.map(escapeCell)));
  body.splice(1,0,line(g.right.map(x=>x?'---:':'---')));
  const meta={};
  if(!g.header)meta.header=false;
  if(g.cols.some(Boolean))meta.cols=g.cols;
  if(g.heights.some(Boolean))meta.heights=g.heights;
  if(g.scale!==100)meta.scale=g.scale;
  if(Object.keys(meta).length)body.push('<!--pm-grid:'+JSON.stringify(meta)+'-->');
  return body.join('\n');
}
export function grid(rows){
  const n=rows[0].length;
  if(n>64||rows.length*n>3000)throw Error('表格过大，请分段粘贴（最多 64 列、3000 格）');
  return {rows,header:true,scale:100,cols:Array(n).fill(0),heights:rows.map(()=>0),
    right:rows[0].map((_,j)=>numeric(rows.slice(1).map(r=>r[j])))};
}
function numeric(values){
  const filled=values.filter(x=>x.trim());
  return !!filled.length&&filled.every(v=>/^[+−-]?[\d,.]+%?$/.test(v.trim()));
}
export function delimited(text,sep){
  const rows=[],s=text.replace(/\r\n?/g,'\n').replace(/\n$/,'');
  let row=[],cell='',quoted=false;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(c==='"'&&quoted&&s[i+1]==='"'){cell+='"';i++;}
    else if(c==='"'&&(quoted||!cell))quoted=!quoted;
    else if(!quoted&&(c===sep||c==='\n')){
      row.push(cell);cell='';
      if(c==='\n'){rows.push(row);row=[];}
    }else cell+=c;
  }
  row.push(cell);rows.push(row);
  if(quoted||rows[0].length<2||!rows.every(r=>r.length===rows[0].length))return null;
  return rows;
}
export function clipboardBlocks(data){
  const html=data.getData('text/html'),text=data.getData('text/plain');
  if(/<table\b/i.test(html)){
    if(html.length>4000000)throw Error('表格过大，请分段粘贴');
    const template=document.createElement('template');
    template.innerHTML=html;
    const tables=template.content.querySelectorAll('table');
    const result=[''];
    template.content.querySelectorAll('script,style,title,xml,noscript').forEach(n=>n.remove());
    function visit(n){
      if(n.nodeType===3){result[result.length-1]+=n.data;return;}
      if(n.nodeType!==1)return;
      if(n.localName==='table'){result.push(readTable(n),'');return;}
      if(n.localName==='br')result[result.length-1]+='\n';
      else{
        n.childNodes.forEach(visit);
        if(['div','p','li','h1','h2','h3'].includes(n.localName))result[result.length-1]+='\n';
      }
    }
    if(tables.length){
      if(tables.length===1&&tables[0].rows.length===1&&tables[0].rows[0].cells.length===1&&text)return null;
      template.content.childNodes.forEach(visit);
      if(result.length>1)return result.map(v=>typeof v==='string'?v.trim():v);
    }
    function readTable(table){
      const rows=[];
      for(const [i,tr] of Array.from(table.rows).entries()){
        const row=rows[i]??=[];let j=0;
        for(const td of tr.cells){
          while(j in row)j++;
          const h=td.rowSpan||table.rows.length-i,w=td.colSpan;
          if(j+w>64||i+h>3000||(i+h)*(j+w)>3000)throw Error('表格过大，请分段粘贴');
          td.querySelectorAll('script,style').forEach(n=>n.remove());
          td.querySelectorAll('br').forEach(n=>n.replaceWith('\n'));
          for(let a=i;a<i+h;a++)for(let b=j;b<j+w;b++)(rows[a]??=[])[b]='';
          row[j]=td.textContent.trim();j+=w;
        }
      }
      const n=Math.max(...rows.map(r=>r.length));
      if(!n||n<0)throw Error('表格为空，请重新选择单元格');
      return grid(rows.map(r=>Array.from({length:n},(_,j)=>r[j]??'')));
    }
  }
  if(!text)return null;
  if(text.length>10000)throw Error('粘贴内容超过 10000 字符，请分段粘贴');
  const md=pmBlocks(text);
  if(md.length>1)return md;
  const sep=text.includes('\t')?'\t':',';
  const rows=delimited(text,sep);
  if(!rows||sep===','&&(rows.length<2||!confirm('检测到逗号分隔的数据，转换为表格？取消将保留纯文本。')))return null;
  return ['',grid(rows),''];
}
export function widths(g){
  return g.cols.map((v,j)=>v||Math.min(310,Math.max(66,...g.rows.map(r=>
    26+Array.from(r[j].replace(/〔ITM-\d+｜([^〕]+)〕/g,'$1')).reduce((a,c)=>a+(c.charCodeAt(0)>255?13:7.4),0)))));
}

