// allow: SIZE_OK - one guard table per scheduled-run source file; the mutation suite imports this single module.
import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { unsupportedFeature } from "../../src/runtime/platform.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsUnsupported from "./windows-unsupported.guards.ts";

/**
 * Improvement 477 todo 12: mutation guards for scheduled runs. test/mutation/scheduled-runs.test.ts mutates the regions
 * below and runs only the guard sets of the mutated file (GUARD_SETS), so a mutant pays for its own module's guards.
 * Part a: run-time.ts, script-runner.ts and the scheduled-run Store functions. Part b: the loop (runs.ts), the settings
 * API (api.ts) and main's proposals (proposals.ts with their Store, WorkRouter and DecisionService parts).
 */
interface Modules {
	readonly time: typeof import("../../src/schedule/run-time.ts");
	readonly script: typeof import("../../src/schedule/script-runner.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly runs: typeof import("../../src/schedule/runs.ts");
	readonly api: typeof import("../../src/schedule/api.ts");
	readonly proposals: typeof import("../../src/schedule/proposals.ts");
	readonly types: typeof import("../../src/schedule/run-types.ts");
	readonly text: typeof import("../../src/server-text.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly work: typeof import("../../src/work.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
}

export async function load(src: string): Promise<Modules> {
	return {
		time: await import(join(src, "schedule/run-time.ts")),
		script: await import(join(src, "schedule/script-runner.ts")),
		store: await import(join(src, "store.ts")),
		runs: await import(join(src, "schedule/runs.ts")),
		api: await import(join(src, "schedule/api.ts")),
		proposals: await import(join(src, "schedule/proposals.ts")),
		types: await import(join(src, "schedule/run-types.ts")),
		text: await import(join(src, "server-text.ts")),
		decisions: await import(join(src, "decisions.ts")),
		work: await import(join(src, "work.ts")),
		tools: await import(join(src, "agent/tool-permissions.ts")),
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
	// 12 lines: the limit result through `return screenOutput(stdout);` (ce52e304 turned the first line into a block).
	{ file: "src/schedule/script-runner.ts", anchor: 'if (typeof first === "string")', lines: 12 },
	{ file: "src/schedule/script-runner.ts", anchor: "async function endGroup(" },
	{ file: "src/schedule/script-runner.ts", anchor: "async function groupGone(" },
	{ file: "src/schedule/script-runner.ts", anchor: "function groupExists(" },
	{ file: "src/schedule/script-runner.ts", anchor: "async function readCapped(" },
	{ file: "src/schedule/script-runner.ts", anchor: "function screenOutput(" },
	{ file: "src/schedule/script-runner.ts", anchor: "function screenStderr(" },
	{ file: "src/schedule/script-runner.ts", anchor: "function scriptEnv(" },
	{ file: "src/schedule/script-runner.ts", anchor: "function signalGroup(" },
	// Gateway shutdown: every run is tracked until its folder is gone, a spawn while stopping is refused, the wait is bounded.
	{ file: "src/schedule/script-runner.ts", anchor: 'case "script": {', lines: 7 },
	{ file: "src/schedule/script-runner.ts", anchor: "export async function stopAllScheduleScripts(" },
	{ file: "src/schedule/script-runner.ts", anchor: 'const cmd = input.content.startsWith("#!")', lines: 2 },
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
	// runs.ts: late boundary, missed and cwd_missing, claims per tick, script slots, overlap, once turn-off, settle, admission
	// retry and timeout, stale running rows, the work time limit and the notice keys.
	{ file: "src/schedule/runs.ts", anchor: "function failureDetail(" },
	{ file: "src/schedule/runs.ts", anchor: "function directory(" },
	{ file: "src/schedule/runs.ts", anchor: "tick(now: number): Promise<void> {" },
	{ file: "src/schedule/runs.ts", anchor: "reserveScriptSlot(kind: ScheduledRun" },
	{ file: "src/schedule/runs.ts", anchor: "private async step(" },
	{ file: "src/schedule/runs.ts", anchor: "private notice(" },
	{ file: "src/schedule/runs.ts", anchor: "private reapStale(" },
	{ file: "src/schedule/runs.ts", anchor: "private dueTimes(" },
	{ file: "src/schedule/runs.ts", anchor: "private async startDue(" },
	{ file: "src/schedule/runs.ts", anchor: "private recordMissed(" },
	{ file: "src/schedule/runs.ts", anchor: "private recordFailed(" },
	{ file: "src/schedule/runs.ts", anchor: "private turnOff(" },
	{ file: "src/schedule/runs.ts", anchor: "private async claimWithSlot(" },
	{ file: "src/schedule/runs.ts", anchor: "private async claim(" },
	{ file: "src/schedule/runs.ts", anchor: "private launch(" },
	{ file: "src/schedule/runs.ts", anchor: "private async settle(" },
	{ file: "src/schedule/runs.ts", anchor: "private endStart(" },
	{ file: "src/schedule/runs.ts", anchor: "private async tryStart(" },
	{ file: "src/schedule/runs.ts", anchor: "private enforceWorkLimits(" },
	// api.ts: trusted and owner checks, routes, input limits and codes, store errors, run now and the test run.
	{ file: "src/schedule/api.ts", anchor: "function limit(" },
	{ file: "src/schedule/api.ts", anchor: "function contentError(" },
	{ file: "src/schedule/api.ts", anchor: "export function validateScheduleInput(" },
	{ file: "src/schedule/api.ts", anchor: "async handle(req: Request" },
	{ file: "src/schedule/api.ts", anchor: "private route(path: string)" },
	{ file: "src/schedule/api.ts", anchor: "private nextAt(" },
	{ file: "src/schedule/api.ts", anchor: "private list(): Response {" },
	{ file: "src/schedule/api.ts", anchor: "private async body(" },
	{ file: "src/schedule/api.ts", anchor: "private refused(" },
	{ file: "src/schedule/api.ts", anchor: "private async create(" },
	{ file: "src/schedule/api.ts", anchor: "private async update(" },
	{ file: "src/schedule/api.ts", anchor: "private remove(" },
	{ file: "src/schedule/api.ts", anchor: "private async runNow(" },
	{ file: "src/schedule/api.ts", anchor: "private async test(" },
	// proposals.ts and its Store, WorkRouter and DecisionService parts: who may propose, what a proposal holds, digest,
	// apply once with the revision and once-in-past recheck, and the card answer and dismiss.
	{ file: "src/schedule/proposals.ts", anchor: "function record(" },
	{ file: "src/schedule/proposals.ts", anchor: "async list(): Promise<unknown> {" },
	{ file: "src/schedule/proposals.ts", anchor: "propose(source: ProposalSource" },
	{ file: "src/schedule/proposals.ts", anchor: "private check(input: unknown)" },
	{ file: "src/schedule/proposals.ts", anchor: "private parse(payload" },
	{ file: "src/store.ts", anchor: "createScheduledRunProposal(input" },
	{ file: "src/store.ts", anchor: "isScheduledRunProposal(decisionId: string): boolean {" },
	{ file: "src/store.ts", anchor: "listedScheduledRunProposals(): StoredProposal[] {" },
	{ file: "src/store.ts", anchor: "answerScheduledRunProposal(id: string" },
	{ file: "src/store.ts", anchor: "private applyScheduledRunProposal(" },
	{ file: "src/store.ts", anchor: "UPDATE scheduled_run_proposals SET state = 'rejected', reason = 'dismissed'", lines: 1 },
	{ file: "src/work.ts", anchor: 'if (owner.role !== "main") throw new RoutingError("role_forbidden", 403);', lines: 2 },
	{ file: "src/work.ts", anchor: 'if (request.operation === "schedule_list" || request.operation === "schedule_propose") {' },
	{ file: "src/work.ts", anchor: "if (error instanceof ScheduleProposalError) return", lines: 1 },
	{ file: "src/decisions.ts", anchor: "private answerScheduleProposal(" },
	{ file: "src/decisions.ts", anchor: "if (original && this.store.isScheduledRunProposal(id)) return", lines: 1 },
	{ file: "src/decisions.ts", anchor: 'if (route[2] === "/answer" && req.method === "POST" && this.store.isScheduledRunProposal(id)) {' },
	{ file: "src/decisions.ts", anchor: "this.store.toolPermissions.isToolPurpose(decision.id) || this.store.isScheduledRunProposal(decision.id)) {", lines: 3 },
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
	{ name: "shutdown-ends-every-group-and-removes-its-folder-before-it-returns", async run(m) {
		await inScriptDir(async (cwd, script) => {
			const running = script("trap '' TERM\necho $$ > \"$PWD/pgid\"\necho \"$TMPDIR\" > \"$PWD/dir\"\ncat \"$PWD/fifo\"\n", 30, { limits: { killGraceMs: 100 } });
			// The write end opens once the script opened the read end: it runs and wrote both files.
			const writer = await open(join(cwd, "fifo"), "w");
			try {
				await m.script.stopAllScheduleScripts();
				const pgid = Number(readFileSync(join(cwd, "pgid"), "utf8").trim());
				const dir = readFileSync(join(cwd, "dir"), "utf8").trim();
				deepStrictEqual([pgid > 0, existsSync(dir), alive(-pgid), await running], [true, false, false, { kind: "failed", reason: "script_stopped" }]);
				// Once shutdown began, a new run is refused before it touches the disk: it settles within microtasks.
				let settled = false;
				const late = script("echo late\n");
				void late.then(() => { settled = true; });
				for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
				deepStrictEqual([settled, await late], [true, { kind: "failed", reason: "script_stopped" }]);
			} finally {
				m.script.resetScheduleScriptStopForTests();
				await writer.close();
			}
		}, m);
	} },
	{ name: "shutdown-refuses-a-new-spawn-and-reports-a-run-it-cannot-wait-for", async run(m) {
		await inScriptDir(async (_cwd, script) => {
			let spawned = 0;
			const refused = script("echo hi\n", 30, { spawn: (cmd, options) => { spawned += 1; return Bun.spawn(cmd, options); } });
			await m.script.stopAllScheduleScripts();
			deepStrictEqual([await refused, spawned], [{ kind: "failed", reason: "script_stopped" }, 0]);
			m.script.resetScheduleScriptStopForTests();
			const ends = Promise.withResolvers<void>();
			const started = Promise.withResolvers<void>();
			const stream = () => new ReadableStream<Uint8Array>({ start(controller) { void ends.promise.then(() => controller.close()); } });
			const hung = script("unused\n", 30, {
				spawn: () => { started.resolve(); return { pid: 434343, stdout: stream(), stderr: stream(), exited: ends.promise.then(() => 0), exitCode: 0, signalCode: null }; },
				kill: () => { throw Object.assign(new Error("no such process"), { code: "ESRCH" }); },
			});
			await started.promise;
			const lines: string[] = [];
			const original = console.error;
			console.error = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
			try {
				await m.script.stopAllScheduleScripts(30);
			} finally {
				console.error = original;
				ends.resolve();
				m.script.resetScheduleScriptStopForTests();
			}
			deepStrictEqual([lines.length, lines[0]?.startsWith("scheduled runs: "), await hung], [1, true, { kind: "failed", reason: "script_stopped" }]);
		}, m);
	} },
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
	...borrowed(windowsUnsupported, ({ script }: Modules) => ({ scriptRunner: script }),
		"windows-saved-script-schedule-fails-with-the-sentence"),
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

// Part b: the scheduled-run loop (runs.ts) with a real Store, a fake content runner the guard resolves, and recording ports.

type RunInput = Parameters<StoreInstance["createScheduledRun"]>[0];
type ContentIn = Parameters<Script["runScheduleContent"]>[0];
type LoopInstance = InstanceType<Modules["runs"]["ScheduledRunLoop"]>;
type Gate = "open" | "refuse" | "skip" | ((operation: () => Promise<Response>) => Promise<Response>);
const seoulAt = (local: string) => Date.parse(`${local}+09:00`);
const seoulIso = (local: string) => new Date(seoulAt(local)).toISOString();
const START = seoulAt("2026-12-17T08:00:00");
const OUTPUT: Content = { kind: "output", text: "Check the mail and report" };

class LoopRig {
	readonly dir = mkdtempSync(join(tmpdir(), "zgw-sched-guard-loop-"));
	readonly cwd = mkdtempSync(join(tmpdir(), "zgw-sched-guard-loop-cwd-"));
	readonly store: StoreInstance;
	readonly loop: LoopInstance;
	readonly runs: { readonly input: ContentIn; readonly resolve: (result: Content) => void; readonly reject: (error: Error) => void }[] = [];
	readonly notices: { readonly title: string; readonly note: string; readonly key: string }[] = [];
	readonly published: unknown[] = [];
	readonly dispatched: string[] = [];
	readonly admits: number[] = [];
	gate: Gate = "open";
	now = 0;

	constructor(m: Modules) {
		this.store = new m.store.Store(this.dir);
		this.loop = new m.runs.ScheduledRunLoop({
			store: this.store, timeZone: SEOUL, sessionDir: "/sessions", slot: "a", clock: () => this.now,
			runContent: (input) => new Promise<Content>((resolve, reject) => { this.runs.push({ input, resolve, reject }); }),
			admit: async (operation) => {
				this.admits.push(this.now);
				const gate = this.gate;
				if (typeof gate === "function") return gate(operation);
				if (gate === "refuse") return Response.json({ error: "maintenance_held" }, { status: 503 });
				if (gate === "skip") return Response.json({ held: true });
				return operation();
			},
			dispatch: (workId) => { this.dispatched.push(workId); },
			notify: (title, note, _now, key) => { this.notices.push({ title, note, key }); },
			publish: (event) => { this.published.push(event); },
		});
	}

	schedule(fields: Partial<RunInput> = {}, createdAt = seoulIso("2026-12-17T08:00:00")) {
		return this.store.createScheduledRun({ name: "Mail check", rule: { kind: "daily", time: "09:00" }, contentKind: "script", content: "printf hi\n",
			cwd: this.cwd, scriptTimeoutS: 60, workLimitMin: 120, enabled: true, createdBy: "web", ...fields }, createdAt);
	}

	async tick(local: string): Promise<void> {
		this.now = seoulAt(local);
		await this.loop.tick(this.now);
	}

	/** Ends the content run of `scheduleId` at `local` and waits for every background settle (loop.idle). */
	async settle(scheduleId: string, result: Content | Error, local: string): Promise<void> {
		await this.settleAll([[scheduleId, result]], local);
	}

	/** Ends several content runs at once; loop.idle waits for every run, so all that are still open must end together. */
	async settleAll(results: readonly (readonly [string, Content | Error])[], local: string): Promise<void> {
		this.now = seoulAt(local);
		for (const [scheduleId, result] of results) {
			const run = this.runs.find((pending) => pending.input.schedule.id === scheduleId);
			if (!run) throw new Error(`no content run for ${scheduleId}`);
			if (result instanceof Error) run.reject(result);
			else run.resolve(result);
		}
		await this.loop.idle();
	}

	occurrences(scheduleId: string) {
		return this.store.recentScheduledOccurrences(scheduleId, 50);
	}

	state(scheduleId: string): (string | null)[][] {
		return this.occurrences(scheduleId).map((occurrence) => [occurrence.state, occurrence.reason]);
	}

	keys(kind: string): string[] {
		return this.notices.filter((notice) => notice.key.endsWith(`:${kind}`)).map((notice) => notice.key);
	}

	close(): void {
		this.store.close();
		rmSync(this.dir, { recursive: true, force: true });
		rmSync(this.cwd, { recursive: true, force: true });
	}
}

async function withLoops(m: Modules, run: (rig: () => LoopRig) => Promise<void>): Promise<void> {
	const rigs: LoopRig[] = [];
	try {
		await run(() => {
			const rig = new LoopRig(m);
			rigs.push(rig);
			return rig;
		});
	} finally {
		for (const rig of rigs) rig.close();
	}
}

/** Collects console.error lines while `run` runs (the loop logs a failed start or a broken runner and goes on). */
async function quietErrors(run: (lines: string[]) => Promise<void>): Promise<void> {
	const lines: string[] = [];
	const original = console.error;
	console.error = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
	try {
		await run(lines);
	} finally {
		console.error = original;
	}
}

export const LOOP_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-script-stopped-by-shutdown-records-nothing-and-the-stale-rule-ends-it", async run(m) {
		await withLoops(m, async (rig) => {
			const h = rig();
			const run = h.schedule();
			await h.tick("2026-12-17T09:00:30");
			await h.settle(run.id, { kind: "failed", reason: "script_stopped" }, "2026-12-17T09:00:31");
			deepStrictEqual([h.state(run.id), h.notices.length], [[["running", null]], 0]);
			await h.tick("2026-12-17T09:12:00");
			deepStrictEqual([h.state(run.id), h.keys("interrupted").length, h.runs.length], [[["failed", "interrupted"]], 1, 1]);
		});
	} },
	{ name: "script-slots-are-four-text-takes-none-and-a-release-frees-once", async run(m) {
		await withLoops(m, async (rig) => {
			const h = rig();
			const { loop } = h;
			const texts = [0, 1, 2, 3, 4].map(() => loop.reserveScriptSlot("text"));
			deepStrictEqual([texts.every((release) => typeof release === "function"), loop.scriptsRunning], [true, 0]);
			const slots = [0, 1, 2, 3].map(() => loop.reserveScriptSlot("script"));
			deepStrictEqual([slots.every((release) => typeof release === "function"), loop.scriptsRunning, loop.reserveScriptSlot("script")], [true, 4, null]);
			// With every slot taken, neither the timer nor run now starts a script; text still runs.
			const script = h.schedule();
			const text = h.schedule({ name: "Text", contentKind: "text", content: "do it" });
			await h.tick("2026-12-17T09:00:30");
			deepStrictEqual([h.occurrences(script.id), h.state(text.id), await loop.runNow(script, h.now), h.runs.map((run) => run.input.contentKind)],
				[[], [["running", null]], "scripts_busy", ["text"]]);
			slots[0]?.();
			slots[0]?.();
			strictEqual(loop.scriptsRunning, 3);
			strictEqual(typeof loop.reserveScriptSlot("script"), "function");
			for (const release of texts) release?.();
			strictEqual(loop.scriptsRunning, 4);
		});
	} },
	{ name: "overlapping-ticks-share-the-one-in-flight-tick", async run(m) {
		await withLoops(m, async (rig) => {
			const h = rig();
			h.schedule({ contentKind: "text", content: "do it" });
			h.now = seoulAt("2026-12-17T09:00:30");
			const first = h.loop.tick(h.now);
			const second = h.loop.tick(h.now);
			deepStrictEqual([first instanceof Promise, second === first], [true, true]);
			await first;
			deepStrictEqual([h.runs.length, h.admits.length], [1, 1]);
			const third = h.loop.tick(h.now);
			strictEqual(third === first, false);
			await third;
			strictEqual(h.runs.length, 1);
		});
	} },
	{ name: "a-refused-or-unrun-admission-claims-nothing-keeps-no-slot-and-ends-the-tick", async run(m) {
		await withLoops(m, async (rig) => {
			const h = rig();
			const a = h.schedule({ name: "A" });
			const b = h.schedule({ name: "B" });
			h.gate = "refuse";
			await h.tick("2026-12-17T09:00:30");
			deepStrictEqual([h.admits.length, h.runs.length, h.occurrences(a.id), h.occurrences(b.id), h.loop.scriptsRunning], [1, 0, [], [], 0]);
			const refused = await h.loop.runNow(a, h.now);
			deepStrictEqual(refused instanceof Response ? [refused.status, await refused.json()] : refused, [503, { error: "maintenance_held" }]);
			strictEqual(h.loop.scriptsRunning, 0);
			// An admission that answers without running the claim is no claim either.
			h.gate = "skip";
			const skipped = await h.loop.runNow(a, h.now);
			deepStrictEqual(skipped instanceof Response ? [skipped.status, await skipped.json()] : skipped, [200, { held: true }]);
			deepStrictEqual([h.occurrences(a.id), h.runs.length, h.loop.scriptsRunning, h.published], [[], 0, 0, []]);
		});
	} },
	{ name: "thirty-minutes-late-still-runs-later-is-missed-once-and-only-a-once-schedule-turns-off", async run(m) {
		await withLoops(m, async (rig) => {
			const edge = rig();
			const onTime = edge.schedule();
			const off = edge.schedule({ name: "Off", enabled: false });
			await edge.tick("2026-12-17T09:30:00");
			deepStrictEqual([edge.state(onTime.id), edge.occurrences(off.id), edge.runs.length, edge.notices], [[["running", null]], [], 1, []]);
			const late = rig();
			const daily = late.schedule();
			await late.tick("2026-12-17T09:30:01");
			const due = seoulIso("2026-12-17T09:00:00");
			deepStrictEqual([late.state(daily.id), late.keys("missed"), late.published.length, late.runs.length],
				[[["missed", null]], [`scheduled-run:${daily.id}@${due}:missed`], 1, 0]);
			await late.tick("2026-12-17T09:31:00");
			deepStrictEqual([late.notices.length, late.published.length, late.store.getScheduledRun(daily.id)?.enabled], [1, 1, true]);
			const gone = rig();
			const once = gone.schedule({ rule: { kind: "once", date: "2026-12-16", time: "09:00" } }, seoulIso("2026-12-15T12:00:00"));
			await gone.tick("2026-12-17T08:00:00");
			deepStrictEqual([gone.state(once.id), gone.store.getScheduledRun(once.id)?.enabled, gone.published.length, gone.notices.length], [[["missed", null]], false, 2, 1]);
		});
	} },
	{ name: "four-claims-per-tick-and-only-a-timer-claim-turns-a-once-schedule-off", async run(m) {
		await withLoops(m, async (rig) => {
			const many = rig();
			for (const name of ["A", "B", "C", "D", "E"]) many.schedule({ name, contentKind: "text", content: `do ${name}` });
			await many.tick("2026-12-17T09:00:10");
			strictEqual(many.runs.length, 4);
			await many.tick("2026-12-17T09:01:10");
			strictEqual(many.runs.length, 5);
			const h = rig();
			const once = h.schedule({ name: "Once", contentKind: "text", content: "once", rule: { kind: "once", date: "2026-12-17", time: "09:00" } });
			const daily = h.schedule({ name: "Daily", contentKind: "text", content: "daily" });
			const manual = h.schedule({ name: "Manual", contentKind: "text", content: "manual", rule: { kind: "once", date: "2026-12-18", time: "09:00" } });
			await h.tick("2026-12-17T09:00:30");
			deepStrictEqual([h.store.getScheduledRun(once.id)?.enabled, h.store.getScheduledRun(daily.id)?.enabled, h.runs.length, h.published.length], [false, true, 2, 3]);
			strictEqual(await h.loop.runNow(manual, h.now), "claimed");
			strictEqual(await h.loop.runNow(manual, h.now), "exists");
			deepStrictEqual([h.store.getScheduledRun(manual.id)?.enabled, h.occurrences(manual.id).map((o) => o.source), h.runs.length, h.published.length],
				[true, ["manual"], 3, 4]);
		});
	} },
	{ name: "a-blocking-work-gives-skips-with-one-notice-and-a-hung-script-stays-held", async run(m) {
		await withLoops(m, async (rig) => {
			const h = rig();
			const run = h.schedule({ workLimitMin: 1440 }, seoulIso("2026-12-16T08:00:00"));
			await h.tick("2026-12-16T09:00:30");
			await h.settle(run.id, OUTPUT, "2026-12-16T09:00:31");
			const workId = h.occurrences(run.id)[0]?.workId ?? "";
			const title = h.store.getWork(workId)?.title ?? "missing";
			strictEqual(h.published.length, 2);
			await h.tick("2026-12-17T09:00:30");
			deepStrictEqual([h.state(run.id)[0], h.keys("blocked").length, h.published.length], [["skipped_overlap", `blocked_by:${workId}`], 1, 3]);
			strictEqual(h.notices.find((notice) => notice.key.endsWith(":blocked"))?.note.includes(title), true);
			await h.tick("2026-12-18T09:00:30");
			deepStrictEqual([h.occurrences(run.id).filter((o) => o.state === "skipped_overlap").length, h.keys("blocked").length, h.runs.length], [2, 1, 1]);
			// A script still running a day later blocks the next occurrence quietly and is not reaped under the loop that holds it.
			const hung = rig();
			const script = hung.schedule({}, seoulIso("2026-12-16T08:00:00"));
			await hung.tick("2026-12-16T09:00:30");
			await hung.tick("2026-12-17T09:00:30");
			deepStrictEqual([hung.state(script.id), hung.notices, hung.runs.length, hung.published.length],
				[[["skipped_overlap", `blocked_by_script:${seoulIso("2026-12-16T09:00:00")}`], ["running", null]], [], 1, 2]);
		});
	} },
	{ name: "settle-ends-empty-failed-and-output-once-with-the-failure-detail-and-notices", async run(m) {
		await withLoops(m, async (rig) => {
			const h = rig();
			const empty = h.schedule({ name: "Empty" });
			const timeout = h.schedule({ name: "Timeout" });
			const exit = h.schedule({ name: "Exit" });
			const output = h.schedule({ name: "Output" });
			await h.tick("2026-12-17T09:00:30");
			strictEqual(h.runs.length, 4);
			const exited: Content = { kind: "failed", reason: "script_exit:3", stderrHead: "boom", stderrFindings: [{ kind: "token", label: "Token or API key", count: 2 }] };
			await h.settleAll([[empty.id, { kind: "empty" }], [timeout.id, { kind: "failed", reason: "script_timeout" }], [exit.id, exited], [output.id, OUTPUT]],
				"2026-12-17T09:00:31");
			const started = h.occurrences(output.id)[0];
			deepStrictEqual([started?.state, h.dispatched, h.published.length, h.loop.scriptsRunning], ["started", [started?.workId], 8, 0]);
			deepStrictEqual(h.occurrences(empty.id).map((o) => [o.state, o.detail, o.workId]), [["skipped_empty", null, null]]);
			deepStrictEqual(h.occurrences(timeout.id).map((o) => [o.state, o.reason, o.detail]), [["failed", "script_timeout", null]]);
			deepStrictEqual(h.occurrences(exit.id).map((o) => [o.state, o.reason, o.detail]),
				[["failed", "script_exit:3", { stderrHead: "boom", stderrFindings: [{ kind: "token", count: 2 }] }]]);
			const due = seoulIso("2026-12-17T09:00:00");
			deepStrictEqual(h.notices.map((notice) => notice.key).sort(), [`scheduled-run:${timeout.id}@${due}:failed`, `scheduled-run:${exit.id}@${due}:failed`].sort());
			const note = (name: string, reason: string) => m.text.say(m.text.SCHEDULED_RUN_NOTICE.failed.note, { name, local: "2026-12-17 09:00", reason });
			const noteOf = (scheduleId: string) => h.notices.find((notice) => notice.key.includes(scheduleId))?.note ?? "";
			// Only a failure with secret findings gets the secrets line after the note.
			strictEqual(noteOf(timeout.id), note("Timeout", "script_timeout"));
			const withSecrets = noteOf(exit.id);
			deepStrictEqual([withSecrets.startsWith(note("Exit", "script_exit:3")), withSecrets.length > note("Exit", "script_exit:3").length], [true, true]);
		});
	} },
	{ name: "a-refused-start-keeps-the-output-retries-and-ends-thirty-minutes-after-the-claim", async run(m) {
		await withLoops(m, async (rig) => {
			const h = rig();
			const run = h.schedule();
			await h.tick("2026-12-17T09:00:30");
			h.gate = "refuse";
			await h.settle(run.id, OUTPUT, "2026-12-17T09:00:31");
			await h.tick("2026-12-17T09:01:30");
			deepStrictEqual([h.admits.length, h.state(run.id)], [3, [["running", null]]]);
			h.gate = "open";
			await h.tick("2026-12-17T09:30:30");
			deepStrictEqual([h.state(run.id), h.dispatched.length, h.published.length, h.notices], [[["started", null]], 1, 2, []]);
			await h.tick("2026-12-17T09:31:30");
			deepStrictEqual([h.dispatched.length, h.published.length], [1, 2]);
			const late = rig();
			const slow = late.schedule();
			await late.tick("2026-12-17T09:00:30");
			late.gate = "refuse";
			await late.settle(slow.id, OUTPUT, "2026-12-17T09:00:31");
			await late.tick("2026-12-17T09:30:31");
			deepStrictEqual([late.state(slow.id), late.keys("failed").length, late.published.length], [[["failed", "admission_timeout"]], 1, 2]);
			await late.tick("2026-12-17T09:31:31");
			deepStrictEqual([late.notices.length, late.published.length, late.occurrences(slow.id)[0]?.workId], [1, 2, null]);
		});
	} },
	{ name: "past-the-work-time-limit-one-cooperative-cancel-and-one-notice-not-at-the-limit", async run(m) {
		await withLoops(m, async (rig) => {
			const h = rig();
			const run = h.schedule({ workLimitMin: 10 });
			await h.tick("2026-12-17T09:00:30");
			await h.settle(run.id, OUTPUT, "2026-12-17T09:25:00");
			const workId = h.occurrences(run.id)[0]?.workId ?? "";
			const cancels = () => h.store["listWorkCommands"](workId).filter((command) => command.kind === "cancel");
			await h.tick("2026-12-17T09:35:00");
			deepStrictEqual([cancels().length, h.published.length], [0, 2]);
			await h.tick("2026-12-17T09:35:01");
			const due = seoulIso("2026-12-17T09:00:00");
			deepStrictEqual(cancels().map((command) => [command.requestKey, command.payload]),
				[[`schedule-timeout:${run.id}@${due}`, { reason: "scheduled_run_time_limit", mode: "cooperative" }]]);
			deepStrictEqual([h.dispatched, h.keys("timeout"), h.published.length, h.occurrences(run.id)[0]?.workCancelSentAt],
				[[workId, workId], [`scheduled-run:${run.id}@${due}:timeout`], 3, seoulIso("2026-12-17T09:35:01")]);
			await h.tick("2026-12-17T09:36:01");
			deepStrictEqual([cancels().length, h.notices.length, h.published.length, h.dispatched.length], [1, 1, 3, 2]);
		});
	} },
	{ name: "a-deleted-schedule-keeps-its-open-started-row-until-the-work-ends-then-a-tick-purges-it", async run(m) {
		await withLoops(m, async (rig) => {
			const h = rig();
			const run = h.schedule();
			await h.tick("2026-12-17T09:00:30");
			await h.settle(run.id, OUTPUT, "2026-12-17T09:00:31");
			const workId = h.occurrences(run.id)[0]?.workId ?? "";
			strictEqual(h.store.deleteScheduledRun(run.id), true);
			await h.tick("2026-12-17T09:01:30");
			strictEqual(h.occurrences(run.id).length, 1);
			completeWork(h.store, workId);
			await h.tick("2026-12-17T09:02:30");
			deepStrictEqual(h.occurrences(run.id), []);
		});
	} },
	{ name: "stale-running-rows-end-interrupted-once-and-a-broken-runner-releases-its-row", async run(m) {
		await quietErrors(async (errors) => {
			await withLoops(m, async (rig) => {
				const h = rig();
				const run = h.schedule();
				const due = seoulIso("2026-12-17T09:00:00");
				h.store.claimScheduledOccurrence({ scheduleId: run.id, dueAt: due, source: "timer", slot: "b", now: seoulIso("2026-12-17T09:00:05") });
				await h.tick("2026-12-17T09:11:05");
				deepStrictEqual([h.state(run.id), h.notices], [[["running", null]], []]);
				await h.tick("2026-12-17T09:11:06");
				deepStrictEqual([h.state(run.id), h.keys("interrupted"), h.published.length, h.runs.length],
					[[["failed", "interrupted"]], [`scheduled-run:${run.id}@${due}:interrupted`], 1, 0]);
				await h.tick("2026-12-17T09:12:06");
				deepStrictEqual([h.notices.length, h.published.length], [1, 1]);
				// A runner that throws is logged; the row is no longer held, so the stale cleanup ends it later.
				const thrown = rig();
				const broken = thrown.schedule();
				await thrown.tick("2026-12-17T09:00:30");
				await thrown.settle(broken.id, new Error("runner broke"), "2026-12-17T09:00:31");
				deepStrictEqual([thrown.loop.scriptsRunning, errors.some((line) => line.startsWith("scheduled runs:")), thrown.state(broken.id)], [0, true, [["running", null]]]);
				await thrown.tick("2026-12-17T09:11:31");
				deepStrictEqual(thrown.state(broken.id), [["failed", "interrupted"]]);
			});
		});
	} },
	{ name: "a-missing-or-relative-cwd-fails-once-and-only-a-store-request-key-conflict-ends-a-start", async run(m) {
		await quietErrors(async () => {
			await withLoops(m, async (rig) => {
				const h = rig();
				const valid = h.schedule({ name: "Valid" });
				const dot = h.schedule({ name: "Dot", cwd: "." });
				const gone = h.schedule({ name: "Gone", cwd: join(h.cwd, "gone") });
				await h.tick("2026-12-17T09:00:30");
				deepStrictEqual([h.state(valid.id), h.state(dot.id), h.state(gone.id), h.runs.length, h.keys("failed").length, h.published.length],
					[[["running", null]], [["failed", "cwd_missing"]], [["failed", "cwd_missing"]], 1, 2, 3]);
				await h.tick("2026-12-17T09:01:30");
				deepStrictEqual([h.notices.length, h.published.length], [2, 3]);
				const taken = rig();
				const run = taken.schedule();
				taken.store.createWork({ ownerConv: "main", title: "taken", goal: "taken", cwd: taken.cwd, sessionPath: "/sessions/taken.jsonl",
					requestKey: `schedule:${run.id}@${seoulIso("2026-12-17T09:00:00")}`, sourceSessionPath: "/internal/other", payload: { instructions: "x" } });
				await taken.tick("2026-12-17T09:00:30");
				await taken.settle(run.id, OUTPUT, "2026-12-17T09:00:31");
				deepStrictEqual([taken.state(run.id), taken.keys("failed").length, taken.published.length], [[["failed", "request_key_conflict"]], 1, 2]);
				// Any other error from the start, even one carrying that code, is not a store conflict: the row is left to the stale cleanup.
				for (const error of [new Error("gate broke"), Object.assign(new Error("not the store"), { code: "request_key_conflict" })]) {
					const other = rig();
					const kept = other.schedule();
					await other.tick("2026-12-17T09:00:30");
					other.gate = async () => { throw error; };
					await other.settle(kept.id, OUTPUT, "2026-12-17T09:00:31");
					deepStrictEqual([other.state(kept.id), other.notices], [[["running", null]], []], error.message);
				}
			});
		});
	} },
];

// Part b: the settings API (api.ts) with a real Store, a fake loop, a fake content runner and a header-based owner check.

type ApiDeps = ConstructorParameters<Modules["api"]["ScheduledRunsApi"]>[0];
type RunNowResult = Awaited<ReturnType<ApiDeps["loop"]["runNow"]>>;
type Reply = { readonly status: number; readonly body: any };
const PRINCIPAL = { ownerRef: "owner", client: "web", credentialRevision: "guard", sessionRef: "guard" } as const;

class ApiRig {
	readonly dir = mkdtempSync(join(tmpdir(), "zgw-sched-guard-api-"));
	readonly cwd = mkdtempSync(join(tmpdir(), "zgw-sched-guard-api-cwd-"));
	readonly other = mkdtempSync(join(tmpdir(), "zgw-sched-guard-api-other-"));
	readonly store: StoreInstance;
	readonly api: InstanceType<Modules["api"]["ScheduledRunsApi"]>;
	readonly published: unknown[] = [];
	readonly contents: { readonly input: ContentIn; readonly resolve: (result: Content) => void }[] = [];
	readonly calls = { runNow: 0, reserve: 0, release: 0 };
	readonly fail: { create?: Error; update?: Error } = {};
	runNowResult: RunNowResult = "claimed";
	slotFree = true;

