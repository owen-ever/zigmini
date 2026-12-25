// Diagnostic only (bug 736). Two real engine hosts of the pinned artifact share one agent folder, as the two engines of an
// update do. The session is synthetic and the model is a loopback script. Every write of a task record, a task event log,
// a workflow file and a workflow event is traced with the process that made it: one line per write, no content.
// "wait-for-exit" is the engine as it is. "released-mark" takes the previous-holder mark off the run file after the fold
// (what a take-over at once would need) and looks at what the next engine does with the child the old engine still runs.
// "released-by-engine" (named on the command line) is the check of the fix and needs an engine built with the patch
// workflow-takeover. Nothing is written by hand: the old engine lets go, the next one takes the run, the child ends after
// that, and the old engine is watched past the end of the child and of the run, until each timer its task extension had armed
// at that moment has fired or was cleared. Every wait is for a signal; the limits only end a run whose signal never comes.
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { childModel } from "../../../../test/fixtures/agent-child-engine.ts";
import { startTerminalWorld, type TerminalWorld } from "../../../../test/fixtures/agent-terminal-engine.ts";
import { bounded } from "../../../../test/fixtures/agent-tool-engine.ts";
import { filesUnder, whenFile } from "../../../../test/fixtures/child-transcript.ts";
import { removeOwnedTemp } from "../../../../test/fixtures/owned-temp.ts";

type Json = Record<string, any>;
const read = (file: string): Json => JSON.parse(readFileSync(file, "utf8"));
const isAlive = (pid: number): boolean => { try { return process.kill(pid, 0); } catch { return false; } };
const ENDED = ["completed", "failed", "cancelled"];
const TASK_ENDED = ["completed", "error", "cancelled", "lost"];
const DEFINITION = { key: "owner736", name: "owner736", nodes: [
	{ id: "first", category: "worker736", prompt: "TASK: CHILD736. Answer once." },
	{ id: "next", category: "worker736", prompt: "TASK: NEXT736. Answer once.", dependsOn: ["first"] },
] };

const tracer = (trace: string) => `import{appendFileSync as A736}from"node:fs";const T736=(k,p,x)=>{try{let d={};try{const q=JSON.parse(x);d=k==="task-record"?{id:q.task_id,status:q.status,res:q.residency_state,hostPid:q.host_pid,runner:q.runner_kind,node:q.owner&&q.owner.nodeId,epochs:q.notification&&[q.notification.run_epoch,q.notification.notified_epoch]}:k==="dag-file"?{status:q.status,seq:q.checkpointSeq,lease:q.leaseHolderPid,prev:q.previousLeaseHolderPid}:q}catch{}A736(${JSON.stringify(trace)},JSON.stringify({t:Date.now(),pid:process.pid,ppid:process.ppid,k,f:String(p).split("/").slice(-2).join("/"),...d})+"\\n")}catch{}};\n`;
// The names in the bundle change with every build, so an anchor holds the shape of the code and takes the names from it.
const ID = "[\\w$]+";
const ANCHORS: readonly (readonly [RegExp, string])[] = [
	[new RegExp(`(${ID}\\(\\(\\)=>\\(r\\.rename\\?\\?${ID}\\)\\(i,e\\),n,r\\))`, "g"), '$1;T736("task-record",e,t)'],
	[new RegExp(`(${ID}\\(e,o,\\{encoding:"utf8",flag:"wx"\\}\\))`, "g"), '($1,T736("task-record",e,o))'],
	[new RegExp(`(function ${ID}\\(e,t,n,r\\)\\{${ID}\\(${ID}\\(e,"logs"\\),\\{recursive:!0\\}\\);)`, "g"), '$1T736("task-event","logs/"+t+".jsonl",JSON.stringify({type:n.type}));'],
	[new RegExp(`(${ID}\\.renameSync\\(o,e\\),)`, "g"), '$1T736("dag-file",e,t),'],
	[new RegExp(`(let i=${ID}\\.openSync\\(t,"a"\\);)`, "g"), '$1T736("dag-event",t,JSON.stringify({type:e.type,seq:e.seq,reason:e.reason,nodeId:e.nodeId,to:e.to}));'],
];

