import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { BASE } from "../unit/agent-api.guards.ts";
import { connectSocket, freePort, startQuestionGateway, stopQuestionGateway, type GatewayProcess, type SocketClient } from "./question-notifications.harness.ts";
import { startAgentRpc } from "./agent-api.harness.ts";

interface Agent {
	readonly id: string;
	readonly convId: string;
	readonly name: string;
	readonly source: string;
	readonly definitionSha: string;
	readonly stale: boolean;
}

async function fixture(run: (t: {
	readonly home: string; readonly base: string; readonly app: string; readonly rpc: ReturnType<typeof startAgentRpc>;
	api(path?: string, method?: string, body?: unknown): Promise<Response>;
	create(): Promise<Agent>;
	socket(): Promise<SocketClient>;
}) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-contract-")));
	const port = freePort(), lan = freePort();
	const base = `http://127.0.0.1:${port}`, app = `http://127.0.0.1:${lan}`;
	const rpc = startAgentRpc();
	let gateway: GatewayProcess | null = null;
	const sockets: SocketClient[] = [];
	const api = (path = "", method = "GET", body?: unknown) => fetch(`${base}/api/agents${path}`, {
		method, signal: AbortSignal.timeout(5000),
		...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
	});
	try {
		gateway = await startQuestionGateway(home, port, lan, rpc.url, { agentsOpen: true });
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
		expect(createdEvent.data).toMatchObject({ id: created.convId, agentId: created.id });
		expect(created.stale).toBe(false);
		expect(created.definitionSha).toMatch(/^[a-f0-9]{64}$/);
		const saved = await t.api(`/${created.id}`, "PUT", { source: BASE.replace("name: Interviewer", "name: Coach") });
		expect(saved.status).toBe(200);
		expect((await saved.json()).name).toBe("Coach");
		expect((await t.api("/defaults", "PUT", { source: "---\nnotify: true\n---\n" })).status).toBe(200);
		expect((await (await t.api("/defaults")).json()).source).toContain("notify: true");
		// The defaults answer and the detail carry the layer as the gateway parsed it, flow style included (todo 12 fix 2).
		const flow = "---\n{notify: true}\n---\n";
		expect(await (await t.api("/defaults", "PUT", { source: flow })).json()).toMatchObject({ source: flow, fields: { notify: true } });
		expect((await (await t.api(`/${created.id}`)).json()).defaultsFields).toEqual({ notify: true });
		// The preview evaluates a text over HTTP as a save would (the current defaults.md under it) and writes nothing (todo 12 fix 3).
		expect(await (await t.api("/preview", "POST", { source: "---\n{name: Flow, description: d, tools: {web: true}}\n---\nRole\n" })).json()).toMatchObject({ valid: true, fields: { tools: { web: true }, notify: true }, origins: { "tools.web": "agent", notify: "defaults" } });
		expect(await (await t.api("/preview", "POST", { source: "---\ntools: [\n---\n" })).json()).toEqual({ valid: false, error: "invalid_agent_definition", field: "frontmatter" });
		// A new agent's text without a name or description yet is evaluated over HTTP too, and the answer carries no placeholder for them (agent-ux int).
		const fresh = await (await t.api("/preview", "POST", { source: "---\ntools:\n  web: true\n---\n", kind: "new" })).json();
		expect(fresh).toMatchObject({ valid: true, fields: { tools: { web: true }, notify: true }, origins: { "tools.web": "agent", notify: "defaults" } });
		expect([fresh.fields.name, fresh.fields.description]).toEqual([undefined, undefined]);
		expect(await (await t.api("/preview", "POST", { source: "---\n---\n" })).json()).toEqual({ valid: false, error: "invalid_agent_definition", field: "name" });
		expect(await (await t.api("/preview", "POST", { source: "---\ntools: [\n---\n", kind: "new" })).json()).toEqual({ valid: false, error: "invalid_agent_definition", field: "frontmatter" });
		expect(await (await t.api()).json()).toHaveLength(1);
		const form = new FormData();
		form.append("file", new File(["document"], "reference.txt"));
		const beforeUpload = Date.now();
		const uploaded = await fetch(`${t.base}/api/agents/${created.id}/source`, { method: "POST", body: form, signal: AbortSignal.timeout(5000) });
		expect(uploaded.status).toBe(201);
		const clone: Agent = await (await t.api(`/${created.id}/clone`, "POST")).json();
		expect(clone.id).not.toBe(created.id);
		expect(clone.convId).not.toBe(created.convId);
		expect(clone.name).toBe("Coach copy");
		const files: { path: string; type: string; size: number; area: string; modifiedAt: string | null; origin?: string }[] = await (await t.api(`/${clone.id}/files`)).json();
		// The copied source/ row keeps its shape and carries the file's modification time (todo 17): an ISO instant between the upload and now.
		const reference = files.find((row) => row.path === "source/reference.txt");
		expect(reference).toMatchObject({ path: "source/reference.txt", type: "file", size: 8, area: "source" });
		expect(Object.keys(reference ?? {}).sort()).toEqual(["area", "modifiedAt", "origin", "path", "size", "type"]);
		expect(reference?.origin).toBe("user-upload");
		expect(typeof reference?.modifiedAt).toBe("string");
		expect(new Date(reference!.modifiedAt!).toISOString()).toBe(reference!.modifiedAt!);
		expect(Date.parse(reference!.modifiedAt!)).toBeGreaterThanOrEqual(beforeUpload - 1000);
		expect(Date.parse(reference!.modifiedAt!)).toBeLessThanOrEqual(Date.now() + 1000);
		expect(files.find((row) => row.type === "directory")?.modifiedAt).toBeNull();
		const rows: Record<string, unknown>[] = await (await t.api()).json();
		expect(rows).toHaveLength(2);
		expect(Object.keys(rows[0] ?? {}).sort()).toEqual(["appliedSha", "convId", "definitionSha", "description", "icon", "id", "name", "stale"]);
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
		expect(snapshot).toMatchObject({ conversations: expect.arrayContaining([expect.objectContaining({ id: created.convId, agentId: created.id })]) });
		expect(await (await t.api("/trash")).json()).toEqual([]);
		expect((await (await t.api(`/${created.id}`)).json()).name).toBe("Coach");
		expect(web.events.some((event) => event.type === "agent.updated")).toBe(true);
	});
}, 30_000);

