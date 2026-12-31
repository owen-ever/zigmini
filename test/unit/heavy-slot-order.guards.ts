import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import { heavyQueue } from "../../src/heavy-queue.ts";
import { appendDuration, commandKey, readDurations, readRunOrder, runOrderName, writeWorkOrder } from "../../src/heavy-schedule.ts";
import { reasonWord } from "../../src/heavy-words.ts";
import { endRecordName, HEAVY_LIMIT_MS, readHeavySlots, slotInfo, slotRun, type Kind, type SlotInfo } from "../../src/heavy-slots.ts";
import * as before514 from "../fixtures/heavy-slots-481993b38.ts";
import { turn } from "../../src/heavy-turn.ts";
import type { Modules } from "./heavy-slot.guards.ts";

// Improvement 514 todo 10 part 2: the waiting order through the real acquire loop of the engine, with a fake clock and fake
// pids in one process. Every waiter polls once per tick (the engine's 500 ms), in the order it started to wait. They run as
// part of the heavy-slot guards (GUARDS in heavy-slot.guards.ts), so the heavy-slot mutation suite runs them too.

type Hs = Modules["hs"];
const NOW = Date.parse("2026-12-22T09:00:00.000Z");
const MIN = 60_000;
const TICK = 500;
const iso = (ms: number) => new Date(ms).toISOString();
const info = (pid: number, kind: Kind, requestedAt: number): SlotInfo => ({ v: 1, kind, command: `job ${pid}`, startedAt: iso(requestedAt), session: null });
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function withDir(body: (dir: string) => void | Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-heavy-order-")));
	return Promise.resolve().then(() => body(dir)).finally(() => rmSync(dir, { recursive: true, force: true }));
}

/** Waiters and holders of one slot folder under a fake clock; a waiter's sleep returns at the next tick. */
class Queue {
	t = NOW;
	readonly live = new Set<number>();
	readonly claims: number[] = [];
	readonly claimTimes = new Map<number, number>();
	readonly errors: unknown[] = [];
	readonly notices: [number, string][] = [];
	private readonly slots = new Map<number, { release(): void }>();
	private sleepers: (() => void)[] = [];
	readonly alive = (pid: number) => this.live.has(pid);

	constructor(private readonly hs: Hs, readonly dir: string) {}

	/** Two successful runs of `key`, so its estimate is `minutes`. */
	history(key: string, minutes: number, kind: Kind = "test"): void {
		for (const _ of [0, 1]) appendDuration(this.dir, { v: 1, kind, key, ms: minutes * MIN, waitMs: 0, exit: 0, at: iso(NOW - MIN) });
	}

	wait(pid: number, kind: Kind, key: string | null, requestedAt = this.t): void {
		this.live.add(pid);
		const sleep = () => new Promise<void>((resolve) => this.sleepers.push(resolve));
		const notice = (line: string) => { this.notices.push([pid, line]); };
		const options = { pid, alive: this.alive, now: () => this.t, sleep, notice, random: () => 0.5, key };
		void this.hs.acquire(this.dir, kind, options, info(pid, kind, requestedAt))
			.then((slot) => {
				this.claims.push(pid);
				this.claimTimes.set(pid, this.t);
				this.slots.set(pid, slot);
			}, (error: unknown) => this.errors.push(error));
	}

	/** A command that holds a slot now; `claimedAt` gives it a run record. */
	hold(pid: number, kind: Kind = "test", requestedAt = NOW - MIN, claimedAt?: number): void {
		this.live.add(pid);
		const run = claimedAt === undefined ? undefined : slotRun(HEAVY_LIMIT_MS.test, new Date(claimedAt));
		const slot = this.hs.tryAcquire(this.dir, kind, pid, this.alive, info(pid, kind, requestedAt), run);
		ok(slot, `holder ${pid} got no slot`);
		this.slots.set(pid, slot);
	}

	release(pid: number): void {
		this.slots.get(pid)!.release();
		this.live.delete(pid);
	}

	async tick(count = 1): Promise<void> {
		for (let i = 0; i < count; i++) {
			this.t += TICK;
			for (const wake of this.sleepers.splice(0)) wake();
			await flush();
		}
	}

	async until(done: () => boolean, ticks = 40): Promise<void> {
		await flush();
		for (let i = 0; i < ticks && !done(); i++) await this.tick();
		deepStrictEqual(this.errors, []);
		ok(done(), `not reached after ${ticks} ticks; claims ${this.claims.join(",")}`);
	}
}

function withQueue(hs: Hs, body: (q: Queue) => Promise<void>): Promise<void> {
	return withDir(async (dir) => body(new Queue(hs, dir)));
}

