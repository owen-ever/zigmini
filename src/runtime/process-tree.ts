// Bug 136: the code that picks signal targets. A tree may start only at a direct child of this process, holds only that
// child's descendants, and never holds pid 0 or 1, this process or one of its ancestors; a group signal is refused for a
// group that holds one of those. A mutant of an older tree walk (`&&` -> `||`) once put every process of the Mac into the
// tree. Improvement 514 todo 8 moved this from test/fixtures/mutation-safe.ts so the heavy-slot runner stops a command's
// whole tree with it; the mutation runners still use it through that fixture.

export interface SignalDeps {
	readonly ps: () => Promise<string>;
	readonly kill: (pid: number, signal: NodeJS.Signals) => void;
	readonly self: number;
}

const PS = ["/bin/ps", "-A", "-o", "pid=,ppid=,pgid=,lstart="];

/** The `ps -o pid=,ppid=,pgid=,lstart=` table of every process; the start time tells a reused pid from the process it had. */
export function processTable(): Promise<string> {
	return Bun.$`${PS}`.quiet().text();
}

const REAL: SignalDeps = {
	ps: processTable,
	kill: (pid, signal) => process.kill(pid, signal),
	self: process.pid,
};

export interface ProcessRow { readonly ppid: number; readonly pgid: number; readonly start: string }

/** The rows of a process table by pid; `start` is the lstart column, empty in a table without it. */
export function processRows(table: string): Map<number, ProcessRow> {
	const rows = new Map<number, ProcessRow>();
	for (const line of table.split("\n")) {
		const match = /^(\d+)\s+(\d+)\s+(\d+)\s*(.*)$/.exec(line.trim());
		if (match) rows.set(Number(match[1]), { ppid: Number(match[2]), pgid: Number(match[3]), start: match[4]! });
	}
	return rows;
}

function protectedPids(rows: Map<number, ProcessRow>, self: number): Set<number> {
	const kept = new Set([0, 1, self]);
	for (let pid = rows.get(self)?.ppid; pid !== undefined && !kept.has(pid); pid = rows.get(pid)?.ppid) kept.add(pid);
	return kept;
}

function refuse(what: string, pid: number): never {
	throw new Error(`mutation_kill_refused:${what}:${pid}`);
}

/** The pids to signal for the tree of `root` in a `ps -o pid=,ppid=,pgid=` table; empty when root is gone. */
export function treeTargets(table: string, root: number, self: number): Set<number> {
	const rows = processRows(table);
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

/**
 * The tree of `root` when it is still a direct child of `self`, else empty: a child that has already exited may have left
 * its pid to an unrelated process, which is never a target. A protected root is still refused.
 */
export function childTree(table: string, root: number, self: number): Set<number> {
	const rows = processRows(table);
	return rows.get(root)?.ppid === self || protectedPids(rows, self).has(root) ? treeTargets(table, root, self) : new Set();
}

/** The group to signal for `pid`: null when no process is in group `pid`; refused when it holds a protected process. */
export function groupTarget(table: string, pid: number, self: number): number | null {
	const rows = processRows(table);
	const kept = protectedPids(rows, self);
	if (kept.has(pid) || rows.get(self)?.pgid === pid) refuse("protected_group", pid);
	const members = [...rows].filter(([, row]) => row.pgid === pid).map(([member]) => member);
	if (members.some((member) => kept.has(member))) refuse("protected_group", pid);
	return members.length > 0 ? pid : null;
}

/** Sends `signal`; a process that is already gone is fine. macOS answers EPERM for a group whose members are all exiting zombies. */
export function send(deps: Pick<SignalDeps, "kill">, pid: number, signal: NodeJS.Signals): void {
	try {
		deps.kill(pid, signal);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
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
	const table = Bun.spawnSync(PS, { windowsHide: true }).stdout.toString();
	if (groupTarget(table, pid, process.pid) !== null) send(REAL, -pid, "SIGKILL");
}
