import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";

export {};
// Scripted local provider for test/contract/agent-media-tools.contract.test.ts (no paid or subscription model, no other network).
// Chat: a user turn `T12_CALL {"id","name","args"}` makes exactly that tool call and its tool result is answered `T12_DONE <id>`; any other
// request (look_at's vision request among them) is answered `T12_SEEN`. Images: an OpenAI Images generation or edit request is answered
// with one fixture PNG. Every request is logged with the sha256 and media type of each base64 payload it carried, so a test sees exactly
// which bytes left the engine.
type Message = { readonly role: string; readonly content?: unknown };
type Body = { readonly messages: readonly Message[]; readonly tools?: readonly { readonly function?: { readonly name?: string } }[] };
/** The generated image: a PNG signature and fixture bytes, distinct from every input image of the test. */
const GENERATED = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("t12 generated fixture")]).toString("base64");
const PREFIX = "T12_CALL ";
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const text = (message: Message | undefined): string => {
	if (typeof message?.content === "string") return message.content;
	return Array.isArray(message?.content) ? message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n") : "";
};
/** Every base64 data URL anywhere in a request, by media type and the sha256 of its bytes. */
const media = (raw: string) => [...raw.matchAll(/data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)/gi)]
	.map((match) => ({ type: match[1]!, sha256: sha(Buffer.from(match[2]!, "base64")) }));
const log = (entry: object) => { if (process.env.FAKE_MODEL_LOG) appendFileSync(process.env.FAKE_MODEL_LOG, `${JSON.stringify(entry)}\n`); };
const chunk = (delta: object, finish: string | null) =>
	`data: ${JSON.stringify({ id: "t12", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const respond = (body: string) => new Response(`${body}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		if (path.endsWith("/images/generations") || path.endsWith("/images/edits")) {
			let references: { type: string; sha256: string }[] = [];
			if (path.endsWith("/images/edits")) {
				const form = await request.formData();
				references = await Promise.all([...form.getAll("image[]"), ...form.getAll("image"), ...form.getAll("mask")]
					.filter((value): value is File => typeof value !== "string")
					.map(async (file) => ({ type: file.type, sha256: sha(new Uint8Array(await file.arrayBuffer())) })));
			} else references = media(await request.text());
			log({ kind: "image", id: null, tools: [], media: references });
			return Response.json({ created: 0, data: [{ b64_json: GENERATED }] });
		}
		const raw = await request.text();
		const body = JSON.parse(raw) as Body;
		const tools = (body.tools ?? []).map((tool) => tool.function?.name ?? "");
		let at = body.messages.length - 1;
		while (at >= 0 && !(body.messages[at]!.role === "user" && text(body.messages[at]).includes(PREFIX))) at--;
		const line = at < 0 ? undefined : text(body.messages[at]).split("\n").find((entry) => entry.includes(PREFIX));
		const call = line === undefined ? undefined : JSON.parse(line.slice(line.indexOf(PREFIX) + PREFIX.length)) as { id: string; name: string; args: unknown };
		const answered = body.messages.slice(at + 1).some((message) => message.role === "tool");
		const kind = call === undefined ? "other" : answered ? "final" : "call";
		log({ kind, id: call?.id ?? null, tools, media: media(raw) });
		if (kind === "call") return respond(chunk({ role: "assistant", tool_calls: [{ index: 0, id: call!.id, type: "function",
			function: { name: call!.name, arguments: JSON.stringify(call!.args) } }] }, null) + chunk({}, "tool_calls"));
		return respond(chunk({ role: "assistant", content: kind === "final" ? `T12_DONE ${call!.id}` : "T12_SEEN" }, null) + chunk({}, "stop"));
	},
});
console.log("t12 media fake model listening");
