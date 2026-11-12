import { GC_CLEAN_PATH, GC_PATH, type GcCandidate, type GcCleanResult, type GcKind, type GcReport, parseSelection as parseGcSelection } from "../gc.ts";
import type { InstallKind } from "../runtime/install-kind.ts";
import { AUDIT_TAIL_DEFAULT, AUDIT_TAIL_MAX, type AuditLine } from "./audit.ts";
import { GC_KINDS } from "./collectors/shared.ts";
import type { CleanResult, CollectorReport, Housekeeping, Selection } from "./engine.ts";
import type { Candidate, Confirmation, Reversibility, Role, Trigger, Verdict } from "./types.ts";

/**
 * Housekeeping todo 5: the web-port API of the engine and the /api/gc adapters kept for one released version (N-1).
 * GET /api/housekeeping runs `scan("web_open")` (`?trigger=doctor` runs `scan("doctor")`) and returns the latest result of
 * every collector by role; POST /api/housekeeping/clean acts only on the picked ids/collectors (operator).
 */

export const HOUSEKEEPING_PATH = "/api/housekeeping";
export const HOUSEKEEPING_CLEAN_PATH = "/api/housekeeping/clean";
export const HOUSEKEEPING_AUDIT_PATH = "/api/housekeeping/audit";

export interface CandidateView extends Candidate { readonly verdict: Verdict; readonly confirmation: Confirmation; readonly reversibility: Reversibility }
export interface KeptView { readonly id: string; readonly collector: string; readonly target: string; readonly why: string; readonly bytes: number | null; readonly reversibility: Reversibility }
export interface CollectorView { readonly name: string; readonly confirmation: Confirmation; readonly reversibility: Reversibility; readonly scannedAt: string | null; readonly trigger: Trigger | null; readonly error: string | null }
/** `candidates` are the open act/confirm verdicts (already acted items are left out); `kept` shows what a rule keeps, with why. */
export interface RoleView {
	readonly total: number;
	readonly bytes: number;
	readonly counts: Readonly<Record<string, number>>;
	readonly candidates: readonly CandidateView[];
	readonly kept: readonly KeptView[];
	readonly collectors: readonly CollectorView[];
}
export interface HousekeepingReport { readonly kind: InstallKind; readonly roles: Readonly<Record<Role, RoleView>> }

function roleView(reports: readonly CollectorReport[]): RoleView {
	const candidates: CandidateView[] = [];
	const kept: KeptView[] = [];
	const counts: Record<string, number> = {};
	for (const r of reports) {
		let open = 0;
		for (const item of r.items) {
			if (item.result !== undefined) continue;
			const c = item.candidate;
			if (item.verdict.kind === "keep") {
				kept.push({ id: c.id, collector: c.collector, target: c.target, why: item.verdict.why, bytes: c.bytes, reversibility: r.reversibility });
				continue;
			}
			open += 1;
			candidates.push({ ...c, verdict: item.verdict, confirmation: r.confirmation, reversibility: r.reversibility });
		}
		counts[r.name] = open;
	}
	return {
		total: candidates.length,
		bytes: candidates.reduce((sum, c) => sum + (c.bytes ?? 0), 0),
		counts, candidates, kept,
		collectors: reports.map((r) => ({ name: r.name, confirmation: r.confirmation, reversibility: r.reversibility, scannedAt: r.scannedAt, trigger: r.trigger, error: r.error })),
	};
}

export function view(kind: InstallKind, reports: readonly CollectorReport[]): HousekeepingReport {
	return { kind, roles: { reconcile: roleView(reports.filter((r) => r.role === "reconcile")), gc: roleView(reports.filter((r) => r.role === "gc")) } };
}

function oldCandidate(c: Candidate): GcCandidate {
	const pids = c.details?.pids;
	return { id: c.id, kind: c.collector as GcKind, target: c.target, reason: c.reason, ageMs: c.ageMs ?? 0, bytes: c.bytes, ...(Array.isArray(pids) ? { pids: pids as number[] } : {}) };
}

/** The old GcReport: the six kinds of improvement 66 only, built from the gc role. */
export function gcView(report: HousekeepingReport): GcReport {
	const candidates = report.roles.gc.candidates.filter((c) => (GC_KINDS as readonly string[]).includes(c.collector)).map(oldCandidate);
	const counts = Object.fromEntries(GC_KINDS.map((kind) => [kind, candidates.filter((c) => c.kind === kind).length])) as Record<GcKind, number>;
	return { kind: report.kind, total: candidates.length, bytes: candidates.reduce((sum, c) => sum + (c.bytes ?? 0), 0), counts, candidates };
}

