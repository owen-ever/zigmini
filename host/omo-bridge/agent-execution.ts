/**
 * 294 item 6: confined code execution for registered agents (plan C6).
 *
 * eval runs only in the engine's existing QuickJS cell (kernels/sandbox/sandbox-cell.ts) with the sandbox forced on.
 * Every tool the cell calls goes through the agent authority first. bash/powershell/command monitors run under
 * sandbox-exec with agent-execution.sb, in a work root that holds only copies of files the authority allowed.
 * The executor never writes to the host outside that root and never calls a settings or permission API.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, normalize } from "node:path";
import type { AuthorizationOutcome } from "../../src/agent/tool-permission-types.ts";

export const SANDBOX_PROFILE = join(import.meta.dir, "agent-execution.sb");
export const EVAL_MEMORY_MB = 64;
export const EVAL_TIMEOUT_SECONDS = 300;
const SANDBOX_EXEC = "/usr/bin/sandbox-exec";
const BASH = "/bin/bash";
const CELL_MODULE = "node_modules/@code-yeongyu/senpi-codemode/src/kernels/sandbox/sandbox-cell.ts";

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

/** The only variables a confined subprocess sees. No gateway token or runtime home is inherited. */
export function sandboxEnv(root: string): Record<string, string> {
	return { HOME: root, TMPDIR: root, PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8" };
}

function checkRoot(root: string): string {
	if (!isAbsolute(root) || root.split("/").includes("..") || normalize(root) !== root) throw new Error("agent_exec_root");
	return root;
}

export function sandboxArgs(input: { root: string; shell: Shell; script: string; powershellPath?: string }): string[] {
	const root = checkRoot(input.root);
	let interpreter = BASH;
	let invoke = ["-c"];
	if (input.shell === "powershell") {
		if (!input.powershellPath) throw new Error("agent_exec_powershell_missing");
		interpreter = input.powershellPath;
		invoke = ["-NoProfile", "-NonInteractive", "-Command"];
	}
	return [SANDBOX_EXEC, "-f", SANDBOX_PROFILE, "-D", `WORK_ROOT=${root}`, "-D", `INTERPRETER=${interpreter}`,
		"-D", `INTERPRETER_DIR=${dirname(interpreter)}`, interpreter, ...invoke, input.script];
}

/** The execution handle shape the engine's process sessions provide; Bun.spawn by default. */
export interface ExecHandle { readonly stdout: ReadableStream<Uint8Array>; readonly stderr: ReadableStream<Uint8Array>; readonly exited: Promise<number>; kill(): void }
export type Spawn = (argv: readonly string[], options: { cwd: string; env: Record<string, string> }) => ExecHandle;
const bunSpawn: Spawn = (argv, options) => {
	const child = Bun.spawn([...argv], { cwd: options.cwd, env: options.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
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
	const cellModule = join(input.engineRoot, CELL_MODULE);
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

/** Moves one exact temp folder to the macOS Trash. Relative paths and '..' are refused. */
export async function moveToTrash(path: string): Promise<void> {
	checkRoot(path);
	if (!existsSync(path)) return;
	const child = Bun.spawn(["/usr/bin/trash", path], { stdout: "ignore", stderr: "pipe" });
	const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
	if (code !== 0) throw new Error(`agent_exec_trash_failed:${code}:${stderr.trim()}`);
}
