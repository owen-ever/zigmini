import { expect, test } from "bun:test";
import type { OmoClient } from "../../src/omo/client.ts";
import { parseSummaryModels, SpeechSummarizer } from "../../src/speech-summary.ts";

class FakeOmo {
	readonly calls: { type: string; params: Record<string, unknown> }[] = [];
	reply: (sessionId: string) => void = () => {};

	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		this.calls.push({ type, params });
		if (type === "open_session") return { sessionId: `sum${this.calls.filter((c) => c.type === "open_session").length}` };
		if (type === "prompt") queueMicrotask(() => this.reply(String(params.sessionId)));
		return {};
	}
}

function setup() {
	const omo = new FakeOmo();
	const summarizer = new SpeechSummarizer(omo as unknown as OmoClient, {
		sessionDir: "/s",
		cwd: "/w",
		models: parseSummaryModels("anthropic-subscription=claude-sonnet-5, chatgpt-subscription=gpt-6-luna-fast"),
	});
	omo.reply = (sessionId) => {
		summarizer.onEvent({ type: "message_end", sessionId, message: { role: "assistant", provider: "anthropic-subscription", content: [{ type: "text", text: " 요약입니다. " }] } });
		summarizer.onEvent({ type: "agent_settled", sessionId });
	};
	return { omo, summarizer };
}

test("summaries use the lower model of the provider that wrote the last answer and reuse one worker session", async () => {
	const { omo, summarizer } = setup();
	summarizer.onEvent({ type: "message_end", sessionId: "main", message: { role: "assistant", provider: "chatgpt-subscription" } }, true);
	expect(await summarizer.summarize("긴 답변")).toBe("요약입니다.");
	expect(await summarizer.summarize("또 다른 답변")).toBe("요약입니다.");
	const opens = omo.calls.filter((c) => c.type === "open_session");
	expect(opens).toHaveLength(1);
	expect(opens[0]?.params).toMatchObject({ provider: "chatgpt-subscription", modelId: "gpt-6-luna-fast", thinkingLevel: "off", kind: "worker" });
	expect(String(omo.calls.find((c) => c.type === "prompt")?.params.message)).toContain("긴 답변");
});

test("summary worker replies do not change which provider is followed", async () => {
	const { omo, summarizer } = setup();
	summarizer.onEvent({ type: "message_end", sessionId: "main", message: { role: "assistant", provider: "chatgpt-subscription" } }, true);
	await summarizer.summarize("a");
	summarizer.reset();
	await summarizer.summarize("b");
	const opens = omo.calls.filter((c) => c.type === "open_session");
	expect(opens.map((c) => c.params.modelId)).toEqual(["gpt-6-luna-fast", "gpt-6-luna-fast"]);
});

test("an empty summary is reported as an error and the worker is closed", async () => {
	const { omo, summarizer } = setup();
	omo.reply = (sessionId) => summarizer.onEvent({ type: "agent_settled", sessionId });
	await expect(summarizer.summarize("x")).rejects.toThrow("summary_empty");
	expect(omo.calls.some((c) => c.type === "close_session")).toBe(true);
});

test("unbound, work, and retired summary events cannot select a provider or supply the speech result", async () => {
	const { omo, summarizer } = setup();
	summarizer.onEvent({ type: "message_end", sessionId: "main", message: { role: "assistant", provider: "chatgpt-subscription" } }, true);
	for (const sessionId of ["work-live", "work-stale", "unknown"]) {
		summarizer.onEvent({ type: "message_end", sessionId, message: { role: "assistant", provider: "anthropic-subscription", content: [{ type: "text", text: "worker-output" }] } });
		summarizer.onEvent({ type: "agent_settled", sessionId });
	}
	expect(await summarizer.summarize("published")).toBe("요약입니다.");
	summarizer.reset();
	summarizer.onEvent({ type: "message_end", sessionId: "sum1", message: { role: "assistant", provider: "anthropic-subscription" } });
	expect(await summarizer.summarize("next")).toBe("요약입니다.");
	expect(omo.calls.filter((call) => call.type === "open_session").map((call) => call.params.provider))
		.toEqual(["chatgpt-subscription", "chatgpt-subscription"]);
});
