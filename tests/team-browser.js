
(async()=>{
  const output=document.createElement('output');
  output.id='workbench-check';
  document.body.append(output);
  const fail=e=>output.textContent = 'FAIL '+e+' '+calls.join(',')+' '+document.querySelector('#sync-state')?.textContent.replaceAll('\n',' ');
  window.onerror=fail;
  window.onunhandledrejection=e=>fail(e.reason);
  const assert=(v,msg)=>{if(!v)throw Error(msg)};
  const wait=async fn=>{
    for(let i=0;i<15000;i++){
      if(fn()) return fn();
      // Let IndexedDB and WebCrypto progress between checks under Edge virtual time.
      await new Promise(r=>{
        const channel=new MessageChannel();
        channel.port1.onmessage=()=>{channel.port1.close();channel.port2.close();r();};
        channel.port2.postMessage(null);
      });
    }
    throw Error(String(fn).slice(0,120));
  };
  const sel=s=>document.querySelector(s);
  const admin=testRole==='Admin';
  const grants=testRole==='Editor'?['shipping','boss']:[];
  if (window.testNoStore) Object.defineProperty(window,'indexedDB',{value:undefined});
  let calls=[],events=[true,false].map(priority=>({task:'MOCK-T01',update:'MOCK-U02',id:String(priority),priority,label:'追加动态',at:new Date().toISOString(),actor:{name:'管理员',avatar:'penguin'}}));
  const url='https://script.google.com/macros/s/MockDeployment/exec';
  if(admin)localStorage.setItem('pm-workbench.connection.v1',JSON.stringify({url,token:'test',spreadsheetId:'MockSpreadsheet',driveRootId:'MockRoot123'}));
  let releaseWrite;
  window.fetch=async (target,{body})=>{
    const {token,action,payload}=JSON.parse(body);
    calls.push(action);
    let data={ok:true};
    if (action==='teamLogin') data.member={id:'uid1',name:'Demo',role:testRole,grants,project:'*',session:'session-test',email:'demo@example.com'};
    else {
      assert(token===(admin?'test':'session-test'),'credential leak');
      const person={Contact_ID:'CNT-099',Contact_Name:'演示联系人',Partner_Name:'样例公司',Shipping_Address:'杭州市滨江区样例街1168号',Role_Title:'FAE',Phone:'000-TEST',stamp:'01234567890123456789'};
      if(action==='contactCatalog'){
        const {Phone,stamp,Shipping_Address,...entry}=person;
        data.contacts=[admin||grants.includes('shipping')?{...entry,Shipping_Address,hasPhone:!!Phone}:entry];
      }
      if(['contactDetail','contactHistory'].includes(action))assert(admin||grants.includes('shipping'),'shipping permission required');
      if(action==='contactDetail')data.contact=person;
      if(action==='contactHistory')data.cards={[payload.keys[0]]:person};
      if(action==='itemLocation'){
        assert(payload.id==='ITM-999','wrong material');
        data.url='https://docs.google.com/spreadsheets/d/Mock123/edit#gid=123&range=A42:J42';
      }
      if(action==='itemCatalog')data.items=[{Item_ID:'ITM-999',Item_Name:'验证组件',Alias_Names:'测试别名',Part_Number:'DEMO-990',Status:'Active'}];
      if(action==='sendReminder'){
        assert(payload.remindPurpose==='请反馈'&&payload.remindNote==='verify','missing note');
        assert(payload.Task_ID==='MOCK-T01'&&payload.remindIds.join()==='admin','bad audience');
        assert(Boolean(payload.Update_ID)===(calls.filter(a=>a==='sendReminder').length===2),'wrong target');
      }
      if(action==='markActivity'){
        assert(payload.ids.length===1&&payload.ids[0]===String(payload.confirm),'wrong acknowledgment');
        events=events.filter(e=>!payload.ids.includes(e.id));
      }
      if(action==='createUpdate'){
        const req=JSON.parse(body);
        const version=req.client_request_id;
        const row={...payload,Update_ID:'U-'+version,Created_At:new Date().toISOString()};
        data.delta={before:'initial',version,rows:[{table:'Update_Log',row}]};
        await new Promise(resolve=>releaseWrite=resolve);
      }
      if(action==='getBootstrapData'){
        data.syncVersion='initial';
        if(testRole==='Editor')data.activity={guide:{myDri:'验证小组',pins:[],waits:[]},events,people:[{id:'admin',name:'管理员',project:'*',role:'Admin',avatar:'penguin'}],sent:[]};
        const {mockSnapshot}=await import(new URL('src/mock.js',document.baseURI));
        Object.assign(data,mockSnapshot(),{schemaVersion:'1.2',teamEnabled:true,taskBossAttention:true});
        if(testRole==='Editor')data.data.Update_Log.find(row=>row.Update_ID==='MOCK-U02').Owner_Member_ID='uid1';
      }
      if(action==='teamAdd')assert(payload.avatar==='seal'&&payload.digest?.length===64&&!payload.token,'digest');
      if(action==='teamEdit')assert(payload.id==='demo'&&payload.role==='Editor'&&payload.expected===0&&!payload.avatar,'edit fields');
      if(action==='teamRotate')assert(payload.digest?.length===64&&!payload.token,'rotate');
      data.policyVersion=1;data.memberEditing=true;data.avatarPicker=true;
      data.members=[{id:'demo',enabled:true,role:action==='teamEdit'?'Editor':'Viewer',email:'member@example.com',name:'M',avatar:action==='teamList'?'panda':'seal',project:'*'}];
    }
    return new Response(JSON.stringify(data));
  };
  try {
    if(!admin){
      const input=await wait(()=>sel('[name=memberKey]'));
      input.value='PM2.MockDeployment.'+'f'.repeat(64);
      input.form.requestSubmit();
    }
    output.textContent='waiting';
    setInterval(()=>{if(!output.textContent.startsWith('PASS') && !output.textContent.startsWith('FAIL'))output.textContent=output.textContent.split('|')[0]+'|'+sel('#mode').dataset.kind+'|'+calls.join(',');},1000);
    await wait(()=>!window.testNoStore?sel('#mode').dataset.kind==='live':sel('[data-record-task]') || document.getElementById('projects').textContent.includes('ALPHA'));
    if(admin){
      output.textContent='settings';
      sel('#open-settings').click();
      assert(!sel('#team-manage').hidden,'missing admin');
      sel('#team-manage').click();
      const form=sel('dialog[open] [name=email]').form;
      form.elements.name.value='Demo';form.elements.email.value='demo@example.com';form.elements.project.value='*';
      await wait(()=>!form.querySelector('[type=submit]').disabled);
      assert(form.querySelector('[name=avatar][value=panda]:disabled')&&form.querySelector('[name=avatar][value=seal]:enabled'),'avatar availability');
      form.querySelector('[value=seal]').click();
      form.requestSubmit();
      output.textContent='creating';
      await wait(()=>sel('dialog[open] textarea')?.value.startsWith('PM2.'));
      assert(calls.includes('teamAdd'),'no creation');
      window.confirm=()=>true;
      sel('.team-card button').click();
      const editor=sel('.team-editor');
      assert(editor.elements.role.value==='Viewer'&&!editor.querySelector('[name=avatar]'),'existing profile');
      editor.elements.role.value='Editor';
      editor.requestSubmit();
      await wait(()=>calls.includes('teamEdit')&&sel('.team-scope').textContent.includes('编辑'));
      sel('.team-card button').click();
      sel('.team-editor button').click();
      await wait(()=>calls.includes('teamRotate')&&sel('.team-admin textarea').value.startsWith('PM2.'));
    } else {
      const task=await wait(()=>sel('[data-record-task] .text-button'));
      if(testRole==='Editor'){
        await wait(()=>calls.includes('itemCatalog'));
        { const ui=await import(new URL('src/ui.js',document.baseURI));
        const modal=document.createElement('dialog');
        const {input:editor,wrapper}=ui.field('客观事实','Fact',{type:'textarea'});
        const referenceForm=document.createElement('form');
        referenceForm.append(wrapper);modal.append(referenceForm);document.body.append(modal);modal.showModal();
        editor.value='测试 #demo990 后文';editor.setSelectionRange(11,11);
        editor.dispatchEvent(new Event('input',{bubbles:true}));
        const itemOption=await wait(()=>modal.querySelector('.item-option'));
        const hasItemMetadata=node=>['料号：ITM-999','图号：DEMO-990','别名：测试别名']
          .every(label=>node.textContent.includes(label));
        assert(hasItemMetadata(itemOption),'material suggestion metadata');
        editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
        assert(editor.value==='测试 〔ITM-999｜验证组件〕 后文','item insertion '+editor.value);
        const material='〔ITM-999｜验证组件〕';
        assert(wrapper.querySelector('.pg-reference-material')?.textContent==='验证组件','material name only in editor');
        const nativeValue=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value');
        assert(nativeValue.get.call(editor)==='测试 验证组件 后文','native editor contains only the name');
        assert(new FormData(referenceForm).get('Fact')===editor.value,'submission retains material reference');
        const mirror=wrapper.querySelector('.pg-reference-mirror');
        const referenceStyle=getComputedStyle(mirror),inputStyle=getComputedStyle(editor);
        assert(referenceStyle.color===inputStyle.color && referenceStyle.fontFamily===inputStyle.fontFamily &&
          referenceStyle.fontSize===inputStyle.fontSize && referenceStyle.lineHeight===inputStyle.lineHeight &&
          inputStyle.webkitTextFillColor==='rgba(0, 0, 0, 0)','reference text and background share one paint layer');
        editor.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
        assert(mirror.hidden && getComputedStyle(editor).webkitTextFillColor!=='rgba(0, 0, 0, 0)','native IME rendering');
        editor.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
        assert(!mirror.hidden,'restore reference paint after composition');
        editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',isComposing:true,bubbles:true}));
        assert(editor.selectionStart===editor.selectionEnd,'composition leaves the caret alone');
        editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',bubbles:true}));
        assert(editor.value.slice(editor.selectionStart,editor.selectionEnd)===material,'whole reference selected for deletion');
        const stored=editor.value;
        editor.dispatchEvent(new InputEvent('beforeinput',{inputType:'deleteContentBackward',bubbles:true,cancelable:true}));
        nativeValue.set.call(editor,'测试  后文');
        editor.dispatchEvent(new InputEvent('input',{inputType:'deleteContentBackward',bubbles:true}));
        assert(editor.value==='测试  后文','delete removes whole material reference');
        editor.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true}));
        assert(editor.value===stored&&new FormData(referenceForm).get('Fact')===stored,'undo restores the full reference');
        const preview=ui.el('p',editor.value);modal.append(preview);
        preview.querySelector('.item-ref').click();
        assert(hasItemMetadata(modal.querySelector('.item-menu')),'material card metadata');
        const menu=modal.querySelector('.item-menu'), previousOpen=window.open, urls=[];
        assert(!/复制编号|复制料号/.test(menu.textContent)&&menu.textContent.includes('复制名称'),'copy actions');
        try{
          window.open=url=>{urls.push(url);return null;};
          [...menu.querySelectorAll('button')].find(b=>b.textContent.includes('查看物料')).click();
          assert(!urls.length,'opened blank before lookup');
          const link=await wait(()=>menu.querySelector('a'));
          assert(urls.length===1&&urls[0]===link.href&&link.href.endsWith('&range=A42:J42'),'wrong fallback');
        }finally{window.open=previousOpen;}
        editor.value='收件 ##杭州 样例 1168';editor.dispatchEvent(new Event('input',{bubbles:true}));
        const shippingAction=await wait(()=>modal.querySelector('.shipping-action:not([hidden]):enabled'));
        const shipShortcut=()=>editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true,cancelable:true}));
        shippingAction.hidden=true;
        const callsBeforeShortcut=calls.length;
        shipShortcut();
        assert(calls.length===callsBeforeShortcut&&!editor.value.includes('CNT-099@'),'hidden shipping action must not run');
        shippingAction.hidden=false;
        const originalConfirm=window.confirm;
        window.confirm=()=>true;
        shipShortcut();
        await wait(()=>editor.value.includes('CNT-099@'));
        window.confirm=originalConfirm;
        assert(wrapper.querySelector('.pg-reference-contact'),'shipping reference in editor');
        assert(!editor.value.includes('000-TEST')&&!editor.value.includes('1168'),'private contact text');
        const card=ui.el('p',editor.value);modal.append(card);
        const shippingChip=card.querySelector('.shipping-chip[role=button]');
        assert(shippingChip,'shipping card must be interactive for an authorized editor');
        shippingChip.click();
        await wait(()=>modal.querySelector('.shipping-info')?.textContent.includes('000-TEST'));
        editor.value='跟进 @验证小组，关联〔TASK:MOCK-T01〕';
        editor.dispatchEvent(new Event('input',{bubbles:true}));
        assert(wrapper.querySelector('.pg-reference-person')?.textContent==='@验证小组' &&
          wrapper.querySelector('.pg-reference-reference')?.textContent==='〔TASK:MOCK-T01〕','person and task reference colors');
        editor.value='#';editor.dispatchEvent(new Event('input',{bubbles:true}));
        const press=(key,extra={})=>editor.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}));
        const selected=()=>modal.querySelector('.reference-tabs [aria-pressed=true]')?.textContent;
        press('ArrowRight');assert(selected()==='物料','next item category');
        press('ArrowRight');assert(selected()==='联系人','next contact category');
        press('ArrowRight');assert(selected()==='全部','cycle categories');
        press('ArrowDown');const label=modal.querySelector('.item-option[aria-selected=true]').textContent;
        press('ArrowLeft');press('ArrowRight');
        assert(modal.querySelector('.item-option[aria-selected=true]').textContent===label,'restore choice');
        press('ArrowRight',{isComposing:true});assert(selected()==='全部','IME navigation');
        press('ArrowLeft',{shiftKey:true});assert(!selected(),'selection shortcut');
        editor.value='#测试别名';editor.dispatchEvent(new Event('input',{bubbles:true}));
        assert(modal.querySelector('.item-option').textContent.includes('别名：测试别名'),'alias match');
        modal.close();modal.remove(); }
        const {markers}=await import(new URL('src/activity.js',document.baseURI));
        const parent=document.createElement('div');
        const entry={task:'T',update:'U',actor:{name:'A',avatar:'seal'},priority:true,id:'incoming',at:'2026-12-14T14:00:00Z'};
        const sent=[16,13].map(day=>({task:'T',update:'U',id:'s'+day,at:'2026-12-'+day+'T14:00:00Z',purpose:'知会',receipts:[{name:'B',at:''},{name:'C',at:''}]}));
        markers(parent,{member:{name:'M'},snapshot:{activity:{events:[entry],sent:[...sent,{...sent[0],update:''}]}}},{Task_ID:'T'},'U');
        const history=parent.querySelector('.pm-history');
        assert(parent.querySelector('.pm-meta strong').textContent==='M 知会 B、C','outgoing names');
        assert(history.querySelector('.pm-meta strong').textContent==='A 重点提醒 M','incoming names');
        assert(parent.firstChild.dataset.eventId==='s16'&&!history.open&&history.childElementCount===3,'latest only');
        assert(history.firstChild.textContent.includes('1 条待我确认')&&history.querySelector('.pm-face'),'missing pending');
        history.querySelector('summary').click();
        assert(history.open && history.children[1].dataset.eventId==='incoming','sorted history');
        sel('#guide-help').click();
        assert(sel('.help-list details'),'missing guide');
        sel('.help-list').closest('dialog').close();
        sel('.quick-view').value='mine';
        sel('.quick-view').dispatchEvent(new Event('change'));
        assert(!sel('[data-record-task="MOCK-T02"]'),'member filter');
        sel('.pm-filter[aria-pressed]').click();
        sel('.pm-title .text-button').click();
        await wait(()=>sel('.pm-marker.gold'));
        // Edge virtual time advances timers independently of compositor animations.
        for(const a of sel('.task-drawer').getAnimations()) if(a.animationName==='drawer-in') a.finish();
        await new Promise(resolve=>setTimeout(resolve,1500));
        assert(events.some(e=>e.priority),'auto confirmed');
        if(events.some(e=>!e.priority)){
          const row=sel('.pm-marker:not(.gold)');
          row.scrollIntoView({block:'center'});
          await new Promise(resolve=>setTimeout(resolve,1800));
          const r=row.getBoundingClientRect();
          assert(!events.some(e=>!e.priority),'ordinary still unread '+[r.x,r.y,r.width,r.height,document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.outerHTML.slice(0,85)]);
        }
        sel('.pm-marker.gold button').click();
        await wait(()=>!sel('.pm-marker.gold'));
        for(const group of ['.drawer-task-actions','.update-tools']){
          const invite=sel(group+' .pm-invite');
          assert(invite?.offsetWidth,'hidden reminder');
          invite.click();
          const strip=document.getElementById(invite.getAttribute('aria-controls'));
          assert(strip.previousElementSibling.contains(invite)&&!sel('.pm-invite-dialog'),'not inline');
          invite.click();
          assert(strip.inert,'cannot collapse');
          invite.click();
          const target=strip.querySelector('label input');
          assert(target?.offsetWidth&&!strip.inert&&strip.querySelector('.pixel-face'),'recipient hidden');
          target.click();
          const purpose=strip.querySelector('[name=remindPurpose]');
          assert(purpose.offsetWidth,'message fields not shown');
          purpose.value='请反馈';
          strip.querySelector('[name=remindNote]').value='verify';
          const send=strip.querySelector('.primary');
          send.click();send.click();
          await wait(()=>strip.inert||!strip.isConnected);
        }
        assert(calls.filter(a=>a==='sendReminder').length===2&&!calls.includes('editUpdate')&&!calls.includes('updateTask'),'unexpected writes');
        const edit=sel('.update-pencil');
        assert(edit,'editor must be able to edit their own update');
        edit.click();
        assert(sel('dialog[open] .pm-picker[open] input[name=remindIds]'),'missing picker');
        const editor=sel('.update-editor'),modal=editor.closest('dialog');
        const bounds=modal.getBoundingClientRect();
        const save=editor.querySelector('[type=submit]');
        assert(modal.scrollWidth<=modal.clientWidth+1,'editor overflow');
        assert(save.getBoundingClientRect().bottom<=bounds.bottom,'save outside dialog');
        assert(editor.elements.Fact.offsetWidth>bounds.width*.8,'narrow facts');
        assert(editor.elements.Update_Type.selectedOptions[0].textContent!=='Progress','missing translation');
        editor.elements.Fact.value='long text\\n'.repeat(100);
        modal.scrollTop=modal.scrollHeight;
        assert(modal.querySelector('h2').getBoundingClientRect().top>=modal.getBoundingClientRect().top,'header scrolled away');
        assert(editor.closest('.task-drawer')&&editor.closest('.editing-entry'),'edit must stay inside drawer');
        editor.elements.Fact.dispatchEvent(new Event('input',{bubbles:true}));
        const prevConfirm=window.confirm;window.confirm=()=>false;
        const escape=()=>editor.elements.Fact.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
        escape();assert(editor.isConnected,'dirty edit protected');
        window.confirm=()=>true;escape();window.confirm=prevConfirm;
        assert(modal.open&&!editor.isConnected,'cancel should keep drawer');
        const append=[...sel('.drawer-task-actions').querySelectorAll('button')].find(b=>b.textContent==='追加动态');
        append.click();
        const compact=sel('.inline-update .compact-update');
        assert(compact && compact.querySelector('.pm-picker[open] label')?.offsetWidth,'reminders visible');
        assert(compact.scrollWidth<=compact.clientWidth+2,'member drawer overflow');
        assert(compact.offsetHeight<670,'initial editor height '+compact.offsetHeight);
        {
          const fact=compact.elements.Fact;
          const {clipboardBlocks}=await import(new URL('src/gridCodec.js',document.baseURI));
          const mixed=clipboardBlocks({getData:k=>k==='text/html'?'<p>说明</p><table><tr><td colspan="2">进度</td></tr><tr><td>A</td><td>20%</td></tr></table><p>结束</p>':''});
          assert(mixed[0]==='说明'&&mixed[1].rows[0][1]===''&&mixed[2]==='结束','mixed Word paste');
          assert(clipboardBlocks({getData:()=>''})===null,'image must pass through');
          const paste=(t,text,html='')=>{
            const data=new DataTransfer();data.setData('text/plain',text);
            if(html)data.setData('text/html',html);
            const ev=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});
            t.dispatchEvent(ev);assert(ev.defaultPrevented,'unhandled grid');
          };
          fact.value='前文后文';fact.setSelectionRange(2,2);
          paste(fact,'X\tY\n1\t2','<table><tr><th>物料</th><th>数量</th></tr><tr><td>DEMO-990</td><td>002</td></tr></table>');
          const grid=compact.querySelector('.pm-grid');
          assert(grid&&grid.querySelectorAll('.pg-input').length===4&&fact.value.includes('002'),'HTML grid');
          assert(compact.scrollWidth<=compact.clientWidth+3,'overflow after paste '+compact.scrollWidth);
          const click=(box,label)=>[...box.querySelectorAll('button')].find(b=>b.textContent===label).click();
          click(grid,'一键关联');
          assert(fact.value.includes('ITM-999'),'binding');
          click(grid,'放大编辑 ↗');
          const dialog=sel('.pg-dialog');
          assert(dialog.open,'zoom');
          const drag=(css,dx,dy)=>{
            const grip=grid.querySelector(css);
            grip.setPointerCapture=()=>{};
            grip.dispatchEvent(new PointerEvent('pointerdown',{clientX:20,clientY:20}));
            grip.dispatchEvent(new PointerEvent('pointermove',{clientX:20+dx,clientY:20+dy}));
            grip.dispatchEvent(new PointerEvent('lostpointercapture'));
          };
          drag('.pg-grip.x',20,0);drag('.pg-grip.y',0,36);drag('.pg-grip.all',-53,0);
          assert(['cols','heights','scale'].every(k=>fact.value.includes(k)),'resize persistence '+fact.value);
          click(dialog,'完成编辑');await new Promise(r=>setTimeout(r,100));
          click(grid,'更多 ⋯');click(grid,'下方加行');click(grid,'右侧加列');
          assert(grid.querySelectorAll('textarea').length===9,'rows/cols');
          click(compact,'撤销');assert(compact.querySelectorAll('.pg-input').length===6,'undo');
          click(compact,'重做');assert(compact.querySelectorAll('.pg-input').length===9,'redo');
          const tail=compact.querySelectorAll('.pg-paragraph')[1];tail.setSelectionRange(0,0);
          paste(tail,'A\tB\n1\t2');
          const saved=new FormData(compact).get('Fact');
          assert(saved.startsWith('前文')&&saved.endsWith('后文')&&compact.querySelectorAll('.pm-grid').length===2,'text preservation');
          fact.value=saved;fact.dispatchEvent(new Event('input',{bubbles:true}));
          assert(compact.querySelectorAll('.pm-grid').length===2&&compact.querySelector('.pg-input').value==='物料','reopen');
          const {el}=await import(new URL('src/ui.js',document.baseURI));
          const read=el('p',saved);assert(read.querySelectorAll('table').length===2&&read.querySelector('.item-ref'),'readonly grid');
          window.confirm=()=>true;
        }
        [...compact.querySelectorAll('button')].find(b=>b.textContent==='取消编辑').click();
        if(!window.testNoStore){
          sel('.pm-filter[aria-pressed=true]')?.click();
          sel('.quick-view').value='all';sel('.quick-view').dispatchEvent(new Event('change'));
          [...sel('.drawer-task-actions').querySelectorAll('button')].find(b=>b.textContent==='追加动态').click();
          const form=sel('.inline-update form');
          form.elements.Fact.value='延迟应答验证';
          form.elements.Fact.dispatchEvent(new Event('input',{bubbles:true}));
          const reads=calls.filter(a=>a==='getBootstrapData').length;
          form.requestSubmit();
          await wait(()=>releaseWrite&&sel('.update-entry .local-sync-badge'));
          assert(sel('.task-details').textContent.includes('延迟应答验证'),'pending preview missing');
          assert(sel('tr[data-record-task] [data-sync="pending"]'),'pending row missing');
          releaseWrite();
          await wait(()=>!sel('.update-entry .local-sync-badge')&&sel('#mode').dataset.kind==='live');
          assert(calls.filter(a=>a==='getBootstrapData').length===reads,'unexpected full refresh');
          assert([...document.querySelectorAll('.update-entry')].filter(n=>n.textContent.includes('延迟应答验证')).length===1,'duplicated or missing update');
        }
      } else task.click();
      const star=sel('.drawer-task-actions .attention-star');
      assert(!localStorage.getItem('pm-workbench.connection.v1'),'persisted credentials');
      if(testRole==='Viewer')assert(!star&&!sel('.pm-invite')&&!sel('.update-pencil'),'read only');
      else if(window.testNoStore){
        star.click();
        await new Promise(r=>setTimeout(r,300));
        assert(!calls.includes('updateTask') && sel('#sync-state').textContent.includes('浏览器存储'),'unsafe write without local queue');
      } else {star.click();await wait(()=>calls.includes('updateTask'));}
    }
    if(!output.textContent.startsWith('FAIL'))output.textContent='PASS '+testRole;
  } catch(e){fail(e.stack?.replaceAll('\n',' ')||e.message);}
})();
