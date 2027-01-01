// Web onboarding todo 4: the accounts routes on a real isolated gateway (bun src/main.ts) over the real bridge and pinned engine
// with the fake sign-in providers (harness option `fakeAuth`). Every request goes through curl with the caller's Host and headers.
// The phone manual login of the fake OAuth provider needs a phone method table that names that provider, which the gateway's own
// table (Claude copy code, ChatGPT paste address) never does, so that part serves the same AccountsApi in this process on a
// gateway-shaped link of the same bridge with the table extended by the test.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import { AccountsApi, PHONE_METHODS } from "../../src/accounts/api.ts";
import { AccountsService } from "../../src/accounts/service.ts";
import { readAppIdentity, trustOnly } from "../../src/app-tls.ts";
import { localRequest } from "../../src/local-request.ts";
import { OmoClient } from "../../src/omo/client.ts";
import { DEFAULT_HOME, DEFAULT_LAUNCHD_PREFIX, DEFAULT_PORTS } from "../../src/runtime/paths.ts";
import { tildeHome } from "../../src/security/terms.ts";
import { Store } from "../../src/store.ts";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { FAKE_CODE, FAKE_KEY, FAKE_KEY_PROVIDER, FAKE_LOGIN_METHOD_PROMPT, FAKE_OAUTH_PROVIDER } from "../fixtures/fake-oauth-provider.ts";
import { accountHome } from "../fixtures/isolated-home.ts";
import { type Harness, omoUnderTest, startHarness, waitForLine, within } from "./harness.ts";

const ROOT = join(import.meta.dir, "../..");
const FRONT = "front.example.net";
const MANUAL = FAKE_LOGIN_METHOD_PROMPT.options[1].label;
const SECRET = new RegExp(`${FAKE_KEY}|${FAKE_CODE}|zgw-fake-access-|zgw-fake-refresh-`);
const APP_AGENT = "zigmini-android/accounts-api-contract";
const bearer = (credential: string) => `Bearer ${credential}`;
const QA_DEVICE = ["dev-qa", "secret"].join(".");

let root = "";
let h: Harness;
let gateway: Subprocess<"ignore", "pipe", "pipe"> | undefined;
let drained: Promise<void> | undefined;
let socket: WebSocket | undefined;
let webPort = 0;
let appPort = 0;
let tlsPort = 0;
let phoneBearer = "";
let gatewayLog = "";
const events: string[] = [];
const transcript: { step: string; caller: string; method: string; path: string; status: number; body: string }[] = [];

interface Reply { readonly status: number; readonly text: string; readonly json: Record<string, unknown> }

