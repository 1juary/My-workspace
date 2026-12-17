// Browser-only A4 writer. Each used glyph is stored once as a Type 3 stencil.
// ToUnicode keeps text searchable even on a reader without installed CJK fonts.
const enc=new TextEncoder();
const hex=(n,length=2)=>n.toString(16).padStart(length,'0');
const rgb=color=>color.match(/../g).map(x=>(parseInt(x,16)/255).toFixed(3)).join(' ');
const num=n=>Number(n.toFixed(3));
const ref=id=>id+' 0 R';
function unicode(c){
  let value='';
  for(let i=0;i<c.length;i++)value+=hex(c.charCodeAt(i),4);
  return value;
}
// Encode long empty runs around the glyph; PDF run lengths are capped at 128.
function maskHex(bytes){
  let result='';
  for(let i=0;i<bytes.length;){
    if(!bytes[i]){
      let n=1;
      while(n<128 && bytes[i+n]===0)n++;
      if(n>1){result+=hex(257-n)+'00';i+=n;continue;}
    }
    const begin=i++;
    while(i<bytes.length && i-begin<128 && (bytes[i]||bytes[i+1]))i++;
    result+=hex(i-begin-1);
    for(let j=begin;j<i;j++)result+=hex(bytes[j]);
  }
  return result+'80';
}
function stream(dict,body){
  const bytes=typeof body==='string'?enc.encode(body):body;
  return new Blob(['<< '+dict+' /Length '+bytes.length+' >>\nstream\n',bytes,'\nendstream']);
}

