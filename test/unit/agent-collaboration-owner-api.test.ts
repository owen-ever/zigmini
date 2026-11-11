import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { Store } from "../../src/store.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import { AgentCollaboration } from "../../src/agent/collaboration.ts";

function world(owner?: (req: Request, trusted: boolean) => { readonly ownerRef: string } | null) {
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
	const w = world(() => allowed ? { ownerRef: "owner" } : null);
	try {
		expect((await w.api.handleOwner(call("/api/agent-collaboration/artifacts/a1"), true)).status).toBe(401);
		allowed = true;
		expect((await w.api.handleOwner(call("/api/agent-collaboration/artifacts/a1"), true)).status).toBe(404);
		const cancel = await w.api.handleOwner(call("/api/agent-collaboration/requests/r1/cancel", { method: "POST", body: "{\"expectedRevision\":1}" }), true);
		expect(cancel.status).toBe(404);
		expect(await cancel.json()).toEqual({ error: "request_not_found" });
		expect((await w.api.handleOwner(call("/api/agent-collaboration/requests/r1/cancel", { method: "POST", body: "{}" }), true)).status).toBe(400);
	} finally { await w.close(); }
});
