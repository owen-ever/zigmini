import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { BASE } from "../unit/persona-api.guards.ts";
import { connectSocket, freePort, startQuestionGateway, stopQuestionGateway, type GatewayProcess, type SocketClient } from "./question-notifications.harness.ts";
import { startPersonaRpc } from "./persona-api.harness.ts";

interface Persona {
	readonly id: string;
	readonly convId: string;
	readonly name: string;
	readonly source: string;
	readonly definitionSha: string;
	readonly stale: boolean;
}

async function fixture(run: (t: {
	readonly home: string; readonly base: string; readonly app: string; readonly rpc: ReturnType<typeof startPersonaRpc>;
	api(path?: string, method?: string, body?: unknown): Promise<Response>;
	create(): Promise<Persona>;
	socket(): Promise<SocketClient>;
}) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-persona-contract-")));
	const port = freePort(), lan = freePort();
	const base = `http://127.0.0.1:${port}`, app = `http://127.0.0.1:${lan}`;
	const rpc = startPersonaRpc();
	let gateway: GatewayProcess | null = null;
	const sockets: SocketClient[] = [];
	const api = (path = "", method = "GET", body?: unknown) => fetch(`${base}/api/personas${path}`, {
		method, signal: AbortSignal.timeout(5000),
		...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
	});
	try {
		gateway = await startQuestionGateway(home, port, lan, rpc.url);
		await run({ home, base, app, rpc, api,
			async create() {
				const response = await api("", "POST", { source: BASE });
				expect(response.status).toBe(201);
				return response.json();
			},
			async socket() {
				const client = await connectSocket(`ws://127.0.0.1:${port}/ws`);
				sockets.push(client);
				client.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "test" } }));
				await client.wait("snapshot", (event) => event.type === "state.snapshot");
				await client.wait("native ready", (event) =>
					(event.type === "state.snapshot" && typeof event.data === "object" && event.data !== null && "omo" in event.data && event.data.omo === "ready") ||
					(event.type === "omo.status" && typeof event.data === "object" && event.data !== null && "status" in event.data && event.data.status === "ready"));
				return client;
			},
		});
	} finally {
		try {
			for (const socket of sockets) await socket.close();
		} finally {
			try { await stopQuestionGateway(gateway); }
			finally {
				rpc.stop();
				rmSync(home, { recursive: true, force: true });
			}
		}
		expect(existsSync(home)).toBe(false);
	}
}

test("trusted HTTP lifecycle creates, edits, clones, closes, hides and restores the same conversation", async () => {
	await fixture(async (t) => {
		// Given a real isolated gateway and a subscribed trusted web client.
		const web = await t.socket();
		// When the full lifecycle is driven through REST.
		const created = await t.create();
		const createdEvent = await web.wait("created", (event) => event.type === "conversation.created");
		expect(createdEvent.data).toMatchObject({ id: created.convId, personaId: created.id });
		expect(created.stale).toBe(false);
		expect(created.definitionSha).toMatch(/^[a-f0-9]{64}$/);
		const saved = await t.api(`/${created.id}`, "PUT", { source: BASE.replace("name: Interviewer", "name: Coach") });
		expect(saved.status).toBe(200);
		expect((await saved.json()).name).toBe("Coach");
		expect((await t.api("/defaults", "PUT", { source: "---\nnotify: true\n---\n" })).status).toBe(200);
		expect((await (await t.api("/defaults")).json()).source).toContain("notify: true");
		const form = new FormData();
		form.append("file", new File(["document"], "reference.txt"));
		const uploaded = await fetch(`${t.base}/api/personas/${created.id}/source`, { method: "POST", body: form, signal: AbortSignal.timeout(5000) });
		expect(uploaded.status).toBe(201);
		const clone: Persona = await (await t.api(`/${created.id}/clone`, "POST")).json();
		expect(clone.id).not.toBe(created.id);
		expect(clone.convId).not.toBe(created.convId);
		expect(clone.name).toBe("Coach copy");
		const files: { path: string; type: string; size: number }[] = await (await t.api(`/${clone.id}/files`)).json();
		expect(files).toContainEqual({ path: "source/reference.txt", type: "file", size: 8 });
		const rows: Record<string, unknown>[] = await (await t.api()).json();
		expect(rows).toHaveLength(2);
		expect(Object.keys(rows[0] ?? {}).sort()).toEqual(["convId", "definitionSha", "description", "icon", "id", "name", "stale"]);
		// Open an idle engine session before deleting, so the close path is exercised too.
		expect((await fetch(`${t.base}/api/commands?conv=${created.convId}`, { signal: AbortSignal.timeout(5000) })).status).toBe(200);
		const deleted = await t.api(`/${created.id}/delete`, "POST", { name: "Coach" });
		expect(deleted.status).toBe(200);
		expect(t.rpc.calls.filter((frame) => frame.type === "close_session")).toHaveLength(1);
		expect(t.rpc.sessions.size).toBe(0);
		const { entry }: { entry: string } = await deleted.json();
		expect((await t.api(`/${created.id}`)).status).toBe(404);
		const hidden = await t.socket();
		const hiddenSnapshot = hidden.events.find((event) => event.type === "state.snapshot")?.data;
		expect(hiddenSnapshot).not.toMatchObject({ conversations: expect.arrayContaining([expect.objectContaining({ id: created.convId })]) });
		const trash: { entry: string; name: string; description: string; icon: string | null }[] = await (await t.api("/trash")).json();
		expect(trash).toContainEqual({ entry, name: "Coach", description: "Practice", icon: null });
		expect((await t.api(`/trash/${encodeURIComponent(entry)}/restore`, "POST")).status).toBe(200);
		// Then restoration exposes the original conversation, not a replacement.
		const restored = await t.socket();
		const snapshot = restored.events.find((event) => event.type === "state.snapshot")?.data;
		expect(snapshot).toMatchObject({ conversations: expect.arrayContaining([expect.objectContaining({ id: created.convId, personaId: created.id })]) });
		expect(await (await t.api("/trash")).json()).toEqual([]);
		expect((await (await t.api(`/${created.id}`)).json()).name).toBe("Coach");
		expect(web.events.some((event) => event.type === "persona.updated")).toBe(true);
	});
}, 30_000);

