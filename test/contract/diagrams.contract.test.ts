import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Envelope } from "../../src/protocol.ts";
import { DIAGRAM_FIXTURES, DIAGRAM_IMAGE, DIAGRAM_IMAGE_BYTES, diagramPartial } from "../fixtures/diagram-data.ts";
import { GUARDS, load } from "../fixtures/diagram-delivery-guards.ts";
import { startDiagramServer } from "../fixtures/diagram-server.ts";
import { cleanupInbox, connectInboxSocket, type InboxSocket } from "../fixtures/inbox-server.ts";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { waitForLine, within } from "./harness.ts";

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(event: Envelope): string | undefined {
	return record(event.data) && typeof event.data.text === "string" ? event.data.text : undefined;
}
function delta(event: Envelope): string {
	return event.type === "message.delta" && record(event.data) && typeof event.data.delta === "string" ? event.data.delta : "";
}
function itemId(event: Envelope): unknown {
	return record(event.data) ? event.data.itemId : undefined;
}
async function history(socket: InboxSocket): Promise<Envelope> {
	const result = socket.wait((event) => event.type === "history", socket.events.length);
	// One page must hold every fixture answer: the default page (100 events) no longer does since the version 2 fixtures.
	socket.socket.send(JSON.stringify({ type: "history.get", conv: "main", limit: 500 }));
	return result;
}
function assertHistory(event: Envelope, finals: ReadonlyMap<string, Envelope>) {
	expect(event.data).toMatchObject({
		hasMore: false,
		events: expect.arrayContaining([...finals.values()].map((final) => expect.objectContaining({
			type: "message.final", seq: final.seq, conv: "main", data: final.data,
		}))),
	});
}

