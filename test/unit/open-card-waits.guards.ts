import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type * as DecisionsModule from "../../src/decisions.ts";
import type { DecisionRequest } from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { load as loadWatch, MIN, type Modules as WatchModules, T0, type Work, world } from "./work-watch-verdict.guards.ts";

// Bugs 846 and 847 guard tests: a question whose wait timed out unanswered holds back no completion, also after a new instruction or a
// recheck, and a card the work does not wait on does not show it as waiting for input. Real Store, DecisionService and WorkWatcher.

export interface Modules extends WatchModules { readonly decisions: typeof DecisionsModule }

const RECEIPT_MS = 30_000;

function rig(m: Modules) {
	const w = world(m);
	const { store } = w;
	const errors: unknown[] = [];
	const service = new m.decisions.DecisionService(store, {
		liveBinding: (d) => d.bindingState === "live" && d.sourceSessionPath ? { sourceSessionPath: d.sourceSessionPath, sourceRequestId: d.sourceRequestId } : undefined,
		sendLive: () => true, dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {},
	}, () => {}, { receiptTimeoutMs: RECEIPT_MS, onError: (error) => errors.push(error) });
	const owner = (work: Work) => ({ conv: "main", scope: `work:${work.id}`, sessionPath: work.path });
	const get = (id: string) => store.getDecision(id)!;
	const latest = (work: Work) => store.latestWorkCommand(work.id)!;
	const r = {
		w, store, service, owner, get, latest,
		card(work: Work, over: Partial<DecisionRequest> = {}) {
			return store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath: work.path, sourceRequestId: crypto.randomUUID(),
				sourceCommandSeq: latest(work).seq, method: "select", payload: { title: "A or B?", options: ["A", "B"] }, bindingState: "live", ...over }).id;
		},
		timeout: (work: Work, id: string) => service.dialogEnded(owner(work), get(id).sourceRequestId, "timeout"),
		instruct(work: Work) {
			w.send(work, { instructions: "next" });
			service.refresh();
		},
		/** The user answers the live card; [received] is the engine's receipt. */
		answer: (id: string) => service.answer(id, { expectedRevision: get(id).revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "A" } }),
		received: (work: Work, id: string) => service.dialogAnswersReceived(owner(work), [{ uiRequestId: get(id).sourceRequestId, answerId: get(id).submissionId! }]),
		/** The user asks the work to check the card again, and the work gets that command. */
		recheck(work: Work, id: string): string {
			const submissionId = crypto.randomUUID();
			service.answer(id, { expectedRevision: get(id).revision, submissionId, mode: "recheck" });
			store.setWorkCommandDelivery(latest(work).id, "accepted");
			strictEqual(get(id).status, "submitted");
			return submissionId;
		},
		report(work: Work, kind: "completed" | "waiting" | "progress", details: Record<string, unknown> = {}) {
			store.recordWorkUpdate(work.id, { sourceKey: crypto.randomUUID(), kind, commandSeq: latest(work).seq, summary: kind, details });
		},
		status: (work: Work) => store.getWork(work.id)!.status,
		state: (id: string) => { const d = get(id); return [d.status, d.bindingState, d.reason]; },
	};
	return { r, close() { service.stop(); w.close(); deepStrictEqual(errors, []); } };
}
type Rig = ReturnType<typeof rig>["r"];

const guard = (name: string, body: (r: Rig) => void | Promise<void>): Guard<Modules> => ({ name, run: async (m) => {
	const { r, close } = rig(m);
	try { await body(r); } finally { close(); }
} });

