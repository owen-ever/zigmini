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

/** `holds`: whether an open dialog of the session keeps the retry back; by default every one does. */
export function idleProviderRetry(state: unknown, holds: (dialog: unknown) => boolean = () => true): ProviderRetry | null {
	if (!record(state) || state.isStreaming !== false || state.isCompacting !== false ||
		state.isBashRunning !== false || state.pendingMessageCount !== 0 || state.paused === true ||
		(state.pendingQuestions !== undefined && (!Array.isArray(state.pendingQuestions) || state.pendingQuestions.length !== 0)) ||
		(state.pendingDialogs !== undefined && (!Array.isArray(state.pendingDialogs) || state.pendingDialogs.some((dialog) => holds(dialog))))) return null;
	return providerRetry(state.lifecycle);
}

const MAX_DELAY_MS = 2_147_483_647;
const RETRY_BASE_MS = 500;
const RETRY_MAX_MS = 30_000;
type Scheduled = {
	readonly retry: ProviderRetry;
	deliver: (retry: ProviderRetry) => Promise<void>;
	timer?: ReturnType<typeof setTimeout>;
	inFlight: boolean;
	attempts: number;
	readonly arm: (delayMs: number) => void;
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
		if (!retry) return this.clear(id);
		const existing = this.scheduled.get(id);
		if (existing && sameProviderRetry(existing.retry, retry)) {
			existing.deliver = deliver;
			// A fresh observation after an unclaimed attempt delivers promptly instead of waiting out backoff.
			if (existing.attempts > 0 && !existing.inFlight && this.attempted.get(id) !== retry.runId) {
				existing.attempts = 0;
				existing.arm(Math.max(0, existing.retry.retryAtMs - this.clock()));
			}
			return;
		}
		this.clear(id);
		if (this.attempted.get(id) === retry.runId) return;
		const arm = (delayMs: number) => {
			if (this.scheduled.get(id) !== queued) return;
			clearTimeout(queued.timer);
			queued.timer = setTimeout(check, Math.min(Math.max(0, delayMs), MAX_DELAY_MS));
			queued.timer.unref?.();
		};
		const queued: Scheduled = { retry, deliver, inFlight: false, attempts: 0, arm };
		const check = () => {
			if (this.scheduled.get(id) !== queued || queued.inFlight) return;
			queued.timer = undefined;
			if (this.attempted.get(id) === retry.runId) return this.clear(id);
			const remaining = retry.retryAtMs - this.clock();
			if (remaining > 0) return arm(remaining);
			queued.inFlight = true;
			const deliver = queued.deliver;
			void deliver(retry).catch((error: unknown) => {
				console.error("provider_retry_delivery_failed", error instanceof Error ? error.name : "error");
			}).finally(() => {
				queued.inFlight = false;
				if (this.scheduled.get(id) !== queued) return;
				if (this.attempted.get(id) === retry.runId) return this.clear(id);
				// Only claimDispatch consumes a run; keep unclaimed attempts pending with bounded backoff.
				queued.attempts += 1;
				const backoff = Math.min(RETRY_BASE_MS * 2 ** Math.min(queued.attempts - 1, 6), RETRY_MAX_MS);
				arm(Math.max(retry.retryAtMs - this.clock(), backoff));
			});
		};
		this.scheduled.set(id, queued);
		this.changed(id, retry.retryAtMs);
		// A due offer is still an asynchronous wake, after the caller finished reconciling state.
		arm(retry.retryAtMs - this.clock());
	}

	clear(id: string): void {
		const queued = this.scheduled.get(id);
		if (!queued) return;
		clearTimeout(queued.timer);
		queued.timer = undefined;
		this.scheduled.delete(id);
		this.changed(id, null);
	}

	disconnect(): void {
		for (const id of [...this.scheduled.keys()]) this.clear(id);
	}

	cancel(id: string, runId?: string): void {
		const cancelled = runId ?? this.scheduled.get(id)?.retry.runId;
		if (cancelled) this.attempted.set(id, cancelled);
		this.clear(id);
	}
}
