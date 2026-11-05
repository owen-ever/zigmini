import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { startInboxServer, type InboxServer } from "./inbox-server.ts";

/**
 * T18-B7 / F4-B1 / IS-6 / IS-26: real UI, tab-local rejected PUT, real draft storage.
 * Run from the owning checkout, after the production fix:
 * env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-draft295-qa.ts .omo/evidence/bug295-be54878e/browser
 * No model turn, production service, global network interception, or fake storage.
 * Existing T18-B1..B6 tests remain the parent's separate regression gate.
 */
const evidence = resolve(process.argv[2] ?? ".omo/evidence/bug295-be54878e/browser");
mkdirSync(evidence, { recursive: true });
const clean = (value: string) => process.env.HOME ? value.replaceAll(process.env.HOME, "~") : value;
const invocation = "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-draft295-qa.ts .omo/evidence/bug295-be54878e/browser";
const criterion = "T18-B7 / F4-B1 / IS-6 / IS-26";
type Check = { name: string; pass: boolean; detail?: unknown };
type Artifact = { id: string; kind: string; description: string; path: string };
type Step = { id: string; pass: boolean; checks: Check[]; artifactRefs: string[]; error: string | null };
const artifacts: Artifact[] = [];
const steps: Step[] = [];
const cleanup: string[] = [];
let server: InboxServer | undefined;
let failure: string | null = null;
function artifact(name: string, kind: string, description: string, data: string | Uint8Array): string {
	if (!data.length) throw new Error(`empty_artifact:${name}`);
	writeFileSync(join(evidence, name), typeof data === "string" ? clean(data) : data);
	artifacts.push({ id: name, kind, description, path: clean(join(evidence, name)) });
	return name;
}

