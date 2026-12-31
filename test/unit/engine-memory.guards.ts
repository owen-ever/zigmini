import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ProcessModule from "../../src/engine/engine-process.ts";
import type * as MemoryModule from "../../src/engine-memory.ts";
import type { BridgeStatus, EngineLink } from "../../src/omo/generations.ts";
import type { ProcessReader } from "../../src/runtime/tree-use.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 949 guards: the gateway writes down what the engine processes use. They take the module as a parameter so the mutation
// run (test/mutation/engine-memory.test.ts) can run them on mutated copies.

export interface Modules { readonly memory: typeof MemoryModule; readonly process: typeof ProcessModule }

const MB = 2 ** 20;
const NOW = Date.parse("2026-12-31T00:00:00.000Z");
const info = (folder: string) => ({ launch_profile: { core: { extensions: [`/x/omo/${folder}/node_modules/omo-ai/plugin`] } } });
const loaded = (heapBytes: number) => ({ sessionId: "rpc-1", name: "secret name", sessionPath: "/secret/path.jsonl", cwd: "/secret", memory: { main_heap_bytes: heapBytes } });
const PARKED = { sessionId: "rpc-9", name: "secret name", sessionPath: "/secret/parked.jsonl", cwd: "/secret" };

function link(url: string, answer: () => Promise<unknown>, folder: string | null = "0.0.5-beta") {
	const asked: unknown[] = [];
	const engine: EngineLink = { url, info: folder === null ? null : info(folder), ask: <T>(type: string, params: Record<string, unknown>) => {
		asked.push([type, params]);
		return answer() as Promise<T>;
	} };
	return { engine, asked };
}

const lists = (...sessions: unknown[]) => () => Promise.resolve({ sessions });
/** The kernel knows these processes only. */
const reader = (bytes: Readonly<Record<number, number>>) => () => ({
	use: (pid: number) => bytes[pid] === undefined ? null : { start: 1n, bytes: bytes[pid], peakBytes: bytes[pid], cpuMs: 0 },
}) as unknown as ProcessReader;
const running = (omoPid: number, omoStartedAt?: number): BridgeStatus => ({ omo: "running", omoPid, omoStartedAt });
const NOTHING = { engine: null, pid: null, startedAt: null, heapBytes: null, footprintBytes: null, sessions: null };

const KEY = "5ec2e7";
/** The key record of an engine's launch, where the engine writes it. */
function writeRecord(agentDir: string, launchId: string, record: Readonly<Record<string, unknown>>): string {
	const file = join(agentDir, "rpc", "keys", launchId);
	mkdirSync(join(agentDir, "rpc", "keys"), { recursive: true });
	writeFileSync(file, JSON.stringify({ version: 1, launch_id: launchId, key: KEY, ...record }));
	return file;
}

