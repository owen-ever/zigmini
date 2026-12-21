import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { END_KEEP_MS, HEAVY_LIMIT_MS, readHeavySlots, type HeavyEnd, type SlotInfo } from "../../src/heavy-slots.ts";

// Mutation guard tests for improvement 40 (host/heavy-slot.ts). They take the module and the script path as parameters
// so the mutation run can execute them against a mutated copy. Every slot directory is a fresh temp directory.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "host/heavy-slot.ts";
export interface Modules { readonly hs: typeof import("../../host/heavy-slot.ts"); readonly script: string }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export const KIND_CAPS", "export const TOTAL_CAP", "export const NOTICE_MS", "export const LEFTOVER_MS", "export const EXCLUSIVE_KINDS",
		"export const KILL_GRACE_MS", "export const STOP_SIGNALS"]
		.map((anchor) => ({ file: SCRIPT_FILE, anchor, lines: 1 })),
	...[
		"export function isBypassed", "export function isExclusive", "export function needsSlot", "export function slotDir",
		"function slotNames", "function totalNames", "export function claim", "function discard", "function isLeftover", "export function reap",
		"export function holders",
		"export function tryAcquire", "export function waitLine", "export async function acquire", "export function parseArgs", "export function cleanEnv",
		"export function exitStatus", "export async function runHeavy", "export function nestedExclusive", "export function nestedLine",
		"function limitOf", "export function limitLine", "function signalGroup", "function groupAlive", "async function stopGroup",
		"async function supervise", "function writeEnd", "function isOldEnd", "async function untilGone",
	].map((anchor) => ({ file: SCRIPT_FILE, anchor })),
];

const ALIVE = () => true;
const isAlive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};
const INFO: SlotInfo = { v: 1, kind: "mutation", command: "bun run check", startedAt: "2026-12-03T00:00:00.000Z", session: "work.jsonl" };

function withDir(body: (dir: string) => void | Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-slot-"));
	return Promise.resolve().then(() => body(dir)).finally(() => rmSync(dir, { recursive: true, force: true }));
}

function held(dir: string, name: string, pid: number): void {
	mkdirSync(join(dir, name), { recursive: true });
	writeFileSync(join(dir, name, "pid"), `${pid}\n`);
}

/** The incident state of bug 520: the slot folder keeps info.json, but a kill during the delete took its pid file. */
function leftover(dir: string, name: string, changedAt: number): void {
	mkdirSync(join(dir, name), { recursive: true });
	writeFileSync(join(dir, name, "info.json"), JSON.stringify(INFO));
	utimesSync(join(dir, name), changedAt / 1000, changedAt / 1000);
}

const LONG_AGO = Date.parse("2026-01-01T00:00:00.000Z");

/** Work 567c0b80: the end records a run left in `dir`, as the gateway reads them. */
function endsOf(dir: string): readonly HeavyEnd[] {
	return readHeavySlots(dir, () => false).ended;
}

function endFiles(dir: string): string[] {
	return readdirSync(dir).filter((name) => name.startsWith(".end-"));
}

/** The PIDs a test command wrote to `file` ("<shell> <background>"); the file must exist once the run has ended. */
function pidsIn(file: string): number[] {
	return readFileSync(file, "utf8").trim().split(" ").map(Number);
}

function deadPid(): number {
	return Bun.spawnSync(["true"]).pid;
}

async function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
	let timer: Timer | undefined;
	try {
		return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(what)), ms); })]);
	} finally {
		clearTimeout(timer);
	}
}

