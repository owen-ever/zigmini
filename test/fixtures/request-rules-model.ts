import { appendFileSync } from "node:fs";

// Independent openai-completions transport. Only synthetic requests reach this process.
type Message = { readonly role: string; readonly content?: unknown };
type Action = { readonly id: string; readonly mode: "text" | "tool" | "hold-tool" | "retry" | "compact" };
const captures: {
	system: string; roles: string[]; outsideRuleBlocks: number; ruleBlocks: number;
	action: string; path: string; model: unknown; steeringPresent: boolean; probeRead: boolean;
	streamKind: "main" | "auxiliary" | null;
}[] = [];
let action: Action | undefined;
const gates = new Map<string, {
	readonly entered: ReturnType<typeof Promise.withResolvers<void>>;
	readonly released: ReturnType<typeof Promise.withResolvers<void>>;
}>();

function text(message: Message): string {
	if (typeof message.content === "string") return message.content;
	if (!Array.isArray(message.content)) return "";
	return message.content.flatMap((part: unknown) =>
		record(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []).join("\n");
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function chunk(delta: Record<string, unknown>, finish: string | null): string {
	return `data: ${JSON.stringify({
		id: "request-rules-fixture", object: "chat.completion.chunk", created: 0, model: "fake-1",
		choices: [{ index: 0, delta, finish_reason: finish }],
	})}\n\n`;
}

Bun.serve({
	port: Number(process.env.FAKE_MODEL_PORT),
	hostname: "127.0.0.1",
	idleTimeout: 0,
	async fetch(request) {
		const url = new URL(request.url);
		if (url.pathname === "/__control/captures") return Response.json(captures);
		if (url.pathname === "/__control/arm" && request.method === "POST") {
			const value: unknown = await request.json();
			if (!record(value) || typeof value.id !== "string" || !/^[a-z0-9-]+$/.test(value.id) ||
				!["text", "tool", "hold-tool", "retry", "compact"].includes(String(value.mode))) {
				return new Response("invalid action", { status: 400 });
			}
			if (action) return new Response("action already armed", { status: 409 });
			const mode = value.mode;
			if (mode !== "text" && mode !== "tool" && mode !== "hold-tool" && mode !== "retry" && mode !== "compact") {
				return new Response("invalid mode", { status: 400 });
			}
			action = { id: value.id, mode };
			gates.set(value.id, { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>() });
			return Response.json({ armed: value.id });
		}
		const control = /^\/__control\/(entered|release)\/([a-z0-9-]+)$/.exec(url.pathname);
		if (control) {
			const gate = gates.get(control[2] ?? "");
			if (!gate) return new Response("unknown gate", { status: 404 });
			if (control[1] === "entered") await gate.entered.promise;
			else if (request.method === "POST") gate.released.resolve();
			else return new Response("invalid method", { status: 405 });
			return Response.json({ ok: true });
		}
		if (url.pathname.endsWith("/models")) {
			return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		}
		if (url.pathname !== "/v1/chat/completions") return new Response("unknown transport", { status: 404 });
		const body: unknown = await request.json();
		if (!record(body) || !Array.isArray(body.messages)) return new Response("invalid messages", { status: 400 });
		const messages: Message[] = body.messages.flatMap((message: unknown) =>
			record(message) && typeof message.role === "string" ? [{ role: message.role, content: message.content }] : []);
		const selected = action;
		action = undefined;
		const instructions = messages.filter((message) => message.role === "system" || message.role === "developer");
		const count = (value: string) => value.split("<zigmini-request-rules>").length - 1;
		const capture: (typeof captures)[number] = {
			system: instructions.map(text).join("\n"),
			roles: messages.map((message) => message.role),
			outsideRuleBlocks: count(JSON.stringify(messages.filter((message) => message.role !== "system" && message.role !== "developer"))),
			ruleBlocks: count(JSON.stringify(body)),
			action: selected?.mode ?? "text",
			path: url.pathname,
			model: body.model,
			steeringPresent: messages.some((message) => message.role === "user" && text(message).includes("REQUEST_RULES_STEER")),
			probeRead: messages.some((message) => message.role === "tool" && text(message).includes("synthetic probe")),
			streamKind: body.zgw_fixture_stream_kind === "main" || body.zgw_fixture_stream_kind === "auxiliary"
				? body.zgw_fixture_stream_kind : null,
		};
		captures.push(capture);
		// Evidence contains counts and adapter identity, never prompts or session transcripts.
		if (process.env.FAKE_MODEL_LOG) appendFileSync(process.env.FAKE_MODEL_LOG, `${JSON.stringify({
			adapter: "openai-completions", request: captures.length, action: capture.action,
			ruleBlocks: capture.ruleBlocks, outsideRuleBlocks: capture.outsideRuleBlocks,
		})}\n`);
		if (selected) {
			const gate = gates.get(selected.id);
			gate?.entered.resolve();
			if (selected.mode === "hold-tool") await gate?.released.promise;
		}
		if (selected?.mode === "retry") {
			return Response.json({ error: { message: "synthetic retry", type: "server_error" } }, {
				status: 503, headers: { "retry-after": "0" },
			});
		}
		const tool = selected?.mode === "tool" || selected?.mode === "hold-tool";
		const stream = tool
			? chunk({ role: "assistant", tool_calls: [{
				index: 0, id: `rules_${selected.id.replaceAll("-", "_")}`, type: "function",
				function: { name: "read", arguments: JSON.stringify({ path: "request-rules-probe.txt", limit: 1 }) },
			}] }, null) + chunk({}, "tool_calls")
			: chunk({ role: "assistant", content: selected?.mode === "compact"
				? "<summary>\n## Goal\nRun the synthetic request-rules contract.\n## Progress\nThe fixture probe was read.\n## Next Steps\nContinue the contract.\n</summary>"
				: "REQUEST_RULES_FIXTURE_DONE" }, null) + chunk({}, "stop");
		return new Response(`${stream}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("fake model listening: request-rules openai-completions");
