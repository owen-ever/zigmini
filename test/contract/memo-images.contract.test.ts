import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { record } from "../../src/maintenance.ts";
import {
	connectSocket, freePort, type GatewayProcess, type SocketClient,
	startQuestionGateway, startQuestionRpc, stopQuestionGateway,
} from "./question-notifications.harness.ts";

test("memo images survive text/layout patches and gateway restart through HTTP", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-memo-")));
	const port = freePort();
	const lanPort = freePort();
	const base = `http://127.0.0.1:${port}`;
	const rpc = startQuestionRpc();
	let gateway: GatewayProcess | null = null;
	let web: SocketClient | null = null;
	const request = (path: string, init?: RequestInit) => fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(10_000) });
	const update = (body: unknown) => request("/api/memo", {
		method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
	});
	try {
		gateway = await startQuestionGateway(root, port, lanPort, rpc.url);
		web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev" } }));
		await web.wait("web snapshot", (event) => event.type === "state.snapshot");
		const names: string[] = [];
		for (let index = 0; index < 2; index += 1) {
			const form = new FormData();
			form.append("image", new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nI4AAAAASUVORK5CYII=", "base64")], { type: "image/png" }), "sample.png");
			const response = await request("/api/upload", { method: "POST", body: form });
			expect(response.status).toBe(200);
			const uploaded: unknown = await response.json();
			if (!record(uploaded) || typeof uploaded.name !== "string") throw new Error("upload reference missing");
			names.push(uploaded.name);
		}
		const broadcast = web.wait("memo image broadcast", (event) =>
			event.type === "memo.updated" && record(event.data) && event.data.clientId === "memo-contract");
		expect((await update({ images: names, clientId: "memo-contract" })).status).toBe(200);
		const event = await broadcast;
		expect(record(event.data) ? event.data.images : null).toEqual(names);
		expect((await update({ text: "retained", width: 320, height: 300 })).status).toBe(200);
		expect(await (await request("/api/memo")).json()).toMatchObject({ text: "retained", images: names, width: 320, height: 300 });
		expect((await update({ images: [...names, names[0]] })).status).toBe(400);
		expect((await update({ images: ["../bad.png"] })).status).toBe(400);
		await web.close();
		web = null;
		await stopQuestionGateway(gateway);
		gateway = null;
		gateway = await startQuestionGateway(root, port, lanPort, rpc.url);
		expect(await (await request("/api/memo")).json()).toMatchObject({ text: "retained", images: names });
		expect((await update({ images: [] })).status).toBe(200);
		expect(await (await request("/api/memo")).json()).toMatchObject({ text: "retained", images: [] });
		for (const name of names) expect((await request(`/api/media/${name}`)).status).toBe(200);
	} finally {
		await web?.close();
		await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	}
}, 60_000);
