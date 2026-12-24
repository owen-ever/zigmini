/**
 * Agent isolation todo 7 (plan agent-isolation-review-20261114): a managed agent's real eval, shell, raw RPC bash and command monitor run
 * only in the restricted executor, on the real registered path.
 *
 * The engine is the shared E2 clone with the test-only candidate patches (test/fixtures/agent-tool-engine.ts), launched with the
 * production bridge extensions (agent-control registers the session's executor). Grants come from the real flow: the owner's editor
 * grant for read and write, a held call, its card and the owner's allow for bash, eval and monitor, delivered by the production
 * deliverer. Model answers come from the fixture's local scripted HTTP server; no paid or subscription model is called. The kernel
 * home guard of the fixture stays on and unchanged: a guarded process cannot apply another profile, so the executor's launch and trash run
 * through the fixture's execution host (test/fixtures/agent-exec-host.py), a process started before the guard that only runs the
 * executor's exact sandbox-exec launch (its default-deny profile, a root under the temp folder) and the trash of such a root.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REAL_HOME, OWNER, object, startAgentToolEngine, type AgentToolEngine, type Json } from "../fixtures/agent-tool-engine.ts";
import { stopOwnedProcesses } from "../../host/omo-bridge/agent-execution.ts";
import { SCAN_LIMITS, SCAN_TOO_LARGE_REASON } from "../../host/omo-bridge/agent-control.ts";
import { escapeCommand, forkChainCommand, groupRunning, killGroupLeft } from "../unit/agent-isolation-t07.guards.ts";
import { engineExports } from "../fixtures/engine-exports.ts";

const AGENT = "agent-t07";
const CONV = "conv-t07";
const RESTRICTED = Symbol.for("senpi.restrictedExecution");
let h: AgentToolEngine;
const evidence: Json[] = [];
let inputs = 0;
let binding: Awaited<ReturnType<ReturnType<AgentToolEngine["registeredAgent"]>["bindOpen"]>>["binding"];
const agent = () => h.registeredAgent();
const knowledge = (path: string) => join(agent().knowledge, path);

/** One owner turn whose model answer calls `tool`; returns that call's tool result text (recorded as the Hub records an owner input). */
async function callTool(tool: string, args: Json): Promise<string> {
	const inputId = `t07-input-${++inputs}`;
	const seq = h.store.appendEvent(CONV, "message.user", { text: `${tool} ${JSON.stringify(args)}` }).seq;
	h.store.appendEvent(CONV, "main.input", { origin: "user", input_ref: { message_seq: seq }, session_path: h.manager.getSessionFile(), handoff: null,
		input_id: inputId, wire_message: inputId, native_identity: true });
	const before = (await h.toolResults()).length;
	await h.turn(`CALL ${tool} ${JSON.stringify(args)}`, inputId);
	const results = (await h.toolResults()).slice(before);
	expect(results).toHaveLength(1);
	return (object(results[0]).content as unknown[]).map(object).map((part) => String(part.text ?? "")).join("\n");
}
type ExecEvent = { readonly phase: "released" | "refused"; readonly kind: string; readonly root: string | null; readonly stopped?: number;
	readonly published?: string[]; readonly refused?: { name: string; reason: string }[]; readonly reason?: string };
/** The executor's next zgw.agent_exec event (subscribed before the trigger). */
function nextExec(label: string) {
	const wait = h.waitFor((event) => event.type === "extension_event" && event.name === "zgw.agent_exec", label);
	return { promise: wait.promise.then((event) => object(event.data) as unknown as ExecEvent), cancel: wait.cancel };
}
/**
 * The engine's eval-only routing withholds bash and monitor from direct calls while codemode's eval is registered, and a held call
 * nested in an eval cell gets no card yet (plan todo 15). Their grants are therefore asked on the direct path of a session without
 * codemode; the production routing (eval -> tools.bash) then runs with the same grant once codemode is back.
 */
