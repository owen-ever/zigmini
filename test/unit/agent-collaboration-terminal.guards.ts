import { strictEqual, notStrictEqual, ok, throws } from "node:assert/strict";
import { join } from "node:path";
import { world, request, consume, settle, finish } from "../fixtures/agent-collaboration-store.ts";
import type { Guard } from "../fixtures/mutation.ts";

export async function load(src: string) {
	const storage: typeof import("../../src/store.ts") = await import(join(src, "store.ts"));
	return { storage };
}
type Modules = Awaited<ReturnType<typeof load>>;
type World = ReturnType<typeof world>;

/** main asks A; A, inside its consumed turn, asks B. Returns A's execution binding and the child request id. */
function parentWithChild(w: World, text = "Question") {
	const parent = w.store.acceptAgentRequest(request("root", "A"), w.main, w.gate);
	const binding = consume(w, parent.requestId);
	const child = w.store.acceptAgentRequest({ ...request("child:1", "B"), text }, binding, w.gate);
	return { parentId: parent.requestId, binding, childId: child.requestId };
}

/** The child's undispatched input is definitely refused before dispatch: version_conflict, or interrupted for any other code. */
function reject(w: World, requestId: string, code: string): void {
	const queued = w.store.agentActivations(requestId).find(a => a.direction === "request" && a.state === "queued");
	if (!queued) throw new TypeError("fixture_activation_missing");
	w.store.rejectQueuedAgentInput(queued.id, code);
}

/** The child ran and its turn settled without a result: interrupted/result_missing. */
function interruptByMissingResult(w: World, requestId: string): void {
	const binding = consume(w, requestId);
	settle(w, binding);
	if (binding.activationId === null) throw new TypeError("fixture_activation_missing");
	strictEqual(w.store.finalizeAgentActivation(binding.activationId, () => w.gate).missing, true);
}

/** The parent consumes the reply of its completed child, which resumes it as running in its continuation. */
function resumeWithReply(w: World, childId: string) {
	const reply = w.store.agentActivations(childId).find(a => a.direction === "reply");
	const saved = reply ? w.store.agentBinding(reply.targetConv) : null;
	const child = w.store.getAgentRequest(childId);
	if (!reply || !saved || !child) throw new TypeError("fixture_reply_missing");
	const binding = { ...saved, activationId: reply.id, inputId: reply.inputId };
	w.store.recordAgentBinding(binding);
	const claimed = w.store.claimAgentActivation({ activationId: reply.id, expectedRevision: reply.revision, requestRevision: child.revision }, binding, w.gate);
	w.store.recordAgentActivationEvidence({ activationId: claimed.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: `entry:${claimed.id}` }, binding);
	return binding;
}