export function archivePdf(){
  const objects=[null,null,null],pages=[],glyphs=new Map(),fonts=[];
  const object=body=>objects.push(body)-1;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  function setFont(style){
    ctx.font=(style==='bold'||style==='mono'?'700 ':'')+'88px '+(style==='mono'?
      '"JetBrains Mono",Consolas,Monaco,"Microsoft YaHei",monospace':
      'Inter,Arial,"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif');
  }
  function glyph(c,style='regular'){
    const key=style+':'+c;
    if(glyphs.has(key))return glyphs.get(key);
    setFont(style);
    let font=fonts.at(-1);
    if(!font||font.list.length===240){
      font={name:'F'+fonts.length,id:object(null),list:[]};
      fonts.push(font);
    }
    const g={c,style,font,index:font.list.length+1,width:Math.round(ctx.measureText(c).width*1000/88)};
    font.list.push(g);
    glyphs.set(key,g);
    return g;
  }
  function writeFont(font){
    const {list,id}=font;
    const chars=list.map(g=>{
      ctx.clearRect(0,0,128,128);
      setFont(g.style);
      ctx.fillText(g.c,12,99);
      const data=ctx.getImageData(0,0,128,128).data;
      const mask=new Uint8Array(2048);
      for(let i=3;i<data.length;i+=32){
        let bits=0;
        for(let j=0;j<8;j++)if(data[i+4*j]>=112)bits|=128>>j;
        mask[(i-3)/32]=bits;
      }
      const shape=g.width+' 0 d0\nq 1454.545 0 0 1454.545 -136.364 -329.545 cm\n'+
        'BI /W 128 /H 128 /IM true /BPC 1 /D [1 0] /F [/AHx /RL] ID\n'+maskHex(mask)+'>\nEI\nQ';
      return '/g'+g.index+' '+ref(object(stream('',shape)));
    });
    let cmap='/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n'+
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n'+
      '/CMapName /PMUnicode def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange\n';
    for(let i=0;i<list.length;i+=100){
      const chunk=list.slice(i,i+100);
      cmap+=chunk.length+' beginbfchar\n'+chunk.map(g=>'<'+hex(g.index)+'> <'+unicode(g.c)+'>').join('\n')+'\nendbfchar\n';
    }
    cmap+='endcmap CMapName currentdict /CMap defineresource pop end end';
    objects[id]='<< /Type /Font /Subtype /Type3 /FontBBox [-140 -330 1320 1130] /FontMatrix [0.001 0 0 0.001 0 0] '+
      '/CharProcs << '+chars.join(' ')+' >> /Encoding << /Type /Encoding /Differences [1 '+list.map(g=>'/g'+g.index).join(' ')+'] >> '+
      '/FirstChar 1 /LastChar '+list.length+' /Widths ['+list.map(g=>g.width).join(' ')+'] /Resources << >> /ToUnicode '+ref(object(stream('',cmap)))+' >>';
  }
  function page(){
    const p={ops:[],links:[],images:new Set()};
    pages.push(p);
    return p;
  }
  const width=(c,size,style)=>glyph(c,style).width*size/1000;
  function text(p,s,x,y,size,color,url,style){
    let font,run='',start=x,advance=0;
    function flush(){
      if(run)p.ops.push('BT /'+font.name+' '+size+' Tf '+rgb(color)+' rg '+num(x)+' '+num(842-y)+' Td <'+run+'> Tj ET');
      x+=advance;advance=0;run='';
    }
    for(const c of s){
      const g=glyph(c,style);
      if(font!==g.font){flush();font=g.font;}
      run+=hex(g.index);
      advance+=g.width*size/1000;
    }
    flush();

    if(url){
      const target=[...enc.encode(url)].map(n=>hex(n)).join('');
      const rect=[start,842-y-size*.24,x,842-y+size].map(num).join(' ');
      p.links.push(ref(object('<< /Type /Annot /Subtype /Link /Rect ['+rect+'] /Border [0 0 0] /A << /S /URI /URI <'+target+'> >> >>')));
    }
    return x;
  }
  function box(p,x,y,w,h,color){
    p.ops.push(rgb(color)+' rg '+[x,842-y-h,w,h].map(num).join(' ')+' re f');
  }
  // Paths use the same top-left coordinates as text and images.
  function path(p,commands,fill,stroke,weight=1,dash=[]){
    const ops=commands.map(([op,...args])=>args.map((v,i)=>num(i%2?842-v:v)).join(' ')+' '+op);
    p.ops.push('q '+(fill?rgb(fill)+' rg ':'')+(stroke?rgb(stroke)+' RG '+num(weight)+' w ['+dash.join(' ')+'] 0 d ':'')+
      ops.join(' ')+(stroke?(fill?' B':' S'):' f')+' Q');
  }
  async function picture(blob){
    if(!/^image\/(jpeg|png|webp|gif|bmp)$/i.test(blob.type))throw Error('图片格式不可用');
    const bitmap=await createImageBitmap(blob);
    try{
      const {width:w,height:h}=bitmap;
      if(w*h>24000000)throw Error('图片尺寸过大');
      let data,filter;
      if(blob.type==='image/jpeg'){
        data=new Uint8Array(await blob.arrayBuffer());
        filter='DCTDecode';
      }else{
        const c=document.createElement('canvas');c.width=w;c.height=h;
        const gc=c.getContext('2d',{alpha:false});
        gc.fillStyle='white';gc.fillRect(0,0,w,h);gc.drawImage(bitmap,0,0);
        const rgba=gc.getImageData(0,0,w,h).data;
        const pixels=new Uint8Array(w*h*3);
        for(let i=0,j=0;i<rgba.length;i+=4){pixels[j++]=rgba[i];pixels[j++]=rgba[i+1];pixels[j++]=rgba[i+2];}
        const compressed=new Blob([pixels]).stream().pipeThrough(new CompressionStream('deflate'));
        data=new Uint8Array(await new Response(compressed).arrayBuffer());filter='FlateDecode';
      }
      const id=object(stream('/Type /XObject /Subtype /Image /Width '+w+' /Height '+h+
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /'+filter,data));
      return {id,w,h};
    }finally{bitmap.close();}
  }
  function draw(p,img,x,y,w,h){
    p.images.add(img.id);
    p.ops.push('q '+num(w)+' 0 0 '+num(h)+' '+num(x)+' '+num(842-y-h)+' cm /I'+img.id+' Do Q');
  }
  function finish(){
    fonts.forEach(writeFont);
    const resources=fonts.map(f=>'/'+f.name+' '+ref(f.id)).join(' ');
    const kids=pages.map(p=>{
      const images=[...p.images].map(i=>'/I'+i+' '+ref(i)).join(' ');
      const contents=object(stream('',p.ops.join('\n')));
      return ref(object('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << '+resources+' >> /XObject << '+images+
        ' >> >> /Annots ['+p.links.join(' ')+'] /Contents '+ref(contents)+' >>'));
    });
    objects[1]='<< /Type /Catalog /Pages 2 0 R >>';
    objects[2]='<< /Type /Pages /Count '+pages.length+' /Kids ['+kids.join(' ')+'] >>';
    const parts=[new Blob(['%PDF-1.7\n%âãÏÓ\n'])];
    let offset=parts[0].size,xref='xref\n0 '+objects.length+'\n0000000000 65535 f \n';
    for(let i=1;i<objects.length;i++){
      xref+=String(offset).padStart(10,'0')+' 00000 n \n';
      const section=new Blob([i+' 0 obj\n',objects[i],'\nendobj\n']);
      parts.push(section);offset+=section.size;
    }
    parts.push(xref+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+offset+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }
  return {pages,page,width,text,box,path,picture,draw,finish};
}
