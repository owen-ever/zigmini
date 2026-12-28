// Work 0f5a41be: the scripted model of test/contract/cache-warm.contract.test.ts. It keeps every request of main, so the test can compare
// what a keep-alive sends with the requests before and after it. A work's request stays open until /__release.
export {};

type Message = { readonly role: string; readonly content?: unknown };
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (message: Message | undefined): string => typeof message?.content === "string" ? message.content
	: Array.isArray(message?.content) ? message.content.flatMap((part) => record(part) && typeof part.text === "string" ? [part.text] : []).join("\n") : "";

const requests: { readonly messages: readonly Message[]; readonly tools: unknown }[] = [];
const release = Promise.withResolvers<void>();
const working = Promise.withResolvers<void>();
let cwd = "";
let disobey = false;
let calls = 0;

const answer = (delta: object, finish: string) => {
	const chunk = (value: object, reason: string | null) => `data: ${JSON.stringify({ id: "cache-warm", object: "chat.completion.chunk", created: 0, model: "fake-1",
		choices: [{ index: 0, delta: value, finish_reason: reason }] })}\n\n`;
	return new Response(`${chunk({ role: "assistant", ...delta }, null)}${chunk({}, finish)}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
};
const say = (content: string) => answer({ content }, "stop");
const call = (name: string, args: object) => answer({ tool_calls: [{ index: 0, id: `cw_${++calls}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, "tool_calls");

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const url = new URL(request.url);
		if (url.pathname === "/__setup") {
			cwd = url.searchParams.get("cwd") ?? cwd;
			disobey = url.searchParams.get("disobey") === "yes";
			return Response.json({ cwd, disobey });
		}
		if (url.pathname === "/__requests") return Response.json(requests);
		if (url.pathname === "/__working") { await working.promise; return Response.json({ working: true }); }
		if (url.pathname === "/__release") { release.resolve(); return Response.json({ released: true }); }
		if (url.pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		const body = await request.json() as { readonly messages?: readonly Message[]; readonly tools?: unknown };
		const messages = body.messages ?? [];
		const system = messages.filter(({ role }) => role === "system" || role === "developer").map(text).join("\n");
		if (system.includes("You own gateway work")) {
			working.resolve();
			await release.promise;
			return say("Work over");
		}
		// A side request of the engine (a title, a summary) is no turn of main.
		if (!system.includes("You are the gateway main assistant")) return say("ok");
		requests.push({ messages, tools: body.tools });
		const last = messages.at(-1);
		const asked = messages.filter(({ role }) => role === "user").map(text);
		if (asked.at(-1)?.includes("Keep-alive of the gateway")) return disobey && last?.role !== "tool" ? call("zgw_work_list", {}) : say("HIDDEN-ANSWER");
		if (asked.at(-1)?.includes("HAND OVER") && last?.role !== "tool") return call("zgw_work_start", { title: "Quiet work", goal: "wait", cwd, instructions: "wait" });
		return say(`Answer ${requests.length}`);
	},
});
console.log("cache warm fake model listening");