function codemode(enabled: boolean): void {
	const path = join(h.temp, "agent/settings.json");
	const settings = JSON.parse(readFileSync(path, "utf8")) as { disabledBuiltinExtensions: string[] };
	settings.disabledBuiltinExtensions = enabled ? ["mcp"] : ["mcp", "codemode"];
	writeFileSync(path, JSON.stringify(settings));
}
/** The owner's managed open of the agent: (by default) every grant revoked, the owner's editor grants, a fresh session, the Hub's bind and first push. */
async function open(tools: readonly ("read" | "write")[], revoke = true) {
	if (revoke) for (const grant of h.store.toolPermissions["grants"](AGENT).filter((row) => row.state === "active")) {
		h.store.toolPermissions.revokeGrant(AGENT, grant.id, { operationId: randomUUID(), expectedRevision: grant.revision }, OWNER);
	}
	for (const tool of tools) h.store.toolPermissions.ownerGrant(AGENT, { operationId: randomUUID(), toolName: tool, operations: tool === "read" ? ["list", "read"] : ["write"] }, OWNER);
	await h.restartEngine({ fresh: true, sessionContext: agent().context });
	// The Hub's handshake (src/omo/client.ts): extension events (zgw.agent_exec among them) reach the host only after this declaration.
	await h.ok("set_client_info", { width: 100, capabilities: ["question", "extension_events"] });
	const opened = await agent().bindOpen();
	expect(opened.pushed.state).toBe("applied");
	binding = opened.binding;
}
/** A held call of `tool`, its card and the owner's allow, then the production deliverer runs it once; returns its stored result text. */
async function heldAllowedDelivered(tool: string, args: Json): Promise<string> {
	const card = h.waitForGateway((call) => call.path === "/internal/agent-tools/request", `card:${tool}`);
	let invocationId: string, operationId: string;
	try {
		const raw = await callTool(tool, args);
		let pending: { state: string; operationId: string };
		try { pending = JSON.parse(raw); } catch { throw new Error(`held_call_not_pending:${tool}:${raw.slice(0, 400)}`); }
		expect(pending.state).toBe("permission_pending");
		operationId = pending.operationId;
		const answer = await card.promise;
		expect(answer.status).toBe(200);
		const decisionId = String(object(answer.body).decisionId);
		const record = h.store.toolPermissions.requestByDecision(decisionId)!;
		const answered = h.store.answerAgentToolDecision(decisionId, { expectedRevision: h.store.getDecision(decisionId)!.revision, submissionId: randomUUID(),
			mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: record.proposalDigest } } }, OWNER);
		invocationId = answered.result!.invocationId!;
	} finally { card.cancel(); }
	const outcome = await h.deliverer(() => true, binding).deliver(invocationId);
	expect(outcome.state).toBe("resumed");
	const stored = (await h.entries("agent_tool_result")).find((entry: Json) => object(entry.data).operationId === operationId)!;
	return (object(object(stored.data).result).content as unknown[]).map(object).map((part) => String(part.text ?? "")).join("\n");
}
const rootOf = (text: string) => /home=(\S+)/.exec(text)?.[1] ?? "";
const processes = async (marker: string) => (await Bun.$`/bin/ps -axo command=`.quiet().text()).split("\n").filter((line) => line.includes(marker)).length;
/** Running: the process exists and has not exited (an exited one waiting to be reaped is a zombie, state Z). */
const running = (pid: number) => {
	const state = Bun.spawnSync(["/bin/ps", "-o", "stat=", "-p", String(pid)]).stdout.toString().trim();
	return state !== "" && !state.startsWith("Z");
};

beforeAll(async () => {
	h = await startAgentToolEngine("agent-tool-restricted-exec-", { registered: { agentId: AGENT, convId: CONV } });
	h.store.createConversation(CONV, "agent", AGENT);
	h.store.toolPermissions.startManaged(AGENT);
	writeFileSync(knowledge("MEMORY.md"), "memo-t07\n");
	writeFileSync(knowledge("source/doc.txt"), "doc-t07\n");
}, 180_000);

afterAll(async () => {
	console.log(`AGENT_ISOLATION_T07_EVIDENCE ${JSON.stringify(evidence)}`);
	if (h && !h.disposed) await h.dispose({ file: "t07-restricted-exec.json", body: { evidence } });
}, 60_000);

