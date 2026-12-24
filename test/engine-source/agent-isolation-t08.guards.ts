import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { enginePolicy } from "../../src/agent/tool-delivery.ts";
import { withAgentDir } from "../fixtures/engine-source-agent-session.ts";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 8: a registered agent's webfetch, web_search and MCP resource tools (list, read, the new template list and
// @mcp: mentions) reach only what its grant allows, and every network hop passes a fence that checks the target, the grant and the
// name service answer and connects only to the checked addresses. The guards run the patched dispatch.ts and webfetch/fetcher.ts
// (the fence; its guard object carries the authority checks, so it needs no value import of dispatch.ts). TOOL_GUARDS run the real
// webfetch, web_search and MCP resource tools against servers on the loopback address, with a fixture name service; GUARDS also
// checks the wiring in the patched text. The two ledger guards push the grants through the gateway's own enginePolicy.
const NAME = "agent-isolation-t08";
const BUILTIN = "packages/coding-agent/src/core/extensions/builtin";
const DISPATCH = `${BUILTIN}/permission-system/dispatch.ts`;
const FETCHER = `${BUILTIN}/webfetch/webfetch/fetcher.ts`;
const WEBFETCH_TOOL = `${BUILTIN}/webfetch/webfetch/tool.ts`;
const BROWSER_SKILL = `${BUILTIN}/webfetch/webfetch/browser-skill.ts`;
const SEARCH = `${BUILTIN}/websearch/websearch/search.ts`;
const SEARCH_TOOL = `${BUILTIN}/websearch/websearch/tool.ts`;
const RESOURCES = `${BUILTIN}/mcp/resources.ts`;
const TEMPLATES = `${BUILTIN}/mcp/resource-templates.ts`;
const MCP_INDEX = `${BUILTIN}/mcp/index.ts`;
const TYPES = "packages/coding-agent/src/core/extensions/types.ts";
const TARGETS = [DISPATCH, FETCHER, WEBFETCH_TOOL, BROWSER_SKILL, SEARCH, SEARCH_TOOL, RESOURCES, TEMPLATES, MCP_INDEX, TYPES];

type Loose = Record<string, unknown>;
type Json = Record<string, unknown>;
type Decision = { readonly action: string; readonly reason?: string };
interface Start {
	readonly path: string;
	readonly toolName: string;
	readonly toolCallId: string;
	readonly input: unknown;
	readonly ownerPath?: string;
	readonly sourceKind?: string;
	readonly identity?: { readonly owner: unknown; readonly operation: string | undefined };
}
interface ToolGuard {
	readonly toolName: string;
	readonly toolCallId: string;
	readonly checkStart: (call: Start) => Decision | undefined;
	readonly checkResource: (call: Start, resource: string) => Decision | undefined;
}
interface Dispatch {
	registerExternalPermissionAuthority(session: object, authority: unknown): () => void;
	requireExternalPermissionAuthority(session: object, constraint: unknown): void;
	createPolicyPermissionAuthority(policy: unknown): { checkStart(call: Start): Decision; checkResource(call: Start, resource: string): Decision };
	checkExternalToolStart(session: object, call: Start): Decision | undefined;
	checkExternalToolResource(session: object, call: Start, resource: string): Decision | undefined;
	agentToolGuard(ctx: unknown, toolName: string, toolCallId: string): ToolGuard | undefined;
	agentResourceAllowed(guard: ToolGuard, resource: string): boolean;
	agentScopedServers<S extends { readonly server: string }>(servers: readonly S[], server: string | undefined, ctx: unknown, toolName: string, toolCallId: string): S[];
	agentArgsDigest(input: unknown): string;
}
interface Network {
	lookup(host: string): Promise<unknown>;
	isProtectedAddress(address: string, port: number): boolean;
}
type Send = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
interface Fetcher {
	fetchUrl(options: { url: string; format: string; timeoutSeconds?: number; agent?: ToolGuard }): Promise<{ url: string; status: number; body: Uint8Array }>;
	agentTargetRefusal(url: string): string | undefined;
	protectedAddress(address: string): boolean;
	localAddress(address: string, interfaces?: Record<string, readonly { address: string }[]>): boolean;
	agentRelease(guard: ToolGuard, url?: string): void;
	agentFetch(guard: ToolGuard): Send;
	readonly agentNetwork: Network;
}
/** The tools that send through the fence, with the dispatch.ts and fetcher.ts of their own checkout. */
interface Tools {
	readonly dispatch: Loose;
	readonly fetcher: Loose;
	readonly webfetch: Loose;
	readonly search: Loose;
	readonly resources: Loose;
}
export interface Modules {
	readonly dispatch: Loose;
	readonly fetcher: Loose;
	/** Placed on first use. */
	readonly tools: () => Promise<Tools>;
	readonly read: (path: string) => string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const dispatch = (await importPlaced(source, [DISPATCH]))[DISPATCH]!;
	const fetcher = (await importPlaced(source, [FETCHER]))[FETCHER]!;
	let tools: Promise<Tools> | undefined;
	const placeTools = async (): Promise<Tools> => {
		const placed = await importPlaced(source, [DISPATCH, FETCHER, WEBFETCH_TOOL, SEARCH_TOOL, RESOURCES]);
		return { dispatch: placed[DISPATCH]!, fetcher: placed[FETCHER]!, webfetch: placed[WEBFETCH_TOOL]!, search: placed[SEARCH_TOOL]!, resources: placed[RESOURCES]! };
	};
	return { dispatch, fetcher, tools: () => (tools ??= placeTools()), read: source.read, targets: source.targets };
}

/** The named exports as functions; a missing one fails the guard (the engine without the patch has none of the new ones). */
function exportsOf<T>(module: Loose, names: readonly string[]): T {
	for (const name of names) ok(typeof module[name] === "function", `engine source export missing: ${name}`);
	return module as unknown as T;
}
const dispatchOf = (m: Pick<Modules, "dispatch">) => exportsOf<Dispatch>(m.dispatch, ["registerExternalPermissionAuthority", "requireExternalPermissionAuthority",
	"createPolicyPermissionAuthority", "checkExternalToolStart", "checkExternalToolResource", "agentToolGuard", "agentResourceAllowed",
	"agentScopedServers", "agentArgsDigest"]);
const fetcherOf = (m: Pick<Modules, "fetcher">) => {
	const f = exportsOf<Fetcher>(m.fetcher, ["fetchUrl", "agentTargetRefusal", "protectedAddress", "localAddress", "agentRelease", "agentFetch"]);
	ok(typeof m.fetcher.agentNetwork === "object" && m.fetcher.agentNetwork !== null, "engine source export missing: agentNetwork");
	return f;
};

const dotted = (...parts: readonly (string | number)[]) => parts.join(".");
const shown = (value: string) => value.replace(/[.:@]/g, (char) => `[${char}]`);
const LOOPBACK = "127.0.0.1";
let policyRevision = 0;
const governed = (d: Dispatch, grants: readonly Json[]) => {
	const sessionManager = {};
	d.registerExternalPermissionAuthority(sessionManager, d.createPolicyPermissionAuthority({ revision: ++policyRevision, missing: "deny", grants }));
	return { sessionManager };
};
const call = (toolName: string, input: unknown = {}): Start => ({ path: "resource", toolName, toolCallId: "c1", input });
const op = (server: string, tool: string) => JSON.stringify([server, tool]);

/** URLs with the verdict the fence's target check (agentTargetRefusal) must give. */
const TARGET_VERDICTS: readonly (readonly [string, "allow" | "deny"])[] = [
	["https://docs.example/guide", "allow"],
	["https://docs.example/blog/logins-guide", "allow"],
	[`http://${dotted(8, 8, 8, 8)}/`, "allow"],
	["http://[2606:4700::1111]/", "allow"],
	["http://127.0.0.1:8700/api/health", "deny"],
	["http://[::ffff:127.0.0.1]/", "deny"],
	["http://0x7f.0.0.1/", "deny"],
	["http://2130706433/", "deny"],
	[`http://${dotted(10, 1, 2, 3)}/`, "deny"],
	[`http://${dotted(169, 254, 169, 254)}/latest/meta-data`, "deny"],
	[`http://${dotted(100, 100, 1, 1)}/`, "deny"],
	["http://[fd00::1]/", "deny"],
	["http://[fe80::1]/", "deny"],
	["http://app.localhost/", "deny"],
	[`http://${dotted("printer", "local")}/`, "deny"],
	[`http://${dotted("db", "internal")}/`, "deny"],
	["http://localhost./", "deny"],
	["https://docs.example/login", "deny"],
	["https://docs.example/%6Cogin", "deny"],
	["https://docs.example/a/%2e%2e/login", "deny"],
	["https://docs.example/%256Cogin", "deny"],
	[`https://user:${["pw", "docs.example"].join("@")}/`, "deny"],
	[`https://${["user", "docs.example"].join("@")}/`, "deny"],
	["ftp://docs.example/", "deny"],
	["not a url", "deny"],
];
/** Addresses the fence (protectedAddress) must call protected, or public. */
const PROTECTED_ADDRESSES = ["127.0.0.1", "127.8.0.1", dotted(10, 0, 0, 1), dotted(172, 16, 5, 4), dotted(172, 31, 255, 255), dotted(192, 168, 0, 10),
	dotted(169, 254, 169, 254), dotted(100, 64, 0, 1), dotted(100, 127, 255, 254), "0.0.0.0", dotted(224, 0, 0, 1), dotted(255, 255, 255, 255), dotted(198, 18, 0, 1),
	"192.0.2.1", "198.51.100.1", "203.0.113.1", "::", "::1", "::ffff:127.0.0.1", "::ffff:7f00:1", `::ffff:${dotted(10, 0, 0, 1)}`, "64:ff9b::a00:1", "2002:7f00:1::",
	["fd12", ":1"].join(":"), "fc00::1", ["fe80", ":1%en0"].join(":"), "fec0::1", "ff02::1", "2001:db8::1", "2001:0:4136:e378::1", "not-an-address"];
