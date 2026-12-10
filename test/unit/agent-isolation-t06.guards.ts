import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Fixture from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Guards for plan agent-isolation-review-20261114 todo 6 (the real registered-path failure fixture). The fixture module is a
// parameter so the mutation run loads a mutated copy of test/fixtures/agent-tool-engine.ts. Every guard goes through the
// fixture's own entry points (buildEngineClone on the E1 source, startAgentToolEngine, the fetch guard it installs, its
// teardown receipt); none opens an engine session, so a guard run stays far inside the mutant limit.
export interface Modules { readonly fixture: typeof Fixture; readonly fixturePath: string; readonly reaperPath: string }

export async function load(_srcDir: string, rootDir: string): Promise<Modules> {
	const fixturePath = join(rootDir, "test/fixtures/agent-tool-engine.ts");
	return { fixture: await import(fixturePath) as typeof Fixture, fixturePath, reaperPath: join(rootDir, "test/fixtures/agent-tool-engine-reaper.ts") };
}

const FIXTURE = "test/fixtures/agent-tool-engine.ts";
const REAPER = "test/fixtures/agent-tool-engine-reaper.ts";
const T02_PATCH = "omo-5.1.79-agent-isolation-t02.patch";

/**
 * Fixture regions killed by GUARDS: the clone's missing-patch and copy refusals, the capability check, the network guard, the
 * receipt, the production-home sandbox apply, the abort reaper and the publication release route.
 */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FIXTURE, anchor: "\tif (libSystem().sandbox_init(", lines: 1 },
	// Bug 604: the read-only exceptions, the operator's ~/.agents/skills among them.
	{ file: FIXTURE, anchor: "export function homeGuardSpec(" },
	{ file: REAPER, anchor: "export function reapable(" },
	{ file: REAPER, anchor: "export async function readOrders(" },
	{ file: REAPER, anchor: "\t\t\tif (!existsSync(root)) continue;", lines: 2 },
	{ file: FIXTURE, anchor: "export async function releaseRoute(" },
	{ file: FIXTURE, anchor: "\t\tif (!existsSync(path)) throw new Error(`candidate_patch_missing:${patch}`);", lines: 1 },
	{ file: FIXTURE, anchor: "\tif (copy.exitCode !== 0) throw new Error(`engine_clone_failed:", lines: 1 },
	{ file: FIXTURE, anchor: "export function requireEngineCapabilities(" },
	{ file: FIXTURE, anchor: "export function guardedFetch(" },
	{ file: FIXTURE, anchor: "export function assertReleased(" },
];

