import { realpathSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { watchMemory } from "./mutation-memory.ts";

// Bug 137: the only code that removes runner temp dirs, kept out of every mutation region so a mutant of the runners
// (test/fixtures/mutation.ts, scripts/mutation-run.ts) cannot point it at a system path. A mutant once removed the bun binary.

const TEMP_ROOT = /^(?:\/private)?(?:\/tmp|\/var\/folders)\//;
const TEMP_NAME = /\/zgw-mutant-[^/]+$/;

/** Removes a runner temp dir: its real path must be a dir named zgw-mutant-* under /tmp or /var/folders. Missing is fine. */
export function removeTemp(path: string): void {
	let real: string;
	try {
		real = realpathSync(path);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT" && TEMP_ROOT.test(path) && TEMP_NAME.test(path)) return;
		throw new Error(`mutation_temp_refused:${path}`);
	}
	if (!TEMP_ROOT.test(real) || !TEMP_NAME.test(real) || !statSync(real).isDirectory()) throw new Error(`mutation_temp_refused:${path}`);
	rmSync(real, { recursive: true, force: true });
}

/**
 * Bug 133: SIGKILLs every other process whose command line names a path inside the runner temp dir `dir` (zgw-mutant-*
 * under /tmp or /var/folders). It catches what a tree walk cannot: a descendant that became an orphan (parent 1) in its own
 * group before its ancestors were killed. macOS shows /var and /tmp paths with or without /private, so both forms count.
 */
export async function reapTree(dir: string): Promise<void> {
	if (!TEMP_ROOT.test(dir) || !TEMP_NAME.test(dir)) throw new Error(`mutation_reap_refused:${dir}`);
	const bare = dir.replace(/^\/private/, "");
	const names = [`${bare}/`, `/private${bare}/`];
	for (const line of (await Bun.$`/bin/ps -axo pid=,command=`.quiet().text()).split("\n")) {
		const match = /^\s*(\d+)\s(.*)$/.exec(line);
		if (!match || Number(match[1]) === process.pid || !names.some((name) => match[2]!.includes(name))) continue;
		try {
			process.kill(Number(match[1]), "SIGKILL");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
		}
	}
}

// Bug 136: the code that sends signals for the runners lives in src/runtime/process-tree.ts (improvement 514 todo 8 moved
// it there so the heavy-slot runner uses the same targets), outside every mutation region of the runner suites.
export { groupTarget, killGroup, killTree, type SignalDeps, treeTargets } from "../../src/runtime/process-tree.ts";

/** The bun the runners start: ZGW_MUTATION_BUN (a sandbox link set by the runner's own mutation suite), else this bun. */
export function bunPath(): string {
	return process.env.ZGW_MUTATION_BUN ?? process.execPath;
}

const LEAF_CLEANUP = "\nZGW_MUTANT_LEAF_CLEANUP ";
export const LEAF_CHILD_ENV = "ZGW_MUTANT_LEAF";
export const LEAF_READY = "ZGW_MUTANT_LEAF_READY";
export const VERDICT_PREFIX = "ZGW_MUTANT_VERDICT ";
export const ERROR_PREFIX = "ZGW_MUTANT_ERROR ";

/** The existing supervisor can own one child without discovering processes when the OS forbids descendants. */
export function superviseLeaf(command: readonly string[], cleanup: readonly string[], limitMs: number): string[] {
	return ["/usr/bin/perl", join(import.meta.dir, "mutation-supervisor.pl"), "--leaf", String(limitMs), ...cleanup, "--", ...command];
}

export class MutationLeafError extends Error {
	override readonly name = "MutationLeafError";
	constructor(readonly phase: "cleanup" | "startup" | "interrupted" | "verdict", readonly code: number, readonly diagnostic: string) {
		super(`mutation_leaf_${phase}: exit ${code}${diagnostic ? ` ${diagnostic}` : ""}`);
	}
}

type LeafOutcome = { readonly kind: "timeout" } | { readonly kind: "memory" } | { readonly kind: "verdict"; readonly killedBy: string | null };

export async function runLeafChild(command: readonly string[], options: {
	readonly cwd: string;
	readonly temp: string;
	readonly cleanup: readonly string[];
	readonly limitMs: number;
	readonly limitBytes: number;
}): Promise<LeafOutcome & { readonly peakBytes: number | undefined }> {
	const supervisor = Bun.spawn(superviseLeaf(command, options.cleanup, options.limitMs), {
		cwd: options.cwd, env: { ...process.env, TMPDIR: options.temp, [LEAF_CHILD_ENV]: "1" },
		stdin: "pipe", stdout: "pipe", stderr: "pipe",
	});
	// Bug 990: a signal makes the supervisor end its child and report it as interrupted.
	let overMemory = false;
	const memory = watchMemory(supervisor.pid, options.limitBytes, () => {
		overMemory = true;
		supervisor.kill("SIGTERM");
	});
	// Keep the ownership pipe open until the supervisor has waited for the child and cleaned the paths.
	const [code, stdout, stderr] = await Promise.all([
		supervisor.exited, new Response(supervisor.stdout).text(), new Response(supervisor.stderr).text(),
	]);
	const peakBytes = memory.end(supervisor.resourceUsage()!.maxRSS);
	const receiptAt = stderr.lastIndexOf(LEAF_CLEANUP);
	const diagnostic = (receiptAt === -1 ? stderr : stderr.slice(0, receiptAt)).trim();
	const tail = diagnostic.split("\n").at(-1) ?? "";
	const receipt = receiptAt === -1 ? "" : stderr.slice(receiptAt + LEAF_CLEANUP.length);
	if (receipt === "interrupted\n" && code === 124) {
		if (overMemory) return { kind: "memory", peakBytes };
		throw new MutationLeafError("interrupted", code, tail);
	}
	const timedOut = receipt === "timeout\n" && code === 124;
	if (!timedOut && receipt !== "exited\n") throw new MutationLeafError("cleanup", code, tail);
	return { ...leafVerdict(stdout, code, timedOut, tail), peakBytes };
}

function leafVerdict(stdout: string, code: number, timedOut: boolean, tail: string): LeafOutcome {
	const lines = stdout.split("\n");
	const error = lines.find((line) => line.startsWith(ERROR_PREFIX))?.slice(ERROR_PREFIX.length);
	if (!lines.includes(LEAF_READY)) throw new MutationLeafError("startup", code, error ?? tail);
	if (error !== undefined) throw new MutationLeafError("verdict", code, error);
	const verdicts = lines.filter((line) => line.startsWith(VERDICT_PREFIX));
	if (timedOut && verdicts.length === 0) return { kind: "timeout" };
	if (verdicts.length !== 1) {
		throw new MutationLeafError("verdict", code, verdicts.length === 0 ? "missing guard verdict" : "multiple guard verdicts");
	}
	let verdict: unknown;
	try {
		verdict = JSON.parse(verdicts[0]!.slice(VERDICT_PREFIX.length));
	} catch {
		throw new MutationLeafError("verdict", code, "invalid guard verdict");
	}
	if (verdict === null || typeof verdict !== "object" || !("killedBy" in verdict) ||
		(verdict.killedBy !== null && typeof verdict.killedBy !== "string")) {
		throw new MutationLeafError("verdict", code, "invalid guard verdict");
	}
	if (code !== (verdict.killedBy === null ? 0 : 1)) throw new MutationLeafError("verdict", code, "guard verdict and exit disagree");
	return { kind: "verdict", killedBy: verdict.killedBy };
}
