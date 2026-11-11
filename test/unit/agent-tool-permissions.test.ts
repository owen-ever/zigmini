import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as decisions from "../../src/decisions.ts";
import * as store from "../../src/store.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import type { DeviceRecord } from "../../src/store.ts";
import { GUARDS, OWNER, withWorld } from "./agent-tool-permissions.guards.ts";
import * as adapters from "../../host/omo-bridge/agent-tool-adapters.ts";
import { enginePolicy } from "../../host/omo-bridge/agent-tool-permissions.ts";
import * as catalog from "../../src/agent/tool-catalog.ts";
import { disposeSetups, meta, setup } from "./agent-tool-adapters.guards.ts";

const modules = { store, decisions, tools };
for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(modules));

const ORIGIN = "http://127.0.0.1:8700";
const device = (over: Partial<DeviceRecord> = {}) => ({ id: "0123456789abcdef", status: "approved", secretHash: "h1", createdAt: "t1", ...over }) as DeviceRecord;

function clients(devices: Map<string, DeviceRecord> = new Map(), generation = "gen-1") {
	return new tools.AgentToolClients({
		webOrigins: [ORIGIN], generation, currentDevice: (id) => devices.get(id) ?? null,
		deviceRevision: (d) => `${d.secretHash}:${d.createdAt}`,
	});
}

function webRequest(path: string, headers: Record<string, string> = {}, init: RequestInit = {}) {
	return new Request(`${ORIGIN}${path}`, { method: "POST", ...init, headers: { host: "127.0.0.1:8700", origin: ORIGIN, [tools.AGENT_TOOL_CLIENT_HEADER]: "1", ...headers } });
}

async function issued(c: tools.AgentToolClients) {
	const response = c.issue(webRequest("/api/agent-tool-client"), { trusted: true, device: null });
	expect(response.status).toBe(200);
	const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
	const body = await response.json() as { pageNonce: string; generation: string };
	return { cookie, nonce: body.pageNonce, generation: body.generation };
}

describe("C3 caller helper: web client session", () => {
	test("a same-origin page gets an HttpOnly SameSite=Strict cookie and a page nonce; both make the owner principal", async () => {
		const c = clients();
		const response = c.issue(webRequest("/api/agent-tool-client"), { trusted: true, device: null });
		expect(response.headers.get("set-cookie")).toMatch(/^zigmini_agent_tool=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Strict$/);
		expect(response.headers.get("cache-control")).toBe("no-store");
		const { cookie, nonce } = await issued(c);
		const principal = c.principal(webRequest("/api/decisions/x/answer", { cookie, [tools.AGENT_TOOL_NONCE_HEADER]: nonce }), { trusted: true, device: null });
		expect(principal).toMatchObject({ ownerRef: "owner", client: "web", credentialRevision: "gen-1" });
		expect((principal as tools.OwnerPrincipal).sessionRef).toMatch(/^web:[0-9a-f]{64}$/);
	});

	test("missing or foreign nonce, other Origin or Host, a missing CSRF header and a cookie from an older generation are 403", async () => {
		const c = clients();
		const { cookie, nonce } = await issued(c);
		const ctx = { trusted: true, device: null };
		const status = (headers: Record<string, string>) => {
			const result = c.principal(webRequest("/api/decisions/x/answer", { cookie, [tools.AGENT_TOOL_NONCE_HEADER]: nonce, ...headers }), ctx);
			return result instanceof Response ? result.status : 200;
		};
		expect(status({})).toBe(200);
		expect(status({ [tools.AGENT_TOOL_NONCE_HEADER]: "other" })).toBe(403);
		expect(status({ origin: "http://evil.example" })).toBe(403);
		expect(status({ host: "evil.example" })).toBe(403);
		expect(status({ [tools.AGENT_TOOL_CLIENT_HEADER]: "0" })).toBe(403);
		const restarted = clients(new Map(), "gen-2");
		const after = restarted.principal(webRequest("/api/decisions/x/answer", { cookie, [tools.AGENT_TOOL_NONCE_HEADER]: nonce }), ctx);
		expect(after instanceof Response && after.status).toBe(403);
	});

	test("an explicit client revoke ends the session", async () => {
		const c = clients();
		const { cookie, nonce } = await issued(c);
		const req = () => webRequest("/api/decisions/x/answer", { cookie, [tools.AGENT_TOOL_NONCE_HEADER]: nonce });
		const principal = c.principal(req(), { trusted: true, device: null }) as tools.OwnerPrincipal;
		expect(c.revoke(principal.sessionRef)).toBe(true);
		expect(c.principal(req(), { trusted: true, device: null })).toBeInstanceOf(Response);
	});
});

