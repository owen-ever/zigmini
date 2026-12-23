import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly watch: typeof import("../../src/work-watch.ts");
}

type Line = { line: string; fields: Record<string, unknown> };

/** Real Store and WorkWatcher; only the two log dependencies are recording fakes. */
function withWatcher(m: Modules, run: (t: {
	lines: Line[];
	event(type: string, fields?: Record<string, unknown>): void;
	observations(): Record<string, unknown>[];
}) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-compact-log-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	const { work, command } = store.createWork({ ownerConv: "main", title: "public", goal: "fixture", cwd: "/work",
		sessionPath: "/sessions/log.jsonl", requestKey: "fixture-log", sourceSessionPath: "/sessions/main.jsonl", payload: {} });
	store.setWorkCommandDelivery(command.id, "accepted");
	const lines: Line[] = [];
	const watcher = new m.watch.WorkWatcher(store, {
		requestStatus() {}, alerted() {}, changed() {},
		compactionLog: (line: string, fields: Record<string, unknown>) => { lines.push({ line, fields }); },
		// Stands in for hub.compactionFailureLog + sanitizeProviderError: only these fields leave, never raw text.
		describeCompactionFailure: (kind: string, failure: unknown) => {
			const f = typeof failure === "object" && failure !== null ? failure as Record<string, unknown> : {};
			return { failureKind: kind, provider: f.provider, model: f.model, error: "sanitized-error" };
		},
	}, m.watch.DEFAULT_WATCH, () => Date.parse(command.createdAt));
	try {
		watcher.resume();
		watcher.observe(work.id, { type: "agent_start" } as OmoEvent);
		run({
			lines,
			event: (type, fields = {}) => watcher.observe(work.id, { type, sessionId: "s", ...fields } as OmoEvent),
			observations: () => store["listWorkUpdates"](work.id).map((u) => u.details as Record<string, unknown>)
				.filter((d) => d?.source === "compaction-watcher"),
		});
	} finally {
		watcher.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const FAILED = { accepted: false, reason: "threshold", errorMessage: "PRIVATE_FIXTURE raw provider text",
	failure: { kind: "quota", provider: "prov", model: "mod", error: "PRIVATE_FIXTURE raw provider text" } };

/** The engine's terminal event for a failed blocking compaction that kept the previous context (`compaction/index.js`). */
function failedCompaction(requestId: string, kind: string, reason = "threshold"): Record<string, unknown> {
	return { requestId, reason, accepted: false, aborted: false, errorMessage: "Compaction failed; previous context retained", failure: { kind } };
}

type Verdict = import("../../src/work-watch.ts").Verdict;

/**
 * Bug 383 direction 3: the real Store and WorkWatcher with the router's status request, as in production. The clock is
 * the wall clock plus `skew`, because the store stamps reports with the wall clock and the guards run outside bun test.
 */
function withVerdict(m: Modules, run: (t: {
	event(type: string, fields?: Record<string, unknown>): void;
	verdict(): Verdict;
	report(kind: "progress" | "waiting"): void;
	skew(ms: number): void;
	restart(): void;
	evaluate(): void;
	alerts(): number;
	requests(): number;
	acceptLatest(): void;
	rejectLatest(): void;
	scheduled(): number;
}) => void, config: Partial<import("../../src/work-watch.ts").WatchConfig> = {}): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-compact-verdict-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	const { work, command } = store.createWork({ ownerConv: "main", title: "public", goal: "fixture", cwd: "/work",
		sessionPath: "/sessions/verdict.jsonl", requestKey: "fixture-verdict", sourceSessionPath: "/sessions/main.jsonl", payload: {} });
	store.setWorkCommandDelivery(command.id, "accepted");
	let skew = 0;
	let alerts = 0;
	let requests = 0;
	let reports = 0;
	const watcher = new m.watch.WorkWatcher(store, {
		requestStatus(workId: string, requestKey: string, instructions: string) {
			requests += 1;
			store.addWorkCommand(workId, { kind: "instruct", requestKey, sourceSessionPath: work.sessionPath, payload: { instructions, watcher: "status_request" } });
		},
		alerted() { alerts += 1; }, changed() {},
	}, { ...m.watch.DEFAULT_WATCH, ...config }, () => Date.now() + skew);
	// Counts re-judgments: a signal that cannot change a verdict must not schedule one.
	let scheduled = 0;
	const schedule = watcher.schedule.bind(watcher);
	watcher.schedule = () => { scheduled += 1; schedule(); };
	const latest = () => {
		const found = store["listWorkCommands"](work.id).at(-1);
		if (!found) throw new Error("command missing");
		return found;
	};
	try {
		watcher.resume();
		run({
			event: (type, fields = {}) => watcher.observe(work.id, { type, sessionId: "s", ...fields } as OmoEvent),
			verdict: () => watcher.verdict(store.getWork(work.id) ?? work),
			report: (kind) => {
				reports += 1;
				store.recordWorkUpdate(work.id, { sourceKey: `report-${reports}`, kind, commandSeq: latest().seq, summary: `${kind} summary`, details: {} });
			},
			skew: (ms) => { skew += ms; },
			// What a gateway restart does to the watcher: every live signal is dropped and reloads from the store.
			restart: () => { watcher.pause(); watcher.resume(); },
			evaluate: () => watcher.evaluate(),
			alerts: () => alerts,
			requests: () => requests,
			acceptLatest: () => store.setWorkCommandDelivery(latest().id, "accepted"),
			// A new instruction, and what WorkRouter does when the engine answers its `prompt` with an error (the bug 224 refusal).
			rejectLatest: () => {
				const added = store.addWorkCommand(work.id, { kind: "instruct", requestKey: "fixture-rejected", sourceSessionPath: work.sessionPath, payload: { instructions: "next" } });
				store.setWorkCommandDelivery(added.id, "sending");
				store.setWorkCommandDelivery(added.id, "rejected", { error: "prompt: compaction did not complete" });
			},
			scheduled: () => scheduled,
		});
	} finally {
		watcher.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "failed-blocking-compaction-logs-once-and-keeps-sanitized-error-and-model", run: (m) => withWatcher(m, (t) => {
		t.event("compaction_end", { requestId: "r1", ...FAILED });
		t.event("compaction_end", { requestId: "r1", ...FAILED });
		strictEqual(t.lines.length, 1);
		const [first] = t.lines;
		strictEqual(first?.line, "compaction_failed");
		strictEqual(first?.fields.route, "threshold");
		strictEqual(first?.fields.failureKind, "quota");
		ok(typeof first?.fields.workId === "string" && first.fields.workId.length > 0);
		const failed = t.observations().filter((d) => d.failureKind === "quota");
		strictEqual(failed.length, 1);
		strictEqual(failed[0]?.error, "sanitized-error");
		strictEqual(failed[0]?.provider, "prov");
		strictEqual(failed[0]?.model, "mod");
		ok(!JSON.stringify([t.lines, t.observations()]).includes("PRIVATE_FIXTURE"));
	}) },
	{ name: "fallback-compaction-logs-one-fallback-line-and-is-not-a-failure", run: (m) => withWatcher(m, (t) => {
		const fallback = { kind: "timeout", provider: "prov", model: "mod", error: "PRIVATE_FIXTURE", requestSent: true, skippedRequest: false };
		t.event("compaction_end", { requestId: "f1", reason: "overflow", result: {}, fallback });
		t.event("compaction_end", { requestId: "f1", reason: "overflow", result: {}, fallback });
		strictEqual(t.lines.length, 1);
		strictEqual(t.lines[0]?.line, "compaction_fallback");
		strictEqual(t.lines[0]?.fields.route, "overflow");
		strictEqual(t.lines[0]?.fields.failureKind, "timeout");
		deepStrictEqual(t.observations(), []);
	}) },
	{ name: "success-speculative-idle-and-aborted-compactions-log-nothing", run: (m) => withWatcher(m, (t) => {
		t.event("compaction_end", { requestId: "s1", accepted: true, reason: "threshold", result: { summary: "ok" } });
		t.event("compaction_end", { requestId: "s2", ...FAILED, reason: "speculative" });
		t.event("compaction_end", { requestId: "s3", ...FAILED, reason: "idle" });
		t.event("compaction_end", { requestId: "s4", ...FAILED, blocking: false });
		t.event("compaction_end", { requestId: "s5", aborted: true, reason: "threshold" });
		deepStrictEqual(t.lines, []);
		deepStrictEqual(t.observations(), []);
	}) },
	{ name: "route-is-sanitized-and-non-string-described-fields-are-not-stored", run: (m) => withWatcher(m, (t) => {
		t.event("compaction_end", { requestId: "p1", ...FAILED, reason: "Bad Reason ~/x" });
		t.event("compaction_end", { requestId: "p2", ...FAILED, reason: undefined, failure: { kind: "quota", provider: { raw: 1 }, model: 7 } });
		strictEqual(t.lines.length, 2);
		strictEqual(t.lines[0]?.fields.route, "unknown");
		strictEqual(t.lines[1]?.fields.route, "unknown");
		const second = t.observations().filter((d) => d.requestId === "p2")[0];
		ok(second && !("provider" in second) && !("model" in second));
	}) },
	// Bug 383 direction 3, the 2026-11-19 order in work 2db2011d: the turn reported, the compaction after its last reply
	// failed, the engine kept the previous context and the turn ended. That is a warning on the card, not "broken".
	{ name: "one-failed-compaction-after-the-report-is-a-warning-not-broken", run: (m) => withVerdict(m, (t) => {
		t.event("agent_start");
		t.event("message_end", { message: { role: "assistant", stopReason: "stop" } });
		t.report("progress");
		t.skew(1_000);
		t.event("compaction_end", failedCompaction("c1", "incomplete"));
		t.event("agent_settled");
		const verdict = t.verdict();
		strictEqual(verdict.state, "waiting");
		strictEqual(verdict.reason, "reported_progress");
		deepStrictEqual(verdict.warning && { ...verdict.warning, at: typeof verdict.warning.at },
			{ signal: "compaction_failed", failures: 1, kind: "incomplete", at: "string" });
		ok(verdict.note?.includes("incomplete"));
		t.evaluate();
		strictEqual(t.alerts(), 0);
	}) },
	// A turn that went on past a failure and stopped without a report gets the usual status request; that next turn is the
	// engine's second attempt. Only the second failure in a row, the same limit as main's fresh session (bug 224), is broken.
	{ name: "a-silent-stop-after-one-failure-gets-the-status-request-and-the-second-in-a-row-is-broken", run: (m) => withVerdict(m, (t) => {
		t.event("agent_start");
		t.event("compaction_end", failedCompaction("p1", "account_blocked"));
		t.event("message_end", { message: { role: "assistant", stopReason: "stop" } });
		t.event("agent_settled");
		const first = t.verdict();
		strictEqual(first.state, "unknown");
		strictEqual(first.warning?.failures, 1);
		// Past the (1 ms) report window, so this evaluation asks for the status report.
		t.skew(10);
		t.evaluate();
		strictEqual(t.alerts(), 0);
		strictEqual(t.requests(), 1);
		t.acceptLatest();
		t.event("compaction_end", failedCompaction("p2", "account_blocked", "pre_prompt"));
		t.event("agent_settled");
		const second = t.verdict();
		strictEqual(second.state, "broken");
		strictEqual(second.reason, "compaction_failed");
		strictEqual(second.evidence?.failures, 2);
		strictEqual(second.evidence?.message, "account_blocked");
		strictEqual(second.warning, undefined);
		t.evaluate();
		strictEqual(t.alerts(), 1);
	}, { reportRequestMs: 1 }) },
	// A failed required compaction before a prompt stops that turn: the engine rejects the command and nothing sends it again,
	// so the first failure is already broken. A rejection with no compaction failure stays what it was.
	{ name: "a-pre-prompt-failure-that-rejects-the-command-is-broken-at-once", run: (m) => withVerdict(m, (t) => {
		t.rejectLatest();
		t.event("agent_settled");
		strictEqual(t.verdict().reason, "command_rejected");
		t.event("compaction_end", failedCompaction("q1", "refused", "pre_prompt"));
		const verdict = t.verdict();
		strictEqual(verdict.state, "broken");
		strictEqual(verdict.reason, "compaction_failed");
		strictEqual(verdict.evidence?.failures, 1);
		strictEqual(verdict.evidence?.command_rejected, true);
		t.evaluate();
		strictEqual(t.alerts(), 1);
	}) },
	// Any applied compaction (a fallback checkpoint, an idle or speculative summary) ends the run of failures; a
	// non-blocking failure is not counted.
	{ name: "an-applied-compaction-ends-the-run-of-failures", run: (m) => withVerdict(m, (t) => {
		t.event("agent_start");
		const before = t.scheduled();
		t.event("compaction_end", { requestId: "a0", reason: "threshold", accepted: true, result: {} });
		strictEqual(t.scheduled(), before, "an applied compaction with no failures to end changes no verdict");
		t.event("compaction_end", failedCompaction("a1", "quota"));
		const ending = t.scheduled();
		t.event("compaction_end", { requestId: "a2", reason: "extension", blocking: false, accepted: true, result: { summary: "s" } });
		strictEqual(t.verdict().warning, undefined);
		ok(t.scheduled() > ending, "ending a run of failures re-judges the work, so the card drops the warning");
		t.event("compaction_end", failedCompaction("a3", "quota"));
		t.event("compaction_end", { ...failedCompaction("a4", "quota"), reason: "speculative" });
		t.event("agent_settled");
		const verdict = t.verdict();
		ok(verdict.state !== "broken");
		strictEqual(verdict.warning?.failures, 1);
		t.event("agent_start");
		t.event("compaction_end", { requestId: "a5", reason: "threshold", accepted: true, result: {}, fallback: { kind: "quota" } });
		strictEqual(t.verdict().warning, undefined);
		// An older engine sends no request id: each terminal is its own failure, never a repeat of an earlier one.
		for (let attempt = 0; attempt < 2; attempt++) t.event("compaction_end", { reason: "threshold", accepted: false, failure: { kind: "quota" } });
		strictEqual(t.verdict().warning?.failures, 2);
	}) },
	// The run of failures is the work's record, not a live signal: a gateway restart reloads it from the observations.
	{ name: "the-run-of-failures-survives-a-restart", run: (m) => {
		withVerdict(m, (t) => {
			t.event("agent_start");
			t.event("compaction_end", failedCompaction("r1", "timeout"));
			t.event("compaction_end", failedCompaction("r2", "timeout"));
			t.restart();
			t.event("agent_settled");
			const verdict = t.verdict();
			strictEqual(verdict.state, "broken");
			strictEqual(verdict.evidence?.failures, 2);
		});
		withVerdict(m, (t) => {
			t.event("agent_start");
			t.event("compaction_end", failedCompaction("r1", "timeout"));
			t.event("compaction_end", { requestId: "r2", reason: "threshold", accepted: true, result: {} });
			t.event("compaction_end", failedCompaction("r3", "timeout"));
			t.restart();
			t.event("agent_settled");
			const verdict = t.verdict();
			ok(verdict.state !== "broken");
			strictEqual(verdict.warning?.failures, 1);
			// A repeated terminal of a counted request (a replay after the restart) is not a second failure.
			t.event("compaction_end", failedCompaction("r3", "timeout"));
			strictEqual(t.verdict().warning?.failures, 1);
		});
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work-watch.ts", anchor: "this.pendingCompaction = { line: \"compaction_failed\"", lines: 1 },
	{ file: "src/work-watch.ts", anchor: "this.pendingCompaction = { line: \"compaction_fallback\"", lines: 1 },
	{ file: "src/work-watch.ts", anchor: "private emitCompaction(", lines: 12 },
	{ file: "src/work-watch.ts", anchor: "const COMPACTION_ROUTE =", lines: 1 },
	// Bug 383 direction 3: the run of failures, its end, its reload and the warning/broken verdicts.
	{ file: "src/work-watch.ts", anchor: "const BROKEN_COMPACTION_FAILURES = 2;", lines: 1 },
	{ file: "src/work-watch.ts", anchor: 'if (!failures || verdict.state === "broken" || TERMINAL.has(verdict.state)) return verdict;', lines: 4 },
	{ file: "src/work-watch.ts", anchor: 'const turnStopped = command.delivery === "rejected";', lines: 3 },
	{ file: "src/work-watch.ts", anchor: "if (failureKind) live.compactionFailures = {", lines: 2 },
	{ file: "src/work-watch.ts", anchor: "if (previousFailures !== live.compactionFailures) {", lines: 1 },
	{ file: "src/work-watch.ts", anchor: "const blocking = blockingCompaction(event);", lines: 2 },
	{ file: "src/work-watch.ts", anchor: 'if (outcome.status === "completed") {', lines: 8 },
	{ file: "src/work-watch.ts", anchor: "live.compactionFailures = { count: (live.compactionFailures?.count ?? 0) + 1, kind: outcome.failureKind", lines: 1 },
];

export const load = async (src: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), watch: await import(join(src, "work-watch.ts")),
});
