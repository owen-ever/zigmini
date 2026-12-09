// Web onboarding todo 1: the engine auth RPC through the real bridge and the pinned engine, with the fake sign-in providers of
// test/fixtures/fake-oauth-provider.ts (plan web-onboarding-login, facts 1, 2, 3 and 5; fact 4 is evidence only, see
// .omo/evidence/web-onboarding-login/task-1-web-onboarding-login.md). The accounts session runs on a gateway-shaped bridge
// link (x-zgw-connection-id), the only kind of link that retains dialogs (host/omo-bridge/bridge.ts:644-658).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { nativeMaintenanceBlocker } from "../../src/maintenance.ts";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { CHATGPT_PROVIDER, CHATGPT_ROUTES, CLAUDE_PROVIDER, DEVICE_CODE_ONLY_PROVIDERS } from "../../src/accounts/engine-methods.ts";
import {
	FAKE_BROWSER_PASTE_MESSAGE, FAKE_CODE, FAKE_KEY, FAKE_KEY_PROVIDER, FAKE_LOGIN_METHOD_PROMPT, FAKE_OAUTH_PROVIDER,
	FAKE_PASTE_CODE_MESSAGE, FAKE_PROGRESS, FAKE_REDIRECT_URI,
} from "../fixtures/fake-oauth-provider.ts";
import { type Harness, startHarness, within } from "./harness.ts";

const MANUAL = FAKE_LOGIN_METHOD_PROMPT.options[1].label;
const BROWSER = FAKE_LOGIN_METHOD_PROMPT.options[0].label;
const SECRET = new RegExp(`${FAKE_KEY}|${FAKE_CODE}|zgw-fake-access-|zgw-fake-refresh-`);
const INHERITED = "zgw-inherited-credential";

let h: Harness;
let gw: OmoClient;
let accounts = "";
let main = "";
let mainPath = "";
const gwEvents: OmoEvent[] = [];
const waiters: { pred: (e: OmoEvent) => boolean; resolve: (e: OmoEvent) => void }[] = [];

function gatewayEvent(label: string, pred: (e: OmoEvent) => boolean, from: number): Promise<OmoEvent> {
	const hit = gwEvents.slice(from).find(pred);
	if (hit) return Promise.resolve(hit);
	return within(new Promise<OmoEvent>((resolve) => { waiters.push({ pred: (e) => gwEvents.indexOf(e) >= from && pred(e), resolve }); }), label, 20_000);
}

const answer = (id: unknown, value: string) => gw.command("extension_ui_response", { uiRequestId: id, sessionId: accounts, value });
const dialog = (label: string, from: number, seen: readonly unknown[]) => gatewayEvent(label, (e) =>
	e.type === "extension_ui_request" && e.sessionId === accounts && (e.method === "select" || e.method === "input") && !seen.includes(e.id), from);
const loginEnd = (provider: string, from: number) => gatewayEvent(`${provider} login end`, (e) => e.type === "auth_login_end" && e.provider === provider, from);
const providerAccounts = async () => (await gw.command<{ accounts: { name: string }[] }>("get_provider_accounts", { sessionId: accounts, provider: FAKE_OAUTH_PROVIDER })).accounts;

function files(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir).flatMap((name) => statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]);
}

beforeAll(async () => {
	h = await startHarness({ fakeAuth: true, inheritedEnv: { ...process.env, OPENAI_API_KEY: INHERITED, CLAUDE_CODE_OAUTH_TOKEN_2: INHERITED } });
	const ready = Promise.withResolvers<void>();
	gw = new OmoClient(h.url, h.token, {
		onEvent: (e) => {
			gwEvents.push(e);
			for (const w of [...waiters]) if (w.pred(e)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(e); }
		},
		onStatus: (status, detail) => { if (status === "ready") ready.resolve(); else if (detail) ready.reject(new Error(detail)); },
	}, crypto.randomUUID());
	gw.start();
	await within(ready.promise, "gateway-shaped link ready", 20_000);
	await gw.resumeUi();
	const accountsDir = join(h.home, "run", "accounts");
	mkdirSync(accountsDir, { recursive: true });
	accounts = (await gw.command<{ sessionId: string }>("open_session", { cwd: accountsDir, sessionPath: join(accountsDir, "session.jsonl") })).sessionId;
	mainPath = join(h.sessionDir, "main.jsonl");
	main = (await h.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: mainPath, cwd: h.workDir, kind: "interactive", context: { zgw_conv: "conv-main" },
	})).sessionId;
}, 180_000);

