import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// The harness starts this process before the bridge loads its model registry.
// Configure only that harness's disposable agent directory, never the installed engine.
if (!process.env.FAKE_MODEL_LOG) throw new TypeError("deadlock_fixture_home_missing");
const agentDir = join(dirname(process.env.FAKE_MODEL_LOG), "explicit-agent");
const modelsPath = join(agentDir, "models.json");
const models: { providers: { fake: { models: { id: string; contextWindow: number }[] } } } =
	JSON.parse(readFileSync(modelsPath, "utf8"));
for (const model of models.providers.fake.models) if (model.id === "fake-2") model.contextWindow = 2_000_000;
writeFileSync(modelsPath, JSON.stringify(models));
const settingsPath = join(agentDir, "settings.json");
writeFileSync(settingsPath, JSON.stringify({ ...JSON.parse(readFileSync(settingsPath, "utf8")),
	compaction: { model: "fake/fake-2", speculativeEnabled: false, idleCompactionEnabled: false },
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
		const summary = body.zgw_fixture_stream_kind === "auxiliary" || body.tool_choice === "none";
		requests.push({ summary, messages: body.messages });
		if (summary) {
			switch (mode) {
				case "empty": return stream("<summary> </summary>");
				case "refusal": return Response.json({ error: {
					message: "fixture-no-retry: provider refused public fixture", type: "invalid_request_error",
				} }, { status: 400 });
				case "normal": return stream("<task-intent>Public contract.</task-intent><summary>Public progress.</summary>");
				default: throw new TypeError("unknown_deadlock_summary_mode");
			}
		}
		if (body.zgw_fixture_stream_kind !== "main") {
			return Response.json({ error: { message: "fixture_missing_stream_kind" } }, { status: 400 });
		}
		return stream("PUBLIC_DEADLOCK_ANSWER");
	},
});
console.log("deadlock fake model listening");
