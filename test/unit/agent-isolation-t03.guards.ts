import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { createSecretKey, randomBytes } from "node:crypto";
import { join } from "node:path";
import type * as Delivery from "../../src/agent/tool-delivery.ts";
import type * as Permissions from "../../src/agent/tool-permissions.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as Decisions from "../../src/decisions.ts";
import type * as ManagedCall from "../../src/agent/managed-call.ts";
import type * as HubModule from "../../src/hub.ts";
import type * as Bridge from "../../host/omo-bridge/agent-tool-request.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { withWorld } from "./agent-tool-permissions.guards.ts";

// Guards for plan agent-isolation-review-20261114 todo 3 (one link from the original input to the execution, its result and the
// accepted continuation). The modules are parameters so the mutation run loads mutated copies of src/ and host/omo-bridge/. Delivery
// guards drive the real deliverGrantedOperation and createAgentToolDeliverer with a scripted engine; ledger guards use a real Store in
// a temp folder; the route guard signs a real managed call for the real AgentToolInternalApi; the bridge guard walks a session tree
// shaped like the engine's. The engine side (the t03 patch) is proven by test/contract/agent-tool-origin.contract.inproc.ts.
export interface Modules {
	readonly delivery: typeof Delivery;
	readonly tools: typeof Permissions;
	readonly store: typeof StoreModule;
	readonly decisions: typeof Decisions;
	readonly managedCall: typeof ManagedCall;
	readonly bridge: typeof Bridge;
	/** Loaded on first use: only the route guard needs the Hub module graph. */
	readonly hub: () => Promise<typeof HubModule>;
}

const DELIVERY = "src/agent/tool-delivery.ts";
const PERMISSIONS = "src/agent/tool-permissions.ts";
const HUB = "src/hub.ts";
const BRIDGE = "host/omo-bridge/agent-tool-request.ts";

/** Regions the guards below kill: delivery's binding and continuation steps, the ledger's origin and admission records, the route's origin, the bridge's input. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: DELIVERY, anchor: "export function heldInputMatches(" },
	{ file: DELIVERY, anchor: "async function bindHeldOperation(" },
	{ file: DELIVERY, anchor: "async function continueOnce(" },
	{ file: DELIVERY, anchor: "export function resumeAnswer(" },
	{ file: DELIVERY, anchor: "\tconst expectation = await bindHeldOperation(engine, ledger, input);", lines: 2 },
	{ file: DELIVERY, anchor: "\t\t\tif (outcome.state === \"resumed\" || outcome.state === \"duplicate\") deps.ledger.continued(outcome.continuationId);", lines: 1 },
	{ file: PERMISSIONS, anchor: "\texistingRequest(input: AgentToolRequestInput): AgentToolRequestRecord | null {" },
	{ file: PERMISSIONS, anchor: "\tdeliveryTarget(invocationId: string): DeliveryTarget | null {" },
	{ file: PERMISSIONS, anchor: "\tinputSeqOf(convId: string, clientInputId: string): number | null {" },
	{ file: PERMISSIONS, anchor: "\tbindOrigin(invocationId: string, clientInputId: string): boolean {" },
	{ file: PERMISSIONS, anchor: "\tcontinued(continuationId: string): boolean {" },
	{ file: HUB, anchor: "\t\t\t\t\t// C3/BC10: an owner card's original input is the signed native input of the call's turn", lines: 7 },
	{ file: BRIDGE, anchor: "export async function callInputId(" },
	{ file: BRIDGE, anchor: "export async function signedToolContext(" },
];

export async function load(_src: string, root: string): Promise<Modules> {
	let hub: Promise<typeof HubModule> | undefined;
	return {
		delivery: await import(join(root, DELIVERY)), tools: await import(join(root, PERMISSIONS)), store: await import(join(root, "src/store.ts")),
		decisions: await import(join(root, "src/decisions.ts")), managedCall: await import(join(root, "src/agent/managed-call.ts")),
		bridge: await import(join(root, BRIDGE)), hub: () => hub ??= import(join(root, HUB)),
	};
}

const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:abc" } as const;
const TOOL_KEY = { sourceKind: "builtin", ownerId: "engine", originalName: "edit", registrationDigest: "d".repeat(64) } as const;
const VIEW = { agentId: "agent-b", lifecycleEpoch: 1, accessState: "open" as const, authorityEpoch: 1, policyRevision: 0 };
const ARGS = { path: "a.md", edits: [{ oldText: "a", newText: "b" }] };
/** The engine's inspection of the held call (zgw.agent_tool_inspect), as the t03 engine answers it. */
const HELD = { operationId: "agent-op:call_1", toolCallId: "call_1", toolName: "edit", input: ARGS, sessionId: "durable-1", onBranch: true,
	origin: { clientInputId: "input-u1", userEntryId: "u1", assistantEntryId: "a1" }, state: "held" } as const;
const BINDING = { toolCallId: "call_1", toolName: "edit", args: ARGS, durableSessionId: "durable-1", originClientInputId: null };
const EXPECT_U1 = { toolCallId: "call_1", input: ARGS, clientInputId: "input-u1" };

