import { FACTS } from "./compaction-policy.ts";

type Message = { readonly role: string; readonly content?: unknown };
const requests: { readonly summary: boolean; readonly messages: readonly Message[]; readonly model: string; readonly streamKind?: string }[] = [];
let mode = "normal";
let entered = Promise.withResolvers<void>();
let released = Promise.withResolvers<void>();
let held = false;

function stream(content: string, finish: string): Response {
	const chunk = (delta: object, reason: string | null) => `data: ${JSON.stringify({
		id: "public-compaction", object: "chat.completion.chunk", created: 0, model: "fake-1",
		choices: [{ index: 0, delta, finish_reason: reason }],
	})}\n\n`;
	return new Response(`${chunk({ role: "assistant", content }, null)}${chunk({}, finish)}data: [DONE]\n\n`, {
		headers: { "content-type": "text/event-stream" },
	});
}

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/__requests") return Response.json(requests);
		if (path === "/__entered") { await entered.promise; return Response.json({ entered: true }); }
		if (path === "/__release") { released.resolve(); return Response.json({ released: true }); }
		if (path.startsWith("/__mode/")) {
			mode = path.slice("/__mode/".length);
			held = new URL(request.url).searchParams.has("hold");
			entered = Promise.withResolvers<void>();
			released = Promise.withResolvers<void>();
			return Response.json({ mode, held });
		}
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body: { readonly model: string; readonly messages: readonly Message[]; readonly tool_choice?: unknown;
			readonly zgw_fixture_stream_kind?: string } = await request.json();
		// Summary requests retain tool schemas but explicitly forbid tool calls.
		// Projection-only hooks predate dispatch metadata; use the actual wire tool choice there.
		const summary = body.zgw_fixture_stream_kind === "auxiliary" || body.tool_choice === "none";
		const streamKind = summary ? "auxiliary" : body.zgw_fixture_stream_kind;
		requests.push({ summary, model: body.model, messages: body.messages, streamKind });
		if (streamKind !== "auxiliary" && streamKind !== "main") {
			return Response.json({ error: { message: "fixture_missing_stream_kind" } }, { status: 400 });
		}
		if (summary) {
			entered.resolve();
			if (held) await released.promise;
			switch (mode) {
				case "partial": return stream("PUBLIC_PARTIAL_NOT_ACCEPTABLE", "length");
				case "empty": return stream("<summary> </summary>", "stop");
				case "timeout": return Response.json({ error: { message: "fixture-no-retry: request timeout", type: "timeout" } }, { status: 400 });
				case "refusal": return Response.json({ error: { message: "fixture-no-retry: provider refused public fixture", type: "invalid_request_error" } }, { status: 400 });
				case "normal": return stream(`<task-intent>Build the public ledger. ${FACTS.join("\n")}</task-intent><summary>Public ledger progress.</summary>`, "stop");
				default: throw new TypeError("unknown_public_summary_mode");
			}
		}
		return stream("PUBLIC_COMPACTION_READY", "stop");
	},
});
console.log("compaction fake model listening");
