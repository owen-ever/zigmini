import { deepStrictEqual, match, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { proveCapabilities } from "../../src/engine/install.ts";
import { type Agent, AGENT_ENTRIES, DISPATCH_METADATA, HOST_ENTRIES, TOOL, withAgents, withHost } from "../fixtures/engine-source-agent-session.ts";
import { call, type Fn, fn, loadConnection, type Loose, type Modules as Connected } from "../fixtures/engine-source-connection.ts";
import { engineSourceTree, importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import { type Guard, type MutationOperator, type MutationRegion, RELATIONAL_FLIP } from "../fixtures/mutation.ts";

// Improvement 294: the agent-tool-authority patch puts a registered agent's every tool start under the gateway's authority.
// A host-pushed policy (zgw.agent_tool_policy) decides each start before any hook, preset or prompt; the MCP dispatch fence
// asks it before the authorizer prepares and again in its last synchronous check; a governed session's eval runs only
// JavaScript in the QuickJS isolate. The guards run the patched dispatch.ts and eval-tool.ts, and drive a real session with a
// recording tool through the engine's RPC connection handler on the scripted model.
const NAME = "agent-tool-authority";
const PERMISSION = "packages/coding-agent/src/core/extensions/builtin/permission-system";
const DISPATCH = `${PERMISSION}/dispatch.ts`;
const CODEMODE_TOOL = "packages/senpi-codemode/src/tool";
const EVAL_TOOL = `${CODEMODE_TOOL}/eval-tool.ts`;
const SESSION = "packages/coding-agent/src/core/agent-session.ts";
const HANDLER = "packages/coding-agent/src/modes/rpc/connection-handler.ts";
const BRIDGE = "packages/coding-agent/src/core/cursor-exec-bridge.ts";
const RPC = "packages/coding-agent/src/modes/rpc";
const TARGETS = [SESSION, BRIDGE, DISPATCH, "packages/coding-agent/src/core/extensions/types.ts", HANDLER, EVAL_TOOL, `${RPC}/session-command-router.ts`, `${RPC}/session-drain-late-input.ts`];
const BRIDGE_ENTRY = "core/cursor-exec-bridge.ts";

type Decision = { readonly action: string; readonly reason?: string };
interface Start {
	readonly path: string;
	readonly toolName: string;
	readonly toolCallId: string;
	readonly operationId?: string;
	readonly input: unknown;
	readonly identity?: { readonly owner: unknown; readonly operation: string | undefined };
}
interface Authority {
	describe(): unknown;
	request(call: Start): unknown;
	checkStart(call: Start): unknown;
	settle(outcome: unknown): void;
}
interface Authorizer {
	prepare?(request: object, ctx: object): Promise<void>;
	policy(request: object, ctx: object): { readonly action: string; readonly fingerprint: string };
	ask(request: object, ctx: object, signal: AbortSignal | undefined): Promise<void>;
}
interface DispatchRequest {
	readonly toolCallId: string;
	readonly toolName: string;
	readonly input: Record<string, unknown>;
	readonly identity: { readonly owner: object; readonly metadata: string; readonly operation?: string };
}
interface Dispatch {
	registerExternalPermissionAuthority(session: object, authority: Authority): () => void;
	hasExternalPermissionAuthority(session: object): boolean;
	checkExternalToolStart(session: object, call: Start): Decision | undefined;
	requestExternalToolStart(session: object, call: Start): { readonly requestId: string };
	createPolicyPermissionAuthority(policy: unknown): Authority;
	registerDispatchAuthorizer(session: object, authorizer: Authorizer, ctx?: object): () => void;
	authorizeToolDispatch(session: object, request: DispatchRequest, ctx: object, signal: AbortSignal | undefined): Promise<() => boolean>;
}
interface EvalTool {
	agentAuthorityGoverns(ctx: unknown): boolean;
	enforceAgentIsolation(request: Loose, ctx: unknown): Loose;
}
export interface Modules extends Connected {
	readonly dispatch: Loose;
	readonly evalTool: Loose;
	readonly deniedError: unknown;
	readonly isolateError: unknown;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const dispatch = (await importPlaced(source, [DISPATCH]))[DISPATCH]!;
	const evalTool = (await importPlaced(source, [EVAL_TOOL]))[EVAL_TOOL]!;
	// The placed modules import these unpatched siblings from their original folders: the same module instances.
	const permissionTypes = (await import(join(source.tree, PERMISSION, "types.ts"))) as Loose;
	const evalRequest = (await import(join(source.tree, CODEMODE_TOOL, "eval-request.ts"))) as Loose;
	return {
		...await loadConnection(src, root, NAME, [...AGENT_ENTRIES, ...HOST_ENTRIES, BRIDGE_ENTRY], options),
		dispatch,
		evalTool,
		deniedError: permissionTypes.DeniedError,
		isolateError: evalRequest.EvalIsolateInvalidError,
	};
}

/** The named exports as functions; a missing one fails the guard (the engine without the patch has none of them). */
function exportsOf<T>(module: Loose, names: readonly string[]): T {
	for (const name of names) ok(typeof module[name] === "function", `engine source export missing: ${name}`);
	return module as unknown as T;
}
const DISPATCH_NAMES = ["registerExternalPermissionAuthority", "hasExternalPermissionAuthority", "checkExternalToolStart",
	"requestExternalToolStart", "createPolicyPermissionAuthority", "registerDispatchAuthorizer", "authorizeToolDispatch"];
const dispatchOf = (m: Modules) => exportsOf<Dispatch>(m.dispatch, DISPATCH_NAMES);
const evalOf = (m: Modules) => exportsOf<EvalTool>(m.evalTool, ["agentAuthorityGoverns", "enforceAgentIsolation"]);

/** An authority whose every answer is `answer`; `calls` lists the held calls it was asked to record. */
function fixed(answer: () => unknown, requestId: unknown = "request-1") {
	const calls: Start[] = [];
	const authority: Authority = {
		describe: () => ({ fixed: true }),
		request: (call) => {
			calls.push(call);
			return { requestId };
		},
		checkStart: () => answer(),
		settle: () => undefined,
	};
	return { authority, calls };
}
const start = (toolName: string, identity?: Start["identity"]): Start => ({
	path: "direct", toolName, toolCallId: "call-1", operationId: "agent-op:call-1", input: { path: "a.txt" },
	...(identity === undefined ? {} : { identity }),
});
const mcpRequest = (input: Record<string, unknown> = { query: "q" }): DispatchRequest => ({
	toolCallId: "mcp-call-1", toolName: "mcp_search", input, identity: { owner: {}, metadata: "server:search", operation: "search" },
});
/** An authorizer that allows; `prepared` counts its prepare calls. */
function allowingAuthorizer() {
	const state = { prepared: 0, asked: 0 };
	const authorizer: Authorizer = {
		prepare: async () => {
			state.prepared++;
		},
		policy: () => ({ action: "allow", fingerprint: "allow-all" }),
		ask: async () => {
			state.asked++;
		},
	};
	return { authorizer, state };
}

const GRANTED = { revision: 2, grants: [{ toolName: TOOL }] };
const HOLDING = { revision: 1, grants: [] };
const DENYING = { revision: 3, grants: [], missing: "deny" };
const contentOf = (result: unknown): unknown => (result as Loose).content;
const contentText = (result: unknown): string => JSON.stringify(contentOf(result));
/** What `run` rejects with; an answer fails the guard. */
const rejection = async (run: Promise<unknown>): Promise<string> => {
	const outcome = await run.then((value) => ({ value }), (error: unknown) => ({ error }));
	ok("error" in outcome, "the call was not refused");
	return outcome.error instanceof Error ? outcome.error.message : String(outcome.error);
};
/** A held call whose tool the host has granted since. */
async function heldAndGranted(a: Agent, path = "a.txt", callId = "call-1"): Promise<string> {
	await a.policy(HOLDING);
	const operationId = await a.hold(path, callId);
	await a.policy(GRANTED);
	return operationId;
}
/** The Cursor bridge over a session's own tools; `preflight` is the hook the session gives it. */
function cursorBridge(m: Modules, a: Agent, preflight?: (event: Loose) => unknown) {
	const agent = a.session.agent as Loose & { readonly state: { readonly tools: readonly { readonly name: string }[] } };
	const { signal } = new AbortController();
	const bridge = fn(m.at(BRIDGE_ENTRY), "createCursorExecBridge")({
		getTool: (name: string) => agent.state.tools.find((tool) => tool.name === name), emitEvent: async () => {}, getAbortSignal: () => signal,
		openBatchStore: (...args: unknown[]) => (agent.batchStoreFactory as Fn)(...args),
		getExecutionScope: () => (agent.getExecutionScope as Fn | undefined)?.() ?? agent.executionScope,
		...(preflight === undefined ? {} : { preflightToolCall: preflight }),
	});
	return (path: string) => call(bridge, "mcp", { toolCallId: `cursor-${path}`, toolName: TOOL, name: TOOL, args: { path } }) as Promise<{ readonly isError: boolean; readonly content: unknown }>;
}
/** The engine's eval tool; `requests` are the cells it hands on to its executor. */
function evalOver(m: Modules) {
	const requests: Loose[] = [];
	const tool = fn(m.evalTool, "createEvalTool")({
		enabledLanguages: { js: true, py: true }, kernelManager: {}, cellTimeoutSeconds: 1, executeTool: async () => { throw new Error("unused"); },
		proxyExecutor: async (request: Loose) => { requests.push(request); return { content: [], details: {} }; },
	});
	return { requests, run: (sessionManager: object, request: Loose) => call(tool, "execute", "eval-1", { code: "1 + 1", summary: "sum", ...request }, undefined, undefined, { sessionManager }) as Promise<unknown> };
}

const REVOKED = { revision: 1, grants: [], missing: "deny" };

/** The patch in a real session behind the engine's RPC connection handler. */
const SESSION_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a model call without a grant is held before any extension hook, recorded once, and never runs; a denied one is not recorded; a granted one runs",
		run: withAgents(async (open) => {
			const a = await open();
			deepStrictEqual(await a.policy(HOLDING), { revision: 1, grants: 0, missing: "hold" });
			const held = { operationId: "agent-op:call-1", requestId: "agent-tool-request:agent-op:call-1" };
			deepStrictEqual(JSON.parse(await a.turn("a.txt", "call-1")), { state: "permission_pending", ...held });
			const recorded = [{ ...held, toolName: TOOL, toolCallId: "call-1", input: { path: "a.txt" }, path: "direct" }];
			deepStrictEqual(await a.custom("agent_tool_operation"), recorded);
			await a.policy({ ...DENYING, revision: 2 });
			strictEqual(await a.turn("b.txt", "call-2"), "agent_tool_denied: no_grant");
			deepStrictEqual(await a.custom("agent_tool_operation"), recorded);
			deepStrictEqual([a.runs, a.hooks], [[], []]);
			await a.policy(GRANTED);
			strictEqual(await a.turn("c.txt", "call-3"), "wrote c.txt");
			deepStrictEqual([a.runs, a.hooks], [[{ path: "c.txt" }], [TOOL]]);
		}),
	},
	{
		name: "ctx.executeTool, a nested call and the host's raw bash meet the same authority; raw bash is refused, never held",
		run: withAgents(async (open) => {
			const a = await open();
			await a.policy(HOLDING);
			await a.say("hello", "input-0");
			const execute = () => call(a.session, "executeTool", TOOL, { path: "direct.txt" }) as Promise<unknown>;
			const nest = async () => JSON.stringify(await call(a.session, "_executeNestedToolCall", "parent-1", TOOL, { path: "nested.txt" }, {}));
			const file = join(call(a.manager, "getCwd") as string, "raw.txt");
			const bash = { type: "bash", command: `printf raw > '${file}'` };
			match(await rejection(execute()), /permission_pending/);
			match(await nest(), /permission_pending/);
			strictEqual(await a.refusal(bash), "agent_tool_denied: no_grant");
			deepStrictEqual((await a.custom("agent_tool_operation")).map(({ path, input }) => ({ path, input })),
				[{ path: "direct", input: { path: "direct.txt" } }, { path: "nested", input: { path: "nested.txt" } }]);
			await a.policy(DENYING);
			match(await rejection(execute()), /agent_tool_denied: no_grant/);
			match(await nest(), /agent_tool_denied: no_grant/);
			strictEqual(await a.refusal(bash), "agent_tool_denied: no_grant");
			deepStrictEqual([a.runs, existsSync(file)], [[], false]);
			await a.policy({ revision: 4, grants: [{ toolName: "bash" }] });
			await a.c.data(bash);
			strictEqual(existsSync(file), true);
		}),
	},
	{
		name: "a Cursor call without a preflight hook does not run, and with the session's own hook it meets the authority",
		run: withAgents(async (open, m) => {
			const a = await open();
			const bare = await cursorBridge(m as Modules, a)("bare.txt");
			deepStrictEqual([bare.isError, a.runs], [true, []]);
			match(contentText(bare), /Tool permission preflight is unavailable/);
			await a.policy(DENYING);
			const wired = await cursorBridge(m as Modules, a, (event) => call(a.session, "preflightToolCall",
				{ type: "toolCall", id: event.toolCallId, name: event.toolName, arguments: event.input }, event.input, { waitForEventQueue: false }))("wired.txt");
			deepStrictEqual([wired.isError, a.runs], [true, []]);
			match(contentText(wired), /agent_tool_denied: no_grant/);
		}),
	},
	{
		name: "a held call runs once when two answers come at the same time, and its stored result answers every later one, a restart included",
		run: withAgents(async (open) => {
			const a = await open();
			await a.policy(HOLDING);
			const operationId = await a.hold("a.txt", "call-1");
			deepStrictEqual(await a.execute(operationId), { operationId, executed: false, state: "not_granted", reason: "no_grant" });
			await a.policy(GRANTED);
			const tool = a.pauseTool();
			const answers = [a.execute(operationId), a.execute(operationId)];
			deepStrictEqual(await Promise.race(answers), { operationId, executed: false, state: "started" });
			await tool.entered();
			tool.release();
			const [ran, ...others] = (await Promise.all(answers)).filter(({ executed }) => executed === true);
			deepStrictEqual([ran?.state, contentOf(ran?.result), others], ["succeeded", [{ type: "text", text: "wrote a.txt" }], []]);
			const stored = { operationId, executed: false, state: "succeeded", result: ran?.result };
			deepStrictEqual(await a.execute(operationId), stored);
			deepStrictEqual([a.runs, (await a.custom("agent_tool_started")).length, (await a.custom("agent_tool_result")).length], [[{ path: "a.txt" }], 1, 1]);
			await a.close();
			const b = await open({ file: a.file() });
			await b.policy(GRANTED);
			deepStrictEqual(await b.execute(operationId), stored);
			deepStrictEqual(b.runs, []);
		}),
	},
	{
		name: "a start without a stored result has an unknown outcome and never runs again",
		run: withAgents(async (open) => {
			const a = await open();
			const operationId = await heldAndGranted(a);
			call(a.manager, "appendCustomEntry", "agent_tool_started", { operationId });
			deepStrictEqual(await a.execute(operationId), { operationId, executed: false, state: "outcome_unknown" });
			deepStrictEqual(a.runs, []);
		}),
	},
	{
		name: "a tool that fails is stored as failed and does not run a second time",
		run: withAgents(async (open) => {
			const a = await open();
			const operationId = await heldAndGranted(a);
			a.failTool("disk full");
			const first = await a.execute(operationId);
			deepStrictEqual([first.executed, first.state], [true, "failed"]);
			match(contentText(first.result), /disk full/);
			const again = await a.execute(operationId);
			deepStrictEqual([again.executed, again.state, a.runs.length], [false, "failed", 1]);
		}),
	},
	{
		name: "a policy revoked while the held call is read from the session starts nothing",
		run: withAgents(async (open) => {
			const a = await open();
			const operationId = await heldAndGranted(a);
			const read = a.pauseRead();
			const answer = a.execute(operationId);
			await read.entered();
			await a.policy(DENYING);
			read.release();
			deepStrictEqual(await answer, { operationId, executed: false, state: "not_granted", reason: "no_grant" });
			deepStrictEqual([a.runs, await a.custom("agent_tool_started")], [[], []]);
		}),
	},
	{
		name: "a session that is replaced while the held call is read from it starts nothing",
		run: withAgents(async (open) => {
			const a = await open();
			const operationId = await heldAndGranted(a);
			const read = a.pauseRead();
			const answer = a.refusal({ type: "zgw.agent_tool_execute", operationId });
			await read.entered();
			// The teardown of a new, switched or forked session ends the old session's reads this way.
			call(a.manager, "dispose");
			read.release();
			await answer;
			deepStrictEqual(a.runs, []);
		}),
	},
	{
		name: "a held call that cannot be recorded is refused",
		run: withAgents(async (open) => {
			const a = await open();
			await a.policy(HOLDING);
			const append = (a.manager.appendCustomEntry as Fn).bind(a.manager);
			a.manager.appendCustomEntry = (type: string, ...rest: unknown[]) => {
				if (type === "agent_tool_operation") throw new Error("disk full");
				return append(type, ...rest);
			};
			strictEqual(await a.turn("a.txt", "call-1"), "agent_tool_denied: disk full");
			deepStrictEqual(a.runs, []);
		}),
	},
	{
		name: "a stored result continues the work once; a bad continuation, an unknown operation and a call without a result are refused",
		run: withAgents(async (open) => {
			const a = await open();
			const operationId = await heldAndGranted(a);
			await a.execute(operationId);
			await a.policy({ revision: 3, grants: [] });
			const open2 = await a.hold("b.txt", "call-2");
			const resume = (id: string, continuationId: unknown) => a.refusal({ type: "zgw.agent_tool_resume", operationId: id, continuationId });
			for (const bad of [undefined, "", 7, "x".repeat(129)]) strictEqual(await resume(operationId, bad), "agent_tool_continuation_invalid", String(bad));
			strictEqual(await resume(open2, "x".repeat(128)), "agent_tool_result_missing");
			strictEqual(await a.refusal({ type: "zgw.agent_tool_execute", operationId: "agent-op:none" }), "agent_tool_operation_unknown");
			for (const bad of [undefined, "", 7]) strictEqual(await a.refusal({ type: "zgw.agent_tool_execute", operationId: bad }), "agent_tool_operation_invalid", String(bad));
			const before = a.c.faux.getCallLog().length;
			a.c.faux.setResponses([a.c.say("continued")]);
			strictEqual((await a.resume(operationId, "cont-1")).success, true);
			await a.idle();
			const sent = JSON.stringify(a.lastRequest().at(-1));
			ok(sent.includes("[agent_tool_permission]") && sent.includes("wrote a.txt") && sent.includes(operationId), sent);
			const again = await a.resume(operationId, "cont-1");
			const { accepted, duplicate } = again.data as Loose;
			deepStrictEqual([again.success, accepted, duplicate], [true, false, true]);
			strictEqual(await resume(open2, "cont-1"), "agent_tool_continuation_conflict");
			deepStrictEqual([a.c.faux.getCallLog().length - before, await a.custom("agent_tool_resume")], [1, [{ operationId, continuationId: "cont-1" }]]);
		}),
	},
	{
		name: "a grant with an owner and an operation fits only the call whose registered dispatch identity names both",
		run: withAgents(async (open, m) => {
			const a = await open();
			fn(m.at(DISPATCH_METADATA), "registerDispatchIdentity")(a.parameters, () => ({ owner: "server-a", metadata: "v1", operation: "search" }));
			const grant = (more: Loose) => a.policy({ revision: 1, missing: "deny", grants: [{ toolName: TOOL, ...more }] });
			await grant({ owner: "server-b", operation: "search" });
			strictEqual(await a.turn("a.txt", "call-1"), "agent_tool_denied: no_grant");
			await grant({ owner: "server-a", operation: "delete" });
			strictEqual(await a.turn("b.txt", "call-2"), "agent_tool_denied: no_grant");
			await grant({ owner: "server-a", operation: "search" });
			strictEqual(await a.turn("c.txt", "call-3"), "wrote c.txt");
		}),
	},
	{
		name: "the eval tool of a governed session hands on JavaScript only as an isolated cell and refuses Python",
		run: withAgents(async (open, m) => {
			const a = await open();
			await a.policy(GRANTED);
			const { requests, run } = evalOver(m as Modules);
			match(await rejection(run(a.manager, { language: "js", isolate: false })), /isolate: true is not available through this eval proxy/);
			match(await rejection(run(a.manager, { language: "py" })), /agent_eval_language_unavailable:/);
			deepStrictEqual(requests, []);
		}),
	},
	{
		name: "the engine advertises the authority and passes the installer's own probe of it",
		run: withAgents(async (open) => {
			const a = await open();
			ok(((await a.c.data({ type: "get_protocol_info" })).capabilities as unknown[]).includes("agent_tool_authority"), "not advertised");
			match(await a.refusal({ type: "zgw.agent_tool_delete" }), /Unknown command/);
			// The folder whose node_modules holds quickjs-wasi, which the probe looks for in an installed engine.
			const candidate = join(engineSourceTree("senpi"), "packages/senpi-codemode");
			const proven = await proveCapabilities((type, { sessionId: _session, ...params }) => a.c.data({ type, ...params }), "probe", candidate, ["agent_tool_authority"])
				.then(() => "proven", (error: unknown) => String(error));
			strictEqual(proven, "proven");
		}),
	},
	{
		name: "during a handover the old host takes the commands of its own session from the successor's route, so a policy can still be revoked",
		run: withHost(async (h) => {
			const [held, other] = [(await h.client.data("open_session", { cwd: h.cwd })).sessionId, (await h.client.data("open_session", { cwd: h.cwd })).sessionId];
			const route = h.connection("generation-route-guard");
			h.attach(route.id, String(held));
			const refused = async (type: string, params: Loose): Promise<unknown> => (await route.send(type, params)).error;
			strictEqual(await refused("zgw.agent_tool_policy", { sessionId: other, policy: REVOKED }), "host_draining");
			// The engine's own commands still reach that session, and a command nobody knows does not.
			strictEqual((await route.send("get_state", { sessionId: held })).success, true);
			strictEqual(await refused("zgw.not_a_command", { sessionId: held }), "host_draining");
			strictEqual(await refused("zgw.agent_tool_execute", { sessionId: held, operationId: "op-1" }), "agent_tool_operation_unknown");
			strictEqual(await refused("zgw.agent_tool_resume", { sessionId: held, operationId: "op-1", continuationId: "cont-1" }), "agent_tool_result_missing");
			strictEqual((await route.send("zgw.agent_tool_policy", { sessionId: held, policy: REVOKED })).success, true);
			deepStrictEqual([held, other].map((id) => call(h.session(id), "hasExternalPermissionAuthority")), [true, false]);
		}),
	},
	{
		name: "a host past its handoff grace starts no continuation and still takes a policy",
		run: withHost(async (h) => {
			const { sessionId } = await h.client.data("open_session", { cwd: h.cwd });
			const resume = async (): Promise<Loose> => await h.client.send("zgw.agent_tool_resume", { sessionId, operationId: "op-1", continuationId: "cont-1" });
			h.drain(0);
			strictEqual((await resume()).error, "agent_tool_result_missing");
			h.drain(1);
			strictEqual((await resume()).errorCode, "handoff_preflight_expired");
			strictEqual((await h.client.send("zgw.agent_tool_policy", { sessionId, policy: REVOKED })).success, true);
		}),
	},
];

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	...SESSION_GUARDS,
	{
		name: "a registered authority's answer decides each start; a fault, an unknown answer or a retired registration refuses",
		run(m) {
			const d = dispatchOf(m);
			const session = {};
			strictEqual(d.hasExternalPermissionAuthority(session), false);
			strictEqual(d.checkExternalToolStart(session, start("read")), undefined);
			let answer: () => unknown = () => ({ action: "allow" });
			const retire = d.registerExternalPermissionAuthority(session, fixed(() => answer()).authority);
			strictEqual(d.hasExternalPermissionAuthority(session), true);
			deepStrictEqual(d.checkExternalToolStart(session, start("read")), { action: "allow" });
			answer = () => ({ action: "hold", reason: "no_grant" });
			deepStrictEqual(d.checkExternalToolStart(session, start("read")), { action: "hold", reason: "no_grant" });
			answer = () => ({ action: "deny", reason: "policy" });
			deepStrictEqual(d.checkExternalToolStart(session, start("read")), { action: "deny", reason: "policy" });
			answer = () => {
				throw new Error("authority broke");
			};
			deepStrictEqual(d.checkExternalToolStart(session, start("read")), { action: "deny", reason: "agent_authority_failed" });
			for (const bad of [{ action: "maybe" }, "allow", null, undefined]) {
				answer = () => bad;
				deepStrictEqual(d.checkExternalToolStart(session, start("read")), { action: "deny", reason: "agent_authority_invalid_decision" });
			}
			answer = () => ({ action: "allow" });
			retire();
			// A retired registration stays registered and refuses: a lost authority never reads as "none".
			strictEqual(d.hasExternalPermissionAuthority(session), true);
			deepStrictEqual(d.checkExternalToolStart(session, start("read")), { action: "deny", reason: "agent_authority_retired" });
		},
	},
	{
		name: "an authority needs all four methods, and a held call needs a request id from a live registration",
		run(m) {
			const d = dispatchOf(m);
			const session = {};
			for (const method of ["describe", "request", "checkStart", "settle"] as const) {
				const authority: Loose = { ...fixed(() => ({ action: "allow" })).authority };
				delete authority[method];
				throws(() => d.registerExternalPermissionAuthority(session, authority as unknown as Authority),
					(error: unknown) => error instanceof TypeError && error.message === `external_authority_${method}_missing`);
			}
			strictEqual(d.hasExternalPermissionAuthority(session), false);
			throws(() => d.requestExternalToolStart(session, start("read")), /^Error: agent_authority_unavailable$/);
			const good = fixed(() => ({ action: "hold" }));
			const retire = d.registerExternalPermissionAuthority(session, good.authority);
			deepStrictEqual(d.requestExternalToolStart(session, start("read")), { requestId: "request-1" });
			strictEqual(good.calls.length, 1);
			const blank = {};
			d.registerExternalPermissionAuthority(blank, fixed(() => ({ action: "hold" }), "").authority);
			throws(() => d.requestExternalToolStart(blank, start("read")), /^Error: agent_authority_request_invalid$/);
			retire();
			throws(() => d.requestExternalToolStart(session, start("read")), /^Error: agent_authority_unavailable$/);
		},
	},
	{
		name: "the host policy acknowledges exactly its revision, grant count and missing rule, and refuses a malformed policy",
		run(m) {
			const d = dispatchOf(m);
			// src/engine/install.ts CAPABILITY_PROBES.agent_tool_authority reads this answer.
			const probe = d.createPolicyPermissionAuthority({ revision: 1, grants: [], missing: "deny" });
			strictEqual(JSON.stringify(probe.describe()), '{"revision":1,"grants":0,"missing":"deny"}');
			const held = d.createPolicyPermissionAuthority({ revision: 7, grants: [{ toolName: "read" }, { toolName: "bash" }] });
			strictEqual(JSON.stringify(held.describe()), '{"revision":7,"grants":2,"missing":"hold"}');
			deepStrictEqual(held.checkStart(start("write")), { action: "hold", reason: "no_grant" });
			deepStrictEqual(probe.checkStart(start("write")), { action: "deny", reason: "no_grant" });
			deepStrictEqual(held.request(start("write")), { requestId: "agent-tool-request:agent-op:call-1" });
			deepStrictEqual(held.request({ ...start("write"), operationId: undefined }), { requestId: "agent-tool-request:call-1" });
			const refused = (policy: unknown, message: string) =>
				throws(() => d.createPolicyPermissionAuthority(policy), (error: unknown) => error instanceof TypeError && error.message === message);
			for (const revision of [0, -1, 1.5, "1", undefined]) refused({ revision, grants: [] }, "agent_policy_revision_invalid");
			refused(null, "agent_policy_revision_invalid");
			for (const grants of [undefined, {}, [{}], [{ toolName: "" }], [{ toolName: "read", owner: 1 }], [{ toolName: "read", operation: false }]])
				refused({ revision: 1, grants }, "agent_policy_grants_invalid");
			refused({ revision: 1, grants: [], missing: "allow" }, "agent_policy_missing_invalid");
		},
	},
	{
		name: "a grant allows its tool name, and only the owner and operation it names",
		run(m) {
			const d = dispatchOf(m);
			const authority = d.createPolicyPermissionAuthority({
				revision: 1, missing: "deny",
				grants: [{ toolName: "read" }, { toolName: "mcp_search", owner: "server-a", operation: "search" }],
			});
			const allowed = { action: "allow" };
			const refused = { action: "deny", reason: "no_grant" };
			deepStrictEqual(authority.checkStart(start("read")), allowed);
			deepStrictEqual(authority.checkStart(start("read", { owner: "server-b", operation: "other" })), allowed);
			deepStrictEqual(authority.checkStart(start("Read")), refused);
			deepStrictEqual(authority.checkStart(start("mcp_search", { owner: "server-a", operation: "search" })), allowed);
			deepStrictEqual(authority.checkStart(start("mcp_search", { owner: "server-b", operation: "search" })), refused);
			deepStrictEqual(authority.checkStart(start("mcp_search", { owner: "server-a", operation: "delete" })), refused);
			deepStrictEqual(authority.checkStart(start("mcp_search")), refused);
		},
	},
	{
		name: "an MCP dispatch is refused before the authorizer prepares or asks, and the last fence follows the authority's latest answer",
		async run(m) {
			const d = dispatchOf(m);
			const session = {};
			const ctx = {};
			const { authorizer, state } = allowingAuthorizer();
			d.registerDispatchAuthorizer(session, authorizer, ctx);
			let answer: () => unknown = () => ({ action: "deny", reason: "no_grant" });
			d.registerExternalPermissionAuthority(session, fixed(() => answer()).authority);
			await rejects(d.authorizeToolDispatch(session, mcpRequest(), ctx, undefined), /^Error: agent_tool_denied: no_grant$/);
			answer = () => ({ action: "hold" });
			await rejects(d.authorizeToolDispatch(session, mcpRequest(), ctx, undefined), /^Error: agent_tool_denied: hold$/);
			deepStrictEqual(state, { prepared: 0, asked: 0 });
			answer = () => ({ action: "allow" });
			const fence = await d.authorizeToolDispatch(session, mcpRequest(), ctx, undefined);
			strictEqual(state.prepared, 1);
			strictEqual(fence(), true);
			answer = () => ({ action: "deny", reason: "revoked" });
			strictEqual(fence(), false);
			answer = () => ({ action: "allow" });
			strictEqual(fence(), true);
		},
	},
	{
		name: "a governed session's eval runs JavaScript in the isolate only; control requests and ungoverned sessions are unchanged",
		run(m) {
			const d = dispatchOf(m);
			const e = evalOf(m);
			const governed = { sessionManager: {} };
			const ungoverned = { sessionManager: {} };
			d.registerExternalPermissionAuthority(governed.sessionManager, fixed(() => ({ action: "allow" })).authority);
			strictEqual(e.agentAuthorityGoverns(governed), true);
			strictEqual(e.agentAuthorityGoverns(ungoverned), false);
			strictEqual(e.agentAuthorityGoverns(undefined), false);
			const js = { language: "js", code: "1 + 1", summary: "sum" };
			deepStrictEqual(e.enforceAgentIsolation(js, governed), { ...js, isolate: true });
			deepStrictEqual(e.enforceAgentIsolation({ ...js, isolate: false }, governed), { ...js, isolate: true });
			deepStrictEqual(e.enforceAgentIsolation(js, ungoverned), js);
			const peek = { action: "peek", cell_id: "cell-1" };
			strictEqual(e.enforceAgentIsolation(peek, governed), peek);
			const isolateError = m.isolateError as new (...args: never[]) => Error;
			for (const language of ["py", "rb", "jl"]) {
				throws(() => e.enforceAgentIsolation({ ...js, language }, governed),
					(error: unknown) => error instanceof isolateError && error.message.includes("agent_eval_language_unavailable:"));
			}
			deepStrictEqual(e.enforceAgentIsolation({ ...js, language: "py" }, ungoverned), { ...js, language: "py" });
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session without an authority runs a model call, a nested call, raw bash, a Cursor call its hook allows, and a Python cell as before",
		run: withAgents(async (open, m) => {
			const a = await open();
			strictEqual(await a.turn("a.txt", "call-1"), "wrote a.txt");
			await call(a.session, "_executeNestedToolCall", "parent-1", TOOL, { path: "b.txt" }, {});
			deepStrictEqual([a.runs, a.hooks], [[{ path: "a.txt" }, { path: "b.txt" }], [TOOL, TOOL]]);
			const cursor = await cursorBridge(m as Modules, a, async () => undefined)("c.txt");
			deepStrictEqual([cursor.isError, a.runs.at(-1)], [false, { path: "c.txt" }]);
			const file = join(call(a.manager, "getCwd") as string, "raw.txt");
			await a.c.data({ type: "bash", command: `printf raw > '${file}'` });
			strictEqual(existsSync(file), true);
			const { requests, run } = evalOver(m as Modules);
			await run(a.manager, { language: "py" });
			deepStrictEqual(requests, [{ language: "py", code: "1 + 1", summary: "sum" }]);
			deepStrictEqual(await a.custom("agent_tool_operation"), []);
		}),
	},
	{
		name: "without an external authority, dispatch authorization follows the authorizer alone",
		async run(m) {
			const authorize = m.dispatch.authorizeToolDispatch as Dispatch["authorizeToolDispatch"];
			const register = m.dispatch.registerDispatchAuthorizer as Dispatch["registerDispatchAuthorizer"];
			const session = {};
			const ctx = {};
			const { authorizer, state } = allowingAuthorizer();
			register(session, authorizer, ctx);
			const fence = await authorize(session, mcpRequest(), ctx, undefined);
			strictEqual(state.prepared, 1);
			strictEqual(fence(), true);
			const denying = {};
			register(denying, { policy: () => ({ action: "deny", fingerprint: "deny-all" }), ask: async () => undefined }, ctx);
			const deniedError = m.deniedError as new (...args: never[]) => Error;
			await rejects(authorize(denying, mcpRequest(), ctx, undefined), (error: unknown) => error instanceof deniedError);
			await rejects(authorize({}, mcpRequest(), ctx, undefined), /^Error: Permission authorizer is unavailable$/);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the six files of the old patch and the two of a handover",
		run: ({ targets }) => deepStrictEqual([...targets].sort(), [...TARGETS].sort()),
	},
];

const PATCH = patchFile("senpi", NAME);
// Each region is a run of added lines only, so every mutant still applies; the guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function checkExternalToolStart(", lines: 14 },
	{ file: PATCH, anchor: "+export function requestExternalToolStart(", lines: 8 },
	{ file: PATCH, anchor: "+function policyGrantMatches(", lines: 7 },
	{ file: PATCH, anchor: "+export function createPolicyPermissionAuthority(", lines: 12 },
	{ file: PATCH, anchor: "+export function agentToolPolicyOf(", lines: 8 },
	{ file: PATCH, anchor: "+\tconst external = checkExternalToolStart(session, externalDispatchCall(request));", lines: 3 },
	{ file: PATCH, anchor: "+\t\tconst latest = checkExternalToolStart(session, externalDispatchCall(request));", lines: 2 },
	{ file: PATCH, anchor: "+export function enforceAgentIsolation<", lines: 7 },
	{ file: PATCH, anchor: "+\t\t\tif (external !== undefined) return external;", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (decision === undefined || decision.action === \"allow\") return undefined;", lines: 2 },
	{ file: PATCH, anchor: "+\t\tif (pending === undefined) {", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (stored !== undefined) {", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\tthis._agentToolRunning.has(operationId) ||", lines: 2 },
	{ file: PATCH, anchor: "+\t\tif (decision !== undefined && decision.action !== \"allow\") {", lines: 2 },
	{ file: PATCH, anchor: "+\t\tif (typeof continuationId !== \"string\" ||", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\tif (previous.data?.operationId !== operationId)", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\tif (stored?.data === undefined) throw", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\tif (options.preflightToolCall === undefined)", lines: 1 },
	{ file: PATCH, anchor: "+\tconst found = AGENT_TOOL_COMMANDS.find(", lines: 2 },
	{ file: PATCH, anchor: "+\t\t\t\t\tif (typeof record.operationId !== \"string\" ||", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\t\tif (denied !== undefined) return error(id, \"bash\"", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\tif (agentTool !== undefined) return await handleAgentToolCommand(agentTool);", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\t\t(classifyRpcMethod(record) !== undefined || agentToolRpcCommand(record) !== undefined)", lines: 1 },
	{ file: PATCH, anchor: "+\tif ((command.type as string) === \"zgw.agent_tool_resume\") return true;", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	RELATIONAL_FLIP,
	{ name: "action-swap", pattern: /"(?:allow|deny|hold)"/g, replace: (match) => (match === '"allow"' ? '"deny"' : '"allow"') },
	{ name: "missing-default-swap", pattern: /\?\? "hold"/g, replace: () => '?? "deny"' },
];
