import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import type { CollaborationBinding } from "../../src/agent/collaboration-types.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";
import { build, load as loadQ07 } from "./agent-collaboration-tool-permission.guards.ts";
import { world as storeWorld, consume as storeConsume, settle as storeSettle } from "../fixtures/agent-collaboration-store.ts";
import { publication } from "../fixtures/agent-collaboration-store-artifacts.ts";
import { fixture as bridgeFixture } from "./agent-collaboration-extension.guards.ts";

// Todo 23 (292 N6): the 292 dispatcher re-reads a 294 outcome from stored values and continues the asking execution, and the
// final result publish re-checks the executing agent's own authority. The world is the Q07 one: a real Store, Hub (no engine),
// AgentCollaboration with the 294 authority provider and DecisionService; R1 executes on "target" for main.
// The modules are parameters so test/mutation/agent-isolation-t23.test.ts can run these guards against a mutated copy of src/.

export async function load(src: string, root: string = join(src, "..")) {
	return { ...await loadQ07(src, root), types: await import(join(src, "agent/collaboration-types.ts")) as typeof import("../../src/agent/collaboration-types.ts"),
		extension: await import(join(root, "host/omo-bridge/agent-collaboration.ts")) as typeof import("../../host/omo-bridge/agent-collaboration.ts"),
		session: await import(join(src, "agent/collaboration-session.ts")) as typeof import("../../src/agent/collaboration-session.ts") };
}
type Modules = Awaited<ReturnType<typeof load>>;
type World = Awaited<ReturnType<typeof build>>;
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:fixture" } as const;

async function withWorld(m: Modules, body: (w: World) => void | Promise<void>): Promise<void> {
	const w = await build(m);
	try { await body(w); } finally { await w.close(); }
}

/** A request from main to the target agent, admitted into the target's session with `binding`'s owner input revision. */
function admitOnTarget(w: World, key: string): { readonly requestId: string; readonly binding: CollaborationBinding; readonly input: ReturnType<World["store"]["admitAgentInput"]> } {
	const receipt = w.store.acceptAgentRequest({ toolCallId: key, targetAgentId: w.agentId, kind: "task", text: key, files: [] }, w.main, w.gate);
	const request = w.store.getAgentRequest(receipt.requestId), activation = w.store.agentActivations(receipt.requestId)[0];
	if (!request || !activation) throw new TypeError("fixture_request_missing");
	const binding: CollaborationBinding = { ...w.binding, inputId: activation.inputId, activationId: activation.id };
	const input = w.store.admitAgentInput({ activationId: activation.id, activationRevision: activation.revision, requestRevision: request.revision,
		previousBinding: w.store.agentBinding("target"), wireMessage: key, nativeIdentity: true }, binding, w.gate);
	return { requestId: request.id, binding, input };
}

/** The native user entry of `binding`'s input is its consumption evidence (as build() records it for R1). */
function consume(w: World, admitted: ReturnType<typeof admitOnTarget>): void {
	const { binding } = admitted;
	w.store.rebuildLedger("target", binding.sessionPath, binding.durableSessionId, [{ entryId: `entry:${binding.inputId}`, parentId: null, type: "message", role: "user",
		ts: null, stopReason: null, customType: null, notificationId: null, clientInputId: binding.inputId, text: "literal", data: null }], `entry:${binding.inputId}`);
	const entry = w.store.ledgerUser(binding.sessionPath, { clientInputId: binding.inputId });
	if (!entry) throw new TypeError("fixture_entry_missing");
	w.store.consumeMainInput(admitted.input, { entry, durableId: binding.durableSessionId });
}

/** The independent run ends: its input consumed, its activation settled and its turn completed (as build()'s settle ends R1). */
function finish(w: World, admitted: ReturnType<typeof admitOnTarget>): void {
	consume(w, admitted);
	settle(w, admitted.binding);
	w.store.appendEvent("target", "turn.completed", { source: w.m.storage.mainInputSource(JSON.parse(JSON.stringify(admitted.input.data))) });
}

function settle(w: World, binding: CollaborationBinding): void {
	const activation = binding.activationId ? w.store.getAgentActivation(binding.activationId) : null;
	if (!activation) throw new TypeError("fixture_activation_missing");
	w.store.settleAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, settlementId: `settled:${activation.id}`, ownedInFlight: 0, reconciled: true }, binding);
}

/** X executes on the target, submits its explicit result and settles; `between` runs after the result intent and before the settle. */
function resultRun(w: World, between: () => void) {
	w.settle();
	const x = admitOnTarget(w, "x-result");
	consume(w, x);
	const running = w.store.getAgentRequest(x.requestId)!;
	w.store.prepareAgentResult({ requestId: x.requestId, expectedRevision: running.revision, files: [] }, x.binding);
	const prepared = w.store.getAgentRequest(x.requestId)!;
	w.store.recordAgentResultIntent({ requestId: x.requestId, expectedRevision: prepared.revision, toolCallId: "result:x", outcome: "completed", text: "X DONE", artifacts: [] }, x.binding);
	between();
	settle(w, x.binding);
	return { ...x, finished: w.store.finalizeAgentActivation(x.binding.activationId!, () => w.gate) };
}

const refused = (w: World, requestId: string) => w.store.eventsAfter("target", 0, -1).filter(e => e.type === "agent.collaboration.result_refused" &&
	typeof e.data === "object" && e.data !== null && "requestId" in e.data && e.data.requestId === requestId).map(e => (e.data as { code: string }).code);
const replies = (w: World, requestId: string) => w.store.agentActivations(requestId).filter(a => a.direction === "reply").length;
const revokeAll = (w: World) => w.store.toolPermissions.revokeAll(w.agentId, { operationId: crypto.randomUUID(),
	expectedPolicyRevision: w.m.tools.access(w.db, w.agentId).policyRevision }, OWNER);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T23-D1 an independent request that ran on the same agent before the owner's allow does not stop the held request: one continuation, no refusal", run: m => withWorld(m, async (w) => {
		// Given: R1 asked a card and settled; an independent request from main then ran on the same agent (it rebound the conversation).
		const card = w.card();
		w.settle();
		const r2 = admitOnTarget(w, "independent-on-target");
		strictEqual(w.store.agentBinding("target")?.activationId, r2.binding.activationId);
		// When: the owner allows through the answer route, and the same submission is replayed.
		const submission = await w.answer(card.decisionId, "allow");
		await w.answer(card.decisionId, "allow", submission);
		// Then: the stored outcome continues R1 exactly once, nothing is refused, and R2 keeps running.
		const continuations = w.continuations();
		deepStrictEqual(continuations.map(c => c.state), ["queued"]);
		strictEqual(w.intents().length, 1);
		deepStrictEqual(w.blocked(), []);
		deepStrictEqual(w.store.getEvent(continuations[0]!.inputSeq)?.data, { origin: "agent_tool_permission", outcome: w.store.collaborationPermissionOutcome(card.decisionId) });
		strictEqual(w.store.getAgentRequest(r2.requestId)?.state, "running");
	}) },
	{ name: "T23-D1 the held request's continuation is admitted after the independent request settles, under a new binding of the same session", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		const r2 = admitOnTarget(w, "independent-on-target");
		await w.answer(card.decisionId, "allow");
		const [continuation] = w.continuations();
		ok(continuation);
		// When: the independent request's run ends, and the continuation reaches admission.
		finish(w, r2);
		const request = w.store.getAgentRequest(w.parent.request.id)!;
		const fresh: CollaborationBinding = { ...w.binding, inputId: continuation.inputId, activationId: continuation.id };
		w.store.admitAgentInput({ activationId: continuation.id, activationRevision: continuation.revision, requestRevision: request.revision,
			previousBinding: w.store.agentBinding("target"), wireMessage: "permission", nativeIdentity: true }, fresh, w.gate);
		// Then: the continuation is the target's input with the stored outcome, and R1 runs again.
		deepStrictEqual(w.store.mainTurn("target")?.source, { origin: "agent_tool_permission", input_ref: { ...w.store.collaborationPermissionOutcome(card.decisionId), activation_id: continuation.id } });
		strictEqual(w.store.getAgentActivation(continuation.id)?.state, "attempted");
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "running");
	}) },
	{ name: "T23-D1 an answer for an execution whose native session was replaced is refused, queues nothing and ends that request only", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		w.store.setThread("target", "session:target-rotated");
		await w.answer(card.decisionId, "allow");
		strictEqual(w.continuations().length, 0);
		deepStrictEqual(w.blocked().map(e => (e.data as { code: string }).code), ["permission_outcome_conflict"]);
		// Q1: the definite refusal ends that request only, and its requester is told once.
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "interrupted");
		strictEqual(replies(w, w.parent.request.id), 1);
	}) },
	{ name: "T23-D1 an answer for an execution of an earlier agent lifecycle is refused, queues nothing and ends that request only", run: m => withWorld(m, async (w) => {
		// Given: the owner's allow committed; the agent's lifecycle then advanced before the dispatcher consumed the outcome.
		const card = w.card();
		w.settle();
		w.service.useToolAnswered(() => {});
		await w.answer(card.decisionId, "allow");
		w.store.advanceAgentLifecycle(w.agentId, w.binding.lifecycleEpoch);
		w.hub.continueCollaborationPermission(card.decisionId);
		strictEqual(w.continuations().length, 0);
		deepStrictEqual(w.blocked().map(e => (e.data as { code: string }).code), ["lifecycle_conflict"]);
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "interrupted");
		strictEqual(replies(w, w.parent.request.id), 1);
	}) },
	{ name: "T23-D3 with the executing agent's authority unchanged, the settled result is published once", run: m => withWorld(m, (w) => {
		const run = resultRun(w, () => {});
		deepStrictEqual([run.finished.result?.text, run.finished.missing], ["X DONE", false]);
		strictEqual(w.store.getAgentRequest(run.requestId)?.state, "completed");
		deepStrictEqual(refused(w, run.requestId), []);
	}) },
	{ name: "T23-D3 a revoke-all and regrant during the run (new authority epoch) refuses the final publish: no result, the request ends interrupted and the requester is told", run: m => withWorld(m, (w) => {
		const run = resultRun(w, () => {
			revokeAll(w);
			// The owner's later grant reopens the agent under the new epoch (tool-permissions reopens access_state only).
			w.db.query("UPDATE agent_permission_epochs SET access_state = 'open' WHERE agent_id = ?").run(w.agentId);
		});
		strictEqual(w.m.tools.access(w.db, w.agentId).accessState, "open");
		deepStrictEqual(run.finished, { result: null, missing: false });
		const request = w.store.getAgentRequest(run.requestId);
		deepStrictEqual([request?.state, request?.resultId], ["interrupted", null]);
		deepStrictEqual(refused(w, run.requestId), ["authority_epoch_mismatch"]);
		strictEqual(replies(w, run.requestId), 1);
	}) },
	{ name: "T23-D3 a revoke-all that leaves the agent blocked at the settle refuses the final publish definitely instead of throwing out of the settle", run: m => withWorld(m, (w) => {
		const run = resultRun(w, () => { revokeAll(w); });
		deepStrictEqual(run.finished, { result: null, missing: false });
		deepStrictEqual(w.store.getAgentRequest(run.requestId)?.state, "interrupted");
		deepStrictEqual(refused(w, run.requestId), ["agent_access_blocked"]);
		strictEqual(replies(w, run.requestId), 1);
		// And: the refusal is final; a second finalize of the same settle changes nothing.
		deepStrictEqual(w.store.finalizeAgentActivation(run.binding.activationId!, () => w.gate), { result: null, missing: false });
		deepStrictEqual(refused(w, run.requestId), ["agent_access_blocked"]);
	}) },
	{ name: "T23-D3 a commit refusal that is not an authority refusal still surfaces and the request stays result_preparing", run: m => withWorld(m, (w) => {
		w.settle();
		const x = admitOnTarget(w, "x-raced");
		consume(w, x);
		const running = w.store.getAgentRequest(x.requestId)!;
		w.store.prepareAgentResult({ requestId: x.requestId, expectedRevision: running.revision, files: [] }, x.binding);
		const prepared = w.store.getAgentRequest(x.requestId)!;
		w.store.recordAgentResultIntent({ requestId: x.requestId, expectedRevision: prepared.revision, toolCallId: "result:x", outcome: "completed", text: "X DONE", artifacts: [] }, x.binding);
		settle(w, x.binding);
		w.store.appendEvent("target", "turn.completed", { source: w.m.storage.mainInputSource(JSON.parse(JSON.stringify(x.input.data))) });
		// Another input bound the agent before this finalize: the commit sees binding_conflict, which is not an authority refusal.
		admitOnTarget(w, "x-later");
		const code = codeOf(() => w.store.finalizeAgentActivation(x.binding.activationId!, () => w.gate));
		deepStrictEqual([code, w.store.getAgentRequest(x.requestId)?.state, refused(w, x.requestId)], ["binding_conflict", "result_preparing", []]);
	}) },
];