/** A `git` that never answers, first on PATH while `body` runs; every such process is killed afterwards. */
async function withHangingGit(dir: string, body: () => Promise<void>): Promise<void> {
	const bin = join(dir, "bin");
	const pids = join(dir, "git-pids");
	mkdirSync(bin);
	writeFileSync(join(bin, "git"), `#!/bin/sh\n[ "$1" = first-start ] && exit 0\necho $$ >> "${pids}"\nexec sleep 30\n`);
	chmodSync(join(bin, "git"), 0o755);
	// Bug 786: the first start of a new program takes 213 to 298 ms on this Mac, later ones a few ms. With the 100 ms the guards give a
	// git, the calls of the first two steps were killed before their first line; so that start is over before a guard counts.
	await Bun.spawn([join(bin, "git"), "first-start"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).exited;
	const path = process.env.PATH;
	process.env.PATH = `${bin}:${path}`;
	try {
		await body();
	} finally {
		process.env.PATH = path;
		for (const pid of existsSync(pids) ? readFileSync(pids, "utf8").trim().split("\n").map(Number) : []) {
			try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
		}
	}
}

/** A git work tree with one committed file, t.txt. */
function repository(dir: string): string {
	const root = join(dir, "repo");
	mkdirSync(root);
	writeFileSync(join(root, "t.txt"), "1\n");
	for (const args of [["init", "-q"], ["add", "t.txt"], ["commit", "-q", "-m", "fixture"]]) {
		const result = Bun.spawnSync(["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args]);
		strictEqual(result.exitCode, 0, `git ${args[0]}: ${result.stderr.toString()}`);
	}
	return root;
}

function living(file: string): number[] {
	const pids = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map(Number) : [];
	return pids.filter((pid) => {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	});
}

/** A capacity file the gateway would publish now, so tryAcquire (which reads the real clock) uses `total`. */
function capacityNow(dir: string, total: number): void {
	writeFileSync(join(dir, ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total, ceiling: 8, reason: "normal", at: new Date().toISOString(), pid: 1 }));
}

async function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
	let timer: Timer | undefined;
	try {
		return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(what)), ms); })]);
	} finally {
		clearTimeout(timer);
	}
}

const stopAfter = (ms: number, signal: "SIGINT" | "SIGTERM") => (stop: (signal: "SIGINT" | "SIGTERM") => void) => {
	const timer = setTimeout(() => stop(signal), ms);
	return () => clearTimeout(timer);
};

