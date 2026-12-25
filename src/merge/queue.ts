/**
 * Merge turn and merge notices (work 3680071a). Works that merge into the same target branch of the same repository take
 * one merge turn at a time. A work near the end (ready, then final_test) goes before a work still preparing, so a later
 * code merge never invalidates a running final test; a merge of documentation or version values only invalidates no test
 * and may go at once. That "docs only" value comes from classifyChanges, the same classification as zigmini merge-check:
 * a release commit changes only version values and documentation, and the same code must not be tested twice (operator
 * decision 2026-12-11). Other registered works get notices with the branch and its changed files, so they merge it
 * before their one final test.
 * Entries leave only by release, withdraw or the end of their work; there is no time-based removal.
 * Bug 611: a refused claim waits for one signal, the turn_free notice. Every change of a group (announce, claim, release,
 * withdraw, the end of a work) sends it to each waiting entry that a claim would now grant, so a refused work that ends
 * up first is never left waiting. A claim means "my final test passed, merge now" (common rule 20), so a claim made in
 * final_test counts as ready: the engine may deliver the announce(ready) and the claim of one response in either order,
 * and both orders give the same decision.
 */
import { gitLines } from "./classify.ts";
import { MERGE_NOTICE } from "./notice.ts";

export const MERGE_QUEUE_SETTING = "merge.queue";
export const PHASES = ["preparing", "final_test", "ready", "merging"] as const;
export type MergePhase = typeof PHASES[number];
export type WaitingPhase = Exclude<MergePhase, "merging">;
export const PHASE_RANK: Readonly<Record<WaitingPhase, number>> = { preparing: 0, final_test: 1, ready: 2 };
export const NOTICE_FILES_MAX = 40;

export interface MergeEntry {
	readonly workId: string;
	readonly title: string;
	readonly repo: string;
	readonly target: string;
	readonly branch: string;
	readonly phase: MergePhase;
	/** The phase before merging, restored when a merge is aborted. */
	readonly before: WaitingPhase;
	readonly testedSha: string | null;
	readonly files: readonly string[];
	/** True when the branch changes only documentation or version values (stored name kept for saved entries). */
	readonly docsOnly: boolean;
	readonly announcedAt: string;
	readonly phaseAt: string;
	readonly noticeSent: boolean;
	readonly waiting: boolean;
}

export type NoticeKind = "upcoming" | "merged" | "turn_free";
export interface MergeNotice {
	readonly to: string;
	readonly kind: NoticeKind;
	readonly from: { readonly workId: string; readonly title: string; readonly branch: string };
	readonly repo: string;
	readonly target: string;
	readonly files: readonly string[];
	readonly docsOnly: boolean;
	readonly mergedSha: string | null;
	/** Unique per notice; the router uses it as the command request key. */
	readonly key: string;
}

/** Bug 765: what a work that finished its part waits for: its merge turn, or the work whose branch took its commits in. */
export interface MergeWait {
	readonly kind: "turn" | "bundle";
	/** The title of the work that goes first. */
	readonly title: string;
	readonly target: string;
}

export interface QueueDeps {
	load(): string | null;
	save(value: string): void;
	now(): string;
	/** The repository identity: the absolute git common dir of `path`. */
	repoOf(path: string): Promise<string>;
	/** The branch's changed files since its merge base with the target, and the ones that are code (classifyChanges). */
	branchChanges(repo: string, target: string, branch: string): Promise<{ files: string[]; code: string[] }>;
	/** Whether `branch` brings the last commit of `part`, made after `since`, into `target` (src/merge/classify.ts carries). */
	carries(repo: string, target: string, branch: string, part: string, since: string): Promise<boolean>;
	/** False once the work completed, failed or was cancelled (or no longer exists). */
	active(workId: string): boolean;
	title(workId: string): string;
	/** How a repository path is shown in notice text (the home folder as ~). */
	display?(path: string): string;
}

