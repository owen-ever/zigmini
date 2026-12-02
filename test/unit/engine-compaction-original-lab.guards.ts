/**
 * Bug 418: the lab of the 357 guards (test/fixtures/engine/compaction-original/lab.ts) also runs inside check-omo. check-omo
 * hands the unit suite its candidate in its own home (`<home>/omo/<build>`, the stock `<home>/omo/<pin>` beside it); the lab
 * used to refuse every engine path not naming zgw-contract-engine, so every 357 guard failed there. The lab must accept that
 * layout, refuse any engine that is not the pinned build, and write its guard folders only into the contract engine cache or
 * a private clone, never into an installed candidate. GUARDS run against the real lab (test/unit) and against mutated copies
 * (test/mutation/engine-compaction-original-lab.test.ts); BEHAVIOR_GUARDS load the real patched code from a check-omo layout.
 */
import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { engineBuildId } from "../../src/engine/build-id.ts";
import type * as EngineModule from "../fixtures/contract-engine.ts";
import type * as LabModule from "../fixtures/engine/compaction-original/lab.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

export const LAB = "test/fixtures/engine/compaction-original/lab.ts";
export const ROOTS_REGIONS: readonly MutationRegion[] = [{ file: LAB, anchor: "export function engineRoots" }];
export const WRITE_REGIONS: readonly MutationRegion[] = [{ file: LAB, anchor: "function cacheCandidate" }, { file: LAB, anchor: "export async function acquireLabEngine" }];

export interface Modules {
	readonly lab: typeof LabModule;
	readonly engine: typeof EngineModule;
	readonly build: string;
	readonly src: string;
	readonly root: string;
}

export async function load(src: string, root: string): Promise<Modules> {
	const engine = await import(join(root, "test/fixtures/contract-engine.ts")) as typeof EngineModule;
	const { version, manifestText } = engine.contractEngineInputs(root);
	if (manifestText === null) throw new Error(`lab_guard_manifest_missing:${version}`);
	const build = engineBuildId(version, (JSON.parse(manifestText) as { revision?: number }).revision);
	return { lab: await import(join(root, LAB)) as typeof LabModule, engine, build, src, root };
}

function layout(m: Modules, candidate = m.build, stock = true) {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw418-layout-")));
	const omo = join(home, "omo");
	const bin = join(omo, candidate, "node_modules/.bin/omo");
	mkdirSync(join(omo, candidate, "node_modules/.bin"), { recursive: true });
	writeFileSync(bin, "");
	if (stock) mkdirSync(join(omo, m.lab.PIN, "node_modules", m.lab.DIST), { recursive: true });
	// The cache variable keeps the contract engine cache of these guards inside the temp home.
	const env = { ZGW_OMO_BIN: bin, ZGW_CONTRACT_ENGINE_CACHE: join(home, "cache") };
	return { home, omo, candidate: join(omo, candidate), stock: join(omo, m.lab.PIN), env, clean: () => removeOwnedTemp(home) };
}

