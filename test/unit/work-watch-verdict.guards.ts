import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type * as SlotsModule from "../../src/heavy-slots.ts";
import type * as ClientModule from "../../src/omo/client.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as WatchModule from "../../src/work-watch.ts";
import type * as RecoveryModule from "../../src/work-recovery.ts";
import type * as RouterModule from "../../src/work.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bugs 646 to 652, 654 and 663 (work 05b9b046): what the work watcher says about a work, minute by minute, through the real Store, watcher,
// WorkRouter, heavy slot files and session files. The older guards fed judge() values chosen by hand, and these bugs sat between them.
// Each case that must stay silent has a partner that must alert (docs/work-watcher-design.md section 5.2).
export interface Modules {
	readonly client: typeof ClientModule;
	readonly store: typeof StoreModule;
	readonly watch: typeof WatchModule;
	readonly slots: typeof SlotsModule;
	readonly router: typeof RouterModule;
	readonly recovery: typeof RecoveryModule;
}

export const T0 = Date.parse("2026-12-21T00:00:00.000Z");
export const MIN = 60_000;
const RealDate = Date;

/** The store, the slot reader and the watcher all read the wall clock, so the whole case runs on one fake one. */
function fakeClock() {
	let now = T0;
	class FakeDate extends RealDate {
		constructor(...args: [] | [string | number | Date]) {
			if (args.length === 0) super(now); else super(args[0]);
		}
		static override now(): number { return now; }
	}
	globalThis.Date = FakeDate as DateConstructor;
	return { now: () => now, at: (minute: number) => { now = T0 + minute * MIN; }, restore: () => { globalThis.Date = RealDate; } };
}

export interface Work { readonly id: string; readonly path: string; readonly file: string; readonly sid: string }
type Background = readonly { readonly source: string; readonly activeCount: number }[];
export const TERMINAL: Background = [{ source: "terminal", activeCount: 1 }];

/** The engine side of the real WorkRouter: one state for every session, and the entries each session file holds. */
class Engine {
	currentStatus: "connecting" | "ready" = "connecting";
	streaming = false;
	lifecycle = "waiting_human";
	/** Bug 791: what every open_session is refused with, until it is null again. */
	refusal: Error | null = null;
	readonly entries = new Map<string, { id: string; type: string; timestamp: string; message?: unknown }[]>();
	send(): void {}
	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		const file = basename(String(params.sessionPath ?? params.sessionId));
		const state = { sessionId: `durable-${file}`, isStreaming: this.streaming, lifecycle: { state: this.lifecycle, waitingOn: { children: 0, background: [] } } };
		if (type === "open_session" && this.refusal) throw this.refusal;
		switch (type) {
			case "open_session": return { sessionId: file, state };
			case "get_state": return state;
			case "get_entries": {
				const all = this.entries.get(file) ?? [];
				return { entries: params.since === undefined ? all : all.slice(all.findIndex((entry) => entry.id === params.since) + 1) };
			}
			case "extension_request": return { tasks: [] };
			default: return {};
		}
	}
}

