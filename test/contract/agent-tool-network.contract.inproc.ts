/**
 * Agent isolation todo 8 on the registered path: the real webfetch, document MCP, proxy MCP, MCP resource tools and @mcp: mentions
 * of a governed session of the shared candidate engine (production bridge extensions, scripted local model, the engine's own MCP
 * extension with local stdio fixture servers). Every page is a fixture server on 127.0.0.1; the engine's name service is the fixture
 * map (agentNetwork.lookup) and only the fixture page port counts as public, so the fixture gateway and every other loopback port
 * stay protected. No real DNS, internet, real MCP service or paid model is used.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { argsDigest } from "../../host/omo-bridge/agent-tool-adapters.ts";
import { agentToolKey } from "../../src/agent/tool-catalog.ts";
import { enginePolicy, type GrantView, withSessionBaseline } from "../../src/agent/tool-delivery.ts";
import { object, REAL_HOME, startAgentToolEngine, STEP_TIMEOUT, type AgentToolEngine, type Json } from "../fixtures/agent-tool-engine.ts";

const AGENT = "agent-t08";
const CONV = "conv-t08";
const LOOPBACK = "127.0.0.1";
const MCP_SERVER = join(import.meta.dir, "../fixtures/agent-tool-mcp-server.ts");
const MCP_TOOLS = ["mcp_context7_query-docs", "mcp_context7_resolve-library-id", "mcp_docsproxy", "mcp_list_resources", "mcp_read_resource"];
const MCP_INVENTORY_CHANGED = "senpi.rpc.mcp_inventory.changed";
/** The agent's access view and ledger grants as the gateway stores them: a card's answer or the owner's add names no resources. */
const VIEW = { agentId: AGENT, lifecycleEpoch: 1, accessState: "open" as const, authorityEpoch: 1, policyRevision: 1 };
const builtinKey = (name: string) => ({ sourceKind: "builtin", ownerId: "engine", originalName: name, registrationDigest: `t08:${name}` });
const mcpKey = (server: string, tool: string) => ({ sourceKind: "mcp", ownerId: server, originalName: tool, registrationDigest: `t08:${server}/${tool}` });
let ledgerIds = 0;
const ledger = (toolKey: GrantView["toolKey"], operations: readonly string[], resources: readonly string[] | null = null): GrantView =>
	({ id: `t08-grant-${++ledgerIds}`, agentId: AGENT, incarnation: 1, authorityEpoch: 1, toolKey, operations, state: "active", revision: 1, resources });

let h: AgentToolEngine;
let revision = 0;
let inputs = 0;
const evidence: Json[] = [];
const hits = { docs: 0 };
const lookups: string[] = [];
const servers: ReturnType<typeof Bun.serve>[] = [];
let docs = 0;
let gateway = 0;
let fetcher: Json;
let saved: { lookup: unknown; isProtectedAddress: unknown } | undefined;
type Resolvers = ReturnType<typeof Promise.withResolvers<void>>;
let held: { arrived: Resolvers; release: Resolvers } | undefined;
/** The fixture MCP servers' call/read log (their own folder: the engine starts them before this file can see the fixture's root). */
const mcpRoot = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-agent-tool-network-mcp-")));
const mcpLog = join(mcpRoot, "mcp-log.jsonl");
const mcpServer = (server: string, tools: string[], resources: string[], extra: Json = {}) =>
	({ command: process.execPath, args: [MCP_SERVER, JSON.stringify({ server, tools, resources, log: mcpLog })], ...extra });
/** What really reached the fixture MCP servers, as "server:call:name" / "server:read:uri". */
const mcpEffects = () => (existsSync(mcpLog) ? readFileSync(mcpLog, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Json)
	.map((entry) => (entry.call !== undefined ? `${entry.server}:call:${entry.call}` : `${entry.server}:read:${entry.read}`)) : []);

afterAll(() => { console.log(`AGENT_ISOLATION_T08_EVIDENCE ${JSON.stringify(evidence)}`); });

