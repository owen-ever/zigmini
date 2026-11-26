import type { TurnStats } from "./protocol.ts";

/** Sent by the gateway's own extension (host/omo-bridge/turn-stats.ts). The engine tps's `zgw.turn_*` events are ignored (bug 457). */
export const TURN_STARTED_EVENT = "zgw.gateway_turn_started";
export const TURN_STATS_EVENT = "zgw.gateway_turn_stats";

export interface NativeTurnStats {
	readonly version: 1;
	readonly turnId: string;
	readonly finalMessageTimestamp: number;
	readonly finalMessageIndex: number;
	readonly stats: TurnStats;
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function turnId(value: unknown): string | null {
	return typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ? value : null;
}

export function messageTimestamp(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** Parse the engine boundary once. Unknown fields never reach stored/client data. */
export function nativeTurnStats(value: unknown): NativeTurnStats | null {
	if (!record(value) || value.version !== 1) return null;
	const id = turnId(value.turnId);
	if (!id || !messageTimestamp(value.finalMessageTimestamp) || !record(value.stats)) return null;
	if (typeof value.finalMessageIndex !== "number" || !Number.isSafeInteger(value.finalMessageIndex) || value.finalMessageIndex <= 0) return null;
	const { tokensPerSecond, modelDurationMs, cacheHitPercent } = value.stats;
	if (tokensPerSecond !== undefined &&
		(typeof tokensPerSecond !== "number" || !Number.isFinite(tokensPerSecond) || tokensPerSecond <= 0)) return null;
	if (modelDurationMs !== undefined &&
		(typeof modelDurationMs !== "number" || !Number.isFinite(modelDurationMs) || modelDurationMs <= 0)) return null;
	if (cacheHitPercent !== undefined &&
		(typeof cacheHitPercent !== "number" || !Number.isFinite(cacheHitPercent) || cacheHitPercent < 0 || cacheHitPercent > 100)) return null;
	if (tokensPerSecond === undefined && modelDurationMs === undefined && cacheHitPercent === undefined) return null;
	return {
		version: 1, turnId: id, finalMessageTimestamp: value.finalMessageTimestamp, finalMessageIndex: value.finalMessageIndex,
		stats: {
			...(tokensPerSecond === undefined ? {} : { tokensPerSecond }),
			...(modelDurationMs === undefined ? {} : { modelDurationMs }),
			...(cacheHitPercent === undefined ? {} : { cacheHitPercent }),
		},
	};
}

export function nativeTurnStarted(value: unknown): string | null {
	return record(value) && value.version === 1 ? turnId(value.turnId) : null;
}
