import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { InstallKind } from "./runtime/install-kind.ts";
import { agentTrashTimestamp } from "./agent/files.ts";
import { say, type Text } from "./server-text.ts";
import { moveToTrash, type Trash } from "./housekeeping/trash.ts";

/**
 * Improvement 66 (plan Todo 24): the gateway's resource cleanup (GC). `findCandidates` only reads and lists; `clean`
 * acts only on the candidates the user picked (by id or by kind) and finds them again right before it acts.
 *
 * Kinds and rules (a candidate must meet every rule of its kind):
 *   db-backup    `*.sqlite` file in the backups folder, not among the newest KEEP_BACKUPS and older than BACKUP_KEEP_MS.
 *   omo-version  folder in omo/ that is not the target of omo/current, not the previous engine, and no process runs from it.
 *   update-file  `*.log` or `request*.json` file in <home>/update/, older than UPDATE_MIN_AGE_MS.
 *   temp-dir     `zgw-*` or `zigmini-*` folder in $TMPDIR, older than TEMP_MIN_AGE_MS, named by no process, opened by none.
 *   rpc-daemon   old-version RPC host daemon that `rpc-host-gc.ts list --json` judges "stop" (rule of bug 62).
 *   agent-trash agent folders in agents/.trash, older than AGENT_TRASH_MIN_AGE_MS by name timestamp or mtime.
 * A checkout (this Mac's Docker gateway) cannot see host processes and folders, so it lists DB backups only.
 * A rule input that cannot be read (current link, process list, lsof) makes its kind list nothing. Daemons get SIGTERM only.
 * Files and folders go to the macOS Trash (src/housekeeping/trash.ts), never deleted for good outside its checkout db-backup case.
 * Work cards, worktrees and Docker are not part of this (the open decisions of improvement 66).
 */

export const GC_KINDS = ["db-backup", "omo-version", "update-file", "temp-dir", "rpc-daemon", "agent-trash"] as const;
export type GcKind = (typeof GC_KINDS)[number];
export const DAY_MS = 24 * 60 * 60 * 1000;
export const KEEP_BACKUPS = 10;
export const BACKUP_KEEP_MS = 30 * DAY_MS;
export const UPDATE_MIN_AGE_MS = 7 * DAY_MS;
export const TEMP_MIN_AGE_MS = 7 * DAY_MS;
export const AGENT_TRASH_MIN_AGE_MS = 30 * DAY_MS;
export const GC_PATH = "/api/gc";
export const GC_CLEAN_PATH = "/api/gc/clean";

const REASON_BACKUP: Text = { en: "Outside the newest {keep} and older than {days} days", ko: "최근 {keep}개 밖이고 {days}일 지남" };
const REASON_OMO: Text = { en: "Not the current ({current}) or previous version, and no process is running from it", ko: "현재({current})·직전 버전이 아니고 실행 중인 프로세스 없음" };
const REASON_UPDATE: Text = { en: "Update log or request file older than {days} days", ko: "{days}일 지난 업데이트 로그·요청 파일" };
const REASON_TEMP: Text = { en: "Older than {days} days and no process uses it", ko: "{days}일 지났고 쓰는 프로세스 없음" };
const REASON_DAEMON: Text = { en: "RPC host daemon of an earlier version, no parent, no connected client", ko: "이전 버전 RPC 호스트 데몬, 부모 없음, 연결된 클라이언트 없음" };
export const REASON_AGENT_TRASH: Text = { en: "Archived agent folder older than {days} days", ko: "{days}일 지난 에이전트 보관 폴더" };

const TEMP_NAME = /^(?:zgw-|zigmini-)/;
const UPDATE_NAME = /^(?:.+\.log|request.*\.json)$/;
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
export interface RpcUnit { readonly version: string; readonly verdict: string; readonly pids: readonly number[]; readonly ageMs: number; readonly rssKb: number }

export interface GcRoots {
	readonly kind: InstallKind;
	readonly home: string;
	readonly backups: string;
	readonly omo: string;
	readonly update: string;
	readonly tmp: string;
	readonly agents: string;
}

type MaybeAsync<T> = T | Promise<T>;
export interface GcDeps {
	readonly now: () => number;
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
	readonly remove: (path: string, kind: GcKind) => MaybeAsync<void>;
	readonly terminate: (pid: number) => void;
}

