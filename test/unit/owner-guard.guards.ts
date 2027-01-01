import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as decisionsModule from "../../web/decisions.js";
import { UPDATE_CONSENT_PATH, UPDATE_PATH, createUpdateNews, updateStep } from "../../web/update.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// Plan web-onboarding-login todo 3: the Mac-only rule (src/owner-guard.ts macOnly) over the existing owner guard, and the three web
// callers (update consent card, schema "Continue", access form) that send this page's owner proof. The guards take the modules and
// the app.js text as parameters so the mutation run (test/mutation/owner-guard.test.ts) executes them against a mutated copy.

export interface Modules {
	readonly guard: typeof import("../../src/owner-guard.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
	readonly app: string;
}

export async function load(srcDir: string, rootDir: string): Promise<Modules> {
	return {
		guard: await import(join(srcDir, "owner-guard.ts")),
		tools: await import(join(srcDir, "agent/tool-permissions.ts")),
		app: readFileSync(join(rootDir, "web/app.js"), "utf8"),
	};
}

const { AGENT_TOOL_CLIENT_HEADER, AGENT_TOOL_CLIENT_PATH, clientExpired, interpretClientIssue, ownerHeaders } = decisionsModule as unknown as {
	readonly AGENT_TOOL_CLIENT_HEADER: string; readonly AGENT_TOOL_CLIENT_PATH: string; readonly clientExpired: unknown; readonly interpretClientIssue: unknown;
	readonly ownerHeaders: unknown;
};

const PORT = 18_731;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const HOST = `127.0.0.1:${PORT}`;
const LOCAL_ORIGIN = `http://localhost:${PORT}`;
const FRONT = "front.example.net";

async function owner(m: Modules) {
	const clients = new m.tools.AgentToolClients({ webOrigins: [ORIGIN, LOCAL_ORIGIN], generation: "gen-1", currentDevice: () => null, deviceRevision: () => "r" });
	const issue = (host: string, origin: string) => clients.issue(new Request(`${origin}${AGENT_TOOL_CLIENT_PATH}`, {
		method: "POST", headers: { host, origin, [m.tools.AGENT_TOOL_CLIENT_HEADER]: "1" },
	}), { trusted: true, device: null });
	const browserOf = async (issued: Response, host: string, origin: string) => {
		strictEqual(issued.status, 200);
		const cookie = issued.headers.get("set-cookie")!.split(";")[0]!;
		const { pageNonce } = await issued.json() as { pageNonce: string };
		return { host, origin, "sec-fetch-site": "same-origin", cookie, [m.tools.AGENT_TOOL_CLIENT_HEADER]: "1", [m.tools.AGENT_TOOL_NONCE_HEADER]: pageNonce } as Record<string, string>;
	};
	const browser = await browserOf(issue(HOST, ORIGIN), HOST, ORIGIN);
	const named = await browserOf(issue(`localhost:${PORT}`, LOCAL_ORIGIN), `localhost:${PORT}`, LOCAL_ORIGIN);
	return { clients, browser, named };
}

const without = (headers: Record<string, string>, ...names: string[]) => Object.fromEntries(Object.entries(headers).filter(([name]) => !names.includes(name)));

interface Case {
	readonly name: string;
	readonly trusted?: boolean;
	readonly headers: (o: Awaited<ReturnType<typeof owner>>) => Record<string, string>;
	/** null: allowed; else the `error` of the 403 mac_only refusal. */
	readonly refused: string | null;
}

export const CASES: readonly Case[] = [
	{ name: "loopback Host with the owner's browser headers", headers: (o) => o.browser, refused: null },
	{ name: "localhost Host with the owner's browser headers", headers: (o) => o.named, refused: null },
	{ name: "loopback Host without browser headers (CLI, curl)", headers: () => ({ host: HOST }), refused: null },
	{ name: "localhost Host without browser headers", headers: () => ({ host: `localhost:${PORT}` }), refused: null },
	{ name: "IPv6 loopback Host without browser headers", headers: () => ({ host: `[::1]:${PORT}` }), refused: null },
	{ name: "Tailscale front Host with browser headers", headers: (o) => ({ ...o.browser, host: FRONT, origin: `https://${FRONT}` }), refused: "mac_only" },
	{ name: "Tailscale front Host without browser headers", headers: () => ({ host: FRONT }), refused: "mac_only" },
	{ name: "home Wi-Fi address Host without browser headers", headers: () => ({ host: `192.0.2.10:${PORT}` }), refused: "mac_only" },
	{ name: "no Host header", headers: () => ({}), refused: "mac_only" },
	{ name: "loopback Host with X-Forwarded-For", headers: () => ({ host: HOST, "x-forwarded-for": "203.0.113.5" }), refused: "mac_only" },
	{ name: "loopback Host with X-Forwarded-Host", headers: () => ({ host: HOST, "x-forwarded-host": FRONT }), refused: "mac_only" },
	{ name: "loopback Host with Forwarded", headers: () => ({ host: HOST, forwarded: "for=203.0.113.5;host=front.example.net" }), refused: "mac_only" },
	{ name: "loopback Host with Tailscale-User-Login", headers: () => ({ host: HOST, "tailscale-user-login": "operator@example.com" }), refused: "mac_only" },
	{ name: "loopback Host with Tailscale-User-Name", headers: () => ({ host: HOST, "tailscale-user-name": "operator" }), refused: "mac_only" },
	{ name: "the owner's browser headers through a proxy (X-Forwarded-For)", headers: (o) => ({ ...o.browser, "x-forwarded-for": "203.0.113.5" }), refused: "mac_only" },
	{ name: "app listener without browser headers", trusted: false, headers: () => ({ host: HOST }), refused: "mac_only" },
	{ name: "app listener with the owner's browser headers", trusted: false, headers: (o) => o.browser, refused: "mac_only" },
	{ name: "foreign Origin", headers: (o) => ({ ...o.browser, origin: "https://evil.example.com" }), refused: "forbidden_origin" },
	{ name: "foreign Origin only (no other browser header)", headers: () => ({ host: HOST, origin: "https://evil.example.com" }), refused: "forbidden_origin" },
	{ name: "cross-site Sec-Fetch-Site", headers: (o) => ({ ...o.browser, "sec-fetch-site": "cross-site" }), refused: "forbidden_origin" },
	{ name: "Referer only (a browser POST without Origin)", headers: () => ({ host: HOST, referer: `${ORIGIN}/` }), refused: "forbidden_origin" },
	{ name: "Sec-Fetch-Site only (a browser POST without Origin)", headers: () => ({ host: HOST, "sec-fetch-site": "same-origin" }), refused: "forbidden_origin" },
	{ name: "browser without the custom header", headers: (o) => without(o.browser, AGENT_TOOL_CLIENT_HEADER), refused: "custom_header_required" },
	{ name: "browser without the client cookie", headers: (o) => without(o.browser, "cookie"), refused: "agent_tool_client_required" },
	{ name: "browser without the page nonce", headers: (o) => without(o.browser, "x-zigmini-page-nonce"), refused: "page_nonce_invalid" },
	{ name: "browser with a stale page nonce", headers: (o) => ({ ...o.browser, "x-zigmini-page-nonce": "stale" }), refused: "page_nonce_invalid" },
];

const post = (headers: Record<string, string>) => new Request(`${ORIGIN}${UPDATE_CONSENT_PATH}`, { method: "POST", headers, body: '{"answer":"x"}' });

async function decide(m: Modules, o: Awaited<ReturnType<typeof owner>>, item: Case) {
	const req = post(item.headers(o));
	const denied = await m.guard.macOnly(req, item.trusted ?? true, o.clients);
	if (denied === null) return { req, denied: null, body: null };
	return { req, denied, body: await denied.json() as Record<string, unknown> };
}

class El {
	hidden = false;
	textContent = "";
	value = "";
	disabled = false;
	readonly dataset: Record<string, string> = {};
	onsubmit: ((ev: { preventDefault(): void }) => Promise<void>) | null = null;
	readonly classList = { toggle: () => true };
}

interface Call { readonly path: string; readonly method: string; readonly headers: Record<string, string>; readonly body: Record<string, unknown> | null }
type Answer = (call: Call, calls: readonly Call[]) => { status: number; body: unknown };

function webPage(app: string, answer: Answer) {
	const calls: Call[] = [];
	const fetch = async (path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
		// Bug 990: a refused request that is sent again each time would fill this list without end.
		ok(calls.length < 100, "the page sent requests without end");
		const call = { path, method: init.method ?? "GET", headers: { ...(init.headers ?? {}) }, body: init.body ? JSON.parse(init.body) as Record<string, unknown> : null };
		calls.push(call);
		const { status, body } = answer(call, calls);
		return Response.json(body, { status });
	};
	const els = new Map<string, El>();
	const $ = (id: string) => els.get(id) ?? els.set(id, new El()).get(id)!;
	const messages: [string, boolean][] = [];
	const updateFlow = { latest: "99.0.0", force: false, confirmSchema: false, onGo: null as null | (() => Promise<unknown>) };
	const accessEls = { form: new El(), choice: Object.assign(new El(), { value: "lan" }), domain: new El(), save: new El(), message: new El(), ask: new El() };
	const context: Record<string, unknown> = {
		fetch, $, t: (key: string) => key, updateFlow, createUpdateNews, updateStep, UPDATE_PATH, UPDATE_CONSENT_PATH, AGENT_TOOL_CLIENT_PATH, AGENT_TOOL_CLIENT_HEADER,
		interpretClientIssue, ownerHeaders, clientExpired, agentToolClient: null, agentToolClientPromise: null, agentToolClientRefused: false,
		accessEls, showAccessMessage: (text: string, error: boolean) => { messages.push([text, error]); }, loadAccess: async () => {}, firewallView: () => null,
	};
	const names = ["ensureAgentToolClient", "macOwnerFetch", "askUpdate", "showUpdateProgress", "requestUpdate", "markAccess", "submitAccess"];
	const start = app.indexOf("accessEls.form.onsubmit = (ev) => {");
	if (start < 0) throw new Error("access_submit_missing");
	const submit = app.slice(start, app.indexOf("\n};", start) + 3);
	const source = `${names.map((name) => appFunction(app, name)).join("\n")}\nconst updateNews = createUpdateNews(showUpdateProgress);\n${submit}\nreturn {${names.join(",")}};`;
	const fns = new Function(...Object.keys(context), source)(...Object.values(context)) as { requestUpdate: () => Promise<void> };
	return { calls, els, $, messages, updateFlow, accessEls, requestUpdate: fns.requestUpdate };
}

const NOTICE = { version: 2, text: "notice" };

/** A gateway that asks consent, then a schema confirmation, then starts; it issues page nonces n1, n2, ... and accepts only `accept`. */
function gateway(accept: (nonce: string | undefined, call: Call) => boolean, consentRefusal: unknown = { ok: false, code: "mac_only", error: "page_nonce_invalid", message: "refused" }): Answer {
	let issued = 0;
	let consented = false;
	return (call) => {
		if (call.path === AGENT_TOOL_CLIENT_PATH) return { status: 200, body: { client: "web", pageNonce: `n${++issued}`, generation: "g" } };
		const nonce = call.headers["x-zigmini-page-nonce"];
		if (call.path === UPDATE_CONSENT_PATH) {
			if (!accept(nonce, call)) return { status: 403, body: consentRefusal };
			consented = true;
			return { status: 200, body: { ok: true } };
		}
		if (call.path === UPDATE_PATH) {
			if (!consented) return { status: 409, body: { ok: false, code: "consent_required", message: "consent", notice: NOTICE } };
			if (call.body?.confirmSchema !== true) return { status: 409, body: { ok: false, code: "schema_confirm", message: "schema", lines: ["line"] } };
			if (!accept(nonce, call)) return { status: 403, body: { ok: false, code: "mac_only", error: "mac_only", message: "refused" } };
			return { status: 202, body: { ok: true, id: "u1", from: "1.0.0", to: "99.0.0" } };
		}
		if (call.path === "/api/access") return accept(nonce, call) ? { status: 200, body: { ok: true } } : { status: 403, body: { ok: false, code: "mac_only", error: "mac_only", message: "refused" } };
		return { status: 404, body: null };
	};
}

const ownerOf = (call: Call | undefined) => [call?.headers[AGENT_TOOL_CLIENT_HEADER], call?.headers["x-zigmini-page-nonce"], call?.headers["content-type"]];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "mac-only-decides-every-case-of-the-table", run: async (m) => {
		const o = await owner(m);
		for (const item of CASES) {
			const { denied, body } = await decide(m, o, item);
			if (item.refused === null) {
				strictEqual(denied, null, item.name);
				continue;
			}
			ok(denied, item.name);
			strictEqual(denied.status, 403, item.name);
			strictEqual(denied.headers.get("cache-control"), "no-store", item.name);
			deepStrictEqual([body?.ok, body?.code, body?.error], [false, "mac_only", item.refused], item.name);
			ok(typeof body?.message === "string" && body.message !== "", item.name);
		}
	} },
	{ name: "mac-only-never-reads-the-request-body", run: async (m) => {
		const o = await owner(m);
		for (const item of CASES) strictEqual((await decide(m, o, item)).req.bodyUsed, false, item.name);
	} },
	{ name: "owner-refusal-is-the-principal-failure-without-changing-it", run: async (m) => {
		const o = await owner(m);
		const requests: [Record<string, string>, boolean][] = [
			[o.browser, true], [without(o.browser, "cookie"), true], [{ ...o.browser, origin: "https://evil.example.com" }, true],
			[{ host: FRONT, origin: `https://${FRONT}` }, true], [o.browser, false],
		];
		for (const [headers, trusted] of requests) {
			const ctx = { trusted, device: null };
			const principal = o.clients.principal(post(headers), ctx);
			const refusal = o.clients.ownerRefusal(post(headers), ctx);
			if (!(principal instanceof Response)) {
				strictEqual(refusal, null);
				continue;
			}
			ok(refusal);
			deepStrictEqual([refusal.status, await refusal.json()], [principal.status, await principal.json()]);
		}
	} },
	{ name: "web-update-consent-and-schema-continue-send-the-owner-proof", run: async (m) => {
		const page = webPage(m.app, gateway((nonce) => nonce === "n1"));
		await page.requestUpdate();
		strictEqual(page.$("update-ask").hidden, false);
		page.$("update-ask-input").value = "동의";
		await page.updateFlow.onGo!();
		await page.updateFlow.onGo!();
		const consent = page.calls.find((call) => call.path === UPDATE_CONSENT_PATH);
		const schema = page.calls.find((call) => call.path === UPDATE_PATH && call.body?.confirmSchema === true);
		deepStrictEqual(ownerOf(consent), ["1", "n1", "application/json"]);
		deepStrictEqual(consent?.body, { version: "99.0.0", noticeVersion: 2, answer: "동의" });
		deepStrictEqual(ownerOf(schema), ["1", "n1", "application/json"]);
		strictEqual(page.$("update-progress").hidden, false);
		strictEqual(page.updateFlow.confirmSchema, false);
		strictEqual(page.calls.filter((call) => call.path === AGENT_TOOL_CLIENT_PATH).length, 1);
	} },
	{ name: "web-expired-owner-session-is-renewed-once-and-the-refused-call-sent-again", run: async (m) => {
		const page = webPage(m.app, gateway((nonce) => nonce === "n2"));
		await page.requestUpdate();
		page.$("update-ask-input").value = "동의";
		await page.updateFlow.onGo!();
		deepStrictEqual(page.calls.filter((call) => call.path === UPDATE_CONSENT_PATH).map((call) => call.headers["x-zigmini-page-nonce"]), ["n1", "n2"]);
		strictEqual(page.calls.filter((call) => call.path === AGENT_TOOL_CLIENT_PATH).length, 2);
		const never = webPage(m.app, gateway(() => false));
		await never.requestUpdate();
		never.$("update-ask-input").value = "동의";
		await never.updateFlow.onGo!();
		strictEqual(never.calls.filter((call) => call.path === UPDATE_CONSENT_PATH).length, 2);
		strictEqual(never.$("update-ask-message").textContent, "refused");
	} },
	{ name: "web-mac-only-refusal-is-shown-and-not-sent-again", run: async (m) => {
		const page = webPage(m.app, gateway(() => false, { ok: false, code: "mac_only", error: "mac_only", message: "only on the Mac" }));
		await page.requestUpdate();
		page.$("update-ask-input").value = "동의";
		await page.updateFlow.onGo!();
		strictEqual(page.calls.filter((call) => call.path === UPDATE_CONSENT_PATH).length, 1);
		strictEqual(page.calls.filter((call) => call.path === AGENT_TOOL_CLIENT_PATH).length, 1);
		strictEqual(page.$("update-ask-message").textContent, "only on the Mac");
	} },
	{ name: "web-access-form-sends-the-owner-proof", run: async (m) => {
		const page = webPage(m.app, gateway((nonce) => nonce === "n1"));
		await page.accessEls.form.onsubmit!({ preventDefault: () => {} });
		const sent = page.calls.find((call) => call.path === "/api/access");
		deepStrictEqual(ownerOf(sent), ["1", "n1", "application/json"]);
		deepStrictEqual([sent?.method, sent?.body], ["POST", { choice: "lan" }]);
		// The guide of the first setup reads the state by name: it waits until the page has read the new one, and a refusal is a problem.
		deepStrictEqual([page.messages.at(-1), page.$("access-settings").dataset["access"]], [["settings.access.changed", false], "saving"]);
		const refused = webPage(m.app, gateway(() => false));
		await refused.accessEls.form.onsubmit!({ preventDefault: () => {} });
		deepStrictEqual([refused.messages.at(-1), refused.$("access-settings").dataset["access"]], [["refused", true], "problem"]);
	} },
];

