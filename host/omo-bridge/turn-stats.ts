import { TURN_STARTED_EVENT, TURN_STATS_EVENT } from "../../src/turn-stats.ts";

/**
 * Completed-turn statistics (improvement 183), sent by the gateway's own extension (bug 457).
 *
 * The engine loads its `tps` default extension from a shim in the agent folder. The shared folder ~/.omo/agent can
 * hold a shim another install wrote, which the RPC host keeps and which loads a `tps` with no gateway events. The
 * bridge therefore loads this file itself with `-e`, so the measurement does not depend on that shim. The events
 * have their own names: a `tps` that still sends the older `zgw.turn_*` events cannot add a second row.
 *
 * The measurement is the one the patched engine `tps` made: streamed output over first-to-last delta time
 * (senpi#3393), model time summed over assistant messages, and a cache hit only when every usage field is known.
 */

// Only the SDK surface this extension uses; omo supplies it at runtime.
interface Usage {
	readonly input?: number;
	readonly output?: number;
	readonly cacheRead?: number;
	readonly cacheWrite?: number;
	readonly reasoning?: number;
}
interface Message {
	readonly role?: string;
	readonly timestamp?: unknown;
	readonly stopReason?: string;
	readonly usage?: Usage;
	readonly content?: readonly { readonly type: string }[];
}
interface Event {
	readonly message?: Message;
	readonly messages?: readonly Message[];
	readonly assistantMessageEvent?: { readonly type: string };
	readonly aborted?: boolean;
	readonly willRetry?: boolean;
	readonly abortSource?: string;
}
interface Context {
	readonly mode: string;
	readonly signal?: { readonly aborted: boolean };
}
interface ExtensionApi {
	on(name: "agent_start" | "message_start" | "message_update" | "message_end" | "agent_end", handler: (event: Event, ctx: Context) => void): void;
	readonly rpc: { emit(name: string, data: unknown): void };
}

/** Below this much streamed generation time a rate is mostly timer noise (senpi#3393). */
const MIN_GENERATION_MS = 500;
const STREAMED_DELTA_TYPES = new Set(["text_delta", "thinking_delta", "toolcall_delta"]);

/** Output made before the first delta (hidden or unstreamed reasoning) is timed from the message start. */
function reasonedBeforeFirstDelta(message: Message, thinkingStreamed: boolean): boolean {
	if ((message.usage?.reasoning ?? 0) > 0) return true;
	if (thinkingStreamed) return false;
	return message.content?.some((block) => block.type === "thinking") ?? false;
}

function isAssistant(message: Message | undefined): message is Message {
	return typeof message === "object" && message !== null && message.role === "assistant";
}

function newRun() {
	return { completed: [] as Message[], activeStart: null as number | null, assistantMs: 0, generationMs: 0, streamedOutput: 0 };
}

function newStream(messageStart: number | null = null) {
	return { messageStart, firstDelta: null as number | null, lastDelta: null as number | null, thinkingStreamed: false };
}

function known(value: number | undefined): value is number {
	return Number.isFinite(value) && (value as number) >= 0;
}

export default function turnStats(pi: ExtensionApi, clock: () => number = () => performance.now(),
	newTurnId: () => string = () => crypto.randomUUID()): void {
	let turnId: string | null = null;
	let run = newRun();
	let stream = newStream();

	const finishActive = () => {
		if (run.activeStart === null) return;
		const elapsed = clock() - run.activeStart;
		if (elapsed > 0) run.assistantMs += elapsed;
		run.activeStart = null;
	};

	pi.on("agent_start", (_event, ctx) => {
		run = newRun();
		stream = newStream();
		turnId = ctx.mode === "rpc" ? newTurnId() : null;
		if (turnId !== null) pi.rpc.emit(TURN_STARTED_EVENT, { version: 1, turnId });
	});
	pi.on("message_start", (event) => {
		if (!isAssistant(event.message)) return;
		finishActive();
		run.activeStart = clock();
		stream = newStream(run.activeStart);
	});
	pi.on("message_update", (event) => {
		const type = event.assistantMessageEvent?.type;
		if (!isAssistant(event.message) || type === undefined || !STREAMED_DELTA_TYPES.has(type)) return;
		const now = clock();
		if (type === "thinking_delta") stream.thinkingStreamed = true;
		stream.firstDelta ??= now;
		stream.lastDelta = now;
	});
	pi.on("message_end", (event) => {
		const message = event.message;
		if (!isAssistant(message)) return;
		finishActive();
		run.completed.push(message);
		const output = message.usage?.output ?? 0;
		const { messageStart, firstDelta, lastDelta, thinkingStreamed } = stream;
		const windowStart = reasonedBeforeFirstDelta(message, thinkingStreamed) ? messageStart : firstDelta;
		// An aborted or failed message suppresses the whole row in agent_end, so only the output decides here.
		if (output > 0 && windowStart !== null && lastDelta !== null && lastDelta > windowStart) {
			run.generationMs += lastDelta - windowStart;
			run.streamedOutput += output;
		}
		stream = newStream();
	});
	pi.on("agent_end", (event, ctx) => {
		finishActive();
		const ended = turnId;
		const { completed: messages, assistantMs: elapsed, generationMs: measuredMs, streamedOutput: measuredOutput } = run;
		turnId = null;
		const final = messages.at(-1);
		if (ended === null || event.aborted || event.willRetry || event.abortSource || ctx.signal?.aborted || final === undefined) return;
		if (final.stopReason !== "stop" && final.stopReason !== "length") return;
		if (!Number.isInteger(final.timestamp) || (final.timestamp as number) <= 0) return;
		if ((event.messages ?? []).filter(isAssistant).at(-1)?.timestamp !== final.timestamp) return;
		if (messages.some((message) => message.stopReason === "error" || message.stopReason === "aborted")) return;
		if (!messages.some((message) => Number.isFinite(message.usage?.output) && (message.usage?.output as number) > 0)) return;
		const stats: { modelDurationMs?: number; tokensPerSecond?: number; cacheHitPercent?: number } = {};
		if (Number.isFinite(elapsed) && elapsed > 0) stats.modelDurationMs = elapsed;
		const rate = measuredOutput / (measuredMs / 1000);
		// Counted time always comes with positive output, so a finite rate here is positive.
		if (measuredMs >= MIN_GENERATION_MS && Number.isFinite(rate)) stats.tokensPerSecond = rate;
		// Unknown usage must not look like a measured zero-percent cache hit.
		if (messages.every((message) => known(message.usage?.input) && known(message.usage?.cacheRead) && known(message.usage?.cacheWrite))) {
			let prompt = 0;
			let cacheRead = 0;
			for (const message of messages) {
				const usage = message.usage as Required<Usage>;
				prompt += usage.input + usage.cacheRead + usage.cacheWrite;
				cacheRead += usage.cacheRead;
			}
			const hit = cacheRead / prompt * 100;
			if (Number.isFinite(prompt) && Number.isFinite(hit) && hit >= 0 && hit <= 100) stats.cacheHitPercent = hit;
		}
		if (Object.keys(stats).length > 0) {
			pi.rpc.emit(TURN_STATS_EVENT, { version: 1, turnId: ended, finalMessageTimestamp: final.timestamp, finalMessageIndex: messages.length, stats });
		}
	});
}