	/** `platform`: the computer the API runs on; this one's when absent. */
	constructor(m: Modules, platform?: string) {
		const store = new m.store.Store(this.dir);
		this.store = store;
		const apiStore: ApiDeps["store"] = {
			listScheduledRuns: () => store.listScheduledRuns(),
			getScheduledRun: (id) => store.getScheduledRun(id),
			createScheduledRun: (input, now) => {
				if (this.fail.create) throw this.fail.create;
				return store.createScheduledRun(input, now);
			},
			updateScheduledRun: (id, revision, patch, now) => {
				if (this.fail.update) throw this.fail.update;
				return store.updateScheduledRun(id, revision, patch, now);
			},
			deleteScheduledRun: (id) => store.deleteScheduledRun(id),
			recentScheduledOccurrences: (id, limit) => store.recentScheduledOccurrences(id, limit),
			lastStartedOccurrence: (id) => store.lastStartedOccurrence(id),
		};
		this.api = new m.api.ScheduledRunsApi({
			store: apiStore, timeZone: SEOUL, defaultCwd: this.cwd, clock: () => START, publish: (event) => { this.published.push(event); },
			...(platform === undefined ? {} : { platform }),
			loop: {
				runNow: async () => {
					this.calls.runNow++;
					return this.runNowResult;
				},
				scriptsRunning: 0,
				reserveScriptSlot: () => {
					this.calls.reserve++;
					return this.slotFree ? () => { this.calls.release++; } : null;
				},
			},
			runContent: (input) => new Promise<Content>((resolve) => { this.contents.push({ input, resolve }); }),
			owner: (req) => req.headers.get("x-guard-owner") === "yes" ? PRINCIPAL : Response.json({ error: "owner_required" }, { status: 403 }),
		});
	}

