import { deepStrictEqual } from "node:assert/strict";
import { join } from "node:path";
import { RELATIONAL_FLIP, type Guard, type MutationOperator, type MutationRegion } from "../fixtures/mutation.ts";
import { assistant, measurementGuards, type EventNames, type Harness, type Modules } from "./engine-turn-stats.guards.ts";

export const SOURCE = "host/omo-bridge/turn-stats.ts";
const NAMES = "src/turn-stats.ts";

interface Emitted { readonly name: string; readonly data: Harness["events"][number]["data"] }
type Handler = (event: object, ctx: object) => void;

async function eventNames(src: string): Promise<EventNames> {
	const { TURN_STARTED_EVENT, TURN_STATS_EVENT } = await import(join(src, "turn-stats.ts"));
	return { started: TURN_STARTED_EVENT, stats: TURN_STATS_EVENT };
}

const GATEWAY_EVENTS = await eventNames(join(import.meta.dir, "../../src"));

export const GUARDS: readonly Guard<Modules>[] = [
	...measurementGuards(GATEWAY_EVENTS),
	...(["tui", "print", "json"] as const).flatMap((mode) => [true, false].map((hasUI) => ({
		name: `${mode} hasUI=${hasUI} sends no gateway event and no notice`,
		run: (modules: Modules) => {
			const host = modules.create({ mode, hasUI });
			host.emit("agent_start");
			const message = assistant();
			host.emit("message_start", { message }, 100);
			host.emit("message_update", { message, assistantMessageEvent: { type: "text_delta" } }, 400);
			host.emit("message_update", { message, assistantMessageEvent: { type: "text_delta" } }, 1000);
			host.emit("message_end", { message }, 1200);
			host.emit("agent_end", { messages: [message] });
			deepStrictEqual([host.events, host.notices], [[], []]);
		},
	}))),
	// Work 63902443 (bug 607 sweep): an assistant message still open at agent_end counts up to agent_end in the model time.
	{ name: "an assistant message still open at agent_end counts up to the end in the model time", run: (modules: Modules) => {
		const host = modules.create();
		host.emit("agent_start");
		const message = assistant();
		host.emit("message_start", { message }, 100);
		host.emit("message_update", { message, assistantMessageEvent: { type: "text_delta" } }, 400);
		host.emit("message_update", { message, assistantMessageEvent: { type: "text_delta" } }, 1000);
		host.emit("message_end", { message }, 1200);
		host.emit("message_start", { message: assistant({ timestamp: 456 }) }, 1300);
		host.emit("agent_end", { messages: [message] }, 2000);
		deepStrictEqual(host.stats()?.modelDurationMs, 1800);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: SOURCE, anchor: "function reasonedBeforeFirstDelta(" },
	{ file: SOURCE, anchor: "function isAssistant(" },
	{ file: SOURCE, anchor: "function known(" },
	{ file: SOURCE, anchor: "export default function turnStats(" },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	RELATIONAL_FLIP,
	{ name: "fresh-state-deletion", pattern: /(?<!let )\b(?:run|stream) = new(?:Run|Stream)\([^)]*\);/g, replace: () => "" },
	{ name: "finish-deletion", pattern: /\bfinishActive\(\);/g, replace: () => "" },
	{ name: "turn-reset-removal", pattern: /turnId = null;/g, replace: () => "" },
	{ name: "threshold-removal", pattern: /measuredMs >= MIN_GENERATION_MS/g, replace: () => "measuredMs > 0" },
	{ name: "timestamp-integer-weakened", pattern: /Number\.isInteger\(final\.timestamp\)/g, replace: () => "Number.isFinite(final.timestamp)" },
	{ name: "message-index-reset", pattern: /finalMessageIndex: messages\.length/g, replace: () => "finalMessageIndex: 1" },
	{ name: "accumulate-to-assign", pattern: / \+= /g, replace: () => " = " },
	{ name: "nullish-to-assign", pattern: / \?\?= /g, replace: () => " = " },
];

export const load = async (src: string, root: string): Promise<Modules> => {
	const names = await eventNames(src);
	const { default: turnStats } = await import(join(root, SOURCE));
	return {
		create: (options = {}) => {
			const handlers = new Map<string, Handler>();
			const events: Emitted[] = [];
			const notices: [string, string][] = [];
			const trace: string[] = [];
			let now = 0;
			let sequence = 0;
			turnStats({
				on: (name: string, handler: Handler) => { handlers.set(name, handler); },
				rpc: { emit: (name: string, data: Emitted["data"]) => { events.push({ name, data }); trace.push(name); } },
			}, () => now, () => `turn-${++sequence}`);
			const ctx = { mode: options.mode ?? "rpc", hasUI: options.hasUI ?? false, signal: { aborted: options.aborted ?? false },
				ui: { notify: (text: string, level: string) => { notices.push([text, level]); } } };
			return {
				events, notices, trace,
				emit: (name, event = {}, time = now) => { now = time; handlers.get(name)?.(event, ctx); trace.push(`normal:${name}`); },
				stats: () => [...events].reverse().find((event) => event.name === names.stats)?.data.stats,
			};
		},
	};
};

export const COPY = [SOURCE, NAMES];
