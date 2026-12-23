import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { createSecretKey, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import type { Guard } from "../fixtures/mutation.ts";
import type { CollaborationBinding, CollaborationGate } from "../../src/agent/collaboration-types.ts";
import type { ManagedCallIdentity } from "../../src/agent/managed-call.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Q-07 (292 x 294): a 294 grant card asked inside a collaboration execution holds that request (and its dependents)
// until the owner answers; the answer continues it exactly once. The modules are parameters so
// test/mutation/agent-collaboration-tool-permission.test.ts can run these guards against a mutated copy of src/ and the bridge file.

export async function load(src: string, root: string = join(src, "..")) {
	return {
		storage: await import(join(src, "store.ts")) as typeof import("../../src/store.ts"),
		hub: await import(join(src, "hub.ts")) as typeof import("../../src/hub.ts"),
		approvals: await import(join(src, "approvals.ts")) as typeof import("../../src/approvals.ts"),
		files: await import(join(src, "agent/files.ts")) as typeof import("../../src/agent/files.ts"),
		collaboration: await import(join(src, "agent/collaboration.ts")) as typeof import("../../src/agent/collaboration.ts"),
		decisions: await import(join(src, "decisions.ts")) as typeof import("../../src/decisions.ts"),
		tools: await import(join(src, "agent/tool-permissions.ts")) as typeof import("../../src/agent/tool-permissions.ts"),
		delivery: await import(join(src, "agent/tool-delivery.ts")) as typeof import("../../src/agent/tool-delivery.ts"),
		managedCall: await import(join(src, "agent/managed-call.ts")) as typeof import("../../src/agent/managed-call.ts"),
		bridge: await import(join(root, "host/omo-bridge/agent-tool-permissions.ts")) as typeof import("../../host/omo-bridge/agent-tool-permissions.ts"),
	};
}
type Modules = Awaited<ReturnType<typeof load>>;

const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:fixture" } as const;
const TOOL_KEY = { sourceKind: "extension", ownerId: "omo", originalName: "zgw_aside", registrationDigest: "d".repeat(64) } as const;
const TOKEN = "t".repeat(32);
const ORIGIN = "http://127.0.0.1:8700";

/**
 * A real Store, Hub (no engine), AgentCollaboration with the 294 authority provider and DecisionService. Agent `agentId` (a real definition)
 * (conversation "target", one owner message) executes request R from main; R has queued a child to "other-agent", and
 * main has queued an independent request to the same agent after it.
 */
async function withWorld(m: Modules, body: (w: Awaited<ReturnType<typeof build>>) => void | Promise<void>, ownerMessage = true): Promise<void> {
	const w = await build(m, ownerMessage);
	try { await body(w); } finally { await w.close(); }
}

export async function build(m: Modules, ownerMessage = true) {
	const root = mkdtempSync(join(tmpdir(), "zgw-collab-tool-"));
	const store = new m.storage.Store(join(root, "data"));
	const db = (store as unknown as { db: Database }).db;
	const gate: Extract<CollaborationGate, { mode: "authority" }> = { mode: "authority", assertAccess: () => undefined,
		access: m.tools.access, permissionOutcome: m.tools.permissionOutcome };
	const actor = (conv: string, agentId: string | null, owner = false): CollaborationBinding => {
		store.createConversation(conv, conv, agentId ?? undefined); store.setThread(conv, `session:${conv}`);
		const revision = owner ? store.appendEvent(conv, "message.user", { text: "OWNER" }).seq : 0;
		const binding: CollaborationBinding = { convId: conv, agentId, lifecycleEpoch: agentId ? store.ensureAgentLifecycle(agentId) : 1,
			inputId: `owner:${conv}`, activationId: null, ownerInputRevision: revision, sessionPath: `session:${conv}`, durableSessionId: `durable:${conv}`,
			gatewayGeneration: "generation:1", definitionSha: "definition" };
		store.recordAgentBinding(binding); return binding;
	};
	// The target agent has a real definition, so the Hub can open its session for an owner message (Q07-T8).
	const files = new m.files.AgentFileStore({ ZIGMINI_HOME: root });
	const agentId = files.create("---\nname: Agent\ndescription: Fixture\n---\nROLE_FIXTURE\n");
	const main = actor("main", null), target = actor("target", agentId, ownerMessage);
	actor("other", "other-agent");
	const enqueue = (from: CollaborationBinding, agent: string, key: string) => {
		const receipt = store.acceptAgentRequest({ toolCallId: key, targetAgentId: agent, kind: from.agentId === null ? "task" : "question", text: key, files: [] }, from, gate);
		const request = store.getAgentRequest(receipt.requestId), activation = store.agentActivations(receipt.requestId)[0];
		if (!request || !activation) throw new TypeError("fixture_request_missing");
		return { request, activation };
	};
	// R: admitted into the target's session and consumed (the native user entry is the consumption evidence).
	const parent = enqueue(main, agentId, "parent");
	const binding: CollaborationBinding = { ...target, inputId: parent.activation.inputId, activationId: parent.activation.id };
	const input = store.admitAgentInput({ activationId: parent.activation.id, activationRevision: parent.activation.revision, requestRevision: parent.request.revision,
		previousBinding: store.agentBinding("target"), wireMessage: "literal", nativeIdentity: true }, binding, gate);
	store.rebuildLedger("target", binding.sessionPath, binding.durableSessionId, [{ entryId: `entry:${binding.inputId}`, parentId: null, type: "message", role: "user",
		ts: null, stopReason: null, customType: null, notificationId: null, clientInputId: binding.inputId, text: "literal", data: null }], `entry:${binding.inputId}`);
	const entry = store.ledgerUser(binding.sessionPath, { clientInputId: binding.inputId });
	if (!entry) throw new TypeError("fixture_entry_missing");
	store.consumeMainInput(input, { entry, durableId: binding.durableSessionId });
	const child = enqueue(binding, "other-agent", "child");
	const independent = enqueue(main, "other-agent", "independent");
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60000), { name: "fake", transcribe: async () => "" },
		{ cwd: root, sessionDir: join(root, "sessions"), permissionPreset: "full-access", sttLanguage: "en", agents: files }, () => {});
	new m.collaboration.AgentCollaboration({ hub, store, files, authority: { mode: "authority", provider: gate } }, TOKEN);
	const service = new m.decisions.DecisionService(store, { liveBinding: () => undefined, sendLive: () => true, dispatchWork: async () => {},
		dispatchMain: async () => {}, reconcile: async () => {} }, () => {}, { onError: (error) => { throw error; } });
	service.useToolPrincipal(() => OWNER);
	hub.attachDecisions(service);
	const card = (over: { activationId?: string; collaborationRequestId?: string } = {}) => store.createCollaborationToolRequest({
		agentId, convId: "target", originKind: "agent_collaboration",
		collaborationRequestId: over.collaborationRequestId ?? parent.request.id, activationId: over.activationId ?? parent.activation.id,
		durableSessionId: binding.durableSessionId, logicalCallId: "agent-op:call_1", sourceToolCallId: "call_1", toolKey: TOOL_KEY,
		operation: "open_owned", args: { operation: "open_owned", url: "https://example.com" }, scope: null });
	const settle = () => {
		const active = store.getAgentActivation(parent.activation.id);
		if (!active) throw new TypeError("fixture_activation_missing");
		store.settleAgentActivation({ activationId: active.id, expectedRevision: active.revision, settlementId: "settled", ownedInFlight: 0, reconciled: true }, binding);
		store.appendEvent("target", "turn.completed", { source: m.storage.mainInputSource(JSON.parse(JSON.stringify(input.data))) });
	};
	const answer = async (decisionId: string, choice: "allow" | "deny", replay?: { submissionId: string; expectedRevision: number }) => {
		const record = store.toolPermissions.requestByDecision(decisionId);
		if (!record) throw new TypeError("fixture_card_missing");
		const sent = replay ?? { submissionId: crypto.randomUUID(), expectedRevision: store.getDecision(decisionId)!.revision };
		const response = await service.handleHttp(new Request(`${ORIGIN}/api/decisions/${decisionId}/answer`, { method: "POST",
			body: JSON.stringify({ expectedRevision: sent.expectedRevision, submissionId: sent.submissionId, mode: "answer",
				response: { toolGrant: { choice, proposalDigest: record.proposalDigest } } }) }));
		strictEqual(response.status, 200, await response.clone().text());
		return sent;
	};
	const continuations = () => store.agentActivations(parent.request.id).filter(a => a.direction === "owner_answer");
	const intents = () => store.eventsAfter("target", 0, -1).filter(e => e.type === "agent.collaboration.input" && typeof e.data === "object" && e.data !== null &&
		"origin" in e.data && e.data.origin === "agent_tool_permission");
	const blocked = () => store.eventsAfter("target", 0, -1).filter(e => e.type === "agent.collaboration.blocked");
	return { m, root, store, db, gate, agentId, main, target, binding, parent, child, independent, hub, service, card, settle, answer, continuations, intents, blocked,
		async close() {
			service.stop();
			await hub.onOmoStatus("disconnected");
			store.close();
			removeOwnedTemp(root);
		} };
}

