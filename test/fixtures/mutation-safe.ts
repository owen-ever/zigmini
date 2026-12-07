import { realpathSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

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

// Bug 136: the only code that sends signals for the runners, kept out of every mutation region. A mutant of the old tree
// walk in test/fixtures/mutation.ts (`&&` -> `||`) put every process of the Mac into the tree. Here a tree may start only at
// a direct child of this process, holds only that child's descendants, and never holds pid 0 or 1, this process or one of
// its ancestors; a group signal is refused for a group that holds one of those.

export interface SignalDeps {
	readonly ps: () => Promise<string>;
	readonly kill: (pid: number, signal: NodeJS.Signals) => void;
	readonly self: number;
}

const PS = ["/bin/ps", "-A", "-o", "pid=,ppid=,pgid="];
const REAL: SignalDeps = {
	ps: () => Bun.$`${PS}`.quiet().text(),
	kill: (pid, signal) => process.kill(pid, signal),
	self: process.pid,
};

interface Row { readonly ppid: number; readonly pgid: number }

function parse(table: string): Map<number, Row> {
	const rows = new Map<number, Row>();
	for (const line of table.split("\n")) {
		const [pid, ppid, pgid] = line.trim().split(/\s+/).map(Number);
		if (Number.isInteger(pid) && Number.isInteger(ppid) && Number.isInteger(pgid)) rows.set(pid!, { ppid: ppid!, pgid: pgid! });
	}
	return rows;
}

function protectedPids(rows: Map<number, Row>, self: number): Set<number> {
	const kept = new Set([0, 1, self]);
	for (let pid = rows.get(self)?.ppid; pid !== undefined && !kept.has(pid); pid = rows.get(pid)?.ppid) kept.add(pid);
	return kept;
}

function refuse(what: string, pid: number): never {
	throw new Error(`mutation_kill_refused:${what}:${pid}`);
}

/** The pids to signal for the tree of `root` in a `ps -o pid=,ppid=,pgid=` table; empty when root is gone. */
export function treeTargets(table: string, root: number, self: number): Set<number> {
	const rows = parse(table);
	const kept = protectedPids(rows, self);
	if (kept.has(root)) refuse("protected_root", root);
	const row = rows.get(root);
	if (row === undefined) return new Set();
	if (row.ppid !== self) refuse("not_a_child", root);
	const tree = new Set([root]);
	const queue = [root];
	while (queue.length > 0) {
		const parent = queue.pop()!;
		for (const [pid, { ppid }] of rows) {
			if (ppid !== parent || tree.has(pid) || kept.has(pid)) continue;
			tree.add(pid);
			queue.push(pid);
		}
	}
	return tree;
}

/** The group to signal for `pid`: null when no process is in group `pid`; refused when it holds a protected process. */
export function groupTarget(table: string, pid: number, self: number): number | null {
	const rows = parse(table);
	const kept = protectedPids(rows, self);
	if (kept.has(pid) || rows.get(self)?.pgid === pid) refuse("protected_group", pid);
	const members = [...rows].filter(([, row]) => row.pgid === pid).map(([member]) => member);
	if (members.some((member) => kept.has(member))) refuse("protected_group", pid);
	return members.length > 0 ? pid : null;
}

function send(deps: SignalDeps, pid: number, signal: NodeJS.Signals): void {
	try {
		deps.kill(pid, signal);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		// macOS answers EPERM for a group whose members are all exiting zombies.
		if (code !== "ESRCH" && !(pid < 0 && code === "EPERM")) throw error;
	}
}

/**
 * Kills a direct child and every descendant, including descendants that moved to their own process group (a nested mutant
 * child, a test file's runner). The tree is stopped first so nothing forks or is re-parented while it is collected.
 */
export async function killTree(root: number, deps: SignalDeps = REAL): Promise<void> {
	const tree = new Set<number>();
	let table = "";
	for (let round = 0; round < 3; round++) {
		table = await deps.ps();
		for (const pid of treeTargets(table, root, deps.self)) tree.add(pid);
		for (const pid of tree) send(deps, pid, "SIGSTOP");
	}
	for (const pid of tree) {
		const group = groupTarget(table, pid, deps.self);
		if (group !== null) send(deps, -group, "SIGKILL");
		send(deps, pid, "SIGKILL");
	}
}

/** Kills the process group of a child that was started in its own group; refused for a protected group. */
export function killGroup(pid: number): void {
	const table = Bun.spawnSync(PS).stdout.toString();
	if (groupTarget(table, pid, process.pid) !== null) send(REAL, -pid, "SIGKILL");
}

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

type LeafOutcome = { readonly kind: "timeout" } | { readonly kind: "verdict"; readonly killedBy: string | null };

export async function runLeafChild(command: readonly string[], options: {
	readonly cwd: string;
	readonly temp: string;
	readonly cleanup: readonly string[];
	readonly limitMs: number;
}): Promise<LeafOutcome> {
	const supervisor = Bun.spawn(superviseLeaf(command, options.cleanup, options.limitMs), {
		cwd: options.cwd, env: { ...process.env, TMPDIR: options.temp, [LEAF_CHILD_ENV]: "1" },
		stdin: "pipe", stdout: "pipe", stderr: "pipe",
	});
	// Keep the ownership pipe open until the supervisor has waited for the child and cleaned the paths.
	const [code, stdout, stderr] = await Promise.all([
		supervisor.exited, new Response(supervisor.stdout).text(), new Response(supervisor.stderr).text(),
	]);
	const receiptAt = stderr.lastIndexOf(LEAF_CLEANUP);
	const diagnostic = (receiptAt === -1 ? stderr : stderr.slice(0, receiptAt)).trim();
	const tail = diagnostic.split("\n").at(-1) ?? "";
	const receipt = receiptAt === -1 ? "" : stderr.slice(receiptAt + LEAF_CLEANUP.length);
	if (receipt === "interrupted\n" && code === 124) throw new MutationLeafError("interrupted", code, tail);
	const timedOut = receipt === "timeout\n" && code === 124;
	if (!timedOut && receipt !== "exited\n") throw new MutationLeafError("cleanup", code, tail);
	return leafVerdict(stdout, code, timedOut, tail);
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
