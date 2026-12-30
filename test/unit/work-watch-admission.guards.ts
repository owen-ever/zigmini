import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { rmSync } from "node:fs";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { guard, load, MIN, NOTICE, T0, type Modules, type Work, type World } from "./work-watch-verdict.guards.ts";

export { load };

// Bug 791: a command whose session cannot be opened stays pending with the error, and every later command waits behind it. The card must
// show that failure and why, and main hears of it once. Same world as the other work watcher guards: the real Store, watcher and
// WorkRouter, minute by minute; only the engine's answer to open_session is not real.

const FAILED = "unresponsive/command_admission_failed";
const COOPERATIVE = { reason: "stop", mode: "cooperative" };
const NEXT = { instructions: "next" };

/** A connected work that reported that it waits, whose session then left the engine: the next command has to open it again. */
async function parked(w: World, name?: string): Promise<Work> {
	w.engine.refusal = null;
	const work = await w.connected(name);
	w.turn(work, "waiting_human", { report: "waiting" });
	await w.settled();
	await w.read(work);
	leave(w, work);
	return work;
}
const leave = (w: World, work: Work) => w.event(work, "session_closed", { reason: "handoff_parked" });
const refuse = (w: World, m: Modules, code: string, data?: unknown) => { w.engine.refusal = new m.client.OmoCommandError("open_session", code, data); };

const add = (w: World, work: Work, payload: Record<string, unknown> = NEXT, kind: "instruct" | "cancel" = "instruct") =>
	w.store.addWorkCommand(work.id, { kind, requestKey: crypto.randomUUID(), sourceSessionPath: work.path, payload });
async function send(w: World, work: Work, payload?: Record<string, unknown>, kind?: "instruct" | "cancel") {
	const command = add(w, work, payload, kind);
	await w.dispatch(work);
	return command;
}
const delivery = (w: World, id: string) => w.store.getWorkCommand(id)!.delivery;

/** What main was told of the work: the minute, the reason (reconcile alerts have none of their own) and the command. */
const told = (w: World, work: Work) => w.store["listWorkUpdates"](work.id).filter((update) => (update.details as { source?: unknown } | null)?.source === "watcher")
	.map((update) => [(Date.parse(update.receivedAt) - T0) / MIN, update.sourceKey.startsWith("reconcile:") ? "reconcile" : (update.details as { reason: string }).reason, update.commandSeq]);

