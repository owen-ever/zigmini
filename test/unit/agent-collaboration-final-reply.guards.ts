import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { world, request, consume, settle } from "../fixtures/agent-collaboration-store.ts";
import type { Guard } from "../fixtures/mutation.ts";
import type { AgentActivation } from "../../src/agent/collaboration-types.ts";

export async function load(src: string) {
	const storage: typeof import("../../src/store.ts") = await import(join(src, "store.ts"));
	return { storage };
}
type Modules = Awaited<ReturnType<typeof load>>;
type World = ReturnType<typeof world>;

/** main asks A; A, inside its consumed turn, asks B; then A's turn settles, leaving A idle in waiting_peer. */
function idleParent(w: World) {
	const parent = w.store.acceptAgentRequest(request("root", "A"), w.main, w.gate);
	const binding = consume(w, parent.requestId);
	const child = w.store.acceptAgentRequest({ ...request("child:1", "B"), text: "Check this" }, binding, w.gate);
	settle(w, binding);
	strictEqual(w.store.finalizeAgentActivation(binding.activationId ?? "", () => w.gate).missing, false);
	strictEqual(w.store.getAgentRequest(parent.requestId)?.state, "waiting_peer");
	return { parentId: parent.requestId, childId: child.requestId };
}

const replies = (w: World, requestId: string): AgentActivation[] => w.store.agentActivations(requestId).filter(a => a.direction === "reply");

/** The payload the requester's engine is prompted with for this reply (the input intent names its message). */
function payload(w: World, reply: AgentActivation): unknown {
	const intent = w.store.getEvent(reply.inputSeq)?.data;
	if (typeof intent !== "object" || intent === null || !("messageSeq" in intent) || typeof intent.messageSeq !== "number") throw new TypeError("fixture_intent_missing");
	return w.store.getEvent(intent.messageSeq)?.data;
}

/** Exactly one reply to the requester, carrying the final state and reason and no result, text or files. */
function assertOneReply(w: World, requestId: string, conv: string, state: string, reason: string): AgentActivation {
	const rows = replies(w, requestId);
	strictEqual(rows.length, 1);
	const reply = rows[0]!;
	strictEqual(reply.targetConv, conv);
	strictEqual(reply.state, "queued");
	const request0 = w.store.getAgentRequest(requestId);
	deepStrictEqual(payload(w, reply), { requestId, rootId: request0?.rootId, direction: "reply", trust: "delegated", state, reason, resultId: null, manifest: [] });
	return reply;
}

