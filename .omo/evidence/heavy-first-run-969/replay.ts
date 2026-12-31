/**
 * Improvement 969: replays the heavy-slot history with the rules of two trees. It reads copies only and starts no command.
 *
 *   mkdir OLD && git archive v4.0.1-beta src | tar x -C OLD
 *   bun replay.ts --history durations.jsonl --tree OLD --tree <this repository>
 *
 * Every rule is the function of the tree itself: rank, commandEstimate, commandUse, holdOf, drains, mayBackfill, turn delays, step and
 * kindCap. Only the loop around them is new; it comes from the sim.ts of work 3c779a65, whose numbers stood on the operator's card.
 *
 * ASSUMPTIONS, all from there: a run uses its largest memory from start to end ("flat"), or a fifth of it (`low`) until half of its
 * time or until `growth` ("late"), because the history keeps no course over time. 12.4 GiB are free without heavy commands. The virtual machine
 * grows from 0.3 to 4.05 GiB in 2 minutes and goes 5 minutes after its last command. The length of a run does not depend on its
 * neighbours. Cancelled waits are not in the history.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values: opt } = parseArgs({ options: { tree: { type: "string", multiple: true }, history: { type: "string" } } });
const GIB = 1024 ** 3, MIN = 60_000, HOUR = 60 * MIN, TICK = 5_000;
const VM = { rest: 0.3, full: 4.05, limit: 4, growMs: 2 * MIN, idleMs: 5 * MIN };
interface Line { v: 1; kind: string; key: string; ms: number; waitMs: number; exit: number; at: string; cmd?: string; mem?: number; cpu?: number; out?: true; by?: string }
interface Run { i: number; line: Line; req: number; realStart: number; realEnd: number }
interface Live extends Run { start: number; grownAt: number; peak: number; first: boolean; need: number | null; machine?: { by: string | null; bytes: number; from: number }; estimate: any }
interface Wait extends Run { freeSince: number | null; heldSince: number | null; drain: boolean; passedBy: number }
interface Case { name: string; from?: string; base?: number; mac?: number; cores?: number; late?: boolean; low?: number; growth?: number; burst?: [count: number, gib: number, seconds: number];
	/** Commands with a record that ask half a minute after the burst: count, GiB, seconds. */
	measured?: [count: number, gib: number, seconds: number] }
const text = readFileSync(opt.history!, "utf8");
const all: Line[] = text.trim().split("\n").map((line) => JSON.parse(line));
const real: Run[] = all.map((line, i) => { const realEnd = Date.parse(line.at), realStart = realEnd - line.ms; return { i, line, req: realStart - line.waitMs, realStart, realEnd }; });
const round = (value: number, digits = 1) => Number(value.toFixed(digits));

async function rulesOf(tree: string) {
	const [use, schedule, turns, cap] = await Promise.all(["heavy-use.ts", "heavy-schedule.ts", "heavy-turn.ts", "heavy-capacity.ts"].map((name) => import(join(resolve(tree), "src", name))));
	return { use, schedule, turns, cap };
}

