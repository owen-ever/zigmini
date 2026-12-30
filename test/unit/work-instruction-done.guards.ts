import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoEvent, OmoStatus } from "../../src/omo/client.ts";
import type { StoredEvent, WorkCommand, WorkItem, WorkUpdate } from "../../src/store.ts";
import { load as loadLine, type Modules as LineModules, turns, withRig as withHub } from "../fixtures/message-line.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { judge, T0 } from "./work-watch-stall.guards.ts";

// Bug 767 guards: a report that finishes one instruction leaves the work open, and a work that reported that it waits stays waiting.
// The real store, router and work watcher run; only the engine's far side is a fake.
/** The gateway's token in the requests of these checks. */
const TOKEN = "guard";

export interface Modules {
	readonly work: typeof import("../../src/work.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly watch: typeof import("../../src/work-watch.ts");
	readonly status: typeof import("../../src/work-status.ts");
	readonly policy: typeof import("../../src/omo-check-policy.ts");
	readonly bridge: typeof import("../../host/omo-bridge/task-control.ts");
	/** The hub and what its test rig needs. */
	readonly line: LineModules;
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: "export function instructionDone(" },
	{ file: "src/store.ts", anchor: "completeWork(workId: string, sourceKey: string, summary: string): void {" },
	{ file: "src/store.ts", anchor: "isScheduledWork(workId: string): boolean {" },
	{ file: "src/store.ts", anchor: "const keeps = request.kind !== \"instruct\"", lines: 3 },
	{ file: "src/store.ts", anchor: "standingWait(workId: string): WorkUpdate | null {" },
	{ file: "src/store.ts", anchor: "private reportsOnLastAsked(workId: string)" },
	{ file: "src/store.ts", anchor: "const nextStatus = instructionDone(report)", lines: 1 },
	{ file: "src/store.ts", anchor: "if (status !== work.status && terminalWork(status)) this.closeWorkDecisions(", lines: 1 },
	{ file: "src/store.ts", anchor: "private closeWorkDecisions(workId: string" },
	{ file: "src/work.ts", anchor: "function turnCut(entries" },
	{ file: "src/work.ts", anchor: '["start", "send", "list", "get", "cancel", "close", "check", "hold", "report"', lines: 1 },
	{ file: "src/work.ts", anchor: 'if (request.operation === "close") {' },
	{ file: "src/work.ts", anchor: "{ detail: WORK_STILL_RUNNING }", lines: 1 },
	{ file: "src/work.ts", anchor: '// Bug 767: only scope "work" ends the work.', lines: 9 },
	{ file: "src/work.ts", anchor: "private commit<T>(work: WorkItem" },
	{ file: "src/work.ts", anchor: "private sessionLost(work: WorkItem" },
	{ file: "src/work.ts", anchor: 'this.sessionLost(this.work(workId), "session_closed");', lines: 1 },
	{ file: "src/work.ts", anchor: "// Bug 767: a work that reported that it waits goes on waiting", lines: 4 },
	{ file: "src/work-watch.ts", anchor: "function stored({ work, updates }: JudgeInput" },
	{ file: "src/work-watch.ts", anchor: "function instructionWait(report: WorkUpdate)" },
	{ file: "src/work-watch.ts", anchor: 'return { state: "waiting", ...instructionWait(report)', lines: 1 },
	{ file: "src/work-watch.ts", anchor: 'if (!input.ready) return held ?? stored(input, "omo_not_ready");', lines: 1 },
	{ file: "src/work-watch.ts", anchor: 'if (!command) return stored(input, "no_command");', lines: 1 },
	{ file: "src/work-watch.ts", anchor: 'if (live.streaming === null) return unread(input, config, held ?? stored(input, "runtime_unknown"), command);', lines: 1 },
	{ file: "src/hub.ts", anchor: "...(instructionDone(update) ? { instruction_done: true } : {})", lines: 1 },
	{ file: "src/hub.ts", anchor: "let room = WORK_WAKE_DETAILS;", lines: 8 },
	{ file: "src/hub.ts", anchor: "const notClosed = ({ kind, workId }: WorkUpdate) => {" },
	{ file: "src/hub.ts", anchor: "(carried.some((update) => \"not_closed\" in update)", lines: 1 },
	{ file: "src/hub.ts", anchor: "(carried.some((update) => \"details_left_out\" in update)", lines: 1 },
	{ file: "src/hub.ts", anchor: "(updates.some(instructionDone) ?", lines: 1 },
	{ file: "src/omo-check-policy.ts", anchor: 'const kind = instructionDone(update) ? "completed" : update.kind;', lines: 1 },
	{ file: "host/omo-bridge/task-control.ts", anchor: "function reportScope({ kind, scope }: Params)" },
	{ file: "host/omo-bridge/task-control.ts", anchor: 'for (const operation of isMain ? ["start", "send", "list", "get", "cancel", "close"', lines: 1 },
	{ file: "host/omo-bridge/task-control.ts", anchor: "kind: params.kind, ...reportScope(params)", lines: 1 },
];

type Entry = { id: string; type: string; customType?: string; data?: unknown; message?: { role: string; stopReason?: string } };
type Kind = "completed" | "waiting" | "progress" | "question";
interface Extra { readonly scope?: "instruction" | "work"; readonly details?: unknown; readonly id?: string }

const SIGNAL_LIMIT_MS = 5_000;