/**
 * A signed /internal/agent-tools/request call of the target's session, as the bridge sends it. `inputId` is the native input of the
 * call's turn the bridge signs; the default names an input the gateway never recorded.
 */
async function signedRequest(m: Modules, api: InstanceType<Modules["hub"]["AgentToolInternalApi"]>, issued: { secret: string; identity: Omit<ManagedCallIdentity, "inputId" | "toolCallId" | "logicalCallId" | "activationId"> },
	toolCallId: string, activationId: string | null, extra: Record<string, unknown>, inputId = `agent-tool-input:${toolCallId}`) {
	const body = new TextEncoder().encode(JSON.stringify({ operation: "open_owned", toolKey: TOOL_KEY, args: { operation: "open_owned", url: "https://example.com" }, scope: null, ...extra }));
	const identity: ManagedCallIdentity = { ...issued.identity, inputId, toolCallId, logicalCallId: m.bridge.agentToolCall(toolCallId), activationId };
	const content = { nonce: randomBytes(32).toString("hex"), bodySha256: m.managedCall.managedCallBodyDigest(body) };
	const mac = m.managedCall.managedCallSignature({ identity, secret: createSecretKey(Buffer.from(issued.secret, "hex")) },
		{ method: "POST", route: m.bridge.AGENT_TOOL_ROUTES.request, operation: "agent_tool.request", body }, content);
	return await api.handle(new Request(`${ORIGIN}${m.bridge.AGENT_TOOL_ROUTES.request}`, { method: "POST", body, headers: { authorization: `Bearer ${TOKEN}`,
		"content-type": "application/json", "x-zigmini-managed-call": Buffer.from(JSON.stringify({ version: 1, identity, ...content, mac })).toString("base64") } }), true);
}