test("T07-H bash: a granted shell computes in its own scratch root (a copy of the readable knowledge, the only home and cwd) and publishes its outputs through the file adapter", async () => {
	codemode(false);
	await open(["read", "write"]);
	expect(h.session.hasExternalPermissionAuthority()).toBe(true);
	expect(((globalThis as Record<symbol, unknown>)[RESTRICTED] as WeakMap<object, unknown>).has(h.manager)).toBe(true);
	const released = nextExec("held bash release");
	let text: string, event: ExecEvent;
	try {
		text = await heldAllowedDelivered("bash", { command: "echo calc=$((6*7)); echo home=$HOME; echo pwd=$(pwd); cat MEMORY.md source/doc.txt; mkdir -p outputs; echo made > outputs/r.txt" });
		event = await released.promise;
	} finally { released.cancel(); }
	const root = rootOf(text);
	expect(text).toContain("calc=42");
	expect(root).toMatch(/\/zgw-agent-exec-[^/]+$/);
	expect(text).toContain(`pwd=${root}`);
	expect(text).toContain("memo-t07");
	expect(text).toContain("doc-t07");
	expect(text).toContain('[agent_exec_outputs] {"published":["outputs/r.txt"],"refused":[]}');
	expect([event.phase, event.kind, event.root, event.published]).toEqual(["released", "bash", root, ["outputs/r.txt"]]);
	expect(readFileSync(knowledge("outputs/r.txt"), "utf8")).toBe("made\n");
	expect([existsSync(root), await stopOwnedProcesses(root)]).toEqual([false, 0]);
	// A later call of the granted tool runs at once, in a new root.
	const direct = await callTool("bash", { command: "echo direct-$((2+3)) home=$HOME" });
	expect(direct).toContain("direct-5");
	expect(rootOf(direct)).not.toBe(root);
	expect(existsSync(rootOf(direct))).toBe(false);
	evidence.push({ id: "QA-T07-H/bash", rootPrefix: "zgw-agent-exec-", published: event.published, rootLeft: 0, processesLeft: 0, copy: ["MEMORY.md", "source/doc.txt"] });
}, 180_000);

test("T07-H raw RPC bash: the host's raw bash command of the managed session runs in the same restricted executor", async () => {
	const released = nextExec("rpc release");
	let reply: Json, event: ExecEvent;
	try {
		reply = await h.rpc("bash", { command: "echo rpc-home=$HOME; echo token=${ZGW_TOKEN:-none}" });
		event = await released.promise;
	} finally { released.cancel(); }
	expect(reply.success).toBe(true);
	const output = String(object(reply.data).output);
	expect(output).toMatch(/rpc-home=\S*\/zgw-agent-exec-/);
	expect(output).toContain("token=none");
	expect([event.phase, event.kind, existsSync(String(event.root))]).toEqual(["released", "rpc", false]);
	evidence.push({ id: "QA-T07-H/raw-rpc", kind: event.kind, rootLeft: 0 });
}, 120_000);


test("T07-H monitor: a granted command monitor runs in its own restricted root and its result file is published", async () => {
	const released = nextExec("monitor release");
	let started: string, event: ExecEvent;
	try {
		started = await heldAllowedDelivered("monitor", { command: "mkdir -p outputs; echo mon-home=$HOME > outputs/m.txt", description: "t07 monitor" });
		event = await released.promise;
	} finally { released.cancel(); }
	expect(started).toContain("Monitor started");
	expect([event.phase, event.kind, event.published]).toEqual(["released", "monitor", ["outputs/m.txt"]]);
	expect(readFileSync(knowledge("outputs/m.txt"), "utf8")).toBe(`mon-home=${event.root}\n`);
	expect(existsSync(String(event.root))).toBe(false);
	evidence.push({ id: "QA-T07-H/monitor", kind: event.kind, published: event.published, rootLeft: 0 });
}, 180_000);

test("T07-F: a timeout and a surviving descendant are stopped, and their roots trashed", async () => {
	const timed = nextExec("timeout release");
	let text: string, event: ExecEvent;
	try {
		text = await callTool("bash", { command: "/bin/sleep 37.25", timeout: 2 });
		event = await timed.promise;
	} finally { timed.cancel(); }
	expect(text).toContain("timed out");
	expect([event.phase, existsSync(String(event.root)), await processes("sleep 37.25")]).toEqual(["released", false, 0]);
	const kept = nextExec("descendant release");
	let started: string, descendant: ExecEvent;
	try {
		started = await callTool("bash", { command: "/usr/bin/nohup /bin/sleep 41.75 >/dev/null 2>&1 & echo started" });
		descendant = await kept.promise;
	} finally { kept.cancel(); }
	expect(started).toContain("started");
	expect(descendant.stopped).toBeGreaterThanOrEqual(1);
	expect([existsSync(String(descendant.root)), await processes("sleep 41.75")]).toEqual([false, 0]);
	evidence.push({ id: "QA-T07-F/timeout-descendant", timeoutRootLeft: 0, descendantStopped: descendant.stopped, descendantsLeft: 0 });
}, 120_000);

