/**
 * Agent isolation todo 3: one link from the original input to the held call, its single execution, its stored result and the one
 * accepted continuation (BC10, PV-08, PV-09).
 *
 * A clone of the engine under test, a real Store and the
 * production deliverer (createAgentToolDeliverer over Store.toolPermissions, the gateway's wiring). The model is the fixture's local
 * scripted HTTP server; no paid or subscription model is called. Every wait is an exact RPC event or barrier with a bounded timeout.
 * Counters: effects = the probe file's runs and the engine's agent_tool_started entries; admissions = the engine's durable
 * rpc_client_message_admission receipts and user messages that carry the continuation id.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createAgentToolDeliverer, type ProductionDelivery } from "../../src/agent/tool-delivery.ts";
import { AgentToolPermissionError } from "../../src/agent/tool-permissions.ts";
import type { CollaborationBinding, CollaborationGate } from "../../src/agent/collaboration-types.ts";
import { bounded, object, OWNER, startAgentToolEngine, type AgentToolEngine, type Json } from "../fixtures/agent-tool-engine.ts";

const CONV = "agent-conv";
const AGENT = "agent-b";
const PEER_CONV = "peer-target-conv";
const PEER = "agent-peer";
const TOOL_KEY = { sourceKind: "builtin", ownerId: "omo", originalName: "edit", registrationDigest: "d".repeat(64) } as const;
let h: AgentToolEngine;
let generation = 700;
const evidence: Json[] = [];

const probe = (file: string) => ({ path: file, edits: [{ oldText: "seed", newText: "seed-run" }] });
const seed = (file: string) => writeFileSync(join(h.work, file), "seed\n");
const runs = (file: string) => (readFileSync(join(h.work, file), "utf8").match(/-run/g) ?? []).length;
const db = () => (h.store as unknown as { db: import("bun:sqlite").Database }).db;
const finals = async () => (await h.finals()).length;
const allEntries = async (): Promise<Json[]> => await h.manager.getEntries();
/** Engine effect and continuation counters of one operation and its continuation id. */
async function counters(operationId: string, continuationId: string | null) {
	const admissions = (await allEntries()).filter((entry) => entry.type === "custom" && entry.customType === "rpc_client_message_admission" &&
		object(entry.data).clientMessageId === continuationId);
	return {
		started: await h.countFor("agent_tool_started", operationId),
		results: await h.countFor("agent_tool_result", operationId),
		resumeIntents: await h.countFor("agent_tool_resume", operationId),
		admissionReceipts: new Set(admissions.map((entry) => JSON.stringify([object(entry.data).clientMessageId, object(entry.data).fingerprint]))).size,
		admittedInputs: (await allEntries()).filter((entry) => entry.type === "message" && object(entry.message).role === "user" &&
			object(entry.message).clientInputId === continuationId).length,
	};
}
/** An owner message as the Hub records it before the RPC write (message.user, then main.input with the native input id). */
function ownerInput(inputId: string): number {
	const seq = h.store.appendEvent(CONV, "message.user", { text: inputId }).seq;
	h.store.appendEvent(CONV, "main.input", { origin: "user", input_ref: { message_seq: seq }, session_path: h.manager.getSessionFile(), input_id: inputId,
		wire_message: inputId, native_identity: true });
	return seq;
}
/** The model calls edit with no grant pushed; the engine holds the call once. Returns the engine's operation and native call ids. */
async function held(label: string, args: Json) {
	const inputId = `input-${label}`;
	return heldOn(label, args, inputId, ownerInput(inputId));
}
/** The model's held edit in a turn whose input carries `inputId` (an owner input, or a peer execution's input). */
async function heldOn(label: string, args: Json, inputId: string, seq: number) {
	await h.ok("zgw.agent_tool_policy", { policy: { revision: Math.max(h.store.toolPermissions.policyGrants(AGENT).view.policyRevision, 1), grants: [] } });
	const before = (await h.toolResults()).length;
	await h.turn(`run ${label}: CALL edit ${JSON.stringify(args)}`, inputId);
	const results = (await h.toolResults()).slice(before);
	expect(results).toHaveLength(1);
	const pending = object(JSON.parse(String(object((object(results[0]).content as unknown[])[0]).text)));
	expect(pending.state).toBe("permission_pending");
	const operationId = String(pending.operationId);
	const entry = (await h.entries("agent_tool_operation")).find((candidate: Json) => object(candidate.data).operationId === operationId);
	return { operationId, toolCallId: String(object(object(entry).data).toolCallId), seq, inputId };
}
/**
 * The owner card the Hub's request route makes for the held call: bound to the native input the bridge signed (the call's turn input).
 * `legacy` makes the card an earlier gateway wrote: unbound, on the latest owner message.
 */
