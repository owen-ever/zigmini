import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Env } from "../runtime/paths.ts";
import { moveFolder } from "../runtime/move-folder.ts";
import { isWindows, platformPath } from "../runtime/platform.ts";
import type { PinnedFile } from "./artifact-install.ts";
import { findGitBash } from "./git-bash.ts";
import { installFolder, removeInstallFolder, removeLeftovers } from "./install-folder.ts";

/**
 * Improvement 1027: the Git of a computer that has none. The engine keeps its memory in Git repositories, and on Windows it runs the
 * agent's commands with the Bash of Git for Windows. A PC of a person who is no developer has neither. On such a Mac /usr/bin/git only
 * opens Apple's window that offers the developer tools, a download of many minutes, again at every call (note 1014).
 *
 * So setup brings a portable Git into <home>/tools/git. It needs no administrator, changes nothing outside the install home, and goes
 * away with it. The bridge and the gateway put it on their own PATH when they start, so no setting names it. A Git that works stays in
 * use and nothing is downloaded. Both files are the publishers' own, unchanged, and are checked against the size and hash here.
 */
const WINDOWS_GIT = { version: "2.56.1", build: 2 } as const;
const PACKS: Readonly<Partial<Record<string, PinnedFile & { readonly file: string }>>> = {
	// Git for Windows in its portable form: a program that unpacks itself. MinGit would be smaller, but has no Bash.
	win32: {
		file: "git.exe",
		url: `https://github.com/git-for-windows/git/releases/download/v${WINDOWS_GIT.version}.windows.${WINDOWS_GIT.build}/PortableGit-${WINDOWS_GIT.version}.${WINDOWS_GIT.build}-64-bit.7z.exe`,
		size: 69_576_064, sha256: "61c3b2828a05e801c8b0f70abfd6df3d8af8c25dfd117d96aadb28f6f326f391",
	},
	// The Git that GitHub Desktop brings along. git-scm.com has no portable Git for a Mac.
	darwin: {
		file: "git.tar.gz",
		url: "https://github.com/desktop/dugite-native/releases/download/v2.56.1-1/dugite-native-v2.56.1-43cd244-macOS-arm64.tar.gz",
		size: 63_505_301, sha256: "50d3cc0c2370304a137f52083912607b458fd05b2e1fed323379a8d264b5582a",
	},
};
/**
 * The Git for a Mac looks for its parts below / and not beside itself, so https and new repositories fail without this. The variables stand
 * here and not in the environment of zigmini, where they would also lead another Git of this computer to these parts.
 */
const MAC_STARTER = `#!/bin/sh
here=$(cd "$(dirname "$0")/.." && pwd)
GIT_EXEC_PATH="$here/libexec/git-core" GIT_TEMPLATE_DIR="$here/share/git-core/templates" exec "$here/bin/git" "$@"
`;
/** Without the developer tools this is only the offer to install them. */
const APPLE_GIT = "/usr/bin/git";
/** 15 s on a fast PC. A slow one scans each of the 10,000 files. */
const UNPACK_LIMIT_MS = 10 * 60_000;

export interface GitIo {
	readonly exists: (path: string) => boolean;
	readonly which: (path: string) => string | null;
	readonly developerTools: () => boolean;
	readonly fetch: (file: PinnedFile, to: string, signal?: AbortSignal) => Promise<void>;
	/** The output of a program; rejects when it fails. */
	readonly run: (command: readonly string[], cwd: string, signal?: AbortSignal) => Promise<string>;
}

