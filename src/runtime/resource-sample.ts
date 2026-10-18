import type { ResourceSample } from "./overlap-policy.ts";

export interface ProcessRss {
	readonly pid: number;
	readonly ppid: number;
	readonly rssBytes: number;
}

export class ResourceParseError extends Error {
	constructor(readonly field: string) {
		super(`invalid_resource_output:${field}`);
	}
}

export function parseSysctlNumber(output: string): number {
	if (!/^\d+\s*$/.test(output)) throw new ResourceParseError("sysctl");
	return Number(output.trim());
}

export function parseAvailableBytes(output: string): number {
	const pageSize = /page size of (\d+) bytes/.exec(output);
	if (!pageSize) throw new ResourceParseError("page_size");
	let pages = 0;
	for (const name of ["free", "inactive", "speculative", "purgeable"]) {
		const match = new RegExp(`^Pages ${name}:\\s+(\\d+)\\.\\s*$`, "m").exec(output);
		if (!match) throw new ResourceParseError(`pages_${name}`);
		pages += Number(match[1]);
	}
	return pages * Number(pageSize[1]);
}

export function parseSwapUsedBytes(output: string): number {
	const match = /\bused\s*=\s*(\d+(?:\.\d+)?)([KMGT])\b/.exec(output);
	if (!match) throw new ResourceParseError("swap_used");
	const exponent = "KMGT".indexOf(match[2] ?? "") + 1;
	return Number(match[1]) * 1024 ** exponent;
}

export function parseProcessRss(output: string): readonly ProcessRss[] {
	return output.trim().split("\n").filter((line) => !/^\s*PID\s+PPID\s+RSS\s*$/.test(line)).map((line) => {
		const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(line);
		if (!match) throw new ResourceParseError("ps");
		return { pid: Number(match[1]), ppid: Number(match[2]), rssBytes: Number(match[3]) * 1024 };
	});
}

/** Includes the root, descendants at every depth, and no unrelated processes. */
export function treeRss(rootPid: number, processes: readonly ProcessRss[]): number {
	const children = new Map<number, ProcessRss[]>();
	for (const row of processes) {
		const siblings = children.get(row.ppid) ?? [];
		siblings.push(row);
		children.set(row.ppid, siblings);
	}
	const pending = [rootPid];
	const visited = new Set<number>();
	let total = 0;
	while (pending.length > 0) {
		const pid = pending.pop();
		if (pid === undefined) break;
		if (visited.has(pid)) continue;
		visited.add(pid);
		total += processes.find((row) => row.pid === pid)?.rssBytes ?? 0;
		for (const child of children.get(pid) ?? []) pending.push(child.pid);
	}
	return total;
}

export type ResourceCommand = (command: readonly string[]) => Promise<string>;

async function runResourceCommand(command: readonly string[]): Promise<string> {
	const proc = Bun.spawn([...command], { stdout: "pipe", stderr: "pipe" });
	const [code, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	if (code !== 0) throw new Error(`resource_command_failed:${command.join(" ")}:${code}:${stderr}`);
	return stdout;
}

/** Read-only macOS probes. One ps snapshot measures both trees without mixing sample times. */
export async function sampleResources(
	activePid: number,
	newPid: number | null,
	run: ResourceCommand = runResourceCommand,
): Promise<ResourceSample> {
	const [pressure, memory, vm, swap, ps] = await Promise.all([
		run(["sysctl", "-n", "kern.memorystatus_vm_pressure_level"]),
		run(["sysctl", "-n", "hw.memsize"]),
		run(["vm_stat"]),
		run(["sysctl", "vm.swapusage"]),
		run(["ps", "-axo", "pid,ppid,rss"]),
	]);
	const processes = parseProcessRss(ps);
	return {
		pressureLevel: parseSysctlNumber(pressure),
		memBytes: parseSysctlNumber(memory),
		availableBytes: parseAvailableBytes(vm),
		swapUsedBytes: parseSwapUsedBytes(swap),
		activeTreeRss: treeRss(activePid, processes),
		newTreeRss: newPid === null ? null : treeRss(newPid, processes),
	};
}
