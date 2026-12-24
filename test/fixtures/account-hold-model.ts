import { isSummaryRequest } from "./summary-request.ts";

// Bug 354 fake model. While a limit is set, every chat request answers HTTP 429 with a subscription usage-limit text; the
// test sets the limit, lets one turn fail on it, then clears it (the provider recovered). `/__control/requests` lists the
// user text of every chat request that reached this server, so a test can tell a prompt the engine refused locally (no
// request) from one the provider answered.
export {};

type Message = { readonly role: string; readonly content?: unknown };

const LIMITS: Readonly<Record<string, string>> = {
	// No reset time: the engine holds the provider for a guessed default (core/retry-fallback/cooldown.js).
	account: "You have hit your usage limit.",
	// A weekly limit that names no family: on a model of a family the engine holds that family first (senpi#5596).
	weekly: "You have hit your weekly usage limit.",
	timed: "You have hit your usage limit. Try again in 5 minutes.",
};
let limit: string | undefined;
/** The limit names its reset, as a real account's does. */
let timed = false;
/** While set, a request whose newest message holds the marker waits here, so another message can queue behind its turn. */
type Gate = ReturnType<typeof Promise.withResolvers<void>>;
let held: { readonly marker: string; readonly entered: Gate; readonly release: Gate } | undefined;
const requests: string[] = [];

function text(message: Message): string {
	return typeof message.content === "string"
		? message.content
		: Array.isArray(message.content) ? message.content.filter((part) => part?.type === "text").map((part) => part.text).join("\n") : "";
}
function chunk(model: string, delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({ id: "hold354", object: "chat.completion.chunk", created: 0, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}

Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.FAKE_MODEL_PORT),
	idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		const set = /^\/__control\/limit\/(\w+)$/.exec(path);
		if (set) {
			const name = set[1]!;
			if (name !== "off" && LIMITS[name] === undefined) return new Response("unknown limit", { status: 400 });
			limit = name === "off" ? undefined : LIMITS[name];
			timed = name === "timed";
			return Response.json({ limit: limit ?? null });
		}
		if (path.startsWith("/__control/hold/")) {
			held = { marker: path.slice("/__control/hold/".length), entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
			return Response.json({ held: held.marker });
		}
		if (path === "/__control/entered") { await held?.entered.promise; return Response.json({ entered: held !== undefined }); }
		if (path === "/__control/release") { held?.release.resolve(); return Response.json({ released: held !== undefined }); }
		if (path === "/__control/requests") return Response.json(requests);
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [] });
		const body = (await request.json()) as { readonly model?: string; readonly messages?: Message[]; readonly tool_choice?: string };
		const messages = body.messages ?? [];
		const users = messages.filter((message) => message.role === "user");
		const last = users.length === 0 ? "" : text(users[users.length - 1]!);
		requests.push(last);
		if (held !== undefined && last.includes(held.marker)) { held.entered.resolve(); await held.release.promise; }
		if (limit !== undefined) return Response.json({ error: { message: limit, type: "usage_limit_reached",
			...(timed ? { resets_at: Math.floor(Date.now() / 1000) + 300, resets_in_seconds: 300 } : {}) } }, { status: 429 });
		const model = body.model ?? "fake-1";
		const answer = isSummaryRequest(body.tool_choice, messages) ? "<summary>Account hold fixture.</summary>" : `HOLD354_SERVED ${last}`;
		return new Response(`${chunk(model, { role: "assistant", content: answer })}${chunk(model, {}, "stop")}data: [DONE]\n\n`, {
			headers: { "content-type": "text/event-stream" },
		});
	},
});

console.log("hold354 fake model listening");
