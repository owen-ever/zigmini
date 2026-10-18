/**
 * Isolated phase-0 experiment driver. Run with SPIKE_HOME pointing at a disposable,
 * already patched installation. No production process is signalled.
 */
import assert from "node:assert/strict";
import { connect, type Socket } from "node:net";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Subprocess } from "bun";
import { freePort, isolatedBridgeEnvironment, waitForLine, within } from "../../../test/contract/harness.ts";
import { sampleResources, parseProcessRss, treeRss } from "../../../src/runtime/resource-sample.ts";

const REPO = new URL("../../..", import.meta.url).pathname;
const HOME = process.env.SPIKE_HOME;
if (!HOME || !HOME.startsWith("/tmp/zgw77.")) throw new Error("SPIKE_HOME must be an owned /tmp/zgw77.* installation");
const ROOT = mkdtempSync(join(tmpdir(), "zgw77-run-"));
const AGENT = join(ROOT, "agent");
const WORK = join(ROOT, "work");
const ENGINE = join(HOME, "omo/5.1.30-zgw/node_modules/omo-ai/bin/omo.js");
const OUT = join(import.meta.dir, "raw", process.env.SPIKE_STAGE ?? "base");
for (const dir of [AGENT, WORK, OUT, join(ROOT, "sessions")]) mkdirSync(dir, { recursive: true });
type Frame = Record<string, unknown>;
function isParked(frame: Frame): boolean {
	return frame.type === "session_parked" || (frame.type === "session_closed" && frame.reason === "handoff_parked");
}
type Proc = Subprocess<"ignore", "pipe", "pipe">;
const procs: { proc: Proc; drain: Promise<void>; label: string; output: string[] }[] = [];
const clients: Rpc[] = [];
const records: { experiment: string; data: unknown }[] = [];
function record(experiment: string, data: unknown) {
	records.push({ experiment, data });
	console.log(`RESULT ${experiment} ${JSON.stringify(data).slice(0, 1200)}`);
	writeFileSync(join(OUT, "results.json"), JSON.stringify({ root: ROOT, records }, null, 2));
}
const env = {
	...isolatedBridgeEnvironment({ PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8" }),
	HOME: join(ROOT, "home"), ZIGMINI_HOME: ROOT, ZGW_HOME: ROOT,
	OMO_CODING_AGENT_DIR: AGENT, SENPI_CODING_AGENT_DIR: AGENT, OMO_MEMORY_HOME: join(ROOT, "memory"),
	OMO_RUNTIME: "bun",
};
mkdirSync(env.HOME, { recursive: true });
async function spawn(label: string, args: string[], extra: Record<string, string> = {}, ready = /senpi rpc listening/) {
	const proc = Bun.spawn(args, { cwd: WORK, env: { ...env, ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const output: string[] = [];
	const monitor = waitForLine(proc, ready, label, 60_000, (text, source) => output.push(`[${source}]${text}`));
	procs.push({ proc, drain: monitor.drained, label, output });
	await monitor.ready;
	console.log(`OWNED ${label} ${proc.pid}`);
	return proc;
}
class Rpc {
	readonly frames: Frame[] = [];
	readonly waiters = new Set<{ pred: (frame: Frame) => boolean; resolve: (frame: Frame) => void }>();
	readonly pending = new Map<string, { resolve: (frame: Frame) => void; reject: (e: Error) => void }>();
	private counter = 0;
	private buffer = "";
	constructor(readonly socket: Socket, readonly label: string) {
		writeFileSync(join(OUT, `${label}.jsonl`), "");
		socket.on("data", (bytes) => {
			this.buffer += bytes.toString();
			for (;;) {
				const i = this.buffer.indexOf("\n");
				if (i < 0) break;
				const line = this.buffer.slice(0, i); this.buffer = this.buffer.slice(i + 1);
				if (!line.trim()) continue;
				const frame: Frame = JSON.parse(line);
				appendFileSync(join(OUT, `${label}.jsonl`), `${JSON.stringify(frame)}\n`);
				this.frames.push(frame);
				if (frame.type === "response" && typeof frame.id === "string") {
					this.pending.get(frame.id)?.resolve(frame);
					this.pending.delete(frame.id);
				}
				if (frame.type === "extension_ui_request" && frame.method === "select" &&
					Array.isArray(frame.options) && frame.options.includes("Allow once")) {
					this.send({ type: "extension_ui_response", id: frame.id, sessionId: frame.sessionId, value: "Allow once" });
				}
				for (const waiter of this.waiters) if (waiter.pred(frame)) {
					this.waiters.delete(waiter); waiter.resolve(frame);
				}
			}
		});
		socket.on("error", (error) => { for (const pending of this.pending.values()) pending.reject(error); });
		clients.push(this);
	}
	send(frame: Frame) { this.socket.write(`${JSON.stringify(frame)}\n`); }
	async command(type: string, data: Frame = {}, allowFailure = false): Promise<Frame> {
		const id = `${this.label}-${++this.counter}`;
		const promise = new Promise<Frame>((resolve, reject) => this.pending.set(id, { resolve, reject }));
		this.send({ id, type, ...data });
		const frame = await within(promise, `${this.label}:${type}`, 60_000);
		if (!allowFailure && frame.success !== true) throw new Error(JSON.stringify(frame));
		return frame;
	}
	async data(type: string, data: Frame = {}): Promise<Frame> {
		return (await this.command(type, data)).data as Frame;
	}
	event(pred: (frame: Frame) => boolean, mark = this.frames.length, timeout = 60_000): Promise<Frame> {
		const existing = this.frames.slice(mark).find(pred);
		if (existing) return Promise.resolve(existing);
		const waiter = { pred, resolve: (_frame: Frame) => {} };
		const promise = new Promise<Frame>((resolve) => { waiter.resolve = resolve; this.waiters.add(waiter); });
		return within(promise, `${this.label}:event`, timeout).finally(() => this.waiters.delete(waiter));
	}
	async open(name: string, path = join(ROOT, "sessions", `${name}.jsonl`)) {
		const data = await this.data("open_session", { cwd: WORK, sessionPath: path, retain_on_disconnect: true,
			kind: "interactive", auto_title: false, permissionPreset: "full-access" });
		assert.equal(typeof data.sessionId, "string");
		return { id: String(data.sessionId), path, state: data.state };
	}
	async turn(id: string, message = "hello") {
		const idle = this.event((f) => f.sessionId === id && f.type === "agent_idle");
		await this.command("prompt", { sessionId: id, message });
		await idle;
	}
}
async function rpc(socket: string, label: string) {
	const connection = connect(socket);
	await within(new Promise<void>((resolve, reject) => { connection.once("connect", resolve); connection.once("error", reject); }), label, 10_000);
	const client = new Rpc(connection, label);
	await client.command("get_protocol_info");
	await client.command("set_client_info", { width: 100, capabilities: ["question", "extension_events"] });
	return client;
}
async function host(label: string, extensions: string[] = []) {
	const socket = join(ROOT, `${label}.sock`);
	const proc = await spawn(label, ["bun", ENGINE, "--mode", "rpc", "--listen", `unix://${socket}`,
		"--session-dir", join(ROOT, "sessions"), ...extensions.flatMap((file) => ["-e", file])]);
	return { proc, client: await rpc(socket, label), socket };
}
async function processTree(root: number) {
	const output = await Bun.$`ps -axo pid,ppid,rss,command`.text();
	const rows = output.trim().split("\n").slice(1).flatMap((line) => {
		const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line);
		return match ? [{ pid: Number(match[1]), ppid: Number(match[2]), rss: Number(match[3]), command: match[4] }] : [];
	});
	const pids = new Set([root]);
	for (let pass = 0; pass < rows.length; pass++) {
		let added = false;
		for (const row of rows) if (pids.has(row.ppid) && !pids.has(row.pid)) { pids.add(row.pid); added = true; }
		if (!added) break;
	}
	return rows.filter((row) => pids.has(row.pid));
}
const gates = new Map<string, { entered: ReturnType<typeof Promise.withResolvers<void>>; release: ReturnType<typeof Promise.withResolvers<void>> }>();
function gate(name: string) {
	const value = { entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
	gates.set(name, value); return value;
}
const chunk = (delta: unknown, finish: string | null = null) =>
	`data: ${JSON.stringify({ id: "spike", object: "chat.completion.chunk", model: "fake-1", created: 0,
		choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const usage = `data: ${JSON.stringify({ id: "spike", object: "chat.completion.chunk", model: "fake-1", choices: [],
	usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\ndata: [DONE]\n\n`;
const answer = (text: string) => new Response(chunk({ role: "assistant", content: text }) + chunk({}, "stop") + usage, { headers: { "content-type": "text/event-stream" } });
const tool = (name: string, args: unknown) => new Response(chunk({ role: "assistant", tool_calls: [{
	index: 0, id: `spike_${name}`, type: "function", function: { name, arguments: JSON.stringify(args) },
}] }) + chunk({}, "tool_calls") + usage, { headers: { "content-type": "text/event-stream" } });
let compactGate: ReturnType<typeof gate> | undefined;
let compactRequestClaimed = false;
let proxy: ReturnType<typeof Bun.serve> | undefined;
async function resourceBaseline(label: string) {
	const proc = Bun.spawn(["ps", "-axo", "pid,ppid,rss,command"], { stdout: "pipe" });
	const ps = await new Response(proc.stdout).text(); await proc.exited;
	const rows = ps.trim().split("\n").slice(1).map((line) => line.trim().split(/\s+/));
	const fsevent = rows.filter((r) => r.slice(3).join(" ").endsWith("/fseventsd")).map((r) => Number(r[2]) * 1024);
	const owned = new Set([process.pid, ...procs.map((p) => p.proc.pid)]);
	for (const row of rows) if (row.slice(3).join(" ").includes(HOME) || row.slice(3).join(" ").includes(ROOT)) owned.add(Number(row[0]));
	for (let pass = 0; pass < rows.length; pass++) {
		let added = false;
		for (const row of rows) if (owned.has(Number(row[1])) && !owned.has(Number(row[0]))) {
			owned.add(Number(row[0])); added = true;
		}
		if (!added) break;
	}
	const big = rows.filter((r) => owned.has(Number(r[0])) && /(?:^|\/)(?:bun|node)$/.test(r[3] ?? "") && Number(r[2]) > 3 * 1024 ** 2);
	const disk = await Bun.$`df -h ${process.env.HOME ?? "redacted"}`.text();
	const conditions = await sampleResources(25645, process.pid);
	record(label, { fsevent, big, disk, conditions, productionOmoPid: 25645,
		productionOmoTreeRss: conditions.activeTreeRss, ownedDriverTreeRss: conditions.newTreeRss,
		heavyLock: existsSync("/tmp/zgw-heavy.lock/pid") ? readFileSync("/tmp/zgw-heavy.lock/pid", "utf8").trim() : null });
	assert(fsevent.every((rss) => rss <= 200 * 1024 ** 2) && big.length === 0, "resource stop threshold exceeded");
}
try {
	await resourceBaseline("preflight");
	const fakePort = freePort();
	const continuityPort = freePort();
	await spawn("fake", ["bun", join(REPO, "test/fixtures/fake-model.ts")], { FAKE_MODEL_PORT: String(fakePort) }, /fake model listening/);
	await spawn("continuity", ["bun", join(REPO, "test/fixtures/continuity-model.ts")], { FAKE_MODEL_PORT: String(continuityPort) }, /fake model listening/);
	const toolsSeen = new Map<string, unknown>();
	proxy = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, async fetch(req) {
		const body = await req.json() as { messages: { role: string; content?: unknown; tool_call_id?: string }[]; tools?: { function: { name: string; parameters: unknown } }[] };
		for (const t of body.tools ?? []) toolsSeen.set(t.function.name, t.function.parameters);
		writeFileSync(join(OUT, "tools.json"), JSON.stringify(Object.fromEntries(toolsSeen), null, 2));
		const text = (msg: { content?: unknown }) => typeof msg.content === "string" ? msg.content :
			Array.isArray(msg.content) ? msg.content.filter((part) => part?.type === "text").map((part) => part.text).join("\n") : "";
		const latest = [...body.messages].reverse().find((m) => m.role === "user");
		const message = latest ? text(latest) : "";
		if (compactGate && !compactRequestClaimed) {
			compactRequestClaimed = true;
			compactGate.entered.resolve(); await compactGate.release.promise;
			return answer("Preserve the experiment transcript and goal.");
		}
		if (/CONTINUITY_/.test(message)) return fetch(`http://127.0.0.1:${continuityPort}/v1/chat/completions`, {
			method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
		});
		const marker = /SPIKE_(STREAM|TOOL|MONITOR)/.exec(message)?.[1];
		if (marker) {
			if (marker === "STREAM") {
				const latch = gates.get("stream");
				assert(latch); latch.entered.resolve(); await latch.release.promise; return answer("stream released");
			}
			if (body.messages.some((m) => m.tool_call_id === "spike_eval")) return answer("spike parent idle");
			if (marker === "TOOL") return tool("eval", { language: "js", summary: "Run FIFO-latched isolated bash tool",
				code: `print(await tool.bash(${JSON.stringify({ command: `touch '${join(ROOT, "tool-started")}'; read latch < '${join(ROOT, "tool.fifo")}'; printf TOOL_DONE`, run_in_background: false })}))` });
			return tool("eval", { language: "js", summary: "Register isolated persistent file monitor",
				code: `print(await tool.monitor(${JSON.stringify({ description: "phase zero persistent marker", path: join(ROOT, "monitor-marker"), persistent: true })}))` });
		}
		return fetch(`http://127.0.0.1:${fakePort}/v1/chat/completions`, {
			method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
		});
	} });
	writeFileSync(join(AGENT, "models.json"), JSON.stringify({ providers: { fake: {
		baseUrl: `http://127.0.0.1:${proxy.port}/v1`, api: "openai-completions", apiKey: "fake",
		models: ["fake-1", "fake-2"].map((id) => ({ id, reasoning: true })),
	} } }));
	writeFileSync(join(AGENT, "settings.json"), JSON.stringify({
		defaultProvider: "fake", defaultModel: "fake-1", permissionPreset: "full-access",
		disabledBuiltinExtensions: ["mcp"], compaction: { enabled: false }, memory: { enabled: false },
	}));
	writeFileSync(join(AGENT, "auth.json"), JSON.stringify({ fake: { type: "api_key", key: "fake" } }));
	const initialAuth = readFileSync(join(AGENT, "auth.json"), "utf8");
	const initialSettings = readFileSync(join(AGENT, "settings.json"), "utf8");
	const ext = join(ROOT, "marker.ts");
	const extension = (marker: string) => `export default function(pi) {
		let ctx;
		pi.on("session_start", (_e,c) => { ctx=c; });
		pi.rpc.handle("spike.snapshot", () => ({ marker: "${marker}", pid: process.pid,
			sigusr1Listeners: process.listenerCount("SIGUSR1"), argv: process.argv, id: ctx.sessionManager.getSessionId(),
			path: ctx.sessionManager.getSessionFile(), branch: ctx.sessionManager.getBranch(), goalStoreFile: ctx.goalStoreFile }));
		pi.rpc.handle("spike.seed", () => { pi.appendEntry("senpi.todo-state", { phases: [{name:"spike",tasks:[{content:"Preserve experiment state",status:"pending"}]}] }); return {ok:true}; });
	}`;
	writeFileSync(ext, extension("v1"));
	const a = await host("A", [ext]);
	const b = await host("B", [ext]);
	if (!process.env.SPIKE_STAGE?.startsWith("drain")) {
	const memory = async (label: string, pid: number) => {
		const sample = await sampleResources(pid, 25645);
		record(label, { ...sample, candidatePid: pid, productionOmoPid: 25645, productionOmoTreeRss: sample.newTreeRss });
	};
	await memory("E4-empty", a.proc.pid);
	if (process.env.SPIKE_STAGE !== "remaining") {
	const first = await a.client.open("transfer");
	await a.client.turn(first.id);
	await a.client.command("extension_request", { sessionId: first.id, name: "spike.seed" });
	await a.client.command("set_model", { sessionId: first.id, provider: "fake", modelId: "fake-2" });
	const before = await a.client.data("extension_request", { sessionId: first.id, name: "spike.snapshot" });
	const beforeState = await a.client.data("get_state", { sessionId: first.id });
	const goalFile = before.goalStoreFile;
	if (typeof goalFile === "string") {
		mkdirSync(join(goalFile, ".."), { recursive: true });
		writeFileSync(goalFile, JSON.stringify({ version: 1, goal: { id: crypto.randomUUID(), threadId: before.id,
			objective: "Preserve experiment state", status: "paused", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } }));
	}
	const goalBefore = typeof goalFile === "string" && existsSync(goalFile) ? readFileSync(goalFile, "utf8") : null;
	const closeAt = performance.now();
	await a.client.command("close_session", { sessionId: first.id });
	const reopened = await b.client.open("transfer", first.path);
	const latencyMs = performance.now() - closeAt;
	const after = await b.client.data("extension_request", { sessionId: reopened.id, name: "spike.snapshot" });
	const afterState = await b.client.data("get_state", { sessionId: reopened.id });
	record("E1", { latencyMs, before, after, beforeState, afterState, goalUnchanged: typeof goalFile === "string" && readFileSync(goalFile, "utf8") === goalBefore });
	assert.equal(before.id, after.id);
	assert.deepEqual((after.branch as unknown[]).slice(0, (before.branch as unknown[]).length), before.branch);
	await b.client.command("close_session", { sessionId: reopened.id });
	}
	const one = await a.client.open("memory1");
	await a.client.turn(one.id); await memory("E4-one", a.proc.pid);
	const more = [one];
	for (let i = 2; i <= 5; i++) { const opened = await a.client.open(`memory${i}`); await a.client.turn(opened.id); more.push(opened); }
	await memory("E4-five", a.proc.pid);
	for (const opened of more) await a.client.command("close_session", { sessionId: opened.id });
	const production = await Bun.$`launchctl print gui/${process.getuid?.()}/com.zigmini.bridge`.text();
	const bridgePid = Number(/\bpid = (\d+)/.exec(production)?.[1]);
	assert(bridgePid > 0);
	record("E4-production-readonly", { bridgePid, ...(await sampleResources(bridgePid, null)) });
	const v1 = await a.client.open("ext1");
	const oldMarker = await a.client.data("extension_request", { sessionId: v1.id, name: "spike.snapshot" });
	writeFileSync(ext, extension("v2"));
	const v2 = await a.client.open("ext2");
	const otherHostExtension = await b.client.open("ext-new-host");
	record("E5", { oldMarker: oldMarker.marker,
		session1AfterEdit: (await a.client.data("extension_request", { sessionId: v1.id, name: "spike.snapshot" })).marker,
		session2: (await a.client.data("extension_request", { sessionId: v2.id, name: "spike.snapshot" })).marker,
		otherHostSession: (await b.client.data("extension_request", { sessionId: otherHostExtension.id, name: "spike.snapshot" })).marker });
	await a.client.command("close_session", { sessionId: v1.id }); await a.client.command("close_session", { sessionId: v2.id });
	await b.client.command("close_session", { sessionId: otherHostExtension.id });
	record("E2", { hosts: [a.proc.pid, b.proc.pid], agent: AGENT,
		protocols: [await a.client.data("get_protocol_info"), await b.client.data("get_protocol_info")],
		hostTrees: [await processTree(a.proc.pid), await processTree(b.proc.pid)],
		auth: readFileSync(join(AGENT, "auth.json"), "utf8"), settings: readFileSync(join(AGENT, "settings.json"), "utf8"),
		authUnchanged: readFileSync(join(AGENT, "auth.json"), "utf8") === initialAuth,
		settingsUnchanged: readFileSync(join(AGENT, "settings.json"), "utf8") === initialSettings,
		rpcFiles: readdirSync(AGENT, { recursive: true }).filter((file) => /rpc|shard|schema/i.test(String(file))),
		logWarnings: procs.flatMap((p) => p.output.filter((line) => /schema|conflict|error|warning/i.test(line))) });
	writeFileSync(join(OUT, "tools.json"), JSON.stringify(Object.fromEntries(toolsSeen), null, 2));
	record("E3-pending", { root: ROOT, hosts: [a.proc.pid, b.proc.pid] });
	} else {
		const state = (id: string) => a.client.data("get_state", { sessionId: id });
		const control = async (op: string, name: string) => {
			const response = await fetch(`http://127.0.0.1:${continuityPort}/__control/${op}/${name}`, {
				method: op === "entered" ? "GET" : "POST", signal: AbortSignal.timeout(60_000),
			}); assert(response.ok); return response.json();
		};
		const streaming = await a.client.open("streaming");
		const streamLatch = gate("stream");
		await a.client.command("prompt", { sessionId: streaming.id, message: "SPIKE_STREAM" });
		await within(streamLatch.entered.promise, "stream model entered", 30_000);
		const queued = await a.client.command("prompt", { sessionId: streaming.id, message: "queued followup",
			streamingBehavior: "followUp", clientInputId: "spike-queued" }, true);
		record("E3a-streaming-queued", { queued, state: await state(streaming.id) });
		await Bun.$`mkfifo ${join(ROOT, "tool.fifo")}`;
		const bash = await a.client.open("tool");
		const bashStart = a.client.event((f) => f.sessionId === bash.id && f.type === "tool_execution_start");
		const toolStarted = Promise.withResolvers<void>();
		const toolWatcher = watch(ROOT, (_event, filename) => { if (String(filename) === "tool-started") toolStarted.resolve(); });
		try {
			await a.client.command("prompt", { sessionId: bash.id, message: "SPIKE_TOOL" });
			await bashStart;
			await within(toolStarted.promise, "FIFO reader started", 30_000);
		} finally { toolWatcher.close(); }
		const required = await a.client.open("required");
		const requiredEvent = a.client.event((f) => f.sessionId === required.id && f.type === "extension_ui_request" && f.method === "question");
		await a.client.command("prompt", { sessionId: required.id, message: "please ask me something" });
		const requiredQuestion = await requiredEvent;
		const optional = await a.client.open("optional");
		const optionalEvent = a.client.event((f) => f.sessionId === optional.id && f.type === "extension_ui_request" && f.method === "question");
		await a.client.command("prompt", { sessionId: optional.id, message: "please ask me later" });
		const optionalQuestion = await optionalEvent;
		await a.client.event((f) => f.sessionId === optional.id && f.type === "agent_idle", 0);
		const child = await a.client.open("child");
		await control("hold", "handoff_child");
		const childEntered = control("entered", "handoff_child");
		await a.client.turn(child.id, "CONTINUITY_SETUP handoff_child");
		await childEntered;
		await a.client.command("prompt", { sessionId: child.id, message: "/goal pause" });
		const childEntries = await a.client.data("get_entries", { sessionId: child.id });
		const taskEntry = (childEntries.entries as { message?: { toolName?: string; details?: { task_id?: string } } }[])
			.findLast((entry) => entry.message?.toolName === "task");
		const taskId = taskEntry?.message?.details?.task_id;
		record("E3b-child-before", { taskId, entries: childEntries, tree: await processTree(a.proc.pid) });
		const childBefore = await a.client.command("extension_request", { sessionId: child.id, name: "omo.task.output",
			data: { task_id: taskId, mode: "status" } }, true);
		record("E3b-child-status-before", childBefore);
		const monitorSession = await a.client.open("monitor");
		await a.client.turn(monitorSession.id, "SPIKE_MONITOR");
		record("E3b-monitor-before", await a.client.data("get_entries", { sessionId: monitorSession.id }));
		const compact = await a.client.open("compact");
		await a.client.turn(compact.id);
		for (let i = 0; i < 6; i++) await a.client.command("append_user_message", { sessionId: compact.id, content: `context ${i} ${"x".repeat(10000)}` });
		compactGate = gate("compact");
		const compactRequest = a.client.command("compact", { sessionId: compact.id }).catch((error) => ({ error: String(error) }));
		await within(compactGate.entered.promise, "compaction model entered", 30_000);
		record("E3a-before-drain", { streaming: await state(streaming.id), bash: await state(bash.id),
			required: await state(required.id), optional: await state(optional.id), compact: await state(compact.id) });
		await resourceBaseline("before-drain");
		const parkMark = a.client.frames.length;
		const handoff = a.client.event((f) => f.type === "host_superseded", parkMark);
		const signalAt = performance.now();
		record("E3-launch-npm", { pid: a.proc.pid, ps: await processTree(a.proc.pid),
			runtime: await a.client.data("extension_request", { sessionId: streaming.id, name: "spike.snapshot" }),
			command: ["bun", ENGINE, "--mode", "rpc", "--listen", `unix://${a.socket}`, "--session-dir", join(ROOT, "sessions"), "-e", ext] });
		process.kill(a.proc.pid, "SIGUSR1");
		record("E3c-announcement", await handoff);
		const refusal = await a.client.command("open_session", { sessionPath: join(ROOT, "refused.jsonl"), cwd: WORK }, true);
		record("E3c-open-refusal", refusal);
		const during = await a.client.command("list_sessions", { include_workers: true }, true);
		record("E3a-during-drain", { during, parked: a.client.frames.slice(parkMark).filter(isParked) });
		const childPark = await a.client.event((f) => isParked(f) && f.sessionId === child.id, parkMark);
		const transferredChild = await b.client.open("child", child.path);
		record("E3b-child-after-park", { childPark, oldHostAlive: a.proc.exitCode === null,
			reopened: transferredChild, status: await b.client.command("extension_request", { sessionId: transferredChild.id,
				name: "omo.task.output", data: { task_id: taskId, mode: "status" } }, true),
			tree: await processTree(a.proc.pid) });
		const monitorPark = await a.client.event((f) => isParked(f) && f.sessionId === monitorSession.id, parkMark);
		const transferredMonitor = await b.client.open("monitor", monitorSession.path);
		record("E3b-monitor-after-park", { monitorPark, reopened: transferredMonitor });
		// Only exact model gate releases or UI responses end the held activities.
		streamLatch.release.resolve();
		const fifoWriter = Bun.spawn(["sh", "-c", `printf 'release\\n' > '${join(ROOT, "tool.fifo")}'`], { env, stdout: "pipe", stderr: "pipe" });
		assert.equal(await within(fifoWriter.exited, "FIFO release", 10_000), 0);
		const questionId = (requiredQuestion.questions as { id: string }[])[0]?.id;
		assert(questionId);
		a.client.send({ type: "extension_ui_response", sessionId: required.id, id: requiredQuestion.id,
			answers: { [questionId]: { selected: ["SQLite"] } } });
		compactGate.release.resolve();
		record("E3a-compaction-end", await compactRequest);
		const exitCode = await within(a.proc.exited, "drained host automatic exit", 90_000);
		record("E3d-exit", { pid: a.proc.pid, exitCode, elapsedMs: performance.now() - signalAt,
			events: a.client.frames.slice(parkMark), afterTree: await processTree(a.proc.pid) });
		record("E3b-child-after-host-exit", await b.client.command("extension_request", { sessionId: transferredChild.id,
			name: "omo.task.output", data: { task_id: taskId, mode: "status" } }, true));
		const childDeliveryMark = b.client.frames.length;
		const childDelivered = b.client.event((f) => f.type === "agent_idle" && f.sessionId === transferredChild.id, childDeliveryMark, 20_000)
			.then((event) => ({ delivered: true, event }), (error) => ({ delivered: false, error: String(error) }));
		const monitorDelivered = b.client.event((f) => f.type === "agent_idle" && f.sessionId === transferredMonitor.id, childDeliveryMark, 20_000)
			.then((event) => ({ delivered: true, event }), (error) => ({ delivered: false, error: String(error) }));
		writeFileSync(join(ROOT, "monitor-marker"), "triggered");
		await control("release", "handoff_child");
		record("E3b-child-release-status", await b.client.command("extension_request", { sessionId: transferredChild.id,
			name: "omo.task.output", data: { task_id: taskId, mode: "status" } }, true));
		record("E3b-wake-observed", { child: await childDelivered, monitor: await monitorDelivered });
		record("E3b-delivery", { frames: b.client.frames.slice(childDeliveryMark),
			monitorEntries: await b.client.data("get_entries", { sessionId: transferredMonitor.id }),
			childEntries: await b.client.data("get_entries", { sessionId: transferredChild.id }) });
		for (const item of [streaming, bash, required, optional, compact]) {
			const reopenMark = b.client.frames.length;
			const opened = await b.client.open(`reopen-${item.id}`, item.path);
			const snapshot = await b.client.data("get_state", { sessionId: opened.id });
			const originalState = item.state as { sessionId?: unknown } | undefined;
			assert.equal(snapshot.sessionId, originalState?.sessionId);
			record("E3c-reopened", { original: item, reopened: opened, state: snapshot });
			if (item === streaming) {
				if (snapshot.isStreaming || Number(snapshot.pendingMessageCount) > 0) {
					await b.client.event((frame) => frame.type === "agent_idle" && frame.sessionId === opened.id, reopenMark);
				}
				const entries = await b.client.data("get_entries", { sessionId: opened.id });
				const queuedCopies = (entries.entries as { message?: { role?: string; content?: { type?: string; text?: string }[] } }[])
					.filter((entry) => entry.message?.role === "user" && entry.message.content?.some((part) => part.text === "queued followup")).length;
				record("E3a-queued-delivery", { queuedCopies, entries });
				assert.equal(queuedCopies, 1);
			}
		}
		// Checkout form: use the exact .bin executable as engine.launchCommand does.
		const socket = join(ROOT, "checkout.sock");
		const bin = join(HOME, "omo/5.1.30-zgw/node_modules/.bin/omo");
		const checkout = await spawn("checkout", [bin, "--mode", "rpc", "--listen", `unix://${socket}`,
			"--session-dir", join(ROOT, "sessions"), "-e", ext]);
		const checkoutClient = await rpc(socket, "checkout");
		const checkoutSession = await checkoutClient.open("checkout");
		await checkoutClient.turn(checkoutSession.id);
		const checkoutMark = checkoutClient.frames.length;
		const checkoutHandoff = checkoutClient.event((f) => f.type === "host_superseded", checkoutMark);
		record("E3-launch-checkout", { pid: checkout.pid, ps: await processTree(checkout.pid),
			runtime: await checkoutClient.data("extension_request", { sessionId: checkoutSession.id, name: "spike.snapshot" }),
			command: [bin, "--mode", "rpc", "--listen", `unix://${socket}`, "--session-dir", join(ROOT, "sessions"), "-e", ext] });
		process.kill(checkout.pid, "SIGUSR1");
		record("E3-checkout-drain", { announcement: await checkoutHandoff,
			parked: await checkoutClient.event(isParked, checkoutMark),
			exitCode: await within(checkout.exited, "checkout empty drain exit", 60_000) });
		record("E3-tools", Object.fromEntries(toolsSeen));
	}
	await resourceBaseline("postflight");
} catch (error) {
	record("failure", { error: String(error), clients: clients.map((client) => ({ label: client.label, frames: client.frames })) });
	throw error;
} finally {
	for (const gate of gates.values()) gate.release.resolve();
	compactGate?.release.resolve();
	for (const client of clients) client.socket.destroy();
	const cleanup: unknown[] = [];
	for (const owned of procs.toReversed()) {
		if (owned.proc.exitCode === null && owned.proc.signalCode === null) owned.proc.kill("SIGTERM");
		try { await within(owned.proc.exited, `exit ${owned.label}`, 30_000); await within(owned.drain, `drain ${owned.label}`, 30_000); }
		catch (error) { cleanup.push(String(error)); }
		writeFileSync(join(OUT, `${owned.label}.log`), owned.output.join(""));
	}
	proxy?.stop(true);
	record("cleanup", { pids: procs.map((p) => p.proc.pid), errors: cleanup, root: ROOT });
	if (cleanup.length === 0) rmSync(ROOT, { recursive: true, force: true });
	if (cleanup.length > 0) throw new Error(`cleanup failed: ${cleanup.join("; ")}`);
}
