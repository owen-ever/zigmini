import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultChecker, type SecurityFinding } from "../security-check.ts";
import { unsupportedFeature } from "../runtime/platform.ts";
import { say } from "../server-text.ts";

/**
 * Improvement 477: a schedule's content becomes the instruction of a new work. A `text` schedule gives its stored
 * text; a `script` schedule runs its body once and gives the standard output. The script runs as the gateway's user
 * (operator decision E: no sandbox), so this module holds the limits instead: a minimal environment with none of
 * the gateway's variables (bug 97), its own process group, a time limit, an output cap, and a secret scan of
 * whatever would go to the model provider.
 */
export type ContentKind = "script" | "text";

export interface ScheduleIdentity {
	readonly id: string;
	readonly name: string;
	readonly dueAt: string;
	/** Due time of the last started occurrence, or "" when there is none. */
	readonly lastStartedAt: string;
}

export interface ContentInput {
	readonly contentKind: ContentKind;
	readonly content: string;
	readonly cwd: string;
	readonly timeoutS: number;
	readonly schedule: ScheduleIdentity;
}

export type ContentResult =
	| { readonly kind: "output"; readonly text: string }
	| { readonly kind: "empty" }
	| {
		readonly kind: "failed";
		readonly reason: string;
		/** null when the head held a secret: then only stderrFindings (kinds and counts) are returned. */
		readonly stderrHead?: string | null;
		readonly stderrFindings?: readonly SecurityFinding[];
		readonly findings?: readonly SecurityFinding[];
	};

export interface ScriptLimits {
	readonly outputBytes: number;
	readonly stderrHeadBytes: number;
	readonly killGraceMs: number;
	/** How long to wait for the group to disappear after SIGKILL before reporting script_kill:group_alive. */
	readonly reapWaitMs: number;
}

export const SCRIPT_LIMITS: ScriptLimits = { outputBytes: 16 * 1024, stderrHeadBytes: 4 * 1024, killGraceMs: 5_000, reapWaitMs: 2_000 };
const GROUP_POLL_MS = 10;

interface SpawnOptions {
	readonly cwd: string;
	readonly env: Record<string, string>;
	readonly stdin: "ignore";
	readonly stdout: "pipe";
	readonly stderr: "pipe";
	readonly detached: true;
}
/** The parts of Bun's Subprocess the runner reads. */
export interface ScriptProcess {
	readonly pid: number;
	readonly stdout: ReadableStream<Uint8Array>;
	readonly stderr: ReadableStream<Uint8Array>;
	readonly exited: Promise<number>;
	readonly exitCode: number | null;
	readonly signalCode: NodeJS.Signals | null;
}
export type ScriptSpawn = (cmd: string[], options: SpawnOptions) => ScriptProcess;

/** process.kill's shape; tests inject one that fails to reach the signal-error path. */
export type ScriptKill = (pid: number, signal: NodeJS.Signals | 0) => void;

export interface ScriptDeps {
	readonly spawn?: ScriptSpawn;
	readonly kill?: ScriptKill;
	readonly limits?: Partial<ScriptLimits>;
}

type EndCause = "timeout" | "too_large" | "stopped";
const END_REASON: Record<EndCause, string> = { timeout: "script_timeout", too_large: "output_too_large", stopped: "script_stopped" };

/** The only gateway variables a script inherits; TMPDIR and ZGW_SCHEDULE_* are set per occurrence. */
const INHERITED_ENV = ["HOME", "PATH", "USER", "LOGNAME", "SHELL", "LANG"] as const;

const checker = defaultChecker();
/** Process group leader pid -> how to end that group; the gateway's shutdown ends them all. */
const runningGroups = new Map<number, () => void>();
/** Every script run until its temp folder is removed; the gateway's shutdown waits for them. */
const activeRuns = new Set<Promise<ContentResult>>();
/**
 * Set by stopAllScheduleScripts() and never cleared in the gateway: once shutdown began, a new run makes no folder and
 * starts no process, so the exit cannot race a run's own cleanup. Only resetScheduleScriptStopForTests() clears it.
 */
let stopping = false;
/** One run's worst case is killGraceMs + reapWaitMs; the extra second covers removing its temp folder. */
export const SHUTDOWN_WAIT_MS = SCRIPT_LIMITS.killGraceMs + SCRIPT_LIMITS.reapWaitMs + 1_000;

