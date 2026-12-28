import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as DecisionsModule from "../../src/decisions.ts";
import type { DecisionInfo } from "../../src/protocol.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as WorkModule from "../../src/work.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 127 guard tests: a work's inbox question must stay answerable when its native wait ends without an answer
// (waitForAnswer false, a generation drain or an owner release), when a recheck turn ends without a replacement, and a
// recheck report whose details are not an object is refused instead of silently accepted. A permission never resumes.

// Bug 845: the asker closes a rechecked question it no longer needs.

export interface Modules {
	readonly decisions: typeof DecisionsModule; readonly store: typeof StoreModule; readonly work: typeof WorkModule;
	/** The text of web/app.js. */
	readonly app: string;
}

const QUESTIONS = [{ id: "install", header: "Install", question: "Install?", options: [{ label: "Yes" }, { label: "No" }] }];
const ANSWER = { answers: { install: { selected: ["Yes"] } } };

function setup(m: Modules, live = false) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-bug127-guard-"));
	const published: DecisionInfo[] = [];
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	const mainPath = join(dir, "main.jsonl");
	store.setThread("main", mainPath);
	const { work } = store.createWork({
		ownerConv: "main", title: "bug 127", goal: "ask", cwd: dir, sessionPath: join(dir, "work.jsonl"),
		requestKey: JSON.stringify([mainPath, crypto.randomUUID()]), sourceSessionPath: mainPath, payload: { instructions: "ask" },
	});
	const owner = { conv: "main", scope: `work:${work.id}`, sessionPath: work.sessionPath };
	const service = new m.decisions.DecisionService(store, {
		liveBinding: (decision) => live && decision.bindingState === "live" && decision.sourceSessionPath
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: () => live, dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {},
	}, (data) => published.push(data.decision), { onError: () => {} });
	const ask = (requestId: string, over: { detached?: boolean; toolCallId?: string; questions?: unknown } = {}) => service.observe(owner, {
		actionId: `${owner.scope}::${requestId}`, sourceRequestId: requestId, method: "question", permission: false,
		payload: { title: "Install", detail: "", options: [], questions: over.questions ?? QUESTIONS, toolCallId: over.toolCallId ?? "call_q",
			...(over.detached === false ? {} : { waitForAnswer: false }) },
		deadlineAt: null,
	})!;
	const resolved = (requestId: string, outcome = "cancelled") => service.questionResolved(owner, {
		type: "question_resolved", sessionId: "work-rpc", id: requestId, outcome, answers: {}, comment: "", unanswered: ["install"],
	});
	const post = (id: string, body: Record<string, unknown>) => service.answer(id, {
		expectedRevision: store.getDecision(id)!.revision, submissionId: crypto.randomUUID(), ...body,
	});
	const newCommands = (since: number) => store["listWorkCommands"](work.id).slice(since);
	const done = () => {
		service.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	};
	return { store, service, work, owner, ask, resolved, post, newCommands, done, published };
}

async function within(m: Modules, fn: (s: ReturnType<typeof setup>) => void | Promise<void>, live = false): Promise<void> {
	const s = setup(m, live);
	try {
		await fn(s);
	} finally {
		s.done();
	}
}

function resumedToWork(s: ReturnType<typeof setup>, id: string): void {
	const before = s.store["listWorkCommands"](s.work.id).length;
	const after = s.post(id, { mode: "resume", response: ANSWER });
	deepStrictEqual([after.status, after.answerRoute, after.submissionMode], ["submitted", "follow_up_command", "resume"]);
	const created = s.newCommands(before);
	strictEqual(created.length, 1);
	deepStrictEqual([created[0]!.kind, (created[0]!.payload as Record<string, unknown>).decision_operation,
		(created[0]!.payload as Record<string, unknown>).response], ["instruct", "answer", ANSWER]);
}

type Setup = ReturnType<typeof setup>;

/**
 * Bug 401: a work card answered live in an extension dialog (the git guard card), put into receipt review and rechecked.
 * `answered: false` leaves it unanswered; `live: false` answers it by a resumed follow-up command instead.
 */
function rechecked(s: Setup, over: { method?: "select" | "question"; permission?: boolean; answered?: boolean; live?: boolean; gitGuard?: true } = {}) {
	const requestId = crypto.randomUUID();
	const question = over.method === "question";
	const live = over.live !== false;
	let decision = s.store.createDecision({
		ownerConv: "main", scope: s.owner.scope, workId: s.work.id, sourceSessionPath: s.work.sessionPath, sourceRequestId: requestId,
		sourceCommandSeq: s.work.latestCommandSeq, legacyActionId: null, method: over.method ?? "select", permission: over.permission ?? false,
		required: true, payload: question ? { title: "Install", questions: QUESTIONS } : { title: "GIT_GUARD_BLOCKED commit", options: ["Proceed", "Stop"], ...(over.gitGuard ? { gitGuard: true } : {}) },
		bindingState: live ? "live" : "expired", deadlineAt: null,
	});
	if (over.answered !== false) {
		decision = s.store.submitDecision(decision.id, {
			expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: live ? "answer" : "resume",
			response: question ? ANSWER : { value: "Stop" },
			...(live ? { liveBinding: { sourceSessionPath: s.work.sessionPath, sourceRequestId: requestId } } : {}),
		});
	}
	decision = s.store.transitionDecision(decision.id, decision.revision, { status: "needs_review", reason: "receipt_unknown" });
	const claim = s.store.claimDecision(decision.id, { expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "recheck" });
	const command = s.store.getWorkCommand(claim.operation!.data.commandId!)!;
	s.store.setWorkCommandDelivery(s.store["listWorkCommands"](s.work.id)[0]!.id, "accepted", { disposition: "guard" });
	return { decision, command, submissionId: claim.operation!.data.request.submissionId };
}

/**
 * Bug 426: a work's extension dialog card (Init-deep, git guard, ...) answered by the user. `live: false` answers it by a
 * resumed follow-up command; `answered: false` leaves it unanswered.
 */
