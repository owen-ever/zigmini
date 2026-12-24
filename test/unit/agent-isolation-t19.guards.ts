import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { promptEvent, promptOf, withAgent } from "../fixtures/agent-control.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Guards for plan agent-isolation-review-20261114 todo 19 (the skill workspace, its package launches and the skill requirement map).
// They drive the gateway's own modules: the workspace rule and binding (agent-skill-workspace.ts), the skill launch of the restricted
// executor (agent-execution.ts) and agent-control's wiring (binding issue, write rule, prompt block, launch, package script graph).
// The real engine, bridge and Hub, the native plan gate and the QuickJS SDK are covered by agent-skill-workspace.contract.test.ts.
export const GUARD_TEMPS: string[] = [];
const WS = "host/omo-bridge/agent-skill-workspace.ts", EXEC = "host/omo-bridge/agent-execution.ts", CONTROL = "host/omo-bridge/agent-control.ts";
const FILES = "host/omo-bridge/agent-collaboration-files.ts", ENGINE = "src/engine/restricted-execution.ts", CATALOG_FILE = "src/agent/tool-catalog.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: WS, anchor: "export function resolveWorkspace(" },
	{ file: WS, anchor: "export function workspaceWriteDenial(" },
	{ file: WS, anchor: "export function makeWorkspace(" },
	{ file: EXEC, anchor: "export function prepareSkillLaunch(" },
	{ file: EXEC, anchor: "if (input.scriptRuntime !== undefined) return", lines: 1 },
	{ file: EXEC, anchor: "const skill = kind === \"image\" || kind === \"media\"", lines: 2 },
	{ file: CONTROL, anchor: "export function scriptImports(" },
	{ file: CONTROL, anchor: "for (const match of text.matchAll(/(?:<skill-root>", lines: 1 },
	{ file: CONTROL, anchor: "const references = next.script ?", lines: 1 },
	{ file: CONTROL, anchor: "else if (SCRIPT_FILE.test(canonical))", lines: 1 },
	{ file: CONTROL, anchor: "export function workspaceBlock(" },
	{ file: CONTROL, anchor: "const issueWorkspace = () => {" },
	{ file: CONTROL, anchor: "const outsideWorkspace = workspaceWriteDenial(relative(root, path)", lines: 2 },
	{ file: CONTROL, anchor: "\t\tworkspace: () => {", lines: 10 },
	{ file: CONTROL, anchor: "export function moduleFile(" },
	{ file: CONTROL, anchor: "const lexical = next.script ? moduleFile(named) : named;", lines: 1 },
	{ file: CONTROL, anchor: "const refreshFingerprint = () => {" },
	{ file: CONTROL, anchor: "const sdkRoots = [...new Set(bindings.flatMap(", lines: 1 },
	{ file: "src/agent/skill-requirements.ts", anchor: "export function skillRequirement(" },
	{ file: ENGINE, anchor: "export function installChildFileOperations(" },
	{ file: FILES, anchor: "export function peerFileOperations(" },
	{ file: FILES, anchor: "\tpeerOutputs(): PeerOutputs | undefined {" },
	{ file: EXEC, anchor: "publish = (await deps.copyIn(root)) ?? deps.publish;", lines: 1 },
	{ file: EXEC, anchor: "const { published, refused } = publishOutputs(root, before, publish);", lines: 1 },
	// F1-B1: the grant classes the per-skill H flows rely on (which tools a flow may hold, how they are scoped, which are never granted).
	{ file: CATALOG_FILE, anchor: "bootstrap: false, grantable: true, roleOnly: null, ...extra", lines: 1 },
	{ file: CATALOG_FILE, anchor: "export const CATALOG: readonly CatalogEntry[] = [", lines: 28 },
];

export interface Modules {
	readonly ws: typeof import("../../host/omo-bridge/agent-skill-workspace.ts");
	readonly exec: typeof import("../../host/omo-bridge/agent-execution.ts");
	readonly control: typeof import("../../host/omo-bridge/agent-control.ts");
	readonly requirements: typeof import("../../src/agent/skill-requirements.ts");
	readonly files: typeof import("../../host/omo-bridge/agent-collaboration-files.ts");
	readonly engine: typeof import("../../src/engine/restricted-execution.ts");
	readonly catalog: typeof import("../../src/agent/tool-catalog.ts");
}
export async function load(_src: string, root: string): Promise<Modules> {
	return {
		ws: await import(join(root, WS)), exec: await import(join(root, EXEC)), control: await import(join(root, CONTROL)),
		requirements: await import(join(root, "src/agent/skill-requirements.ts")), files: await import(join(root, FILES)), engine: await import(join(root, ENGINE)),
		catalog: await import(join(root, CATALOG_FILE)),
	};
}

const RUN = "0f0f0f0f-1111-4222-8333-444455556666";
const OTHER = "1e1e1e1e-1111-4222-8333-444455556666";
const temp = (label: string) => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), `zgw-t19-${label}-`)));
	GUARD_TEMPS.push(dir);
	return dir;
};
const parts = (path: string) => path.split("/");
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

/** A package skill named ulw-plan whose body names a script by its skill root; the script imports a sibling module. */
function skillPackage(extra = ""): { readonly filePath: string; readonly root: string } {
	const root = join(temp("pkg"), "ulw-plan");
	mkdirSync(join(root, "scripts"), { recursive: true });
	writeFileSync(join(root, "SKILL.md"), `---\nname: ulw-plan\ndescription: t19 guard\n---\nRun \`node "<skill-root>/scripts/run.mjs" <slug>\` first. See [how](references/how.md).\n${extra}`);
	mkdirSync(join(root, "references"));
	writeFileSync(join(root, "references", "how.md"), "Then run \"$SKILL_DIR/scripts/deep.mjs\".\n");
	writeFileSync(join(root, "scripts", "deep.mjs"), "export {};\n");
	writeFileSync(join(root, "scripts", "run.mjs"), "import { make } from \"./lib.mjs\";\nmake();\n");
	writeFileSync(join(root, "scripts", "lib.mjs"), "export function make() {}\n");
	writeFileSync(join(root, "scripts", "unused.mjs"), "export {};\n");
	return { filePath: join(root, "SKILL.md"), root };
}
type Session = { readonly api: { readonly context: { readonly sessionManager: object }; readonly entries: { name: string; data: unknown }[]; active: string[];
	readonly emitted: { name: string; data: unknown }[];
	readonly rpcHandlers: Map<string, (data?: unknown) => unknown>; emit(name: string, data?: unknown): Promise<unknown> }; readonly knowledge: string };
