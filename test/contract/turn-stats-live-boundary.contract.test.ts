import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import liveProvider, { type ProbeContext } from "../fixtures/turn-stats-live-provider.ts";
import { omoUnderTest } from "./harness.ts";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";

test("the TPS subscription probe caps the actual SDK boundary before any provider call", async () => {
	const candidate = resolve(dirname(realpathSync(omoUnderTest())), "../../..");
	const core = join(candidate, "node_modules/@code-yeongyu/senpi/dist/core");
	const sdk = await import(pathToFileURL(join(core, "extensions/builtin/anthropic-subscription/sdk-boundary.js")).href);
	const lane = await import(pathToFileURL(join(core, "extensions/builtin/anthropic-subscription/auth-lane.js")).href);
	const previousSdk = sdk.getSdkBoundary();
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-tps-budget-")));
	const auth = join(root, "auth.json");
	const original = JSON.stringify({ "anthropic-subscription": {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: 4102444800000,
		accounts: [{ name: "public-fixture", source: "login", access: "public-fixture-access",
			refresh: "public-fixture-refresh", expires: 4102444800000 }],
	} });
	writeFileSync(auth, original);
	const keys = ["ZGW_TPS_CANDIDATE", "ZGW_TPS_SHARED_AUTH", "ZGW_TPS_LIVE"] as const;
	const old = keys.map((key) => process.env[key]);
	process.env.ZGW_TPS_CANDIDATE = candidate;
	process.env.ZGW_TPS_SHARED_AUTH = auth;
	process.env.ZGW_TPS_LIVE = "1";
	const queries: unknown[] = [];
	const events: unknown[] = [];
	const handlers: ((event: { model?: { api?: string }; payload: unknown }, context: ProbeContext) => unknown)[] = [];
	const providers: string[] = [];
	const result = { boundary: "offline-public-query" };
	sdk.overrideSdkBoundary({ ...previousSdk, query: (input: unknown) => { queries.push(input); return result; } });
	try {
		await liveProvider({
			registerProvider: (id) => { providers.push(id); },
			on: (_name, handler) => { handlers.push(handler); },
			rpc: { emit: (name, data) => { events.push({ name, data }); } },
		});
		expect(providers).toEqual(["anthropic-subscription"]);
		const query = sdk.getSdkBoundary().query;
		expect(query({ prompt: "public fixture", options: {
			model: "public-model", maxTurns: 9, tools: ["Bash"],
			env: { CLAUDE_CODE_MAX_OUTPUT_TOKENS: "99999", PUBLIC_FIXTURE: "retained" },
		} })).toBe(result);
		expect(queries).toEqual([{ prompt: "public fixture", options: {
			model: "public-model", maxTurns: 1, tools: [], allowedTools: [], thinking: { type: "disabled" },
			env: { CLAUDE_CODE_MAX_OUTPUT_TOKENS: "512", PUBLIC_FIXTURE: "retained" },
		} }]);
		expect(() => query({ prompt: "second", options: {} })).toThrow("live_probe_query_budget_exceeded");
		expect(queries).toHaveLength(1);
		expect(events).toEqual([{ name: "zgw.tps_probe_budget",
			data: { queries: 1, maxOutputTokens: 512, maxTurns: 1, tools: 0, thinking: "disabled" } }]);
		const handler = handlers[0];
		if (!handler) throw new Error("missing_provider_budget_handler");
		const fallbackWrites: boolean[] = [];
		const context = { sessionSettings: {
			getRetryFallbackSettings: () => ({ modelFallback: true }),
			setModelFallbackEnabled: async (enabled: boolean) => { fallbackWrites.push(enabled); },
		} };
		expect(await handler({ model: { api: "public-unrelated" }, payload: {} }, context)).toBeUndefined();
		expect(await handler({ model: { api: "claude-sdk-oauth" }, payload: { env: { PUBLIC_FIXTURE: "retained" } } }, context))
			.toEqual({ maxTurns: 1, env: { PUBLIC_FIXTURE: "retained", CLAUDE_CODE_MAX_OUTPUT_TOKENS: "512" } });
		await expect(Promise.resolve(handler({ model: { api: "claude-sdk-oauth" }, payload: {} }, context)))
			.rejects.toThrow("live_probe_request_budget_exceeded");
		expect(fallbackWrites).toEqual([false, false, false]);
		expect(readFileSync(auth, "utf8")).toBe(original);
		writeFileSync(auth, JSON.stringify({ "anthropic-subscription": {
			type: "oauth", access: "public-fixture-access", refresh: "public-fixture-refresh", expires: 4102444800000,
		} }));
		await expect(liveProvider({ registerProvider() {}, on() {}, rpc: { emit() {} } }))
			.rejects.toThrow("subscription_managed_accounts_unavailable");
	} finally {
		sdk.overrideSdkBoundary(previousSdk);
		lane.resetAuthLaneBoundary();
		for (const [index, key] of keys.entries()) {
			const value = old[index];
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
		rmSync(root, { recursive: true, force: true });
	}
}, 30_000);

test("the final native loader keeps the probe stream and reaches its in-memory auth and offline SDK boundary", async () => {
	const candidate = resolve(dirname(realpathSync(omoUnderTest())), "../../..");
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-tps-native-budget-")));
	const auth = join(root, "auth.json");
	// senpi 2026.10.31-1 (#4503, issue #4436) signs out token slots of the retired login; a turn serves only Claude CLI slots.
	writeFileSync(auth, JSON.stringify({ "anthropic-subscription": {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: 4102444800000,
		accounts: [{ name: "public-fixture", source: "login", store: "claude-cli", dirId: "0123456789abcdef0123456789abcdef",
			signedInAt: 1795000000000 }],
	} }));
	const sockets: InboxSocket[] = [];
	let server: Awaited<ReturnType<typeof startInboxServer>> | undefined;
	try {
		server = await startInboxServer({
			extensions: [new URL("../fixtures/turn-stats-live-provider.ts", import.meta.url).pathname],
			// The account dir links its shared entries into CLAUDE_CONFIG_DIR; keep that root inside the test folder.
			inheritedEnv: { ...process.env, ZGW_TPS_CANDIDATE: candidate, ZGW_TPS_SHARED_AUTH: auth,
				ZGW_TPS_LIVE: "1", ZGW_TPS_PROBE_OFFLINE: "1", CLAUDE_CONFIG_DIR: join(root, "claude-shared") },
			prepare(harness) {
				const settingsPath = join(harness.agentDir, "settings.json");
				const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
				writeFileSync(settingsPath, JSON.stringify({
					...settings, disabledBuiltinExtensions: [...settings.disabledBuiltinExtensions, "claude-sdk-oauth"],
				}));
			},
		});
		const web = await connectInboxSocket(`${server.webUrl.replace("http:", "ws:")}/ws?role=web`, { Origin: server.webUrl });
		sockets.push(web);
		const sessionId = server.mainSessionId;
		if (!sessionId) throw new Error("offline_main_session_missing");
		const attached = await server.harness.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: server.mainPath, cwd: server.harness.workDir, promptSurface: "app", auto_title: false,
			retain_on_disconnect: true, retryFallback: { modelFallback: false, fallbackChains: {} },
		});
		const models = await server.harness.omo.command<{ models: { provider: string; id: string }[] }>("get_available_models", { sessionId: attached.sessionId });
		const model = models.models.find((entry) => entry.provider === "anthropic-subscription" && entry.id.startsWith("claude-haiku"));
		if (!model) throw new Error("offline_subscription_model_missing");
		await server.harness.omo.command("set_model", { sessionId: attached.sessionId, provider: model.provider, modelId: model.id });
		await server.harness.omo.command("set_auto_retry", { sessionId: attached.sessionId, enabled: false });
		await server.harness.omo.command("set_auto_compaction", { sessionId: attached.sessionId, enabled: false });
		const mark = server.rpcEvents.length;
		const pending = Promise.all([
			server.waitRpc("offline probe ownership", (event) => event.type === "extension_event" &&
				event.name === "zgw.tps_probe_stream" && event.sessionId === sessionId, mark, 30_000),
			server.waitRpc("offline probe auth store", (event) => event.type === "extension_event" &&
				event.name === "zgw.tps_probe_auth_store" && event.sessionId === sessionId, mark, 30_000),
			server.waitRpc("offline probe query", (event) => event.type === "extension_event" &&
				event.name === "zgw.tps_probe_budget" && event.sessionId === sessionId, mark, 30_000),
			server.waitRpc("offline terminal", (event) => event.type === "message_end" &&
				event.sessionId === sessionId && typeof event.message === "object" && event.message !== null &&
				"role" in event.message && event.message.role === "assistant", mark, 30_000),
		]);
		web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "Public offline boundary fixture." } }));
		const [owner, store, budget, ended] = await pending;
		expect(owner.data).toEqual({ owner: "tps_probe", managedAccounts: 1 });
		expect(store.data).toEqual({ reads: 1, memoryOnly: true });
		expect(budget.data).toEqual({ queries: 1, maxOutputTokens: 512, maxTurns: 1, tools: 0, thinking: "disabled" });
		expect(ended.message).toMatchObject({ stopReason: "error", errorMessage: expect.stringContaining("TPS_OFFLINE_QUERY_REACHED") });
	} finally {
		try { if (server) await cleanupInbox(server, sockets); }
		finally { rmSync(root, { recursive: true, force: true }); }
	}
}, 90_000);
