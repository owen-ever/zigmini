import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { importPlaced, upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Claude Opus 5.6 (improvement 681): engine 5.1.79 did not know claude-opus-5-6, so the opus-5-6 patch added its catalog
// entry, gave it a prompt preset and the Opus 5.5 fallback chain, and marked it as rejecting forced tool use. senpi
// 2026.12.23-4 has all four: the catalog entry (packages/ai/src/providers/data/anthropic.json), a chain
// (retry-fallback/settings.ts:85), the forced tool choice rule (packages/ai/src/utils/prompt-cache-ttl.ts:72-73) and a
// preset. Two values differ from the old patch, and the guards pin upstream's: Opus 5.6 gets its own `claude-opus-5-6`
// preset (prompt-preset/contract.ts:86-88), not the Opus 5.5 one, and its catalog entry adds a server-side fallback to
// Opus 5.5 (`compat.allowedFallbackModels`, Anthropic API key lane only). The guards run the engine's own catalog flattener,
// preset resolver, fallback settings resolver and Anthropic compat resolver on the unmodified source.
const AI = "packages/ai/src";
const CODING = "packages/coding-agent/src/core";
const CATALOG = `${AI}/providers/data/anthropic.json`;
const MODEL_CATALOG = `${AI}/model-catalog.ts`;
const TOOL_RULES = `${AI}/utils/prompt-cache-ttl.ts`;
const PRESET = `${CODING}/extensions/builtin/prompt-preset/contract.ts`;
const FALLBACK = `${CODING}/retry-fallback/settings.ts`;
const OPUS_CHAIN = ["claude-fable-5-2:medium", "kimi-k3.1-pro:max"];

type Model = Readonly<Record<string, unknown>> & { readonly id: string; readonly name: string; readonly compat?: Readonly<Record<string, unknown>> };
export interface Modules {
	readonly catalog: Readonly<Record<string, Model>>;
	readonly presetFor: (providerID: string, modelID: string) => string | undefined;
	readonly fallbackChains: () => Readonly<Record<string, readonly string[]>>;
	readonly forcedToolChoice: (id: string) => boolean;
}

export async function load(): Promise<Modules> {
	const source = upstreamSource("senpi");
	const { flattenChatModelCatalog } = (await importPlaced(source, [MODEL_CATALOG]))[MODEL_CATALOG] as
		{ flattenChatModelCatalog: (provider: string, groups: unknown) => Record<string, Model> };
	const { resolvePresetName } = (await importPlaced(source, [PRESET]))[PRESET] as
		{ resolvePresetName: (input: { providerID: string; modelID: string }) => string | undefined };
	const { resolveRetryFallbackSettings } = (await importPlaced(source, [FALLBACK]))[FALLBACK] as
		{ resolveRetryFallbackSettings: (settings: unknown) => { chains: Record<string, string[]> } };
	const { getAnthropicCompat } = (await importPlaced(source, [TOOL_RULES]))[TOOL_RULES] as
		{ getAnthropicCompat: (model: unknown) => { supportsForcedToolChoice: boolean } };
	return {
		catalog: flattenChatModelCatalog("anthropic", JSON.parse(source.read(CATALOG))),
		presetFor: (providerID, modelID) => resolvePresetName({ providerID, modelID }),
		fallbackChains: () => resolveRetryFallbackSettings({}).chains,
		forcedToolChoice: (id) => getAnthropicCompat({ id, provider: "anthropic", api: "anthropic-messages", baseUrl: "https://api.anthropic.com" })
			.supportsForcedToolChoice,
	};
}

function model(catalog: Modules["catalog"], id: string): Model {
	const found = catalog[id];
	if (found === undefined) throw new Error(`opus56_catalog_missing:${id}`);
	return found;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		// Fails if the chat:claude-opus-5-6 entry of anthropic.json goes or changes these values.
		name: "upstream opus-5-6: the Anthropic catalog lists Claude Opus 5.6 with the documented limits, prices and thinking levels",
		run({ catalog }) {
			const opus = model(catalog, "claude-opus-5-6");
			strictEqual(opus.name, "Claude Opus 5.6");
			strictEqual(opus.provider, "anthropic");
			strictEqual(opus.api, "anthropic-messages");
			strictEqual(opus.contextWindow, 1_000_000);
			strictEqual(opus.maxTokens, 128_000);
			strictEqual(opus.reasoning, true);
			deepStrictEqual(opus.input, ["text", "image"]);
			deepStrictEqual(opus.cost, { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 });
			deepStrictEqual(opus.thinkingLevelMap, { off: null, minimal: null, low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" });
		},
	},
	{
		// The old guard compared with the whole Opus 5.5 entry. Upstream's entry differs in one value, its server-side fallback
		// list, which adds Opus 5.5 after Opus 5 (anthropic.json, chat:claude-opus-5-6 compat.allowedFallbackModels).
		name: "upstream opus-5-6: the Opus 5.6 entry is the Opus 5.5 entry with its own id and name and an Opus 5.5 server-side fallback",
		run({ catalog }) {
			const older = model(catalog, "claude-opus-5-5");
			const allowed = older.compat?.allowedFallbackModels as readonly unknown[];
			deepStrictEqual(model(catalog, "claude-opus-5-6"), {
				...older, id: "claude-opus-5-6", name: "Claude Opus 5.6",
				compat: { ...older.compat, allowedFallbackModels: [...allowed,
					{ provider: "anthropic", model: "claude-opus-5-5", cost: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 } }] },
			});
		},
	},
	{
		// Fails if contract.ts:86-88 goes (Opus 5.6 would then fall to the Opus 5.5 or the generic opus-5 preset).
		name: "upstream opus-5-6: Claude Opus 5.6 gets its own prompt preset on every Claude lane and spelling, and older Opus keep theirs",
		run({ presetFor }) {
			for (const [provider, id] of [["anthropic-subscription", "claude-opus-5-6"], ["anthropic", "claude-opus-5-6"], ["anthropic", "claude-opus-5.6"]] as const) {
				strictEqual(presetFor(provider, id), "claude-opus-5-6", `${provider}/${id}`);
			}
			strictEqual(presetFor("anthropic-subscription", "claude-opus-5-5"), "claude-opus-5-5");
			strictEqual(presetFor("anthropic", "claude-opus-5.5"), "claude-opus-5-5");
			strictEqual(presetFor("anthropic-subscription", "claude-opus-5"), "claude-opus-5");
		},
	},
	{
		// Fails if settings.ts:85-86 change.
		name: "upstream opus-5-6: Claude Opus 5.6 falls back like Opus 5.5 (Fable 5.2 at medium, then Kimi K3.1 Pro at max)",
		run({ fallbackChains }) {
			const chains = fallbackChains();
			deepStrictEqual(chains["claude-opus-5-6"], OPUS_CHAIN);
			deepStrictEqual(chains["claude-opus-5-5"], OPUS_CHAIN);
		},
	},
	{
		// Fails if FORCED_TOOL_CHOICE_REJECTING_MODEL_ID (prompt-cache-ttl.ts:72-73) stops matching Opus 5.6.
		name: "upstream opus-5-6: the Anthropic API lane never forces a tool choice on Claude Opus 5.6",
		run({ forcedToolChoice }) {
			for (const id of ["claude-opus-5-6", "claude-opus-5.6", "claude-opus-5-6-20261221", "claude-opus-5-5", "claude-sonnet-5-5", "claude-sonnet-5.5", "claude-fable-5-2"]) {
				strictEqual(forcedToolChoice(id), false, id);
			}
			for (const id of ["claude-opus-5", "claude-opus-4-8", "claude-sonnet-5"]) strictEqual(forcedToolChoice(id), true, id);
		},
	},
];