for (const [name, response] of [
	["rejected", new Error("fixture_warnings_failed")],
	["missing", {}],
	["non-array", { warnings: {} }],
	["null", null],
] as const) test(`persona session opens when startup warnings response is ${name}`, async () => {
	await fixture(async (t) => {
		// Given a visible persona and a native peer with a failed or malformed warning response.
		const web = await t.socket();
		const persona = await t.create();
		t.rpc.startupWarnings(response);
		// When commands open its real gateway session, then optional warnings cannot reject opening.
		const opened = await fetch(`${t.base}/api/commands?conv=${persona.convId}`, { signal: AbortSignal.timeout(5000) });
		expect(opened.status).toBe(200);
		expect(t.rpc.calls.filter((call) => call.type === "open_session")).toHaveLength(1);
		expect(t.rpc.calls.filter((call) => call.type === "extension_request" && call.name === "zgw.persona_warnings")).toHaveLength(1);
		expect(web.events.filter((event) => event.type === "notice" && typeof event.data === "object"
			&& event.data !== null && "kind" in event.data && event.data.kind === "persona-warning")).toEqual([]);
	});
}, 30_000);

test("delete with a mismatched current name returns 400 without hiding the conversation", async () => {
	await fixture(async (t) => {
		// Given a visible persona.
		const persona = await t.create();
		// When the name differs by whitespace.
		const response = await t.api(`/${persona.id}/delete`, "POST", { name: `${persona.name} ` });
		// Then its conversation remains visible.
		expect(response.status).toBe(400);
		const web = await t.socket();
		expect(web.events.find((event) => event.type === "state.snapshot")?.data).toMatchObject({
			conversations: expect.arrayContaining([expect.objectContaining({ id: persona.convId })]),
		});
	});
}, 30_000);

test("delete during a running turn returns 409 and preserves the persona", async () => {
	await fixture(async (t) => {
		// Given a message admitted to a fake native peer that does not finish it.
		const persona = await t.create();
		const web = await t.socket();
		const admitted = web.wait("persona input", (event) => event.conv === persona.convId && event.type === "message.user");
		web.socket.send(JSON.stringify({ type: "input.text", conv: persona.convId, data: { text: "input" } }));
		await admitted;
		// When deletion is requested, then reject without moving files.
		expect((await t.api(`/${persona.id}/delete`, "POST", { name: persona.name })).status).toBe(409);
		expect((await t.api(`/${persona.id}`)).status).toBe(200);
		expect(existsSync(join(t.home, "personas", persona.id))).toBe(true);
	});
}, 30_000);

