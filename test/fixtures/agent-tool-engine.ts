/**
 * 294 item 14: a real patched engine for agent tool race contracts.
 *
 * - A clone of the base engine (the 5.1.79 manifest without the agent isolation patches, hashes verified first) with only the candidate
 *   patches applied by the gateway's own applier (buildEngineClone); the result has the shipped engine's bytes.
 * - A real gateway Store in a temp folder that can be closed and reopened (a gateway crash and restart).
 * - The production deliverer (createAgentToolDeliverer) with controllable barriers around every ledger and engine step.
 * - A local scripted HTTP model: no paid or subscription model is called. The prompt names the tool call to make
 *   ("CALL <tool> <json>"); a managed continuation answers "FINAL:<result>".
 * - Agent isolation todo 6, the registered path (`registered`): the engine is launched the way the production bridge launches it
 *   (host/omo-bridge/bridge.ts: its gateway extensions, agent-control included, never --no-extensions), an agent session runs in
 *   its knowledge folder of an isolated runtime home, and a fixture gateway serves the agent definition and the real
 *   /internal/agent-tools routes (AgentToolBindings, AgentToolInternalApi over the same Store).
 * - Failure barriers for the initial authority, the final provider send, the resume admission, the session release, the BC11 final
 *   publication release of an attachment's bytes (the real attachment routes of the registered path) and the cleanup.
 * - Only the fixture's own ports are reachable: any other network call (a provider redirect, the production gateway) is refused and
 *   recorded, and the teardown fails while one is recorded, while an owned process is left or when the installed engine changed.
 *   A start that fails at any step tears down what it made.
 * - The operator's real home is guarded by the kernel (installHomeGuard): an access to file contents or a write under it kills the
 *   accessing process (this test process or a child) at once, and a reaper started first stops and removes what the fixture owned.
 * Every wait is an exact event (RPC event, barrier arrival, file-system event) with a bounded timeout; no fixed sleep.
 */
import { EventEmitter } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { CString, dlopen, FFIType, ptr } from "bun:ffi";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { manifestOf, verifyHashes, type PatchManifest } from "../../src/engine/install.ts";
import { runtimeHome } from "../../src/runtime/paths.ts";
import { contractEngineInputs, contractEngineRoot, isolationBaseRoot } from "./contract-engine.ts";
import { Store } from "../../src/store.ts";
import { bindingContext, boundEngineCommand, createAgentToolDeliverer, engineBinding, engineCommands, enginePolicy, pushSessionPolicy, type DeliveryLedger,
	type EngineBinding, type ProductionDelivery, type SessionPolicyOutcome } from "../../src/agent/tool-delivery.ts";
import type { ManagedPolicyAck } from "../../src/agent/tool-permissions.ts";
import type { AgentToolBindings } from "../../src/hub.ts";
import { installExecutionHost, SANDBOX_PROFILE } from "../../host/omo-bridge/agent-execution.ts";
import { ENGINE_CAPABILITIES } from "./engine-capabilities.ts";
import { removeOwnedTemp, testTrashEnv } from "./owned-temp.ts";

const REPO = new URL("../../", import.meta.url).pathname;
const PATCHES = join(REPO, "host/omo-check/patches");
/**
 * Bug 471: AGENT_TOOL_ENGINE_SOURCE, else the base engine the contract engine build makes next to the engine under test (todo 30:
 * the shipped manifest carries the candidate patches, so the source without them is that base); never an engine installed in the
 * production home.
 */