function rig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-instruction-done-"));
	const store = new m.store.Store(dir);
	const main = join(dir, "main.jsonl");
	store.createConversation("main", "main");
	store.setThread("main", main);
	const other = join(dir, "other.jsonl");
	store.createConversation("other", "other");
	store.setThread("other", other);
	const entries = new Map<string, Entry[]>();
	const sessions = new Map<string, Record<string, unknown>>([[main, "main"], [other, "other"]].map(([path, conv]) =>
		[path!, { sessionId: path, sessionPath: path, status: "open", role: "main", conv }]));
	/** What the router passed on: updates, ended works and how often it refreshed the decisions and told the merge queue of an end. */
	const told = { updates: 0, ended: [] as string[], decisions: 0, mergeEnds: 0, published: [] as StoredEvent[] };
	const errors: unknown[] = [];
	const prompts: string[] = [];
	const settled: (() => void)[] = [];
	let streaming = false;
	/** The engine's lifecycle of a stopped session, and what happens while a state read is on its way. */
	const engine = { lifecycle: IDLE as unknown, reading: () => {}, interrupts: [] as unknown[] };
	const omo = {
		currentStatus: "ready" as OmoStatus,
		send() {},
		async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
			let result: unknown = {};
			const sid = String(params.sessionId);
			if (type === "list_sessions") result = { sessions: [...sessions.values()] };
			else if (type === "open_session") {
				const path = String(params.sessionPath);
				const workId = store.listConversations().flatMap((conv) => store.openWorks(conv.id)).find((work) => work.sessionPath === path)?.id;
				sessions.set(path, { sessionId: path, sessionPath: path, status: "open", role: "work", workId, conv: "main" });
				result = { sessionId: path, state: { pendingQuestions: [] } };
			} else if (type === "extension_request") result = sessions.get(sid);
			else if (type === "get_state") {
				engine.reading();
				result = { isStreaming: streaming, lifecycle: engine.lifecycle };
			}
			else if (type === "get_entries") {
				const all = entries.get(sid) ?? [];
				result = { entries: all.slice(params.since === undefined ? 0 : all.findIndex((entry) => entry.id === params.since) + 1) };
			} else if (type === "prompt") {
				prompts.push(String(params.clientInputId));
				result = { disposition: "started" };
			} else if (type === "interrupt") engine.interrupts.push(params.background);
			return result as T;
		},
	};
	const router = new m.work.WorkRouter(store, omo, {
		sessionDir: dir, permissionPreset: "read-only", onPublished: (event) => told.published.push(event), onError: (error) => errors.push(error),
		onUpdate: () => { told.updates++; }, onWorkEnded: (id) => told.ended.push(id), onDecisionsChanged: () => { told.decisions++; },
		onSettled: () => settled.shift()?.(),
	});

	router["merges"].workEnded = async () => { told.mergeEnds++; return []; };

	/** A work whose start command the engine took. */
	const start = async (instructions: string): Promise<{ work: WorkItem; command: WorkCommand }> => {
		await router.onStatus("ready");
		const created = store.createWork({ ownerConv: "main", title: "Work in steps", goal: "Do steps 1, 2 and 3", cwd: dir, sessionPath: join(dir, "work.jsonl"),
			requestKey: "start", sourceSessionPath: main, payload: { instructions } });
		await router.dispatch(created.work.id);
		deepStrictEqual(prompts, [created.command.id], "the engine took the start command");
		return created;
	};
	const event = (work: WorkItem, type: string, fields: Record<string, unknown> = {}) =>
		strictEqual(router.onEvent({ type, sessionId: work.sessionPath, ...fields } as OmoEvent), true, `the router took ${type}`);
	const turnStarts = (work: WorkItem) => {
		streaming = true;
		event(work, "agent_start");
	};
	/** The turn ends; resolves when the router has read the stopped session. */
	const turnEnds = async (work: WorkItem) => {
		const read = Promise.withResolvers<void>();
		settled.push(read.resolve);
		const limit = setTimeout(() => read.reject(new Error("the router did not read the settled session")), SIGNAL_LIMIT_MS);
		streaming = false;
		event(work, "agent_settled");
		try { await read.promise; } finally { clearTimeout(limit); }
	};
	/** The work calls its report tool: the session entry first, then the request, as host/omo-bridge/task-control.ts sends them. */
	const report = async (work: WorkItem, command: WorkCommand, kind: Kind, summary: string, extra: Extra = {}) => await send(work, reportEntry(work, command, kind, summary, extra));
	const write = (work: WorkItem, entry: Entry) => entries.set(work.sessionPath, [...entries.get(work.sessionPath) ?? [], entry]);
	const reportEntry = (work: WorkItem, command: WorkCommand, kind: Kind, summary: string, { scope, details = {}, id = `report-${kind}-${command.seq}` }: Extra = {}) => {
		const data = { report_id: JSON.stringify([work.sessionPath, id]), work_id: work.id, command_id: command.id, command_seq: command.seq, kind, ...(scope ? { scope } : {}), summary, details };
		const entry = { id, type: "custom", customType: "zgw.work_report", data };
		write(work, entry);
		return entry;
	};
	const send = async (work: WorkItem, { id, data }: ReturnType<typeof reportEntry>) => {
		const { update } = await router.request({ operation: "report", sourceSessionPath: work.sessionPath, requestKey: data.report_id, payload: { work_id: work.id, entry_id: id, report: data } }) as { update: WorkUpdate };
		return update;
	};
	/** A session calls zgw_work_close. */
	let calls = 0;
	const close = (payload: Record<string, unknown>, source = main) =>
		router.request({ operation: "close", sourceSessionPath: source, requestKey: JSON.stringify([source, `close-${++calls}`]), payload });
	const ask = (work: WorkItem, required: boolean, bindingState: "live" | "expired" | "unknown" = "live", id = `${required ? "required" : "optional"}-${bindingState}`) => store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath: work.sessionPath,
		sourceRequestId: id, sourceCommandSeq: 1, method: "select", required, payload: { title: "Step 2", options: ["A", "B"] }, bindingState });
	/** One turn that does the instruction and ends on this report. */
	const reportingTurn = async (work: WorkItem, command: WorkCommand, kind: Kind, summary: string, extra?: Extra) => {
		turnStarts(work);
		await report(work, command, kind, summary, extra);
		await turnEnds(work);
	};
	const status = (work: WorkItem) => store.getWork(work.id)!.status;
	/** What the card shows now, and what it shows right after a gateway restart, before the engine is read. Printed as evidence only. */
	const printCard = (label: string, work: WorkItem) => {
		const watcher = () => new m.watch.WorkWatcher(store, { requestStatus() {}, alerted() {}, changed() {}, sessionActivityAt: () => null });
		const [connected, restarted] = [watcher(), watcher()];
		connected.beginObserving();
		connected.resume();
		connected.runtime(work.id, false);
		connected.childTasks(work.id, []);
		connected.lifecycle(work.id, IDLE);
		const now = store.getWork(work.id)!;
		console.log(`CARD ${label}: stored=${now.status}/${now.statusReason} connected=${connected.verdict(now).state}/${connected.verdict(now).reason} after_restart=${restarted.verdict(now).state}`);
		connected.stop();
		restarted.stop();
	};
	const cleanup = () => { router.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { dir, main, other, store, router, omo, engine, errors, prompts, told, start, event, turnStarts, turnEnds, write, reportEntry, send, report, reportingTurn, close, ask, status, printCard, cleanup };
}