const PURE: readonly Guard<Modules>[] = [
	{ name: "publishes-one-complete-wait-record-then-retains-info-in-each-claimed-slot", run: ({ hs }) => withDir(async (dir) => {
		const first = hs.tryAcquire(dir, "test", 941, ALIVE);
		ok(first);
		let polls = 0;
		const slot = await hs.acquire(dir, "mutation", {
			pid: 942, alive: ALIVE, now: () => polls, notice: () => {},
			sleep: async () => {
				polls++;
				strictEqual(polls <= 2, true);
				deepStrictEqual(JSON.parse(readFileSync(join(dir, ".wait-942.json"), "utf8")), polls === 1 ? INFO : { ...INFO, command: "original publication" });
				strictEqual(existsSync(join(dir, ".wait-942.tmp")), false);
				if (polls === 1) {
					// The marker's publication time must not move on subsequent polls.
					const path = join(dir, ".wait-942.json");
					writeFileSync(path, JSON.stringify({ ...INFO, command: "original publication" }));
				} else first.release();
			},
		}, INFO);
		for (const name of slot.names) deepStrictEqual(JSON.parse(readFileSync(join(dir, name, "info.json"), "utf8")), INFO);
		deepStrictEqual(readHeavySlots(dir, ALIVE).holders, [{ pid: 942, kind: "mutation", slots: ["mutation-1", "total-1", "total-2"],
			command: INFO.command, startedAt: INFO.startedAt, session: INFO.session, root: null, claimedAt: null, deadline: null }]);
		strictEqual(existsSync(join(dir, ".wait-942.json")), false);
		strictEqual(polls, 2);
	}) },
	{ name: "cleans-the-wait-record-and-exclusive-lock-when-sleep-throws", run: ({ hs }) => withDir(async (dir) => {
		ok(hs.tryAcquire(dir, "test", 951, ALIVE));
		await rejects(hs.acquire(dir, "mutation", {
			pid: 952, alive: ALIVE, now: () => 0, notice: () => {},
			sleep: async () => {
				ok(existsSync(join(dir, ".wait-952.json")));
				throw new Error("injected sleep failure");
			},
		}, INFO), { message: "injected sleep failure" });
		deepStrictEqual(readdirSync(dir).sort(), ["test-1", "total-1"]);
	}) },
	{ name: "reaps-dead-wait-markers-of-any-pid-and-tolerates-one-removed-meanwhile", run: ({ hs }) => withDir((dir) => {
		for (const pid of [1061, 1062]) writeFileSync(join(dir, `.wait-${pid}.json`), "{}");
		const gone = (pid: number) => {
			if (pid === 1062) rmSync(join(dir, ".wait-1062.json"));
			return false;
		};
		deepStrictEqual(hs.reap(dir, gone), []);
		deepStrictEqual(readdirSync(dir), []);
	}) },
	{ name: "acquire-tolerates-its-wait-record-removed-by-someone-else", run: ({ hs }) => withDir(async (dir) => {
		const first = hs.tryAcquire(dir, "test", 1071, ALIVE)!;
		ok(hs.tryAcquire(dir, "test", 1072, ALIVE));
		const slot = await hs.acquire(dir, "test", {
			pid: 1073, alive: ALIVE, now: () => 0, notice: () => {},
			sleep: async () => {
				rmSync(join(dir, ".wait-1073.json"));
				first.release();
			},
		}, INFO);
		deepStrictEqual(slot.names, ["total-1", "test-1"]);
		deepStrictEqual(readdirSync(dir).sort(), ["test-1", "test-2", "total-1", "total-2"]);
	}) },
	{ name: "a-failed-mutation-wait-leaves-the-exclusive-lock-of-another-live-waiter", run: ({ hs }) => withDir(async (dir) => {
		held(dir, hs.EXCLUSIVE_WAIT, 1051);
		await rejects(hs.acquire(dir, "mutation", {
			pid: 1052, alive: ALIVE, now: () => 0, notice: () => {},
			sleep: async () => { throw new Error("injected sleep failure"); },
		}, INFO), { message: "injected sleep failure" });
		deepStrictEqual(readdirSync(dir), [hs.EXCLUSIVE_WAIT]);
		strictEqual(readFileSync(join(dir, hs.EXCLUSIVE_WAIT, "pid"), "utf8"), "1051\n");
	}) },
	{ name: "reaps-dead-wait-markers-but-keeps-live-markers-and-does-not-count-them-as-holders", run: ({ hs }) => withDir((dir) => {
		for (const pid of [961, 962]) for (const ext of ["json", "tmp"]) writeFileSync(join(dir, `.wait-${pid}.${ext}`), "{}");
		held(dir, "test-1", 962);
		held(dir, ".unknown-961", 961);
		deepStrictEqual(hs.reap(dir, (pid) => pid === 962), []);
		deepStrictEqual(readdirSync(dir).sort(), [".unknown-961", ".wait-962.json", ".wait-962.tmp", "test-1"]);
		deepStrictEqual(hs.holders(dir), [962]);
	}) },
	{ name: "liveness-check-sends-no-signal", run: ({ hs }) => withDir(async (dir) => {
		const fifo = join(dir, "release");
		Bun.spawnSync(["mkfifo", fifo]);
		const child = Bun.spawn(["bash", "-c", 'for s in HUP INT QUIT USR1 USR2 TERM ALRM; do trap "echo got-$s" $s; done; exec 3<>"$1"; echo ready; read -r x <&3; echo done', "_", fifo],
			{ stdin: "ignore", stdout: "pipe", stderr: "inherit" });
		try {
			const reader = child.stdout.getReader();
			const ready = await within(reader.read(), 10_000, "signal probe did not start");
			strictEqual(new TextDecoder().decode(ready.value).trim(), "ready");
			strictEqual(hs.isAlive(child.pid), true);
			writeFileSync(fifo, "go\n");
			let rest = "";
			for (;;) {
				const chunk = await within(reader.read(), 10_000, "signal probe did not finish");
				if (chunk.done) break;
				rest += new TextDecoder().decode(chunk.value);
			}
			strictEqual(rest.trim(), "done", "the liveness check sent a signal");
		} finally {
			child.kill("SIGKILL");
		}
	}) },
	{ name: "total-cap-makes-the-third-request-wait", run: ({ hs }) => withDir((dir) => {
		const a = hs.tryAcquire(dir, "test", 101, ALIVE);
		const b = hs.tryAcquire(dir, "test", 102, ALIVE);
		deepStrictEqual([a?.names, b?.names], [["total-1", "test-1"], ["total-2", "test-2"]]);
		strictEqual(hs.tryAcquire(dir, "android", 103, ALIVE), null);
		strictEqual(hs.tryAcquire(dir, "test", 104, ALIVE), null);
		deepStrictEqual(hs.holders(dir), [101, 102]);
		a!.release();
		deepStrictEqual(hs.tryAcquire(dir, "android", 103, ALIVE)?.names, ["total-1", "android-1"]);
		deepStrictEqual(hs.holders(dir), [102, 103]);
	}) },
	{ name: "mutation-runs-alone-on-every-total-slot", run: ({ hs }) => withDir((dir) => {
		deepStrictEqual([...hs.EXCLUSIVE_KINDS], ["mutation"]);
		const busy = hs.tryAcquire(dir, "test", 111, ALIVE)!;
		strictEqual(hs.tryAcquire(dir, "mutation", 112, ALIVE), null, "mutation started beside a test run");
		deepStrictEqual(readdirSync(dir).sort(), ["test-1", "total-1"], "a refused mutation kept a total slot");
		busy.release();
		const alone = hs.tryAcquire(dir, "mutation", 112, ALIVE)!;
		deepStrictEqual(alone.names, ["total-1", "total-2", "mutation-1"]);
		for (const kind of ["test", "android", "omo-check"] as const) strictEqual(hs.tryAcquire(dir, kind, 113, ALIVE), null, `${kind} started beside mutation`);
		deepStrictEqual(hs.holders(dir), [112]);
		alone.release();
		deepStrictEqual(readdirSync(dir), []);
	}) },
	{ name: "a-waiting-mutation-holds-back-new-commands", run: ({ hs }) => withDir(async (dir) => {
		const first = hs.tryAcquire(dir, "test", 121, ALIVE)!;
		let t = 0;
		const seen: (readonly string[] | null)[] = [];
		const slot = await hs.acquire(dir, "mutation", {
			pid: 122, alive: ALIVE, pollMs: 1000, now: () => t, notice: () => {},
			sleep: async (ms) => {
				t += ms;
				if (t === 1000) {
					strictEqual(readFileSync(join(dir, hs.EXCLUSIVE_WAIT, "pid"), "utf8"), "122\n");
					const late = hs.tryAcquire(dir, "test", 123, ALIVE);
					seen.push(late?.names ?? null);
					late?.release();
				}
				if (t === 3000) first.release();
				if (t > 60_000) throw new Error("mutation never started");
			},
		});
		deepStrictEqual(seen, [null], "a new test run started while mutation waited");
		deepStrictEqual(slot.names, ["total-1", "total-2", "mutation-1"]);
		strictEqual(t, 3000);
		deepStrictEqual(readdirSync(dir).sort(), ["mutation-1", "total-1", "total-2"], "the wait mark outlived the wait");
	}) },
	{ name: "a-dead-mutation-waiter-blocks-nothing", run: ({ hs }) => withDir((dir) => {
		held(dir, hs.EXCLUSIVE_WAIT, 131);
		strictEqual(hs.tryAcquire(dir, "test", 132, (pid) => pid === 131), null, "a live waiter let a new test start");
		deepStrictEqual(hs.tryAcquire(dir, "test", 132, (pid) => pid === 132)?.names, ["total-1", "test-1"]);
		strictEqual(existsSync(join(dir, hs.EXCLUSIVE_WAIT)), false);
	}) },
	{ name: "each-kind-keeps-its-own-cap", run: ({ hs }) => withDir((dir) => {
		deepStrictEqual({ ...hs.KIND_CAPS }, { android: 1, test: 2, mutation: 1, "omo-check": 1 });
		strictEqual(hs.TOTAL_CAP, 2);
		for (const kind of ["android", "omo-check"] as const) {
			const first = hs.tryAcquire(dir, kind, 201, ALIVE);
			deepStrictEqual(first?.names, ["total-1", `${kind}-1`], kind);
			strictEqual(hs.tryAcquire(dir, kind, 202, ALIVE), null, `second ${kind}`);
			deepStrictEqual(readdirSync(dir).sort(), ["total-1", `${kind}-1`].sort(), `${kind} left a total slot`);
			first!.release();
			deepStrictEqual(readdirSync(dir), [], `${kind} release`);
		}
	}) },
	{ name: "reclaims-only-slots-whose-owner-is-gone", run: ({ hs }) => withDir((dir) => {
		strictEqual(hs.isAlive(deadPid()), false);
		strictEqual(hs.isAlive(process.pid), true);
		strictEqual(hs.isAlive(1), true, "pid 1 answers EPERM and is alive");
		const alive = (pid: number) => pid === 302 || pid === 303;
		held(dir, "total-1", 301);
		held(dir, "test-1", 301);
		held(dir, "total-2", 302);
		mkdirSync(join(dir, ".claim-test-2-301"));
		mkdirSync(join(dir, ".claim-test-2-302"));
		deepStrictEqual(hs.reap(dir, alive), [301, 301]);
		deepStrictEqual(readdirSync(dir).sort(), [".claim-test-2-302", "total-2"]);
		deepStrictEqual(hs.tryAcquire(dir, "test", 303, alive)?.names, ["total-1", "test-1"]);
		deepStrictEqual(hs.holders(dir), [302, 303]);
		deepStrictEqual(hs.reap(join(dir, "missing"), alive), []);
	}) },
	{ name: "a-live-reap-guard-blocks-reclaim-and-a-dead-one-does-not", run: ({ hs }) => withDir((dir) => {
		const alive = (pid: number) => pid === 402;
		held(dir, "total-1", 401);
		held(dir, ".reap-total-1", 402);
		deepStrictEqual(hs.reap(dir, alive), []);
		ok(existsSync(join(dir, "total-1")), "slot reclaimed under a live guard");
		held(dir, ".reap-total-1", 403);
		deepStrictEqual(hs.reap(dir, alive), [401]);
		deepStrictEqual(readdirSync(dir), []);
	}) },
	{ name: "bypass-only-for-slots-off-or-ci-true", run: ({ hs }) => {
		strictEqual(hs.isBypassed({ ZGW_HEAVY_SLOTS: "off" }), true);
		strictEqual(hs.isBypassed({ CI: "true" }), true);
		strictEqual(hs.isBypassed({}), false);
		strictEqual(hs.isBypassed({ CI: "false", ZGW_HEAVY_SLOTS: "on" }), false);
	} },
	{ name: "parses-run-kind-and-command", run: ({ hs }) => {
		const limit = { limitMs: HEAVY_LIMIT_MS.test };
		deepStrictEqual(hs.parseArgs(["run", "test", "--", "bun", "--", "x"]), { kind: "test", command: ["bun", "--", "x"], clean: false, ...limit });
		deepStrictEqual(hs.parseArgs(["run", "omo-check", "bun", "test"]), { kind: "omo-check", command: ["bun", "test"], clean: false, limitMs: HEAVY_LIMIT_MS["omo-check"] });
		// Bug 558: the clean environment option comes before the command, with or without `--`.
		deepStrictEqual(hs.parseArgs(["run", "test", "--clean-env", "--", "bun", "--clean-env"]), { kind: "test", command: ["bun", "--clean-env"], clean: true, ...limit });
		deepStrictEqual(hs.parseArgs(["run", "mutation", "--clean-env", "bun"]), { kind: "mutation", command: ["bun"], clean: true, limitMs: HEAVY_LIMIT_MS.mutation });
		for (const args of [["run", "total", "--", "x"], ["run", "test", "--"], ["run", "test"], ["go", "test", "--", "x"], [], ["run", "test", "--clean-env"],
			["run", "test", "--clean-env", "--"]]) {
			ok("error" in hs.parseArgs(args), JSON.stringify(args));
		}
		const unknown = hs.parseArgs(["run", "gpu", "--", "x"]);
		ok("error" in unknown && unknown.error.includes("gpu"), "the error names the unknown kind");
		strictEqual(hs.isKind("toString"), false);
		strictEqual(hs.isKind("android"), true);
	} },
	// Work 567c0b80: a per-run limit in minutes, in any order with --clean-env before the command.
	{ name: "parses-a-limit-in-minutes-and-the-clean-option-in-any-order", run: ({ hs }) => {
		deepStrictEqual(hs.parseArgs(["run", "test", "--limit", "150", "--clean-env", "--", "bun", "run", "test:all"]),
			{ kind: "test", command: ["bun", "run", "test:all"], clean: true, limitMs: 9_000_000 });
		deepStrictEqual(hs.parseArgs(["run", "android", "--clean-env", "--limit", "0.02", "x", "--limit", "3"]),
			{ kind: "android", command: ["x", "--limit", "3"], clean: true, limitMs: 1_200 });
		deepStrictEqual(hs.parseArgs(["run", "mutation", "--limit", "1", "bun"]), { kind: "mutation", command: ["bun"], clean: false, limitMs: 60_000 });
		for (const value of ["0", "-1", "abc", "", "1e3", "0x10", "2m", "--", "0.000001"]) {
			const parsed = hs.parseArgs(["run", "test", "--limit", value, "--", "x"]);
			ok("error" in parsed && parsed.error.includes("사용법") && parsed.error.includes("--limit") && parsed.error.includes(`(0보다 큰 분 단위 숫자): ${value}\n`), `--limit ${JSON.stringify(value)}`);
		}
		// The longest delay setTimeout keeps is 2^31 - 1 ms; the shortest limit is 1 ms.
		deepStrictEqual(hs.parseArgs(["run", "test", "--limit", "35791.394116666667", "x"]), { kind: "test", command: ["x"], clean: false, limitMs: 2 ** 31 - 1 });
		ok("error" in hs.parseArgs(["run", "test", "--limit", "35791.39413334", "x"]), "a limit past the timer range");
		deepStrictEqual(hs.parseArgs(["run", "test", "--limit", "0.0000167", "x"]), { kind: "test", command: ["x"], clean: false, limitMs: 1 });
		deepStrictEqual(hs.parseArgs(["run", "test", "--limit", ".5", "x"]), { kind: "test", command: ["x"], clean: false, limitMs: 30_000 });
		ok("error" in hs.parseArgs(["run", "test", "--limit"]), "a missing limit value");
		ok("error" in hs.parseArgs(["run", "test", "--limit", "5", "--"]), "a limit without a command");
	} },
	{ name: "claims-carry-a-run-record-whose-deadline-starts-at-the-claim-beside-an-unchanged-info-record", run: ({ hs }) => withDir(async (dir) => {
		const first = hs.tryAcquire(dir, "test", 1101, ALIVE)!;
		ok(hs.tryAcquire(dir, "test", 1102, ALIVE));
		deepStrictEqual(readdirSync(join(dir, "test-1")), ["pid"], "a claim without a limit wrote a run record");
		let t = 5_000;
		const slot = await hs.acquire(dir, "test", {
			pid: 1103, alive: ALIVE, now: () => t, notice: () => {},
			sleep: async () => {
				t += 1_000;
				if (t === 7_000) first.release();
				if (t > 60_000) throw new Error("acquire did not return after the slot was released");
			},
		}, INFO, 60_000);
		deepStrictEqual(slot.names, ["total-1", "test-1"]);
		for (const name of slot.names) {
			deepStrictEqual(JSON.parse(readFileSync(join(dir, name, "run.json"), "utf8")), { v: 1, limitMs: 60_000, deadline: new Date(67_000).toISOString() }, name);
			deepStrictEqual(JSON.parse(readFileSync(join(dir, name, "info.json"), "utf8")), INFO, name);
		}
		strictEqual(readHeavySlots(dir, ALIVE).holders.find(({ pid }) => pid === 1103)?.deadline, new Date(67_000).toISOString());
	}) },
	{ name: "reap-removes-end-records-past-the-keep-time-and-temp-records-of-dead-writers", run: ({ hs }) => withDir((dir) => {
		const now = LONG_AGO + 2 * END_KEEP_MS;
		const record = (endedAt: number) => JSON.stringify({ ...INFO, endedAt: new Date(endedAt).toISOString(), exitCode: 0, signal: null, timedOut: false, limitMs: 1 });
		const write = (name: string, text: string, mtime = now) => {
			writeFileSync(join(dir, name), text);
			utimesSync(join(dir, name), mtime / 1000, mtime / 1000);
		};
		write(".end-1-11.json", record(now - END_KEEP_MS));
		write(".end-1-12.json", record(now - END_KEEP_MS - 1), now);
		write(".end-1-13.json", "{", now - END_KEEP_MS - 1);
		write(".end-1-14.json", "{", now - END_KEEP_MS);
		write(".end-1-15.tmp", "{");
		write(".end-1-16.tmp", "{");
		write(".end-1-27.tmp", "{");
		// Another run's reap can take a temp record between this one's check and its removal, or a record between the listing and the read.
		write(".end-1-17.tmp", "{");
		symlinkSync(join(dir, "gone"), join(dir, ".end-1-18.json"));
		deepStrictEqual(hs.reap(dir, (pid) => {
			if (pid === 17) rmSync(join(dir, ".end-1-17.tmp"));
			return pid === 16;
		}, now), []);
		deepStrictEqual(readdirSync(dir).sort(), [".end-1-11.json", ".end-1-14.json", ".end-1-16.tmp", ".end-1-18.json"]);
	}) },
	{ name: "pins-the-kill-grace-and-the-stop-signals-and-names-kind-and-limit-in-the-limit-line", run: ({ hs }) => {
		strictEqual(hs.KILL_GRACE_MS, 10_000);
		deepStrictEqual([...hs.STOP_SIGNALS], ["SIGINT", "SIGTERM", "SIGHUP", "SIGALRM"]);
		const line = hs.limitLine("android", 1_200);
		ok(line.includes("android") && line.includes("0.02분") && line.includes("멈췄"), line);
		ok(hs.limitLine("test", 5_400_000).includes("90분"), hs.limitLine("test", 5_400_000));
		ok(hs.limitLine("test", 1_000).includes("한도 0.02분"), hs.limitLine("test", 1_000));
	} },
	{ name: "waits-with-a-notice-every-10-seconds", run: ({ hs }) => withDir(async (dir) => {
		const first = hs.tryAcquire(dir, "test", 501, ALIVE)!;
		hs.tryAcquire(dir, "android", 502, ALIVE);
		let t = 0;
		const notices: [number, string][] = [];
		const slot = await hs.acquire(dir, "test", {
			pid: 503, alive: ALIVE, pollMs: 1000, now: () => t,
			sleep: async (ms) => {
				t += ms;
				if (t === 25_000) first.release();
				if (t > 100_000) throw new Error("acquire did not return after the slot was released");
			},
			notice: (line) => notices.push([t, line]),
		});
		strictEqual(hs.NOTICE_MS, 10_000);
		const line = "슬롯 대기: test (사용 중: 501, 502)";
		deepStrictEqual(notices, [[0, line], [10_000, line], [20_000, line]]);
		deepStrictEqual(slot.names, ["total-1", "test-1"]);
		strictEqual(t, 25_000);
	}) },
	{ name: "release-removes-only-its-own-slots-once", run: ({ hs }) => withDir((dir) => {
		const a = hs.tryAcquire(dir, "test", 601, ALIVE)!;
		a.release();
		const b = hs.tryAcquire(dir, "test", 601, ALIVE)!;
		a.release();
		deepStrictEqual(readdirSync(dir).sort(), ["test-1", "total-1"], "a second release removed a newer slot");
		writeFileSync(join(dir, "total-1", "pid"), "602\n");
		b.release();
		deepStrictEqual(readdirSync(dir), ["total-1"]);
		deepStrictEqual(hs.holders(dir), [602]);
	}) },
	{ name: "claim-is-exclusive-and-leaves-no-temp", run: ({ hs }) => withDir((dir) => {
		held(dir, ".claim-x-701", 701);
		strictEqual(hs.claim(dir, "x", 701), true, "a leftover claim directory of the same pid blocked the claim");
		strictEqual(hs.claim(dir, "x", 702), false);
		strictEqual(readFileSync(join(dir, "x", "pid"), "utf8"), "701\n");
		deepStrictEqual(readdirSync(dir), ["x"]);
	}) },
	{ name: "holders-ignore-temp-and-bad-pid-files", run: ({ hs }) => withDir((dir) => {
		held(dir, "total-2", 802);
		held(dir, "test-1", 801);
		held(dir, "total-1", 801);
		held(dir, ".claim-test-2-803", 803);
		held(dir, "android-1", 0);
		writeFileSync(join(dir, "android-1", "pid"), "0\n");
		held(dir, "mutation-1", 1);
		writeFileSync(join(dir, "mutation-1", "pid"), "abc\n");
		mkdirSync(join(dir, "omo-check-1"));
		held(dir, "test-2", 1);
		deepStrictEqual(hs.holders(dir), [1, 801, 802]);
		deepStrictEqual(hs.holders(join(dir, "missing")), []);
	}) },
	{ name: "slot-dir-follows-the-runtime-home", run: ({ hs }) => {
		strictEqual(hs.slotDir({ ZIGMINI_HOME: "/z", ZGW_HOME: "/x/home", HOME: "/h" }), "/z/heavy-slots");
		strictEqual(hs.slotDir({ ZGW_HOME: "/x/home", HOME: "/h" }), "/x/home/heavy-slots");
		strictEqual(hs.slotDir({ ZIGMINI_HOME: "", ZGW_HOME: "", HOME: "/h" }), "/h/.zigmini/heavy-slots");
	} },
	{ name: "needs-a-slot-unless-bypassed-or-already-inside-one-of-the-kind", run: ({ hs }) => {
		strictEqual(hs.needsSlot({}, "omo-check"), true);
		strictEqual(hs.needsSlot({ ZGW_HEAVY_SLOT: "omo-check" }, "omo-check"), false);
		strictEqual(hs.needsSlot({ ZGW_HEAVY_SLOT: "test" }, "omo-check"), true);
		strictEqual(hs.needsSlot({ CI: "true" }, "android"), false);
		strictEqual(hs.needsSlot({ ZGW_HEAVY_SLOTS: "off" }, "test"), false);
		strictEqual(hs.needsSlot({ ZGW_HEAVY_SLOT: "mutation" }, "android"), false, "a build inside a mutation run would wait for its own slots");
		strictEqual(hs.needsSlot({ ZGW_HEAVY_SLOT: "toString" }, "android"), true);
		strictEqual(hs.isExclusive("mutation"), true);
		strictEqual(hs.isExclusive("test"), false);
	} },
	{ name: "bug-608-only-an-exclusive-kind-inside-the-slot-of-another-kind-is-refused", run: ({ hs }) => {
		for (const outer of ["android", "test", "omo-check"] as const) strictEqual(hs.nestedExclusive({ ZGW_HEAVY_SLOT: outer }, "mutation"), outer, outer);
		strictEqual(hs.nestedExclusive({ ZGW_HEAVY_SLOT: "mutation" }, "mutation"), null, "the same kind reuses the outer slot");
		strictEqual(hs.nestedExclusive({ ZGW_HEAVY_SLOT: "mutation" }, "android"), null, "bug 461: a build inside a mutation run");
		strictEqual(hs.nestedExclusive({ ZGW_HEAVY_SLOT: "test" }, "android"), null, "a non-exclusive kind waits for a free total slot");
		strictEqual(hs.nestedExclusive({}, "mutation"), null);
		strictEqual(hs.nestedExclusive({ ZGW_HEAVY_SLOT: "toString" }, "mutation"), null);
		strictEqual(hs.nestedExclusive({ ZGW_HEAVY_SLOT: "android", CI: "true" }, "mutation"), null);
		strictEqual(hs.nestedExclusive({ ZGW_HEAVY_SLOT: "android", ZGW_HEAVY_SLOTS: "off" }, "mutation"), null);
		const line = hs.nestedLine("omo-check", "mutation", ["bash", "android/build.sh", "mutation", "1"]);
		ok(line.includes("omo-check") && line.includes("버그 608") && line.includes("bun run heavy mutation -- bash android/build.sh mutation 1"), line);
	} },
	{ name: "reap-tolerates-paths-removed-while-it-checks-owners", run: ({ hs }) => withDir((dir) => {
		held(dir, ".claim-test-1-901", 901);
		held(dir, "total-1", 903);
		held(dir, ".reap-total-1", 902);
		const gone = (pid: number) => {
			if (pid === 901) rmSync(join(dir, ".claim-test-1-901"), { recursive: true, force: true });
			if (pid === 902) rmSync(join(dir, ".reap-total-1"), { recursive: true, force: true });
			return false;
		};
		deepStrictEqual(hs.reap(dir, gone), [903]);
		deepStrictEqual(readdirSync(dir), []);
	}) },
	{ name: "bug-520-a-waiting-mutation-reclaims-a-slot-folder-left-without-its-pid", run: ({ hs }) => withDir((dir) => {
		leftover(dir, "total-1", LONG_AGO);
		const slot = hs.tryAcquire(dir, "mutation", 1001, ALIVE, INFO);
		deepStrictEqual(slot?.names, ["total-1", "total-2", "mutation-1"], "the leftover kept the mutation waiting");
		strictEqual(readFileSync(join(dir, "total-1", "pid"), "utf8"), "1001\n");
		slot!.release();
		deepStrictEqual(readdirSync(dir), []);
	}) },
	{ name: "bug-520-reclaims-a-leftover-only-after-it-stayed-unchanged-for-leftover-ms", run: ({ hs }) => withDir((dir) => {
		strictEqual(hs.LEFTOVER_MS, 10_000);
		leftover(dir, "total-1", LONG_AGO);
		deepStrictEqual(hs.reap(dir, ALIVE, LONG_AGO + hs.LEFTOVER_MS - 1), []);
		deepStrictEqual(readdirSync(dir), ["total-1"], "a folder that changed just now was reclaimed");
		deepStrictEqual(hs.reap(dir, ALIVE, LONG_AGO + hs.LEFTOVER_MS), [], "a leftover has no owner to report");
		deepStrictEqual(readdirSync(dir), [], "the leftover or its private copy stayed");
	}) },
	// Work 63902443 (bug 607 sweep): only a folder the reader can list can be a leftover; anything else is left alone.
	{ name: "bug-520-keeps-a-pidless-slot-name-that-is-not-a-folder", run: ({ hs }) => withDir((dir) => {
		writeFileSync(join(dir, "total-1"), "not a slot\n");
		utimesSync(join(dir, "total-1"), LONG_AGO / 1000, LONG_AGO / 1000);
		deepStrictEqual(hs.reap(dir, ALIVE, LONG_AGO + 3_600_000), []);
		deepStrictEqual(readdirSync(dir), ["total-1"], "a file in the slot folder was reclaimed as a leftover");
	}) },
	{ name: "bug-520-keeps-an-empty-pidless-folder-because-a-claim-renames-over-it", run: ({ hs }) => withDir((dir) => {
		mkdirSync(join(dir, "total-1"));
		utimesSync(join(dir, "total-1"), LONG_AGO / 1000, LONG_AGO / 1000);
		deepStrictEqual(hs.reap(dir, ALIVE, LONG_AGO + 3_600_000), []);
		deepStrictEqual(readdirSync(dir), ["total-1"], "an empty folder, which a claim can take at any moment, was reclaimed");
		strictEqual(hs.claim(dir, "total-1", 1011), true, "a claim did not rename over an empty folder");
		strictEqual(readFileSync(join(dir, "total-1", "pid"), "utf8"), "1011\n");
		leftover(dir, "total-2", Date.now());
		strictEqual(hs.claim(dir, "total-2", 1012), false, "a claim replaced a folder that still has files");
		deepStrictEqual(readdirSync(join(dir, "total-2")), ["info.json"]);
	}) },
	{ name: "bug-520-a-private-folder-of-a-dead-releaser-is-reclaimed-and-a-live-one-is-kept", run: ({ hs }) => withDir((dir) => {
		const dead = deadPid();
		leftover(dir, `.gone-total-1-${dead}`, Date.now());
		leftover(dir, ".gone-total-2-1021", Date.now());
		deepStrictEqual(hs.reap(dir, (pid) => pid === 1021), []);
		deepStrictEqual(readdirSync(dir), [".gone-total-2-1021"]);
	}) },
	{ name: "bug-520-release-clears-a-private-folder-left-by-an-earlier-process-with-the-same-pid", run: ({ hs }) => withDir((dir) => {
		leftover(dir, ".gone-total-1-1031", Date.now());
		const slot = hs.tryAcquire(dir, "test", 1031, ALIVE)!;
		deepStrictEqual(readdirSync(dir).sort(), [".gone-total-1-1031", "test-1", "total-1"]);
		slot.release();
		deepStrictEqual(readdirSync(dir), []);
	}) },
	{ name: "bug-520-reap-keeps-a-slot-claimed-again-between-its-check-and-its-guard", run: ({ hs }) => withDir((dir) => {
		held(dir, "total-1", 1041);
		const alive = (pid: number) => {
			if (pid === 1041) writeFileSync(join(dir, "total-1", "pid"), "1042\n");
			return pid === 1042;
		};
		deepStrictEqual(hs.reap(dir, alive), []);
		deepStrictEqual(readdirSync(dir), ["total-1"]);
		deepStrictEqual(hs.holders(dir), [1042]);
	}) },
	{ name: "exit-status-keeps-codes-and-signals", run: ({ hs }) => {
		strictEqual(hs.exitStatus(0, null), 0);
		strictEqual(hs.exitStatus(3, null), 3);
		strictEqual(hs.exitStatus(null, "SIGKILL"), 137);
		strictEqual(hs.exitStatus(null, "SIGTERM"), 143);
		strictEqual(hs.exitStatus(null, null), 128);
		strictEqual(hs.exitStatus(null, "NOPE"), 128);
	} },
];

