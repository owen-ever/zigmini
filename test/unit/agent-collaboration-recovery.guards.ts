import { expect } from "bun:test";
import type * as StoreModule from "../../src/store.ts";
import { admissionWorld } from "../fixtures/agent-collaboration-admission-world.ts";

type World = ReturnType<typeof admissionWorld>;

function using(m: typeof StoreModule, body: (w: World) => void): void {
	const w = admissionWorld(m);
	try { body(w); } finally { w.close(); }
}

export const RECOVERY_GUARDS: readonly { readonly name: string; readonly run: (m: typeof StoreModule) => void }[] = [
	{
		name: "T9 an input that crossed the boundary without consumption evidence becomes unknown and is never replayed",
		run: (m) => using(m, (w) => {
			const item = w.enqueue("uncertain");
			w.admit(item);
			expect(w.store.getAgentActivation(item.activation.id)?.state).toBe("attempted");
			expect(w.store.markUncertainAgentDeliveries()).toBe(1);
			expect(w.store.getAgentActivation(item.activation.id)?.state).toBe("unknown");
			expect(w.store.getAgentRequest(item.request.id)?.state).toBe("unresolved_delivery");
			const next = w.enqueue("next");
			expect(w.store.nextAgentInput("target")?.activation.id).toBe(next.activation.id);
			expect(() => w.admit({ ...next, input: { ...next.input, previousBinding: w.store.agentBinding("target") } })).toThrow("conversation_busy");
			expect(w.store.markUncertainAgentDeliveries()).toBe(0);
		}),
	},
	{
		name: "T9 consumed and queued deliveries keep their state across a reconnect",
		run: (m) => using(m, (w) => {
			const consumed = w.enqueue("consumed");
			w.store.consumeMainInput(w.admit(consumed), w.entry(consumed.binding));
			const queued = w.enqueue("queued");
			expect(w.store.markUncertainAgentDeliveries()).toBe(0);
			expect(w.store.getAgentActivation(consumed.activation.id)?.state).toBe("consumed");
			expect(w.store.getAgentRequest(consumed.request.id)?.state).toBe("running");
			expect(w.store.getAgentActivation(queued.activation.id)?.state).toBe("queued");
		}),
	},
	{
		name: "T9 delete is refused while the agent conversation owes collaboration work",
		run: (m) => using(m, (w) => {
			expect(w.store.agentCollaborationBusy("target")).toBe(false);
			const item = w.enqueue("busy");
			expect(w.store.agentCollaborationBusy("target")).toBe(true);
			expect(w.store.agentCollaborationBusy("main")).toBe(true);
			w.store.cancelAgentRequest({ requestId: item.request.id, expectedRevision: item.request.revision, reason: "test" }, w.main);
			w.store.rejectQueuedAgentInput(item.activation.id, "cancelled");
			expect(w.store.agentCollaborationBusy("target")).toBe(false);
			// The side that asked owes work until the notice of the cancellation is out of its queue too.
			const notice = w.store.agentActivations(item.request.id).find((each) => each.direction === "reply");
			expect(w.store.agentCollaborationBusy("main")).toBe(true);
			w.store.rejectQueuedAgentInput(notice!.id, "cancelled");
			expect(w.store.agentCollaborationBusy("main")).toBe(false);
		}),
	},
	{
		name: "T9 a restored lifecycle never revives an earlier request",
		run: (m) => using(m, (w) => {
			const item = w.enqueue("old");
			const epoch = w.store.ensureAgentLifecycle("agent");
			expect(w.store.advanceAgentLifecycle("agent", epoch)).toBe(epoch + 1);
			expect(() => w.store.advanceAgentLifecycle("agent", epoch)).toThrow("lifecycle_conflict");
			const stale = { ...item.binding, lifecycleEpoch: epoch };
			expect(() => w.store.admitAgentInput(item.input, stale, w.gate)).toThrow();
			expect(w.store.getAgentActivation(item.activation.id)?.state).toBe("queued");
		}),
	},
];
