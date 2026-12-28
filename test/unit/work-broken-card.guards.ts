import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Decisions from "../../src/decisions.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as BrokenCard from "../../src/work-broken-card.ts";
import type * as WorkStatus from "../../src/work-status.ts";
import type * as Watch from "../../src/work-watch.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 597: a work card the watcher judged broken stays on the board (the board refuses to clear
// it), and the gateway asks the operator through its own inbox card in main's conversation. The answer goes to main as a
// ZGW_DECISION_COMMAND. One card per breakage: a kept-waiting answer is not asked again, a work that shows life again closes
// an open card, and breaking again after that asks again. They take the modules as a parameter so the mutation run can
// execute them against a mutated copy of src/.

export interface Modules {
	readonly Store: typeof StoreModule.Store;
	readonly DecisionService: typeof Decisions.DecisionService;
	readonly WorkWatcher: typeof Watch.WorkWatcher;
	readonly DEFAULT_WATCH: typeof Watch.DEFAULT_WATCH;
	readonly WorkStatusFeed: typeof WorkStatus.WorkStatusFeed;
	readonly WorkSlotError: typeof WorkStatus.WorkSlotError;
	readonly brokenCardRef: typeof BrokenCard.brokenCardRef;
}

const MAIN_PATH = "/sessions/main.jsonl";
const WORK_PATH = "/sessions/work.jsonl";
const BREAK_MS = 2500;

type Answer = "cancel" | "instruct" | "wait";

function setup(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-broken-card-"));
	const store = new m.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN_PATH);
	const newWork = (title: string, sessionPath: string) => {
		const created = store.createWork({
			ownerConv: "main", title, goal: "build", cwd: dir, sessionPath,
			requestKey: JSON.stringify([MAIN_PATH, crypto.randomUUID()]), sourceSessionPath: MAIN_PATH, payload: { instructions: "build it" },
		});
		store.setWorkCommandDelivery(created.command.id, "accepted");
		return created;
	};
	const { work } = newWork("stuck build", WORK_PATH);
	// What clients get: every decision.updated the service publishes.
	const published: { id: string; status: string }[] = [];
	const service = new m.DecisionService(store, {
		liveBinding: () => undefined, sendLive: () => true, dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {},
	}, (data) => published.push({ id: data.decision.id, status: data.decision.status }));
	let now = Date.now();
	let refreshes = 0;
	const watcher = new m.WorkWatcher(store, {
		requestStatus: () => {}, alerted: () => {}, changed: () => {}, cardsChanged: () => { refreshes += 1; service.refresh(); },
	}, { ...m.DEFAULT_WATCH, unresponsiveMs: 1000, toolQuietMs: 1000, brokenAfterMs: 1000 }, () => now);
	watcher.resume();
	const event = (type: string, workId = work.id) => watcher.observe(workId, { type, sessionId: "s" } as OmoEvent);
	const advance = (ms: number) => { now += ms; watcher.evaluate(); };
	const breakWork = (workId = work.id) => { event("agent_start", workId); advance(BREAK_MS); };
	const revive = () => { now += 10; event("message_update"); watcher.evaluate(); };
	// By command and card number: two cards made in the same millisecond have no creation order.
	const cards = (workId = work.id) => store.workBrokenCards("main", workId);
	const state = (workId = work.id) => watcher.verdict(store.getWork(workId)!, now).state;
	const answer = (id: string, choice: Answer, text?: string) => {
		const info = service.get(id);
		const choices = (info.payload as { choices: Record<Answer, string> }).choices;
		return service.answer(id, { expectedRevision: info.revision, submissionId: crypto.randomUUID(), mode: "resume",
			response: { answers: { action: { selected: [choices[choice]], ...(text === undefined ? {} : { text }) } } } });
	};
	const mainCommands = () => store.eventsAfter("main", 0, -1).flatMap((e) => {
		const text = (e.data as { text?: unknown } | null)?.text;
		return e.type === "message.user" && typeof text === "string" && text.startsWith("ZGW_DECISION_COMMAND ")
			? [JSON.parse(text.slice("ZGW_DECISION_COMMAND ".length)) as Record<string, unknown>] : [];
	});
	const close = () => { watcher.stop(); service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { dir, store, service, watcher, work, newWork, event, advance, breakWork, revive, cards, state, answer, mainCommands, published, close, now: () => now, refreshes: () => refreshes };
}

