import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Decisions from "../../src/decisions.ts";
import type { DecisionInfo } from "../../src/protocol.ts";
import type * as GitGuard from "../../src/security/git-guard.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 591: a git guard card belongs to the git tool call that waits on it, not to the
// conversation. A later main or user instruction does not make it recheck-only; a card whose tool call ended without an
// answer closes as expired; a recheck is settled by the gateway (the tool call still waits: answerable again; it ended:
// closed), never sent to the session that cannot replace the card; and no path but the live answer to the waiting tool
// call carries a choice. A replacement report the gateway refuses shows on the card. The other Mac's timeline (bug 591
// steps 1-6) is the first guard. They take the modules as a parameter so the mutation run can execute them against a
// mutated copy of src/.

export interface Modules {
	readonly Store: typeof StoreModule.Store;
	readonly DecisionService: typeof Decisions.DecisionService;
	readonly GIT_GUARD_EXPIRED: typeof Decisions.GIT_GUARD_EXPIRED;
	readonly PERMISSION_WITHDRAWN: typeof Decisions.PERMISSION_WITHDRAWN;
	readonly withGuardAllow: typeof GitGuard.withGuardAllow;
	readonly takeGuardAllow: typeof GitGuard.takeGuardAllow;
}

const MAIN_PATH = "/sessions/main.jsonl";
const WORK_PATH = "/sessions/work.jsonl";
const OPTIONS = ["Fix and try again", "Proceed this time"];

function setup(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-git-guard-recheck-"));
	const store = new m.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN_PATH);
	const { work, command: start } = store.createWork({
		ownerConv: "main", title: "guarded work", goal: "commit", cwd: dir, sessionPath: WORK_PATH,
		requestKey: JSON.stringify([MAIN_PATH, crypto.randomUUID()]), sourceSessionPath: MAIN_PATH, payload: { instructions: "commit it" },
	});
	store.setWorkCommandDelivery(start.id, "accepted");
	/** The dialogs the engine still waits on (the hub's pending dialog of the current owner session). */
	const waiting = new Set<string>();
	const sent: string[] = [];
	/** What the service told the web and the app. */
	const told: DecisionInfo[] = [];
	const service = new m.DecisionService(store, {
		liveBinding: (decision) => waiting.has(decision.sourceRequestId) && decision.sourceSessionPath !== null
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: (decision) => { sent.push(decision.id); return true; },
		dispatchWork: async () => {},
		dispatchMain: async () => {},
		reconcile: async () => {},
	}, ({ decision }) => { told.push(decision); });
	const workOwner = { conv: "main", scope: `work:${work.id}`, sessionPath: WORK_PATH };
	const mainOwner = { conv: "main", scope: "conv:main", sessionPath: MAIN_PATH };
	/** A git guard card as the hub stores it: the guard's mark (gitGuard) and its tool call, 10-minute deadline. */
	const guardCard = (owner = workOwner, payload: Record<string, unknown> = { gitGuard: true, toolCallId: `call-${crypto.randomUUID()}` }, permission = false) => {
		const requestId = crypto.randomUUID();
		waiting.add(requestId);
		const decision = service.observe(owner, {
			actionId: `${owner.scope}::${requestId}`, sourceRequestId: requestId, method: "select", permission, required: true,
			payload: { title: "Git security check: commit refused", detail: "", options: OPTIONS, ...payload }, deadlineAt: Date.now() + 600_000,
		});
		if (!decision) throw new Error("decision_missing");
		return decision;
	};
	/** The gateway's dialog timeout: the tool call gets "not approved" and the engine's dialog ends. */
	const timeout = (id: string, owner = workOwner) => {
		const decision = store.getDecision(id)!;
		waiting.delete(decision.sourceRequestId);
		service.dialogEnded(owner, decision.sourceRequestId, "timeout");
	};
	/** The owner session went away (park, restart): the dialog may or may not come back. */
	const release = (owner = workOwner, moved?: boolean) => service.release(owner, moved);
	const instruct = (text: string) => {
		const added = store.addWorkCommand(work.id, { kind: "instruct", requestKey: JSON.stringify([MAIN_PATH, crypto.randomUUID()]), sourceSessionPath: MAIN_PATH, payload: { instructions: text } });
		store.setWorkCommandDelivery(added.id, "accepted");
		service.refresh();
		return added;
	};
	const chat = (text: string) => {
		store.appendEvent("main", "message.user", { text });
		service.refresh();
	};
	const state = (id: string) => {
		const info = service.get(id);
		return { status: info.status, reason: info.reason, allowedActions: info.allowedActions };
	};
	const workCommands = () => store["listWorkCommands"](work.id).length;
	const recheck = (id: string) => service.answer(id, { expectedRevision: service.get(id).revision, submissionId: crypto.randomUUID(), mode: "recheck" });
	/** Refreshes as if `ms` had passed: a recheck's 30 s receipt time is over without a wait. */
	const later = (ms: number) => {
		const now = Date.now;
		Date.now = () => now() + ms;
		try { service.refresh(); } finally { Date.now = now; }
	};
	const rejected = () => store.eventsOf("main", ["decision.replacement_rejected"], 0).map((event) => event.data);
	const close = () => { service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, service, work, start, workOwner, mainOwner, waiting, sent, told, guardCard, timeout, release, instruct, chat, state, workCommands, recheck, later, rejected, close };
}

