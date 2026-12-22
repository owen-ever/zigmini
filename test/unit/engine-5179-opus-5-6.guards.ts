import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Claude Opus 5.6 (work 774903f7): engine 5.1.79 does not know claude-opus-5-6. The opus-5-6 patch adds it to the Anthropic
// catalog as the Opus 5.5 entry with its own id and name (the Claude subscription lane copies that catalog), maps it to the
// Opus 5.5 prompt preset (else the generic "opus-5" match gives it the older Opus 5 prompt), gives it the Opus 5.5 fallback
// chain and marks it as rejecting forced tool use. The guards run the engine's own catalog flattener, preset resolver,
// fallback settings resolver and Anthropic compat resolver on the patched files.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-opus-5-6.patch`;
const PI_AI = "@earendil-works/pi-ai/dist";
const CATALOG = `${PI_AI}/providers/data/anthropic.json`;
const TOOL_RULES = `${PI_AI}/utils/prompt-cache-ttl.js`;
const PRESET_DIR = `${SENPI}/core/extensions/builtin/prompt-preset`;
const MATCHERS = `${PRESET_DIR}/matchers.js`;
const CONTRACT = `${PRESET_DIR}/contract.js`;
const FALLBACK = `${SENPI}/core/retry-fallback/settings.js`;
const OPUS_55_CHAIN = ["claude-fable-5-2:medium", "kimi-k3.1-pro:max"];

type Model = Readonly<Record<string, unknown>> & { readonly id: string; readonly name: string };
export interface Modules {
	readonly catalog: Readonly<Record<string, Model>>;
	readonly stockCatalog: Readonly<Record<string, Model>>;
	readonly presetFor: (providerID: string, modelID: string) => string | undefined;
	readonly fallbackChains: () => Readonly<Record<string, readonly string[]>>;
	readonly forcedToolChoice: (id: string) => boolean;
	readonly integrity: () => void;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const text = (path: string) => {
		const found = patched.texts.get(path);
		if (found === undefined) throw new Error(`engine_5179_patched_missing:${path}`);
		return found;
	};
	const engineFile = (path: string) => join(patched.candidate, path);
	const { flattenChatModelCatalog } = await import(engineFile(`${PI_AI}/model-catalog.js`)) as
		{ flattenChatModelCatalog: (provider: string, groups: unknown) => Record<string, Model> };
	// contract.js is stock; it is placed next to the patched matchers.js so its "./matchers.js" import takes the patched one.
	const placed = await importPlaced({ ...patched, texts: new Map([...patched.texts, [CONTRACT, readFileSync(engineFile(CONTRACT), "utf8")]]) },
		[MATCHERS, CONTRACT]);
	const { resolvePresetName } = placed[CONTRACT] as { resolvePresetName: (input: { providerID: string; modelID: string }) => string | undefined };
	const { resolveRetryFallbackSettings } = (await importPlaced(patched, [FALLBACK]))[FALLBACK] as
		{ resolveRetryFallbackSettings: (settings: unknown) => { chains: Record<string, string[]> } };
	const { getAnthropicCompat } = (await importPlaced(patched, [TOOL_RULES]))[TOOL_RULES] as
		{ getAnthropicCompat: (model: unknown) => { supportsForcedToolChoice: boolean } };
	const stockText = readFileSync(join(patched.candidate, "../..", PIN.omo, "node_modules", CATALOG), "utf8");
	return {
		catalog: flattenChatModelCatalog("anthropic", JSON.parse(text(CATALOG))),
		stockCatalog: flattenChatModelCatalog("anthropic", JSON.parse(stockText)),
		presetFor: (providerID, modelID) => resolvePresetName({ providerID, modelID }),
		fallbackChains: () => resolveRetryFallbackSettings({}).chains,
		forcedToolChoice: (id) => getAnthropicCompat({ id, provider: "anthropic", api: "anthropic-messages", baseUrl: "https://api.anthropic.com" })
			.supportsForcedToolChoice,
		integrity: () => patched.integrity([CATALOG, FALLBACK, MATCHERS, TOOL_RULES]),
	};
}

