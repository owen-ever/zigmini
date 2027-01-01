import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { startSessionRpc } from "../fixtures/agent-session.ts";
import { deepStrictEqual } from "node:assert/strict";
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

async function curlModel(base: string, path = "/api/model", payload?: unknown) {
	const child = Bun.spawn(["curl", "-sS", "-i", "--max-time", "10",
		...(payload === undefined ? [] : ["-X", "PUT", "-H", "content-type: application/json", "--data", JSON.stringify(payload)]),
		`${base}${path}`], { stdout: "pipe", stderr: "pipe" });
	const [code, raw, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
	expect([code, error]).toEqual([0, ""]);
	const [headers, body] = raw.split("\r\n\r\n");
	console.log("MODEL_HTTP", JSON.stringify({ path, payload, raw }));
	return { status: Number(headers?.split(" ")[1]), data: JSON.parse(body ?? "") };
}

test("A12 main model HTTP and event data preserve the captured contract", async () => {
	await fixture(async t => {
		// Given the same synthetic catalog and clean main session on both sides of the change.
		const web = await t.web();
		const before = await curlModel(t.base);
		const changed = web.wait("main model changed", e => e.type === "model.changed");
		// When the original no-query JSON PUT chooses the exact provider/model pair.
		const put = await curlModel(t.base, "/api/model", { provider: "provider-a", modelId: "model-y" });
		const event = await changed;
		const after = await curlModel(t.base);
		// Then neither the API nor any field in model.changed.data differs from the pinned capture, but for the field of improvement 1031.
		const capture = { before, put, after, eventData: event.data };
		console.log("MAIN_CONTRACT_CAPTURE", JSON.stringify(capture));
		const baseline = join(import.meta.dir, "../../.omo/evidence/agent-model348-middlebug-20261114/models/main-contract-before.json");
		expect(existsSync(baseline)).toBe(true);
		const pinned = JSON.parse(await Bun.file(baseline).text()).capture;
		// Improvement 1031 added one field: the thinking levels of main's current model. The engine of this fixture names none.
		const withLevels = (data: object) => ({ ...data, thinkingLevels: [] });
		const answered = (reply: { status: number; data: object }) => ({ ...reply, data: withLevels(reply.data) });
		deepStrictEqual(capture, { before: answered(pinned.before), put: answered(pinned.put), after: answered(pinned.after), eventData: withLevels(pinned.eventData) });
		expect(put.status).toBe(200);
		expect(after.data.current).toEqual({ provider: "provider-a", id: "model-y", name: "Model Y A" });
	});
}, 30_000);

test("A01 A02 A03 A05 scoped HTTP reads and global PUT isolate live session models", async () => {
	await fixture(async t => {
		// Given main, inherited, own, same-valued, cleared and common dedicated sessions.
		const web = await t.web();
		const global = await t.create();
		await barrier(t, "main");
		await barrier(t, global.convId);
		const own = await t.create("model: { provider: provider-b, modelId: model-x }");
		const same = await t.create("model: { provider: provider-a, modelId: model-x }");
		const cleared = await t.create("model: { provider: provider-b, modelId: model-x }");
		for (const agent of [own, same, cleared]) await barrier(t, agent.convId);
		expect((await t.api(`/api/agents/${cleared.id}`, "PUT", { source: definition() })).status).toBe(200);
		expect((await t.api("/api/agents/defaults", "PUT", { source: "---\nmodel: { provider: provider-b, modelId: model-x }\n---\n" })).status).toBe(200);
		const common = await t.create();
		await barrier(t, common.convId);
		const unstarted = await t.create("model: { modelId: model-y }");
		const unstartedInfo = await curlModel(t.base, `/api/model?conv=${unstarted.convId}`);
		expect(unstartedInfo.data).toMatchObject({ conv: unstarted.convId, source: "dedicated", current: null,
			pending: null, sessionActive: false, dedicated: { provider: "provider-b", id: "model-y" } });
		expect(opens(t.rpc).filter(c => typeof c.context === "object" && c.context !== null &&
			"zgw_conv" in c.context && c.context.zgw_conv === unstarted.convId)).toHaveLength(0);
		const initial = await curlModel(t.base, "/api/model");
		const scopedBefore = [];
		for (const agent of [global, own, same, cleared, common]) {
			scopedBefore.push(await curlModel(t.base, `/api/model?conv=${agent.convId}`));
		}
		const frameMark = t.rpc.calls.length;
		const changed = web.wait("global change", e => e.type === "model.changed", web.events.length);
		// When the original global JSON PUT is used.
		const result = await curlModel(t.base, "/api/model", { provider: "provider-a", modelId: "model-y" });
		expect(result.status).toBe(200);
		await changed;
		// Then both RPC recipients and actual subsequent state prove the same isolation. The shared default set above now
		// designates every agent, so the once-inheriting session leaves global changes too (command25 N4); an undesignated
		// inheriting session still follows them in the C21-q2 case below.
		const frames = t.rpc.calls.slice(frameMark).filter(c => c.name === "zgw.set_model");
		expect(frames.map(c => c.sessionId)).toEqual(["rpc-main"]);
		const scopedAfter = [];
		for (const agent of [global, own, same, cleared, common]) {
			const response = await curlModel(t.base, `/api/model?conv=${agent.convId}`);
			// Command21 q1/q4: the header follows the current merged definition, which now designates every agent,
			// and no open agent session took the global change (N4).
			expect(response.data).toMatchObject({ conv: agent.convId, sessionActive: true, source: "dedicated", current: { id: "model-x" } });
			scopedAfter.push(response);
		}
		expect((await curlModel(t.base)).data.current.id).toBe("model-y");
		console.log("MODEL_HAPPY", JSON.stringify({ convs: { global: global.convId, own: own.convId, same: same.convId,
			cleared: cleared.convId, common: common.convId, unstarted: unstarted.convId }, initial, scopedBefore, scopedAfter, frames,
			states: Object.fromEntries(["main", global.convId, own.convId, same.convId, cleared.convId, common.convId]
				.map(conv => [conv, t.rpc.modelState(conv)])) }));
	});
}, 30_000);

test("A11 model HTTP failures preserve scope, current and pending without fallback", async () => {
	await fixture(async t => {
		// Given an unstarted private agent; rejected scope writes must precede every RPC.
		await t.web();
		const agent = await t.create();
		const designated = await t.create("model: { provider: provider-b, modelId: model-x }");
		const mark = t.rpc.calls.length;
		// Command21 q1: a designated conversation refuses a header change before any RPC.
		const scoped = await curlModel(t.base, `/api/model?conv=${designated.convId}`, { provider: "provider-a", modelId: "model-y" });
		expect(scoped).toEqual({ status: 409, data: { error: "model_designated" } });
		expect(t.rpc.calls).toHaveLength(mark);
		const missing = await curlModel(t.base, "/api/model?conv=invalid-conv");
		expect(missing.status).toBe(404);
		expect(t.rpc.calls).toHaveLength(mark);
		expect((await t.api(`/api/agents/${agent.id}/delete`, "POST", { name: "Coach" })).status).toBe(200);
		const archived = await curlModel(t.base, `/api/model?conv=${agent.convId}`);
		expect(archived.status).toBe(404);
		expect(t.rpc.calls).toHaveLength(mark);
		const active = await t.create();
		await barrier(t, active.convId);
		// A fresh open proves no rejected scoped write changed the persistent creation default.
		expect(opens(t.rpc)[0]?.provider).toBeUndefined();
		const badPair = await curlModel(t.base, "/api/model", { provider: "provider-b", modelId: "model-y" });
		expect(badPair.status).toBe(400);
		const malformed = await curlModel(t.base, "/api/model", { provider: {}, modelId: "model-y" });
		expect(malformed).toEqual({ status: 400, data: { error: "provider_and_model_required" } });
		t.rpc.switchMode("main", "pending");
		const held = await curlModel(t.base, "/api/model", { provider: "provider-a", modelId: "model-y" });
		expect(held.data).toMatchObject({ current: { id: "model-x" }, pending: { id: "model-y" } });
		t.rpc.switchMode("main", "reject");
		// When native authentication refuses the next valid choice.
		const rejected = await curlModel(t.base, "/api/model", { provider: "provider-b", modelId: "model-x" });
		expect(rejected.status).toBe(503);
		const actual = await curlModel(t.base);
		expect(actual.data).toMatchObject({ current: { id: "model-x" }, pending: { id: "model-y" } });
		t.rpc.failState(active.convId);
		const failedRead = await curlModel(t.base, `/api/model?conv=${active.convId}`);
		expect(failedRead).toEqual({ status: 503, data: { error: "model_state_unavailable" } });
		// Then failures never substitute main for the selected agent or claim a native rollback.
		console.log("MODEL_FAILURE", JSON.stringify({ convs: { archived: agent.convId, active: active.convId },
			scoped, missing, archived, badPair, malformed, held, rejected, actual, failedRead, calls: t.rpc.calls,
			states: { main: t.rpc.modelState("main"), agent: t.rpc.modelState(active.convId) } }));
	});
}, 30_000);

test("C21-q2 a conversation-scoped PUT changes only that agent session and leaves main contracts alone", async () => {
	await fixture(async t => {
		// Given main and two open undesignated agents.
		const web = await t.web();
		const mine = await t.create(), other = await t.create();
		for (const conv of ["main", mine.convId, other.convId]) await barrier(t, conv);
		const frameMark = t.rpc.calls.length, eventMark = web.events.length;
		// When the scoped JSON PUT picks provider B's model for one conversation.
		const result = await curlModel(t.base, `/api/model?conv=${mine.convId}`, { provider: "provider-b", modelId: "model-x" });
		expect(result.status).toBe(200);
		expect(result.data).toMatchObject({ conv: mine.convId, source: "conversation", current: { provider: "provider-b" },
			choice: { provider: "provider-b", id: "model-x" } });
		// Then only its session switched; main and the other agent keep the global model.
		expect(t.rpc.calls.slice(frameMark).filter(c => c.name === "zgw.set_model").map(c => c.sessionId)).toEqual([`rpc-${mine.convId}`]);
		expect((await curlModel(t.base)).data.current).toEqual({ provider: "provider-a", id: "model-x", name: "Model X A" });
		expect((await curlModel(t.base, `/api/model?conv=${other.convId}`)).data).toMatchObject({ source: "global", current: { provider: "provider-a" } });
		// And the next main change emits exactly one model.changed (none from the scoped change) and skips the scoped session.
		const changed = web.wait("main model changed", e => e.type === "model.changed", eventMark);
		expect((await curlModel(t.base, "/api/model", { provider: "provider-a", modelId: "model-y" })).status).toBe(200);
		const event = await changed;
		expect(web.events.slice(eventMark).filter(e => e.type === "model.changed")).toHaveLength(1);
		expect(event.data).toMatchObject({ current: { id: "model-y" } });
		expect(t.rpc.modelState(mine.convId)?.model?.provider).toBe("provider-b");
		expect(t.rpc.modelState(other.convId)?.model?.id).toBe("model-y");
		console.log("MODEL_CONVERSATION", JSON.stringify({ convs: { mine: mine.convId, other: other.convId }, result,
			frames: t.rpc.calls.slice(frameMark).filter(c => c.name === "zgw.set_model") }));
	});
}, 30_000);

async function curlDeleteModel(base: string, path: string) {
	const child = Bun.spawn(["curl", "-sS", "-i", "--max-time", "10", "-X", "DELETE", `${base}${path}`], { stdout: "pipe", stderr: "pipe" });
	const [code, raw, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
	expect([code, error]).toEqual([0, ""]);
	const [headers, body] = raw.split("\r\n\r\n");
	console.log("MODEL_HTTP_DELETE", JSON.stringify({ path, raw }));
	return { status: Number(headers?.split(" ")[1]), data: JSON.parse(body ?? "") };
}

test("C27 follow-global DELETE reverts one agent conversation and refuses main, designated and missing scopes", async () => {
	await fixture(async t => {
		// Given main and an open undesignated agent on its own choice, plus a designated agent.
		await t.web();
		const mine = await t.create(), locked = await t.create("model: { provider: provider-b, modelId: model-x }");
		for (const conv of ["main", mine.convId]) await barrier(t, conv);
		expect((await curlModel(t.base, `/api/model?conv=${mine.convId}`, { provider: "provider-b", modelId: "model-x" })).status).toBe(200);
		const mark = t.rpc.calls.length;
		// When follow-global is asked for main, a designated conversation and a missing one.
		const refused = [await curlDeleteModel(t.base, "/api/model"), await curlDeleteModel(t.base, `/api/model?conv=${locked.convId}`),
			await curlDeleteModel(t.base, "/api/model?conv=invalid-conv")];
		// Then each is refused before any RPC, and the unchanged main contract has no DELETE.
		expect(refused.map(r => [r.status, r.data.error])).toEqual([[400, "model_change_scope_unsupported"], [409, "model_designated"], [404, "unknown_conversation"]]);
		expect(t.rpc.calls).toHaveLength(mark);
		// And the agent's DELETE drops its choice and moves its open session to main's model.
		const reverted = await curlDeleteModel(t.base, `/api/model?conv=${mine.convId}`);
		expect(reverted).toMatchObject({ status: 200, data: { conv: mine.convId, source: "global", choice: null, current: { provider: "provider-a", id: "model-x" } } });
		expect(t.rpc.calls.slice(mark).filter(c => c.name === "zgw.set_model").map(c => c.sessionId)).toEqual([`rpc-${mine.convId}`]);
		console.log("MODEL_FOLLOW_GLOBAL", JSON.stringify({ convs: { mine: mine.convId, locked: locked.convId }, refused, reverted }));
	});
}, 30_000);

test("A05 private scoped model HTTP is absent on the enrolled app port", async () => {
	await fixture(async t => {
		// Given a valid app credential, which still grants no access to private agent conversations.
		await t.web();
		const agent = await t.create("model: { provider: provider-b, modelId: model-x }");
		const userAgent = "zigmini-android/test (Android 16; Contract)";
		const { credential } = await enrollDevice(t.base, t.app, t.home, userAgent);
		const mark = t.rpc.calls.length;
		// When the authenticated app requests a private conversation's scoped model.
		const response = await fetch(`${t.app}/api/model?conv=${agent.convId}`, {
			headers: { "user-agent": userAgent, cookie: `zgw_device=${credential}` }, signal: AbortSignal.timeout(10_000),
		});
		const body = await response.json();
		// Then credentials do not expose the conversation or cause any native open/read.
		expect([response.status, body]).toEqual([404, { error: "unknown_conversation" }]);
		expect(t.rpc.calls).toHaveLength(mark);
		console.log("MODEL_PRIVATE", JSON.stringify({ conv: agent.convId, status: response.status, body, rpcDelta: t.rpc.calls.length - mark }));
	});
}, 30_000);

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
		gateway = await startQuestionGateway(home, port, appPort, rpc.url, { agentsOpen: true });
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
				gateway = await startQuestionGateway(home, port, appPort, rpc.url, { agentsOpen: true });
			},
		});
	} finally {
		try { for (const client of clients) await client.close(); }
		finally {
			try { await stopQuestionGateway(gateway); }
			finally {
				rpc.stop();
				for (const released of [port, appPort, Number(new URL(rpc.url).port)]) {
					const probe = Bun.serve({ hostname: "127.0.0.1", port: released, fetch: () => new Response() });
					probe.stop(true);
				}
				console.log("MODEL_CLEANUP", JSON.stringify({ ports: [port, appPort, Number(new URL(rpc.url).port)], released: true }));
				// Bug 469: removed here. A rename to retired-* waited for a caller's temp root to go, and test:all had none.
				removeOwnedTemp(home);
			}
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

const opens = (rpc: ReturnType<typeof startSessionRpc>) => rpc.calls.filter(call => call.type === "open_session");
const role = (call: Record<string, unknown>) => (call.context as { zgw_role?: string } | undefined)?.zgw_role;

/** Frames reach the fake engine in order: a later get_commands proves an early open would already be recorded. */
async function barrier(t: { api(path: string): Promise<Response>; rpc: ReturnType<typeof startSessionRpc> }, conv: string): Promise<void> {
	const count = t.rpc.calls.filter(call => call.type === "get_commands").length;
	expect((await t.api(`/api/commands?conv=${conv}`)).status).toBe(200);
	await t.rpc.wait("get_commands", count + 1);
}

test("rotation with open:true opens the agent's next session at once and applies the saved definition", async () => {
	await fixture(async t => {
		// Given open agent and main sessions, and an agent definition saved after its session opened.
		const web = await t.web();
		const agent = await t.create("thinking: low");
		for (const conv of [agent.convId, "main"]) expect((await t.api(`/api/commands?conv=${conv}`)).status).toBe(200);
		const saved = await t.api(`/api/agents/${agent.id}`, "PUT", { source: definition("thinking: high") });
		expect(saved.status).toBe(200);
		const sha = ((await saved.json()) as Agent).definitionSha;
		expect((await curlDetail(t.base, agent.id)).stale).toBe(true);
		t.rpc.duringOpen(frame => frame.thinkingLevel === "high" ? sha : undefined);
		const before = opens(t.rpc).length;
		const prompts = t.rpc.calls.filter(call => call.type === "prompt").length;
		const rotated = web.wait("agent rotated", event => event.conv === agent.convId && event.type === "session.rotated");
		// When the web asks for a rotation that opens the next session at once.
		web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: agent.convId, open: true }));
		await rotated;
		await barrier(t, "main");
		// Then exactly one new open carries the edit without any user message, and the API no longer reports stale.
		const opened = opens(t.rpc).slice(before);
		expect(opened.map(call => [role(call), call.thinkingLevel])).toEqual([["agent", "high"]]);
		expect(t.rpc.calls.filter(call => call.type === "prompt")).toHaveLength(prompts);
		// The wait scans events already received, so registering it here cannot miss the record.
		const event = await web.wait("saved definition applied", event => event.conv === agent.convId && event.type === "agent.applied" &&
			typeof event.data === "object" && event.data !== null && "sha" in event.data && event.data.sha === sha);
		expect(event.data).toMatchObject({ sha, notify: false });
		const after = await curlDetail(t.base, agent.id);
		expect(after).toMatchObject({ stale: false, appliedSha: sha, definitionSha: sha });
		console.log("AGENT_OPEN_QA", JSON.stringify({ case: "open-true", newOpenSession: opened.length, prompts: t.rpc.calls.filter(call => call.type === "prompt").length - prompts,
			appliedEvents: web.events.filter(e => e.conv === agent.convId && e.type === "agent.applied").length, appliedShaMatchesSaved: (event.data as { sha?: string }).sha === sha, stale: after.stale }));
	});
}, 30_000);

