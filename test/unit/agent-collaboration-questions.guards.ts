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

/** Another agent's conversation with its own owner binding. */
function peer(w: World, conv: string): void {
	w.store.createConversation(conv, conv, `${conv}-agent`);
	w.store.setThread(conv, `session:${conv}`);
	w.store.recordAgentBinding({ convId: conv, agentId: `${conv}-agent`, lifecycleEpoch: w.store.ensureAgentLifecycle(`${conv}-agent`), inputId: `owner:${conv}`,
		activationId: null, ownerInputRevision: 0, sessionPath: `session:${conv}`, durableSessionId: `durable:${conv}`, gatewayGeneration: "generation:1", definitionSha: "definition" });
}

/** The conversation's native session consumes the request's queued input; its execution becomes the current binding. */
function execute(w: World, requestId: string, conv: string) {
	const activation = w.store.agentActivations(requestId).find(a => a.direction === "request"), request = w.store.getAgentRequest(requestId), saved = w.store.agentBinding(conv);
	if (!activation || !request || !saved) throw new TypeError("fixture_request_missing");
	const binding = { ...saved, inputId: activation.inputId, activationId: activation.id };
	const input = w.store.admitAgentInput({ activationId: activation.id, activationRevision: activation.revision, requestRevision: request.revision,
		previousBinding: saved, wireMessage: "literal", nativeIdentity: true }, binding, w.gate);
	w.store.consumeMainInput(input, w.entry(binding));
	return binding;
}

/** A question of the running execution, released into the inbox as every conversation question is. */
function askReleased(w: World) {
	const decision = ask(w);
	expect(w.store.linkCurrentAgentDecision("target", decision.id)).toBe(true);
	expect(w.service.releaseMainWait(decision.id)).toBe(true);
	return decision;
}

/** The target's session takes its next queued collaboration input. */
function takeNext(w: World) {
	const next = w.store.nextAgentInput("target");
	if (!next) throw new TypeError("fixture_input_missing");
	const binding = { ...w.target, inputId: next.activation.inputId, activationId: next.activation.id };
	w.store.consumeMainInput(w.store.admitAgentInput({ activationId: next.activation.id, activationRevision: next.activation.revision,
		requestRevision: next.request.revision, previousBinding: w.store.agentBinding("target"), wireMessage: "literal", nativeIdentity: true }, binding, w.gate), w.entry(binding));
	return { activation: next.activation, binding };
}

/** The target's native run ended: its execution settles and is finalized, as the Hub does it. */
function endTurn(w: World, activationId: string) {
	const activation = w.store.getAgentActivation(activationId);
	if (!activation?.binding) throw new TypeError("fixture_activation_missing");
	w.store.settleAgentActivation({ activationId, expectedRevision: activation.revision, settlementId: `settle:${activationId}`, ownedInFlight: 0, reconciled: true }, activation.binding);
	const finished = w.store.finalizeAgentActivation(activationId, () => w.gate);
	w.store.appendEvent("target", "turn.completed", {});
	return finished;
}

function submitResult(w: World, requestId: string, binding: ReturnType<typeof takeNext>["binding"]): void {
	w.store.prepareAgentResult({ requestId, expectedRevision: w.store.getAgentRequest(requestId)!.revision, files: [] }, binding);
	w.store.recordAgentResultIntent({ requestId, expectedRevision: w.store.getAgentRequest(requestId)!.revision, toolCallId: `result:${binding.inputId}`,
		outcome: "completed", text: "DONE", artifacts: [] }, binding);
}

