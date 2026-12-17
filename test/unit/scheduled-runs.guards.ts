import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

/**
 * Improvement 477 todo 12: mutation guards for scheduled runs. test/mutation/scheduled-runs.test.ts mutates the regions
 * below and runs only the guard set of the mutated file (GUARD_SETS), so a mutant pays for its own module's guards.
 * Later parts (the loop, the API, the proposal) append their regions to MUTATION_REGIONS, their guards as a new export
 * and one GUARD_SETS entry per file.
 */
interface Modules {
	readonly time: typeof import("../../src/schedule/run-time.ts");
	readonly script: typeof import("../../src/schedule/script-runner.ts");
	readonly store: typeof import("../../src/store.ts");
}

export async function load(src: string): Promise<Modules> {
	return {
		time: await import(join(src, "schedule/run-time.ts")),
		script: await import(join(src, "schedule/script-runner.ts")),
		store: await import(join(src, "store.ts")),
	};
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	// run-time.ts: when an occurrence is due, and which rules are accepted.
	{ file: "src/schedule/run-time.ts", anchor: "export function firstLocalInstant(" },
	{ file: "src/schedule/run-time.ts", anchor: "export function occurrences(" },
	{ file: "src/schedule/run-time.ts", anchor: "function isCalendarDate(" },
	{ file: "src/schedule/run-time.ts", anchor: "function isWeekdayList(" },
	{ file: "src/schedule/run-time.ts", anchor: "export function validateRule(" },
	// script-runner.ts: limit result, exit code, group end after a limit, EPERM rule, output cap, empty output, secrets, environment.
	{ file: "src/schedule/script-runner.ts", anchor: 'if (typeof first === "string")', lines: 8 },
	{ file: "src/schedule/script-runner.ts", anchor: "async function endGroup(" },
	{ file: "src/schedule/script-runner.ts", anchor: "async function groupGone(" },
	{ file: "src/schedule/script-runner.ts", anchor: "function groupExists(" },
	{ file: "src/schedule/script-runner.ts", anchor: "async function readCapped(" },
	{ file: "src/schedule/script-runner.ts", anchor: "function screenOutput(" },
	{ file: "src/schedule/script-runner.ts", anchor: "function screenStderr(" },
	{ file: "src/schedule/script-runner.ts", anchor: "function scriptEnv(" },
	{ file: "src/schedule/script-runner.ts", anchor: "function signalGroup(" },
	// store.ts: open/settled rule, schedule limit, revision conflict, delete and purge, claim and insert, finish CAS, timer cursor.
	{ file: "src/store.ts", anchor: "function occurrenceOpen(" },
	{ file: "src/store.ts", anchor: "if (count >= SCHEDULE_LIMIT)", lines: 1 },
	{ file: "src/store.ts", anchor: "if (run.revision !== expectedRevision)", lines: 1 },
	{ file: "src/store.ts", anchor: "deleteScheduledRun(id: string): boolean {" },
	{ file: "src/store.ts", anchor: "private deleteSettledOccurrences(" },
	{ file: "src/store.ts", anchor: "private insertOccurrence(" },
	{ file: "src/store.ts", anchor: "claimScheduledOccurrence(claim: OccurrenceClaim)" },
	{ file: "src/store.ts", anchor: 'if (this.scheduledOccurrence(key)?.state !== "running") return null;', lines: 1 },
	{ file: "src/store.ts", anchor: "lastRecordedDue(scheduleId: string)" },
];

const SEOUL = "Asia/Seoul";
const NEW_YORK = "America/New_York";
const DAY = 24 * 60 * 60 * 1000;
const at = (iso: string) => Date.parse(iso);

