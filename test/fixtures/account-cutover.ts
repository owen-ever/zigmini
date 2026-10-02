import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { CutoverConfig } from "../../host/omo-check/account-cutover.ts";
import { discover, nativeLifecycle } from "../../host/omo-check/account-cutover-runtime.ts";
import { Store } from "../../src/store.ts";
import { startInboxServer, type InboxServer } from "./inbox-server.ts";
import { omoUnderTest } from "../contract/harness.ts";

const ROOT = new URL("../..", import.meta.url).pathname;
const node = "/Users/janos/.hermes/node/bin/node";

/** Shared by deterministic regression and the separate real-surface QA entry point. */
export async function startAccountCutoverFixture() {
	const server = await startInboxServer({
		omoBin: process.env.ZGW_CUTOVER_BASE_BIN ?? omoUnderTest(),
		prepare(h, dataDir) {
			const configDir = join(dirname(h.home), "home/.omo");
			mkdirSync(configDir, { recursive: true });
			writeFileSync(join(configDir, "omo.jsonc"), JSON.stringify({ model_profile: "fake/fake-1" }));
			const onboardingDir = join(h.agentDir, "omo-senpi/omo-native");
			mkdirSync(onboardingDir, { recursive: true });
			writeFileSync(join(onboardingDir, "onboarding-completed"), JSON.stringify({ version: 1, completedAt: "2026-01-01T00:00:00Z" }));
			// Synthetic seed data, before the gateway opens its isolated DB.
			const store = new Store(dataDir);
			try {
				store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "fake-1" }));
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
			writeFileSync(join(h.agentDir, "auth.json"), JSON.stringify({
				fake: { type: "api_key", key: "canonical-key" },
				"chatgpt-subscription": {
					type: "oauth", pinned: "default",
					accounts: ["default", "login-2", "login-3"].map((name) => ({
						name, access: `fixture-${name}`, refresh: `fixture-refresh-${name}`,
						expires: 4102444800000, source: "login",
					})),
				},
			}));
		},
	});
	try {
		assert.equal((await fetch(`${server.webUrl}/api/commands?conv=peer`)).ok, true);
		const h = server.harness;
		const config: CutoverConfig = {
			gateway: server.webUrl, bridge: h.url, tokenFile: join(h.home, "secrets/omo-ws-token"),
			sessionDir: h.sessionDir, permissionPreset: "read-only", candidate: omoUnderTest(),
			protectedFiles: [join(h.agentDir, "auth.json"), join(h.agentDir, "settings.json")],
		};
		const listed = await h.omo.command<{ sessions: { sessionId: string; durableSessionId: string }[] }>(
			"list_sessions", { include_workers: true, include_all: true });
		assert.equal(listed.sessions.length, 3);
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
			// Seeded persisted state is not an active tool; the controller never edits it.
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

export async function accountCutoverLifecycle(server: InboxServer, config: CutoverConfig) {
	const h = server.harness;
	const root = dirname(h.home);
	const output = join(root, "account-cutover");
	mkdirSync(output);
	const pair = await discover(Number(new URL(h.url).port), join(h.home, "run/omo-rpc.sock"), node);
	return nativeLifecycle({
		pair, bun: "/opt/homebrew/bin/bun", bridgeSource: join(ROOT, "host/omo-bridge/bridge.ts"),
		cwd: join(root, "home"), output,
		env: {
			HOME: join(root, "home"), ZGW_HOME: h.home, ZGW_OMO_AGENT_DIR: h.agentDir,
			ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PORT: new URL(h.url).port,
			ZGW_OMO_BIN: config.candidate, ZGW_WORK_URL: server.webUrl,
			OMO_MEMORY_HOME: join(root, "omo-memory"), OMO_RUNTIME: "node",
			PATH: `${dirname(node)}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
		},
	});
}
