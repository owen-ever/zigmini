import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FAKE_MODEL, FAKE_PROVIDER, SECOND_FAKE_MODEL, startHarness } from "./harness.ts";

type State = {
	readonly model: { readonly provider: string; readonly id: string };
	readonly thinkingLevel: string;
	readonly thinkingSelection: { readonly level: string; readonly source: string };
};

test.each(["low", "xhigh"])("same-model cold reattach preserves explicit high instead of remembered %s", async (remembered) => {
	const h = await startHarness({
		thinkingLevelMap: { low: "low", medium: "medium", high: "high", xhigh: "xhigh" },
	});
	try {
		const sessionPath = join(h.sessionDir, "thinking-reattach.jsonl");
		const open = await h.omo.command<{ sessionId: string }>("open_session", {
			sessionPath, cwd: h.workDir, kind: "interactive",
		});
		// Native does not flush a new session file until it has an assistant message.
		const idle = h.waitForEvent("agent_idle", (event) => event.type === "agent_idle" && event.sessionId === open.sessionId);
		await h.omo.command("prompt", { sessionId: open.sessionId, message: "hello" });
		await idle;
		// Persist a different model preference, then select high for this session only.
		await h.omo.command("set_thinking_level", { sessionId: open.sessionId, level: remembered });
		await h.omo.command("set_thinking_level", { sessionId: open.sessionId, level: "high", scope: "turn" });
		await h.omo.command("close_session", { sessionId: open.sessionId });
		const reopened = await h.omo.command<{ sessionId: string; state: State }>("open_session", {
			sessionPath, cwd: h.workDir, kind: "interactive",
		});
		expect(reopened.state.thinkingSelection).toEqual({ level: "high", source: "explicit" });
		const settings = readFileSync(join(h.agentDir, "settings.json"), "utf8");
		// Since senpi 2026.10.13 (OMO 5.1.33) the per-model thinking memory lives in state.json, not settings.json.
		// Bug 369: the gateway's engine host is session-scoped, so the remembering RPC path does not write it.
		const memory = () => existsSync(join(h.agentDir, "state.json"))
			? JSON.parse(readFileSync(join(h.agentDir, "state.json"), "utf8")).modelThinkingLevels
			: undefined;
		const remembers = memory();
		expect(remembers?.[`${FAKE_PROVIDER}/${FAKE_MODEL}`]).toBeUndefined();
		const history = await h.omo.command<{ entries: unknown[] }>("get_entries", { sessionId: reopened.sessionId });
		const selected = await h.omo.command("extension_request", {
			sessionId: reopened.sessionId, name: "zgw.set_model",
			data: { provider: FAKE_PROVIDER, modelId: FAKE_MODEL },
		});
		expect(selected).toEqual({ provider: FAKE_PROVIDER, modelId: FAKE_MODEL,
			current: { provider: FAKE_PROVIDER, modelId: FAKE_MODEL }, pending: null, applied: true });
		const preserved = await h.omo.command<State>("get_state", { sessionId: reopened.sessionId });
		expect(preserved.thinkingLevel).toBe("high");
		expect(preserved.thinkingSelection).toEqual({ level: "high", source: "explicit" });
		expect(await h.omo.command<{ entries: unknown[] }>("get_entries", { sessionId: reopened.sessionId })).toEqual(history);

		// Explicit reasoning and different-model changes must remain available.
		await h.omo.command("set_thinking_level", { sessionId: reopened.sessionId, level: "medium", scope: "turn" });
		expect((await h.omo.command<State>("get_state", { sessionId: reopened.sessionId })).thinkingSelection)
			.toEqual({ level: "medium", source: "explicit" });
		await h.omo.command("extension_request", {
			sessionId: reopened.sessionId, name: "zgw.set_model",
			data: { provider: FAKE_PROVIDER, modelId: SECOND_FAKE_MODEL },
		});
		expect((await h.omo.command<State>("get_state", { sessionId: reopened.sessionId })).model.id).toBe(SECOND_FAKE_MODEL);
		await h.omo.command("extension_request", {
			sessionId: reopened.sessionId, name: "zgw.set_model",
			data: { provider: FAKE_PROVIDER, modelId: FAKE_MODEL },
		});
		const switchedBack = await h.omo.command<State>("get_state", { sessionId: reopened.sessionId });
		expect(switchedBack.model.id).toBe(FAKE_MODEL);
		// Bug 369: a session-scoped switch keeps the session's own level (medium) both ways,
		// without reading or changing the shared preference.
		expect(switchedBack.thinkingSelection).toEqual({ level: "medium", source: "explicit" });
		expect(readFileSync(join(h.agentDir, "settings.json"), "utf8")).toBe(settings);
		expect(memory()).toEqual(remembers);
		expect(readFileSync(join(h.agentDir, "auth.json"), "utf8")).toBe(h.canonicalAuth);
	} finally {
		await h.stop();
	}
}, 180_000);