export const SERVER_GUARDS = GUARDS.filter((guard) => !guard.name.startsWith("web-"));
export const WEB_GUARDS = GUARDS.filter((guard) => guard.name.startsWith("web-"));

export const SERVER_REGIONS: readonly MutationRegion[] = [
	{ file: "src/owner-guard.ts", anchor: "export async function macOnly(" },
	{ file: "src/owner-guard.ts", anchor: "function proxied(headers: Headers): boolean {" },
	{ file: "src/owner-guard.ts", anchor: "function refusal(error: string): Response {" },
	{ file: "src/owner-guard.ts", anchor: "const LOOPBACK = new Set(", lines: 3 },
	{ file: "src/agent/tool-permissions.ts", anchor: "ownerRefusal(req: Request, ctx: AgentToolRequestContext): Response | null {" },
];

export const WEB_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "async function macOwnerFetch(send, retried = false) {" },
	{ file: "web/app.js", anchor: "const res = await macOwnerFetch((owner) => fetch(UPDATE_PATH,", lines: 2 },
	{ file: "web/app.js", anchor: "const sent = await macOwnerFetch((owner) => fetch(UPDATE_CONSENT_PATH,", lines: 2 },
	{ file: "web/app.js", anchor: "const res = await macOwnerFetch((owner) => fetch(\"/api/access\",", lines: 1 },
];

export const OPERATORS: readonly MutationOperator[] = [
	{ name: "owner-spread-removal", pattern: /, \.\.\.owner \}/g, replace: () => " }" },
	{ name: "name-break", pattern: /"(?:localhost|127\.0\.0\.1|::1|x-forwarded-for|x-forwarded-host|forwarded|origin|referer|sec-fetch-site|tailscale-user-)"/g,
		replace: (match) => `"zgw-mutant-${match.slice(1)}` },
	{ name: "status-shift", pattern: /\b403\b/g, replace: () => "409" },
];