test("T07-F: a descendant that leaves its session, its working folder and its parents is stopped at release and counted; its root is gone and the launch cannot make it again", async () => {
	const released = nextExec("escaped release");
	let text = "", event: ExecEvent;
	let escaped = 0;
	try {
		// The escaped process keeps trying to make its root again and to write into it.
		text = await callTool("bash", { command: escapeCommand('"/bin/sh","-c","while :; do /bin/mkdir -p \\$HOME; echo again > \\$HOME/again.txt; /bin/sleep 0.2; done"') });
		escaped = Number(/esc=(\d+)/.exec(text)?.[1] ?? 0);
		event = await released.promise;
	} finally {
		released.cancel();
		if (escaped > 0 && running(escaped)) process.kill(escaped, "SIGKILL");
	}
	expect(escaped).toBeGreaterThan(0);
	expect([event.phase, event.kind]).toEqual(["released", "bash"]);
	expect(event.stopped).toBeGreaterThanOrEqual(1);
	// The release waited for the stopped processes to exit before it trashed the root: nothing of the launch is left to make it again.
	expect([running(escaped), existsSync(String(event.root)), existsSync(join(String(event.root), "again.txt"))]).toEqual([false, false, false]);
	evidence.push({ id: "QA-T07-F/escaped-descendant", stopped: event.stopped, escapedRunning: 0, rootLeft: 0 });
}, 120_000);

test("T07-F: a process that keeps forking and exiting is stopped at release; the release resolves, counts it, and leaves no process and no root", async () => {
	const released = nextExec("fork chain release");
	let text = "", event: ExecEvent;
	let pg = 0;
	try {
		text = await callTool("bash", { command: forkChainCommand() });
		pg = Number(/pg=(\d+)/.exec(text)?.[1] ?? 0);
		event = await released.promise;
	} finally {
		released.cancel();
		if (pg > 0) killGroupLeft(pg);
	}
	expect(pg).toBeGreaterThan(0);
	expect([event.phase, event.kind]).toEqual(["released", "bash"]);
	expect(event.stopped).toBeGreaterThanOrEqual(1);
	expect([existsSync(String(event.root)), groupRunning(pg)]).toEqual([false, 0]);
	evidence.push({ id: "QA-T07-F/fork-chain", stopped: event.stopped, chainRunning: 0, rootLeft: 0 });
}, 120_000);

test("T07-F: a failed copy and an aborted launch start nothing and leave no root; a publication without the write grant is refused and reported", async () => {
	// More entries than the copy limit (SCAN_LIMITS): the copy fails after its root was made.
	const many = knowledge("notes/many");
	mkdirSync(many, { recursive: true });
	for (let index = 0; index <= SCAN_LIMITS.entries; index++) writeFileSync(join(many, `f${index}`), "");
	const refused = nextExec("copy refusal");
	let text: string, event: ExecEvent;
	try {
		text = await callTool("bash", { command: "echo should-not-run > outputs/copy.txt; echo ran-anyway" });
		event = await refused.promise;
	} finally { refused.cancel(); renameSync(many, join(h.temp, "t07-many")); }
	expect(text).not.toContain("ran-anyway");
	expect(text).toContain("agent_scan_too_large");
	expect([event.phase, event.reason, existsSync(String(event.root)), existsSync(knowledge("outputs/copy.txt"))]).toEqual(["refused", SCAN_TOO_LARGE_REASON, false, false]);
	// An aborted launch: the engine's PTY spawn of this managed session with an aborted signal never reaches the terminal manager.
	const { spawnCommandSession } = await engineExports(join(h.engine, "node_modules/@code-yeongyu/senpi/dist"), "spawnCommandSession");
	let creates = 0, prepares = 0;
	const registry = (globalThis as Record<symbol, unknown>)[RESTRICTED] as WeakMap<object, { prepare(request: unknown): Promise<unknown> }>;
	const real = registry.get(h.manager)!;
	registry.set(h.manager, { prepare: (request) => { prepares++; return real.prepare(request); } });
	try {
		await expect(spawnCommandSession({ getSessionContext: () => ({ sessionManager: h.manager }), manager: { create: async () => { creates++; throw new Error("unreachable"); } },
			getEnv: () => ({}) }, { command: "echo x", cols: 80, rows: 24, kind: "bash", signal: AbortSignal.abort() })).rejects.toThrow("agent_exec_aborted");
	} finally { registry.set(h.manager, real); }
	expect([creates, prepares]).toEqual([0, 0]);
	// Without the write grant the outputs stay in the root and go to the Trash with it.
	const grant = h.store.toolPermissions["grants"](AGENT).find((row) => row.state === "active" && row.toolKey.originalName === "write")!;
	h.store.toolPermissions.revokeGrant(AGENT, grant.id, { operationId: randomUUID(), expectedRevision: grant.revision }, OWNER);
	binding = (await agent().bindOpen()).binding;
	const unpublished = nextExec("unpublished release");
	let note: string, release: ExecEvent;
	try {
		note = await callTool("bash", { command: "mkdir -p outputs; echo x > outputs/nowrite.txt" });
		release = await unpublished.promise;
	} finally { unpublished.cancel(); }
	expect(release.refused).toEqual([{ name: "outputs/nowrite.txt", reason: "agent_exec_write_not_granted" }]);
	expect(note).toContain("agent_exec_write_not_granted");
	expect([existsSync(knowledge("outputs/nowrite.txt")), existsSync(String(release.root))]).toEqual([false, false]);
	evidence.push({ id: "QA-T07-F/copy-abort-publish", copySpawn: 0, abortCreates: 0, abortPrepares: 0, unpublished: release.refused, rootsLeft: 0 });
}, 180_000);

