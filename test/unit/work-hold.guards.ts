import { setSystemTime } from "bun:test";
import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import type { AuditLine } from "../../src/housekeeping/audit.ts";
import type { OmoEvent, OmoStatus } from "../../src/omo/client.ts";
import type { WorkCommand, WorkItem } from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 931 guards: a work stands still for a reason, and the gateway knows it. The real store, router and work watcher run on one clock that the
// checks move; only the engine's far side is a fake. The clock moves by hours, and nothing here waits for time.

export interface Modules {
	readonly work: typeof import("../../src/work.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly watch: typeof import("../../src/work-watch.ts");
	readonly status: typeof import("../../src/work-status.ts");
	readonly cache: typeof import("../../src/cache-warm.ts");
	readonly keep: typeof import("../../src/update/keep-records.ts");
	readonly bridge: typeof import("../../host/omo-bridge/task-control.ts");
}

const WATCH = "src/work-watch.ts";
const ROUTER = "src/work.ts";
const STORE = "src/store.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export function holdWork(", "export function holdView("].map((anchor) => ({ file: "src/work-hold.ts", anchor })),
	...["holdWork(workId: string, kind", "standingHold(workId: string)", "endWorkHold(workId: string", "restWorkHold(workId: string", "workHoldEndedAt(workId: string)"]
		.map((anchor) => ({ file: STORE, anchor })),
	{ file: STORE, anchor: "if (object(request.payload) && request.payload.wait === true", lines: 1 },
	{ file: STORE, anchor: "if (this.reportsOnLastAsked(workId).length === 0 && this.standingHold", lines: 1 },
	{ file: "src/housekeeping/reconcile/work.ts", anchor: 'if (e.held) return keep("held");', lines: 1 },
	{ file: ROUTER, anchor: 'if (request.operation === "hold") {' },
	{ file: ROUTER, anchor: 'if (request.operation === "send" && p.wait !== undefined', lines: 1 },
	{ file: ROUTER, anchor: '(p.no_report === true || p.wait === true)) payload.report = "none"', lines: 3 },
	{ file: ROUTER, anchor: "held: this.store.standingHold(workId) !== null,", lines: 1 },
	{ file: ROUTER, anchor: "const rule = this.options.stopRule?.(workId) ?? null;", lines: 4 },
	{ file: ROUTER, anchor: "\tstopOver(workId: string): void {", lines: 2 },
	{ file: ROUTER, anchor: "completeHandedOver(work: WorkItem", lines: 2 },
	...["function heldVerdict(", "private followStop(work: WorkItem", "private closeAt(work: WorkItem", "private stopRule(workId: string)", "private followWait(work: WorkItem"]
		.map((anchor) => ({ file: WATCH, anchor })),
	{ file: WATCH, anchor: 'if (held?.reason === "handover_done") return held;', lines: 1 },
	{ file: WATCH, anchor: "const asked = () => ", lines: 1 },
	{ file: WATCH, anchor: "const isNews = (at: number) =>", lines: 2 },
	{ file: WATCH, anchor: "const error = live.lastError && isNews(", lines: 1 },
	{ file: WATCH, anchor: "const failures = live.compactionFailures && isNews(", lines: 1 },
	{ file: WATCH, anchor: "const holdEnded = input.holdEndedAt ?? -Infinity;", lines: 3 },
	{ file: WATCH, anchor: "const laterAt = record + config.waitRemindMs;", lines: 2 },
	{ file: WATCH, anchor: 'if (acted.reason === "handover_done" && this.hooks.completeHandedOver) {', lines: 3 },
	{ file: "src/cache-warm.ts", anchor: 'return state === "running" || (state === "waiting"', lines: 1 },
];

