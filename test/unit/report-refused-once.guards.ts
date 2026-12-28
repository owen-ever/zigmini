import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoStatus } from "../../src/omo/client.ts";
import type { Decision, DecisionRequest } from "../../src/store.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Guards for bugs 743 and 387: a question report the gateway refused by rule stays in the session's history. Main's side read
// and refused it again at every turn end (743). A work's side stopped reading at it, so later reports were not applied, and
// after a gateway start it told main that commands the work had received did not arrive (387). A refusal by rule never
// changes, so the report is handled once; a database error is no refusal, so that report is tried again.
// Real Store, Hub, DecisionService and WorkRouter; only the engine is fake.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly work: typeof import("../../src/work.ts");
}
type Store = InstanceType<Modules["store"]["Store"]>;
type Entry = Record<string, unknown> & { readonly id: string };

const REPORT = "zgw.work_report";
const question = { title: "Deploy", questions: [{ id: "deploy", header: "Deploy", question: "Deploy now?", options: [{ label: "Ship" }, { label: "Hold" }] }] };

const after = (entries: readonly Entry[], since: unknown) => entries.slice(entries.findIndex((entry) => entry.id === since) + 1);

/** The database fails the insert the condition names, until the returned function is called. */
function failInsert(store: Store, table: string, when: string): () => void {
	const db = Reflect.get(store, "db") as { exec(sql: string): void };
	db.exec(`CREATE TEMP TRIGGER test_fail BEFORE INSERT ON ${table} WHEN ${when} BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
	return () => db.exec("DROP TRIGGER test_fail");
}

async function quiet(run: (logged: unknown[][]) => Promise<void>): Promise<void> {
	const original = console.error;
	const logged: unknown[][] = [];
	console.error = (...args: unknown[]) => { logged.push(args); };
	try { await run(logged); } finally { console.error = original; }
}

/* ---- main (bug 743) ---- */

function mainRig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-report-refused-main-"));
	const sessions = join(dir, "sessions");
	mkdirSync(sessions);
	const store = new m.store.Store(dir);
	const path = join(sessions, "zgw-main-old.jsonl");
	const entries: Entry[] = [];
	const add = (entry: Record<string, unknown>) => {
		entries.push({ id: `entry-${entries.length + 1}`, parentId: entries.at(-1)?.id ?? null, timestamp: new Date().toISOString(), ...entry });
	};
	const sent: string[] = [];
	let prompted = Promise.withResolvers<void>();
	const omo = {
		send() {},
		async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
			switch (type) {
				case "open_session": return { sessionId: "rpc-1", state: { sessionId: "native-1", isStreaming: false, pendingQuestions: [] } };
				case "get_state": return { sessionId: "native-1", sessionFile: path, isStreaming: false, isCompacting: false, isBashRunning: false,
					pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [] };
				case "get_entries": return { entries: after(entries, params.since), leafId: entries.at(-1)?.id ?? null };
				case "prompt":
					sent.push(String(params.message));
					add({ type: "message", message: { role: "user", content: [{ type: "text", text: params.message }], clientInputId: params.clientInputId } });
					prompted.resolve();
					return {};
				case "list_sessions": return { sessions: [] };
				case "get_commands": return { commands: [] };
				default: return {};
			}
		},
	};
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: sessions, permissionPreset: "read-only", sttLanguage: "ko", rotation: {} }, () => {});
	const decisions = new m.decisions.DecisionService(store, {
		liveBinding: (decision) => hub.decisionLiveBinding(decision),
		sendLive: (decision) => hub.sendDecisionLive(decision),
		dispatchMain: (input) => hub.dispatchDecisionMain(input),
		dispatchWork: async () => { throw new Error("unexpected_work_dispatch"); },
		reconcile: (decision) => hub.reconcileDecisionMain(decision.ownerConv),
	}, () => {}, { onHistory: (event) => hub.publishStored(event) });
	hub.attachDecisions(decisions);
	hub.attachOmo(omo as never);
	hub.onOmoStatus("ready");
	store.setThread("main", path);
	// The report tool's own request to the gateway, on the same session.
	const router = new m.work.WorkRouter(store, {
		currentStatus: "ready" as OmoStatus,
		send() {},
		async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
			if (type === "list_sessions") return { sessions: [{ sessionId: "rpc-1", sessionPath: path, status: "open" }] } as T;
			if (type === "extension_request") return { role: "main", conv: "main", sessionPath: path } as T;
			return await omo.command(type, params) as T;
		},
	}, { sessionDir: sessions, permissionPreset: "read-only", onPublished() {}, onError() {}, mainLedger: (conv, sessionId) => hub.mainLedger(conv, sessionId) });
	/** The refusal main reads in its tool result. */
	const liveReport = async (data: { readonly report_id: string }): Promise<string> => {
		await router.onStatus("ready");
		try {
			await router.request({ operation: "report", sourceSessionPath: path, requestKey: data.report_id,
				payload: { work_id: null, owner_conv: "main", entry_id: entries.find((entry) => entry.data === data)!.id, report: data } });
			return "accepted";
		} catch (error) { return (error as Error).message; }
	};
	const counts = { handled: 0 };
	const record = store.recordMainDecisionReport.bind(store);
	store.recordMainDecisionReport = (...args) => { counts.handled += 1; return record(...args); };
	const reads: Promise<void>[] = [];
	const reconcile = hub.reconcileDecisionMain.bind(hub);
	hub.reconcileDecisionMain = (conv) => { const read = reconcile(conv); reads.push(read); return read; };
	/** Runs what makes the gateway prompt main, and returns once the prompt is in the session. */
	const prompts = async (run: () => void) => {
		const next = Promise.withResolvers<void>();
		prompted = next;
		const timer = setTimeout(() => next.reject(new Error("no prompt")), 2000);
		try {
			run();
			await next.promise;
		} finally { clearTimeout(timer); }
	};
	/** One main turn ends; returns after the gateway handled the session's reports. */
	const turnEnds = async () => {
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		const before = reads.length;
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		ok(reads.length > before, "a turn end reads main's reports");
		await Promise.all(reads);
		// What follows the read (the refresh of the cards) is a settled promise: one macrotask boundary drains it.
		await new Promise<void>((resolve) => setImmediate(resolve));
	};
	let asked = 0;
	const ask = (): Decision => {
		const id = `ask-${++asked}`;
		hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", id, method: "question", toolCallId: `tool-${id}`, waitForAnswer: true, questions: question.questions });
		return store.openDecisions("conv:main").find((decision) => decision.sourceRequestId === id)!;
	};
	const recheck = async (id: string): Promise<string> => {
		const submissionId = crypto.randomUUID();
		await prompts(() => { decisions.answer(id, { expectedRevision: store.getDecision(id)!.revision, submissionId, mode: "recheck" }); });
		return submissionId;
	};
	/** Main's report tool writes the report into the session before it asks the gateway (host/omo-bridge/task-control.ts). */
	const report = (old: Decision, submissionId: string, replacement: Record<string, unknown>) => {
		const data = { report_id: JSON.stringify([path, "tool-report"]), owner_conv: "main", work_id: null, command_id: submissionId, command_seq: null,
			kind: "question", summary: "replacement", details: { replaces_decision_id: old.id, submission_id: submissionId, ...replacement } };
		add({ type: "custom", customType: REPORT, data });
		return data;
	};
	const left = () => store.unappliedLedgerCustom(path, [REPORT]).length;
	/** What main was told about refused reports, stored and sent. */
	const told = () => store.eventsOf("main", ["message.user"], 0).filter((event) => (event.data as { decision_operation?: unknown }).decision_operation === "report_refused")
		.map((event) => {
			const { text } = event.data as { text: string };
			const { decision_id, decision_operation, report_id, code } = JSON.parse(text.slice(text.indexOf("{"))) as Record<string, unknown>;
			return { decision_id, decision_operation, report_id, code, sent: sent.filter((message) => message.includes(text)).length };
		});
	const recorded = () => store.eventsOf("main", ["decision.replacement_rejected"], 0).map((event) => event.data);
	const cleanup = () => { router.stop(); decisions.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, hub, decisions, path, counts, ask, recheck, report, prompts, turnEnds, left, add, liveReport, told, recorded, cleanup };
}

const withMain = (m: Modules, run: (t: ReturnType<typeof mainRig> & { refusals: () => number; logs: () => number }) => Promise<void>) => quiet(async (logged) => {
	const t = mainRig(m);
	try {
		await t.hub.commands("main");
		// One line with the code and no error object, so no stack.
		await run({ ...t, logs: () => logged.length, refusals: () => logged.filter((args) => args.every((arg) => typeof arg === "string") && /\b(?:invalid_decision|decision_conflict)\b/.test(args.join(" "))).length });
	} finally { t.cleanup(); }
});

/** Main names a card asked before the recheck as the replacement; the gateway refuses that (invalid_decision). */
async function refusedReport(t: ReturnType<typeof mainRig>) {
	const old = t.ask();
	const earlier = t.ask();
	const submissionId = await t.recheck(old.id);
	return { old, data: t.report(old, submissionId, { replacement_decision_id: earlier.id }) };
}

/* ---- work (bug 387) ---- */

function workRig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-report-refused-work-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	const main = join(dir, "main.jsonl");
	store.setThread("main", main);
	const { work, command: start } = store.createWork({ ownerConv: "main", title: "work", goal: "goal", cwd: dir, sessionPath: join(dir, "work.jsonl"),
		requestKey: "start", sourceSessionPath: main, payload: { instructions: "work" } });
	store.setWorkCommandDelivery(start.id, "accepted", { disposition: "started" });
	const entries: Entry[] = [];
	const session = { readable: true };
	const omo = {
		currentStatus: "ready" as OmoStatus,
		send() {},
		async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
			const answer = (): unknown => {
				switch (type) {
					case "list_sessions": return { sessions: [] };
					case "open_session": return { sessionId: String(params.sessionPath), state: { pendingQuestions: [], sessionId: "native-work" } };
					case "extension_request": return { tasks: [] };
					case "get_entries":
						if (!session.readable) throw new Error("session_unreadable");
						return { entries: after(entries, params.since) };
					case "get_state": return { isStreaming: false };
					case "prompt": return { disposition: "started" };
					default: return {};
				}
			};
			return answer() as T;
		},
	};
	const router = new m.work.WorkRouter(store, omo, { sessionDir: dir, permissionPreset: "read-only", onPublished() {},
		onError() {}, children: () => 0 });
	const handled = new Map<string, number>();
	const record = store.recordWorkUpdate.bind(store);
	store.recordWorkUpdate = (id, report, cursor) => { handled.set(report.sourceKey, (handled.get(report.sourceKey) ?? 0) + 1); return record(id, report, cursor); };
	/** Awaits the router's own read and dispatch promises for the work, as many rounds as the event chain has. */
	const drain = async () => {
		const own = router as unknown as { reconciliations: Map<string, Promise<void>>; flights: Map<string, Promise<void>> };
		for (let round = 0; round < 4; round++) {
			await own.reconciliations.get(work.id)?.catch(() => undefined);
			await new Promise((resolve) => setImmediate(resolve));
			await own.flights.get(work.id)?.catch(() => undefined);
		}
	};
	const begin = async () => { await router.onStatus("ready"); await drain(); };
	const restart = async () => { await router.onStatus("disconnected"); await begin(); };
	const turnEnds = async () => { router.onEvent({ sessionId: work.sessionPath, type: "agent_settled", reason: "stop" }); await drain(); };
	const dispatch = async () => { await router.dispatch(work.id); await drain(); };
	/** One read of the session: "read", or the error that stopped it. */
	const read = () => router.reconcile(work.id).then(() => "read", (error: unknown) => error instanceof Error ? error.message : String(error));
	const instruct = async (instructions: string) => {
		const command = store.addWorkCommand(work.id, { kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: main, payload: { instructions } });
		await dispatch();
		return store.getWorkCommand(command.id)!;
	};
	const ask = (sourceRequestId: string): Decision => store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id,
		sourceSessionPath: work.sessionPath, sourceRequestId, sourceCommandSeq: 1, method: "question", required: true, payload: question, bindingState: "expired" });
	const key = (tool: string) => JSON.stringify([work.sessionPath, tool]);
	const report = (tool: string, command: { readonly id: string; readonly seq: number }, kind: string, details: unknown) => {
		entries.push({ id: tool, type: "custom", customType: REPORT, data: { report_id: key(tool), work_id: work.id, command_id: command.id, command_seq: command.seq, kind,
			...(kind === "completed" ? { scope: "work" } : {}), summary: tool, details } });
	};
	/** Why the gateway refuses the entry, asked of the router itself. */
	const refusal = (tool: string): string => {
		try {
			(router as unknown as { report(work: unknown, entry: Entry): unknown }).report(work, entries.find((entry) => entry.id === tool)!);
			return "accepted";
		} catch (error) { return (error as { code?: string }).code ?? String(error); }
	};
	/** Rows that tell main a command did not arrive. */
	const unreached = () => store["listWorkUpdates"](work.id).filter((update) => (update.details as { row?: unknown } | null)?.row === "A3").map((update) => update.commandSeq);
	const cleanup = () => { router.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, work, start, main, entries, session, handled, key, begin, restart, turnEnds, dispatch, read, instruct, ask, report, refusal, unreached, cleanup };
}

const withWork = (m: Modules, run: (t: ReturnType<typeof workRig>) => Promise<void>) => quiet(async () => {
	const t = workRig(m);
	try { await t.begin(); await run(t); } finally { t.cleanup(); }
});

/** The work's recheck of `old` names a card asked before the recheck, which the gateway refuses; then the work reports progress. */
async function workReports(t: ReturnType<typeof workRig>, refused: boolean) {
	const old = t.ask("ask-old");
	const earlier = t.ask("ask-earlier");
	const claim = t.store.claimDecision(old.id, { expectedRevision: old.revision, submissionId: crypto.randomUUID(), mode: "recheck" });
	await t.dispatch();
	const command = t.store.getWorkCommand(claim.operation!.data.commandId!)!;
	strictEqual(command.delivery, "accepted");
	if (refused) t.report("refused", command, "question", { replaces_decision_id: old.id, submission_id: claim.operation!.data.request.submissionId, replacement_decision_id: earlier.id });
	t.report("later", command, "progress", {});
	return [old, earlier];
}

/** The order of 2026-11-22: a refused report, its cards deleted, a gateway start, then new commands. */
async function commandsAfterStart(t: ReturnType<typeof workRig>, refused: boolean) {
	const cards = await workReports(t, refused);
	await t.turnEnds();
	for (const { id } of cards) {
		if (t.store.getDecision(id)!.status === "submitted") t.store.transitionDecision(id, t.store.getDecision(id)!.revision, { status: "needs_review", reason: "recheck_incomplete" });
		t.store.dismissDecision(id, t.store.getDecision(id)!.revision);
	}
	await t.dispatch();
	await t.restart();
	const sent = [await t.instruct("first"), await t.instruct("second")];
	return { deliveries: sent.map((command) => command.delivery), unreached: t.unreached() };
}

type WorkRig = ReturnType<typeof workRig>;
/** The report the case damages: the work's own completed report on its start command. */
const damaged = (change: (data: Record<string, unknown>) => void) => (t: WorkRig) => {
	t.report("refused", t.start, "completed", null);
	change(t.entries.at(-1)!.data as Record<string, unknown>);
	return t.start;
};
/** Every refusal recovery skips: how the report comes about, and the command the work's next report names. */
const FINAL_REFUSALS: readonly (readonly [code: string, title: string, report: (t: WorkRig) => { readonly id: string; readonly seq: number }])[] = [
	["invalid_work_report", "has no summary", damaged((data) => { data.summary = ""; })],
	["invalid_report_source", "names another session", damaged((data) => { data.report_id = JSON.stringify(["elsewhere.jsonl", "refused"]); })],
	["invalid_report_source", "has an unreadable id", damaged((data) => { data.report_id = "refused"; })],
	["report_command_mismatch", "names another command", damaged((data) => { data.command_id = "not-the-command"; })],
	["report_conflict", "changes a report already stored under its id", (t) => {
		t.store.recordWorkUpdate(t.work.id, { sourceKey: t.key("refused"), kind: "progress", commandSeq: t.start.seq, summary: "stored", details: null });
		return damaged(() => {})(t);
	}],
	["question_without_decision", "asks without a card", (t) => { t.report("refused", t.start, "question", {}); return t.start; }],
	["unresolved_work_commands", "completes over a command not known to have arrived", (t) => {
		const add = (requestKey: string) => t.store.addWorkCommand(t.work.id, { kind: "instruct", requestKey, sourceSessionPath: t.main, payload: { instructions: requestKey } });
		const lost = add("lost");
		t.store.setWorkCommandDelivery(lost.id, "sending");
		t.store.setWorkCommandDelivery(lost.id, "unknown");
		const latest = add("latest");
		t.report("refused", latest, "completed", null);
		return latest;
	}],
	["invalid_replacement_details", "answers a recheck with a text", (t) => {
		const old = t.ask("ask-old");
		const claim = t.store.claimDecision(old.id, { expectedRevision: old.revision, submissionId: crypto.randomUUID(), mode: "recheck" });
		const command = t.store.getWorkCommand(claim.operation!.data.commandId!)!;
		t.report("refused", command, "question", "text");
		return command;
	}],
];

/** Bugs 743 and 387: these fail while a refused report stays unhandled. */
export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "743: a report refused by rule is handled once over many turn ends, with its card open and after it closed", run: (m) => withMain(m, async (t) => {
		const { old } = await refusedReport(t);
		for (let turn = 0; turn < 3; turn++) await t.turnEnds();
		const open = { handled: t.counts.handled, refusals: t.refusals(), left: t.left() };
		await t.prompts(() => { t.decisions.dismiss(old.id, { expectedRevision: t.store.getDecision(old.id)!.revision }); });
		strictEqual(t.store.getDecision(old.id)!.status, "closed");
		for (let turn = 0; turn < 3; turn++) await t.turnEnds();
		deepStrictEqual({ open, closed: { handled: t.counts.handled, refusals: t.refusals(), left: t.left() } },
			{ open: { handled: 1, refusals: 1, left: 0 }, closed: { handled: 1, refusals: 1, left: 0 } });
	}) },
	{ name: "743: a report the live request already refused is handled at most once more", run: (m) => withMain(m, async (t) => {
		const { data } = await refusedReport(t);
		await t.hub.mainLedger("main", "rpc-1");
		let code = "accepted";
		try { t.store.recordMainDecisionReport("main", t.path, data, t.store.ledgerUserTexts(t.path)); }
		catch (error) { if (!(error instanceof m.store.DecisionStoreError)) throw error; code = error.code; }
		strictEqual(code, "invalid_decision");
		for (let turn = 0; turn < 3; turn++) await t.turnEnds();
		// The first call above is the live request.
		const atTurnEnds = t.counts.handled - 1;
		deepStrictEqual({ atMostOnce: atTurnEnds <= 1, left: t.left() }, { atMostOnce: true, left: 0 }, `handled at ${atTurnEnds} turn ends`);
	}) },
	{ name: "743: main is told once of a refusal it never saw while the old card is open", run: (m) => withMain(m, async (t) => {
		const { old, data } = await refusedReport(t);
		let turn = Promise.resolve();
		await t.prompts(() => { turn = t.turnEnds(); });
		await turn;
		for (let more = 0; more < 2; more++) await t.turnEnds();
		deepStrictEqual({ told: t.told(), recorded: t.recorded(), refusals: t.refusals(), left: t.left() }, {
			told: [{ decision_id: old.id, decision_operation: "report_refused", report_id: data.report_id, code: "invalid_decision", sent: 1 }],
			recorded: [{ scope: "conv:main", reportId: data.report_id, oldId: old.id, code: "invalid_decision" }], refusals: 1, left: 0 });
	}) },
	{ name: "743: a refusal main read in its tool result is not told again", run: (m) => withMain(m, async (t) => {
		const { data } = await refusedReport(t);
		strictEqual(await t.liveReport(data), "invalid_decision");
		for (let turn = 0; turn < 2; turn++) await t.turnEnds();
		deepStrictEqual({ told: t.told(), recorded: t.recorded().length, refusals: t.refusals(), left: t.left() }, { told: [], recorded: 1, refusals: 1, left: 0 });
	}) },
	{ name: "743: two refused reports of one card are two refusals", run: (m) => withMain(m, async (t) => {
		const { old, data } = await refusedReport(t);
		strictEqual(await t.liveReport(data), "invalid_decision");
		const second = { ...data, report_id: JSON.stringify([t.path, "tool-second"]) };
		t.add({ type: "custom", customType: REPORT, data: second });
		await t.turnEnds();
		deepStrictEqual(t.told().map(({ decision_id, report_id }) => ({ decision_id, report_id })), [{ decision_id: old.id, report_id: second.report_id }]);
	}) },
	{ name: "743: a refused report is only logged when its old card is closed", run: (m) => withMain(m, async (t) => {
		const { old } = await refusedReport(t);
		t.store.transitionDecision(old.id, t.store.getDecision(old.id)!.revision, { status: "closed", reason: "test" });
		for (let turn = 0; turn < 2; turn++) await t.turnEnds();
		deepStrictEqual({ told: t.told(), recorded: t.recorded(), refusals: t.refusals(), logs: t.logs(), left: t.left() }, { told: [], recorded: [], refusals: 1, logs: 1, left: 0 });
	}) },
	{ name: "743: a report that names no card of this conversation is only logged", run: (m) => withMain(m, async (t) => {
		const old = t.ask();
		const submissionId = await t.recheck(old.id);
		t.store.createConversation("other", "other");
		const other = t.store.createDecision({ ownerConv: "other", scope: "conv:other", workId: null, sourceSessionPath: t.path, sourceRequestId: "other",
			method: "question", payload: question, bindingState: "expired" } satisfies DecisionRequest);
		t.report(other, submissionId, {});
		t.add({ type: "custom", customType: REPORT, data: { kind: "question" } });
		t.add({ type: "custom", customType: REPORT, data: null });
		for (let turn = 0; turn < 2; turn++) await t.turnEnds();
		deepStrictEqual({ told: t.told(), recorded: t.recorded(), refusals: t.refusals(), left: t.left() }, { told: [], recorded: [], refusals: 3, left: 0 });
	}) },
	{ name: "743: a refusal does not lift the owner's Stop", run: (m) => withMain(m, async (t) => {
		await refusedReport(t);
		t.store.appendEvent("main", "agent.owner_stop", { owner_input_revision: t.store.lastSeq("main", "message.user") });
		await t.turnEnds();
		deepStrictEqual({ stands: t.hub.ownerStopStands("main"), told: t.told(), recorded: t.recorded().length, left: t.left() }, { stands: true, told: [], recorded: 1, left: 0 });
	}) },
	...FINAL_REFUSALS.map(([code, title, report]): Guard<Modules> => ({ name: `387: a work's report that ${title} is skipped, and the next one is applied (${code})`, run: (m) => withWork(m, async (t) => {
		const command = report(t);
		t.report("later", command, "progress", {});
		await t.turnEnds();
		deepStrictEqual({ refusal: t.refusal("refused"), later: t.store.workUpdateBySource(t.work.id, t.key("later"))?.kind ?? null, readTo: t.store.workEntryCursor(t.work.id),
			completed: t.store.getWork(t.work.id)!.status === "completed" }, { refusal: code, later: "progress", readTo: "later", completed: false });
	}) })),
	{ name: "387: a work's reports after a refused one are applied, and the refused one is read once", run: (m) => withWork(m, async (t) => {
		await workReports(t, true);
		for (let turn = 0; turn < 3; turn++) await t.turnEnds();
		deepStrictEqual({ refusedReads: t.handled.get(t.key("refused")), later: t.store.workUpdateBySource(t.work.id, t.key("later"))?.kind ?? null, readTo: t.store.workEntryCursor(t.work.id) },
			{ refusedReads: 1, later: "progress", readTo: "later" });
	}) },
	{ name: "387: commands a work received are not called unreached because an old report was refused", run: (m) => withWork(m, async (t) => {
		deepStrictEqual(await commandsAfterStart(t, true), { deliveries: ["accepted", "accepted"], unreached: [] });
	}) },
];