const PUBLIC_ADDRESSES = [dotted(8, 8, 8, 8), dotted(1, 1, 1, 1), dotted(172, 32, 0, 1), dotted(100, 128, 0, 1), dotted(93, 184, 216, 34), "2606:4700::1111",
	"2a00:1450:4001::200e", `::ffff:${dotted(8, 8, 8, 8)}`, "2606:4700::ffff:7f00:1", "2606:ff9b::7f00:1", "2606:4700::7f00:1", "2001:4860:4860:0:0:0:0:8888", "2a00:0:1::1"];

/** A guard whose start answer is `start()` and that covers exactly `origins` (every origin when "any"). */
function fixedGuard(origins: readonly string[] | "any", start: () => Decision = () => ({ action: "allow" }), toolName = "webfetch"): ToolGuard & { asked: string[] } {
	const asked: string[] = [];
	return {
		toolName, toolCallId: "g1", asked,
		checkStart: () => start(),
		checkResource: (_call, resource) => {
			asked.push(resource);
			return origins === "any" || origins.includes(resource) ? { action: "allow" } : { action: "deny", reason: "scope_not_granted" };
		},
	};
}

interface World {
	readonly port: number;
	readonly hits: Record<string, number>;
	readonly lookups: string[];
	readonly url: (host: string, path: string) => string;
}
/**
 * A loopback HTTP server and a fixture name service: site.example and other.example answer the loopback address, private.example
 * a private one, mixed.example both. Only the loopback address counts as public here; every other check is the engine's own.
 */