type Engine = Parameters<typeof Delivery.deliverGrantedOperation>[0]["engine"];
type Ledger = Parameters<typeof Delivery.deliverGrantedOperation>[0]["ledger"];
/** A scripted engine port: records every step it was asked for. */
function engine(over: { inspect?: () => unknown; resume?: () => Awaited<ReturnType<Engine["resume"]>> } = {}) {
	const log: string[] = [];
	const expectations: unknown[] = [];
	const resumes: unknown[] = [];
	const port: Engine = {
		policy: async (policy) => { log.push("policy"); return { revision: policy.revision }; },
		inspect: async () => { log.push("inspect"); return (over.inspect ? over.inspect() : HELD) as Awaited<ReturnType<Engine["inspect"]>>; },
		execute: async (_id, expectation) => { log.push("execute"); expectations.push(expectation ?? null); return { executed: true, state: "succeeded", result: { content: [] } }; },
		resume: async (_id, _continuationId, expectation) => { log.push("resume"); resumes.push(expectation ?? null); return over.resume?.() ?? { accepted: true, duplicate: false }; },
	};
	return { port, log, expectations, resumes };
}
/** A ledger port over one invocation: records reserve, start, result and the origin it was asked to bind. */
function ledger(initial: "ready" | "succeeded" = "ready", bind: (input: string) => boolean = () => true) {
	const log: string[] = [];
	let state: string = initial;
	const port: Ledger = {
		invocation: () => ({ state: state as never, agentId: "agent-b", executorGeneration: 1, resultRef: initial === "succeeded" ? "sha256:r" : null }),
		policy: () => ({ view: VIEW, grants: [] }),
		policyAck: () => { log.push("ack"); },
		reserve: () => { log.push("reserve"); state = "reserved"; return null; },
		start: () => { log.push("start"); state = "started"; return { state: "started" as const }; },
		result: (_id, _generation, outcome) => { log.push("result"); state = outcome.state; return { continuationId: "cont-1" }; },
		bindOrigin: (_id, input) => { log.push(`bind:${input}`); return bind(input); },
	};
	return { port, log };
}
const deliver = (m: Modules, e: ReturnType<typeof engine>, l: ReturnType<typeof ledger>, binding: Record<string, unknown> = BINDING) =>
	m.delivery.deliverGrantedOperation({ engine: e.port, ledger: l.port }, { invocationId: "inv-1", operationId: "agent-op:call_1", generation: 1, collaboration: false,
		binding: binding as never });
const refused = (reason: string) => ({ state: "binding_refused", reason });

const TARGET = { invocationId: "inv-1", operationId: "agent-op:call_1", agentId: "agent-b", convId: "agent-conv", durableSessionId: "durable-1", collaboration: false, binding: BINDING };
/** The production deliverer over a scripted DeliveryLedger whose target carries the request's binding (Store.deliveryTarget). */
function production(m: Modules, command: (type: string, params: Record<string, unknown>) => Promise<unknown>, target: unknown = TARGET) {
	let state = "ready";
	const continued: string[] = [];
	const steps: string[] = [];
	const made = m.delivery.createAgentToolDeliverer({ generation: 3, engine: () => command, ledger: {
		deliveryTarget: () => target as never, readyInvocations: () => [], staleStarted: () => [], policyGrants: () => ({ view: VIEW, grants: [] }), ackPolicy: () => null,
		invocation: () => ({ state: state as never, agentId: "agent-b", executorGeneration: 3, resultRef: null }),
		reserve: () => { steps.push("reserve"); state = "reserved"; return null; },
		start: () => { steps.push("start"); state = "started"; return { state: "started" as const }; },
		result: (_i, _g, outcome) => { steps.push("result"); state = outcome.state; return { continuationId: "cont-1" }; },
		bindOrigin: (_id, input) => { steps.push(`bind:${input}`); return true; },
		continued: (id) => { continued.push(id); return true; },
	} });
	return { deliver: () => made.deliver("inv-1"), continued, steps };
}
const scripted = (answers: Record<string, unknown>) => async (type: string, params: Record<string, unknown>): Promise<unknown> => {
	if (type === "zgw.agent_tool_policy") return { revision: (params.policy as { revision: number }).revision };
	if (type in answers) return answers[type];
	if (type === "zgw.agent_tool_execute") return { executed: true, state: "succeeded", result: { content: [] } };
	return {};
};

const db = (store: StoreModule.Store) => (store as unknown as { db: import("bun:sqlite").Database }).db;
/** An owner message the Hub sent with a native input id (Hub.prompt: message.user, then main.input with input_id). */
function ownerInput(store: StoreModule.Store, inputId: string, text = inputId): number {
	const seq = store.appendEvent("agent-conv", "message.user", { text }).seq;
	store.appendEvent("agent-conv", "main.input", { origin: "user", input_ref: { message_seq: seq }, session_path: "/sessions/agent.jsonl", input_id: inputId,
		wire_message: text, native_identity: true });
	return seq;
}
/** A peer execution's input as Store.admitAgentInput journals it: a main.input that is not the owner's (origin agent_collaboration). */
function peerInput(store: StoreModule.Store, inputId: string): number {
	return store.appendEvent("agent-conv", "main.input", { origin: "agent_collaboration", input_ref: { request_id: "req-peer", activation_id: "act-peer", direction: "request", message_seq: 1 },
		session_path: "/sessions/agent.jsonl", handoff: null, input_id: inputId, wire_message: "peer", native_identity: true }).seq;
}
/**
 * A reply activation delivered to agent-conv, as Store.newAgentActivation and admitAgentInput write it: `root` makes its request one the
 * conversation started at the root (the reply executes no request); `admitted` is the owner message the admission recorded (null: not admitted).
 */
