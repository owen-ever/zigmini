import { ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for 294 defect D8 (C3 web caller check on a same-origin GET without an Origin header). They take
// the module as a parameter so the mutation run can execute them against a mutated copy of src/.

export interface Modules {
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/tool-permissions.ts", anchor: "private webRefusal(req: Request, ctx: AgentToolRequestContext): Response | null {" },
];

export const ORIGIN = "http://127.0.0.1:8700";
const HOST = "127.0.0.1:8700";
const WEB = { trusted: true, device: null } as const;

export async function session(m: Modules) {
	const clients = new m.tools.AgentToolClients({
		webOrigins: [ORIGIN], generation: "gen-1", currentDevice: () => null, deviceRevision: () => "r",
	});
	const issued = clients.issue(new Request(`${ORIGIN}/api/agent-tool-client`, {
		method: "POST", headers: { host: HOST, origin: ORIGIN, [m.tools.AGENT_TOOL_CLIENT_HEADER]: "1" },
	}), WEB);
	strictEqual(issued.status, 200);
	const cookie = issued.headers.get("set-cookie")!.split(";")[0]!;
	const { pageNonce } = await issued.json() as { pageNonce: string };
	const signals: Record<string, string> = { host: HOST, cookie, [m.tools.AGENT_TOOL_CLIENT_HEADER]: "1", [m.tools.AGENT_TOOL_NONCE_HEADER]: pageNonce };
	/** The principal result for a request with every same-origin signal except Origin, changed by `over` (null drops a header). */
	const call = (method: string, over: Record<string, string | null> = {}, ctx: { trusted: boolean; device: null | { id: string } } = WEB) => {
		const headers: Record<string, string> = { ...signals };
		for (const [name, value] of Object.entries(over)) {
			if (value === null) delete headers[name];
			else headers[name] = value;
		}
		return clients.principal(new Request(`${ORIGIN}/api/agents/agent-a/tool-permissions`, { method, headers }), ctx as never);
	};
	return { clients, call, signals };
}

const refusal = async (result: unknown): Promise<[number, string] | "ok"> =>
	result instanceof Response ? [result.status, (await result.json() as { error: string }).error] : "ok";

const isOwner = (result: unknown) => {
	ok(!(result instanceof Response), "expected the owner principal");
	strictEqual((result as { client: string }).client, "web");
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a GET without Origin but with cookie, Host, custom header and page nonce is the owner", run: async (m) => {
		const { call } = await session(m);
		isOwner(call("GET"));
	} },
	{ name: "a GET without Origin and Sec-Fetch-Site same-origin is the owner", run: async (m) => {
		const { call } = await session(m);
		isOwner(call("GET", { "sec-fetch-site": "same-origin" }));
	} },
	{ name: "a GET with the matching Origin is the owner", run: async (m) => {
		const { call } = await session(m);
		isOwner(call("GET", { origin: ORIGIN }));
	} },
	{ name: "a GET with a wrong Origin is refused", run: async (m) => {
		const { call } = await session(m);
		strictEqual(JSON.stringify(await refusal(call("GET", { origin: "http://evil.example" }))), JSON.stringify([403, "forbidden_origin"]));
	} },
	{ name: "a GET marked cross-site or same-site by Sec-Fetch-Site is refused", run: async (m) => {
		const { call } = await session(m);
		for (const site of ["cross-site", "same-site", "none"]) {
			strictEqual(JSON.stringify(await refusal(call("GET", { "sec-fetch-site": site }))), JSON.stringify([403, "forbidden_origin"]), site);
			strictEqual(JSON.stringify(await refusal(call("GET", { "sec-fetch-site": site, origin: ORIGIN }))), JSON.stringify([403, "forbidden_origin"]), site);
		}
	} },
	{ name: "a GET without Origin and without the custom header is refused", run: async (m) => {
		const { call } = await session(m);
		strictEqual(JSON.stringify(await refusal(call("GET", { [m.tools.AGENT_TOOL_CLIENT_HEADER]: null }))), JSON.stringify([403, "custom_header_required"]));
	} },
	{ name: "a GET without Origin and without the page nonce or the cookie is refused", run: async (m) => {
		const { call } = await session(m);
		strictEqual(JSON.stringify(await refusal(call("GET", { [m.tools.AGENT_TOOL_NONCE_HEADER]: null }))), JSON.stringify([403, "page_nonce_invalid"]));
		strictEqual(JSON.stringify(await refusal(call("GET", { cookie: null }))), JSON.stringify([403, "agent_tool_client_required"]));
	} },
	{ name: "a GET without Origin from another Host is refused", run: async (m) => {
		const { call } = await session(m);
		strictEqual(JSON.stringify(await refusal(call("GET", { host: "evil.example" }))), JSON.stringify([403, "forbidden_host"]));
	} },
	{ name: "a POST without Origin is refused even with every other signal", run: async (m) => {
		const { call } = await session(m);
		strictEqual(JSON.stringify(await refusal(call("POST"))), JSON.stringify([403, "forbidden_origin"]));
		strictEqual(JSON.stringify(await refusal(call("POST", { "sec-fetch-site": "same-origin" }))), JSON.stringify([403, "forbidden_origin"]));
		isOwner(call("POST", { origin: ORIGIN }));
	} },
	{ name: "a web request that carries a device context is refused", run: async (m) => {
		const { call } = await session(m);
		strictEqual(JSON.stringify(await refusal(call("GET", { origin: ORIGIN }, { trusted: true, device: { id: "0123456789abcdef" } }))), JSON.stringify([403, "forbidden"]));
	} },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	tools: await import(join(src, "agent/tool-permissions.ts")),
});
