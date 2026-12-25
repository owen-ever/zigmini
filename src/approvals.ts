import { say, type Text } from "./server-text.ts";

/** Improvement 253: the cancel reason the web and app show on a dialog whose deadline passed. */
export const DIALOG_TIMEOUT_REASON: Text = { en: "Cancelled automatically because the deadline passed.", ko: "기한이 지나 자동으로 취소했습니다." };

export type DialogMethod = "select" | "confirm" | "input" | "editor";

export interface DialogRequest {
	actionId: string;
	scope: string;
	conv: string;
	targetSessionPath: string;
	sourceRequestId: string;
	legacyActionIds: readonly string[];
	method: DialogMethod;
	permission: boolean;
	title: string;
	detail: string;
	options: string[];
	/** Bug 812: the call that raised this dialog does not wait for it, so it stays open when the turn ends (main's git security card). */
	outlivesTurn?: true;
	createdAt: number;
	deadlineAt: number;
}

export type DialogAnswer = { kind: "value"; value: string } | { kind: "confirm"; confirmed: boolean } | { kind: "cancel"; reason: string | null };

export interface DialogResolution {
	actionId: string;
	answer: DialogAnswer;
	by: "user" | "timeout" | "cancelled";
}

type Resolver = (resolution: DialogResolution) => void;

export function scopedActionId(scope: string, sourceRequestId: string): string {
	return `${scope}::${sourceRequestId}`;
}

export class DialogGate {
	private readonly pending = new Map<string, { request: DialogRequest; resolve: Resolver; timer: ReturnType<typeof setTimeout> }>();

	constructor(private readonly timeoutMs: number) {}

	open(request: Omit<DialogRequest, "createdAt" | "deadlineAt">, onResolved: Resolver): DialogRequest {
		const existing = this.pending.get(request.actionId);
		if (existing) return existing.request;
		const createdAt = Date.now();
		const full: DialogRequest = { ...request, createdAt, deadlineAt: createdAt + this.timeoutMs };
		const timer = setTimeout(() => {
			this.settle({ actionId: full.actionId, answer: { kind: "cancel", reason: say(DIALOG_TIMEOUT_REASON) }, by: "timeout" });
		}, this.timeoutMs);
		this.pending.set(full.actionId, { request: full, resolve: onResolved, timer });
		return full;
	}

	answer(actionId: string, answer: DialogAnswer): boolean {
		const resolvedId = this.resolveActionId(actionId);
		if (!resolvedId) return false;
		const entry = this.pending.get(resolvedId);
		if (!entry) return false;
		if (answer.kind === "value" && entry.request.method === "select" && !entry.request.options.includes(answer.value)) return false;
		return this.settle({ actionId: resolvedId, answer, by: "user" });
	}

	cancel(actionId: string, reason: string): boolean {
		const resolvedId = this.resolveActionId(actionId);
		return resolvedId ? this.settle({ actionId: resolvedId, answer: { kind: "cancel", reason }, by: "cancelled" }) : false;
	}

	/** Compatibility helper for callers that still intentionally operate on a display conversation. */
	cancelConversation(conv: string, reason: string): void {
		for (const entry of [...this.pending.values()]) {
			if (entry.request.conv === conv) this.cancel(entry.request.actionId, reason);
		}
	}

	cancelScope(scope: string, reason: string): void {
		for (const entry of [...this.pending.values()]) {
			if (entry.request.scope === scope) this.cancel(entry.request.actionId, reason);
		}
	}

	/** The turn's calls ended: every dialog one of them waited on ends. */
	endTurn(scope: string, reason: string): void {
		for (const request of this.listScope(scope)) if (!request.outlivesTurn) this.cancel(request.actionId, reason);
	}

	get(actionId: string): DialogRequest | null {
		const resolvedId = this.resolveActionId(actionId);
		return resolvedId ? (this.pending.get(resolvedId)?.request ?? null) : null;
	}

	getExact(actionId: string): DialogRequest | null {
		return this.pending.get(actionId)?.request ?? null;
	}

	findLegacy(actionId: string): DialogRequest[] {
		return [...this.pending.values()].map((entry) => entry.request).filter((request) => request.legacyActionIds.includes(actionId));
	}

	list(conv?: string): DialogRequest[] {
		return [...this.pending.values()].map((e) => e.request).filter((r) => conv === undefined || r.conv === conv);
	}

	listScope(scope: string): DialogRequest[] {
		return [...this.pending.values()].map((e) => e.request).filter((r) => r.scope === scope);
	}

	private resolveActionId(actionId: string): string | null {
		if (this.pending.has(actionId)) return actionId;
		const matches = [...this.pending.values()].filter((entry) => entry.request.legacyActionIds.includes(actionId));
		return matches.length === 1 ? matches[0]?.request.actionId ?? null : null;
	}

	private settle(resolution: DialogResolution): boolean {
		const entry = this.pending.get(resolution.actionId);
		if (!entry) return false;
		this.pending.delete(resolution.actionId);
		clearTimeout(entry.timer);
		entry.resolve(resolution);
		return true;
	}
}
