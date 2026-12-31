import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { heavyQueue } from "../../src/heavy-queue.ts";
import { useKey } from "../../src/heavy-command.ts";
import { appendDuration, commandKey, type DurationLine, HISTORY_KEEP, readDurations, readRunOrder, runOrderName, writeRunOrder } from "../../src/heavy-schedule.ts";
import { readHeavySlots, slotRun, type SlotInfo } from "../../src/heavy-slots.ts";
import { heavySlotsEnabled } from "../../src/heavy-switch.ts";
import { commandUse, type FirstRunPolicy } from "../../src/heavy-use.ts";
import type { HostMemory } from "../../src/runtime/resource-sample.ts";
import { type Machine, processReader, type ProcessReader } from "../../src/runtime/tree-use.ts";
import type { Guard } from "../fixtures/mutation.ts";
import type { Modules } from "./heavy-slot.guards.ts";

// Improvement 741: the memory rule through the real acquire loop, with a fake clock, fake pids and a pretended Mac. They run
// as part of the heavy-slot guards (GUARDS in heavy-slot.guards.ts), so the heavy-slot mutation suite runs them too.

type Hs = Modules["hs"];
const NOW = Date.parse("2026-12-24T00:00:00.000Z");
const GIB = 1024 ** 3, MIN = 60_000, TICK = 5_000;
const iso = (ms: number) => new Date(ms).toISOString();
const info = (pid: number, at: number): SlotInfo => ({ v: 1, kind: "test", command: `job ${pid}`, startedAt: iso(at), session: null });
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
/** The decided policy, and the two the operator can still choose by changing its values. */
const DECIDED: FirstRunPolicy = { aloneMs: 3 * MIN, settledMs: MIN, besideBytes: 4 * GIB, kindCommands: 20, admitMeasured: true };
const NOTHING_ENTERS: FirstRunPolicy = { ...DECIDED, admitMeasured: false };
const ALONE_TO_THE_END: FirstRunPolicy = { ...DECIDED, aloneMs: Infinity, settledMs: Infinity, besideBytes: Infinity, kindCommands: Infinity, admitMeasured: false };

function withDir(body: (dir: string) => void | Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-heavy-memory-")));
	return Promise.resolve().then(() => body(dir)).finally(() => rmSync(dir, { recursive: true, force: true }));
}

interface Job {
	readonly kind?: "android" | "test" | "mutation";
	readonly history?: readonly DurationLine[];
	readonly ms: number;
	/** In GiB, by the time since its start. */
	readonly use: (ms: number) => number;
	first?: boolean;
	/** In GiB; a first run has the policy's. */
	need?: number;
	readonly key?: string;
}

/** Commands on a pretended Mac with `free` GiB for them and eight slots; time moves in ticks, and each job ends by itself. */
class Mac {
	total = 8;
	/** Improvement 969: each run writes its use file as the real runner does; without it nobody knows when its memory last grew. */
	runners = false;
	machines: (elapsed: number) => readonly Machine[] = () => [];
	t = NOW;
	/** Every slot of the pool that was taken when a command asked for the free memory, also between two polls. */
	readonly slotsSeen = new Set<string>();
	/** The most memory in use at one time, in GiB. */
	peak = 0;
	readonly starts = new Map<number, number>();
	readonly ends = new Map<number, number>();
	readonly notices: [number, string][] = [];
	readonly errors: unknown[] = [];
	private readonly jobs = new Map<number, Job>();
	private readonly live = new Set<number>();
	private readonly slots = new Map<number, { readonly names: readonly string[]; release(): void }>();
	private readonly writers = new Map<number, () => void>();
	private readonly stops = new Map<number, (signal: "SIGTERM") => void>();
	private sleepers = new Map<number, () => void>();

	constructor(private readonly hs: Hs, readonly dir: string, private readonly free: number, private readonly policy: FirstRunPolicy | null = DECIDED) {
		this.publish();
	}

	readonly alive = (pid: number) => this.live.has(pid);
	private publish(): void {
		writeFileSync(join(this.dir, ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total: this.total, ceiling: 8, reason: "normal", at: iso(this.t), pid: 1 }));
	}
	private useOf(pid: number): number {
		const start = this.starts.get(pid);
		return start === undefined || this.ends.has(pid) ? 0 : this.jobs.get(pid)!.use(this.t - start);
	}
	used(): number {
		return [...this.starts.keys()].reduce((sum, pid) => sum + this.useOf(pid), 0);
	}
	minutes(pid: number): number | null {
		const start = this.starts.get(pid);
		return start === undefined ? null : Math.floor((start - NOW) / MIN);
	}
	/** Every job that still waits is known from now on. */
	learn(need: number): void {
		for (const job of this.jobs.values()) Object.assign(job, { first: false, need });
	}

	ask(pid: number, job: Job): void {
		this.publish();
		this.jobs.set(pid, job);
		this.live.add(pid);
		const { policy } = this;
		const kind = job.kind ?? "test";
		const stop = Promise.withResolvers<"SIGTERM">();
		this.stops.set(pid, stop.resolve);
		const memory = policy === null ? {} : { memory: {
			expected: () => job.history ? commandUse(job.history, "c", this.t, policy, kind) : job.first ? { first: true, need: policy.besideBytes } : { first: false, need: job.need! * GIB },
			machines: () => this.machines(this.t - NOW),
			available: () => {
				for (const name of readdirSync(this.dir)) if (name.startsWith("total-")) this.slotsSeen.add(name);
				return (this.free - this.used()) * GIB;
			},
			bytesOf: (other: number) => this.useOf(other) * GIB, policy,
		} };
		void this.hs.acquire(this.dir, kind, {
			pid, alive: this.alive, now: () => this.t, random: () => 0.5, key: job.key ?? null, lang: "en", stop: stop.promise,
			sleep: () => new Promise<void>((resolve) => this.sleepers.set(pid, resolve)), notice: (text) => { this.notices.push([pid, text]); }, ...memory,
		}, { ...info(pid, this.t), kind }, 150 * MIN).then((slot) => {
			this.starts.set(pid, this.t);
			this.slots.set(pid, slot);
			if (this.runners) this.writers.set(pid, this.writer(pid, join(this.dir, slot.names.find((name) => name.startsWith(`${kind}-`))!)));
			this.peak = Math.max(this.peak, this.used());
		}, (error: unknown) => { this.errors.push(error); });
	}

	/** The real writer of the use file; the file gets the time of this Mac when it changed. */
	private writer(pid: number, slot: string): () => void {
		const file = join(slot, "use.txt"), write = this.hs.useWriter(slot, (error) => { this.errors.push(error); });
		let size = 0;
		const record = () => {
			write(Math.round(this.useOf(pid) * GIB));
			const now = statSync(file).size;
			if (now !== size) utimesSync(file, new Date(this.t), new Date(this.t));
			size = now;
		};
		record();
		return record;
	}

	async stop(pid: number): Promise<void> {
		this.stops.get(pid)!("SIGTERM");
		await flush();
		await flush();
	}

	async tick(count = 1, step = TICK, order?: readonly number[]): Promise<void> {
		for (let i = 0; i < count; i++) {
			this.t += step;
			for (const [pid, slot] of this.slots) {
				if (this.ends.has(pid) || this.t - this.starts.get(pid)! < this.jobs.get(pid)!.ms) continue;
				this.ends.set(pid, this.t);
				this.writers.delete(pid);
				slot.release();
				this.live.delete(pid);
			}
			for (const record of this.writers.values()) record();
			this.publish();
			const sleepers = this.sleepers;
			this.sleepers = new Map();
			for (const pid of new Set([...(order ?? []), ...sleepers.keys()])) sleepers.get(pid)?.();
			await flush();
			this.peak = Math.max(this.peak, this.used());
		}
	}

	/** Runs to `minute` of the clock. */
	async to(minute: number): Promise<void> {
		await flush();
		while (this.t < NOW + minute * MIN) await this.tick();
	}
	async until(done: () => boolean, minutes = 200): Promise<void> {
		await flush();
		for (const end = this.t + minutes * MIN; !done() && this.t < end;) await this.tick();
		ok(done(), `not reached; started ${[...this.starts.keys()].join(",")}`);
	}
	holdsNewStarts(): number | null {
		const file = join(this.dir, "exclusive-wait", "pid");
		return existsSync(file) ? Number(readFileSync(file, "utf8")) : null;
	}
	record(pid: number) {
		return readRunOrder(join(this.dir, runOrderName(pid)));
	}
}

