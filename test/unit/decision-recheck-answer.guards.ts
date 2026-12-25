import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Decisions from "../../src/decisions.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Decision, StoredEvent } from "../../src/store.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 511: an answer that the gateway stored but never sent (no live binding when it came, for
// example while a generation handoff drained the owner's session) is the answer a recheck and a reissued question get.
// The owner is never asked the same question again, and a command the owner has not received yet keeps the card waiting
// with its reason instead of sending it back to "recheck". They take the modules as a parameter so the mutation run can
// execute them against a mutated copy of src/.

export interface Modules {
	readonly Store: typeof StoreModule.Store;
	readonly DecisionService: typeof Decisions.DecisionService;
}

const MAIN_PATH = "/sessions/main.jsonl";
const answers = { login: { selected: ["Token file ready"], text: "~/token.json" } };
const QUESTIONS = [{ id: "login", header: "Login", question: "Is the token file ready?", options: [{ label: "Token file ready" }, { label: "Not yet" }] }];

function match(actual: unknown, expected: Record<string, unknown>): void {
	const record = actual as Record<string, unknown>;
	for (const [key, value] of Object.entries(expected)) deepStrictEqual(record[key], value, key);
}

function setup(m: Modules, options: { receiptTimeoutMs?: number } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-decision-recheck-answer-"));
	const store = new m.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN_PATH);
	// The engine request the gateway can answer right now; none while the owner's session is held elsewhere.
	const native = { pending: null as string | null };
	const sent: Decision[] = [];
	const mainInputs: StoredEvent[] = [];
	const dispatched: string[] = [];
	const service = new m.DecisionService(store, {
		liveBinding: (decision) => native.pending !== null && native.pending === decision.sourceRequestId && decision.sourceSessionPath !== null
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: (decision) => { sent.push(decision); return native.pending === decision.sourceRequestId; },
		dispatchWork: async (workId) => { dispatched.push(workId); },
		dispatchMain: async (input) => { mainInputs.push(input); },
		reconcile: async () => {},
	}, () => {}, options);
	const { work, command: start } = store.createWork({ ownerConv: "main", title: "Login", goal: "Prepare the login", cwd: "/work",
		sessionPath: "/sessions/work.jsonl", requestKey: crypto.randomUUID(), sourceSessionPath: MAIN_PATH, payload: { instructions: "Ask" } });
	store.setWorkCommandDelivery(start.id, "accepted");
	const workOwner = { conv: "main", scope: `work:${work.id}`, sessionPath: work.sessionPath };
	const mainOwner = { conv: "main", scope: "conv:main", sessionPath: MAIN_PATH };
	/** The engine asks (or asks again after a reopen) the same tool call's required question under a request id. */
	const ask = (owner: typeof workOwner = workOwner, toolCallId = "call-login") => {
		const requestId = crypto.randomUUID();
		native.pending = requestId;
		const decision = service.observe(owner, {
			actionId: `${owner.scope}::${requestId}`, sourceRequestId: requestId, method: "question", permission: false, required: true,
			payload: { title: "Login", detail: "", options: [], questions: QUESTIONS, toolCallId }, deadlineAt: null,
		});
		if (!decision) throw new Error("decision_missing");
		return decision;
	};
	/** The owner's session moved away (a draining generation holds it): the gateway has no live binding. */
	const away = () => { native.pending = null; };
	const request = (decision: Decision, body: Record<string, unknown>) =>
		service.answer(decision.id, { expectedRevision: decision.revision, submissionId: crypto.randomUUID(), ...body });
	const answerAway = (decision: Decision) => {
		away();
		return request(service.get(decision.id), { mode: "answer", response: { answers } });
	};
	const commands = () => store["listWorkCommands"](work.id).slice(1);
	const payload = (index: number) => commands()[index]!.payload as Record<string, unknown>;
	const resolved = (requestId: string): OmoEvent =>
		({ type: "question_resolved", id: requestId, outcome: "answered", answers, comment: "", unanswered: [] });
	const workDecisions = () => store["allDecisions"](workOwner.scope).map((decision) => decision.id);
	const close = () => { service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, service, native, sent, mainInputs, dispatched, work, workOwner, mainOwner, ask, away, request, answerAway,
		commands, payload, resolved, workDecisions, close };
}

