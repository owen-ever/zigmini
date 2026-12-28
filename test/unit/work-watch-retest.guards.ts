import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { OWN_WAIT_GUARDS } from "./work-watch-holes.guards.ts";
import { guard, load, NOTICE, TERMINAL, type Modules, type Work, type World } from "./work-watch-verdict.guards.ts";

export { load };

// Bugs 668 to 676 (work 29415ff1): the retest of 2.6.2-beta (work 06eaa8a4) found these after the stall watch fixes of bugs 646 to 655.
// The guards run the same world as the bugs 646 to 654 guards: the real Store, watcher, WorkRouter, heavy slot files and session files,
// minute by minute. Each case failed on 2.6.2-beta; each one that must stay silent has a partner that must alert.

/** A work stopped without a report, got the watcher's status request at minute 10 and answered it with a question at 11. */
function askedBack(w: World): { work: Work; card: string } {
	const work = w.work();
	w.turn(work, "waiting_human");
	w.every(1, 10);
	strictEqual(w.requests.length, 1);
	w.clock(11);
	const card = w.ask(work).id;
	w.event(work, "agent_start");
	w.report(work, "question");
	w.line(work, "assistant");
	w.lifecycle(work, "waiting_human");
	w.event(work, "agent_settled");
	w.every(11, 149);
	strictEqual(w.state(work), "waiting_input/decision_pending");
	return { work, card };
}

/** A broken work that ran again after the operator's "keep waiting" at minute 85, then stopped at 120 without a report. */
function ranAfterKeepWaiting(w: World, work: Work, received: boolean): string {
	w.event(work, "agent_start");
	w.event(work, "tool_execution_start", { toolCallId: "t", toolName: "bash" });
	w.every(1, 80);
	deepStrictEqual([w.alerts(work), w.cards(work)], [[[80, "no_activity"]], ["pending"]]);
	w.clock(85);
	const card = w.keepWaiting(work, received);
	w.every(85, 89);
	w.clock(90);
	w.event(work, "tool_execution_end", { toolCallId: "t" });
	w.every(90, 119, (minute) => {
		if (minute % 5 !== 0) return;
		w.line(work, "assistant", { stopReason: "toolUse" });
		w.event(work, "message_end", { message: { role: "assistant", stopReason: "toolUse" } });
	});
	w.clock(120);
	w.lifecycle(work, "waiting_human");
	w.event(work, "agent_settled");
	w.every(120, 124);
	return card;
}

/** A work broken by a model error at minute 5 after its waiting report; while the gateway is away from 20 to 30 its session gets [away]. */
async function brokenThenAway(w: World, away: (work: Work) => void): Promise<Work> {
	const work = await w.connected();
	w.clock(1);
	w.turn(work, "waiting_human", { report: "waiting" });
	await w.settled();
	w.clock(5);
	w.failTurn(work);
	await w.settled();
	w.at(6);
	deepStrictEqual([w.state(work), w.cards(work)], ["broken/model_error", ["pending"]]);
	w.clock(20);
	await w.reconnect({ gateway: true, whileAway: () => {
		away(work);
		w.clock(30);
	} });
	w.at(30);
	return work;
}

