import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as EngineInUse from "../../src/cli/engine-in-use.ts";
import { writeRegistry } from "../../src/runtime/slots.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the question whether an engine runs from the folder that setup is about to replace (bug 971).

export type Modules = typeof EngineInUse;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-engine-of-the-folder-counts-its-helpers-and-other-folders-do-not", run: (m) => {
		const home = mkdtempSync(join(tmpdir(), "zgw-engine-in-use-"));
		try {
			const paths = { omo: join(home, "omo"), omoCurrent: join(home, "omo/current") };
			for (const id of ["1.0.0", "1.0.0-old"]) mkdirSync(join(paths.omo, id), { recursive: true });
			symlinkSync("1.0.0", paths.omoCurrent);
			const line = (folder: string, file: string) => `  /opt/homebrew/bin/bun ${paths.omo}/${folder}/node_modules/${file} --mode rpc`;
			const listed = (...lines: string[]) => m.engineListed(["COMMAND", ...lines, "/sbin/launchd"].join("\n"), paths, "1.0.0");
			for (const file of ["@code-yeongyu/senpi/dist/bundle/cli.js", "omo-ai/bin/omo.js", ".bin/omo"]) {
				deepStrictEqual([listed(line("1.0.0", file)), listed(line("current", file)), listed(line("1.0.0-old", file))], [true, true, false], file);
			}
			strictEqual(m.engineListed(line("current", "omo-ai/bin/omo.js"), paths, "1.0.0-old"), false);
			strictEqual(listed(line("1.0.0", "omo-ai/plugin/runtime/lsp-daemon/dist/cli.js")), false);
			strictEqual(listed(`vim ${paths.omo}/1.0.0/node_modules/omo-ai/bin/omo.js`), false);
			strictEqual(listed(), false);
		} finally {
			rmSync(home, { recursive: true });
		}
	} },
	{ name: "on-windows-the-engine-that-answers-counts-only-for-the-folder-its-slot-runs-from", run: async (m) => {
		const home = mkdtempSync(join(tmpdir(), "zgw-engine-answers-"));
		try {
			const paths = { slotsFile: join(home, "slots.json"), omoCurrent: join(home, "current") };
			symlinkSync("1.0.0", paths.omoCurrent);
			const answers = (id: string, ...slots: string[]) => m.engineAnswers(paths, id, async () => slots.map((slot) => `engine (slot ${slot})`));
			// No slots yet: the one engine runs from the folder that the link names.
			deepStrictEqual([await answers("1.0.0", "a"), await answers("1.0.0"), await answers("0.9.0", "a")], [true, false, false]);
			const slot = (name: "a" | "b", state: "active" | "draining", engine: string | null) => ({ slot: name, state, port: 18182, version: "1", snapshot: null, engine, since: "" });
			writeRegistry(paths.slotsFile, { schema: 1, slots: [slot("a", "draining", "0.9.0"), slot("b", "active", null)] });
			deepStrictEqual([await answers("0.9.0", "a", "b"), await answers("0.9.0", "b"), await answers("1.0.0", "a"), await answers("1.0.0", "b")], [true, false, false, true]);
			strictEqual(await m.engineAnswers(paths, "0.8.0", async () => { throw new Error("no slot runs it, so nobody is asked"); }), false);
		} finally {
			rmSync(home, { recursive: true });
		}
	} },
	{ name: "an-engine-that-ends-between-two-looks-is-not-in-use-and-one-that-stays-is", run: async (m) => {
		const look = async (until: number) => {
			let looks = 0;
			const waits: number[] = [];
			const stays = await m.staysInUse(() => {
				// Bug 990: a question that never gives up would fill the list of waits without end.
				ok(looks < 1_000, "it looked without end");
				return ++looks < until;
			}, async (ms) => { waits.push(ms); });
			return [stays, looks, waits.length, new Set(waits).size <= 1];
		};
		deepStrictEqual(await look(1), [false, 1, 0, true]);
		deepStrictEqual(await look(3), [false, 3, 2, true]);
		deepStrictEqual(await look(m.LOOKS), [false, m.LOOKS, m.LOOKS - 1, true]);
		deepStrictEqual(await look(Infinity), [true, m.LOOKS, m.LOOKS - 1, true]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/engine-in-use.ts", anchor: "export async function staysInUse(" },
	{ file: "src/cli/engine-in-use.ts", anchor: "export function engineListed(" },
	{ file: "src/cli/engine-in-use.ts", anchor: "export async function engineAnswers(" },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "cli/engine-in-use.ts")) as Modules;