	/** A web form body (any shape) for this rig's folders. */
	fields(extra: Record<string, unknown> = {}): Record<string, unknown> {
		return { name: "Mail check", rule: { kind: "daily", time: "09:00" }, contentKind: "text", content: "check the mail", cwd: this.cwd, ...extra };
	}

	input(extra: Partial<RunInput> = {}): RunInput {
		return { name: "Mail check", rule: { kind: "daily", time: "09:00" }, contentKind: "text", content: "check the mail", cwd: this.cwd,
			scriptTimeoutS: 60, workLimitMin: 120, enabled: true, createdBy: "web", ...extra };
	}

	async call(method: string, path: string, options: { readonly body?: unknown; readonly raw?: string; readonly owner?: boolean; readonly trusted?: boolean } = {}): Promise<Reply | null> {
		const body = options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
		const req = new Request(`http://127.0.0.1:18766${path}`, { method, ...(body === undefined ? {} : { body }),
			headers: { "content-type": "application/json", ...(options.owner === false ? {} : { "x-guard-owner": "yes" }) } });
		const response = await this.api.handle(req, new URL(req.url), options.trusted ?? true);
		return response === null ? null : { status: response.status, body: await response.json() };
	}

	close(): void {
		this.store.close();
		for (const dir of [this.dir, this.cwd, this.other]) rmSync(dir, { recursive: true, force: true });
	}
}

async function withApi(m: Modules, run: (rig: ApiRig) => Promise<void>, platform?: string): Promise<void> {
	const rig = new ApiRig(m, platform);
	try {
		await run(rig);
	} finally {
		rig.close();
	}
}

/** The error code a promise rejects with, "store:<code>" for a ScheduledRunStoreError, or "no_error". */
async function rejection(m: Modules, call: () => Promise<unknown>): Promise<string> {
	try {
		await call();
		return "no_error";
	} catch (error) {
		return error instanceof m.types.ScheduledRunStoreError ? `store:${error.code}` : `other:${(error as Error).message}`;
	}
}

const refusal = (code: string) => ({ ok: false, code });

export const API_GUARDS: readonly Guard<Modules>[] = [
	{ name: "routes-answer-only-this-api-untrusted-is-forbidden-and-the-list-needs-no-owner", async run(m) {
		await withApi(m, async (a) => {
			const base = m.api.SCHEDULED_RUNS_PATH;
			const run = a.store.createScheduledRun(a.input(), T0);
			for (const path of ["/api/settings/other", `${base}x`, `${base}-archive`, `${base}/`, `${base}/${run.id}/run/x`, `${base}/${run.id}/other`]) {
				strictEqual(await a.call("POST", path), null, path);
			}
			deepStrictEqual(await a.call("GET", base, { trusted: false }), { status: 403, body: { error: "forbidden" } });
			const listed = await a.call("GET", base, { owner: false });
			deepStrictEqual([listed?.status, listed?.body.schedules.map((schedule: { id: string }) => schedule.id)], [200, [run.id]]);
			deepStrictEqual(await a.call("POST", base, { owner: false, body: a.fields() }), { status: 403, body: { error: "owner_required" } });
			strictEqual(a.store.listScheduledRuns().length, 1);
			for (const [method, path] of [["PUT", base], ["GET", `${base}/${run.id}`], ["PATCH", `${base}/${run.id}`], ["GET", `${base}/${run.id}/run`]]) {
				deepStrictEqual(await a.call(method ?? "", path ?? ""), { status: 405, body: { error: "method_not_allowed" } }, `${method} ${path}`);
			}
			deepStrictEqual(await a.call("PUT", `${base}/missing`, { body: {} }), { status: 404, body: { error: "not_found" } });
			deepStrictEqual(await a.call("POST", `${base}/${run.id}/run`, { owner: false }), { status: 403, body: { error: "owner_required" } });
			deepStrictEqual(a.calls, { runNow: 0, reserve: 0, release: 0 });
		});
	} },
	{ name: "validate-refuses-bad-bodies-names-rules-and-content-at-the-exact-limits", async run(m) {
		await withApi(m, async (a) => {
			const check = (input: unknown) => m.api.validateScheduleInput(input, START, SEOUL, { omoCwd: a.cwd });
			const accepted = (extra: Record<string, unknown> = {}) => ({ ok: true, value: { ...a.fields(), scriptTimeoutS: 60, workLimitMin: 120, enabled: true, ...extra } });
			for (const input of [null, "x", [], 5]) deepStrictEqual(check(input), refusal("invalid_body"), JSON.stringify(input));
			for (const name of [undefined, "  ", 5]) deepStrictEqual(check(a.fields({ name })), refusal("name_required"), String(name));
			deepStrictEqual(check(a.fields({ name: ` ${"n".repeat(80)} ` })), accepted({ name: "n".repeat(80) }));
			deepStrictEqual(check(a.fields({ name: "n".repeat(81) })), refusal("name_too_long"));
			deepStrictEqual(check(a.fields({ rule: { kind: "daily" } })), refusal("invalid_rule"));
			deepStrictEqual(check(a.fields({ contentKind: "shell" })), refusal("invalid_content_kind"));
			deepStrictEqual(check(a.fields({ contentKind: "shell", content: "" })), refusal("invalid_content_kind"));
			for (const content of ["", 5]) deepStrictEqual(check(a.fields({ content })), refusal("content_required"), String(content));
			const sized: readonly (readonly [string, string, boolean])[] = [["text", "a".repeat(8000), true], ["text", "a".repeat(8001), false], ["text", "가".repeat(8000), true],
				["script", "a".repeat(16384), true], ["script", "가".repeat(5461), true], ["script", "가".repeat(5462), false]];
			for (const [contentKind, content, fits] of sized) {
				deepStrictEqual(check(a.fields({ contentKind, content })), fits ? accepted({ contentKind, content }) : refusal("content_too_long"), `${contentKind} ${content.length}`);
			}
			deepStrictEqual(check(a.fields()), accepted());
		});
	} },
	{ name: "validate-defaults-the-cwd-limits-and-enabled-and-refuses-a-secret", async run(m) {
		await withApi(m, async (a) => {
			const check = (input: unknown) => m.api.validateScheduleInput(input, START, SEOUL, { omoCwd: a.cwd });
			const value = (extra: Record<string, unknown>) => {
				const result = check(a.fields(extra));
				return result.ok ? result.value : result.code;
			};
			deepStrictEqual([undefined, null, "", a.other].map((cwd) => {
				const result = value({ cwd });
				return typeof result === "string" ? result : result.cwd;
			}), [a.cwd, a.cwd, a.cwd, a.other]);
			const file = join(a.other, "file.txt");
			writeFileSync(file, "x");
			for (const cwd of ["relative", ".", file, join(a.other, "missing"), 5]) deepStrictEqual(check(a.fields({ cwd })), refusal("cwd_not_directory"), String(cwd));
			const limits = (extra: Record<string, unknown>) => {
				const result = value(extra);
				return typeof result === "string" ? result : [result.scriptTimeoutS, result.workLimitMin];
			};
			deepStrictEqual([{}, { scriptTimeoutS: 5, workLimitMin: 10 }, { scriptTimeoutS: 600, workLimitMin: 1440 }, { scriptTimeoutS: null, workLimitMin: null }].map(limits),
				[[60, 120], [5, 10], [600, 1440], [60, 120]]);
			deepStrictEqual([{ scriptTimeoutS: 4 }, { scriptTimeoutS: 601 }, { scriptTimeoutS: 30.5 }, { scriptTimeoutS: "30" }, { workLimitMin: 9 }, { workLimitMin: 1441 }].map(limits),
				["invalid_limit", "invalid_limit", "invalid_limit", "invalid_limit", "invalid_limit", "invalid_limit"]);
			deepStrictEqual([undefined, false, "no"].map((enabled) => {
				const result = value({ enabled });
				return typeof result === "string" ? result : result.enabled;
			}), [true, false, true]);
			deepStrictEqual(check(a.fields({ contentKind: "script", content: `export TOKEN=${fakeToken("Ab9")}\n` })),
				{ ok: false, code: "secret_in_script", findings: [{ kind: "token", count: 1 }] });
		});
	} },
	{ name: "create-and-update-answer-codes-revisions-and-the-next-time", async run(m) {
		await withApi(m, async (a) => {
			const base = m.api.SCHEDULED_RUNS_PATH;
			const created = await a.call("POST", base, { body: a.fields() });
			deepStrictEqual([created?.status, created?.body.schedule.name, created?.body.schedule.nextAt, created?.body.schedule.recent, a.published.length],
				[201, "Mail check", seoulIso("2026-12-17T09:00:00"), [], 1]);
			deepStrictEqual(await a.call("POST", base, { raw: "{" }), { status: 400, body: { error: "invalid_body" } });
			deepStrictEqual(await a.call("POST", base, { body: a.fields({ name: "" }) }), { status: 400, body: { error: "name_required" } });
			deepStrictEqual(await a.call("POST", base, { body: a.fields({ contentKind: "script", content: `export TOKEN=${fakeToken("Cd4")}\n` }) }),
				{ status: 400, body: { error: "secret_in_script", findings: [{ kind: "token", count: 1 }] } });
			const off = await a.call("POST", base, { body: a.fields({ name: "Off", enabled: false }) });
			const later = await a.call("POST", base, { body: a.fields({ name: "Later", rule: { kind: "once", date: "2026-12-27", time: "10:00" } }) });
			deepStrictEqual([off?.body.schedule.nextAt, later?.body.schedule.nextAt], [null, seoulIso("2026-12-27T10:00:00")]);
			const path = `${base}/${created?.body.schedule.id}`;
			const badBodies = [['"x"', "invalid_body"], ["{", "invalid_body"], ["{}", "revision_required"], ['{"expectedRevision":"1"}', "revision_required"],
				['{"expectedRevision":1.5}', "revision_required"]] as const;
			for (const [raw, error] of badBodies) deepStrictEqual(await a.call("PUT", path, { raw }), { status: 400, body: { error } }, raw);
			deepStrictEqual(await a.call("PUT", path, { body: { ...a.fields(), expectedRevision: 2 } }), { status: 409, body: { error: "revision_conflict" } });
			deepStrictEqual(await a.call("PUT", path, { body: { ...a.fields({ name: "" }), expectedRevision: 1 } }), { status: 400, body: { error: "name_required" } });
			const published = a.published.length;
			const updated = await a.call("PUT", path, { body: { ...a.fields({ name: "Renamed" }), expectedRevision: 1 } });
			deepStrictEqual([updated?.status, updated?.body.schedule.name, updated?.body.schedule.revision, a.published.length], [200, "Renamed", 2, published + 1]);
		});
	} },
	{ name: "store-errors-map-to-limit-not-found-and-conflict-and-any-other-error-passes-through", async run(m) {
		await withApi(m, async (a) => {
			const base = m.api.SCHEDULED_RUNS_PATH;
			const StoreError = m.types.ScheduledRunStoreError;
			const plain = (code: string) => Object.assign(new Error(code), { code });
			const run = a.store.createScheduledRun(a.input(), T0);
			const put = () => a.call("PUT", `${base}/${run.id}`, { body: { ...a.fields(), expectedRevision: 1 } });
			const post = () => a.call("POST", base, { body: a.fields() });
			a.fail.update = new StoreError("schedule_not_found");
			deepStrictEqual(await put(), { status: 404, body: { error: "not_found" } });
			a.fail.update = new StoreError("revision_conflict");
			deepStrictEqual(await put(), { status: 409, body: { error: "revision_conflict" } });
			const passed: string[] = [];
			for (const error of [new StoreError("schedule_limit"), plain("schedule_not_found"), plain("revision_conflict")]) {
				a.fail.update = error;
				passed.push(await rejection(m, put));
			}
			delete a.fail.update;
			for (const error of [new StoreError("revision_conflict"), plain("schedule_limit")]) {
				a.fail.create = error;
				passed.push(await rejection(m, post));
			}
			delete a.fail.create;
			deepStrictEqual(passed, ["store:schedule_limit", "other:schedule_not_found", "other:revision_conflict", "store:revision_conflict", "other:schedule_limit"]);
			for (let i = 1; i < 50; i++) a.store.createScheduledRun(a.input({ name: `run ${i}` }), T0);
			deepStrictEqual(await post(), { status: 409, body: { error: "schedule_limit" } });
		});
	} },
	{ name: "every-change-needs-the-owner-first-and-delete-and-run-now-answer", async run(m) {
		await withApi(m, async (a) => {
			const run = a.store.createScheduledRun(a.input(), T0);
			const path = `${m.api.SCHEDULED_RUNS_PATH}/${run.id}`;
			const changes = [["PUT", "", { ...a.fields({ name: "X" }), expectedRevision: 1 }], ["DELETE", "", undefined], ["POST", "/run", undefined], ["POST", "/test", undefined]] as const;
			for (const [method, suffix, body] of changes) {
				deepStrictEqual(await a.call(method, `${path}${suffix}`, { owner: false, body }), { status: 403, body: { error: "owner_required" } }, `${method}${suffix}`);
			}
			deepStrictEqual([a.store.getScheduledRun(run.id)?.revision, a.calls, a.contents.length, a.published.length], [1, { runNow: 0, reserve: 0, release: 0 }, 0, 0]);
			const outcomes: readonly (readonly [RunNowResult, Reply])[] = [["claimed", { status: 200, body: { claim: "claimed" } }], ["exists", { status: 200, body: { claim: "exists" } }],
				["scripts_busy", { status: 409, body: { error: "scripts_busy" } }],
				[Response.json({ error: "maintenance_held" }, { status: 503 }), { status: 503, body: { error: "maintenance_held" } }]];
			for (const [result, expected] of outcomes) {
				a.runNowResult = result;
				deepStrictEqual(await a.call("POST", `${path}/run`), expected);
			}
			deepStrictEqual(await a.call("DELETE", path), { status: 200, body: { deleted: run.id } });
			deepStrictEqual([a.store.getScheduledRun(run.id) ?? null, a.published.length, a.calls.runNow], [null, 1, 4]);
			deepStrictEqual(await a.call("DELETE", path), { status: 404, body: { error: "not_found" } });
		});
	} },
	{ name: "a-test-run-needs-a-slot-runs-once-per-schedule-and-shows-the-result", async run(m) {
		await withApi(m, async (a) => {
			const run = a.store.createScheduledRun(a.input({ contentKind: "script", content: "printf hi\n", scriptTimeoutS: 30 }), T0);
			const path = `${m.api.SCHEDULED_RUNS_PATH}/${run.id}/test`;
			const first = a.call("POST", path);
			deepStrictEqual(await a.call("POST", path), { status: 409, body: { error: "test_running" } });
			deepStrictEqual(a.contents.map((content) => content.input), [{ contentKind: "script", content: "printf hi\n", cwd: a.cwd, timeoutS: 30,
				schedule: { id: run.id, name: "Mail check", dueAt: new Date(START).toISOString(), lastStartedAt: "" } }]);
			a.contents[0]?.resolve({ kind: "output", text: "hello" });
			const shown = await first;
			deepStrictEqual({ ...shown?.body, durationMs: typeof shown?.body.durationMs },
				{ kind: "output", text: "hello", reason: null, stderrHead: null, stderrFindings: [], findings: [], durationMs: "number" });
			const second = a.call("POST", path);
			a.contents[1]?.resolve({ kind: "failed", reason: "script_exit:3", stderrHead: "boom", findings: [{ kind: "token", label: "Token or API key", count: 2 }] });
			const failed = await second;
			deepStrictEqual({ ...failed?.body, durationMs: typeof failed?.body.durationMs },
				{ kind: "failed", text: null, reason: "script_exit:3", stderrHead: "boom", stderrFindings: [], findings: [{ kind: "token", count: 2 }], durationMs: "number" });
			a.slotFree = false;
			deepStrictEqual(await a.call("POST", path), { status: 409, body: { error: "scripts_busy" } });
			deepStrictEqual([a.contents.length, a.calls], [2, { runNow: 0, reserve: 3, release: 2 }]);
		});
	} },
	// Improvement 700: the web form blocks the script kind by the `unsupported` field alone, so it is there only where scripts cannot run.
	{ name: "the-list-names-the-script-kind-as-unsupported-only-where-scripts-cannot-run-and-is-otherwise-as-before", async run(m) {
		const sentence = unsupportedFeature("scheduleScript", "win32")!;
		const listed = async (a: ApiRig) => {
			const url = new URL(`http://127.0.0.1:18766${m.api.SCHEDULED_RUNS_PATH}`);
			const response = await a.api.handle(new Request(url), url, true);
			return [response?.status, await response?.text()];
		};
		// The answer from before the field existed, with its fields in the order they are written.
		const before = (a: ApiRig) => ({
			timeZone: SEOUL, limits: { ...m.api.SCHEDULE_INPUT_LIMITS, maxSchedules: m.types.SCHEDULE_LIMIT, maxRunningScripts: m.runs.MAX_RUNNING_SCRIPTS },
			runningScripts: 0, defaultCwd: a.cwd, schedules: [],
		});
		await withApi(m, async (a) => {
			deepStrictEqual(await listed(a), [200, JSON.stringify({ ...before(a), unsupported: { script: { en: sentence.en, ko: sentence.ko } } })]);
		}, "win32");
		for (const platform of ["darwin", "linux"]) {
			await withApi(m, async (a) => {
				deepStrictEqual(await listed(a), [200, JSON.stringify(before(a))], platform);
			}, platform);
		}
	} },
	...borrowed(windowsUnsupported, ({ api }: Modules) => ({ scheduleApi: api }),
		"windows-script-schedule-is-refused-and-a-written-instruction-is-not",
		"windows-web-schedule-create-answers-with-the-sentence"),
];

// Part b: main's proposals through the real WorkRouter tool surface, the real DecisionService card answer with the real
// owner check (AgentToolClients), the settings API and the Store. Only the engine session list is a fake.

const MAIN_PATH = "/sessions/main.jsonl";
const AGENT_PATH = "/sessions/agent.jsonl";
const WORK_PATH = "/sessions/work.jsonl";
const WEB = "http://127.0.0.1:18766";
const WEB_HOST = "127.0.0.1:18766";
const ROUTER_TOKEN = "guard-token";

interface Identity { readonly sessionId: string; readonly sessionPath: string; readonly role: string; readonly conv?: string; readonly workId?: string }

/** The engine's session list and the bridge's zgw.work_identity answer; every other command answers an empty object. */
class FakeEngine {
	currentStatus = "ready" as const;
	readonly sessions = new Map<string, Identity>([
		["main-1", { sessionId: "main-1", sessionPath: MAIN_PATH, role: "main", conv: "main" }],
		["agent-1", { sessionId: "agent-1", sessionPath: AGENT_PATH, role: "main", conv: "agent-conv" }],
	]);

