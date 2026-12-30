// Improvement 889: the connection test of a ChatGPT account on the real gateway path (bun src/main.ts over the real bridge and the engine
// under test): one request, with exactly the chosen account. The engine says itself whether it can test these accounts (`testable` in
// get_provider_accounts), so one of the two tests runs on every engine.
// models.json leads the model requests to a fake ChatGPT on this computer. The engine's usage poll has a fixed address, so the provider
// proxy brings chatgpt.com to the same fake: no token leaves this computer, and a request that ignored models.json is seen too.
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import { artifactPin, contractEngineRoot, isArtifactTree } from "../fixtures/contract-engine.ts";
import { FAKE_KEY, FAKE_KEY_PROVIDER } from "../fixtures/fake-oauth-provider.ts";
import { type ProviderProxy, startProviderProxy } from "../fixtures/provider-proxy.ts";
import { freePort, type Harness, startHarness, waitForLine, within } from "./harness.ts";

const ROOT = join(import.meta.dir, "../..");
const CHATGPT = "chatgpt-subscription";
const EXPIRES = 4102444800000;
const PROVIDER_WORDS = "zgw fake words of the provider";
/** How the engine words a usage limit itself (pi-ai api/chatgpt-usage-limit.ts); no surface shows that text either. */
const LIMIT_WORDS = "hit your ChatGPT usage limit";

const account = (name: string, workspace: string) => ({
	name, source: "login", refresh: `fake-refresh-${workspace}`, expires: EXPIRES,
	access: ["x", Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: workspace } })).toString("base64url"), "y"].join("."),
});
const TEAM = account("team-a", "fake-workspace-1");
const SPARE = account("spare", "fake-workspace-2");
const STORED = {
	type: "oauth", access: TEAM.access, refresh: TEAM.refresh, expires: EXPIRES,
	accounts: [TEAM, SPARE], pinned: TEAM.name, order: [TEAM.name, SPARE.name],
};
const SECRETS = [TEAM.access, SPARE.access, TEAM.refresh, SPARE.refresh, "fake-workspace-1", "fake-workspace-2", PROVIDER_WORDS, LIMIT_WORDS];

interface Sent { readonly method: string; readonly url: string; readonly token: string | null; readonly account: string | null; readonly body: { model?: string; stream?: boolean; input?: { role?: string }[] } }
interface Listed { readonly name: string; readonly pinned: boolean; readonly blocked?: boolean; readonly canTest?: boolean }
interface Tested { readonly error?: string; readonly check?: { readonly model: string; readonly outcome: string; readonly reason?: string } }

/** Every request the fake ChatGPT got, except the engine's usage polls. */
const sent: Sent[] = [];
const answers: string[] = [];
let limited = false;
let root = "";
let base = "";
let fake: ReturnType<typeof Bun.serve> | undefined;
let proxy: ProviderProxy | undefined;
let h: Harness | undefined;
let gateway: Subprocess<"ignore", "pipe", "pipe"> | undefined;
let drained: Promise<void> | undefined;
let socket: WebSocket | undefined;
let webPort = 0;
let gatewayLog = "";

async function chatgpt(request: Request, url: URL): Promise<Response> {
	if (url.pathname === "/backend-api/wham/usage")
		return Response.json({ plan_type: "plus", rate_limit: { allowed: true, primary_window: { used_percent: 12, limit_window_seconds: 604_800, reset_at: Date.now() / 1000 + 90_000 } } });
	const raw = await request.bytes();
	const text = new TextDecoder().decode(request.headers.get("content-encoding") === "zstd" ? Bun.zstdDecompressSync(raw) : raw);
	sent.push({
		method: request.method, url: url.href, token: request.headers.get("authorization"), account: request.headers.get("chatgpt-account-id"),
		body: text === "" ? {} : JSON.parse(text) as Sent["body"],
	});
	if (limited) return Response.json({ error: { type: "usage_limit_reached", message: PROVIDER_WORDS, plan_type: "plus", resets_in_seconds: 3600 } }, { status: 429 });
	const item = { type: "message", id: "msg_1", role: "assistant", status: "completed", content: [{ type: "output_text", text: "OK", annotations: [] }] };
	const frames = [
		{ type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } },
		{ type: "response.output_item.done", output_index: 0, item },
		{ type: "response.completed", response: { id: "resp_1", status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
	];
	return new Response(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}

/** Starts everything and answers whether the engine marks its ChatGPT accounts with `testable`. */
async function start(): Promise<boolean> {
	root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-chatgpt-test-")));
	fake = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => chatgpt(request, new URL(request.url)) });
	base = `http://127.0.0.1:${fake.port}/backend-api`;
	proxy = await startProviderProxy(join(root, "proxy"), ["chatgpt.com"], chatgpt);
	h = await startHarness({
		fakeAuth: true, inheritedEnv: { ...process.env, ...proxy.env },
		agentFiles: {
			"auth.json": JSON.stringify({ [FAKE_KEY_PROVIDER]: { type: "api_key", key: FAKE_KEY }, [CHATGPT]: STORED }),
			"models.json": JSON.stringify({ providers: { [CHATGPT]: { baseUrl: base } } }),
		},
	});
	const { sessionId } = await h.omo.command<{ sessionId: string }>("open_session", { cwd: h.workDir, sessionPath: join(h.sessionDir, "engine-marks.jsonl") });
	const { accounts } = await h.omo.command<{ accounts: { name: string; testable?: boolean }[] }>("get_provider_accounts", { sessionId, provider: CHATGPT });
	await h.omo.command("close_session", { sessionId });
	if (accounts.length !== STORED.accounts.length) throw new Error(`the engine lists ${accounts.length} ChatGPT accounts`);

	webPort = freePort();
	gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], {
		cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: {
			...process.env, ...proxy.env, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), HOME: root,
			BUN_INSTALL: join(root, "bun"), ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.chatgpt-test-contract",
			ZIGMINI_HOME: h.home, ZGW_HOME: h.home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort),
			ZGW_DATA_DIR: join(root, "data"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
			ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
			ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "",
			ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "",
		},
	});
	const monitor = waitForLine(gateway, /zigmini-gateway listening/, "chatgpt test gateway", 30_000, (text) => { gatewayLog += text; });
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
	return accounts.some((row) => row.testable !== undefined);
}