/** Q1: the owner writes to the agent; the Hub binds the owner's input (as prompt() does). Returns the new owner input revision. */
function ownerInput(w: World, pending = false): number {
	const seq = w.store.appendEvent("target", "message.user", { text: "OWNER WRITES" }).seq;
	if (pending) w.store.appendEvent("target", "main.user.pending", { message_seq: seq });
	else w.store.recordAgentBinding({ ...w.binding, activationId: null, inputId: `owner:target:${seq}`, ownerInputRevision: seq });
	return seq;
}
/** The held request's queued continuation reaches admission under a binding of the owner's current input revision. */
function admitContinuation(w: World, ownerRevision: number) {
	const [continuation] = w.continuations();
	if (!continuation) throw new TypeError("fixture_continuation_missing");
	const request = w.store.getAgentRequest(w.parent.request.id)!;
	return w.store.admitAgentInput({ activationId: continuation.id, activationRevision: continuation.revision, requestRevision: request.revision,
		previousBinding: w.store.agentBinding("target"), wireMessage: "permission", nativeIdentity: true },
	{ ...w.binding, inputId: continuation.inputId, activationId: continuation.id, ownerInputRevision: ownerRevision }, w.gate);
}
const codeOf = (run: () => unknown): string | undefined => { try { run(); return undefined; } catch (error) { return (error as { code?: string }).code; } };