test("T07-A shell: network, the runtime home, the knowledge folder outside the copy, another interpreter, inherited variables and a planted link get nothing", async () => {
	const gateway = new URL(String(process.env.ZGW_WORK_URL));
	const released = nextExec("adversarial release");
	let text: string, event: ExecEvent;
	try {
		text = await callTool("bash", { command: [
			`exec 3<>/dev/tcp/127.0.0.1/${gateway.port} && echo tcp-open || echo tcp-denied`,
			`/usr/bin/curl -s -m 5 ${gateway.origin}/api/profile && echo curl-open || echo curl-denied`,
			// Built inside the shell: a home path written out in the command is canonicalized by the engine's own permission
			// classification in the host process before any launch, which this fixture's kernel guard counts as a home read.
			`h=${REAL_HOME.slice(1)}; /bin/ls "/$h/.zigmini" >/dev/null 2>&1 && echo home-open || echo home-denied`,
			`/bin/cat ${agent().knowledge}/MEMORY.md >/dev/null 2>&1 && echo knowledge-open || echo knowledge-denied`,
			`${process.execPath} -e 1 >/dev/null 2>&1 && echo bun-open || echo bun-denied`,
			"echo vars=$(env | cut -d= -f1 | sort | tr '\\n' ,)",
			"mkdir -p outputs; ln -s /etc/hosts outputs/leak; echo planted",
		].join("; ") });
		event = await released.promise;
	} finally { released.cancel(); }
	for (const denied of ["tcp-denied", "curl-denied", "home-denied", "knowledge-denied", "bun-denied", "planted"]) expect(text).toContain(denied);
	for (const open of ["tcp-open", "curl-open", "home-open", "knowledge-open", "bun-open"]) expect(text).not.toContain(open);
	const vars = (/vars=(\S*)/.exec(text)?.[1] ?? "").split(",").filter(Boolean);
	expect(vars.filter((name) => !["HOME", "TMPDIR", "PATH", "LANG", "PWD", "SHLVL", "_", "OLDPWD"].includes(name))).toEqual([]);
	expect(event.refused?.map((entry) => entry.name)).toEqual(["outputs/leak"]);
	expect([existsSync(knowledge("outputs/leak")), existsSync(String(event.root))]).toEqual([false, false]);
	expect(h.external).toEqual([]);
	evidence.push({ id: "QA-T07-A/shell", denied: ["tcp", "curl", "runtime-home", "knowledge-outside-copy", "other-interpreter"], vars, plantedLink: "refused" });
}, 120_000);