async function world(f: Fetcher, run: (w: World) => Promise<void>): Promise<void> {
	const hits: Record<string, number> = {};
	const lookups: string[] = [];
	let port = 0;
	const server = createServer((request: IncomingMessage, response: ServerResponse) => {
		const path = request.url ?? "/";
		hits[path] = (hits[path] ?? 0) + 1;
		const redirect = (location: string, status = 302) => { response.writeHead(status, { location }); response.end(); };
		if (path === "/page") { response.writeHead(200, { "content-type": "text/plain" }); response.end("page body"); }
		else if (path === "/same") redirect("/page");
		else if (path === "/to-localhost") redirect(`http://localhost:${port}/page`);
		else if (path === "/to-other") redirect(`http://other.example:${port}/page`);
		else if (path === "/post303") redirect("/echo", 303);
		else if (path === "/post307") redirect("/echo", 307);
		else if (path === "/echo") { response.writeHead(200, { "content-type": "text/plain", "x-fixture": "kept" }); response.end(request.method); }
		else { response.writeHead(404); response.end(); }
	});
	await new Promise<void>((resolve) => server.listen(0, LOOPBACK, resolve));
	port = (server.address() as AddressInfo).port;
	const network = f.agentNetwork;
	const original = { lookup: network.lookup, isProtectedAddress: network.isProtectedAddress };
	const answers: Record<string, readonly string[]> = {
		"site.example": [LOOPBACK], "other.example": [LOOPBACK], "private.example": [dotted(10, 0, 0, 1)], "mixed.example": [LOOPBACK, dotted(10, 0, 0, 1)],
	};
	network.lookup = async (host) => { lookups.push(host); return (answers[host] ?? []).map((address) => ({ address })); };
	network.isProtectedAddress = (address) => address !== LOOPBACK && f.protectedAddress(address);
	try {
		await run({ port, hits, lookups, url: (host, path) => `http://${host}:${port}${path}` });
	} finally {
		network.lookup = original.lookup;
		network.isProtectedAddress = original.isProtectedAddress;
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
}
const text = (body: Uint8Array) => new TextDecoder().decode(body);
const deniedWith = (reason: string) => new RegExp(`^Error: agent_tool_denied: ${reason}$`);

const FENCE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a resource check follows the current authority; an ungoverned session has none, any fault or missing support refuses",
		run(m) {
			const d = dispatchOf(m);
			strictEqual(d.checkExternalToolResource({}, call("webfetch"), "origin:https://any.example"), undefined);
			const session = {};
			let answer: () => unknown = () => ({ action: "allow" });
			const retire = d.registerExternalPermissionAuthority(session, { describe: () => ({}), request: () => ({ requestId: "r" }),
				checkStart: () => ({ action: "allow" }), checkResource: () => answer(), settle: () => undefined });
			deepStrictEqual(d.checkExternalToolResource(session, call("webfetch"), "origin:x"), { action: "allow" });
			answer = () => ({ action: "deny", reason: "policy" });
			deepStrictEqual(d.checkExternalToolResource(session, call("webfetch"), "origin:x"), { action: "deny", reason: "policy" });
			answer = () => { throw new Error("broke"); };
			deepStrictEqual(d.checkExternalToolResource(session, call("webfetch"), "origin:x"), { action: "deny", reason: "agent_authority_failed" });
			for (const bad of [{ action: "hold" }, "allow", null, undefined]) {
				answer = () => bad;
				deepStrictEqual(d.checkExternalToolResource(session, call("webfetch"), "origin:x"), { action: "deny", reason: "agent_authority_invalid_decision" });
			}
			answer = () => ({ action: "allow" });
			retire();
			deepStrictEqual(d.checkExternalToolResource(session, call("webfetch"), "origin:x"), { action: "deny", reason: "agent_authority_retired" });
			const bare = {};
			d.registerExternalPermissionAuthority(bare, { describe: () => ({}), request: () => ({ requestId: "r" }), checkStart: () => ({ action: "allow" }), settle: () => undefined });
			deepStrictEqual(d.checkExternalToolResource(bare, call("webfetch"), "origin:x"), { action: "deny", reason: "agent_authority_resource_unsupported" });
		},
	},
	{
		name: "a grant naming nothing covers webfetch origins, web_search's provider and the MCP tools' servers; a named grant only what it names",
		run(m) {
			const d = dispatchOf(m);
			const resource = (grants: readonly Json[], toolName: string, value: string) => d.checkExternalToolResource(governed(d, grants).sessionManager, call(toolName), value)?.action;
			const docsTool = { toolName: "query-docs", owner: "context7", operation: op("context7", "query-docs"), resources: [] };
			strictEqual(resource([{ toolName: "webfetch", resources: [] }], "webfetch", "origin:https://any.example"), "allow");
			strictEqual(resource([{ toolName: "webfetch" }], "webfetch", "origin:https://any.example"), "allow");
			strictEqual(resource([{ toolName: "webfetch", resources: [] }], "webfetch", "provider:engine/web_search"), "deny");
			strictEqual(resource([{ toolName: "webfetch", resources: ["origin:https://docs.example"] }], "webfetch", "origin:https://any.example"), "deny");
			strictEqual(resource([{ toolName: "webfetch", resources: ["origin:https://docs.example"] }], "webfetch", "origin:https://docs.example"), "allow");
			strictEqual(resource([{ toolName: "web_search", resources: [] }], "web_search", "provider:engine/web_search"), "allow");
			strictEqual(resource([{ toolName: "web_search", resources: [] }], "web_search", "origin:https://any.example"), "deny");
			strictEqual(resource([{ toolName: "web_search", resources: ["provider:other/web_search"] }], "web_search", "provider:engine/web_search"), "deny");
			strictEqual(resource([{ toolName: "web_search", resources: ["origin:https://search.example"] }], "web_search", "provider:engine/web_search"), "deny");
			strictEqual(resource([{ toolName: "web_search", resources: ["provider:engine/web_search"] }], "web_search", "provider:engine/web_search"), "allow");
			strictEqual(resource([{ toolName: "$web_search", resources: [] }], "$web_search", "provider:engine/$web_search"), "deny");
			strictEqual(resource([{ toolName: "read", resources: [] }], "read", "origin:https://any.example"), "deny");
			strictEqual(resource([{ toolName: "webfetch" }], "read", "origin:https://any.example"), "deny");
			strictEqual(resource([{ toolName: "mcp_list_resources", resources: ["mcp:docs"] }], "mcp_list_resources", "mcp:docs"), "allow");
			strictEqual(resource([{ toolName: "mcp_list_resources", resources: ["mcp:docs"] }, docsTool], "mcp_list_resources", "mcp:context7"), "deny");
			strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }], "mcp_read_resource", "mcp:docs"), "deny");
			strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, docsTool], "mcp_read_resource", "mcp:context7"), "allow");
			strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, docsTool], "mcp_read_resource", "mcp:private"), "deny");
			strictEqual(resource([{ toolName: "mcp_list_resources", resources: [] }, docsTool], "mcp_list_resources", "mcp:context7"), "allow");
			// The template list (new upstream tool) follows the same server rule as the resource list.
			strictEqual(resource([{ toolName: "mcp_list_resource_templates", resources: [] }, docsTool], "mcp_list_resource_templates", "mcp:context7"), "allow");
			strictEqual(resource([{ toolName: "mcp_list_resource_templates", resources: [] }, docsTool], "mcp_list_resource_templates", "mcp:private"), "deny");
			strictEqual(resource([{ toolName: "mcp_list_resource_templates", resources: [] }], "mcp_list_resource_templates", "mcp:context7"), "deny");
			// An exact dispatch grant of a server tool names its server too; a grant whose owner contradicts its operation names none.
			const exact = { toolName: "mcp_private_secret", operation: op("private", "secret") };
			strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, exact], "mcp_read_resource", "mcp:private"), "allow");
			strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, { ...exact, owner: "evil" }], "mcp_read_resource", "mcp:private"), "deny");
			// Only a [server, tool] pair of two non-empty names is a server tool's identity.
			for (const operation of [JSON.stringify(["", "q"]), JSON.stringify(["docs", "q", "extra"]), JSON.stringify(["docs"]), JSON.stringify(["docs", 1]), "{", "docs"])
				strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, { toolName: "q", operation }], "mcp_read_resource", "mcp:docs"), "deny", operation);
			strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, { toolName: "q", operation: op("", "q") }], "mcp_read_resource", "mcp:"), "deny");
			strictEqual(resource([docsTool], "mcp_read_resource", "mcp:context7"), "deny");
		},
	},
	{
		name: "an MCP grant runs exactly its server tool from the MCP extension; args: resources pin an opaque tool's exact arguments; bad resources are refused",
		run(m) {
			const d = dispatchOf(m);
			const { sessionManager } = governed(d, [{ toolName: "query-docs", owner: "context7", operation: op("context7", "query-docs"), resources: [] }]);
			const entry = { name: "context7" };
			const start = (c: Json) => d.checkExternalToolStart(sessionManager, { toolCallId: "c1", input: { q: "x" }, ...c } as unknown as Start)?.action;
			strictEqual(start({ path: "direct", toolName: "mcp_context7_query-docs", sourceKind: "builtin", ownerPath: "<builtin:mcp>", identity: { owner: entry, operation: op("context7", "query-docs") } }), "allow");
			strictEqual(start({ path: "mcp", toolName: "mcp_context7_query-docs", identity: { owner: entry, operation: op("context7", "query-docs") } }), "allow");
			strictEqual(start({ path: "mcp", toolName: "mcp_context7_query-docs_1a2b", identity: { owner: entry, operation: op("context7", "query-docs") } }), "allow");
			strictEqual(start({ path: "mcp", toolName: "mcp_context7_resolve", identity: { owner: entry, operation: op("context7", "resolve") } }), "deny");
			strictEqual(start({ path: "mcp", toolName: "mcp_context7b_query-docs", identity: { owner: entry, operation: op("context7b", "query-docs") } }), "deny");
			strictEqual(start({ path: "direct", toolName: "query-docs", sourceKind: "extension", ownerPath: "/ext/fake.js", identity: { owner: "context7", operation: op("context7", "query-docs") } }), "deny");
			strictEqual(start({ path: "nested", toolName: "query-docs", identity: { owner: "context7", operation: op("context7", "query-docs") } }), "deny");
			strictEqual(start({ path: "mcp", toolName: "mcp_context7_query-docs", identity: { owner: entry, operation: "describe" } }), "deny");
			strictEqual(start({ path: "mcp", toolName: "mcp_context7_query-docs" }), "deny");
			// The digest is the sha256 of the key-sorted JSON (the gateway's canonicalJson), nested keys and arrays included.
			const sorted = JSON.stringify({ a: [{ x: 1, y: 2 }], b: null });
			strictEqual(d.agentArgsDigest({ b: null, a: [{ y: 2, x: 1 }] }), createHash("sha256").update(sorted).digest("hex"));
			strictEqual(d.agentArgsDigest(undefined), createHash("sha256").update("null").digest("hex"));
			const pinned = governed(d, [{ toolName: "fixture_http", resources: [`args:${d.agentArgsDigest({ url: "https://docs.example/a" })}`, "origin:https://docs.example"] }]);
			const pinnedStart = (input: unknown) => d.checkExternalToolStart(pinned.sessionManager, call("fixture_http", input))?.action;
			strictEqual(pinnedStart({ url: "https://docs.example/a" }), "allow");
			strictEqual(pinnedStart({ url: "https://docs.example/b" }), "deny");
			for (const resources of ["origin:x", [""], [1], {}])
				throws(() => d.createPolicyPermissionAuthority({ revision: 1, grants: [{ toolName: "webfetch", resources }] }),
					(error: unknown) => error instanceof TypeError && error.message === "agent_policy_grants_invalid");
		},
	},
	{
		name: "a tool guard exists for a governed or managed session only; the MCP server lists of a governed session are scoped, a named server outside it refused",
		run(m) {
			const d = dispatchOf(m);
			strictEqual(d.agentToolGuard({ sessionManager: {} }, "webfetch", "c1"), undefined);
			strictEqual(d.agentToolGuard(undefined, "webfetch", "c1"), undefined);
			strictEqual(d.agentToolGuard({ sessionManager: null }, "webfetch", "c1"), undefined);
			const ctx = governed(d, [{ toolName: "mcp_list_resources", resources: ["mcp:docs"] }, { toolName: "mcp_read_resource", resources: ["mcp:docs"] }]);
			const guard = d.agentToolGuard(ctx, "mcp_list_resources", "c1");
			ok(guard !== undefined);
			deepStrictEqual([guard.toolName, guard.toolCallId], ["mcp_list_resources", "c1"]);
			deepStrictEqual([d.agentResourceAllowed(guard, "mcp:docs"), d.agentResourceAllowed(guard, "mcp:private")], [true, false]);
			deepStrictEqual(guard.checkStart(call("mcp_list_resources")), { action: "allow" });
			deepStrictEqual(guard.checkStart(call("bash")), { action: "deny", reason: "no_grant" });
			// A managed session (todo 2) before its policy arrives: governed, and every resource refused.
			const managed = { sessionManager: {} };
			d.requireExternalPermissionAuthority(managed.sessionManager, { role: "agent", agentId: "a", convId: "c" });
			const pending = d.agentToolGuard(managed, "webfetch", "c1");
			ok(pending !== undefined);
			strictEqual(d.agentResourceAllowed(pending, "origin:https://docs.example"), false);
			const servers = [{ server: "docs" }, { server: "private" }];
			deepStrictEqual(d.agentScopedServers(servers, undefined, ctx, "mcp_list_resources", "c1"), [{ server: "docs" }]);
			deepStrictEqual(d.agentScopedServers(servers, "docs", ctx, "mcp_read_resource", "c1"), [{ server: "docs" }]);
			throws(() => d.agentScopedServers(servers, "private", ctx, "mcp_read_resource", "c1"), deniedWith("scope_not_granted"));
			throws(() => d.agentScopedServers(servers, "docs", ctx, "mcp_list_resource_templates", "c1"), deniedWith("scope_not_granted"));
			deepStrictEqual(d.agentScopedServers(servers, undefined, ctx, "mcp_list_resource_templates", "c1"), []);
			deepStrictEqual(d.agentScopedServers(servers, undefined, managed, "mcp_read_resource", "c1"), []);
			// An ungoverned session (CLI, main, work) keeps every server, and a named one alone.
			deepStrictEqual(d.agentScopedServers(servers, undefined, { sessionManager: {} }, "mcp_list_resources", "c1"), servers);
			deepStrictEqual(d.agentScopedServers(servers, "private", undefined, "mcp_read_resource", "c1"), [{ server: "private" }]);
			deepStrictEqual(d.agentScopedServers(servers, "nope", undefined, "mcp_read_resource", "c1"), []);
		},
	},
	{
		name: "the fence's target check refuses credential pages, local names, internal and literal addresses, user info and other schemes",
		run(m) {
			const f = fetcherOf(m);
			for (const [url, verdict] of TARGET_VERDICTS)
				strictEqual(f.agentTargetRefusal(url) === undefined ? "allow" : "deny", verdict, shown(url));
			strictEqual(f.agentTargetRefusal("ftp://docs.example/"), "agent_network_invalid_target");
			strictEqual(f.agentTargetRefusal("https://docs.example/login"), "agent_network_protected_target");
			// Decoded up to three times: a login path encoded three times is one; a fourth layer stays an encoded name.
			deepStrictEqual([f.agentTargetRefusal("https://docs.example/%25256Cogin"), f.agentTargetRefusal("https://docs.example/%2525256Cogin")],
				["agent_network_protected_target", undefined]);
			for (const path of ["/LOGIN", "/sign-in/", "/password?x", "/oauth/authorize", "/credential", "/credentials", "/2fa"])
				strictEqual(f.agentTargetRefusal(`https://docs.example${path}`), "agent_network_protected_target", path);
			for (const path of ["/signing", "/securityx", "/loginx"]) strictEqual(f.agentTargetRefusal(`https://docs.example${path}`), undefined, path);
		},
	},
	{
		name: "the address classifier protects loopback, private, shared, link-local, reserved and mapped addresses and this machine's own",
		run(m) {
			const f = fetcherOf(m);
			for (const address of PROTECTED_ADDRESSES) strictEqual(f.protectedAddress(address), true, shown(address));
			for (const address of PUBLIC_ADDRESSES) strictEqual(f.protectedAddress(address), false, shown(address));
			const interfaces = { en0: [{ address: "2a00:1450:4001::200e" }, { address: dotted(93, 184, 216, 34) }], lo0: [{ address: ["fe80", ":1%lo0"].join(":") }] };
			for (const address of ["2a00:1450:4001:0:0:0:0:200e", dotted(93, 184, 216, 34), "fe80::1"]) strictEqual(f.localAddress(address, interfaces), true, shown(address));
			for (const address of ["2a00:1450:4001::200f", dotted(8, 8, 8, 8)]) strictEqual(f.localAddress(address, interfaces), false, shown(address));
		},
	},
	{
		name: "the release check asks the start and the hop's resource each time; an unclassified tool or a revoked start refuses",
		run(m) {
			const f = fetcherOf(m);
			const guard = fixedGuard(["origin:https://docs.example"]);
			f.agentRelease(guard, "https://docs.example/a");
			throws(() => f.agentRelease(guard, "https://any.example/a"), deniedWith("scope_not_granted"));
			deepStrictEqual(guard.asked, ["origin:https://docs.example", "origin:https://any.example"]);
			// webfetch without a URL (its first start check) asks no resource; web_search asks its provider.
			f.agentRelease(guard);
			strictEqual(guard.asked.length, 2);
			const search = fixedGuard(["provider:engine/web_search"], undefined, "web_search");
			f.agentRelease(search);
			deepStrictEqual(search.asked, ["provider:engine/web_search"]);
			throws(() => f.agentRelease(fixedGuard("any", undefined, "read"), "https://docs.example/a"), deniedWith("agent_network_tool_unclassified"));
			throws(() => f.agentRelease(fixedGuard("any", () => ({ action: "deny", reason: "revoked" })), "https://docs.example/a"), deniedWith("revoked"));
			throws(() => f.agentRelease(fixedGuard("any", () => ({ action: "hold" })), "https://docs.example/a"), deniedWith("agent_authority_missing"));
		},
	},
	{
		name: "a governed webfetch follows checked hops over the pinned address; localhost, an ungranted origin and protected answers are refused before any request",
		async run(m) {
			const f = fetcherOf(m);
			await world(f, async (w) => {
				const grant = fixedGuard([`origin:http://site.example:${w.port}`]);
				const fetched = await f.fetchUrl({ url: w.url("site.example", "/same"), format: "text", timeoutSeconds: 10, agent: grant });
				deepStrictEqual([text(fetched.body), fetched.url, fetched.status], ["page body", w.url("site.example", "/page"), 200]);
				deepStrictEqual([w.lookups, w.hits["/same"], w.hits["/page"]], [["site.example", "site.example"], 1, 1]);
				await rejects(f.fetchUrl({ url: w.url("site.example", "/to-localhost"), format: "text", timeoutSeconds: 10, agent: grant }), deniedWith("agent_network_protected_target"));
				await rejects(f.fetchUrl({ url: w.url("site.example", "/to-other"), format: "text", timeoutSeconds: 10, agent: grant }), deniedWith("scope_not_granted"));
				deepStrictEqual([w.hits["/page"], w.lookups.filter((host) => host === "other.example")], [1, []]);
				const any = fixedGuard("any");
				await rejects(f.fetchUrl({ url: w.url("private.example", "/page"), format: "text", timeoutSeconds: 10, agent: any }), deniedWith("agent_network_protected_address"));
				await rejects(f.fetchUrl({ url: w.url("mixed.example", "/page"), format: "text", timeoutSeconds: 10, agent: any }), deniedWith("agent_network_protected_address"));
				await rejects(f.fetchUrl({ url: w.url("unknown.example", "/page"), format: "text", timeoutSeconds: 10, agent: any }), deniedWith("agent_network_protected_address"));
				await rejects(f.fetchUrl({ url: `http://${LOOPBACK}:${w.port}/page`, format: "text", timeoutSeconds: 10, agent: any }), deniedWith("agent_network_protected_target"));
				strictEqual(w.hits["/page"], 1);
				// A start revoked while the response arrives: the received body is never released.
				let starts = 0;
				const revoking = fixedGuard("any", () => (++starts > 1 ? { action: "deny", reason: "revoked" } : { action: "allow" }));
				await rejects(f.fetchUrl({ url: w.url("site.example", "/page"), format: "text", timeoutSeconds: 10, agent: revoking }), deniedWith("revoked"));
				deepStrictEqual([starts, w.hits["/page"]], [2, 2]);
			});
		},
	},
	{
		name: "a governed provider fetch checks each hop; 303 and a POST's 302 continue as GET, 307 keeps the POST; status and headers pass through",
		async run(m) {
			const f = fetcherOf(m);
			await world(f, async (w) => {
				const send = f.agentFetch(fixedGuard("any", undefined, "web_search"));
				const see = await send(w.url("site.example", "/post303"), { method: "POST", body: "q=1", headers: { "content-type": "application/x-www-form-urlencoded" } });
				deepStrictEqual([see.status, await see.text(), see.headers.get("x-fixture"), see.url], [200, "GET", "kept", w.url("site.example", "/echo")]);
				const keep = await send(w.url("site.example", "/post307"), { method: "POST", body: "q=1" });
				strictEqual(await keep.text(), "POST");
				await rejects(send(w.url("site.example", "/to-localhost")), deniedWith("agent_network_protected_target"));
				deepStrictEqual([w.hits["/echo"], w.hits["/page"]], [2, undefined]);
				strictEqual(w.lookups.every((host) => host === "site.example"), true);
			});
		},
	},
];

