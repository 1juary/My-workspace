import {readFileSync,writeFileSync} from 'node:fs';
import {GRANTS} from '../src/access.js';
import {MATRIX} from '../src/permissions.js';

const doc=new URL('../docs/PERMISSIONS.md',import.meta.url);
const source=readFileSync(doc,'utf8').replaceAll('\r\n','\n');
const lines=source.split('\n');
const start=lines.findIndex(s=>s.startsWith('|---|'))+1;
if(!start||!lines[start].startsWith('| '))throw Error('未找到权限表');
let end=start;
while(lines[end]?.startsWith('| '))end++;
const rows=MATRIX.map(row=>{
  if(row.length!==6)throw Error('权限表需要六列');
  return '| '+row.map(c=>Object.hasOwn(GRANTS,c)?'可授权（'+c+'）':c.replaceAll('|','&#124;')).join(' | ')+' |';
});
lines.splice(start,end-start,...rows);
const text=lines.join('\n');
if(process.argv.includes('--check')){
  if(source!==text)throw Error('权限表已变化，请执行 node scripts/permissions.mjs');
}else writeFileSync(doc,text);