/** The requester's dispatch picks the reply next and its consumption resumes the waiting parent as running. */
function wake(w: World, reply: AgentActivation, parentId: string | null) {
	ok(w.store.queuedAgentReplyConvs().includes(reply.targetConv));
	const next = w.store.nextAgentInput(reply.targetConv);
	strictEqual(next?.activation.id, reply.id);
	const saved = w.store.agentBinding(reply.targetConv);
	if (!saved || !next) throw new TypeError("fixture_binding_missing");
	const binding = { ...saved, activationId: reply.id, inputId: reply.inputId, ownerInputRevision: saved.ownerInputRevision };
	w.store.recordAgentBinding(binding);
	const claimed = w.store.claimAgentActivation({ activationId: reply.id, expectedRevision: reply.revision, requestRevision: next.request.revision }, binding, w.gate);
	w.store.recordAgentActivationEvidence({ activationId: claimed.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: `entry:${claimed.id}` }, binding);
	if (parentId !== null) strictEqual(w.store.getAgentRequest(parentId)?.state, "running");
	ok(!w.store.queuedAgentReplyConvs().includes(reply.targetConv));
	return binding;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "WAKE-1 a child interrupted with result_missing wakes its idle waiting_peer parent once, also after reopen", run: ({ storage }) => {
		const w = world(storage);
		try {
			// Given A idle in waiting_peer on its child B.
			const { parentId, childId } = idleParent(w);
			// When B's turn settles without a result.
			const childBinding = consume(w, childId);
			settle(w, childBinding);
			strictEqual(w.store.finalizeAgentActivation(childBinding.activationId ?? "", () => w.gate).missing, true);
			// Then A gets exactly one reply with the state and reason, and finalizing again (also after a restart) adds none.
			const reply = assertOneReply(w, childId, "A", "interrupted", "result_missing");
			const reopened = w.reopen();
			strictEqual(reopened.finalizeAgentActivation(childBinding.activationId ?? "", () => w.gate).missing, false);
			strictEqual(replies(w, childId).length, 1);
			// And consuming it resumes A, and A's continuation can prepare its own result (the reply has no files).
			const binding = wake(w, reply, parentId);
			const parent = w.store.getAgentRequest(parentId);
			deepStrictEqual(w.store.prepareAgentResult({ requestId: parentId, expectedRevision: parent?.revision ?? 0, files: [] }, binding), []);
			strictEqual(w.store.getAgentRequest(parentId)?.state, "result_preparing");
		} finally { w.close(); }
	} },
	{ name: "WAKE-2 a child refused with version_conflict wakes its parent once", run: ({ storage }) => {
		const w = world(storage);
		try {
			const { parentId, childId } = idleParent(w);
			// When B's queued input is refused because B's definition changed.
			const queued = w.store.agentActivations(childId).find(a => a.direction === "request");
			w.store.rejectQueuedAgentInput(queued?.id ?? "", "version_conflict");
			strictEqual(w.store.getAgentRequest(childId)?.state, "version_conflict");
			// Then one reply with that state wakes A; a repeated refusal adds nothing.
			const reply = assertOneReply(w, childId, "A", "version_conflict", "version_conflict");
			w.store.rejectQueuedAgentInput(queued?.id ?? "", "version_conflict");
			strictEqual(replies(w, childId).length, 1);
			wake(w, reply, parentId);
		} finally { w.close(); }
	} },
	{ name: "WAKE-3 a child interrupted by any other refusal reports interrupted with that code", run: ({ storage }) => {
		const w = world(storage);
		try {
			const { parentId, childId } = idleParent(w);
			const queued = w.store.agentActivations(childId).find(a => a.direction === "request");
			w.store.rejectQueuedAgentInput(queued?.id ?? "", "agent_access_blocked");
			wake(w, assertOneReply(w, childId, "A", "interrupted", "agent_access_blocked"), parentId);
		} finally { w.close(); }
	} },
	{ name: "WAKE-4 a child superseded by its owner's own input reports interrupted to its parent", run: ({ storage }) => {
		const w = world(storage);
		try {
			const { parentId, childId } = idleParent(w);
			const executing = consume(w, childId);
			// When B's owner sends input while B executes the child: the owner's binding supersedes the execution.
			w.store.recordAgentBinding({ ...executing, activationId: null, inputId: "owner:B:2", ownerInputRevision: executing.ownerInputRevision + 1 });
			strictEqual(w.store.getAgentRequest(childId)?.state, "interrupted");
			wake(w, assertOneReply(w, childId, "A", "interrupted", "owner_input"), parentId);
		} finally { w.close(); }
	} },
	{ name: "WAKE-5 an owner cancel of a queued child wakes its parent once with cancelled", run: ({ storage }) => {
		const w = world(storage);
		try {
			const { parentId, childId } = idleParent(w);
			const child = w.store.getAgentRequest(childId);
			const receipt = w.store.cancelAgentRequestAsOwner({ requestId: childId, expectedRevision: child?.revision ?? 0, reason: "owner_cancelled" });
			strictEqual(receipt.state, "cancelled");
			// Then the reply of a cancelled child is still delivered: only its parent's own state could stop it.
			wake(w, assertOneReply(w, childId, "A", "cancelled", "owner_cancelled"), parentId);
		} finally { w.close(); }
	} },
	{ name: "WAKE-6 a running child cancelled by the owner replies only when its cancel settles, once", run: ({ storage }) => {
		const w = world(storage);
		try {
			const { parentId, childId } = idleParent(w);
			const executing = consume(w, childId);
			const child = w.store.getAgentRequest(childId);
			strictEqual(w.store.cancelAgentRequestAsOwner({ requestId: childId, expectedRevision: child?.revision ?? 0, reason: "owner_cancelled" }).state, "cancel_requested");
			// While B still runs nothing is sent: the request is not final yet.
			strictEqual(replies(w, childId).length, 0);
			settle(w, executing);
			w.store.finalizeAgentActivation(executing.activationId ?? "", () => w.gate);
			strictEqual(w.store.getAgentRequest(childId)?.state, "cancelled");
			const reply = assertOneReply(w, childId, "A", "cancelled", "owner_cancelled");
			w.reopen().finalizeAgentActivation(executing.activationId ?? "", () => w.gate);
			strictEqual(replies(w, childId).length, 1);
			wake(w, reply, parentId);
		} finally { w.close(); }
	} },
	{ name: "WAKE-7 a cancel tree replies only to the requester outside it, never to a parent cancelled with it", run: ({ storage }) => {
		const w = world(storage);
		try {
			const { parentId, childId } = idleParent(w);
			const parent = w.store.getAgentRequest(parentId);
			// When the owner cancels A's request, whose child B is still queued.
			strictEqual(w.store.cancelAgentRequestAsOwner({ requestId: parentId, expectedRevision: parent?.revision ?? 0, reason: "owner_cancelled" }).state, "cancelled");
			strictEqual(w.store.getAgentRequest(childId)?.state, "cancelled");
			// Then B's final state is not sent to the cancelled A, and main (A's requester) gets exactly one reply.
			strictEqual(replies(w, childId).length, 0);
			wake(w, assertOneReply(w, parentId, "main", "cancelled", "owner_cancelled"), null);
			strictEqual(w.store.nextAgentInput("A"), null);
		} finally { w.close(); }
	} },
	{ name: "WAKE-8 a cancel_requested parent settling after its child replies once to its own requester only", run: ({ storage }) => {
		const w = world(storage);
		try {
			// Given A executing (not yet settled) with a running child B.
			const root = w.store.acceptAgentRequest(request("root", "A"), w.main, w.gate);
			const parentBinding = consume(w, root.requestId);
			const child = w.store.acceptAgentRequest({ ...request("child:1", "B"), text: "Check this" }, parentBinding, w.gate);
			const childBinding = consume(w, child.requestId);
			const parent = w.store.getAgentRequest(root.requestId);
			strictEqual(w.store.cancelAgentRequestAsOwner({ requestId: root.requestId, expectedRevision: parent?.revision ?? 0, reason: "owner_cancelled" }).state, "cancel_requested");
			// When B's turn settles, then A's.
			settle(w, childBinding);
			w.store.finalizeAgentActivation(childBinding.activationId ?? "", () => w.gate);
			strictEqual(w.store.getAgentRequest(child.requestId)?.state, "cancelled");
			strictEqual(replies(w, child.requestId).length, 0);
			settle(w, parentBinding);
			w.store.finalizeAgentActivation(parentBinding.activationId ?? "", () => w.gate);
			// Then only main hears of A's cancel, once.
			strictEqual(w.store.getAgentRequest(root.requestId)?.state, "cancelled");
			strictEqual(replies(w, child.requestId).length, 0);
			assertOneReply(w, root.requestId, "main", "cancelled", "owner_cancelled");
		} finally { w.close(); }
	} },
];

