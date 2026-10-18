export const GIB = 1024 ** 3;
export const NORMAL_PRESSURE = 1;
export const CRITICAL_PRESSURE = 4;
export const MIN_AVAILABLE_BYTES = 2 * GIB;
export const MAX_TREE_MEMORY_RATIO = 0.6;
export const MAX_SWAP_GROWTH_BYTES = GIB;
export const SAMPLE_INTERVAL_MS = 60_000;
export const VIOLATION_SAMPLES = 3;
export const SHORT_OVERLAP_MS = 60 * 60_000;
export const LONG_OVERLAP_MS = 6 * SHORT_OVERLAP_MS;
export const RESOURCE_GRACE_MS = 15 * 60_000;
export const CRITICAL_GRACE_MS = 5 * 60_000;

export interface ResourceSample {
	readonly pressureLevel: number;
	readonly availableBytes: number;
	readonly memBytes: number;
	readonly swapUsedBytes: number;
	readonly activeTreeRss: number;
	readonly newTreeRss: number | null;
}

export interface OverlapState {
	readonly start: number;
	readonly deadline: number;
	readonly initialSwapUsedBytes: number;
	readonly resourceViolations: number;
	readonly criticalViolations: number;
}

export type InitialOverlap =
	| { readonly allowed: false; readonly reason: "critical_pressure" | "insufficient_available_memory" }
	| { readonly allowed: true; readonly reason: "sufficient_resources" | "limited_resources"; readonly state: OverlapState };

/** All times are milliseconds. The caller supplies one observation every SAMPLE_INTERVAL_MS. */
export function initialOverlap(sample: ResourceSample, now: number): InitialOverlap {
	if (sample.pressureLevel === CRITICAL_PRESSURE) return { allowed: false, reason: "critical_pressure" };
	if (sample.availableBytes < MIN_AVAILABLE_BYTES) return { allowed: false, reason: "insufficient_available_memory" };
	const sufficient = sample.pressureLevel === NORMAL_PRESSURE &&
		sample.availableBytes >= sample.activeTreeRss + MIN_AVAILABLE_BYTES;
	return {
		allowed: true,
		reason: sufficient ? "sufficient_resources" : "limited_resources",
		state: {
			start: now,
			deadline: now + (sufficient ? LONG_OVERLAP_MS : SHORT_OVERLAP_MS),
			initialSwapUsedBytes: sample.swapUsedBytes,
			resourceViolations: 0,
			criticalViolations: 0,
		},
	};
}

export interface Observation {
	readonly state: OverlapState;
	/** Non-null only when the deadline changes; suitable for a caller notification. */
	readonly reason: "critical_pressure" | "resource_limits" | null;
}

export function observe(state: OverlapState, sample: ResourceSample, now: number): Observation {
	const violated = sample.pressureLevel !== NORMAL_PRESSURE ||
		sample.activeTreeRss + (sample.newTreeRss ?? 0) > sample.memBytes * MAX_TREE_MEMORY_RATIO ||
		sample.swapUsedBytes - state.initialSwapUsedBytes > MAX_SWAP_GROWTH_BYTES;
	const resourceViolations = violated ? state.resourceViolations + 1 : 0;
	const criticalViolations = sample.pressureLevel === CRITICAL_PRESSURE ? state.criticalViolations + 1 : 0;
	let deadline = state.deadline;
	let reason: Observation["reason"] = null;
	if (resourceViolations >= VIOLATION_SAMPLES) {
		deadline = Math.min(deadline, Math.max(state.start + SHORT_OVERLAP_MS, now + RESOURCE_GRACE_MS));
		if (deadline < state.deadline) reason = "resource_limits";
	}
	if (criticalViolations >= VIOLATION_SAMPLES) {
		const criticalDeadline = Math.min(deadline, now + CRITICAL_GRACE_MS);
		if (criticalDeadline < deadline) reason = "critical_pressure";
		deadline = criticalDeadline;
	}
	return { state: { ...state, deadline, resourceViolations, criticalViolations }, reason };
}
