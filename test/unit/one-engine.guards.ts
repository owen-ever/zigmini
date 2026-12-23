import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type * as OneEngineModule from "../fixtures/one-engine.ts";

// Mutation guard tests for bug 715 (one engine per test process). They take the module as a parameter so the mutation run can execute
// them against a mutated copy.

export type Modules = typeof OneEngineModule;
export const FILE = "test/fixtures/one-engine.ts";
export const PACKAGE = "@earendil-works/pi-agent-core";

const OWN_FILE = `/engines/5.1.79-zgw.23/node_modules/${PACKAGE}/dist/index.js`;
const own = { Agent: () => "agent", appendRecordWrites: () => "writes" };

/** The check with `registered` under the bare package name (null: nothing registered), and the specifiers it loaded. */
function check(m: Modules, registered: Record<string, unknown> | null) {
	const loaded: string[] = [];
	const run = m.engineCheck(OWN_FILE, async (specifier) => {
		loaded.push(specifier);
		if (specifier === OWN_FILE) return own;
		if (registered === null) throw new Error(`Cannot find package '${specifier}'`);
		return registered;
	});
	return { run, loaded };
}

const FOUND = { message: /^another_engine_in_test_process: this test registered the modules of another engine than 5\.1\.79-zgw\.23;/ };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the package of an omo is its real file, and there is none without an omo or without the package", run: (m) => {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-one-engine-")));
		try {
			const file = join(root, "tree/node_modules", PACKAGE, "dist/index.js");
			mkdirSync(dirname(file), { recursive: true });
			writeFileSync(file, "");
			symlinkSync(join(root, "tree"), join(root, "current"));
			strictEqual(m.packageOf(join(root, "current/node_modules/.bin/omo")), file);
			strictEqual(m.packageOf(join(root, "gone/node_modules/.bin/omo")), null);
			strictEqual(m.packageOf(undefined), null);
			strictEqual(m.packageOf(""), null);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	} },
	{ name: "a test passes when no engine or the engine under test registered its modules", run: async (m) => {
		const none = check(m, null);
		await none.run();
		deepStrictEqual(none.loaded, [PACKAGE]);
		const same = check(m, { ...own, more: 1 });
		await same.run();
		await same.run();
		deepStrictEqual(same.loaded, [PACKAGE, OWN_FILE, PACKAGE, OWN_FILE]);
	} },
	{ name: "the test that registered another engine fails, and the tests after it do not", run: async (m) => {
		for (const other of [{ Agent: own.Agent }, { ...own, Agent: () => "agent" }]) {
			const found = check(m, other);
			await rejects(found.run(), FOUND);
			await found.run();
			deepStrictEqual(found.loaded, [PACKAGE, OWN_FILE]);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = ["export function packageOf", "export function engineCheck"].map((anchor) => ({ file: FILE, anchor }));

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, FILE)) as Modules;
