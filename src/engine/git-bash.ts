import { win32 } from "node:path";
import { isWindows } from "../runtime/platform.ts";

/**
 * Improvement 700: the engine runs agent shell commands with Git Bash on Windows, but looks for it only in Program Files and
 * on PATH (senpi dist/utils/shell.js). A per-user Git install or a PATH that holds only Git's cmd folder is missed there, and a
 * bash.exe on PATH can be the WSL one in System32. The bridge finds it here and hands it over in the engine's own variable.
 */
export const GIT_BASH_PATH_ENV = "SENPI_GIT_BASH_PATH";

type Env = Readonly<Record<string, string | undefined>>;

/** Windows variable names ignore case; a copied environment keeps whatever case it had (Path, PATH). */
function read(env: Env, name: string): string | undefined {
	const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === name.toUpperCase());
	return key === undefined ? undefined : env[key] || undefined;
}

/** WSL's bash runs commands in Linux, not in this Windows: the engine would see other files and other tools. */
function wslBash(path: string): boolean {
	return /\\windows\\(?:system32|sysnative)\\bash\.exe$/i.test(win32.normalize(path));
}

/** Git for Windows' bin\bash.exe, or undefined when none is installed. */
export function findGitBash(env: Env, exists: (path: string) => boolean): string | undefined {
	const bash = (root: string) => win32.join(root, "Git", "bin", "bash.exe");
	const programFiles = [read(env, "ProgramFiles"), read(env, "ProgramFiles(x86)")].flatMap((root) => root ? [bash(root)] : []);
	const local = read(env, "LOCALAPPDATA");
	// git.exe lives in <Git>\cmd, <Git>\bin or <Git>\mingw64\bin; bash.exe is in <Git>\bin.
	const besideGit = (read(env, "PATH") ?? "").split(";").filter((dir) => dir !== "" && exists(win32.join(dir, "git.exe")))
		.flatMap((dir) => [win32.join(dir, "..", "bin", "bash.exe"), win32.join(dir, "..", "..", "bin", "bash.exe")]);
	const candidates = [read(env, GIT_BASH_PATH_ENV), ...programFiles, ...(local ? [win32.join(local, "Programs", "Git", "bin", "bash.exe")] : []), ...besideGit];
	return candidates.find((path): path is string => path !== undefined && !wslBash(path) && exists(path));
}

/** The engine's Git Bash variable on Windows, with one log line when there is none. A Mac needs nothing. */
export function gitBashEnv(env: Env, exists: (path: string) => boolean, log: (line: string) => void,
	platform: string = process.platform): Record<string, string> {
	if (!isWindows(platform)) return {};
	const bash = findGitBash(env, exists);
	if (bash !== undefined) return { [GIT_BASH_PATH_ENV]: bash };
	log(`omo bridge: Git for Windows was not found (bin\\bash.exe under ${GIT_BASH_PATH_ENV}, Program Files, %LOCALAPPDATA%\\Programs\\Git or beside git.exe on PATH); agents cannot run shell commands until it is installed or ${GIT_BASH_PATH_ENV} names its bash.exe`);
	return {};
}
