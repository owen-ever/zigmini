import { expect, test } from "bun:test";
import { startHarness } from "./harness.ts";
import { seedCompaction, snapshot } from "../fixtures/compaction-policy.ts";

/** Real bridge, candidate, actual Claude pool whose only account is blocked, and only synthetic credentials. */
const blockedPool = (contextWindow: number) => startHarness({
	modelGeometry: { contextWindow, maxTokens: 4096 },
	secondModelGeometry: { contextWindow: 131072, maxTokens: 4096 },
	compactionSettings: { model: "anthropic-subscription/claude-sonnet-5-5",
		speculativeEnabled: false, idleCompactionEnabled: false },
	extensions: [new URL("../fixtures/compaction-recovery-pool.ts", import.meta.url).pathname],
	inheritedEnv: { ...process.env, CLAUDE_CODE_OAUTH_TOKEN: "public-synthetic-test-only" },
});

// Operator decision (2026-12-23, senpi#9320): another model may write a summary the chosen one cannot.
test("the session's own model writes the summary when the account of the summary model is blocked", async () => {
	const h = await blockedPool(262144);
	try {
		const seeded = await seedCompaction(h, "public-other-model.jsonl", 150000);
		const { sessionId } = await h.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: seeded.path, cwd: h.workDir, kind: "interactive", auto_title: false,
		});
		await h.omo.command("compact", { sessionId });
		const after = await snapshot(h, sessionId);
		expect(after.records.filter((entry) => entry.type === "compaction")).toMatchObject([{ details: { requestedProvider: "fake", requestedModel: "fake-1" } }]);
		const pool = await h.omo.command<{ sdkCalls: number }>("extension_request", { sessionId, name: "zgw.recovery.pool" });
		expect(pool.sdkCalls).toBe(0);
	} finally { await h.stop(); }
}, 120000);

test("blocked summarizer is not retried and explicit switch recovers through a durable resume slice", async () => {
	// Given: the session runs on the blocked account too, and its conversation fits none of the other models, so nothing can write the summary.
	const h = await blockedPool(131072);
	try {
		const seeded = await seedCompaction(h, "public-recovery.jsonl", 150000, ["anthropic-subscription", "claude-sonnet-5-5"]);
		const { sessionId } = await h.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: seeded.path, cwd: h.workDir, kind: "interactive", auto_title: false,
		});
		const opened = await h.omo.command<{ model: { provider: string; id: string } }>("get_state", { sessionId });
		expect([opened.model.provider, opened.model.id]).toEqual(["anthropic-subscription", "claude-sonnet-5-5"]);
		const before = await snapshot(h, sessionId);
		const probe = () => h.omo.command<{ reads: number; sdkCalls: number; retryAt: number }>(
			"extension_request", { sessionId, name: "zgw.recovery.pool" });
		let firstReads = 0;
		for (let attempt = 0; attempt < 3; attempt++) {
			const mark = h.events.length;
			const terminal = h.waitForEvent("real failed summary terminal", (event) =>
				event.sessionId === sessionId && h.events.indexOf(event) >= mark && event.type === "compaction_end", 30000);
			// When: manual compaction hits the local pool, then repeats before its deadline.
			await h.omo.command("compact", { sessionId }).then(
				async () => {
					const written = (await snapshot(h, sessionId)).records.filter((entry) => entry.type === "compaction").at(-1);
					const { model } = await h.omo.command<{ model?: { provider?: string; id?: string } }>("get_state", { sessionId });
					throw new Error(`blocked_compaction_succeeded: ${JSON.stringify({ details: written?.details, session: [model?.provider, model?.id] }).slice(0, 600)}`);
				},
				(error: unknown) => { if (!(error instanceof Error)) throw error; },
			);
			const end = await terminal;
			expect(end.failure).toMatchObject({
				kind: "account_blocked", provider: "anthropic-subscription", model: "claude-sonnet-5-5",
				requestSent: false, inputTokensSource: "estimate",
			});
			const pool = await probe();
			if (attempt === 0) { firstReads = pool.reads; expect(firstReads).toBeGreaterThan(0); }
			else expect(pool.reads).toBe(firstReads);
			expect(pool.sdkCalls).toBe(0);
		}
		const beforeSwitch = await snapshot(h, sessionId);
		const mark = h.events.length;
		const changed = h.waitForEvent("durable target model applied", (event) =>
			event.sessionId === sessionId && h.events.indexOf(event) >= mark && event.type === "model_changed", 30000);
		const response = await h.omo.command("extension_request", {
			sessionId, name: "zgw.set_model", data: { provider: "fake", modelId: "fake-2" },
		});
		await changed;
		const state = await h.omo.command<{ model: { provider: string; id: string }; pendingModelSwitch: unknown }>("get_state", { sessionId });
		const after = await snapshot(h, sessionId);
		// Then: original source entries survive, and application is both durable and truthful.
		expect(response).toMatchObject({ applied: true, current: { provider: "fake", modelId: "fake-2" }, pending: null });
		expect(state.model.id).toBe("fake-2");
		expect(state.pendingModelSwitch).toBeNull();
		for (const entry of before.records) expect(after.records.find((record) => record.id === entry.id)).toEqual(entry);
		const checkpoint = after.records.find((entry) => entry.type === "compaction");
		expect(checkpoint).toMatchObject({ parentId: beforeSwitch.records.at(-1)?.id,
			details: { originalLeafId: beforeSwitch.records.at(-1)?.id, recoveryOrigin: "explicit-model-switch" } });
		expect(after.active.length).toBeLessThan(before.active.length);
		expect((await probe()).reads).toBe(firstReads);
		expect((await probe()).sdkCalls).toBe(0);
	} finally { await h.stop(); }
}, 120000);
