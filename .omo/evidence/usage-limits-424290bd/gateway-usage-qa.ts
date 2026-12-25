// An isolated gateway with made-up accounts, to look at /usage, /claude-account and /gpt-account on its web page.
//   main     a Claude account in use, its login still good
//   resting  a pinned Claude account: its login ran out 11 hours ago and a usage limit holds it, though the limit was reset since
//   siwc     a ChatGPT account signed in with "Continue with ChatGPT"
//   first, second  two ChatGPT accounts of the older sign-in, and two xAI accounts: nobody used them for two days, so their tokens
//            ran out. The engine renews the first of a provider by itself when it starts.
//   ended    a ChatGPT account of the older sign-in whose renewal the provider refuses
// The gateway, the bridge, the engine and the Claude CLI are the real ones. They run in a temp HOME with a Keychain of its own, and
// a local proxy answers for the providers and refuses every other address, so no real account, Keychain or server is touched.
// Usage: bun gateway-usage-qa.ts <source folder of the gateway> <omo of the engine> <folder for the results>; ends when <results>/stop exists.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, watch, writeFileSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { startHarness, waitForLine, within } from "../../../test/contract/harness.ts";

const [source, omoBin, results] = process.argv.slice(2);
if (!source || !omoBin || !results) throw new Error("usage: gateway-usage-qa.ts <source> <omo> <results>");
mkdirSync(results, { recursive: true });
const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-usage-qa-")));
const made = (...parts: string[]) => parts.join("-");
const GOOD = made("made", "up", "main"), OLD = made("made", "up", "old"), NEW = made("made", "up", "new"), PASS = made("made", "up", "pass");
const MAIN_DIR = "1".repeat(32), RESTING_DIR = "2".repeat(32), HOUR = 3_600_000, now = Date.now();
const log: string[] = [];