export const TIME_GUARDS: readonly Guard<Modules>[] = [
	{ name: "first-local-instant-plain-gap-and-repeated-times", run({ time }) {
		// Given a zone without clock changes, a skipped time and a repeated time; then each start is the earliest matching instant.
		strictEqual(time.firstLocalInstant("2026-12-07", "09:00", SEOUL), at("2026-12-07T00:00:00Z"));
		strictEqual(time.firstLocalInstant("2026-03-08", "02:30", NEW_YORK), at("2026-03-08T07:00:00Z"));
		strictEqual(time.firstLocalInstant("2026-03-29", "02:30", "Europe/Berlin"), at("2026-03-29T01:00:00Z"));
		strictEqual(time.firstLocalInstant("2026-11-01", "01:30", NEW_YORK), at("2026-11-01T05:30:00Z"));
	} },
	{ name: "occurrences-window-is-from-inclusive-to-exclusive-and-weekly-filters", run({ time }) {
		const daily = { kind: "daily", time: "09:00" } as const;
		const nine = at("2026-12-07T00:00:00Z"); // 09:00 on Monday 2026-12-07 in Seoul
		deepStrictEqual(time.occurrences(daily, nine, nine + 3 * DAY, SEOUL), [nine, nine + DAY, nine + 2 * DAY]);
		deepStrictEqual(time.occurrences(daily, nine + 1, nine + DAY, SEOUL), []);
		deepStrictEqual(time.occurrences(daily, nine - DAY + 1, nine, SEOUL), []);
		deepStrictEqual(time.occurrences(daily, nine - DAY + 1, nine + 1, SEOUL), [nine]);
		const once = { kind: "once", date: "2026-12-08", time: "18:30" } as const;
		const due = at("2026-12-08T09:30:00Z");
		deepStrictEqual(time.occurrences(once, due, due + 1, SEOUL), [due]);
		deepStrictEqual(time.occurrences(once, due - DAY, due, SEOUL), []);
		deepStrictEqual(time.occurrences(once, due + 1, due + DAY, SEOUL), []);
		deepStrictEqual(time.occurrences({ kind: "weekly", days: [1, 3], time: "09:00" }, nine - 1, nine + 7 * DAY - 1, SEOUL), [nine, nine + 2 * DAY]);
		// An unknown rule kind is a programming error, not an empty list.
		let thrown = false;
		try {
			time.occurrences({ kind: "hourly", time: "09:00" } as unknown as typeof daily, nine, nine + DAY, SEOUL);
		} catch {
			thrown = true;
		}
		strictEqual(thrown, true);
	} },
	{ name: "validate-rule-refuses-bad-shapes-and-past-once-and-keeps-only-rule-fields", run({ time }) {
		const now = at("2026-12-07T01:00:00Z"); // 10:00 in Seoul
		const invalid = { ok: false, code: "invalid_rule" };
		const bad: unknown[] = [null, "daily 09:00", 7, {}, { kind: "daily" }, { kind: "daily", time: "24:00" }, { kind: "daily", time: 900 },
			{ kind: "weekly", days: [], time: "09:00" }, { kind: "weekly", days: [7], time: "09:00" }, { kind: "weekly", days: [-1], time: "09:00" },
			{ kind: "weekly", days: [1, 1], time: "09:00" }, { kind: "weekly", days: [1.5], time: "09:00" }, { kind: "weekly", days: "1,3", time: "09:00" },
			{ kind: "once", date: "2026-02-30", time: "09:00" }, { kind: "once", date: "2026-2-3", time: "09:00" }, { kind: "once", date: 20261208, time: "09:00" },
			{ kind: "hourly", time: "09:00" }];
		for (const input of bad) deepStrictEqual(time.validateRule(input, now, SEOUL), invalid, JSON.stringify(input));
		deepStrictEqual(time.validateRule({ kind: "once", date: "2026-12-07", time: "10:00" }, now, SEOUL), { ok: false, code: "once_in_past" });
		deepStrictEqual(time.validateRule({ kind: "once", date: "2026-12-06", time: "23:00" }, now, SEOUL), { ok: false, code: "once_in_past" });
		deepStrictEqual(time.validateRule({ kind: "once", date: "2026-12-07", time: "10:01" }, now, SEOUL), { ok: true, rule: { kind: "once", date: "2026-12-07", time: "10:01" } });
		deepStrictEqual(time.validateRule({ kind: "daily", time: "00:00", extra: 1 }, now, SEOUL), { ok: true, rule: { kind: "daily", time: "00:00" } });
		deepStrictEqual(time.validateRule({ kind: "weekly", days: [6, 0, 3], time: "23:59" }, now, SEOUL), { ok: true, rule: { kind: "weekly", days: [0, 3, 6], time: "23:59" } });
	} },
];