export const ORDER_GUARDS: readonly Guard<Modules>[] = [
	{ name: "514 B: through the acquire loop a 4-minute command claims before an earlier 60-minute one and publishes its record", run: ({ hs }) => withQueue(hs, async (q) => {
		q.history("k60", 60);
		q.history("k4", 4);
		q.hold(11);
		q.hold(12);
		q.wait(21, "test", "k60");
		await q.tick(10);
		q.wait(22, "test", "k4");
		await q.tick(2);
		q.release(11);
		await q.until(() => q.claims.length === 1);
		deepStrictEqual(q.claims, [22]);
		deepStrictEqual(readRunOrder(join(q.dir, "test-1", "order.json")), { v: 1, key: "k4", files: null, passedBy: 0 });
		deepStrictEqual(readdirSync(q.dir).filter((name) => name.startsWith(".wait-22")), []);
		q.release(12);
		await q.until(() => q.claims.length === 2);
		deepStrictEqual(q.claims, [22, 21]);
	}) },
	{ name: "514 B: through the acquire loop a 30-minute command does not claim before an earlier 60-minute one", run: ({ hs }) => withQueue(hs, async (q) => {
		q.history("k60", 60);
		q.history("k30", 30);
		q.hold(11);
		q.hold(12);
		q.wait(21, "test", "k60");
		await q.tick(10);
		q.wait(22, "test", "k30");
		await q.tick(2);
		q.release(11);
		await q.until(() => q.claims.length === 1);
		deepStrictEqual(q.claims, [21]);
	}) },
	{ name: "514 B: a waiter counts each later holder once, and after four of them a short command no longer passes it", run: ({ hs }) => withQueue(hs, async (q) => {
		q.history("k60", 60);
		q.history("k4", 4);
		q.hold(11);
		q.hold(12);
		q.wait(21, "test", "k60");
		await q.tick(2);
		let holder = 11;
		for (const pid of [31, 32, 33, 34]) {
			q.release(holder);
			q.hold(pid, "test", q.t);
			holder = pid;
			await q.tick(3);
		}
		deepStrictEqual(readRunOrder(join(q.dir, runOrderName(21)))?.passedBy, 4);
		q.wait(22, "test", "k4");
		await q.tick(2);
		q.release(holder);
		await q.until(() => q.claims.length === 1);
		deepStrictEqual(q.claims, [21]);
	}) },
	{ name: "514 B: of five short commands behind a long one, four go first, then the long one", run: ({ hs }) => withQueue(hs, async (q) => {
		q.history("k60", 60);
		q.history("k4", 4);
		q.hold(11);
		q.hold(12);
		q.wait(21, "test", "k60");
		await q.tick(2);
		for (const pid of [22, 23, 24, 25, 26]) {
			q.wait(pid, "test", "k4");
			await q.tick(2);
		}
		q.release(11);
		const released = new Set<number>();
		for (let i = 0; i < 200 && q.claims.length < 6; i++) {
			await q.tick();
			for (const pid of q.claims) {
				if (released.has(pid) || q.t - q.claimTimes.get(pid)! < 2 * TICK) continue;
				released.add(pid);
				q.release(pid);
			}
		}
		deepStrictEqual(q.claims, [22, 23, 24, 25, 21, 26]);
	}) },
	{ name: "514 B: two requests of the same second go by the age of their work", run: ({ hs }) => withQueue(hs, async (q) => {
		q.hold(11);
		q.hold(12);
		q.t = NOW + 1_000;
		q.wait(21, "test", null, NOW + 100);
		q.wait(22, "test", null, NOW + 900);
		writeWorkOrder(q.dir, new Map([
			[21, { startedAt: NOW + 100, createdAt: NOW - 5 * MIN, priority: null }],
			[22, { startedAt: NOW + 900, createdAt: NOW - 10 * MIN, priority: null }],
		]));
		await q.tick(2);
		q.release(11);
		await q.until(() => q.claims.length === 1);
		deepStrictEqual(q.claims, [22]);
	}) },
	{ name: "514 B: a waiter the operator put first claims first, though it asked last", run: ({ hs }) => withQueue(hs, async (q) => {
		q.hold(11);
		q.hold(12);
		q.wait(21, "test", null, NOW);
		q.wait(22, "test", null, NOW + 1_000);
		q.wait(23, "test", null, NOW + 2_000);
		writeWorkOrder(q.dir, new Map([[23, { startedAt: NOW + 2_000, createdAt: null, priority: 0 }]]));
		await q.tick(2);
		q.release(11);
		await q.until(() => q.claims.length === 1);
		deepStrictEqual(q.claims, [23]);
	}) },
	{ name: "514 B: a newcomer behind a waiter whose kind is full waits one second with its marker and record, then claims", run: ({ hs }) => withQueue(hs, async (q) => {
		q.hold(11, "android");
		q.wait(21, "android", null);
		await q.tick(2);
		const arrived = q.t;
		q.wait(22, "test", null);
		await flush();
		deepStrictEqual([q.claims, existsSync(join(q.dir, ".wait-22.json")), readRunOrder(join(q.dir, runOrderName(22)))],
			[[], true, { v: 1, key: null, files: null, passedBy: 0 }]);
		deepStrictEqual(readHeavySlots(q.dir, q.alive).waiting.map(({ pid, command }) => [pid, command]), [[21, "job 21"], [22, "job 22"]]);
		await q.until(() => q.claims.length === 1);
		deepStrictEqual([q.claims, q.claimTimes.get(22)! - arrived], [[22], 1_000]);
		deepStrictEqual(readdirSync(q.dir).filter((name) => name.startsWith(".wait-22")), []);
	}) },
	{ name: "514 B: a newcomer with nobody ahead claims at once and never writes a marker", run: ({ hs }) => withQueue(hs, async (q) => {
		q.wait(21, "test", null);
		await flush();
		deepStrictEqual([q.claims, readdirSync(q.dir).filter((name) => name.startsWith(".wait-"))], [[21], []]);
	}) },
	{ name: "514 B: beside an older copy's exclusive waiter only a command that fits the holders' remaining time backfills", run: ({ hs }) => withQueue(hs, async (q) => {
		q.history(commandKey("job 11")!, 30);
		q.history("k10", 10);
		q.history("k20", 20);
		q.hold(11, "test", NOW - 11 * MIN, NOW - 10 * MIN);
		writeFileSync(join(q.dir, ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total: 4, ceiling: 8, reason: "normal", at: iso(NOW), pid: 1 }));
		// Improvement 514 E: only a copy from before 514 E still waits to run alone (its exclusive-wait folder).
		q.live.add(21);
		mkdirSync(join(q.dir, "exclusive-wait"));
		writeFileSync(join(q.dir, "exclusive-wait", "pid"), "21\n");
		await q.tick();
		q.wait(22, "test", "k10");
		q.wait(23, "test", "k20");
		q.wait(24, "test", null);
		await q.until(() => q.claims.length === 1, 10);
		await q.tick(6);
		deepStrictEqual(q.claims, [22]);
	}) },
	{ name: "514 B: broken history, work order and sidecar files mean request order, and a waiter that never claims only delays", run: ({ hs }) => withQueue(hs, async (q) => {
		q.hold(11);
		q.hold(12);
		writeFileSync(join(q.dir, ".durations.jsonl"), "garbage\n{");
		writeFileSync(join(q.dir, ".work-order.json"), "{bad");
		q.live.add(31);
		writeFileSync(join(q.dir, ".wait-31.json"), JSON.stringify(info(31, "test", NOW - MIN)));
		writeFileSync(join(q.dir, runOrderName(31)), "nope");
		q.wait(21, "test", "k1");
		await q.tick();
		q.wait(22, "test", null);
		await q.tick(2);
		q.release(11);
		await q.until(() => q.claims.length === 1);
		deepStrictEqual(q.claims, [21]);
	}) },
	{ name: "514 B: two claimers that both stepped back part: the first in line claims at once, the second waits its second", run: ({ hs }) => withDir((dir) => {
		mkdirSync(join(dir, "total-3"));
		writeFileSync(join(dir, "total-3", "pid"), "3031\n");
		const all = () => true;
		const a = hs.attempt(dir, { kind: "test", pid: 41, alive: all, total: 2 });
		const b = hs.attempt(dir, { kind: "test", pid: 42, alive: all, total: 2 });
		const steps = [a, b, a, b, a, b, a, b].map((claimer) => claimer.next().value);
		deepStrictEqual(steps, ["reap", "reap", "claim total-1", "claim total-2", "claim test-1", "claim test-2", "recount", "recount"]);
		const end = (claimer: typeof a) => {
			for (;;) {
				const next = claimer.next();
				if (next.done) return next.value;
			}
		};
		deepStrictEqual([end(a), end(b)], ["collided", "collided"]);
		const after = (pid: number) => turn({ order: [41, 42], pid, usable: true, freeSince: NOW - 5_000, restart: true, now: NOW });
		deepStrictEqual([after(41).claim, after(42).claim], [true, false]);
		const held = end(hs.attempt(dir, { kind: "test", pid: 41, alive: all, total: 2 }));
		deepStrictEqual(typeof held === "object" ? held.names : held, ["total-1", "test-1"]);
	}) },
	{ name: "514 B: a finished run adds a history line on success and on failure, none after a cancel, a stop signal or the limit", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const base = { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, notice: () => {} };
		strictEqual(await within(hs.runHeavy("test", ["sh", "-c", "exit 0"], base), 10_000, "success"), 0);
		strictEqual(await within(hs.runHeavy("test", ["sh", "-c", "exit 3"], base), 10_000, "failure"), 3);
		strictEqual(await within(hs.runHeavy("test", ["sh", "-c", "sleep 30"], { ...base, limitMs: 200, graceMs: 100 }), 10_000, "limit"), 124);
		strictEqual(await within(hs.runHeavy("test", ["sh", "-c", "sleep 30"], { ...base, signals: stopAfter(200, "SIGINT"), graceMs: 100 }), 10_000, "signal"), 130);
		const cancel = ["sh", "-c", `echo {} > "${join(slots, `.cancel-${process.pid}`)}"; sleep 30`];
		strictEqual(await within(hs.runHeavy("test", cancel, { ...base, cancelPollMs: 20, graceMs: 100 }), 10_000, "cancel"), 143);
		deepStrictEqual(readDurations(slots).map(({ kind, key, exit }) => [kind, key, exit]),
			[["test", commandKey("sh -c exit 0"), 0], ["test", commandKey("sh -c exit 3"), 3]]);
	}) },
	{ name: "514 B: a history line that cannot be written is reported once and leaves the exit status alone", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		mkdirSync(join(slots, ".durations.jsonl"), { recursive: true });
		const notices: string[] = [];
		strictEqual(await hs.runHeavy("test", ["sh", "-c", "exit 4"], { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, notice: (line) => notices.push(line) }), 4);
		strictEqual(notices.filter((line) => line.startsWith("HEAVY_HISTORY_FAILED")).length, 1, notices.join("\n"));
	}) },
	{ name: "514 B: with the slots off a command runs without a slot but with its limit", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const notices: string[] = [];
		const status = await within(hs.runHeavy("test", ["sh", "-c", "sleep 30"], {
			env: { PATH: process.env.PATH, ZGW_HEAVY_SLOTS: "off" }, dir: slots, limitMs: 300, graceMs: 100, notice: (line) => notices.push(line), lang: "en",
		}), 10_000, "the limit did not stop the command without a slot");
		deepStrictEqual([status, notices, existsSync(slots)], [124, [hs.limitLine("test", 300, "en")], false]);
	}) },
	{ name: "514 A: a git that never answers neither holds the command nor its stop", run: ({ hs }) => withDir(async (dir) => withHangingGit(dir, async () => {
		const slots = join(dir, "slots");
		const status = await within(hs.runHeavy("test", ["sh", "-c", "exit 0"], {
			env: { PATH: process.env.PATH }, dir: slots, cwd: dir, notice: () => {}, signals: stopAfter(200, "SIGTERM"),
		}), 5_000, "the wait for the first input state held the stop");
		strictEqual(status, 143);
		const ready = hs.watchInput(dir, join(dir, "marker"), { gitLimitMs: 100 });
		await within(ready.ready, 3_000, "the first input state waited for the git that never answers");
		ready.stop();
	})) },
	{ name: "514 todo 16: the wait line gives kind, position, use, reason and expected start in Korean and English", run: ({ hs }) => {
		const at = new Date(2026, 11, 22, 9, 5).getTime();
		const known = { kind: "test", position: 2, used: 1, total: 2, reason: "cpu_busy", expectedStart: at, prioritized: false } as const;
		const unknown = { kind: "mutation", position: 1, used: 2, total: 2, reason: "a newer word", expectedStart: null, prioritized: true } as const;
		deepStrictEqual([hs.waitLine(known, "ko"), hs.waitLine(known, "en"), hs.waitLine(unknown, "ko"), hs.waitLine(unknown, "en")], [
			"헤비슬롯 대기: test 2번째 (사용 중 1/2, CPU 사용 많음, 예상 시작 09:05)",
			"Heavy slot wait: test, position 2 (in use 1/2, CPU busy, expected start 09:05)",
			"헤비슬롯 대기: mutation 1번째 (사용 중 2/2, 예상 없음, 운영자 지정)",
			"Heavy slot wait: mutation, position 1 (in use 2/2, no estimate, operator priority)",
		]);
	} },
	{ name: "993: below the most slots the wait line says that they can come back or what is lacking, and that running commands go on", run: ({ hs }) => {
		const view = { kind: "test", position: 1, used: 1, total: 1, ceiling: 4, reason: "normal", expectedStart: null, prioritized: false } as const;
		const part = (change: Partial<Parameters<Hs["waitLine"]>[0]>, lang: "ko" | "en" = "en") => /\((.*)\)$/.exec(hs.waitLine({ ...view, ...change }, lang))![1];
		deepStrictEqual([part({ used: 2 }, "ko"), part({ used: 2 })], [
			"사용 중 2/1, 최대 4개까지 다시 늘릴 수 있음, 먼저 시작한 명령은 끝까지 돕니다, 예상 없음",
			"in use 2/1, can grow back to 4, commands that already run go on to their end, no estimate",
		]);
		deepStrictEqual([part({ lacks: "memory" }), part({ lacks: "cpu" }), part({ lacks: "a newer word" }), part({ lacks: "toString" })],
			["too little free memory to grow back to 4 yet", "CPU too busy to grow back to 4 yet", "normal", "normal"].map((why) => `in use 1/1, ${why}, no estimate`));
		deepStrictEqual([part({ total: 4 }), part({ ceiling: undefined }), part({ reason: "memory_low", used: 3 }), part({ reason: "x", used: 2 })], ["in use 1/4, normal, no estimate", "in use 1/1, normal, no estimate",
			"in use 3/1, low memory, commands that already run go on to their end, no estimate", "in use 2/1, commands that already run go on to their end, no estimate"]);
	} },
	{ name: "992, 993: with one of four slots left and two commands running, the engine's wait line tells of the slots to come and starts the waiter with them", run: ({ hs }) => withQueue(hs, async (q) => {
		const publish = (total: number, more: object = {}) =>
			writeFileSync(join(q.dir, ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total, ceiling: 4, reason: "normal", ...more, at: iso(NOW), pid: 1 }));
		q.hold(11);
		q.hold(12);
		publish(1);
		q.wait(21, "test", null);
		await flush();
		publish(1, { lacks: "cpu" });
		q.wait(22, "test", null);
		await flush();
		const view = { kind: "test", used: 2, total: 1, ceiling: 4, reason: "normal", prioritized: false } as const;
		// The second slot only makes up for the two that run already.
		deepStrictEqual(q.notices, [[21, hs.waitLine({ ...view, position: 1, expectedStart: NOW + 2 * MIN }, "ko")], [22, hs.waitLine({ ...view, position: 2, lacks: "cpu", expectedStart: null }, "ko")]]);
	}) },
	{ name: "514 todo 16: the reason words are one list for the wait line and doctor, in both languages", run: () => {
		deepStrictEqual([reasonWord("disk_blocked", "ko"), reasonWord("disk_blocked", "en"), reasonWord("default", "en"), reasonWord("toString", "en"), reasonWord("x", "ko")],
			["디스크 부족, 새 명령 멈춤", "disk nearly full, new commands held", "default", null, null]);
	} },
	{ name: "514 todo 16: the engine's wait line shows the position and expected start of the queue view the cards read", run: ({ hs }) => withQueue(hs, async (q) => {
		q.history(commandKey("job 11")!, 30);
		q.history("k5", 5);
		q.hold(11, "test", NOW - 11 * MIN, NOW - 10 * MIN);
		q.hold(12);
		q.wait(21, "test", "k5");
		await flush();
		const entry = heavyQueue(q.dir, readHeavySlots(q.dir, q.alive, NOW), NOW).waiting.find(({ wait }) => wait.pid === 21)!;
		strictEqual(entry.expectedStart, NOW + 20 * MIN);
		const view = { kind: "test", position: entry.position, used: 2, total: 2, reason: "default", expectedStart: entry.expectedStart, prioritized: entry.prioritized } as const;
		deepStrictEqual(q.notices, [[21, hs.waitLine(view, "ko")]]);
	}) },
	{ name: "514 B: every round of the acquire loop reaches a real timer, and a stop that came before the wait ends it at once", run: ({ hs }) => withDir(async (dir) => {
		const all = () => true;
		for (const pid of [11, 12]) ok(hs.tryAcquire(dir, "test", pid, all, info(pid, "test", Date.now())));
		let ticks = 0;
		const ticker = setInterval(() => { ticks++; }, 5);
		try {
			const stop = Promise.withResolvers<"SIGTERM">();
			const timer = setTimeout(() => stop.resolve("SIGTERM"), 150);
			const waited = hs.acquire(dir, "test", { pid: 21, alive: all, pollMs: 20, notice: () => {}, stop: stop.promise });
			const ended = await within(waited.then(() => "claimed", (error: Error) => error.name), 3_000, "the wait did not end after the stop");
			clearTimeout(timer);
			deepStrictEqual([ended, ticks >= 10], ["HeavyStopped", true]);
			const early = hs.acquire(dir, "test", { pid: 22, alive: all, pollMs: 60_000, notice: () => {}, stop: Promise.resolve("SIGTERM" as const) });
			strictEqual(await within(early.then(() => "claimed", (error: Error) => error.name), 2_000, "a stop before the wait waited a poll"), "HeavyStopped");
		} finally {
			clearInterval(ticker);
		}
	}) },
	{ name: "514 B: a record that cannot be written at an overtake is told once and the waiter still gets its slot", run: ({ hs }) => withQueue(hs, async (q) => {
		q.hold(11);
		q.hold(12);
		q.wait(21, "test", null);
		await q.tick();
		mkdirSync(join(q.dir, ".wait-21.order.tmp"));
		for (const [gone, pid] of [[11, 31], [31, 32]] as const) {
			q.release(gone);
			q.hold(pid, "test", q.t);
			await q.tick(2);
		}
		q.release(32);
		await q.until(() => q.claims.length === 1);
		deepStrictEqual([q.claims, q.notices.filter(([, line]) => line.startsWith("HEAVY_ORDER_UNWRITABLE")).length, existsSync(join(q.dir, ".wait-21.order.tmp"))],
			[[21], 1, false]);
	}) },
	{ name: "514 F4: without --limit the parser gives no limit, so a run without a slot has none; a given --limit stays", run: ({ hs }) => {
		const limitOf = (args: string[]) => { const parsed = hs.parseArgs(args); return "limitMs" in parsed ? parsed.limitMs : "error"; };
		deepStrictEqual([limitOf(["run", "build", "--", "make"]), limitOf(["run", "build", "--limit", "5", "--", "make"])], [null, 300_000]);
	} },
	{ name: "514 F4: one exclusive run that holds every total slot counts as all of them in the wait line", run: ({ hs }) => withDir(async (dir) => {
		const all = () => true;
		writeFileSync(join(dir, ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total: 4, ceiling: 8, reason: "normal", at: iso(NOW), pid: 1 }));
		for (const name of ["total-1", "total-2", "total-3", "total-4", "mutation-1"]) {
			mkdirSync(join(dir, name));
			writeFileSync(join(dir, name, "pid"), "71\n");
		}
		const notices: string[] = [];
		const stop = Promise.withResolvers<"SIGTERM">();
		const waiting = hs.acquire(dir, "test", { pid: 72, alive: all, now: () => NOW, notice: (line) => { notices.push(line); stop.resolve("SIGTERM"); }, stop: stop.promise,
			sleep: () => new Promise<void>(() => {}) }, info(72, "test", NOW)).then(() => "claimed", (error: Error) => error.name);
		strictEqual(await waiting, "HeavyStopped");
		deepStrictEqual(notices.map((line) => /\d+\/\d+/.exec(line)?.[0]), ["4/4"]);
	}) },
	{ name: "514 F2: reap removes the record temp file of a dead waiter and keeps a live one's", run: ({ hs }) => withDir((dir) => {
		for (const name of [".wait-41.order.tmp", ".wait-42.order.tmp"]) writeFileSync(join(dir, name), "{}");
		hs.reap(dir, (pid) => pid === 42);
		deepStrictEqual(readdirSync(dir), [".wait-42.order.tmp"]);
	}) },
	{ name: "514 F2: an end record that cannot be written is told once; the status, the history line and the release stay", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		mkdirSync(join(slots, endRecordName(iso(NOW), process.pid).replace(/\.json$/, ".tmp")), { recursive: true });
		const notices: string[] = [];
		const status = await within(hs.runHeavy("test", ["sh", "-c", "exit 4"], { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, now: () => NOW,
			notice: (line) => notices.push(line) }), 10_000, "the run did not end");
		deepStrictEqual([status, notices.filter((line) => line.startsWith("HEAVY_END_FAILED")).length, readDurations(slots).length,
			readdirSync(slots).filter((name) => !name.startsWith("."))], [4, 1, 1, []]);
	}) },
	{ name: "514 F2: an input mark that cannot be written ends only the input check; the status, end record and slot stay right", run: ({ hs }) => withDir(async (dir) => {
		const root = repository(dir);
		const slots = join(dir, "slots");
		const blocker = join(slots, "test-1", "input-changed.json.tmp");
		const notices: string[] = [];
		const status = await within(hs.runHeavy("test", ["sh", "-c", `mkdir -p "${blocker}"; echo y >> "${join(root, "t.txt")}"; sleep 0.5; exit 3`], {
			env: { PATH: process.env.PATH }, dir: slots, cwd: root, inputCheckMs: 20, notice: (line) => notices.push(line),
		}), 10_000, "the run did not end");
		deepStrictEqual([status, notices.filter((line) => line.startsWith("HEAVY_INPUT_FAILED")).length, readHeavySlots(slots, () => false).ended.length,
			readdirSync(slots).filter((name) => !name.startsWith("."))], [3, 1, 1, []]);
	}) },
	{ name: "514 F2: a cancel poll that fails is told once and goes on; the status, end record and slot stay right", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		mkdirSync(join(slots, `.cancel-${process.pid}`, "x"), { recursive: true });
		const notices: string[] = [];
		const status = await within(hs.runHeavy("test", ["sh", "-c", "sleep 0.3; exit 3"], {
			env: { PATH: process.env.PATH }, dir: slots, cwd: dir, cancelPollMs: 20, notice: (line) => notices.push(line),
		}), 10_000, "the run did not end");
		deepStrictEqual([status, notices.filter((line) => line.startsWith("HEAVY_CANCEL_FAILED")).length, readHeavySlots(slots, () => false).ended.length,
			readdirSync(slots).filter((name) => !name.startsWith("."))], [3, 1, 1, []]);
	}) },
	{ name: "514 F2: a git that never answers is killed at its limit, so no check leaves a git process behind, also after stop", run: ({ hs }) => withDir(async (dir) => withHangingGit(dir, async () => {
		const pids = join(dir, "git-pids");
		const watch = hs.watchInput(dir, join(dir, "marker"), { intervalMs: 600_000, gitLimitMs: 100 });
		await within(watch.ready, 3_000, "the first state waited for the git");
		const left = [living(pids).length];
		for (let i = 0; i < 3; i++) {
			await within(watch.check(), 3_000, "a check waited for the git");
			left.push(living(pids).length);
		}
		watch.stop();
		await watch.check();
		left.push(living(pids).length);
		ok(readFileSync(pids, "utf8").trim().split("\n").length >= 4, "the fake git was not called");
		deepStrictEqual(left, [0, 0, 0, 0, 0]);
	})) },
	{ name: "514 F2: a commit id that could not be read in time is no changed input; a repository without a commit has a state", run: ({ hs }) => withDir(async (dir) => {
		const root = repository(dir);
		const bin = join(dir, "slow-bin"), hang = join(dir, "hang"), marker = join(dir, "marker"), real = Bun.which("git")!;
		mkdirSync(bin);
		// Only the read of the commit id hangs, and only while the file exists; every other call is the real git.
		writeFileSync(join(bin, "git"), `#!/bin/sh\nif [ -e "${hang}" ]; then for arg in "$@"; do [ "$arg" = "--verify" ] && exec sleep 30; done; fi\nexec "${real}" "$@"\n`);
		chmodSync(join(bin, "git"), 0o755);
		const path = process.env.PATH;
		process.env.PATH = `${bin}:${path}`;
		try {
			const watch = hs.watchInput(root, marker, { intervalMs: 600_000, gitLimitMs: 1_500 });
			await watch.ready;
			writeFileSync(hang, "");
			await watch.check();
			const whileHanging = existsSync(marker);
			rmSync(hang);
			await watch.check();
			const unchanged = existsSync(marker);
			writeFileSync(join(root, "t.txt"), "2\n");
			await watch.check();
			deepStrictEqual([whileHanging, unchanged, existsSync(marker)], [false, false, true]);
			watch.stop();
		} finally {
			process.env.PATH = path;
		}
		const fresh = join(dir, "fresh");
		mkdirSync(fresh);
		Bun.spawnSync(["git", "init", "-q", fresh]);
		ok(await hs.inputState(fresh) !== null, "a repository without a commit has no state");
	}) },
	{ name: "514 F2: a gateway from before 514 reads the new engine's holder and waiter records the same way", run: ({ hs }) => withDir(async (dir) => {
		const all = () => true;
		writeFileSync(join(dir, ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total: 1, ceiling: 8, reason: "normal", at: new Date().toISOString(), pid: 1 }));
		// The records as runHeavy builds them (slotInfo), so a change of their keys shows here.
		const record = (pid: number) => slotInfo("test", ["job", String(pid)], {}, new Date());
		const holder = await hs.acquire(dir, "test", { pid: 61, alive: all, notice: () => {}, key: "k1" }, record(61), 60_000);
		writeFileSync(join(dir, "test-1", "input-changed.json"), JSON.stringify({ at: new Date().toISOString() }));
		for (const name of [".durations.jsonl", ".work-order.json", ".cancel-63"]) writeFileSync(join(dir, name), "{}");
		const stop = Promise.withResolvers<"SIGTERM">();
		const slept = Promise.withResolvers<void>();
		const waiting = hs.acquire(dir, "test", { pid: 62, alive: all, notice: () => {}, key: "k2", stop: stop.promise,
			sleep: () => { slept.resolve(); return new Promise<void>(() => {}); } }, record(62)).then(() => "claimed", (error: Error) => error.name);
		await slept.promise;
		try {
			ok(existsSync(join(dir, "test-1", "order.json")) && existsSync(join(dir, "test-1", "run.json")) && existsSync(join(dir, runOrderName(62))), readdirSync(dir).join(","));
			const old = before514.readHeavySlots(dir, all, Date.now());
			const now = readHeavySlots(dir, all, Date.now());
			const same = <T extends object>(older: T, newer: object) => Object.fromEntries(Object.keys(older).map((key) => [key, (newer as Record<string, unknown>)[key]]));
			deepStrictEqual([old.holders.length, old.waiting.length, old.holders[0]?.command, old.waiting[0]?.command], [1, 1, "job 61", "job 62"]);
			deepStrictEqual(old.holders[0], same(old.holders[0]!, now.holders[0]!));
			deepStrictEqual(old.waiting[0], same(old.waiting[0]!, now.waiting[0]!));
		} finally {
			stop.resolve("SIGTERM");
			strictEqual(await waiting, "HeavyStopped");
			holder.release();
		}
	}) },
	{ name: "514 E half: at a total of 4 two mutation runs hold slots beside two tests, and a third mutation run waits", run: ({ hs }) => withDir((dir) => {
		const all = () => true;
		capacityNow(dir, 4);
		const got = (pid: number, kind: Kind) => hs.tryAcquire(dir, kind, pid, all)?.names ?? null;
		deepStrictEqual([got(81, "mutation"), got(82, "mutation"), got(83, "test"), got(84, "test"), got(85, "mutation")],
			[["total-1", "mutation-1"], ["total-2", "mutation-2"], ["total-3", "test-1"], ["total-4", "test-2"], null]);
	}) },
	{ name: "514 E half: at a total of 2 or 3 one mutation run runs beside others, and at 1 it runs alone", run: ({ hs }) => {
		const all = () => true;
		const outcome = (total: number) => {
			const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-heavy-half-")));
			try {
				capacityNow(dir, total);
				const got = (pid: number, kind: Kind) => hs.tryAcquire(dir, kind, pid, all) !== null;
				return [got(91, "mutation"), got(92, "test"), got(93, "mutation")];
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		};
		deepStrictEqual([outcome(2), outcome(3), outcome(1)], [[true, true, false], [true, true, false], [true, false, false]]);
	} },
	{ name: "514 E half: a new test starts while a mutation run of this engine waits", run: ({ hs }) => withDir(async (dir) => {
		const all = () => true;
		capacityNow(dir, 2);
		ok(hs.tryAcquire(dir, "mutation", 101, all));
		const stop = Promise.withResolvers<"SIGTERM">();
		const slept = Promise.withResolvers<void>();
		const waiting = hs.acquire(dir, "mutation", { pid: 102, alive: all, notice: () => {}, stop: stop.promise,
			sleep: () => { slept.resolve(); return new Promise<void>(() => {}); } }, info(102, "mutation", Date.now())).then(() => "claimed", (error: Error) => error.name);
		await slept.promise;
		try {
			deepStrictEqual([existsSync(join(dir, "exclusive-wait")), hs.tryAcquire(dir, "test", 103, all)?.names ?? null], [false, ["total-2", "test-1"]]);
		} finally {
			stop.resolve("SIGTERM");
			strictEqual(await waiting, "HeavyStopped");
		}
	}) },
	{ name: "514 E half: an older copy's exclusive waiter or exclusive run still keeps new starts out", run: ({ hs }) => withDir((dir) => {
		const all = () => true;
		capacityNow(dir, 4);
		mkdirSync(join(dir, "exclusive-wait"));
		writeFileSync(join(dir, "exclusive-wait", "pid"), "111\n");
		const blockedByWaiter = hs.tryAcquire(dir, "test", 112, all);
		rmSync(join(dir, "exclusive-wait"), { recursive: true });
		for (const name of ["total-1", "total-2", "mutation-1"]) {
			mkdirSync(join(dir, name));
			writeFileSync(join(dir, name, "pid"), "113\n");
		}
		deepStrictEqual([blockedByWaiter, hs.tryAcquire(dir, "test", 114, all)], [null, null]);
	}) },
	{ name: "514 E half: the queue view starts a mutation waiter beside a mutation run under its cap, and still not beside an older exclusive waiter", run: ({ hs: _hs }) => withDir((dir) => {
		const all = () => true;
		capacityNow(dir, 4);
		for (const name of ["total-1", "mutation-1"]) {
			mkdirSync(join(dir, name));
			writeFileSync(join(dir, name, "pid"), "121\n");
		}
		writeFileSync(join(dir, ".wait-122.json"), JSON.stringify(info(122, "mutation", Date.now())));
		// A waiter of this engine publishes its record before its marker (review of 514 E: without it, it is an older copy's).
		writeFileSync(join(dir, runOrderName(122)), JSON.stringify({ v: 1, key: null, files: null, passedBy: 0 }));
		const now = Date.now();
		const beside = heavyQueue(dir, readHeavySlots(dir, all, now), now).waiting.map(({ wait, expectedStart }) => [wait.pid, expectedStart]);
		mkdirSync(join(dir, "exclusive-wait"));
		writeFileSync(join(dir, "exclusive-wait", "pid"), "123\n");
		const behind = heavyQueue(dir, readHeavySlots(dir, all, now), now).waiting.map(({ wait, expectedStart }) => [wait.pid, expectedStart]);
		// The older copy's waiter has no wait marker here, so no request time: it ranks last, and still nothing starts beside it.
		deepStrictEqual([beside, behind], [[[122, now]], [[122, null], [123, null]]]);
	}) },
	{ name: "514 E review: a waiting mutation run whose record could not be written holds back no claim of another command", run: ({ hs }) => withQueue(hs, async (q) => {
		q.hold(11, "test");
		q.hold(12, "mutation");
		mkdirSync(join(q.dir, ".wait-21.order.tmp"));
		q.wait(21, "mutation", null);
		await q.tick(2);
		q.wait(22, "test", null);
		await q.tick(2);
		q.release(11);
		await q.until(() => q.claims.length === 1);
		deepStrictEqual([q.claims, existsSync(join(q.dir, runOrderName(21))), q.notices.filter(([pid, line]) => pid === 21 && line.startsWith("HEAVY_ORDER_UNWRITABLE")).length],
			[[22], false, 1]);
	}) },
	{ name: "514: texts name the command the caller used, and the English refusal reads right", run: ({ hs }) => {
		const repo = hs.parseArgs(["go"], "en");
		const cli = hs.parseArgs(["go"], "en", "cli");
		ok("error" in repo && repo.error.includes("bun run heavy <") && repo.error.includes("bun run heavy cancel") && !repo.error.includes("zigmini"), JSON.stringify(repo));
		ok("error" in cli && cli.error.includes("zigmini heavy <") && cli.error.includes("zigmini heavy cancel") && !cli.error.includes("bun "), JSON.stringify(cli));
		const nested = hs.nestedLine("test", "mutation", ["x"], "en", "cli");
		ok(nested.includes("Inside the test slot") && !nested.includes("an test") && nested.includes("zigmini heavy mutation -- x"), nested);
	} },
];
