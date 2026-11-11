import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { OWNER, world } from "./agent-tool-permissions.guards.ts";

// Mutation guards for 294 defect D4 (C7 tab picker owner routes). The modules are parameters so the mutation run can
// execute them against a mutated copy of src/. Each guard counts the tab-port calls and the registry bindings, so a
// refusal must leave both untouched.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
	readonly targets: typeof import("../../src/agent/aside-targets.ts");
	readonly routes: typeof import("../../src/agent/aside-target-routes.ts");
}

const FILE = "src/agent/aside-target-routes.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "export async function asideTargetHttp(" },
	{ file: FILE, anchor: "function card(deps: AsideTargetHttpDeps, id: string)" },
	{ file: FILE, anchor: "async function listTabs(deps: AsideTargetHttpDeps)" },
	{ file: FILE, anchor: "export function selectionNeeded(" },
	{ file: FILE, anchor: "export function displayUrl(" },
	{ file: FILE, anchor: "export function designatedScope(" },
	{ file: FILE, anchor: "function title(tab: BrowserTab): string {" },
	{ file: FILE, anchor: "async function body(req: Request)" },
	{ file: FILE, anchor: "rebind(decisionId: string, input:" },
	{ file: FILE, anchor: "private row(decisionId: string)" },
	{ file: FILE, anchor: "put(decisionId: string, listing: Listing): void {" },
];

export const GATEWAY = "http://127.0.0.1:8700";
export const ASIDE_KEY = { sourceKind: "gateway", ownerId: "zgw", originalName: "zgw_aside", registrationDigest: "e".repeat(64) } as const;
const POST_URL = "https://www.threads.com/@someone/post/1?ref=share&token=abc#reply";

type Tab = { targetId: string; url: string; title: string };
type Decision = import("../../src/store.ts").Decision;
type DecisionStore = import("../../src/agent/aside-target-routes.ts").AsideDecisionStore;

export function fakeTabs(tabs: Tab[], account: string | null = "acct-1") {
	const port = { tabs, accountName: account, fail: false, calls: 0,
		listTabs: async () => { port.calls++; if (port.fail) throw new Error("aside_cli_unavailable"); return port.tabs; },
		account: async () => { port.calls++; if (port.fail) throw new Error("aside_cli_unavailable"); return port.accountName; } };
	return port;
}

export function picker(m: Modules, t: ReturnType<typeof world>, opts: { principal?: (req: Request) => unknown; tabs?: Tab[]; host?: string;
	decisions?: (inner: DecisionStore) => DecisionStore } = {}) {
	const tabs = fakeTabs(opts.tabs ?? [{ targetId: "T1", url: POST_URL, title: "Threads post" }, { targetId: "T2", url: "https://b.example/page", title: "" }]);
	const registry = new m.targets.AsideTargetRegistry();
	const inner = new m.routes.SqliteAsideDecisions(t.db(), (id) => t.store.getDecision(id));
	let changed = 0;
	const deps = {
		clients: { principal: opts.principal ?? (() => OWNER) } as never, decisions: opts.decisions ? opts.decisions(inner) : inner, tabs, registry,
		candidates: new m.routes.AsideCandidates(), host: opts.host ?? "local", gatewayOrigins: [GATEWAY],
		view: (decision: Decision) => t.service.info(decision), changed: () => { changed++; },
	};
	const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
		const response = await m.routes.asideTargetHttp(new Request(`${GATEWAY}${path}`, {
			method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
		}), { trusted: true, device: null }, deps);
		return { status: response.status, body: await response.json() as Record<string, unknown> };
	};
	const aside = (over: Record<string, unknown> = {}) => t.request({ toolKey: ASIDE_KEY, operation: "read", args: { operation: "read" },
		scope: { kind: "browser_target", selection: "user" }, ...over });
	const list = (id: string) => call("GET", `/api/decisions/${id}/aside-targets`);
	const designate = (id: string, body: unknown) => call("POST", `/api/decisions/${id}/aside-target`, body);
	const candidates = async (id: string) => {
		const listed = await list(id);
		strictEqual(listed.status, 200, JSON.stringify(listed.body));
		return listed.body.candidates as { id: string; title: string; url: string; origin: string }[];
	};
	const revision = (id: string) => t.store.getDecision(id)!.revision;
	return { deps, tabs, registry, call, aside, list, designate, candidates, revision, changes: () => changed };
}

