import { CACHE_WARM_INPUT, CACHE_WARM_RPC, CACHE_WARM_SOURCE, CACHE_WARM_TEXT, hiddenAfter, PROMPT_CACHE_EVENT } from "../../src/cache-warm.ts";
import { loadEngineCacheTtl } from "../../src/engine/index.ts";

// Only the SDK surface this extension uses; omo supplies it at runtime.
interface Model {
	readonly api: string;
	readonly provider: string;
	readonly id: string;
	readonly compat?: { readonly cacheControlFormat?: string };
}
interface Message { readonly role: string; readonly customType?: string; readonly stopReason?: string }
interface Context {
	readonly model?: Model;
	isIdle(): boolean;
	hasPendingMessages(): boolean;
	isCompacting?(): boolean;
	engineTurnsHeld?(): boolean;
}
export interface CacheSdk {
	resolvePromptCacheTtlSeconds(model: Model): number | undefined;
	supportsAnthropicCacheWarming(model: Model): boolean;
}
export interface CacheWarmApi {
	readonly rpc: { handle(name: string, handler: (data: unknown) => unknown): void; emit(name: string, data: unknown): void };
	readonly events: { on(name: string, handler: (data: unknown) => void): () => void; emit(name: string, data: unknown): void };
	on(event: "session_start" | "agent_start" | "agent_settled", handler: (event: unknown, ctx: Context) => void): void;
	on(event: "agent_end", handler: (event: { messages: readonly Message[]; aborted?: boolean; willRetry?: boolean }, ctx: Context) => void): void;
	on(event: "message_start", handler: (event: { message: Message }) => void): void;
	on(event: "model_select", handler: (event: { model: Model; previousModel?: Model }) => void): void;
	on(event: "session_compact", handler: () => void): void;
	on(event: "tool_call", handler: () => unknown): void;
	sendMessage(message: { customType: string; content: string; display: boolean }, options: { triggerTurn: boolean }): void;
}

const GUESS_SECONDS = 300;

/** The lifetime the provider promises (ms); null when the engine knows none or only assumes its usual five minutes. */
export function promisedLifetime(model: Model | undefined, sdk: CacheSdk): number | null {
	const seconds = model && sdk.resolvePromptCacheTtlSeconds(model);
	if (!model || seconds === undefined) return null;
	// Any server can sit behind these protocols, also one without a cache.
	if (model.api === "openai-completions" && model.compat?.cacheControlFormat !== "anthropic") return null;
	if (model.api === "anthropic-messages" && !sdk.supportsAnthropicCacheWarming(model)) return null;
	// Earlier OpenAI models and proxies: "5 to 10 minutes" of a best effort. The later ones report 30 minutes or more.
	if (/^(?:openai|azure-openai)-(?:codex-)?responses$/.test(model.api) && seconds <= GUESS_SECONDS) return null;
	return seconds * 1000;
}

/**
 * Work 0f5a41be: tells the gateway when main's answer ended and how long its prompt cache lives, and starts the hidden turn that keeps it.
 *
 * The engine's goal goes on at once after a turn the owner did not start. So during the hidden turn a wake source is live, which makes the
 * goal arm a timer instead, and a hold stops that timer until main has a real turn: the goal is then where it was before.
 */
