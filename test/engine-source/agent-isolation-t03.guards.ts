import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { type Agent, AGENT_ENTRIES, TOOL, withAgents } from "../fixtures/engine-source-agent-session.ts";
import { call, loadConnection, type Loose, type Modules as Connected, within } from "../fixtures/engine-source-connection.ts";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 3: a held tool call is bound to its provider call id, its input and the assistant message and user input
// it came from. A reuse of the call id with other input or from another message is refused; the host reads the binding
// (zgw.agent_tool_inspect) and an execute or resume runs only for the host's expected call on the active branch; a continuation's
// intent is written once and its admission under the continuation id is the acceptance. The guards run the patched RPC helpers of
// connection-handler.ts and drive a real session with a recording tool through the engine's RPC connection handler.
const NAME = "agent-isolation-t03";
const SESSION = "packages/coding-agent/src/core/agent-session.ts";
const HANDLER = "packages/coding-agent/src/modes/rpc/connection-handler.ts";
const TARGETS = [SESSION, HANDLER];
const ADMISSIONS = "modes/rpc/client-admissions.ts";

interface Accepted {
	readonly operationId: string;
	readonly continuationId: string;
	readonly recovered?: true;
}
interface Helpers {
	agentToolRpcCommand(value: unknown): { readonly id: string | undefined; readonly type: string; readonly record: Loose } | undefined;
	agentToolExpect(value: unknown): Loose | null | undefined;
	continuationAnswer(frame: object, id: string | undefined, command: string, accepted: Accepted): object;
}
export interface Modules extends Connected {
	readonly handler: Loose;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const handler = (await importPlaced(source, [HANDLER]))[HANDLER]!;
	return { ...await loadConnection(src, root, NAME, [...AGENT_ENTRIES, ADMISSIONS], options), handler };
}

/** The patched helpers; a missing one fails the guard (the engine without the patch exports none of them). */
function helpers(m: Modules): Helpers {
	for (const name of ["agentToolRpcCommand", "agentToolExpect", "continuationAnswer"])
		ok(typeof m.handler[name] === "function", `engine source export missing: ${name}`);
	return m.handler as unknown as Helpers;
}

const ACCEPTED: Accepted = { operationId: "op-1", continuationId: "cont-1" };

const HOLDING = { revision: 1, grants: [] };
const GRANTED = { revision: 2, grants: [{ toolName: TOOL }] };
const inspect = (a: Agent, operationId: string): Promise<Loose> => a.c.data({ type: "zgw.agent_tool_inspect", operationId });
/** The host's approved call, as the gateway sends it with an execute. */
const approved = (path: string, callId: string, more: Loose = {}): { readonly expect: Loose } => ({ expect: { toolCallId: callId, input: { path }, clientInputId: `input-${callId}`, ...more } });
/** The session's user entry of one input. */
async function userEntry(a: Agent, clientInputId: string): Promise<{ readonly id: string; readonly parentId: string }> {
	const found = (await a.entries()).find((entry) => entry.type === "message" && (entry.message as Loose).role === "user" && (entry.message as Loose).clientInputId === clientInputId);
	ok(found !== undefined, `no user entry of ${clientInputId}`);
	return found as unknown as { readonly id: string; readonly parentId: string };
}
/** Runs a held call after its grant and answers its id. */
async function finished(a: Agent): Promise<string> {
	await a.policy(HOLDING);
	const operationId = await a.hold("a.txt", "call-1");
	await a.policy(GRANTED);
	strictEqual((await a.execute(operationId, approved("a.txt", "call-1"))).executed, true);
	return operationId;
}