const withMac = (hs: Hs, free: number, body: (mac: Mac) => Promise<void>, policy?: FirstRunPolicy | null) =>
	withDir((dir) => body(policy === undefined ? new Mac(hs, dir, free) : new Mac(hs, dir, free, policy)));
const steady = (gib: number, minutes: number, change: Partial<Job> = {}): Job => ({ ms: minutes * MIN, use: () => gib, need: gib, ...change });
/** The type checks of 2026-12-23: 5.8 GiB each within seconds. */
const typeCheck = (): Job => ({ ms: MIN, use: (ms) => ms < TICK ? 1 : 5.8, first: true });

/** Whether a command that needs `need` GiB may claim beside the claims in `dir`, each using `used` GiB, with 10 GiB available. */
function beside(hs: Hs, dir: string, need: number, used: number, first = false): string {
	const outcome = hs.attempt(dir, { kind: "test", pid: 7, alive: () => true, total: 4, info: info(7, NOW),
		memory: { use: { first, need: need * GIB }, now: NOW, gate: { expected: () => ({ first, need }), available: () => 10 * GIB, bytesOf: () => used * GIB, policy: DECIDED } } });
	for (;;) {
		const next = outcome.next();
		if (!next.done) continue;
		if (typeof next.value === "string") return next.value;
		next.value.release();
		return "kept";
	}
}

const line = (change: Partial<DurationLine>): DurationLine =>
	({ v: 1, kind: "test", key: "k", ms: 1_000, waitMs: 0, exit: 0, at: iso(NOW - MIN), cmd: "c", mem: 1, cpu: 1, ...change });

const vm = (size: number, by = "backend", limit = 4): Machine => ({ by, bytes: Math.round(size * GIB), limit: limit * GIB });
const android = (seconds: number, history = [line({ out: true, by: "backend", mem: 16 * 1024 ** 2 })]): Job =>
	steady(1 / 64, seconds / 60, { kind: "android", history });

/** Twenty commands of the kind, each measured at `gib`: a first run then needs a quarter more than that. */
const kindOf = (gib: number, change: Partial<DurationLine> = {}) => Array.from({ length: 20 }, (_, i) => line({ cmd: `other${i}`, mem: Math.round(gib * GIB), ...change }));