describe("registered path: webfetch, document MCP, proxy MCP, MCP resources and mentions of a governed session", () => {
	const native = () => join(h.engine, "node_modules/@code-yeongyu/senpi/dist");
	const gatewayCalls = () => h.registeredAgent().gatewayCalls.length;
	const page = (path: string, host = "docs.fixture.test") => `http://${host}:${docs}${path}`;
	const origin = (host: string, port: number) => `origin:http://${host}:${port}`;
	const policy = (grants: Json[]) => h.ok("zgw.agent_tool_policy", { policy: { revision: ++revision, grants, missing: "deny" } });
	/**
	 * The gateway's own policy of these ledger grants (enginePolicy + withSessionBaseline): the product-built grant shapes. Only the
	 * revision (this file's counter) and `missing` (deny, so a refused call is not held for a card) are this contract's.
	 */
	const productPolicy = (grants: readonly GrantView[], mode: "legacy" | "managed" = "managed") =>
		h.ok("zgw.agent_tool_policy", { policy: { ...withSessionBaseline(enginePolicy(VIEW, grants, mode)), revision: ++revision, missing: "deny" } });
	/** One model turn that calls `tool`; returns its tool result text (what the model sees). */
	async function callTool(tool: string, args: Json): Promise<string> {
		const before = h.toolResults().length;
		await h.turn(`CALL ${tool} ${JSON.stringify(args)}`, `t08-input-${++inputs}`);
		const results = h.toolResults().slice(before);
		expect(results).toHaveLength(1);
		return (object(results[0]).content as unknown[]).map(object).map((part) => String(part.text ?? "")).join("\n");
	}
	/** The session's own executeTool (preflight, authority, MCP dispatch): for registered tools whose names the scripted model cannot spell. */
	const execute = (tool: string, args: Json) => h.session.executeTool(tool, args, { activateInactiveTool: true })
		.then((out: Json) => JSON.stringify(out), (error: unknown) => String(error));

	beforeAll(async () => {
		h = await startAgentToolEngine("agent-tool-network-", { registered: { agentId: AGENT, convId: CONV }, mcpServers: {
			context7: mcpServer("context7", ["query-docs", "resolve-library-id"], ["context7://guide"]),
			private: mcpServer("private", ["secret"], ["private://r1"]),
			docsproxy: mcpServer("docsproxy", ["search", "remove"], [], { exposure: "proxy" }),
		} });
		// The engine discovers the fixture servers after the session opened: subscribe to its inventory event, then check the current
		// tools, then wait (bounded) for the event that completes them.
		const names = (): string[] => h.session.getAllTools().map((tool: Json) => String(tool.name));
		const complete = () => MCP_TOOLS.every((name) => names().includes(name));
		const ready = Promise.withResolvers<void>();
		const off = h.session._extensionRunner.eventBus.on(MCP_INVENTORY_CHANGED, () => { if (complete()) ready.resolve(); });
		if (complete()) ready.resolve();
		const timer = setTimeout(() => ready.reject(new Error(`timeout:mcp_inventory:${names().filter((name) => name.startsWith("mcp")).join(",")}`)), STEP_TIMEOUT);
		try { await ready.promise; } finally { clearTimeout(timer); off?.(); }
		gateway = Number(new URL(String(process.env.ZGW_WORK_URL)).port);
		const docsServer = Bun.serve({ hostname: LOOPBACK, port: 0, fetch(request) {
			hits.docs++;
			const url = new URL(request.url);
			const text = (body: string, status = 200, headers: Record<string, string> = {}) => new Response(body, { status, headers: { "content-type": "text/plain", ...headers } });
			if (url.pathname === "/page") return text(`docs page ${url.hostname}`);
			if (url.pathname === "/hop") return text("", 302, { location: "/page" });
			if (url.pathname === "/to-gateway") return text("", 302, { location: `http://gw.fixture.test:${gateway}/api/health` });
			if (url.pathname === "/big") return text("a".repeat(5 * 1024 * 1024 + 1));
			if (url.pathname === "/hold") {
				const state = held!;
				return new Response(new ReadableStream({ async start(controller) {
					controller.enqueue(new TextEncoder().encode("first "));
					state.arrived.resolve();
					await state.release.promise;
					controller.enqueue(new TextEncoder().encode("rest-of-body"));
					controller.close();
				} }), { headers: { "content-type": "text/plain" } });
			}
			return text("not found", 404);
		} });
		servers.push(docsServer);
		docs = docsServer.port!;
		fetcher = await import(`${native()}/core/extensions/builtin/webfetch/webfetch/fetcher.js`);
		const network = fetcher.agentNetwork as { lookup: (host: string) => Promise<unknown>; isProtectedAddress: (address: string, port: number) => boolean };
		saved = { lookup: network.lookup, isProtectedAddress: network.isProtectedAddress };
		const real = network.isProtectedAddress;
		const names2: Record<string, string> = { "docs.fixture.test": LOOPBACK, "gw.fixture.test": LOOPBACK, "inside.fixture.test": "192.168.1.20" };
		network.lookup = async (host: string) => {
			lookups.push(host);
			const address = names2[host];
			if (address === undefined) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
			return [{ address, family: 4 }];
		};
		network.isProtectedAddress = (address: string, port: number) => (address === LOOPBACK && port === docs ? false : real(address, port));
	}, 180_000);

	afterAll(async () => {
		held?.release.resolve();
		if (saved) Object.assign(fetcher.agentNetwork as object, saved);
		for (const server of servers) server.stop(true);
		try {
			if (h && !h.disposed) await h.dispose({ file: "t08-registered-network.json", body: { evidence } });
		} finally {
			const trash = join(REAL_HOME, ".Trash", `${basename(mcpRoot)}-${randomUUID()}`);
			renameSync(mcpRoot, trash);
			console.log("AGENT_TOOL_FIXTURE_CLEANUP", JSON.stringify({ source: basename(mcpRoot), destination: trash.replace(REAL_HOME, "~"), action: "move_to_trash" }));
		}
	}, 60_000);

	test("QA-T08-H registered webfetch: the model's call reads an allowed public page and an allowed redirect over the checked connection", async () => {
		// Given: the host's policy grants webfetch for the docs origin.
		await policy([{ toolName: "webfetch", resources: [origin("docs.fixture.test", docs)] }]);
		expect(h.session.hasExternalPermissionAuthority()).toBe(true);
		// When: the model calls webfetch on the page and on a same-origin redirect.
		const direct = await callTool("webfetch", { url: page("/page"), format: "text" });
		const redirected = await callTool("webfetch", { url: page("/hop"), format: "text" });
		// Then: both reached the fixture page; each hop was resolved once by the fence and nothing went to the gateway.
		expect(direct).toContain("docs page docs.fixture.test");
		expect(redirected).toContain("docs page docs.fixture.test");
		expect(lookups).toEqual(["docs.fixture.test", "docs.fixture.test", "docs.fixture.test"]);
		expect(hits.docs).toBe(3);
		// Operator decision 2026-11-21: the webfetch grant a card or the owner's add stores (no site named), pushed by the gateway's own
		// enginePolicy, reads any public page; a redirect to the gateway is still refused at its hop, before a connection.
		const calls = gatewayCalls();
		await productPolicy([ledger(agentToolKey("webfetch")!.toolKey, ["fetch"])]);
		expect(await callTool("webfetch", { url: page("/page"), format: "text" })).toContain("docs page docs.fixture.test");
		expect(await callTool("webfetch", { url: page("/to-gateway"), format: "text" })).toContain("agent_network_protected_address");
		// A legacy agent's pre-294 webfetch (pushed by name, no resources) keeps working the same way.
		await productPolicy([], "legacy");
		expect(await callTool("webfetch", { url: page("/hop"), format: "text" })).toContain("docs page docs.fixture.test");
		expect([lookups.length, hits.docs, gatewayCalls() - calls]).toEqual([8, 7, 0]);
		evidence.push({ id: "QA-T08-H", tool: "webfetch", calls: 6, hops: 8, lookups: lookups.length, pageRequests: hits.docs, gatewayRequests: gatewayCalls() - calls,
			productGrantNoSite: "public page fetched, gateway redirect refused", legacyByName: "fetched" });
	}, 60_000);

	test("QA-T08-F registered webfetch: a redirect to the gateway, a private DNS answer and an ungranted origin release nothing", async () => {
		const sent = hits.docs, calls = gatewayCalls();
		// Given: a grant that names the docs, gateway-name and inside-name origins (so only the address check can refuse those hops).
		await policy([{ toolName: "webfetch", resources: [origin("docs.fixture.test", docs), origin("gw.fixture.test", gateway), origin("inside.fixture.test", docs)] }]);
		// When/Then: a redirect from the allowed page to the fixture gateway is refused at that hop by its address; the gateway is never asked.
		expect(await callTool("webfetch", { url: page("/to-gateway"), format: "text" })).toContain("agent_network_protected_address");
		expect(gatewayCalls()).toBe(calls);
		// A name the DNS answers with a private address is refused before a connection.
		expect(await callTool("webfetch", { url: page("/page", "inside.fixture.test"), format: "text" })).toContain("agent_network_protected_address");
		// Given: the grant covers only the docs origin. The same redirect is refused earlier, by the grant, at the gateway hop.
		await policy([{ toolName: "webfetch", resources: [origin("docs.fixture.test", docs)] }]);
		expect(await callTool("webfetch", { url: page("/to-gateway"), format: "text" })).toContain("scope_not_granted");
		// A public origin the grant does not name is refused by the current grant.
		await policy([{ toolName: "webfetch", resources: [origin("other.fixture.test", docs)] }]);
		expect(await callTool("webfetch", { url: page("/page"), format: "text" })).toContain("scope_not_granted");
		expect(gatewayCalls()).toBe(calls);
		expect(hits.docs).toBe(sent + 2);
		evidence.push({ id: "QA-T08-F/redirect-dns-scope", refused: 4, pageRequests: hits.docs - sent, gatewayRequests: gatewayCalls() - calls });
	}, 60_000);

	test("QA-T08-F registered webfetch: a revoke during the response, an abort and an oversized body release nothing to the model", async () => {
		await policy([{ toolName: "webfetch", resources: [origin("docs.fixture.test", docs)] }]);
		const live = h.session;
		// When: the owner revokes while the page body is still coming.
		held = { arrived: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
		const pending = live.executeTool("webfetch", { url: page("/hold"), format: "text" }).then((out: Json) => JSON.stringify(out), (error: unknown) => String(error));
		await held.arrived.promise;
		await policy([{ toolName: "read" }]);
		held.release.resolve();
		const revoked = await pending;
		// Then: the call fails on the current authority and the body never reaches the caller.
		expect(revoked).toContain("agent_tool_denied");
		expect(revoked).not.toContain("rest-of-body");
		// An abort while the body is held ends the call without a result.
		await policy([{ toolName: "webfetch", resources: [origin("docs.fixture.test", docs)] }]);
		held = { arrived: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
		const abort = new AbortController();
		const aborted = live.executeTool("webfetch", { url: page("/hold"), format: "text" }, { signal: abort.signal }).then((out: Json) => JSON.stringify(out), (error: unknown) => String(error));
		await held.arrived.promise;
		abort.abort();
		held.release.resolve();
		expect((await aborted).toLowerCase()).toContain("abort");
		// A body over the 5 MB cap is refused.
		expect(await callTool("webfetch", { url: page("/big"), format: "text" })).toMatch(/too large/i);
		evidence.push({ id: "QA-T08-F/revoke-abort-cap", revokeReleased: false, abortReleased: false, capRefused: true });
	}, 60_000);

	test("QA-T08-A encoded URLs, mapped loopback, deferred activation and an opaque HTTP tool cannot pass the boundary", async () => {
		await policy([{ toolName: "webfetch", resources: [origin("docs.fixture.test", docs), `origin:http://[::ffff:7f00:1]:${gateway}`, origin("127.0.0.1", gateway)] },
			{ toolName: "fixture_http", resources: [`args:${argsDigest({ url: "https://docs.example/a" })}`] }]);
		const before = lookups.length, sent = hits.docs, calls = gatewayCalls();
		// Encoded credential path, IPv4-mapped loopback and numeric loopback: refused before any lookup or connection, whatever the grant names.
		for (const url of [page("/%6Cogin"), `http://[::ffff:7f00:1]:${gateway}/api/health`, `http://0x7f.1:${gateway}/api/health`]) {
			expect(await callTool("webfetch", { url, format: "text" })).toContain("agent_network_protected_target");
		}
		// The host path (deferred activation of an inactive tool) meets the same fence.
		expect(await execute("webfetch", { url: `http://${LOOPBACK}:${gateway}/api/health`, format: "text" })).toContain("agent_network_protected_target");
		expect([lookups.length - before, hits.docs - sent, gatewayCalls() - calls]).toEqual([0, 0, 0]);
		// An opaque tool that takes any URL runs only with the exact approved arguments.
		const preflight = (input: Json) => h.session.preflightToolCall({ id: `opaque-${++inputs}`, name: "fixture_http" }, input, { waitForEventQueue: false });
		expect(await preflight({ url: "https://docs.example/a" })).toBeUndefined();
		expect(JSON.stringify(await preflight({ url: `http://${LOOPBACK}:${gateway}/api/health` }))).toContain("agent_tool_denied");
		evidence.push({ id: "QA-T08-A", refusedTargets: 4, lookups: 0, pageRequests: 0, gatewayRequests: 0, opaqueExactArgs: true });
	}, 60_000);

	test("QA-T08-H/F registered document MCP: the granted docs tool runs on the fixture MCP server; another docs tool (its schema says readOnly) is refused and never sent", async () => {
		const before = mcpEffects().length;
		// Given: a grant of the docs tool for its exact inner identity (the engine's dispatch operation [server, tool]).
		await policy([{ toolName: "mcp_context7_query-docs", operation: JSON.stringify(["context7", "query-docs"]) }]);
		// When/Then: the session runs it through its own dispatch to the fixture server once.
		expect(await execute("mcp_context7_query-docs", { q: "serve" })).toContain("context7:query-docs answered");
		// Another docs tool of the same server, whose schema says readOnlyHint, has no grant: refused, never sent.
		expect(await execute("mcp_context7_resolve-library-id", { q: "bun" })).toContain("agent_tool_denied");
		// A grant for another inner operation behind the same exposed name does not run this one.
		await policy([{ toolName: "mcp_context7_query-docs", operation: JSON.stringify(["context7", "resolve-library-id"]) }]);
		expect(await execute("mcp_context7_query-docs", { q: "serve" })).toContain("agent_tool_denied");
		// The product-built grant: the ledger grant of context7/query-docs through the gateway's own enginePolicy runs the tool too, and
		// still not its sibling.
		await productPolicy([ledger(mcpKey("context7", "query-docs"), ["query"])]);
		expect(await execute("mcp_context7_query-docs", { q: "product" })).toContain("context7:query-docs answered");
		expect(await execute("mcp_context7_resolve-library-id", { q: "bun" })).toContain("agent_tool_denied");
		expect(mcpEffects().slice(before)).toEqual(["context7:call:query-docs", "context7:call:query-docs"]);
		evidence.push({ id: "QA-T08-H/document-mcp", granted: 2, refused: 3, productBuiltGrantRan: true, serverCalls: mcpEffects().slice(before) });
	}, 60_000);

	test("QA-T08-A registered proxy MCP: the model's proxy call runs only the inner tool its grant names", async () => {
		const before = mcpEffects().length;
		await policy([{ toolName: "mcp_docsproxy", operation: JSON.stringify(["docsproxy", "search"]) }]);
		expect(await callTool("mcp_docsproxy", { op: "call", tool: "search", args: "{}" })).toContain("docsproxy:search answered");
		expect(await callTool("mcp_docsproxy", { op: "call", tool: "remove", args: "{}" })).toContain("agent_tool_denied");
		// A proxy operation without an inner tool identity is not covered by a grant for one inner tool.
		expect(await callTool("mcp_docsproxy", { op: "describe", tool: "remove" })).toContain("agent_tool_denied");
		// The product-built grant of the inner tool docsproxy/search: the proxy runs that inner tool only.
		await productPolicy([ledger(mcpKey("docsproxy", "search"), ["invoke_exact"])]);
		expect(await callTool("mcp_docsproxy", { op: "call", tool: "search", args: "{}" })).toContain("docsproxy:search answered");
		expect(await callTool("mcp_docsproxy", { op: "call", tool: "remove", args: "{}" })).toContain("agent_tool_denied");
		expect(mcpEffects().slice(before)).toEqual(["docsproxy:call:search", "docsproxy:call:search"]);
		evidence.push({ id: "QA-T08-A/proxy-mcp", granted: 2, refused: 3, productBuiltGrantRan: true, serverCalls: mcpEffects().slice(before) });
	}, 60_000);

	test("QA-T08-H/F registered MCP resources: a list without a server shows only the granted server; another server's read is refused and never sent", async () => {
		const before = mcpEffects().length;
		await policy([{ toolName: "mcp_list_resources", resources: ["mcp:context7"] }, { toolName: "mcp_read_resource", resources: ["mcp:context7"] }]);
		const listed = await callTool("mcp_list_resources", {});
		expect(listed).toContain("@mcp:context7/context7://guide");
		expect(listed).not.toContain("private");
		expect(await callTool("mcp_read_resource", { server: "private", uri: "private://r1" })).toContain("agent_tool_denied: scope_not_granted");
		expect(await callTool("mcp_read_resource", { server: "context7", uri: "context7://guide" })).toContain("context7 body of context7://guide");
		// Product-built grants that name no server (a card's or the owner's add): the list and the read reach only the servers of the
		// agent's MCP tool grants, context7 here (its query-docs grant), never private.
		await productPolicy([ledger(builtinKey("mcp_list_resources"), ["read"]), ledger(builtinKey("mcp_read_resource"), ["read"]), ledger(mcpKey("context7", "query-docs"), ["query"])]);
		const derived = await callTool("mcp_list_resources", {});
		expect(derived).toContain("@mcp:context7/context7://guide");
		expect(derived).not.toContain("private");
		expect(await callTool("mcp_read_resource", { server: "private", uri: "private://r1" })).toContain("agent_tool_denied: scope_not_granted");
		expect(await callTool("mcp_read_resource", { server: "context7", uri: "context7://guide" })).toContain("context7 body of context7://guide");
		// The same read grant while the agent holds no MCP tool reads nothing.
		await productPolicy([ledger(builtinKey("mcp_read_resource"), ["read"])]);
		expect(await callTool("mcp_read_resource", { server: "context7", uri: "context7://guide" })).toContain("agent_tool_denied: scope_not_granted");
		expect(mcpEffects().slice(before)).toEqual(["context7:read:context7://guide", "context7:read:context7://guide"]);
		evidence.push({ id: "QA-T08-H/mcp-resources", listedServers: ["context7"], productDerivedServers: ["context7"], serverReads: mcpEffects().slice(before) });
	}, 60_000);

	test("QA-T08-F registered @mcp: mentions: the owner's input expands only the server the read grant names; a refused mention stays as typed and is never read", async () => {
		const before = mcpEffects().length;
		/** The user message of a turn's first provider request: what the input hook made of the owner's text (later requests carry history). */
		const userInput = (from: number) => JSON.stringify((JSON.parse(h.providerRequests[from]!.input) as Json[]).filter((item) => item.role === "user").at(-1));
		await policy([{ toolName: "mcp_read_resource", resources: ["mcp:context7"] }]);
		const sentBefore = h.providerRequests.length;
		await h.turn("compare @mcp:context7/context7://guide with @mcp:private/private://r1", `t08-input-${++inputs}`);
		const seen = userInput(sentBefore);
		expect(seen).toContain("context7 body of context7://guide");
		expect(seen).toContain("@mcp:private/private://r1");
		expect(seen).not.toContain("private body");
		// Without a read grant nothing is expanded or read.
		await policy([{ toolName: "read" }]);
		const quietFrom = h.providerRequests.length;
		await h.turn("again @mcp:context7/context7://guide", `t08-input-${++inputs}`);
		const quiet = userInput(quietFrom);
		expect(quiet).toContain("again @mcp:context7/context7://guide");
		expect(quiet).not.toContain("context7 body");
		// Product-built grants: a read grant naming no server expands only the servers of the agent's MCP tool grants (context7).
		await productPolicy([ledger(builtinKey("mcp_read_resource"), ["read"]), ledger(mcpKey("context7", "query-docs"), ["query"])]);
		const productFrom = h.providerRequests.length;
		await h.turn("product @mcp:context7/context7://guide and @mcp:private/private://r1", `t08-input-${++inputs}`);
		const product = userInput(productFrom);
		expect(product).toContain("context7 body of context7://guide");
		expect(product).toContain("@mcp:private/private://r1");
		expect(product).not.toContain("private body");
		expect(mcpEffects().slice(before)).toEqual(["context7:read:context7://guide", "context7:read:context7://guide"]);
		expect(h.external).toEqual([]);
		evidence.push({ id: "QA-T08-F/mcp-mention", expanded: ["context7", "context7 (product-built)"], refusedMentions: 3, serverReads: mcpEffects().slice(before) });
	}, 60_000);
});