/**
 * Follows the one-shot timers the task extension arms. When the file `<trace>.drain` appears, the ones that are armed then are
 * waited for, and the file `<trace>.drained-<pid>` says that the last of them has fired or was cleared.
 */
const timerTracer = (trace: string) => `import{writeFileSync as W736,existsSync as X736,watch as V736}from"node:fs";{const D=${JSON.stringify(trace)},live=new Set;let left;const S=globalThis.setTimeout,C=globalThis.clearTimeout;let count=0;const done=h=>{live.delete(h);if(left&&left.delete(h)&&left.size===0)say()};const say=()=>W736(D+".drained-"+process.pid,JSON.stringify({timers:count}));globalThis.setTimeout=Object.assign(function(f,ms,...a){if(!(new Error().stack||"").includes("omo-task"))return S(f,ms,...a);const h=S((...x)=>{done(h);return f(...x)},ms,...a);live.add(h);return h},S);globalThis.clearTimeout=Object.assign(function(h){done(h);return C(h)},C);const w=V736(D.slice(0,D.lastIndexOf("/")),()=>{if(left||!X736(D+".drain"))return;w.close();left=new Set(live);count=left.size;if(count===0)say()});w.unref()}\n`;

/** Puts the tracer into the task extension of this world's own copy of the engine. */
function traceWrites(w: TerminalWorld, trace: string): void {
	const plugin = realpathSync(join(w.engineRoot, "node_modules/omo-ai/plugin/extensions/omo-task.js"));
	if (!plugin.startsWith(`${realpathSync(w.temp)}/`)) throw new Error("engine copy is not this world's");
	let text = readFileSync(plugin, "utf8");
	for (const [anchor, traced] of ANCHORS) {
		if ([...text.matchAll(anchor)].length !== 1) throw new Error(`trace anchor changed:${anchor.source.slice(0, 40)}`);
		text = text.replace(anchor, traced);
	}
	const firstLine = text.indexOf("\n") + 1;
	writeFileSync(plugin, text.slice(0, firstLine) + tracer(trace) + timerTracer(trace) + text.slice(firstLine));
}

function processes(): Map<number, { ppid: number; command: string }> {
	const table = new Map<number, { ppid: number; command: string }>();
	for (const line of Bun.spawnSync(["ps", "-axww", "-o", "pid=,ppid=,command="]).stdout.toString().split("\n")) {
		const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
		if (match) table.set(Number(match[1]), { ppid: Number(match[2]), command: match[3]! });
	}
	return table;
}

const holdsRecords = (dir: string): number => readdirSync(dir, { recursive: true, encoding: "utf8" })
	.filter((path) => (path.endsWith(".jsonl") && path.includes("session")) || path.includes("usage")).length;