const linkOf = (db: Database, decisionId: string) =>
	db.query<{ request_id: string; activation_id: string; origin_input_seq: number }, [string]>("SELECT request_id, activation_id, origin_input_seq FROM agent_question_links WHERE decision_id = ?").get(decisionId);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "Q07-T1 a card asked inside a collaboration execution is linked to its request; the dependent child waits while the independent request runs", run: m => withWorld(m, (w) => {
		// Given: before the card, the child is next in FIFO order on the other agent.
		strictEqual(w.store.nextAgentInput("other")?.activation.id, w.child.activation.id);
		// When: the executing request asks a 294 tool grant card.
		const card = w.card();
		// Then: a 294 grant card (permission:false) with the collaboration origin, linked to that execution's input.
		const decision = w.store.getDecision(card.decisionId)!;
		deepStrictEqual([decision.permission, decision.status], [false, "pending"]);
		const executionInput = w.store.getAgentActivation(w.parent.activation.id)!.inputSeq;
		deepStrictEqual(w.db.query<{ origin_kind: string; collaboration_request_id: string; activation_id: string; origin_input_seq: number }, [string]>(
			"SELECT origin_kind, collaboration_request_id, activation_id, origin_input_seq FROM agent_tool_requests WHERE id = ?").get(card.id),
		{ origin_kind: "agent_collaboration", collaboration_request_id: w.parent.request.id, activation_id: w.parent.activation.id, origin_input_seq: executionInput });
		// The card's origin is the execution's input, not the owner's earlier message.
		ok(executionInput !== w.store.lastSeq("target", "message.user"));
		deepStrictEqual(linkOf(w.db, card.decisionId), { request_id: w.parent.request.id, activation_id: w.parent.activation.id, origin_input_seq: w.store.getAgentActivation(w.parent.activation.id)!.inputSeq });
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "waiting_owner");
		// And: the dependent child is held, the independent request is next.
		strictEqual(w.store.nextAgentInput("other")?.activation.id, w.independent.activation.id);
		// And: the same logical call asked again returns the same card and links nothing new.
		strictEqual(w.card().decisionId, card.decisionId);
		strictEqual(w.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM agent_question_links").get()?.n, 1);
	}) },
	{ name: "Q07-T2 a card naming another activation or another request is refused and records nothing", run: m => withWorld(m, (w) => {
		const before = w.store.getAgentRequest(w.parent.request.id)?.state;
		// When: the signed activation is not the conversation's current execution, or the request is not the one it executes.
		throws(() => w.card({ activationId: w.independent.activation.id }), { code: "tool_request_invalid" });
		throws(() => w.card({ collaborationRequestId: w.independent.request.id }), { code: "tool_request_invalid" });
		// Then: no card and no link exist, and the request keeps its state (it waits for its child, not for the owner).
		strictEqual(w.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM agent_tool_requests").get()?.n, 0);
		strictEqual(w.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM agent_question_links").get()?.n, 0);
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, before);
		strictEqual(before, "waiting_peer");
	}) },
	{ name: "Q07-T3 the owner's allow through the answer route continues the settled request exactly once", run: m => withWorld(m, async (w) => {
		// Given: the card is asked and the asking execution settled (its turn ended with permission_pending).
		const card = w.card();
		w.settle();
		strictEqual(w.continuations().length, 0);
		// When: the owner allows through POST /api/decisions/:id/answer, then the same submission is replayed.
		const submission = await w.answer(card.decisionId, "allow");
		await w.answer(card.decisionId, "allow", submission);
		w.hub.continueCollaborationPermission(card.decisionId);
		// Then: one owner_answer continuation carries the stored 294 outcome once; nothing was refused.
		const [continuation] = w.continuations();
		strictEqual(w.continuations().length, 1);
		strictEqual(continuation?.state, "queued");
		strictEqual(w.intents().length, 1);
		const outcome = w.store.collaborationPermissionOutcome(card.decisionId);
		deepStrictEqual(w.store.getEvent(continuation!.inputSeq)?.data, { origin: "agent_tool_permission", outcome });
		strictEqual(outcome?.outcome, "allowed");
		strictEqual(w.store.getDecision(card.decisionId)?.status, "closed");
		deepStrictEqual(w.blocked(), []);
		// And: only the owner's real answer released the dependent child, which is next again in FIFO order.
		strictEqual(w.store.nextAgentInput("other")?.activation.id, w.child.activation.id);
	}) },
	{ name: "Q07-T4 an answer that commits before the asking execution settles waits; the settle continues it once", run: m => withWorld(m, async (w) => {
		// Given: the owner answers while the asking execution is still running.
		const card = w.card();
		await w.answer(card.decisionId, "allow");
		// Then: nothing is dispatched or refused yet.
		deepStrictEqual([w.continuations().length, w.intents().length, w.blocked().length], [0, 0, 0]);
		// When: the execution settles and the Hub finalizes it (twice, as a replayed settle would).
		w.settle();
		w.hub["finalizeCollaboration"](w.parent.activation.id);
		w.hub["finalizeCollaboration"](w.parent.activation.id);
		// Then: exactly one continuation and no refusal.
		deepStrictEqual([w.continuations().length, w.intents().length, w.blocked().length], [1, 1, 0]);
		deepStrictEqual(w.store.collaborationPermissionDecisions(w.parent.activation.id), [card.decisionId]);
	}) },
	{ name: "Q07-T5 a deny continues the request with the denied outcome and does not end it", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		await w.answer(card.decisionId, "deny");
		const [continuation] = w.continuations();
		strictEqual(w.continuations().length, 1);
		strictEqual((w.store.getEvent(continuation!.inputSeq)?.data as { outcome: { outcome: string } }).outcome.outcome, "denied");
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "waiting_owner");
	}) },
	{ name: "Q07-T6 292 accepts only 294 card values: no native permission decision and no grant card without its purpose", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		const decisionId = card.decisionId;
		w.service.useToolAnswered(() => {});
		await w.answer(decisionId, "allow");
		const outcome = w.store.collaborationPermissionOutcome(decisionId)!;
		const binding = w.store.agentBinding("target")!;
		// When: the decision is turned into a native permission decision.
		w.db.query("UPDATE decisions SET permission = 1 WHERE id = ?").run(decisionId);
		throws(() => w.store.dispatchCollaborationPermission(outcome, binding, w.gate), { code: "permission_outcome_conflict" });
		w.db.query("UPDATE decisions SET permission = 0 WHERE id = ?").run(decisionId);
		// When: the decision loses its 294 grant purpose.
		w.db.query("UPDATE decision_purposes SET purpose = 'agent_tool_action' WHERE decision_id = ?").run(decisionId);
		throws(() => w.store.dispatchCollaborationPermission(outcome, binding, w.gate), { code: "permission_outcome_conflict" });
		w.db.query("UPDATE decision_purposes SET purpose = 'agent_tool_grant' WHERE decision_id = ?").run(decisionId);
		strictEqual(w.continuations().length, 0);
		// Then: the exact 294 values are accepted once.
		strictEqual(w.store.dispatchCollaborationPermission(outcome, binding, w.gate).direction, "owner_answer");
		strictEqual(w.continuations().length, 1);
	}) },
	{ name: "Q07-T7 an outcome whose origin is not the asking execution's input is refused, reported once and never dispatched", run: m => withWorld(m, async (w) => {
		// Given: an answered card whose stored outcome names another origin input than the execution that asked.
		const card = w.card();
		w.settle();
		w.service.useToolAnswered(() => {});
		await w.answer(card.decisionId, "allow");
		w.db.query("UPDATE agent_tool_outcomes SET data = json_set(data, '$.originInputSeq', json_extract(data, '$.originInputSeq') + 1) WHERE decision_id = ?").run(card.decisionId);
		// When: the Hub continues it.
		w.hub.continueCollaborationPermission(card.decisionId);
		// Then: 292 refuses it, reports it, and dispatches nothing.
		strictEqual(w.continuations().length, 0);
		deepStrictEqual(w.blocked().map(e => e.data), [{ code: "permission_outcome_conflict", decisionId: card.decisionId }]);
	}) },
	{ name: "Q07-T10 a target agent the owner never messaged gets a collaboration card at its execution input, and the allow continues it once", run: m => withWorld(m, async (w) => {
		// Given: the target conversation has no owner message at all.
		strictEqual(w.store.lastSeq("target", "message.user"), 0);
		// When: its collaboration execution asks a card.
		const card = w.card();
		const executionInput = w.store.getAgentActivation(w.parent.activation.id)!.inputSeq;
		// Then: the card exists, records the execution's input as its origin and holds the request; the independent request is next.
		strictEqual(w.db.query<{ origin_input_seq: number }, [string]>("SELECT origin_input_seq FROM agent_tool_requests WHERE id = ?").get(card.id)?.origin_input_seq, executionInput);
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "waiting_owner");
		strictEqual(w.store.nextAgentInput("other")?.activation.id, w.independent.activation.id);
		// When: the execution settles and the owner allows.
		w.settle();
		await w.answer(card.decisionId, "allow");
		// Then: the request continues exactly once with the stored outcome.
		deepStrictEqual([w.continuations().length, w.intents().length, w.blocked().length], [1, 1, 0]);
		strictEqual(w.store.collaborationPermissionOutcome(card.decisionId)?.originInputSeq, executionInput);
	}, false) },
	{ name: "Q07-T11 without any owner input the signed route records a collaboration card but refuses an owner card as origin unknown", run: m => withWorld(m, async (w) => {
		const bindings = new m.hub.AgentToolBindings();
		const issued = bindings.bind({ role: "agent", agentId: w.agentId, convId: "target", convEpoch: 1, lifecycleEpoch: w.binding.lifecycleEpoch,
			sessionPath: w.binding.sessionPath, durableSessionId: w.binding.durableSessionId }, () => true);
		const api = new m.hub.AgentToolInternalApi({ store: w.store, resolver: bindings.resolver, omoToken: TOKEN, changed: () => {}, policy: m.delivery.enginePolicy });
		// When: an owner call (no activation) arrives in a conversation without an owner message, so its signed input is no recorded owner input.
		const owner = await signedRequest(m, api, issued, "call_o", null, {});
		// Then: it makes no card (agent isolation todo 3: an owner card's origin is the call's recorded owner input, and there is none).
		strictEqual(owner.status, 409);
		deepStrictEqual(await owner.json(), { error: "tool_request_origin_unknown" });
		strictEqual(w.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM agent_tool_requests").get()?.n, 0);
		// When: the bound collaboration execution asks.
		const peer = await signedRequest(m, api, issued, "call_p", w.parent.activation.id, { collaborationRequestId: w.parent.request.id });
		// Then: its card is recorded at the execution input and linked to the request.
		strictEqual(peer.status, 200);
		const decisionId = (await peer.json() as { decisionId: string }).decisionId;
		strictEqual(w.db.query<{ origin_input_seq: number }, [string]>("SELECT origin_input_seq FROM agent_tool_requests WHERE decision_id = ?").get(decisionId)?.origin_input_seq,
			w.store.getAgentActivation(w.parent.activation.id)!.inputSeq);
		strictEqual(linkOf(w.db, decisionId)?.request_id, w.parent.request.id);
	}, false) },
	{ name: "Q07-T12 an owner message during the execution lets the answer queue once; the owner's allow resumes it after that owner turn", run: m => withWorld(m, async (w) => {
		// Given: the owner wrote to the agent while its collaboration turn ran, then the card was answered.
		w.store.appendEvent("target", "message.user", { text: "LATER" });
		const card = w.card();
		w.settle();
		await w.answer(card.decisionId, "allow");
		const [continuation] = w.continuations();
		ok(continuation);
		strictEqual(w.continuations().length, 1);
		// When: the continuation reaches admission under the newer owner input, after that owner input has no open turn.
		const request = w.store.getAgentRequest(w.parent.request.id)!;
		const fresh: CollaborationBinding = { ...w.binding, inputId: continuation.inputId, activationId: continuation.id, ownerInputRevision: w.store.lastSeq("target", "message.user") };
		// Then (todo 23, operator Q1 decision "park, then resume on allow"; this assertion was "refused" before that decision): the owner's
		// explicit allow after their message is consent, so the parked request resumes once; it never ran before the owner's input.
		w.store.admitAgentInput({ activationId: continuation.id, activationRevision: continuation.revision, requestRevision: request.revision,
			previousBinding: w.store.agentBinding("target"), wireMessage: "permission", nativeIdentity: true }, fresh, w.gate);
		strictEqual(w.store.getAgentActivation(continuation.id)?.state, "attempted");
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "running");
	}) },
	{ name: "Q07-T8 the signed request route records a collaboration card only for the bound activation and refuses a half-named call", run: m => withWorld(m, async (w) => {
		const bindings = new m.hub.AgentToolBindings();
		const issued = bindings.bind({ role: "agent", agentId: w.agentId, convId: "target", convEpoch: 1, lifecycleEpoch: w.binding.lifecycleEpoch,
			sessionPath: w.binding.sessionPath, durableSessionId: w.binding.durableSessionId }, () => true);
		const api = new m.hub.AgentToolInternalApi({ store: w.store, resolver: bindings.resolver, omoToken: TOKEN, changed: () => {}, policy: m.delivery.enginePolicy });
		const refused = async (response: Response) => { strictEqual(response.status, 400); deepStrictEqual(await response.json(), { error: "tool_request_invalid" }); };
		// When: an activation without its request, a request without an activation, or another activation is sent.
		await refused(await signedRequest(m, api, issued, "call_a", w.parent.activation.id, {}));
		await refused(await signedRequest(m, api, issued, "call_b", null, { collaborationRequestId: w.parent.request.id }));
		await refused(await signedRequest(m, api, issued, "call_c", w.independent.activation.id, { collaborationRequestId: w.independent.request.id }));
		strictEqual(w.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM agent_tool_requests").get()?.n, 0);
		// When: the bound activation names its request.
		const response = await signedRequest(m, api, issued, "call_d", w.parent.activation.id, { collaborationRequestId: w.parent.request.id });
		strictEqual(response.status, 200);
		const body = await response.json() as { state: string; decisionId: string };
		strictEqual(body.state, "permission_pending");
		// Then: the card is the collaboration card of that request, which now waits for the owner.
		strictEqual(linkOf(w.db, body.decisionId)?.request_id, w.parent.request.id);
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "waiting_owner");
		// And: once the execution settled, the owner writes to the agent through the Hub (Hub.sendText: message.user, then main.input with its input id).
		w.settle();
		const engine = { command: async (type: string) => type === "open_session" ? { sessionId: "rpc-1", state: { sessionId: "native-1", isStreaming: false } } : {}, send: () => {} };
		w.hub.attachOmo(engine as never);
		await w.hub.onOmoStatus("ready");
		await w.hub.sendText("target", "OWNER_LATER", { channel: "web", adapter: "test" }, "owner");
		const ownerInput = w.store.eventsAfter("target", 0, -1).filter(e => e.type === "main.input" && (e.data as { origin?: unknown }).origin === "user").at(-1);
		const { input_id: ownerInputId, input_ref: { message_seq: ownerMessageSeq } } = ownerInput!.data as { input_id: string; input_ref: { message_seq: number } };
		strictEqual(ownerMessageSeq, w.store.lastSeq("target", "message.user"));
		// When: an owner call (no activation, no request) is signed with that recorded owner input.
		const owner = await signedRequest(m, api, issued, "call_e", null, {}, ownerInputId);
		// Then: it is an owner card whose origin is that owner input.
		strictEqual(owner.status, 200);
		const ownerBody = await owner.json() as { state: string; decisionId: string };
		strictEqual(ownerBody.state, "permission_pending");
		const ownerCard = ownerBody.decisionId;
		strictEqual(linkOf(w.db, ownerCard), null);
		deepStrictEqual(w.db.query<{ origin_kind: string; origin_input_seq: number; origin_client_input_id: string }, [string]>(
			"SELECT origin_kind, origin_input_seq, origin_client_input_id FROM agent_tool_requests WHERE decision_id = ?").get(ownerCard),
		{ origin_kind: "user", origin_input_seq: ownerMessageSeq, origin_client_input_id: ownerInputId });
	}) },
	{ name: "Q07-T9 the session binding signs a collaboration call with its activation and an owner call with none", run: m => {
		const handlers = new Map<string, (data: unknown) => unknown>(), events = new Map<string, (event: unknown, ctx: { sessionManager: unknown }) => unknown>();
		const pi = { sessionContext: { zgw_agent: "agent", zgw_conv: "target" }, rpc: { handle: (name: string, handler: (data: unknown) => unknown) => { handlers.set(name, handler); } },
			on: (event: string, handler: (event: unknown, ctx: { sessionManager: unknown }) => unknown) => { events.set(event, handler); } };
		const binding = m.bridge.installAgentToolBinding(pi as unknown as Parameters<Modules["bridge"]["installAgentToolBinding"]>[0]);
		events.get("session_start")?.({}, { sessionManager: { getSessionId: () => "durable:target", getSessionFile: () => "session:target" } });
		const issued = new m.hub.AgentToolBindings().bind({ role: "agent", agentId: "agent", convId: "target", convEpoch: 1, lifecycleEpoch: 1,
			sessionPath: "session:target", durableSessionId: "durable:target" }, () => true);
		deepStrictEqual(handlers.get("zgw.agent_tool_bind")?.({ secret: issued.secret, identity: issued.identity }), { ok: true });
		const peer = binding.context("tc-1", "agent-tool-input:tc-1", "activation-1");
		ok(peer);
		deepStrictEqual([peer.identity.activationId, peer.identity.logicalCallId], ["activation-1", "agent-tool:tc-1"]);
		strictEqual(binding.context("tc-2", "agent-tool-input:tc-2")?.identity.activationId, null);
	} },
];