function dialogCard(s: Setup, requestId: string, over: { method?: "select" | "question"; permission?: boolean; answered?: boolean; live?: boolean; sessionPath?: string } = {}) {
	const live = over.live !== false;
	const question = over.method === "question";
	const sourceSessionPath = over.sessionPath ?? s.work.sessionPath;
	let decision = s.store.createDecision({
		ownerConv: "main", scope: s.owner.scope, workId: s.work.id, sourceSessionPath, sourceRequestId: requestId,
		sourceCommandSeq: s.work.latestCommandSeq, legacyActionId: null, method: over.method ?? "select", permission: over.permission ?? false,
		required: true, payload: question ? { title: "Install", questions: QUESTIONS } : { title: "Init-deep", options: ["Run now", "Skip this time"] },
		bindingState: live ? "live" : "expired", deadlineAt: null,
	});
	if (over.answered === false) return decision;
	decision = s.store.submitDecision(decision.id, {
		expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: live ? "answer" : "resume",
		response: question ? ANSWER : { value: "Run now" },
		...(live ? { liveBinding: { sourceSessionPath, sourceRequestId: requestId } } : {}),
	});
	return decision;
}
const unresolvedStatus = (status: string) => status === "pending" || status === "needs_review";
const statusOf = (s: Setup, id: string) => { const d = s.store.getDecision(id)!; return [d.status, d.reason]; };

function consumedReport(s: Setup, card: ReturnType<typeof rechecked>, kind: "completed" | "progress" = "progress", extra: Record<string, unknown> = {}) {
	return s.store.recordWorkUpdate(s.work.id, {
		sourceKey: crypto.randomUUID(), kind, commandSeq: card.command.seq, summary: "The dialog already received the answer",
		details: { replaces_decision_id: card.decision.id, submission_id: card.submissionId, answer_consumed: true, ...extra },
	});
}

const WHY = "The login is already done";

/** Runs `fn` as if `ms` had passed: the 30 s receipt time of a recheck is over without a wait. */
function later(ms: number, fn: () => void): void {
	const now = Date.now;
	Date.now = () => now() + ms;
	try { fn(); } finally { Date.now = now; }
}

/** The user rechecks a card and the work receives that command. */
function recheckOf(s: Setup, id: string) {
	const before = s.store["listWorkCommands"](s.work.id).length;
	s.post(id, { mode: "recheck" });
	const command = s.newCommands(before)[0]!;
	s.store.setWorkCommandDelivery(command.id, "accepted", { disposition: "guard" });
	return { id, command, submissionId: String((command.payload as Record<string, unknown>).submission_id) };
}

/** Bug 845: a work's required question whose wait ended without an answer, rechecked by the user. */
function askedAgain(s: Setup, requestId = "r1") {
	s.store.setWorkCommandDelivery(s.store["listWorkCommands"](s.work.id)[0]!.id, "accepted", { disposition: "guard" });
	const question = s.ask(requestId, { detached: false, toolCallId: `call_${requestId}` });
	s.resolved(requestId);
	return recheckOf(s, question.id);
}

function unneeded(s: Setup, card: ReturnType<typeof recheckOf>, over: { kind?: "progress" | "question" | "completed"; commandSeq?: number; sourceKey?: string; details?: Record<string, unknown> } = {}) {
	return s.store.recordWorkUpdate(s.work.id, {
		sourceKey: over.sourceKey ?? crypto.randomUUID(), kind: over.kind ?? "progress", commandSeq: over.commandSeq ?? card.command.seq, summary: "Not needed any more",
		details: { replaces_decision_id: card.id, submission_id: card.submissionId, no_longer_needed: WHY, ...over.details },
	});
}

