import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { guard, load, MIN, T0, TERMINAL, type Modules, type Work, type World } from "./work-watch-verdict.guards.ts";

export { load };

// The waits in which the work watcher said nothing to main for good (work 0f5a41be). Main's goal rests while its works run from the same
// release on, so what the watcher misses here nobody sees. They run the world of the verdict guards: the real Store, watcher, router, heavy
// slot files and session files, minute by minute. Each case that must tell main has a healthy one beside it that must stay silent.

const DAY = 1440;
const iso = (minute: number) => new Date(T0 + minute * MIN).toISOString();

/** Everything the watcher told main about a work: the minute and the reason. */
const told = (w: World, work: Work) => w.store["listWorkUpdates"](work.id).filter((update) => (update.details as { source?: unknown } | null)?.source === "watcher")
	.map((update) => [(Date.parse(update.receivedAt) - T0) / MIN, (update.details as { reason: string }).reason]);

const ask = (w: World, work: Work, required: boolean) => w.store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath: work.path,
	sourceRequestId: crypto.randomUUID(), method: "select", required, bindingState: "live", payload: { title: "Which?", options: ["A", "B"] } });

/** Bug 847: a question of the work, answerable as the engine asks it. */
const question = (w: World, work: Work, fields: Partial<Parameters<World["store"]["createDecision"]>[0]> = {}) => w.store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id,
	sourceSessionPath: work.path, sourceRequestId: crypto.randomUUID(), sourceCommandSeq: 1, method: "question", bindingState: "live",
	payload: { questions: [{ id: "q", header: "H", question: "A or B?", multiSelect: false, options: [{ label: "A", description: "a" }, { label: "B", description: "b" }] }] }, ...fields }).id;
const bind = (w: World, id: string, state: "live" | "expired" | "closed" | "unknown", reason: string) => w.store.setDecisionBinding(id, w.store.getDecision(id)!.revision, { state, reason });
const review = (w: World, id: string, reason: string) => w.store.transitionDecision(id, w.store.getDecision(id)!.revision, { status: "needs_review", reason });
/** The run ends now, with [report] on the latest command. */
function stop(w: World, work: Work, report?: "progress" | "waiting" | "question"): void {
	if (report) w.report(work, report);
	w.line(work, "assistant");
	w.lifecycle(work, "waiting_human");
	w.event(work, "agent_settled");
}
const ASKING = "waiting_input/decision_pending";

/** A turn in the order a real engine writes it: the run's own end comes a moment after the last record of the work. */
function waitingTurn(w: World, work: Work): void {
	w.event(work, "agent_start");
	w.lifecycle(work, "running");
	w.report(work, "waiting");
	w.line(work, "assistant");
	w.clock(0.01);
	w.lifecycle(work, "waiting_human");
	w.event(work, "agent_settled");
}

/** judge() alone, for the states the world cannot bring about: minutes after T0, the last session record at T0. */
function judged(m: Modules, now: number, live: Record<string, unknown>, input: Record<string, unknown> = {}, command: Record<string, unknown> = {}) {
	return m.watch.judge({
		work: { id: "w", status: "running", statusReason: null, createdAt: iso(0), updatedAt: iso(0), latestCommandSeq: 1, sessionPath: "/sessions/w.jsonl" },
		commands: [{ id: "c1", workId: "w", seq: 1, kind: "instruct", delivery: "accepted", error: null, createdAt: iso(0), acceptedAt: iso(0), payload: {}, ...command }],
		updates: [], openDecisions: 0, ready: true, now: T0 + now * MIN, live: { ...m.watch.newLive(T0), ...live },
		stall: { recordAt: T0, mine: { holding: [], waiting: [], ended: [] }, holders: [] }, ...input,
	} as never, m.watch.DEFAULT_WATCH);
}
const brief = (v: ReturnType<typeof judged>) => [v.state, v.reason, v.action ?? null, (v.next - T0) / MIN];
const STOPPED = { streaming: false, stoppedAt: T0 };

