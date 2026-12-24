import { FACTS } from "./compaction-policy.ts";
import { isSummaryRequest } from "./summary-request.ts";

type Message = { readonly role: string; readonly content?: unknown };
const requests: { readonly summary: boolean; readonly messages: readonly Message[]; readonly model: string; readonly streamKind?: string }[] = [];
let mode = "normal";
let entered = Promise.withResolvers<void>();
let released = Promise.withResolvers<void>();
let held = false;
let mainHeld = false;
let mainEntered = Promise.withResolvers<void>();
let mainReleased = Promise.withResolvers<void>();
let summaryPadding = 0;
let mainUsageTokens = 0;
let overflowOnce = false;

function stream(content: string, finish: string, usageTokens = 0): Response {
	const chunk = (delta: object, reason: string | null) => `data: ${JSON.stringify({
		id: "public-compaction", object: "chat.completion.chunk", created: 0, model: "fake-1",
		choices: [{ index: 0, delta, finish_reason: reason }],
		...(reason !== null && usageTokens > 0 ? { usage: { prompt_tokens: usageTokens, completion_tokens: 10, total_tokens: usageTokens + 10 } } : {}),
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
		if (path === "/__main/hold") {
			mainHeld = true;
			mainEntered = Promise.withResolvers<void>();
			mainReleased = Promise.withResolvers<void>();
			return Response.json({ held: true });
		}
		if (path === "/__main/overflow") {
			overflowOnce = true;
			return Response.json({ armed: true });
		}
		if (path === "/__main/entered") { await mainEntered.promise; return Response.json({ entered: true }); }
		if (path === "/__main/release") { mainHeld = false; mainReleased.resolve(); return Response.json({ released: true }); }
		if (path === "/__main/usage") {
			mainUsageTokens = Number(new URL(request.url).searchParams.get("tokens"));
			if (!Number.isSafeInteger(mainUsageTokens) || mainUsageTokens < 0) throw new RangeError("fixture_main_usage");
			return Response.json({ tokens: mainUsageTokens });
		}
		if (path === "/__summary/padding") {
			summaryPadding = Number(new URL(request.url).searchParams.get("tokens"));
			if (!Number.isSafeInteger(summaryPadding) || summaryPadding < 0) throw new RangeError("fixture_summary_padding");
			return Response.json({ tokens: summaryPadding });
		}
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
		// An extension's own request (a summary made in the background) reaches the hooks without a stream kind.
		const summary = body.zgw_fixture_stream_kind === "auxiliary" || isSummaryRequest(body.tool_choice, body.messages);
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
				case "usage-limit": return Response.json({ error: {
					message: "You have hit your ChatGPT usage limit. Try again in ~60 min.",
					code: "usage_limit_reached", type: "usage_limit_reached", resets_at: Math.floor(Date.now() / 1000) + 3600,
				} }, { status: 429 });
				case "account-blocked": return Response.json({ error: {
					message: "No request was sent: the account pool refused it locally.",
					type: "account_blocked",
				} }, { status: 400 });
				case "normal": return stream(`<task-intent>Build the public ledger. ${FACTS.join("\n")}</task-intent><summary>Public ledger progress.${"z ".repeat(summaryPadding * 2)}</summary>`, "stop");
				default: throw new TypeError("unknown_public_summary_mode");
			}
		}
		mainEntered.resolve();
		if (overflowOnce) {
			overflowOnce = false;
			return Response.json({ error: { message: "prompt is too long", type: "invalid_request_error" } }, { status: 400 });
		}
		if (mainHeld) await mainReleased.promise;
		return stream("PUBLIC_COMPACTION_READY", "stop", mainUsageTokens);
	},
});
console.log("compaction fake model listening");
