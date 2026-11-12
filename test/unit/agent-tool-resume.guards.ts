import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Resume from "../../src/agent/tool-delivery.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for 294 item 5 (granted operation delivery and the 292 recipient check). The module is a parameter so
// the mutation run can use a mutated copy of src/.
export interface SrcModules {
	readonly store: typeof import("../../src/store.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
}
type Modules = typeof Resume & { readonly src: SrcModules };
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/tool-delivery.ts", anchor: "export function createAgentToolDeliverer(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "ackPolicy(durableSessionId: string, agentId: string, revision: number)" },
	{ file: "src/agent/tool-permissions.ts", anchor: "policyGrants(agentId: string)" },
	{ file: "src/agent/tool-permissions.ts", anchor: "deliveryTarget(invocationId: string)" },
	{ file: "src/agent/tool-permissions.ts", anchor: "readyInvocations(convId: string): string[] {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "if (ack && this.appliedRevision(", lines: 3 },
	{ file: "src/decisions.ts", anchor: "const invocationId = answered.fresh ? answered.result?.invocationId", lines: 5 },
	{ file: "src/agent/tool-delivery.ts", anchor: "export function enginePolicy(" },
	{ file: "src/agent/tool-delivery.ts", anchor: "export function authorizeRecipientTool(" },
	{ file: "src/agent/tool-delivery.ts", anchor: "export async function deliverGrantedOperation(" },
	{ file: "src/agent/tool-delivery.ts", anchor: "async function continueOnce(" },
	{ file: "src/agent/tool-delivery.ts", anchor: "export const agentToolOperationId", lines: 1 },
	{ file: "src/agent/tool-delivery.ts", anchor: "export function withSessionBaseline(" },
	{ file: "src/agent/tool-delivery.ts", anchor: "export function grantedOperations(" },
	{ file: "src/agent/tool-delivery.ts", anchor: "export async function pushSessionPolicy(" },
	{ file: "src/agent/tool-delivery.ts", anchor: "export function resumeAnswer(" },
];
export async function load(src: string, root: string): Promise<Modules> {
	const host = await import(join(src, "agent/tool-delivery.ts"));
	return { ...host, src: { store: await import(join(src, "store.ts")), decisions: await import(join(src, "decisions.ts")), tools: await import(join(src, "agent/tool-permissions.ts")) } };
}

type View = Parameters<Modules["enginePolicy"]>[0];
type Grant = Parameters<Modules["enginePolicy"]>[1][number];
type State = "ready" | "reserved" | "started" | "succeeded" | "failed" | "outcome_unknown" | "cancelled";

export const KEY = { sourceKind: "builtin", ownerId: "omo", originalName: "edit", registrationDigest: "d".repeat(64) } as const;
export const view = (over: Partial<View> = {}): View => ({ agentId: "agent-b", lifecycleEpoch: 1, accessState: "open", authorityEpoch: 2, policyRevision: 3, ...over });
export const grant = (over: Partial<Grant> = {}): Grant => ({
	id: "g1", agentId: "agent-b", incarnation: 1, authorityEpoch: 2, toolKey: KEY, operations: ["edit"], state: "active", revision: 1, ...over,
});

/** In-memory ledger with the item 4 state machine and call counters. */
export function fakeWorld(initial: State = "ready", options: { revokeBeforeStart?: boolean; engineState?: string; executeThrows?: boolean; ack?: number } = {}) {
	const calls = { execute: 0, resume: 0, policy: 0, ack: 0, result: 0, start: 0 };
	let state: State = initial;
	let generation = initial === "ready" ? 0 : 1;
	let resultRef: string | null = initial === "succeeded" ? "sha256:x" : null;
	const continuations = new Set<string>();
	let continuationId: string | null = initial === "succeeded" ? "cont-1" : null;
	let blocked = false;
	const ledger: Resume.AgentToolLedgerPort = {
		invocation: () => ({ state, agentId: "agent-b", executorGeneration: generation, resultRef }),
		policy: () => ({ view: view({ accessState: blocked ? "blocked" : "open" }), grants: blocked ? [] : [grant()] }),
		policyAck: () => { calls.ack++; },
		reserve: (_id, gen) => { if (state === "ready") { state = "reserved"; generation = gen; } },
		start: () => {
			calls.start++;
			if (options.revokeBeforeStart) { state = "cancelled"; return { state: "cancelled", reason: "grant_not_active" }; }
			state = "started";
			return { state: "started" };
		},
		result: (_id, gen, outcome) => {
			calls.result++;
			if (state === "started" && gen === generation) { state = outcome.state; resultRef = outcome.resultRef; continuationId = `cont-${calls.result}`; }
			return { continuationId: continuationId! };
		},
	};
	const engine: Resume.AgentToolEnginePort = {
		policy: async (p) => { calls.policy++; return { revision: options.ack ?? p.revision }; },
		execute: async () => {
			calls.execute++;
			if (options.executeThrows) throw new Error("transport_closed");
			return { executed: true, state: options.engineState ?? "succeeded", result: { content: [{ type: "text", text: "done" }] } };
		},
		resume: async (_op, id) => { calls.resume++; const fresh = !continuations.has(id); continuations.add(id); return { accepted: fresh, duplicate: !fresh }; },
	};
	return { ledger, engine, calls, block: () => { blocked = true; }, state: () => state };
}
const input = (collaboration = false) => ({ invocationId: "inv-1", operationId: "agent-op:call_1", generation: 7, collaboration });

const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:abc" } as const;
/** A real temp Store and DecisionService from the (possibly mutated) src copy. */
function ledger(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-agent-tool-resume-guard-"));
	const store = new m.src.store.Store(dir);
	store.createConversation("agent-conv", "agent");
	const service = new m.src.decisions.DecisionService(store, { liveBinding: () => undefined, sendLive: () => true, dispatchWork: async () => {},
		dispatchMain: async () => {}, reconcile: async () => {} }, () => {}, { onError: (error) => { throw error; } });
	let n = 0;
	const request = (over: Record<string, unknown> = {}) => store.createAgentToolRequest({ agentId: "agent-a", convId: "agent-conv", originInputSeq: 1, originKind: "user",
		durableSessionId: "durable-1", logicalCallId: `call-${++n}`, sourceToolCallId: `tc-${n}`, toolKey: KEY, operation: "edit", args: { n }, scope: { n }, ...over });
	const body = (decisionId: string, digest: string, choice: "allow" | "deny" = "allow", submissionId = crypto.randomUUID()) => ({
		expectedRevision: store.getDecision(decisionId)!.revision, submissionId, mode: "answer", response: { toolGrant: { choice, proposalDigest: digest } } });
	const allow = (over: Record<string, unknown> = {}) => {
		const req = request(over);
		return store.answerAgentToolDecision(req.decisionId, body(req.decisionId, req.proposalDigest) as never, OWNER).result!.invocationId!;
	};
	const close = () => { service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, service, request, body, allow, close };
}
async function withLedger(m: Modules, run: (t: ReturnType<typeof ledger>) => void | Promise<void>): Promise<void> {
	const t = ledger(m);
	try { await run(t); } finally { t.close(); }
}
/** Fake production ledger for the deliverer: records ACKs and the start ACK argument. */
function deliveryLedger(target: { collaboration: boolean } | null, ready: string[] = []) {
	const seen = { ack: [] as unknown[][], startAck: [] as unknown[], ready: 0, continued: [] as string[] };
	const w = fakeWorld();
	const led: Resume.DeliveryLedger = {
		deliveryTarget: (id) => target && { invocationId: id, operationId: `op-${id}`, agentId: "agent-b", convId: "conv-b", durableSessionId: "durable-b", collaboration: target.collaboration },
		readyInvocations: () => { seen.ready++; return ready; },
		invocation: (id) => w.ledger.invocation(id) as Resume.LedgerInvocation,
		policyGrants: () => ({ view: view(), grants: [grant()] }),
		ackPolicy: (...args) => { seen.ack.push(args); },
		reserve: (id, gen) => w.ledger.reserve(id, gen),
		start: (id, gen, ack) => { seen.startAck.push(ack); return w.ledger.start(id, gen) as { state: "started" }; },
		result: (id, gen, outcome) => w.ledger.result(id, gen, outcome) as { continuationId: string },
		continued: (id) => { seen.continued.push(id); return true; },
		staleStarted: () => [],
	};
	return { led, seen, w };
}
const engineFor = (calls: string[], hold?: Promise<void>) => async (type: string, params: Record<string, unknown>) => {
	calls.push(type);
	if (type === "zgw.agent_tool_policy") return { revision: (params.policy as { revision: number }).revision };
	if (type === "zgw.agent_tool_execute") { await hold; return { executed: true, state: "succeeded", result: { content: [] } }; }
	if (type === "zgw.agent_tool_resume") return { accepted: true, duplicate: false };
	return {};
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "D4: a bound delivery carries the tab before the execute and clears it after; the stored args are carried as the key", run: async (m) => {
		const { led } = deliveryLedger({ collaboration: false });
		const log: string[] = [];
		const engine = async (type: string, params: Record<string, unknown>) => {
			if (type === "extension_request" && params.name === "zgw.aside_target") {
				const data = params.data as { args: unknown; target: { handle: string } | null };
				log.push(`aside:${data.target === null ? "clear" : data.target.handle}:${JSON.stringify(data.args)}`);
				return { ok: true };
			}
			log.push(type);
			return engineFor([])(type, params);
		};
		const bound = { args: { operation: "read" }, target: { handle: "ash_1", kind: "borrowed" as const, host: "local", account: "u0", targetId: "T1",
			origin: "https://example.com", agentId: "agent-b", incarnation: 1, selectionSeq: 2 } };
		const out = await m.createAgentToolDeliverer({ ledger: led, engine: () => engine, generation: 3, target: () => bound }).deliver("inv-1");
		strictEqual(out.state, "resumed");
		deepStrictEqual(log, ['aside:ash_1:{"operation":"read"}', "zgw.agent_tool_policy", "extension_request", "zgw.agent_tool_execute", "zgw.agent_tool_resume",
			'aside:clear:{"operation":"read"}']);
	} },
	{ name: "D4: an unusable bound tab never starts the call and touches no engine; no bound tab delivers as before", run: async (m) => {
		const gone = deliveryLedger({ collaboration: false });
		const calls: string[] = [];
		deepStrictEqual(await m.createAgentToolDeliverer({ ledger: gone.led, engine: () => engineFor(calls), generation: 3, target: () => ({ unavailable: "target_closed" }) }).deliver("inv-1"),
			{ state: "not_deliverable", reason: "target_target_closed" });
		deepStrictEqual([calls.length, gone.w.state(), gone.seen.startAck.length, gone.seen.continued], [0, "ready", 0, []]);
		const plain = deliveryLedger({ collaboration: false });
		strictEqual((await m.createAgentToolDeliverer({ ledger: plain.led, engine: () => engineFor(calls), generation: 3, target: () => null }).deliver("inv-1")).state, "resumed");
		strictEqual(calls.includes("extension_request"), true);
		strictEqual(calls.filter((type) => type === "zgw.agent_tool_execute").length, 1);
	} },
	{ name: "D4: bound deliveries of one conversation run one at a time, and a failed clear keeps the delivery outcome", run: async (m) => {
		const { led } = deliveryLedger({ collaboration: false });
		const gate = Promise.withResolvers<void>();
		const log: string[] = [];
		let failClear = true;
		const engine = async (type: string, params: Record<string, unknown>) => {
			if (type === "extension_request" && params.name === "zgw.aside_target") {
				const data = params.data as { target: { handle: string } | null };
				log.push(data.target === null ? "clear" : `set:${data.target.handle}`);
				if (data.target === null && failClear) { failClear = false; throw new Error("clear_failed"); }
				return { ok: true };
			}
			if (type === "zgw.agent_tool_execute") { log.push("execute"); await gate.promise; }
			return engineFor([])(type, params);
		};
		const target = (handle: string) => ({ args: { operation: "read" }, target: { handle, kind: "borrowed" as const, host: "local", account: "u0", targetId: "T1",
			origin: "https://example.com", agentId: "agent-b", incarnation: 1, selectionSeq: 2 } });
		const d = m.createAgentToolDeliverer({ ledger: led, engine: () => engine, generation: 3, target: (id) => target(`ash_${id}`) });
		const first = d.deliver("a");
		const second = d.deliver("b");
		await Promise.resolve();
		gate.resolve();
		const [one, two] = await Promise.all([first, second]);
		strictEqual(one.state, "resumed");
		strictEqual(two.state === "resumed" || two.state === "duplicate", true);
		deepStrictEqual(log.slice(0, 4), ["set:ash_a", "execute", "clear", "set:ash_b"]);
	} },
	{ name: "policy pushes only the agent's active grants of the current epoch and incarnation", run: (m) => {
		const p = m.enginePolicy(view(), [grant(), grant({ id: "old-epoch", authorityEpoch: 1 }), grant({ id: "revoked", state: "revoked" }),
			grant({ id: "other-agent", agentId: "agent-a", toolKey: { ...KEY, originalName: "write" } }), grant({ id: "old-life", incarnation: 0, toolKey: { ...KEY, originalName: "bash" } })]);
		deepStrictEqual(p, { revision: 3, grants: [{ toolName: "edit", resources: [] }], missing: "hold" });
	} },
	{ name: "blocked access pushes no grant and refuses instead of holding", run: (m) => {
		deepStrictEqual(m.enginePolicy(view({ accessState: "blocked" }), [grant()]), { revision: 3, grants: [], missing: "deny" });
		deepStrictEqual(m.enginePolicy(view({ accessState: "blocked", policyRevision: 0 }), []), { revision: 1, grants: [], missing: "deny" });
		strictEqual(m.enginePolicy(view({ policyRevision: 0 }), []).revision, 1);
		strictEqual(m.enginePolicy(view({ policyRevision: 1 }), []).revision, 1);
	} },
	{ name: "an MCP grant names its owner and each granted inner operation", run: (m) => {
		const mcp = grant({ toolKey: { ...KEY, sourceKind: "mcp", ownerId: "mcp:fixture", originalName: "mcp_fixture_echo" }, operations: ["echo", "list"] });
		deepStrictEqual(m.enginePolicy(view(), [mcp]).grants, [
			{ toolName: "mcp_fixture_echo", owner: "mcp:fixture", operation: "echo", resources: [] }, { toolName: "mcp_fixture_echo", owner: "mcp:fixture", operation: "list", resources: [] }]);
	} },
	{ name: "recipient check: blocked and stale epoch deny before any grant is read", run: (m) => {
		const call = { recipientAgentId: "agent-b", toolKey: KEY, operation: "edit", authorityEpoch: 2 };
		deepStrictEqual(m.authorizeRecipientTool(view({ accessState: "blocked" }), [grant()], call), { decision: "deny", reason: "agent_access_blocked" });
		deepStrictEqual(m.authorizeRecipientTool(view({ authorityEpoch: 3 }), [grant({ authorityEpoch: 3 })], call), { decision: "deny", reason: "authority_epoch_mismatch" });
		deepStrictEqual(m.authorizeRecipientTool(view({ agentId: "agent-a" }), [grant()], call), { decision: "deny", reason: "agent_mismatch" });
		deepStrictEqual(m.authorizeRecipientTool(view(), [grant()], call), { decision: "allow", grantId: "g1", grantRevision: 1, authorityEpoch: 2 });
	} },
	{ name: "recipient check: a sender grant never transfers and the exact tool identity is required", run: (m) => {
		const call = { recipientAgentId: "agent-b", toolKey: KEY, operation: "edit", authorityEpoch: 2 };
		const sender = grant({ agentId: "agent-a" });
		deepStrictEqual(m.authorizeRecipientTool(view(), [sender], call), { decision: "deny", reason: "no_recipient_grant" });
		for (const other of [grant({ operations: ["read"] }), grant({ toolKey: { ...KEY, registrationDigest: "e".repeat(64) } }),
			grant({ toolKey: { ...KEY, ownerId: "x" } }), grant({ toolKey: { ...KEY, sourceKind: "mcp" } }), grant({ state: "suspended" }), grant({ incarnation: 2 })]) {
			deepStrictEqual(m.authorizeRecipientTool(view(), [other], call), { decision: "deny", reason: "no_recipient_grant" });
		}
	} },
	{ name: "delivery: ACK, start, one execute, one stored result, one resume", run: async (m) => {
		const w = fakeWorld();
		const out = await m.deliverGrantedOperation(w, input());
		deepStrictEqual(out, { state: "resumed", continuationId: "cont-1" });
		deepStrictEqual(w.calls, { execute: 1, resume: 1, policy: 1, ack: 1, result: 1, start: 1 });
		strictEqual(w.state(), "succeeded");
	} },
	{ name: "delivery again after success re-delivers the stored continuation and never executes", run: async (m) => {
		const w = fakeWorld();
		await m.deliverGrantedOperation(w, input());
		const again = await m.deliverGrantedOperation(w, input());
		deepStrictEqual(again, { state: "duplicate", continuationId: "cont-1" });
		strictEqual(w.calls.execute, 1);
		strictEqual(w.calls.policy, 1);
	} },
	{ name: "revocation committed before start gives zero executions", run: async (m) => {
		const w = fakeWorld("ready", { revokeBeforeStart: true });
		deepStrictEqual(await m.deliverGrantedOperation(w, input()), { state: "cancelled", reason: "grant_not_active" });
		strictEqual(w.calls.execute, 0);
		strictEqual(w.calls.resume, 0);
	} },
	{ name: "an unacknowledged policy revision never starts", run: async (m) => {
		const w = fakeWorld("ready", { ack: 2 });
		deepStrictEqual(await m.deliverGrantedOperation(w, input()), { state: "policy_unacknowledged", revision: 3 });
		deepStrictEqual([w.calls.ack, w.calls.start, w.calls.execute], [0, 0, 0]);
	} },
	{ name: "started without a result, a lost execute answer and engine unknown never retry or resume", run: async (m) => {
		const started = fakeWorld("started");
		deepStrictEqual(await m.deliverGrantedOperation(started, input()), { state: "outcome_unknown", reason: "started_without_result" });
		strictEqual(started.calls.execute + started.calls.policy, 0);
		const lost = fakeWorld("ready", { executeThrows: true });
		deepStrictEqual(await m.deliverGrantedOperation(lost, input()), { state: "outcome_unknown", reason: "execute_response_lost" });
		deepStrictEqual(await m.deliverGrantedOperation(lost, input()), { state: "outcome_unknown", reason: "started_without_result" });
		deepStrictEqual([lost.calls.execute, lost.calls.result, lost.calls.resume], [1, 0, 0]);
		const unknown = fakeWorld("ready", { engineState: "outcome_unknown" });
		deepStrictEqual(await m.deliverGrantedOperation(unknown, input()), { state: "outcome_unknown", reason: "engine_unknown" });
		strictEqual(unknown.state(), "outcome_unknown");
		deepStrictEqual(await m.deliverGrantedOperation(unknown, input()), { state: "not_deliverable", reason: "outcome_unknown" });
		deepStrictEqual([unknown.calls.execute, unknown.calls.resume], [1, 0]);
	} },
	{ name: "an engine refusal after start is stored as failed and the original work still continues once", run: async (m) => {
		const w = fakeWorld("ready", { engineState: "not_granted" });
		deepStrictEqual(await m.deliverGrantedOperation(w, input()), { state: "resumed", continuationId: "cont-1" });
		strictEqual(w.state(), "failed");
	} },
	{ name: "a collaboration request stores the outcome and never prompts (292 dispatcher owns it)", run: async (m) => {
		const w = fakeWorld();
		deepStrictEqual(await m.deliverGrantedOperation(w, input(true)), { state: "stored", continuationId: "cont-1" });
		deepStrictEqual(await m.deliverGrantedOperation(w, input(true)), { state: "stored", continuationId: "cont-1" });
		deepStrictEqual([w.calls.execute, w.calls.resume], [1, 0]);
	} },
	{ name: "production deliverer: a collaboration target is never run and touches no engine or ledger", run: async (m) => {
		const { led, seen } = deliveryLedger({ collaboration: true });
		const calls: string[] = [];
		const d = m.createAgentToolDeliverer({ ledger: led, engine: () => engineFor(calls), generation: 3 });
		deepStrictEqual(await d.deliver("inv-1"), { state: "collaboration_owned" });
		deepStrictEqual([calls.length, seen.ack.length, seen.startAck.length], [0, 0, 0]);
		deepStrictEqual(await m.createAgentToolDeliverer({ ledger: deliveryLedger(null).led, engine: () => engineFor(calls), generation: 3 }).deliver("x"),
			{ state: "not_deliverable", reason: "invocation_not_found" });
	} },
	{ name: "production deliverer: no live session keeps the execution ready; a live one persists the ACK for the target session", run: async (m) => {
		const idle = deliveryLedger({ collaboration: false });
		deepStrictEqual(await m.createAgentToolDeliverer({ ledger: idle.led, engine: () => null, generation: 3 }).deliver("inv-1"), { state: "engine_unavailable" });
		deepStrictEqual([idle.seen.ack.length, idle.w.state(), idle.seen.continued], [0, "ready", []]);
		const live = deliveryLedger({ collaboration: false });
		const calls: string[] = [];
		const out = await m.createAgentToolDeliverer({ ledger: live.led, engine: () => engineFor(calls), generation: 3 }).deliver("inv-1");
		strictEqual(out.state, "resumed");
		// C4: only an accepted (or duplicate) continuation is persisted as continued, exactly once per delivery.
		deepStrictEqual(live.seen.continued, [out.state === "resumed" ? out.continuationId : ""]);
		deepStrictEqual(live.seen.ack, [["durable-b", "agent-b", 3]]);
		deepStrictEqual(live.seen.startAck, [{ durableSessionId: "durable-b" }]);
		deepStrictEqual(calls.filter((type) => type === "zgw.agent_tool_execute"), ["zgw.agent_tool_execute"]);
	} },
	{ name: "production deliverer: a second trigger while one delivery runs is in_flight; ready delivery visits each id", run: async (m) => {
		const { led } = deliveryLedger({ collaboration: false }, ["a", "b"]);
		const gate = Promise.withResolvers<void>();
		const calls: string[] = [];
		const d = m.createAgentToolDeliverer({ ledger: led, engine: () => engineFor(calls, gate.promise), generation: 3 });
		const first = d.deliver("inv-1");
		deepStrictEqual(await d.deliver("inv-1"), { state: "in_flight" });
		gate.resolve();
		strictEqual((await first).state, "resumed");
		const readyRun = await m.createAgentToolDeliverer({ ledger: deliveryLedger({ collaboration: true }, ["a", "b"]).led, engine: () => engineFor(calls), generation: 3 }).deliverReady("conv-b");
		deepStrictEqual(readyRun, [{ state: "collaboration_owned" }, { state: "collaboration_owned" }]);
	} },
	{ name: "ledger: an ACK must equal the current revision and persists; start with the ACK requirement refuses otherwise", run: (m) => withLedger(m, (t) => {
		const id = t.allow();
		const rev = t.store.toolPermissions.policyGrants("agent-a").view.policyRevision;
		strictEqual(rev, 1);
		t.store.toolPermissions.reserve(id, 2);
		throws(() => t.store.toolPermissions.start(id, 2, { durableSessionId: "durable-1" }), /policy_conflict/);
		throws(() => t.store.toolPermissions.ackPolicy("durable-1", "agent-a", rev + 1), /policy_conflict/);
		throws(() => t.store.toolPermissions.ackPolicy("", "agent-a", rev), /policy_conflict/);
		strictEqual(t.store.toolPermissions.appliedRevision("durable-1", "agent-a"), null);
		deepStrictEqual(t.store.toolPermissions.ackPolicy("durable-1", "agent-a", rev), { revision: rev });
		strictEqual(t.store.toolPermissions.appliedRevision("durable-1", "agent-a"), rev);
		strictEqual(t.store.toolPermissions.appliedRevision("durable-1", "agent-z"), null);
		throws(() => t.store.toolPermissions.start(id, 2, { durableSessionId: "durable-other" }), /policy_conflict/);
		deepStrictEqual(t.store.toolPermissions.start(id, 2, { durableSessionId: "durable-1" }), { state: "started" });
		const next = t.allow();
		t.store.toolPermissions.reserve(next, 2);
		throws(() => t.store.toolPermissions.start(next, 2, { durableSessionId: "durable-1" }), /policy_conflict/);
		deepStrictEqual(t.store.toolPermissions.start(next, 2), { state: "started" });
	}) },
	{ name: "ledger: the policy read returns every active grant and no revoked one; targets and ready lists exclude collaboration", run: (m) => withLedger(m, (t) => {
		const ids = Array.from({ length: 53 }, () => t.allow());
		const first = t.store.toolPermissions.invocation(ids[0]!)!;
		t.store.toolPermissions.revokeGrant("agent-a", first.grantId!, { operationId: crypto.randomUUID(), expectedRevision: 1 }, OWNER);
		const { grants } = t.store.toolPermissions.policyGrants("agent-a");
		strictEqual(grants.length, 52);
		ok(grants.every((g) => g.state === "active" && g.agentId === "agent-a"));
		strictEqual(t.store.toolPermissions.policyGrants("agent-z").grants.length, 0);
		const collab = t.allow({ originKind: "agent_collaboration", collaborationRequestId: "c-1", activationId: "a-1" });
		deepStrictEqual(t.store.toolPermissions.deliveryTarget(collab), { invocationId: collab, operationId: "call-54", agentId: "agent-a", convId: "agent-conv",
			durableSessionId: "durable-1", collaboration: true });
		strictEqual(t.store.toolPermissions.deliveryTarget("missing"), null);
		const ready = t.store.toolPermissions.readyInvocations("agent-conv");
		deepStrictEqual(ready, ids.slice(1));
		ok(!ready.includes(collab));
	}) },
	{ name: "ledger: the ready list offers a reservation of a generation not live in this process and hides a live one", run: (m) => withLedger(m, (t) => {
		const reserved = t.allow();
		const ready = t.allow();
		t.store.toolPermissions.reserve(reserved, 2);
		deepStrictEqual(t.store.toolPermissions.readyInvocations("agent-conv"), [ready]);
		const nextProcess = new m.src.tools.AgentToolPermissionStore((t.store as unknown as { db: import("bun:sqlite").Database }).db);
		deepStrictEqual(nextProcess.readyInvocations("agent-conv"), [reserved, ready]);
	}) },
	{ name: "decision trigger: only a fresh allow reaches the listener, once", run: (m) => withLedger(m, async (t) => {
		const seen: string[] = [];
		t.service.useToolPrincipal(() => OWNER);
		t.service.useToolGranted((id) => { seen.push(id); });
		const post = (id: string, b: unknown) => t.service.handleHttp(new Request(`http://127.0.0.1:8700/api/decisions/${id}/answer`, { method: "POST", body: JSON.stringify(b) }));
		const req = t.request();
		const b = t.body(req.decisionId, req.proposalDigest);
		strictEqual((await post(req.decisionId, b)).status, 200);
		strictEqual((await post(req.decisionId, b)).status, 200);
		deepStrictEqual(seen, [t.store.toolPermissions.invocationByRequest(req.id)!.id]);
		const denied = t.request();
		strictEqual((await post(denied.decisionId, t.body(denied.decisionId, denied.proposalDigest, "deny"))).status, 200);
		strictEqual(seen.length, 1);
	}) },
	{ name: "D2: the engine operation id of a held call is agent-op:<toolCallId>", run: (m) => {
		strictEqual(m.agentToolOperationId("call_1"), "agent-op:call_1");
	} },
	{ name: "D2: the session baseline adds ask, attachment read, the collaboration and the permission tools to a holding policy, never to a blocked one", run: async (m) => {
		const sent: unknown[] = [];
		const engine = m.engineCommands(async (type, params) => { if (type === "zgw.agent_tool_policy") sent.push(params.policy); return { revision: 3 }; });
		await engine.policy(m.enginePolicy(view(), [grant()]));
		await engine.policy(m.enginePolicy(view({ accessState: "blocked" }), [grant()]));
		deepStrictEqual(sent, [
			{ revision: 3, missing: "hold", grants: [{ toolName: "edit", resources: [] }, { toolName: "ask_user_question", resources: [] }, { toolName: "zgw_attachment_read", resources: [] },
				...["zgw_agent_request", "zgw_agent_result", "zgw_agent_requests", "zgw_agent_cancel", "zgw_agent_files", "zgw_tool_catalog", "zgw_tool_request", "zgw_tool_status"]
					.map((toolName) => ({ toolName, resources: [] }))] },
			{ revision: 3, missing: "deny", grants: [] },
		]);
	} },
	{ name: "D1: granted operations list each usable grant's operations by tool name and nothing when blocked", run: (m) => {
		const aside = { ...KEY, sourceKind: "gateway", ownerId: "gateway", originalName: "zgw_aside" };
		const grants = [grant({ toolKey: aside, operations: ["read"] }), grant({ id: "g2", toolKey: aside, operations: ["view", "read"] }),
			grant({ id: "old", toolKey: aside, operations: ["click"], authorityEpoch: 1 }), grant({ id: "rev", toolKey: aside, operations: ["fill"], state: "revoked" }),
			grant({ id: "other", agentId: "agent-a", operations: ["write"] })];
		deepStrictEqual(m.grantedOperations(view(), grants), { zgw_aside: ["read", "view"] });
		deepStrictEqual(m.grantedOperations(view({ accessState: "blocked" }), grants), {});
	} },
	{ name: "D2: a session open applies, ACKs and exposes the current policy; a legacy agent also allows its own tools; a wrong ACK records nothing", run: async (m) => {
		const acks: unknown[] = [], exposed: unknown[] = [], pushed: { readonly legacy?: unknown; readonly grants: readonly { readonly toolName: string }[] }[] = [];
		let mode: "legacy" | "managed" = "managed";
		let ackRevision = 3;
		const ledger = { mode: () => mode, policyGrants: () => ({ view: view(), grants: [grant()] }),
			ackPolicy: (session: string, agent: string, revision: number) => { acks.push([session, agent, revision]); } };
		const engine = { policy: async (policy: { readonly legacy?: unknown; readonly grants: readonly { readonly toolName: string }[] }) => { pushed.push(policy); return { revision: ackRevision }; }, execute: async () => ({ executed: false, state: "x" }),
			resume: async () => ({ accepted: false, duplicate: false }), expose: async (revision: number, names: readonly string[]) => { exposed.push([revision, names]); } };
		const input = { agentId: "agent-b", durableSessionId: "durable-b" };
		deepStrictEqual(await m.pushSessionPolicy({ ledger, engine }, input), { state: "applied", revision: 3 });
		deepStrictEqual(acks, [["durable-b", "agent-b", 3]]);
		deepStrictEqual(exposed, [[3, ["edit"]]]);
		ackRevision = 2;
		deepStrictEqual(await m.pushSessionPolicy({ ledger, engine }, input), { state: "policy_unacknowledged", revision: 3 });
		strictEqual(pushed[0]!.legacy, undefined);
		mode = "legacy";
		ackRevision = 3;
		deepStrictEqual(await m.pushSessionPolicy({ ledger, engine }, input), { state: "applied", revision: 3 });
		deepStrictEqual(pushed.at(-1)!.legacy, m.LEGACY_SESSION_TOOLS);
		// The legacy tools are allowed by the engine command, never exposed as granted schemas.
		deepStrictEqual([acks.length, exposed.at(-1)], [2, [3, ["edit"]]]);
		const sent: { readonly legacy?: unknown; readonly grants: readonly { readonly toolName: string }[] } = m.withSessionBaseline(pushed.at(-1) as never);
		deepStrictEqual([sent.legacy, ["read", "web_search", "zgw_tool_request"].every((name) => sent.grants.some((g) => g.toolName === name))], [undefined, true]);
	} },
	{ name: "C4: the engine's prompt admission of a continuation is a first resume; only its duplicate answer is a repeat", run: async (m) => {
		const answers: unknown[] = [{ disposition: "started", clientInputId: "c-1" }, { disposition: "queued", clientInputId: "c-1", admission: {} },
			{ operationId: "op", continuationId: "c-1", accepted: false, duplicate: true }, { accepted: true, duplicate: false }, {}, null, { accepted: false, duplicate: false }];
		const engine = m.engineCommands(async () => answers.shift());
		deepStrictEqual(await engine.resume("op", "c-1"), { accepted: true, duplicate: false });
		deepStrictEqual(await engine.resume("op", "c-1"), { accepted: true, duplicate: false });
		deepStrictEqual(await engine.resume("op", "c-1"), { accepted: false, duplicate: true });
		deepStrictEqual(await engine.resume("op", "c-1"), { accepted: true, duplicate: false });
		throws(() => m.resumeAnswer({}), /agent_tool_resume_answer_invalid/);
		throws(() => m.resumeAnswer(null), /agent_tool_resume_answer_invalid/);
		deepStrictEqual(m.resumeAnswer({ accepted: false, duplicate: false }), { accepted: false, duplicate: false });
	} },
	{ name: "cancelled and missing invocations are not delivered", run: async (m) => {
		const w = fakeWorld("cancelled");
		deepStrictEqual(await m.deliverGrantedOperation(w, input()), { state: "not_deliverable", reason: "cancelled" });
		const none = fakeWorld();
		none.ledger.invocation = () => null;
		deepStrictEqual(await m.deliverGrantedOperation(none, input()), { state: "not_deliverable", reason: "invocation_not_found" });
		strictEqual(w.calls.execute + none.calls.execute, 0);
	} },
];