async function inDir(run: (dir: string) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-engine-memory-"));
	try {
		await run(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "an engine is read from its bridge, the kernel and one session list; a parked session does not count", run: async ({ memory }) => {
		const { engine, asked } = link("ws://a", lists(loaded(171 * MB), loaded(171 * MB), PARKED));
		const urls: string[] = [];
		const bridge = (url: string) => { urls.push(url); return Promise.resolve(running(77, NOW - 60_000)); };
		deepStrictEqual(await memory.readEngines({ engines: () => [engine], bridge, reader: reader({ 77: 276 * MB }) }),
			[{ engine: "0.0.5-beta", pid: 77, startedAt: NOW - 60_000, heapBytes: 171 * MB, footprintBytes: 276 * MB, sessions: 2 }]);
		deepStrictEqual([urls, asked], [["ws://a"], [["list_sessions", { include_workers: true }]]]);
	} },
	{ name: "a value that cannot be read is null and takes no other value with it", run: async ({ memory }) => {
		const full = { engine: "0.0.5-beta", pid: 77, startedAt: 5, heapBytes: MB, footprintBytes: 9, sessions: 1 };
		const one = async (answer: () => Promise<unknown>, bridge: MemoryModule.EngineReads["bridge"], kernel: () => ProcessReader | null = reader({ 77: 9 })) =>
			(await memory.readEngines({ engines: () => [link("ws://a", answer).engine], bridge, reader: kernel }))[0];
		const up = () => Promise.resolve(running(77, 5));
		const list = lists(loaded(MB));
		deepStrictEqual(await one(list, up), full);
		deepStrictEqual(await one(list, () => Promise.resolve(null)), { ...full, pid: null, startedAt: null, footprintBytes: null }, "the bridge does not answer");
		deepStrictEqual(await one(list, () => Promise.resolve({ ...running(77, 5), omo: "exited" })), { ...full, pid: null, startedAt: null, footprintBytes: null }, "the engine has ended");
		deepStrictEqual(await one(list, () => Promise.resolve(running(77))), { ...full, startedAt: null }, "a bridge of an older version");
		deepStrictEqual(await one(list, up, () => null), { ...full, footprintBytes: null }, "a system without a reader");
		deepStrictEqual(await one(list, up, reader({})), { ...full, footprintBytes: null }, "the process is gone");
		deepStrictEqual(await one(() => Promise.reject(new Error("refused")), up), { ...full, heapBytes: null, sessions: null }, "the engine refuses");
		deepStrictEqual(await one(lists(), up), { ...full, heapBytes: null, sessions: 0 }, "no session is open");
		deepStrictEqual(await one(lists(loaded(0)), up), { ...full, heapBytes: null }, "the engine has not measured yet");
	} },
	{ name: "bug 984: the engine's own process is measured, never the launcher; an older bridge on Windows does not know the engine", run: async ({ memory }) => {
		const kernel = reader({ 10: 57 * MB, 20: 229 * MB });
		const read = async (status: BridgeStatus, platform: string) => {
			const reads = { engines: () => [link("ws://a", lists()).engine], bridge: () => Promise.resolve(status), reader: kernel, platform };
			const [use] = await memory.readEngines(reads);
			return [use?.pid, use?.footprintBytes, await memory.engineBytes(reads)];
		};
		for (const platform of ["win32", "darwin"]) {
			deepStrictEqual(await read({ ...running(10), enginePid: 20 }, platform), [20, 229 * MB, 229 * MB], platform);
			deepStrictEqual(await read({ ...running(10), enginePid: null }, platform), [null, null, null], `${platform}: not known yet`);
		}
		deepStrictEqual(await read(running(10), "win32"), [null, null, null], "4.0.1-beta on Windows names the launcher");
		deepStrictEqual(await read(running(20), "darwin"), [20, 229 * MB, 229 * MB], "4.0.1-beta on a Mac names the engine");
	} },
	{ name: "bug 984: the engine that answered is known until it ends, and a process that gets its number is not taken for it", run: ({ process }) => inDir(async (dir) => {
		const starts = new Map<number, bigint>([[20, 7n]]);
		const kernel = { use: (pid: number) => starts.has(pid) ? { start: starts.get(pid)!, bytes: 1, peakBytes: 1, cpuMs: 0 } : null };
		const engine = new process.EngineProcess(dir, () => kernel, (line) => { throw new Error(line); });
		strictEqual(engine.pid(), null, "nothing has answered");
		engine.answered(null);
		strictEqual(engine.pid(), null, "the transport fixture names no launch");
		const record = writeRecord(dir, "launch-1", { pid: 20 });
		writeRecord(dir, "launch-0", { pid: 30 });
		engine.answered("launch-1");
		rmSync(record);
		strictEqual(engine.pid(), 20, "an engine that ends its work removes its record and still runs");
		starts.set(20, 8n);
		strictEqual(engine.pid(), null, "another process has the number");
		starts.delete(20);
		strictEqual(engine.pid(), null, "the engine has ended");
	}) },
	{ name: "bug 984: a record that cannot be read leaves the engine unknown, says so without the key and never throws", run: ({ process }) => inDir(async (dir) => {
		const logged: string[] = [];
		const engine = new process.EngineProcess(dir, () => null, (line) => logged.push(line));
		engine.answered("gone");
		writeRecord(dir, "no-pid", {});
		engine.answered("no-pid");
		deepStrictEqual([engine.pid(), logged.length], [null, 2]);
		ok(logged[0]!.includes("ENOENT"));
		ok(logged[1]!.includes("engine_key_record_without_pid"));
		ok(!logged.join().includes(KEY));
		writeRecord(dir, "launch-1", { pid: 20 });
		engine.answered("launch-1");
		deepStrictEqual([engine.pid(), logged.length], [20, 2], "a system without a reader still knows the number");
	}) },
	{ name: "an engine that is not connected is not asked", run: async ({ memory }) => {
		const { engine, asked } = link("ws://a", lists(loaded(MB)), null);
		deepStrictEqual(await memory.readEngines({ engines: () => [engine], bridge: () => Promise.resolve(null), reader: () => null }), [NOTHING]);
		deepStrictEqual(asked, []);
	} },
	{ name: "an engine that does not answer is given up after the limit; its footprint and the other engine stay", run: async ({ memory }) => {
		const busy = link("ws://a", () => new Promise(() => {}));
		const next = link("ws://b", lists(loaded(MB)), "0.0.6-beta");
		const uses = await memory.readEngines({ engines: () => [busy.engine, next.engine], bridge: (url) => Promise.resolve(running(url === "ws://a" ? 1 : 2, 5)),
			reader: reader({ 1: 10, 2: 20 }) }, 1);
		deepStrictEqual(uses.map((use) => [use.engine, use.pid, use.heapBytes, use.footprintBytes, use.sessions]),
			[["0.0.5-beta", 1, null, 10, null], ["0.0.6-beta", 2, MB, 20, 1]]);
	} },
	{ name: "the memory of all engines together is asked of no engine; one that ended counts nothing, one that cannot be read leaves no sum", run: async ({ memory }) => {
		const asked: string[] = [];
		const all = (statuses: Readonly<Record<string, BridgeStatus | null>>, kernel: () => ProcessReader | null = reader({ 1: 10, 2: 20 })) => memory.engineBytes({
			engines: () => Object.keys(statuses).map((url) => ({ ...link(url, lists()).engine, ask: () => { asked.push(url); return new Promise(() => {}); } })),
			bridge: (url) => Promise.resolve(statuses[url] ?? null), reader: kernel,
		});
		const ended: BridgeStatus = { omo: "exited", omoPid: 2 };
		deepStrictEqual([await all({ a: running(1) }), await all({ a: running(1), b: running(2) }), await all({ a: running(1), b: ended })], [10, 30, 10]);
		deepStrictEqual([await all({}), await all({ a: ended }), await all({ a: null }), await all({ a: running(1), b: null }), await all({ a: null, b: running(1) }), await all({ a: running(1), b: running(3) }),
			await all({ a: running(1) }, () => null)], [null, null, null, null, null, null, null]);
		deepStrictEqual(asked, []);
	} },
	{ name: "a record adds one line per engine with sizes and numbers only", run: ({ memory }) => inDir(async (dir) => {
		const file = join(dir, "logs", memory.ENGINE_MEMORY_FILE);
		const logged: string[] = [];
		const deps: MemoryModule.EngineMemoryDeps = {
			engines: () => [link("ws://a", lists(loaded(171.6 * MB), PARKED)).engine, link("ws://b", lists(), "0.0.6-beta").engine],
			bridge: (url) => Promise.resolve(url === "ws://a" ? running(77, NOW - 3_600_400) : null), reader: reader({ 77: 275.4 * MB }),
			file, works: () => 3, now: () => NOW, log: (line) => logged.push(line),
		};
		await memory.recordEngineMemory(deps);
		const first = [
			{ at: "2026-12-31T00:00:00.000Z", engine: "0.0.5-beta", pid: 77, upSeconds: 3_600, heapMb: 172, footprintMb: 275, sessions: 1, works: 3 },
			{ at: "2026-12-31T00:00:00.000Z", engine: "0.0.6-beta", pid: null, upSeconds: null, heapMb: null, footprintMb: null, sessions: 0, works: 3 },
		].map((line) => `${JSON.stringify(line)}\n`).join("");
		strictEqual(readFileSync(file, "utf8"), first);
		await memory.recordEngineMemory(deps);
		strictEqual(readFileSync(file, "utf8"), first + first);
		deepStrictEqual(logged, []);
	}) },
	{ name: "a record that cannot be written is logged and never rejects", run: ({ memory }) => inDir(async (dir) => {
		writeFileSync(join(dir, "logs"), "a file, not a folder");
		const logged: string[] = [];
		await memory.recordEngineMemory({ engines: () => [], bridge: () => Promise.resolve(null), reader: () => null,
			file: join(dir, "logs", "x.jsonl"), works: () => 0, now: () => NOW, log: (line) => logged.push(line) });
		strictEqual(logged.length, 1);
		ok(logged[0]!.startsWith("engine memory: "));
	}) },
	{ name: "the file keeps the newest seven days and stays under its limit", run: ({ memory }) => inDir(async (dir) => {
		deepStrictEqual([memory.SAMPLE_MS, memory.ANSWER_MS, memory.MAX_BYTES, memory.KEEP_LINES], [300_000, 5_000, 524_288, 2_016]);
		const file = join(dir, "engine-memory.jsonl");
		const longest = { at: "2026-12-31T00:00:00.000Z", engine: "5.1.188-zigmini.10.10.10-beta", pid: 4_194_304, upSeconds: 99_999_999, heapMb: 999_999, footprintMb: 999_999, sessions: 9_999, works: 999 };
		const line = `${JSON.stringify(longest)}\n`;
		ok(line.length * memory.KEEP_LINES < memory.MAX_BYTES, "what is kept is under the limit, so the file is not written anew each time");
		ok(line.length * 86_400_000 / memory.SAMPLE_MS < 60 * 1024, "one engine writes less than 60 KB a day");
		writeFileSync(file, line.repeat(Math.ceil(memory.MAX_BYTES / line.length)));
		await memory.recordEngineMemory({ engines: () => [link("ws://a", lists(loaded(MB))).engine], bridge: () => Promise.resolve(running(77, NOW)), reader: () => null,
			file, works: () => 0, now: () => NOW, log: (text) => { throw new Error(text); } });
		const kept = readFileSync(file, "utf8").trimEnd().split("\n");
		deepStrictEqual([kept.length, kept[0], (JSON.parse(kept.at(-1)!) as { pid: number }).pid], [memory.KEEP_LINES, line.trimEnd(), 77]);
		ok(!existsSync(`${file}.tmp`));
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine-memory.ts", anchor: "export const SAMPLE_MS", lines: 1 },
	{ file: "src/engine-memory.ts", anchor: "export const ANSWER_MS", lines: 1 },
	{ file: "src/engine-memory.ts", anchor: "export const MAX_BYTES", lines: 1 },
	{ file: "src/engine-memory.ts", anchor: "export const KEEP_LINES", lines: 1 },
	{ file: "src/engine-memory.ts", anchor: "async function loadedSessions(" },
	{ file: "src/engine-memory.ts", anchor: "function enginePid(" },
	{ file: "src/engine-memory.ts", anchor: "async function engineProcess(" },
	{ file: "src/engine-memory.ts", anchor: "export async function readEngines(" },
	{ file: "src/engine-memory.ts", anchor: "export async function engineBytes(" },
	{ file: "src/engine-memory.ts", anchor: "const megabytes =", lines: 1 },
	{ file: "src/engine-memory.ts", anchor: "export function addLines(" },
	{ file: "src/engine-memory.ts", anchor: "export async function recordEngineMemory(" },
	{ file: "src/engine/engine-process.ts", anchor: "export class EngineProcess {" },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string): Promise<Modules> => ({
	memory: await import(join(src, "engine-memory.ts")) as Modules["memory"],
	process: await import(join(src, "engine/engine-process.ts")) as Modules["process"],
});
