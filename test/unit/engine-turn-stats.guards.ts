import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

export const PATCH = "host/omo-check/patches/omo-5.1.35-turn-stats.patch";
export const FIXTURES = "test/fixtures/engine/turn-stats";
export const SOURCE = "@code-yeongyu/senpi/dist/core/extensions/builtin/tps.js";

interface Message {
	readonly role: string;
	readonly timestamp?: unknown;
	readonly stopReason?: string;
	readonly usage?: Readonly<Record<string, number | undefined>>;
	readonly content?: readonly { readonly type: string }[];
}
interface Stats {
	readonly tokensPerSecond?: number;
	readonly modelDurationMs?: number;
	readonly cacheHitPercent?: number;
}
interface Emitted {
	readonly name: string;
	readonly data: { readonly version: number; readonly turnId: string; readonly finalMessageTimestamp?: number; readonly finalMessageIndex?: number; readonly stats?: Stats };
}
interface Context {
	readonly mode: string;
	readonly hasUI: boolean;
	readonly signal?: { readonly aborted: boolean };
	readonly ui: { readonly notify: (text: string, level: string) => void };
}
interface Event {
	readonly message?: Message;
	readonly messages?: readonly Message[];
	readonly assistantMessageEvent?: { readonly type: string };
	readonly aborted?: boolean;
	readonly willRetry?: boolean;
	readonly abortSource?: string;
}
type Handler = (event: Event, ctx: Context) => void;
interface Host {
	readonly on: (name: string, handler: Handler) => void;
	readonly rpc: { readonly emit: (name: string, data: Emitted["data"]) => void };
}
export interface Harness {
	readonly events: Emitted[];
	readonly notices: [string, string][];
	readonly trace: string[];
	readonly emit: (name: string, event?: Event, time?: number) => void;
	readonly stats: () => Stats | undefined;
}
export interface Modules {
	readonly create: (options?: { readonly mode?: string; readonly hasUI?: boolean; readonly aborted?: boolean; readonly stock?: boolean }) => Harness;
}

export function assistant(overrides: Partial<Message> = {}): Message {
	return { role: "assistant", timestamp: 123, stopReason: "stop", usage: { input: 60, output: 60, cacheRead: 20, cacheWrite: 0 }, content: [{ type: "text" }], ...overrides };
}

function stream(host: Harness, message = assistant(), options: {
	readonly start?: number; readonly first?: number; readonly last?: number; readonly end?: number; readonly delta?: string;
} = {}): Message {
	host.emit("message_start", { message }, options.start ?? 100);
	host.emit("message_update", { message, assistantMessageEvent: { type: options.delta ?? "text_delta" } }, options.first ?? 400);
	host.emit("message_update", { message, assistantMessageEvent: { type: "text_delta" } }, options.last ?? 1000);
	host.emit("message_end", { message }, options.end ?? 1200);
	return message;
}
function run(modules: Modules, message = assistant(), options: Parameters<typeof stream>[2] = {}): Harness {
	const host = modules.create();
	host.emit("agent_start");
	stream(host, message, options);
	host.emit("agent_end", { messages: [message] });
	return host;
}

export interface EventNames {
	readonly started: string;
	readonly stats: string;
}
export const ENGINE_EVENTS: EventNames = { started: "zgw.turn_started", stats: "zgw.turn_stats" };

