import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Database } from "bun:sqlite";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
}

export async function load(srcDir: string): Promise<Modules> {
	return {
		store: await import(pathToFileURL(join(srcDir, "store.ts")).href),
		hub: await import(pathToFileURL(join(srcDir, "hub.ts")).href),
		approvals: await import(pathToFileURL(join(srcDir, "approvals.ts")).href),
	};
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: 'if (!columns.some((c) => c.name === "agent_id"))', lines: 2 },
	{ file: "src/store.ts", anchor: "listConversations(includeHidden" },
	{ file: "src/store.ts", anchor: "createConversation(id: string" },
	{ file: "src/store.ts", anchor: "setConversationHidden(id: string" },
	{ file: "src/hub.ts", anchor: "snapshot(): Record<string, unknown>", lines: 6 },
];

export const STORE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "test-install-database-with-the-pre-rename-persona-column-opens-and-gains-agent-id",
		run(m) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-agent-prerename-"));
			try {
				// Given: a test-install database from before the agent rename, with a persona_id column and a value in it.
				const old = new Database(join(dir, "gateway.sqlite"));
				try {
					old.exec(`CREATE TABLE conversations (
						id TEXT PRIMARY KEY, title TEXT NOT NULL, thread_id TEXT, created_at TEXT NOT NULL,
						persona_id TEXT, hidden INTEGER NOT NULL DEFAULT 0
					);
					INSERT INTO conversations (id, title, thread_id, created_at, persona_id) VALUES ('old', 'Old', NULL, '2026-10-30T00:00:00.000Z', 'p1');`);
				} finally {
					old.close();
				}
				// When: Store opens it.
				const store = new m.store.Store(dir);
				try {
					// Then: legacy bindings migrate and new rows use agent_id.
					deepStrictEqual(store.getConversation("old"), {
						id: "old", title: "Old", threadId: null, createdAt: "2026-10-30T00:00:00.000Z", agentId: "p1",
					});
					strictEqual(store.createConversation("new", "New", "a1").agentId, "a1");
					deepStrictEqual(store.listConversations(false).map((conv) => [conv.id, conv.agentId]).filter(([id]) => id !== "main"),
						[["old", "p1"], ["new", "a1"]]);
				} finally {
					store.close();
				}
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	},
	{
		name: "old-schema-copy-migrates-without-changing-existing-data",
		run(m) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-agent-migrate-"));
			try {
				// Given: a closed old-schema database and an isolated copy.
				const original = new Database(join(dir, "old.sqlite"));
				try {
					original.exec(`CREATE TABLE conversations (
						id TEXT PRIMARY KEY, title TEXT NOT NULL, thread_id TEXT, created_at TEXT NOT NULL
					);
					INSERT INTO conversations VALUES ('legacy', 'Legacy', 'thread-old', '2020-01-01T00:00:00.000Z');`);
				} finally {
					original.close();
				}
				const copied = join(dir, "copy");
				mkdirSync(copied);
				copyFileSync(join(dir, "old.sqlite"), join(copied, "gateway.sqlite"));
				// When: Store opens the old-schema copy, then reopens the migrated copy.
				for (let pass = 0; pass < 2; pass++) {
					const store = new m.store.Store(copied);
					try {
						// Then: migration is idempotent and legacy values and visibility survive.
						deepStrictEqual(store.getConversation("legacy"), {
							id: "legacy", title: "Legacy", threadId: "thread-old",
							createdAt: "2020-01-01T00:00:00.000Z", agentId: null,
						});
						deepStrictEqual(store.listConversations(false).map((conv) => conv.id), ["legacy"]);
					} finally {
						store.close();
					}
				}
				const migrated = new Database(join(copied, "gateway.sqlite"), { readonly: true });
				try {
					const columns = migrated.query<{ name: string; type: string; notnull: number; dflt_value: string | null }, []>("PRAGMA table_info(conversations)").all();
					deepStrictEqual(columns.filter((column) => column.name === "agent_id" || column.name === "hidden")
						.map(({ name, type, notnull, dflt_value }) => ({ name, type, notnull, dflt_value })), [
						{ name: "agent_id", type: "TEXT", notnull: 0, dflt_value: null },
						{ name: "hidden", type: "INTEGER", notnull: 1, dflt_value: "0" },
					]);
				} finally {
					migrated.close();
				}
				const untouched = new Database(join(dir, "old.sqlite"), { readonly: true });
				try {
					strictEqual(untouched.query<{ name: string }, []>("PRAGMA table_info(conversations)").all().length, 4);
				} finally {
					untouched.close();
				}
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	},
	{
		name: "agent-binding-persists-and-duplicate-create-preserves-original",
		run(m) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-agent-binding-"));
			try {
				// Given: ordinary and agent conversations.
				const store = new m.store.Store(dir);
				try {
					strictEqual(store.createConversation("ordinary", "Ordinary").agentId, null);
					strictEqual(store.createConversation("agent", "Agent", "agent-one").agentId, "agent-one");
					throws(() => store.createConversation("second", "Second", "agent-one"), /agent_conversation_exists/);
					// When: an existing id is created again with a different title and binding.
					const duplicate = store.createConversation("agent", "Replacement", "agent-two");
					// Then: INSERT OR IGNORE semantics preserve the original binding and title.
					strictEqual(duplicate.agentId, "agent-one");
					strictEqual(duplicate.title, "Agent");
				} finally {
					store.close();
				}
				const reopened = new m.store.Store(dir);
				try {
					strictEqual(reopened.getConversation("agent")?.agentId, "agent-one");
					strictEqual(reopened.getConversation("absent"), null);
				} finally {
					reopened.close();
				}
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	},
	{
		name: "hidden-row-remains-recoverable-with-history-and-can-be-restored",
		run(m) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-agent-hidden-"));
			try {
				const store = new m.store.Store(dir);
				try {
					// Given: two visible conversations with persisted metadata and history.
					store.createConversation("visible", "Visible");
					store.createConversation("agent", "Agent", "agent-one");
					store.setThread("agent", "thread-agent");
					const before = store.getConversation("agent");
					const event = store.appendEvent("agent", "message.user", { text: "retained" });
					// When: one conversation is hidden.
					store.setConversationHidden("agent", true);
					// Then: visible listing omits it, but id lookup and history still return it.
					deepStrictEqual(store.listConversations(false).map((conv) => conv.id), ["visible"]);
					deepStrictEqual(store.getConversation("agent"), before);
					deepStrictEqual(store.recentEvents("agent"), [event]);
					strictEqual(store.listConversations().length, 2);
				} finally {
					store.close();
				}
				const reopened = new m.store.Store(dir);
				try {
					deepStrictEqual(reopened.listConversations(false).map((conv) => conv.id), ["visible"]);
					// When: the conversation is restored after reopening.
					reopened.setConversationHidden("agent", false);
					// Then: the same conversation and history are visible again.
					strictEqual(reopened.listConversations(false).length, 2);
					strictEqual(reopened.getConversation("agent")?.threadId, "thread-agent");
					strictEqual(reopened.recentEvents("agent").length, 1);
				} finally {
					reopened.close();
				}
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	},
];

export const HUB_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "snapshot-omits-hidden-conversation-and-activity-but-id-lookup-recovers-it",
		run(m) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-agent-snapshot-"));
			const store = new m.store.Store(dir);
			try {
				// Given: a real Hub with an agent conversation, without an engine process.
				const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000),
					{ name: "fake", transcribe: async () => "" },
					{ cwd: dir, sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
				const agent = store.createConversation("agent", "Agent", "agent-one");
				deepStrictEqual(hub.snapshot().conversations, [store.getConversation("main"), agent]);
				// When: the agent conversation is hidden.
				store.setConversationHidden("agent", true);
				// Then: the snapshot exposes only main, while the agent remains recoverable.
				deepStrictEqual(hub.snapshot().conversations, [store.getConversation("main")]);
				deepStrictEqual(Object.keys(hub.snapshot().activity ?? {}), ["main"]);
				deepStrictEqual(store.getConversation("agent"), agent);
				// When: the agent conversation is restored.
				store.setConversationHidden("agent", false);
				// Then: its binding is present in the snapshot again.
				deepStrictEqual(hub.snapshot().conversations, [store.getConversation("main"), agent]);
			} finally {
				store.close();
				rmSync(dir, { recursive: true, force: true });
			}
		},
	},
];

export const GUARDS = [...STORE_GUARDS, ...HUB_GUARDS];
