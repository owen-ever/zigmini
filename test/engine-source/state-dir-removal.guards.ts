import { deepStrictEqual, notStrictEqual, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 766, the state-dir-removal patch. A watch that ends while its session is restored is cleaned up from two places at once.
// Bun refuses one of two removals of the same folder with EPERM now and then (13 of 60 runs). The restore did not catch it, so
// the shutdown that waits for the restore stopped halfway: its background commands were neither handed over nor ended.
export const PATCH = patchFile("senpi", "state-dir-removal");
const FILE = "packages/coding-agent/src/core/extensions/builtin/terminal/monitor-state-dir.ts";

export interface Modules {
	readonly remove: (terminalDir: string, monitorId: string) => Promise<void>;
	readonly dirOf: (terminalDir: string, monitorId: string) => string;
}
export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const placed = (await importPlaced(await patchedSource(src, root, "senpi", "state-dir-removal", options), [FILE]))[FILE]!;
	return { remove: placed.removeMonitorStateDir as Modules["remove"], dirOf: placed.monitorStateDir as Modules["dirOf"] };
}

/** A terminal folder; `make` creates the state folder of a monitor with a file in it. */
async function inTemp(m: Modules, run: (dir: string, make: (id: string) => string) => Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-state-dir-")));
	const make = (id: string) => { const folder = m.dirOf(dir, id); mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, "base"), "x"); return folder; };
	try { await run(dir, make); } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** `count` removals of a folder that cannot be removed are asked for at once: each one fails, and one after that removes it. */
const refused = (count: number) => (m: Modules) => inTemp(m, async (dir, make) => {
	const folder = make("mon_a"), parent = dirname(folder);
	chmodSync(parent, 0o500);
	try {
		const answers = await Promise.allSettled(Array.from({ length: count }, () => m.remove(dir, "mon_a")));
		deepStrictEqual(answers.map(({ status }) => status), Array.from({ length: count }, () => "rejected"));
	} finally { chmodSync(parent, 0o700); }
	await m.remove(dir, "mon_a");
	strictEqual(existsSync(folder), false);
});

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a removal asked for while one of the same folder runs is that one",
		run: (m) => inTemp(m, async (dir, make) => {
			const folder = make("mon_a"), first = m.remove(dir, "mon_a"), second = m.remove(dir, "mon_a");
			const same = first === second;
			await Promise.allSettled([first, second]);
			deepStrictEqual([same, existsSync(folder)], [true, false]);
		}),
	},
];

/** Asked of the patched engine only. Without the patch the two removals race, which is bug 766 itself: now and then one of them succeeds. */
export const SHARED_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a removal that fails says so to everyone who waits for it, and the next one tries again", run: refused(2) },
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a folder that is there again after a removal is removed again, and one that is not there is no error",
		run: (m) => inTemp(m, async (dir, make) => {
			for (let round = 0; round < 2; round += 1) {
				const folder = make("mon_a");
				await m.remove(dir, "mon_a");
				strictEqual(existsSync(folder), false);
			}
			await m.remove(dir, "mon_a");
		}),
	},
	{
		name: "the folders of two monitors are removed each on its own",
		run: (m) => inTemp(m, async (dir, make) => {
			const folders = [make("mon_a"), make("mon_b")], a = m.remove(dir, "mon_a"), b = m.remove(dir, "mon_b");
			notStrictEqual(a, b);
			await Promise.all([a, b]);
			deepStrictEqual(folders.map((folder) => existsSync(folder)), [false, false]);
		}),
	},
	{ name: "a removal that fails says so, and the next one tries again", run: refused(1) },
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...SHARED_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+	const dir = monitorStateDir(terminalDir, monitorId);", lines: 6 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "join-dropped", pattern: /if \(running !== undefined\) return running;/g, replace: () => "" },
	{ name: "not-remembered", pattern: /removals\.set\(dir, removal\)/g, replace: () => "void 0" },
	{ name: "never-forgotten", pattern: /\.finally\(\(\) => removals\.delete\(dir\)\)/g, replace: () => "" },
	{ name: "one-key-for-all", pattern: /monitorStateDir\(terminalDir, monitorId\)/g, replace: () => 'monitorStateDir(terminalDir, "mon_a")' },
];
