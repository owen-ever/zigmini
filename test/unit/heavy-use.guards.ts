import { expect } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { totalmem } from "node:os";
import { join } from "node:path";
import type { DurationLine } from "../../src/heavy-schedule.ts";
import type { GitRunner } from "../../src/heavy-turn.ts";
import type { FirstRunPolicy, Hold, Running } from "../../src/heavy-use.ts";
import { type HostMemory, parseSwapUsedBytes } from "../../src/runtime/resource-sample.ts";
import type { ProcessReader, ProcessUse } from "../../src/runtime/tree-use.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 741: what a measured run says about the next one, which runs are the same command, and how a tree is read.
// Histories, clocks, git answers and process tables are given; only the last guard asks the kernel of this Mac.

export interface Modules {
	readonly use: typeof import("../../src/heavy-use.ts");
	readonly command: typeof import("../../src/heavy-command.ts");
	readonly tree: typeof import("../../src/runtime/tree-use.ts");
}

const USE = "src/heavy-use.ts", COMMAND = "src/heavy-command.ts", TREE = "src/runtime/tree-use.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...([["export const LIGHT_BYTES", 2], ["export const USE_TRUST_MS", 3], ["export const FIRST_RUN:", 1], ["const KIND_PART", 1], ["export const OUTSIDE_BYTES", 1],
		["export const MEMORY_SHARE", 1], ["export const MEMORY_STATUS", 1], ["export const FIRST_RUN_GROWTH", 1], ["export const HOLD_MS", 2], ["export const HOLD_LIMIT_MS", 1]] as const).map(([anchor, lines]) => ({ file: USE, anchor, lines })),
	...["export class MemoryWatch", "export function useLoad(", "function telling(", "function firstNeed(", "function mayJoin(", "function isGrowing(", "export function commandUse(", "function expectedPeak(", "export function machineOf(", "function takingOf(", "function stillTaken(",
		"export function holdOf(", "export function drains("].map((anchor) => ({ file: USE, anchor })),
	{ file: COMMAND, anchor: "const LIMIT_WRAPPER", lines: 2 },
	...["function contentHash(", "export function scriptText(", "export function keyText(", "function escaped(", "export async function useKey("].map((anchor) => ({ file: COMMAND, anchor })),
	{ file: TREE, anchor: "export const USE_SAMPLE_MS", lines: 2 },
	...["const MACHINE_PROCESS", "const GUEST_MEMORY_TAG"].map((anchor) => ({ file: TREE, anchor, lines: 1 })),
	...["export function machineList(", "export function processReader(", "function walk(", "export function childBytes(", "export class UseMeter"].map((anchor) => ({ file: TREE, anchor })),
];
/** The kernel calls: their struct offsets are left alone, since a shifted one may read outside a buffer and end the process. */
export const KERNEL_REGIONS: readonly MutationRegion[] = ["function openDarwin(", "export function openMachineKernel("].map((anchor) => ({ file: TREE, anchor }));

const GIB = 1024 ** 3, MIB = 1024 ** 2, MIN = 60_000, DAY = 86_400_000;
const NOW = Date.parse("2026-12-24T00:00:00.000Z");
const line = (change: Partial<DurationLine> = {}): DurationLine =>
	({ v: 1, kind: "test", key: "k", ms: MIN, waitMs: 0, exit: 0, at: new Date(NOW - MIN).toISOString(), cmd: "c", mem: 400 * MIB, cpu: 1.2, ...change });
const running = (change: Partial<Running> = {}): Running => ({ first: false, need: GIB, bytes: GIB, peak: 0, grownAt: null, claimedAt: NOW - 60 * MIN, ...change });
/** One measured run of each of `count` commands of a kind: 100 MiB, 200 MiB and so on. */
const commands = (count: number, change: Partial<DurationLine> = {}) => Array.from({ length: count }, (_, i) => line({ cmd: `${change.kind ?? "test"}${i}`, mem: (i + 1) * 100 * MIB, ...change }));

/** The answer for a command with a measured run that needs `need` bytes. */
const held = (u: Modules["use"], need: number, beside: readonly Running[], available: number, policy?: FirstRunPolicy): Hold | null =>
	u.holdOf({ first: false, need }, beside, available, NOW, policy);

/** A process table: pid to its parent, group, memory and CPU; `peak` is the most memory the process ever had. */
interface Row { readonly ppid: number; readonly pgid: number; readonly bytes: number; readonly peak?: number; readonly cpuMs?: number; readonly start?: number; readonly name?: string }
function table(rows: () => Readonly<Record<number, Row>>): ProcessReader {
	const pids = (match: (row: Row) => boolean) => Object.entries(rows()).filter(([, row]) => match(row)).map(([pid]) => Number(pid));
	return {
		children: (pid) => pids((row) => row.ppid === pid), group: (pgid) => pids((row) => row.pgid === pgid),
		use: (pid): ProcessUse | null => {
			const row = rows()[pid];
			return row ? { start: BigInt(row.start ?? pid), bytes: row.bytes, peakBytes: row.peak ?? row.bytes, cpuMs: row.cpuMs ?? 0 } : null;
		},
		name: (pid) => rows()[pid]?.name ?? "sh", availableBytes: () => 0,
	};
}

/** A Mac with `gib` GiB: enough free memory and no pressure, unless `change` says otherwise. */
const mac = (gib: number, change: Partial<HostMemory> = {}): HostMemory =>
	({ memBytes: gib * GIB, pressureLevel: 1, availableBytes: 8 * GIB, swapUsedBytes: 0, ...change });
const PRESSED: Partial<HostMemory> = { pressureLevel: 2, availableBytes: 3 * GIB };

