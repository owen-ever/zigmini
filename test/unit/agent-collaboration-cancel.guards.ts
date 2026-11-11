import { expect } from "bun:test";
import type * as StoreModule from "../../src/store.ts";
import { admissionWorld } from "../fixtures/agent-collaboration-admission-world.ts";

type World = ReturnType<typeof admissionWorld>;

function using(m: typeof StoreModule, body: (w: World) => void): void {
	const w = admissionWorld(m);
	try { body(w); } finally { w.close(); }
}

function settle(w: World, activationId: string) {
	const activation = w.store.getAgentActivation(activationId);
	if (!activation?.binding) throw new TypeError("fixture_activation_missing");
	w.store.settleAgentActivation({ activationId, expectedRevision: activation.revision, settlementId: `settle:${activationId}`,
		ownedInFlight: 0, reconciled: true }, activation.binding);
}

export const CANCEL_GUARDS: readonly { readonly name: string; readonly run: (m: typeof StoreModule) => void }[] = [
	{
		name: "T10 a queued request cancelled before dispatch is cancelled and its input never dispatches",
		run: (m) => using(m, (w) => {
			const item = w.enqueue("queued");
			const receipt = w.store.cancelAgentRequest({ requestId: item.request.id, expectedRevision: item.request.revision, reason: "owner" }, w.main);
			expect(receipt.state).toBe("cancelled");
			expect(w.store.getAgentActivation(item.activation.id)?.state).toBe("rejected");
			expect(w.store.nextAgentInput("target")).toBeNull();
			expect(w.store.agentCollaborationBusy("target")).toBe(false);
			expect(w.store.cancelRequestedExecutions()).toEqual([]);
		}),
	},
	{
		name: "T10 an active request becomes cancelled only after its run settles, and a late result wakes nobody",
		run: (m) => using(m, (w) => {
			const item = w.enqueue("active");
			w.store.consumeMainInput(w.admit(item), w.entry(item.binding));
			const request = w.store.getAgentRequest(item.request.id)!;
			w.store.prepareAgentResult({ requestId: request.id, expectedRevision: request.revision, files: [] }, item.binding);
			const prepared = w.store.getAgentRequest(item.request.id)!;
			w.store.recordAgentResultIntent({ requestId: request.id, expectedRevision: prepared.revision, toolCallId: "late", outcome: "completed", text: "late", artifacts: [] }, item.binding);
			const receipt = w.store.cancelAgentRequest({ requestId: request.id, expectedRevision: prepared.revision, reason: "owner" }, w.main);
			expect(receipt.state).toBe("cancel_requested");
			expect(w.store.cancelRequestedExecutions()).toEqual([{ conv: "target", activationId: item.activation.id }]);
			settle(w, item.activation.id);
			expect(w.store.finalizeAgentActivation(item.activation.id, () => w.gate)).toEqual({ result: null, missing: false });
			const final = w.store.getAgentRequest(item.request.id);
			expect(final?.state).toBe("cancelled");
			expect(final?.resultId).toBeNull();
			// The requester hears of the cancel once; the late result itself is never delivered.
			const replies = w.store.agentActivations(item.request.id).filter(a => a.direction === "reply");
			expect(replies.map(a => a.targetConv)).toEqual(["main"]);
			const intent = w.store.getEvent(replies[0]!.inputSeq)?.data as { messageSeq: number };
			expect(w.store.getEvent(intent.messageSeq)?.data).toEqual({ requestId: item.request.id, rootId: item.request.rootId, direction: "reply",
				trust: "delegated", state: "cancelled", reason: "owner", resultId: null, manifest: [] });
			expect(w.store.agentResultIntent(item.activation.id)?.text).toBe("late");
			expect(w.store.cancelRequestedExecutions()).toEqual([]);
		}),
	},
	{
		name: "T10 only the requester may cancel, and a finished request cannot be cancelled",
		run: (m) => using(m, (w) => {
			const item = w.enqueue("foreign");
			expect(() => w.store.cancelAgentRequest({ requestId: item.request.id, expectedRevision: item.request.revision, reason: "x" }, w.target)).toThrow("cancel_forbidden");
			expect(w.store.getAgentRequest(item.request.id)?.state).toBe("queued");
			const done = w.store.cancelAgentRequest({ requestId: item.request.id, expectedRevision: item.request.revision, reason: "owner" }, w.main);
			expect(() => w.store.cancelAgentRequest({ requestId: item.request.id, expectedRevision: done.revision, reason: "again" }, w.main)).toThrow("request_revision_conflict");
		}),
	},
];