/** The patch in a real session behind the engine's RPC connection handler. */
const SESSION_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the host reads a held call with its input, origin, session, branch and progress; an unknown call answers only the session",
		run: withAgents(async (open) => {
			const a = await open();
			await a.policy(HOLDING);
			const operationId = await a.hold("a.txt", "call-1");
			const issuer = (await a.entries()).find((entry) => entry.type === "message" && (entry.message as Loose).role === "assistant" && JSON.stringify(entry.message).includes("call-1"));
			const held = { operationId, toolName: TOOL, input: { path: "a.txt" }, toolCallId: "call-1", sessionId: a.sessionId, onBranch: true, state: "held",
				origin: { assistantEntryId: issuer?.id, userEntryId: (await userEntry(a, "input-call-1")).id, clientInputId: "input-call-1" } };
			deepStrictEqual(await inspect(a, operationId), held);
			deepStrictEqual(await inspect(a, "agent-op:none"), { operationId: "agent-op:none", sessionId: a.sessionId, onBranch: false, origin: null, state: "unknown" });
			for (const bad of [undefined, "", 7]) strictEqual(await a.refusal({ type: "zgw.agent_tool_inspect", operationId: bad }), "agent_tool_operation_invalid", String(bad));
			await a.policy(GRANTED);
			await a.execute(operationId);
			a.c.faux.setResponses([a.c.say("continued")]);
			await a.resume(operationId, "cont-1");
			await a.idle();
			deepStrictEqual(await inspect(a, operationId), { ...held, state: "result_known", continuationId: "cont-1" });
			await a.policy({ revision: 3, grants: [] });
			const crashed = await a.hold("b.txt", "call-2");
			call(a.manager, "appendCustomEntry", "agent_tool_started", { operationId: crashed });
			strictEqual((await inspect(a, crashed)).state, "started");
		}),
	},
	{
		name: "an execute runs only the call the host approved: another call id, input or origin starts nothing, before and after a result",
		run: withAgents(async (open) => {
			const a = await open();
			await a.policy(HOLDING);
			const operationId = await a.hold("a.txt", "call-1");
			await a.policy(GRANTED);
			const wrong: readonly [Loose, string][] = [
				[{ toolCallId: "call-2" }, "agent_tool_call_mismatch"], [{ input: { path: "b.txt" } }, "agent_tool_input_mismatch"],
				[{ clientInputId: "input-call-2" }, "agent_tool_origin_mismatch"], [{ clientInputId: undefined }, "agent_tool_origin_mismatch"],
			];
			const refuse = async () => {
				for (const [change, reason] of wrong) {
					const answer = await a.execute(operationId, approved("a.txt", "call-1", change));
					deepStrictEqual([answer.executed, answer.state, answer.reason, answer.toolCallId], [false, "binding_mismatch", reason, "call-1"]);
				}
				strictEqual((await a.execute(operationId, { expect: "call-1" })).reason, "agent_tool_call_mismatch");
			};
			await refuse();
			deepStrictEqual([a.runs, await a.custom("agent_tool_started")], [[], []]);
			strictEqual((await a.execute(operationId, approved("a.txt", "call-1"))).executed, true);
			await refuse();
			for (const more of [approved("a.txt", "call-1"), { expect: null }, {}]) strictEqual((await a.execute(operationId, more)).state, "succeeded");
			deepStrictEqual(a.runs, [{ path: "a.txt" }]);
		}),
	},
	{
		name: "the origin names the input of the call's own turn, also after a later message and across a branch, and a call off the branch does not run",
		run: withAgents(async (open) => {
			const a = await open();
			await a.policy(HOLDING);
			await a.say("hello", "input-0");
			const first = await a.hold("a.txt", "call-1");
			await a.say("something else", "input-later");
			const input = async (operationId: string) => { const { origin, onBranch } = await inspect(a, operationId); return [(origin as Loose).clientInputId, onBranch]; };
			deepStrictEqual(await input(first), ["input-call-1", true]);
			const leaf = call(a.manager, "getLeafId");
			call(a.manager, "branch", (await userEntry(a, "input-call-1")).parentId);
			const second = await a.hold("b.txt", "call-2");
			deepStrictEqual([await input(first), await input(second)], [["input-call-1", false], ["input-call-2", true]]);
			await a.policy(GRANTED);
			strictEqual((await a.execute(first, approved("a.txt", "call-1"))).reason, "agent_tool_branch_mismatch");
			deepStrictEqual(a.runs, []);
			strictEqual((await a.execute(second, approved("b.txt", "call-2"))).executed, true);
			call(a.manager, "branch", leaf);
			strictEqual((await a.execute(first, approved("a.txt", "call-1"))).executed, true);
			deepStrictEqual(a.runs, [{ path: "b.txt" }, { path: "a.txt" }]);
		}),
	},
	{
		name: "a provider call id used again with another input or by another message never takes the held call's request; the same call gets it again",
		run: withAgents(async (open) => {
			const a = await open();
			await a.policy(HOLDING);
			const operationId = await a.hold("a.txt", "call-1");
			const check = (path: string) => call(a.session, "_checkAgentToolStart", { id: "call-1", name: TOOL }, { path }) as Promise<{ readonly block: boolean; readonly reason: string }>;
			const reused = "agent_tool_denied: agent_tool_call_reused";
			deepStrictEqual(await check("b.txt"), { block: true, reason: reused });
			strictEqual((JSON.parse((await check("a.txt")).reason) as Loose).operationId, operationId);
			strictEqual(await a.turn("a.txt", "call-1", "input-again"), reused);
			strictEqual((await a.custom("agent_tool_operation")).length, 1);
			deepStrictEqual(a.runs, []);
		}),
	},
	{
		name: "a continuation is admitted once under the resume command; its repeat answers that admission, another id conflicts, and another session is refused",
		run: withAgents(async (open) => {
			const a = await open();
			const operationId = await finished(a);
			strictEqual(await a.refusal({ type: "zgw.agent_tool_resume", operationId, continuationId: "cont-1", expect: { sessionId: "another-session" } }), "agent_tool_session_mismatch");
			deepStrictEqual(await a.custom("agent_tool_resume"), []);
			const before = a.c.faux.getCallLog().length;
			a.c.faux.setResponses([a.c.say("continued")]);
			const answer = await a.resume(operationId, "cont-1", { expect: { sessionId: a.sessionId } });
			strictEqual(answer.command, "zgw.agent_tool_resume");
			const { accepted, duplicate, continuationId, clientInputId, recovered } = answer.data as Loose;
			deepStrictEqual({ accepted, duplicate, continuationId, clientInputId, recovered }, { accepted: true, duplicate: false, continuationId: "cont-1", clientInputId: "cont-1", recovered: undefined });
			await a.idle();
			const again = (await a.resume(operationId, "cont-1")).data as Loose;
			deepStrictEqual([again.accepted, again.duplicate, (again.admission as Loose).clientMessageId], [false, true, "cont-1"]);
			strictEqual(await a.refusal({ type: "zgw.agent_tool_resume", operationId, continuationId: "cont-2" }), "agent_tool_continuation_conflict");
			deepStrictEqual([a.c.faux.getCallLog().length - before, await a.custom("agent_tool_resume")], [1, [{ operationId, continuationId: "cont-1" }]]);
			deepStrictEqual(a.runs, [{ path: "a.txt" }]);
		}),
	},
	{
		name: "a continuation whose intent was written before a crash is admitted once after it, and the tool does not run again",
		run: withAgents(async (open) => {
			const a = await open();
			const operationId = await finished(a);
			const intent = await call(a.session, "acceptAgentToolContinuation", operationId, "cont-1") as Loose;
			deepStrictEqual([intent.accepted, intent.duplicate, "recovered" in intent], [true, false, false]);
			await a.close();
			const b = await open({ file: a.file() });
			b.c.faux.setResponses([b.c.say("continued")]);
			strictEqual(((await b.resume(operationId, "cont-1")).data as Loose).recovered, true);
			await b.idle();
			strictEqual((await userEntry(b, "cont-1")).id.length > 0, true);
			strictEqual(((await b.resume(operationId, "cont-1")).data as Loose).duplicate, true);
			deepStrictEqual([b.c.faux.getCallLog().length, (await b.custom("agent_tool_resume")).length, b.runs], [1, 1, []]);
		}),
	},
	{
		name: "a result whose call is off the active branch continues nothing",
		run: withAgents(async (open) => {
			const a = await open();
			await a.say("hello", "input-0");
			const operationId = await finished(a);
			call(a.manager, "branch", (await userEntry(a, "input-call-1")).parentId);
			strictEqual(await a.refusal({ type: "zgw.agent_tool_resume", operationId, continuationId: "cont-1" }), "agent_tool_branch_mismatch");
			deepStrictEqual(await a.custom("agent_tool_resume"), []);
		}),
	},
	{
		name: "a branch the session leaves while the held call is read starts nothing",
		run: withAgents(async (open) => {
			const a = await open();
			await a.policy(HOLDING);
			await a.say("hello", "input-0");
			const operationId = await a.hold("a.txt", "call-1");
			await a.policy(GRANTED);
			const { parentId } = await userEntry(a, "input-call-1");
			// The first read finds the call for the binding check; the second looks for a stored result after that check.
			const read = a.pauseRead(2);
			const answer = a.execute(operationId, approved("a.txt", "call-1"));
			await read.entered();
			call(a.manager, "branch", parentId);
			read.release();
			deepStrictEqual([(await answer).executed, a.runs], [false, []]);
		}),
	},
];

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	...SESSION_GUARDS,
	{
		name: "the host's inspect command is one of the agent-tool commands; other types and a non-object are not",
		run(m) {
			const h = helpers(m);
			const inspect = { type: "zgw.agent_tool_inspect", id: "r1", operationId: "op-1" };
			deepStrictEqual(h.agentToolRpcCommand(inspect), { id: "r1", type: "zgw.agent_tool_inspect", record: inspect });
			for (const type of ["zgw.agent_tool_policy", "zgw.agent_tool_activate", "zgw.agent_tool_execute", "zgw.agent_tool_resume"])
				strictEqual(h.agentToolRpcCommand({ type })?.type, type);
			strictEqual(h.agentToolRpcCommand({ type: "zgw.agent_tool_inspect", id: 7 })?.id, undefined);
			for (const value of [{ type: "zgw.agent_tool_delete" }, { type: "bash" }, null, "zgw.agent_tool_inspect"])
				strictEqual(h.agentToolRpcCommand(value), undefined, JSON.stringify(value));
		},
	},
	{
		name: "the host's expected call is its object; absent stays absent, null stays null, and any other value names no field",
		run(m) {
			const h = helpers(m);
			const expect = { toolCallId: "call-1", input: { path: "a" }, clientInputId: "in-1" };
			strictEqual(h.agentToolExpect(expect), expect);
			strictEqual(h.agentToolExpect(undefined), undefined);
			strictEqual(h.agentToolExpect(null), null);
			for (const value of ["call-1", 7, true]) deepStrictEqual(h.agentToolExpect(value), {}, String(value));
		},
	},
	{
		name: "the continuation's admission answers under the resume command with the acceptance; other frames pass unchanged",
		run(m) {
			const h = helpers(m);
			const command = "zgw.agent_tool_resume";
			const admitted = { id: "r1", type: "response", command: "prompt", success: true, data: { disposition: "started", turnId: "t1" } };
			deepStrictEqual(h.continuationAnswer(admitted, "r1", command, ACCEPTED), {
				id: "r1", type: "response", command, success: true,
				data: { disposition: "started", turnId: "t1", operationId: "op-1", continuationId: "cont-1", accepted: true, duplicate: false },
			});
			deepStrictEqual(h.continuationAnswer(admitted, "r1", command, { ...ACCEPTED, recovered: true }), {
				id: "r1", type: "response", command, success: true,
				data: { disposition: "started", turnId: "t1", operationId: "op-1", continuationId: "cont-1", accepted: true, duplicate: false, recovered: true },
			});
			deepStrictEqual(h.continuationAnswer({ id: "r1", type: "response", command: "prompt", success: true }, "r1", command, ACCEPTED), {
				id: "r1", type: "response", command, success: true,
				data: { operationId: "op-1", continuationId: "cont-1", accepted: true, duplicate: false },
			});
			const failed = { id: "r1", type: "response", command: "prompt", success: false, error: "turn_conflict" };
			deepStrictEqual(h.continuationAnswer(failed, "r1", command, ACCEPTED), { ...failed, command });
			const event = { type: "message_update", id: "r1" };
			strictEqual(h.continuationAnswer(event, "r1", command, ACCEPTED), event);
			// Data that is no object names no field: the letters of a text do not become fields of the answer.
			deepStrictEqual((h.continuationAnswer({ id: "r1", type: "response", command: "prompt", success: true, data: "text" }, "r1", command, ACCEPTED) as Loose).data,
				{ operationId: "op-1", continuationId: "cont-1", accepted: true, duplicate: false });
			const other = { ...admitted, id: "r2" };
			strictEqual(h.continuationAnswer(other, "r1", command, ACCEPTED), other);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an execute that names no expected call still runs a granted held call once, and its result still continues the work",
		run: withAgents(async (open) => {
			const a = await open();
			await a.policy(HOLDING);
			const operationId = await a.hold("a.txt", "call-1");
			await a.policy(GRANTED);
			strictEqual((await a.execute(operationId)).executed, true);
			strictEqual((await a.execute(operationId)).executed, false);
			a.c.faux.setResponses([a.c.say("continued")]);
			strictEqual((await a.resume(operationId, "cont-1")).success, true);
			await a.idle();
			ok(JSON.stringify(a.lastRequest().at(-1)).includes("[agent_tool_permission]"), "the model did not get the result");
			deepStrictEqual(a.runs, [{ path: "a.txt" }]);
		}),
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		// Not among PATCH_GUARDS: the engine without the patch asks no durable admission, so it never gets to the wait below.
		name: "a continuation whose session was replaced while it was admitted does not reach the new session",
		run: withAgents(async (open, m) => {
			const a = await open();
			const next = await open();
			const operationId = await finished(a);
			const admissions = call(m.at(ADMISSIONS).ClientAdmissions, "forSession", a.session) as object;
			const [waits, go] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
			Object.defineProperty(admissions, "ready", { get: () => { waits.resolve(); return go.promise; } });
			const answer = a.resume(operationId, "cont-1");
			await within("the continuation's admission", waits.promise);
			await a.replaceBy(next);
			go.resolve();
			strictEqual((await answer).error, "agent_tool_session_mismatch");
			deepStrictEqual((await next.entries()).filter(({ type }) => type === "message"), []);
		}),
	},
	{
		name: "the patch changes the two files of the old patch",
		run({ targets }) {
			deepStrictEqual([...targets].sort(), [...TARGETS].sort());
		},
	},
];

