import { deepStrictEqual, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import type { PatchManifest } from "../../src/engine/install.ts";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as EngineModule from "../fixtures/contract-engine.ts";
import type * as SplitModule from "../../scripts/test-split.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 310 guards: where the contract suite's OMO is built and when test-split builds it. The same guards run against
// the real modules (test/unit) and against mutated copies (test/mutation/contract-engine.test.ts).

const ENGINE = "test/fixtures/contract-engine.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: ENGINE, anchor: "export function contractEngineInputs" },
	{ file: ENGINE, anchor: "export function darwinUserCacheDir" },
	{ file: ENGINE, anchor: "export function defaultCacheRoot" },
	{ file: ENGINE, anchor: "export function contractEngineDir" },
	{ file: ENGINE, anchor: "export function contractEngineOmo" },
	{ file: ENGINE, anchor: "export function contractEngineRoot" },
	{ file: "scripts/test-split.ts", anchor: "export function needsContractEngine" },
	{ file: ENGINE, anchor: "export function inventoryOf" },
	{ file: ENGINE, anchor: "export function contractEngineReady" },
	{ file: ENGINE, anchor: "function processAlive" },
	{ file: ENGINE, anchor: "function lockOwnerAlive" },
	{ file: ENGINE, anchor: "function link(" },
	{ file: ENGINE, anchor: "export function acquireEngineLock" },
	{ file: ENGINE, anchor: "export async function withEngineLock" },
	{ file: ENGINE, anchor: "export async function ensureContractEngine" },
	{ file: ENGINE, anchor: "async function buildGeneration" },
	{ file: ENGINE, anchor: "function publish" },
	{ file: ENGINE, anchor: "function retire" },
	{ file: ENGINE, anchor: "function idleMs" },
	{ file: ENGINE, anchor: "function builderAlive" },
	{ file: ENGINE, anchor: "export function pruneContractEngines" },
	{ file: ENGINE, anchor: "function pruneCache" },
	{ file: ENGINE, anchor: "export function isolationBaseManifest" },
	{ file: ENGINE, anchor: "export function isolationBaseRoot" },
];

export interface Modules {
	readonly engine: typeof EngineModule;
	readonly split: typeof SplitModule;
}

export const load = async (_src: string, root: string): Promise<Modules> => ({
	engine: await import(join(root, ENGINE)) as Modules["engine"],
	split: await import(join(root, "scripts/test-split.ts")) as Modules["split"],
});

function repo(version: string, manifest: string | null): string {
	const root = mkdtempSync(join(tmpdir(), "zgw-contract-engine-guard-"));
	mkdirSync(join(root, "src/engine"), { recursive: true });
	mkdirSync(join(root, "host/omo-check/patches"), { recursive: true });
	writeFileSync(join(root, "src/engine/compat.json"), JSON.stringify({ omo: version }));
	if (manifest !== null) writeFileSync(join(root, `host/omo-check/patches/omo-${version}-gateway-port.manifest.json`), manifest);
	return root;
}