const SCHEDULE = { id: "sched-guard", name: "Guard", dueAt: "2026-12-17T00:00:00.000Z", lastStartedAt: "" };
type Script = Modules["script"];
type Deps = NonNullable<Parameters<Script["runScheduleContent"]>[1]>;
type Content = Awaited<ReturnType<Script["runScheduleContent"]>>;

/** Runs `content` as a script in a fresh cwd that holds a named pipe "fifo" (a script reading it blocks until killed). */
async function inScriptDir(run: (cwd: string, script: (content: string, timeoutS?: number, deps?: Deps) => Promise<Content>) => Promise<void>, m: Modules): Promise<void> {
	const cwd = mkdtempSync(join(tmpdir(), "zgw-sched-guard-"));
	try {
		strictEqual(Bun.spawnSync(["mkfifo", join(cwd, "fifo")]).exitCode, 0);
		await run(cwd, (content, timeoutS = 30, deps = {}) =>
			m.script.runScheduleContent({ contentKind: "script", content, cwd, timeoutS, schedule: SCHEDULE }, deps));
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

function eperm(): Error {
	return Object.assign(new Error("operation not permitted"), { code: "EPERM" });
}

/** A token-shaped value made at run time, so no secret-looking literal is in the file. */
const fakeToken = (seed: string) => ["gh", "p_", seed.repeat(12)].join("");

export const SCRIPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "output-is-trimmed-blank-is-empty-and-the-cap-is-exact", async run(m) {
		const text = (content: string) => m.script.runScheduleContent({ contentKind: "text", content, cwd: "/", timeoutS: 1, schedule: SCHEDULE });
		deepStrictEqual(await text("  hello \n"), { kind: "output", text: "hello" });
		deepStrictEqual(await text(" \n\t "), { kind: "empty" });
		await inScriptDir(async (_cwd, script) => {
			const cap = { limits: { outputBytes: 8 } };
			deepStrictEqual(await script("printf ' \\n '\n"), { kind: "empty" });
			deepStrictEqual(await script("printf 12345678\n", 30, cap), { kind: "output", text: "12345678" });
			deepStrictEqual(await script("printf 123456789\n", 30, cap), { kind: "failed", reason: "output_too_large" });
		}, m);
	} },
	{ name: "exit-code-and-secrets-decide-the-result", async run(m) {
		await inScriptDir(async (_cwd, script) => {
			deepStrictEqual(await script("printf ok\n"), { kind: "output", text: "ok" });
			deepStrictEqual(await script("printf out\nprintf oops >&2\nexit 3\n"), { kind: "failed", reason: "script_exit:3", stderrHead: "oops" });
			const hidden = fakeToken("Rk2");
			const stderr = await script(`printf 'auth ${hidden}' >&2\nexit 2\n`);
			strictEqual(JSON.stringify(stderr).includes(hidden), false);
			deepStrictEqual(stderr.kind === "failed" ? [stderr.reason, stderr.stderrHead, stderr.stderrFindings?.map((f) => [f.kind, f.count])] : stderr,
				["script_exit:2", null, [["token", 1]]]);
			const leaked = fakeToken("Zq7");
			const stdout = await script(`printf 'token ${leaked}'\n`);
			strictEqual(JSON.stringify(stdout).includes(leaked), false);
			deepStrictEqual(stdout.kind === "failed" ? [stdout.reason, stdout.findings?.map((f) => [f.kind, f.count])] : stdout, ["secret_found", [["token", 1]]]);
		}, m);
	} },
	{ name: "the-script-gets-the-allow-listed-environment-only", async run(m) {
		const probe = "ZGW_SCHEDULE_GUARD_PROBE";
		process.env[probe] = "leak";
		try {
			await inScriptDir(async (_cwd, script) => {
				const result = await script(`printf '%s|%s|%s|%s' "$HOME" "$ZGW_SCHEDULE_ID" "\${${probe}-unset}" "\${TMPDIR##*/}"\n`);
				const [home, id, leaked, temp] = result.kind === "output" ? result.text.split("|") : [];
				deepStrictEqual([home, id, leaked, temp?.startsWith("zgw-sched-")], [process.env.HOME, SCHEDULE.id, "unset", true]);
			}, m);
		} finally {
			delete process.env[probe];
		}
	} },
	{ name: "a-limit-ends-the-whole-group-with-sigkill-after-the-grace", async run(m) {
		await inScriptDir(async (cwd, script) => {
			// Given a grandchild that ignores SIGTERM and left the pipes, when the time limit fires, then it is gone too.
			const content = `(trap '' TERM; exec sleep 1000) >/dev/null 2>&1 </dev/null &\necho $! > "$PWD/gc.pid"\ncat "$PWD/fifo"\n`;
			const result = await script(content, 0.2, { limits: { killGraceMs: 100 } });
			const pid = Number(readFileSync(join(cwd, "gc.pid"), "utf8").trim());
			try {
				deepStrictEqual(result, { kind: "failed", reason: "script_timeout" });
				strictEqual(alive(pid), false);
			} finally {
				if (pid > 0 && alive(pid)) process.kill(pid, "SIGKILL");
			}
		}, m);
	} },
	{ name: "a-group-that-exits-on-sigterm-gets-no-sigkill", async run(m) {
		await inScriptDir(async (_cwd, script) => {
			const signals: (NodeJS.Signals | 0)[] = [];
			const kill = (pid: number, signal: NodeJS.Signals | 0) => {
				signals.push(signal);
				process.kill(pid, signal);
			};
			deepStrictEqual(await script('cat "$PWD/fifo"\n', 0.2, { kill, limits: { killGraceMs: 3_000 } }), { kind: "failed", reason: "script_timeout" });
			deepStrictEqual(signals.filter((signal) => signal !== 0), ["SIGTERM"]);
		}, m);
	} },
	{ name: "eperm-means-present-and-a-signal-error-is-reported-only-for-a-live-group", async run(m) {
		await inScriptDir(async (_cwd, script) => {
			// Given signals that fail with EPERM and a group that stays alive: the result names EPERM without waiting for the pipes.
			let leader: Bun.Subprocess<"ignore", "pipe", "pipe"> | undefined;
			const spawn = ((cmd: string[], options: Parameters<typeof Bun.spawn>[1]) => (leader = Bun.spawn(cmd, options) as Bun.Subprocess<"ignore", "pipe", "pipe">)) as NonNullable<Deps["spawn"]>;
			const refused = (pid: number, signal: NodeJS.Signals | 0) => {
				if (signal !== 0) throw eperm();
				process.kill(pid, signal);
			};
			const limits = { killGraceMs: 100, reapWaitMs: 100 };
			const kept = await script('cat "$PWD/fifo"\n', 0.2, { spawn, kill: refused, limits });
			const running = leader;
			if (!running) throw new Error("the runner did not spawn the script");
			process.kill(-running.pid, "SIGKILL");
			await running.exited;
			deepStrictEqual(kept, { kind: "failed", reason: "script_kill:EPERM" });
			// Given real signals but a presence probe that answers EPERM: the group counts as present, so it is reported alive.
			const probeRefused = (pid: number, signal: NodeJS.Signals | 0) => {
				if (signal === 0) throw eperm();
				process.kill(pid, signal);
			};
			deepStrictEqual(await script('cat "$PWD/fifo"\n', 0.2, { kill: probeRefused, limits }), { kind: "failed", reason: "script_kill:group_alive" });
		}, m);
	} },
];