/** The end of a wait of the engine; the retest guards (work-watch-retest.guards.ts) watch the same line. */
export const OWN_WAIT_GUARDS: readonly Guard<Modules>[] = [
	guard("a second wait that begins and ends without a word of the work does not start the ten minutes again", (w) => {
		const work = w.work();
		w.turn(work, "waiting_background", { report: "waiting", background: TERMINAL });
		w.every(1, 60, (minute) => {
			if (minute === 45) w.lifecycle(work, "waiting_background", 0, TERMINAL);
			if (minute === 40 || minute === 47) w.lifecycle(work, "waiting_human");
		});
		deepStrictEqual(told(w, work), [[50, "stall_wait_ended"]]);
	}),
	guard("what a waiting work ran in the background ended and the work did not go on, so main is told ten minutes after the end, and once more", (w) => {
		const works = [w.work("background"), w.work("children")] as const;
		w.turn(works[0], "waiting_background", { report: "waiting", background: TERMINAL });
		w.turn(works[1], "waiting_children", { report: "waiting", children: 1 });
		w.every(1, 49, (minute) => {
			if (minute !== 40) return;
			w.children(works[1], 0);
			for (const work of works) w.lifecycle(work, "waiting_human");
		});
		for (const work of works) deepStrictEqual([told(w, work), w.verdict(work).next], [[], T0 + 50 * MIN]);
		w.every(50, 90);
		w.at(DAY);
		for (const work of works) deepStrictEqual([told(w, work), w.verdict(work).stopped], [[[50, "stall_wait_ended"], [DAY, "stall_wait_ended"]], true]);
	}),
	guard("pair: a waiting report is left alone when only the work's own run ended, and when it finished its instruction", (w) => {
		const [plain, finished] = [w.work("plain"), w.work("finished")];
		waitingTurn(w, plain);
		w.clock(0);
		w.turn(finished, "waiting_background", { background: TERMINAL });
		w.store.recordWorkUpdate(finished.id, { sourceKey: "done", kind: "waiting", commandSeq: 1, summary: "step 1 is done", details: { instruction_done: true } });
		w.every(1, 60, (minute) => { if (minute === 20) w.lifecycle(finished, "waiting_human"); });
		w.at(DAY - 1);
		for (const work of [plain, finished]) deepStrictEqual([told(w, work), w.state(work)], [[], "waiting/reported_waiting"]);
		// Bug 931: a wait that lasts a day is told, as a wait.
		w.at(DAY);
		for (const work of [plain, finished]) deepStrictEqual([told(w, work), w.state(work)], [[[DAY, "reported_waiting"]], "waiting/reported_waiting"]);
	}),
	guard("pair: a record at the very moment the wait ends is the work going on; the next end counts again", (w) => {
		const work = w.work();
		w.turn(work, "waiting_background", { report: "waiting", background: TERMINAL });
		w.every(1, 69, (minute) => {
			if (minute === 40) w.line(work, "assistant");
			if (minute === 60) w.lifecycle(work, "waiting_background", 0, TERMINAL);
			if (minute === 40 || minute === 60) w.lifecycle(work, "waiting_human");
		});
		deepStrictEqual(told(w, work), []);
		w.at(70);
		deepStrictEqual(told(w, work), [[70, "stall_wait_ended"]]);
	}),
];

