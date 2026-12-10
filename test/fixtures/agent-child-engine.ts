/**
 * Agent isolation todo 14: the scripted local model of the native child contracts (test/contract/agent-native-children.contract.test.ts).
 * It runs behind the real engine host of test/fixtures/agent-terminal-engine.ts (started like the production bridge, the managed agent
 * bound by the Hub). A child's prompt or a task_send message names tool calls ("CALL <tool> <json>", one per line); the model makes them
 * in order ("$RUN" in a later call is the run id an earlier output named), then answers "CHILD_DONE:<their outputs, one per line>". Todo 15: a line "YIELD <token>" in a workpool worker's prompt is a last call that
 * yields every assigned item of the prompt's item batch with { token, input }; a team peer message arrives XML-escaped and is decoded
 * first. Every request is recorded (model, tool names, what was answered), and a waiter can subscribe to the answer that carries a token
 * before the trigger. No paid or subscription model is called.
 */
import { EventEmitter } from "node:events";

export interface ModelTurn {
	readonly index: number;
	readonly model: unknown;
	readonly tools: readonly string[];
	readonly call: string | null;
	readonly text: string;
}

type Item = Record<string, unknown>;
const textOf = (item: Item) => Array.isArray(item.content)
	? (item.content as Item[]).map((part) => String(part.text ?? "")).join("") : String(item.content ?? "");
const ENTITIES: Record<string, string> = { "&quot;": '"', "&apos;": "'", "&lt;": "<", "&gt;": ">", "&amp;": "&" };
const decoded = (text: string) => text.replace(/&(?:quot|apos|lt|gt|amp);/g, (entity) => ENTITIES[entity]!);

/**
 * The calls one request asks for, in order: every "CALL" line of the request, then, when the request carries a workpool item batch, the
 * yield of the worker prompt's "YIELD <token>" line (`all`: every user text, so a kept-alive worker's later batch is yielded too).
 */
function steps(texts: readonly string[], all: readonly string[]): { readonly name: string; readonly arguments: string }[] {
	const calls = texts.flatMap((text) => [...text.matchAll(/CALL (\w+) (\{[^\n]*\})/g)].map((match) => ({ name: match[1]!, arguments: match[2]! })));
	const token = all.map((text) => /YIELD (\S+)/.exec(text)?.[1]).find((value) => value !== undefined);
	const batch = texts.map((text) => /\{"pool_id"[^\n]*\}/.exec(text)?.[0]).find((value) => value !== undefined);
	if (token === undefined || batch === undefined) return calls;
	const items = (JSON.parse(batch) as { items: { key: string; input: unknown }[] }).items;
	return [...calls, { name: "workpool", arguments: JSON.stringify({ op: "yield", results: items.map((item) => ({ key: item.key, data: { token, input: item.input } })) }) }];
}