const MIN = 60_000;
const HOUR = 60;
const START = Date.parse("2026-12-30T00:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const TOKEN = "guard";

type Entry = { id: string; type: string; timestamp: string; customType?: string; data?: unknown; message?: { role: string; content: unknown; stopReason?: string } };
interface Session { readonly entries: Entry[]; streaming: boolean; background: number; children: number }
type Kind = "progress" | "waiting" | "completed" | "failed" | "cancelled";

export function rig(m: Pick<Modules, "work" | "store" | "watch">) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-hold-"));
	let now = START;
	/** The clock shows [minutes] after the start of the check. */
	const clock = (minutes: number) => { now = START + minutes * MIN; setSystemTime(new Date(now)); };
	clock(0);
	const main = join(dir, "main.jsonl"), other = join(dir, "other.jsonl");
	const sessions = new Map<string, Session>();
	const session = (path: string): Session => {
		if (!sessions.has(path)) sessions.set(path, { entries: [], streaming: false, background: 0, children: 0 });
		return sessions.get(path)!;
	};
	const engine = { delivery: "started" as "started" | "lost", reads: 0 };
	let ids = 0;
	const write = (path: string, entry: Omit<Entry, "id" | "timestamp">) => session(path).entries.push({ id: `e${++ids}`, timestamp: iso(now), ...entry });
	const lifecycle = ({ streaming, background, children }: Session) => ({ state: streaming ? "running" : background > 0 ? "waiting_background" : "waiting_human",
		waitingOn: { children, background: [{ source: "terminal", activeCount: background }] } });
	const omo = {
		currentStatus: "ready" as OmoStatus,
		send() {},
		async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
			const sid = String(params.sessionId);
			let result: unknown = {};
			if (type === "list_sessions") result = { sessions: [main, other, ...sessions.keys()].map((path) => ({ sessionId: path, sessionPath: path, status: "open" })) };
			else if (type === "open_session") {
				session(String(params.sessionPath));
				result = { sessionId: params.sessionPath, state: { sessionId: params.sessionPath, pendingQuestions: [] } };
			} else if (type === "extension_request") {
				result = params.name !== "zgw.work_identity" ? { tasks: [] }
					: sid === main || sid === other ? { role: "main", conv: sid === main ? "main" : "other", sessionPath: sid }
					: { role: "work", workId: parts.store.openWorks("main").find((work) => work.sessionPath === sid)?.id, sessionPath: sid };
			} else if (type === "get_state") {
				engine.reads++;
				result = { isStreaming: session(sid).streaming, lifecycle: lifecycle(session(sid)) };
			} else if (type === "get_entries") {
				const { entries } = session(sid);
				result = { entries: params.since === undefined ? entries : entries.slice(entries.findIndex((entry) => entry.id === params.since) + 1) };
			} else if (type === "prompt") {
				if (engine.delivery === "lost") throw new Error("the answer to the prompt was lost");
				result = { disposition: "started" };
			}
			return result as T;
		},
	};
	const ended: string[] = [];
	const audit: AuditLine[] = [];
	const heavy = { ended: [] as unknown[] };
	/** The gateway's own parts, as src/main.ts wires them. A restart makes new ones on the same database. */
	const build = () => {
		const store = new m.store.Store(dir);
		const errors: unknown[] = [];
		const watcher: InstanceType<Modules["watch"]["WorkWatcher"]> = new m.watch.WorkWatcher(store, {
			requestStatus: (workId, key, text) => { router.requestStatus(workId, key, text); }, alerted() {}, changed() {},
			heavySlots: () => ({ holders: [], waiting: [], ended: heavy.ended }) as never,
			sessionActivityAt: (path) => { const last = session(path).entries.filter((entry) => entry.type === "message").at(-1); return last ? Date.parse(last.timestamp) : null; },
			completeHandedOver: (work, summary) => router.completeHandedOver(work, summary),
			stopOver: (workId) => router.stopOver(workId),
		}, m.watch.DEFAULT_WATCH, () => now);
		const router: InstanceType<Modules["work"]["WorkRouter"]> = new m.work.WorkRouter(store, omo, { sessionDir: dir, permissionPreset: "read-only", onPublished() {},
			onError: (error) => errors.push(error), onUpdate: () => watcher.schedule(), onWorkEnded: (id) => ended.push(id),
			audit: { append: (line) => { audit.push(line); } }, ...watcher.routerHooks() });
		return { store, watcher, router, errors };
	};
	const parts = build();
	parts.store.createConversation("main", "main");
	parts.store.setThread("main", main);
	parts.store.createConversation("other", "other");
	parts.store.setThread("other", other);

	/** Everything the gateway started on its own has ended. */
	const drain = async () => {
		const own = parts.router as unknown as { reconciliations: Map<string, Promise<void>>; flights: Map<string, Promise<void>> };
		for (let quiet = 0; quiet < 3;) {
			const busy = [...own.reconciliations.values(), ...own.flights.values()];
			await Promise.allSettled(busy);
			await new Promise<void>((resolve) => setImmediate(resolve));
			quiet = busy.length === 0 ? quiet + 1 : 0;
		}
	};
	const connect = async () => {
		parts.watcher.beginObserving();
		await parts.router.onStatus("ready");
		await drain();
		parts.watcher.resume();
		await drain();
	};
	const stop = () => { parts.router.stop(); parts.watcher.stop(); parts.store.close(); };
	/** The gateway ends and starts again, [minutes] after the start of the check. */
	const restart = async (minutes: number) => {
		stop();
		clock(minutes);
		Object.assign(parts, build());
		await connect();
	};
	/** The clock reaches [minutes], and the gateway judges every work. What follows is what it does by itself. */
	const judge = async (minutes: number) => {
		clock(minutes);
		parts.watcher.evaluate();
		await drain();
	};
	/** The same, and the gateway's own look at each open work comes due. */
	const at = async (minutes: number) => {
		await judge(minutes);
		for (const { id } of parts.store.openWorks("main")) {
			await parts.router.reconcile(id);
			void parts.router.dispatch(id);
		}
		await drain();
	};

	const event = (work: WorkItem, type: string, fields: Record<string, unknown> = {}) => parts.router.onEvent({ type, sessionId: work.sessionPath, ...fields } as OmoEvent);
	/** The work's session runs from now on, until `ends`. */
	const runs = (work: WorkItem) => {
		session(work.sessionPath).streaming = true;
		event(work, "agent_start");
		write(work.sessionPath, { type: "message", message: { role: "user", content: "a message" } });
	};
	const ends = async (work: WorkItem) => {
		write(work.sessionPath, { type: "message", message: { role: "assistant", content: [], stopReason: "stop" } });
		session(work.sessionPath).streaming = false;
		write(work.sessionPath, { type: "custom", customType: "session-lifecycle", data: { state: "waiting_human" } });
		event(work, "agent_settled");
		await drain();
		event(work, "agent_idle");
		await drain();
	};
	const turn = async (work: WorkItem, during: () => unknown = () => {}) => {
		runs(work);
		await during();
		await ends(work);
	};
	let calls = 0;
	const request = (operation: string, payload: Record<string, unknown>, source = main) =>
		parts.router.request({ operation: operation as never, sourceSessionPath: source, requestKey: JSON.stringify([source, `call-${++calls}`]), payload }) as Promise<Record<string, unknown>>;
	const report = async (work: WorkItem, kind: Kind, summary = "Two of nine steps are done", scope: "instruction" | "work" = "work") => {
		const command = parts.store.lastWorkCommand(work.id, ({ payload }) => (payload as { report?: string }).report !== "none")!;
		const data = { report_id: JSON.stringify([work.sessionPath, `report-${++calls}`]), work_id: work.id, command_id: command.id, command_seq: command.seq, kind, scope, summary, details: {} };
		write(work.sessionPath, { type: "custom", customType: "zgw.work_report", data });
		await parts.router.request({ operation: "report", sourceSessionPath: work.sessionPath, requestKey: data.report_id, payload: { work_id: work.id, entry_id: `e${ids}`, report: data } });
	};
	/** A work with open tasks on its list, whose start command the engine took. */
	const start = async (title: string): Promise<WorkItem> => {
		const { work } = parts.store.createWork({ ownerConv: "main", title, goal: "nine steps", cwd: dir, sessionPath: join(dir, `${title.replaceAll(" ", "-")}.jsonl`),
			requestKey: `start-${title}`, sourceSessionPath: main, payload: { instructions: "go" } });
		await parts.router.dispatch(work.id);
		write(work.sessionPath, { type: "custom", customType: "senpi.todo-state", data: { phases: [{ tasks: [{ status: "completed" }, { status: "pending" }] }] } });
		return work;
	};
	/** A work that reported progress and stopped at minute 0. */
	const stoppedWork = async (title = "Bar slides") => {
		const work = await start(title);
		await turn(work, () => report(work, "progress"));
		return work;
	};
	/** Main sends the work an instruction, and the work answers it in a short turn that reports nothing. */
	const tellQuietly = async (work: WorkItem, fields: Record<string, unknown>) => {
		await request("send", { work_id: work.id, instructions: "Wait for the next instruction", ...fields });
		await drain();
		await turn(work);
	};
	const hold = (work: WorkItem, fields: Record<string, unknown>) => request("hold", { work_id: work.id, ...fields });
	const work = (item: WorkItem) => parts.store.getWork(item.id)!;
	/** What the card of the work says: the state, what it waits for, whether it stopped, and why. */
	const card = (item: WorkItem) => { const v = parts.watcher.verdict(work(item)); return [v.state, v.waitingFor ?? null, v.stopped ?? false, v.reason]; };
	const note = (item: WorkItem) => parts.watcher.verdict(work(item)).note;
	/** What main was told about the work, in order. */
	const told = (item: WorkItem) => parts.store["listWorkUpdates"](item.id).filter((update) => (update.details as { source?: string } | null)?.source === "watcher")
		.map((update) => ({ at: (Date.parse(update.receivedAt) - START) / MIN, reason: (update.details as { reason?: string }).reason!, text: update.summary, key: update.sourceKey }));
	/** What the gateway recorded about main's reasons for the work, in order. */
	const holds = (item: WorkItem) => parts.store["listWorkUpdates"](item.id).map(({ summary }) => summary).filter((summary) => summary.startsWith("hold_"));
	const heard = (item: WorkItem) => told(item).map(({ at: minute, reason }) => [minute, reason]);
	const cleanup = () => { setSystemTime(); stop(); rmSync(dir, { recursive: true, force: true }); };
	return { dir, parts, engine, session, heavy, ended, audit, clock, judge, at, connect, restart, runs, ends, turn, event, write, request, report, start, stoppedWork, tellQuietly, hold, holds, work, card, note, told, heard, drain, other, cleanup };
}
type Rig = ReturnType<typeof rig>;

