import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { win32 } from "node:path";
import type { CommandOutput } from "../cli/launchd.ts";
import { say, type Text } from "../server-text.ts";
import { childEnv, powershellCommand } from "../runtime/windows-process.ts";

/**
 * Improvement 700: what zigmini adds to a Windows account outside its own data, and how all of it goes away again:
 *  - <home>\bin with the `zigmini` command. The package's own command is a /bin/sh script, which the zigmini.exe that Bun makes
 *    for it cannot run without Git's folder on PATH.
 *  - that folder at the front of the user's PATH, because Bun's zigmini.exe is on it too.
 *  - a Run entry, which Windows starts when the user signs in: the counterpart of the plists in LaunchAgents.
 *  - "Zigmini" in the Start menu, which opens the web page.
 */

export interface AccountIo {
	readonly run: (command: readonly string[], cwd: string, env: Readonly<Record<string, string>>) => CommandOutput;
	readonly readText: (path: string) => string | null;
	readonly writeText: (path: string, text: string) => void;
	readonly exists: (path: string) => boolean;
	readonly mkdir: (path: string) => void;
	/** Removes a file or a whole folder; one that is not there is no error. */
	readonly remove: (path: string) => void;
}

/** Where this install lives; every path is absolute. */
export interface Install {
	readonly home: string;
	readonly bunPath: string;
	readonly packageRoot: string;
}

export class AccountError extends Error {}

const LETTERS: Text = {
	en: "zigmini cannot make its command, because this path has letters that a Windows command file cannot hold: {path}. Install Bun and zigmini in their default folders.",
	ko: "윈도우 명령 파일에 쓸 수 없는 글자가 경로에 있어 zigmini 명령을 만들지 못했습니다: {path}. Bun과 zigmini를 기본 폴더에 설치하세요.",
};
const STARTER_FAILED: Text = { en: "the program that starts zigmini at sign-in could not be made: {detail}", ko: "로그인할 때 zigmini를 켜는 프로그램을 만들지 못했습니다: {detail}" };
const SETTING_FAILED: Text = { en: "Windows did not take the setting: {detail}", ko: "윈도우가 설정을 받지 않았습니다: {detail}" };

export function commandFolder(home: string): string {
	return win32.join(home, "bin");
}

/**
 * The `zigmini` command for cmd and PowerShell (.cmd) and for Git Bash, where agents run their commands (no extension).
 * Both name their targets from their own folder: cmd reads a file in the PC's old code page, so a user name in Korean letters
 * would break there, and below the user folder it does not appear. `(goto)` ends the batch file before the command runs, so
 * `zigmini stop --uninstall` can remove the file it was started from without cmd looking for its next line.
 */
export function commandFiles(install: Install): readonly { readonly name: string; readonly text: string }[] {
	const targets = [install.bunPath, win32.join(install.packageRoot, "src", "cli", "main.ts")].map((path) => win32.relative(commandFolder(install.home), path));
	const unreadable = targets.find((path) => /[^\x20-\x7e]/.test(path));
	if (unreadable !== undefined) throw new AccountError(say(LETTERS, { path: unreadable }));
	const batch = targets.map((path) => `"${win32.isAbsolute(path) ? "" : "%~dp0"}${path.replaceAll("%", "%%")}"`);
	const shell = targets.map((path) => `"${win32.isAbsolute(path) ? "" : "$here/"}${path.replaceAll("\\", "/").replace(/[$`"]/g, "\\$&")}"`);
	return [
		{ name: "zigmini.cmd", text: `@(goto) 2>nul & ${batch.join(" ")} %*\r\n` },
		{ name: "zigmini", text: `#!/bin/sh\nhere=$(cd "$(dirname "$0")" && pwd)\nexec ${shell.join(" ")} "$@"\n` },
	];
}

const PATH_SCRIPT = [
	"$ErrorActionPreference='Stop'",
	"$key=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment',$true)",
	// Unexpanded, and written back with its own type: %USERPROFILE% in someone's PATH stays as it is.
	"$old=[string]$key.GetValue('Path','',[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
	"$kind=[Microsoft.Win32.RegistryValueKind]::ExpandString",
	"$list=@()",
	"if ($old -ne '') { $kind=$key.GetValueKind('Path'); $list=@($old -split ';' | Where-Object { $_.TrimEnd('\\') -ne $env:ZGW_ACCOUNT_FOLDER }) }",
	"if ($env:ZGW_ACCOUNT_ADD -eq '1') { $list=@($env:ZGW_ACCOUNT_FOLDER)+$list }",
	"$new=$list -join ';'",
	// Clearing a variable that does not exist changes nothing and tells open windows that the environment changed.
	"if ($new -cne $old) { $key.SetValue('Path',$new,$kind); [Environment]::SetEnvironmentVariable('ZIGMINI_PATH_CHANGED',$null,'User') }",
].join("; ");