export const GUARDS: readonly Guard<Modules>[] = [
	guard("a model call whose answer never comes breaks in time, although the engine redraws its status line every minute", (w) => {
		const [hung, answering] = [w.work("hung"), w.work("answering")];
		for (const work of [hung, answering]) w.event(work, "agent_start");
		for (let minute = 1; minute <= 40; minute++) {
			w.clock(minute);
			w.event(hung, "extension_ui_request", { method: "setStatus" });
			w.event(answering, "message_update");
			w.at(minute);
		}
		deepStrictEqual([told(w, hung), told(w, answering)], [[[30, "no_activity"]], []]);
	}),
	guard("an optional question does not explain a run that hangs, so it breaks as any other run", (w) => {
		const work = w.work();
		w.event(work, "agent_start");
		ask(w, work, false);
		w.every(1, 29);
		deepStrictEqual(told(w, work), []);
		w.every(30, 60);
		deepStrictEqual([told(w, work), w.state(work)], [[[30, "no_activity"]], "broken/no_activity"]);
	}),
	guard("pair: an optional question explains a stopped work, and a required one explains a run too", (w) => {
		const [stopped, running] = [w.work("stopped"), w.work("running")];
		w.turn(stopped, "waiting_human");
		ask(w, stopped, false);
		w.event(running, "agent_start");
		ask(w, running, false);
		ask(w, running, true);
		w.every(1, 60);
		w.at(DAY);
		for (const work of [stopped, running]) deepStrictEqual([told(w, work), w.state(work)], [[], "waiting_input/decision_pending"]);
	}),

	guard("bug 847: a work that stopped beside a card it does not wait for is told ten minutes later and once more, whether the screen still counts that card or not", (w) => {
		const ends: Record<string, (work: Work, card: string) => void> = {
			timeout: (_, card) => { bind(w, card, "expired", "timeout"); },
			answered: (_, card) => { w.answer(card); review(w, card, "receipt_unknown"); },
			instructed: (work, card) => { bind(w, card, "closed", "instruction_released"); w.send(work, { instructions: "next" }); },
			restarted: (work, card) => { bind(w, card, "unknown", "owner_disconnected"); w.send(work, { instructions: "next" }); review(w, card, "context_changed"); },
			rechecked: (work, card) => {
				bind(w, card, "expired", "timeout");
				w.store.claimDecision(card, { mode: "recheck", expectedRevision: w.store.getDecision(card)!.revision, submissionId: crypto.randomUUID() });
				w.store.setWorkCommandDelivery(w.store.latestWorkCommand(work.id)!.id, "accepted");
				review(w, card, "recheck_incomplete");
			},
		};
		const works = [...Object.entries(ends).map(([name, end]) => ({ end, work: w.work(name), required: true })), { end: ends.timeout!, work: w.work("optional"), required: false }];
		const cards = works.map(({ work, required }) => { w.event(work, "agent_start"); return question(w, work, { required }); });
		w.every(1, 4);
		w.clock(5);
		for (const [index, { end, work }] of works.entries()) { end(work, cards[index]!); stop(w, work, "progress"); }
		// A question whose time ran out without an answer is not counted, so the work shows what it does. The others still show as waiting for input.
		const counted = works.map(({ work }) => w.store.awaitingWorkDecisions(work.id) > 0);
		deepStrictEqual(counted, [false, true, true, true, false, false]);
		w.every(5, 14);
		for (const [index, { work }] of works.entries()) deepStrictEqual([told(w, work), w.state(work), w.verdict(work).next], [[], counted[index] ? ASKING : "waiting/reported_progress", T0 + 15 * MIN]);
		w.every(15, 60);
		w.at(DAY);
		for (const [index, { work }] of works.entries()) {
			const { note, action } = w.verdict(work);
			deepStrictEqual([told(w, work), w.state(work), note === undefined, action], [[[15, "stall_stopped"], [DAY, "stall_stopped"]], counted[index] ? ASKING : "unresponsive/stall_stopped", counted[index], "wake_main"], w.store.getWork(work.id)!.title);
			ok(w.alertText(work).endsWith("A card this work raised is still open in the operator's inbox."), w.alertText(work));
		}
	}),
	guard("bug 1024: a question that an instruction without a report released explains the rest of the work, but no run that hangs, no missing report and no other lost wait", (w) => {
		const note = { instructions: "note", report: "none" };
		const ends: Record<string, (work: Work, card: string) => void> = {
			rests: (work, card) => { w.send(work, note); bind(w, card, "closed", "instruction_released"); stop(w, work); },
			hangs: (work, card) => { w.send(work, note); bind(w, card, "closed", "instruction_released"); },
			owes: (work, card) => { w.send(work, { instructions: "next" }); bind(w, card, "closed", "instruction_released"); stop(w, work); },
			lost: (work, card) => { bind(w, card, "closed", "engine_wait_closed"); stop(w, work); },
		};
		const works = Object.entries(ends).map(([name, end]) => {
			const work = w.work(name);
			w.event(work, "agent_start");
			return { name, end, work, card: question(w, work) };
		});
		w.clock(5);
		for (const { end, work, card } of works) end(work, card);
		for (const minute of [5, 15, 25, 35, 45, DAY]) w.at(minute);
		deepStrictEqual(works.map(({ name, work }) => [name, told(w, work).length > 0, w.requests.some((text) => text.includes(work.id))]),
			[["rests", false, false], ["hangs", true, false], ["owes", true, true], ["lost", true, true]]);
	}),
	guard("bug 847 pair: a work that waits for its card stays silent, whatever ran before, and across a gateway restart", async (w) => {
		const [plain, restarted] = [await w.connected("plain"), await w.connected("restarted")];
		w.clock(1);
		const cards = [plain, restarted].map((work) => {
			w.event(work, "agent_start");
			bind(w, question(w, work), "expired", "timeout");
			const card = question(w, work);
			stop(w, work, "progress");
			return card;
		});
		await w.settled();
		w.every(1, 60);
		await w.reconnect({ gateway: true, whileAway: () => {
			bind(w, cards[1]!, "unknown", "owner_disconnected");
			w.clock(DAY);
		} });
		w.at(DAY + 1);
		bind(w, cards[1]!, "live", "pending_observed");
		w.every(DAY + 2, DAY + 60);
		w.at(3 * DAY);
		for (const work of [plain, restarted]) deepStrictEqual([told(w, work), w.state(work), w.requests], [[], ASKING, []]);
	}),
	guard("bug 847 pair: an answer on its way still holds the work, and an alert about a work without a card names none", (w) => {
		const [answered, bare] = [w.work("answered"), w.work("bare")];
		for (const work of [answered, bare]) w.event(work, "agent_start");
		const card = question(w, answered);
		stop(w, answered, "question");
		stop(w, bare, "progress");
		w.answer(card);
		w.every(1, 59);
		deepStrictEqual([told(w, answered), w.state(answered), w.requests], [[], ASKING, []]);
		deepStrictEqual(told(w, bare), [[10, "stall_stopped"]]);
		ok(!w.alertText(bare).includes("A card"), w.alertText(bare));
	}),
	guard("bug 847: a question report made after the wait ended says the work waits for the card; one made before it does not", (w) => {
		const [again, reported, before] = [w.work("again"), w.work("reported"), w.work("before")];
		for (const work of [again, reported, before]) w.event(work, "agent_start");
		const cards = [question(w, again), question(w, before)];
		w.report(before, "question");
		w.every(1, 4);
		w.clock(5);
		for (const card of cards) bind(w, card, "expired", "timeout");
		question(w, reported, { bindingState: "closed" });
		stop(w, again, "question");
		stop(w, reported, "question");
		stop(w, before);
		w.every(5, 60);
		w.at(DAY);
		deepStrictEqual([told(w, again), told(w, reported), told(w, before)], [[], [], [[25, "status_request_unanswered"]]]);
		deepStrictEqual([w.requests.length, w.requests[0]!.includes(before.id)], [1, true]);
	}),
	guard("bug 847: whether the work still waits is unknown after a lost connection, so main is told only after the longest quiet wait", (w) => {
		const work = w.work();
		w.event(work, "agent_start");
		const card = question(w, work);
		stop(w, work, "progress");
		bind(w, card, "unknown", "owner_disconnected");
		w.every(1, 149);
		deepStrictEqual([told(w, work), w.state(work), w.verdict(work).next], [[], ASKING, T0 + 150 * MIN]);
		w.every(150, 199);
		deepStrictEqual(told(w, work), [[150, "stall_stopped"]]);
		w.every(200, 210);
		w.at(DAY);
		deepStrictEqual([told(w, work), w.state(work)], [[[150, "stall_stopped"], [200, "stall_stopped"]], ASKING]);
	}),
	guard("bug 847: a run gets its full time from the end of its wait, however the wait ended", (w) => {
		const ends: Readonly<Record<string, (card: string) => void>> = {
			answered: (card) => { w.answer(card); review(w, card, "receipt_unknown"); },
			passed: (card) => { bind(w, card, "closed", "context_changed"); },
			lost: (card) => { bind(w, card, "unknown", "owner_disconnected"); },
		};
		const runs = Object.entries(ends).map(([name, end]) => {
			const work = w.work(name);
			w.event(work, "agent_start");
			w.event(work, "tool_execution_start", { toolCallId: "t", toolName: "ask_user_question" });
			return { name, work, end, card: question(w, work) };
		});
		w.every(1, 99);
		w.clock(100);
		for (const { end, card } of runs) end(card);
		w.every(100, 179);
		for (const { name, work } of runs) deepStrictEqual(told(w, work), [], name);
		w.every(180, 185);
		for (const { name, work } of runs) deepStrictEqual(told(w, work), [[180, "no_activity"]], name);
	}),
	guard("a report on an earlier command does not answer the latest one, so the work is asked for its state", (w) => {
		const work = w.work();
		w.turn(work, "waiting_human", { report: "waiting" });
		w.clock(1);
		w.send(work, { instructions: "next" }, "accepted");
		w.turn(work, "waiting_human");
		w.every(1, 10);
		strictEqual(w.requests.length, 0);
		w.at(11);
		strictEqual(w.requests.length, 1);
	}),
	guard("bug 847: a cancel ends the wait whose state is unknown, so the stopped work is closed", (w) => {
		const work = w.work();
		w.event(work, "agent_start");
		bind(w, question(w, work), "unknown", "engine_wait_cancelled");
		w.event(work, "agent_settled");
		w.clock(1);
		const cancel = w.store.addWorkCommand(work.id, { kind: "cancel", requestKey: "cancel", sourceSessionPath: work.path, payload: { mode: "cooperative" } });
		w.store.setWorkCommandDelivery(cancel.id, "accepted");
		w.lifecycle(work, "done");
		w.at(2);
		deepStrictEqual([told(w, work), w.store.getWork(work.id)!.status], [[], "cancelled"]);
	}),
	guard("bug 847: a run gets its full time from the end of a long wait, then breaks beside the open card, and activity closes that breakdown", async (w) => {
		const work = w.work();
		w.event(work, "agent_start");
		w.event(work, "tool_execution_start", { toolCallId: "t", toolName: "ask_user_question" });
		const card = question(w, work);
		w.every(1, 99);
		w.clock(100);
		bind(w, card, "expired", "timeout");
		w.every(100, 179);
		deepStrictEqual([told(w, work), w.cards(work)], [[], []]);
		w.every(180, 185);
		deepStrictEqual([told(w, work), w.cards(work)], [[[180, "no_activity"]], ["pending"]]);
		ok(w.store["listWorkUpdates"](work.id).at(-1)!.summary.endsWith("A card this work raised is still open in the operator's inbox."));
		w.clock(186);
		w.event(work, "tool_execution_update", { toolCallId: "t" });
		await w.settled();
		deepStrictEqual(w.cards(work), ["work_broken_recovered"]);
	}),

	...OWN_WAIT_GUARDS,
	guard("a work that reported progress while something of it runs in the background is told after the longest quiet wait, not after ten minutes", (w) => {
		const work = w.work();
		w.turn(work, "waiting_background", { report: "progress", background: TERMINAL });
		w.every(1, 149);
		deepStrictEqual(told(w, work), []);
		w.every(150, 200);
		deepStrictEqual(told(w, work), [[150, "stall_outside_slot"]]);
	}),
	guard("a work that recovers and breaks again on the same command is told again, once per card", (w) => {
		const work = w.work();
		w.clock(1);
		w.failTurn(work);
		w.every(1, 4);
		w.clock(5);
		w.turn(work, "waiting_human");
		w.at(5);
		w.clock(12);
		w.failTurn(work);
		w.every(12, 60);
		deepStrictEqual([told(w, work), w.cards(work)], [[[1, "model_error"], [12, "model_error"]], ["work_broken_recovered", "pending"]]);
		const keys = w.store["listWorkUpdates"](work.id).map((update) => update.sourceKey).filter((key) => key.startsWith("watch:broken:"));
		// The first key is the one stored before alerts were named by their card, so an update tells main of no old breakdown again.
		deepStrictEqual(keys, [`watch:broken:${work.id}:1`, `watch:broken:${work.id}:1:2`]);
	}),

	guard("a cancel that is not confirmed is told once and stays open, also when main was told of the same quiet period before", (w) => {
		const work = w.work();
		w.turn(work, "waiting_human", { report: "progress" });
		w.every(1, 19);
		w.clock(20);
		const cancel = w.store.addWorkCommand(work.id, { kind: "cancel", requestKey: "cancel", sourceSessionPath: work.path, payload: { reason: "stop", mode: "cooperative" } });
		w.store.setWorkCommandDelivery(cancel.id, "accepted");
		w.lifecycle(work, "paused", 0, TERMINAL);
		w.every(20, 29);
		deepStrictEqual([told(w, work), w.verdict(work).next], [[[10, "stall_stopped"]], T0 + 30 * MIN]);
		w.every(30, 60);
		w.at(DAY);
		deepStrictEqual([told(w, work), w.state(work)], [[[10, "stall_stopped"], [30, "cancel_owned_running"]], "unknown/cancel_owned_running"]);
		ok(!["cancelled", "failed", "completed"].includes(w.store.getWork(work.id)!.status));
	}),
	guard("pair: a cancel that is confirmed within ten minutes closes the work and tells main nothing", (w) => {
		const work = w.work();
		w.turn(work, "waiting_human");
		w.clock(1);
		const cancel = w.store.addWorkCommand(work.id, { kind: "cancel", requestKey: "cancel", sourceSessionPath: work.path, payload: { reason: "stop", mode: "cooperative" } });
		w.store.setWorkCommandDelivery(cancel.id, "accepted");
		w.lifecycle(work, "paused", 0, TERMINAL);
		w.every(1, 9);
		w.lifecycle(work, "done");
		w.every(9, 30);
		deepStrictEqual([told(w, work), w.store.getWork(work.id)!.status], [[], "cancelled"]);
	}),
	{ name: "each state of a cancel without proof keeps its name, is due ten minutes after the stop, and then wakes main", run: (m) => {
		const cases = [["children_unknown", "cooperative", {}], ["cancel_receipt_pending", "interrupt", { children: { active: 0, models: [], at: T0 } }],
			["cancel_unconfirmed", "cooperative", { children: { active: 0, models: [], at: T0 } }]] as const;
		for (const [reason, mode, live] of cases) {
			const at = (now: number) => judged(m, now, { ...STOPPED, ...live }, {}, { kind: "cancel", payload: { mode } });
			deepStrictEqual(brief(at(9.9)), ["unknown", reason, null, 10]);
			deepStrictEqual(brief(at(10)), ["unknown", reason, "wake_main", 11]);
		}
	} },

	guard("a run that sends events but leaves no session record is told once after the longest quiet wait", (w) => {
		const work = w.work();
		w.event(work, "agent_start");
		w.every(1, 149, () => { w.event(work, "message_update"); });
		deepStrictEqual([told(w, work), w.state(work), w.verdict(work).next], [[], "running/active", T0 + 150 * MIN]);
		w.every(150, 300, () => { w.event(work, "message_update"); });
		deepStrictEqual(told(w, work), [[150, "stall_outside_slot"]]);
		w.line(work, "assistant");
		w.at(301);
		strictEqual(w.state(work), "running/active");
	}),
	guard("pair: a run that leaves records, one whose heavy command runs and one that started late are not told", (w) => {
		const [writes, tests, late] = [w.work("writes"), w.work("tests"), w.work("late")];
		w.turn(late, "waiting_human", { report: "waiting" });
		for (const work of [writes, tests]) w.event(work, "agent_start");
		w.event(tests, "tool_execution_start", { toolCallId: "t", toolName: "bash" });
		w.every(1, 249, (minute) => {
			if (minute === 100) { w.line(writes, "assistant"); w.hold(11, "test", { session: tests.file }); }
			if (minute === 160) w.event(late, "agent_start");
			for (const work of minute >= 160 ? [writes, tests, late] : [writes, tests]) w.event(work, "message_update");
		});
		for (const work of [writes, tests, late]) deepStrictEqual([told(w, work), w.state(work)], [[], "running/active"]);
	}),

	guard("a work whose state is never read is told once after the longest quiet wait, and its card stays as stored", (w) => {
		const work = w.work();
		w.every(1, 149);
		deepStrictEqual([told(w, work), w.verdict(work).next], [[], T0 + 150 * MIN]);
		w.every(150, 200);
		w.at(DAY);
		deepStrictEqual([told(w, work), w.state(work), w.requests], [[[150, "runtime_unknown"]], "running/runtime_unknown", []]);
	}),
	guard("a command that is never sent is told once, counted from the command and not from the older record", (w) => {
		const work = w.work();
		w.turn(work, "waiting_human", { report: "waiting" });
		w.at(1);
		w.clock(200);
		w.store.addWorkCommand(work.id, { kind: "instruct", requestKey: "next", sourceSessionPath: work.path, payload: { instructions: "next" } });
		w.every(200, 349);
		deepStrictEqual([told(w, work), w.state(work), w.verdict(work).next], [[], "running/command_sending", T0 + 350 * MIN]);
		w.every(350, 400);
		w.at(DAY);
		deepStrictEqual(told(w, work), [[350, "stall_unsent"]]);
	}),
	guard("a progress report without a readable state is told once after the longest quiet wait; a waiting one was heard already", (w) => {
		const works = [w.work("progress"), w.work("waiting")] as const;
		for (const [index, kind] of (["progress", "waiting"] as const).entries()) {
			w.event(works[index]!, "agent_start");
			w.report(works[index]!, kind);
			w.line(works[index]!, "assistant");
			w.event(works[index]!, "agent_settled");
		}
		w.every(1, 149);
		deepStrictEqual([told(w, works[0]), w.verdict(works[0]).next], [[], T0 + 150 * MIN]);
		w.every(150, 200);
		w.at(DAY - 1);
		deepStrictEqual(works.map((work) => told(w, work)), [[[150, "stall_unread"]], []]);
		w.at(DAY);
		deepStrictEqual(works.map((work) => told(w, work)), [[[150, "stall_unread"]], [[DAY, "reported_waiting"]]]);
	}),
	{ name: "a state that is not read yet gets ten minutes on a new connection, however old the record is; an optional question hides it no longer", run: (m) => {
		const live = { observedSince: T0 + 500 * MIN };
		deepStrictEqual(brief(judged(m, 509, live)), ["running", "runtime_unknown", null, 510]);
		deepStrictEqual(brief(judged(m, 510, live)), ["running", "runtime_unknown", "wake_main", 511]);
		strictEqual(judged(m, 510, live, { told: true }).next, Infinity, "main knows already that the engine refuses the work");
		const asking = (now: number, optionalOnly: boolean) => brief(judged(m, now, {}, { openDecisions: 1, optionalOnly }));
		deepStrictEqual([asking(149, true), asking(150, true), asking(150, false)],
			[["waiting_input", "decision_pending", null, 150], ["waiting_input", "decision_pending", "wake_main", 151], ["waiting_input", "decision_pending", null, Infinity]]);
		// A command that still waits to be sent has one alert, whichever rule gives it.
		strictEqual(judged(m, 150, {}, {}, { delivery: "pending", acceptedAt: null }).stuck?.id, "c1");
		strictEqual(judged(m, 150, {}).stuck, undefined);
		// The heavy command of an unread work shows that it goes on.
		const holding = [{ pid: 1, kind: "test", slots: ["test-1"], command: "bun run test:all", startedAt: iso(100), claimedAt: iso(100), session: "w.jsonl", root: null, inputChangedAt: null, deadline: iso(250) }];
		deepStrictEqual(brief(judged(m, 200, {}, { stall: { recordAt: T0, mine: { holding, waiting: [], ended: [] }, holders: holding } })), ["running", "runtime_unknown", null, 251]);
	} },

	{ name: "a provider retry that did not start ten minutes after its time, or is far away, wakes main; one that is due soon does not", run: (m) => {
		const at = (now: number, due: number, observedSince = T0) => judged(m, now, { ...STOPPED, observedSince, providerRetry: T0 + due * MIN });
		const near = at(30, 60);
		deepStrictEqual(brief(near), ["waiting", "provider_retry_scheduled", null, 70]);
		deepStrictEqual(brief(at(69.9, 60)).slice(2), [null, 70]);
		const late = at(70, 60);
		deepStrictEqual([...brief(late), late.occurrence], ["waiting", "provider_retry_scheduled", "wake_main", 71, `retry-late:${iso(60)}`]);
		ok(late.note !== near.note && late.alert!.includes(iso(60)), late.alert!);
		deepStrictEqual(brief(at(500, 60, T0 + 495 * MIN)).slice(2), [null, 505], "the gateway came back a moment ago and can start it now");
		const far = at(0, 151);
		deepStrictEqual([...brief(far), far.occurrence, far.note], ["waiting", "provider_retry_scheduled", "wake_main", 1, `retry-far:${iso(151)}`, at(1, 151).note]);
		deepStrictEqual(brief(at(1, 151)).slice(2), [null, 161], "exactly the limit away is not far");
	} },

	guard("a wait for a heavy slot that nobody holds is told once after the longest quiet wait, and blames no other command", (w) => {
		const work = w.work();
		w.turn(work, "waiting_human", { report: "progress" });
		w.queue(12, "test", work.file);
		w.every(1, 149);
		deepStrictEqual([told(w, work), w.verdict(work).next], [[], T0 + 150 * MIN]);
		w.every(150, 200);
		w.at(DAY);
		deepStrictEqual(told(w, work), [[150, "stall_slot_queued"]]);
		const text = w.alertText(work);
		ok(text.includes("150 min") && !text.includes("time limit"), text);
	}),
	{ name: "pair: a wait that began later still explains the quiet, and a slot held past its limit is still named as the cause", run: (m) => {
		const wait = (minute: number) => [{ pid: 2, kind: "test", command: "bun run test:all", startedAt: iso(minute), session: "w.jsonl", root: null }];
		const holder = (deadline: number) => [{ pid: 3, kind: "test", slots: ["test-1"], command: "other", startedAt: iso(0), claimedAt: iso(0), session: "other.jsonl", root: null, inputChangedAt: null, deadline: iso(deadline) }];
		const at = (now: number, since: number, deadline: number) => brief(judged(m, now, STOPPED, { stall: { recordAt: T0, mine: { holding: [], waiting: wait(since), ended: [] }, holders: holder(deadline) } }));
		deepStrictEqual(at(200, 100, 400), ["waiting", "heavy_waiting", null, 250]);
		deepStrictEqual(at(200, 100, 220), ["waiting", "heavy_waiting", null, 221]);
		deepStrictEqual(at(200, 0, 150), ["unresponsive", "stall_slot_blocked", "wake_main", 201]);
	} },
];

