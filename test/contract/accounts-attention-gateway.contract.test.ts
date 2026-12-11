// Web onboarding todo 16: the re-login notice on the real gateway path (bun src/main.ts over the real bridge and the pinned engine
// with the fake sign-in providers). A seeded Claude CLI slot that must sign in again is on the notice once a client reads the accounts
// status after engine ready, as the web header does (web/accounts.js); engine ready alone opens no accounts session (follow-up 20, C3). A key
// set through POST /api/accounts/key that the engine has on record as rejected puts the key provider on the notice too. The engine sends
// no auth_accounts_changed for login_api_key (connection-handler.js case "login_api_key"), so only the gateway's own change hook can
// bring that update; the test waits on the gateway's events with bounds, never on a time.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import { ACCOUNTS_ATTENTION } from "../../src/protocol.ts";
import { FAKE_KEY, FAKE_KEY_PROVIDER } from "../fixtures/fake-oauth-provider.ts";
import { type Harness, startHarness, waitForLine, within } from "./harness.ts";

const ROOT = join(import.meta.dir, "../..");
const CLAUDE = "anthropic-subscription";
/** A Claude CLI slot as the engine stores it after an expired login; no key for the key provider yet. */
const SEEDED_AUTH = JSON.stringify({
	[CLAUDE]: {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: 4102444800000,
		accounts: [{ name: "default", store: "claude-cli", dirId: "0123456789abcdef0123456789abcdef", signInRequired: "login_expired" }],
	},
});
const INSTALLATION_KEY = randomBytes(32).toString("hex");
/**
 * The engine's health sidecar beside auth.json with an auth_error verdict on the key the test sets later (slot "default", the name a
 * first key gets, pi-ai auth/pool/slots.js DEFAULT_SLOT_NAME). The engine applies an auth_error block only while its credentialRevision
 * is the HMAC of the slot's current key material (credential-pool/state-store.js applicableStoredState, storedCredentialRevision), so the
 * block shows once that key is stored. A set key is added beside an existing one, never replacing it (observed in run c6: auth.json held
 * both keys), which is why the test starts without a key.
 */
const SEEDED_POOL_STATE = JSON.stringify({
	schemaVersion: 1, installationKey: INSTALLATION_KEY,
	providers: { [FAKE_KEY_PROVIDER]: { lanes: { stored: { slots: { default: {
		stateVersion: 1, blockReason: "auth_error", blockedUntil: 4102444800000,
		credentialRevision: createHmac("sha256", INSTALLATION_KEY).update(`${FAKE_KEY_PROVIDER}\0default\0${FAKE_KEY}\0\0`).digest("hex"),
	} } } } } },
});

let root = "";
let h: Harness;
let gateway: Subprocess<"ignore", "pipe", "pipe"> | undefined;
let drained: Promise<void> | undefined;
let socket: WebSocket | undefined;
let webPort = 0;
let gatewayLog = "";
const frames: string[] = [];
const notices: string[][] = [];
let shown: string[] = [];
/**
 * Todo 17: every frame that changed the notice this client shows (the hello state.snapshot or an accounts.attention event). The notice
 * may reach the client either way: an event when it changes after the hello, the snapshot when it changed before.
 */
const changes: string[][] = [];
const show = (next: string[]) => {
	if (JSON.stringify(next) !== JSON.stringify(shown)) changes.push(next);
	shown = next;
};
const waiters: (() => void)[] = [];
const wake = () => { for (const waiter of [...waiters]) waiter(); };
const ids = (data: unknown) => ((data as { providers?: { id: string }[] } | undefined)?.providers ?? []).map((provider) => provider.id);

