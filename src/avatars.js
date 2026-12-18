import { el } from './ui.js';

// Each row encodes the left half of a 20px sprite, mirrored around its nose.
const animals = {
  panda:['熊猫','#b6dbc8','#403b4b','#b5bbce',[
    '  ###',' #####',' ##aa####',' ###wwwwww','  #wwwwwww',' #www##www',' #ww####ww',
    '#ww##w##ww','#ww#####ww','#ww####w##','#wppwwwww#',' #wwwwww#w','  #sswwwww','   ##sswww','     #####']],
  redPanda:['小熊猫','#ffe3a9','#de602b','#983924',[
    ' ##',' #a##',' #wwa#####',' #w#aaasaa',' #waaaaaaa',' #aawwwaaa',' #awwwaaaa',
    '#aaaa##aaa','#aasaw#aww','#wass##ww#','#wwasswwww',' #wwwwww#w','  #wwwwwww','   ##sswww','     #####']],
  rabbit:['兔子','#f5cbd9','#fff9ed','#d9c4ca',[
    '   ###','  #aaa#','  #apa#','  #apa#','  #apa#','  #apa#','   #aa####','   #aaaaaa','  #aaaaaaa',
    ' #aaaa#aaa',' #aaaa#aaa',' #appaaaap',' #aaaaaa#a','  #saaaaaa','   ##ssaaa','     #####']],
  dolphin:['海豚','#bde7eb','#589fd9','#3168aa',[
    '         ####','          #aa#','        ###aa####','      ##aaaaaaaaa#',
    '     #aawwwaaaaaaa#','    #aaaaaaaaaaaaaa#','   #aaaa##aaaaaaaaaa#',
    '   #aaaaw#aaaaaaaaaa#',' ###aaappaaaaassaaaa#',' #aaaaaaaawww#saaaass#',
    ' #wwwwwwwwwwww#aaa#ss#','  ########wwwww#as#s#','          ###www###s#','             ##www##','               ###']],
  seal:['海豹','#d5e5fa','#edf3f6','#a9bdd3',[
    '     #####','   ##aaaaa','  #aaaaaaa','  #aaawaaa',' #aaaaaaaa',' #aaa##aaa',' #aaaw#aaa',
    ' #appwww##','###wwwwww#',' #a##www#w','##swwwwwww','  #sswwwww','   ##sswww','     #####']],
  cat:['橘猫','#bee3db','#ffa852','#c66732',[
    ' ##',' #a##',' #apa## ##',' #appa##as',' #aaaaaaas',' #aaaaaaas',' #saaaaaaa',
    ' #aaa##aaa',' #saa##aaa',' #appawww#','##awwwwww#',' #wwwaww#w','##wwwwwwww','  ##wwwwww','    ######']],
  frog:['青蛙','#f9e3ac','#88c859','#579342',[
    '   ####','  #wwww#',' #ww##ww##',' #ww##wwaa',' #awwwwaaa',' #aaaaaaaa',
    '#aaaaaaa#a','#appaaaaaa','#aaa#aaaaa','#wwwa#####',' #wwwwwwww','  #swwwwww','   ##sswww','     #####']],
  koala:['考拉','#e4d6f6','#a2afc4','#7486a2',[
    '  ###  ###',' #aaa##aaa','#aww#aaaaa','#aw#aaaaaa','#as#aaaaaa',' ##aaa#aaa',
    '  #aaa#a##','  #appwa#w','  #aaww###','  #aaww###','  #sawww##','   #swwwww','    ##wwww','      ####']],
  tiger:['老虎','#c6dff7','#ffaf36','#da7228',[
    '  ###',' #aaa# ###',' #app##aaa',' #aa#aaa##','  #aaaaaaa',' #aaa#aa##',' ###aaaaaa',
    ' #aaa##aaa','###aa##aaa','#aaaaawww#','###ppwwww#','#aawwwwww#',' #awwww##w','  #swwwwww','   ##sswww','     #####']],
  chick:['小鸡','#f7cfd0','#ffdc53','#f38b27',[
    '       ##','       #a#','     ###aa','   ##aaaaa','  #aaaaaaa',' #aaaaaaaa',' #aaaaaaaa',
    '#aaaa##aaa','#aaaa##a##','#aappaa#ss','#aaaaaaa#s',' #aaaaaaaa','  #aawwwww','   ##wwwww','     #####']],
  penguin:['企鹅','#f8da91','#344763','#ec952e',[
    '     #####','   ##aaaaa','  #aaaaaaa','  #aawwwaa',' #aawwwwwa',' #awwwwwww',' #aww##www',
    ' #awww#www',' #appwwwss',' #awwwwwws',' #awwwwwww','  #awwwwww','  ##awwwww','    ######']],
  ox:['老黄牛','#c5dfae','#e1a344','#9f5e2c',[
    '  #','  #w#  ###','  #ww##sas','   #ww#aaa',' ###aaaaaa','#saa#aaaaa',' #ss#aaaaa','  ##aa#aaa',
    '   #aa#aaa','   #aawwww','   #awpppp','   #wpp#pp','   #wpp#pp','    #wpppp','     #####']]
};
export function avatarKey(profile) {
  if (!profile) return 'penguin';
  if (Object.hasOwn(animals,profile.avatar)) return profile.avatar;
  return profile.name?.trim().toLowerCase()==='juary_personal' ? 'ox' : 'panda';
}

export function avatar(profile) {
  const key=avatarKey(profile);
  const [name,background,a,s,rows]=animals[key];
  const colors={'#':'#272337',w:'#fffdf6',p:'#ff9894',a,s};
  const canvas=el('canvas','','pixel-face');
  canvas.width=canvas.height=24;
  canvas.dataset.avatar=key;
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',name);
  const c=canvas.getContext('2d');
  c.fillStyle=background;c.fillRect(0,0,24,24);
  rows.forEach((row,y)=>[...row].forEach((v,x)=>{
    if(!colors[v])return;
    c.fillStyle=colors[v];
    for(const col of (key==='dolphin'?[x]:[x+2,21-x])) c.fillRect(col,Math.floor((24-rows.length)/2)+y,1,1);
  }));
  return canvas;
}

export function avatarPicker() {
  const group=el('fieldset','','avatar-picker');
  group.append(el('legend','成员头像 · 创建后不可更改'));
  for(const key of ['panda','redPanda','rabbit','dolphin','seal','cat','frog','koala','tiger','chick']){
    const label=el('label'), radio=el('input');
    radio.type='radio';radio.name='avatar';radio.value=key;
    radio.defaultChecked=key==='panda';
    const face=avatar({avatar:key});
    face.setAttribute('aria-hidden','true');
    label.append(radio,face,el('span',animals[key][0]));
    group.append(label);
  }
  return group;
}

export function renderIdentity(current) {
  const host=document.getElementById('identity');
  const profile=current.config?.profile;
  const name=profile?.name || '管理员';
  const role=profile ? (profile.role==='Editor'?'编辑成员':'只读成员') : '工作台管理员';
  const key=JSON.stringify([current.config!=null,name,role,avatarKey(profile)]);
  if(host.dataset.identity===key)return;
  host.dataset.identity=key;
  host.hidden=!current.config;
  host.title=name+' · '+role;
  const copy=el('div');
  copy.append(el('strong',name),el('small',role));
  host.replaceChildren(avatar(profile),copy);
}

