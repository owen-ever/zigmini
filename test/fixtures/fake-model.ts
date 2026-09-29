const port = Number(process.env.FAKE_MODEL_PORT ?? 18994);
const logPath = process.env.FAKE_MODEL_LOG;

type ChatMessage = { role: string; content?: unknown };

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
	async fetch(req) {
		const url = new URL(req.url);
		if (url.pathname.endsWith("/models")) {
			return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		}
		const body = (await req.json().catch(() => ({}))) as {
			messages?: ChatMessage[];
			tools?: { function?: { name?: string } }[];
		};
		const messages = body.messages ?? [];
		if (logPath) {
			const file = Bun.file(logPath);
			const prev = (await file.exists()) ? await file.text() : "";
			const tools = (body.tools ?? []).map((t) => t.function?.name);
			await Bun.write(logPath, `${prev}${JSON.stringify({ at: Date.now(), count: messages.length, tools })}\n`);
		}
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
