import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ClientModule from "../../src/keeper/client.ts";
import type * as RecordModule from "../../src/keeper/record.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 700: the command keeper on Windows. How the engine starts it, and which processes `zigmini stop` ends as keepers.
// test/unit/windows-keeper.test.ts runs a real one.

export interface Modules { readonly client: typeof ClientModule; readonly record: typeof RecordModule }

export const load = async (src: string): Promise<Modules> => ({
	client: await import(join(src, "keeper/client.ts")),
	record: await import(join(src, "keeper/record.ts")),
});

/** A folder with records, and the processes of a PC: pid to start time. `stays` does not end. */
async function stop(m: Modules, records: Readonly<Record<string, string>>, processes: Readonly<Record<number, string>>, stays?: number) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-keepers-"));
	const running = new Map(Object.entries(processes).map(([pid, started]) => [Number(pid), started]));
	const forced: number[] = [];
	let slept = 0;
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
		});
		return { ...result, forced, slept, files: readdirSync(dir).sort() };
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
		deepStrictEqual(done, { ended: [], left: [], forced: [], slept: 0, files: [] });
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
	{ file: "src/keeper/record.ts", anchor: "export async function endKeepers(" },
];