test("rotation without open, main with open:true and a malformed open never open a session early", async () => {
	await fixture(async t => {
		// Given open agent and main sessions.
		const web = await t.web();
		const agent = await t.create();
		for (const conv of [agent.convId, "main"]) expect((await t.api(`/api/commands?conv=${conv}`)).status).toBe(200);
		const start = opens(t.rpc).length;
		// When open is present but not true, the request is refused before any rotation.
		const refused = web.wait("malformed open refused", event => event.conv === agent.convId && event.type === "error");
		web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: agent.convId, open: "x" }));
		expect((await refused).data).toEqual({ message: "invalid_open" });
		expect(t.rpc.calls.filter(call => call.type === "close_session")).toHaveLength(0);
		// When the agent rotates without open, nothing opens until the next input (today's behaviour).
		const agentRotated = web.wait("agent rotated", event => event.conv === agent.convId && event.type === "session.rotated");
		web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: agent.convId }));
		await agentRotated;
		await barrier(t, "main");
		expect(opens(t.rpc)).toHaveLength(start);
		// When main rotates with open:true, main keeps its rotation behaviour and opens nothing.
		const mainRotated = web.wait("main rotated", event => event.conv === "main" && event.type === "session.rotated");
		web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main", open: true }));
		await mainRotated;
		await barrier(t, agent.convId);
		// Then the only new open is the barrier's agent open; no main open and no error.
		const later = opens(t.rpc).slice(start);
		expect(later.map(role)).toEqual(["agent"]);
		expect(web.events.filter(e => e.type === "error")).toHaveLength(1);
		console.log("AGENT_OPEN_QA", JSON.stringify({ case: "no-early-open", malformed: "invalid_open", openAbsentNewOpenSession: 0, mainOpenTrueNewOpenSession: later.filter(c => role(c) === "main").length }));
	});
}, 30_000);

