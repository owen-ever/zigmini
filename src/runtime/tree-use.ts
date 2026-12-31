import { dlopen, FFIType } from "bun:ffi";
import { isWindows } from "./platform.ts";
import { type HostMemory, windowsMemory } from "./resource-sample.ts";
import { availableMemory, type WindowsKernel, windowsKernel } from "./windows-kernel.ts";

/**
 * Improvement 741: how much memory and CPU a command uses, its child processes included. The macOS kernel answers per
 * process in microseconds, so a run can be read every USE_SAMPLE_MS; `ps` would cost a process of its own each time and
 * shows no memory that macOS compressed. Windows is asked the same way (improvement 700). Other systems have no reader here: a
 * command then stays without a record.
 */

export interface ProcessUse {
	/** Tells a reused pid from the process it had. */
	readonly start: bigint;
	/** The physical footprint: private memory, compressed (on Windows: paged out) memory included, shared files left out. */
	readonly bytes: number;
	/** The largest footprint of the whole life of the process, kept by the kernel, so a peak between two reads counts. */
	readonly peakBytes: number;
	/** The CPU time of the process and, on a Mac, of the children it has waited for. */
	readonly cpuMs: number;
}

/** A virtual machine that runs now. Its memory is in no process tree, also not in that of the command that works in it. */
export interface Machine {
	/** The program that macOS holds responsible for it: the same name each time that program starts its machine. */
	readonly by: string;
	readonly bytes: number;
	/** The most it can reach; Infinity when that cannot be read. */
	readonly limit: number;
}

export interface ProcessReader {
	/** Bug 910: absent on Windows, where nobody has checked yet whether the memory of the WSL machine can be read. */
	machines?(): readonly Machine[];
	children(pid: number): readonly number[];
	/** The process group a command leads; on Windows, which has none, everything in the job of this process. */
	group(pgid: number): readonly number[];
	/** Null when the process is gone or belongs to another user. */
	use(pid: number): ProcessUse | null;
	name(pid: number): string;
	/** Free, inactive and purgeable memory, the sum parseAvailableBytes takes from vm_stat. */
	availableBytes(): number;
	/** Improvement 991: the memory of the whole computer, the values the gateway samples with programs (sampleHost). */
	host?(): HostMemory;
	/**
	 * The CPU time of everything this process has started, ended processes included; null while nothing counts it. Windows only: there
	 * no process takes over the time of a child that ended.
	 */
	startedCpuMs?(): number | null;
}

const PROC_PGRP_ONLY = 2;
const PROC_PPID_ONLY = 6;
const RUSAGE_INFO_V4 = 4;
const HOST_VM_INFO64 = 4;
const PROC_PID_REGION_INFO = 7;
const MAX_PIDS = 8_192;
const NAME_BYTES = 64;

/** A mapped region of a process. */
export interface Region {
	readonly start: bigint;
	readonly bytes: bigint;
	readonly tag: number;
}

export interface MachineKernel {
	/** The program that asked for the process. */
	responsible(pid: number): number;
	/** The first region at `from` or behind it; null behind the last one. */
	region(pid: number, from: bigint): Region | null;
}

/** macOS runs the machine of every program in a process of its own; proc_name gives the first 31 characters of its name. */
const MACHINE_PROCESS = "com.apple.Virtualization.Virt";
/** VM_MEMORY_APPLICATION_SPECIFIC_1: the memory of the guest, mapped as a whole when the machine starts. */
const GUEST_MEMORY_TAG = 240;

/**
 * Bug 910. The program that owns a machine is read and not listed, so any program that uses the machines of macOS counts. The walk
 * over the regions takes 10 to 30 ms: a limit is kept while its process lives, once two walks agreed, since a machine that has just
 * started may not have mapped everything.
 */
