// Web onboarding todo 4: the accounts routes (src/accounts/api.ts) over a scripted accounts service, with the real Mac-only rule
// (src/owner-guard.ts) and the real owner check it relies on. Guard names start with the mutation region they watch, so
// test/mutation/accounts-api.test.ts runs one group per region against mutants of the real source.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { message } from "../../src/cli/messages.ts";
import * as decisionsModule from "../../web/decisions.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly api: typeof import("../../src/accounts/api.ts");
	readonly types: typeof import("../../src/accounts/types.ts");
	readonly methods: typeof import("../../src/accounts/engine-methods.ts");
	readonly guard: typeof import("../../src/owner-guard.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
	readonly health: typeof import("../../src/model-accounts.ts");
	readonly text: typeof import("../../src/server-text.ts");
}

export async function load(src: string): Promise<Modules> {
	return {
		api: await import(join(src, "accounts/api.ts")),
		types: await import(join(src, "accounts/types.ts")),
		methods: await import(join(src, "accounts/engine-methods.ts")),
		guard: await import(join(src, "owner-guard.ts")),
		tools: await import(join(src, "agent/tool-permissions.ts")),
		health: await import(join(src, "model-accounts.ts")),
		text: await import(join(src, "server-text.ts")),
	};
}

const API = "src/accounts/api.ts";
const region = (anchor: string, file = API): MutationRegion => ({ file, anchor });
export const MUTATION_REGIONS: Readonly<Record<string, readonly MutationRegion[]>> = {
	routing: [region("export function accountsRoute("), region("async handle(")],
	link: [region("function secureLink(")],
	login: [region("private async deviceCodeRefusal("), region("private async start("), region("private async answerMac(")],
	phone: [region("private async phoneView("), region("private async answerPhone(")],
	listing: [region("private async listing("), region("function checkView(")],
	writes: [region("private readonly pinRoute"), region("private readonly testRoute"), region("private readonly removeRoute"), region("private readonly macRoutes"), region("private readonly phoneRoutes")],
	status: [region("private async statusView("), region("health(): AccountsHealth {"), region("private fresh("), region("private async refresh("), region("private async read("), region("note(status: AccountsStatus): void {"),
		region("export function accountsHealth(", "src/model-accounts.ts")],
	body: [region("async function readBody("), region("function text("), region("function optionalText("), region("function nameOrNull("), region("function names(")],
	reply: [region("function reply("), region("function failure(")],
};

const { AGENT_TOOL_CLIENT_HEADER, AGENT_TOOL_CLIENT_PATH } = decisionsModule as unknown as { readonly AGENT_TOOL_CLIENT_HEADER: string; readonly AGENT_TOOL_CLIENT_PATH: string };

const PORT = 18_741;
const APP_PORT = 18_742;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const HOST = `127.0.0.1:${PORT}`;
const FRONT = "front.example.net";
const SECRET_KEY = "zgw-test-secret-7f3a91";
const SECRET_CODE = "zgw-test-code-55aa";
/** Stands for the command of src/cli/setup.ts loginCommand: it holds folder paths, so only the Mac may get it. */
const COMMAND = "env A=/agent /bun /engine/omo";
const devId = "dev-1";
const bearer = (id: string, secret: string) => `Bearer ${id}.${secret}`;
const MAC = { surface: "mac", deviceId: null } as const;
const PHONE = { surface: "device", deviceId: devId } as const;
const TAILSCALE = { choice: "tailscale", url: `http://gw-1.example.net:${APP_PORT}` } as const;
const LAN = { choice: "lan", url: `http://192.0.2.10:${APP_PORT}` } as const;

type Owner = { readonly surface: "mac" | "device"; readonly deviceId: string | null };
type View = { provider: string; phase: string; opened?: true; seen?: true; prompt?: { dialogId: string; method: string; title: string; options?: string[]; secret: boolean } };
type Op = { readonly op: string; readonly args: readonly unknown[] };

const PROVIDERS = [
	{ id: "anthropic-subscription", name: "Claude", authType: "oauth", configured: true },
	{ id: "chatgpt-subscription", name: "ChatGPT", authType: "oauth", configured: false },
	{ id: "zgw-fake-key", name: "Fake Key", authType: "api_key", configured: true, keyHint: "a91" },
	{ id: "github-copilot", name: "GitHub Copilot", authType: "oauth", configured: false },
];
const CLAUDE_ROWS = [{ name: "default", pinned: true, canTest: true, canRemove: true, store: "claude-cli" }];
const CHECK = { model: "claude-x", outcome: "ok", message: "probe for operator@example.com", status: 200, at: 1, reason: "fine" };

function fakeService() {
	const ops: Op[] = [];
	const views = new Map<string, View>();
	const key = (owner: Owner) => `${owner.surface}:${owner.deviceId}`;
	const svc = {
		ops, views,
		statusReads: 0,
		statusFail: null as Error | null,
		statusResult: {
			ready: true, unsupported: false,
			providers: [
				{ id: "anthropic-subscription", name: "Claude", state: "ok", url: "https://example.com/leak", email: "operator@example.com" },
				{ id: "zgw-fake-oauth", name: "Fake", state: "needs_attention", keyHint: "a91" },
			],
		} as unknown,
		key,
		prompt(owner: Owner, provider: string, method: string, options?: string[]) {
			views.set(key(owner), { provider, phase: "prompt", prompt: { dialogId: "d1", method, title: "Prompt", ...(options ? { options } : {}), secret: method === "input" } });
		},
		async providers() { ops.push({ op: "providers", args: [] }); return PROVIDERS; },
		async accounts(provider: string) { ops.push({ op: "accounts", args: [provider] }); return provider === "anthropic-subscription" ? CLAUDE_ROWS : []; },
		async status() {
			svc.statusReads += 1;
			ops.push({ op: "status", args: [] });
			if (svc.statusFail) throw svc.statusFail;
			return svc.statusResult;
		},
		/** Improvement 1061: the accounts that the listing offers one more sign-in to. */
		offered: [] as string[],
		offersOneMore(provider: string, name: unknown) { return svc.offered.includes(`${provider}/${name}`); },
		async startLogin(provider: string, options: Owner & { slotId?: string }) {
			ops.push({ op: "startLogin", args: [provider, options] });
			const view = { provider, phase: "starting" };
			views.set(key(options), view);
			return view;
		},
		view(owner: Owner) { return views.get(key(owner)) ?? null; },
		async answer(owner: Owner, dialogId: string, answer: unknown) {
			ops.push({ op: "answer", args: [owner, dialogId, answer] });
			const view = { provider: views.get(key(owner))?.provider ?? "none", phase: "url" };
			views.set(key(owner), view);
			return view;
		},
		async cancelLogin(owner: Owner) { ops.push({ op: "cancelLogin", args: [owner] }); },
		markOpened(owner: Owner) { return svc.mark("markOpened", owner, { opened: true }); },
		markSeen(owner: Owner) { return svc.mark("markSeen", owner, { seen: true }); },
		mark(op: string, owner: Owner, field: Pick<View, "opened" | "seen">) {
			ops.push({ op, args: [owner] });
			const view = views.get(key(owner));
			if (view !== undefined) views.set(key(owner), { ...view, ...field });
			return svc.view(owner);
		},
		async setApiKey(owner: Owner, provider: string, value: string, region?: string) {
			ops.push({ op: "setApiKey", args: [owner, provider, value === SECRET_KEY ? "<the key>" : "<another value>", region] });
			return { keyHint: "a91" };
		},
		async logout(owner: Owner, provider: string, slotId?: string) { ops.push({ op: "logout", args: [owner, provider, slotId] }); },
		async pin(owner: Owner, provider: string, name: string | null) { ops.push({ op: "pin", args: [owner, provider, name] }); },
		async remove(owner: Owner, provider: string, name: string) { ops.push({ op: "remove", args: [owner, provider, name] }); },
		async reset(owner: Owner, provider: string, name: string) { ops.push({ op: "reset", args: [owner, provider, name] }); },
		async order(owner: Owner, provider: string, names: readonly string[] | null) { ops.push({ op: "order", args: [owner, provider, names] }); },
		async test(owner: Owner, provider: string, name: string) { ops.push({ op: "test", args: [owner, provider, name] }); return CHECK; },
	};
	return svc;
}
type FakeService = ReturnType<typeof fakeService>;

