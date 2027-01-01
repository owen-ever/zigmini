// Web onboarding todo 2: the gateway accounts service drives the engine auth RPC through the real bridge and the pinned engine,
// with the fake sign-in providers of the harness option `fakeAuth`. The service runs on a gateway-shaped link (stable requester
// id), as in src/main.ts, so a second link with the same id is the same gateway after a restart.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AccountsService } from "../../src/accounts/service.ts";
import type { LoginOwner, LoginView } from "../../src/accounts/types.ts";
import { CHATGPT_PROVIDER, CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX } from "../../src/accounts/engine-methods.ts";
import { nativeMaintenanceBlocker } from "../../src/maintenance.ts";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import {
	FAKE_CODE, FAKE_KEY, FAKE_KEY_PROVIDER, FAKE_LOGIN_METHOD_PROMPT, FAKE_OAUTH_PROVIDER, FAKE_PASTE_CODE_MESSAGE, FAKE_PROGRESS,
} from "../fixtures/fake-oauth-provider.ts";
import { type Harness, startHarness, within } from "./harness.ts";

const MANUAL = FAKE_LOGIN_METHOD_PROMPT.options[1].label;
const MAC: LoginOwner = { surface: "mac", deviceId: null };
const PHONE: LoginOwner = { surface: "device", deviceId: "dev-9" };
const SECRET = new RegExp(`${FAKE_KEY}|${FAKE_CODE}|zgw-fake-access-|zgw-fake-refresh-`);

let h: Harness;
let store: Store;
let gw: OmoClient | undefined;
let svc: AccountsService;
let main = "";
let mainPath = "";
const requester = crypto.randomUUID();
const logs: string[] = [];
const gwEvents: OmoEvent[] = [];
const views: string[] = [];
const waiters: (() => void)[] = [];

async function connect(): Promise<OmoClient> {
	const ready = Promise.withResolvers<void>();
	const client = new OmoClient(h.url, h.token, {
		onEvent: (e) => {
			gwEvents.push(e);
			svc?.onEvent(e);
			for (const waiter of [...waiters]) waiter();
		},
		onStatus: (status, detail) => { if (status === "ready") ready.resolve(); else if (detail) ready.reject(new Error(detail)); },
	}, requester);
	client.start();
	await within(ready.promise, "gateway-shaped link ready", 20_000);
	return client;
}

/** As src/main.ts at ready: the bridge holds this link's dialog frames until the gateway resumes its UI stream. */
async function attach(client: OmoClient): Promise<void> {
	svc = service(client);
	await client.resumeUi();
}

function service(client: OmoClient): AccountsService {
	return new AccountsService({
		rpc: client, dir: join(h.home, "run", "accounts"),
		settings: { get: (key) => store.getSetting(key), set: (key, value) => store.setSetting(key, value), delete: (key) => store.deleteSetting(key) },
		busy: async () => null,
		log: (line) => { logs.push(line); },
		sanitize: (text) => text,
		schedule: (ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); },
		onChange: () => {
			views.push(JSON.stringify([svc?.view(MAC), svc?.view(PHONE)]));
			for (const waiter of [...waiters]) waiter();
		},
	});
}

function until(label: string, pred: () => boolean): Promise<void> {
	if (pred()) return Promise.resolve();
	return within(new Promise<void>((resolve) => {
		const check = () => {
			if (!pred()) return;
			waiters.splice(waiters.indexOf(check), 1);
			resolve();
		};
		waiters.push(check);
	}), label, 20_000);
}

const view = (owner: LoginOwner = MAC): LoginView | null => svc.view(owner);
const blocker = () => nativeMaintenanceBlocker((type, params) => h.omo.command(type, params), new Map([[main, mainPath]]), AbortSignal.timeout(20_000));
const accountsSessions = async () => (await h.omo.command<{ sessions: { sessionPath: string }[] }>("list_sessions", { include_workers: true })).sessions
	.filter((row) => row.sessionPath.includes(join("run", "accounts")));

async function manualLogin(owner: LoginOwner, options: { slotId?: string; name?: string } = {}): Promise<void> {
	await svc.startLogin(FAKE_OAUTH_PROVIDER, { ...owner, ...(options.slotId ? { slotId: options.slotId } : {}) });
	await until("method select", () => view(owner)?.prompt?.method === "select");
	await svc.answer(owner, view(owner)?.prompt?.dialogId ?? "", MANUAL);
	await until("paste prompt", () => view(owner)?.prompt?.title === FAKE_PASTE_CODE_MESSAGE);
	await svc.answer(owner, view(owner)?.prompt?.dialogId ?? "", FAKE_CODE);
	if (options.name !== undefined) {
		await until("name prompt", () => view(owner)?.prompt?.title.startsWith(CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX) === true);
		await svc.answer(owner, view(owner)?.prompt?.dialogId ?? "", options.name);
	}
	await until("login end", () => view(owner)?.phase === "done" || view(owner)?.phase === "failed");
}