/** The agent's ledger view and a grant as AgentToolPermissionStore.policyGrants returns them: the input of the gateway's enginePolicy. */
const VIEW = { agentId: "ag-1", lifecycleEpoch: 3, accessState: "open", authorityEpoch: 7, policyRevision: 11 } as const;
let ledgerGrants = 0;
const ledgerGrant = (originalName: string, operations: readonly string[], resources: readonly string[] | null, sourceKind = "builtin", ownerId = "engine") => ({
	id: `g${++ledgerGrants}`, agentId: VIEW.agentId, incarnation: VIEW.lifecycleEpoch, authorityEpoch: VIEW.authorityEpoch,
	toolKey: { sourceKind, ownerId, originalName, registrationDigest: "d".repeat(64) }, operations, resources, state: "active", revision: 1 }) as never;
/** A session governed by exactly the policy the gateway pushes for these ledger rows. */
const pushed = (d: Dispatch, rows: readonly never[]) => {
	const session = {};
	d.registerExternalPermissionAuthority(session, d.createPolicyPermissionAuthority({ ...enginePolicy(VIEW, rows), revision: ++policyRevision, missing: "deny" }));
	return session;
};

/** The gateway's pushed policy in the engine's authority. */
const LEDGER_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the gateway's MCP grant runs exactly that server tool from the MCP extension; another tool, a look-alike extension or path never matches",
		run(m) {
			const d = dispatchOf(m);
			const session = pushed(d, [ledgerGrant("query-docs", ["query"], [], "mcp", "context7")]);
			// The object the MCP extension passes as the identity's owner, and its operation of the same tool.
			const mcp = (server: string, tool: string) => ({ owner: { name: server }, operation: op(server, tool) });
			const start = (c: Json) => d.checkExternalToolStart(session, { toolCallId: "c1", input: { q: "x" }, ...c } as unknown as Start)?.action;
			strictEqual(start({ path: "direct", toolName: "mcp_context7_query-docs", sourceKind: "builtin", ownerPath: "<builtin:mcp>", identity: mcp("context7", "query-docs") }), "allow");
			strictEqual(start({ path: "mcp", toolName: "mcp_context7_query-docs", identity: mcp("context7", "query-docs") }), "allow");
			strictEqual(start({ path: "mcp", toolName: "mcp_context7_query-docs_1a2b", identity: mcp("context7", "query-docs") }), "allow");
			strictEqual(start({ path: "mcp", toolName: "mcp_context7_resolve-library-id", identity: mcp("context7", "resolve-library-id") }), "deny");
			strictEqual(start({ path: "mcp", toolName: "mcp_context7b_query-docs", identity: mcp("context7b", "query-docs") }), "deny");
			const spelled = { owner: "context7", operation: op("context7", "query-docs") };
			strictEqual(start({ path: "direct", toolName: "query-docs", sourceKind: "extension", ownerPath: "/ext/fake.js", identity: spelled }), "deny");
			strictEqual(start({ path: "nested", toolName: "query-docs", identity: spelled }), "deny");
			strictEqual(start({ path: "direct", toolName: "query-docs", sourceKind: "builtin", ownerPath: "builtin:read" }), "deny");
			strictEqual(start({ path: "mcp", toolName: "mcp_context7_query-docs", identity: { owner: { name: "context7" }, operation: "describe" } }), "deny");
			strictEqual(start({ path: "mcp", toolName: "mcp_context7_query-docs" }), "deny");
		},
	},
	{
		name: "ledger grants pushed by the gateway get the decided verdicts: web grants naming no site, named sites, protected targets and MCP resource servers",
		run(m) {
			const d = dispatchOf(m);
			const f = fetcherOf(m);
			const docsTool = ledgerGrant("query-docs", ["query"], [], "mcp", "context7");
			// Resources null: a card's, the owner's add or a legacy grant.
			const sets: Record<string, readonly never[]> = {
				fetchNone: [ledgerGrant("webfetch", ["fetch"], null)], fetchEmpty: [ledgerGrant("webfetch", ["fetch"], [])],
				fetchDocs: [ledgerGrant("webfetch", ["fetch"], ["origin:https://docs.example"])],
				searchNone: [ledgerGrant("web_search", ["search"], null)], searchOther: [ledgerGrant("web_search", ["search"], ["provider:other/web_search"])],
				readWithTool: [ledgerGrant("mcp_read_resource", ["read"], null), docsTool], readNamed: [ledgerGrant("mcp_read_resource", ["read"], ["mcp:docs"]), docsTool],
				readAlone: [ledgerGrant("mcp_read_resource", ["read"], null)], none: [],
			};
			const allowed = (set: string, toolName: string, input: Json, resource: string): boolean => {
				const session = pushed(d, sets[set]!);
				const c = { path: "network", toolName, toolCallId: "agree", input };
				return d.checkExternalToolStart(session, c)?.action === "allow" && d.checkExternalToolResource(session, c, resource)?.action === "allow";
			};
			const seen: string[] = [];
			const note = (line: string, allow: boolean) => { if (allow) seen.push(line); };
			const urls = ["https://docs.example/a", "https://other.example/b", "http://127.0.0.1:8700/api/health", "http://[::ffff:7f00:1]/", "https://docs.example/%6Cogin", `http://${dotted(10, 0, 0, 1)}/`];
			for (const set of ["fetchNone", "fetchEmpty", "fetchDocs", "searchNone", "none"])
				for (const url of urls) note(`${set} ${url}`, f.agentTargetRefusal(url) === undefined && allowed(set, "webfetch", { url }, `origin:${new URL(url).origin}`));
			for (const set of ["searchNone", "searchOther", "fetchNone", "none"]) note(`${set} web_search`, allowed(set, "web_search", { query: "bun" }, "provider:engine/web_search"));
			for (const set of ["readWithTool", "readNamed", "readAlone", "none"])
				for (const server of ["docs", "context7", "private"]) note(`${set} ${server}`, allowed(set, "mcp_read_resource", { server }, `mcp:${server}`));
			// Operator decision 2026-11-21; every row that is not listed is refused.
			deepStrictEqual(seen, ["fetchNone https://docs.example/a", "fetchNone https://other.example/b", "fetchEmpty https://docs.example/a", "fetchEmpty https://other.example/b",
				"fetchDocs https://docs.example/a", "searchNone web_search", "readWithTool context7", "readNamed docs"]);
		},
	},
];