/** The engine's lifecycle of a session in which nothing runs. */
const IDLE = { state: "done", waitingOn: { children: 0, background: [] } };

const withRig = (run: (t: ReturnType<typeof rig>) => Promise<void>) => async (m: Modules) => {
	const t = rig(m);
	try {
		await run(t);
		deepStrictEqual(t.errors, []);
	} finally { t.cleanup(); }
};

/** A work that did its instruction and reported that it waits. */
async function waitingWork(t: ReturnType<typeof rig>): Promise<WorkItem> {
	const { work, command } = await t.start("Do step 1, then wait for the next instruction");
	await t.reportingTurn(work, command, "waiting", "Step 1 is done");
	strictEqual(t.status(work), "waiting", "set-up: the report made the work wait");
	return work;
}

/** A work whose report finished its instruction. */
async function finishedInstruction(t: ReturnType<typeof rig>): Promise<{ work: WorkItem; command: WorkCommand }> {
	const started = await t.start("Do step 1 only. Steps 2 and 3 follow in later instructions");
	await t.reportingTurn(started.work, started.command, "completed", "Step 1 is done", { scope: "instruction" });
	return started;
}

const MIN = 60_000;

/** The real watcher on the work's stored record. `at` judges that long after it began; nothing here waits for time. */
function watching(m: Modules, t: ReturnType<typeof rig>, work: WorkItem) {
	const began = Date.now() + 1_000;
	const watcher = new m.watch.WorkWatcher(t.store, { requestStatus() {}, alerted() {}, changed() {}, sessionActivityAt: () => null }, m.watch.DEFAULT_WATCH, () => began);
	const at = (ms: number) => {
		const verdict = watcher.verdict(t.store.getWork(work.id)!, began + ms);
		return [verdict.state, verdict.waitingFor ?? null, verdict.reason, verdict.action ?? null];
	};
	/** The gateway has read the engine: the work stopped, and this is its lifecycle. */
	const read = (lifecycle: unknown = IDLE) => {
		watcher.runtime(work.id, false);
		watcher.childTasks(work.id, []);
		watcher.lifecycle(work.id, lifecycle);
	};
	return { watcher, at, read };
}