export function world(m: Modules) {
	const clock = fakeClock();
	const home = mkdtempSync(join(tmpdir(), "zgw-watch-verdict-"));
	const slotDir = join(home, "heavy-slots");
	const sessions = join(home, "sessions");
	mkdirSync(slotDir);
	mkdirSync(sessions);
	const store = new m.store.Store(join(home, "data"));
	store.createConversation("main", "main");
	store.setThread("main", join(sessions, "main.jsonl"));
	const alive = new Set<number>();
	const runs = new Map<number, { info: SlotsModule.SlotInfo; limitMs: number; dirs: string[] }>();
	const requests: string[] = [];
	let woken = 0;
	const makeWatcher = () => new m.watch.WorkWatcher(store, {
		// The request goes out as the router sends it: a command of the work, which the engine confirms at once.
		requestStatus(workId, requestKey, instructions) {
			requests.push(requestKey);
			const command = store.addWorkCommand(workId, { kind: "instruct", requestKey, sourceSessionPath: store.getWork(workId)!.sessionPath,
				payload: { instructions, watcher: "status_request" } });
			store.setWorkCommandDelivery(command.id, "accepted");
		},
		alerted() { woken++; }, changed() {},
		heavySlots: () => m.slots.readHeavySlots(slotDir, (pid) => alive.has(pid), clock.now()),
	}, m.watch.DEFAULT_WATCH);
	let watcher = makeWatcher();
	watcher.beginObserving();
	watcher.resume();
	let router: RouterModule.WorkRouter | null = null;
	const engine = new Engine();
	const iso = () => new Date().toISOString();
	const w = {
		store, requests, engine,
		get woken() { return woken; },
		work(name = "work-1"): Work {
			const path = join(sessions, `${name}.jsonl`);
			writeFileSync(path, `${JSON.stringify({ type: "session", id: `sid-${name}`, timestamp: iso() })}\n`);
			const { work, command } = store.createWork({ ownerConv: "main", title: name, goal: "g", cwd: "/work", sessionPath: path,
				requestKey: `start-${name}`, sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "do" } });
			store.setWorkCommandDelivery(command.id, "accepted");
			const made = { id: work.id, path, file: `${name}.jsonl`, sid: `sid-${name}` };
			w.line(made, "user");
			return made;
		},
		/** A message line of the session file, which is what the watcher counts as the work's activity, and the engine's copy of it. */
		line(work: Work, role: string, fields: Record<string, unknown> = {}) {
			const entry = { type: "message", id: crypto.randomUUID(), timestamp: iso(), message: { role, content: [], ...fields } };
			appendFileSync(work.path, `${JSON.stringify(entry)}\n`);
			engine.entries.set(work.file, [...(engine.entries.get(work.file) ?? []), entry]);
		},
		/** A line the engine writes by itself, which is no message. */
		customLine(work: Work, customType: string) {
			engine.entries.set(work.file, [...(engine.entries.get(work.file) ?? []), { type: "custom", id: crypto.randomUUID(), timestamp: iso() }]);
			appendFileSync(work.path, `${JSON.stringify({ type: "custom", customType, id: crypto.randomUUID(), timestamp: iso(), data: {} })}\n`);
		},
		event(work: Work, type: string, fields: Record<string, unknown> = {}) {
			const event = { type, sessionId: work.file, ...fields } as OmoEvent;
			if (router) router.onEvent(event); else watcher.observe(work.id, event);
		},
		lifecycle: (work: Work, state: string, children = 0, background: Background = []) =>
			w.event(work, "session_lifecycle", { lifecycle: { state, waitingOn: { children, background } } }),
		children: (work: Work, running: number) => w.event(work, "extension_event", { name: "omo.task.updated",
			data: { tasks: Array.from({ length: running }, (_, i) => ({ task_id: `st_${i}`, status: "running" })) } }),
		report(work: Work, kind: "progress" | "waiting" | "question", seq = store["listWorkCommands"](work.id).at(-1)!.seq) {
			store.recordWorkUpdate(work.id, { sourceKey: crypto.randomUUID(), kind, commandSeq: seq, summary: kind, details: {} });
		},
		/** One turn in the engine's order: it starts, reports, writes its last reply, and settles in [state]. */
		turn(work: Work, state: string, o: { report?: "progress" | "waiting"; children?: number; background?: Background } = {}) {
			w.event(work, "agent_start");
			if (o.report) w.report(work, o.report);
			if (o.children !== undefined) w.children(work, o.children);
			w.line(work, "assistant");
			w.event(work, "message_end", { message: { role: "assistant", stopReason: "stop" } });
			w.lifecycle(work, state, o.children ?? 0, o.background ?? []);
			w.event(work, "agent_settled");
		},
		/** The turn ends on a model error and the engine does not retry it. */
		failTurn(work: Work, failure: Record<string, unknown> = { stopReason: "error", errorMessage: "overloaded" }) {
			w.event(work, "agent_start");
			w.line(work, "assistant", failure);
			w.event(work, "message_end", { message: { role: "assistant", ...failure } });
			w.stopFailed(work);
		},
		stopFailed(work: Work) {
			w.lifecycle(work, "failed");
			w.event(work, "agent_settled");
			w.event(work, "agent_idle");
		},
		/** A heavy command takes its slots now, with the files host/heavy-slot.ts writes; [root] marks a sub-task's command. */
		hold(pid: number, kind: SlotsModule.Kind, by: { session: string; root?: string }, limitMs = m.slots.HEAVY_LIMIT_MS[kind]) {
			const info: SlotsModule.SlotInfo = { v: 1, kind, command: "bun run test:all", startedAt: iso(), session: by.session, ...(by.root ? { root: by.root } : {}) };
			const dirs = [`${kind}-1`, "total-1"].map((slot) => join(slotDir, slot));
			for (const dir of dirs) {
				mkdirSync(dir);
				writeFileSync(join(dir, "pid"), `${pid}\n`);
				writeFileSync(join(dir, m.slots.SLOT_INFO_FILE), JSON.stringify(info));
				writeFileSync(join(dir, m.slots.SLOT_RUN_FILE), JSON.stringify(m.slots.slotRun(limitMs, new Date())));
			}
			runs.set(pid, { info, limitMs, dirs });
			alive.add(pid);
		},
		end(pid: number) {
			const { info, limitMs, dirs } = runs.get(pid)!;
			writeFileSync(join(slotDir, m.slots.endRecordName(info.startedAt, pid)),
				JSON.stringify({ ...info, endedAt: iso(), exitCode: 0, signal: null, timedOut: false, limitMs }));
			for (const dir of dirs) rmSync(dir, { recursive: true });
			alive.delete(pid);
		},
		/** A command that waits for a slot of [kind]. */
		queue(pid: number, kind: SlotsModule.Kind, session: string) {
			writeFileSync(join(slotDir, `.wait-${pid}.json`), JSON.stringify({ v: 1, kind, command: "bun run test:all", startedAt: iso(), session }));
			alive.add(pid);
		},
		send(work: Work, payload: Record<string, unknown>, delivery: "accepted" | "unknown" | "refused" | "in flight" = "accepted") {
			const { id } = store.addWorkCommand(work.id, { kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: work.path, payload });
			if (delivery === "accepted") store.setWorkCommandDelivery(id, "accepted");
			else if (delivery === "refused") store.setWorkCommandDelivery(id, "pending", { error: "session_open_failed" });
			else if (delivery === "unknown") {
				store.setWorkCommandDelivery(id, "sending");
				store.setWorkCommandDelivery(id, "unknown", { error: "ack_timeout" });
			}
			return id;
		},
		ask(work: Work) {
			return store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath: work.path, sourceRequestId: crypto.randomUUID(),
				method: "question", bindingState: "live", payload: { questions: [{ id: "q", header: "H", question: "A or B?", multiSelect: false,
					options: [{ label: "A", description: "a" }, { label: "B", description: "b" }] }] } });
		},
		/** The user answers the live card; the engine's receipt follows with [deliver]. */
		answer(id: string) {
			const card = store.getDecision(id)!;
			return store.submitDecision(id, { expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { answers: { q: { selected: ["A"] } } }, liveBinding: { sourceSessionPath: card.sourceSessionPath!, sourceRequestId: card.sourceRequestId } });
		},
		/**
		 * The operator answers the work's broken card with "keep waiting" through the store's answer path, which records when; main
		 * receives the answer at once, or with [received] false only when the test delivers it later (bug 669).
		 */
		keepWaiting(work: Work, received = true) {
			const card = store.workBrokenCards("main", work.id).at(-1)!;
			const { decision } = store.claimDecision(card.id, { expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode: "resume",
				response: { answers: { action: { selected: [(card.payload as { choices: { wait: string } }).choices.wait] } } } });
			if (received) store.transitionDecision(decision.id, decision.revision, { status: "delivered", reason: "answered" });
			return decision.id;
		},
		deliver: (id: string) => store.transitionDecision(id, store.getDecision(id)!.revision, { status: "delivered", reason: "live_receipt" }),
		dismiss(id: string) {
			const card = store.getDecision(id)!;
			store.dismissDecision(id, card.revision, { sourceSessionPath: card.sourceSessionPath!, sourceRequestId: card.sourceRequestId });
		},
		/** Judges at [minute] as the watcher's timer does. The next judgement always lies ahead, or its timer would spin (bug 648). */
		at(minute: number) {
			clock.at(minute);
			watcher.evaluate();
			for (const { id } of store.listWorks("main")) {
				const { next, reason } = watcher.verdict(store.getWork(id)!);
				ok(next > clock.now(), `minute ${minute}: ${reason} asks to be judged again at a time that has passed`);
			}
		},
		every(from: number, to: number, each: (minute: number) => void = () => {}) {
			for (let minute = from; minute <= to; minute++) { clock.at(minute); each(minute); w.at(minute); }
		},
		clock: (minute: number) => clock.at(minute),
		state(work: Work) { const v = watcher.verdict(store.getWork(work.id)!); return `${v.state}/${v.reason}`; },
		verdict: (work: Work) => watcher.verdict(store.getWork(work.id)!),
		/** What main was told: the minute and the reason of each alert. */
		alerts: (work: Work) => store["listWorkUpdates"](work.id).filter((update) => /^watch:(?:stall|broken):/.test(update.sourceKey))
			.map((update) => [(Date.parse(update.receivedAt) - T0) / MIN, (update.details as { reason: string }).reason]),
		alertText: (work: Work) => store["listWorkUpdates"](work.id).filter((update) => update.sourceKey.startsWith("watch:stall:")).at(-1)!.summary,
		cards: (work: Work) => store.workBrokenCards("main", work.id).map((card) => card.status === "closed" ? card.reason : card.status),
		/** Waits for the router's reads that one event started: the fake engine answers in microtasks, which all run before an immediate. */
		settled: () => new Promise<void>((resolve) => setImmediate(resolve)),
		/** The engine connection is lost and comes back, by main.ts's own recovery; [gateway] also replaces the watcher and the router. */
		async reconnect(o: { gateway?: boolean; whileAway?: () => void } = {}) {
			if (o.gateway || !router) {
				watcher.stop();
				router?.stop();
				watcher = makeWatcher();
				router = new m.router.WorkRouter(store, engine as never, { sessionDir: sessions, permissionPreset: "unit", onPublished() {},
					onUpdate: () => watcher.schedule(), onError: (error) => { if (error !== engine.refusal) throw error; }, ...watcher.routerHooks() });
			}
			engine.currentStatus = "connecting";
			watcher.pause();
			await router.onStatus("connecting");
			o.whileAway?.();
			engine.currentStatus = "ready";
			await m.recovery.recoverWorks({ main: Promise.resolve(), current: () => true, watcher, works: router, report: (error) => { throw error; } });
			await w.settled();
		},
		/** Bug 669: the router reads the work's state and new entries, as it does after a turn; the next read starts after them. */
		read: async (work: Work) => { await router!.reconcile(work.id); },
		/** Bug 791: the router sends what waits for the work, and all that follows from it settles. */
		async dispatch(work: Work) { await router!.dispatch(work.id); await w.settled(); },
		/** A work the connected engine runs from its start, so the reconnect that opened the connection says nothing about it. */
		async connected(name?: string): Promise<Work> {
			if (!router) await w.reconnect({ gateway: true });
			const work = w.work(name);
			await router!.reconcile(work.id);
			return work;
		},
		close() {
			watcher.stop();
			router?.stop();
			store.close();
			clock.restore();
			rmSync(home, { recursive: true, force: true });
		},
	};
	return w;
}
export type World = ReturnType<typeof world>;

