import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { admission, connectNative, executeCutover, protectedHashes, snapshots, type CutoverConfig, type Lifecycle } from "../../host/omo-check/account-cutover.ts";
import { discover, nativeLifecycle } from "../../host/omo-check/account-cutover-runtime.ts";
import { record } from "../../src/maintenance.ts";
import { Store } from "../../src/store.ts";
import { connectInboxSocket, startInboxServer } from "../fixtures/inbox-server.ts";
import { omoUnderTest, within } from "../contract/harness.ts";

const ROOT = new URL("../..", import.meta.url).pathname;
const node = "/Users/janos/.hermes/node/bin/node";

async function fixture() {
	const server = await startInboxServer({
		omoBin: process.env.ZGW_CUTOVER_BASE_BIN ?? omoUnderTest(),
		prepare(h, dataDir) {
			// Synthetic data only, before the gateway opens its isolated DB.
			const configDir = join(dirname(h.home), "home/.omo");
			mkdirSync(configDir, { recursive: true });
			writeFileSync(join(configDir, "omo.jsonc"), JSON.stringify({ model_profile: "fake/fake-1" }));
			const onboardingDir = join(h.agentDir, "omo-senpi/omo-native");
			mkdirSync(onboardingDir, { recursive: true });
			writeFileSync(join(onboardingDir, "onboarding-completed"), JSON.stringify({ version: 1, completedAt: "2026-01-01T00:00:00Z" }));
			const store = new Store(dataDir);
			try {
				store.createConversation("peer", "peer");
				store.setThread("peer", join(h.sessionDir, "peer.jsonl"));
				const started = store.createWork({
					ownerConv: "main", title: "retained-worker", goal: "preserve",
					cwd: h.workDir, sessionPath: join(h.sessionDir, "worker.jsonl"),
					requestKey: "cutover-fixture", sourceSessionPath: join(h.sessionDir, "zgw-main.jsonl"),
					payload: { instructions: "never dispatched fixture" },
				});
				store.setWorkCommandDelivery(started.command.id, "rejected");
			} finally { store.close(); }
			const auth = {
				fake: { type: "api_key", key: "canonical-key" },
				"chatgpt-subscription": {
					type: "oauth", pinned: "default",
					accounts: ["default", "login-2", "login-3"].map((name) => ({
						name, access: `fixture-${name}`, refresh: `fixture-refresh-${name}`,
						expires: 4102444800000, source: "login",
					})),
				},
			};
			writeFileSync(join(h.agentDir, "auth.json"), JSON.stringify(auth));
		},
	});
	try {
		expect((await fetch(`${server.webUrl}/api/commands?conv=peer`)).ok).toBe(true);
		const h = server.harness;
		const config: CutoverConfig = {
			gateway: server.webUrl, bridge: h.url, tokenFile: join(h.home, "secrets/omo-ws-token"),
			sessionDir: h.sessionDir, permissionPreset: "read-only", candidate: omoUnderTest(),
			protectedFiles: [join(h.agentDir, "auth.json"), join(h.agentDir, "settings.json")],
		};
		const listed = await h.omo.command<{ sessions: { sessionId: string; durableSessionId: string }[] }>(
			"list_sessions", { include_workers: true, include_all: true });
		expect(listed.sessions).toHaveLength(3);
		for (const row of listed.sessions) {
			const history = await h.omo.command<{ entries: { id: string }[] }>("get_entries", { sessionId: row.sessionId });
			const entryId = crypto.randomUUID().slice(0, 8);
			await h.omo.command("append_session_entry", { sessionId: row.sessionId, entry: {
				type: "message", id: entryId, parentId: history.entries.at(-1)?.id ?? null,
				timestamp: new Date().toISOString(),
				message: { role: "assistant", content: [{ type: "text", text: "Synthetic durable fixture" }],
					api: "openai-completions", provider: "fake", model: "fake-1", stopReason: "stop", timestamp: 1,
					usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
						cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } },
			} });
			await h.omo.command("append_session_entry", { sessionId: row.sessionId, entry: {
				type: "custom", customType: "senpi.todo-state", id: crypto.randomUUID().slice(0, 8),
				parentId: entryId, timestamp: new Date().toISOString(),
				data: { schema: "v2", phases: [{ name: "Retained", tasks: [{ content: "Preserve this unfinished fixture task", status: "in_progress" }] }] },
			} });
			await h.omo.command("set_thinking_level", { sessionId: row.sessionId, level: "high", scope: "turn" });
			// Seed a persisted blocked Goal, not an executing tool. The controller
			// must leave these exact bytes alone; it never pauses/resumes any Goal.
			const path = join(h.sessionDir, "extensions/goal", `${row.durableSessionId}.json`);
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, JSON.stringify({ version: 1, goal: {
				id: crypto.randomUUID(), threadId: row.durableSessionId, objective: "synthetic retained Goal",
				status: "blocked", tokensUsed: 0, timeUsedSeconds: 0, createdAt: 1, updatedAt: 1,
			} }));
		}
		return { server, config };
	} catch (error) { await server.stop(); throw error; }
}

