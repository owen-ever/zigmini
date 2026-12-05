/** The pinned engine's projection of a provider failure with no native wake owner. */
export type ProviderRetry = {
	readonly runId: string;
	readonly humanInputRevision: number;
	readonly retryAtMs: number;
};

export const PROVIDER_RETRY_RPC = "zgw.provider_retry";

export type ProviderRetryDisplay = number | "settling" | "started" | null;

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseProviderRetry(value: unknown): ProviderRetry | null {
	if (!record(value) || typeof value.runId !== "string" || !value.runId ||
		typeof value.humanInputRevision !== "number" || !Number.isSafeInteger(value.humanInputRevision) || value.humanInputRevision < 0 ||
		typeof value.retryAtMs !== "number" || !Number.isSafeInteger(value.retryAtMs) ||
		value.retryAtMs <= 0 || !Number.isFinite(new Date(value.retryAtMs).getTime())) return null;
	return { runId: value.runId, humanInputRevision: value.humanInputRevision, retryAtMs: value.retryAtMs };
}

export function providerRetry(value: unknown): ProviderRetry | null {
	if (!record(value) || value.persisted !== true || value.restoring === true || value.runPaused === true ||
		value.completion !== undefined || value.lastStop !== undefined ||
		(value.state !== "failed" && value.state !== "waiting_human") ||
		(value.holds !== undefined && (!Array.isArray(value.holds) || value.holds.length !== 0)) ||
		!record(value.failure) || value.failure.reason !== "provider_error" || !record(value.waitingOn)) return null;
	const { children, background, human } = value.waitingOn;
	// A blocked goal can still receive a work/child update. It is not a Stop or a pending answer.
	if (children !== 0 || !Array.isArray(background) || background.length !== 0 || !Array.isArray(human) ||
		human.some((wait) => !record(wait) || wait.kind !== "goal_blocked")) return null;
	return parseProviderRetry({ runId: value.runId, humanInputRevision: value.humanInputRevision, retryAtMs: value.failure.retryAtMs });
}

export function sameProviderRetry(left: ProviderRetry, right: ProviderRetry): boolean {
	return left.runId === right.runId && left.humanInputRevision === right.humanInputRevision && left.retryAtMs === right.retryAtMs;
}

export function idleProviderRetry(state: unknown): ProviderRetry | null {
	if (!record(state) || state.isStreaming !== false || state.isCompacting !== false ||
		state.isBashRunning !== false || state.pendingMessageCount !== 0 || state.paused === true ||
		(state.pendingQuestions !== undefined && (!Array.isArray(state.pendingQuestions) || state.pendingQuestions.length !== 0)) ||
		(state.pendingDialogs !== undefined && (!Array.isArray(state.pendingDialogs) || state.pendingDialogs.length !== 0))) return null;
	return providerRetry(state.lifecycle);
}

const MAX_DELAY_MS = 2_147_483_647;
type Scheduled = {
	readonly retry: ProviderRetry;
	timer?: ReturnType<typeof setTimeout>;
};

/** One deadline per bound session. The native delivery ID also fences lost replies and host reattachment. */
export class ProviderRetryQueue {
	private readonly scheduled = new Map<string, Scheduled>();
	private readonly attempted = new Map<string, string>();

	constructor(private readonly changed: (id: string, retryAtMs: number | null) => void, private readonly clock = Date.now) {}

	at(id: string): number | null { return this.scheduled.get(id)?.retry.retryAtMs ?? null; }

	current(id: string, retry: ProviderRetry): boolean { return this.scheduled.get(id)?.retry === retry; }

	/** Consume the current offer at the native send, not before asynchronous state checks. */
	claimDispatch(id: string, retry: ProviderRetry): boolean {
		if (!this.current(id, retry) || this.attempted.get(id) === retry.runId) return false;
		this.attempted.set(id, retry.runId);
		return true;
	}

	observe(id: string, retry: ProviderRetry | null, deliver: (retry: ProviderRetry) => Promise<void>): void {
		const existing = this.scheduled.get(id);
		if (!retry) return this.clear(id);
		if (existing && sameProviderRetry(existing.retry, retry)) return;
		this.clear(id);
		if (this.attempted.get(id) === retry.runId) return;
		const queued: Scheduled = { retry };
		this.scheduled.set(id, queued);
		this.changed(id, retry.retryAtMs);
		const check = () => {
			if (this.scheduled.get(id) !== queued) return;
			const remaining = retry.retryAtMs - this.clock();
			if (remaining > 0) {
				queued.timer = setTimeout(check, Math.min(remaining, MAX_DELAY_MS));
				queued.timer.unref?.();
				return;
			}
			void deliver(retry).catch((error: unknown) => {
				console.error("provider_retry_delivery_failed", error instanceof Error ? error.name : "error");
			}).finally(() => {
				if (this.scheduled.get(id) !== queued) return;
				this.attempted.set(id, retry.runId);
				this.clear(id);
			});
		};
		// A due offer is still an asynchronous wake, after the caller finished reconciling state.
		queued.timer = setTimeout(check, Math.min(Math.max(0, retry.retryAtMs - this.clock()), MAX_DELAY_MS));
		queued.timer.unref?.();
	}

	clear(id: string): void {
		const queued = this.scheduled.get(id);
		if (!queued) return;
		clearTimeout(queued.timer);
		this.scheduled.delete(id);
		this.changed(id, null);
	}

	disconnect(): void {
		for (const id of this.scheduled.keys()) this.clear(id);
	}

	cancel(id: string): void {
		const pending = this.scheduled.get(id);
		if (pending) this.attempted.set(id, pending.retry.runId);
		this.clear(id);
	}
}