interface ToolContext { readonly sessionManager?: object; readonly isProjectTrusted?: () => boolean }
interface ToolResult { readonly content: readonly { readonly text?: string }[]; readonly details: Loose }
interface Tool { execute(id: string, params: unknown, signal: AbortSignal | undefined, onUpdate: undefined, ctx: ToolContext): Promise<ToolResult> }
type Answers = () => { readonly address: string; readonly family: number }[];
interface ToolWorld {
	readonly tools: Tools;
	readonly d: Dispatch;
	readonly f: Fetcher;
	readonly hits: Record<"docs" | "other" | "gateway" | "search", number>;
	readonly lookups: string[];
	/** The port of every address check. */
	readonly ports: number[];
	/** The fixture name service. */
	readonly names: Map<string, Answers>;
	readonly port: Readonly<Record<"docs" | "other" | "gateway" | "search", number>>;
	readonly docs: (path: string) => string;
	/** The next /hold answer of docs: `arrived` once its first part went out, `release` lets the rest go. */
	hold(): { readonly arrived: Promise<void>; release(): void };
	/** Reads `url` with the real webfetch tool. */
	read(ctx: ToolContext, url: string, signal?: AbortSignal): Promise<string>;
}
const partsOf = (result: ToolResult) => result.content.map((part) => part.text ?? "").join("");
const LIMIT = 5 * 1024 * 1024;

/**
 * Runs a guard over loopback servers: a site, another site, "the gateway" and a search provider. The fence's name service is the map
 * `names`; the two sites' and the provider's ports count as public, every other address keeps the engine's own classification.
 */