const activationStates = (w: World, requestId: string, direction: "owner_answer" | "reply") =>
	w.store.agentActivations(requestId).filter(a => a.direction === direction).map(a => a.state);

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
		name: "T7 the owner's answer wakes the asking conversation and every other conversation holding queued input in the request tree",
		run: (m) => using(m, (w) => {
			// Given: target runs main's request; its first child to p completed, and p's reply to target is still queued.
			peer(w, "p");
			peer(w, "q");
			const root = running(w, "tree");
			const first = w.store.acceptAgentRequest({ toolCallId: "tree:p", targetAgentId: "p-agent", kind: "question", text: "First", files: [] }, root.binding, w.gate).requestId;
			const p = execute(w, first, "p");
			w.store.prepareAgentResult({ requestId: first, expectedRevision: w.store.getAgentRequest(first)!.revision, files: [] }, p);
			const ran = w.store.getAgentActivation(p.activationId!)!;
			w.store.settleAgentActivation({ activationId: ran.id, expectedRevision: ran.revision, settlementId: "settle:p", ownedInFlight: 0, reconciled: true }, p);
			w.store.commitAgentResult({ requestId: first, expectedRevision: w.store.getAgentRequest(first)!.revision, toolCallId: "result:p",
				outcome: "completed", text: "P DONE", artifacts: [] }, p, w.gate);
			expect(w.store.agentActivations(first).filter(a => a.direction === "reply").map(a => [a.targetConv, a.state])).toEqual([["target", "queued"]]);
			// And: target's second child runs in q, and q asks its owner a question inside that execution.
			const second = w.store.acceptAgentRequest({ toolCallId: "tree:q", targetAgentId: "q-agent", kind: "question", text: "Second", files: [] }, root.binding, w.gate).requestId;
			const q = execute(w, second, "q");
			const decision = w.service.observe({ conv: "q", scope: "conv:q", sessionPath: "session:q" }, {
				actionId: "conv:q::tree", sourceRequestId: "tree", method: "question", permission: false,
				payload: { title: "Detail", detail: "", options: [], questions }, deadlineAt: null,
			});
			if (!decision) throw new TypeError("fixture_decision_missing");
			expect(w.store.linkCurrentAgentDecision("q", decision.id)).toBe(true);
			expect(w.service.releaseMainWait(decision.id)).toBe(true);
			const asked = w.store.getAgentActivation(q.activationId!)!;
			w.store.settleAgentActivation({ activationId: asked.id, expectedRevision: asked.revision, settlementId: "settle:q", ownedInFlight: 0, reconciled: true }, q);
			w.store.appendEvent("q", "turn.completed", {});
			// When: the owner answers q's question.
			expect(answer(w, decision.id).status).toBe("submitted");
			// Then: the tree's queued inputs are in target (the earlier child's reply) and in q (the answer's continuation)...
			expect(w.store.agentDecisionDependents(decision.id)).toEqual(["target", "q"]);
			// ...and the answer wakes each of them once, the asking conversation first.
			expect(w.woken).toEqual(["q", "target"]);
		}),
	},
	{
		name: "bug 454: an answer that arrives before the asking turn's late consumption evidence is delivered once, and the result reaches the requester once",
		run: (m) => using(m, (w) => {
			// Given: the asking turn runs, and the gateway has no consumption evidence of its input yet.
			const asked = w.enqueue("asks"), input = w.admit(asked), decision = askReleased(w);
			// When: the owner submits one answer twice, then the evidence arrives and the turn ends.
			const submission = { expectedRevision: w.store.getDecision(decision.id)!.revision, submissionId: crypto.randomUUID(),
				mode: "resume", response: { answers: { detail: { selected: ["A"] } } } };
			w.service.answer(decision.id, submission);
			expect(w.service.answer(decision.id, submission).status).toBe("submitted");
			w.store.consumeMainInput(input, w.entry(asked.binding));
			expect(w.store.getAgentRequest(asked.request.id)?.state).toBe("waiting_owner");
			expect(endTurn(w, asked.activation.id)).toEqual({ result: null, missing: false });
			expect(activationStates(w, asked.request.id, "reply")).toEqual([]);
			// Then: the answer's one continuation runs the request again and its result is the requester's one reply.
			const resumed = takeNext(w);
			expect([resumed.activation.direction, w.store.getAgentRequest(asked.request.id)?.state]).toEqual(["owner_answer", "running"]);
			expect(w.store.getDecision(decision.id)?.status).toBe("delivered");
			submitResult(w, asked.request.id, resumed.binding);
			expect(endTurn(w, resumed.activation.id).result?.text).toBe("DONE");
			expect(w.store.getAgentRequest(asked.request.id)?.state).toBe("completed");
			expect(activationStates(w, asked.request.id, "owner_answer")).toEqual(["consumed"]);
			expect(activationStates(w, asked.request.id, "reply")).toEqual(["queued"]);
		}),
	},
	{
		name: "bug 454: the asking turn cannot submit a result over an answer it has not received",
		run: (m) => using(m, (w) => {
			const asked = w.enqueue("asks"), input = w.admit(asked), decision = askReleased(w);
			answer(w, decision.id);
			w.store.consumeMainInput(input, w.entry(asked.binding));
			expect(() => submitResult(w, asked.request.id, asked.binding)).toThrow("result_conflict");
			endTurn(w, asked.activation.id);
			expect(w.store.nextAgentInput("target")?.activation.direction).toBe("owner_answer");
		}),
	},
	{
		name: "bug 454: two answered questions both reach the request, although the first answer's turn ends without a result",
		run: (m) => using(m, (w) => {
			const asked = running(w, "asks"), first = askReleased(w), second = askReleased(w);
			endTurn(w, asked.activation.id);
			answer(w, first.id);
			answer(w, second.id);
			expect(endTurn(w, takeNext(w).activation.id)).toEqual({ result: null, missing: false });
			const last = takeNext(w);
			expect(w.store.getAgentRequest(asked.request.id)?.state).toBe("running");
			expect([first, second].map(d => w.store.getDecision(d.id)?.status)).toEqual(["delivered", "delivered"]);
			// The last answer's turn has nothing left to wait for: ending it without a result ends the request.
			expect(endTurn(w, last.activation.id)).toEqual({ result: null, missing: true });
			expect(w.store.getAgentRequest(asked.request.id)?.state).toBe("interrupted");
		}),
	},
	{
		name: "bug 454: a child's reply that runs before the queued answer does not end the asking request",
		run: (m) => using(m, (w) => {
			peer(w, "p");
			const asked = running(w, "tree");
			const child = w.store.acceptAgentRequest({ toolCallId: "tree:p", targetAgentId: "p-agent", kind: "question", text: "First", files: [] }, asked.binding, w.gate).requestId;
			const decision = askReleased(w);
			endTurn(w, asked.activation.id);
			w.store.refuseHeldAgentRequest(child, "fixture_child_ended");
			answer(w, decision.id);
			const reply = takeNext(w);
			expect(reply.activation.direction).toBe("reply");
			expect(endTurn(w, reply.activation.id)).toEqual({ result: null, missing: false });
			expect(takeNext(w).activation.direction).toBe("owner_answer");
			expect(w.store.getDecision(decision.id)?.status).toBe("delivered");
		}),
	},
	{
		name: "bug 454: a request with no answer to wait for still ends as interrupted, and its requester is told once",
		run: (m) => using(m, (w) => {
			// Given: one request whose question the owner deleted during the asking turn, and one that asked nothing.
			const asked = w.enqueue("asks"), input = w.admit(asked), decision = askReleased(w);
			w.store.dismissDecision(decision.id, w.store.getDecision(decision.id)!.revision);
			w.store.consumeMainInput(input, w.entry(asked.binding));
			expect(endTurn(w, asked.activation.id)).toEqual({ result: null, missing: true });
			expect(w.store.getAgentRequest(asked.request.id)?.state).toBe("interrupted");
			expect(activationStates(w, asked.request.id, "reply")).toEqual(["queued"]);
		}),
	},
	{
		name: "bug 454: a cancel while the answer waits ends the request as cancelled and never delivers the answer",
		run: (m) => using(m, (w) => {
			const asked = w.enqueue("asks"), input = w.admit(asked), decision = askReleased(w);
			answer(w, decision.id);
			w.store.cancelAgentRequestAsOwner({ requestId: asked.request.id, expectedRevision: w.store.getAgentRequest(asked.request.id)!.revision, reason: "owner_cancelled" });
			w.store.consumeMainInput(input, w.entry(asked.binding));
			expect(endTurn(w, asked.activation.id)).toEqual({ result: null, missing: false });
			expect(w.store.getAgentRequest(asked.request.id)?.state).toBe("cancelled");
			expect(w.store.nextAgentInput("target")).toBeNull();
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
