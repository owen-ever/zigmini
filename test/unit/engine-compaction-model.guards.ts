import { deepStrictEqual, rejects, strictEqual, throws } from "node:assert/strict";
import { load, PATCH, type Model, type Modules, type Scenario } from "../fixtures/engine-compaction-model.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
export { load };

const publicModel = { name: "Public fixture model", baseUrl: "https://api.example.com", input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, reasoning: false };
const claude = (id: string, contextWindow = 200000): Model => ({ ...publicModel, provider: "anthropic-subscription", id, contextWindow, maxTokens: 32768, api: "anthropic-messages" });
const gpt = (id: string): Model => ({ ...publicModel, provider: "chatgpt-subscription", id, contextWindow: 400000, maxTokens: 32768, api: "openai-codex-responses" });
const opus = claude("claude-opus-4-6"), sonnet = claude("claude-sonnet-4-6"), luna = gpt("gpt-5.6-luna"), fast = gpt("gpt-5.6-luna-fast"), sol = gpt("gpt-5.6-sol");
const customClaude = { ...opus, provider: "public-claude-provider" }, customGpt = { ...sol, provider: "public-gpt-provider" };
const nativeClaude = { ...opus, provider: "anthropic" }, nativeGpt = { ...sol, provider: "openai", api: "openai-responses" };
const catalog = [opus, sonnet, sol, fast, luna];
const kind = (value: unknown): string | undefined => {
	if (typeof value !== "object" || value === null || !("failure" in value)) return undefined;
	const failure = value.failure;
	return typeof failure === "object" && failure !== null && "kind" in failure && typeof failure.kind === "string" ? failure.kind : undefined;
};
const cases: { name: string; scenario: Scenario; expected: Model }[] = [
	{ name: "fresh Claude-only selects Sonnet", scenario: { model: opus, catalog: [opus, sonnet] }, expected: sonnet },
	{ name: "fresh GPT-only prefers regular Luna over earlier fast Luna", scenario: { model: sol, catalog: [sol, fast, luna] }, expected: luna },
	{ name: "both providers do not redirect Claude to Luna", scenario: { model: opus, catalog }, expected: sonnet },
	{ name: "both providers do not redirect GPT to Sonnet", scenario: { model: sol, catalog }, expected: luna },
	{ name: "current Sonnet wins before registry order", scenario: { model: sonnet, catalog: [claude("claude-sonnet-earlier"), sonnet] }, expected: sonnet },
	{ name: "current fast Luna stays first", scenario: { model: fast, catalog }, expected: fast },
	{ name: "missing preferred candidate stays on the current model", scenario: { model: opus, catalog: [opus, luna], available: [opus] }, expected: opus },
	{ name: "unknown model family uses only the current model", scenario: { model: claude("public-custom-chat"), catalog: [claude("public-custom-chat"), sonnet] }, expected: claude("public-custom-chat") },
	{ name: "unknown provider with Claude names keeps its current model", scenario: { model: customClaude, catalog: [customClaude, { ...customClaude, id: sonnet.id }] }, expected: customClaude },
	{ name: "unknown provider with GPT names keeps its current model", scenario: { model: customGpt, catalog: [customGpt, { ...customGpt, id: luna.id }] }, expected: customGpt },
	{ name: "unknown provider still honors an explicit cross-provider override", scenario: { model: customClaude, catalog: [customClaude, luna], global: { compaction: { model: `${luna.provider}/${luna.id}` } } }, expected: luna },
	{ name: "native Anthropic identity enables Sonnet preference", scenario: { model: nativeClaude, catalog: [nativeClaude, { ...nativeClaude, id: sonnet.id }] }, expected: { ...nativeClaude, id: sonnet.id } },
	{ name: "native OpenAI identity enables Luna preference", scenario: { model: nativeGpt, catalog: [nativeGpt, { ...nativeGpt, id: luna.id }] }, expected: { ...nativeGpt, id: luna.id } },
	{ name: "snapshot excludes a catalog-only preferred candidate", scenario: { model: opus, catalog, available: [opus, luna] }, expected: opus },
	{ name: "global explicit cross-provider is preserved", scenario: { model: opus, catalog, global: { compaction: { model: `${luna.provider}/${luna.id}` } } }, expected: luna },
	{ name: "trusted project explicit wins over global", scenario: { model: opus, catalog, global: { compaction: { model: `${sonnet.provider}/${sonnet.id}` } }, project: { compaction: { model: `${luna.provider}/${luna.id}` } } }, expected: luna },
	{ name: "project auto overrides global fixed Luna", scenario: { model: opus, catalog, global: { compaction: { model: `${luna.provider}/${luna.id}` } }, project: { compaction: { model: "auto" } } }, expected: sonnet },
	{ name: "runtime explicit wins over trusted project auto", scenario: { model: opus, catalog, project: { compaction: { model: "auto" } }, runtime: { compaction: { model: `${luna.provider}/${luna.id}` } } }, expected: luna },
	{ name: "runtime auto overrides both persisted fixed layers", scenario: { model: opus, catalog, global: { compaction: { model: `${luna.provider}/${luna.id}` } }, project: { compaction: { model: `${sol.provider}/${sol.id}` } }, runtime: { compaction: { model: "auto" } } }, expected: sonnet },
	{ name: "untrusted project does not override global", scenario: { model: opus, catalog, project: { compaction: { model: `${luna.provider}/${luna.id}` } }, trusted: false }, expected: sonnet },
	{ name: "session model wins over stored default", scenario: { model: opus, catalog, global: { defaultModel: `${sol.provider}/${sol.id}` } }, expected: sonnet },
];