describe("controlled diagrams through real native, bridge, gateway and authenticated clients", () => {
	let fixture: Awaited<ReturnType<typeof startDiagramServer>>;
	let web: InboxSocket;
	let app: InboxSocket;
	let device: Awaited<ReturnType<Awaited<ReturnType<typeof startDiagramServer>>["server"]["pair"]>>;
	const sockets: InboxSocket[] = [];
	const finals = new Map<string, Envelope>();
	beforeAll(async () => {
		fixture = await startDiagramServer();
		web = await connectInboxSocket(`${fixture.server.webUrl.replace("http:", "ws:")}/ws`);
		sockets.push(web);
		device = await fixture.server.pair();
		app = await device.connect();
		sockets.push(app);
	}, 120_000);
	afterAll(async () => {
		if (fixture) await cleanupInbox({ stop: () => fixture.stop() }, sockets);
	}, 120_000);

	for (const sample of DIAGRAM_FIXTURES) {
		test(`${sample.id} keeps exact unfinished and complete source on web and paired app`, async () => {
			// Given an armed HTTP provider, not a seeded answer or synthetic RPC frame.
			const id = `contract-${sample.id}`;
			await fixture.arm(id, sample.id);
			const webMark = web.events.length;
			const appMark = app.events.length;
			const rpcMark = fixture.server.rpcEvents.length;
			const partialWeb = web.wait((event) => delta(event).includes("```zigmini-diagram"), webMark);
			const partialApp = app.wait((event) => delta(event).includes("```zigmini-diagram"), appMark);
			const entered = fixture.control(`entered/${id}`);
			web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `DIAGRAM ${sample.id}` } }));
			try {
				const [webPartial, appPartial] = await Promise.all([partialWeb, partialApp, entered]);
				expect(itemId(webPartial)).toBe(itemId(appPartial));
				// The provider cannot complete until this test explicitly releases it.
				expect(await (await fixture.control("state")).json()).toEqual(expect.arrayContaining([
					expect.objectContaining({ id, state: "entered" }),
				]));
				for (const [socket, mark] of [[web, webMark], [app, appMark]] as const) {
					expect(socket.events.slice(mark).filter((event) => itemId(event) === itemId(webPartial)).map(delta).join("")).toBe(diagramPartial(sample));
					expect(socket.events.slice(mark).some((event) => event.type === "message.final" && itemId(event) === itemId(webPartial))).toBe(false);
				}
				const finalWeb = web.wait((event) => event.type === "message.final" && event.conv === "main" && itemId(event) === itemId(webPartial), webMark);
				const finalApp = app.wait((event) => event.type === "message.final" && event.conv === "main" && itemId(event) === itemId(appPartial), appMark);
				const native = fixture.server.waitRpc("diagram native assistant source", (event) => {
					if (event.type !== "message_end" || event.sessionId !== fixture.server.mainSessionId || !record(event.message)) return false;
					const message = event.message;
					return message.role === "assistant" && Array.isArray(message.content) &&
						message.content.some((part: unknown) => record(part) && part.type === "text" && part.text === sample.source);
				}, rpcMark);
				// When the remainder and terminal SSE frame are explicitly released.
				await fixture.release(id);
				const [final, paired] = await Promise.all([finalWeb, finalApp, native]);
				const finalSeq = final.seq;
				if (typeof finalSeq !== "number") throw new Error("diagram_final_not_persisted");
				await web.wait((event) => event.type === "turn.completed" && event.conv === "main" &&
					typeof event.seq === "number" && event.seq > finalSeq, webMark);
				// Then both transports and the native response retain every source byte.
				expect(text(final)).toBe(sample.source);
				expect(paired).toEqual(final);
				expect(web.events.slice(webMark).filter((event) => itemId(event) === itemId(final)).map(delta).join("")).toBe(sample.source);
				expect(app.events.slice(appMark).filter((event) => itemId(event) === itemId(final)).map(delta).join("")).toBe(sample.source);
				finals.set(sample.id, final);
			} finally {
				await fixture.control("release-all", {});
			}
		}, 90_000);
	}

	test("unregistered app cannot read status, history websocket or local mixed image", async () => {
		expect((await device.request("/api/device/status")).status).toBe(200);
		const localImage = await device.request(`/api/media/${DIAGRAM_IMAGE}`);
		expect(localImage.status).toBe(200);
		expect(Buffer.from(await localImage.arrayBuffer())).toEqual(DIAGRAM_IMAGE_BYTES);
		for (const path of ["/api/device/status", `/api/media/${DIAGRAM_IMAGE}`]) {
			const response = await fetch(`${fixture.server.appUrl}${path}`, { signal: AbortSignal.timeout(10_000) });
			expect(response.status).toBe(401);
		}
		await expect(connectInboxSocket(`${fixture.server.appUrl.replace("http:", "ws:")}/ws`)).rejects.toThrow();
	}, 30_000);

	test("history and fresh web/app connections preserve all source before and after gateway restart", async () => {
		expect(finals.size).toBe(DIAGRAM_FIXTURES.length);
		assertHistory(await history(web), finals);
		assertHistory(await history(app), finals);
		await Promise.all(sockets.splice(0).map((socket) => socket.close()));
		// Reconnect without restarting first, then restart with the same test-owned DB/native host.
		web = await connectInboxSocket(`${fixture.server.webUrl.replace("http:", "ws:")}/ws`);
		sockets.push(web);
		app = await device.connect();
		sockets.push(app);
		assertHistory(await history(web), finals);
		assertHistory(await history(app), finals);
		await Promise.all(sockets.splice(0).map((socket) => socket.close()));
		await fixture.server.restart();
		web = await connectInboxSocket(`${fixture.server.webUrl.replace("http:", "ws:")}/ws`);
		sockets.push(web);
		app = await device.connect();
		sockets.push(app);
		assertHistory(await history(web), finals);
		assertHistory(await history(app), finals);
	}, 120_000);

	test("paired app references retain canonical diagram source in native input and history", async () => {
		const answer = finals.get("hostile");
		if (!answer) throw new Error("hostile_diagram_not_delivered");
		const mark = app.events.length;
		await fixture.arm("reference", "flow", "DIAGRAM reference");
		const accepted = app.wait((event) => event.type === "message.user", mark);
		const entered = fixture.control("entered/reference");
		app.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: {
			text: "DIAGRAM reference", references: [answer.seq],
		} }));
		try {
			const stored = await accepted;
			await entered;
			const canonical = { seq: answer.seq, role: "assistant", text: text(answer) };
			expect(stored.data).toMatchObject({ references: [canonical] });
			const captures: unknown = await (await fixture.control("captures")).json();
			if (!Array.isArray(captures)) throw new Error("invalid_diagram_captures");
			const capture = captures.find((value: unknown) => record(value) && value.id === "reference");
			if (!record(capture) || !Array.isArray(capture.userMessages)) throw new Error("reference_capture_missing");
			expect(capture.userMessages.some((message: unknown) => {
				if (typeof message !== "string") return false;
				const content: unknown = JSON.parse(message);
				const parts = typeof content === "string" ? [content] : Array.isArray(content)
					? content.flatMap((part: unknown) => record(part) && typeof part.text === "string" ? [part.text] : []) : [];
				return parts.some((part) => part.includes(JSON.stringify(canonical)));
			})).toBe(true);
			const completed = app.wait((event) => event.type === "turn.completed", mark);
			await fixture.release("reference");
			await completed;
			expect((await history(app)).data).toMatchObject({ events: expect.arrayContaining([
				expect.objectContaining({ seq: stored.seq, data: expect.objectContaining({ references: [canonical] }) }),
			]) });
		} finally { await fixture.control("release-all", {}); }
	}, 90_000);

	test("unrelated conversation reference is denied before reaching the provider", async () => {
		const before: unknown = await (await fixture.control("captures")).json();
		const rejected = app.wait((event) => event.type === "error", app.events.length);
		app.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: {
			text: "DIAGRAM forbidden reference", references: [fixture.otherSeq],
		} }));
		expect((await rejected).data).toMatchObject({ message: "message_reference_unavailable" });
		expect(await (await fixture.control("captures")).json()).toEqual(before);
	});

	test("separate live gateway has no delivered source and rejects the first gateway device", async () => {
		const isolated = await startDiagramServer();
		const owned: InboxSocket[] = [];
		try {
			const other = await connectInboxSocket(`${isolated.server.webUrl.replace("http:", "ws:")}/ws`);
			owned.push(other);
			const event = await history(other);
			if (!record(event.data) || !Array.isArray(event.data.events)) throw new Error("isolated_history_missing");
			expect(event.data.events.some((value: unknown) =>
				record(value) && record(value.data) && typeof value.data.text === "string" && value.data.text.includes("```zigmini-diagram"))).toBe(false);
			const enrollment = await enrollDevice(fixture.server.webUrl, fixture.server.appUrl, fixture.server.harness.home, "zigmini-android/diagram-isolation");
			const cross = await fetch(`${isolated.server.appUrl}/api/device/status`, {
				headers: { authorization: `Bearer ${enrollment.credential}` }, signal: AbortSignal.timeout(10_000),
			});
			expect(cross.status).toBe(401);
			await expect(connectInboxSocket(`${isolated.server.appUrl.replace("http:", "ws:")}/ws`, {
				authorization: `Bearer ${enrollment.credential}`,
			})).rejects.toThrow();
			expect(isolated.server.dataDir).not.toBe(fixture.server.dataDir);
			expect(isolated.server.harness.home).not.toBe(fixture.server.harness.home);
		} finally { await cleanupInbox({ stop: () => isolated.stop() }, owned); }
	}, 120_000);
});

