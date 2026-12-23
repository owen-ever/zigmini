import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Decisions from "../../src/decisions.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Decision, StoredEvent } from "../../src/store.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 43. They take the modules as a parameter so the mutation run can execute them against
// a mutated copy of src/. node:assert is used instead of expect so a killed mutant does not fail the enclosing test.

export interface Modules {
	readonly Store: typeof StoreModule.Store;
	readonly DecisionService: typeof Decisions.DecisionService;
	readonly blockedMainQuestion: typeof StoreModule.blockedMainQuestion;
}

export const owner = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };
export const answers = { install: { selected: ["Yes"] } };

function match(actual: unknown, expected: Record<string, unknown>): void {
	const record = actual as Record<string, unknown>;
	for (const [key, value] of Object.entries(expected)) deepStrictEqual(record[key], value, `${key}`);
}

export function setup(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-blocked-question-"));
	const store = new m.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", owner.sessionPath);
	const native = { pending: true, refuse: false };
	const sent: Decision[] = [];
	const mainInputs: StoredEvent[] = [];
	const service = new m.DecisionService(store, {
		liveBinding: (decision) => native.pending && decision.sourceSessionPath !== null
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: (decision) => { sent.push(decision); return native.pending && !native.refuse; },
		dispatchWork: async () => { throw new Error("unexpected_work_dispatch"); },
		dispatchMain: async (input) => { mainInputs.push(input); },
		reconcile: async () => {},
	}, () => {});
	const close = () => { service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	const ask = (deadlineAt: number | null = null): Decisions.DecisionObservation & { id: string } => {
		const requestId = crypto.randomUUID();
		const observation: Decisions.DecisionObservation = {
			actionId: `conv:main::${requestId}`, sourceRequestId: requestId, method: "question", permission: false,
			payload: { title: "Install", detail: "", options: [], questions: [{ id: "install", header: "Install", question: "Install?", options: [{ label: "Yes" }, { label: "No" }] }] },
			deadlineAt,
		};
		const decision = service.observe(owner, observation);
		if (!decision) throw new Error("decision_missing");
		return { ...observation, id: decision.id };
	};
	const chat = (text: string) => { store.acceptMainUser("main", { text, src: { channel: "web", adapter: "unit" }, trust: "owner" }); service.refresh(); };
	const request = (decision: Decision, body: Record<string, unknown>) =>
		service.answer(decision.id, { expectedRevision: decision.revision, submissionId: crypto.randomUUID(), ...body });
	const resolved = (requestId: string): OmoEvent =>
		({ type: "question_resolved", id: requestId, outcome: "answered", answers, comment: "", unanswered: [] });
	return { store, service, native, sent, mainInputs, ask, chat, request, resolved, close };
}

function withSetup(m: Modules, body: (t: ReturnType<typeof setup>) => void): void {
	const t = setup(m);
	try { body(t); } finally { t.close(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "only a live main question without an idle deadline blocks main",
		run: (m) => {
			const base = { workId: null, method: "question", permission: false, bindingState: "live", deadlineAt: null } as const;
			strictEqual(m.blockedMainQuestion(base), true);
			strictEqual(m.blockedMainQuestion({ ...base, workId: "w" }), false);
			strictEqual(m.blockedMainQuestion({ ...base, method: "select" }), false);
			strictEqual(m.blockedMainQuestion({ ...base, permission: true }), false);
			strictEqual(m.blockedMainQuestion({ ...base, bindingState: "unknown" }), false);
			strictEqual(m.blockedMainQuestion({ ...base, deadlineAt: 1 }), false);
		},
	},
	{
		name: "a blocked main question stays answerable while chat queues and its answer reaches the pending request",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.chat("make the card smaller");
			t.chat("where did you go?");
			match(t.service.get(asked.id), { status: "pending", bindingState: "live", reason: null, allowedActions: ["answer"] });
			match(t.request(t.service.get(asked.id), { mode: "answer", response: { answers } }), { status: "submitted", answerRoute: "live_response" });
			deepStrictEqual(t.sent.map((decision) => decision.answer), [{ answers }]);
			t.service.questionResolved(owner, t.resolved(asked.sourceRequestId));
			match(t.store.getDecision(asked.id), { status: "delivered", reason: "question_receipt" });
			deepStrictEqual(t.mainInputs, []);
		}),
	},
	{
		name: "a recheck of a pending blocked question rebinds it in the gateway without main input",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.chat("queued behind the question");
			const decision = t.store.getDecision(asked.id)!;
			t.store.setDecisionBinding(decision.id, decision.revision, { state: "unknown", reason: "owner_disconnected" });
			const stale = t.service.get(asked.id);
			deepStrictEqual(stale.allowedActions, ["recheck"]);
			const body = { expectedRevision: stale.revision, submissionId: crypto.randomUUID(), mode: "recheck" };
			const rechecked = t.service.answer(asked.id, body);
			match(rechecked, { status: "pending", reason: null, bindingState: "live", allowedActions: ["answer"], revision: stale.revision + 1 });
			strictEqual(t.service.answer(asked.id, body).revision, rechecked.revision);
			throws(() => t.service.answer(asked.id, { ...body, expectedRevision: rechecked.revision }), /submission_conflict/);
			strictEqual(t.store.getDecision(asked.id)!.revision, rechecked.revision);
			deepStrictEqual(t.mainInputs, []);
			deepStrictEqual(t.sent, []);
			deepStrictEqual(t.store.eventsAfter("main", 0, -1).filter((event) => event.type === "message.user").length, 1);
			const operations = t.store.eventsAfter("main", 0, -1).filter((event) => event.type === "decision.operation")
				.map((event) => event.data as { request: { mode: string }; commandId: unknown; mainInputSeq: unknown });
			deepStrictEqual(operations.map((op) => [op.request.mode, op.commandId, op.mainInputSeq]), [["recheck", null, null]]);
		}),
	},
	{
		name: "a recheck resends a committed answer once, dedupes its submission and refuses while the answer is in flight",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.native.pending = false;
			const submitted = t.request(t.store.getDecision(asked.id)!, { mode: "answer", response: { answers } });
			match(submitted, { status: "needs_review", reason: "binding_unknown", answerRoute: null, allowedActions: ["recheck"] });
			t.native.pending = true;
			const body = { expectedRevision: submitted.revision, submissionId: crypto.randomUUID(), mode: "recheck" };
			const rechecked = t.service.answer(asked.id, body);
			match(rechecked, { status: "submitted", reason: "recheck_resend", answerRoute: "live_response", bindingState: "live", revision: submitted.revision + 1 });
			strictEqual(t.service.answer(asked.id, body).revision, rechecked.revision);
			throws(() => t.service.answer(asked.id, { ...body, expectedRevision: body.expectedRevision + 1 }), /submission_conflict/);
			throws(() => t.request(t.store.getDecision(asked.id)!, { mode: "recheck" }), /decision_conflict/);
			deepStrictEqual(t.sent.map((decision) => decision.answer), [{ answers }]);
			deepStrictEqual(t.store.eventsAfter("main", 0, -1).filter((event) => event.type === "decision.operation" &&
				(event.data as { request?: { mode?: string } }).request?.mode === "recheck").length, 1);
			t.service.questionResolved(owner, t.resolved(asked.sourceRequestId));
			match(t.store.getDecision(asked.id), { status: "delivered", reason: "question_receipt" });
			deepStrictEqual(t.mainInputs, []);
		}),
	},
	{
		name: "a recheck with a stale revision is a conflict and changes nothing",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			const decision = t.store.getDecision(asked.id)!;
			t.store.setDecisionBinding(decision.id, decision.revision, { state: "unknown", reason: "owner_disconnected" });
			const before = t.store.getDecision(asked.id)!;
			throws(() => t.request(decision, { mode: "recheck" }), /decision_conflict/);
			deepStrictEqual(t.store.getDecision(asked.id), before);
			deepStrictEqual(t.mainInputs, []);
		}),
	},
	{
		name: "the store settles a local recheck only for a pending, unresolved blocked question with its own live binding",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			const decision = t.store.getDecision(asked.id)!;
			const binding = { sourceSessionPath: owner.sessionPath, sourceRequestId: asked.sourceRequestId };
			const recheck = (d: Decision) => ({ expectedRevision: d.revision, submissionId: crypto.randomUUID(), mode: "recheck" as const });
			throws(() => t.store.recheckBlockedQuestion(crypto.randomUUID(), recheck(decision), binding), /decision_not_found/);
			throws(() => t.store.recheckBlockedQuestion(decision.id, recheck(decision), { ...binding, sourceSessionPath: "/sessions/other.jsonl" }), /invalid_decision_answer/);
			throws(() => t.store.recheckBlockedQuestion(decision.id, recheck(decision), { ...binding, sourceRequestId: "other" }), /invalid_decision_answer/);
			throws(() => t.store.recheckBlockedQuestion(decision.id, { ...recheck(decision), mode: "answer", response: { answers } }, binding), /invalid_decision_answer/);
			const optional = t.ask(Date.now() + 600_000);
			const optionalDecision = t.store.getDecision(optional.id)!;
			throws(() => t.store.recheckBlockedQuestion(optional.id, recheck(optionalDecision),
				{ sourceSessionPath: owner.sessionPath, sourceRequestId: optional.sourceRequestId }), /invalid_decision_answer/);
			const ended = t.ask();
			t.service.questionResolved(owner, { type: "question_resolved", id: ended.sourceRequestId, outcome: "cancelled" });
			const endedDecision = t.store.getDecision(ended.id)!;
			strictEqual(endedDecision.bindingState, "closed");
			throws(() => t.store.recheckBlockedQuestion(ended.id, recheck(endedDecision),
				{ sourceSessionPath: owner.sessionPath, sourceRequestId: ended.sourceRequestId }), /invalid_decision_answer/);
			const expired = t.ask();
			const waiting = t.store.getDecision(expired.id)!;
			const timedOut = t.store.setDecisionBinding(expired.id, waiting.revision, { state: "expired", reason: "timeout" });
			throws(() => t.store.recheckBlockedQuestion(expired.id, recheck(timedOut),
				{ sourceSessionPath: owner.sessionPath, sourceRequestId: expired.sourceRequestId }), /invalid_decision_answer/);
			const again = t.request(decision, { mode: "recheck" });
			deepStrictEqual([again.status, again.revision, again.allowedActions], ["pending", decision.revision + 1, ["answer"]]);
			const closed = t.ask();
			const open = t.store.getDecision(closed.id)!;
			const cancelled = t.store.transitionDecision(closed.id, open.revision, { status: "closed", reason: "user_cancelled" });
			throws(() => t.store.recheckBlockedQuestion(closed.id, recheck(cancelled),
				{ sourceSessionPath: owner.sessionPath, sourceRequestId: closed.sourceRequestId }), /decision_conflict/);
			const answered = t.ask();
			t.request(t.store.getDecision(answered.id)!, { mode: "answer", response: { answers } });
			t.service.questionResolved(owner, t.resolved(answered.sourceRequestId));
			const delivered = t.store.getDecision(answered.id)!;
			strictEqual(delivered.status, "delivered");
			throws(() => t.store.recheckBlockedQuestion(answered.id, recheck(delivered),
				{ sourceSessionPath: owner.sessionPath, sourceRequestId: answered.sourceRequestId }), /decision_conflict/);
			deepStrictEqual(t.mainInputs, []);
		}),
	},
	{
		name: "a remote recheck (optional question, or a native wait seen to end) never resends a committed answer",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask(Date.now() + 600_000);
			t.native.refuse = true;
			const submitted = t.request(t.service.get(asked.id), { mode: "answer", response: { answers } });
			match(submitted, { status: "needs_review", reason: "receipt_unknown", answerRoute: "live_response", allowedActions: ["recheck"] });
			t.native.refuse = false;
			match(t.request(submitted, { mode: "recheck" }), { status: "submitted", reason: "recheck_requested" });
			strictEqual(t.sent.length, 1);
			strictEqual(t.mainInputs.length, 1);
			const ended = t.ask();
			t.service.questionResolved(owner, { type: "question_resolved", id: ended.sourceRequestId, outcome: "cancelled" });
			match(t.request(t.service.get(ended.id), { mode: "recheck" }), { status: "submitted", reason: "recheck_requested", bindingState: "closed" });
			strictEqual(t.mainInputs.length, 2);
			strictEqual(t.sent.length, 1);
		}),
	},
	{
		// Bug 93: an unrelated chat line made this card recheck-only and the chosen answer got 409 decision_conflict.
		name: "bug 93: an optional main question stays answerable after chat, and the answer goes to its native wait",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask(Date.now() + 600_000);
			const before = t.service.get(asked.id);
			deepStrictEqual(before.allowedActions, ["answer"]);
			t.chat("다른 맥북에서 먼저 설치해 볼 테니 보류");
			const after = t.service.get(asked.id);
			match(after, { status: "pending", reason: null, revision: before.revision, allowedActions: ["answer"] });
			strictEqual(t.store.decisionContextReason(t.store.getDecision(asked.id)!), null);
			match(t.request(before, { mode: "answer", response: { answers } }), { status: "submitted", answerRoute: "live_response" });
			deepStrictEqual(t.sent.map((decision) => decision.answer), [{ answers }]);
			deepStrictEqual(t.mainInputs, []);
			t.service.questionResolved(owner, t.resolved(asked.sourceRequestId));
			strictEqual(t.store.getDecision(asked.id)?.status, "delivered");
		}),
	},
	{
		name: "bug 93: a main question already held as context_changed before the fix takes the answer again",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask(Date.now() + 600_000);
			const live = t.store.getDecision(asked.id)!;
			t.store.transitionDecision(asked.id, live.revision, { status: "needs_review", reason: "context_changed" });
			const held = t.service.get(asked.id);
			match(held, { status: "needs_review", reason: "context_changed", allowedActions: ["answer"] });
			match(t.request(held, { mode: "answer", response: { answers } }), { status: "submitted", answerRoute: "live_response" });
			deepStrictEqual(t.sent.map((decision) => decision.answer), [{ answers }]);
		}),
	},
	{
		name: "bug 93: chat still changes the context of a main decision that is not a question, or of a permission",
		run: (m) => withSetup(m, (t) => {
			const sourceEventSeq = t.store.lastSeq("main", "message.user");
			const make = (method: "select" | "question", permission: boolean) => t.store.createDecision({
				ownerConv: "main", scope: owner.scope, sourceSessionPath: owner.sessionPath, sourceRequestId: crypto.randomUUID(),
				method, permission, payload: { title: "Choose", options: ["A"], sourceEventSeq },
				bindingState: "live", deadlineAt: Date.now() + 600_000,
			});
			const select = make("select", false);
			const permission = make("question", true);
			const question = make("question", false);
			t.store.acceptMainUser("main", { text: "a newer instruction" });
			strictEqual(t.store.decisionContextReason(t.store.getDecision(select.id)!), "context_changed");
			strictEqual(t.store.decisionContextReason(t.store.getDecision(permission.id)!), "context_changed");
			strictEqual(t.store.decisionContextReason(t.store.getDecision(question.id)!), null);
			strictEqual(t.store.decisionContextReason({ ...t.store.getDecision(question.id)!, sourceSessionPath: "/sessions/other.jsonl" }), "owner_unknown");
		}),
	},
];

export const MUTATION_REGIONS = [
	{ file: "src/store.ts", anchor: "export function blockedMainQuestion(" },
	// Bug 599: bug 591 (e2ccad82) put the git guard card check in front of this line.
	{ file: "src/store.ts", anchor: "if (gitGuardCard(decision) || (decision.method === \"question\" && !decision.permission)) return null;", lines: 1 },
	{ file: "src/store.ts", anchor: "\trecheckBlockedQuestion(" },
	{ file: "src/decisions.ts", anchor: "const binding = this.ports.liveBinding(before);", lines: 6 },
	// Bug 515: bug 511 folded the local recheck resend into the recheck_resend reason, so the live-send condition is one line.
	{ file: "src/decisions.ts", anchor: "if ((request.mode === \"answer\" || request.mode === \"resume\" || decision.reason === \"recheck_resend\") && decision.answerRoute === \"live_response\") {", lines: 1 },
] as const;

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => {
	const store = await import(join(src, "store.ts")) as typeof import("../../src/store.ts");
	const decisions = await import(join(src, "decisions.ts")) as typeof import("../../src/decisions.ts");
	return { Store: store.Store, DecisionService: decisions.DecisionService, blockedMainQuestion: store.blockedMainQuestion };
};