export async function repoIdentity(path: string): Promise<string> {
	const [dir] = await gitLines(path, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
	if (!dir) throw new MergeQueueError("merge_repo_unknown");
	return dir;
}

export class MergeQueueError extends Error {
	constructor(readonly code: string) { super(code); }
}

export interface ClaimDecision {
	readonly granted: boolean;
	readonly reason: "granted" | "docs_only" | "already_holding" | "holder_busy" | "ahead";
	readonly holder: MergeEntry | null;
	readonly ahead: readonly MergeEntry[];
}

function sameGroup(a: Pick<MergeEntry, "repo" | "target">, b: Pick<MergeEntry, "repo" | "target">): boolean {
	return a.repo === b.repo && a.target === b.target;
}

function rank(entry: MergeEntry): number {
	return entry.phase === "merging" ? Number.POSITIVE_INFINITY : PHASE_RANK[entry.phase];
}

/** True when `other` must merge before `me`: a higher phase, or the same final_test/ready phase entered earlier. */
export function outranks(other: MergeEntry, me: MergeEntry): boolean {
	if (rank(other) !== rank(me)) return rank(other) > rank(me);
	return rank(me) > 0 && other.phaseAt < me.phaseAt;
}

export function claimDecision(entries: readonly MergeEntry[], me: MergeEntry): ClaimDecision {
	const group = entries.filter((entry) => sameGroup(entry, me) && entry.workId !== me.workId);
	if (me.phase === "merging") return { granted: true, reason: "already_holding", holder: me, ahead: [] };
	const holder = group.find((entry) => entry.phase === "merging") ?? null;
	if (holder) return { granted: false, reason: "holder_busy", holder, ahead: [] };
	if (me.docsOnly) return { granted: true, reason: "docs_only", holder: null, ahead: [] };
	const ahead = group.filter((entry) => !entry.docsOnly && outranks(entry, me))
		.sort((a, b) => rank(b) - rank(a) || a.phaseAt.localeCompare(b.phaseAt));
	if (ahead.length > 0) return { granted: false, reason: "ahead", holder: null, ahead };
	return { granted: true, reason: "granted", holder: null, ahead: [] };
}

/** The group's merge order: the holder, then waiting entries by rank and phase time, then preparing ones by announce time. */
export function mergeOrder(entries: readonly MergeEntry[]): MergeEntry[] {
	return [...entries].sort((a, b) => rank(b) - rank(a) || (rank(a) > 0 ? a.phaseAt.localeCompare(b.phaseAt) : a.announcedAt.localeCompare(b.announcedAt)));
}

function fileList(files: readonly string[]): string {
	const shown = files.slice(0, NOTICE_FILES_MAX).join(", ");
	return files.length > NOTICE_FILES_MAX ? `${shown}, … (+${files.length - NOTICE_FILES_MAX})` : shown;
}

export function noticeText(notice: MergeNotice, display: (path: string) => string = (path) => path): string {
	const head = "Gateway merge notice (informational, no report needed).";
	const who = `Work "${notice.from.title}" (${notice.from.workId.slice(0, 8)}), branch ${notice.from.branch}, repository ${display(notice.repo)}, target ${notice.target}.`;
	const files = `Changed files (${notice.files.length}): ${fileList(notice.files) || "none"}. Documentation or version values only: ${notice.docsOnly ? "yes" : "no"}.`;
	if (notice.kind === "upcoming") {
		return `${head} ${who} It will merge soon. ${files} If your final test has not started, merge ${notice.from.branch} into your branch first and run the final test once. ` +
			"If your final test is already running, keep it running; the merge turn keeps a work in its final test ahead of a later code merge. See the order with zgw_merge action status. " +
			"This notice is not a signal to claim: if your claim was refused, the gateway sends you a turn-free notice when a claim would be granted.";
	}
	if (notice.kind === "merged") {
		return `${head} ${who} It merged into ${notice.target}${notice.mergedSha ? ` at ${notice.mergedSha}` : ""}. ${files} ` +
			`Before your merge, run zigmini merge-check --tested <the commit you tested> --target ${notice.target.startsWith("origin/") ? "" : "origin/"}${notice.target}: exit 0 means no new test run is needed (the security check rule still applies).`;
	}
	return `${head} The merge turn for ${notice.target} of ${display(notice.repo)} changed (last change by work "${notice.from.title}"), and your refused claim would be granted now. ` +
		"If you are ready to merge, call zgw_merge action claim again now; no other notice will follow for this turn.";
}

export function noticePayload(notice: MergeNotice, display?: (path: string) => string): Record<string, unknown> {
	return {
		instructions: noticeText(notice, display), notice: MERGE_NOTICE,
		merge_notice: { kind: notice.kind, from_work_id: notice.from.workId, from_title: notice.from.title, branch: notice.from.branch,
			repo: display ? display(notice.repo) : notice.repo, target: notice.target, files: notice.files, docs_only: notice.docsOnly, merged_sha: notice.mergedSha },
	};
}

export interface AnnounceInput { readonly repo: string; readonly target: string; readonly branch: string; readonly phase: WaitingPhase; readonly testedSha?: string | null }
export interface GroupInput { readonly repo: string; readonly target: string }
export interface ReleaseInput extends GroupInput { readonly outcome: "merged" | "aborted"; readonly mergedSha?: string | null }
export interface QueueGroup { readonly repo: string; readonly target: string; readonly holder: string | null; readonly order: readonly MergeEntry[] }

export class MergeQueue {
	private chain: Promise<unknown> = Promise.resolve();
	private serial = 0;

	constructor(private readonly deps: QueueDeps) {}

	/** Every operation runs alone, so a claim sees the entries a parallel announce wrote. */
	private exclusive<T>(body: () => Promise<T>): Promise<T> {
		const run = this.chain.then(body);
		this.chain = run.catch(() => undefined);
		return run;
	}

	entries(): MergeEntry[] {
		const raw = this.deps.load();
		if (raw === null) return [];
		const parsed: unknown = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed as MergeEntry[] : [];
	}

	private save(entries: readonly MergeEntry[]): void {
		this.deps.save(JSON.stringify(entries));
	}

	private notice(kind: NoticeKind, from: MergeEntry, to: string, mergedSha: string | null = null): MergeNotice {
		return {
			to, kind, from: { workId: from.workId, title: from.title, branch: from.branch }, repo: from.repo, target: from.target,
			files: from.files, docsOnly: from.docsOnly, mergedSha, key: `${from.workId}:${kind}:${this.deps.now()}:${++this.serial}`,
		};
	}

	private prune(entries: MergeEntry[], notices: MergeNotice[]): MergeEntry[] {
		const ended = entries.filter((entry) => !this.deps.active(entry.workId));
		let kept = entries.filter((entry) => this.deps.active(entry.workId));
		for (const gone of ended) kept = this.wake(kept, gone, notices);
		return kept;
	}

	/**
	 * Bug 611: after `cause` changed its group, a turn_free notice to each waiting entry of that group that a claim would now
	 * grant. Its waiting flag is cleared, so it gets one notice until a claim of it is refused again.
	 */
	private wake(entries: MergeEntry[], cause: MergeEntry, notices: MergeNotice[]): MergeEntry[] {
		return entries.map((entry) => {
			if (!entry.waiting || !sameGroup(entry, cause) || !claimDecision(entries, entry).granted) return entry;
			notices.push(this.notice("turn_free", cause, entry.workId));
			return { ...entry, waiting: false };
		});
	}

	private upcoming(entries: readonly MergeEntry[], entry: MergeEntry, notices: MergeNotice[]): void {
		for (const other of this.others(entries, entry)) notices.push(this.notice("upcoming", entry, other.workId));
	}

	private others(entries: readonly MergeEntry[], me: MergeEntry): MergeEntry[] {
		return entries.filter((entry) => sameGroup(entry, me) && entry.workId !== me.workId);
	}

	private async group(input: GroupInput): Promise<{ repo: string; target: string }> {
		if (!input.target.trim()) throw new MergeQueueError("invalid_merge_target");
		return { repo: await this.deps.repoOf(input.repo), target: input.target };
	}

	announce(workId: string, input: AnnounceInput): Promise<{ entry: MergeEntry; notices: MergeNotice[] }> {
		return this.exclusive(async () => {
			if (!(input.phase in PHASE_RANK)) throw new MergeQueueError("invalid_merge_phase");
			if (!input.branch.trim()) throw new MergeQueueError("invalid_merge_branch");
			const { repo, target } = await this.group(input);
			const changes = await this.deps.branchChanges(repo, target, input.branch);
			const notices: MergeNotice[] = [];
			let entries = this.prune(this.entries(), notices);
			const now = this.deps.now();
			const old = entries.find((entry) => entry.workId === workId && entry.repo === repo && entry.target === target);
			// Bug 611: a claim that arrived first already counted the work as ready and gave it the turn; this ready adds nothing.
			if (old?.phase === "merging" && input.phase === "ready" && old.before === "ready") return { entry: old, notices };
			if (old?.phase === "merging") throw new MergeQueueError("merge_turn_held");
			const phaseChanged = old?.phase !== input.phase;
			let entry: MergeEntry = {
				workId, title: this.deps.title(workId), repo, target, branch: input.branch, phase: input.phase, before: input.phase,
				testedSha: input.testedSha ?? old?.testedSha ?? null, files: changes.files, docsOnly: changes.code.length === 0,
				announcedAt: old?.announcedAt ?? now, phaseAt: phaseChanged ? now : old.phaseAt,
				noticeSent: old?.noticeSent ?? false, waiting: old?.waiting ?? false,
			};
			if (phaseChanged && PHASE_RANK[input.phase] > 0) {
				this.upcoming(entries, entry, notices);
				entry = { ...entry, noticeSent: true };
			}
			entries = this.wake([...entries.filter((candidate) => candidate !== old), entry], entry, notices);
			entry = entries.find((candidate) => candidate.workId === workId && sameGroup(candidate, entry)) ?? entry;
			this.save(entries);
			return { entry, notices };
		});
	}

	claim(workId: string, input: GroupInput): Promise<ClaimDecision & { entry: MergeEntry; position: number; notices: MergeNotice[] }> {
		return this.exclusive(async () => {
			const { repo, target } = await this.group(input);
			const notices: MergeNotice[] = [];
			let entries = this.prune(this.entries(), notices);
			const old = entries.find((entry) => entry.workId === workId && entry.repo === repo && entry.target === target);
			if (!old) throw new MergeQueueError("merge_not_announced");
			const changes = old.phase === "merging" ? null : await this.deps.branchChanges(repo, target, old.branch);
			let me: MergeEntry = changes === null ? old : { ...old, files: changes.files, docsOnly: changes.code.length === 0 };
			if (me.phase === "final_test") {
				// Bug 611: the claim says the final test passed, as announce(ready) does, whichever of the two arrives first.
				me = { ...me, phase: "ready", before: "ready", phaseAt: this.deps.now(), noticeSent: true };
				this.upcoming(entries, me, notices);
			}
			const decision = claimDecision(entries, me);
			if (decision.granted && me.phase !== "merging") {
				if (!me.noticeSent) this.upcoming(entries, me, notices);
				me = { ...me, phase: "merging", before: me.phase, phaseAt: this.deps.now(), noticeSent: true, waiting: false };
			} else if (!decision.granted) {
				me = { ...me, waiting: true };
			}
			entries = this.wake(entries.map((entry) => entry === old ? me : entry), me, notices);
			this.save(entries);
			const order = mergeOrder(entries.filter((entry) => sameGroup(entry, me)));
			return { ...decision, entry: me, position: order.findIndex((entry) => entry.workId === workId) + 1, notices };
		});
	}

	release(workId: string, input: ReleaseInput): Promise<{ notices: MergeNotice[] }> {
		return this.exclusive(async () => {
			const { repo, target } = await this.group(input);
			const notices: MergeNotice[] = [];
			let entries = this.prune(this.entries(), notices);
			const old = entries.find((entry) => entry.workId === workId && entry.repo === repo && entry.target === target);
			if (!old || old.phase !== "merging") throw new MergeQueueError("merge_turn_not_held");
			if (input.outcome === "merged") {
				entries = entries.filter((entry) => entry !== old);
				for (const other of this.others(entries, old)) notices.push(this.notice("merged", old, other.workId, input.mergedSha ?? null));
			} else {
				entries = entries.map((entry) => entry === old ? { ...old, phase: old.before, phaseAt: this.deps.now() } : entry);
			}
			entries = this.wake(entries, old, notices);
			this.save(entries);
			return { notices };
		});
	}

	withdraw(workId: string, input: GroupInput): Promise<{ removed: boolean; notices: MergeNotice[] }> {
		return this.exclusive(async () => {
			const { repo, target } = await this.group(input);
			const notices: MergeNotice[] = [];
			let entries = this.prune(this.entries(), notices);
			const old = entries.find((entry) => entry.workId === workId && entry.repo === repo && entry.target === target);
			if (old) entries = this.wake(entries.filter((entry) => entry !== old), old, notices);
			this.save(entries);
			return { removed: Boolean(old), notices };
		});
	}

	/**
	 * Bug 765: the proof that a stopped work finished its part and waits, or null. Its phase alone proves nothing: works that hand their
	 * branch to a bundle never leave `preparing`. The proof is a refused claim, whose turn_free notice is still to come, or its last commit
	 * inside the branch of another work that has not merged yet. Both must be newer than `since`, the last instruction the work answers:
	 * an older one belongs to work it had finished before.
	 */
	async waitOf(workId: string, since: string): Promise<MergeWait | null> {
		const entries = this.entries().filter((entry) => this.deps.active(entry.workId));
		for (const mine of entries.filter((entry) => entry.workId === workId)) {
			if (mine.waiting && Date.parse(mine.phaseAt) > Date.parse(since)) {
				const { holder, ahead } = claimDecision(entries, mine);
				const first = holder ?? ahead[0];
				if (first) return { kind: "turn", title: first.title, target: mine.target };
			}
			for (const other of mergeOrder(this.others(entries, mine))) {
				if (await this.deps.carries(mine.repo, mine.target, other.branch, mine.branch, since)) return { kind: "bundle", title: other.title, target: mine.target };
			}
		}
		return null;
	}

	workEnded(): Promise<MergeNotice[]> {
		return this.exclusive(async () => {
			const notices: MergeNotice[] = [];
			const before = this.entries();
			const after = this.prune(before, notices);
			if (after.length !== before.length) this.save(after);
			return notices;
		});
	}

	status(): Promise<{ groups: QueueGroup[]; notices: MergeNotice[] }> {
		return this.exclusive(async () => {
			const notices: MergeNotice[] = [];
			const before = this.entries();
			const entries = this.prune(before, notices);
			if (entries.length !== before.length) this.save(entries);
			const keys = [...new Set(entries.map((entry) => JSON.stringify([entry.repo, entry.target])))];
			const groups = keys.map((key) => {
				const [repo, target] = JSON.parse(key) as [string, string];
				const order = mergeOrder(entries.filter((entry) => entry.repo === repo && entry.target === target));
				return { repo, target, holder: order.find((entry) => entry.phase === "merging")?.workId ?? null, order };
			});
			return { groups, notices };
		});
	}
}
