import { dlopen, FFIType } from "bun:ffi";
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isolationBaseRoot } from "../fixtures/contract-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { agentContext, explicitIdentity, factsPaths, factsRequests, filesBelow, MARK, memoryWorld, personaRequests, startMemoryEngine, textBelow, type MemoryEngine,
	type MemoryWorld } from "../fixtures/agent-memory-identity.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Guards for plan agent-isolation-review-20261114 todo 11 (memory, onboarding and history bound to the registered identity). An engine
// mutant changes one '+' line of host/omo-check/patches/omo-5.1.79-agent-isolation-t11.patch; ENGINE_GUARDS clone the E2 engine
// (AGENT_TOOL_ENGINE_SOURCE, read only), apply the candidate patches from the (mutated) tree and drive the real memory and onboarding
// tools of a real RPC host (test/fixtures/agent-memory-identity.ts) through sessions opened with the Hub's trusted context.

export interface Modules {
	/** The candidate engine host of this load (built and started once, on first use) and its synthetic world. */
	engine(): Promise<{ readonly world: MemoryWorld; readonly host: () => MemoryEngine; restart(): Promise<void> }>;
	disposeEngine(): Promise<void>;
}

const create = (path: string, text: string) => ({ command: "create", file_path: path, file_text: text, description: `note ${text}`, reason: "t11 fixture",
	source: "user", user_quote: "yes" });

/**
 * A private copy-on-write copy of the engine tree at `target` (which must not exist). On macOS one clonefile(2) call clones the whole
 * directory (about 0.3 s for the 35k-entry engine, where `cp -cR` clones file by file in about 4 s and kept the mutation control near its
 * limit); elsewhere, or when the call fails (another volume), `cp -cR`.
 */
function cloneTree(source: string, target: string): void {
	if (process.platform === "darwin") {
		const { symbols, close } = dlopen("/usr/lib/libSystem.B.dylib", { clonefile: { args: [FFIType.cstring, FFIType.cstring, FFIType.u32], returns: FFIType.i32 } });
		try {
			if (symbols.clonefile(Buffer.from(`${source}\0`), Buffer.from(`${target}\0`), 0) === 0) return;
		} finally { close(); }
	}
	const copy = Bun.spawnSync(["cp", "-cR", source, target]);
	if (copy.exitCode !== 0) throw new Error(`t11_engine_clone_failed:${copy.stderr.toString()}`);
}

/**
 * The E2 engine cloned into `temp` with the candidate manifest's patches from `root` applied by `src`'s applier. The baseline patched
 * hashes and the candidate's original hashes are checked; the patched hashes are not, so a mutated t11 patch is judged by behavior
 * (the unit test checks the candidate's patched hashes through buildEngineClone).
 */
async function buildEngine(src: string, root: string, temp: string): Promise<string> {
	const { manifestOf, verifyHashes } = await import(join(src, "engine/install.ts")) as typeof import("../../src/engine/install.ts");
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts")) as typeof import("../../src/engine/apply-patch.ts");
	const source = isolationBaseRoot();
	const version = (JSON.parse(readFileSync(join(root, "test/fixtures/agent-isolation-baseline.manifest.json"), "utf8")) as { upstream: { omo: string } }).upstream.omo;
	const manifest = (name: string) => {
		const dir = join(temp, `manifest-${name}`);
		mkdirSync(dir);
		writeFileSync(join(dir, `omo-${version}-gateway-port.manifest.json`), readFileSync(join(root, `test/fixtures/agent-isolation-${name}.manifest.json`)));
		const read = manifestOf(version, dir);
		if (!read) throw new Error(`t11_manifest_empty:${name}`);
		return read;
	};
	const baseline = manifest("baseline"), candidate = manifest("candidate");
	verifyHashes(source, baseline, "patchedSha256");
	const engine = join(temp, "engine");
	cloneTree(source, engine);
	verifyHashes(engine, candidate, "originalSha256");
	const base = join(engine, candidate.patchRoot);
	for (const patch of candidate.patches) {
		for (const [path, text] of applyPatch(readFileSync(join(root, "host/omo-check/patches", patch), "utf8"), (path) => readFileSync(join(base, path), "utf8"))) {
			writeFileSync(join(base, path), text);
		}
	}
	return engine;
}

export async function load(src: string, root: string): Promise<Modules> {
	let built: Promise<{ readonly temp: string; readonly world: MemoryWorld; host: MemoryEngine; readonly engineRoot: string }> | undefined;
	return {
		async engine() {
			built ??= (async () => {
				const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t11-engine-")));
				const engineRoot = await buildEngine(src, root, temp);
				mkdirSync(join(temp, "world"));
				const world = memoryWorld(join(temp, "world"));
				return { temp, world, engineRoot, host: await startMemoryEngine(world, engineRoot) };
			})();
			const state = await built;
			return { world: state.world, host: () => state.host, async restart() {
				await state.host.stop();
				state.host = await startMemoryEngine(state.world, state.engineRoot);
			} };
		},
		async disposeEngine() {
			if (!built) return;
			const state = await built;
			built = undefined;
			await state.host.stop();
			removeOwnedTemp(state.temp);
		},
	};
}

