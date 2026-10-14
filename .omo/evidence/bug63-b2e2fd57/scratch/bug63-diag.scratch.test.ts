import { expect, test } from "bun:test";
import { join } from "node:path";
import { startHarness } from "./harness.ts";

test("automatic threshold compaction preserves native identity and user-entry ownership", async () => {
	const h = await startHarness(process.env.BUG63_SLOW ? { modelFixture: join(import.meta.dir, "../fixtures/bug63-slow-fake.scratch.ts") } : {});
	try {
		const sessionPath = join(h.sessionDir, "continuity-auto.jsonl");
		const opened = await h.omo.command<{
			sessionId: string;
			state: { sessionId: string; autoCompactionEnabled: boolean };
		}>("open_session", {
			sessionPath,
			cwd: h.workDir,
			permissionPreset: "read-only",
			retain_on_disconnect: true,
			kind: "interactive",
			auto_title: false,
			context: { zgw_conv: "continuity" },
		});
		const sessionId = opened.sessionId;
		expect(opened.state.autoCompactionEnabled).toBe(true);
		const bootstrapMark = h.events.length;
		const bootstrapIdle = h
			.waitForEvent("bootstrap response", (event) => {
				const message = event.message as
					| { role?: string; content?: { text?: string }[] }
					| undefined;
				return (
					h.events.indexOf(event) >= bootstrapMark &&
					event.sessionId === sessionId &&
					event.type === "message_end" &&
					message?.role === "assistant"
				);
			})
			.then((response) =>
				h.waitForEvent(
					"bootstrap native idle",
					(event) =>
						h.events.indexOf(event) > h.events.indexOf(response) &&
						event.sessionId === sessionId &&
						event.type === "agent_idle",
				),
			);
		await h.omo.command("prompt", { sessionId, message: "bootstrap" });
		await bootstrapIdle;
		for (let index = 0; index < 20; index++) {
			await h.omo.command("append_user_message", {
				sessionId,
				content: `fixture-history-${index}\n${"x".repeat(30_000)}`,
			});
		}
		const mark = h.events.length;
		const compacted = h.waitForEvent(
			"automatic compaction end",
			(event) =>
				h.events.indexOf(event) >= mark &&
				event.sessionId === sessionId &&
				event.type === "compaction_end",
			60_000,
		);
		const idle = h.waitForEvent(
			"continuity native idle",
			(event) =>
				h.events.indexOf(event) >= mark &&
				event.sessionId === sessionId &&
				event.type === "agent_idle",
			60_000,
		);
		const t0 = Date.now();
		try {
			await Promise.all([
				h.omo.command("prompt", { sessionId, message: "continuity-after-auto" }),
				compacted,
				idle,
			]);
		} catch (error) {
			const dir = process.env.BUG63_DIAG_DIR ?? "/tmp";
			await Bun.write(`${dir}/fail-${Date.now()}.json`, JSON.stringify({ error: String(error), ms: Date.now() - t0, mark, events: h.events.map((e, i) => ({ i, type: e.type, ...(String(e.type).startsWith("compaction") || e.type === "agent_idle" || e.type === "message_end" ? { detail: JSON.stringify(e).slice(0, 1500) } : {}) })), fake: h.fakeModelRequests().map((r) => ({ at: r.at, count: r.count, users: r.userMessages.map((u) => u.slice(0, 60)) })) }, null, 1));
			throw error;
		}
		await Bun.write(`${process.env.BUG63_DIAG_DIR ?? "/tmp"}/pass-${Date.now()}.json`, JSON.stringify({ ms: Date.now() - t0, mark, bootstrapMark, events: h.events.map((e, i) => ({ i, d: JSON.stringify(e).slice(0, 600) })) }, null, 1));
		const state = await h.omo.command<{
			sessionId: string;
			sessionFile: string;
			isCompacting: boolean;
		}>("get_state", { sessionId });
		expect(state).toMatchObject({
			sessionId: opened.state.sessionId,
			sessionFile: sessionPath,
			isCompacting: false,
		});
		const entries = await h.omo.command<{
			entries: { type: string; message?: { role: string } }[];
		}>("get_entries", { sessionId });
		expect(entries.entries.filter((entry) => entry.type === "compaction").length).toBeGreaterThan(0);
		expect(
			entries.entries.filter(
				(entry) => entry.type === "message" && entry.message?.role === "user",
			),
		).toHaveLength(22);
		expect(
			h.events
				.slice(mark)
				.filter(
					(event) =>
						event.sessionId === sessionId &&
						(event.type === "session_closed" || event.type === "session_replaced"),
				),
		).toHaveLength(0);
	} finally {
		await h.stop();
	}
}, 180_000);
