/**
 * Agent isolation todo 14: the scripted local model of the native child contracts (test/contract/agent-native-children.contract.test.ts).
 * It runs behind the real engine host of test/fixtures/agent-terminal-engine.ts (started like the production bridge, the managed agent
 * bound by the Hub). A child's prompt or a task_send message names one tool call ("CALL <tool> <json>" on one line); the model makes that
 * call, then answers "CHILD_DONE:<tool output>". Every request is recorded (model, tool names, what was answered), and a waiter can
 * subscribe to the answer that carries a token before the trigger. No paid or subscription model is called.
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
		const output = added.find((item) => item.type === "function_call_output");
		const message = (text: string): Item => ({ type: "message", id: `msg_${index}`, role: "assistant", status: "completed",
			content: [{ type: "output_text", text, annotations: [] }] });
		let item: Item;
		if (output) item = message(`CHILD_DONE:${String(output.output ?? "").slice(0, 4000)}`);
		else {
			const call = added.filter((entry) => entry.role === "user").map(textOf).map((text) => /CALL (\w+) (\{[^\n]*\})/.exec(text)).find((match) => match !== null);
			item = call ? { type: "function_call", id: `fc_${index}`, call_id: `call_${index}`, name: call[1], arguments: call[2], status: "completed" } : message("ACK");
		}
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