export const engineSource = (): string => isolationBaseRoot();
export const REAL_HOME = homedir();
const MODEL = { id: "fixture-tools", provider: "openai", api: "openai-responses", input: ["text"],
	contextWindow: 200000, maxTokens: 1024, reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
export const STEP_TIMEOUT = 30_000;
export const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;

/**
 * The base (main decision 2026-11-21, plan line 107; todo 30): the shipped 5.1.79 manifest without the agent isolation patches. Its
 * patched hashes are checked on the source before anything is cloned, and its patches are never applied again.
 */
export const BASELINE_MANIFEST = join(REPO, "test/fixtures/agent-isolation-baseline.manifest.json");
/** The test-only candidate patches of the agent isolation plan, applied on top of E2. The shipping manifest belongs to todo 30. */
export const CANDIDATE_MANIFEST = join(REPO, "test/fixtures/agent-isolation-candidate.manifest.json");
/** The engine version of the baseline (its upstream omo): the manifest name and version the gateway's manifest reader checks. */
const BASE_VERSION = (JSON.parse(readFileSync(BASELINE_MANIFEST, "utf8")) as { upstream: { omo: string } }).upstream.omo;
/** Todo 30: the shipped manifest of the pin; an engine under test built from it carries the isolation patches already. */
export const SHIPPED_MANIFEST = join(PATCHES, `omo-${BASE_VERSION}-gateway-port.manifest.json`);

/** A fixture manifest through the gateway's own manifest reader (its path and hash validation); null when it lists no patch. */
function fixtureManifest(path: string, temp: string, label: string): PatchManifest | null {
	const raw = JSON.parse(readFileSync(path, "utf8")) as PatchManifest;
	if (raw.patches.length === 0 && raw.files.length === 0) return null;
	const dir = join(temp, `manifest-${label}`);
	mkdirSync(dir);
	writeFileSync(join(dir, `omo-${BASE_VERSION}-gateway-port.manifest.json`), JSON.stringify(raw));
	return manifestOf(BASE_VERSION, dir);
}

/** The engine a contract ran: E2 source, baseline revision and the candidate manifest digest (for evidence). */
export function engineDescription(source: string = engineSource(), candidatePath: string = CANDIDATE_MANIFEST): string {
	const candidate = readFileSync(candidatePath);
	const patches = (JSON.parse(candidate.toString("utf8")) as PatchManifest).patches;
	return `${source.replace(REAL_HOME, "~")} (E2 ${BASE_VERSION} revision ${(JSON.parse(readFileSync(BASELINE_MANIFEST, "utf8")) as PatchManifest).revision} verified; ` +
		`candidate ${patches.join(", ") || "none"}; candidate manifest sha256 ${createHash("sha256").update(candidate).digest("hex")})`;
}

/**
 * The shared candidate engine of the agent tool contracts. Order: the E2 source's baseline patched hashes, then a clone (an APFS
 * clone on Darwin, a plain copy elsewhere) checked again, then the candidate's original hashes (the E2 file hashes), then only the
 * candidate patches, then the candidate's patched hashes. A candidate patch the base already carries, or one missing from the patch
 * folder, is refused before anything is copied. The installed engine is only read. A null candidate clones the source as it is,
 * checked against `baselinePath` alone (todo 30: the shipped manifest, for an engine under test that check-omo built).
 */
export function buildEngineClone(temp: string, source: string = engineSource(), patchDir: string = PATCHES, candidatePath: string | null = CANDIDATE_MANIFEST,
	baselinePath: string = BASELINE_MANIFEST): string {
	const baseline = fixtureManifest(baselinePath, temp, "baseline");
	if (!baseline) throw new Error("baseline_manifest_empty");
	verifyHashes(source, baseline, "patchedSha256");
	const candidate = candidatePath === null ? null : fixtureManifest(candidatePath, temp, "candidate");
	for (const patch of candidate?.patches ?? []) if (baseline.patches.includes(patch)) throw new Error(`candidate_patch_in_base:${patch}`);
	for (const file of candidate?.files ?? []) {
		const base = baseline.files.find((entry) => entry.path === file.path);
		if (base && base.patchedSha256 !== file.originalSha256) throw new Error(`candidate_base_mismatch:${file.path}`);
	}
	const patchTexts = (candidate?.patches ?? []).map((patch) => {
		const path = join(patchDir, patch);
		if (!existsSync(path)) throw new Error(`candidate_patch_missing:${patch}`);
		return readFileSync(path, "utf8");
	});
	const root = join(temp, "engine");
	const copy = Bun.spawnSync(process.platform === "darwin" ? ["cp", "-cR", source, root] : ["cp", "-R", source, root]);
	if (copy.exitCode !== 0) throw new Error(`engine_clone_failed:${copy.stderr.toString()}`);
	verifyHashes(root, baseline, "patchedSha256");
	if (candidate) {
		verifyHashes(root, candidate, "originalSha256");
		const base = join(root, candidate.patchRoot);
		for (const patchText of patchTexts) {
			for (const [path, text] of applyPatch(patchText, (path) => readFileSync(join(base, path), "utf8"))) {
				if (!candidate.files.some((file) => file.path === `${candidate.patchRoot}/${path}`)) throw new Error(`patch_unlisted:${path}`);
				writeFileSync(join(base, path), text);
			}
		}
		verifyHashes(root, candidate, "patchedSha256");
	}
	return root;
}

export type Json = Record<string, unknown>;
export function object(value: unknown): Json {
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("fixture_object_required");
	return value as Json;
}

/** Reject after the step timeout; clears its timer either way. */
export function bounded<T>(promise: Promise<T>, label: string, ms = STEP_TIMEOUT): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout:${label}`)), ms); });
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Thrown at a barrier told to crash: the delivering gateway process dies at exactly that point. */
export class FixtureCrash extends Error {
	constructor(readonly point: AnyBarrierPoint) { super(`fixture_crash:${point}`); }
}

/**
 * Points of one production delivery, in order. "before" points run before the step, "after" points after it committed.
 * policy_acked: the engine applied (a managed session: installed) the policy, before the ledger records the ACK.
 */
export const BARRIER_POINTS = [
	"policy_acked", "before_reserve", "before_start", "after_start", "before_execute", "after_execute",
	"before_result", "after_result", "before_resume", "after_resume",
] as const;
export type BarrierPoint = (typeof BARRIER_POINTS)[number];
/**
 * before_activate: a managed session's install ACK is recorded, before the Hub's activate reaches the engine (BC2). Kept out of
 * BARRIER_POINTS: an unmanaged session applies in one step and never activates.
 */
export type ManagedBarrierPoint = "before_activate";
/**
 * Agent isolation todo 6, failure points of the registered path (kept out of BARRIER_POINTS, which the delivery races walk):
 * initial_authority: the first policy of an engine open, before it reaches the engine (the session is still pending-deny).
 * provider_send: the model endpoint got a provider request, before it answers; a crash answers HTTP 500.
 * resume_admission: the engine admitted a continuation, before that continuation's turn ends.
 * before_release: a session is about to be released (restartEngine), before its handler is disposed.
 * publication_release: BC11 final publication release. The real attachment service read and authorized an attachment's bytes for
 *   this read (managedRead/managedDocument), before its final revocation check and release (beforeRelease); a crash answers 500.
 * before_cleanup: dispose, before the teardown.
 */
export const FAILURE_POINTS = ["initial_authority", "provider_send", "resume_admission", "before_release", "publication_release", "before_cleanup"] as const;
export type FailurePoint = (typeof FAILURE_POINTS)[number];
type AnyBarrierPoint = BarrierPoint | ManagedBarrierPoint | FailurePoint;

/** The engine capabilities every agent tool contract relies on: the 294 authority and the managed binding boundary (todo 2). */
export const REQUIRED_ENGINE_CAPABILITIES = ENGINE_CAPABILITIES;
/** Refuses an engine whose get_protocol_info does not advertise every required capability, naming the first one missing. */
export function requireEngineCapabilities(capabilities: unknown): void {
	if (!Array.isArray(capabilities)) throw new Error("fixture_engine_capabilities_invalid");
	for (const capability of REQUIRED_ENGINE_CAPABILITIES) if (!capabilities.includes(capability)) throw new Error(`fixture_engine_capability_missing:${capability}`);
}

/** A network call the fixture refused: another host or port, a redirect away from a fixture endpoint, or an unknown provider path. */
export interface ExternalCall { readonly url: string; readonly reason: "host" | "redirect" | "provider_path" }
const shownUrl = (url: URL) => `${url.origin}${url.pathname}`;
/**
 * The process fetch while a fixture runs. Only 127.0.0.1 on the fixture's own ports passes (recorded in `allowed`); anything else is
 * recorded in `external` and refused before a connection is made. Redirects are never followed: a response that names another
 * location is recorded and refused, so a fixture endpoint can never hand a request on. Query strings are never recorded.
 */
export function guardedFetch(real: typeof fetch, ports: () => readonly number[], external: ExternalCall[], allowed: string[]): typeof fetch {
	return Object.assign(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		if (url.hostname !== "127.0.0.1" || !ports().includes(Number(url.port))) {
			external.push({ url: shownUrl(url), reason: "host" });
			throw new Error("fixture_external_network_forbidden");
		}
		allowed.push(shownUrl(url));
		const response = await real(input, { ...init, redirect: "manual" });
		const location = response.headers.get("location");
		if (location !== null) {
			external.push({ url: shownUrl(new URL(location, url)), reason: "redirect" });
			throw new Error("fixture_external_redirect");
		}
		return response;
	}, { preconnect: real.preconnect });
}

/**
 * What a teardown left behind: listening fixture servers, owned processes, recorded external calls, changed installed-engine files,
 * the temp roots, and recorded accesses to the operator's real home.
 */
export interface CleanupReceipt {
	readonly servers: number; readonly processes: number; readonly external: number; readonly engineChanged: number; readonly temp: number;
}
export function assertReleased(receipt: CleanupReceipt): void {
	const left = Object.entries(receipt).filter(([, count]) => count !== 0);
	if (left.length > 0) throw new Error(`fixture_resources_left:${left.map(([key, count]) => `${key}=${count}`).join(",")}`);
}

/** The gateway extensions the production bridge loads into its engine (host/omo-bridge/bridge.ts spawnOmo), in its order. */
export const BRIDGE_EXTENSIONS = ["model-control.ts", "task-control.ts", "agent-control.ts", "git-guard.ts"].map((name) => join(REPO, "host/omo-bridge", name));
/** The trusted open_session context of a managed agent session, as the Hub sends it (src/hub.ts openSession). */
export function managedAgentContext(agentId: string, convId: string): Record<string, string> {
	return { zgw_conv: convId, zgw_role: "agent", zgw_agent: agentId, zgw_tool_authority: "managed", zgw_tool_binding: bindingContext({ role: "agent", agentId, convId }) };
}
const inside = (root: string, path: string) => { const part = relative(root, path); return part === "" || (!isAbsolute(part) && !part.startsWith("..")); };

/**
 * Agent isolation todo 6 (QA-T06-A), the production home. Bun's os.homedir() ignores HOME, so the engine's own `~` expansion
 * (utils/paths.js resolvePath) and gateway code that calls homedir() (agent-control's `~` expansion) resolve to the operator's real
 * home although the fixture points HOME and ZIGMINI_HOME into its temp root. A macOS kernel sandbox therefore guards file contents
 * and writes under the real home for the whole test process and its children, except what the test run itself needs: the worktree
 * under test (sources, evidence), the test runtime's own Bun folders, the CoreFoundation text-encoding file a child reads at start,
 * the engine source (read only) and the listings of the worktree's ancestor folders (Bun's module resolver lists them; their files
 * stay guarded). Bug 604: the operator's ~/.agents/skills is read only too. The engine's resource loader lists that folder and
 * reads its skills through os.homedir() on every start, with --no-skills too (senpi core/package-manager.js user agents skills),
 * and has no switch to turn it off; a guarded read killed every engine start once the folder existed. Writes there stay killed. The Trash is guarded like the rest of the home: a fixture removes its own temp roots (bug 450, owned-temp.ts) and the
 * executor's roots go through the execution host's test trash, so nothing a test does may write there.
 */
export interface HomeGuardSpec { readonly home: string; readonly readWrite: readonly string[]; readonly readOnly: readonly string[]; readonly listOnly: readonly string[] }
export function homeGuardSpec(home: string, repo: string, sources: readonly string[]): HomeGuardSpec {
	const listOnly: string[] = [];
	for (let dir = dirname(repo); inside(home, dir); dir = dirname(dir)) listOnly.push(dir);
	return { home, readWrite: [repo, join(home, ".bun"), join(home, "Library/Caches/bun")],
		readOnly: [...sources.filter((source) => inside(home, source)), join(home, ".CFUserTextEncoding"), join(home, ".agents", "skills")], listOnly };
}
/**
 * The sandbox profile of a spec: everything is allowed, then the home's file data and writes are denied, then the exceptions apply
 * (the last match wins). A denied access kills the accessing process at once (SIGKILL from the kernel): the failure cannot be
 * swallowed by the code that tried, and it does not depend on the unified log, which left some denials unreported (measured).
 */
export function homeGuardProfile(spec: HomeGuardSpec): string {
	const quoted = (path: string) => JSON.stringify(path);
	return ["(version 1)", "(allow default)", `(deny file-read-data file-write* (subpath ${quoted(spec.home)}) (with send-signal SIGKILL))`,
		...spec.readWrite.map((path) => `(allow file-read-data file-write* (subpath ${quoted(path)}))`),
		...spec.readOnly.map((path) => `(allow file-read-data (subpath ${quoted(path)}))`),
		...spec.listOnly.map((path) => `(allow file-read-data (literal ${quoted(path)}))`),
		// ps is setuid, which a sandboxed process may not exec; it reads no file under the home (owned-processes.py).
		`(allow process-exec (literal "/bin/ps") (with no-sandbox))`].join("\n");
}
const libSystem = () => dlopen("/usr/lib/libSystem.B.dylib", {
	sandbox_init: { args: [FFIType.ptr, FFIType.u64, FFIType.ptr], returns: FFIType.i32 },
	sandbox_check: { args: [FFIType.i32, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
}).symbols;
/** Applies a profile to this process (and every child it starts later). macOS cannot remove it again. */
export function applySandbox(profile: string): void {
	if (process.platform !== "darwin") throw new Error(`fixture_home_guard_unavailable:${process.platform}`);
	const error = new BigUint64Array(1);
	if (libSystem().sandbox_init(ptr(Buffer.from(`${profile}\0`)), 0n, ptr(error)) !== 0) {
		throw new Error(`fixture_home_guard_unavailable:${error[0] ? new CString(Number(error[0])).toString().split("\n")[0] : "sandbox_init"}`);
	}
}
/**
 * The process's production-home guard, applied once by the first engine open. A child of a guarded test process (the refusal and
 * home children) inherits the parent's sandbox and cannot apply another one; it keeps the inherited guard.
 */
let homeGuard: "applied" | "inherited" | undefined;
function installHomeGuard(sources: readonly string[]): "applied" | "inherited" {
	if (homeGuard !== undefined) return homeGuard;
	if (process.platform !== "darwin") throw new Error(`fixture_home_guard_unavailable:${process.platform}`);
	if (libSystem().sandbox_check(process.pid, null, 0) !== 0) return homeGuard = "inherited";
	applySandbox(homeGuardProfile(homeGuardSpec(realpathSync(REAL_HOME), realpathSync(REPO), sources.filter(existsSync).map((source) => realpathSync(source)))));
	return homeGuard = "applied";
}
/** The abort path of a fixture (test/fixtures/agent-tool-engine-reaper.ts): started first, told every root, released by the teardown. */
const REAPER = join(REPO, "test/fixtures/agent-tool-engine-reaper.ts");
const EXEC_HOST = join(REPO, "test/fixtures/agent-exec-host.py");

/**
 * Agent isolation todo 7: the execution host of the registered path. The home guard stays exactly as it is, and a guarded process cannot
 * apply another profile, so the restricted executor's launch and trash go through test/fixtures/agent-exec-host.py: its server starts here,
 * before the guard, and runs only the executor's exact sandbox-exec launch (the repo's default-deny profile, a zgw-agent-exec-* root under
 * the temp folder) and the trash of such a root, through the tests' trash stand-in into a folder of this temp root (bug 450: never the
 * operator's Trash; the temp root's removal at release takes it). The executor reaches it through two relay commands in the fixture's temp root, registered
 * as its execution host. stop() unregisters it, ends the server and returns how many launches it still had to kill (0 expected).
 */
async function startExecHost(temp: string): Promise<{ stop(): Promise<number> }> {
	const dir = join(temp, "exec-host");
	mkdirSync(dir);
	const which = Bun.which("python3");
	if (which === null) throw new Error("fixture_exec_host_python_missing");
	const python = realpathSync(which);
	const server = Bun.spawn([python, "-I", EXEC_HOST, "serve", dir, realpathSync(SANDBOX_PROFILE), realpathSync(tmpdir()), realpathSync(REAL_HOME)],
		{ cwd: "/", stdin: "pipe", stdout: "pipe", stderr: "inherit", env: { ...process.env, ...testTrashEnv(join(temp, "exec-host-trash")) } });
	const output = server.stdout.getReader();
	let printed = "";
	const until = async (line: string) => {
		while (!printed.split("\n").some((text) => text.startsWith(line))) {
			const { value, done } = await output.read();
			if (done) throw new Error(`fixture_exec_host_ended:${line}`);
			printed += new TextDecoder().decode(value);
		}
		return printed.split("\n").find((text) => text.startsWith(line))!;
	};
	await bounded(until("AGENT_EXEC_HOST_READY"), "fixture_exec_host_ready");
	const relay = (mode: string) => {
		const path = join(dir, mode);
		writeFileSync(path, `#!/bin/sh\nexec '${python}' -I '${EXEC_HOST}' relay '${dir}' ${mode} "$@"\n`, { mode: 0o755 });
		return path;
	};
	const trash = relay("trash");
	const restore = installExecutionHost({ sandboxExec: relay("sandbox-exec"), trash: async (root) => {
		const moved = Bun.spawn([trash, root], { stdin: "ignore", stdout: "ignore", stderr: "pipe" });
		const [code, stderr] = await Promise.all([moved.exited, new Response(moved.stderr).text()]);
		if (code !== 0) throw new Error(`agent_exec_trash_failed:${code}:${stderr.trim()}`);
	} });
	return { stop: async () => {
		restore();
		server.stdin.end();
		const stopped = await bounded(until("AGENT_EXEC_HOST_STOPPED"), "fixture_exec_host_stop");
		const code = await bounded(server.exited, "fixture_exec_host_exit");
		if (code !== 0) throw new Error(`fixture_exec_host_failed:${code}`);
		return (JSON.parse(stopped.slice("AGENT_EXEC_HOST_STOPPED ".length)) as { killed: number }).killed;
	} };
}

