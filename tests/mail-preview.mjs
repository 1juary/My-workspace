import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {previewMail} from '../src/mailPreview.js';
const draft=Object.freeze({includeImages:true,fullHistory:true,extraHistoryIds:['U2'],includeResources:true});
const calls=[];
const call=(action,r)=>{assert.equal(action,'previewStaticMail');calls.push(r);return {html:'ok'}};
assert.equal((await previewMail(draft,5,call)).separate,true);
assert.deepEqual(calls.pop(),{...draft,includeImages:false});
assert.equal((await previewMail(draft,1,call)).separate,false);
assert.equal(calls.pop(),draft);
for(const code of ['TIMEOUT','NETWORK','BAD_JSON','DENIED']){
  const run=active=>previewMail(draft,2,(a,r)=>{if(r.includeImages)throw Object.assign(Error(code),{code});return call(a,r)},()=>active);
  await assert.rejects(run(false));
  if(code==='DENIED')await assert.rejects(run(true));
  else assert.equal((await run(true)).separate,true);
}
const script=readFileSync(new URL('../tools/mail-image-fix.html',import.meta.url),'utf8').split('<script>')[1].split('const field=')[0];
const patch=vm.runInNewContext(script+';patch');
const source='function staticMail_(htmlBody,fullHistory){return {htmlBody,inlineImages:{one:1,two:2}}}';
assert.throws(()=>patch(''));
assert.throws(()=>patch(patch(source)));
const render=vm.runInNewContext(patch(source)+';staticMail_');
const img='<img src="cid:one">', second="<img width='100' src='cid:two'>", links='<a href="folder">📁</a><a href="doc">资料</a><a href="url"><img src="https://example.org"></a>';
assert.equal(render(img).htmlBody,img);
assert.equal(render('<a href="page">'+img+'</a>'+links+'<a href="other">'+second+'</a>').htmlBody,img+links+second);