async function scenario(name: "wait-for-exit" | "released-mark" | "released-by-engine"): Promise<void> {
	const scratch = realpathSync(mkdtempSync(join(tmpdir(), "bug736-")));
	const trace = join(scratch, "writes");
	writeFileSync(trace, "");
	const stage = (label: string) => appendFileSync(trace, `${JSON.stringify({ t: Date.now(), stage: label })}\n`);
	const say = (label: string, value: unknown) => console.log(`ENGINE ${name} | ${label} | ${JSON.stringify(value)}`);
	const model = childModel();
	const hold = model.hold("CHILD736");
	const starts: Record<string, number> = { CHILD736: 0, NEXT736: 0 };
	/** A child's first request has no answer of its own yet: each one is one start of that child. */
	const respond = (body: Record<string, unknown>) => {
		const input = Array.isArray(body.input) ? body.input as Json[] : [];
		const first = !input.some((entry) => entry.role === "assistant" || entry.type === "function_call");
		const users = JSON.stringify(input.filter((entry) => entry.role === "user"));
		for (const token of Object.keys(starts)) if (first && users.includes(`TASK: ${token}`)) starts[token]! += 1;
		return model.respond(body);
	};
	const worlds: TerminalWorld[] = [];
	const seen = new Map<number, { ppid: number; command: string }>();
	const look = () => { for (const [pid, row] of processes()) seen.set(pid, row); };
	let step = "setup";
	async function world(extra: Record<string, string>): Promise<TerminalWorld> {
		const w = await startTerminalWorld("fixture736", "conv736", { model: (body) => respond(body), env: { ZGW_HOME: scratch, ZGW_PORT: "18736", ...extra } });
		worlds.push(w);
		traceWrites(w, trace);
		return w;
	}
	try {
		const a = await world({});
		mkdirSync(join(a.dirs.home, ".omo"), { recursive: true });
		writeFileSync(join(a.dirs.home, ".omo/omo.json"), JSON.stringify({ categories: { worker736: { model: "openai/fixture-terminal" } }, task: { default_execution_mode: "process" } }));
		const b = await world({ OMO_CODING_AGENT_DIR: a.dirs.agentDir, SENPI_CODING_AGENT_DIR: a.dirs.agentDir, HOME: a.dirs.home });
		// The fixture's client reads the host's key record from the world's own agent folder; both hosts use the first one's.
		rmSync(b.dirs.agentDir, { recursive: true });
		symlinkSync(a.dirs.agentDir, b.dirs.agentDir);
		await a.startHost();
		await b.startHost();
		/** Which host a process belongs to: its ancestors up to an engine this script started, else what its command names. */
		const side = (pid: number): string => {
			for (let at = pid, depth = 0; depth < 12; depth++) {
				const row = seen.get(at);
				if (row === undefined) break;
				if (row.ppid === process.pid) return row.command.includes(`${a.temp}/`) ? "old" : row.command.includes(`${b.temp}/`) ? "new" : "script";
				at = row.ppid;
			}
			const command = seen.get(pid)?.command ?? "";
			return command.includes(`${a.temp}/engine`) ? "old (by command)" : command.includes(`${b.temp}/engine`) ? "new (by command)" : "unknown";
		};
		const parent = await a.open({ managed: false });
		const ident = await a.identity(parent);
		// A session file with a turn in it makes the next host resume the same durable session, not a new one.
		const idle = a.waitFrame((frame) => frame.type === "agent_end" || frame.type === "agent_idle", "fixture turn");
		await a.command("prompt", { sessionId: parent, message: "fixture ready", streamingBehavior: "followUp" });
		await idle.promise;

		step = "start";
		const started = await a.exec(parent, "workflow", { action: "start", definition: DEFINITION });
		if (started.isError) throw new Error(`start:${String(started.details?.kind ?? started.code ?? started.outcome)}`);
		const run = String(started.details?.run_id);
		await bounded(hold.arrived, "child model request", 60_000);
		const path = filesUnder(a.dirs.agentDir, (file) => file.endsWith(`/dag/runs/${run}.json`))[0]!;
		const log = `${path.replace("/runs/", "/events/")}l`;
		const checkpoint = () => read(path);
		const events = (): Json[] => readFileSync(log, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
		const count = (type: string) => events().filter((event) => event.type === type).length;
		await whenFile(path, () => checkpoint().nodes.some((node: Json) => node.id === "first" && node.taskId), "child attachment", 20_000);
		const task = String(checkpoint().nodes.find((node: Json) => node.id === "first").taskId);
		const taskPath = filesUnder(a.dirs.agentDir, (file) => file.endsWith(`/tasks/${task}.json`))[0]!;
		const child = () => { const r = read(taskPath); return { status: r.status, residency: r.residency_state, hostPid: r.host_pid ?? null, runner: r.runner_kind ?? null, mode: r.execution_mode ?? null, epochs: [r.notification?.run_epoch, r.notification?.notified_epoch] }; };
		const runState = () => { const r = checkpoint(); return { status: r.status, lease: r.leaseHolderPid ?? null, previous: r.previousLeaseHolderPid ?? null, released: r.releasedLeaseHolderPid ?? null, seq: r.checkpointSeq,
			nodes: r.nodes.map((node: Json) => [node.id, node.state, node.error?.code].filter(Boolean).join(":")), resumed: count("dag.run.resumed"), lastPause: events().filter((event) => event.type === "dag.run.paused").at(-1)?.reason ?? null }; };
		const records = () => filesUnder(a.dirs.agentDir, (file) => /\/tasks\/[^/]+\.json$/.test(file)).map((file) => read(file)).filter((r) => r.owner?.runId === run)
			.map((r) => [r.owner.nodeId, r.task_id, r.status, r.residency_state, r.host_pid ?? "-"].join(":"));
		const oldPid = Number(checkpoint().leaseHolderPid);
		if (!Number.isInteger(oldPid)) throw new Error("the running run names no lease holder");
		look();
		say("START", { engine: read(join(a.engineRoot, "engine.json")).packages, oldPid, oldPidIs: side(oldPid), run, task, ...runState(), child: child(), starts });

		step = "handoff";
		const closed = a.waitFrame((frame) => frame.type === "session_closed" && frame.reason === "handoff_parked" && frame.sessionId === parent, "handoff close");
		await a.command("zgw_handoff_session", { sessionId: parent });
		await closed.promise;
		stage("fold-complete");
		look();
		say("FOLD", { oldAlive: isAlive(oldPid), ...runState(), child: child() });

		if (name === "released-mark") {
			stage("mark-removed");
			const { previousLeaseHolderPid: _mark, ...released } = checkpoint();
			writeFileSync(`${path}.probe.tmp`, JSON.stringify(released));
			renameSync(`${path}.probe.tmp`, path);
		}

		step = "open successor";
		const opened = await b.command("open_session", { sessionPath: ident.sessionFile, cwd: a.dirs.work, kind: "interactive", permissionPreset: "full-access" });
		const successor = String(opened.sessionId);
		await b.command("set_model", { sessionId: successor, provider: "openai", modelId: "fixture-terminal" });
		if ((await b.identity(successor)).durableSessionId !== ident.durableSessionId) throw new Error("different durable session");
		for (const args of [{ action: "attach", run_id: run }, { action: "start", definition: DEFINITION }]) {
			const result = await b.exec(successor, "workflow", args);
			say(`SUCCESSOR ${args.action}`, { outcome: result.outcome, isError: result.isError, kind: result.details?.kind ?? null, sameRun: result.details?.run_id === run, oldAlive: isAlive(oldPid), ...runState() });
		}
		let early = false;
		if (name !== "wait-for-exit") {
			const taken = await whenFile(log, () => count("dag.run.resumed") > 0, "take-over", 45_000).then(() => true, () => false);
			stage("take-over-seen");
			look();
			early = taken && isAlive(oldPid);
			say("TAKEOVER", { taken, oldAlive: isAlive(oldPid), ...runState(), child: child(), starts, records: records() });
		}

		step = "late child";
		stage("model-released");
		const transcript = filesUnder(a.dirs.agentDir, (file) => file.includes(`/children/${task}/`) && file.endsWith(".jsonl")).find((file) => readFileSync(file, "utf8").includes("CHILD736"));
		hold.release();
		const answered = transcript === undefined ? false
			: await whenFile(transcript, () => readFileSync(transcript, "utf8").includes('"role":"assistant"'), "late child answer", 30_000).then(() => true, () => false);
		const recordEnded = await whenFile(taskPath, () => TASK_ENDED.includes(read(taskPath).status), "child record end", 20_000).then(() => true, () => false);
		stage("late-child-seen");
		look();
		say("LATE", { transcriptFound: transcript !== undefined, answered, recordEnded, oldAlive: isAlive(oldPid), ...runState(), child: child(), starts });

		if (name === "wait-for-exit") {
			step = "crash";
			const stuck = runState();
			stage("old-engine-killed");
			const resumed = whenFile(log, () => count("dag.run.resumed") > 0, "claim after the old engine's end", 60_000).then(() => true, () => false);
			process.kill(oldPid, "SIGKILL");
			const claimed = await resumed;
			stage("claim-seen");
			look();
			say("CRASH", { claimed, oldAlive: isAlive(oldPid), ...runState(), child: child() });
			if (stuck.status === "paused" && stuck.resumed === 0 && claimed) {
				console.log(`ENGINE ${name} | FAIL bug736.symptom | the run stayed paused (session_shutdown) through attach and start on the next engine while the old engine lived, and went on only after the old engine's end`);
				process.exitCode = 1;
			}
		}
		step = "end";
		const ended = await whenFile(path, () => ENDED.includes(checkpoint().status), "run end", 90_000).then(() => true, () => false);
		stage("end");
		if (name === "released-by-engine") {
			// The run and its child have ended; what the old engine still had armed for them comes now or never.
			const drained = `${trace}.drained-${oldPid}`;
			writeFileSync(`${trace}.drain`, "");
			await whenFile(drained, () => readFileSync(drained, "utf8").endsWith("}"), "the old engine's timers", 360_000);
			stage("old-timers-drained");
			say("OLD_TIMERS", { ...read(drained), oldAlive: isAlive(oldPid) });
		}
		look();
		say("END", { ended, oldAlive: isAlive(oldPid), ...runState(), child: child(), starts, records: records() });

		const lines = readFileSync(trace, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line) as Json);
		const fold = lines.findIndex((line) => line.stage === "fold-complete");
		const late = lines.slice(fold + 1).filter((line) => line.pid !== undefined && side(line.pid).startsWith("old"));
		say("OLD_SIDE_WRITES_AFTER_FOLD", { count: late.length, byKind: Object.fromEntries([...new Set(late.map((line) => String(line.k)))].map((kind) => [kind, late.filter((line) => line.k === kind).length])) });
		if (name === "released-by-engine") {
			const order = lines.slice(0, fold).filter((line) => line.pid === oldPid);
			const release = order.at(-1);
			const checks = {
				takenWhileOldAlive: early, childEndedAfterTakeOver: recordEnded && lines.findIndex((line) => line.stage === "take-over-seen") < lines.findIndex((line) => line.stage === "late-child-seen"),
				releaseIsTheLastOldWrite: release?.k === "dag-file" && release.status === "paused" && release.prev === undefined, noOldWriteAfterFold: late.length === 0,
				runCompleted: runState().status === "completed", oneStartEach: starts.CHILD736 === 1 && starts.NEXT736 === 1, oldAliveAtTheEnd: isAlive(oldPid),
			};
			const failed = Object.entries(checks).filter(([, holds]) => !holds).map(([check]) => check);
			console.log(`ENGINE ${name} | ${failed.length === 0 ? "PASS" : `FAIL ${failed.join(",")}`} | ${JSON.stringify(checks)}`);
			if (failed.length > 0) process.exitCode = 1;
		}
		const writers = [...new Set(lines.flatMap((line) => line.pid === undefined ? [] : [Number(line.pid)]))];
		say("WRITERS", writers.map((pid) => ({ pid, side: side(pid), ppid: seen.get(pid)?.ppid ?? null, program: (seen.get(pid)?.command ?? "").split(" ").slice(0, 4).map((part) => basename(part)).join(" ") })));
		for (const line of lines) console.log(`ENGINE ${name} | TRACE | ${line.stage === undefined ? `${side(line.pid)} ` : ""}${JSON.stringify(line)}`);
	} catch (error) {
		console.log(`ENGINE ${name} | INCOMPLETE ${step} | ${String(error instanceof Error ? error.message : error).replaceAll(process.env.HOME ?? "\0", "~").split("\n")[0]!.slice(0, 240)}`);
		process.exitCode ||= 2;
	} finally {
		hold.release();
		for (const w of worlds.reverse()) {
			try {
				const receipt = await w.dispose();
				const kept = holdsRecords(w.temp);
				if (kept > 0) console.log(`ENGINE ${name} | KEPT | ${basename(w.temp)} holds ${kept} session or usage records; processes left ${receipt.processesLeft}`);
				else { removeOwnedTemp(w.temp); console.log(`ENGINE ${name} | CLEAN | ${basename(w.temp)} removed; processes left ${receipt.processesLeft}`); }
			} catch (error) {
				console.log(`ENGINE ${name} | CLEAN_FAILED | ${basename(w.temp)} ${String(error instanceof Error ? error.message : error).split("\n")[0]!.slice(0, 120)}`);
				process.exitCode = 3;
			}
		}
		if (holdsRecords(scratch) > 0) console.log(`ENGINE ${name} | KEPT | ${basename(scratch)} holds session or usage records`);
		else removeOwnedTemp(scratch);
	}
}

if (process.argv[2] === "released-by-engine") await scenario("released-by-engine");
else {
	await scenario("wait-for-exit");
	await scenario("released-mark");
}
