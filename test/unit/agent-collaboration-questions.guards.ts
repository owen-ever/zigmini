import { expect } from "bun:test";
import type * as StoreModule from "../../src/store.ts";
import type * as Decisions from "../../src/decisions.ts";
import { admissionWorld } from "../fixtures/agent-collaboration-admission-world.ts";

export interface QuestionModules {
	readonly storage: typeof StoreModule;
	readonly decisions: typeof Decisions;
}
type World = ReturnType<typeof admissionWorld> & { readonly service: Decisions.DecisionService; readonly woken: string[] };

const questions = [{ id: "detail", header: "Detail", question: "Which detail?", options: [{ label: "A" }, { label: "B" }] }];

function world(m: QuestionModules): World {
	const w = admissionWorld(m.storage), woken: string[] = [];
	const service = new m.decisions.DecisionService(w.store, {
		liveBinding: (decision) => decision.sourceSessionPath === null ? undefined
			: { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId },
		sendLive: () => true,
		dispatchWork: async () => { throw new Error("unexpected_work_dispatch"); },
		dispatchMain: async () => { throw new Error("unexpected_owner_turn"); },
		dispatchCollaboration: async (conv) => { woken.push(conv); },
		reconcile: async () => {},
	}, () => {});
	return Object.assign(w, { service, woken });
}

/** A target request whose input the native session consumed: its execution is now the target's current binding. */
function running(w: World, key: string) {
	const item = w.enqueue(key);
	w.store.consumeMainInput(w.admit(item), w.entry(item.binding));
	return item;
}

function ask(w: World, requestId = crypto.randomUUID()) {
	const decision = w.service.observe({ conv: "target", scope: "conv:target", sessionPath: "session:target" }, {
		actionId: `conv:target::${requestId}`, sourceRequestId: requestId, method: "question", permission: false,
		payload: { title: "Detail", detail: "", options: [], questions }, deadlineAt: null,
	});
	if (!decision) throw new TypeError("fixture_decision_missing");
	return decision;
}

function answer(w: World, decisionId: string) {
	const current = w.store.getDecision(decisionId);
	if (!current) throw new TypeError("fixture_decision_missing");
	return w.service.answer(decisionId, { expectedRevision: current.revision, submissionId: crypto.randomUUID(),
		mode: "resume", response: { answers: { detail: { selected: ["A"] } } } });
}

function using(m: QuestionModules, body: (w: World) => void): void {
	const w = world(m);
	try { body(w); } finally { w.service.stop(); w.close(); }
}

