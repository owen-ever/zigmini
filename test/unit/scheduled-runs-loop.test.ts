import { afterEach, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import { ReminderLoop } from "../../src/schedule/reminders.ts";
import { ScheduledRunLoop, type ScheduledRunDeps } from "../../src/schedule/runs.ts";
import type { ContentInput, ContentResult } from "../../src/schedule/script-runner.ts";
import type { ScheduledRunInput } from "../../src/schedule/run-types.ts";
import { setServerLanguage } from "../../src/server-text.ts";

const TZ = "Asia/Seoul";
/** Local Seoul wall time "YYYY-MM-DDTHH:MM:SS" as epoch ms. */
const at = (local: string) => Date.parse(`${local}+09:00`);
const iso = (local: string) => new Date(at(local)).toISOString();
const MIN = 60_000;

const dirs: string[] = [];
const stores = new Set<Store>();
afterEach(() => {
	for (const store of stores) store.close();
	stores.clear();
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
	setServerLanguage(() => "en");
});

interface PendingRun {
	readonly input: ContentInput;
	readonly resolve: (result: ContentResult) => void;
}
interface Notice {
	readonly title: string;
	readonly note: string;
	readonly key: string;
}

/** Fake clock, fake content runner (the test resolves each run), recording admit/dispatch/notify/publish, real Store. */
class Harness {
	readonly dir = mkdtempSync(join(tmpdir(), "zgw-sched-loop-"));
	readonly cwd = mkdtempSync(join(tmpdir(), "zgw-sched-loop-cwd-"));
	readonly store: Store;
	readonly runs: PendingRun[] = [];
	readonly dispatched: string[] = [];
	readonly notices: Notice[] = [];
	readonly published: unknown[] = [];
	readonly admits: number[] = [];
	refusal: Response | null = null;
	now = 0;
	readonly loop: ScheduledRunLoop;

	constructor(overrides: Partial<ScheduledRunDeps> = {}) {
		dirs.push(this.dir, this.cwd);
		this.store = new Store(this.dir);
		stores.add(this.store);
		this.loop = new ScheduledRunLoop({
			store: this.store, timeZone: TZ, sessionDir: "/sessions", slot: "a", clock: () => this.now,
			runContent: (input) => new Promise<ContentResult>((resolve) => { this.runs.push({ input, resolve }); }),
			admit: async (operation) => {
				this.admits.push(this.now);
				const refusal = this.refusal;
				return refusal ? refusal.clone() : operation();
			},
			dispatch: (workId) => { this.dispatched.push(workId); },
			notify: (title, note, _now, key) => { this.notices.push({ title, note, key }); },
			publish: (event) => { this.published.push(event); },
			...overrides,
		});
	}

	schedule(fields: Partial<ScheduledRunInput> = {}, createdAt = iso("2026-12-17T08:00:00")) {
		return this.store.createScheduledRun({
			name: "Mail check", rule: { kind: "daily", time: "09:00" }, contentKind: "script", content: "printf 'hi\\n'\n",
			cwd: this.cwd, scriptTimeoutS: 60, workLimitMin: 120, enabled: true, createdBy: "web", ...fields,
		}, createdAt);
	}

	async tick(local: string): Promise<void> {
		this.now = at(local);
		await this.loop.tick(this.now);
	}

	/** Resolves run [index] at [local] and waits until the loop's background settle has finished. */
	async settle(index: number, result: ContentResult, local: string): Promise<void> {
		const run = this.runs[index];
		if (!run) throw new Error(`no run ${index}`);
		this.now = at(local);
		run.resolve(result);
		await this.loop.idle();
	}

	occurrences(scheduleId: string) {
		return this.store.recentScheduledOccurrences(scheduleId, 50);
	}

	worksFor(scheduleId: string) {
		return this.occurrences(scheduleId).filter((o) => o.workId !== null).map((o) => this.store.getWork(o.workId!)!);
	}
}

const OUTPUT: ContentResult = { kind: "output", text: "Check the mail and report the to-do list" };

test("happy: a due daily occurrence runs once, makes one work with the preface and output, and a repeat tick adds nothing", async () => {
	setServerLanguage(() => "en");
	const h = new Harness();
	const run = h.schedule();
	await h.tick("2026-12-17T09:00:30");
	expect(h.runs).toHaveLength(1);
	expect(h.runs[0]!.input).toMatchObject({ contentKind: "script", cwd: h.cwd, timeoutS: 60,
		schedule: { id: run.id, name: "Mail check", dueAt: iso("2026-12-17T09:00:00"), lastStartedAt: "" } });
	expect(h.occurrences(run.id).map((o) => o.state)).toEqual(["running"]);
	await h.settle(0, OUTPUT, "2026-12-17T09:00:31");

	const [occurrence] = h.occurrences(run.id);
	expect(occurrence).toMatchObject({ state: "started", startedAt: iso("2026-12-17T09:00:31") });
	const works = h.worksFor(run.id);
	expect(works).toHaveLength(1);
	expect(works[0]).toMatchObject({ title: "Scheduled: Mail check", goal: "Scheduled run of Mail check (2026-12-17 09:00)", cwd: h.cwd, thinkingLevel: null, ownerConv: "main" });
	const payload = h.store.listWorkCommands(works[0]!.id)[0]!.payload as { instructions: string };
	const [preface, output] = payload.instructions.split("\n\n");
	expect(preface).toContain("Mail check");
	expect(preface).toContain("2026-12-17 09:00");
	expect(preface).toContain("120 minutes");
	expect(output).toBe(OUTPUT.text);
	expect(h.dispatched).toEqual([works[0]!.id]);
	expect(h.notices).toEqual([]);
	expect(h.published).toEqual([{ type: "scheduled-runs.updated", conv: "*" }, { type: "scheduled-runs.updated", conv: "*" }]);

	await h.tick("2026-12-17T09:00:30");
	await h.tick("2026-12-17T09:01:30");
	expect(h.runs).toHaveLength(1);
	expect(h.worksFor(run.id)).toHaveLength(1);
	expect(h.dispatched).toHaveLength(1);
	expect(h.published).toHaveLength(2);
});

test("Korean instructions: title, goal and preface come from the Korean text", async () => {
	setServerLanguage(() => "ko");
	const h = new Harness();
	const run = h.schedule({ name: "메일 확인" });
	await h.tick("2026-12-17T09:00:30");
	await h.settle(0, OUTPUT, "2026-12-17T09:00:31");
	const [work] = h.worksFor(run.id);
	expect(work).toMatchObject({ title: "예약: 메일 확인", goal: "메일 확인 예약 실행 (2026-12-17 09:00)" });
	const payload = h.store.listWorkCommands(work!.id)[0]!.payload as { instructions: string };
	expect(payload.instructions.startsWith("이 작업은 예약 실행입니다.")).toBe(true);
	expect(payload.instructions.endsWith(`\n\n${OUTPUT.text}`)).toBe(true);
});

test("empty output ends as skipped_empty with no work and no notice", async () => {
	const h = new Harness();
	const run = h.schedule();
	await h.tick("2026-12-17T09:00:30");
	await h.settle(0, { kind: "empty" }, "2026-12-17T09:00:31");
	expect(h.occurrences(run.id)).toMatchObject([{ state: "skipped_empty", workId: null }]);
	expect(h.dispatched).toEqual([]);
	expect(h.notices).toEqual([]);
});

test("missed: 31 minutes late records missed and one notice; 29:59 late still runs", async () => {
	const late = new Harness();
	const lateRun = late.schedule();
	await late.tick("2026-12-17T09:31:00");
	expect(late.runs).toHaveLength(0);
	expect(late.occurrences(lateRun.id)).toMatchObject([{ state: "missed", dueAt: iso("2026-12-17T09:00:00"), source: "timer" }]);
	expect(late.notices).toHaveLength(1);
	expect(late.notices[0]!.key).toBe(`scheduled-run:${lateRun.id}@${iso("2026-12-17T09:00:00")}:missed`);
	await late.tick("2026-12-17T09:32:00");
	expect(late.notices).toHaveLength(1);

	const edge = new Harness();
	const edgeRun = edge.schedule();
	await edge.tick("2026-12-17T09:29:59");
	expect(edge.runs).toHaveLength(1);
	expect(edge.occurrences(edgeRun.id)).toMatchObject([{ state: "running" }]);
	expect(edge.notices).toEqual([]);
});

test("look-back: weekly Monday 09:00 with the gateway off Monday to Wednesday records one missed and one notice", async () => {
	const h = new Harness();
	const run = h.schedule({ rule: { kind: "weekly", days: [1], time: "09:00" } }, iso("2026-12-10T12:00:00"));
	await h.tick("2026-12-16T10:00:00");
	expect(h.occurrences(run.id)).toMatchObject([{ state: "missed", dueAt: iso("2026-12-14T09:00:00") }]);
	expect(h.notices).toHaveLength(1);
	expect(h.runs).toHaveLength(0);
});

test("look-back: several missed days record only the latest one", async () => {
	const h = new Harness();
	const run = h.schedule({}, iso("2026-12-10T12:00:00"));
	await h.tick("2026-12-14T10:00:00");
	expect(h.occurrences(run.id).map((o) => o.dueAt)).toEqual([iso("2026-12-14T09:00:00")]);
	expect(h.notices).toHaveLength(1);
});

test("once: missed while off turns the schedule off; a claimed once turns it off too", async () => {
	const missed = new Harness();
	const gone = missed.schedule({ rule: { kind: "once", date: "2026-12-16", time: "09:00" } }, iso("2026-12-15T12:00:00"));
	await missed.tick("2026-12-17T08:00:00");
	expect(missed.occurrences(gone.id)).toMatchObject([{ state: "missed" }]);
	expect(missed.store.getScheduledRun(gone.id)).toMatchObject({ enabled: false, revision: gone.revision, updatedAt: iso("2026-12-17T08:00:00") });
	expect(missed.notices).toHaveLength(1);

	const claimed = new Harness();
	const once = claimed.schedule({ rule: { kind: "once", date: "2026-12-17", time: "09:00" } }, iso("2026-12-15T12:00:00"));
	await claimed.tick("2026-12-17T09:00:30");
	expect(claimed.runs).toHaveLength(1);
	expect(claimed.store.getScheduledRun(once.id)).toMatchObject({ enabled: false, revision: once.revision, updatedAt: iso("2026-12-17T09:00:30") });
	await claimed.tick("2026-12-18T09:00:30");
	expect(claimed.runs).toHaveLength(1);
});

test("disabled schedule: nothing runs and nothing is recorded", async () => {
	const h = new Harness();
	const run = h.schedule({ enabled: false });
	await h.tick("2026-12-17T09:00:30");
	expect(h.runs).toEqual([]);
	expect(h.occurrences(run.id)).toEqual([]);
	expect(h.published).toEqual([]);
});

test("two schedules missed in one tick keep two stored notices (distinct notice keys)", async () => {
	const sink: { reminders?: ReminderLoop } = {};
	const h = new Harness({ notify: (title, note, now, key) => { sink.reminders?.notify(title, note, now, key); } });
	const reminders = new ReminderLoop(h.store, () => null, () => {}, { defaultMinutes: 10, timeZone: TZ, allDayHour: 9 }, () => []);
	sink.reminders = reminders;
	h.schedule({ name: "A" });
	h.schedule({ name: "B" });
	await h.tick("2026-12-17T09:40:00");
	const stored = reminders.pending(h.now).filter((r) => r.id.startsWith("notice:scheduled-run:"));
	expect(stored).toHaveLength(2);
	expect(new Set(stored.map((r) => r.id)).size).toBe(2);
});

test("overlap: yesterday's work still running skips today with one notice; a waiting_input blocker over two days gives two skips and one notice", async () => {
	const h = new Harness();
	const run = h.schedule({}, iso("2026-12-16T08:00:00"));
	await h.tick("2026-12-16T09:00:30");
	await h.settle(0, OUTPUT, "2026-12-16T09:00:31");
	const [work] = h.worksFor(run.id);
	const db = Reflect.get(h.store, "db") as { query(sql: string): { run(...args: unknown[]): unknown } };
	db.query("UPDATE work_items SET status = 'waiting_input' WHERE id = ?").run(work!.id);
	expect(h.store.getWork(work!.id)?.status).toBe("waiting_input");

	await h.tick("2026-12-17T09:00:30");
	await h.tick("2026-12-18T09:00:30");
	const skipped = h.occurrences(run.id).filter((o) => o.state === "skipped_overlap");
	expect(skipped).toHaveLength(2);
	expect(skipped.every((o) => o.reason === `blocked_by:${work!.id}`)).toBe(true);
	const blocked = h.notices.filter((n) => n.key.endsWith(":blocked"));
	expect(blocked).toHaveLength(1);
	expect(blocked[0]!.note).toContain(work!.title);
	expect(h.runs).toHaveLength(1);
});

test("overlap: the previous occurrence's script still running (hung) skips the next one instead of running twice", async () => {
	const h = new Harness();
	const run = h.schedule({}, iso("2026-12-16T08:00:00"));
	await h.tick("2026-12-16T09:00:30");
	await h.tick("2026-12-17T09:00:30");
	expect(h.runs).toHaveLength(1);
	expect(h.occurrences(run.id).find((o) => o.dueAt === iso("2026-12-17T09:00:00"))).toMatchObject({
		state: "skipped_overlap", reason: `blocked_by_script:${iso("2026-12-16T09:00:00")}` });
	// The day-old running script is held by this process, so it is not marked interrupted under it.
	expect(h.occurrences(run.id).find((o) => o.dueAt === iso("2026-12-16T09:00:00"))?.state).toBe("running");
});

test("secret_found: failed, no work, one notice with kinds and counts only", async () => {
	const h = new Harness();
	const run = h.schedule();
	await h.tick("2026-12-17T09:00:30");
	await h.settle(0, { kind: "failed", reason: "secret_found", findings: [{ kind: "token", label: "Token or API key", count: 2 }] }, "2026-12-17T09:00:31");
	expect(h.occurrences(run.id)).toMatchObject([{ state: "failed", reason: "secret_found", workId: null, detail: { findings: [{ kind: "token", count: 2 }] } }]);
	expect(JSON.stringify(h.occurrences(run.id)[0]!.detail)).not.toContain("label");
	expect(h.dispatched).toEqual([]);
	expect(h.notices).toHaveLength(1);
	expect(h.notices[0]!.note).toContain("2");
	expect(h.notices[0]!.key).toBe(`scheduled-run:${run.id}@${iso("2026-12-17T09:00:00")}:failed`);
});

test("every script failure reason (exit, timeout, size, spawn, kill) gives one notice each", async () => {
	const reasons = ["script_exit:3", "script_timeout", "output_too_large", "script_spawn:ENOENT", "script_kill:EPERM", "script_kill:group_alive"];
	for (const reason of reasons) {
		const h = new Harness();
		const run = h.schedule();
		await h.tick("2026-12-17T09:00:30");
		await h.settle(0, { kind: "failed", reason, stderrHead: "boom" }, "2026-12-17T09:00:31");
		expect(h.occurrences(run.id)).toMatchObject([{ state: "failed", reason, detail: { stderrHead: "boom" } }]);
		expect(h.notices).toHaveLength(1);
		expect(h.notices[0]!.note).toContain(reason);
	}
});

test("work time limit: no cancel at 09:26, one cooperative cancel and one notice at 09:35:01, none added later", async () => {
	const h = new Harness();
	const run = h.schedule({ workLimitMin: 10 });
	await h.tick("2026-12-17T09:00:30");
	await h.settle(0, OUTPUT, "2026-12-17T09:25:00");
	const [work] = h.worksFor(run.id);
	const cancels = () => h.store.listWorkCommands(work!.id).filter((c) => c.kind === "cancel");
	await h.tick("2026-12-17T09:26:00");
	expect(cancels()).toHaveLength(0);
	await h.tick("2026-12-17T09:35:01");
	expect(cancels()).toHaveLength(1);
	expect(cancels()[0]).toMatchObject({ requestKey: `schedule-timeout:${run.id}@${iso("2026-12-17T09:00:00")}`, sourceSessionPath: work!.sessionPath,
		payload: { reason: "scheduled_run_time_limit", mode: "cooperative" } });
	expect(h.dispatched).toEqual([work!.id, work!.id]);
	expect(h.notices.filter((n) => n.key.endsWith(":timeout"))).toHaveLength(1);
	expect(h.occurrences(run.id)[0]!.workCancelSentAt).toBe(iso("2026-12-17T09:35:01"));
	await h.tick("2026-12-17T09:36:01");
	expect(cancels()).toHaveLength(1);
	expect(h.notices.filter((n) => n.key.endsWith(":timeout"))).toHaveLength(1);
});

test("deleted schedule: its unfinished work still gets the time-limit cancel", async () => {
	const h = new Harness();
	const run = h.schedule({ workLimitMin: 10 });
	await h.tick("2026-12-17T09:00:30");
	await h.settle(0, OUTPUT, "2026-12-17T09:00:31");
	const [work] = h.worksFor(run.id);
	expect(h.store.deleteScheduledRun(run.id)).toBe(true);
	await h.tick("2026-12-17T09:11:00");
	expect(h.store.listWorkCommands(work!.id).filter((c) => c.kind === "cancel")).toHaveLength(1);
});

test("admission refused (503): nothing recorded; once admission opens, one work", async () => {
	const h = new Harness();
	const run = h.schedule();
	h.refusal = Response.json({ error: "maintenance_held" }, { status: 503 });
	await h.tick("2026-12-17T09:00:30");
	expect(h.admits).toHaveLength(1);
	expect(h.occurrences(run.id)).toEqual([]);
	expect(h.runs).toEqual([]);
	h.refusal = null;
	await h.tick("2026-12-17T09:05:30");
	await h.settle(0, OUTPUT, "2026-12-17T09:05:31");
	expect(h.worksFor(run.id)).toHaveLength(1);
});

test("admission refused (409) when the output is ready keeps it running and retries next tick; past 30 minutes it fails", async () => {
	const h = new Harness();
	const run = h.schedule();
	await h.tick("2026-12-17T09:00:30");
	h.refusal = Response.json({ error: "session_rotating" }, { status: 409 });
	const admitted = h.admits.length;
	await h.settle(0, OUTPUT, "2026-12-17T09:00:31");
	expect(h.admits).toHaveLength(admitted + 1);
	await h.tick("2026-12-17T09:01:30");
	expect(h.admits).toHaveLength(admitted + 2);
	expect(h.occurrences(run.id)).toMatchObject([{ state: "running" }]);
	h.refusal = null;
	await h.tick("2026-12-17T09:02:30");
	expect(h.worksFor(run.id)).toHaveLength(1);
	expect(h.dispatched).toHaveLength(1);

	const timeout = new Harness();
	const slow = timeout.schedule();
	await timeout.tick("2026-12-17T09:00:30");
	timeout.refusal = Response.json({ error: "session_rotating" }, { status: 409 });
	await timeout.settle(0, OUTPUT, "2026-12-17T09:00:31");
	await timeout.tick("2026-12-17T09:10:00");
	expect(timeout.occurrences(slow.id)).toMatchObject([{ state: "running" }]);
	await timeout.tick("2026-12-17T09:31:00");
	expect(timeout.occurrences(slow.id)).toMatchObject([{ state: "failed", reason: "admission_timeout" }]);
	expect(timeout.notices).toHaveLength(1);
	expect(timeout.worksFor(slow.id)).toEqual([]);
});

test("tick limit: five schedules due in the same minute claim four this tick and one the next", async () => {
	const h = new Harness();
	const runs = ["A", "B", "C", "D", "E"].map((name) => h.schedule({ name, contentKind: "text", content: `do ${name}` }));
	await h.tick("2026-12-17T09:00:10");
	expect(h.runs).toHaveLength(4);
	await h.tick("2026-12-17T09:01:10");
	expect(h.runs).toHaveLength(5);
	expect(runs.every((r) => h.occurrences(r.id).length === 1)).toBe(true);
});

test("concurrency: four scripts running keep a fifth unclaimed until one ends", async () => {
	const wakes: (() => void)[] = [];
	const h = new Harness({ publish: () => { for (const wake of wakes.splice(0)) wake(); } });
	const runs = ["A", "B", "C", "D", "E"].map((name) => h.schedule({ name }));
	await h.tick("2026-12-17T09:00:10");
	expect(h.runs).toHaveLength(4);
	await h.tick("2026-12-17T09:01:10");
	expect(h.runs).toHaveLength(4);
	expect(runs.filter((r) => h.occurrences(r.id).length === 0)).toHaveLength(1);
	const settled = new Promise<void>((resolve) => { wakes.push(resolve); });
	h.now = at("2026-12-17T09:01:20");
	h.runs[0]!.resolve({ kind: "empty" });
	await settled;
	await h.tick("2026-12-17T09:02:10");
	expect(h.runs).toHaveLength(5);
});

test("a script stopped by gateway shutdown records nothing and sends no notice; the stale rule makes it interrupted later", async () => {
	const h = new Harness();
	const run = h.schedule();
	await h.tick("2026-12-17T09:00:30");
	await h.settle(0, { kind: "failed", reason: "script_stopped" }, "2026-12-17T09:00:31");
	expect(h.occurrences(run.id)).toMatchObject([{ state: "running" }]);
	expect(h.notices).toEqual([]);
	await h.tick("2026-12-17T09:12:00");
	expect(h.occurrences(run.id)).toMatchObject([{ state: "failed", reason: "interrupted" }]);
	expect(h.notices).toHaveLength(1);
	expect(h.runs).toHaveLength(1);
});

test("stale running row from a dead gateway becomes interrupted with one notice and is not run again", async () => {
	const h = new Harness();
	const run = h.schedule();
	h.store.claimScheduledOccurrence({ scheduleId: run.id, dueAt: iso("2026-12-17T09:00:00"), source: "timer", slot: "b", now: iso("2026-12-17T09:00:05") });
	await h.tick("2026-12-17T09:05:00");
	expect(h.occurrences(run.id)).toMatchObject([{ state: "running" }]);
	await h.tick("2026-12-17T09:12:00");
	expect(h.occurrences(run.id)).toMatchObject([{ state: "failed", reason: "interrupted" }]);
	expect(h.notices).toHaveLength(1);
	expect(h.runs).toEqual([]);
	await h.tick("2026-12-17T09:13:00");
	expect(h.runs).toEqual([]);
	expect(h.notices).toHaveLength(1);
});

test("missing cwd: failed cwd_missing with one notice and no run", async () => {
	const h = new Harness();
	const run = h.schedule({ cwd: join(h.cwd, "gone") });
	await h.tick("2026-12-17T09:00:30");
	expect(h.occurrences(run.id)).toMatchObject([{ state: "failed", reason: "cwd_missing" }]);
	expect(h.notices).toHaveLength(1);
	expect(h.runs).toEqual([]);
	await h.tick("2026-12-17T09:01:30");
	expect(h.notices).toHaveLength(1);
});

test("finish throwing request_key_conflict records the occurrence failed and the tick carries on", async () => {
	const h = new Harness();
	const errors = spyOn(console, "error").mockImplementation(() => {});
	try {
		const run = h.schedule();
		const other = h.schedule({ name: "Other", rule: { kind: "daily", time: "09:01" } });
		const dueAt = iso("2026-12-17T09:00:00");
		h.store.createWork({ ownerConv: "main", title: "taken", goal: "taken", cwd: h.cwd, sessionPath: "/sessions/taken.jsonl",
			requestKey: `schedule:${run.id}@${dueAt}`, sourceSessionPath: "/internal/other", payload: { instructions: "x" } });
		await h.tick("2026-12-17T09:00:30");
		await h.settle(0, OUTPUT, "2026-12-17T09:00:31");
		expect(h.occurrences(run.id)).toMatchObject([{ state: "failed", reason: "request_key_conflict", workId: null }]);
		expect(errors.mock.calls.some((call) => String(call[0]).startsWith("scheduled runs:"))).toBe(true);
		await h.tick("2026-12-17T09:01:30");
		await h.settle(1, OUTPUT, "2026-12-17T09:01:31");
		expect(h.worksFor(other.id)).toHaveLength(1);
	} finally {
		errors.mockRestore();
	}
});

test("a tick error is logged as one 'scheduled runs:' line and the next tick works", async () => {
	const errors = spyOn(console, "error").mockImplementation(() => {});
	try {
		let broken = true;
		const h = new Harness();
		const real = h.store.listScheduledRuns.bind(h.store);
		h.store.listScheduledRuns = () => {
			if (broken) throw new Error("disk gone");
			return real();
		};
		const run = h.schedule();
		await h.tick("2026-12-17T09:00:30");
		expect(errors.mock.calls.filter((call) => String(call[0]).startsWith("scheduled runs:"))).toHaveLength(1);
		broken = false;
		await h.tick("2026-12-17T09:01:30");
		expect(h.occurrences(run.id)).toMatchObject([{ state: "running" }]);
	} finally {
		errors.mockRestore();
	}
});

test("overlapping tick calls share the one in-flight tick", async () => {
	const h = new Harness();
	h.schedule();
	h.now = at("2026-12-17T09:00:30");
	const first = h.loop.tick(h.now);
	const second = h.loop.tick(h.now);
	expect(second).toBe(first);
	await first;
	expect(h.runs).toHaveLength(1);
	expect(h.admits).toHaveLength(1);
});

test("main is never blocked: the loop takes no hub, and a fake hub's main-input methods are never called", async () => {
	// Type-level: ScheduledRunDeps has no hub, and none of the main-input functions.
	const noHub: "hub" extends keyof ScheduledRunDeps ? false : true = true;
	const noMainInput: Extract<keyof ScheduledRunDeps, "acceptMainUser" | "sendText" | "dispatchDecisionMain"> extends never ? true : false = true;
	expect(noHub && noMainInput).toBe(true);

	const mainCalls: string[] = [];
	const hub = {
		admitWorkRequest: (operation: () => Promise<Response>) => operation(),
		acceptMainUser: () => { mainCalls.push("acceptMainUser"); },
		sendText: () => { mainCalls.push("sendText"); },
		dispatchDecisionMain: () => { mainCalls.push("dispatchDecisionMain"); },
	};
	const h = new Harness({ admit: (operation) => hub.admitWorkRequest(operation) });
	const run = h.schedule();
	h.schedule({ name: "Late", rule: { kind: "daily", time: "08:00" } });
	await h.tick("2026-12-17T09:00:30");
	await h.settle(0, OUTPUT, "2026-12-17T09:00:31");
	await h.tick("2026-12-17T11:01:00");
	expect(h.worksFor(run.id)).toHaveLength(1);
	expect(mainCalls).toEqual([]);
});