function withSetup(m: Modules, body: (t: ReturnType<typeof setup>) => void): void {
	const t = setup(m);
	try { body(t); } finally { t.close(); }
}

function code(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Bug 849: the user rechecks a card, the work receives the command, and `report` sends a result the gateway refuses. */
function rechecks(t: ReturnType<typeof setup>, id: string) {
	strictEqual(t.recheck(id).status, "submitted");
	const command = t.store["listWorkCommands"](t.work.id).at(-1)!;
	t.store.setWorkCommandDelivery(command.id, "accepted");
	const details = { replaces_decision_id: id, submission_id: (command.payload as { submission_id: string }).submission_id, replacement: { method: "unknown", payload: {} } };
	const report = (sourceKey: string, refusal = "invalid_decision") => throws(() => t.store.recordWorkUpdate(t.work.id, { sourceKey, kind: "question", commandSeq: command.seq, summary: "asked again", details }),
		(error: unknown) => code(error) === refusal, sourceKey);
	return { report };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the other Mac's timeline: a work's guard card that timed out closes as expired, and a later main instruction, recheck or report finds no dead end",
		run: (m) => withSetup(m, (t) => {
			// 1. The guard refuses the commit and shows its card. 2. Nobody answers: the dialog times out.
			const card = t.guardCard();
			t.timeout(card.id);
			deepStrictEqual(t.state(card.id), { status: "closed", reason: "git_guard_expired", allowedActions: [] }, "an expired guard card closes");
			const resolved = t.store.recentEvents("main").filter((event) => event.type === "action.resolved" &&
				(event.data as { decisionId?: string }).decisionId === card.id).at(-1);
			deepStrictEqual((resolved?.data as { answer?: unknown } | undefined)?.answer,
				{ kind: "cancel", reason: m.GIT_GUARD_EXPIRED.en, supersededBy: null }, "the chat card says why it closed");
			// 3. Main sends a new instruction. The card stays closed; nothing waits on the work.
			const before = t.workCommands();
			t.instruct("Continue with the next step");
			strictEqual(t.store.getDecision(card.id)!.status, "closed");
			// 4. A recheck of the closed card is a conflict, not a command to the work.
			throws(() => t.recheck(card.id), (error: unknown) => code(error) === "decision_conflict");
			strictEqual(t.workCommands(), before + 1, "only the instruction itself reached the work");
			// 5. The work re-runs the commit and the guard refuses it again: a new card, answerable at once.
			const next = t.guardCard();
			deepStrictEqual(t.state(next.id), { status: "pending", reason: null, allowedActions: ["answer"] });
			// 6. The completed work is not held by the closed card.
			t.store.recordWorkUpdate(t.work.id, { sourceKey: crypto.randomUUID(), kind: "progress", commandSeq: t.store.getWork(t.work.id)!.latestCommandSeq, summary: "rechecked", details: {} });
			ok(!t.store.requiredWorkDecisionIds(t.work.id).includes(card.id));
		}),
	},
	{
		name: "a later main instruction leaves a work's waiting guard card answerable, and the answer goes live to the waiting tool call",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard();
			t.instruct("Change the plan");
			deepStrictEqual(t.state(card.id), { status: "pending", reason: null, allowedActions: ["answer"] });
			strictEqual(t.store.decisionContextReason(t.store.getDecision(card.id)!), null);
			const answered = t.service.answer(card.id, { expectedRevision: t.service.get(card.id).revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Fix and try again" } });
			deepStrictEqual([answered.status, answered.answerRoute], ["submitted", "live_response"]);
			deepStrictEqual(t.sent, [card.id]);
		}),
	},
	{
		name: "an ordinary select card without the guard mark still becomes recheck-only after a main instruction or a main chat message",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard(t.workOwner, {});
			t.instruct("Change the plan");
			deepStrictEqual(t.state(card.id), { status: "needs_review", reason: "context_changed", allowedActions: ["recheck"] });
			const mainCard = t.guardCard(t.mainOwner, {});
			t.chat("Change the plan");
			deepStrictEqual(t.state(mainCard.id), { status: "needs_review", reason: "context_changed", allowedActions: ["recheck"] });
		}),
	},
	{
		name: "a guard card from before the mark (a work card with the guard's tool call id) is a guard card too",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard(t.workOwner, { toolCallId: "call-old" });
			t.instruct("Change the plan");
			deepStrictEqual(t.state(card.id), { status: "pending", reason: null, allowedActions: ["answer"] });
			t.timeout(card.id);
			strictEqual(t.store.getDecision(card.id)!.reason, "git_guard_expired");
		}),
	},
	{
		name: "the gateway settles a guard card's recheck: a waiting tool call makes it answerable again, an ended one closes it, and the work gets no command",
		run: (m) => withSetup(m, (t) => {
			const waiting = t.guardCard();
			const ended = t.guardCard();
			t.release();
			deepStrictEqual(t.state(waiting.id), { status: "needs_review", reason: "owner_disconnected", allowedActions: ["recheck"] });
			t.waiting.delete(t.store.getDecision(ended.id)!.sourceRequestId);
			const before = t.workCommands();
			const reopened = t.recheck(waiting.id);
			deepStrictEqual([reopened.status, reopened.bindingState, reopened.allowedActions], ["pending", "live", ["answer"]]);
			const closed = t.recheck(ended.id);
			deepStrictEqual([closed.status, closed.reason, closed.allowedActions], ["closed", "git_guard_expired", []]);
			strictEqual(t.workCommands(), before, "a guard card's recheck sends nothing to the work");
			for (const id of [waiting.id, ended.id]) {
				const decision = t.store.getDecision(id)!;
				deepStrictEqual([decision.submissionId, decision.answer], [null, null], "a recheck carries no choice");
			}
		}),
	},
	// Bug 601 (exhaustive run): a recheck of a guard card that is still answerable settles it in the gateway too: no command, no choice.
	{
		name: "a recheck of a guard card that is still pending keeps it answerable and sends the work nothing",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard();
			const before = t.workCommands();
			const again = t.recheck(card.id);
			deepStrictEqual([again.status, again.bindingState, again.allowedActions], ["pending", "live", ["answer"]]);
			strictEqual(t.workCommands(), before, "no recheck command reaches the work");
			deepStrictEqual([t.store.getDecision(card.id)!.submissionId, t.sent], [null, []]);
		}),
	},
	// Bug 601 (exhaustive run): an ordinary card that already waits for review for another reason takes the newer context reason.
	{
		name: "an ordinary card under review for a lost owner takes the context reason a later instruction gives it",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard(t.workOwner, {});
			t.release();
			deepStrictEqual(t.state(card.id), { status: "needs_review", reason: "owner_disconnected", allowedActions: ["recheck"] });
			t.instruct("Change the plan");
			deepStrictEqual(t.state(card.id), { status: "needs_review", reason: "context_changed", allowedActions: ["recheck"] });
		}),
	},
	// Bug 601 (exhaustive run): the lines bug 591 extended still keep the questions they kept before (bugs 93, 43 and 236).
	{
		name: "a main question and a work's blocked question stay answerable after a chat message or a later instruction",
		run: (m) => withSetup(m, (t) => {
			const ask = (owner: typeof t.workOwner) => {
				const requestId = crypto.randomUUID();
				t.waiting.add(requestId);
				const decision = t.service.observe(owner, { actionId: `${owner.scope}::${requestId}`, sourceRequestId: requestId, method: "question", permission: false,
					required: true, payload: { title: "Which branch?", detail: "" }, deadlineAt: null });
				if (!decision) throw new Error("decision_missing");
				return decision;
			};
			const mainQuestion = ask(t.mainOwner);
			t.chat("Use dev");
			strictEqual(t.store.decisionContextReason(t.store.getDecision(mainQuestion.id)!), null, "a main question waits for main, not for the chat line");
			const workQuestion = ask(t.workOwner);
			t.instruct("Use dev");
			strictEqual(t.store.decisionContextReason(t.store.getDecision(workQuestion.id)!), null, "a work's blocked question is not stale after an instruction");
		}),
	},
	{
		name: "main's guard card (marked, no tool call: the engine's own git) stays answerable after a chat message and closes when its dialog times out",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard(t.mainOwner, { gitGuard: true });
			t.chat("What is the status?");
			deepStrictEqual(t.state(card.id), { status: "pending", reason: null, allowedActions: ["answer"] });
			t.timeout(card.id, t.mainOwner);
			deepStrictEqual(t.state(card.id), { status: "closed", reason: "git_guard_expired", allowedActions: [] });
		}),
	},
	{
		name: "no path but the live answer carries a choice on a guard card: no resume, no answer without the waiting tool call, and a recheck never answers",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard();
			t.release();
			t.waiting.delete(t.store.getDecision(card.id)!.sourceRequestId);
			const before = t.workCommands();
			for (const mode of ["resume", "answer"] as const) {
				throws(() => t.service.answer(card.id, { expectedRevision: t.service.get(card.id).revision, submissionId: crypto.randomUUID(), mode, response: { value: "Proceed this time" } }),
					(error: unknown) => code(error) === "invalid_decision_answer", mode);
			}
			const decision = t.store.getDecision(card.id)!;
			deepStrictEqual([decision.status, decision.submissionId, decision.answer], ["needs_review", null, null]);
			strictEqual(t.workCommands(), before, "no choice reaches the work as a command");
			deepStrictEqual(t.sent, []);
		}),
	},
	{
		name: "a replacement report the gateway refuses shows on the rechecked card instead of leaving it waiting",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard(t.workOwner, {});
			const older = t.guardCard(t.workOwner, {});
			const plan = t.instruct("Change the plan");
			const claim = t.recheck(card.id);
			strictEqual(claim.status, "submitted");
			const control = t.store["listWorkCommands"](t.work.id).at(-1)!;
			const details = { replaces_decision_id: card.id, submission_id: (control.payload as { submission_id: string }).submission_id, replacement_decision_id: older.id };
			// Bug 601 (exhaustive run): a refused report on another command is not this card's recheck result; the card keeps waiting.
			throws(() => t.store.recordWorkUpdate(t.work.id, { sourceKey: JSON.stringify([WORK_PATH, "report-other"]), kind: "question", commandSeq: plan.seq, summary: "replaced", details }));
			strictEqual(t.store.getDecision(card.id)!.status, "submitted", "a report on another command leaves the rechecked card waiting");
			// The work names a card asked before the recheck command: the gateway refuses it, and the work gets the error.
			throws(() => t.store.recordWorkUpdate(t.work.id, { sourceKey: JSON.stringify([WORK_PATH, "report"]), kind: "question", commandSeq: control.seq, summary: "replaced", details }),
				(error: unknown) => code(error) === "invalid_decision");
			t.service.settled(`work:${t.work.id}`, t.store.newestSeq());
			deepStrictEqual(t.state(card.id), { status: "needs_review", reason: "replacement_rejected", allowedActions: ["recheck"] });
			strictEqual(t.store.getDecision(older.id)!.supersededBy, null, "the named card is not touched");
			// A second refused report on the same command finds the card no longer waiting: it is recorded once.
			throws(() => t.store.recordWorkUpdate(t.work.id, { sourceKey: JSON.stringify([WORK_PATH, "report-2"]), kind: "question", commandSeq: control.seq, summary: "replaced", details }),
				(error: unknown) => code(error) === "invalid_decision");
			const rejected = t.store.recentEvents("main").filter((event) => event.type === "decision.replacement_rejected").map((event) => event.data);
			deepStrictEqual(rejected, [{ scope: `work:${t.work.id}`, reportId: JSON.stringify([WORK_PATH, "report"]), oldId: card.id, code: "invalid_decision" }]);
		}),
	},
	// Bug 849: the card is "submitted" for 30 s only, and a work's answer to a recheck often takes longer.
	{
		name: "849 a refusal shows on the rechecked card before 30 seconds, after them, and after them with a new instruction, and a new recheck clears it",
		run: (m) => {
			for (const [late, instructed, before] of [[false, false, "recheck_requested"], [true, false, "recheck_incomplete"], [true, true, "context_changed"]] as const) withSetup(m, (t) => {
				const card = t.guardCard(t.workOwner, {});
				t.store.setDecisionBinding(card.id, card.revision, { state: "closed", reason: "async_wait_closed" });
				if (instructed) t.instruct("Change the plan");
				const { report } = rechecks(t, card.id);
				if (late) { t.later(31_000); t.later(31_000); }
				strictEqual(t.state(card.id).reason, before);
				report("first");
				t.later(62_000);
				// The question stands as asked, so its answer still goes to the work, unless a new instruction changed its context.
				deepStrictEqual(t.state(card.id), { status: "needs_review", reason: "replacement_rejected", allowedActions: instructed ? ["recheck"] : ["resume", "recheck"] });
				report("second");
				deepStrictEqual(t.rejected(), [{ scope: `work:${t.work.id}`, reportId: "first", oldId: card.id, code: "invalid_decision" }]);
				if (late && !instructed) {
					const answered = t.service.answer(card.id, { expectedRevision: t.service.get(card.id).revision, submissionId: crypto.randomUUID(), mode: "resume", response: { value: OPTIONS[0] } });
					deepStrictEqual([answered.status, answered.answerRoute], ["submitted", "follow_up_command"]);
				} else {
					rechecks(t, card.id);
					deepStrictEqual([t.state(card.id).status, t.state(card.id).reason], ["submitted", "recheck_requested"]);
				}
			});
		},
	},
	{
		name: "849 a late refusal of an older recheck leaves the newer one alone, and one for a card that is answerable again or ended records nothing",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard(t.workOwner, {});
			const older = rechecks(t, card.id);
			t.later(31_000);
			const newer = rechecks(t, card.id);
			older.report("older", "decision_conflict");
			strictEqual(t.state(card.id).reason, "recheck_requested");
			t.later(31_000);
			older.report("older again", "decision_conflict");
			strictEqual(t.state(card.id).reason, "recheck_incomplete");
			// The engine asks again under the same request, so the card is answerable again.
			t.store.setDecisionBinding(card.id, t.store.getDecision(card.id)!.revision, { state: "unknown", reason: "owner_disconnected" });
			t.store.setDecisionBinding(card.id, t.store.getDecision(card.id)!.revision, { state: "live", reason: "reopened" });
			newer.report("answerable");
			deepStrictEqual([t.state(card.id).status, t.state(card.id).reason], ["pending", null]);
			t.store.transitionDecision(card.id, t.store.getDecision(card.id)!.revision, { status: "closed", reason: "test" });
			newer.report("ended", "decision_conflict");
			deepStrictEqual([t.state(card.id).reason, t.rejected()], ["test", []]);
		}),
	},
	{
		name: "849 a git guard card whose recheck result was refused takes no resumed answer",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard();
			const closed = t.store.setDecisionBinding(card.id, card.revision, { state: "closed", reason: "engine_wait_closed" });
			t.store.transitionDecision(card.id, closed.revision, { status: "needs_review", reason: "replacement_rejected" });
			throws(() => t.service.answer(card.id, { expectedRevision: t.service.get(card.id).revision, submissionId: crypto.randomUUID(), mode: "resume", response: { value: "Proceed this time" } }),
				(error: unknown) => code(error) === "invalid_decision_answer");
			deepStrictEqual([t.store.getDecision(card.id)!.submissionId, t.sent], [null, []]);
		}),
	},
	{
		name: "the guard's title line marks every guard card, with or without allow, and an old gateway's parse still removes it",
		run: (m) => {
			const allow = { option: "Allow and proceed", values: [{ value: "abc", rule: "email" }] };
			deepStrictEqual(m.takeGuardAllow(m.withGuardAllow("head\nbody", null)), { title: "head\nbody", allow: null, guard: true });
			deepStrictEqual(m.takeGuardAllow(m.withGuardAllow("head\nbody", allow)), { title: "head\nbody", allow, guard: true });
			deepStrictEqual(m.takeGuardAllow("head\nbody"), { title: "head\nbody", allow: null, guard: false });
			ok(m.withGuardAllow("head", null).startsWith("head\n"), "the mark is its own last line");
			// A malformed allow never becomes an allow, and the line still marks the card as the guard's.
			const line = (value: unknown) => `head\nzgw-git-guard-allow:${Buffer.from(JSON.stringify(value)).toString("base64url")}`;
			for (const bad of [null, [], { option: "", values: allow.values }, { option: "x", values: [] }, { option: "x", values: "abc" },
				{ option: "x", values: [{ value: " ", rule: "email" }] }, { option: "x", values: [{ value: "a\nb", rule: "email" }] },
				{ option: "x", values: [{ value: "v", rule: "Email Rule" }] }, { option: "x", values: [{ value: "x".repeat(201), rule: "email" }] },
				{ option: "x", values: [{ value: 7, rule: "email" }] },
				// Bug 601: a null value entry is refused like any other malformed entry, not thrown on.
				{ option: "x", values: [null] }, { option: "x", values: [{ value: "v", rule: "email" }, null] }, { option: "x", values: Array.from({ length: 21 }, (_, i) => ({ value: `v${i}`, rule: "email" })) }]) {
				deepStrictEqual(m.takeGuardAllow(line(bad)), { title: "head", allow: null, guard: true }, JSON.stringify(bad));
			}
			deepStrictEqual(m.takeGuardAllow("head\nzgw-git-guard-allow:%%%"), { title: "head", allow: null, guard: true });
			const edge = { option: "x", values: Array.from({ length: 20 }, (_, i) => ({ value: `${"v".repeat(199)}${i % 10}`, rule: "email" })) };
			deepStrictEqual(m.takeGuardAllow(line(edge)), { title: "head", allow: edge, guard: true }, "20 values of 200 characters are still an allow");
		},
	},
	// Bug 704: an update moves a session whose tool call still waits for its permission; the new engine makes the call again.
	{ name: "704 the unanswered permission cards of a session that moved to another engine close, and nothing else does", run: (m) => withSetup(m, (t) => {
		const permission = t.guardCard(t.workOwner, {}, true), guard = t.guardCard(), choice = t.guardCard(t.workOwner, {});
		const answered = t.guardCard(t.workOwner, {}, true), mains = t.guardCard(t.mainOwner, {}, true);
		t.service.answer(answered.id, { expectedRevision: t.service.get(answered.id).revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: OPTIONS[0] } });
		deepStrictEqual(t.release(t.workOwner, true).map((card) => card.id).sort(), [permission.id, guard.id].sort());
		for (const card of [permission, guard]) {
			deepStrictEqual(t.state(card.id), { status: "closed", reason: "engine_wait_closed", allowedActions: [] });
			const shown = t.store.recentEvents("main").filter((event) => event.type === "action.resolved" && (event.data as { decisionId?: string }).decisionId === card.id);
			deepStrictEqual(shown.map((event) => (event.data as { answer?: unknown }).answer), [{ kind: "cancel", reason: m.PERMISSION_WITHDRAWN.en, supersededBy: null }]);
			throws(() => t.service.answer(card.id, { expectedRevision: t.service.get(card.id).revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: OPTIONS[0] } }), /decision_conflict/);
		}
		deepStrictEqual([t.state(choice.id).allowedActions, t.store.getDecision(choice.id)!.bindingState], [["recheck"], "unknown"]);
		deepStrictEqual([t.state(answered.id).status, t.state(answered.id).allowedActions], ["needs_review", ["recheck"]], "nobody knows whether an answer that was given arrived");
		deepStrictEqual([t.store.getDecision(mains.id)!.bindingState, t.state(mains.id).allowedActions], ["live", ["answer"]]);
		deepStrictEqual(t.release(t.workOwner, true), [], "only once");
	}) },
	// A forced rotation expires the open cards of the old session and then releases that session (bug 72).
	{ name: "a card that a rotation expired keeps that state and reason when its session is released next", run: (m) => withSetup(m, (t) => {
		const card = t.guardCard(t.workOwner, {});
		t.service.rotated(t.workOwner);
		const expired = t.store.getDecision(card.id)!;
		deepStrictEqual([expired.bindingState, expired.reason], ["expired", "session_rotated"]);
		deepStrictEqual(t.release(), []);
		deepStrictEqual(t.store.getDecision(card.id), expired);
	}) },
	{ name: "a released question that no tool call waits on stays open for a later answer, and the change is told at once", run: (m) => withSetup(m, (t) => {
		const requestId = crypto.randomUUID();
		const question = t.service.observe(t.workOwner, {
			actionId: `${t.workOwner.scope}::${requestId}`, sourceRequestId: requestId, method: "question", permission: false, required: false,
			payload: { title: "DB", detail: "", options: [], questions: [{ id: "q1", header: "DB", question: "Which one?", options: [{ label: "a" }, { label: "b" }], multiSelect: false }], waitForAnswer: false },
			deadlineAt: Date.now() + 600_000,
		})!;
		t.told.length = 0;
		deepStrictEqual(t.release(), []);
		deepStrictEqual(t.told.map((card) => [card.id, card.status, card.bindingState, card.reason]), [[question.id, "pending", "closed", "async_wait_closed"]]);
	}) },
	{ name: "a stopped service releases nothing", run: (m) => withSetup(m, (t) => {
		const card = t.store.getDecision(t.guardCard().id);
		t.service.stop();
		deepStrictEqual(t.release(), []);
		deepStrictEqual(t.store.getDecision(card!.id), card);
	}) },
	{ name: "675 a recheck that closes the work's last guard card ends the work's wait for input", run: (m) => withSetup(m, (t) => {
		const card = t.guardCard();
		t.store.observeWork(t.work.id, "waiting_input", "required_decisions_pending");
		t.release();
		t.waiting.delete(card.sourceRequestId);
		strictEqual(t.recheck(card.id).status, "closed");
		const work = t.store.getWork(t.work.id)!;
		deepStrictEqual([work.status, work.statusReason], ["running", "decision_closed"]);
	}) },
	{ name: "704 a session that only lost its connection keeps its permission cards", run: (m) => withSetup(m, (t) => {
		const permission = t.guardCard(t.workOwner, {}, true), guard = t.guardCard();
		deepStrictEqual(t.release(), []);
		for (const card of [permission, guard]) deepStrictEqual([t.state(card.id).allowedActions, t.store.getDecision(card.id)!.bindingState], [["recheck"], "unknown"]);
	}) },
];