const workState = (s: Setup) => { const work = s.store.getWork(s.work.id)!; return [work.status, work.statusReason]; };
const waitForInput = (s: Setup) => s.store.observeWork(s.work.id, "waiting_input", "required_decisions_pending");
const instruct = (s: Setup) => s.store.addWorkCommand(s.work.id, { kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: s.store.getConversation("main")!.threadId!, payload: { instructions: "Next step" } });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug-845-a-question-no-longer-needed-closes-with-its-reason-before-and-after-30-seconds", run: (m) => within(m, (s) => {
		const closedCards: { id: string; why: string }[] = [];
		for (const [requestId, late, why] of [["r1", false, WHY], ["r2", true, "The branch was deleted"]] as const) {
			const card = askedAgain(s, requestId);
			closedCards.push({ id: card.id, why });
			if (late) {
				later(31_000, () => s.service.refresh());
				deepStrictEqual(statusOf(s, card.id), ["needs_review", "recheck_incomplete"]);
			}
			const update = unneeded(s, card, { details: { no_longer_needed: why } });
			const closed = s.store.getDecision(card.id)!;
			deepStrictEqual([closed.status, closed.bindingState, closed.reason, closed.supersededBy], ["closed", "closed", "no_longer_needed", null]);
			deepStrictEqual(s.store.eventsOf("main", ["decision.no_longer_needed"], 0).at(-1)!.data,
				{ scope: s.owner.scope, reportId: update.sourceKey, oldId: card.id, details: update.details });
			// The same report replays to the closed card and records nothing; another report on it comes too late.
			const replay = (details: unknown) => s.store.replaceDecisionFromReport({ scope: s.owner.scope, sourceSessionPath: s.work.sessionPath,
				reportId: update.sourceKey, commandId: card.command.id, details });
			const events = s.store.newestSeq();
			deepStrictEqual([replay(update.details).id, replay(update.details).revision, s.store.newestSeq()], [closed.id, closed.revision, events]);
			throws(() => replay({ ...(update.details as object), no_longer_needed: "changed" }), { code: "source_conflict" });
			throws(() => unneeded(s, card), { code: "decision_conflict" });
			deepStrictEqual(statusOf(s, card.id), ["closed", "no_longer_needed"]);
		}
		// Each chat card shows its own asker's words, once.
		s.service.refresh();
		const shown = s.store.eventsOf("main", ["action.resolved"], 0).map((event) => event.data as { decisionId: string; answer: { kind: string; reason: string } });
		strictEqual(shown.length, closedCards.length);
		const { en, ko } = m.decisions.NO_LONGER_NEEDED;
		for (const { id, why } of closedCards) {
			const { kind, reason } = shown.find((data) => data.decisionId === id)!.answer;
			deepStrictEqual([kind, [en, ko].some((text) => text.replace("{why}", why) === reason)], ["cancel", true], why);
		}
	}) },
	{ name: "bug-845-the-wait-for-input-ends-with-the-last-required-question-and-stays-while-another-is-open", run: async (m) => {
		for (const kind of ["progress", "question"] as const) await within(m, (s) => {
			const card = askedAgain(s);
			const other = s.ask("r2", { detached: false, toolCallId: "call_r2" });
			waitForInput(s);
			unneeded(s, card, { kind });
			deepStrictEqual([statusOf(s, card.id)[0], workState(s)[0]], ["closed", "waiting_input"], kind);
			s.resolved("r2");
			unneeded(s, recheckOf(s, other.id), { kind });
			strictEqual(workState(s)[0], "running", kind);
		});
		await within(m, (s) => {
			const card = askedAgain(s);
			const other = s.ask("r2", { detached: false, toolCallId: "call_r2" });
			throws(() => unneeded(s, card, { kind: "completed" }), { code: "required_decisions_pending", ids: [other.id] });
			strictEqual(workState(s)[0], "waiting_input");
		});
		await within(m, (s) => {
			unneeded(s, askedAgain(s), { kind: "completed" });
			strictEqual(workState(s)[0], "completed");
		});
	} },
	// The report's own status rule does not apply to an older command or an observation, so only the closed card ends the wait there.
	{ name: "bug-845-a-wait-for-input-that-ended-with-the-card-is-not-written-back", run: async (m) => {
		await within(m, (s) => {
			const card = askedAgain(s);
			instruct(s);
			waitForInput(s);
			unneeded(s, card);
			deepStrictEqual(workState(s), ["running", "decision_closed"]);
		});
		await within(m, (s) => {
			const card = rechecked(s);
			instruct(s);
			waitForInput(s);
			consumedReport(s, card);
			deepStrictEqual(workState(s), ["running", "decision_closed"]);
		});
		await within(m, (s) => {
			const question = s.ask("r1");
			s.resolved("r1");
			const before = s.store["listWorkCommands"](s.work.id).length;
			resumedToWork(s, question.id);
			waitForInput(s);
			s.store.setWorkCommandDelivery(s.newCommands(before)[0]!.id, "accepted", { disposition: "guard" });
			s.store.recordWorkUpdate(s.work.id, { sourceKey: "seen", kind: "observation", commandSeq: null, summary: "seen", details: {} });
			deepStrictEqual([statusOf(s, question.id)[0], workState(s)[0]], ["delivered", "running"]);
		});
	} },
	{ name: "bug-845-no-longer-needed-is-refused-without-a-visible-reason-or-together-with-another-result", run: (m) => within(m, (s) => {
		const card = askedAgain(s);
		for (const details of [{ no_longer_needed: "" }, { no_longer_needed: " \n\u200b" }, { no_longer_needed: true }, { no_longer_needed: null }, { no_longer_needed: { why: WHY } },
			{ replacement: { method: "select", payload: { title: "Again", options: ["A"] } } }, { replacement_decision_id: card.id }, { answer_consumed: true }]) {
			throws(() => unneeded(s, card, { details }), { code: "invalid_decision" }, JSON.stringify(details));
			deepStrictEqual(statusOf(s, card.id), ["needs_review", "replacement_rejected"]);
		}
		unneeded(s, card);
		deepStrictEqual(statusOf(s, card.id), ["closed", "no_longer_needed"]);
	}) },
	{ name: "bug-845-a-permission-and-a-git-guard-card-are-never-closed-as-no-longer-needed-and-their-recheck-does-not-offer-it", run: (m) => within(m, (s) => {
		const offered = (command: { payload: unknown }) => String((command.payload as Record<string, unknown>).instructions).includes("no_longer_needed");
		for (const over of [{ permission: true }, { gitGuard: true as const }]) {
			const card = rechecked(s, over);
			throws(() => unneeded(s, { id: card.decision.id, command: card.command, submissionId: card.submissionId }), { code: "invalid_decision" });
			deepStrictEqual([statusOf(s, card.decision.id), offered(card.command)], [["needs_review", "replacement_rejected"], false]);
		}
		// Any other dialog card of the work may be closed so, like its questions.
		const dialog = rechecked(s, { answered: false });
		unneeded(s, { id: dialog.decision.id, command: dialog.command, submissionId: dialog.submissionId });
		deepStrictEqual([statusOf(s, dialog.decision.id), offered(dialog.command), offered(askedAgain(s).command)], [["closed", "no_longer_needed"], true, true]);
	}) },
	{ name: "bug-845-only-the-asker-closes-the-card-on-its-own-recheck", run: (m) => within(m, (s) => {
		const card = askedAgain(s);
		const mainPath = s.store.getConversation("main")!.threadId!;
		const other = s.store.createWork({ ownerConv: "main", title: "other", goal: "other", cwd: "/", sessionPath: `${s.work.sessionPath}.other`,
			requestKey: crypto.randomUUID(), sourceSessionPath: mainPath, payload: { instructions: "other" } });
		const details = { replaces_decision_id: card.id, submission_id: card.submissionId, no_longer_needed: WHY };
		throws(() => s.store.recordWorkUpdate(other.work.id, { sourceKey: "other", kind: "progress", commandSeq: other.command.seq, summary: "other", details }), { code: "decision_conflict" });
		throws(() => s.store.replaceDecisionFromReport({ scope: s.owner.scope, sourceSessionPath: other.work.sessionPath, reportId: "session", commandId: card.command.id, details }), { code: "decision_conflict" });
		throws(() => unneeded(s, card, { commandSeq: 1 }), { code: "decision_conflict" });
		deepStrictEqual(statusOf(s, card.id), ["submitted", "recheck_requested"]);
		throws(() => unneeded(s, card, { details: { submission_id: crypto.randomUUID() } }), { code: "submission_conflict" });
		deepStrictEqual([statusOf(s, card.id), s.store.eventsOf("main", ["decision.no_longer_needed"], 0)], [["needs_review", "replacement_rejected"], []]);
	}) },
	{ name: "bug-845-a-progress-report-that-only-names-the-card-is-an-ordinary-report", run: (m) => within(m, (s) => {
		const card = askedAgain(s);
		s.store.recordWorkUpdate(s.work.id, { sourceKey: "named", kind: "progress", commandSeq: card.command.seq, summary: "Checking", details: { replaces_decision_id: card.id } });
		deepStrictEqual([statusOf(s, card.id)[0], workState(s)[0]], ["submitted", "running"]);
	}) },
	{ name: "bug-845-the-web-card-says-that-the-asker-no-longer-needs-the-answer", run: (m) => {
		const start = m.app.indexOf("function cardStatus(");
		const cardStatus = new Function("t", "isUnresolved", "inbox", "waitReason", `${m.app.slice(start, m.app.indexOf("\n}\n", start) + 2)}; return cardStatus;`)(
			(key: string) => key, () => false, { online: true }, () => "waiting") as (decision: unknown, p: unknown, busy: boolean, review: boolean) => string;
		const shown = (reason: string) => cardStatus({ status: "closed", reason, supersededBy: null }, {}, false, false);
		deepStrictEqual([shown("no_longer_needed"), shown("work_failed")], ["decision.noLongerNeeded", "decision.closed"]);
	} },
	{ name: "bug-401-a-work-closes-its-answered-dialog-card-with-answer-consumed-and-then-completes", run: (m) => within(m, (s) => {
		const card = rechecked(s);
		const update = consumedReport(s, card);
		const closed = s.store.getDecision(card.decision.id)!;
		deepStrictEqual([closed.status, closed.bindingState, closed.reason, closed.supersededBy], ["closed", "closed", "dialog_answer_consumed", null]);
		// The same report key replays to the closed card; a changed report under that key is a source conflict.
		const replay = (details: unknown) => s.store.replaceDecisionFromReport({ scope: s.owner.scope, sourceSessionPath: s.work.sessionPath,
			reportId: update.sourceKey, commandId: card.command.id, details });
		deepStrictEqual([replay(update.details).id, replay(update.details).revision], [closed.id, closed.revision]);
		throws(() => replay({ ...(update.details as object), note: "changed" }), { code: "source_conflict" });
		s.store.recordWorkUpdate(s.work.id, { sourceKey: crypto.randomUUID(), kind: "completed", commandSeq: card.command.seq, summary: "Done", details: {} });
		strictEqual(s.store.getWork(s.work.id)!.status, "completed");
	}) },
	{ name: "bug-401-answer-consumed-is-refused-for-a-native-question-and-a-permission", run: (m) => within(m, (s) => {
		for (const over of [{ method: "question" as const }, { permission: true }]) {
			const card = rechecked(s, over);
			throws(() => consumedReport(s, card), { code: "invalid_decision" });
			// Bug 591: the refused report shows on the card instead of leaving it waiting for a recheck result.
			deepStrictEqual(statusOf(s, card.decision.id), ["needs_review", "replacement_rejected"]);
		}
	}) },
	{ name: "bug-401-answer-consumed-is-refused-for-an-unanswered-or-follow-up-answered-card", run: (m) => within(m, (s) => {
		for (const over of [{ answered: false }, { live: false }]) {
			const card = rechecked(s, over);
			throws(() => consumedReport(s, card), { code: "invalid_decision" });
			deepStrictEqual(statusOf(s, card.decision.id), ["needs_review", "replacement_rejected"]);
		}
	}) },
	{ name: "bug-401-answer-consumed-must-be-true-and-alone", run: (m) => within(m, (s) => {
		const card = rechecked(s);
		for (const extra of [{ answer_consumed: "yes" }, { replacement: { method: "select", payload: { title: "Again", options: ["A"] } } },
			{ replacement_decision_id: card.decision.id }]) {
			throws(() => consumedReport(s, card, "progress", extra), { code: "invalid_decision" });
		}
		deepStrictEqual(statusOf(s, card.decision.id), ["needs_review", "replacement_rejected"]);
		// The refusals never close the card: the work's valid report on the same recheck still does.
		consumedReport(s, card);
		deepStrictEqual(statusOf(s, card.decision.id), ["closed", "dialog_answer_consumed"]);
	}) },
	// The guard's receipt can still arrive after the recheck: a card it already delivered (or one already closed) is never
	// closed again by answer_consumed.
	{ name: "bug-401-answer-consumed-does-not-close-a-card-already-delivered-or-closed", run: (m) => within(m, (s) => {
		for (const status of ["delivered", "closed"] as const) {
			const card = rechecked(s);
			const current = s.store.getDecision(card.decision.id)!;
			s.store.transitionDecision(current.id, current.revision, { status, reason: "dialog_receipt" });
			throws(() => consumedReport(s, card), { code: "decision_conflict" });
			deepStrictEqual([s.store.getDecision(card.decision.id)!.status, s.store.getDecision(card.decision.id)!.reason], [status, "dialog_receipt"]);
		}
	}) },
	// Work 63902443 (bug 607 sweep): a replacement report is refused the same way for a card already delivered or closed.
	{ name: "a-replacement-report-does-not-replace-a-card-already-delivered-or-closed", run: (m) => within(m, (s) => {
		for (const status of ["delivered", "closed"] as const) {
			const card = rechecked(s);
			const current = s.store.getDecision(card.decision.id)!;
			s.store.transitionDecision(current.id, current.revision, { status, reason: "dialog_receipt" });
			throws(() => s.store.recordWorkUpdate(s.work.id, {
				sourceKey: crypto.randomUUID(), kind: "question", commandSeq: card.command.seq, summary: "Asked again",
				details: { replaces_decision_id: card.decision.id, submission_id: card.submissionId,
					replacement: { method: "select", required: true, payload: { title: "Again", options: ["A", "B"] } } },
			}), { code: "decision_conflict" });
			const after = s.store.getDecision(card.decision.id)!;
			deepStrictEqual([after.status, after.reason, after.supersededBy], [status, "dialog_receipt", null]);
		}
	}) },
	{ name: "bug-401-answer-consumed-is-refused-for-a-main-conversation-card", run: (m) => within(m, (s) => {
		const mainPath = s.store.getConversation("main")!.threadId!;
		let decision = s.store.createDecision({
			ownerConv: "main", scope: "conv:main", sourceSessionPath: mainPath, sourceRequestId: "main-guard", legacyActionId: null,
			method: "select", required: true, payload: { title: "GIT_GUARD_BLOCKED push", options: ["Proceed", "Stop"] }, bindingState: "live", deadlineAt: null,
		});
		decision = s.store.submitDecision(decision.id, { expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { value: "Stop" }, liveBinding: { sourceSessionPath: mainPath, sourceRequestId: "main-guard" } });
		decision = s.store.transitionDecision(decision.id, decision.revision, { status: "needs_review", reason: "receipt_unknown" });
		const submissionId = crypto.randomUUID();
		s.store.claimDecision(decision.id, { expectedRevision: decision.revision, submissionId, mode: "recheck" });
		throws(() => s.store.replaceDecisionFromReport({ scope: "conv:main", sourceSessionPath: mainPath, reportId: "main-report", submissionId,
			details: { replaces_decision_id: decision.id, submission_id: submissionId, answer_consumed: true } }), { code: "invalid_decision" });
		strictEqual(s.store.getDecision(decision.id)!.status, "submitted");
	}) },
	{ name: "bug-426-a-work-session-forwards-its-ui-events-and-native-permission-evidence-only", run: (m) => {
		const forwarded = (event: Record<string, unknown>) => m.work.workUiEvent({ sessionId: "w", ...event } as never);
		deepStrictEqual([
			forwarded({ type: "extension_event", name: "zgw.git_guard_received" }),
			forwarded({ type: "extension_event", name: "zgw.native_permission_asked" }),
			forwarded({ type: "extension_event", name: "zgw.native_permission_replied" }),
			forwarded({ type: "extension_ui_request" }),
			forwarded({ type: "question_resolved" }),
			forwarded({ type: "extension_event", name: "zgw.other" }),
			forwarded({ type: "entry_appended", name: "zgw.git_guard_received" }),
		], [false, true, true, true, true, false, false]);
	} },
	{ name: "bug-426-the-engine-receipt-delivers-only-the-card-of-its-own-request-session-and-submission", run: (m) => within(m, (s) => {
		const card = dialogCard(s, "r1");
		const other = dialogCard(s, "r2");
		deepStrictEqual([card.status, card.answerRoute], ["submitted", "live_response"]);
		s.service.dialogAnswersReceived(s.owner, [{ uiRequestId: "r1", answerId: other.submissionId! }, { uiRequestId: "r1" }, { uiRequestId: "r3", answerId: card.submissionId! }]);
		s.service.dialogAnswersReceived({ ...s.owner, sessionPath: `${s.work.sessionPath}.other` }, [{ uiRequestId: "r1", answerId: card.submissionId! }]);
		deepStrictEqual(statusOf(s, card.id), ["submitted", null]);
		s.service.dialogAnswersReceived(s.owner, [{ uiRequestId: "r1", answerId: card.submissionId! }]);
		deepStrictEqual(statusOf(s, card.id), ["delivered", "dialog_receipt"]);
		deepStrictEqual(statusOf(s, other.id), ["submitted", null]);
		// The inbox hears the delivery at once, not at some later refresh.
		strictEqual(s.published.some((d) => d.id === card.id && d.status === "delivered"), true);
	}) },
	{ name: "bug-426-a-receipt-unknown-dialog-card-is-delivered-but-not-another-review-a-question-a-permission-or-a-resume", run: (m) => within(m, (s) => {
		const review = (card: ReturnType<typeof dialogCard>, reason: string) => s.store.transitionDecision(card.id, card.revision, { status: "needs_review", reason });
		const lost = review(dialogCard(s, "lost"), "receipt_unknown");
		const recheck = review(dialogCard(s, "recheck"), "recheck_incomplete");
		const question = dialogCard(s, "question", { method: "question" });
		const permission = dialogCard(s, "permission", { permission: true });
		const resumed = dialogCard(s, "resumed", { live: false });
		const unanswered = dialogCard(s, "unanswered", { answered: false });
		s.service.dialogAnswersReceived(s.owner, [lost, recheck, question, permission, resumed, unanswered]
			.map((d) => ({ uiRequestId: d.sourceRequestId, ...(d.submissionId === null ? {} : { answerId: d.submissionId }) })));
		deepStrictEqual(statusOf(s, lost.id), ["delivered", "dialog_receipt"]);
		deepStrictEqual(statusOf(s, recheck.id), ["needs_review", "recheck_incomplete"]);
		deepStrictEqual([statusOf(s, question.id)[0], statusOf(s, permission.id)[0], statusOf(s, resumed.id)[0], statusOf(s, unanswered.id)[0]],
			["submitted", "submitted", "submitted", "pending"]);
	}) },
	{ name: "bug-426-an-answered-dialog-card-holds-back-completion-until-the-engine-receipt", run: (m) => within(m, (s) => {
		const card = dialogCard(s, "r1");
		const first = s.store["listWorkCommands"](s.work.id)[0]!;
		s.store.setWorkCommandDelivery(first.id, "accepted", { disposition: "guard" });
		const complete = () => s.store.recordWorkUpdate(s.work.id, { sourceKey: crypto.randomUUID(), kind: "completed", commandSeq: first.seq, summary: "Done", details: {} });
		throws(complete, { code: "required_decisions_pending" });
		deepStrictEqual(s.store.requiredWorkDecisionIds(s.work.id), [card.id]);
		s.service.dialogAnswersReceived(s.owner, [{ uiRequestId: "r1", answerId: card.submissionId! }]);
		deepStrictEqual(s.store.requiredWorkDecisionIds(s.work.id), []);
		complete();
		strictEqual(s.store.getWork(s.work.id)!.status, "completed");
	}) },
	{ name: "bug-426-dialog-receipts-read-the-engine-answer-ledger", run: (m) => {
		deepStrictEqual(m.work.dialogReceipts(null), []);
		deepStrictEqual(m.work.dialogReceipts({ uiRequestId: "a" }), []);
		deepStrictEqual(m.work.dialogReceipts([{ uiRequestId: "a", answerId: "s1" }, { uiRequestId: "b" }, { uiRequestId: 3 }, "c", { uiRequestId: "d", answerId: 4 }]),
			[{ uiRequestId: "a", answerId: "s1" }, { uiRequestId: "b" }, { uiRequestId: "d" }]);
	} },
	{ name: "bug-343-a-session-waits-only-for-its-children-or-background-work", run: (m) => {
		const waits = (state: unknown) => m.work.sessionWaiting({ isStreaming: false, lifecycle: { state } });
		// Work 567c0b80: `running` with isStreaming false is the gap between two turns of the same run, so it waits too.
		deepStrictEqual(["waiting_children", "waiting_background", "running", "waiting_human", "done", "paused", undefined].map(waits),
			[true, true, true, false, false, false, false]);
		strictEqual(m.work.sessionWaiting({ isStreaming: false }), false);
		strictEqual(m.work.sessionWaiting({ isStreaming: false, lifecycle: null }), false);
	} },
	// Bug 475: only a person's wait with no open question or dialog and a live child or background wait counts as a run that goes on.
	{ name: "bug-475-a-human-wait-with-no-open-question-counts-as-waiting-only-while-a-child-or-background-wait-is-live", run: (m) => {
		const waits = (state: unknown, waitingOn: unknown, extra: Record<string, unknown> = {}) =>
			m.work.sessionWaiting({ isStreaming: false, lifecycle: { state, waitingOn }, ...extra });
		const live = [{ children: 2 }, { background: [{ activeCount: 1 }] }, { children: 0, background: [{ activeCount: 0 }, { activeCount: 3 }] }];
		const idle = [undefined, null, {}, { children: 0 }, { background: [] }, { background: [{ activeCount: 0 }] }, { background: ["x"] }, { children: "2" }];
		deepStrictEqual(live.map((on) => waits("waiting_human", on)), [true, true, true]);
		deepStrictEqual(idle.map((on) => waits("waiting_human", on)), idle.map(() => false));
		// Another lifecycle state never takes the human-wait branch, whatever it names as live.
		for (const state of ["done", "paused", undefined]) deepStrictEqual(live.map((on) => waits(state, on)), [false, false, false]);
		// An open question or dialog is a wait for the person, not for the run to go on.
		for (const extra of [{ pendingQuestions: [{}] }, { pendingDialogs: [{}] }]) strictEqual(waits("waiting_human", live[0], extra), false);
		strictEqual(waits("waiting_human", live[0], { pendingQuestions: [], pendingDialogs: [] }), true);
	} },
	{ name: "a-detached-work-question-whose-wait-closes-stays-pending-and-takes-a-resume-answer", run: (m) => within(m, (s) => {
		const first = s.ask("r1");
		deepStrictEqual([first.bindingState, s.service.info(first).allowedActions], ["live", ["answer"]]);
		s.resolved("r1");
		const closed = s.store.getDecision(first.id)!;
		deepStrictEqual([closed.status, closed.bindingState, closed.reason], ["pending", "closed", "async_wait_closed"]);
		deepStrictEqual(s.service.info(closed).allowedActions, ["resume", "recheck"]);
		resumedToWork(s, first.id);
	}) },
	{ name: "a-live-detached-question-refuses-a-resume-answer", run: (m) => within(m, (s) => {
		const first = s.ask("r1");
		throws(() => s.post(first.id, { mode: "resume", response: ANSWER }), { code: "invalid_decision_answer" });
		const after = s.store.getDecision(first.id)!;
		deepStrictEqual([after.submissionId, after.status, after.bindingState], [null, "pending", "live"]);
	}) },
	{ name: "a-closed-detached-question-reissued-with-other-questions-gets-a-new-decision", run: (m) => within(m, (s) => {
		const first = s.ask("r1");
		s.resolved("r1");
		const other = s.ask("r2", { questions: [{ id: "other", header: "Other", question: "Other?", options: [{ label: "A" }] }] });
		ok(other.id !== first.id);
		deepStrictEqual([s.store.getDecision(first.id)!.sourceRequestId, s.store.getDecision(first.id)!.reason], ["r1", "async_wait_closed"]);
	}) },
	{ name: "a-waiting-work-question-closed-by-the-engine-stays-recheck-only", run: (m) => within(m, (s) => {
		const first = s.ask("r1", { detached: false });
		s.resolved("r1");
		const closed = s.store.getDecision(first.id)!;
		deepStrictEqual([closed.status, closed.bindingState, closed.reason], ["needs_review", "closed", "engine_wait_closed"]);
		deepStrictEqual(s.service.info(closed).allowedActions, ["recheck"]);
		const before = s.store["listWorkCommands"](s.work.id).length;
		const refused = s.post(first.id, { mode: "resume", response: ANSWER });
		deepStrictEqual([refused.answerRoute, refused.status, refused.reason], [null, "needs_review", "binding_unknown"]);
		strictEqual(s.newCommands(before).length, 0);
	}) },
	{ name: "a-detached-question-that-times-out-expires-as-before", run: (m) => within(m, (s) => {
		const first = s.ask("r1");
		s.resolved("r1", "timed_out");
		const expired = s.store.getDecision(first.id)!;
		deepStrictEqual([expired.status, expired.bindingState, expired.reason], ["pending", "expired", "timeout"]);
	}) },
	{ name: "a-detached-question-answered-live-keeps-the-receipt-review", run: (m) => within(m, (s) => {
		const first = s.ask("r1");
		const answered = s.post(first.id, { mode: "answer", response: ANSWER });
		deepStrictEqual([answered.status, answered.answerRoute], ["submitted", "live_response"]);
		s.resolved("r1");
		const after = s.store.getDecision(first.id)!;
		deepStrictEqual([after.status, after.bindingState, after.reason], ["needs_review", "closed", "receipt_unknown"]);
	}, true) },
	{ name: "a-released-owner-leaves-a-detached-question-resumable-and-its-reissue-rebinds-it", run: (m) => within(m, (s) => {
		const first = s.ask("r1");
		const waiting = s.ask("w1", { detached: false, toolCallId: "call_w" });
		s.service.release(s.owner);
		const released = s.store.getDecision(first.id)!;
		deepStrictEqual([released.status, released.bindingState, released.reason], ["pending", "closed", "async_wait_closed"]);
		deepStrictEqual(s.service.info(released).allowedActions, ["resume", "recheck"]);
		deepStrictEqual([s.store.getDecision(waiting.id)!.bindingState, s.store.getDecision(waiting.id)!.reason], ["unknown", "owner_disconnected"]);
		const again = s.ask("r2");
		strictEqual(again.id, first.id);
		deepStrictEqual([again.sourceRequestId, again.bindingState, again.status], ["r2", "live", "pending"]);
	}) },
	{ name: "a-detached-question-missing-from-the-reopened-session-stays-resumable", run: (m) => within(m, (s) => {
		const first = s.ask("r1");
		const waiting = s.ask("w1", { detached: false, toolCallId: "call_w" });
		s.service.syncQuestions(s.owner, new Set());
		deepStrictEqual([s.store.getDecision(first.id)!.bindingState, s.store.getDecision(first.id)!.reason], ["closed", "async_wait_closed"]);
		deepStrictEqual([s.store.getDecision(waiting.id)!.bindingState, s.store.getDecision(waiting.id)!.reason], ["unknown", "request_missing"]);
	}) },
	{ name: "a-recheck-turn-that-ends-without-a-replacement-leaves-the-question-resumable", run: (m) => within(m, (s) => {
		const first = s.ask("r1", { detached: false });
		s.resolved("r1");
		const before = s.store["listWorkCommands"](s.work.id).length;
		const rechecking = s.post(first.id, { mode: "recheck" });
		strictEqual(rechecking.status, "submitted");
		const command = s.newCommands(before)[0]!;
		s.store.setWorkCommandDelivery(command.id, "accepted", { disposition: "guard" });
		s.service.settled(s.owner.scope, s.store.newestSeq());
		const incomplete = s.store.getDecision(first.id)!;
		deepStrictEqual([incomplete.status, incomplete.bindingState, incomplete.reason], ["needs_review", "closed", "recheck_incomplete"]);
		deepStrictEqual(s.service.info(incomplete).allowedActions, ["resume", "recheck"]);
		resumedToWork(s, first.id);
	}) },
	{ name: "a-permission-whose-recheck-ended-without-a-replacement-is-never-resumed", run: (m) => within(m, (s) => {
		const permission = s.service.observe(s.owner, {
			actionId: `${s.owner.scope}::p1`, sourceRequestId: "p1", method: "select", permission: true,
			payload: { title: "권한 요청: write", detail: "", options: ["Allow once", "Deny"] }, deadlineAt: null,
		})!;
		const closed = s.store.setDecisionBinding(permission.id, permission.revision, { state: "closed", reason: "engine_wait_closed" });
		const incomplete = s.store.transitionDecision(closed.id, closed.revision, { status: "needs_review", reason: "recheck_incomplete" });
		deepStrictEqual(s.service.info(incomplete).allowedActions, ["request_permission", "recheck"]);
		throws(() => s.post(permission.id, { mode: "resume", response: { value: "Allow once" } }), { code: "invalid_decision_answer" });
		const after = s.store.getDecision(permission.id)!;
		deepStrictEqual([after.submissionId, after.answer, after.status], [null, null, "needs_review"]);
	}) },
	{ name: "a-recheck-report-with-string-details-is-refused-and-an-object-replaces-the-question", run: (m) => within(m, (s) => {
		const first = s.ask("r1", { detached: false });
		s.resolved("r1");
		const before = s.store["listWorkCommands"](s.work.id).length;
		s.post(first.id, { mode: "recheck" });
		const command = s.newCommands(before)[0]!;
		const submissionId = (command.payload as Record<string, unknown>).submission_id;
		const details = { replaces_decision_id: first.id, submission_id: submissionId,
			replacement: { method: "select", required: true, payload: { title: "Current choice", options: ["Continue", "Change"] } } };
		const report = (sourceKey: string, value: unknown) => s.store.recordWorkUpdate(s.work.id, {
			sourceKey, kind: "question", commandSeq: command.seq, summary: "Current question", details: value,
		});
		throws(() => report("string", JSON.stringify(details)), { code: "invalid_replacement_details", ids: [s.work.id] });
		throws(() => report("empty", {}), { code: "invalid_replacement_details" });
		strictEqual(s.store["listWorkUpdates"](s.work.id).some((update) => update.sourceKey === "string" || update.sourceKey === "empty"), false);
		strictEqual(s.store.getDecision(first.id)!.status, "submitted");
		report("object", details);
		const old = s.store.getDecision(first.id)!;
		deepStrictEqual([old.status, old.reason], ["closed", "replaced"]);
		const replacement = s.store.getDecision(old.supersededBy!)!;
		deepStrictEqual([replacement.method, replacement.status], ["select", "pending"]);
	}) },
	{ name: "a-question-report-on-an-ordinary-command-keeps-its-string-details", run: (m) => within(m, (s) => {
		s.ask("r1");
		const start = s.store["listWorkCommands"](s.work.id)[0]!;
		const update = s.store.recordWorkUpdate(s.work.id, { sourceKey: "plain", kind: "question", commandSeq: start.seq, summary: "Asked", details: "see the inbox" });
		strictEqual(update.details, "see the inbox");
	}) },
	{ name: "bug-419-a-pass-closes-only-the-unanswered-guard-card-of-its-call-and-title", run: (m) => within(m, (s) => {
		const title = "Git security check: commit refused";
		const card = (requestId: string, over: { toolCallId?: string; title?: string; permission?: boolean; sessionPath?: string } = {}) => s.store.createDecision({
			ownerConv: "main", scope: s.owner.scope, workId: s.work.id, sourceSessionPath: over.sessionPath ?? s.work.sessionPath, sourceRequestId: requestId,
			sourceCommandSeq: s.work.latestCommandSeq, legacyActionId: null, method: "select", permission: over.permission ?? false, required: true,
			payload: { title: over.title ?? title, options: ["Fix and try again", "Proceed this time"], toolCallId: over.toolCallId ?? "call_a" },
			bindingState: "live", deadlineAt: null,
		});
		const target = card("g1");
		// Bug 591: a card whose dialog timed out closes as expired at once; an unanswered card left by its session (park,
		// restart) is the one a later pass of the same call and title closes.
		const expired = s.store.setDecisionBinding(target.id, target.revision, { state: "unknown", reason: "owner_disconnected" });
		const others = [card("g2", { toolCallId: "call_b" }), card("g3", { title: "Init-deep" }), card("g4", { permission: true }),
			card("g5", { sessionPath: join(dirname(s.work.sessionPath), "other.jsonl") })];
		const open = card("g6");
		const answered = s.store.submitDecision(open.id, { expectedRevision: open.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { value: "Fix and try again" }, liveBinding: { sourceSessionPath: s.work.sessionPath, sourceRequestId: "g6" } });
		strictEqual(answered.status, "submitted");
		deepStrictEqual(m.decisions.guardClearedCards({ cards: [{ toolCallId: "call_a", title }, { toolCallId: 1, title }, "call_a"] }), [{ toolCallId: "call_a", title }]);
		deepStrictEqual([m.decisions.guardClearedCards(null), m.decisions.guardClearedCards({ cards: "call_a" })], [[], []]);
		s.service.refresh();
		const closed = s.service.guardCardsCleared(s.owner, { cards: [{ toolCallId: "call_a", title }] });
		deepStrictEqual(closed.map((d) => d.id), [expired.id]);
		deepStrictEqual(statusOf(s, expired.id), ["closed", "git_guard_cleared"]);
		for (const other of others) ok(unresolvedStatus(s.store.getDecision(other.id)!.status), other.sourceRequestId);
		strictEqual(s.store.getDecision(answered.id)!.status, "submitted");
		const resolved = s.store.recentEvents("main", 50).filter((event) => event.type === "action.resolved" &&
			(event.data as { decisionId?: string }).decisionId === expired.id);
		strictEqual(resolved.length, 1);
		ok(Object.values(m.decisions.GIT_GUARD_CLEARED).includes((resolved[0]!.data as { answer: { reason: string } }).answer.reason));
		deepStrictEqual(s.service.guardCardsCleared(s.owner, { cards: [{ toolCallId: "call_a", title }] }), []);
		ok(m.work.workUiEvent({ type: "extension_event", name: "zgw.git_guard_cleared" } as never));
	}) },
	// Bug 591: a guard card whose dialog timed out closes as expired, and its chat card names that reason, not the pass of bug 419.
	{ name: "bug-591-a-guard-card-whose-dialog-timed-out-says-it-expired-in-the-chat", run: (m) => within(m, (s) => {
		const card = s.store.createDecision({
			ownerConv: "main", scope: s.owner.scope, workId: s.work.id, sourceSessionPath: s.work.sessionPath, sourceRequestId: "g1",
			sourceCommandSeq: s.work.latestCommandSeq, legacyActionId: null, method: "select", permission: false, required: true,
			payload: { title: "Git security check: commit refused", options: ["Fix and try again", "Proceed this time"], toolCallId: "call_a" },
			bindingState: "live", deadlineAt: null,
		});
		s.service.refresh();
		s.service.dialogEnded(s.owner, "g1", "timeout");
		s.service.refresh();
		deepStrictEqual(statusOf(s, card.id), ["closed", "git_guard_expired"]);
		const resolved = s.store.recentEvents("main", 50).filter((event) => event.type === "action.resolved" &&
			(event.data as { decisionId?: string }).decisionId === card.id);
		strictEqual(resolved.length, 1);
		const answer = (resolved[0]!.data as { answer: { kind: string; reason: string } }).answer;
		deepStrictEqual([answer.kind, Object.values(m.decisions.GIT_GUARD_EXPIRED).includes(answer.reason)], ["cancel", true]);
	}) },
	// Bug 509: a stopped service (gateway shutdown or generation drain) closes no card; the next service sees it unchanged.
	{ name: "bug-509-a-stopped-service-closes-no-guard-card", run: (m) => within(m, (s) => {
		const title = "Git security check: commit refused";
		const card = s.store.createDecision({
			ownerConv: "main", scope: s.owner.scope, workId: s.work.id, sourceSessionPath: s.work.sessionPath, sourceRequestId: "g1",
			sourceCommandSeq: s.work.latestCommandSeq, legacyActionId: null, method: "select", permission: false, required: true,
			payload: { title, options: ["Fix and try again", "Proceed this time"], toolCallId: "call_a" }, bindingState: "live", deadlineAt: null,
		});
		s.service.stop();
		deepStrictEqual(s.service.guardCardsCleared(s.owner, { cards: [{ toolCallId: "call_a", title }] }), []);
		const after = s.store.getDecision(card.id)!;
		deepStrictEqual([after.status, after.reason, after.revision], [card.status, card.reason, card.revision]);
	}) },
	{ name: "a-decision-stored-before-the-mark-is-not-changed-by-observing-it-again", run: (m) => within(m, (s) => {
		const old = s.ask("r1", { detached: false });
		const again = s.ask("r1");
		deepStrictEqual([again.id, again.revision, again.status], [old.id, old.revision, "pending"]);
		ok(!Object.hasOwn(again.payload as object, "waitForAnswer"));
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/decisions.ts", anchor: "function detachedQuestion(" },
	{ file: "src/decisions.ts", anchor: "if (decision && record(decision.payload) && !Object.hasOwn(decision.payload, \"waitForAnswer\"))", lines: 1 },
	{ file: "src/decisions.ts", anchor: "decision.reason === \"async_wait_closed\") &&", lines: 1 },
	{ file: "src/decisions.ts", anchor: "const detached = !received && event.outcome", lines: 5 },
	{ file: "src/decisions.ts", anchor: "} else if (event.outcome !== \"timed_out\" && !detached) {", lines: 1 },
	{ file: "src/decisions.ts", anchor: "? { state: \"closed\", reason: \"async_wait_closed\" } : { state: \"unknown\", reason: \"request_missing\" }", lines: 1 },
	{ file: "src/decisions.ts", anchor: "? { state: \"closed\", reason: \"async_wait_closed\" } : { state: \"unknown\", reason: \"owner_disconnected\" }", lines: 1 },
	{ file: "src/decisions.ts", anchor: "(decision.bindingState === \"closed\" && RESUMABLE_CLOSED.has(decision.reason", lines: 1 },
	{ file: "src/store.ts", anchor: "if (d.bindingState === \"expired\" || (d.bindingState === \"closed\" && RESUMABLE_CLOSED.has(d.reason", lines: 1 },
	{ file: "src/store.ts", anchor: "if (cancelled || d.permission || d.bindingState === \"live\") throw", lines: 1 },
	{ file: "src/store.ts", anchor: "const replacing = object(report.details) && typeof report.details.replaces_decision_id", lines: 9 },
	{ file: "src/store.ts", anchor: "const unneeded = details.no_longer_needed !== undefined;", lines: 25 },
	// Bug 845: the status after a closed card, the recheck's instructions, and what the chat card and the web card say.
	{ file: "src/store.ts", anchor: "// Bug 845: the cards that changed above can have ended the wait for input", lines: 9 },
	{ file: "src/decisions.ts", anchor: "export const NO_LONGER_NEEDED: Text =", lines: 1 },
	{ file: "src/store.ts", anchor: "(gitGuardCard(decision) ? \"\" : ` If the answer is no longer needed", lines: 1 },
	{ file: "src/decisions.ts", anchor: "private whyUnneeded(decision: Decision): string {" },
	{ file: "src/decisions.ts", anchor: "decision.reason === \"no_longer_needed\" ? say(", lines: 1 },
	{ file: "web/app.js", anchor: "decision.reason === \"no_longer_needed\") return t(", lines: 1 },
	{ file: "src/store.ts", anchor: "function consumableDialog(" },
	{ file: "src/work.ts", anchor: "export function workUiEvent(" },
	// Bug 426: the engine's dialog receipt; bug 343: the session lifecycle wait.
	{ file: "src/decisions.ts", anchor: "dialogAnswersReceived(owner: DecisionOwner" },
	{ file: "src/work.ts", anchor: "export function dialogReceipts(" },
	{ file: "src/work.ts", anchor: "export function sessionWaiting(" },
	{ file: "src/store.ts", anchor: "requiredWorkDecisionIds(workId: string)" },
	// Bug 419: the git guard's pass closes its unanswered cards.
	{ file: "src/decisions.ts", anchor: "\tguardCardsCleared(owner: DecisionOwner" },
	{ file: "src/decisions.ts", anchor: "export function guardClearedCards(" },
	{ file: "src/decisions.ts", anchor: "? { kind: \"cancel\", reason: decision.reason === \"git_guard_cleared\"", lines: 1 },
];

/** What the shared operators do not reach: the status judged from the work row read before the cards changed. */
export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "reread-removal", pattern: /work = this\.getWork\(workId\)!;/g, replace: () => "" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	decisions: await import(join(src, "decisions.ts")) as Modules["decisions"],
	store: await import(join(src, "store.ts")) as Modules["store"],
	work: await import(join(src, "work.ts")) as Modules["work"],
	app: readFileSync(join(root, "web/app.js"), "utf8"),
});
