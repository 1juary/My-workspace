import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {pmBlocks,grid,markdown,delimited,clipboardBlocks,mailGrid} from '../src/gridCodec.js';
test('TSV, CSV, quotes, multiline, leading zeros, blank values',()=>{
  assert.deepEqual(delimited('A\tB\tC\r\n001\t"abc\n""x"""\t\r\n','\t'),[['A','B','C'],['001','abc\n"x"','']]);
  assert.deepEqual(delimited('"a,a",b\n3,4',','),[['a,a','b'],['3','4']]);
  assert.equal(delimited('one\na,b',','),null);
});
test('grid metadata, escapes and multiple paragraphs are reversible',()=>{
  const g=grid([['物料','日期','数量'],['〔ITM-031｜鱼眼〕','a|b\\c\n<br>&lt;','002']]);
  g.scale=130;g.cols=[120,90,90];g.heights=[38,92];g.header=false;
  const md=markdown(g);
  assert.deepEqual(pmBlocks('正文\n\n'+md+'\n中间\n'+md+'\n结束'),['正文\n',g,'中间',g,'结束']);
  assert.ok(!pmBlocks('普通文字|而已')[1]);
  assert.throws(()=>grid([Array(65).fill('x')]));
});
test('GAS email tables match preview, escape HTML and respect size limits',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(readFileSync('gas/Code.gs','utf8'),ctx);
  const value=markdown(grid([['A','B'],['<script>','001']]));
  const safe=x=>x.replace(/</g,'&lt;');
  assert.equal(mailGrid(value,safe,500),ctx.mailGrid(value,safe,500));
  const html=ctx.mentionEmailHtml_({title:'demo',updates:[{date:'2026-12-01',fact:value}]},'','',{},4500);
  assert.match(html,/&lt;script&gt;/);assert.match(html,/table-layout:fixed/);
  assert.doesNotMatch(html,/<script>|pm-grid:/);
  assert.doesNotMatch(mailGrid(value,safe,10),/---/);
});
test('clipboard recognizes markdown and TSV without changing prose',()=>{
  const parse=s=>clipboardBlocks({getData:k=>k==='text/plain'?s:''});
  assert.equal(parse('文字'),null);
  assert.equal(parse('A|B\n---|---\n1|2')[1].rows[1][0],'1');
  assert.equal(parse('A\tB\n1\t2')[1].rows[1][1],'2');
});