const count = (w: World) => w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_requests").get()?.n;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "TERM-1 a parent starts a new child after its child ended interrupted", run: ({ storage }) => {
		const w = world(storage);
		try {
			// Given a parent whose only child ended interrupted (result_missing), which is final.
			const { binding, childId } = parentWithChild(w);
			interruptByMissingResult(w, childId);
			strictEqual(w.store.getAgentRequest(childId)?.state, "interrupted");
			strictEqual(w.store.getAgentRequest(childId)?.cancelReason, "result_missing");
			// When the parent asks another agent in the same turn.
			const next = w.store.acceptAgentRequest({ ...request("child:2", "C"), text: "Other" }, binding, w.gate);
			// Then the new child is admitted and the interrupted child is not re-run; it only answered its parent once.
			strictEqual(w.store.getAgentRequest(next.requestId)?.state, "queued");
			strictEqual(w.store.agentActivations(childId).filter(a => a.direction === "request").length, 1);
			strictEqual(w.store.agentActivations(childId).filter(a => a.direction === "reply").length, 1);
			strictEqual(w.store.nextAgentInput("B"), null);
		} finally { w.close(); }
	} },
	{ name: "TERM-2 a parent commits its result after its child ended version_conflict", run: ({ storage }) => {
		const w = world(storage);
		try {
			// Given a parent whose first child was refused before dispatch because its definition changed.
			const { parentId, binding, childId } = parentWithChild(w);
			reject(w, childId, "version_conflict");
			strictEqual(w.store.getAgentRequest(childId)?.state, "version_conflict");
			// And whose second child completed and woke it through the reply.
			const second = w.store.acceptAgentRequest({ ...request("child:2", "C"), text: "Other" }, binding, w.gate);
			finish(w, consume(w, second.requestId));
			settle(w, binding);
			strictEqual(w.store.finalizeAgentActivation(binding.activationId ?? "", () => w.gate).missing, false);
			const reply = resumeWithReply(w, second.requestId);
			strictEqual(w.store.getAgentRequest(parentId)?.state, "running");
			// When the parent's continuation settles and commits its own result.
			settle(w, reply);
			const current = w.store.getAgentRequest(parentId);
			if (!current) throw new TypeError("fixture_request_missing");
			const result = w.store.commitAgentResult({ requestId: parentId, expectedRevision: current.revision, toolCallId: "result:parent", outcome: "completed", text: "DONE", artifacts: [] }, reply, w.gate);
			// Then the parent completes with that result and main gets one reply; the refused child stays final.
			strictEqual(w.store.getAgentRequest(parentId)?.state, "completed");
			strictEqual(w.store.getAgentRequest(parentId)?.resultId, result.id);
			strictEqual(w.store.agentActivations(parentId).filter(a => a.direction === "reply").length, 1);
			strictEqual(w.store.getAgentRequest(childId)?.state, "version_conflict");
		} finally { w.close(); }
	} },
	{ name: "TERM-3 main retries a version_conflict or interrupted original only with explicit retryOf", run: ({ storage }) => {
		const w = world(storage);
		try {
			for (const [index, code] of (["version_conflict", "agent_access_blocked"] as const).entries()) {
				const expected = code === "version_conflict" ? "version_conflict" : "interrupted";
				// Given a main request that ended in a final, retryable state.
				const original = w.store.acceptAgentRequest({ ...request(`original:${index}`, "A"), text: `Same ${index}` }, w.main, w.gate);
				reject(w, original.requestId, code);
				strictEqual(w.store.getAgentRequest(original.requestId)?.state, expected);
				// When main sends the same request with an explicit retryOf and a fresh submission key.
				// Then a new queued request is created and the original keeps its final state.
				const retry = w.store.acceptAgentRequest({ ...request(`retry:${index}`, "A"), text: `Same ${index}`, retryOf: original.requestId }, w.main, w.gate);
				notStrictEqual(retry.requestId, original.requestId);
				strictEqual(retry.state, "queued");
				strictEqual(w.store.getAgentRequest(original.requestId)?.state, expected);
			}
			// A completed original is never retried.
			const done = w.store.acceptAgentRequest({ ...request("done", "B"), text: "Done" }, w.main, w.gate);
			finish(w, consume(w, done.requestId));
			throws(() => w.store.acceptAgentRequest({ ...request("done:retry", "B"), text: "Again", retryOf: done.requestId }, w.main, w.gate), { code: "invalid_retry" });
		} finally { w.close(); }
	} },
	{ name: "TERM-4 an agent cannot retry a version_conflict or interrupted original", run: ({ storage }) => {
		const w = world(storage);
		try {
			// Given an agent whose child ended version_conflict.
			const { binding, childId } = parentWithChild(w, "Ask B");
			reject(w, childId, "version_conflict");
			const before = count(w);
			// When the agent resends the identical question, with or without retryOf, or a new one marked retryOf.
			throws(() => w.store.acceptAgentRequest({ ...request("child:again", "B"), text: "Ask B" }, binding, w.gate), { code: "semantic_retry_required" });
			throws(() => w.store.acceptAgentRequest({ ...request("child:retry", "B"), text: "Ask B", retryOf: childId }, binding, w.gate), { code: "semantic_retry_required" });
			throws(() => w.store.acceptAgentRequest({ ...request("child:other", "C"), text: "Ask C", retryOf: childId }, binding, w.gate), { code: "invalid_retry" });
			// Then nothing is created and the original is not re-run.
			strictEqual(count(w), before);
			strictEqual(w.store.getAgentRequest(childId)?.state, "version_conflict");
			// The same holds for an interrupted child.
			const other = w.store.acceptAgentRequest({ ...request("child:c", "C"), text: "Ask C2" }, binding, w.gate);
			interruptByMissingResult(w, other.requestId);
			throws(() => w.store.acceptAgentRequest({ ...request("child:c:retry", "D"), text: "Ask D", retryOf: other.requestId }, binding, w.gate), { code: "invalid_retry" });
		} finally { w.close(); }
	} },
	{ name: "TERM-5 a child with unresolved delivery is not final and still blocks a new child", run: ({ storage }) => {
		const w = world(storage);
		try {
			// Given a child whose input crossed the RPC boundary without consumption evidence.
			const { binding, childId } = parentWithChild(w);
			const queued = w.store.agentActivations(childId)[0];
			const saved = w.store.agentBinding("B");
			const request0 = w.store.getAgentRequest(childId);
			if (!queued || !saved || !request0) throw new TypeError("fixture_activation_missing");
			const childBinding = { ...saved, activationId: queued.id, inputId: queued.inputId };
			w.store.recordAgentBinding(childBinding);
			w.store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: request0.revision }, childBinding, w.gate);
			strictEqual(w.store.markUncertainAgentDeliveries(), 1);
			strictEqual(w.store.getAgentRequest(childId)?.state, "unresolved_delivery");
			// When the parent asks another agent; Then it is refused because unknown delivery is not final.
			throws(() => w.store.acceptAgentRequest({ ...request("child:2", "C"), text: "Other" }, binding, w.gate), { code: "unfinished_child" });
		} finally { w.close(); }
	} },
	{ name: "TERM-6 an old agent_requests_child index is rebuilt with every final state on open", run: ({ storage }) => {
		const w = world(storage);
		try {
			// Given a database written by the old schema: index over completed/failed/cancelled and an interrupted child.
			const { binding, childId } = parentWithChild(w);
			interruptByMissingResult(w, childId);
			w.db.exec("DROP INDEX agent_requests_child; CREATE UNIQUE INDEX agent_requests_child ON agent_requests(parent_id) WHERE parent_id IS NOT NULL AND state NOT IN ('completed','failed','cancelled')");
			// When the gateway opens it again.
			const reopened = w.reopen();
			const sql = w.db.query<{ sql: string }, []>("SELECT sql FROM sqlite_master WHERE type='index' AND name='agent_requests_child'").get()?.sql ?? "";
			// Then the index names every final state and the parent can start another child.
			for (const state of ["completed", "failed", "cancelled", "interrupted", "version_conflict"]) ok(sql.includes(`'${state}'`), sql);
			ok(!sql.includes("'unresolved_delivery'"), sql);
			const next = reopened.acceptAgentRequest({ ...request("child:2", "C"), text: "Other" }, binding, w.gate);
			strictEqual(reopened.getAgentRequest(next.requestId)?.state, "queued");
			// And a second open leaves the rebuilt index unchanged.
			w.reopen();
			strictEqual(w.db.query<{ sql: string }, []>("SELECT sql FROM sqlite_master WHERE type='index' AND name='agent_requests_child'").get()?.sql, sql);
		} finally { w.close(); }
	} },
];