function model(catalog: Modules["catalog"], id: string): Model {
	const found = catalog[id];
	if (found === undefined) throw new Error(`opus56_catalog_missing:${id}`);
	return found;
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 opus-5-6: the Anthropic catalog lists Claude Opus 5.6 with the documented limits, prices and thinking levels",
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
		name: "5179 opus-5-6: the Opus 5.6 entry is the stock Opus 5.5 entry with its own id and name, and Opus 5.5 is unchanged",
		run({ catalog, stockCatalog }) {
			const stock = model(stockCatalog, "claude-opus-5-5");
			deepStrictEqual(model(catalog, "claude-opus-5-5"), stock);
			deepStrictEqual(model(catalog, "claude-opus-5-6"), { ...stock, id: "claude-opus-5-6", name: "Claude Opus 5.6" });
			strictEqual(stockCatalog["claude-opus-5-6"], undefined);
		},
	},
	{
		name: "5179 opus-5-6: Claude Opus 5.6 gets the Opus 5.5 prompt preset on every Claude lane and spelling",
		run({ presetFor }) {
			for (const [provider, id] of [["anthropic-subscription", "claude-opus-5-6"], ["anthropic", "claude-opus-5-6"], ["anthropic", "claude-opus-5.6"]]) {
				strictEqual(presetFor(provider!, id!), "claude-opus-5-5", `${provider}/${id}`);
			}
			strictEqual(presetFor("anthropic-subscription", "claude-opus-5-5"), "claude-opus-5-5");
			strictEqual(presetFor("anthropic", "claude-opus-5.5"), "claude-opus-5-5");
			strictEqual(presetFor("anthropic-subscription", "claude-opus-5"), "claude-opus-5");
		},
	},
	{
		name: "5179 opus-5-6: Claude Opus 5.6 falls back like Opus 5.5 (Fable 5.2 at medium, then Kimi K3.1 Pro at max)",
		run({ fallbackChains }) {
			const chains = fallbackChains();
			deepStrictEqual(chains["claude-opus-5-6"], OPUS_55_CHAIN);
			deepStrictEqual(chains["claude-opus-5-5"], OPUS_55_CHAIN);
		},
	},
	{
		name: "5179 opus-5-6: the Anthropic API lane never forces a tool choice on Claude Opus 5.6",
		run({ forcedToolChoice }) {
			for (const id of ["claude-opus-5-6", "claude-opus-5.6", "claude-opus-5-6-20261221", "claude-opus-5-5", "claude-sonnet-5-5", "claude-sonnet-5.5", "claude-fable-5-2"]) {
				strictEqual(forcedToolChoice(id), false, id);
			}
			for (const id of ["claude-opus-5", "claude-opus-4-8", "claude-sonnet-5"]) strictEqual(forcedToolChoice(id), true, id);
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 opus-5-6 patch binds its four files to the manifest", run: ({ integrity }) => integrity() },
];

// Each region is one added code line of the patch; comment lines are left out, since a comment change cannot be observed.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+,\"chat:claude-opus-5-6\":", lines: 1 },
	{ file: PATCH, anchor: "+    \"claude-opus-5-6\":", lines: 1 },
	{ file: PATCH, anchor: "+export const CLAUDE_OPUS_55_MARKERS", lines: 1 },
	{ file: PATCH, anchor: "+const FORCED_TOOL_CHOICE_REJECTING_MODEL_ID", lines: 1 },
];
// The engine builds a model from its entry's "id", not from the catalog key, so no operator touches the key
// ("chat:claude-opus-5-6"): a changed key is an equivalent mutant.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "opus56-renamed", pattern: /"(?:id":"claude-opus-5-6|name":"Claude Opus 5\.6)"/g, replace: (m) => m.replace(/6"$/, "7\"") },
	{ name: "json-number-shift", pattern: /(?<=":)\d+(?=[,}])/g, replace: (m) => String(Number(m) + 1) },
	{ name: "opus56-marker-dropped", pattern: /, "opus-5[-.]6"/g, replace: () => "" },
	{ name: "opus56-chain-renamed", pattern: /"claude-opus-5-6": \[/g, replace: () => "\"claude-opus-5-7\": [" },
	{ name: "chain-level-swap", pattern: /:(?:medium|max)"/g, replace: (m) => m === ":medium\"" ? ":high\"" : ":xhigh\"" },
	{ name: "opus56-rule-dropped", pattern: /\|opus-5\[\.-\]6\(\?:\[\.-\]\|\$\)/g, replace: () => "" },
	{ name: "rule-version-shift", pattern: /-5\[\.-\][56]/g, replace: (m) => m.endsWith("5") ? "-5[.-]4" : "-5[.-]7" },
];