const withTools = (run: (w: ToolWorld) => Promise<void>) => (m: Modules): Promise<void> => withAgentDir(async () => {
	dispatchOf(m);
	const tools = await m.tools();
	const d = dispatchOf(tools);
	const f = fetcherOf(tools);
	const hits = { docs: 0, other: 0, gateway: 0, search: 0 };
	const lookups: string[] = [];
	const ports: number[] = [];
	const servers: ReturnType<typeof Bun.serve>[] = [];
	const serve = (name: keyof typeof hits, answer: (url: URL, request: Request) => Response | Promise<Response>): number => {
		const server = Bun.serve({ hostname: LOOPBACK, port: 0, fetch(request) { hits[name]++; return answer(new URL(request.url), request); } });
		servers.push(server);
		return server.port!;
	};
	const plain = (body: string, status = 200, headers: Record<string, string> = {}) => new Response(body, { status, headers: { "content-type": "text/plain", ...headers } });
	const to = (location: string, status = 302) => plain("", status, { location });
	let held = { arrived: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
	const other = serve("other", () => plain("other page"));
	const gateway = serve("gateway", () => plain("gateway secret"));
	const search = serve("search", (url) => url.pathname === "/redirect/search" ? to(`http://gw.fixture.test:${gateway}/api/health`)
		: Response.json({ results: [{ url: "https://docs.example/result", title: "Fixture result", content: "fixture snippet" }] }));
	const pages: Record<string, (url: URL, request: Request) => Response | Promise<Response>> = {
		"/page": (url) => plain(`docs page ${url.hostname}`),
		"/hop": () => to("/page"),
		"/no-location": () => plain("moved nowhere", 302),
		"/post-302": () => to("/echo"),
		"/post-303": () => to("/echo", 303),
		"/post-307": () => to("/echo", 307),
		"/echo": async (_url, request) => plain(`${request.method} [${await request.text()}]`, 200, { "x-fixture": "echo" }),
		"/located": () => plain("located body", 200, { location: `http://gw.fixture.test:${gateway}/api/health` }),
		"/shell": () => new Response('<html><body><div id="root"></div><script>start()</script></body></html>', { headers: { "content-type": "text/html" } }),
		"/status/204": () => new Response(null, { status: 204 }),
		"/status/205": () => new Response(null, { status: 205 }),
		"/status/304": () => new Response(null, { status: 304 }),
		"/to-gateway": () => to(`http://gw.fixture.test:${gateway}/api/health`),
		"/to-gateway-ip": () => to(`http://${LOOPBACK}:${gateway}/api/health`),
		"/to-other": () => to(`http://other.fixture.test:${other}/page`),
		"/big": () => plain("a".repeat(LIMIT + 1)),
		"/stream-big": () => new Response(new ReadableStream({ start(controller) {
			for (let part = 0; part < 6; part++) controller.enqueue(new Uint8Array(1024 * 1024).fill(97));
			controller.close();
		} }), { headers: { "content-type": "text/plain" } }),
		"/hold": () => {
			const { arrived, release } = held;
			return new Response(new ReadableStream({ async start(controller) {
				controller.enqueue(new TextEncoder().encode("first "));
				arrived.resolve();
				await release.promise;
				controller.enqueue(new TextEncoder().encode("rest"));
				controller.close();
			} }), { headers: { "content-type": "text/plain" } });
		},
	};
	const docs = serve("docs", (url, request) => pages[url.pathname]?.(url, request) ?? plain("not found", 404));
	const names = new Map<string, Answers>(["docs", "other", "gw", "search"].map((name) => [`${name}.fixture.test`, () => [{ address: LOOPBACK, family: 4 }]]));
	const network = f.agentNetwork;
	const original = { lookup: network.lookup, isProtectedAddress: network.isProtectedAddress };
	network.lookup = async (host) => {
		lookups.push(host);
		const answer = names.get(host);
		if (answer === undefined) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
		return answer();
	};
	network.isProtectedAddress = (address, port) => {
		ports.push(port);
		return address === LOOPBACK && [docs, other, search].includes(port) ? false : original.isProtectedAddress(address, port);
	};
	try {
		await run({
			tools, d, f, hits, lookups, ports, names, port: { docs, other, gateway, search }, docs: (path) => `http://docs.fixture.test:${docs}${path}`,
			hold() {
				held = { arrived: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
				return { arrived: held.arrived.promise, release: held.release.resolve };
			},
			read: async (ctx, url, signal) => partsOf(await (tools.webfetch.webfetch as Tool).execute("t08-call", { url, format: "text", timeout: 10 }, signal, undefined, ctx)),
		});
	} finally {
		network.lookup = original.lookup;
		network.isProtectedAddress = original.isProtectedAddress;
		held.release.resolve();
		for (const server of servers) server.stop(true);
	}
});
const fetchGrant = (...resources: string[]) => ({ toolName: "webfetch", resources });
/** Every origin of the fixture, named: a grant that names origins covers only those. */
const everyOrigin = (w: ToolWorld) => fetchGrant(...["docs", "swap", "mixed", "inside", "unknown"].map((name) => `origin:http://${name}.fixture.test:${w.port.docs}`),
	`origin:http://other.fixture.test:${w.port.other}`, `origin:http://gw.fixture.test:${w.port.gateway}`, "origin:http://docs.fixture.test", "origin:https://docs.fixture.test");
const PRIVATE: Answers = () => [{ address: dotted(192, 168, 1, 20), family: 4 }];

/** One MCP server with one resource; `reads` lists what was read from it. */
const mcpServer = (server: string, reads: string[]) => ({
	server, agentDir: process.env.SENPI_CODING_AGENT_DIR, resources: [{ uri: `${server}://r1`, name: `${server} r1` }], resourceTemplates: [],
	connection: { admitRequest: async () => {}, client: { readResource: async ({ uri }: { uri: string }) => { reads.push(uri); return { contents: [{ uri, text: `${server} body` }] }; } } },
});
const queryDocs = { toolName: "query", owner: "docs", operation: op("docs", "query"), resources: [] };

/** The real tools of a governed session. */
const TOOL_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "webfetch reads a granted page and its granted redirects, one lookup for each hop; a redirect status without a location is the answer",
		run: withTools(async (w) => {
			const ctx = governed(w.d, [everyOrigin(w)]);
			ok((await w.read(ctx, w.docs("/page"))).includes("docs page docs.fixture.test"));
			deepStrictEqual([w.lookups, w.hits.docs], [["docs.fixture.test"], 1]);
			ok((await w.read(ctx, w.docs("/hop"))).includes("docs page docs.fixture.test"));
			deepStrictEqual([w.lookups.length, w.hits.docs], [3, 3]);
			ok((await w.read(governed(w.d, [fetchGrant(`origin:http://docs.fixture.test:${w.port.docs}`)]), w.docs("/page"))).includes("docs page"));
			ok((await w.read(ctx, w.docs("/to-other"))).includes("other page"));
			const sent = w.hits.docs;
			ok((await w.read(ctx, w.docs("/no-location"))).includes("moved nowhere"));
			deepStrictEqual([w.hits.docs, w.hits.other, w.hits.gateway], [sent + 1, 1, 0]);
		}),
	},
	{
		name: "webfetch refuses a redirect to the gateway or outside the grant before any connection, checks a URL without a port on 80 or 443, and looks nothing up without a grant",
		run: withTools(async (w) => {
			const whole = governed(w.d, [everyOrigin(w)]);
			const scoped = governed(w.d, [fetchGrant(`origin:http://docs.fixture.test:${w.port.docs}`)]);
			await rejects(w.read(whole, w.docs("/to-gateway")), deniedWith("agent_network_protected_address"));
			await rejects(w.read(whole, w.docs("/to-gateway-ip")), deniedWith("agent_network_protected_target"));
			await rejects(w.read(scoped, w.docs("/to-other")), deniedWith("scope_not_granted"));
			await rejects(w.read(scoped, `http://other.fixture.test:${w.port.other}/page`), deniedWith("scope_not_granted"));
			const checked = w.ports.length;
			await rejects(w.read(whole, "http://docs.fixture.test/page"), deniedWith("agent_network_protected_address"));
			await rejects(w.read(whole, "https://docs.fixture.test/page"), deniedWith("agent_network_protected_address"));
			deepStrictEqual(w.ports.slice(checked), [80, 443]);
			const asked = w.lookups.length;
			for (const grants of [[{ toolName: "read" }], [{ toolName: "web_search", resources: [] }]]) await rejects(w.read(governed(w.d, grants), w.docs("/page")), deniedWith("no_grant"));
			deepStrictEqual([w.lookups.length, w.hits.docs, w.hits.other, w.hits.gateway], [asked, 3, 0, 0]);
		}),
	},
	{
		name: "a webfetch grant naming no site reads every public site and its redirects, never the gateway, a private answer or a credential page",
		run: withTools(async (w) => {
			const bare = governed(w.d, [fetchGrant()]);
			ok((await w.read(bare, w.docs("/page"))).includes("docs page"));
			ok((await w.read(bare, w.docs("/to-other"))).includes("other page"));
			w.names.set("inside.fixture.test", PRIVATE);
			await rejects(w.read(bare, w.docs("/to-gateway")), deniedWith("agent_network_protected_address"));
			await rejects(w.read(bare, w.docs("/to-gateway-ip")), deniedWith("agent_network_protected_target"));
			await rejects(w.read(bare, `http://gw.fixture.test:${w.port.gateway}/api/health`), deniedWith("agent_network_protected_address"));
			await rejects(w.read(bare, `http://${LOOPBACK}:${w.port.gateway}/api/health`), deniedWith("agent_network_protected_target"));
			await rejects(w.read(bare, `http://inside.fixture.test:${w.port.docs}/page`), deniedWith("agent_network_protected_address"));
			await rejects(w.read(bare, w.docs("/%6Cogin")), deniedWith("agent_network_protected_target"));
			deepStrictEqual([w.hits.docs, w.hits.other, w.hits.gateway], [4, 1, 0]);
		}),
	},
	{
		name: "webfetch connects only to the address checked for the hop: a private or mixed answer is refused, a later answer is never asked for, an unknown name fails",
		run: withTools(async (w) => {
			const ctx = governed(w.d, [everyOrigin(w)]);
			w.names.set("mixed.fixture.test", () => [{ address: LOOPBACK, family: 4 }, { address: dotted(10, 0, 0, 5), family: 4 }]);
			w.names.set("inside.fixture.test", PRIVATE);
			for (const name of ["mixed", "inside"]) await rejects(w.read(ctx, `http://${name}.fixture.test:${w.port.docs}/page`), deniedWith("agent_network_protected_address"));
			strictEqual(w.hits.docs, 0);
			let answers = 0;
			w.names.set("swap.fixture.test", () => [{ address: ++answers === 1 ? LOOPBACK : dotted(10, 9, 9, 9), family: 4 }]);
			ok((await w.read(ctx, `http://swap.fixture.test:${w.port.docs}/page`)).includes("docs page swap.fixture.test"));
			await rejects(w.read(ctx, `http://unknown.fixture.test:${w.port.docs}/page`), /ENOTFOUND/);
			deepStrictEqual([answers, w.hits.docs], [1, 1]);
		}),
	},
	{
		name: "webfetch never hands on a body whose grant was revoked, or whose call was aborted, while it arrived",
		run: withTools(async (w) => {
			const ctx = governed(w.d, [everyOrigin(w)]);
			const first = w.hold();
			const revoked = w.read(ctx, w.docs("/hold"));
			await first.arrived;
			w.d.registerExternalPermissionAuthority(ctx.sessionManager, w.d.createPolicyPermissionAuthority({ revision: ++policyRevision, missing: "deny", grants: [] }));
			first.release();
			await rejects(revoked, deniedWith("no_grant"));
			const second = w.hold();
			const control = new AbortController();
			const aborted = w.read(governed(w.d, [everyOrigin(w)]), w.docs("/hold"), control.signal);
			await second.arrived;
			control.abort();
			second.release();
			await rejects(aborted, /abort/i);
			strictEqual(w.hits.docs, 2);
		}),
	},
	{
		name: "webfetch refuses a declared and a streamed body over 5 MB on the governed path",
		run: withTools(async (w) => {
			const ctx = governed(w.d, [everyOrigin(w)]);
			for (const path of ["/big", "/stream-big"]) await rejects(w.read(ctx, w.docs(path)), /too large/i, path);
			strictEqual(w.hits.docs, 2);
		}),
	},
	{
		name: "webfetch refuses encoded, literal and local targets before any lookup, also when the grant names their origin",
		run: withTools(async (w) => {
			const gateway = w.port.gateway;
			const ctx = governed(w.d, [everyOrigin(w), fetchGrant(`origin:http://[::ffff:7f00:1]:${gateway}`, `origin:http://${LOOPBACK}:${gateway}`, `origin:http://app.localhost:${gateway}`)]);
			for (const url of [w.docs("/%6Cogin"), `http://[::ffff:7f00:1]:${gateway}/api/health`, `http://0x7f.1:${gateway}/`, `http://app.localhost:${gateway}/`])
				await rejects(w.read(ctx, url), deniedWith("agent_network_protected_target"), shown(url));
			await rejects(w.read(ctx, w.docs("/page").replace("http://", `http://${["user:pw", ""].join("@")}`)), deniedWith("agent_network_invalid_target"));
			deepStrictEqual([w.lookups, w.hits.docs, w.hits.gateway], [[], 0, 0]);
		}),
	},
	{
		name: "webfetch of a governed session never reads through a browser; any other session reads a listed host signed in and an app shell in an incognito window",
		run: withTools(async (w) => {
			const renders: string[] = [];
			const renderer = { name: "fixture browser", render: async (url: string, { mode }: { mode: string }) => {
				renders.push(mode);
				return { page: { url, html: "<html><body><p>rendered page with far more text than the empty shell had</p></body></html>", truncated: false }, browser: "fixture" };
			} };
			const create = w.tools.webfetch.createWebfetchTool as (options: object) => Tool;
			const read = async (hosts: readonly string[], ctx: ToolContext, url: string) =>
				(await create({ renderer, signedInSettings: () => ({ hosts }) }).execute("t08-browser", { url, format: "text", timeout: 10 }, undefined, undefined, ctx)).details;
			const own = await read(["docs.fixture.test"], governed(w.d, [fetchGrant()]), w.docs("/shell"));
			deepStrictEqual([renders, own.route, own.rendered, (own.signedInSkipped as Loose).reason, (own.renderSkipped as Loose).reason], [[], "http", false, "agent_network_fence", "agent_network_fence"]);
			deepStrictEqual([w.lookups, w.hits.docs], [["docs.fixture.test"], 1]);
			strictEqual((await read(["docs.fixture.test"], { sessionManager: {} }, w.docs("/shell"))).route, "signed-in-browser");
			strictEqual((await read([], { sessionManager: {} }, `http://${LOOPBACK}:${w.port.docs}/shell`)).rendered, true);
			deepStrictEqual([renders, w.lookups.length, w.hits.docs], [["signed-in", "incognito"], 1, 2]);
		}),
	},
	{
		name: "a provider send turns a POST's 302 into a GET, keeps a 307's body, passes bodiless statuses and a located 200 through, and is refused at a redirect to the gateway",
		run: withTools(async (w) => {
			const send = w.f.agentFetch(w.d.agentToolGuard(governed(w.d, [{ toolName: "web_search", resources: ["provider:engine/web_search"] }]), "web_search", "f1")!);
			const post = async (path: string) => (await send(w.docs(path), { method: "POST", body: "q=1", headers: { "content-type": "text/plain" } })).text();
			deepStrictEqual([await post("/post-303"), await post("/post-302"), await post("/post-307")], ["GET []", "GET []", "POST [q=1]"]);
			const echoed = await send(w.docs("/echo"));
			deepStrictEqual([echoed.status, echoed.headers.get("x-fixture"), echoed.url, await echoed.text()], [200, "echo", w.docs("/echo"), "GET []"]);
			for (const status of [204, 205, 304]) strictEqual((await send(w.docs(`/status/${status}`))).status, status);
			strictEqual(await (await send(w.docs("/located"))).text(), "located body");
			await rejects(send(w.docs("/to-gateway")), deniedWith("agent_network_protected_address"));
			strictEqual(w.hits.gateway, 0);
		}),
	},
	{
		name: "web_search of a governed session asks its provider through the fence, also when the grant names no provider; without a grant of it the provider is never asked",
		run: withTools(async (w) => {
			const create = w.tools.search.createWebSearchTool as (config: () => unknown) => Tool;
			const search = (baseUrl: string, ctx: ToolContext) => create(() => ({ ok: true, config: { providers: [{ provider: "searxng", baseUrl, maxResults: 5 }], strategy: "priority", fallback: false } }))
				.execute("s1", { query: "fixture docs" }, undefined, undefined, { ...ctx, isProjectTrusted: () => true });
			const provider = `http://search.fixture.test:${w.port.search}/`;
			for (const [index, resources] of [["provider:engine/web_search"], []].entries()) {
				const ctx = governed(w.d, [{ toolName: "web_search", resources }]);
				const found = partsOf(await search(provider, ctx));
				ok(found.includes("https://docs.example/result"), found);
				strictEqual(w.hits.search, index + 1);
			}
			await rejects(search(provider, governed(w.d, [{ toolName: "read" }])), deniedWith("no_grant"));
			await rejects(search(provider, governed(w.d, [{ toolName: "web_search", resources: ["provider:other/web_search"] }])), deniedWith("scope_not_granted"));
			strictEqual(w.hits.search, 2);
			const looked = w.lookups.length;
			ok(partsOf(await search(`http://${LOOPBACK}:${w.port.search}/`, { sessionManager: {} })).includes("https://docs.example/result"));
			deepStrictEqual([w.lookups.length - looked, w.hits.search], [0, 3]);
			// Last: the engine rests a provider for a minute after a failed search, in every session of the process.
			const refused = await search(`${provider}redirect`, governed(w.d, [{ toolName: "web_search", resources: [] }]));
			ok(JSON.stringify(refused.details).includes("agent_network_protected_address"), JSON.stringify(refused.details));
			deepStrictEqual([w.hits.search, w.hits.gateway], [4, 0]);
		}),
	},
	{
		name: "the MCP resource tools of a governed session list and read only the servers its grants reach; any other session keeps every server",
		run: withTools(async (w) => {
			const reads: string[] = [];
			const [list, read] = (w.tools.resources.createMcpResourceTools as (servers: () => unknown[]) => Tool[])(() => [mcpServer("docs", reads), mcpServer("private", reads)]) as [Tool, Tool];
			const listed = async (ctx: ToolContext, params: Json = {}) => partsOf(await list.execute("l1", params, undefined, undefined, ctx));
			const readOne = async (ctx: ToolContext, server: string) => partsOf(await read.execute("r1", { server, uri: `${server}://r1` }, undefined, undefined, ctx));
			const named = governed(w.d, [{ toolName: "mcp_list_resources", resources: ["mcp:docs"] }, { toolName: "mcp_read_resource", resources: ["mcp:docs"] }]);
			// Grants that name no server reach the servers whose MCP tools the agent holds.
			const derived = governed(w.d, [{ toolName: "mcp_list_resources", resources: [] }, { toolName: "mcp_read_resource", resources: [] }, queryDocs]);
			for (const ctx of [named, derived]) {
				const shownServers = await listed(ctx);
				ok(shownServers.includes("@mcp:docs/docs://r1") && !shownServers.includes("private"), shownServers);
				ok((await readOne(ctx, "docs")).includes("docs body"));
				await rejects(readOne(ctx, "private"), deniedWith("scope_not_granted"));
			}
			const one = await listed(named, { server: "docs" });
			ok(one.includes("@mcp:docs/docs://r1") && !one.includes("private"), one);
			await rejects(listed(named, { server: "private" }), deniedWith("scope_not_granted"));
			deepStrictEqual(reads, ["docs://r1", "docs://r1"]);
			ok((await listed({ sessionManager: {} })).includes("@mcp:private/private://r1"));
			ok((await readOne({ sessionManager: {} }, "private")).includes("private body"));
		}),
	},
	{
		name: "an @mcp: mention of a governed session is read only from a server its read grant reaches; a refused one stays as typed",
		run: withTools(async (w) => {
			const reads: string[] = [];
			const typed = "see @mcp:docs/docs://r1 and @mcp:private/private://r1";
			const expand = (ctx: ToolContext | undefined) => (w.tools.resources.expandMcpResourceMentions as (text: string, servers: () => unknown[], ctx: unknown) => Promise<{ text: string; changed: boolean }>)(
				typed, () => [mcpServer("docs", reads), mcpServer("private", reads)], ctx);
			for (const grants of [[{ toolName: "mcp_read_resource", resources: ["mcp:docs"] }], [{ toolName: "mcp_read_resource", resources: [] }, queryDocs]]) {
				const expanded = (await expand(governed(w.d, grants))).text;
				ok(expanded.includes("docs body") && expanded.includes("@mcp:private/private://r1") && !expanded.includes("private body"), expanded);
			}
			for (const grants of [[{ toolName: "read" }], [{ toolName: "mcp_read_resource", resources: [] }], [{ toolName: "mcp_list_resources", resources: ["mcp:docs"] }]]) {
				const { changed, text: kept } = await expand(governed(w.d, grants));
				deepStrictEqual([changed, kept], [false, typed]);
			}
			deepStrictEqual(reads, ["docs://r1", "docs://r1"]);
			for (const ctx of [{ sessionManager: {} }, undefined]) {
				const expanded = (await expand(ctx)).text;
				ok(expanded.includes("docs body") && expanded.includes("private body"), expanded);
			}
		}),
	},
];

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [...FENCE_GUARDS, ...LEDGER_GUARDS, ...TOOL_GUARDS];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an ungoverned webfetch keeps the engine's own path: loopback stays reachable and the fence's name service is never asked",
		async run(m) {
			const fetchUrl = m.fetcher.fetchUrl as Fetcher["fetchUrl"];
			const hits: string[] = [];
			const server = createServer((request, response) => {
				hits.push(request.url ?? "/");
				if (request.url === "/hop") response.writeHead(302, { location: "/page" }).end();
				else response.writeHead(200, { "content-type": "text/plain" }).end("plain body");
			});
			await new Promise<void>((resolve) => server.listen(0, LOOPBACK, resolve));
			try {
				const at = (path: string) => fetchUrl({ url: `http://${LOOPBACK}:${(server.address() as AddressInfo).port}${path}`, format: "text", timeoutSeconds: 10 });
				deepStrictEqual([text((await at("/page")).body), text((await at("/hop")).body), hits], ["plain body", "plain body", ["/page", "/hop", "/page"]]);
			} finally {
				await new Promise<void>((resolve) => server.close(() => resolve()));
			}
		},
	},
	{
		name: "a policy without resources still decides tool starts by tool name, owner and operation",
		run(m) {
			const create = m.dispatch.createPolicyPermissionAuthority as Dispatch["createPolicyPermissionAuthority"];
			const authority = create({ revision: 1, missing: "deny", grants: [{ toolName: "read" }, { toolName: "mcp_search", owner: "server-a", operation: "search" }] });
			deepStrictEqual(authority.checkStart(call("read")), { action: "allow" });
			deepStrictEqual(authority.checkStart(call("write")), { action: "deny", reason: "no_grant" });
			deepStrictEqual(authority.checkStart({ ...call("mcp_search"), path: "mcp", identity: { owner: "server-a", operation: "search" } }), { action: "allow" });
			deepStrictEqual(authority.checkStart({ ...call("mcp_search"), path: "mcp", identity: { owner: "server-b", operation: "search" } }), { action: "deny", reason: "no_grant" });
		},
	},
];