/** The engine's wait starts and ends at once: the lifecycle names a background command, or a sub-task runs. */
function waitOnce(w: World, work: Work, source: "lifecycle" | "children"): void {
	if (source === "lifecycle") {
		w.lifecycle(work, "waiting_background", 0, TERMINAL);
		w.lifecycle(work, "waiting_human");
	} else {
		w.children(work, 1);
		w.children(work, 0);
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	...OWN_WAIT_GUARDS,
	guard("bug 668: a status request answered with a question gets its ten minutes from the answer, not a breakdown at once", (w) => {
		const { work, card } = askedBack(w);
		w.every(150, 199);
		w.clock(200);
		w.answer(card);
		w.deliver(card);
		w.every(200, 209);
		deepStrictEqual([w.alerts(work), w.cards(work), w.requests.length], [[], [], 1]);
		w.every(210, 230);
		deepStrictEqual([w.alerts(work), w.cards(work), w.requests.length], [[[210, "status_request_unanswered"]], ["pending"], 1]);
	}),
	guard("bug 668: the same when the receipt of the answer was lost (bug 847), and deleting that card tells nothing twice", (w) => {
		const { work, card } = askedBack(w);
		w.clock(150);
		w.answer(card);
		w.store.transitionDecision(card, w.store.getDecision(card)!.revision, { status: "needs_review", reason: "receipt_unknown" });
		w.every(150, 159);
		deepStrictEqual([w.alerts(work), w.cards(work)], [[], []]);
		w.every(160, 199);
		strictEqual(w.state(work), "waiting_input/decision_pending");
		w.clock(200);
		w.dismiss(card);
		w.every(200, 230);
		deepStrictEqual([w.alerts(work), w.cards(work)], [[[160, "status_request_unanswered"]], ["pending"]]);
	}),
	guard("bug 668: a background command the work started after the status request ends, and the work gets its ten minutes from the end", (w) => {
		const work = w.work();
		w.turn(work, "waiting_human");
		w.every(1, 10);
		w.clock(11);
		w.turn(work, "waiting_background", { background: TERMINAL });
		w.every(11, 39);
		w.clock(40);
		w.lifecycle(work, "waiting_human");
		w.every(40, 49);
		deepStrictEqual([w.alerts(work), w.requests.length], [[], 1]);
		w.every(50, 60);
		deepStrictEqual(w.alerts(work), [[50, "status_request_unanswered"]]);
	}),
	guard("bug 669: main received 'keep waiting' after the work ran again and stopped; the unanswered status request is a new breakage", (w) => {
		const work = w.work();
		const card = ranAfterKeepWaiting(w, work, false);
		w.clock(125);
		w.deliver(card);
		w.every(125, 160);
		deepStrictEqual([w.alerts(work), w.cards(work), w.requests.length], [[[80, "no_activity"], [140, "status_request_unanswered"]], ["delivered", "pending"], 1]);
	}),
	guard("bug 669: the work ran again after 'keep waiting', then the gateway restarted; the unanswered status request is a new breakage", async (w) => {
		const work = await w.connected();
		ranAfterKeepWaiting(w, work, true);
		// The router read the work after its turn, as the real one does, so the reconnect's read finds none of the replies, and the work
		// it already saw stopped is not a turn the reconnect cut: it is asked ten minutes after the reconnect.
		await w.read(work);
		w.clock(125);
		await w.reconnect({ gateway: true });
		w.every(125, 160);
		deepStrictEqual([w.alerts(work), w.cards(work), w.requests.length], [[[80, "no_activity"], [145, "status_request_unanswered"]], ["delivered", "pending"], 1]);
	}),
	guard("bug 669 pair: main received 'keep waiting' at once, the same run and stop alerts the same", (w) => {
		const work = w.work();
		ranAfterKeepWaiting(w, work, true);
		w.every(125, 160);
		deepStrictEqual([w.alerts(work), w.cards(work), w.requests.length], [[[80, "no_activity"], [140, "status_request_unanswered"]], ["delivered", "pending"], 1]);
	}),
	guard("bug 670: a work that replied while the gateway was away closes its broken card as recovered", async (w) => {
		const work = await brokenThenAway(w, (each) => w.line(each, "assistant", { stopReason: "stop" }));
		deepStrictEqual([w.state(work), w.cards(work), w.alerts(work)], ["waiting/reported_waiting", ["work_broken_recovered"], [[5, "model_error"]]]);
	}),
	guard("bug 670 pair: an aborted reply written while the gateway was away is no recovery: it can be the cut of the run that broke", async (w) => {
		const work = await brokenThenAway(w, (each) => w.line(each, "assistant", { stopReason: "aborted", errorMessage: "aborted" }));
		w.every(30, 60);
		deepStrictEqual(w.cards(work), ["pending"]);
	}),
	guard("bug 670 pair: a command written while the gateway was away is no recovery either", async (w) => {
		const work = await brokenThenAway(w, (each) => w.line(each, "user"));
		w.every(30, 60);
		deepStrictEqual([w.state(work), w.cards(work)], ["broken/model_error", ["pending"]]);
	}),
	guard("bug 671: an answer sent after a gateway restart keeps the work waiting for input until the work receives it", async (w) => {
		const work = await w.connected();
		w.clock(1);
		const card = w.ask(work).id;
		w.event(work, "agent_start");
		w.report(work, "question");
		w.line(work, "assistant");
		w.lifecycle(work, "waiting_human");
		w.event(work, "agent_settled");
		await w.settled();
		w.clock(5);
		await w.reconnect({ gateway: true });
		w.every(5, 99);
		w.clock(100);
		w.answer(card);
		w.every(100, 130);
		deepStrictEqual([w.state(work), w.requests], ["waiting_input/decision_pending", []]);
		w.clock(131);
		w.deliver(card);
		w.every(131, 140);
		deepStrictEqual(w.requests, []);
		w.at(141);
		strictEqual(w.requests.length, 1);
	}),
	guard("bug 672: a notice still to be sent when the engine comes back after twelve minutes is sent, and main is not told", async (w) => {
		const work = await w.connected();
		w.turn(work, "waiting_human");
		await w.settled();
		w.clock(1);
		const notice = w.send(work, NOTICE, "refused");
		w.clock(2);
		await w.reconnect({ whileAway: () => w.clock(14) });
		w.every(14, 30);
		deepStrictEqual([w.store.getWorkCommand(notice)!.delivery, w.alerts(work).filter(([, reason]) => reason === "stall_unconfirmed")], ["accepted", []]);
		strictEqual(w.requests.length, 1);
	}),
	guard("bug 671 pair: a work that runs on while its optional question is open is cut off by a disconnect, so it is asked at once", async (w) => {
		const work = await w.connected();
		w.clock(1);
		w.ask(work);
		w.event(work, "agent_start");
		await w.settled();
		strictEqual(w.store.getWork(work.id)!.status, "running");
		w.clock(5);
		await w.reconnect({ gateway: true });
		const stored = w.store.getWork(work.id)!;
		deepStrictEqual([stored.status, stored.statusReason], ["unknown", "omo_disconnected"]);
	}),
	guard("bug 672 pair: a notice whose receipt is unknown since before a long break is told right after the engine comes back", async (w) => {
		const work = await w.connected();
		w.turn(work, "waiting_human");
		await w.settled();
		w.clock(1);
		w.send(work, NOTICE, "unknown");
		w.clock(2);
		await w.reconnect({ whileAway: () => w.clock(14) });
		w.every(14, 30);
		deepStrictEqual([w.alerts(work), w.requests], [[[14, "stall_unconfirmed"]], []]);
	}),
	guard("bug 673: an engine wait that starts and ends again and again with no record wakes main ten minutes after the first end", (w) => {
		const works = (["lifecycle", "children"] as const).map((source) => ({ source, work: w.work(`work-${source}`) }));
		for (const { work } of works) w.turn(work, "waiting_human", { report: "progress" });
		w.every(1, 60, (minute) => {
			if (minute % 9 === 0) for (const { source, work } of works) waitOnce(w, work, source);
		});
		for (const { work } of works) deepStrictEqual(w.alerts(work), [[19, "stall_stopped"]]);
	}),
	guard("bug 673 pair: a work that left a record after the first wait gets its ten minutes again from the next end", (w) => {
		const work = w.work();
		w.turn(work, "waiting_human", { report: "progress" });
		w.every(1, 34, (minute) => {
			if (minute === 9 || minute === 25) waitOnce(w, work, "lifecycle");
			if (minute === 15) w.line(work, "assistant");
		});
		deepStrictEqual(w.alerts(work), []);
		w.every(35, 60);
		deepStrictEqual(w.alerts(work), [[35, "stall_stopped"]]);
	}),
	guard("bug 673 pair: a record at the very minute a wait ends counts as the work waking, so the next end gives its ten minutes again", (w) => {
		const work = w.work();
		w.turn(work, "waiting_background", { report: "progress", background: TERMINAL });
		w.every(1, 21, (minute) => {
			if (minute === 5) { w.line(work, "assistant"); w.lifecycle(work, "waiting_human"); }
			if (minute === 12) waitOnce(w, work, "lifecycle");
		});
		deepStrictEqual(w.alerts(work), []);
		w.every(22, 40);
		deepStrictEqual(w.alerts(work), [[22, "stall_stopped"]]);
	}),
	guard("bug 673: heavy commands of a sub-task do not hold off the breakdown of its parent's quiet run", (w) => {
		const work = w.work();
		w.event(work, "agent_start");
		w.every(1, 60, (minute) => {
			if (minute % 40 === 1) w.hold(100 + minute, "test", { session: "child.jsonl", root: work.sid });
			if (minute % 40 === 30) w.end(100 + minute - 29);
		});
		deepStrictEqual([w.alerts(work), w.cards(work)], [[[30, "no_activity"]], ["pending"]]);
	}),
	guard("bug 673 pair: a parent inside a tool call may wait for its sub-task, so the sub-task's heavy command still explains the quiet", (w) => {
		const work = w.work();
		w.event(work, "agent_start");
		w.event(work, "tool_execution_start", { toolCallId: "t", toolName: "task" });
		w.every(1, 100, (minute) => {
			if (minute === 1) w.hold(101, "test", { session: "child.jsonl", root: work.sid });
			if (minute === 30) w.end(101);
		});
		deepStrictEqual([w.state(work), w.alerts(work)], ["unresponsive/no_activity", []]);
		w.every(101, 110);
		deepStrictEqual(w.alerts(work), [[110, "no_activity"]]);
	}),
	guard("bug 675: a git guard card that a recheck closes as expired ends the work's wait for input, so its stop is judged", (w) => {
		const work = w.work();
		const card = w.store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath: work.path,
			sourceRequestId: crypto.randomUUID(), method: "select", required: true, bindingState: "unknown", payload: { gitGuard: true, title: "git", options: ["proceed"] } });
		w.event(work, "agent_start");
		let refused = "";
		try {
			w.store.recordWorkUpdate(work.id, { sourceKey: crypto.randomUUID(), kind: "completed", commandSeq: 1, summary: "done", details: {} });
		} catch (error) {
			refused = (error as { code: string }).code;
		}
		strictEqual(refused, "required_decisions_pending");
		w.line(work, "assistant");
		w.lifecycle(work, "waiting_human");
		w.event(work, "agent_settled");
		w.every(1, 4);
		w.clock(5);
		w.store.claimDecision(card.id, { mode: "recheck", expectedRevision: w.store.getDecision(card.id)!.revision, submissionId: crypto.randomUUID() });
		deepStrictEqual([w.store.getDecision(card.id)!.reason, w.store.getWork(work.id)!.status], ["git_guard_expired", "running"]);
		w.every(5, 14);
		strictEqual(w.requests.length, 0);
		w.at(15);
		strictEqual(w.requests.length, 1);
	}),
	guard("bug 676: a command that waits behind a notice whose receipt is unknown wakes main once, ten minutes after it was made", (w) => {
		const work = w.work();
		w.turn(work, "waiting_human");
		w.clock(1);
		const notice = w.send(work, NOTICE, "unknown");
		w.clock(2);
		const answer = w.store.addWorkCommand(work.id, { kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: work.path,
			payload: { decision_id: crypto.randomUUID(), decision_operation: "answer", instructions: "the operator's answer" } });
		strictEqual(answer.delivery, "pending");
		w.every(2, 11);
		deepStrictEqual(w.alerts(work), []);
		w.every(12, 60);
		w.at(1440);
		deepStrictEqual([w.alerts(work), w.requests], [[[12, "stall_unconfirmed"]], []]);
		const { evidence } = w.store["listWorkUpdates"](work.id).find((update) => update.sourceKey.startsWith("watch:stall:"))!.details as { evidence: Record<string, unknown> };
		deepStrictEqual([evidence.unconfirmed, evidence.blocked], [
			{ command_seq: w.store.getWorkCommand(notice)!.seq, delivery: "unknown", error: "ack_timeout" }, { command_seq: answer.seq, delivery: "pending" }]);
	}),
	guard("bug 676 pair: a command behind a confirmed notice only waits to be sent", (w) => {
		const work = w.work();
		w.turn(work, "waiting_human");
		w.clock(1);
		w.send(work, NOTICE);
		w.store.addWorkCommand(work.id, { kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: work.path, payload: { instructions: "next" } });
		w.every(2, 60);
		deepStrictEqual([w.state(work), w.alerts(work)], ["running/command_sending", []]);
	}),
	guard("bug 676 pair: a command behind one that is still to be sent, or being sent, only waits for it: neither blocks it for good", (w) => {
		// Bug 779: a confirmed notice is no longer among the judged commands (bug 733), so only an unsettled one shows whether its receipt counts.
		for (const delivery of ["pending", "sending"] as const) {
			w.clock(0);
			const work = w.work(`work-${delivery}`);
			w.turn(work, "waiting_human");
			w.clock(1);
			w.store.setWorkCommandDelivery(w.send(work, NOTICE, "in flight"), delivery);
			w.store.addWorkCommand(work.id, { kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: work.path, payload: { instructions: "next" } });
			w.every(2, 60);
			deepStrictEqual([w.state(work), w.alerts(work)], ["running/command_sending", []]);
		}
	}),
];

