import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as Targets from "../../src/agent/aside-targets.ts";
import type * as Delivery from "../../src/agent/tool-delivery.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Guards for plan agent-isolation-review-20261114 todo 8 (web and document MCP): the gateway's own protected targets and the policy it
// pushes. The engine is the only enforcement of the network and MCP fences (the gateway keeps no copy, final F2-B1); its guards are in
// test/engine-source/agent-isolation-t08.guards.ts. Modules are parameters so the mutation run loads mutated copies of src/.
export interface Modules {
	/** The gateway's own protected targets (zgw_aside, agent isolation todo 20): gateway origins, loopback on gateway ports, credential pages. */
	readonly targets: typeof Targets;
	/** The policy the gateway pushes to the engine (enginePolicy): the product-built grant shapes. */
	readonly delivery: typeof Delivery;
}

/** An assertion label names a target in defanged form ("[.]", "[:]", "[@]"): a failure message is recorded in the mutation evidence,
 * which the same check scans. Only the label changes; the asserted value is the target itself. */
const shown = (value: string) => value.replace(/[.:@]/g, (char) => `[${char}]`);

export async function load(src: string, _root: string): Promise<Modules> {
	return { targets: await import(join(src, "agent/aside-targets.ts")), delivery: await import(join(src, "agent/tool-delivery.ts")) };
}

/** Gateway regions killed by GUARDS: the credential page rule of the gateway's protected targets and the MCP grant shape the policy pushes. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	// Credential pages (decoded path): the shared rule of src/agent/aside-targets.ts that isProtectedUrl applies (agent isolation todo 20).
	{ file: "src/agent/aside-targets.ts", anchor: "export function credentialPath(" },
	{ file: "src/agent/tool-delivery.ts", anchor: "\t\tconst { sourceKind, ownerId, originalName } = grant.toolKey;", lines: 3 },
];

/** The agent's ledger view and grants as AgentToolPermissionStore.policyGrants returns them (the input of the gateway's enginePolicy). */
const VIEW = { agentId: "ag-1", lifecycleEpoch: 3, accessState: "open", authorityEpoch: 7, policyRevision: 11 } as const;
let grantId = 0;
const ledgerGrant = (originalName: string, operations: readonly string[], resources: readonly string[] | null, sourceKind = "builtin", ownerId = "engine") => ({
	id: `g${++grantId}`, agentId: VIEW.agentId, incarnation: VIEW.lifecycleEpoch, authorityEpoch: VIEW.authorityEpoch,
	toolKey: { sourceKind, ownerId, originalName, registrationDigest: "d".repeat(64) }, operations, resources, state: "active", revision: 1 }) as never;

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