const WATCH = "src/work-watch.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: WATCH, anchor: "if (event.type !== \"extension_ui_request\") live.lastActivityAt", lines: 1 },
	{ file: WATCH, anchor: "function engineWaiting({ children, lifecycle }" },
	{ file: WATCH, anchor: "function owed({ live, stall }" },
	{ file: WATCH, anchor: "function unreadAt(live: Live" },
	{ file: WATCH, anchor: "function unread(input: JudgeInput" },
	{ file: WATCH, anchor: "if (owes === \"unread\") {", lines: 8 },
	{ file: WATCH, anchor: "if (now >= limit) return { state: \"queued\"", lines: 1 },
	{ file: WATCH, anchor: "if ((input.openDecisions > 0 || work.status", lines: 11 },
	{ file: WATCH, anchor: "function cardWait({ cards, commands" },
	{ file: WATCH, anchor: "function reportOn(updates: readonly" },
	{ file: WATCH, anchor: "const waitsEnded = cards.filter(", lines: 1 },
	{ file: WATCH, anchor: "let acted = verdict.beside", lines: 1 },
	{ file: WATCH, anchor: "private withCard(work: WorkItem" },
	{ file: "src/store.ts", anchor: "openWorkCards(workId: string)" },
	{ file: WATCH, anchor: "const hungAt = Math.max(", lines: 2 },
	{ file: WATCH, anchor: "if (now < held.next) return held;", lines: 1 },
	{ file: WATCH, anchor: "const far = live.providerRetry - now", lines: 1 },
	{ file: WATCH, anchor: "if (!far && now < lateAt) return waiting;", lines: 1 },
	{ file: WATCH, anchor: "if (now >= unsentAt) return", lines: 1 },
	{ file: WATCH, anchor: "if (waited && (live.ownWaitEndedAt === null", lines: 1 },
	{ file: WATCH, anchor: "private alert(work: WorkItem" },
	{ file: WATCH, anchor: "return `watch:${state === \"waiting\"", lines: 1 },
];