/** What each mutant runs: the guards that need no tool, which place no second checkout. */
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...FENCE_GUARDS, ...LEDGER_GUARDS, ...KEPT_GUARDS];

/** The text between `from` and the next `until` after it; a missing marker fails. */
function between(source: string, from: string, until: string): string {
	const at = source.indexOf(from);
	ok(at >= 0, `missing: ${from}`);
	const end = source.indexOf(until, at + from.length);
	ok(end >= 0, `missing after ${from}: ${until}`);
	return source.slice(at, end);
}
const before = (source: string, first: string, second: string) => {
	ok(source.includes(first), `missing: ${first}`);
	ok(source.includes(second), `missing: ${second}`);
	ok(source.indexOf(first) < source.indexOf(second), `${first} must come before ${second}`);
};

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	...TOOL_GUARDS,
	{
		name: "the patch changes the seven files of the old patch, the new template tool, the browser skip reason and the authority type",
		run({ targets }) {
			deepStrictEqual([...targets].sort(), [...TARGETS].sort());
		},
	},
	{
		name: "a governed webfetch never reads through a browser and fetches with its guard; others keep both browser routes",
		run({ read }) {
			const tool = read(WEBFETCH_TOOL);
			const execute = between(tool, "async execute(_toolCallId, params, signal, onUpdate, _ctx) {", "assertSourceRetrieved({");
			before(execute, 'const agent = agentToolGuard(_ctx, "webfetch", _toolCallId);', "if (isSignedInHost(params.url, settings.hosts)) {");
			ok(execute.includes("const browserOff = agent !== undefined ? AGENT_BROWSER_SKIP : isBrowserEnabled() ? undefined : BROWSER_DISABLED_SKIP;"));
			ok(execute.includes("if (browserOff === undefined) {\n\t\t\t\t\temitProgress({ phase: \"rendering\""));
			ok(execute.includes("...(agent === undefined ? {} : { agent }),"));
			ok(execute.includes("let outcome: RenderOutcome = { skipped: browserOff };\n\t\t\t\t\tif (browserOff === undefined) {"));
			strictEqual(execute.includes("isBrowserEnabled()) {"), false);
			ok(read(BROWSER_SKILL).includes('| "agent_network_fence";'));
		},
	},
	{
		name: "a governed web_search asks the authority first and last and sends every provider request through the fence",
		run({ read }) {
			const tool = read(SEARCH_TOOL);
			const execute = between(tool, "async execute(_toolCallId, params, signal, onUpdate, ctx: ExtensionContext) {", "renderCall:");
			before(execute, "if (agent !== undefined) agentRelease(agent);\n\t\t\tif (params.allowed_domains?.length", "const loaded = await getConfig(ctx);");
			ok(execute.includes("const details = agent === undefined ? await search() : await searchSend.run(agentFetch(agent), search);\n\t\t\tif (agent !== undefined) agentRelease(agent);\n\t\t\toptions.onSearchComplete?.(details);"));
			const search = between(read(SEARCH), "async function performProviderSearch(", "function ");
			ok(search.includes("const send: AgentSend = searchSend.getStore() ?? fetch;"));
			strictEqual(search.includes("await fetch("), false);
			strictEqual((search.match(/await send\(built\.url, requestInit\(built, abort\.signal\)\)/g) ?? []).length, 2);
		},
	},
	{
		name: "the MCP resource list, read, template list and mentions pass the session's context to the scoped server list",
		run({ read }) {
			const resources = read(RESOURCES);
			ok(resources.includes('const scoped = agentScopedServers(servers(), params.server, ctx, "mcp_list_resources", _id);'));
			ok(resources.includes('const entry = agentScopedServers(servers(), params.server, ctx, "mcp_read_resource", _id).find('));
			ok(resources.includes('const readable = () => agentScopedServers(servers(), undefined, ctx, "mcp_read_resource", "mcp-mention");'));
			ok(between(resources, "export async function expandMcpResourceMentions(", "const redacted").includes("const entry = readable().find("));
			ok(read(TEMPLATES).includes('const scoped = agentScopedServers(servers(), params.server, ctx, "mcp_list_resource_templates", _id);'));
			ok(read(MCP_INDEX).includes("expandMcpResourceMentions(event.text, () => service.getMcpResourceServers(pi), ctx);"));
			ok(read(TYPES).includes("checkResource?(call: ExternalToolStart, resource: string): ExternalResourceDecision;"));
		},
	},
];

