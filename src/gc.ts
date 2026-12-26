import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join, sep } from "node:path";
import type { InstallKind } from "./runtime/install-kind.ts";
import { GC_COLLECTORS } from "./housekeeping/registry.ts";
import { parseRpcUnits } from "./housekeeping/collectors/rpc-daemon.ts";
import { GC_KINDS, type GcCandidate, type GcDeps, type GcEntry, type GcKind, type GcRoots, sized, toCandidate } from "./housekeeping/collectors/shared.ts";
import { moveToTrash, type Trash } from "./housekeeping/trash.ts";

/**
 * Improvement 66 (plan Todo 24): the gateway's resource cleanup (GC). `findCandidates` only reads and lists; `clean`
 * acts only on the candidates the user picked (by id or by kind) and finds them again right before it acts.
 *
 * Since housekeeping todo 3 each kind is a collector in src/housekeeping/collectors/ (rule, root check, act); this module
 * keeps the old /api/gc surface on top of those collectors and re-exports their rules. `report` never acts; automatic
 * SIGTERM of old rpc daemons happens only in the housekeeping engine's scan.
 * A checkout (this Mac's Docker gateway) cannot see host processes and folders, so it lists DB backups only.
 * A rule input that cannot be read (current link, process list, lsof) makes its kind list nothing. Daemons get SIGTERM only.
 * Files and folders go to the macOS Trash (src/housekeeping/trash.ts), never deleted for good outside its checkout db-backup case.
 */

export { AGENT_TRASH_MIN_AGE_MS, BACKUP_KEEP_MS, DAY_MS, GC_KINDS, inside, KEEP_BACKUPS, linkTarget, TEMP_MIN_AGE_MS, UPDATE_MIN_AGE_MS } from "./housekeeping/collectors/shared.ts";
export type { GcCandidate, GcDeps, GcEntry, GcKind, GcRoots, RpcUnit } from "./housekeeping/collectors/shared.ts";
export { backupCandidates } from "./housekeeping/collectors/db-backup.ts";
export { omoCandidates } from "./housekeeping/collectors/omo-version.ts";
export { updateCandidates } from "./housekeeping/collectors/update-file.ts";
export { tempCandidates } from "./housekeeping/collectors/temp-dir.ts";
export { agentTrashCandidates, REASON_AGENT_TRASH } from "./housekeeping/collectors/agent-trash.ts";
export { daemonCandidates, parseRpcUnits, SilentDaemons } from "./housekeeping/collectors/rpc-daemon.ts";

export const GC_PATH = "/api/gc";
export const GC_CLEAN_PATH = "/api/gc/clean";

export interface GcReport { readonly kind: InstallKind; readonly total: number; readonly bytes: number; readonly counts: Readonly<Record<GcKind, number>>; readonly candidates: readonly GcCandidate[] }
export interface GcSelection { readonly ids: readonly string[]; readonly kinds: readonly GcKind[] }
export interface GcCleanResult { readonly cleaned: readonly GcCandidate[]; readonly failed: readonly { readonly id: string; readonly error: string }[]; readonly missing: readonly string[] }

/** Read-only: every candidate, each path kept strictly inside its own root. */
export async function findCandidates(roots: GcRoots, deps: GcDeps): Promise<GcCandidate[]> {
	const found: GcCandidate[] = [];
	for (const collector of GC_COLLECTORS) found.push(...await collector.listed({ roots, deps }));
	return sized(found, deps);
}

export async function report(roots: GcRoots, deps: GcDeps): Promise<GcReport> {
	const candidates = await findCandidates(roots, deps);
	const counts = Object.fromEntries(GC_KINDS.map((kind) => [kind, candidates.filter((c) => c.kind === kind).length])) as Record<GcKind, number>;
	return { kind: roots.kind, total: candidates.length, bytes: candidates.reduce((sum, c) => sum + (c.bytes ?? 0), 0), counts, candidates };
}

/** The body of POST /api/gc/clean: `{ ids?: string[], kinds?: GcKind[] }` with at least one entry. */
export function parseSelection(body: unknown): GcSelection | null {
	if (typeof body !== "object" || body === null) return null;
	const { ids = [], kinds = [] } = body as { ids?: unknown; kinds?: unknown };
	if (!Array.isArray(ids) || !Array.isArray(kinds)) return null;
	if (!ids.every((id) => typeof id === "string")) return null;
	if (!kinds.every((kind) => (GC_KINDS as readonly unknown[]).includes(kind))) return null;
	if (ids.length + kinds.length === 0) return null;
	return { ids: ids as string[], kinds: kinds as GcKind[] };
}