for (const [name, response] of [
	["rejected", new Error("fixture_warnings_failed")],
	["missing", {}],
	["non-array", { warnings: {} }],
	["null", null],
] as const) test(`agent session opens when startup warnings response is ${name}`, async () => {
	await fixture(async (t) => {
		// Given a visible agent and a native peer with a failed or malformed warning response.
		const web = await t.socket();
		const agent = await t.create();
		t.rpc.startupWarnings(response);
		// When commands open its real gateway session, then optional warnings cannot reject opening.
		const opened = await fetch(`${t.base}/api/commands?conv=${agent.convId}`, { signal: AbortSignal.timeout(5000) });
		expect(opened.status).toBe(200);
		expect(t.rpc.calls.filter((call) => call.type === "open_session")).toHaveLength(1);
		expect(t.rpc.calls.filter((call) => call.type === "extension_request" && call.name === "zgw.agent_warnings")).toHaveLength(1);
		expect(web.events.filter((event) => event.type === "notice" && typeof event.data === "object"
			&& event.data !== null && "kind" in event.data && event.data.kind === "agent-warning")).toEqual([]);
	});
}, 30_000);

test("delete with a mismatched current name returns 400 without hiding the conversation", async () => {
	await fixture(async (t) => {
		// Given a visible agent.
		const agent = await t.create();
		// When the name differs by whitespace.
		const response = await t.api(`/${agent.id}/delete`, "POST", { name: `${agent.name} ` });
		// Then its conversation remains visible.
		expect(response.status).toBe(400);
		const web = await t.socket();
		expect(web.events.find((event) => event.type === "state.snapshot")?.data).toMatchObject({
			conversations: expect.arrayContaining([expect.objectContaining({ id: agent.convId })]),
		});
	});
}, 30_000);

test("delete during a running turn returns 409 and preserves the agent", async () => {
	await fixture(async (t) => {
		// Given a message admitted to a fake native peer that does not finish it.
		const agent = await t.create();
		const web = await t.socket();
		const admitted = web.wait("agent input", (event) => event.conv === agent.convId && event.type === "message.user");
		web.socket.send(JSON.stringify({ type: "input.text", conv: agent.convId, data: { text: "input" } }));
		await admitted;
		// When deletion is requested, then reject without moving files.
		expect((await t.api(`/${agent.id}/delete`, "POST", { name: agent.name })).status).toBe(409);
		expect((await t.api(`/${agent.id}`)).status).toBe(200);
		expect(existsSync(join(t.home, "agents", agent.id))).toBe(true);
	});
}, 30_000);

test("delete with an open native question returns 409 even without user input", async () => {
	await fixture(async (t) => {
		// Given an idle session and an unresolved native question.
		const agent = await t.create();
		const web = await t.socket();
		expect((await fetch(`${t.base}/api/commands?conv=${agent.convId}`, { signal: AbortSignal.timeout(5000) })).status).toBe(200);
		const question = web.wait("agent question", (event) => event.conv === agent.convId && event.type === "action.request");
		t.rpc.emitQuestion();
		await question;
		// When deleting, then preserve the agent and its pending question.
		expect((await t.api(`/${agent.id}/delete`, "POST", { name: agent.name })).status).toBe(409);
		expect((await t.api(`/${agent.id}`)).status).toBe(200);
	});
}, 30_000);

