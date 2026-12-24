// Diagnostic only. Both hosts use the pinned artifact, a synthetic session and a loopback model.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, basename } from "node:path";
import { tmpdir } from "node:os";
import { startTerminalWorld, type TerminalWorld } from "../../../../test/fixtures/agent-terminal-engine.ts";
import { childModel } from "../../../../test/fixtures/agent-child-engine.ts";
import { bounded } from "../../../../test/fixtures/agent-tool-engine.ts";
import { filesUnder, whenFile } from "../../../../test/fixtures/child-transcript.ts";
import { removeOwnedTemp } from "../../../../test/fixtures/owned-temp.ts";

const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "bug736-")));
const trace = join(scratch, "writes");
const stage = (name: string) => appendFileSync(trace, `--- ${name}\n`);
const model = childModel();
const hold = model.hold("CHILD736");
const worlds: TerminalWorld[] = [];
let cleanupOK = true;
let step = "setup";
async function world(extra: Record<string, string>) {
	const w = await startTerminalWorld("fixture736", "conv736", {
		model: body => model.respond(body), env: { ZGW_HOME: scratch, ZGW_PORT: "18736", ...extra },
	});
	worlds.push(w);
	// Observe a successful rename, not just a promise or a change to a cached record. No payload is logged.
	const plugin = realpathSync(join(w.engineRoot, "node_modules/omo-ai/plugin/extensions/omo-task.js"));
	if (!plugin.startsWith(realpathSync(w.temp) + "/")) throw Error("not owned");
	const src = readFileSync(plugin, "utf8");
	const anchor = "jE(()=>(r.rename??OE)(i,e),n,r)";
	if (src.split(anchor).length !== 2) throw Error("artifact writer anchor changed");
	writeFileSync(plugin, `import{appendFileSync as trace736}from"node:fs";\n` + src.replace(anchor, `${anchor};if(e.includes("/tasks/")&&e.endsWith(".json")){let q=JSON.parse(t);trace736(${JSON.stringify(trace)},JSON.stringify({pid:process.pid,id:q.task_id,status:q.status,notification:q.notification?.status,residency:q.residency_state})+"\\n")}`));
	return w;
}
try {
	const a = await world({});
	mkdirSync(join(a.dirs.home, ".omo"), { recursive: true });
	writeFileSync(join(a.dirs.home, ".omo/omo.json"), JSON.stringify({ categories: { worker736: { model: "openai/fixture-terminal" } }, task: { default_execution_mode: "process" } }));
	const b = await world({ OMO_CODING_AGENT_DIR: a.dirs.agentDir, SENPI_CODING_AGENT_DIR: a.dirs.agentDir, HOME: a.dirs.home });
	await a.startHost();
	await b.startHost();
	const parent = await a.open({ managed: false });
	const ident = await a.identity(parent);
	// A non-empty session file makes the successor resume the durable parent, not a fresh UUID.
	const idle = a.waitFrame(f => f.type === "agent_end" || f.type === "agent_idle", "fixture turn");
	await a.command("prompt", { sessionId: parent, message: "fixture ready", streamingBehavior: "followUp" });
	await idle.promise;
	step = "start";
	const definition = { key: "owner736", name: "owner736", nodes: [
		{ id: "first", category: "worker736", prompt: "TASK: CHILD736. Answer once." },
		{ id: "next", category: "worker736", prompt: "TASK: NEXT736. Answer once.", dependsOn: ["first"] },
	] };
	const started = await a.exec(parent, "workflow", { action: "start", definition });
	if (started.isError) throw Error(`start:${started.code ?? started.details?.kind}`);
	const run = String(started.details?.run_id);
	await bounded(hold.arrived, "child model request", 60_000);
	const path = filesUnder(a.dirs.agentDir, p => p.endsWith(`/dag/runs/${run}.json`))[0];
	const log = path.replace("/runs/", "/events/") + "l";
	const checkpoint = () => read(path);
	const events = () => readFileSync(log, "utf8").trimEnd().split("\n").map(s => JSON.parse(s));
	const ready = () => checkpoint().nodes.some((n: { id: string; taskId?: string }) => n.id === "first" && n.taskId);
	await whenFile(path, ready, "child attachment", 20_000);
	const task = checkpoint().nodes.find((n: { id: string }) => n.id === "first").taskId;
	const taskPath = filesUnder(a.dirs.agentDir, p => p.endsWith(`/tasks/${task}.json`))[0];
	const oldPid = checkpoint().leaseHolderPid;
	console.log("START", JSON.stringify({ artifact: read(join(a.engineRoot, "engine.json")).packages, oldPid, run, task, status: checkpoint().status }));
	step = "handoff";
	const closed = a.waitFrame(f => f.type === "session_closed" && f.reason === "handoff_parked" && f.sessionId === parent, "handoff close");
	await a.command("zgw_handoff_session", { sessionId: parent });
	await closed.promise;
	stage("fold-complete");
	console.log("FOLD", JSON.stringify({ alive: process.kill(oldPid, 0), previous: checkpoint().previousLeaseHolderPid, status: checkpoint().status, lastPause: events().filter(e => e.type === "dag.run.paused").at(-1)?.reason, child: read(taskPath).status }));
	step = "open successor";
	const opened = await b.command("open_session", { sessionPath: ident.sessionFile, cwd: a.dirs.work, kind: "interactive", permissionPreset: "full-access" });
	const newSession = String(opened.sessionId);
	if ((await b.identity(newSession)).durableSessionId !== ident.durableSessionId) throw Error("different durable session");
	for (const args of [{ action: "attach", run_id: run }, { action: "start", definition }]) {
		const result = await b.exec(newSession, "workflow", args);
		console.log("SUCCESSOR", args.action, JSON.stringify({ kind: result.details?.kind, sameRun: result.details?.run_id === run, status: checkpoint().status, oldAlive: process.kill(oldPid, 0) }));
		if (result.isError || result.details?.run_id !== run) throw Error(`successor ${args.action}`);
	}
	step = "late child";
	stage("release-model");
	// The child's own transcript, unlike its parent's task record, is written also while detached.
	const childFiles = filesUnder(a.dirs.agentDir, p => p.includes(`/children/${task}/`) && p.endsWith(".jsonl"));
	const transcript = childFiles.find(p => readFileSync(p, "utf8").includes("CHILD736"));
	hold.release();
	if (transcript) await whenFile(transcript, () => readFileSync(transcript, "utf8").includes('"role":"assistant"'), "late child answer", 30_000);
	console.log("LATE", JSON.stringify({ transcriptObserved: !!transcript, child: read(taskPath).status, run: checkpoint().status, oldAlive: process.kill(oldPid, 0) }));
	step = "crash";
	stage("before-kill");
	const resumed = whenFile(path, () => events().some(e => e.type === "dag.run.resumed"), "claim after crash", 60_000);
	process.kill(oldPid, "SIGKILL");
	await resumed;
	console.log("CRASH", JSON.stringify({ resumed: true, status: checkpoint().status, events: events().filter(e => e.type.startsWith("dag.run.")).map(e => e.type) }));
	console.log("FAIL bug736.handoff: successor attach/start did not resume while predecessor lived");
	process.exitCode = 1;
} catch (e) {
	console.log("INCOMPLETE", step, String(e instanceof Error ? e.message : e).replaceAll(process.env.HOME ?? "\0", "~").split("\n")[0].slice(0, 220));
	process.exitCode = 2;
} finally {
	hold.release();
	if (existsSync(trace)) for (const line of readFileSync(trace, "utf8").trimEnd().split("\n")) console.log("TRACE", line);
	for (const w of worlds.reverse()) {
		try { const receipt = await w.dispose(); console.log("CLEAN", basename(w.temp), receipt.processesLeft); removeOwnedTemp(w.temp); }
		catch { cleanupOK = false; console.log("CLEAN_FAILED", basename(w.temp)); }
	}
	removeOwnedTemp(scratch);
	if (!cleanupOK) process.exitCode = 3;
}