export async function runScheduleContent(input: ContentInput, deps: ScriptDeps = {}, platform: string = process.platform): Promise<ContentResult> {
	switch (input.contentKind) {
		case "text":
			return screenOutput(input.content);
		case "script": {
			// Improvement 700: a script saved before (or copied in) fails with the sentence; the reason shows as it is on the page and in the notice.
			const unsupported = unsupportedFeature("scheduleScript", platform);
			if (unsupported !== null) return { kind: "failed", reason: say(unsupported) };
			if (stopping) return { kind: "failed", reason: END_REASON.stopped };
			const run = runScript(input, deps);
			activeRuns.add(run);
			const forget = () => { activeRuns.delete(run); };
			void run.then(forget, forget);
			return run;
		}
		default:
			return assertNever(input.contentKind);
	}
}

/**
 * Gateway shutdown (plan row "게이트웨이 종료"): ends every running script group (SIGTERM, SIGKILL after the run's grace)
 * and resolves once each run has removed its temp folder, so the caller can exit without leaving orphans or script
 * bodies behind. From then on every run is refused (see `stopping`). Bounded by waitMs: runs still open then are
 * reported with one line and left to the exit. Never rejects; each run's own caller handles a run that rejects.
 */
export async function stopAllScheduleScripts(waitMs = SHUTDOWN_WAIT_MS): Promise<void> {
	stopping = true;
	const bound = Promise.withResolvers<"timeout">();
	const timer = setTimeout(() => bound.resolve("timeout"), waitMs);
	try {
		for (const stop of runningGroups.values()) stop();
		const runs = [...activeRuns];
		const outcome = await Promise.race([Promise.allSettled(runs), bound.promise]);
		if (outcome === "timeout") console.error(`scheduled runs: ${activeRuns.size} of ${runs.length} script runs still ending after ${waitMs} ms at shutdown`);
	} finally {
		clearTimeout(timer);
	}
}

/** Tests only: lets one test process run scripts again after a test stopped them. The gateway never calls it. */
export function resetScheduleScriptStopForTests(): void {
	stopping = false;
}

async function runScript(input: ContentInput, deps: ScriptDeps): Promise<ContentResult> {
	const limits = { ...SCRIPT_LIMITS, ...deps.limits };
	const spawn = deps.spawn ?? Bun.spawn;
	let dir: string | undefined;
	try {
		let proc: ScriptProcess;
		try {
			dir = await mkdtemp(join(tmpdir(), "zgw-sched-"));
			const script = join(dir, "script");
			await writeFile(script, input.content, { mode: 0o700 });
			const cmd = input.content.startsWith("#!") ? [script] : ["/bin/sh", script];
			if (stopping) return { kind: "failed", reason: END_REASON.stopped };
			proc = spawn(cmd, { cwd: input.cwd, env: scriptEnv(dir, input.schedule), stdin: "ignore", stdout: "pipe", stderr: "pipe", detached: true, windowsHide: true });
		} catch (error) {
			return { kind: "failed", reason: `script_spawn:${errorCode(error)}` };
		}
		return await supervise(proc, input.timeoutS * 1000, { limits, kill: deps.kill ?? process.kill });
	} finally {
		if (dir) await rm(dir, { recursive: true, force: true });
	}
}

interface GroupControl {
	readonly limits: ScriptLimits;
	readonly kill: ScriptKill;
}

/**
 * Waits for the exit and for both pipes to close. Once a limit fired, the result also waits for endGroup(): the
 * whole group is gone, including members that ignored SIGTERM and left the pipes (IS-10). When endGroup() finds
 * the group still alive, its members may hold the pipes forever, so that failure is returned without them.
 */
async function supervise(proc: ScriptProcess, timeoutMs: number, group: GroupControl): Promise<ContentResult> {
	const { limits } = group;
	let ending: { readonly cause: EndCause; readonly done: Promise<string | undefined> } | undefined;
	const groupAlive = Promise.withResolvers<string>();
	const end = (cause: EndCause) => {
		if (ending) return;
		const done = endGroup(proc.pid, group);
		void done.then((signalError) => { if (signalError) groupAlive.resolve(signalError); });
		ending = { cause, done };
	};
	const timer = setTimeout(() => end("timeout"), timeoutMs);
	runningGroups.set(proc.pid, () => end("stopped"));
	try {
		const drained = Promise.all([
			readCapped(proc.stdout, limits.outputBytes, () => end("too_large")),
			readCapped(proc.stderr, limits.stderrHeadBytes),
			proc.exited,
		]);
		const first = await Promise.race([drained, groupAlive.promise]);
		if (typeof first === "string") {
			// The live group still holds the pipes; a later pipe error must not vanish. Name and code only, never output.
			void drained.catch((error: unknown) => console.error(`scheduled runs: script pipes failed after the group could not be killed (${error instanceof Error ? error.name : typeof error}, code ${errorCode(error)})`));
			return { kind: "failed", reason: `script_kill:${first}` };
		}
		const [stdout, stderrHead] = first;
		if (ending) {
			const signalError = await ending.done;
			return { kind: "failed", reason: signalError ? `script_kill:${signalError}` : END_REASON[ending.cause] };
		}
		if (proc.exitCode !== 0) return { kind: "failed", reason: `script_exit:${proc.exitCode ?? proc.signalCode}`, ...screenStderr(stderrHead) };
		return screenOutput(stdout);
	} finally {
		clearTimeout(timer);
		runningGroups.delete(proc.pid);
	}
}