test("cutover fence uses accepted-input evidence and ignores stored unanswered inbox records", async () => {
	const { server, config } = await fixture();
	const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	try {
		const before = await admission(config);
		expect(before.blocker).toBeNull();
		const decisions = await (await fetch(`${server.webUrl}/api/decisions`)).json();
		expect(decisions.counters.unresolved).toBe(3);
		const stale = await fetch(`${server.webUrl}/internal/cutover`, {
			method: "POST", headers: { authorization: `Bearer ${server.harness.token}` },
			body: JSON.stringify({ operation: "acquire", id: crypto.randomUUID(), cutoff: "stale" }),
		});
		expect(stale.status).toBe(409);
		expect((await admission(config)).owner).toBeNull();
		const id = crypto.randomUUID();
		await admission(config, { operation: "acquire", id, cutoff: before.ledger.sha256 });
		const refused = socket.wait((event) => event.type === "error" && record(event.data) && event.data.message === "maintenance_held");
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "must not be accepted" } }));
		await refused;
		const held = await admission(config);
		expect(held.ledger).toEqual(before.ledger);
		expect((await fetch(`${server.webUrl}/api/model`, { method: "PUT", body: "{}" })).status).toBe(503);
		await admission(config, { operation: "release", id, cutoff: before.ledger.sha256 });
		expect((await admission(config)).owner).toBeNull();
	} finally { await socket.close(); await server.stop(); }
}, 180_000);

