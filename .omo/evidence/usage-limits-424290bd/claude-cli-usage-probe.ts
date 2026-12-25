// Does the real Claude CLI renew an expired login by itself when it is asked for the usage only (`get_usage`), without a model
// request? The CLI runs with a made-up login in a temp HOME, and a local proxy answers every address, so no real account, no real
// Keychain and no outside server is touched: a stand-in `security` tool on PATH keeps the items in the temp folder.
// Usage: bun claude-cli-usage-probe.ts <node_modules folder of the engine>
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const engine = process.argv[2];
if (!engine) throw new Error("name the node_modules folder of the engine");
const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-cli-usage-probe-")));
const made = (...parts: string[]) => parts.join("-");
const OLD = made("made", "up", "old", "access"), NEW = made("made", "up", "new", "access");
const OLD_REFRESH = made("made", "up", "old", "refresh"), NEW_REFRESH = made("made", "up", "new", "refresh");
const HOUR = 3_600_000;

const openssl = (...args: string[]) => execFileSync("/usr/bin/openssl", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
const hosts = ["api.anthropic.com", "platform.claude.com", "console.anthropic.com", "claude.ai", "claude.com", "mcp-proxy.anthropic.com", "statsig.anthropic.com"];
writeFileSync(join(root, "leaf.ext"), `subjectAltName=${hosts.map((host) => `DNS:${host}`).join(",")}\n`);
openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "1", "-subj", "/CN=probe ca");
openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "leaf.key", "-out", "leaf.csr", "-subj", "/CN=api.anthropic.com");
openssl("x509", "-req", "-in", "leaf.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "1", "-extfile", "leaf.ext", "-out", "leaf.pem");

const tools = join(root, "tools"), items = join(root, "items.json"), toolLog = join(root, "security.log");
mkdirSync(tools);
writeFileSync(join(tools, "security"), `#!${process.execPath}
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require("node:fs");
let args = process.argv.slice(2);
if (args[0] === "-i") args = (readFileSync(0, "utf8").match(/"[^"]*"|\\S+/g) ?? []).map((part) => part.replace(/^"|"$/g, ""));
appendFileSync(${JSON.stringify(toolLog)}, args[0] + "\\n");
if (process.env.PROBE_NO_KEYCHAIN) { console.error("security: A default keychain could not be found."); process.exit(36); }
const items = existsSync(${JSON.stringify(items)}) ? JSON.parse(readFileSync(${JSON.stringify(items)}, "utf8")) : {};
const value = (flag) => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
const key = value("-s") + "/" + value("-a");
if (args[0] === "add-generic-password") { items[key] = value("-X") === undefined ? value("-w") : Buffer.from(value("-X"), "hex").toString("utf8"); writeFileSync(${JSON.stringify(items)}, JSON.stringify(items)); }
else if (args[0] === "find-generic-password") { if (items[key] === undefined) { console.error("security: The specified item could not be found in the keychain."); process.exit(44); } console.log(args.includes("-w") ? items[key] : "keychain: probe"); }
else if (args[0] === "delete-generic-password") { delete items[key]; writeFileSync(${JSON.stringify(items)}, JSON.stringify(items)); }
`, { mode: 0o755 });

let seen: string[] = [];
let refuseRefresh = false;
let profileKnown = true;
const bearer = (request: Request) => {
	const value = request.headers.get("authorization");
	return value === null ? "no token" : value === `Bearer ${OLD}` ? "old token" : value === `Bearer ${NEW}` ? "new token" : "another token";
};
const server = Bun.serve({
	port: 0,
	hostname: "127.0.0.1",
	tls: { cert: readFileSync(join(root, "leaf.pem")), key: readFileSync(join(root, "leaf.key")) },
	async fetch(request) {
		const url = new URL(request.url);
		const at = `${request.method} ${request.headers.get("host")}${url.pathname}`;
		const answer = (status: number, body: unknown) => {
			seen.push(`${at} [${bearer(request)}] -> ${status}`);
			return Response.json(body, { status });
		};
		if (url.pathname.endsWith("/oauth/token")) {
			const body = await request.json().catch(() => ({})) as { grant_type?: string; refresh_token?: string };
			seen.push(`  grant ${body.grant_type}, refresh token ${body.refresh_token === OLD_REFRESH ? "old" : body.refresh_token === NEW_REFRESH ? "new" : "another"}`);
			if (refuseRefresh) return answer(400, { error: "invalid_grant", error_description: "Refresh token not found or invalid" });
			return answer(200, { token_type: "Bearer", access_token: NEW, refresh_token: NEW_REFRESH, expires_in: 28_800, scope: "user:inference user:profile user:sessions:claude_code user:mcp_servers user:file_upload" });
		}
		if (url.pathname === "/api/oauth/usage") {
			if (bearer(request) !== "new token") return answer(401, { type: "error", error: { type: "authentication_error", message: "expired" } });
			const resets = new Date(Date.now() + 24 * HOUR).toISOString();
			return answer(200, { five_hour: { utilization: 0, resets_at: null }, seven_day: { utilization: 3, resets_at: resets }, extra_usage: { is_enabled: false } });
		}
		if (url.pathname === "/api/oauth/profile" && profileKnown)
			return answer(200, { account: { uuid: "00000000-0000-4000-8000-000000000001", email: "probe@example.com", display_name: "probe", has_claude_max: true }, organization: { uuid: "00000000-0000-4000-8000-000000000002", name: "probe", organization_type: "claude_max", rate_limit_tier: "default_claude_max_20x" } });
		return answer(404, { error: "not here" });
	},
});
const sockets = new Set<Socket>();
const proxy = createServer((client) => {
	sockets.add(client);
	client.once("close", () => sockets.delete(client));
	client.on("error", () => client.destroy());
	client.once("data", (head) => {
		const target = /^CONNECT ([^:\s]+):(\d+) /.exec(head.toString("latin1"))?.[1];
		if (target === undefined || !hosts.includes(target)) {
			seen.push(`refused address ${target ?? "(no CONNECT)"}`);
			client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
			return;
		}
		const upstream = connect(server.port!, "127.0.0.1", () => {
			client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
			client.pipe(upstream).pipe(client);
		});
		upstream.on("error", () => client.destroy());
		client.once("close", () => upstream.destroy());
	});
});
await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
const proxyUrl = `http://127.0.0.1:${(proxy.address() as { port: number }).port}`;

const { query } = await import(join(engine, "@anthropic-ai/claude-agent-sdk/sdk.mjs")) as { query: (input: unknown) => any };

interface Case { readonly store: "keychain" | "file"; readonly refused?: boolean; readonly noProfile?: boolean }
const stores: { claudeAiOauth?: { accessToken?: string; refreshToken?: string; expiresAt?: number } }[] = [];

async function run(name: string, { store, refused = false, noProfile = false }: Case): Promise<void> {
	seen = [];
	refuseRefresh = refused;
	profileKnown = !noProfile;
	rmSync(toolLog, { force: true });
	const expiresAt = Date.now() - 11 * HOUR;
	const home = join(root, name), configDir = join(home, "account");
	mkdirSync(configDir, { recursive: true });
	const file = join(configDir, ".credentials.json");
	const service = `Claude Code-credentials-${new Bun.CryptoHasher("sha256").update(configDir.normalize("NFC")).digest("hex").slice(0, 8)}/probe`;
	const login = JSON.stringify({ claudeAiOauth: { accessToken: OLD, refreshToken: OLD_REFRESH, expiresAt, refreshTokenExpiresAt: Date.now() + 500 * HOUR, scopes: ["user:inference", "user:profile", "user:sessions:claude_code"], subscriptionType: "max", rateLimitTier: "default_claude_max_20x" } });
	if (store === "file") writeFileSync(file, login, { mode: 0o600 });
	else writeFileSync(items, JSON.stringify({ [service]: login }));
	const abortController = new AbortController();
	const started = Date.now();
	const handle = query({
		prompt: (async function* () { await new Promise((resolve) => abortController.signal.addEventListener("abort", resolve, { once: true })); })(),
		options: {
			abortController, cwd: configDir, maxTurns: 1, persistSession: false, settingSources: [], strictMcpConfig: true, systemPrompt: "", tools: [],
			env: { HOME: home, PATH: `${tools}:/usr/bin:/bin`, ...(store === "file" ? { PROBE_NO_KEYCHAIN: "1" } : {}), TMPDIR: root, USER: "probe", CLAUDE_CONFIG_DIR: configDir, NO_COLOR: "1", HTTPS_PROXY: proxyUrl, HTTP_PROXY: proxyUrl, NODE_EXTRA_CA_CERTS: join(root, "ca.pem") },
		},
	});
	let outcome: string;
	try {
		const usage = await handle.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true });
		outcome = JSON.stringify({ rate_limits_available: usage.rate_limits_available, five_hour: usage.rate_limits?.five_hour?.utilization, seven_day: usage.rate_limits?.seven_day?.utilization });
	} catch (error) {
		outcome = `error ${error instanceof Error ? error.message : String(error)}`;
	}
	const ms = Date.now() - started;
	handle.close();
	abortController.abort();
	const text = store === "file" ? readFileSync(file, "utf8") : (JSON.parse(readFileSync(items, "utf8")) as Record<string, string>)[service] ?? "{}";
	const stored = (JSON.parse(text) as (typeof stores)[number]).claudeAiOauth;
	const calls = existsSync(toolLog) ? readFileSync(toolLog, "utf8").trim().split("\n") : [];
	console.log(`== ${name}`);
	console.log(`answer: ${outcome} (${ms} ms)`);
	for (const line of seen) console.log(line);
	console.log(`stored login: access ${stored?.accessToken === NEW ? "new" : stored?.accessToken === OLD ? "old" : "none"}, refresh ${stored?.refreshToken === NEW_REFRESH ? "new" : stored?.refreshToken === OLD_REFRESH ? "old" : "none"}, expired ${(stored?.expiresAt ?? 0) <= Date.now()}`);
	console.log(`stand-in security tool: ${calls.length} calls (${[...new Set(calls)].join(", ")}); a credential file beside the Keychain item: ${store === "keychain" && existsSync(file)}`);
	console.log(`model requests: ${seen.filter((line) => line.includes("/v1/messages")).length}\n`);
}

try {
	await run("keychain", { store: "keychain" });
	await run("file", { store: "file" });
	await run("file-without-profile", { store: "file", noProfile: true });
	await run("keychain-refused", { store: "keychain", refused: true });
} finally {
	for (const socket of sockets) socket.destroy();
	proxy.close();
	await server.stop(true);
	rmSync(root, { recursive: true, force: true });
}
process.exit(0);