export const MUTATION_REGIONS = [
	{ file: "src/decisions.ts", anchor: "	release(owner: DecisionOwner, moved = false): Decision[] {" },
	{ file: "src/store.ts", anchor: "export function gitGuardCard(" },
	{ file: "src/store.ts", anchor: "if (blockedQuestion(decision) || releasedWorkQuestion(decision) || gitGuardCard(decision)) return null;", lines: 1 },
	{ file: "src/store.ts", anchor: "if (gitGuardCard(decision) || (decision.method === \"question\" && !decision.permission)) return null;", lines: 1 },
	{ file: "src/store.ts", anchor: "// Bug 591: any other git guard card takes a choice only live", lines: 4 },
	{ file: "src/store.ts", anchor: "// Bug 591: the gateway settles a guard card's recheck", lines: 9 },
	{ file: "src/store.ts", anchor: "private noteReplacementRejected(" },
	{ file: "src/decisions.ts", anchor: "// Bug 591: a guard card whose tool call ended without an answer", lines: 4 },
	{ file: "src/decisions.ts", anchor: "if (context && decision.status !== \"submitted\" && decision.reason !== REPLACEMENT_REJECTED &&", lines: 2 },
	{ file: "src/security/git-guard.ts", anchor: "export function withGuardAllow(" },
	{ file: "src/security/git-guard.ts", anchor: "export function takeGuardAllow(" },
] as const;

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => {
	const store = await import(join(src, "store.ts")) as typeof import("../../src/store.ts");
	const decisions = await import(join(src, "decisions.ts")) as typeof import("../../src/decisions.ts");
	const guard = await import(join(src, "security/git-guard.ts")) as typeof import("../../src/security/git-guard.ts");
	return { Store: store.Store, DecisionService: decisions.DecisionService, GIT_GUARD_EXPIRED: decisions.GIT_GUARD_EXPIRED, PERMISSION_WITHDRAWN: decisions.PERMISSION_WITHDRAWN,
		withGuardAllow: guard.withGuardAllow, takeGuardAllow: guard.takeGuardAllow };
};