function card(op: { operationId: string; toolCallId: string; inputId: string }, file: string,
	over: { originInputSeq: number; args?: Json; durableSessionId?: string; legacy?: boolean; agentId?: string; convId?: string }) {
	return h.store.createAgentToolRequest({ agentId: over.agentId ?? AGENT, convId: over.convId ?? CONV, originInputSeq: over.originInputSeq, originKind: "user",
		...(over.legacy ? {} : { originClientInputId: op.inputId }),
		durableSessionId: over.durableSessionId ?? h.sessionId(), logicalCallId: op.operationId, sourceToolCallId: op.toolCallId,
		toolKey: TOOL_KEY, operation: "edit", args: over.args ?? probe(file), scope: { paths: [file] } });
}
function allow(request: { decisionId: string; proposalDigest: string }) {
	const answered = h.store.answerAgentToolDecision(request.decisionId, { expectedRevision: h.store.getDecision(request.decisionId)!.revision,
		submissionId: crypto.randomUUID(), mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
	return { invocationId: answered.result!.invocationId!, grantId: answered.result!.grantId! };
}
function revoke(grantId: string) {
	const grant = h.store.toolPermissions.grant(grantId)!;
	if (grant.state === "active") h.store.toolPermissions.revokeGrant(AGENT, grantId, { operationId: crypto.randomUUID(), expectedRevision: grant.revision }, OWNER);
}
/** The production deliverer of one gateway process (src/main.ts wiring: Store.toolPermissions ledger, needs_review on an unknown outcome). */
function deliverer(command: (type: string, params: Record<string, unknown>) => Promise<unknown> = h.command) {
	return createAgentToolDeliverer({ ledger: h.store.toolPermissions, engine: () => command, generation: ++generation,
		review: (invocationId, reason) => { h.store.reviewAgentToolOutcome(invocationId, reason); } });
}
async function settle(promise: Promise<ProductionDelivery>): Promise<Json> {
	try { return { ...(await promise) }; } catch (error) { return { rejected: error instanceof Error ? error.message : String(error) }; }
}
const requestRow = (requestId: string) => db().query<{ origin_input_seq: number; origin_client_input_id: string | null }, [string]>(
	"SELECT origin_input_seq, origin_client_input_id FROM agent_tool_requests WHERE id = ?").get(requestId);

beforeAll(async () => {
	h = await startAgentToolEngine("agent-tool-origin-");
	h.store.createConversation(CONV, "agent");
}, 180_000);

afterAll(async () => {
	console.log("AGENT_TOOL_ORIGIN_EVIDENCE", JSON.stringify(evidence));
	await h?.dispose(null);
}, 60_000);

test("QA-T03-H: U1 hold -> allow -> one effect -> stored result -> the continuation is admitted once, as U1's work", async () => {
	const file = "h.txt";
	seed(file);
	const op = await held("h", probe(file));
	const inspected = await h.ok("zgw.agent_tool_inspect", { operationId: op.operationId });
	expect(inspected).toMatchObject({ operationId: op.operationId, toolCallId: op.toolCallId, toolName: "edit", input: probe(file), sessionId: h.sessionId(),
		onBranch: true, state: "held", origin: { clientInputId: op.inputId } });
	// The engine runs a host expectation only with the exact input id the call came from: none or another one is a mismatch, nothing runs.
	for (const expectation of [{ toolCallId: op.toolCallId, input: probe(file) }, { toolCallId: op.toolCallId, input: probe(file), clientInputId: "input-other" }])
		expect(await h.ok("zgw.agent_tool_execute", { operationId: op.operationId, expect: expectation })).toMatchObject({ executed: false, state: "binding_mismatch", reason: "agent_tool_origin_mismatch" });
	expect(runs(file)).toBe(0);
	const request = card(op, file, { originInputSeq: op.seq });
	const { invocationId, grantId } = allow(request);
	const finalsBefore = await finals();
	const outcome = await bounded(deliverer().deliver(invocationId), "h:deliver");
	expect(outcome).toMatchObject({ state: "resumed" });
	const continuationId = (outcome as { continuationId: string }).continuationId;
	expect(runs(file)).toBe(1);
	expect(await counters(op.operationId, continuationId)).toEqual({ started: 1, results: 1, resumeIntents: 1, admissionReceipts: 1, admittedInputs: 1 });
	expect(await finals() - finalsBefore).toBe(1);
	expect(requestRow(request.id)).toEqual({ origin_input_seq: op.seq, origin_client_input_id: op.inputId });
	expect(h.store.toolPermissions.continuation(invocationId)).toEqual({ id: continuationId, state: "continued", originInputSeq: op.seq, admittedInputId: continuationId });
	expect(await h.ok("zgw.agent_tool_inspect", { operationId: op.operationId })).toMatchObject({ state: "result_known", continuationId });
	// The engine refuses the continuation for any other durable session the host names (a fork that copied the entries included).
	expect(await h.rpc("zgw.agent_tool_resume", { operationId: op.operationId, continuationId, expect: { sessionId: "another-durable-session" } }))
		.toMatchObject({ success: false, error: "agent_tool_session_mismatch" });
	expect(await counters(op.operationId, continuationId)).toMatchObject({ resumeIntents: 1, admittedInputs: 1 });
	evidence.push({ id: "QA-T03-H", operationId: op.operationId, outcome, runs: runs(file), engine: await counters(op.operationId, continuationId), finalsAdded: await finals() - finalsBefore,
		origin: requestRow(request.id), continuation: h.store.toolPermissions.continuation(invocationId) });
	revoke(grantId);
}, 180_000);

test("QA-T03-F: the resume intent is stored, then a crash before the admission: the reopened engine admits that continuation once and the tool never runs again", async () => {
	const file = "f-intent.txt";
	seed(file);
	const op = await held("f-intent", probe(file));
	const { invocationId, grantId } = allow(card(op, file, { originInputSeq: op.seq }));
	const finalsBefore = await finals();
	let continuationId = "";
	// The engine records the intent (agent_tool_resume) and the process dies before the input admission.
	const crashing = async (type: string, params: Record<string, unknown>) => {
		if (type !== "zgw.agent_tool_resume") return h.command(type, params);
		continuationId = String(params.continuationId);
		await h.session.acceptAgentToolContinuation(params.operationId, params.continuationId);
		throw new Error("fixture_crash:before_admission");
	};
	expect(await settle(deliverer(crashing).deliver(invocationId))).toEqual({ rejected: "fixture_crash:before_admission" });
	const atCrash = await counters(op.operationId, continuationId);
	expect(atCrash).toEqual({ started: 1, results: 1, resumeIntents: 1, admissionReceipts: 0, admittedInputs: 0 });
	expect(h.store.toolPermissions.continuation(invocationId)).toMatchObject({ id: continuationId, state: "queued", admittedInputId: null });
	h.restartGateway();
	await h.restartEngine();
	const recovered = (await bounded(deliverer().deliverReady(CONV), "f-intent:recover")).map((outcome) => ({ ...outcome }));
	expect(recovered).toEqual([{ state: "resumed", continuationId }]);
	expect(await bounded(deliverer().deliverReady(CONV), "f-intent:again")).toEqual([]);
	expect(runs(file)).toBe(1);
	expect(await counters(op.operationId, continuationId)).toEqual({ started: 1, results: 1, resumeIntents: 1, admissionReceipts: 1, admittedInputs: 1 });
	expect(await finals() - finalsBefore).toBe(1);
	expect(h.store.toolPermissions.continuation(invocationId)).toMatchObject({ state: "continued", admittedInputId: continuationId });
	evidence.push({ id: "QA-T03-F/intent-before-admission", operationId: op.operationId, atCrash, recovered, runs: runs(file),
		engine: await counters(op.operationId, continuationId), finalsAdded: await finals() - finalsBefore });
	revoke(grantId);
}, 180_000);

test("QA-T03-F: an admission whose answer is lost is delivered again as a duplicate of the same admitted input; nothing runs or is admitted twice", async () => {
	const file = "f-ack.txt";
	seed(file);
	const op = await held("f-ack", probe(file));
	const { invocationId, grantId } = allow(card(op, file, { originInputSeq: op.seq }));
	const finalsBefore = await finals();
	let continuationId = "";
	const losing = async (type: string, params: Record<string, unknown>) => {
		const answer = await h.command(type, params);
		if (type !== "zgw.agent_tool_resume") return answer;
		continuationId = String(params.continuationId);
		throw new Error("fixture_lost_answer:resume");
	};
	expect(await settle(deliverer(losing).deliver(invocationId))).toEqual({ rejected: "fixture_lost_answer:resume" });
	expect(h.store.toolPermissions.continuation(invocationId)).toMatchObject({ state: "queued", admittedInputId: null });
	const again = await bounded(deliverer().deliver(invocationId), "f-ack:redeliver");
	expect(again).toEqual({ state: "duplicate", continuationId });
	expect(runs(file)).toBe(1);
	expect(await counters(op.operationId, continuationId)).toEqual({ started: 1, results: 1, resumeIntents: 1, admissionReceipts: 1, admittedInputs: 1 });
	expect(await finals() - finalsBefore).toBe(1);
	expect(h.store.toolPermissions.continuation(invocationId)).toMatchObject({ state: "continued", admittedInputId: continuationId });
	// A repeated result and a repeated execute return what is stored; the tool does not run again.
	const invocation = h.store.toolPermissions.invocation(invocationId)!;
	expect(h.store.toolPermissions.result(invocationId, invocation.executorGeneration, { state: "succeeded", resultRef: invocation.resultRef! }).continuationId).toBe(continuationId);
	expect(await h.ok("zgw.agent_tool_execute", { operationId: op.operationId })).toMatchObject({ executed: false, state: "succeeded" });
	expect(runs(file)).toBe(1);
	evidence.push({ id: "QA-T03-F/lost-answer-and-duplicate-result", operationId: op.operationId, again, runs: runs(file), engine: await counters(op.operationId, continuationId),
		finalsAdded: await finals() - finalsBefore });
	revoke(grantId);
}, 180_000);

test("QA-T03-A: U2 arriving before the card does not take U1's call: a legacy card on U2 binds the engine-recorded U1 and continues U1's work", async () => {
	const file = "a-u2.txt";
	seed(file);
	const op = await held("a-u2", probe(file));
	const u2 = ownerInput("input-a-u2-second");
	await h.turn("a second owner message without a tool call", "input-a-u2-second");
	// An earlier gateway's card for this call kept the latest owner message (U2) and no native input.
	const request = card(op, file, { originInputSeq: u2, legacy: true });
	const { invocationId, grantId } = allow(request);
	const outcome = await bounded(deliverer().deliver(invocationId), "a-u2:deliver");
	expect(outcome).toMatchObject({ state: "resumed" });
	const continuationId = (outcome as { continuationId: string }).continuationId;
	expect(requestRow(request.id)).toEqual({ origin_input_seq: op.seq, origin_client_input_id: op.inputId });
	expect(h.store.toolPermissions.continuation(invocationId)).toMatchObject({ originInputSeq: op.seq, admittedInputId: continuationId });
	expect(await counters(op.operationId, continuationId)).toMatchObject({ started: 1, admittedInputs: 1 });
	evidence.push({ id: "QA-T03-A/u2-arrival", operationId: op.operationId, provisionalSeq: u2, boundSeq: requestRow(request.id), outcome });
	revoke(grantId);
}, 180_000);

test("QA-T03-A: the same call id with other args neither reuses U1's held call nor runs other args under U1's approval", async () => {
	const file = "a-args.txt";
	seed(file);
	const op = await held("a-args", probe(file));
	const other = { path: file, edits: [{ oldText: "seed", newText: "seed-other" }] };
	// The engine: the same provider call id with other args is refused, not answered with U1's pending request.
	expect(await h.session._checkAgentToolStart({ id: op.toolCallId, name: "edit" }, other)).toEqual({ block: true, reason: "agent_tool_denied: agent_tool_call_reused" });
	expect((await h.entries("agent_tool_operation")).filter((entry: Json) => object(entry.data).operationId === op.operationId)).toHaveLength(1);
	// The gateway: a card that approved other args than the engine holds starts nothing.
	const request = card(op, file, { originInputSeq: op.seq, args: other });
	const { invocationId, grantId } = allow(request);
	const outcome = await bounded(deliverer().deliver(invocationId), "a-args:deliver");
	expect(outcome).toEqual({ state: "binding_refused", reason: "args_mismatch" });
	expect(runs(file)).toBe(0);
	expect(readFileSync(join(h.work, file), "utf8")).toBe("seed\n");
	expect(await counters(op.operationId, null)).toMatchObject({ started: 0, results: 0 });
	expect(h.store.toolPermissions.invocation(invocationId)!.state).toBe("ready");
	// A second card for the same logical call of the same session with the engine's args is the same call: a conflict, not a new card.
	let conflict = "created";
	try { card(op, file, { originInputSeq: op.seq + 1 }); } catch (error) { conflict = error instanceof AgentToolPermissionError ? error.code : String(error); }
	expect(conflict).toBe("args_conflict");
	evidence.push({ id: "QA-T03-A/same-call-other-args", operationId: op.operationId, outcome, runs: runs(file), conflict });
	revoke(grantId);
	expect(h.store.toolPermissions.invocation(invocationId)!.state).toBe("cancelled");
}, 180_000);

test("QA-T03-A: a call on an abandoned branch is neither executed nor continued", async () => {
	const file = "a-branch.txt";
	seed(file);
	const op = await held("a-branch", probe(file));
	const leaf = h.manager.getLeafId();
	const operation = (await h.entries("agent_tool_operation")).find((entry: Json) => object(entry.data).operationId === op.operationId)!;
	const user = (await allEntries()).find((entry) => entry.type === "message" && object(entry.message).clientInputId === op.inputId)!;
	h.manager.branch(String(user.parentId));
	expect(await h.ok("zgw.agent_tool_inspect", { operationId: op.operationId })).toMatchObject({ onBranch: false });
	const { invocationId, grantId } = allow(card(op, file, { originInputSeq: op.seq }));
	expect(await bounded(deliverer().deliver(invocationId), "a-branch:deliver")).toEqual({ state: "binding_refused", reason: "branch_mismatch" });
	expect(runs(file)).toBe(0);
	expect(await counters(op.operationId, null)).toMatchObject({ started: 0 });
	h.manager.branch(String(leaf));
	evidence.push({ id: "QA-T03-A/abandoned-branch", operationId: op.operationId, operationEntry: operation.id, runs: runs(file) });
	revoke(grantId);
}, 180_000);

test("QA-T03-A: a cancelled peer activation's call cannot run under the owner's approval: its input names no owner message and a card for it starts nothing", async () => {
	const file = "a-cancelled.txt";
	seed(file);
	// A real collaboration on the engine's session (Store.acceptAgentRequest -> admitAgentInput): the owner's main conversation asks
	// agent PEER, whose conversation PEER_CONV runs that activation's input on this engine session.
	const gate: CollaborationGate = { mode: "authority", assertAccess: () => undefined,
		access: (_tx, agentId) => ({ agentId, lifecycleEpoch: 1, accessState: "open", authorityEpoch: 4, policyRevision: 2 }), permissionOutcome: () => null };
	const actor = (conv: string, agentId: string | null): CollaborationBinding => {
		h.store.createConversation(conv, conv, agentId ?? undefined);
		h.store.setThread(conv, h.manager.getSessionFile());
		const binding: CollaborationBinding = { convId: conv, agentId, lifecycleEpoch: agentId ? h.store.ensureAgentLifecycle(agentId) : 1, inputId: `owner:${conv}`,
			activationId: null, ownerInputRevision: 0, sessionPath: h.manager.getSessionFile(), durableSessionId: h.sessionId(), gatewayGeneration: "generation:1", definitionSha: "definition" };
		h.store.recordAgentBinding(binding);
		return binding;
	};
	const main = actor("peer-main", null), target = actor(PEER_CONV, PEER);
	const receipt = h.store.acceptAgentRequest({ toolCallId: "t03-cancelled-peer", targetAgentId: PEER, kind: "task", text: "peer task", files: [] }, main, gate);
	const activation = h.store.agentActivations(receipt.requestId)[0]!;
	const queued = h.store.getAgentRequest(receipt.requestId)!;
	const journal = h.store.admitAgentInput({ activationId: activation.id, activationRevision: activation.revision, requestRevision: queued.revision,
		previousBinding: h.store.agentBinding(PEER_CONV), wireMessage: "peer task", nativeIdentity: true }, { ...target, inputId: activation.inputId, activationId: activation.id }, gate);
	// The peer execution's turn: its input carries the activation's native input id, and the model's edit is held.
	const op = await heldOn("a-cancelled", probe(file), activation.inputId, journal.seq);
	// The owner presses stop on that run: the request the activation executes is cancelled (the Store's owner-stop path).
	const cancel = h.store.cancelStoppedAgentExecution(PEER_CONV, activation.id, "owner_stop");
	expect(cancel).not.toBeNull();
	const cancelled = h.store.getAgentRequest(receipt.requestId)!;
	expect(["cancel_requested", "cancelled"]).toContain(cancelled.state);
	expect(cancelled.cancelReason).toBe("owner_stop");
	// The owner's latest message in that conversation is U1; the cancelled activation's input is not an owner input.
	const u1 = h.store.appendEvent(PEER_CONV, "message.user", { text: "owner U1" }).seq;
	// An owner card on U1 for that call (what the latest-message rule used to make) is approved by the owner: the engine proves the
	// call came from the cancelled activation's input, which this conversation cannot map to U1, so nothing starts.
	const request = card(op, file, { originInputSeq: u1, legacy: true, agentId: PEER, convId: PEER_CONV });
	const { invocationId, grantId } = allow(request);
	const outcome = await bounded(deliverer().deliver(invocationId), "a-cancelled:deliver");
	expect(outcome).toEqual({ state: "binding_refused", reason: "origin_mismatch" });
	expect(h.store.toolPermissions.inputSeqOf(PEER_CONV, activation.inputId)).toBeNull();
	expect(runs(file)).toBe(0);
	expect(await counters(op.operationId, null)).toMatchObject({ started: 0, results: 0 });
	expect(requestRow(request.id)).toEqual({ origin_input_seq: u1, origin_client_input_id: null });
	expect(h.store.toolPermissions.invocation(invocationId)!.state).toBe("ready");
	evidence.push({ id: "QA-T03-A/cancelled-activation", activation: { id: activation.id, inputId: activation.inputId, state: h.store.getAgentActivation(activation.id)!.state },
		request: { state: cancelled.state, cancelReason: cancelled.cancelReason }, provisionalSeq: u1, outcome, runs: runs(file), engine: await counters(op.operationId, null) });
	const grant = h.store.toolPermissions.grant(grantId)!;
	if (grant.state === "active") h.store.toolPermissions.revokeGrant(PEER, grantId, { operationId: crypto.randomUUID(), expectedRevision: grant.revision }, OWNER);
}, 180_000);

test("QA-T03-A: a new durable session cannot take the card of the old one: nothing starts and the call stays ready", async () => {
	const file = "a-session.txt";
	seed(file);
	const op = await held("a-session", probe(file));
	const oldSession = h.sessionId();
	const { invocationId, grantId } = allow(card(op, file, { originInputSeq: op.seq }));
	await h.restartEngine({ fresh: true });
	expect(h.sessionId()).not.toBe(oldSession);
	const outcome = await bounded(deliverer().deliver(invocationId), "a-session:deliver");
	expect(outcome).toEqual({ state: "binding_refused", reason: "session_mismatch" });
	expect(runs(file)).toBe(0);
	expect(h.store.toolPermissions.invocation(invocationId)!.state).toBe("ready");
	expect(h.store.getDecisionBySource({ scope: `conv:${CONV}`, sourceSessionPath: null, sourceRequestId: `agent-tool-outcome:${invocationId}` })).toBeNull();
	evidence.push({ id: "QA-T03-A/new-durable-session", operationId: op.operationId, oldSession, newSession: h.sessionId(), outcome, runs: runs(file) });
	revoke(grantId);
}, 180_000);
