import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { answers, type Modules, owner, setup } from "./blocked-main-question.guards.ts";

export { load } from "./blocked-main-question.guards.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for the main question release (user rule 2026-10-19: main never pauses on a question). They
// take the modules as a parameter so the mutation run can execute them against a mutated copy of src/.

function withSetup(m: Modules, body: (t: ReturnType<typeof setup>) => void): void {
	const t = setup(m);
	try { body(t); } finally { t.close(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a live main question without an idle deadline is released into an open inbox item",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			const published: unknown[] = [];
			const watcher = new m.DecisionService(t.store, { liveBinding: () => undefined, sendLive: () => false,
				dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {} }, (data) => published.push(data));
			try {
				strictEqual(watcher.releaseMainWait(asked.id), true);
				deepStrictEqual(published.map((data) => (data as { decision: { reason: unknown } }).decision.reason), ["main_released"]);
			} finally {
				watcher.stop();
			}
			const later = t.ask();
			strictEqual(watcher.releaseMainWait(later.id), false, "a stopped service releases nothing");
			strictEqual(t.store.getDecision(later.id)!.bindingState, "live");
			const released = t.service.get(asked.id);
			deepStrictEqual({ status: released.status, bindingState: released.bindingState, reason: released.reason, deadlineAt: released.deadlineAt },
				{ status: "pending", bindingState: "closed", reason: "main_released", deadlineAt: null });
			deepStrictEqual(released.allowedActions, ["resume", "recheck"]);
			strictEqual(t.service.releaseMainWait(asked.id), false);
		}),
	},
	{
		name: "only a resumable closed reason takes a resume answer; a closed native wait does not",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask(Date.now() + 600_000);
			t.service.questionResolved(owner, { type: "question_resolved", id: asked.sourceRequestId, outcome: "cancelled", answers: {}, comment: "", unanswered: ["install"] });
			const closed = t.store.getDecision(asked.id)!;
			deepStrictEqual([closed.bindingState, closed.reason], ["closed", "engine_wait_closed"]);
			deepStrictEqual(t.service.get(asked.id).allowedActions, ["recheck"]);
			throws(() => t.service.answerAction({ actionId: asked.actionId, expectedRevision: closed.revision, submissionId: crypto.randomUUID(), answers }),
				"a chat-card answer to a closed native wait is refused, not resumed");
			try {
				t.request(t.service.get(asked.id), { mode: "resume", response: { answers } });
			} catch {
				// A refusal is the expected outcome too; what matters is that nothing was routed to main.
			}
			const after = t.store.getDecision(asked.id)!;
			strictEqual(after.answerRoute === "follow_up_command" || after.status === "submitted", false);
			strictEqual(t.store.eventsAfter("main", 0, -1).some((event) => event.type === "message.user" &&
				String((event.data as { text?: unknown }).text).startsWith("ZGW_DECISION_COMMAND ")), false);
		}),
	},
	{
		name: "an optional main question, a work question, a dialog and an answered question are not released",
		run: (m) => withSetup(m, (t) => {
			const optional = t.ask(Date.now() + 600_000);
			strictEqual(t.service.releaseMainWait(optional.id), false);
			strictEqual(t.service.get(optional.id).bindingState, "live");
			const work = t.service.observe({ ...owner, scope: "work:w1" }, { ...t.ask(), sourceRequestId: "work-q", actionId: "work:w1::work-q" })!;
			strictEqual(t.service.releaseMainWait(work.id), false);
			const select = t.service.observe(owner, { actionId: "conv:main::sel", sourceRequestId: "sel", method: "select", permission: false,
				payload: { title: "Pick", detail: "", options: ["a", "b"] }, deadlineAt: null })!;
			strictEqual(t.service.releaseMainWait(select.id), false);
			const answered = t.ask();
			t.request(t.service.get(answered.id), { mode: "answer", response: { answers } });
			strictEqual(t.service.releaseMainWait(answered.id), false);
			strictEqual(t.service.get(answered.id).bindingState, "live");
			const review = t.ask();
			t.store.setThread("main", "/sessions/other.jsonl");
			t.service.refresh();
			deepStrictEqual([t.store.getDecision(review.id)!.status, t.store.getDecision(review.id)!.bindingState], ["needs_review", "live"]);
			strictEqual(t.service.releaseMainWait(review.id), false, "a question under review is not released");
		}),
	},
	{
		name: "chat lines leave a released question open, and its late answer reaches main as a follow-up command",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.service.releaseMainWait(asked.id);
			t.chat("something unrelated");
			t.chat("and one more");
			const open = t.service.get(asked.id);
			deepStrictEqual([open.status, open.allowedActions], ["pending", ["resume", "recheck"]]);
			const submitted = t.request(open, { mode: "resume", response: { answers } });
			deepStrictEqual([submitted.status, submitted.answerRoute], ["submitted", "follow_up_command"]);
			strictEqual(t.sent.length, 0);
			const command = t.store.eventsAfter("main", 0, -1).filter((event) => event.type === "message.user")
				.map((event) => String((event.data as { text?: unknown }).text)).find((text) => text.startsWith("ZGW_DECISION_COMMAND "));
			if (!command) throw new Error("decision_command_missing");
			const payload = JSON.parse(command.slice("ZGW_DECISION_COMMAND ".length)) as Record<string, unknown>;
			deepStrictEqual([payload.decision_id, payload.decision_operation, payload.response], [asked.id, "answer", { answers }]);
			deepStrictEqual((payload.question as { questions: unknown[] }).questions, asked.payload.questions);
		}),
	},
	{
		name: "a chat-card answer to a released question goes to main as a resume; a live one stays a native answer",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.service.releaseMainWait(asked.id);
			strictEqual(t.service.answerAction({ actionId: asked.actionId, answers }), true);
			deepStrictEqual([t.store.getDecision(asked.id)!.submissionMode, t.store.getDecision(asked.id)!.answerRoute], ["resume", "follow_up_command"]);
			const live = t.ask(Date.now() + 600_000);
			strictEqual(t.service.answerAction({ actionId: live.actionId, answers }), true);
			deepStrictEqual([t.store.getDecision(live.id)!.submissionMode, t.store.getDecision(live.id)!.answerRoute], ["answer", "live_response"]);
			const unbound = t.ask(Date.now() + 600_000);
			t.native.pending = false;
			strictEqual(t.service.answerAction({ actionId: unbound.actionId, answers }), false, "an unbound live card is not answered");
		}),
	},
	{
		name: "a reported replacement question is stored in the shape of an ask_user_question card",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask(Date.now() + 600_000);
			const submissionId = crypto.randomUUID();
			t.service.answer(asked.id, { expectedRevision: t.service.get(asked.id).revision, submissionId, mode: "recheck" });
			const options = [{ label: "Ship", description: "go" }, { label: "Hold", description: "wait" }];
			const replacement = t.store.replaceDecisionFromReport({
				scope: owner.scope, sourceSessionPath: owner.sessionPath, reportId: crypto.randomUUID(), submissionId,
				details: { replaces_decision_id: asked.id, submission_id: submissionId, replacement: { method: "question", required: true,
					payload: { questions: [{ header: "Deploy", question: "Deploy now?", multiSelect: false, options }, { question: "Notes?", options: [] }] } } },
			});
			const payload = t.store.getDecision(replacement.id)!.payload as Record<string, unknown>;
			deepStrictEqual([payload.title, payload.detail, payload.options], ["Deploy · Notes?", "", []]);
			deepStrictEqual((payload.questions as Record<string, unknown>[]).map((q) => [q.id, q.options]), [["q1", options], ["q2", []]]);
			const card = t.store.eventsAfter("main", 0, -1).filter((event) => event.type === "action.request").at(-1)!.data as Record<string, unknown>;
			deepStrictEqual([card.title, card.detail, card.options, card.questions], [payload.title, "", [], payload.questions]);
			const again = t.ask(Date.now() + 600_000);
			const second = crypto.randomUUID();
			t.service.answer(again.id, { expectedRevision: t.service.get(again.id).revision, submissionId: second, mode: "recheck" });
			const titled = t.store.replaceDecisionFromReport({
				scope: owner.scope, sourceSessionPath: owner.sessionPath, reportId: crypto.randomUUID(), submissionId: second,
				details: { replaces_decision_id: again.id, submission_id: second, replacement: { method: "question", required: true,
					payload: { title: "Given title", detail: "Why", questions: [{ header: "Deploy", question: "Deploy now?", options }] } } },
			});
			const kept = t.store.getDecision(titled.id)!.payload as Record<string, unknown>;
			deepStrictEqual([kept.title, kept.detail], ["Given title", "Why"]);
		}),
	},
];

export const MUTATION_REGIONS = [
	{ file: "src/decisions.ts", anchor: "const released = (decision.bindingState === \"closed\" && decision.reason === \"main_released\") || releasedWorkQuestion(decision);", lines: 2 },
	{ file: "src/decisions.ts", anchor: "mode: released ? \"resume\" : \"answer\", response,", lines: 1 },
	{ file: "src/store.ts", anchor: "export function replacementQuestionPayload(" },
	{ file: "src/decisions.ts", anchor: "\treleaseMainWait(" },
	{ file: "src/decisions.ts", anchor: "(decision.bindingState === \"closed\" && RESUMABLE_CLOSED.has(", lines: 1 },
	{ file: "src/store.ts", anchor: "(d.bindingState === \"closed\" && RESUMABLE_CLOSED.has(", lines: 1 },
] as const;
