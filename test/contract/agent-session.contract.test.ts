import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { startSessionRpc } from "../fixtures/agent-session.ts";
import { definition } from "../unit/agent-session.guards.ts";
import { connectSocket, freePort, startQuestionGateway, stopQuestionGateway, type GatewayProcess, type SocketClient } from "./question-notifications.harness.ts";

interface Agent {
	readonly id: string;
	readonly convId: string;
	readonly definitionSha: string;
	readonly stale: boolean;
	readonly appliedSha: string | null;
	readonly staleReason?: string;
}

async function curlDetail(base: string, id: string): Promise<Agent> {
	const child = Bun.spawn(["curl", "-sS", "-i", "--max-time", "10", `${base}/api/agents/${id}`], { stdout: "pipe", stderr: "pipe" });
	const [code, raw, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
	expect([code, error]).toEqual([0, ""]);
	const [headers, body] = raw.split("\r\n\r\n");
	expect(headers).toContain("200 OK");
	const agent: Agent = JSON.parse(body ?? "");
	console.log("STALE_HTTP", JSON.stringify({ status: headers?.split("\r\n")[0], definitionSha: agent.definitionSha,
		appliedSha: agent.appliedSha, stale: agent.stale, staleReason: agent.staleReason }));
	return agent;
}

for (const change of ["model", "thinking"] as const) test(`stale QA 3/${change}: save inside open_session records a mixed snapshot`, async () => {
	await fixture(async t => {
		const web = await t.web();
		const agent = await t.create("model: { provider: fake, modelId: fake-1 }\nthinking: low");
		t.rpc.duringOpen(async () => {
			const saved = await t.api(`/api/agents/${agent.id}`, "PUT", { source:
				definition(`model: { provider: fake, modelId: ${change === "model" ? "fake-2" : "fake-1"} }\nthinking: ${change === "thinking" ? "high" : "low"}`) });
			expect(saved.status).toBe(200);
			return ((await saved.json()) as Agent).definitionSha;
		});
		const applied = web.wait("mixed applied", event => event.conv === agent.convId && event.type === "agent.applied");
		expect((await t.api(`/api/commands?conv=${agent.convId}`)).status).toBe(200);
		const event = await applied;
		expect(event.data).toMatchObject({ sha: null, mixed: true });
		expect(await curlDetail(t.base, agent.id)).toMatchObject({ stale: true, staleReason: "unknown", appliedSha: null });
		const open = t.rpc.calls.find(call => call.type === "open_session");
		expect(open).toMatchObject({ modelId: "fake-1", thinkingLevel: "low" });
		console.log("STALE_RACE", JSON.stringify({ change, openModel: open?.modelId, openThinking: open?.thinkingLevel, applied: event.data }));
	});
}, 30_000);

for (const mode of ["known", "unknown", "fresh"] as const) test(`stale QA RPC failure: ${mode} session`, async () => {
	await fixture(async t => {
		let web = await t.web();
		const agent = await t.create("thinking: low");
		if (mode === "known") {
			expect((await t.api(`/api/commands?conv=${agent.convId}`)).status).toBe(200);
			expect((await t.api(`/api/agents/${agent.id}`, "PUT", { source: definition("thinking: high") })).status).toBe(200);
		}
		if (mode !== "fresh") {
			await t.restart(() => { t.rpc.attach(true); t.rpc.rejectWarnings(); });
			web = await t.web();
		} else t.rpc.rejectWarnings();
		// When command discovery opens/attaches, the real gateway tolerates a failed extension RPC.
		expect((await t.api(`/api/commands?conv=${agent.convId}`)).status).toBe(200);
		const state = await curlDetail(t.base, agent.id);
		expect(state.stale).toBe(mode !== "fresh");
		expect(state.appliedSha).toBe(mode === "unknown" ? null : agent.definitionSha);
		if (mode === "unknown") expect(state.staleReason).toBe("unknown");
		const history = web.wait("applied history", event => event.type === "history", web.events.length);
		web.socket.send(JSON.stringify({ type: "history.get", conv: agent.convId }));
		const data = (await history).data as { events: { type: string; data: unknown }[] };
		const records = data.events.filter(event => event.type === "agent.applied");
		expect(records).toHaveLength(mode === "unknown" ? 0 : 1);
		console.log("STALE_RPC_FAILURE", JSON.stringify({ mode, appliedRecords: records.length, stale: state.stale, appliedSha: state.appliedSha }));
	});
}, 30_000);

test("stale QA 2: gateway restart reattaches A then a save of B remains stale", async () => {
	await fixture(async t => {
		await t.web();
		const agent = await t.create("thinking: low");
		t.rpc.duringOpen(() => agent.definitionSha);
		expect((await t.api(`/api/commands?conv=${agent.convId}`)).status).toBe(200);
		await t.restart(() => t.rpc.attach(true));
		await t.web();
		expect((await t.api(`/api/commands?conv=${agent.convId}`)).status).toBe(200);
		expect((await t.api(`/api/agents/${agent.id}`, "PUT", { source: definition("thinking: high") })).status).toBe(200);
		expect(await curlDetail(t.base, agent.id)).toMatchObject({ stale: true, appliedSha: agent.definitionSha });
		console.log("STALE_REATTACH gatewayRestart=true attached=true saved=B applied=A");
	});
}, 30_000);

async function fixture(run: (t: {
	readonly home: string; readonly base: string; readonly app: string; readonly appPort: number;
	readonly rpc: ReturnType<typeof startSessionRpc>;
	api(path: string, method?: string, body?: unknown): Promise<Response>;
	create(extra?: string): Promise<Agent>;
	web(): Promise<SocketClient>;
	phone(headers: Record<string, string>): Promise<SocketClient>;
	restart(change: () => void): Promise<void>;
}) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-session-contract-")));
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
				const response = await api("/api/agents", "POST", { source: definition(extra) });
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
	console.log("AGENT_SESSION_QA cleanup=gateway-exited,rpc-stopped,sockets-closed,temp-home-removed");
}

test("first web message opens the knowledge cwd with merged fake model and agent context", async () => {
	await fixture(async t => {
		// Given a trusted web conversation whose model differs from the common default.
		const web = await t.web();
		expect((await t.api("/api/agents/defaults", "PUT", { source: "---\nmodel: { provider: fake, modelId: fake-1 }\nthinking: low\n---\n" })).status).toBe(200);
		const agent = await t.create("model: { modelId: fake-2 }\nthinking: high");
		const applied = web.wait("agent applied", event => event.conv === agent.convId && event.type === "agent.applied");
		// When the first message enters through the real web transport.
		web.socket.send(JSON.stringify({ type: "input.text", conv: agent.convId, data: { text: "INPUT_FIXTURE" } }));
		await t.rpc.wait("prompt");
		// Then the fake engine observes the real open frame and the web observes its SHA.
		const open = t.rpc.calls.find(call => call.type === "open_session");
		expect(open).toMatchObject({
			cwd: join(t.home, "agents", agent.id, "knowledge"), provider: "fake", modelId: "fake-2", thinkingLevel: "high",
			kind: "interactive", context: { zgw_conv: agent.convId, zgw_role: "agent", zgw_agent: agent.id },
		});
		expect((await applied).data).toMatchObject({ sha: agent.definitionSha, at: expect.any(String), notify: false });
		expect((await (await t.api(`/api/agents/${agent.id}`)).json()).stale).toBe(false);
		expect((await t.api(`/api/agents/${agent.id}`, "PUT", { source: definition("thinking: medium") })).status).toBe(200);
		expect((await (await t.api(`/api/agents/${agent.id}`)).json()).stale).toBe(true);
		expect(t.rpc.calls.filter(call => call.type === "open_session")).toHaveLength(1);
		expect(t.rpc.calls.some(call => call.name === "zgw.set_model")).toBe(false);
		console.log("AGENT_SESSION_QA happy=first-web-input,knowledge-cwd,agent-context,fake-model-2,thinking-high,applied-sha,stale-after-edit");
	});
}, 30_000);

test("broken definition publishes a durable web error without opening any native session", async () => {
	await fixture(async t => {
		// Given a file made invalid outside the validated editor.
		const web = await t.web();
		const agent = await t.create();
		writeFileSync(join(t.home, "agents", agent.id, "agent.md"), definition("tools: { bash: true }"));
		const failed = web.wait("definition error", event => event.conv === agent.convId && event.type === "error");
		// When the web sends input.
		web.socket.send(JSON.stringify({ type: "input.text", conv: agent.convId, data: { text: "INPUT_FIXTURE" } }));
		// Then no native call escapes the definition gate, and history contains the same error.
		const error = await failed;
		expect(error.data).toEqual({ kind: "agent-definition", message: "agent_definition_invalid" });
		expect(t.rpc.calls.filter(call => call.type === "open_session")).toHaveLength(0);
		const history = web.wait("error history", event => event.type === "history", web.events.length);
		web.socket.send(JSON.stringify({ type: "history.get", conv: agent.convId }));
		expect(JSON.stringify((await history).data)).toContain('"agent_definition_invalid"');
	});
}, 30_000);

test("deleted agent definition on gateway restart records an error and never silently opens main", async () => {
	await fixture(async t => {
		// Given an unfinished agent turn in a real gateway.
		const web = await t.web();
		const agent = await t.create("model: { provider: fake, modelId: fake-1 }");
		const opened = t.rpc.wait("prompt");
		web.socket.send(JSON.stringify({ type: "input.text", conv: agent.convId, data: { text: "INPUT_FIXTURE" } }));
		await opened;
		// When the gateway restarts after agent.md was deleted.
		await t.restart(() => unlinkSync(join(t.home, "agents", agent.id, "agent.md")));
		const restarted = await t.web();
		const history = restarted.wait("recovery error history", event => event.type === "history", restarted.events.length);
		restarted.socket.send(JSON.stringify({ type: "history.get", conv: agent.convId }));
		// Then the persisted recovery error is visible and no second open or prompt was sent.
		expect(JSON.stringify((await history).data)).toContain('"agent_definition_invalid"');
		expect(t.rpc.calls.filter(call => call.type === "open_session")).toHaveLength(1);
		expect(t.rpc.calls.filter(call => call.type === "prompt")).toHaveLength(1);
		console.log("AGENT_SESSION_QA failure=deleted-agent-on-restart,error-in-web-history,no-open,no-main-fallback");
	});
}, 30_000);

test("notify is off by default while opted-in agent and main replies reach the approved phone", async () => {
	await fixture(async t => {
		// Given all-replies mode, an approved phone, and two distinct agent policies.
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
		// Then the positive main reply is a processing barrier for the preceding suppressed agent.
		const replies = phone.events.filter(event => event.type === "reply.notification");
		expect(replies).toHaveLength(2);
		expect(replies.map(event => event.data)).toEqual([
			expect.objectContaining({ conv: enabled.convId }), expect.objectContaining({ conv: "main" }),
		]);
		console.log("AGENT_SESSION_QA notifications=default-off,opt-in-delivered,main-unchanged");
	});
}, 30_000);
