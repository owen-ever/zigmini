import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StartOptions } from "../../src/runtime/windows-command.ts";
import type { OpenJob, WindowsJob, WindowsKernel } from "../../src/runtime/windows-kernel.ts";
import type { GitRunner } from "../../src/heavy-turn.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 700: heavy slots on Windows. The kernel, the job and the programs are given here, so a Mac proves every decision;
// test/unit/windows-heavy.test.ts asks the real kernel on a Windows PC.

export interface Modules {
	readonly tree: typeof import("../../src/runtime/tree-use.ts");
	readonly sample: typeof import("../../src/runtime/resource-sample.ts");
	readonly command: typeof import("../../src/runtime/windows-command.ts");
	readonly slots: typeof import("../../src/heavy-slots.ts");
	readonly key: typeof import("../../src/heavy-command.ts");
	readonly hs: typeof import("../../src/heavy-slot.ts");
	readonly publisher: typeof import("../../src/heavy-capacity-publisher.ts");
}

const TREE = "src/runtime/tree-use.ts", SAMPLE = "src/runtime/resource-sample.ts", COMMAND = "src/runtime/windows-command.ts", SLOTS = "src/heavy-slots.ts", ENGINE = "src/heavy-slot.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/runtime/windows-kernel.ts", anchor: "export function startedAt(" },
	{ file: "src/runtime/windows-kernel.ts", anchor: "export function availableMemory(" },
	{ file: TREE, anchor: "export const WINDOWS_LIST_MS", lines: 1 },
	...["export function windowsReader(", "export function processReader("].map((anchor) => ({ file: TREE, anchor })),
	// The rest of the meter is watched by heavy-use.guards.ts.
	...["this.window = { at: startedAt", "this.closeWindow(now, this.reader.startedCpuMs?.() ?? cpuMs", "this.closeWindow(now, this.reader.startedCpuMs?.() ?? last.cpuMs"].map((anchor) => ({ file: TREE, anchor, lines: 1 })),
	...["function windowsPressure(", "function windowsMemory(", "export async function sampleHost("].map((anchor) => ({ file: SAMPLE, anchor })),
	{ file: COMMAND, anchor: "export const END_LIMIT_MS", lines: 1 },
	{ file: COMMAND, anchor: "const NOT_A_PROGRAM", lines: 1 },
	...["export function startCommand(", "export async function endJob(", "export function holdCommand("].map((anchor) => ({ file: COMMAND, anchor })),
	{ file: SLOTS, anchor: "const CLOCK_SLACK_MS", lines: 1 },
	...["export function pidReused(", "export function isAlive(", "export function userHome(", "export function commandText(", "export function liveOwner("].map((anchor) => ({ file: SLOTS, anchor })),
	{ file: "src/heavy-command.ts", anchor: "export async function useKey(" },
	...["export function cleanEnv(", "export function commandTree("].map((anchor) => ({ file: ENGINE, anchor })),
	{ file: ENGINE, anchor: "const GROUP: CommandTree", lines: 1 },
];

const GIB = 1024 ** 3;
const NOW = Date.parse("2026-12-26T00:00:00.000Z");
/** A time as Windows counts it: steps of 100 ns since 1601. */
const steps = (ms: number) => BigInt(ms + 11_644_473_600_000) * 10_000n;

interface Row { readonly parent: number; readonly start?: number; readonly bytes?: number; readonly peak?: number; readonly cpuMs?: number; readonly name?: string }
function kernelOf(rows: () => Readonly<Record<number, Row>>, more: Partial<WindowsKernel> = {}): WindowsKernel {
	return {
		processes: () => Object.entries(rows()).map(([pid, row]) => ({ pid: Number(pid), parent: row.parent, name: row.name ?? "bun.exe" })),
		process: (pid) => {
			const row = rows()[pid];
			return row ? { start: BigInt(row.start ?? 1), bytes: row.bytes ?? 0, peakBytes: row.peak ?? row.bytes ?? 0, cpuMs: row.cpuMs ?? 0 } : null;
		},
		memory: () => ({ totalBytes: 16 * GIB, freeBytes: 8 * GIB, commitBytes: 9 * GIB }), pageFileBytes: () => 0, diskWrittenBytes: () => 55,
		job: () => { throw new Error("reached:job"); }, newJob: () => { throw new Error("reached:newJob"); }, joined: () => null, ...more,
	};
}
const jobOf = (members: () => readonly number[], cpuMs = () => 0): WindowsJob => ({ members, cpuMs, end: () => {}, release: () => {} });