function withSetup(m: Modules, body: (t: ReturnType<typeof setup>) => void, options: { receiptTimeoutMs?: number } = {}): void {
	const t = setup(m, options);
	try { body(t); } finally { t.close(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an answer stored with no live binding waits for review and is not sent anywhere",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			match(t.answerAway(asked), { status: "needs_review", reason: "binding_unknown", answerRoute: null, allowedActions: ["recheck"] });
			deepStrictEqual([t.sent, t.commands(), t.dispatched], [[], [], []]);
		}),
	},
	{
		name: "a recheck of a stored answer that never left the gateway sends that answer to the work, not a new question",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			const stored = t.answerAway(asked);
			const rechecked = t.request(stored, { mode: "recheck" });
			match(rechecked, { status: "submitted", answerRoute: "follow_up_command", allowedActions: [] });
			strictEqual(t.commands().length, 1);
			match(t.payload(0), { decision_id: asked.id, decision_operation: "answer", response: { answers },
				submission_id: stored.submissionId, decision_revision: stored.submissionRevision });
			deepStrictEqual([t.dispatched, t.sent], [[t.work.id], []]);
			t.store.setWorkCommandDelivery(t.commands()[0]!.id, "accepted");
			t.service.refresh();
			match(t.store.getDecision(asked.id), { status: "delivered", reason: "command_receipt" });
			deepStrictEqual(t.workDecisions(), [asked.id]);
		}),
	},
	{
		name: "a recheck of a stored answer with the question live again resends it to the engine once, with no command",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			const stored = t.answerAway(asked);
			t.native.pending = asked.sourceRequestId;
			match(t.request(stored, { mode: "recheck" }), { status: "submitted", answerRoute: "live_response" });
			deepStrictEqual(t.sent.map((decision) => decision.answer), [{ answers }]);
			t.service.questionResolved(t.workOwner, t.resolved(asked.sourceRequestId));
			match(t.store.getDecision(asked.id), { status: "delivered", reason: "question_receipt" });
			deepStrictEqual(t.commands(), []);
		}),
	},
	{
		name: "a recheck of a stored answer to a question with a deadline sends it live when the request is back, with no command",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.store.setDecisionBinding(asked.id, asked.revision, { state: "live", reason: "pending_observed", deadlineAt: Date.now() + 600_000 });
			const stored = t.answerAway(asked);
			match(stored, { status: "needs_review", reason: "binding_unknown" });
			t.native.pending = asked.sourceRequestId;
			match(t.request(stored, { mode: "recheck" }), { status: "submitted", answerRoute: "live_response" });
			deepStrictEqual([t.sent.map((decision) => decision.answer), t.commands()], [[{ answers }], []]);
		}),
	},
	{
		name: "a question the reopened session asks again takes the stored answer, with no new card",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.answerAway(asked);
			const again = t.ask();
			strictEqual(again.id, asked.id);
			match(t.service.get(asked.id), { status: "submitted", answerRoute: "live_response", bindingState: "live", allowedActions: [] });
			strictEqual(t.sent.length, 1);
			match(t.sent[0], { id: asked.id, sourceRequestId: again.sourceRequestId, answer: { answers } });
			t.service.questionResolved(t.workOwner, t.resolved(again.sourceRequestId));
			match(t.store.getDecision(asked.id), { status: "delivered", reason: "question_receipt" });
			deepStrictEqual([t.workDecisions(), t.commands()], [[asked.id], []]);
		}),
	},
	{
		name: "a question asked again replaces the stored answer's command the work has not received yet",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.request(t.answerAway(asked), { mode: "recheck" });
			const pending = t.commands()[0]!;
			t.store.setWorkCommandDelivery(pending.id, "pending", { error: "open_session: host_draining" });
			const again = t.ask();
			strictEqual(again.id, asked.id);
			match(t.store.getWorkCommand(pending.id), { delivery: "superseded" });
			match(t.store.getDecision(asked.id), { status: "submitted", answerRoute: "live_response" });
			deepStrictEqual(t.sent.map((decision) => decision.sourceRequestId), [again.sourceRequestId]);
		}),
	},
	{
		name: "a question asked again after its answer command was sent opens a new card and never sends the answer twice",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.request(t.answerAway(asked), { mode: "recheck" });
			t.store.setWorkCommandDelivery(t.commands()[0]!.id, "sending");
			const again = t.ask();
			strictEqual(again.id === asked.id, false);
			deepStrictEqual(t.sent, []);
			match(t.store.getWorkCommand(t.commands()[0]!.id), { delivery: "sending" });
		}),
	},
	{
		name: "a command the work cannot receive yet keeps the card waiting with that reason, then delivers",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.request(t.answerAway(asked), { mode: "recheck" });
			const pending = t.commands()[0]!;
			t.store.setWorkCommandDelivery(pending.id, "pending", { error: "open_session: host_draining" });
			t.service.refresh();
			match(t.service.get(asked.id), { status: "submitted", reason: "owner_unavailable", allowedActions: [] });
			t.store.setWorkCommandDelivery(pending.id, "accepted");
			t.service.refresh();
			match(t.store.getDecision(asked.id), { status: "delivered", reason: "command_receipt" });
		}, { receiptTimeoutMs: 0 }),
	},
	{
		name: "a recheck command the work cannot receive yet does not send the card back to recheck",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.away();
			t.store.setDecisionBinding(asked.id, t.store.getDecision(asked.id)!.revision, { state: "unknown", reason: "owner_disconnected" });
			match(t.request(t.service.get(asked.id), { mode: "recheck" }), { status: "submitted", reason: "recheck_requested" });
			const pending = t.commands()[0]!;
			match(pending.payload, { decision_operation: "recheck" });
			t.store.setWorkCommandDelivery(pending.id, "pending", { error: "open_session: host_draining" });
			t.service.refresh();
			match(t.service.get(asked.id), { status: "submitted", reason: "owner_unavailable", allowedActions: [] });
			t.store.setWorkCommandDelivery(pending.id, "sending");
			t.store.setWorkCommandDelivery(pending.id, "unknown", { error: "ack_timeout" });
			t.service.refresh();
			match(t.service.get(asked.id), { status: "needs_review", reason: "recheck_incomplete", allowedActions: ["recheck"] });
		}, { receiptTimeoutMs: 0 }),
	},
	{
		name: "a stored cancel or a changed context still asks the owner to recheck without an answer",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.away();
			const deferred = t.request(t.service.get(asked.id), { mode: "answer", response: { cancelled: true } });
			match(deferred, { status: "needs_review", reason: "user_deferred" });
			t.request(deferred, { mode: "recheck" });
			match(t.payload(0), { decision_operation: "recheck" });
			strictEqual("response" in t.payload(0), false);
			const other = t.ask(t.workOwner, "call-other");
			t.store.setDecisionBinding(other.id, other.revision, { state: "live", reason: "pending_observed", deadlineAt: Date.now() + 600_000 });
			const stored = t.answerAway(other);
			t.store.addWorkCommand(t.work.id, { kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: MAIN_PATH, payload: { instructions: "use the other account" } });
			t.service.refresh();
			match(t.request(t.service.get(stored.id), { mode: "recheck" }), { status: "submitted", reason: "recheck_requested" });
			match(t.payload(2), { decision_id: other.id, decision_operation: "recheck" });
			strictEqual("response" in t.payload(2), false);
		}),
	},
	{
		name: "an answer that went live is never sent again: its recheck asks the owner and a second recheck is refused",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.request(t.service.get(asked.id), { mode: "answer", response: { answers } });
			deepStrictEqual(t.sent.map((decision) => decision.answer), [{ answers }]);
			const late = t.service.get(asked.id);
			match(late, { status: "needs_review", reason: "receipt_unknown", answerRoute: "live_response", allowedActions: ["recheck"] });
			t.away();
			const rechecked = t.request(late, { mode: "recheck" });
			match(rechecked, { status: "submitted", reason: "recheck_requested" });
			match(t.payload(0), { decision_operation: "recheck" });
			strictEqual("response" in t.payload(0), false);
			strictEqual(t.sent.length, 1);
			throws(() => t.request(rechecked, { mode: "recheck" }), /invalid_decision_answer/);
		}, { receiptTimeoutMs: 0 }),
	},
	{
		name: "a stored answer sent by command whose receipt is unknown asks for a recheck of its delivery",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.request(t.answerAway(asked), { mode: "recheck" });
			const sent = t.commands()[0]!;
			t.store.setWorkCommandDelivery(sent.id, "sending");
			t.store.setWorkCommandDelivery(sent.id, "unknown", { error: "ack_timeout" });
			t.service.refresh();
			match(t.service.get(asked.id), { status: "needs_review", reason: "receipt_unknown", allowedActions: ["recheck"] });
		}, { receiptTimeoutMs: 0 }),
	},
	{
		name: "main's receipt of the stored answer after its receipt went unknown marks the answer delivered",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask(t.mainOwner);
			t.request(t.answerAway(asked), { mode: "recheck" });
			match(t.service.get(asked.id), { status: "needs_review", reason: "receipt_unknown", answerRoute: "follow_up_command" });
			strictEqual(t.mainInputs.length, 1);
			t.store.reconcileMainDecisionHistory("main", MAIN_PATH, [(t.mainInputs[0]!.data as { text: string }).text]);
			t.service.refresh();
			match(t.store.getDecision(asked.id), { status: "delivered", reason: "command_receipt" });
		}, { receiptTimeoutMs: 0 }),
	},
	{
		name: "main's receipt of a later recheck does not count as the receipt of the stored answer",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask(t.mainOwner);
			t.request(t.answerAway(asked), { mode: "recheck" });
			match(t.service.get(asked.id), { status: "needs_review", reason: "receipt_unknown", answerRoute: "follow_up_command" });
			t.request(t.service.get(asked.id), { mode: "recheck" });
			strictEqual(t.mainInputs.length, 2);
			const text = (t.mainInputs[1]!.data as { text: string }).text;
			match(JSON.parse(text.slice(text.indexOf("{"))) as Record<string, unknown>, { decision_operation: "recheck" });
			t.store.reconcileMainDecisionHistory("main", MAIN_PATH, [text]);
			t.service.refresh();
			strictEqual(t.store.getDecision(asked.id)!.status === "delivered", false);
		}, { receiptTimeoutMs: 0 }),
	},
	{
		name: "a recheck after a late follow-up answer still waits for a new question, not for that answer",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.away();
			t.store.setDecisionBinding(asked.id, t.store.getDecision(asked.id)!.revision, { state: "expired", reason: "timeout" });
			match(t.request(t.service.get(asked.id), { mode: "resume", response: { answers } }), { answerRoute: "follow_up_command" });
			const answer = t.commands()[0]!;
			t.store.setWorkCommandDelivery(answer.id, "sending");
			t.store.setWorkCommandDelivery(answer.id, "unknown", { error: "ack_timeout" });
			t.service.refresh();
			match(t.service.get(asked.id), { status: "needs_review", reason: "receipt_unknown" });
			t.request(t.service.get(asked.id), { mode: "recheck" });
			match(t.payload(1), { decision_operation: "recheck" });
			t.store.setWorkCommandDelivery(t.commands()[1]!.id, "accepted");
			t.service.settled(t.workOwner.scope, t.store.newestSeq());
			match(t.store.getDecision(asked.id), { status: "needs_review", reason: "recheck_incomplete" });
		}, { receiptTimeoutMs: 0 }),
	},
	{
		name: "an unanswered question parked by a handoff comes back as the same answerable card",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.away();
			t.service.release(t.workOwner);
			match(t.service.get(asked.id), { status: "needs_review", reason: "owner_disconnected" });
			const again = t.ask();
			strictEqual(again.id, asked.id);
			match(t.service.get(asked.id), { status: "pending", reason: null, bindingState: "live", allowedActions: ["answer"] });
			deepStrictEqual(t.sent, []);
			match(t.request(t.service.get(asked.id), { mode: "answer", response: { answers } }), { status: "submitted", answerRoute: "live_response" });
			strictEqual(t.sent.length, 1);
		}),
	},
	{
		name: "a recheck of main's stored answer sends that answer to main and its input receipt delivers it",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask(t.mainOwner);
			const stored = t.answerAway(asked);
			match(stored, { status: "needs_review", reason: "binding_unknown" });
			match(t.request(stored, { mode: "recheck" }), { status: "submitted", answerRoute: "follow_up_command" });
			strictEqual(t.mainInputs.length, 1);
			const text = (t.mainInputs[0]!.data as { text: string }).text;
			const command = JSON.parse(text.slice(text.indexOf("{"))) as Record<string, unknown>;
			match(command, { decision_id: asked.id, decision_operation: "answer", response: { answers } });
			t.store.reconcileMainDecisionHistory("main", MAIN_PATH, [text]);
			t.service.refresh();
			match(t.store.getDecision(asked.id), { status: "delivered", reason: "command_receipt" });
		}),
	},
];