test("reusable QA entrypoint announces loopback controls and cleans its native children on SIGTERM", async () => {
	const process = Bun.spawn(["bun", new URL("../fixtures/diagram-server.ts", import.meta.url).pathname], {
		env: { ...Bun.env, ZGW_DIAGRAM_CONTROL_PORT: "0" },
		stdin: "ignore", stdout: "pipe", stderr: "pipe",
	});
	let output = "";
	const monitor = waitForLine(process, /DIAGRAM_QA_READY [^\n]+\n/, "diagram QA CLI", 120_000, (part) => { output += part; });
	try {
		await monitor.ready;
		const line = output.split("\n").find((value) => value.startsWith("DIAGRAM_QA_READY "));
		if (!line) throw new Error("diagram_qa_readiness_missing");
		const ready: unknown = JSON.parse(line.slice("DIAGRAM_QA_READY ".length));
		if (!record(ready) || typeof ready.controlUrl !== "string" || typeof ready.webUrl !== "string" || typeof ready.appUrl !== "string") {
			throw new Error("diagram_qa_readiness_invalid");
		}
		for (const url of [ready.controlUrl, ready.webUrl, ready.appUrl]) expect(new URL(url).hostname).toBe("127.0.0.1");
		const response = await fetch(`${ready.controlUrl}/fixtures`, { signal: AbortSignal.timeout(10_000) });
		expect(await response.json()).toEqual(DIAGRAM_FIXTURES);
		expect((await fetch(`${ready.controlUrl}/fixtures`, {
			headers: { origin: "https://example.invalid" }, signal: AbortSignal.timeout(10_000),
		})).status).toBe(403);
	} finally {
		if (process.exitCode === null) process.kill("SIGTERM");
		await within(process.exited, "diagram QA shutdown", 120_000);
		await within(monitor.drained, "diagram QA child pipes closed", 10_000);
	}
	expect(process.exitCode).toBe(0);
	expect(output).toContain("DIAGRAM_QA_CLEANED");
}, 180_000);

// These same cases run in isolated child processes against actual src/ mutants.
for (const guard of GUARDS) {
	test(`diagram delivery source guard: ${guard.name}`, async () => {
		await guard.run(await load(new URL("../../src", import.meta.url).pathname));
	});
}