const WATCH = "src/work-watch.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: WATCH, anchor: "function confirmFrom(command: WorkCommand" },
	{ file: WATCH, anchor: ": blocked && unconfirmed ? say(WHY_BLOCKED", lines: 1 },
	{ file: WATCH, anchor: "const inTool = tools.length > 0", lines: 1 },
	{ file: WATCH, anchor: "const heavy = inTool ? input.stall", lines: 1 },
	{ file: WATCH, anchor: "const blocker = command.kind === \"cancel\"", lines: 4 },
	{ file: WATCH, anchor: "const at = Math.max(stoppedAt, Date.parse(command.acceptedAt ?? command.createdAt), waitEnd(input));", lines: 1 },
	{ file: WATCH, anchor: "const wakeAt = Math.max(requestAt, confirmFrom(unconfirmed, live)", lines: 1 },
	{ file: "src/engine/session-activity.ts", anchor: "export function modelReplyAt(line: string)" },
	{ file: WATCH, anchor: "if ((this.replies.lastActivityAt(work.sessionPath) ?? -Infinity) > since) return true;", lines: 1 },
	{ file: WATCH, anchor: "private waitEnded(workId: string" },
	{ file: "src/store.ts", anchor: "if (!live) this.endInputWait(decision.workId", lines: 1 },
	{ file: "src/work.ts", anchor: "if (work.status !== \"waiting_input\" || this.store.unresolvedWorkDecisions", lines: 1 },
];
