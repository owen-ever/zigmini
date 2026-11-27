/**
 * Improvement 470: the branches works announced with zgw_merge, kept after the merge turn forgets them (release and the
 * end of a work drop merge queue entries). The work-worktree housekeeping collector removes the worktree of such a branch
 * once its works finished; a branch no work announced (the operator's own worktrees) is never listed here.
 */

export const WORK_BRANCHES_SETTING = "merge.work_branches";

export interface WorkBranch {
	readonly workId: string;
	/** The repository identity: the absolute git common dir, as the merge queue groups it. */
	readonly repo: string;
	readonly target: string;
	readonly branch: string;
	readonly at: string;
}

export function shortBranch(branch: string): string {
	const name = branch.trim();
	return name.startsWith("refs/heads/") ? name.slice("refs/heads/".length) : name;
}

export class WorkBranches {
	constructor(private readonly deps: { load(): string | null; save(value: string): void; now(): string }) {}

	list(): WorkBranch[] {
		const raw = this.deps.load();
		if (raw === null) return [];
		const parsed: unknown = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed as WorkBranch[] : [];
	}

	remember(entry: Omit<WorkBranch, "at" | "branch"> & { branch: string }): void {
		const branch = shortBranch(entry.branch);
		const all = this.list();
		if (all.some((b) => b.workId === entry.workId && b.repo === entry.repo && b.branch === branch)) return;
		this.deps.save(JSON.stringify([...all, { workId: entry.workId, repo: entry.repo, target: entry.target, branch, at: this.deps.now() }]));
	}

	forget(workId: string, repo: string, branch: string): void {
		const all = this.list();
		const kept = all.filter((b) => !(b.workId === workId && b.repo === repo && b.branch === branch));
		if (kept.length !== all.length) this.deps.save(JSON.stringify(kept));
	}
}