/**
 * BC11 final publication release (agent isolation todo 6): the attachment world of the registered path, i.e. the existing fixture
 * of the real Store, AttachmentService and AttachmentApi (test/fixtures/attachments/api/world.ts). The service's beforeRelease runs
 * after it read and authorized the bytes, text or image of one read, before its final revocation check and release
 * (src/attachments/service.ts managedRead/managedDocument); the publication_release barrier sits exactly there.
 */
export async function attachmentWorld(barriers: Barriers, agentId: string, convId: string) {
	const { load, world } = await import("./attachments/api/world.ts");
	const files = world(await load(join(REPO, "src")));
	files.barrier.before = () => barriers.pass("publication_release");
	files.store.createConversation(convId, "agent", agentId);
	return files;
}
export type AttachmentWorld = Awaited<ReturnType<typeof attachmentWorld>>;
/**
 * One attachment route of the fixture gateway. The real route gets the world's bridge token (the fixture gateway has already
 * checked its own); a crash at a barrier inside it answers 500 with no content, any other failure is passed on.
 */
export async function releaseRoute(handle: (request: Request) => Promise<Response>, request: Request, bridgeToken: string): Promise<Response> {
	const headers = new Headers(request.headers);
	headers.set("authorization", `Bearer ${bridgeToken}`);
	try { return await handle(new Request(request.url, { method: request.method, headers, body: await request.arrayBuffer() })); }
	catch (error) {
		if (error instanceof FixtureCrash) return Response.json({ error: "fixture_gateway_crash" }, { status: 500 });
		throw error;
	}
}

