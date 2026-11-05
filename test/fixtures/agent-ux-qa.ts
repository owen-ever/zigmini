import { existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { startInboxServer, connectInboxSocket } from "./inbox-server.ts";

/**
 * E2E-1: Given an isolated gateway and HTTP fake, create/drop/send/read/write/download/apply through the real web UI.
 * Run: env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8
 *      bun run heavy test -- bun test/fixtures/agent-ux-qa.ts .omo/evidence/agent-ux-ae654616/e2e
 * Each viewport is one Aside REPL step. No production API, provider, or synthesized lifecycle frame is used.
 */
const evidence = resolve(process.argv[2] ?? ".omo/evidence/agent-ux-ae654616/e2e");
mkdirSync(evidence, { recursive: true });
const clean = (text: string) => process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text;
const summary = "# Summary\n\nAlpha: 11\nBeta: 22\nGamma: 33\n";
const files = [{ name: "alpha.txt", body: "Alpha: 11\n" }, { name: "beta.md", body: "Beta: 22\n" }, { name: "gamma.csv", body: "Gamma,33\n" }];
type Check = { readonly name: string; readonly pass: boolean; readonly detail?: unknown };
const checks: Check[] = [];
const shots: string[] = [];
const cleanup: string[] = [];
function check(name: string, pass: boolean, detail?: unknown) {
	const row = { name, pass, ...(detail === undefined ? {} : { detail }) };
	checks.push(row);
	console.log(`CHECK ${JSON.stringify(row)}`);
}
function productionSnapshot(home = join(process.env.HOME ?? "", ".zigmini")) {
	const paths: string[] = [];
	const agentMtimes: Record<string, number> = {};
	const agents = existsSync(join(home, "agents")) ? readdirSync(join(home, "agents")).sort() : [];
	function walk(dir: string, prefix = "") {
		if (!existsSync(dir)) return;
		for (const item of readdirSync(dir, { withFileTypes: true })) {
			const path = prefix + item.name;
			// Inventory names and metadata only. Never open excluded roots or follow symlinks.
			if (!prefix && ["heavy-slots", "data", "logs"].includes(item.name)) continue;
			paths.push(path);
			if (path === "agents" || path.startsWith("agents/")) agentMtimes[path] = lstatSync(join(dir, item.name)).mtimeMs;
			if (item.isDirectory()) walk(join(dir, item.name), `${path}/`);
		}
	}
	walk(home);
	return { paths: paths.sort(), agents, agentMtimes };
}
async function trash(root: string) {
	if (!root.startsWith("/private/var/") && !root.startsWith("/var/") && !root.startsWith("/tmp/")) throw new Error("non_temporary_cleanup_root");
	console.log(`CLEANUP_ROOT ${clean(root)}`);
	const proc = Bun.spawn(["osascript", "-e", `tell application "Finder" to delete POSIX file ${JSON.stringify(root)}`],
		{ stdout: "pipe", stderr: "pipe" });
	const [exit, error] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
	if (exit !== 0 || existsSync(root)) throw new Error(`trash_failed:${clean(error)}`);
	cleanup.push(`Moved owned stopped root to Trash: ${clean(root)}`);
}

const before = productionSnapshot();
writeFileSync(join(evidence, "production-before.json"), JSON.stringify(before, null, 2) + "\n");
const server = await startInboxServer({ modelFixture: new URL("./agent-ux-model.ts", import.meta.url).pathname, cleanupRoot: trash,
	env: { ZGW_OMO_PERMISSION_PRESET: "full-access" } });
const observer = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
observer.socket.send(JSON.stringify({ type: "hello", data: { client: "agent-ux-qa", version: "1" } }));
const probe = Bun.serve({
	hostname: "127.0.0.1", port: 0,
	async fetch(request) {
		const url = new URL(request.url);
		const id = url.searchParams.get("id") ?? "";
		const agent = await fetch(`${server.webUrl}/api/agents/${encodeURIComponent(id)}`).then(res => res.json());
		const after = observer.events.length;
		const history = observer.wait(event => event.type === "history" && event.conv === agent.convId, after);
		observer.socket.send(JSON.stringify({ type: "history.get", conv: agent.convId }));
		const recorded = await history;
		const body = { agent, history: recorded.data,
			opens: server.rpcCommands.filter(frame => frame.type === "open_session").length,
			prompts: server.rpcCommands.filter(frame => frame.type === "prompt").length };
		return Response.json(body, { headers: { "access-control-allow-origin": server.webUrl } });
	},
});
const probeUrl = `http://127.0.0.1:${probe.port}`;

function scenario(width: number, height: number, label: string) {
	return `
const WEB = ${JSON.stringify(server.webUrl)}, PROBE = ${JSON.stringify(probeUrl)};
const NAME = ${JSON.stringify(`자료 정리 ${label}`)}, FILES = ${JSON.stringify(files)}, SUMMARY = ${JSON.stringify(summary)};
let tab = null, reference = null, owned = null;
const check = (name, pass, detail) => { console.log("CHECK " + JSON.stringify({name,pass:Boolean(pass),detail})); if (!pass) throw Error(name); };
const evaluate = (code) => owned.evaluate(code);
const text = (s) => evaluate("document.querySelector(" + JSON.stringify(s) + ")?.textContent ?? ''");
const shown = (s) => "(() => {const e=document.querySelector("+JSON.stringify(s)+");return Boolean(e && !e.hidden && e.getClientRects().length);})()";
const until = async (name, expression) => evaluate("new Promise((resolve,reject)=>{const ready=()=>Boolean("+expression+");if(ready())return resolve(true);const o=new MutationObserver(()=>{if(ready()){o.disconnect();clearTimeout(t);resolve(true);}});o.observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});const t=setTimeout(()=>{o.disconnect();reject(Error("+JSON.stringify(name)+"));},60000);})");
const visible = (s) => until("visible "+s,shown(s));
const click = async (s) => { await owned.locator(s).first().click(); console.log("SNAPSHOT "+(await snapshot(owned)).diff); };
const fill = (s,v) => owned.locator(s).first().fill(v);
const shot = async (name, selector) => {
  if(selector) await evaluate("document.querySelector("+JSON.stringify(selector)+").scrollIntoView({block:'center'})");
  const raw=await owned.screenshot(); const bytes=raw instanceof Uint8Array?raw:(raw?.buffer instanceof Uint8Array?raw.buffer:Buffer.from(raw));
  console.log("SHOT "+name+" "+Buffer.from(bytes).toString("base64"));
};
const state = (id) => evaluate("fetch("+JSON.stringify(PROBE+"?id="+encodeURIComponent(id))+").then(r=>r.json())");
try {
  // Bootstrap on the isolated origin before the first app load, so onboarding never starts.
  tab = await openTab(WEB+"/api/health"); owned=page;
  console.log("TAB "+JSON.stringify({id:tab.targetId,url:WEB}));
  await evaluate("localStorage.setItem('zgw.tour.done','1')");
  await owned.emulate({viewport:{width:${width},height:${height}},isMobile:${width < 500},hasTouch:${width < 500},deviceScaleFactor:1});
  await owned.goto(WEB);
  console.log("SNAPSHOT "+(await snapshot(owned)).tree);
  await visible("#composer");
  check("viewport ${label}",JSON.stringify(await evaluate("[innerWidth,innerHeight]"))===JSON.stringify([${width},${height}]));
  check("tour suppressed ${label}",await evaluate("localStorage.getItem('zgw.tour.done')==='1' && (()=>{const root=document.querySelector('#zgw-tour');return !root || root.hidden || getComputedStyle(root).display==='none' || getComputedStyle(root).visibility==='hidden';})()"));
  await visible("#toggle-agents");
  await click("#toggle-agents"); await visible("#pe-new"); await click("#pe-new"); await visible("#pe-form");
  await fill("#pe-field-name",NAME); await fill("#pe-field-description","합성 자료 정리 시험");
  await fill("#pe-body","올린 자료를 읽고 결과를 outputs/summary.md에 저장합니다.");
  await evaluate("document.activeElement.blur()");
  await shot("${label}-01-create","#pe-field-name");
  await visible("#pe-new-upload");
  await evaluate("(()=>{const dt=new DataTransfer();for(const f of "+JSON.stringify(FILES)+")dt.items.add(new File([f.body],f.name,{type:'text/plain'}));document.querySelector('#pe-new-upload').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));return true;})()");
  await until("three pending files","document.querySelectorAll('#pe-new-upload-rows .pe-upload-row').length===3");
  check("three files queued ${label}",await evaluate("document.querySelectorAll('#pe-new-upload-rows .pe-upload-row').length===3"));
  await shot("${label}-02-drop","#pe-new-upload");
  await click("#pe-save"); await visible("#agent-head");
  const list=await evaluate("fetch('/api/agents').then(r=>r.json())");
  const agent=list.find(a=>a.name===NAME); check("agent created ${label}",Boolean(agent));
  await until("three uploads completed","document.querySelectorAll('#pe-source-upload-rows .pe-upload-row.done').length===3 && document.querySelectorAll('#pe-files-source .pe-file[data-path]').length>=3");
  check("three uploads saved ${label}",true);
  await shot("${label}-03-created","#pe-source-upload");
  await click("#agents-close");
  check("created conversation selected ${label}",(await text("#agent-head-name"))===NAME);
  await fill("#input","올린 자료 정리해 줘"); await click("#send");
  await until("scripted reply","[...document.querySelectorAll('.msg-text')].some(e=>/QA_SUMMARY_DONE|QA_NO_FILES/.test(e.textContent))");
  await until("turn ended","!"+shown("#interrupt"));
  check("scripted tools completed ${label}",await evaluate("[...document.querySelectorAll('.msg-text')].some(e=>e.textContent.includes('QA_SUMMARY_DONE'))"));
  check("bubble names agent ${label}",await evaluate("[...document.querySelectorAll('.msg-name.bot')].some(e=>e.textContent==="+JSON.stringify(NAME)+")"));
  await shot("${label}-04-answer");
  await click("#toggle-agents"); await visible("#pe-agent-list [data-act=edit]");
  // Pick this agent only; a second viewport creates a separate agent in the same isolated home.
  const editSelector=await evaluate("(()=>{const row=[...document.querySelectorAll('#pe-agent-list > *')].find(e=>e.textContent.includes("+JSON.stringify(NAME)+"));const b=row.querySelector('[data-act=edit]');b.id='qa-edit-target';return '#qa-edit-target';})()");
  await click(editSelector); await visible("#pe-files-outputs [data-path='outputs/summary.md']");
  check("outputs lists summary ${label}",(await text("#pe-files-outputs")).includes("summary.md"));
  const download=await evaluate("(()=>{const a=document.querySelector('#pe-files-outputs [data-path=\\\"outputs/summary.md\\\"] .pe-file-download');return fetch(a.href).then(async r=>({status:r.status,body:await r.text(),disposition:r.headers.get('content-disposition')}));})()");
  check("download 200 and matching body ${label}",download.status===200 && download.body===SUMMARY && download.disposition.includes("attachment"),download);
  await shot("${label}-05-outputs","#pe-area-outputs");
  await fill("#pe-body","올린 자료를 읽고 결과를 outputs/summary.md에 저장합니다. 변경한 정의입니다.");
  await click("#pe-save"); await visible("#agents-apply-now");
  let saved=await state(agent.id); check("saved definition stale ${label}",saved.agent.stale===true);
  await click("#agents-close"); await visible("#agent-stale");
  check("status and highlighted new-session ${label}",await evaluate("(()=>{const s=document.querySelector('#agent-stale');return s.tagName==='SPAN' && s.getAttribute('role')==='status' && document.querySelector('#agent-stale-text').textContent==='정의가 바뀌었습니다' && document.querySelector('#rotate-session').classList.contains('attention');})()"));
  await shot("${label}-06-stale");
  await click("#toggle-agents"); await visible("#pe-agent-list [data-act=edit]");
  await evaluate("(()=>{const row=[...document.querySelectorAll('#pe-agent-list > *')].find(e=>e.textContent.includes("+JSON.stringify(NAME)+"));row.querySelector('[data-act=edit]').id='qa-edit-target';return true;})()");
  await click("#qa-edit-target");
  // Reopening the editor intentionally clears its previous save notice. Save the next revision here, then apply it.
  await fill("#pe-body","올린 자료를 읽고 결과를 outputs/summary.md에 저장합니다. 지금 적용할 정의입니다.");
  await click("#pe-save"); await visible("#agents-apply-now");
  saved=await state(agent.id);
  const pre=await state(agent.id);
  await evaluate("window.confirm = () => true");
  await click("#agents-apply-now");
  await until("applied status clears","!"+shown("#agent-stale")+" && !"+shown("#agents-apply-now"));
  const post=await state(agent.id);
  const events=post.history.events;
  const applied=events.filter(e=>e.type==="agent.applied").at(-1);
  check("exactly one open_session without extra prompt ${label}",post.opens===pre.opens+1 && post.prompts===pre.prompts,{before:{opens:pre.opens,prompts:pre.prompts},after:{opens:post.opens,prompts:post.prompts}});
  check("matching agent.applied sha ${label}",applied?.data?.sha===saved.agent.definitionSha && post.agent.appliedSha===saved.agent.definitionSha && !post.agent.stale,{saved:saved.agent.definitionSha,applied:applied?.data?.sha});
  check("no extra user message ${label}",events.filter(e=>e.type==="message.user").length===pre.history.events.filter(e=>e.type==="message.user").length);
  await click("#agents-close"); await shot("${label}-07-applied");
  ${width === 1440 ? `
  const palette=await evaluate("(()=>{const s=getComputedStyle(document.body);return [s.backgroundColor,s.color];})()");
  await owned.emulateMedia({colorScheme:"light"});
  check("light preference emulated",await evaluate("matchMedia('(prefers-color-scheme: light)').matches"));
  check("single app theme unchanged",JSON.stringify(palette)===JSON.stringify(await evaluate("(()=>{const s=getComputedStyle(document.body);return [s.backgroundColor,s.color];})()")));
  await shot("desktop-08-light-preference");
  await owned.emulateMedia({colorScheme:null});
  ` : ""}
} catch(error) { console.log("STEP_ERROR "+JSON.stringify({message:error?.message ?? String(error),stack:String(error?.stack ?? "")})); }
finally {
  try {
    if(owned) {
      await owned.emulateMedia({colorScheme:null}); await owned.emulate(null);
      // A fresh, owned normal tab in the same window proves both restored dimensions.
      reference=await openTab("about:blank");
      console.log("TAB "+JSON.stringify({id:reference.targetId,url:"about:blank",cleanupReference:true}));
      const normal=await page.evaluate("[innerWidth,innerHeight]"), restored=await owned.evaluate("[innerWidth,innerHeight]");
      check("viewport restored ${label}",JSON.stringify(normal)===JSON.stringify(restored),{normal,restored});
    }
  } finally {
    try { if(reference) { await closeTab(reference); reference=null; } }
    finally { if(tab) { await closeTab(tab); console.log("CLOSED "+tab.targetId); tab=null; } }
  }
}
`;
}

async function step(width: number, height: number, label: string) {
	const proc = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", "150", "aside", "repl", scenario(width, height, label)],
		{ cwd: evidence, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [stdout, stderr, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	const transcript: string[] = [];
	for (const line of stdout.split("\n")) {
		if (line.startsWith("SHOT ")) {
			const [, name, data] = line.split(" ", 3);
			if (!name || !data) throw new Error("invalid_screenshot_line");
			const raw = Buffer.from(data, "base64");
			const rawWidth = raw.readUInt32BE(16), rawHeight = raw.readUInt32BE(20);
			// Aside captures Retina device pixels even when emulation uses DPR 1. Normalize only a same-ratio viewport.
			check(`PNG viewport ratio ${name}`,rawWidth / width === rawHeight / height && rawWidth >= width,{rawWidth,rawHeight,width,height});
			const png = rawWidth === width ? raw : Buffer.from(await new Bun.Image(raw).resize(width,height).png().toBuffer());
			check(`PNG dimensions ${name}`,png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && png.readUInt32BE(16)===width && png.readUInt32BE(20)===height);
			writeFileSync(join(evidence, name + ".png"), png);
			shots.push(name + ".png");
		} else {
			transcript.push(line);
			if (line.startsWith("CHECK ")) { const row: Check = JSON.parse(line.slice(6)); checks.push(row); console.log(line); }
		}
	}
	writeFileSync(join(evidence, `${label}.txt`), clean(transcript.join("\n") + "\n" + stderr));
	check(`Aside step ${label}`,exit===0 && !stdout.includes("STEP_ERROR ") && !stdout.includes("[error") && checks.some(row=>row.name===`viewport restored ${label}`));
	return checks.every(row=>row.pass);
}

try {
	await fetch(`${server.webUrl}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({language:"ko"}) });
	for (const [width,height,label] of [[1440,900,"desktop"],[390,844,"mobile"]] as const) {
		if (!await step(width,height,label)) break;
	}
	const requests: { messages: { role: string; content?: unknown; tool_call_id?: string }[] }[] = await fetch(`${server.harness.fakeModelUrl}/__requests`).then(res=>res.json());
	writeFileSync(join(evidence,"model-requests.json"),clean(JSON.stringify(requests,null,2))+"\n");
	for (const label of ["desktop","mobile"]) {
		const first=requests.find(body=>JSON.stringify(body).includes(`자료 정리 ${label}`));
		const system=first?.messages.filter(row=>row.role==="system" || row.role==="developer").map(row=>typeof row.content==="string"?row.content:JSON.stringify(row.content)).join("\n") ?? "";
		const block=/<agent-files>([\s\S]*?)<\/agent-files>/.exec(system)?.[1] ?? "";
		check(`request agent-files lists three files ${label}`,files.every(file=>block.includes(`source/${file.name}`)));
		const turns=requests.filter(body=>JSON.stringify(body).includes(`자료 정리 ${label}`));
		check(`read returns uploaded content ${label}`,turns.some(body=>body.messages.some(row=>row.role==="tool" && row.tool_call_id==="ux-read" && row.content===files[0]?.body)));
	}
	const reads=server.rpcEvents.filter(frame=>frame.type==="tool_execution_start" && frame.toolName==="read");
	check("real read targets source",reads.length===2 && reads.every(frame=>JSON.stringify(frame.args).includes("source/alpha.txt")),reads);
	check("at least fourteen captures",shots.length>=14,{count:shots.length});
} catch (error) {
	check("scenario completed without fixture error",false,error instanceof Error ? clean(error.message) : "unknown fixture error");
} finally {
	writeFileSync(join(evidence,"gateway.log"),clean(server.log()));
	writeFileSync(join(evidence,"native-events.json"),clean(JSON.stringify(server.rpcEvents,null,2))+"\n");
	writeFileSync(join(evidence,"native-commands.json"),clean(JSON.stringify(server.rpcCommands,null,2))+"\n");
	probe.stop(true);
	// Capture test-created ids and paths before stopping moves the isolated home to Trash.
	const isolated = productionSnapshot(server.harness.home);
	try { await observer.close(); }
	finally { await server.stop(); }
	const after=productionSnapshot();
	writeFileSync(join(evidence,"production-after.json"),JSON.stringify(after,null,2)+"\n");
	const added=after.paths.filter(path=>!before.paths.includes(path) && !path.startsWith("agents/"));
	const addedAgents=after.agents.filter(id=>!before.agents.includes(id));
	const agentChanges=[...new Set([...Object.keys(before.agentMtimes),...Object.keys(after.agentMtimes)])]
		.filter(path=>before.agentMtimes[path]!==after.agentMtimes[path])
		.map(path=>({path,beforeMtimeMs:before.agentMtimes[path] ?? null,afterMtimeMs:after.agentMtimes[path] ?? null}));
	const testAgentChanges=agentChanges.filter(row=>isolated.paths.includes(row.path)
		|| row.path.split("/").some(part=>isolated.agents.includes(part)));
	const existingAgentChanges=agentChanges.filter(row=>before.agents.includes(row.path.split("/")[1] ?? "")
		&& !testAgentChanges.includes(row));
	writeFileSync(join(evidence,"production-agent-changes.json"),JSON.stringify({
		agentChanges,existingAgentChanges,testAgentChanges,addedAgents,
		// mtimes alone cannot identify a writer. Do not silently allow unverified production activity.
		provenance:existingAgentChanges.length ? "unverified; requires production-writer evidence" : "no existing-agent changes",
	},null,2)+"\n");
	check("no production files created",added.length===0,{added});
	check("no test agent in production",addedAgents.length===0 && testAgentChanges.length===0,
		{before:before.agents,after:after.agents,testAgentChanges});
	check("production agent changes have verified provenance",existingAgentChanges.length===0,{existingAgentChanges});
	writeFileSync(join(evidence,"report.json"),clean(JSON.stringify({task:26,engine:"Aside CLI repl (rank 1)",checks,shots,cleanup,
		adversarial:{mutation:"Separate scratch-code mutation run",malformed:"N/A: fixed synthetic inputs",promptInjection:"N/A: no untrusted instructions",cancelResume:"N/A: one uninterrupted request",staleState:"Saved/applied SHA and fresh-session checks",dirtyWorktree:"Explicit path staging only",hungCommands:"Bounded REPL and event waits",flakyTests:"MutationObserver and protocol signals; no sleeps",misleadingSuccess:"Strict CHECKs, PNG dimensions and nonzero exit",interruptions:"N/A: no interruption requested"},
		pass:checks.every(row=>row.pass)},null,2))+"\n");
}
process.exit(checks.every(row=>row.pass)?0:1);