/**
 * SIGTERM to the group, SIGKILL to whatever is left after the grace, then wait until the group is gone. Closed
 * pipes say nothing about members that redirected them, so only kill(-pgid, 0) decides. Never throws (it runs
 * from timers in the gateway process). A signal error alone is no failure: macOS answers EPERM while every member
 * has exited but is not reaped yet. Only a group still there reapWaitMs after SIGKILL is a failure: its first
 * signal error other than ESRCH, or "group_alive".
 */
async function endGroup(pgid: number, { limits, kill }: GroupControl): Promise<string | undefined> {
	const termError = signalGroup(kill, pgid, "SIGTERM");
	if (await groupGone(kill, pgid, limits.killGraceMs)) return undefined;
	const killError = signalGroup(kill, pgid, "SIGKILL");
	if (await groupGone(kill, pgid, limits.reapWaitMs)) return undefined;
	return termError ?? killError ?? "group_alive";
}

/** Polls because members that are not our children give no exit event; ends as soon as the group is gone. */
async function groupGone(kill: ScriptKill, pgid: number, withinMs: number): Promise<boolean> {
	const deadline = Date.now() + withinMs;
	for (;;) {
		if (!groupExists(kill, pgid)) return true;
		if (Date.now() >= deadline) return false;
		await Bun.sleep(GROUP_POLL_MS);
	}
}

/** EPERM counts as present: macOS answers EPERM while killed members are zombies not yet reaped. */
function groupExists(kill: ScriptKill, pgid: number): boolean {
	try {
		kill(-pgid, 0);
		return true;
	} catch (error) {
		return errorCode(error) !== "ESRCH";
	}
}

/** Keeps the first `cap` bytes and drains the rest; `onOverflow` fires once more than `cap` bytes arrived. */
async function readCapped(stream: ReadableStream<Uint8Array>, cap: number, onOverflow?: () => void): Promise<string> {
	const kept: Uint8Array[] = [];
	let size = 0;
	let total = 0;
	for await (const chunk of stream) {
		total += chunk.length;
		if (size < cap) {
			const part = chunk.subarray(0, cap - size);
			kept.push(part);
			size += part.length;
		}
		if (total > cap) onOverflow?.();
	}
	return new TextDecoder().decode(Buffer.concat(kept));
}

/** Whitespace-only output is empty: no work, no tokens. Anything else is scanned before it can become a work. */
function screenOutput(raw: string): ContentResult {
	const text = raw.trim();
	if (!text) return { kind: "empty" };
	const findings = checker.scan([text]);
	return findings.length > 0 ? { kind: "failed", reason: "secret_found", findings } : { kind: "output", text };
}

/** stderr is kept in records and shown on screens, so a secret in it is reduced to kinds and counts. */
function screenStderr(stderrHead: string): { stderrHead: string | null; stderrFindings?: readonly SecurityFinding[] } {
	const stderrFindings = checker.scan([stderrHead]);
	return stderrFindings.length > 0 ? { stderrHead: null, stderrFindings } : { stderrHead };
}

function scriptEnv(dir: string, schedule: ScheduleIdentity): Record<string, string> {
	const env: Record<string, string> = {};
	for (const name of INHERITED_ENV) {
		const value = process.env[name];
		if (value !== undefined) env[name] = value;
	}
	return {
		...env,
		TMPDIR: dir,
		ZGW_SCHEDULE_ID: schedule.id,
		ZGW_SCHEDULE_NAME: schedule.name,
		ZGW_SCHEDULE_DUE_AT: schedule.dueAt,
		ZGW_SCHEDULE_LAST_STARTED_AT: schedule.lastStartedAt,
	};
}

/** Returns the error code, or undefined when the signal was sent or the group is already gone (ESRCH). */
function signalGroup(kill: ScriptKill, pgid: number, signal: "SIGTERM" | "SIGKILL"): string | undefined {
	try {
		kill(-pgid, signal);
		return undefined;
	} catch (error) {
		const code = errorCode(error);
		return code === "ESRCH" ? undefined : code;
	}
}

function errorCode(error: unknown): string {
	return error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "unknown";
}

function assertNever(value: never): never {
	throw new Error(`unknown content kind: ${String(value)}`);
}
