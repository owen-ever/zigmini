import { appendFileSync } from "node:fs";

type Message = { readonly role?: string; readonly content?: unknown; readonly tool_call_id?: string };

function text(message: Message): string {
	if (typeof message.content === "string") return message.content;
	if (!Array.isArray(message.content)) return "";
	return message.content
		.filter((part) => part?.type === "text")
		.map((part) => String(part.text ?? ""))
		.join("\n");
}

function chunk(delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({
		id: "gateway-hot-reload",
		object: "chat.completion.chunk",
		created: 0,
		model: "fake-1",
		choices: [{ index: 0, delta, finish_reason: finish }],
	})}\n\n`;
}

const usage = `data: ${JSON.stringify({
	id: "gateway-hot-reload",
	object: "chat.completion.chunk",
	model: "fake-1",
	choices: [],
	usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
})}\n\n`;

function response(body: string): Response {
	return new Response(`${body}${usage}data: [DONE]\n\n`, {
		headers: { "content-type": "text/event-stream" },
	});
}

function answer(content: string): Response {
	return response(`${chunk({ role: "assistant", content })}${chunk({}, "stop")}`);
}

function tool(id: string, name: string, args: unknown): Response {
	return response(
		`${chunk({
			role: "assistant",
			tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } }],
		})}${chunk({}, "tool_calls")}`,
	);
}

Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.FAKE_MODEL_PORT),
	idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = (await request.json()) as { readonly messages?: Message[]; readonly tools?: unknown[] };
		const messages = body.messages ?? [];
		const latest = [...messages]
			.reverse()
			.find((message) => message.role === "user" && text(message).includes("GATEWAY_HOT_RELOAD_"));
		const current = latest ? text(latest) : "";
		const resultIds = new Set(messages.filter((message) => message.role === "tool").map((message) => message.tool_call_id));
		appendFileSync(
			process.env.FAKE_MODEL_LOG as string,
			`${JSON.stringify({ at: new Date().toISOString(), current, resultIds: [...resultIds] })}\n`,
		);
		if (!body.tools?.length) return answer("GATEWAY_HOT_RELOAD_NO_TOOLS");
		if (current.includes("GATEWAY_HOT_RELOAD_SETUP")) {
			if (!resultIds.has("gateway_reload_todo_init")) {
				return tool("gateway_reload_todo_init", "todo", {
					op: "init",
					items: ["Advance the gateway-owned durable goal after hot reload"],
				});
			}
			if (!resultIds.has("gateway_reload_goal_create")) {
				return tool("gateway_reload_goal_create", "create_goal", {
					objective: "Prove gateway-owned same durable parent continues after hot reload.",
				});
			}
			return answer("GATEWAY_HOT_RELOAD_PARENT_READY");
		}
		if (current.includes("GATEWAY_HOT_RELOAD_CONTINUE")) {
			if (!resultIds.has("gateway_reload_todo_done")) {
				return tool("gateway_reload_todo_done", "todo", {
					op: "done",
					task: "Advance the gateway-owned durable goal after hot reload",
				});
			}
			if (!resultIds.has("gateway_reload_goal_complete")) {
				return tool("gateway_reload_goal_complete", "update_goal", { status: "complete" });
			}
			return answer("GATEWAY_HOT_RELOAD_SAME_PARENT_ADVANCED");
		}
		if (current.includes("GATEWAY_HOT_RELOAD_IDLE_CHECK")) return answer("GATEWAY_HOT_RELOAD_IDLE_CHECK_DONE");
		if (current.includes("GATEWAY_HOT_RELOAD_PRIVATE_WRITE")) {
			if (!resultIds.has("gateway_private_write")) {
				return tool("gateway_private_write", "write", {
					path: "gateway-private-effect.txt",
					content: "gateway-private-ui-effect-once\n",
				});
			}
			return answer("GATEWAY_HOT_RELOAD_PRIVATE_WRITE_DONE");
		}
		return answer("GATEWAY_HOT_RELOAD_BOOTSTRAP");
	},
});

console.log("gateway hot reload fake model listening");