const openssl = (...args: string[]) => execFileSync("/usr/bin/openssl", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
const hosts = ["api.anthropic.com", "platform.claude.com", "console.anthropic.com", "claude.ai", "claude.com", "mcp-proxy.anthropic.com", "auth.openai.com", "chatgpt.com", "auth.x.ai", "cli-chat-proxy.grok.com"];
writeFileSync(join(root, "leaf.ext"), `subjectAltName=${hosts.map((host) => `DNS:${host}`).join(",")}\n`);
openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "1", "-subj", "/CN=qa ca");
openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "leaf.key", "-out", "leaf.csr", "-subj", "/CN=api.anthropic.com");
openssl("x509", "-req", "-in", "leaf.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "1", "-extfile", "leaf.ext", "-out", "leaf.pem");

const usage = (week: number, fable: number) => ({
	five_hour: { utilization: 0, resets_at: null }, seven_day: { utilization: week, resets_at: new Date(now + 90 * HOUR).toISOString() },
	seven_day_fable: { utilization: fable, resets_at: new Date(now + 90 * HOUR).toISOString() }, extra_usage: { is_enabled: false },
});
const chatgpt = (account: string, issue: string) => ["x", Buffer.from(JSON.stringify({ jti: issue, "https://api.openai.com/auth": { chatgpt_account_id: account } })).toString("base64url"), "y"].join(".");
/** Refresh token to renewed access token of the accounts the engine renews itself. */
const renewals = new Map(["first", "second"].flatMap((name) => [
	[made("made", "up", name, "refresh"), chatgpt(name, "new")] as const,
	[made("made", "up", "xai", name, "refresh"), made("made", "up", "xai", name, "new")] as const,
]));
const provider = Bun.serve({
	port: 0, hostname: "127.0.0.1", tls: { cert: readFileSync(join(root, "leaf.pem")), key: readFileSync(join(root, "leaf.key")) },
	async fetch(request) {
		const path = new URL(request.url).pathname, token = request.headers.get("authorization")?.replace("Bearer ", "");
		const renewed = [...renewals.values()].includes(token ?? "");
		const who = token === GOOD ? "main" : token === OLD ? "resting, old token" : token === NEW ? "resting, new token" : renewed ? "renewed by the engine" : token ? "another token" : "no token";
		const answer = (status: number, body: unknown) => { log.push(`${request.method} ${path} [${who}] -> ${status}`); return Response.json(body, { status }); };
		if (path === "/oauth/token" || path === "/oauth2/token") {
			const sent = new URLSearchParams(await request.text()).get("refresh_token") ?? "";
			const access = renewals.get(sent);
			if (access !== undefined) return answer(200, { access_token: access, refresh_token: `${sent}-next`, expires_in: 36_000, token_type: "Bearer" });
			return answer(401, { error: { code: "refresh_token_reused" } });
		}
		if (path === "/backend-api/wham/usage") return renewed
			? answer(200, { plan_type: "plus", rate_limit: { allowed: true, primary_window: { used_percent: 41, limit_window_seconds: 18_000, reset_at: (now + 3 * HOUR) / 1000 }, secondary_window: { used_percent: 12, limit_window_seconds: 604_800, reset_at: (now + 90 * HOUR) / 1000 } } })
			: answer(401, { error: { code: "no_matching_rule" } });
		if (path === "/v1/billing") return renewed ? answer(200, { config: { creditUsagePercent: 30, currentPeriod: { type: "USAGE_PERIOD_TYPE_WEEKLY", end: new Date(now + 90 * HOUR).toISOString() } } }) : answer(401, { error: "expired" });
		if (path.endsWith("/oauth/token")) {
			const { refresh_token } = await request.json().catch(() => ({})) as { refresh_token?: string };
			return refresh_token === `${OLD}-refresh`
				? answer(200, { token_type: "Bearer", access_token: NEW, refresh_token: `${NEW}-refresh`, expires_in: 28_800, scope: "user:inference user:profile user:sessions:claude_code" })
				: answer(400, { error: "invalid_grant" });
		}
		if (path === "/api/oauth/usage") return token === GOOD ? answer(200, usage(69, 92)) : token === NEW ? answer(200, usage(3, 0)) : answer(401, { type: "error" });
		if (path === "/api/oauth/profile") return answer(200, { account: { uuid: "00000000-0000-4000-8000-000000000001", email: "qa@example.com", has_claude_max: true }, organization: { uuid: "00000000-0000-4000-8000-000000000002", name: "qa", organization_type: "claude_max" } });
		return answer(404, { error: "not here" });
	},
});
const sockets = new Set<Socket>();
const proxy = createServer((client) => {
	sockets.add(client);
	client.once("close", () => sockets.delete(client));
	client.on("error", () => client.destroy());
	client.once("data", (head) => {
		const target = /^CONNECT ([^:\s]+):\d+ /.exec(head.toString("latin1"))?.[1];
		if (target === undefined || !hosts.includes(target)) { log.push(`refused address ${target ?? "(plain http)"}`); client.end("HTTP/1.1 403 Forbidden\r\n\r\n"); return; }
		const upstream = connect(provider.port!, "127.0.0.1", () => { client.write("HTTP/1.1 200 Connection Established\r\n\r\n"); client.pipe(upstream).pipe(client); });
		upstream.on("error", () => client.destroy());
		client.once("close", () => upstream.destroy());
	});
});
await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
const proxyUrl = `http://127.0.0.1:${(proxy.address() as { port: number }).port}`;
const network = { HTTPS_PROXY: proxyUrl, HTTP_PROXY: proxyUrl, NO_PROXY: "127.0.0.1,localhost", NODE_EXTRA_CA_CERTS: join(root, "ca.pem") };

const jwt = ["x", Buffer.from(JSON.stringify({ aud: "https://api.openai.com/v1" })).toString("base64url"), "y"].join(".");
type Saved = ReturnType<typeof saved>;
const saved = (name: string, access: string, refresh: string, expires: number) => ({ name, source: "login", access, refresh, expires });
const [first, second] = ["first", "second"].map((name) => saved(name, chatgpt(name, "old"), made("made", "up", name, "refresh"), now - 48 * HOUR)) as [Saved, Saved];
const xai = ["first", "second"].map((name) => saved(name, made("made", "up", "xai", name, "old"), made("made", "up", "xai", name, "refresh"), now - 48 * HOUR)) as [Saved, Saved];
const flat = ({ access, refresh, expires }: Saved) => ({ type: "oauth", access, refresh, expires });
const managed = { type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: 4102444800000 };
const auth = {
	fake: { type: "api_key", key: "canonical-key" },
	"anthropic-subscription": { ...managed, pinned: "resting", accounts: [
		{ name: "resting", source: "login", store: "claude-cli", dirId: RESTING_DIR, blockReason: "rate_limit", blockedAt: now - 15 * HOUR, blockedUntil: now + 24 * HOUR },
		{ name: "main", source: "login", store: "claude-cli", dirId: MAIN_DIR },
	] },
	"chatgpt-subscription": { ...flat(first), accounts: [
		first, second,
		saved("ended", chatgpt("ended", "old"), made("made", "up", "ended", "refresh"), now - 48 * HOUR),
		{ ...saved("siwc", jwt, "made-up", now + 200 * HOUR), route: "siwc", issuer: "https://auth.example.com", clientId: "made-up", subject: "made-up", scopes: ["chatgpt.tokens.use.direct"], planUsageEnabled: true },
	] },
	xai: { ...flat(xai[0]), accounts: xai },
};
const realKeychains = () => execFileSync("/usr/bin/security", ["list-keychains"], { encoding: "utf8" }) + execFileSync("/usr/bin/security", ["default-keychain"], { encoding: "utf8" });
const before = realKeychains();

const h = await startHarness({
	omoBin, inheritedEnv: { ...process.env, ...network },
	agentFiles: {
		"auth.json": JSON.stringify(auth),
		[`anthropic-subscription-claude/${MAIN_DIR}/.claude.json`]: "{}", [`anthropic-subscription-claude/${RESTING_DIR}/.claude.json`]: "{}",
	},
});
let gateway: Bun.Subprocess<"ignore", "pipe", "pipe"> | undefined;
try {
	const home = join(dirname(h.home), "home"), keychain = join(home, "Library/Keychains/login.keychain-db");
	const security = (...args: string[]) => execFileSync("/usr/bin/security", args, { env: { HOME: home, USER: process.env.USER, PATH: "/usr/bin:/bin" }, stdio: ["ignore", "pipe", "pipe"] });
	mkdirSync(dirname(keychain), { recursive: true });
	mkdirSync(join(home, "Library/Preferences"), { recursive: true });
	security("create-keychain", "-p", PASS, keychain);
	security("list-keychains", "-d", "user", "-s", keychain);
	security("default-keychain", "-d", "user", "-s", keychain);
	security("set-keychain-settings", keychain);
	for (const [dirId, access, expiresAt] of [[MAIN_DIR, GOOD, now + 6 * HOUR], [RESTING_DIR, OLD, now - 11 * HOUR]] as const) {
		const dir = join(h.agentDir, "anthropic-subscription-claude", dirId);
		const service = `Claude Code-credentials-${new Bun.CryptoHasher("sha256").update(dir.normalize("NFC")).digest("hex").slice(0, 8)}`;
		security("add-generic-password", "-U", "-a", process.env.USER!, "-s", service, "-w", JSON.stringify({ claudeAiOauth: { accessToken: access, refreshToken: `${access}-refresh`, expiresAt, refreshTokenExpiresAt: now + 500 * HOUR, scopes: ["user:inference", "user:profile"], subscriptionType: "max" } }));
	}
	const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = probe.port!;
	await probe.stop(true);
	gateway = Bun.spawn([process.execPath, join(source, "src/main.ts")], {
		cwd: source, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: {
			...process.env, ...network, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), HOME: home, ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"),
			ZIGMINI_HOME: h.home, ZGW_HOME: h.home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_DATA_DIR: join(root, "data"), ZGW_OMO_URL: h.url,
			ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"), ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
			ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "", ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "",
		},
	});
	let gatewayLog = "";
	const line = waitForLine(gateway, /zigmini-gateway listening/, "gateway", 30_000, (text) => { gatewayLog += text; });
	await line.ready;
	console.log(`READY http://127.0.0.1:${port}/`);
	writeFileSync(join(results, "url.txt"), `http://127.0.0.1:${port}/`);
	const stop = join(results, "stop");
	await within(new Promise<void>((resolve) => {
		const watcher = watch(results, () => { if (existsSync(stop)) { watcher.close(); resolve(); } });
		if (existsSync(stop)) { watcher.close(); resolve(); }
	}), "the stop file", 25 * 60_000);
	security("delete-keychain", keychain);
} finally {
	gateway?.kill("SIGTERM");
	await gateway?.exited;
	await h.stop();
	for (const socket of sockets) socket.destroy();
	proxy.close();
	await provider.stop(true);
	rmSync(root, { recursive: true, force: true });
	const same = realKeychains() === before;
	log.push(`real Keychain list unchanged: ${same}`, `model requests to Claude: ${log.filter((entry) => entry.includes("/v1/messages")).length}`);
	writeFileSync(join(results, "requests.txt"), `${log.join("\n")}\n`);
	console.log(`CLEANED keychains-unchanged=${same} root-left=${existsSync(root)}`);
}
process.exit(0);