/** The measurement contract, shared by the patched engine tps and the gateway's own extension (bug 457). */
export function measurementGuards(names: EventNames): Guard<Modules>[] {
	return [
	{ name: "RPC emits structured stats after final message_end with exact source timestamp", run: (modules) => {
		const host = modules.create();
		host.emit("agent_start");
		deepStrictEqual(host.events, [{ name: names.started, data: { version: 1, turnId: "turn-1" } }]);
		const message = stream(host);
		strictEqual(host.events.length, 1);
		host.emit("agent_end", { messages: [message] });
		deepStrictEqual(host.events[1], { name: names.stats, data: { version: 1, turnId: "turn-1", finalMessageTimestamp: 123, finalMessageIndex: 1,
			stats: { modelDurationMs: 1100, tokensPerSecond: 100, cacheHitPercent: 25 } } });
		deepStrictEqual(host.notices, []);
		strictEqual(host.trace.indexOf(names.started) < host.trace.indexOf("normal:agent_start"), true);
		strictEqual(host.trace.indexOf(names.stats) > host.trace.indexOf("normal:message_end"), true);
		strictEqual(host.trace.indexOf(names.stats) < host.trace.indexOf("normal:agent_end"), true);
	} },
	...(["text_delta", "thinking_delta", "toolcall_delta"] as const).map((delta) => ({
		name: `${delta} uses first-to-last streamed delta and excludes first token latency`,
		run: (modules: Modules) => strictEqual(run(modules, assistant(), { delta }).stats()?.tokensPerSecond, 100),
	})),
	...([
		{ name: "explicit reasoning", message: assistant({ usage: { input: 60, output: 60, reasoning: 10, cacheRead: 20, cacheWrite: 0 } }) },
		{ name: "unstreamed thinking block", message: assistant({ content: [{ type: "thinking" }] }) },
	] as const).map(({ name, message }) => ({
		name: `${name} includes hidden generation before first delta`,
		run: (modules: Modules) => strictEqual(run(modules, message).stats()?.tokensPerSecond, 60 / 0.9),
	})),
	{ name: "streamed thinking uses delta window without hidden reasoning count", run: (modules) => {
		strictEqual(run(modules, assistant({ content: [{ type: "thinking" }] }), { delta: "thinking_delta" }).stats()?.tokensPerSecond, 100);
	} },
	...([499, 500] as const).map((duration) => ({
		name: `generation window ${duration}ms preserves exact minimum threshold`,
		run: (modules: Modules) => strictEqual(run(modules, assistant(), { first: 400, last: 400 + duration }).stats()?.tokensPerSecond,
			duration === 500 ? 120 : undefined),
	})),
	{ name: "tool loops sum assistant clocks and usage without tool wall time", run: (modules) => {
		const host = modules.create();
		host.emit("agent_start");
		const first = stream(host, assistant({ timestamp: 1, stopReason: "toolUse" }), { start: 0, first: 100, last: 700, end: 1000 });
		const tool = { role: "toolResult", timestamp: 2 };
		host.emit("message_start", { message: tool }, 1000);
		host.emit("message_update", { message: tool, assistantMessageEvent: { type: "text_delta" } }, 8000);
		host.emit("message_end", { message: tool }, 9000);
		const last = stream(host, assistant({ timestamp: 3 }), { start: 9000, first: 9200, last: 9800, end: 10000 });
		host.emit("agent_end", { messages: [first, tool, last] });
		deepStrictEqual(host.stats(), { modelDurationMs: 2000, tokensPerSecond: 100, cacheHitPercent: 25 });
		strictEqual(host.events[1]?.data.finalMessageTimestamp, 3);
		strictEqual(host.events[1]?.data.finalMessageIndex, 2);
	} },
	{ name: "same-millisecond assistant messages retain their distinct turn position", run: (modules) => {
		const host = modules.create();
		host.emit("agent_start");
		const first = stream(host, assistant({ timestamp: 123, stopReason: "toolUse" }));
		const last = stream(host, assistant({ timestamp: 123, content: [] }), { start: 2000, first: 2300, last: 3000, end: 3200 });
		host.emit("agent_end", { messages: [first, last] });
		strictEqual(host.events[1]?.data.finalMessageTimestamp, 123);
		strictEqual(host.events[1]?.data.finalMessageIndex, 2);
	} },
	{ name: "nonstreamed message retains model duration and cache but no rate", run: (modules) => {
		const host = modules.create();
		const message = assistant();
		host.emit("agent_start");
		host.emit("message_start", { message }, 100);
		host.emit("message_end", { message }, 1200);
		host.emit("agent_end", { messages: [message] });
		deepStrictEqual(host.stats(), { modelDurationMs: 1100, cacheHitPercent: 25 });
	} },
	{ name: "streamed zero-output and non-streamed messages add nothing to the rate", run: (modules) => {
		const streamedEmpty = modules.create();
		streamedEmpty.emit("agent_start");
		const empty = stream(streamedEmpty, assistant({ timestamp: 1, stopReason: "toolUse", usage: { input: 60, output: 0, cacheRead: 20, cacheWrite: 0 } }),
			{ start: 0, first: 100, last: 700, end: 1000 });
		const afterEmpty = stream(streamedEmpty, assistant({ timestamp: 2 }), { start: 2000, first: 2400, last: 3000, end: 3200 });
		streamedEmpty.emit("agent_end", { messages: [empty, afterEmpty] });
		strictEqual(streamedEmpty.stats()?.tokensPerSecond, 100);
		const unstreamed = modules.create();
		unstreamed.emit("agent_start");
		const whole = assistant({ timestamp: 1, stopReason: "toolUse" });
		unstreamed.emit("message_start", { message: whole }, 0);
		unstreamed.emit("message_end", { message: whole }, 1000);
		const afterWhole = stream(unstreamed, assistant({ timestamp: 2 }), { start: 2000, first: 2400, last: 3000, end: 3200 });
		unstreamed.emit("agent_end", { messages: [whole, afterWhole] });
		strictEqual(unstreamed.stats()?.tokensPerSecond, 100);
	} },
	{ name: "a new assistant message restarts the stream window when the previous one never ended", run: (modules) => {
		const host = modules.create();
		host.emit("agent_start");
		const unfinished = assistant({ timestamp: 1 });
		host.emit("message_start", { message: unfinished }, 0);
		host.emit("message_update", { message: unfinished, assistantMessageEvent: { type: "thinking_delta" } }, 100);
		const last = stream(host, assistant({ timestamp: 2, content: [{ type: "thinking" }] }), { start: 2000, first: 2400, last: 3000, end: 3200 });
		host.emit("agent_end", { messages: [last] });
		deepStrictEqual(host.stats(), { modelDurationMs: 3200, tokensPerSecond: 60 / 1.0, cacheHitPercent: 25 });
	} },
	{ name: "an earlier failed message suppresses the row even when the final answer succeeds", run: (modules) => {
		for (const stopReason of ["error", "aborted"]) {
			const host = modules.create();
			host.emit("agent_start");
			const failed = stream(host, assistant({ timestamp: 1, stopReason }));
			const last = stream(host, assistant({ timestamp: 2 }), { start: 2000, first: 2400, last: 3000, end: 3200 });
			host.emit("agent_end", { messages: [failed, last] });
			strictEqual(host.stats(), undefined);
		}
	} },
	{ name: "a single-delta message adds no output to the rate", run: (modules) => {
		const host = modules.create();
		host.emit("agent_start");
		const single = stream(host, assistant({ timestamp: 1, stopReason: "toolUse" }), { start: 100, first: 400, last: 400, end: 500 });
		const last = stream(host, assistant({ timestamp: 2 }), { start: 2000, first: 2400, last: 3000, end: 3200 });
		host.emit("agent_end", { messages: [single, last] });
		strictEqual(host.stats()?.tokensPerSecond, 100);
	} },
	{ name: "updates of other roles never move the assistant stream window", run: (modules) => {
		const host = modules.create();
		host.emit("agent_start");
		const message = assistant();
		host.emit("message_start", { message }, 100);
		host.emit("message_update", { message, assistantMessageEvent: { type: "text_delta" } }, 400);
		host.emit("message_update", { message, assistantMessageEvent: { type: "text_delta" } }, 1000);
		host.emit("message_update", { message: { role: "toolResult", timestamp: 2 }, assistantMessageEvent: { type: "text_delta" } }, 1100);
		host.emit("message_end", { message }, 1200);
		host.emit("agent_end", { messages: [message] });
		strictEqual(host.stats()?.tokensPerSecond, 100);
	} },
	{ name: "a message_end without its message_start never reuses an earlier stream window", run: (modules) => {
		const bigger = assistant({ timestamp: 2, usage: { input: 60, output: 120, cacheRead: 20, cacheWrite: 0 } });
		const sameRun = modules.create();
		sameRun.emit("agent_start");
		const first = stream(sameRun, assistant({ timestamp: 1, stopReason: "toolUse" }), { start: 0, first: 100, last: 700, end: 1000 });
		sameRun.emit("message_end", { message: bigger }, 1500);
		sameRun.emit("agent_end", { messages: [first, bigger] });
		strictEqual(sameRun.stats()?.tokensPerSecond, 100);
		const nextRun = modules.create();
		nextRun.emit("agent_start");
		const unfinished = assistant({ timestamp: 1 });
		nextRun.emit("message_start", { message: unfinished }, 0);
		nextRun.emit("message_update", { message: unfinished, assistantMessageEvent: { type: "text_delta" } }, 100);
		nextRun.emit("message_update", { message: unfinished, assistantMessageEvent: { type: "text_delta" } }, 700);
		nextRun.emit("agent_end", { messages: [] });
		nextRun.emit("agent_start");
		const orphan = assistant({ timestamp: 2 });
		nextRun.emit("message_end", { message: orphan }, 1500);
		nextRun.emit("agent_end", { messages: [orphan] });
		deepStrictEqual(nextRun.stats(), { cacheHitPercent: 25 });
	} },
	{ name: "a run with no measurable field sends no empty statistics row", run: (modules) => {
		const message = new Function("return {role:'assistant',timestamp:123,stopReason:'stop',usage:{input:NaN,output:60,cacheRead:20,cacheWrite:0}}")();
		const host = run(modules, message, { start: 100, first: 100, last: 100, end: 100 });
		deepStrictEqual(host.events.map((event) => event.name), [names.started]);
	} },
	{ name: "unrecognized updates do not open the stream window", run: (modules) => {
		const host = modules.create();
		host.emit("agent_start");
		const message = assistant();
		host.emit("message_start", { message }, 100);
		host.emit("message_update", { message, assistantMessageEvent: { type: "text_start" } }, 200);
		host.emit("message_update", { message, assistantMessageEvent: { type: "text_delta" } }, 400);
		host.emit("message_update", { message, assistantMessageEvent: { type: "text_delta" } }, 1000);
		host.emit("message_end", { message }, 1200);
		host.emit("agent_end", { messages: [message] });
		deepStrictEqual(host.stats(), { modelDurationMs: 1100, tokensPerSecond: 100, cacheHitPercent: 25 });
	} },
	{ name: "unrecognized updates do not create a streamed rate", run: (modules) => {
		deepStrictEqual(run(modules, assistant(), { delta: "text_start", last: 400 }).stats(), { modelDurationMs: 1100, cacheHitPercent: 25 });
	} },
	...([undefined, {}, { output: 0 }, { output: -1 }, { output: NaN }, { output: Infinity }] as const).map((usage, index) => ({
		name: `missing or invalid output ${index} emits no empty stats row`,
		run: (modules: Modules) => strictEqual(run(modules, assistant({ usage })).stats(), undefined),
	})),
	...([undefined, NaN, Infinity, -1, "20"] as const).map((invalid, index) => ({
		name: `invalid cache input ${index} stays unknown instead of zero`,
		run: (modules: Modules) => {
			// Runtime input validation is intentionally exercised with malformed JS usage.
			const message = new Function("value", "return {role:'assistant',timestamp:123,stopReason:'stop',usage:{input:value,output:60,cacheRead:20,cacheWrite:0}}")(invalid);
			deepStrictEqual(run(modules, message).stats(), { modelDurationMs: 1100, tokensPerSecond: 100 });
		},
	})),
	{ name: "missing cache fields and zero prompt denominator stay unknown", run: (modules) => {
		for (const usage of [{ input: 60, output: 60 }, { input: 0, output: 60, cacheRead: 0, cacheWrite: 0 }])
			deepStrictEqual(run(modules, assistant({ usage })).stats(), { modelDurationMs: 1100, tokensPerSecond: 100 });
	} },
	{ name: "measured zero and full cache hits retain boundary percentages", run: (modules) => {
		for (const [input, cacheRead, expected] of [[60, 0, 0], [0, 60, 100]] as const) {
			strictEqual(run(modules, assistant({ usage: { input, cacheRead, cacheWrite: 0, output: 60 } })).stats()?.cacheHitPercent, expected);
		}
	} },
	...([undefined, 0, -1, NaN, Infinity, "123", 123.5] as const).map((timestamp, index) => ({
		name: `invalid final timestamp ${index} cannot emit an unbound stats event`,
		run: (modules: Modules) => strictEqual(run(modules, assistant({ timestamp })).stats(), undefined),
	})),
	{ name: "native integer final timestamp is forwarded unchanged without a generated clock value", run: (modules) => {
		const timestamp = 1792582020123;
		const host = run(modules, assistant({ timestamp }));
		strictEqual(host.events[1]?.data.finalMessageTimestamp, timestamp);
	} },
	...(["error", "aborted", "toolUse"] as const).map((stopReason) => ({
		name: `final ${stopReason} suppresses successful metadata after earlier tool generation`,
		run: (modules: Modules) => {
			const host = modules.create();
			host.emit("agent_start");
			const first = stream(host, assistant({ timestamp: 1, stopReason: "toolUse" }));
			const last = stream(host, assistant({ timestamp: 2, stopReason }), { start: 2000, first: 2400, last: 3000, end: 3200 });
			host.emit("agent_end", { messages: [first, last] });
			strictEqual(host.stats(), undefined);
		},
	})),
	...([{ aborted: true }, { willRetry: true }, { abortSource: "user" }, { abortSource: "provider" }] as const).map((flags) => ({
		name: `agent_end ${JSON.stringify(flags)} suppresses success even with a completed answer`,
		run: (modules: Modules) => {
			const host = modules.create();
			host.emit("agent_start");
			const message = stream(host);
			host.emit("agent_end", { messages: [message], ...flags });
			strictEqual(host.stats(), undefined);
		},
	})),
	{ name: "aborted run signal suppresses success during tool interruption", run: (modules) => {
		const host = modules.create({ aborted: true });
		host.emit("agent_start");
		const message = stream(host);
		host.emit("agent_end", { messages: [message] });
		strictEqual(host.stats(), undefined);
	} },
	{ name: "last assistant must match the completed message timestamp", run: (modules) => {
		const host = modules.create();
		host.emit("agent_start");
		const message = stream(host);
		host.emit("agent_end", { messages: [message, assistant({ timestamp: 456 })] });
		strictEqual(host.stats(), undefined);
	} },
	{ name: "replay end produces one event and a new run resets all counters and identities", run: (modules) => {
		const host = modules.create();
		host.emit("agent_start");
		const message = stream(host);
		host.emit("agent_end", { messages: [message] });
		host.emit("agent_end", { messages: [message] });
		strictEqual(host.events.length, 2);
		host.emit("agent_start");
		host.emit("agent_end", { messages: [] });
		strictEqual(host.events.length, 3);
		host.emit("agent_start");
		const last = stream(host, assistant({ timestamp: 789 }), { start: 2000, first: 2100, last: 2700, end: 3000 });
		host.emit("agent_end", { messages: [last] });
		deepStrictEqual(host.stats(), { modelDurationMs: 1000, tokensPerSecond: 100, cacheHitPercent: 25 });
		deepStrictEqual(host.events.filter((event) => event.name === names.started).map((event) => event.data.turnId), ["turn-1", "turn-2", "turn-3"]);
	} },
	{ name: "agent_start discards an unfinished previous run", run: (modules) => {
		const host = modules.create();
		host.emit("agent_start");
		stream(host);
		host.emit("agent_start");
		host.emit("agent_end", { messages: [assistant()] });
		strictEqual(host.stats(), undefined);
	} },
	{ name: "orphan completion after ended run cannot reuse the previous turn identity", run: (modules) => {
		const host = modules.create();
		host.emit("agent_start");
		const first = stream(host);
		host.emit("agent_end", { messages: [first] });
		const orphan = stream(host, assistant({ timestamp: 456 }), { start: 2000, first: 2400, last: 3000, end: 3200 });
		host.emit("agent_end", { messages: [orphan] });
		strictEqual(host.events.length, 2);
	} },
	{ name: "invalid assistant clocks omit nonfinite and nonpositive measurements", run: (modules) => {
		for (const end of [100, 0, NaN, Infinity]) {
			const host = run(modules, assistant(), { first: 100, last: 100, end });
			deepStrictEqual(host.stats(), { cacheHitPercent: 25 });
		}
	} },
	{ name: "cache aggregate weights prompt tokens rather than averaging percentages", run: (modules) => {
		const host = modules.create();
		host.emit("agent_start");
		const first = stream(host, assistant({ timestamp: 1, stopReason: "toolUse", usage: { input: 0, output: 60, cacheRead: 20, cacheWrite: 0 } }));
		const last = stream(host, assistant({ timestamp: 2, usage: { input: 60, output: 60, cacheRead: 0, cacheWrite: 20 } }),
			{ start: 2000, first: 2400, last: 3000, end: 3200 });
		host.emit("agent_end", { messages: [first, last] });
		strictEqual(host.stats()?.cacheHitPercent, 20);
	} },
	{ name: "overflowed cache sums stay unknown rather than reporting a false zero", run: (modules) => {
		strictEqual(run(modules, assistant({ usage: { input: Number.MAX_VALUE, output: 60, cacheRead: 20, cacheWrite: Number.MAX_VALUE } })).stats()?.cacheHitPercent, undefined);
	} },
	...(["cacheRead", "cacheWrite"] as const).map((field) => ({
		name: `invalid ${field} is unknown and never becomes a false zero`,
		run: (modules: Modules) => {
			for (const value of [-1, NaN, Infinity, undefined])
				strictEqual(run(modules, assistant({ usage: { input: 60, output: 60, cacheRead: 20, cacheWrite: 0, [field]: value } })).stats()?.cacheHitPercent, undefined);
		},
	})),
	{ name: "length completion succeeds without mutating model text or usage", run: (modules) => {
		const message = assistant({ stopReason: "length" });
		const before = JSON.stringify(message);
		strictEqual(run(modules, message).stats()?.tokensPerSecond, 100);
		strictEqual(JSON.stringify(message), before);
	} },
	];
}

