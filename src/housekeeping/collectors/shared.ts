import { isAbsolute, relative, resolve, sep } from "node:path";
import type { InstallKind } from "../../runtime/install-kind.ts";
import type { TrashResult } from "../trash.ts";
import type { ActResult, Candidate, Collector, Trigger, Verdict } from "../types.ts";

/**
 * Shared types, retention values and root checks of the six resource kinds of improvement 66 (src/gc.ts re-exports
 * them). `gcCollector` turns one kind's rule into a housekeeping collector: `find` lists what the rule finds now, kept
 * inside the kind's root and off protected folders; `judge` runs the rule again and acts only on a candidate it still
 * finds; `act` moves a path to the Trash through `deps.remove` or sends SIGTERM to a daemon's pids.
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
	/** Whether a process holds a file under `path`; null when lsof failed. */
	readonly openBy: (path: string) => MaybeAsync<boolean | null>;
	readonly rpcUnits: () => MaybeAsync<readonly RpcUnit[] | null>;
	/** Moves `path` away (throws on failure); the trash result, when returned, names the method used. */
	readonly remove: (path: string, kind: GcKind) => MaybeAsync<TrashResult | void>;
	readonly terminate: (pid: number) => void;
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
	readonly candidates: (roots: GcRoots, deps: GcDeps) => MaybeAsync<GcCandidate[]>;
}

export interface GcCollector extends Collector<GcContext> {
	/** Read only: the rule's candidates now, unsized, each path kept inside its root. */
	listed(ctx: GcContext): Promise<GcCandidate[]>;
}

const TRIGGERS: readonly Trigger[] = ["start", "update_end", "web_open", "doctor"];

export function gcCollector(rule: GcRule): GcCollector {
	const daemon = rule.root === null;
	const listed = async ({ roots, deps }: GcContext): Promise<GcCandidate[]> => {
		if (rule.npmOnly && roots.kind !== "npm") return [];
		const found = await rule.candidates(roots, deps);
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
		async judge(c, ctx): Promise<Verdict> {
			const now = (await listed(ctx)).find((found) => found.id === c.id);
			if (now === undefined) return { kind: "keep", why: "no_longer_a_candidate" };
			const evidence: Record<string, unknown> = { rule: rule.kind, reason: now.reason, ageMs: now.ageMs };
			if (now.pids !== undefined) evidence.pids = [...now.pids];
			return { kind: "act", why: "rule_holds", evidence };
		},
		async act(c, { deps }): Promise<ActResult> {
			if (daemon) {
				const pids = c.details?.pids;
				if (!Array.isArray(pids) || pids.length === 0) return { ok: false, method: "sigterm", error: "no_pids" };
				for (const pid of pids as number[]) deps.terminate(pid);
				return { ok: true, method: "sigterm" };
			}
			return (await deps.remove(c.target, rule.kind)) ?? { ok: true, method: "trash" };
		},
	};
}
