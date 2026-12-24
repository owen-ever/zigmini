import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 13: the terminal handles and monitors of a managed session belong to the activated policy binding that made
// them; output, input, resize, kill and rearm reach only the current owner's handles, and a restore or a user input starts a saved
// watch again only after an activate and only as far as the current authority, filesystem policy and rpc target rule allow now. The
// behavior guards run the patched dispatch.ts and the real kill_bash tool; GUARDS checks the other terminal files in the patched text.
// The rpc target guard needs agent-isolation-t08 (checkExternalToolResource) in the series: it is written for the merged series.
const NAME = "agent-isolation-t13";
const DISPATCH = "packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts";
const SESSION = "packages/coding-agent/src/core/agent-session.ts";
const TERMINAL = "packages/coding-agent/src/core/extensions/builtin/terminal";
const TOOLS = `${TERMINAL}/tools`;
const KILL = `${TOOLS}/kill-bash.ts`;
const TARGETS = [SESSION, DISPATCH, `${TERMINAL}/extension.ts`, `${TERMINAL}/monitor-permission.ts`, `${TERMINAL}/restore-handlers.ts`,
	`${TERMINAL}/restore-session.ts`, `${TOOLS}/bash-input.ts`, `${TOOLS}/bash-output.ts`, `${TOOLS}/bash-resize.ts`, `${TOOLS}/context.ts`,
	`${TOOLS}/kill-bash.ts`, `${TOOLS}/monitor-rpc.ts`, `${TOOLS}/monitor.ts`, `${TOOLS}/spawn.ts`];

type Loose = Record<string, unknown>;
type Owner = { durableSessionId: string; sessionIncarnation: string; gatewayGeneration: string };
type Decision = { action: string; reason?: string };
interface Dispatch {
	requireExternalPermissionAuthority(session: object, constraint: unknown): void;
	registerExternalPermissionAuthority(session: object, authority: unknown): () => void;
	createPolicyPermissionAuthority(policy: unknown): unknown;
	checkExternalToolStart(session: object, call: unknown): Decision | undefined;
	agentExecOwner(session: unknown): Owner | null | undefined;
	noteAgentExecOwner(session: object, binding: unknown): void;
	whenAgentExecOwner(session: unknown, signal?: AbortSignal): Promise<Owner | undefined>;
	agentExecWaiters(session: object): number;
	recordAgentHandle(session: unknown, manager: object, id: string, handle: unknown): void;
	agentHandleOwned(session: unknown, manager: object, id: string, handle: unknown): boolean;
	agentMonitorDecision(session: unknown, purpose: string, monitorId: string, input: unknown): Decision;
	agentRpcTargetDecision(session: unknown, target: Loose, selfId: string | undefined): Decision;
	bindAgentFilesystemPolicy(session: object, policy: unknown): void;
	agentWatchPathDecision(session: unknown, canonicalPath: string): Promise<Decision>;
}
type KillTool = { execute(id: string, input: Loose): Promise<{ readonly content: readonly { readonly text: string }[]; readonly isError?: boolean }> };
export interface Modules {
	readonly dispatch: Loose;
	/** The kill_bash tool, on the same dispatch.ts. */
	readonly kill: Loose;
	readonly read: (path: string) => string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const placed = await importPlaced(source, [DISPATCH, KILL]);
	return { dispatch: placed[DISPATCH]!, kill: placed[KILL]!, read: source.read, targets: source.targets };
}

const FUNCTIONS = ["agentExecOwner", "noteAgentExecOwner", "whenAgentExecOwner", "agentExecWaiters", "recordAgentHandle", "agentHandleOwned",
	"agentMonitorDecision", "agentRpcTargetDecision", "bindAgentFilesystemPolicy", "agentWatchPathDecision"];
/** The patched exports; a missing one fails the guard (the engine without the patch has none of the todo 13 functions). */
function engine(m: Modules): Dispatch {
	for (const name of FUNCTIONS) ok(typeof m.dispatch[name] === "function", `engine source export missing: ${name}`);
	return m.dispatch as unknown as Dispatch;
}