test("delete with an open native question returns 409 even without user input", async () => {
	await fixture(async (t) => {
		// Given an idle session and an unresolved native question.
		const persona = await t.create();
		const web = await t.socket();
		expect((await fetch(`${t.base}/api/commands?conv=${persona.convId}`, { signal: AbortSignal.timeout(5000) })).status).toBe(200);
		const question = web.wait("persona question", (event) => event.conv === persona.convId && event.type === "action.request");
		t.rpc.emitQuestion();
		await question;
		// When deleting, then preserve the persona and its pending question.
		expect((await t.api(`/${persona.id}/delete`, "POST", { name: persona.name })).status).toBe(409);
		expect((await t.api(`/${persona.id}`)).status).toBe(200);
	});
}, 30_000);

test("native close refusal preserves visibility and the source folder", async () => {
	await fixture(async (t) => {
		// Given an idle native session that refuses close.
		const persona = await t.create();
		await t.socket();
		expect((await fetch(`${t.base}/api/commands?conv=${persona.convId}`, { signal: AbortSignal.timeout(5000) })).status).toBe(200);
		t.rpc.rejectClose();
		// When deletion fails, then the definition and visible list remain intact.
		const response = await t.api(`/${persona.id}/delete`, "POST", { name: persona.name });
		expect(response.status).toBe(500);
		expect((await t.api(`/${persona.id}`)).status).toBe(200);
		expect(existsSync(join(t.home, "personas", persona.id))).toBe(true);
	});
}, 30_000);

test("deletion admission rejects concurrent input, mutation and duplicate deletion", async () => {
	await fixture(async (t) => {
		// Given an idle native session whose close acknowledgement is held by a signal.
		const persona = await t.create();
		const web = await t.socket();
		expect((await fetch(`${t.base}/api/commands?conv=${persona.convId}`, { signal: AbortSignal.timeout(5000) })).status).toBe(200);
		t.rpc.deferClose();
		const closing = t.rpc.waitForClose();
		const deletion = t.api(`/${persona.id}/delete`, "POST", { name: persona.name });
		await closing;
		try {
			// When other requests cross that admission, then no new input or file write is accepted.
			expect((await t.api(`/${persona.id}/delete`, "POST", { name: persona.name })).status).toBe(409);
			expect((await t.api(`/${persona.id}`, "PUT", { source: BASE })).status).toBe(409);
			const denied = web.wait("input rejected during delete", (event) => event.type === "error");
			web.socket.send(JSON.stringify({ type: "input.text", conv: persona.convId, data: { text: "must not run" } }));
			await denied;
			expect(t.rpc.calls.some((frame) => frame.type === "prompt")).toBe(false);
		} finally {
			t.rpc.releaseClose();
		}
		expect((await deletion).status).toBe(200);
		const denied = web.wait("input rejected after delete", (event) => event.type === "error", web.events.length);
		web.socket.send(JSON.stringify({ type: "input.text", conv: persona.convId, data: { text: "still hidden" } }));
		await denied;
		expect(t.rpc.calls.some((frame) => frame.type === "prompt")).toBe(false);
	});
}, 30_000);

test("upload rejects raw multipart path traversal and the app port denies even an enrolled device", async () => {
	await fixture(async (t) => {
		// Given a trusted persona and a separately enrolled app.
		const persona = await t.create();
		const agent = "zigmini-android/test (Android 16; Contract)";
		const { credential } = await enrollDevice(t.base, t.app, t.home, agent);
		// When a traversal filename arrives in raw multipart, then reject it.
		const boundary = "persona-contract-boundary";
		const body = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="../x"\r\nContent-Type: text/plain\r\n\r\noutside\r\n--${boundary}--\r\n`;
		const response = await fetch(`${t.base}/api/personas/${persona.id}/source`, {
			method: "POST", headers: { "content-type": `multipart/form-data; boundary=${boundary}` }, body, signal: AbortSignal.timeout(5000),
		});
		expect(response.status).toBe(400);
		expect(existsSync(join(t.home, "personas", persona.id, "knowledge/x"))).toBe(false);
		// Then all persona routes deny untrusted-device access, even after enrollment.
		for (const path of ["", "/defaults", "/trash", `/${persona.id}`, `/${persona.id}/files`]) {
			expect((await fetch(`${t.app}/api/personas${path}`, {
				headers: { "user-agent": agent, cookie: `zgw_device=${credential}` }, signal: AbortSignal.timeout(5000),
			})).status).toBe(403);
		}
	});
}, 30_000);