/** Hand-written source regressions each watcher must kill; the mutation suite samples them with a fresh seed. */
export const FINAL_REPLY_MUTANTS: readonly { readonly id: string; readonly file: string; readonly anchor: string; readonly remove: string; readonly replace: string }[] = [
	{ id: "missing-no-reply", file: "src/store.ts", anchor: 'cancelReason: "result_missing" }, request.revision), "result_missing");', remove: "this.replyWithoutResult(", replace: "void (" },
	{ id: "reject-no-reply", file: "src/store.ts", anchor: 'code === "version_conflict" ? "version_conflict" : "interrupted"', remove: "this.replyWithoutResult(", replace: "void (" },
	{ id: "owner-input-no-reply", file: "src/store.ts", anchor: '"owner_input");', remove: "this.replyWithoutResult(", replace: "void (" },
	{ id: "settled-cancel-no-reply", file: "src/store.ts", anchor: 'current.cancelReason ?? "cancelled");', remove: "this.replyWithoutResult(", replace: "void (" },
	{ id: "cancel-tree-no-reply", file: "src/store.ts", anchor: "for (const next of cancelled) this.replyWithoutResult(next, input.reason);", remove: "this.replyWithoutResult(next, input.reason)", replace: "void next" },
	{ id: "cancel-tree-replies-early", file: "src/store.ts", anchor: 'if (next.state === "cancelled") cancelled.push(next);', remove: 'next.state === "cancelled"', replace: "true" },
	{ id: "reply-to-final-parent", file: "src/store.ts", anchor: 'if (parent && (agentRequestTerminal(parent.state) || parent.state === "cancel_requested")) return;', remove: "parent && (", replace: "false && (" },
	{ id: "reply-claims-completed", file: "src/store.ts", anchor: "direction: \"reply\", trust: \"delegated\", state: request.state, reason,", remove: "state: request.state", replace: 'state: "completed"' },
	{ id: "next-skips-cancelled-reply", file: "src/store.ts", anchor: '(activation.direction !== "reply" && (request.state === "cancel_requested" || request.state === "cancelled")) ||', remove: 'activation.direction !== "reply" && ', replace: "" },
	{ id: "claim-blocks-cancelled-reply", file: "src/store.ts", anchor: 'if ((activation.direction !== "reply" && (request.state === "cancel_requested"', remove: 'activation.direction !== "reply" && ', replace: "" },
	{ id: "lineage-requires-result", file: "src/store.ts", anchor: "if (this.getAgentRequest(activation.requestId)?.resultId != null) {", remove: "?.resultId != null", replace: "?.resultId !== undefined" },
	{ id: "wake-list-ignores-direction", file: "src/store.ts", anchor: "SELECT DISTINCT target_conv conv FROM agent_activations INDEXED BY agent_activations_queued WHERE state='queued'", remove: " AND direction='reply'", replace: " AND direction='request'" },
];