test("controller preserves main peer and worker across real native replacement without auth changes", async () => {
	const { server, config } = await fixture();
	const h = server.harness;
	const root = dirname(h.home);
	const logs = join(root, "account-cutover");
	mkdirSync(logs);
	const pair = await discover(Number(new URL(h.url).port), join(h.home, "run/omo-rpc.sock"), node);
	const lifecycle = nativeLifecycle({
		pair, bun: "/opt/homebrew/bin/bun", bridgeSource: join(ROOT, "host/omo-bridge/bridge.ts"),
		cwd: join(root, "home"), output: logs,
		env: {
			HOME: join(root, "home"), ZGW_HOME: h.home, ZGW_OMO_AGENT_DIR: h.agentDir,
			ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PORT: new URL(h.url).port,
			ZGW_OMO_BIN: config.candidate, ZGW_WORK_URL: server.webUrl,
			OMO_MEMORY_HOME: join(root, "omo-memory"), OMO_RUNTIME: "node",
			PATH: `${dirname(node)}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
		},
	});
	const stages: string[] = [];
	try {
		const protectedBefore = protectedHashes(config);
		const result = await executeCutover(config, lifecycle, (stage) => stages.push(stage));
		expect(result.status).toBe("verified");
		expect(result.sessionIds).toHaveLength(3);
		expect(stages).toEqual(["checked", "fenced", "drain-attempted", "replacement-ready", "preserved", "verified"]);
		expect(protectedHashes(config)).toBe(protectedBefore);
		const client = await connectNative(config);
		try {
			const after = await snapshots(config, client, (await admission(config)).ledger);
			expect(after.map((value) => value.row.durableSessionId).sort()).toEqual([...result.sessionIds].sort());
			for (const value of after) {
				const accounts = await client.command<{ accounts: { name: string; pinned: boolean }[] }>(
					"get_provider_accounts", { sessionId: value.row.sessionId, provider: "chatgpt-subscription" });
				expect(accounts.accounts.map((account) => account.name)).toEqual(["default", "login-2", "login-3"]);
				expect(accounts.accounts.filter((account) => account.pinned).map((account) => account.name)).toEqual(["default"]);
			}
		} finally { client.stop(); }
		expect(h.fakeModelRequests()).toEqual([]);
	} finally { await server.stop(); }
}, 240_000);

test("preflight HOLD and pre-drain rollback never retire the native generation", async () => {
	const { server, config } = await fixture();
	let replaced = false;
	const lifecycle: Lifecycle = {
		async prepare() { throw new Error("owned preflight fault"); },
		async replace() { replaced = true; },
		async stop() {},
	};
	try {
		await expect(executeCutover(config, lifecycle, () => {})).rejects.toThrow("owned preflight fault");
		expect(replaced).toBe(false);
		expect((await admission(config)).owner).toBeNull();
		const stages: string[] = [];
		await expect(executeCutover(config, { ...lifecycle, async prepare() {} }, (stage) => {
			stages.push(stage);
			if (stage === "fenced") throw new Error("owned post-fence fault");
		})).rejects.toThrow("owned post-fence fault");
		expect(stages).toEqual(["checked", "fenced", "HOLD"]);
		expect(replaced).toBe(false);
		expect((await admission(config)).owner).toBeNull();
	} finally { await server.stop(); }
}, 180_000);

test("drain uncertainty retains the fence without retry rollback or Goal mutation", async () => {
	const { server, config } = await fixture();
	let calls = 0;
	try {
		const before = protectedHashes(config);
		await expect(executeCutover(config, {
			async prepare() {},
			async replace() { calls++; throw new Error("uncertain native drain"); },
			async stop() {},
		}, () => {})).rejects.toThrow("uncertain native drain");
		expect(calls).toBe(1);
		expect((await admission(config)).owner).not.toBeNull();
		expect(protectedHashes(config)).toBe(before);
	} finally { await server.stop(); }
}, 180_000);

test("newly accepted input invalidates the reviewed cutoff before the fence or native signals", async () => {
	const { server, config } = await fixture();
	const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	let replacements = 0;
	try {
		const before = await admission(config);
		await expect(executeCutover(config, {
			async prepare() {
				const handled = socket.wait((event) => event.type === "main.input.handled");
				socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "/gpt-account" } }));
				await handled;
			},
			async replace() { replacements++; },
			async stop() {},
		}, () => {})).rejects.toThrow("cutover_input_changed");
		const after = await admission(config);
		expect(after.owner).toBeNull();
		expect(after.ledger.sha256).not.toBe(before.ledger.sha256);
		expect(replacements).toBe(0);
		expect(server.harness.fakeModelRequests()).toEqual([]);
	} finally { await socket.close(); await server.stop(); }
}, 180_000);

test("an executing native bash request holds before mutation while a stored Goal does not", async () => {
	const { server, config } = await fixture();
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const gate = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch() { entered.resolve(); await release.promise; return new Response("released"); },
	});
	let command: Promise<unknown> | undefined;
	let prepared = false;
	try {
		command = server.harness.omo.command("bash", {
			sessionId: server.mainSessionId,
			command: `curl --noproxy '*' -fsS http://127.0.0.1:${gate.port}/`,
		});
		await within(entered.promise, "native bash latch entered", 10_000);
		await expect(executeCutover(config, {
			async prepare() { prepared = true; },
			async replace() { throw new Error("must not replace active native"); },
			async stop() {},
		}, () => {})).rejects.toThrow("native_not_idle");
		expect(prepared).toBe(false);
		expect((await admission(config)).owner).toBeNull();
	} finally {
		release.resolve();
		try { if (command) await within(command, "native bash latch release", 10_000); }
		finally { gate.stop(true); await server.stop(); }
	}
}, 180_000);