/** A new job of a PC with `rows`, and what was done with it. `refused` does not get in, as a process that has ended. */
function openJob(refused: readonly number[] = [], onAdd: (pid: number) => void = () => {}) {
	const inside = new Set<number>(), calls: string[] = [];
	const job: OpenJob = {
		members: () => [...inside], cpuMs: () => 0, release: () => { calls.push("release"); }, close: () => { calls.push("close"); },
		end: (pid) => { calls.push(`end ${pid}`); inside.delete(pid); },
		add: (pid) => {
			calls.push(`add ${pid}`);
			if (!refused.includes(pid)) inside.add(pid);
			onAdd(pid);
			return inside.has(pid);
		},
	};
	return { job, inside, calls };
}

const OS = { availableParallelism: () => 12, cpus: () => [{ times: { user: 1, nice: 0, sys: 2, idle: 3, irq: 4 } }] };
const DISK = () => ({ bavail: 10, blocks: 40, bsize: 4_096 });
const OPTIONS: StartOptions = { env: {}, stdin: "inherit", stdout: "inherit", stderr: "inherit" };
const coded = (code: string) => Object.assign(new Error(code), { code });

async function withDir<T>(run: (dir: string) => Promise<T> | T): Promise<T> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-win-heavy-"));
	try {
		return await run(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

function held(dir: string, name: string, pid: number): void {
	mkdirSync(join(dir, name), { recursive: true });
	writeFileSync(join(dir, name, "pid"), `${pid}\n`);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the children of a process are its own, not those of an ended process that had the same pid", run: ({ tree: t }) => {
		const rows: Record<number, Row> = { 10: { parent: 4, start: 100 }, 11: { parent: 10, start: 100 }, 12: { parent: 10, start: 99 }, 13: { parent: 10, start: 101 }, 14: { parent: 11, start: 300 }, 15: { parent: 99 } };
		const reader = t.windowsReader(kernelOf(() => rows));
		deepStrictEqual([reader.children(10), reader.children(11), reader.children(13), reader.children(99)], [[11, 13], [14], [], []]);
	} },
	{ name: "one list of processes answers one reading, and a later reading asks again", run: ({ tree: t }) => {
		let now = NOW, asked = 0;
		const rows: Record<number, Row> = { 10: { parent: 4 }, 11: { parent: 10, name: "Docker.EXE" } };
		const kernel = kernelOf(() => rows);
		const reader = t.windowsReader({ ...kernel, processes: () => { asked++; return kernel.processes(); } }, 1, () => now);
		deepStrictEqual([reader.children(10), reader.name(11), reader.name(99), asked], [[11], "docker", "", 1]);
		rows[12] = { parent: 10 };
		now += t.WINDOWS_LIST_MS - 1;
		deepStrictEqual([reader.children(10), asked], [[11], 1]);
		now += 1;
		deepStrictEqual([reader.children(10), asked, t.WINDOWS_LIST_MS], [[11, 12], 2, 100]);
	} },
	{ name: "the job of this process is the group of its command, without this process itself", run: ({ tree: t }) => {
		const rows: Record<number, Row> = { 7: { parent: 1, cpuMs: 90 } };
		const outside = t.windowsReader(kernelOf(() => rows), 7);
		deepStrictEqual([outside.group(10), outside.startedCpuMs!()], [[], null]);
		const inside = t.windowsReader(kernelOf(() => rows, { joined: () => jobOf(() => [7, 10, 31], () => 590) }), 7);
		deepStrictEqual([inside.group(10), inside.startedCpuMs!()], [[10, 31], 500]);
	} },
	{ name: "a new command may take what is free, and no more than Windows still promises", run: ({ tree: t }) => {
		const free = (freeBytes: number, commitBytes: number) => t.windowsReader(kernelOf(() => ({}), { memory: () => ({ totalBytes: 16 * GIB, freeBytes, commitBytes }) })).availableBytes();
		deepStrictEqual([free(3, 5), free(5, 3)], [3, 3]);
	} },
	{ name: "991: a run on Windows is watched with the values the gateway samples there", run: ({ tree: t }) => {
		const reader = t.windowsReader(kernelOf(() => ({}), { memory: () => ({ totalBytes: 16 * GIB, freeBytes: 2 * GIB - 1, commitBytes: 9 * GIB }), pageFileBytes: () => 77 }));
		deepStrictEqual(reader.host!(), { memBytes: 16 * GIB, pressureLevel: 2, availableBytes: 2 * GIB - 1, swapUsedBytes: 77 });
	} },
	{ name: "the CPU time of children that ended counts, from the moment the command started", run: ({ tree: t }) => {
		let cpuMs = 5_000;
		const rows: Record<number, Row> = { 7: { parent: 1 }, 10: { parent: 7, bytes: 40, cpuMs: 1 } };
		const reader = t.windowsReader(kernelOf(() => rows, { joined: () => jobOf(() => [7, 10], () => cpuMs) }), 7);
		const meter = new t.UseMeter(reader, 10, NOW);
		cpuMs = 8_000;
		strictEqual(meter.sample(NOW + 1_000), 40);
		cpuMs = 13_500;
		deepStrictEqual(meter.end(NOW + 2_000, { maxRss: 10, cpuMs: 1 }), { mem: 40, cpu: 5.5, outside: false, by: null });
	} },
	{ name: "a command that hands its work to WSL is not measured as light", run: ({ tree: t }) => {
		const outside = (name: string) => {
			const meter = new t.UseMeter(t.windowsReader(kernelOf(() => ({ 10: { parent: 7 }, 11: { parent: 10, name } }))), 10, NOW);
			meter.sample(NOW);
			return meter.end(NOW + 200, { maxRss: 1, cpuMs: 0 }).outside;
		};
		deepStrictEqual(["wsl.exe", "docker.exe", "node.exe"].map(outside), [true, true, false]);
	} },
	{ name: "a Mac is never asked through the Windows kernel, and Windows never through the Mac's", run: ({ tree: t }) => {
		strictEqual(t.processReader("linux"), null);
		// kernel32.dll is on Windows only, so here the question itself shows which kernel was meant.
		if (process.platform === "win32") ok(t.processReader("win32") === t.processReader("win32"));
		else throws(() => t.processReader("win32"), /kernel32/);
	} },
	{ name: "the state of a Windows PC comes from the kernel alone, with the limits of this gateway as its pressure", run: async ({ sample: s }) => {
		const ask = (freeBytes: number, commitBytes = 20 * GIB) => s.sampleHost("home", async (command) => { throw new Error(`reached:${command[0]}`); }, OS, DISK, "win32",
			() => kernelOf(() => ({}), { memory: () => ({ totalBytes: 16 * GIB, freeBytes, commitBytes }), pageFileBytes: () => 77 }));
		deepStrictEqual(await ask(8 * GIB), { logicalCores: 12, cpu: { idleMs: 3, totalMs: 10 }, memBytes: 16 * GIB, pressureLevel: 1, availableBytes: 8 * GIB, swapUsedBytes: 77, diskFreeBytes: 40_960, diskTotalBytes: 163_840, diskWrittenBytes: 55 });
		const levels = await Promise.all([2 * GIB, 2 * GIB - 1, GIB, GIB - 1].map(async (free) => (await ask(free)).pressureLevel));
		deepStrictEqual(levels, [1, 2, 2, 4]);
		const promised = await ask(8 * GIB, GIB - 1);
		deepStrictEqual([promised.pressureLevel, promised.availableBytes], [4, GIB - 1]);
	} },
	{ name: "a Mac still asks its own commands and no Windows kernel", run: async ({ sample: s }) => {
		await rejects(s.sampleHost("home", async (command) => { throw new Error(`asked:${command[0]}`); }, OS, DISK, "darwin", () => { throw new Error("reached:kernel"); }), /asked:/);
	} },
	{ name: "a pid belongs to the owner of a slot only while its process is older than the slot", run: ({ slots: s }) => withDir((dir) => {
		const file = join(dir, "pid");
		writeFileSync(file, "10\n");
		utimesSync(file, NOW / 1_000, NOW / 1_000);
		const reused = (start: number) => s.pidReused(10, file, { process: () => ({ start: steps(start), bytes: 0, peakBytes: 0, cpuMs: 0 }) });
		deepStrictEqual([NOW - 60_000, NOW, NOW + 5_000, NOW + 5_001].map(reused), [false, false, false, true]);
		strictEqual(s.pidReused(10, file, { process: () => null }), true);
		strictEqual(s.pidReused(10, join(dir, "gone"), { process: () => null }), false);
	}) },
	{ name: "a process that runs is alive, and on a Mac its start is not asked", run: ({ slots: s }) => withDir((dir) => {
		const file = join(dir, "pid");
		writeFileSync(file, "1\n");
		strictEqual(s.isAlive(process.pid), true);
		strictEqual(s.isAlive(process.pid, file), true);
		deepStrictEqual([true, false].map((reused) => s.isAlive(process.pid, file, "win32", () => reused)), [false, true]);
		strictEqual(s.isAlive(process.pid, undefined, "win32", () => true), true);
		strictEqual(s.isAlive(process.pid, file, "darwin", () => true), true);
		// Older than this process: on Windows a stranger wrote it.
		utimesSync(file, 1, 1);
		strictEqual(s.isAlive(process.pid, file), process.platform !== "win32");
		strictEqual(s.isAlive(4_000_000, file), false);
	}) },
	{ name: "a slot and a wait of a pid that a stranger has now are neither held nor waiting", run: ({ slots: s }) => withDir((dir) => {
		const info = JSON.stringify({ v: 1, kind: "test", command: "bun test", startedAt: "2026-12-26T00:00:00.000Z", session: null });
		held(dir, "total-1", 40);
		held(dir, "test-1", 40);
		held(dir, "total-2", 41);
		for (const pid of [40, 41]) writeFileSync(join(dir, `.wait-${pid}.json`), info);
		// Pid 40 runs, but the process that has it now wrote none of these files.
		const alive = (pid: number, file?: string) => pid === 41 || file === undefined;
		const seen = s.readHeavySlots(dir, alive, NOW);
		deepStrictEqual([seen.holders.map((holder) => holder.pid), seen.waiting.map((wait) => wait.pid)], [[41], [41]]);
		deepStrictEqual([s.liveOwner(join(dir, "total-1"), alive), s.liveOwner(join(dir, "total-2"), alive), s.liveOwner(join(dir, "gone"), alive)], [null, 41, null]);
	}) },
	{ name: "a command shows the Windows home as ~ in every way Windows and Git Bash write it", run: ({ slots: s }) => {
		const env = { USERPROFILE: "C:\\Users\\qa", HOME: "/other" };
		const words = ["bun", "test", "C:\\Users\\qa\\a.ts", "c:/users/QA/b.ts", "/c/Users/qa/c.ts", "C:\\Users\\qa2\\d.ts"];
		strictEqual(s.commandText(words, env, "win32"), "bun test ~\\a.ts ~/b.ts ~/c.ts C:\\Users\\qa2\\d.ts");
		strictEqual(s.commandText(["bun", "/other/a"], env, "darwin"), "bun ~/a");
		deepStrictEqual([s.commandText(["a", "/x"], {}, "win32"), s.commandText(["a", "/x"], {}, "darwin"), s.userHome(env, "win32"), s.userHome(env, "darwin")], ["a /x", "a /x", "C:\\Users\\qa", "/other"]);
	} },
	{ name: "one command in two worktrees of a Windows project is the same command", run: async ({ key: k }) => {
		const git: GitRunner = async (_cwd, args) => ({ code: 0, stdout: args.includes("rev-parse") ? "C:/Users/qa/repo/.git\n\n" : "worktree C:/Users/qa/repo\nHEAD 1\n\nworktree C:/Users/qa/repo-wt/one\nHEAD 2\n" });
		const of = (text: string, platform = "win32") => k.useKey(text, "C:\\x", "C:\\Users\\qa", git, platform);
		const first = await of("bun test ~\\repo\\a.test.ts");
		strictEqual(await of("bun test ~/repo-wt/one/a.test.ts"), first);
		strictEqual(await of("bun test ~/REPO/a.test.ts"), first);
		ok(await of("bun test ~/repo/b.test.ts") !== first);
		ok(await of("bun test ~/REPO/a.test.ts", "darwin") !== await of("bun test ~/repo/a.test.ts", "darwin"));
		ok(await of("bun test a\\b", "darwin") !== await of("bun test a/b", "darwin"));
	} },
	{ name: "a clean environment keeps what Windows programs need, whatever the case of its names, and no session", run: ({ hs }) => {
		const env = { Path: "p", SYSTEMROOT: "w", USERPROFILE: "u", TEMP: "t", "ProgramFiles(x86)": "x", PI_SESSION_FILE: "s", ZGW_HEAVY_SLOT: "test", ZIGMINI_HOME: "z" };
		deepStrictEqual(hs.cleanEnv(env, "win32"), { PATH: "p", SystemRoot: "w", USERPROFILE: "u", TEMP: "t", "ProgramFiles(x86)": "x", LANG: "en_US.UTF-8" });
		deepStrictEqual(hs.cleanEnv({ ...env, PATH: "mac", HOME: "" }, "darwin"), { HOME: "", PATH: "mac", LANG: "en_US.UTF-8" });
	} },
	{ name: "Git Bash starts what Windows cannot, with the same words, and only then", run: ({ command: c }) => {
		const calls: (readonly string[])[] = [];
		const child = {} as ReturnType<typeof c.startCommand>;
		const start = (code: string | null) => (command: readonly string[], options: StartOptions) => {
			strictEqual(options, OPTIONS);
			calls.push(command);
			if (code !== null && calls.length === 1) throw coded(code);
			return child;
		};
		const run = (code: string | null, platform: string, bash: string | undefined) => {
			calls.length = 0;
			return c.startCommand(["./gradlew", "a b"], OPTIONS, platform, start(code), () => bash);
		};
		for (const code of ["ENOENT", "EFTYPE"]) {
			strictEqual(run(code, "win32", "bash.exe"), child);
			deepStrictEqual(calls, [["./gradlew", "a b"], ["bash.exe", "-c", 'exec "$@"', "zigmini", "./gradlew", "a b"]]);
		}
		strictEqual(run(null, "win32", "bash.exe"), child);
		deepStrictEqual(calls, [["./gradlew", "a b"]]);
		for (const [code, platform, bash] of [["EACCES", "win32", "bash.exe"], ["ENOENT", "win32", undefined], ["ENOENT", "darwin", "bash.exe"]] as const) {
			throws(() => run(code, platform, bash), { code });
			strictEqual(calls.length, 1);
		}
	} },
	{ name: "a stop ends every member of the job but this process, also one that starts meanwhile", run: async ({ command: c }) => {
		let left = [7, 10, 11];
		const ended: number[] = [], slept: number[] = [];
		await c.endJob({ members: () => left, end: (pid) => {
			ended.push(pid);
			left = left.filter((member) => member !== pid);
			if (pid === 11) left.push(12);
		} }, { self: 7, now: () => 0, sleep: async (ms) => {
			// Bug 990: a stop that does not see that nothing is left would sleep without end.
			ok(slept.length < 100, "the stop went on without end");
			slept.push(ms);
		} });
		deepStrictEqual([ended, left, slept], [[10, 11, 12], [7], [10, 10]]);
	} },
	{ name: "a stop gives up on a process that Windows does not end", run: async ({ command: c }) => {
		let now = 0, tries = 0;
		await c.endJob({ members: () => [7, 10], end: () => { tries++; } }, { self: 7, now: () => now, sleep: async () => { now += 5_000; } });
		deepStrictEqual([tries, now, c.END_LIMIT_MS], [2, 10_000, 10_000]);
	} },
	{ name: "833 a command of the keeper is held with everything it started before it was held, and with nothing else", run: ({ command: c }) => {
		// 20 is the starter; 21 the real shell; 22 its child. 30 is older than the process whose number its parent has now. 23 cannot be held.
		const rows: Record<number, Row> = { 20: { parent: 7, start: 10 }, 21: { parent: 20, start: 11 }, 22: { parent: 21, start: 12 }, 23: { parent: 21, start: 12 }, 30: { parent: 20, start: 9 }, 40: { parent: 7, start: 13 } };
		const { job, inside, calls } = openJob([23], (pid) => {
			// 21 starts another one after the list was read and before it was held.
			if (pid === 21) rows[24] = { parent: 21, start: 14 };
		});
		c.holdCommand(kernelOf(() => rows, { newJob: () => job })).take(20);
		deepStrictEqual([[...inside].sort(), [...calls].sort(), calls[0]], [[20, 21, 22, 24], ["add 20", "add 21", "add 22", "add 23", "add 24"], "add 20"]);
	} },
	{ name: "833 programs that leave by themselves after a stop are not ended, the others are when their time is over", run: async ({ command: c }) => {
		const stop = async (graces: readonly number[], leaves: number) => {
			const { job, inside, calls } = openJob();
			let now = 100;
			const slept: number[] = [];
			const held = c.holdCommand(kernelOf(() => ({}), { newJob: () => job }), { self: 7, now: () => now, sleep: async (ms) => {
				slept.push(ms);
				now += ms;
				if (now >= leaves) inside.clear();
			} });
			held.take(20);
			await Promise.all(graces.map((ms) => held.end(ms)));
			return { calls: calls.slice(1), waited: now - 100, slept: slept[0] };
		};
		deepStrictEqual(await stop([1_000], 150), { calls: ["close"], waited: 50, slept: 10 });
		deepStrictEqual(await stop([1_000], Infinity), { calls: ["end 20", "close"], waited: 1_010, slept: 10 });
		// SIGKILL gives no time; a later stop can cut the time short (its own starts at 10 ms) and adds none.
		deepStrictEqual(await stop([0], Infinity), { calls: ["end 20", "close"], waited: 10, slept: 10 });
		deepStrictEqual(await stop([1_000, 50], Infinity), { calls: ["end 20", "close"], waited: 70, slept: 10 });
		deepStrictEqual(await stop([50, 1_000], Infinity), { calls: ["end 20", "close"], waited: 60, slept: 10 });
	} },
	{ name: "833 a command that ended by itself lets its programs go", run: ({ command: c }) => {
		const { job, calls } = openJob();
		c.holdCommand(kernelOf(() => ({}), { newJob: () => job })).release();
		deepStrictEqual(calls, ["release", "close"]);
	} },
	{ name: "a command is held by the job on Windows, with a console of its own, and by its process group on a Mac", run: async ({ hs }) => {
		let left = [process.pid, 10], released = 0;
		const job: WindowsJob = { ...jobOf(() => left), end: (pid) => { left = left.filter((member) => member !== pid); }, release: () => { released++; } };
		const windows = hs.commandTree("win32", () => ({ job: () => job }));
		await windows.stop(10, 60_000);
		deepStrictEqual([windows.detached, left, released], [false, [process.pid], 0]);
		windows.release();
		strictEqual(released, 1);
		strictEqual(hs.commandTree("darwin", () => { throw new Error("reached:kernel"); }).detached, true);
	} },
	{ name: "the gateway publishes the total on Windows as on a Mac, and on no other system", run: ({ publisher: p }) => withDir((dir) => {
		const starts = (platform: string) => {
			let timers = 0;
			const publisher = new p.HeavyCapacityPublisher({
				dir: join(dir, "none"), sample: async () => { throw new Error("reached:sample"); }, snapshot: () => ({ holders: [], waiting: [], ended: [] }), works: () => [],
				priorities: () => new Map(), now: () => NOW, log: () => {}, published: () => {}, platform, pid: 1, every: () => { timers++; return () => {}; },
			});
			publisher.start();
			publisher.stop();
			return timers;
		};
		deepStrictEqual(["win32", "darwin", "linux"].map(starts), [1, 1, 0]);
		strictEqual(existsSync(join(dir, "none")), false);
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	tree: await import(`${src}/runtime/tree-use.ts`), sample: await import(`${src}/runtime/resource-sample.ts`), command: await import(`${src}/runtime/windows-command.ts`),
	slots: await import(`${src}/heavy-slots.ts`), key: await import(`${src}/heavy-command.ts`), hs: await import(`${src}/heavy-slot.ts`), publisher: await import(`${src}/heavy-capacity-publisher.ts`),
});
