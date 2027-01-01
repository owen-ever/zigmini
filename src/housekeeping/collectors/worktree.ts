import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { WorkBranch } from "../../merge/work-branches.ts";
import { say, type Text } from "../../server-text.ts";
import { moveToTrash, type Trash } from "../trash.ts";
import type { ActResult, Candidate, Collector, Verdict } from "../types.ts";

/**
 * Worktree collectors.
 *
 * `worktree` (plan housekeeping todo 6, improvement 66 row "worktree"). Repos are the distinct cwd values of works in the
 * store. A linked worktree is offered when its branch (or detached commit) is merged into `origin/dev`, it has no
 * uncommitted or untracked change, no ignored file under `.omo/evidence` or `secrets`, no process uses it, no unfinished
 * work runs inside it, and its folder is older than 7 days. Act moves the folder to the Trash and runs
 * `git worktree prune`; it never runs `git worktree remove` and never deletes a branch. Any git failure keeps.
 *
 * `work-worktree` (improvement 470). Only the worktrees that have a branch a work announced with zgw_merge checked out.
 * It removes one by itself once every work that announced the branch finished and the same rules hold, with the merge
 * checked against `origin/<target>` of each announce. Act runs `git worktree remove` (no --force, so git refuses a
 * worktree that is not clean) and `git worktree prune`; the branch and its commits stay.
 */

export const WORKTREE_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MERGE_TARGET = "dev";
const MERGE_REMOTE = "origin";
const REASON: Text = { en: "Merged into dev, no changes, unused, older than {days} days", ko: "dev에 병합됨, 변경 없음, 쓰는 곳 없음, {days}일 지남" };
const WORK_REASON: Text = { en: "Worktree of a work branch, removed when its works finish", ko: "작업 브랜치의 worktree, 작업이 끝나면 지움" };

export interface GitRun { readonly code: number; readonly stdout: string }
export interface GitDeps {
	readonly git: (args: readonly string[]) => Promise<GitRun>;
	/** Whether a process has its cwd, an open file or an argument inside `path`; null when lsof or ps failed. */
	readonly usedByProcess: (path: string) => Promise<boolean | null>;
}
export interface WorktreeDeps extends GitDeps {
	readonly now: () => number;
	/** Distinct cwd values of works in the store, read in-process. */
	readonly workRepos: () => readonly string[];
	readonly unfinishedWorkCwds: () => readonly string[];
	readonly mtimeMs: (path: string) => number | null;
	readonly trash: Trash;
}
export interface WorkWorktreeDeps extends GitDeps {
	readonly branches: () => readonly WorkBranch[];
	/** The work completed, failed or was cancelled and no turn of its session runs. */
	readonly finished: (workId: string) => boolean;
	readonly forget: (workId: string, repo: string, branch: string) => void;
	readonly unfinishedWorkCwds: () => readonly string[];
}

interface Entry { readonly path: string; readonly head: string | null; readonly branch: string | null; readonly bare: boolean; readonly locked: boolean; readonly prunable: boolean }

export function real(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		return resolve(path);
	}
}