const OWNER_A: Owner = { durableSessionId: "durable-1", sessionIncarnation: "inc-a", gatewayGeneration: "gen-1" };
const BINDING_A = { role: "agent", agentId: "a", convId: "c", convEpoch: 1, lifecycleEpoch: 1, ...OWNER_A };
const REQUIRED = { role: "agent", agentId: "a", convId: "c" };
function managed(e: Pick<Dispatch, "requireExternalPermissionAuthority">): object {
	const session = {};
	e.requireExternalPermissionAuthority(session, REQUIRED);
	return session;
}
const withPolicy = (e: Dispatch, session: object, grants: unknown[]) =>
	e.registerExternalPermissionAuthority(session, e.createPolicyPermissionAuthority({ revision: 1, grants, missing: "hold" }));

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an ordinary session has no owner; a managed one has none until the host activates a binding, and loses it at the next install",
		run(m) {
			const e = engine(m);
			strictEqual(e.agentExecOwner({}), undefined);
			strictEqual(e.agentExecOwner(undefined), undefined);
			const session = managed(e);
			strictEqual(e.agentExecOwner(session), null);
			e.noteAgentExecOwner(session, BINDING_A);
			deepStrictEqual(e.agentExecOwner(session), OWNER_A);
			e.noteAgentExecOwner(session, undefined);
			strictEqual(e.agentExecOwner(session), null);
		},
	},
	{
		name: "a restore waits for the host's activate; an abort before or during the wait rejects and leaves no waiter",
		async run(m) {
			const e = engine(m);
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
			e.noteAgentExecOwner(session, BINDING_A);
			deepStrictEqual(await Promise.all(waiting), [OWNER_A, OWNER_A]);
			strictEqual(e.agentExecWaiters(session), 0);
			deepStrictEqual(await e.whenAgentExecOwner(session, AbortSignal.abort()), OWNER_A);
		},
	},
	{
		name: "a handle belongs to the owner, manager and runtime that started it; another binding, generation, manager or runtime never uses it",
		run(m) {
			const e = engine(m);
			const manager = {}, other = {}, runtime = {}, reused = {};
			e.recordAgentHandle({}, manager, "bash_1", runtime);
			ok(e.agentHandleOwned({}, manager, "bash_1", reused));
			const session = managed(e);
			throws(() => e.recordAgentHandle(session, manager, "bash_1", runtime), /agent_exec_owner_pending/);
			strictEqual(e.agentHandleOwned(session, manager, "bash_1", runtime), false);
			e.noteAgentExecOwner(session, BINDING_A);
			e.recordAgentHandle(session, manager, "bash_1", runtime);
			e.recordAgentHandle(session, manager, "watch_1", null);
			deepStrictEqual([e.agentHandleOwned(session, manager, "bash_1", runtime), e.agentHandleOwned(session, manager, "watch_1", null)], [true, true]);
			deepStrictEqual([e.agentHandleOwned(session, manager, "bash_1", reused), e.agentHandleOwned(session, other, "bash_1", runtime),
				e.agentHandleOwned(session, manager, "bash_2", runtime)], [false, false, false]);
			for (const next of [{ sessionIncarnation: "inc-b" }, { gatewayGeneration: "gen-2" }, { durableSessionId: "durable-2" }]) {
				e.noteAgentExecOwner(session, { ...BINDING_A, ...next });
				strictEqual(e.agentHandleOwned(session, manager, "bash_1", runtime), false, JSON.stringify(next));
			}
			e.noteAgentExecOwner(session, undefined);
			strictEqual(e.agentHandleOwned(session, manager, "bash_1", runtime), false);
			e.noteAgentExecOwner(session, BINDING_A);
			ok(e.agentHandleOwned(session, manager, "bash_1", runtime));
		},
	},
	{
		name: "a restore or resume starts a watch only when the current authority allows monitor now; pending, a held call or no grant refuse",
		run(m) {
			const e = engine(m);
			deepStrictEqual(e.agentMonitorDecision({}, "restore", "mon_1", {}), { action: "allow" });
			const session = managed(e);
			const pending = e.agentMonitorDecision(session, "restore", "mon_1", { command: "x" });
			strictEqual(pending.action, "deny");
			ok(pending.reason?.startsWith("agent_monitor_restore_denied:agent_authority_pending") === true, String(pending.reason));
			withPolicy(e, session, [{ toolName: "read" }]);
			deepStrictEqual(e.agentMonitorDecision(session, "resume", "input", {}), { action: "deny", reason: "agent_monitor_resume_denied:no_grant" });
			withPolicy(e, session, [{ toolName: "monitor" }]);
			deepStrictEqual(e.agentMonitorDecision(session, "restore", "mon_1", { command: "x" }), { action: "allow" });
			const held = managed(e);
			e.registerExternalPermissionAuthority(held, { describe: () => ({}), request: () => ({ requestId: "r" }), checkStart: () => ({ action: "hold" }), settle: () => undefined });
			deepStrictEqual(e.agentMonitorDecision(held, "restore", "mon_1", {}), { action: "deny", reason: "agent_monitor_restore_denied:hold" });
		},
	},
	{
		name: "an rpc target of a managed session is its own session, its children or a session a grant names; never all, a task, a remote or another session",
		run(m) {
			const e = engine(m);
			deepStrictEqual(e.agentRpcTargetDecision({}, { kind: "all" }, "self"), { action: "allow" });
			const session = managed(e);
			withPolicy(e, session, [{ toolName: "monitor", resources: ["session:named"] }]);
			const deny = { action: "deny", reason: "agent_monitor_target_not_owned" };
			deepStrictEqual([e.agentRpcTargetDecision(session, { kind: "children", parent: "self" }, "self"), e.agentRpcTargetDecision(session, { kind: "id", id: "self" }, "self"),
				e.agentRpcTargetDecision(session, { kind: "id", id: "named" }, "self")], [{ action: "allow" }, { action: "allow" }, { action: "allow" }]);
			deepStrictEqual([e.agentRpcTargetDecision(session, { kind: "all" }, "self"), e.agentRpcTargetDecision(session, { kind: "task", taskId: "st_x" }, "self"),
				e.agentRpcTargetDecision(session, { kind: "remote", device: "d", session: "named" }, "self"), e.agentRpcTargetDecision(session, { kind: "id", id: "other" }, "self"),
				e.agentRpcTargetDecision(session, { kind: "id", id: "self" }, undefined)], [deny, deny, deny, deny, deny]);
		},
	},
	{
		name: "a managed session watches a file only when its filesystem policy lets it read the canonical path; no policy, a refusal or a fault refuse",
		async run(m) {
			const e = engine(m);
			deepStrictEqual(await e.agentWatchPathDecision({}, "/x"), { action: "allow" });
			const session = managed(e);
			deepStrictEqual(await e.agentWatchPathDecision(session, "/x"), { action: "deny", reason: "agent_path_policy_unavailable" });
			const asked: unknown[] = [];
			e.bindAgentFilesystemPolicy(session, async (request: { canonicalPath: string }) => {
				asked.push(request);
				if (request.canonicalPath === "/inside/a") return { allow: true };
				return request.canonicalPath === "/truthy" ? { allow: "yes" } : { allow: false, reason: "outside_knowledge" };
			});
			deepStrictEqual(await e.agentWatchPathDecision(session, "/inside/a"), { action: "allow" });
			deepStrictEqual(asked[0], { operation: "read", canonicalPath: "/inside/a", toolName: "monitor" });
			deepStrictEqual(await e.agentWatchPathDecision(session, "/outside/a"), { action: "deny", reason: "outside_knowledge" });
			deepStrictEqual(await e.agentWatchPathDecision(session, "/truthy"), { action: "deny", reason: "agent_path_denied" });
			e.bindAgentFilesystemPolicy(session, async () => {
				throw new Error("boom");
			});
			deepStrictEqual(await e.agentWatchPathDecision(session, "/inside/a"), { action: "deny", reason: "agent_path_policy_failed" });
			e.bindAgentFilesystemPolicy(session, undefined);
			deepStrictEqual(await e.agentWatchPathDecision(session, "/inside/a"), { action: "deny", reason: "agent_path_policy_unavailable" });
		},
	},
	{
		name: "kill_bash of a managed session stops only its current owner's handles, all or one; an ordinary session's kill all stops every handle",
		async run(m) {
			const e = engine(m);
			// Three commands in the manager, and one file watch that only the monitor registry can stop.
			const terminal = (session: object) => {
				const runtimes = new Map(["bash_1", "bash_2", "bash_3"].map((id) => [id, { id, command: id }]));
				const stopped: string[] = [], files: string[] = [];
				let teardowns = 0;
				const manager = { get size() { return runtimes.size; }, list: () => [...runtimes].map(([id, runtime]) => ({ id, runtime })), get: (id: string) => runtimes.get(id) ?? null,
					stop: async (id: string) => { stopped.push(id); }, teardown: async () => { teardowns++; } };
				const monitorRegistry = { snapshot: () => [{ id: "watch_1", monitorId: "mon_1", description: "watch" }], stopRpc: () => false, stopAllFiles: async () => 0, stopAllRpc: () => 0,
					stopFile: async (id: string) => { if (id === "watch_1") files.push(id); return id === "watch_1"; } };
				const tool = (m.kill.createKillBashTool as (ctx: unknown) => KillTool)({ manager, monitorRegistry, getSessionContext: () => ({ sessionManager: session }) });
				const run = async (input: Loose) => { const { content, isError } = await tool.execute("k1", input); return [content[0]?.text, isError ?? false]; };
				return { manager, runtimes, stopped, files, run, teardowns: () => teardowns };
			};
			const session = managed(e);
			const own = terminal(session);
			const record = (id: string) => e.recordAgentHandle(session, own.manager, id, own.runtimes.get(id) ?? null);
			e.noteAgentExecOwner(session, BINDING_A);
			record("bash_1");
			e.noteAgentExecOwner(session, { ...BINDING_A, sessionIncarnation: "inc-b" });
			record("bash_2");
			record("watch_1");
			// bash_1 is the earlier binding's and bash_3 was never recorded; the manager is never torn down.
			deepStrictEqual([await own.run({ all: true }), own.stopped, own.files, own.teardowns()], [["Killed 2 session(s).", false], ["bash_2"], ["watch_1"], 0]);
			const [refusal, failed] = await own.run({ bash_id: "bash_1" });
			deepStrictEqual([String(refusal).startsWith("agent_exec_handle_not_owned: bash_1"), failed, own.stopped], [true, true, ["bash_2"]]);
			deepStrictEqual([await own.run({ bash_id: "bash_2" }), own.stopped], [["Killed bash_2.", false], ["bash_2", "bash_2"]]);
			e.noteAgentExecOwner(session, undefined);
			deepStrictEqual([await own.run({ all: true }), (await own.run({ bash_id: "bash_2" }))[1], own.stopped], [["Killed 0 session(s).", false], true, ["bash_2", "bash_2"]]);
			const plain = terminal({});
			deepStrictEqual([await plain.run({ all: true }), plain.teardowns(), plain.stopped, plain.files], [["Killed 3 session(s).", false], 1, [], []]);
			deepStrictEqual([await plain.run({ bash_id: "bash_3" }), plain.stopped], [["Killed bash_3.", false], ["bash_3"]]);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a managed session without an activated policy still refuses every tool start, and an ordinary session has no external authority",
		run(m) {
			const e = m.dispatch as unknown as Pick<Dispatch, "requireExternalPermissionAuthority" | "checkExternalToolStart">;
			const call = { path: "direct", toolName: "monitor", toolCallId: "c1", input: {} };
			strictEqual(e.checkExternalToolStart({}, call), undefined);
			deepStrictEqual(e.checkExternalToolStart(managed(e), call), { action: "deny", reason: "agent_authority_pending" });
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

/** The text between `from` and the next `until` after it; a missing marker fails. */
function between(text: string, from: string, until: string): string {
	const at = text.indexOf(from);
	ok(at >= 0, `missing: ${from}`);
	const end = text.indexOf(until, at + from.length);
	ok(end >= 0, `missing after ${from}: ${until}`);
	return text.slice(at, end);
}
/** `first` occurs in `text`, and before `second`. */
function before(text: string, first: string, second: string): void {
	const a = text.indexOf(first);
	const b = text.indexOf(second);
	ok(a >= 0, `missing: ${first}`);
	ok(b >= 0, `missing: ${second}`);
	ok(a < b, `${first} must come before ${second}`);
}

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the fourteen files of the old patch's source; the session notes the owner at install, activate and runtime build",
		run({ read, targets }) {
			deepStrictEqual([...targets].sort(), [...TARGETS].sort());
			const session = read(SESSION);
			const apply = between(session, "\tasync applyAgentToolPolicy(", "\tactivateAgentToolPolicy(");
			before(apply, "this.registerExternalPermissionAuthority(createPendingPermissionAuthority())", "noteAgentExecOwner(this.sessionManager, undefined);");
			const activate = between(session, "\tactivateAgentToolPolicy(", "\tprivate _agentToolSource(");
			before(activate, "this._retireAgentToolPolicy = this.registerExternalPermissionAuthority(state.authority);", "noteAgentExecOwner(this.sessionManager, state.binding);");
			before(session, "this._filesystemPolicy = runtime.filesystemPolicy;", "bindAgentFilesystemPolicy(this.sessionManager, runtime.filesystemPolicy);");
		},
	},
	{
		name: "a PTY command starts only with an active owner and is recorded before its go-line; every handle tool refuses a handle it does not own first",
		run({ read }) {
			const spawn = between(read(`${TOOLS}/spawn.ts`), "export async function spawnCommandSession(", "/** Snapshot the human-facing exit status");
			before(spawn, 'if (agentExecOwner(owning) === null) throw new Error("agent_exec_owner_pending");', "const created = await ctx.manager.create(");
			before(spawn, "recordAgentHandle(owning, ctx.manager, created.id, created.runtime);", "session.write(`${goLine}\\n`);");
			ok(spawn.includes("\t\tawait ctx.manager.stop(created.id);\n\t\tthrow error;\n\t}\n\tconst session = created.runtime.session;"));
			for (const tool of ["bash-output.ts", "bash-input.ts", "bash-resize.ts", "kill-bash.ts"])
				before(read(`${TOOLS}/${tool}`), "const refused = handleRefusal(ctx, sessionId);\n\t\t\tif (refused) return refused;", "ctx.manager.get(sessionId)");
			const kill = read(`${TOOLS}/kill-bash.ts`);
			before(kill, "if (input.all && agentExecOwner(terminalSession(ctx)) !== undefined) return killOwned(ctx, dropStateDir);",
				"const { killed, failed, programsMayRemain } = await stopAllTerminalWork(ctx);");
			ok(between(kill, "async function killOwned(", "const killBashSchema").includes(".filter((id) => ownsTerminalHandle(ctx, id));"));
		},
	},
	{
		name: "the monitor tool re-arms only owned watches, judges a file path and an rpc target before it registers, and records every new watch",
		run({ read }) {
			const monitor = read(`${TOOLS}/monitor.ts`);
			ok(monitor.includes("const resumed = registry.resume(owned);"));
			before(monitor, "const refused = handleRefusal(ctx, bashId);", "const outcome = registry.rearm(bashId);");
			before(monitor, "const outside = await watchPathRefusal(terminalSession(ctx), execCtx?.cwd ?? ctx.cwd, input.path);",
				"await ctx.monitorRegistry.registerFile({");
			before(monitor, "await ctx.monitorRegistry.registerFile({", "recordAgentHandle(terminalSession(ctx), ctx.manager, id, ctx.manager.get(id));");
			const rpc = read(`${TOOLS}/monitor-rpc.ts`);
			before(rpc, "const allowed = agentRpcTargetDecision(terminalSession(ctx), target, sessionKey);", "const armed = registry.registerRpc({");
			before(rpc, "ctx.manager.bindMonitorId(monitorId, id);", "recordAgentHandle(terminalSession(ctx), ctx.manager, id, ctx.manager.get(id));");
			const path = read(`${TERMINAL}/monitor-permission.ts`);
			ok(path.includes("canonical = join(await realpathWithoutOpenAsync(dirname(target)), basename(target));"));
			ok(!path.includes("realpathWithoutOpen(") && !path.includes("realpathSync"), "a watch path is resolved off the host thread");
		},
	},
	{
		name: "every restore handler is governed, the session's shutdown aborts a waiting restore, and a user input resumes only owned watches",
		run({ read }) {
			const handlers = read(`${TERMINAL}/restore-handlers.ts`);
			ok(handlers.includes("const result = await governedRestore(handler, toolCtx, bundle, signal)(monitor, context);"));
			before(handlers, "await whenAgentExecOwner(session, signal);", "const refused = await restoreRefusal(session, monitor);");
			const restore = read(`${TERMINAL}/restore-session.ts`);
			ok(restore.includes("handlers: restoreHandlers(writer, toolCtx, bundle, restoreSessionTestHooks.graceMs, restoreAbort.signal),"));
			before(between(restore, "export async function stopPersistence(", "/** Detach the manifest recorder"), "state.restoreAbort?.abort();", "await state.restoreInFlight;");
			ok(read(`${TERMINAL}/extension.ts`).includes("const resumed = state.bundle?.monitors.resume(resumableMonitors(state)) ?? [];"));
		},
	},
];

const PATCH = patchFile("senpi", NAME);
// Each region is a run of added lines only, so every mutant still applies; the guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function agentExecOwner(", lines: 4 },
	{ file: PATCH, anchor: "+export function noteAgentExecOwner(", lines: 15 },
	{ file: PATCH, anchor: "+const sameOwner = ", lines: 4 },
	{ file: PATCH, anchor: "+export function whenAgentExecOwner(", lines: 19 },
	{ file: PATCH, anchor: "+export function recordAgentHandle(", lines: 11 },
	{ file: PATCH, anchor: "+export function agentHandleOwned(", lines: 6 },
	{ file: PATCH, anchor: "+\tif (session === undefined || agentExecOwner(session) === undefined) return { action: \"allow\" };", lines: 1 },
	{ file: PATCH, anchor: "+\tconst decision = checkExternalToolStart(session, { path: \"direct\", toolName: \"monitor\"", lines: 4 },
	{ file: PATCH, anchor: "+\tif (target.kind === \"children\" || ", lines: 6 },
	{ file: PATCH, anchor: "+\tconst policy = agentExec.filesystem.get(session);", lines: 8 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "owner-field-dropped", pattern: /a\.(\w+) === b\.\1 &&$/g, replace: () => "true &&" },
	{ name: "allow-literal-flip", pattern: /allow === true/g, replace: () => "allow !== false" },
];
