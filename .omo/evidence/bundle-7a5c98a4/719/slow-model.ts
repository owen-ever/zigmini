// Bugs 719 and 718: a model that writes slowly, for the real engine. No real model and no credentials.
// The newest scripted user message decides the answer:
//   WRITE <n>  n words, one every 100 ms          THINK <n>  the same as reasoning, then one word
//   TOOL <file>  a tool call that runs 3 s and notes its start and end in <file>, then one word
//   CALL <file>  the same call, its arguments written over 3 s
//   anything else  one word at once
// Every request with tools is one line of FAKE_MODEL_LOG when it comes, and one more when it ends or its client closed it.
import { appendFileSync } from "node:fs";

type Part = { type?: string; text?: string };
type ChatMessage = { role: string; content?: string | Part[] | null; tool_calls?: { id: string; function: { name: string } }[]; tool_call_id?: string };
const log = (line: object) => appendFileSync(process.env.FAKE_MODEL_LOG!, `${JSON.stringify(line)}\n`);
const textOf = (message: ChatMessage) => typeof message.content === "string" ? message.content : (message.content ?? []).map((part) => part.text ?? "").join("\n");
const chunk = (delta: object, finish: string | null) => `data: ${JSON.stringify({ id: "slow", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const SCRIPT = /\b(WRITE|THINK|TOOL|CALL) (\S+)/;
let serial = 0;

const toolCode = (file: string) => `const fs = await import("node:fs"); fs.appendFileSync(${JSON.stringify(file)}, "start " + Date.now() + "\\n");
await Bun.sleep(3000); fs.appendFileSync(${JSON.stringify(file)}, "end " + Date.now() + "\\n"); print("TOOL_RAN")`;

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		if (new URL(request.url).pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		const body = await request.json() as { messages: ChatMessage[]; tools?: unknown[] };
		const scripted = (body.tools ?? []).length > 0, id = ++serial;
		const users = body.messages.map((message, index) => ({ index, role: message.role, text: textOf(message) })).filter((message) => message.role === "user");
		if (scripted) log({ id, event: "request", at: Date.now(), messages: body.messages.filter((message) => message.role !== "system" && message.role !== "developer")
			.map((message) => ({ role: message.role, text: textOf(message), ...(message.tool_calls ? { calls: message.tool_calls.map((call) => call.id) } : {}), ...(message.tool_call_id ? { result: message.tool_call_id } : {}) })) });
		// The script of the last user message only; one that is not scripted gets one word.
		const last = users.at(-1), script = scripted && last ? SCRIPT.exec(last.text) : null;
		const answered = last !== undefined && body.messages.slice(last.index + 1).some((message) => message.role === "tool");
		const kind = answered ? null : script?.[1] ?? null, value = script?.[2] ?? "";
		let words = 0, ended = false;
		const end = (how: string) => { if (ended) return; ended = true; if (scripted) log({ id, event: how, at: Date.now(), words }); };
		const stream = new ReadableStream<Uint8Array>({
			async start(controller) {
				const send = (text: string) => controller.enqueue(new TextEncoder().encode(text));
				request.signal.addEventListener("abort", () => end("closed"), { once: true });
				try {
					send(chunk({ role: "assistant", content: "" }, null));
					const slow = async (count: number, delta: (index: number) => object) => {
						for (let index = 1; index <= count && !request.signal.aborted; index++) { send(chunk(delta(index), null)); words = index; await Bun.sleep(100); }
					};
					if (kind === "WRITE") await slow(Number(value), (index) => ({ content: `word${index} ` }));
					else if (kind === "THINK") { await slow(Number(value), (index) => ({ reasoning_content: `thought${index} ` })); send(chunk({ content: "thought-over" }, null)); }
					else if (kind === "TOOL" || kind === "CALL") {
						const args = JSON.stringify({ language: "js", summary: "runs three seconds", code: toolCode(value) }), size = kind === "CALL" ? Math.ceil(args.length / 30) : args.length;
						send(chunk({ tool_calls: [{ index: 0, id: `call_${id}`, type: "function", function: { name: "eval", arguments: "" } }] }, null));
						await slow(Math.ceil(args.length / size), (index) => ({ tool_calls: [{ index: 0, function: { arguments: args.slice((index - 1) * size, index * size) } }] }));
					} else send(chunk({ content: "short-answer" }, null));
					if (request.signal.aborted) return;
					send(chunk({}, kind === "TOOL" || kind === "CALL" ? "tool_calls" : "stop"));
					send("data: [DONE]\n\n");
					end("written");
					controller.close();
				} catch { end("closed"); }
			},
			cancel() { end("closed"); },
		});
		return new Response(stream, { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("slow fake model listening");
