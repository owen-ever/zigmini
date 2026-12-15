// Bug 609: one of two Claude accounts sits out the engine's 15-minute auth re-probe (credential-pool/auth-reprobe.js) while the other
// one serves. On the real gateway path (bun src/main.ts over the real bridge and the pinned engine) Claude stays usable: the status
// reads "ok", /api/health says ready with no account needing the user, and only the blocked account's own row shows its block.
// Before the fix one blocked account turned the whole provider into needs_attention and the gateway into "not ready".
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import { type Harness, startHarness, waitForLine, within } from "./harness.ts";

const ROOT = join(import.meta.dir, "../..");
const CLAUDE = "anthropic-subscription";
const BLOCKED_DIR = "0123456789abcdef0123456789abcdef";
const BLOCKED_AT = 4102443900000;
/**
 * Two Claude CLI slots as the engine stores them: "blocked" carries an auth_error verdict of this engine (authVerdict matches its dir
 * and block time, so the listing keeps the block: anthropic-subscription/accounts.js isForeignAuthBlock) with a re-probe time in the
 * future; "serving" has no block.
 */
const SEEDED_AUTH = JSON.stringify({
	[CLAUDE]: {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: 4102444800000,
		accounts: [
			{ name: "blocked", store: "claude-cli", dirId: BLOCKED_DIR, blockReason: "auth_error", blockedAt: BLOCKED_AT, blockedUntil: 4102444800000,
				authVerdict: { dirId: BLOCKED_DIR, at: BLOCKED_AT } },
			{ name: "serving", store: "claude-cli", dirId: "fedcba9876543210fedcba9876543210" },
		],
	},
});

let root = "";
let h: Harness;
let gateway: Subprocess<"ignore", "pipe", "pipe"> | undefined;
let drained: Promise<void> | undefined;
let socket: WebSocket | undefined;
let webPort = 0;
let gatewayLog = "";

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-partial-block-")));
	h = await startHarness({ fakeAuth: true, agentFiles: { "auth.json": SEEDED_AUTH } });
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	webPort = server.port as number;
	server.stop(true);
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
	const monitor = waitForLine(gateway, /zigmini-gateway listening/, "partial block gateway", 30_000, (text) => { gatewayLog += text; });
	drained = monitor.drained;
	await monitor.ready;
	const ready = Promise.withResolvers<void>();
	socket = new WebSocket(`ws://127.0.0.1:${webPort}/ws`);
	socket.addEventListener("open", () => socket!.send(JSON.stringify({ type: "hello" })));
	socket.addEventListener("error", () => ready.reject(new Error("gateway websocket failed")));
	socket.addEventListener("message", (message) => {
		const event = JSON.parse(String(message.data)) as { type: string; data?: { omo?: string; status?: string } };
		if ((event.type === "state.snapshot" && event.data?.omo === "ready") || (event.type === "omo.status" && event.data?.status === "ready")) ready.resolve();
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

test("one blocked Claude account beside a serving one keeps Claude ok and the gateway ready; the block shows on its own row", async () => {
	const listing = await (await fetch(`http://127.0.0.1:${webPort}/api/accounts`)).json() as
		{ providers?: { id: string; authType: string; accounts: { name: string; blocked?: boolean; blockedReason?: string }[] }[] };
	const rows = listing.providers?.find((provider) => provider.id === CLAUDE && provider.authType === "oauth")?.accounts ?? [];
	expect(rows.map((row) => [row.name, row.blocked === true, row.blockedReason ?? null]), gatewayLog.split("\n").filter((line) => /accounts/.test(line)).slice(-8).join(" | "))
		.toEqual([["blocked", true, "auth_error"], ["serving", false, null]]);
	const status = await (await fetch(`http://127.0.0.1:${webPort}/api/accounts/status`)).json() as { ready?: boolean; providers?: { id: string; state: string }[] };
	expect(status.providers?.find((provider) => provider.id === CLAUDE)?.state).toBe("ok");
	expect(status.ready).toBe(true);
	const health = await (await fetch(`http://127.0.0.1:${webPort}/api/health`)).json() as { accounts?: unknown };
	expect(health.accounts).toEqual({ ready: true, needsAttention: false });
}, 120_000);
