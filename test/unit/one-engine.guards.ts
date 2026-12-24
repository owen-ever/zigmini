import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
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

/** Loaded modules at `files` that export the functions of `exports` under the short names of a bundle. */
const loadedFrom = (files: readonly string[], exports: Record<string, unknown> | null) =>
	Object.fromEntries(files.map((file) => [file, { exports: { version: "1", ...(exports === null ? {} : { t: Object.values(exports)[0] }) } }]));

/** The check with `registered` under the bare package name (null: nothing registered) the files it
 * comes from, and files of engines that were loaded beside it; and the specifiers it loaded. */
function check(m: Modules, registered: Record<string, unknown> | null, files: readonly string[] = [], beside: readonly string[] = []) {
	const loaded: string[] = [];
	const run = m.engineCheck(OWN_FILE, async (specifier) => {
		loaded.push(specifier);
		if (specifier === OWN_FILE) return own;
		if (registered === null) throw new Error(`Cannot find package '${specifier}'`);
		return registered;
	}, () => ({ ...loadedFrom(beside, { Agent: () => "agent of a copy" }), ...loadedFrom(files, registered) }));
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
	{ name: "a bundled engine registers modules of its own files: the engine under test passes, also from its copy in an agent folder, and another one fails", run: async (m) => {
		const chunk = (core: string) => `${core}/dist/bundle/chunks/chunk-A.js`;
		const core = "/engines/5.1.79-zgw.23/node_modules/@code-yeongyu/senpi";
		const copy = realpathSync(mkdtempSync(join(tmpdir(), "zgw-one-engine-")));
		try {
			writeFileSync(join(copy, "runtime-snapshot.json"), JSON.stringify({ buildId: "b", installPackageDir: core }));
			const bundled = { Agent: () => "the bundle's agent" };
			await check(m, bundled, [chunk(core), "/repo/test/a.ts"]).run();
			await check(m, bundled, [chunk(copy)]).run();
			const other = "/engines/5.1.200/node_modules/@code-yeongyu/senpi";
			await rejects(check(m, bundled, [chunk(other)]).run(), FOUND);
			await rejects(check(m, bundled, [chunk(copy), chunk(other)]).run(), FOUND);
			// A test may load a changed copy of an engine from its own folder. That says nothing until the copy registers its packages.
			const clone = "/tmp/zgw-compaction-policy-A/node_modules/@code-yeongyu/senpi";
			await check(m, bundled, [chunk(core)], [chunk(clone), "/repo/dist/bundle.js"]).run();
			await rejects(check(m, bundled, [chunk(clone)], [chunk(core)]).run(), FOUND);
			// A loaded file may export nothing: it owns nothing, and the check does not fail on it.
			deepStrictEqual(m.bundleOwners(bundled, { [chunk(core)]: { exports: null }, [chunk(other)]: undefined }), new Set());
		} finally {
			rmSync(copy, { recursive: true, force: true });
		}
	} },
	{ name: "a copy whose folder the test removed is still known by its name: the engine under test passes, another one fails", run: async (m) => {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-one-engine-")));
		try {
			const install = (name: string) => {
				const core = join(root, name, "node_modules/@code-yeongyu/senpi");
				mkdirSync(core, { recursive: true });
				return core;
			};
			// The engine under test is reached through a link, as a contract engine is; the copy is named after the real folder.
			const real = install("5.1.79-zgw.23.gen"), other = install("5.1.200");
			symlinkSync(join(root, "5.1.79-zgw.23.gen"), join(root, "5.1.79-zgw.23"));
			const file = join(root, "5.1.79-zgw.23/node_modules/@earendil-works/pi-agent-core/dist/index.js");
			const gone = (core: string) => join(root, "agent/runtime", `c8e150ff3d4f108d-${createHash("sha256").update(core).digest("hex").slice(0, 12)}`, "dist/bundle/chunks/chunk-A.js");
			const bundled = { Agent: () => "the bundle's agent" };
			const run = (loaded: string) => m.engineCheck(file, async (name) => name === PACKAGE ? bundled : own, () => loadedFrom([loaded], bundled))();
			await run(gone(real));
			await rejects(run(gone(other)), FOUND);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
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

export const MUTATION_REGIONS: readonly MutationRegion[] = ["export function packageOf", "export function bundleOwners", "export function bundledCores", "export function copyOf", "export function engineCheck"].map((anchor) => ({ file: FILE, anchor }));

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, FILE)) as Modules;