export function machineList(reader: Pick<ProcessReader, "children" | "name" | "use">, kernel: MachineKernel): () => readonly Machine[] {
	const limits = new Map<number, { readonly start: bigint; readonly limit: number; readonly sure: boolean }>();
	const limitOf = (pid: number, start: bigint): number => {
		const last = limits.get(pid);
		const known = last?.start === start ? last : undefined;
		if (known?.sure) return known.limit;
		let bytes = 0;
		for (let region = kernel.region(pid, 0n); region !== null; region = kernel.region(pid, region.start + region.bytes)) {
			if (region.tag === GUEST_MEMORY_TAG) bytes += Number(region.bytes);
		}
		if (bytes === 0) return Infinity;
		limits.set(pid, { start, limit: bytes, sure: known?.limit === bytes });
		return bytes;
	};
	return () => reader.children(1).filter((pid) => reader.name(pid).startsWith(MACHINE_PROCESS)).flatMap((pid) => {
		const use = reader.use(pid);
		const by = reader.name(kernel.responsible(pid));
		return use === null || by === "" ? [] : [{ by, bytes: use.bytes, limit: limitOf(pid, use.start) }];
	});
}

/** Null when `system` does not tell who is responsible for a process, which is private API of macOS: no machine is known then. */
export function openMachineKernel(system = "/usr/lib/libSystem.B.dylib"): MachineKernel | null {
	const { symbols: proc } = dlopen("/usr/lib/libproc.dylib", {
		proc_pidinfo: { args: [FFIType.i32, FFIType.i32, FFIType.u64, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
	});
	let responsible: (pid: number) => number;
	try {
		responsible = dlopen(system, {
			responsibility_get_pid_responsible_for_pid: { args: [FFIType.i32], returns: FFIType.i32 },
		}).symbols.responsibility_get_pid_responsible_for_pid;
	} catch {
		return null;
	}
	// struct proc_regioninfo
	const info = new Uint8Array(96);
	const field = new DataView(info.buffer);
	return {
		responsible: (pid) => responsible(pid),
		region(pid, from) {
			if (proc.proc_pidinfo(pid, PROC_PID_REGION_INFO, from, info, info.length) !== info.length) return null;
			return { start: field.getBigUint64(80, true), bytes: field.getBigUint64(88, true), tag: field.getUint32(32, true) };
		},
	};
}

function openDarwin(): ProcessReader {
	const { symbols: proc } = dlopen("/usr/lib/libproc.dylib", {
		proc_listpids: { args: [FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
		proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 },
		proc_name: { args: [FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
	});
	const { symbols: system } = dlopen("/usr/lib/libSystem.B.dylib", {
		mach_timebase_info: { args: [FFIType.ptr], returns: FFIType.i32 },
		mach_host_self: { args: [], returns: FFIType.u32 },
		host_statistics64: { args: [FFIType.u32, FFIType.i32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
		getpagesize: { args: [], returns: FFIType.i32 },
		sysctlbyname: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.u64], returns: FFIType.i32 },
	});
	const pids = new Int32Array(MAX_PIDS);
	const list = (type: number, id: number) => {
		const bytes = proc.proc_listpids(type, id, pids, pids.byteLength);
		return [...pids.subarray(0, Math.max(0, bytes) / Int32Array.BYTES_PER_ELEMENT)].filter((pid) => pid > 0);
	};
	const timebase = new Uint32Array(2);
	system.mach_timebase_info(timebase);
	const msPerTick = timebase[0]! / timebase[1]! / 1e6;
	// struct rusage_info_v4 as 64-bit words: a 16-byte uuid, then one counter per word.
	const usage = new BigUint64Array(64);
	const word = (index: number) => Number(usage[index]);
	const name = new Uint8Array(NAME_BYTES);
	const host = system.mach_host_self();
	const pageBytes = system.getpagesize();
	// struct vm_statistics64 as 32-bit words; its free count holds the speculative pages too.
	const memory = new Uint32Array(128);
	const count = new Uint32Array(1);
	// Large enough for struct xsw_usage, the longest of the three answers; a shorter one leaves the rest at zero.
	const answer = new BigUint64Array(4);
	const sysctl = (key: string) => {
		answer.fill(0n);
		const status = system.sysctlbyname(Buffer.from(`${key}\0`), answer, new BigUint64Array([BigInt(answer.byteLength)]), null, 0);
		if (status !== 0) throw new Error(`sysctl_failed:${key}`);
		return answer;
	};
	const reader: ProcessReader & Required<Pick<ProcessReader, "host">> = {
		children: (pid) => list(PROC_PPID_ONLY, pid),
		group: (pgid) => list(PROC_PGRP_ONLY, pgid),
		use(pid) {
			if (proc.proc_pid_rusage(pid, RUSAGE_INFO_V4, usage) !== 0) return null;
			return { start: usage[10]!, bytes: word(9), peakBytes: word(30), cpuMs: (word(2) + word(3) + word(12) + word(13)) * msPerTick };
		},
		name(pid) {
			return new TextDecoder().decode(name.subarray(0, Math.max(0, proc.proc_name(pid, name, name.length))));
		},
		availableBytes() {
			count[0] = memory.length;
			const status = system.host_statistics64(host, HOST_VM_INFO64, memory, count);
			if (status !== 0) throw new Error(`host_statistics64_failed:${status}`);
			return (memory[0]! + memory[2]! + memory[22]!) * pageBytes;
		},
		host: () => ({
			memBytes: Number(sysctl("hw.memsize")[0]), pressureLevel: Number(sysctl("kern.memorystatus_vm_pressure_level")[0]),
			availableBytes: reader.availableBytes(), swapUsedBytes: Number(sysctl("vm.swapusage")[2]),
		}),
	};
	const kernel = openMachineKernel();
	return kernel === null ? reader : { ...reader, machines: machineList(reader, kernel) };
}

/** One list of all processes answers the questions of one reading of the tree. */
export const WINDOWS_LIST_MS = 100;

export function windowsReader(kernel: WindowsKernel, self: number = process.pid, now: () => number = Date.now): ProcessReader {
	let listedAt = -Infinity;
	let children = new Map<number, number[]>();
	let names = new Map<number, string>();
	const list = () => {
		if (now() - listedAt < WINDOWS_LIST_MS) return;
		listedAt = now();
		children = new Map();
		names = new Map();
		for (const { pid, parent, name } of kernel.processes()) {
			names.set(pid, name.toLowerCase().replace(/\.exe$/, ""));
			children.set(parent, [...children.get(parent) ?? [], pid]);
		}
	};
	return {
		// A process keeps the pid of a parent that has ended, and a later process may get that pid: no child is older than its parent.
		children(pid) {
			const parent = kernel.process(pid);
			if (parent === null) return [];
			list();
			return (children.get(pid) ?? []).filter((child) => (kernel.process(child)?.start ?? 0n) >= parent.start);
		},
		group: () => (kernel.joined()?.members() ?? []).filter((pid) => pid !== self),
		use: (pid) => kernel.process(pid),
		name(pid) {
			list();
			return names.get(pid) ?? "";
		},
		availableBytes: () => availableMemory(kernel.memory()),
		host: () => windowsMemory(kernel),
		startedCpuMs() {
			const job = kernel.joined();
			return job === null ? null : job.cpuMs() - (kernel.process(self)?.cpuMs ?? 0);
		},
	};
}

let darwin: ProcessReader | undefined;
let windows: ProcessReader | undefined;

/** The kernel reader of this computer, or null on a system it cannot read. */
export function processReader(platform: string = process.platform): ProcessReader | null {
	if (isWindows(platform)) return windows ??= windowsReader(windowsKernel());
	return platform === "darwin" ? darwin ??= openDarwin() : null;
}

/** Calls `visit` once for each of `roots` and their descendants; `visit` returns whether to go on below that process. */
export function walk(reader: ProcessReader, roots: Iterable<number>, visit: (pid: number) => boolean): void {
	const met = new Set<number>();
	const queue = [...roots];
	for (let pid = queue.pop(); pid !== undefined; pid = queue.pop()) {
		if (met.has(pid)) continue;
		met.add(pid);
		if (visit(pid)) queue.push(...reader.children(pid));
	}
}

/** The memory that the descendants of `pid` use now: the command of a heavy slot without the slot tool that holds it. */
export function childBytes(reader: ProcessReader, pid: number): number {
	let bytes = 0;
	walk(reader, reader.children(pid), (child) => {
		const use = reader.use(child);
		bytes += use?.bytes ?? 0;
		return use !== null;
	});
	return bytes;
}

/** What one run reached. */
export interface RunUse {
	/** The most bytes in use at one time. */
	readonly mem: number;
	/** The most cores busy over CPU_WINDOW_MS, to one decimal. */
	readonly cpu: number;
	/** The run handed its work to a virtual machine, whose memory and CPU are not in its process tree. */
	readonly outside: boolean;
	/** Bug 910: whose machine ran meanwhile (Machine.by); null without one, and with several, because nothing tells which did the work. */
	readonly by: string | null;
}

export const USE_SAMPLE_MS = 200;
export const CPU_WINDOW_MS = 1_000;
/** Clients of a container machine or of WSL: the work runs in the machine, not under the client. */
const OUTSIDE_CLIENTS: ReadonlySet<string> = new Set(["docker", "com.docker.cli", "podman", "container", "wsl"]);

/**
 * Reads the tree of one command until it ends: `root` leads its own process group. A descendant seen once stays counted
 * when its parent ends first or it moves to another group.
 */
export class UseMeter {
	private readonly seen = new Map<number, bigint>();
	private used = 0;
	private peak = 0;
	private cores = 0;
	private outside = false;
	private readonly owners = new Set<string>();
	private window: { readonly at: number; readonly cpuMs: number };

	constructor(private readonly reader: ProcessReader, private readonly root: number, startedAt: number) {
		this.window = { at: startedAt, cpuMs: reader.startedCpuMs?.() ?? 0 };
	}

	/** The bytes in use at the last reading. */
	get inUse(): number {
		return this.used;
	}

	/** Reads the tree once and returns the most bytes so far. */
	sample(now: number): number {
		let bytes = 0;
		let cpuMs = 0;
		walk(this.reader, [this.root, ...this.reader.group(this.root), ...this.seen.keys()], (pid) => {
			const use = this.reader.use(pid);
			const start = this.seen.get(pid);
			if (use === null || (start !== undefined && start !== use.start)) {
				this.seen.delete(pid);
				return false;
			}
			if (start === undefined) {
				this.seen.set(pid, use.start);
				this.outside ||= OUTSIDE_CLIENTS.has(this.reader.name(pid));
			}
			bytes += use.bytes;
			cpuMs += use.cpuMs;
			this.peak = Math.max(this.peak, use.peakBytes);
			return true;
		});
		this.used = bytes;
		this.peak = Math.max(this.peak, bytes);
		this.closeWindow(now, this.reader.startedCpuMs?.() ?? cpuMs, now - this.window.at);
		return this.peak;
	}

	/**
	 * The result, with what the system reports of the ended command: its largest process and its whole CPU time, children it
	 * waited for included. A run too short for a sample is known from these two alone.
	 */
	end(now: number, last: { readonly maxRss: number; readonly cpuMs: number }): RunUse {
		this.closeWindow(now, this.reader.startedCpuMs?.() ?? last.cpuMs, Math.max(CPU_WINDOW_MS, now - this.window.at));
		const by = this.owners.size === 1 ? [...this.owners][0] ?? null : null;
		return { mem: Math.round(Math.max(this.peak, last.maxRss)), cpu: Math.round(this.cores * 10) / 10, outside: this.outside, by };
	}

	private closeWindow(now: number, cpuMs: number, ms: number): void {
		if (ms < CPU_WINDOW_MS) return;
		if (this.outside) for (const machine of this.reader.machines?.() ?? []) this.owners.add(machine.by);
		this.cores = Math.max(this.cores, (cpuMs - this.window.cpuMs) / ms);
		this.window = { at: now, cpuMs };
	}
}