export const guard = (name: string, body: (w: World, m: Modules) => void | Promise<void>): Guard<Modules> => ({ name, run: async (m) => {
	const w = world(m);
	try { await body(w, m); } finally { w.close(); }
} });

export const NOTICE = { instructions: "merged", notice: "merge" };
export const NO_REPORT = { instructions: "wait", report: "none" };

export const GUARDS: readonly Guard<Modules>[] = [
	guard("bug 646: a sub-task goes on after its heavy command ended, so nothing tells main the work stopped", (w) => {
		const work = w.work();
		w.turn(work, "waiting_children", { report: "progress", children: 1 });
		w.every(1, 155, (minute) => {
			if (minute === 1) w.hold(11, "test", { session: "child.jsonl", root: work.sid });
			if (minute === 6) w.end(11);
			w.children(work, 1);
		});
		deepStrictEqual(w.alerts(work), []);
		// Silence for the whole outside-slot time since its last sign of work, the command's end, is a stall of its own kind.
		w.at(156);
		deepStrictEqual(w.alerts(work), [[156, "stall_outside_slot"]]);
		w.every(157, 200);
		strictEqual(w.woken, 1);
	}),
	guard("bug 646: a background command goes on with its next step after a heavy one ended", (w) => {
		const work = w.work();
		w.turn(work, "waiting_background", { report: "progress", background: TERMINAL });
		w.every(1, 140, (minute) => {
			if (minute === 2) w.hold(11, "test", { session: work.file });
			if (minute === 5) w.end(11);
		});
		deepStrictEqual(w.alerts(work), []);
	}),
	guard("bug 646 pair: the heavy command ended and nothing else runs, so main is told ten minutes after the end", (w) => {
		const work = w.work();
		w.hold(11, "test", { session: work.file });
		w.turn(work, "waiting_human", { report: "progress" });
		w.every(1, 15, (minute) => { if (minute === 6) w.end(11); });
		deepStrictEqual(w.alerts(work), []);
		w.every(16, 60);
		deepStrictEqual(w.alerts(work), [[16, "stall_slot_ended"]]);
	}),
	guard("bug 646 pair: when the sub-task ends too, the work gets ten minutes to wake before main is told", (w) => {
		const work = w.work();
		w.turn(work, "waiting_children", { report: "progress", children: 1 });
		w.every(1, 49, (minute) => {
			if (minute === 1) w.hold(11, "test", { session: "child.jsonl", root: work.sid });
			if (minute === 6) w.end(11);
			if (minute === 40) { w.children(work, 0); w.lifecycle(work, "waiting_human"); }
		});
		deepStrictEqual(w.alerts(work), []);
		w.every(50, 90);
		deepStrictEqual(w.alerts(work), [[50, "stall_slot_ended"]]);
	}),
	guard("bug 646 pair: the end of the sub-task counts too while the engine's own state is not read yet", (w) => {
		const work = w.work();
		w.event(work, "agent_start");
		w.children(work, 1);
		w.event(work, "agent_settled");
		w.every(1, 49, (minute) => {
			if (minute === 1) w.hold(11, "test", { session: "child.jsonl", root: work.sid });
			if (minute === 6) w.end(11);
			if (minute === 40) w.children(work, 0);
		});
		deepStrictEqual(w.alerts(work), []);
		w.at(50);
		deepStrictEqual(w.alerts(work), [[50, "stall_slot_ended"]]);
	}),
	guard("bug 647: a heavy command that just ended inside a long quiet tool call is no breakdown", (w, m) => {
		const { toolQuietMs, brokenAfterMs } = m.watch.DEFAULT_WATCH;
		const work = w.work();
		w.event(work, "agent_start");
		w.event(work, "tool_execution_start", { toolCallId: "t", toolName: "bash" });
		w.hold(11, "test", { session: work.file });
		w.every(1, 100, (minute) => { if (minute === 100) w.end(11); });
		strictEqual(w.state(work), "running/active");
		const quiet = 100 + toolQuietMs / MIN;
		w.at(quiet - 1);
		strictEqual(w.state(work), "running/active");
		w.at(quiet);
		strictEqual(w.state(work), "unresponsive/no_activity");
		deepStrictEqual([w.alerts(work), w.cards(work)], [[], []]);
		w.at(quiet + brokenAfterMs / MIN);
		deepStrictEqual([w.state(work), w.alerts(work), w.cards(work)], ["broken/no_activity", [[180, "no_activity"]], ["pending"]]);
	}),
	guard("bug 647: a heavy command past its limit is unresponsive first and broken twenty minutes later, its own or the one it waits for", (w) => {
		const work = w.work();
		const waiter = w.work("work-2");
		for (const each of [work, waiter]) {
			w.event(each, "agent_start");
			w.event(each, "tool_execution_start", { toolCallId: "t", toolName: "bash" });
		}
		w.hold(11, "test", { session: work.file });
		w.queue(12, "test", waiter.file);
		w.every(1, 149);
		deepStrictEqual([w.state(work), w.state(waiter)], ["running/active", "running/active"]);
		// Bug 664: the wait explains the quiet for 150 minutes from its start, one minute less than the grace of the run it waits for.
		w.at(150);
		deepStrictEqual([w.state(work), w.state(waiter)], ["running/active", "unresponsive/no_activity"]);
		w.every(151, 169);
		deepStrictEqual([w.state(work), w.state(waiter)], ["unresponsive/no_activity", "unresponsive/no_activity"]);
		deepStrictEqual([w.alerts(work), w.cards(work), w.cards(waiter)], [[], [], []]);
		w.every(170, 180);
		deepStrictEqual([w.alerts(work), w.cards(work), w.alerts(waiter)], [[[171, "no_activity"]], ["pending"], [[170, "no_activity"]]]);
	}),
	guard("bug 648: a notice that was not confirmed stops the status request, so main is told instead, once", (w) => {
		for (const delivery of ["unknown", "refused"] as const) {
			for (const payload of [NOTICE, NO_REPORT]) {
				const work = w.work(`work-${delivery}-${payload === NOTICE ? "notice" : "instruct"}`);
				w.clock(0);
				w.turn(work, "waiting_human");
				w.clock(1);
				w.send(work, payload, delivery);
			}
		}
		const works = w.store.listWorks("main").map(({ id, title, sessionPath }) => ({ id, path: sessionPath, file: `${title}.jsonl`, sid: `sid-${title}` }));
		strictEqual(works.length, 4);
		w.every(2, 10);
		for (const work of works) deepStrictEqual(w.alerts(work), []);
		w.every(11, 60);
		w.at(600);
		for (const work of works) deepStrictEqual(w.alerts(work), [[11, "stall_unconfirmed"]]);
		deepStrictEqual(w.requests, []);
		ok(/ack_timeout|session_open_failed/.test(w.alertText(works[0]!)), w.alertText(works[0]!));
	}),
	guard("bug 648 pair: a confirmed notice keeps the status request, and one still being sent only delays it", (w) => {
		const confirmed = w.work("confirmed");
		const sending = w.work("sending");
		for (const work of [confirmed, sending]) w.turn(work, "waiting_human");
		w.clock(9);
		w.send(confirmed, NOTICE);
		const notice = w.send(sending, NOTICE, "in flight");
		w.every(9, 12);
		deepStrictEqual(w.requests.map((key) => key.includes(confirmed.id)), [true]);
		strictEqual(w.state(sending), "unknown/stopped");
		w.store.setWorkCommandDelivery(notice, "accepted");
		w.at(12.5);
		strictEqual(w.requests.length, 2);
		deepStrictEqual([w.alerts(confirmed), w.alerts(sending)], [[], []]);
	}),
	guard("bug 649: a deleted question no longer holds the work: it is asked ten minutes later, then broken", (w) => {
		const work = w.work();
		const card = w.ask(work);
		w.event(work, "agent_start");
		w.report(work, "question");
		w.lifecycle(work, "waiting_human");
		w.event(work, "agent_settled");
		w.every(1, 60);
		strictEqual(w.state(work), "waiting_input/decision_pending");
		w.dismiss(card.id);
		strictEqual(w.store.getWork(work.id)!.status, "running");
		w.every(60, 69);
		deepStrictEqual([w.requests.length, w.alerts(work)], [0, []]);
		w.every(70, 90);
		strictEqual(w.requests.length, 1);
		deepStrictEqual([w.alerts(work), w.cards(work)], [[[80, "status_request_unanswered"]], ["pending"]]);
	}),
	guard("bug 649 pair: another question that is still open keeps the work waiting for input", (w) => {
		const work = w.work();
		const [first] = [w.ask(work), w.ask(work)];
		w.event(work, "agent_start");
		w.report(work, "question");
		w.lifecycle(work, "waiting_human");
		w.event(work, "agent_settled");
		w.clock(5);
		w.dismiss(first.id);
		strictEqual(w.store.getWork(work.id)!.status, "waiting_input");
		w.every(6, 60);
		w.at(1440);
		deepStrictEqual([w.state(work), w.requests, w.alerts(work)], ["waiting_input/decision_pending", [], []]);
	}),
	guard("bug 650: the answer reached the work and it stopped with no report, so it is asked, then broken", (w) => {
		const work = w.work();
		const card = w.ask(work);
		w.event(work, "agent_start");
		w.report(work, "question");
		w.answer(card.id);
		w.at(0.2);
		strictEqual(w.state(work), "waiting_input/decision_pending", "an answer on its way still holds the work");
		w.deliver(card.id);
		w.clock(1);
		w.line(work, "assistant");
		w.lifecycle(work, "waiting_human");
		w.event(work, "agent_settled");
		w.every(1, 10);
		deepStrictEqual([w.requests, w.alerts(work)], [[], []]);
		w.every(11, 40);
		strictEqual(w.requests.length, 1);
		deepStrictEqual(w.alerts(work), [[21, "status_request_unanswered"]]);
	}),
	guard("bug 650 pair: a work that said it waits after the answer is left alone", (w) => {
		const work = w.work();
		const card = w.ask(work);
		w.event(work, "agent_start");
		w.report(work, "question");
		w.answer(card.id);
		w.deliver(card.id);
		w.turn(work, "waiting_human", { report: "waiting" });
		w.every(1, 60);
		w.at(1440);
		deepStrictEqual([w.state(work), w.requests, w.alerts(work)], ["waiting/reported_waiting", [], []]);
	}),
	guard("bug 651: an answered question left the engine on waiting_human while a background command runs", (w) => {
		const reported = w.work("reported");
		const silent = w.work("silent");
		w.turn(reported, "waiting_human", { report: "progress", background: TERMINAL });
		w.turn(silent, "waiting_human", { background: TERMINAL });
		w.every(1, 149);
		deepStrictEqual([w.alerts(reported), w.alerts(silent), w.requests], [[], [], []]);
		w.at(150);
		deepStrictEqual([w.alerts(reported), w.alerts(silent)], [[[150, "stall_outside_slot"]], [[150, "stall_outside_slot"]]]);
	}),
	guard("bug 651 pair: once the background command ends, the ten minutes count from its end", (w) => {
		const reported = w.work("reported");
		const silent = w.work("silent");
		w.turn(reported, "waiting_human", { report: "progress", background: TERMINAL });
		w.turn(silent, "waiting_human", { background: TERMINAL });
		w.every(1, 39, (minute) => {
			// The engine repeats the state of a stopped work; only the first one ends the wait.
			if (minute === 30 || minute === 35) for (const work of [reported, silent]) w.lifecycle(work, "waiting_human");
		});
		deepStrictEqual([w.alerts(reported), w.requests], [[], []]);
		w.at(40);
		deepStrictEqual(w.alerts(reported), [[40, "stall_stopped"]]);
		deepStrictEqual(w.requests.map((key) => key.includes(silent.id)), [true]);
	}),
	guard("bug 652: notices and no-report instructions to a broken work tell main nothing new", (w) => {
		const work = w.work();
		w.failTurn(work);
		w.at(1);
		for (const [minute, payload, delivery] of [[2, NOTICE, "in flight"], [3, NOTICE, "accepted"], [4, NO_REPORT, "accepted"], [5, NO_REPORT, "unknown"]] as const) {
			w.clock(minute);
			w.send(work, payload, delivery);
			w.at(minute);
		}
		w.every(6, 60);
		deepStrictEqual([w.alerts(work), w.cards(work), w.woken], [[[1, "model_error"]], ["pending"], 1]);
	}),
	guard("bug 652 pair: a breakage after a new instruction is a new one", (w) => {
		const work = w.work();
		w.failTurn(work);
		w.at(1);
		w.clock(5);
		w.send(work, { instructions: "again" });
		w.clock(6);
		w.failTurn(work);
		w.at(7);
		deepStrictEqual([w.alerts(work), w.cards(work)], [[[1, "model_error"], [7, "model_error"]], ["work_broken_replaced", "pending"]]);
		// The first alert of each command keeps the key of older versions, or an update would tell main of the same breakage again.
		deepStrictEqual(w.store["listWorkUpdates"](work.id).map((update) => update.sourceKey).filter((key) => key.startsWith("watch:broken:")),
			[`watch:broken:${work.id}:1`, `watch:broken:${work.id}:2`]);
	}),
	guard("bug 654: a model error stays one breakdown over a gateway restart and an engine reconnect", async (w) => {
		const work = await w.connected();
		w.engine.lifecycle = "failed";
		w.clock(1);
		w.failTurn(work);
		await w.settled();
		w.at(1);
		strictEqual(w.state(work), "broken/model_error");
		for (const [minute, gateway] of [[2, true], [30, false], [60, true]] as const) {
			w.clock(minute);
			await w.reconnect({ gateway });
			w.at(minute);
			strictEqual(w.state(work), "broken/model_error");
			w.at(minute + 11);
			w.at(minute + 22);
		}
		deepStrictEqual([w.alerts(work), w.cards(work), w.requests], [[[1, "model_error"]], ["pending"], []]);
	}),
	guard("bug 654 pair: a work that replied while the gateway was away is no longer broken by the old error", async (w) => {
		const work = await w.connected();
		w.clock(1);
		w.failTurn(work);
		await w.settled();
		w.at(1);
		w.clock(5);
		await w.reconnect({ gateway: true, whileAway: () => {
			w.line(work, "assistant", { stopReason: "stop" });
			w.customLine(work, "session-lifecycle");
		} });
		w.at(5);
		ok(!w.state(work).startsWith("broken/"), w.state(work));
		// The error stays answered after the next restart too.
		w.clock(6);
		await w.reconnect({ gateway: true });
		w.at(6);
		ok(!w.state(work).startsWith("broken/"), w.state(work));
	}),
	guard("bug 654: a work that only failed again while the gateway was away stays the same breakdown", async (w) => {
		const work = await w.connected();
		w.clock(1);
		w.failTurn(work);
		await w.settled();
		w.at(1);
		w.clock(5);
		await w.reconnect({ gateway: true, whileAway: () => {
			w.line(work, "assistant", { stopReason: "error", errorMessage: "overloaded" });
			w.line(work, "user");
		} });
		w.at(30);
		deepStrictEqual([w.state(work), w.alerts(work), w.cards(work), w.requests], ["broken/model_error", [[1, "model_error"]], ["pending"], []]);
	}),
	guard("bug 654: every form of the last error is kept: an error stop, an error text, and retries that ran out with no reply of their own", async (w) => {
		for (const [n, failure] of ([{ stopReason: "error" }, { errorMessage: "overloaded" }, null] as const).entries()) {
			const from = n * 30;
			w.clock(from);
			const work = await w.connected(`work-${n}`);
			w.clock(from + 1);
			if (failure) w.failTurn(work, failure);
			else {
				w.event(work, "agent_start");
				w.line(work, "assistant", { stopReason: "toolUse" });
				w.event(work, "auto_retry_end", { success: false, finalError: "no more retries" });
				w.stopFailed(work);
			}
			await w.settled();
			const broken = failure ? "broken/model_error" : "broken/retry_exhausted";
			w.at(from + 1);
			strictEqual(w.state(work), broken);
			await w.reconnect({ gateway: true });
			w.at(from + 20);
			strictEqual(w.state(work), broken);
		}
		deepStrictEqual(w.requests, []);
	}),
	guard("bug 654 pair: a run that was under way at the reconnect ends the old error, also when it is then cut", async (w) => {
		const work = await w.connected();
		w.clock(1);
		w.failTurn(work);
		await w.settled();
		w.at(1);
		w.engine.streaming = true;
		w.clock(5);
		await w.reconnect({ gateway: true });
		strictEqual(w.state(work), "running/active");
		w.engine.streaming = false;
		w.event(work, "agent_settled");
		await w.settled();
		w.event(work, "agent_idle");
		await w.settled();
		w.at(6);
		strictEqual(w.state(work), "unknown/stopped");
	}),
	guard("bug 654: a stuck run that a reconnect cut is asked for its state, and stays one breakdown when it does not answer", async (w) => {
		const work = w.work();
		w.engine.streaming = true;
		w.engine.lifecycle = "running";
		await w.reconnect({ gateway: true });
		w.event(work, "agent_start");
		w.every(1, 30);
		deepStrictEqual([w.state(work), w.cards(work)], ["broken/no_activity", ["pending"]]);
		w.engine.streaming = false;
		w.engine.lifecycle = "waiting_human";
		w.clock(40);
		await w.reconnect({ gateway: true });
		w.every(40, 80);
		strictEqual(w.state(work), "broken/status_request_unanswered");
		deepStrictEqual([w.alerts(work), w.cards(work), w.requests.length], [[[30, "no_activity"]], ["pending"], 1]);
	}),
	guard("bugs 654 and 663: what the engine sends by itself about a stopped work is no recovery, before or after the operator's answer", async (w) => {
		const own = (work: Work) => {
			w.lifecycle(work, "waiting_human");
			w.event(work, "entry_appended", { entry: { type: "custom", customType: "senpi-memory.reflection-launched" } });
			w.event(work, "extension_event", { name: "omo.memory.status", data: {} });
		};
		const work = await w.connected();
		w.clock(1);
		w.turn(work, "waiting_human");
		w.event(work, "agent_idle");
		await w.settled();
		w.every(1, 21);
		deepStrictEqual([w.alerts(work), w.cards(work)], [[[21, "status_request_unanswered"]], ["pending"]]);
		// As a real engine does when it comes back: it opens the stopped session and tells its state again.
		w.clock(30);
		await w.reconnect({ gateway: true });
		w.clock(31);
		own(work);
		w.every(31, 60);
		deepStrictEqual([w.alerts(work), w.cards(work)], [[[21, "status_request_unanswered"]], ["pending"]]);
		w.keepWaiting(work);
		w.clock(61);
		own(work);
		w.event(work, "session_parked");
		w.every(61, 90);
		deepStrictEqual([w.alerts(work), w.cards(work)], [[[21, "status_request_unanswered"]], ["delivered"]]);
	}),
	guard("bug 651 pair: the engine telling a stopped work's quiet state again is no end of a wait, so main is told no later", async (w) => {
		const work = await w.connected();
		w.clock(1);
		w.turn(work, "waiting_human");
		w.event(work, "agent_idle");
		await w.settled();
		w.every(1, 9);
		w.lifecycle(work, "waiting_human");
		w.every(9, 21);
		deepStrictEqual(w.alerts(work), [[21, "status_request_unanswered"]]);
	}),
	guard("bug 651 pair: a task update of a stopped work that has no child running is no end of a wait, so main is told no later", async (w) => {
		const work = await w.connected();
		w.clock(1);
		w.turn(work, "waiting_human");
		w.event(work, "agent_idle");
		await w.settled();
		w.every(1, 9);
		w.children(work, 0);
		w.every(9, 21);
		deepStrictEqual(w.alerts(work), [[21, "status_request_unanswered"]]);
	}),
	guard("bug 654 pair: when the asked work answers, its card closes as recovered, and a later breakage tells main again", async (w) => {
		const work = w.work();
		w.engine.streaming = true;
		w.engine.lifecycle = "running";
		await w.reconnect({ gateway: true });
		w.event(work, "agent_start");
		w.every(1, 30);
		w.engine.streaming = false;
		w.engine.lifecycle = "waiting_human";
		w.clock(40);
		await w.reconnect({ gateway: true });
		w.at(40);
		w.clock(42);
		w.turn(work, "waiting_human", { report: "progress" });
		w.event(work, "agent_idle");
		await w.settled();
		w.at(42);
		deepStrictEqual(w.cards(work), ["work_broken_recovered"]);
		w.clock(45);
		w.failTurn(work);
		await w.settled();
		deepStrictEqual([w.alerts(work), w.cards(work)], [[[30, "no_activity"], [45, "model_error"]], ["work_broken_recovered", "pending"]]);
	}),
	guard("bug 654: 'keep waiting' holds for the asked work too, until it answers and breaks again", async (w) => {
		const work = w.work();
		w.engine.streaming = true;
		w.engine.lifecycle = "running";
		await w.reconnect({ gateway: true });
		w.event(work, "agent_start");
		w.every(1, 30);
		w.clock(31);
		w.keepWaiting(work);
		w.engine.streaming = false;
		w.engine.lifecycle = "waiting_human";
		w.clock(40);
		await w.reconnect({ gateway: true });
		w.every(40, 80);
		deepStrictEqual([w.alerts(work), w.cards(work)], [[[30, "no_activity"]], ["delivered"]]);
		w.clock(81);
		w.turn(work, "waiting_human", { report: "progress" });
		w.event(work, "agent_idle");
		await w.settled();
		w.clock(82);
		w.failTurn(work);
		await w.settled();
		deepStrictEqual([w.alerts(work), w.cards(work)], [[[30, "no_activity"], [82, "model_error"]], ["delivered", "pending"]]);
	}),
];

