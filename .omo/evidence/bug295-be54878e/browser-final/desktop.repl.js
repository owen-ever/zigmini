await (async () => {
const WEB="http://127.0.0.1:59817", ID="draft295desk", WIDTH=1440, HEIGHT=900, LABEL="desktop";

let tab=null, reference=null, owned=null, normal=null, activeBefore=null;
const check=(name,pass,detail)=>{console.log("CHECK "+JSON.stringify({name,pass:Boolean(pass),detail}));if(!pass)throw Error(name);};
const evaluate=(code)=>owned.evaluate(code);
const snapshotNow=async()=>console.log("SNAPSHOT "+(await snapshot(owned)).tree);
const action=async(name,run)=>{console.log("ACTION "+name);await run();console.log("SNAPSHOT "+(await snapshot(owned)).diff);};
const click=(selector)=>action("click "+selector,()=>owned.locator(selector).first().click());
const fill=(selector,value)=>action("fill "+selector+" "+JSON.stringify(value),()=>owned.locator(selector).first().fill(value));
const shown=(selector)=>"(()=>{const e=document.querySelector("+JSON.stringify(selector)+");return Boolean(e&&!e.hidden&&e.getClientRects().length);})()";
// Subscribe before the action. Deadlines only fail a missing event, never delay a check.
const arm=async(name,expression)=>evaluate("(()=>{const q=window.__draft295;const p=new Promise((resolve,reject)=>{let timer;const o=new MutationObserver(test);function test(){if("+expression+"){o.disconnect();clearTimeout(timer);resolve(true);}}o.observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});timer=setTimeout(()=>{o.disconnect();reject(Error("+JSON.stringify(name)+"));},20000);q.observers.push(()=>{o.disconnect();clearTimeout(timer);});test();});p.catch(()=>{});q.dom["+JSON.stringify(name)+"]=p;return true;})()");
const wait=(name)=>evaluate("window.__draft295.dom["+JSON.stringify(name)+"]");
const clipped=(selector)=>evaluate("(()=>{const e=document.querySelector("+JSON.stringify(selector)+");if(!e)return null;const r=e.getBoundingClientRect();let ok=r.width>0&&r.height>0&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;for(let p=e.parentElement;p;p=p.parentElement){const s=getComputedStyle(p);if(/auto|scroll|hidden|clip/.test(s.overflowY)){const b=p.getBoundingClientRect();ok=ok&&r.top>=b.top-1&&r.bottom<=b.bottom+1;}}return {ok,rect:{left:r.left,right:r.right,top:r.top,bottom:r.bottom},viewport:[innerWidth,innerHeight]};})()");
const shot=async(name,selector)=>{if(selector)await evaluate("document.querySelector("+JSON.stringify(selector)+").scrollIntoView({block:'center'})");const raw=await owned.screenshot();const bytes=raw instanceof Uint8Array?raw:(raw?.buffer instanceof Uint8Array?raw.buffer:Buffer.from(raw));console.log("SHOT "+LABEL+"-"+name+" "+Buffer.from(bytes).toString("base64"));};
const focusUnchanged=async()=>{const tabsNow=await listBrowserTabs();const current=tabsNow.find(t=>t.active)?.targetId??null;check("user active tab unchanged",current===activeBefore,{before:activeBefore,after:current});};
try {
  activeBefore=(await listBrowserTabs()).find(t=>t.active)?.targetId??null;
  tab=await openTab(WEB+"/api/health?draft295="+ID);owned=page;
  console.log("TAB "+JSON.stringify({targetId:tab.targetId,url:WEB,owner:"bug295",label:LABEL}));
  await focusUnchanged();
  normal=await evaluate("[innerWidth,innerHeight]");
  await evaluate("localStorage.setItem('zgw.tour.done','1')");
  await owned.emulate({viewport:{width:WIDTH,height:HEIGHT},isMobile:WIDTH<500,hasTouch:WIDTH<500,deviceScaleFactor:1});
  await owned.goto(WEB+"?draft295="+ID);await snapshotNow();
  check("viewport",JSON.stringify(await evaluate("[innerWidth,innerHeight]"))===JSON.stringify([WIDTH,HEIGHT]));
  // Only this owned tab's matching draft PUT is held, before original fetch is called.
  // GETs and all unrelated requests always reach the real isolated gateway.
  await evaluate("(()=>{const q={path:'/api/agents/drafts/'+"+JSON.stringify(ID)+",original:window.fetch,dom:{},observers:[],armed:false,held:null,puts:[],gets:[],events:[],waiters:{},rejected:false};window.__draft295=q;q.emit=(name,value)=>{q.events.push({name,value});q.waiters[name]?.resolve(value);};q.signal=name=>{if(!q.waiters[name]){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});promise.catch(()=>{});q.waiters[name]={promise,resolve,reject};}return q.waiters[name].promise;};for(const name of ['held','rejected','nextSaved'])q.signal(name);window.fetch=function(input,init){const url=new URL(input instanceof Request?input.url:String(input),location.href);const method=(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase();if(url.origin!==location.origin||url.pathname!==q.path)return q.original.call(this,input,init);if(method==='GET')q.gets.push({afterRejection:q.rejected});if(method!=='PUT')return q.original.call(this,input,init);const payload=JSON.parse(init?.body??'null');q.puts.push(payload);if(q.armed){q.armed=false;return new Promise((resolve,reject)=>{q.held={payload,reject};q.emit('held',payload);});}return q.original.call(this,input,init).then(response=>{if(payload?.source?.includes('NEXT EDIT'))q.emit('nextSaved',{status:response.status,payload});return response;});};q.wait=async name=>{let timer;try{return await Promise.race([q.signal(name),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('signal timeout '+name)),20000);})]);}finally{clearTimeout(timer);}};return true;})()");
  await arm("manager",shown("#pe-drafts-open"));
  await click(WIDTH<500?"#toggle-agents":"#agent-manage");await wait("manager");
  await arm("draft rows",shown("#pe-draft-list"));await click("#pe-drafts-open");await wait("draft rows");
  const load="#pe-draft-list [data-draft='"+ID+"'] [data-act='load']";
  await arm("initial editor",shown("#pe-body"));await click(load);await wait("initial editor");
  check("old stored body opened through UI",await evaluate("document.querySelector('#pe-body').value.trim()==='OLD DRAFT BODY'"));
  check("old file opened through UI",await evaluate("document.querySelector('#pe-draft-files').textContent.includes('old.txt')"));
  await shot("01-old","#pe-body");
  await arm("new file queued","document.querySelectorAll('#pe-new-upload-rows .pe-upload-row').length===1");
  // One renderer task sends File/drop then input through the real DOM handlers.
  // A debounce cannot expire between them; no module state or saver API is invoked.
  await action("select new.txt (8 bytes), input NEW UNSAVED BODY in one renderer task",()=>evaluate("(()=>{const q=window.__draft295;q.armed=true;const dt=new DataTransfer();dt.items.add(new File(['12345678'],'new.txt',{type:'text/plain'}));document.querySelector('#pe-new-upload').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));const body=document.querySelector('#pe-body');const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;setter.call(body,'NEW UNSAVED BODY');body.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'NEW UNSAVED BODY'}));return true;})()"));
  await wait("new file queued");
  await arm("closed","document.querySelector('#agents').hidden");
  await click("#agents-close");await wait("closed");
  const held=await evaluate("window.__draft295.wait('held')");
  check("held PUT has latest text and exact file metadata",held.source.includes("NEW UNSAVED BODY")&&JSON.stringify(held.files)===JSON.stringify([{name:"new.txt",size:8}]),held);
  const stored=await evaluate("window.__draft295.original.call(window,window.__draft295.path).then(async r=>({status:r.status,body:await r.json()}))");
  check("held PUT not delivered; real server still has old draft",stored.status===200&&stored.body.source.includes("OLD DRAFT BODY")&&JSON.stringify(stored.body.files)===JSON.stringify([{name:"old.txt",size:3}]),stored);
  await arm("reopen manager",shown("#pe-drafts-open"));await click(WIDTH<500?"#toggle-agents":"#agent-manage");await wait("reopen manager");
  await arm("reopen rows",shown("#pe-draft-list"));await click("#pe-drafts-open");await wait("reopen rows");
  await arm("waiting",shown("#agents-status")+" && document.querySelector('#agents-status').textContent.trim().length>0 && !document.querySelector('#pe-body')");
  await arm("recovered",shown("#pe-body")+" && "+shown("#pe-draft-status.warn"));
  // Reject from the waiting-state observer's microtask, not a later REPL roundtrip.
  // This cannot accidentally exercise the product's 10-second timeout fallback.
  await evaluate("(()=>{const q=window.__draft295;q.getsBefore=q.gets.length;q.dom.waiting.then(()=>{const state={getsBefore:q.getsBefore,gets:q.gets.length,noEditor:!document.querySelector('#pe-body'),held:Boolean(q.held)};if(!state.held)throw Error('missing held PUT');q.rejected=true;q.held.reject(new TypeError('bug295 tab-local deferred PUT rejection'));q.held=null;q.emit('rejected',state);}).catch(q.waiters.rejected.reject);return true;})()");
  await click(load);
  const rejected=await evaluate("window.__draft295.wait('rejected')");
  check("reopen waits without stale GET",rejected.gets===rejected.getsBefore,rejected);
  check("failure released during pending reopen, not timeout fallback",rejected.noEditor&&rejected.held,rejected);
  await wait("recovered");await snapshotNow();
  check("latest body survives rejected save and reopen",await evaluate("document.querySelector('#pe-body').value==='NEW UNSAVED BODY'"));
  check("latest filename survives reopen without old filename",await evaluate("(()=>{const t=document.querySelector('#pe-draft-files')?.textContent??'';return t.includes('new.txt')&&!t.includes('old.txt');})()"));
  check("failed reopen never reads stale server draft",await evaluate("window.__draft295.gets.length===window.__draft295.getsBefore"));
  const warning=await evaluate("(()=>{const e=document.querySelector('#pe-draft-status.warn');return {selector:e?'#'+e.id:null,text:e?.textContent??''};})()");
  check("draft status contains recovery guidance",warning.selector==="#pe-draft-status"&&warning.text.trim().length>0,warning);
  await shot("02-warning","#pe-draft-status.warn");
  const warningBox=await clipped("#pe-draft-status.warn");check("warning is not clipped",warningBox?.ok,warningBox);
  await shot("03-recovered-body","#pe-body");
  await shot("04-recovered-file","#pe-draft-files");
  await evaluate("document.querySelector('#pe-save').scrollIntoView({block:'center'})");
  const actionBox=await clipped("#pe-save");
  check("save action visible and enabled",actionBox?.ok&&await evaluate("!document.querySelector('#pe-save').disabled"),actionBox);
  await shot("05-action","#pe-save");
  // Drafts store name/size, not File bytes. Verify size through the next PUT and an
  // independent curl GET; the current draft-files paragraph renders names only.
  const recoveredBody=await evaluate("document.querySelector('#pe-body').value");
  check("recovered body remains intact before appending",recoveredBody==="NEW UNSAVED BODY",recoveredBody);
  await arm("saved",shown("#pe-draft-status.ok")+" && !document.querySelector('#pe-draft-status.warn')");
  await fill("#pe-body",recoveredBody+"\nNEXT EDIT");
  const saved=await evaluate("window.__draft295.wait('nextSaved')");await wait("saved");
  const savedStatus=await evaluate("(()=>{const e=document.querySelector('#pe-draft-status.ok');return {selector:e?'#'+e.id:null,text:e?.textContent??'',warningPresent:Boolean(document.querySelector('#pe-draft-status.warn'))};})()");
  check("successful autosave replaces the recovery warning in the draft status region",savedStatus.selector==="#pe-draft-status"&&!savedStatus.warningPresent&&savedStatus.text.trim().length>0&&savedStatus.text!==warning.text,{warning,savedStatus});
  check("next edit PUT retains recovered body, appended edit and latest file metadata",saved.status===200&&saved.payload.source.includes("NEW UNSAVED BODY\nNEXT EDIT")&&JSON.stringify(saved.payload.files)===JSON.stringify([{name:"new.txt",size:8}]),saved);
  check("editor retains recovered body and appended edit",await evaluate("document.querySelector('#pe-body').value")===recoveredBody+"\nNEXT EDIT");
  check("exactly rejected latest PUT then next-edit PUT",await evaluate("window.__draft295.puts.length===2"),await evaluate("window.__draft295.puts"));
  await shot("06-next-edit","#pe-body");
  await shot("07-saved","#pe-draft-status.ok");
  await focusUnchanged();
  check("scenario complete",true);
} catch(error) {
  console.log("STEP_ERROR "+JSON.stringify({message:error?.message??String(error),stack:String(error?.stack??'')}));
  if(owned) {try {await snapshotNow();await shot("failure");}catch(capture){console.log("CAPTURE_ERROR "+String(capture));}}
} finally {
  try {
    if(owned) {
      console.log("WIRE "+JSON.stringify(await evaluate("(()=>{const q=window.__draft295;return q?{puts:q.puts,gets:q.gets,events:q.events}:null;})()")));
      await evaluate("(()=>{const q=window.__draft295;if(!q)return true;q.observers.forEach(stop=>stop());if(q.held){q.held.reject(new TypeError('bug295 cleanup'));q.held=null;}window.fetch=q.original;return window.fetch===q.original;})()");
      await owned.emulate(null);
      // Fresh owned normal reference, following agent-ux-qa. The pre-emulation size
      // is retained as evidence but is not the cleanup oracle after a window resize.
      reference=await openTab(WEB+"/api/health?draft295ref="+ID);
      console.log("TAB "+JSON.stringify({targetId:reference.targetId,url:"about:blank",owner:"bug295",label:LABEL,cleanupReference:true}));
      const freshNormal=await page.evaluate("[innerWidth,innerHeight]"),restored=await owned.evaluate("[innerWidth,innerHeight]");
      check("viewport restored",JSON.stringify(restored)===JSON.stringify(freshNormal),{normalBefore:normal,freshNormal,restored});
      await focusUnchanged();
    }
  } catch(error) {console.log("CLEANUP_ERROR "+String(error));}
  finally {
    try {
      if(reference) {
        try {await closeTab(reference);check("owned reference tab closed",!(await listBrowserTabs()).some(t=>t.targetId===reference.targetId),{targetId:reference.targetId});}
        catch(error) {console.log("CLEANUP_ERROR "+String(error));}
      }
    } finally {
      if(tab) {
        try {await closeTab(tab);check("owned tab closed",!(await listBrowserTabs()).some(t=>t.targetId===tab.targetId),{targetId:tab.targetId});}
        catch(error) {console.log("CLEANUP_ERROR "+String(error));}
      }
    }
  }
}
})()