beforeAll(async () => {
	h = await startHarness({ fakeAuth: true });
	store = new Store(join(h.home, "gateway-data"));
	gw = await connect();
	await attach(gw);
	mainPath = join(h.sessionDir, "main.jsonl");
	main = (await h.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: mainPath, cwd: h.workDir, kind: "interactive", context: { zgw_conv: "conv-main" },
	})).sessionId;
}, 180_000);

afterAll(async () => {
	gw?.stop();
	store?.close();
	await h?.stop();
}, 180_000);

test("a fake OAuth login reaches done through the service, the account is listed, and the closed session leaves maintenance free", async () => {
	expect((await svc.status()).ready).toBe(false);
	await svc.startLogin(FAKE_OAUTH_PROVIDER, MAC);
	await until("select prompt", () => view()?.prompt?.method === "select");
	expect(view()).toMatchObject({ phase: "prompt", url: expect.stringMatching(/^https:\/\/example\.com\/fake-login\?state=\d+$/), progress: FAKE_PROGRESS,
		prompt: { method: "select", title: FAKE_LOGIN_METHOD_PROMPT.message, options: FAKE_LOGIN_METHOD_PROMPT.options.map((o) => o.label), secret: false } });
	expect(view(PHONE)).toBeNull();
	await svc.answer(MAC, view()?.prompt?.dialogId ?? "", MANUAL);
	await until("paste prompt", () => view()?.prompt?.method === "input");
	expect(view()?.prompt).toMatchObject({ title: FAKE_PASTE_CODE_MESSAGE, secret: true });
	await svc.answer(MAC, view()?.prompt?.dialogId ?? "", FAKE_CODE);
	await until("done", () => view()?.phase === "done");
	await until("session closed after done", () => !svc.sessionOpen);
	expect(await accountsSessions()).toEqual([]);
	expect((await svc.accounts(FAKE_OAUTH_PROVIDER)).map((account) => account.name)).toEqual(["default"]);
	const status = await svc.status();
	expect(status.ready).toBe(true);
	expect(status.providers.find((p) => p.id === FAKE_OAUTH_PROVIDER)?.state).toBe("ok");
	expect(status.providers.slice(0, 2).map((p) => p.id)).toEqual(["anthropic-subscription", CHATGPT_PROVIDER]);
	expect(logs).toContain(`accounts_change ${JSON.stringify({ surface: "mac", provider: FAKE_OAUTH_PROVIDER, action: "login", outcome: "done" })}`);
	expect(await accountsSessions()).toEqual([]);
	expect(await blocker()).toBeNull();
}, 60_000);

test("a key set through the service is verified, stored and answered only with its hint; a wrong key stores nothing", async () => {
	await expect(svc.setApiKey(MAC, FAKE_KEY_PROVIDER, "zgw-not-the-key")).rejects.toThrow("key_rejected");
	expect((await svc.providers()).find((p) => p.id === FAKE_KEY_PROVIDER)?.configured).toBe(false);
	expect(await svc.setApiKey(PHONE, FAKE_KEY_PROVIDER, FAKE_KEY)).toEqual({ keyHint: FAKE_KEY.slice(-4) });
	expect((await svc.providers()).find((p) => p.id === FAKE_KEY_PROVIDER)).toMatchObject({ configured: true, keyHint: FAKE_KEY.slice(-4) });
	expect(logs.slice(-2)).toEqual([
		`accounts_change ${JSON.stringify({ surface: "mac", provider: FAKE_KEY_PROVIDER, action: "key", outcome: "key_rejected" })}`,
		`accounts_change ${JSON.stringify({ surface: "device", device: "dev-9", provider: FAKE_KEY_PROVIDER, action: "key", outcome: "ok" })}`,
	]);
	expect(await accountsSessions()).toEqual([]);
}, 60_000);

