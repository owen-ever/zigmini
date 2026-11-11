import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { createQ03Relay } from "../fixtures/attachments/runtime/live-q03-relay.ts";

const payload = { model: "claude-opus-5-5", messages: [] };
const post = (url: string, body: unknown, headers: Record<string, string> = {}) => fetch(url, {
	method: "POST", headers: { "content-type": "application/json", authorization: ["Bearer", "synthetic"].join(" "), ...headers }, body: JSON.stringify(body),
});

test("Q03 relay forwards at most three approved model messages", async () => {
	const received: unknown[] = [];
	const relay = createQ03Relay(async (request) => {
		received.push(await request.json());
		return new Response("accepted");
	}, "synthetic");
	try {
		for (let index = 0; index < 3; index++) expect((await post(`${relay.origin}/v1/messages`, payload)).status).toBe(200);
		const exhausted = relay.budgetExceeded;
		expect(exhausted).toBeInstanceOf(Promise);
		expect((await post(`${relay.origin}/v1/messages`, payload)).status).toBe(429);
		await exhausted;
		expect(received).toEqual([payload, payload, payload]);
		expect(relay.used).toBe(3);
	} finally { relay.close(); }
});

test("Q03 relay rejects a different model and route before transport", async () => {
	let forwards = 0;
	const relay = createQ03Relay(async () => { forwards += 1; return new Response("unexpected"); }, "synthetic");
	try {
		expect((await post(`${relay.origin}/v1/messages`, { ...payload, model: "claude-sonnet-5-5" })).status).toBe(403);
		expect((await post(`${relay.origin}/v1/other`, payload)).status).toBe(403);
		expect((await post(`${relay.origin}/v1/messages?other=1`, payload)).status).toBe(403);
		expect((await post(`${relay.origin}/v1/messages`, payload, { "x-api-key": "synthetic" })).status).toBe(403);
		expect((await post(`${relay.origin}/v1/messages`, payload, { authorization: "" })).status).toBe(403);
		expect((await post(`${relay.origin}/v1/messages`, payload, { authorization: ["Bearer", "synthetiX"].join(" ") })).status).toBe(403);
		expect((await fetch(`${relay.origin}/v1/messages`)).status).toBe(403);
		expect(forwards).toBe(0);
		expect(relay.used).toBe(0);
	} finally { relay.close(); }
});

test("Q03 relay does not echo rejected request credentials", async () => {
	const relay = createQ03Relay(async () => new Response("unexpected"), "synthetic");
	try {
		const marker = "synthetic-private-header";
		const response = await post(`${relay.origin}/v1/messages`, { ...payload, model: "wrong" }, { authorization: marker });
		expect(response.status).toBe(403);
		expect(await response.text()).not.toContain(marker);
	} finally { relay.close(); }
});

test("Q03 relay records a digest of the image actually forwarded", async () => {
	const relay = createQ03Relay(async () => new Response("accepted"), "synthetic");
	try {
		const bytes = Buffer.from("synthetic-page");
		const body = { ...payload, messages: [{ content: [{
			type: "image", source: { type: "base64", media_type: "image/png", data: bytes.toString("base64") },
		}] }] };
		expect((await post(`${relay.origin}/v1/messages`, body)).status).toBe(200);
		expect(relay.images).toEqual([createHash("sha256").update(bytes).digest("hex")]);
	} finally { relay.close(); }
});

test("Q03 relay allows only the SDK's exact beta query", async () => {
	let forwards = 0;
	const relay = createQ03Relay(async () => { forwards += 1; return new Response("accepted"); }, "synthetic");
	try {
		expect((await post(`${relay.origin}/v1/messages?beta=true`, payload)).status).toBe(200);
		expect((await post(`${relay.origin}/v1/messages?beta=false`, payload)).status).toBe(403);
		expect((await post(`${relay.origin}/v1/messages?beta=true&other=1`, payload)).status).toBe(403);
		expect(forwards).toBe(1);
	} finally { relay.close(); }
});

test("Q03 relay reports transport failure without echoing its details", async () => {
	const relay = createQ03Relay(async () => { throw new Error("synthetic-private"); }, "synthetic");
	try {
		const response = await post(`${relay.origin}/v1/messages`, payload);
		expect(response.status).toBe(502);
		expect(await response.text()).not.toContain("synthetic-private");
	} finally { relay.close(); }
});
