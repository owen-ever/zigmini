
import { existsSync, writeFileSync } from "node:fs";
// Fake OpenAI-compatible model: a prompt "READ a.png b.png" gets one read call per file, then a short answer.
export {};
type Message = { role: string; content?: unknown };
const text = (m: Message): string => typeof m.content === "string" ? m.content : Array.isArray(m.content) ? m.content.map((p: { text?: string }) => p.text ?? "").join("\n") : "";
const chunk = (delta: unknown, finish: string | null) => "data: " + JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] }) + "\n\n";
const usage = "data: " + JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [], usage: { prompt_tokens: 100, completion_tokens: 5, total_tokens: 105 } }) + "\n\n";
let calls = 0;
Bun.serve({ port: Number(process.env.FAKE_MODEL_PORT), hostname: "127.0.0.1", idleTimeout: 0, maxRequestBodySize: 1024 * 1024 * 1024,
	async fetch(request) {
		const url = new URL(request.url);
		if (url.pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		if (url.pathname !== "/v1/chat/completions") return new Response("not found", { status: 404 });
		const messages = ((await request.json()) as { messages: Message[] }).messages;
		let last = messages.length - 1; while (last >= 0 && !/(^|\n)(READ|SAY|HOLD|EVAL) /.test(text(messages[last]!)) ) last--;
		const line = last < 0 ? "" : /(^|\n)((READ|SAY|HOLD|EVAL) .*)/.exec(text(messages[last]!))?.[2] ?? "";
		const done = messages.slice(last + 1).some((m) => m.role === "tool");
		// "HOLD <release file> a.png ...": the turn stays running after its images are read, until the release file exists.
		const words = line.split(/\s+/);
		const files = done || words[0] === "SAY" ? [] : words.slice(words[0] === "HOLD" ? 2 : 1).filter(Boolean);
		if (done && words[0] === "HOLD") { writeFileSync(words[1] + ".held-" + ++calls, ""); for (let i = 0; i < 1200 && !existsSync(words[1]!); i++) await Bun.sleep(100); }
		// "EVAL image a.png b.png" runs one cell that displays the images; "EVAL text ..." runs the same cell, which reads the files and prints their sizes only.
		// "EVAL bash" runs three shell commands that each print about 950 KB and returns only the sizes.
		const cell = words[0] === "EVAL" && !done && words[1] === "bash" ? 'for (let i = 0; i < 3; i++) { const r = await tool.bash({ command: "head -c 700000 /dev/urandom | base64" }); print("bash", i, r.text.length); }' : words[0] === "EVAL" && !done ? "for (const f of " + JSON.stringify(words.slice(2)) + ") { const bytes = await Bun.file(f).bytes(); " + (words[1] === "image" ? "display(bytes); " : "") + "print(f, bytes.length); }" : "";
		const body = cell ? chunk({ role: "assistant", tool_calls: [{ index: 0, id: "call_" + ++calls, type: "function", function: { name: "eval", arguments: JSON.stringify({ language: "js", summary: "read the test images", code: cell }) } }] }, null) + chunk({}, "tool_calls") : words[0] === "EVAL" ? chunk({ role: "assistant", content: "ok " + ++calls }, null) + chunk({}, "stop") : files.length > 0
			? chunk({ role: "assistant", tool_calls: files.map((path, index) => ({ index, id: "call_" + ++calls, type: "function", function: { name: "read", arguments: JSON.stringify({ path }) } })) }, null) + chunk({}, "tool_calls")
			: chunk({ role: "assistant", content: "ok " + ++calls }, null) + chunk({}, "stop");
		return new Response(body + usage + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("fake model listening: memory repro");
