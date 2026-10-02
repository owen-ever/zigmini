import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import { OmoClient } from "../../src/omo/client.ts";
import { startInboxServer } from "../fixtures/inbox-server.ts";
import { within } from "./harness.ts";

type Controls = {
	model: { provider: string; id: string };
	thinkingLevel: string;
	autoCompactionEnabled: boolean;
	sessionId: string;
};

test("gateway cold recovery preserves persisted work and conversation controls, not creation defaults", async () => {
	let workId = "";
	const connectionId = crypto.randomUUID();
	const server = await startInboxServer({
		prepare(h, dataDir) {
			// Native 5.0.1 restores compaction from settings, not its ephemeral RPC override.
			const settingsPath = join(h.agentDir, "settings.json");
			const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
			writeFileSync(settingsPath, JSON.stringify({ ...settings, compaction: { enabled: false } }));
			const store = new Store(dataDir);
			try {
				store.setSetting("omo.requesterConnectionId", connectionId);
				store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "fake-2" }));
				store.createConversation("peer", "peer");
				store.setThread("peer", join(h.sessionDir, "peer.jsonl"));
				const created = store.createWork({
					ownerConv: "main", title: "cold fixture", goal: "preserve controls", cwd: h.workDir,
					sessionPath: join(h.sessionDir, "worker.jsonl"), requestKey: "cold-fixture",
					sourceSessionPath: join(h.sessionDir, "zgw-main.jsonl"), payload: { instructions: "never dispatched" },
				});
				workId = created.work.id;
				store.setWorkCommandDelivery(created.command.id, "rejected");
			} finally { store.close(); }
		},
	});
	const h = server.harness;
	const request = (path: string, init: RequestInit = {}) => fetch(`${server.webUrl}${path}`, {
		...init, signal: AbortSignal.timeout(30_000),
	});
	try {
		expect((await request("/api/commands?conv=peer")).status).toBe(200);
		const saved = new Map<string, Controls>();
		const handles = new Map<string, string>();
		for (const name of ["peer.jsonl", "worker.jsonl"]) {
			const sessionPath = join(h.sessionDir, name);
			const opened = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath, cwd: h.workDir });
			const sessionId = opened.sessionId;
			const initial = await h.omo.command<Controls>("get_state", { sessionId });
			expect(initial.model.id).toBe("fake-2");
			// A real assistant turn persists the session on the pre-fix runtime too.
			const mark = h.events.length;
			const settled = h.waitForEvent("cold fixture persisted", (event) =>
				h.events.indexOf(event) >= mark && event.sessionId === sessionId && event.type === "agent_settled");
			await h.omo.command("prompt", { sessionId, message: "Hello" });
			await settled;
			await h.omo.command("set_model", { sessionId, provider: "fake", modelId: "fake-1" });
			await h.omo.command("set_thinking_level", { sessionId, level: "high", scope: "turn" });
			await h.omo.command("set_auto_compaction", { sessionId, enabled: false });
			saved.set(sessionPath, await h.omo.command<Controls>("get_state", { sessionId }));
			handles.set(sessionPath, sessionId);
		}
		await server.restart(async () => {
			// The bridge retains the gateway requester after its frontend exits.
			// Rejoin that isolated requester and release its attachments explicitly.
			const ready = Promise.withResolvers<void>();
			const closed = Promise.withResolvers<void>();
			const owner = new OmoClient(h.url, h.token, {
				onEvent() {},
				onStatus(status) {
					if (status === "ready") ready.resolve();
					if (status === "disconnected") closed.resolve();
				},
			}, connectionId);
			try {
				owner.start();
				await within(ready.promise, "cold fixture owner ready", 10_000);
				for (const sessionId of handles.values()) {
					await owner.command("close_session", { sessionId });
					await h.omo.command("close_session", { sessionId });
				}
			} finally {
				owner.stop();
				await within(closed.promise, "cold fixture owner closed", 10_000);
			}
			const remaining = await h.omo.command<{ sessions: { sessionPath: string }[] }>("list_sessions", { include_workers: true });
			expect(remaining.sessions.filter((row) => handles.has(row.sessionPath))).toEqual([]);
		});
		expect((await request("/api/commands?conv=peer")).status).toBe(200);
		const work = await request("/internal/work", {
			method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "get", sourceSessionPath: server.mainPath,
				requestKey: JSON.stringify([server.mainPath, "cold-recovery"]), payload: { work_id: workId } }),
		});
		expect(work.status).toBe(200);
		expect(await work.json()).toMatchObject({ reconciliationError: null });
		for (const [sessionPath, before] of saved) {
			const opened = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath, cwd: h.workDir });
			expect(opened.sessionId).not.toBe(handles.get(sessionPath));
			const after = await h.omo.command<Controls>("get_state", { sessionId: opened.sessionId });
			console.log("COLD_CONTROLS", JSON.stringify({ sessionPath,
				before: { model: before.model.id, thinking: before.thinkingLevel, compaction: before.autoCompactionEnabled },
				after: { model: after.model.id, thinking: after.thinkingLevel, compaction: after.autoCompactionEnabled },
				sameDurableId: after.sessionId === before.sessionId,
			}));
			expect(after.sessionId).toBe(before.sessionId);
			expect(after.model).toEqual(before.model);
			expect(after.thinkingLevel).toBe(before.thinkingLevel);
			expect(after.autoCompactionEnabled).toBe(false);
		}
	} finally { await server.stop(); }
}, 180_000);