test("rotation with open:true reports agent_open_failed when the next session cannot open", async () => {
	await fixture(async t => {
		// Given an open agent session and an engine that now refuses opens.
		const web = await t.web();
		const agent = await t.create();
		expect((await t.api(`/api/commands?conv=${agent.convId}`)).status).toBe(200);
		const applied = web.events.filter(e => e.conv === agent.convId && e.type === "agent.applied").length;
		t.rpc.rejectOpen();
		const rotated = web.wait("agent rotated", event => event.conv === agent.convId && event.type === "session.rotated");
		const failed = web.wait("open failure", event => event.conv === agent.convId && event.type === "error");
		// When the rotation asks to open the next session.
		web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: agent.convId, open: true }));
		// Then the rotation stands and the web gets the stable failure code, with nothing applied.
		await rotated;
		expect((await failed).data).toEqual({ message: "agent_open_failed" });
		expect(web.events.filter(e => e.conv === agent.convId && e.type === "agent.applied")).toHaveLength(applied);
		console.log("AGENT_OPEN_QA", JSON.stringify({ case: "open-failed", error: "agent_open_failed", rotated: true }));
	});
}, 30_000);

test("rotation with open:true during a running turn is refused with the stable code turn_running and opens nothing", async () => {
	await fixture(async t => {
		// Given an agent turn the engine double keeps running (agent_start, never agent_end).
		const web = await t.web();
		const agent = await t.create();
		web.socket.send(JSON.stringify({ type: "input.text", conv: agent.convId, data: { text: "INPUT_FIXTURE" } }));
		await t.rpc.wait("prompt");
		const running = web.wait("turn running", event => event.conv === agent.convId && event.type === "activity.updated");
		t.rpc.emit({ type: "agent_start", sessionId: `rpc-${agent.convId}` });
		await running;
		const before = opens(t.rpc).length;
		const refused = web.wait("held rotation", event => event.conv === agent.convId && event.type === "error");
		// When the web asks to rotate and open at once.
		web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: agent.convId, open: true }));
		// Then the refusal keeps its sentence and adds the code the web reads; no rotation and no open follow.
		const data = (await refused).data as { message?: unknown; code?: unknown };
		expect(data.code).toBe("turn_running");
		expect(typeof data.message).toBe("string");
		await barrier(t, "main");
		expect(web.events.filter(e => e.conv === agent.convId && e.type === "session.rotated")).toHaveLength(0);
		expect(opens(t.rpc).slice(before).filter(call => role(call) === "agent")).toHaveLength(0);
		console.log("AGENT_OPEN_QA", JSON.stringify({ case: "turn-running", code: data.code, rotated: false }));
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