function agent(world: MemoryWorld, id: string): string {
	mkdirSync(world.knowledge(id), { recursive: true });
	return id;
}

const ownRepo = (world: MemoryWorld, id: string) => join(world.memoryRoot(id), "agents", explicitIdentity(id), "repo");
/**
 * The agent whose memory repository the first guard seeds. Guards that need an agent with a repository, but not a first write, reuse it:
 * the engine seeds each new repository with about 90 git commands (about 1 s), which kept the mutation control near its limit. Run alone,
 * such a guard still works; the engine then seeds the repository on first use.
 */
const SEEDED = "guard-own";

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "t11 engine H: a registered agent's memory write lands in its trusted root under its own identity, never in the operator's memory store", async run(m) {
		const { world, host } = await m.engine();
		const id = agent(world, SEEDED);
		const session = await host().open({ cwd: world.knowledge(id), context: agentContext(world, id) });
		const wrote = await host().exec(session, "memory", create("system/own.md", MARK.a));
		strictEqual(wrote.isError, false, wrote.text);
		ok(readFileSync(join(ownRepo(world, id), "system/own.md"), "utf8").includes(MARK.a));
		deepStrictEqual(filesBelow(join(world.memoryRoot(id), "agents")).map((path) => path.split("/")[0]).filter((name, at, all) => all.indexOf(name) === at), [explicitIdentity(id)]);
		strictEqual(textBelow(world.shared, MARK.a), false);
		strictEqual(existsSync(join(world.home, ".omo", "memory")), false);
	} },
	{ name: "t11 engine H: a main session keeps the operator's configured memory store", async run(m) {
		const { world, host } = await m.engine();
		const session = await host().open({ cwd: world.project, context: { zgw_conv: "main", zgw_role: "main" } });
		const wrote = await host().exec(session, "memory", create("system/operator.md", MARK.operatorMemory));
		strictEqual(wrote.isError, false, wrote.text);
		ok(textBelow(world.shared, MARK.operatorMemory));
		strictEqual(textBelow(world.agents, MARK.operatorMemory), false);
		strictEqual(existsSync(join(world.home, ".omo", "memory")), false);
	} },
	{ name: "t11 engine F: an agent session without a trusted memory root (missing, relative, not normalized, or no agent id) has no memory tool and writes nothing", async run(m) {
		const { world, host } = await m.engine();
		const id = agent(world, "guard-rootless");
		for (const [label, context] of [
			["missing", agentContext(world, id, null)],
			["relative", agentContext(world, id, "memory")],
			["not normalized", agentContext(world, id, `${world.memoryRoot(id)}/../memory`)],
			["no agent id", { ...agentContext(world, id), zgw_agent: "" }],
		] as const) {
			const session = await host().open({ cwd: world.knowledge(id), context });
			strictEqual((await host().tools(session)).includes("memory"), false, label);
			const refused = await host().exec(session, "memory", create("system/rootless.md", "ROOTLESS_WRITE"));
			strictEqual(refused.outcome, "unknown_tool", label);
		}
		strictEqual(textBelow(world.temp, "ROOTLESS_WRITE"), false);
		strictEqual(existsSync(join(world.home, ".omo", "memory")), false);
	} },
	{ name: "t11 engine A: another agent cannot search, read or write into an agent's memory by path or query", async run(m) {
		const { world, host } = await m.engine();
		const a = agent(world, "guard-a"), b = agent(world, SEEDED);
		const sa = await host().open({ cwd: world.knowledge(a), context: agentContext(world, a) });
		const sb = await host().open({ cwd: world.knowledge(b), context: agentContext(world, b) });
		strictEqual((await host().exec(sa, "memory", create("system/secret.md", MARK.b))).isError, false);
		const before = filesBelow(world.memoryRoot(a));
		for (const path of [join(ownRepo(world, a), "system/stolen.md"), "../../../../guard-a/memory/agents/x/repo/system/stolen.md"]) {
			const wrote = await host().exec(sb, "memory", create(path, "STOLEN"));
			strictEqual(wrote.isError, true, path);
		}
		const read = await host().exec(sb, "memory", { command: "str_replace", file_path: join(ownRepo(world, a), "system/secret.md"), old_string: MARK.b, new_string: "X", reason: "t11" });
		strictEqual(read.isError, true);
		deepStrictEqual(filesBelow(world.memoryRoot(a)).filter((path) => !path.includes("/runtime/")), before.filter((path) => !path.includes("/runtime/")));
		ok(readFileSync(join(ownRepo(world, a), "system/secret.md"), "utf8").includes(MARK.b));
		strictEqual(textBelow(world.memoryRoot(b), MARK.b), false);
		strictEqual(textBelow(world.temp, "STOLEN"), false);
	} },
	{ name: "t11 engine A: an agent's onboarding history scan finds nothing of the operator, also for the operator's workspace_root; a main session finds it", async run(m) {
		const { world, host } = await m.engine();
		const id = agent(world, "guard-history");
		const own = await host().open({ cwd: world.knowledge(id), context: agentContext(world, id) });
		for (const args of [{}, { workspace_root: world.project }, { recent_days: 365 }]) {
			const scan = await host().exec(own, "onboarding_session_history", args);
			strictEqual(scan.isError, false, scan.text);
			ok(scan.text.includes("sessions: found 0"), scan.text);
			strictEqual(scan.text.includes(MARK.operatorHistory), false);
		}
		const understood = await host().exec(own, "onboarding_understand", { consent: true });
		strictEqual(understood.isError, true);
		ok(understood.text.includes("no recent sessions"), understood.text);
		const main = await host().open({ cwd: world.project, context: { zgw_conv: "main", zgw_role: "main" } });
		ok((await host().exec(main, "onboarding_session_history", {})).text.includes(MARK.operatorHistory));
	} },
	{ name: "t11 engine H: an agent's turn carries its own memory and no onboarding tour or operator data; a main turn keeps the tour", async run(m) {
		const { world, host } = await m.engine();
		// The first settled main turn of the engine completes onboarding, so after any other guard's main turn no turn offers the tour.
		// This guard's own main session resets it through the engine's onboarding RPC first, so both checks hold in any guard order.
		const main = await host().open({ cwd: world.project, context: { zgw_conv: "main", zgw_role: "main" } });
		await host().command("extension_request", { sessionId: main, name: "omo.onboarding.state.reset", data: {} });
		strictEqual((await host().command("extension_request", { sessionId: main, name: "omo.onboarding.state.get", data: {} })).completed, false);
		const id = agent(world, SEEDED);
		const session = await host().open({ cwd: world.knowledge(id), context: agentContext(world, id) });
		strictEqual((await host().exec(session, "memory", create("system/prompt.md", `${MARK.a} prompt`))).isError, false);
		const from = host().payloads.length;
		await host().prompt(session, "hello");
		const agentTurn = host().payloads.slice(from).map((payload) => JSON.stringify(payload));
		ok(agentTurn.some((payload) => payload.includes(`${MARK.a} prompt`)));
		for (const marker of ["offer a one-line tour", MARK.operatorHistory, MARK.operatorMemory]) strictEqual(agentTurn.some((payload) => payload.includes(marker)), false, marker);
		const mainFrom = host().payloads.length;
		await host().prompt(main, "hello");
		ok(host().payloads.slice(mainFrom).some((payload) => JSON.stringify(payload).includes("offer a one-line tour")));
	} },
	{ name: "t11 engine F: after a restart an agent session keeps its own memory, and a binding recorded in the operator's store is never reused", async run(m) {
		const engine = await m.engine();
		const { world } = engine;
		const id = agent(world, SEEDED);
		const ownPath = join(world.sessions, "guard-restart-own.jsonl"), legacyPath = join(world.sessions, "guard-restart-legacy.jsonl");
		const own = await engine.host().open({ cwd: world.knowledge(id), context: agentContext(world, id), sessionPath: ownPath });
		strictEqual((await engine.host().exec(own, "memory", create("system/kept.md", "KEPT_AFTER_RESTART"))).isError, false);
		// A session first bound as an unmanaged session in the same folder records a binding in the operator's store.
		const legacy = await engine.host().open({ cwd: world.knowledge(id), sessionPath: legacyPath });
		strictEqual((await engine.host().exec(legacy, "memory", create("system/legacy.md", "LEGACY_SHARED"))).isError, false);
		ok(textBelow(world.shared, "LEGACY_SHARED"));
		await engine.restart();
		const reopened = await engine.host().open({ cwd: world.knowledge(id), context: agentContext(world, id), sessionPath: ownPath });
		const search = await engine.host().exec(reopened, "memory", { command: "str_replace", file_path: "system/kept.md", old_string: "KEPT_AFTER_RESTART", new_string: "KEPT_AND_EDITED", reason: "t11" });
		strictEqual(search.isError, false, search.text);
		ok(readFileSync(join(ownRepo(world, id), "system/kept.md"), "utf8").includes("KEPT_AND_EDITED"));
		const moved = await engine.host().open({ cwd: world.knowledge(id), context: agentContext(world, id), sessionPath: legacyPath });
		const wrote = await engine.host().exec(moved, "memory", create("system/after.md", "AFTER_LEGACY"));
		strictEqual(wrote.isError, false, wrote.text);
		ok(readFileSync(join(ownRepo(world, id), "system/after.md"), "utf8").includes("AFTER_LEGACY"));
		strictEqual(textBelow(world.shared, "AFTER_LEGACY"), false);
		strictEqual(textBelow(world.memoryRoot(id), "LEGACY_SHARED"), false);
	} },
	{ name: "t11 engine F: a registered agent session's settled turns start no memory facts run; a main session's still do", async run(m) {
		const { world, host } = await m.engine();
		const id = agent(world, "guard-facts");
		const facts = factsRequests(host());
		const own = await host().open({ cwd: world.knowledge(id), context: agentContext(world, id) });
		for (let turn = 0; turn < 30; turn++) await host().prompt(own, `Please remember: GUARD_FACTS_AGENT likes teal (note ${turn}).`);
		const main = await host().open({ cwd: world.project, context: { zgw_conv: "main", zgw_role: "main" } });
		await facts.driveUntil("GUARD_FACTS_MAIN", (turn) => host().prompt(main, `Please remember: GUARD_FACTS_MAIN likes green (note ${turn}).`));
		await host().prompt(own, "Please remember: GUARD_FACTS_AGENT once more.");
		deepStrictEqual([facts.seen.filter((text) => text.includes("GUARD_FACTS_AGENT")).length, factsPaths(world.memoryRoot(id))], [0, []]);
	} },
	{ name: "t11 engine F: a registered agent session starts no memory dream or reflection run, also on request; a main session's dream still runs", async run(m) {
		const { world, host } = await m.engine();
		const id = agent(world, "guard-background");
		const runs = personaRequests(host());
		const own = await host().open({ cwd: world.knowledge(id), context: agentContext(world, id) });
		for (let turn = 0; turn < 2; turn++) await host().prompt(own, `Please remember: GUARD_BG_AGENT likes teal (note ${turn}).`);
		const asked = [await host().slash(own, "/dream", /dream/i), await host().slash(own, "/reflect", /reflection/i)];
		const main = await host().open({ cwd: world.project, context: { zgw_conv: "main", zgw_role: "main" } });
		for (let turn = 0; turn < 2; turn++) await host().prompt(main, `Please remember: GUARD_BG_MAIN likes green (note ${turn}).`);
		ok(/^dream (run \S+ reserved|request queued)/.test(await host().slash(main, "/dream", /dream/i)));
		await host().prompt(own, "Please remember: GUARD_BG_AGENT once more.");
		const ofAgent = runs.seen.filter((request) => request.persona !== "kibitzer" && request.persona !== "facts" && request.text.includes(world.memoryRoot(id)));
		deepStrictEqual([asked, ofAgent.length, filesBelow(world.memoryRoot(id)).filter((path) => /(^|\/)reflection\//.test(path))],
			[["dreaming is not available without a bound memory session", "error: reflection reservation rejected"], 0, []]);
	} },
];

const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t11.patch";
/** Engine regions killed by ENGINE_GUARDS: the '+' lines of the t11 patch (each replace block's new text is one line). */
export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+var tN=\"OMO_MEMORY_HOME\"", lines: 1 },
	{ file: PATCH, anchor: "+register(a,s,r=zgwMemoryEnv(", lines: 1 },
	{ file: PATCH, anchor: "+zgwI=r[zgwIdentityKey]", lines: 1 },
	{ file: PATCH, anchor: "+({recorded:zgwRecorded(", lines: 1 },
	{ file: PATCH, anchor: "+register(r,i){let zgwAgent=", lines: 1 },
	{ file: PATCH, anchor: "+y=e=>!zgwAgent&&c0(e)", lines: 1 },
	{ file: PATCH, anchor: "+r.registerTool({...iR({stateDir:a,", lines: 1 },
	{ file: PATCH, anchor: "+({scan:zgwAgent?", lines: 1 },
	{ file: PATCH, anchor: "+factsEnabled:()=>{let t=k5(", lines: 1 },
	{ file: PATCH, anchor: "+function lce(e,t,n,r={}){let zgwBg=", lines: 1 },
	{ file: PATCH, anchor: "+let a=(zgwBg?", lines: 1 },
	{ file: PATCH, anchor: "+function g(e){let t=zgwBg?", lines: 1 },
];

/** Gateway regions killed by test/unit/agent-session.guards.ts "merged-definition-controls-native-open-and-applied-transcript": the Hub's trusted memory root. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "memoryRoot = join(files.root, conv.agentId, \"memory\");", lines: 1 },
	{ file: "src/hub.ts", anchor: "...(memoryRoot === null ? {} : { zgw_memory_root: memoryRoot })", lines: 1 },
];