function recordingClone() {
	const calls: { temp: string; source: string }[] = [];
	return { calls, clone: async (temp: string, source: string) => {
		calls.push({ temp, source });
		const copy = join(temp, "engine");
		mkdirSync(copy);
		return copy;
	} };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a check-omo layout gives its candidate and the stock beside it", run(m) {
		const f = layout(m);
		try {
			deepStrictEqual(m.lab.engineRoots(f.env), { stock: f.stock, candidate: f.candidate });
		} finally { f.clean(); }
	} },
	{ name: "a candidate reached through a link resolves to the pinned build it points at", run(m) {
		const f = layout(m);
		try {
			symlinkSync(m.build, join(f.omo, "current"));
			deepStrictEqual(m.lab.engineRoots({ ...f.env, ZGW_OMO_BIN: join(f.omo, "current/node_modules/.bin/omo") }), { stock: f.stock, candidate: f.candidate });
		} finally { f.clean(); }
	} },
	{ name: "an engine that is not the pinned build is refused", run(m) {
		for (const name of [m.lab.PIN, `${m.build}-old`]) {
			const f = layout(m, name);
			try {
				throws(() => m.lab.engineRoots(f.env), new RegExp(`^Error: compaction_original_lab_candidate_not_pinned_build:${name.replaceAll(".", "\\.")}$`));
			} finally { f.clean(); }
		}
	} },
	{ name: "a candidate without the stock beside it is refused", run(m) {
		const f = layout(m, m.build, false);
		try {
			throws(() => m.lab.engineRoots(f.env), /^Error: compaction_original_lab_stock_missing$/);
		} finally { f.clean(); }
	} },
	{ name: "the built contract engine cache is written in place and never cloned", async run(m) {
		const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw418-cache-")));
		try {
			const env = { ZGW_CONTRACT_ENGINE_CACHE: join(home, "cache") };
			const omo = join(m.engine.contractEngineDir(env, m.engine.contractEngineInputs(m.root)), "omo");
			mkdirSync(join(omo, m.build, "node_modules/.bin"), { recursive: true });
			writeFileSync(join(omo, m.build, "node_modules/.bin/omo"), "");
			mkdirSync(join(omo, m.lab.PIN, "node_modules", m.lab.DIST), { recursive: true });
			const { calls, clone } = recordingClone();
			// Both ways the suites reach the cache: no ZGW_OMO_BIN, and ZGW_OMO_BIN set to the built cache (test-split, mutation-run).
			for (const reach of [env, { ...env, ZGW_OMO_BIN: join(omo, m.build, "node_modules/.bin/omo") }]) {
				const engine = await m.lab.acquireLabEngine(reach, clone);
				strictEqual(engine.root, join(omo, m.build));
				engine.release();
				ok(existsSync(join(omo, m.build, "node_modules/.bin/omo")));
			}
			deepStrictEqual(calls, []);
		} finally { removeOwnedTemp(home); }
	} },
	{ name: "any other engine under test is cloned, shared by concurrent loads, removed by the last release and never written", async run(m) {
		const f = layout(m);
		try {
			const before = readdirSync(f.candidate);
			const { calls, clone } = recordingClone();
			const [first, second] = await Promise.all([m.lab.acquireLabEngine(f.env, clone), m.lab.acquireLabEngine(f.env, clone)]);
			strictEqual(calls.length, 1);
			const { temp, source } = calls[0]!;
			strictEqual(source, f.candidate);
			strictEqual(first.root, join(temp, "engine"));
			strictEqual(second.root, first.root);
			ok(basename(temp).startsWith("zgw357-lab-"), temp);
			ok(!first.root.startsWith(`${f.home}/`), first.root);
			first.release();
			first.release();
			ok(existsSync(first.root), "a repeated release of one use must not end the other use");
			second.release();
			strictEqual(existsSync(temp), false);
			const again = await m.lab.acquireLabEngine(f.env, clone);
			strictEqual(calls.length, 2);
			again.release();
			strictEqual(existsSync(calls[1]!.temp), false);
			deepStrictEqual(readdirSync(f.candidate), before);
		} finally { f.clean(); }
	} },
	{ name: "a failed clone leaves no temp folder", async run(m) {
		const f = layout(m);
		try {
			let temp = "";
			await rejects(m.lab.acquireLabEngine(f.env, async (made) => { temp = made; throw new Error("clone_failed"); }), /^Error: clone_failed$/);
			strictEqual(existsSync(temp), false);
		} finally { f.clean(); }
	} },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the lab runs the patched code from a check-omo layout and writes nothing into its candidate", async run(m) {
		// Given a check-omo layout of the real engine under test: an APFS clone of the candidate and its stock beside it.
		const { stock, candidate } = m.lab.engineRoots();
		const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw418-checkomo-")));
		try {
			const omo = join(home, "omo");
			mkdirSync(omo);
			const copy = Bun.spawnSync(["cp", "-cR", candidate, join(omo, m.build)]);
			strictEqual(copy.exitCode, 0, copy.stderr.toString());
			symlinkSync(stock, join(omo, m.lab.PIN));
			const env = { ...process.env, ZGW_OMO_BIN: join(omo, m.build, "node_modules/.bin/omo") };
			const dist = join(omo, m.build, "node_modules", m.lab.DIST);
			const before = readdirSync(dist).sort();
			// When the lab loads the 357 patch on that engine, then every placed module imports from the lab's clone,
			// and the candidate check-omo would accept keeps exactly its files.
			const lab = await m.lab.loadLab(m.src, m.root, [], [m.lab.PATCH], env);
			const placed = lab.changed.filter((path) => path.endsWith(".js"));
			const clone = lab.path(placed[0] ?? "").split("/node_modules/")[0]!;
			try {
				ok(placed.length > 0);
				ok(basename(dirname(clone)).startsWith("zgw357-lab-"), clone);
				for (const path of placed) {
					ok(lab.path(path).startsWith(join(clone, "node_modules", m.lab.DIST)), lab.path(path));
					await import(lab.path(path));
				}
				deepStrictEqual(readdirSync(dist).sort(), before);
			} finally { lab.cleanup(); }
			strictEqual(existsSync(dirname(clone)), false);
		} finally { removeOwnedTemp(home); }
	} },
];