function simulate({ use, schedule, turns, cap }: Awaited<ReturnType<typeof rulesOf>>, { from, base = 12.4, mac = 24, cores = 14, late = false, low = 0.2, growth, burst, measured }: Case) {
	const FROM = from === undefined ? Math.min(...real.map((run) => run.req)) : Date.parse(from);
	let runs = real;
	if (burst) {
		const [count, size, seconds] = burst;
		runs = [...real.filter((run) => run.realEnd < FROM), ...Array.from({ length: count }, (_, n) => ({ i: 10_000 + n, req: FROM, realStart: FROM, realEnd: FROM + seconds * 1000,
			line: { v: 1 as const, kind: "test", key: `burst${n}`, cmd: `burst${n}`, ms: seconds * 1000, waitMs: 0, exit: 0, at: new Date(FROM + seconds * 1000).toISOString(), mem: Math.round(size * GIB), cpu: 2 } }))];
	}
	if (measured) {
		const [count, size, seconds] = measured;
		const line = (at: number): Line => ({ v: 1, kind: "test", key: "measured", cmd: "measured", ms: seconds * 1000, waitMs: 0, exit: 0, at: new Date(at).toISOString(), mem: Math.round(size * GIB), cpu: 2 });
		const run = (i: number, req: number): Run => ({ i, line: line(req + seconds * 1000), req, realStart: req, realEnd: req + seconds * 1000 });
		runs = [...runs, ...[1, 2].map((n) => run(20_000 + n, FROM - HOUR)), ...Array.from({ length: count }, (_, n) => run(20_010 + n, FROM + MIN / 2))];
	}
	const known = runs.filter((run) => run.realEnd < FROM);
	const steady = (line: Line): Line => line.out ? { ...line, by: "machine" } : line;
	const history: Line[] = known.map((run) => steady(run.line));
	let version = 0;
	const cache = new Map<string, { version: number; value: any }>();
	const cached = <T>(key: string, make: () => T): T => {
		const hit = cache.get(key);
		if (hit?.version === version) return hit.value;
		const value = make();
		cache.set(key, { version, value });
		return value;
	};
	let t = FROM;
	const useOf = (run: Run) => cached(`use ${run.line.cmd} ${run.line.kind}`, () => use.commandUse(history, run.line.cmd ?? null, t, use.FIRST_RUN, run.line.kind));
	const estimateOf = (run: Run) => cached(`time ${run.line.kind} ${run.line.key}`, () => schedule.commandEstimate(history, run.line));
	const spans: { start: number; end: number | null; i: number }[] = known.filter((run) => run.line.out).map((run) => ({ start: run.realStart, end: run.realEnd, i: run.i }));
	const vmSize = (): number | null => {
		let boot = 0, last = -Infinity;
		for (const { start, end } of spans) {
			if (start > t) break;
			if (start > last + VM.idleMs) boot = start;
			last = Math.max(last, end ?? Infinity);
		}
		return t > last + VM.idleMs ? null : Math.min(VM.full, VM.rest + (VM.full - VM.rest) * (t - boot) / VM.growMs);
	};
	const live = new Map<number, Live>(), waiting = new Map<number, Wait>();
	const done: { run: Run; start: number; first: boolean; need: number }[] = [];
	const usedNow = (run: Live) => (run.line.mem ?? 0) * (late && run.line.key !== "measured" && t - run.start < (growth === undefined ? run.line.ms / 2 : growth * 1000) ? low : 1);
	const available = () => base - [...live.values()].reduce((sum, run) => sum + usedNow(run) / GIB, 0) - ((vmSize() ?? VM.rest) - VM.rest);
	const kindCount = (kind: string) => [...live.values()].filter((run) => run.line.kind === kind).length;
	let state: any = null, idle = 0, busyTotal = 0, cpuAt = t, sampledAt = -Infinity;
	const publish = () => {
		if (t - sampledAt < cap.SAMPLE_MS) return;
		sampledAt = t;
		const busy = Math.min(1, [...live.values()].reduce((sum, run) => sum + Math.min(cores, run.line.cpu ?? 0), 0) / cores);
		busyTotal += (t - cpuAt) * cores;
		idle += (t - cpuAt) * cores * (1 - busy);
		cpuAt = t;
		const sample = { logicalCores: cores, cpu: { idleMs: idle, totalMs: busyTotal }, memBytes: mac * GIB, pressureLevel: 1, availableBytes: available() * GIB, swapUsedBytes: 0, diskFreeBytes: 110 * GIB };
		const before = state ?? { ...cap.initialState(sample), total: cap.ceiling(sample) };
		const can = (run: Run, total: number) => live.size < total && kindCount(run.line.kind) < cap.kindCap(run.line.kind, total);
		state = cap.step(before, sample, [...waiting.values()].some((run) => !can(run, before.total) && can(run, before.total + 1))).state;
	};
	const start = (run: Wait, need: any) => {
		const from = (vmSize() ?? VM.rest) * GIB;
		live.set(run.i, { ...run, start: t, grownAt: t, peak: 0, first: need.first, need: need.first ? null : need.need, estimate: estimateOf(run),
			...(need.machine && !need.first ? { machine: { ...need.machine, from } } : {}) });
		if (run.line.out) spans.push({ start: t, end: null, i: run.i });
		waiting.delete(run.i);
		for (const other of waiting.values()) if (other.req < run.req) other.passedBy++;
		done.push({ run, start: t, first: need.first, need: need.need });
	};
	const holdFor = (need: any) => {
		const size = vmSize(), machines = size === null ? [] : [{ by: "machine", bytes: size * GIB, limit: VM.limit * GIB }];
		const running = [...live.values()].map((run) => ({ first: run.first, need: run.need, bytes: usedNow(run), peak: run.peak, grownAt: run.grownAt, claimedAt: run.start, machine: run.machine }));
		return use.holdOf(need, running, available() * GIB, t, use.FIRST_RUN, machines);
	};
	const arrivals = runs.filter((run) => run.realEnd >= FROM).sort((a, b) => a.req - b.req);
	const own = new Set(arrivals.map((run) => run.i));
	const risk = { lowest: Infinity, below2: 0, below0: 0 };
	const rankHistory = () => cached("rank", () => {
		const keys = new Set([...waiting.values(), ...arrivals.slice(0, 200)].map((run) => run.line.key));
		const recent = new Set(history.filter((line) => line.kind === "mutation" && line.exit === 0).slice(-20));
		return history.filter((line) => keys.has(line.key) || recent.has(line));
	});
	while (arrivals.length > 0 || waiting.size > 0 || live.size > 0) {
		if (waiting.size === 0 && live.size === 0 && arrivals[0]!.req > t + TICK) t = arrivals[0]!.req;
		for (const run of [...live.values()]) {
			if (t < run.start + run.line.ms) continue;
			live.delete(run.i);
			const span = spans.find((entry) => entry.i === run.i);
			if (span) span.end = t;
			history.push({ ...steady(run.line), waitMs: run.start - run.req, at: new Date(t).toISOString() });
			version++;
		}
		// As the runner writes its use file: a new value, and its time, only when the most has grown by a twentieth.
		for (const run of live.values()) if (usedNow(run) > run.peak * 1.05) { run.peak = usedNow(run); run.grownAt = t; }
		while (arrivals.length > 0 && arrivals[0]!.req <= t) {
			const run = arrivals.shift()!;
			waiting.set(run.i, { ...run, freeSince: null, heldSince: null, drain: false, passedBy: 0 });
		}
		publish();
		const total: number = state.total;
		if (waiting.size > 0) {
			const ranked = schedule.rank([...waiting.values()].map((run) => ({ pid: run.i, kind: run.line.kind, startedAt: run.req, key: run.line.key, passedBy: run.passedBy })), rankHistory(), t, new Map());
			const order: Wait[] = ranked.map(({ pid }: { pid: number }) => waiting.get(pid)!);
			const barrier = order.findIndex((run) => run.drain && kindCount(run.line.kind) < cap.kindCap(run.line.kind, total));
			for (const [position, run] of order.entries()) {
				const kindFree = kindCount(run.line.kind) < cap.kindCap(run.line.kind, total), need = useOf(run);
				const behind = barrier >= 0 && position > barrier && !turns.mayBackfill(estimateOf(run), [...live.values()].map((other) => ({ claimedAt: other.start, estimate: other.estimate })), t);
				let usable = kindFree && live.size < total && !behind;
				if (usable && holdFor(need) !== null) { usable = false; run.heldSince ??= t; }
				run.freeSince = usable ? run.freeSince ?? t : null;
				// One start in a tick: the others look again at the new state.
				if (usable && t - run.freeSince! >= position * turns.RANK_DELAY_MS) { start(run, need); break; }
				run.drain = kindFree && run.heldSince !== null && use.drains(run.heldSince, t);
			}
		}
		const left = available();
		risk.lowest = Math.min(risk.lowest, left);
		if (left < 2) risk.below2 += TICK / MIN;
		if (left < 0) risk.below0 += TICK / MIN;
		t += TICK;
	}
	const mine = done.filter(({ run }) => own.has(run.i));
	const wait = mine.map(({ run, start }) => (start - run.req) / HOUR), short = mine.flatMap(({ run }, n) => run.line.ms < MIN ? [wait[n]!] : []);
	const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
	return { runs: mine.length, hours: sum(wait), longest: Math.max(...wait) * 60, shortHours: sum(short), over: mine.filter(({ first, run, need }) => first && (run.line.mem ?? 0) > need).length, ...risk };
}

