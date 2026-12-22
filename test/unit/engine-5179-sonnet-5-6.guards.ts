import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Claude Sonnet 5.6 (work 25530134): engine 5.1.79 does not know claude-sonnet-5-6. The sonnet-5-6 patch adds it to the
// Anthropic catalog as the Sonnet 5.5 entry with its own id and name (the Claude subscription lane copies that catalog),
// maps it to the Sonnet 5.5 prompt preset (else no preset matches it and it gets the default dynamic prompt) and marks it as
// rejecting forced tool use. Sonnet 5.5 has no fallback chain, so Sonnet 5.6 gets none either. The guards run the engine's
// own catalog flattener, preset resolver and Anthropic compat resolver on the patched files.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-sonnet-5-6.patch`;
const PI_AI = "@earendil-works/pi-ai/dist";
const CATALOG = `${PI_AI}/providers/data/anthropic.json`;
const TOOL_RULES = `${PI_AI}/utils/prompt-cache-ttl.js`;
const PRESET_DIR = `${SENPI}/core/extensions/builtin/prompt-preset`;
const MATCHERS = `${PRESET_DIR}/matchers.js`;
const CONTRACT = `${PRESET_DIR}/contract.js`;

type Model = Readonly<Record<string, unknown>> & { readonly id: string; readonly name: string };
export interface Modules {
	readonly catalog: Readonly<Record<string, Model>>;
	readonly stockCatalog: Readonly<Record<string, Model>>;
	readonly presetFor: (providerID: string, modelID: string) => string | undefined;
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
	const { getAnthropicCompat } = (await importPlaced(patched, [TOOL_RULES]))[TOOL_RULES] as
		{ getAnthropicCompat: (model: unknown) => { supportsForcedToolChoice: boolean } };
	const stockText = readFileSync(join(patched.candidate, "../..", PIN.omo, "node_modules", CATALOG), "utf8");
	return {
		catalog: flattenChatModelCatalog("anthropic", JSON.parse(text(CATALOG))),
		stockCatalog: flattenChatModelCatalog("anthropic", JSON.parse(stockText)),
		presetFor: (providerID, modelID) => resolvePresetName({ providerID, modelID }),
		forcedToolChoice: (id) => getAnthropicCompat({ id, provider: "anthropic", api: "anthropic-messages", baseUrl: "https://api.anthropic.com" })
			.supportsForcedToolChoice,
		integrity: () => patched.integrity([CATALOG, MATCHERS, TOOL_RULES]),
	};
}