function inputs(m: Modules, version: string, manifest: string | null): EngineModule.ContractEngineInputs {
	const root = repo(version, manifest);
	try {
		return m.engine.contractEngineInputs(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

const SHA_OF_ABC = "ba7816bf8f01cfea";

// Bug 449: engine caches built by ensureContractEngine with a fake build in an owned temp root (never the shared cache).
const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
const FILE = "node_modules/pkg/a.js";
const SDK = "node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude";
const MANIFEST = { revision: 2, patchRoot: "node_modules", patches: ["p.patch"], files: [{ path: FILE, originalSha256: sha("old\n"), patchedSha256: sha("new\n") }] };
const DAY = 24 * 60 * 60 * 1000;

interface Cache {
	readonly root: string;
	readonly dir: string;
	builds: number;
	readonly build: (omoDir: string) => Promise<void>;
}

function cache(): Cache {
	const root = mkdtempSync(join(tmpdir(), "zgw-contract-engine-cache-"));
	const state: Cache = {
		root, dir: join(root, "1.0.0-k"), builds: 0,
		build: async (omoDir) => {
			state.builds += 1;
			for (const [tree, text] of [["1.0.0", "old\n"], ["1.0.0-zgw.2", "new\n"]] as const) {
				for (const [path, body] of [[FILE, text], [SDK, "binary"]] as const) {
					mkdirSync(dirname(join(omoDir, tree, path)), { recursive: true });
					writeFileSync(join(omoDir, tree, path), body);
				}
			}
		},
	};
	return state;
}

async function withCache(run: (c: Cache) => Promise<void> | void): Promise<void> {
	const c = cache();
	try {
		await run(c);
	} finally {
		rmSync(c.root, { recursive: true, force: true });
	}
}

const generations = (c: Cache) => readdirSync(c.root).filter((name) => name.startsWith("1.0.0-k.gen-")).sort();
const old = (path: string, ms: number) => utimesSync(path, new Date(Date.now() - ms), new Date(Date.now() - ms));

async function deadPid(): Promise<number> {
	const child = Bun.spawn([process.execPath, "-e", ""], { stdio: ["ignore", "ignore", "ignore"] });
	await child.exited;
	return child.pid;
}

function generation(root: string, name: string, marks: Record<string, number>): string {
	const folder = join(root, name);
	mkdirSync(join(folder, "omo"), { recursive: true });
	for (const [mark, ageMs] of Object.entries(marks)) {
		writeFileSync(join(folder, mark), "x");
		old(join(folder, mark), ageMs);
	}
	return folder;
}

// Agent isolation todo 30: the base of a shipped manifest that carries the agent isolation patches, from in-memory fixtures.
const ISO_BASE = { upstream: { omo: "2.0.0" }, revision: 4, patchRoot: "node_modules", patches: ["a.patch", "b.patch"],
	files: [{ path: "node_modules/x.js", originalSha256: sha("x0"), patchedSha256: sha("x1") }] };
const ISO_CANDIDATE = { revision: 5, patchRoot: "node_modules", patches: ["c.patch"],
	files: [{ path: "node_modules/x.js", originalSha256: sha("x1"), patchedSha256: sha("x2") }, { path: "node_modules/y.js", originalSha256: sha("y0"), patchedSha256: sha("y1") }] };
const ISO_SHIPPED = { revision: 5, patchRoot: "node_modules", patches: ["a.patch", "b.patch", "c.patch"],
	files: [{ path: "node_modules/x.js", originalSha256: sha("x0"), patchedSha256: sha("x2") }, { path: "node_modules/y.js", originalSha256: sha("y0"), patchedSha256: sha("y1") }] };
const isoRead = (base: unknown = ISO_BASE, candidate: unknown = ISO_CANDIDATE) =>
	(path: string) => JSON.stringify(path.endsWith("agent-isolation-baseline.manifest.json") ? base : candidate);
const SHIPPED_TEXT = readFileSync(join(import.meta.dir, "../../host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json"), "utf8");

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "todo 30: a shipped manifest that is exactly the isolation base patches then the candidate patches gets that base; any other gets none", run: (m) => {
		const shipped = ISO_SHIPPED as unknown as PatchManifest;
		deepStrictEqual(m.engine.isolationBaseManifest("2.0.0", shipped, isoRead()), ISO_BASE);
		strictEqual(m.engine.isolationBaseManifest("2.0.1", shipped, isoRead()), null);
		strictEqual(m.engine.isolationBaseManifest("2.0.0", null, isoRead()), null);
		for (const patches of [["a.patch", "b.patch"], ["a.patch", "c.patch", "b.patch"], ["a.patch", "b.patch", "c.patch", "d.patch"]]) {
			strictEqual(m.engine.isolationBaseManifest("2.0.0", { ...shipped, patches }, isoRead()), null, patches.join(","));
		}
	} },
	{ name: "todo 30: the same patch list with other hashes, other files or the base's own revision is refused by name", run: (m) => {
		const shipped = ISO_SHIPPED as unknown as PatchManifest;
		const refused = (manifest: unknown, label: string, read = isoRead()) =>
			throws(() => m.engine.isolationBaseManifest("2.0.0", manifest as PatchManifest, read), /^Error: contract_engine_isolation_base_mismatch:/, label);
		const [x, y] = ISO_SHIPPED.files;
		refused({ ...shipped, files: [{ ...x, patchedSha256: sha("x1") }, y] }, "patched hash of a candidate file");
		refused({ ...shipped, files: [{ ...x, originalSha256: sha("x9") }, y] }, "original hash of a base file");
		refused({ ...shipped, files: [x] }, "a missing file");
		refused({ ...shipped, files: [x, y, { path: "node_modules/z.js", originalSha256: sha("z0"), patchedSha256: sha("z1") }] }, "an extra file");
		refused({ ...shipped, revision: 4 }, "the base revision");
		refused(shipped, "a candidate whose original is not the base's patched", isoRead(ISO_BASE, { ...ISO_CANDIDATE, files: [{ ...ISO_CANDIDATE.files[0]!, originalSha256: sha("x0") }, ISO_CANDIDATE.files[1]] }));
		deepStrictEqual(m.engine.isolationBaseManifest("2.0.0", shipped, isoRead())?.revision, 4);
	} },
	{ name: "todo 30: the isolation base root is AGENT_TOOL_ENGINE_SOURCE, else the base built next to the engine under test, else that engine", run: (m) => {
		const omo = "/engines/omo/5.1.79-zgw.15/node_modules/.bin/omo";
		const shipped = { version: "5.1.79", manifestText: SHIPPED_TEXT };
		const revision = (JSON.parse(readFileSync(join(import.meta.dir, "../fixtures/agent-isolation-baseline.manifest.json"), "utf8")) as { revision: number }).revision;
		const base = `/engines/omo/5.1.79-zgw.${revision}`;
		strictEqual(m.engine.isolationBaseRoot({ AGENT_TOOL_ENGINE_SOURCE: "/own", ZGW_OMO_BIN: omo }, shipped, () => false), "/own");
		strictEqual(m.engine.isolationBaseRoot({ ZGW_OMO_BIN: omo }, shipped, (path) => path === `${base}/node_modules`), base);
		throws(() => m.engine.isolationBaseRoot({ ZGW_OMO_BIN: omo }, shipped, () => false), /^Error: isolation_base_engine_missing: /);
		strictEqual(m.engine.isolationBaseRoot({ ZGW_OMO_BIN: omo }, { version: "5.1.79", manifestText: null }, () => true), "/engines/omo/5.1.79-zgw.15");
	} },
	{ name: "todo 30: a cache with an isolation base is finished only when the base build keeps the base's patched hashes too", run: (m) => withCache(async (c) => {
		const base = { revision: 3, patchRoot: "node_modules", patches: ["p0.patch"], files: [{ path: FILE, originalSha256: sha("old\n"), patchedSha256: sha("base\n") }] };
		await m.engine.ensureContractEngine(c.dir, "1.0.0", MANIFEST, c.build);
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", MANIFEST, null), true);
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", MANIFEST, base), false);
		mkdirSync(dirname(join(c.dir, "omo/1.0.0-zgw.3", FILE)), { recursive: true });
		writeFileSync(join(c.dir, "omo/1.0.0-zgw.3", FILE), "base\n");
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", MANIFEST, base), true);
		writeFileSync(join(c.dir, "omo/1.0.0-zgw.3", FILE), "changed\n");
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", MANIFEST, base), false);
	}) },
	{ name: "reads the compat version and its manifest text", run: (m) => {
		deepStrictEqual(inputs(m, "9.8.7", "abc"), { version: "9.8.7", manifestText: "abc" });
		deepStrictEqual(inputs(m, "9.8.7", null), { version: "9.8.7", manifestText: null });
	} },
	{ name: "bug 449: the default cache root is the macOS user cache folder, elsewhere the OS temp dir", run: (m) => {
		strictEqual(m.engine.defaultCacheRoot("darwin", () => "/C", () => "/t"), "/C");
		strictEqual(m.engine.defaultCacheRoot("linux", () => { throw new Error("getconf_called"); }, () => "/t"), "/t");
	} },
	{ name: "bug 449: the macOS user cache folder comes from getconf, and a failed or empty answer is an error", run: (m) => {
		strictEqual(m.engine.darwinUserCacheDir(["printf", " /C/\n"]), "/C/");
		for (const command of [["false"], ["true"]]) {
			let message = "";
			try { m.engine.darwinUserCacheDir(command); } catch (error) { message = error instanceof Error ? error.message : String(error); }
			strictEqual(message.startsWith("contract_engine_cache_dir_unknown"), true);
		}
	} },
	{ name: "keys the cache by version and manifest hash under the default root", run: (m) => {
		const root = join(m.engine.defaultCacheRoot(), "zgw-contract-engine");
		strictEqual(m.engine.contractEngineDir({}, { version: "1.2.3", manifestText: "abc" }), join(root, `1.2.3-${SHA_OF_ABC}`));
		strictEqual(m.engine.contractEngineDir({ ZGW_CONTRACT_ENGINE_CACHE: "" }, { version: "1.2.3", manifestText: null }), join(root, "1.2.3-stock"));
	} },
	{ name: "an explicit cache folder wins over the default root", run: (m) =>
		strictEqual(m.engine.contractEngineDir({ ZGW_CONTRACT_ENGINE_CACHE: "/c" }, { version: "1.2.3", manifestText: "abc" }), `/c/1.2.3-${SHA_OF_ABC}`) },
	// Bug 339: unit files (attachment-api, harness-mcp-isolation, agent-collaboration-gaps-*) start the contract harness too.
	{ name: "test-split builds the engine for every suite without ZGW_OMO_BIN", run: (m) => {
		strictEqual(m.split.needsContractEngine({}), true);
		strictEqual(m.split.needsContractEngine({ ZGW_OMO_BIN: "" }), true);
		strictEqual(m.split.needsContractEngine({ ZGW_OMO_BIN: "/x/omo" }), false);
	} },
	// Bug 339: the harness OMO is ZGW_OMO_BIN, else the built contract engine; never an old home path or a bare `omo`.
	{ name: "an explicit ZGW_OMO_BIN wins without looking at the cache", run: (m) =>
		strictEqual(m.engine.contractEngineOmo({ ZGW_OMO_BIN: "/x/omo" }, { version: "1.2.3", manifestText: null }, () => false), "/x/omo") },
	{ name: "uses the built patched or stock engine of the cache", run: (m) => {
		const seen: string[] = [];
		const exists = (path: string) => { seen.push(path); return true; };
		strictEqual(m.engine.contractEngineOmo({ ZGW_CONTRACT_ENGINE_CACHE: "/c" }, { version: "1.2.3", manifestText: "{\"revision\":3}" }, exists),
			`/c/1.2.3-${sha("{\"revision\":3}").slice(0, 16)}/omo/1.2.3-zgw.3/node_modules/.bin/omo`);
		strictEqual(m.engine.contractEngineOmo({ ZGW_CONTRACT_ENGINE_CACHE: "/c" }, { version: "1.2.3", manifestText: "{}" }, exists).includes("/omo/1.2.3-zgw/node_modules/.bin/omo"), true);
		strictEqual(m.engine.contractEngineOmo({ ZGW_CONTRACT_ENGINE_CACHE: "/c" }, { version: "1.2.3", manifestText: null }, exists), "/c/1.2.3-stock/omo/1.2.3/node_modules/.bin/omo");
		deepStrictEqual(seen.length, 3);
	} },
	{ name: "a missing engine fails with a visible cause instead of a bare omo", run: (m) => {
		let message = "";
		try { m.engine.contractEngineOmo({ ZGW_CONTRACT_ENGINE_CACHE: "/c" }, { version: "1.2.3", manifestText: null }, () => false); }
		catch (error) { message = error instanceof Error ? error.message : String(error); }
		strictEqual(message.startsWith("omo_under_test_missing"), true);
		strictEqual(message.includes("/c/1.2.3-stock/omo/1.2.3/node_modules/.bin/omo"), true);
	} },
	// Bug 471: the agent tool contracts clone this tree; it used to be an engine installed in the production home.
	{ name: "bug 471: the engine tree is the folder of ZGW_OMO_BIN, else of the cache's built engine", run: (m) => {
		strictEqual(m.engine.contractEngineRoot({ ZGW_OMO_BIN: "/x/tree/node_modules/.bin/omo" }, { version: "1.2.3", manifestText: null }, () => false), "/x/tree");
		strictEqual(m.engine.contractEngineRoot({ ZGW_CONTRACT_ENGINE_CACHE: "/c" }, { version: "1.2.3", manifestText: "{\"revision\":3}" }, () => true),
			`/c/1.2.3-${sha("{\"revision\":3}").slice(0, 16)}/omo/1.2.3-zgw.3`);
	} },
	{ name: "bug 471: a missing engine tree fails with the cause instead of another path", run: (m) => {
		let message = "";
		try { m.engine.contractEngineRoot({ ZGW_CONTRACT_ENGINE_CACHE: "/c" }, { version: "1.2.3", manifestText: null }, () => false); }
		catch (error) { message = error instanceof Error ? error.message : String(error); }
		strictEqual(message.startsWith("omo_under_test_missing"), true);
	} },
	{ name: "bug 449: the inventory lists every regular file, in nested folders, not folders or links", run: (m) => withCache((c) => {
		mkdirSync(join(c.root, "t/sub/deep"), { recursive: true });
		mkdirSync(join(c.root, "t/empty"));
		writeFileSync(join(c.root, "t/a"), "abc");
		writeFileSync(join(c.root, "t/sub/deep/b"), "");
		symlinkSync("a", join(c.root, "t/link"));
		deepStrictEqual(m.engine.inventoryOf(join(c.root, "t")).sort(), ["a", "sub/deep/b"]);
	}) },
	{ name: "bug 449: an absent cache, or a tree without an inventory (the layout before bug 449), is not ready", run: (m) => withCache(async (c) => {
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", null), false);
		await c.build(join(c.dir, "omo"));
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", null), false);
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", MANIFEST), false);
	}) },
	{ name: "bug 449: a built cache is ready with and without a manifest", run: (m) => withCache(async (c) => {
		await m.engine.ensureContractEngine(c.dir, "1.0.0", MANIFEST, c.build);
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", MANIFEST), true);
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", null), true);
	}) },
	{ name: "bug 449: a cache that lost any file, as the OS temp cleaner deletes them, is not ready", run: (m) => withCache(async (c) => {
		await m.engine.ensureContractEngine(c.dir, "1.0.0", MANIFEST, c.build);
		rmSync(join(c.dir, "omo/1.0.0-zgw.2", SDK));
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", MANIFEST), false);
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", null), false);
	}) },
	// The omo-ai launcher rewrites files of its engine at the first start (bin/lib/engine-prepare.js), so sizes may change.
	{ name: "bug 449: a rewritten cache file keeps the cache ready; a file turned into a folder, or a manifest file with another hash, does not", run: (m) => withCache(async (c) => {
		await m.engine.ensureContractEngine(c.dir, "1.0.0", MANIFEST, c.build);
		writeFileSync(join(c.dir, "omo/1.0.0", SDK), "binary, prepared by the launcher");
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", MANIFEST), true);
		rmSync(join(c.dir, "omo/1.0.0", SDK));
		mkdirSync(join(c.dir, "omo/1.0.0", SDK));
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", null), false);
		rmSync(join(c.dir, "omo/1.0.0", SDK), { recursive: true });
		writeFileSync(join(c.dir, "omo/1.0.0", SDK), "binary");
		writeFileSync(join(c.dir, "omo/1.0.0-zgw.2", FILE), "neW\n");
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", null), true);
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", MANIFEST), false);
		writeFileSync(join(c.dir, "omo/1.0.0-zgw.2", FILE), "new\n");
		writeFileSync(join(c.dir, "omo/1.0.0", FILE), "olD\n");
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", MANIFEST), false);
	}) },
	{ name: "bug 449: the cache is a link to a generation, built once and then reused with a last-used stamp", run: (m) => withCache(async (c) => {
		await m.engine.ensureContractEngine(c.dir, "1.0.0", MANIFEST, c.build);
		const [first] = generations(c);
		strictEqual(lstatSync(c.dir).isSymbolicLink(), true);
		strictEqual(readlinkSync(c.dir), first);
		strictEqual(existsSync(join(c.dir, "last-used")), true);
		await m.engine.ensureContractEngine(c.dir, "1.0.0", MANIFEST, c.build);
		strictEqual(c.builds, 1);
		deepStrictEqual(generations(c), [first]);
		strictEqual(existsSync(`${c.dir}.lock`), false);
	}) },
	{ name: "bug 449: a damaged cache is rebuilt in a new generation; the old one keeps its files and is retired", run: (m) => withCache(async (c) => {
		await m.engine.ensureContractEngine(c.dir, "1.0.0", MANIFEST, c.build);
		const [first] = generations(c);
		rmSync(join(c.dir, "omo/1.0.0", SDK));
		await m.engine.ensureContractEngine(c.dir, "1.0.0", MANIFEST, c.build);
		strictEqual(c.builds, 2);
		const second = generations(c).find((name) => name !== first)!;
		strictEqual(readlinkSync(c.dir), second);
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", MANIFEST), true);
		strictEqual(existsSync(join(c.root, first!, "omo/1.0.0-zgw.2", SDK)), true);
		strictEqual(existsSync(join(c.root, first!, "retired")), true);
		strictEqual(existsSync(join(c.root, second, "retired")), false);
	}) },
	{ name: "bug 449: a cache folder of the layout before bug 449 is moved aside, retired and replaced by a link", run: (m) => withCache(async (c) => {
		await c.build(join(c.dir, "omo"));
		await m.engine.ensureContractEngine(c.dir, "1.0.0", MANIFEST, c.build);
		strictEqual(lstatSync(c.dir).isSymbolicLink(), true);
		const legacy = generations(c).find((name) => name.startsWith("1.0.0-k.gen-legacy-"))!;
		strictEqual(existsSync(join(c.root, legacy, "omo/1.0.0", SDK)), true);
		strictEqual(existsSync(join(c.root, legacy, "retired")), true);
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", MANIFEST), true);
	}) },
	{ name: "bug 449: a failed build leaves no generation, keeps the old link and frees the lock", run: (m) => withCache(async (c) => {
		await m.engine.ensureContractEngine(c.dir, "1.0.0", null, c.build);
		const [first] = generations(c);
		rmSync(join(c.dir, "omo/1.0.0", FILE));
		await rejects(m.engine.ensureContractEngine(c.dir, "1.0.0", null, async () => { throw new Error("build_failed"); }), /build_failed/);
		deepStrictEqual(generations(c), [first]);
		strictEqual(readlinkSync(c.dir), first);
		strictEqual(existsSync(`${c.dir}.lock`), false);
	}) },
	{ name: "bug 449: two builders of one cache build it once; the waiter finds it finished", run: (m) => withCache(async (c) => {
		let open = () => {};
		const gate = new Promise<void>((resolve) => { open = resolve; });
		let waits = 0;
		const slow = async (omoDir: string) => { await gate; await c.build(omoDir); };
		const first = m.engine.ensureContractEngine(c.dir, "1.0.0", MANIFEST, slow);
		const second = m.engine.ensureContractEngine(c.dir, "1.0.0", MANIFEST, slow, async () => {
			waits += 1;
			open();
			await new Promise<void>((resolve) => setImmediate(resolve));
		});
		await Promise.all([first, second]);
		strictEqual(c.builds, 1);
		strictEqual(waits > 0, true);
		strictEqual(generations(c).length, 1);
	}) },
	{ name: "bug 449: a held lock refuses a second owner until it is freed, and gives up at the wait limit", run: (m) => withCache(async (c) => {
		const lock = join(c.root, "k.lock");
		strictEqual(m.engine.acquireEngineLock(lock), true);
		strictEqual(m.engine.acquireEngineLock(lock), false);
		let ran = false;
		await rejects(m.engine.withEngineLock(lock, async () => { ran = true; }, async () => {}, 0), /contract_engine_lock_timeout/);
		strictEqual(ran, false);
		rmSync(lock);
		strictEqual(await m.engine.withEngineLock(lock, async () => "ran", async () => {}, 0), "ran");
		strictEqual(existsSync(lock), false);
		deepStrictEqual(readdirSync(c.root), []);
	}) },
	{ name: "bug 449: the lock of a process that is gone is taken over", run: (m) => withCache(async (c) => {
		const lock = join(c.root, "k.lock");
		writeFileSync(lock, String(await deadPid()));
		strictEqual(m.engine.acquireEngineLock(lock), true);
		strictEqual(m.engine.acquireEngineLock(lock), false);
	}) },
	{ name: "bug 449: the lock of a live process of another user is kept, and an unreadable lock is an error", run: (m) => withCache((c) => {
		const lock = join(c.root, "k.lock");
		writeFileSync(lock, "1");
		strictEqual(m.engine.acquireEngineLock(lock), false);
		rmSync(lock);
		mkdirSync(lock);
		let code = "";
		try { m.engine.acquireEngineLock(lock); } catch (error) { code = String((error as NodeJS.ErrnoException).code); }
		strictEqual(code, "EISDIR");
	}) },
	// Work 63902443 (bug 607 sweep): a lock that is there for link() but gone for the read (its owner just freed it) counts
	// as held, so this try gives up and the wait loop tries again. A dangling symlink is such a lock in one process.
	{ name: "bug 449: a lock that exists but cannot be read for ENOENT counts as held and is left in place", run: (m) => withCache((c) => {
		const lock = join(c.root, "k.lock");
		symlinkSync(join(c.root, "gone"), lock);
		strictEqual(m.engine.acquireEngineLock(lock), false);
		strictEqual(lstatSync(lock).isSymbolicLink(), true);
		deepStrictEqual(readdirSync(c.root), ["k.lock"]);
	}) },
	{ name: "bug 449: pruning removes old retired, unlinked and abandoned generations and keeps the rest", run: (m) => withCache(async (c) => {
		await m.engine.ensureContractEngine(c.dir, "1.0.0", null, c.build);
		const [current] = generations(c);
		old(join(c.dir, "inventory.json"), 10 * DAY);
		const retiredLong = generation(c.root, "1.0.0-k.gen-a", { "inventory.json": 10 * DAY, retired: 4 * DAY });
		const retiredNow = generation(c.root, "1.0.0-k.gen-b", { "inventory.json": 10 * DAY, retired: DAY });
		const usedNow = generation(c.root, "1.0.0-k.gen-c", { "inventory.json": 10 * DAY, "last-used": DAY });
		const deadBuild = generation(c.root, "1.0.0-k.gen-d", {});
		writeFileSync(join(deadBuild, "builder"), String(await deadPid()));
		const liveBuild = generation(c.root, "1.0.0-k.gen-e", {});
		writeFileSync(join(liveBuild, "builder"), String(process.pid));
		const noBuilder = generation(c.root, "1.0.0-k.gen-f", {});
		const unlinked = generation(c.root, "5.0.0-gone.gen-g", { "inventory.json": 10 * DAY });
		m.engine.pruneContractEngines(c.root);
		deepStrictEqual([retiredLong, retiredNow, usedNow, deadBuild, liveBuild, noBuilder, unlinked].map(existsSync), [false, true, true, false, true, false, false]);
		strictEqual(readlinkSync(c.dir), current);
		strictEqual(m.engine.contractEngineReady(c.dir, "1.0.0", null), true);
	}) },
	{ name: "bug 449: pruning drops a cache unused for 3 days unless its lock is held", run: (m) => withCache(async (c) => {
		const unused = join(c.root, "2.0.0-old");
		generation(c.root, "2.0.0-old.gen-x", { "inventory.json": 10 * DAY, "last-used": 4 * DAY });
		symlinkSync("2.0.0-old.gen-x", unused);
		const busy = join(c.root, "3.0.0-busy");
		generation(c.root, "3.0.0-busy.gen-y", { "inventory.json": 10 * DAY, "last-used": 4 * DAY });
		symlinkSync("3.0.0-busy.gen-y", busy);
		const recent = join(c.root, "4.0.0-recent");
		generation(c.root, "4.0.0-recent.gen-z", { "inventory.json": 10 * DAY, "last-used": 2 * DAY });
		symlinkSync("4.0.0-recent.gen-z", recent);
		strictEqual(m.engine.acquireEngineLock(`${busy}.lock`), true);
		const publishing = join(c.root, "6.0.0-pub");
		generation(c.root, "6.0.0-pub.gen-q", { "inventory.json": 10 * DAY });
		symlinkSync("6.0.0-pub.gen-q", `${publishing}.link-999`);
		strictEqual(m.engine.acquireEngineLock(`${publishing}.lock`), true);
		const held = ["3.0.0-busy", "3.0.0-busy.gen-y", "3.0.0-busy.lock", "6.0.0-pub.gen-q", "6.0.0-pub.link-999", "6.0.0-pub.lock"];
		m.engine.pruneContractEngines(c.root);
		deepStrictEqual(readdirSync(c.root).sort(), [...held, "4.0.0-recent", "4.0.0-recent.gen-z"].sort());
		m.engine.pruneContractEngines(c.root, Date.now() + 2 * DAY);
		deepStrictEqual(readdirSync(c.root).sort(), held);
	}) },
];