export const MUTATION_REGIONS = [
	{ file: "src/store.ts", anchor: "export function unsentAnswer(" },
	{ file: "src/store.ts", anchor: "const resend = request.mode === \"recheck\"", lines: 2 },
	{ file: "src/store.ts", anchor: "\t\t\t\tif (resend) {", lines: 5 },
	{ file: "src/store.ts", anchor: "undeliveredAnswer(decision: Decision): boolean {", lines: 3 },
	{ file: "src/store.ts", anchor: "const resend = this.undeliveredAnswer(d);", lines: 4 },
	{ file: "src/store.ts", anchor: "if (decision.workId !== null || decision.permission || decision.answerRoute !== \"follow_up_command\" ||", lines: 5 },
	{ file: "src/decisions.ts", anchor: "const answered = siblings.filter(", lines: 4 },
	{ file: "src/decisions.ts", anchor: "if (rebound?.reason === \"reissue_resend\")", lines: 3 },
	{ file: "src/decisions.ts", anchor: "const resent = decision.reason", lines: 2 },
	{ file: "src/decisions.ts", anchor: "const command = operation?.data.commandId ?", lines: 6 },
	{ file: "src/decisions.ts", anchor: "decision.reason === \"recheck_resend\") && decision.answerRoute === \"live_response\"", lines: 1 },
] as const;

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => {
	const store = await import(join(src, "store.ts")) as typeof import("../../src/store.ts");
	const decisions = await import(join(src, "decisions.ts")) as typeof import("../../src/decisions.ts");
	return { Store: store.Store, DecisionService: decisions.DecisionService };
};