export interface GcReport { readonly kind: InstallKind; readonly total: number; readonly bytes: number; readonly counts: Readonly<Record<GcKind, number>>; readonly candidates: readonly GcCandidate[] }
export interface GcSelection { readonly ids: readonly string[]; readonly kinds: readonly GcKind[] }
export interface GcCleanResult { readonly cleaned: readonly GcCandidate[]; readonly failed: readonly { readonly id: string; readonly error: string }[]; readonly missing: readonly string[] }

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

export function backupCandidates(roots: GcRoots, deps: GcDeps): GcCandidate[] {
	const entries = deps.list(roots.backups);
	if (entries === null) return [];
	const backups = entries.filter((entry) => entry.type === "file" && entry.name.endsWith(".sqlite")).sort((a, b) => b.mtimeMs - a.mtimeMs);
	const now = deps.now();
	const out: GcCandidate[] = [];
	for (const [index, entry] of backups.entries()) {
		const ageMs = now - entry.mtimeMs;
		if (index < KEEP_BACKUPS) continue;
		if (ageMs <= BACKUP_KEEP_MS) continue;
		const target = join(roots.backups, entry.name);
		out.push({ id: `db-backup:${target}`, kind: "db-backup", target, reason: say(REASON_BACKUP, { keep: KEEP_BACKUPS, days: BACKUP_KEEP_MS / DAY_MS }), ageMs, bytes: null });
	}
	return out;
}

export async function omoCandidates(roots: GcRoots, deps: GcDeps): Promise<GcCandidate[]> {
	const current = linkTarget(roots.omo, join(roots.omo, "current"), deps);
	if (current === null) return [];
	const entries = deps.list(roots.omo);
	if (entries === null) return [];
	const folders = entries.filter((entry) => entry.type === "dir" && !entry.name.startsWith(".") && entry.name !== "current");
	const recorded = deps.readText(join(roots.update, "prev-engine"))?.trim() ?? "";
	// The previous engine is what an update rollback relinks (Todo 23). Without a record, the newest other folder stands in.
	const others = folders.filter((entry) => entry.name !== current).sort((a, b) => b.mtimeMs - a.mtimeMs);
	const previous = recorded !== "" ? recorded : others[0]?.name ?? null;
	const commands = await deps.commands();
	if (commands === null) return [];
	const now = deps.now();
	const out: GcCandidate[] = [];
	for (const entry of others) {
		if (entry.name === previous) continue;
		const target = join(roots.omo, entry.name);
		if (commands.some((command) => command.includes(`${target}${sep}`))) continue;
		out.push({ id: `omo-version:${target}`, kind: "omo-version", target, reason: say(REASON_OMO, { current }), ageMs: now - entry.mtimeMs, bytes: null });
	}
	return out;
}

export function updateCandidates(roots: GcRoots, deps: GcDeps): GcCandidate[] {
	const entries = deps.list(roots.update);
	if (entries === null) return [];
	const now = deps.now();
	const out: GcCandidate[] = [];
	for (const entry of entries) {
		if (entry.type !== "file" || !UPDATE_NAME.test(entry.name)) continue;
		const ageMs = now - entry.mtimeMs;
		if (ageMs <= UPDATE_MIN_AGE_MS) continue;
		const target = join(roots.update, entry.name);
		out.push({ id: `update-file:${target}`, kind: "update-file", target, reason: say(REASON_UPDATE, { days: UPDATE_MIN_AGE_MS / DAY_MS }), ageMs, bytes: null });
	}
	return out;
}

export async function tempCandidates(roots: GcRoots, deps: GcDeps): Promise<GcCandidate[]> {
	const entries = deps.list(roots.tmp);
	if (entries === null) return [];
	const now = deps.now();
	const old = entries.filter((entry) => entry.type === "dir" && TEMP_NAME.test(entry.name) && now - entry.mtimeMs > TEMP_MIN_AGE_MS);
	if (old.length === 0) return [];
	const commands = await deps.commands();
	if (commands === null) return [];
	const out: GcCandidate[] = [];
	for (const entry of old) {
		const target = join(roots.tmp, entry.name);
		if (commands.some((command) => command.includes(target))) continue;
		if (await deps.openBy(target) !== false) continue;
		out.push({ id: `temp-dir:${target}`, kind: "temp-dir", target, reason: say(REASON_TEMP, { days: TEMP_MIN_AGE_MS / DAY_MS }), ageMs: now - entry.mtimeMs, bytes: null });
	}
	return out;
}