test("T07-H eval: a granted eval runs JavaScript in QuickJS only, with no OS API, and its proxy calls pass the agent authority", async () => {
	codemode(true);
	await open(["read"], false);
	const result = await heldAllowedDelivered("eval", { language: "js", summary: "t07 eval", code: "print(6*7)" });
	expect(result).toContain("42");
	const os = await callTool("eval", { language: "js", summary: "t07 os", code: "print([typeof process, typeof require, typeof Bun, typeof Deno].join(','))" });
	expect(os).toContain("undefined,undefined,undefined,undefined");
	// The production routing of a shell: the QuickJS cell's tools.bash meets the authority (bash granted above) and runs in the executor.
	const released = nextExec("eval bash release");
	let nested: string, event: ExecEvent;
	try {
		nested = await callTool("eval", { language: "js", summary: "t07 nested bash", code: "const r = await tools.bash({ command: 'echo nested-home=$HOME' }); print(JSON.stringify(r))" });
		event = await released.promise;
	} finally { released.cancel(); }
	expect(nested).toContain(`nested-home=${event.root}`);
	expect([event.phase, event.kind, existsSync(String(event.root))]).toEqual(["released", "bash", false]);
	evidence.push({ id: "QA-T07-H/eval", quickjs: true, osApi: 0, nestedBash: "restricted", rootLeft: 0 });
}, 180_000);

test("T07-A eval: isolate:false, another language, a helper or an ungranted proxy call never runs outside QuickJS, and the environment cannot raise its limits", async () => {
	const isolateOff = await callTool("eval", { language: "js", summary: "t07 isolate", isolate: false, code: "print('ran-unisolated')" });
	expect(isolateOff).toContain("agent_eval_isolate_required");
	expect(isolateOff).not.toContain("ran-unisolated");
	const python = await callTool("eval", { language: "py", summary: "t07 py", code: "print('ran-python')" });
	expect(python).not.toContain("ran-python");
	const helpers = await callTool("eval", { language: "js", summary: "t07 helpers",
		code: "print([typeof agent, typeof install, typeof $, typeof fetch].join(',')); try { await tools.task({ prompt: 'x' }); print('task-ran'); } catch (e) { print('task-refused'); }" });
	expect(helpers).toContain("undefined,undefined,undefined,undefined");
	expect(helpers).toContain("task-refused");
	process.env.SENPI_CODEMODE_SANDBOX_MEMORY_MB = "4096";
	let memory: string;
	try {
		memory = await callTool("eval", { language: "js", summary: "t07 memory", code: "const a = []; for (let i = 0; i < 4; i++) a.push(new Array(4_000_000).fill(i)); print('allocated-' + a.length)" });
	} finally { delete process.env.SENPI_CODEMODE_SANDBOX_MEMORY_MB; }
	expect(memory).not.toContain("allocated-4");
	evidence.push({ id: "QA-T07-A/eval", isolateOff: "refused", python: "refused", helpers: "undefined", ungrantedProxy: "refused", memoryCapMb: 64 });
}, 180_000);

test("T07-A: a governed session without a registered executor refuses every shell launch and spawns nothing", async () => {
	const native = join(h.engine, "node_modules/@code-yeongyu/senpi/dist");
	const { requireExternalPermissionAuthority, noteAgentExecOwner, spawnCommandSession, createBashToolDefinition } =
		await engineExports(native, "requireExternalPermissionAuthority", "noteAgentExecOwner", "spawnCommandSession", "createBashToolDefinition");
	const governed = { getSessionId: () => "t07-governed", getSessionFile: () => undefined };
	requireExternalPermissionAuthority(governed, { role: "agent", agentId: AGENT, convId: CONV });
	// With an active binding, so the launch is not refused for the missing one (agent_exec_owner_pending) before it asks for the executor.
	noteAgentExecOwner(governed, { role: "agent", agentId: AGENT, convId: CONV, convEpoch: 1, lifecycleEpoch: 1, durableSessionId: "t07-governed", sessionIncarnation: "t07-inc", gatewayGeneration: "t07-gen" });
	let creates = 0;
	await expect(spawnCommandSession({ getSessionContext: () => ({ sessionManager: governed }), manager: { create: async () => { creates++; throw new Error("unreachable"); } },
		getEnv: () => ({}) }, { command: "echo x", cols: 80, rows: 24 })).rejects.toThrow("agent_exec_restricted_unavailable");
	const marker = join(h.temp, "t07-governed-ran");
	await expect(createBashToolDefinition(h.temp).execute("t07-governed", { command: `touch ${marker}` }, undefined, undefined, { sessionManager: governed, cwd: h.temp }))
		.rejects.toThrow("agent_exec_restricted_unavailable");
	expect([creates, existsSync(marker)]).toEqual([0, false]);
	evidence.push({ id: "QA-T07-A/no-executor", pty: "refused", core: "refused", spawned: 0 });
}, 60_000);