export const GUARDS: readonly Guard<Modules>[] = [
	...measurementGuards(ENGINE_EVENTS),
	...(["tui", "print", "rpc"] as const).flatMap((mode) => [true, false].map((hasUI) => ({
		name: `${mode} hasUI=${hasUI} preserves exact stock TUI notice and gating`,
		run: (modules: Modules) => {
			const patched = modules.create({ mode, hasUI });
			const stock = modules.create({ mode, hasUI, stock: true });
			for (const host of [patched, stock]) {
				host.emit("agent_start");
				const message = stream(host);
				host.emit("agent_end", { messages: [message] });
			}
			deepStrictEqual(patched.notices, stock.notices);
			if (mode !== "rpc") deepStrictEqual(patched.events, []);
			if (mode === "tui" && hasUI) strictEqual(patched.notices.length, 1);
		},
	}))),
];

// Every candidate changes executable added source, never fixture expectations or prose.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: '+        turnId = ctx.mode === "rpc" ?', lines: 1 },
	{ file: PATCH, anchor: "+        turnId = null;", lines: 1 },
	{ file: PATCH, anchor: '+        if (ctx.mode === "rpc" &&', lines: 1 },
	{ file: PATCH, anchor: "+            && Number.isInteger(finalMessage.timestamp)", lines: 1 },
	{ file: PATCH, anchor: "+            && lastAssistant?.timestamp ===", lines: 1 },
	{ file: PATCH, anchor: "+            if (hasOutput)", lines: 1 },
	{ file: PATCH, anchor: "+                if (measuredGenerationMs >=", lines: 1 },
	{ file: PATCH, anchor: "+                    .every((value) =>", lines: 1 },
	{ file: PATCH, anchor: '+                pi.rpc.emit("zgw.turn_stats"', lines: 1 },
];
// Final percentage range subexpression flips are excluded: prior nonnegative
// finite usage validation restricts any finite quotient to 0..100. NaN fails
// both conjunction and disjunction forms. Seed 1478934091 demonstrated this.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "turn-reset-removal", pattern: /turnId = null;/g, replace: () => "turnId = completedTurnId;" },
	{ name: "threshold-removal", pattern: /measuredGenerationMs >= MIN_GENERATION_MS/g, replace: () => "measuredGenerationMs > 0" },
	{ name: "timestamp-validation-removal", pattern: /Number\.isInteger\(finalMessage\.timestamp\)/g, replace: () => "true" },
	{ name: "timestamp-integer-weakened", pattern: /Number\.isInteger\(finalMessage\.timestamp\)/g, replace: () => "Number.isFinite(finalMessage.timestamp)" },
	{ name: "output-gate-removal", pattern: /if \(hasOutput\)/g, replace: () => "if (true)" },
	{ name: "message-index-reset", pattern: /finalMessageIndex: messages\.length/g, replace: () => "finalMessageIndex: 1" },
];