async function ownerHeaders(m: Modules) {
	const clients = new m.tools.AgentToolClients({ webOrigins: [ORIGIN], generation: "gen-1", currentDevice: () => null, deviceRevision: () => "r" });
	const issued = clients.issue(new Request(`${ORIGIN}${AGENT_TOOL_CLIENT_PATH}`, {
		method: "POST", headers: { host: HOST, origin: ORIGIN, [m.tools.AGENT_TOOL_CLIENT_HEADER]: "1" },
	}), { trusted: true, device: null });
	strictEqual(issued.status, 200);
	const cookie = issued.headers.get("set-cookie")!.split(";")[0]!;
	const { pageNonce } = await issued.json() as { pageNonce: string };
	const browser: Record<string, string> = { host: HOST, origin: ORIGIN, "sec-fetch-site": "same-origin", cookie, [AGENT_TOOL_CLIENT_HEADER]: "1", [m.tools.AGENT_TOOL_NONCE_HEADER]: pageNonce };
	return { clients, browser };
}

interface Rig {
	readonly svc: FakeService;
	readonly api: InstanceType<Modules["api"]["AccountsApi"]>;
	readonly logs: string[];
	readonly browser: Record<string, string>;
	/** What the device check heard about the port of each phone request: true for the encrypted one. */
	readonly ports: boolean[];
	access: unknown;
	busy: string | null;
	/** Runs while the busy reason is asked for. */
	asking?: () => void;
	ready: boolean;
}

async function rig(m: Modules, options: { phoneMethods?: Readonly<Record<string, readonly string[]>> } = {}): Promise<Rig> {
	const { clients, browser } = await ownerHeaders(m);
	const svc = fakeService();
	const logs: string[] = [];
	const r = { svc, logs, browser, ports: [] as boolean[], access: TAILSCALE as unknown, busy: null as string | null, ready: true } as Rig;
	(r as { api: Rig["api"] }).api = new m.api.AccountsApi({
		service: svc as never,
		macOnly: (req) => m.guard.macOnly(req, true, clients),
		appGate: (headers, encrypted) => {
			r.ports.push(encrypted);
			return headers.get("authorization") === bearer(devId, "secret") ? { device: { id: devId } } : { status: 401, error: "device_not_approved" };
		},
		access: () => r.access as never,
		busy: async () => { r.asking?.(); return r.busy; },
		ready: () => r.ready,
		log: (line) => { logs.push(line); },
		loginCommand: async () => COMMAND,
		...(options.phoneMethods ? { phoneMethods: options.phoneMethods } : {}),
	});
	return r;
}

const CALLERS = ["mac-loopback", "mac-headerless", "front-host", "foreign-origin", "phone-tailscale", "phone-lan", "unapproved-device"] as const;
type Caller = (typeof CALLERS)[number];