export function childModel() {
	const turns: ModelTurn[] = [];
	const events = new EventEmitter();
	type Signal = ReturnType<typeof Promise.withResolvers<void>>;
	const holds = new Map<string, { readonly arrived: Signal; readonly released: Signal }>();
	const respond = async (body: Record<string, unknown>): Promise<Response> => {
		const input = Array.isArray(body.input) ? body.input as Item[] : [];
		let start = input.length;
		while (start > 0 && input[start - 1]!.role !== "assistant" && input[start - 1]!.type !== "function_call") start--;
		const added = input.slice(start);
		events.emit("request", added.map(textOf).join("\n"));
		const held = [...holds].find(([token]) => added.some((entry) => entry.role === "user" && textOf(entry).includes(token)));
		if (held) {
			holds.delete(held[0]);
			held[1].arrived.resolve();
			await held[1].released.promise;
		}
		const index = turns.length + 1;
		// One request: everything after the last assistant message (its user entries, the calls made and their outputs).
		let first = input.length;
		while (first > 0 && input[first - 1]!.role !== "assistant") first--;
		const request = input.slice(first);
		const users = (entries: readonly Item[]) => entries.filter((entry) => entry.role === "user").map((entry) => decoded(textOf(entry)));
		const planned = steps(users(request), users(input));
		const made = request.filter((entry) => entry.type === "function_call").length;
		const outputs = request.filter((entry) => entry.type === "function_call_output").map((entry) => String(entry.output ?? ""));
		const message = (text: string): Item => ({ type: "message", id: `msg_${index}`, role: "assistant", status: "completed",
			content: [{ type: "output_text", text, annotations: [] }] });
		const run = outputs.map((text) => /\b(dag_[0-9a-f-]{36})\b/.exec(text)?.[1]).find((id) => id !== undefined) ?? "";
		const next = planned[made] && { ...planned[made]!, arguments: planned[made]!.arguments.replaceAll("$RUN", run) };
		const item: Item = next !== undefined
			? { type: "function_call", id: `fc_${index}`, call_id: `call_${index}`, name: next.name, arguments: next.arguments, status: "completed" }
			: message(outputs.length > 0 ? `CHILD_DONE:${outputs.join("\n").slice(0, 4000)}` : "ACK");
		const turn: ModelTurn = { index, model: body.model, tools: Array.isArray(body.tools) ? (body.tools as Item[]).map((tool) => String(tool.name)) : [],
			call: item.type === "function_call" ? String(item.name) : null, text: item.type === "message" ? textOf(item) : String(item.arguments) };
		turns.push(turn);
		events.emit("turn", turn);
		const frames = [
			{ type: "response.output_item.added", output_index: 0, item: item.type === "message" ? { ...item, content: [] } : { ...item, arguments: "" } },
			...(item.type === "function_call"
				? [{ type: "response.function_call_arguments.delta", item_id: item.id, output_index: 0, delta: item.arguments },
					{ type: "response.function_call_arguments.done", item_id: item.id, output_index: 0, arguments: item.arguments }]
				: []),
			{ type: "response.output_item.done", output_index: 0, item },
			{ type: "response.completed", response: { id: `resp_${index}`, status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
		];
		return new Response(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
	};
	/** Subscribe (before the trigger) to the first model answer whose text includes `token`; bounded by `ms`. */
	function answered(token: string, ms: number): Promise<ModelTurn> {
		const seen = Promise.withResolvers<ModelTurn>();
		const listener = (turn: ModelTurn) => { if (turn.call === null && turn.text.includes(token)) seen.resolve(turn); };
		events.on("turn", listener);
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`child_model_timeout:${token}`)), ms); });
		return Promise.race([seen.promise, timeout]).finally(() => { clearTimeout(timer); events.off("turn", listener); });
	}
	/**
	 * Todo 16: subscribe (before the trigger) to the first model request whose new input carries `token`: the delivery reached the model. It
	 * does not order the session file (the engine persists the message on its event queue); a transcript read waits for the turn to settle.
	 * Bounded by `ms`.
	 */
	function received(token: string, ms: number): Promise<void> {
		const seen = Promise.withResolvers<void>();
		const listener = (text: string) => { if (text.includes(token)) seen.resolve(); };
		events.on("request", listener);
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`child_model_request_timeout:${token}`)), ms); });
		return Promise.race([seen.promise, timeout]).finally(() => { clearTimeout(timer); events.off("request", listener); });
	}
	/** Hold the first request whose new user text includes `token` until `release()`; `arrived` settles when that request came in. */
	function hold(token: string) {
		const gate = { arrived: Promise.withResolvers<void>(), released: Promise.withResolvers<void>() };
		holds.set(token, gate);
		return { arrived: gate.arrived.promise, release: () => gate.released.resolve() };
	}
	return { respond, turns, answered, received, hold };
}

/** One "CALL <tool> <json>" line the scripted model turns into exactly that tool call. */
export const callLine = (tool: string, args: Record<string, unknown>) => `CALL ${tool} ${JSON.stringify(args)}`;