export const load = async (src: string, root: string): Promise<Modules> => {
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts"));
	// The installed source has no final LF. Text fixtures have one for repository tools.
	const stock = readFileSync(join(root, FIXTURES, "tps.js.txt"), "utf8").replace(/\n$/, "");
	const changes: Map<string, string> = applyPatch(readFileSync(join(root, PATCH), "utf8"), (path: string) => {
		strictEqual(path, SOURCE);
		return stock;
	});
	const patched = changes.get(SOURCE);
	if (patched === undefined) throw new Error("turn_stats_source_missing");
	return {
		create: (options = {}) => {
			const handlers = new Map<string, Handler>();
			const events: Emitted[] = [];
			const notices: [string, string][] = [];
			const trace: string[] = [];
			let now = 0;
			let sequence = 0;
			const initialize: (pi: Host) => void = new Function("performance", "crypto",
				(options.stock ? stock : patched).replace("export default function", "return function"))(
				{ now: () => now }, { randomUUID: () => `turn-${++sequence}` });
			initialize({
				on: (name, handler) => { handlers.set(name, handler); },
				rpc: { emit: (name, data) => { events.push({ name, data }); trace.push(name); } },
			});
			const ctx: Context = { mode: options.mode ?? "rpc", hasUI: options.hasUI ?? false,
				signal: { aborted: options.aborted ?? false }, ui: { notify: (text, level) => { notices.push([text, level]); } } };
			return {
				events, notices, trace,
				emit: (name, event = {}, time = now) => { now = time; handlers.get(name)?.(event, ctx); trace.push(`normal:${name}`); },
				stats: () => [...events].reverse().find((event) => event.name === ENGINE_EVENTS.stats)?.data.stats,
			};
		},
	};
};