const refusal = (code: string, status?: number) => (error: unknown) => {
	const refused = error as { code?: string; status?: number };
	return refused.code === code && (status === undefined || refused.status === status);
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "(a) a report that finishes step 1 of 3 leaves the work waiting", run: withRig(async (t) => {
		const { work, command } = await t.start("Do step 1 only. Steps 2 and 3 follow in later instructions");
		await t.reportingTurn(work, command, "completed", "Step 1 is done");
		t.printCard("(a)", work);
		strictEqual(t.status(work), "waiting", "status after the report on step 1");
	}) },
	{ name: "(b) a report that finishes step 1 of 3 leaves the work's optional question open", run: withRig(async (t) => {
		const { work, command } = await t.start("Do step 1 only. Steps 2 and 3 follow in later instructions");
		const question = t.store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath: work.sessionPath,
			sourceRequestId: "optional", sourceCommandSeq: command.seq, method: "select", required: false, payload: { title: "Step 2", options: ["A", "B"] }, bindingState: "live" });
		strictEqual(question.status, "pending", "set-up: the question is open");
		await t.reportingTurn(work, command, "completed", "Step 1 is done");
		const after = t.store.getDecision(question.id)!;
		deepStrictEqual([after.status, after.reason], ["pending", null], "the question after the report on step 1");
	}) },
	{ name: "(c1) a waiting work that gets a merge notice waits again after that turn", run: withRig(async (t) => {
		const work = await waitingWork(t);
		t.router["sendNotices"]([{ to: work.id, kind: "upcoming", from: { workId: "other-work", title: "Other", branch: "feat/other" }, repo: "/repo", target: "dev",
			files: ["a.ts"], docsOnly: false, mergedSha: null, key: "notice-1" }]);
		const steps = [t.status(work)];
		await t.router.dispatch(work.id);
		strictEqual(t.prompts.length, 2, "the engine took the notice");
		t.turnStarts(work);
		steps.push(t.status(work));
		await t.turnEnds(work);
		steps.push(t.status(work));
		console.log(`STATUS (c1) notice stored, turn started, turn ended: ${steps.join(", ")}`);
		t.printCard("(c1)", work);
		strictEqual(t.status(work), "waiting", "status after the notice's turn");
	}) },
	{ name: "(c2) a waiting work that wakes by itself waits again after that turn", run: withRig(async (t) => {
		const work = await waitingWork(t);
		t.turnStarts(work);
		await t.turnEnds(work);
		t.printCard("(c2)", work);
		strictEqual(t.status(work), "waiting", "status after a turn without a command or a report");
	}) },
	{ name: "(d1) a waiting work stays waiting when its session closes", run: withRig(async (t) => {
		const work = await waitingWork(t);
		t.event(work, "session_closed", { reason: "released" });
		t.printCard("(d1)", work);
		strictEqual(t.status(work), "waiting", "status after the session closed");
	}) },
	{ name: "(d2) a waiting work stays waiting when the engine goes away and comes back", run: withRig(async (t) => {
		const work = await waitingWork(t);
		await t.router.onStatus("disconnected");
		const away = t.status(work);
		await t.router.onStatus("ready");
		await t.router.reconcile(work.id);
		console.log(`STATUS (d2) engine away, engine back: ${away}, ${t.status(work)}`);
		t.printCard("(d2)", work);
		strictEqual(t.status(work), "waiting", "status after the engine came back");
	}) },
	// What a fix must keep: a work that never said that it waits is still marked when it stops or loses its session.
	{ name: "(kept) a work that stops without any report is still unknown", run: withRig(async (t) => {
		const { work } = await t.start("Do step 1");
		t.turnStarts(work);
		await t.turnEnds(work);
		const { status, statusReason } = t.store.getWork(work.id)!;
		deepStrictEqual([status, statusReason], ["unknown", "runtime_not_running"]);
	}) },
	{ name: "(kept) a waiting work that got a new instruction and stops without a report is still unknown", run: withRig(async (t) => {
		const work = await waitingWork(t);
		t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: "step-2", sourceSessionPath: "main", payload: { instructions: "Do step 2" } });
		await t.router.dispatch(work.id);
		strictEqual(t.prompts.length, 2, "the engine took step 2");
		t.turnStarts(work);
		await t.turnEnds(work);
		strictEqual(t.status(work), "unknown");
	}) },
	{ name: "(kept) a running work whose session closes is still unknown", run: withRig(async (t) => {
		const { work } = await t.start("Do step 1");
		t.turnStarts(work);
		t.event(work, "session_closed", { reason: "released" });
		const { status, statusReason } = t.store.getWork(work.id)!;
		ok(status === "unknown" && statusReason === "session_closed", `${status}/${statusReason}`);
	}) },
	{ name: "a completed report with scope work ends the work and closes its optional question", run: withRig(async (t) => {
		const { work, command } = await t.start("Do the whole work");
		const question = t.ask(work, false);
		t.turnStarts(work);
		const { decisions, updates } = t.told;
		const update = await t.report(work, command, "completed", "All steps are done", { scope: "work", details: { checks: 3 } });
		deepStrictEqual([update.kind, update.details], ["completed", { checks: 3 }]);
		deepStrictEqual([t.status(work), t.told.updates - updates, t.told.mergeEnds, t.told.decisions - decisions], ["completed", 1, 1, 1]);
		const after = t.store.getDecision(question.id)!;
		deepStrictEqual([after.status, after.reason, after.revision], ["closed", "work_completed", question.revision + 1]);
		await t.turnEnds(work);
	}) },
	{ name: "a finished instruction is stored as a wait with its mark and its details, with the scope or from an older session", run: withRig(async (t) => {
		const { work, command } = await t.start("Do step 1 only");
		const { updates } = t.told;
		const stored = async (extra: Extra) => { const { kind, details } = await t.report(work, command, "completed", "Step 1 is done", extra); return [kind, details]; };
		deepStrictEqual(await stored({ id: "scoped", scope: "instruction", details: { checks: 3 } }), ["waiting", { checks: 3, instruction_done: true }]);
		deepStrictEqual(await stored({ id: "older", details: { checks: 3 } }), ["waiting", { checks: 3, instruction_done: true }]);
		deepStrictEqual(await stored({ id: "text", details: "three checks" }), ["waiting", { details: "three checks", instruction_done: true }]);
		deepStrictEqual([t.status(work), t.told.updates - updates, t.told.mergeEnds], ["waiting", 3, 0]);
		strictEqual(t.store.unreportedWorkUpdates("main").length, 3, "main hears of each");
		const { kind, details } = await t.report(work, command, "waiting", "Waiting for a build", { details: { build: 1 } });
		deepStrictEqual([kind, details], ["waiting", { build: 1 }], "a plain wait is no finished instruction");
	}) },
	{ name: "a scheduled run ends on a completed report without a scope, and stays open on a finished instruction", run: withRig(async (t) => {
		const due = "2026-12-24T00:00:00.000Z";
		const scheduled = async (name: string, extra: Extra) => {
			await t.router.onStatus("ready");
			const run = t.store.createScheduledRun({ name, rule: { kind: "daily", time: "09:00" }, contentKind: "script", content: "echo hi\n", cwd: t.dir,
				scriptTimeoutS: 60, workLimitMin: 120, enabled: true, createdBy: "web" }, due);
			t.store.claimScheduledOccurrence({ scheduleId: run.id, dueAt: due, source: "timer", slot: "a", now: due });
			const { workId } = t.store.finishScheduledOccurrence({ scheduleId: run.id, dueAt: due },
				{ kind: "started", work: { title: name, goal: "Run it", cwd: t.dir, instructions: "do it", sessionDir: t.dir } }, due)!;
			await t.router.dispatch(workId!);
			const work = t.store.getWork(workId!)!;
			await t.report(work, t.store.latestWorkCommand(work.id)!, "completed", "Done", extra);
			return t.status(work);
		};
		deepStrictEqual([await scheduled("older session", {}), await scheduled("whole", { scope: "work" }), await scheduled("step", { scope: "instruction" })],
			["completed", "completed", "waiting"]);
	}) },
	{ name: "an engine check ends on a completed report without a scope, so its silent result leaves no open work", run: withRig(async (t) => {
		await t.router.onStatus("ready");
		const { workId } = t.store.createOmoCheck("5.1.200", { ownerConv: "main", title: "Check", goal: "Check it", cwd: t.dir, sessionPath: join(t.dir, "check.jsonl"),
			requestKey: "omo-check:5.1.200", sourceSessionPath: "/internal/omo-check", payload: { automation: "omo-check" } });
		await t.router.dispatch(workId!);
		const work = t.store.getWork(workId!)!;
		await t.report(work, t.store.latestWorkCommand(work.id)!, "completed", "Checked", { details: { verdict: "가능", requiresUserAction: false } });
		strictEqual(t.status(work), "completed");
	}) },
	{ name: "a report stored as completed before the scope existed keeps its kind when it is read again", run: withRig(async (t) => {
		const { work, command } = await t.start("Do the whole work");
		const entry = t.reportEntry(work, command, "completed", "All done");
		t.store.recordWorkUpdate(work.id, { sourceKey: entry.data.report_id, kind: "completed", commandSeq: command.seq, summary: "All done", details: {} });
		await t.router.reconcile(work.id);
		const { updates } = t.told;
		strictEqual((await t.send(work, entry)).kind, "completed");
		const reports = t.store["listWorkUpdates"](work.id).filter((update) => update.kind !== "observation");
		deepStrictEqual([t.status(work), reports.length, t.told.updates - updates, t.told.mergeEnds], ["completed", 1, 0, 0], "read again, it is no news");
	}) },
	{ name: "a finished instruction closes no question: the work waits for a required answer, also after a turn of its own", run: withRig(async (t) => {
		const { work, command } = await t.start("Do step 1 only");
		const question = t.ask(work, true);
		await t.reportingTurn(work, command, "completed", "Step 1 is done", { scope: "instruction" });
		strictEqual(t.status(work), "waiting_input", "after the report");
		t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: "notice", sourceSessionPath: "main", payload: { instructions: "n", notice: "merge" } });
		strictEqual(t.status(work), "waiting_input", "a notice answers nothing");
		await t.router.dispatch(work.id);
		t.turnStarts(work);
		strictEqual(t.status(work), "running");
		await t.turnEnds(work);
		const { status, statusReason } = t.store.getWork(work.id)!;
		deepStrictEqual([status, statusReason, t.store.getDecision(question.id)!.status], ["waiting_input", "Step 1 is done", "pending"]);
	}) },
	{ name: "a turn that a model error or an abort cut does not go back to the wait; one that recovered does", run: withRig(async (t) => {
		const { work } = await finishedInstruction(t);
		const turn = async (...stops: string[]) => {
			t.turnStarts(work);
			for (const stopReason of stops) t.write(work, { id: crypto.randomUUID(), type: "message", message: { role: "assistant", stopReason } });
			t.write(work, { id: crypto.randomUUID(), type: "message", message: { role: "user" } });
			await t.turnEnds(work);
			const { status, statusReason } = t.store.getWork(work.id)!;
			return [status, statusReason];
		};
		deepStrictEqual(await turn("error"), ["unknown", "runtime_not_running"]);
		deepStrictEqual(await turn("error", "stop"), ["waiting", "Step 1 is done"]);
		deepStrictEqual(await turn("aborted"), ["unknown", "runtime_not_running"]);
	}) },
	{ name: "a work whose answer the user stopped waits again after a turn, and one that a model error cut does not", run: withRig(async (t) => {
		const { work } = await t.start("Do step 1");
		t.turnStarts(work);
		t.store.noteAnswerStopped(work.id);
		const turn = async (stopReason: string) => {
			t.turnStarts(work);
			t.write(work, { id: crypto.randomUUID(), type: "message", message: { role: "assistant", stopReason } });
			await t.turnEnds(work);
			const { status, statusReason } = t.store.getWork(work.id)!;
			return [status, statusReason];
		};
		deepStrictEqual(await turn("stop"), ["waiting", "answer_stopped"]);
		deepStrictEqual(await turn("error"), ["unknown", "runtime_not_running"]);
	}) },
	{ name: "a cancel changes no state of a waiting work by itself", run: withRig(async (t) => {
		const { work } = await finishedInstruction(t);
		t.store.addWorkCommand(work.id, { kind: "cancel", requestKey: "cancel", sourceSessionPath: t.main, payload: { reason: "enough", mode: "cooperative" } });
		deepStrictEqual([t.status(work), t.store.getWork(work.id)!.statusReason], ["waiting", "Step 1 is done"]);
	}) },
	{ name: "a wait stands until a newer report or instruction, and an instruction without a report keeps it", run: withRig(async (t) => {
		const { work, command } = await finishedInstruction(t);
		const now = () => { const { status, statusReason } = t.store.getWork(work.id)!; return [status, statusReason]; };
		const send = async (key: string, payload: Record<string, unknown>) => {
			t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: key, sourceSessionPath: "main", payload });
			const stored = now();
			await t.router.dispatch(work.id);
			t.turnStarts(work);
			await t.turnEnds(work);
			return [stored, now()];
		};
		deepStrictEqual(await send("notice", { instructions: "n", notice: "merge" }), [["waiting", "Step 1 is done"], ["waiting", "Step 1 is done"]]);
		deepStrictEqual(await send("later", { instructions: "wait for step 2", report: "none" }), [["submitted", null], ["waiting", "Step 1 is done"]]);
		await t.reportingTurn(work, command, "progress", "Went on");
		deepStrictEqual(now(), ["unknown", "runtime_not_running"], "progress is no wait");
		deepStrictEqual((await send("notice-2", { instructions: "n", notice: "merge" }))[0], ["submitted", null], "a notice to a work that does not wait");
	}) },
	{ name: "main closes a work whose goal is met: completed, its optional question closed, nothing sent and nobody woken", run: withRig(async (t) => {
		const { work } = await finishedInstruction(t);
		const question = t.ask(work, false);
		const [prompts, unreported, updates] = [t.prompts.length, t.store.unreportedWorkUpdates("main").length, t.told.updates];
		deepStrictEqual(await t.close({ work_id: work.id, summary: "The goal is met" }), { work_id: work.id, status: "completed", previous_status: "waiting", changed: true });
		// Bug 768: no turn ends after the close, so the close itself holds the session, or the engine's goal could start it again.
		await t.router.dispatch(work.id);
		deepStrictEqual(t.engine.interrupts, ["hold"]);
		const { status, statusReason } = t.store.getWork(work.id)!;
		deepStrictEqual([status, statusReason, t.store.getDecision(question.id)!.reason], ["completed", "The goal is met", "work_completed"]);
		deepStrictEqual([t.prompts.length, t.store.unreportedWorkUpdates("main").length, t.store["listWorkCommands"](work.id).length], [prompts, unreported, 1]);
		deepStrictEqual([t.told.ended, t.told.updates, t.told.mergeEnds], [[work.id], updates + 1, 1]);
		deepStrictEqual(await t.close({ work_id: work.id, summary: "Again" }), { work_id: work.id, status: "completed", previous_status: "completed", changed: false });
		deepStrictEqual([t.store.getWork(work.id)!.statusReason, t.told.ended.length], ["The goal is met", 1]);
	}) },
	{ name: "a close is refused like a completed report: a required question, an open receipt, a finished work", run: withRig(async (t) => {
		const { work } = await finishedInstruction(t);
		const close = () => t.close({ work_id: work.id, summary: "The goal is met" });
		const question = t.ask(work, true);
		await rejects(close(), refusal("required_decisions_pending"));
		// The answer went to the work and it took the command; nothing has read that receipt yet.
		t.store.transitionDecision(question.id, question.revision, { status: "closed", reason: "guard" });
		const resumed = t.ask(work, true, "expired");
		const claim = t.store.claimDecision(resumed.id, { expectedRevision: resumed.revision, submissionId: crypto.randomUUID(), mode: "resume", response: { value: "A" } });
		const answer = claim.operation!.data.commandId!;
		await rejects(close(), refusal("required_decisions_pending"));
		t.store.setWorkCommandDelivery(answer, "accepted", { disposition: "guard" });
		const next = t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: "step-2", sourceSessionPath: "main", payload: { instructions: "Do step 2" } });
		await rejects(close(), (error) => refusal("unresolved_work_commands")(error) && (error as { ids?: string[] }).ids?.[0] === next.id);
		strictEqual(t.status(work), "submitted", "a refused close changes nothing");
		t.store.setWorkCommandDelivery(next.id, "accepted", { disposition: "guard" });
		await rejects(close(), refusal("work_still_running"), "step 2 has no report yet");
		await t.report(work, next, "completed", "Step 2 is done", { scope: "instruction" });
		await close();
		strictEqual(t.status(work), "completed");
		const failed = t.store.createWork({ ownerConv: "main", title: "Failed", goal: "g", cwd: t.dir, sessionPath: join(t.dir, "failed.jsonl"), requestKey: "failed", sourceSessionPath: t.main, payload: { instructions: "go" } });
		t.store.recordWorkUpdate(failed.work.id, { sourceKey: "failed", kind: "failed", commandSeq: 1, summary: "It failed", details: {} });
		await rejects(t.close({ work_id: failed.work.id, summary: "Fine" }), refusal("work_already_finished"));
		strictEqual(t.status(failed.work), "failed");
	}) },
	{ name: "a close waits until main read what the user wrote to the work", run: withRig(async (t) => {
		const { work } = await finishedInstruction(t);
		t.router.userMessage(work.id, { id: crypto.randomUUID(), text: "One more thing", images: [], reopen: false });
		await rejects(t.close({ work_id: work.id, summary: "The goal is met" }), refusal("unread_user_notes"));
		ok(t.status(work) !== "completed");
	}) },
	{ name: "a close is refused while a turn of the work runs, and works again when it stopped or its session is gone", run: withRig(async (t) => {
		const { work, command } = await t.start("Do step 1 only");
		const close = () => t.close({ work_id: work.id, summary: "The goal is met" });
		t.turnStarts(work);
		await t.report(work, command, "completed", "Step 1 is done", { scope: "instruction" });
		await rejects(close(), refusal("work_still_running"), "the turn goes on after its report");
		const response = await t.router.handleHttp(new Request("http://127.0.0.1/internal/work", { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "close", requestKey: JSON.stringify([t.main, "http"]), sourceSessionPath: t.main, payload: { work_id: work.id, summary: "The goal is met" } }) }), true, TOKEN);
		const { error, detail } = await response.json() as { error: string; detail?: string };
		deepStrictEqual([response.status, error, typeof detail], [409, "work_still_running", "string"], "main is told what to do");
		await t.turnEnds(work);
		t.engine.lifecycle = { ...IDLE, state: "running" };
		await rejects(close(), refusal("work_still_running"), "between two turns of one run");
		t.engine.lifecycle = IDLE;
		// Main moved to a new session while the state was read: the old one closes nothing any more.
		t.engine.reading = () => t.store.setThread("main", join(t.dir, "main-2.jsonl"));
		await rejects(close(), refusal("source_session_not_current", 403));
		t.engine.reading = () => {};
		t.store.setThread("main", t.main);
		strictEqual(t.status(work), "waiting", "a refused close changes nothing");
		t.event(work, "session_closed", { reason: "released" });
		await close();
		strictEqual(t.status(work), "completed");
	}) },
	{ name: "a close that the gateway's stop overtakes changes nothing", run: withRig(async (t) => {
		const { work } = await finishedInstruction(t);
		t.engine.reading = () => t.router.stop();
		await rejects(t.close({ work_id: work.id, summary: "The goal is met" }), refusal("work_router_stopped", 503));
		strictEqual(t.status(work), "waiting");
	}) },
	{ name: "only the work's own main conversation closes it, with a summary, also over the internal route", run: withRig(async (t) => {
		const { work } = await finishedInstruction(t);
		await rejects(t.close({ work_id: work.id, summary: "Not mine" }, t.other), refusal("work_owner_mismatch"));
		await rejects(t.close({ work_id: work.id, summary: "Myself" }, work.sessionPath), refusal("role_forbidden"));
		await rejects(t.close({ work_id: work.id, summary: " " }), refusal("invalid_work_request"));
		strictEqual(t.status(work), "waiting");
		const post = async (operation: string) => (await t.router.handleHttp(new Request("http://127.0.0.1/internal/work", { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
			body: JSON.stringify({ operation, requestKey: JSON.stringify([t.main, operation]), sourceSessionPath: t.main, payload: { work_id: work.id, summary: "The goal is met" } }) }), true, TOKEN)).status;
		deepStrictEqual([await post("finish"), t.status(work)], [400, "waiting"], "an operation the route does not know");
		deepStrictEqual([await post("close"), t.status(work)], [200, "completed"]);
	}) },
	{ name: "the card waits for the next instruction, before the engine is read and for as long as nothing runs", run: async (m) => withRig(async (t) => {
		const { work } = await finishedInstruction(t);
		const { watcher, at, read } = watching(m, t, work);
		try {
			deepStrictEqual(at(0), ["waiting", "instruction", "omo_not_ready", null], "right after a restart");
			watcher.beginObserving();
			watcher.resume();
			deepStrictEqual(at(0), ["waiting", "instruction", "runtime_unknown", null], "connected, the work not read yet");
			read();
			for (const ms of [0, 150 * MIN, 24 * 60 * MIN - 1]) deepStrictEqual(at(ms), ["waiting", "instruction", "reported_waiting", null]);
			deepStrictEqual(at(24 * 60 * MIN), ["waiting", "instruction", "reported_waiting", "wake_main"], "bug 931: main hears of a wait that lasts a day, and the card stays");
			const item = m.status.projectWorkStatus(t.store, { activity: () => ({ rev: 0, state: "idle" }) as never }, watcher).find(({ id }) => id === work.id)!;
			deepStrictEqual([item.state, item.waitingFor], ["waiting", "instruction"], "the feed");
			// A new instruction is under way: the old report is still the newest one, but the work no longer waits.
			t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: "step-2", sourceSessionPath: "main", payload: { instructions: "Do step 2" } });
			watcher.pause();
			deepStrictEqual(at(0), ["running", null, "omo_not_ready", null]);
		} finally { watcher.stop(); }
		deepStrictEqual([judge(m, { now: T0, commands: [] }).reason, judge(m, { now: T0, commands: [] }).state], ["no_command", "running"]);
	})(m) },
	{ name: "a late report on an older instruction leaves the card waiting for the next one", run: async (m) => withRig(async (t) => {
		const { work, command } = await finishedInstruction(t);
		const next = t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: "step-2", sourceSessionPath: "main", payload: { instructions: "Do step 2" } });
		await t.router.dispatch(work.id);
		await t.reportingTurn(work, next, "completed", "s".repeat(90), { scope: "instruction" });
		await t.report(work, command, "progress", "Step 1 took an hour");
		const { watcher, at, read } = watching(m, t, work);
		try {
			deepStrictEqual(at(0), ["waiting", "instruction", "omo_not_ready", null]);
			watcher.beginObserving();
			watcher.resume();
			read();
			deepStrictEqual(at(0), ["waiting", "instruction", "reported_waiting", null]);
			strictEqual(/s+…$/.exec(watcher.verdict(t.store.getWork(work.id)!).note!)?.[0].length, 80, "the card's line stays short");
		} finally { watcher.stop(); }
	})(m) },
	{ name: "a report that replaces a question publishes that card once, and no older card again", run: withRig(async (t) => {
		const { work } = await t.start("Do step 1 only");
		const cards = () => t.told.published.filter(({ type }) => type === "action.request").map(({ data }) => (data as { decisionId: string }).decisionId);
		const replaced: (string | null)[] = [];
		for (const id of ["first", "second"]) {
			const old = t.ask(work, false, "unknown", id);
			const { data } = t.store.claimDecision(old.id, { expectedRevision: old.revision, submissionId: crypto.randomUUID(), mode: "recheck" }).operation!;
			await t.router.dispatch(work.id);
			await t.report(work, t.store.getWorkCommand(data.commandId!)!, "question", "Asked again", { details: { replaces_decision_id: old.id, submission_id: data.request.submissionId,
				replacement: { method: "select", required: false, payload: { title: id, options: ["A"] } } } });
			replaced.push(t.store.getDecision(old.id)!.supersededBy);
			deepStrictEqual(cards(), replaced);
		}
	}) },
	{ name: "a plain wait names no instruction on its card", run: async (m) => withRig(async (t) => {
		const work = await waitingWork(t);
		const { watcher, at, read } = watching(m, t, work);
		try {
			deepStrictEqual(at(0), ["waiting", null, "omo_not_ready", null]);
			watcher.beginObserving();
			watcher.resume();
			read();
			deepStrictEqual(at(0), ["waiting", null, "reported_waiting", null]);
		} finally { watcher.stop(); }
	})(m) },
	{ name: "after a finished instruction the watcher still tells main of a quiet background wait, a model error and a stop without a report", run: async (m) => {
		const judged = (run: (w: ReturnType<typeof watching>, t: ReturnType<typeof rig>, work: WorkItem) => void) => withRig(async (t) => {
			const { work } = await finishedInstruction(t);
			const w = watching(m, t, work);
			w.watcher.beginObserving();
			w.watcher.resume();
			try { run(w, t, work); } finally { w.watcher.stop(); }
		})(m);
		await judged(({ at, read }) => {
			read({ state: "waiting_background", waitingOn: { children: 0, background: [{ activeCount: 1 }] } });
			deepStrictEqual(at(150 * MIN - 1), ["waiting", "instruction", "reported_waiting", null]);
			deepStrictEqual(at(150 * MIN), ["waiting", "instruction", "reported_waiting", "wake_main"], "the 150-minute alert");
		});
		await judged(({ watcher, at, read }, _t, work) => {
			for (const event of [{ type: "agent_start" }, { type: "message_end", message: { role: "assistant", stopReason: "error", errorMessage: "overloaded" } }, { type: "agent_settled" }]) {
				watcher.observe(work.id, { sessionId: work.sessionPath, ...event } as unknown as OmoEvent);
			}
			read();
			deepStrictEqual(at(0), ["broken", null, "model_error", null]);
		});
		await judged(({ at, read }, t, work) => {
			const next = t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: "step-2", sourceSessionPath: "main", payload: { instructions: "Do step 2" } });
			t.store.setWorkCommandDelivery(next.id, "accepted", { disposition: "guard" });
			read();
			deepStrictEqual(at(10 * MIN), ["unknown", null, "stopped_without_report", "request_status"]);
		});
	} },
	{ name: "the wake tells main which update finished only its instruction and how to go on", run: async (m) => {
		for (const done of [true, false]) await withHub(m.line, async (t) => {
			const sent: { updates: Record<string, unknown>[]; instruction: string }[] = [];
			const command = t.engine.command.bind(t.engine);
			t.engine.command = async (type, params = {}, onQueued) => {
				if (type === "send_custom_message") sent.push(JSON.parse(String(params.content)));
				return await command(type, params, onQueued);
			};
			await t.ready();
			const work = (key: string) => t.store.createWork({ ownerConv: "main", title: key, goal: "g", cwd: "/w", sessionPath: `/sessions/${key}.jsonl`,
				requestKey: key, sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } }).work.id;
			const report = (id: string, details: unknown) => t.store.recordWorkUpdate(id, { sourceKey: id, kind: "waiting", commandSeq: 1, summary: "s", details });
			report(work("plain"), {});
			if (done) report(work("step"), { instruction_done: true });
			void t.hub.notifyWorkUpdates("main");
			await turns();
			strictEqual(sent.length, 1);
			deepStrictEqual(sent[0]!.updates.map((update) => update.instruction_done), done ? [undefined, true] : [undefined]);
			// The tool names are what main acts on.
			deepStrictEqual(["zgw_work_send", "zgw_work_close"].map((tool) => sent[0]!.instruction.includes(tool)), [done, done]);
		});
	} },
	// Bug 879: main took the kind of the report for the state of the work.
	{ name: "the wake says when a report that should end its work came too late for that", run: async (m) => withHub(m.line, async (t) => {
		const sent: { updates: { work_id: string; not_closed?: unknown }[]; instruction: string }[] = [];
		const command = t.engine.command.bind(t.engine);
		t.engine.command = async (type, params = {}, onQueued) => {
			if (type === "send_custom_message") sent.push(JSON.parse(String(params.content)));
			return await command(type, params, onQueued);
		};
		await t.ready();
		const reported = (key: string, kind: "completed" | "failed" | "cancelled" | "waiting", newer: boolean) => {
			const { work } = t.store.createWork({ ownerConv: "main", title: key, goal: "g", cwd: "/w", sessionPath: `/sessions/${key}.jsonl`, requestKey: key, sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } });
			if (newer) t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: `${key}-2`, sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go on" } });
			t.store.recordWorkUpdate(work.id, { sourceKey: key, kind, commandSeq: 1, summary: "s", details: {} });
			return work.id;
		};
		const late = (["completed", "failed", "cancelled"] as const).map((kind) => reported(`late-${kind}`, kind, true));
		const others = [reported("in-time", "completed", false), reported("waits", "waiting", true)];
		void t.hub.notifyWorkUpdates("main");
		await turns();
		strictEqual(sent.length, 1);
		deepStrictEqual(sent[0]!.updates.map(({ work_id, not_closed }) => [work_id, not_closed]),
			[...late.map((id) => [id, { status: "submitted", latest_command_seq: 2 }]), ...others.map((id) => [id, undefined])]);
		ok(sent[0]!.instruction.includes("not_closed"));
	}) },
	{ name: "the wake carries the whole reports, and says which details it left out", run: async (m) => {
		for (const long of [false, true]) await withHub(m.line, async (t) => {
			const sent: { updates: Record<string, unknown>[]; instruction: string }[] = [];
			const command = t.engine.command.bind(t.engine);
			t.engine.command = async (type, params = {}, onQueued) => {
				if (type === "send_custom_message") sent.push(JSON.parse(String(params.content)));
				return await command(type, params, onQueued);
			};
			await t.ready();
			const report = (key: string, details: unknown) => t.store.recordWorkUpdate(t.store.createWork({ ownerConv: "main", title: `title ${key}`, goal: "g", cwd: "/w",
				sessionPath: `/sessions/${key}.jsonl`, requestKey: key, sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } }).work.id,
				{ sourceKey: key, kind: "progress", commandSeq: 1, summary: `summary ${key}`, details });
			// The three together take the 40,000 characters to the last one; with the long one there is no place for it, and the short one after it still fits.
			const details = [{ text: "a".repeat(20_000) }, { text: "b".repeat(long ? 20_000 : 19_966) }, { text: "c" }];
			details.forEach((one, index) => report(`w${index}`, one));
			void t.hub.notifyWorkUpdates("main");
			await turns();
			strictEqual(sent.length, 1);
			deepStrictEqual(sent[0]!.updates.map(({ title, command_seq, summary, details, details_left_out }) => [title, command_seq, summary, details, details_left_out]),
				details.map((one, index) => long && index === 1 ? [`title w${index}`, 1, `summary w${index}`, undefined, true] : [`title w${index}`, 1, `summary w${index}`, one, undefined]));
			strictEqual(sent[0]!.instruction.includes("zgw_work_list"), long);
		});
	} },
	{ name: "a finished instruction of an engine check is silent only with the verdict that makes a completed one silent", run: (m) => {
		const actionable = (details: unknown) => m.policy.omoCheckActionable({ kind: "waiting", details } as WorkUpdate);
		const passed = { verdict: "가능", requiresUserAction: false };
		deepStrictEqual([actionable({ ...passed, instruction_done: true }), actionable({ instruction_done: true }), actionable(passed), actionable({ requiresUserAction: true })],
			[false, true, false, true]);
	} },
	{ name: "the report tool refuses a completed without a scope and sends the scope of a completed only; only main gets the close tool", run: async (m) => {
		type Api = Parameters<Modules["bridge"]["default"]>[0];
		type Tool = Parameters<Api["registerTool"]>[0];
		const entries: Entry[] = [];
		const register = (context: Record<string, string>, sessionKind: string) => {
			const tools = new Map<string, Tool>();
			m.bridge.default({ sessionKind, sessionContext: context, rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } }, on() {},
				registerTool(tool: Tool) { tools.set(tool.name, tool); },
				appendEntry(customType: string, data: unknown) { entries.push({ id: `e${entries.length}`, type: "custom", customType, data }); } } as unknown as Api);
			return tools;
		};
		const main = register({ zgw_role: "main", zgw_conv: "main" }, "interactive");
		const worker = register({ zgw_role: "work", zgw_work: "w1", zgw_conv: "main" }, "worker");
		deepStrictEqual([main.has("zgw_work_close"), worker.has("zgw_work_close")], [true, false]);
		const envelope = { version: 1, work_id: "w1", command_id: "c1", command_seq: 1, kind: "start", payload: {} };
		const branch = [{ id: "u", type: "message", message: { role: "user", content: `ZGW_WORK_COMMAND ${JSON.stringify(envelope)}` } }];
		const posted: { operation: string; payload: { report?: Record<string, unknown> } }[] = [];
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) { posted.push(await req.json()); return Response.json({ ok: true }); } });
		const dir = mkdtempSync(join(tmpdir(), "zgw-work-scope-tool-"));
		const saved = { url: process.env.ZGW_WORK_URL, token: process.env.ZGW_OMO_TOKEN_FILE };
		try {
			writeFileSync(join(dir, "token"), "guard");
			process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
			process.env.ZGW_OMO_TOKEN_FILE = join(dir, "token");
			let call = 0;
			const context = { sessionManager: { getSessionFile: () => "/sessions/w1.jsonl", getEntries: () => [...branch, ...entries] } } as unknown as Parameters<Tool["execute"]>[4];
			const report = async (params: Record<string, unknown>) => {
				await worker.get("zgw_work_report")!.execute(`call-${++call}`, { command_seq: 1, summary: "s", details: {}, ...params }, undefined, undefined, context);
				return posted.at(-1)!.payload.report!.scope;
			};
			await rejects(report({ kind: "completed" }), /report_scope_required/);
			await rejects(report({ kind: "completed", scope: "everything" }), /report_scope_required/);
			deepStrictEqual([entries.length, posted.length], [0, 0], "a refused report leaves nothing behind");
			deepStrictEqual([await report({ kind: "completed", scope: "work" }), await report({ kind: "completed", scope: "instruction" }), await report({ kind: "progress", scope: "work" })],
				["work", "instruction", undefined]);
			await main.get("zgw_work_close")!.execute("close", { work_id: "w1", summary: "met" }, undefined, undefined, context);
			deepStrictEqual([posted.at(-1)!.operation, posted.at(-1)!.payload], ["close", { work_id: "w1", summary: "met" }]);
		} finally {
			server.stop(true);
			if (saved.url === undefined) delete process.env.ZGW_WORK_URL; else process.env.ZGW_WORK_URL = saved.url;
			if (saved.token === undefined) delete process.env.ZGW_OMO_TOKEN_FILE; else process.env.ZGW_OMO_TOKEN_FILE = saved.token;
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	work: await import(join(src, "work.ts")), store: await import(join(src, "store.ts")), watch: await import(join(src, "work-watch.ts")),
	status: await import(join(src, "work-status.ts")), policy: await import(join(src, "omo-check-policy.ts")),
	bridge: await import(join(root, "host/omo-bridge/task-control.ts")), line: await loadLine(src),
});
