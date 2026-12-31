// Bug 966 on the real path (bun src/main.ts over the real bridge and the pinned engine): the numbers of the subscription usage are the
// places the settings give the accounts. The engine keeps a move beside the accounts in auth.json, so only the engine itself can show
// that the gateway reads it in the same way. Accounts, tokens and the provider's answers are made up; no request leaves this computer.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import type { UsageView } from "../../src/usage-api.ts";
import { type ProviderProxy, startProviderProxy } from "../fixtures/provider-proxy.ts";
import { freePort, type Harness, startHarness, waitForLine, within } from "./harness.ts";

const ROOT = join(import.meta.dir, "../..");
const CLAUDE = "anthropic-subscription", CHATGPT = "chatgpt-subscription", FAR = 4_102_444_800_000;
const USED: Readonly<Record<string, number>> = { first: 12, second: 34, third: 56 };
const token = (name: string) => ["x", Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: name } })).toString("base64url"), "y"].join(".");
const saved = (name: string) => ({ name, source: "login", access: token(name), refresh: `fake-refresh-${name}`, expires: FAR });
/** Accounts of the Claude CLI without a sign-in on this computer: their usage cannot be read, and they keep their numbers. */
const cli = (name: string, digit: string) => ({ name, store: "claude-cli", dirId: digit.repeat(32), source: "login" });

let root = "";
let proxy: ProviderProxy | undefined;
let h: Harness;
let gateway: Subprocess<"ignore", "pipe", "pipe"> | undefined;
let drained: Promise<void> | undefined;
let socket: WebSocket | undefined;
const webPort = freePort();
const asked: string[] = [];
let changes = 0;
let heard = () => {};

async function startGateway(): Promise<void> {
	gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], {
		cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: {
			...process.env, ...proxy!.env, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), HOME: root,
			ZIGMINI_HOME: h.home, ZGW_HOME: h.home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort), ZGW_OMO_AGENT_DIR: h.agentDir,
			ZGW_DATA_DIR: join(root, "data"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
			ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
			ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "", ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "",
		},
	});
	const monitor = waitForLine(gateway, /zigmini-gateway listening/, "gateway", 30_000, () => {});
	drained = monitor.drained;
	await monitor.ready;
	const ready = Promise.withResolvers<void>();
	socket = new WebSocket(`ws://127.0.0.1:${webPort}/ws`);
	socket.addEventListener("open", () => socket!.send(JSON.stringify({ type: "hello" })));
	socket.addEventListener("error", () => ready.reject(new Error("gateway websocket failed")));
	socket.addEventListener("message", (message) => {
		const event = JSON.parse(String(message.data)) as { type: string; data?: { omo?: string; status?: string } };
		if ((event.type === "state.snapshot" && event.data?.omo === "ready") || (event.type === "omo.status" && event.data?.status === "ready")) ready.resolve();
		if (event.type !== "accounts.updated") return;
		changes++;
		heard();
	});
	await within(ready.promise, "gateway OMO ready", 30_000);
}

async function stopGateway(): Promise<void> {
	socket?.close();
	gateway?.kill("SIGTERM");
	await gateway?.exited;
	await drained;
}

/** The accounts routes are for this computer's own user, so a process of that user asks (src/owner-guard.ts). */
async function ask<T>(path: string, body?: unknown): Promise<T> {
	const proc = Bun.spawn(["curl", "-sS", "--fail-with-body", ...(body === undefined ? [] : ["-X", "POST", "-H", "content-type: application/json", "--data-binary", JSON.stringify(body)]),
		`http://127.0.0.1:${webPort}${path}`], { stdout: "pipe", stderr: "pipe" });
	const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
	if (code !== 0) throw new Error(`${path}: ${out}`);
	return JSON.parse(out) as T;
}

/** Changes the accounts and waits until the gateway has told its clients. */
async function change(path: string, body: unknown): Promise<void> {
	const told = new Promise<void>((resolve) => { heard = resolve; });
	await ask(path, body);
	await within(told, `accounts.updated after ${path}`, 10_000);
}

const settings = async () => {
	const { providers } = await ask<{ providers: { id: string; accounts?: { name: string }[] }[] }>("/api/accounts");
	return Object.fromEntries([CLAUDE, CHATGPT].map((id) => [id, providers.find((row) => row.id === id && (row.accounts?.length ?? 0) > 0)?.accounts?.map(({ name }, index) => `${index + 1} ${name}`)]));
};
const usage = async () => (await (await fetch(`http://127.0.0.1:${webPort}/api/usage`)).json() as UsageView).accounts;
const shown = async () => {
	const accounts = await usage();
	return Object.fromEntries(([[CLAUDE, "claude"], [CHATGPT, "chatgpt"]] as const).map(([id, provider]) => [id, accounts.filter((row) => row.provider === provider).map(({ number, name }) => `${number} ${name}`)]));
};
const used = async () => (await usage()).flatMap(({ provider, windows }) => provider === "chatgpt" ? [windows[0]?.usedPercent] : []);

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-accounts-order-")));
	proxy = await startProviderProxy(join(root, "proxy"), ["chatgpt.com"], (request, url) => {
		const name = Object.keys(USED).find((account) => request.headers.get("authorization") === `Bearer ${token(account)}`);
		asked.push(`${url.pathname} ${name}`);
		return Response.json({ rate_limit: { primary_window: { used_percent: USED[name ?? ""], limit_window_seconds: 604_800, reset_at: Date.now() / 1000 + 90_000 } } });
	});
	h = await startHarness({ fakeAuth: true, inheritedEnv: { ...process.env, ...proxy.env }, agentFiles: { "auth.json": JSON.stringify({
		[CLAUDE]: { type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: FAR, accounts: [cli("one", "1"), cli("two", "2")] },
		[CHATGPT]: { ...saved("first"), type: "oauth", accounts: [saved("first"), saved("second"), saved("third")] },
	}) } });
	await startGateway();
}, 120_000);

afterAll(async () => {
	await stopGateway();
	await h?.stop();
	await proxy?.close();
	if (root !== "" && root.startsWith(realpathSync(tmpdir()))) rmSync(root, { recursive: true, force: true });
}, 120_000);

test("a move in the settings gives the usage the same numbers at once, without asking the provider again, also after a restart", async () => {
	const start = { [CLAUDE]: ["1 one", "2 two"], [CHATGPT]: ["1 first", "2 second", "3 third"] };
	expect([await settings(), await shown(), await used()]).toEqual([start, start, [12, 34, 56]]);
	const reads = () => asked.filter((line) => line.startsWith("/backend-api/wham/usage")).length;
	const before = reads();
	await change("/api/accounts/order", { provider: CHATGPT, names: ["third", "first", "second"] });
	await change("/api/accounts/order", { provider: CLAUDE, names: ["two"] });
	const moved = { [CLAUDE]: ["1 two", "2 one"], [CHATGPT]: ["1 third", "2 first", "3 second"] };
	expect([await settings(), await shown(), await used()]).toEqual([moved, moved, [56, 12, 34]]);
	expect(reads()).toBe(before);
	await stopGateway();
	await startGateway();
	expect([await settings(), await shown(), await used()]).toEqual([moved, moved, [56, 12, 34]]);
	await change("/api/accounts/remove", { provider: CHATGPT, name: "third" });
	const left = { ...moved, [CHATGPT]: ["1 first", "2 second"] };
	expect([await settings(), await shown(), await used()]).toEqual([left, left, [12, 34]]);
	expect(changes).toBe(3);
}, 120_000);
