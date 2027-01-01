import { isAbsolute, relative, resolve, sep } from "node:path";
import type { InstallKind } from "../../runtime/install-kind.ts";
import type { TrashResult } from "../trash.ts";
import type { ActResult, Candidate, Collector, Trigger, Verdict } from "../types.ts";

/**
 * Shared types, retention values and root checks of the six resource kinds of improvement 66 (src/gc.ts re-exports
 * them). `gcCollector` turns one kind's rule into a housekeeping collector: `find` lists what the rule finds now, kept
 * inside the kind's root and off protected folders; `judge` repeats what `find` recorded and reads nothing, because the
 * engine judges right after `find` and building the list again for each candidate took minutes (bug 896); `act` asks the
 * rule again for its one candidate, and only when the rule still finds it moves the path to the Trash through
 * `deps.remove` or sends SIGTERM to the pids the daemon has now.
 */

export const GC_KINDS = ["db-backup", "omo-version", "update-file", "temp-dir", "rpc-daemon", "agent-trash", "agent-file-trash", "agent-drafts"] as const;
export type GcKind = (typeof GC_KINDS)[number];
export const DAY_MS = 24 * 60 * 60 * 1000;
export const KEEP_BACKUPS = 10;
export const BACKUP_KEEP_MS = 30 * DAY_MS;
export const UPDATE_MIN_AGE_MS = 7 * DAY_MS;
export const TEMP_MIN_AGE_MS = 7 * DAY_MS;
export const AGENT_TRASH_MIN_AGE_MS = 30 * DAY_MS;

/** Never a candidate, whatever folder it is found in. */
const PROTECTED_SEGMENTS = [`${sep}.omo${sep}evidence`, `${sep}secrets`];

export interface GcCandidate {
	readonly id: string;
	readonly kind: GcKind;
	readonly target: string;
	readonly reason: string;
	readonly ageMs: number;
	readonly bytes: number | null;
	readonly pids?: readonly number[];
	/** Repositories elsewhere that register a worktree inside `target`; their registration is pruned once it moved. */
	readonly repos?: readonly string[];
}

export interface GcEntry { readonly name: string; readonly type: "file" | "dir" | "link" | "other"; readonly mtimeMs: number }
export interface RpcUnit { readonly version: string; readonly verdict: string; readonly pids: readonly number[]; readonly ageMs: number; readonly rssKb: number;
	/** Only of a daemon that gives no answer: the CPU time its engine used so far. */
	readonly engineCpuMs?: number }

export interface GcRoots {
	readonly kind: InstallKind;
	readonly home: string;
	readonly backups: string;
	readonly omo: string;
	readonly update: string;
	readonly tmp: string;
	readonly agents: string;
}

export type MaybeAsync<T> = T | Promise<T>;
export interface GitWork {
	/** Repositories outside `path` with a worktree inside it, or null when moving `path` away could lose git work (git-work.ts). */
	readonly registered: (path: string) => Promise<readonly string[] | null>;
	/** `git worktree prune`; false when git failed. */
	readonly prune: (repo: string) => Promise<boolean>;
}

export interface GcDeps {
	readonly now: () => number;
	/** omo version of the running package's compat.json; the next engine build starts from the stock folder omo/<version> (bug 722). */
	readonly pinnedOmo: string;
	/** Entries of a folder, or null when it cannot be read. */
	readonly list: (dir: string) => GcEntry[] | null;
	readonly size: (path: string) => MaybeAsync<number | null>;
	readonly readlink: (path: string) => string | null;
	readonly readText: (path: string) => string | null;
	/** Command lines of every process, or null when ps failed. */
	readonly commands: () => MaybeAsync<readonly string[] | null>;
	/** Names of the direct children of `dir` that a process uses: the child itself or anything below it is open. Null when lsof failed. */
	readonly openIn: (dir: string) => MaybeAsync<ReadonlySet<string> | null>;
	readonly rpcUnits: () => MaybeAsync<readonly RpcUnit[] | null>;
	/** Moves `path` away (throws on failure); the trash result, when returned, names the method used. */
	readonly remove: (path: string, kind: GcKind) => MaybeAsync<TrashResult | void>;
	readonly terminate: (pid: number) => void;
	readonly gitWork: GitWork;
}

export interface GcContext { readonly roots: GcRoots; readonly deps: GcDeps }

