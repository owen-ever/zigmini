/**
 * 294 item 6: confined code execution for registered agents (plan C6).
 *
 * eval runs only in the engine's existing QuickJS cell (kernels/sandbox/sandbox-cell.ts) with the sandbox forced on.
 * Every tool the cell calls goes through the agent authority first. bash/powershell/command monitors run under
 * sandbox-exec with agent-execution.sb, in a work root that holds only copies of files the authority allowed.
 * The executor never writes to the host outside that root and never calls a settings or permission API.
 */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, normalize } from "node:path";
import { dlopen, FFIType, ptr } from "bun:ffi";
import { AgentContentError, AgentContentFiles } from "../../src/agent/file-core.ts";
import type { AuthorizationOutcome } from "../../src/agent/tool-permission-types.ts";
import { SANDBOX_CELL_MODULE } from "../../src/engine/sandbox-cell.ts";
import { moveToTrash as moveToMacTrash } from "../../src/housekeeping/trash.ts";
import { WORKSPACE_AREAS } from "./agent-skill-workspace.ts";

export { installChildFileOperations, installRestrictedExecution } from "../../src/engine/restricted-execution.ts";

export const SANDBOX_PROFILE = join(import.meta.dir, "agent-execution.sb");
/**
 * Agent isolation todo 19: the profile of a skill launch: the base profile, plus exec and read of the one script runtime (SCRIPT_RUNTIME)
 * and read of the system's time zone data, without which the runtime aborts at its first local date (ICU loads icutz*.dat there).
 */
export const SKILL_PROFILE = `${readFileSync(SANDBOX_PROFILE, "utf8")}\n;; Agent isolation todo 19: a skill launch also runs package scripts with the engine's JS runtime.\n` +
	"(allow process-exec (literal (param \"SCRIPT_RUNTIME\")))\n(allow file-read* (literal (param \"SCRIPT_RUNTIME\")) (subpath \"/private/var/db/timezone\"))\n";
export const EVAL_MEMORY_MB = 64;
export const EVAL_TIMEOUT_SECONDS = 300;
const SANDBOX_EXEC = "/usr/bin/sandbox-exec";
const BASH = "/bin/bash";

export interface AuthorityCall { readonly toolName: string; readonly args: unknown; readonly operation: string }
export type Authorize = (call: AuthorityCall) => AuthorizationOutcome | Promise<AuthorizationOutcome>;
export interface ToolResult { readonly content: readonly unknown[]; readonly details?: unknown }
export type ExecuteTool = (toolName: string, params: unknown, options?: { signal?: AbortSignal }) => Promise<ToolResult>;
export interface ResolvedSandbox { readonly enabled: boolean; readonly memoryMb: number; readonly timeoutSeconds: number }
export type Shell = "bash" | "powershell";

/** The cell's limits: always isolated, never above the engine's 64 MiB / 300 s defaults. A model cannot turn it off. */
export function forcedSandbox(requested: Partial<ResolvedSandbox> = {}): ResolvedSandbox {
	const memory = requested.memoryMb ?? EVAL_MEMORY_MB;
	const timeout = requested.timeoutSeconds ?? EVAL_TIMEOUT_SECONDS;
	return {
		enabled: true,
		memoryMb: memory > 0 ? Math.min(memory, EVAL_MEMORY_MB) : EVAL_MEMORY_MB,
		timeoutSeconds: timeout > 0 ? Math.min(timeout, EVAL_TIMEOUT_SECONDS) : EVAL_TIMEOUT_SECONDS,
	};
}

function denied(outcome: AuthorizationOutcome): Error | null {
	return outcome.decision === "allow" ? null : new Error(`agent_tool_denied:${outcome.reason}`);
}

/** Wraps the engine's executeTool so every proxied call passes the agent authority right before it runs. */
export function authorizedExecuteTool(authorize: Authorize, executeTool: ExecuteTool): ExecuteTool {
	return async (toolName, params, options) => {
		const error = denied(await authorize({ toolName, args: params, operation: toolName }));
		if (error) throw error;
		return executeTool(toolName, params, options);
	};
}

/** A copy target must be a plain relative path inside the work root. */
export function checkCopyTarget(target: string): string {
	const clean = normalize(target);
	if (target.length === 0 || target.includes("\0") || isAbsolute(target) || clean === "." || target.split("/").includes(".."))
		throw new Error("agent_exec_copy_target");
	return clean;
}

export interface CopyRequest { readonly source: string; readonly target: string }

/** Creates a fresh work root under `parent` and copies only the files the authority allows for read. */
export async function prepareWorkRoot(input: { parent: string; files: readonly CopyRequest[]; authorize: Authorize }): Promise<string> {
	const targets = input.files.map((file) => checkCopyTarget(file.target));
	for (const file of input.files) {
		const error = denied(await input.authorize({ toolName: "read", args: { path: file.source }, operation: "read" }));
		if (error) throw error;
	}
	const root = realpathSync(mkdtempSync(join(input.parent, "zgw-agent-exec-")));
	input.files.forEach((file, index) => {
		const destination = join(root, targets[index]!);
		mkdirSync(dirname(destination), { recursive: true });
		copyFileSync(file.source, destination);
	});
	return root;
}