export const QUESTION_GUARDS: readonly { readonly name: string; readonly run: (m: QuestionModules) => void }[] = [
	{
		name: "T7 a question inside a collaboration execution holds only that request while an independent request runs",
		run: (m) => using(m, (w) => {
			const asked = running(w, "asks");
			const decision = ask(w);
			expect(w.store.linkCurrentAgentDecision("target", decision.id)).toBe(true);
			expect(w.store.getAgentRequest(asked.request.id)?.state).toBe("waiting_owner");
			const independent = w.enqueue("independent");
			expect(w.store.nextAgentInput("target")?.activation.id).toBe(independent.activation.id);
			expect(w.store.linkCurrentAgentDecision("target", decision.id)).toBe(false);
			expect(w.store.getDecision(decision.id)?.status).toBe("pending");
		}),
	},
	{
		name: "T7 a question in the owner's own turn is not linked to any request",
		run: (m) => using(m, (w) => {
			const queued = w.enqueue("queued");
			const decision = ask(w);
			expect(w.store.agentBinding("target")?.activationId).toBeNull();
			expect(w.store.linkCurrentAgentDecision("target", decision.id)).toBe(false);
			expect(w.store.getAgentRequest(queued.request.id)?.state).toBe("queued");
			expect(w.store.nextAgentInput("target")?.activation.id).toBe(queued.activation.id);
		}),
	},
	{
		name: "T7 the request cannot finish before the owner answers",
		run: (m) => using(m, (w) => {
			const asked = running(w, "asks");
			const decision = ask(w);
			w.store.linkCurrentAgentDecision("target", decision.id);
			const activation = w.store.getAgentActivation(asked.activation.id);
			if (!activation?.binding) throw new TypeError("fixture_activation_missing");
			w.store.settleAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, settlementId: "settle:asks",
				ownedInFlight: 0, reconciled: true }, activation.binding);
			const request = w.store.getAgentRequest(asked.request.id);
			if (!request) throw new TypeError("fixture_request_missing");
			expect(() => w.store.commitAgentResult({ requestId: request.id, expectedRevision: request.revision, toolCallId: "result:asks",
				outcome: "completed", text: "done", artifacts: [] }, activation.binding!, w.gate)).toThrow();
			expect(w.store.getAgentRequest(asked.request.id)?.state).toBe("waiting_owner");
		}),
	},
	{
		name: "T7 the owner's answer resumes the asking request once through its own continuation, not an owner turn",
		run: (m) => using(m, (w) => {
			const asked = running(w, "asks");
			const decision = ask(w);
			w.store.linkCurrentAgentDecision("target", decision.id);
			expect(w.service.releaseMainWait(decision.id)).toBe(true);
			const released = w.store.getAgentActivation(asked.activation.id);
			if (!released?.binding) throw new TypeError("fixture_activation_missing");
			w.store.settleAgentActivation({ activationId: released.id, expectedRevision: released.revision, settlementId: "settle:released",
				ownedInFlight: 0, reconciled: true }, released.binding);
			w.store.appendEvent("target", "turn.completed", {});
			const submitted = answer(w, decision.id);
			expect(submitted.status).toBe("submitted");
			expect(w.store.pendingMainUsers("target")).toHaveLength(0);
			expect(w.woken).toEqual(["target"]);
			const continuations = w.store.agentActivations(asked.request.id).filter(a => a.direction === "owner_answer");
			expect(continuations).toHaveLength(1);
			const continuation = continuations[0]!;
			expect(w.store.getDecision(decision.id)?.commandId).toBe(`collaboration:${continuation.id}`);
			const next = w.store.nextAgentInput("target");
			expect(next?.activation.id).toBe(continuation.id);
			const request = w.store.getAgentRequest(asked.request.id)!;
			const binding = { ...w.target, inputId: continuation.inputId, activationId: continuation.id };
			const input = w.store.admitAgentInput({ activationId: continuation.id, activationRevision: continuation.revision,
				requestRevision: request.revision, previousBinding: w.store.agentBinding("target"), wireMessage: "literal", nativeIdentity: true }, binding, w.gate);
			expect(w.store.getAgentRequest(asked.request.id)?.state).toBe("running");
			w.store.consumeMainInput(input, w.entry(binding));
			expect(w.store.getDecision(decision.id)?.status).toBe("delivered");
			expect(() => answer(w, decision.id)).toThrow();
			expect(w.store.agentActivations(asked.request.id).filter(a => a.direction === "owner_answer")).toHaveLength(1);
		}),
	},
	{
		name: "T7 an owner question outside collaboration keeps its owner follow-up route",
		run: (m) => using(m, (w) => {
			const decision = ask(w);
			expect(w.service.releaseMainWait(decision.id)).toBe(true);
			let owner = 0;
			const service = new m.decisions.DecisionService(w.store, {
				liveBinding: () => undefined, sendLive: () => false, dispatchWork: async () => {},
				dispatchMain: async () => { owner += 1; }, dispatchCollaboration: async (conv) => { w.woken.push(conv); }, reconcile: async () => {},
			}, () => {});
			try {
				const current = w.store.getDecision(decision.id)!;
				service.answer(decision.id, { expectedRevision: current.revision, submissionId: crypto.randomUUID(), mode: "resume",
					response: { answers: { detail: { selected: ["B"] } } } });
				expect(owner).toBe(1);
				expect(w.woken).toEqual([]);
				expect(w.store.getDecision(decision.id)?.commandId?.startsWith("main:")).toBe(true);
			} finally { service.stop(); }
		}),
	},
];