const RULE: readonly Guard<Modules>[] = [
	{ name: "969: a first run lets the next one in once its memory stands still for a minute; waves count for nothing, growth starts the minute again, and after three minutes it no longer matters", run: async ({ hs }) => {
		const half = (ms: number) => Math.floor(ms / (MIN / 2));
		const courses: readonly (readonly [string, (ms: number) => number, number])[] = [
			["still", () => 1, 60], ["up and down", (ms) => 1 + (half(ms) % 2) * 0.04, 60], ["down and up again", (ms) => half(ms) === 0 ? 1 : 0.5 + (half(ms) % 2) * 0.5, 60],
			["one step at 50 s", (ms) => ms < 50_000 ? 1 : 2, 110], ["a twentieth more every half minute", (ms) => 1.06 ** half(ms), 180],
		];
		for (const [name, use, expected] of courses) {
			await withMac(hs, 30, async (mac) => {
				mac.runners = true;
				mac.ask(1, { ms: 20 * MIN, use, first: true });
				await flush();
				mac.ask(2, steady(1, 1, { first: true }));
				await mac.until(() => mac.starts.has(2));
				strictEqual((mac.starts.get(2)! - NOW) / 1_000, expected, name);
				deepStrictEqual(mac.errors, []);
			});
		}
	} },
	{ name: "969: of long first runs only the second starts early, the others when they would have started before, and a measured command enters beside them", run: ({ hs }) => withMac(hs, 30, async (mac) => {
		mac.runners = true;
		for (const pid of [1, 2, 3, 4]) mac.ask(pid, steady(0.5, 20, { first: true }));
		await mac.to(1.5);
		mac.ask(5, steady(0.5, 1));
		await mac.until(() => mac.starts.size === 5);
		deepStrictEqual([1, 2, 3, 4].map((pid) => (mac.starts.get(pid)! - NOW) / MIN), [0, 1, 6, 9]);
		strictEqual(mac.minutes(5), 1, "after the seconds of its rank");
	}) },
	{ name: "969: of six commands like those of 2026-12-23 that grow to 5.9 GiB only after minutes, never more than two meet, whenever they grow", run: async ({ hs }) => {
		for (const [minutes, seconds] of [[4, 120], [10, 170], [10, 250], [10, 330]] as const) {
			await withMac(hs, 12.4, async (mac) => {
				mac.runners = true;
				for (let pid = 1; pid <= 6; pid++) mac.ask(pid, { ms: minutes * MIN, use: (ms) => ms < seconds * 1_000 ? 1.18 : 5.9, history: kindOf(1.88) });
				await mac.until(() => mac.ends.size === 6);
				ok(mac.peak <= 12.4, `${mac.peak} GiB with growth after ${seconds} s of ${minutes} min`);
				deepStrictEqual(mac.errors, []);
			});
		}
	} },
	{ name: "969: a first run that stands still for almost two minutes and then takes 5.2 GiB, as a mutation run did on 2026-12-31, still finds its 4 GiB free beside measured commands", run: ({ hs }) => withMac(hs, 12.4, async (mac) => {
		mac.runners = true;
		mac.ask(1, { ms: 4 * MIN, use: (ms) => ms < 115_000 ? 0.12 : 5.2, first: true });
		await mac.to(0.5);
		// Without the 4 GiB six of them would fit beside the 0.12 GiB, and 13.3 GiB would be in use after 115 s.
		for (const pid of [2, 3, 4, 5, 6, 7]) mac.ask(pid, steady(1.35, 10, { need: 1.6875 }));
		await mac.until(() => mac.ends.size === 7);
		ok(mac.peak <= 12.4, `${mac.peak} GiB`);
	}) },
	{ name: "969: a first run needs what the commands of its kind needed: it starts beside a running command where 4 GiB would not fit, and its wait line says how much", run: async ({ hs }) => {
		for (const [history, free, expected, size] of [[kindOf(2), 6.5, 0, ""], [kindOf(2), 6.4, 20, "2.5"], [kindOf(2).slice(1), 6.5, 20, "4.0"], [kindOf(2, { kind: "build" }), 6.5, 20, "4.0"]] as const) {
			await withMac(hs, free, async (mac) => {
				mac.ask(1, steady(2, 20));
				await flush();
				mac.ask(2, steady(1, 1, { history }));
				await mac.until(() => mac.starts.has(2));
				strictEqual(mac.minutes(2), expected);
				if (size !== "") ok(mac.notices.some(([pid, text]) => pid === 2 && text.includes(`needs ${size} GiB of free memory, no estimate`)), JSON.stringify(mac.notices.at(-1)));
			});
		}
	} },
	{ name: "969: on a small computer first runs start one after another, also one that needs more than there is and beside a stream of small commands", run: async ({ hs }) => {
		await withMac(hs, 3, async (mac) => {
			mac.runners = true;
			for (const pid of [1, 2, 3]) mac.ask(pid, steady(1.5, 5, { history: kindOf(1.88) }));
			await mac.until(() => mac.ends.size === 3);
			deepStrictEqual([1, 2, 3].map((pid) => mac.minutes(pid)), [0, 5, 10]);
		});
		await withMac(hs, 6, async (mac) => {
			mac.runners = true;
			let next = 10;
			mac.ask(next, steady(0.2, 4));
			await mac.tick();
			mac.ask(1, steady(2, 1, { history: kindOf(9) }));
			while (!mac.starts.has(1) && mac.t < NOW + 60 * MIN) {
				mac.ask(++next, steady(0.2, 4));
				await mac.tick(1, MIN);
			}
			// It keeps later commands back from its tenth minute on, and the last ones before that have ended four minutes later.
			ok(mac.minutes(1)! >= 10 && mac.minutes(1)! <= 15, `started in minute ${mac.minutes(1)}`);
		});
	} },
	{ name: "969: that a run stands still is read from its slot, also of an older copy; its 4 GiB stay counted, and a run above what its file says is growing", run: ({ hs }) => withDir((dir) => {
		const slot = join(dir, "test-1"), order = { v: 1, key: null, files: null, passedBy: 0, mem: null } as const;
		ok(hs.tryAcquire(dir, "test", process.pid, () => true, info(process.pid, NOW), slotRun(MIN, new Date(NOW - 2 * MIN))));
		const claimer = (need: number, first: boolean, used: number) => beside(hs, dir, need, used, first);
		const file = (gib: number, seconds: number) => {
			writeFileSync(join(slot, "use.txt"), `${gib * GIB / 2}\n${gib * GIB}\n`);
			utimesSync(join(slot, "use.txt"), new Date(NOW - seconds * 1_000), new Date(NOW - seconds * 1_000));
		};
		// 10 GiB are available: 8 without the 2 that stay free, less what the run of 1 GiB may still take.
		for (const name of ["test-1", "total-1"]) writeRunOrder(join(dir, name, "order.json"), order);
		for (const seconds of [59, 60]) {
			file(1, seconds);
			deepStrictEqual([claimer(5, false, 1), claimer(5.01, false, 1)], ["kept", "collided"], `${seconds} s`);
			strictEqual(claimer(1, true, 1), seconds === 60 ? "kept" : "collided", `a first run after ${seconds} s`);
		}
		deepStrictEqual([claimer(1, true, 1.05), claimer(1, true, 1.06)], ["kept", "collided"]);
		rmSync(join(slot, "use.txt"));
		strictEqual(claimer(1, true, 0), "collided", "a run that has written nothing yet");
	}) },
	{ name: "911: a full android kind lets a 1 GiB test start at 65 and the waiting android at 110", run: ({ hs }) => withMac(hs, 12, async (mac) => {
		mac.total = 4;
		mac.ask(9, steady(4, 60));
		await flush();
		mac.ask(1, steady(7, 50, { kind: "android" }));
		mac.ask(2, steady(9, 5, { kind: "android" }));
		await mac.tick();
		strictEqual(mac.record(2)?.held, true);
		await mac.tick(1, 60 * MIN - TICK);
		await mac.tick(1, 5 * MIN);
		const state = [mac.record(2)?.held ?? false, mac.holdsNewStarts()];
		mac.ask(3, steady(1, 1));
		await mac.tick();
		await mac.tick(1, 45 * MIN - TICK);
		await mac.tick();
		deepStrictEqual([mac.minutes(1), mac.minutes(3), mac.minutes(2)], [60, 65, 110]);
		deepStrictEqual(state, [false, null]);
	}) },
	{ name: "911: of four held tests the one from minute 1 starts first when android ends at 53", run: ({ hs }) => withMac(hs, 12, async (mac) => {
		mac.total = 4;
		mac.ask(9, steady(4, 53, { kind: "android" }));
		await flush();
		for (const minute of [1, 6, 12, 18]) {
			await mac.tick(1, NOW + minute * MIN - mac.t);
			mac.ask(minute, steady(8, 3));
			await mac.tick();
		}
		await mac.tick(1, NOW + 51 * MIN - mac.t);
		strictEqual(mac.holdsNewStarts(), 6);
		await mac.tick(1, 2 * MIN);
		await mac.tick();
		deepStrictEqual([...mac.starts.keys()], [9, 1]);
	}) },
	{ name: "911: the 08:03:34 first test starts at 08:52:37 ahead of the 08:10:11 mutation owning exclusive-wait", run: ({ hs }) => withMac(hs, 8.1, async (mac) => {
		mac.total = 2;
		// The first android asked before both, but cannot claim until 08:49:37.
		mac.ask(9, steady(4, 46 + 4 / 60));
		await flush();
		mac.ask(1, android(251, []));
		await mac.tick(1, 1_000);
		mac.ask(2, steady(1, 1, { first: true }));
		await mac.tick();
		await mac.tick(1, 397_000 - TICK);
		mac.ask(3, steady(7, 1, { kind: "mutation" }));
		await mac.tick();
		await mac.tick(1, NOW + 46 * MIN + 4_000 - mac.t, [1, 3, 2]);
		strictEqual(mac.holdsNewStarts(), 3);
		strictEqual(mac.record(2)?.drain, true, "the earlier test must publish even without the folder");
		await mac.tick(1, 3 * MIN - 1);
		strictEqual(mac.starts.has(2), false);
		await mac.tick(1, 1);
		strictEqual(mac.starts.get(2), NOW + 49 * MIN + 4_000);
	}) },
	{ name: "911: a long-held android drains immediately after its kind frees, before more small tests can pass", run: ({ hs }) => withMac(hs, 12, async (mac) => {
		mac.total = 4;
		mac.ask(9, steady(4, 60));
		await flush();
		mac.ask(1, steady(7, 5, { kind: "android" }));
		mac.ask(2, steady(10, 1, { kind: "android" }));
		await mac.tick();
		await mac.tick(1, 60 * MIN - TICK);
		await mac.tick();
		mac.ask(3, steady(1, 10));
		await mac.tick();
		await mac.tick(1, 5 * MIN - 2 * TICK);
		strictEqual(mac.holdsNewStarts(), 2);
		for (const pid of [4, 5, 6]) {
			mac.ask(pid, steady(1, 10));
			await mac.tick(1, MIN);
		}
		await mac.tick(1, 2 * MIN + 2 * TICK);
		deepStrictEqual([...mac.starts.keys()], [9, 1, 3, 2]);
	}) },
	{ name: "967: when a first run has had its 3 minutes, the test of 09:05:06 starts before the one of 09:42:06, whichever looks first", run: async ({ hs }) => {
		for (const wakes of [[2, 3], [3, 2]]) {
			await withMac(hs, 12, async (mac) => {
				mac.total = 4;
				// 2026-12-31: an android command had asked at 08:58:30 and started without a record at 09:47:19, when the slot of its kind was free.
				mac.ask(9, steady(11, 2_534 / 60, { kind: "android" }));
				await flush();
				mac.ask(1, steady(0.1, 5, { kind: "android", first: true }));
				await mac.tick(1, 1_000);
				mac.ask(2, steady(1, 1, { first: true }));
				await mac.tick(1, 2_220_000);
				mac.ask(3, steady(1, 1, { first: true }));
				await mac.tick(1, 313_000, [1]);
				while (mac.starts.size < 4 && mac.t < NOW + 60 * MIN) await mac.tick(1, 500, wakes);
				deepStrictEqual([...mac.starts].map(([pid, at]) => [pid, (at - NOW) / 1_000]), [[9, 0], [1, 2_534], [2, 2_714], [3, 2_774]], `looking in the order ${wakes}`);
			});
		}
	} },
	{ name: "967: a large command that waits for memory keeps its place, and a small one behind it that fits starts after the seconds of its rank", run: ({ hs }) => withMac(hs, 12, async (mac) => {
		mac.ask(1, steady(4, 30));
		await flush();
		mac.ask(2, steady(8, 5));
		await mac.tick(1, MIN);
		mac.ask(3, steady(1, 1));
		await mac.tick(4, 500, [3, 2]);
		deepStrictEqual([mac.starts.has(2), mac.starts.get(3)! - NOW], [false, MIN + 1_000]);
	}) },
	{ name: "967: a command that waits for memory takes no slot, not even for a moment", run: ({ hs }) => withMac(hs, 12, async (mac) => {
		mac.ask(1, steady(4, 30));
		await flush();
		mac.ask(2, steady(8, 5));
		await mac.tick(4, 500);
		deepStrictEqual([...mac.slotsSeen], ["total-1"]);
	}) },
	{ name: "911: with a blocked disk a held command keeps nothing back, and goes on once there is space", run: ({ hs }) => withMac(hs, 12, async (mac) => {
		mac.ask(1, steady(4, 90));
		await mac.tick();
		mac.ask(2, steady(8, 5));
		await mac.to(11);
		deepStrictEqual([mac.holdsNewStarts(), mac.record(2)?.held, mac.record(2)?.drain], [2, true, true]);
		mac.total = 0;
		await mac.tick();
		deepStrictEqual([mac.holdsNewStarts(), mac.record(2)?.held, mac.record(2)?.drain], [null, undefined, undefined]);
		mac.total = 8;
		await mac.tick();
		deepStrictEqual([mac.holdsNewStarts(), mac.record(2)?.held, mac.record(2)?.drain], [2, true, true]);
	}) },
	{ name: "910: at 08:45:03 a first test starts beside the measured android run, not at 08:45:43", run: ({ hs }) => withMac(hs, 8.4 + 1 / 64, async (mac) => {
		mac.total = 2;
		mac.machines = () => [vm(4.05)];
		mac.ask(1, android(570));
		await flush();
		await mac.tick(1, 530_000);
		mac.ask(2, steady(1, 1, { first: true }));
		await mac.until(() => mac.starts.has(2));
		strictEqual(mac.starts.get(2)! - NOW, 530_000);
	}) },
	{ name: "910: the first android run at 08:49:37 keeps the 08:50:48 first test back until 08:52:37", run: ({ hs }) => withMac(hs, 8.1 + 1 / 64, async (mac) => {
		mac.total = 2;
		mac.machines = () => [vm(4.05)];
		mac.ask(1, android(251, []));
		await flush();
		await mac.tick(1, 71_000);
		mac.ask(2, steady(1, 1, { first: true }));
		await mac.tick(1, 108_999);
		strictEqual(mac.starts.has(2), false);
		await mac.tick(1, 1);
		strictEqual(mac.starts.get(2), NOW + 3 * MIN);
	}) },
	{ name: "910: a young machine holds the test back only until it grows", run: ({ hs }) => withMac(hs, 8.4, async (mac) => {
		mac.machines = (ms) => [vm(ms < MIN ? 0.3 : 3)];
		mac.ask(1, android(180));
		await flush();
		await mac.tick();
		mac.ask(2, steady(1, 1, { first: true }));
		await mac.until(() => mac.starts.has(2));
		strictEqual(mac.starts.get(2)! - NOW, MIN);
	}) },
	{ name: "910: an android command that asks beside a test starts at once when its machine is full, and else when the test has ended", run: async ({ hs }) => {
		for (const [size, expected] of [[4.05, 0], [0.3, 30], [null, 30]] as const) {
			await withMac(hs, 6.5, async (mac) => {
				mac.machines = () => size === null ? [] : [vm(size)];
				mac.ask(1, steady(1, 30));
				await mac.tick();
				mac.ask(2, android(60));
				await mac.until(() => mac.starts.has(2));
				strictEqual(mac.minutes(2), expected, `a machine of ${size} GiB`);
			});
		}
	} },
	{ name: "910: absent machine, other owner and old history keep the full reservation", run: async ({ hs }) => {
		for (const [machines, by] of [[[], "backend"], [[vm(4, "other")], "backend"], [[vm(4)], undefined]] as const) {
			await withMac(hs, 8.4, async (mac) => {
				mac.machines = () => machines;
				mac.ask(1, android(60, [line({ out: true, by })]));
				await flush();
				await mac.tick();
				mac.ask(2, steady(1, 1, { first: true }));
				await mac.until(() => mac.starts.has(2));
				strictEqual(mac.starts.get(2), NOW + MIN);
			});
		}
	} },
	{ name: "910: six type checks stay within 8.4 GiB beside a full machine", run: ({ hs }) => withMac(hs, 8.4, async (mac) => {
		mac.machines = () => [vm(4.05)];
		mac.ask(1, android(600));
		await flush();
		await mac.tick();
		for (let pid = 2; pid <= 7; pid++) mac.ask(pid, typeCheck());
		await mac.until(() => [2, 3, 4, 5, 6, 7].every((pid) => mac.ends.has(pid)));
		ok(mac.peak <= 8.4);
		strictEqual(mac.ends.has(1), false);
		deepStrictEqual(mac.errors, []);
	}) },
	{ name: "741: six type checks that ask at once stay within the free memory, where the slot counts alone let them take three times as much", run: async ({ hs }) => {
		await withMac(hs, 11, async (mac) => {
			for (let pid = 1; pid <= 6; pid++) mac.ask(pid, typeCheck());
			await mac.tick(4);
			strictEqual(mac.starts.size, 6);
			ok(mac.peak > 34, `the slot counts alone: ${mac.peak} GiB`);
		}, null);
		await withMac(hs, 11, async (mac) => {
			for (let pid = 1; pid <= 6; pid++) mac.ask(pid, typeCheck());
			await mac.until(() => mac.ends.size === 1);
			mac.learn(5.8 * 1.25);
			await mac.until(() => mac.ends.size === 6);
			ok(mac.peak <= 11, `${mac.peak} GiB`);
			deepStrictEqual(mac.errors, []);
		});
	} },
	{ name: "741: a first run keeps the next first run back for three minutes and no longer than it runs, and lets a measured command in", run: async ({ hs }) => {
		for (const [minutes, expected] of [[20, 3], [2, 2]] as const) {
			await withMac(hs, 30, async (mac) => {
				mac.ask(1, steady(1, minutes, { first: true }));
				await mac.tick();
				mac.ask(2, steady(1, 1, { first: true }));
				mac.ask(3, steady(0.5, 1));
				await mac.until(() => mac.starts.size === 3);
				deepStrictEqual([mac.minutes(3), mac.minutes(2)], [0, expected], `a first run of ${minutes} minutes`);
				ok(mac.notices.some(([pid, text]) => pid === 2 && text.includes("a command without a record is being measured")), JSON.stringify(mac.notices));
			});
		}
	} },
	{ name: "741: with the switch off a first run keeps a measured command back too", run: async ({ hs }) => {
		for (const [minutes, expected] of [[20, 3], [2, 2]] as const) {
			await withMac(hs, 30, async (mac) => {
				mac.ask(1, steady(1, minutes, { first: true }));
				await mac.tick();
				mac.ask(2, steady(0.1, 1));
				await mac.until(() => mac.starts.size === 2);
				strictEqual(mac.minutes(2), expected, `a first run of ${minutes} minutes`);
			}, NOTHING_ENTERS);
		}
	} },
	{ name: "741: a measured command enters the first minutes only beside the share of the first run", run: async ({ hs }) => {
		for (const [free, expected] of [[8, 0], [7.9, 3]] as const) {
			await withMac(hs, free, async (mac) => {
				mac.ask(1, steady(1, 20, { first: true }));
				await mac.tick();
				mac.ask(2, steady(2, 1));
				await mac.until(() => mac.starts.has(2));
				strictEqual(mac.minutes(2), expected, `${free} GiB`);
			});
		}
	} },
	{ name: "741: after its first minutes what a first run has grown to decides, not what it used then", run: ({ hs }) => withMac(hs, 9, async (mac) => {
		mac.ask(1, { ms: 30 * MIN, use: (ms) => ms < 4 * MIN ? 1 : 3.9, first: true });
		await mac.to(3.5);
		mac.ask(2, steady(3, 1));
		await mac.to(3.8);
		strictEqual(mac.minutes(2), 3, "one GiB beside it has room for a command of three");
		await mac.to(8);
		mac.ask(3, steady(2, 1));
		await mac.until(() => mac.starts.has(3));
		strictEqual(mac.minutes(3), 30, "at 3.9 GiB it may grow to 5.85, so 2 GiB more do not fit");
	}) },
	{ name: "741: a peak that a running command had before still counts when it uses less now", run: ({ hs }) => withMac(hs, 12, async (mac) => {
		mac.ask(1, steady(1, 30, { first: true }));
		await mac.to(1);
		writeFileSync(join(mac.dir, "test-1", "use.txt"), `${GIB}\n${6 * GIB}\n${5}`);
		await mac.to(6);
		mac.ask(2, steady(2, 1));
		await mac.until(() => mac.starts.has(2));
		strictEqual(mac.minutes(2), 30);
	}) },
	{ name: "741: a first run starts beside a running command only with its share and 2 GiB free, else when that one has ended", run: async ({ hs }) => {
		for (const [free, expected] of [[8, 1], [7.9, 20]] as const) {
			await withMac(hs, free, async (mac) => {
				mac.ask(1, steady(2, 20));
				await mac.to(1);
				mac.ask(2, steady(1, 1, { first: true }));
				await mac.until(() => mac.starts.has(2));
				strictEqual(mac.minutes(2), expected, `${free} GiB`);
			});
		}
	} },
	{ name: "741: a first run that takes more than its share is not stopped, and nothing new starts until its memory is back", run: ({ hs }) => withMac(hs, 13, async (mac) => {
		mac.ask(1, steady(1, 40));
		await mac.to(1);
		mac.ask(2, { ms: 12 * MIN, use: () => 11.5, first: true });
		await mac.to(2);
		deepStrictEqual([mac.starts.size, mac.used()], [2, 12.5]);
		mac.ask(3, steady(0.1, 1));
		await mac.until(() => mac.starts.has(3));
		deepStrictEqual([mac.minutes(3), Math.round((mac.ends.get(2)! - mac.starts.get(2)!) / MIN), mac.ends.has(1)], [13, 12, false]);
	}) },
	{ name: "741: a measured command starts again once a first run is back within its share, also in its first minutes", run: ({ hs }) => withMac(hs, 30, async (mac) => {
		mac.ask(1, { ms: 20 * MIN, use: (ms) => ms >= 0.5 * MIN && ms < 2 * MIN ? 5 : 1, first: true });
		await mac.to(1);
		mac.ask(2, steady(0.1, 1));
		await mac.until(() => mac.starts.has(2));
		strictEqual(mac.minutes(2), 2);
	}) },
	{ name: "741: the policy alone to the end waits for an empty Mac and lets nothing in before it ends", run: ({ hs }) => withMac(hs, 100, async (mac) => {
		mac.ask(1, steady(1, 8));
		await mac.to(1);
		mac.ask(2, steady(1, 30, { first: true }));
		await mac.to(2);
		mac.ask(3, steady(0.1, 1));
		await mac.until(() => mac.starts.has(2));
		strictEqual(mac.minutes(2), 8);
		await mac.to(12);
		mac.ask(4, steady(0.1, 1));
		await mac.until(() => mac.starts.has(4));
		strictEqual(mac.minutes(4), 38);
		ok(mac.notices.some(([pid, text]) => pid === 2 && text.includes("waits to run alone")), JSON.stringify(mac.notices));
	}, ALONE_TO_THE_END) },
	{ name: "741: a large command held back keeps new starts back from minute 10 to 25 and from minute 60 until it starts", run: ({ hs }) => withMac(hs, 12, async (mac) => {
		mac.ask(1, steady(4, 90));
		await mac.tick();
		mac.ask(2, steady(8, 5));
		const small = (pid: number) => mac.ask(pid, steady(0.5, 1));
		await mac.to(9);
		small(3);
		await mac.to(9.5);
		deepStrictEqual([mac.minutes(3), mac.holdsNewStarts()], [9, null]);
		await mac.to(12);
		small(4);
		await mac.to(20);
		deepStrictEqual([mac.minutes(4), mac.holdsNewStarts()], [null, 2]);
		await mac.to(27);
		deepStrictEqual([mac.minutes(4), mac.holdsNewStarts()], [25, null]);
		await mac.to(76);
		small(5);
		await mac.to(89);
		deepStrictEqual([mac.minutes(5), mac.holdsNewStarts()], [null, 2]);
		await mac.until(() => mac.starts.has(5));
		// Its start ends the hold at once, and the small one fits beside it.
		deepStrictEqual([mac.minutes(2), mac.minutes(5), mac.holdsNewStarts()], [90, 90, null]);
		ok(mac.notices.some(([pid, text]) => pid === 2 && text.includes("needs 8.0 GiB of free memory, no estimate")), JSON.stringify(mac.notices.at(-1)));
	}) },
	{ name: "741: a stop while a command keeps new starts back leaves nothing of it", run: ({ hs }) => withMac(hs, 12, async (mac) => {
		mac.ask(1, steady(4, 90));
		await mac.tick();
		mac.ask(2, steady(8, 5));
		await mac.to(11);
		strictEqual(mac.holdsNewStarts(), 2);
		await mac.stop(2);
		deepStrictEqual([mac.holdsNewStarts(), readdirSync(mac.dir).filter((name) => name.includes("wait"))], [null, []]);
		strictEqual((mac.errors[0] as Error).name, "HeavyStopped");
	}) },
	{ name: "741: a held command says so in its record, and the queue view then gives it no expected start", run: ({ hs }) => withMac(hs, 12, async (mac) => {
		mac.ask(1, steady(9, 2));
		await mac.tick();
		mac.ask(2, steady(8, 5));
		await mac.tick(2);
		strictEqual(mac.record(2)?.held, true);
		const view = heavyQueue(mac.dir, readHeavySlots(mac.dir, mac.alive, mac.t), mac.t).waiting;
		deepStrictEqual(view.map(({ wait, expectedStart }) => [wait.pid, expectedStart]), [[2, null]]);
		await mac.until(() => mac.starts.has(2));
		const order = (slot: string) => JSON.parse(readFileSync(join(mac.dir, slot, "order.json"), "utf8")) as Record<string, unknown>;
		deepStrictEqual([order("test-1").mem, order("total-1").mem, order("test-1").held], [8 * GIB, 8 * GIB, false]);
	}) },
	{ name: "741: a claim writes null for a first run and nothing for a caller without the rule", run: async ({ hs }) => {
		for (const [policy, expected] of [[DECIDED, null], [null, undefined]] as const) {
			await withMac(hs, 12, async (mac) => {
				mac.ask(1, steady(1, 5, { first: true }));
				await flush();
				strictEqual(readRunOrder(join(mac.dir, "test-1", "order.json"))!.mem, expected);
			}, policy);
		}
	} },
	{ name: "741: claims at the same moment do not count on the same free memory; both step back", run: ({ hs }) => withDir(async (dir) => {
		const all = () => true;
		const claimer = (pid: number, need: number, mem: number | null = need) => hs.attempt(dir, { kind: "test", pid, alive: all, total: 4, info: info(pid, NOW), run: slotRun(MIN, new Date(NOW)),
			order: { v: 1, key: null, files: null, passedBy: 0, mem }, memory: { use: { first: mem === null, need }, now: NOW, gate: { expected: () => ({ first: false, need }), available: () => 10 * GIB, bytesOf: () => 0, policy: DECIDED } } });
		const race = (a: ReturnType<typeof claimer>, b: ReturnType<typeof claimer>) => {
			const ended = [a, b].map(() => undefined as unknown);
			while (ended.some((value) => value === undefined)) {
				for (const [i, steps] of [a, b].entries()) {
					if (ended[i] !== undefined) continue;
					const next = steps.next();
					if (next.done) ended[i] = typeof next.value === "object" ? "kept" : next.value;
				}
			}
			for (const name of readdirSync(dir)) rmSync(join(dir, name), { recursive: true });
			return ended;
		};
		deepStrictEqual(race(claimer(1, 5 * GIB), claimer(2, 5 * GIB)), ["collided", "collided"]);
		deepStrictEqual(race(claimer(1, 4 * GIB), claimer(2, 4 * GIB)), ["kept", "kept"]);
		deepStrictEqual(race(claimer(1, GIB, null), claimer(2, GIB, null)), ["collided", "collided"], "two first runs");
		deepStrictEqual(race(claimer(1, GIB, null), claimer(2, GIB)), ["kept", "kept"], "a first run and a measured command");
	}) },
	{ name: "741: a command of an older copy counts with half as much again as it uses now", run: ({ hs }) => withMac(hs, 12, async (mac) => {
		const old = hs.tryAcquire(mac.dir, "test", process.pid, () => true, info(process.pid, NOW));
		ok(old);
		deepStrictEqual([beside(hs, mac.dir, 6, 4), beside(hs, mac.dir, 6.1, 4)], ["kept", "collided"]);
	}) },
	{ name: "741: a claim that has only its first slot so far already counts with its need", run: ({ hs }) => withDir((dir) => {
		ok(hs.tryAcquire(dir, "test", process.pid, () => true, info(process.pid, NOW)));
		rmSync(join(dir, "total-1"), { recursive: true });
		writeRunOrder(join(dir, "test-1", "order.json"), { v: 1, key: null, files: null, passedBy: 0, mem: 5 * GIB });
		deepStrictEqual([beside(hs, dir, 3, 0), beside(hs, dir, 3.1, 0)], ["kept", "collided"]);
	}) },
	{ name: "741: the use file gets a value that grew by more than a twentieth, and a file that cannot be written is told once", run: ({ hs }) => withDir((dir) => {
		const errors: unknown[] = [];
		const write = hs.useWriter(dir, (error) => { errors.push(error); }), lost = hs.useWriter(join(dir, "missing"), (error) => { errors.push(error); });
		for (const bytes of [0, 1, 1, 100, 105, 106, 106]) write(bytes);
		strictEqual(readFileSync(join(dir, "use.txt"), "utf8"), "1\n100\n106\n");
		for (const bytes of [1, 2, 3]) lost(bytes);
		strictEqual(errors.length, 1);
	}) },
	{ name: "741: the repository entry answers check and does not run the command", run: ({ script }) => withDir(async (dir) => {
		const ran = join(dir, "ran");
		const child = Bun.spawn(["bun", script, "run", "check", "--", "touch", ran], {
			cwd: dir, env: { PATH: process.env.PATH, HOME: dir, ZGW_HOME: dir, LANG: "en_US.UTF-8" }, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
		const [said, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
		deepStrictEqual([code, said.split(":")[0], existsSync(ran)], [3, "no record", false]);
	}) },
	{ name: "741: the wait line names what holds a command back in Korean and in English", run: ({ hs }) => {
		const view = { kind: "test", position: 1, used: 1, total: 4, reason: "normal", expectedStart: null, prioritized: false } as const;
		const holds = [{ why: "first_run" }, { why: "alone" }, { why: "memory", bytes: 3.25 * GIB }, { why: "memory", bytes: 300.2 * 1024 ** 2 }, { why: "memory", bytes: GIB }] as const;
		deepStrictEqual(holds.map((hold) => hs.waitLine({ ...view, hold }, "ko")), [
			"헤비슬롯 대기: test 1번째 (사용 중 1/4, 정상, 기록 없는 명령을 재는 중, 예상 없음)",
			"헤비슬롯 대기: test 1번째 (사용 중 1/4, 정상, 혼자 돌 차례를 기다림, 예상 없음)",
			"헤비슬롯 대기: test 1번째 (사용 중 1/4, 정상, 빈 메모리 3.3 GiB 필요, 예상 없음)",
			"헤비슬롯 대기: test 1번째 (사용 중 1/4, 정상, 빈 메모리 301 MiB 필요, 예상 없음)",
			"헤비슬롯 대기: test 1번째 (사용 중 1/4, 정상, 빈 메모리 1.0 GiB 필요, 예상 없음)",
		]);
		strictEqual(hs.waitLine({ ...view, hold: holds[0] }, "en"), "Heavy slot wait: test, position 1 (in use 1/4, normal, a command without a record is being measured, no estimate)");
		strictEqual(hs.waitLine({ ...view, hold: null }, "en"), "Heavy slot wait: test, position 1 (in use 1/4, normal, no estimate)");
	} },
	{ name: "741: check takes a command after any of its forms and refuses an empty one", run: ({ hs }) => {
		const forms = [["check", "--", "tsc", "--noEmit"], ["check", "tsc", "--noEmit"], ["run", "check", "--", "tsc", "--noEmit"], ["check", "test", "--", "tsc", "--noEmit"]];
		for (const args of forms) deepStrictEqual(hs.parseArgs(args, "en"), { check: ["tsc", "--noEmit"] }, args.join(" "));
		deepStrictEqual(hs.parseArgs(["check", "test", "a.ts"], "en"), { check: ["test", "a.ts"] });
		for (const args of [["check"], ["check", "--"], ["check", "build", "--"]]) {
			const parsed = hs.parseArgs(args, "en", "cli");
			ok("error" in parsed && parsed.error.startsWith("No command to run") && parsed.error.includes("zigmini heavy check -- <command...>"), JSON.stringify(parsed));
		}
	} },
];

const isAlive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};
/** A computer of 24 GiB: with memory to spare, and under pressure. */
const ROOMY: HostMemory = { memBytes: 24 * GIB, pressureLevel: 1, availableBytes: 8 * GIB, swapUsedBytes: 0 };
const PRESSED: HostMemory = { ...ROOMY, pressureLevel: 2 };

/** Real processes on a pretended computer. `read` hears how often the tree of the command has been read. */
function pretended(host: () => HostMemory, read: (times: number) => void = () => {}): ProcessReader {
	const real = processReader()!;
	let times = 0;
	return { ...real, availableBytes: () => 100 * GIB, host, group: (pgid) => { read(++times); return real.group(pgid); } };
}

/** Real commands, measured by the kernel. */
const MEASURED: readonly Guard<Modules>[] = [
	{ name: "991: a run over its limit on a computer short of memory is stopped with everything it started, and the command beside it goes on", run: ({ hs, script }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots"), pids = join(dir, "pids"), beside = join(dir, "beside");
		const other = Bun.spawn(["bun", script, "run", "test", "--", "sh", "-c", `echo $$ > "${beside}.tmp"; mv "${beside}.tmp" "${beside}"; exec sleep 60`], {
			cwd: dir, env: { PATH: process.env.PATH!, HOME: dir, ZGW_HOME: dir, ZGW_HEAVY_MEMORY: "off" }, stdin: "ignore", stdout: "ignore", stderr: "inherit" });
		try {
			// The command waits for the one beside it; its second child leads a group of its own.
			const command = `while [ ! -e "${beside}" ]; do sleep 0.05; done; sleep 60 & a=$!; /usr/bin/perl -e 'setpgrp(0, 0); exec @ARGV' sleep 60 & echo "$$ $a $!" > "${pids}.tmp"; mv "${pids}.tmp" "${pids}"; wait`;
			const notices: string[] = [];
			const status = await hs.runHeavy("test", ["sh", "-c", command], { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, lang: "en", memoryLimit: 1, notice: (text) => { notices.push(text); },
				reader: pretended(() => existsSync(pids) ? PRESSED : ROOMY) });
			strictEqual(status, 122);
			const tree = readFileSync(pids, "utf8").trim().split(" ").map(Number);
			deepStrictEqual([tree.length, tree.filter(isAlive)], [3, []]);
			deepStrictEqual([isAlive(Number(readFileSync(beside, "utf8"))), other.exitCode], [true, null]);
			strictEqual(notices.length, 1, notices.join("\n"));
			ok(/^Memory limit reached: the test run used \d+ MiB, more than its limit of 1 MiB, while the computer \(24\.0 GiB\) was short of memory \(memory pressure\), and was stopped\. /.test(notices[0]!), notices.join("\n"));
			const [end, ...more] = readHeavySlots(slots, () => true).ended;
			deepStrictEqual([end?.exitCode, end?.signal, end?.timedOut, end?.memory?.limitBytes, end!.memory!.bytes > 1, more], [null, null, false, 1, true, []]);
			deepStrictEqual(readDurations(slots).map(({ exit, mem }) => [exit, mem! >= end!.memory!.bytes]), [[122, true]]);
			deepStrictEqual(readHeavySlots(slots).holders.map(({ pid }) => pid), [other.pid]);
		} finally {
			other.kill("SIGTERM");
			await other.exited;
		}
	}) },
	{ name: "991: a run over its limit with memory to spare goes on, and so does a run below its limit, or without one, on a computer short of memory", run: ({ hs }) => withDir(async (dir) => {
		await Promise.all(([[ROOMY, 1], [PRESSED, 8 * GIB], [PRESSED, undefined], [PRESSED, Infinity]] as const).map(async ([host, memoryLimit], i) => {
			const slots = join(dir, `slots-${i}`), read = join(dir, `read-${i}`), notices: string[] = [];
			const status = await hs.runHeavy("test", ["sh", "-c", `while [ ! -e "${read}" ]; do sleep 0.05; done; exit 3`], { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, memoryLimit,
				notice: (text) => { notices.push(text); }, reader: pretended(() => host, (times) => { if (times === 4) writeFileSync(read, ""); }) });
			deepStrictEqual([i, status, notices], [i, 3, []]);
			deepStrictEqual(readHeavySlots(slots, () => true).ended.map((end) => [end.exitCode, "memory" in end]), [[3, false]]);
		}));
	}) },
	{ name: "991: without --memory-limit the limit is three quarters of the computer, and without a slot there is none", run: ({ hs }) => withDir(async (dir) => {
		// A computer of 4 KiB, so that every command is above its limit.
		const reader = pretended(() => ({ ...PRESSED, memBytes: 4_096 }));
		const notices: string[] = [];
		const base = { env: { PATH: process.env.PATH }, dir: join(dir, "slots"), cwd: dir, lang: "ko", reader, graceMs: 100, notice: (text: string) => { notices.push(text); } } as const;
		strictEqual(await hs.runUnslotted("build", ["sh", "-c", "exit 6"], base), 6);
		strictEqual(await hs.runUnslotted("build", ["sh", "-c", "exit 6"], { ...base, history: true }), 6);
		strictEqual(notices.join("\n"), "");
		strictEqual(await hs.runUnslotted("build", ["sleep", "60"], { ...base, memoryLimit: 1 }), 122);
		strictEqual(await hs.runUnslotted("build", ["sleep", "60"], { ...base, memoryLimit: 1, history: true }), 122);
		deepStrictEqual(readDurations(base.dir).map(({ exit }) => exit), [6, 122]);
		strictEqual(await hs.runHeavy("build", ["sleep", "60"], base), 122);
		strictEqual(readHeavySlots(base.dir, () => true).ended[0]?.memory?.limitBytes, 3_072);
		ok(notices.length === 3 && notices.every((text) => text.startsWith("메모리 한도 초과: build 실행이 메모리 ") && text.includes("(메모리 압박) 멈췄습니다") && text.includes("--memory-limit off")), notices.join("\n"));
	}) },
	{ name: "991: the time limit and a signal that come while a run is stopped for its memory change neither its status nor its record", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots"), ready = join(dir, "ready"), notices: string[] = [];
		let signal: (name: "SIGTERM") => void = () => {};
		const status = await hs.runHeavy("test", ["sh", "-c", `trap "" TERM; echo > "${ready}"; while :; do sleep 0.05; done`], { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, lang: "en", memoryLimit: 1,
			limitMs: 1_500, graceMs: 2_500, signals: (stop) => { signal = stop; return () => {}; }, notice: (text) => { notices.push(text); signal("SIGTERM"); }, reader: pretended(() => existsSync(ready) ? PRESSED : ROOMY) });
		const [end] = readHeavySlots(slots, () => true).ended;
		deepStrictEqual([status, notices.length, end?.signal, end?.timedOut, "memory" in end!, readDurations(slots).map(({ exit }) => exit)], [122, 1, null, false, true, [122]]);
	}) },
	{ name: "991: when the memory of the computer cannot be read, that is told once and the command goes on", run: ({ hs }) => withDir(async (dir) => {
		const read = join(dir, "read"), notices: string[] = [];
		const reader = pretended(() => { throw new Error("no answer"); }, (times) => { if (times === 4) writeFileSync(read, ""); });
		strictEqual(await hs.runHeavy("test", ["sh", "-c", `while [ ! -e "${read}" ]; do sleep 0.05; done; exit 4`], { env: { PATH: process.env.PATH }, dir: join(dir, "slots"), cwd: dir, reader,
			notice: (text) => { notices.push(text); } }), 4);
		deepStrictEqual(notices.map((text) => [text.split(":")[0], text.includes("no answer")]), [["HEAVY_MEMORY_FAILED", true]]);
	}) },
	{ name: "741: a run in a slot writes what it reached into its slot and its history line, and nothing without a reader", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots"), use = join(slots, "test-1", "use.txt"), seen = join(dir, "seen");
		const run = (script: string, change: object = {}, env: Record<string, string> = {}) => hs.runHeavy("test", ["sh", "-c", script],
			{ env: { PATH: process.env.PATH, ...env }, dir: slots, cwd: dir, notice: () => {}, ...change });
		// It takes more children until a second value is there; the count ends it when no reading follows the first.
		strictEqual(await run(`n=0; while [ $(cat "${use}" 2>/dev/null | wc -l) -lt 2 ] && [ $n -lt 60 ]; do sleep 20 & sleep 0.05; n=$((n + 1)); done; cat "${use}" > "${seen}"; kill $(jobs -p); exit 0`), 0);
		const reached = readFileSync(seen, "utf8").trim().split("\n").map(Number);
		ok(reached.length > 1 && reached[0]! > 0 && reached.every((bytes, i) => i === 0 || bytes > reached[i - 1]! * 1.05), reached.join(","));
		const [first] = readDurations(slots);
		ok(first!.mem! >= reached.at(-1)! && first!.cpu! >= 0 && /^[0-9a-f]{16}$/.test(first!.cmd!), JSON.stringify(first));
		await run("exit 0", { reader: null });
		await run("exit 0", {}, { ZGW_HEAVY_MEMORY: "off" });
		deepStrictEqual(readDurations(slots).slice(1).map((entry) => [entry.exit, "mem" in entry, "cmd" in entry]), [[0, false, false], [0, false, false]]);
	}) },
	{ name: "741: a use file that cannot be written is told once and the command goes on", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const notices: string[] = [];
		let bytes = 0;
		const real = processReader()!;
		const reader: ProcessReader = { ...real, use: (pid) => { const use = real.use(pid); bytes += 100 * 1024 ** 2; return use && { ...use, bytes, peakBytes: bytes }; } };
		const status = await hs.runHeavy("test", ["sh", "-c", "sleep 0.7; exit 4"], { env: { PATH: process.env.PATH, LANG: "en_US.UTF-8" }, dir: slots, cwd: dir, reader,
			notice: (text) => notices.push(text), gate: async () => { mkdirSync(join(slots, "test-1", "use.txt")); } });
		deepStrictEqual([status, notices.map((text) => text.split(":")[0])], [4, ["HEAVY_USE_FAILED"]]);
	}) },
	{ name: "969: a real first run asks the records of its own kind in its slot folder", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		ok(hs.tryAcquire(slots, "test", process.ppid, () => true, info(process.ppid, NOW)));
		for (const entry of kindOf(0.1)) appendDuration(slots, { ...entry, at: iso(Date.now()) });
		const real = processReader()!;
		// Room for the 128 MiB that the kind needs, not for 4 GiB; the holder beside it uses nothing.
		const reader: ProcessReader = { ...real, children: (pid) => pid === process.ppid ? [] : real.children(pid), availableBytes: () => 2.2 * GIB };
		const run = (kind: "test" | "build", notice: (text: string) => void, stop?: Promise<void>) => hs.runHeavy(kind, ["sh", "-c", `: ${kind}`], { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, reader, lang: "en", notice,
			...(stop ? { signals: (signal: (name: "SIGTERM") => void) => { void stop.then(() => signal("SIGTERM")); return () => {}; } } : {}) });
		strictEqual(await run("test", (text) => { throw new Error(text); }), 0);
		const held = Promise.withResolvers<void>();
		const notices: string[] = [];
		strictEqual(await run("build", (text) => { notices.push(text); held.resolve(); }, held.promise), 143);
		ok(notices[0]!.includes("needs 4.0 GiB of free memory"), notices.join("\n"));
	}) },
	{ name: "741: a second run of a command knows the first one, and a first run after it is held back beside a live holder", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const base = { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, firstRun: { ...DECIDED, aloneMs: 0, besideBytes: Infinity, kindCommands: Infinity, admitMeasured: false } };
		const reader: ProcessReader = { ...processReader()!, availableBytes: () => 100 * GIB };
		strictEqual(await hs.runHeavy("test", ["sh", "-c", "exit 0"], { ...base, reader, notice: () => {} }), 0);
		ok(hs.tryAcquire(slots, "test", process.ppid, () => true, info(process.ppid, NOW)));
		strictEqual(await hs.runHeavy("test", ["sh", "-c", "exit 0"], { ...base, reader, notice: (text) => { throw new Error(text); } }), 0);
		const held: string[] = [];
		const stop = Promise.withResolvers<void>();
		const status = hs.runHeavy("test", ["sh", "-c", "exit 1"], { ...base, reader, lang: "en", notice: (text) => { held.push(text); stop.resolve(); },
			signals: (signal) => { void stop.promise.then(() => signal("SIGTERM")); return () => {}; } });
		strictEqual(await status, 143);
		ok(held[0]!.includes("waits to run alone"), held.join("\n"));
	}) },
	{ name: "994: a large sweep.sh of one temp folder says nothing about the sweep.sh of another, and the same script in a new folder is known, by its memory and its time", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const script = (folder: string, content: string) => {
			mkdirSync(join(dir, folder));
			writeFileSync(join(dir, folder, "sweep.sh"), content);
			return ["sh", join(dir, folder, "sweep.sh")];
		};
		const large = script("one", "exit 0 # large\n"), other = script("two", "exit 0 # small\n"), again = script("three", "exit 0 # large\n");
		const env = { PATH: process.env.PATH };
		const check = (command: readonly string[]) => hs.checkHeavy(command, { env, cwd: dir, dir: slots, print: () => {} });
		strictEqual(await hs.runHeavy("test", large, { env, cwd: dir, dir: slots, notice: () => {} }), 0);
		const [first] = readDurations(slots);
		rmSync(join(slots, ".durations.jsonl"));
		appendDuration(slots, { ...first!, mem: Math.round(28.3 * GIB) });
		deepStrictEqual([await check(large), await check(other), await check(again)], [1, 3, 1]);
		strictEqual(await hs.runHeavy("test", again, { env, cwd: dir, dir: slots, notice: () => {} }), 0);
		strictEqual(await hs.runHeavy("test", other, { env, cwd: dir, dir: slots, notice: () => {} }), 0);
		// With the switch off a script may delete itself: it is read before it runs.
		const fading = ["sh", join(dir, "four", "sweep.sh")];
		script("four", "rm \"$0\" # large\n");
		strictEqual(await hs.runUnslotted("test", fading, { env, cwd: dir, dir: slots, history: true, notice: () => {} }), 0);
		script("five", "rm \"$0\" # large\n");
		const lines = readDurations(slots);
		deepStrictEqual([lines[1]!.key === first!.key, lines[1]!.cmd === first!.cmd, lines[2]!.key === first!.key, lines[2]!.cmd === first!.cmd], [true, true, false, false]);
		strictEqual(await check(["sh", join(dir, "five", "sweep.sh")]), 0);
	}) },
	{ name: "994: records from before the update stay, count for nothing and stop no command", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots"), path = join(dir, "sweep.sh");
		mkdirSync(slots);
		writeFileSync(path, "exit 0\n");
		// The keys of the version before: the temp folder left out and the name of the script kept.
		const older = line({ key: commandKey(`sh ${path}`)!, cmd: await useKey(`sh ${path}`, dir, undefined), mem: Math.round(28.3 * GIB), at: iso(Date.now()) });
		appendDuration(slots, older);
		const options = { env: { PATH: process.env.PATH }, cwd: dir, dir: slots };
		strictEqual(await hs.checkHeavy(["sh", path], { ...options, print: () => {} }), 3);
		strictEqual(await hs.runHeavy("test", ["sh", path], { ...options, notice: (text) => { throw new Error(text); } }), 0);
		const lines = readDurations(slots);
		deepStrictEqual([lines.length, lines[0]!.mem, lines[1]!.cmd === older.cmd, lines[1]!.key === older.key], [2, older.mem, false, false]);
		strictEqual(await hs.checkHeavy(["sh", path], { ...options, print: () => {} }), 0);
	}) },
	{ name: "741: with the switch off a run is measured into a folder that stays switched off, and a stopped one is not", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		const base = { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, notice: () => {} };
		strictEqual(await hs.runUnslotted("build", ["sh", "-c", "exit 0"], base), 0);
		strictEqual(existsSync(slots), false, "without history nothing is written");
		strictEqual(await hs.runUnslotted("build", ["sh", "-c", "sleep 30"], { ...base, history: true, limitMs: 200, graceMs: 100 }), 124);
		strictEqual(await hs.runUnslotted("build", ["sh", "-c", "sleep 30"], { ...base, history: true, graceMs: 100, signals: (stop) => { const timer = setTimeout(() => stop("SIGTERM"), 200); return () => clearTimeout(timer); } }), 143);
		strictEqual(existsSync(slots), false, "a stopped light run says nothing");
		strictEqual(await hs.runUnslotted("build", ["sh", "-c", "exit 0"], { ...base, history: true, reader: null }), 0);
		strictEqual(existsSync(slots), false, "without a reader there is nothing to write");
		for (const exit of [0, 3]) strictEqual(await hs.runUnslotted("build", ["sh", "-c", `exit ${exit}`], { ...base, history: true }), exit);
		deepStrictEqual([heavySlotsEnabled(slots), readdirSync(slots).sort()], [false, [".durations.jsonl", ".switch"]]);
		deepStrictEqual(readDurations(slots).map(({ kind, exit, waitMs, mem }) => [kind, exit, waitMs, mem! > 0]), [["build", 0, 0, true], ["build", 3, 0, true]]);
	}) },
	{ name: "741: a long history is left to the gateway by a run in a slot and shortened by a run with the switch off", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		const base = { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, notice: () => {} };
		mkdirSync(slots);
		writeFileSync(join(slots, ".durations.jsonl"), `${JSON.stringify(line({ key: "k".repeat(600), cmd: undefined }))}\n`.repeat(HISTORY_KEEP + 100));
		strictEqual(await hs.runHeavy("test", ["sh", "-c", "exit 0"], base), 0);
		strictEqual(readDurations(slots).length, HISTORY_KEEP + 101);
		strictEqual(await hs.runUnslotted("test", ["sh", "-c", "exit 0"], { ...base, history: true }), 0);
		strictEqual(readDurations(slots).length, HISTORY_KEEP);
	}) },
	{ name: "741: a history that cannot be written with the switch off is told and leaves the exit status alone", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		mkdirSync(join(slots, ".durations.jsonl"), { recursive: true });
		const notices: string[] = [];
		strictEqual(await hs.runUnslotted("test", ["sh", "-c", "exit 4"], { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, history: true, notice: (text) => notices.push(text) }), 4);
		deepStrictEqual(notices.map((text) => text.split(":")[0]), ["HEAVY_HISTORY_FAILED"]);
	}) },
	{ name: "741: check answers light, heavy or no record with the values, the time and an exit status, and runs nothing", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots"), ran = join(dir, "ran");
		const command = ["touch", ran];
		const said: string[] = [];
		const options = { env: { PATH: process.env.PATH }, cwd: dir, dir: slots, now: NOW, print: (text: string) => { said.push(text); } };
		const check = async (lang: "ko" | "en", entry: "repo" | "cli" = "cli") => [await hs.checkHeavy(command, { ...options, lang, entry }), said.pop()] as const;
		deepStrictEqual(await check("ko"), [3, "기록 없음: 지난 7일 동안 이 명령을 끝까지 잰 기록이 없습니다. 헤비슬롯에서 하나만 돌려 재세요: zigmini heavy <종류> -- <명령>"]);
		deepStrictEqual(await check("en", "repo"), [3, "no record: no run of this command was measured to its end in the last 7 days. Run it once in a heavy slot to measure it: bun run heavy <kind> -- <command>"]);
		strictEqual(await hs.runHeavy("test", command, { env: options.env, cwd: dir, dir: slots, notice: () => {} }), 0);
		rmSync(ran);
		const { cmd } = readDurations(slots)[0]!;
		const answer = async (change: Partial<DurationLine>, lang: "ko" | "en") => {
			rmSync(join(slots, ".durations.jsonl"));
			appendDuration(slots, line({ cmd, at: new Date(new Date(2026, 11, 23, 9, 5).getTime()).toISOString(), ...change }));
			return check(lang);
		};
		const small = { mem: 412 * 1024 ** 2, cpu: 1.3 }, large = { mem: Math.round(5.8 * GIB), cpu: 6.2 };
		deepStrictEqual(await answer(small, "ko"), [0, "가벼움: 메모리 최대 412 MiB, CPU 최대 1.3코어(2026-12-23 09:05에 잼, 기록 1개). 헤비슬롯 없이 바로 돌려도 됩니다."]);
		deepStrictEqual(await answer(small, "en"), [0, "light: at most 412 MiB of memory and 1.3 CPU cores (measured 2026-12-23 09:05, records: 1). It may run without a heavy slot."]);
		deepStrictEqual(await answer(large, "ko"), [1, "무거움: 메모리 최대 5.8 GiB, CPU 최대 6.2코어(2026-12-23 09:05에 잼, 기록 1개). 헤비슬롯에서 돌리세요: zigmini heavy <종류> -- <명령>"]);
		deepStrictEqual(await answer({ ...small, exit: 1 }, "ko").then(([status]) => status), 3);
		const [status, outside = ""] = await answer({ ...small, out: true }, "en");
		ok(status === 1 && String(outside).startsWith("heavy: its work runs in a virtual machine such as Docker"), String(outside));
		strictEqual(existsSync(ran), false, "check ran the command");
	}) },
];

export const MEMORY_GUARDS: readonly Guard<Modules>[] = [...RULE, ...(process.platform === "darwin" ? MEASURED : [])];