/** Every way a card whose wait timed out unanswered comes to need a review. Until its wait or its recheck ends, it holds the work back. */
const REVIEWS: readonly { readonly name: string; readonly reason: string; readonly go: (r: Rig, work: Work, id: string) => void }[] = [
	{ name: "instruction-then-timeout", reason: "context_changed", go(r, work, id) {
		r.instruct(work);
		deepStrictEqual([r.state(id), r.store.requiredWorkDecisionIds(work.id)], [["needs_review", "live", "context_changed"], [id]]);
		r.timeout(work, id);
	} },
	{ name: "timeout-then-instruction", reason: "context_changed", go(r, work, id) {
		r.timeout(work, id);
		r.instruct(work);
	} },
	{ name: "recheck-without-a-result", reason: "recheck_incomplete", go(r, work, id) {
		r.timeout(work, id);
		r.w.clock(1);
		r.recheck(work, id);
		r.w.clock(1 + (RECEIPT_MS - 1) / MIN);
		r.service.refresh();
		deepStrictEqual([r.get(id).status, r.store.requiredWorkDecisionIds(work.id)], ["submitted", [id]]);
		r.w.clock(1 + RECEIPT_MS / MIN);
		r.service.refresh();
	} },
	{ name: "recheck-with-a-refused-result", reason: "replacement_rejected", go(r, work, id) {
		r.timeout(work, id);
		const submission_id = r.recheck(work, id);
		throws(() => r.report(work, "progress", { replaces_decision_id: id, submission_id, answer_consumed: true }), { code: "invalid_decision" });
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	...REVIEWS.map(({ name, reason, go }) => guard(`bug-846-a-timed-out-card-lets-the-work-complete-and-closes-with-it-${name}`, (r) => {
		const work = r.w.work();
		const id = r.card(work);
		go(r, work, id);
		deepStrictEqual(r.state(id), ["needs_review", "expired", reason]);
		r.report(work, "completed");
		deepStrictEqual([r.status(work), r.state(id)], ["completed", ["closed", "closed", "work_completed"]]);
	})),
	...REVIEWS.map(({ name, go }) => guard(`bug-846-a-finished-instruction-waits-for-main-and-main-can-close-the-work-${name}`, (r) => {
		const work = r.w.work();
		const id = r.card(work);
		go(r, work, id);
		r.report(work, "waiting", { instruction_done: true });
		strictEqual(r.status(work), "waiting");
		r.store.completeWork(work.id, "close", "goal met");
		deepStrictEqual([r.status(work), r.get(id).status], ["completed", "closed"]);
	})),
	...[false, true].map((instructed) => guard(`bug-847-a-running-work-with-only-a-timed-out-card-is-judged-as-running${instructed ? "-after-an-instruction" : ""}`, (r) => {
		const work = r.w.work();
		const id = r.card(work);
		r.w.event(work, "agent_start");
		deepStrictEqual([r.w.state(work), r.w.verdict(work).next], ["waiting_input/decision_pending", Infinity]);
		r.timeout(work, id);
		if (instructed) r.instruct(work);
		const { state, reason, next } = r.w.verdict(work);
		deepStrictEqual([state, reason, Number.isFinite(next)], ["running", "active", true]);
		// The quiet run is watched again.
		r.w.at((next - T0) / MIN);
		strictEqual(r.w.state(work), "unresponsive/no_activity");
	})),
	guard("bug-847-the-timeout-of-the-only-awaited-card-ends-the-input-wait", (r) => {
		const [told, late, bystander] = [r.w.work("told"), r.w.work("late"), r.w.work("bystander")];
		const id = r.card(told);
		r.card(late, { deadlineAt: T0 + MIN });
		r.card(bystander);
		for (const work of [told, late, bystander]) {
			r.w.report(work, "question");
			strictEqual(r.status(work), "waiting_input");
		}
		r.timeout(told, id);
		const { status, statusReason } = r.store.getWork(told.id)!;
		deepStrictEqual([status, statusReason, r.status(late)], ["running", "decision_expired", "waiting_input"]);
		r.w.clock(1);
		r.service.refresh();
		deepStrictEqual([r.status(late), r.status(bystander)], ["running", "waiting_input"]);
	}),
	guard("bug-847-a-stopped-work-gets-its-full-time-from-the-moment-its-question-timed-out", (r) => {
		const work = r.w.work();
		r.card(work, { required: false, deadlineAt: T0 + 30 * MIN });
		r.w.event(work, "agent_start");
		r.w.report(work, "question");
		r.w.lifecycle(work, "waiting_human");
		r.w.event(work, "agent_settled");
		r.w.every(1, 29);
		strictEqual(r.w.state(work), "waiting_input/decision_pending");
		r.w.clock(30);
		r.service.refresh();
		r.w.every(30, 39);
		deepStrictEqual([r.status(work), r.w.requests.length, r.w.alerts(work)], ["running", 0, []]);
		r.w.every(40, 45);
		deepStrictEqual([r.w.requests.length, r.w.alerts(work)], [1, []]);
	}),
	guard("bug-847-of-the-open-cards-only-a-question-that-timed-out-unanswered-is-a-wait-that-ended", (r) => {
		const [work, other] = [r.w.work("own"), r.w.work("other")];
		const ended = () => r.store.workDecisionEndedAt(work.id);
		const [question, permission, answered] = [r.card(work), r.card(work, { permission: true }), r.card(work)];
		r.w.clock(1);
		r.timeout(work, permission);
		r.answer(answered);
		r.timeout(work, answered);
		strictEqual(ended(), null);
		r.w.clock(2);
		r.timeout(work, question);
		strictEqual(ended(), T0 + 2 * MIN);
		r.w.clock(3);
		r.recheck(work, question);
		r.w.clock(4);
		r.service.refresh();
		deepStrictEqual([r.state(question), ended()], [["needs_review", "expired", "recheck_incomplete"], T0 + 4 * MIN]);
		// The cards of another work are not this work's.
		r.w.clock(5);
		const [late, received, deleted] = [r.card(other), r.card(other), r.card(other)];
		r.timeout(other, late);
		r.answer(received);
		r.received(other, received);
		r.service.dismiss(deleted, { expectedRevision: r.get(deleted).revision });
		deepStrictEqual([late, received, deleted].map((id) => r.get(id).status), ["pending", "delivered", "closed"]);
		strictEqual(ended(), T0 + 4 * MIN);
	}),
	guard("bug-847-a-timeout-changes-only-a-work-that-waits-for-input", (r) => {
		const work = r.w.work();
		const id = r.card(work);
		r.report(work, "waiting");
		r.timeout(work, id);
		strictEqual(r.status(work), "waiting");
	}),
	guard("bug-847-answering-the-other-question-ends-the-input-wait-beside-a-timed-out-card", (r) => {
		const work = r.w.work();
		const [expired, other] = [r.card(work), r.card(work)];
		r.w.report(work, "question");
		r.timeout(work, expired);
		strictEqual(r.status(work), "waiting_input", "the other question is still open");
		r.answer(other);
		deepStrictEqual([r.get(other).status, r.status(work)], ["submitted", "waiting_input"]);
		r.received(work, other);
		deepStrictEqual([r.get(other).status, r.get(expired).status, r.status(work)], ["delivered", "pending", "running"]);
	}),
	guard("bug-847-a-recheck-on-its-way-keeps-the-input-wait-until-it-ends", (r) => {
		const work = r.w.work();
		const [expired, other] = [r.card(work), r.card(work)];
		r.timeout(work, expired);
		r.recheck(work, expired);
		throws(() => r.report(work, "completed"), { code: "required_decisions_pending" });
		r.answer(other);
		r.received(work, other);
		deepStrictEqual([r.get(other).status, r.status(work)], ["delivered", "waiting_input"]);
		r.w.clock(1);
		r.service.refresh();
		deepStrictEqual([r.get(expired).status, r.status(work)], ["needs_review", "running"]);
	}),
	guard("bug-847-an-optional-card-counts-only-while-its-wait-is-live-or-it-holds-an-answer", (r) => {
		const work = r.w.work();
		r.w.event(work, "agent_start");
		for (const bindingState of ["closed", "unknown", "expired"] as const) r.card(work, { required: false, bindingState });
		deepStrictEqual([r.store.unresolvedWorkDecisions(work.id), r.store.awaitingWorkDecisions(work.id), r.w.state(work)], [3, 0, "running/active"]);
		const live = r.card(work, { required: false });
		r.w.turn(work, "waiting_human");
		deepStrictEqual([r.store.awaitingWorkDecisions(work.id), r.w.state(work)], [1, "waiting_input/decision_pending"]);
		r.instruct(work);
		deepStrictEqual([r.get(live).status, r.store.awaitingWorkDecisions(work.id)], ["needs_review", 1]);
		// Bug 427: the answer came, but nothing shows that the work got it.
		const answered = r.card(work, { required: false });
		r.answer(answered);
		strictEqual(r.store.awaitingWorkDecisions(work.id), 1);
		r.timeout(work, answered);
		deepStrictEqual([r.state(answered), r.store.awaitingWorkDecisions(work.id)], [["needs_review", "expired", "receipt_unknown"], 2]);
	}),
	guard("bug-847-a-lost-link-does-not-end-the-input-wait-of-an-optional-question", (r) => {
		const work = r.w.work();
		const id = r.card(work, { required: false });
		r.w.report(work, "question");
		r.service.release(r.owner(work));
		deepStrictEqual([r.get(id).bindingState, r.store.awaitingWorkDecisions(work.id), r.status(work)], ["unknown", 0, "waiting_input"]);
	}),
	guard("bugs-846-847-what-the-work-waits-on-still-blocks-and-shows-as-waiting-for-input-also-over-a-lost-link", async (r) => {
		const cases: Record<string, (work: Work) => string> = {
			live: (work) => r.card(work),
			instructed: (work) => { const id = r.card(work); r.instruct(work); return id; },
			released: (work) => {
				const id = r.card(work, { method: "question" });
				r.store.setDecisionBinding(id, r.get(id).revision, { state: "closed", reason: "instruction_released" });
				return id;
			},
			"report-only": (work) => r.card(work, { bindingState: "closed" }),
			unconfirmed: (work) => { const id = r.card(work); r.answer(id); r.timeout(work, id); return id; },
			permission: (work) => { const id = r.card(work, { permission: true }); r.timeout(work, id); return id; },
			"permission-instructed": (work) => { const id = r.card(work, { permission: true }); r.timeout(work, id); r.instruct(work); return id; },
		};
		const cards = Object.entries(cases).map(([name, make]) => {
			const work = r.w.work(name);
			r.w.event(work, "agent_start");
			return { name, work, id: make(work) };
		});
		for (const { name, work, id } of cards) {
			deepStrictEqual([r.store.requiredWorkDecisionIds(work.id), r.store.awaitingWorkDecisions(work.id), r.w.state(work)], [[id], 1, "waiting_input/decision_pending"], name);
			throws(() => r.report(work, "completed"), { code: "required_decisions_pending" }, name);
			throws(() => r.store.completeWork(work.id, "close", "goal met"), { code: "required_decisions_pending" }, name);
			r.report(work, "waiting", { instruction_done: true });
			strictEqual(r.status(work), "waiting_input", name);
		}
		await r.w.reconnect({ gateway: true, whileAway: () => { for (const { work } of cards) r.service.release(r.owner(work)); } });
		for (const { name, work, id } of cards) {
			ok(["pending", "needs_review"].includes(r.get(id).status), name);
			deepStrictEqual([r.status(work), r.store.awaitingWorkDecisions(work.id), r.w.state(work)], ["waiting_input", 1, "waiting_input/decision_pending"], name);
		}
	}),
];

const STORE = "src/store.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: STORE, anchor: "const expiredUnansweredQuestion = ", lines: 1 },
	{ file: STORE, anchor: "const awaitedDecision = ", lines: 1 },
	{ file: STORE, anchor: "awaitingWorkDecisions(workId: string)" },
	{ file: STORE, anchor: "requiredWorkDecisionIds(workId: string)" },
	{ file: STORE, anchor: "workDecisionEndedAt(workId: string)" },
	{ file: STORE, anchor: "if (binding.state === \"expired\") this.endInputWait(", lines: 1 },
	{ file: STORE, anchor: "private endInputWait(workId: string | null" },
];

export const load = async (src: string, root: string): Promise<Modules> => ({
	...await loadWatch(src, root),
	decisions: await import(join(src, "decisions.ts")),
});