/** Hand-written source regressions the guards must kill; the mutation suite samples them with a fresh seed. */
export const TOOL_PERMISSION_MUTANTS: readonly { readonly id: string; readonly file: string; readonly anchor: string; readonly offset: number;
	readonly remove: string; readonly replace: string }[] = [
	{ id: "bridge-signs-null-activation", file: "host/omo-bridge/agent-tool-permissions.ts", anchor: "logicalCallId: agentToolCall(toolCallId), activationId });", offset: 0,
		remove: "activationId });", replace: "activationId: null });" },
	{ id: "route-accepts-half-named-call", file: "src/hub.ts", anchor: "if ((activationId !== null) !== agentToolText(collaborationRequestId))", offset: 0,
		remove: "(activationId !== null) !== agentToolText(collaborationRequestId)", replace: "false" },
	{ id: "route-skips-collaboration-link", file: "src/hub.ts", anchor: "if (activationId !== null && agentToolText(collaborationRequestId)) request = this.d.store.createCollaborationToolRequest(", offset: 0,
		remove: "activationId !== null && agentToolText(collaborationRequestId)", replace: "false" },
	{ id: "store-skips-link", file: "src/store.ts", anchor: "this.linkAgentDecision(request.decisionId, activation.id);", offset: 0,
		remove: "this.linkAgentDecision(request.decisionId, activation.id);", replace: "void activation;" },
	{ id: "store-trusts-signed-activation", file: "src/store.ts", anchor: "if (!activation || activation.id !== input.activationId || this.agentExecutionRequest(activation)?.id !== input.collaborationRequestId) {", offset: 0,
		remove: "activation.id !== input.activationId || ", replace: "" },
	{ id: "store-trusts-named-request", file: "src/store.ts", anchor: "if (!activation || activation.id !== input.activationId || this.agentExecutionRequest(activation)?.id !== input.collaborationRequestId) {", offset: 0,
		remove: " || this.agentExecutionRequest(activation)?.id !== input.collaborationRequestId", replace: "" },
	{ id: "check-accepts-native-permission", file: "src/store.ts", anchor: "decision.permission || purpose !== \"agent_tool_grant\"", offset: 0,
		remove: "decision.permission || ", replace: "" },
	{ id: "check-ignores-purpose", file: "src/store.ts", anchor: "decision.permission || purpose !== \"agent_tool_grant\"", offset: 0,
		remove: " || purpose !== \"agent_tool_grant\"", replace: "" },
	{ id: "check-ignores-origin-input", file: "src/store.ts", anchor: "link.origin_input_seq !== activation.inputSeq || activation.inputSeq !== outcome.originInputSeq ||", offset: 0,
		remove: "activation.inputSeq !== outcome.originInputSeq ||", replace: "" },
	{ id: "store-keeps-owner-origin", file: "src/store.ts", anchor: "const request = this.createAgentToolRequest({ ...input, originInputSeq: activation.inputSeq });", offset: 0,
		remove: "originInputSeq: activation.inputSeq", replace: "originInputSeq: Math.max(this.lastSeq(input.convId, 'message.user'), 1)" },
	{ id: "route-needs-owner-message-for-collaboration", file: "src/hub.ts", anchor: "if (activationId !== null && agentToolText(collaborationRequestId)) request = this.d.store.createCollaborationToolRequest(", offset: 0,
		remove: "agentToolText(collaborationRequestId))", replace: "agentToolText(collaborationRequestId) && agentToolInt(this.d.store.lastSeq(call.convId, 'message.user')))" },
	{ id: "hub-dispatches-before-settle", file: "src/hub.ts", anchor: "if (!blocked?.quiesced) return;", offset: 0,
		remove: "if (!blocked?.quiesced) return;", replace: "if (!blocked) return;" },
	{ id: "hub-finalize-forgets-answer", file: "src/hub.ts", anchor: "for (const decisionId of this.store.collaborationPermissionDecisions(activationId)) this.continueCollaborationPermission(decisionId);", offset: 0,
		remove: "this.continueCollaborationPermission(decisionId);", replace: "void decisionId;" },
	{ id: "hub-ignores-tool-answers", file: "src/hub.ts", anchor: "decisions.useToolAnswered(decisionId => this.continueCollaborationPermission(decisionId));", offset: 0,
		remove: "this.continueCollaborationPermission(decisionId)", replace: "void decisionId" },
	{ id: "decisions-never-reports-answer", file: "src/decisions.ts", anchor: "try { this.toolAnswered?.(id); }", offset: 0,
		remove: "this.toolAnswered?.(id);", replace: "void id;" },
];