/** The only variables a confined subprocess sees. No gateway token or runtime home is inherited; `skill` adds a skill launch's own. */
export function sandboxEnv(root: string, skill: Readonly<Record<string, string>> = {}): Record<string, string> {
	return { HOME: root, TMPDIR: root, PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8", ...skill };
}

/**
 * Agent isolation todo 19: what a launch of a session with a bound skill workspace gets: its working folder (path parts below the
 * root, the workspace inside the knowledge copy) and the usable bound skill packages, each file as the bound snapshot copy and digest.
 */
export interface SkillLaunch {
	readonly cwd: readonly string[];
	readonly packages: readonly { readonly name: string; readonly files: readonly { readonly path: string; readonly snapshot: string; readonly digest: string }[] }[];
}
export const SKILL_PACKAGES = ".skill-packages";
/** The JS runtime a skill launch may run package scripts with: the engine's own, never one a tool argument names. */
export const SCRIPT_RUNTIME = realpathSync(process.execPath);
const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
/**
 * Prepares a skill launch in `root`: the workspace's artifact folders inside the copy, and every package file copied read-only under
 * root/.skill-packages/<skill>/ from its snapshot, whose bytes must still have the bound digest. Returns the working folder and its
 * environment. Package copies live outside outputs/, so a release never publishes them.
 */
export function prepareSkillLaunch(root: string, launch: SkillLaunch): { readonly cwd: string; readonly env: Record<string, string> } {
	const cwd = join(root, ...launch.cwd.map(checkCopyTarget));
	for (const area of WORKSPACE_AREAS) mkdirSync(join(cwd, ".omo", area), { recursive: true, mode: 0o700 });
	const packages = join(root, SKILL_PACKAGES);
	mkdirSync(packages, { mode: 0o700 });
	for (const skill of launch.packages) {
		if (!SKILL_NAME.test(skill.name)) throw new Error("agent_exec_skill_name");
		for (const file of skill.files) {
			const bytes = readFileSync(file.snapshot);
			if (digest(bytes) !== file.digest) throw new Error(`skill_changed:${skill.name}`);
			const target = join(packages, skill.name, checkCopyTarget(file.path));
			mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
			writeFileSync(target, bytes, { flag: "wx", mode: 0o400 });
		}
	}
	return { cwd, env: { ZGW_SKILL_WORKSPACE: cwd, ZGW_SKILL_PACKAGES: packages, ZGW_SKILL_RUNTIME: SCRIPT_RUNTIME, BUN_BE_BUN: "1" } };
}

function checkRoot(root: string): string {
	if (!isAbsolute(root) || root.split("/").includes("..") || normalize(root) !== root) throw new Error("agent_exec_root");
	return root;
}

function sandboxPrefix(input: { root: string; shell: Shell; powershellPath?: string | null; sandboxExec?: string; scriptRuntime?: string }): string[] {
	const root = checkRoot(input.root);
	let interpreter = BASH;
	let invoke = ["-c"];
	if (input.shell === "powershell") {
		if (!input.powershellPath) throw new Error("agent_exec_powershell_missing");
		interpreter = input.powershellPath;
		invoke = ["-NoProfile", "-NonInteractive", "-Command"];
	}
	const params = ["-D", `WORK_ROOT=${root}`, "-D", `INTERPRETER=${interpreter}`, "-D", `INTERPRETER_DIR=${dirname(interpreter)}`];
	// Todo 19: only a skill launch gets the script runtime, through the base profile plus its two rules; any other launch is unchanged.
	if (input.scriptRuntime !== undefined) return [input.sandboxExec ?? SANDBOX_EXEC, "-p", SKILL_PROFILE, ...params, "-D", `SCRIPT_RUNTIME=${input.scriptRuntime}`, interpreter, ...invoke];
	return [input.sandboxExec ?? SANDBOX_EXEC, "-f", SANDBOX_PROFILE, ...params, interpreter, ...invoke];
}

export function sandboxArgs(input: { root: string; shell: Shell; script: string; powershellPath?: string }): string[] {
	return [...sandboxPrefix(input), input.script];
}

/**
 * Agent isolation todo 7: the argv of one engine launch, without its command (the engine appends it). `env -i` clears whatever
 * environment the engine's spawner passes or merges, so the confined process sees only sandboxEnv(root). `sandboxExec` is the program
 * that applies the profile (executionHost(); /usr/bin/sandbox-exec in production).
 */
export function launchArgs(input: { root: string; shell: Shell; powershellPath?: string | null; sandboxExec?: string; scriptRuntime?: string;
	skillEnv?: Readonly<Record<string, string>> }): string[] {
	const prefix = sandboxPrefix(input);
	return ["/usr/bin/env", "-i", ...Object.entries(sandboxEnv(input.root, input.skillEnv)).map(([key, value]) => `${key}=${value}`), ...prefix];
}

/** The execution handle shape the engine's process sessions provide; Bun.spawn by default. */
export interface ExecHandle { readonly stdout: ReadableStream<Uint8Array>; readonly stderr: ReadableStream<Uint8Array>; readonly exited: Promise<number>; kill(): void }
export type Spawn = (argv: readonly string[], options: { cwd: string; env: Record<string, string> }) => ExecHandle;
const bunSpawn: Spawn = (argv, options) => {
	const child = Bun.spawn([...argv], { cwd: options.cwd, env: options.env, stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });
	return { stdout: child.stdout, stderr: child.stderr, exited: child.exited, kill: () => child.kill("SIGKILL") };
};

export interface RestrictedResult { readonly exitCode: number; readonly stdout: string; readonly stderr: string; readonly timedOut: boolean }

export async function runRestricted(input: {
	root: string; shell: Shell; script: string; powershellPath?: string; timeoutMs?: number; signal?: AbortSignal; spawn?: Spawn;
}): Promise<RestrictedResult> {
	const argv = sandboxArgs(input);
	const handle = (input.spawn ?? bunSpawn)(argv, { cwd: input.root, env: sandboxEnv(input.root) });
	let timedOut = false;
	const timer = setTimeout(() => { timedOut = true; handle.kill(); }, input.timeoutMs ?? EVAL_TIMEOUT_SECONDS * 1_000);
	const onAbort = () => handle.kill();
	input.signal?.addEventListener("abort", onAbort, { once: true });
	try {
		const [stdout, stderr, exitCode] = await Promise.all([new Response(handle.stdout).text(), new Response(handle.stderr).text(), handle.exited]);
		return { exitCode, stdout, stderr, timedOut };
	} finally {
		clearTimeout(timer);
		input.signal?.removeEventListener("abort", onAbort);
	}
}

export interface EvalResult { readonly ok: boolean; readonly output: string; readonly valueRepr?: string; readonly error?: { name: string; message: string } }

/** Runs a cell in the engine's existing QuickJS sandbox. No host kernel fallback. */
export async function runAgentEval(input: {
	code: string; engineRoot: string; toolNames: () => readonly string[]; executeTool: ExecuteTool; authorize: Authorize;
	requested?: Partial<ResolvedSandbox>; signal?: AbortSignal;
}): Promise<EvalResult> {
	const cellModule = join(input.engineRoot, SANDBOX_CELL_MODULE);
	if (!existsSync(cellModule)) throw new Error("agent_eval_engine_missing");
	const { sandboxCellExecutor } = await import(cellModule);
	const executor = sandboxCellExecutor(input.code, {
		sandbox: forcedSandbox(input.requested),
		executeTool: authorizedExecuteTool(input.authorize, input.executeTool),
		toolNames: input.toolNames,
	});
	const output: string[] = [];
	const outcome = await executor({
		signal: input.signal ?? new AbortController().signal,
		emit: (message: { type: string; data?: string }) => { if (message.type === "text" && message.data) output.push(message.data); },
	});
	return { ok: outcome.ok, output: output.join(""), valueRepr: outcome.valueRepr, error: outcome.error };
}

/**
 * Agent isolation todo 7 (plan BC5/BC11, GAP-3): the restricted executor of a managed agent's real shell, monitor and raw RPC bash.
 * The patched engine (omo-5.1.79-agent-isolation-t07.patch, permission-system/dispatch.js restrictedExecutor) asks it for one launch
 * per command and releases that launch when the command ended. A launch is an owned scratch root under `parent` holding the copy
 * `copyIn` made (the agent extension copies what its read authority allows through the descriptor core), the env -i + sandbox-exec
 * argv of launchArgs and the constant environment. Its release stops every process the launch started (found by the launch's sandbox, not
 * by working folder or parent: see ownedProcesses) and waits until they exited, publishes the new or changed single-link regular files under
 * the root's outputs/ through `publish` (the file adapter, which also checks the write authority), moves the root to the Trash and reports
 * what it did. The profile never lets a launch remove, rename or recreate its root, so after the release nothing of the launch is left
 * and its root cannot come back. Nothing is ever run outside a launch. An "image" launch (agent isolation todo 9) runs no command: the
 * engine writes a native image a reply carried under its outputs/ and releases it, so the image is published through the same file adapter.
 * A "media" launch (agent isolation todo 12) runs no command either: look_at, read_video, generate_image and show_html_page read their
 * input files from its knowledge copy and write their outputs under its outputs/, which the release publishes.
 */
export type ExecKind = "bash" | "powershell" | "monitor" | "rpc" | "image" | "media";
export interface ExecRelease {
	readonly note: string;
	readonly stopped: number;
	readonly published: readonly string[];
	readonly refused: readonly { readonly name: string; readonly reason: string }[];
}
export interface ExecLaunch {
	readonly shell: string;
	readonly args: readonly string[];
	readonly cwd: string;
	readonly env: Record<string, string>;
	release(outcome: { readonly exitCode?: number | null }): Promise<ExecRelease>;
}
export interface RestrictedExecutor { prepare(request: { readonly kind: ExecKind; readonly signal?: AbortSignal }): Promise<ExecLaunch> }
export type ExecEvent =
	| { readonly phase: "released"; readonly kind: ExecKind; readonly root: string; readonly exitCode: number | null } & Omit<ExecRelease, "note">
	| { readonly phase: "refused"; readonly kind: ExecKind; readonly root: string | null; readonly reason: string };
/** Publishes one output of a launch (its path under the root) and returns its published name; throws to refuse it. */
export type Publish = (parts: readonly string[], bytes: Uint8Array) => string;
export interface ExecutorDeps {
	readonly parent: string;
	/**
	 * Fills a launch's root. Todo 19 (F6): a launch whose copy shows another output area (a collaboration peer request's own outputs)
	 * returns that area's publisher, and its release publishes only there.
	 */
	readonly copyIn: (root: string) => void | Publish | Promise<void | Publish>;
	/** Publishes one output (its path under the root, e.g. ["outputs", "r.txt"]) and returns its published name; throws to refuse it. */
	readonly publish: Publish;
	readonly powershellPath?: string | null;
	readonly stopProcesses?: (root: string) => Promise<number>;
	/** Moves a root to the Trash; executionHost().trash by default. */
	readonly trash?: (root: string) => Promise<void>;
	readonly observe?: (event: ExecEvent) => void;
	/** Todo 19: the session's skill launch (bound workspace and packages), or null; read once per launch. Media launches never use it. */
	readonly workspace?: () => SkillLaunch | null;
}

/**
 * Where a launch's profile is applied and its root trashed. Production: the system's sandbox-exec and trash tool, in the bridge process.
 * A test harness whose own process runs in a kernel sandbox registers a host process started before that sandbox (a sandboxed process
 * cannot apply another profile): test/fixtures/agent-exec-host.py, which runs only this executor's exact launch and the trash of its root.
 * The registration is process-wide like the engine's executor registry, because the engine imports this module through its own loader.
 */
export interface ExecutionHost {
	readonly sandboxExec: string;
	readonly trash: (root: string) => Promise<void>;
	/** Trusted host configuration, never a tool argument or a project configuration. Fixed for the lifetime of one call. */
	readonly codeTools?: { readonly lsp?: CodeServer; readonly ast?: CodeServer };
}
const EXECUTION_HOST = Symbol.for("zgw.agentExecutionHost");
const hostStore = () => globalThis as unknown as Record<symbol, ExecutionHost | undefined>;
export function executionHost(): ExecutionHost {
	return hostStore()[EXECUTION_HOST] ?? { sandboxExec: SANDBOX_EXEC, trash: moveToTrash };
}
/** Registers `host` for executors created from now on; the returned function puts back the previous one. */
export function installExecutionHost(host: ExecutionHost): () => void {
	const previous = hostStore()[EXECUTION_HOST];
	hostStore()[EXECUTION_HOST] = host;
	return () => { hostStore()[EXECUTION_HOST] = previous; };
}
export const OUTPUT_LIMITS = { files: 256 } as const;
const NOTE = "[agent_exec_outputs] ";
const reasonOf = (error: unknown) => error instanceof AgentContentError ? error.code : error instanceof Error ? error.message : String(error);
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Every entry under the root's outputs/, by its descriptor (a link is never followed): files with their bytes digest, the rest refused. */
function outputFiles(root: string): { readonly files: Map<string, { parts: string[]; digest: string; bytes: Buffer }>; readonly refused: { name: string; reason: string }[] } {
	const files = new Map<string, { parts: string[]; digest: string; bytes: Buffer }>();
	const refused: { name: string; reason: string }[] = [];
	using core = new AgentContentFiles(root);
	const walk = (parts: string[]) => {
		let entries;
		try { entries = core.list(parts); }
		catch (error) {
			if (error instanceof AgentContentError && error.errno === 2 && parts.length === 1) return;
			refused.push({ name: parts.join("/"), reason: reasonOf(error) });
			return;
		}
		for (const entry of entries) {
			const next = [...parts, entry.name];
			if (entry.kind === "directory") walk(next);
			else if (entry.kind !== "file" || entry.nlink !== 1n) refused.push({ name: next.join("/"), reason: entry.kind === "file" ? "not_single_regular_file" : `not_regular_file:${entry.kind}` });
			else if (files.size >= OUTPUT_LIMITS.files) refused.push({ name: next.join("/"), reason: "too_many_outputs" });
			else {
				try {
					const bytes = core.read(next);
					files.set(next.join("/"), { parts: next, digest: digest(bytes), bytes });
				} catch (error) { refused.push({ name: next.join("/"), reason: reasonOf(error) }); }
			}
		}
	};
	walk(["outputs"]);
	return { files, refused };
}

/**
 * Publishes the outputs that are new or changed since `before` (the copy), in the walk order (each folder by name, depth first); the
 * walk's refusals come first, then the publication refusals, each with its reason.
 */
function publishOutputs(root: string, before: ReadonlyMap<string, string>, publish: ExecutorDeps["publish"]): { published: string[]; refused: { name: string; reason: string }[] } {
	const { files, refused } = outputFiles(root);
	const published: string[] = [];
	for (const [name, file] of files) {
		if (before.get(name) === file.digest) continue;
		try { published.push(publish(file.parts, file.bytes)); }
		catch (error) { refused.push({ name, reason: reasonOf(error) }); }
	}
	return { published, refused };
}

export function createRestrictedExecutor(deps: ExecutorDeps): RestrictedExecutor {
	const host = executionHost();
	const stop = deps.stopProcesses ?? stopOwnedProcesses;
	const trash = deps.trash ?? host.trash;
	const observe = (event: ExecEvent) => { try { deps.observe?.(event); } catch { /* an observer never changes the outcome */ } };
	return {
		async prepare({ kind, signal }) {
			const refuse = (root: string | null, error: unknown) => { observe({ phase: "refused", kind, root, reason: reasonOf(error) }); return error; };
			if (signal?.aborted) throw refuse(null, new Error("agent_exec_aborted"));
			const shell: Shell = kind === "powershell" ? "powershell" : "bash";
			if (shell === "powershell" && !deps.powershellPath) throw refuse(null, new Error("agent_exec_powershell_missing"));
			const root = realpathSync(mkdtempSync(join(deps.parent, "zgw-agent-exec-")));
			let before: Map<string, string>;
			let args: string[];
			let cwd = root, skillEnv: Record<string, string> = {}, publish = deps.publish;
			try {
				publish = (await deps.copyIn(root)) ?? deps.publish;
				const skill = kind === "image" || kind === "media" ? null : deps.workspace?.() ?? null;
				if (skill) ({ cwd, env: skillEnv } = prepareSkillLaunch(root, skill));
				before = new Map([...outputFiles(root).files].map(([name, file]) => [name, file.digest]));
				if (signal?.aborted) throw new Error("agent_exec_aborted");
				args = launchArgs({ root, shell, powershellPath: deps.powershellPath ?? null, sandboxExec: host.sandboxExec, skillEnv,
					...(skill ? { scriptRuntime: SCRIPT_RUNTIME } : {}) });
			} catch (error) {
				await trash(root);
				throw refuse(root, error);
			}
			let released: Promise<ExecRelease> | undefined;
			return {
				shell: args[0]!, args: args.slice(1), cwd, env: sandboxEnv(root, skillEnv),
				release: (outcome) => released ??= (async () => {
					const stopped = await stop(root);
					const { published, refused } = publishOutputs(root, before, publish);
					await trash(root);
					observe({ phase: "released", kind, root, exitCode: outcome.exitCode ?? null, stopped, published, refused });
					const note = published.length + refused.length > 0 ? `${NOTE}${JSON.stringify({ published, refused })}` : "";
					return { note, stopped, published, refused };
				})(),
			};
		},
	};
}

/**
 * The launch identity (macOS, libSystem). Every process started inside a launch, however it forked, set up a new session, changed its
 * working folder or lost its parents, carries the launch's sandbox: a sandbox is inherited and cannot be left (the profile allows no
 * unsandboxed exec), and a sandboxed process cannot apply another one. That sandbox lets it read file data in its own root and not in
 * the root's parent folder, which no other process's policy matches: the bridge and ordinary processes read both, another launch reads
 * neither (its own root only), and an exited (zombie) or unknown pid passes no check. sandbox_check asks the kernel this for any pid.
 * The root exists for the whole check: the profile denies the launch any write to the root itself, only the release moves it.
 */
const SANDBOX_FILTER_PATH_NO_REPORT = 0x1 | 0x40000000;
const EVFILT_PROC = -0x5;
const EV_ADD_ONESHOT = 0x1 | 0x10;
const NOTE_EXIT = 0x80000000;
const KEVENT_BYTES = 0x20;
/** How long a release waits for the processes it killed to exit before it reports them left. */
export const EXIT_WAIT_SECONDS = 10;
let libSystem: ReturnType<typeof openLibSystem> | undefined;
function openLibSystem() {
	// sandbox_check is variadic (its path is the first variadic argument). On arm64 macOS variadic arguments go on the stack, so five unused
	// register arguments push the path to the first stack slot, where the callee reads it. Other platforms are refused, never guessed.
	if (process.platform !== "darwin" || process.arch !== "arm64") throw new Error(`agent_exec_identity_unavailable:${process.platform}-${process.arch}`);
	const { i32, u64, ptr: pointer } = FFIType;
	return dlopen("/usr/lib/libSystem.B.dylib", {
		proc_listallpids: { args: [pointer, i32], returns: i32 },
		sandbox_check: { args: [i32, pointer, i32, u64, u64, u64, u64, u64, pointer], returns: i32 },
		kqueue: { args: [], returns: i32 },
		kevent: { args: [i32, pointer, i32, pointer, i32, pointer], returns: i32 },
		close: { args: [i32], returns: i32 },
	}).symbols;
}
const system = () => libSystem ??= openLibSystem();
const cString = (text: string) => Buffer.from(`${text}\0`);
const READ_DATA = cString("file-read-data");
/** Every pid the kernel lists now. */
function allPids(): Int32Array {
	for (let capacity = 0x1000; ; capacity *= 2) {
		const pids = new Int32Array(capacity);
		const count = system().proc_listallpids(ptr(pids), pids.byteLength);
		if (count < 0) throw new Error("agent_exec_pids_unlisted");
		if (count < capacity) return pids.subarray(0, count);
	}
}
/** Whether the sandbox of `pid` lets it read file data at `path` (an unsandboxed process may read anything). */
function mayRead(pid: number, path: Buffer): boolean {
	return system().sandbox_check(pid, ptr(READ_DATA), SANDBOX_FILTER_PATH_NO_REPORT, 0n, 0n, 0n, 0n, 0n, ptr(path)) === 0;
}
/** The kernel's view of one launch: every pid listed now (one cheap call), and whether a pid is the launch's (one or two checks). */
export interface LaunchProbe { readonly pids: () => ArrayLike<number>; readonly owns: (pid: number) => boolean }
/** The probe of the launch whose root is `root`: its processes are those its sandbox lets read in the root and not beside it. */
export function launchProbe(root: string): LaunchProbe {
	const inside = cString(checkRoot(root));
	const beside = cString(dirname(root));
	return { pids: allPids, owns: (pid) => mayRead(pid, inside) && !mayRead(pid, beside) };
}
/** The running processes of the launch whose root is `root`. */
export async function ownedProcesses(root: string): Promise<Set<number>> {
	const probe = launchProbe(root);
	return new Set(Array.from(probe.pids()).filter((pid) => probe.owns(pid)));
}
/**
 * Waits up to `seconds` until each of `pids` exited (a kqueue exit event per process) and returns how many did not. A pid that already
 * exited or never existed has no event to wait for. Synchronous: a killed process exits at once, so the wait normally returns at once.
 */
export function awaitExits(pids: readonly number[], seconds: number): number {
	const lib = system();
	const queue = lib.kqueue();
	if (queue < 0) throw new Error("agent_exec_kqueue");
	try {
		const change = new DataView(new ArrayBuffer(KEVENT_BYTES));
		let pending = 0;
		for (const pid of pids) {
			change.setBigUint64(0, BigInt(pid), true);
			change.setInt16(8, EVFILT_PROC, true);
			change.setUint16(10, EV_ADD_ONESHOT, true);
			change.setUint32(12, NOTE_EXIT, true);
			if (lib.kevent(queue, ptr(change.buffer), 1, null, 0, null) === 0) pending++;
		}
		const events = new ArrayBuffer(KEVENT_BYTES * pending);
		const timeout = new BigInt64Array([BigInt(seconds), 0n]);
		while (pending !== 0) {
			const arrived = lib.kevent(queue, null, 0, ptr(events), pending, ptr(timeout));
			if (arrived <= 0) return pending;
			pending -= arrived;
		}
		return pending;
	} finally {
		lib.close(queue);
	}
}
/** How long one stop may go on; a root whose processes are not all stopped by then is reported, never left silently. */
export const STOP_SECONDS = 10;
/**
 * Stops every process of the launch (`probe`, launchProbe(root) by default) and returns how many distinct processes it stopped.
 *
 * A launch process may fork and exit faster than a scan of every pid reaches it (attempt 3, verifier D2: a fork-and-exit chain outran a
 * fixed number of scan-and-kill rounds, because each round killed pids that had already been replaced). So the stop freezes instead of
 * racing. Each pass works on one pid listing: it checks only the pids it has not judged yet and SIGSTOPs each launch process the moment
 * it finds it. A stopped process cannot fork, so later passes only have to judge the few pids that are new since the last listing, which
 * takes microseconds. After the pass, the stop lists again. If the pids are the same as before the pass, nothing forked or exited during
 * it, so its verdicts describe one moment: if it found no launch process, none is left that could start another and the stop returns.
 * Otherwise every launch process found is SIGKILLed and awaited (awaitExits), and the passes go on. A verdict is dropped once its pid
 * leaves the listing, so a pid used again is judged again (pids are handed out in order, so reuse inside one stop needs the whole pid
 * range to wrap). Past STOP_SECONDS, or when a killed process does not exit within EXIT_WAIT_SECONDS, the stop reports the root.
 */
export async function stopOwnedProcesses(root: string, probe: LaunchProbe = launchProbe(root),
	wait: (pids: readonly number[], seconds: number) => number = awaitExits, now: () => number = () => performance.now()): Promise<number> {
	const deadline = now() + STOP_SECONDS * 1_000;
	const stopped = new Set<number>();
	const judged = new Map<number, boolean>();
	let listed = Array.from(probe.pids());
	while (now() < deadline) {
		const owned: number[] = [];
		for (const pid of listed) {
			let mine = judged.get(pid);
			if (mine === undefined) {
				mine = probe.owns(pid);
				judged.set(pid, mine);
				if (mine) try { process.kill(pid, "SIGSTOP"); stopped.add(pid); } catch { /* already gone */ }
			}
			if (mine) owned.push(pid);
		}
		const next = new Set(Array.from(probe.pids()));
		for (const pid of judged.keys()) if (!next.has(pid)) judged.delete(pid);
		const steady = listed.length === next.size && listed.every((pid) => next.has(pid));
		listed = [...next];
		if (!steady) continue;
		if (owned.length === 0) return stopped.size;
		for (const pid of owned) {
			try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
			judged.delete(pid);
		}
		if (wait(owned, EXIT_WAIT_SECONDS) > 0) throw new Error(`agent_exec_processes_left:${root}`);
	}
	throw new Error(`agent_exec_processes_left:${root}`);
}

/**
 * Moves one exact temp folder to the macOS Trash through the product's single Trash call (src/housekeeping/trash.ts), so its test seam
 * ZGW_TRASH_BIN applies here too (bug 450: test/preload.ts refuses it, a test injects its own trash). Relative paths and '..' are refused.
 */
export async function moveToTrash(path: string): Promise<void> {
	checkRoot(path);
	if (!existsSync(path)) return;
	const result = await moveToMacTrash(path, "agent-exec");
	if (!result.ok) throw new Error(`agent_exec_trash_failed:${result.error}`);
}

/** A host-selected executable and its immutable runtime dependencies. No command or environment comes from the project. */
export interface CodeServer {
	readonly command: readonly string[];
	readonly readRoots: readonly string[];
	readonly executables: readonly string[];
	readonly initialization?: Readonly<Record<string, unknown>>;
}
export interface CodeRequest {
	readonly kind: "lsp" | "ast";
	readonly tool: string;
	readonly args: Record<string, unknown>;
	readonly entry: string;
	readonly authorize: (path: string) => void;
	readonly signal?: AbortSignal;
}
export type CodeRunner = (request: CodeRequest) => Promise<unknown>;
const CODE_EXECUTION_REGISTRY = Symbol.for("zgw.agentCodeExecution");
export function installCodeExecution(session: object, run: CodeRunner): () => void {
	const store = globalThis as unknown as Record<symbol, WeakMap<object, CodeRunner> | undefined>;
	const registry = store[CODE_EXECUTION_REGISTRY] ??= new WeakMap();
	registry.set(session, run);
	return () => {
		if (registry.get(session) === run) registry.set(session, async () => { throw new Error("agent_code_retired"); });
	};
}

/** What a candidate's `--version` prints; throws when it does not exit 0 (the engine's execFileSync probe). */
type VersionProbe = (path: string) => string;
const versionProbe: VersionProbe = (path) => {
	const probe = Bun.spawnSync([path, "--version"], { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 5_000, windowsHide: true });
	if (probe.exitCode !== 0) throw new Error(`agent_code_version_probe_failed:${probe.exitCode}`);
	return probe.stdout.toString();
};

/** The engine's acceptance (ast-grep-mcp/cli.js acceptsCandidate): a non-empty regular file whose `--version` answers as ast-grep. */
function answersAsAstGrep(path: string, probe: VersionProbe): boolean {
	try {
		const stats = statSync(path);
		return stats.isFile() && stats.size > 0 && probe(path).toLowerCase().includes("ast-grep");
	} catch { return false; }
}

/**
 * The ast-grep executable in the engine's own candidate order (its ast-grep server's sg-candidates, default resolveSgBinarySync): the
 * operator's OMO_AST_GREP_SG_PATH, the pinned runtime under $CODEX_HOME/runtime/ast-grep/<platform-arch> and then under
 * ~/.omo/runtime/ast-grep/<platform-arch> (where the bundled skill provisions it), the skill's OMO_AST_GREP_BIN_DIR cache, PATH, then
 * the Homebrew prefixes (macOS: a code launch runs only under sandbox-exec). The host process chooses it; no tool argument or project
 * file does.
 */
export function astGrepExecutable(env: Readonly<Record<string, string | undefined>> = process.env, home: string = homedir(),
	probe: VersionProbe = versionProbe): string | undefined {
	const value = (key: string) => env[key]?.trim() || undefined;
	const slug = `${process.platform === "darwin" ? "darwin" : "linux"}-${process.arch === "arm64" ? "arm64" : "x64"}`;
	const codexHome = value("CODEX_HOME"), cache = value("OMO_AST_GREP_BIN_DIR");
	const candidates = [value("OMO_AST_GREP_SG_PATH"), ...(codexHome === undefined ? [] : [join(codexHome, "runtime", "ast-grep", slug, "sg")]),
		join(home, ".omo", "runtime", "ast-grep", slug, "sg"),
		...(cache === undefined ? [] : [join(cache, "ast-grep"), join(cache, "sg")]), Bun.which("ast-grep"), Bun.which("sg"),
		...["/opt/homebrew/bin", "/usr/local/bin"].flatMap((prefix) => [join(prefix, "ast-grep"), join(prefix, "sg")])];
	return candidates.find((path): path is string => path !== undefined && path !== null && answersAsAstGrep(path, probe));
}

function fixedCodeServer(kind: CodeRequest["kind"]): CodeServer {
	const configured = executionHost().codeTools?.[kind];
	if (configured) return configured;
	const binary = kind === "ast" ? astGrepExecutable() : Bun.which("typescript-language-server");
	if (!binary) throw new Error(`agent_code_runtime_missing:${kind}`);
	const executable = realpathSync(binary);
	return kind === "ast"
		? { command: [executable], readRoots: [dirname(executable)], executables: [executable] }
		: { command: [process.execPath, executable, "--stdio"], readRoots: [dirname(dirname(executable))], executables: [process.execPath] };
}

/**
 * The initialization a one-call launch gives its server. The one-call LSP runtime sends its only request right after it opens the file.
 * In its default ("auto") mode the TypeScript language server answers project-wide requests from a partial-semantic syntax server
 * while the semantic server still loads the configured project; that server knows only open files, so a rename edited only the opened
 * file. A one-call launch therefore always uses the semantic server, which loads the whole project before it answers.
 */
export function codeInitialization(kind: CodeRequest["kind"], server: CodeServer): Readonly<Record<string, unknown>> | undefined {
	if (kind !== "lsp") return server.initialization;
	const tsserver = server.initialization?.tsserver;
	return { ...server.initialization, tsserver: { ...(tsserver !== null && typeof tsserver === "object" ? tsserver : {}), useSyntaxServer: "never" } };
}

/**
 * A code launch has the same process ownership and freeze-then-kill release as Todo 7, but no shell or system executable permission.
 * Its profile is separate so the existing Bash/PowerShell profile and launch argv remain byte-for-byte unchanged.
 */
export function codeProfile(root: string, entry: string, server: CodeServer): string {
	const quoted = (path: string) => JSON.stringify(checkRoot(realpathSync(path)));
	const executables = [...new Set([process.execPath, ...server.executables])];
	const reads = [...new Set([dirname(entry), dirname(process.execPath), ...server.readRoots])];
	return `(version 1)
(deny default)
(allow process-fork)
(allow process-exec ${executables.map(path => `(literal ${quoted(path)})`).join(" ")})
(allow signal (target same-sandbox))
(allow sysctl-read)
(allow file-read-metadata)
(allow file-read* (literal "/") (subpath "/usr/lib") (subpath "/usr/share") (subpath "/System")
 (subpath "/private/var/db/dyld") (subpath "/Library/Apple/System")
 (literal "/dev/null") (literal "/dev/zero") (literal "/dev/random") (literal "/dev/urandom")
 (subpath ${quoted(root)}) ${reads.map(path => `(subpath ${quoted(path)})`).join(" ")})
(allow file-write* (literal "/dev/null") (subpath ${quoted(root)}))
(deny file-write* (literal ${quoted(root)}))
(allow file-ioctl (literal "/dev/null"))
(deny network*)
(deny appleevent-send)
(deny process-info* (target others))
(deny mach-priv-task-port)`;
}

async function codeOutput(stream: ReadableStream<Uint8Array>): Promise<string> {
	const chunks: Uint8Array[] = [];
	let size = 0;
	for await (const chunk of stream) {
		size += chunk.byteLength;
		if (size > 8 * 1024 * 1024) throw new Error("agent_code_result_limit");
		chunks.push(chunk);
	}
	return Buffer.concat(chunks).toString("utf8");
}

/** Runs the candidate's one-call LSP/AST runtime over a copy, stops its whole process tree, then admits publication and trashes the copy. */
export async function runRestrictedCode(input: {
	readonly request: CodeRequest;
	readonly parent: string;
	readonly prepare: (project: string) => Record<string, unknown>;
	readonly publish: (project: string, result: unknown) => Promise<unknown>;
	readonly observe?: (event: { readonly kind: "code"; readonly stopped: number; readonly root: string; readonly exitCode: number | null }) => void;
}): Promise<unknown> {
	const { request } = input;
	request.signal?.throwIfAborted();
	const server = fixedCodeServer(request.kind);
	const root = realpathSync(mkdtempSync(join(input.parent, "zgw-agent-exec-")));
	const project = join(root, "project");
	let child: ReturnType<typeof Bun.spawn> | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let stopped = 0, exitCode: number | null = null;
	let stoppedAll = false;
	const abort = () => child?.kill("SIGKILL");
	try {
		mkdirSync(project);
		const args = input.prepare(project);
		request.signal?.throwIfAborted();
		const payload = { tool: request.tool, args, project, server: { command: server.command, initialization: codeInitialization(request.kind, server) } };
		const profile = codeProfile(root, request.entry, server);
		const processHandle = Bun.spawn([executionHost().sandboxExec, "-p", profile, process.execPath, request.entry, "agent-call"], {
			cwd: project, env: sandboxEnv(root), stdin: new Blob([JSON.stringify(payload)]), stdout: "pipe", stderr: "pipe", windowsHide: true,
		});
		child = processHandle;
		request.signal?.addEventListener("abort", abort, { once: true });
		if (request.signal?.aborted) abort();
		timer = setTimeout(abort, EVAL_TIMEOUT_SECONDS * 1000);
		const output = Promise.all([codeOutput(processHandle.stdout), codeOutput(processHandle.stderr)])
			.then(value => ({ value }), error => { abort(); return { error }; });
		exitCode = await processHandle.exited;
		// Stop inherited pipe holders before waiting for EOF. A forked descendant must not keep this call alive after its parent exits.
		stopped = await stopOwnedProcesses(root);
		stoppedAll = true;
		const captured = await output;
		if ("error" in captured) throw captured.error;
		const [stdout] = captured.value;
		request.signal?.throwIfAborted();
		if (exitCode !== 0) throw new Error(`agent_code_runtime_failed:${request.kind}:${exitCode}`);
		const response: unknown = JSON.parse(stdout);
		return await input.publish(project, response);
	} finally {
		clearTimeout(timer);
		request.signal?.removeEventListener("abort", abort);
		if (child && !stoppedAll) {
			if (exitCode === null) child.kill("SIGKILL");
			await child.exited;
			stopped = await stopOwnedProcesses(root);
		}
		await executionHost().trash(root);
		input.observe?.({ kind: "code", stopped, root, exitCode });
	}
}