function withSetup(m: Modules, body: (t: ReturnType<typeof setup>) => void): void {
	const t = setup(m);
	try { body(t); } finally { t.close(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the board refuses to clear a broken work, puts a broken work back in a slot, and still clears a completed one",
		run: (m) => withSetup(m, (t) => {
			const judge = { verdict: (work: StoreModule.WorkItem) => t.watcher.verdict(work, t.now()), childModels: () => [] };
			const feed = new m.WorkStatusFeed(t.store, { activity: () => ({ main: false, works: 0, state: "idle", rev: 1 }) }, judge, () => {});
			const slotOf = (id: string) => feed.refresh().slots.findIndex((item) => item?.id === id);
			t.event("agent_start");
			ok(slotOf(t.work.id) >= 0, "the running work has a slot");
			throws(() => feed.dismiss(t.work.id), (error: unknown) => error instanceof m.WorkSlotError && error.code === "not_finished");
			t.advance(BREAK_MS);
			strictEqual(t.state(), "broken");
			throws(() => feed.dismiss(t.work.id), (error: unknown) => error instanceof m.WorkSlotError && error.code === "broken");
			ok(slotOf(t.work.id) >= 0, "the broken card keeps its slot");
			// A broken card cleared by an older gateway comes back to the board.
			t.store.setSetting("workStatus.slots", JSON.stringify({ slots: [null, null, null, null, null, null], queue: [] }));
			ok(slotOf(t.work.id) >= 0, "a broken work joins the board again");
			const done = t.newWork("done build", "/sessions/done.jsonl");
			ok(slotOf(done.work.id) >= 0, "the running work has a slot");
			t.store.recordWorkUpdate(done.work.id, { sourceKey: crypto.randomUUID(), kind: "completed", commandSeq: done.command.seq, summary: "done", details: {} });
			ok(slotOf(done.work.id) >= 0);
			strictEqual(feed.dismiss(done.work.id).slots.findIndex((item) => item?.id === done.work.id), -1);
			const failed = t.newWork("failed build", "/sessions/failed.jsonl");
			ok(slotOf(failed.work.id) >= 0);
			t.store.recordWorkUpdate(failed.work.id, { sourceKey: crypto.randomUUID(), kind: "failed", commandSeq: failed.command.seq, summary: "gave up", details: {} });
			throws(() => feed.dismiss(failed.work.id), (error: unknown) => error instanceof m.WorkSlotError && error.code === "failed");
		}),
	},
	{
		name: "a broken verdict opens one gateway card in main's conversation that keeps the work broken and answers only by resume",
		run: (m) => withSetup(m, (t) => {
			t.breakWork();
			const [card, ...more] = t.cards();
			deepStrictEqual(more, []);
			ok(card);
			ok(t.published.some((update) => update.id === card.id && update.status === "pending"), "clients get the new card at once");
			deepStrictEqual([card.ownerConv, card.scope, card.workId, card.sourceSessionPath, card.method, card.required, card.bindingState, card.status],
				["main", "conv:main", null, null, "question", true, "closed", "pending"]);
			deepStrictEqual(m.brokenCardRef(card), { workId: t.work.id, commandSeq: 1, number: 1 });
			const payload = card.payload as { kind: string; workId: string; commandSeq: number; reason: string; questions: { options: { label: string }[] }[]; choices: Record<Answer, string> };
			deepStrictEqual([payload.kind, payload.workId, payload.commandSeq, payload.reason], ["work_broken", t.work.id, 1, "no_activity"]);
			deepStrictEqual(payload.questions[0]!.options.map((option) => option.label), [payload.choices.cancel, payload.choices.instruct, payload.choices.wait]);
			deepStrictEqual(t.service.get(card.id).allowedActions, ["resume"]);
			// Main's own reported question in the same conversation is not a broken-work card and keeps its recheck.
			const ordinary = t.store.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: MAIN_PATH, sourceRequestId: "main-question",
				method: "question", payload: { title: "Q", questions: [{ id: "q", question: "Q?", options: [{ label: "A" }] }] }, bindingState: "closed" });
			strictEqual(m.brokenCardRef(ordinary), null);
			// Only the gateway's own card (no work, no session) is one, whatever its request id says.
			const id = `watch:broken:${t.work.id}:1:1`;
			strictEqual(m.brokenCardRef({ workId: t.work.id, sourceSessionPath: null, sourceRequestId: id }), null);
			strictEqual(m.brokenCardRef({ workId: null, sourceSessionPath: MAIN_PATH, sourceRequestId: id }), null);
			deepStrictEqual(m.brokenCardRef({ workId: null, sourceSessionPath: null, sourceRequestId: id }), { workId: t.work.id, commandSeq: 1, number: 1 });
			strictEqual(m.brokenCardRef({ workId: null, sourceSessionPath: null, sourceRequestId: "watch:broken:not-a-card" }), null);
			deepStrictEqual(t.service.get(ordinary.id).allowedActions, ["resume", "recheck"]);
			strictEqual(t.state(), "broken", "the card does not turn the work into waiting_input");
			t.advance(1000);
			t.advance(1000);
			strictEqual(t.cards().length, 1, "judging the same breakage again opens no second card");
			strictEqual(t.refreshes(), 1, "only the opened card refreshed the decisions");
			const alerts = t.store["listWorkUpdates"](t.work.id).filter((update) => (update.details as { verdict?: unknown }).verdict === "broken");
			strictEqual(alerts.length, 1);
			strictEqual((alerts[0]!.details as { decision_id?: unknown }).decision_id, card.id);
		}),
	},
	{
		name: "the operator's answer goes to main as a ZGW_DECISION_COMMAND with the broken-work instructions, and a recheck is refused",
		run: (m) => withSetup(m, (t) => {
			t.breakWork();
			const card = t.cards()[0]!;
			throws(() => t.service.answer(card.id, { expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode: "recheck" }),
				(error: unknown) => (error as { code?: unknown }).code === "invalid_decision_answer");
			strictEqual(t.mainCommands().length, 0);
			const answered = t.answer(card.id, "instruct", "Restart the build from step 3");
			deepStrictEqual([answered.status, answered.answerRoute], ["submitted", "follow_up_command"]);
			const [command, ...more] = t.mainCommands();
			deepStrictEqual(more, []);
			ok(command);
			deepStrictEqual([command.decision_id, command.decision_operation], [card.id, "answer"]);
			deepStrictEqual((command.question as { workId: unknown }).workId, t.work.id);
			deepStrictEqual(command.response, { answers: { action: { selected: [(card.payload as { choices: Record<Answer, string> }).choices.instruct], text: "Restart the build from step 3" } } });
			const instructions = String(command.instructions);
			ok(instructions.includes("zgw_work_cancel") && instructions.includes("zgw_work_send") && instructions.includes("question.choices.wait"));
			// An answer whose receipt is unknown is not taken again.
			const sent = t.store.getDecision(card.id)!;
			t.store.transitionDecision(card.id, sent.revision, { status: "needs_review", reason: "receipt_unknown" });
			deepStrictEqual(t.service.get(card.id).allowedActions, []);
		}),
	},
	{
		name: "keep waiting: the same breakage is not asked again, also after a restart; life after the answer and a new breakage ask again",
		run: (m) => withSetup(m, (t) => {
			t.breakWork();
			const first = t.cards()[0]!;
			t.answer(first.id, "wait");
			t.advance(1000);
			strictEqual(t.cards().length, 1);
			t.watcher.pause();
			t.watcher.resume();
			t.watcher.runtime(t.work.id, true);
			t.advance(BREAK_MS);
			strictEqual(t.state(), "broken");
			strictEqual(t.cards().length, 1, "a restart is not new life");
			t.revive();
			strictEqual(t.state(), "running");
			t.advance(BREAK_MS);
			const [, second, ...more] = t.cards();
			deepStrictEqual(more, []);
			ok(second);
			deepStrictEqual([m.brokenCardRef(second)?.number, second.status], [2, "pending"]);
		}),
	},
	{
		name: "a work that shows life again closes its open card, and breaking again on the same command opens a new one",
		run: (m) => withSetup(m, (t) => {
			t.event("agent_start");
			t.watcher.evaluate();
			strictEqual(t.refreshes(), 0, "a healthy work with no card refreshes no decisions");
			t.breakWork();
			const first = t.cards()[0]!;
			t.revive();
			deepStrictEqual([t.store.getDecision(first.id)!.status, t.store.getDecision(first.id)!.reason], ["closed", "work_broken_recovered"]);
			ok(t.published.some((update) => update.id === first.id && update.status === "closed"), "clients learn that the card closed");
			t.advance(BREAK_MS);
			const second = t.cards()[1];
			ok(second);
			deepStrictEqual([m.brokenCardRef(second)?.number, second.status], [2, "pending"]);
		}),
	},
	{
		name: "a restart while broken keeps the one open card until the work shows life, and a report is life",
		run: (m) => withSetup(m, (t) => {
			t.breakWork();
			const card = t.cards()[0]!;
			t.watcher.pause();
			t.watcher.resume();
			t.watcher.evaluate();
			t.watcher.runtime(t.work.id, true);
			t.watcher.evaluate();
			strictEqual(t.state(), "running");
			deepStrictEqual([t.cards().length, t.store.getDecision(card.id)!.status], [1, "pending"], "a fresh window after a restart is not recovery");
			// A card held for review but never answered still closes when the work shows life.
			t.store.transitionDecision(card.id, t.store.getDecision(card.id)!.revision, { status: "needs_review", reason: "owner_unknown" });
			t.store.recordWorkUpdate(t.work.id, { sourceKey: crypto.randomUUID(), kind: "progress", commandSeq: 1, summary: "still building", details: {} });
			t.watcher.evaluate();
			deepStrictEqual([t.store.getDecision(card.id)!.status, t.store.getDecision(card.id)!.reason], ["closed", "work_broken_recovered"]);
		}),
	},
	{
		name: "a model reply in the session file is life only when it is newer than the card, also after a restart that saw no step",
		run: (m) => withSetup(m, (t) => {
			const sessionPath = join(t.dir, "away.jsonl"), { work } = t.newWork("answered while away", sessionPath);
			t.breakWork(work.id);
			const card = t.cards(work.id)[0]!, opened = Date.parse(card.createdAt);
			t.watcher.pause();
			t.watcher.resume();
			t.watcher.runtime(work.id, true);
			for (const [at, closed] of [[opened - 1000, false], [opened + 1000, true]] as const) {
				writeFileSync(sessionPath, `${JSON.stringify({ type: "message", id: `reply-${at}`, timestamp: new Date(at).toISOString(),
					message: { role: "assistant", stopReason: "stop", content: [] } })}\n`);
				t.watcher.evaluate();
				const now = t.store.getDecision(card.id)!;
				deepStrictEqual([now.status, now.reason === "work_broken_recovered"], closed ? ["closed", true] : ["pending", false], `reply at ${at - opened} ms`);
			}
		}),
	},
	{
		name: "a newer command closes the open card of the older one, and a work that ends closes its open card",
		run: (m) => withSetup(m, (t) => {
			t.breakWork();
			const first = t.cards()[0]!;
			const next = t.store.addWorkCommand(t.work.id, { kind: "instruct", requestKey: JSON.stringify([MAIN_PATH, crypto.randomUUID()]), sourceSessionPath: MAIN_PATH, payload: { instructions: "try again" } });
			t.store.setWorkCommandDelivery(next.id, "accepted");
			// The work also shows life: the older command's card closes once, as replaced.
			t.revive();
			deepStrictEqual([t.store.getDecision(first.id)!.status, t.store.getDecision(first.id)!.reason], ["closed", "work_broken_replaced"]);
			t.breakWork();
			const second = t.cards()[1]!;
			deepStrictEqual(m.brokenCardRef(second), { workId: t.work.id, commandSeq: next.seq, number: 1 });
			t.store.recordWorkUpdate(t.work.id, { sourceKey: crypto.randomUUID(), kind: "completed", commandSeq: next.seq, summary: "done", details: {} });
			t.watcher.evaluate();
			deepStrictEqual([t.store.getDecision(second.id)!.status, t.store.getDecision(second.id)!.reason], ["closed", "work_completed"]);
			const other = t.newWork("other build", "/sessions/other.jsonl");
			t.breakWork(other.work.id);
			const otherCard = t.cards(other.work.id)[0]!;
			t.store.recordWorkUpdate(other.work.id, { sourceKey: crypto.randomUUID(), kind: "failed", commandSeq: other.command.seq, summary: "gave up", details: {} });
			t.watcher.evaluate();
			deepStrictEqual([t.store.getDecision(otherCard.id)!.status, t.store.getDecision(otherCard.id)!.reason], ["closed", "work_failed"]);
		}),
	},
];