export const Q1_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T23-Q1 an owner input while the peer request waits on its own 294 card parks it: not ended, the card stays open, its requester is not told", run: m => withWorld(m, (w) => {
		const card = w.card();
		w.settle();
		ownerInput(w);
		deepStrictEqual([w.store.getAgentRequest(w.parent.request.id)?.state, w.store.getDecision(card.decisionId)?.status, replies(w, w.parent.request.id)], ["waiting_owner", "pending", 0]);
	}) },
	{ name: "T23-Q1 the owner's allow after that input resumes the parked request once, after the owner's turn, under the new owner revision", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		const revision = ownerInput(w);
		const submission = await w.answer(card.decisionId, "allow");
		await w.answer(card.decisionId, "allow", submission);
		deepStrictEqual(w.continuations().map(c => c.state), ["queued"]);
		admitContinuation(w, revision);
		deepStrictEqual([w.store.getAgentRequest(w.parent.request.id)?.state, w.store.mainTurn("target")?.source.origin], ["running", "agent_tool_permission"]);
	}) },
	{ name: "T23-Q1 while the owner's turn is still open the continuation is not admitted (conversation_busy) and stays queued", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		const revision = ownerInput(w, true);
		await w.answer(card.decisionId, "allow");
		strictEqual(codeOf(() => admitContinuation(w, revision)), "conversation_busy");
		deepStrictEqual([w.continuations().map(c => c.state), w.store.getAgentRequest(w.parent.request.id)?.state], [["queued"], "waiting_owner"]);
	}) },
	{ name: "T23-Q1 an allow before the owner's input keeps the request held: the owner's input does not end it and it resumes after that turn", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		await w.answer(card.decisionId, "allow");
		const revision = ownerInput(w);
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "waiting_owner");
		admitContinuation(w, revision);
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "running");
	}) },
	{ name: "T23-Q1 a deny of a parked request's card ends that request only and tells its requester once; a replayed answer changes nothing", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		ownerInput(w);
		const submission = await w.answer(card.decisionId, "deny");
		await w.answer(card.decisionId, "deny", submission);
		w.hub.continueCollaborationPermission(card.decisionId);
		deepStrictEqual([w.continuations().length, w.store.getAgentRequest(w.parent.request.id)?.state, replies(w, w.parent.request.id)], [0, "interrupted", 1]);
		deepStrictEqual(w.blocked(), []);
	}) },
	{ name: "T23-Q1 a revoke-all after the allow ends the parked request at the dispatcher (definite refusal), with nothing queued", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		ownerInput(w);
		w.service.useToolAnswered(() => {});
		await w.answer(card.decisionId, "allow");
		revokeAll(w);
		// The engine-less Hub is marked ready so the requester's wake runs its whole path (its dispatch then fails for lack of an engine).
		(w.hub as unknown as { omoStatus: string }).omoStatus = "ready";
		w.hub.continueCollaborationPermission(card.decisionId);
		deepStrictEqual([w.continuations().length, w.store.getAgentRequest(w.parent.request.id)?.state, replies(w, w.parent.request.id)], [0, "interrupted", 1]);
		deepStrictEqual(w.store.takeFinalReplies(), []);
		deepStrictEqual(w.blocked().map(e => (e.data as { code: string }).code), ["permission_outcome_conflict"]);
	}) },
	{ name: "T23-Q1 an epoch change after the continuation was queued is a definite refusal at admission, so the request ends and nothing waits at the head", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		const revision = ownerInput(w);
		await w.answer(card.decisionId, "allow");
		revokeAll(w);
		w.db.query("UPDATE agent_permission_epochs SET access_state = 'open' WHERE agent_id = ?").run(w.agentId);
		const code = codeOf(() => admitContinuation(w, revision));
		ok(code !== undefined && m.types.COLLABORATION_DEFINITE_REFUSALS.has(code), String(code));
		w.store.rejectQueuedAgentInput(w.continuations()[0]!.id, code);
		deepStrictEqual([w.store.getAgentRequest(w.parent.request.id)?.state, w.store.nextAgentInput("target")], ["interrupted", null]);
	}) },
	{ name: "T23-Q1 an owner input while the request is not held on a 294 card still ends it with owner_input (the existing rule)", run: m => withWorld(m, (w) => {
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "waiting_peer");
		ownerInput(w);
		deepStrictEqual([w.store.getAgentRequest(w.parent.request.id)?.state, replies(w, w.parent.request.id)], ["interrupted", 1]);
	}) },
	{ name: "T23-Q1 an owner input while the request waits on an ordinary owner question (not a 294 card) still ends it", run: m => withWorld(m, (w) => {
		const decision = w.service.observe({ conv: "target", scope: "conv:target", sessionPath: "session:target" }, { actionId: "conv:target::t23-question",
			sourceRequestId: "t23-question", method: "question", permission: false, deadlineAt: null,
			payload: { title: "Detail", detail: "", options: [], questions: [{ id: "detail", header: "Detail", question: "Which?", options: [{ label: "A" }, { label: "B" }] }] } });
		ok(decision);
		strictEqual(w.store.linkCurrentAgentDecision("target", decision.id), true);
		w.settle();
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "waiting_owner");
		ownerInput(w);
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "interrupted");
	}) },
	{ name: "T23-Q1 a deny with no owner input since the asking run continues the request with the denied outcome", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		await w.answer(card.decisionId, "deny");
		deepStrictEqual([w.continuations().length, w.store.getAgentRequest(w.parent.request.id)?.state, replies(w, w.parent.request.id)], [1, "waiting_owner", 0]);
	}) },
	{ name: "T23-Q1 ending a held request that already ended changes nothing; ending a parked one needs a real overtaken deny of its stored outcome", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		w.service.useToolAnswered(() => {});
		await w.answer(card.decisionId, "deny");
		const outcome = w.store.collaborationPermissionOutcome(card.decisionId)!;
		// Not overtaken yet: this deny continues the request, so it cannot be ended as parked.
		strictEqual(codeOf(() => w.store.endParkedPermission(outcome, w.binding, w.gate)), "permission_outcome_conflict");
		strictEqual(codeOf(() => w.store.endParkedPermission({ ...outcome, outcome: "allowed" }, w.binding, w.gate)), "permission_outcome_conflict");
		// The owner's message is stored (the request is overtaken); its turn has not bound yet.
		ownerInput(w, true);
		// A stored outcome that no longer matches is refused even when parked.
		strictEqual(codeOf(() => w.store.endParkedPermission({ ...outcome, policyRevision: outcome.policyRevision + 1 }, w.binding, w.gate)), "permission_outcome_conflict");
		strictEqual(codeOf(() => w.store.endParkedPermission({ ...outcome, collaborationRequestId: "t23-unknown-request" }, w.binding, w.gate)), "request_not_found");
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "waiting_owner");
		strictEqual(w.store.endParkedPermission(outcome, w.binding, w.gate).state, "interrupted");
		const after = w.store.getAgentRequest(w.parent.request.id)!;
		w.store.refuseHeldAgentRequest(w.parent.request.id, "late");
		deepStrictEqual([w.store.getAgentRequest(w.parent.request.id)?.revision, replies(w, w.parent.request.id)], [after.revision, 1]);
	}) },
	{ name: "T23-Q1 the Hub answers a parked deny with no continuation, tells the requester at once, and refuses an outcome of an unknown execution", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		ownerInput(w);
		w.service.useToolAnswered(() => {});
		await w.answer(card.decisionId, "deny");
		const outcome = w.store.collaborationPermissionOutcome(card.decisionId)!;
		strictEqual(codeOf(() => w.hub.acceptCollaborationPermission({ ...outcome, blockedActivationId: "t23-unknown-activation" })), "permission_outcome_conflict");
		// The engine-less Hub is marked ready so the requester's wake runs its whole path (its dispatch then fails for lack of an engine).
		(w.hub as unknown as { omoStatus: string }).omoStatus = "ready";
		strictEqual(w.hub.acceptCollaborationPermission(outcome), null);
		deepStrictEqual([w.store.takeCollaborationEvents(), w.store.takeFinalReplies()], [[], []]);
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "interrupted");
	}) },
	{ name: "T23-A2 F3 a deny answered before the owner's input ends the request when the owner writes; the queued deny never runs", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		await w.answer(card.decisionId, "deny");
		deepStrictEqual(w.continuations().map(c => c.state), ["queued"]);
		const revision = ownerInput(w);
		deepStrictEqual([w.store.getAgentRequest(w.parent.request.id)?.state, replies(w, w.parent.request.id), w.continuations().map(c => [c.state, c.quiesced])], ["interrupted", 1, [["rejected", true]]]);
		ok(codeOf(() => admitContinuation(w, revision)) !== undefined);
	}) },
	{ name: "T23-A2 F1 revoke-all while the request is parked ends that request only and tells its requester once", run: m => withWorld(m, (w) => {
		w.card();
		w.settle();
		ownerInput(w);
		revokeAll(w);
		deepStrictEqual([w.store.getAgentRequest(w.parent.request.id)?.state, replies(w, w.parent.request.id), w.continuations().length], ["interrupted", 1, 0]);
	}) },
	{ name: "T23-A2 F7 revoke-all while the request waits on its card (no owner input) ends it too, by the same rule", run: m => withWorld(m, (w) => {
		w.card();
		w.settle();
		revokeAll(w);
		deepStrictEqual([w.store.getAgentRequest(w.parent.request.id)?.state, replies(w, w.parent.request.id)], ["interrupted", 1]);
		strictEqual(w.store.getAgentRequest(w.independent.request.id)?.state, "queued");
	}) },
	{ name: "T23-A2 F5 an ordinary input whose binding names a stage continuation is refused", run: m => withWorld(m, (w) => {
		w.settle();
		const receipt = w.store.acceptAgentRequest({ toolCallId: "t23:f5", targetAgentId: w.agentId, kind: "task", text: "f5", files: [] }, w.main, w.gate);
		const request = w.store.getAgentRequest(receipt.requestId)!, activation = w.store.agentActivations(receipt.requestId)[0]!;
		const binding = { ...w.binding, inputId: activation.inputId, activationId: activation.id, stageContinuationId: "t23-other-stage" };
		strictEqual(codeOf(() => w.store.admitAgentInput({ activationId: activation.id, activationRevision: activation.revision, requestRevision: request.revision,
			previousBinding: w.store.agentBinding("target"), wireMessage: "f5", nativeIdentity: true }, binding, w.gate)), "input_source_mismatch");
		strictEqual(w.store.getAgentActivation(activation.id)?.state, "queued");
	}) },
	{ name: "T23-A2 F9 a settle retires only the gateway session of an input it consumed; the bridge keeps a binding whose input has not run", run: async (m) => {
		const sessions = new m.session.CollaborationSessions({ collaborationSession: () => null }, {} as never);
		const map = (sessions as unknown as { sessions: Map<string, unknown> }).sessions;
		map.set("conv", { binding: { inputId: "owner-next" } });
		sessions.retire("conv", new Set(["stage-input"]));
		strictEqual(map.has("conv"), true);
		sessions.retire("conv", new Set(["owner-next"]));
		strictEqual(map.has("conv"), false);
		const f = bridgeFixture(m.extension);
		f.handlers.get("zgw.agent_collaboration_bind")?.({ ...f.bind, identity: { ...f.bind.identity, activationId: null, inputId: "owner-next" },
			binding: { ...f.bind.binding, activationId: null, inputId: "owner-next" }, requestId: null, rootId: null, inputEvidence: "client_entry" });
		await f.control?.settle();
		strictEqual(f.control?.identity()?.inputId, "owner-next");
		// A late client binding for an input that already reached the session is still revoked by settle (existing rule).
		const ran = bridgeFixture(m.extension);
		ran.handlers.get("zgw.agent_collaboration_bind")?.({ ...ran.bind, identity: { ...ran.bind.identity, activationId: null, inputId: "owner-ran" },
			binding: { ...ran.bind.binding, activationId: null, inputId: "owner-ran" }, requestId: null, rootId: null, inputEvidence: "client_entry" });
		(ran.native.sessionManager as { getEntries: () => unknown[] }).getEntries = () => [{ id: "user-ran", type: "message", message: { role: "user", clientInputId: "owner-ran" } }];
		await ran.control?.settle();
		strictEqual(ran.control?.identity(), null);
		const lone = bridgeFixture(m.extension);
		lone.handlers.get("zgw.agent_collaboration_bind")?.(lone.bind);
		await lone.control?.settle();
		strictEqual(lone.control?.identity(), null);
		const peer = bridgeFixture(m.extension);
		peer.activate();
		await peer.control?.settle();
		strictEqual(peer.control?.identity(), null);
	} },
	{ name: "T23-A2 F9 a bind, a consumed input or a revoke while settle reads the session decides the binding; the settled run no longer does", run: async (m) => {
		const bindOwner = (f: ReturnType<typeof bridgeFixture>, inputId: string) => f.handlers.get("zgw.agent_collaboration_bind")?.({ ...f.bind,
			identity: { ...f.bind.identity, activationId: null, inputId }, binding: { ...f.bind.binding, activationId: null, inputId }, requestId: null, rootId: null, inputEvidence: "client_entry" });
		// The binding is a late one of an input that already ran, so the settle would revoke it; `during` runs before its read answers.
		const settledWith = async (during: (f: ReturnType<typeof bridgeFixture>) => unknown) => {
			const f = bridgeFixture(m.extension), read = Promise.withResolvers<unknown[]>();
			const rows = [{ id: "user-ran", parentId: null, type: "message", message: { role: "user", clientInputId: "owner-ran" } },
				{ id: "call-ran", parentId: "user-ran", type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "call", name: "zgw_agent_request" }] } }];
			const reads: unknown[] = [read.promise];
			Object.assign(f.native.sessionManager, { getLeafId: () => "call-ran", getEntries: () => reads.shift() ?? rows });
			bindOwner(f, "owner-ran");
			const settle = f.control?.settle();
			strictEqual(reads.length, 0);
			await during(f);
			read.resolve(rows);
			await settle;
			const identity = f.control?.identity();
			return identity && [identity.inputId, identity.consumed];
		};
		strictEqual(await settledWith(() => {}), null);
		deepStrictEqual(await settledWith(f => bindOwner(f, "owner-next")), ["owner-next", false]);
		deepStrictEqual(await settledWith(f => f.call()), ["owner-ran", true]);
		strictEqual(await settledWith(f => f.handlers.get("zgw.agent_collaboration_revoke")?.({})), null);
	} },
	{ name: "T23-A2 F4 Stop after an allow queued for the parked request rejects that continuation and ends the request once", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		await w.answer(card.decisionId, "allow");
		ownerInput(w);
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "waiting_owner");
		await w.hub.interrupt("target");
		deepStrictEqual([w.store.getAgentRequest(w.parent.request.id)?.state, replies(w, w.parent.request.id), w.continuations().map(c => [c.state, c.quiesced])], ["interrupted", 1, [["rejected", true]]]);
	}) },
	{ name: "T23-A2 a request the owner already cancelled is not ended again by a later owner input or revoke-all", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		w.service.useToolAnswered(() => {});
		await w.answer(card.decisionId, "deny");
		w.hub.continueCollaborationPermission(card.decisionId);
		const request = w.store.getAgentRequest(w.parent.request.id)!;
		w.store.cancelAgentRequestAsOwner({ requestId: request.id, expectedRevision: request.revision, reason: "owner" });
		const cancelled = w.store.getAgentRequest(request.id)!, before = replies(w, request.id);
		ownerInput(w);
		revokeAll(w);
		deepStrictEqual([w.store.getAgentRequest(request.id)?.state, w.store.getAgentRequest(request.id)?.revision, replies(w, request.id)], [cancelled.state, cancelled.revision, before]);
	}) },
	{ name: "T23-A2 a deny continuation that already ran is not taken for a queued deny when the request is held again on a second card", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		await w.answer(card.decisionId, "deny");
		const [continuation] = w.continuations();
		admitContinuation(w, w.binding.ownerInputRevision);
		const fresh = { ...w.binding, inputId: continuation!.inputId, activationId: continuation!.id };
		w.store.createCollaborationToolRequest({ agentId: w.agentId, convId: "target", originKind: "agent_collaboration", collaborationRequestId: w.parent.request.id,
			activationId: continuation!.id, durableSessionId: w.binding.durableSessionId, logicalCallId: "agent-op:call_2", sourceToolCallId: "call_2",
			toolKey: { sourceKind: "extension", ownerId: "omo", originalName: "zgw_aside", registrationDigest: "d".repeat(64) },
			operation: "open_owned", args: { operation: "open_owned", url: "https://example.com" }, scope: null });
		const ran = w.store.getAgentActivation(continuation!.id)!;
		w.store.settleAgentActivation({ activationId: ran.id, expectedRevision: ran.revision, settlementId: "settled:cont", ownedInFlight: 0, reconciled: true }, fresh);
		strictEqual(w.store.getAgentRequest(w.parent.request.id)?.state, "waiting_owner");
		ownerInput(w);
		deepStrictEqual([w.store.getAgentRequest(w.parent.request.id)?.state, replies(w, w.parent.request.id), w.store.getAgentActivation(continuation!.id)?.state], ["waiting_owner", 0, ran.state]);
		// And the owner's Stop ends the request but leaves that earlier continuation as it was.
		await w.hub.interrupt("target");
		deepStrictEqual([w.store.getAgentRequest(w.parent.request.id)?.state, replies(w, w.parent.request.id), w.store.getAgentActivation(continuation!.id)?.state], ["interrupted", 1, ran.state]);
	}) },
	{ name: "T23-Q1 the owner's Stop while the request is parked ends that request only and tells its requester once; a later allow resumes nothing", run: m => withWorld(m, async (w) => {
		// Operator Q1 decision (F4): "R을 멈추려면 카드에서 거부하거나 Stop을 누르면 됩니다. 그 경우 R만 끝나고 C에게 알립니다." Attempt 1 pinned the opposite.
		const card = w.card();
		w.settle();
		ownerInput(w);
		await w.hub.interrupt("target");
		deepStrictEqual([w.store.getAgentRequest(w.parent.request.id)?.state, replies(w, w.parent.request.id)], ["interrupted", 1]);
		strictEqual(w.store.endHeldOnOwnerStop("target"), 0);
		// F10 (attempt 3): R's card closed with R, so a later allow is refused and resumes nothing.
		await rejects(w.answer(card.decisionId, "allow"), { actual: 409 });
		deepStrictEqual([w.continuations().length, replies(w, w.parent.request.id)], [0, 1]);
	}) },
	{ name: "T23-A3 F10 the owner's Stop that ends a parked request closes its 294 card, so the requester's reply is its next input", run: m => withWorld(m, async (w) => {
		const card = w.card();
		// The card route publishes a new card through the inbox refresh; the inbox knows it as pending.
		w.service.refresh();
		w.settle();
		ownerInput(w);
		await w.hub.interrupt("target");
		const reply = w.store.agentActivations(w.parent.request.id).find(a => a.direction === "reply");
		deepStrictEqual([w.store.getDecision(card.decisionId)?.status, w.store.getDecision(card.decisionId)?.reason, w.store.toolPermissions.requestByDecision(card.decisionId)?.state,
			w.store.nextAgentInput(w.parent.request.requesterConv)?.activation.id], ["closed", "collaboration_request_ended", "cancelled", reply?.id]);
		// The Hub refreshed the inbox, so the owner's pages saw the card resolve (DecisionService records it once).
		const owner = w.store.getDecision(card.decisionId)!.ownerConv;
		strictEqual(w.store.eventsAfter(owner, 0, -1).filter(e => e.type === "action.resolved" && typeof e.data === "object" && e.data !== null &&
			"decisionId" in e.data && e.data.decisionId === card.decisionId).length, 1);
	}) },
	// Work 63902443 (bug 607 sweep): an agent's Stop wakes the requesters itself, also when it ends nothing, so a final reply
	// that waited while the Hub was not ready is taken at that Stop.
	{ name: "T23-A3 F11 an agent's Stop on a ready Hub takes a final reply queued while the Hub was not ready", run: m => withWorld(m, async (w) => {
		w.card();
		w.settle();
		strictEqual(w.store.endHeldOnOwnerStop("target"), 1);
		// The Store's collaboration flush (one microtask later) wakes a Hub that is not ready: the reply stays queued.
		await new Promise<void>((resolve) => queueMicrotask(resolve));
		strictEqual(w.store.finalRepliesQueued(), true);
		// The engine-less Hub is marked ready so the requester's wake runs its whole path (its dispatch then fails for lack of an engine).
		(w.hub as unknown as { omoStatus: string }).omoStatus = "ready";
		await w.hub.interrupt("target");
		strictEqual(w.store.finalRepliesQueued(), false);
	}) },
	{ name: "T23-A3 F11 a refusal that queues a result-less final reply is signalled to the Hub until the reply is taken", run: m => withWorld(m, async (w) => {
		w.card();
		w.settle();
		strictEqual(w.store.finalRepliesQueued(), false);
		strictEqual(w.store.endHeldOnOwnerStop("target"), 1);
		strictEqual(w.store.finalRepliesQueued(), true);
		strictEqual(w.store.takeFinalReplies().length, 1);
		strictEqual(w.store.finalRepliesQueued(), false);
	}) },
	{ name: "T23-A3 F10 the owner's cancel of a request held on its card closes that card, so the requester's reply is its next input", run: m => withWorld(m, async (w) => {
		const card = w.card();
		w.settle();
		const request = w.store.getAgentRequest(w.parent.request.id)!;
		w.store.cancelAgentRequestAsOwner({ requestId: request.id, expectedRevision: request.revision, reason: "owner" });
		const reply = w.store.agentActivations(request.id).find(a => a.direction === "reply");
		deepStrictEqual([w.store.getAgentRequest(request.id)?.state, w.store.getDecision(card.decisionId)?.status, w.store.toolPermissions.requestByDecision(card.decisionId)?.state,
			w.store.nextAgentInput(request.requesterConv)?.activation.id], ["cancelled", "closed", "cancelled", reply?.id]);
	}) },
];

