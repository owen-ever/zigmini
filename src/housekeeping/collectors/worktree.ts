import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { say, type Text } from "../../server-text.ts";
import { moveToTrash, type Trash } from "../trash.ts";
import type { ActResult, Candidate, Collector, Verdict } from "../types.ts";

/**
 * Worktree collector (plan housekeeping todo 6, improvement 66 row "worktree"). Repos are the distinct cwd values of works
 * in the store. A linked worktree is offered when its branch (or detached commit) is merged into `dev`, it has no
 * uncommitted or untracked change, no ignored file under `.omo/evidence` or `secrets`, no process uses it, no unfinished
 * work runs inside it, and its folder is older than 7 days. Act moves the folder to the Trash and runs
 * `git worktree prune`; it never runs `git worktree remove` and never deletes a branch. Any git failure keeps.
 */

export const WORKTREE_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MERGE_TARGET = "dev";
const REASON: Text = { en: "Merged into dev, no changes, unused, older than {days} days", ko: "dev에 병합됨, 변경 없음, 쓰는 곳 없음, {days}일 지남" };

export interface GitRun { readonly code: number; readonly stdout: string }
export interface WorktreeDeps {
	readonly now: () => number;
	/** Distinct cwd values of works in the store, read in-process. */
	readonly workRepos: () => readonly string[];
	readonly unfinishedWorkCwds: () => readonly string[];
	readonly git: (args: readonly string[]) => Promise<GitRun>;
	readonly mtimeMs: (path: string) => number | null;
	/** Whether a process has its cwd, an open file or an argument inside `path`; null when lsof or ps failed. */
	readonly usedByProcess: (path: string) => Promise<boolean | null>;
	readonly trash: Trash;
}

interface Entry { readonly path: string; readonly head: string | null; readonly branch: string | null; readonly bare: boolean; readonly locked: boolean; readonly prunable: boolean }

function real(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		return resolve(path);
	}
}

function within(root: string, path: string): boolean {
	const rel = relative(root, path);
	return rel === "" || (rel.split(sep)[0] !== ".." && !isAbsolute(rel));
}

function parse(porcelain: string): Entry[] {
	return porcelain
		.split("\n\n")
		.map((block) => block.split("\n").filter((line) => line !== ""))
		.filter((lines) => lines[0]?.startsWith("worktree ") === true)
		.map((lines) => {
			const value = (key: string) => lines.find((line) => line === key || line.startsWith(`${key} `))?.slice(key.length + 1) ?? null;
			const has = (key: string) => lines.some((line) => line === key || line.startsWith(`${key} `));
			return { path: lines[0]!.slice("worktree ".length), head: value("HEAD"), branch: value("branch"), bare: has("bare"), locked: has("locked"), prunable: has("prunable") };
		});
}

/** The main worktree path and the linked worktrees of the repo that contains `cwd`, or null when git fails. */
async function worktrees(cwd: string, deps: WorktreeDeps): Promise<{ main: string; linked: Entry[] } | null> {
	const run = await deps.git(["-C", cwd, "worktree", "list", "--porcelain"]);
	if (run.code !== 0) return null;
	const [main, ...linked] = parse(run.stdout);
	if (main === undefined) return null;
	return { main: main.path, linked: linked.filter((entry) => !entry.bare && !entry.prunable) };
}

function keep(why: string): Verdict {
	return { kind: "keep", why };
}

async function judge(c: Candidate, deps: WorktreeDeps): Promise<Verdict> {
	const repo = c.details?.repo;
	if (typeof repo !== "string") return keep("git_failed");
	const list = await worktrees(repo, deps);
	if (list === null) return keep("git_failed");
	const entry = list.linked.find((e) => e.path === c.target);
	if (entry === undefined) return keep("not_a_worktree");
	if (entry.locked) return keep("locked");
	const mtime = deps.mtimeMs(entry.path);
	if (mtime === null) return keep("stat_failed");
	const ageMs = deps.now() - mtime;
	if (ageMs <= WORKTREE_MIN_AGE_MS) return keep("younger_than_7_days");
	const wt = real(entry.path);
	if (deps.unfinishedWorkCwds().some((cwd) => within(wt, real(cwd)))) return keep("unfinished_work_inside");
	const rev = entry.branch ?? entry.head;
	if (rev === null) return keep("git_failed");
	const merged = await deps.git(["-C", repo, "merge-base", "--is-ancestor", rev, MERGE_TARGET]);
	if (merged.code === 1) return keep("not_merged_into_dev");
	if (merged.code !== 0) return keep("git_failed");
	const status = await deps.git(["-C", entry.path, "status", "--porcelain", "--untracked-files=all"]);
	if (status.code !== 0) return keep("git_failed");
	if (status.stdout.trim() !== "") return keep("uncommitted_changes");
	const kept = await deps.git(["-C", entry.path, "status", "--porcelain", "--ignored", "--untracked-files=all", "--", ".omo/evidence", "secrets"]);
	if (kept.code !== 0) return keep("git_failed");
	if (kept.stdout.trim() !== "") return keep("evidence_or_secrets_present");
	const used = await deps.usedByProcess(entry.path);
	if (used === null) return keep("process_check_failed");
	if (used) return keep("in_use_by_process");
	return { kind: "act", why: "merged_clean_unused_old", evidence: { repo, branch: entry.branch, head: entry.head, mergedInto: MERGE_TARGET, ageMs } };
}

