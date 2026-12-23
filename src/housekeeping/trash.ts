import { existsSync, rmSync } from "node:fs";
import { isAbsolute, sep } from "node:path";
import { isWindows } from "../runtime/platform.ts";
import { powershellCommand } from "../runtime/windows-process.ts";

/**
 * Housekeeping removes files and folders by moving them to the macOS Trash or the Windows Recycle Bin (installation rule "삭제는 휴지통").
 * Order: test-only `ZGW_TRASH_BIN` (never set in production) -> `/usr/bin/trash` -> Finder through osascript. The path is
 * always one argv entry, never part of a shell or AppleScript string. With neither command (the checkout container) only a
 * `db-backup` is deleted for good, reported as method "deleted", why "no_macos_trash"; anything else fails and stays.
 * Windows (improvement 700): `ZGW_TRASH_BIN` -> the Recycle Bin through PowerShell; a failure always leaves the file.
 */

export const TRASH_BIN = "/usr/bin/trash";
export const OSASCRIPT_BIN = "/usr/bin/osascript";
const FINDER_DELETE = ["on run argv", "tell application \"Finder\" to delete (POSIX file (item 1 of argv))", "end run"];

export interface TrashResult { readonly ok: boolean; readonly method: "trash" | "deleted"; readonly error?: string; readonly why?: string }
export type Trash = (path: string, collector: string) => Promise<TrashResult>;

export interface TrashTools {
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly exists: (bin: string) => boolean;
	/** `env` comes on top of the process's own environment. */
	readonly run: (argv: readonly string[], env?: Readonly<Record<string, string>>) => Promise<{ code: number; stderr: string }>;
}

export function systemTrashTools(): TrashTools {
	return {
		env: process.env,
		exists: existsSync,
		run: async (argv, env) => {
			const child = Bun.spawn([...argv], { stdin: "ignore", stdout: "ignore", stderr: "pipe", windowsHide: true, ...(env === undefined ? {} : { env: { ...process.env, ...env } }) });
			const stderr = await new Response(child.stderr).text();
			return { code: await child.exited, stderr: stderr.trim() };
		},
	};
}

/** One SHFileOperationW delete; true when the item was taken. The path ends with two zeros, as that function wants its list. */
const RECYCLE_SOURCE = `using System; using System.Runtime.InteropServices;
public static class ZgwRecycle {
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Operation { public IntPtr window; public uint function; [MarshalAs(UnmanagedType.LPWStr)] public string from;
		[MarshalAs(UnmanagedType.LPWStr)] public string to; public ushort flags; public bool aborted; public IntPtr names; [MarshalAs(UnmanagedType.LPWStr)] public string title; }
	[DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperationW(ref Operation operation);
	public static bool Take(string path) {
		Operation operation = new Operation(); operation.function = 3; operation.from = path + (char)0 + (char)0; operation.flags = 0x4454;
		return SHFileOperationW(ref operation) == 0 && !operation.aborted;
	}
}`;

/**
 * Moves $env:ZGW_TRASH_PATH to the Recycle Bin, or prints the step that failed (ASCII, unlike Windows' own messages) and exits 1.
 * The checks come first because the shell would otherwise act on its own: it shows a dialog for a file in use, and it deletes
 * for good, without asking, what the Recycle Bin cannot take (another kind of drive, a bin turned off, an item over its size).
 * The flags are silent, no confirmation, no error window, allow undo, and 0x4000: ask before anything is deleted for good. The
 * shorter VisualBasic.FileIO call is no choice: without a desktop (a remote session) it deletes for good and reports success.
 */
const RECYCLE = `$ErrorActionPreference = 'Stop'; $step = 'not_found'; $path = $env:ZGW_TRASH_PATH
try {
	$item = Get-Item -LiteralPath $path -Force; $size = 0; $step = 'in_use'
	if ($item.PSIsContainer) { $files = @(Get-ChildItem -LiteralPath $path -Recurse -Force | Where-Object { -not $_.PSIsContainer }) } else { $files = @($item) }
	foreach ($file in $files) { $size += $file.Length; [IO.File]::Open($file.FullName, 'Open', 'Read', 'None').Close() }
	$step = 'no_recycle_bin'
	if ((New-Object IO.DriveInfo ($path.Substring(0, 1))).DriveType -ne 'Fixed') { throw $step }
	foreach ($bin in @(Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\BitBucket\\Volume\\*' -ErrorAction SilentlyContinue)) {
		if ($bin.NukeOnDelete -eq 1 -or ($null -ne $bin.MaxCapacity -and $size -gt [long]$bin.MaxCapacity * 1MB)) { throw $step } }
	$step = 'recycle_failed'; Add-Type -TypeDefinition ('${RECYCLE_SOURCE.replaceAll('"', "' + [char]34 + '")}')
	if (-not [ZgwRecycle]::Take($item.FullName.TrimEnd([char]92)) -or (Test-Path -LiteralPath $path)) { throw $step }
	exit 0
} catch { [Console]::Error.Write($step); exit 1 }`;

/** A full path on a drive letter, below its root, without a `..` part. Windows drops spaces and dots at the end of a part, so `.. ` is one too. */
function windowsPathAccepted(path: string): boolean {
	return /^[A-Za-z]:[\\/]+[^\\/]/.test(path) && !path.split(/[\\/]/).some((part) => /^\.\.[ .]*$/.test(part));
}

function testCommand(path: string, tools: TrashTools): string[] | null {
	const fake = tools.env.ZGW_TRASH_BIN;
	return fake !== undefined && fake !== "" ? [fake, path] : null;
}

function command(path: string, tools: TrashTools): string[] | null {
	const fake = testCommand(path, tools);
	if (fake !== null) return fake;
	if (tools.exists(TRASH_BIN)) return [TRASH_BIN, path];
	if (tools.exists(OSASCRIPT_BIN)) return [OSASCRIPT_BIN, ...FINDER_DELETE.flatMap((line) => ["-e", line]), path];
	return null;
}

function recycle(path: string, tools: TrashTools): Promise<TrashResult> | TrashResult {
	if (!windowsPathAccepted(path)) return { ok: false, method: "trash", error: "path_rejected" };
	const fake = testCommand(path, tools);
	return fake === null ? moved(tools, powershellCommand(RECYCLE), { ZGW_TRASH_PATH: path }) : moved(tools, fake);
}

export async function moveToTrash(path: string, collector = "", tools: TrashTools = systemTrashTools(), platform: string = process.platform): Promise<TrashResult> {
	// Before the db-backup fallback below, which deletes for good.
	if (isWindows(platform)) return recycle(path, tools);
	if (!isAbsolute(path) || path.split(sep).includes("..")) return { ok: false, method: "trash", error: "path_rejected" };
	const argv = command(path, tools);
	if (argv === null) {
		if (collector !== "db-backup") return { ok: false, method: "trash", error: "no_macos_trash" };
		rmSync(path, { recursive: true });
		return { ok: true, method: "deleted", why: "no_macos_trash" };
	}
	return moved(tools, argv);
}

async function moved(tools: TrashTools, argv: readonly string[], env?: Readonly<Record<string, string>>): Promise<TrashResult> {
	try {
		const run = await tools.run(argv, env);
		if (run.code !== 0) return { ok: false, method: "trash", error: `trash_exit_${run.code}${run.stderr === "" ? "" : `: ${run.stderr}`}` };
	} catch (error) {
		return { ok: false, method: "trash", error: error instanceof Error ? error.message : String(error) };
	}
	return { ok: true, method: "trash" };
}