type StoreWorld = ReturnType<typeof storeWorld>;
const OWNER_REF = "owner:fixture";
const intentsOn = (w: StoreWorld, conv: string) => w.store.eventsAfter(conv, 0, -1).filter(e => e.type === "agent.collaboration.input" &&
	typeof e.data === "object" && e.data !== null && "origin" in e.data && e.data.origin === "collaboration_stage");
async function withStore(m: Modules, body: (w: StoreWorld) => void): Promise<void> {
	const w = storeWorld(m.storage);
	try { body(w); } finally { w.close(); }
}
/** Main (an owner turn) stages the result artifact it holds for agent B; the owner answers; an allow is claimed and sealed. */
function ownerStage(w: StoreWorld, choice: "allow" | "deny", seal = true) {
	const p = publication(w);
	const seq = w.store.appendEvent("main", "message.user", { text: "T23 SEND IT" }).seq;
	const source = { ...w.main, inputId: `owner:main:${seq}`, ownerInputRevision: seq };
	w.store.recordAgentBinding(source);
	const pending = w.store.beginAgentStage({ operationKey: "t23:stage", source: { kind: "artifact", requestId: p.requestId, artifactId: p.artifact.id, grantId: p.grant.grantId,
		grantRevision: p.grant.revision, sha256: p.artifact.sha256 }, target: { agentId: "B", convId: "B", lifecycleEpoch: 1 }, ownerPrincipalRef: OWNER_REF, authority: null }, source, w.gate);
	return { p, source, transferId: pending.transferId, answer: () => answerStage(w, pending.transferId, pending.scopeDigest, choice, p.artifact.sha256, seal) };
}
function answerStage(w: StoreWorld, transferId: string, scopeDigest: string, choice: "allow" | "deny", sha256: string, seal: boolean, gate: StoreWorld["gate"] = w.gate) {
	const answered = w.store.answerAgentStage({ transferId, expectedRevision: 1, submissionId: crypto.randomUUID(), scopeDigest, choice, ownerPrincipalRef: OWNER_REF }, gate);
	if (choice === "allow" && seal) {
		const staging = w.store.claimAgentStage(transferId, answered.revision, gate);
		w.store.sealAgentStage({ transferId, expectedRevision: staging.revision, sha256, bytes: 10, mediaType: "application/pdf", name: "copy.pdf", sealedName: `sealed-${transferId}` }, gate);
	}
}
/** B executes main's request R, asks C a question, C's result artifact reaches B's reply run, and that run stages it for D. */
function executionStage(w: StoreWorld, gate: StoreWorld["gate"] = w.gate) {
	// B's owner has written to B once, so B's bindings name a stored owner input revision (the busy check compares it).
	const ownerB = w.store.appendEvent("B", "message.user", { text: "B OWNER" }).seq;
	w.store.recordAgentBinding({ ...w.store.agentBinding("B")!, inputId: "owner:B:1", ownerInputRevision: ownerB });
	const r = w.store.acceptAgentRequest({ toolCallId: "t23:r", targetAgentId: "B", kind: "task", text: "r", files: [] }, w.main, gate);
	const b = storeConsume(w, r.requestId);
	const q = w.store.acceptAgentRequest({ toolCallId: "t23:q", targetAgentId: "C", kind: "question", text: "q", files: [] }, b, gate);
	storeSettle(w, b);
	const c = storeConsume(w, q.requestId);
	const running = w.store.getAgentRequest(q.requestId)!;
	const [file] = w.store.prepareAgentResult({ requestId: q.requestId, expectedRevision: running.revision,
		files: [{ sha256: "c".repeat(64), bytes: 10, mediaType: "application/pdf", name: "c.pdf", sealedName: "sealed-c" }] }, c);
	storeSettle(w, c);
	const prepared = w.store.getAgentRequest(q.requestId)!;
	const result = w.store.commitAgentResult({ requestId: q.requestId, expectedRevision: prepared.revision, toolCallId: "result:c", text: "C DONE", outcome: "completed", artifacts: [file!.id] }, c, gate);
	const reply = w.store.agentActivations(q.requestId).find(a => a.direction === "reply")!;
	const rb = { ...w.store.agentBinding("B")!, activationId: reply.id, inputId: reply.inputId };
	w.store.recordAgentBinding(rb);
	const claimed = w.store.claimAgentActivation({ activationId: reply.id, expectedRevision: reply.revision, requestRevision: w.store.getAgentRequest(q.requestId)!.revision }, rb, w.gate);
	w.store.recordAgentActivationEvidence({ activationId: claimed.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: `entry:${claimed.id}` }, rb);
	const artifact = result.manifest[0]!, grant = w.store.agentArtifactGrant(artifact.id, "B", q.requestId)!;
	const pending = w.store.beginAgentStage({ operationKey: "t23:exec-stage", source: { kind: "artifact", requestId: q.requestId, artifactId: artifact.id, grantId: grant.grantId,
		grantRevision: grant.revision, sha256: artifact.sha256 }, target: { agentId: "D", convId: "D", lifecycleEpoch: 1 }, ownerPrincipalRef: OWNER_REF, authority: null }, rb, gate);
	return { requestId: r.requestId, rb, transferId: pending.transferId, answer: () => answerStage(w, pending.transferId, pending.scopeDigest, "allow", artifact.sha256, true, gate) };
}
/** An authority gate over the store world whose access view of each agent the guard sets. */
function authorityGate(w: StoreWorld) {
	const views = new Map<string, { accessState: "open" | "blocked"; authorityEpoch: number }>();
	const gate = { ...w.gate, mode: "authority" as const, access: (_tx: unknown, agentId: string) => ({ agentId, lifecycleEpoch: w.store.ensureAgentLifecycle(agentId),
		accessState: views.get(agentId)?.accessState ?? "open" as const, authorityEpoch: views.get(agentId)?.authorityEpoch ?? 1, policyRevision: 0 }) } as unknown as StoreWorld["gate"];
	return { gate, views };
}

