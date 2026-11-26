export type ProcessRow = { readonly pid: number; readonly ppid: number };

export type FreezeDeps = {
	readonly table: () => readonly ProcessRow[];
	readonly signal: (pid: number, signal: "SIGSTOP") => void;
};

export function psTable(): ProcessRow[] {
	return new TextDecoder().decode(Bun.spawnSync(["ps", "-axo", "pid=,ppid="]).stdout).trim().split("\n").map((line) => {
		const [pid, ppid] = line.trim().split(/\s+/).map(Number);
		return { pid: pid!, ppid: ppid! };
	});
}

const SYSTEM: FreezeDeps = { table: psTable, signal: (pid, signal) => process.kill(pid, signal) };

/**
 * Bug 344: SIGSTOP `root` and then every process under it, parent before child. The children of a process are read from
 * the process table only after that process is stopped. A stopped parent cannot reap, so a child it started stays in the
 * table (alive, or as a zombie that keeps its pid) until the parent continues: its SIGSTOP cannot fail with ESRCH and
 * cannot reach a reused pid. One table read of the running tree (the old way) could list a short-lived helper of the OMO
 * host (ps, git, python3, the keychain helper) that exited and was reaped before its SIGSTOP. Returns the stopped pids in
 * the order they were stopped, `root` first.
 */
export function freezeTree(root: number, deps: FreezeDeps = SYSTEM): number[] {
	const stopped: number[] = [];
	const stop = (pid: number) => {
		deps.signal(pid, "SIGSTOP");
		stopped.push(pid);
	};
	stop(root);
	for (let i = 0; i < stopped.length; i++) {
		const parent = stopped[i];
		for (const row of deps.table()) if (row.ppid === parent && !stopped.includes(row.pid)) stop(row.pid);
	}
	return stopped;
}
