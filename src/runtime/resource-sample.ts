import { statfsSync } from "node:fs";
import * as nodeOs from "node:os";
import { CRITICAL_PRESSURE, GIB, MIN_AVAILABLE_BYTES, NORMAL_PRESSURE, type ResourceSample } from "./overlap-policy.ts";
import { isWindows } from "./platform.ts";
import { availableMemory, type WindowsKernel, windowsKernel } from "./windows-kernel.ts";
import { powershellCommand } from "./windows-process.ts";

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

/**
 * What the drives of a Mac have written since it started, from the list of DRIVES. A mounted disk image is listed as a drive too, but it
 * is a file on one of the others, which counts its bytes already.
 */
export function parseWrittenBytes(output: string): number {
	const drives = output.split(/^\+-o /m).filter((drive) => !drive.includes('"Physical Interconnect"="Virtual Interface"'));
	const written = drives.flatMap((drive) => /"Bytes \(Write\)"=(\d+)/.exec(drive)?.[1] ?? []);
	if (written.length === 0) throw new ResourceParseError("written_bytes");
	return written.reduce((sum, bytes) => sum + Number(bytes), 0);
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

export type ResourceCommand = (command: readonly string[], limitMs?: number) => Promise<string>;

/** A measuring command answers in milliseconds; one still running after this is killed, so a hanging one never piles up. */
const PROBE_LIMIT_MS = 10_000;

export async function runResourceCommand(command: readonly string[], limitMs = PROBE_LIMIT_MS): Promise<string> {
	const proc = Bun.spawn([...command], { stdout: "pipe", stderr: "pipe", timeout: limitMs, killSignal: "SIGKILL", windowsHide: true });
	const [code, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	if (code !== 0) throw new Error(`resource_command_failed:${command.join(" ")}:${code}:${stderr}`);
	return stdout;
}

export interface HostSample {
	readonly logicalCores: number;
	/** Cumulative CPU time of all cores: the use between two samples is what counts, not the load average. */
	readonly cpu: { readonly idleMs: number; readonly totalMs: number };
	readonly memBytes: number;
	readonly pressureLevel: number;
	readonly availableBytes: number;
	readonly swapUsedBytes: number;
	readonly diskFreeBytes: number;
	readonly diskTotalBytes: number;
	/** What all drives have written since the computer started: the difference between two samples is what counts. */
	readonly diskWrittenBytes: number | null;
}

const SYSCTL = "/usr/sbin/sysctl";
const VM_STAT = "/usr/bin/vm_stat";
/** Every drive with its driver below it, which counts the bytes. iostat adds reads and writes together. */
const DRIVES = ["/usr/sbin/ioreg", "-r", "-c", "IOBlockStorageDevice", "-d", "2", "-l", "-w", "0"];

export type HostMemory = Pick<HostSample, "memBytes" | "pressureLevel" | "availableBytes" | "swapUsedBytes">;

/** The Mac kernel's number for warning pressure, between NORMAL_PRESSURE and CRITICAL_PRESSURE. */
const WARNING_PRESSURE = 2;

/** Windows has no pressure level of its own, so the limits that count on every computer for its available memory give one. */
function windowsPressure(availableBytes: number): number {
	return availableBytes < GIB ? CRITICAL_PRESSURE : availableBytes < MIN_AVAILABLE_BYTES ? WARNING_PRESSURE : NORMAL_PRESSURE;
}

/** Asked of the kernel, not of PowerShell: the gateway reads this every few seconds as long as the switch is on. */
export function windowsMemory(kernel: Pick<WindowsKernel, "memory" | "pageFileBytes">): HostMemory {
	const memory = kernel.memory();
	const availableBytes = availableMemory(memory);
	return { memBytes: memory.totalBytes, pressureLevel: windowsPressure(availableBytes), availableBytes, swapUsedBytes: kernel.pageFileBytes() };
}

async function macMemory(run: ResourceCommand): Promise<HostMemory> {
	const [memory, pressure, vm, swap] = await Promise.all([
		run([SYSCTL, "-n", "hw.memsize"]),
		run([SYSCTL, "-n", "kern.memorystatus_vm_pressure_level"]),
		run([VM_STAT]),
		run([SYSCTL, "vm.swapusage"]),
	]);
	return {
		memBytes: parseSysctlNumber(memory), pressureLevel: parseSysctlNumber(pressure),
		availableBytes: parseAvailableBytes(vm), swapUsedBytes: parseSwapUsedBytes(swap),
	};
}

/**
 * Read-only probes for the heavy-slot cap and the resource values. On a Mac absolute binaries keep the sample independent of the launchd PATH, and
 * memory is available bytes (free+inactive+speculative+purgeable), never os.freemem(), which counts free pages only.
 * diskFreeBytes covers the runtime-home volume and uses bavail, which leaves out APFS purgeable space (conservative).
 * Any failing probe rejects, but for the written bytes: the heavy slots do not need them, so they are null then.
 */
export async function sampleHost(
	home: string,
	run: ResourceCommand = runResourceCommand,
	os: { availableParallelism(): number; cpus(): readonly Pick<nodeOs.CpuInfo, "times">[] } = nodeOs,
	statfs: (path: string) => { bavail: number; blocks: number; bsize: number } = statfsSync,
	platform: string = process.platform,
	kernel: () => WindowsKernel = windowsKernel,
): Promise<HostSample> {
	const windows = isWindows(platform) ? kernel() : null;
	const [memory, diskWrittenBytes] = windows
		? [windowsMemory(windows), windows.diskWrittenBytes()]
		: await Promise.all([macMemory(run), run(DRIVES).then(parseWrittenBytes).catch(() => null)]);
	const times = os.cpus().map((core) => core.times);
	const disk = statfs(home);
	return {
		logicalCores: os.availableParallelism(),
		cpu: {
			idleMs: times.reduce((sum, core) => sum + core.idle, 0),
			totalMs: times.reduce((sum, core) => sum + core.user + core.nice + core.sys + core.idle + core.irq, 0),
		},
		...memory,
		diskFreeBytes: disk.bavail * disk.bsize,
		diskTotalBytes: disk.blocks * disk.bsize,
		diskWrittenBytes,
	};
}

/** The first PowerShell call after a start also compiles PARENTS_SOURCE, so it gets longer than a Mac command. */
export const WINDOWS_PROBE_LIMIT_MS = 30_000;

/** The parent of every process from the kernel32 process snapshot, as [pid, parent, pid, parent, ...]. */
const PARENTS_SOURCE = `using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class ZgwParents {
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Entry { public uint size; public uint usage; public uint pid; public IntPtr heap;
		public uint module; public uint threads; public uint parent; public int priority; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string file; }
	[DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snapshot, ref Entry entry);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr snapshot, ref Entry entry);
	[DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
	public static int[] Read() {
		IntPtr snapshot = CreateToolhelp32Snapshot(2, 0);
		if (snapshot == new IntPtr(-1)) throw new InvalidOperationException();
		try {
			List<int> found = new List<int>(); Entry entry = new Entry(); entry.size = (uint)Marshal.SizeOf(typeof(Entry));
			for (bool more = Process32FirstW(snapshot, ref entry); more; more = Process32NextW(snapshot, ref entry)) { found.Add((int)entry.pid); found.Add((int)entry.parent); }
			return found.ToArray();
		} finally { CloseHandle(snapshot); }
	}
}`;

/**
 * PowerShell that fills `$parents` (pid to parent pid). Get-Process of PowerShell 5.1 knows no parent, and WMI (CIM) refuses a
 * network logon (an SSH session), so they come from the process snapshot. Where PowerShell may not compile (a locked-down PC),
 * CIM is tried; when that is refused too, `$parents` stays empty.
 */
export const READ_PARENTS = `$parents = @{}
try { Add-Type -TypeDefinition ('${PARENTS_SOURCE.replaceAll('"', "' + [char]34 + '")}'); $list = [ZgwParents]::Read()
	for ($i = 0; $i -lt $list.Length; $i += 2) { $parents[$list[$i]] = $list[$i + 1] }
} catch { try { Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId -OperationTimeoutSec 5 | ForEach-Object { $parents[[int]$_.ProcessId] = [int]$_.ParentProcessId } } catch { } }`;

/**
 * Prints `p <pid> <parent pid> <bytes>` per process and `s <MiB>` for the used page file. Without `$parents` every process is its
 * own parent, so a tree counts as its root process alone. The page file is known to CIM only: without it no `s` line is printed.
 */
const WINDOWS_PROBE = `$ErrorActionPreference = 'Stop'; ${READ_PARENTS}
Get-Process | ForEach-Object { $parent = $parents[$_.Id]; if ($null -eq $parent) { $parent = $_.Id }; 'p {0} {1} {2}' -f $_.Id, $parent, $_.WorkingSet64 }
try { 's {0}' -f (Get-CimInstance Win32_PageFileUsage -OperationTimeoutSec 5 | Measure-Object -Property CurrentUsage -Sum).Sum } catch { }
exit 0`;

async function sampleWindows(activePid: number, newPid: number | null, run: ResourceCommand, os: Pick<typeof nodeOs, "totalmem" | "freemem">): Promise<ResourceSample> {
	const output = await run(powershellCommand(WINDOWS_PROBE), WINDOWS_PROBE_LIMIT_MS);
	const processes = [...output.matchAll(/^p (\d+) (\d+) (\d+)\r?$/gm)].map((row): ProcessRss => ({ pid: Number(row[1]), ppid: Number(row[2]), rssBytes: Number(row[3]) }));
	if (processes.length === 0) throw new ResourceParseError("windows_processes");
	// Unlike on a Mac, freemem() counts the memory Windows can give out at once.
	const availableBytes = os.freemem();
	return {
		pressureLevel: windowsPressure(availableBytes),
		memBytes: os.totalmem(),
		availableBytes,
		swapUsedBytes: Number(/^s (\d+)\r?$/m.exec(output)?.[1] ?? 0) * 1024 ** 2,
		activeTreeRss: treeRss(activePid, processes),
		newTreeRss: newPid === null ? null : treeRss(newPid, processes),
	};
}

/** Read-only probes of this computer. On a Mac one ps snapshot measures both trees without mixing sample times. */
export async function sampleResources(
	activePid: number,
	newPid: number | null,
	run: ResourceCommand = runResourceCommand,
	platform: string = process.platform,
	os: Pick<typeof nodeOs, "totalmem" | "freemem"> = nodeOs,
): Promise<ResourceSample> {
	if (isWindows(platform)) return sampleWindows(activePid, newPid, run, os);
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
