import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { GitWork } from "./shared.ts";
import { type GitDeps, merged, real, systemGit, unfinishedInside, unsaved, within, worktrees } from "./worktree.ts";

/**
 * Bug 1025: what git knows about a folder that cleanup is about to move away. The folder may be a repository or a
 * linked worktree, or hold any number of them further down. It is kept when deleting it could lose work, and when that
 * cannot be told: a git failure or timeout, a broken `.git`, a worktree whose repository is gone, an unreadable or
 * oversized folder.
 * - A linked worktree follows the worktree collector's rules: merged into origin/dev, no change, no ignored evidence
 *   or secrets, not locked.
 * - A repository of its own (bare or not) is judged only when it has a remote outside the folder, which makes it a
 *   clone somebody works in: every commit of every ref (stashes and detached heads too) must be on such a remote, and
 *   it has no change and no evidence. Without one it is what a test made with `git init`, and goes like any other
 *   folder, its own worktrees inside the folder with it. A worktree of it outside the folder keeps it either way.
 */

/** Folders read per candidate: deeper repositories are found at any depth, and a folder too big to read whole is kept. */
export const GIT_WALK_LIMIT = 20_000;
/** One git call; a repository that does not answer in this time is kept. */
export const GIT_TIMEOUT_MS = 10_000;

interface Found { readonly path: string; readonly bare: boolean }

/**
 * Every repository and linked worktree at or below `root`, or null when the folder cannot be read whole. Links are not
 * followed (moving the folder leaves their targets), and `node_modules` holds installed packages, not work.
 */
async function repositories(root: string, limit: number): Promise<Found[] | null> {
	const found: Found[] = [];
	const pending = [root];
	for (let read = 0; pending.length > 0; read++) {
		if (read >= limit) return null;
		const dir = pending.pop()!;
		const entries = await readdir(dir, { withFileTypes: true }).catch(() => null);
		if (entries === null) return null;
		const names = new Set(entries.map((entry) => entry.name));
		const bare = !names.has(".git") && names.has("HEAD") && names.has("objects") && names.has("refs");
		if (bare || names.has(".git")) found.push({ path: dir, bare });
		if (bare) continue;
		for (const entry of entries) {
			if (entry.isDirectory() && entry.name !== ".git" && entry.name !== "node_modules") pending.push(join(dir, entry.name));
		}
	}
	return found;
}

const at = (repo: Found): string[] => repo.bare ? [`--git-dir=${repo.path}`] : ["-C", repo.path];

/**
 * Whether git may read this repository: it answers for this very folder (a broken `.git` makes it answer for a
 * repository above), and its own config names no content filter, which `git status` would run as a command.
 */
async function readable(repo: Found, git: GitDeps["git"]): Promise<boolean> {
	if (!repo.bare) {
		const top = await git(["-C", repo.path, "rev-parse", "--show-toplevel"]);
		if (top.code !== 0 || real(top.stdout.trim()) !== real(repo.path)) return false;
	}
	const filters = await git([...at(repo), "config", "--includes", "--show-scope", "--name-only", "--get-regexp", "^filter\\."]);
	// Exit 1: no filter anywhere. The operator's own filters (global or system scope) are trusted.
	if (filters.code === 1) return true;
	return filters.code === 0 && !filters.stdout.split("\n").some((line) => line.startsWith("local\t") || line.startsWith("worktree\t"));
}

/** Whether a remote location is outside `root`: another machine, or a path of this one that is not in it. */
function elsewhere(url: string, repo: string, root: string): boolean {
	// `scheme://host` and `host:path`; one letter before the colon is a Windows drive.
	if (/^(?!file:)[^/\\]{2,}:/.test(url)) return true;
	return !within(root, real(resolve(repo, url.replace(/^file:\/\//, ""))));
}

/**
 * Whether the repository at `path` may go with `root`: true for one without a remote outside it; a clone only when
 * such a remote has every commit (and then its files are still to be checked). `clone` tells the two apart.
 */
async function ownRepository(repo: Found, root: string, git: GitDeps["git"]): Promise<{ clone: boolean } | false> {
	const listed = await git([...at(repo), "remote", "-v"]);
	if (listed.code !== 0) return false;
	const names = listed.stdout.split("\n").flatMap((line) => {
		const [, name, url] = /^([^\t]+)\t(.*) \(fetch\)/.exec(line) ?? [];
		return url !== undefined && elsewhere(url, repo.path, root) ? [name!] : [];
	});
	if (names.length === 0) return { clone: false };
	const local = await git([...at(repo), "rev-list", "-n", "1", "--all", "--not", ...names.map((name) => `--remotes=${name}`)]);
	return local.code === 0 && local.stdout.trim() === "" ? { clone: true } : false;
}

/** The repository outside `root` that registers this worktree (null: none), or false when the folder must be kept. */
async function judged(repo: Found, root: string, git: GitDeps["git"]): Promise<string | null | false> {
	const list = await worktrees(repo.path, { git });
	if (list === null) return false;
	const path = real(repo.path);
	const main = real(list.main);
	if (main === path) {
		if (list.linked.some((entry) => !within(root, real(entry.path)))) return false;
		const own = await ownRepository(repo, root, git);
		if (own === false) return false;
		return !own.clone || repo.bare || await unsaved(repo.path, { git }) === null ? null : false;
	}
	const entry = list.linked.find((e) => real(e.path) === path);
	if (entry === undefined) return false;
	const inside = within(root, main);
	if (inside) {
		// A worktree of a fixture in the same folder is part of the fixture.
		const own = await ownRepository({ path: list.main, bare: false }, root, git);
		if (own !== false && !own.clone) return null;
	}
	const rev = entry.branch ?? entry.head;
	if (entry.locked || rev === null) return false;
	if (await merged(list.main, rev, "dev", "not_merged_into_dev", { git }) !== null) return false;
	if (await unsaved(repo.path, { git }) !== null) return false;
	return inside ? null : list.main;
}

export function systemGitWork(options: { unfinishedWorkCwds?: () => readonly string[]; git?: GitDeps["git"]; limit?: number } = {}): GitWork {
	const run = options.git ?? systemGit(GIT_TIMEOUT_MS);
	// A folder in $TMPDIR is anybody's: its config must not make `git status` start a file monitor. None of the calls here
	// runs a hook: status writes no index (GIT_OPTIONAL_LOCKS=0), the others only read, and prune has none.
	const git: GitDeps["git"] = (args) => run(["-c", "core.fsmonitor=false", ...args]);
	return {
		registered: async (path) => {
			const found = await repositories(path, options.limit ?? GIT_WALK_LIMIT);
			if (found === null) return null;
			if (found.length === 0) return [];
			if (unfinishedInside(path, options.unfinishedWorkCwds?.() ?? [])) return null;
			// All first: `git status` of a repository also reads the ones nested in it as submodules.
			for (const repo of found) if (!await readable(repo, git)) return null;
			const outside = new Set<string>();
			for (const repo of found) {
				const registeredBy = await judged(repo, real(path), git);
				if (registeredBy === false) return null;
				if (registeredBy !== null) outside.add(registeredBy);
			}
			return [...outside];
		},
		prune: async (repo) => (await git(["-C", repo, "worktree", "prune"])).code === 0,
	};
}
