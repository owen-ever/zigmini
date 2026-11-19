import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// The harness starts this process before the bridge loads its model registry.
// Configure only that harness's disposable agent directory, never the installed engine.
if (!process.env.FAKE_MODEL_LOG) throw new TypeError("deadlock_fixture_home_missing");
const agentDir = join(dirname(process.env.FAKE_MODEL_LOG), "explicit-agent");
const modelsPath = join(agentDir, "models.json");
const models: { providers: Record<string, unknown> & { fake: { models: { id: string; contextWindow: number }[] } } } =
	JSON.parse(readFileSync(modelsPath, "utf8"));
for (const model of models.providers.fake.models) if (model.id === "fake-2") model.contextWindow = 2_000_000;
// Improvement 357 (plan R-4'): every summary failure the OpenAI-compatible wire can carry is an eligible terminal
// provider failure, which the engine now replaces with the deterministic fallback. A structured refusal is the
// ineligible failure that still sends a summary request, and only the Anthropic Messages wire carries one
// (stop_reason "refusal"). Summaries therefore go to this provider on the same fake server.
models.providers["fake-summary"] = {
	baseUrl: `http://127.0.0.1:${process.env.FAKE_MODEL_PORT}`, api: "anthropic-messages", apiKey: "fake",
	models: [{ id: "fake-summary-1", reasoning: false, contextWindow: 2_000_000, maxTokens: 4096 }],
};
writeFileSync(modelsPath, JSON.stringify(models));
const settingsPath = join(agentDir, "settings.json");
writeFileSync(settingsPath, JSON.stringify({ ...JSON.parse(readFileSync(settingsPath, "utf8")),
	compaction: { model: "fake-summary/fake-summary-1", speculativeEnabled: false, idleCompactionEnabled: false },
}));

type Message = { readonly role: string; readonly content?: unknown };
const requests: { readonly summary: boolean; readonly messages: readonly Message[] }[] = [];
let mode = "empty";

function stream(content: string): Response {
	const chunk = (delta: object, finish_reason: string | null) => `data: ${JSON.stringify({
		id: "public-deadlock", object: "chat.completion.chunk", created: 0, model: "fake-1",
		choices: [{ index: 0, delta, finish_reason }],
	})}\n\n`;
	return new Response(`${chunk({ role: "assistant", content }, null)}${chunk({}, "stop")}data: [DONE]\n\n`, {
		headers: { "content-type": "text/event-stream" },
	});
}

function summaryStream(text: string, stopReason: string): Response {
	const event = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
	const blocks = text === "" ? "" : event("content_block_start", { index: 0, content_block: { type: "text", text: "" } }) +
		event("content_block_delta", { index: 0, delta: { type: "text_delta", text } }) + event("content_block_stop", { index: 0 });
	return new Response(event("message_start", { message: { id: "msg-public-deadlock", type: "message", role: "assistant",
		model: "fake-summary-1", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } }) +
		blocks + event("message_delta", { delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 1 } }) +
		event("message_stop", {}), { headers: { "content-type": "text/event-stream" } });
}

// Independent wire fake: shared compaction-runtime-model.ts belongs to another work.
Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/__requests") return Response.json(requests);
		if (path.startsWith("/__mode/")) {
			mode = path.slice("/__mode/".length);
			return Response.json({ mode });
		}
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body: { readonly messages: readonly Message[]; readonly tool_choice?: unknown;
			readonly zgw_fixture_stream_kind?: string } = await request.json();
		const summary = path.endsWith("/v1/messages");
		requests.push({ summary, messages: body.messages });
		if (summary) {
			switch (mode) {
				// Eligible (R-4'): a normal stop with an empty body.
				case "empty": return summaryStream("<summary> </summary>", "end_turn");
				// Eligible (R-4'): the terminal provider error the earlier OpenAI-wire "refusal" mode returned.
				case "provider": return Response.json({ type: "error", error: {
					message: "fixture-no-retry: provider refused public fixture", type: "invalid_request_error",
				} }, { status: 400 });
				// Ineligible (R-4'): a structured provider refusal (failure kind "refused").
				case "refused": return summaryStream("", "refusal");
				case "normal": return summaryStream("<task-intent>Public contract.</task-intent><summary>Public progress.</summary>", "end_turn");
				default: throw new TypeError("unknown_deadlock_summary_mode");
			}
		}
		if (body.zgw_fixture_stream_kind === "auxiliary" || body.tool_choice === "none") {
			return Response.json({ error: { message: "fixture_summary_on_main_wire" } }, { status: 400 });
		}
		if (body.zgw_fixture_stream_kind !== "main") {
			return Response.json({ error: { message: "fixture_missing_stream_kind" } }, { status: 400 });
		}
		return stream("PUBLIC_DEADLOCK_ANSWER");
	},
});
console.log("deadlock fake model listening");
