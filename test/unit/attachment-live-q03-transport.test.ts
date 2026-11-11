import { expect, test } from "bun:test";
import { createQ03Transport } from "../fixtures/attachments/runtime/live-q03-transport.ts";

const stream = (model: string) => `event: message_start\ndata: ${JSON.stringify({
	type: "message_start", message: { model },
})}\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n`;

test("Q03 transport forwards the stream unchanged and records its actual response model", async () => {
	const body = stream("claude-opus-5-5");
	let destination = "";
	const transport = createQ03Transport(async (url) => {
		destination = String(url);
		return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
	});
	const response = await transport.send(new Request("http://127.0.0.1/local", { method: "POST", body: "{}" }));
	expect(await response.text()).toBe(body);
	expect(destination).toBe("https://api.anthropic.com/v1/messages");
	expect(await transport.finish()).toEqual(["claude-opus-5-5"]);
});

test("Q03 transport rejects an actual response from another model", async () => {
	const transport = createQ03Transport(async () => new Response(stream("claude-sonnet-5-5"), { status: 200 }));
	const response = await transport.send(new Request("http://127.0.0.1/local", { method: "POST", body: "{}" }));
	await response.text();
	await expect(transport.finish()).rejects.toThrow();
});

test("Q03 transport preserves the exact allowed beta query", async () => {
	let destination = "";
	const transport = createQ03Transport(async (url) => {
		destination = String(url);
		return new Response(stream("claude-opus-5-5"));
	});
	const response = await transport.send(new Request("http://127.0.0.1/local?beta=true", { method: "POST", body: "{}" }));
	await response.text();
	expect(await transport.finish()).toEqual(["claude-opus-5-5"]);
	expect(destination).toBe("https://api.anthropic.com/v1/messages?beta=true");
});

test("Q03 transport does not treat an error response as model evidence", async () => {
	const transport = createQ03Transport(async () => new Response("unavailable", { status: 429 }));
	const response = await transport.send(new Request("http://127.0.0.1/local", { method: "POST", body: "{}" }));
	expect(response.status).toBe(429);
	await expect(transport.finish()).rejects.toThrow();
});

test("Q03 transport closes its observation stream and refuses later requests", async () => {
	let cancelled = false;
	const transport = createQ03Transport(async () => new Response(new ReadableStream({
		cancel() { cancelled = true; },
	})));
	const response = await transport.send(new Request("http://127.0.0.1/local", { method: "POST", body: "{}" }));
	const forwarded = response.body?.cancel();
	await Promise.all([transport.close(), forwarded]);
	expect(cancelled).toBe(true);
	await expect(transport.send(new Request("http://127.0.0.1/local", { method: "POST", body: "{}" }))).rejects.toThrow();
});

test("Q03 transport aborts an in-flight provider request during cleanup", async () => {
	const started = Promise.withResolvers<void>();
	const transport = createQ03Transport(async (_url, init) => new Promise<Response>((_resolve, reject) => {
		const signal = init.signal;
		if (!signal) throw new Error("request_signal_missing");
		signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
		started.resolve();
	}));
	const sent = transport.send(new Request("http://127.0.0.1/local", { method: "POST", body: "{}" }));
	const rejected = sent.then(() => false, (error: unknown) => error instanceof Error);
	await started.promise;
	await transport.close();
	expect(await rejected).toBe(true);
});