/** The old GcCleanResult; a picked candidate a rule now keeps is reported failed with `kept:<why>`. */
export function gcCleanResult(result: CleanResult): GcCleanResult {
	return {
		cleaned: result.cleaned.map(oldCandidate),
		failed: [...result.failed, ...result.kept.map((k) => ({ id: k.id, error: `kept:${k.why}` }))],
		missing: result.missing,
	};
}

export type SelectionError = "selection_required" | "unknown_collector";

/** The body of POST /api/housekeeping/clean: `{ ids?: string[], collectors?: string[] }` with at least one entry. */
export function parseSelection(body: unknown, collectors: readonly string[]): Selection | SelectionError {
	if (typeof body !== "object" || body === null || Array.isArray(body)) return "selection_required";
	const { ids = [], collectors: names = [] } = body as { ids?: unknown; collectors?: unknown };
	if (!Array.isArray(ids) || !Array.isArray(names)) return "selection_required";
	if (!ids.every((id) => typeof id === "string") || !names.every((name) => typeof name === "string")) return "selection_required";
	if (ids.length + names.length === 0) return "selection_required";
	if (!names.every((name) => collectors.includes(name))) return "unknown_collector";
	return { ids: ids as string[], collectors: names as string[] };
}

/**
 * Runs scans and cleans one at a time, in call order, so two triggers never run collectors at once (no timers: a promise
 * chain). A scan asked for while a scan of the same trigger is still queued joins that queued scan.
 */
export function serialize(housekeeping: Housekeeping): Housekeeping {
	let tail: Promise<unknown> = Promise.resolve();
	const queued = new Map<Trigger, Promise<CollectorReport[]>>();
	const run = <T>(task: () => Promise<T>): Promise<T> => {
		const next = tail.then(task, task);
		tail = next.catch(() => undefined);
		return next;
	};
	return {
		scan(trigger) {
			const waiting = queued.get(trigger);
			if (waiting !== undefined) return waiting;
			const next = run(() => {
				queued.delete(trigger);
				return housekeeping.scan(trigger);
			});
			queued.set(trigger, next);
			return next;
		},
		clean: (selection, actor) => run(() => housekeeping.clean(selection, actor)),
		report: () => housekeeping.report(),
	};
}

export interface HousekeepingApi {
	readonly housekeeping: Housekeeping;
	readonly kind: InstallKind;
	readonly audit: { tail(limit?: number): AuditLine[] };
	readonly collectors: readonly string[];
}

const bad = (error: string) => Response.json({ error }, { status: 400 });

export async function handleHousekeeping(req: Request, api: HousekeepingApi): Promise<Response | null> {
	const url = new URL(req.url);
	const { housekeeping, kind } = api;
	if (url.pathname === HOUSEKEEPING_PATH && req.method === "GET") {
		const asked = url.searchParams.get("trigger");
		if (asked !== null && asked !== "doctor") return bad("bad_trigger");
		await housekeeping.scan(asked === "doctor" ? "doctor" : "web_open");
		return Response.json(view(kind, housekeeping.report()));
	}
	if (url.pathname === HOUSEKEEPING_CLEAN_PATH && req.method === "POST") {
		const selection = parseSelection(await req.json().catch(() => null), api.collectors);
		if (typeof selection === "string") return bad(selection);
		return Response.json(await housekeeping.clean(selection, "operator"));
	}
	if (url.pathname === HOUSEKEEPING_AUDIT_PATH && req.method === "GET") {
		const asked = url.searchParams.get("limit");
		if (asked !== null && !/^[1-9]\d*$/.test(asked)) return bad("bad_limit");
		const limit = asked === null ? AUDIT_TAIL_DEFAULT : Math.min(Number(asked), AUDIT_TAIL_MAX);
		return Response.json({ lines: api.audit.tail(limit) });
	}
	if (url.pathname === GC_PATH && req.method === "GET") {
		await housekeeping.scan("web_open");
		return Response.json(gcView(view(kind, housekeeping.report())));
	}
	if (url.pathname === GC_CLEAN_PATH && req.method === "POST") {
		const selection = parseGcSelection(await req.json().catch(() => null));
		if (selection === null) return bad("selection_required");
		return Response.json(gcCleanResult(await housekeeping.clean({ ids: selection.ids, collectors: selection.kinds }, "operator")));
	}
	return null;
}