function replyInput(store: StoreModule.Store, inputId: string, over: { root: boolean; admitted: number | null; direction?: string }): void {
	const root = `req-root-${inputId}`, child = `req-child-${inputId}`;
	const request = (id: string, parentId: string | null) => JSON.stringify({ id, rootId: root, parentId, requesterConv: "agent-conv", requesterAgent: "agent-a",
		targetConv: "peer-conv", targetAgent: "agent-peer", kind: "question", payload: { text: "q" }, payloadSha: "s", submissionKey: `key-${id}`, fingerprint: "f",
		state: "completed", revision: 1, createdAt: "2026-11-20T00:00:00.000Z", resultId: null, cancelReason: null });
	db(store).query("INSERT INTO agent_requests(id, data) VALUES (?, ?)").run(root, request(root, null));
	if (!over.root) db(store).query("INSERT INTO agent_requests(id, data) VALUES (?, ?)").run(child, request(child, root));
	const seq = store.appendEvent("agent-conv", "agent.collaboration.input", { origin: "agent_collaboration" }).seq;
	db(store).query("INSERT INTO agent_activations(id, data) VALUES (?, ?)").run(`act-${inputId}`, JSON.stringify({ id: `act-${inputId}`, requestId: over.root ? root : child,
		direction: over.direction ?? "reply", ordinal: 1, inputId, inputSeq: seq, targetConv: "agent-conv", state: over.admitted === null ? "queued" : "consumed", revision: 2,
		consumedEntry: null, quiesced: false, binding: over.admitted === null ? null : { convId: "agent-conv", agentId: "agent-a", lifecycleEpoch: 1, inputId,
			activationId: `act-${inputId}`, ownerInputRevision: over.admitted, sessionPath: "/sessions/agent.jsonl", durableSessionId: "durable-1", gatewayGeneration: "g", definitionSha: "d" } }));
}
const code = (m: Modules, run: () => unknown) => {
	try { run(); return "no_error"; } catch (error) { if (error instanceof m.tools.AgentToolPermissionError) return error.code; throw error; }
};
const ledgerModules = (m: Modules) => ({ store: m.store, decisions: m.decisions, tools: m.tools });
const originRow = (store: StoreModule.Store, requestId: string) => db(store).query<{ origin_input_seq: number; origin_client_input_id: string | null }, [string]>(
	"SELECT origin_input_seq, origin_client_input_id FROM agent_tool_requests WHERE id = ?").get(requestId);

