import { join } from "node:path";
import { gunzipSync, zstdDecompressSync } from "node:zlib";
import { engineRoot } from "./candidate-ready.ts";
import { object, publicModel, sha } from "./runtime.ts";

export class AdapterPreparationError extends Error {
	constructor(readonly requests: number, cause: unknown) {
		super("adapter_preparation_failed", { cause });
	}
}

/** Only the provider's HTTP response is scripted; candidate request builders and HTTP clients run unchanged. */
export async function captureAdapter(api: "anthropic-messages" | "openai-responses" | "openai-codex-responses",
	messages: unknown[] | (() => Promise<unknown[]>), failure = false) {
	const bodies: Record<string, unknown>[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const raw = Buffer.from(await request.arrayBuffer());
		const encoding = request.headers.get("content-encoding");
		const bytes = encoding === "gzip" ? gunzipSync(raw) : encoding === "zstd" ? zstdDecompressSync(raw) : raw;
		bodies.push(object(JSON.parse(bytes.toString("utf8"))));
		if (failure) return Response.json({ error: { type: "server_error", message: "synthetic uncertain response" } }, { status: 500 });
		if (api === "anthropic-messages") {
			const events = [
				{ type: "message_start", message: { id: "msg_fixture", type: "message", role: "assistant",
					model: "fixture-vision", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } },
				{ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
				{ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ACK" } },
				{ type: "content_block_stop", index: 0 },
				{ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
				{ type: "message_stop" },
			];
			return new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
				{ headers: { "content-type": "text/event-stream" } });
		}
		const item = { type: "message", id: "msg_fixture", role: "assistant", status: "completed",
			content: [{ type: "output_text", text: "ACK", annotations: [] }] };
		const events = [
			{ type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } },
			{ type: "response.output_item.done", output_index: 0, item },
			{ type: "response.completed", response: { id: "resp_fixture", status: "completed", output: [item],
				usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
		];
		return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(""),
			{ headers: { "content-type": "text/event-stream" } });
	} });
	try {
		let prepared: unknown[];
		try { prepared = typeof messages === "function" ? await messages() : messages; }
		catch (cause) {
			console.log("T5_ADAPTER_REJECTED", JSON.stringify({ api, requests: bodies.length,
				error: cause instanceof Error ? cause.message : String(cause) }));
			throw new AdapterPreparationError(bodies.length, cause);
		}
		const ai = join(process.env.ATTACHMENT_ENGINE_ROOT ?? engineRoot, "node_modules/@earendil-works/pi-ai/dist");
		const adapter = await import(`${ai}/api/${api}.js`);
		const provider = api === "anthropic-messages" ? "anthropic" : api === "openai-codex-responses" ? "chatgpt-subscription" : "openai";
		const apiKey = api === "openai-codex-responses"
			? ["fixture", Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "public-fixture" } })).toString("base64url"), "fixture"].join(".")
			: "fixture-local-only";
		const result = await adapter.stream({ ...publicModel, name: "Local document fixture", provider, api, baseUrl: `http://127.0.0.1:${server.port}/v1` },
			{ messages: prepared }, { apiKey, maxRetries: 3, transport: "sse", signal: AbortSignal.timeout(15_000) }).result();
		console.log("T5_ADAPTER_PAYLOAD", JSON.stringify({ api, failure, requests: bodies.length,
			payloads: bodies.map(body => ({ body, sha256: sha(JSON.stringify(body)), bytes: Buffer.byteLength(JSON.stringify(body)) })),
			stopReason: result.stopReason, error: result.errorMessage, configuredProviderCalls: 0 }));
		return { bodies, result };
	} finally { server.stop(true); }
}
