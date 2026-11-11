import { afterEach, expect, test } from "bun:test";
import * as targets from "../../src/agent/aside-targets.ts";
import * as routes from "../../src/agent/aside-target-routes.ts";
import * as held from "../../host/omo-bridge/agent-aside-tool.ts";
import * as tabs from "../../host/omo-bridge/aside-tabs.ts";
import * as control from "../../host/omo-bridge/agent-control.ts";
import * as store from "../../src/store.ts";
import * as decisions from "../../src/decisions.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import { promptEvent, promptOf, withAgent } from "../fixtures/agent-control.ts";
import { GUARDS } from "./agent-tool-aside-bind.guards.ts";
import { OWNER, world } from "./agent-tool-permissions.guards.ts";

const modules = { targets, routes, held, tabs, control, store, decisions, tools };
for (const guard of GUARDS) test(`agent tool aside bind guard: ${guard.name}`, () => guard.run(modules));

const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });

test("D4: the picker binds a listed tab in the gateway registry, and after allow the deliverer target carries exactly that tab", async () => {
	// Given: a pending zgw_aside read card whose agent did not name a tab, and a bridge listing one open tab.
	const t = world({ store, decisions, tools });
	cleanups.push(t.cleanup);
	const aside = { sourceKind: "gateway", ownerId: "gateway", originalName: "zgw_aside", registrationDigest: "a".repeat(64) };
	const req = t.request({ toolKey: aside, operation: "read", args: { operation: "read" }, scope: null });
	const registry = new targets.AsideTargetRegistry();
	const bridge: string[] = [];
	const deps: routes.AsideTargetHttpDeps = {
		clients: { principal: () => OWNER }, decisions: t.store.asideTargets, registry, candidates: new routes.AsideCandidates(), host: "local",
		gatewayOrigins: ["http://127.0.0.1:8700"], view: (decision) => decision, changed: () => {},
		tabs: routes.bridgeTabPort(async (type) => { bridge.push(type); return { account: "u0", tabs: [{ targetId: "T1", url: "https://example.com/a?x=1", title: "Example" }] }; }),
	};
	const ctx = { trusted: true, device: null };
	// When: the owner lists the tabs and designates the one candidate.
	const listed = await routes.asideTargetHttp(new Request(`http://127.0.0.1:8700/api/decisions/${req.decisionId}/aside-targets`), ctx, deps);
	expect(listed.status).toBe(200);
	const { candidates } = await listed.json() as { candidates: { id: string; url: string }[] };
	expect(candidates.map((c) => c.url)).toEqual(["https://example.com/a"]);
	const bound = await routes.asideTargetHttp(new Request(`http://127.0.0.1:8700/api/decisions/${req.decisionId}/aside-target`, { method: "POST",
		body: JSON.stringify({ candidateId: candidates[0]!.id, expectedRevision: t.store.getDecision(req.decisionId)!.revision }) }), ctx, deps);
	expect(bound.status).toBe(200);
	// Then: the bridge answered both listings, and the allowed call carries the bound tab with its stored args unchanged.
	expect(bridge).toEqual(["zgw_aside_tabs", "zgw_aside_tabs"]);
	const record = t.store.toolPermissions.requestByDecision(req.decisionId)!;
	const answered = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, record.proposalDigest) as Parameters<typeof t.store.answerAgentToolDecision>[1], OWNER);
	const carried = routes.sessionAsideTarget(t.store.asideTargets.boundCall(answered.result!.invocationId!), registry);
	expect(carried).toMatchObject({ args: { operation: "read" }, target: { kind: "borrowed", account: "u0", targetId: "T1", origin: "https://example.com", agentId: "agent-a" } });
	expect(held.carriedAsideTarget(carried, "agent-a").key).toBe(tools.canonicalJson({ operation: "read" }));
});

test("C1: a managed agent without write or edit gets no daily-note or research write instruction until write is granted", async () => withAgent(control, async (f) => {
	// Given: a started agent session with web research on; legacy until the Hub pushes a policy.
	const legacy = promptOf(await f.api.emit("before_agent_start", promptEvent()));
	expect(legacy).toContain("notes/daily/YYYY-MM-DD.md");
	// When: the Hub applies a zero-grant policy (a new managed agent).
	const tools = f.api.rpcHandlers.get("zgw.agent_tool_tools") as unknown as (data: unknown) => unknown;
	tools({ revision: 1, names: [] });
	const managed = promptOf(await f.api.emit("before_agent_start", promptEvent()));
	// Then: no instruction asks for a write; the role prompt itself stays.
	expect(managed).not.toContain("notes/daily/YYYY-MM-DD.md");
	expect(managed).not.toContain(control.RESEARCH_RULES);
	expect(managed).toContain("ROLE_FIXTURE");
	// When: write is granted, the instructions come back.
	tools({ revision: 2, names: ["write"] });
	expect(promptOf(await f.api.emit("before_agent_start", promptEvent()))).toContain("notes/daily/YYYY-MM-DD.md");
}, { extra: "tools: { web: true }" }));