export function within(root: string, path: string): boolean {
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
export async function worktrees(cwd: string, deps: Pick<GitDeps, "git">): Promise<{ main: string; linked: Entry[] } | null> {
	const run = await deps.git(["-C", cwd, "worktree", "list", "--porcelain"]);
	if (run.code !== 0) return null;
	const [main, ...linked] = parse(run.stdout);
	if (main === undefined) return null;
	return { main: main.path, linked: linked.filter((entry) => !entry.bare && !entry.prunable) };
}

function keep(why: string): Verdict {
	return { kind: "keep", why };
}

/**
 * The remote-tracking ref of a merge target. Works push to origin from their worktrees and nothing moves the shared
 * repository's local branch, so the local `dev` can be far behind (docs/operator.md, merge-check).
 */
export function remoteTarget(target: string): string {
	const name = target.startsWith(`${MERGE_REMOTE}/`) ? target.slice(MERGE_REMOTE.length + 1) : target;
	return `refs/remotes/${MERGE_REMOTE}/${name}`;
}

export async function merged(repo: string, rev: string, target: string, why: string, deps: Pick<GitDeps, "git">): Promise<Verdict | null> {
	const run = await deps.git(["-C", repo, "merge-base", "--is-ancestor", rev, remoteTarget(target)]);
	if (run.code === 1) return keep(why);
	if (run.code !== 0) return keep("git_failed");
	return null;
}

/** Why the files of the work tree at `path` must stay: changes git does not hold, or ignored evidence and secrets. */
export async function unsaved(path: string, deps: Pick<GitDeps, "git">): Promise<Verdict | null> {
	const status = await deps.git(["-C", path, "status", "--porcelain", "--untracked-files=all"]);
	if (status.code !== 0) return keep("git_failed");
	const changes = status.stdout.split("\n").filter((line) => line.trim() !== "");
	if (changes.some((line) => !line.startsWith("??"))) return keep("uncommitted_changes");
	if (changes.length > 0) return keep("untracked_files");
	const kept = await deps.git(["-C", path, "status", "--porcelain", "--ignored", "--untracked-files=all", "--", ".omo/evidence", "secrets"]);
	if (kept.code !== 0) return keep("git_failed");
	if (kept.stdout.trim() !== "") return keep("evidence_or_secrets_present");
	return null;
}

async function cleanAndUnused(path: string, deps: GitDeps): Promise<Verdict | null> {
	const dirty = await unsaved(path, deps);
	if (dirty !== null) return dirty;
	const used = await deps.usedByProcess(path);
	if (used === null) return keep("process_check_failed");
	if (used) return keep("in_use_by_process");
	return null;
}

export function unfinishedInside(path: string, cwds: readonly string[]): boolean {
	const wt = real(path);
	return cwds.some((cwd) => within(wt, real(cwd)));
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
	if (unfinishedInside(entry.path, deps.unfinishedWorkCwds())) return keep("unfinished_work_inside");
	const rev = entry.branch ?? entry.head;
	if (rev === null) return keep("git_failed");
	const notMerged = await merged(repo, rev, MERGE_TARGET, "not_merged_into_dev", deps);
	if (notMerged !== null) return notMerged;
	const busy = await cleanAndUnused(entry.path, deps);
	if (busy !== null) return busy;
	return { kind: "act", why: "merged_clean_unused_old", evidence: { repo, branch: entry.branch, head: entry.head, mergedInto: `${MERGE_REMOTE}/${MERGE_TARGET}`, ageMs } };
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

interface WorkDetails { readonly gitDir: string; readonly branch: string; readonly targets: readonly string[]; readonly workIds: readonly string[] }

function strings(value: unknown): value is string[] {
	return Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === "string");
}

function workDetails(c: Candidate): WorkDetails | null {
	const d = c.details;
	if (typeof d?.gitDir !== "string" || typeof d.branch !== "string" || !strings(d.targets) || !strings(d.workIds)) return null;
	return { gitDir: d.gitDir, branch: d.branch, targets: d.targets, workIds: d.workIds };
}

async function judgeWork(c: Candidate, deps: WorkWorktreeDeps): Promise<Verdict> {
	const d = workDetails(c);
	if (d === null) return keep("unreadable_candidate");
	if (!d.workIds.every((workId) => deps.finished(workId))) return keep("work_not_finished");
	const list = await worktrees(d.gitDir, deps);
	if (list === null) return keep("git_failed");
	const entry = list.linked.find((e) => e.path === c.target && e.branch === `refs/heads/${d.branch}`);
	if (entry === undefined) return keep("not_a_worktree");
	if (entry.locked) return keep("locked");
	if (unfinishedInside(entry.path, deps.unfinishedWorkCwds())) return keep("unfinished_work_inside");
	if (entry.head === null) return keep("git_failed");
	for (const target of d.targets) {
		const notMerged = await merged(list.main, entry.head, target, "not_merged_into_target", deps);
		if (notMerged !== null) return notMerged;
	}
	const busy = await cleanAndUnused(entry.path, deps);
	if (busy !== null) return busy;
	return { kind: "act", why: "merged_clean_finished", evidence: { repo: list.main, branch: d.branch, head: entry.head,
		mergedInto: d.targets.map((target) => remoteTarget(target).slice("refs/remotes/".length)), workIds: d.workIds } };
}

export const workWorktree: Collector<WorkWorktreeDeps> = {
	name: "work-worktree",
	role: "gc",
	triggers: ["start", "work_event", "web_open", "doctor"],
	confirmation: "auto",
	reversibility: "irreversible",
	auditKeeps: true,

	async find(deps) {
		const groups = new Map<string, WorkBranch[]>();
		for (const record of deps.branches()) {
			const key = JSON.stringify([record.repo, record.branch]);
			groups.set(key, [...groups.get(key) ?? [], record]);
		}
		const out: Candidate[] = [];
		for (const group of groups.values()) {
			const { repo, branch } = group[0]!;
			const list = await worktrees(repo, deps);
			if (list === null) continue;
			const hits = list.linked.filter((entry) => entry.branch === `refs/heads/${branch}`);
			// The worktree is gone (the work removed it, or never made one): a finished work's record has nothing left to do.
			if (hits.length === 0) {
				for (const record of group) if (deps.finished(record.workId)) deps.forget(record.workId, repo, branch);
				continue;
			}
			for (const entry of hits) {
				out.push({
					id: `work-worktree:${entry.path}`,
					collector: "work-worktree",
					target: entry.path,
					reason: say(WORK_REASON),
					ageMs: null,
					bytes: null,
					details: { gitDir: repo, branch, head: entry.head, targets: [...new Set(group.map((record) => record.target))], workIds: group.map((record) => record.workId) },
				});
			}
		}
		return out;
	},

	judge: judgeWork,

	async act(c, deps): Promise<ActResult> {
		const verdict = await judgeWork(c, deps);
		if (verdict.kind !== "act") return { ok: false, method: "git_worktree_remove", error: `kept:${verdict.why}` };
		const repo = String(verdict.evidence.repo);
		const removed = await deps.git(["-C", repo, "worktree", "remove", c.target]);
		if (removed.code !== 0) return { ok: false, method: "git_worktree_remove", error: "git_worktree_remove_failed" };
		const prune = await deps.git(["-C", repo, "worktree", "prune"]);
		if (prune.code !== 0) return { ok: false, method: "git_prune", error: "git_prune_failed" };
		const d = workDetails(c)!;
		for (const workId of d.workIds) deps.forget(workId, d.gitDir, d.branch);
		return { ok: true, method: "git_worktree_remove" };
	},
};

async function output(argv: readonly string[], env?: Record<string, string | undefined>, timeoutMs?: number): Promise<{ code: number; out: string }> {
	try {
		const child = Bun.spawn([...argv], { env, stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true, timeout: timeoutMs, killSignal: "SIGKILL" });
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

/** git as this process sees it; a run over `timeoutMs` is killed and reports a failure. */
export function systemGit(timeoutMs?: number): GitDeps["git"] {
	// GIT_OPTIONAL_LOCKS=0 keeps `git status` from refreshing the index, so find and judge stay read only.
	const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };
	return async (args) => {
		const run = await output(["git", ...args], env, timeoutMs);
		return { code: run.code, stdout: run.out };
	};
}

export function systemWorktreeDeps(options: { workRepos: () => readonly string[]; unfinishedWorkCwds: () => readonly string[]; trash?: Trash }): WorktreeDeps {
	return {
		now: Date.now,
		workRepos: options.workRepos,
		unfinishedWorkCwds: options.unfinishedWorkCwds,
		git: systemGit(),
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

export function systemWorkWorktreeDeps(options: Omit<WorkWorktreeDeps, keyof GitDeps>): WorkWorktreeDeps {
	const { git, usedByProcess } = systemWorktreeDeps({ workRepos: () => [], unfinishedWorkCwds: options.unfinishedWorkCwds });
	return { ...options, git, usedByProcess };
}