export const GUARDS: readonly Guard<Modules>[] = [
	...cases.map(({ name, scenario, expected }) => ({ name, run: async ({ create }: Modules) => {
		const original = structuredClone(scenario);
		const harness = create(scenario);
		strictEqual(harness.select() instanceof Promise, false);
		strictEqual(harness.authCalls.length, 0);
		const result = await harness.run();
		deepStrictEqual(harness.sent.map((call) => [call.model.provider, call.model.id]), [[expected.provider, expected.id]]);
		strictEqual(harness.sent.filter((call) => call.model.provider !== expected.provider).length, 0);
		deepStrictEqual(harness.writes, []);
		deepStrictEqual(scenario, original);
		deepStrictEqual([result.details.requestedProvider, result.details.requestedModel], [expected.provider, expected.id]);
		strictEqual(result.details.selectionMode, scenario.runtime?.compaction?.model === "auto" || scenario.project?.compaction?.model === "auto" && scenario.runtime?.compaction?.model === undefined || !scenario.global?.compaction?.model && !scenario.project?.compaction?.model || scenario.trusted === false ? "auto" : "explicit");
	} })),
	...["", "invalid", "/missing-provider", "provider/", " provider/model", "missing/model", 17, null].map((override) => ({
		name: `invalid explicit ${JSON.stringify(override)} fails without fallback or dispatch`,
		run: async ({ create }: Modules) => {
			const harness = create({ model: opus, catalog, global: { compaction: { model: override } } });
			await rejects(harness.run(), (error) => kind(error) === "invalid_model");
			deepStrictEqual([harness.sent.length, harness.authCalls.length, harness.writes.length], [0, 0, 0]);
		},
	})),
	...(["auto", `${luna.provider}/${luna.id}`] as const).map((override) => ({
		name: `spent ${override} cannot silently use another provider`,
		run: async ({ create }: Modules) => {
			const harness = create({ model: opus, catalog, spent: [override === "auto" ? opus.provider : luna.provider], global: { compaction: { model: override } } });
			await rejects(harness.run(), (error) => kind(error) === "quota");
			strictEqual(harness.sent.length, 0);
		},
	})),
	{ name: "explicit disabled provider is unavailable, not an auto fallback", run: async ({ create }) => {
		const harness = create({ model: opus, catalog, disabled: [luna.provider], global: { compaction: { model: `${luna.provider}/${luna.id}` } } });
		await rejects(harness.run(), (error) => kind(error) === "model_unavailable");
		strictEqual(harness.sent.length, 0);
	} },
	{ name: "known filtered explicit model is unavailable even though its catalog entry exists", run: async ({ create }) => {
		const harness = create({ model: opus, catalog, available: [opus, sol], global: { compaction: { model: `${luna.provider}/${luna.id}` } } });
		await rejects(harness.run(), (error) => kind(error) === "model_unavailable");
		strictEqual(harness.sent.length, 0);
	} },
	{ name: "a non-chat explicit model cannot reach request authentication", run: async ({ create }) => {
		const image: Model = { ...luna, id: "public-image-model", type: "image" };
		const harness = create({ model: opus, catalog: [opus, image], global: { compaction: { model: `${image.provider}/${image.id}` } } });
		await rejects(harness.run(), (error) => kind(error) === "invalid_model");
		deepStrictEqual([harness.sent.length, harness.authCalls.length], [0, 0]);
	} },
	...["auth_missing", "auth_expired", "quota", "org_denied", "model_unavailable"].map((failure) => ({
		name: `${failure} at request preparation produces zero dispatches and no provider fallback`,
		run: async ({ create }: Modules) => {
			const harness = create({ model: opus, catalog, authFailure: failure });
			await rejects(harness.run(), (error) => kind(error) === failure);
			deepStrictEqual([harness.sent.length, harness.authCalls, harness.writes], [0, [opus.provider], []]);
		},
	})),
	...["quota", "org_denied", "model_unavailable"].map((failure) => ({
		name: `${failure} after request dispatch never retries another model`,
		run: async ({ create }: Modules) => {
			const harness = create({ model: opus, catalog, dispatchFailure: failure });
			await rejects(harness.run(), (error) => kind(error) === failure);
			deepStrictEqual(harness.sent.map((call) => call.model.id), [sonnet.id]);
		},
	})),
	{ name: "selection is synchronous while auth completion gates dispatch", run: async ({ create }) => {
		const auth = Promise.withResolvers<void>();
		const harness = create({ model: opus, catalog, authReady: auth.promise });
		strictEqual(harness.select(), sonnet);
		strictEqual(harness.authCalls.length, 0);
		const pending = harness.run();
		strictEqual(harness.sent.length, 0);
		auth.resolve();
		await pending;
		strictEqual(harness.sent.length, 1);
	} },
	{ name: "next compaction uses a changed session model, never the prior picker", run: async ({ create }) => {
		const harness = create({ model: opus, catalog });
		await harness.run();
		harness.setModel(sol);
		await harness.run();
		deepStrictEqual(harness.sent.map((call) => call.model.id), [sonnet.id, luna.id]);
	} },
	{ name: "core auth uses the selected provider and does not swallow an expired credential", run: async ({ create }) => {
		const harness = create({ model: opus, catalog, authFailure: "auth_expired" });
		await rejects(harness.coreAuth(), (error) => typeof error === "object" && error !== null && "kind" in error && error.kind === "auth_expired");
		deepStrictEqual(harness.authCalls, [sonnet.provider]);
		strictEqual(harness.sent.length, 0);
	} },
	{ name: "metadata records the selection mode before asynchronous authentication", run: async ({ create }) => {
		const auth = Promise.withResolvers<void>();
		const harness = create({ model: opus, catalog, global: { compaction: { model: "auto" } }, authReady: auth.promise });
		const pending = harness.run();
		if (!harness.settings.compaction) throw new Error("fixture_settings_missing");
		harness.settings.compaction.model = `${luna.provider}/${luna.id}`;
		auth.resolve();
		const result = await pending;
		deepStrictEqual([result.details.selectionMode, result.details.requestedModel], ["auto", sonnet.id]);
	} },
	{ name: "small preferred model is skipped with full user assistant and tool input intact", run: async ({ create }) => {
		const input = [
			{ role: "user", content: [{ type: "text", text: "PUBLIC_EARLY_51 " + "public text ".repeat(16000) }], timestamp: 1 },
			{ role: "assistant", api: opus.api, provider: opus.provider, model: opus.id, stopReason: "toolUse",
				usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
				content: [{ type: "toolCall", id: "public-call-52", name: "read", arguments: { path: "public.txt" } }], timestamp: 2 },
			{ role: "toolResult", content: [{ type: "text", text: "PUBLIC_TOOL_53" }], toolCallId: "public-call-52", toolName: "read", isError: false, timestamp: 3 },
		];
		const harness = create({ model: opus, catalog: [opus, claude(sonnet.id, 64000), luna], input, tools: [{ name: "read", parameters: { type: "object" } }] });
		await harness.run();
		strictEqual(harness.sent[0]?.model.id, opus.id);
		deepStrictEqual(harness.sent[0]?.context.messages.slice(0, input.length), input);
	} },
	{ name: "candidate capacity includes system and tools, not just messages", run: async ({ create }) => {
		const harness = create({ model: opus, catalog: [opus, claude(sonnet.id, 64000)], systemPrompt: "system ".repeat(22000), tools: [{ name: "read", description: "schema ".repeat(1000) }] });
		await harness.run();
		strictEqual(harness.sent[0]?.model.id, opus.id);
	} },
	{ name: "exact input plus output budget fits, one extra token does not", run: ({ create }) => {
		const model = claude("claude-sonnet-boundary", 64000);
		const harness = create({ model, catalog: [model] });
		strictEqual(harness.select(32000), model);
		throws(() => harness.select(32001), (error) => kind(error) === "context_budget");
	} },
	{ name: "explicit too-small model fails without trimming or fallback", run: async ({ create }) => {
		const small = claude(sonnet.id, 64000);
		const harness = create({ model: opus, catalog: [opus, small], global: { compaction: { model: `${small.provider}/${small.id}` } }, systemPrompt: "system ".repeat(22000) });
		await rejects(harness.run(), (error) => kind(error) === "context_budget");
		strictEqual(harness.sent.length, 0);
	} },
	{ name: "post-transform request growth is rejected before dispatch", run: async ({ create }) => {
		const harness = create({ model: sonnet, catalog: [sonnet], transform: (messages) => [...messages, { role: "user", content: "public ".repeat(140000) }] });
		await rejects(harness.run(), (error) => kind(error) === "context_budget");
		strictEqual(harness.sent.length, 0);
	} },
	{ name: "requested selection is separate from provider-observed response and auxiliary purpose", run: async ({ create }) => {
		const harness = create({ model: opus, catalog, observed: { provider: opus.provider, model: "public-observed-version" } });
		const result = await harness.run();
		deepStrictEqual([result.details.requestedModel, result.details.observedModel], [sonnet.id, "public-observed-version"]);
		strictEqual(harness.sent[0]?.options.streamKind, "auxiliary");
		deepStrictEqual(harness.sent[0]?.options.env, { FIXTURE_PROVIDER: opus.provider });
	} },
	{ name: "selection alone never fabricates an observed response model", run: async ({ create }) => {
		const result = await create({ model: opus, catalog }).run();
		strictEqual(result.details.observedModel, undefined);
		strictEqual(result.details.observedProvider, undefined);
	} },
	...[undefined, "auto", "", "bad", `${luna.provider}/${luna.id}`].flatMap((override) =>
		["manual", "threshold", "overflow", "extension"].map((reason) => ({
			name: `SDK-owned ${reason} with ${String(override)} preserves ownership`,
			run: ({ create }: Modules) => {
				const harness = create({ model: opus, catalog, owner: "sdk", global: { compaction: { model: override } } });
				strictEqual(harness.owns(reason), reason === "manual" || override === `${luna.provider}/${luna.id}`);
			},
		}))),
	{ name: "SDK resume off and default Senpi owner retain auto compaction", run: ({ create }) => {
		strictEqual(create({ model: opus, catalog, owner: "sdk", resumeMode: "off", global: { compaction: { model: "auto" } } }).owns("threshold"), true);
		strictEqual(create({ model: opus, catalog }).owns("threshold"), true);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: '+        const family = ["anthropic", "anthropic-subscription"]', lines: 2 },
	{ file: PATCH, anchor: '+        const explicit = override !== undefined', lines: 1 },
	{ file: PATCH, anchor: '+            return model.contextWindow > 0 &&', lines: 1 },
	{ file: PATCH, anchor: '+            if (candidate.provider === sessionModel.provider', lines: 1 },
	{ file: PATCH, anchor: '+        if (typeof override === "string" &&', lines: 1 },
	{ file: PATCH, anchor: '+                        return runner.getCompactionModelFn?.(inputTokens);', lines: 1 },
	{ file: PATCH, anchor: '+    const messages = [...snapshot.preparation.messagesToSummarize', lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "provider-identity-removal", pattern: /\["(?:anthropic|openai)", "(?:anthropic-subscription|chatgpt-subscription)"\]\.includes\(sessionModel\.provider\) && /g, replace: () => "" },
	{ name: "budget-forwarding-removal", pattern: /\?\.\(inputTokens\)/g, replace: () => "?.()" },
	{ name: "oldest-input-removal", pattern: /\[\.\.\.snapshot\.preparation\.messagesToSummarize, \.\.\.snapshot\.preparation\.turnPrefixMessages\]/g, replace: (match) => `${match}.slice(1)` },
];