	async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		const answer = (): unknown => {
			if (type === "list_sessions") return { sessions: [...this.sessions.values()].map((session) => ({ ...session, status: "open" })) };
			if (type === "extension_request" && params.name === "zgw.work_identity") return this.sessions.get(String(params.sessionId));
			if (type === "open_session") return { sessionId: "work-1" };
			if (type === "get_entries") return { entries: [] };
			return {};
		};
		return answer() as T;
	}

	send(): void {}
}

type DecisionUpdate = Parameters<ConstructorParameters<Modules["decisions"]["DecisionService"]>[2]>[0];
type Router = InstanceType<Modules["work"]["WorkRouter"]>;

class ProposalRig {
	readonly dir = mkdtempSync(join(tmpdir(), "zgw-sched-guard-proposal-"));
	readonly cwd = mkdtempSync(join(tmpdir(), "zgw-sched-guard-proposal-cwd-"));
	readonly store: StoreInstance;
	readonly engine = new FakeEngine();
	readonly decisions: InstanceType<Modules["decisions"]["DecisionService"]>;
	readonly router: Router;
	readonly decisionUpdates: DecisionUpdate[] = [];
	scheduleChanged = 0;
	decisionsChanged = 0;
	private readonly clients: InstanceType<Modules["tools"]["AgentToolClients"]>;
	private ownerHeaders: Record<string, string> = {};
	private rotate = false;
	private conversationReads = 0;
	private requests = 0;