/** A session tree shaped like the engine's (SessionManager.getEntries): entries with id, parentId and message. */
function tree(rows: readonly [id: string, parent: string | null, message: Record<string, unknown> | null][]) {
	return { getEntries: () => rows.map(([id, parentId, message]) => message === null ? { type: "custom", id, parentId, customType: "agent_tool_operation" }
		: { type: "message", id, parentId, message }) };
}
const user = (clientInputId?: string) => ({ role: "user", content: "u", ...(clientInputId === undefined ? {} : { clientInputId }) });
const assistant = (...calls: string[]) => ({ role: "assistant", content: calls.map((id) => ({ type: "toolCall", id, name: "edit", arguments: {} })) });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T03 continuation: accepted:false with duplicate:false is a refused continuation, not a duplicate success; the production deliverer keeps it pending", run: async (m) => {
		deepStrictEqual(await deliver(m, engine({ resume: () => ({ accepted: false, duplicate: false }) }), ledger()), { state: "continuation_refused", continuationId: "cont-1" });
		const refusedRun = production(m, scripted({ "zgw.agent_tool_inspect": HELD, "zgw.agent_tool_resume": { accepted: false, duplicate: false } }));
		deepStrictEqual(await refusedRun.deliver(), { state: "continuation_refused", continuationId: "cont-1" });
		deepStrictEqual(refusedRun.continued, []);
		// An admission and the engine's repeat of it both continue the work and are recorded once each; a duplicate is no refusal.
		deepStrictEqual(await deliver(m, engine({ resume: () => ({ accepted: false, duplicate: true }) }), ledger()), { state: "duplicate", continuationId: "cont-1" });
		for (const answer of [{ disposition: "started", clientInputId: "cont-1" }, { accepted: false, duplicate: true }]) {
			const run = production(m, scripted({ "zgw.agent_tool_inspect": HELD, "zgw.agent_tool_resume": answer }));
			strictEqual((await run.deliver()).state, "disposition" in answer ? "resumed" : "duplicate");
			deepStrictEqual(run.continued, ["cont-1"]);
		}
		// A collaboration request only stores the owner outcome: its continuation belongs to the 292 dispatcher, never to a resume here.
		const collaboration = engine();
		deepStrictEqual(await m.delivery.deliverGrantedOperation({ engine: collaboration.port, ledger: ledger().port }, { invocationId: "inv-1", operationId: "agent-op:call_1",
			generation: 1, collaboration: true, binding: BINDING }), { state: "stored", continuationId: "cont-1" });
		deepStrictEqual(collaboration.log, ["inspect", "policy", "execute"]);
	} },
	{ name: "T03 continuation: only an admission of this exact continuation id counts; another id, no answer or a bare refusal is never an acceptance", run: (m) => {
		const answer = (value: unknown) => { try { return m.delivery.resumeAnswer(value, "cont-1"); } catch (error) { return error instanceof Error ? error.message : String(error); } };
		deepStrictEqual(answer({ disposition: "started", clientInputId: "cont-1", admission: { clientMessageId: "cont-1", state: "running" } }), { accepted: true, duplicate: false });
		deepStrictEqual(answer({ accepted: false, duplicate: true, admission: { clientMessageId: "cont-1", state: "completed" } }), { accepted: false, duplicate: true });
		deepStrictEqual(answer({ accepted: true, duplicate: false }), { accepted: true, duplicate: false });
		deepStrictEqual(answer({ accepted: false, duplicate: false }), { accepted: false, duplicate: false });
		strictEqual(answer({ disposition: "started", admission: { clientMessageId: "cont-2" } }), "agent_tool_resume_admission_mismatch");
		strictEqual(answer({ accepted: false, duplicate: true, admission: { clientMessageId: "cont-2" } }), "agent_tool_resume_admission_mismatch");
		strictEqual(answer({ disposition: "queued", clientInputId: "cont-2" }), "agent_tool_resume_admission_mismatch");
		strictEqual(answer(null), "agent_tool_resume_answer_invalid");
		strictEqual(answer({}), "agent_tool_resume_answer_invalid");
	} },
	{ name: "T03 fail closed: an answer that is not an inspection refuses the delivery before the policy, reserve and start", run: async (m) => {
		const answers: [string, unknown][] = [["empty", {}], ["session only", { sessionId: "durable-1" }], ["state only", { state: "held" }],
			["unknown state", { ...HELD, state: "running" }], ["no branch flag", { ...HELD, onBranch: "yes" }], ["null", null],
			["no tool call", { ...HELD, toolCallId: undefined }]];
		for (const [label, answer] of answers) {
			const e = engine({ inspect: () => answer });
			const l = ledger();
			deepStrictEqual(await deliver(m, e, l), refused("inspection_invalid"), label);
			deepStrictEqual([e.log, l.log, e.expectations], [["inspect"], [], []], label);
		}
		// The production path: an engine whose inspect answers nothing it can classify starts nothing either.
		const blind = production(m, scripted({}));
		deepStrictEqual(await blind.deliver(), refused("inspection_invalid"));
		deepStrictEqual([blind.steps, blind.continued], [[], []]);
		// A port without inspect or a delivery without its binding throws before any ledger step or execution: nothing is skipped.
		const noInspect = engine();
		const noInspectLedger = ledger();
		await rejects(m.delivery.deliverGrantedOperation({ engine: { ...noInspect.port, inspect: undefined } as never, ledger: noInspectLedger.port },
			{ invocationId: "inv-1", operationId: "agent-op:call_1", generation: 1, collaboration: false, binding: BINDING }));
		deepStrictEqual([noInspect.log, noInspectLedger.log], [[], []]);
		const noBinding = engine();
		const noBindingLedger = ledger();
		await rejects(m.delivery.deliverGrantedOperation({ engine: noBinding.port, ledger: noBindingLedger.port },
			{ invocationId: "inv-1", operationId: "agent-op:call_1", generation: 1, collaboration: false } as never));
		deepStrictEqual([noBinding.log, noBindingLedger.log, noBinding.expectations], [["inspect"], [], []]);
		// No request row for the invocation: the deliverer refuses without asking the engine.
		const asked: string[] = [];
		const missing = production(m, async (type, params) => { asked.push(type); return scripted({})(type, params); }, null);
		deepStrictEqual(await missing.deliver(), { state: "not_deliverable", reason: "invocation_not_found" });
		deepStrictEqual(asked, []);
	} },
	{ name: "T03 binding: another session, operation, tool call, branch or input is a typed refusal; nothing starts", run: async (m) => {
		const good = engine();
		const okLedger = ledger();
		strictEqual((await deliver(m, good, okLedger)).state, "resumed");
		deepStrictEqual(good.log, ["inspect", "policy", "execute", "resume"]);
		deepStrictEqual(okLedger.log, ["bind:input-u1", "ack", "reserve", "start", "result"]);
		deepStrictEqual(good.expectations, [EXPECT_U1]);
		const cases: [Record<string, unknown>, string][] = [
			[{ sessionId: "durable-2" }, "session_mismatch"], [{ state: "unknown", origin: null, onBranch: false }, "operation_unknown"],
			[{ toolCallId: "call_2" }, "tool_call_mismatch"], [{ operationId: "agent-op:call_2" }, "tool_call_mismatch"],
			[{ onBranch: false }, "branch_mismatch"],
			[{ input: { ...ARGS, path: "b.md" } }, "args_mismatch"], [{ input: null }, "args_mismatch"],
		];
		for (const [change, reason] of cases) {
			const e = engine({ inspect: () => ({ ...HELD, ...change }) });
			const l = ledger();
			deepStrictEqual(await deliver(m, e, l), refused(reason), reason);
			deepStrictEqual([e.log, l.log], [["inspect"], []], reason);
		}
		// A session that holds no such call answers only its own id and state unknown: still another session first.
		deepStrictEqual(await deliver(m, engine({ inspect: () => ({ operationId: "agent-op:call_1", sessionId: "durable-1", onBranch: false, origin: null, state: "unknown" }) }), ledger()),
			refused("operation_unknown"));
		deepStrictEqual(await deliver(m, engine({ inspect: () => ({ operationId: "agent-op:call_1", sessionId: "durable-9", onBranch: false, origin: null, state: "unknown" }) }), ledger()),
			refused("session_mismatch"));
	} },
	{ name: "T03 binding: the engine-recorded input must be a native id the card is bound to or can bind; any other input starts nothing", run: async (m) => {
		const bound = engine();
		const boundLedger = ledger();
		strictEqual((await deliver(m, bound, boundLedger, { ...BINDING, originClientInputId: "input-u1" })).state, "resumed");
		deepStrictEqual([bound.expectations, boundLedger.log[0]], [[EXPECT_U1], "ack"]);
		const other = engine();
		const otherLedger = ledger();
		deepStrictEqual(await deliver(m, other, otherLedger, { ...BINDING, originClientInputId: "input-u2" }), refused("origin_mismatch"));
		deepStrictEqual([other.log, otherLedger.log], [["inspect"], []]);
		const unmapped = ledger("ready", () => false);
		deepStrictEqual(await deliver(m, engine(), unmapped), refused("origin_mismatch"));
		deepStrictEqual(unmapped.log, ["bind:input-u1"]);
		const anonymous = ledger();
		deepStrictEqual(await deliver(m, engine({ inspect: () => ({ ...HELD, origin: null }) }), anonymous), refused("origin_unknown"));
		deepStrictEqual(anonymous.log, []);
		// A turn whose input carried no native id proves only the user entry: there is no input to bind, so nothing starts.
		for (const binding of [BINDING, { ...BINDING, originClientInputId: "input-u1" }]) {
			const unnamed = engine({ inspect: () => ({ ...HELD, origin: { userEntryId: "u1", assistantEntryId: "a1" } }) });
			const unnamedLedger = ledger();
			deepStrictEqual(await deliver(m, unnamed, unnamedLedger, binding), refused("origin_unbound"));
			deepStrictEqual([unnamed.log, unnamedLedger.log], [["inspect"], []]);
		}
		deepStrictEqual(await deliver(m, engine({ inspect: () => ({ ...HELD, origin: { clientInputId: 7, userEntryId: "u1", assistantEntryId: "a1" } }) }), ledger()), refused("origin_unbound"));
	} },
	{ name: "T03 binding: a held call matches only its own card input; a zgw_tool_request card matches only its own held status call", run: (m) => {
		strictEqual(m.delivery.heldInputMatches({ toolName: "edit", input: { b: 1, a: [1, 2] } }, { toolName: "edit", args: { a: [1, 2], b: 1 } }), true);
		strictEqual(m.delivery.heldInputMatches({ toolName: "edit", input: { a: [2, 1] } }, { toolName: "edit", args: { a: [1, 2] } }), false);
		strictEqual(m.delivery.heldInputMatches({ toolName: "zgw_tool_status", input: { tool: "webfetch" } }, { toolName: "webfetch", args: { tool: "webfetch", operation: "fetch", reason: "r" } }), true);
		strictEqual(m.delivery.heldInputMatches({ toolName: "zgw_tool_status", input: { tool: "webfetch" } }, { toolName: "web_search", args: { tool: "webfetch", operation: "fetch" } }), false);
		strictEqual(m.delivery.heldInputMatches({ toolName: "zgw_tool_status", input: { tool: "webfetch", extra: 1 } }, { toolName: "webfetch", args: { tool: "webfetch" } }), false);
		strictEqual(m.delivery.heldInputMatches({ toolName: "write", input: { tool: "webfetch" } }, { toolName: "webfetch", args: { tool: "webfetch", operation: "fetch" } }), false);
	} },
	{ name: "T03 store: one logical call of one durable session is one request even after a newer owner message; other args conflict", run: (m) => withWorld(ledgerModules(m), (t) => {
		const base = { agentId: "agent-a", convId: "agent-conv", originKind: "user" as const, durableSessionId: "durable-1", logicalCallId: "agent-op:call_7",
			sourceToolCallId: "call_7", toolKey: TOOL_KEY, operation: "write", args: ARGS, scope: null };
		const first = t.store.createAgentToolRequest({ ...base, originInputSeq: 1 });
		const later = t.store.createAgentToolRequest({ ...base, originInputSeq: 5 });
		strictEqual(later.id, first.id);
		strictEqual(t.count("agent_tool_requests"), 1);
		strictEqual(code(m, () => t.store.createAgentToolRequest({ ...base, originInputSeq: 9, args: { ...ARGS, path: "b.md" } })), "args_conflict");
		for (const change of [{ toolKey: { ...TOOL_KEY, registrationDigest: "e".repeat(64) } }, { operation: "read" }, { scope: { paths: ["a.md"] } }])
			strictEqual(code(m, () => t.store.createAgentToolRequest({ ...base, originInputSeq: 9, ...change })), "args_conflict", JSON.stringify(change));
		// Another durable session holds another engine operation of the same id: its own request.
		ok(t.store.createAgentToolRequest({ ...base, originInputSeq: 5, durableSessionId: "durable-2" }).id !== first.id);
	}) },
	{ name: "T03 store: bindOrigin maps the native id to the owner's message or a continuation's origin; an unmapped, missing or other id is refused and nothing changes", run: (m) => withWorld(ledgerModules(m), (t) => {
		const u1 = ownerInput(t.store, "input-u1");
		const u2 = ownerInput(t.store, "input-u2");
		peerInput(t.store, "input-peer");
		strictEqual(t.store.toolPermissions.inputSeqOf("agent-conv", "input-u1"), u1);
		strictEqual(t.store.toolPermissions.inputSeqOf("other-conv", "input-u1"), null);
		strictEqual(t.store.toolPermissions.inputSeqOf("agent-conv", "input-x"), null);
		strictEqual(t.store.toolPermissions.inputSeqOf("agent-conv", "input-peer"), null);
		// A reply to a request this conversation started at the root continues the owner message its admission recorded; a reply that
		// executes a parent request, one not admitted, or another direction is no owner input.
		replyInput(t.store, "input-reply", { root: true, admitted: u1 });
		replyInput(t.store, "input-reply-child", { root: false, admitted: u1 });
		replyInput(t.store, "input-reply-queued", { root: true, admitted: null });
		replyInput(t.store, "input-reply-request", { root: true, admitted: u1, direction: "request" });
		// A reply admitted before any owner message (revision 0) and a malformed owner record (message_seq not a number) map to no owner input.
		replyInput(t.store, "input-reply-before-owner", { root: true, admitted: 0 });
		t.store.appendEvent("agent-conv", "main.input", { origin: "user", input_ref: { message_seq: String(u1) }, input_id: "input-malformed", wire_message: "m", native_identity: true });
		strictEqual(t.store.toolPermissions.inputSeqOf("agent-conv", "input-reply"), u1);
		strictEqual(t.store.toolPermissions.inputSeqOf("other-conv", "input-reply"), null);
		for (const id of ["input-reply-child", "input-reply-queued", "input-reply-request", "input-reply-before-owner", "input-malformed"])
			strictEqual(t.store.toolPermissions.inputSeqOf("agent-conv", id), null, id);
		const allowOf = (req: { decisionId: string; proposalDigest: string }) =>
			t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as never, OWNER).result!.invocationId!;
		// A legacy unbound card (an earlier gateway kept the latest owner message, U2): an id this conversation cannot map is refused.
		const legacy = t.request({ originInputSeq: u2, logicalCallId: "agent-op:call_0", sourceToolCallId: "call_0", args: { path: "notes/0.md" } });
		const legacyInvocation = allowOf(legacy);
		for (const id of ["input-x", "input-peer"]) {
			strictEqual(t.store.toolPermissions.bindOrigin(legacyInvocation, id), false, id);
			deepStrictEqual(originRow(t.store, legacy.id), { origin_input_seq: u2, origin_client_input_id: null }, id);
		}
		strictEqual(t.store.toolPermissions.deliveryTarget(legacyInvocation)!.binding.originClientInputId, null);
		const req = t.request({ originInputSeq: u2, logicalCallId: "agent-op:call_1", sourceToolCallId: "call_1" });
		const invocationId = allowOf(req);
		strictEqual(t.store.toolPermissions.bindOrigin("missing-invocation", "input-u1"), false);
		strictEqual(t.store.toolPermissions.bindOrigin(invocationId, "input-u1"), true);
		deepStrictEqual(originRow(t.store, req.id), { origin_input_seq: u1, origin_client_input_id: "input-u1" });
		strictEqual(t.store.toolPermissions.bindOrigin(invocationId, "input-u1"), true);
		strictEqual(t.store.toolPermissions.bindOrigin(invocationId, "input-u2"), false);
		deepStrictEqual(originRow(t.store, req.id), { origin_input_seq: u1, origin_client_input_id: "input-u1" });
		// The work the continuation of that call started keeps U1 as its origin.
		t.store.toolPermissions.reserve(invocationId, 4);
		t.store.toolPermissions.start(invocationId, 4);
		const { continuationId } = t.store.toolPermissions.result(invocationId, 4, { state: "succeeded", resultRef: "sha256:r" });
		strictEqual(t.store.toolPermissions.inputSeqOf("agent-conv", continuationId), u1);
		const next = t.request({ originInputSeq: u2, logicalCallId: "agent-op:call_2", sourceToolCallId: "call_2", args: { path: "notes/b.md" } });
		strictEqual(t.store.toolPermissions.bindOrigin(allowOf(next), continuationId), true);
		deepStrictEqual(originRow(t.store, next.id), { origin_input_seq: u1, origin_client_input_id: continuationId });
		// The same call id in another durable session is another request; it cannot take a message that request already holds.
		const sibling = t.request({ originInputSeq: u2, durableSessionId: "durable-2", logicalCallId: "agent-op:call_1", sourceToolCallId: "call_1" });
		const siblingInvocation = allowOf(sibling);
		strictEqual(t.store.toolPermissions.bindOrigin(siblingInvocation, "input-u1"), false);
		strictEqual(t.store.toolPermissions.bindOrigin(siblingInvocation, "input-u2"), true);
	}) },
	{ name: "T03 store: deliveryTarget carries the request's binding; continued records the exact admitted id once", run: (m) => withWorld(ledgerModules(m), (t) => {
		const u1 = ownerInput(t.store, "input-u1");
		const req = t.request({ originInputSeq: u1, originClientInputId: "input-u1", logicalCallId: "agent-op:call_3", sourceToolCallId: "call_3", args: ARGS });
		const invocationId = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as never, OWNER).result!.invocationId!;
		deepStrictEqual(t.store.toolPermissions.deliveryTarget(invocationId), { invocationId, operationId: "agent-op:call_3", agentId: "agent-a", convId: "agent-conv",
			durableSessionId: "durable-1", collaboration: false, binding: { toolCallId: "call_3", toolName: "read", args: ARGS, durableSessionId: "durable-1", originClientInputId: "input-u1" } });
		strictEqual(t.store.toolPermissions.deliveryTarget("missing"), null);
		t.store.toolPermissions.reserve(invocationId, 2);
		t.store.toolPermissions.start(invocationId, 2);
		const { continuationId } = t.store.toolPermissions.result(invocationId, 2, { state: "succeeded", resultRef: "sha256:r" });
		deepStrictEqual(t.store.toolPermissions.continuation(invocationId), { id: continuationId, state: "queued", originInputSeq: u1, admittedInputId: null });
		strictEqual(t.store.toolPermissions.continued(continuationId), true);
		strictEqual(t.store.toolPermissions.continued(continuationId), false);
		deepStrictEqual(t.store.toolPermissions.continuation(invocationId), { id: continuationId, state: "continued", originInputSeq: u1, admittedInputId: continuationId });
		ok(!t.store.toolPermissions.readyInvocations("agent-conv").includes(invocationId));
	}) },
	{ name: "T03 route: an owner card binds the signed native input when it is this conversation's owner input; any other input makes no card", run: async (m) => {
		const { AgentToolBindings, AgentToolInternalApi } = await m.hub();
		await withWorld(ledgerModules(m), async (t) => {
			const u1 = ownerInput(t.store, "input-u1");
			ownerInput(t.store, "input-u2");
			peerInput(t.store, "input-peer");
			const bindings = new AgentToolBindings();
			const issued = bindings.bind({ role: "agent", agentId: "agent-b", convId: "agent-conv", convEpoch: 1, lifecycleEpoch: 1, sessionPath: "/sessions/agent.jsonl",
				durableSessionId: "durable-b" }, () => true);
			const api = new AgentToolInternalApi({ store: t.store, resolver: bindings.resolver, omoToken: "t".repeat(32), changed: () => {}, policy: m.delivery.enginePolicy });
			const send = async (toolCallId: string, inputId: string) => {
				const bytes = new TextEncoder().encode(JSON.stringify({ toolKey: TOOL_KEY, operation: "write", args: { path: toolCallId }, scope: null }));
				const identity = { ...issued.identity, inputId, toolCallId, logicalCallId: `agent-tool:${toolCallId}`, activationId: null };
				const content = { nonce: randomBytes(32).toString("hex"), bodySha256: m.managedCall.managedCallBodyDigest(bytes) };
				const mac = m.managedCall.managedCallSignature({ identity, secret: createSecretKey(Buffer.from(issued.secret, "hex")) },
					{ method: "POST", route: "/internal/agent-tools/request", operation: "agent_tool.request", body: bytes }, content);
				const response = await api.handle(new Request("http://127.0.0.1:8700/internal/agent-tools/request", { method: "POST", body: bytes, headers: {
					authorization: `Bearer ${"t".repeat(32)}`, "x-zigmini-managed-call": Buffer.from(JSON.stringify({ version: 1, identity, ...content, mac })).toString("base64") } }), true);
				const body = await response.json() as { decisionId?: unknown; error?: unknown };
				if (response.status !== 200) return { status: response.status, error: body.error };
				return db(t.store).query<{ origin_input_seq: number; origin_client_input_id: string | null }, [string]>(
					"SELECT origin_input_seq, origin_client_input_id FROM agent_tool_requests WHERE decision_id = ?").get(String(body.decisionId));
			};
			deepStrictEqual(await send("call_a", "input-u1"), { origin_input_seq: u1, origin_client_input_id: "input-u1" });
			// The reply run of a request the owner started: an owner card at the owner message that reply's admission continued.
			replyInput(t.store, "input-reply", { root: true, admitted: u1 });
			deepStrictEqual(await send("call_reply", "input-reply"), { origin_input_seq: u1, origin_client_input_id: "input-reply" });
			for (const inputId of ["agent-tool-input:call_b", "input-peer", "input-unknown"])
				deepStrictEqual(await send(`call_${inputId}`, inputId), { status: 409, error: "tool_request_origin_unknown" }, inputId);
			strictEqual(t.count("agent_tool_requests"), 2);
		});
	} },
	{ name: "T03 deny/cancel: a deny or a cancel answer creates no invocation, no grant and no continuation", run: (m) => withWorld(ledgerModules(m), (t) => {
		const denied = t.request();
		t.store.answerAgentToolDecision(denied.decisionId, { expectedRevision: t.store.getDecision(denied.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { toolGrant: { choice: "deny", proposalDigest: denied.proposalDigest } } } as never, OWNER);
		const cancelled = t.request();
		t.store.answerAgentToolDecision(cancelled.decisionId, { expectedRevision: t.store.getDecision(cancelled.decisionId)!.revision, submissionId: crypto.randomUUID(),
			mode: "answer", response: { cancelled: true } } as never, OWNER);
		deepStrictEqual([t.count("agent_tool_invocations"), t.count("agent_tool_grants"), t.count("agent_tool_continuations")], [0, 0, 0]);
		deepStrictEqual([t.store.toolPermissions.requestByDecision(denied.decisionId)!.state, t.store.toolPermissions.requestByDecision(cancelled.decisionId)!.state], ["denied", "cancelled"]);
	}) },
	{ name: "T03 redelivery: a stored result is re-delivered only to the request's durable session (the engine refuses another one); nothing runs again", run: async (m) => {
		const again = engine();
		const againLedger = ledger("succeeded");
		deepStrictEqual(await deliver(m, again, againLedger), { state: "resumed", continuationId: "cont-1" });
		deepStrictEqual([again.log, again.resumes, againLedger.log], [["resume"], [{ sessionId: "durable-1" }], ["result"]]);
		const first = engine();
		await deliver(m, first, ledger());
		deepStrictEqual(first.resumes, [{ sessionId: "durable-1" }]);
		const sent: Record<string, unknown>[] = [];
		const commands = m.delivery.engineCommands(async (type, params) => { sent.push({ type, ...params }); return type === "zgw.agent_tool_resume" ? { accepted: true, duplicate: false } : {}; });
		await commands.resume("op", "c-1", { sessionId: "durable-1" });
		await commands.execute("op", EXPECT_U1);
		await commands.inspect("op");
		deepStrictEqual(sent, [{ type: "zgw.agent_tool_resume", operationId: "op", continuationId: "c-1", expect: { sessionId: "durable-1" } },
			{ type: "zgw.agent_tool_execute", operationId: "op", expect: EXPECT_U1 }, { type: "zgw.agent_tool_inspect", operationId: "op" }]);
	} },
	{ name: "T03 bridge: the signed input is the native input id of the turn that made the call; an unnamed, ambiguous or missing call signs no input", run: async (m) => {
		const session = tree([["u1", null, user("input-u1")], ["a1", "u1", assistant("call_1", "call_9")], ["op1", "a1", null], ["r1", "op1", { role: "toolResult", toolCallId: "call_1" }],
			["u2", "r1", user("input-u2")], ["a2", "u2", assistant("call_2")], ["u3", "a2", user()], ["a3", "u3", assistant("call_3")],
			["a4", "a2", assistant("call_4")], ["a5", "a2", assistant("call_4")], ["a6", "missing-parent", assistant("call_6")],
			["a7", null, assistant("call_7")], ["a8", "r1", assistant("call_8")], ["c1", "c2", assistant("call_c")], ["c2", "c1", { role: "toolResult", toolCallId: "call_c" }]]);
		strictEqual(await m.bridge.callInputId(session, "call_1"), "input-u1");
		strictEqual(await m.bridge.callInputId(session, "call_9"), "input-u1");
		strictEqual(await m.bridge.callInputId(session, "call_2"), "input-u2");
		strictEqual(await m.bridge.callInputId(session, "call_3"), null);
		strictEqual(await m.bridge.callInputId(session, "call_4"), null);
		strictEqual(await m.bridge.callInputId(session, "call_6"), null);
		// A call with no user message above it, a call after a tool result and a custom entry (the walk passes both), and a looping chain.
		strictEqual(await m.bridge.callInputId(session, "call_7"), null);
		strictEqual(await m.bridge.callInputId(session, "call_8"), "input-u1");
		strictEqual(await m.bridge.callInputId(session, "call_c"), null);
		strictEqual(await m.bridge.callInputId(session, "call_missing"), null);
		strictEqual(await m.bridge.callInputId({}, "call_1"), null);
		const asked: string[] = [];
		const binding = { context: (toolCallId: string, inputId: string, activationId?: string | null) => {
			asked.push(inputId);
			return { nativeInstance: session, identity: { toolCallId, inputId, activationId: activationId ?? null } } as never;
		} };
		strictEqual((await m.bridge.signedToolContext(binding, "call_2", null) as unknown as { identity: { inputId: string } }).identity.inputId, "input-u2");
		deepStrictEqual((await m.bridge.signedToolContext(binding, "call_3", "act-1") as unknown as { identity: unknown }).identity,
			{ toolCallId: "call_3", inputId: "agent-tool-input:call_3", activationId: "act-1" });
		strictEqual(await m.bridge.signedToolContext({ context: () => null }, "call_2", null), null);
		ok(asked.includes("input-u2"));
	} },
];