/** Fixture-owned processes (cwd inside `root`, and their children); stopped when any are found, and counted. */
function ownedProcesses(root: string): number {
	const script = join(REPO, "test/fixtures/owned-processes.py");
	// -I: isolated mode, so Python never reads the user site folder or PYTHON* settings under the operator's home (home guard).
	const found = Bun.spawnSync(["python3", "-I", script, root]);
	if (found.exitCode !== 0) throw new Error(`fixture_owned_processes_unchecked:${found.stderr.toString().trim()}`);
	const remaining = (JSON.parse(found.stdout.toString()) as { remaining: number[] }).remaining.length;
	if (remaining > 0) Bun.spawnSync(["python3", "-I", script, root, "--stop"]);
	return remaining;
}
/** Entries of the installed engine tree modified (content or metadata) after `marker`. */
function changedSince(source: string, marker: string): number {
	const found = Bun.spawnSync(["find", source, "(", "-newer", marker, "-o", "-cnewer", marker, ")", "-print"]);
	if (found.exitCode !== 0) throw new Error(`fixture_engine_unchecked:${found.stderr.toString().trim()}`);
	return found.stdout.toString().split("\n").filter(Boolean).length;
}

export interface ArmedBarrier {
	/** Resolves when the delivery arrives at the point (bounded). */
	readonly reached: Promise<void>;
	release(): void;
	crash(): void;
}
type Resolvers<T> = { promise: Promise<T>; resolve: (value: T) => void };
export class Barriers {
	private readonly armed = new Map<AnyBarrierPoint, { arrived: Resolvers<void>; gate: Resolvers<"release" | "crash"> }>();
	readonly passed: AnyBarrierPoint[] = [];
	arm(point: AnyBarrierPoint): ArmedBarrier {
		if (this.armed.has(point)) throw new Error(`barrier_already_armed:${point}`);
		const entry = { arrived: Promise.withResolvers<void>(), gate: Promise.withResolvers<"release" | "crash">() };
		this.armed.set(point, entry);
		return { reached: bounded(entry.arrived.promise, `barrier:${point}`), release: () => entry.gate.resolve("release"), crash: () => entry.gate.resolve("crash") };
	}
	async pass(point: AnyBarrierPoint): Promise<void> {
		this.passed.push(point);
		const entry = this.armed.get(point);
		if (!entry) return;
		this.armed.delete(point);
		entry.arrived.resolve();
		if ((await entry.gate.promise) === "crash") throw new FixtureCrash(point);
	}
	clear(): void {
		for (const entry of this.armed.values()) entry.gate.resolve("release");
		this.armed.clear();
		this.passed.length = 0;
	}
}

/**
 * The items a turn added since the model last answered: its prompt or tool output, plus any reminder an extension appended (the
 * registered path's built-ins add a user reminder after the prompt), as the texts of its user items.
 */
function turnInput(body: Json): { readonly output: Json | undefined; readonly texts: string[] } {
	const input = Array.isArray(body.input) ? body.input.map(object) : [];
	let start = input.length;
	while (start > 0 && input[start - 1]!.role !== "assistant" && input[start - 1]!.type !== "function_call") start--;
	const added = input.slice(start);
	return { output: added.find((item) => item.type === "function_call_output"), texts: added.filter((item) => item.role === "user").map((user) =>
		Array.isArray(user.content) ? user.content.map(object).map((part: Json) => String(part.text ?? "")).join("") : String(user.content ?? "")) };
}

