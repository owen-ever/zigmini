import { test } from "bun:test";
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { heavySlotsDir } from "../../src/heavy-slots.ts";
import { processReader } from "../../src/runtime/tree-use.ts";
import { GUARDS, load, MEMORY_GUARDS, runScript, slotFolder, suites, within } from "./mutation-runner.guards.ts";

// The mutation guards also run here against the real runners as regression tests; the mutant run is test/mutation only.
const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`bug 121 mutation runner guard: ${guard.name}`, () => guard.run(modules), 30_000);
for (const guard of MEMORY_GUARDS) test.if(processReader() !== null)(`mutation runner guard: ${guard.name}`, () => guard.run(modules), 30_000);

/** Names in the real slot folder that belong to `pid`: its end record, wait marker or claim, or a slot folder it owns. */
function ownedBy(dir: string, names: readonly string[], pid: number): string[] {
	return names.filter((name) => new RegExp(`-${pid}(?:\\.json|\\.tmp)?$`).test(name)
		|| (!name.startsWith(".") && existsSync(join(dir, name, "pid")) && readFileSync(join(dir, name, "pid"), "utf8").trim() === String(pid)));
}

// Improvement 514 E: the gate runs these tests inside its test slot (ZGW_HEAVY_SLOT=test). The run script must still run
// in a slot of the guard tree's temp home, and the real slot folder must get nothing from it (read only: names before and after).
test("improvement 514 runner guards inside a test slot run in a temp slot folder and leave the real one alone", async () => {
	const real = heavySlotsDir({ HOME: process.env.HOME });
	const names = () => existsSync(real) ? readdirSync(real) : [];
	const before = new Set(names());
	const saved = process.env.ZGW_HEAVY_SLOT;
	process.env.ZGW_HEAVY_SLOT = "test";
	try {
		await within(async (t) => {
			const run = await runScript(modules, t, { ZGW_MUTATION_DIR: suites(t.root, ["pass"]) });
			strictEqual(run.code, 0, run.out);
			ok(readdirSync(slotFolder(t)).some((name) => name.endsWith(`-${run.pid}.json`)), "the run took no slot in its temp home");
			deepStrictEqual(ownedBy(real, names().filter((name) => !before.has(name)), run.pid), [], "the run wrote into the real slot folder");
		});
	} finally {
		if (saved === undefined) delete process.env.ZGW_HEAVY_SLOT;
		else process.env.ZGW_HEAVY_SLOT = saved;
	}
}, 60_000);
