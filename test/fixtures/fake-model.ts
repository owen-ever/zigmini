import { appendFileSync } from "node:fs";

const port = Number(process.env.FAKE_MODEL_PORT ?? 18994);
const logPath = process.env.FAKE_MODEL_LOG;

type ChatMessage = { role: string; content?: unknown };

type Gate = {
	entered: ReturnType<typeof Promise.withResolvers<void>>;
	released: ReturnType<typeof Promise.withResolvers<void>>;
	count: number;
};
const gates = new Map<string, Gate>();

function messageText(message: ChatMessage | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}

function toolStream(calls: { id: string; name: string; args: unknown }[]): string {
	return chunk({
		role: "assistant",
		tool_calls: calls.map((call, index) => ({
			index, id: call.id, type: "function",
			function: { name: call.name, arguments: JSON.stringify(call.args) },
		})),
	}, null) + chunk({}, "tool_calls");
}

function chunk(delta: Record<string, unknown>, finish: string | null): string {
	const body = {
		id: "fake",
		object: "chat.completion.chunk",
		created: 0,
		model: "fake-1",
		choices: [{ index: 0, delta, finish_reason: finish }],
	};
	return `data: ${JSON.stringify(body)}\n\n`;
}

const usage = `data: ${JSON.stringify({
	id: "fake",
	object: "chat.completion.chunk",
	created: 0,
	model: "fake-1",
	choices: [],
	usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
})}\n\n`;