afterAll(async () => {
	gw?.stop();
	await h?.stop();
}, 180_000);

test("fact 1: an accounts session opened without zgw_conv is not main, the hub drops its frames, native maintenance refuses it while open", async () => {
	const listed = await h.omo.command<{ sessions: { sessionId: string; context?: Record<string, unknown> }[] }>("list_sessions", { include_all: true, include_workers: true });
	const row = (id: string) => listed.sessions.find((session) => session.sessionId === id);
	expect(row(accounts)?.context?.zgw_role).toBeUndefined();
	expect(row(accounts)?.context?.zgw_conv).toBeUndefined();
	expect(row(main)?.context).toMatchObject({ zgw_conv: "conv-main", zgw_role: "main" });

	const from = gwEvents.length;
	await gw.command("login_start", { sessionId: accounts, provider: FAKE_OAUTH_PROVIDER });
	await dialog("fact 1 select", from, []);
	await gw.command("login_cancel", { sessionId: accounts, provider: FAKE_OAUTH_PROVIDER });
	await loginEnd(FAKE_OAUTH_PROVIDER, from);
	const frames = gwEvents.slice(from).filter((e) => e.sessionId === accounts);
	expect(frames.map((e) => e.type)).toEqual(expect.arrayContaining(["auth_login_url", "auth_login_progress", "extension_ui_request", "auth_login_end"]));

	const store = new Store(join(h.home, "hub-drop"));
	const emitted: unknown[] = [];
	try {
		const hub = new Hub(store, new DialogGate(60_000), { name: "unused", transcribe: async () => "" },
			{ cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "read-only", sttLanguage: "ko" }, (event) => { emitted.push(event); });
		const before = emitted.length;
		for (const frame of frames) await hub.onEvent(frame);
		expect(emitted.length).toBe(before);
		expect(hub.ownsSession(accounts)).toBe(false);
	} finally { store.close(); }

	expect(await nativeMaintenanceBlocker((type, params) => h.omo.command(type, params), new Map([[main, mainPath]]), AbortSignal.timeout(20_000)))
		.toBe("native_owner_unverified");
}, 60_000);

test("fact 2: get_auth_providers lists Claude, ChatGPT, the fake providers and the device-code providers, none configured from the environment", async () => {
	const rows = (await gw.command<{ providers: { id: string; name: string; authType: string; status: { configured: boolean }; keyHint?: string; origin?: { kind: string } }[] }>(
		"get_auth_providers", { sessionId: accounts })).providers;
	const ids = rows.map((row) => `${row.id}:${row.authType}`);
	expect(ids).toEqual(expect.arrayContaining([
		`${CLAUDE_PROVIDER}:oauth`, `${CHATGPT_PROVIDER}:oauth`, `${FAKE_OAUTH_PROVIDER}:oauth`, `${FAKE_KEY_PROVIDER}:api_key`,
		...DEVICE_CODE_ONLY_PROVIDERS.map((id) => `${id}:oauth`),
	]));
	for (const row of rows) expect(Object.keys(row).every((key) => ["id", "name", "authType", "status", "keyHint", "origin"].includes(key))).toBe(true);
	expect(rows.find((row) => row.id === FAKE_OAUTH_PROVIDER)).toMatchObject({ name: "ZGW Fake OAuth", origin: { kind: "extension" } });
	expect(rows.filter((row) => row.status.configured).map((row) => row.id)).toEqual([]);
});

test("fact 2: a fake key is verified, stored and shown only by its last four characters", async () => {
	type Verification = { ok: boolean; reason?: string; status?: number };
	expect(await gw.command<Verification>("verify_api_key", { sessionId: accounts, provider: FAKE_KEY_PROVIDER, key: "zgw-not-the-key" }))
		.toEqual({ ok: false, reason: "rejected", status: 401 });
	expect(await gw.command<Verification>("verify_api_key", { sessionId: accounts, provider: FAKE_KEY_PROVIDER, key: FAKE_KEY })).toEqual({ ok: true });
	await gw.command("login_api_key", { sessionId: accounts, provider: FAKE_KEY_PROVIDER, key: FAKE_KEY });
	const rows = (await gw.command<{ providers: { id: string; authType: string; status: { configured: boolean }; keyHint?: string }[] }>("get_auth_providers", { sessionId: accounts })).providers;
	expect(rows.find((row) => row.id === FAKE_KEY_PROVIDER)).toMatchObject({ status: { configured: true }, keyHint: FAKE_KEY.slice(-4) });
});