function callerRequest(r: Rig, caller: Caller, method: string, path: string, body?: unknown): { req: Request; trusted: boolean } {
	const phone = { host: `192.0.2.10:${APP_PORT}`, "user-agent": "zigmini-android/1.0" };
	const headers: Record<string, string> = {
		"mac-loopback": r.browser,
		"mac-headerless": { host: HOST },
		"front-host": { ...r.browser, host: FRONT, origin: `https://${FRONT}` },
		"foreign-origin": { ...r.browser, origin: "https://evil.example.com" },
		"phone-tailscale": { ...phone, authorization: bearer(devId, "secret") },
		"phone-lan": { ...phone, authorization: bearer(devId, "secret") },
		"unapproved-device": { ...phone, authorization: bearer("dev-2", "pending") },
	}[caller];
	r.access = caller === "phone-lan" ? LAN : TAILSCALE;
	const trusted = caller.startsWith("mac-") || caller === "front-host" || caller === "foreign-origin";
	const base = trusted ? ORIGIN : `http://192.0.2.10:${APP_PORT}`;
	return { req: new Request(`${base}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), trusted };
}

async function call(r: Rig, caller: Caller, method: string, path: string, body?: unknown) {
	const { req, trusted } = callerRequest(r, caller, method, path, body);
	const res = await r.api.handle(req, new URL(req.url), trusted);
	if (res === null) return { status: 0, body: null as unknown, text: "", noStore: false, bodyUsed: req.bodyUsed };
	const text = await res.text();
	return { status: res.status, body: text === "" ? null : JSON.parse(text) as unknown, text, noStore: res.headers.get("cache-control") === "no-store", bodyUsed: req.bodyUsed };
}

type Kind = "mac" | "app" | "phone-missing" | "status";
interface RouteCase { readonly kind: Kind; readonly method: string; readonly path: string; readonly body?: unknown }

const answer = { dialogId: "d1", value: SECRET_CODE };
export const ROUTES: readonly RouteCase[] = [
	{ kind: "status", method: "GET", path: "/api/accounts/status" },
	{ kind: "mac", method: "GET", path: "/api/accounts" },
	{ kind: "mac", method: "GET", path: "/api/accounts/login" },
	{ kind: "mac", method: "GET", path: "/api/accounts/terminal" },
	{ kind: "mac", method: "POST", path: "/api/accounts/login", body: { provider: "zgw-fake-oauth" } },
	{ kind: "mac", method: "POST", path: "/api/accounts/login/answer", body: answer },
	{ kind: "mac", method: "POST", path: "/api/accounts/login/cancel", body: {} },
	{ kind: "mac", method: "POST", path: "/api/accounts/login/opened", body: {} },
	{ kind: "mac", method: "POST", path: "/api/accounts/login/seen", body: {} },
	{ kind: "mac", method: "POST", path: "/api/accounts/key", body: { provider: "zgw-fake-key", key: SECRET_KEY } },
	{ kind: "mac", method: "POST", path: "/api/accounts/logout", body: { provider: "zgw-fake-key" } },
	{ kind: "mac", method: "POST", path: "/api/accounts/pin", body: { provider: "zgw-fake-oauth", name: "default" } },
	{ kind: "mac", method: "POST", path: "/api/accounts/remove", body: { provider: "zgw-fake-oauth", name: "default" } },
	{ kind: "mac", method: "POST", path: "/api/accounts/reset", body: { provider: "zgw-fake-oauth", name: "default" } },
	{ kind: "mac", method: "POST", path: "/api/accounts/order", body: { provider: "zgw-fake-oauth", names: ["second", "default"] } },
	{ kind: "mac", method: "POST", path: "/api/accounts/test", body: { provider: "anthropic-subscription", name: "default" } },
	{ kind: "app", method: "GET", path: "/api/app/accounts" },
	{ kind: "app", method: "GET", path: "/api/app/accounts/login" },
	{ kind: "app", method: "POST", path: "/api/app/accounts/login", body: { provider: "anthropic-subscription" } },
	{ kind: "app", method: "POST", path: "/api/app/accounts/login/answer", body: answer },
	{ kind: "app", method: "POST", path: "/api/app/accounts/login/cancel", body: {} },
	{ kind: "app", method: "POST", path: "/api/app/accounts/key", body: { provider: "zgw-fake-key", key: SECRET_KEY } },
	{ kind: "app", method: "POST", path: "/api/app/accounts/pin", body: { provider: "zgw-fake-oauth", name: "default" } },
	{ kind: "app", method: "POST", path: "/api/app/accounts/test", body: { provider: "anthropic-subscription", name: "default" } },
	{ kind: "app", method: "POST", path: "/api/app/accounts/remove", body: { provider: "zgw-fake-oauth", name: "default" } },
	{ kind: "phone-missing", method: "GET", path: "/api/app/accounts/terminal" },
	...["order", "reset", "logout", "login/opened", "login/seen"].map((name) => ({ kind: "phone-missing" as const, method: "POST", path: `/api/app/accounts/${name}`, body: { provider: "zgw-fake-oauth", name: "default" } })),
];

/** The exact status each caller class gets on each route (plan todo 4, D6). */
export function expectedStatus(route: RouteCase, caller: Caller): number {
	const trusted = caller.startsWith("mac-") || caller === "front-host" || caller === "foreign-origin";
	if (caller === "unapproved-device") return 401;
	if (route.kind === "status") return 200;
	if (route.kind === "phone-missing") return 404;
	if (route.kind === "mac") {
		if (!trusted) return 404;
		return caller === "front-host" || caller === "foreign-origin" ? 403 : 200;
	}
	if (trusted) return 404;
	return caller === "phone-lan" && route.path.endsWith("/key") ? 409 : 200;
}

const secretFree = (text: string) => !text.includes(SECRET_KEY) && !text.includes(SECRET_CODE);

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "routing: every route x caller class x install kind answers its exact status, no-store, and no secret",
		async run(m) {
			const table: string[] = [];
			for (const kind of ["npm", "checkout"] as const) {
				const box = mkdtempSync(join(tmpdir(), "zgw-accounts-api-kind-"));
				for (const route of ROUTES) for (const caller of CALLERS) {
					const r = await rig(m);
					r.svc.prompt(MAC, "zgw-fake-oauth", "input");
					r.svc.prompt(PHONE, "anthropic-subscription", "input");
					const res = await call(r, caller, route.method, route.path, route.body);
					const want = expectedStatus(route, caller);
					table.push(`${kind} ${route.method} ${route.path} ${caller} ${res.status}`);
					strictEqual(res.status, want, `${kind} ${route.method} ${route.path} as ${caller}: ${res.text}`);
					ok(res.noStore, `${route.path} as ${caller} is not no-store`);
					ok(secretFree(res.text), `${route.path} as ${caller} echoed a secret`);
					if (want !== 200) deepStrictEqual(r.svc.ops, [], `refused ${route.path} as ${caller} reached the service`);
				}
				// The /api/health composition of src/main.ts: providers only for npm, accounts on every install kind (G35).
				const r = await rig(m);
				try {
					const health = { ...m.health.healthProviders(kind, box), accounts: r.api.health() };
					deepStrictEqual(Object.keys(health).sort(), kind === "npm" ? ["accounts", "providers"] : ["accounts"]);
				} finally {
					rmSync(box, { recursive: true, force: true });
				}
			}
			strictEqual(table.length, 2 * ROUTES.length * CALLERS.length);
		},
	},
	{
		name: "routing: the device check hears which phone port a request came through, the plain one when none is named",
		async run(m) {
			const r = await rig(m);
			const { req } = callerRequest(r, "phone-tailscale", "GET", "/api/app/accounts");
			for (const port of [[true], [false], []] as const) strictEqual((await r.api.handle(req, new URL(req.url), false, ...port))?.status, 200);
			deepStrictEqual(r.ports, [true, false, false]);
		},
	},
	{
		name: "routing: paths outside the accounts routes are not handled; unknown accounts paths are 404 and wrong methods 405",
		async run(m) {
			strictEqual(m.api.accountsRoute("/api/accounts"), true);
			strictEqual(m.api.accountsRoute("/api/accounts/login"), true);
			strictEqual(m.api.accountsRoute("/api/app/accounts"), true);
			strictEqual(m.api.accountsRoute("/api/app/accounts/key"), true);
			strictEqual(m.api.accountsRoute("/api/accountsx"), false);
			strictEqual(m.api.accountsRoute("/api/app/accountsx"), false);
			strictEqual(m.api.accountsRoute("/api/health"), false);
			const r = await rig(m);
			strictEqual((await call(r, "mac-headerless", "GET", "/api/health")).status, 0);
			strictEqual((await call(r, "mac-headerless", "GET", "/api/accounts/nope")).status, 404);
			strictEqual((await call(r, "mac-headerless", "DELETE", "/api/accounts/remove")).status, 405);
			strictEqual((await call(r, "mac-headerless", "POST", "/api/accounts/status")).status, 405);
			strictEqual((await call(r, "phone-tailscale", "PUT", "/api/app/accounts/key")).status, 405);
			strictEqual((await call(r, "phone-tailscale", "GET", "/api/accounts")).status, 404);
			deepStrictEqual(r.svc.ops, []);
		},
	},
	{
		name: "routing: the front host reads only status, without URLs, codes, e-mails or keys",
		async run(m) {
			const r = await rig(m);
			const res = await call(r, "front-host", "GET", "/api/accounts/status");
			strictEqual(res.status, 200);
			deepStrictEqual(res.body, { ready: true, unsupported: false, providers: [
				{ id: "anthropic-subscription", name: "Claude", state: "ok" },
				{ id: "zgw-fake-oauth", name: "Fake", state: "needs_attention" },
			] });
			const refused = await call(r, "front-host", "POST", "/api/accounts/login", { provider: "zgw-fake-oauth" });
			strictEqual(refused.status, 403);
			strictEqual((refused.body as { code: string }).code, "mac_only");
			deepStrictEqual(r.svc.ops.map((op) => op.op), ["status"]);
		},
	},
	{
		name: "routing: bug 758: only the Mac reads the terminal command; no other caller, the status, the health field or the log holds it",
		async run(m) {
			const r = await rig(m);
			for (const caller of ["mac-headerless", "mac-loopback"] as const) {
				const res = await call(r, caller, "GET", "/api/accounts/terminal");
				deepStrictEqual([res.status, res.body, res.noStore], [200, { command: COMMAND }, true], caller);
			}
			for (const [caller, path, status] of [["front-host", "/api/accounts/terminal", 403], ["foreign-origin", "/api/accounts/terminal", 403],
				["phone-tailscale", "/api/app/accounts/terminal", 404], ["phone-tailscale", "/api/accounts/terminal", 404]] as const) {
				const res = await call(r, caller, "GET", path);
				deepStrictEqual([res.status, res.text.includes(COMMAND)], [status, false], `${caller} ${path}`);
			}
			strictEqual((await call(r, "mac-headerless", "POST", "/api/accounts/terminal", {})).status, 405);
			deepStrictEqual(r.svc.ops, []);
			const status = await call(r, "mac-headerless", "GET", "/api/accounts/status");
			deepStrictEqual([status.status, status.text.includes(COMMAND), JSON.stringify(r.api.health()).includes(COMMAND), r.logs], [200, false, false, []]);
		},
	},
	{
		name: "login: bug 758: the device-code refusal names the terminal command on the Mac and sends a phone to the Mac's web page without a path",
		async run(m) {
			const { deviceCode } = m.methods.CHATGPT_LOGIN_METHODS;
			const provider = m.methods.DEVICE_CODE_ONLY_PROVIDERS[0]!;
			try {
				for (const lang of ["en", "ko"] as const) {
					m.text.setServerLanguage(() => lang);
					const r = await rig(m);
					r.svc.prompt(MAC, m.methods.CHATGPT_PROVIDER, "select", [deviceCode.label]);
					const mac = [
						await call(r, "mac-headerless", "POST", "/api/accounts/login", { provider }),
						await call(r, "mac-headerless", "POST", "/api/accounts/login/answer", { dialogId: "d1", value: deviceCode.label }),
					];
					for (const res of mac) {
						const body = res.body as { error: string; message: string };
						deepStrictEqual([res.status, body.error], [409, "device_code_unsupported"]);
						ok(body.message.endsWith(` ${message(lang, "loginHint", { command: COMMAND })}`), body.message);
						ok(body.message.includes(COMMAND) && body.message.includes("/login"), body.message);
					}
					const phone = await call(r, "phone-tailscale", "POST", "/api/app/accounts/login", { provider });
					const body = phone.body as { error: string; message: string };
					deepStrictEqual([phone.status, body.error, body.message.includes(COMMAND), body.message.includes("/")], [409, "device_code_unsupported", false, false], body.message);
					ok(body.message !== "", lang);
				}
			} finally {
				m.text.setServerLanguage(() => "en");
			}
		},
	},
	{
		name: "login: a device-code-only provider is refused on every surface; a device-code method answer from the Mac too",
		async run(m) {
			const r = await rig(m);
			for (const provider of m.methods.DEVICE_CODE_ONLY_PROVIDERS) {
				for (const [caller, path] of [["mac-headerless", "/api/accounts/login"], ["mac-loopback", "/api/accounts/login"], ["phone-tailscale", "/api/app/accounts/login"]] as const) {
					const res = await call(r, caller, "POST", path, { provider });
					strictEqual(res.status, 409, `${provider} ${caller}`);
					strictEqual((res.body as { error: string }).error, "device_code_unsupported");
					ok(typeof (res.body as { message?: unknown }).message === "string");
				}
			}
			deepStrictEqual(r.svc.ops, []);
			const { deviceCode, browser } = m.methods.CHATGPT_LOGIN_METHODS;
			r.svc.prompt(MAC, "chatgpt-subscription", "select", [browser.label, deviceCode.label]);
			const refused = await call(r, "mac-headerless", "POST", "/api/accounts/login/answer", { dialogId: "d1", value: deviceCode.label });
			strictEqual(refused.status, 409);
			strictEqual((refused.body as { error: string }).error, "device_code_unsupported");
			deepStrictEqual(r.svc.ops, []);
			const taken = await call(r, "mac-headerless", "POST", "/api/accounts/login/answer", { dialogId: "d1", value: browser.label });
			strictEqual(taken.status, 200);
			deepStrictEqual(r.svc.ops, [{ op: "answer", args: [MAC, "d1", browser.label] }]);
			// A device-code label on another provider's select is just an answer.
			r.svc.prompt(MAC, "zgw-fake-oauth", "select", [deviceCode.label]);
			strictEqual((await call(r, "mac-headerless", "POST", "/api/accounts/login/answer", { dialogId: "d1", value: deviceCode.label })).status, 200);
		},
	},
	{
		name: "login: the Mac starts with provider and slotId, answers values or cancels, and cancels its own login",
		async run(m) {
			const r = await rig(m);
			const started = await call(r, "mac-headerless", "POST", "/api/accounts/login", { provider: "zgw-fake-oauth", slotId: "default" });
			deepStrictEqual([started.status, started.body], [200, { login: { provider: "zgw-fake-oauth", phase: "starting" } }]);
			deepStrictEqual(r.svc.ops[0], { op: "startLogin", args: ["zgw-fake-oauth", { surface: "mac", deviceId: null, slotId: "default" }] });
			await call(r, "mac-headerless", "POST", "/api/accounts/login", { provider: "zgw-fake-oauth" });
			deepStrictEqual(r.svc.ops[1], { op: "startLogin", args: ["zgw-fake-oauth", { surface: "mac", deviceId: null }] });
			r.svc.prompt(MAC, "zgw-fake-oauth", "input");
			const typed = await call(r, "mac-headerless", "POST", "/api/accounts/login/answer", { dialogId: "d1", value: "" });
			strictEqual(typed.status, 200);
			deepStrictEqual(r.svc.ops[2], { op: "answer", args: [MAC, "d1", ""] });
			await call(r, "mac-headerless", "POST", "/api/accounts/login/answer", { dialogId: "d1", cancelled: true });
			deepStrictEqual(r.svc.ops[3], { op: "answer", args: [MAC, "d1", { cancelled: true }] });
			const cancelled = await call(r, "mac-headerless", "POST", "/api/accounts/login/cancel");
			strictEqual(cancelled.status, 200);
			deepStrictEqual(r.svc.ops[4], { op: "cancelLogin", args: [MAC] });
			const view = await call(r, "mac-headerless", "GET", "/api/accounts/login");
			deepStrictEqual(view.body, { login: r.svc.view(MAC) });
			for (const bad of [{}, { provider: "" }, { provider: 7 }, { provider: "zgw-fake-oauth", slotId: 3 }]) {
				const res = await call(r, "mac-headerless", "POST", "/api/accounts/login", bad);
				deepStrictEqual([res.status, (res.body as { error: string }).error], [400, "invalid_request"]);
			}
			for (const bad of [{ value: "x" }, { dialogId: "d1" }, { dialogId: "d1", value: 5 }]) {
				strictEqual((await call(r, "mac-headerless", "POST", "/api/accounts/login/answer", bad)).status, 400);
			}
			strictEqual(r.svc.ops.length, 5);
		},
	},
	{
		name: "login: a phone starts only a provider with a phone-safe method; the Mac starts any provider that is not device-code-only",
		async run(m) {
			const r = await rig(m);
			for (const provider of ["zgw-fake-oauth", "openrouter"]) {
				const res = await call(r, "phone-tailscale", "POST", "/api/app/accounts/login", { provider });
				deepStrictEqual([res.status, (res.body as { error: string }).error], [409, "mac_only_method"]);
			}
			deepStrictEqual(r.svc.ops, []);
			for (const provider of ["zgw-fake-oauth", "openrouter", m.methods.CLAUDE_PROVIDER]) {
				strictEqual((await call(r, "mac-headerless", "POST", "/api/accounts/login", { provider })).status, 200);
			}
			strictEqual((await call(r, "phone-tailscale", "POST", "/api/app/accounts/login", { provider: m.methods.CHATGPT_PROVIDER })).status, 200);
			deepStrictEqual((r.svc.ops as Op[]).map((op) => op.args[0]), ["zgw-fake-oauth", "openrouter", m.methods.CLAUDE_PROVIDER, m.methods.CHATGPT_PROVIDER]);
		},
	},
	{
		name: "login: one more sign-in starts only for an account it is offered to, and only when the page asks for it with true",
		async run(m) {
			const r = await rig(m);
			const provider = m.methods.CHATGPT_PROVIDER;
			r.svc.offered.push(`${provider}/default`);
			for (const [caller, path, owner] of [["mac-headerless", "/api/accounts/login", MAC], ["phone-tailscale", "/api/app/accounts/login", PHONE]] as const) {
				r.svc.ops.length = 0;
				for (const body of [{ provider, slotId: "login-2", oneMore: true }, { provider, oneMore: true }, { provider: m.methods.CLAUDE_PROVIDER, slotId: "default", oneMore: true }]) {
					const res = await call(r, caller, "POST", path, body);
					deepStrictEqual([res.status, (res.body as { error: string }).error, r.svc.ops], [409, "sign_in_way_off", []], JSON.stringify(body));
				}
				strictEqual((await call(r, caller, "POST", path, { provider, slotId: "default", oneMore: true })).status, 200);
				deepStrictEqual(r.svc.ops, [{ op: "startLogin", args: [provider, { ...owner, slotId: "default", oneMore: true }] }]);
				for (const oneMore of [false, "true", 1]) {
					strictEqual((await call(r, caller, "POST", path, { provider, slotId: "login-2", oneMore })).status, 200);
					deepStrictEqual(r.svc.ops.at(-1), { op: "startLogin", args: [provider, { ...owner, slotId: "login-2" }] }, String(oneMore));
				}
			}
		},
	},
	{
		name: "phone: a phone-safe provider starts; a provider without a phone-safe method is mac_only_method; the phone never answers a select",
		async run(m) {
			const r = await rig(m);
			for (const provider of ["zgw-fake-oauth", "openrouter"]) {
				const res = await call(r, "phone-tailscale", "POST", "/api/app/accounts/login", { provider });
				deepStrictEqual([res.status, (res.body as { error: string }).error], [409, "mac_only_method"]);
				ok(typeof (res.body as { message?: unknown }).message === "string");
			}
			deepStrictEqual(r.svc.ops, []);
			for (const provider of [m.methods.CLAUDE_PROVIDER, m.methods.CHATGPT_PROVIDER]) {
				const res = await call(r, "phone-lan", "POST", "/api/app/accounts/login", { provider, slotId: "default" });
				strictEqual(res.status, 200);
				deepStrictEqual(r.svc.ops.at(-1), { op: "startLogin", args: [provider, { surface: "device", deviceId: devId, slotId: "default" }] });
			}
			r.svc.prompt(PHONE, "anthropic-subscription", "select", ["Some other method"]);
			const select = await call(r, "phone-tailscale", "POST", "/api/app/accounts/login/answer", { dialogId: "d1", value: "Some other method" });
			deepStrictEqual([select.status, (select.body as { error: string }).error], [409, "mac_only_method"]);
			r.svc.prompt(PHONE, "anthropic-subscription", "input");
			const typed = await call(r, "phone-tailscale", "POST", "/api/app/accounts/login/answer", { dialogId: "d1", value: SECRET_CODE });
			strictEqual(typed.status, 200);
			deepStrictEqual(r.svc.ops.at(-1), { op: "answer", args: [PHONE, "d1", SECRET_CODE] });
			const cancel = await call(r, "phone-tailscale", "POST", "/api/app/accounts/login/cancel");
			strictEqual(cancel.status, 200);
			deepStrictEqual(r.svc.ops.at(-1), { op: "cancelLogin", args: [PHONE] });
		},
	},
	{
		name: "phone: the gateway answers the method select with the phone-safe option, cancels a login without one, and waits while busy",
		async run(m) {
			const { CLAUDE_LOGIN_METHODS, CHATGPT_LOGIN_METHODS } = m.methods;
			const r = await rig(m);
			r.svc.prompt(PHONE, "anthropic-subscription", "select", [CLAUDE_LOGIN_METHODS.browser.label, CLAUDE_LOGIN_METHODS.copyCode.label]);
			const claude = await call(r, "phone-tailscale", "GET", "/api/app/accounts/login");
			deepStrictEqual(r.svc.ops, [{ op: "answer", args: [PHONE, "d1", CLAUDE_LOGIN_METHODS.copyCode.label] }]);
			deepStrictEqual(claude.body, { login: { provider: "anthropic-subscription", phase: "url" } });
			r.svc.prompt(PHONE, "chatgpt-subscription", "select", [CHATGPT_LOGIN_METHODS.browser.label, CHATGPT_LOGIN_METHODS.deviceCode.label]);
			await call(r, "phone-tailscale", "GET", "/api/app/accounts/login");
			deepStrictEqual(r.svc.ops.at(-1), { op: "answer", args: [PHONE, "d1", CHATGPT_LOGIN_METHODS.browser.label] });
			r.svc.prompt(PHONE, "anthropic-subscription", "select", [CLAUDE_LOGIN_METHODS.browser.label]);
			await call(r, "phone-tailscale", "GET", "/api/app/accounts/login");
			deepStrictEqual(r.svc.ops.at(-1), { op: "cancelLogin", args: [PHONE] });
			const count = r.svc.ops.length;
			r.svc.prompt(PHONE, "anthropic-subscription", "input");
			const typed = await call(r, "phone-tailscale", "GET", "/api/app/accounts/login");
			strictEqual(r.svc.ops.length, count);
			strictEqual((typed.body as { login: View }).login.prompt?.method, "input");
			r.svc.prompt(PHONE, "anthropic-subscription", "select", [CLAUDE_LOGIN_METHODS.copyCode.label]);
			r.busy = "update";
			await call(r, "phone-tailscale", "GET", "/api/app/accounts/login");
			strictEqual(r.svc.ops.length, count);
			r.busy = null;
			// Bug 835: the login goes on while the update helper is asked, so the prompt of before is not answered.
			r.asking = () => r.svc.prompt(PHONE, "anthropic-subscription", "input");
			strictEqual(((await call(r, "phone-tailscale", "GET", "/api/app/accounts/login")).body as { login: View }).login.prompt?.method, "input");
			r.asking = undefined;
			strictEqual(r.svc.ops.length, count);
			r.svc.prompt(PHONE, "anthropic-subscription", "select", [CLAUDE_LOGIN_METHODS.copyCode.label]);
			// A stale select (prompt_gone) leaves the view as the service has it.
			r.svc.answer = async () => { throw new m.types.AccountsError("prompt_gone", 409); };
			const gone = await call(r, "phone-tailscale", "GET", "/api/app/accounts/login");
			strictEqual(gone.status, 200);
			strictEqual((gone.body as { login: View }).login.prompt?.method, "select");
			r.svc.answer = async () => { throw new m.types.AccountsError("engine_error", 502); };
			strictEqual((await call(r, "phone-tailscale", "GET", "/api/app/accounts/login")).status, 502);
			// The phone's start answers the select in the same request when it is already there.
			const late = await rig(m);
			late.svc.startLogin = async (provider: string, options: Owner & { slotId?: string }) => {
				late.svc.prompt(options, provider, "select", [CLAUDE_LOGIN_METHODS.copyCode.label]);
				return late.svc.view(options)!;
			};
			const started = await call(late, "phone-tailscale", "POST", "/api/app/accounts/login", { provider: "anthropic-subscription" });
			deepStrictEqual(late.svc.ops, [{ op: "answer", args: [PHONE, "d1", CLAUDE_LOGIN_METHODS.copyCode.label] }]);
			deepStrictEqual(started.body, { login: { provider: "anthropic-subscription", phase: "url" } });
		},
	},
	{
		name: "phone: an extra phone method table (tests' fake provider) is used for start and select",
		async run(m) {
			const r = await rig(m, { phoneMethods: { "zgw-fake-oauth": ["Paste code login (headless)"] } });
			strictEqual((await call(r, "phone-tailscale", "POST", "/api/app/accounts/login", { provider: "zgw-fake-oauth" })).status, 200);
			strictEqual((await call(r, "phone-tailscale", "POST", "/api/app/accounts/login", { provider: m.methods.CLAUDE_PROVIDER })).status, 409);
			r.svc.prompt(PHONE, "zgw-fake-oauth", "select", ["Browser login (default)", "Paste code login (headless)"]);
			await call(r, "phone-tailscale", "GET", "/api/app/accounts/login");
			deepStrictEqual(r.svc.ops.at(-1), { op: "answer", args: [PHONE, "d1", "Paste code login (headless)"] });
			deepStrictEqual(m.api.PHONE_METHODS, {
				[m.methods.CLAUDE_PROVIDER]: [m.methods.CLAUDE_LOGIN_METHODS.copyCode.label],
				[m.methods.CHATGPT_PROVIDER]: [m.methods.CHATGPT_LOGIN_METHODS.browser.label],
			});
		},
	},
	{
		name: "link: a phone key needs Tailscale or an https domain; the Mac key route has no link rule; only keyHint comes back",
		async run(m) {
			const r = await rig(m);
			const cases: [unknown, number][] = [
				[TAILSCALE, 200], [{ choice: "domain", url: "https://gw.example.net" }, 200], [{ choice: "domain", url: "http://gw.example.net" }, 409],
				[LAN, 409], [null, 409], ["invalid", 409], [{ choice: "lan", url: "https://192.0.2.10" }, 409],
			];
			for (const [access, want] of cases) {
				const { req } = callerRequest(r, "phone-tailscale", "POST", "/api/app/accounts/key", { provider: "zgw-fake-key", key: SECRET_KEY });
				r.access = access;
				const res = await r.api.handle(req, new URL(req.url), false);
				const text = await res!.text();
				strictEqual(res!.status, want, JSON.stringify(access));
				ok(secretFree(text));
				if (want === 409) strictEqual(JSON.parse(text).error, "key_needs_secure_link");
				else deepStrictEqual(JSON.parse(text), { ok: true, keyHint: "a91" });
			}
			deepStrictEqual(r.svc.ops.map((op) => op.args), [[PHONE, "zgw-fake-key", "<the key>", undefined], [PHONE, "zgw-fake-key", "<the key>", undefined]]);
			const listing = await call(r, "phone-lan", "GET", "/api/app/accounts");
			strictEqual((listing.body as { keyAllowed: boolean }).keyAllowed, false);
			strictEqual((await call(r, "phone-tailscale", "GET", "/api/app/accounts")).body !== null, true);
			strictEqual(((await call(r, "phone-tailscale", "GET", "/api/app/accounts")).body as { keyAllowed: boolean }).keyAllowed, true);
			r.access = LAN;
			const mac = await r.api.handle(new Request(`${ORIGIN}/api/accounts/key`, { method: "POST", headers: { host: HOST }, body: JSON.stringify({ provider: "zgw-fake-key", key: SECRET_KEY, region: "eu" }) }), new URL(`${ORIGIN}/api/accounts/key`), true);
			deepStrictEqual(await mac!.json(), { ok: true, keyHint: "a91" });
			deepStrictEqual(r.svc.ops.at(-1)?.args, [MAC, "zgw-fake-key", "<the key>", "eu"]);
			for (const bad of [{ provider: "zgw-fake-key" }, { provider: "zgw-fake-key", key: "" }, { key: SECRET_KEY }, { provider: "zgw-fake-key", key: SECRET_KEY, region: 1 }]) {
				const res = await call(r, "mac-headerless", "POST", "/api/accounts/key", bad);
				strictEqual(res.status, 400);
				ok(secretFree(res.text));
			}
		},
	},
	{
		name: "listing: providers carry device-code and phone flags and account rows for configured OAuth providers only; busy refuses",
		async run(m) {
			const r = await rig(m);
			r.svc.prompt(MAC, "zgw-fake-oauth", "input");
			const mac = await call(r, "mac-headerless", "GET", "/api/accounts");
			strictEqual(mac.status, 200);
			deepStrictEqual(mac.body, {
				providers: [
					{ ...PROVIDERS[0], deviceCodeOnly: false, accounts: CLAUDE_ROWS },
					{ ...PROVIDERS[1], deviceCodeOnly: false, accounts: [] },
					{ ...PROVIDERS[2], deviceCodeOnly: false, accounts: [] },
					{ ...PROVIDERS[3], deviceCodeOnly: true, accounts: [] },
				],
				login: r.svc.view(MAC),
			});
			deepStrictEqual(r.svc.ops.map((op) => `${op.op}:${op.args[0] ?? ""}`), ["providers:", "accounts:anthropic-subscription"]);
			const phone = await call(r, "phone-tailscale", "GET", "/api/app/accounts");
			deepStrictEqual((phone.body as { providers: { id: string; phoneSignIn: boolean }[] }).providers.map((row) => [row.id, row.phoneSignIn]),
				[["anthropic-subscription", true], ["chatgpt-subscription", true], ["zgw-fake-key", false], ["github-copilot", false]]);
			// Improvements 903 and 913: the phone gets the same rows, with the gateway's answer to whether an account can be tested and removed.
			deepStrictEqual((phone.body as { providers: { accounts: unknown[] }[] }).providers.map((row) => row.accounts), [CLAUDE_ROWS, [], [], []]);
			deepStrictEqual(Object.keys(phone.body as object).sort(), ["keyAllowed", "login", "providers"]);
			strictEqual((phone.body as { login: unknown }).login, null);
			const before = r.svc.ops.length;
			r.busy = "maintenance";
			for (const [caller, path] of [["mac-headerless", "/api/accounts"], ["phone-tailscale", "/api/app/accounts"]] as const) {
				const res = await call(r, caller, "GET", path);
				deepStrictEqual([res.status, (res.body as { error: string; message: string }).error, (res.body as { message: string }).message], [409, "accounts_busy", "maintenance"]);
			}
			strictEqual(r.svc.ops.length, before);
		},
	},
	{
		name: "listing: an account test keeps only outcome fields; the engine's diagnostics stay out",
		async run(m) {
			const r = await rig(m);
			const res = await call(r, "mac-headerless", "POST", "/api/accounts/test", { provider: "anthropic-subscription", name: "default" });
			deepStrictEqual(res.body, { ok: true, check: { model: "claude-x", outcome: "ok", reason: "fine", status: 200, at: 1 } });
			r.svc.test = async () => ({ model: "m", outcome: "failed", at: 2 }) as never;
			deepStrictEqual((await call(r, "mac-headerless", "POST", "/api/accounts/test", { provider: "anthropic-subscription", name: "default" })).body, { ok: true, check: { model: "m", outcome: "failed", at: 2 } });
			r.svc.test = async () => undefined as never;
			deepStrictEqual((await call(r, "mac-headerless", "POST", "/api/accounts/test", { provider: "anthropic-subscription", name: "default" })).body, { ok: true, check: null });
		},
	},
	{
		name: "writes: logout, pin, remove, reset, order and test reach the service with the Mac owner and exact fields",
		async run(m) {
			const r = await rig(m);
			const send = (path: string, body: unknown) => call(r, "mac-headerless", "POST", `/api/accounts/${path}`, body);
			deepStrictEqual((await send("logout", { provider: "p1" })).body, { ok: true });
			deepStrictEqual((await send("logout", { provider: "p1", slotId: "s1" })).body, { ok: true });
			deepStrictEqual((await send("pin", { provider: "p1", name: "a" })).body, { ok: true });
			deepStrictEqual((await send("pin", { provider: "p1", name: null })).body, { ok: true });
			deepStrictEqual((await send("remove", { provider: "p1", name: "a" })).body, { ok: true });
			deepStrictEqual((await send("reset", { provider: "p1", name: "b" })).body, { ok: true });
			deepStrictEqual((await send("order", { provider: "p1", names: ["b", "a"] })).body, { ok: true });
			deepStrictEqual((await send("order", { provider: "p1", names: null })).body, { ok: true });
			deepStrictEqual((await send("test", { provider: "p1", name: "c" })).body, { ok: true, check: { model: "claude-x", outcome: "ok", reason: "fine", status: 200, at: 1 } });
			deepStrictEqual(r.svc.ops, [
				{ op: "logout", args: [MAC, "p1", undefined] }, { op: "logout", args: [MAC, "p1", "s1"] },
				{ op: "pin", args: [MAC, "p1", "a"] }, { op: "pin", args: [MAC, "p1", null] },
				{ op: "remove", args: [MAC, "p1", "a"] }, { op: "reset", args: [MAC, "p1", "b"] },
				{ op: "order", args: [MAC, "p1", ["b", "a"]] }, { op: "order", args: [MAC, "p1", null] },
				{ op: "test", args: [MAC, "p1", "c"] },
			]);
			for (const [path, body] of [["pin", { provider: "p1" }], ["remove", { provider: "p1" }], ["reset", { name: "a" }], ["order", { provider: "p1", names: ["a", 2] }],
				["order", { provider: "p1", names: "a" }], ["order", { provider: "p1" }], ["test", { provider: "p1", name: "" }], ["logout", {}]] as const) {
				deepStrictEqual([(await send(path, body)).status, path], [400, path]);
			}
			strictEqual(r.svc.ops.length, 9);
			const listing = await call(r, "mac-headerless", "GET", "/api/accounts");
			deepStrictEqual(Object.keys(listing.body as object).sort(), ["login", "providers"]);
			strictEqual((listing.body as { providers: object[] }).providers.every((row) => !("phoneSignIn" in row)), true);
			const started = await call(r, "mac-headerless", "POST", "/api/accounts/login", { provider: "zgw-fake-oauth" });
			deepStrictEqual([started.status, started.body], [200, { login: { provider: "zgw-fake-oauth", phase: "starting" } }]);
			r.svc.prompt(MAC, "zgw-fake-oauth", "input");
			deepStrictEqual((await call(r, "mac-headerless", "GET", "/api/accounts/login")).body, { login: r.svc.view(MAC) });
			strictEqual((await call(r, "mac-headerless", "POST", "/api/accounts/login/answer", { dialogId: "d1", value: "x" })).status, 200);
			deepStrictEqual((await call(r, "mac-headerless", "POST", "/api/accounts/login/cancel")).body, { login: r.svc.view(MAC) });
			deepStrictEqual((await call(r, "mac-headerless", "POST", "/api/accounts/key", { provider: "k", key: SECRET_KEY })).body, { ok: true, keyHint: "a91" });
		},
	},
	{
		// Work 47ca2c5d: the page keeps nothing of its own, so the gateway's login view holds what the Mac's page did with the login.
		name: "writes: the Mac's page marks its sign-in address opened and the end seen and gets the view back; nothing else does",
		async run(m) {
			const r = await rig(m);
			r.svc.prompt(MAC, "zgw-fake-oauth", "input");
			r.svc.prompt(PHONE, "anthropic-subscription", "input");
			const untouched = r.svc.view(PHONE);
			const opened = await call(r, "mac-headerless", "POST", "/api/accounts/login/opened");
			deepStrictEqual([opened.status, opened.body, r.svc.view(MAC)?.opened], [200, { login: r.svc.view(MAC) }, true]);
			const seen = await call(r, "mac-loopback", "POST", "/api/accounts/login/seen", {});
			deepStrictEqual([seen.status, seen.body, r.svc.view(MAC)?.seen], [200, { login: r.svc.view(MAC) }, true]);
			deepStrictEqual(r.svc.ops, [{ op: "markOpened", args: [MAC] }, { op: "markSeen", args: [MAC] }]);
			// A read is no mark, a front host is refused, and the phone has neither route: its own login stays as it was.
			for (const mark of ["opened", "seen"]) {
				strictEqual((await call(r, "mac-headerless", "GET", `/api/accounts/login/${mark}`)).status, 405, mark);
				strictEqual((await call(r, "front-host", "POST", `/api/accounts/login/${mark}`)).status, 403, mark);
				strictEqual((await call(r, "phone-tailscale", "POST", `/api/app/accounts/login/${mark}`)).status, 404, mark);
			}
			deepStrictEqual([r.svc.ops.length, r.svc.view(PHONE)], [2, untouched]);
		},
	},
	{
		// Work d682191c: the phone pins and unpins through the same route as the Mac, as its own device; the other account writes stay on the Mac.
		name: "writes: a phone pins and unpins with its device owner and exact fields; its other writes stay refused",
		async run(m) {
			const r = await rig(m);
			const send = (path: string, body: unknown) => call(r, "phone-lan", "POST", `/api/app/accounts/${path}`, body);
			deepStrictEqual([(await send("pin", { provider: "p1", name: "a" })).body, (await send("pin", { provider: "p1", name: null })).body], [{ ok: true }, { ok: true }]);
			deepStrictEqual(r.svc.ops, [{ op: "pin", args: [PHONE, "p1", "a"] }, { op: "pin", args: [PHONE, "p1", null] }]);
			for (const body of [{ provider: "p1" }, { provider: "p1", name: "" }, { provider: "p1", name: 3 }, { name: "a" }]) {
				strictEqual((await send("pin", body)).status, 400, JSON.stringify(body));
			}
			for (const path of ["order", "reset", "logout"]) strictEqual((await send(path, { provider: "p1", name: "a" })).status, 404, path);
			strictEqual(r.svc.ops.length, 2);
			r.svc.pin = async () => { throw new m.types.AccountsError("engine_error", 502, "account_pin: Provider account not found: nobody"); };
			const refused = await send("pin", { provider: "p1", name: "nobody" });
			deepStrictEqual([refused.status, refused.body], [502, { ok: false, error: "engine_error", message: "account_pin: Provider account not found: nobody" }]);
		},
	},
	{
		// Improvement 903: the phone tests through the same route as the Mac, as its own device, and gets the same trimmed outcome.
		name: "writes: a phone tests one account with its device owner and exact fields, and the engine's own words stay out of the answer",
		async run(m) {
			const r = await rig(m);
			const send = (caller: Caller, body: unknown) => call(r, caller, "POST", "/api/app/accounts/test", body);
			const tested = await send("phone-lan", { provider: "p1", name: "a" });
			deepStrictEqual([tested.status, tested.body], [200, { ok: true, check: { model: "claude-x", outcome: "ok", reason: "fine", status: 200, at: 1 } }]);
			deepStrictEqual(r.svc.ops, [{ op: "test", args: [PHONE, "p1", "a"] }]);
			for (const body of [{ provider: "p1" }, { provider: "p1", name: null }, { provider: "p1", name: "" }, { name: "a" }]) {
				strictEqual((await send("phone-tailscale", body)).status, 400, JSON.stringify(body));
			}
			strictEqual((await send("unapproved-device", { provider: "p1", name: "a" })).status, 401);
			strictEqual(r.svc.ops.length, 1);
			r.svc.test = async () => { throw new m.types.AccountsError("test_unsupported", 409); };
			const refused = await send("phone-lan", { provider: "p1", name: "b" });
			deepStrictEqual([refused.status, refused.body], [409, { ok: false, error: "test_unsupported" }]);
		},
	},
	{
		// Improvement 913: the phone removes through the same route as the Mac, as its own device; a phone nobody approved and the remote web do not.
		name: "writes: a phone removes one account with its device owner and exact fields, and hears why the engine refused",
		async run(m) {
			const r = await rig(m);
			const send = (caller: Caller, body: unknown, base = "/api/app/accounts") => call(r, caller, "POST", `${base}/remove`, body);
			const removed = await send("phone-lan", { provider: "p1", name: "a" });
			deepStrictEqual([removed.status, removed.body], [200, { ok: true }]);
			deepStrictEqual(r.svc.ops, [{ op: "remove", args: [PHONE, "p1", "a"] }]);
			for (const body of [{ provider: "p1" }, { provider: "p1", name: null }, { provider: "p1", name: "" }, { name: "a" }]) {
				strictEqual((await send("phone-tailscale", body)).status, 400, JSON.stringify(body));
			}
			strictEqual((await send("unapproved-device", { provider: "p1", name: "a" })).status, 401);
			strictEqual((await send("front-host", { provider: "p1", name: "a" })).status, 404);
			strictEqual((await send("front-host", { provider: "p1", name: "a" }, "/api/accounts")).status, 403);
			strictEqual(r.svc.ops.length, 1);
			r.svc.remove = async () => { throw new m.types.AccountsError("engine_error", 502, "account_remove: Provider account not found: a"); };
			const refused = await send("phone-lan", { provider: "p1", name: "a" });
			deepStrictEqual([refused.status, refused.body], [502, { ok: false, error: "engine_error", message: "account_remove: Provider account not found: a" }]);
		},
	},
	{
		// Improvement 903: the phone's route table is watched as a whole, so opening one more route cannot loosen the others.
		name: "writes: the phone's other routes keep their limits: its own listing, only phone-safe sign-ins, and a key only on a secure link",
		async run(m) {
			const r = await rig(m);
			deepStrictEqual(Object.keys((await call(r, "phone-lan", "GET", "/api/app/accounts")).body as object).sort(), ["keyAllowed", "login", "providers"]);
			const read = r.svc.ops.length;
			const send = (caller: Caller, path: string, body: unknown) => call(r, caller, "POST", `/api/app/accounts/${path}`, body);
			const macOnly = await send("phone-lan", "login", { provider: "zgw-fake-oauth" });
			deepStrictEqual([macOnly.status, (macOnly.body as { error: string }).error], [409, "mac_only_method"]);
			const onLan = await send("phone-lan", "key", { provider: "zgw-fake-key", key: SECRET_KEY });
			deepStrictEqual([onLan.status, (onLan.body as { error: string }).error], [409, "key_needs_secure_link"]);
			strictEqual(r.svc.ops.length, read);
			const secure = await send("phone-tailscale", "key", { provider: "zgw-fake-key", key: SECRET_KEY });
			deepStrictEqual([secure.status, secure.body], [200, { ok: true, keyHint: "a91" }]);
		},
	},
	{
		// Follow-up 20 (C3, operator decision R): /api/health is a background read, so it never opens the accounts session; it answers the
		// last known status. Only the explicit status route reads, and it re-reads a stale status once.
		name: "status: health answers the last known status and never starts a read; the status route re-reads a stale status once, never while busy or before the engine is ready",
		async run(m) {
			deepStrictEqual(m.health.accountsHealth(null), { ready: false, needsAttention: false });
			deepStrictEqual(m.health.accountsHealth({ ready: true, providers: [{ state: "ok" }] }), { ready: true, needsAttention: false });
			deepStrictEqual(m.health.accountsHealth({ ready: false, providers: [{ state: "none" }, { state: "needs_attention" }] }), { ready: false, needsAttention: true });
			const r = await rig(m);
			r.ready = false;
			deepStrictEqual(r.api.health(), { ready: false, needsAttention: false });
			strictEqual(r.svc.statusReads, 0);
			const notReady = await call(r, "mac-headerless", "GET", "/api/accounts/status");
			deepStrictEqual([notReady.status, (notReady.body as { error: string }).error], [503, "engine_not_ready"]);
			r.ready = true;
			r.busy = "maintenance";
			r.api.health();
			strictEqual(r.svc.statusReads, 0);
			const busy = await call(r, "mac-headerless", "GET", "/api/accounts/status");
			deepStrictEqual([busy.status, (busy.body as { error: string }).error], [409, "accounts_busy"]);
			r.busy = null;
			deepStrictEqual(r.api.health(), { ready: false, needsAttention: false });
			await new Promise<void>((resolve) => setImmediate(resolve));
			strictEqual(r.svc.statusReads, 0, "a stale status with the engine ready starts no read from health");
			await call(r, "mac-headerless", "GET", "/api/accounts/status");
			strictEqual(r.svc.statusReads, 1);
			deepStrictEqual(r.api.health(), { ready: true, needsAttention: true });
			r.busy = "update";
			strictEqual((await call(r, "phone-tailscale", "GET", "/api/accounts/status")).status, 200);
			strictEqual(r.svc.statusReads, 1);
			r.busy = null;
			r.api.invalidate();
			r.svc.statusResult = { ready: true, unsupported: false, providers: [{ id: "a", name: "A", state: "ok" }] };
			deepStrictEqual(r.api.health(), { ready: true, needsAttention: true });
			strictEqual(r.svc.statusReads, 1);
			await call(r, "mac-headerless", "GET", "/api/accounts/status");
			strictEqual(r.svc.statusReads, 2);
			deepStrictEqual(r.api.health(), { ready: true, needsAttention: false });
			await call(r, "mac-headerless", "GET", "/api/accounts/status");
			strictEqual(r.svc.statusReads, 2, "a fresh status is not read again");
			r.api.invalidate();
			r.svc.statusFail = new m.types.AccountsError("engine_error", 502, "engine went away");
			const failed = await call(r, "mac-headerless", "GET", "/api/accounts/status");
			deepStrictEqual([failed.status, failed.body], [502, { ok: false, error: "engine_error", message: "engine went away" }]);
			strictEqual(r.svc.statusReads, 3);
			deepStrictEqual(r.logs, ["accounts status read failed: engine went away"]);
			deepStrictEqual(r.api.health(), { ready: true, needsAttention: false }, "a failed read keeps the last known status");
			strictEqual(r.svc.statusReads, 3);
			r.svc.statusFail = null;
			await call(r, "mac-headerless", "GET", "/api/accounts/status");
			strictEqual(r.svc.statusReads, 4);
		},
	},
	{
		name: "status: a status read elsewhere (the hub on an open session, an account change) is what health answers next, without a read here (follow-up 20)",
		async run(m) {
			const r = await rig(m);
			r.api.note({ ready: false, unsupported: false, providers: [{ id: "a", name: "A", state: "needs_attention" }] });
			deepStrictEqual(r.api.health(), { ready: false, needsAttention: true });
			r.api.note({ ready: true, unsupported: false, providers: [{ id: "a", name: "A", state: "ok" }] });
			deepStrictEqual(r.api.health(), { ready: true, needsAttention: false });
			strictEqual(r.svc.statusReads, 0);
			// A noted status does not make the cache fresh: the status route still reads the engine once.
			await call(r, "mac-headerless", "GET", "/api/accounts/status");
			strictEqual(r.svc.statusReads, 1);
			deepStrictEqual(r.api.health(), { ready: true, needsAttention: true });
		},
	},
	{
		name: "status: concurrent reads share one engine read",
		async run(m) {
			const r = await rig(m);
			const [a, b] = await Promise.all([call(r, "mac-headerless", "GET", "/api/accounts/status"), call(r, "front-host", "GET", "/api/accounts/status")]);
			deepStrictEqual([a.status, b.status, r.svc.statusReads], [200, 200, 1]);
			const unsupported = await rig(m);
			unsupported.svc.statusResult = { ready: false, unsupported: true, providers: [] };
			deepStrictEqual((await call(unsupported, "front-host", "GET", "/api/accounts/status")).body, { ready: false, unsupported: true, providers: [] });
		},
	},
	{
		name: "body: every POST body is read once; bad JSON and non-object bodies are 400 invalid_json and reach nothing",
		async run(m) {
			const r = await rig(m);
			for (const raw of ["{", "[]", "null", "\"text\"", "7"]) {
				const req = new Request(`${ORIGIN}/api/accounts/login`, { method: "POST", headers: { host: HOST }, body: raw });
				const res = await r.api.handle(req, new URL(req.url), true);
				deepStrictEqual([res!.status, (await res!.json() as { error: string }).error], [400, "invalid_json"]);
				strictEqual(req.bodyUsed, true);
			}
			deepStrictEqual(r.svc.ops, []);
			const empty = new Request(`${ORIGIN}/api/accounts/login/cancel`, { method: "POST", headers: { host: HOST } });
			strictEqual((await r.api.handle(empty, new URL(empty.url), true))!.status, 200);
			const once = new Request(`${ORIGIN}/api/accounts/key`, { method: "POST", headers: { host: HOST }, body: JSON.stringify({ provider: "zgw-fake-key", key: SECRET_KEY }) });
			let reads = 0;
			const text = once.text.bind(once);
			Object.defineProperty(once, "text", { value: () => { reads += 1; return text(); } });
			Object.defineProperty(once, "json", { value: () => { reads += 1; return text().then((value) => JSON.parse(value)); } });
			strictEqual((await r.api.handle(once, new URL(once.url), true))!.status, 200);
			strictEqual(reads, 1);
		},
	},
	{
		name: "body: required, optional and list fields are checked and named in the 400 answer; valid values pass through unchanged",
		async run(m) {
			const r = await rig(m);
			const send = (path: string, body: unknown) => call(r, "mac-headerless", "POST", `/api/accounts/${path}`, body);
			const refused = async (path: string, body: unknown, field: string) => {
				const res = await send(path, body);
				deepStrictEqual([res.status, res.body], [400, { ok: false, error: "invalid_request", message: field }], `${path} ${JSON.stringify(body)}`);
			};
			await refused("login", {}, "provider");
			await refused("login", { provider: "" }, "provider");
			await refused("login", { provider: 1 }, "provider");
			await refused("login", { provider: "p", slotId: "" }, "slotId");
			await refused("login", { provider: "p", slotId: null }, "slotId");
			await refused("order", { provider: "p" }, "names");
			await refused("order", { provider: "p", names: "a" }, "names");
			await refused("order", { provider: "p", names: [""] }, "names");
			await refused("order", { provider: "p", names: ["a", 3] }, "names");
			await refused("pin", { provider: "p", name: "" }, "name");
			await refused("key", { provider: "p", key: SECRET_KEY, region: "" }, "region");
			deepStrictEqual(r.svc.ops, []);
			await send("login", { provider: "p", slotId: "s" });
			await send("order", { provider: "p", names: ["b", "a"] });
			await send("order", { provider: "p", names: null });
			await send("pin", { provider: "p", name: null });
			await send("key", { provider: "p", key: SECRET_KEY, region: "eu" });
			await send("key", { provider: "p", key: SECRET_KEY });
			deepStrictEqual((r.svc.ops as Op[]).map((op) => op.args.slice(1)), [
				[{ surface: "mac", deviceId: null, slotId: "s" }], ["p", ["b", "a"]], ["p", null], ["p", null], ["p", "<the key>", "eu"], ["p", "<the key>", undefined],
			]);
		},
	},
	{
		name: "reply: errors carry the code, the sanitized detail when there is one, and no-store; other failures are not swallowed",
		async run(m) {
			const r = await rig(m);
			r.svc.pin = async () => { throw new m.types.AccountsError("login_in_progress", 409); };
			const busy = await call(r, "mac-headerless", "POST", "/api/accounts/pin", { provider: "p", name: "a" });
			deepStrictEqual([busy.status, busy.body, busy.noStore], [409, { ok: false, error: "login_in_progress" }, true]);
			r.svc.setApiKey = async () => { throw new m.types.AccountsError("key_rejected", 400); };
			const rejected = await call(r, "mac-headerless", "POST", "/api/accounts/key", { provider: "p", key: SECRET_KEY });
			deepStrictEqual([rejected.status, rejected.body], [400, { ok: false, error: "key_rejected" }]);
			r.svc.logout = async () => { throw new m.types.AccountsError("engine_error", 502, "engine said no"); };
			const detailed = await call(r, "mac-headerless", "POST", "/api/accounts/logout", { provider: "p" });
			deepStrictEqual([detailed.status, detailed.body, detailed.noStore], [502, { ok: false, error: "engine_error", message: "engine said no" }, true]);
			r.svc.remove = async () => { throw new TypeError("boom"); };
			let thrown: unknown;
			try { await call(r, "mac-headerless", "POST", "/api/accounts/remove", { provider: "p", name: "a" }); } catch (error) { thrown = error; }
			ok(thrown instanceof TypeError);
			const ok200 = await call(r, "mac-headerless", "POST", "/api/accounts/reset", { provider: "p", name: "a" });
			deepStrictEqual([ok200.status, ok200.body, ok200.noStore], [200, { ok: true }, true]);
		},
	},
];
