import { diagramFixture, diagramPartial } from "./diagram-data.ts";

type Gate = {
	readonly id: string;
	readonly fixture: ReturnType<typeof diagramFixture>;
	readonly prompt: string;
	readonly entered: ReturnType<typeof Promise.withResolvers<void>>;
	readonly released: ReturnType<typeof Promise.withResolvers<void>>;
	state: "armed" | "entered" | "released" | "cancelled";
};
const gates = new Map<string, Gate>();
const captures: { id: string | null; userMessages: string[] }[] = [];
let armed: Gate | undefined;
const encoder = new TextEncoder();
const record = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
function chunk(content: string, finish: string | null): Uint8Array<ArrayBuffer> {
	return encoder.encode(`data: ${JSON.stringify({
		id: "diagram-fixture", object: "chat.completion.chunk", created: 0, model: "fake-1",
		choices: [{ index: 0, delta: finish === null ? { role: "assistant", content } : {}, finish_reason: finish }],
	})}\n\n`);
}

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		if (request.headers.has("origin")) return new Response("origin denied", { status: 403 });
		const path = new URL(request.url).pathname;
		if (path === "/__control/captures") return Response.json(captures);
		if (path === "/__control/state") return Response.json([...gates.values()].map(({ id, fixture, state }) => ({ id, fixture: fixture.id, state })));
		if (path === "/__control/arm" && request.method === "POST") {
			const value: unknown = await request.json();
			if (!record(value) || typeof value.id !== "string" || !/^[a-z0-9-]{1,48}$/.test(value.id) ||
				typeof value.fixture !== "string") return new Response("invalid action", { status: 400 });
			if (armed || gates.has(value.id)) return new Response("gate already armed or used", { status: 409 });
			let fixture: ReturnType<typeof diagramFixture>;
			try { fixture = diagramFixture(value.fixture); }
			catch (error) {
				if (error instanceof Error && error.message === "unknown_diagram_fixture") return new Response(error.message, { status: 400 });
				throw error;
			}
			armed = {
				id: value.id, fixture, prompt: typeof value.prompt === "string" ? value.prompt : `DIAGRAM ${fixture.id}`,
				entered: Promise.withResolvers<void>(),
				released: Promise.withResolvers<void>(), state: "armed",
			};
			gates.set(value.id, armed);
			return Response.json({ armed: value.id });
		}
		const control = /^\/__control\/(entered|release)\/([a-z0-9-]{1,48})$/.exec(path);
		if (control) {
			const gate = gates.get(control[2] ?? "");
			if (!gate) return new Response("unknown gate", { status: 404 });
			if (control[1] === "entered" && request.method === "GET") await gate.entered.promise;
			else if (control[1] === "release" && request.method === "POST") {
				if (gate.state !== "entered") return new Response("gate not entered", { status: 409 });
				gate.state = "released";
				gate.released.resolve();
			} else return new Response("invalid method", { status: 405 });
			return Response.json({ id: gate.id, state: gate.state });
		}
		if (path === "/__control/release-all" && request.method === "POST") {
			armed = undefined;
			for (const gate of gates.values()) {
				gate.state = "cancelled";
				gate.entered.resolve();
				gate.released.resolve();
			}
			return Response.json({ ok: true });
		}
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		if (path !== "/v1/chat/completions" || request.method !== "POST") return new Response("not found", { status: 404 });
		const body: unknown = await request.json();
		if (!record(body) || !Array.isArray(body.messages)) return new Response("invalid messages", { status: 400 });
		const latestUser: unknown = [...body.messages].reverse().find((message: unknown) => record(message) && message.role === "user");
		const selected = armed && body.zgw_fixture_stream_kind !== "auxiliary" &&
			JSON.stringify(latestUser).includes(armed.prompt) ? armed : undefined;
		if (selected) armed = undefined;
		captures.push({
			id: selected?.id ?? null,
			userMessages: body.messages.flatMap((message: unknown) =>
				record(message) && message.role === "user" ? [JSON.stringify(message.content)] : []),
		});
		// Every request, including engine housekeeping, stays on this loopback provider.
		if (!selected) return new Response(new Blob([
			chunk("DIAGRAM_FIXTURE_IDLE", null), chunk("", "stop"), "data: [DONE]\n\n",
		]), { headers: { "content-type": "text/event-stream" } });
		const partial = diagramPartial(selected.fixture);
		let cancelled = false;
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(chunk(partial, null));
				selected.state = "entered";
				selected.entered.resolve();
				void selected.released.promise.then(() => {
					if (cancelled) return;
					if (selected.state === "cancelled") { controller.close(); return; }
					controller.enqueue(chunk(selected.fixture.source.slice(partial.length), null));
					controller.enqueue(chunk("", "stop"));
					controller.enqueue(encoder.encode("data: [DONE]\n\n"));
					controller.close();
				});
			},
			cancel() { cancelled = true; selected.state = "cancelled"; selected.released.resolve(); },
		});
		return new Response(stream, { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("fake model listening: diagram controlled openai-completions");