export async function daemonCandidates(deps: GcDeps): Promise<GcCandidate[]> {
	const units = await deps.rpcUnits();
	if (units === null) return [];
	return units.filter((unit) => unit.verdict === "stop" && unit.pids.length > 0).map((unit) => ({
		id: `rpc-daemon:${unit.version}:${unit.pids[0]}`, kind: "rpc-daemon" as const, target: `${unit.version} pid ${unit.pids.join(",")}`,
		reason: say(REASON_DAEMON), ageMs: unit.ageMs, bytes: unit.rssKb * 1024, pids: unit.pids,
	}));
}

export function agentTrashCandidates(roots: GcRoots, deps: GcDeps): GcCandidate[] {
	const trash = join(roots.agents, ".trash");
	const entries = deps.list(trash);
	if (entries === null) return [];
	const now = deps.now();
	const out: GcCandidate[] = [];
	for (const entry of entries) {
		if (entry.type !== "dir") continue;
		const namedAt = agentTrashTimestamp(entry.name);
		if (namedAt !== null && !Number.isFinite(namedAt)) continue;
		const ageMs = now - (namedAt ?? entry.mtimeMs);
		if (ageMs <= AGENT_TRASH_MIN_AGE_MS) continue;
		const target = join(trash, entry.name);
		out.push({ id: `agent-trash:${target}`, kind: "agent-trash", target, reason: say(REASON_AGENT_TRASH, { days: AGENT_TRASH_MIN_AGE_MS / DAY_MS }), ageMs, bytes: null });
	}
	return out;
}

/** Read-only: every candidate, each path kept strictly inside its own root. */
export async function findCandidates(roots: GcRoots, deps: GcDeps): Promise<GcCandidate[]> {
	const found: GcCandidate[] = [];
	found.push(...backupCandidates(roots, deps).filter((c) => guarded(roots.backups, c.target)));
	if (roots.kind === "npm") {
		found.push(...agentTrashCandidates(roots, deps).filter((c) => guarded(join(roots.agents, ".trash"), c.target)));
		found.push(...(await omoCandidates(roots, deps)).filter((c) => guarded(roots.omo, c.target)));
		found.push(...updateCandidates(roots, deps).filter((c) => guarded(roots.update, c.target)));
		found.push(...(await tempCandidates(roots, deps)).filter((c) => guarded(roots.tmp, c.target)));
		found.push(...await daemonCandidates(deps));
	}
	const sized: GcCandidate[] = [];
	for (const candidate of found) sized.push(candidate.bytes === null ? { ...candidate, bytes: await deps.size(candidate.target) } : candidate);
	return sized;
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
			if (candidate.kind === "rpc-daemon") for (const pid of candidate.pids ?? []) deps.terminate(pid);
			else await deps.remove(candidate.target, candidate.kind);
			cleaned.push(candidate);
		} catch (error) {
			failed.push({ id: candidate.id, error: error instanceof Error ? error.message : String(error) });
		}
	}
	return { cleaned, failed, missing };
}

/** `rpc-host-gc.ts list --json` output; any malformed entry makes the whole list unreadable (null). */
export function parseRpcUnits(text: string): RpcUnit[] | null {
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return null;
	}
	if (!Array.isArray(body)) return null;
	const units: RpcUnit[] = [];
	for (const item of body as Record<string, unknown>[]) {
		const { version, verdict, pids, ageMs, rssKb } = item ?? {};
		if (typeof version !== "string" || typeof verdict !== "string" || typeof ageMs !== "number" || typeof rssKb !== "number") return null;
		if (!Array.isArray(pids) || !pids.every((pid) => Number.isInteger(pid) && pid > 1)) return null;
		units.push({ version, verdict, pids, ageMs, rssKb });
	}
	return units;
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
	const child = Bun.spawn(command, { stdout: "pipe", stderr: "ignore", env });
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
		},
		terminate: (pid) => process.kill(pid, "SIGTERM"),
	};
}