export default function cacheWarm(pi: CacheWarmApi, loadSdk: () => Promise<CacheSdk> = () => loadEngineCacheTtl<CacheSdk>(), now: () => number = Date.now): void {
	let session: Context | undefined;
	/** The hidden input was sent and its run did not start yet. */
	let sent = false;
	let hidden = false;
	/** The goal's armed timer, and who holds it besides this part. */
	let timer: { readonly kind: string; readonly dueAtMs?: number } | undefined;
	const holders = new Set<string>();
	let sourceLive = false;
	let held = false;
	/** The goal wakes main by itself later, so it needs no hold. */
	let goalAwake = false;
	/** A goal timer waited when this part took the hold, so it goes on when no work runs any more. */
	let goalWaited = false;

	const setSource = (live: boolean) => {
		if (live === sourceLive) return;
		sourceLive = live;
		pi.events.emit("wake_source_state", { source: CACHE_WARM_SOURCE, activeCount: live ? 1 : 0 });
	};
	const setHold = (active: boolean) => {
		if (active === held) return;
		held = active;
		pi.events.emit("continuation_hold_state", { source: CACHE_WARM_SOURCE, active });
	};
	const quietGoal = () => {
		if (goalAwake) return;
		setHold(true);
		setSource(true);
	};
	const freeGoal = () => {
		setSource(false);
		setHold(false);
	};
	/** Read when the session opens: a file that is loaded while a turn ends puts that end off, and what comes then meets a turn that still runs. */
	const table = (async () => loadSdk())();
	// A failure is told where a lifetime is asked for.
	table.catch(() => {});
	/** Grows with everything that is told or looked up, so a lifetime found late is not told after something newer. */
	let latest = 0;
	const report = (ok: boolean, lifetimeMs: number | null, at = now()) => {
		latest++;
		pi.rpc.emit(PROMPT_CACHE_EVENT, { version: 1, at, ok, lifetimeMs });
	};

	pi.events.on("goal_continuation_timer_state", (data) => {
		const state = data as { armed: boolean; kind: string; dueAtMs?: number };
		timer = state.armed ? state : undefined;
	});
	pi.events.on("continuation_hold_state", (data) => {
		const { source, active } = data as { source: string; active: boolean };
		if (source === CACHE_WARM_SOURCE) return;
		if (active) holders.add(source); else holders.delete(source);
	});
	pi.on("session_start", (_event, ctx) => {
		// The goal cleared its holds and sources before this. Another part may have held it again since, so `holders` stays.
		session = ctx;
		sent = hidden = sourceLive = held = false;
	});
	pi.on("agent_start", () => {
		// The engine's own retry inside a turn starts it again.
		hidden ||= sent;
		sent = false;
		if (!hidden) freeGoal();
	});
	pi.on("message_start", ({ message }) => {
		const next = hiddenAfter(hidden, message);
		if (next === hidden) return;
		hidden = next;
		if (hidden) quietGoal(); else freeGoal();
	});
	// The engine stops after a batch in which every call is refused this way, so a disobedient answer costs no second model call.
	pi.on("tool_call", () => hidden ? { block: true, reason: "cache_keep_alive_turn", terminate: true } : undefined);
	pi.on("agent_end", (event, ctx) => {
		if (event.willRetry) return;
		const last = event.messages.filter((message) => message.role === "assistant").at(-1);
		if (event.aborted || last === undefined || last.stopReason === "error" || last.stopReason === "aborted") {
			report(false, null);
			return;
		}
		// Not awaited: the engine settles the turn only after this handler. A message that came meanwhile lost what its input had set up.
		const { model } = ctx;
		const at = now();
		const asked = ++latest;
		void (async () => promisedLifetime(model, await table))().catch((error: unknown) => {
			console.error("prompt cache lifetime unknown:", error);
			return null;
		}).then((lifetimeMs) => { if (asked === latest) report(true, lifetimeMs, at); });
	});
	pi.on("agent_settled", (_event, ctx) => {
		// The engine may run this after the next run started; that run's own end does it then.
		if (!hidden || !ctx.isIdle()) return;
		hidden = false;
		setSource(false);
	});
	// Another model, or a summary in place of the conversation: the cached prefix is not read again.
	pi.on("model_select", ({ model, previousModel }) => {
		if (previousModel && (previousModel.provider !== model.provider || previousModel.id !== model.id)) report(true, null);
	});
	pi.on("session_compact", () => report(true, null));
	pi.rpc.handle(CACHE_WARM_RPC, (data) => {
		const { endsAt, release } = (data ?? {}) as { endsAt?: unknown; release?: unknown };
		if (release === true) {
			if (goalWaited && !sent && !hidden) setHold(false);
			return { released: true };
		}
		if (typeof endsAt !== "number") throw new Error("invalid_cache_warm");
		const ctx = session;
		if (!ctx || sent || !ctx.isIdle() || ctx.hasPendingMessages() || ctx.isCompacting?.() || ctx.engineTurnsHeld?.()) return { outcome: "busy" };
		goalAwake = timer !== undefined && holders.size === 0 && !held;
		// The goal's own wake keeps the cache, and after a provider limit the account must not be asked before that time.
		if (goalAwake && (timer?.kind === "providerRetry" || (timer?.dueAtMs ?? 0) <= endsAt)) return { outcome: "goal" };
		if (!held) goalWaited = timer !== undefined;
		// No await between the checks and the message: an input that came meanwhile owns the session.
		sent = true;
		quietGoal();
		pi.sendMessage({ customType: CACHE_WARM_INPUT, content: CACHE_WARM_TEXT, display: false }, { triggerTurn: true });
		return { outcome: "started" };
	});
}