export const worktree: Collector<WorktreeDeps> = {
	name: "worktree",
	role: "gc",
	triggers: ["web_open", "doctor"],
	confirmation: "operator",
	reversibility: "trash",

	async find(deps) {
		const seen = new Set<string>();
		const out: Candidate[] = [];
		for (const cwd of deps.workRepos()) {
			const list = await worktrees(cwd, deps);
			if (list === null || seen.has(list.main)) continue;
			seen.add(list.main);
			for (const entry of list.linked) {
				const mtime = deps.mtimeMs(entry.path);
				out.push({
					id: `worktree:${entry.path}`,
					collector: "worktree",
					target: entry.path,
					reason: say(REASON, { days: WORKTREE_MIN_AGE_MS / (24 * 60 * 60 * 1000) }),
					ageMs: mtime === null ? null : deps.now() - mtime,
					bytes: null,
					details: { repo: list.main, branch: entry.branch, head: entry.head },
				});
			}
		}
		return out;
	},

	judge,

	async act(c, deps): Promise<ActResult> {
		const verdict = await judge(c, deps);
		if (verdict.kind !== "act") return { ok: false, method: "trash", error: `kept:${verdict.why}` };
		const moved = await deps.trash(c.target, "worktree");
		if (!moved.ok) return { ok: false, method: "trash", error: moved.error ?? "trash_failed" };
		const prune = await deps.git(["-C", String(c.details?.repo), "worktree", "prune"]);
		if (prune.code !== 0) return { ok: false, method: "git_prune", error: "git_prune_failed" };
		return { ok: true, method: "trash" };
	},
};

async function output(argv: readonly string[], env?: Record<string, string | undefined>): Promise<{ code: number; out: string }> {
	try {
		const child = Bun.spawn([...argv], { env, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
		const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
		return { code, out };
	} catch {
		return { code: -1, out: "" };
	}
}

function namedIn(line: string, path: string): boolean {
	for (let at = line.indexOf(path); at !== -1; at = line.indexOf(path, at + 1)) {
		const next = line[at + path.length];
		if (next === undefined || next === sep || /\s/.test(next)) return true;
	}
	return false;
}

export function systemWorktreeDeps(options: { workRepos: () => readonly string[]; unfinishedWorkCwds: () => readonly string[]; trash?: Trash }): WorktreeDeps {
	// GIT_OPTIONAL_LOCKS=0 keeps `git status` from refreshing the index, so find and judge stay read only.
	const gitEnv = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };
	return {
		now: Date.now,
		workRepos: options.workRepos,
		unfinishedWorkCwds: options.unfinishedWorkCwds,
		git: async (args) => {
			const run = await output(["git", ...args], gitEnv);
			return { code: run.code, stdout: run.out };
		},
		mtimeMs: (path) => {
			try {
				return statSync(path).mtimeMs;
			} catch {
				return null;
			}
		},
		usedByProcess: async (path) => {
			// lsof exits 1 with no output when nothing (cwd or open file) is under the folder.
			const lsof = await output(["lsof", "-t", "+D", path]);
			if (lsof.out.trim() !== "") return true;
			if (lsof.code !== 1) return null;
			const ps = await output(["ps", "-axww", "-o", "command="]);
			if (ps.code !== 0) return null;
			return ps.out.split("\n").some((line) => namedIn(line, path));
		},
		trash: options.trash ?? moveToTrash,
	};
}