const REPO = "/vol1/a/repo/.git\n";
/** A git of one repository with two worktrees; `prefix` is the folder of the command inside it. */
const git = (prefix = "", common = REPO): GitRunner => async (_cwd, args) => ({
	code: 0, stdout: args.includes("rev-parse") ? `${common}${prefix}\n` : "worktree /vol1/a/repo\nHEAD 1\n\nworktree /vol1/a/repo-wt/one\nHEAD 2\n\nworktree /vol1/a/repo-wt/one-more\nHEAD 3\n",
});

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "991: a run is stopped only above three quarters of the computer and only while the computer is short of memory", run: ({ use: u }) => {
		const check = (bytes: number, host: HostMemory, given?: number) => new u.MemoryWatch(() => host, given).check(bytes, NOW);
		const over = { bytes: 18 * GIB + 1, limitBytes: 18 * GIB, totalBytes: 24 * GIB };
		expect([check(18 * GIB + 1, mac(24, PRESSED)), check(18 * GIB, mac(24, PRESSED)), check(23 * GIB, mac(24))]).toEqual([{ ...over, reason: "memory_pressure" }, null, null]);
		expect([check(18 * GIB + 1, mac(24, { availableBytes: GIB })), check(18 * GIB + 1, mac(24, { pressureLevel: 4 }))])
			.toEqual([{ ...over, reason: "memory_low" }, { ...over, reason: "memory_critical" }]);
		// The limit of one run, and none at all.
		expect([check(2, mac(24, PRESSED), 1)?.limitBytes, check(20 * GIB, mac(24, PRESSED), 20 * GIB), check(60 * GIB, mac(24, PRESSED), Infinity)]).toEqual([1, null, null]);
		expect(u.MEMORY_STATUS).toBe(122);
	} },
	{ name: "991: a large normal run goes on for hours on a Mac of 16 or 24 GiB that is short of memory all the time; the one of 2026-12-31 is stopped at its first reading above 18 GiB", run: ({ use: u }) => {
		// test:parked uses about 9 GiB, and 9.8 GiB is the most of all 860 other measured runs.
		for (const gib of [16, 24]) {
			const watch = new u.MemoryWatch(() => mac(gib, { pressureLevel: 4, availableBytes: 100 * MIB }));
			for (let at = 0; at < 2 * 60 * MIN; at += 200) if (watch.check(Math.min(at / MIN, 9.8) * GIB, NOW + at) !== null) throw new Error(`stopped at ${at} ms on ${gib} GiB`);
		}
		const watch = new u.MemoryWatch(() => mac(24, PRESSED));
		let used = 0, stopped: unknown = null;
		for (let at = NOW; stopped === null && used < 28.3 * GIB; at += 200) stopped = watch.check(used += 0.08 * GIB, at);
		expect([stopped !== null, used > 18 * GIB, used <= 18.08 * GIB]).toEqual([true, true, true]);
	} },
	{ name: "991: swap that grew by more than 1 GiB within a minute counts as short memory, slower growth does not, and the computer is read every 15 seconds below the limit", run: ({ use: u }) => {
		let swap = 0, reads = 0;
		const started = (given?: number) => new u.MemoryWatch(() => { reads++; return mac(24, { swapUsedBytes: swap * GIB }); }, given);
		const course = (perQuarterMinute: number) => {
			const watch = started();
			swap = 0;
			for (let i = 0; i < 12; i++) {
				if (watch.check(GIB, NOW + i * 15_000) !== null) throw new Error("stopped below its limit");
				swap += perQuarterMinute;
			}
			return watch.check(19 * GIB, NOW + 12 * 15_000)?.reason ?? null;
		};
		expect([course(0.25), course(0.26), course(0)]).toEqual([null, "swap_growth", null]);
		// Swap that was already there when the run started is not its growth.
		swap = 5;
		expect(started().check(19 * GIB, NOW)).toBeNull();
		// The limit itself is still allowed.
		for (const limit of [undefined, GIB]) {
			reads = 0;
			const watch = started(limit);
			for (let at = 0; at < 60_000; at += 200) watch.check(GIB, NOW + at);
			expect(reads).toBe(4);
		}
	} },
	{ name: "991: a run stopped for its memory counts until its command succeeds again, and never for another command", run: ({ use: u }) => {
		const stopped = line({ exit: 122, mem: 18 * GIB }), failed = line({ exit: 1, mem: 18 * GIB }), good = line({ mem: GIB });
		// Records read from the file are never the same object twice.
		const need = (...history: DurationLine[]) => u.commandUse(history.map((record) => ({ ...record })), "c", NOW).need / GIB;
		expect([need(good, good), need(good, stopped), need(good, stopped, good), need(stopped, good, stopped)]).toEqual([1.25, 22.5, 1.25, 22.5]);
		// Any other failed run keeps counting, as before.
		expect(need(failed, good)).toBe(22.5);
		const first = u.commandUse([stopped], "c", NOW);
		expect([first.first, first.verdict, first.need]).toEqual([true, "heavy", 22.5 * GIB]);
		// 20 commands of 100 MiB to 2 GiB need 2.2 GiB for the next first run, however many runaways there are beside them.
		const kind = (exit: number) => u.commandUse([...commands(20), ...[1, 2, 3].map((i) => line({ cmd: `runaway${i}`, exit, mem: 18 * GIB }))], "new", NOW, u.FIRST_RUN, "test").need;
		expect([kind(122), kind(1) > 20 * GIB]).toEqual([1_800 * MIB * 1.25, true]);
	} },
	{ name: "991: a meter tells what the tree uses now beside the most it has used", run: ({ tree: t }) => {
		let bytes = 5;
		const meter = new t.UseMeter(table(() => ({ 10: { ppid: 1, pgid: 10, bytes }, 11: { ppid: 10, pgid: 11, bytes: 2 } })), 10, NOW);
		const seen = [meter.inUse, meter.sample(NOW), meter.inUse];
		bytes = 1;
		expect([...seen, meter.sample(NOW + 200), meter.inUse]).toEqual([0, 7, 7, 7, 3]);
	} },
	{ name: "910: only agreement across counted outside runs identifies the machine share", run: ({ use: u }) => {
		const external = line({ mem: 800 * MIB, out: true, by: "a" });
		const share = (...other: DurationLine[]) => u.commandUse([external, ...other], "c", NOW).machine;
		expect(share(line(), external, line({ out: true, by: "b", cmd: "other" }))).toEqual({ by: "a", bytes: 4 * GIB - 1000 * MIB });
		for (const by of ["b", undefined]) expect(share(line({ out: true, by, exit: 1 }))).toEqual({ by: null, bytes: 4 * GIB - 1000 * MIB });
		expect(share(line({ mem: 5 * GIB }))).toBeNull();
	} },
	{ name: "910: the room of one machine counts once, growth since the earliest claim only once, and own peaks stay", run: ({ use: u }) => {
		const run = (from: number, age: number) => running({ need: 4 * GIB, bytes: 0, claimedAt: NOW - age * MIN, machine: { by: "a", from: from * GIB, bytes: 4 * GIB } });
		const first = run(1, 5), second = run(2, 1);
		const fits = (runs: Running[], size: number, limit: number, growth: number) => {
			const check = (free: number) => u.holdOf({ first: true, need: 4 * GIB }, runs, free, NOW, u.FIRST_RUN, [{ by: "a", bytes: size * GIB, limit: limit * GIB }]);
			const edge = (6 + growth) * GIB;
			expect([check(edge), check(edge - 1)]).toEqual([null, { why: "memory", bytes: 4 * GIB }]);
		};
		fits([first], 1, 12, 4);
		fits([first], 3, 12, 2);
		fits([first], 0.5, 12, 4);
		fits([second, first], 3, 12, 6);
		fits([first, second], 3, 4, 1);
		fits([{ ...first, peak: GIB }], 4.05, 4, 1);
		// Two machines of one program: nothing tells which one does the work, so the share counts in full.
		const twins = [{ by: "a", bytes: 4 * GIB, limit: 4 * GIB }, { by: "a", bytes: 4 * GIB, limit: 4 * GIB }];
		expect([u.holdOf({ first: true, need: 4 * GIB }, [first], 9 * GIB, NOW, u.FIRST_RUN, twins)?.why, u.holdOf({ first: true, need: 4 * GIB }, [first], 9 * GIB, NOW, u.FIRST_RUN, twins.slice(1))]).toEqual(["memory", null]);
	} },
	{ name: "910: owner names are learned at CPU windows and end only for container runs", run: ({ tree: t }) => {
		const owner = (name: string, last: string) => {
			let by = "early";
			const reader = table(() => ({ 10: { name, ppid: 1, pgid: 10, bytes: 1 } }));
			const meter = new t.UseMeter({ ...reader, machines: () => [{ by, bytes: 1, limit: 2 }] }, 10, NOW);
			meter.sample(NOW + 200);
			by = "one";
			meter.sample(NOW + 1000);
			by = last;
			return meter.end(NOW + 1100, { maxRss: 1, cpuMs: 0 }).by;
		};
		expect([owner("docker", "one"), owner("docker", "two"), owner("bun", "one")]).toEqual(["one", null, null]);
	} },
	{ name: "910: a container command that asks counts what its machine can still grow by, together with the ones that run", run: ({ use: u }) => {
		const known = u.commandUse([line({ mem: 800 * MIB, out: true, by: "a" })], "c", NOW), own = 1_000 * MIB;
		// The least available memory with which it starts beside a test that has all it needs; one byte less holds it back.
		const least = (size: number, limit: number, by = "a", runs: Running[] = []) => {
			const starts = (free: number) => u.holdOf(known, [running(), ...runs], free, NOW, u.FIRST_RUN, [{ by, bytes: size * GIB, limit: limit * GIB }]) === null;
			let [low, high] = [0, 32 * GIB];
			while (high - low > 1) { const middle = Math.floor((low + high) / 2); if (starts(middle)) high = middle; else low = middle; }
			return high - 2 * GIB;
		};
		expect([least(4.05, 4), least(3, 4), least(1, 12), least(4.05, 4, "b")]).toEqual([own, own + GIB, 4 * GIB, 4 * GIB]);
		const beside = running({ need: 4 * GIB, bytes: GIB, peak: GIB, machine: { by: "a", bytes: 3 * GIB, from: GIB } });
		expect([least(3, 4, "a", [beside]), least(3, 12, "a", [beside])]).toEqual([own + GIB, own + 3 * GIB + (4 * GIB - own) - 2 * GIB]);
	} },
	{ name: "910: a machine is known by the program that owns it, with the memory mapped for its guest as its limit", run: ({ tree: t }) => {
		const NAME = "com.apple.Virtualization.Virtua";
		const rows: Record<number, Row> = {
			50: { ppid: 1, pgid: 50, bytes: 400, name: NAME }, 51: { ppid: 1, pgid: 51, bytes: 7, name: NAME }, 52: { ppid: 1, pgid: 52, bytes: 9, name: "com.apple.Other" },
			53: { ppid: 60, pgid: 53, bytes: 9, name: NAME }, 60: { ppid: 1, pgid: 60, bytes: 1, name: "backend" }, 61: { ppid: 1, pgid: 61, bytes: 1, name: "" },
		};
		let mapped = [{ start: 10n, bytes: 100n, tag: 240 }, { start: 110n, bytes: 5_000n, tag: 0 }, { start: 9_000n, bytes: 300n, tag: 240 }];
		let walks = 0;
		const reader = table(() => rows);
		const list = t.machineList(reader, {
			responsible: (pid) => pid === 50 ? 60 : 61,
			region: (pid, from) => { if (from === 0n) walks++; return pid === 50 ? mapped.find((region) => region.start >= from) ?? null : null; },
		});
		const only = (limit: number) => [{ by: "backend", bytes: 400, limit }];
		expect([list(), walks]).toEqual([only(400), 1]);
		// A machine that has just started: the limit is kept only after two walks that agree.
		mapped = [...mapped, { start: 20_000n, bytes: 600n, tag: 240 }];
		expect([list(), list(), walks]).toEqual([only(1_000), only(1_000), 3]);
		mapped = [];
		expect([list(), walks]).toEqual([only(1_000), 3]);
		rows[50] = { ...rows[50]!, start: 7 };
		expect([list(), list(), list(), walks]).toEqual([only(Infinity), only(Infinity), only(Infinity), 6]);
		const gone = t.machineList({ ...reader, use: () => null }, { responsible: () => 60, region: () => null });
		expect(gone()).toEqual([]);
	} },
	{ name: "910: this macOS tells the owner and the regions of a process, and lists its machines", run: ({ tree: t }) => {
		if (process.platform !== "darwin") return;
		const kernel = t.openMachineKernel();
		if (kernel === null) throw new Error("this macOS does not tell who is responsible for a process");
		expect(kernel.responsible(process.pid)).toBeGreaterThan(0);
		const first = kernel.region(process.pid, 0n)!, next = kernel.region(process.pid, first.start + first.bytes)!;
		expect([first.bytes > 0n, next.start >= first.start + first.bytes, next.bytes > 0n, kernel.region(process.pid, 2n ** 63n)]).toEqual([true, true, true, null]);
		const tags: number[] = [];
		for (let region = kernel.region(process.pid, 0n); region !== null && tags.length < 500; region = kernel.region(process.pid, region.start + region.bytes)) tags.push(region.tag);
		expect([tags.every((tag) => tag < 256), tags.some((tag) => tag > 0)]).toEqual([true, true]);
		expect(t.openMachineKernel("/usr/lib/no-such-library.dylib")).toBeNull();
		for (const machine of t.processReader()!.machines!()) expect([machine.by !== "", machine.bytes > 0, machine.limit > 0]).toEqual([true, true, true]);
	} },
	{ name: "the limits keep their decided values", run: ({ use: u, tree: t }) => {
		expect([u.LIGHT_BYTES, u.LIGHT_CORES, u.USE_TRUST_MS, u.USE_RUNS, u.USE_MARGIN, u.OUTSIDE_BYTES, u.FIRST_RUN_GROWTH, u.HOLD_MS, u.DRAIN_MS, u.HOLD_LIMIT_MS])
			.toEqual([GIB, 2, 7 * DAY, 5, 1.25, 4 * GIB, 1.5, 10 * MIN, 15 * MIN, 60 * MIN]);
		expect(u.FIRST_RUN).toEqual({ aloneMs: 3 * MIN, settledMs: MIN, besideBytes: 4 * GIB, kindCommands: 20, admitMeasured: true });
		// The time standing still is read from the slot of the run, so it must be many readings long.
		expect(u.FIRST_RUN.settledMs / t.USE_SAMPLE_MS).toBeGreaterThanOrEqual(100);
		expect([t.USE_SAMPLE_MS, t.CPU_WINDOW_MS]).toEqual([200, 1_000]);
	} },
	{ name: "a run is light up to both limits, and never when its work ran in a virtual machine", run: ({ use: u }) => {
		expect([u.useLoad({ mem: GIB, cpu: 2 }), u.useLoad({ mem: GIB + 1, cpu: 0 }) > 1, u.useLoad({ mem: 0, cpu: 2.1 }) > 1, u.useLoad({}), u.useLoad({ mem: 1, cpu: 0, out: true })])
			.toEqual([1, true, true, 0, Infinity]);
	} },
	{ name: "a command without a measured run has no record and needs the share of a first run", run: ({ use: u }) => {
		const none = { verdict: "none", measured: null, first: true, need: 4 * GIB, machine: null } as const;
		const unmeasured = line();
		const { cmd: _cmd, mem: _mem, cpu: _cpu, ...old } = unmeasured;
		expect([u.commandUse([], "c", NOW), u.commandUse([line()], "other", NOW), u.commandUse([old], null, NOW)]).toEqual([none, none, none]);
		expect(u.commandUse([], "c", NOW, { ...u.FIRST_RUN, besideBytes: 7 }).need).toBe(7);
	} },
	{ name: "969: once twenty commands of its kind are measured here, a first run needs what nine of ten of them needed", run: ({ use: u }) => {
		const need = (history: readonly DurationLine[], kind = "test", policy = u.FIRST_RUN) => u.commandUse(history, "new", NOW, policy, kind).need;
		const ninth = 1_800 * MIB * 1.25;
		expect([need(commands(20)), need(commands(19)), need(commands(20), "build"), need(commands(20), "test", { ...u.FIRST_RUN, kindCommands: 21 })]).toEqual([ninth, 4 * GIB, 4 * GIB, 4 * GIB]);
		// A command counts once, with its largest run, however often it runs.
		expect(need([...commands(20), ...Array.from({ length: 50 }, () => line({ cmd: "test0", mem: 9 * GIB })), line({ cmd: "test0", mem: 1 })])).toBe(1_900 * MIB * 1.25);
		expect(need([...commands(19), ...commands(19)])).toBe(4 * GIB);
		// Commands too short for a reading have used nothing that anyone could measure.
		expect(need(commands(20, { mem: 0 }))).toBe(0);
		// What says nothing about the kind: old runs, runs that ended before their peak, runs nobody measured.
		const { cmd: _cmd, mem: _mem, cpu: _cpu, ...unmeasured } = line();
		for (const change of [{ at: new Date(NOW - 7 * DAY - 1).toISOString() }, { exit: 1, mem: MIB }]) expect(need([...commands(19), line({ cmd: "last", ...change })])).toBe(4 * GIB);
		expect(need([...commands(19), unmeasured])).toBe(4 * GIB);
		// What does: a run at the edge of the trusted days, and a failed one that was heavy already.
		for (const change of [{ at: new Date(NOW - 7 * DAY).toISOString() }, { exit: 1 }]) expect(need([...commands(19), line({ cmd: "last", mem: 2_000 * MIB, ...change })])).toBe(ninth);
	} },
	{ name: "969: commands of the kind that work in a virtual machine count as a slot's share, and app commands keep theirs whatever the records say", run: ({ use: u }) => {
		const need = (history: readonly DurationLine[], kind: string) => u.commandUse(history, "new", NOW, u.FIRST_RUN, kind).need;
		// A Mac writes whose machine it was, Windows does not.
		for (const by of [{ by: "a" }, {}]) {
			const machine = (count: number) => commands(count, { out: true, mem: MIB, ...by }).map((entry, i) => ({ ...entry, cmd: `out${i}` }));
			expect([need([...commands(18), ...machine(2)], "test"), need([...commands(17), ...machine(3)], "test")]).toEqual([1_800 * MIB * 1.25, 4 * GIB]);
		}
		expect(need([...commands(18), line({ cmd: "a", out: true, mem: 6 * GIB }), line({ cmd: "b", mem: 7 * GIB }), line({ cmd: "c", mem: 8 * GIB })], "test")).toBe(7.5 * GIB);
		expect(["android", "test"].map((kind) => need(commands(40, { kind }), kind))).toEqual([4 * GIB, 3_600 * MIB * 1.25]);
	} },
	{ name: "969: a command that only failed needs the larger of its own record and its kind's, and one that worked in a virtual machine keeps the whole share", run: ({ use: u }) => {
		const use = (change: Partial<DurationLine>) => u.commandUse([...commands(20), line({ exit: 1, ...change })], "c", NOW, u.FIRST_RUN, "test");
		expect(use({ mem: 2 * GIB })).toMatchObject({ first: true, need: 2.5 * GIB, machine: null });
		expect(use({ mem: MIB, cpu: 5 })).toMatchObject({ first: true, need: 1_800 * MIB * 1.25, machine: null });
		expect(use({ mem: MIB, out: true, by: "a" })).toMatchObject({ first: true, need: 4 * GIB, machine: null });
		// A command with a success of its own is not a first run: its kind says nothing about it.
		expect(use({ exit: 0, mem: MIB })).toMatchObject({ first: false, need: 1.25 * MIB });
	} },
	{ name: "969: a first run whose memory has stood still for a minute lets the next first run in, growth keeps it back again, for three minutes at most", run: ({ use: u }) => {
		const beside = (grownAt: number | null, claimedAt: number | null = NOW - 2 * MIN, policy = u.FIRST_RUN) =>
			u.holdOf({ first: true, need: 1 }, [running({ first: true, need: null, bytes: MIB, claimedAt, grownAt })], 100 * GIB, NOW, policy)?.why ?? null;
		expect([beside(NOW - MIN), beside(NOW - MIN + 1), beside(null), beside(NOW), beside(NOW - MIN, null)]).toEqual([null, "first_run", "first_run", "first_run", null]);
		expect([beside(NOW, NOW - 3 * MIN + 1), beside(NOW, NOW - 3 * MIN), beside(null, NOW - 3 * MIN)]).toEqual(["first_run", null, null]);
		expect(beside(NOW - 2 * MIN, NOW - 2 * MIN, { ...u.FIRST_RUN, settledMs: Infinity })).toBe("first_run");
		// A measured command waits for no first run.
		const two = [NOW - MIN, NOW - 1].map((grownAt) => running({ first: true, need: null, bytes: MIB, claimedAt: NOW - 2 * MIN, grownAt }));
		expect([u.holdOf({ first: true, need: 1 }, two, 100 * GIB, NOW), held(u, 1, two, 100 * GIB)]).toEqual([{ why: "first_run" }, null]);
	} },
	{ name: "969: only the second first run starts early; for one more the running ones must be 3, 6 and 9 minutes old, as if each had waited 3 minutes", run: ({ use: u }) => {
		const still = (minutes: number, change: Partial<Running> = {}) => running({ first: true, need: null, bytes: MIB, claimedAt: NOW - minutes * MIN, grownAt: NOW - minutes * MIN, ...change });
		const next = (...beside: Running[]) => u.holdOf({ first: true, need: 1 }, beside, 100 * GIB, NOW)?.why ?? null;
		expect([next(still(1)), next(still(0.9)), next(still(2), still(1)), next(still(5), still(4)), next(still(6), still(3)), next(still(3), still(6)), next(still(6), still(2.9)), next(still(5.9), still(3))])
			.toEqual([null, "first_run", "first_run", "first_run", null, null, "first_run", "first_run"]);
		expect([next(still(9), still(6), still(3)), next(still(8.9), still(6), still(3)), next(still(9), still(9), still(3)), next(still(60), still(5), still(5))]).toEqual([null, "first_run", null, "first_run"]);
		// Measured commands beside them count for nothing here, and one that is still claiming has just started.
		expect([next(still(1), running(), running()), next(still(9), still(1, { claimedAt: null }))]).toEqual([null, "first_run"]);
		expect([held(u, 1, [still(2), still(1)], 100 * GIB), held(u, 1, [still(2), still(1)], 100 * GIB, { ...u.FIRST_RUN, admitMeasured: false })]).toEqual([null, null]);
	} },
	{ name: "969: a running first run counts as a slot's share for all of its three minutes, also when its memory stands still", run: ({ use: u }) => {
		// The least available memory beside it for a command of 1 GiB, without the 2 GiB that stay free.
		const least = (change: Partial<Running>) => {
			const run = running({ first: true, need: null, bytes: 100 * MIB, peak: 200 * MIB, claimedAt: NOW - 2 * MIN, grownAt: NOW - MIN, ...change });
			const starts = (free: number) => held(u, GIB, [run], free) === null;
			let [low, high] = [0, 32 * GIB];
			while (high - low > 1) { const middle = Math.floor((low + high) / 2); if (starts(middle)) high = middle; else low = middle; }
			return (high - 3 * GIB) / MIB;
		};
		expect([least({}), least({ grownAt: null }), least({ claimedAt: null }), least({ claimedAt: NOW - 3 * MIN + 1 }), least({ claimedAt: NOW - 3 * MIN })]).toEqual([3_996, 3_996, 3_996, 3_996, 200]);
		// Half as much again as it has reached counts from the start when that is more.
		expect(least({ peak: 3_000 * MIB })).toBe(4_400);
	} },
	{ name: "one measured success makes a small command light, with its values and a margin on its memory", run: ({ use: u }) => {
		expect(u.commandUse([line({ mem: 1_001 })], "c", NOW)).toEqual({
			verdict: "light", first: false, need: 1_252, machine: null, measured: { mem: 1_001, cpu: 1.2, at: line().at, runs: 1, outside: false },
		});
		// A run exactly at both limits is light, and one that failed there shows nothing.
		const limit = { mem: GIB, cpu: 2 };
		expect([u.commandUse([line(limit)], "c", NOW).verdict, u.commandUse([line({ ...limit, exit: 1 })], "c", NOW).verdict]).toEqual(["light", "none"]);
	} },
	{ name: "the largest of the last five successes counts, and an older one no more", run: ({ use: u }) => {
		const at = (hours: number) => new Date(NOW - hours * 60 * MIN).toISOString();
		const runs = [line({ mem: 9 * GIB, at: at(9) }), line({ mem: 700, cpu: 0.5, at: at(5) }), line({ mem: 900, cpu: 0.4, at: at(4) }), line({ mem: 100, at: at(3) }),
			line({ mem: 100, cpu: 1.9, at: at(2) }), line({ mem: 100, at: at(1) })];
		expect(u.commandUse(runs, "c", NOW)).toMatchObject({ verdict: "light", need: 1_125, measured: { mem: 900, cpu: 1.9, at: at(1), runs: 5 } });
		expect(u.commandUse(runs.slice(0, 5), "c", NOW)).toMatchObject({ verdict: "heavy", measured: { mem: 9 * GIB, runs: 5 } });
	} },
	{ name: "a failed run is no evidence that a command is light, also when the machine for its containers was asleep", run: ({ use: u }) => {
		expect(u.commandUse([line({ exit: 1 }), line({ exit: 124 })], "c", NOW)).toMatchObject({ verdict: "none", first: true });
		const asleep = u.commandUse([line({ exit: 1, mem: MIB, out: true })], "c", NOW);
		expect([asleep.verdict, asleep.first]).toEqual(["heavy", true]);
	} },
	{ name: "a failed run that was heavy shows that the command is, and the command stays a first run until one succeeds", run: ({ use: u }) => {
		expect(u.commandUse([line({ exit: 124, mem: 8 * GIB, cpu: 6 })], "c", NOW)).toMatchObject({ verdict: "heavy", first: true, need: 10 * GIB });
		expect(u.commandUse([line({ exit: 124, mem: 2 * GIB })], "c", NOW).need).toBe(4 * GIB);
		expect(u.commandUse([line(), line({ exit: 1, mem: 2 * GIB })], "c", NOW)).toMatchObject({ verdict: "heavy", first: false, need: 2.5 * GIB, measured: { runs: 2 } });
	} },
	{ name: "a record is trusted for seven days", run: ({ use: u }) => {
		const aged = (ms: number) => u.commandUse([line({ at: new Date(NOW - ms).toISOString() })], "c", NOW).verdict;
		expect([aged(7 * DAY), aged(7 * DAY + 1)]).toEqual(["light", "none"]);
	} },
	{ name: "a command that works in a virtual machine is heavy and counts as one slot's share", run: ({ use: u }) => {
		expect(u.commandUse([line({ mem: MIB, out: true })], "c", NOW)).toMatchObject({ verdict: "heavy", first: false, need: 4 * GIB, measured: { outside: true } });
	} },
	{ name: "with nothing running every command may start, whatever its size", run: ({ use: u }) => {
		expect([held(u, Infinity, [], 0), held(u, 50 * GIB, [], 0), u.holdOf({ first: true, need: 4 * GIB }, [], 0, NOW)]).toEqual([null, null, null]);
	} },
	{ name: "no other first run starts in the first three minutes of a first run, or while its claim is going on", run: ({ use: u }) => {
		const beside = (claimedAt: number | null, first = true) => u.holdOf({ first: true, need: 1 }, [running(), running({ first, need: null, claimedAt })], 100 * GIB, NOW);
		expect([beside(NOW - 3 * MIN + 1), beside(null), beside(NOW - 3 * MIN), beside(NOW, false)]).toEqual([{ why: "first_run" }, { why: "first_run" }, null, null]);
	} },
	{ name: "a command starts when it fits into the free memory after 2 GiB, to the byte", run: ({ use: u }) => {
		const hold = (available: number) => held(u, 3 * GIB, [running()], available);
		expect([hold(5 * GIB), hold(5 * GIB - 1)]).toEqual([null, { why: "memory", bytes: 3 * GIB }]);
	} },
	{ name: "what the running commands may still take is not free: the need of a measured one, or more once it has reached more", run: ({ use: u }) => {
		const free = (run: Partial<Running>) => { // The largest need, in MiB, that still starts with 10 GiB available.
			let need = 0;
			while (held(u, (need + 256) * MIB, [running(run)], 10 * GIB) === null) need += 256;
			return need / 1_024;
		};
		expect([free({ need: 4 * GIB, bytes: GIB }), free({ need: GIB, bytes: GIB, peak: 3 * GIB }), free({ need: 4 * GIB, bytes: GIB, peak: 6 * GIB })]).toEqual([5, 6, 3]);
	} },
	{ name: "while a command uses more than it was counted with and more than 4 GiB, nothing starts, however much memory is free", run: ({ use: u }) => {
		const beside = (run: Partial<Running>) => held(u, 1, [running(), running(run)], 1_000 * GIB);
		const over = { why: "memory", bytes: 1 } as const;
		expect([beside({ need: GIB, bytes: 4 * GIB }), beside({ need: GIB, bytes: 4 * GIB + 1 }), beside({ need: GIB, bytes: GIB, peak: 9 * GIB })]).toEqual([null, over, null]);
		expect([beside({ need: 6 * GIB, bytes: 6 * GIB }), beside({ need: 6 * GIB, bytes: 6 * GIB + 1 })]).toEqual([null, over]);
		expect([beside({ first: true, need: null, bytes: 4 * GIB + 1 }), beside({ first: true, need: null, bytes: 4 * GIB }), beside({ need: null, bytes: 4 * GIB + 1 })]).toEqual([over, null, over]);
	} },
	{ name: "the switch for the first minutes lets measured commands in beside the share of the first run, and never another first run", run: ({ use: u }) => {
		const open: FirstRunPolicy = { ...u.FIRST_RUN, aloneMs: 5 * MIN };
		const young = (change: Partial<Running> = {}) => [running({ first: true, need: null, claimedAt: NOW - MIN, ...change })];
		expect([held(u, 2 * GIB, young(), 7 * GIB, open), held(u, 2 * GIB, young(), 7 * GIB - 1, open), held(u, 2 * GIB, young({ claimedAt: null }), 7 * GIB - 1, open)])
			.toEqual([null, { why: "memory", bytes: 2 * GIB }, { why: "memory", bytes: 2 * GIB }]);
		expect(held(u, GIB, young({ bytes: 3 * GIB }), 4.5 * GIB - 1, open)).toEqual({ why: "memory", bytes: GIB });
		expect(held(u, 2 * GIB, young({ claimedAt: NOW - 5 * MIN }), 4.5 * GIB, open)).toBeNull();
		expect([u.holdOf({ first: true, need: 1 }, young(), 100 * GIB, NOW, open), held(u, 1, young(), 100 * GIB, { ...open, admitMeasured: false })]).toEqual([{ why: "first_run" }, { why: "first_run" }]);
	} },
	{ name: "after its first minutes a first run counts as one and a half times what it has reached, now or before", run: ({ use: u }) => {
		const beside = (bytes: number, peak: number) => held(u, 4 * GIB, [running({ first: true, need: null, bytes, peak })], 7 * GIB);
		expect([beside(2 * GIB, 2 * GIB), beside(2 * GIB + 2, 0), beside(GIB, GIB + 4 * MIB), beside(GIB, 2 * GIB)])
			.toEqual([null, { why: "memory", bytes: 4 * GIB }, null, { why: "memory", bytes: 4 * GIB }]);
	} },
	{ name: "the other policy, alone to the end, needs its values only", run: ({ use: u }) => {
		const alone = { aloneMs: Infinity, settledMs: Infinity, besideBytes: Infinity, kindCommands: Infinity, admitMeasured: false };
		expect(held(u, 1, [running({ first: true, need: null, claimedAt: NOW - DAY })], 100 * GIB, alone)).toEqual({ why: "first_run" });
		expect(u.holdOf(u.commandUse([], "c", NOW, alone), [running()], 100 * GIB, NOW, alone)).toEqual({ why: "alone" });
		expect(u.holdOf(u.commandUse([], "c", NOW, alone), [], 0, NOW, alone)).toBeNull();
	} },
	{ name: "a held command lets others pass for 10 minutes, keeps them back for 15, and from 60 minutes on until it starts", run: ({ use: u }) => {
		const at = [0, 10 * MIN - 1, 10 * MIN, 25 * MIN - 1, 25 * MIN, 35 * MIN, 59 * MIN, 60 * MIN, 75 * MIN].map((ms) => u.drains(NOW, NOW + ms));
		expect(at).toEqual([false, false, true, true, false, true, false, true, true]);
	} },
	{ name: "one command in two worktrees, with another time limit or another temp folder, is the same command", run: async ({ command: c }) => {
		const key = (text: string, cwd = "/vol1/a/repo") => c.useKey(text, cwd, "/vol1/a", git());
		const plain = await key("bun test ~/repo/test/a.test.ts --timeout 5000 --out /tmp/x1/q");
		expect(plain).toMatch(/^[0-9a-f]{16}$/);
		expect(await Promise.all([
			key("bun test ~/repo-wt/one/test/a.test.ts --timeout 60000 --out /tmp/x2/r", "/vol1/a/repo-wt/one"),
			key("bun test ~/repo-wt/one-more/test/a.test.ts --timeout 1 --out /private/tmp/y"),
			key("perl -e alarm shift; exec @ARGV 900 bun test ~/repo/test/a.test.ts --timeout 7 --out /tmp/x"),
			key("timeout 30 bun test ~/repo/test/a.test.ts --timeout 7 --out /tmp/x"),
			key("/opt/bin/perl -e 'alarm shift; exec @ARGV' 5 gtimeout -k 9 1.5m bun test ~/repo/test/a.test.ts --timeout 7 --out /tmp/x"),
			key("timeout --foreground -s KILL 30s bun test ~/repo/test/a.test.ts --timeout 7 --out /tmp/x"),
		])).toEqual([plain, plain, plain, plain, plain, plain]);
	} },
	{ name: "994: a temp script counts by its content: the same in a new folder and under a new name, another one after one changed letter", run: ({ command: c }) => {
		const files: Record<string, string> = { "/tmp/one/sweep.sh": "big", "/private/tmp/two/x.Qw3rty": "big", "/tmp/three/sweep.sh": "small" };
		const text = (command: string) => c.scriptText(command, "/vol1/a", (path) => files[path] ?? null);
		const big = text("bash /tmp/one/sweep.sh 3");
		expect([big, text("bash /private/tmp/two/x.Qw3rty 3"), text("bash /tmp/three/sweep.sh 3"), text("zsh /tmp/one/sweep.sh 3")])
			.toEqual(["bash <script big> 3", "bash <script big> 3", "bash <script small> 3", "zsh <script big> 3"]);
		// A script that is gone is told by its name, as before.
		expect(text("bash /tmp/four/sweep.sh 3")).toBe("bash /tmp/four/sweep.sh 3");
	} },
	{ name: "994: the script that a command runs is read, whatever starts it, and a file that it is only given is not", run: ({ command: c }) => {
		const read = (command: string, home?: string) => {
			const paths: string[] = [];
			c.scriptText(command, home, (path) => { paths.push(path); return null; });
			return paths;
		};
		const run = "/tmp/a/s";
		for (const command of [`bash ${run}`, `${run} --fast`, `/bin/zsh ${run} 3 /tmp/out.log`, `sh -x ${run} /tmp/a/in.sh`, `bash -eo pipefail ${run}`, `python3 -I ${run} /tmp/data.json`, `python3.12 ${run}`,
			`bun ${run}`, `bun run ${run}`, `bun test --timeout 5000 ${run}`, `perl -e alarm shift; exec @ARGV 900 ${run}`, `perl -e alarm shift; exec @ARGV 900 bash ${run}`, `timeout 30 ${run}`,
			`gtimeout -k 9 1.5m bash ${run}`, `sh -c ${run} > /tmp/log`, `sh -c cd ~/x && bash ${run}; cat /tmp/log`, `bash -lc mkdir -p /tmp/q; ${run}`, `sh -c (${run})`, `nice -n 5 ${run}`, `/usr/bin/time -p env A=/tmp/q ${run}`,
			`sh -c bash '${run}' x`]) expect([command, read(command)]).toEqual([command, [run]]);
		for (const command of [`bun build.ts --out ${run}`, `bun test --reporter-outfile ${run} test/x.test.ts`, `sh -c bun run t > ${run}`, `sh -c bun run t >& ${run}`, `bash ~/x/run.sh ${run}`, `cat ${run}`,
			`sh -c bun run t | tee ${run}`, `python3 - ${run}`, `sh -c TMPDIR=${run} bun test`, `bun .omo/x.ts ${run}`, `bash -c echo ${run}`, `bash ~/tmp/a/s`]) expect([command, read(command)]).toEqual([command, []]);
		// Behind a long option the name decides.
		expect([read(`bun --smol ${run}.ts`), read(`node --import ${run}.mjs x.js`), read(`bun --history ${run}.jsonl x.ts`)]).toEqual([[`${run}.ts`], [`${run}.mjs`], []]);
		expect(read(`sh -c bash ${run} && bun ${run}.ts`)).toEqual([run, `${run}.ts`]);
		// Windows: the home folder is written as ~, and a file is asked for by its whole path.
		const home = "C:\\Users\\qa", temp = "\\AppData\\Local\\Temp\\a\\s.ps1";
		expect(read(`powershell -NoProfile -ExecutionPolicy Bypass -File ~${temp} ~\\AppData\\Local\\Temp\\in.txt`, home)).toEqual([`${home}${temp}`]);
		expect([read("cmd /c ~/AppData/Local/Temp/s.bat", home), read("bash.exe C:\\Windows\\Temp\\s.sh", home), read("bash D:\\q\\AppData\\Local\\Temp\\s.sh", home)])
			.toEqual([[`${home}/AppData/Local/Temp/s.bat`], ["C:\\Windows\\Temp\\s.sh"], ["D:\\q\\AppData\\Local\\Temp\\s.sh"]]);
	} },
	{ name: "994: only a readable file has a content; a folder, a missing file and a file nobody may read are told by their names", run: ({ command: c }) => {
		const dir = realpathSync(mkdtempSync("/tmp/zgw-heavy-script-"));
		try {
			const text = (name: string) => c.keyText(["bash", join(dir, name)], {});
			const write = (name: string, content: string) => { writeFileSync(join(dir, name), content); return text(name); };
			const first = write("a.sh", "echo 1\n");
			expect(first).toMatch(/^bash <script [0-9a-f]{16}>$/);
			expect([write("b", "echo 1\n") === first, write("a.sh", "echo 2\n") === first]).toEqual([true, false]);
			mkdirSync(join(dir, "folder"));
			write("locked.sh", "echo 1\n");
			chmodSync(join(dir, "locked.sh"), 0);
			for (const name of ["folder", "missing.sh", ...(process.getuid?.() === 0 || process.platform === "win32" ? [] : ["locked.sh"])]) expect(text(name)).toBe(`bash ${join(dir, name)}`);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "another file, another project, another folder of it and a look-alike path are other commands", run: async ({ command: c }) => {
		const key = (text: string, run = git(), cwd = "/vol1/a/repo") => c.useKey(text, cwd, "/vol1/a", run);
		const keys = await Promise.all([
			key("tsc --noEmit"), key("tsc --noEmit -p b"), key("tsc --noEmit", git("web/")), key("tsc --noEmit", git("", "/vol1/a/other/.git\n")),
			key("sh ~/repo/x"), key("sh ~/repository/x"), key("sh ~/repo.old/x"), key("sh ~/repo-wt/x"), key("run --timeout=5 --depth 5"), key("run --timeout=5 --depth 6"),
		]);
		expect(new Set(keys).size).toBe(keys.length);
	} },
	{ name: "outside git, and with a git that cannot start, the folder is the project", run: async ({ command: c }) => {
		const none: GitRunner = async () => ({ code: 128, stdout: REPO });
		const broken: GitRunner = async () => { throw new Error("no git"); };
		const key = (cwd: string, run: GitRunner) => c.useKey("make all", cwd, undefined, run);
		const here = await key("/work/a", none);
		expect([await key("/work/a", broken), await key("/work/b", none) === here]).toEqual([here, false]);
	} },
	{ name: "git is asked in the folder of the command and without a lock", run: async ({ command: c }) => {
		const asked: string[] = [];
		await c.useKey("x", "/w", "/vol1/a", async (cwd, args) => { asked.push(`${cwd} ${args.join(" ")}`); return { code: 0, stdout: "" }; });
		expect(asked.sort()).toEqual(["/w --no-optional-locks rev-parse --path-format=absolute --git-common-dir --show-prefix", "/w --no-optional-locks worktree list --porcelain"]);
	} },
	{ name: "the memory of a command is that of every descendant of its slot tool once, without the tool and strangers", run: ({ tree: t }) => {
		const reader = table(() => ({ 10: { ppid: 1, pgid: 10, bytes: 1 }, 11: { ppid: 10, pgid: 10, bytes: 20 }, 12: { ppid: 11, pgid: 12, bytes: 300 }, 13: { ppid: 1, pgid: 10, bytes: 4_000 } }));
		expect([t.childBytes(reader, 10), t.childBytes(reader, 11), t.childBytes(reader, 99)]).toEqual([320, 300, 0]);
		// A child that ends between the list and its reading adds nothing.
		const ending = { ...reader, children: (pid: number) => pid === 10 ? [...reader.children(pid), 777] : reader.children(pid) };
		expect([ending.use(777), t.childBytes(ending, 10)]).toEqual([null, 320]);
	} },
	{ name: "a meter adds up children, group members and children that lost their parent, and keeps the most", run: ({ tree: t }) => {
		let rows: Record<number, Row> = { 10: { ppid: 1, pgid: 10, bytes: 1 }, 11: { ppid: 10, pgid: 11, bytes: 20 }, 13: { ppid: 5, pgid: 10, bytes: 300 }, 14: { ppid: 5, pgid: 5, bytes: 4_000 } };
		const meter = new t.UseMeter(table(() => rows), 10, NOW);
		expect(meter.sample(NOW)).toBe(321);
		rows = { 10: { ppid: 1, pgid: 10, bytes: 1 }, 11: { ppid: 1, pgid: 11, bytes: 500 }, 15: { ppid: 11, pgid: 11, bytes: 7_000 } };
		expect(meter.sample(NOW + 200)).toBe(7_501);
		rows = { 10: { ppid: 1, pgid: 10, bytes: 1 } };
		expect(meter.sample(NOW + 400)).toBe(7_501);
		expect(meter.end(NOW + 600, { maxRss: 7_000, cpuMs: 0 }).mem).toBe(7_501);
	} },
	{ name: "a pid that a stranger took over is not counted, and a new child that got an old pid is", run: ({ tree: t }) => {
		let rows: Record<number, Row> = { 10: { ppid: 1, pgid: 10, bytes: 1 }, 11: { ppid: 10, pgid: 11, bytes: 2, start: 1 } };
		const meter = new t.UseMeter(table(() => rows), 10, NOW);
		meter.sample(NOW);
		rows = { 10: { ppid: 1, pgid: 10, bytes: 1 }, 11: { ppid: 7, pgid: 7, bytes: 9_000, start: 2 }, 16: { ppid: 11, pgid: 7, bytes: 8_000 } };
		expect(meter.sample(NOW + 200)).toBe(3);
		rows = { 10: { ppid: 1, pgid: 10, bytes: 1 }, 11: { ppid: 10, pgid: 10, bytes: 50, start: 2 } };
		expect(meter.sample(NOW + 400)).toBe(51);
	} },
	{ name: "a peak between two readings counts, and a run shorter than one reading is known from its end", run: ({ tree: t }) => {
		const spike = new t.UseMeter(table(() => ({ 10: { ppid: 1, pgid: 10, bytes: 5, peak: 900 } })), 10, NOW);
		expect(spike.sample(NOW)).toBe(900);
		const short = new t.UseMeter(table(() => ({})), 10, NOW);
		expect([short.sample(NOW), short.end(NOW + 90, { maxRss: 1234.4, cpuMs: 90 })]).toEqual([0, { mem: 1_234, cpu: 0.1, outside: false, by: null }]);
	} },
	{ name: "CPU is the busiest second, not the average and not a moment", run: ({ tree: t }) => {
		let cpuMs = 0;
		const meter = new t.UseMeter(table(() => ({ 10: { ppid: 1, pgid: 10, bytes: 1, cpuMs } })), 10, NOW);
		for (const [at, total] of [[200, 600], [999, 700], [1_000, 1_000], [2_000, 7_500], [3_000, 7_600], [3_500, 9_600]] as const) {
			cpuMs = total;
			meter.sample(NOW + at);
		}
		expect(meter.end(NOW + 3_600, { maxRss: 0, cpuMs: 9_700 }).cpu).toBe(6.5);
		const second = (total: number) => {
			const edge = new t.UseMeter(table(() => ({ 10: { ppid: 1, pgid: 10, bytes: 1, cpuMs: total } })), 10, NOW);
			edge.sample(NOW + 1_000);
			return edge.end(NOW + 1_000, { maxRss: 0, cpuMs: total }).cpu;
		};
		expect([second(950), second(949)]).toEqual([1, 0.9]);
		const last = new t.UseMeter(table(() => ({})), 10, NOW);
		expect([last.end(NOW + 500, { maxRss: 0, cpuMs: 2_000 }).cpu, new t.UseMeter(table(() => ({})), 10, NOW).end(NOW + 4_000, { maxRss: 0, cpuMs: 8_000 }).cpu]).toEqual([2, 2]);
	} },
	{ name: "a client of a virtual machine anywhere in the tree marks the run, and only such a client does", run: ({ tree: t }) => {
		const outside = (name: string) => {
			const meter = new t.UseMeter(table(() => ({ 10: { ppid: 1, pgid: 10, bytes: 1 }, 11: { ppid: 10, pgid: 10, bytes: 1, name }, 12: { ppid: 10, pgid: 10, bytes: 1 } })), 10, NOW);
			meter.sample(NOW);
			return meter.end(NOW + 200, { maxRss: 1, cpuMs: 0 }).outside;
		};
		expect(["docker", "com.docker.cli", "podman", "container", "bun", "docker-notes"].map(outside)).toEqual([true, true, true, true, false, false]);
	} },
	{ name: "a system without a kernel reader has none", run: ({ tree: t }) => {
		expect(t.processReader("linux")).toBeNull();
		// Each system opens only its own kernel; test/unit/windows-heavy.guards.ts shows the one of Windows.
		if (process.platform === "darwin") expect(t.processReader("darwin") === t.processReader("darwin")).toBe(true);
		if (process.platform !== "win32") expect(() => t.processReader("win32")).toThrow(/kernel32/);
	} },
	{ name: "the kernel of this Mac answers for a real child, for a pid that is gone and for the free memory", run: async ({ tree: t }) => {
		if (process.platform !== "darwin") return;
		const reader = t.processReader();
		if (reader === null) throw new Error("no kernel reader on macOS");
		const child = Bun.spawn(["/bin/sleep", "30"], { stdin: "ignore", stdout: "ignore", stderr: "ignore", detached: true });
		try {
			expect([reader.children(process.pid).includes(child.pid), reader.group(child.pid), reader.name(child.pid)]).toEqual([true, [child.pid], "sleep"]);
			const own = reader.use(process.pid)!;
			expect([own.bytes > MIB, own.peakBytes >= own.bytes, own.bytes < 8 * GIB, reader.use(child.pid)!.start !== own.start]).toEqual([true, true, true, true]);
			// The kernel value also holds the children this process has waited for, so the two are compared by what one spell of work adds.
			const cpuMs = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1_000; };
			const from = cpuMs();
			while (cpuMs() - from < 100);
			expect(Math.abs(reader.use(process.pid)!.cpuMs - own.cpuMs - (cpuMs() - from))).toBeLessThan(30);
			expect([reader.availableBytes() > 0, reader.availableBytes() < totalmem()]).toEqual([true, true]);
		} finally {
			child.kill("SIGKILL");
			await child.exited;
		}
		expect([reader.use(child.pid), reader.children(child.pid)]).toEqual([null, []]);
	} },
	{ name: "991: the kernel of this Mac tells the memory of the computer as the programs of the gateway do", run: ({ tree: t }) => {
		if (process.platform !== "darwin") return;
		const host = t.processReader()!.host!;
		const before = host();
		const said = parseSwapUsedBytes(Bun.spawnSync(["/usr/sbin/sysctl", "vm.swapusage"]).stdout.toString());
		const after = host();
		expect([before.memBytes, [1, 2, 4].includes(before.pressureLevel), before.availableBytes > 0 && before.availableBytes < totalmem()]).toEqual([totalmem(), true, true]);
		// The program rounds to a hundredth of a MiB, and swap may move between the readings.
		expect([said >= Math.min(before.swapUsedBytes, after.swapUsedBytes) - MIB, said <= Math.max(before.swapUsedBytes, after.swapUsedBytes) + MIB]).toEqual([true, true]);
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	use: await import(`${src}/heavy-use.ts`), command: await import(`${src}/heavy-command.ts`), tree: await import(`${src}/runtime/tree-use.ts`),
});