async function trash(root: string) {
	if (!/^\/private\/var\/|^\/var\/|^\/tmp\//.test(root) || !/^zgw-/.test(basename(root))) throw new Error("non_owned_temporary_root");
	console.log(`CLEANUP_ROOT ${clean(root)}`);
	const proc = Bun.spawn(["osascript", "-e", `tell application "Finder" to delete POSIX file ${JSON.stringify(root)}`], { stdout: "pipe", stderr: "pipe" });
	const [exit, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	if (exit !== 0 || existsSync(root)) throw new Error(`trash_failed:${clean(stderr)}`);
	cleanup.push(`Trash ${clean(root)}; exit=${exit}`);
}

// HTTP-shaped setup and storage verification retain curl -i headers, payload and exact argv.
async function request(label: string, method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
	if (!server) throw new Error("isolated_server_missing");
	const args = ["curl", "-i", "--silent", "--show-error", "--max-time", "15", "--request", method,
		...(body === undefined ? [] : ["--header", "content-type: application/json", "--data-binary", JSON.stringify(body)]), `${server.webUrl}${path}`];
	console.log(`SURFACE HTTP ${JSON.stringify(args)}`);
	const proc = Bun.spawn(args, { stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [exit, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	artifact(`${label}.http.txt`, "http-transcript", `${method} ${path}`, `${JSON.stringify(args)}\nexit=${exit}\n${stdout}\n${stderr}`);
	const boundary = stdout.indexOf("\r\n\r\n");
	const status = Number(/^HTTP\/\S+ (\d+)/.exec(stdout)?.[1]);
	if (exit !== 0 || status !== 200 || boundary < 0) throw new Error(`http_failed:${label}:${exit}:${status}`);
	return JSON.parse(stdout.slice(boundary + 4)) as Record<string, unknown>;
}

function scenario(web: string, id: string, width: number, height: number, label: string): string {
	// One IIFE per REPL invocation: Aside's persistent bindings cannot collide between viewports.
	return `await (async () => {
const WEB=${JSON.stringify(web)}, ID=${JSON.stringify(id)}, WIDTH=${width}, HEIGHT=${height}, LABEL=${JSON.stringify(label)};
` + String.raw`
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
})()`;
}

async function cleanupTabs(web: string, id: string, label: string): Promise<void> {
	// The unique URLs are recorded before opening a tab, so even a lost REPL
	// transcript leaves an exact, durable ownership selector outside that process.
	const code = `await (async () => {
const web=${JSON.stringify(web)}, id=${JSON.stringify(id)};
const owned=t=>{try{const u=new URL(t.url);return u.origin===web&&["draft295","draft295ref","draft295cleanup"].some(k=>u.searchParams.get(k)===id);}catch{return false;}};
const targets=(await listBrowserTabs()).filter(owned);
console.log("RECOVERY_TARGETS "+JSON.stringify(targets.map(t=>({targetId:t.targetId,url:t.url}))));
for(const target of targets){
  await attachBrowserTab(target.targetId);const recovering=page;
  let reference=null;
  try{
    await recovering.evaluate("(()=>{const q=window.__draft295;if(q){q.observers.forEach(stop=>stop());if(q.held)q.held.reject(new TypeError('outer cleanup'));window.fetch=q.original;}})()");
    await recovering.emulate(null);
    reference=await openTab(web+"/api/health?draft295cleanup="+id);
    const normal=await page.evaluate("[innerWidth,innerHeight]");
    const restored=await recovering.evaluate("[innerWidth,innerHeight]");
    if(JSON.stringify(normal)!==JSON.stringify(restored))throw Error("outer viewport restoration mismatch");
    console.log("RECOVERY_RESTORED "+JSON.stringify({targetId:target.targetId,normal,restored}));
  }finally{
    if(reference)await closeTab(reference);
    await closeTab(recovering);
  }
}
const remaining=(await listBrowserTabs()).filter(owned);
console.log("RECOVERY_DONE "+JSON.stringify({remaining:remaining.map(t=>t.targetId)}));
if(remaining.length)throw Error("owned tabs remain");
})()`;
	const proc = Bun.spawn(["aside", "repl", code], { stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [exit, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	artifact(`${label}-outer-cleanup.txt`, "cleanup", "Independent cleanup after the scenario REPL exits", `exit=${exit}\n${stdout}\n${stderr}`);
	if (exit !== 0 || !stdout.includes('RECOVERY_DONE {"remaining":[]}') || /\[error/.test(stdout)) throw new Error(`outer_tab_cleanup_failed:${label}`);
	cleanup.push(`${label}: independent tab cleanup completed`);
}

async function runViewport(width: number, height: number, label: string) {
	if (!server) throw new Error("isolated_server_missing");
	const id = label === "desktop" ? "draft295desk" : "draft295mob0";
	const old = { kind: "new", source: `---\nname: Draft 295 ${label}\ndescription: Isolated regression fixture\n---\nOLD DRAFT BODY\n`, files: [{ name: "old.txt", size: 3 }] };
	await request(`${label}-seed`, "PUT", `/api/agents/drafts/${id}`, old);
	const seed = await request(`${label}-seed-readback`, "GET", `/api/agents/drafts/${id}`);
	if (seed.source !== old.source || JSON.stringify(seed.files) !== JSON.stringify(old.files)) throw new Error(`seed_readback_mismatch:${label}`);
	artifact(`${label}-tab-ownership.json`, "ownership", "Durable tab selectors recorded before opening", JSON.stringify({
		origin: server.webUrl, id, markers: ["draft295", "draft295ref", "draft295cleanup"],
	}, null, 2));
	const code = process.env.ZGW_DRAFT295_CLEANUP_PROBE === "1"
		? `await (async()=>{await openTab(${JSON.stringify(`${server.webUrl}/api/health?draft295=${id}`)});await page.emulate({viewport:{width:390,height:844}});console.log("INTERRUPTION_PROBE_OWNED_TAB "+JSON.stringify({targetId:page.targetId}));})()`
		: scenario(server.webUrl, id, width, height, label);
	const refs = [`${label}-seed.http.txt`, `${label}-seed-readback.http.txt`];
	refs.push(artifact(`${label}.repl.js`, "browser-invocation", `Exact aside repl program for ${label}`, code));
	console.log(`SURFACE browser ${label} ${width}x${height}: aside repl <${label}.repl.js contents>`);
	const proc = Bun.spawn(["aside", "repl", code], { cwd: evidence, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	console.log(`OWNED_ASIDE ${JSON.stringify({ pid: proc.pid, label })}`);
	// Aside has a 120-second REPL limit. Browser waits use 20-second failure deadlines;
	// no external kill races the finally block that restores and closes the owned tab.
	let result: [number, string, string];
	try {
		result = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	} finally {
		await cleanupTabs(server.webUrl, id, label);
	}
	const [exit, stdout, stderr] = result;
	const checks: Check[] = [];
	const transcript: string[] = [`aside PID=${proc.pid}; exit=${exit}; viewport=${width}x${height}`];
	for (const line of stdout.split("\n")) {
		if (line.startsWith("SHOT ")) {
			const [, name, encoded] = line.split(" ", 3);
			if (!name || !encoded || !new RegExp(`^${label}-[a-z0-9-]+$`).test(name)) throw new Error("invalid_screenshot_record");
			const bytes = Buffer.from(encoded, "base64");
			const png = bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
			const size = png ? [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] : [];
			checks.push({ name: `PNG viewport ratio ${name}`, pass: png && size[0]! >= width && size[0]! / width === size[1]! / height, detail: size });
			refs.push(artifact(`${name}.png`, "screenshot", `${label} ${name}; original device pixels`, bytes));
			transcript.push(`SHOT ${name}.png ${JSON.stringify(size)}`);
		} else {
			transcript.push(line);
			if (line.startsWith("CHECK ")) checks.push(JSON.parse(line.slice(6)) as Check);
		}
	}
	refs.push(artifact(`${label}.txt`, "browser-actions", "Aside action/snapshot/check/wire/cleanup transcript", transcript.join("\n") + "\n" + stderr));
	const must = ["scenario complete", "viewport restored", "owned reference tab closed", "owned tab closed"];
	const shots = ["01-old", "02-warning", "03-recovered-body", "04-recovered-file", "05-action", "06-next-edit", "07-saved"];
	const browserPass = exit === 0 && !/STEP_ERROR|CLEANUP_ERROR|\[error/.test(stdout) && checks.every(row => row.pass)
		&& must.every(name => checks.some(row => row.name === name && row.pass)) && shots.every(name => refs.includes(`${label}-${name}.png`));
	const step: Step = { id: label, pass: false, checks, artifactRefs: refs, error: `Incomplete: inspect ${label}.txt and API readback` };
	steps.push(step);
	// Independent client after the UI save: no tab wrapper can forge this response.
	const persisted = await request(`${label}-persisted`, "GET", `/api/agents/drafts/${id}`);
	refs.push(`${label}-persisted.http.txt`);
	const expected = old.source.replace("OLD DRAFT BODY\n", "NEW UNSAVED BODY\nNEXT EDIT");
	const storagePass = typeof persisted.source === "string" && persisted.source.includes("NEW UNSAVED BODY\nNEXT EDIT")
		&& persisted.source.trimEnd() === expected.trimEnd() && JSON.stringify(persisted.files) === JSON.stringify([{ name: "new.txt", size: 8 }]);
	checks.push({ name: "independent real API retains recovered body, appended edit and latest file metadata", pass: storagePass, detail: persisted });
	step.pass = browserPass && storagePass;
	step.error = step.pass ? null : `Aside exit=${exit}; inspect ${label}.txt and ${label}-persisted.http.txt`;
	if (!step.pass) throw new Error(`viewport_failed:${label}`);
}

try {
	const guide = Bun.spawn(["aside", "guide", "repl"], { stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [exit, stdout, stderr] = await Promise.all([guide.exited, new Response(guide.stdout).text(), new Response(guide.stderr).text()]);
	artifact("aside-guide.txt", "cli-guide", "Installed Aside REPL API before browser execution", `exit=${exit}\n${stdout}\n${stderr}`);
	if (exit !== 0) throw new Error("aside_guide_failed");
	server = await startInboxServer({ cleanupRoot: trash });
	artifact("ownership.json", "ownership", "Only this isolated fixture's resources", JSON.stringify({ fixturePid: process.pid, gatewayPid: server.gatewayPid,
		webUrl: server.webUrl, appUrl: server.appUrl, dataDir: server.dataDir, home: server.harness.home,
		bridgeSocket: server.harness.url, fakeModelUrl: server.harness.fakeModelUrl }, null, 2));
	await request("language", "PUT", "/api/settings/language", { language: "ko" });
	await runViewport(1440, 900, "desktop");
	await runViewport(390, 844, "mobile");
	if (server.rpcCommands.some(frame => frame.type === "prompt")) throw new Error("unexpected_model_prompt");
} catch (error) {
	failure = clean(error instanceof Error ? error.message : String(error));
} finally {
	if (server) {
		try {
			artifact("gateway.log", "server-log", "Isolated gateway and harness log", server.log() || "No gateway log lines.\n");
			artifact("native-commands.json", "protocol", "Actual native commands; no model prompt expected", JSON.stringify(server.rpcCommands, null, 2));
		} catch (error) {
			failure = `${failure ?? ""}; evidence: ${clean(String(error))}`;
		} finally {
			try { await server.stop(); cleanup.push("Isolated server.stop() completed."); }
			catch (error) { failure = `${failure ?? ""}; cleanup: ${clean(String(error))}`; }
		}
	}
	artifact("cleanup.json", "cleanup", "Owned process/root teardown receipts", JSON.stringify({ cleanup, failure }, null, 2));
	const pass = failure === null && steps.length === 2 && steps.every(step => step.pass);
	const manualQa = {
		surfaceEvidence: ["desktop", "mobile"].map(id => { const step = steps.find(row => row.id === id); return {
			scenarioId: id, criterionReference: criterion, surface: `Aside actual browser ${id}; isolated real API`, exactInvocation: invocation,
			verdict: step?.pass ? "PASS" : "FAIL", artifactRefs: step?.artifactRefs ?? ["cleanup.json"], blocker: step ? step.error : failure ?? "scenario did not run",
		}; }),
		adversarialCases: ["desktop", "mobile"].map(id => ({ scenarioId: `${id}-rejected-save`, criterionReference: criterion,
			adversarialClass: "stale state / pending network rejection / close and reopen", expectedBehavior: "Latest body and new.txt size 8 survive; draft status warning becomes success; appended NEXT EDIT persists alongside recovered body through real API",
			verdict: steps.find(step => step.id === id)?.pass ? "PASS" : "FAIL", artifactRefs: steps.find(step => step.id === id)?.artifactRefs ?? ["cleanup.json"],
		})),
		artifactRefs: artifacts,
	};
	writeFileSync(join(evidence, "report.json"), clean(JSON.stringify({ pass, failure, steps, cleanup, manualQa,
		limitations: ["B1-B6 remain a separate parent-run regression gate.", "Screenshots must be opened by the executor; automated geometry is not a human visual verdict.", "No attached BrowserSkill or headless fallback is silently substituted if Aside fails.", "The Aside guide does not document openTab window placement; confirm the fresh normal reference is in the same window."] }, null, 2)) + "\n");
	writeFileSync(join(evidence, "bug295-manual-qa.md"), "# Bug295 manualQa\n\n" +
		`실행 판정: ${pass ? "PASS (화면 육안 검토 별도)" : "FAIL"}. ${failure ?? ""}\n\n` +
		"```json\n" + clean(JSON.stringify(manualQa, null, 2)) + "\n```\n");
	console.log(`DRAFT295_QA ${JSON.stringify({ pass, failure, evidence: clean(evidence) })}`);
	process.exitCode = pass ? 0 : 1;
}
