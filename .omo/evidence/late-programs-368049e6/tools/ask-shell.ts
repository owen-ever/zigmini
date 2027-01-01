// What the shell tool of main, or of a work that main starts, prints for one command. The model is a fake one in this process.
// Used by mac-check.ts and windows/check.ts.
import { type Server } from "bun";

export interface Model { readonly server: Server<undefined>; readonly asked: Map<string, PromiseWithResolvers<string>>; /** When the last request came. */ last: number }

const textOf = (message: any): string => typeof message?.content === "string" ? message.content : (message?.content ?? []).map((part: any) => part.text ?? "").join("\n");

/** A message "LP1085 <id> shell" makes the model call the shell tool with `question`, "LP1085 <id> work" makes main start a work that does so. */
export function startModel(port: number, question: string, project: string): Model {
	let turn = 0;
	const chunk = (delta: object, finish: string | null) => `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
	const stream = (text: string) => new Response(`${text}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
	const say = (text: string) => stream(chunk({ role: "assistant", content: text }, null) + chunk({}, "stop"));
	const call = (name: string, args: object) => stream(chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${Date.now()}_${turn += 1}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, null) + chunk({}, "tool_calls"));
	const asked: Model["asked"] = new Map();
	const server = Bun.serve({ port, hostname: "127.0.0.1", idleTimeout: 0, async fetch(request) {
		if (request.url.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		model.last = Date.now();
		const { messages } = await request.json() as { messages: any[] };
		const at = messages.findLastIndex((one) => one.role === "user" && /LP1085 \w+ (shell|work)/.test(textOf(one)));
		if (at < 0) return say("Ready.");
		const text = textOf(messages[at]), [, id, what] = [...text.matchAll(/LP1085 (\w+) (shell|work)/g)].at(-1)!;
		const results = messages.slice(at + 1).filter(({ role }) => role === "tool").map(textOf), command = /ZGW_WORK_COMMAND (\{.*\})/.exec(text)?.[1];
		if (results.length === 0) return what === "work"
			? call("zgw_work_start", { title: "Late programs", goal: "See which programs the shell of a work finds", instructions: `LP1085 ${id} shell`, cwd: project })
			: call("eval", { language: "js", summary: "ask the shell", code: `print((await tool.bash({ command: ${JSON.stringify(question)} })).text)` });
		if (what === "shell") asked.get(id!)?.resolve(results[0]!);
		// A work that reports its end is not asked for its state at the restarts that follow.
		if (command !== undefined && results.length === 1) return call("zgw_work_report", { kind: "completed", command_seq: JSON.parse(command).command_seq, scope: "work", summary: `Shell asked, ${id}`, details: { verified: true, remaining: [] } });
		return say(`Answer ${id}.`);
	} });
	const model: Model = { server, asked, last: 0 };
	return model;
}

/** Ends when the model has been quiet for 3 s, so a work has made its report and main has heard of it. */
export async function askShell(model: Model, web: number, of: "main" | "work", limitMs = 240_000): Promise<string> {
	const id = `q${Date.now()}`, answer = Promise.withResolvers<string>(), ended = Promise.withResolvers<void>();
	model.asked.set(id, answer);
	const socket = new WebSocket(`ws://127.0.0.1:${web}/ws`);
	let sent = false;
	socket.onopen = () => socket.send(JSON.stringify({ type: "hello", data: { client: "check", version: "0" } }));
	socket.onerror = () => ended.reject(new Error("the window lost the gateway"));
	socket.onmessage = ({ data }) => {
		const event = JSON.parse(String(data));
		if (event.type === "state.snapshot" && !sent) {
			sent = true;
			socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `LP1085 ${id} ${of === "main" ? "shell" : "work"}` } }));
		} else if (event.type === "turn.completed" && event.conv === "main") ended.resolve();
	};
	const late = Promise.withResolvers<never>(), timer = setTimeout(() => late.reject(new Error(`no answer in ${limitMs / 1000} s`)), limitMs);
	try {
		const [text] = await Promise.race([Promise.all([answer.promise, ended.promise]), late.promise]);
		while (Date.now() - model.last < 3000) await Bun.sleep(100);
		return text;
	} finally {
		clearTimeout(timer);
		socket.close();
	}
}