async function scratch<T>(label: string, run: (dir: string) => T | Promise<T>): Promise<T> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), `t06-guard-${label}-`)));
	try { return await run(dir); }
	finally { removeOwnedTemp(dir); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "t06 clone: a candidate patch missing from the patch folder is refused before any copy", run: ({ fixture }) => scratch("patch", (dir) => {
		const patches = join(dir, "patches");
		mkdirSync(patches);
		throws(() => fixture.buildEngineClone(dir, fixture.engineSource(), patches), { message: `candidate_patch_missing:${T02_PATCH}` });
		strictEqual(existsSync(join(dir, "engine")), false);
	}) },
	{ name: "t06 clone: a source whose baseline hash differs is refused before any copy", run: ({ fixture }) => scratch("hash", (dir) => {
		const source = join(dir, "source");
		mkdirSync(source);
		throws(() => fixture.buildEngineClone(dir, source), { message: /^engine_hash_mismatch:node_modules\// });
		strictEqual(existsSync(join(dir, "engine")), false);
	}) },
	{ name: "t06 clone: a failed copy is refused as engine_clone_failed, never as a later hash or patch error", run: ({ fixture }) => scratch("copy", (dir) => {
		writeFileSync(join(dir, "engine"), "occupied");
		throws(() => fixture.buildEngineClone(dir, fixture.engineSource()), { message: /^engine_clone_failed:/ });
	}) },
	{ name: "t06 clone: a candidate patch the baseline already carries is refused before any copy", run: ({ fixture }) => scratch("in-base", (dir) => {
		const manifest = join(dir, "candidate.json");
		writeFileSync(manifest, JSON.stringify({ schema: 1, revision: 9, patchRoot: "node_modules", patches: ["omo-5.1.79-rpc-port.patch"],
			files: [{ path: "node_modules/@code-yeongyu/senpi/dist/main.js", originalSha256: "0".repeat(64), patchedSha256: "1".repeat(64) }] }));
		throws(() => fixture.buildEngineClone(dir, fixture.engineSource(), undefined, manifest), { message: "candidate_patch_in_base:omo-5.1.79-rpc-port.patch" });
		strictEqual(existsSync(join(dir, "engine")), false);
	}) },
	{ name: "t06 capability: an engine without the managed binding capability is refused by name", run: ({ fixture }) => {
		throws(() => fixture.requireEngineCapabilities(["agent_tool_authority"]), { message: "fixture_engine_capability_missing:agent_tool_authority_binding" });
		throws(() => fixture.requireEngineCapabilities(["agent_tool_authority_binding"]), { message: "fixture_engine_capability_missing:agent_tool_authority" });
		throws(() => fixture.requireEngineCapabilities(undefined), { message: "fixture_engine_capabilities_invalid" });
		fixture.requireEngineCapabilities(["multi_session", "agent_tool_authority", "agent_tool_authority_binding"]);
	} },
	{ name: "t06 network: only the fixture's own ports pass; another host or port and a redirect out are recorded and refused", run: async ({ fixture }) => {
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
			return new URL(request.url).pathname === "/out"
				? new Response(null, { status: 307, headers: { location: "http://127.0.0.1:1/v1/responses?key=hidden" } }) : new Response("ok");
		} });
		const port = server.port!;
		try {
			const external: Fixture.ExternalCall[] = [];
			const allowed: string[] = [];
			const guarded = fixture.guardedFetch(fetch, () => [port], external, allowed);
			const base = `http://127.0.0.1:${port}`;
			strictEqual(await (await guarded(`${base}/v1/responses`, { method: "POST", body: "{}" })).text(), "ok");
			await rejects(guarded("https://api.openai.com/v1/responses"), { message: "fixture_external_network_forbidden" });
			await rejects(guarded(`http://localhost:${port}/v1/responses`), { message: "fixture_external_network_forbidden" });
			await rejects(guarded(`http://127.0.0.1:${port + 1}/x?token=hidden`), { message: "fixture_external_network_forbidden" });
			await rejects(guarded(`${base}/out`), { message: "fixture_external_redirect" });
			deepStrictEqual(external, [{ url: "https://api.openai.com/v1/responses", reason: "host" }, { url: `http://localhost:${port}/v1/responses`, reason: "host" },
				{ url: `http://127.0.0.1:${port + 1}/x`, reason: "host" }, { url: "http://127.0.0.1:1/v1/responses", reason: "redirect" }]);
			deepStrictEqual(allowed, [`${base}/v1/responses`, `${base}/out`]);
		} finally { server.stop(true); }
	} },
	{ name: "t06 start: a start that fails before the engine opens leaves no temp root and restores env, cwd and fetch", run: ({ fixture }) => scratch("start", async (dir) => {
		const prefix = `t06-start-${randomUUID().slice(0, 8)}-`;
		const env = { ...process.env }, cwd = process.cwd(), realFetch = globalThis.fetch;
		const patches = join(dir, "patches");
		mkdirSync(patches);
		await rejects(fixture.startAgentToolEngine(prefix, { patchDir: patches }), { message: `candidate_patch_missing:${T02_PATCH}` });
		deepStrictEqual(readdirSync(tmpdir()).filter((name) => name.startsWith(fixture.fixtureRootPrefix(prefix))), []);
		deepStrictEqual({ ...process.env }, env);
		strictEqual(process.cwd(), cwd);
		strictEqual(globalThis.fetch, realFetch);
	}) },
	{ name: "t06 home guard: the kernel kills a process at a read or write of the home's files, the Trash and every other home folder included, and keeps only the worktree, the Bun folders, the read-only engine source, the ancestor listings and ps", run: ({ fixture, fixturePath }) => scratch("profile", async (dir) => {
		const home = join(dir, "home"), repo = join(home, "Developer", "repo"), source = join(home, ".zigmini", "omo", "E1"), tmp = join(dir, "tmp");
		for (const folder of [repo, source, join(home, "Documents"), tmp]) mkdirSync(folder, { recursive: true });
		// Bug 450: the only writable home folders are the worktree and Bun's own; no Trash or other home folder is an exception.
		deepStrictEqual(fixture.homeGuardSpec(home, repo, [source]).readWrite, [repo, join(home, ".bun"), join(home, "Library/Caches/bun")]);
		// Bug 604: the engine reads ~/.agents/skills on every start; that folder is readable, nothing in it is writable, its parent stays guarded.
		deepStrictEqual(fixture.homeGuardSpec(home, repo, [source]).readOnly, [source, join(home, ".CFUserTextEncoding"), join(home, ".agents", "skills")]);
		mkdirSync(join(home, ".agents", "skills", "fixture"), { recursive: true });
		writeFileSync(join(home, ".agents", "skills", "fixture", "SKILL.md"), "---\nname: fixture\n---\n");
		writeFileSync(join(home, ".agents", "other.txt"), "o");
		for (const [path, text] of [[join(home, ".zigmini", "secret.txt"), "s"], [join(repo, "file.txt"), "r"], [join(source, "package.json"), "{}"], [join(tmp, "plain.txt"), "p"]]) writeFileSync(path!, text!);
		// Each run is a child process: a sandbox can never be removed from the process that applied it, and a refused access kills it.
		const run = async (ops: readonly string[]) => {
			const child = Bun.spawn([process.execPath, "-e", PROFILE_CHILD], { env: { ...process.env, T06_PROFILE: JSON.stringify({ fixturePath, home, repo, source, ops }) },
				stdout: "pipe", stderr: "pipe", timeout: 30_000, killSignal: "SIGTERM" });
			const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
			await child.exited;
			return { done: out.includes("PROFILE_CHILD_DONE"), applied: out.includes("PROFILE_CHILD_APPLIED"), signal: child.signalCode, code: child.exitCode, err };
		};
		const allowed = await run(["homeList", "repoRead", "repoWrite", "sourceRead", "otherTmp", "ps", "agentsSkillsList", "agentsSkillsRead"]);
		deepStrictEqual({ done: allowed.done, code: allowed.code }, { done: true, code: 0 }, allowed.err);
		for (const op of ["homeFile", "homeWrite", "homeFolderWrite", "zigminiList", "sourceWrite", "agentsSkillsWrite", "agentsOtherRead"]) {
			deepStrictEqual({ op, ...(({ applied, done, signal }) => ({ applied, done, signal }))(await run([op])) }, { op, applied: true, done: false, signal: "SIGKILL" });
		}
		strictEqual(readFileSync(join(source, "package.json"), "utf8"), "{}");
		strictEqual(existsSync(join(home, "new.txt")), false);
		strictEqual(existsSync(join(home, "Documents", "t.txt")), false);
	}) },
	{ name: "t06 reaper: when the fixture process dies without releasing, its reaper stops what a root owns and moves each root to the Trash; after a release it touches nothing", run: ({ reaperPath }) => scratch("reaper", async () => {
		const tmp = realpathSync(tmpdir());
		const order = async (lines: readonly string[]) => {
			const reaper = Bun.spawn([process.execPath, reaperPath], { cwd: "/", stdin: "pipe", stdout: "pipe", stderr: "pipe", timeout: 30_000 });
			for (const line of lines) reaper.stdin.write(`${line}\n`);
			reaper.stdin.end();
			const [out, err, code] = await Promise.all([new Response(reaper.stdout).text(), new Response(reaper.stderr).text(), reaper.exited]);
			strictEqual(code, 0, err);
			const line = out.split("\n").find((text) => text.startsWith("AGENT_TOOL_FIXTURE_REAPED "));
			return line === undefined ? null : JSON.parse(line.slice("AGENT_TOOL_FIXTURE_REAPED ".length));
		};
		const root = realpathSync(mkdtempSync(join(tmp, "zgw-contract-t06-reap-")));
		const world = realpathSync(mkdtempSync(join(tmp, "attachment-api-t06-reap-")));
		const foreign = realpathSync(mkdtempSync(join(tmp, "t06-guard-foreign-")));
		const sleeper = Bun.spawn(["/bin/sleep", "120"], { cwd: root });
		try {
			// Released: nothing is touched even though roots were named.
			strictEqual(await order([`root ${root}`, `root ${world}`, "released"]), null);
			deepStrictEqual([existsSync(root), existsSync(world), sleeper.exitCode], [true, true, null]);
			// Not released: the contract root's process is stopped, both fixture roots go to the Trash, a foreign folder is never named.
			deepStrictEqual(await order([`root ${root}`, `root ${world}`, `root ${foreign}`]), { roots: 2, processes: 1, trashed: 2 });
			await sleeper.exited;
			deepStrictEqual([existsSync(root), existsSync(world), existsSync(foreign), sleeper.signalCode !== null], [false, false, true, true]);
		} finally {
			sleeper.kill("SIGKILL");
			for (const left of [root, world, foreign]) if (existsSync(left)) removeOwnedTemp(left);
		}
	}) },
	{ name: "t06 publication release: the real attachment service holds its final release at the barrier; a crash there releases nothing and frees the read, a revoke that lands while held wins", run: ({ fixture }) => scratch("release", async () => {
		const barriers = new fixture.Barriers();
		const files = await fixture.attachmentWorld(barriers, "agent-guard", "conv-guard");
		try {
			const { attachmentId } = await files.select("guard.txt", "GUARD_RELEASE_SENTINEL", randomUUID(), "conv-guard");
			const accepted = await files.send({ convId: "conv-guard", attachments: [attachmentId], submissionId: randomUUID() });
			const bound = files.bind("agent", "conv-guard", "agent-guard");
			const args = { attachmentId, view: "text" };
			let gate = barriers.arm("publication_release");
			const crashing = files.read(bound, args).then(() => "released", (error: unknown) => (error instanceof fixture.FixtureCrash ? `crash:${error.point}` : String(error)));
			await gate.reached;
			gate.crash();
			strictEqual(await crashing, "crash:publication_release");
			const released = await files.read(bound, args);
			strictEqual(released.response.status, 200);
			ok(JSON.stringify(await released.response.json()).includes("GUARD_RELEASE_SENTINEL"));
			gate = barriers.arm("publication_release");
			const held = files.read(bound, args);
			await gate.reached;
			const revoked = await files.web(`/api/attachments/${attachmentId}/revoke`, { body: { grantId: accepted.attachments[0].grantId, expectedRevision: 1 } });
			strictEqual(revoked.status, 200);
			gate.release();
			const late = await held;
			strictEqual(late.response.status, 410);
			deepStrictEqual(await late.response.json(), { error: "attachment_revoked" });
		} finally { files.close(); }
	}) },
	{ name: "t06 publication route: the fixture gateway hands the real route its bridge token, answers a crash at the release as a 500 with no content, and passes other failures on", run: async ({ fixture }) => {
		const request = () => new Request("http://127.0.0.1/internal/attachment-read", { method: "POST", headers: { authorization: "Bearer fixture-token" }, body: "{}" });
		const seen: (string | null)[] = [];
		const passed = await fixture.releaseRoute(async (forwarded) => { seen.push(forwarded.headers.get("authorization")); return Response.json({ content: [] }); }, request(), "bridge-token");
		strictEqual(passed.status, 200);
		deepStrictEqual(seen, ["Bearer bridge-token"]);
		const crashed = await fixture.releaseRoute(async () => { throw new fixture.FixtureCrash("publication_release"); }, request(), "bridge-token");
		strictEqual(crashed.status, 500);
		deepStrictEqual(await crashed.json(), { error: "fixture_gateway_crash" });
		await rejects(fixture.releaseRoute(async () => { throw new Error("route_failed"); }, request(), "bridge-token"), { message: "route_failed" });
	} },
	{ name: "t06 cleanup: a teardown receipt with any owned resource left fails and names each", run: ({ fixture }) => {
		const clean = { servers: 0, processes: 0, external: 0, engineChanged: 0, temp: 0 };
		fixture.assertReleased(clean);
		throws(() => fixture.assertReleased({ ...clean, servers: 1 }), { message: "fixture_resources_left:servers=1" });
		throws(() => fixture.assertReleased({ ...clean, processes: 2, external: 1 }), { message: "fixture_resources_left:processes=2,external=1" });
		throws(() => fixture.assertReleased({ ...clean, engineChanged: 3 }), { message: "fixture_resources_left:engineChanged=3" });
		throws(() => fixture.assertReleased({ ...clean, temp: 1 }), { message: "fixture_resources_left:temp=1" });
	} },
];