test("the starter switching provider cancels the first login, another surface gets 409, and a cancelled login leaves maintenance free", async () => {
	const from = gwEvents.length;
	await svc.startLogin(FAKE_OAUTH_PROVIDER, MAC);
	await until("first select", () => view()?.prompt?.method === "select");
	await expect(svc.startLogin(FAKE_KEY_PROVIDER, PHONE)).rejects.toThrow("login_in_progress");
	const seen = views.length;
	await svc.startLogin(CHATGPT_PROVIDER, MAC);
	// Improvement 1061: the gateway answers the engine's questions for the way to sign in itself, so the starter gets the address at once.
	await until("chatgpt address", () => view()?.provider === CHATGPT_PROVIDER && view()?.url !== undefined);
	expect(views.slice(seen).some((snapshot) => snapshot.includes("Sign in to ChatGPT Subscription:"))).toBe(false);
	const address = view()?.url;
	expect(address).toStartWith("https://auth.openai.com/oauth/authorize?");
	expect(gwEvents.slice(from).find((e) => e.type === "auth_login_end" && e.provider === FAKE_OAUTH_PROVIDER)).toMatchObject({ success: false, error: "Login cancelled" });
	expect(logs).toContain(`accounts_change ${JSON.stringify({ surface: "mac", provider: FAKE_OAUTH_PROVIDER, action: "login", outcome: "cancelled" })}`);
	await svc.cancelLogin(MAC);
	await until("chatgpt cancelled", () => view()?.phase === "failed");
	expect(view()).toEqual({ provider: CHATGPT_PROVIDER, phase: "failed", error: "cancelled", url: address });
	await until("accounts session closed", () => !svc.sessionOpen);
	expect(await accountsSessions()).toEqual([]);
	expect(await blocker()).toBeNull();
}, 60_000);

test("a Claude-shaped name prompt of a slot re-login is answered with the account name and never shown (exact engine prompt text)", async () => {
	const from = gwEvents.length;
	const seen = views.length;
	await manualLogin(MAC, { slotId: "default" });
	expect(view()?.phase).toBe("done");
	const name = gwEvents.slice(from).find((e) => e.type === "extension_ui_request" && String(e.title).startsWith(CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX));
	expect(String(name?.title)).toStartWith(`${CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX}default;`);
	expect(views.slice(seen).some((snapshot) => snapshot.includes(CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX))).toBe(false);
	expect((await svc.accounts(FAKE_OAUTH_PROVIDER)).map((account) => account.name)).toEqual(["default"]);
}, 60_000);

test("a gateway restart mid-prompt shows interrupted to the starter only, ends the engine login, and a fresh login works", async () => {
	await svc.startLogin(FAKE_OAUTH_PROVIDER, PHONE);
	await until("select before restart", () => view(PHONE)?.prompt?.method === "select");
	const replaced = svc;
	gw?.stop();
	// Follow-up 20: as src/main.ts routes the link status, the stopped gateway's service sees its link go down. Without this the
	// replaced service kept its login running and its real 15-minute deadline timer fired in a later file of the shared contract
	// run, writing to this file's closed store (gate 2: "Cannot use a closed database" from expire() during agent-goal-wake T066).
	replaced.onStatus("disconnected");
	expect(replaced.view(PHONE)).toMatchObject({ provider: FAKE_OAUTH_PROVIDER, phase: "interrupted", error: "engine_disconnected" });
	gw = await connect();
	const next = gw;
	svc = service(next);
	svc.onStatus("ready");
	await next.resumeUi();
	await until("interrupted", () => view(PHONE)?.phase === "interrupted");
	expect(view(PHONE)).toEqual({ provider: FAKE_OAUTH_PROVIDER, phase: "interrupted", error: "gateway_restarted" });
	expect(view(MAC)).toBeNull();
	await until("record cleared", () => store.getSetting("accounts.login") === null && !svc.sessionOpen);
	expect(await accountsSessions()).toEqual([]);
	expect(await blocker()).toBeNull();
	await manualLogin(MAC, { name: "default" });
	expect(view()?.phase).toBe("done");
	// A login without slotId adds an account; the engine names it login-<n> (todo 1 fact 3e).
	expect((await svc.accounts(FAKE_OAUTH_PROVIDER)).map((account) => account.name)).toEqual(["default", "login-2"]);
	expect(await blocker()).toBeNull();
}, 90_000);

test("no key, code or token reaches the service logs, its views, the engine frames or the gateway database", () => {
	const dbFiles = readdirSync(join(h.home, "gateway-data")).map((name) => join(h.home, "gateway-data", name)).filter((path) => existsSync(path));
	expect(dbFiles.length).toBeGreaterThan(0);
	expect(dbFiles.filter((path) => SECRET.test(readFileSync(path).toString("latin1")))).toEqual([]);
	expect(SECRET.test(logs.join("\n"))).toBe(false);
	expect(SECRET.test(views.join("\n"))).toBe(false);
	expect(SECRET.test(JSON.stringify(gwEvents))).toBe(false);
	expect(SECRET.test(h.processLog())).toBe(false);
});
