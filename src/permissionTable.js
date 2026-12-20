import {MATRIX} from './permissions.js';
import {GRANTS} from './access.js';
import {button,dialog,el} from './ui.js';

export function showRoleTable(){
  const body=el('div','','view-stack');
  const filter=el('select');
  filter.setAttribute('aria-label','按模块筛选');
  for(const name of new Set(['全部模块',...MATRIX.map(row=>row[0])]))filter.add(new Option(name,name));
  const search=el('input');
  search.type='search';
  search.placeholder='搜索操作，例如「导出」';
  search.setAttribute('aria-label','搜索权限');
  const summary=el('small','','muted');
  summary.setAttribute('role','status');
  const controls=el('div','','actions');
  controls.append(filter,search,button('重置',()=>{filter.selectedIndex=0;search.value='';render();}));
  const scroll=el('div');
  scroll.style.cssText='max-height:55vh;overflow:auto;border:1px solid #dedbd3;border-radius:6px';
  const grid=el('table');
  grid.style.cssText='width:100%;min-width:700px;border-collapse:separate;border-spacing:0;font-size:13px';
  const head=grid.createTHead().insertRow();
  for(const title of ['模块','操作','管理员','编辑成员','只读成员','说明']){
    const th=el('th',title);
    th.scope='col';
    th.style.cssText='text-align:left;position:sticky;top:0;background:#eeeae1;padding:9px;white-space:nowrap';
    head.append(th);
  }
  const rows=grid.createTBody();
  function render(){
    const term=search.value.trim().toLowerCase();
    rows.replaceChildren();
    for(const row of MATRIX){
      if(filter.selectedIndex>0&&row[0]!==filter.value)continue;
      const display=row.map(c=>Object.hasOwn(GRANTS,c)?'可授权':c);
      if(!(display.join(' ')+row.join(' ')).toLowerCase().includes(term))continue;
      const tr=rows.insertRow();
      display.forEach((value,i)=>{
        const cell=tr.insertCell();cell.textContent=value;
        cell.style.cssText='white-space:normal;padding:9px;text-align:left;border-bottom:1px solid #e9e6de;line-height:1.5';
        if(i>=2&&i<=4)cell.style.color=value==='可授权'?'#895a0c':value==='禁止'?'#827b70':'#245f51';
        if(Object.hasOwn(GRANTS,row[i]))cell.title=GRANTS[row[i]];
      });
    }
    summary.textContent=rows.rows.length+' / '+MATRIX.length+' 项操作';
    scroll.scrollTop=0;
  }
  filter.onchange=search.oninput=render;
  scroll.append(grid);
  body.append(el('p','新版权限设计对照表。可授权项需在新版 GAS 和成员管理上线后配置。此表不代表当前账号已获授权。','muted'),controls,summary,scroll);
  render();
  const modal=dialog('角色权限表',body);
  modal.style.setProperty('--sheet-width','68rem');
  modal.style.width='min(68rem,94vw)';
  search.focus();
}