function model(catalog: Modules["catalog"], id: string): Model {
	const found = catalog[id];
	if (found === undefined) throw new Error(`sonnet56_catalog_missing:${id}`);
	return found;
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 sonnet-5-6: the Anthropic catalog lists Claude Sonnet 5.6 with the documented limits, prices and thinking levels",
		run({ catalog }) {
			const sonnet = model(catalog, "claude-sonnet-5-6");
			strictEqual(sonnet.name, "Claude Sonnet 5.6");
			strictEqual(sonnet.provider, "anthropic");
			strictEqual(sonnet.api, "anthropic-messages");
			strictEqual(sonnet.contextWindow, 1_000_000);
			strictEqual(sonnet.maxTokens, 128_000);
			strictEqual(sonnet.reasoning, true);
			deepStrictEqual(sonnet.input, ["text", "image"]);
			deepStrictEqual(sonnet.cost, { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 });
			deepStrictEqual(sonnet.thinkingLevelMap, { off: null, minimal: null, low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" });
		},
	},
	{
		name: "5179 sonnet-5-6: the Sonnet 5.6 entry is the stock Sonnet 5.5 entry with its own id and name, right after it, and no stock entry changes",
		run({ catalog, stockCatalog }) {
			const stock = model(stockCatalog, "claude-sonnet-5-5");
			deepStrictEqual(model(catalog, "claude-sonnet-5-6"), { ...stock, id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6" });
			// The model picker keeps the catalog order, so 5.6 follows 5.5 as Opus 5.6 follows Opus 5.5.
			const ids = Object.keys(catalog);
			strictEqual(ids.indexOf("claude-sonnet-5-6"), ids.indexOf("claude-sonnet-5-5") + 1);
			strictEqual(stockCatalog["claude-sonnet-5-6"], undefined);
			for (const [id, entry] of Object.entries(stockCatalog)) deepStrictEqual(catalog[id], entry, id);
			deepStrictEqual(Object.keys(catalog).filter((id) => !(id in stockCatalog)).sort(), ["claude-opus-5-6", "claude-sonnet-5-6"]);
		},
	},
	{
		name: "5179 sonnet-5-6: Claude Sonnet 5.6 gets the Sonnet 5.5 prompt preset on every Claude lane and spelling",
		run({ presetFor }) {
			for (const [provider, id] of [["anthropic-subscription", "claude-sonnet-5-6"], ["anthropic", "claude-sonnet-5-6"], ["anthropic", "claude-sonnet-5.6"]]) {
				strictEqual(presetFor(provider!, id!), "claude-sonnet-5-5", `${provider}/${id}`);
			}
			strictEqual(presetFor("anthropic-subscription", "claude-sonnet-5-5"), "claude-sonnet-5-5");
			strictEqual(presetFor("anthropic", "claude-sonnet-5.5"), "claude-sonnet-5-5");
			strictEqual(presetFor("anthropic-subscription", "claude-sonnet-5"), undefined);
			strictEqual(presetFor("anthropic-subscription", "claude-opus-5-6"), "claude-opus-5-5");
		},
	},
	{
		name: "5179 sonnet-5-6: the Anthropic API lane never forces a tool choice on Claude Sonnet 5.6",
		run({ forcedToolChoice }) {
			for (const id of ["claude-sonnet-5-6", "claude-sonnet-5.6", "claude-sonnet-5-6-20261221", "claude-sonnet-5-5", "claude-opus-5-6", "claude-opus-5-5", "claude-fable-5-2"]) {
				strictEqual(forcedToolChoice(id), false, id);
			}
			for (const id of ["claude-sonnet-5", "claude-sonnet-4-6", "claude-sonnet-5-60", "claude-opus-5"]) strictEqual(forcedToolChoice(id), true, id);
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 sonnet-5-6 patch binds its three files to the manifest", run: ({ integrity }) => integrity() },
];

// Each region is one added code line of the patch; comment lines are left out, since a comment change cannot be observed.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\"type\":\"chat\"},\"chat:claude-sonnet-5-6\":", lines: 1 },
	{ file: PATCH, anchor: "+export const CLAUDE_SONNET_55_MARKERS", lines: 1 },
	{ file: PATCH, anchor: "+const FORCED_TOOL_CHOICE_REJECTING_MODEL_ID", lines: 1 },
];
// The engine builds a model from its entry's "id", not from the catalog key, so no operator touches the key
// ("chat:claude-sonnet-5-6"): a changed key is an equivalent mutant.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "sonnet56-renamed", pattern: /"(?:id":"claude-sonnet-5-6|name":"Claude Sonnet 5\.6)"/g, replace: (m) => m.replace(/6"$/, "7\"") },
	{ name: "json-number-shift", pattern: /(?<=":)\d+(?=[,}])/g, replace: (m) => String(Number(m) + 1) },
	{ name: "json-decimal-shift", pattern: /(?<=":)\d+\.\d+(?=[,}])/g, replace: (m) => String(Number(m) + 1) },
	{ name: "image-input-dropped", pattern: /"input":\["text","image"\]/g, replace: () => "\"input\":[\"text\"]" },
	{ name: "sonnet56-marker-dropped", pattern: /, "sonnet-5[-.]6"/g, replace: () => "" },
	{ name: "sonnet56-rule-dropped", pattern: /\|sonnet-5\[\.-\]6\(\?:\[\.-\]\|\$\)/g, replace: () => "" },
	{ name: "sonnet56-rule-boundary-dropped", pattern: /sonnet-5\[\.-\]6\(\?:\[\.-\]\|\$\)/g, replace: () => "sonnet-5[.-]6" },
	{ name: "rule-version-shift", pattern: /-5\[\.-\][56]/g, replace: (m) => m.endsWith("5") ? "-5[.-]4" : "-5[.-]7" },
];
