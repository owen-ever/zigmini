import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as ApplyPatch from "../../src/engine/apply-patch.ts";
import type * as Catalog from "../../src/agent/tool-catalog.ts";
import { isolationBaseRoot } from "../fixtures/contract-engine.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Guards for plan agent-isolation-review-20261114 todo 13 (terminal handles and monitors bound to the managed binding that started them).
// The modules are parameters so the mutation run loads a mutated copy of the t13 engine patch. The gateway keeps no copy of these
// fences (final F2-B1): the engine patch is the only enforcement, so every guard runs its bytes. ENGINE_GUARDS import the E2 dispatch.js with the candidate's dispatch sections applied by the gateway's own applier, in the
// candidate manifest's order, next to the modules it imports (patched the same way, or linked to the E2 file). No guard starts a process.
export interface Modules {
	readonly root: string;
	readonly catalog: typeof Catalog;
	/** Loaded on first use: E2 permission-system/dispatch.js with this tree's dispatch sections applied (ENGINE_GUARDS). */
	readonly engine: () => Promise<EngineT13>;
	/** Loaded on first use: the candidate's kill_bash tool with the dispatch.js of its own tree (ENGINE_GUARDS). */
	readonly killBash: () => Promise<{ engine: EngineT13; create: (ctx: unknown) => KillTool }>;
}

const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t13.patch";
const DISPATCH = "@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/dispatch.js";
/** The files the guards build from the candidate patches: dispatch.js and the patched module it imports (t09). */
export const PATCHED = [DISPATCH, "@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-subscription/tools.js"];
/** The unpatched modules dispatch.js imports, linked to the E2 file so their own imports resolve in the E2 source (read only). */
export const LINKED = ["@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/types.js", "@code-yeongyu/senpi/dist/core/turn-retry-eligibility.js",
	// Todo 17: dispatch.js reads the turn deadline stop (turn-deadline.js, no imports of its own).
	"@code-yeongyu/senpi/dist/core/turn-deadline.js"];

/** Engine regions killed by ENGINE_GUARDS: the t13 owner registry, handle ownership and the restore/target/path decisions (dispatch.js). */
export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function agentExecOwner(session) {" },
	{ file: PATCH, anchor: "+export function noteAgentExecOwner(session, binding) {" },
	{ file: PATCH, anchor: "+const sameOwner = ", lines: 1 },
	{ file: PATCH, anchor: "+export function whenAgentExecOwner(session, signal) {" },
	{ file: PATCH, anchor: "+export function recordAgentHandle(session, manager, id, handle) {" },
	{ file: PATCH, anchor: "+export function agentHandleOwned(session, manager, id, handle) {" },
	{ file: PATCH, anchor: "+export function agentMonitorDecision(session, purpose, monitorId, input) {" },
	{ file: PATCH, anchor: "+export function agentRpcTargetDecision(session, target, selfId) {" },
	{ file: PATCH, anchor: "+export async function agentWatchPathDecision(session, canonicalPath) {" },
	// terminal/tools/context.js and kill-bash.js: the handle check every handle tool calls, and kill all of a managed session.
	{ file: PATCH, anchor: "+export function ownsTerminalHandle(ctx, id) {" },
	{ file: PATCH, anchor: "+export function handleRefusal(ctx, id) {" },
	{ file: PATCH, anchor: "+async function killOwned(ctx, dropStateDir) {" },
	{ file: PATCH, anchor: "+            if (input.all && agentExecOwner(terminalSession(ctx)) !== undefined)", lines: 2 },
];

/** The E2 engine source (the 5.1.79 revision-1 build, read only). */
export const engineSource = () => isolationBaseRoot();

type Owner = { durableSessionId: string; sessionIncarnation: string; gatewayGeneration: string };
type Decision = { action: string; reason?: string };
export interface EngineT13 {
	requireExternalPermissionAuthority(session: object, constraint: unknown): void;
	registerExternalPermissionAuthority(session: object, authority: unknown): () => void;
	createPolicyPermissionAuthority(policy: unknown): unknown;
	agentExecOwner(session: unknown): Owner | null | undefined;
	noteAgentExecOwner(session: object, binding: Owner | undefined): void;
	whenAgentExecOwner(session: unknown, signal?: AbortSignal): Promise<Owner | undefined>;
	agentExecWaiters(session: object): number;
	recordAgentHandle(session: unknown, manager: object, id: string, handle: unknown): void;
	agentHandleOwned(session: unknown, manager: object, id: string, handle: unknown): boolean;
	agentMonitorDecision(session: unknown, purpose: string, monitorId: string, input: unknown): Decision;
	agentRpcTargetDecision(session: unknown, target: Record<string, unknown>, selfId: string | undefined): Decision;
	bindAgentFilesystemPolicy(session: object, policy: unknown): void;
	agentWatchPathDecision(session: unknown, canonicalPath: string): Promise<Decision>;
}

