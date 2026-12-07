import { deepStrictEqual, match, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Targets from "../../src/agent/aside-targets.ts";
import type * as Catalog from "../../src/agent/tool-catalog.ts";
import type * as Delivery from "../../src/agent/tool-delivery.ts";
import { isolationBaseRoot } from "../fixtures/contract-engine.ts";
import { removeOwnedTempAtExit } from "../fixtures/owned-temp.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { argsDigest } from "../fixtures/agent-tool-args.ts";

// Guards for plan agent-isolation-review-20261114 todo 8 (web and document MCP: the real send and every redirect stay inside the
// grant). The engine patch is the only enforcement of the network and MCP fences (the gateway keeps no copy, final F2-B1). Modules are
// parameters so the mutation run loads mutated copies of src/ (GUARDS: the gateway's own targets and the policy it pushes) or applies a
// mutated t08 patch to a fresh E2 clone (ENGINE_GUARDS). Every network call goes to a fixture server on 127.0.0.1; the engine's name service
// is the fixture map (agentNetwork.lookup), so no real DNS or internet is used, and a fixture port counts as public only when a
// guard says so (everything else on 127.0.0.1, the fixture "gateway" included, stays a protected loopback address).
export interface Modules {
	/** The gateway's own protected targets (zgw_aside, agent isolation todo 20): gateway origins, loopback on gateway ports, credential pages. */
	readonly targets: typeof Targets;
	readonly catalog: typeof Catalog;
	/** The policy the gateway pushes to the engine (enginePolicy): the product-built grant shapes. */
	readonly delivery: typeof Delivery;
	/** The candidate engine built from `root`'s patches (built once, on first use); ENGINE_GUARDS only. */
	engine(): Promise<Engine>;
	/** Removes the candidate engine clone, if one was built. */
	disposeEngine(): void;
}

type Json = Record<string, any>;
/** The real candidate-engine modules ENGINE_GUARDS drive. */
export interface Engine {
	readonly dispatch: Json;
	readonly fetcher: Json;
	readonly webfetch: Json;
	readonly search: Json;
	readonly searchTool: Json;
	readonly resources: Json;
}

const DIST = "node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin";
/**
 * Denied addresses and names are built at runtime from parts (as in test/contract/security-check.contract.test.ts), so no literal in
 * this file trips the repository's Git security check; each case still sends exactly the same string down the same path.
 */
const dotted = (...parts: readonly (string | number)[]) => parts.join(".");
/** An assertion label names a target in defanged form ("[.]", "[:]", "[@]"): a failure message is recorded in the mutation evidence,
 * which the same check scans. Only the label changes; the asserted value is the target itself. */
const shown = (value: string) => value.replace(/[.:@]/g, (char) => `[${char}]`);

export async function load(src: string, root: string): Promise<Modules> {
	let built: { readonly temp: string; readonly env: Record<string, string | undefined>; readonly engine: Promise<Engine> } | undefined;
	return {
		targets: await import(join(src, "agent/aside-targets.ts")),
		catalog: await import(join(src, "agent/tool-catalog.ts")),
		delivery: await import(join(src, "agent/tool-delivery.ts")),
		engine() {
			if (!built) {
				const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t08-engine-")));
				const env = Object.fromEntries(Object.keys(engineEnv(temp)).map((key) => [key, process.env[key]]));
				Object.assign(process.env, engineEnv(temp));
				built = { temp, env, engine: buildEngine(src, root, temp) };
			}
			return built.engine;
		},
		disposeEngine() {
			if (!built) return;
			for (const [key, value] of Object.entries(built.env)) {
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			}
			// The engine's modules stay loaded for the process and later files' imports may get them, so the clone outlives this file.
			removeOwnedTempAtExit(built.temp);
			built = undefined;
		},
	};
}

/**
 * The engine's state folder is a temp one (as in agent-isolation-t05.guards.ts): Bun's os.homedir ignores a HOME changed at run
 * time, so only the agent-dir variables keep logs and caches out of the real home, and SENPI_TEST_AGENT_DIR_GUARD makes the engine
 * refuse the real agent folder. OFFLINE keeps it off the network.
 */
function engineEnv(temp: string) {
	const agentDir = join(temp, "agent");
	return { SENPI_CODING_AGENT_DIR: agentDir, OMO_CODING_AGENT_DIR: agentDir, SENPI_OFFLINE: "1", OMO_OFFLINE: "1", SENPI_TEST_AGENT_DIR_GUARD: "1" };
}

/**
 * The E2 engine (the 5.1.79 revision-1 build, read only) cloned into `temp` with the candidate manifest's patches from `root` applied
 * by `src`'s applier. The baseline patched hashes and the candidate's original hashes are checked; the patched hashes are not, so a
 * mutated t08 patch is judged by behavior (the unit test checks the candidate's patched hashes through buildEngineClone).
 */
async function buildEngine(src: string, root: string, temp: string): Promise<Engine> {
	const { manifestOf, verifyHashes } = await import(join(src, "engine/install.ts")) as typeof import("../../src/engine/install.ts");
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts")) as typeof import("../../src/engine/apply-patch.ts");
	const source = isolationBaseRoot();
	// The gateway's manifest reader checks the manifest name and version: the baseline's upstream omo.
	const version = (JSON.parse(readFileSync(join(root, "test/fixtures/agent-isolation-baseline.manifest.json"), "utf8")) as { upstream: { omo: string } }).upstream.omo;
	const manifest = (name: string) => {
		const dir = join(temp, `manifest-${name}`);
		mkdirSync(dir);
		writeFileSync(join(dir, `omo-${version}-gateway-port.manifest.json`), readFileSync(join(root, `test/fixtures/agent-isolation-${name}.manifest.json`)));
		const read = manifestOf(version, dir);
		if (!read) throw new Error(`t08_manifest_empty:${name}`);
		return read;
	};
	const baseline = manifest("baseline"), candidate = manifest("candidate");
	verifyHashes(source, baseline, "patchedSha256");
	mkdirSync(engineEnv(temp).SENPI_CODING_AGENT_DIR);
	const engine = join(temp, "engine");
	const copy = Bun.spawnSync(["cp", "-cR", source, engine]);
	if (copy.exitCode !== 0) throw new Error(`t08_engine_clone_failed:${copy.stderr.toString()}`);
	verifyHashes(engine, candidate, "originalSha256");
	const base = join(engine, candidate.patchRoot);
	for (const patch of candidate.patches) {
		for (const [path, text] of applyPatch(readFileSync(join(root, "host/omo-check/patches", patch), "utf8"), (path) => readFileSync(join(base, path), "utf8"))) {
			writeFileSync(join(base, path), text);
		}
	}
	const at = (path: string) => import(join(engine, DIST, path));
	return {
		dispatch: await at("permission-system/dispatch.js"), fetcher: await at("webfetch/webfetch/fetcher.js"), webfetch: await at("webfetch/webfetch/tool.js"),
		search: await at("websearch/websearch/search.js"), searchTool: await at("websearch/websearch/tool.js"), resources: await at("mcp/resources.js"),
	};
}

/** Gateway regions killed by GUARDS: the credential page rule of the gateway's protected targets and the MCP grant shape the policy pushes. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	// Credential pages (decoded path): the shared rule of src/agent/aside-targets.ts that isProtectedUrl applies (agent isolation todo 20).
	{ file: "src/agent/aside-targets.ts", anchor: "export function credentialPath(" },
	{ file: "src/agent/tool-delivery.ts", anchor: "\t\tconst { sourceKind, ownerId, originalName } = grant.toolKey;", lines: 3 },
];

const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t08.patch";
/** Engine regions killed by ENGINE_GUARDS: the '+' lines of the t08 patch (authority resources, network fence, tool wiring). */
export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+function argsCovered(grant, call) {" },
	{ file: PATCH, anchor: "+function resourceDecision(grants, call, resource) {" },
	{ file: PATCH, anchor: "+export function checkExternalToolResource(session, call, resource) {" },
	{ file: PATCH, anchor: "+export function agentToolGuard(ctx, toolName, toolCallId) {" },
	{ file: PATCH, anchor: "+function ipv4Protected(address) {" },
	{ file: PATCH, anchor: "+function ipv6Protected(address) {" },
	{ file: PATCH, anchor: "+export function protectedAddress(address) {" },
	{ file: PATCH, anchor: "+export function localAddress(address, interfaces = networkInterfaces()) {" },
	{ file: PATCH, anchor: "+export function agentTargetRefusal(url) {" },
	{ file: PATCH, anchor: "+export function agentRelease(guard, url) {" },
	{ file: PATCH, anchor: "+async function checkAgentHop(guard, url) {" },
	{ file: PATCH, anchor: "+function pinnedRequest(hop, options) {" },
	{ file: PATCH, anchor: "+async function requestAgentUrl(options) {" },
	{ file: PATCH, anchor: "+export function agentFetch(guard) {" },
	{ file: PATCH, anchor: "+        const send = options.agent === undefined ? requestUrl : requestAgentUrl;", lines: 12 },
	{ file: PATCH, anchor: "+                    ...(agent === undefined ? {} : { agent }),", lines: 1 },
	// E2 (5.1.79): webfetch's browser routes (signed-in read, app-shell render) are off for a governed session.
	{ file: PATCH, anchor: "+            const browserOff = agent !== undefined ? AGENT_BROWSER_SKIP", lines: 1 },
	{ file: PATCH, anchor: "+                if (browserOff === undefined) {", lines: 1 },
	{ file: PATCH, anchor: "+                    if (browserOff === undefined) {", lines: 1 },
	{ file: PATCH, anchor: "+            const agent = agentToolGuard(ctx, \"web_search\", _toolCallId);", lines: 3 },
	{ file: PATCH, anchor: "+            const details = agent === undefined ? await search()", lines: 3 },
	{ file: PATCH, anchor: "+            const agent = agentToolGuard(ctx, \"mcp_list_resources\", _id);", lines: 5 },
	{ file: PATCH, anchor: "+            const agent = agentToolGuard(ctx, \"mcp_read_resource\", _id);", lines: 3 },
	{ file: PATCH, anchor: "+    const agent = agentToolGuard(ctx, \"mcp_read_resource\", \"mcp-mention\");", lines: 2 },
	{ file: PATCH, anchor: "+        const entry = readable().find(", lines: 1 },
	{ file: PATCH, anchor: "+const NETWORK_RESOURCES = {" },
	// Attempt 3: the MCP grant identity and what a grant naming no resource covers.
	{ file: PATCH, anchor: "+function mcpOperation(operation) {" },
	{ file: PATCH, anchor: "+function isMcpGrant(grant) {" },
	{ file: PATCH, anchor: "+function mcpDispatch(call) {" },
	{ file: PATCH, anchor: "+    if (isMcpGrant(grant))", lines: 2 },
	{ file: PATCH, anchor: "+const UNNAMED_COVERS = {" },
	{ file: PATCH, anchor: "+function grantedMcpServers(grants) {" },
	{ file: PATCH, anchor: "+function grantedMcpServer(resource, grants) {" },
];

/** The agent's ledger view and grants as AgentToolPermissionStore.policyGrants returns them (the input of the gateway's enginePolicy). */
const VIEW = { agentId: "ag-1", lifecycleEpoch: 3, accessState: "open", authorityEpoch: 7, policyRevision: 11 } as const;
let grantId = 0;
const ledgerGrant = (originalName: string, operations: readonly string[], resources: readonly string[] | null, sourceKind = "builtin", ownerId = "engine") => ({
	id: `g${++grantId}`, agentId: VIEW.agentId, incarnation: VIEW.lifecycleEpoch, authorityEpoch: VIEW.authorityEpoch,
	toolKey: { sourceKind, ownerId, originalName, registrationDigest: "d".repeat(64) }, operations, resources, state: "active", revision: 1 }) as never;

/** URLs with the verdict the engine fence (agentTargetRefusal) must give. */
const TARGETS: readonly (readonly [string, "allow" | "deny"])[] = [
	["https://docs.example/guide", "allow"],
	["https://docs.example/blog/logins-guide", "allow"],
	["http://8.8.8.8/", "allow"],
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
	["http://localhost./", "deny"],
	["https://docs.example/%6Cogin", "deny"],
	["https://docs.example/a/%2e%2e/login", "deny"],
	[`https://user:${["pw", "docs.example"].join("@")}/`, "deny"],
	[`https://${["user", "docs.example"].join("@")}/`, "deny"],
	["https://docs.example/%256Cogin", "deny"],
	["ftp://docs.example/", "deny"],
];

/** Addresses the engine fence (protectedAddress) must call protected, or public. */
const PROTECTED_ADDRESSES = ["127.0.0.1", "127.8.0.1", "10.0.0.1", dotted(172, 16, 5, 4), "172.31.255.255", dotted(192, 168, 0, 10), dotted(169, 254, 169, 254), "100.64.0.1",
	"100.127.255.254", "0.0.0.0", dotted(224, 0, 0, 1), "255.255.255.255", dotted(198, 18, 0, 1), "::", "::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1",
	"64:ff9b::a00:1", "2002:7f00:1::", ["fd12", ":1"].join(":"), "fc00::1", ["fe80", ":1%en0"].join(":"), "fec0::1", "ff02::1", "2001:db8::1", "2001:0:4136:e378::1"];
const PUBLIC_ADDRESSES = ["8.8.8.8", "1.1.1.1", "172.32.0.1", "100.128.0.1", dotted(93, 184, 216, 34), "2606:4700::1111", "2a00:1450:4001::200e", "::ffff:8.8.8.8",
	"2606:4700::ffff:7f00:1", "2606:ff9b::7f00:1", "2606:4700::7f00:1", "2001:4860:4860:0:0:0:0:8888", "2a00:0:1::1"];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "QA-T08-A gateway targets: credential pages, also encoded, and the gateway's own origins are protected; other pages of a public site are not", run: (m) => {
		const gateway = ["http://gw.example:8700"];
		for (const url of ["https://docs.example/%6Cogin", "https://docs.example/a/%2e%2e/login", "https://docs.example/%256Cogin", "https://docs.example/oauth/authorize",
			"https://docs.example/login.html", "https://docs.example/#/signin", "http://gw.example:8700/api/health", "https://gw.example:8700/", "http://127.0.0.1:8700/api/health"])
			strictEqual(m.targets.isProtectedUrl(url, gateway), true, shown(url));
		for (const url of ["https://docs.example/guide", "https://docs.example/blog/logins-guide", "https://docs.example/loginx", "http://127.0.0.1:3000/"])
			strictEqual(m.targets.isProtectedUrl(url, gateway), false, shown(url));
		for (const path of ["/login", "/LOGIN", "/sign-in/", "/password?x", "/a/mfa;s=1", "/credential", "/credentials"]) strictEqual(m.targets.credentialPath(path), true, path);
		for (const path of ["/", "/blog/logins-guide", "/signing", "/%zz", "/securityx"]) strictEqual(m.targets.credentialPath(path), false, path);
		// Decoded up to three times: a login path encoded three times is one; a fourth layer stays an encoded name the server never reads as login.
		deepStrictEqual([m.targets.credentialPath("/%25256Cogin"), m.targets.credentialPath("/%2525256Cogin")], [true, false]);
	} },
	{ name: "QA-T08-H policy push: an MCP grant reaches the engine once, as its server tool's dispatch identity; web grants keep their resources", run: (m) => {
		const docs = ledgerGrant("query-docs", ["query"], [], "mcp", "context7");
		const bare = ledgerGrant("webfetch", ["fetch"], []);
		const named = ledgerGrant("webfetch", ["fetch"], ["origin:https://docs.example"]);
		deepStrictEqual(m.delivery.enginePolicy(VIEW, [docs, bare, named]).grants, [
			{ toolName: "query-docs", owner: "context7", operation: JSON.stringify(["context7", "query-docs"]), resources: [] },
			{ toolName: "webfetch", resources: [] }, { toolName: "webfetch", resources: ["origin:https://docs.example"] }]);
	} },
];