test("fact 3: a fake OAuth login sends url, progress and two dialogs on the accounts session and ends with success", async () => {
	const from = gwEvents.length;
	await gw.command("login_start", { sessionId: accounts, provider: FAKE_OAUTH_PROVIDER });
	const select = await dialog("method select", from, []);
	expect(select).toMatchObject({ method: "select", title: FAKE_LOGIN_METHOD_PROMPT.message, options: [BROWSER, MANUAL] });
	await answer(select.id, MANUAL);
	const paste = await dialog("paste input", from, [select.id]);
	expect(paste).toMatchObject({ method: "input", title: FAKE_PASTE_CODE_MESSAGE });
	expect(paste.secret).toBeUndefined();
	await answer(paste.id, FAKE_CODE);
	expect(await loginEnd(FAKE_OAUTH_PROVIDER, from)).toMatchObject({ success: true, sessionId: accounts });
	const seen = gwEvents.slice(from).filter((e) => (e.sessionId === accounts || e.provider === FAKE_OAUTH_PROVIDER) && e.type !== "entry_appended" && e.type !== "session_lifecycle")
		.map((e) => e.type === "extension_ui_request" ? `${e.type}/${e.method}` : e.type);
	expect(seen).toEqual(["auth_login_url", "auth_login_progress", "extension_ui_request/select", "extension_ui_request/input", "auth_accounts_changed", "auth_login_end"]);
	expect(gwEvents.slice(from).find((e) => e.type === "auth_login_url")?.url).toMatch(/^https:\/\/example\.com\/fake-login\?state=\d+$/);
	expect(gwEvents.slice(from).find((e) => e.type === "auth_login_progress")?.text).toBe(FAKE_PROGRESS);
	expect((await providerAccounts()).map((account) => account.name)).toEqual(["default"]);
});

test("fact 3: a later login asks the Claude-shaped name prompt and slotId signs the same account in again", async () => {
	const from = gwEvents.length;
	await gw.command("login_start", { sessionId: accounts, provider: FAKE_OAUTH_PROVIDER, slotId: "default" });
	const select = await dialog("slot select", from, []);
	await answer(select.id, MANUAL);
	const paste = await dialog("slot paste", from, [select.id]);
	await answer(paste.id, FAKE_CODE);
	const name = await dialog("slot name", from, [select.id, paste.id]);
	expect(name).toMatchObject({ method: "input", placeholder: "account-2" });
	expect(String(name.title)).toStartWith("Name for this account (existing: default;");
	await answer(name.id, "default");
	expect(await loginEnd(FAKE_OAUTH_PROVIDER, from)).toMatchObject({ success: true });
	expect((await providerAccounts()).map((account) => account.name)).toEqual(["default"]);
});

test("QA failure: a wrong pasted code ends with success false and stores no credential", async () => {
	const before = await providerAccounts();
	const from = gwEvents.length;
	await gw.command("login_start", { sessionId: accounts, provider: FAKE_OAUTH_PROVIDER });
	const select = await dialog("wrong select", from, []);
	await answer(select.id, MANUAL);
	const paste = await dialog("wrong paste", from, [select.id]);
	await answer(paste.id, "wrong");
	expect(await loginEnd(FAKE_OAUTH_PROVIDER, from)).toMatchObject({ success: false, error: "The pasted code was not accepted" });
	expect(gwEvents.slice(from).some((e) => e.type === "auth_accounts_changed")).toBe(false);
	expect(await providerAccounts()).toEqual(before);
});

test("QA cancel: login_cancel mid-dialog ends the login and leaves no dialog in the engine or the bridge", async () => {
	for (const at of ["select", "paste"] as const) {
		const from = gwEvents.length;
		await gw.command("login_start", { sessionId: accounts, provider: FAKE_OAUTH_PROVIDER });
		const select = await dialog(`${at} cancel select`, from, []);
		let open = select;
		if (at === "paste") {
			await answer(select.id, MANUAL);
			open = await dialog("paste cancel input", from, [select.id]);
		}
		await gw.command("login_cancel", { sessionId: accounts, provider: FAKE_OAUTH_PROVIDER });
		expect(await loginEnd(FAKE_OAUTH_PROVIDER, from)).toMatchObject({ success: false, error: "Login cancelled" });
		expect((await gw.command<{ pendingDialogs: unknown[] }>("get_state", { sessionId: accounts })).pendingDialogs).toEqual([]);
		await expect(answer(open.id, MANUAL)).rejects.toThrow("unknown_extension_ui_request");
	}
});

