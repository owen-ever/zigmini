import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Claude Sonnet 5.6 (improvement 682): engine 5.1.79 did not know claude-sonnet-5-6, so the sonnet-5-6 patch added its catalog
// entry, gave it the Sonnet 5.5 prompt and marked it as rejecting forced tool use. senpi 2026.12.23-4 has the entry
// (packages/ai/src/providers/data/anthropic.json) and the rule (packages/ai/src/utils/prompt-cache-ttl.ts). Its prompt differs:
// Sonnet 5.6 gets the common prompt, which the operator accepted on 2026-12-23, so no part of the patch is ported.
interface Model { readonly id: string; readonly [key: string]: unknown }
export interface Modules {
	readonly presetFor: (provider: string, id: string) => string | undefined;
	readonly catalog: ReadonlyMap<string, Model>;
	readonly forcedToolChoice: (id: string) => boolean;
}

export async function load(): Promise<Modules> {
	const { tree } = upstreamSource("senpi");
	const { resolvePresetName } = await import(join(tree, "packages/coding-agent/src/core/extensions/builtin/prompt-preset/contract.ts")) as
		{ resolvePresetName(input: { providerID: string; modelID: string }): string | undefined };
	const { getModels } = await import(join(tree, "packages/ai/src/compat.ts")) as { getModels(provider: string): readonly Model[] };
	const { getAnthropicCompat } = await import(join(tree, "packages/ai/src/utils/prompt-cache-ttl.ts")) as
		{ getAnthropicCompat(model: object): { supportsForcedToolChoice: boolean } };
	return {
		presetFor: (providerID, modelID) => resolvePresetName({ providerID, modelID }),
		catalog: new Map(getModels("anthropic").map((model) => [model.id, model])),
		forcedToolChoice: (id) => getAnthropicCompat({ id, provider: "anthropic", api: "anthropic-messages", baseUrl: "https://api.anthropic.com" }).supportsForcedToolChoice,
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "Claude Sonnet 5.6 gets the common prompt and Claude Opus 5.6 its own",
		run({ presetFor }) {
			for (const provider of ["anthropic-subscription", "anthropic"]) {
				for (const id of ["claude-sonnet-5-6", "claude-sonnet-5.6", "claude-sonnet-5-6-20261221"]) strictEqual(presetFor(provider, id), undefined, id);
				for (const [id, preset] of [["claude-opus-5-6", "claude-opus-5-6"], ["claude-opus-5-5", "claude-opus-5-5"], ["claude-sonnet-5-5", "claude-sonnet-5-5"]] as const)
					strictEqual(presetFor(provider, id), preset, id);
			}
		},
	},
	{
		name: "the catalog lists Claude Sonnet 5.6 with the documented limits, prices and thinking levels",
		run({ catalog }) {
			const model: Model = catalog.get("claude-sonnet-5-6") ?? { id: "missing" };
			const { name, api, contextWindow, maxTokens, reasoning, input, cost, thinkingLevelMap } = model;
			deepStrictEqual({ name, api, contextWindow, maxTokens, reasoning, input, cost, thinkingLevelMap }, {
				name: "Claude Sonnet 5.6", api: "anthropic-messages", contextWindow: 1_000_000, maxTokens: 128_000, reasoning: true, input: ["text", "image"],
				cost: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
				thinkingLevelMap: { off: null, minimal: null, low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" },
			});
		},
	},
	{
		name: "a tool choice is never forced on Claude Sonnet 5.6",
		run({ forcedToolChoice }) {
			for (const id of ["claude-sonnet-5-6", "claude-sonnet-5.6", "claude-sonnet-5-6-20261221", "claude-sonnet-5-5"]) strictEqual(forcedToolChoice(id), false, id);
			for (const id of ["claude-sonnet-5", "claude-sonnet-4-6", "claude-sonnet-5-60"]) strictEqual(forcedToolChoice(id), true, id);
		},
	},
];
