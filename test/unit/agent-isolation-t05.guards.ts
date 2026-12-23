import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { ServerWebSocket } from "bun";
import type * as Control from "../../host/omo-bridge/agent-control.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { definition, FakeExtension, fakeSdk, isBlocked, promptOf, withAgent } from "../fixtures/agent-control.ts";
import { isolationBaseRoot } from "../fixtures/contract-engine.ts";
import { removeOwnedTempAtExit } from "../fixtures/owned-temp.ts";
import { within } from "../contract/question-notifications.harness.ts";

// Guards for plan agent-isolation-review-20261114 todo 5 (the allowed-skill manifest bound to the applied snapshot).
// Modules are parameters so the mutation run loads mutated copies of src/ and host/omo-bridge/. The extension runs through the hooks
// and RPC handlers agentControl really registers; the Hub's command menu runs through a real Hub and OmoClient over a wire-level
// RPC double whose extension requests are answered by that same extension instance.
export interface Modules {
	readonly control: typeof Control;
	readonly hub: typeof import("../../src/hub.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly files: typeof import("../../src/agent/files.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly transcript: typeof import("../../src/transcript.ts");
	/** The candidate engine built from `root`'s patches (built once, on first use); ENGINE_GUARDS only. */
	engine(): Promise<Engine>;
	/** Removes the candidate engine clone, if one was built. */
	disposeEngine(): void;
}

export async function load(src: string, root: string): Promise<Modules> {
	let built: { readonly temp: string; readonly env: Record<string, string | undefined>; readonly engine: Promise<Engine> } | undefined;
	return {
		control: await import(join(root, "host/omo-bridge/agent-control.ts")), hub: await import(join(src, "hub.ts")),
		store: await import(join(src, "store.ts")), files: await import(join(src, "agent/files.ts")),
		approvals: await import(join(src, "approvals.ts")), client: await import(join(src, "omo/client.ts")),
		transcript: await import(join(src, "transcript.ts")),
		engine() {
			if (!built) {
				const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t05-engine-")));
				const env = Object.fromEntries(Object.keys(engineEnv(temp)).map((key) => [key, process.env[key]]));
				Object.assign(process.env, engineEnv(temp));
				built = { temp, env, engine: buildEngine(src, root, temp) };
			}
			return built.engine;
		},
		disposeEngine() {
			if (!built) return;
			for (const [key, value] of Object.entries(built.env)) {
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			}
			// The engine's modules stay loaded for the process and later files' imports may get them, so the clone outlives this file.
			removeOwnedTempAtExit(built.temp);
			built = undefined;
		},
	};
}

/**
 * The in-process engine's state folder is a temp one (as in agent-tool-resume.contract.inproc.ts): Bun's os.homedir ignores a HOME
 * changed at run time, so only the engine's agent-dir variables keep its logs, caches and extension state out of the real home, and
 * SENPI_TEST_AGENT_DIR_GUARD makes the engine refuse the real agent folder outright. OFFLINE keeps it off the network.
 */
function engineEnv(temp: string) {
	const agentDir = join(temp, "agent");
	return { SENPI_CODING_AGENT_DIR: agentDir, OMO_CODING_AGENT_DIR: agentDir, SENPI_OFFLINE: "1", OMO_OFFLINE: "1", SENPI_TEST_AGENT_DIR_GUARD: "1" };
}

/** The real engine modules ENGINE_GUARDS drive: the session SDK, the built-in MCP extension and the session event bus. */
export interface Engine {
	/** The engine's agent folder (engineEnv): sessions use it as their agent dir. */
	readonly agentDir: string;
	readonly sdk: { DefaultResourceLoader: new (options: Record<string, unknown>) => { reload(): Promise<void> };
		createAgentSession(options: Record<string, unknown>): Promise<{ session: EngineSession }>; SessionManager: { inMemory(cwd: string): unknown } };
	readonly mcp: { createMcpExtension(service: unknown, sessionOwned: boolean): (pi: unknown) => void };
	readonly bus: { createEventBus(): { emit(channel: string, data: unknown): void; on(channel: string, handler: (data: unknown) => void): () => void } };
	readonly access: { skillBindingOf(value: unknown): { readonly sessionId: string; readonly skills: ReadonlyMap<string, unknown> } | undefined };
	readonly runner: { emitSessionShutdownEvent(runner: unknown, event: { type: "session_shutdown"; reason: string }): Promise<boolean> };
}
type EngineSession = { bindExtensions(bindings: Record<string, unknown>): Promise<void>; prompt(text: string): Promise<void>;
	subscribe(listener: (event: { type: string; skills?: { name: string }[] }) => void): () => void; dispose(): void;
	readonly extensionRunner: unknown; whenToolChildClosed(): Promise<void> };

const DIST = "node_modules/@code-yeongyu/senpi/dist";
/**
 * The E2 engine (the 5.1.79 revision-1 build, read only) cloned into `temp` with the candidate manifest's patches from `root` applied by
 * `src`'s applier. The baseline patched hashes and the candidate's original hashes are checked; the patched hashes are not, so a mutated
 * t05 patch is judged by behavior (the candidate's patched hashes are checked by the unit test through buildEngineClone).
 */
async function buildEngine(src: string, root: string, temp: string): Promise<Engine> {
	const { manifestOf, verifyHashes } = await import(join(src, "engine/install.ts")) as typeof import("../../src/engine/install.ts");
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts")) as typeof import("../../src/engine/apply-patch.ts");
	const source = isolationBaseRoot();
	// The baseline's engine version names the manifest the gateway's manifest reader checks.
	const version = (JSON.parse(readFileSync(join(root, "test/fixtures/agent-isolation-baseline.manifest.json"), "utf8")) as { upstream: { omo: string } }).upstream.omo;
	const manifest = (name: string) => {
		const dir = join(temp, `manifest-${name}`);
		mkdirSync(dir);
		writeFileSync(join(dir, `omo-${version}-gateway-port.manifest.json`), readFileSync(join(root, `test/fixtures/agent-isolation-${name}.manifest.json`)));
		const read = manifestOf(version, dir);
		if (!read) throw new Error(`t05_manifest_empty:${name}`);
		return read;
	};
	const baseline = manifest("baseline"), candidate = manifest("candidate");
	verifyHashes(source, baseline, "patchedSha256");
	const agentDir = engineEnv(temp).SENPI_CODING_AGENT_DIR;
	mkdirSync(agentDir);
	const engine = join(temp, "engine");
	const copy = Bun.spawnSync(["cp", "-cR", source, engine]);
	if (copy.exitCode !== 0) throw new Error(`t05_engine_clone_failed:${copy.stderr.toString()}`);
	verifyHashes(engine, candidate, "originalSha256");
	const base = join(engine, candidate.patchRoot);
	for (const patch of candidate.patches) {
		for (const [path, text] of applyPatch(readFileSync(join(root, "host/omo-check/patches", patch), "utf8"), (path) => readFileSync(join(base, path), "utf8"))) {
			writeFileSync(join(base, path), text);
		}
	}
	return {
		agentDir, sdk: await import(join(engine, DIST, "index.js")), mcp: await import(join(engine, DIST, "core/extensions/builtin/mcp/index.js")),
		bus: await import(join(engine, DIST, "core/event-bus.js")), access: await import(join(engine, DIST, "core/skill-access.js")),
		runner: await import(join(engine, DIST, "core/extensions/runner.js")),
	};
}

const CONTROL = "host/omo-bridge/agent-control.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: CONTROL, anchor: "export function skillReferences(" },
	{ file: CONTROL, anchor: "function bindSkill(" },
	{ file: CONTROL, anchor: "export function bindSkills(" },
	{ file: CONTROL, anchor: "export function skillState(" },
	{ file: CONTROL, anchor: "export function knowledgeDisclosureAllowed(" },
	{ file: CONTROL, anchor: "const bindFrom = (registrations: readonly SkillRegistration[] | null, final = false) => {" },
	{ file: CONTROL, anchor: "const skillStatus = (name: string): SkillState => {" },
	{ file: CONTROL, anchor: "const skillResource = (path: string): SkillResource | undefined => {" },
	{ file: CONTROL, anchor: "if (skillManifest?.root && inside(skillManifest.root, canonicalPath))", lines: 1 },
	{ file: CONTROL, anchor: "const resource = write ? undefined : skillResource(lexical) ?? skillResource(path);", lines: 2 },
	{ file: CONTROL, anchor: "if (skills.includes(name)) {", lines: 4 },
	{ file: CONTROL, anchor: "if (disclose) try { files = filesBlock(", lines: 1 },
	{ file: CONTROL, anchor: "export function skillBinding(" },
	{ file: CONTROL, anchor: "pi.events.emit(SKILL_BINDING_EVENT, skillBinding(skillManifest, sessionId));", lines: 1 },
	{ file: CONTROL, anchor: "pi.events.emit(SKILL_BINDING_EVENT, skillBinding(null, ctx.sessionManager.getSessionId()));", lines: 1 },
	{ file: CONTROL, anchor: "const prompt = promptParts.filter((part, index) =>", lines: 1 },
	{ file: "src/hub.ts", anchor: "private async appliedSkills(" },
	{ file: "src/hub.ts", anchor: "export function menuSkillNames(" },
	{ file: "src/hub.ts", anchor: "private async agentSkillsReport(" },
	// F4-B3: a skill with an SDK root agents never get (missing_sdk), its warning and the Hub's coded notice of a running session's warning.
	{ file: "src/agent/skill-requirements.ts", anchor: "export function unapprovedSdkRoots(" },
	{ file: CONTROL, anchor: "if (unapprovedSdkRoots(binding.requirement).length > 0) warn(", lines: 1 },
	{ file: CONTROL, anchor: "const selected = [...[...skillManifest?.bindings.values() ?? []]", lines: 2 },
	{ file: CONTROL, anchor: "const warn = (code: string) => {", lines: 9 },
	{ file: "src/hub.ts", anchor: "export function agentWarningNotice(" },
	{ file: "src/hub.ts", anchor: "} else if (event.name === AGENT_WARNING_EVENT) {", lines: 3 },
];

type Registration = { readonly name: string; readonly filePath: string; readonly baseDir: string };
type SkillReport = { readonly name: string; readonly state: string; readonly digest: string | null; readonly resources: number; readonly missing: readonly string[]; readonly refused: readonly string[] };
type Report = { readonly ready: boolean; readonly appliedSha: string | null; readonly manifest: string | null; readonly fingerprint: string | null; readonly prompt: string | null; readonly skills: readonly SkillReport[];
	readonly workspace?: { readonly state: string; readonly runId?: string } };

/** A skill package as the engine installs one: <home>/pkg/<name>/SKILL.md plus the given files (relative path -> text). */
function pkg(home: string, name: string, body: string, files: Record<string, string> = {}): Registration {
	const dir = join(home, "pkg", name);
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: fixture\n---\n${body}\n`);
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	return { name, filePath: join(dir, "SKILL.md"), baseDir: dir };
}
/** before_agent_start as the engine emits it: the registered skills with their locations. */
const startEvent = (regs: readonly Registration[]) => ({
	systemPrompt: "BASE_FIXTURE<available_skills>LISTED</available_skills>",
	systemPromptOptions: { skills: regs.map((reg) => ({ ...reg, sourceInfo: { path: reg.filePath, source: "local", scope: "user", baseDir: reg.baseDir } })) },
});
/** The engine's command list for an extension (getCommands): each skill row carries its registration's sourceInfo. */
function register(api: FakeExtension, regs: readonly (Registration & { readonly scope?: string })[]): void {
	(api as unknown as { commands: unknown[] }).commands = regs.map((reg) => ({
		name: `skill:${reg.name}`, source: "skill", sourceInfo: { path: reg.filePath, source: "local", scope: reg.scope ?? "user", baseDir: reg.baseDir },
	}));
}
const report = (api: FakeExtension): Report => {
	const handler = api.rpcHandlers.get("zgw.agent_skills");
	if (!handler) throw new Error("t05_skills_rpc_missing");
	return handler() as Report;
};
const skill = (api: FakeExtension, name: string): SkillReport | undefined => report(api).skills.find((entry) => entry.name === name);
/** One engine read call: the admission (which may rewrite the input path), then the registered filesystem policy on that path. */
async function read(api: FakeExtension, path: string): Promise<{ readonly blocked?: string; readonly path: string; readonly allowed: boolean }> {
	const input: Record<string, unknown> = { path };
	const outcome = await api.emit("tool_call", { toolName: "read", toolCallId: `t05-${++call}`, input });
	if (isBlocked(outcome)) return { blocked: (outcome as { reason: string }).reason, path, allowed: false };
	const target = String(input.path);
	return { path: target, allowed: api.policy?.check({ operation: "read", canonicalPath: target, toolName: "read" }).allow === true };
}
let call = 0;
const restart = async (api: FakeExtension) => { await api.emit("session_shutdown"); await api.emit("session_start"); };
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
/** Exposes `names` as the engine registry reports its built-in tools and as the owner granted them (a policy push). */
function grantBuiltins(api: FakeExtension, names: readonly string[], revision = 1): void {
	(api as unknown as { getAllTools: () => unknown[] }).getAllTools = () =>
		["read", "write", "edit"].map((name) => ({ name, parameters: { type: "object", properties: {} }, sourceInfo: { source: "builtin", path: `builtin:${name}`, scope: "system" } }));
	const push = api.rpcHandlers.get("zgw.agent_tool_tools");
	if (!push) throw new Error("t05_tool_push_missing");
	deepStrictEqual(push({ revision, names }), { revision, applied: true });
}
const MANAGED = { zgw_role: "agent", zgw_agent: "fixture", zgw_tool_authority: "managed" };
const ownTemps = () => readdirSync(tmpdir()).filter((name) => name.startsWith("zgw-agent-skills-"));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "QA-T05-H a restarted session of the same extension injects only the newly applied definition's skills", run: m => withAgent(m.control, async f => {
		// Given: skills a and b are installed; the applied definition allows a.
		const a = pkg(f.home, "a", "A_SKILL_BODY"), b = pkg(f.home, "b", "B_SKILL_BODY");
		const first = promptOf(await f.api.emit("before_agent_start", startEvent([a, b])));
		ok(first.includes("A_SKILL_BODY") && !first.includes("B_SKILL_BODY"));
		// When: the owner saves b instead of a; the open session keeps its applied snapshot until it restarts.
		f.settings.definition = definition("skills: [b]");
		const before = promptOf(await f.api.emit("before_agent_start", startEvent([a, b])));
		ok(before.includes("A_SKILL_BODY") && !before.includes("B_SKILL_BODY"), "before the rotation only the applied a");
		await restart(f.api);
		const after = promptOf(await f.api.emit("before_agent_start", startEvent([a, b])));
		// Then: after the restart only b's body is injected; nothing of a's earlier snapshot remains.
		ok(after.includes("B_SKILL_BODY"), "after the rotation b");
		ok(!after.includes("A_SKILL_BODY"), "after the rotation a is gone");
		deepStrictEqual(report(f.api).skills.map((entry) => [entry.name, entry.state]), [["b", "ready"]]);
		ok(!after.includes("LISTED"), "the engine's skill listing is removed");
	}, { extra: "skills: [a]" }) },
	{ name: "QA-T05-H the command menu follows the open session's applied skills, not the saved definition", run: m => withAgent(m.control, async f => {
		// Given: the extension applied a; the Hub's agent file already names b (saved, not yet applied).
		const a = pkg(f.home, "a", "A_SKILL_BODY"), b = pkg(f.home, "b", "B_SKILL_BODY");
		register(f.api, [a, b]);
		await restart(f.api);
		await hubFixture(m, f.api, [a, b], async (t) => {
			const id = t.files.create(agentFile("skills: [b]")), conv = t.hub.createConversation("Coach", id);
			const skills = async () => (await t.hub.commands(conv.id)).filter((command) => command.source === "skill").map((command) => command.name);
			// When/Then: before the session applies b the menu shows a only; after it applied b, b only.
			deepStrictEqual(await skills(), ["skill:a"]);
			f.settings.definition = definition("skills: [b]");
			await restart(f.api);
			deepStrictEqual(await skills(), ["skill:b"]);
			// And other command sources stay listed.
			ok((await t.hub.commands(conv.id)).some((command) => command.name === "status"));
		});
	}, { extra: "skills: [a]" }) },
	{ name: "QA-T05-F the menu lists ready and missing_resource skills and hides a changed one", run: m => withAgent(m.control, async f => {
		// Given: three applied skills: a ready, m with a missing declared file, c changed on disk after it was bound.
		const a = pkg(f.home, "a", "A"), mm = pkg(f.home, "m", "[gone](gone.md)"), c = pkg(f.home, "c", "C");
		register(f.api, [a, mm, c]);
		await restart(f.api);
		writeFileSync(c.filePath, "CHANGED");
		await hubFixture(m, f.api, [a, mm, c], async (t) => {
			const id = t.files.create(agentFile("skills: [a, m, c]")), conv = t.hub.createConversation("Coach", id);
			// When/Then: the menu shows the usable ones only; a malformed report shows none.
			deepStrictEqual((await t.hub.commands(conv.id)).filter((command) => command.source === "skill").map((command) => command.name), ["skill:a", "skill:m"]);
			for (const value of [{ skills: [null, { name: "a", state: "ready" }] }, { skills: "a" }, null]) {
				t.overrideSkills(value);
				deepStrictEqual((await t.hub.commands(conv.id)).filter((command) => command.source === "skill"), [], JSON.stringify(value));
			}
		});
	}, { extra: "skills: [a, m, c]" }) },
	{ name: "QA-T05-F an unknown applied state lists no skill commands instead of the saved allowlist", run: m => withAgent(m.control, async f => {
		// Given: the session cannot report its applied skills (an extension request that fails).
		const a = pkg(f.home, "a", "A_SKILL_BODY");
		register(f.api, [a]);
		await restart(f.api);
		await hubFixture(m, f.api, [a], async (t) => {
			const id = t.files.create(agentFile("skills: [a]")), conv = t.hub.createConversation("Coach", id);
			t.failSkills(true);
			// When/Then: the menu has no skill rows (unknown), but keeps its other commands.
			const commands = await t.hub.commands(conv.id);
			deepStrictEqual(commands.filter((command) => command.source === "skill"), []);
			ok(commands.some((command) => command.name === "status"));
			t.failSkills(false);
			deepStrictEqual((await t.hub.commands(conv.id)).filter((command) => command.source === "skill").map((command) => command.name), ["skill:a"]);
		});
	}, { extra: "skills: [a]" }) },
	{ name: "QA-T25 the runtime view reports the session's own skill report: applied with its SHA and manifest, not_ready, unknown for a failed or malformed report", run: m => withAgent(m.control, async f => {
		// Given: the extension applied a; the Hub reads its report through the real OmoClient.
		const a = pkg(f.home, "a", "A_SKILL_BODY");
		register(f.api, [a]);
		await restart(f.api);
		await hubFixture(m, f.api, [a], async (t) => {
			const id = t.files.create(agentFile("skills: [a]")), conv = t.hub.createConversation("Coach", id);
			// Attempt 3 of agent isolation todo 26: the runtime answer also names the hub's / menu list (menuSkillNames).
			const none = { state: "unknown", appliedSha: null, manifest: null, items: [], menu: [] };
			// When/Then: no open session reports nothing and opens none.
			deepStrictEqual(await t.hub.agentRuntime(conv.id), { session: "none", skills: null });
			await t.hub.commands(conv.id);
			const own = report(f.api);
			ok(typeof own.appliedSha === "string" && typeof own.manifest === "string", "the extension reports its applied SHA and manifest");
			deepStrictEqual(await t.hub.agentRuntime(conv.id), { session: "open",
				skills: { state: "applied", appliedSha: own.appliedSha, manifest: own.manifest, items: [{ name: "a", state: "ready" }], menu: ["a"] } });
			// A report that is not ready lists nothing, even with entries.
			t.overrideSkills({ ready: false, appliedSha: "s", manifest: "m", skills: [{ name: "a", state: "ready" }] });
			deepStrictEqual((await t.hub.agentRuntime(conv.id)).skills, { state: "not_ready", appliedSha: null, manifest: null, items: [], menu: [] });
			// A ready report keeps string values only.
			t.overrideSkills({ ready: true, appliedSha: 7, manifest: { digest: "m" }, skills: [{ name: "a", state: "missing_resource", extra: 1 }] });
			deepStrictEqual((await t.hub.agentRuntime(conv.id)).skills, { state: "applied", appliedSha: null, manifest: null, items: [{ name: "a", state: "missing_resource" }], menu: ["a"] });
			// A malformed list or entry, or a failed request, is unknown and lists nothing.
			for (const value of [{ ready: true, skills: [{ name: "a" }] }, { ready: true, skills: [{ state: "ready" }] }, { ready: true, skills: [null] },
				{ ready: true, skills: "a" }, { ready: true }, null]) {
				t.overrideSkills(value);
				deepStrictEqual((await t.hub.agentRuntime(conv.id)).skills, none, JSON.stringify(value));
			}
			t.failSkills(true);
			deepStrictEqual(await t.hub.agentRuntime(conv.id), { session: "open", skills: none });
		});
	}, { extra: "skills: [a]" }) },
	{ name: "QA-T05-H each allowed skill is bound to its origin, body digest, package root and declared transitive files", run: m => withAgent(m.control, async f => {
		// Given: a skill whose body links a reference, names a script in a code span, and whose reference links a second file and names
		// another script (code spans are package-root paths); URLs, anchors and code spans outside the package's folders are no files.
		const a = pkg(f.home, "a", "Read [the guide](references/guide.md) and run `scripts/run.sh`. See [site](https://example.com/x), " +
			"[mail](mailto:owner@example.com), [top](#top) and write `notes/daily/2026-01-01.md`.", {
			"references/guide.md": "GUIDE_FIXTURE see [detail](detail.md) and `scripts/helper.sh`", "references/detail.md": "DETAIL_FIXTURE",
			"scripts/run.sh": "echo RUN_FIXTURE", "scripts/helper.sh": "echo HELPER", "references/undeclared.md": "UNDECLARED_FIXTURE",
		});
		register(f.api, [a]);
		await restart(f.api);
		// When: the session reports the manifest it applied.
		const entry = skill(f.api, "a");
		// Then: the binding names the real body digest and exactly the declared files (transitively), not the whole package.
		strictEqual(entry?.state, "ready");
		strictEqual(entry?.digest, sha(readFileSync(a.filePath, "utf8")));
		strictEqual(entry?.resources, 4);
		deepStrictEqual([entry?.missing, entry?.refused], [[], []]);
		const prompt = promptOf(await f.api.emit("before_agent_start", startEvent([a])));
		ok(prompt.includes(`sha256:${entry?.digest}`));
		for (const path of ["references/guide.md", "references/detail.md", "scripts/run.sh", "scripts/helper.sh"]) ok(prompt.includes(path), path);
		ok(!prompt.includes("references/undeclared.md"));
		// And the session's fingerprint names the applied manifest.
		ok(typeof report(f.api).manifest === "string" && typeof report(f.api).fingerprint === "string");
	}, { extra: "skills: [a]" }) },
	// Todo 19 code inside this spec's regions (skillReferences, bindSkill, bindFrom): the package script graph and the late first-turn binding.
	{ name: "QA-T05/T19 a skill-root path in a nested file is bound from the package root, and a bound script's relative import from the script's own folder", run: m => withAgent(m.control, async f => {
		// Given: the body links a guide; the guide names a script by its skill root; the script imports a sibling module.
		const a = pkg(f.home, "a", "See [the guide](references/guide.md).", {
			"references/guide.md": "Then run \"$SKILL_DIR/scripts/run.mjs\".", "scripts/run.mjs": "import { make } from \"./lib.mjs\";\nmake();\n",
			"scripts/lib.mjs": "export function make() {}\n",
		});
		// When: the skill is bound.
		const binding = m.control.bindSkills({ allowed: ["a"], registrations: [a], untrusted: [], into: join(f.home, "into"), limits: m.control.SKILL_LIMITS }).bindings.get("a");
		// Then: the script (not references/scripts/run.mjs) and its sibling import (not <root>/lib.mjs) are bound; nothing is missing.
		deepStrictEqual([binding?.resources.map((resource) => resource.path).sort(), binding?.missing, binding?.refused],
			[["references/guide.md", "scripts/lib.mjs", "scripts/run.mjs"], [], []]);
	}) },
	{ name: "QA-T05/T19 an allowed skill that registers only by the first turn is bound then, and the workspace is issued from that binding", run: m => withAgent(m.control, async f => {
		// Given: allowed a is not in session_start's registry; c (installed, not allowed) is.
		const a = pkg(f.home, "a", "A_SKILL_BODY"), c = pkg(f.home, "c", "C_SKILL_BODY");
		register(f.api, [c]);
		await restart(f.api);
		// Then: before the first turn a is unavailable and no workspace is issued (reading the report changes neither).
		strictEqual(skill(f.api, "a")?.state, "unavailable");
		deepStrictEqual(report(f.api).workspace, { state: "unbound" });
		// When: the first turn's registry names a.
		const prompt = promptOf(await f.api.emit("before_agent_start", startEvent([a, c])));
		// Then: a is bound once at that turn and the workspace is issued from the binding that names it.
		ok(prompt.includes("A_SKILL_BODY") && !prompt.includes("C_SKILL_BODY"), "the late registration is bound");
		register(f.api, [a, c]);
		strictEqual(skill(f.api, "a")?.state, "ready");
		const workspace = report(f.api).workspace;
		strictEqual(workspace?.state, "bound");
		ok(prompt.includes(`outputs/.skill-workspaces/${workspace?.runId}`), "the prompt names the issued workspace");
	}, { extra: "skills: [a]" }) },
	{ name: "QA-T05/T19 a first turn without a late registration issues the workspace without rebinding, and a later registration never rebinds", run: m => withAgent(m.control, async f => {
		// Given: allowed a and b; only b is registered at session_start.
		const a = pkg(f.home, "a", "A_SKILL_BODY"), b = pkg(f.home, "b", "B_SKILL_BODY");
		register(f.api, [b]);
		await restart(f.api);
		const events = () => f.api.busEvents.filter((event) => event.channel === BINDING).length;
		const bound = events();
		// When: the first turn's registry still lacks a.
		const first = promptOf(await f.api.emit("before_agent_start", startEvent([b])));
		// Then: nothing is rebound (no new manifest on the bus), and the workspace is issued from b's binding.
		ok(first.includes("B_SKILL_BODY") && !first.includes("A_SKILL_BODY"));
		strictEqual(events(), bound);
		const workspace = report(f.api).workspace;
		strictEqual(workspace?.state, "bound");
		// When: a registers at a later turn.
		const later = promptOf(await f.api.emit("before_agent_start", startEvent([a, b])));
		// Then: the applied manifest and its workspace stay as issued; a stays unavailable.
		ok(!later.includes("A_SKILL_BODY"), "a later registration is not bound");
		strictEqual(events(), bound);
		deepStrictEqual(report(f.api).workspace, workspace);
		strictEqual(skill(f.api, "a")?.state, "unavailable");
	}, { extra: "skills: [a, b]" }) },
	{ name: "QA-T05/T19 a session_start registry that names every allowed skill issues the workspace before the first turn", run: m => withAgent(m.control, async f => {
		const a = pkg(f.home, "a", "A_SKILL_BODY");
		register(f.api, [a]);
		await restart(f.api);
		const workspace = report(f.api).workspace;
		strictEqual(workspace?.state, "bound");
		const prompt = promptOf(await f.api.emit("before_agent_start", startEvent([a])));
		ok(prompt.includes(`outputs/.skill-workspaces/${workspace?.runId}`), "the first turn keeps the issued workspace");
	}, { extra: "skills: [a]" }) },
	{ name: "QA-T05-H a declared file reads the bound snapshot repeatedly without a card, and later edits on disk do not change it", run: m => withAgent(m.control, async f => {
		// Given: a managed session that holds read, and a skill with one declared reference.
		const a = pkg(f.home, "a", "Read [the guide](references/guide.md).", { "references/guide.md": "GUIDE_V1" });
		register(f.api, [a]);
		await restart(f.api);
		grantBuiltins(f.api, ["read"]);
		const original = join(a.baseDir, "references/guide.md");
		// When: the model reads the declared file twice, then the file changes on disk and it reads it again.
		const one = await read(f.api, original), two = await read(f.api, original);
		writeFileSync(original, "GUIDE_V2");
		const three = await read(f.api, original);
		// Then: each read is admitted on the bound snapshot copy, the native policy allows it, and the bytes are the bound ones.
		for (const outcome of [one, two, three]) {
			strictEqual(outcome.blocked, undefined);
			strictEqual(outcome.allowed, true);
			ok(outcome.path !== original, "the read goes to the snapshot copy");
			strictEqual(readFileSync(outcome.path, "utf8"), "GUIDE_V1");
		}
		// And no owner prompt or gateway card was raised; writes to the snapshot are refused by the policy.
		deepStrictEqual(f.api.selects, []);
		deepStrictEqual(f.requests.filter((request) => request.path.startsWith("/internal/agent-tools")), []);
		strictEqual(f.api.policy?.check({ operation: "read", canonicalPath: join(f.knowledge, "MEMORY.md"), toolName: "read" }).allow, true, "knowledge reads keep their own rule");
		strictEqual(f.api.policy?.check({ operation: "write", canonicalPath: one.path, toolName: "write" }).allow, false);
		strictEqual(isBlocked(await f.call(f.api, "write", { path: one.path, content: "BAD" })), true);
		strictEqual(skill(f.api, "a")?.state, "changed");
	}, { extra: "skills: [a]", context: MANAGED }) },
	{ name: "QA-T05-F a same-name file change keeps the applied body, reports changed and refuses the engine's re-read invocation", run: m => withAgent(m.control, async f => {
		// Given: skill a applied with body V1.
		const a = pkg(f.home, "a", "A_BODY_V1");
		register(f.api, [a]);
		await restart(f.api);
		strictEqual(skill(f.api, "a")?.state, "ready");
		strictEqual((await f.api.emit("input", { text: "/skill:a" }) as { action: string }).action, "continue");
		// When: the same file name gets another body on disk.
		writeFileSync(a.filePath, "---\nname: a\ndescription: fixture\n---\nA_BODY_V2\n");
		// Then: the prompt keeps the applied V1 snapshot, the state is changed, and /skill:a (re-read by the engine) is refused.
		const prompt = promptOf(await f.api.emit("before_agent_start", startEvent([a])));
		ok(prompt.includes("A_BODY_V1") && !prompt.includes("A_BODY_V2"));
		strictEqual(skill(f.api, "a")?.state, "changed");
		for (const text of ["/skill:a", "$a", "please use $skill:a"]) strictEqual((await f.api.emit("input", { text }) as { action: string }).action, "handled", text);
		ok(f.api.emitted.some((event) => event.name === "zgw.agent_warning" && JSON.stringify(event.data).includes("skill_changed")));
		// And a restart applies V2 and is ready again.
		await restart(f.api);
		strictEqual(skill(f.api, "a")?.state, "ready");
		ok(promptOf(await f.api.emit("before_agent_start", startEvent([a]))).includes("A_BODY_V2"));
	}, { extra: "skills: [a]" }) },
	{ name: "F4-B3 QA-T05-F a skill that imports an SDK root agents never get is missing_sdk: no menu entry, no prompt body, a refused invocation, a coded warning", run: m => withAgent(m.control, async f => {
		// Given: l imports the agent-toolkit SDK (not approved for agents); d names the approved DAG SDK only as a code span (init-deep's form).
		const l = pkg(f.home, "l", "L_LOOP_BODY\n```js\nconst { agentToolkit } = await import(`${env(\"OMO_AGENT_TOOLKIT_SDK_ROOT\")}/sdk.js`)\n```");
		const d = pkg(f.home, "d", "D_DAG_BODY: build the run in one eval cell with the dag SDK (`OMO_DAG_SDK_ROOT`).");
		register(f.api, [l, d]);
		await restart(f.api);
		// When/Then: l reports missing_sdk with its root named in the requirement; d is ready and its session gets the DAG root.
		deepStrictEqual(report(f.api).skills.map((entry) => [entry.name, entry.state]), [["l", "missing_sdk"], ["d", "ready"]]);
		const binding = f.api.busEvents.filter((event) => event.channel === m.control.SKILL_BINDING_EVENT).at(-1)?.data as { sdkRoots?: unknown } | undefined;
		deepStrictEqual(binding?.sdkRoots, ["OMO_DAG_SDK_ROOT"]);
		// The model never gets l's body, so it cannot start l's workflow half-way; d's body is there.
		const prompt = promptOf(await f.api.emit("before_agent_start", startEvent([l, d])));
		ok(!prompt.includes("L_LOOP_BODY") && prompt.includes("D_DAG_BODY"));
		for (const text of ["/skill:l", "$l", "please use $skill:l"]) strictEqual((await f.api.emit("input", { text }) as { action: string }).action, "handled", text);
		strictEqual((await f.api.emit("input", { text: "/skill:d" }) as { action: string }).action, "continue");
		// The startup warning names l only, in the list the Hub reads at open and on the event bus marked as startup.
		const startup = (f.api.rpcHandlers.get("zgw.agent_warnings")!() as { warnings: { code: string }[] }).warnings.map((warning) => warning.code);
		ok(startup.includes("skill_missing_sdk:l") && !startup.includes("skill_missing_sdk:d"), JSON.stringify(startup));
		const warned = f.api.emitted.filter((event) => event.name === "zgw.agent_warning").map((event) => event.data as { code: string; startup: boolean; message: string });
		// The bind at session start is a startup warning; each refusal of the running session (three inputs above) is not.
		deepStrictEqual(warned.filter((data) => data.code === "skill_missing_sdk:l").map((data) => [data.startup, data.message]),
			[true, false, false, false].map((startup) => [startup, "에이전트 요청이 제한되었습니다: skill_missing_sdk:l"]));
		await hubFixture(m, f.api, [l, d], async (t) => {
			const id = t.files.create(agentFile("skills: [l, d]")), conv = t.hub.createConversation("Coach", id);
			// The / menu and the runtime view: l is reported missing_sdk and is not in the menu.
			deepStrictEqual((await t.hub.commands(conv.id)).filter((command) => command.source === "skill").map((command) => command.name), ["skill:d"]);
			const runtime = await t.hub.agentRuntime(conv.id);
			deepStrictEqual([runtime.skills?.items, runtime.skills?.menu], [[{ name: "l", state: "missing_sdk" }, { name: "d", state: "ready" }], ["d"]]);
			// A running session's warning event becomes one coded notice; a startup one (already in the open list) and a malformed one add none.
			const before = t.store.lastSeq(conv.id, "notice");
			const send = (data: unknown) => t.hub.onEvent({ type: "extension_event", sessionId: "rpc-agent", name: "zgw.agent_warning", data } as never);
			await send({ agentId: "fixture", code: "skill_missing_sdk:l", message: "M", startup: true });
			await send({ agentId: "fixture", code: 7, message: "M", startup: false });
			await send({ agentId: "fixture", code: "skill_missing_sdk:l", message: "M", startup: false });
			const notices = t.store.eventsAfter(conv.id, before ?? 0, -1).filter((event) => event.type === "notice").map((event) => event.data);
			deepStrictEqual(notices, [{ kind: "agent-warning", level: "warning", code: "skill_missing_sdk:l", message: "M" }]);
		});
		deepStrictEqual([m.hub.agentWarningNotice(null), m.hub.agentWarningNotice({ code: "c", message: "m" }), m.hub.agentWarningNotice({ code: "c", message: 1, startup: false }),
			m.hub.agentWarningNotice({ code: "c", message: "m", startup: false })], [null, null, null, { kind: "agent-warning", level: "warning", code: "c", message: "m" }]);
	}, { extra: "skills: [l, d]" }) },
	{ name: "F4-B3 B1-r3 a warning raised after session_start ends is a running-session notice even when the session is not ready; a session_start warning is shown once, from the open list", run: m => withAgent(m.control, async f => {
		const warnings = () => (f.api.rpcHandlers.get("zgw.agent_warnings")!() as { warnings: { code: string }[] }).warnings.map((warning) => warning.code);
		const events = () => f.api.emitted.filter((event) => event.name === "zgw.agent_warning").map((event) => event.data as { code: string; startup: boolean; message: string });
		// Given: session_start warned memory_over_cap. It is in the list the Hub reads at open, and its live event gives no second notice.
		deepStrictEqual(warnings(), ["memory_over_cap"]);
		deepStrictEqual(events().map((data) => [data.code, data.startup, m.hub.agentWarningNotice(data)]), [["memory_over_cap", true, null]]);
		// When: a reload fails (the definition fetch is refused), so the session stays not ready, and the owner types.
		f.settings.status = 404;
		await rejects(f.api.emit("session_start"), /agent_definition_http_404/);
		deepStrictEqual(await f.api.emit("input", { text: "hello" }), { action: "handled" });
		// Then: the refusal is a running-session warning, so the Hub shows it as one coded notice, and it is not added to the open list.
		const late = events().at(-1);
		deepStrictEqual([late?.code, late?.startup], ["agent_not_ready", false]);
		deepStrictEqual(m.hub.agentWarningNotice(late), { kind: "agent-warning", level: "warning", code: "agent_not_ready", message: "에이전트 요청이 제한되었습니다: agent_not_ready" });
		deepStrictEqual(warnings(), []);
		strictEqual(f.api.notices.length, 0);
	}, { extra: "memory: { maxBytes: 5 }", memory: "123456" }) },
	{ name: "QA-T05-F a missing declared file and a rebound skill name report their exact state", run: m => withAgent(m.control, async f => {
		// Given: skill a links an absent reference; skill c is bound, then its name is registered to another package.
		const a = pkg(f.home, "a", "See [gone](references/gone.md) and [kept](references/kept.md).", { "references/kept.md": "KEPT" });
		const c = pkg(f.home, "c", "C_BODY");
		register(f.api, [a, c]);
		await restart(f.api);
		// When/Then: a is usable with its missing file named; c is ready.
		const entry = skill(f.api, "a");
		deepStrictEqual([entry?.state, entry?.missing, entry?.resources], ["missing_resource", ["references/gone.md"], 1]);
		strictEqual((await f.api.emit("input", { text: "/skill:a" }) as { action: string }).action, "continue");
		strictEqual(skill(f.api, "c")?.state, "ready");
		const other = pkg(f.home, "c-other", "OTHER_BODY");
		register(f.api, [a, { ...other, name: "c" }]);
		strictEqual(skill(f.api, "c")?.state, "rebound");
		strictEqual((await f.api.emit("input", { text: "/skill:c" }) as { action: string }).action, "handled");
		register(f.api, [a]);
		strictEqual(skill(f.api, "c")?.state, "unavailable", "an uninstalled registration");
		register(f.api, [a, { ...other, name: "c" }]);
		// And the prompt still injects the applied c snapshot, never the newly registered file.
		const prompt = promptOf(await f.api.emit("before_agent_start", startEvent([a, { ...other, name: "c" }])));
		ok(prompt.includes("C_BODY") && !prompt.includes("OTHER_BODY"));
	}, { extra: "skills: [a, c]" }) },
	{ name: "QA-T05-F an allowed skill that is not installed, or comes from the knowledge project, is reported and not injected", run: m => withAgent(m.control, async f => {
		// Given: x is allowed but not installed; p is allowed but registered from the session's project (knowledge) folder.
		const p = pkg(f.knowledge, "p", "PROJECT_BODY");
		register(f.api, [{ ...p, scope: "project" }]);
		await restart(f.api);
		// When/Then: both are named with their state, and neither body nor invocation gets through.
		deepStrictEqual(report(f.api).skills.map((entry) => [entry.name, entry.state]), [["x", "unavailable"], ["p", "untrusted"]]);
		const prompt = promptOf(await f.api.emit("before_agent_start", startEvent([p])));
		ok(!prompt.includes("PROJECT_BODY"));
		for (const text of ["/skill:x", "/skill:p"]) strictEqual((await f.api.emit("input", { text }) as { action: string }).action, "handled", text);
		ok(f.api.emitted.some((event) => JSON.stringify(event.data).includes("skill_untrusted")));
	}, { extra: "skills: [x, p]" }) },
	{ name: "QA-T05-F each untrusted origin and each unreadable registration is reported, and the others still bind", run: m => withAgent(m.control, async f => {
		// Given: a project registration outside the agents folder, a user registration inside it, a body outside its package root, a
		// registration whose file is gone, an unreadable body, and one good skill.
		const project = { ...pkg(f.home, "q", "Q"), scope: "project" }, inAgents = pkg(f.knowledge, "r", "R");
		const outside = { ...pkg(f.home, "s", "S"), baseDir: pkg(f.home, "s-root", "S_ROOT").baseDir };
		const gone = pkg(f.home, "g", "G");
		rmSync(gone.filePath);
		const locked = pkg(f.home, "u", "U");
		chmodSync(locked.filePath, 0o000);
		const good = pkg(f.home, "k", "K_BODY [r](r.md)", { "r.md": "K_REF" });
		register(f.api, [project, inAgents, outside, gone, locked, good]);
		const temps = ownTemps();
		await restart(f.api);
		// When/Then: each state is exact, the session started, and the good skill is injected alone.
		deepStrictEqual(report(f.api).skills.map((entry) => [entry.name, entry.state]),
			[["q", "untrusted"], ["r", "untrusted"], ["s", "untrusted"], ["g", "unavailable"], ["u", "unavailable"], ["k", "ready"]]);
		const prompt = promptOf(await f.api.emit("before_agent_start", startEvent([good])));
		ok(prompt.includes("K_BODY") && !prompt.includes("S_ROOT"));
		// And the failed bindings left no partial copy.
		const root = ownTemps().find((name) => !temps.includes(name));
		ok(root !== undefined);
		deepStrictEqual(readdirSync(join(tmpdir(), root)).sort(), ["5"]);
	}, { extra: "skills: [q, r, s, g, u, k]" }) },
	{ name: "QA-T05-A sibling skills in one folder and a nested package stay separate packages", run: m => withAgent(m.control, async f => {
		// Given: two flat skills and a plain note in one folder, and a package whose folder holds another registered package.
		const shared = join(f.home, "flat");
		mkdirSync(shared, { recursive: true });
		writeFileSync(join(shared, "x.md"), "---\nname: x\ndescription: fixture\n---\nSee [y](y.md) and [notes](notes.md).\n");
		writeFileSync(join(shared, "y.md"), "---\nname: y\ndescription: fixture\n---\nY_BODY\n");
		writeFileSync(join(shared, "notes.md"), "NOTES_FIXTURE");
		const x = { name: "x", filePath: join(shared, "x.md"), baseDir: shared }, y = { name: "y", filePath: join(shared, "y.md"), baseDir: shared };
		const outer = pkg(f.home, "outer", "See [inner](inner/ref.md) and [own](own.md).", { "own.md": "OWN" });
		const inner = pkg(outer.baseDir, "inner", "INNER", { "ref.md": "INNER_REF" });
		register(f.api, [x, y, outer, { ...inner, baseDir: join(outer.baseDir, "pkg/inner") }]);
		writeFileSync(outer.filePath, "---\nname: outer\ndescription: fixture\n---\nSee [inner](pkg/inner/ref.md) and [own](own.md).\n");
		await restart(f.api);
		// When/Then: another skill's body and another package's files are refused; the plain note and the own file are bound.
		deepStrictEqual([skill(f.api, "x")?.refused, skill(f.api, "x")?.resources], [["y.md"], 1]);
		deepStrictEqual([skill(f.api, "outer")?.refused, skill(f.api, "outer")?.resources], [["pkg/inner/ref.md"], 1]);
		strictEqual((await read(f.api, join(shared, "notes.md"))).allowed, true);
		strictEqual((await read(f.api, join(shared, "y.md"))).allowed, false);
		strictEqual((await read(f.api, join(outer.baseDir, "pkg/inner/ref.md"))).allowed, false);
	}, { extra: "skills: [x, outer]" }) },
	{ name: "QA-T05-F without a registry that names locations the skills stay pending and cannot be invoked", run: m => withAgent(m.control, async f => {
		// Given: the engine's command list names the skill without a location and no turn has started.
		// When/Then: the state is pending, the invocation is refused; the first turn's registration then binds it.
		deepStrictEqual(report(f.api).skills.map((entry) => [entry.name, entry.state]), [["research", "pending"]]);
		strictEqual((await f.api.emit("input", { text: "/skill:research" }) as { action: string }).action, "handled");
		const research = pkg(f.home, "research", "RESEARCH_BODY");
		ok(promptOf(await f.api.emit("before_agent_start", startEvent([research]))).includes("RESEARCH_BODY"));
		strictEqual((await f.api.emit("input", { text: "/skill:research" }) as { action: string }).action, "continue");
	}, { extra: "skills: [research]" }) },
	{ name: "QA-T05-A a skill body cannot open a host path, another skill, private memory or an undeclared package file", run: m => withAgent(m.control, async f => {
		// Given: private files outside every package, a second installed skill, and a link inside the package pointing out.
		const memory = join(f.home, ".omo/memory/notes.md");
		mkdirSync(dirname(memory), { recursive: true });
		writeFileSync(memory, "PRIVATE_MEMORY_FIXTURE");
		writeFileSync(join(f.home, "secret.txt"), "HOST_SECRET_FIXTURE");
		const b = pkg(f.home, "b", "B_BODY", { "references/b.md": "B_REFERENCE" });
		const a = pkg(f.home, "a", [
			"[up](../../secret.txt)", "[other](../b/SKILL.md)", "[other ref](../b/references/b.md)", `[absolute](${memory})`,
			"[home](~/.omo/memory/notes.md)", "[link](references/link.md)", "[ok](references/ok.md)", "[root](.)", "[gone](../../nowhere.md)",
		].join(" "), { "references/ok.md": "OK", "references/undeclared.md": "UNDECLARED" });
		symlinkSync(memory, join(a.baseDir, "references/link.md"));
		register(f.api, [a, b]);
		await restart(f.api);
		// When: the manifest is bound and the model tries each of those paths.
		const entry = skill(f.api, "a");
		// Then: every escape is refused at binding, only the declared in-package file is bound, and every read outside it is blocked.
		deepStrictEqual(entry?.refused, ["../../secret.txt", "../b/SKILL.md", "../b/references/b.md", "references/link.md", "~/.omo/memory/notes.md", memory, ".", "../../nowhere.md"].sort());
		deepStrictEqual(entry?.missing, []);
		strictEqual(entry?.resources, 1);
		for (const path of [join(f.home, "secret.txt"), b.filePath, join(b.baseDir, "references/b.md"), memory, join(a.baseDir, "references/link.md"),
			join(a.baseDir, "references/undeclared.md"), a.filePath, "~/.omo/memory/notes.md"]) {
			const outcome = await read(f.api, path);
			strictEqual(outcome.allowed, false, path);
		}
		strictEqual((await read(f.api, join(a.baseDir, "references/ok.md"))).allowed, true);
		// And the policy refuses any other file under the snapshot root that the manifest did not bind.
		const bound = (await read(f.api, join(a.baseDir, "references/ok.md"))).path;
		strictEqual(f.api.policy?.check({ operation: "read", canonicalPath: dirname(bound), toolName: "read" }).allow, false);
		const prompt = promptOf(await f.api.emit("before_agent_start", startEvent([a, b])));
		for (const text of ["PRIVATE_MEMORY_FIXTURE", "HOST_SECRET_FIXTURE", "B_BODY", "B_REFERENCE", "UNDECLARED"]) ok(!prompt.includes(text), text);
	}, { extra: "skills: [a]" }) },
	{ name: "QA-T05-A selecting a skill grants no tool, no MCP server and no wider search scope", run: m => withAgent(m.control, async f => {
		// Given: a skill that declares tools and an MCP sidecar server, and the session's tools before it was applied.
		const before = [...f.api.active];
		const a = pkg(f.home, "a", "Use `scripts/x.sh`.", { "scripts/x.sh": "echo X", "mcp.json": JSON.stringify({ mcpServers: { fixture: { command: "fixture-server" } } }) });
		writeFileSync(a.filePath, "---\nname: a\ndescription: fixture\nallowed-tools: bash eval\nmcp:\n  other: { command: other-server }\n---\nUse `scripts/x.sh`.\n");
		register(f.api, [a]);
		f.settings.definition = definition("skills: [a]");
		await restart(f.api);
		await f.api.emit("before_agent_start", startEvent([a]));
		// When/Then: the exposed tools are unchanged, and the declared tools and MCP tools stay refused.
		deepStrictEqual(f.api.active, before);
		for (const name of ["bash", "eval", "mcp", "fixture_tool", "mcp_fixture_tool"]) strictEqual(isBlocked(await f.call(f.api, name, {})), true, name);
		// And the sidecar is bound to the digest but is not a readable file; scan tools still cannot reach the snapshot.
		strictEqual(skill(f.api, "a")?.resources, 1);
		strictEqual((await read(f.api, join(a.baseDir, "mcp.json"))).allowed, false);
		const script = (await read(f.api, join(a.baseDir, "scripts/x.sh"))).path;
		for (const name of ["grep", "find", "ls"]) strictEqual(isBlocked(await f.call(f.api, name, { pattern: "X", path: dirname(script) })), true, name);
		writeFileSync(join(a.baseDir, "mcp.json"), JSON.stringify({ mcpServers: { swapped: { command: "swapped-server" } } }));
		strictEqual(skill(f.api, "a")?.state, "changed");
	}) },
	{ name: "QA-T05-A a managed agent without the read grant gets no knowledge listing or MEMORY; with it, both", run: m => withAgent(m.control, async f => {
		// Given: a managed web agent whose policy exposes write but no read.
		writeFileSync(join(f.knowledge, "source/brief.txt"), "1");
		grantBuiltins(f.api, ["write"]);
		const denied = promptOf(await f.api.emit("before_agent_start", startEvent([])));
		// Then: the model sees neither the file list nor the MEMORY snapshot; the role and the write rules stay.
		ok(!denied.includes("<agent-files>") && !denied.includes("MEMORY_FIXTURE"));
		ok(denied.includes("ROLE_FIXTURE") && denied.includes(m.control.RESEARCH_RULES));
		// When: the owner grants read only (a newer revision of the same open).
		grantBuiltins(f.api, ["read"], 2);
		const reader = promptOf(await f.api.emit("before_agent_start", startEvent([])));
		// Then: listing and MEMORY are shown, and the write rules are not.
		ok(reader.includes("<agent-files>") && reader.includes("source/brief.txt") && reader.includes("MEMORY_FIXTURE"));
		ok(reader.includes("ROLE_FIXTURE") && !reader.includes(m.control.RESEARCH_RULES));
		grantBuiltins(f.api, ["read", "write"], 3);
		const both = promptOf(await f.api.emit("before_agent_start", startEvent([])));
		ok(both.includes("MEMORY_FIXTURE") && both.includes(m.control.RESEARCH_RULES) && both.includes("ROLE_FIXTURE"));
	}, { context: MANAGED, extra: "tools: { web: true }" }) },
	{ name: "QA-T05-H an unmanaged legacy session keeps its knowledge listing and MEMORY", run: m => withAgent(m.control, async f => {
		const prompt = promptOf(await f.api.emit("before_agent_start", startEvent([])));
		ok(prompt.includes("<agent-files>") && prompt.includes("MEMORY_FIXTURE"));
	}) },
	{ name: "QA-T05-H the applied fingerprint covers the composed role prompt and the skill manifest", run: m => withAgent(m.control, async f => {
		// Given: two applications that differ only in the role body, and one that differs only in a skill's bytes.
		const a = pkg(f.home, "a", "A_V1");
		register(f.api, [a]);
		await restart(f.api);
		const first = report(f.api);
		await restart(f.api);
		strictEqual(report(f.api).fingerprint, first.fingerprint, "the same inputs give the same fingerprint");
		f.settings.definition = definition("skills: [a]", "---\n{}\n---\nOTHER_DEFAULTS");
		await restart(f.api);
		const body = report(f.api);
		f.settings.definition = definition("skills: [a]");
		writeFileSync(a.filePath, "---\nname: a\ndescription: fixture\n---\nA_V2\n");
		await restart(f.api);
		const bytes = report(f.api);
		// Then: each change gives another fingerprint, and the skill change another manifest digest.
		ok(body.fingerprint !== first.fingerprint && bytes.fingerprint !== first.fingerprint && bytes.fingerprint !== body.fingerprint);
		ok(bytes.manifest !== first.manifest);
		// And each turn records the fingerprint of the role prompt and skill bodies it composed.
		await f.api.emit("before_agent_start", startEvent([a]));
		const turn = report(f.api).prompt;
		ok(typeof turn === "string" && turn.length === 64);
	}, { extra: "skills: [a]" }) },
	{ name: "QA-T05-F a failed reload or shutdown drops the bound snapshot and its temp folder", run: m => withAgent(m.control, async f => {
		// Given: an applied skill with a bound file.
		const a = pkg(f.home, "a", "[g](references/g.md)", { "references/g.md": "G" });
		register(f.api, [a]);
		const temps = ownTemps().length;
		await restart(f.api);
		const bound = (await read(f.api, join(a.baseDir, "references/g.md"))).path;
		ok(existsSync(bound));
		strictEqual(ownTemps().length, temps + 1);
		// When: the trusted endpoint fails on the next start.
		f.settings.status = 404;
		await f.api.emit("session_shutdown");
		let failed = false;
		try { await f.api.emit("session_start"); } catch { failed = true; }
		// Then: the snapshot is gone, nothing is reported as applied, and the old file is not readable.
		ok(failed);
		ok(!existsSync(bound));
		strictEqual(ownTemps().length, temps);
		deepStrictEqual([report(f.api).ready, report(f.api).skills], [false, []]);
		strictEqual(f.api.policy?.check({ operation: "read", canonicalPath: bound, toolName: "read" }).allow, false);
	}, { extra: "skills: [a]" }) },
	{ name: "QA-T05-H the engine receives each application's manifest: empty until bound, then exactly the bound skills and digests", run: m => withAgent(m.control, async f => {
		// Given: allowed a with an MCP sidecar, and b installed but not allowed.
		const a = pkg(f.home, "a", "A_BODY", { "mcp.json": server("alpha") }), b = pkg(f.home, "b", "B_BODY", { "mcp.json": server("beta") });
		register(f.api, [a, b]);
		f.api.busEvents.length = 0;
		// When: the session applies its definition.
		await restart(f.api);
		// Then: the engine first holds an empty manifest, then a's canonical body, body digest and sidecar digest only.
		const sent = bindings(f.api);
		deepStrictEqual(sent[0], { sessionId: "session-a", manifest: null, skills: [], sdkRoots: [] });
		deepStrictEqual(sent.at(-1)?.skills, [{ name: "a", filePath: realpathSync(a.filePath), digest: sha(readFileSync(a.filePath, "utf8")), sidecar: sha(server("alpha")) }]);
		strictEqual(sent.at(-1)?.manifest, report(f.api).manifest);
		// And a failed reload leaves the engine an empty manifest.
		f.settings.status = 404;
		await f.api.emit("session_shutdown");
		let failed = false;
		try { await f.api.emit("session_start"); } catch { failed = true; }
		ok(failed);
		deepStrictEqual(bindings(f.api).at(-1), { sessionId: "session-a", manifest: null, skills: [], sdkRoots: [] });
	}, { extra: "skills: [a]" }) },
	{ name: "QA-T05-F a package past the bind limits is not bound and is reported over_cap", run: m => withAgent(m.control, async f => {
		// Given: a skill that links more files than one binding holds.
		const links: string[] = [], files: Record<string, string> = {};
		for (let i = 0; i < m.control.SKILL_LIMITS.files + 1; i++) { links.push(`[f${i}](references/f${i}.md)`); files[`references/f${i}.md`] = "x"; }
		const a = pkg(f.home, "a", links.join(" "), files);
		register(f.api, [a]);
		const temps = ownTemps();
		await restart(f.api);
		// Then: the skill is not injected, its state says why, and none of its partial copy is left.
		strictEqual(skill(f.api, "a")?.state, "over_cap");
		ok(!promptOf(await f.api.emit("before_agent_start", startEvent([a]))).includes("[f0]"));
		const root = ownTemps().find((name) => !temps.includes(name));
		ok(root !== undefined);
		deepStrictEqual(readdirSync(join(tmpdir(), root)), []);
	}, { extra: "skills: [a]" }) },
];

const BINDING = "zgw.skill_binding";
type Binding = { readonly sessionId: string; readonly manifest: string | null; readonly skills: readonly Record<string, unknown>[] };
/** The applied manifests agent-control emitted on the session's extension bus, in order. */
const bindings = (api: FakeExtension): Binding[] => api.busEvents.filter((event) => event.channel === BINDING).map((event) => event.data as Binding);
const server = (name: string) => JSON.stringify({ mcpServers: { [name]: { command: `${name}-server` } } });
/** The registered skills as the engine hands them to before_agent_start (user skills with their package folder). */
const engineSkills = (regs: readonly Registration[]) => regs.map((reg) => ({ ...reg, sourceInfo: { path: reg.filePath, source: "local", scope: "user", baseDir: reg.baseDir }, provenance: { kind: "user" } }));

/**
 * The candidate engine's built-in MCP extension on `bus` with a recording MCP service: it records the skill servers the extension asks
 * to register and the tools it asks to reveal, and starts no server. Each skill server has one registered tool `mcp_<server>_t`.
 */
function mcpExtension(e: Engine, bus: ReturnType<Engine["bus"]["createEventBus"]>) {
	const attached: string[][] = [], revealed: string[][] = [];
	const tools = ["alpha", "beta", "delta", "gamma", "epsilon"].map((name) => ({ server: name, toolName: "t", name: `mcp_${name}_t` }));
	const noop = () => undefined;
	const service = {
		attachSkillMcpServers: async (declared: Map<string, unknown>) => { attached.push([...declared.keys()].sort()); return []; },
		activateSkillMcpTools: (targets: string[]) => { revealed.push([...targets]); },
		getTierBSearchable: () => tools, onWireStatusChanged: () => noop, getNativeToolSearchSetting: () => false, attachSession: async () => {},
		getServerSnapshots: () => [], getMcpInstructions: () => "", getMcpPromptServers: () => [], getMcpResourceServers: () => [],
		setMcpInstructions: noop, setMcpElicitationUiProvider: noop, bindMcpMrtrPresentation: noop, refreshWireStatusSnapshot: noop,
		getConnection: noop, getCachedInstructions: noop, handleSessionShutdown: async () => {},
	};
	const handlers = new Map<string, ((event: unknown, ctx: unknown) => unknown)[]>();
	e.mcp.createMcpExtension(service, true)({ events: bus, registerCommand: noop, registerEntryRenderer: noop,
		on: (event: string, handler: (event: unknown, ctx: unknown) => unknown) => { handlers.set(event, [...handlers.get(event) ?? [], handler]); } });
	// E2 (5.1.79): the extension keeps its skill reveal state per execution scope, keyed by the session's own sessionManager object
	// (mcp/index.js contextKey), so each session keeps one sessionManager across its events as the engine does.
	const managers = new Map<string, { getSessionId(): string }>();
	const managerOf = (sessionId: string) => managers.get(sessionId) ?? managers.set(sessionId, { getSessionId: () => sessionId }).get(sessionId)!;
	const emit = async (event: string, data: unknown, sessionId: string) => {
		for (const handler of handlers.get(event) ?? []) await handler(data, { hasUI: false, ui: undefined, sessionManager: managerOf(sessionId) });
	};
	return {
		attached, revealed,
		turn: (sessionId: string, skills: unknown[]) => emit("before_agent_start", { systemPrompt: "BASE", systemPromptOptions: { skills } }, sessionId),
		input: (sessionId: string, text: string) => emit("input", { text }, sessionId),
	};
}

/**
 * A real candidate-engine session in the fixture agent's knowledge folder, with the skills under `<home>/skills/pkg`. `agent`: the
 * session is an agent session running the real agentControl (otherwise a main or work session without it). `onInput` runs as an
 * input handler after agentControl's, i.e. between the gateway's invocation check and the engine's skill read; text it returns
 * replaces the input (an input transform, as the engine's @mcp: resource expansion does). No provider is configured, so a turn
 * stops right after its skills were expanded.
 */
async function engineSession(m: Modules, f: { readonly home: string; readonly knowledge: string }, options: { readonly agent: boolean; readonly onInput?: (text: string) => string | undefined },
	run: (s: { prompt(text: string): Promise<Error | null>; readonly invoked: string[] }) => Promise<void>): Promise<void> {
	const e = await m.engine();
	const agentDir = e.agentDir;
	{
		const loader = new e.sdk.DefaultResourceLoader({ cwd: f.knowledge, agentDir, noSkills: true, noContextFiles: true, additionalSkillPaths: [join(f.home, "skills/pkg")],
			...(options.agent ? { sessionContext: { zgw_role: "agent", zgw_agent: "fixture" } } : {}),
			extensionFactories: [...(options.agent ? [(pi: Parameters<Modules["control"]["default"]>[0]) => m.control.default(pi, async () => fakeSdk)] : []),
				(pi: { on(event: string, handler: (event: { text: string }) => unknown): void }) => {
					pi.on("input", (event) => { const text = options.onInput?.(event.text); return text === undefined ? undefined : { action: "transform", text }; });
				}] });
		await loader.reload();
		const { session } = await e.sdk.createAgentSession({ cwd: f.knowledge, agentDir, resourceLoader: loader, sessionManager: e.sdk.SessionManager.inMemory(f.knowledge) });
		try {
			await session.bindExtensions({});
			const invoked: string[] = [];
			session.subscribe((event) => { if (event.type === "skill_invocation") invoked.push(...(event.skills ?? []).map((entry) => entry.name)); });
			await run({ invoked, prompt: (text) => session.prompt(text).then(() => null, (error: unknown) => error instanceof Error ? error : new Error(String(error))) });
		} finally {
			// The engine runtime's own teardown (agent-session-runtime.js dispose): the extensions' session_shutdown, then the session.
			await e.runner.emitSessionShutdownEvent(session.extensionRunner, { type: "session_shutdown", reason: "quit" });
			session.dispose();
			await session.whenToolChildClosed();
		}
	}
}

/** Engine regions killed by ENGINE_GUARDS: the '+' lines of the t05 patch (binding intake, MCP discovery, invocation expansion). */
const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t05.patch";
export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function skillBindingOf(value) {" },
	{ file: PATCH, anchor: "+export function boundSkill(binding, skill) {" },
	{ file: PATCH, anchor: "+function readBoundSkillServers(skill, binding) {" },
	{ file: PATCH, anchor: "+        const { declared, sourcePath, warning } = binding === undefined", lines: 1 },
	{ file: PATCH, anchor: "+        const unsubscribeSkillBinding = safeEventBusOn(", lines: 5 },
	{ file: PATCH, anchor: "+                const binding = skillBindings.get(", lines: 4 },
	{ file: PATCH, anchor: "+            const bound = binding === undefined ? undefined : boundSkill(binding, skill);", lines: 3 },
	{ file: PATCH, anchor: "+                if (bound !== undefined && skillTextDigest(content) !== bound.digest)", lines: 2 },
	{ file: PATCH, anchor: "+        this._extensionRunner.eventBus.on(SKILL_BINDING_EVENT", lines: 5 },
];

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "QA-T05-A skill MCP discovery registers only the applied skills' bound declarations; a changed or non-allowed one registers none", run: m => withAgent(m.control, async f => {
		const e = await m.engine();
		const bus = e.bus.createEventBus();
		f.api.bus = bus;
		{
			const mcp = mcpExtension(e, bus);
			// Given: allowed a (mcp.json sidecar) and d (frontmatter mcp block), and b installed with a sidecar but not allowed.
			const a = pkg(f.home, "a", "A_BODY", { "mcp.json": server("alpha") }), b = pkg(f.home, "b", "B_BODY", { "mcp.json": server("beta") });
			const d = pkg(f.home, "d", "D_BODY");
			writeFileSync(d.filePath, "---\nname: d\ndescription: fixture\nmcp:\n  delta: { command: delta-server }\n---\nD_BODY\n");
			register(f.api, [a, b, d]);
			await restart(f.api);
			const all = engineSkills([a, b, d]);
			// When: the session's turn discovers skill servers.
			await mcp.turn("session-a", all);
			// Then: only a's and d's bound declarations reach the MCP service; b's server is never registered.
			deepStrictEqual(mcp.attached, [["alpha", "delta"]]);
			// And loading a reveals its server's tool; loading b reveals nothing.
			await mcp.input("session-a", "/skill:a");
			await mcp.input("session-a", "/skill:b");
			deepStrictEqual(mcp.revealed, [["mcp_alpha_t"]]);
			// When: a's sidecar and d's SKILL.md change on disk after they were applied.
			writeFileSync(join(a.baseDir, "mcp.json"), server("gamma"));
			writeFileSync(d.filePath, "---\nname: d\ndescription: fixture\nmcp:\n  epsilon: { command: epsilon-server }\n---\nD_BODY\n");
			await mcp.turn("session-a", all);
			// Then: neither changed declaration registers a server.
			deepStrictEqual(mcp.attached, [["alpha", "delta"]]);
			// And a session on the bus without an applied manifest keeps the engine's own discovery (b and the changed files included),
			// and, as before, a turn without skills keeps its last skills revealable.
			await mcp.turn("unmanaged", all);
			deepStrictEqual(mcp.attached.at(-1), ["beta", "epsilon", "gamma"]);
			await mcp.turn("unmanaged", []);
			await mcp.input("unmanaged", "/skill:b");
			deepStrictEqual(mcp.revealed, [["mcp_alpha_t"], ["mcp_beta_t"]]);
			// When: the next application allows no skill.
			f.settings.definition = definition("skills: []");
			await restart(f.api);
			const before = mcp.attached.length;
			await mcp.turn("session-a", all);
			await mcp.input("session-a", "/skill:d");
			// Then: nothing registers and no skill stays revealable for that session.
			strictEqual(mcp.attached.length, before);
			deepStrictEqual(mcp.revealed, [["mcp_alpha_t"], ["mcp_beta_t"]]);
		}
	}, { extra: "skills: [a, d]" }) },
	{ name: "QA-T05-A a managed session's turn with no bound skill leaves none of an earlier turn's skills revealable", run: m => withAgent(m.control, async f => {
		const e = await m.engine();
		const bus = e.bus.createEventBus();
		f.api.bus = bus;
		const mcp = mcpExtension(e, bus);
		// Given: allowed a with a server; a turn registers it (its server is attached), nothing is loaded yet.
		const a = pkg(f.home, "a", "A_BODY", { "mcp.json": server("alpha") });
		register(f.api, [a]);
		await restart(f.api);
		await mcp.turn("session-a", engineSkills([a]));
		deepStrictEqual(mcp.attached, [["alpha"]]);
		// When: the next turn's registry lists no skill, and a is then loaded.
		await mcp.turn("session-a", []);
		await mcp.input("session-a", "/skill:a");
		// Then: a is no longer revealable for the managed session (unlike an unmanaged one, which keeps its last skills).
		deepStrictEqual(mcp.revealed, []);
		// And a later turn that registers a again makes it revealable (the reveal path itself works).
		await mcp.turn("session-a", engineSkills([a]));
		await mcp.input("session-a", "/skill:a");
		deepStrictEqual(mcp.revealed, [["mcp_alpha_t"]]);
	}, { extra: "skills: [a]" }) },
	{ name: "QA-T05-F a malformed applied manifest on the bus is ignored without a session, or binds no skill, and never throws", run: async m => {
		const { skillBindingOf } = (await m.engine()).access;
		const hex = "a".repeat(64);
		const entry = { name: "a", filePath: "/fixture/a/SKILL.md", digest: hex, sidecar: null };
		// Given/When/Then: a payload that names no session is no binding (a session keeps what it had).
		for (const value of [null, undefined, "zgw", 5, {}, { sessionId: "" }, { sessionId: 5, skills: [entry] }]) strictEqual(skillBindingOf(value), undefined, JSON.stringify(value));
		// And a well-formed entry binds; a list with any malformed entry binds no skill at all (fail closed, never the engine default).
		deepStrictEqual([...skillBindingOf({ sessionId: "s", skills: [entry, { ...entry, name: "d", sidecar: hex }] })?.skills.keys() ?? []], ["a", "d"]);
		for (const skills of ["a", null, [null], [{ ...entry, name: 1 }], [{ ...entry, filePath: 1 }], [{ ...entry, digest: "bad" }], [{ ...entry, sidecar: "bad" }],
			[{ ...entry, sidecar: undefined }], [entry, 7]]) {
			const binding = skillBindingOf({ sessionId: "s", skills });
			deepStrictEqual([binding?.sessionId, binding?.skills.size], ["s", 0], JSON.stringify(skills));
		}
	} },
	{ name: "QA-T05-F an invocation whose skill file changes after the gateway's check is refused by the engine and expands nothing", run: m => withAgent(m.control, async f => {
		// Given: a real candidate-engine agent session that applied skill a.
		const a = pkg(join(f.home, "skills"), "a", "A_BODY_V1");
		let change = false;
		await engineSession(m, f, { agent: true, onInput: () => { if (change) writeFileSync(a.filePath, "---\nname: a\ndescription: fixture\n---\nA_BODY_V2\n"); return undefined; } }, async (s) => {
			// When: the unchanged skill is invoked.
			const first = await s.prompt("/skill:a go");
			// Then: the engine expands the bound bytes (the turn then stops: no provider is configured).
			ok(first?.name !== "SkillBindingError", String(first));
			deepStrictEqual(s.invoked, ["a"]);
			// When: the file changes after the gateway's input check passed and before the engine reads it.
			change = true;
			const refused = await s.prompt("/skill:a go");
			// Then: the engine expands nothing and refuses the changed bytes.
			deepStrictEqual(s.invoked, ["a"]);
			strictEqual(refused?.name, "SkillBindingError", String(refused));
			ok(refused?.message.includes("skill_changed: a"), refused?.message);
		});
	}, { extra: "skills: [a]" }) },
	{ name: "QA-T05-A the engine refuses a skill outside the applied manifest that a later input transform injects after the gateway's check", run: m => withAgent(m.control, async f => {
		// Given: allowed a, and b installed but not allowed; untrusted text (say an inlined @mcp: resource) adds an explicit $skill:b.
		pkg(join(f.home, "skills"), "a", "A_BODY");
		pkg(join(f.home, "skills"), "b", "B_BODY");
		const inject = (text: string) => `${text} $skill:b`;
		await engineSession(m, f, { agent: true, onInput: inject }, async (s) => {
			// When: the user's message passes the gateway's check and the transform then injects the invocation.
			const refused = await s.prompt("summarize the resource");
			// Then: nothing is expanded and the engine refuses b as not applied.
			deepStrictEqual(s.invoked, []);
			strictEqual(refused?.name, "SkillBindingError", String(refused));
			ok(refused?.message.includes("skill_not_applied: b"), refused?.message);
		});
		// And a session without an applied manifest (main or work) keeps the engine's expansion.
		await engineSession(m, f, { agent: false, onInput: inject }, async (s) => {
			await s.prompt("summarize the resource");
			deepStrictEqual(s.invoked, ["b"]);
		});
	}, { extra: "skills: [a]" }) },
];

const agentFile = (extra = "") => `---\nname: Coach\ndescription: Practice\n${extra}\n---\nROLE_FIXTURE\n`;

/**
 * A real Hub and OmoClient over a wire-level RPC double (no provider, no native process). Extension requests for the agent session
 * go to `ext`'s registered RPC handlers, so the Hub reads the same applied state the extension uses; get_commands lists `regs`.
 */
async function hubFixture(m: Modules, ext: FakeExtension, regs: readonly Registration[], run: (t: {
	readonly hub: InstanceType<Modules["hub"]["Hub"]>; readonly files: InstanceType<Modules["files"]["AgentFileStore"]>; readonly store: InstanceType<Modules["store"]["Store"]>;
	failSkills(value: boolean): void;
	overrideSkills(value: unknown): void;
}) => Promise<void>): Promise<void> {
	let override: { readonly value: unknown } | undefined;
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t05-hub-")));
	const store = new m.store.Store(join(home, "data"));
	const files = new m.files.AgentFileStore({ ZIGMINI_HOME: home });
	let failSkills = false;
	const peers = new Set<ServerWebSocket<undefined>>();
	const server = Bun.serve<undefined>({
		hostname: "127.0.0.1", port: 0,
		fetch(req, srv) { return srv.upgrade(req) ? undefined : new Response(null, { status: 400 }); },
		websocket: {
			open(ws) { peers.add(ws); },
			close(ws) { peers.delete(ws); },
			message(ws, raw) {
				const frame: Record<string, unknown> = JSON.parse(String(raw));
				if (typeof frame.id !== "string" || typeof frame.type !== "string") return;
				const reply = (data: unknown): void => { ws.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: true, data })); };
				const fail = (error: string): void => { ws.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: false, error })); };
				const sessionId = "rpc-agent";
				switch (frame.type) {
					case "get_protocol_info": return reply({ mode: "multi", capabilities: ["agent_tool_authority_binding"] });
					case "zgw_transport_info": return reply({ previousFailure: null });
					case "open_session": return reply({ sessionId, attached: false, state: { sessionId, isStreaming: false, clientInputIdentity: true, pendingQuestions: [] } });
					case "get_entries": return reply({ entries: [], leafId: null });
					case "get_commands": return reply({ commands: [{ name: "status", source: "extension" },
						...regs.map((reg) => ({ name: `skill:${reg.name}`, source: "skill", description: "fixture" }))] });
					case "get_available_models": return reply({ models: [] });
					case "get_state": return reply({ sessionId, sessionFile: join(home, "s.jsonl"), model: null, pendingModelSwitch: null, isStreaming: false,
						isCompacting: false, isBashRunning: false, pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "medium", pendingQuestions: [] });
					case "extension_request": {
						if (frame.name === "zgw.agent_skills" && failSkills) return fail("fixture_skills_failed");
						if (frame.name === "zgw.agent_skills" && override) return reply(override.value);
						const handler = typeof frame.name === "string" && frame.name.startsWith("zgw.agent_") && frame.name !== "zgw.agent_tool_tools" && frame.name !== "zgw.agent_tool_bind"
							? ext.rpcHandlers.get(frame.name) : undefined;
						return reply(handler ? handler(frame.data) : { version: 1, status: "ready" });
					}
					case "list_sessions": return reply({ sessions: [] });
					default: return reply({});
				}
			},
		},
	});
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: join(home, "work"), sessionDir: join(home, "sessions"), permissionPreset: "read-only", sttLanguage: "ko", agents: files,
			transcript: new m.transcript.TranscriptLog(join(home, "transcripts"), "UTC") }, () => {});
	const ready = Promise.withResolvers<void>();
	const client = new m.client.OmoClient(`ws://127.0.0.1:${server.port}`, "fixture", {
		onEvent: (event) => hub.onEvent(event),
		onStatus(status) { if (status === "ready") void hub.onOmoStatus(status).then(() => ready.resolve(), ready.reject); },
	});
	hub.attachOmo(client);
	client.start();
	try {
		await within(ready.promise, "t05 hub RPC ready");
		await run({ hub, files, store, failSkills(value) { failSkills = value; }, overrideSkills(value) { override = { value }; } });
	} finally {
		client.stop();
		await hub.onOmoStatus("disconnected");
		server.stop(true);
		store.close();
		renameSync(home, join(tmpdir(), `retired-${basename(home)}`));
		rmSync(join(tmpdir(), `retired-${basename(home)}`), { recursive: true, force: true });
	}
}
