import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { CONTINUATION_EFFECT_ID } from "./actual_state.ts";

type FakeRequest = {
	readonly setup: boolean;
	readonly continuation: string | null;
	readonly toolResults: readonly string[];
};

function text(message: Readonly<Record<string, unknown>>): string {
	if (typeof message.content === "string") return message.content;
	if (!Array.isArray(message.content)) return "";
	return message.content
		.flatMap((part: unknown) =>
			record(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : [])
		.join("\n");
}

function stream(delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({
		id: "actual-runtime",
		object: "chat.completion.chunk",
		created: 0,
		model: "fake-1",
		choices: [{ index: 0, delta, finish_reason: finish }],
	})}\n\n`;
}

const usage = `data: ${JSON.stringify({
	id: "actual-runtime",
	object: "chat.completion.chunk",
	model: "fake-1",
	choices: [],
	usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
})}\n\n`;

function answer(content: string): Response {
	return new Response(
		`${stream({ role: "assistant", content })}${stream({}, "stop")}${usage}data: [DONE]\n\n`,
		{ headers: { "content-type": "text/event-stream" } },
	);
}

function tool(id: string, name: string, args: Readonly<Record<string, unknown>>): Response {
	return new Response(
		`${stream({
			role: "assistant",
			tool_calls: [{
				index: 0,
				id,
				type: "function",
				function: { name, arguments: JSON.stringify(args) },
			}],
		})}${stream({}, "tool_calls")}${usage}data: [DONE]\n\n`,
		{ headers: { "content-type": "text/event-stream" } },
	);
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function startActualFakeProvider(root: string): {
	readonly url: string;
	readonly requests: readonly FakeRequest[];
	stop(): void;
} {
	const requests: FakeRequest[] = [];
	const log = join(root, "fake-provider.jsonl");
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			const path = new URL(request.url).pathname;
			if (path.endsWith("/models")) {
				return Response.json({ object: "list", data: [{ id: "fake-1" }] });
			}
			const raw: unknown = await request.json();
			if (!record(raw) || !Array.isArray(raw.messages)) {
				return Response.json({ error: "invalid fixture request" }, { status: 400 });
			}
			const messages = raw.messages.filter(record);
			const latestUser = [...messages].reverse().find((message) =>
				message.role === "user" && /ACTUAL_(?:SETUP|CONTINUATION)(?:\s|$)/.test(text(message)));
			const current = latestUser === undefined ? "" : text(latestUser);
			const toolResults = messages
				.flatMap((message) =>
					message.role === "tool" && typeof message.tool_call_id === "string" ? [message.tool_call_id] : []);
			const continuation = /ACTUAL_CONTINUATION ([a-z0-9-]+)/.exec(current)?.[1] ?? null;
			const row = {
				setup: current.includes("ACTUAL_SETUP"),
				continuation,
				toolResults,
			};
			requests.push(row);
			appendFileSync(log, `${JSON.stringify(row)}\n`);
			if (row.setup) {
				if (!toolResults.includes("actual_todo_init")) {
					return tool("actual_todo_init", "todo", {
						op: "init",
						items: ["Preserve actual runtime continuity fixture"],
					});
				}
				if (!toolResults.includes("actual_goal_create")) {
					return tool("actual_goal_create", "create_goal", {
						objective: "Preserve isolated actual runtime state across replacement.",
					});
				}
				return answer("ACTUAL_SETUP_READY");
			}
			if (continuation !== null) {
				if (!toolResults.includes(CONTINUATION_EFFECT_ID)) {
					return tool(CONTINUATION_EFFECT_ID, "todo", {
						op: "done", task: "Preserve actual runtime continuity fixture",
					});
				}
				return answer(`ACTUAL_CONTINUATION_DONE ${continuation}`);
			}
			return answer("ACTUAL_RUNTIME_READY");
		},
	});
	return {
		url: `http://127.0.0.1:${server.port}`,
		requests,
		stop(): void {
			server.stop(true);
		},
	};
}