function until(label: string, pred: () => boolean, timeoutMs: number): Promise<void> {
	if (pred()) return Promise.resolve();
	return within(new Promise<void>((resolve) => {
		const check = () => {
			if (!pred()) return;
			waiters.splice(waiters.indexOf(check), 1);
			resolve();
		};
		waiters.push(check);
	}), `${label} (shown ${JSON.stringify(shown)}, notices ${JSON.stringify(notices)}; gateway: ${gatewayLog.split("\n").filter((line) => /accounts|attention/.test(line)).slice(-8).join(" | ")})`, timeoutMs);
}

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-attention-gw-")));
	h = await startHarness({ fakeAuth: true, agentFiles: { "auth.json": SEEDED_AUTH, "credential-pool-state.json": SEEDED_POOL_STATE } });
	const probe = () => {
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
		const port = server.port as number;
		server.stop(true);
		return port;
	};
	webPort = probe();
	gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], {
		cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: {
			...process.env, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), HOME: root,
			ZIGMINI_HOME: h.home, ZGW_HOME: h.home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort),
			ZGW_DATA_DIR: join(root, "data"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
			ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
			ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "",
			ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "", ZGW_NOTION_TOKEN_FILE: join(root, "no-notion-token"), ZGW_SCHEDULE_FILE: join(root, "schedule.json"),
		},
	});
	const monitor = waitForLine(gateway, /zigmini-gateway listening/, "attention gateway", 30_000, (text) => { gatewayLog += text; });
	drained = monitor.drained;
	await monitor.ready;
	const ready = Promise.withResolvers<void>();
	socket = new WebSocket(`ws://127.0.0.1:${webPort}/ws`);
	socket.addEventListener("open", () => socket!.send(JSON.stringify({ type: "hello" })));
	socket.addEventListener("error", () => ready.reject(new Error("gateway websocket failed")));
	socket.addEventListener("message", (message) => {
		const text = String(message.data);
		frames.push(text);
		const event = JSON.parse(text) as { type: string; data?: { omo?: string; status?: string; accountsAttention?: unknown } };
		if (event.type === "state.snapshot" && event.data?.accountsAttention !== undefined) show(ids(event.data.accountsAttention));
		if (event.type === ACCOUNTS_ATTENTION) {
			show(ids(event.data));
			notices.push(shown);
		}
		if ((event.type === "state.snapshot" && event.data?.omo === "ready") || (event.type === "omo.status" && event.data?.status === "ready")) ready.resolve();
		wake();
	});
	await within(ready.promise, "gateway OMO ready", 30_000);
}, 120_000);

afterAll(async () => {
	socket?.close();
	gateway?.kill("SIGTERM");
	await gateway?.exited;
	await drained;
	await h?.stop();
	if (root !== "" && root.startsWith(realpathSync(tmpdir()))) rmSync(root, { recursive: true, force: true });
}, 120_000);

// Follow-up 20 (C3, operator decision R): a background read never opens the accounts session, because an open session nobody asked for
// counts as an extra engine session and blocks bridge maintenance (native_owner_unverified). The service makes the accounts folder
// right before its open_session (src/accounts/service.ts open), so a missing folder proves no open. The engine-ready refresh starts in
// the same tick that sends omo.status ready, so it has run by the time this client has seen ready.
test("engine ready opens no accounts session; the first client status read puts the seeded Claude CLI slot on the notice once", async () => {
	const accountsDir = join(h.home, "run", "accounts");
	expect(existsSync(accountsDir)).toBe(false);
	expect(changes).toEqual([]);
	const read = await fetch(`http://127.0.0.1:${webPort}/api/accounts/status`);
	expect(read.status).toBe(200);
	expect(((await read.json()) as { providers?: { id: string; state: string }[] }).providers?.find((provider) => provider.id === CLAUDE)?.state).toBe("needs_attention");
	await until("the notice", () => shown.includes(CLAUDE), 15_000);
	expect(existsSync(accountsDir)).toBe(true);
	expect(shown).toEqual([CLAUDE]);
	// Delivered exactly once, as an accounts.attention event after the read.
	expect(changes).toEqual([[CLAUDE]]);
	expect(notices).toEqual([[CLAUDE]]);
}, 120_000);

// The bound only ends a failing run; it is far below the 60 s the todo 8 run waited for an event that never came for a key set.
test("a key set through POST /api/accounts/key that the engine holds as rejected updates the notice without an engine event", async () => {
	const before = notices.length;
	const proc = Bun.spawn(["curl", "-sS", "-X", "POST", "-H", "content-type: application/json", "--data-binary", "@-", "-w", "\n%{http_code}",
		`http://127.0.0.1:${webPort}/api/accounts/key`], { stdin: new TextEncoder().encode(JSON.stringify({ provider: FAKE_KEY_PROVIDER, key: FAKE_KEY })), stdout: "pipe", stderr: "pipe" });
	const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
	expect(code).toBe(0);
	expect(Number(out.slice(out.lastIndexOf("\n") + 1))).toBe(200);
	expect(out).not.toContain(FAKE_KEY);
	const read = await fetch(`http://127.0.0.1:${webPort}/api/accounts/status`);
	const accounts = await read.json() as { providers?: { id: string; state: string }[] };
	expect(accounts.providers?.find((provider) => provider.id === FAKE_KEY_PROVIDER)?.state).toBe("needs_attention");
	const started = performance.now();
	await until("the key provider on the notice", () => notices.length > before && shown.includes(FAKE_KEY_PROVIDER), 15_000);
	console.log(`ATTENTION_UPDATE_MS ${Math.round(performance.now() - started)}`);
	expect(shown).toEqual([CLAUDE, FAKE_KEY_PROVIDER]);
	expect(frames.join("\n")).not.toContain(FAKE_KEY);
	expect(gatewayLog).not.toContain(FAKE_KEY);
	expect(h.processLog()).not.toContain(FAKE_KEY);
	for (const file of readdirSync(join(root, "data"))) expect(readFileSync(join(root, "data", file), "latin1")).not.toContain(FAKE_KEY);
}, 120_000);