/** Hand-written source changes each watcher must kill; the mutation suite samples them with a fresh seed. */
export const TERMINAL_MUTANTS: readonly { readonly id: string; readonly file: string; readonly anchor: string; readonly remove: string; readonly replace: string }[] = [
	{ id: "final-drops-interrupted", file: "src/agent/collaboration-types.ts", anchor: "export const AGENT_REQUEST_FINAL_STATES", remove: '"interrupted", ', replace: "" },
	{ id: "final-drops-version-conflict", file: "src/agent/collaboration-types.ts", anchor: "export const AGENT_REQUEST_FINAL_STATES", remove: ', "version_conflict"', replace: "" },
	{ id: "final-adds-unresolved", file: "src/agent/collaboration-types.ts", anchor: "export const AGENT_REQUEST_FINAL_STATES", remove: '"version_conflict"]', replace: '"version_conflict", "unresolved_delivery"]' },
	{ id: "retryable-includes-completed", file: "src/agent/collaboration-types.ts", anchor: 'return agentRequestTerminal(state) && state !== "completed";', remove: '&& state !== "completed"', replace: "&& true" },
	{ id: "duplicate-old-receipt", file: "src/store.ts", anchor: "if (!agentRequestRetryable(duplicate.state)) return", remove: "!agentRequestRetryable(duplicate.state)", replace: 'duplicate.state !== "failed" && duplicate.state !== "cancelled"' },
	{ id: "retry-old-states", file: "src/store.ts", anchor: "!agentRequestRetryable(original.state)", remove: "!agentRequestRetryable(original.state)", replace: '!["failed", "cancelled"].includes(original.state)' },
	{ id: "retry-agent-allowed", file: "src/store.ts", anchor: "!agentRequestRetryable(original.state)", remove: "binding.agentId !== null || ", replace: "" },
	{ id: "migration-skipped", file: "src/store.ts", anchor: "if (child && !child.sql.includes(", remove: "child && !child.sql.includes(`state NOT IN ${AGENT_REQUEST_FINAL_SQL}`)", replace: "false" },
	{ id: "unfinished-child-old-list", file: "src/store.ts", anchor: 'throw new CollaborationStoreError("unfinished_child")', remove: "${AGENT_REQUEST_FINAL_SQL}", replace: "('completed','failed','cancelled')" },
	{ id: "commit-old-list", file: "src/store.ts", anchor: '.get(request.id)) throw new CollaborationStoreError("result_conflict");', remove: "${AGENT_REQUEST_FINAL_SQL}", replace: "('completed','failed','cancelled')" },
];