function scripted(body: Json, index: number): Response {
	const { output, texts } = turnInput(body);
	const message = (value: string): Json => ({ type: "message", id: `msg_${index}`, role: "assistant", status: "completed",
		content: [{ type: "output_text", text: value, annotations: [] }] });
	const permission = texts.find((text) => text.includes("[agent_tool_permission]"));
	let item: Json;
	if (output) item = message(`WAITING:${String(output.output ?? "")}`);
	else if (permission) item = message(`FINAL:${String(JSON.parse(permission.slice(permission.indexOf("{"))).result).trim()}`);
	else {
		// One line: the call's JSON ends at the last brace of the line that names it.
		const call = texts.map((text) => /CALL (\w+) (\{[^\n]*\})/.exec(text)).find((match) => match !== null);
		item = call ? { type: "function_call", id: `fc_${index}`, call_id: `call_${index}`, name: call[1], arguments: call[2], status: "completed" } : message("IDLE");
	}
	const frames = [
		{ type: "response.output_item.added", output_index: 0, item: item.type === "message" ? { ...item, content: [] } : { ...item, arguments: "" } },
		...(item.type === "function_call"
			? [{ type: "response.function_call_arguments.delta", item_id: item.id, output_index: 0, delta: item.arguments },
				{ type: "response.function_call_arguments.done", item_id: item.id, output_index: 0, arguments: item.arguments }]
			: []),
		{ type: "response.output_item.done", output_index: 0, item },
		{ type: "response.completed", response: { id: `resp_${index}`, status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
	];
	return new Response(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}

/**
 * One engine + Store harness per test file (it owns process cwd, env and fetch until dispose). `sessionContext` is the trusted
 * open_session context the host passes at session creation (launch profile), e.g. the Hub's managed `zgw_tool_binding`.
 * `registered` launches the registered path (see the header); an agent session (context role "agent") then runs in that agent's
 * knowledge folder with the real agent-control. `source`, `patchDir` and `candidateManifest` replace the E2 inputs of the clone.
 */
export interface AgentToolEngineOptions {
	readonly sessionContext?: Readonly<Record<string, string>>;
	readonly registered?: { readonly agentId: string; readonly convId: string };
	readonly source?: string;
	readonly patchDir?: string;
	readonly candidateManifest?: string;
	/**
	 * Agent isolation todo 8: local stdio MCP servers of the engine (written to its agent folder's mcp.json). Only when this is set is
	 * the built-in mcp extension enabled; every other contract keeps it disabled as before.
	 */
	readonly mcpServers?: Readonly<Record<string, Json>>;
}
/** A call the fixture gateway answered; `body` is the JSON answer of an /internal/agent-tools route. */
export interface GatewayCall { readonly path: string; readonly status: number; readonly body: unknown }

/**
 * The engine clone this process opened. The engine's extension importer (with its prepared-module cache under the first fixture's
 * agent folder) is process-wide, so a second clone opened in the same process would write into an earlier fixture's folder after
 * its teardown; such a start is refused instead (run it in its own process, like test/fixtures/isolated-contract.ts).
 */
let processEngine: string | undefined;

/** The temp root name of a fixture: a contract root, so test/fixtures/owned-processes.py may check and stop what runs inside it. */
export const fixtureRootPrefix = (prefix: string) => `zgw-contract-${prefix}`;

export async function startAgentToolEngine(prefix: string, options: AgentToolEngineOptions = {}) {
	// Started before anything is made: when this process dies without its teardown, the reaper stops and removes every root it was told.
	const reaper = Bun.spawn([process.execPath, REAPER], { cwd: "/", stdin: "pipe", stdout: "inherit", stderr: "inherit" });
	const own = (root: string) => { reaper.stdin.write(`root ${root}\n`); reaper.stdin.flush(); };
	const temp = realpathSync(mkdtempSync(join(tmpdir(), fixtureRootPrefix(prefix))));
	own(temp);
	const source = options.source ?? engineSource();
	const registered = options.registered;
	// Made before the clone: an installed-engine entry newer than this marker changed while the fixture ran.
	const marker = join(temp, "engine-source.marker");
	writeFileSync(marker, "");
	const work = join(temp, "work");
	const storeDir = join(temp, "store");
	const runtimeDir = join(temp, "runtime");
	const knowledge = registered ? join(runtimeDir, "agents", registered.agentId, "knowledge") : "";
	const token = `fixture-${randomUUID()}`;
	const events = new EventEmitter();
	const savedEnv = { ...process.env };
	const savedCwd = process.cwd();
	const realFetch = globalThis.fetch;
	const barriers = new Barriers();
	const servers: { readonly server: ReturnType<typeof Bun.serve>; readonly port: number }[] = [];
	const external: ExternalCall[] = [];
	const allowedCalls: string[] = [];
	const providerRequests: { readonly path: string; readonly tools: string[]; readonly input: string }[] = [];
	const gatewayCalls: GatewayCall[] = [];
	const extensionAnswers: { readonly name: string; readonly answer: Json }[] = [];
	/** The registered path's attachment world (made on first use) and the statuses of its /internal/attachment-read releases. */
	let files: AttachmentWorld | undefined;
	const releases: number[] = [];
	let store: Store | undefined;
	let current: { manager: any; runtime: any; handler: any } | undefined;
	let sequence = 0;
	let requests = 0;
	// The first policy of each engine open passes initial_authority.
	let openPolicySent = false;
	let receipt: CleanupReceipt | null = null;
	let execHost: Awaited<ReturnType<typeof startExecHost>> | undefined;

	/**
	 * Stops and restores everything the fixture owns (session handler, servers, listeners, fetch, cwd, env, Store), checks what is
	 * left (listening servers, owned processes, recorded external calls, installed-engine changes), removes the temp root (bug 450)
	 * and fails when any count is not zero. Each step runs even when an earlier one failed; the failures are reported together.
	 */
	async function releaseOwned(): Promise<CleanupReceipt> {
		const failures: unknown[] = [];
		const step = async (run: () => unknown) => { try { await run(); } catch (error) { failures.push(error); } };
		await step(() => current?.handler.dispose());
		current = undefined;
		barriers.clear();
		for (const { server } of servers) server.stop(true);
		await step(() => files?.close());
		events.removeAllListeners();
		globalThis.fetch = realFetch;
		process.chdir(savedCwd);
		// The environment comes back exactly as saved, in its order too: the run deleted and set some saved keys again (ZGW_OMO_BIN,
		// which test-split passes), and assigning over them would leave them at the end (todo 30, T06-A).
		for (const key of Object.keys(process.env)) delete process.env[key];
		Object.assign(process.env, savedEnv);
		await step(() => store?.close());
		const listening = (await Promise.all(servers.map(({ port }) => realFetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)))).filter(Boolean).length;
		let processes = 0, engineChanged = 0;
		// A launch the execution host still ran at teardown was left by the test: counted with the fixture's own processes.
		await step(async () => { processes += await execHost?.stop() ?? 0; });
		execHost = undefined;
		await step(() => { processes += ownedProcesses(temp); });
		await step(() => { engineChanged = changedSince(source, marker); });
		await step(() => {
			removeOwnedTemp(temp);
			console.log("AGENT_TOOL_FIXTURE_CLEANUP", JSON.stringify({ source: basename(temp), action: "remove" }));
		});
		// The teardown ran: the reaper is released and must end without touching anything.
		await step(async () => {
			reaper.stdin.write("released\n");
			reaper.stdin.end();
			const code = await bounded(reaper.exited, "fixture_reaper_exit");
			if (code !== 0) throw new Error(`fixture_reaper_failed:${code}`);
		});
		receipt = { servers: listening, processes, external: external.length, engineChanged,
			temp: (existsSync(temp) ? 1 : 0) + (files !== undefined && existsSync(files.root) ? 1 : 0) };
		console.log("AGENT_TOOL_FIXTURE_RECEIPT", JSON.stringify(receipt));
		if (failures.length === 1) throw failures[0];
		if (failures.length > 1) throw new AggregateError(failures, "fixture_teardown_failed");
		assertReleased(receipt);
		return receipt;
	}

	/** The registered path's attachment world, made on first use; its root goes to the reaper too. */
	async function world(): Promise<AttachmentWorld> {
		if (files === undefined) {
			files = await attachmentWorld(barriers, registered!.agentId, registered!.convId);
			own(realpathSync(files.root));
		}
		return files;
	}
	/** Await the first matching event of a channel ("rpc": engine RPC output, "gateway": a fixture gateway answer). */
	function waitOn<T>(channel: "rpc" | "gateway", predicate: (event: T) => boolean, label: string) {
		const result = Promise.withResolvers<T>();
		const timer = setTimeout(() => { events.off(channel, onEvent); result.reject(new Error(`timeout:${label}`)); }, STEP_TIMEOUT);
		const onEvent = (event: T) => {
			if (!predicate(event)) return;
			clearTimeout(timer);
			events.off(channel, onEvent);
			result.resolve(event);
		};
		events.on(channel, onEvent);
		return { promise: result.promise, cancel: () => { clearTimeout(timer); events.off(channel, onEvent); } };
	}
	/** Await the first matching RPC event. */
	const waitFor = (predicate: (event: Json) => boolean, label: string) => waitOn<Json>("rpc", predicate, label);
	/** A start that fails at any step tears down what it made (servers, env, cwd, fetch, the temp root) before it reports the failure. */
	async function failStart(error: unknown): Promise<void> {
		try { await releaseOwned(); }
		catch (cleanup) { throw new AggregateError([error, cleanup], `fixture_start_failed:${error instanceof Error ? error.message : String(error)}`); }
	}

	let engine = "";
	let native = "";
	const modelInputs: string[] = [];
	let bindings: AgentToolBindings | undefined;
	try {
		for (const dir of ["home", "agent", "sessions", "work", "store"]) mkdirSync(join(temp, dir));
		// Before the first engine open applies the home guard (agent-control registers the restricted executor on the registered path).
		if (registered) execHost = await startExecHost(temp);
		store = new Store(storeDir);
		engine = buildEngineClone(temp, source, options.patchDir, options.candidateManifest);
		native = join(engine, "node_modules/@code-yeongyu/senpi/dist");
		const model = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
			const path = new URL(request.url).pathname;
			const body = object(await request.json());
			providerRequests.push({ path, tools: Array.isArray(body.tools) ? body.tools.map(object).map((tool) => String(tool.name)) : [], input: JSON.stringify(body.input ?? []) });
			if (path !== "/v1/responses") {
				external.push({ url: `${new URL(request.url).origin}${path}`, reason: "provider_path" });
				return new Response("unknown provider path", { status: 404 });
			}
			try { await barriers.pass("provider_send"); }
			catch (error) {
				if (error instanceof FixtureCrash) return new Response("fixture provider crash", { status: 500 });
				throw error;
			}
			const input = Array.isArray(body.input) ? body.input.map(object) : [];
			modelInputs.push(JSON.stringify(input.slice(-2).map((item) => ({ role: item.role, type: item.type, content: JSON.stringify(item.content ?? item.output ?? "").slice(0, 160) }))));
			// A provider answer that would hand the request on to another endpoint (the fetch guard must refuse it).
			if (turnInput(body).texts.some((text) => text.includes("REDIRECT_EXTERNAL"))) return new Response(null, { status: 307, headers: { location: "http://127.0.0.1:1/v1/responses" } });
			return scripted(body, ++requests);
		} });
		servers.push({ server: model, port: model.port! });
		if (registered) {
			const { AgentToolBindings, AgentToolInternalApi } = await import("../../src/hub.ts");
			bindings = new AgentToolBindings();
			const agentDefinition = (await import("./agent-control.ts")).definition();
			for (const dir of [join(runtimeDir, "secrets"), join(knowledge, "source"), join(knowledge, "outputs"), join(knowledge, "notes")]) mkdirSync(dir, { recursive: true });
			writeFileSync(join(runtimeDir, "secrets/omo-ws-token"), token, { mode: 0o600 });
			const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
				const path = new URL(request.url).pathname;
				let response: Response;
				if (path === "/api/profile") response = Response.json({ nickname: "Fixture", agentName: "Fixture main" });
				else if (AgentToolInternalApi.route(path)) {
					response = await new AgentToolInternalApi({ store: store!, resolver: bindings!.resolver, omoToken: token, changed: () => {}, policy: enginePolicy }).handle(request, true);
				} else if (request.headers.get("authorization") !== `Bearer ${token}`) response = new Response("unauthorized", { status: 401 });
				else if (path === `/internal/agent/${encodeURIComponent(registered.agentId)}`) response = Response.json(agentDefinition);
				// The real attachment routes (BC11): agent-control's zgw_attachment_read and the engine's document resolver.
				else if (path === "/internal/attachment-read" || path === "/internal/attachment-document") {
					const served = await world();
					response = await releaseRoute((forwarded) => (path === "/internal/attachment-read" ? served.api.internalRead(forwarded, true) : served.api.internalDocument(forwarded, true)),
						request, "bridge-token");
					if (path === "/internal/attachment-read") releases.push(response.status);
				}
				// zgw_agent_history_search: the agent comes from the session context; the answer echoes the trusted query.
				else if (path === "/internal/agent-history") {
					const query = new URL(request.url).searchParams;
					response = Response.json({ agent: query.get("agent"), query: query.get("query"), matches: [] });
				}
				else response = new Response("not found", { status: 404 });
				const call = { path, status: response.status, body: response.headers.get("content-type")?.includes("json") ? await response.clone().json() : null };
				gatewayCalls.push(call);
				events.emit("gateway", call);
				return response;
			} });
			servers.push({ server: gateway, port: gateway.port! });
		}
		writeFileSync(join(temp, "agent/settings.json"), JSON.stringify({ snapshot: false, defaultProvider: "openai", defaultModel: MODEL.id,
			disabledBuiltinExtensions: options.mcpServers ? [] : ["mcp"], compaction: { speculativeEnabled: false, idleCompactionEnabled: false }, retry: { enabled: false } }));
		if (options.mcpServers) writeFileSync(join(temp, "agent/mcp.json"), JSON.stringify({ mcpServers: options.mcpServers }));
		process.chdir(work);
		for (const key of ["ZIGMINI_HOME", "ZGW_HOME", "ZGW_PORT", "ZGW_WORK_URL", "ZGW_OMO_TOKEN_FILE", "ZGW_OMO_BIN"]) delete process.env[key];
		Object.assign(process.env, { HOME: join(temp, "home"), OMO_CODING_AGENT_DIR: join(temp, "agent"),
			SENPI_CODING_AGENT_DIR: join(temp, "agent"), OMO_OFFLINE: "1", SENPI_OFFLINE: "1",
			// The engine's built-in rules extension reads the operator's global rules (~/.claude/CLAUDE.md, ~/.claude/rules,
			// ~/.config/opencode/AGENTS.md) through os.homedir(), which ignores HOME: the home guard caught it. Its own switch turns it off.
			PI_RULES_DISABLED: "1",
			// The registered path's runtime home, gateway and engine SDK (loadEngineSdk) are the fixture's own.
			...(registered ? { ZIGMINI_HOME: runtimeDir, ZGW_WORK_URL: `http://127.0.0.1:${servers[1]!.port}`, ZGW_OMO_BIN: join(engine, "node_modules/.bin/omo") } : {}) });
		// Bun's os.homedir() ignores HOME, so the env-based homes are what the fixture can isolate (and what runtimeHome() reads).
		for (const [name, path] of [["home", process.env.HOME ?? ""], ["runtime_home", runtimeHome()]] as const) if (!inside(temp, path)) throw new Error(`fixture_production_home:${name}`);
		globalThis.fetch = guardedFetch(realFetch, () => servers.map(({ port }) => port), external, allowedCalls);
	} catch (error) {
		await failStart(error);
		throw error;
	}

	async function open(sessionPath?: string, sessionContext: Readonly<Record<string, string>> | null = options.sessionContext ?? null) {
		if (processEngine !== undefined && processEngine !== engine) throw new Error("fixture_engine_process_reused");
		processEngine = engine;
		// Before any engine module loads: the kernel guard of the operator's real home (applied once per process, or inherited).
		// The default source may be unbuilt when a test names its own source; the guard keeps only existing paths.
		installHomeGuard([isolationBaseRoot(process.env, contractEngineInputs(REPO), () => true), contractEngineRoot(process.env, contractEngineInputs(REPO), () => true), source]);
		const { ModelRuntime } = await import(`${native}/core/model-runtime.js`);
		const { AuthStorage } = await import(`${native}/core/auth-storage.js`);
		const { SessionManager } = await import(`${native}/core/session-manager.js`);
		const { createAgentSessionRuntime } = await import(`${native}/core/agent-session-runtime.js`);
		const { createCliRuntimeFactory } = await import(`${native}/main.js`);
		const { parseArgs } = await import(`${native}/cli/args.js`);
		const { createRpcConnectionHandler } = await import(`${native}/modes/rpc/connection-handler.js`);
		const ai = join(engine, "node_modules/@earendil-works/pi-ai/dist");
		const catalog = await import(`${ai}/providers/all.js`);
		const adapter = await import(`${ai}/api/openai-responses.js`);
		const agentDir = join(temp, "agent");
		writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: {},
			disabledProviders: catalog.builtinProviders().map((provider: { id: string }) => provider.id).filter((id: string) => id !== "openai") }));
		const modelRuntime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({ openai: { type: "api_key", key: "fixture-local-only" } }),
			modelsPath: join(agentDir, "models.json"), agentDir, allowModelNetwork: false, refreshOnCreate: false, signal: AbortSignal.timeout(120_000) });
		const stream = (model: object, context: object, options: object) =>
			adapter.streamSimple(model, context, { ...options, apiKey: "fixture-local-only", maxRetries: 0, transport: "sse" });
		await modelRuntime.registerNativeProvider({ id: "openai", name: "Local scripted HTTP fixture",
			getModels: () => [{ ...MODEL, baseUrl: `http://127.0.0.1:${servers[0]!.port}/v1` }],
			auth: { apiKey: { resolve: async () => ({ auth: {}, source: "fixture" }) } }, stream, streamSimple: stream });
		// full-access is the native preset that allows everything; the agent authority must still decide. The registered path loads
		// the bridge's extensions with discovery and built-ins on, like production; the engine-only launch keeps none.
		const parsed = parseArgs(registered
			? ["--mode", "rpc", ...BRIDGE_EXTENSIONS.flatMap((path) => ["-e", path]), "--no-skills", "--no-context-files", "--no-prompt-templates", "--no-themes",
				"--permission-preset=full-access"]
			: ["--mode", "rpc", "--no-extensions", "--no-skills", "--no-context-files", "--no-prompt-templates", "--no-themes", "--permission-preset=full-access",
				"--tools", "read,bash,edit,write"]);
		if (parsed.diagnostics.length) throw new Error("native_cli_arguments");
		// An agent session of the registered path runs in its knowledge folder (agent-control requires that cwd).
		const cwd = registered && sessionContext?.zgw_role === "agent" ? knowledge : work;
		const factory = createCliRuntimeFactory({ parsed, cwd, agentDir, appMode: "rpc" }, { modelRuntime });
		const manager = sessionPath ? SessionManager.open(sessionPath) : SessionManager.create(cwd, join(temp, "sessions"));
		const runtime = await createAgentSessionRuntime(factory, { cwd, agentDir, sessionManager: manager,
			launchProfile: { cwd, promptSurface: "app", autoTitle: false, retryFallback: { modelFallback: false, fallbackChains: {} },
				...(sessionContext ? { sessionKind: "interactive", sessionContext } : {}) } });
		const handler = createRpcConnectionHandler(runtime, { writeRaw(chunk: string) {
			for (const line of chunk.split("\n").filter(Boolean)) events.emit("rpc", object(JSON.parse(line)));
		}, waitForBackpressure: async () => {} });
		await handler.ready;
		openPolicySent = false;
		return { manager, runtime, handler };
	}

	async function rpc(type: string, params: Json = {}): Promise<Json> {
		if (!current) throw new Error("native_runtime_missing");
		const id = `agent-tool-${++sequence}`;
		const response = waitFor((event) => event.type === "response" && event.id === id, type);
		try {
			await current.handler.handleInputLine(JSON.stringify({ id, type, ...params }));
			return await response.promise;
		} finally { response.cancel(); }
	}
	async function ok(type: string, params: Json = {}): Promise<Json> {
		const event = await rpc(type, params);
		if (event.success !== true) throw new Error(`native_rpc:${type}:${String(event.error)}`);
		return event.data === undefined ? {} : object(event.data);
	}
	async function turn(message: string, clientInputId: string): Promise<void> {
		const end = waitFor((event) => event.type === "agent_end", `prompt:${clientInputId}:agent_end`);
		try {
			await ok("prompt", { message, clientInputId });
			await end.promise;
			await idle();
		} finally { end.cancel(); }
	}
	/** The prompts the engine still settles after an agent_end. */
	async function idle(): Promise<void> {
		await Promise.all(current?.handler.pendingPrompts() ?? []);
	}
	/**
	 * Engine crash and restart: the session is reopened from its durable transcript; the in-memory policy is gone. The reopen
	 * passes the start's session context unless `sessionContext` says otherwise (null: a host that sends none). `fresh` opens a new
	 * session file instead of the current transcript.
	 */
	async function restartEngine(restart: { readonly sessionContext?: Readonly<Record<string, string>> | null; readonly fresh?: boolean } = {}): Promise<void> {
		const path = current?.manager.getSessionFile();
		if (typeof path !== "string") throw new Error("native_transcript_missing");
		await barriers.pass("before_release");
		const released = current;
		current = undefined;
		await released?.handler.dispose();
		current = await open(restart.fresh === true ? undefined : path, restart.sessionContext === undefined ? options.sessionContext ?? null : restart.sessionContext);
		await ok("set_model", { provider: "openai", modelId: MODEL.id });
	}
	/** Gateway crash and restart: the Store connection is closed and the same database is opened again. */
	function restartGateway(): void {
		store!.close();
		store = new Store(storeDir);
	}

	const entries = (customType: string) => (current?.manager.getEntries() ?? []).filter((entry: Json) => entry.type === "custom" && entry.customType === customType);
	const countFor = (customType: string, operationId: string) => entries(customType).filter((entry: Json) => object(entry.data).operationId === operationId).length;
	const messages = () => current?.manager.buildSessionContext().messages ?? [];
	const toolResults = () => messages().filter((entry: Json) => entry.role === "toolResult");
	const finals = () => messages().filter((entry: Json) => entry.role === "assistant")
		.map((entry: Json) => (Array.isArray(entry.content) ? entry.content : []).map(object).map((part) => String(part.text ?? "")).join(""))
		.filter((text: string) => text.startsWith("FINAL:"));
	const assistantTexts = () => messages().filter((entry: Json) => entry.role === "assistant")
		.map((entry: Json) => (Array.isArray(entry.content) ? entry.content : []).map(object).map((part) => String(part.text ?? "")).join(""));

	/** Engine RPC calls the production deliverer made, by command type. */
	const engineCalls: Record<string, number> = {};
	/** The engine command function the production deliverer receives (Hub.agentToolEngine), with barriers. */
	const command = async (type: string, params: Record<string, unknown>): Promise<unknown> => {
		engineCalls[type] = (engineCalls[type] ?? 0) + 1;
		if (type === "extension_request") {
			// The engine-only launch loads no gateway extension, so there is no exposure to push; the registered path asks agent-control.
			if (!registered) return {};
			const answer = await ok(type, params);
			extensionAnswers.push({ name: String(params.name), answer });
			return answer;
		}
		if (type === "zgw.agent_tool_policy") {
			if (!openPolicySent) await barriers.pass("initial_authority");
			const applied = await ok(type, params);
			openPolicySent = true;
			await barriers.pass("policy_acked");
			return applied;
		}
		if (type === "zgw.agent_tool_activate") {
			await barriers.pass("before_activate");
			return ok(type, params);
		}
		if (type === "zgw.agent_tool_execute") {
			await barriers.pass("before_execute");
			const executed = await ok(type, params);
			await barriers.pass("after_execute");
			return executed;
		}
		if (type === "zgw.agent_tool_resume") {
			await barriers.pass("before_resume");
			const end = waitFor((event) => event.type === "agent_end", "resume:agent_end");
			let out: unknown;
			try {
				const data = await ok(type, params);
				if (data.duplicate === true) out = { accepted: false, duplicate: true };
				else {
					await barriers.pass("resume_admission");
					await end.promise;
					await idle();
					out = { accepted: true, duplicate: false };
				}
			} finally { end.cancel(); }
			await barriers.pass("after_resume");
			return out;
		}
		return ok(type, params);
	};
	/** The production DeliveryLedger (the current Store's toolPermissions) with barriers around reserve/start/result (the deliverer awaits these). */
	const ledger = (): DeliveryLedger => {
		const tools = () => store!.toolPermissions;
		return {
			deliveryTarget: (id: string) => tools().deliveryTarget(id),
			readyInvocations: (convId: string) => tools().readyInvocations(convId),
			invocation: (id: string) => tools().invocation(id),
			policyGrants: (agentId: string) => tools().policyGrants(agentId),
			ackPolicy: (sessionId: string, agentId: string, revision: number) => tools().ackPolicy(sessionId, agentId, revision),
			installPolicy: (sessionId: string, agentId: string, ack: ManagedPolicyAck) => tools().installPolicy(sessionId, agentId, ack),
			activatePolicy: (sessionId: string, agentId: string, ack: ManagedPolicyAck) => tools().activatePolicy(sessionId, agentId, ack),
			reserve: async (id: string, generation: number) => { await barriers.pass("before_reserve"); return tools().reserve(id, generation); },
			start: async (id: string, generation: number, ack: { durableSessionId: string }) => {
				await barriers.pass("before_start");
				const started = tools().start(id, generation, ack);
				await barriers.pass("after_start");
				return started;
			},
			result: async (id: string, generation: number, outcome: Parameters<DeliveryLedger["result"]>[2]) => {
				await barriers.pass("before_result");
				const stored = tools().result(id, generation, outcome);
				await barriers.pass("after_result");
				return stored;
			},
			continued: (continuationId: string) => tools().continued(continuationId),
			staleStarted: (convId: string) => tools().staleStarted(convId),
		} as unknown as DeliveryLedger;
	};
	let generation = 0;
	/**
	 * A gateway process's deliverer: a fresh executor generation each time (a restarted gateway is a new generation). With a
	 * `binding` the engine command is the Hub's bound one (Hub.agentToolEngine of a managed session).
	 */
	function deliverer(engineLive: () => boolean = () => true, binding?: EngineBinding) {
		const own = ++generation;
		const engineCommand = binding ? boundEngineCommand(command, binding) : command;
		// Production wiring (src/main.ts): an unprovable outcome becomes the owner's needs_review card.
		const made = createAgentToolDeliverer({ ledger: ledger(), engine: () => (engineLive() ? engineCommand : null), generation: own,
			review: (invocationId, reason) => { store!.reviewAgentToolOutcome(invocationId, reason); } });
		return { generation: own, deliver: (invocationId: string): Promise<ProductionDelivery> => made.deliver(invocationId), deliverReady: made.deliverReady };
	}
	const sessionId = () => String(current!.manager.getSessionId());

	/**
	 * The Hub's open of a managed agent session (src/hub.ts bindAgentTools): bind this open, hand the secret and identity to
	 * agent-control (zgw.agent_tool_bind), then push the current policy with this open's rebind and bind sequence.
	 */
	async function bindOpen(): Promise<{ readonly binding: EngineBinding; readonly sequence: number; readonly pushed: SessionPolicyOutcome }> {
		const { agentId, convId } = registered!;
		const durableSessionId = sessionId();
		const issued = bindings!.bind({ role: "agent", agentId, convId, convEpoch: 1, lifecycleEpoch: store!.toolPermissions.policyGrants(agentId).view.lifecycleEpoch,
			sessionPath: String(current!.manager.getSessionFile()), durableSessionId }, () => true);
		await command("extension_request", { name: "zgw.agent_tool_bind", data: { secret: issued.secret, identity: issued.identity } });
		const binding = engineBinding(issued.identity);
		const pushed = await pushSessionPolicy({ ledger: store!.toolPermissions, engine: engineCommands(boundEngineCommand(command, binding, { rebind: true, sequence: issued.sequence })) },
			{ agentId, durableSessionId });
		return { binding, sequence: issued.sequence, pushed };
	}
	/**
	 * The registered agent's attachments (BC11). `share` is the owner's file pick and Send to this agent's conversation (one grant),
	 * `bind` the Hub's attachment bind of the current session (zgw.attachment_bind), `revoke` the owner's grant revoke. `context`
	 * opens an agent session without the managed tool binding (an attachment read needs no tool grant). `releases` lists the
	 * statuses of the read route's answers.
	 */
	function attachmentsOf(agentId: string, convId: string) {
		return {
			context: { zgw_conv: convId, zgw_role: "agent", zgw_agent: agentId } as Readonly<Record<string, string>>,
			releases,
			async share(name: string, text: string): Promise<{ readonly attachmentId: string; readonly grantId: string }> {
				const w = await world();
				const { attachmentId } = await w.select(name, text, randomUUID(), convId);
				const accepted = await w.send({ convId, attachments: [attachmentId], submissionId: randomUUID() });
				return { attachmentId, grantId: String(accepted.attachments[0].grantId) };
			},
			async bind(): Promise<void> {
				const w = await world();
				const issued = w.bindings.bind({ role: "agent", agentId, convId, convEpoch: 1, lifecycleEpoch: w.store.attachments.recipientEpoch(agentId),
					sessionPath: String(current!.manager.getSessionFile()), durableSessionId: sessionId() }, () => true);
				const inputId = randomUUID();
				const event = w.store.appendEvent(convId, "main.input", { origin: "user", input_ref: { message_seq: 0 }, input_id: inputId });
				w.store.consumeMainInput(event);
				w.bindings.setInput(convId, issued.identity.sessionIncarnation, inputId, event.seq);
				await command("extension_request", { name: "zgw.attachment_bind", data: { secret: issued.secret, identity: issued.identity, inputId } });
			},
			async revoke(shared: { readonly attachmentId: string; readonly grantId: string }): Promise<number> {
				const w = await world();
				return (await w.web(`/api/attachments/${shared.attachmentId}/revoke`, { body: { grantId: shared.grantId, expectedRevision: 1 } })).status;
			},
		};
	}
	/** The registered path's agent; an engine-only fixture refuses, so a registered-path contract can never pass on --no-extensions. */
	function registeredAgent() {
		if (!registered) throw new Error("fixture_registered_path_required");
		return { ...registered, knowledge, context: managedAgentContext(registered.agentId, registered.convId), gatewayCalls, extensionAnswers, bindOpen,
			attachments: attachmentsOf(registered.agentId, registered.convId) };
	}

	try {
		current = await open();
		await ok("set_model", { provider: "openai", modelId: MODEL.id });
		requireEngineCapabilities((await ok("get_protocol_info")).capabilities);
	} catch (error) {
		await failStart(error);
		throw error;
	}

	let disposing: Promise<CleanupReceipt> | undefined;
	/**
	 * Stop everything the fixture owns, once (a second call returns the first one's result). The before_cleanup barrier comes first;
	 * the evidence file and the teardown run whether or not it crashed, and a teardown failure wins over the barrier's.
	 */
	function dispose(evidence: { file: string; body: Json } | null): Promise<CleanupReceipt> {
		disposing ??= (async () => {
			try { await barriers.pass("before_cleanup"); }
			finally {
				try {
					const dir = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR;
					if (dir && evidence) {
						mkdirSync(dir, { recursive: true });
						writeFileSync(join(dir, evidence.file), JSON.stringify({ ...evidence.body,
							engine: engineDescription(source, options.candidateManifest),
							model: "local scripted HTTP fixture (no paid or subscription model)" }, null, 2).replaceAll(REAL_HOME, "~") + "\n");
					}
				} finally { await releaseOwned(); }
			}
			return receipt!;
		})();
		return disposing;
	}

	return {
		temp, work, engine, engineCalls, barriers, modelInputs, providerRequests, allowedCalls, external,
		launch: registered ? "bridge-extensions" as const : "engine-only" as const,
		engineSummary: engineDescription(source, options.candidateManifest),
		savedEnv, savedCwd, savedFetch: realFetch,
		get store() { return store!; },
		get manager() { return current!.manager; },
		get session() { return current!.runtime.session; },
		get disposed() { return disposing !== undefined; },
		get receipt() { return receipt; },
		sessionId, waitFor, rpc, ok, turn, idle, restartEngine, restartGateway, entries, countFor, toolResults, finals, assistantTexts, deliverer, dispose, command,
		waitForGateway: (predicate: (call: GatewayCall) => boolean, label: string) => waitOn<GatewayCall>("gateway", predicate, label),
		waiters: () => events.listenerCount("rpc") + events.listenerCount("gateway"),
		registeredAgent,
	};
}
export type AgentToolEngine = Awaited<ReturnType<typeof startAgentToolEngine>>;