type StoreModule = Modules["store"];
type StoreInstance = InstanceType<StoreModule["Store"]>;
const T0 = "2026-12-17T00:00:00.000Z";
const DUE = ["2026-12-17T00:00:00.000Z", "2026-12-18T00:00:00.000Z", "2026-12-19T00:00:00.000Z", "2026-12-20T00:00:00.000Z", "2026-12-21T00:00:00.000Z"] as const;
const INPUT = {
	name: "Guard run", rule: { kind: "daily", time: "09:00" }, contentKind: "script", content: "echo hi\n", cwd: "/work/repo",
	scriptTimeoutS: 60, workLimitMin: 120, enabled: true, createdBy: "web",
} as const;
const WORK = { title: "Scheduled: Guard run", goal: "Run it", cwd: "/work/repo", instructions: "do it", sessionDir: "/sessions" };

async function withStore(m: Modules, run: (store: StoreInstance) => void): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-sched-guard-store-"));
	const store = new m.store.Store(dir);
	try {
		run(store);
	} finally {
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

function errorCode(run: () => unknown): string {
	try {
		run();
		return "no_error";
	} catch (error) {
		const code = (error as { code?: unknown }).code;
		return typeof code === "string" ? code : `other:${(error as Error).message}`;
	}
}

const claim = (store: StoreInstance, scheduleId: string, dueAt: string, source: "timer" | "manual" = "timer") =>
	store.claimScheduledOccurrence({ scheduleId, dueAt, source, slot: "a", now: dueAt });

function completeWork(store: StoreInstance, workId: string): void {
	store.recordWorkUpdate(workId, { sourceKey: `report:${workId}`, kind: "completed", commandSeq: 1, summary: "Done", details: {} }, "entry:done");
}

export const STORE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-fifty-first-schedule-and-a-stale-revision-are-refused", async run(m) {
		await withStore(m, (store) => {
			for (let i = 0; i < 50; i++) store.createScheduledRun({ ...INPUT, name: `run ${i}` }, T0);
			strictEqual(errorCode(() => store.createScheduledRun(INPUT, T0)), "schedule_limit");
			strictEqual(store.listScheduledRuns().length, 50);
			const run = store.listScheduledRuns()[0]!;
			strictEqual(store.updateScheduledRun(run.id, 1, { name: "Renamed" }, T0).revision, 2);
			strictEqual(errorCode(() => store.updateScheduledRun(run.id, 1, { name: "Stale" }, T0)), "revision_conflict");
			strictEqual(store.getScheduledRun(run.id)?.name, "Renamed");
		});
	} },
	{ name: "claim-records-overlaps-with-the-blocking-reason-and-first-skip-per-work", async run(m) {
		await withStore(m, (store) => {
			const run = store.createScheduledRun(INPUT, T0);
			const first = claim(store, run.id, DUE[0]);
			strictEqual(first.kind, "claimed");
			deepStrictEqual(first.occurrence, store.recentScheduledOccurrences(run.id, 1)[0]);
			const again = claim(store, run.id, DUE[0]);
			deepStrictEqual([again.kind, again.occurrence.state], ["exists", "running"]);
			// A running script blocks the next occurrence; no work yet, so it is no "first skip for a work".
			const byScript = claim(store, run.id, DUE[1]);
			deepStrictEqual(byScript.kind === "overlap" ? [byScript.blockingWorkId, byScript.firstForWork, byScript.occurrence.state, byScript.occurrence.reason] : byScript,
				[null, false, "skipped_overlap", `blocked_by_script:${DUE[0]}`]);
			const workId = store.finishScheduledOccurrence({ scheduleId: run.id, dueAt: DUE[0] }, { kind: "started", work: WORK }, DUE[0])?.workId ?? "";
			const byWork = claim(store, run.id, DUE[2]);
			deepStrictEqual(byWork.kind === "overlap" ? [byWork.blockingWorkId, byWork.firstForWork, byWork.occurrence.reason] : byWork, [workId, true, `blocked_by:${workId}`]);
			const later = claim(store, run.id, DUE[3]);
			deepStrictEqual(later.kind === "overlap" ? [later.blockingWorkId, later.firstForWork] : later, [workId, false]);
			completeWork(store, workId);
			strictEqual(claim(store, run.id, DUE[4]).kind, "claimed");
			// A settled occurrence blocks nothing; an unknown schedule is refused.
			const other = store.createScheduledRun({ ...INPUT, name: "Other" }, T0);
			strictEqual(store.recordScheduledOccurrence({ scheduleId: other.id, dueAt: DUE[0], source: "timer", state: "missed", reason: null, now: DUE[0] }), true);
			strictEqual(claim(store, other.id, DUE[1]).kind, "claimed");
			strictEqual(errorCode(() => claim(store, "missing", DUE[0])), "schedule_not_found");
		});
	} },
	{ name: "finish-changes-only-a-running-occurrence", async run(m) {
		await withStore(m, (store) => {
			const run = store.createScheduledRun(INPUT, T0);
			const key = { scheduleId: run.id, dueAt: DUE[0] };
			strictEqual(store.finishScheduledOccurrence(key, { kind: "skipped_empty" }, DUE[0]), null);
			claim(store, run.id, DUE[0]);
			strictEqual(store.finishScheduledOccurrence(key, { kind: "skipped_empty" }, DUE[1])?.state, "skipped_empty");
			strictEqual(store.finishScheduledOccurrence(key, { kind: "started", work: WORK }, DUE[2]), null);
			strictEqual(store.finishScheduledOccurrence(key, { kind: "failed", reason: "late" }, DUE[2]), null);
			deepStrictEqual(store.recentScheduledOccurrences(run.id, 5).map((o) => [o.state, o.reason, o.finishedAt, o.workId]), [["skipped_empty", null, DUE[1], null]]);
			deepStrictEqual(store.listWorks("main"), []);
		});
	} },
	{ name: "a-recorded-occurrence-keeps-its-detail-and-is-written-once", async run(m) {
		await withStore(m, (store) => {
			const run = store.createScheduledRun(INPUT, T0);
			const detail = { findings: [{ kind: "token", count: 1 }] };
			strictEqual(store.recordScheduledOccurrence({ scheduleId: run.id, dueAt: DUE[0], source: "timer", state: "failed", reason: "secret_found", detail, now: DUE[0] }), true);
			strictEqual(store.recordScheduledOccurrence({ scheduleId: run.id, dueAt: DUE[0], source: "timer", state: "missed", reason: null, now: DUE[1] }), false);
			strictEqual(store.recordScheduledOccurrence({ scheduleId: run.id, dueAt: DUE[1], source: "timer", state: "missed", reason: null, now: DUE[1] }), true);
			deepStrictEqual(store.recentScheduledOccurrences(run.id, 5).map((o) => [o.dueAt, o.state, o.detail]), [[DUE[1], "missed", null], [DUE[0], "failed", detail]]);
		});
	} },
	{ name: "delete-and-purge-remove-settled-occurrences-and-keep-open-ones", async run(m) {
		await withStore(m, (store) => {
			const run = store.createScheduledRun(INPUT, T0);
			const scripted = store.createScheduledRun({ ...INPUT, name: "Scripted" }, T0);
			claim(store, run.id, DUE[0]);
			const workId = store.finishScheduledOccurrence({ scheduleId: run.id, dueAt: DUE[0] }, { kind: "started", work: WORK }, DUE[0])?.workId ?? "";
			store.recordScheduledOccurrence({ scheduleId: run.id, dueAt: "2026-12-16T00:00:00.000Z", source: "timer", state: "missed", reason: null, now: DUE[0] });
			claim(store, scripted.id, DUE[0]);
			strictEqual(store.deleteScheduledRun("missing"), false);
			strictEqual(store.deleteScheduledRun(run.id), true);
			strictEqual(store.deleteScheduledRun(run.id), false);
			strictEqual(store.deleteScheduledRun(scripted.id), true);
			deepStrictEqual(store.recentScheduledOccurrences(run.id, 10).map((o) => o.state), ["started"]);
			deepStrictEqual(store.recentScheduledOccurrences(scripted.id, 10).map((o) => o.state), ["running"]);
			strictEqual(store.purgeOrphanOccurrences(), 0);
			completeWork(store, workId);
			strictEqual(store.purgeOrphanOccurrences(), 1);
			deepStrictEqual(store.recentScheduledOccurrences(run.id, 10), []);
			deepStrictEqual(store.recentScheduledOccurrences(scripted.id, 10).map((o) => o.state), ["running"]);
		});
	} },
	{ name: "the-look-back-cursor-reads-timer-rows-only", async run(m) {
		await withStore(m, (store) => {
			const run = store.createScheduledRun(INPUT, T0);
			strictEqual(store.lastRecordedDue(run.id), null);
			strictEqual(claim(store, run.id, DUE[2], "manual").kind, "claimed");
			strictEqual(store.lastRecordedDue(run.id), null);
			store.recordScheduledOccurrence({ scheduleId: run.id, dueAt: DUE[0], source: "timer", state: "missed", reason: null, now: DUE[0] });
			strictEqual(store.lastRecordedDue(run.id), DUE[0]);
		});
	} },
];

/** The guard set each mutated file runs (export names in this module). */
export const GUARD_SETS: Readonly<Record<string, string>> = {
	"src/schedule/run-time.ts": "TIME_GUARDS",
	"src/schedule/script-runner.ts": "SCRIPT_GUARDS",
	"src/store.ts": "STORE_GUARDS",
};