/** Cleans only the picked candidates, as found now; an id that is no longer a candidate is reported missing. */
export async function clean(roots: GcRoots, deps: GcDeps, selection: GcSelection): Promise<GcCleanResult> {
	const candidates = await findCandidates(roots, deps);
	const picked = candidates.filter((c) => selection.ids.includes(c.id) || selection.kinds.includes(c.kind));
	const missing = selection.ids.filter((id) => !candidates.some((c) => c.id === id));
	const cleaned: GcCandidate[] = [];
	const failed: { id: string; error: string }[] = [];
	for (const candidate of picked) {
		try {
			const collector = GC_COLLECTORS.find((c) => c.name === candidate.kind)!;
			const done = await collector.act(toCandidate(candidate), { roots, deps });
			if (done.ok) cleaned.push(candidate);
			else failed.push({ id: candidate.id, error: done.error ?? "act_failed" });
		} catch (error) {
			failed.push({ id: candidate.id, error: error instanceof Error ? error.message : String(error) });
		}
	}
	return { cleaned, failed, missing };
}

function entryType(path: string): GcEntry | null {
	try {
		const stat = lstatSync(path);
		const type = stat.isSymbolicLink() ? "link" : stat.isDirectory() ? "dir" : stat.isFile() ? "file" : "other";
		return { name: path.slice(path.lastIndexOf(sep) + 1), type, mtimeMs: stat.mtimeMs };
	} catch {
		return null;
	}
}

async function output(command: string[], env?: Record<string, string>): Promise<{ code: number; out: string }> {
	const child = Bun.spawn(command, { stdout: "pipe", stderr: "ignore", env, windowsHide: true });
	const out = await new Response(child.stdout).text();
	return { code: await child.exited, out };
}

/**
 * Real file system and process access. `rpcEnv` is the environment of the `rpc-host-gc.ts` child, so it reads the same
 * home as the caller; `packageRoot` is where host/omo-bridge/rpc-host-gc.ts is; `trash` moves a removed path away (tests
 * inject one that stays inside their temp root).
 */
export function systemGcDeps(packageRoot: string, rpcEnv: Record<string, string | undefined>, trash: Trash = moveToTrash): GcDeps {
	return {
		now: Date.now,
		pinnedOmo: (JSON.parse(readFileSync(join(packageRoot, "src/engine/compat.json"), "utf8")) as { omo: string }).omo,
		list: (dir) => {
			try {
				return readdirSync(dir).map((name) => entryType(join(dir, name))).filter((entry) => entry !== null);
			} catch {
				return null;
			}
		},
		size: async (path) => {
			const du = await output(["du", "-sk", path]);
			const kb = Number(du.out.split("\t")[0]);
			return du.code === 0 && Number.isFinite(kb) ? kb * 1024 : null;
		},
		readlink: (path) => {
			try {
				return readlinkSync(path);
			} catch {
				return null;
			}
		},
		readText: (path) => {
			try {
				return readFileSync(path, "utf8");
			} catch {
				return null;
			}
		},
		commands: async () => {
			const ps = await output(["ps", "-axww", "-o", "command="]);
			return ps.code === 0 ? ps.out.split("\n").filter((line) => line !== "") : null;
		},
		openBy: async (path) => {
			// lsof exits 1 with no output when nothing holds a file under the folder.
			const lsof = await output(["lsof", "-t", "+D", path]);
			if (lsof.out.trim() !== "") return true;
			return lsof.code === 1 ? false : null;
		},
		rpcUnits: async () => {
			const env = Object.fromEntries(Object.entries(rpcEnv).filter((pair): pair is [string, string] => pair[1] !== undefined));
			const run = await output([process.execPath, join(packageRoot, "host/omo-bridge/rpc-host-gc.ts"), "list", "--json"], env);
			return run.code === 0 ? parseRpcUnits(run.out) : null;
		},
		remove: async (path, kind) => {
			const moved = await trash(path, kind);
			if (!moved.ok) throw new Error(moved.error ?? "trash_failed");
			return moved;
		},
		terminate: (pid) => process.kill(pid, "SIGTERM"),
	};
}