export const Q2_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T23-A2 F2 a definite refusal ends an owner turn's stage continuation so it never holds the queue; an execution's stage is not affected", run: async m => {
		await withStore(m, (w) => {
		const s = ownerStage(w, "allow");
		s.answer();
		w.store.dispatchCollaborationStage(s.transferId, w.gate);
		strictEqual(w.store.nextStageInput("main")?.stage.transferId, s.transferId);
		w.store.rejectStageInput(s.transferId, "collaboration_security_review_required");
		strictEqual(w.store.nextStageInput("main"), null);
		});
		await withStore(m, (w) => {
			const e = executionStage(w);
			w.store.rejectStageInput(e.transferId, "collaboration_security_review_required");
			strictEqual(w.store.eventsAfter("B", 0, -1).filter(x => x.type === "agent.collaboration.stage.rejected").length, 0);
		});
	} },
	{ name: "T23-Q2 an allowed stage whose export has not finished queues nothing yet", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "allow", false);
		s.answer();
		strictEqual(w.store.dispatchCollaborationStage(s.transferId, w.gate), null);
		deepStrictEqual([intentsOn(w, "main").length, w.store.nextStageInput("main")], [0, null]);
	}) },
	{ name: "T23-Q2 an owner turn's sealed stage is queued once for its source; a second dispatch returns the same continuation", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "allow");
		s.answer();
		deepStrictEqual(w.store.dispatchCollaborationStage(s.transferId, w.gate), { conv: "main", activation: null });
		deepStrictEqual(w.store.dispatchCollaborationStage(s.transferId, w.gate), { conv: "main", activation: null });
		strictEqual(intentsOn(w, "main").length, 1);
		strictEqual(w.store.nextStageInput("main")?.stage.transferId, s.transferId);
		w.store.createConversation("t23-idle", "Idle");
		strictEqual(w.store.nextStageInput("t23-idle"), null, "a conversation that never had an input has no continuation");
		const payload = w.store.collaborationStagePayload(s.transferId);
		deepStrictEqual([payload.state, payload.artifactId], ["staged", w.store.agentStage(s.transferId)?.artifactId]);
	}) },
	{ name: "T23-Q2 the continuation is admitted once under its own binding, keeps the stage, sends the sealed file and is never queued again", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "allow");
		s.answer();
		w.store.dispatchCollaborationStage(s.transferId, w.gate);
		const stage = w.store.agentStage(s.transferId)!;
		const fresh = { ...s.source, inputId: "t23:stage-input", stageContinuationId: stage.continuationId };
		const input = w.store.admitStageInput({ transferId: s.transferId, previousBinding: s.source, wireMessage: "stage" }, fresh, w.gate);
		deepStrictEqual((input.data as { origin: string; input_ref: unknown }).input_ref, { transferId: s.transferId, continuationId: stage.continuationId, activation_id: null });
		deepStrictEqual([w.store.agentStage(s.transferId)?.state, w.store.nextStageInput("main")], ["staged", null]);
		const sent = w.store.acceptAgentRequest({ toolCallId: "t23:send", targetAgentId: "B", kind: "question", text: "here is the file", files: [stage.artifactId!] }, fresh, w.gate);
		deepStrictEqual([w.store.agentArtifact(stage.artifactId!)?.requestId, w.store.agentArtifact(stage.artifactId!)?.state], [sent.requestId, "committed"]);
	}) },
	{ name: "T23-Q2 the owner turn's continuation is consumed only with the native entry of its own input", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "allow");
		s.answer();
		w.store.dispatchCollaborationStage(s.transferId, w.gate);
		const stage = w.store.agentStage(s.transferId)!;
		const fresh = { ...s.source, inputId: "t23:stage-input", stageContinuationId: stage.continuationId };
		const input = w.store.admitStageInput({ transferId: s.transferId, previousBinding: s.source, wireMessage: "stage" }, fresh, w.gate);
		strictEqual(codeOf(() => w.store.consumeMainInput(input)), "consumption_evidence_required");
		w.store.rebuildLedger("main", fresh.sessionPath, fresh.durableSessionId, [{ entryId: "entry:stage", parentId: null, type: "message", role: "user", ts: null, stopReason: null,
			customType: null, notificationId: null, clientInputId: "other-input", text: "stage", data: null }], "entry:stage");
		strictEqual(codeOf(() => w.store.consumeMainInput(input, { entry: w.store.ledgerUser(fresh.sessionPath, { clientInputId: "other-input" })!, durableId: fresh.durableSessionId })), "consumption_evidence_required");
		w.store.rebuildLedger("main", fresh.sessionPath, fresh.durableSessionId, [{ entryId: "entry:stage", parentId: null, type: "message", role: "user", ts: null, stopReason: null,
			customType: null, notificationId: null, clientInputId: fresh.inputId, text: "stage", data: null }], "entry:stage");
		ok(w.store.consumeMainInput(input, { entry: w.store.ledgerUser(fresh.sessionPath, { clientInputId: fresh.inputId })!, durableId: fresh.durableSessionId }));
	}) },
	{ name: "T23-Q2 an unrelated input that binds the source first invalidates the staged file and its continuation is skipped, never holding the queue", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "allow");
		s.answer();
		w.store.dispatchCollaborationStage(s.transferId, w.gate);
		w.store.recordAgentBinding({ ...s.source, inputId: "t23:other-input" });
		deepStrictEqual([w.store.agentStage(s.transferId)?.state, w.store.nextStageInput("main")], ["invalidated", null]);
	}) },
	{ name: "T23-Q2 admission refuses a binding that does not name the stage and an owner input that arrived since", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "allow");
		s.answer();
		w.store.dispatchCollaborationStage(s.transferId, w.gate);
		const stage = w.store.agentStage(s.transferId)!;
		strictEqual(codeOf(() => w.store.admitStageInput({ transferId: s.transferId, previousBinding: s.source, wireMessage: "stage" }, { ...s.source, inputId: "t23:x" }, w.gate)), "stage_resume_conflict");
		const later = w.store.appendEvent("main", "message.user", { text: "LATER" }).seq;
		strictEqual(codeOf(() => w.store.admitStageInput({ transferId: s.transferId, previousBinding: s.source, wireMessage: "stage" },
			{ ...s.source, inputId: "t23:y", stageContinuationId: stage.continuationId, ownerInputRevision: later }, w.gate)), "conversation_busy");
		strictEqual(w.store.nextStageInput("main")?.stage.transferId, s.transferId);
	}) },
	{ name: "T23-Q2 a denied stage continues its source with the denied outcome; the request goes on", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "deny");
		s.answer();
		deepStrictEqual(w.store.dispatchCollaborationStage(s.transferId, w.gate), { conv: "main", activation: null });
		const payload = w.store.collaborationStagePayload(s.transferId);
		deepStrictEqual([payload.state, payload.artifactId, payload.errorCode], ["denied", undefined, "transfer_denied"]);
	}) },
	{ name: "T23-Q2 an owner input before the allow invalidates the waiting stage: the allow is refused and nothing resumes", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "allow");
		const seq = w.store.appendEvent("main", "message.user", { text: "STEER" }).seq;
		w.store.recordAgentBinding({ ...s.source, inputId: "owner:main:steer", ownerInputRevision: seq });
		strictEqual(codeOf(() => s.answer()), "transfer_scope_changed");
		deepStrictEqual([w.store.agentStage(s.transferId)?.state, w.store.dispatchCollaborationStage(s.transferId, w.gate), w.store.nextStageInput("main")], ["invalidated", null, null]);
	}) },
	{ name: "T23-Q2 an execution's stage waits for its asking run to settle, then continues that request once as an owner_answer activation", run: m => withStore(m, (w) => {
		const s = executionStage(w);
		s.answer();
		strictEqual(w.store.dispatchCollaborationStage(s.transferId, w.gate), null);
		storeSettle(w, s.rb);
		const continued = w.store.dispatchCollaborationStage(s.transferId, w.gate);
		ok(continued?.activation);
		deepStrictEqual([continued.conv, continued.activation.direction, continued.activation.requestId], ["B", "owner_answer", s.requestId]);
		strictEqual(w.store.dispatchCollaborationStage(s.transferId, w.gate)?.activation?.id, continued.activation.id);
		deepStrictEqual(w.store.getEvent(continued.activation.inputSeq)?.data, { origin: "collaboration_stage", transferId: s.transferId,
			continuationId: w.store.agentStage(s.transferId)?.continuationId, decisionRevision: w.store.agentStage(s.transferId)?.decisionRevision });
	}) },
	{ name: "T23-Q2 the execution's continuation is admitted only under a binding that names its stage", run: m => withStore(m, (w) => {
		const s = executionStage(w);
		s.answer();
		storeSettle(w, s.rb);
		const activation = w.store.dispatchCollaborationStage(s.transferId, w.gate)!.activation!;
		const request = w.store.getAgentRequest(s.requestId)!, stage = w.store.agentStage(s.transferId)!;
		const admit = (fresh: typeof s.rb) => w.store.admitAgentInput({ activationId: activation.id, activationRevision: activation.revision, requestRevision: request.revision,
			previousBinding: s.rb, wireMessage: "stage", nativeIdentity: true }, fresh, w.gate);
		strictEqual(codeOf(() => admit({ ...s.rb, activationId: activation.id, inputId: activation.inputId })), "input_source_mismatch");
		const input = admit({ ...s.rb, activationId: activation.id, inputId: activation.inputId, stageContinuationId: stage.continuationId });
		deepStrictEqual((input.data as { input_ref: unknown }).input_ref, { transferId: s.transferId, continuationId: stage.continuationId, activation_id: activation.id });
		strictEqual(w.store.agentStage(s.transferId)?.state, "staged");
	}) },
	{ name: "T23-Q2 revoke (blocked access), an authority epoch change and a lifecycle change each refuse the stage's continuation", run: m => withStore(m, (w) => {
		const { gate, views } = authorityGate(w);
		const s = executionStage(w, gate);
		s.answer();
		storeSettle(w, s.rb);
		views.set("B", { accessState: "blocked", authorityEpoch: 2 });
		strictEqual(codeOf(() => w.store.dispatchCollaborationStage(s.transferId, gate)), "agent_access_blocked");
		views.set("B", { accessState: "open", authorityEpoch: 2 });
		strictEqual(codeOf(() => w.store.dispatchCollaborationStage(s.transferId, gate)), "authority_epoch_mismatch");
		views.delete("B");
		w.store.advanceAgentLifecycle("B", w.store.ensureAgentLifecycle("B"));
		strictEqual(codeOf(() => w.store.dispatchCollaborationStage(s.transferId, gate)), "lifecycle_conflict");
		deepStrictEqual([intentsOn(w, "B").length, w.store.agentActivations(s.requestId).filter(a => a.direction === "owner_answer").length], [0, 0]);
	}) },
	{ name: "T23-Q2 a stage without an owner decision has no continuation, and an unknown transfer has no outcome", run: m => withStore(m, (w) => {
		const path = w.store.beginAgentStage({ operationKey: "t23:path", source: { kind: "agent_path", path: "brief.txt", sha256: "a".repeat(64) },
			target: { agentId: "B", convId: "B", lifecycleEpoch: 1 }, ownerPrincipalRef: OWNER_REF, authority: null }, w.main, w.gate);
		strictEqual(codeOf(() => w.store.dispatchCollaborationStage(path.transferId, w.gate)), "stage_not_found");
		strictEqual(codeOf(() => w.store.collaborationStagePayload("t23-unknown-transfer")), "stage_not_found");
	}) },
	{ name: "T23-Q2 a staged file that was invalidated is reported without its artifact", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "allow");
		s.answer();
		w.store.recordAgentBinding({ ...s.source, inputId: "t23:other-input" });
		const payload = w.store.collaborationStagePayload(s.transferId);
		deepStrictEqual([payload.state, payload.artifactId], ["invalidated", undefined]);
	}) },
	{ name: "T23-Q2 a denied owner-turn stage whose binding was replaced can no longer continue and is skipped", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "deny");
		s.answer();
		w.store.recordAgentBinding({ ...s.source, inputId: "t23:other-input" });
		strictEqual(w.store.agentStage(s.transferId)?.state, "denied");
		strictEqual(codeOf(() => w.store.dispatchCollaborationStage(s.transferId, w.gate)), "transfer_scope_changed");
		strictEqual(w.store.nextStageInput("main"), null);
	}) },
	{ name: "T23-Q2 the stage decision is re-read: a changed revision, a missing submission or a reopened status refuses the continuation", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "allow");
		s.answer();
		const decisionId = w.store.agentStage(s.transferId)!.decisionId!;
		const store = (w.store as unknown as { db: import("bun:sqlite").Database }).db;
		const saved = store.query<{ revision: number; submission_id: string; status: string }, [string]>("SELECT revision, submission_id, status FROM decisions WHERE id=?").get(decisionId)!;
		for (const tamper of ["revision=revision+1", "submission_id=NULL", "status='pending'"]) {
			store.query(`UPDATE decisions SET ${tamper} WHERE id=?`).run(decisionId);
			strictEqual(codeOf(() => w.store.dispatchCollaborationStage(s.transferId, w.gate)), "transfer_scope_changed", tamper);
			store.query("UPDATE decisions SET revision=?, submission_id=?, status=? WHERE id=?").run(saved.revision, saved.submission_id, saved.status, decisionId);
		}
		w.store.setThread("main", "session:main-rotated");
		strictEqual(codeOf(() => w.store.dispatchCollaborationStage(s.transferId, w.gate)), "transfer_scope_changed");
		strictEqual(intentsOn(w, "main").length, 0);
	}) },
	{ name: "T23-Q2 an execution's stage of a request that has ended has no continuation", run: m => withStore(m, (w) => {
		const s = executionStage(w);
		s.answer();
		storeSettle(w, s.rb);
		const request = w.store.getAgentRequest(s.requestId)!;
		w.store.cancelAgentRequestAsOwner({ requestId: s.requestId, expectedRevision: request.revision, reason: "owner" });
		ok(["cancelled", "cancel_requested"].includes(w.store.getAgentRequest(s.requestId)!.state));
		strictEqual(codeOf(() => w.store.dispatchCollaborationStage(s.transferId, w.gate)), "transfer_scope_changed");
	}) },
	{ name: "T23-Q2 admission of an execution's stage continuation re-reads the outcome (a rotated session refuses it)", run: m => withStore(m, (w) => {
		const s = executionStage(w);
		s.answer();
		storeSettle(w, s.rb);
		const activation = w.store.dispatchCollaborationStage(s.transferId, w.gate)!.activation!;
		const request = w.store.getAgentRequest(s.requestId)!, stage = w.store.agentStage(s.transferId)!;
		w.store.setThread("B", "session:B-rotated");
		strictEqual(codeOf(() => w.store.admitAgentInput({ activationId: activation.id, activationRevision: activation.revision, requestRevision: request.revision,
			previousBinding: s.rb, wireMessage: "stage", nativeIdentity: true }, { ...s.rb, activationId: activation.id, inputId: activation.inputId, stageContinuationId: stage.continuationId }, w.gate)), "transfer_scope_changed");
	}) },
	{ name: "T23-Q2 the owner-turn continuation's admission refuses every binding that is not its own fresh input, and waits while the owner's turn is open", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "allow");
		s.answer();
		w.store.dispatchCollaborationStage(s.transferId, w.gate);
		const stage = w.store.agentStage(s.transferId)!;
		const good = { ...s.source, inputId: "t23:stage-input", stageContinuationId: stage.continuationId };
		const admit = (fresh: typeof good, input: Partial<{ transferId: string; previousBinding: typeof s.source }> = {}) =>
			codeOf(() => w.store.admitStageInput({ transferId: s.transferId, previousBinding: s.source, wireMessage: "stage", ...input }, fresh, w.gate));
		strictEqual(admit(good, { transferId: "t23-other-transfer" }), "stage_resume_conflict");
		strictEqual(admit(good, { previousBinding: { ...s.source, inputId: "not-current" } }), "stage_resume_conflict");
		strictEqual(admit({ ...good, activationId: "t23-activation" }), "stage_resume_conflict");
		strictEqual(admit({ ...good, readContinuationId: "t23-read" }), "stage_resume_conflict");
		strictEqual(admit({ ...good, inputId: s.source.inputId }), "stage_resume_conflict");
		strictEqual(admit({ ...good, sessionPath: "session:other" }), "stage_resume_conflict");
		strictEqual(admit({ ...good, lifecycleEpoch: good.lifecycleEpoch + 1 }), "stage_resume_conflict");
		const pending = w.store.appendEvent("main", "main.user.pending", { message_seq: s.source.ownerInputRevision });
		strictEqual(admit(good), "conversation_busy");
		w.store.appendEvent("main", "main.user.dispatched", { message_seq: s.source.ownerInputRevision, input_seq: pending.seq });
		const open = w.store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: s.source.ownerInputRevision }, session_path: s.source.sessionPath });
		strictEqual(admit(good), "conversation_busy");
		w.store.appendEvent("main", "turn.completed", { source: { origin: "user", input_ref: { message_seq: s.source.ownerInputRevision } }, input_seq: open.seq });
		w.store.setThread("main", "session:main-rotated");
		strictEqual(admit(good), "transfer_scope_changed");
	}) },
	{ name: "T23-Q2 the owner-turn continuation is consumed only with matching native evidence: session, durable session, role and its own input", run: m => withStore(m, (w) => {
		const s = ownerStage(w, "allow");
		s.answer();
		w.store.dispatchCollaborationStage(s.transferId, w.gate);
		const stage = w.store.agentStage(s.transferId)!;
		const fresh = { ...s.source, inputId: "t23:stage-input", stageContinuationId: stage.continuationId };
		const input = w.store.admitStageInput({ transferId: s.transferId, previousBinding: s.source, wireMessage: "stage" }, fresh, w.gate);
		deepStrictEqual([(input.data as { native_identity: unknown }).native_identity, (input.data as { authored_binding: unknown }).authored_binding], [true, fresh]);
		const ledger = (sessionPath: string, durable: string, role: string) => {
			w.store.rebuildLedger("main", sessionPath, durable, [{ entryId: "entry:stage", parentId: null, type: "message", role, ts: null, stopReason: null,
				customType: null, notificationId: null, clientInputId: fresh.inputId, text: "stage", data: null }], "entry:stage");
			return w.store.ledgerUser(sessionPath, { clientInputId: fresh.inputId });
		};
		const other = ledger("session:main-other", fresh.durableSessionId, "user");
		strictEqual(codeOf(() => w.store.consumeMainInput(input, { entry: other!, durableId: fresh.durableSessionId })), "consumption_evidence_required");
		const own = ledger(fresh.sessionPath, "durable:other", "user");
		strictEqual(codeOf(() => w.store.consumeMainInput(input, { entry: own!, durableId: fresh.durableSessionId })), "consumption_evidence_required");
		strictEqual(codeOf(() => w.store.consumeMainInput(input, { entry: own!, durableId: "durable:other" })), "consumption_evidence_required");
		const assistant = ledger(fresh.sessionPath, fresh.durableSessionId, "assistant") ?? { ...own!, role: "assistant" };
		strictEqual(codeOf(() => w.store.consumeMainInput(input, { entry: { ...assistant, role: "assistant" }, durableId: fresh.durableSessionId })), "consumption_evidence_required");
		const good = ledger(fresh.sessionPath, fresh.durableSessionId, "user")!;
		// One field of the reported native entry differs from the stored input at a time.
		for (const entry of [{ ...good, sessionPath: "session:main-other" }, { ...good, clientInputId: "other-input" }, { ...good, role: "assistant" }]) {
			strictEqual(codeOf(() => w.store.consumeMainInput(input, { entry, durableId: fresh.durableSessionId })), "consumption_evidence_required", JSON.stringify(entry));
		}
		ok(w.store.consumeMainInput(input, { entry: good, durableId: fresh.durableSessionId }));
	}) },
	{ name: "T23-Q2 an execution's stage continuation is consumed through its activation evidence", run: m => withStore(m, (w) => {
		const s = executionStage(w);
		s.answer();
		storeSettle(w, s.rb);
		const activation = w.store.dispatchCollaborationStage(s.transferId, w.gate)!.activation!;
		const request = w.store.getAgentRequest(s.requestId)!, stage = w.store.agentStage(s.transferId)!;
		const fresh = { ...s.rb, activationId: activation.id, inputId: activation.inputId, stageContinuationId: stage.continuationId };
		const input = w.store.admitAgentInput({ activationId: activation.id, activationRevision: activation.revision, requestRevision: request.revision,
			previousBinding: s.rb, wireMessage: "stage", nativeIdentity: true }, fresh, w.gate);
		w.store.rebuildLedger("B", fresh.sessionPath, fresh.durableSessionId, [{ entryId: "entry:b-stage", parentId: null, type: "message", role: "user", ts: null, stopReason: null,
			customType: null, notificationId: null, clientInputId: fresh.inputId, text: "stage", data: null }], "entry:b-stage");
		ok(w.store.consumeMainInput(input, { entry: w.store.ledgerUser(fresh.sessionPath, { clientInputId: fresh.inputId })!, durableId: fresh.durableSessionId }));
		strictEqual(w.store.getAgentActivation(activation.id)?.state, "consumed");
	}) },
	{ name: "T23-Q2 the bridge binds a stage continuation only as a reserved peer input, keeps it writable, and refuses it beside a read continuation", run: async (m) => {
		const f = bridgeFixture(m.extension);
		const bind = (binding: Record<string, unknown>, extra: Record<string, unknown> = {}) => () => f.handlers.get("zgw.agent_collaboration_bind")?.({ ...f.bind,
			identity: { ...f.bind.identity, activationId: null }, binding: { ...f.bind.binding, activationId: null, ...binding }, requestId: null, rootId: null, ...extra });
		throws(bind({ stageContinuationId: "stage-continuation" }, { inputEvidence: "client_entry" }), /reservation_required/);
		throws(bind({ stageContinuationId: "" }, { inputEvidence: "client_entry", reservationId: "r1" }), /invalid_binding/);
		throws(bind({ stageContinuationId: "stage-continuation", readContinuationId: "read" }, { inputEvidence: "client_entry", reservationId: "r2",
			read: { operation: "read", requestId: "request", artifactId: "artifact" } }), /invalid_binding/);
		ok(bind({ stageContinuationId: "stage-continuation" }, { inputEvidence: "client_entry", reservationId: "r3" })());
		strictEqual(f.control?.isPeer(), true);
		f.handlers.get("zgw.agent_collaboration_reservation")?.({ action: "arm", reservationId: "r3", identity: { ...f.bind.identity, activationId: null } });
		// Writable, unlike a read continuation: general tools stay usable under the bound stage continuation.
		f.control?.assertGeneralTool();
		// The same reservation rule for the other inputs: an owner input never carries a reservation; a peer or a read continuation needs one.
		const other = bridgeFixture(m.extension), bindOther = (identity: Record<string, unknown>, binding: Record<string, unknown>, extra: Record<string, unknown>) => () =>
			other.handlers.get("zgw.agent_collaboration_bind")?.({ ...other.bind, identity: { ...other.bind.identity, ...identity }, binding: { ...other.bind.binding, ...binding }, ...extra });
		throws(bindOther({ activationId: null, inputId: "owner-1" }, { activationId: null, inputId: "owner-1" }, { requestId: null, rootId: null, inputEvidence: "client_entry", reservationId: "o1" }), /invalid_binding/);
		throws(bindOther({ inputId: "peer-1" }, { inputId: "peer-1" }, { reservationId: "p0" }), /invalid_binding/);
		throws(bindOther({ inputId: "peer-2" }, { inputId: "peer-2" }, { inputEvidence: "client_entry" }), /reservation_required/);
		throws(bindOther({ activationId: null, inputId: "read-1" }, { activationId: null, inputId: "read-1", readContinuationId: "read" },
			{ requestId: null, rootId: null, inputEvidence: "client_entry", read: { operation: "read", requestId: "request", artifactId: "artifact" } }), /reservation_required/);
		ok(bindOther({ activationId: null, inputId: "owner-2" }, { activationId: null, inputId: "owner-2" }, { requestId: null, rootId: null, inputEvidence: "client_entry" })());
		strictEqual(other.control?.isPeer(), false);
		ok(bindOther({ inputId: "peer-3" }, { inputId: "peer-3" }, { inputEvidence: "client_entry", reservationId: "p3" })());
		strictEqual(other.control?.isPeer(), true);
	} },
];