const WATCH = "src/work-watch.ts";
const STORE = "src/store.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: WATCH, anchor: "function engineActive(live: Live)" },
	{ file: WATCH, anchor: "function waitEnd({ live, decisionEndedAt, holdEndedAt }" },
	{ file: WATCH, anchor: "function heavyEnd(stall: StallFacts" },
	{ file: WATCH, anchor: "function failedReply(message" },
	{ file: WATCH, anchor: "if (owes === \"lifecycle\") {", lines: 12 },
	{ file: WATCH, anchor: "const quietFrom = Math.max(live.lastActivityAt", lines: 1 },
	{ file: WATCH, anchor: "const unresponsiveAt = Math.max(quietFrom + allowed", lines: 1 },
	{ file: WATCH, anchor: "const standing = latestReport?.kind", lines: 3 },
	{ file: WATCH, anchor: "const unconfirmed = commands.find(", lines: 6 },
	{ file: WATCH, anchor: "if (details.source === ERROR_SOURCE) {" },
	{ file: WATCH, anchor: "private keepError(workId: string" },
	{ file: WATCH, anchor: "entriesRead(workId: string, entries" },
	{ file: WATCH, anchor: "if (wasActive && !engineActive(live)) this.waitEnded(workId, live, now, waited);", lines: 1 },
	{ file: WATCH, anchor: "live.lifecycle = { quiet, at: now, state };", lines: 2 },
	{ file: WATCH, anchor: "// A new run ends the error of the one before it", lines: 2 },
	{ file: WATCH, anchor: "private endError(workId: string" },
	{ file: WATCH, anchor: "private requestStatus(work: WorkItem)" },
	{ file: WATCH, anchor: "private breakage(work: WorkItem)" },
	{ file: WATCH, anchor: "private covers(work: WorkItem" },
	{ file: WATCH, anchor: "if (RUN_STEPS.has(event.type)) live.lastStepAt = now;", lines: 1 },
	{ file: WATCH, anchor: "private alert(work: WorkItem" },
	{ file: STORE, anchor: "workDecisionEndedAt(workId: string)" },
	{ file: STORE, anchor: "this.endInputWait(d.workId, `decision_${next.status}`", lines: 1 },
	{ file: STORE, anchor: "this.endInputWait(d.workId, \"decision_closed\", now);", lines: 1 },
	{ file: STORE, anchor: "private endInputWait(workId: string | null" },
	{ file: "src/work.ts", anchor: "this.options.onEntriesRead?.(workId, entries);", lines: 1 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	client: await import(join(src, "omo/client.ts")),
	store: await import(join(src, "store.ts")),
	watch: await import(join(src, "work-watch.ts")),
	slots: await import(join(src, "heavy-slots.ts")),
	router: await import(join(src, "work.ts")),
	recovery: await import(join(src, "work-recovery.ts")),
});