Bun.serve({
	port,
	hostname: "127.0.0.1",
	idleTimeout: 0,
	async fetch(req) {
		const url = new URL(req.url);
		const control = /^\/__control\/(hold|entered|release)\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
		if (control) {
			const operation = control[1];
			const id = control[2] as string;
			if (operation === "hold" && req.method === "POST") {
				if (gates.has(id)) return Response.json({ error: "gate_exists" }, { status: 409 });
				gates.set(id, { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>(), count: 0 });
				return Response.json({ held: id });
			}
			const gate = gates.get(id);
			if (!gate) return Response.json({ error: "gate_missing" }, { status: 404 });
			if (operation === "entered" && req.method === "GET") {
				await gate.entered.promise;
				return Response.json({ entered: id, count: gate.count });
			}
			if (operation === "release" && req.method === "POST") {
				gate.released.resolve();
				return Response.json({ released: id, count: gate.count });
			}
			return Response.json({ error: "invalid_control" }, { status: 400 });
		}
		if (url.pathname.endsWith("/models")) {
			return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		}
		const body = (await req.json().catch(() => ({}))) as {
			messages?: ChatMessage[];
			tools?: { function?: { name?: string } }[];
		};
		const messages = body.messages ?? [];
		if (logPath) {
			const tools = (body.tools ?? []).map((t) => t.function?.name);
			appendFileSync(logPath, `${JSON.stringify({ at: Date.now(), count: messages.length, tools })}\n`);
		}
		const prefixes = ["ZGW_TEST_WORK_START ", "ZGW_WORK_COMMAND ", "ZGW_TEST_MAIN_PING "];
		let markerIndex = -1;
		let newestText = "";
		for (let index = 0; index < messages.length; index++) {
			const message = messages[index];
			if (message?.role !== "user") continue;
			for (const line of messageText(message).split("\n")) {
				if (line.startsWith('{"update_ids":')) {
					const notice = JSON.parse(line) as {
						update_ids: string[]; notification_id: string; updates: { summary: string }[];
					};
					const gate = notice.updates.map((update) => /^ZGW_TEST_REPORT ([A-Za-z0-9_-]+)$/.exec(update.summary)?.[1]).find(Boolean);
					if (gate) {
						markerIndex = index;
						newestText = "ZGW_TEST_PUBLISH " + JSON.stringify({
							update_ids: notice.update_ids, notification_id: notice.notification_id, gate,
						});
					}
				}
				if (prefixes.some((prefix) => line.startsWith(prefix))) {
					markerIndex = index;
					newestText = line;
				}
			}
		}
		const hasCurrentToolResult = markerIndex >= 0 && messages.slice(markerIndex + 1).some((message) => message.role === "tool");
		let routedStream: string | undefined;
		if (newestText.startsWith("ZGW_TEST_PUBLISH ") && !hasCurrentToolResult) {
			const spec = JSON.parse(newestText.slice("ZGW_TEST_PUBLISH ".length)) as {
				update_ids: string[]; notification_id: string; gate: string;
			};
			const gate = gates.get(spec.gate);
			if (!gate) return Response.json({ error: "gate_missing" }, { status: 500 });
			gate.count++;
			gate.entered.resolve();
			await gate.released.promise;
			routedStream = toolStream([{
				id: `call_publish_${spec.notification_id}`, name: "zgw_work_publish",
				args: { update_ids: spec.update_ids, text: `ZGW_PUBLISHED_${spec.notification_id}` },
			}]);
		} else if (newestText.startsWith("ZGW_TEST_MAIN_PING ")) {
			routedStream = chunk({ role: "assistant", content: newestText.slice("ZGW_TEST_MAIN_PING ".length) }, null) + chunk({}, "stop");
		} else if (newestText.startsWith("ZGW_TEST_WORK_START ") && !hasCurrentToolResult) {
			const spec = JSON.parse(newestText.slice("ZGW_TEST_WORK_START ".length)) as { count: number; cwd: string; gate: string };
			routedStream = toolStream(Array.from({ length: spec.count }, (_, index) => ({
				id: `call_work_start_${index}`, name: "zgw_work_start",
				args: { title: `fixture-${index}`, goal: "routing contract", cwd: spec.cwd, instructions: `fixture:hold:${spec.gate}` },
			})));
		} else if (newestText.startsWith("ZGW_WORK_COMMAND ") && !hasCurrentToolResult) {
			const command = JSON.parse(newestText.slice("ZGW_WORK_COMMAND ".length)) as {
				command_id: string; command_seq: number; kind: string; payload: { instructions?: string };
			};
			const gateId = /fixture:hold:([A-Za-z0-9_-]+)/.exec(command.payload.instructions ?? "")?.[1];
			if (gateId) {
				const gate = gates.get(gateId);
				if (!gate) return Response.json({ error: "gate_missing" }, { status: 500 });
				gate.count++;
				gate.entered.resolve();
				await gate.released.promise;
			}
			routedStream = toolStream([{
				id: `call_work_report_${command.command_id}`, name: "zgw_work_report",
				args: {
					kind: command.kind === "cancel" ? "cancelled" : "completed",
					command_seq: command.command_seq, summary: "Fixture result",
					details: { fake_model: true, remaining: [] },
				},
			}]);
		}
		if (routedStream !== undefined) return new Response(`${routedStream}${usage}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
		const userText = JSON.stringify(messages.filter((m) => m.role === "user").map((m) => m.content));
		const wantsTool = userText.includes("write a note");
		const wantsQuestion = userText.includes("ask me");
		const dialogKind = /ordinary tool dialog (select|confirm|input|editor)/.exec(userText)?.[1];
		const dialogMarker = /marker-(a|b)/.exec(userText)?.[1];
		const hasToolResult = messages.some((m) => m.role === "tool");
		const offered = (body.tools ?? []).map((t) => t.function?.name);
		const askTool = offered.includes("ask_user_question") ? "ask_user_question" : "request_user_input";
		const askArgs =
			askTool === "ask_user_question"
				? { questions: [{ header: "DB", question: "Which databases?", multiSelect: true, options: [{ label: "SQLite" }, { label: "Postgres" }] }], waitForAnswer: true }
				: { questions: [{ id: "db", header: "DB", question: "Which databases?", options: [{ label: "SQLite", description: "a" }, { label: "Postgres", description: "b" }] }], wait_for_answer: true };
		let stream: string;
		if (dialogKind !== undefined && !hasToolResult) {
			const suffix = dialogMarker === undefined ? dialogKind : `${dialogKind}_${dialogMarker}`;
			stream = chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_dialog_${suffix}`, type: "function", function: { name: "zgw_dialog_probe", arguments: JSON.stringify({ kind: dialogKind, marker: dialogMarker }) } }] }, null) + chunk({}, "tool_calls");
		} else if (wantsQuestion && !hasToolResult) {
			stream =
				chunk({ role: "assistant", tool_calls: [{ index: 0, id: "call_q", type: "function", function: { name: askTool, arguments: JSON.stringify(askArgs) } }] }, null) +
				chunk({}, "tool_calls");
		} else if (wantsTool && !hasToolResult) {
			stream =
				chunk(
					{
						role: "assistant",
						tool_calls: [
							{
								index: 0,
								id: "call_1",
								type: "function",
								function: {
									name: "write",
									arguments: JSON.stringify({ path: "zgw-note.txt", content: "written through the gateway\n" }),
								},
							},
						],
					},
					null,
				) + chunk({}, "tool_calls");
		} else {
			const text = hasToolResult ? "The note step finished. " : "Hello from the fake model. ";
			stream = chunk({ role: "assistant", content: text }, null) + chunk({ content: "Done." }, null) + chunk({}, "stop");
		}
		return new Response(`${stream}${usage}data: [DONE]\n\n`, {
			headers: { "content-type": "text/event-stream" },
		});
	},
});

console.log(`fake model listening on ${port}`);

export {};