const LATE41 = "2026-12-29T21:48:00+09:00", BURST = "2026-12-31T14:00:00+09:00";
const CASES: Case[] = [
	{ name: "7 days" }, { name: "7 days, memory grows late", late: true }, { name: "2026-12-31", from: "2026-12-31T00:00:00+09:00" }, { name: "41 hours", from: LATE41 },
	{ name: "41 hours, 3 GiB less free", from: LATE41, base: 9.4 }, { name: "41 hours, Mac with 16 GB", from: LATE41, base: 7, mac: 16 }, { name: "41 hours, Mac with 8 GB", from: LATE41, base: 4, mac: 8 },
	{ name: "six of 5.9 GiB, 4 min, grow after 120 s (the operator's card)", from: BURST, late: true, growth: 120, burst: [6, 5.9, 240] },
	// Seen on 2026-12-31: a first mutation run stood still at 120 MiB from second 7 to 115 and then grew to 5.2 GiB.
	...[1.7, 2.2, 2.7].map((gib): Case => ({ name: `one of 5.2 GiB that grows after 115 s, beside measured ones of ${gib} GiB`, from: BURST, late: true, low: 0.023, growth: 115, burst: [1, 5.2, 240], measured: [4, gib, 600] })),
	...[120, 170, 250, 400].map((growth): Case => ({ name: `six of 5.9 GiB, 10 min, grow after ${growth} s`, from: BURST, late: true, growth, burst: [6, 5.9, 600] })),
];
console.log(`history sha256 ${createHash("sha256").update(text).digest("hex")}, ${all.length} runs\n`);
console.log("| case | rules | runs | waited h | change | under 1 min h | change | longest min | first runs over their need | lowest free GiB | min below 2 | min below 0 |\n| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
const trees = await Promise.all(opt.tree!.map(rulesOf));
for (const entry of CASES) {
	let before: ReturnType<typeof simulate> | undefined;
	for (const [i, rules] of trees.entries()) {
		const now = simulate(rules, entry), change = (a: number, b?: number) => b ? `${Math.round((a / b - 1) * 100)}%` : "";
		console.log(`| ${[entry.name, i === 0 ? "before" : "after", now.runs, round(now.hours), change(now.hours, before?.hours), round(now.shortHours), change(now.shortHours, before?.shortHours), round(now.longest), now.over, round(now.lowest), round(now.below2), round(now.below0)].join(" | ")} |`);
		before ??= now;
	}
}
