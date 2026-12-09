/**
 * Agent isolation todo 9: a local provider endpoint that records every request body it receives and answers it in the request's own
 * API format (OpenAI Responses, Anthropic Messages, Chat Completions, Google GenerateContent), so a contract can read the final wire
 * payload of a real provider adapter. It listens on 127.0.0.1 only; no paid or subscription model and no other network is used.
 * A Responses answer can carry one completed native image item (`image`), a Messages answer can be one tool call (`toolUse`), and `hold`
 * keeps the next answer until it is released, so a test can act between the request and its answer.
 */
import { object, type Json } from "./agent-tool-engine.ts";

/** A 1x1 PNG: the bytes a native image answer carries (base64 in the provider item). */
export const PNG_BYTES = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

export interface CapturedRequest { readonly path: string; readonly body: Json }
export interface AnthropicToolUse { readonly id: string; readonly name: string; readonly input: Json }
export interface ProviderCapture {
	readonly port: number;
	readonly requests: CapturedRequest[];
	/** The next Responses answer also carries a completed image_generation_call item with this id. */
	image(id: string): void;
	/** The next Messages answer is this one tool_use block (stop_reason tool_use) instead of text. */
	toolUse(call: AnthropicToolUse): void;
	/** The next answer waits: `arrived` resolves when its request came in, `release()` sends it. */
	hold(): { readonly arrived: Promise<void>; release(): void };
	stop(): void;
}

const sse = (frames: readonly unknown[], named = false) => new Response(frames.map((frame) =>
	`${named ? `event: ${String(object(frame).type)}\n` : ""}data: ${typeof frame === "string" ? frame : JSON.stringify(frame)}\n\n`).join(""),
{ headers: { "content-type": "text/event-stream" } });

function responses(index: number, image: string | undefined): Response {
	const message = { type: "message", id: `msg_t09_${index}`, role: "assistant", status: "completed", content: [{ type: "output_text", text: "OK", annotations: [] }] };
	const items: Json[] = [...(image === undefined ? [] : [{ type: "image_generation_call", id: image, status: "completed", result: PNG_BYTES.toString("base64") }]), message];
	return sse([
		...items.flatMap((item, at) => [
			{ type: "response.output_item.added", output_index: at, item: item.type === "message" ? { ...item, content: [] } : { ...item, result: null, status: "in_progress" } },
			{ type: "response.output_item.done", output_index: at, item },
		]),
		{ type: "response.completed", response: { id: `resp_t09_${index}`, status: "completed", output: items, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
	]);
}
function anthropic(index: number, call: AnthropicToolUse | undefined): Response {
	const block = call === undefined
		? [{ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "OK" } }]
		: [{ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: call.id, name: call.name, input: {} } },
			{ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(call.input) } }];
	return sse([
		{ type: "message_start", message: { id: `msg_t09_${index}`, type: "message", role: "assistant", model: "fixture", content: [], stop_reason: null, stop_sequence: null,
			usage: { input_tokens: 1, output_tokens: 1 } } },
		...block,
		{ type: "content_block_stop", index: 0 },
		{ type: "message_delta", delta: { stop_reason: call === undefined ? "end_turn" : "tool_use", stop_sequence: null }, usage: { output_tokens: 1 } },
		{ type: "message_stop" },
	], true);
}
function completions(index: number): Response {
	const chunk = (choice: Json, extra: Json = {}) => ({ id: `chatcmpl_t09_${index}`, object: "chat.completion.chunk", created: 1, model: "fixture", choices: [choice], ...extra });
	return sse([chunk({ index: 0, delta: { role: "assistant", content: "OK" }, finish_reason: null }),
		chunk({ index: 0, delta: {}, finish_reason: "stop" }, { usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }), "[DONE]"]);
}
function google(): Response {
	return sse([{ candidates: [{ content: { role: "model", parts: [{ text: "OK" }] }, finishReason: "STOP", index: 0 }],
		usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } }]);
}

export function startProviderCapture(): ProviderCapture {
	const requests: CapturedRequest[] = [];
	let image: string | undefined;
	let toolUse: AnthropicToolUse | undefined;
	type Resolvers = ReturnType<typeof Promise.withResolvers<void>>;
	let held: { arrived: Resolvers; release: Resolvers } | undefined;
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname;
		const body = object(await request.json());
		requests.push({ path, body });
		const gate = held;
		held = undefined;
		if (gate) { gate.arrived.resolve(); await gate.release.promise; }
		const index = requests.length;
		if (path.endsWith("/responses")) { const id = image; image = undefined; return responses(index, id); }
		if (path.endsWith("/messages")) { const call = toolUse; toolUse = undefined; return anthropic(index, call); }
		if (path.endsWith("/chat/completions")) return completions(index);
		if (path.includes(":streamGenerateContent")) return google();
		return new Response("unknown provider path", { status: 404 });
	} });
	return {
		port: server.port!,
		requests,
		image(id: string) { image = id; },
		toolUse(call: AnthropicToolUse) { toolUse = call; },
		hold() {
			const gate = { arrived: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
			held = gate;
			return { arrived: gate.arrived.promise, release: () => gate.release.resolve() };
		},
		stop() { held?.release.resolve(); server.stop(true); },
	};
}

/**
 * The provider-native tool entries of a captured body (everything but client function declarations): a typed entry by its type; an
 * untyped, unnamed entry (a Google REST tool such as {googleSearch: {}}, also under an SDK's config.tools) by its keys.
 */
export function nativeEntries(body: Json): string[] {
	const google = body.config !== undefined && Array.isArray(object(body.config).tools) ? (object(body.config).tools as unknown[]) : [];
	return [...(Array.isArray(body.tools) ? body.tools : []), ...google].map(object).flatMap((tool) => typeof tool.type === "string"
		? (tool.type === "function" || tool.type === "custom" ? [] : [tool.type])
		: typeof tool.name === "string" ? [] : Object.keys(tool).filter((key) => key !== "functionDeclarations"));
}
