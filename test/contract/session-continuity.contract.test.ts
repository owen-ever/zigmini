import { expect, test } from "bun:test";
import { join } from "node:path";
import { startHarness } from "./harness.ts";

test("automatic threshold compaction preserves native identity and user-entry ownership", async () => {
	const h = await startHarness();
	try {
		const sessionPath = join(h.sessionDir, "continuity-auto.jsonl");
		const opened = await h.omo.command<{ sessionId: string; state: { sessionId: string; autoCompactionEnabled: boolean } }>("open_session", {
			sessionPath, cwd: h.workDir, permissionPreset: "read-only",
			retain_on_disconnect: true, kind: "interactive", auto_title: false,
			context: { zgw_role: "main", zgw_conv: "continuity" },
		});
		const sessionId = opened.sessionId;
		expect(opened.state.autoCompactionEnabled).toBe(true);
		const bootstrapMark = h.events.length;
		const bootstrapIdle = h.waitForEvent("bootstrap response", (event) => {
			const message = event.message as { role?: string; content?: { text?: string }[] } | undefined;
			return h.events.indexOf(event) >= bootstrapMark && event.sessionId === sessionId &&
				event.type === "message_end" && message?.role === "assistant" && message.content?.some((part) => part.text === "bootstrap") === true;
		}).then((response) => h.waitForEvent("bootstrap native idle", (event) =>
			h.events.indexOf(event) > h.events.indexOf(response) && event.sessionId === sessionId && event.type === "agent_idle"));
		await h.omo.command("prompt", { sessionId, message: "ZGW_TEST_MAIN_PING bootstrap" });
		await bootstrapIdle;
		const readiness = await h.omo.command("extension_request", { sessionId, name: "zgw.continuity_readiness" });
		expect(readiness).toMatchObject({ version: 1, status: "ready", sessionPath });
		for (let index = 0; index < 20; index++) {
			await h.omo.command("append_user_message", { sessionId, content: `fixture-history-${index}\n${"x".repeat(30_000)}` });
		}
		const mark = h.events.length;
		const compacted = h.waitForEvent("automatic compaction end", (event) =>
			h.events.indexOf(event) >= mark && event.sessionId === sessionId && event.type === "compaction_end", 60_000);
		const idle = h.waitForEvent("continuity native idle", (event) =>
			h.events.indexOf(event) >= mark && event.sessionId === sessionId && event.type === "agent_idle", 60_000);
		await Promise.all([
			h.omo.command("prompt", { sessionId, message: "ZGW_TEST_MAIN_PING continuity-after-auto" }),
			compacted.then((event) => {
				if (typeof event.reason !== "string") throw new TypeError("compaction reason missing");
				expect(["threshold", "pre_prompt", "extension"]).toContain(event.reason);
				expect(event.aborted).toBe(false);
				expect(event.errorMessage).toBeUndefined();
			}),
			idle,
		]);
		const state = await h.omo.command<{ sessionId: string; sessionFile: string; isCompacting: boolean }>("get_state", { sessionId });
		expect(state).toMatchObject({ sessionId: opened.state.sessionId, sessionFile: sessionPath, isCompacting: false });
		const entries = await h.omo.command<{ entries: { type: string; message?: { role: string } }[] }>("get_entries", { sessionId });
		expect(entries.entries.filter((entry) => entry.type === "compaction").length).toBeGreaterThan(0);
		expect(entries.entries.filter((entry) => entry.type === "message" && entry.message?.role === "user")).toHaveLength(22);
		expect(h.events.slice(mark).filter((event) => event.sessionId === sessionId &&
			(event.type === "session_closed" || event.type === "session_replaced"))).toHaveLength(0);
		console.log("CONTINUITY_AUTO", JSON.stringify({ nativeSessionId: state.sessionId, sessionPath, userEntries: 22, events: h.events.slice(mark).map((event) => event.type) }));
	} finally {
		console.log("COMPACTION_LIFECYCLE", JSON.stringify(h.events.filter((event) => event.type.startsWith("compaction_") && event.type !== "compaction_progress")));
		await h.stop();
	}
}, 180_000);