/** One patch's section for `path`, or undefined: its other files apply on top of other candidate patches, which these guards do not load. */
export function fileSection(text: string, path: string): string | undefined {
	const start = text.indexOf(`--- a/${path}\n`);
	if (start < 0) return undefined;
	const end = text.indexOf("\n--- a/", start + 1);
	return text.slice(start, end < 0 ? undefined : end + 1);
}

/**
 * A tree of E2 files under `<temp>/<prefix>`: each of `patched` with `root`'s sections of the candidate patches applied in the manifest's
 * order (after its E2 hash matches the candidate's original hash), each of `linked` a link to the E2 file (read only). Returns the tree root.
 */
export function buildEngineTree(root: string, applier: typeof ApplyPatch, patched: readonly string[] = PATCHED, linked: readonly string[] = LINKED, prefix = ""): string {
	const source = engineSource();
	const candidate = JSON.parse(readFileSync(join(root, "test/fixtures/agent-isolation-candidate.manifest.json"), "utf8")) as
		{ patches: string[]; files: { path: string; originalSha256: string }[] };
	const temp = mkdtempSync(join(tmpdir(), "zgw-t13-engine-"));
	GUARD_TEMPS.push(temp);
	const tree = join(temp, prefix);
	for (const path of patched) {
		const base = readFileSync(join(source, "node_modules", path), "utf8");
		strictEqual(createHash("sha256").update(base).digest("hex"), candidate.files.find((file) => file.path === `node_modules/${path}`)?.originalSha256, `E2 ${path}`);
		let text = base;
		for (const patch of candidate.patches) {
			const section = fileSection(readFileSync(join(root, "host/omo-check/patches", patch), "utf8"), path);
			if (section === undefined) continue;
			const next = applier.applyPatch(section, () => text).get(path);
			if (next === undefined) throw new Error(`patch_section_missing:${patch}:${path}`);
			text = next;
		}
		mkdirSync(dirname(join(tree, path)), { recursive: true });
		writeFileSync(join(tree, path), text);
	}
	for (const path of linked) {
		mkdirSync(dirname(join(tree, path)), { recursive: true });
		symlinkSync(join(source, "node_modules", path), join(tree, path));
	}
	return tree;
}

/** E2 dispatch.js (and the patched module it imports) of `root`'s candidate patches; the t13 patch must change dispatch.js. */
async function loadEngine(root: string, applier: typeof ApplyPatch): Promise<EngineT13> {
	if (fileSection(readFileSync(join(root, PATCH), "utf8"), DISPATCH) === undefined) throw new Error("dispatch_section_missing");
	return await import(join(buildEngineTree(root, applier), DISPATCH)) as EngineT13;
}

const TERMINAL = "@code-yeongyu/senpi/dist/core/extensions/builtin/terminal";
type Result = { content: { text: string }[]; isError?: boolean };
type KillTool = { execute(toolCallId: string, input: Record<string, unknown>): Promise<Result> };
/**
 * The candidate's kill_bash tool (terminal/tools/kill-bash.js and context.js, patched like dispatch.js) and the dispatch.js it imports,
 * from one tree, so the guard records handles in the same owner registry the tool reads.
 */
async function killBashTool(root: string): Promise<{ engine: EngineT13; create: (ctx: unknown) => KillTool }> {
	const applier = await import(join(root, "src/engine/apply-patch.ts")) as typeof ApplyPatch;
	const tree = buildEngineTree(root, applier, [...PATCHED, `${TERMINAL}/tools/kill-bash.js`, `${TERMINAL}/tools/context.js`],
		[...LINKED, `${TERMINAL}/shared.js`, `${TERMINAL}/monitor-state-dir.js`, `${TERMINAL}/output-format.js`, "typebox"], "node_modules");
	const engine = await import(join(tree, DISPATCH)) as EngineT13;
	const kill = await import(join(tree, `${TERMINAL}/tools/kill-bash.js`)) as { createKillBashTool: (ctx: unknown) => KillTool };
	return { engine, create: kill.createKillBashTool };
}

