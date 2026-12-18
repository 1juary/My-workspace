// Separate reading and editing preferences so a wide editor never forces the reading layout.
export function drawerLayout(shell,signal){
  const body=document.body;
  const split=shell.classList.contains('records-drawer');
  let editing=false;
  const key=()=>editing?'pm.drawer.edit':'pm.drawer.read';
  const min=()=>editing?460:390;
  const max=()=>Math.min(1040,Math.floor(innerWidth*.55));
  function apply(custom){
    if(!split)return;
    let width=custom;
    if(width==null)try{width=Number(localStorage.getItem(key()));}catch{}
    if(!width)width=editing?Math.min(960,Math.max(600,innerWidth*.42)):Math.min(680,Math.max(440,innerWidth*.30));
    width=Math.round(Math.min(max(),Math.max(min(),width)));
    body.style.setProperty('--pm-drawer-width',width+'px');
    body.classList.toggle('drawer-hide-latest',editing||width>innerWidth*.38);
    grip.setAttribute('aria-valuenow',width);
    grip.setAttribute('aria-valuemin',min());grip.setAttribute('aria-valuemax',max());
    return width;
  }
  function persist(width){
    try{localStorage.setItem(key(),String(width));}catch{}
  }
  const grip=document.createElement('div');
  if(split){
    grip.className='drawer-resize';
    grip.setAttribute('role','separator');grip.tabIndex=0;
    grip.setAttribute('aria-orientation','vertical');
    grip.title='拖动调整宽度，双击恢复默认';
    grip.setAttribute('aria-label','调整任务抽屉宽度');
    shell.append(grip);
    grip.onpointerdown=e=>{
      if(e.button!==0)return;
      e.preventDefault();grip.setPointerCapture(e.pointerId);
      const start=shell.getBoundingClientRect().width;
      body.classList.add('drawer-resizing');
      let width;
      grip.onpointermove=p=>{width=apply(start+e.clientX-p.clientX);};
      grip.onlostpointercapture=()=>{
        grip.onpointermove=null;body.classList.remove('drawer-resizing');
        if(width)persist(width);
      };
    };
    const reset=()=>{try{localStorage.removeItem(key());}catch{}apply();};
    grip.ondblclick=reset;
    grip.onkeydown=e=>{
      if(e.key==='Enter')reset();
      else if(['ArrowLeft','ArrowRight'].includes(e.key)){
        e.preventDefault();persist(apply(+grip.getAttribute('aria-valuenow')+(e.key==='ArrowLeft'?24:-24)));
      }
    };
    window.addEventListener('resize',()=>apply(),{signal});
  }
  function mode(on){
    editing=on;
    shell.classList.toggle('drawer-editing',editing);
    body.classList.toggle('drawer-hide-latest',editing&&split);
    apply();
  }
  mode(false);return mode;
}