const PATCH = patchFile("senpi", NAME);
// Each region is a run of added lines only, so every mutant still applies; the behavior guards run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function checkExternalToolResource(" },
	{ file: PATCH, anchor: "+\tif (!isRecord(session) || (!externalAuthorities.has(session) && !requiredAuthorities.has(session))) return undefined;", lines: 1 },
	{ file: PATCH, anchor: "+export function agentScopedServers<" },
	{ file: PATCH, anchor: "+function argsCovered(" },
	{ file: PATCH, anchor: "+function mcpOperation(" },
	{ file: PATCH, anchor: "+function isMcpGrant(" },
	{ file: PATCH, anchor: "+function mcpDispatch(" },
	{ file: PATCH, anchor: "+\t\treturn mcpDispatch(call) && grant.operation === call.identity?.operation && argsCovered(grant, call);", lines: 1 },
	{ file: PATCH, anchor: "+function grantedMcpServers(" },
	{ file: PATCH, anchor: "+function resourceDecision(" },
	{ file: PATCH, anchor: "+\t\t\tgrant.resources.every((entry) => typeof entry === \"string\" && entry.length > 0)));", lines: 1 },
	{ file: PATCH, anchor: "+export function agentTargetRefusal(" },
	{ file: PATCH, anchor: "+export function agentRelease(" },
	{ file: PATCH, anchor: "+async function checkAgentHop(" },
	{ file: PATCH, anchor: "+function ipv6Protected(" },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "allow-deny-swap", pattern: /"(?:allow|deny)"/g, replace: (match) => (match === '"allow"' ? '"deny"' : '"allow"') },
	{ name: "prefix-to-suffix", pattern: /\.startsWith\(/g, replace: () => ".endsWith(" },
	{ name: "some-to-every", pattern: /\.some\(/g, replace: () => ".every(" },
	{ name: "length-shift", pattern: /length !== 2/g, replace: () => "length !== 3" },
];