export async function load(_src: string, root: string): Promise<Modules> {
	let engine: Promise<EngineT13> | undefined;
	let kill: ReturnType<typeof killBashTool> | undefined;
	return {
		root,
		catalog: await import(join(root, "src/agent/tool-catalog.ts")),
		engine: () => engine ??= (async () => loadEngine(root, await import(join(root, "src/engine/apply-patch.ts"))))(),
		killBash: () => kill ??= killBashTool(root),
	};
}

/** Temp roots the guards create; the unit file moves them to the Trash afterwards. */
export const GUARD_TEMPS: string[] = [];

const OWNER_A: Owner = { durableSessionId: "durable-1", sessionIncarnation: "inc-a", gatewayGeneration: "gen-1" };
const managed = (e: EngineT13) => {
	const session = {};
	e.requireExternalPermissionAuthority(session, { role: "agent", agentId: "a", convId: "c" });
	return session;
};
const withPolicy = (e: EngineT13, session: object, grants: unknown[]) =>
	e.registerExternalPermissionAuthority(session, e.createPolicyPermissionAuthority({ revision: 1, grants, missing: "hold" }));

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T13 engine: an ordinary session has no owner; a managed one has none until the host activates a binding, and loses it at the next install", run: async (m) => {
		const e = await m.engine();
		strictEqual(e.agentExecOwner({}), undefined);
		strictEqual(e.agentExecOwner(undefined), undefined);
		const session = managed(e);
		strictEqual(e.agentExecOwner(session), null);
		e.noteAgentExecOwner(session, { ...OWNER_A, role: "agent" } as Owner);
		deepStrictEqual(e.agentExecOwner(session), OWNER_A);
		e.noteAgentExecOwner(session, undefined);
		strictEqual(e.agentExecOwner(session), null);
	} },
	{ name: "T13 engine: a restore waits for the host's activate, an abort before or during the wait rejects and leaves no waiter", run: async (m) => {
		const e = await m.engine();
		strictEqual(await e.whenAgentExecOwner({}), undefined);
		const session = managed(e);
		await rejects(e.whenAgentExecOwner(session, AbortSignal.abort()), /agent_exec_restore_aborted/);
		strictEqual(e.agentExecWaiters(session), 0);
		const control = new AbortController();
		const aborted = e.whenAgentExecOwner(session, control.signal);
		strictEqual(e.agentExecWaiters(session), 1);
		control.abort();
		await rejects(aborted, /agent_exec_restore_aborted/);
		strictEqual(e.agentExecWaiters(session), 0);
		const waiting = [e.whenAgentExecOwner(session), e.whenAgentExecOwner(session, new AbortController().signal)];
		strictEqual(e.agentExecWaiters(session), 2);
		e.noteAgentExecOwner(session, OWNER_A);
		deepStrictEqual(await Promise.all(waiting), [OWNER_A, OWNER_A]);
		strictEqual(e.agentExecWaiters(session), 0);
		deepStrictEqual(await e.whenAgentExecOwner(session, AbortSignal.abort()), OWNER_A);
	} },
	{ name: "T13 engine: a handle belongs to the owner, manager and runtime that started it; another binding, generation, manager or runtime never uses it", run: async (m) => {
		const e = await m.engine();
		const manager = {}, other = {}, runtime = {}, reused = {};
		e.recordAgentHandle({}, manager, "bash_1", runtime);
		ok(e.agentHandleOwned({}, manager, "bash_1", reused));
		const session = managed(e);
		throws(() => e.recordAgentHandle(session, manager, "bash_1", runtime), /agent_exec_owner_pending/);
		strictEqual(e.agentHandleOwned(session, manager, "bash_1", runtime), false);
		e.noteAgentExecOwner(session, OWNER_A);
		e.recordAgentHandle(session, manager, "bash_1", runtime);
		e.recordAgentHandle(session, manager, "watch_1", null);
		deepStrictEqual([e.agentHandleOwned(session, manager, "bash_1", runtime), e.agentHandleOwned(session, manager, "watch_1", null)], [true, true]);
		deepStrictEqual([e.agentHandleOwned(session, manager, "bash_1", reused), e.agentHandleOwned(session, other, "bash_1", runtime),
			e.agentHandleOwned(session, manager, "bash_2", runtime)], [false, false, false]);
		for (const next of [{ ...OWNER_A, sessionIncarnation: "inc-b" }, { ...OWNER_A, gatewayGeneration: "gen-2" }, { ...OWNER_A, durableSessionId: "durable-2" }]) {
			e.noteAgentExecOwner(session, next);
			strictEqual(e.agentHandleOwned(session, manager, "bash_1", runtime), false, JSON.stringify(next));
		}
		e.noteAgentExecOwner(session, undefined);
		strictEqual(e.agentHandleOwned(session, manager, "bash_1", runtime), false);
		e.noteAgentExecOwner(session, OWNER_A);
		ok(e.agentHandleOwned(session, manager, "bash_1", runtime));
	} },
	{ name: "T13 engine: a restore or resume starts a watch only when the current authority allows monitor now; pending, a held call or no grant refuse", run: async (m) => {
		const e = await m.engine();
		deepStrictEqual(e.agentMonitorDecision({}, "restore", "mon_1", {}), { action: "allow" });
		const session = managed(e);
		const pending = e.agentMonitorDecision(session, "restore", "mon_1", { command: "x" });
		strictEqual(pending.action, "deny");
		ok(pending.reason?.startsWith("agent_monitor_restore_denied:agent_authority_pending") === true, String(pending.reason));
		withPolicy(e, session, [{ toolName: "read" }]);
		deepStrictEqual(e.agentMonitorDecision(session, "resume", "input", {}), { action: "deny", reason: "agent_monitor_resume_denied:no_grant" });
		withPolicy(e, session, [{ toolName: "monitor" }]);
		deepStrictEqual(e.agentMonitorDecision(session, "restore", "mon_1", { command: "x" }), { action: "allow" });
		const unregistered = {};
		e.requireExternalPermissionAuthority(unregistered, { role: "agent", agentId: "a", convId: "c" });
		e.registerExternalPermissionAuthority(unregistered, { describe: () => ({}), request: () => ({ requestId: "r" }), checkStart: () => ({ action: "hold" }), settle: () => {} });
		strictEqual(e.agentMonitorDecision(unregistered, "restore", "mon_1", {}).action, "deny");
	} },
	{ name: "T13 engine: an rpc target of a managed session is its own session, its children or a session a grant names; never all, a task, a remote or another session", run: async (m) => {
		const e = await m.engine();
		deepStrictEqual(e.agentRpcTargetDecision({}, { kind: "all" }, "self"), { action: "allow" });
		const session = managed(e);
		withPolicy(e, session, [{ toolName: "monitor", resources: ["session:named"] }]);
		const deny = { action: "deny", reason: "agent_monitor_target_not_owned" };
		deepStrictEqual([e.agentRpcTargetDecision(session, { kind: "children", parent: "self" }, "self"), e.agentRpcTargetDecision(session, { kind: "id", id: "self" }, "self"),
			e.agentRpcTargetDecision(session, { kind: "id", id: "named" }, "self")], [{ action: "allow" }, { action: "allow" }, { action: "allow" }]);
		deepStrictEqual([e.agentRpcTargetDecision(session, { kind: "all" }, "self"), e.agentRpcTargetDecision(session, { kind: "task", taskId: "st_x" }, "self"),
			e.agentRpcTargetDecision(session, { kind: "remote", device: "d", session: "named" }, "self"), e.agentRpcTargetDecision(session, { kind: "id", id: "other" }, "self"),
			e.agentRpcTargetDecision(session, { kind: "id", id: "self" }, undefined)], [deny, deny, deny, deny, deny]);
	} },
	{ name: "T13 engine: a managed session watches a file only when its filesystem policy lets it read the canonical path; no policy, a refusal or a fault refuse", run: async (m) => {
		const e = await m.engine();
		deepStrictEqual(await e.agentWatchPathDecision({}, "/x"), { action: "allow" });
		const session = managed(e);
		deepStrictEqual(await e.agentWatchPathDecision(session, "/x"), { action: "deny", reason: "agent_path_policy_unavailable" });
		const asked: unknown[] = [];
		e.bindAgentFilesystemPolicy(session, async (request: { canonicalPath: string }) => {
			asked.push(request);
			return request.canonicalPath === "/inside/a" ? { allow: true } : request.canonicalPath === "/truthy" ? { allow: "yes" } : { allow: false, reason: "outside_knowledge" };
		});
		deepStrictEqual(await e.agentWatchPathDecision(session, "/inside/a"), { action: "allow" });
		deepStrictEqual(asked[0], { operation: "read", canonicalPath: "/inside/a", toolName: "monitor" });
		deepStrictEqual(await e.agentWatchPathDecision(session, "/outside/a"), { action: "deny", reason: "outside_knowledge" });
		deepStrictEqual(await e.agentWatchPathDecision(session, "/truthy"), { action: "deny", reason: "agent_path_denied" });
		e.bindAgentFilesystemPolicy(session, async () => { throw new Error("boom"); });
		deepStrictEqual(await e.agentWatchPathDecision(session, "/inside/a"), { action: "deny", reason: "agent_path_policy_failed" });
	} },
	{ name: "T13 engine: kill_bash of a managed session stops only its current owner's handles, all or one; an ordinary session's kill all stops every handle", run: async (m) => {
		const { engine: e, create } = await m.killBash();
		// A manager with three commands and a monitor registry with one file watch (watch_1), which only the registry stops.
		const terminal = (session: object) => {
			const runtimes = new Map(["bash_1", "bash_2", "bash_3"].map((id) => [id, { id }]));
			const stopped: string[] = [], files: string[] = [];
			let teardowns = 0;
			const manager = { get size() { return runtimes.size; }, list: () => [...runtimes.keys()].map((id) => ({ id })), get: (id: string) => runtimes.get(id),
				stop: async (id: string) => { stopped.push(id); }, teardown: async () => { teardowns++; } };
			const monitorRegistry = { snapshot: () => [{ id: "watch_1", monitorId: "mon_1" }], stopFile: async (id: string) => { if (id !== "watch_1") return false; files.push(id); return true; },
				stopRpc: () => false, stopAllFiles: async () => 0, stopAllRpc: () => 0 };
			const tool = create({ manager, monitorRegistry, getSessionContext: () => ({ sessionManager: session }) });
			return { manager, runtimes, stopped, files, teardowns: () => teardowns, run: (input: Record<string, unknown>) => tool.execute("k1", input) };
		};
		const session = managed(e);
		const t1 = terminal(session);
		e.noteAgentExecOwner(session, OWNER_A);
		e.recordAgentHandle(session, t1.manager, "bash_1", t1.runtimes.get("bash_1"));
		const next = { ...OWNER_A, sessionIncarnation: "inc-b" };
		e.noteAgentExecOwner(session, next);
		e.recordAgentHandle(session, t1.manager, "bash_2", t1.runtimes.get("bash_2"));
		e.recordAgentHandle(session, t1.manager, "watch_1", null);
		// bash_1 is the earlier binding's, bash_3 was never recorded: kill all stops only bash_2 (manager) and watch_1 (registry), and never
		// tears the manager down.
		const all = await t1.run({ all: true });
		deepStrictEqual([all.content[0]?.text, t1.stopped, t1.files, t1.teardowns()], ["Killed 2 session(s).", ["bash_2"], ["watch_1"], 0]);
		const one = await t1.run({ bash_id: "bash_1" });
		deepStrictEqual([one.isError, one.content[0]?.text.startsWith("agent_exec_handle_not_owned: bash_1"), t1.stopped], [true, true, ["bash_2"]]);
		deepStrictEqual([(await t1.run({ bash_id: "bash_2" })).content[0]?.text, t1.stopped], ["Killed bash_2.", ["bash_2", "bash_2"]]);
		// Between bindings (no owner yet) the managed session owns no handle.
		e.noteAgentExecOwner(session, undefined);
		deepStrictEqual([(await t1.run({ all: true })).content[0]?.text, (await t1.run({ bash_id: "bash_2" })).isError, t1.stopped], ["Killed 0 session(s).", true, ["bash_2", "bash_2"]]);
		// An ordinary session keeps the stock kill all: every handle, through the manager's teardown.
		const t2 = terminal({});
		deepStrictEqual([(await t2.run({ all: true })).content[0]?.text, t2.teardowns(), t2.stopped, t2.files], ["Killed 3 session(s).", 1, [], []]);
		deepStrictEqual([(await t2.run({ bash_id: "bash_3" })).content[0]?.text, t2.stopped], ["Killed bash_3.", ["bash_3"]]);
	} },
];