describe("C3 caller helper: Android device", () => {
	test("an approved device is re-read on every call; revoked or re-enrolled credentials are refused", () => {
		const devices = new Map([["0123456789abcdef", device()]]);
		const c = clients(devices);
		const req = new Request("http://lan/api/decisions/x/answer", { method: "POST" });
		expect(c.principal(req, { trusted: false, device: device() })).toEqual({ ownerRef: "owner", client: "android", credentialRevision: "h1:t1", sessionRef: "device:0123456789abcdef" });
		devices.set("0123456789abcdef", device({ status: "denied" }));
		expect((c.principal(req, { trusted: false, device: device() }) as Response).status).toBe(401);
		devices.set("0123456789abcdef", device({ secretHash: "h2" }));
		expect((c.principal(req, { trusted: false, device: device() }) as Response).status).toBe(401);
	});

	test("a device credential on the trusted web listener is refused", () => {
		const c = clients(new Map([["0123456789abcdef", device()]]));
		expect((c.principal(webRequest("/x"), { trusted: true, device: device() }) as Response).status).toBe(403);
	});
});

describe("decision HTTP path for tool cards", () => {
	test("the owner resolver decides: its refusal is returned as is, its principal answers the card", () => withWorld(modules, async (t) => {
		const req = t.request();
		t.service.useToolPrincipal(() => Response.json({ error: "page_nonce_invalid" }, { status: 403 }));
		const body = JSON.stringify(t.allow(req.decisionId, req.proposalDigest));
		const refused = await t.service.handleHttp(new Request(`${ORIGIN}/api/decisions/${req.decisionId}/answer`, { method: "POST", body }));
		expect(refused.status).toBe(403);
		t.service.useToolPrincipal(() => OWNER);
		const accepted = await t.service.handleHttp(new Request(`${ORIGIN}/api/decisions/${req.decisionId}/answer`, { method: "POST", body }));
		expect(accepted.status).toBe(200);
		expect(await accepted.json()).toMatchObject({ status: "closed", reason: "tool_grant_allowed", allowedActions: [] });
	}));

	test("a plain confirm over HTTP is 400 tool_grant_response_required and the card shows only the answer action", () => withWorld(modules, async (t) => {
		const req = t.request();
		t.service.useToolPrincipal(() => OWNER);
		expect(t.service.get(req.decisionId).allowedActions).toEqual(["answer"]);
		const response = await t.service.handleHttp(new Request(`${ORIGIN}/api/decisions/${req.decisionId}/answer`, {
			method: "POST", body: JSON.stringify({ expectedRevision: 1, submissionId: crypto.randomUUID(), mode: "answer", response: { confirmed: true } }) }));
		expect(response.status).toBe(400);
		expect((await response.json() as { error: string }).error).toBe("tool_grant_response_required");
	}));

	test("a legacy card action (WS input.action) on a tool card cannot grant", () => withWorld(modules, (t) => {
		const req = t.request();
		const decision = t.store.getDecision(req.decisionId)!;
		expect(() => t.service.answerAction({ actionId: `${decision.scope}::${decision.sourceRequestId}`, confirmed: true, expectedRevision: decision.revision, submissionId: crypto.randomUUID() }))
			.toThrow("tool_grant_response_required");
		expect(t.count("agent_tool_grants")).toBe(0);
	}));

	test("a background refresh leaves a pending tool card pending", () => withWorld(modules, (t) => {
		const req = t.request();
		t.service.refresh();
		expect(t.store.getDecision(req.decisionId)!.status).toBe("pending");
	}));
});