const PATCH = patchFile("senpi", NAME);
// Each region is a run of added lines only, so every mutant still applies; the guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function agentToolExpect(", lines: 4 },
	{ file: PATCH, anchor: "+export function continuationAnswer(", lines: 22 },
	{ file: PATCH, anchor: "+\t\tif (pending !== undefined && (await this._agentToolCallReused(pending, call))) {", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (!isDeepStrictEqual(pending.data?.input, call.input)) return true;", lines: 1 },
	{ file: PATCH, anchor: "+\t\treturn now?.assistantEntryId !== then?.assistantEntryId;", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\tif (assistantEntryId === undefined) {", lines: 1 },
	{ file: PATCH, anchor: "+\t\treturn this.sessionManager.getBranchStructure()", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (expect !== undefined && expect !== null && !this._agentToolOnBranch(operation))", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\t\tif (session !== target)", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (expect === undefined || expect === null) return undefined;", lines: 6 },
	{ file: PATCH, anchor: "+\t\t\t\t\t: this._agentToolRunning.has(operationId) ||", lines: 2 },
	{ file: PATCH, anchor: "+\t\t\tif (mismatch !== undefined)", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (expect?.sessionId !== undefined &&", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\tif (intent !== undefined && intent.data?.continuationId !== continuationId)", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\tif (operation !== undefined && !(await this._agentToolBinding(operation)).onBranch)", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\tif (previous === undefined)", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\treturn { operationId, continuationId, accepted: true, duplicate: false, ...(previous === undefined", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\t\tif (admitted !== undefined) {", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\t\t\t\trecord.expect === undefined ? {} :", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "field-drop", pattern: /^\+\t\t\t(?:operationId|continuationId): accepted\.\w+,$/g, replace: (match) => match.replace(/accepted\.\w+/, "undefined") },
];
