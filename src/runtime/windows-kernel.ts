import { dlopen, FFIType } from "bun:ffi";

/**
 * What the Windows kernel answers about processes and memory, asked directly. One answer takes microseconds (the list of all
 * processes 2 ms), so a command can be read several times a second; a PowerShell takes over 100 ms and 80 MB each time. None of
 * it needs an administrator, and unlike WMI it also answers in an SSH session.
 */

export interface WindowsProcess {
	/** When the process started, as Windows counts (startedAt); with the pid it names one process, since Windows gives a pid out again soon. */
	readonly start: bigint;
	/** Private memory, paged out memory included: the "Commit size" of the Task Manager. */
	readonly bytes: number;
	/** The most `bytes` in the whole life of the process, kept by the kernel. */
	readonly peakBytes: number;
	/** The CPU time of the process alone, without its children. */
	readonly cpuMs: number;
}

export interface WindowsMemory {
	readonly totalBytes: number;
	/** Physical memory that can be given out at once. */
	readonly freeBytes: number;
	/** What programs may still reserve. Windows promises no more memory than it has with the page file, so at 0 every program fails. */
	readonly commitBytes: number;
}

/** Processes that Windows keeps together, with everything they start from then on: a job object. */
export interface WindowsJob {
	/** The pids in the job. */
	members(): readonly number[];
	/** The CPU time of all members, ended ones included. */
	cpuMs(): number;
	/** Ends one member. A pid that now belongs to a process outside the job is left alone. */
	end(pid: number): void;
	/** From here on the members live on when this process ends; before it, they end with it. */
	release(): void;
}

export interface OpenJob extends WindowsJob {
	/** Puts a process in; what it started before stays outside. False when the process has ended or cannot be put in. */
	add(pid: number): boolean;
	/** Gives the job back to Windows, which ends the members unless they were released. */
	close(): void;
}

export interface WindowsKernel {
	/** Every process with the pid of the process that started it, and the name of its program file. */
	processes(): readonly { readonly pid: number; readonly parent: number; readonly name: string }[];
	/** Null when the process is gone or belongs to another user. */
	process(pid: number): WindowsProcess | null;
	memory(): WindowsMemory;
	pageFileBytes(): number;
	/** What all drives have written since Windows began to count; null when no drive tells. Only the difference of two answers says something. */
	diskWrittenBytes(): number | null;
	/** The commands this process starts and everything they start: a job that this process joins, so no child is ever outside. */
	job(): WindowsJob;
	/** An empty job. */
	newJob(): OpenJob;
	/** The job when this process has joined it. */
	joined(): WindowsJob | null;
}

/** The start of a process in ms since 1970. */
export function startedAt(start: bigint): number {
	return Number(start) / STEPS_PER_MS - EPOCH_MS;
}

/** The memory a new command can take: what is free, and no more than Windows still promises. */
export function availableMemory({ freeBytes, commitBytes }: WindowsMemory): number {
	return Math.min(freeBytes, commitBytes);
}

const SNAPSHOT_PROCESSES = 2;
const PROCESS_TERMINATE = 0x0001;
const PROCESS_SET_QUOTA = 0x0100;
const PROCESS_QUERY_LIMITED = 0x1000;
/** The exit code of a command that was ended: 128 + SIGTERM, as after a stop on a Mac. */
const ENDED_CODE = 143;
/** Between 1601, where Windows starts to count in steps of 100 ns, and 1970. */
const EPOCH_MS = 11_644_473_600_000;
const STEPS_PER_MS = 10_000;
// PROCESSENTRY32W, PROCESS_MEMORY_COUNTERS_EX and the job structures of 64-bit Windows.
const ENTRY_BYTES = 568;
const ENTRY_PID = 8;
const ENTRY_PARENT = 32;
const ENTRY_NAME = 44;
const COUNTERS_BYTES = 80;
const PAGE_FILE_INFORMATION = 18;
const JOB_ACCOUNTING = 1;
const JOB_PIDS = 3;
const JOB_LIMITS = 9;
const JOB_LIMITS_BYTES = 144;
const KILL_ON_JOB_CLOSE = 0x2000;
const MAX_MEMBERS = 4_096;
const PAGE_BYTES = 4_096;
const SHARE_READ_WRITE = 3;
const OPEN_EXISTING = 3;
/** IOCTL_DISK_PERFORMANCE needs no access to the drive, so no administrator. Its first two words are the bytes read and written. */
const DISK_PERFORMANCE = 0x70020;
const DISK_PERFORMANCE_BYTES = 88;
/** Drive numbers may have gaps, so all that a PC may have are tried. */
const MAX_DRIVES = 32;

