import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ClientModule from "../../src/keeper/client.ts";
import type * as RecordModule from "../../src/keeper/record.ts";
import type * as ShutdownModule from "../../src/runtime/shutdown-request.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 700: the command keeper on Windows. How the engine starts it, and which processes `zigmini stop` ends as keepers.
// test/unit/windows-keeper.test.ts runs a real one.

export interface Modules { readonly client: typeof ClientModule; readonly record: typeof RecordModule; readonly shutdown: typeof ShutdownModule }

export const load = async (src: string): Promise<Modules> => ({
	client: await import(join(src, "keeper/client.ts")),
	record: await import(join(src, "keeper/record.ts")),
	shutdown: await import(join(src, "runtime/shutdown-request.ts")),
});

const CONTROL = JSON.stringify({ url: "http://127.0.0.1:18700/", token: "t0ken" });

/**
 * A folder with records, and the processes of a PC: pid to start time. `stays` does not end. `asked` answers a request to end: a
 * keeper that takes it ends so many ms later.
 */
async function stop(m: Modules, records: Readonly<Record<string, string>>, processes: Readonly<Record<number, string>>, stays?: number,
	asked: (running: Map<number, string>) => number | null = () => null) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-keepers-"));
	const running = new Map(Object.entries(processes).map(([pid, started]) => [Number(pid), started]));
	const forced: number[] = [], requests: unknown[] = [];
	let slept = 0, leaves = Infinity;
	try {
		for (const [name, text] of Object.entries(records)) writeFileSync(join(dir, name), text);
		const result = await m.record.endKeepers(dir, {
			alive: (pid) => running.has(pid),
			processStart: async (pid) => running.get(pid) ?? null,
			forceEnd: (pid) => { forced.push(pid); },
		}, async (ms) => {
			// The end of a process shows a moment after taskkill returned.
			slept += ms;
			for (const pid of forced) if (pid !== stays) running.delete(pid);
			if (slept >= leaves) running.clear();
		}, async (url, token, pid) => {
			requests.push([url, token, pid]);
			const after = asked(running);
			leaves = after ?? Infinity;
			return after !== null;
		});
		return { ...result, forced, requests, slept, files: readdirSync(dir).sort() };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a Mac starts the keeper itself with four variables; Windows starts it through the launcher, in the keepers' folder, with the system's variables", run: ({ client }) => {
		const env = { PATH: "/bin", HOME: "/h", TMPDIR: "/t", LANG: "C", SystemRoot: "C:\\Windows", ZGW_PORT: "1" };
		const mac = client.keeperProgram("/k/a.sock", "/e/pty.js", "/k", "darwin", env);
		deepStrictEqual([mac.args.map((arg) => arg.replace(/^.*[\\/]/, "")), mac.cwd, mac.env], [["command-keeper.ts", "a.sock", "pty.js"], "/", { PATH: "/bin", HOME: "/h", TMPDIR: "/t", LANG: "C" }]);
		const windows = client.keeperProgram("pipe", "pty.js", "C:\\z\\run\\keepers", "win32", env);
		ok(/host[\\/]omo-bridge[\\/]command-keeper-launch\.ts$/.test(windows.args[0]!), windows.args[0]!);
		deepStrictEqual([windows.args.slice(1), windows.cwd, windows.env], [["pipe", "pty.js", "C:\\z\\run\\keepers"], "C:\\z\\run\\keepers", env]);
	} },
	{ name: "the client tells the keeper its folder", run: async ({ client }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-keepers-"));
		let told: string | undefined;
		try {
			await rejects(new client.KeeperClient(dir, async (_socket, _secret, _pty, folder) => {
				told = folder;
				throw new Error("enough");
			}).start({ command: "x", args: [], cols: 80, rows: 24 }, "p"), /enough/);
			strictEqual(told, dir);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "a stop ends a keeper whose number and start time both match, and waits for its end", run: async (m) => {
		const done = await stop(m, { "41.keeper": "monday", "42.keeper": "monday" }, { 41: "monday", 42: "monday" });
		deepStrictEqual([[...done.ended].sort(), done.left, [...done.forced].sort(), done.files], [[41, 42], [], [41, 42], []]);
		ok(done.slept > 0);
	} },
	{ name: "a number that belongs to another program by now is never ended, and its record goes", run: async (m) => {
		const done = await stop(m, { "41.keeper": "monday", "42.keeper": "", "43.keeper": "monday" }, { 41: "tuesday", 42: "monday" });
		deepStrictEqual(done, { ended: [], left: [], forced: [], requests: [], slept: 0, files: [] });
	} },
	{ name: "834 a stop asks a keeper to end and waits for it, and ends it by force only when it does not", run: async (m) => {
		const files = { "41.keeper": "monday", "41.control": CONTROL }, pc = { 41: "monday" };
		const request = ["http://127.0.0.1:18700/", "t0ken", 41];
		deepStrictEqual(await stop(m, files, pc, undefined, () => 5_500), { ended: [41], left: [], forced: [], requests: [request], slept: 5_500, files: [] });
		// It took the request and hangs: the keeper gives a command 5 seconds and then ends it.
		deepStrictEqual(await stop(m, files, pc, undefined, () => Infinity), { ended: [41], left: [], forced: [41], requests: [request], slept: 7_100, files: [] });
		// It does not answer, or it is a keeper of an older version, which wrote no address.
		deepStrictEqual(await stop(m, files, pc), { ended: [41], left: [], forced: [41], requests: [request], slept: 100, files: [] });
		deepStrictEqual(await stop(m, { "41.keeper": "monday" }, pc, undefined, () => 0), { ended: [41], left: [], forced: [41], requests: [], slept: 100, files: [] });
	} },
	{ name: "834 only the keeper itself is asked and ended by force, not a program that has its number now", run: async (m) => {
		const files = { "41.keeper": "monday", "41.control": CONTROL };
		deepStrictEqual(await stop(m, files, { 41: "tuesday" }, undefined, () => 0), { ended: [], left: [], forced: [], requests: [], slept: 0, files: [] });
		// It ended as asked, and Windows gave its number out before the next look.
		const taken = await stop(m, files, { 41: "monday" }, undefined, (running) => { running.set(41, "tuesday"); return Infinity; });
		deepStrictEqual([taken.ended, taken.left, taken.forced, taken.files], [[41], [], [], []]);
	} },
	{ name: "834 the address of a keeper goes with its record, and stays with a keeper that runs on", run: async (m) => {
		// 42 was ended by an older version, which knows only its record; 43 has not written its record yet.
		const done = await stop(m, { "41.keeper": "monday", "41.control": CONTROL, "42.control": CONTROL, "43.control": CONTROL }, { 41: "monday", 43: "monday" }, 41);
		deepStrictEqual([done.left, done.files], [[41], ["41.control", "41.keeper", "43.control"]]);
	} },
	{ name: "834 a keeper that cannot tell its start time does not run, since no stop would find it", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-keepers-"));
		try {
			await rejects(m.record.writeRecord(dir, () => {}, "win32", [process.execPath, "-e", "0"]), /keeper_start_time_unknown/);
			deepStrictEqual(readdirSync(dir), []);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "834 a keeper ends on a request with its token, and takes both files along", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-keepers-"));
		const ending = Promise.withResolvers<string>();
		try {
			const forget = await m.record.writeRecord(dir, () => ending.resolve("ending"), "win32");
			try {
				const name = (kind: string) => join(dir, `${process.pid}.${kind}`);
				deepStrictEqual(readdirSync(dir).sort(), [`${process.pid}.control`, `${process.pid}.keeper`]);
				if (process.platform !== "win32") deepStrictEqual(["control", "keeper"].map((kind) => statSync(name(kind)).mode & 0o777), [0o600, 0o600]);
				ok(readFileSync(name("keeper"), "utf8").length > 10 && !readFileSync(name("keeper"), "utf8").includes("http"));
				const { url, token } = JSON.parse(readFileSync(name("control"), "utf8")) as { url: string; token: string };
				ok(/^http:\/\/127\.0\.0\.1:\d+\/$/.test(url) && /^[0-9a-f]{64}$/.test(token));
				strictEqual(await m.shutdown.requestShutdown(url, "0".repeat(64), process.pid), false);
				strictEqual(await m.shutdown.requestShutdown(url, token, process.pid + 1), false);
				const other = (body: string) => fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}` }, body }).then(({ status }) => status);
				deepStrictEqual([await other("{}"), await other("no message")], [400, 400]);
				strictEqual(await m.shutdown.requestShutdown(url, token, process.pid), true);
				strictEqual(await ending.promise, "ending");
				forget();
				deepStrictEqual(readdirSync(dir), []);
				strictEqual(await m.shutdown.requestShutdown(url, token, process.pid), false);
			} finally {
				forget();
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "a keeper that does not end is named and keeps its record for the next stop", run: async (m) => {
		const done = await stop(m, { "41.keeper": "monday", "42.keeper": "monday" }, { 41: "monday", 42: "monday" }, 41);
		deepStrictEqual([done.ended, done.left, done.files], [[42], [41], ["41.keeper"]]);
	} },
	{ name: "a keeper that ends by itself during a stop takes its record along, and the stop goes on", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-keepers-"));
		try {
			for (const pid of [41, 42, 43]) writeFileSync(join(dir, `${pid}.keeper`), "monday");
			const running = new Set([41, 42, 43]);
			// The first one goes while it is ended, the second one before its record is read.
			const [first, second] = readdirSync(dir).map((name) => Number.parseInt(name, 10)) as [number, number];
			const gone = (pid: number) => { running.delete(pid); rmSync(join(dir, `${pid}.keeper`)); };
			const done = await m.record.endKeepers(dir, { alive: (pid) => running.has(pid), processStart: async () => "monday", forceEnd: (pid) => {
				if (pid !== first) return void running.delete(pid);
				gone(first);
				gone(second);
			} });
			deepStrictEqual([done.ended.length, done.ended.includes(second), done.left, readdirSync(dir)], [2, false, [], []]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "a stop leaves files that are no record, and a home that never had a keeper has nothing to end", run: async (m) => {
		const done = await stop(m, { "ab.sock": "monday", "x41.keeper": "monday", "41.keeper.txt": "monday" }, { 41: "monday" });
		deepStrictEqual([done.ended, done.forced, done.files], [[], [], ["41.keeper.txt", "ab.sock", "x41.keeper"]]);
		const none = async () => { throw new Error("reached"); };
		deepStrictEqual(await m.record.endKeepers(join(tmpdir(), "zgw-no-such-folder"), { alive: () => true, processStart: none, forceEnd: () => {} }, none), { ended: [], left: [] });
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/keeper/client.ts", anchor: "export function keeperProgram(" },
	...["const RECORD = ", "const ASKED_WAIT_MS = "].map((anchor) => ({ file: "src/keeper/record.ts", anchor, lines: 1 })),
	{ file: "src/keeper/record.ts", anchor: "function readText(" },
	{ file: "src/keeper/record.ts", anchor: "export async function writeRecord(" },
	{ file: "src/keeper/record.ts", anchor: "export async function endKeepers(" },
];
