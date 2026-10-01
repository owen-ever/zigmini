import { realpathSync } from "node:fs";

export type ProcessIdentity = {
	readonly pid: number;
	readonly ppid: number;
	readonly state: string;
	readonly command: string;
	readonly fingerprint: string;
};

export class ActualFixtureError extends Error {
	override readonly name = "ActualFixtureError";
}

export function command(
	argv: readonly string[],
	options: { readonly check?: boolean; readonly env?: Readonly<Record<string, string>> } = {},
): { readonly code: number; readonly stdout: string; readonly stderr: string } {
	const result = Bun.spawnSync([...argv], {
		env: options.env,
		stdout: "pipe",
		stderr: "pipe",
		timeout: 15_000,
		killSignal: "SIGTERM",
	});
	const output = {
		code: result.exitCode,
		stdout: result.stdout.toString(),
		stderr: result.stderr.toString(),
	};
	if (options.check !== false && output.code !== 0) {
		throw new ActualFixtureError(
			`command failed (${output.code}): ${JSON.stringify(argv)}\n${output.stderr}`,
		);
	}
	return output;
}

function parseIdentity(line: string): ProcessIdentity {
	const parts = line.trim().split(/\s+/);
	if (parts.length < 9) throw new ActualFixtureError(`unexpected ps row: ${line}`);
	const pid = Number(parts[0]);
	const ppid = Number(parts[1]);
	const state = parts[2];
	const commandText = parts.slice(8).join(" ");
	if (!Number.isSafeInteger(pid) || !Number.isSafeInteger(ppid) || !state || !commandText) {
		throw new ActualFixtureError(`invalid ps row: ${line}`);
	}
	return {
		pid,
		ppid,
		state,
		command: commandText,
		fingerprint: [parts[0], parts[1], ...parts.slice(3)].join(" "),
	};
}

export function processIdentity(pid: number, marker: string): ProcessIdentity {
	const output = command(
		["ps", "-ww", "-p", String(pid), "-o", "pid=,ppid=,state=,lstart=,command="],
		{ check: false },
	);
	if (output.code !== 0 || !output.stdout.trim()) throw new ProcessLookupError(pid);
	const identity = parseIdentity(output.stdout);
	if (!identity.command.includes(marker) && !ownedCwd(pid, marker)) {
		throw new ActualFixtureError(`PID ${pid} is not owned by marker ${marker}`);
	}
	return identity;
}

function ownedCwd(pid: number, marker: string): boolean {
	const output = command(["lsof", "-a", "-p", String(pid), "-d", "cwd", "-Fn"], { check: false });
	if (output.code !== 0) {
		if (command(["ps", "-p", String(pid), "-o", "pid="], { check: false }).stdout.trim()) {
			throw new ActualFixtureError(`cannot establish titled process ownership: ${pid}`);
		}
		return false;
	}
	// The factory registers canonical markers; they remain usable after removal.
	const root = marker;
	return output.stdout.split("\n").filter((line) => line.startsWith("n")).some((line) => {
		const path = line.slice(1);
		return path === root || path.startsWith(`${root}/`);
	});
}

export function assertNativeExecutable(identity: ProcessIdentity, executable: string): void {
	const output = command(["lsof", "-a", "-p", String(identity.pid), "-d", "txt", "-Fn"]).stdout;
	if (!output.split("\n").includes(`n${realpathSync(executable)}`)) {
		throw new ActualFixtureError(`native executable mismatch: ${identity.pid}`);
	}
}

export function controllerIdentity(pid: number): string {
	const output = command(
		["/bin/ps", "-ww", "-p", String(pid), "-o", "pid=,ppid=,lstart=,command="],
		{ check: false },
	);
	if (output.code !== 0 || !output.stdout.trim()) throw new ProcessLookupError(pid);
	return output.stdout.trim();
}

class ProcessLookupError extends Error {
	override readonly name = "ProcessLookupError";
	constructor(readonly pid: number) {
		super(`process not found: ${pid}`);
	}
}

export function isProcessLookup(error: unknown): error is ProcessLookupError {
	return error instanceof ProcessLookupError;
}

export function ownedProcesses(marker: string): readonly ProcessIdentity[] {
	const cwdPids = new Set<number>();
	let pid = 0;
	const root = marker;
	for (const field of command(["lsof", "-nP", "-d", "cwd", "-Fpn"]).stdout.split("\n")) {
		if (field.startsWith("p")) pid = Number(field.slice(1));
		if (field.startsWith("n") && (field.slice(1) === root || field.slice(1).startsWith(`${root}/`))) {
			cwdPids.add(pid);
		}
	}
	const rows = command([
		"ps",
		"-Aww",
		"-o",
		"pid=,ppid=,state=,lstart=,command=",
	]).stdout.split("\n");
	return rows
		.filter((row) => row.includes(marker) || cwdPids.has(Number(row.trim().split(/\s+/)[0])))
		.map(parseIdentity)
		.filter((identity) => identity.command.includes(marker) || cwdPids.has(identity.pid));
}

export function ownedWorkloadProcesses(marker: string): readonly ProcessIdentity[] {
	return ownedProcesses(marker).filter(
		(identity) =>
			!identity.command.includes("/process-exit.py") &&
			!identity.command.includes("/actual_wait_exit.py") &&
			!identity.command.includes("/actual_log_watch.py"),
	);
}

export function descendants(
	rootPid: number,
	identities: readonly ProcessIdentity[],
): readonly ProcessIdentity[] {
	const selected = new Map<number, ProcessIdentity>();
	let frontier = [rootPid];
	while (frontier.length > 0) {
		const parents = new Set(frontier);
		const next = identities.filter((identity) => parents.has(identity.ppid));
		for (const identity of next) selected.set(identity.pid, identity);
		frontier = next.map((identity) => identity.pid);
	}
	return [...selected.values()];
}

export function signalOwned(
	identity: ProcessIdentity,
	marker: string,
	signal: NodeJS.Signals | 0,
): void {
	const current = processIdentity(identity.pid, marker);
	if (!sameIncarnation(identity, current)) {
		throw new ActualFixtureError(`PID incarnation changed before ${signal}: ${identity.pid}`);
	}
	process.kill(identity.pid, signal);
}

export function sameIncarnation(
	before: ProcessIdentity,
	after: ProcessIdentity,
): boolean {
	const beforeParts = before.fingerprint.split(" ");
	const afterParts = after.fingerprint.split(" ");
	return (
		before.pid === after.pid &&
		beforeParts.slice(2).join(" ") === afterParts.slice(2).join(" ")
	);
}

export function assertTcpListener(identity: ProcessIdentity, port: number): void {
	const output = command([
		"lsof",
		"-nP",
		"-a",
		"-p",
		String(identity.pid),
		`-iTCP:${port}`,
		"-sTCP:LISTEN",
	], { check: false });
	if (output.code !== 0 || !output.stdout.includes(`:${port} (LISTEN)`)) {
		throw new ActualFixtureError(`bridge endpoint is not owned by PID ${identity.pid}`);
	}
}

export function assertUnixSocketOwner(identity: ProcessIdentity, socketPath: string): void {
	const output = command(
		["lsof", "-nP", "-a", "-p", String(identity.pid), "-U"],
		{ check: false },
	);
	if (output.code !== 0 || !output.stdout.includes(socketPath)) {
		throw new ActualFixtureError(`native socket is not owned by PID ${identity.pid}`);
	}
}