test("native close refusal preserves visibility and the source folder", async () => {
	await fixture(async (t) => {
		// Given an idle native session that refuses close.
		const agent = await t.create();
		await t.socket();
		expect((await fetch(`${t.base}/api/commands?conv=${agent.convId}`, { signal: AbortSignal.timeout(5000) })).status).toBe(200);
		t.rpc.rejectClose();
		// When deletion fails, then the definition and visible list remain intact.
		const response = await t.api(`/${agent.id}/delete`, "POST", { name: agent.name });
		expect(response.status).toBe(500);
		expect((await t.api(`/${agent.id}`)).status).toBe(200);
		expect(existsSync(join(t.home, "agents", agent.id))).toBe(true);
	});
}, 30_000);

test("deletion admission rejects concurrent input, mutation and duplicate deletion", async () => {
	await fixture(async (t) => {
		// Given an idle native session whose close acknowledgement is held by a signal.
		const agent = await t.create();
		const web = await t.socket();
		expect((await fetch(`${t.base}/api/commands?conv=${agent.convId}`, { signal: AbortSignal.timeout(5000) })).status).toBe(200);
		t.rpc.deferClose();
		const closing = t.rpc.waitForClose();
		const deletion = t.api(`/${agent.id}/delete`, "POST", { name: agent.name });
		await closing;
		try {
			// When other requests cross that admission, then no new input or file write is accepted.
			expect((await t.api(`/${agent.id}/delete`, "POST", { name: agent.name })).status).toBe(409);
			expect((await t.api(`/${agent.id}`, "PUT", { source: BASE })).status).toBe(409);
			const denied = web.wait("input rejected during delete", (event) => event.type === "error");
			web.socket.send(JSON.stringify({ type: "input.text", conv: agent.convId, data: { text: "must not run" } }));
			await denied;
			expect(t.rpc.calls.some((frame) => frame.type === "prompt")).toBe(false);
		} finally {
			t.rpc.releaseClose();
		}
		expect((await deletion).status).toBe(200);
		const denied = web.wait("input rejected after delete", (event) => event.type === "error", web.events.length);
		web.socket.send(JSON.stringify({ type: "input.text", conv: agent.convId, data: { text: "still hidden" } }));
		await denied;
		expect(t.rpc.calls.some((frame) => frame.type === "prompt")).toBe(false);
	});
}, 30_000);

test("upload rejects raw multipart path traversal and the app port denies even an enrolled device", async () => {
	await fixture(async (t) => {
		// Given a trusted agent and a separately enrolled app.
		const agent = await t.create();
		const userAgent = "zigmini-android/test (Android 16; Contract)";
		const { credential } = await enrollDevice(t.base, t.app, t.home, userAgent);
		// When a traversal filename arrives in raw multipart, then reject it.
		const boundary = "agent-contract-boundary";
		const body = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="../x"\r\nContent-Type: text/plain\r\n\r\noutside\r\n--${boundary}--\r\n`;
		const response = await fetch(`${t.base}/api/agents/${agent.id}/source`, {
			method: "POST", headers: { "content-type": `multipart/form-data; boundary=${boundary}` }, body, signal: AbortSignal.timeout(5000),
		});
		expect(response.status).toBe(400);
		expect(existsSync(join(t.home, "agents", agent.id, "knowledge/x"))).toBe(false);
		// Then all agent routes deny untrusted-device access, even after enrollment.
		for (const path of ["", "/defaults", "/preview", "/trash", `/${agent.id}`, `/${agent.id}/files`]) {
			expect((await fetch(`${t.app}/api/agents${path}`, {
				headers: { "user-agent": userAgent, cookie: `zgw_device=${credential}` }, signal: AbortSignal.timeout(5000),
			})).status).toBe(403);
		}
	});
}, 30_000);

test("a draft archived by its create request stays closed to a late autosave over HTTP", async () => {
	await fixture(async (t) => {
		// Given a draft saved from the create screen.
		expect((await t.api("/drafts/contract0001", "PUT", { source: BASE, kind: "new", files: [] })).status).toBe(200);
		// When the create request carries the draft id, then the agent exists and the draft is archived.
		expect((await t.api("", "POST", { source: BASE, draftId: "contract0001" })).status).toBe(201);
		expect(await (await t.api("/drafts")).json()).toEqual([]);
		// When a late autosave of the same id arrives (the first editor's request on the wire, or a second tab), then it is refused and nothing comes back.
		const late = await t.api("/drafts/contract0001", "PUT", { source: `${BASE}late\n`, kind: "new", files: [] });
		expect([late.status, await late.json()]).toEqual([409, { error: "draft_closed" }]);
		expect(await (await t.api("/drafts")).json()).toEqual([]);
		expect((await t.api("/drafts/contract0001")).status).toBe(404);
		expect(existsSync(join(t.home, "agents/.drafts/contract0001.json"))).toBe(false);
	});
}, 30_000);