	constructor(private readonly m: Modules) {
		const store = new m.store.Store(this.dir);
		this.store = store;
		store.createConversation("main", "main");
		store.setThread("main", MAIN_PATH);
		store.createConversation("agent-conv", "Agent", "agent-1");
		store.setThread("agent-conv", AGENT_PATH);
		// rotateAfterOwnerCheck: the owner check reads the conversation first; from the next read on, main has a new session.
		const read = store.getConversation.bind(store);
		store.getConversation = (id: string) => {
			const conversation = read(id);
			if (!this.rotate || !conversation) return conversation;
			this.conversationReads++;
			return this.conversationReads > 1 ? { ...conversation, threadId: "/sessions/rotated.jsonl" } : conversation;
		};
		const clients = new m.tools.AgentToolClients({ webOrigins: [WEB], generation: "gen-guard", currentDevice: () => null, deviceRevision: () => "r" });
		this.clients = clients;
		const loop = new m.runs.ScheduledRunLoop({ store, timeZone: SEOUL, sessionDir: "/sessions", slot: "a", clock: () => START,
			runContent: async (): Promise<Content> => ({ kind: "empty" }), admit: (operation) => operation(), dispatch: () => {}, notify: () => {}, publish: () => {} });
		const api = new m.api.ScheduledRunsApi({ store, loop, runContent: async (): Promise<Content> => ({ kind: "empty" }), timeZone: SEOUL, defaultCwd: this.cwd,
			clock: () => START, publish: () => {}, owner: (req, trusted) => clients.principal(req, { trusted, device: null }) });
		this.decisions = new m.decisions.DecisionService(store, {
			liveBinding: () => undefined, sendLive: () => false, dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {},
		}, (update) => { this.decisionUpdates.push(update); });
		this.decisions.useToolPrincipal((req) => clients.principal(req, { trusted: true, device: null }));
		this.decisions.useScheduleChanged(() => { this.scheduleChanged++; });
		this.router = new m.work.WorkRouter(store, this.engine, {
			sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {},
			onDecisionsChanged: () => {
				this.decisionsChanged++;
				this.decisions.refresh();
			},
			schedules: new m.proposals.ScheduleProposals({ store, timeZone: SEOUL, defaultCwd: this.cwd, clock: () => START,
				listSchedules: async () => {
					const req = new Request(`${WEB}${m.api.SCHEDULED_RUNS_PATH}`);
					return (await api.handle(req, new URL(req.url), true))?.json();
				} }),
		});
	}

