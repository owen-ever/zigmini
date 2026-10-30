import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { startSessionRpc } from "../fixtures/persona-session.ts";
import { definition } from "../unit/persona-session.guards.ts";
import { connectSocket, freePort, startQuestionGateway, stopQuestionGateway, type GatewayProcess, type SocketClient } from "./question-notifications.harness.ts";

interface Persona {
	readonly id: string;
	readonly convId: string;
	readonly definitionSha: string;
	readonly stale: boolean;
}

async function fixture(run: (t: {
	readonly home: string; readonly base: string; readonly app: string; readonly appPort: number;
	readonly rpc: ReturnType<typeof startSessionRpc>;
	api(path: string, method?: string, body?: unknown): Promise<Response>;
	create(extra?: string): Promise<Persona>;
	web(): Promise<SocketClient>;
	phone(headers: Record<string, string>): Promise<SocketClient>;
	restart(change: () => void): Promise<void>;
}) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-persona-session-contract-")));
	const port = freePort(), appPort = freePort();
	const base = `http://127.0.0.1:${port}`, app = `http://127.0.0.1:${appPort}`;
	const rpc = startSessionRpc();
	const clients: SocketClient[] = [];
	let gateway: GatewayProcess | null = null;
	const api = (path: string, method = "GET", body?: unknown) => fetch(`${base}${path}`, {
		method, signal: AbortSignal.timeout(10_000),
		...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
	});
	try {
		gateway = await startQuestionGateway(home, port, appPort, rpc.url);
		await run({ home, base, app, appPort, rpc, api,
			async create(extra = "") {
				const response = await api("/api/personas", "POST", { source: definition(extra) });
				expect(response.status).toBe(201);
				return response.json();
			},
			async web() {
				const client = await connectSocket(`ws://127.0.0.1:${port}/ws`);
				clients.push(client);
				client.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "test" } }));
				await client.wait("native ready", event =>
					(event.type === "state.snapshot" && typeof event.data === "object" && event.data !== null && "omo" in event.data && event.data.omo === "ready") ||
					(event.type === "omo.status" && typeof event.data === "object" && event.data !== null && "status" in event.data && event.data.status === "ready"));
				return client;
			},
			async phone(headers) {
				const client = await connectSocket(`ws://127.0.0.1:${appPort}/ws?role=notify`, headers);
				clients.push(client);
				client.socket.send(JSON.stringify({ type: "hello", data: { client: "android", version: "test" } }));
				return client;
			},
			async restart(change) {
				for (const client of clients.splice(0)) await client.close();
				await stopQuestionGateway(gateway);
				gateway = null;
				change();
				gateway = await startQuestionGateway(home, port, appPort, rpc.url);
			},
		});
	} finally {
		try { for (const client of clients) await client.close(); }
		finally {
			try { await stopQuestionGateway(gateway); }
			finally { rpc.stop(); rmSync(home, { recursive: true, force: true }); }
		}
	}
	expect(existsSync(home)).toBe(false);
	console.log("PERSONA_SESSION_QA cleanup=gateway-exited,rpc-stopped,sockets-closed,temp-home-removed");
}

test("first web message opens the knowledge cwd with merged fake model and persona context", async () => {
	await fixture(async t => {
		// Given a trusted web conversation whose model differs from the common default.
		const web = await t.web();
		expect((await t.api("/api/personas/defaults", "PUT", { source: "---\nmodel: { provider: fake, modelId: fake-1 }\nthinking: low\n---\n" })).status).toBe(200);
		const persona = await t.create("model: { modelId: fake-2 }\nthinking: high");
		const applied = web.wait("persona applied", event => event.conv === persona.convId && event.type === "persona.applied");
		// When the first message enters through the real web transport.
		web.socket.send(JSON.stringify({ type: "input.text", conv: persona.convId, data: { text: "INPUT_FIXTURE" } }));
		await t.rpc.wait("prompt");
		// Then the fake engine observes the real open frame and the web observes its SHA.
		const open = t.rpc.calls.find(call => call.type === "open_session");
		expect(open).toMatchObject({
			cwd: join(t.home, "personas", persona.id, "knowledge"), provider: "fake", modelId: "fake-2", thinkingLevel: "high",
			kind: "interactive", context: { zgw_conv: persona.convId, zgw_role: "persona", zgw_persona: persona.id },
		});
		expect((await applied).data).toMatchObject({ sha: persona.definitionSha, at: expect.any(String), notify: false });
		expect((await (await t.api(`/api/personas/${persona.id}`)).json()).stale).toBe(false);
		expect((await t.api(`/api/personas/${persona.id}`, "PUT", { source: definition("thinking: medium") })).status).toBe(200);
		expect((await (await t.api(`/api/personas/${persona.id}`)).json()).stale).toBe(true);
		expect(t.rpc.calls.filter(call => call.type === "open_session")).toHaveLength(1);
		expect(t.rpc.calls.some(call => call.name === "zgw.set_model")).toBe(false);
		console.log("PERSONA_SESSION_QA happy=first-web-input,knowledge-cwd,persona-context,fake-model-2,thinking-high,applied-sha,stale-after-edit");
	});
}, 30_000);