function openKernel(): WindowsKernel {
	const { symbols: k } = dlopen("kernel32.dll", {
		CreateToolhelp32Snapshot: { args: [FFIType.u32, FFIType.u32], returns: FFIType.i64 },
		Process32FirstW: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
		Process32NextW: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
		CloseHandle: { args: [FFIType.i64], returns: FFIType.i32 },
		OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.i64 },
		TerminateProcess: { args: [FFIType.i64, FFIType.u32], returns: FFIType.i32 },
		GetProcessTimes: { args: [FFIType.i64, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
		K32GetProcessMemoryInfo: { args: [FFIType.i64, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
		GlobalMemoryStatusEx: { args: [FFIType.ptr], returns: FFIType.i32 },
		CreateFileW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.i64], returns: FFIType.i64 },
		DeviceIoControl: { args: [FFIType.i64, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
		CreateJobObjectW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i64 },
		SetInformationJobObject: { args: [FFIType.i64, FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
		QueryInformationJobObject: { args: [FFIType.i64, FFIType.i32, FFIType.ptr, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
		AssignProcessToJobObject: { args: [FFIType.i64, FFIType.i64], returns: FFIType.i32 },
		IsProcessInJob: { args: [FFIType.i64, FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
	});
	const { symbols: nt } = dlopen("ntdll.dll", {
		NtQuerySystemInformation: { args: [FFIType.i32, FFIType.ptr, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
	});
	const must = (answer: number | bigint, call: string) => {
		if (!answer) throw new Error(`windows_kernel_failed:${call}`);
	};
	/** Runs `use` with an open handle, which keeps the pid from being given to another process meanwhile; null when it cannot be opened. */
	const opened = <T>(pid: number, access: number, use: (handle: bigint) => T): T | null => {
		const handle = k.OpenProcess(access, 0, pid);
		if (handle === 0n) return null;
		try {
			return use(handle);
		} finally {
			k.CloseHandle(handle);
		}
	};
	const row = new Uint8Array(ENTRY_BYTES);
	const entry = new DataView(row.buffer);
	const name = new Uint16Array(row.buffer, ENTRY_NAME, 260);
	const times = Array.from({ length: 4 }, () => new BigUint64Array(1));
	const counters = new BigUint64Array(COUNTERS_BYTES / 8);
	const status = new BigUint64Array(8);
	const pageFiles = new Uint32Array(1_024);
	const drive = new BigInt64Array(DISK_PERFORMANCE_BYTES / 8);
	const answered = new Uint32Array(1);
	let job: WindowsJob | null = null;

	function newJob(): OpenJob {
		const handle = k.CreateJobObjectW(null, null);
		must(handle, "CreateJobObject");
		const limit = (flags: number) => {
			const limits = new Uint32Array(JOB_LIMITS_BYTES / 4);
			limits[4] = flags;
			must(k.SetInformationJobObject(handle, JOB_LIMITS, limits, JOB_LIMITS_BYTES), "SetInformationJobObject");
		};
		limit(KILL_ON_JOB_CLOSE);
		const pids = new BigUint64Array(1 + MAX_MEMBERS);
		const accounting = new BigInt64Array(6);
		const inside = new Int32Array(1);
		return {
			members() {
				must(k.QueryInformationJobObject(handle, JOB_PIDS, pids, pids.byteLength, null), "QueryInformationJobObject");
				return [...pids.subarray(1, 1 + new Uint32Array(pids.buffer)[1]!)].map(Number);
			},
			cpuMs() {
				must(k.QueryInformationJobObject(handle, JOB_ACCOUNTING, accounting, accounting.byteLength, null), "QueryInformationJobObject");
				return Number(accounting[0]! + accounting[1]!) / STEPS_PER_MS;
			},
			end(pid) {
				opened(pid, PROCESS_TERMINATE | PROCESS_QUERY_LIMITED, (member) => {
					if (k.IsProcessInJob(member, handle, inside) && inside[0]) k.TerminateProcess(member, ENDED_CODE);
				});
			},
			release: () => limit(0),
			add: (pid) => opened(pid, PROCESS_SET_QUOTA | PROCESS_TERMINATE, (added) => k.AssignProcessToJobObject(handle, added) !== 0) ?? false,
			close: () => { k.CloseHandle(handle); },
		};
	}

	function join(): WindowsJob {
		const own = newJob();
		must(Number(own.add(process.pid)), "AssignProcessToJobObject");
		return own;
	}

	return {
		processes() {
			const snapshot = k.CreateToolhelp32Snapshot(SNAPSHOT_PROCESSES, 0);
			if (snapshot === -1n) throw new Error("windows_kernel_failed:CreateToolhelp32Snapshot");
			try {
				const found = [];
				entry.setUint32(0, ENTRY_BYTES, true);
				for (let more = k.Process32FirstW(snapshot, row); more; more = k.Process32NextW(snapshot, row)) {
					found.push({ pid: entry.getUint32(ENTRY_PID, true), parent: entry.getUint32(ENTRY_PARENT, true), name: String.fromCharCode(...name.subarray(0, name.indexOf(0))) });
				}
				return found;
			} finally {
				k.CloseHandle(snapshot);
			}
		},
		process: (pid) => opened(pid, PROCESS_QUERY_LIMITED, (handle) => {
			const [created, exited, kernel, user] = times as [BigUint64Array, BigUint64Array, BigUint64Array, BigUint64Array];
			new Uint32Array(counters.buffer)[0] = COUNTERS_BYTES;
			// An ended process stays readable while somebody holds a handle of it.
			if (!k.GetProcessTimes(handle, created, exited, kernel, user) || exited[0] !== 0n || !k.K32GetProcessMemoryInfo(handle, counters, COUNTERS_BYTES)) return null;
			return {
				start: created[0]!, bytes: Number(counters[9]), peakBytes: Number(counters[8]), cpuMs: Number(kernel[0]! + user[0]!) / STEPS_PER_MS,
			};
		}),
		memory() {
			new Uint32Array(status.buffer)[0] = status.byteLength;
			must(k.GlobalMemoryStatusEx(status), "GlobalMemoryStatusEx");
			return { totalBytes: Number(status[1]), freeBytes: Number(status[2]), commitBytes: Number(status[4]) };
		},
		pageFileBytes() {
			const answer = nt.NtQuerySystemInformation(PAGE_FILE_INFORMATION, pageFiles, pageFiles.byteLength, null);
			if (answer !== 0) throw new Error(`windows_kernel_failed:NtQuerySystemInformation:${answer}`);
			// One record per page file; the first word is the distance to the next one in bytes, 0 in the last.
			let pages = 0;
			for (let at = 0; ; at += pageFiles[at]! / 4) {
				pages += pageFiles[at + 2]!;
				if (pageFiles[at] === 0) return pages * PAGE_BYTES;
			}
		},
		diskWrittenBytes() {
			let written: number | null = null;
			for (let number = 0; number < MAX_DRIVES; number += 1) {
				const handle = k.CreateFileW(Buffer.from(`\\\\.\\PhysicalDrive${number}\0`, "utf16le"), 0, SHARE_READ_WRITE, null, OPEN_EXISTING, 0, 0n);
				if (handle === -1n) continue;
				try {
					if (k.DeviceIoControl(handle, DISK_PERFORMANCE, null, 0, drive, drive.byteLength, answered, null)) written = (written ?? 0) + Number(drive[1]);
				} finally {
					k.CloseHandle(handle);
				}
			}
			return written;
		},
		job: () => job ??= join(),
		newJob,
		joined: () => job,
	};
}

let kernel: WindowsKernel | undefined;

export function windowsKernel(): WindowsKernel {
	return kernel ??= openKernel();
}