const RUN_KEY = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_SCRIPT = [
	"$ErrorActionPreference='Stop'",
	`if (-not (Test-Path '${RUN_KEY}')) { New-Item -Path '${RUN_KEY}' -Force | Out-Null }`,
	"$quote=[string][char]34",
	`New-ItemProperty -Path '${RUN_KEY}' -Name $env:ZGW_ACCOUNT_NAME -Value ($quote+$env:ZGW_ACCOUNT_STARTER+$quote) -PropertyType String -Force | Out-Null`,
].join("; ");
const RUN_REMOVE_SCRIPT = [
	"$ErrorActionPreference='Stop'",
	`if ((Get-Item '${RUN_KEY}').Property -contains $env:ZGW_ACCOUNT_NAME) { Remove-ItemProperty -Path '${RUN_KEY}' -Name $env:ZGW_ACCOUNT_NAME }`,
].join("; ");

function setting(io: AccountIo, home: string, script: string, env: Readonly<Record<string, string>>): void {
	const done = io.run(powershellCommand(script), home, env);
	if (done.code !== 0) throw new AccountError(say(SETTING_FAILED, { detail: (done.stderr || done.stdout).trim().split("\n")[0] ?? String(done.code) }));
}

/** Makes the `zigmini` command and puts its folder first on the user's PATH. Again on an update or a moved Bun: the files are written anew. */
export function installCommand(io: AccountIo, install: Install): string {
	const folder = commandFolder(install.home);
	const files = commandFiles(install);
	io.mkdir(folder);
	for (const file of files) io.writeText(win32.join(folder, file.name), file.text);
	setting(io, install.home, PATH_SCRIPT, { ZGW_ACCOUNT_FOLDER: folder, ZGW_ACCOUNT_ADD: "1" });
	return folder;
}

/** What src/supervisor/login.ts starts. `version` names the shape of this file and the starter that reads it. */
export interface LoginSettings {
	readonly version: 1;
	readonly args: readonly string[];
	readonly cwd: string;
	readonly env: Readonly<Record<string, string>>;
	readonly log: string;
}
export const LOGIN_NAME = "zigmini-login";
const LOGIN_VERSION = 1;

function savedLogin(text: string | null): Partial<LoginSettings> | null {
	if (text === null) return null;
	try {
		return JSON.parse(text) as Partial<LoginSettings> | null;
	} catch {
		return null;
	}
}

/**
 * Starts `zigmini start` at every sign-in. A Run entry that names bun.exe would leave a black window open, so it names a small
 * program without a window that Bun builds on this PC once. The program only reads its settings and starts that command: it
 * holds no zigmini code, so an update does not have to replace a program that may be running.
 */
export function installLoginStart(io: AccountIo, install: Install, name: string, settings: Omit<LoginSettings, "version">): void {
	const folder = commandFolder(install.home);
	const starter = win32.join(folder, `${LOGIN_NAME}.exe`);
	const file = win32.join(folder, `${LOGIN_NAME}.json`);
	const current = io.exists(starter) && savedLogin(io.readText(file))?.version === LOGIN_VERSION;
	io.mkdir(folder);
	if (!current) {
		const built = io.run([install.bunPath, "build", "--compile", "--windows-hide-console", win32.join(install.packageRoot, "src", "supervisor", "login.ts"), "--outfile", starter], folder, {});
		if (built.code !== 0) throw new AccountError(say(STARTER_FAILED, { detail: (built.stderr || built.stdout).trim().split("\n").at(-1) ?? String(built.code) }));
	}
	io.writeText(file, `${JSON.stringify({ version: LOGIN_VERSION, ...settings }, null, 2)}\n`);
	setting(io, install.home, RUN_SCRIPT, { ZGW_ACCOUNT_NAME: name, ZGW_ACCOUNT_STARTER: starter });
}