/** These hold today and must keep holding. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "845: main closes its own rechecked card that is no longer needed, and the chat card says why, once", run: (m) => withMain(m, async (t) => {
		const old = t.ask();
		const submissionId = await t.recheck(old.id);
		const data = t.report(old, submissionId, { no_longer_needed: "The deploy was cancelled" });
		strictEqual(await t.liveReport(data), "accepted");
		const { status, bindingState, reason } = t.store.getDecision(old.id)!;
		deepStrictEqual({ status, bindingState, reason }, { status: "closed", bindingState: "closed", reason: "no_longer_needed" });
		// The turn end reads the same report again.
		for (let turn = 0; turn < 2; turn++) await t.turnEnds();
		const shown = t.store.eventsOf("main", ["action.resolved"], 0).map((event) => event.data as { decisionId?: string; answer: { reason: string } }).filter((data) => data.decisionId === old.id);
		deepStrictEqual({ shown: shown.map(({ answer }) => answer.reason.includes("The deploy was cancelled")), told: t.told(), recorded: t.recorded(), refusals: t.refusals(), left: t.left() },
			{ shown: [true], told: [], recorded: [], refusals: 0, left: 0 });
	}) },
	{ name: "743: a report that met a database error is tried again and then applied", run: (m) => withMain(m, async (t) => {
		const old = t.ask();
		const submissionId = await t.recheck(old.id);
		t.report(old, submissionId, { replacement: { method: "question", required: true, payload: question } });
		const repair = failInsert(t.store, "events", "NEW.type = 'decision.replacement'");
		await t.turnEnds();
		deepStrictEqual({ handled: t.counts.handled, left: t.left(), replacedBy: t.store.getDecision(old.id)!.supersededBy }, { handled: 1, left: 1, replacedBy: null });
		repair();
		await t.turnEnds();
		const card = t.store.getDecision(old.id)!;
		deepStrictEqual({ handled: t.counts.handled, left: t.left(), status: card.status, replaced: card.supersededBy !== null }, { handled: 2, left: 0, status: "closed", replaced: true });
	}) },
	{ name: "387: a work's report that met a database error is tried again and then applied", run: (m) => withWork(m, async (t) => {
		await workReports(t, false);
		const repair = failInsert(t.store, "work_updates", "NEW.summary = 'later'");
		strictEqual(await t.read(), "disk full");
		deepStrictEqual([t.store.workUpdateBySource(t.work.id, t.key("later")), t.store.workEntryCursor(t.work.id)], [null, null]);
		repair();
		await t.turnEnds();
		deepStrictEqual([t.store.workUpdateBySource(t.work.id, t.key("later"))?.kind, t.store.workEntryCursor(t.work.id)], ["progress", "later"]);
	}) },
	{ name: "387: without a refused report the same commands raise no alert", run: (m) => withWork(m, async (t) => {
		deepStrictEqual(await commandsAfterStart(t, false), { deliveries: ["accepted", "accepted"], unreached: [] });
	}) },
	{ name: "743: a report whose recheck is not in the session yet is tried again and then applied", run: (m) => withMain(m, async (t) => {
		const old = t.ask();
		const submissionId = crypto.randomUUID();
		// The recheck is stored but its message is not in the session: only the store knows it.
		const claim = t.store.claimDecision(old.id, { expectedRevision: t.store.getDecision(old.id)!.revision, submissionId, mode: "recheck" });
		const data = t.report(old, submissionId, { replacement: { method: "question", required: true, payload: question } });
		await t.hub.reconcileDecisionMain("main");
		deepStrictEqual({ left: t.left(), told: t.told(), recorded: t.recorded(), replacedBy: t.store.getDecision(old.id)!.supersededBy }, { left: 1, told: [], recorded: [], replacedBy: null });
		strictEqual(await t.liveReport(data), "invalid_decision");
		const { text } = t.store.getEvent(claim.operation!.data.mainInputSeq!)!.data as { text: string };
		t.add({ type: "message", message: { role: "user", content: [{ type: "text", text }] } });
		await t.hub.reconcileDecisionMain("main");
		deepStrictEqual({ left: t.left(), told: t.told(), replaced: t.store.getDecision(old.id)!.supersededBy !== null }, { left: 0, told: [], replaced: true });
	}) },
	{ name: "387: a completed report that a required question holds back is read again", run: (m) => withWork(m, async (t) => {
		const old = t.store.createDecision({ ownerConv: "main", scope: `work:${t.work.id}`, workId: t.work.id, sourceSessionPath: t.work.sessionPath,
			sourceRequestId: "required", sourceCommandSeq: t.start.seq, method: "question", required: true, payload: question, bindingState: "unknown" });
		t.report("done", t.start, "completed", null);
		// Held back is no error: the read goes on and only the reading position waits.
		deepStrictEqual([await t.read(), t.refusal("done"), t.store.workEntryCursor(t.work.id)], ["read", "required_decisions_pending", null]);
		t.store.transitionDecision(old.id, t.store.getDecision(old.id)!.revision, { status: "closed", reason: "test" });
		await t.turnEnds();
		deepStrictEqual([t.store.getWork(t.work.id)!.status, t.store.workEntryCursor(t.work.id)], ["completed", "done"]);
	}) },
	{ name: "387: a store refusal that is not known to be final stops the read", run: (m) => withWork(m, async (t) => {
		t.report("later", t.start, "progress", {});
		const record = t.store.recordWorkUpdate;
		t.store.recordWorkUpdate = () => { throw new m.store.WorkStoreError("invalid_report_command"); };
		deepStrictEqual([await t.read(), t.store.workEntryCursor(t.work.id)], ["invalid_report_command", null]);
		t.store.recordWorkUpdate = record;
		deepStrictEqual([await t.read(), t.store.workEntryCursor(t.work.id)], ["read", "later"]);
	}) },
	{ name: "387: a session that cannot be read still tells main its command may not have arrived", run: (m) => withWork(m, async (t) => {
		t.session.readable = false;
		await t.restart();
		await t.instruct("first");
		ok(t.unreached().length > 0);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: "if (!userMessages.some((message) => message.split(\"\\n\").includes(expected))) throw", lines: 1 },
	{ file: "src/store.ts", anchor: "noteMainReportRefused(conv: string" },
	{ file: "src/store.ts", anchor: "refuseMainDecisionReport(conv: string" },
	{ file: "src/hub.ts", anchor: "if (!(error instanceof DecisionStoreError) || error.awaitsHistory) {", lines: 9 },
	{ file: "src/work.ts", anchor: "const FINAL_REPORT_REFUSALS", lines: 4 },
	{ file: "src/work.ts", anchor: "function refusedForGood(" },
	{ file: "src/work.ts", anchor: "if (error instanceof DecisionStoreError) this.store.noteMainReportRefused(", lines: 2 },
	{ file: "src/work.ts", anchor: "if (refusedForGood(error)) continue;", lines: 3 },
];
/** What the shared operators do not reach: a code dropped from the list, a class test, a note not sent, an entry not marked. */
export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "refusal-code-change", pattern: /"(?:[a-z]+_)+[a-z]+"(?=,)/g, replace: () => '"unhandled_refusal"' },
	{ name: "class-check-change", pattern: /error instanceof \w+/g, replace: () => "false" },
	{ name: "skip-removal", pattern: /\) continue;$/g, replace: () => ") throw error;" },
	{ name: "send-removal", pattern: /if \(notice\)/g, replace: () => "if (false)" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), hub: await import(join(src, "hub.ts")),
	approvals: await import(join(src, "approvals.ts")), decisions: await import(join(src, "decisions.ts")),
	work: await import(join(src, "work.ts")),
});
