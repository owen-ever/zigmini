import { expect } from "bun:test";
import type * as StoreModule from "../../src/store.ts";
import { admissionWorld } from "../fixtures/agent-collaboration-admission-world.ts";

type World = ReturnType<typeof admissionWorld>;

function running(w: World, key: string) {
	const item = w.enqueue(key);
	w.store.consumeMainInput(w.admit(item), w.entry(item.binding));
	return item;
}

function settle(w: World, activationId: string) {
	const activation = w.store.getAgentActivation(activationId);
	if (!activation?.binding) throw new TypeError("fixture_activation_missing");
	w.store.settleAgentActivation({ activationId, expectedRevision: activation.revision, settlementId: `settle:${activationId}`,
		ownedInFlight: 0, reconciled: true }, activation.binding);
}

function submit(w: World, item: ReturnType<typeof running>, text = "done") {
	const request = w.store.getAgentRequest(item.request.id)!;
	w.store.prepareAgentResult({ requestId: request.id, expectedRevision: request.revision, files: [] }, item.binding);
	const prepared = w.store.getAgentRequest(item.request.id)!;
	const input = { requestId: request.id, expectedRevision: prepared.revision, toolCallId: "result:call", outcome: "completed" as const, text, artifacts: [] };
	return { input, receipt: w.store.recordAgentResultIntent(input, item.binding) };
}

const replies = (w: World, requestId: string) => w.store.agentActivations(requestId).filter(a => a.direction === "reply");

function using(m: typeof StoreModule, body: (w: World) => void): void {
	const w = admissionWorld(m);
	try { body(w); } finally { w.close(); }
}

export const RESULT_GUARDS: readonly { readonly name: string; readonly run: (m: typeof StoreModule) => void }[] = [
	{
		name: "T8 an explicit result commits only after its activation settles, once, with one reply to the requester",
		run: (m) => using(m, (w) => {
			const item = running(w, "result");
			submit(w, item);
			expect(w.store.finalizeAgentActivation(item.activation.id, () => w.gate)).toEqual({ result: null, missing: false });
			expect(w.store.getAgentRequest(item.request.id)?.state).toBe("result_preparing");
			settle(w, item.activation.id);
			const finished = w.store.finalizeAgentActivation(item.activation.id, () => w.gate);
			expect(finished.result?.text).toBe("done");
			const request = w.store.getAgentRequest(item.request.id);
			expect(request?.state).toBe("completed");
			expect(request?.resultId).toBe(finished.result?.id ?? "missing");
			expect(replies(w, item.request.id)).toHaveLength(1);
			expect(replies(w, item.request.id)[0]?.targetConv).toBe("main");
			let again: unknown;
			expect(() => { again = w.store.finalizeAgentActivation(item.activation.id, () => w.gate); }).not.toThrow();
			expect(again).toEqual({ result: null, missing: false });
			expect(replies(w, item.request.id)).toHaveLength(1);
		}),
	},
	{
		name: "T8 a repeated submission returns its receipt and a different submission is a conflict",
		run: (m) => using(m, (w) => {
			const item = running(w, "repeat");
			const { input, receipt } = submit(w, item);
			expect(w.store.recordAgentResultIntent(input, item.binding)).toEqual(receipt);
			expect(() => w.store.recordAgentResultIntent({ ...input, text: "other" }, item.binding)).toThrow("result_conflict");
			expect(() => w.store.recordAgentResultIntent({ ...input, toolCallId: "result:other" }, item.binding)).toThrow("result_conflict");
			expect(w.store.agentResultIntent(item.activation.id)?.text).toBe("done");
		}),
	},
	{
		name: "T8 an execution that settles without a result is interrupted as result_missing and is not rerun",
		run: (m) => using(m, (w) => {
			const item = running(w, "missing");
			settle(w, item.activation.id);
			expect(w.store.finalizeAgentActivation(item.activation.id, () => w.gate)).toEqual({ result: null, missing: true });
			const request = w.store.getAgentRequest(item.request.id);
			expect(request?.state).toBe("interrupted");
			expect(request?.cancelReason).toBe("result_missing");
			expect(request?.resultId).toBeNull();
			// Not rerun: still one request activation; the requester gets one reply naming the final state instead.
			expect(w.store.agentActivations(item.request.id).filter(a => a.direction === "request")).toHaveLength(1);
			expect(replies(w, item.request.id).map(a => a.targetConv)).toEqual(["main"]);
			expect(w.store.nextAgentInput("target")).toBeNull();
		}),
	},
	{
		name: "T8 a request waiting for the owner is not marked result_missing when its turn settles",
		run: (m) => using(m, (w) => {
			const item = running(w, "waiting");
			const decision = w.store.createDecision({ ownerConv: "target", scope: "conv:target", sourceSessionPath: item.binding.sessionPath,
				sourceRequestId: "question", method: "question", permission: false, bindingState: "live",
				payload: { title: "Q", questions: [{ id: "q", header: "Q", question: "Q?", options: [{ label: "A" }] }] } });
			expect(w.store.linkCurrentAgentDecision("target", decision.id)).toBe(true);
			settle(w, item.activation.id);
			expect(w.store.finalizeAgentActivation(item.activation.id, () => w.gate)).toEqual({ result: null, missing: false });
			expect(w.store.getAgentRequest(item.request.id)?.state).toBe("waiting_owner");
		}),
	},
	{
		name: "T8 a result is refused after its activation settled or from a stale revision",
		run: (m) => using(m, (w) => {
			const stale = running(w, "stale");
			const request = w.store.getAgentRequest(stale.request.id)!;
			w.store.prepareAgentResult({ requestId: request.id, expectedRevision: request.revision, files: [] }, stale.binding);
			expect(() => w.store.recordAgentResultIntent({ requestId: request.id, expectedRevision: request.revision, toolCallId: "result:stale",
				outcome: "completed", text: "late", artifacts: [] }, stale.binding)).toThrow("result_conflict");
			settle(w, stale.activation.id);
			const current = w.store.getAgentRequest(stale.request.id)!;
			expect(() => w.store.recordAgentResultIntent({ requestId: current.id, expectedRevision: current.revision, toolCallId: "result:late",
				outcome: "completed", text: "late", artifacts: [] }, stale.binding)).toThrow("result_conflict");
			expect(w.store.agentResultIntent(stale.activation.id)).toBeNull();
		}),
	},
];
