import type { WorkStatus } from "../../store.ts";
import type { ReconcileConfirmReason, ReconcileReason } from "../reconcile/work.ts";
import type { Candidate, Collector } from "../types.ts";

/**
 * One reconcile verdict the WorkRouter currently holds (src/work.ts): a work it closed from evidence, or an unfinished work
 * whose confirm alert waits for main. Kept in the router's memory only; the work rows and alerts are the durable record.
 */
export interface ReconcileItem {
	readonly workId: string;
	readonly title: string;
	readonly kind: "close" | "confirm";
	readonly reason: ReconcileReason | ReconcileConfirmReason;
	readonly status: WorkStatus;
	readonly commandId: string;
	readonly commandSeq: number;
	readonly evidence: Record<string, unknown>;
	readonly at: string;
}

export interface ReconcileWorkDeps {
	/** Read through the WorkRouter (in-process); never the database from another process. */
	items(): readonly ReconcileItem[];
}

export function reconcileWorkId(item: Pick<ReconcileItem, "reason" | "commandId">): string {
	return `reconcile:${item.reason}:${item.commandId}`;
}

/**
 * Role A (상태 정리) in the housekeeping list. The engine never writes work rows: closure and alerts happen in the
 * WorkRouter, and a confirm is answered by main (cancel or a new instruct). An operator pick therefore returns
 * `confirm_through_main` from the engine (confirmation operator_via_main) and `act` changes nothing.
 */
export const reconcileWork: Collector<ReconcileWorkDeps> = {
	name: "reconcile-work",
	role: "reconcile",
	triggers: ["work_event", "start", "web_open"],
	confirmation: "operator_via_main",
	reversibility: "state_reopen",
	async find(deps) {
		return deps.items().map((item): Candidate => ({
			id: reconcileWorkId(item), collector: "reconcile-work", target: item.workId, reason: item.reason, ageMs: null, bytes: null,
			details: { kind: item.kind, workId: item.workId, title: item.title, status: item.status, commandSeq: item.commandSeq, at: item.at },
		}));
	},
	async judge(candidate, deps) {
		const item = deps.items().find((i) => reconcileWorkId(i) === candidate.id);
		if (!item) return { kind: "keep", why: "no_longer_current" };
		return { kind: "act", why: item.reason, evidence: item.evidence };
	},
	async act() {
		return { ok: false, method: "state", error: "confirm_through_main" };
	},
};