	async open(): Promise<void> {
		await this.router.onStatus("ready");
		const clientHeader = this.m.tools.AGENT_TOOL_CLIENT_HEADER;
		const issued = this.clients.issue(new Request(`${WEB}/api/agent-tool-client`, { method: "POST", headers: { host: WEB_HOST, origin: WEB, [clientHeader]: "1" } }),
			{ trusted: true, device: null });
		const cookie = (issued.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
		const nonce = ((await issued.json()) as { pageNonce: string }).pageNonce;
		this.ownerHeaders = { host: WEB_HOST, origin: WEB, [clientHeader]: "1", cookie, [this.m.tools.AGENT_TOOL_NONCE_HEADER]: nonce };
	}

	fields(extra: Record<string, unknown> = {}): Record<string, unknown> {
		return { name: "Mail check", rule: { kind: "daily", time: "09:00" }, contentKind: "text", content: "check the mail", cwd: this.cwd, ...extra };
	}

	/** The schedule a proposal holds after the web form check (limits and enabled filled in). */
	checked(extra: Record<string, unknown> = {}): Record<string, unknown> {
		return { ...this.fields(), scriptTimeoutS: 60, workLimitMin: 120, enabled: true, ...extra };
	}

	input(extra: Partial<RunInput> = {}): RunInput {
		return { name: "Mail check", rule: { kind: "daily", time: "09:00" }, contentKind: "text", content: "check the mail", cwd: this.cwd,
			scriptTimeoutS: 60, workLimitMin: 120, enabled: true, createdBy: "web", ...extra };
	}

	/** Main's tool call through the WorkRouter HTTP surface. */
	async work(operation: string, payload: Record<string, unknown>, source = MAIN_PATH, router = this.router): Promise<Reply> {
		const body = { operation, payload, sourceSessionPath: source, requestKey: JSON.stringify([source, `call-${++this.requests}`]) };
		try {
			const response = await router.handleHttp(new Request("http://127.0.0.1/internal/work", {
				method: "POST", headers: { authorization: `Bearer ${ROUTER_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body),
			}), true, ROUTER_TOKEN);
			return { status: response.status, body: await response.json() };
		} finally {
			this.rotate = false;
		}
	}

	/** The next work request sees main's session change right after its owner check. */
	rotateAfterOwnerCheck(): void {
		this.rotate = true;
		this.conversationReads = 0;
	}

	async propose(payload: Record<string, unknown>): Promise<string> {
		const proposed = await this.work("schedule_propose", payload);
		if (proposed.status !== 200 || proposed.body.state !== "open" || typeof proposed.body.decision_id !== "string") throw new Error(`propose: ${JSON.stringify(proposed)}`);
		return proposed.body.decision_id;
	}

	async http(path: string, body: unknown, owner = true): Promise<Reply> {
		const response = await this.decisions.handleHttp(new Request(`${WEB}${path}`, {
			method: body === undefined ? "GET" : "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }),
			headers: { "content-type": "application/json", ...(owner ? this.ownerHeaders : { host: WEB_HOST, origin: WEB }) },
		}));
		return { status: response.status, body: await response.json() };
	}

	answer(id: string, response: Record<string, unknown>, options: { readonly submission?: string; readonly revision?: number; readonly owner?: boolean; readonly mode?: string } = {}): Promise<Reply> {
		return this.http(`/api/decisions/${id}/answer`, { expectedRevision: options.revision ?? this.store.getDecision(id)?.revision ?? 1,
			submissionId: options.submission ?? crypto.randomUUID(), mode: options.mode ?? "answer", response }, options.owner ?? true);
	}

	card(id: string): Promise<Reply> {
		return this.http(`/api/decisions/${id}`, undefined);
	}

	dismiss(id: string): Promise<Reply> {
		return this.http(`/api/decisions/${id}/dismiss`, { expectedRevision: this.store.getDecision(id)?.revision ?? 1 });
	}

	/** The Store's answer with an explicit clock (the HTTP route uses the real one). */
	storeAnswer(id: string, confirmed: boolean, now = START, options: { readonly submission?: string; readonly revision?: number } = {}) {
		return this.store.answerScheduledRunProposal(id, { expectedRevision: options.revision ?? this.store.getDecision(id)?.revision ?? 1,
			submissionId: options.submission ?? crypto.randomUUID(), confirmed }, PRINCIPAL, now);
	}

	sql(query: string, id: string): void {
		(Reflect.get(this.store, "db") as { query(sql: string): { run(...args: unknown[]): unknown } }).query(query).run(id);
	}

	plainDecision() {
		return this.store.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: null, sourceRequestId: "guard-plain", method: "confirm",
			permission: false, required: false, payload: { title: "Plain" }, bindingState: "closed" });
	}

	state(id: string): (string | null | undefined)[] {
		const stored = this.store.scheduledRunProposal(id);
		return [stored?.state, stored?.reason];
	}

	close(): void {
		this.router.stop();
		this.decisions.stop();
		this.store.close();
		rmSync(this.dir, { recursive: true, force: true });
		rmSync(this.cwd, { recursive: true, force: true });
	}
}

async function withProposals(m: Modules, run: (rig: ProposalRig) => Promise<void>): Promise<void> {
	const rig = new ProposalRig(m);
	try {
		await rig.open();
		await run(rig);
	} finally {
		rig.close();
	}
}

const ONCE_AT_NINE = { kind: "once", date: "2026-12-17", time: "09:00" } as const;

export const PROPOSAL_GUARDS: readonly Guard<Modules>[] = [
	{ name: "only-main's-own-current-session-may-list-or-propose", async run(m) {
		await withProposals(m, async (h) => {
			const work = h.store.createWork({ ownerConv: "main", title: "w", goal: "g", cwd: "/work", sessionPath: WORK_PATH, thinkingLevel: null,
				requestKey: "k-work", sourceSessionPath: MAIN_PATH, payload: { instructions: "go" } }).work;
			h.engine.sessions.set("work-1", { sessionId: "work-1", sessionPath: WORK_PATH, role: "work", workId: work.id, conv: "main" });
			for (const operation of ["schedule_list", "schedule_propose"]) {
				for (const source of [WORK_PATH, AGENT_PATH]) {
					deepStrictEqual(await h.work(operation, { action: "create", fields: h.fields() }, source), { status: 403, body: { error: "role_forbidden" } }, `${source} ${operation}`);
				}
			}
			const before = h.decisionsChanged;
			deepStrictEqual([(await h.work("schedule_list", {})).status, h.decisionsChanged], [200, before]);
			h.rotateAfterOwnerCheck();
			deepStrictEqual(await h.work("schedule_list", {}), { status: 403, body: { error: "source_session_not_current" } });
			deepStrictEqual(await h.work("schedule_propose", { action: "bogus" }), { status: 400, body: { error: "invalid_proposal" } });
			const proposed = await h.work("schedule_propose", { action: "create", fields: h.fields() });
			deepStrictEqual([proposed.status, Object.keys(proposed.body).sort(), proposed.body.state, h.decisionsChanged], [200, ["decision_id", "state"], "open", before + 2]);
			const bare = new m.work.WorkRouter(h.store, h.engine, { sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {} });
			try {
				await bare.onStatus("ready");
				deepStrictEqual(await h.work("schedule_list", {}, MAIN_PATH, bare), { status: 503, body: { error: "schedules_unavailable" } });
			} finally {
				bare.stop();
			}
		});
	} },
	{ name: "a-create-proposal-is-checked-like-the-web-form-and-opens-one-live-confirm-card-with-its-digest", async run(m) {
		await withProposals(m, async (h) => {
			const id = await h.propose({ action: "create", fields: h.fields() });
			const card = h.store.getDecision(id);
			// b5a535ac: a live binding with no reason, so the card does not read as a question asked again (report_only).
			deepStrictEqual([card?.method, card?.permission, card?.required, card?.bindingState, card?.reason, card?.status], ["confirm", false, false, "live", null, "pending"]);
			const stored = h.store.scheduledRunProposal(id);
			deepStrictEqual([stored?.state, stored?.reason, stored?.scheduleId, stored?.proposal],
				["open", null, null, { action: "create", scheduleId: null, expectedRevision: null, timeZone: SEOUL, fields: h.checked() }]);
			const digest = stored ? m.proposals.proposalDigest(stored.proposal) : "none";
			const payload = card?.payload as Record<string, unknown> | undefined;
			deepStrictEqual([payload?.purpose, payload?.proposalDigest, stored?.digest], [m.proposals.SCHEDULE_PROPOSAL_PURPOSE, digest, digest]);
			deepStrictEqual([h.store.isScheduledRunProposal(id), h.store.isScheduledRunProposal("missing")], [true, false]);
			const refused: readonly (readonly [Record<string, unknown>, string])[] = [[{ action: "bogus", fields: h.fields() }, "invalid_proposal"],
				[{ action: "create" }, "invalid_proposal"], [{ action: "create", fields: [] }, "invalid_proposal"], [{ action: "create", fields: "x" }, "invalid_proposal"],
				[{ action: "create", fields: null }, "invalid_proposal"], [{ action: "create", fields: h.fields({ name: "" }) }, "name_required"]];
			for (const [proposal, error] of refused) deepStrictEqual(await h.work("schedule_propose", proposal), { status: 400, body: { error } }, JSON.stringify(proposal));
			deepStrictEqual(await h.work("schedule_propose", { action: "create", fields: h.fields({ contentKind: "script", content: `export TOKEN=${fakeToken("Ef5")}\n` }) }),
				{ status: 400, body: { error: "secret_in_script", findings: [{ kind: "token", count: 1 }] } });
			strictEqual(h.decisions.list().decisions.length, 1);
		});
	} },
	{ name: "a-change-proposal-names-a-live-schedule-at-its-revision-and-enable-rechecks-a-once-time", async run(m) {
		await withProposals(m, async (h) => {
			const run = h.store.createScheduledRun(h.input(), T0);
			const past = h.store.createScheduledRun(h.input({ name: "Past", enabled: false, rule: { kind: "once", date: "2026-12-16", time: "09:00" } }), T0);
			const future = h.store.createScheduledRun(h.input({ name: "Future", enabled: false, rule: { kind: "once", date: "2026-12-18", time: "09:00" } }), T0);
			const refused: readonly (readonly [Record<string, unknown>, number, string])[] = [
				[{ action: "delete", scheduleId: 5, expectedRevision: 1 }, 400, "invalid_proposal"], [{ action: "delete", scheduleId: run.id, expectedRevision: "1" }, 400, "invalid_proposal"],
				[{ action: "delete", scheduleId: run.id, expectedRevision: 1.5 }, 400, "invalid_proposal"], [{ action: "delete", scheduleId: run.id, expectedRevision: 0 }, 400, "invalid_proposal"],
				[{ action: "delete", scheduleId: "missing", expectedRevision: 1 }, 404, "not_found"], [{ action: "delete", scheduleId: run.id, expectedRevision: 2 }, 409, "revision_conflict"],
				[{ action: "bogus", scheduleId: run.id, expectedRevision: 1 }, 400, "invalid_proposal"], [{ action: "update", scheduleId: run.id, expectedRevision: 1 }, 400, "invalid_proposal"],
				[{ action: "enable", scheduleId: past.id, expectedRevision: 1 }, 400, "once_in_past"]];
			for (const [proposal, status, error] of refused) deepStrictEqual(await h.work("schedule_propose", proposal), { status, body: { error } }, JSON.stringify(proposal));
			const update = await h.propose({ action: "update", scheduleId: run.id, expectedRevision: 1, fields: { rule: { kind: "daily", time: "10:00" } } });
			deepStrictEqual(h.store.scheduledRunProposal(update)?.proposal,
				{ action: "update", scheduleId: run.id, expectedRevision: 1, timeZone: SEOUL, fields: h.checked({ rule: { kind: "daily", time: "10:00" } }) });
			for (const [action, target] of [["delete", run], ["disable", past], ["enable", future]] as const) {
				const id = await h.propose({ action, scheduleId: target.id, expectedRevision: 1 });
				const stored = h.store.scheduledRunProposal(id);
				deepStrictEqual([stored?.proposal, stored?.scheduleId], [{ action, scheduleId: target.id, expectedRevision: 1, fields: null, timeZone: SEOUL }, target.id], action);
			}
			strictEqual(h.decisions.list().decisions.length, 4);
		});
	} },
	{ name: "the-list-shows-the-settings-schedules-with-open-and-conflict-proposals-only", async run(m) {
		await withProposals(m, async (h) => {
			const run = h.store.createScheduledRun(h.input(), T0);
			const open = await h.propose({ action: "create", fields: h.fields({ name: "Open" }) });
			const conflict = await h.propose({ action: "disable", scheduleId: run.id, expectedRevision: 1 });
			h.store.updateScheduledRun(run.id, 1, { name: "Web edit" }, T0);
			const rejected = await h.propose({ action: "create", fields: h.fields({ name: "Rejected" }) });
			const dismissed = await h.propose({ action: "create", fields: h.fields({ name: "Dismissed" }) });
			h.storeAnswer(conflict, true);
			h.storeAnswer(rejected, false);
			h.store.dismissDecision(dismissed, h.store.getDecision(dismissed)?.revision ?? 1);
			deepStrictEqual([conflict, rejected, dismissed].map((id) => h.state(id)), [["conflict", "revision_conflict"], ["rejected", null], ["rejected", "dismissed"]]);
			const row = (p: { decisionId: string; state: string; reason: string | null; action: string; scheduleId: string | null; name: string | null; expectedRevision: number | null }) =>
				[p.decisionId, p.state, p.reason, p.action, p.scheduleId, p.name, p.expectedRevision];
			const sorted = (rows: unknown[][]) => [...rows].sort((x, y) => String(x[0]).localeCompare(String(y[0])));
			const expected = sorted([[open, "open", null, "create", null, "Open", null], [conflict, "conflict", "revision_conflict", "disable", run.id, null, 1]]);
			const listed = await h.work("schedule_list", {});
			deepStrictEqual([listed.status, listed.body.timeZone, listed.body.schedules.map((s: { name: string }) => s.name), sorted(listed.body.proposals.map(row))],
				[200, SEOUL, ["Web edit"], expected]);
			deepStrictEqual(sorted(h.store.listedScheduledRunProposals().map((p) => row({ ...p, action: p.proposal.action, name: p.proposal.fields?.name ?? null,
				expectedRevision: p.proposal.expectedRevision }))), expected);
		});
	} },
	{ name: "the-owner's-approval-applies-the-stored-proposal-once-and-replays-or-stale-answers-apply-nothing", async run(m) {
		await withProposals(m, async (h) => {
			const id = await h.propose({ action: "create", fields: h.fields() });
			const submission = crypto.randomUUID();
			const approved = await h.answer(id, { confirmed: true }, { submission });
			deepStrictEqual([approved.status, approved.body.status, approved.body.allowedActions], [200, "closed", []]);
			const runs = h.store.listScheduledRuns();
			deepStrictEqual([runs.map((r) => [r.name, r.createdBy]), h.state(id), h.store.scheduledRunProposal(id)?.scheduleId, h.scheduleChanged],
				[[["Mail check", "main"]], ["applied", null], runs[0]?.id, 1]);
			strictEqual(h.decisionUpdates.some((update) => update.decision.id === id && update.decision.status === "closed"), true);
			deepStrictEqual(h.store.latestDecisionOperation(id)?.data.request, { expectedRevision: 1, submissionId: submission, mode: "answer", response: { confirmed: true } });
			const replay = await h.answer(id, { confirmed: true }, { submission, revision: 1 });
			deepStrictEqual([replay.status, h.store.listScheduledRuns().length, h.scheduleChanged], [200, 1, 1]);
			const again = h.storeAnswer(id, true, START, { submission, revision: 1 });
			deepStrictEqual([again.fresh, again.changed], [false, false]);
			strictEqual(errorCode(() => h.storeAnswer(id, false, START, { submission, revision: 1 })), "submission_conflict");
			const other = await h.propose({ action: "create", fields: h.fields({ name: "Other" }) });
			strictEqual(errorCode(() => h.storeAnswer(other, true, START, { submission, revision: 1 })), "submission_conflict");
			const late = await h.answer(id, { confirmed: true });
			deepStrictEqual([late.status, late.body.error], [409, "decision_conflict"]);
			const first = h.storeAnswer(other, true);
			deepStrictEqual([first.fresh, first.changed, h.store.listScheduledRuns().length], [true, true, 2]);
			const rejected = await h.propose({ action: "create", fields: h.fields({ name: "Rejected" }) });
			const no = await h.answer(rejected, { confirmed: false });
			deepStrictEqual([no.status, h.state(rejected), h.store.listScheduledRuns().length, h.scheduleChanged], [200, ["rejected", null], 2, 1]);
			const stale = await h.propose({ action: "create", fields: h.fields({ name: "Stale" }) });
			const staleAnswer = await h.answer(stale, { confirmed: true }, { revision: 2 });
			deepStrictEqual([staleAnswer.status, staleAnswer.body.error, h.state(stale), h.store.getDecision(stale)?.status], [409, "decision_conflict", ["open", null], "pending"]);
			const closed = await h.propose({ action: "create", fields: h.fields({ name: "Closed" }) });
			h.sql("UPDATE decisions SET status = 'closed' WHERE id = ?", closed);
			const settled = await h.propose({ action: "create", fields: h.fields({ name: "Settled" }) });
			h.sql("UPDATE scheduled_run_proposals SET state = 'conflict' WHERE decision_id = ?", settled);
			const plain = h.plainDecision();
			deepStrictEqual([closed, settled, "missing", plain.id].map((decision) => errorCode(() => h.storeAnswer(decision, true))),
				["decision_conflict", "decision_conflict", "decision_not_found", "invalid_decision_answer"]);
			deepStrictEqual(h.store.listScheduledRuns().map((r) => r.name).sort(), ["Mail check", "Other"]);
		});
	} },
	{ name: "approval-rechecks-the-once-time-revision-deletion-limit-and-digest", async run(m) {
		await withProposals(m, async (h) => {
			const lateCreate = await h.propose({ action: "create", fields: h.fields({ name: "Late", rule: ONCE_AT_NINE }) });
			h.storeAnswer(lateCreate, true, seoulAt("2026-12-17T09:00:01"));
			const onTime = await h.propose({ action: "create", fields: h.fields({ name: "On time", rule: ONCE_AT_NINE }) });
			h.storeAnswer(onTime, true);
			deepStrictEqual([h.state(lateCreate), h.state(onTime), h.store.listScheduledRuns().map((r) => r.name)], [["conflict", "once_in_past"], ["applied", null], ["On time"]]);
			const run = h.store.createScheduledRun(h.input({ name: "Daily" }), T0);
			const lateUpdate = await h.propose({ action: "update", scheduleId: run.id, expectedRevision: 1, fields: { rule: ONCE_AT_NINE } });
			h.storeAnswer(lateUpdate, true, seoulAt("2026-12-17T09:00:01"));
			const rename = await h.propose({ action: "update", scheduleId: run.id, expectedRevision: 1, fields: { name: "Renamed" } });
			h.storeAnswer(rename, true);
			const renamed = h.store.getScheduledRun(run.id);
			deepStrictEqual([h.state(lateUpdate), h.state(rename), renamed?.name, renamed?.rule, renamed?.revision],
				[["conflict", "once_in_past"], ["applied", null], "Renamed", { kind: "daily", time: "09:00" }, 2]);
			const sleeper = h.store.createScheduledRun(h.input({ name: "Sleeper", enabled: false, rule: { kind: "once", date: "2026-12-17", time: "10:00" } }), T0);
			const lateEnable = await h.propose({ action: "enable", scheduleId: sleeper.id, expectedRevision: 1 });
			h.storeAnswer(lateEnable, true, seoulAt("2026-12-17T10:00:01"));
			const enable = await h.propose({ action: "enable", scheduleId: sleeper.id, expectedRevision: 1 });
			h.storeAnswer(enable, true);
			deepStrictEqual([h.state(lateEnable), h.state(enable), h.store.getScheduledRun(sleeper.id)?.enabled], [["conflict", "once_in_past"], ["applied", null], true]);
			const disable = await h.propose({ action: "disable", scheduleId: run.id, expectedRevision: 2 });
			h.storeAnswer(disable, true);
			deepStrictEqual([h.state(disable), h.store.getScheduledRun(run.id)?.enabled], [["applied", null], false]);
			const stale = await h.propose({ action: "disable", scheduleId: sleeper.id, expectedRevision: 2 });
			h.store.updateScheduledRun(sleeper.id, 2, { name: "Web edit" }, T0);
			h.storeAnswer(stale, true);
			const gone = h.store.createScheduledRun(h.input({ name: "Gone" }), T0);
			const vanished = await h.propose({ action: "delete", scheduleId: gone.id, expectedRevision: 1 });
			h.store.deleteScheduledRun(gone.id);
			h.storeAnswer(vanished, true);
			const remove = await h.propose({ action: "delete", scheduleId: run.id, expectedRevision: 3 });
			h.storeAnswer(remove, true);
			deepStrictEqual([h.state(stale), h.state(vanished), h.state(remove), h.store.getScheduledRun(run.id) ?? null, h.store.getScheduledRun(sleeper.id)?.enabled],
				[["conflict", "revision_conflict"], ["conflict", "schedule_not_found"], ["applied", null], null, true]);
			// The card and the stored proposal must both still carry the digest the proposal was made with.
			const card = await h.propose({ action: "create", fields: h.fields({ name: "Card" }) });
			h.sql("UPDATE decisions SET payload = json_set(payload, '$.proposalDigest', 'tampered') WHERE id = ?", card);
			const row = await h.propose({ action: "create", fields: h.fields({ name: "Row" }) });
			h.sql("UPDATE scheduled_run_proposals SET payload = replace(payload, '\"Row\"', '\"Evil\"') WHERE decision_id = ?", row);
			h.storeAnswer(card, true);
			h.storeAnswer(row, true);
			deepStrictEqual([h.state(card), h.state(row)], [["conflict", "digest_mismatch"], ["conflict", "digest_mismatch"]]);
			const limited = await h.propose({ action: "create", fields: h.fields({ name: "Fifty-first" }) });
			for (let i = h.store.listScheduledRuns().length; i < 50; i++) h.store.createScheduledRun(h.input({ name: `fill ${i}` }), T0);
			h.storeAnswer(limited, true);
			deepStrictEqual([h.state(limited), h.store.listScheduledRuns().length], [["conflict", "schedule_limit"], 50]);
		});
	} },
	{ name: "a-card-takes-only-the-owner's-boolean-answer-on-its-answer-route-and-dismissing-it-closes-the-proposal", async run(m) {
		await withProposals(m, async (h) => {
			const id = await h.propose({ action: "create", fields: h.fields() });
			const refused = [await h.answer(id, { confirmed: true }, { owner: false }), await h.answer(id, { value: "yes" }), await h.answer(id, { confirmed: true }, { mode: "resume" })];
			deepStrictEqual(refused.map((reply) => [reply.status, reply.body.error]),
				[[403, "schedule_principal_required"], [400, "invalid_decision_answer"], [400, "invalid_decision_answer"]]);
			strictEqual(errorCode(() => h.decisions.answer(id, { expectedRevision: 1, submissionId: crypto.randomUUID(), mode: "answer", response: { confirmed: true } })),
				"schedule_principal_required");
			const shown = await h.card(id);
			deepStrictEqual([shown.status, shown.body.allowedActions, h.state(id), h.store.listScheduledRuns()], [200, ["answer"], ["open", null], []]);
			const plain = h.plainDecision();
			const plainHttp = await h.answer(plain.id, { confirmed: true });
			const plainDirect = errorCode(() => h.decisions.answer(plain.id, { expectedRevision: plain.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { confirmed: true } }));
			// A card that is not a proposal never takes the proposal answer path, on the answer route or the direct call.
			deepStrictEqual([plainHttp.status, plainHttp.body.error, plainDirect], [409, "decision_conflict", "decision_conflict"]);
			const dismissed = await h.dismiss(id);
			deepStrictEqual([dismissed.status, h.state(id), h.decisions.get(id).allowedActions], [200, ["rejected", "dismissed"], []]);
			const late = await h.answer(id, { confirmed: true });
			deepStrictEqual([late.status, late.body.error, h.store.listScheduledRuns()], [409, "decision_conflict", []]);
			const approved = await h.propose({ action: "create", fields: h.fields({ name: "Approved" }) });
			strictEqual((await h.answer(approved, { confirmed: true })).status, 200);
			deepStrictEqual(h.decisions.get(approved).allowedActions, []);
		});
	} },
];

/** The guard sets each mutated file runs (export names in this module). */
export const GUARD_SETS: Readonly<Record<string, readonly string[]>> = {
	"src/schedule/run-time.ts": ["TIME_GUARDS"],
	"src/schedule/script-runner.ts": ["SCRIPT_GUARDS"],
	"src/store.ts": ["STORE_GUARDS", "PROPOSAL_GUARDS"],
	"src/schedule/runs.ts": ["LOOP_GUARDS"],
	"src/schedule/api.ts": ["API_GUARDS"],
	"src/schedule/proposals.ts": ["PROPOSAL_GUARDS"],
	"src/work.ts": ["PROPOSAL_GUARDS"],
	"src/decisions.ts": ["PROPOSAL_GUARDS"],
};
