import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { DEFAULT_TOTAL, kindCap } from "../../src/heavy-capacity.ts";
import { END_KEEP_MS, HEAVY_LIMIT_MS, readHeavySlots, type HeavyEnd, type Kind, type SlotInfo } from "../../src/heavy-slots.ts";
import { FIRST_RUN } from "../../src/heavy-use.ts";
import { CANCEL_GUARDS } from "./heavy-cancel.guards.ts";
import { MEMORY_GUARDS } from "./heavy-slot-memory.guards.ts";
import { ORDER_GUARDS } from "./heavy-slot-order.guards.ts";

// Mutation guard tests for improvement 40 (src/heavy-slot.ts, run through its repository entry host/heavy-slot.ts). They
// take the module and the script path as parameters so the mutation run can execute them against a mutated copy. Every
// slot directory is a fresh temp directory.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "host/heavy-slot.ts";
/** Improvement 514: the engine the repository entry re-exports, where the mutants go. */
export const ENGINE_FILE = "src/heavy-slot.ts";
export const CANCEL_FILE = "src/heavy-cancel.ts";
export const INPUT_FILE = "src/heavy-input.ts";
export interface Modules { readonly hs: typeof import("../../host/heavy-slot.ts"); readonly script: string }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export const NOTICE_MS", "export const LEFTOVER_MS", "export const KILL_GRACE_MS", "export const STOP_SIGNALS", "const MUTATION_TEST_FILE"]
		.map((anchor) => ({ file: ENGINE_FILE, anchor, lines: 1 })),
	// Improvement 514 todo 10: the list moved beside the slot reader, so the queue view and the engine read one list.
	{ file: "src/heavy-slots.ts", anchor: "export function holdsAlone" },
	...[
		"export function isBypassed", "export function needsSlot", "export function slotDir",
		"function slotNames", "export function claim", "function discard", "function isLeftover", "export function reap",
		"export function holders",
		"export function tryAcquire", "export function waitLine", "export async function acquire", "export function parseArgs", "export function cleanEnv",
		"export function exitStatus", "export async function runHeavy", "export function nestedRefused", "export function nestedLine",
		"function limitOf", "export function limitLine", "function collect(", "function ownTargets", "function signalOwn", "async function stopGroup",
		"async function supervise", "function writeEnd", "function isOldEnd", "async function untilGone",
		"export function projectUsesMutation", "function text(", "function liveOwners", "function ownersOf", "function exclusiveHolder", "function blocked",
		"function overLimit", "function slotOf", "export function* attempt", "function runToEnd", "export function retryDelay", "function diskBlocked",
		"export async function main",
		// Improvement 514 todo 10: the waiting order, backfill, history and the run without a slot (ORDER_GUARDS).
		"function exclusiveWaiting", "function slotUsable", "export async function runUnslotted", "function clockTime",
		// Improvement 741: the memory rule, the measured history and check (MEMORY_GUARDS).
		"function reachedUse", "function memoryHold", "function holdText", "function memoryLimitOf", "function memoryLimitFor", "export function memoryLine", "function readerOf", "function addHistory", "export function useWriter",
		"function knownRuns", "export async function checkHeavy",
	].map((anchor) => ({ file: ENGINE_FILE, anchor })),
	...["const USE_STEP", "const CHECK_EXIT"].map((anchor) => ({ file: ENGINE_FILE, anchor, lines: 1 })),
	// Improvement 514 todo 16: the reason words of the wait line and doctor.
	...["function isReason", "export function reasonWord", "function isGrowth", "export function capacityWords", "export function sizeText"].map((anchor) => ({ file: "src/heavy-words.ts", anchor })),
	// Improvement 514 todo 8: the cancel command and the input-change check, guarded by CANCEL_GUARDS.
	...["export function takeCancel", "function owns", "export async function cancelHeavy"].map((anchor) => ({ file: CANCEL_FILE, anchor })),
	...["export async function inputState", "export function watchInput"].map((anchor) => ({ file: INPUT_FILE, anchor })),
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
		// Improvement 514 E: at a total of 1 (fresh for the waiter's clock) the mutation run waits for the test run.
		capacity(dir, 1, 0);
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
		deepStrictEqual(readHeavySlots(dir, ALIVE).holders, [{ pid: 942, kind: "mutation", slots: ["mutation-1", "total-1"],
			command: INFO.command, startedAt: INFO.startedAt, session: INFO.session, root: null, claimedAt: null, deadline: null, inputChangedAt: null }]);
		strictEqual(existsSync(join(dir, ".wait-942.json")), false);
		strictEqual(polls, 2);
	}) },
	{ name: "cleans-the-wait-record-when-sleep-throws", run: ({ hs }) => withDir(async (dir) => {
		ok(hs.tryAcquire(dir, "test", 951, ALIVE));
		capacity(dir, 1, 0);
		await rejects(hs.acquire(dir, "mutation", {
			pid: 952, alive: ALIVE, now: () => 0, notice: () => {},
			sleep: async () => {
				ok(existsSync(join(dir, ".wait-952.json")));
				throw new Error("injected sleep failure");
			},
		}, INFO), { message: "injected sleep failure" });
		deepStrictEqual(readdirSync(dir).sort(), [".capacity.json", "test-1", "total-1"]);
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
	{ name: "514 E: a mutation run takes one total slot beside a test run, and a second one waits for the mutation cap", run: ({ hs }) => withDir((dir) => {
		const busy = hs.tryAcquire(dir, "test", 111, ALIVE)!;
		const beside = hs.tryAcquire(dir, "mutation", 112, ALIVE)!;
		deepStrictEqual(beside.names, ["total-2", "mutation-1"]);
		busy.release();
		strictEqual(hs.tryAcquire(dir, "mutation", 113, ALIVE), null, "a second mutation run passed the cap of 1 at the total of 2");
		deepStrictEqual(hs.tryAcquire(dir, "test", 114, ALIVE)?.names, ["total-1", "test-1"]);
		deepStrictEqual(hs.holders(dir), [112, 114]);
	}) },
	{ name: "a-dead-mutation-waiter-blocks-nothing", run: ({ hs }) => withDir((dir) => {
		held(dir, hs.EXCLUSIVE_WAIT, 131);
		strictEqual(hs.tryAcquire(dir, "test", 132, (pid) => pid === 131), null, "a live waiter let a new test start");
		deepStrictEqual(hs.tryAcquire(dir, "test", 132, (pid) => pid === 132)?.names, ["total-1", "test-1"]);
		strictEqual(existsSync(join(dir, hs.EXCLUSIVE_WAIT)), false);
	}) },
	{ name: "each-kind-keeps-its-own-cap", run: ({ hs }) => withDir((dir) => {
		// Improvement 514: the fixed caps became kindCap(kind, total); without a capacity file the total is DEFAULT_TOTAL.
		deepStrictEqual(["android", "test", "mutation", "omo-check"].map((kind) => kindCap(kind as Kind, DEFAULT_TOTAL)), [1, 2, 1, 1]);
		strictEqual(DEFAULT_TOTAL, 2);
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
		// Review F4: without --limit the parser gives null; a slot run then takes its kind's default, a run without a slot none.
		const limit = { limitMs: null };
		deepStrictEqual(hs.parseArgs(["run", "test", "--", "bun", "--", "x"]), { kind: "test", command: ["bun", "--", "x"], clean: false, ...limit });
		deepStrictEqual(hs.parseArgs(["run", "omo-check", "bun", "test"]), { kind: "omo-check", command: ["bun", "test"], clean: false, limitMs: null });
		// Bug 558: the clean environment option comes before the command, with or without `--`.
		deepStrictEqual(hs.parseArgs(["run", "test", "--clean-env", "--", "bun", "--clean-env"]), { kind: "test", command: ["bun", "--clean-env"], clean: true, ...limit });
		deepStrictEqual(hs.parseArgs(["run", "mutation", "--clean-env", "bun"]), { kind: "mutation", command: ["bun"], clean: true, limitMs: null });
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
	{ name: "991-parses-a-memory-limit-in-gib-or-off-beside-the-other-options", run: ({ hs }) => {
		const limit = (...args: string[]) => {
			const parsed = hs.parseArgs(["run", "test", ...args], "en");
			return "kind" in parsed ? [parsed.memoryLimit, parsed.limitMs, parsed.clean, parsed.command.join(" ")] : "error" in parsed ? parsed.error.split("\n")[0] : null;
		};
		deepStrictEqual(limit("--memory-limit", "20", "--limit", "1", "--clean-env", "--", "x", "--memory-limit", "3"), [20 * 1024 ** 3, 60_000, true, "x --memory-limit 3"]);
		deepStrictEqual([limit("--memory-limit", "off", "x"), limit("--memory-limit", ".5", "x"), limit("x")], [[Infinity, null, false, "x"], [2 ** 29, null, false, "x"], [undefined, null, false, "x"]]);
		for (const value of ["0", "-1", "OFF", "", "1e3", "18GiB", "0.0000000001"]) strictEqual(limit("--memory-limit", value, "--", "x"), `Invalid --memory-limit value (a number of GiB above 0, or off): ${value}`);
		strictEqual(limit("--memory-limit"), "Invalid --memory-limit value (a number of GiB above 0, or off): (none)");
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
		// Improvement 514 todo 16: position, use, reason and expected start instead of the holder pids.
		const line = "헤비슬롯 대기: test 1번째 (사용 중 2/2, 기본값, 예상 없음)";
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
		// Improvement 514 IS-18: inside a slot of any kind a nested command takes no second slot (true before 514).
		strictEqual(hs.needsSlot({ ZGW_HEAVY_SLOT: "test" }, "omo-check"), false);
		strictEqual(hs.needsSlot({ CI: "true" }, "android"), false);
		strictEqual(hs.needsSlot({ ZGW_HEAVY_SLOTS: "off" }, "test"), false);
		strictEqual(hs.needsSlot({ ZGW_HEAVY_SLOT: "mutation" }, "android"), false, "a build inside a mutation run would wait for its own slots");
		strictEqual(hs.needsSlot({ ZGW_HEAVY_SLOT: "toString" }, "android"), true);
	} },
	{ name: "bug-608-a-mutation-run-inside-the-slot-of-another-kind-is-refused", run: ({ hs }) => {
		for (const outer of ["android", "test", "omo-check"] as const) strictEqual(hs.nestedRefused({ ZGW_HEAVY_SLOT: outer }, "mutation"), outer, outer);
		strictEqual(hs.nestedRefused({ ZGW_HEAVY_SLOT: "mutation" }, "mutation"), null, "the same kind reuses the outer slot");
		strictEqual(hs.nestedRefused({ ZGW_HEAVY_SLOT: "mutation" }, "android"), null, "bug 461: a build inside a mutation run");
		strictEqual(hs.nestedRefused({ ZGW_HEAVY_SLOT: "test" }, "android"), null, "a non-exclusive kind waits for a free total slot");
		strictEqual(hs.nestedRefused({}, "mutation"), null);
		strictEqual(hs.nestedRefused({ ZGW_HEAVY_SLOT: "toString" }, "mutation"), null);
		strictEqual(hs.nestedRefused({ ZGW_HEAVY_SLOT: "android", CI: "true" }, "mutation"), null);
		strictEqual(hs.nestedRefused({ ZGW_HEAVY_SLOT: "android", ZGW_HEAVY_SLOTS: "off" }, "mutation"), null);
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
		deepStrictEqual(slot?.names, ["total-1", "mutation-1"], "the leftover kept the mutation waiting");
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
		// Improvement 514 todo 10: a finished run also adds its line to the duration history.
		deepStrictEqual(readdirSync(slots).filter((name) => name !== ".durations.jsonl"), endFiles(slots), "the run left a slot");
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
		deepStrictEqual(readdirSync(slots).filter((name) => name !== ".durations.jsonl"), [file], "the slot or a temp file stayed");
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
		// Improvement 514: the line follows the caller's locale; this env has no LANG, so it is English.
		deepStrictEqual(notices, [hs.limitLine("android", 1_000, "en")]);
		deepStrictEqual(readdirSync(slots).filter((name) => !name.startsWith(".end-")), [], "the limit left a slot");
		const [end, ...more] = endsOf(slots);
		deepStrictEqual(end && { kind: end.kind, exitCode: end.exitCode, signal: end.signal, timedOut: end.timedOut, limitMs: end.limitMs },
			{ kind: "android", exitCode: null, signal: null, timedOut: true, limitMs: 1_000 });
		deepStrictEqual(more, []);
	}) },
	{ name: "stopping-a-group-that-already-ended-is-quick-and-not-an-error", run: ({ hs }) => withDir(async () => {
		await within(hs.stopGroup(deadPid(), 5_000), 2_000, "stopping an ended group waited for the grace or the kill wait");
	}) },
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

// Improvement 514 todo 7: the shared dynamic total, kind caps, recount after the claim, refusals, nested commands, the
// mutation project rule and the two languages of the user lines.

const HANGUL = /[\u3131-\uD79D]/;

/** A fresh capacity file the gateway would publish; readCapacity reads only these keys. */
function capacity(dir: string, total: number, at: number = Date.now(), rules = 1): void {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, ".capacity.json"), JSON.stringify({ v: 1, rules, total, ceiling: 8, reason: "normal", at: new Date(at).toISOString(), pid: 1 }));
}

type Hs = Modules["hs"];
type Outcome = ReturnType<Hs["tryAcquire"]> | "busy" | "collided";
interface Claimer { readonly pid: number; readonly kind: "test" | "mutation" | "build" }

/** Runs one attempt of the engine to its end with no other claimer in between. */
function once(hs: Hs, dir: string, claimer: Claimer, total: number): Outcome {
	const steps = hs.attempt(dir, { ...claimer, alive: ALIVE, total });
	for (;;) {
		const next = steps.next();
		if (next.done) return next.value;
	}
}

function names(outcome: Outcome): readonly string[] | string {
	return typeof outcome === "object" && outcome !== null ? outcome.names : String(outcome);
}

/** mulberry32: the same seed gives the same order. */
function seeded(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

interface Race {
	readonly prepare?: (dir: string) => void;
	readonly total: number;
	/** Slots of live commands that were claimed before the race, maybe under a higher total. */
	readonly held: readonly (readonly [string, number])[];
	readonly claimers: readonly Claimer[];
	/** True once the claimers that keep their slots are the ones this race must end with. */
	readonly done: (kept: readonly Claimer[]) => boolean;
}

/**
 * A deterministic scheduler over the real engine: every claimer runs attempt() one step (a reap, a claim, the recount
 * or a discard) at a time, in an order the seed picks. `lockstep` steps every ready claimer once per round, the order
 * in which colliding claimers keep colliding unless their retry delays differ. A claimer that did not keep sleeps for
 * retryDelay() in ticks of 100 ms. After every step the claimers that kept must fit the total and their kind caps on
 * top of the earlier holders; at the end every other claimer, run alone, must still be refused and nothing an earlier
 * holder or a keeper claimed may be gone.
 */
function race(hs: Hs, scenario: Race, seed: number, lockstep: boolean): readonly Claimer[] {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-race-"));
	try {
		for (const [name, pid] of scenario.held) held(dir, name, pid);
		scenario.prepare?.(dir);
		const random = seeded(seed);
		const before = new Map<string, Set<number>>();
		for (const [name, pid] of scenario.held) {
			const kind = name.replace(/-\d+$/, "");
			before.set(kind, (before.get(kind) ?? new Set()).add(pid));
		}
		const earlier = (kind: string) => before.get(kind)?.size ?? 0;
		const state = scenario.claimers.map((claimer) => ({ claimer, steps: null as ReturnType<Hs["attempt"]> | null, wake: 0, slot: null as readonly string[] | null }));
		const kept = () => state.filter(({ slot }) => slot !== null).map(({ claimer }) => claimer);
		const check = (when: string) => {
			const keepers = kept();
			if (keepers.length === 0) return;
			const where = `seed ${seed}${lockstep ? " lockstep" : ""} ${when}: kept ${JSON.stringify(keepers)}`;
			ok(earlier("total") + keepers.length <= scenario.total, `more total holders than the total, ${where}`);
			for (const kind of new Set(keepers.map((claimer) => claimer.kind))) {
				const same = keepers.filter((claimer) => claimer.kind === kind);
				ok(earlier(kind) + same.length <= kindCap(kind, scenario.total), `more ${kind} holders than its cap, ${where}`);
			}
		};
		let time = 0;
		for (let stepped = 0; !scenario.done(kept()); ) {
			ok(stepped < 3_000, `no progress after ${stepped} steps, seed ${seed}${lockstep ? " lockstep" : ""}: kept ${JSON.stringify(kept())}`);
			const ready = state.filter(({ slot, wake }) => slot === null && wake <= time);
			if (ready.length === 0) {
				time = Math.min(...state.filter(({ slot }) => slot === null).map(({ wake }) => wake));
				continue;
			}
			const order = lockstep ? ready.map((entry) => [random(), entry] as const).sort(([a], [b]) => a - b).map(([, entry]) => entry)
				: [ready[Math.floor(random() * ready.length)]!];
			for (const entry of order) {
				entry.steps ??= hs.attempt(dir, { ...entry.claimer, alive: ALIVE, total: scenario.total });
				const next = entry.steps.next();
				stepped++;
				if (next.done) {
					entry.steps = null;
					if (typeof next.value === "object") entry.slot = next.value.names;
					else entry.wake = time + Math.max(1, Math.round(hs.retryDelay(next.value, 500, random) / 100));
				}
				check(`step ${stepped}`);
			}
		}
		for (const entry of state.filter(({ slot }) => slot === null)) {
			entry.steps?.return?.("busy");
			const outcome = once(hs, dir, entry.claimer, scenario.total);
			ok(typeof outcome !== "object", `seed ${seed}: ${JSON.stringify(entry.claimer)} kept a slot after the race had settled`);
		}
		for (const [name, pid] of scenario.held) strictEqual(readFileSync(join(dir, name, "pid"), "utf8"), `${pid}\n`, `seed ${seed}: an earlier holder lost ${name}`);
		for (const { claimer, slot } of state) for (const name of slot ?? []) strictEqual(readFileSync(join(dir, name, "pid"), "utf8"), `${claimer.pid}\n`, `seed ${seed}: a keeper lost ${name}`);
		return kept();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

function races(hs: Hs, scenario: Race, seeds: number): void {
	for (let seed = 1; seed <= seeds; seed++) for (const lockstep of [false, true]) race(hs, scenario, seed, lockstep);
}

const test = (pid: number): Claimer => ({ pid, kind: "test" });
const mutation = (pid: number): Claimer => ({ pid, kind: "mutation" });

/** A temp project with the given files; returns its folder. */
function project(root: string, name: string, files: readonly string[], dirs: readonly string[] = []): string {
	const path = join(root, name);
	for (const dir of dirs) mkdirSync(join(path, dir), { recursive: true });
	for (const file of files) {
		mkdirSync(join(path, file, ".."), { recursive: true });
		writeFileSync(join(path, file), "");
	}
	mkdirSync(path, { recursive: true });
	return path;
}

const DYNAMIC: readonly Guard<Modules>[] = [
	{ name: "514: a published total of 3 admits three test runs and makes the fourth wait", run: ({ hs }) => withDir((dir) => {
		capacity(dir, 3);
		deepStrictEqual([3001, 3002, 3003].map((pid) => hs.tryAcquire(dir, "test", pid, ALIVE)?.names), [["total-1", "test-1"], ["total-2", "test-2"], ["total-3", "test-3"]]);
		strictEqual(hs.tryAcquire(dir, "test", 3004, ALIVE), null);
		deepStrictEqual(hs.holders(dir), [3001, 3002, 3003]);
	}) },
	{ name: "514: without a fresh capacity file the total is 2", run: ({ hs }) => withDir((dir) => {
		for (const write of [() => {}, () => capacity(dir, 5, Date.now() - 61_000), () => writeFileSync(join(dir, ".capacity.json"), "{")]) {
			rmSync(dir, { recursive: true, force: true });
			mkdirSync(dir);
			write();
			ok(hs.tryAcquire(dir, "test", 3011, ALIVE) && hs.tryAcquire(dir, "test", 3012, ALIVE));
			strictEqual(hs.tryAcquire(dir, "test", 3013, ALIVE), null, "a third run started without a published total");
		}
	}) },
	{ name: "514: a lower total touches no running holder and new runs wait until the holders are below it", run: ({ hs }) => withDir((dir) => {
		capacity(dir, 3);
		const slots = [3021, 3022, 3023].map((pid) => hs.tryAcquire(dir, "test", pid, ALIVE)!);
		capacity(dir, 1);
		const running = readdirSync(dir).filter((name) => !name.startsWith(".")).sort();
		strictEqual(hs.tryAcquire(dir, "test", 3024, ALIVE), null);
		deepStrictEqual(readdirSync(dir).filter((name) => !name.startsWith(".")).sort(), running, "the lower total changed a running holder's slots");
		slots[0]!.release();
		strictEqual(hs.tryAcquire(dir, "test", 3024, ALIVE), null, "a run started while two holders still run under a total of 1");
		slots[1]!.release();
		strictEqual(hs.tryAcquire(dir, "test", 3024, ALIVE), null, "a run started beside a holder of total-3 under a total of 1");
		slots[2]!.release();
		deepStrictEqual(hs.tryAcquire(dir, "test", 3024, ALIVE)?.names, ["total-1", "test-1"]);
	}) },
	{ name: "514: the recount counts total names above the total, and a claimer over it discards only its own claims", run: ({ hs }) => withDir((dir) => {
		held(dir, "total-3", 3031);
		held(dir, "test-3", 3031);
		deepStrictEqual(names(once(hs, dir, test(3032), 2)), ["total-1", "test-1"]);
		strictEqual(names(once(hs, dir, test(3033), 2)), "collided");
		deepStrictEqual(readdirSync(dir).filter((name) => !name.startsWith(".")).sort(), ["test-1", "test-3", "total-1", "total-3"]);
	}) },
	{ name: "514 review H2: under a total of 2 a mutation run still holding mutation-2 and total-3 keeps a second mutation out", run: ({ hs }) => withDir((dir) => {
		held(dir, "total-3", 3041);
		held(dir, "mutation-2", 3041);
		strictEqual(names(once(hs, dir, mutation(3042), 2)), "collided");
		deepStrictEqual(readdirSync(dir).filter((name) => !name.startsWith(".")).sort(), ["mutation-2", "total-3"]);
		deepStrictEqual(names(once(hs, dir, test(3043), 2)), ["total-1", "test-1"]);
	}) },
	{ name: "514: without exclusivity mutation takes at most half the total (5 -> 2, 1 -> 1)", run: ({ hs }) => withDir((dir) => {
		deepStrictEqual([3051, 3052].map((pid) => names(once(hs, dir, mutation(pid), 5))), [["total-1", "mutation-1"], ["total-2", "mutation-2"]]);
		strictEqual(names(once(hs, dir, mutation(3053), 5)), "busy");
		deepStrictEqual(names(once(hs, dir, test(3054), 5)), ["total-3", "test-1"]);
		rmSync(dir, { recursive: true });
		deepStrictEqual(names(once(hs, dir, mutation(3055), 1)), ["total-1", "mutation-1"]);
		strictEqual(names(once(hs, dir, test(3056), 1)), "busy");
	}) },
	{ name: "514: a live pid holding total-1 and total-2 or a live exclusive-wait of another pid blocks new starts under any total", run: ({ hs }) => withDir((dir) => {
		held(dir, "total-1", 3071);
		held(dir, "total-2", 3071);
		strictEqual(names(once(hs, dir, test(3072), 6)), "busy");
		deepStrictEqual(readdirSync(dir).filter((name) => !name.startsWith(".")).sort(), ["total-1", "total-2"]);
		rmSync(join(dir, "total-2"), { recursive: true });
		deepStrictEqual(names(once(hs, dir, test(3072), 6)), ["total-2", "test-1"], "a single total holder blocked a new run");
		rmSync(dir, { recursive: true });
		held(dir, hs.EXCLUSIVE_WAIT, 3073);
		strictEqual(names(once(hs, dir, test(3074), 6)), "busy");
		strictEqual(names(once(hs, dir, mutation(3075), 6)), "busy");
	}) },
	{ name: "514: a total of 0 claims nothing, also for mutation; builds run one at a time", run: ({ hs }) => withDir((dir) => {
		strictEqual(names(once(hs, dir, mutation(3081), 0)), "busy");
		strictEqual(names(once(hs, dir, test(3082), 0)), "busy");
		deepStrictEqual(readdirSync(dir), []);
		deepStrictEqual(names(once(hs, dir, { pid: 3083, kind: "build" }, 4)), ["total-1", "build-1"]);
		strictEqual(names(once(hs, dir, { pid: 3084, kind: "build" }, 4)), "busy");
		strictEqual(HEAVY_LIMIT_MS.build, 3_600_000);
		deepStrictEqual(hs.parseArgs(["run", "build", "--", "make"]), { kind: "build", command: ["make"], clean: false, limitMs: null });
	}) },
	{ name: "514: a collision waits a jittered delay and a busy slot waits one poll", run: ({ hs }) => withDir(async (dir) => {
		strictEqual(hs.retryDelay("busy", 500, () => 0.9), 500);
		deepStrictEqual([0, 0.5, 0.9].map((r) => hs.retryDelay("collided", 500, () => r)), [250, 500, 700]);
		capacity(dir, 2, 0);
		held(dir, "total-3", 3091);
		held(dir, "total-1", 3092);
		const slept: number[] = [];
		const slot = await hs.acquire(dir, "test", {
			pid: 3093, alive: ALIVE, now: () => 0, notice: () => {}, random: () => 0,
			sleep: async (ms) => {
				slept.push(ms);
				if (slept.length === 1) rmSync(join(dir, "total-1"), { recursive: true });
				if (slept.length > 3) throw new Error("acquire did not take the freed slot");
			},
		});
		// Improvement 514 todo 10: the waiter reads the queue first and sees the total full, so it makes no claim that could only
		// collide and waits one poll; a collision now comes only from claimers that race, and retryDelay above parts them.
		deepStrictEqual(slept, [500], "a waiter that saw the total full did not wait one poll");
		deepStrictEqual(slot.names, ["total-1", "test-1"]);
	}) },
];

/** Last in GUARDS: they take most of the guard time, and a mutant another guard kills never reaches them. */
const RACES: readonly Guard<Modules>[] = [
	{ name: "911: an owner whose record failed blocks others, never itself", run: ({ hs }) => withDir((dir) => {
		held(dir, hs.EXCLUSIVE_WAIT, 3);
		strictEqual(once(hs, dir, test(1), 2), "busy");
		deepStrictEqual(names(once(hs, dir, test(3), 2)), ["total-1", "test-1"]);
	}) },
	{ name: "911: seeded claims ahead of a recorded owner keep one memory share, preserve its folder and obey zero capacity", run: ({ hs }) => {
		const now = Date.parse(INFO.startedAt);
		const need = 5 * 1024 ** 3;
		const use = { first: false, need };
		const gate = { expected: () => use, available: () => 2 * need, bytesOf: () => 0, policy: FIRST_RUN };
		const order = { v: 1, key: null, files: null, passedBy: 0, mem: need } as const;
		const claimers = [1, 2].map((pid) => ({ ...test(pid), order, memory: { use, now, gate } }));
		const prepare = (dir: string) => {
			for (const pid of [1, 2, 3, 4]) {
				writeFileSync(join(dir, `.wait-${pid}.json`), JSON.stringify({ ...INFO, kind: "test", startedAt: new Date(now + pid * 1_000).toISOString() }));
				writeFileSync(join(dir, `.wait-${pid}.order.json`), JSON.stringify(order));
			}
			strictEqual(once(hs, dir, test(1), 0), "busy");
			strictEqual(once(hs, dir, test(4), 2), "busy");
			const ahead = once(hs, dir, test(1), 2);
			ok(ahead && typeof ahead === "object", `ahead: ${ahead}`);
			ahead.release();
		};
		races(hs, { total: 2, held: [["exclusive-wait", 3]], prepare, claimers, done: (kept) => kept.length === 1 }, 4);
	} },
	{ name: "514 race: two claimers beside a live total-3 under a total of 2 never both keep (200 seeded orders)", run: ({ hs }) => {
		races(hs, { total: 2, held: [["total-3", 900]], claimers: [test(1), test(2)], done: (kept) => kept.length === 1 }, 100);
	} },
	{ name: "514 race: three claimers under a total of 1 collide, step back and one keeps (200 seeded orders)", run: ({ hs }) => {
		races(hs, { total: 1, held: [], claimers: [test(1), test(2), test(3)], done: (kept) => kept.length === 1 }, 100);
	} },
	{ name: "514 race: three or four claimers fill the total and their kind caps exactly and make progress", run: ({ hs }) => {
		races(hs, { total: 3, held: [], claimers: [test(1), test(2), test(3), test(4)], done: (kept) => kept.length === 3 }, 10);
		races(hs, { total: 5, held: [], claimers: [mutation(1), mutation(2), mutation(3), test(4)], done: (kept) => kept.length === 3 }, 10);
		races(hs, { total: 2, held: [["total-3", 901], ["mutation-2", 901]], claimers: [mutation(1), test(2)], done: (kept) => kept.length === 1 }, 10);
		// Improvement 514 E: two mutation runs beside two tests at a total of 4, and the third mutation run never keeps.
		races(hs, { total: 4, held: [], claimers: [mutation(1), mutation(2), mutation(3), test(4), test(5)], done: (kept) => kept.length === 4 }, 10);
	} },
];

const NESTED: readonly Guard<Modules>[] = [
	{ name: "514: inside any known slot a nested command takes no slot, and only mutation inside another kind is refused", run: ({ hs }) => {
		for (const outer of ["android", "test", "mutation", "omo-check", "build"] as const) {
			for (const kind of ["android", "test", "omo-check", "build"] as const) strictEqual(hs.needsSlot({ ZGW_HEAVY_SLOT: outer }, kind), false, `${kind} in ${outer}`);
			strictEqual(hs.nestedRefused({ ZGW_HEAVY_SLOT: outer }, "mutation"), outer === "mutation" ? null : outer, outer);
		}
		strictEqual(hs.needsSlot({ ZGW_HEAVY_SLOT: "toString" }, "build"), true);
		strictEqual(hs.needsSlot({}, "build"), true);
	} },
	{ name: "514: a build inside a test slot runs at once without touching the slot folder", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		strictEqual(await within(hs.runHeavy("build", ["sh", "-c", "exit 6"], { env: { PATH: process.env.PATH, ZGW_HEAVY_SLOT: "test" }, dir: slots }),
			10_000, "the nested build waited"), 6);
		strictEqual(existsSync(slots), false);
	}) },
	{ name: "514: projectUsesMutation needs a test code file directly in test/mutation of the project folder", run: ({ hs }) => withDir((dir) => {
		const mutating = project(dir, "a", ["test/mutation/x.test.ts"]);
		strictEqual(hs.projectUsesMutation(mutating), true);
		strictEqual(hs.projectUsesMutation(project(dir, "b", ["test/unit/a.test.ts"])), false);
		strictEqual(hs.projectUsesMutation(project(dir, "c", [], ["test/mutation"])), false);
		strictEqual(hs.projectUsesMutation(project(dir, "d", ["test/mutation/README.md"])), false);
		strictEqual(hs.projectUsesMutation(project(dir, "e", [], ["test/mutation/x.test.ts"])), false, "a folder named like a test file counted");
		for (const file of ["a.spec.mjs", "test_a.py", "a_test.py", "a_test.go", "ATest.kt", "ASpec.scala", "lib.rs", "a.test.tsx"]) {
			strictEqual(hs.projectUsesMutation(project(dir, `f-${file}`, [`test/mutation/${file}`])), true, file);
		}
		strictEqual(Bun.spawnSync(["git", "init", "-q", mutating]).exitCode, 0);
		mkdirSync(join(mutating, "src/deep"), { recursive: true });
		strictEqual(hs.projectUsesMutation(join(mutating, "src/deep")), true, "a folder inside the project did not find the project's test/mutation");
		strictEqual(hs.projectUsesMutation(join(dir, "b")), false);
	}) },
	{ name: "514: a mutation request of a project without mutation tests runs as test, also inside a test slot", run: ({ hs }) => withDir(async (dir) => {
		const plain = project(dir, "plain", ["test/unit/a.test.ts"]);
		const slots = join(dir, "slots");
		const out = join(dir, "out");
		const notices: string[] = [];
		const command = ["sh", "-c", `ls "${slots}" > "${out}"; echo "slot=$ZGW_HEAVY_SLOT" >> "${out}"`];
		strictEqual(await within(hs.runHeavy("mutation", command, { env: { PATH: process.env.PATH, LANG: "ko_KR.UTF-8" }, dir: slots, cwd: plain, notice: (line) => notices.push(line) }),
			10_000, "the run did not finish"), 0);
		deepStrictEqual(readFileSync(out, "utf8").trim().split("\n"), ["test-1", "total-1", "slot=test"]);
		deepStrictEqual(notices, ["이 프로젝트에는 test/mutation 시험이 없어 test 종류로 실행합니다."]);
		deepStrictEqual(endsOf(slots).map(({ kind }) => kind), ["test"]);
		notices.length = 0;
		strictEqual(await within(hs.runHeavy("mutation", ["sh", "-c", "exit 0"], { env: { PATH: process.env.PATH, LANG: "en_US.UTF-8", ZGW_HEAVY_SLOT: "test" },
			dir: join(dir, "nested"), cwd: plain, notice: (line) => notices.push(line) }), 10_000, "the nested run waited"), 0, "bug 608 refused a project without mutation tests");
		strictEqual(notices.length, 1);
		ok(notices[0]!.includes("test/mutation") && !HANGUL.test(notices[0]!), notices.join("\n"));
		strictEqual(existsSync(join(dir, "nested")), false);
		const mutating = project(dir, "mutating", ["test/mutation/x.test.ts"]);
		strictEqual(await hs.runHeavy("mutation", ["true"], { env: { PATH: process.env.PATH, ZGW_HEAVY_SLOT: "test" }, dir: join(dir, "nested"), cwd: mutating, notice: () => {} }), 2);
	}) },
	{ name: "514: newer slot rules exit 3 and a blocked disk exits 5 without a running holder, both before the command", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const ran = join(dir, "ran");
		for (const [rules, total, status, sentinel] of [[2, 3, 3, "HEAVY_RULES_NEWER"], [1, 0, 5, "HEAVY_DISK_BLOCKED"]] as const) {
			capacity(slots, total, 0, rules);
			const notices: string[] = [];
			strictEqual(await hs.runHeavy("test", ["sh", "-c", `touch "${ran}"`], {
				env: { PATH: process.env.PATH, LANG: "ko_KR.UTF-8" }, dir: slots, pid: 3101, alive: ALIVE, now: () => 0, notice: (line) => notices.push(line),
				sleep: async () => { throw new Error(`${sentinel}: waited`); },
			}), status, sentinel);
			strictEqual(existsSync(ran), false, `${sentinel}: the command ran`);
			deepStrictEqual(readdirSync(slots), [".capacity.json"], `${sentinel}: a claim, marker or end record stayed`);
			strictEqual(notices.length, 1, sentinel);
			ok(notices[0]!.startsWith(`${sentinel}: `) && HANGUL.test(notices[0]!), notices.join("\n"));
			await rejects(hs.acquire(slots, "mutation", { pid: 3102, alive: ALIVE, now: () => 0, notice: () => {}, lang: "en" }),
				(error: unknown) => error instanceof hs.HeavyRefusal && error.status === status && error.message.startsWith(`${sentinel}: `) && !HANGUL.test(error.message));
			deepStrictEqual(readdirSync(slots), [".capacity.json"], `${sentinel}: the refused mutation left its exclusive wait`);
		}
	}) },
	{ name: "514: a blocked disk waits with its reason while a heavy command still runs, then claims when the total is back", run: ({ hs }) => withDir(async (dir) => {
		capacity(dir, 0, 0);
		held(dir, "total-1", 3111);
		const notices: string[] = [];
		let polls = 0;
		const slot = await hs.acquire(dir, "test", {
			pid: 3112, alive: ALIVE, now: () => 0, lang: "ko", notice: (line) => notices.push(line),
			sleep: async () => {
				polls++;
				strictEqual(readFileSync(join(dir, "total-1", "pid"), "utf8"), "3111\n", "the disk block touched the running holder");
				if (polls === 2) capacity(dir, 2, 0);
				if (polls > 3) throw new Error("acquire did not claim after the total came back");
			},
		});
		deepStrictEqual(slot.names, ["total-2", "test-1"]);
		strictEqual(polls, 2);
		strictEqual(notices.length, 1);
		ok(notices[0]!.includes("헤비슬롯") && !notices[0]!.includes("HEAVY_DISK_BLOCKED"), notices.join("\n"));
	}) },
	{ name: "514: usage, refusal, limit and notice lines come in English and Korean, by the language file beside the slot folder or the locale", run: ({ hs }) => withDir(async (dir) => {
		const unknown = hs.parseArgs(["run", "gpu", "--", "x"], "en");
		ok("error" in unknown && unknown.error.startsWith("Unknown kind: gpu\nUsage: ") && unknown.error.includes("build") && !HANGUL.test(unknown.error), JSON.stringify(unknown));
		for (const args of [["run", "test", "--limit", "0", "--", "x"], ["run", "test", "--"], ["go"]]) {
			const en = hs.parseArgs(args, "en");
			const ko = hs.parseArgs(args, "ko");
			ok("error" in en && "error" in ko && en.error.includes("Usage: ") && !HANGUL.test(en.error) && ko.error.includes("사용법: "), JSON.stringify([en, ko]));
		}
		const lines = [hs.limitLine("android", 1_200, "en"), hs.nestedLine("omo-check", "mutation", ["bash", "b.sh"], "en")];
		const [limit = "", nested = ""] = lines;
		ok(limit.includes("android") && limit.includes("0.02") && limit.includes("--limit"), limit);
		ok(nested.includes("omo-check") && nested.includes("bug 608") && nested.includes("bun run heavy mutation -- bash b.sh"), nested);
		for (const line of lines) ok(!HANGUL.test(line) && !line.includes("zigmini"), line);
		ok(HANGUL.test(hs.limitLine("android", 1_200, "ko")) && HANGUL.test(hs.nestedLine("omo-check", "mutation", ["x"], "ko")));
		const home = join(dir, "home");
		const slots = join(home, "heavy-slots");
		const said = async (env: Record<string, string>) => {
			const notices: string[] = [];
			await hs.runHeavy("android", ["sh", "-c", "sleep 5"], { env: { PATH: process.env.PATH!, ...env }, dir: slots, limitMs: 50, graceMs: 50, notice: (line) => notices.push(line) });
			return notices;
		};
		deepStrictEqual(await said({ LANG: "en_US.UTF-8" }), [hs.limitLine("android", 50, "en")]);
		deepStrictEqual(await said({ LANG: "ko_KR.UTF-8" }), [hs.limitLine("android", 50, "ko")]);
		writeFileSync(join(home, "language"), "ko\n");
		deepStrictEqual(await said({ LANG: "en_US.UTF-8" }), [hs.limitLine("android", 50, "ko")], "the saved language of the runtime home did not win over the locale");
	}) },
];

/** Improvement 514, guard gaps C: behavior the mutation sweep of the slot engine showed without a guard. */
const GAPS_C: readonly Guard<Modules>[] = [
	{ name: "514: with unreadable order files the wait line shows the place in request order and no operator priority", run: ({ hs }) => withDir(async (dir) => {
		mkdirSync(join(dir, ".durations.jsonl"));
		const at = Date.parse("2026-12-22T00:00:00.000Z");
		const live = new Set([11, 12, 31, 41]);
		const alive = (pid: number) => live.has(pid);
		const asked = (ms: number): SlotInfo => ({ ...INFO, kind: "test", startedAt: new Date(at - ms).toISOString() });
		ok([11, 12].every((pid) => hs.tryAcquire(dir, "test", pid, alive, asked(120_000))));
		writeFileSync(join(dir, ".wait-31.json"), JSON.stringify(asked(60_000)));
		const notices: string[] = [];
		const stop = Promise.withResolvers<"SIGTERM">();
		const notice = (line: string) => {
			notices.push(line);
			if (!line.startsWith("HEAVY_ORDER_UNREADABLE")) stop.resolve("SIGTERM");
		};
		await rejects(within(hs.acquire(dir, "test", { pid: 41, alive, now: () => at, sleep: () => new Promise<void>(() => {}), random: () => 0.5, lang: "en", stop: stop.promise, notice },
			asked(0)), 10_000, "the waiter did not stop"), /stopped by SIGTERM/);
		ok(notices[0]?.startsWith("HEAVY_ORDER_UNREADABLE"), notices.join("\n"));
		deepStrictEqual(notices.slice(1), [hs.waitLine({ kind: "test", position: 2, used: 2, total: DEFAULT_TOTAL, reason: "default", expectedStart: null, prioritized: false }, "en")]);
	}) },
	{ name: "514: a waiter whose own marker was removed from outside shows its place after the waiters it still sees", run: ({ hs }) => withDir(async (dir) => {
		const at = Date.parse("2026-12-22T00:00:00.000Z");
		let t = at;
		const live = new Set([11, 12, 31, 41]);
		const alive = (pid: number) => live.has(pid);
		const asked = (ms: number): SlotInfo => ({ ...INFO, kind: "test", startedAt: new Date(at - ms).toISOString() });
		ok([11, 12].every((pid) => hs.tryAcquire(dir, "test", pid, alive, asked(120_000))));
		writeFileSync(join(dir, ".wait-31.json"), JSON.stringify(asked(60_000)));
		const lines: string[] = [];
		const stop = Promise.withResolvers<"SIGTERM">();
		const sleep = async () => {
			rmSync(join(dir, ".wait-41.json"), { force: true });
			t += hs.NOTICE_MS;
		};
		const notice = (line: string) => {
			lines.push(line);
			if (lines.length === 2) stop.resolve("SIGTERM");
		};
		await rejects(within(hs.acquire(dir, "test", { pid: 41, alive, now: () => t, sleep, random: () => 0.5, lang: "en", stop: stop.promise, notice }, asked(0)),
			10_000, "the waiter did not stop"), /stopped by SIGTERM/);
		const line = hs.waitLine({ kind: "test", position: 2, used: 2, total: DEFAULT_TOTAL, reason: "default", expectedStart: null, prioritized: false }, "en");
		deepStrictEqual(lines, [line, line]);
	}) },
	{ name: "514: the cancel word of the repository entry goes to the cancel command, not to a run", run: ({ script }) => withDir(async (dir) => {
		const runner = Bun.spawn(["bun", script, "cancel", "123"], {
			env: { PATH: process.env.PATH, HOME: dir, ZIGMINI_HOME: dir, ZGW_HOME: dir, LANG: "en_US.UTF-8" }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		});
		try {
			const [code, err] = await within(Promise.all([runner.exited, new Response(runner.stderr).text()]), 15_000, "the cancel did not end");
			strictEqual(code, 2, err);
			ok(err.includes("there is no matching heavy command"), err);
		} finally {
			runner.kill("SIGKILL");
		}
	}) },
	{ name: "514: an unknown kind given to the repository entry exits 2 with the usage and runs nothing", run: ({ script }) => withDir(async (dir) => {
		const marker = join(dir, "ran");
		const runner = Bun.spawn(["bun", script, "run", "bogus", "--", "sh", "-c", `touch "${marker}"`], {
			env: { PATH: process.env.PATH, HOME: dir, ZIGMINI_HOME: dir, ZGW_HOME: dir, LANG: "en_US.UTF-8" }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		});
		try {
			const [code, err] = await within(Promise.all([runner.exited, new Response(runner.stderr).text()]), 15_000, "the refusal did not end");
			strictEqual(code, 2, err);
			ok(err.includes("Unknown kind: bogus") && err.includes("Usage:"), err);
			strictEqual(existsSync(marker), false);
		} finally {
			runner.kill("SIGKILL");
		}
	}) },
	{ name: "514: the command runs in a process group of its own", run: ({ hs }) => withDir(async (dir) => {
		const out = join(dir, "group.txt");
		const command = ["sh", "-c", `echo "$$ $(ps -o pgid= -p $$)" > "${out}"`];
		strictEqual(await within(hs.runHeavy("test", command, { env: { PATH: process.env.PATH }, dir: join(dir, "slots"), cwd: dir, notice: () => {} }), 10_000, "group run"), 0);
		const [pid, group] = readFileSync(out, "utf8").trim().split(/\s+/);
		ok(pid, "the command wrote no pid");
		strictEqual(group, pid);
	}) },
	{ name: "514: an Android waiter beside one running test command at a total of 2 claims at once", run: ({ hs }) => withDir(async (dir) => {
		const live = new Set([11, 21]);
		const alive = (pid: number) => live.has(pid);
		ok(hs.tryAcquire(dir, "test", 11, alive, { ...INFO, kind: "test" }));
		let t = Date.parse("2026-12-22T00:00:00.000Z");
		const stop = Promise.withResolvers<"SIGTERM">();
		const options = { pid: 21, alive, now: () => t, sleep: async (ms: number) => { t += ms; }, random: () => 0.5, notice: () => stop.resolve("SIGTERM"), stop: stop.promise };
		const slot = await within(hs.acquire(dir, "android", options, { ...INFO, kind: "android", startedAt: new Date(t).toISOString() }), 10_000, "the Android claim");
		try {
			deepStrictEqual([...slot.names].sort(), ["android-1", "total-2"]);
		} finally {
			slot.release();
		}
	}) },
	{ name: "514: a waiter whose order record cannot be written says so and does not fail on the missing temp file", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		mkdirSync(slots);
		const at = Date.parse("2026-12-22T00:00:00.000Z");
		const notices: string[] = [];
		const stop = Promise.withResolvers<"SIGTERM">();
		const notice = (line: string) => {
			notices.push(line);
			stop.resolve("SIGTERM");
		};
		chmodSync(slots, 0o500);
		try {
			const options = { pid: 61, alive: (pid: number) => pid === 61, now: () => at, sleep: async () => {}, random: () => 0.5, lang: "en" as const, stop: stop.promise, notice };
			await within(hs.acquire(slots, "test", options, { ...INFO, kind: "test", startedAt: new Date(at).toISOString() }).catch(() => null), 10_000, "the waiter did not end");
		} finally {
			chmodSync(slots, 0o700);
		}
		ok(notices[0]?.startsWith("HEAVY_ORDER_UNWRITABLE"), notices.join("\n"));
	}) },
	{ name: "514: a wait that moves from a normal total to a blocked disk says that the disk is why it waits", run: ({ hs }) => withDir(async (dir) => {
		let t = Date.parse("2026-12-22T00:00:00.000Z");
		capacity(dir, 2, t);
		ok([3121, 3122].every((pid) => hs.tryAcquire(dir, "test", pid, ALIVE, { ...INFO, kind: "test" })));
		const notices: string[] = [];
		const stop = Promise.withResolvers<"SIGTERM">();
		const sleep = async () => {
			t += hs.NOTICE_MS;
			capacity(dir, 0, t);
		};
		const notice = (line: string) => {
			notices.push(line);
			if (notices.length === 2) stop.resolve("SIGTERM");
		};
		await rejects(within(hs.acquire(dir, "test", { pid: 3123, alive: ALIVE, now: () => t, sleep, random: () => 0.5, lang: "en", stop: stop.promise, notice },
			{ ...INFO, kind: "test", startedAt: new Date(t).toISOString() }), 10_000, "the waiter did not stop"), /stopped by SIGTERM/);
		ok(notices[0]?.startsWith("Heavy slot wait: test, position 1"), notices.join("\n"));
		ok(notices[1]?.includes("free disk space is too low"), notices.join("\n"));
	}) },
	{ name: "514: at a total of 0 a slot of a dead command kept by a live reap guard does not count as running", run: ({ hs }) => withDir(async (dir) => {
		capacity(dir, 0, 0);
		held(dir, "total-1", 3131);
		held(dir, ".reap-total-1", 3132);
		const alive = (pid: number) => pid === 3132 || pid === 3133;
		const stop = Promise.withResolvers<"SIGTERM">();
		const options = { pid: 3133, alive, now: () => 0, sleep: async () => {}, random: () => 0.5, lang: "en" as const, stop: stop.promise, notice: () => stop.resolve("SIGTERM") };
		await rejects(within(hs.acquire(dir, "test", options), 10_000, "the run did not end"), /HEAVY_DISK_BLOCKED/);
	}) },
	{ name: "514: a waiter writes its order record again only when its count of overtakes changes", run: ({ hs }) => withDir(async (dir) => {
		let t = Date.parse("2026-12-22T00:00:00.000Z");
		ok([3141, 3142].every((pid) => hs.tryAcquire(dir, "test", pid, ALIVE, { ...INFO, kind: "test" })));
		const sidecar = join(dir, ".wait-3143.order.json");
		const seen: boolean[] = [];
		const stop = Promise.withResolvers<"SIGTERM">();
		const sleep = async () => {
			t += 500;
			if (seen.length === 0 && existsSync(sidecar)) {
				rmSync(sidecar);
				seen.push(true);
				return;
			}
			seen.push(existsSync(sidecar));
			stop.resolve("SIGTERM");
		};
		await rejects(within(hs.acquire(dir, "test", { pid: 3143, alive: ALIVE, now: () => t, sleep, random: () => 0.5, notice: () => {}, stop: stop.promise },
			{ ...INFO, kind: "test", startedAt: new Date(t).toISOString() }), 10_000, "the waiter did not stop"), /stopped by SIGTERM/);
		deepStrictEqual(seen, [true, false], "the record removed from outside was written again without a new overtake");
	}) },
	{ name: "514: with unreadable order files a waiter does not start beside another command's exclusive wait", run: ({ hs }) => withDir(async (dir) => {
		mkdirSync(join(dir, ".durations.jsonl"));
		held(dir, hs.EXCLUSIVE_WAIT, 3151);
		// Also when the files become unreadable between the poll and the claim.
		strictEqual(once(hs, dir, test(3152), 2), "busy");
		const alive = (pid: number) => pid === 3151 || pid === 3152;
		const stop = Promise.withResolvers<"SIGTERM">();
		let t = 0;
		// The other command waits to run alone and has no wait marker, so this waiter is first in its own order; only the exclusive wait holds it back.
		const sleep = async (ms: number) => {
			t += ms;
			if (t > 60_000) stop.resolve("SIGTERM");
		};
		const options = { pid: 3152, alive, now: () => t, sleep, random: () => 0.5, lang: "en" as const, stop: stop.promise, notice: () => {} };
		await rejects(within(hs.acquire(dir, "test", options, { ...INFO, kind: "test" }), 10_000, "the waiter did not stop"), /stopped by SIGTERM/);
		deepStrictEqual(readdirSync(dir).filter((name) => !name.startsWith(".")).sort(), [hs.EXCLUSIVE_WAIT]);
	}) },
	{ name: "514: unreadable order files are told once, not on every poll", run: ({ hs }) => withDir(async (dir) => {
		mkdirSync(join(dir, ".durations.jsonl"));
		let t = Date.parse("2026-12-22T00:00:00.000Z");
		ok([3171, 3172].every((pid) => hs.tryAcquire(dir, "test", pid, ALIVE, { ...INFO, kind: "test" })));
		const notices: string[] = [];
		const stop = Promise.withResolvers<"SIGTERM">();
		const notice = (line: string) => {
			notices.push(line);
			if (notices.filter((text) => !text.startsWith("HEAVY_ORDER_UNREADABLE")).length === 2) stop.resolve("SIGTERM");
		};
		const sleep = async () => { t += hs.NOTICE_MS; };
		await rejects(within(hs.acquire(dir, "test", { pid: 3173, alive: ALIVE, now: () => t, sleep, random: () => 0.5, lang: "en", stop: stop.promise, notice },
			{ ...INFO, kind: "test", startedAt: new Date(t).toISOString() }), 10_000, "the waiter did not stop"), /stopped by SIGTERM/);
		strictEqual(notices.filter((text) => text.startsWith("HEAVY_ORDER_UNREADABLE")).length, 1, notices.join("\n"));
	}) },
	{ name: "514: after one failed write a waiter writes no order record any more", run: ({ hs }) => withDir(async (dir) => {
		const pid = 3161;
		const at = Date.parse("2026-12-22T00:00:00.000Z");
		const [first, second] = [3162, 3163].map((holder) => hs.tryAcquire(dir, "test", holder, ALIVE, { ...INFO, kind: "test" }));
		ok(first && second);
		// The temp path of the record is a folder, so the first write fails; the failure path removes that folder.
		mkdirSync(join(dir, `.wait-${pid}.order.tmp`, "x"), { recursive: true });
		const stop = Promise.withResolvers<"SIGTERM">();
		const notices: string[] = [];
		let polled = Promise.withResolvers<() => void>();
		const run = hs.acquire(dir, "test", { pid, alive: ALIVE, now: () => at, sleep: () => new Promise<void>((resolve) => polled.resolve(resolve)), random: () => 0.5, lang: "en",
			stop: stop.promise, notice: (line) => { notices.push(line); } }, { ...INFO, kind: "test", startedAt: new Date(at).toISOString() });
		let written = true;
		try {
			const next = await within(polled.promise, 10_000, "the first poll did not end");
			// A command that asked later takes a slot: the overtake is a reason to write the record again.
			first.release();
			ok(hs.tryAcquire(dir, "test", 3164, ALIVE, { ...INFO, kind: "test", startedAt: new Date(at + 1_000).toISOString() }));
			polled = Promise.withResolvers<() => void>();
			next();
			await within(polled.promise, 10_000, "the second poll did not end");
			written = existsSync(join(dir, `.wait-${pid}.order.json`));
		} finally {
			stop.resolve("SIGTERM");
			await rejects(within(run, 10_000, "the waiter did not stop"), /stopped by SIGTERM/);
		}
		strictEqual(written, false, "the record was written again after its write had failed");
		strictEqual(notices.filter((text) => text.startsWith("HEAVY_ORDER_UNWRITABLE")).length, 1, notices.join("\n"));
	}) },
	{ name: "514: a second waiter collects no free time while its kind is full, so it does not pass the first one when the kind frees", run: ({ hs }) => withDir(async (dir) => {
		let t = Date.parse("2026-12-22T00:00:00.000Z");
		capacity(dir, 3, t);
		const live = new Set([11, 21, 22]);
		const alive = (pid: number) => live.has(pid);
		const holder = hs.tryAcquire(dir, "android", 11, alive, { ...INFO, kind: "android" });
		ok(holder);
		const sleepers = new Map<number, () => void>();
		const claims: number[] = [];
		const held: { release(): void }[] = [];
		const stop = Promise.withResolvers<"SIGTERM">();
		const wait = (pid: number, asked: number) => hs.acquire(dir, "android", { pid, alive, now: () => t, random: () => 0.5, notice: () => {}, stop: stop.promise,
			sleep: () => new Promise<void>((resolve) => { sleepers.set(pid, resolve); }) }, { ...INFO, kind: "android", startedAt: new Date(asked).toISOString() })
			.then((slot) => { claims.push(pid); held.push(slot); }, () => {});
		// The second in line is woken first on every tick, so only its rank delay keeps it behind the first.
		const tick = async () => {
			t += 500;
			for (const pid of [22, 21]) {
				const wake = sleepers.get(pid);
				sleepers.delete(pid);
				wake?.();
				await new Promise<void>((resolve) => setImmediate(resolve));
			}
		};
		const runs = [wait(21, t - 2_000), wait(22, t - 1_000)];
		try {
			for (let i = 0; i < 10; i++) await tick();
			deepStrictEqual(claims, [], "a waiter claimed while the Android slot was held");
			holder.release();
			live.delete(11);
			for (let i = 0; i < 6 && claims.length === 0; i++) await tick();
			deepStrictEqual(claims, [21]);
		} finally {
			stop.resolve("SIGTERM");
			for (const wake of sleepers.values()) wake();
			await within(Promise.all(runs), 10_000, "the waiters did not end");
			for (const slot of held) slot.release();
		}
	}) },
	{ name: "514: an unexpected error while waiting fails the run instead of returning no status", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		mkdirSync(slots);
		const marker = join(dir, "ran");
		chmodSync(slots, 0o500);
		try {
			await rejects(within(hs.runHeavy("test", ["sh", "-c", `touch "${marker}"`], { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, notice: () => {}, sleep: async () => {} }),
				10_000, "the run did not end"), (error: unknown) => (error as NodeJS.ErrnoException).code === "EACCES");
		} finally {
			chmodSync(slots, 0o700);
		}
		strictEqual(existsSync(marker), false);
	}) },
	{ name: "514: a cancel with a bad pid names the bad value before the usage", run: ({ hs }) => {
		for (const args of [["cancel", "abc"], ["run", "cancel", "12", "13"]]) {
			const parsed = hs.parseArgs(args, "en");
			ok("error" in parsed && parsed.error.startsWith("cancel takes one pid") && parsed.error.includes("Usage:"), JSON.stringify(parsed));
		}
	} },
	{ name: "700: a run lets go of what the command left when it ends by itself, and only stops the tree at its limit", run: ({ hs }) => withDir(async (dir) => {
		const run = async (script: string, how: { readonly limitMs?: number; readonly outer?: string; readonly slots?: string; readonly late?: "SIGINT" } = {}) => {
			const seen: string[] = [];
			let signal: (name: "SIGINT") => void = () => {};
			const tree = { detached: false, release: () => { seen.push("release"); }, stop: async (pid: number) => {
				seen.push("stop");
				if (how.late === undefined) process.kill(pid, "SIGKILL");
			}, settled: async () => {
				seen.push("settled");
				if (how.late !== undefined) signal(how.late);
			} };
			const status = await hs.runHeavy("test", [process.execPath, "-e", script], { env: { PATH: process.env.PATH, ZGW_HEAVY_SLOT: how.outer, ZGW_HEAVY_SLOTS: how.slots }, dir: join(dir, "slots"), cwd: dir,
				limitMs: how.limitMs ?? 60_000, reader: null, notice: () => {}, tree: () => tree, signals: (stop) => {
					signal = stop;
					return () => {};
				} });
			return [status, ...seen];
		};
		deepStrictEqual(await run("process.exit(0)"), [0, "release"]);
		deepStrictEqual(await run("process.exit(3)"), [3, "settled", "release"]);
		// The console of an agent's command was closed: the command heard of it first, and what it left must end too.
		deepStrictEqual(await run("process.exit(3)", { late: "SIGINT" }), [130, "settled", "stop"]);
		deepStrictEqual(await run("process.exit(4)", { outer: "test" }), [4, "release"]);
		deepStrictEqual(await run("process.exit(5)", { slots: "off" }), [5, "settled", "release"]);
		deepStrictEqual(await run("setInterval(() => {}, 1000)", { limitMs: 300 }), [124, "stop"]);
	}) },
	{ name: "700: reap asks with the file a process wrote, so what a stranger's pid seems to hold is removed", run: ({ hs }) => withDir((dir) => {
		for (const name of ["total-1", "test-1", ".claim-test-2-40", ".reap-total-1"]) held(dir, name, 40);
		// Another runner cleans up test-1 at this moment.
		held(dir, "total-2", 41);
		held(dir, ".reap-test-1", 41);
		for (const pid of [40, 41]) for (const name of [`.wait-${pid}.json`, `.wait-${pid}.order.json`, `.cancel-${pid}`, `.end-1-${pid}.tmp`]) writeFileSync(join(dir, name), "{}");
		// Pid 40 runs, but the process that has it now wrote none of these files. A cancel file is the canceller's, so it stays.
		deepStrictEqual(hs.reap(dir, (pid, file) => pid === 41 || file === undefined), [40]);
		deepStrictEqual(readdirSync(dir).sort(), [".cancel-40", ".cancel-41", ".end-1-41.tmp", ".reap-test-1", ".wait-41.json", ".wait-41.order.json", "test-1", "total-2"]);
	}) },
	{ name: "514: a test/mutation that is a file means no mutation tests", run: ({ hs }) => withDir((dir) => {
		strictEqual(hs.projectUsesMutation(project(dir, "file", ["test/mutation"])), false);
	}) },
	{ name: "514: reap removes wait markers, sidecars and cancel files of a dead pid whose number starts with 1", run: ({ hs }) => withDir((dir) => {
		const names = [".wait-1.json", ".wait-1.order.json", ".wait-123.tmp", ".cancel-1", ".cancel-123"];
		for (const name of names) writeFileSync(join(dir, name), "{}");
		hs.reap(dir, () => false);
		deepStrictEqual(readdirSync(dir).filter((name) => names.includes(name)), []);
	}) },
];

/** Two groups, because the mutation suite holds each to a time limit of its own: the claims and runs, then the rules on top of them. */
export const SLOT_GUARDS: readonly Guard<Modules>[] = [...PURE, ...PROCESS, ...DYNAMIC, ...NESTED, ...RACES, ...GAPS_C];
export const RULE_GUARDS: readonly Guard<Modules>[] = [...CANCEL_GUARDS, ...ORDER_GUARDS];
export { MEMORY_GUARDS };
export const GUARDS: readonly Guard<Modules>[] = [...SLOT_GUARDS, ...RULE_GUARDS, ...MEMORY_GUARDS];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ hs: await import(join(root, SCRIPT_FILE)) as Modules["hs"], script: join(root, SCRIPT_FILE) });
