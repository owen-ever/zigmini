import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { kindCap } from "../../src/heavy-capacity.ts";
import { type DurationLine, MAX_OVERTAKES, rank, type Waiter } from "../../src/heavy-schedule.ts";
import * as turn from "../../src/heavy-turn.ts";
import { GUARDS } from "./heavy-turn.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`improvement 514 turn: ${guard.name}`, () => guard.run({ turn }));

async function git(cwd: string, ...args: string[]): Promise<void> {
	const child = Bun.spawn(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, stdout: "ignore", stderr: "pipe" });
	const [code, error] = await Promise.all([child.exited, new Response(child.stderr).text()]);
	if (code !== 0) throw new Error(`git ${args.join(" ")}: ${error}`);
}

async function inRepo(body: (dir: string) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-turn-"));
	try {
		await git(dir, "init", "-q", "-b", "main");
		for (const name of ["a.ts", "b.ts", "keep.ts"]) writeFileSync(join(dir, name), `${name}\n`);
		await git(dir, "add", ".");
		await git(dir, "commit", "-q", "-m", "base");
		await body(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("real git: committed since origin/dev plus uncommitted and untracked files, each once, from any folder", () => inRepo(async (dir) => {
	await git(dir, "update-ref", "refs/remotes/origin/dev", "HEAD");
	writeFileSync(join(dir, "a.ts"), "changed\n");
	await git(dir, "commit", "-q", "-am", "work");
	writeFileSync(join(dir, "a.ts"), "changed again\n");
	writeFileSync(join(dir, "b.ts"), "uncommitted\n");
	mkdirSync(join(dir, "sub"));
	writeFileSync(join(dir, "sub", "new.ts"), "untracked\n");
	expect([await turn.changedFiles(dir), await turn.changedFiles(join(dir, "sub"))]).toEqual([3, 3]);
}));

test("real git: origin/HEAD stands in for origin/dev, and without both only uncommitted files count", () => inRepo(async (dir) => {
	writeFileSync(join(dir, "a.ts"), "committed\n");
	await git(dir, "commit", "-q", "-am", "work");
	writeFileSync(join(dir, "b.ts"), "uncommitted\n");
	const alone = await turn.changedFiles(dir);
	await git(dir, "update-ref", "refs/remotes/origin/main", "HEAD~1");
	await git(dir, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
	expect([alone, await turn.changedFiles(dir)]).toEqual([1, 2]);
}));

test("real git: a folder outside any git tree has no change size", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-turn-plain-"));
	try {
		expect(await turn.changedFiles(dir)).toBeNull();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

/** The engine polls every 500 ms (POLL_MS in src/heavy-slot.ts); the simulation steps in the same ticks. */
const TICK = 500;
const BASE = Date.parse("2026-12-22T09:00:00.000Z");
const KINDS = ["test", "test", "test", "android", "mutation"] as const;
const LENGTHS = [2, 6, 30, 120] as const;

function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

interface SimWaiter {
	readonly pid: number;
	readonly kind: string;
	readonly requestedAt: number;
	readonly arrives: number;
	readonly ticks: number;
	readonly known: boolean;
	readonly stuck: boolean;
	freeSince: number | null;
	seen: ReadonlySet<string>;
	passedBy: number;
	startedAt: number | null;
	overtaken: number;
	/** Measured by the simulation itself, apart from turn()'s own bookkeeping. */
	usableSince: number | null;
	/** The most live waiters seen since usableSince: the rank delay of this waiter is bounded by them. */
	mostWaiters: number;
}

interface SimHolder {
	readonly pid: number;
	readonly kind: string;
	readonly requestedAt: number;
	readonly end: number;
}

interface Outcome {
	readonly waited: number;
	readonly delayedClaims: number;
	readonly rankOvertakes: number;
	readonly stuckFirst: number;
	readonly failure: string | null;
}

/**
 * One arrival pattern played tick by tick: every waiter polls once per tick in a random order, counts overtakes, ranks the
 * live waiters with rank() and asks turn(); one waiter (an old copy) never claims. An overtake of A is a claim by a command
 * that asked later than A while A could have used a slot at that moment; a claim while A's kind is full is not one.
 * An idle slot is measured per waiter, from the first tick a slot was usable for it: a pool-wide run would chain
 * different free slots that successive waiters each took within their own delay. Its bound is the most live waiters
 * during that time: a waiter's rank, and so its delay, follows the queue it waits in, not the queue left after claims.
 */
function simulate(seed: number): Outcome {
	const random = mulberry32(seed);
	const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
	const total = 1 + Math.floor(random() * 4);
	const count = 2 + Math.floor(random() * 7);
	const waiters: SimWaiter[] = Array.from({ length: count + 1 }, (_, i) => {
		const arrives = Math.floor(random() * 60);
		return {
			pid: 100 + i, kind: pick(KINDS), arrives, requestedAt: BASE + arrives * TICK - Math.floor(random() * TICK), ticks: pick(LENGTHS),
			known: random() < 0.8, stuck: i === count, freeSince: null, seen: new Set(), passedBy: 0, startedAt: null, overtaken: 0, usableSince: null, mostWaiters: 0,
		};
	});
	const history: DurationLine[] = waiters.filter((w) => w.known).flatMap((w) => [0, 1].map(() =>
		({ v: 1, kind: w.kind, key: `k${w.pid}`, ms: w.ticks * TICK, waitMs: 0, exit: 0, at: "2026-12-21T00:00:00.000Z" }) as const));
	let holders: SimHolder[] = Array.from({ length: Math.floor(random() * (total + 1)) }, (_, i) =>
		({ pid: 10 + i, kind: "test", requestedAt: BASE - 9_000, end: BASE + (1 + Math.floor(random() * 40)) * TICK }));
	const cap = (kind: string) => kindCap(kind === "android" ? "android" : kind === "mutation" ? "mutation" : "test", total);
	const usable = (kind: string) => holders.length < total && holders.filter((h) => h.kind === kind).length < cap(kind);
	const outcome = { waited: 0, delayedClaims: 0, rankOvertakes: 0, stuckFirst: 0 };
	for (let tick = 0; tick < 20_000; tick++) {
		const now = BASE + tick * TICK;
		holders = holders.filter((h) => h.end > now);
		const live = waiters.filter((w) => w.arrives <= tick && w.startedAt === null);
		if (live.every((w) => w.stuck) && waiters.every((w) => w.stuck || w.startedAt !== null)) return { ...outcome, failure: null };
		const asWaiter = (w: SimWaiter): Waiter => ({ pid: w.pid, kind: w.kind, startedAt: w.requestedAt, key: w.known ? `k${w.pid}` : null, files: null, passedBy: w.passedBy });
		for (const w of [...live].sort(() => random() - 0.5)) {
			if (w.stuck) continue;
			const seenNow = turn.overtakes(w.requestedAt, w.seen, holders.map((h) => ({ pid: h.pid, startedAt: new Date(h.requestedAt).toISOString() })));
			w.seen = seenNow.seen;
			w.passedBy += seenNow.count;
			const waiting = live.filter((other) => other.startedAt === null);
			const order = rank(waiting.map(asWaiter), history, now, new Map()).map((entry) => entry.pid);
			if (order[0] === waiting.find((other) => other.stuck)?.pid) outcome.stuckFirst++;
			const decision = turn.turn({ order, pid: w.pid, usable: usable(w.kind), freeSince: w.freeSince, now });
			w.freeSince = decision.freeSince;
			if (!decision.claim) continue;
			const plain = rank(waiting.map((other) => ({ ...asWaiter(other), key: null })), history, now, new Map()).map((entry) => entry.pid);
			if (plain.indexOf(w.pid) > order.indexOf(w.pid)) outcome.rankOvertakes++;
			for (const other of waiting) {
				if (other !== w && !other.stuck && other.requestedAt < w.requestedAt && usable(other.kind)) other.overtaken++;
			}
			if (decision.position > 0) outcome.delayedClaims++;
			if (tick > w.arrives) outcome.waited++;
			w.startedAt = now;
			holders.push({ pid: w.pid, kind: w.kind, requestedAt: w.requestedAt, end: now + w.ticks * TICK });
		}
		const victim = waiters.find((w) => w.overtaken > MAX_OVERTAKES);
		if (victim) return { ...outcome, failure: `pid ${victim.pid} overtaken ${victim.overtaken} times at tick ${tick}` };
		const stillWaiting = live.filter((w) => w.startedAt === null);
		for (const w of stillWaiting.filter((other) => !other.stuck)) {
			const waitersNow = live.length;
			w.mostWaiters = usable(w.kind) && w.usableSince !== null ? Math.max(w.mostWaiters, waitersNow) : waitersNow;
			w.usableSince = usable(w.kind) ? w.usableSince ?? now : null;
			if (w.usableSince !== null && now - w.usableSince > w.mostWaiters * 1_000) {
				return { ...outcome, failure: `pid ${w.pid} saw a usable slot free ${now - w.usableSince} ms with at most ${w.mostWaiters} waiters at tick ${tick}` };
			}
		}
	}
	return { ...outcome, failure: `not every waiter started: ${waiters.filter((w) => !w.stuck && w.startedAt === null).map((w) => w.pid).join(",")}` };
}

test("simulation: 300 seeded arrival patterns, every waiter starts, no slot idles, nobody is overtaken over the limit", () => {
	const seed = process.env.ZGW_TEST_SEED ? Number(process.env.ZGW_TEST_SEED) : Math.floor(Math.random() * 2 ** 31);
	console.log(`SIMULATION_SEED heavy-turn seed=${seed}`);
	const failures: string[] = [];
	const totals = { waited: 0, delayedClaims: 0, rankOvertakes: 0, stuckFirst: 0 };
	for (let pattern = 0; pattern < 300; pattern++) {
		const result = simulate(seed + pattern);
		if (result.failure) failures.push(`pattern seed ${seed + pattern}: ${result.failure}`);
		for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] += result[key];
	}
	console.log(`SIMULATION_RESULT seed=${seed} patterns=300 failures=${failures.length} ${JSON.stringify(totals)}`);
	expect(failures).toEqual([]);
	expect(Object.values(totals).every((value) => value > 0)).toBe(true);
}, 60_000);