/** A session of the agent-control fixture, with the guard's own execution host (its launch roots are removed, never trashed). */
async function boundSession<T>(m: Modules, skills: boolean, run: (session: Session, prompt: string, pkg: { readonly root: string }) => Promise<T>, extra = ""): Promise<T> {
	const pkg = skillPackage(extra);
	const restore = m.exec.installExecutionHost({ sandboxExec: "/usr/bin/sandbox-exec", trash: async (root) => removeOwnedTemp(root) });
	try {
		return await withAgent(m.control, async (f) => {
			const prompt = promptOf(await f.api.emit("before_agent_start", promptEvent(skills ? [{ name: "ulw-plan", filePath: pkg.filePath }] : [])));
			return run({ api: f.api as unknown as Session["api"], knowledge: f.knowledge }, prompt, pkg);
		}, skills ? { extra: "skills: [ulw-plan]" } : {});
	} finally { restore(); }
}
type Launch = { cwd: string; args: readonly string[]; env: Record<string, string>; release(outcome: { exitCode: number }): Promise<unknown> };
/** One shell launch of the session's restricted executor (the engine's registry), prepared and released. */
async function launchOf(session: Session): Promise<Launch> {
	const registry = (globalThis as unknown as Record<symbol, WeakMap<object, { prepare(request: { kind: string }): Promise<Launch> }>>)[Symbol.for("senpi.restrictedExecution")];
	const executor = registry?.get(session.api.context.sessionManager);
	if (!executor) throw new Error("t19_guard_executor_missing");
	return executor.prepare({ kind: "bash" });
}
const runIdOf = (prompt: string) => /Skill workspace: outputs\/\.skill-workspaces\/([a-f0-9-]{36})/.exec(prompt)?.[1] ?? null;
const call = (session: Session, path: string) => session.api.emit("tool_call", { toolName: "write", toolCallId: `t19-${path}`, input: { path, content: "T19" } });
const reasonOf = (value: unknown) => (value as { reason?: string } | undefined)?.reason ?? null;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T19 rule: inside outputs/.skill-workspaces only the bound run's artifact areas take files; everything else there is refused, elsewhere nothing changes", run: (m) => {
		const { workspaceWriteDenial: deny, WORKSPACE_REASONS: R, UNBOUND } = m.ws;
		const bound = { state: "bound", runId: RUN, manifest: "m" } as const, changed = { state: "changed", runId: RUN, manifest: "m" } as const;
		const own = `outputs/.skill-workspaces/${RUN}`;
		for (const path of ["outputs/report.md", "notes/a.md", "MEMORY.md", "outputs/skill-workspaces/x.md"]) strictEqual(deny(parts(path), UNBOUND), undefined, path);
		for (const path of [`${own}/.omo/plans/a.md`, `${own}/.omo/drafts/B.MD`, `${own}/.omo/evidence/run.json`, `${own}/.omo/ulw-research/20261129/report.html`,
			`${own}/.omo/evidence/deep/x.txt`]) strictEqual(deny(parts(path), bound), undefined, path);
		for (const path of [`${own}/.omo/plans/a.txt`, `${own}/.omo/drafts/x.json`, `${own}/evil.sh`, `${own}/.omo/other/x.md`, `${own}/.omo/plans`, `${own}/.omo`, own,
			`${own}/omo/plans/a.md`]) strictEqual(deny(parts(path), bound), R.artifact, path);
		strictEqual(deny(parts(`outputs/.skill-workspaces/${OTHER}/.omo/plans/a.md`), bound), R.foreign);
		strictEqual(deny(parts("outputs/.skill-workspaces"), bound), R.foreign);
		strictEqual(deny(parts(`${own}/.omo/plans/a.md`), UNBOUND), R.unbound);
		strictEqual(deny(parts(`${own}/.omo/plans/a.md`), changed), R.changed);
		strictEqual(deny(parts(`outputs/.skill-workspaces/${OTHER}/.omo/plans/a.md`), changed), R.changed);
		// The prompt names a bound workspace only; a closed one is said to be closed, an unbound session gets no block.
		ok(m.control.workspaceBlock(bound).includes(`Skill workspace: outputs/.skill-workspaces/${RUN}`));
		const closed = m.control.workspaceBlock(changed);
		ok(closed.includes("closed") && !closed.includes("Skill workspace:"), closed);
		strictEqual(m.control.workspaceBlock(UNBOUND), "");
	} },
	{ name: "T19 binding: a new session gets a fresh run, a resume with the same manifest keeps it, a changed manifest closes it, a malformed record is ignored", run: (m) => {
		const entry = (data: unknown) => ({ type: "custom", customType: m.ws.WORKSPACE_ENTRY, data });
		deepStrictEqual(m.ws.resolveWorkspace([], "m1", () => RUN), { binding: { state: "bound", runId: RUN, manifest: "m1" }, fresh: true });
		const recorded = [{ type: "message" }, entry({ runId: OTHER, manifest: "m0" }), entry({ runId: RUN, manifest: "m1" })];
		deepStrictEqual(m.ws.resolveWorkspace(recorded, "m1", () => OTHER), { binding: { state: "bound", runId: RUN, manifest: "m1" }, fresh: false });
		deepStrictEqual(m.ws.resolveWorkspace(recorded, "m2", () => OTHER), { binding: { state: "changed", runId: RUN, manifest: "m1" }, fresh: false });
		for (const bad of [{ runId: "../x", manifest: "m1" }, { runId: RUN }, { manifest: "m1" }, null, "x"])
			deepStrictEqual(m.ws.resolveWorkspace([entry(bad)], "m1", () => OTHER), { binding: { state: "bound", runId: OTHER, manifest: "m1" }, fresh: true });
		deepStrictEqual(m.ws.resolveWorkspace([{ type: "custom", customType: "other", data: { runId: RUN, manifest: "m1" } }], "m1", () => OTHER).fresh, true);
	} },
	{ name: "T19 folders: the workspace's real .omo areas are made without following a link; a planted link refuses the binding and nothing is made through it", run: (m) => {
		const root = temp("ws");
		m.ws.makeWorkspace(root, ["a", "knowledge"], RUN);
		for (const area of m.ws.WORKSPACE_AREAS) {
			const path = join(root, "a", "knowledge", "outputs", ".skill-workspaces", RUN, ".omo", area);
			ok(lstatSync(path).isDirectory() && !lstatSync(path).isSymbolicLink(), area);
		}
		const outside = temp("outside"), linked = temp("linked");
		mkdirSync(join(linked, "a", "knowledge", "outputs"), { recursive: true });
		symlinkSync(outside, join(linked, "a", "knowledge", "outputs", ".skill-workspaces"));
		throws(() => m.ws.makeWorkspace(linked, ["a", "knowledge"], RUN));
		deepStrictEqual(readdirSync(outside), []);
	} },
	{ name: "T19 launch: the workspace copy is the working folder, packages are read-only copies of the bound bytes, and a changed snapshot refuses the launch", run: (m) => {
		const root = temp("launch"), snapshots = temp("snap");
		const script = join(snapshots, "run.mjs");
		writeFileSync(script, "console.log(1)\n");
		const launch = { cwd: ["outputs", ".skill-workspaces", RUN], packages: [{ name: "ulw-plan", files: [{ path: "scripts/run.mjs", snapshot: script, digest: sha("console.log(1)\n") }] }] };
		const { cwd, env } = m.exec.prepareSkillLaunch(root, launch);
		strictEqual(cwd, join(root, "outputs", ".skill-workspaces", RUN));
		for (const area of m.ws.WORKSPACE_AREAS) ok(statSync(join(cwd, ".omo", area)).isDirectory(), area);
		const copied = join(root, m.exec.SKILL_PACKAGES, "ulw-plan", "scripts", "run.mjs");
		strictEqual(readFileSync(copied, "utf8"), "console.log(1)\n");
		strictEqual(statSync(copied).mode & 0o777, 0o400);
		deepStrictEqual(env, { ZGW_SKILL_WORKSPACE: cwd, ZGW_SKILL_PACKAGES: join(root, m.exec.SKILL_PACKAGES), ZGW_SKILL_RUNTIME: m.exec.SCRIPT_RUNTIME, BUN_BE_BUN: "1" });
		throws(() => m.exec.prepareSkillLaunch(temp("changed"), { ...launch, packages: [{ ...launch.packages[0]!, files: [{ ...launch.packages[0]!.files[0]!, digest: sha("x") }] }] }),
			/skill_changed:ulw-plan/);
		throws(() => m.exec.prepareSkillLaunch(temp("name"), { ...launch, packages: [{ ...launch.packages[0]!, name: "../x" }] }), /agent_exec_skill_name/);
		throws(() => m.exec.prepareSkillLaunch(temp("path"), { ...launch, packages: [{ ...launch.packages[0]!, files: [{ ...launch.packages[0]!.files[0]!, path: "../x" }] }] }),
			/agent_exec_copy_target/);
	} },
	{ name: "T19 executor: a shell launch of a bound session starts in its workspace under the skill profile; media launches and unbound sessions are unchanged", run: async (m) => {
		const parent = temp("exec"), snapshots = temp("snap2");
		writeFileSync(join(snapshots, "run.mjs"), "x\n");
		const skill = { cwd: ["outputs", ".skill-workspaces", RUN], packages: [{ name: "ulw-plan", files: [{ path: "scripts/run.mjs", snapshot: join(snapshots, "run.mjs"), digest: sha("x\n") }] }] };
		const published: string[] = [];
		const executor = (workspace: () => typeof skill | null) => m.exec.createRestrictedExecutor({ parent, copyIn: (root) => { mkdirSync(join(root, "outputs")); },
			publish: (path) => { published.push(path.join("/")); return path.at(-1)!; }, stopProcesses: async () => 0, trash: async (root) => removeOwnedTemp(root), workspace });
		const bash = await executor(() => skill).prepare({ kind: "bash" });
		strictEqual(bash.cwd, join(bash.env.HOME!, "outputs", ".skill-workspaces", RUN));
		strictEqual(bash.env.ZGW_SKILL_RUNTIME, m.exec.SCRIPT_RUNTIME);
		ok(bash.args.includes("-p") && !bash.args.includes("-f") && bash.args.includes(`SCRIPT_RUNTIME=${m.exec.SCRIPT_RUNTIME}`));
		ok(bash.args.includes(`ZGW_SKILL_WORKSPACE=${bash.cwd}`));
		writeFileSync(join(bash.cwd, ".omo", "plans", "p.md"), "plan\n");
		await bash.release({ exitCode: 0 });
		deepStrictEqual(published, [`outputs/.skill-workspaces/${RUN}/.omo/plans/p.md`]);
		for (const [kind, source] of [["media", () => skill], ["bash", () => null]] as const) {
			const launch = await executor(source).prepare({ kind });
			strictEqual(launch.cwd, launch.env.HOME, kind);
			ok(launch.args.includes("-f") && !launch.args.includes("-p") && !launch.args.some((arg) => arg.startsWith("SCRIPT_RUNTIME=")), kind);
			strictEqual(launch.env.ZGW_SKILL_RUNTIME, undefined);
			await launch.release({ exitCode: 0 });
		}
	} },
	{ name: "T19 peer launch: a launch whose copy returns its own publisher publishes only through it; an ordinary launch uses the executor's publish", run: async (m) => {
		const parent = temp("peerexec"), viaPeer: string[] = [], viaPublic: string[] = [];
		const executor = (peer: boolean) => m.exec.createRestrictedExecutor({ parent, stopProcesses: async () => 0, trash: async (root) => removeOwnedTemp(root),
			copyIn: (root) => {
				mkdirSync(join(root, "outputs"));
				return peer ? (parts: readonly string[]) => { viaPeer.push(parts.join("/")); return parts.join("/"); } : undefined;
			},
			publish: (parts) => { viaPublic.push(parts.join("/")); return parts.join("/"); } });
		for (const peer of [true, false]) {
			const launch = await executor(peer).prepare({ kind: "bash" });
			writeFileSync(join(launch.cwd, "outputs", `${peer ? "peer" : "plain"}.md`), "x\n");
			const released = await launch.release({ exitCode: 0 });
			deepStrictEqual(released.published, [`outputs/${peer ? "peer" : "plain"}.md`]);
		}
		deepStrictEqual([viaPeer, viaPublic], [["outputs/peer.md"], ["outputs/plain.md"]]);
	} },
	{ name: "T19 peer child files: a peer request's child reads and writes outputs/ as the request's outputs, writes nothing else, and reads the rest in place", run: async (m) => {
		const knowledge = temp("peerk"), written: string[] = [], stored = new Map<string, Buffer>([["outputs/old.md", Buffer.from("OLD")]]);
		mkdirSync(join(knowledge, "notes"));
		writeFileSync(join(knowledge, "notes", "n.md"), "NOTE");
		const peer = { root: temp("peerr"), read: (parts: readonly string[]) => { const bytes = stored.get(parts.join("/")); if (!bytes) throw new Error("missing"); return bytes; },
			write: (parts: readonly string[], bytes: Uint8Array) => { written.push(parts.join("/")); stored.set(parts.join("/"), Buffer.from(bytes)); } };
		const ops = m.files.peerFileOperations(peer, knowledge);
		await ops.write.writeFile(join(knowledge, "outputs", "a.md"), "A");
		await ops.edit.writeFile(join(knowledge, "outputs", "sub", "b.md"), "B");
		deepStrictEqual(written, ["outputs/a.md", "outputs/sub/b.md"]);
		for (const path of [join(knowledge, "notes", "x.md"), join(knowledge, "MEMORY.md"), join(knowledge, "..", "outside.md")]) {
			await m.files.peerFileOperations(peer, knowledge).write.writeFile(path, "X").then(() => { throw new Error(`written:${path}`); }, (error: Error) => ok(/path_forbidden/.test(error.message), path));
		}
		strictEqual(existsSync(join(knowledge, "outputs")), false);
		strictEqual((await ops.read.readFile(join(knowledge, "outputs", "old.md"))).toString(), "OLD");
		strictEqual((await ops.edit.readFile(join(knowledge, "notes", "n.md"))).toString(), "NOTE");
		await ops.read.access(join(knowledge, "outputs", "a.md"));
		await ops.read.access(join(knowledge, "outputs", "none.md")).then(() => { throw new Error("missing output accessible"); }, () => undefined);
		strictEqual(await ops.read.detectImageMimeType(join(knowledge, "outputs", "a.md")), null);
		await ops.write.mkdir(join(knowledge, "outputs"));
		await ops.write.mkdir(join(knowledge, "outputs", "sub"));
		await ops.write.mkdir(join(knowledge, "notes", "deep")).then(() => { throw new Error("mkdir outside outputs"); }, (error: Error) => ok(/path_forbidden/.test(error.message)));
	} },
	{ name: "T19 peer outputs: a peer request's binding writes only its own outputs/ under the request folder, keeps the workspace rule, and refuses once the request closed", run: (m) => {
		const root = temp("peerroot"), request = "req-1";
		let peer = false, closed = false, locks = 0, requestId: string | null = request;
		const control = { installSnapshots: () => {}, isPeer: () => peer, capture: () => ({ requestId, binding: { agentId: "b", lifecycleEpoch: 1 },
			assertWritable: () => { if (closed) throw new Error("request_blocked"); } }) };
		const snapshots = new m.files.CollaborationSnapshots({ root, control: control as never, queue: (_path, action) => action(), assertKnowledgeLock: () => { locks++; },
			workspaceDenial: (parts) => parts[1] === ".skill-workspaces" && parts[2] !== "run" ? "agent_skill_workspace_foreign" : undefined });
		strictEqual(snapshots.peerOutputs(), undefined);
		peer = true;
		const bound = snapshots.peerOutputs()!, folder = join(root, ".collaboration", "work", "b", "1", request);
		strictEqual(bound.root, folder);
		bound.write(["outputs", "x.md"], Buffer.from("X"));
		bound.write(["outputs", ".skill-workspaces", "run", "p.md"], Buffer.from("P"));
		deepStrictEqual([readFileSync(join(folder, "outputs", "x.md"), "utf8"), bound.read(["outputs", "x.md"]).toString()], ["X", "X"]);
		ok(existsSync(join(folder, "outputs", ".skill-workspaces", "run", "p.md")) && !existsSync(join(root, "outputs")) && locks > 0);
		const refused = (parts: readonly string[], reason: RegExp) => throws(() => bound.write(parts, Buffer.from("N")), (error: Error) => reason.test(error.message) || reason.test(String((error as { code?: string }).code)));
		refused(["notes", "n.md"], /path_forbidden/);
		refused(["outputs", "..", "x.md"], /path_forbidden/);
		refused(["outputs", ".skill-workspaces", "other", "p.md"], /agent_skill_workspace_foreign/);
		closed = true;
		refused(["outputs", "x.md"], /request_blocked/);
		strictEqual(readFileSync(join(folder, "outputs", "x.md"), "utf8"), "X");
		closed = false; requestId = null;
		throws(() => snapshots.peerOutputs(), (error: Error) => /read_only_continuation/.test(error.message) || (error as { code?: string }).code === "read_only_continuation");
	} },
	{ name: "T19 child file registry: the provider a session installs is the one its children ask, until it is released (a later install wins)", run: (m) => {
		const registry = () => (globalThis as unknown as Record<symbol, WeakMap<object, () => unknown>>)[Symbol.for("senpi.agentChildFiles")];
		const session = {}, first = () => undefined, second = () => undefined;
		const releaseFirst = m.engine.installChildFileOperations(session, first);
		strictEqual(registry()?.get(session), first);
		const releaseSecond = m.engine.installChildFileOperations(session, second);
		releaseFirst();
		strictEqual(registry()?.get(session), second);
		releaseSecond();
		strictEqual(registry()?.get(session), undefined);
	} },
	{ name: "T19 bind: a skill's script named by its skill root and the script's relative imports are bound; unused package files and bare imports are not", run: (m) => {
		deepStrictEqual(m.control.scriptImports("import a from \"./a.mjs\";\nimport \"../b.js\";\nconst c = await import('./c.mjs');\nrequire(\"./d.cjs\");\nimport x from \"node:fs\";\nimport y from \"/abs.mjs\";"),
			["./a.mjs", "../b.js", "./c.mjs", "./d.cjs"]);
		deepStrictEqual(m.control.skillReferences("node \"<skill-root>/scripts/x.mjs\" and $SKILL_DIR/scripts/y.mjs; ${SKILL_DIR}/z.py. <skill-dir>/w.sh").map((ref) => ref.target),
			["scripts/x.mjs", "scripts/y.mjs", "z.py", "w.sh"]);
		const pkg = skillPackage();
		const manifest = m.control.bindSkills({ allowed: ["ulw-plan"], registrations: [{ name: "ulw-plan", filePath: pkg.filePath }], untrusted: [], into: temp("into"),
			limits: m.control.SKILL_LIMITS });
		// A skill-root path named in a nested markdown file is still from the package root, not from that file's folder.
		deepStrictEqual(manifest.bindings.get("ulw-plan")?.resources.map((resource) => resource.path).sort(),
			["references/how.md", "scripts/deep.mjs", "scripts/lib.mjs", "scripts/run.mjs"]);
	} },
	{ name: "T19 wiring: a bound session gets its workspace (recorded, real folders, prompt, state), its writes follow the rule, and its shell launch starts there", run: async (m) => {
		await boundSession(m, true, async (session, prompt, pkg) => {
			const runId = runIdOf(prompt);
			ok(runId !== null, "prompt names the workspace");
			deepStrictEqual(session.api.entries.filter((entry) => entry.name === m.ws.WORKSPACE_ENTRY).map((entry) => (entry.data as { runId: string }).runId), [runId]);
			ok(statSync(join(session.knowledge, "outputs", ".skill-workspaces", runId!, ".omo", "plans")).isDirectory());
			const state = await session.api.rpcHandlers.get("zgw.agent_skills")?.() as { workspace: { state: string; runId: string }; skills: { requires: { id: string } | null; resources: number }[] };
			deepStrictEqual([state.workspace.state, state.workspace.runId, state.skills[0]?.requires?.id, state.skills[0]?.resources], ["bound", runId, "S23", 4]);
			strictEqual(await call(session, `outputs/.skill-workspaces/${runId}/.omo/plans/p.md`), undefined);
			strictEqual(await call(session, "outputs/report.md"), undefined);
			strictEqual(reasonOf(await call(session, `outputs/.skill-workspaces/${OTHER}/.omo/plans/p.md`)), m.ws.WORKSPACE_REASONS.foreign);
			strictEqual(reasonOf(await call(session, `outputs/.skill-workspaces/${runId}/run.sh`)), m.ws.WORKSPACE_REASONS.artifact);
			strictEqual(reasonOf(await call(session, ".omo/plans/p.md")), m.control.WRITE_SCOPE_REASON);
			// A later turn keeps the issued workspace: no second run, no second record.
			strictEqual(runIdOf(promptOf(await session.api.emit("before_agent_start", promptEvent([{ name: "ulw-plan", filePath: join(pkg.root, "SKILL.md") }])))), runId);
			strictEqual(session.api.entries.filter((entry) => entry.name === m.ws.WORKSPACE_ENTRY).length, 1);
			const launch = await launchOf(session);
			strictEqual(launch.cwd, join(launch.env.HOME!, "outputs", ".skill-workspaces", runId!));
			ok(existsSync(join(launch.env.ZGW_SKILL_PACKAGES!, "ulw-plan", "scripts", "lib.mjs")));
			await launch.release({ exitCode: 0 });
			// The package changes on disk after the binding: the next launch still starts in the workspace but carries no copy of it.
			writeFileSync(join(pkg.root, "scripts", "lib.mjs"), "export function make() { return 1; }\n");
			const changed = await launchOf(session);
			strictEqual(changed.cwd, join(changed.env.HOME!, "outputs", ".skill-workspaces", runId!));
			deepStrictEqual(readdirSync(changed.env.ZGW_SKILL_PACKAGES!), []);
			// Only the left-out skill is reported, once per launch that leaves it out.
			deepStrictEqual(session.api.emitted.filter((event) => event.name === "zgw.agent_warning").map((event) => (event.data as { code: string }).code)
				.filter((code) => code.includes("ulw-plan")), ["skill_changed:ulw-plan"]);
			await changed.release({ exitCode: 0 });
		});
	} },
	{ name: "F4-B3 launch: a bound skill that imports an SDK root agents never get gives the shell no package and the model no body", run: async (m) => {
		const toolkit = "```js\nconst { agentToolkit } = await import(`${env(\"OMO_AGENT_TOOLKIT_SDK_ROOT\")}/sdk.js`)\n```\n";
		await boundSession(m, true, async (session, prompt) => {
			ok(!prompt.includes("scripts/run.mjs"), "the skill body is not in the prompt");
			const state = await session.api.rpcHandlers.get("zgw.agent_skills")?.() as { skills: { name: string; state: string }[] };
			deepStrictEqual(state.skills.map((entry) => [entry.name, entry.state]), [["ulw-plan", "missing_sdk"]]);
			const launch = await launchOf(session);
			deepStrictEqual(readdirSync(launch.env.ZGW_SKILL_PACKAGES!), []);
			ok(session.api.emitted.some((event) => event.name === "zgw.agent_warning" && (event.data as { code: string }).code === "skill_missing_sdk:ulw-plan"));
			await launch.release({ exitCode: 0 });
		}, toolkit);
	} },
	{ name: "T19 unbound: a session that binds no skill has no workspace, refuses writes under .skill-workspaces, and gets the same tools as one with a skill", run: async (m) => {
		const active: string[][] = [];
		await boundSession(m, true, async (session) => { active.push([...session.api.active]); });
		await boundSession(m, false, async (session, prompt) => {
			active.push([...session.api.active]);
			strictEqual(runIdOf(prompt), null);
			ok(!prompt.includes("<agent-skill-workspace>"));
			strictEqual(reasonOf(await call(session, `outputs/.skill-workspaces/${RUN}/.omo/plans/p.md`)), m.ws.WORKSPACE_REASONS.unbound);
			deepStrictEqual(session.api.entries.filter((entry) => entry.name === m.ws.WORKSPACE_ENTRY), []);
			// Its shell launch is the plain one: the root as working folder, the base profile, no skill environment.
			const launch = await launchOf(session);
			strictEqual(launch.cwd, launch.env.HOME);
			ok(launch.args.includes("-f") && !launch.args.includes("-p"));
			strictEqual(launch.env.ZGW_SKILL_RUNTIME, undefined);
			await launch.release({ exitCode: 0 });
		});
		deepStrictEqual(active[0], active[1]);
	} },
	{ name: "T19 requirements: tools, children and SDK roots come from code in the bound texts, never from prose; the id and outputs are the inventory's", run: (m) => {
		const loop = m.requirements.skillRequirement("ulw-loop", ["Use the `task` tool with subagent_type: \"explore\" or task(category=\"quick\"), then team_create({ name }).\n" +
			"const sdk = await import(`${env(\"OMO_AGENT_TOOLKIT_SDK_ROOT\")}/sdk.js`);", "Ask a native `plan-reviewer`. In prose: eval, write, workflow and librarian."], 2, 1);
		deepStrictEqual(loop, { id: "S09", resources: "package", tools: ["task", "team_create"], outputs: ["workspace"], children: ["category", "explore", "plan-reviewer", "team"],
			sdk: [{ root: "OMO_AGENT_TOOLKIT_SDK_ROOT", approved: false }], runtime: "script" });
		deepStrictEqual(m.requirements.skillRequirement("mass-ulw", ["`${env(\"OMO_DAG_SDK_ROOT\")}` then tool.workflow({ nodes })"], 0, 3),
			{ id: "S06", resources: "body", tools: ["workflow"], outputs: ["workspace"], children: [], sdk: [{ root: "OMO_DAG_SDK_ROOT", approved: true }], runtime: "sdk" });
		deepStrictEqual(m.requirements.skillRequirement("t19-user-skill", ["plain words: task, bash, explore"], 0, 0),
			{ id: null, resources: "body", tools: [], outputs: ["none"], children: [], sdk: [], runtime: "none" });
		const ids = Object.values(m.requirements.SKILL_ENTRIES).map((entry) => entry.id);
		// S04 (dag-library) went into mass-ulw with engine 5.1.188.
		deepStrictEqual(ids.sort(), Array.from({ length: 33 }, (_, index) => `S${String(index + 1).padStart(2, "0")}`).filter((id) => id !== "S04"));
		deepStrictEqual([m.requirements.SKILL_ENTRIES.bun?.id, m.requirements.SKILL_ENTRIES["bun-1-4"]], ["S29", undefined]);
	} },
	{ name: "F4-B3 requirements: an SDK root named as a code span counts like env(); only the roots agents never get are unapproved", run: (m) => {
		// init-deep's form: the DAG SDK named only as a code span; the session must get its root (runtime sdk) and the workflow tool every
		// DAG SDK call goes through (sorted in with the tools the text names).
		deepStrictEqual(m.requirements.skillRequirement("init-deep", ["Build and start the run in one eval JS cell with the dag SDK (`OMO_DAG_SDK_ROOT`). Track it with `todo`."], 0, 0),
			{ id: "S05", resources: "body", tools: ["todo", "workflow"], outputs: ["outputs"], children: [], sdk: [{ root: "OMO_DAG_SDK_ROOT", approved: true }], runtime: "sdk" });
		// A code span of another OMO_ name that is not an SDK root, and an SDK root in plain prose, are not requirements.
		deepStrictEqual(m.requirements.skillRequirement("t19-user-skill", ["Set `OMO_HOME` first. The OMO_AGENT_TOOLKIT_SDK_ROOT is described in prose."], 0, 0).sdk, []);
		const both = m.requirements.skillRequirement("ulw-research", ["The SDK at `OMO_AGENT_TOOLKIT_SDK_ROOT`; then `${env(\"OMO_DAG_SDK_ROOT\")}/sdk.js`."], 0, 0);
		deepStrictEqual(both.sdk, [{ root: "OMO_AGENT_TOOLKIT_SDK_ROOT", approved: false }, { root: "OMO_DAG_SDK_ROOT", approved: true }]);
		// Only the DAG SDK maps to a tool; the toolkit root adds none, and a tool the text already names is not repeated.
		deepStrictEqual(both.tools, ["workflow"]);
		deepStrictEqual(m.requirements.skillRequirement("mass-ulw", ["`${env(\"OMO_DAG_SDK_ROOT\")}` and tool.workflow({ nodes })"], 0, 0).tools, ["workflow"]);
		deepStrictEqual(m.requirements.skillRequirement("ulw-loop", ["`${env(\"OMO_AGENT_TOOLKIT_SDK_ROOT\")}` with `todo`"], 0, 0).tools, ["todo"]);
		deepStrictEqual(m.requirements.unapprovedSdkRoots(both), ["OMO_AGENT_TOOLKIT_SDK_ROOT"]);
		deepStrictEqual(m.requirements.unapprovedSdkRoots(m.requirements.skillRequirement("mass-ulw", ["`${env(\"OMO_DAG_SDK_ROOT\")}`"], 0, 0)), []);
	} },
	{ name: "T19 imports: a script's relative import is bound as Bun resolves it (exact file, with a module extension, a folder's index); a missing one is recorded", run: (m) => {
		const root = join(temp("imp"), "frontend");
		mkdirSync(join(root, "scripts", "rules"), { recursive: true });
		writeFileSync(join(root, "SKILL.md"), "---\nname: frontend\ndescription: t19 guard\n---\nRun `bun $SKILL_DIR/scripts/cli.ts`.\n");
		writeFileSync(join(root, "scripts", "cli.ts"), "import { a } from \"./config\";\nimport * as r from \"./rules\";\nimport e from \"./exact.mjs\";\nimport g from \"./gone\";\nimport d from \"./data\";\n");
		// An exact file wins over a same-named module with an extension.
		writeFileSync(join(root, "scripts", "data"), "export default 2;\n");
		writeFileSync(join(root, "scripts", "data.ts"), "export default 3;\n");
		writeFileSync(join(root, "scripts", "config.ts"), "export const a = 1;\n");
		writeFileSync(join(root, "scripts", "rules", "index.ts"), "export {};\n");
		writeFileSync(join(root, "scripts", "exact.mjs"), "export default 1;\n");
		const binding = m.control.bindSkills({ allowed: ["frontend"], registrations: [{ name: "frontend", filePath: join(root, "SKILL.md") }], untrusted: [], into: temp("into"),
			limits: m.control.SKILL_LIMITS }).bindings.get("frontend")!;
		deepStrictEqual(binding.resources.map((resource) => resource.path).sort(), ["scripts/cli.ts", "scripts/config.ts", "scripts/data", "scripts/exact.mjs", "scripts/rules/index.ts"]);
		deepStrictEqual(binding.missing, ["scripts/gone"]);
		strictEqual(binding.requirement.runtime, "script");
	} },
	{ name: "T19 SDK roots: the binding event names only the approved SDK roots a bound skill imports; an unapproved or absent one gives none", run: (m) => {
		const bound = (body: string) => {
			const root = join(temp("sdk"), "mass-ulw");
			mkdirSync(root, { recursive: true });
			writeFileSync(join(root, "SKILL.md"), `---\nname: mass-ulw\ndescription: t19 guard\n---\n${body}\n`);
			return m.control.skillBinding(m.control.bindSkills({ allowed: ["mass-ulw"], registrations: [{ name: "mass-ulw", filePath: join(root, "SKILL.md") }],
				untrusted: [], into: temp("into"), limits: m.control.SKILL_LIMITS }), "t19-session").sdkRoots;
		};
		deepStrictEqual(bound("`${env(\"OMO_DAG_SDK_ROOT\")}/sdk.js`"), ["OMO_DAG_SDK_ROOT"]);
		deepStrictEqual(bound("`${env(\"OMO_AGENT_TOOLKIT_SDK_ROOT\")}/sdk.js`"), []);
		deepStrictEqual(bound("no SDK"), []);
		deepStrictEqual(m.control.skillBinding(null, "t19-session").sdkRoots, []);
	} },
	// F1-B1: the facts the per-skill H flows (agent-skill-registry.contract.test.ts) derive their grants and steps from.
	{ name: "F1-B1 grant classes: every tool a skill flow runs is a grantable engine or _ast_grep row with the adapter that scopes it", run: (m) => {
		const row = (name: string) => m.catalog.CATALOG.find((entry) => entry.exposedName === name)!;
		const shape = (name: string) => { const e = row(name); return [e.sourceKind, e.ownerId, e.kind, e.restrictionAdapter, e.operations[0], e.grantable, e.bootstrap]; };
		for (const name of ["read", "find", "ls", "grep"]) deepStrictEqual(shape(name), ["builtin", "engine", "file_read", "path_scope", "read", true, false], name);
		for (const name of ["write", "edit"]) deepStrictEqual(shape(name), ["builtin", "engine", "file_write", "path_scope", "write", true, false], name);
		for (const name of ["bash", "eval", "monitor"]) deepStrictEqual(shape(name), ["builtin", "engine", "exec", "restricted_exec", "execute", true, false], name);
		for (const name of ["bash_output", "kill_bash"]) deepStrictEqual(shape(name), ["builtin", "engine", "exec_control", "owned_exec_handle", "control_owned", true, false], name);
		for (const name of ["task", "task_send", "task_cancel", "task_output", "workflow", "team_create", "team_delete", "task_create", "task_get", "task_list", "task_update"])
			deepStrictEqual(shape(name), ["builtin", "engine", "subtask", "owned_child", "control_owned", true, false], name);
		for (const name of ["todo", "create_goal", "update_goal", "get_goal"]) deepStrictEqual(shape(name), ["builtin", "engine", "self_state", "self_state", "self", true, false], name);
		for (const name of ["lsp_diagnostics", "lsp_find_references", "lsp_symbols"]) deepStrictEqual(shape(name), ["builtin", "engine", "lsp", "path_scope", "read", true, false], name);
		for (const name of ["mcp__ast_grep_search", "mcp__ast_grep_scan"]) deepStrictEqual(shape(name), ["mcp", "_ast_grep", "mcp_ast", "path_scope", "read", true, false], name);
		deepStrictEqual(shape("mcp__ast_grep_rewrite"), ["mcp", "_ast_grep", "mcp_ast", "path_scope", "write", true, false]);
		deepStrictEqual(shape("show_html_page"), ["builtin", "engine", "display", "display_surface", "display", true, false]);
		deepStrictEqual(shape("look_at"), ["builtin", "engine", "media", "media_io", "inspect", true, false]);
		deepStrictEqual(shape("tool_search"), ["builtin", "engine", "discovery", "metadata_only", "search_metadata", true, false]);
		deepStrictEqual(shape("request_user_input"), ["builtin", "engine", "communication", "metadata_only", "ask", true, false]);
	} },
	{ name: "F1-B1 never granted: the internal exa search, the MCP proxy, adapterless browser tools and not-provided tools stay ungrantable", run: (m) => {
		const row = (name: string) => m.catalog.CATALOG.find((entry) => entry.exposedName === name)!;
		for (const name of ["web_search_exa", "mcp", "computer", "omo_browser_bridge", "omo_desktop_toolkit", "thread_bind", "thread_bindings",
			"thread_restart", "thread_retract", "stop_session", "devices", "harnesses"]) strictEqual(row(name).grantable, false, name);
		deepStrictEqual([row("thread_bind").availability, row("thread_unbind").availability, row("thread_list").availability], ["not_provided", "not_provided", "registered"]);
		for (const name of ["webfetch", "web_search", "generate_image", "thread_list", "thread_close", "zgw_aside"]) strictEqual(row(name).grantable, true, name);
		deepStrictEqual([row("web_search_exa").availability, row("web_search_exa").restrictionAdapter], ["internal_provider", "not_grantable"]);
	} },
	{ name: "F1-B1 asking without a grant: ask_user_question and the permission tools are bootstrap; role-only work tools never reach an agent", run: (m) => {
		const row = (name: string) => m.catalog.CATALOG.find((entry) => entry.exposedName === name)!;
		for (const name of ["ask_user_question", "zgw_tool_catalog", "zgw_tool_request", "zgw_tool_status"]) strictEqual(row(name).bootstrap, true, name);
		for (const name of ["request_user_input", "read", "task", "zgw_aside", "zgw_agent_history_search"]) strictEqual(row(name).bootstrap, false, name);
		deepStrictEqual(["js_kernel_guard", "zgw_work_report", "zgw_merge"].map((name) => row(name).roleOnly), ["work", "work", "work"]);
		strictEqual(row("read").roleOnly, null);
	} },
	{ name: "F1-B1 children: a team child follows team_create alone, a category child needs a quoted category value, a backticked or subagent_type agent counts", run: (m) => {
		const of = (text: string) => m.requirements.skillRequirement("hyperplan", [text], 0, 0);
		deepStrictEqual(of("call team_create({ inline_spec })").children, ["team"]);
		deepStrictEqual(of("call `team_delete` then team members in prose").children, []);
		deepStrictEqual(of("task(category=\"deep\") and task(category: 'quick')").children, ["category"]);
		deepStrictEqual(of("a category = deep in prose; category: none").children, []);
		deepStrictEqual(of("task(subagent_type=\"oracle\"), a `omo-native-gate-reviewer`, an oracle in prose").children, ["omo-native-gate-reviewer", "oracle"]);
	} },
	{ name: "F1-B1 runtime: an approved SDK makes a skill an SDK skill even with scripts; an unapproved one keeps the script or none runtime", run: (m) => {
		const of = (text: string, scripts: number) => m.requirements.skillRequirement("mass-ulw", [text], scripts, scripts);
		const dag = "`${env(\"OMO_DAG_SDK_ROOT\")}/sdk.js`", kit = "`${env(\"OMO_AGENT_TOOLKIT_SDK_ROOT\")}/sdk.js`";
		deepStrictEqual([of(dag, 2).runtime, of(dag, 0).runtime, of(kit, 2).runtime, of(kit, 0).runtime, of("none", 1).runtime, of("none", 0).runtime],
			["sdk", "sdk", "script", "none", "script", "none"]);
		deepStrictEqual(of(`${kit} ${dag}`, 0).sdk, [{ root: "OMO_AGENT_TOOLKIT_SDK_ROOT", approved: false }, { root: "OMO_DAG_SDK_ROOT", approved: true }]);
	} },
	{ name: "F1-B1 eval tools: tool.<name>( and backticked names count as tools a flow must grant, a name in prose does not", run: (m) => {
		const of = (text: string) => m.requirements.skillRequirement("debugging", [text], 0, 0).tools;
		deepStrictEqual(of("await tool.monitor({ command }) then `kill_bash` and bash_output({ bash_id })"), ["bash_output", "kill_bash", "monitor"]);
		deepStrictEqual(of("monitor the run, kill_bash later, bash_output in prose"), []);
		deepStrictEqual(of("lsp_symbols(scope=x) and mcp__ast_grep_search({ pattern })"), ["lsp_symbols", "mcp__ast_grep_search"]);
	} },
	{ name: "F1-B1 inventory: resources are a package only with bound files, and the id and outputs come from the inventory entry", run: (m) => {
		const of = (name: string, resources: number) => m.requirements.skillRequirement(name, ["text"], resources, 0);
		deepStrictEqual([of("visualize", 0).resources, of("visualize", 1).resources, of("visualize", 7).resources], ["body", "package", "package"]);
		deepStrictEqual([of("visualize", 0).id, of("visualize", 0).outputs], ["S12", ["outputs"]]);
		deepStrictEqual([of("ulw-execute", 0).id, of("ulw-execute", 0).outputs], ["S20", ["workspace"]]);
		deepStrictEqual([of("git", 0).outputs, of("t19-unknown", 0).id, of("t19-unknown", 0).outputs], [["none"], null, ["none"]]);
	} },
	{ name: "T19 fingerprint: a first-turn rebind that changes the bound manifest recomputes the PV-12 fingerprint; a turn without a change keeps it", run: async (m) => {
		const pkg = skillPackage();
		await withAgent(m.control, async (f) => {
			const state = async () => await f.api.rpcHandlers.get("zgw.agent_skills")?.() as { manifest: string | null; fingerprint: string | null };
			const before = await state();
			await f.api.emit("before_agent_start", promptEvent([{ name: "ulw-plan", filePath: pkg.filePath }]));
			const rebound = await state();
			ok(before.fingerprint !== null && rebound.fingerprint !== null);
			ok(rebound.manifest !== before.manifest, "the late registration rebinds");
			ok(rebound.fingerprint !== before.fingerprint, "the fingerprint follows the new manifest");
			await f.api.emit("before_agent_start", promptEvent([{ name: "ulw-plan", filePath: pkg.filePath }]));
			strictEqual((await state()).fingerprint, rebound.fingerprint);
		}, { extra: "skills: [ulw-plan]" });
	} },
	{ name: "T19 issued: once a turn issued the workspace, an allowed skill that registers later changes neither the manifest nor the workspace", run: async (m) => {
		const pkg = skillPackage(), late = join(temp("late"), "t19-late");
		mkdirSync(late, { recursive: true });
		writeFileSync(join(late, "SKILL.md"), "---\nname: t19-late\ndescription: t19 guard\n---\nPlain words.\n");
		await withAgent(m.control, async (f) => {
			const state = async () => await f.api.rpcHandlers.get("zgw.agent_skills")?.() as { manifest: string | null; workspace: { state: string; runId: string } };
			const first = { name: "ulw-plan", filePath: pkg.filePath };
			await f.api.emit("before_agent_start", promptEvent([first]));
			const issued = await state();
			strictEqual(issued.workspace.state, "bound");
			await f.api.emit("before_agent_start", promptEvent([first, { name: "t19-late", filePath: join(late, "SKILL.md") }]));
			const after = await state();
			deepStrictEqual([after.manifest, after.workspace], [issued.manifest, issued.workspace]);
		}, { extra: "skills: [ulw-plan, t19-late]" });
	} },
];