/** Todo 23 lines: the stored-value re-read of a 294 outcome, the final publish authority check and its definite refusal. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	// D1: the 294 outcome is re-read against the asking execution's own binding.
	{ file: "src/store.ts", anchor: "if (this.getConversation(binding.convId)?.threadId !== binding.sessionPath) throw new CollaborationStoreError(\"permission_outcome_conflict\");", lines: 2 },
	{ file: "src/agent/collaboration-admission.ts", anchor: "const binding = this.store.getAgentActivation(outcome.blockedActivationId)?.binding;", lines: 2 },
	// D3: the final publish re-checks the executing agent's authority and refuses definitely.
	{ file: "src/store.ts", anchor: "return { result: this.commitAgentResult({ ...intent, expectedRevision: request.revision }, activation.binding, gateFor(request)), missing: false };", lines: 1 },
	{ file: "src/store.ts", anchor: "if (!(error instanceof CollaborationStoreError) || !COLLABORATION_DEFINITE_REFUSALS.has(error.code)) throw error;", lines: 4 },
	{ file: "src/store.ts", anchor: "// The executing agent publishes under the authority its execution started with", lines: 3 },
	{ file: "src/store.ts", anchor: "private refuseAgentRequest(request: AgentRequest, code: string): void {" },
	// Q1: park, then resume on allow.
	{ file: "src/agent/collaboration-admission.ts", anchor: "if (outcome.outcome !== \"allowed\" && this.store.agentInputOvertaken(binding)) {", lines: 4 },
	{ file: "src/store.ts", anchor: "&& !this.agentRequestHeldOnPermission(request.id)) {", lines: 1 },
	{ file: "src/store.ts", anchor: "agentInputOvertaken(binding: CollaborationBinding): boolean {" },
	{ file: "src/store.ts", anchor: "private agentRequestHeldOnPermission(requestId: string): boolean {" },
	{ file: "src/store.ts", anchor: "endParkedPermission(outcome: CollaborationPermissionOutcome, binding: CollaborationBinding, gate: CollaborationGate): AgentRequest {" },
	{ file: "src/store.ts", anchor: "refuseHeldAgentRequest(requestId: string, code: string): void {" },
	{ file: "src/hub.ts", anchor: "if (COLLABORATION_DEFINITE_REFUSALS.has(error.code)) {", lines: 4 },
	{ file: "src/hub.ts", anchor: "const activation = this.collaboration.permission(outcome);", lines: 6 },
	// Q2: the stage continuation.
	{ file: "src/store.ts", anchor: "if (binding.stageContinuationId === stage.continuationId) continue;", lines: 1 },
	{ file: "src/store.ts", anchor: "if (!stage || binding.stageContinuationId !== stage.continuationId) throw new CollaborationStoreError(\"input_source_mismatch\");", lines: 2 },
	{ file: "src/store.ts", anchor: "const actor = current?.stageContinuationId === stage.continuationId ? current : stage.sourceBinding;", lines: 1 },
	{ file: "src/store.ts", anchor: "if (source.origin === \"collaboration_stage\" && source.input_ref.activation_id === null) {", lines: 10 },
	{ file: "src/store.ts", anchor: "collaborationStageTransfers(activationId: string): string[] {" },
	{ file: "src/store.ts", anchor: "dispatchCollaborationStage(transferId: string, gate: CollaborationGate): { readonly conv: string; readonly activation: AgentActivation | null } | null {" },
	{ file: "src/store.ts", anchor: "private assertCollaborationStage(stage: AgentArtifactStage, gate: CollaborationGate): void {" },
	{ file: "src/store.ts", anchor: "collaborationStagePayload(transferId: string): Record<string, unknown> {" },
	{ file: "src/store.ts", anchor: "nextStageInput(conv: string): { readonly stage: AgentArtifactStage; readonly seq: number } | null {" },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "const continuation = identity.activationId !== null || b.readContinuationId !== undefined || b.stageContinuationId !== undefined;", lines: 3 },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "(b.stageContinuationId !== undefined && (!text(b.stageContinuationId) || b.readContinuationId !== undefined))) return fail(\"invalid_binding\");", lines: 1 },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "...(typeof b.stageContinuationId === \"string\" ? { stageContinuationId: b.stageContinuationId } : {}) });", lines: 1 },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "return this.retiredPeer || Boolean(this.bound?.identity.activationId || this.bound?.binding.readContinuationId || this.bound?.binding.stageContinuationId);", lines: 1 },
	{ file: "src/store.ts", anchor: "admitStageInput(input: { readonly transferId: string; readonly previousBinding: CollaborationBinding; readonly wireMessage: string }, fresh: CollaborationBinding, gate: CollaborationGate): StoredEvent {" },
	// Attempt 2: F1/F7 revoke, F3 queued deny, F4 Stop, F2 stage refusal, F5 foreign stage id, F9 retire filter and bridge settle.
	{ file: "src/agent/tool-permissions.ts", anchor: "this.onCardsClosed?.(closed);", lines: 1 },
	{ file: "src/store.ts", anchor: "this.toolPermissions.onCardsClosed = decisionIds => this.endRevokedCardRequests(decisionIds);", lines: 1 },
	{ file: "src/store.ts", anchor: "private endRevokedCardRequests(decisionIds: readonly string[]): void {" },
	{ file: "src/store.ts", anchor: "else if (request) this.endRefusedParkedContinuation(request);", lines: 1 },
	{ file: "src/store.ts", anchor: "private endRefusedParkedContinuation(request: AgentRequest): void {" },
	{ file: "src/store.ts", anchor: "endHeldOnOwnerStop(conv: string): number {" },
	{ file: "src/store.ts", anchor: "rejectStageInput(transferId: string, code: string): void {" },
	{ file: "src/store.ts", anchor: "if (binding.stageContinuationId !== undefined && intent.origin !== \"collaboration_stage\") throw new CollaborationStoreError(\"input_source_mismatch\");", lines: 1 },
	{ file: "src/hub.ts", anchor: "			this.store.endHeldOnOwnerStop(convId);", lines: 2 },
	{ file: "src/agent/collaboration-session.ts", anchor: "if (conv !== undefined && inputs !== undefined && !inputs.has(this.sessions.get(conv)?.binding.inputId ?? \"\")) return;", lines: 1 },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "	async settle(): Promise<void> {" },
	// Attempt 3: F10 a final request closes its 294 cards; F11 the Hub wakes a queued final reply.
	{ file: "src/agent/tool-permissions.ts", anchor: "private closePendingRequests(where: string, value: string, reason: string): string[] {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "closeCollaborationCards(requestId: string): string[] {" },
	{ file: "src/store.ts", anchor: "if (agentRequestTerminal(request.state)) this.toolPermissions.closeCollaborationCards(request.id);", lines: 1 },
	{ file: "src/store.ts", anchor: "finalRepliesQueued(): boolean {" },
	{ file: "src/hub.ts", anchor: "store.onCollaborationEvents = () => store.finalRepliesQueued() ? this.wakeCollaborationReplies() : this.publishCollaborationEvents();", lines: 1 },
	{ file: "src/hub.ts", anchor: "// Todo 23 (F10): a request that became final closed its 294 cards; the inbox pages see them closed.", lines: 2 },
];