async function run(command: readonly string[], cwd: string, signal?: AbortSignal): Promise<string> {
	const limit = AbortSignal.timeout(UNPACK_LIMIT_MS);
	const proc = Bun.spawn([...command], { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe", signal: signal === undefined ? limit : AbortSignal.any([signal, limit]), windowsHide: true });
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	signal?.throwIfAborted();
	if (code !== 0) throw new Error(`git_unpack_failed:${code}${/no space/i.test(err) ? ": no space left" : ""}`);
	return out;
}

const SYSTEM: GitIo = {
	exists: existsSync,
	which: (path) => Bun.which("git", { PATH: path }),
	// Asks nothing of the person: it only prints the folder of the tools.
	developerTools: () => Bun.spawnSync(["/usr/bin/xcode-select", "-p"], { stdin: "ignore", stdout: "ignore", stderr: "ignore", windowsHide: true }).exitCode === 0,
	// Loaded when it is needed: an older version that is being updated still has its artifact-install.ts in memory, without this function, and
	// src/cli/setup.ts would not load on top of that one.
	fetch: async (...request) => await (await import("./artifact-install.ts")).fetchPinned(...request),
	run,
};

export const ownGitFolder = (home: string) => join(home, "tools", "git");

/** The folder for PATH below a Git folder: it holds git alone, so no other tool of Git hides one of the system. Git for Windows brings it. */
function programFolder(git: string, platform: string): { readonly folder: string; readonly program: string } {
	const path = platformPath(platform);
	const folder = path.join(git, "cmd");
	return { folder, program: path.join(folder, isWindows(platform) ? "git.exe" : "git") };
}

/** Where the git program of the own Git is, or null when setup brought none. */
export function ownGitPath(home: string, platform: string = process.platform, exists: GitIo["exists"] = existsSync): string | null {
	const { folder, program } = programFolder(ownGitFolder(home), platform);
	return exists(program) ? folder : null;
}

/** Puts the own Git in front on the PATH of this process, and so of all it starts: the bridge, the gateway, and the engine check of setup. */
export function useOwnGit(home: string, env: Record<string, string | undefined> = process.env, platform: string = process.platform, exists: GitIo["exists"] = existsSync): void {
	const folder = ownGitPath(home, platform, exists);
	if (folder === null) return;
	const { delimiter } = platformPath(platform);
	env.PATH = [folder, ...(env.PATH ?? "").split(delimiter).filter((dir) => dir !== "" && dir !== folder)].join(delimiter);
}

/** Whether the computer has a Git that the engine can use: on Windows one with Bash, on a Mac one that is more than Apple's offer. */
export function gitWorks(env: Env, platform: string = process.platform, io: GitIo = SYSTEM): boolean {
	if (isWindows(platform)) return findGitBash(env, io.exists) !== undefined;
	const git = io.which(env.PATH ?? "");
	return git !== null && (git !== APPLE_GIT || io.developerTools());
}

/** Brings the own Git when no Git works. `onStart` is called only when there is something to download. */
export async function ensureGit({ home, env, signal, onStart }: { readonly home: string; readonly env: Env; readonly signal?: AbortSignal; readonly onStart?: () => void },
	platform: string = process.platform, io: GitIo = SYSTEM): Promise<void> {
	if (ownGitPath(home, platform, io.exists) !== null || gitWorks(env, platform, io)) return;
	const pack = PACKS[platform];
	if (pack === undefined) throw new Error(`git_platform_unsupported:${platform}`);
	onStart?.();
	const tools = join(home, "tools");
	mkdirSync(tools, { recursive: true });
	await removeLeftovers(tools).catch(() => {});
	const partial = installFolder(tools, "git");
	try {
		const file = join(partial, pack.file);
		const folder = join(partial, "git");
		mkdirSync(folder);
		await io.fetch(pack, file, signal);
		await io.run(isWindows(platform) ? [file, "-y", `-o${folder}`] : ["/usr/bin/tar", "-xzf", file, "-C", folder], partial, signal);
		const { folder: starters, program } = programFolder(folder, platform);
		if (!isWindows(platform)) {
			mkdirSync(starters);
			writeFileSync(program, MAC_STARTER, { mode: 0o755 });
		}
		// A virus scanner can take a file away without an error of the unpacking.
		const version = await io.run([program, "--version"], partial, signal);
		if (!version.startsWith("git version ")) throw new Error("git_does_not_run");
		rmSync(ownGitFolder(home), { recursive: true, force: true });
		moveFolder(folder, ownGitFolder(home));
	} finally {
		removeInstallFolder(partial);
	}
}