/** One curl request to 127.0.0.1:<port> with `host` as its Host header; a body goes through stdin, never the command line. */
async function curl(step: string, caller: string, port: number, method: string, path: string, options: { host?: string; headers?: Record<string, string>; body?: unknown } = {}): Promise<Reply> {
	const args = ["curl", "-sS", "-X", method, "-H", `Host: ${options.host ?? `127.0.0.1:${port}`}`, "-w", "\n%{http_code}"];
	for (const [name, value] of Object.entries(options.headers ?? {})) args.push("-H", `${name}: ${value}`);
	if (options.body !== undefined) args.push("-H", "content-type: application/json", "--data-binary", "@-");
	args.push(`http://127.0.0.1:${port}${path}`);
	const proc = Bun.spawn(args, { stdin: options.body === undefined ? "ignore" : new TextEncoder().encode(JSON.stringify(options.body)), stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	if (code !== 0) throw new Error(`curl ${method} ${path} failed (${code}): ${err}`);
	const cut = out.lastIndexOf("\n");
	const text = out.slice(0, cut);
	const status = Number(out.slice(cut + 1));
	transcript.push({ step, caller, method, path, status, body: text });
	return { status, text, json: text === "" ? {} : JSON.parse(text) as Record<string, unknown> };
}

const mac = (step: string, method: string, path: string, body?: unknown) => curl(step, "mac-headerless", webPort, method, path, { body });
const phone = (step: string, method: string, path: string, body?: unknown, credential = phoneBearer) =>
	curl(step, "phone", appPort, method, path, { body, headers: { authorization: bearer(credential), "user-agent": APP_AGENT } });

/** Re-reads with `read` until `done` holds; each read is a real request, so the loop waits on the gateway, not on a timer. */
async function until(label: string, read: () => Promise<Reply>, done: (reply: Reply) => boolean, timeoutMs = 30_000): Promise<Reply> {
	const deadline = performance.now() + timeoutMs;
	for (;;) {
		const reply = await read();
		if (done(reply)) return reply;
		if (performance.now() > deadline) throw new Error(`${label}: last reply ${reply.status} ${reply.text}`);
	}
}

type Login = { phase?: string; prompt?: { dialogId: string; method: string; title: string; options?: string[]; secret: boolean }; error?: string; opened?: boolean; seen?: boolean };
const loginOf = (reply: Reply) => (reply.json.login ?? null) as Login | null;
const accountNames = (reply: Reply, provider: string) =>
	((reply.json.providers as { id: string; authType: string; accounts: { name: string; pinned: boolean }[] }[]).find((row) => row.id === provider && row.authType === "oauth")?.accounts ?? []);

async function macLogin(step: string, name?: string): Promise<Login> {
	const started = await mac(step, "POST", "/api/accounts/login", { provider: FAKE_OAUTH_PROVIDER });
	expect(started.status).toBe(200);
	const select = loginOf(await until(`${step} select`, () => mac(step, "GET", "/api/accounts/login"), (r) => loginOf(r)?.prompt?.method === "select"))!;
	expect(select.prompt?.options).toContain(MANUAL);
	expect((await mac(step, "POST", "/api/accounts/login/answer", { dialogId: select.prompt!.dialogId, value: MANUAL })).status).toBe(200);
	const paste = loginOf(await until(`${step} paste`, () => mac(step, "GET", "/api/accounts/login"), (r) => loginOf(r)?.prompt?.method === "input"))!;
	expect(paste.prompt?.secret).toBe(true);
	expect((await mac(step, "POST", "/api/accounts/login/answer", { dialogId: paste.prompt!.dialogId, value: FAKE_CODE })).status).toBe(200);
	if (name !== undefined) {
		const asked = loginOf(await until(`${step} name`, () => mac(step, "GET", "/api/accounts/login"), (r) => loginOf(r)?.prompt?.dialogId !== paste.prompt!.dialogId && loginOf(r)?.prompt?.method === "input"))!;
		expect(asked.prompt?.title.startsWith("Name for this account")).toBe(true);
		expect((await mac(step, "POST", "/api/accounts/login/answer", { dialogId: asked.prompt!.dialogId, value: name })).status).toBe(200);
	}
	return loginOf(await until(`${step} done`, () => mac(step, "GET", "/api/accounts/login"), (r) => loginOf(r)?.phase === "done" || loginOf(r)?.phase === "failed"))!;
}

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-accounts-api-")));
	// Without these two the gateway and the bridge fall back to the installed gateway's launchd names and Bun folder.
	const apart = { BUN_INSTALL: join(root, "bun"), ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.accounts-api-contract" };
	h = await startHarness({ fakeAuth: true, inheritedEnv: { ...process.env, ...apart } });
	const engineBin = /omo bridge: using (.+)/.exec(h.processLog())?.[1] ?? "";
	expect(realpathSync(engineBin)).toBe(realpathSync(omoUnderTest()));
	const engine = JSON.parse(readFileSync(join(dirname(dirname(dirname(engineBin))), "engine.json"), "utf8")) as { version: string; packages: { omo: string } };
	console.log(`ACCOUNTS_API_ENGINE version=${engine.version} omo=${engine.packages.omo} path=${tildeHome(engineBin)}`);
	mkdirSync(h.home, { recursive: true });
	writeFileSync(join(h.home, "access.json"), `${JSON.stringify({ choice: "domain", url: `https://${FRONT}` })}\n`);
	const tsRoot = join(root, "no-tailscale");
	mkdirSync(tsRoot, { recursive: true });
	const probe = (...exclude: number[]) => {
		for (;;) {
			const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
			const port = server.port as number;
			server.stop(true);
			if (!exclude.includes(port)) return port;
		}
	};
	webPort = probe();
	appPort = probe(webPort);
	tlsPort = probe(webPort, appPort);
	const env: Record<string, string | undefined> = {
		...process.env, ...apart, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), ZGW_TAILSCALE_ROOT: tsRoot, HOME: root,
		ZIGMINI_HOME: h.home, ZGW_HOME: h.home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(appPort), ZGW_LAN_TLS_PORT: String(tlsPort),
		ZGW_DATA_DIR: join(root, "data"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
		ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
		ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "",
		ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "",
	};
	const home = join(accountHome(), DEFAULT_HOME);
	const installed = { ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_PORT: String(DEFAULT_PORTS.web), ZIGMINI_LAUNCHD_PREFIX: DEFAULT_LAUNCHD_PREFIX, BUN_INSTALL: join(accountHome(), ".bun") };
	for (const [key, value] of Object.entries(installed)) {
		console.log(`ACCOUNTS_API_ENV ${key}=${tildeHome(env[key] ?? "")} installed=${tildeHome(value)}`);
		expect(env[key]).toBeTruthy();
		expect(env[key]).not.toBe(value);
	}
	gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], { cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe", env });
	const monitor = waitForLine(gateway, /zigmini-gateway listening/, "accounts api gateway", 30_000, (text) => { gatewayLog += text; });
	drained = monitor.drained;
	await monitor.ready;
	const ready = Promise.withResolvers<void>();
	socket = new WebSocket(`ws://127.0.0.1:${webPort}/ws`);
	socket.addEventListener("open", () => socket!.send(JSON.stringify({ type: "hello" })));
	socket.addEventListener("error", () => ready.reject(new Error("gateway websocket failed")));
	socket.addEventListener("message", (message) => {
		const text = String(message.data);
		events.push(text);
		const event = JSON.parse(text) as { type: string; data?: { omo?: string; status?: string } };
		if ((event.type === "state.snapshot" && event.data?.omo === "ready") || (event.type === "omo.status" && event.data?.status === "ready")) ready.resolve();
	});
	await within(ready.promise, "gateway OMO ready", 30_000);
}, 120_000);

afterAll(async () => {
	const out = process.env.ZGW_ACCOUNTS_QA_DIR;
	if (out) {
		mkdirSync(out, { recursive: true });
		writeFileSync(join(out, "accounts-api-contract-transcript.json"), `${JSON.stringify(transcript, null, 2)}\n`);
		writeFileSync(join(out, "accounts-api-contract-gateway-log-accounts.txt"), `${gatewayLog.split("\n").filter((line) => line.includes("accounts")).join("\n")}\n`);
	}
	const errors: unknown[] = [];
	socket?.close();
	if (gateway) {
		try {
			if (gateway.exitCode === null) gateway.kill("SIGTERM");
			await within(gateway.exited, "accounts api gateway exit", 30_000);
		} catch (error) {
			errors.push(error);
			gateway.kill("SIGKILL");
			await within(gateway.exited, "accounts api gateway forced exit", 10_000);
		}
		try { if (drained) await within(drained, "accounts api gateway pipes", 10_000); } catch (error) { errors.push(error); }
	}
	try { await h?.stop(); } catch (error) { errors.push(error); }
	if (root !== "" && root.startsWith(realpathSync(tmpdir())) && errors.length === 0) rmSync(root, { recursive: true, force: true });
	if (errors.length) throw new AggregateError(errors, "accounts api contract cleanup failed");
}, 90_000);

test("status: everyone the host guard admits reads it without URLs, codes, e-mails or keys; the front host and a foreign Origin cannot write", async () => {
	const status = await until("status read", () => mac("status", "GET", "/api/accounts/status"), (r) => r.status === 200);
	expect(status.json.ready).toBe(false);
	expect(status.json.unsupported).toBe(false);
	const providers = status.json.providers as { id: string; name: string; state: string }[];
	expect(providers.slice(0, 2).map((row) => row.id)).toEqual(["anthropic-subscription", "chatgpt-subscription"]);
	expect(providers.find((row) => row.id === FAKE_OAUTH_PROVIDER)?.state).toBe("none");
	for (const row of providers) expect(Object.keys(row).sort()).toEqual(["id", "name", "state"]);
	const front = await curl("status", "front-host", webPort, "GET", "/api/accounts/status", { host: FRONT, headers: { origin: `https://${FRONT}`, "sec-fetch-site": "same-origin" } });
	expect(front.status).toBe(200);
	expect(front.json).toEqual(status.json);
	expect(front.text).not.toMatch(/https?:|@/);
	for (const [path, body] of [["/api/accounts/login", { provider: FAKE_OAUTH_PROVIDER }], ["/api/accounts/key", { provider: FAKE_KEY_PROVIDER, key: FAKE_KEY }], ["/api/accounts/remove", { provider: FAKE_OAUTH_PROVIDER, name: "default" }]] as const) {
		const refused = await curl("front host write", "front-host", webPort, "POST", path, { host: FRONT, headers: { origin: `https://${FRONT}`, "sec-fetch-site": "same-origin" }, body });
		expect([refused.status, refused.json.code]).toEqual([403, "mac_only"]);
		const foreign = await curl("foreign origin write", "foreign-origin", webPort, "POST", path, { headers: { origin: "https://evil.example.com" }, body });
		expect([foreign.status, foreign.json]).toEqual([403, { error: "forbidden_origin" }]);
	}
	const health = await curl("status", "mac-headerless", webPort, "GET", "/api/health");
	expect(health.json.accounts).toEqual({ ready: false, needsAttention: false });
	expect(health.json.providers).toBeUndefined();
}, 60_000);

test("mac: a full fake OAuth login, a second account, then pin, order, reset and remove, each re-read from GET /api/accounts", async () => {
	expect((await macLogin("mac login 1")).phase).toBe("done");
	let listing = await mac("mac login 1", "GET", "/api/accounts");
	expect(accountNames(listing, FAKE_OAUTH_PROVIDER).map((row) => row.name)).toEqual(["default"]);
	// The engine names a later login of an extension provider itself (login-2, ...), whatever the name prompt gets (todo 1 fact 3e).
	expect((await macLogin("mac login 2", "second")).phase).toBe("done");
	listing = await mac("mac login 2", "GET", "/api/accounts");
	const names = accountNames(listing, FAKE_OAUTH_PROVIDER).map((row) => row.name);
	expect(names.length).toBe(2);
	expect(names).toContain("default");
	const second = names.find((name) => name !== "default")!;
	const health = await until("health ready", () => curl("health", "mac-headerless", webPort, "GET", "/api/health"), (r) => (r.json.accounts as { ready: boolean }).ready);
	expect(health.json.accounts).toEqual({ ready: true, needsAttention: false });

	expect((await mac("pin", "POST", "/api/accounts/pin", { provider: FAKE_OAUTH_PROVIDER, name: second })).json).toEqual({ ok: true });
	listing = await mac("pin", "GET", "/api/accounts");
	expect(accountNames(listing, FAKE_OAUTH_PROVIDER).map((row) => [row.name, row.pinned]).sort()).toEqual([["default", false], [second, true]].sort());
	expect((await mac("unpin", "POST", "/api/accounts/pin", { provider: FAKE_OAUTH_PROVIDER, name: null })).json).toEqual({ ok: true });
	listing = await mac("unpin", "GET", "/api/accounts");
	expect(accountNames(listing, FAKE_OAUTH_PROVIDER).every((row) => !row.pinned)).toBe(true);

	for (const order of [[second, "default"], ["default", second]]) {
		expect((await mac("order", "POST", "/api/accounts/order", { provider: FAKE_OAUTH_PROVIDER, names: order })).json).toEqual({ ok: true });
		listing = await mac("order", "GET", "/api/accounts");
		expect(accountNames(listing, FAKE_OAUTH_PROVIDER).map((row) => row.name)).toEqual(order);
	}

	expect((await mac("reset", "POST", "/api/accounts/reset", { provider: FAKE_OAUTH_PROVIDER, name: "default" })).json).toEqual({ ok: true });
	listing = await mac("reset", "GET", "/api/accounts");
	expect(accountNames(listing, FAKE_OAUTH_PROVIDER).find((row) => row.name === "default")).toBeDefined();
	const missing = await mac("reset", "POST", "/api/accounts/reset", { provider: FAKE_OAUTH_PROVIDER, name: "nobody" });
	expect(missing.status).toBe(502);

	expect((await mac("remove", "POST", "/api/accounts/remove", { provider: FAKE_OAUTH_PROVIDER, name: second })).json).toEqual({ ok: true });
	listing = await mac("remove", "GET", "/api/accounts");
	expect(accountNames(listing, FAKE_OAUTH_PROVIDER).map((row) => row.name)).toEqual(["default"]);

	const tested = await mac("test", "POST", "/api/accounts/test", { provider: FAKE_OAUTH_PROVIDER, name: "default" });
	expect([tested.status, tested.json.error]).toEqual([409, "test_unsupported"]);
	expect(gatewayLog).toMatch(/accounts_change \{"surface":"mac","provider":"zgw-fake-oauth","action":"remove","outcome":"ok"\}/);
}, 180_000);

// Work 47ca2c5d: the web page keeps nothing of its own, so the gateway's login view holds what the page did with the login. A page
// that loads again then waits instead of asking for the address to be opened again, and an end is told once.
test("mac: the page's marks stay in the login view (the address it opened, the end it showed); a read marks nothing and only the Mac marks", async () => {
	expect((await mac("marks", "POST", "/api/accounts/login", { provider: FAKE_OAUTH_PROVIDER })).status).toBe(200);
	// The fake provider sends its address before its method question, so the running login has an address here.
	await until("marks select", () => mac("marks", "GET", "/api/accounts/login"), (r) => loginOf(r)?.prompt?.method === "select");
	expect(loginOf(await mac("marks", "GET", "/api/accounts/login"))?.opened).toBeUndefined();
	const opened = await mac("marks", "POST", "/api/accounts/login/opened");
	expect([opened.status, loginOf(opened)?.opened, loginOf(opened)?.phase]).toEqual([200, true, "prompt"]);
	// A running login has no end that a page could have shown.
	expect(loginOf(await mac("marks", "POST", "/api/accounts/login/seen"))?.seen).toBeUndefined();
	expect((await mac("marks", "POST", "/api/accounts/login/cancel")).status).toBe(200);
	const ended = loginOf(await until("marks cancelled", () => mac("marks", "GET", "/api/accounts/login"), (r) => loginOf(r)?.phase === "failed"))!;
	expect([ended.error, ended.opened, ended.seen]).toEqual(["cancelled", true, undefined]);
	// The listing every page reads is no mark either.
	expect(loginOf(await mac("marks", "GET", "/api/accounts"))?.seen).toBeUndefined();
	for (const [caller, headers, want] of [
		["front-host", { host: FRONT, headers: { origin: `https://${FRONT}`, "sec-fetch-site": "same-origin" } }, [403, "mac_only"]],
		["foreign-origin", { headers: { origin: "https://evil.example.com" } }, [403, undefined]],
	] as const) {
		const refused = await curl("marks refused", caller, webPort, "POST", "/api/accounts/login/seen", { ...headers, body: {} });
		expect([refused.status, refused.json.code]).toEqual([...want]);
	}
	expect(loginOf(await mac("marks", "GET", "/api/accounts/login"))?.seen).toBeUndefined();
	const seen = await mac("marks", "POST", "/api/accounts/login/seen");
	expect([seen.status, loginOf(seen)?.seen]).toEqual([200, true]);
	expect(loginOf(await mac("marks", "GET", "/api/accounts"))).toMatchObject({ phase: "failed", error: "cancelled", opened: true, seen: true });
	// The next login is a new one: neither mark is on it.
	expect((await mac("marks", "POST", "/api/accounts/login", { provider: FAKE_OAUTH_PROVIDER })).status).toBe(200);
	const next = loginOf(await mac("marks", "GET", "/api/accounts/login"))!;
	expect([next.opened, next.seen]).toEqual([undefined, undefined]);
	expect((await mac("marks", "POST", "/api/accounts/login/cancel")).status).toBe(200);
	await until("marks cancelled again", () => mac("marks", "GET", "/api/accounts/login"), (r) => loginOf(r)?.phase === "failed");
}, 60_000);

test("mac: a key is verified and stored, only its hint comes back; a wrong key is refused; a device-code-only provider is refused", async () => {
	const wrong = await mac("key", "POST", "/api/accounts/key", { provider: FAKE_KEY_PROVIDER, key: "zgw-wrong-key" });
	expect([wrong.status, wrong.json]).toEqual([400, { ok: false, error: "key_rejected" }]);
	const stored = await mac("key", "POST", "/api/accounts/key", { provider: FAKE_KEY_PROVIDER, key: FAKE_KEY });
	expect(stored.status).toBe(200);
	expect(Object.keys(stored.json).sort()).toEqual(["keyHint", "ok"]);
	expect(FAKE_KEY.endsWith(String(stored.json.keyHint))).toBe(true);
	const device = await mac("device code", "POST", "/api/accounts/login", { provider: "github-copilot" });
	expect([device.status, device.json.error]).toEqual([409, "device_code_unsupported"]);
}, 60_000);

test("phone: an approved phone reads and is limited; a lan link refuses keys; an unapproved device gets nothing", async () => {
	const enrolled = await enrollDevice(`http://127.0.0.1:${webPort}`, `http://127.0.0.1:${appPort}`, h.home, APP_AGENT);
	phoneBearer = enrolled.credential;
	writeFileSync(join(h.home, "access.json"), `${JSON.stringify({ choice: "lan", url: `http://192.0.2.10:${appPort}` })}\n`);
	const listing = await phone("phone listing", "GET", "/api/app/accounts");
	expect(listing.status).toBe(200);
	expect(listing.json.keyAllowed).toBe(false);
	const rows = listing.json.providers as { id: string; phoneSignIn?: boolean; deviceCodeOnly: boolean }[];
	expect(rows.find((row) => row.id === "anthropic-subscription")?.phoneSignIn).toBe(true);
	expect(rows.find((row) => row.id === FAKE_OAUTH_PROVIDER)?.phoneSignIn).toBe(false);
	const lanKey = await phone("phone lan key", "POST", "/api/app/accounts/key", { provider: FAKE_KEY_PROVIDER, key: FAKE_KEY });
	expect([lanKey.status, lanKey.json.error]).toEqual([409, "key_needs_secure_link"]);
	const macOnly = await phone("phone mac-only method", "POST", "/api/app/accounts/login", { provider: FAKE_OAUTH_PROVIDER });
	expect([macOnly.status, macOnly.json.error]).toEqual([409, "mac_only_method"]);
	const device = await phone("phone device code", "POST", "/api/app/accounts/login", { provider: "xai" });
	expect([device.status, device.json.error]).toEqual([409, "device_code_unsupported"]);
	for (const name of ["order", "reset", "logout"]) {
		expect((await phone("phone write", "POST", `/api/app/accounts/${name}`, { provider: FAKE_OAUTH_PROVIDER, name: "default" })).status).toBe(404);
	}
	// Improvement 903: the phone reaches the test too. The fake account is no Claude login, so the listing says it cannot be tested and
	// the test is refused before the engine sends a request.
	expect((accountNames(listing, FAKE_OAUTH_PROVIDER) as { name: string; canTest?: boolean }[]).map((row) => [row.name, row.canTest])).toEqual([["default", false]]);
	const phoneTest = await phone("phone test", "POST", "/api/app/accounts/test", { provider: FAKE_OAUTH_PROVIDER, name: "default" });
	expect([phoneTest.status, phoneTest.json]).toEqual([409, { ok: false, error: "test_unsupported" }]);
	// Work d682191c: the phone pins and unpins through the engine's account_pin; the engine's own store (auth.json of the isolated agent
	// dir) holds the pin, and the listing the phone reads back shows it. An unknown account fails with the engine's reason.
	const storedPin = () => (JSON.parse(readFileSync(join(h.agentDir, "auth.json"), "utf8")) as Record<string, { pinned?: string }>)[FAKE_OAUTH_PROVIDER]?.pinned;
	expect(storedPin()).toBeUndefined();
	expect((await phone("phone pin", "POST", "/api/app/accounts/pin", { provider: FAKE_OAUTH_PROVIDER, name: "default" })).json).toEqual({ ok: true });
	expect(storedPin()).toBe("default");
	expect(accountNames(await phone("phone pin", "GET", "/api/app/accounts"), FAKE_OAUTH_PROVIDER).map((row) => [row.name, row.pinned])).toEqual([["default", true]]);
	expect((await phone("phone unpin", "POST", "/api/app/accounts/pin", { provider: FAKE_OAUTH_PROVIDER, name: null })).json).toEqual({ ok: true });
	expect(storedPin()).toBeUndefined();
	expect(accountNames(await phone("phone unpin", "GET", "/api/app/accounts"), FAKE_OAUTH_PROVIDER).map((row) => [row.name, row.pinned])).toEqual([["default", false]]);
	const unknown = await phone("phone pin unknown", "POST", "/api/app/accounts/pin", { provider: FAKE_OAUTH_PROVIDER, name: "nobody" });
	expect([unknown.status, unknown.json.error, unknown.json.message]).toEqual([502, "engine_error", "account_pin: Provider account not found: nobody"]);
	expect(storedPin()).toBeUndefined();
	// Improvement 913: the phone removes one account through the engine's account_remove. The engine's own store then holds what it held
	// before that account was added: the other account of the provider and every other provider are untouched. Only the provider's loginId
	// is another one, because the engine makes a new one at each sign-in (stampLogin); the removal keeps it.
	const stored = () => JSON.parse(readFileSync(join(h.agentDir, "auth.json"), "utf8")) as Record<string, Record<string, unknown>>;
	const before = stored();
	const names = () => JSON.stringify(Object.entries(stored() as Record<string, { type?: string; accounts?: { name: string }[] }>).map(([id, entry]) => [id, entry.accounts?.map((row) => row.name) ?? entry.type]));
	for (const pinned of [false, true]) {
		expect((await macLogin("mac login 3", "third")).phase).toBe("done");
		const both = accountNames(await phone("phone remove", "GET", "/api/app/accounts"), FAKE_OAUTH_PROVIDER) as { name: string; canRemove?: boolean }[];
		expect(both.map((row) => row.canRemove)).toEqual([true, true]);
		const third = both.find((row) => row.name !== "default")!.name;
		const strangerRemoves = await phone("unapproved remove", "POST", "/api/app/accounts/remove", { provider: FAKE_OAUTH_PROVIDER, name: third }, "dev-unknown.secret");
		expect([strangerRemoves.status, strangerRemoves.json.error]).toEqual([401, "device_not_approved"]);
		expect(accountNames(await phone("phone remove", "GET", "/api/app/accounts"), FAKE_OAUTH_PROVIDER).map((row) => row.name)).toEqual(["default", third]);
		// The engine's pin on the account goes with it, so no pin is left on a name nobody has.
		if (pinned) expect((await phone("phone pin third", "POST", "/api/app/accounts/pin", { provider: FAKE_OAUTH_PROVIDER, name: third })).json).toEqual({ ok: true });
		expect(storedPin()).toBe(pinned ? third : undefined);
		const held = names();
		const { loginId } = stored()[FAKE_OAUTH_PROVIDER]!;
		const without = { ...before, [FAKE_OAUTH_PROVIDER]: { ...before[FAKE_OAUTH_PROVIDER], loginId } };
		expect((await phone("phone remove", "POST", "/api/app/accounts/remove", { provider: FAKE_OAUTH_PROVIDER, name: third })).json).toEqual({ ok: true });
		expect(accountNames(await phone("phone remove", "GET", "/api/app/accounts"), FAKE_OAUTH_PROVIDER).map((row) => row.name)).toEqual(["default"]);
		expect(stored()).toEqual(without);
		console.log(`ACCOUNTS_API_REMOVED ${third} pinned=${pinned} store with it=${held} after=${names()}`);
		const again = await phone("phone remove again", "POST", "/api/app/accounts/remove", { provider: FAKE_OAUTH_PROVIDER, name: third });
		expect([again.status, again.json.error, again.json.message]).toEqual([502, "engine_error", `account_remove: Provider account not found: ${third}`]);
		expect(stored()).toEqual(without);
	}
	expect((await phone("phone mac route", "GET", "/api/accounts")).status).toBe(404);
	expect((await phone("phone status", "GET", "/api/accounts/status")).status).toBe(200);
	const stranger = await phone("unapproved", "GET", "/api/app/accounts", undefined, "dev-unknown.secret");
	expect([stranger.status, stranger.json.error]).toEqual([401, "device_not_approved"]);
	writeFileSync(join(h.home, "access.json"), `${JSON.stringify({ choice: "domain", url: `https://${FRONT}` })}\n`);
	const secure = await phone("phone https key", "POST", "/api/app/accounts/key", { provider: FAKE_KEY_PROVIDER, key: FAKE_KEY });
	expect(secure.status).toBe(200);
	expect(Object.keys(secure.json).sort()).toEqual(["keyHint", "ok"]);
	expect(gatewayLog).toMatch(new RegExp(`accounts_change \\{"surface":"device","device":"${enrolled.id}","provider":"zgw-fake-oauth","action":"pin","outcome":"ok"\\}`));
	expect(gatewayLog).toMatch(new RegExp(`accounts_change \\{"surface":"device","device":"${enrolled.id}","provider":"zgw-fake-key","action":"key","outcome":"ok"\\}`));
	expect(gatewayLog).toMatch(new RegExp(`accounts_change \\{"surface":"device","device":"${enrolled.id}","provider":"zgw-fake-oauth","action":"remove","outcome":"ok"\\}`));
}, 60_000);

test("phone: with home Wi-Fi a key is refused on the encrypted port too", async () => {
	const web = `http://127.0.0.1:${webPort}`;
	writeFileSync(join(h.home, "access.json"), `${JSON.stringify({ choice: "lan", url: `http://127.0.0.1:${appPort}` })}\n`);
	const minted = await (await localRequest(`${web}/api/enroll/tokens`, { method: "POST" })).json() as { token: string };
	const tls = trustOnly(readAppIdentity(join(h.home, "secrets"))!);
	const onPhone = (path: string, bearerValue?: string, body?: unknown) => fetch(`https://127.0.0.1:${tlsPort}${path}`, { tls, method: body === undefined ? "GET" : "POST",
		headers: { "user-agent": APP_AGENT, ...(bearerValue === undefined ? {} : { authorization: bearer(bearerValue) }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
	const scanned = await onPhone("/api/enroll/exchange", undefined, { token: minted.token, deviceName: "Contract phone", model: "Contract" });
	expect(scanned.status).toBe(202);
	const { claim, code } = await scanned.json() as { claim: string; code: string };
	const request = (await (await fetch(`${web}/api/devices`)).json() as { id: string; code: string; status: string }[]).find((row) => row.status === "pending" && row.code === code)!;
	expect((await localRequest(`${web}/api/devices/${request.id}/approve`, { method: "POST" })).status).toBe(200);
	const { credential } = await (await onPhone("/api/enroll/request", claim)).json() as { credential: string };
	const listing = await onPhone("/api/app/accounts", credential);
	expect([listing.status, (await listing.json() as { keyAllowed: boolean }).keyAllowed]).toEqual([200, false]);
	const key = await onPhone("/api/app/accounts/key", credential, { provider: FAKE_KEY_PROVIDER, key: FAKE_KEY });
	expect([key.status, (await key.json() as { error: string }).error]).toEqual([409, "key_needs_secure_link"]);
	writeFileSync(join(h.home, "access.json"), `${JSON.stringify({ choice: "domain", url: `https://${FRONT}` })}\n`);
}, 60_000);

test("phone: a manual fake OAuth login on phone routes (the gateway answers the method select) and a key on Tailscale", async () => {
	const store = new Store(join(root, "inproc-data"));
	const ready = Promise.withResolvers<void>();
	let service: AccountsService | undefined;
	const link = new OmoClient(h.url, h.token, {
		onEvent: (e) => { service?.onEvent(e); },
		onStatus: (status, detail) => { if (status === "ready") ready.resolve(); else if (detail) ready.reject(new Error(detail)); },
	}, crypto.randomUUID());
	const logs: string[] = [];
	service = new AccountsService({
		rpc: link, dir: join(root, "inproc", "run", "accounts"),
		settings: { get: (key) => store.getSetting(key), set: (key, value) => store.setSetting(key, value), delete: (key) => store.deleteSetting(key) },
		busy: async () => null, log: (line) => { logs.push(line); }, sanitize: (text) => text,
		schedule: (ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); },
	});
	const api = new AccountsApi({
		service, macOnly: async () => new Response(null, { status: 403 }),
		appGate: (headers) => headers.get("authorization") === bearer(QA_DEVICE) ? { device: { id: "dev-qa" } } : { status: 401, error: "device_not_approved" },
		access: () => ({ choice: "tailscale", url: `http://gw-1.example.net:${appPort}` }), busy: async () => null, ready: () => true, log: (line) => { logs.push(line); },
		loginCommand: async () => "env A=/agent /bun /engine/omo",
		phoneMethods: { ...PHONE_METHODS, [FAKE_OAUTH_PROVIDER]: [MANUAL] },
	});
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async (req) => await api.handle(req, new URL(req.url), false) ?? new Response("not found", { status: 404 }) });
	const port = server.port as number;
	const ask = (step: string, method: string, path: string, body?: unknown) =>
		curl(step, "phone-tailscale (in-process table)", port, method, path, { body, headers: { authorization: bearer(QA_DEVICE), "user-agent": APP_AGENT } });
	try {
		link.start();
		await within(ready.promise, "in-process link ready", 20_000);
		await link.resumeUi();
		const before = accountNames(await ask("phone login", "GET", "/api/app/accounts"), FAKE_OAUTH_PROVIDER).map((row) => row.name);
		const started = await ask("phone login", "POST", "/api/app/accounts/login", { provider: FAKE_OAUTH_PROVIDER });
		expect(started.status).toBe(200);
		const paste = loginOf(await until("phone paste", () => ask("phone login", "GET", "/api/app/accounts/login"), (r) => loginOf(r)?.prompt?.method === "input"))!;
		expect(paste.prompt?.secret).toBe(true);
		expect(transcript.filter((row) => row.caller.startsWith("phone-tailscale") && row.body.includes("\"select\"")).length).toBe(0);
		expect((await ask("phone login", "POST", "/api/app/accounts/login/answer", { dialogId: paste.prompt!.dialogId, value: FAKE_CODE })).status).toBe(200);
		const named = loginOf(await until("phone name", () => ask("phone login", "GET", "/api/app/accounts/login"), (r) => loginOf(r)?.prompt?.dialogId !== paste.prompt!.dialogId && loginOf(r)?.prompt?.method === "input"))!;
		expect((await ask("phone login", "POST", "/api/app/accounts/login/answer", { dialogId: named.prompt!.dialogId, value: "phone" })).status).toBe(200);
		const done = loginOf(await until("phone done", () => ask("phone login", "GET", "/api/app/accounts/login"), (r) => loginOf(r)?.phase === "done" || loginOf(r)?.phase === "failed"))!;
		expect(done.phase).toBe("done");
		const listing = await ask("phone login", "GET", "/api/app/accounts");
		const after = accountNames(listing, FAKE_OAUTH_PROVIDER).map((row) => row.name);
		expect(after.length).toBe(before.length + 1);
		for (const name of before) expect(after).toContain(name);
		const key = await ask("phone tailscale key", "POST", "/api/app/accounts/key", { provider: FAKE_KEY_PROVIDER, key: FAKE_KEY });
		expect(key.status).toBe(200);
		expect(logs.join("\n")).toMatch(/accounts_change \{"surface":"device","device":"dev-qa","provider":"zgw-fake-oauth","action":"login","outcome":"done"\}/);
		expect(logs.join("\n")).not.toMatch(SECRET);
	} finally {
		server.stop(true);
		await service.quiesce("test_end");
		link.stop();
		store.close();
	}
}, 120_000);

test("secrets: no fake key, code or token in any response body, published event, gateway log, process log or the isolated gateway DB", async () => {
	expect(transcript.length).toBeGreaterThan(40);
	for (const row of transcript) expect(row.body).not.toMatch(SECRET);
	for (const event of events) expect(event).not.toMatch(SECRET);
	expect(gatewayLog).toMatch(/accounts_change/);
	expect(gatewayLog).not.toMatch(SECRET);
	expect(h.processLog()).not.toMatch(SECRET);
	const data = join(root, "data");
	expect(existsSync(data)).toBe(true);
	for (const name of readdirSync(data)) expect(readFileSync(join(data, name)).toString("latin1")).not.toMatch(SECRET);
}, 30_000);