describe("owner routes", () => {
	const route = (t: ReturnType<typeof import("./agent-tool-permissions.guards.ts").world>, c: tools.AgentToolClients) =>
		(req: Request) => tools.agentToolHttp(req, { trusted: true, device: null }, { ledger: t.store.toolPermissions, clients: c, changed: () => t.service.refresh() });

	test("list, revoke and revoke-all need the owner principal and are idempotent per operation id", () => withWorld(modules, async (t) => {
		const c = clients();
		const handle = route(t, c);
		const { cookie, nonce } = await issued(c);
		const auth = { cookie, [tools.AGENT_TOOL_NONCE_HEADER]: nonce };
		expect((await handle(webRequest("/api/agents/agent-a/tool-permissions", {}, { method: "GET" }))).status).toBe(403);
		const req = t.request();
		const out = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<typeof t.store.answerAgentToolDecision>[1], OWNER).result!;
		const list = await (await handle(webRequest("/api/agents/agent-a/tool-permissions", auth, { method: "GET" }))).json() as { items: { id: string }[]; policy: { policyRevision: number } };
		expect(list.items.map((g) => g.id)).toEqual([out.grantId!]);
		const operationId = crypto.randomUUID();
		const revoke = (expectedRevision: number) => handle(webRequest(`/api/agents/agent-a/tool-permissions/${out.grantId}/revoke`, auth, { body: JSON.stringify({ operationId, expectedRevision }) }));
		expect((await revoke(1)).status).toBe(200);
		expect((await revoke(1)).status).toBe(200);
		expect((await revoke(2)).status).toBe(409);
		const all = await handle(webRequest("/api/agents/agent-a/tool-permissions/revoke-all", auth, { body: JSON.stringify({ operationId: crypto.randomUUID(), expectedPolicyRevision: 0 }) }));
		expect([all.status, (await all.json() as { error: string }).error]).toEqual([409, "policy_conflict"]);
	}));

	test("the list cursor is bound to the policy revision", () => withWorld(modules, (t) => {
		const stale = Buffer.from(JSON.stringify({ agentId: "agent-a", policyRevision: 9, offset: 50 })).toString("base64url");
		expect(() => t.store.toolPermissions.list("agent-a", stale)).toThrow("cursor_stale");
		expect(() => t.store.toolPermissions.list("agent-a", "%%")).toThrow("cursor_invalid");
	}));
});

describe("ledger states", () => {
	test("result is stored once with its queued continuation; a second different result is a conflict", () => withWorld(modules, (t) => {
		const req = t.request();
		const out = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<typeof t.store.answerAgentToolDecision>[1], OWNER).result!;
		const ledger = t.store.toolPermissions;
		ledger.reserve(out.invocationId!, 3);
		expect(() => ledger.reserve(out.invocationId!, 4)).toThrow("invocation_conflict");
		ledger.start(out.invocationId!, 3);
		const first = ledger.result(out.invocationId!, 3, { state: "succeeded", resultRef: "r1" });
		expect(ledger.result(out.invocationId!, 3, { state: "succeeded", resultRef: "r1" }).continuationId).toBe(first.continuationId);
		expect(() => ledger.result(out.invocationId!, 3, { state: "failed", resultRef: "r2" })).toThrow("invocation_conflict");
		expect(t.count("agent_tool_continuations", "state = 'queued'")).toBe(1);
	}));

	test("a second request for the same scope reuses the active grant", () => withWorld(modules, (t) => {
		const answer = () => {
			const req = t.request();
			return t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<typeof t.store.answerAgentToolDecision>[1], OWNER).result!;
		};
		const first = answer().grantId;
		expect(answer().grantId).toBe(first);
		expect(t.count("agent_tool_grants")).toBe(1);
	}));

	test("after revoke-all an explicit new allow opens access at the new epoch; the old grant stays revoked", () => withWorld(modules, (t) => {
		const r1 = t.request();
		const old = t.store.answerAgentToolDecision(r1.decisionId, t.allow(r1.decisionId, r1.proposalDigest) as Parameters<typeof t.store.answerAgentToolDecision>[1], OWNER).result!;
		t.store.toolPermissions.revokeAll("agent-a", { operationId: crypto.randomUUID(), expectedPolicyRevision: 1 }, OWNER);
		t.db().query("UPDATE agent_permission_epochs SET access_state = 'open' WHERE agent_id = 'agent-a'").run();
		const r2 = t.request();
		t.db().query("UPDATE agent_permission_epochs SET access_state = 'blocked' WHERE agent_id = 'agent-a'").run();
		const fresh = t.store.answerAgentToolDecision(r2.decisionId, t.allow(r2.decisionId, r2.proposalDigest) as Parameters<typeof t.store.answerAgentToolDecision>[1], OWNER).result!;
		expect(fresh.grantId).not.toBe(old.grantId);
		expect([t.store.toolPermissions.grant(old.grantId!)!.state, t.store.toolPermissions.grant(fresh.grantId!)!.authorityEpoch]).toEqual(["revoked", 2]);
		expect(tools.access(t.db(), "agent-a").accessState).toBe("open");
	}));
});

