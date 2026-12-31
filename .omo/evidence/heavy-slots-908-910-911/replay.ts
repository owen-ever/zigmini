/**
 * Plays the real heavy-slot history through the real acquire() of a source tree, with a fake clock and a pretended Mac.
 * See README.md for the model, its assumptions and the options.
 */
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { appendFileSync, existsSync, keepInMemory, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "./slot-files.ts";

const HERE = import.meta.dir;
const GIB = 1024 ** 3, SEC = 1_000, MIN = 60 * SEC, HOUR = 60 * MIN;
const CORES = 14, MAC_GIB = 24, DISK_GIB = 110;
const FIRST_ALONE_MS = 3 * MIN, FIRST_SHARE = 4;
/** Machine of the containers, in GiB: ASSUMPTION, see machineSize. */
const VM = { rest: 0.3, full: 4.05, limit: 4, growMs: 2 * MIN, idleMs: 5 * MIN };
/** Measured on 2026-12-31 (KST): available memory, what the commands used then, and the size of the machine. */
const POINTS = [
	{ at: "08:45:03", available: 8.4, used: 0.11, machine: 4.05 },
	{ at: "08:50:48", available: 8.1, used: 0.12, machine: 4.05 },
	{ at: "08:57:33", available: 8.7, used: 0.41, machine: 4.05 },
];
const BASE = POINTS.reduce((sum, p) => sum + p.available + p.used + p.machine - VM.rest, 0) / POINTS.length;
const MEMORY: Record<string, number> = { base: BASE, tight: BASE - 3, loose: BASE + 3 };

interface Line {
	v: 1; kind: string; key: string; ms: number; waitMs: number; exit: number; at: string;
	cmd?: string; mem?: number; cpu?: number; out?: true; files?: number; by?: string;
}
/** One run, real or simulated. `line` is its fact line; times are ms. */
interface Run { i: number; line: Line; req: number; start: number | null; end: number | null; carried: boolean }
interface Span { start: number; end: number | null }

const { values: opt } = parseArgs({ options: {
	tree: { type: "string", default: join(HERE, "before-tree") }, label: { type: "string", default: "before" },
	history: { type: "string", default: join(HERE, "durations.jsonl") }, out: { type: "string" },
	from: { type: "string", default: "2026-12-30T00:00:00+09:00" }, to: { type: "string" }, cut: { type: "boolean", default: false },
	tick: { type: "string", default: "5000" }, memory: { type: "string", default: "base,tight,loose" }, totals: { type: "string", default: "2,step" },
	disk: { type: "boolean", default: false }, child: { type: "boolean", default: false },
} });
const TICK = Number(opt.tick);
const FROM = Date.parse(opt.from!);
const tree = resolve(opt.tree!);
const load = (name: string) => import(join(tree, "src", name));
// The code of the tree runs as it is; only its node:fs is the one that keeps the simulated slot folder in memory.
if (opt.child && !opt.disk) {
	Bun.plugin({ name: "slot files in memory", setup(build) {
		build.onLoad({ filter: /\/src\/.*\.ts$/ }, async ({ path }) =>
			({ loader: "ts", contents: (await Bun.file(path).text()).replaceAll(`from "node:fs"`, `from ${JSON.stringify(join(HERE, "slot-files.ts"))}`) }));
	} });
}

const iso = (ms: number) => new Date(ms).toISOString();
const kst = (ms: number | null) => ms === null ? "-" : new Date(ms + 9 * HOUR).toISOString().slice(5, 19).replace("T", " ");
const round = (value: number, digits = 2) => Number(value.toFixed(digits));
const gib = (line: Line) => (line.mem ?? 0) / GIB;
const flush = () => new Promise<void>((done) => setImmediate(done));

/**
 * ASSUMPTION. The size of the virtual machine in GiB at `t`, null while it is at rest. It starts with the first container
 * command at VM.rest, grows evenly to VM.full within VM.growMs, whatever the commands do, keeps that size, and gives its
 * memory back once no container command has run for VM.idleMs. `spans` are the container commands in order of their start.
 */
function machineSize(spans: readonly Span[], t: number): number | null {
	let boot = 0, last = -Infinity;
	for (const { start, end } of spans) {
		if (start > t) break;
		if (start > last + VM.idleMs) boot = start;
		last = Math.max(last, end ?? Infinity);
	}
	return t > last + VM.idleMs ? null : Math.min(VM.full, VM.rest + (VM.full - VM.rest) * (t - boot) / VM.growMs);
}
const machineExtra = (spans: readonly Span[], t: number) => (machineSize(spans, t) ?? VM.rest) - VM.rest;

const lines = readFileSync(opt.history!, "utf8").trim().split("\n").map((text) => JSON.parse(text) as Line);
const real: Run[] = lines.map((line, i) => {
	const end = Date.parse(line.at), start = end - line.ms;
	return { i, line, req: start - line.waitMs, start, end, carried: false };
});
const TO = opt.to ? Date.parse(opt.to) : Math.max(...real.map((run) => run.end!)) + 1;
/** The runs of the replay: everything unfinished at FROM and everything asked for until TO. */
const played = real.filter((run) => run.end! >= FROM && run.req < TO).map((run) => ({ ...run, carried: run.start! < FROM }));

function median(values: readonly number[]): number {
	const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
	return sorted.length === 0 ? 0 : sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function waits(runs: readonly Run[], until: number) {
	const ms = runs.map((run) => (run.start ?? until) - run.req);
	return {
		runs: runs.length, totalHours: round(ms.reduce((a, b) => a + b, 0) / HOUR), medianMin: round(median(ms) / MIN), longestMin: round(Math.max(0, ...ms) / MIN),
		over60Min: ms.filter((wait) => wait > HOUR).length,
	};
}

interface Judge { commandUse: (history: readonly Line[], cmd: string | null, now: number) => { first: boolean; need: number; measured: { mem: number } | null }; kindCap: (kind: string, total: number) => number }

/** The same figures for a simulated and for the real course. `totals` answers the number of slots at a time, one entry per reading. */
function figures(runs: readonly Run[], history: readonly Line[], base: number, totals: Record<string, (t: number) => number>, until: number, { commandUse, kindCap }: Judge) {
	const mine = runs.filter((run) => !run.carried);
	const started = runs.filter((run) => run.start !== null).sort((a, b) => a.start! - b.start!);
	const before = real.filter((run) => run.end! < FROM);
	const spans: Span[] = [...before.filter((run) => run.line.out).map((run) => ({ start: run.start!, end: run.end })), ...started.filter((run) => run.line.out).map((run) => ({ start: run.start!, end: run.end }))]
		.sort((a, b) => a.start - b.start);
	const facts = new Map(started.map((run) => {
		const use = commandUse(history.filter((line) => Date.parse(line.at) <= run.start!), run.line.cmd ?? null, run.start!);
		return [run, { first: use.first, need: use.need / GIB, own: (use.measured?.mem ?? 0) * 1.25 / GIB }];
	}));
	const firsts = started.filter((run) => facts.get(run)!.first && !run.carried);
	const near = (beside: boolean) => firsts.filter((run, n) => firsts.slice(0, n).some((other) => run.start! - other.start! < FIRST_ALONE_MS && (!beside || (other.end ?? Infinity) > run.start!))).length;

	let samples = 0, waiting = 0, lowest = Infinity, lowestAt = 0, overcommitted = 0;
	const free = Object.fromEntries(Object.keys(totals).map((name) => [name, { any: 0, usable: 0 }]));
	const peak = { sum: 0, had: 0, at: 0 }, tightest = { left: Infinity, sum: 0, had: 0, at: 0 }, counted = { left: Infinity, sum: 0, had: 0, at: 0 };
	const solo: { from: number; to: number; i: number; kind: string }[] = [];
	const step = 5 * SEC;
	for (let t = FROM; t < until; t += step) {
		const active = started.filter((run) => run.start! <= t && (run.end ?? Infinity) > t);
		const queue = runs.filter((run) => run.req <= t && (run.start ?? Infinity) > t);
		samples++;
		if (queue.length > 0) {
			waiting++;
			for (const [name, total] of Object.entries(totals)) {
				if (active.length >= total(t)) continue;
				free[name]!.any++;
				if (queue.some((run) => active.filter((other) => other.line.kind === run.line.kind).length < kindCap(run.line.kind, total(t)))) free[name]!.usable++;
			}
			if (active.length === 1) {
				const { i, line } = active[0]!, last = solo.at(-1);
				if (last?.i === i && last.to >= t - step) last.to = t;
				else solo.push({ from: t, to: t, i, kind: line.kind });
			}
		}
		const had = base - machineExtra(spans, t);
		const available = had - active.reduce((sum, run) => sum + gib(run.line), 0);
		if (available < lowest) [lowest, lowestAt] = [available, t];
		if (active.length === 0) continue;
		// What the runs use plus what is still kept for them. `sum` counts the room the machine can still take once; `asCounted` is the
		// way of the code before the fixes, which keeps the whole share of a container command until it ends.
		let sum = 0, asCounted = 0, sharesMachine = false;
		for (const run of active) {
			const { first, need, own } = facts.get(run)!, used = gib(run.line), alone = first && t - run.start! < FIRST_ALONE_MS;
			const mem = first ? Math.max(used * 1.5, alone ? FIRST_SHARE : 0) : Math.max(own, used);
			sum += mem;
			asCounted += first ? mem : Math.max(need, used);
			if (run.line.out && !alone) sharesMachine = true;
		}
		if (sharesMachine) sum += Math.max(0, VM.full - (machineSize(spans, t) ?? VM.rest));
		if (sum > had) overcommitted++;
		if (sum > peak.sum) Object.assign(peak, { sum, had, at: t });
		if (had - sum < tightest.left) Object.assign(tightest, { left: had - sum, sum, had, at: t });
		if (had - asCounted < counted.left) Object.assign(counted, { left: had - asCounted, sum: asCounted, had, at: t });
	}
	const neat = <T extends { at: number }>(value: T) => Object.fromEntries(Object.entries(value).map(([name, x]) => [name, name === "at" ? kst(x as number) : round(x as number)]));
	return {
		waits: waits(mine, until),
		waitsByKind: Object.fromEntries([...new Set(mine.map((run) => run.line.kind))].sort().map((kind) => [kind, waits(mine.filter((run) => run.line.kind === kind), until)])),
		unstarted: runs.filter((run) => run.start === null).length,
		hours: { simulated: round((until - FROM) / HOUR), withWaiters: round(waiting * step / HOUR), oneRunWhileOthersWait: round(solo.reduce((ms, span) => ms + span.to - span.from + step, 0) / HOUR) },
		/** Share of the whole time with a free slot while commands waited; `usable`: at least one waiter's kind had a free place too. */
		freeWhileWaiting: Object.fromEntries(Object.entries(free).map(([name, { any, usable }]) => [name, { share: round(any / samples, 3), usable: round(usable / samples, 3) }])),
		lowestAvailableGiB: { gib: round(lowest), at: kst(lowestAt) },
		usedPlusReservedGiB: { largest: neat(peak), leastRoom: neat(tightest), passedWhatTheMacHad: overcommitted > 0, passedMin: round(overcommitted * step / MIN), leastRoomAsTheOldCodeCounts: neat(counted) },
		firstRuns: { starts: firsts.length, within3MinOfAnother: near(false), within3MinBesideARunningOne: near(true) },
		solo,
	};
}

async function simulate(memoryName: string, totalName: string) {
	const base = MEMORY[memoryName]!;
	const [hs, cap, publisher, queue, slots, use, schedule] = await Promise.all(
		["heavy-slot.ts", "heavy-capacity.ts", "heavy-capacity-publisher.ts", "heavy-queue.ts", "heavy-slots.ts", "heavy-use.ts", "heavy-schedule.ts"].map(load));
	const judge: Judge = { commandUse: use.commandUse, kindCap: cap.kindCap };
	/** The gate of the code after the fixes also asks for the virtual machines. */
	const knowsMachines = /\bmachines\b/.test(readFileSync(join(tree, "src", "heavy-slot.ts"), "utf8"));
	const dir = join(HERE, "work", `${opt.label}-${memoryName}-${totalName}-${TICK}-${process.pid}`);
	if (opt.disk) mkdirSync(dir, { recursive: true });
	else keepInMemory(dir);

	// Lines of commands that never come again answer no question, except the recent mutation runs (design 908). Leaving them out keeps each poll fast.
	const keys = new Set(played.map(({ line }) => `${line.kind} ${line.key}`)), cmds = new Set(played.map(({ line }) => line.cmd));
	const known = real.filter((run) => run.end! < FROM).map((run) => run.line);
	const mutations = new Set(known.filter((line) => line.kind === "mutation" && line.exit === 0).slice(-40));
	const history = known.filter((line) => keys.has(`${line.kind} ${line.key}`) || (line.cmd !== undefined && cmds.has(line.cmd)) || mutations.has(line));
	const historyFile = join(dir, schedule.DURATIONS_FILE);
	writeFileSync(historyFile, history.map((line) => `${JSON.stringify(line)}\n`).join(""));

	let t = FROM;
	const runs: Run[] = [];
	const live = new Map<number, Run>();
	const held = new Map<number, { release(): void }>();
	const sleepers = new Map<number, () => void>();
	const errors: string[] = [];
	const spans: Span[] = real.filter((run) => run.line.out && run.end! < FROM).map((run) => ({ start: run.start!, end: run.end }));
	const spanOf = new Map<number, Span>();
	const alive = (pid: number) => pid === process.pid || live.has(pid);
	const active = () => [...held.keys()].map((pid) => live.get(pid)!);
	const available = () => base - active().reduce((sum, run) => sum + gib(run.line), 0) - machineExtra(spans, t);
	const machines = () => {
		const size = machineSize(spans, t);
		return size === null ? [] : [{ by: "machine", bytes: Math.round(size * GIB), limit: VM.limit * GIB }];
	};
	const snapshot = () => slots.readHeavySlots(dir, alive, t);
	const infoOf = (run: Run) => ({ v: 1, kind: run.line.kind, command: `run ${run.i}`, startedAt: iso(run.req), session: null });
	const limitOf = (run: Run): number => slots.HEAVY_LIMIT_MS[run.line.kind];
	/** The end record; it counts only as an overtake of someone who asked earlier and still waits. */
	const endFile = (run: Run) => slots.endRecordName(iso(run.req), 1_000_000 + run.i) as string;
	const writeEnd = (run: Run, endedAt: number) => writeFileSync(join(dir, endFile(run)),
		JSON.stringify({ ...infoOf(run), endedAt: iso(endedAt), exitCode: run.line.exit, signal: null, timedOut: false, limitMs: limitOf(run) }));
	const dropEnds = () => {
		const oldest = Math.min(Infinity, ...[...sleepers.keys()].map((pid) => live.get(pid)!.req));
		for (const name of readdirSync(dir)) if (name.startsWith(".end-") && Number(name.split("-")[1]) <= oldest) rmSync(join(dir, name));
	};

	const ask = (source: Run) => {
		const pid = 1_000_000 + source.i;
		const run: Run = { ...source, start: null, end: null };
		runs.push(run);
		live.set(pid, run);
		const gate = {
			expected: (at: number) => use.commandUse(history, run.line.cmd ?? null, at),
			// A run that was already going when the replay starts is not asked about room again.
			available: run.carried ? () => Infinity : () => available() * GIB,
			bytesOf: (other: number) => held.has(other) ? live.get(other)?.line.mem ?? 0 : 0, policy: use.FIRST_RUN, ...(knowsMachines ? { machines } : {}),
		};
		void hs.acquire(dir, run.line.kind, {
			pid, alive, now: () => t, random: () => 0.5, key: run.line.key, files: Promise.resolve(run.line.files ?? null), lang: "en", notice: () => {}, pollMs: TICK,
			sleep: () => new Promise<void>((wake) => sleepers.set(pid, wake)), memory: gate,
		}, infoOf(run), limitOf(run)).then((slot: { release(): void }) => {
			run.start = t;
			held.set(pid, slot);
			if (run.line.out) {
				const span: Span = { start: t, end: null };
				spans.push(span);
				spanOf.set(pid, span);
			}
		}, (error: unknown) => { errors.push(`${run.i}: ${String(error)}`); live.delete(pid); });
	};
	const finish = (pid: number) => {
		const run = live.get(pid)!, slot = held.get(pid)!;
		run.end = t;
		const { files: _files, ...rest } = run.line;
		const line: Line = { ...(knowsMachines ? rest : run.line), waitMs: run.start! - run.req, at: iso(t), ...(knowsMachines && run.line.out ? { by: "machine" } : {}) };
		history.push(line);
		appendFileSync(historyFile, `${JSON.stringify(line)}\n`);
		writeEnd(run, t);
		slot.release();
		held.delete(pid);
		live.delete(pid);
		const span = spanOf.get(pid);
		if (span) span.end = t;
	};

	// The published number of slots.
	const totals: [number, number][] = [];
	let state: any = null, idleMs = 0, totalMs = 0, cpuAt = t, sampledAt = -Infinity;
	const publish = () => {
		if (t - sampledAt < cap.SAMPLE_MS) return;
		sampledAt = t;
		const busy = Math.min(1, active().reduce((sum, run) => sum + Math.min(CORES, run.line.cpu ?? 0), 0) / CORES);
		totalMs += (t - cpuAt) * CORES;
		idleMs += (t - cpuAt) * CORES * (1 - busy);
		cpuAt = t;
		const sample = { logicalCores: CORES, cpu: { idleMs, totalMs }, memBytes: MAC_GIB * GIB, pressureLevel: 1, availableBytes: available() * GIB, swapUsedBytes: 0, diskFreeBytes: DISK_GIB * GIB };
		const from = state ?? cap.initialState(sample);
		const next = cap.step(from, sample, publisher.demand(snapshot(), from.total, slots.slotOwner(join(dir, slots.EXCLUSIVE_WAIT))));
		if (totalName !== "step") next.state.total = Number(totalName);
		state = next.state;
		cap.writeCapacity(dir, cap.capacityFile(next, sample, t, process.pid));
		if (totals.at(-1)?.[1] !== state.total) totals.push([t, state.total]);
	};

	for (const run of real) {
		if (run.end! < FROM && FROM - run.end! < 24 * HOUR && played.some((other) => other.req < run.req && !other.carried)) writeEnd(run, run.end!);
	}
	const arrivals = [...played].sort((a, b) => Number(b.carried) - Number(a.carried) || a.req - b.req);
	const began = performance.now();
	let drainMs = 0, polls = 0;
	for (const last = opt.cut ? TO : TO + 48 * HOUR; t < last && (opt.cut || arrivals.length > 0 || live.size > 0); t += TICK) {
		const ended = [...held.keys()].filter((pid) => {
			const run = live.get(pid)!;
			return t >= run.start! + (run.carried ? played.find((other) => other.i === run.i)!.end! - FROM : run.line.ms);
		});
		for (const pid of ended) finish(pid);
		if (ended.length > 0) dropEnds();
		publish();
		if (sleepers.size > 0) {
			// Within one tick the waiters look in the order of their ranks: the real ones part by a second per rank, which a tick cannot show.
			const order: number[] = sleepers.size === 1 ? [] : queue.heavyQueue(dir, snapshot(), t).waiting.map((entry: { wait: { pid: number } }) => entry.wait.pid);
			for (const pid of [...order, ...[...sleepers.keys()].filter((other) => !order.includes(other))]) {
				const wake = sleepers.get(pid);
				if (!wake) continue;
				sleepers.delete(pid);
				wake();
				await flush();
				polls++;
			}
			if (existsSync(join(dir, slots.EXCLUSIVE_WAIT))) drainMs += TICK;
		}
		while (arrivals.length > 0 && arrivals[0]!.req <= t) {
			ask(arrivals.shift()!);
			await flush();
		}
	}
	rmSync(dir, { recursive: true, force: true });
	const totalAt = (at: number) => totals.findLast(([since]) => since <= at)?.[1] ?? 2;
	const { solo, ...result } = figures(runs, history, base, { slots: totalAt }, t, judge);
	const lasted = totals.map(([since, total], n) => [total, (totals[n + 1]?.[0] ?? t) - since] as const);
	return {
		variant: `${memoryName}/${totalName}`, memoryGiB: round(base), total: totalName, tickMs: TICK, knowsMachines, wallSeconds: round((performance.now() - began) / SEC, 1), polls, errors, ...result,
		newStartsKeptBackHours: round(drainMs / HOUR),
		hoursByTotal: Object.fromEntries([...new Set(lasted.map(([total]) => total))].sort().map((total) => [total, round(lasted.filter(([value]) => value === total).reduce((ms, [, time]) => ms + time, 0) / HOUR)])),
		window: windowOf(runs, solo), runs: runs.map(brief),
	};
}

const brief = (run: Run) => ({
	i: run.i, kind: run.line.kind, key: run.line.key.slice(0, 6), asked: kst(run.req), start: kst(run.start), end: kst(run.end), waitMin: run.start === null ? null : round((run.start - run.req) / MIN),
	realStart: kst(real[run.i]!.start), realWaitMin: round(real[run.i]!.line.waitMs / MIN), memGiB: round(gib(run.line)), container: run.line.out === true, carried: run.carried,
});

/** Every start from 07:30 to 09:00 on 2026-12-31, and when a single command ran there while others waited. */
function windowOf(runs: readonly Run[], solo: readonly { from: number; to: number; i: number; kind: string }[]) {
	const from = Date.parse("2026-12-31T07:30:00+09:00"), to = Date.parse("2026-12-31T09:00:00+09:00");
	const count = (at: number) => ({ beside: runs.filter((run) => run.start !== null && run.start <= at && (run.end ?? Infinity) > at).length - 1, waiting: runs.filter((run) => run.req <= at && (run.start ?? Infinity) > at).length });
	return {
		starts: runs.filter((run) => run.start !== null && run.start >= from && run.start < to).sort((a, b) => a.start! - b.start!).map((run) => ({ ...brief(run), ...count(run.start!) })),
		aloneWhileOthersWait: solo.filter((span) => span.to >= from && span.from < to && span.to - span.from >= 2 * MIN).map((span) => ({ from: kst(span.from), to: kst(span.to), i: span.i, kind: span.kind })),
	};
}

async function reality() {
	const [cap, use] = await Promise.all([load("heavy-capacity.ts"), load("heavy-use.ts")]);
	const until = opt.cut ? TO : Math.max(...played.map((run) => run.end!));
	const runs = played.map((run) => opt.cut ? { ...run, start: run.start! < TO ? run.start : null, end: run.end! < TO ? run.end : null } : run);
	const { solo, ...result } = figures(runs, lines, BASE, { "if 2 slots": () => 2, "if 4 slots": () => 4 }, until, { commandUse: use.commandUse, kindCap: cap.kindCap });
	return { variant: "real history", memoryGiB: round(BASE), ...result, window: windowOf(runs, solo) };
}

type Result = Awaited<ReturnType<typeof simulate>> | Awaited<ReturnType<typeof reality>>;

function print(results: readonly Result[]): void {
	const row = (name: string, value: (result: Result) => unknown) => console.log([name.padEnd(44), ...results.map((result) => String(value(result) ?? "-").padStart(14))].join(" "));
	row("", (r) => r.variant);
	row("memory for commands, GiB", (r) => r.memoryGiB);
	row("total wait, hours", (r) => r.waits.totalHours);
	row("median / longest wait, min", (r) => `${r.waits.medianMin} / ${r.waits.longestMin}`);
	row("waited over 60 min", (r) => `${r.waits.over60Min} of ${r.waits.runs}`);
	for (const kind of Object.keys(results[0]!.waitsByKind)) row(`  ${kind}: hours (median min)`, (r) => { const k = r.waitsByKind[kind]; return k && `${k.totalHours} (${k.medianMin})`; });
	row("free slot while others wait, share", (r) => Object.values(r.freeWhileWaiting).map(({ share }) => share).join(" | "));
	row("  and a place for the kind of a waiter", (r) => Object.values(r.freeWhileWaiting).map(({ usable }) => usable).join(" | "));
	row("one run while others wait, hours", (r) => r.hours.oneRunWhileOthersWait);
	row("new starts kept back, hours", (r) => "newStartsKeptBackHours" in r ? r.newStartsKeptBackHours : "-");
	row("lowest available, GiB", (r) => r.lowestAvailableGiB.gib);
	row("largest used + reserved, GiB", (r) => r.usedPlusReservedGiB.largest.sum);
	row("least room left of what the Mac had, GiB", (r) => r.usedPlusReservedGiB.leastRoom.left);
	row("passed what the Mac had, min", (r) => r.usedPlusReservedGiB.passedMin);
	row("first run < 3 min after another / beside it", (r) => `${r.firstRuns.within3MinOfAnother} / ${r.firstRuns.within3MinBesideARunningOne}`);
	row("not started / errors", (r) => `${r.unstarted} / ${"errors" in r ? r.errors.length : "-"}`);
	for (const result of results) {
		if (result.window.starts.length === 0) continue;
		console.log(`\n${result.variant}: starts 07:30 to 09:00 KST, 2026-12-31`);
		for (const s of result.window.starts) console.log([s.start.slice(6), `asked ${s.asked.slice(6)}`, `real ${s.realStart.slice(6)}`, `end ${s.end.slice(-8)}`, String(s.i).padStart(5), s.kind.padEnd(9), s.key,
			`${s.memGiB.toFixed(2)} GiB`, s.container ? "container" : "         ", `beside ${s.beside}`, `waiting ${s.waiting}`].join("  "));
		for (const span of result.window.aloneWhileOthersWait) console.log(`  alone while others wait: ${span.from.slice(6)} to ${span.to.slice(6)}  ${span.kind} ${span.i}`);
	}
}

if (opt.child) {
	writeFileSync(opt.out!, JSON.stringify(await simulate(opt.memory!, opt.totals!)));
	process.exit(0);
}
const variants = opt.totals!.split(",").flatMap((total) => opt.memory!.split(",").map((memory) => ({ memory, total })));
const out = opt.out ?? join(HERE, `${opt.label}.json`);
const simulated: Result[] = [];
// One after another: a replay is bulk work and holds one heavy slot. Each has a process of its own, so no state passes on.
for (const { memory, total } of variants) {
	const part = `${out}.${memory}-${total}.part`;
	const child = Bun.spawn([process.execPath, import.meta.path, "--child", "--tree", tree, "--label", opt.label!, "--history", opt.history!, "--from", opt.from!, ...(opt.to ? ["--to", opt.to] : []),
		...(opt.cut ? ["--cut"] : []), ...(opt.disk ? ["--disk"] : []), "--tick", String(TICK), "--memory", memory, "--totals", total, "--out", part], { stdout: "inherit", stderr: "inherit" });
	if (await child.exited !== 0) throw new Error(`variant ${memory}/${total} ended with ${child.exitCode}`);
	const result = JSON.parse(readFileSync(part, "utf8")) as Awaited<ReturnType<typeof simulate>>;
	simulated.push(result);
	rmSync(part);
	console.error(`done ${memory}/${total} after ${result.wallSeconds} s`);
}
const results = [await reality(), ...simulated];
writeFileSync(out, JSON.stringify({ label: opt.label, from: kst(FROM), to: kst(TO), cut: opt.cut, points: POINTS.map((p) => ({ ...p, modelAvailable: round(BASE - p.used - (p.machine - VM.rest)) })), machine: VM, results }, null, 1));
print(results);