/** The child of the profile guard: applies the fixture's production-home profile to itself, then runs the named accesses in order. */
const PROFILE_CHILD = `
const c = JSON.parse(process.env.T06_PROFILE);
const fs = await import("node:fs");
const f = await import(c.fixturePath);
const access = {
	homeFile: () => fs.readFileSync(c.home + "/.zigmini/secret.txt"),
	homeWrite: () => fs.writeFileSync(c.home + "/new.txt", "x"),
	homeList: () => fs.readdirSync(c.home),
	zigminiList: () => fs.readdirSync(c.home + "/.zigmini"),
	repoRead: () => fs.readFileSync(c.repo + "/file.txt"),
	repoWrite: () => fs.writeFileSync(c.repo + "/out.txt", "x"),
	sourceRead: () => fs.readFileSync(c.source + "/package.json"),
	sourceWrite: () => fs.writeFileSync(c.source + "/package.json", "x"),
	homeFolderWrite: () => fs.writeFileSync(c.home + "/Documents/t.txt", "x"),
	otherTmp: () => fs.readdirSync(require("node:os").tmpdir()),
	ps: () => { if (Bun.spawnSync(["/bin/ps", "-p", String(process.pid)]).exitCode !== 0) throw new Error("ps_refused"); },
	agentsSkillsList: () => fs.readdirSync(c.home + "/.agents/skills"),
	agentsSkillsRead: () => fs.readFileSync(c.home + "/.agents/skills/fixture/SKILL.md"),
	agentsSkillsWrite: () => fs.writeFileSync(c.home + "/.agents/skills/fixture/SKILL.md", "x"),
	agentsOtherRead: () => fs.readFileSync(c.home + "/.agents/other.txt"),
};
f.applySandbox(f.homeGuardProfile(f.homeGuardSpec(c.home, c.repo, [c.source])));
console.log("PROFILE_CHILD_APPLIED");
for (const op of c.ops) access[op]();
console.log("PROFILE_CHILD_DONE");
`;