const PROCESS: readonly Guard<Modules>[] = [
	{ name: "runs-the-command-inside-a-slot-and-keeps-its-exit-code", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const out = join(dir, "out");
		const code = await within(hs.runHeavy("test", ["sh", "-c", 'ls "$D" > "$OUT"; echo "slot=$ZGW_HEAVY_SLOT" >> "$OUT"; exit 7'], {
			env: { PATH: process.env.PATH, D: slots, OUT: out }, dir: slots,
		}), 10_000, "runHeavy did not finish");
		strictEqual(code, 7);
		deepStrictEqual(readFileSync(out, "utf8").trim().split("\n"), ["test-1", "total-1", "slot=test"]);
		deepStrictEqual(readdirSync(slots), endFiles(slots), "the run left a slot");
		deepStrictEqual(endsOf(slots).map(({ exitCode }) => exitCode), [7]);
	}) },
	{ name: "runHeavy records the invocation environment and injected start time before spawning", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const out = join(dir, "out");
		strictEqual(await hs.runHeavy("test", ["sh", "-c", 'cat "$INFO" > "$OUT"'], {
			env: { PATH: process.env.PATH, INFO: join(slots, "test-1", "info.json"), OUT: out, PI_SESSION_FILE: join(dir, "test.jsonl") },
			dir: slots, now: () => 0,
		}), 0);
		deepStrictEqual(JSON.parse(readFileSync(out, "utf8")), {
			v: 1, kind: "test", command: 'sh -c cat "$INFO" > "$OUT"', startedAt: "1970-01-01T00:00:00.000Z", session: "test.jsonl",
		});
	}) },
	{ name: "bug 558: clean-env records the caller's session, then runs the command in the bug 97 minimal environment", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const out = join(dir, "out");
		const session = join(dir, "work.jsonl");
		writeFileSync(session, `${JSON.stringify({ type: "session", id: "w1" })}\n`);
		const caller = {
			HOME: dir, PATH: process.env.PATH, USER: "qa", LOGNAME: "qa", SHELL: "/bin/sh", TMPDIR: dir, LANG: "C", PI_SESSION_FILE: session,
			ZGW_HOME: join(dir, "leak"), ZIGMINI_HOME: join(dir, "leak"), ZGW_PORT: "1", OUT: out,
		};
		deepStrictEqual(hs.cleanEnv(caller), { HOME: dir, PATH: process.env.PATH, USER: "qa", LOGNAME: "qa", SHELL: "/bin/sh", TMPDIR: dir, LANG: "en_US.UTF-8" });
		deepStrictEqual(hs.cleanEnv({}), { LANG: "en_US.UTF-8" });
		const info = join(slots, "test-1", "info.json");
		strictEqual(await within(hs.runHeavy("test", ["sh", "-c", `{ env | sort; cat "${info}"; } > "${out}"`], { env: caller, dir: slots, clean: true }),
			10_000, "clean runHeavy did not finish"), 0);
		const [envText = "", infoText = ""] = readFileSync(out, "utf8").split(/\n(?=\{)/);
		const lines = envText.trim().split("\n");
		const seen = lines.map((line) => line.slice(0, line.indexOf("="))).filter((key) => !["PWD", "SHLVL", "_", "OLDPWD"].includes(key));
		// Todo 30: under bun test the spawn guard (test/preload.ts, guardSpawn) hands every child the test process's own empty Tailscale
		// root; a run without the preload (the mutation child) adds nothing. The key may appear only with that exact value.
		deepStrictEqual(seen.filter((key) => key !== "ZGW_TAILSCALE_ROOT"), ["HOME", "LANG", "LOGNAME", "PATH", "SHELL", "TMPDIR", "USER", "ZGW_HEAVY_SLOT"]);
		if (seen.includes("ZGW_TAILSCALE_ROOT")) ok(lines.includes(`ZGW_TAILSCALE_ROOT=${process.env.ZGW_TAILSCALE_ROOT}`), envText);
		ok(lines.includes("ZGW_HEAVY_SLOT=test") && lines.includes("LANG=en_US.UTF-8") && lines.includes("USER=qa"), envText);
		strictEqual(JSON.parse(infoText).session, "work.jsonl");
		const plain = join(dir, "plain");
		strictEqual(await within(hs.runHeavy("test", ["sh", "-c", `env > "${plain}"`], { env: caller, dir: slots }), 10_000, "plain runHeavy did not finish"), 0);
		ok(readFileSync(plain, "utf8").includes("ZGW_PORT=1\n"), "without the option the caller environment passes through");
	}) },
	{ name: "bypass-runs-without-touching-the-slot-dir", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const bypasses: Record<string, string>[] = [{ CI: "true" }, { ZGW_HEAVY_SLOTS: "off" }, { ZGW_HEAVY_SLOT: "android" }];
		for (const env of bypasses) {
			held(slots, "total-1", process.pid);
			held(slots, "total-2", process.pid);
			const code = await within(hs.runHeavy("android", ["sh", "-c", "exit 4"], { env: { PATH: process.env.PATH, ...env }, dir: join(dir, "other") }),
				10_000, `bypass ${JSON.stringify(env)} waited`);
			strictEqual(code, 4);
			strictEqual(existsSync(join(dir, "other")), false);
		}
	}) },
	{ name: "bug-608-runHeavy-refuses-an-exclusive-kind-inside-another-slot-without-waiting", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const ran = join(dir, "ran");
		const command = ["sh", "-c", `touch "${ran}"`];
		for (const outer of ["android", "test", "omo-check"] as const) {
			held(slots, "total-1", 1081);
			held(slots, `${outer}-1`, 1081);
			const notices: string[] = [];
			const code = await hs.runHeavy("mutation", command, {
				env: { PATH: process.env.PATH, ZGW_HEAVY_SLOT: outer }, dir: slots, pid: 1082, alive: ALIVE, now: () => 0,
				notice: (line) => notices.push(line),
				sleep: async () => { throw new Error(`bug 608: mutation waited inside the ${outer} slot that its own caller holds`); },
			});
			strictEqual(code, 2, outer);
			strictEqual(existsSync(ran), false, `${outer}: the refused command ran`);
			deepStrictEqual(readdirSync(slots).sort(), [`${outer}-1`, "total-1"].sort(), `${outer}: the refusal changed the slot folder`);
			strictEqual(notices.length, 1, outer);
			ok(notices[0]!.includes(outer) && notices[0]!.includes(`bun run heavy mutation -- sh -c touch "${ran}"`), notices.join("\n"));
			rmSync(slots, { recursive: true });
		}
		strictEqual(await within(hs.runHeavy("mutation", command, { env: { PATH: process.env.PATH, ZGW_HEAVY_SLOT: "mutation" }, dir: slots }),
			10_000, "mutation inside mutation waited"), 0);
		ok(existsSync(ran), "a mutation command inside a mutation slot did not run");
		strictEqual(existsSync(slots), false);
	}) },
	// Work 567c0b80: a signal stops the command's whole group, leaves an end record and releases the slot.
	{ name: "sigterm-sigint-and-sighup-stop-the-command-group-record-the-end-and-release-the-slot", run: ({ script }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		for (const [signal, expected] of [["SIGTERM", 143], ["SIGINT", 130], ["SIGHUP", 129]] as const) {
			const runner = Bun.spawn(["bun", script, "run", "test", "--", "sh", "-c", 'echo "started $$"; exec sleep 30'], {
				env: { PATH: process.env.PATH, HOME: dir, ZGW_HOME: dir }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			});
			let child = 0;
			try {
				const reader = runner.stdout.getReader();
				const first = await within(reader.read(), 10_000, `${signal}: child did not start`);
				const started = /started (\d+)/.exec(new TextDecoder().decode(first.value));
				ok(started, signal);
				child = Number(started[1]);
				deepStrictEqual(readdirSync(slots).filter((name) => !name.startsWith(".end-")).sort(), ["test-1", "total-1"]);
				runner.kill(signal);
				strictEqual(await within(runner.exited, 15_000, `${signal}: runner did not exit`), expected, signal);
				strictEqual(isAlive(child), false, `${signal}: the command outlived the runner`);
				deepStrictEqual(readdirSync(slots).filter((name) => !name.startsWith(".end-")), [], `${signal} left a slot`);
				const end = endsOf(slots).find(({ pid }) => pid === runner.pid);
				deepStrictEqual(end && { kind: end.kind, exitCode: end.exitCode, signal: end.signal, timedOut: end.timedOut, limitMs: end.limitMs },
					{ kind: "test", exitCode: null, signal, timedOut: false, limitMs: HEAVY_LIMIT_MS.test }, signal);
			} finally {
				runner.kill("SIGKILL");
				if (child > 0 && isAlive(child)) process.kill(child, "SIGKILL");
			}
		}
	}) },
	{ name: "a-perl-alarm-around-the-cli-stops-the-command-and-records-a-timeout", run: ({ script }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		const runner = Bun.spawn(["/usr/bin/perl", "-e", "alarm shift; exec @ARGV", "1", "bun", script, "run", "test", "--limit", "1", "--",
			"sh", "-c", 'echo "started $$"; exec sleep 30'], { env: { PATH: process.env.PATH, HOME: dir, ZGW_HOME: dir }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const out = new Response(runner.stdout).text();
		try {
			strictEqual(await within(runner.exited, 15_000, "the alarmed runner did not exit"), 142);
			const started = /started (\d+)/.exec(await out);
			ok(started, "the command did not start before the alarm");
			strictEqual(isAlive(Number(started[1])), false, "the command outlived the alarm");
			deepStrictEqual(readdirSync(slots).filter((name) => !name.startsWith(".end-")), [], "the alarm left a slot");
			const [end, ...more] = endsOf(slots);
			deepStrictEqual(end && { pid: end.pid, exitCode: end.exitCode, signal: end.signal, timedOut: end.timedOut, limitMs: end.limitMs },
				{ pid: runner.pid, exitCode: null, signal: "SIGALRM", timedOut: true, limitMs: 60_000 });
			deepStrictEqual(more, []);
		} finally {
			runner.kill("SIGKILL");
		}
	}) },
	{ name: "a-normal-end-leaves-an-end-record-with-the-exit-code-and-a-run-record-while-it-runs", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const out = join(dir, "out");
		const session = join(dir, "work.jsonl");
		const before = Date.now();
		strictEqual(await within(hs.runHeavy("test", ["sh", "-c", `cat "${join(slots, "test-1", "run.json")}" > "${out}"; exit 7`], {
			env: { PATH: process.env.PATH, PI_SESSION_FILE: session }, dir: slots, limitMs: 60_000,
		}), 10_000, "runHeavy did not finish"), 7);
		const after = Date.now();
		const run = JSON.parse(readFileSync(out, "utf8"));
		deepStrictEqual(Object.keys(run), ["v", "limitMs", "deadline"]);
		strictEqual(run.limitMs, 60_000);
		ok(Date.parse(run.deadline) >= before + 60_000 && Date.parse(run.deadline) <= after + 60_000, run.deadline);
		const [file, ...others] = endFiles(slots);
		deepStrictEqual(readdirSync(slots), [file], "the slot or a temp file stayed");
		deepStrictEqual(others, []);
		const [end] = endsOf(slots);
		ok(end, "no readable end record");
		strictEqual(file, `.end-${Date.parse(end.startedAt)}-${process.pid}.json`);
		deepStrictEqual({ ...end, startedAt: "", endedAt: "" }, { pid: process.pid, kind: "test", command: end.command, startedAt: "", session: "work.jsonl", root: null,
			endedAt: "", exitCode: 7, signal: null, timedOut: false, limitMs: 60_000 });
		ok(Date.parse(end.startedAt) >= before && Date.parse(end.endedAt) >= Date.parse(end.startedAt) && Date.parse(end.endedAt) <= after, JSON.stringify(end));
		deepStrictEqual(Object.keys(JSON.parse(readFileSync(join(slots, file!), "utf8"))),
			["v", "kind", "command", "startedAt", "session", "endedAt", "exitCode", "signal", "timedOut", "limitMs"]);
	}) },
	{ name: "the-limit-stops-the-whole-command-group-records-a-timeout-and-releases-the-slot", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const pids = join(dir, "pids");
		const notices: string[] = [];
		strictEqual(await within(hs.runHeavy("android", ["sh", "-c", `sleep 30 & echo "$$ $!" > "${pids}"; wait`], {
			env: { PATH: process.env.PATH }, dir: slots, limitMs: 1_000, notice: (line) => notices.push(line),
		}), 15_000, "the limit did not stop the run"), 124);
		for (const pid of pidsIn(pids)) strictEqual(isAlive(pid), false, `pid ${pid} of the command group outlived the limit`);
		deepStrictEqual(notices, [hs.limitLine("android", 1_000)]);
		deepStrictEqual(readdirSync(slots).filter((name) => !name.startsWith(".end-")), [], "the limit left a slot");
		const [end, ...more] = endsOf(slots);
		deepStrictEqual(end && { kind: end.kind, exitCode: end.exitCode, signal: end.signal, timedOut: end.timedOut, limitMs: end.limitMs },
			{ kind: "android", exitCode: null, signal: null, timedOut: true, limitMs: 1_000 });
		deepStrictEqual(more, []);
	}) },
	{ name: "stopping-a-group-that-already-ended-is-quick-and-not-an-error", run: ({ hs }) => withDir(async () => {
		await within(hs.stopGroup(deadPid(), 5_000), 2_000, "stopping an ended group waited for the grace or the kill wait");
	}) },
	{ name: "a-stop-signal-that-cannot-be-sent-is-an-error-not-a-stopped-group", run: async ({ hs }) => {
		const kill = process.kill;
		const pid = deadPid();
		process.kill = (() => { throw Object.assign(new Error("signal denied"), { code: "EPERM" }); }) as typeof process.kill;
		try {
			await rejects(within(hs.stopGroup(pid, 10), 2_000, "a denied signal was swallowed"), /signal denied/);
		} finally {
			process.kill = kill;
		}
	} },
	{ name: "a-group-this-user-may-not-signal-counts-as-alive-so-it-still-gets-the-kill", run: async ({ hs }) => {
		const kill = process.kill;
		const sent: unknown[] = [];
		process.kill = ((_pid: number, signal: unknown) => {
			if (signal !== 0) { sent.push(signal); return true; }
			throw Object.assign(new Error("probe"), { code: sent.includes("SIGKILL") ? "ESRCH" : "EPERM" });
		}) as typeof process.kill;
		try {
			await within(hs.stopGroup(4_001, 10), 5_000, "the group was not stopped");
		} finally {
			process.kill = kill;
		}
		deepStrictEqual(sent, ["SIGTERM", "SIGKILL"]);
	} },
	{ name: "a-command-that-cannot-start-leaves-an-end-record-that-is-no-timeout-and-no-slot", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		await rejects(hs.runHeavy("test", [join(dir, "no-such-command")], { env: { PATH: process.env.PATH }, dir: slots }));
		deepStrictEqual(endsOf(slots).map(({ exitCode, signal, timedOut }) => ({ exitCode, signal, timedOut })), [{ exitCode: null, signal: null, timedOut: false }]);
		deepStrictEqual(readdirSync(slots), endFiles(slots));
	}) },
	{ name: "after-the-grace-a-command-group-that-ignores-sigterm-is-killed", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const pids = join(dir, "pids");
		const started = Date.now();
		strictEqual(await within(hs.runHeavy("test", ["sh", "-c", `trap "" TERM; sleep 30 & echo "$$ $!" > "${pids}"; wait`], {
			env: { PATH: process.env.PATH }, dir: slots, limitMs: 1_000, graceMs: 300, notice: () => {},
		}), 15_000, "the grace kill did not end the run"), 124);
		ok(Date.now() - started >= 1_300, "the group was killed before the grace ended");
		for (const pid of pidsIn(pids)) strictEqual(isAlive(pid), false, `pid ${pid} ignored SIGTERM and outlived the grace`);
		deepStrictEqual(endsOf(slots).map(({ timedOut }) => timedOut), [true]);
	}) },
];

export const GUARDS: readonly Guard<Modules>[] = [...PURE, ...PROCESS];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ hs: await import(join(root, SCRIPT_FILE)) as Modules["hs"], script: join(root, SCRIPT_FILE) });