test("fact 3: a login of another provider does not abort the running one; ChatGPT asks its route first", async () => {
	const from = gwEvents.length;
	await gw.command("login_start", { sessionId: accounts, provider: FAKE_OAUTH_PROVIDER });
	const select = await dialog("first select", from, []);
	const mark = gwEvents.length;
	await gw.command("login_start", { sessionId: accounts, provider: CHATGPT_PROVIDER });
	const route = await dialog("chatgpt route", mark, [select.id]);
	expect(route).toMatchObject({ title: "Sign in to ChatGPT Subscription:", options: Object.values(CHATGPT_ROUTES).map((r) => r.label) });
	await gw.command("login_cancel", { sessionId: accounts, provider: CHATGPT_PROVIDER });
	expect(await loginEnd(CHATGPT_PROVIDER, mark)).toMatchObject({ success: false, error: "Login cancelled" });
	expect(gwEvents.slice(from).some((e) => e.type === "auth_login_end" && e.provider === FAKE_OAUTH_PROVIDER)).toBe(false);
	await answer(select.id, MANUAL);
	const paste = await dialog("first paste", from, [select.id, route.id]);
	await answer(paste.id, FAKE_CODE);
	const name = await dialog("first name", from, [select.id, route.id, paste.id]);
	await answer(name.id, "default");
	expect(await loginEnd(FAKE_OAUTH_PROVIDER, from)).toMatchObject({ success: true });
});

test("fact 5: the browser method takes the pasted redirect URL of its own login and refuses another login's", async () => {
	for (const [stateOf, success] of [[(own: string) => own, true], [(own: string) => String(Number(own) + 7), false]] as const) {
		const from = gwEvents.length;
		await gw.command("login_start", { sessionId: accounts, provider: FAKE_OAUTH_PROVIDER, slotId: "default" });
		const url = new URL(String((await gatewayEvent("browser url", (e) => e.type === "auth_login_url" && e.provider === FAKE_OAUTH_PROVIDER, from)).url));
		const select = await dialog("browser select", from, []);
		await answer(select.id, BROWSER);
		const paste = await dialog("browser paste", from, [select.id]);
		expect(paste).toMatchObject({ title: FAKE_BROWSER_PASTE_MESSAGE, placeholder: FAKE_REDIRECT_URI });
		await answer(paste.id, `${FAKE_REDIRECT_URI}?code=${FAKE_CODE}&state=${stateOf(url.searchParams.get("state") ?? "")}`);
		if (success) await answer((await dialog("browser name", from, [select.id, paste.id])).id, "default");
		expect(await loginEnd(FAKE_OAUTH_PROVIDER, from)).toMatchObject(success ? { success: true } : { success: false, error: "State mismatch" });
	}
});

test("no key, code or token leaves the engine; the accounts session closes and native maintenance passes again", async () => {
	const sessionFiles = [...files(join(h.home, "run", "accounts")), ...files(h.sessionDir)].filter((file) => !file.endsWith(".sock"));
	expect(sessionFiles.length).toBeGreaterThan(0);
	expect(sessionFiles.filter((file) => SECRET.test(readFileSync(file, "utf8")))).toEqual([]);
	expect(SECRET.test(h.processLog())).toBe(false);
	expect(SECRET.test(JSON.stringify(h.events))).toBe(false);
	expect(SECRET.test(JSON.stringify(gwEvents))).toBe(false);
	expect(h.fakeAuthRequests().every((request) => ["key", "rejected"].includes(request.credential) || /^access-\d+$/.test(request.credential))).toBe(true);
	expect(`${h.processLog()}${JSON.stringify([...h.events, ...gwEvents])}`.includes(INHERITED)).toBe(false);
	await gw.command("close_session", { sessionId: accounts });
	expect(await nativeMaintenanceBlocker((type, params) => h.omo.command(type, params), new Map([[main, mainPath]]), AbortSignal.timeout(20_000))).toBeNull();
}, 60_000);
