import type { Verdict } from "./work-watch.ts";

/**
 * Work 0f5a41be: main's prompt cache ends when main does not use its model for some time, and the next turn then pays for the whole
 * conversation again. While a work runs, the gateway wakes main once just before that end. The gateway keeps the time, because the engine
 * unloads an idle session. The turn is hidden: its answer reaches no chat, notification or handoff.
 */
/** The bridge tells the end of each answer with it. */
export const PROMPT_CACHE_EVENT = "zgw.prompt_cache";
export const CACHE_WARM_RPC = "zgw.cache_warm";
/** The hidden input. The name does not begin with "zgw.", which marks the input of a work or of the gateway. */
export const CACHE_WARM_INPUT = "zigmini.cache-warm";
/** The name of the wake source and hold in the engine that keep the goal from going on after the hidden turn. */
export const CACHE_WARM_SOURCE = "zigmini-cache-warm";
export const CACHE_WARM_TEXT = "Keep-alive of the gateway: nothing happened and nobody asks for anything. Do not call a tool and do not continue any task. Answer with exactly: ok";

/** Options of the gateway process; only a test sets one (test/fixtures/watch-short-gateway.ts). */
export const DEFAULT_CACHE_WARM: { readonly lifetimeMs?: number } = {};

export interface PromptCache {
	/** When main's last answer ended (ms). */
	readonly at: number;
	/** Null when the engine only guesses the lifetime or knows none. */
	readonly lifetimeMs: number | null;
	/** Main was woken for this answer's cache, so it is not woken again before the next answer. */
	readonly tried: boolean;
	/** A hidden turn goes on. Stored, because its answer must stay hidden after a restart of the gateway too. */
	readonly hidden: boolean;
}

const MINUTE = 60_000;

/** A tenth of a lifetime up to five minutes (30 seconds of five minutes), a sixth of a longer one, ten minutes at most (as for an hour). */
export function cacheMargin(lifetimeMs: number): number {
	return Math.min(10 * MINUTE, lifetimeMs / (lifetimeMs > 5 * MINUTE ? 6 : 10));
}

/** When main is due and when its cache ends; null when it must not be woken for this cache (any more). */
export function cacheWarmPlan(cache: PromptCache | null, now: number, lifetimeMs = cache?.lifetimeMs ?? null): { readonly dueAt: number; readonly endsAt: number } | null {
	if (cache === null || cache.tried || lifetimeMs === null) return null;
	const endsAt = cache.at + lifetimeMs;
	// After a sleep of the computer the cache can be gone: the turn would then write it again for nothing.
	if (now >= endsAt) return null;
	return { dueAt: endsAt - cacheMargin(lifetimeMs), endsAt };
}

/** Whether a work goes on by itself: it runs, or waits for its own sub-tasks or commands. Its next instruction, a person's answer and another work do not count. */
export function workRuns({ state, waitingFor }: Pick<Verdict, "state" | "waitingFor">): boolean {
	return state === "running" || (state === "waiting" && waitingFor !== "instruction" && waitingFor !== "work");
}

/** The bridge's message; null for anything else. `cache` is null when the answer failed. */
export function promptCacheReport(value: unknown): { readonly cache: PromptCache | null } | null {
	if (typeof value !== "object" || value === null) return null;
	const { version, at, ok, lifetimeMs } = value as Readonly<Record<string, unknown>>;
	if (version !== 1 || typeof at !== "number" || !Number.isFinite(at) || typeof ok !== "boolean") return null;
	const known = typeof lifetimeMs === "number" && Number.isFinite(lifetimeMs) && lifetimeMs > 0;
	return { cache: ok ? { at, lifetimeMs: known ? lifetimeMs : null, tried: false, hidden: false } : null };
}

/** Whether the turn is a hidden one after this message: another input that joins it makes the rest of it an ordinary turn. */
export function hiddenAfter(hidden: boolean, message: { readonly role?: string; readonly customType?: string } | undefined): boolean {
	return message?.role === "user" || message?.role === "custom" ? message.customType === CACHE_WARM_INPUT : hidden;
}
