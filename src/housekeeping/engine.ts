import type { AuditActor, AuditLine, AuditSink } from "./audit.ts";
import type { ActResult, BoundCollector, Candidate, Confirmation, Reversibility, Role, Trigger, Verdict } from "./types.ts";

/** An act that threw has no method. */
export type ActOutcome = ActResult | { ok: false; method: null; error: string };
export interface ScanItem { candidate: Candidate; verdict: Verdict; result?: ActOutcome }
export interface CollectorReport {
	name: string;
	role: Role;
	confirmation: Confirmation;
	reversibility: Reversibility;
	scannedAt: string | null;
	trigger: Trigger | null;
	items: ScanItem[];
	error: string | null;
}
export interface Selection { ids?: readonly string[]; collectors?: readonly string[] }
export interface CleanResult {
	cleaned: Candidate[];
	failed: { id: string; error: string }[];
	kept: { id: string; why: string }[];
	missing: string[];
}
export interface Housekeeping {
	scan(trigger: Trigger): Promise<CollectorReport[]>;
	/** Actor "auto" is the scheduled clean of improvement 683 (src/housekeeping/auto-clean.ts); like an operator pick it never acts on an operator_via_main collector. */
	clean(selection: Selection, actor: AuditActor): Promise<CleanResult>;
	report(): CollectorReport[];
}

/** An act that found its item no longer picked by the rule answers ok:false with this prefix and the reason. */
const KEPT = "kept:";

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export function createHousekeeping(options: { collectors: readonly BoundCollector[]; audit: AuditSink; now: () => number }): Housekeeping {
	const { collectors, audit, now } = options;
	const seen = new Set<string>();
	for (const c of collectors) {
		if (seen.has(c.name)) throw new Error(`duplicate_collector:${c.name}`);
		seen.add(c.name);
	}
	const latest = new Map<string, CollectorReport>();
	// The last keep reason written to the audit log per item of an auditKeeps collector (improvement 470).
	const keptWhy = new Map<string, Map<string, string>>();
	const at = () => new Date(now()).toISOString();

	const empty = (c: BoundCollector): CollectorReport => ({ name: c.name, role: c.role, confirmation: c.confirmation, reversibility: c.reversibility, scannedAt: null, trigger: null, items: [], error: null });

	/** find + judge; a throw yields no items and one audit error line. */
	async function survey(c: BoundCollector, trigger: Trigger | null, actor: AuditActor): Promise<{ items: ScanItem[]; error: string | null }> {
		try {
			const items: ScanItem[] = [];
			for (const candidate of await c.find()) items.push({ candidate, verdict: await c.judge(candidate) });
			return { items, error: null };
		} catch (error) {
			const text = message(error);
			audit.append({ at: at(), trigger, actor, collector: c.name, id: null, target: null, verdict: "error", evidence: null, method: null, ok: false, error: text });
			return { items: [], error: text };
		}
	}

	/** Acts on an `act` verdict and writes exactly one audit line, whatever the outcome. */
	async function perform(c: BoundCollector, item: ScanItem & { verdict: { kind: "act" } }, trigger: Trigger | null, actor: AuditActor): Promise<ActOutcome> {
		let result: ActOutcome;
		try {
			result = await c.act(item.candidate);
		} catch (error) {
			result = { ok: false, method: null, error: message(error) };
		}
		const line: AuditLine = { at: at(), trigger, actor, collector: c.name, id: item.candidate.id, target: item.candidate.target, verdict: "act", evidence: item.verdict.evidence, method: result.method, ok: result.ok };
		if (result.error !== undefined) line.error = result.error;
		audit.append(line);
		return result;
	}

	/** One keep line per item whose reason changed since the last line; an item that left the keep list is forgotten. */
	function auditKeeps(c: BoundCollector, items: readonly ScanItem[], trigger: Trigger): void {
		const before = keptWhy.get(c.name) ?? new Map<string, string>();
		const after = new Map<string, string>();
		for (const { candidate, verdict } of items) {
			if (verdict.kind !== "keep") continue;
			after.set(candidate.id, verdict.why);
			if (before.get(candidate.id) === verdict.why) continue;
			audit.append({ at: at(), trigger, actor: "auto", collector: c.name, id: candidate.id, target: candidate.target, verdict: "keep",
				evidence: { why: verdict.why, ...candidate.details }, method: null, ok: true });
		}
		keptWhy.set(c.name, after);
	}

	return {
		async scan(trigger) {
			const out: CollectorReport[] = [];
			for (const c of collectors) {
				if (!c.triggers.includes(trigger)) continue;
				const { items, error } = await survey(c, trigger, "auto");
				if (c.auditKeeps === true && error === null) auditKeeps(c, items, trigger);
				if (c.confirmation === "auto") {
					for (const item of items) {
						if (item.verdict.kind !== "act") continue;
						item.result = await perform(c, item as ScanItem & { verdict: { kind: "act" } }, trigger, "auto");
					}
				}
				const entry: CollectorReport = { ...empty(c), scannedAt: at(), trigger, items, error };
				latest.set(c.name, entry);
				out.push(entry);
			}
			return out;
		},

		async clean(selection, actor) {
			const ids = selection.ids ?? [];
			const names = selection.collectors ?? [];
			const result: CleanResult = { cleaned: [], failed: [], kept: [], missing: [] };
			const found = new Set<string>();
			for (const c of collectors) {
				const { items } = await survey(c, null, actor);
				for (const item of items) {
					if (!ids.includes(item.candidate.id) && !names.includes(c.name)) continue;
					found.add(item.candidate.id);
					if (item.verdict.kind !== "act") {
						result.kept.push({ id: item.candidate.id, why: item.verdict.why });
						continue;
					}
					if (c.confirmation === "operator_via_main" && actor !== "reconcile") {
						const error = "confirm_through_main";
						audit.append({ at: at(), trigger: null, actor, collector: c.name, id: item.candidate.id, target: item.candidate.target, verdict: "act", evidence: item.verdict.evidence, method: null, ok: false, error });
						result.failed.push({ id: item.candidate.id, error });
						continue;
					}
					const done = await perform(c, item as ScanItem & { verdict: { kind: "act" } }, null, actor);
					if (done.ok) result.cleaned.push(item.candidate);
					else if (done.error?.startsWith(KEPT)) result.kept.push({ id: item.candidate.id, why: done.error.slice(KEPT.length) });
					else result.failed.push({ id: item.candidate.id, error: done.error ?? "act_failed" });
				}
			}
			result.missing = ids.filter((id) => !found.has(id));
			return result;
		},

		report() {
			return collectors.map((c) => latest.get(c.name) ?? empty(c));
		},
	};
}