const withRig = (run: (t: Rig, m: Modules) => Promise<void>) => async (m: Modules) => {
	const t = rig(m);
	try {
		await t.connect();
		await run(t, m);
		deepStrictEqual(t.parts.errors, []);
	} finally { t.cleanup(); }
};

const refusal = (code: string, status?: number) => (error: unknown) => {
	const refused = error as { code?: string; status?: number };
	return refused.code === code && (status === undefined || refused.status === status);
};

const TOLD_TO_WAIT = ["waiting", "instruction", false, "told_to_wait"];
const HANDED_OVER = ["waiting", "work", false, "handed_over"];
const STOPPED = ["unresponsive", null, true, "stall_stopped"];
const FAILED = ["failed", null, false, "reported"];
const COMPLETED = ["completed", null, false, "reported"];
const DAY = 24 * HOUR;

/**
 * The real order of works 23ece008 and 3f00c800 on 2026-12-30: main tells a work to wait for the next instruction, before or after its progress
 * report, the work stops with open tasks, and a day goes by. Returns what the card said on the way. test/unit runs it on this version; the
 * evidence of bug 931 ran it on the version before.
 */
export async function waitOrder(t: Pick<Rig, "start" | "stoppedWork" | "tellQuietly" | "request" | "drain" | "runs" | "report" | "ends" | "at" | "card">, before: boolean): Promise<Record<string, unknown[]>> {
	let work: WorkItem;
	if (before) {
		work = await t.start("Account removal");
		t.runs(work);
		await t.request("send", { work_id: work.id, instructions: "Report, then wait for the next instruction", no_report: true, wait: true });
		await t.drain();
		await t.report(work, "progress");
		await t.ends(work);
	} else {
		work = await t.stoppedWork();
		await t.tellQuietly(work, { no_report: true, wait: true });
	}
	const seen: Record<string, unknown[]> = {};
	for (const [label, minutes] of [["11 min", 11], ["1 h", 61], ["3 h", 3 * HOUR + 1], ["25 h", DAY + HOUR]] as const) {
		await t.at(minutes);
		seen[label] = t.card(work);
	}
	return seen;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "row 1: a work that main told to wait shows that it waits and is never closed, whether main said it before or after the last report", run: async (m) => {
		for (const before of [true, false]) await withRig(async (t) => {
			deepStrictEqual(await waitOrder(t, before), { "11 min": TOLD_TO_WAIT, "1 h": TOLD_TO_WAIT, "3 h": TOLD_TO_WAIT, "25 h": TOLD_TO_WAIT }, `told ${before ? "before" : "after"} the report`);
			const [work] = t.parts.store.openWorks("main");
			deepStrictEqual(t.heard(work!), [], "main hears nothing: it said so itself");
			ok(t.note(work!)?.includes("Two of nine steps are done"), "the card keeps the last report");
			await t.at(10 * DAY);
			deepStrictEqual(t.card(work!), TOLD_TO_WAIT);
		})(m);
	} },
	{ name: "row 4: a work that stopped without a reason is told after 10 minutes and after 1 hour, and closed as failed after 3 hours", run: withRig(async (t) => {
		const work = await t.stoppedWork();
		// A mere no-report notice is no reason to stand still.
		await t.tellQuietly(work, { no_report: true });
		await t.at(9);
		deepStrictEqual([t.card(work)[0], t.heard(work)], ["waiting", []]);
		await t.at(10);
		deepStrictEqual([t.card(work), t.heard(work)], [STOPPED, [[10, "stall_stopped"]]]);
		await t.at(59);
		strictEqual(t.told(work).length, 1);
		await t.at(60);
		await t.at(61);
		deepStrictEqual(t.heard(work), [[10, "stall_stopped"], [60, "stall_stopped"]]);
		const [first, second] = t.told(work);
		for (const { text } of [first!, second!]) for (const way of ["zgw_work_send", "wait: true", "handed_to", "zgw_work_close"]) ok(text.includes(way), `${way} in: ${text}`);
		ok(second!.text.includes(iso(START + 3 * HOUR * MIN)) && second!.text.includes(iso(START)), second!.text);
		const { reads } = t.engine;
		await t.judge(3 * HOUR - 1);
		deepStrictEqual([t.card(work), t.engine.reads], [STOPPED, reads], "the session is not read before its time");
		await t.judge(3 * HOUR);
		deepStrictEqual([t.card(work), t.work(work).statusReason], [FAILED, "reconcile_stalled"]);
		const line = t.audit.find((each) => each.verdict === "act")!;
		deepStrictEqual([line.evidence!.row, line.evidence!.stallMs, line.evidence!.lifecycle], ["S1", 3 * HOUR * MIN, "waiting_human"], "the session record still decides");
		strictEqual(t.told(work).at(-1)!.reason, "reconcile_stalled");
	}) },
	{ name: "a stop whose session record does not allow a close stays open, and the record is asked again an hour later", run: withRig(async (t) => {
		const work = await t.stoppedWork();
		const { entries } = t.session(work.sessionPath);
		// The record says that something of the session still runs.
		entries.push({ id: "late", type: "custom", customType: "session-lifecycle", timestamp: iso(START), data: { state: "waiting_background" } });
		for (const minutes of [10, 60, 3 * HOUR]) await t.judge(minutes);
		deepStrictEqual([t.card(work), t.audit.map((line) => line.evidence?.why)], [STOPPED, ["stall_still_running"]]);
		entries.pop();
		const { reads } = t.engine;
		for (const minutes of [3 * HOUR + 1, 4 * HOUR - 1]) await t.judge(minutes);
		deepStrictEqual([t.card(work), t.engine.reads], [STOPPED, reads]);
		await t.judge(4 * HOUR);
		deepStrictEqual(t.card(work), FAILED);
	}) },
	{ name: "a broken work is neither stopped nor waiting, so it keeps the 24 hours it had before it is closed", run: withRig(async (t) => {
		const work = await t.stoppedWork();
		t.runs(work);
		t.event(work, "message_end", { message: { role: "assistant", stopReason: "error", errorMessage: "overloaded" } });
		await t.ends(work);
		for (const minutes of [10, 60, 3 * HOUR, DAY - 1]) await t.at(minutes);
		strictEqual(t.card(work)[0], "broken");
		await t.at(DAY);
		deepStrictEqual(t.card(work), FAILED);
	}) },
	{ name: "the card of a waiting work says its newest report, and that of a handed over one shortens a long name", run: withRig(async (t) => {
		const [work, given] = [await t.stoppedWork("Waits"), await t.stoppedWork("Given")];
		await t.turn(work, () => t.report(work, "progress", "Step three is done"));
		await t.hold(work, { wait: true });
		ok(t.note(work)?.includes("Step three is done"), String(t.note(work)));
		await t.request("send", { work_id: work.id, instructions: "Go on" });
		await t.drain();
		await t.turn(work);
		await t.hold(work, { wait: true });
		ok(t.note(work)?.includes("Step three is done"), `also when it reported nothing on its last instruction: ${t.note(work)}`);
		const name = `Bundle ${"x".repeat(54)}`;
		await t.hold(given, { handed_to: (await t.start(name)).id });
		ok(t.note(given)?.endsWith(`${name.slice(0, 59)}…`), String(t.note(given)));
	}) },
	{ name: "row 2: a work whose rest another work took over names that work, and is completed when it completes", run: withRig(async (t, m) => {
		const work = await t.stoppedWork();
		const bundle = await t.start("Test bundle");
		t.runs(bundle);
		const answer = await t.hold(work, { handed_to: bundle.id });
		deepStrictEqual([answer.status, answer.hold], ["unknown", { since: iso(START), handed_to: bundle.id, title: "Test bundle", status: "running" }]);
		for (const minutes of [11, 61, 3 * HOUR + 1, DAY + HOUR]) {
			await t.at(minutes);
			deepStrictEqual(t.card(work), HANDED_OVER, `after ${minutes} min`);
		}
		ok(t.note(work)?.includes("Test bundle"), String(t.note(work)));
		// The page and the app get the reason beside the plain state, which is all that older ones read.
		const feed = new m.status.WorkStatusFeed(t.parts.store, { activity: () => ({ state: "idle", main: false }) } as never, t.parts.watcher, () => {});
		const item = feed.refresh().items.find(({ id }) => id === work.id)!;
		deepStrictEqual([item.state, item.waitingFor, item.note?.includes("Test bundle")], ["waiting", "work", true]);
		strictEqual(m.cache.workRuns({ state: "waiting", waitingFor: "work" }), false, "it does not go on by itself");
		strictEqual(m.cache.workRuns({ state: "waiting", waitingFor: "children" }), true);
		const listed = await t.request("list", {}) as { works: { id: string; hold?: { handed_to?: string } }[] };
		strictEqual(listed.works.find(({ id }) => id === work.id)!.hold?.handed_to, bundle.id);
		deepStrictEqual([t.heard(work), t.ended], [[], []]);
		await t.report(bundle, "completed", "The bundle passed every test");
		await t.ends(bundle);
		deepStrictEqual(t.card(work), COMPLETED);
		const { statusReason } = t.work(work);
		ok(statusReason!.includes("Test bundle") && statusReason!.includes(bundle.id), statusReason!);
		ok(t.ended.includes(work.id), "its worktree is looked at like that of any finished work");
	}) },
	{ name: "row 3: a work whose rest another work already finished is completed at once", run: withRig(async (t) => {
		const work = await t.stoppedWork();
		const bundle = await t.start("Test bundle");
		await t.turn(bundle, () => t.report(bundle, "completed"));
		strictEqual(t.work(bundle).status, "completed");
		deepStrictEqual(await t.hold(work, { handed_to: bundle.id }), { work_id: work.id, status: "completed", hold: { since: iso(START), handed_to: bundle.id, title: "Test bundle", status: "completed" } });
		deepStrictEqual(t.card(work), COMPLETED);
	}) },
	{ name: "works that handed their rest on one after the other all end with the last one", run: withRig(async (t) => {
		const [first, second, last] = [await t.stoppedWork("First"), await t.stoppedWork("Second"), await t.start("Last")];
		await t.hold(first, { handed_to: second.id });
		await t.hold(second, { handed_to: last.id });
		await t.at(5);
		deepStrictEqual([t.card(first), t.card(second)], [HANDED_OVER, HANDED_OVER]);
		await t.turn(last, () => t.report(last, "completed"));
		await t.drain();
		deepStrictEqual([t.card(first), t.card(second)], [COMPLETED, COMPLETED]);
	}) },
	{ name: "a work that took over the rest and failed or was cancelled closes nothing: main is told once, and can name another work", run: async (m) => {
		for (const kind of ["failed", "cancelled"] as const) await withRig(async (t) => {
			const work = await t.stoppedWork();
			const bundle = await t.start("Test bundle");
			await t.hold(work, { handed_to: bundle.id });
			await t.at(20);
			if (kind === "cancelled") await t.request("cancel", { work_id: bundle.id, reason: "not needed" });
			await t.drain();
			await t.turn(bundle, () => kind === "failed" ? t.report(bundle, "failed") : undefined);
			await t.at(20);
			strictEqual(t.work(bundle).status, kind);
			for (const minutes of [21, 90, 4 * HOUR, DAY + HOUR]) await t.at(minutes);
			deepStrictEqual([t.card(work), t.heard(work)], [["unresponsive", null, true, "handover_lost"], [[20, "handover_lost"]]]);
			const { text } = t.told(work)[0]!;
			for (const part of ["Test bundle", bundle.id, "handed_to", "zgw_work_send", "zgw_work_close"]) ok(text.includes(part), `${part} in: ${text}`);
			const next = await t.start("Second bundle");
			await t.hold(work, { handed_to: next.id });
			deepStrictEqual(t.card(work), HANDED_OVER);
			await t.turn(next, () => t.report(next, "completed"));
			deepStrictEqual(t.card(work), COMPLETED);
		})(m);
	} },
	{ name: "a hold is refused for a work that is missing, foreign, ended or the same, for a circle, and for anything but one reason", run: withRig(async (t) => {
		const [work, second, third] = [await t.stoppedWork("First"), await t.stoppedWork("Second"), await t.stoppedWork("Third")];
		const failed = await t.start("Failed"), foreign = t.parts.store.createWork({ ownerConv: "other", title: "Foreign", goal: "g", cwd: t.dir, sessionPath: join(t.dir, "foreign.jsonl"),
			requestKey: "foreign", sourceSessionPath: t.other, payload: { instructions: "go" } }).work;
		await t.turn(failed, () => t.report(failed, "failed"));
		for (const fields of [{}, { wait: true, handed_to: second.id }, { wait: true, cancel: true }, { wait: false }, { cancel: "yes" }, { handed_to: 7 }]) {
			await rejects(t.hold(work, fields), refusal("invalid_hold", 400), JSON.stringify(fields));
		}
		for (const id of ["nothing", foreign.id]) await rejects(t.hold(work, { handed_to: id }), refusal("handed_to_not_found", 404));
		await rejects(t.hold(work, { handed_to: failed.id }), refusal("handed_to_ended", 409));
		await rejects(t.hold(failed, { wait: true }), refusal("work_already_finished", 409));
		await rejects(t.hold(work, { handed_to: work.id }), refusal("handed_to_loop", 409));
		await t.hold(work, { handed_to: second.id });
		await t.hold(second, { handed_to: third.id });
		await rejects(t.hold(third, { handed_to: work.id }), refusal("handed_to_loop", 409));
		strictEqual(t.parts.store.standingHold(third.id), null);
		// A circle that main took apart is no circle.
		await t.hold(work, { cancel: true });
		await t.hold(third, { handed_to: work.id });
		await rejects(t.request("hold", { work_id: work.id, wait: true }, t.other), refusal("work_owner_mismatch", 403));
		const http = await t.parts.router.handleHttp(new Request("http://127.0.0.1/internal/work", { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "hold", requestKey: JSON.stringify([join(t.dir, "main.jsonl"), "http"]), sourceSessionPath: join(t.dir, "main.jsonl"), payload: { work_id: work.id } }) }), true, TOKEN);
		const body = await http.json() as { error: string; detail?: string };
		deepStrictEqual([http.status, body.error, typeof body.detail], [400, "invalid_hold", "string"], "main is told what to give");
		t.parts.router.userMessage(second.id, { id: crypto.randomUUID(), text: "Keep going", images: [], reopen: false });
		await rejects(t.hold(second, { wait: true }), refusal("unread_user_notes", 409), "the user's words come first");
	}) },
	{ name: "a reason main takes back starts the time of a stop again: told 10 minutes later and closed 3 hours later, however long the work stood before", run: withRig(async (t) => {
		const work = await t.stoppedWork();
		for (const minutes of [10, 60, 100]) await t.at(minutes);
		deepStrictEqual((await t.hold(work, { wait: true })).hold, { since: iso(START + 100 * MIN), wait: true });
		strictEqual(t.parts.store.standingHold(work.id)!.kind, "wait");
		await t.at(10 * HOUR);
		deepStrictEqual(t.card(work), TOLD_TO_WAIT);
		deepStrictEqual((await t.hold(work, { cancel: true })).hold, null);
		deepStrictEqual(t.holds(work), ["hold_wait", "hold_ended_cancelled"]);
		await t.hold(work, { cancel: true });
		deepStrictEqual(t.holds(work), ["hold_wait", "hold_ended_cancelled"], "there was nothing left to take back");
		await t.at(10 * HOUR + 9);
		strictEqual(t.card(work)[0], "waiting");
		for (const after of [10, 60, 3 * HOUR - 1]) await t.at(10 * HOUR + after);
		deepStrictEqual([t.card(work), t.heard(work).map(([minute]) => minute)], [STOPPED, [10, 60, 10 * HOUR + 10, 11 * HOUR]]);
		await t.at(13 * HOUR);
		deepStrictEqual(t.card(work), FAILED);
	}) },
	{ name: "a wait ends with an instruction that asks for a report, with a message of the user, with a cancel, and with a new report or new activity of the work", run: async (m) => {
		const ways: Record<string, (t: Rig, work: WorkItem) => Promise<unknown>> = {
			instruction: (t, work) => t.request("send", { work_id: work.id, instructions: "Go on" }),
			user: async (t, work) => { t.parts.router.userMessage(work.id, { id: crypto.randomUUID(), text: "How far are you?", images: [], reopen: false }); },
			cancel: (t, work) => t.request("cancel", { work_id: work.id, reason: "not needed" }),
			report: (t, work) => t.turn(work, () => t.report(work, "progress", "Step three is done")),
			activity: (t, work) => t.turn(work),
		};
		for (const [name, end] of Object.entries(ways)) await withRig(async (t) => {
			const work = await t.stoppedWork();
			await t.tellQuietly(work, { wait: true });
			await t.at(30);
			deepStrictEqual([t.card(work), t.parts.store.standingHold(work.id)!.restedAt], [TOLD_TO_WAIT, iso(START + 30 * MIN)], name);
			// In the very millisecond in which it came to rest.
			await end(t, work);
			await t.drain();
			await t.at(33);
			strictEqual(t.parts.store.standingHold(work.id), null, name);
			if (name === "report" || name === "activity") {
				strictEqual(t.holds(work).at(-1), `hold_ended_${name}`);
				await t.at(43);
				deepStrictEqual([t.card(work), t.heard(work)], [STOPPED, [[43, "stall_stopped"]]], `${name}: it stopped again without a reason`);
			}
		})(m);
	} },
	{ name: "a wait outlives its own turn, a gateway notice and a no-report instruction, and one that is set again", run: withRig(async (t) => {
		const work = await t.stoppedWork();
		t.clock(1);
		await t.request("send", { work_id: work.id, instructions: "Wait", wait: true });
		// Right after the call the work has not even taken the instruction; its turn then takes a while.
		await t.at(3);
		t.runs(work);
		await t.at(5);
		await t.ends(work);
		const rested = () => t.parts.store.standingHold(work.id)!.restedAt;
		await t.at(5.5);
		strictEqual(rested(), null);
		await t.at(6);
		strictEqual(rested(), iso(START + 6 * MIN), "a minute after its last word");
		const notice = t.parts.store.addWorkCommand(work.id, { kind: "instruct", requestKey: "notice", sourceSessionPath: "main", payload: { notice: "merge", text: "dev moved" } });
		t.parts.store.setWorkCommandDelivery(notice.id, "accepted");
		await t.turn(work);
		await t.at(8);
		deepStrictEqual(t.card(work), TOLD_TO_WAIT, "after a notice");
		await t.at(20);
		strictEqual(rested(), iso(START + 8 * MIN), "it came to rest once more after the notice, and only once");
		await t.tellQuietly(work, { no_report: true });
		await t.at(25);
		deepStrictEqual(t.card(work), TOLD_TO_WAIT, "after a no-report instruction");
		await t.at(40);
		await t.tellQuietly(work, { wait: true });
		await t.at(DAY);
		deepStrictEqual([t.card(work), t.heard(work)], [TOLD_TO_WAIT, []]);
		t.clock(DAY + 1);
		await t.turn(work);
		await t.at(DAY + 3);
		strictEqual(t.parts.store.standingHold(work.id), null, "its own activity after all of them still ends it");
	}) },
	{ name: "a wait that main orders while a turn of the work runs, or a command of its own, begins when that is over: what it reports then is not new", run: withRig(async (t) => {
		const [long, busy] = [await t.stoppedWork("Long"), await t.stoppedWork("Busy")];
		t.runs(long);
		t.session(busy.sessionPath).background = 1;
		await t.at(0);
		for (const work of [long, busy]) await t.hold(work, { wait: true });
		await t.at(5);
		await t.report(long, "progress", "Step three is done");
		await t.ends(long);
		t.session(busy.sessionPath).background = 0;
		await t.turn(busy, () => t.report(busy, "progress", "The command ended"));
		for (const minutes of [7, 70, DAY]) {
			await t.at(minutes);
			deepStrictEqual([long, busy].map(t.card), [TOLD_TO_WAIT, TOLD_TO_WAIT], `after ${minutes} min`);
		}
		deepStrictEqual([long, busy].map(t.heard), [[], []]);
	}) },
	{ name: "a work that is handed over stays so when it does something by itself or is told to wait, and until a new instruction", run: withRig(async (t) => {
		const work = await t.stoppedWork();
		const bundle = await t.start("Test bundle");
		await t.hold(work, { handed_to: bundle.id });
		await t.at(5);
		await t.turn(work, () => t.report(work, "progress", "Sent the files over"));
		await t.at(30);
		await t.tellQuietly(work, { wait: true });
		await t.at(60);
		deepStrictEqual([t.card(work), t.heard(work)], [HANDED_OVER, []]);
		await t.request("send", { work_id: work.id, instructions: "Take it back and finish it" });
		await t.drain();
		await t.turn(work, () => t.report(work, "progress", "Working on it again"));
		await t.turn(bundle, () => t.report(bundle, "completed"));
		await t.at(61);
		ok(t.work(work).status !== "completed", "it has its own instruction now");
	}) },
	{ name: "a handed over work is not completed while a required question is open, its background command runs or a command is not confirmed", run: withRig(async (t) => {
		const [asking, busy, unsure, quiet] = [await t.stoppedWork("Asking"), await t.stoppedWork("Busy"), await t.stoppedWork("Unsure"), await t.stoppedWork("Quiet")];
		const bundle = await t.start("Test bundle");
		const ask = (work: WorkItem, required: boolean) => t.parts.store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath: work.sessionPath, sourceRequestId: "q",
			sourceCommandSeq: 1, method: "select", required, payload: { title: "Which one?", options: ["A", "B"] }, bindingState: "live" });
		const question = ask(asking, true);
		ask(quiet, false);
		t.session(busy.sessionPath).background = 1;
		t.engine.delivery = "lost";
		await t.request("send", { work_id: unsure.id, instructions: "One more note", no_report: true });
		await t.drain();
		t.engine.delivery = "started";
		t.parts.errors.length = 0;
		for (const work of [asking, busy, unsure, quiet]) await t.hold(work, { handed_to: bundle.id });
		await t.at(5);
		await t.turn(bundle, () => t.report(bundle, "completed"));
		await t.at(6);
		deepStrictEqual([asking, busy, unsure, quiet].map((work) => t.card(work)[0]), ["waiting_input", "waiting", "waiting", "completed"], "an optional question holds nothing back");
		await t.at(14);
		deepStrictEqual([asking, busy, unsure].map(t.heard), [[], [], []]);
		await t.at(15);
		await t.at(30);
		deepStrictEqual([asking, busy, unsure].map(t.heard), [[], [[15, "handover_open"]], [[15, "handover_open"]]]);
		ok(t.told(busy)[0]!.text.includes("zgw_work_close"), t.told(busy)[0]!.text);
		t.session(busy.sessionPath).background = 0;
		t.parts.store.transitionDecision(question.id, question.revision, { status: "closed", reason: "guard" });
		t.parts.store.setWorkCommandDelivery(t.parts.store.latestWorkCommand(unsure.id)!.id, "accepted");
		await t.at(40);
		await t.at(41);
		deepStrictEqual([asking, busy, unsure].map((work) => t.card(work)[0]), ["completed", "completed", "completed"]);
	}) },
	{ name: "an answer on its way holds the end of a handed over work back until it arrived, and the works after it are still judged", run: withRig(async (t) => {
		const asking = await t.stoppedWork("Asking");
		const bundle = await t.start("Test bundle");
		const later = await t.stoppedWork("Later");
		const { store } = t.parts;
		const question = store.createDecision({ ownerConv: "main", scope: `work:${asking.id}`, workId: asking.id, sourceSessionPath: asking.sessionPath, sourceRequestId: "q",
			sourceCommandSeq: 1, method: "select", required: true, payload: { title: "Which one?", options: ["A", "B"] }, bindingState: "live" });
		await t.hold(asking, { handed_to: bundle.id });
		await t.at(5);
		await t.turn(bundle, () => t.report(bundle, "completed"));
		// Six seconds: an answer that takes longer than 30 to arrive is no longer on its way.
		await t.at(9.9);
		store.claimDecision(question.id, { expectedRevision: question.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "A" } },
			{ sourceSessionPath: asking.sessionPath, sourceRequestId: "q" });
		await t.at(10);
		deepStrictEqual([store.getDecision(question.id)!.status, t.card(asking).slice(0, 2), t.heard(later)], ["submitted", ["waiting", "work"], [[10, "stall_stopped"]]]);
		store.transitionDecision(question.id, store.getDecision(question.id)!.revision, { status: "delivered", reason: "guard" });
		await t.at(11);
		strictEqual(t.card(asking)[0], "completed");
	}) },
	{ name: "a stop of the user, a model error or a failed summary that main knew of when it gave the reason does not hide it; a later one does", run: withRig(async (t) => {
		const work = await t.stoppedWork();
		const fail = async () => { t.runs(work); t.event(work, "message_end", { message: { role: "assistant", stopReason: "error", errorMessage: "overloaded" } }); await t.ends(work); };
		await fail();
		await t.at(5);
		strictEqual(t.card(work)[0], "broken");
		// It fails again, and main says in that very moment that it waits.
		await fail();
		await t.hold(work, { wait: true });
		await t.at(8);
		deepStrictEqual(t.card(work), TOLD_TO_WAIT);
		await fail();
		await t.at(9);
		strictEqual(t.card(work)[0], "broken", "a new error is news");
		const other = await t.stoppedWork("Other");
		await t.at(10);
		for (const _ of [1, 2]) t.event(other, "compaction_end", { reason: "threshold", requestId: crypto.randomUUID(), outcome: "failed", failure: { kind: "provider" }, blocking: true });
		t.parts.store.noteAnswerStopped(other.id);
		await t.at(11);
		await t.hold(other, { wait: true, read_user_note: 1 });
		await t.at(12);
		deepStrictEqual(t.card(other), TOLD_TO_WAIT);
		await t.at(13);
		t.parts.store.noteAnswerStopped(other.id);
		deepStrictEqual(t.card(other)[3], "answer_stopped", "a later stop of the user");
	}) },
	{ name: "after a restart every reason stands, nothing is told twice, and a stop goes on from where it was", run: withRig(async (t) => {
		const [waits, given, stopped] = [await t.stoppedWork("Waits"), await t.stoppedWork("Given"), await t.stoppedWork("Stopped")];
		const bundle = await t.start("Test bundle");
		await t.tellQuietly(waits, { wait: true });
		await t.hold(given, { handed_to: bundle.id });
		await t.at(10);
		await t.at(70);
		await t.restart(100);
		await t.at(101);
		deepStrictEqual([waits, given, stopped].map(t.card), [TOLD_TO_WAIT, HANDED_OVER, STOPPED]);
		ok(Reflect.get(t.parts.watcher, "timer") !== null, "a work that waits does not take the next judgement from the others");
		await t.at(170 + 18);
		deepStrictEqual([t.card(stopped), t.heard(stopped)], [STOPPED, [[10, "stall_stopped"], [70, "stall_stopped"]]], "two hours after main heard the second time, not before");
		await t.at(190);
		deepStrictEqual(t.card(stopped), FAILED);
		await t.turn(bundle, () => t.report(bundle, "failed"));
		await t.restart(200);
		await t.at(201);
		deepStrictEqual([t.card(waits), t.card(given)[3], t.heard(waits)], [TOLD_TO_WAIT, "handover_lost", []]);
	}) },
	{ name: "while the engine is away, as during an update, a reason still shows and nothing is closed", run: withRig(async (t) => {
		const [waits, given] = [await t.stoppedWork("Waits"), await t.stoppedWork("Given")];
		const bundle = await t.start("Test bundle");
		await t.tellQuietly(waits, { wait: true });
		await t.hold(given, { handed_to: bundle.id });
		t.parts.watcher.pause();
		await t.parts.router.onStatus("disconnected");
		t.parts.store.recordWorkUpdate(bundle.id, { sourceKey: "late", kind: "completed", commandSeq: 1, summary: "done", details: {} });
		t.clock(5);
		t.parts.watcher.evaluate();
		deepStrictEqual([t.card(waits), t.card(given).slice(0, 2), t.work(given).status !== "completed"], [TOLD_TO_WAIT, ["waiting", "work"], true]);
		t.clock(30);
		t.parts.watcher.evaluate();
		deepStrictEqual(t.heard(given).map(([, reason]) => reason), ["handover_open"]);
		await t.connect();
		await t.at(31);
		deepStrictEqual([t.card(waits), t.card(given)], [TOLD_TO_WAIT, COMPLETED]);
	}) },
	{ name: "a work that stood still for long before the update, or while the computer slept, is told first and closed 2 hours later at the earliest", run: async (m) => {
		await withRig(async (t) => {
			const work = await t.stoppedWork();
			await t.at(10);
			// The version before told main once, after ten minutes, and nothing since.
			await t.restart(5 * HOUR);
			await t.at(5 * HOUR + 1);
			deepStrictEqual([t.card(work), t.heard(work)], [STOPPED, [[10, "stall_stopped"], [5 * HOUR, "stall_stopped"]]]);
			ok(t.told(work)[1]!.text.includes(iso(START + 7 * HOUR * MIN)), t.told(work)[1]!.text);
			await t.at(7 * HOUR - 1);
			deepStrictEqual(t.card(work), STOPPED);
			await t.at(7 * HOUR);
			deepStrictEqual(t.card(work), FAILED);
		})(m);
		await withRig(async (t) => {
			const work = await t.stoppedWork();
			for (const minutes of [8 * HOUR, 8 * HOUR + 49, 8 * HOUR + 50, 10 * HOUR + 49]) await t.at(minutes);
			deepStrictEqual([t.card(work), t.heard(work).map(([minute]) => minute)], [STOPPED, [8 * HOUR, 8 * HOUR + 50]]);
			await t.at(10 * HOUR + 50);
			deepStrictEqual(t.card(work), FAILED);
		})(m);
	} },
	{ name: "a work that reported that it waits, or that it did its instruction, is never closed: main hears of it once, after 24 hours", run: async (m) => {
		for (const kind of ["waiting", "completed"] as const) await withRig(async (t) => {
			const work = await t.start("Merge turn");
			await t.turn(work, () => t.report(work, kind, "Step one is done", "instruction"));
			for (const minutes of [10, 61, 3 * HOUR + 1, DAY - 1]) await t.at(minutes);
			deepStrictEqual([t.card(work).slice(0, 2), t.heard(work)], [["waiting", kind === "completed" ? "instruction" : null], []]);
			for (const minutes of [DAY, DAY + 1, 2 * DAY, 5 * DAY]) await t.at(minutes);
			deepStrictEqual([t.card(work)[0], t.heard(work)], ["waiting", [[DAY, `reported_waiting`]]], kind);
			const { text } = t.told(work)[0]!;
			for (const way of ["zgw_work_send", "handed_to", "zgw_work_close"]) ok(text.includes(way), `${way} in: ${text}`);
			ok(t.note(work)!.includes("Step one is done"));
		})(m);
	} },
	{ name: "a long wait main already heard of in the same quiet period is not told again after 24 hours", run: withRig(async (t) => {
		const work = await t.start("Long build");
		t.session(work.sessionPath).background = 1;
		await t.turn(work, () => t.report(work, "waiting", "The build runs"));
		for (const minutes of [149, 150, DAY, DAY + HOUR]) await t.at(minutes);
		deepStrictEqual([t.card(work)[0], t.heard(work)], ["waiting", [[150, "reported_waiting"]]]);
	}) },
	{ name: "a work that waited for its own command and did not go on when that ended has stopped: 10 minutes, 1 hour, 3 hours from that end", run: async (m) => {
		await withRig(async (t) => {
			const work = await t.start("Long build");
			t.session(work.sessionPath).background = 1;
			await t.turn(work, () => t.report(work, "waiting", "The build runs"));
			await t.at(30);
			t.session(work.sessionPath).background = 0;
			await t.at(31);
			for (const after of [11, 61, 3 * HOUR - 1]) await t.at(30 + after);
			deepStrictEqual([t.card(work)[3], t.heard(work).map(([, reason]) => reason)], ["stall_wait_ended", ["stall_wait_ended", "stall_wait_ended"]]);
			await t.at(30 + 3 * HOUR + 2);
			deepStrictEqual(t.card(work), FAILED);
		})(m);
		await withRig(async (t) => {
			const work = await t.start("Heavy tests");
			await t.turn(work, () => t.report(work, "waiting", "The tests run"));
			t.heavy.ended = [{ pid: 14, kind: "test", command: "bun run test:all", startedAt: iso(START), session: work.sessionPath.split("/").at(-1), root: null, endedAt: iso(START + 30 * MIN),
				exitCode: 0, signal: null, timedOut: false, limitMs: 150 * MIN }];
			for (const after of [10, 60, 3 * HOUR - 1]) await t.at(30 + after);
			deepStrictEqual([t.card(work)[3], t.heard(work)], ["stall_slot_ended", [[40, "stall_slot_ended"], [90, "stall_slot_ended"]]]);
			await t.at(30 + 3 * HOUR);
			deepStrictEqual(t.card(work), FAILED);
		})(m);
	} },
	// Of 489 past stops that nothing explained, 38 went on after more than three hours: 29 by an instruction of main, 3 by a gateway notice and
	// these 6 by themselves (.omo/evidence/931-wait-reason/resume-times.md).
	{ name: "the works that went on by themselves after more than three hours had something of their own left, so none of them is a stop or is closed", run: withRig(async (t) => {
		const ask = (work: WorkItem) => t.parts.store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath: work.sessionPath, sourceRequestId: "q",
			sourceCommandSeq: 1, method: "question", required: true, payload: { questions: [] }, bindingState: "live" });
		const works = new Map<string, WorkItem>();
		for (const [name, { question = false, running = false, ...left }] of Object.entries<{ question?: boolean; running?: boolean; children?: number; background?: number }>({
			"b378c7c3 waits in its question": { question: true, running: true },
			"8a5b5044 on 12-05 waits for an answer beside a sub-task": { question: true, children: 1 },
			"8a5b5044 on 11-29 has a sub-task": { children: 1 },
			"8a5b5044 on 12-09 has a sub-task": { children: 1 },
			"87446d2b has 8 monitors and a sub-task": { background: 8, children: 1 },
			"cb919081 has 5 monitors and a sub-task": { background: 5, children: 1 },
		})) {
			const work = await t.start(name);
			Object.assign(t.session(work.sessionPath), left);
			t.runs(work);
			await t.report(work, "progress");
			if (question) ask(work);
			if (!running) await t.ends(work);
			works.set(name, work);
		}
		for (const minutes of [11, 61, 3 * HOUR, 3 * HOUR + 1, 6 * HOUR, DAY + HOUR]) {
			await t.at(minutes);
			for (const [name, work] of works) deepStrictEqual([t.card(work)[2], t.parts.store.openWorks("main").some(({ id }) => id === work.id)], [false, true], `${name}, after ${minutes} min`);
		}
	}) },
	{ name: "main closes a work that waits or is handed over even when it never reported on its last instruction; without a reason that is refused", run: withRig(async (t) => {
		const bundle = await t.start("Test bundle");
		for (const fields of [{ wait: true }, { handed_to: bundle.id }]) {
			const work = await t.start(`Quiet ${Object.keys(fields)[0]}`);
			await t.turn(work);
			const close = () => t.request("close", { work_id: work.id, summary: "The bundle has it" });
			await rejects(close(), refusal("work_still_running"));
			await t.hold(work, fields);
			await t.at(5);
			deepStrictEqual([t.card(work)[0], t.heard(work)], ["waiting", []], "and it is not asked for a report");
			await close();
			deepStrictEqual([t.work(work).status, t.work(work).statusReason], ["completed", "The bundle has it"]);
		}
	}) },
	{ name: "the wait of an instruction is a true or false, asks for no report, and does not go with a retry", run: withRig(async (t) => {
		const work = await t.stoppedWork();
		const send = (fields: Record<string, unknown>) => t.request("send", { work_id: work.id, instructions: "Wait", ...fields });
		for (const fields of [{ wait: "yes" }, { wait: true, no_report: false }]) await rejects(send(fields), refusal("invalid_wait", 400));
		await rejects(t.request("send", { work_id: work.id, retry_command_id: "c", wait: true }), refusal("invalid_retry", 400));
		const { command } = await send({ wait: true }) as { command: WorkCommand };
		deepStrictEqual(command.payload, { instructions: "Wait", report: "none", wait: true });
		const plain = await send({ wait: false }) as { command: WorkCommand };
		deepStrictEqual(plain.command.payload, { instructions: "Wait" });
		const gone = await t.start("Gone");
		const lost = t.parts.store.addWorkCommand(gone.id, { kind: "instruct", requestKey: "again", sourceSessionPath: "main", payload: { instructions: "Wait", report: "none", wait: true } });
		t.clock(5);
		deepStrictEqual(t.parts.store.addWorkCommand(gone.id, { kind: "instruct", requestKey: "again", sourceSessionPath: "main", payload: { instructions: "Wait", report: "none", wait: true } }), lost);
		strictEqual(t.parts.store.standingHold(gone.id)!.at, iso(START), "a repeated call is the same call");
	}) },
	{ name: "main gets the hold tool and the wait of an instruction; a work session gets neither", run: (m) => {
		type Api = Parameters<Modules["bridge"]["default"]>[0];
		type Tool = Parameters<Api["registerTool"]>[0];
		const register = (context: Record<string, string>, sessionKind: string) => {
			const tools = new Map<string, Tool>();
			m.bridge.default({ sessionKind, sessionContext: context, rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } }, on() {}, appendEntry() {},
				registerTool(tool: Tool) { tools.set(tool.name, tool); } } as unknown as Api);
			return tools;
		};
		const main = register({ zgw_role: "main", zgw_conv: "main" }, "interactive");
		const fields = (name: string) => Object.keys((main.get(name)!.parameters as { properties: object }).properties);
		for (const name of ["wait", "handed_to", "cancel", "work_id"]) ok(fields("zgw_work_hold").includes(name), name);
		ok(fields("zgw_work_send").includes("wait"));
		strictEqual(register({ zgw_role: "work", zgw_work: "w1", zgw_conv: "main" }, "worker").has("zgw_work_hold"), false);
	} },
	{ name: "going back to the version before keeps the database as it is", run: withRig(async (t, m) => {
		const work = await t.stoppedWork();
		await t.hold(work, { wait: true });
		const live = join(t.dir, "gateway.sqlite"), backup = join(t.dir, "backup.sqlite");
		t.parts.store["db"].exec("PRAGMA wal_checkpoint(TRUNCATE)");
		copyFileSync(live, backup);
		// The backup an update took on the version before: every table but the new one.
		const before = new Database(backup);
		before.exec("DROP TABLE work_holds");
		before.close();
		strictEqual(m.keep.keepRecords(backup, live), "unchanged");
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	work: await import(join(src, "work.ts")), store: await import(join(src, "store.ts")), watch: await import(join(src, "work-watch.ts")), status: await import(join(src, "work-status.ts")),
	cache: await import(join(src, "cache-warm.ts")), keep: await import(join(src, "update/keep-records.ts")), bridge: await import(join(root, "host/omo-bridge/task-control.ts")),
});