export const GUARDS: readonly Guard<Modules>[] = [
	guard("the card shows the failed command, whatever waits behind it", async (w, m) => {
		const behind: readonly (readonly [Record<string, unknown>, "instruct" | "cancel"] | null)[] = [null, [NEXT, "instruct"], [NOTICE, "instruct"], [COOPERATIVE, "cancel"]];
		for (const [index, next] of behind.entries()) {
			w.clock(0);
			const work = await parked(w, `work-${index}`);
			refuse(w, m, "host_memory_pressure");
			w.clock(1);
			const failed = await send(w, work);
			const later = next && await send(w, work, ...next);
			w.at(2);
			deepStrictEqual([w.state(work), w.verdict(work).stopped, delivery(w, failed.id), later && delivery(w, later.id)], [FAILED, true, "pending", later && "pending"], `case ${index}`);
		}
	}),
	guard("the card shows a merge notice that failed when an instruction waits behind it", async (w, m) => {
		const work = await parked(w);
		refuse(w, m, "host_memory_pressure");
		await send(w, work, NOTICE);
		await send(w, work);
		w.at(1);
		strictEqual(w.state(work), FAILED);
	}),
	guard("the note says why: words for the refusals that pass, the shortened error for any other", async (w, m) => {
		const notes = new Map<string, string>();
		const long = `session_open_failed ${"x".repeat(400)}`;
		for (const [index, code] of ["host_memory_pressure", "session_closing", long].entries()) {
			const work = await parked(w, `work-${index}`);
			refuse(w, m, code);
			await send(w, work);
			notes.set(code, w.verdict(work).note!);
		}
		strictEqual(new Set(notes.values()).size, 3);
		for (const code of ["host_memory_pressure", "session_closing"]) ok(!notes.get(code)!.includes(code), code);
		ok(notes.get(long)!.includes("session_open_failed xxx") && notes.get(long)!.length < 200, notes.get(long)!);
	}),
	guard("when the resend succeeds the card is normal again, main is not told, and the next failure gets its own ten minutes", async (w, m) => {
		const work = await parked(w);
		refuse(w, m, "host_memory_pressure");
		w.clock(1);
		const [first, second] = [await send(w, work), await send(w, work)];
		w.every(1, 9);
		strictEqual(w.state(work), FAILED);
		w.engine.refusal = null;
		await w.dispatch(work);
		deepStrictEqual([delivery(w, first.id), delivery(w, second.id), w.state(work)], ["accepted", "accepted", "unknown/stopped"]);
		w.at(10);
		leave(w, work);
		refuse(w, m, "host_memory_pressure");
		w.clock(12);
		const third = await send(w, work);
		w.every(12, 21);
		deepStrictEqual(told(w, work), []);
		w.every(22, 40);
		deepStrictEqual(told(w, work), [[22, "command_admission_failed", third.seq]]);
	}),
	guard("the ten minutes count from the first failure, not from when the command was made, and the next judgement is due then", async (w, m) => {
		const work = await parked(w);
		w.clock(1);
		const command = add(w, work);
		w.every(1, 59);
		strictEqual(w.state(work), "running/command_sending");
		refuse(w, m, "host_memory_pressure");
		w.clock(60);
		await w.dispatch(work);
		w.every(60, 69, (minute) => {
			// Tried again and again, it fails each time: that is one failure.
			if (minute === 65) add(w, work);
		});
		await w.dispatch(work);
		deepStrictEqual([told(w, work), w.verdict(work).next], [[], T0 + 70 * MIN]);
		w.clock(70);
		const due = w.verdict(work);
		deepStrictEqual([due.action, due.next > T0 + 70 * MIN, Number.isFinite(due.next)], ["wake_main", true, true]);
		w.every(70, 200);
		deepStrictEqual([told(w, work), w.state(work), w.verdict(work).action], [[[70, "command_admission_failed", command.seq]], FAILED, undefined]);
	}),
	guard("a command that is sent and comes back between its failures keeps the time of the first one", async (w) => {
		const work = w.work();
		w.turn(work, "waiting_human", { report: "waiting" });
		w.clock(1);
		const command = add(w, work);
		add(w, work);
		const fail = () => w.store.setWorkCommandDelivery(command.id, "pending", { error: "host_memory_pressure" });
		fail();
		w.every(1, 4);
		w.clock(5);
		w.store.setWorkCommandDelivery(command.id, "sending");
		w.at(5);
		strictEqual(w.state(work), "running/command_sending");
		w.clock(6);
		fail();
		w.every(6, 30);
		deepStrictEqual(told(w, work), [[11, "command_admission_failed", command.seq]]);
	}),
	guard("the wait for a running summary is another verdict, and its time does not count for a failure after it", (w, m) => {
		const work = w.work();
		w.turn(work, "waiting_human", { report: "waiting" });
		w.clock(1);
		const command = add(w, work);
		w.store.setWorkCommandDelivery(command.id, "pending", { error: m.client.COMPACTION_RUNNING_REFUSAL });
		w.every(1, 8);
		strictEqual(w.state(work), "waiting/compaction_running");
		w.clock(9);
		w.store.setWorkCommandDelivery(command.id, "pending", { error: "host_memory_pressure" });
		w.every(9, 18);
		deepStrictEqual([w.state(work), told(w, work)], [FAILED, []]);
		w.at(19);
		deepStrictEqual(told(w, work), [[19, "command_admission_failed", command.seq]]);
	}),
	guard("one notice per stuck command: not again behind a newer command, after a reconnect or after a restart, also without a session file", async (w, m) => {
		const work = await parked(w);
		rmSync(work.path);
		refuse(w, m, "host_memory_pressure");
		w.clock(1);
		const stuck = await send(w, work);
		w.every(1, 15);
		const once = [[11, "command_admission_failed", stuck.seq]];
		deepStrictEqual(told(w, work), once);
		await send(w, work);
		w.every(16, 40);
		for (const [minute, gateway] of [[41, false], [81, true]] as const) {
			w.clock(minute);
			await w.reconnect({ gateway });
			await w.dispatch(work);
			w.every(minute, minute + 30);
			deepStrictEqual([w.state(work), told(w, work)], [FAILED, once]);
		}
		// Everything goes through, and then another command fails: that is a new failure.
		w.engine.refusal = null;
		w.clock(120);
		await w.dispatch(work);
		strictEqual(delivery(w, stuck.id), "accepted");
		leave(w, work);
		refuse(w, m, "session_closing");
		const other = await send(w, work);
		w.every(120, 160);
		deepStrictEqual(told(w, work), [...once, [130, "command_admission_failed", other.seq]]);
	}),
	guard("a failure that began before a gateway restart is told ten minutes after it at the latest", async (w, m) => {
		const work = await parked(w);
		refuse(w, m, "host_memory_pressure");
		w.clock(1);
		const stuck = await send(w, work);
		w.every(1, 6);
		w.clock(7);
		await w.reconnect({ gateway: true });
		w.every(7, 40);
		deepStrictEqual(told(w, work), [[17, "command_admission_failed", stuck.seq]]);
	}),
	guard("a refusal reconcile told main about gets no second notice, also when the alert names the command behind the failed one", async (w, m) => {
		const alone = await parked(w, "alone");
		refuse(w, m, "session_open_failed");
		w.clock(1);
		const hard = await send(w, alone);
		w.every(1, 40);
		deepStrictEqual([told(w, alone), w.state(alone)], [[[1, "reconcile", hard.seq]], FAILED]);

		w.clock(40);
		const behind = await parked(w, "behind");
		refuse(w, m, "host_memory_pressure");
		await send(w, behind);
		w.at(40);
		refuse(w, m, "session_open_failed");
		w.clock(41);
		const later = await send(w, behind);
		w.every(41, 80);
		deepStrictEqual([told(w, behind), w.state(behind)], [[[41, "reconcile", later.seq]], FAILED]);
	}),
	guard("a work whose state was never read gets no second notice when reconcile asked main about its command", (w, m) => {
		const [asked, silent] = [w.work("asked"), w.work("silent")];
		const { id, seq } = w.store.latestWorkCommand(asked.id)!;
		const [reason] = Object.keys(m.watch.RECONCILE_CONFIRM_SUMMARIES);
		w.store.recordWatchAlert(asked.id, { sourceKey: `reconcile:${reason}:${id}`, commandSeq: seq, summary: "fixture", details: { source: "watcher" } });
		w.every(1, 200);
		deepStrictEqual([told(w, asked), told(w, silent)], [[[0, "reconcile", 1]], [[150, "runtime_unknown", 1]]]);
	}),
	guard("pair: a refusal for good that reconcile keeps to itself, because the child tasks are unknown, is told by the watcher", async (w, m) => {
		const work = await parked(w);
		refuse(w, m, "session_open_failed");
		w.clock(1);
		await w.reconnect({ gateway: true });
		const command = await send(w, work);
		w.every(1, 40);
		deepStrictEqual(told(w, work), [[11, "command_admission_failed", command.seq]]);
	}),
	guard("a failed merge notice main was told of (bug 648) is not told again when a command waits behind it", (w) => {
		const work = w.work();
		w.turn(work, "waiting_human");
		w.clock(1);
		w.send(work, NOTICE, "refused");
		w.every(1, 20);
		deepStrictEqual(told(w, work).map(([minute, reason]) => [minute, reason]), [[11, "stall_unconfirmed"]]);
		w.clock(21);
		add(w, work);
		w.every(21, 60);
		deepStrictEqual([w.state(work), told(w, work).length], [FAILED, 1]);
	}),
	guard("a cancel that fails is told although a command whose receipt is unknown stands before it", (w) => {
		const work = w.work();
		w.turn(work, "waiting_human", { report: "waiting" });
		w.clock(1);
		w.send(work, NEXT, "unknown");
		const cancel = add(w, work, COOPERATIVE, "cancel");
		w.store.setWorkCommandDelivery(cancel.id, "pending", { error: "session_closing" });
		w.every(1, 40);
		deepStrictEqual([w.state(work), told(w, work)], [FAILED, [[11, "command_admission_failed", cancel.seq]]]);
	}),
	guard("pair: a notice whose receipt is unknown is no failed open, so main still hears of it once per quiet period", (w) => {
		const work = w.work();
		w.turn(work, "waiting_human");
		w.clock(1);
		w.send(work, NOTICE, "unknown");
		w.every(1, 19);
		w.clock(20);
		w.turn(work, "waiting_human");
		w.every(20, 50);
		deepStrictEqual(told(w, work).map(([minute, reason]) => [minute, reason]), [[11, "stall_unconfirmed"], [30, "stall_unconfirmed"]]);
	}),
	guard("the notice names the command, the cause and the time of the first failure", async (w, m) => {
		const work = await parked(w);
		refuse(w, m, "session_open_failed_791");
		w.clock(1);
		await w.reconnect({ gateway: true });
		w.clock(2);
		const command = await send(w, work);
		await send(w, work);
		w.every(2, 12);
		const update = w.store["listWorkUpdates"](work.id).find((one) => (one.details as { reason?: unknown } | null)?.reason === "command_admission_failed")!;
		for (const fact of [String(command.seq), "session_open_failed_791", new Date(T0 + 2 * MIN).toISOString()]) ok(update.summary.includes(fact), `${fact}: ${update.summary}`);
		deepStrictEqual((update.details as { evidence: unknown }).evidence,
			{ signal: "command_admission_failed", command_seq: command.seq, error: "session_open_failed_791", since: new Date(T0 + 2 * MIN).toISOString() });
	}),
];

const WATCH = "src/work-watch.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: WATCH, anchor: "const CONFIRM_REASONS =", lines: 1 },
	{ file: WATCH, anchor: "function admissionFailed(command: WorkCommand)" },
	{ file: WATCH, anchor: "function stuckKey(workId: string" },
	{ file: WATCH, anchor: "...(unconfirmed && admissionFailed(unconfirmed)", lines: 1 },
	{ file: WATCH, anchor: "const stuck = command.delivery === \"pending\" ? commands.find(", lines: 1 },
	{ file: WATCH, anchor: "if (stuck) {" },
	{ file: WATCH, anchor: "told: this.told(work.id, commands),", lines: 1 },
	{ file: WATCH, anchor: "private told(workId: string" },
	{ file: WATCH, anchor: "private seeStuck(workId: string" },
	{ file: WATCH, anchor: "this.seeStuck(work.id, now);", lines: 1 },
	{ file: WATCH, anchor: "const command = verdict.stuck ?? this.store.latestWorkCommand", lines: 1 },
	{ file: WATCH, anchor: "verdict.stuck ? stuckKey(work.id, verdict.stuck.id) : this.alertKey(", lines: 1 },
];
