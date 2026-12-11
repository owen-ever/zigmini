import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { readHeavySlots, type SlotInfo } from "../../src/heavy-slots.ts";

// Mutation guard tests for improvement 40 (host/heavy-slot.ts). They take the module and the script path as parameters
// so the mutation run can execute them against a mutated copy. Every slot directory is a fresh temp directory.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "host/heavy-slot.ts";
export interface Modules { readonly hs: typeof import("../../host/heavy-slot.ts"); readonly script: string }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export const KIND_CAPS", "export const TOTAL_CAP", "export const NOTICE_MS", "export const LEFTOVER_MS", "export const EXCLUSIVE_KINDS"]
		.map((anchor) => ({ file: SCRIPT_FILE, anchor, lines: 1 })),
	...[
		"export function isBypassed", "export function isExclusive", "export function needsSlot", "export function slotDir",
		"function slotNames", "function totalNames", "export function claim", "function discard", "function isLeftover", "export function reap",
		"export function holders",
		"export function tryAcquire", "export function waitLine", "export async function acquire", "export function parseArgs", "export function cleanEnv",
		"export function exitStatus", "export async function runHeavy", "export function nestedExclusive", "export function nestedLine",
	].map((anchor) => ({ file: SCRIPT_FILE, anchor })),
];

const ALIVE = () => true;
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
			command: INFO.command, startedAt: INFO.startedAt, session: INFO.session, root: null }]);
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
		deepStrictEqual(hs.parseArgs(["run", "test", "--", "bun", "--", "x"]), { kind: "test", command: ["bun", "--", "x"], clean: false });
		deepStrictEqual(hs.parseArgs(["run", "omo-check", "bun", "test"]), { kind: "omo-check", command: ["bun", "test"], clean: false });
		// Bug 558: the clean environment option comes before the command, with or without `--`.
		deepStrictEqual(hs.parseArgs(["run", "test", "--clean-env", "--", "bun", "--clean-env"]), { kind: "test", command: ["bun", "--clean-env"], clean: true });
		deepStrictEqual(hs.parseArgs(["run", "mutation", "--clean-env", "bun"]), { kind: "mutation", command: ["bun"], clean: true });
		for (const args of [["run", "total", "--", "x"], ["run", "test", "--"], ["run", "test"], ["go", "test", "--", "x"], [], ["run", "test", "--clean-env"],
			["run", "test", "--clean-env", "--"]]) {
			ok("error" in hs.parseArgs(args), JSON.stringify(args));
		}
		const unknown = hs.parseArgs(["run", "gpu", "--", "x"]);
		ok("error" in unknown && unknown.error.includes("gpu"), "the error names the unknown kind");
		strictEqual(hs.isKind("toString"), false);
		strictEqual(hs.isKind("android"), true);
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
		ok(line.includes("omo-check") && line.includes("bun run heavy mutation -- bash android/build.sh mutation 1"), line);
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
		deepStrictEqual(readdirSync(slots), []);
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
	{ name: "sigterm-and-sigint-release-the-slot", run: ({ script }) => withDir(async (dir) => {
		for (const [signal, expected] of [["SIGTERM", 143], ["SIGINT", 130]] as const) {
			const fifo = join(dir, `release-${signal}`);
			Bun.spawnSync(["mkfifo", fifo]);
			const runner = Bun.spawn(["bun", script, "run", "test", "--", "sh", "-c", 'echo started; read x < "$FIFO"'], {
				env: { PATH: process.env.PATH, HOME: dir, ZGW_HOME: dir, FIFO: fifo }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			});
			try {
				const reader = runner.stdout.getReader();
				const first = await within(reader.read(), 10_000, `${signal}: child did not start`);
				ok(new TextDecoder().decode(first.value).includes("started"), signal);
				deepStrictEqual(readdirSync(join(dir, "heavy-slots")).sort(), ["test-1", "total-1"]);
				runner.kill(signal);
				strictEqual(await within(runner.exited, 10_000, `${signal}: runner did not exit`), expected, signal);
				deepStrictEqual(readdirSync(join(dir, "heavy-slots")), [], `${signal} left a slot`);
			} finally {
				runner.kill("SIGKILL");
				writeFileSync(fifo, "go\n");
			}
		}
	}) },
];

export const GUARDS: readonly Guard<Modules>[] = [...PURE, ...PROCESS];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ hs: await import(join(root, SCRIPT_FILE)) as Modules["hs"], script: join(root, SCRIPT_FILE) });