export function inside(root: string, path: string): boolean {
	const rel = relative(resolve(root), resolve(path));
	return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

function guarded(root: string, path: string): boolean {
	const full = resolve(path);
	return inside(root, full) && !PROTECTED_SEGMENTS.some((segment) => full.includes(segment));
}

/** Whether a rule weighs `target`: every entry, or just the one `only` names. */
export function asked(target: string, only: string | undefined): boolean {
	return only === undefined || target === only;
}

export function linkTarget(root: string, link: string, deps: Pick<GcDeps, "readlink">): string | null {
	const target = deps.readlink(link);
	if (target === null) return null;
	const name = relative(root, resolve(root, target));
	if (name === "" || name.startsWith("..") || name.includes(sep)) return null;
	return name;
}

export async function sized(found: readonly GcCandidate[], deps: GcDeps): Promise<GcCandidate[]> {
	const out: GcCandidate[] = [];
	for (const candidate of found) out.push(candidate.bytes === null ? { ...candidate, bytes: await deps.size(candidate.target) } : candidate);
	return out;
}

export function toCandidate(c: GcCandidate): Candidate {
	const out: Candidate = { id: c.id, collector: c.kind, target: c.target, reason: c.reason, ageMs: c.ageMs, bytes: c.bytes };
	if (c.pids !== undefined) out.details = { pids: [...c.pids] };
	return out;
}

export interface GcRule {
	readonly kind: GcKind;
	/** A checkout (this Mac's Docker gateway) cannot see host processes and folders, so only db-backup runs there. */
	readonly npmOnly: boolean;
	/** The folder every candidate path must stay inside; null for daemons, which are processes, not paths. */
	readonly root: ((roots: GcRoots) => string) | null;
	/**
	 * Every candidate now. With `only` (a candidate's target) the rule weighs just that entry: it still reads the listing its
	 * ranking needs, but does no work for the other entries.
	 */
	readonly candidates: (roots: GcRoots, deps: GcDeps, only?: string) => MaybeAsync<GcCandidate[]>;
}

export interface GcCollector extends Collector<GcContext> {
	/** Read only: the rule's candidates now (of `only`, when given), unsized, each path kept inside its root. */
	listed(ctx: GcContext, only?: string): Promise<GcCandidate[]>;
}

const TRIGGERS: readonly Trigger[] = ["start", "update_end", "web_open", "doctor"];

export function gcCollector(rule: GcRule): GcCollector {
	const daemon = rule.root === null;
	const listed = async ({ roots, deps }: GcContext, only?: string): Promise<GcCandidate[]> => {
		if (rule.npmOnly && roots.kind !== "npm") return [];
		const found = await rule.candidates(roots, deps, only);
		const root = rule.root;
		return root === null ? found : found.filter((c) => guarded(root(roots), c.target));
	};
	return {
		name: rule.kind,
		role: "gc",
		triggers: daemon ? [...TRIGGERS, "daemon_look"] : TRIGGERS,
		confirmation: daemon ? "auto" : "operator",
		reversibility: daemon ? "process_none" : "trash",
		listed,
		async find(ctx) {
			return (await sized(await listed(ctx), ctx.deps)).map(toCandidate);
		},
		async judge(c): Promise<Verdict> {
			const evidence: Record<string, unknown> = { rule: rule.kind, reason: c.reason, ageMs: c.ageMs };
			if (c.details?.pids !== undefined) evidence.pids = c.details.pids;
			return { kind: "act", why: "rule_holds", evidence };
		},
		async act(c, ctx): Promise<ActResult> {
			// The state may have changed since find: a process may have opened the folder, or a pid may belong to another process.
			const now = (await listed(ctx, c.target)).find((found) => found.id === c.id);
			if (now === undefined) return { ok: false, method: daemon ? "sigterm" : "trash", error: "kept:no_longer_a_candidate" };
			if (daemon) {
				for (const pid of now.pids!) ctx.deps.terminate(pid);
				return { ok: true, method: "sigterm" };
			}
			const moved = (await ctx.deps.remove(now.target, rule.kind)) ?? { ok: true, method: "trash" as const };
			for (const repo of now.repos ?? []) {
				if (!await ctx.deps.gitWork.prune(repo)) return { ok: false, method: "git_prune", error: "git_prune_failed" };
			}
			return moved;
		},
	};
}