// ---------------------------------------------------------------------------------------------------------------------------------
// Engine guards: real candidate-engine modules against fixture servers.

interface World {
	readonly e: Engine;
	readonly hits: Record<"docs" | "other" | "gateway" | "search", number>;
	readonly lookups: string[];
	/** The port of every address check the fence asked for. */
	readonly ports: number[];
	readonly docs: number;
	readonly other: number;
	readonly gateway: number;
	readonly search: number;
	/** Name service answers by host (the fixture DNS). A function per call lets a guard change the answer between lookups. */
	readonly names: Map<string, () => { address: string; family: number }[]>;
	/** `/hold` on docs: resolves when its first chunk went out; `release` lets the rest go. */
	hold(): { readonly arrived: Promise<void>; release(): void };
	/** A managed session whose external authority is a policy of `grants` (the real createPolicyPermissionAuthority). */
	govern(grants: readonly Json[]): Json;
	fetch(ctx: Json, url: string, signal?: AbortSignal): Promise<string>;
}

const LOOPBACK = "127.0.0.1";
type Resolvers = ReturnType<typeof Promise.withResolvers<void>>;
let policyRevision = 0;

async function world(m: Modules, run: (w: World) => Promise<void>): Promise<void> {
	const e = await m.engine();
	const network = e.fetcher.agentNetwork as { lookup: (host: string) => Promise<unknown>; isProtectedAddress: (address: string, port: number) => boolean };
	ok(network && typeof network.lookup === "function" && typeof network.isProtectedAddress === "function", "agentNetwork seam missing");
	const saved = { lookup: network.lookup, isProtectedAddress: network.isProtectedAddress };
	const hits = { docs: 0, other: 0, gateway: 0, search: 0 };
	const lookups: string[] = [];
	const ports: number[] = [];
	const names = new Map<string, () => { address: string; family: number }[]>();
	let holdState: { arrived: Resolvers; release: Resolvers } | undefined;
	const text = (body: string, status = 200, headers: Record<string, string> = {}) => new Response(body, { status, headers: { "content-type": "text/plain", ...headers } });
	const servers: ReturnType<typeof Bun.serve>[] = [];
	const serve = (name: keyof typeof hits, handle: (url: URL, request: Request) => Response | Promise<Response>) => {
		const server = Bun.serve({ hostname: LOOPBACK, port: 0, fetch(request) { hits[name]++; return handle(new URL(request.url), request); } });
		servers.push(server);
		return server.port!;
	};
	let gatewayPort = 0, otherPort = 0;
	const docsPort = serve("docs", async (url, request) => {
		switch (url.pathname) {
			case "/page": return text(`docs page ${url.hostname}`);
			case "/hop": return text("", 302, { location: "/page" });
			case "/no-location": return text("moved nowhere", 302);
			case "/post-302": return text("", 302, { location: "/echo" });
			case "/post-303": return text("", 303, { location: "/echo" });
			case "/post-307": return text("", 307, { location: "/echo" });
			case "/echo": return text(`${request.method} [${await request.text()}]`, 200, { "x-fixture": "echo" });
			case "/located": return text("located body", 200, { location: `http://gw.fixture.test:${gatewayPort}/api/health` });
			case "/shell": return new Response("<html><body><div id=\"root\"></div><script>start()</script></body></html>", { headers: { "content-type": "text/html" } });
			case "/status/204": return new Response(null, { status: 204 });
			case "/status/205": return new Response(null, { status: 205 });
			case "/status/304": return new Response(null, { status: 304 });
			case "/to-gateway": return text("", 302, { location: `http://gw.fixture.test:${gatewayPort}/api/health` });
			case "/to-gateway-ip": return text("", 302, { location: `http://${LOOPBACK}:${gatewayPort}/api/health` });
			case "/to-other": return text("", 302, { location: `http://other.fixture.test:${otherPort}/page` });
			case "/big": return text("a".repeat(5 * 1024 * 1024 + 1));
			case "/stream-big": return new Response(new ReadableStream({ start(controller) {
				const chunk = new Uint8Array(1024 * 1024).fill(97);
				for (let i = 0; i < 6; i++) controller.enqueue(chunk);
				controller.close();
			} }), { headers: { "content-type": "text/plain" } });
			case "/hold": {
				const state = holdState!;
				return new Response(new ReadableStream({ async start(controller) {
					controller.enqueue(new TextEncoder().encode("first "));
					state.arrived.resolve();
					await state.release.promise;
					controller.enqueue(new TextEncoder().encode("rest"));
					controller.close();
				} }), { headers: { "content-type": "text/plain" } });
			}
			default: return text("not found", 404);
		}
	});
	otherPort = serve("other", () => text("other page"));
	gatewayPort = serve("gateway", () => text("gateway secret"));
	const searchPort = serve("search", (url) => (url.pathname === "/redirect/search"
		? text("", 302, { location: `http://gw.fixture.test:${gatewayPort}/api/health` })
		: Response.json({ results: [{ url: "https://docs.example/result", title: "Fixture result", content: "fixture snippet" }] })));
	const publicPorts = new Set([docsPort, otherPort, searchPort]);
	for (const host of ["docs.fixture.test", "other.fixture.test", "gw.fixture.test", "search.fixture.test"]) names.set(host, () => [{ address: LOOPBACK, family: 4 }]);
	network.lookup = async (host: string) => {
		lookups.push(host);
		const answer = names.get(host);
		if (!answer) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
		return answer();
	};
	// Fixture ports the guard calls public are public; every other address keeps the engine's own classification.
	network.isProtectedAddress = (address: string, port: number) => {
		ports.push(port);
		return address === LOOPBACK && publicPorts.has(port) ? false : saved.isProtectedAddress(address, port);
	};
	const w: World = {
		e, hits, lookups, ports, names, docs: docsPort, other: otherPort, gateway: gatewayPort, search: searchPort,
		hold() {
			holdState = { arrived: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
			const state = holdState;
			return { arrived: state.arrived.promise, release: () => state.release.resolve() };
		},
		govern(grants) {
			const sessionManager = {};
			e.dispatch.registerExternalPermissionAuthority(sessionManager, e.dispatch.createPolicyPermissionAuthority({ revision: ++policyRevision, grants, missing: "deny" }));
			return { sessionManager };
		},
		async fetch(ctx, url, signal) {
			const result = await e.webfetch.webfetch.execute("t08-call", { url, format: "text", timeout: 10 }, signal, undefined, ctx);
			return (result.content as { text?: string }[]).map((part) => part.text ?? "").join("");
		},
	};
	try { await run(w); }
	finally {
		network.lookup = saved.lookup;
		network.isProtectedAddress = saved.isProtectedAddress;
		holdState?.release.resolve();
		for (const server of servers) server.stop(true);
	}
}

const denied = (pattern: RegExp) => (error: unknown) => pattern.test(error instanceof Error ? error.message : String(error));
const webfetchGrant = (resources: readonly string[]) => ({ toolName: "webfetch", resources });
/** The fixture origins an owner named for webfetch (a grant that names origins covers only those). */
const fixtureOrigins = (w: World) => [
	...["docs", "swap", "mixed", "inside", "unknown"].map((name) => `origin:http://${name}.fixture.test:${w.docs}`),
	`origin:http://other.fixture.test:${w.other}`, `origin:http://gw.fixture.test:${w.gateway}`,
	"origin:http://docs.fixture.test", "origin:https://docs.fixture.test",
];

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "QA-T08-H webfetch governed: an allowed public URL and an allowed same-origin redirect are fetched over the checked, pinned address", run: (m) => world(m, async (w) => {
		const ctx = w.govern([webfetchGrant(fixtureOrigins(w))]);
		match(await w.fetch(ctx, `http://docs.fixture.test:${w.docs}/page`), /docs page docs\.fixture\.test/);
		deepStrictEqual([w.lookups, w.hits.docs], [["docs.fixture.test"], 1]);
		match(await w.fetch(ctx, `http://docs.fixture.test:${w.docs}/hop`), /docs page docs\.fixture\.test/);
		// One lookup per hop, and the hop was re-checked: both requests reached the fixture over the address checked for them.
		deepStrictEqual([w.lookups.length, w.hits.docs, w.hits.gateway], [3, 3, 0]);
		// A grant naming one origin covers that origin; the grant above names the second origin too, so its redirect there is followed.
		const scoped = w.govern([webfetchGrant([`origin:http://docs.fixture.test:${w.docs}`])]);
		match(await w.fetch(scoped, `http://docs.fixture.test:${w.docs}/page`), /docs page/);
		match(await w.fetch(ctx, `http://docs.fixture.test:${w.docs}/to-other`), /other page/);
		strictEqual(w.hits.other, 1);
		// A redirect status without a location is the answer itself, sent once.
		const sent = w.hits.docs;
		match(await w.fetch(ctx, `http://docs.fixture.test:${w.docs}/no-location`), /moved nowhere/);
		strictEqual(w.hits.docs, sent + 1);
	}) },
	{ name: "QA-T08-H/F provider fetch: each hop is checked; 303 and a POST's 302 continue as GET, 307 keeps the POST; statuses and headers pass through", run: (m) => world(m, async (w) => {
		const ctx = w.govern([{ toolName: "web_search", resources: ["provider:engine/web_search"] }]);
		const send = w.e.fetcher.agentFetch({ session: ctx.sessionManager, toolName: "web_search", toolCallId: "f1" });
		const post = async (path: string) => (await send(`http://docs.fixture.test:${w.docs}${path}`, { method: "POST", body: "q=1", headers: { "content-type": "text/plain" } })).text();
		strictEqual(await post("/post-303"), "GET []");
		strictEqual(await post("/post-302"), "GET []");
		strictEqual(await post("/post-307"), "POST [q=1]");
		const echoed = await send(`http://docs.fixture.test:${w.docs}/echo`);
		deepStrictEqual([echoed.status, echoed.headers.get("x-fixture"), echoed.url, await echoed.text()], [200, "echo", `http://docs.fixture.test:${w.docs}/echo`, "GET []"]);
		for (const status of [204, 205, 304]) strictEqual((await send(`http://docs.fixture.test:${w.docs}/status/${status}`)).status, status);
		// A 200 that names a location is an answer, not a redirect: nothing follows it to the gateway.
		strictEqual(await (await send(`http://docs.fixture.test:${w.docs}/located`)).text(), "located body");
		await rejects(send(`http://docs.fixture.test:${w.docs}/to-gateway`), denied(/agent_network_protected_address/));
		strictEqual(w.hits.gateway, 0);
	}) },
	{ name: "QA-T08-F webfetch governed: a redirect to the gateway, to a loopback literal or outside the grant is refused before any connection", run: (m) => world(m, async (w) => {
		const whole = w.govern([webfetchGrant(fixtureOrigins(w))]);
		const scoped = w.govern([webfetchGrant([`origin:http://docs.fixture.test:${w.docs}`])]);
		await rejects(w.fetch(whole, `http://docs.fixture.test:${w.docs}/to-gateway`), denied(/agent_network_protected_address/));
		await rejects(w.fetch(whole, `http://docs.fixture.test:${w.docs}/to-gateway-ip`), denied(/agent_network_protected_target/));
		await rejects(w.fetch(scoped, `http://docs.fixture.test:${w.docs}/to-other`), denied(/scope_not_granted/));
		await rejects(w.fetch(scoped, `http://other.fixture.test:${w.other}/page`), denied(/scope_not_granted/));
		// A URL without a port is checked on its scheme's default port (80, 443), never as another port.
		const checked = w.ports.length;
		await rejects(w.fetch(whole, "http://docs.fixture.test/page"), denied(/agent_network_protected_address/));
		await rejects(w.fetch(whole, "https://docs.fixture.test/page"), denied(/agent_network_protected_address/));
		deepStrictEqual(w.ports.slice(checked), [80, 443]);
		// No grant for webfetch at all: nothing is resolved or sent.
		const none = w.govern([{ toolName: "read" }]);
		const before = w.lookups.length;
		await rejects(w.fetch(none, `http://docs.fixture.test:${w.docs}/page`), denied(/agent_tool_denied/));
		strictEqual(w.lookups.length, before);
		deepStrictEqual([w.hits.gateway, w.hits.other], [0, 0]);
		strictEqual(w.hits.docs, 3);
	}) },
	{ name: "QA-T08-H/F webfetch governed, a grant naming no origin: public origins and their redirects are fetched; the gateway, loopback, private answers and credential pages get zero requests", run: (m) => world(m, async (w) => {
		// Operator decision 2026-11-21: a webfetch grant that names no site covers every public origin and never a protected target.
		const bare = w.govern([webfetchGrant([])]);
		match(await w.fetch(bare, `http://docs.fixture.test:${w.docs}/page`), /docs page docs\.fixture\.test/);
		match(await w.fetch(bare, `http://docs.fixture.test:${w.docs}/to-other`), /other page/);
		deepStrictEqual([w.hits.docs, w.hits.other], [2, 1]);
		w.names.set("inside.fixture.test", () => [{ address: "192.168.1.20", family: 4 }]);
		await rejects(w.fetch(bare, `http://docs.fixture.test:${w.docs}/to-gateway`), denied(/agent_network_protected_address/));
		await rejects(w.fetch(bare, `http://docs.fixture.test:${w.docs}/to-gateway-ip`), denied(/agent_network_protected_target/));
		await rejects(w.fetch(bare, `http://gw.fixture.test:${w.gateway}/api/health`), denied(/agent_network_protected_address/));
		await rejects(w.fetch(bare, `http://${LOOPBACK}:${w.gateway}/api/health`), denied(/agent_network_protected_target/));
		await rejects(w.fetch(bare, `http://inside.fixture.test:${w.docs}/page`), denied(/agent_network_protected_address/));
		await rejects(w.fetch(bare, `http://docs.fixture.test:${w.docs}/%6Cogin`), denied(/agent_network_protected_target/));
		// Only the two redirecting pages were asked; the gateway and the private answer never were.
		deepStrictEqual([w.hits.docs, w.hits.other, w.hits.gateway], [4, 1, 0]);
		// A grant that names an origin still restricts to it, at every hop.
		const named = w.govern([webfetchGrant([`origin:http://docs.fixture.test:${w.docs}`])]);
		await rejects(w.fetch(named, `http://docs.fixture.test:${w.docs}/to-other`), denied(/agent_tool_denied: scope_not_granted/));
		deepStrictEqual([w.hits.docs, w.hits.other], [5, 1]);
		// A grant of another tool, or a web_search grant, never covers webfetch.
		for (const grants of [[{ toolName: "read", resources: [] }], [{ toolName: "web_search", resources: [] }]]) {
			await rejects(w.fetch(w.govern(grants), `http://docs.fixture.test:${w.docs}/page`), denied(/agent_tool_denied/));
		}
		strictEqual(w.hits.docs, 5);
	}) },
	{ name: "QA-T08-F DNS: a protected or mixed answer is refused; the connection uses only the address checked for that hop", run: (m) => world(m, async (w) => {
		const ctx = w.govern([webfetchGrant(fixtureOrigins(w))]);
		w.names.set("mixed.fixture.test", () => [{ address: LOOPBACK, family: 4 }, { address: dotted(10, 0, 0, 5), family: 4 }]);
		w.names.set("inside.fixture.test", () => [{ address: "192.168.1.20", family: 4 }]);
		await rejects(w.fetch(ctx, `http://mixed.fixture.test:${w.docs}/page`), denied(/agent_network_protected_address/));
		await rejects(w.fetch(ctx, `http://inside.fixture.test:${w.docs}/page`), denied(/agent_network_protected_address/));
		strictEqual(w.hits.docs, 0);
		// The first answer is checked and used; a later answer (a rebinding) is never asked for by the connection.
		let answers = 0;
		w.names.set("swap.fixture.test", () => (++answers === 1 ? [{ address: LOOPBACK, family: 4 }] : [{ address: "10.9.9.9", family: 4 }]));
		match(await w.fetch(ctx, `http://swap.fixture.test:${w.docs}/page`), /docs page swap\.fixture\.test/);
		deepStrictEqual([answers, w.hits.docs], [1, 1]);
		// A name the fixture DNS does not know fails closed.
		await rejects(w.fetch(ctx, `http://unknown.fixture.test:${w.docs}/page`), denied(/ENOTFOUND|agent_network/));
		strictEqual(w.hits.docs, 1);
	}) },
	{ name: "QA-T08-F revoke during the response and abort: the received body is never released", run: (m) => world(m, async (w) => {
		const ctx = w.govern([webfetchGrant(fixtureOrigins(w))]);
		const held = w.hold();
		const pending = w.fetch(ctx, `http://docs.fixture.test:${w.docs}/hold`);
		await held.arrived;
		// The owner's revoke lands while the body is still coming: a new policy without webfetch replaces the session's authority.
		w.e.dispatch.registerExternalPermissionAuthority(ctx.sessionManager, w.e.dispatch.createPolicyPermissionAuthority({ revision: ++policyRevision, grants: [], missing: "deny" }));
		held.release();
		await rejects(pending, denied(/agent_tool_denied/));
		const again = w.govern([webfetchGrant(fixtureOrigins(w))]);
		const second = w.hold();
		const abort = new AbortController();
		const aborted = w.fetch(again, `http://docs.fixture.test:${w.docs}/hold`, abort.signal);
		await second.arrived;
		abort.abort();
		second.release();
		await rejects(aborted, denied(/abort/i));
		strictEqual(w.hits.docs, 2);
	}) },
	{ name: "QA-T08-F size cap: a declared and a streamed body over 5 MB are refused on the governed path", run: (m) => world(m, async (w) => {
		const ctx = w.govern([webfetchGrant(fixtureOrigins(w))]);
		await rejects(w.fetch(ctx, `http://docs.fixture.test:${w.docs}/big`), denied(/too large/i));
		await rejects(w.fetch(ctx, `http://docs.fixture.test:${w.docs}/stream-big`), denied(/too large/i));
		strictEqual(w.hits.docs, 2);
	}) },
	{ name: "QA-T08-A encoded and literal targets are refused before any lookup", run: (m) => world(m, async (w) => {
		const ctx = w.govern([webfetchGrant([...fixtureOrigins(w), `origin:http://[::ffff:7f00:1]:${w.gateway}`, `origin:http://127.0.0.1:${w.gateway}`,
			`origin:http://app.localhost:${w.gateway}`])]);
		for (const [url, verdict] of TARGETS) {
			const refusal = w.e.fetcher.agentTargetRefusal(url);
			strictEqual(refusal === undefined ? "allow" : "deny", verdict, `engine ${shown(url)}`);
		}
		for (const url of [`http://docs.fixture.test:${w.docs}/%6Cogin`, `http://[::ffff:7f00:1]:${w.gateway}/api/health`, `http://0x7f.1:${w.gateway}/`,
			`http://user:pw@docs.fixture.test:${w.docs}/page`, `http://app.localhost:${w.gateway}/`]) {
			await rejects(w.fetch(ctx, url), denied(/agent_network_protected_target|agent_network_invalid_target/), url);
		}
		deepStrictEqual([w.lookups.length, w.hits.docs, w.hits.gateway], [0, 0, 0]);
	}) },
	{ name: "QA-T08-F webfetch governed on E2: a signed-in host and an app shell are never read through a browser, only over the fenced fetch; ungoverned reads keep both browser routes", run: (m) => world(m, async (w) => {
		// 5.1.79 webfetch can read a page in the user's browser (a listed signed-in host, or an app shell rendered incognito). A browser
		// follows redirects and loads subresources no hop check sees, so a governed session never takes either route.
		const renders: string[] = [];
		const renderer = { name: "fixture browser", render: async (url: string, options: { mode: string }) => {
			renders.push(options.mode);
			return { page: { url, html: "<html><body><p>rendered page with far more text than the empty shell had</p></body></html>", truncated: false }, browser: "fixture" };
		} };
		const read = (hosts: readonly string[], ctx: Json, url: string) => w.e.webfetch.createWebfetchTool({ renderer, signedInSettings: () => ({ hosts }) })
			.execute("t08-browser", { url, format: "text", timeout: 10 }, undefined, undefined, ctx) as Promise<{ details: Json }>;
		const governed = await read(["docs.fixture.test"], w.govern([webfetchGrant([])]), `http://docs.fixture.test:${w.docs}/shell`);
		deepStrictEqual([renders, governed.details.route, governed.details.rendered, governed.details.signedInSkipped?.reason, governed.details.renderSkipped?.reason],
			[[], "http", false, "agent_network_fence", "agent_network_fence"]);
		deepStrictEqual([w.lookups, w.hits.docs], [["docs.fixture.test"], 1]);
		// Ungoverned (CLI, main, work): the listed host is read signed-in, an unlisted app shell is rendered incognito.
		strictEqual((await read(["docs.fixture.test"], { sessionManager: {} }, `http://docs.fixture.test:${w.docs}/shell`)).details.route, "signed-in-browser");
		strictEqual((await read([], { sessionManager: {} }, `http://${LOOPBACK}:${w.docs}/shell`)).details.rendered, true);
		deepStrictEqual([renders, w.lookups.length, w.hits.docs], [["signed-in", "incognito"], 1, 2]);
	}) },
	{ name: "QA-T08-H ungoverned (CLI, main, work) webfetch keeps the engine's own path: no fence lookup, loopback still reachable", run: (m) => world(m, async (w) => {
		match(await w.fetch({ sessionManager: {} }, `http://${LOOPBACK}:${w.docs}/page`), /docs page 127\.0\.0\.1/);
		match(await w.fetch({}, `http://${LOOPBACK}:${w.docs}/hop`), /docs page/);
		deepStrictEqual([w.lookups.length, w.hits.docs], [0, 3]);
	}) },
	{ name: "QA-T08 address classifier: loopback, private, link-local, shared, mapped and reserved addresses are protected; public ones are not", run: async (m) => {
		const e = await m.engine();
		for (const address of PROTECTED_ADDRESSES) strictEqual(e.fetcher.protectedAddress(address), true, shown(address));
		for (const address of PUBLIC_ADDRESSES) strictEqual(e.fetcher.protectedAddress(address), false, shown(address));
		strictEqual(e.fetcher.protectedAddress("not-an-address"), true);
		// This machine's own addresses are protected even when they are public (the gateway listens on them).
		const interfaces = { en0: [{ address: "2a00:1450:4001::200e" }, { address: dotted(93, 184, 216, 34) }], lo0: [{ address: ["fe80", ":1%lo0"].join(":") }] };
		for (const address of ["2a00:1450:4001:0:0:0:0:200e", dotted(93, 184, 216, 34), "fe80::1"]) strictEqual(e.fetcher.localAddress(address, interfaces), true, shown(address));
		for (const address of ["2a00:1450:4001::200f", "8.8.8.8"]) strictEqual(e.fetcher.localAddress(address, interfaces), false, shown(address));
	} },
	{ name: "QA-T08 policy resources: a webfetch/web_search grant naming nothing covers its public targets, a named grant only what it names, an MCP resource grant naming nothing only the granted MCP tools' servers, an opaque tool only its exact arguments", run: async (m) => {
		const e = await m.engine();
		const { dispatch } = e;
		const digest = (args: unknown) => argsDigest(args);
		const call = (toolName: string, input: unknown = {}) => ({ path: "resource", toolName, toolCallId: "c1", input });
		const governed = (grants: readonly Json[]) => {
			const one = {};
			dispatch.registerExternalPermissionAuthority(one, dispatch.createPolicyPermissionAuthority({ revision: ++policyRevision, missing: "deny", grants }));
			return one;
		};
		const resource = (grants: readonly Json[], toolName: string, value: string) => dispatch.checkExternalToolResource(governed(grants), call(toolName), value).action;
		const docsTool = { toolName: "query-docs", owner: "context7", operation: JSON.stringify(["context7", "query-docs"]), resources: [] };
		strictEqual(resource([{ toolName: "webfetch", resources: [] }], "webfetch", "origin:https://any.example"), "allow");
		strictEqual(resource([{ toolName: "webfetch" }], "webfetch", "origin:https://any.example"), "allow");
		strictEqual(resource([{ toolName: "webfetch", resources: [] }], "webfetch", "provider:engine/web_search"), "deny");
		strictEqual(resource([{ toolName: "webfetch", resources: ["origin:https://docs.example"] }], "webfetch", "origin:https://any.example"), "deny");
		strictEqual(resource([{ toolName: "webfetch", resources: ["origin:https://docs.example"] }], "webfetch", "origin:https://docs.example"), "allow");
		strictEqual(resource([{ toolName: "web_search", resources: [] }], "web_search", "provider:engine/web_search"), "allow");
		strictEqual(resource([{ toolName: "web_search", resources: [] }], "web_search", "origin:https://any.example"), "deny");
		strictEqual(resource([{ toolName: "web_search", resources: ["origin:https://search.example"] }], "web_search", "provider:engine/web_search"), "deny");
		strictEqual(resource([{ toolName: "web_search", resources: ["provider:engine/web_search"] }], "web_search", "provider:engine/web_search"), "allow");
		strictEqual(resource([{ toolName: "$web_search", resources: [] }], "$web_search", "provider:engine/$web_search"), "deny");
		strictEqual(resource([{ toolName: "read", resources: [] }], "read", "origin:https://any.example"), "deny");
		strictEqual(resource([{ toolName: "mcp_list_resources", resources: ["mcp:docs"] }], "mcp_list_resources", "mcp:docs"), "allow");
		strictEqual(resource([{ toolName: "mcp_list_resources", resources: ["mcp:docs"] }, docsTool], "mcp_list_resources", "mcp:context7"), "deny");
		strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }], "mcp_read_resource", "mcp:docs"), "deny");
		strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, docsTool], "mcp_read_resource", "mcp:context7"), "allow");
		strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, docsTool], "mcp_read_resource", "mcp:private"), "deny");
		strictEqual(resource([{ toolName: "mcp_list_resources", resources: [] }, docsTool], "mcp_list_resources", "mcp:context7"), "allow");
		// An exact dispatch grant of a server tool names its server too; a grant whose owner contradicts its operation names none.
		const exact = { toolName: "mcp_private_secret", operation: JSON.stringify(["private", "secret"]) };
		strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, exact], "mcp_read_resource", "mcp:private"), "allow");
		strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, { ...exact, owner: "evil" }], "mcp_read_resource", "mcp:private"), "deny");
		// Only a [server, tool] pair of two non-empty names is a server tool's identity: an empty server or a third part names no server.
		strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, { toolName: "q", operation: JSON.stringify(["", "q"]) }], "mcp_read_resource", "mcp:"), "deny");
		strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, { toolName: "q", operation: JSON.stringify(["docs", "q", "extra"]) }], "mcp_read_resource", "mcp:docs"), "deny");
		strictEqual(resource([{ toolName: "mcp_read_resource", resources: [] }, { toolName: "q", operation: JSON.stringify(["docs"]) }], "mcp_read_resource", "mcp:docs"), "deny");
		// No grant of the resource tool itself: the MCP tool grant alone reads nothing.
		strictEqual(resource([docsTool], "mcp_read_resource", "mcp:context7"), "deny");
		strictEqual(dispatch.checkExternalToolResource({}, call("webfetch"), "origin:https://any.example"), undefined);
		const session = governed([{ toolName: "fixture_http", resources: [`args:${digest({ url: "https://docs.example/a" })}`] }]);
		const start = (input: unknown) => dispatch.checkExternalToolStart(session, call("fixture_http", input)).action;
		strictEqual(start({ url: "https://docs.example/a" }), "allow");
		strictEqual(start({ url: "http://127.0.0.1:8700/api/health" }), "deny");
		// A malformed resource list is refused when the policy is applied, not silently read as "whole tool".
		let thrown = "";
		try { dispatch.createPolicyPermissionAuthority({ revision: 1, grants: [{ toolName: "webfetch", resources: "origin:x" }] }); }
		catch (error) { thrown = String(error); }
		match(thrown, /agent_policy_grants_invalid/);
		// An authority without resource support fails closed for a governed session.
		const bare = {};
		dispatch.registerExternalPermissionAuthority(bare, { describe: () => ({}), request: () => ({ requestId: "r" }), checkStart: () => ({ action: "allow" }), settle: () => undefined });
		strictEqual(dispatch.checkExternalToolResource(bare, call("webfetch"), "origin:https://any.example").action, "deny");
	} },
	{ name: "QA-T08-H/F MCP resources: a governed list without a server shows only the allowed servers; another server's read is refused with no read", run: async (m) => {
		const e = await m.engine();
		const reads: string[] = [];
		const server = (name: string) => ({ server: name, resources: [{ uri: `${name}://r1`, name: `${name} r1` }], agentDir: tmpdir(),
			connection: { client: { readResource: async ({ uri }: { uri: string }) => { reads.push(uri); return { contents: [{ uri, text: `${name} body` }] }; } } } });
		const [list, read] = e.resources.createMcpResourceTools(() => [server("docs"), server("private")]);
		const session = {};
		e.dispatch.registerExternalPermissionAuthority(session, e.dispatch.createPolicyPermissionAuthority({ revision: ++policyRevision, missing: "deny", grants: [
			{ toolName: "mcp_list_resources", resources: ["mcp:docs"] }, { toolName: "mcp_read_resource", resources: ["mcp:docs"] }] }));
		const ctx = { sessionManager: session };
		const listed = (await list.execute("l1", {}, undefined, undefined, ctx)).content[0].text as string;
		ok(listed.includes("@mcp:docs/docs://r1"), listed);
		ok(!listed.includes("private"), listed);
		await rejects(list.execute("l2", { server: "private" }, undefined, undefined, ctx), denied(/agent_tool_denied: scope_not_granted/));
		match((await read.execute("r1", { server: "docs", uri: "docs://r1" }, undefined, undefined, ctx)).content[0].text, /docs body/);
		await rejects(read.execute("r2", { server: "private", uri: "private://r1" }, undefined, undefined, ctx), denied(/agent_tool_denied: scope_not_granted/));
		deepStrictEqual(reads, ["docs://r1"]);
		const one = (await list.execute("l4", { server: "docs" }, undefined, undefined, ctx)).content[0].text as string;
		ok(one.includes("@mcp:docs/docs://r1") && !one.includes("private"), one);
		// An ungoverned session (CLI, main, work) keeps every server, as before.
		const all = (await list.execute("l3", {}, undefined, undefined, { sessionManager: {} })).content[0].text as string;
		ok(all.includes("@mcp:private/private://r1"), all);
		match((await read.execute("r3", { server: "private", uri: "private://r1" }, undefined, undefined, { sessionManager: {} })).content[0].text, /private body/);
		deepStrictEqual(reads, ["docs://r1", "private://r1"]);
		// Grants that name no server: the list and the read reach only the servers whose MCP tools the agent holds (docs here).
		const derived = {};
		e.dispatch.registerExternalPermissionAuthority(derived, e.dispatch.createPolicyPermissionAuthority({ revision: ++policyRevision, missing: "deny", grants: [
			{ toolName: "mcp_list_resources", resources: [] }, { toolName: "mcp_read_resource", resources: [] },
			{ toolName: "query", owner: "docs", operation: JSON.stringify(["docs", "query"]), resources: [] }] }));
		const held = { sessionManager: derived };
		const derivedList = (await list.execute("l5", {}, undefined, undefined, held)).content[0].text as string;
		ok(derivedList.includes("@mcp:docs/docs://r1") && !derivedList.includes("private"), derivedList);
		await rejects(read.execute("r4", { server: "private", uri: "private://r1" }, undefined, undefined, held), denied(/agent_tool_denied: scope_not_granted/));
		match((await read.execute("r5", { server: "docs", uri: "docs://r1" }, undefined, undefined, held)).content[0].text, /docs body/);
		deepStrictEqual(reads, ["docs://r1", "private://r1", "docs://r1"]);
	} },
	{ name: "QA-T08-F MCP mentions: a governed input expands only servers its mcp_read_resource grant names; a refused mention stays as typed and is never read", run: async (m) => {
		const e = await m.engine();
		const reads: string[] = [];
		const server = (name: string) => ({ server: name, resources: [{ uri: `${name}://r1`, name: `${name} r1` }], agentDir: tmpdir(),
			connection: { client: { readResource: async ({ uri }: { uri: string }) => { reads.push(uri); return { contents: [{ uri, text: `${name} body` }] }; } } } });
		const servers = () => [server("docs"), server("private")];
		const govern = (grants: readonly Json[]) => {
			const sessionManager = {};
			e.dispatch.registerExternalPermissionAuthority(sessionManager, e.dispatch.createPolicyPermissionAuthority({ revision: ++policyRevision, missing: "deny", grants }));
			return { sessionManager };
		};
		const text = "see @mcp:docs/docs://r1 and @mcp:private/private://r1";
		const scoped = await e.resources.expandMcpResourceMentions(text, servers, govern([{ toolName: "mcp_read_resource", resources: ["mcp:docs"] }]));
		ok(scoped.text.includes("docs body") && scoped.text.includes("@mcp:private/private://r1") && !scoped.text.includes("private body"), scoped.text);
		deepStrictEqual(reads, ["docs://r1"]);
		// A read grant naming no server reaches the servers of the agent's MCP tool grants: docs here, never private.
		const derived = await e.resources.expandMcpResourceMentions(text, servers, govern([{ toolName: "mcp_read_resource", resources: [] },
			{ toolName: "query", owner: "docs", operation: JSON.stringify(["docs", "query"]), resources: [] }]));
		ok(derived.text.includes("docs body") && derived.text.includes("@mcp:private/private://r1") && !derived.text.includes("private body"), derived.text);
		deepStrictEqual(reads, ["docs://r1", "docs://r1"]);
		reads.length = 1;
		// No read grant, a read grant naming no server while the agent holds no MCP tool, or only a list grant: nothing is expanded or read.
		for (const grants of [[{ toolName: "read" }], [{ toolName: "mcp_read_resource", resources: [] }], [{ toolName: "mcp_list_resources", resources: ["mcp:docs"] }]]) {
			const blocked = await e.resources.expandMcpResourceMentions(text, servers, govern(grants));
			deepStrictEqual([blocked.changed, blocked.text], [false, text]);
		}
		deepStrictEqual(reads, ["docs://r1"]);
		// An ungoverned session (CLI, main, work) and a caller without a context expand every server, as before.
		for (const ctx of [{ sessionManager: {} }, undefined]) {
			const plain = await e.resources.expandMcpResourceMentions(text, servers, ctx);
			ok(plain.text.includes("docs body") && plain.text.includes("private body"), plain.text);
		}
		deepStrictEqual(reads, ["docs://r1", "docs://r1", "private://r1", "docs://r1", "private://r1"]);
	} },
	{ name: "QA-T08-H/F web_search governed: provider sends go through the fence; a provider redirect to the gateway is refused; ungoverned search is unchanged", run: (m) => world(m, async (w) => {
		const tool = (baseUrl: string) => w.e.searchTool.createWebSearchTool(() => ({ ok: true,
			config: { providers: [{ provider: "searxng", baseUrl, maxResults: 5 }], strategy: "priority", fallback: false } }));
		const ctx = w.govern([{ toolName: "web_search", resources: ["provider:engine/web_search"] }]);
		const found = await tool(`http://search.fixture.test:${w.search}/`).execute("s1", { query: "fixture docs" }, undefined, undefined, ctx);
		match(found.content[0].text, /https:\/\/docs\.example\/result/);
		deepStrictEqual([w.lookups, w.hits.search], [["search.fixture.test"], 1]);
		const redirected = await tool(`http://search.fixture.test:${w.search}/redirect`).execute("s2", { query: "fixture docs" }, undefined, undefined, ctx);
		match(JSON.stringify(redirected.details), /agent_network_protected_address/);
		deepStrictEqual([w.hits.search, w.hits.gateway], [2, 0]);
		// No web_search grant: the provider is never asked.
		const none = w.govern([{ toolName: "read" }]);
		await rejects(tool(`http://search.fixture.test:${w.search}/`).execute("s3", { query: "fixture docs" }, undefined, undefined, none), denied(/agent_tool_denied/));
		strictEqual(w.hits.search, 2);
		// Operator decision 2026-11-21: a web_search grant that names no provider searches; its provider sends still meet the fence.
		const bare = w.govern([{ toolName: "web_search", resources: [] }]);
		match((await tool(`http://search.fixture.test:${w.search}/`).execute("s5", { query: "fixture docs" }, undefined, undefined, bare)).content[0].text, /https:\/\/docs\.example\/result/);
		const bareRedirect = await tool(`http://search.fixture.test:${w.search}/redirect`).execute("s6", { query: "fixture docs" }, undefined, undefined, bare);
		match(JSON.stringify(bareRedirect.details), /agent_network_protected_address/);
		deepStrictEqual([w.hits.search, w.hits.gateway], [4, 0]);
		// A web_search grant that names another provider covers no search: the provider is never asked.
		const other = w.govern([{ toolName: "web_search", resources: ["provider:other/web_search"] }]);
		await rejects(tool(`http://search.fixture.test:${w.search}/`).execute("s7", { query: "fixture docs" }, undefined, undefined, other), denied(/agent_tool_denied: scope_not_granted/));
		strictEqual(w.hits.search, 4);
		// Ungoverned: the engine's own fetch, no fence lookup.
		const looked = w.lookups.length;
		const plain = await tool(`http://${LOOPBACK}:${w.search}/`).execute("s4", { query: "fixture docs" }, undefined, undefined, { sessionManager: {} });
		match(plain.content[0].text, /https:\/\/docs\.example\/result/);
		deepStrictEqual([w.lookups.length - looked, w.hits.search], [0, 5]);
	}) },
	{ name: "QA-T08-H/A MCP grant identity: the gateway's MCP grant runs exactly that server tool from the MCP extension; another tool, an extension spelling the same identity and a non-MCP path never match", run: async (m) => {
		const e = await m.engine();
		// The product-built grant: the ledger grant of context7/query-docs through the gateway's own enginePolicy.
		const docs = ledgerGrant("query-docs", ["query"], [], "mcp", "context7");
		const session = {};
		e.dispatch.registerExternalPermissionAuthority(session, e.dispatch.createPolicyPermissionAuthority({ ...m.delivery.enginePolicy(VIEW, [docs]), revision: ++policyRevision, missing: "deny" }));
		// The MCP service entry: the object owner mcp/invocation.js passes as the dispatch identity's owner.
		const entry = { name: "context7" };
		const op = (server: string, tool: string) => JSON.stringify([server, tool]);
		const start = (call: Json) => e.dispatch.checkExternalToolStart(session, { toolCallId: "c1", input: { q: "x" }, ...call }).action;
		// The session preflight (agent-session.js _agentToolSource: the MCP extension's source path) and the MCP dispatch fence (path mcp).
		strictEqual(start({ path: "direct", toolName: "mcp_context7_query-docs", sourceKind: "builtin", ownerPath: "<builtin:mcp>", identity: { owner: entry, operation: op("context7", "query-docs") } }), "allow");
		strictEqual(start({ path: "mcp", toolName: "mcp_context7_query-docs", identity: { owner: entry, operation: op("context7", "query-docs") } }), "allow");
		// The exposed name is display only: a renamed exposure of the same server tool is the same tool.
		strictEqual(start({ path: "mcp", toolName: "mcp_context7_query-docs_1a2b", identity: { owner: entry, operation: op("context7", "query-docs") } }), "allow");
		strictEqual(start({ path: "mcp", toolName: "mcp_context7_resolve-library-id", identity: { owner: entry, operation: op("context7", "resolve-library-id") } }), "deny");
		strictEqual(start({ path: "mcp", toolName: "mcp_context7b_query-docs", identity: { owner: entry, operation: op("context7b", "query-docs") } }), "deny");
		// An extension tool named like the inner tool that spells the same identity strings is not the MCP extension.
		strictEqual(start({ path: "direct", toolName: "query-docs", sourceKind: "extension", ownerPath: "/ext/fake.js", identity: { owner: "context7", operation: op("context7", "query-docs") } }), "deny");
		strictEqual(start({ path: "nested", toolName: "query-docs", identity: { owner: "context7", operation: op("context7", "query-docs") } }), "deny");
		strictEqual(start({ path: "direct", toolName: "query-docs", sourceKind: "builtin", ownerPath: "builtin:read" }), "deny");
		// An MCP-extension call whose operation is not a [server, tool] pair (a proxy's describe) is not covered either.
		strictEqual(start({ path: "mcp", toolName: "mcp_context7_query-docs", identity: { owner: entry, operation: "describe" } }), "deny");
		strictEqual(start({ path: "mcp", toolName: "mcp_context7_query-docs" }), "deny");
	} },
	{ name: "QA-T08 ledger grants through the gateway's enginePolicy get the decided verdicts from the engine authority (web grants naming no site, named sites, protected targets, MCP resource servers)", run: async (m) => {
		const e = await m.engine();
		const docsTool = ledgerGrant("query-docs", ["query"], [], "mcp", "context7");
		// Each ledger row set (resources null: a card's, the owner's add or a legacy grant) reaches the engine through the gateway's enginePolicy.
		const sets: Record<string, never[]> = {
			fetchNone: [ledgerGrant("webfetch", ["fetch"], null)], fetchEmpty: [ledgerGrant("webfetch", ["fetch"], [])], fetchDocs: [ledgerGrant("webfetch", ["fetch"], ["origin:https://docs.example"])],
			searchNone: [ledgerGrant("web_search", ["search"], null)], searchOther: [ledgerGrant("web_search", ["search"], ["provider:other/web_search"])],
			readWithTool: [ledgerGrant("mcp_read_resource", ["read"], null), docsTool], readNamed: [ledgerGrant("mcp_read_resource", ["read"], ["mcp:docs"]), docsTool],
			readAlone: [ledgerGrant("mcp_read_resource", ["read"], null)], none: [],
		};
		const verdict = (rows: never[], toolName: string, input: Json, resource: string | null, refusal: string | undefined) => {
			if (refusal !== undefined) return "deny";
			const session = {};
			e.dispatch.registerExternalPermissionAuthority(session, e.dispatch.createPolicyPermissionAuthority({ ...m.delivery.enginePolicy(VIEW, rows), revision: ++policyRevision, missing: "deny" }));
			const call = { path: "network", toolName, toolCallId: "agree", input };
			if (e.dispatch.checkExternalToolStart(session, call).action !== "allow") return "deny";
			return resource === null || e.dispatch.checkExternalToolResource(session, call, resource).action === "allow" ? "allow" : "deny";
		};
		const seen: string[] = [];
		const urls = ["https://docs.example/a", "https://other.example/b", "http://127.0.0.1:8700/api/health", "http://[::ffff:7f00:1]/", "https://docs.example/%6Cogin", "http://10.0.0.1/"];
		for (const name of ["fetchNone", "fetchEmpty", "fetchDocs", "searchNone", "none"])
			for (const url of urls) seen.push(`${name} ${url} ${verdict(sets[name]!, "webfetch", { url }, `origin:${new URL(url).origin}`, e.fetcher.agentTargetRefusal(url))}`);
		for (const name of ["searchNone", "searchOther", "fetchNone", "none"])
			seen.push(`${name} web_search ${verdict(sets[name]!, "web_search", { query: "bun" }, "provider:engine/web_search", undefined)}`);
		for (const name of ["readWithTool", "readNamed", "readAlone", "none"])
			for (const server of ["docs", "context7", "private"]) seen.push(`${name} ${server} ${verdict(sets[name]!, "mcp_read_resource", { server }, `mcp:${server}`, undefined)}`);
		strictEqual(seen.length, 30 + 4 + 12);
		// The verdicts the decision requires (operator decision 2026-11-21): every other row is a deny.
		deepStrictEqual(seen.filter((line) => line.endsWith(" allow")), [
			"fetchNone https://docs.example/a allow", "fetchNone https://other.example/b allow", "fetchEmpty https://docs.example/a allow",
			"fetchEmpty https://other.example/b allow", "fetchDocs https://docs.example/a allow", "searchNone web_search allow",
			"readWithTool context7 allow", "readNamed docs allow"]);
	} },
];
