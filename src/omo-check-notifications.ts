import { omoCheckDaytime } from "./omo-check-policy.ts";
import type { Envelope } from "./protocol.ts";
import type { Decision, Store } from "./store.ts";

const PENDING_NOTICES = "omo-check.pending-notices";

function isRecord(data: unknown): data is Record<string, unknown> {
	return typeof data === "object" && data !== null && !Array.isArray(data);
}

function record(data: unknown): Record<string, unknown> | null {
	return isRecord(data) ? data : null;
}

/** Holds only scheduled verification action cards; ordinary notifications keep their existing path. */
export class OmoCheckNotifications {
	private pending: Envelope[];

	constructor(
		private readonly store: Store,
		private readonly publish: (event: Envelope) => void,
		private readonly clock: () => number = Date.now,
	) {
		this.pending = JSON.parse(store.getSetting(PENDING_NOTICES) ?? "[]");
	}

	private decision(data: unknown): Decision | null {
		const action = record(data);
		if (!action) return null;
		if (typeof action.decisionId === "string") return this.store.getDecision(action.decisionId);
		if (typeof action.scope === "string" && typeof action.actionId === "string") {
			return this.store.getDecisionByAlias(action.scope, action.actionId);
		}
		return null;
	}

	private scheduled(data: unknown): boolean {
		const action = record(data);
		if (!action) return false;
		const workId = this.decision(data)?.workId
			?? (typeof action.scope === "string" && action.scope.startsWith("work:") ? action.scope.slice(5) : null);
		return workId !== null && this.store.isOmoCheckWork(workId);
	}

	/** Pure visibility check also used for snapshots and historical replay. */
	visible(event: Pick<Envelope, "type" | "data">): boolean {
		return event.type !== "action.request" || omoCheckDaytime(this.clock()) || !this.scheduled(event.data);
	}

	allow(event: Envelope): boolean {
		if (this.visible(event)) return true;
		const action = record(event.data);
		const decisionId = this.decision(event.data)?.id;
		this.pending = this.pending.filter((held) => {
			if (decisionId) return this.decision(held.data)?.id !== decisionId;
			return record(held.data)?.actionId !== action?.actionId;
		});
		this.pending.push(event);
		this.save();
		return false;
	}

	filterApprovals<T>(approvals: readonly T[]): T[];
	filterApprovals(approvals: unknown): unknown;
	filterApprovals(approvals: unknown): unknown {
		return Array.isArray(approvals)
			? approvals.filter((data: unknown) => this.visible({ type: "action.request", data }))
			: approvals;
	}

	/** Expiry is not resolution: an expired native wait can still require an inbox resume. */
	private releasable(event: Envelope): Decision | null {
		const decision = this.decision(event.data);
		return decision && decision.bindingState !== "closed"
			&& (decision.status === "pending" || decision.status === "needs_review") ? decision : null;
	}

	/** The held cards whose request goes out now (tick), also one whose wait ended during the night. */
	due(): Decision[] {
		return omoCheckDaytime(this.clock()) ? this.pending.flatMap((event) => this.releasable(event) ?? []) : [];
	}

	tick(): void {
		if (!omoCheckDaytime(this.clock()) || this.pending.length === 0) return;
		const due = this.pending;
		for (const event of due) {
			if (this.releasable(event)) this.publish(event);
			// Retain an undelivered event if publication throws; replay keeps the original event/action IDs.
			this.pending = this.pending.filter((held) => held.id !== event.id);
			this.save();
		}
	}

	/** Only owners with a now-eligible scheduled report need the existing main-work wake path. */
	dueReportOwners(): string[] {
		const now = this.clock();
		if (!omoCheckDaytime(now)) return [];
		return this.store.listConversations()
			.filter((conv) => this.store.unreportedWorkUpdates(conv.id, now)
				.some((update) => this.store.isOmoCheckWork(update.workId)))
			.map((conv) => conv.id);
	}

	private save(): void {
		this.store.setSetting(PENDING_NOTICES, JSON.stringify(this.pending));
	}
}