/** Changes nothing. Windows compares the values itself, because its output would garble a folder name in Korean letters. */
const INSPECT_SCRIPT = [
	"$ErrorActionPreference='Stop'",
	"$user=[Microsoft.Win32.Registry]::CurrentUser",
	"$list=@(([string]$user.OpenSubKey('Environment').GetValue('Path','')).ToLowerInvariant() -split ';' | ForEach-Object { $_.TrimEnd('\\') })",
	"$own=[array]::IndexOf($list,$env:ZGW_ACCOUNT_FOLDER.ToLowerInvariant())",
	"$bun=[array]::IndexOf($list,$env:ZGW_ACCOUNT_BUN.ToLowerInvariant())",
	"$run=$user.OpenSubKey('Software\\Microsoft\\Windows\\CurrentVersion\\Run')",
	"$value=''",
	"if ($run -ne $null) { $value=[string]$run.GetValue($env:ZGW_ACCOUNT_NAME,'') }",
	"$quote=[string][char]34",
	"'PATH '+$(if ($own -lt 0) { 'missing' } elseif ($bun -ge 0 -and $bun -lt $own) { 'late' } else { 'ok' })",
	"'RUN '+$(if ($value -eq '') { 'missing' } elseif ($value -eq ($quote+$env:ZGW_ACCOUNT_STARTER+$quote)) { 'ok' } else { 'old' })",
].join("; ");

/** old: made for another Bun, package or version. late: Bun's own zigmini.exe comes first on PATH. null: Windows did not say. */
export interface AccountState {
	readonly command: "ok" | "missing" | "old";
	readonly path: "ok" | "missing" | "late" | null;
	readonly login: "ok" | "missing" | "old" | null;
}

/** For `zigmini doctor`: whether the account still has what installCommand and installLoginStart (with `loginArgs`) made. */
export function inspectAccount(io: AccountIo, install: Install, name: string, loginArgs: readonly string[]): AccountState {
	const folder = commandFolder(install.home);
	const starter = win32.join(folder, `${LOGIN_NAME}.exe`);
	const files = commandFiles(install).map((file) => ({ wanted: file.text, found: io.readText(win32.join(folder, file.name)) }));
	const said = io.run(powershellCommand(INSPECT_SCRIPT), install.home,
		{ ZGW_ACCOUNT_FOLDER: folder, ZGW_ACCOUNT_BUN: win32.dirname(install.bunPath), ZGW_ACCOUNT_NAME: name, ZGW_ACCOUNT_STARTER: starter }).stdout;
	const run = (/^RUN (ok|missing|old)\r?$/m.exec(said)?.[1] ?? null) as AccountState["login"];
	const settings = savedLogin(io.readText(win32.join(folder, `${LOGIN_NAME}.json`)));
	const starts = io.exists(starter) && settings?.version === LOGIN_VERSION && JSON.stringify(settings.args) === JSON.stringify(loginArgs);
	return {
		command: files.some((file) => file.found === null) ? "missing" : files.every((file) => file.found === file.wanted) ? "ok" : "old",
		path: (/^PATH (ok|missing|late)\r?$/m.exec(said)?.[1] ?? null) as AccountState["path"],
		login: run === "ok" && !starts ? "old" : run,
	};
}

function menuEntry(appData: string): string {
	return win32.join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Zigmini.url");
}

/** "Zigmini" in the Start menu opens the web page: an Internet shortcut, so a click starts the browser and nothing of ours. */
export function installMenuEntry(io: AccountIo, appData: string, webPort: number): void {
	const file = menuEntry(appData);
	io.mkdir(win32.dirname(file));
	io.writeText(file, `[InternetShortcut]\r\nURL=http://127.0.0.1:${webPort}/\r\n`);
}

/** Takes the Run entry, the PATH entry, the Start menu entry and the folder away. Every step is tried; the errors of those that failed come back. */
export function removeAccount(io: AccountIo, home: string, name: string, appData: string): string[] {
	const folder = commandFolder(home);
	const failed: string[] = [];
	for (const step of [
		() => setting(io, home, RUN_REMOVE_SCRIPT, { ZGW_ACCOUNT_NAME: name }),
		() => setting(io, home, PATH_SCRIPT, { ZGW_ACCOUNT_FOLDER: folder, ZGW_ACCOUNT_ADD: "0" }),
		() => io.remove(menuEntry(appData)),
		() => io.remove(folder),
	]) {
		try {
			step();
		} catch (error) {
			failed.push(error instanceof Error ? error.message : String(error));
		}
	}
	return failed;
}

export const ACCOUNT_IO: AccountIo = {
	run: (command, cwd, env) => {
		const done = Bun.spawnSync([...command], { cwd, env: childEnv(process.env, env), stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });
		return { code: done.exitCode, stdout: done.stdout.toString(), stderr: done.stderr.toString() };
	},
	readText: (path) => existsSync(path) ? readFileSync(path, "utf8") : null,
	writeText: (path, text) => writeFileSync(path, text),
	exists: existsSync,
	mkdir: (path) => { mkdirSync(path, { recursive: true }); },
	remove: (path) => rmSync(path, { recursive: true, force: true }),
};