export const MUTATION_REGIONS = [
	{ file: "src/work-status.ts", anchor: "if (work?.state === \"broken\") throw new WorkSlotError", lines: 2 },
	{ file: "src/work-status.ts", anchor: "if (!FINISHED.has(work.state) && !placed.has(work.id)", lines: 1 },
	{ file: "src/work-watch.ts", anchor: "if (verdict.state === \"broken\") {", lines: 6 },
	{ file: "src/work-watch.ts", anchor: "private brokenCard(work: WorkItem, verdict: Verdict): boolean {" },
	{ file: "src/work-watch.ts", anchor: "private recovered(work: WorkItem): boolean {" },
	{ file: "src/work-watch.ts", anchor: "private alive(work: WorkItem, since: number): boolean {" },
	{ file: "src/work-watch.ts", anchor: "private closeCards(cards: readonly Decision[], reason: string): boolean {" },
	{ file: "src/work-broken-card.ts", anchor: "export function brokenCardRef(" },
	{ file: "src/work-broken-card.ts", anchor: "export function unansweredCard(" },
	{ file: "src/store.ts", anchor: "const broken = brokenCardRef(decision);", lines: 4 },
	{ file: "src/store.ts", anchor: "if ((brokenCardRef(decision) || held) && request.mode !== \"resume\")", lines: 1 },
	{ file: "src/decisions.ts", anchor: "if (brokenCardRef(decision) || heldGuard(decision)) {", lines: 3 },
	{ file: "src/decisions.ts", anchor: "context === \"work_completed\" && brokenCardRef(decision)", lines: 1 },
] as const;

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => {
	const store = await import(join(src, "store.ts")) as typeof import("../../src/store.ts");
	const decisions = await import(join(src, "decisions.ts")) as typeof import("../../src/decisions.ts");
	const watch = await import(join(src, "work-watch.ts")) as typeof import("../../src/work-watch.ts");
	const status = await import(join(src, "work-status.ts")) as typeof import("../../src/work-status.ts");
	const card = await import(join(src, "work-broken-card.ts")) as typeof import("../../src/work-broken-card.ts");
	return { Store: store.Store, DecisionService: decisions.DecisionService, WorkWatcher: watch.WorkWatcher, DEFAULT_WATCH: watch.DEFAULT_WATCH,
		WorkStatusFeed: status.WorkStatusFeed, WorkSlotError: status.WorkSlotError, brokenCardRef: card.brokenCardRef };
};