let stopping: Promise<void> | undefined;
/** Ends every process, so both logs are complete afterwards, and removes the folder. */
const stop = (): Promise<void> => stopping ??= (async () => {
	const errors: unknown[] = [];
	const steps: (() => unknown)[] = [
		() => socket?.close(),
		async () => {
			if (gateway === undefined) return;
			gateway.kill("SIGTERM");
			try { await within(gateway.exited, "chatgpt test gateway exit", 30_000); } catch (error) {
				gateway.kill("SIGKILL");
				await gateway.exited;
				throw error;
			}
		},
		() => drained,
		() => h?.stop(),
		() => proxy?.close(),
		() => fake?.stop(true),
		() => { if (root !== "") rmSync(root, { recursive: true, force: true }); },
	];
	for (const step of steps) try { await step(); } catch (error) { errors.push(error); }
	if (errors.length > 0) throw new AggregateError(errors, "chatgpt test contract cleanup failed");
})();

afterAll(stop, 120_000);
// Before the tests are declared: which of them runs is the engine's own answer.
const testable = await start().catch(async (error: unknown) => {
	await stop().catch((cleanup: unknown) => { throw new AggregateError([error, cleanup], "chatgpt test contract startup and cleanup failed"); });
	throw error;
});

async function ask<T>(path: string, body?: unknown): Promise<{ status: number; json: T }> {
	const response = await fetch(`http://127.0.0.1:${webPort}${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
	const text = await response.text();
	answers.push(text);
	return { status: response.status, json: JSON.parse(text) as T };
}
const testSpare = () => ask<Tested>("/api/accounts/test", { provider: CHATGPT, name: SPARE.name });
async function listed(): Promise<Listed[]> {
	const { json } = await ask<{ providers: { id: string; authType: string; accounts: Listed[] }[] }>("/api/accounts");
	return json.providers.find((row) => row.id === CHATGPT && row.authType === "oauth")?.accounts ?? [];
}
const agentFile = (name: string) => {
	const path = join(h!.agentDir, name);
	return existsSync(path) ? readFileSync(path, "utf8") : "";
};
const found = (text: string) => SECRETS.filter((secret) => text.includes(secret));

// An engine that lost the mark would only move to the last test and pass it, so the engine this tree pins has to send it.
test("the engine this tree pins marks its ChatGPT accounts", () => {
	const pin = artifactPin();
	if (pin !== null && isArtifactTree(contractEngineRoot(), pin)) expect(testable).toBe(true);
});

test.skipIf(!testable)("an engine that marks ChatGPT accounts as testable: the test sends one request with the chosen account only, and changes nothing", async () => {
	const passed = await testSpare();
	expect([passed.status, passed.json.check?.outcome]).toEqual([200, "ok"]);
	expect(sent.length).toBe(1);

	limited = true;
	const refused = await testSpare();
	expect([refused.status, refused.json.check?.outcome, refused.json.check?.reason]).toEqual([200, "failed", "rate_limit"]);
	expect(sent.length).toBe(2);
	for (const [index, check] of [passed.json.check, refused.json.check].entries()) {
		const { body, ...request } = sent[index]!;
		expect(request).toEqual({ method: "POST", url: `${base}/codex/responses`, token: `Bearer ${SPARE.access}`, account: "fake-workspace-2" });
		expect([body.model, body.stream, body.input?.filter((item) => item.role === "user").length]).toEqual([check?.model, true, 1]);
	}

	expect((await listed()).map((row) => [row.name, row.pinned, row.blocked === true, row.canTest])).toEqual([["team-a", true, false, true], ["spare", false, false, true]]);
	const stored = (JSON.parse(agentFile("auth.json")) as Record<string, typeof STORED>)[CHATGPT]!;
	expect([stored.pinned, stored.order]).toEqual([STORED.pinned, STORED.order]);
	expect(stored.accounts.map(({ name, access, refresh, expires }) => ({ name, access, refresh, expires })))
		.toEqual(STORED.accounts.map(({ name, access, refresh, expires }) => ({ name, access, refresh, expires })));
	expect(agentFile("credential-pool-state.json")).not.toMatch(/blockedUntil|blockReason|modelBlocks/);
	expect(agentFile("credential-pool-blocks.jsonl")).toBe("");

	await stop();
	expect(sent.length).toBe(2);
	expect(found(answers.join("\n"))).toEqual([]);
	expect(gatewayLog).toMatch(/accounts_change \{"surface":"mac","provider":"chatgpt-subscription","action":"test","outcome":"ok"\}/);
	expect(found(gatewayLog)).toEqual([]);
	expect(found(h!.processLog())).toEqual([]);
}, 180_000);

test.skipIf(testable)("an engine that does not mark ChatGPT accounts as testable: no account offers the test, and asking for it sends nothing", async () => {
	expect((await listed()).map((row) => [row.name, row.canTest === true])).toEqual([["team-a", false], ["spare", false]]);
	const refused = await testSpare();
	expect([refused.status, refused.json.error]).toEqual([409, "test_unsupported"]);
	await stop();
	expect(sent).toEqual([]);
}, 180_000);
