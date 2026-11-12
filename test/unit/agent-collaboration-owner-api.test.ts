import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { Store } from "../../src/store.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import { AgentCollaboration } from "../../src/agent/collaboration.ts";
import { AgentToolClients } from "../../src/agent/tool-permissions.ts";

function world(owner?: (req: Request, trusted: boolean) => { readonly ownerRef: string } | Response) {
	const home = mkdtempSync(join(tmpdir(), "owner-api-"));
	const store = new Store(join(home, "db"));
	const files = new AgentFileStore({ ZIGMINI_HOME: home });
	const hub = new Hub(store, new DialogGate(60000), { name: "fake", transcribe: async () => "" },
		{ cwd: home, sessionDir: join(home, "sessions"), permissionPreset: "full-access", sttLanguage: "en", agents: files }, () => {});
	const api = new AgentCollaboration({ hub, store, files, ...(owner ? { owner } : {}) }, "token");
	const agent = files.create("---\nname: Owner API\ndescription: fixture\nrules: {gateway: false, install: false}\n---\nBody");
	const conv = hub.createConversation("Owner API", agent);
	return { home, store, api, conv, close: async () => {
		store.close();
		const trash = Bun.spawn(["/usr/bin/trash", home], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
	} };
}
const call = (path: string, init: RequestInit = {}) => new Request(`http://127.0.0.1${path}`, init);

test("T11 owner collaboration routes list over the trusted port and refuse owner actions without owner authentication", async () => {
	const w = world();
	try {
		const listed = await w.api.handleOwner(call(`/api/agent-collaboration/requests?conv=${w.conv.id}`), true);
		expect(listed.status).toBe(200);
		expect(await listed.json()).toEqual({ requests: [], nextCursor: null });
		expect((await w.api.handleOwner(call(`/api/agent-collaboration/requests?conv=${w.conv.id}`), false)).status).toBe(403);
		expect((await w.api.handleOwner(call("/api/agent-collaboration/requests?conv=missing"), true)).status).toBe(404);
		const cancel = await w.api.handleOwner(call("/api/agent-collaboration/requests/r1/cancel", { method: "POST", body: "{\"expectedRevision\":1}" }), true);
		expect(cancel.status).toBe(503);
		expect(await cancel.json()).toEqual({ error: "owner_auth_unavailable" });
		expect((await w.api.handleOwner(call("/api/agent-collaboration/artifacts/a1"), true)).status).toBe(503);
	} finally { await w.close(); }
});

test("T11 owner actions require the injected owner principal and report unknown resources", async () => {
	let allowed = false;
	const w = world(() => allowed ? { ownerRef: "owner" } : Response.json({ error: "page_nonce_invalid" }, { status: 403 }));
	try {
		expect((await w.api.handleOwner(call("/api/agent-collaboration/artifacts/a1"), true)).status).toBe(403);
		allowed = true;
		expect((await w.api.handleOwner(call("/api/agent-collaboration/artifacts/a1"), true)).status).toBe(404);
		const cancel = await w.api.handleOwner(call("/api/agent-collaboration/requests/r1/cancel", { method: "POST", body: "{\"expectedRevision\":1}" }), true);
		expect(cancel.status).toBe(404);
		expect(await cancel.json()).toEqual({ error: "request_not_found" });
		expect((await w.api.handleOwner(call("/api/agent-collaboration/requests/r1/cancel", { method: "POST", body: "{}" }), true)).status).toBe(400);
	} finally { await w.close(); }
});

test("T11/294 joint: owner actions accept only the 294 caller helper proof (client cookie and page nonce)", async () => {
	const origin = "http://127.0.0.1:8799";
	const clients = new AgentToolClients({ webOrigins: [origin], generation: "g1", currentDevice: () => null, deviceRevision: () => "r" });
	const ctx = { trusted: true, device: null };
	const w = world((req) => clients.principal(req, ctx));
	const base = { host: "127.0.0.1:8799", origin, "x-zigmini-agent-tool-client": "1" };
	const post = (path: string, headers: Record<string, string>) => new Request(origin + path, { method: "POST", headers, body: "{\"expectedRevision\":1}" });
	try {
		const issued = clients.issue(new Request(origin + "/api/agent-tool-client", { method: "POST", headers: base }), ctx);
		expect(issued.status).toBe(200);
		const cookie = (issued.headers.get("set-cookie") ?? "").split(";")[0]!;
		const { pageNonce } = await issued.json() as { pageNonce: string };
		const without = await w.api.handleOwner(post("/api/agent-collaboration/requests/r1/cancel", { ...base, cookie }), true);
		expect(without.status).toBe(403);
		expect(await without.json()).toMatchObject({ error: "page_nonce_invalid" });
		const proven = await w.api.handleOwner(post("/api/agent-collaboration/requests/r1/cancel", { ...base, cookie, "x-zigmini-page-nonce": pageNonce }), true);
		expect(proven.status).toBe(404);
		expect(await proven.json()).toEqual({ error: "request_not_found" });
		const download = await w.api.handleOwner(post("/api/agent-collaboration/artifacts/a1", { ...base, cookie, "x-zigmini-page-nonce": pageNonce }), true);
		expect(download.status).toBe(404);
	} finally { await w.close(); }
});
