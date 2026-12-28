import { READ_PARENTS, WINDOWS_PROBE_LIMIT_MS } from "./resource-sample.ts";
import { powershellCommand } from "./windows-process.ts";

/**
 * Improvement 700: which programs have a file open on Windows, the part lsof plays on a Mac. The file system itself
 * is asked, which takes no administrator. WMI and the Restart Manager are no choice: both refuse an SSH session (RmGetList: access denied).
 */

export interface OpenFiles {
	/** A program Windows gives no name for has an empty one. */
	readonly holders: readonly { readonly pid: number; readonly name: string }[];
	/** The parent of every running process. */
	readonly parents: ReadonlyMap<number, number>;
}

/**
 * "<pid> <name in UTF-8 as base64>" per program. 47 is FileProcessIdsUsingFileInformation: a count, then one pointer-sized pid each. The
 * file is opened for its attributes only: no program's lock refuses that, it disturbs none, and Windows does not list it.
 */
const HOLDERS_SOURCE = `using System; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Text; using Microsoft.Win32.SafeHandles;
public static class ZgwOpenFiles {
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern SafeFileHandle CreateFileW(string path, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
	[DllImport("ntdll.dll")] static extern int NtQueryInformationFile(SafeFileHandle file, [Out] long[] status, IntPtr buffer, uint length, int kind);
	const int Size = 65536;
	static void Add(string path, List<int> pids) {
		using (SafeFileHandle file = CreateFileW(path, 0x80, 7, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
			if (file.IsInvalid) { int error = Marshal.GetLastWin32Error(); if (error == 2 || error == 3) return; throw new InvalidOperationException("CreateFileW " + error); }
			IntPtr buffer = Marshal.AllocHGlobal(Size);
			try {
				int status = NtQueryInformationFile(file, new long[2], buffer, Size, 47);
				if (status != 0) throw new InvalidOperationException("NtQueryInformationFile " + status.ToString("X8"));
				int count = Marshal.ReadInt32(buffer);
				for (int i = 1; i <= count; i++) { int pid = (int)Marshal.ReadIntPtr(buffer, i * IntPtr.Size); if (!pids.Contains(pid)) pids.Add(pid); }
			} finally { Marshal.FreeHGlobal(buffer); }
		}
	}
	public static List<string> Read(string[] files) {
		List<int> pids = new List<int>(); foreach (string file in files) Add(file, pids);
		Dictionary<int, string> names = new Dictionary<int, string>(); foreach (Process process in Process.GetProcesses()) names[process.Id] = process.ProcessName;
		List<string> lines = new List<string>();
		foreach (int pid in pids) lines.Add(pid + " " + (names.ContainsKey(pid) ? Convert.ToBase64String(Encoding.UTF8.GetBytes(names[pid])) : ""));
		return lines;
	}
}`;

/**
 * Prints `h <pid> <base64 name>` per program that has one of $env:ZGW_OPEN_FILES open, then `p <pid> <parent pid>` per process; or the step
 * that failed (ASCII, unlike Windows' own messages) and exit 1.
 */
const PROBE = `$ErrorActionPreference = 'Stop'; $step = 'compile'
try {
Add-Type -TypeDefinition ('${HOLDERS_SOURCE.replaceAll('"', "' + [char]34 + '")}')
$step = 'ask'
foreach ($line in [ZgwOpenFiles]::Read($env:ZGW_OPEN_FILES.Split([char]124))) { 'h ' + $line }
$step = 'parents'
${READ_PARENTS}
if ($parents.Count -eq 0) { throw $step }
foreach ($id in $parents.Keys) { 'p {0} {1}' -f $id, $parents[$id] }
exit 0
} catch { [Console]::Error.Write(($step + ' ' + $_.FullyQualifiedErrorId + ' ' + $_.Exception.GetBaseException().Message) -replace '[^ -~]', '?'); exit 1 }`;

type Run = (command: readonly string[], env: Readonly<Record<string, string>>) => { readonly code: number | null; readonly out: string; readonly err: string };

const runProbe: Run = (command, env) => {
	const result = Bun.spawnSync([...command], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env }, timeout: WINDOWS_PROBE_LIMIT_MS, windowsHide: true });
	return { code: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString().trim() };
};

/** The programs that have one of `files` open. Throws with the reason when Windows did not tell, also without any parents: nobody could say whose a program is. */
export function openFiles(files: readonly string[], run: Run = runProbe): OpenFiles {
	// No Windows path can hold a "|".
	const result = run(powershellCommand(PROBE), { ZGW_OPEN_FILES: files.join("|") });
	if (result.code !== 0) throw new Error(`open_files_failed:${result.code}:${result.err}`);
	const parents = new Map([...result.out.matchAll(/^p (\d+) (\d+)\r?$/gm)].map((row) => [Number(row[1]), Number(row[2])]));
	if (parents.size === 0) throw new Error("open_files_failed:no_parents");
	return { parents, holders: [...result.out.matchAll(/^h (\d+) (\S*)\r?$/gm)].map((row) => ({ pid: Number(row[1]), name: Buffer.from(row[2]!, "base64").toString() })) };
}

/** Whether `pid` is one of `roots` or was started below one. Windows keeps the number of a parent that has ended, so the chain can stop or run in a circle. */
export function descendsFrom(pid: number, roots: ReadonlySet<number>, parents: ReadonlyMap<number, number>): boolean {
	const seen = new Set<number>();
	for (let at: number | undefined = pid; at !== undefined && !seen.has(at); at = parents.get(at)) {
		if (roots.has(at)) return true;
		seen.add(at);
	}
	return false;
}