export function asideWorld(m: Modules, run: (t: ReturnType<typeof world>) => Promise<void>): Promise<void> {
	const t = world(m);
	return run(t).finally(t.cleanup);
}

const err = (r: { status: number; body: Record<string, unknown> }) => [r.status, r.body.error];
const same = (actual: unknown, expected: unknown, label = "") => deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected, label);
const PROTECTED: Tab[] = [
	{ targetId: "G1", url: `${GATEWAY}/`, title: "gateway" },
	{ targetId: "L1", url: "http://localhost:3000/", title: "dev" },
	{ targetId: "N1", url: `https://${["nas", "local"].join(".")}/`, title: "nas" },
	{ targetId: "I1", url: `https://${["corp", "internal"].join(".")}/admin`, title: "corp" },
	{ targetId: "C1", url: "https://accounts.example.com/login", title: "login" },
	{ targetId: "X1", url: "chrome://settings", title: "settings" },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "GET lists open tabs with title, origin and path only, behind opaque candidate ids", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t, { tabs: [{ targetId: "T1", url: POST_URL, title: "  Threads post " }, { targetId: "T2", url: "https://b.example/page", title: "" },
			{ targetId: "", url: "https://c.example/", title: "no id" }, { targetId: "T4", url: 7 as never, title: "bad url" }] });
		const req = p.aside();
		const listed = await p.candidates(req.decisionId);
		same(listed.map(({ id: _id, ...rest }) => rest), [
			{ title: "Threads post", url: "https://www.threads.com/@someone/post/1", origin: "https://www.threads.com" },
			{ title: "b.example", url: "https://b.example/page", origin: "https://b.example" },
		]);
		for (const entry of listed) ok(entry.id.startsWith("atc_") && !entry.id.includes("T1") && !entry.id.includes("T2"), entry.id);
		ok(!JSON.stringify(listed).includes("token=abc") && !JSON.stringify(listed).includes("#reply"));
		strictEqual(p.registry.borrowed("agent-a").length, 0);
	}) },
	{ name: "GET never lists gateway, loopback, .local, .internal, credential or non-web tabs", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t, { tabs: [...PROTECTED, { targetId: "T9", url: "https://ok.example/", title: "ok" }] });
		same((await p.candidates(p.aside().decisionId)).map((entry) => entry.origin), ["https://ok.example"]);
	}) },
	{ name: "GET and POST refuse a card that is not a borrowed-tab zgw_aside grant, before any tab listing", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t);
		const plain = t.request();
		same(err(await p.list(plain.decisionId)), [400, "not_aside_target_card"]);
		same(err(await p.designate(plain.decisionId, { candidateId: "atc_x", expectedRevision: p.revision(plain.decisionId) })), [400, "not_aside_target_card"]);
		same(err(await p.list(p.aside({ operation: "open_owned", args: { operation: "open_owned", url: "https://a.example/" } }).decisionId)), [400, "not_aside_target_card"]);
		same(err(await p.list(p.aside({ scope: { kind: "browser_target", targetHandle: "ash_1" } }).decisionId)), [400, "not_aside_target_card"]);
		same(err(await p.list("missing-decision")), [404, "decision_not_found"]);
		strictEqual(p.tabs.calls, 0);
	}) },
	{ name: "selectionNeeded: zgw_aside or browser_target kind, not open_owned, until a handle is bound or while selection is user", run: (m) => {
		const need = (toolName: string, operation: string, scope: unknown) => m.routes.selectionNeeded({ requestId: "r", agentId: "a", incarnation: 1,
			originInputSeq: 1, operation, toolName, scope, proposalDigest: "d", state: "pending" });
		same([need("zgw_aside", "read", {}), need("zgw_aside", "read", null), need("other", "read", { kind: "browser_target" }), need("other", "read", {}),
			need("zgw_aside", "open_owned", {}), need("zgw_aside", "read", { targetHandle: "ash_1" }), need("zgw_aside", "read", { targetHandle: "" }),
			need("zgw_aside", "click", { targetHandle: "ash_1", selection: "user" })], [true, true, true, false, false, false, true, true]);
	} },
	{ name: "a closed, submitted or no-longer-pending card is a 409 with the current decision and lists nothing", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t);
		for (const sql of ["UPDATE decisions SET status = 'closed' WHERE id = ?", "UPDATE decisions SET submission_id = 'sub-1' WHERE id = ?",
			"UPDATE agent_tool_requests SET state = 'denied' WHERE decision_id = ?"]) {
			const req = p.aside();
			t.db().query(sql).run(req.decisionId);
			const listed = await p.list(req.decisionId);
			same([listed.status, listed.body.error, (listed.body.decision as { id: string }).id], [409, "decision_conflict", req.decisionId], sql);
		}
		strictEqual(p.tabs.calls, 0);
	}) },
	{ name: "the owner principal check runs first on both routes; a refusal is returned as is", run: (m) => asideWorld(m, async (t) => {
		const clients = new m.tools.AgentToolClients({ webOrigins: [GATEWAY], generation: "gen-1", currentDevice: () => null, deviceRevision: () => "r" });
		const p = picker(m, t, { principal: (req) => clients.principal(req, { trusted: true, device: null }) });
		const req = p.aside();
		same(err(await p.list(req.decisionId)), [403, "forbidden_host"]);
		same(err(await p.call("GET", `/api/decisions/${req.decisionId}/aside-targets`, undefined, { host: "127.0.0.1:8700", [m.tools.AGENT_TOOL_CLIENT_HEADER]: "1" })), [403, "agent_tool_client_required"]);
		same(err(await p.designate(req.decisionId, { candidateId: "atc_x", expectedRevision: p.revision(req.decisionId) })), [403, "forbidden_host"]);
		strictEqual(p.tabs.calls, 0);
	}) },
	{ name: "POST binds the tab to the decision's agent and incarnation and returns the re-proposed card, which allow then confirms", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t);
		const req = p.aside();
		const before = t.store.getDecision(req.decisionId)!;
		const [first] = await p.candidates(req.decisionId);
		const out = await p.designate(req.decisionId, { operationId: crypto.randomUUID(), expectedRevision: before.revision, candidateId: first!.id });
		strictEqual(out.status, 200, JSON.stringify(out.body));
		const payload = out.body.payload as { proposalDigest: string; scope: Record<string, unknown> };
		same([out.body.id, out.body.revision, out.body.allowedActions], [req.decisionId, before.revision + 1, ["answer"]]);
		ok(payload.proposalDigest !== req.proposalDigest && /^[0-9a-f]{64}$/.test(payload.proposalDigest));
		same(Object.keys(payload.scope).sort(), ["kind", "origin", "targetHandle", "targetLabel"]);
		same([payload.scope.kind, payload.scope.origin, payload.scope.targetLabel], ["browser_target", "https://www.threads.com", "Threads post"]);
		const target = p.registry.resolve(payload.scope.targetHandle as string, "agent-a", 1);
		ok(!("refused" in target), JSON.stringify(target));
		same([target.kind, target.targetId, target.account, target.host, target.selectionSeq, target.origin], ["borrowed", "T1", "acct-1", "local", 1, "https://www.threads.com"]);
		same(t.store.toolPermissions.requestByDecision(req.decisionId)!.proposalDigest, payload.proposalDigest);
		strictEqual(p.changes(), 1);
		let stale = "no_error";
		try { t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as never, OWNER); }
		catch (error) { stale = (error as { code: string }).code; }
		strictEqual(stale, "proposal_digest_mismatch");
		const allowed = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, payload.proposalDigest) as never, OWNER);
		same([allowed.result?.outcome, allowed.decision.status], ["allowed", "closed"]);
	}) },
	{ name: "POST accepts the current proposalDigest alone; after designation the card needs no tab any more", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t);
		const req = p.aside();
		const [, second] = await p.candidates(req.decisionId);
		const out = await p.designate(req.decisionId, { candidateId: second!.id, proposalDigest: req.proposalDigest });
		same([out.status, (out.body.payload as { scope: { targetLabel: string } }).scope.targetLabel], [200, "b.example"]);
		same(err(await p.designate(req.decisionId, { candidateId: second!.id, expectedRevision: p.revision(req.decisionId) })), [400, "not_aside_target_card"]);
	}) },
	{ name: "a stale revision or digest is a 409 with the current card and binds nothing", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t);
		const req = p.aside();
		const [first] = await p.candidates(req.decisionId);
		const calls = p.tabs.calls;
		for (const body of [{ candidateId: first!.id, expectedRevision: p.revision(req.decisionId) - 1 }, { candidateId: first!.id, proposalDigest: "0".repeat(64) },
			{ candidateId: first!.id, expectedRevision: p.revision(req.decisionId), proposalDigest: "0".repeat(64) }]) {
			const out = await p.designate(req.decisionId, body);
			same([out.status, out.body.error, (out.body.decision as { revision: number }).revision], [409, "decision_conflict", p.revision(req.decisionId)], JSON.stringify(body));
		}
		same([p.registry.borrowed("agent-a").length, p.tabs.calls, p.changes()], [0, calls, 0]);
	}) },
	{ name: "an unknown candidate, or one listed for another decision, is refused", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t);
		const a = p.aside();
		const b = p.aside();
		same(err(await p.designate(a.decisionId, { candidateId: "atc_none", expectedRevision: p.revision(a.decisionId) })), [400, "unknown_candidate"]);
		const [fromB] = await p.candidates(b.decisionId);
		same(err(await p.designate(a.decisionId, { candidateId: fromB!.id, expectedRevision: p.revision(a.decisionId) })), [400, "unknown_candidate"]);
		await p.candidates(a.decisionId);
		same(err(await p.designate(a.decisionId, { candidateId: "atc_none", expectedRevision: p.revision(a.decisionId) })), [400, "unknown_candidate"]);
		strictEqual(p.registry.borrowed("agent-a").length, 0);
	}) },
	{ name: "a tab closed, moved to another origin or to a protected page, or a changed account, is refused at designation", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t);
		const cases: [string, () => void, [number, string]][] = [
			["closed", () => { p.tabs.tabs = [p.tabs.tabs[1]!]; }, [410, "target_closed"]],
			["moved", () => { p.tabs.tabs = [{ targetId: "T1", url: "https://other.example/", title: "x" }]; }, [410, "target_changed"]],
			["protected", () => { p.tabs.tabs = [{ targetId: "T1", url: "https://www.threads.com/login", title: "x" }]; }, [403, "protected_target"]],
			["account", () => { p.tabs.accountName = "acct-2"; }, [410, "account_changed"]],
			["account unclear", () => { p.tabs.accountName = null; }, [400, "target_identity_unclear"]],
			["cli down", () => { p.tabs.fail = true; }, [503, "aside_unavailable"]],
		];
		for (const [label, change, expected] of cases) {
			p.tabs.tabs = [{ targetId: "T1", url: POST_URL, title: "Threads post" }, { targetId: "T2", url: "https://b.example/page", title: "" }];
			p.tabs.accountName = "acct-1";
			p.tabs.fail = false;
			const req = p.aside();
			const [first] = await p.candidates(req.decisionId);
			change();
			same(err(await p.designate(req.decisionId, { candidateId: first!.id, expectedRevision: p.revision(req.decisionId) })), expected, label);
		}
		same([p.registry.borrowed("agent-a").length, p.changes()], [0, 0]);
	}) },
	// Mutation guard: the route's own recheck must refuse a protected page before the origin comparison and the registry, so a
	// tab that moved to a protected page on another origin is a 403 protected_target (not 410 target_changed), and a
	// non-string url from the recheck listing is refused.
	{ name: "mutation guard: a listed tab that navigates to a protected page or reports a non-string url is a 403 protected_target and binds nothing", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t);
		const moves: [string, unknown][] = [...PROTECTED.map((tab) => [tab.targetId, tab.url] as [string, unknown]), ["non-string url", 7], ["missing url", undefined]];
		for (const [label, url] of moves) {
			p.tabs.tabs = [{ targetId: "T1", url: POST_URL, title: "Threads post" }];
			const req = p.aside();
			const [first] = await p.candidates(req.decisionId);
			p.tabs.tabs = [{ targetId: "T1", url: url as string, title: "moved" }];
			same(err(await p.designate(req.decisionId, { candidateId: first!.id, expectedRevision: p.revision(req.decisionId) })), [403, "protected_target"], label);
			same(t.store.toolPermissions.requestByDecision(req.decisionId)!.proposalDigest, req.proposalDigest, label);
		}
		same([p.registry.borrowed("agent-a").length, p.changes()], [0, 0]);
	}) },
	// Mutation guard: a candidate whose origin became protected after listing (here: a gateway origin added) is refused from the
	// listing itself, before the tab port is asked again, even when the tab has meanwhile moved to an unprotected origin.
	{ name: "mutation guard: a candidate that became protected after listing is a 403 protected_target before any re-listing", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t);
		const req = p.aside();
		const [first] = await p.candidates(req.decisionId);
		p.deps.gatewayOrigins.push(first!.origin);
		p.tabs.tabs = [{ targetId: "T1", url: "https://ok.example/", title: "elsewhere" }];
		const calls = p.tabs.calls;
		same(err(await p.designate(req.decisionId, { candidateId: first!.id, expectedRevision: p.revision(req.decisionId) })), [403, "protected_target"]);
		same([p.tabs.calls, p.registry.borrowed("agent-a").length, p.changes()], [calls, 0, 0]);
	}) },
	{ name: "GET reports an unclear account and an unavailable CLI without listing", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t);
		const req = p.aside();
		p.tabs.accountName = null;
		same(err(await p.list(req.decisionId)), [400, "target_identity_unclear"]);
		p.tabs.fail = true;
		same(err(await p.list(req.decisionId)), [503, "aside_unavailable"]);
		p.tabs.fail = false;
		p.tabs.accountName = "acct-1";
		strictEqual((await p.candidates(req.decisionId)).length, 2);
	}) },
	{ name: "a malformed POST body, wrong method, bad id encoding or oversized body is refused", run: (m) => asideWorld(m, async (t) => {
		const p = picker(m, t);
		const req = p.aside();
		const rev = p.revision(req.decisionId);
		for (const body of [{ expectedRevision: rev }, { candidateId: "", expectedRevision: rev }, { candidateId: 5, expectedRevision: rev }, { candidateId: "atc_x" },
			{ candidateId: "atc_x", expectedRevision: "1" }, { candidateId: "atc_x", expectedRevision: 1.5 }, { candidateId: "atc_x", proposalDigest: 7 }, "not json", "[1]"]) {
			same(err(await p.designate(req.decisionId, body)), [400, "invalid_request"], JSON.stringify(body));
		}
		same(err(await p.call("POST", `/api/decisions/${req.decisionId}/aside-target`, "x".repeat(17 * 1024))), [400, "invalid_request"]);
		same(err(await p.call("POST", `/api/decisions/${req.decisionId}/aside-target`, { candidateId: "atc_x", expectedRevision: rev }, { "content-length": "20000" })), [400, "invalid_request"]);
		same(err(await p.call("POST", `/api/decisions/${req.decisionId}/aside-targets`)), [405, "method_not_allowed"]);
		same(err(await p.call("GET", `/api/decisions/${req.decisionId}/aside-target`)), [405, "method_not_allowed"]);
		same(err(await p.list("%E0%A4%A")), [400, "invalid_decision"]);
		same(err(await p.call("GET", `/api/decisions/${req.decisionId}/other`)), [404, "not_found"]);
		same([m.routes.asideTargetRoute("/api/decisions/d1/aside-targets"), m.routes.asideTargetRoute("/api/decisions/d1/aside-target"),
			m.routes.asideTargetRoute("/api/decisions/d1/answer"), m.routes.asideTargetRoute("/api/decisions/d1/aside-targets/x")], [true, true, false, false]);
		strictEqual(p.tabs.calls, 0);
	}) },
	{ name: "a registry refusal or a rebind conflict leaves no usable binding", run: (m) => asideWorld(m, async (t) => {
		const noHost = picker(m, t, { host: "" });
		const a = noHost.aside();
		const [first] = await noHost.candidates(a.decisionId);
		same(err(await noHost.designate(a.decisionId, { candidateId: first!.id, expectedRevision: noHost.revision(a.decisionId) })), [400, "target_identity_unclear"]);
		for (const [error, expected] of [["decision_conflict", [409, "decision_conflict"]], ["lifecycle_changed", [410, "lifecycle_changed"]], ["not_aside_grant", [400, "not_aside_target_card"]]] as const) {
			const p = picker(m, t, { decisions: (inner) => ({ decision: (id) => inner.decision(id), request: (id) => inner.request(id),
				rebind: (id) => ({ ok: false, error, decision: inner.decision(id) }) }) });
			const req = p.aside();
			const rev = p.revision(req.decisionId);
			const [tab] = await p.candidates(req.decisionId);
			same(err(await p.designate(req.decisionId, { candidateId: tab!.id, expectedRevision: rev })), expected, error);
			const bound = p.registry.borrowed("agent-a");
			same([bound.length, bound[0]!.state, p.changes(), p.revision(req.decisionId)], [1, "suspended", 0, rev], error);
		}
	}) },
	{ name: "SqliteAsideDecisions.rebind refuses every stale part and an agent recreated since the request", run: (m) => asideWorld(m, async (t) => {
		const writer = new m.routes.SqliteAsideDecisions(t.db(), (id) => t.store.getDecision(id));
		const scope = { kind: "browser_target", targetHandle: "ash_x", targetLabel: "x", origin: "https://x.example" };
		const fresh = () => { const r = picker(m, t).aside(); return { id: r.decisionId, rev: t.store.getDecision(r.decisionId)!.revision, digest: r.proposalDigest }; };
		const result = (r: { id: string; rev: number; digest: string }, over: Partial<{ expectedRevision: number; expectedDigest: string }> = {}) => {
			const out = writer.rebind(r.id, { expectedRevision: r.rev, expectedDigest: r.digest, scope, ...over });
			return out.ok ? "ok" : out.error;
		};
		const r1 = fresh();
		strictEqual(result(r1, { expectedRevision: r1.rev + 1 }), "decision_conflict");
		strictEqual(result(r1, { expectedDigest: "0".repeat(64) }), "decision_conflict");
		for (const sql of ["UPDATE decisions SET status = 'closed' WHERE id = ?", "UPDATE decisions SET submission_id = 's' WHERE id = ?",
			"UPDATE agent_tool_requests SET state = 'denied' WHERE decision_id = ?"]) {
			const r = fresh();
			t.db().query(sql).run(r.id);
			strictEqual(result(r), "decision_conflict", sql);
		}
		strictEqual(writer.rebind("missing", { expectedRevision: 1, expectedDigest: "d", scope }).ok, false);
		strictEqual(writer.request(t.request({ toolKey: ASIDE_KEY }).decisionId)?.toolName, "zgw_aside");
		const ordinary = t.store.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: null, sourceRequestId: "plain-1", method: "confirm",
			permission: false, required: true, payload: {}, bindingState: "closed" });
		same([writer.request(ordinary.id), result({ id: ordinary.id, rev: ordinary.revision, digest: "d" })], [null, "not_aside_grant"]);
		const r2 = fresh();
		t.db().exec("CREATE TABLE IF NOT EXISTS agent_lifecycle (agent_id TEXT PRIMARY KEY, epoch INTEGER NOT NULL)");
		t.db().query("INSERT OR REPLACE INTO agent_lifecycle (agent_id, epoch) VALUES ('agent-a', 2)").run();
		strictEqual(result(r2), "lifecycle_changed");
		t.db().query("DELETE FROM agent_lifecycle").run();
		strictEqual(result(r2), "ok");
		same([t.store.getDecision(r2.id)!.revision, t.store.toolPermissions.requestByDecision(r2.id)!.revision], [r2.rev + 1, 2]);
	}) },
	{ name: "designatedScope drops the selection marker and any old target fields; displayUrl drops query and fragment", run: (m) => {
		same(m.routes.designatedScope({ kind: "x", selection: "user", targetHandle: "old", targetId: "T0", targetLabel: "o", targetTitle: "o", note: "keep" }, "ash_1", "Title", "https://a.example"),
			{ note: "keep", kind: "browser_target", targetHandle: "ash_1", targetLabel: "Title", origin: "https://a.example" });
		same(m.routes.designatedScope(null, "ash_2", "T", "https://b.example"), { kind: "browser_target", targetHandle: "ash_2", targetLabel: "T", origin: "https://b.example" });
		same([m.routes.displayUrl("https://a.example/p/q?x=1#f"), m.routes.displayUrl("about:blank"), m.routes.displayUrl("nope")], ["https://a.example/p/q", null, null]);
	} },
	{ name: "the listing cache keeps the 64 most recent decisions and a re-listed decision counts as recent", run: (m) => {
		const cache = new m.routes.AsideCandidates();
		const listing = { account: "a", entries: new Map() };
		cache.put("first", listing);
		for (let i = 0; i < 63; i++) cache.put(`d${i}`, listing);
		cache.put("first", listing);
		cache.put("d64", listing);
		same([cache.get("first") !== undefined, cache.get("d0") === undefined, cache.get("d1") !== undefined, cache.get("d64") !== undefined], [true, true, true, true]);
		cache.drop("first");
		strictEqual(cache.get("first"), undefined);
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")),
	decisions: await import(join(src, "decisions.ts")),
	tools: await import(join(src, "agent/tool-permissions.ts")),
	targets: await import(join(src, "agent/aside-targets.ts")),
	routes: await import(join(src, "agent/aside-target-routes.ts")),
});
