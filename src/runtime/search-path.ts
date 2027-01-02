import { dlopen, FFIType } from "bun:ffi";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { isWindows, platformPath } from "./platform.ts";
import { envValue } from "./windows-process.ts";

/**
 * Bug 1085: setup saves the PATH of its day in config.env, and every start of the services gets that one. A program that was installed
 * later into a folder of its own stayed unknown to the agents for good, also after a restart of the computer. So the bridge and the
 * gateway ask at each start which folders the user's PATH has by now, and put the new ones behind the saved ones.
 *
 * Behind, so every program that was found before is still the same one. config.env itself is not written, and a PATH that the user wrote
 * there is treated alike: nothing tells it from the one of setup, its order stays, and a folder at the end hides no program.
 */
type Env = Readonly<Record<string, string | undefined>>;

export interface PathIo {
	readonly home: string;
	readonly isDir: (path: string) => boolean;
	/** The PATH that a program gets which the user starts now. */
	readonly userPath: (env: Env, home: string) => string | Promise<string>;
	readonly log: (line: string) => void;
}

/** A shell that takes longer also keeps the user's own terminal waiting. The slow ones (Oh My Zsh with nvm) need 0.6 s on a fast Mac. */
const SHELL_LIMIT_MS = 10_000;

export function isFolder(path: string): boolean {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

/**
 * The PATH of the services: `path` as it is (Bun's folder at setup, the saved PATH at a start), then the folders of `more` that it lacks, minus
 * missing, package and personal OMO folders (host/launchd/install.sh).
 */
export function servicePath(path: string, more: string, userHome: string, isDir: (path: string) => boolean, platform: string = process.platform): string {
	const rules = platformPath(platform);
	// Windows folder names ignore case and take either slash, so `C:\Tools` and `c:/tools` are one folder there.
	const key = (dir: string) => isWindows(platform) ? rules.normalize(dir).toLowerCase() : dir;
	const omo = key(rules.join(userHome, ".omo"));
	const folders = path.split(rules.delimiter);
	for (const dir of more.split(rules.delimiter)) {
		if (dir === "" || key(dir).includes(`${rules.sep}node_modules${rules.sep}`) || key(dir) === omo || key(dir).startsWith(`${omo}${rules.sep}`)) continue;
		if (folders.some((folder) => key(folder) === key(dir)) || !isDir(dir)) continue;
		folders.push(dir);
	}
	return folders.join(rules.delimiter);
}

/** Where the official installer of Aside puts its command; on Windows `current` is a junction to the installed version. */
export function asideFolder(home: string, env: Env, platform: string = process.platform): string {
	const rules = platformPath(platform);
	if (!isWindows(platform)) return rules.join(home, ".local", "bin");
	return rules.join(envValue(env, "LOCALAPPDATA") ?? rules.join(home, "AppData", "Local"), "Aside", "CLI", "current");
}

/**
 * The PATH of a new terminal window: the user's own shell reads its settings and prints it into a file, so nothing else that the settings
 * print gets in. They may also ask, fail or never end. There is no terminal and no input, and a shell over the limit is ended with all
 * it started (it has a process group of its own).
 */
export async function shellPath(env: Env, home: string, limitMs: number = SHELL_LIMIT_MS): Promise<string> {
	const shell = env.SHELL;
	if (!shell) return "";
	const folder = mkdtempSync(join(tmpdir(), "zgw-path-"));
	try {
		const file = join(folder, "path");
		const child = Bun.spawn([shell, "-ilc", `/usr/bin/printenv PATH > '${file}'`],
			{ cwd: home, env, stdin: "ignore", stdout: "ignore", stderr: "ignore", detached: !isWindows(), windowsHide: true, timeout: limitMs, killSignal: "SIGKILL" });
		await child.exited;
		try {
			// What the settings left running in the background ends as with a closed terminal window.
			process.kill(-child.pid, child.signalCode === null ? "SIGHUP" : "SIGKILL");
		} catch {
			// Nothing is left, or only something that runs as another user (sudo). The answer counts all the same.
		}
		if (!existsSync(file)) throw new Error(`${shell} ended without one (${child.signalCode ?? child.exitCode})`);
		return readFileSync(file, "utf8").trim();
	} finally {
		rmSync(folder, { recursive: true });
	}
}

/**
 * The PATH of the computer and then of the account, as Windows puts them together at a sign-in. Asked directly: the output of a program would
 * garble Korean folder names.
 */
function accountPath(): string {
	const { symbols, close } = dlopen("advapi32.dll", {
		RegGetValueW: { args: [FFIType.i64, FFIType.ptr, FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
	});
	const wide = (text: string) => Buffer.from(`${text}\0`, "utf16le");
	// HKEY_LOCAL_MACHINE and HKEY_CURRENT_USER. RRF_RT_REG_SZ also takes a value with %VARIABLES% and fills them in.
	const keys = [[-0x7ffffffen, "SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"], [-0x7fffffffn, "Environment"]] as const;
	try {
		return keys.map(([root, key]) => {
			const value = Buffer.alloc(65_536);
			const bytes = new Uint32Array([value.byteLength]);
			return symbols.RegGetValueW(root, wide(key), wide("Path"), 0x2, null, value, bytes) === 0 ? value.toString("utf16le", 0, bytes[0]! - 2) : "";
		}).join(";");
	} finally {
		close();
	}
}

const SYSTEM: PathIo = {
	home: homedir(),
	isDir: isFolder,
	userPath: (env, home) => isWindows() ? accountPath() : shellPath(env, home),
	log: (line) => { console.error(`${new Date().toISOString()} ${line}`); },
};

/**
 * Puts the new folders on the PATH of this process, and so of all it starts. Aside's folder is always there and need not exist yet: zigmini
 * recommends to install Aside after itself (improvement 1075), and so its command is found without a restart.
 */
export async function addNewFolders(env: Record<string, string | undefined> = process.env, platform: string = process.platform, io: PathIo = SYSTEM): Promise<void> {
	let now = "";
	try {
		now = await io.userPath(env, io.home);
	} catch (error) {
		io.log(`the PATH of the user was not read, so folders that are new on it are missing: ${String(error)}`);
	}
	// Without a PATH a child gets the system's folders; a PATH of the new folders alone would take those away.
	if (env.PATH === undefined) return;
	const aside = asideFolder(io.home, env, platform);
	env.PATH = servicePath(env.PATH, `${now}${platformPath(platform).delimiter}${aside}`, io.home, (dir) => dir === aside || io.isDir(dir), platform);
}