describe("migration and the 292 lifecycle accessor", () => {
	test("decisions without a purpose row follow the permission flag, also when the purpose table predates them", () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-tool-purpose-"));
		try {
			const s = new store.Store(dir);
			s.createConversation("main", "main");
			const plain = s.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: "/s", sourceRequestId: "a", method: "confirm", payload: {}, bindingState: "live" });
			const native = s.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: "/s", sourceRequestId: "b", method: "confirm", permission: true, payload: {}, bindingState: "live" });
			s.close();
			const raw = new Database(join(dir, "gateway.sqlite"));
			raw.exec("DROP TABLE decision_purposes");
			raw.close();
			const reopened = new store.Store(dir);
			expect([reopened.toolPermissions.purpose(plain.id), reopened.toolPermissions.purpose(native.id), reopened.toolPermissions.purpose("none")])
				.toEqual(["ordinary", "native_permission", null]);
			reopened.close();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("lifecycleEpoch reads 292 agent_lifecycle when it exists and is 1 before it does", () => {
		const db = new Database(":memory:");
		expect(tools.lifecycleEpoch(db, "a")).toBe(1);
		db.exec("CREATE TABLE IF NOT EXISTS agent_lifecycle (agent_id TEXT PRIMARY KEY, epoch INTEGER NOT NULL); INSERT OR REPLACE INTO agent_lifecycle (agent_id, epoch) VALUES ('a', 3)");
		expect(tools.lifecycleEpoch(db, "a")).toBe(3);
		db.close();
	});

	test("Q09: a grant answered after the agent lifecycle moved is refused", () => withWorld(modules, (t) => {
		const req = t.request();
		t.db().exec("CREATE TABLE IF NOT EXISTS agent_lifecycle (agent_id TEXT PRIMARY KEY, epoch INTEGER NOT NULL); INSERT OR REPLACE INTO agent_lifecycle (agent_id, epoch) VALUES ('agent-a', 2)");
		expect(() => t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<typeof t.store.answerAgentToolDecision>[1], OWNER))
			.toThrow("lifecycle_epoch_mismatch");
		expect(t.count("agent_tool_grants")).toBe(0);
	}));
});

test("resources: the adapters consume the real ledger grants; the engine policy carries their resources", async () => {
	try {
		await withWorld(modules, async (t) => {
			const s = setup({ adapters, catalog });
			const toolKey = { sourceKind: "builtin", ownerId: "engine", originalName: "read", registrationDigest: catalog.registrationDigest(meta("read")) } as const;
			const scoped = t.request({ toolKey, scope: { resources: [`path:${join(s.root, "notes")}`] } });
			t.store.answerAgentToolDecision(scoped.decisionId, t.allow(scoped.decisionId, scoped.proposalDigest) as never, OWNER);
			const { view, grants } = t.store.toolPermissions.policyGrants("agent-a");
			const ctx = s.ctx(adapters.ledgerGrants(grants), { view });
			expect(await s.read(ctx, "notes/a.md")).toBe("note-a");
			await expect(s.read(ctx, "other/b.md")).rejects.toMatchObject({ reason: "scope_not_granted" });
			expect(enginePolicy(view, grants).grants).toEqual([{ toolName: "read", resources: [`path:${join(s.root, "notes")}`] }]);
			// A legacy grant (no stored resources) of the same tool adds nothing: the scoped class still denies outside reads.
			t.db().query("UPDATE agent_tool_grants SET resources_json = NULL").run();
			const legacy = t.store.toolPermissions.policyGrants("agent-a");
			await expect(s.read(s.ctx(adapters.ledgerGrants(legacy.grants), { view: legacy.view }), "notes/a.md")).rejects.toMatchObject({ reason: "scope_not_granted" });
			expect(enginePolicy(legacy.view, legacy.grants).grants).toEqual([{ toolName: "read", resources: [] }]);
		});
	} finally {
		disposeSetups();
	}
});