test("broken definition publishes a durable web error without opening any native session", async () => {
	await fixture(async t => {
		// Given a file made invalid outside the validated editor.
		const web = await t.web();
		const persona = await t.create();
		writeFileSync(join(t.home, "personas", persona.id, "persona.md"), definition("tools: { bash: true }"));
		const failed = web.wait("definition error", event => event.conv === persona.convId && event.type === "error");
		// When the web sends input.
		web.socket.send(JSON.stringify({ type: "input.text", conv: persona.convId, data: { text: "INPUT_FIXTURE" } }));
		// Then no native call escapes the definition gate, and history contains the same error.
		const error = await failed;
		expect(error.data).toEqual({ kind: "persona-definition", message: "persona_definition_invalid" });
		expect(t.rpc.calls.filter(call => call.type === "open_session")).toHaveLength(0);
		const history = web.wait("error history", event => event.type === "history", web.events.length);
		web.socket.send(JSON.stringify({ type: "history.get", conv: persona.convId }));
		expect(JSON.stringify((await history).data)).toContain('"persona_definition_invalid"');
	});
}, 30_000);

test("deleted persona definition on gateway restart records an error and never silently opens main", async () => {
	await fixture(async t => {
		// Given an unfinished persona turn in a real gateway.
		const web = await t.web();
		const persona = await t.create("model: { provider: fake, modelId: fake-1 }");
		const opened = t.rpc.wait("prompt");
		web.socket.send(JSON.stringify({ type: "input.text", conv: persona.convId, data: { text: "INPUT_FIXTURE" } }));
		await opened;
		// When the gateway restarts after persona.md was deleted.
		await t.restart(() => unlinkSync(join(t.home, "personas", persona.id, "persona.md")));
		const restarted = await t.web();
		const history = restarted.wait("recovery error history", event => event.type === "history", restarted.events.length);
		restarted.socket.send(JSON.stringify({ type: "history.get", conv: persona.convId }));
		// Then the persisted recovery error is visible and no second open or prompt was sent.
		expect(JSON.stringify((await history).data)).toContain('"persona_definition_invalid"');
		expect(t.rpc.calls.filter(call => call.type === "open_session")).toHaveLength(1);
		expect(t.rpc.calls.filter(call => call.type === "prompt")).toHaveLength(1);
		console.log("PERSONA_SESSION_QA failure=deleted-persona-on-restart,error-in-web-history,no-open,no-main-fallback");
	});
}, 30_000);

test("notify is off by default while opted-in persona and main replies reach the approved phone", async () => {
	await fixture(async t => {
		// Given all-replies mode, an approved phone, and two distinct persona policies.
		await t.web();
		const userAgent = "zigmini-android/test (Android 16; Contract)";
		const { credential } = await enrollDevice(t.base, t.app, t.home, userAgent);
		const phone = await t.phone({ "user-agent": userAgent, cookie: `zgw_device=${credential}` });
		expect((await t.api("/api/settings/notifications", "PUT", { mode: "all-replies" })).status).toBe(200);
		const quiet = await t.create();
		const enabled = await t.create("notify: true");
		for (const conv of [quiet.convId, enabled.convId, "main"]) expect((await t.api(`/api/commands?conv=${conv}`)).status).toBe(200);
		const delivered = phone.wait("main reply barrier", event => event.type === "reply.notification" &&
			typeof event.data === "object" && event.data !== null && "conv" in event.data && event.data.conv === "main");
		// When native persisted replies arrive in order on one RPC transport.
		for (const conv of [quiet.convId, enabled.convId, "main"]) {
			t.rpc.emit({ type: "entry_appended", sessionId: `rpc-${conv}`,
				entry: { id: `entry-${conv}`, type: "message", message: { role: "assistant", stopReason: "stop", content: "ANSWER_FIXTURE" } } });
		}
		await delivered;
		// Then the positive main reply is a processing barrier for the preceding suppressed persona.
		const replies = phone.events.filter(event => event.type === "reply.notification");
		expect(replies).toHaveLength(2);
		expect(replies.map(event => event.data)).toEqual([
			expect.objectContaining({ conv: enabled.convId }), expect.objectContaining({ conv: "main" }),
		]);
		console.log("PERSONA_SESSION_QA notifications=default-off,opt-in-delivered,main-unchanged");
	});
}, 30_000);
