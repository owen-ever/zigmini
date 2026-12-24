import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { importPlaced, type PatchedSource, upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Improvement 687, Opus part: a sub task takes its model from a built-in table (category or agent to models in order),
// and the category-models patch put a claude-opus-5-6 rung before each claude-opus-5-5 rung (same providers and level,
// 5.5 kept as the next model) and moved the unspecified-high default to Opus 5.6. OMO 5.1.188 holds one table in source:
// the newest Opus is claude-opus-5-6 (model-core/src/latest-models.ts:13), each Opus 5.6 rung has a literal Opus 5.5 rung
// behind it (senpi-task/src/category/fallback-chains.ts:47-54 and :135-144, agents/builtin/fallback-chains.ts, the
// plan-consultant and plan-reviewer chains), and the unspecified-high default names the newest Opus
// (category/openai-categories.ts:149). The Sonnet part of the patch is dropped by the operator's decision (upstream's
// table is accepted): the table names Sonnet 5.5, and a provider that lists a newer one serves that (model-core/src/model-family-matchers.ts). artistry and writing are no categories any more (omo-config-core legacy-category-names.ts:9-15).
// These guards read the tables and run delegate-core's resolveModelForDelegateTask with the inputs senpi-task's category
// resolver gives it (category/resolver.ts:194-212). The omo checkout is not installed, so the workspace imports of the
// placed files are pointed at the files their package.json exports name.
const TASK = "packages/senpi-task/src";
const CATEGORY_CHAINS = `${TASK}/category/fallback-chains.ts`;
const CATEGORY_DEFAULTS = `${TASK}/category/openai-categories.ts`;
const AGENT_CHAINS = `${TASK}/agents/builtin/fallback-chains.ts`;
const SELECTION = "packages/delegate-core/src/model-selection.ts";
const PROFILES = "packages/omo-senpi/src/components/model-profile/builtin-profiles.ts";
const OPUS = "claude-opus-5-6", OLDER_OPUS = "claude-opus-5-5";

interface Rung { readonly providers: readonly string[]; readonly model: string; readonly variant?: string }
type Table = Readonly<Record<string, readonly Rung[]>>;
interface Category { readonly name: string; readonly config: { readonly model: string; readonly variant?: string } }
interface Resolution { readonly model?: string; readonly variant?: string }
interface ResolveInput {
	readonly userModel?: string;
	readonly categoryDefaultModel?: string;
	readonly isUserConfiguredCategoryModel?: boolean;
	readonly fallbackChain?: readonly Rung[];
	readonly availableModels: ReadonlySet<string>;
}
export interface Modules {
	readonly categories: Table;
	readonly agents: Table;
	readonly defaults: readonly Category[];
	readonly mainProfile: readonly Rung[];
	readonly resolve: (input: ResolveInput) => Resolution | undefined;
}

/** The file its package.json exports for `specifier` (`@oh-my-opencode/<package>[/<subpath>]`), relative to the tree. */
function workspaceFile(tree: string, specifier: string): string {
	const [scope, name, ...rest] = specifier.split("/");
	const packageName = `${scope}/${name}`;
	const subpath = rest.length === 0 ? "." : `./${rest.join("/")}`;
	for (const folder of readdirSync(join(tree, "packages"))) {
		let manifest: { name?: string; exports?: Record<string, string | { import?: string }> };
		try {
			manifest = JSON.parse(readFileSync(join(tree, "packages", folder, "package.json"), "utf8"));
		} catch {
			continue;
		}
		if (manifest.name !== packageName) continue;
		const target = manifest.exports?.[subpath];
		const file = typeof target === "string" ? target : target?.import;
		if (file === undefined) throw new Error(`omo_workspace_export_missing:${specifier}`);
		return join("packages", folder, file);
	}
	throw new Error(`omo_workspace_package_missing:${specifier}`);
}

/** The unmodified omo source with each placed file's workspace imports turned into relative imports of the exported files. */
export function withWorkspaceImports(omo: PatchedSource): PatchedSource {
	return {
		...omo,
		read: (path) => omo.read(path).replace(/(\bfrom\s*)"(@oh-my-opencode\/[^"]+)"/g, (_match, lead: string, specifier: string) =>
			`${lead}"${relative(dirname(join(omo.tree, path)), join(omo.tree, workspaceFile(omo.tree, specifier)))}"`),
	};
}

export async function load(): Promise<Modules> {
	const omo = withWorkspaceImports(upstreamSource("omo"));
	const one = async <T>(path: string): Promise<T> => (await importPlaced(omo, [path]))[path] as T;
	const { CATEGORY_FALLBACK_CHAINS } = await one<{ CATEGORY_FALLBACK_CHAINS: Table }>(CATEGORY_CHAINS);
	const { AGENT_FALLBACK_CHAINS } = await one<{ AGENT_FALLBACK_CHAINS: Table }>(AGENT_CHAINS);
	const { OPENAI_CATEGORIES } = await one<{ OPENAI_CATEGORIES: readonly Category[] }>(CATEGORY_DEFAULTS);
	const { BUILTIN_MODEL_PROFILES } = await one<{ BUILTIN_MODEL_PROFILES: Readonly<Record<string, { models: readonly Rung[] }>> }>(PROFILES);
	const { resolveModelForDelegateTask } = await one<{ resolveModelForDelegateTask: (input: ResolveInput, deps: unknown) => Resolution | undefined }>(SELECTION);
	return {
		categories: CATEGORY_FALLBACK_CHAINS,
		agents: AGENT_FALLBACK_CHAINS,
		defaults: OPENAI_CATEGORIES,
		mainProfile: BUILTIN_MODEL_PROFILES["daily-normal"]!.models,
		resolve: (input) => resolveModelForDelegateTask(input, { connectedProviders: null, hasProviderModelsCache: true, hasConnectedProvidersCache: true }),
	};
}

const OPUS_CHAINS = { categories: ["visual-engineering", "unspecified-high"], agents: ["plan-consultant", "plan-reviewer"] } as const;
const ALL = ["claude-fable-5-2", OLDER_OPUS, "claude-sonnet-5-5", "claude-haiku-5-5", OPUS, "claude-sonnet-5-6"];
const WITHOUT_56 = ALL.filter((id) => id !== OPUS);
/** The consultant asks Fable before Opus, on 5.1.79 too, so the agents are resolved without it. */
const noFable = (ids: readonly string[]) => ids.filter((id) => !id.startsWith("claude-fable-"));
const lane = (provider: string, ids: readonly string[]) => new Set(ids.map((id) => `${provider}/${id}`));
const defaultOf = (defaults: readonly Category[], name: string) => defaults.find((category) => category.name === name)?.config.model;

/** senpi-task's category resolver input (category/resolver.ts:209-212) for a builtin category without user config. */
function category(modules: Modules, name: string, available: ReadonlySet<string>): Resolution | undefined {
	return modules.resolve({ categoryDefaultModel: defaultOf(modules.defaults, name), isUserConfiguredCategoryModel: false,
		fallbackChain: modules.categories[name], availableModels: available });
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		// Fails if a chain loses its Opus 5.6 rung, puts it after Opus 5.5, or gives the two rungs different providers or levels.
		name: "upstream category-models: each Opus 5.5 rung of the category and agent tables has the same Opus 5.6 rung directly before it",
		run({ categories, agents }) {
			for (const [kind, table, names] of [["category", categories, OPUS_CHAINS.categories], ["agent", agents, OPUS_CHAINS.agents]] as const) {
				for (const [name, rungs] of Object.entries(table)) {
					rungs.forEach((rung, at) => {
						if (rung.model !== OLDER_OPUS) return;
						deepStrictEqual(rungs[at - 1], { ...rung, model: OPUS }, `${kind} ${name}`);
					});
				}
				for (const name of names) ok(table[name]?.some((rung) => rung.model === OPUS), `${kind} ${name} has no Opus 5.6 rung`);
			}
		},
	},
	{
		// Fails if openai-categories.ts:149 or latest-models.ts:13 stop naming Opus 5.6.
		name: "upstream category-models: the unspecified-high category default is Opus 5.6 on the Anthropic API lane",
		run({ defaults }) {
			strictEqual(defaultOf(defaults, "unspecified-high"), `anthropic/${OPUS}`);
		},
	},
	{
		name: "upstream category-models: a Claude subscription runs the Opus categories and agents on 5.6 first",
		run(modules) {
			const available = lane("anthropic-subscription", ALL);
			strictEqual(category(modules, "unspecified-high", available)?.model, `anthropic-subscription/${OPUS}`);
			for (const name of OPUS_CHAINS.agents) {
				strictEqual(modules.resolve({ fallbackChain: modules.agents[name], availableModels: lane("anthropic-subscription", noFable(ALL)) })?.model, `anthropic-subscription/${OPUS}`, name);
			}
		},
	},
	{
		name: "upstream category-models: an Anthropic API key install runs unspecified-high on 5.6, through the category default",
		run(modules) {
			strictEqual(category(modules, "unspecified-high", lane("anthropic", ALL))?.model, `anthropic/${OPUS}`);
		},
	},
	{
		// Fails if a rung that names the newest member of a family is served as it is written, or by a preview or dated id.
		name: "upstream category-models: a category runs on the newest released model of its family that the provider lists",
		run(modules) {
			for (const provider of ["anthropic-subscription", "anthropic"]) {
				strictEqual(category(modules, "unspecified-low", lane(provider, ALL))?.model, `${provider}/claude-sonnet-5-6`);
				strictEqual(category(modules, "unspecified-low", lane(provider, ALL.filter((id) => id !== "claude-sonnet-5-6")))?.model, `${provider}/claude-sonnet-5-5`);
				const later = lane(provider, [...ALL, "claude-opus-5-7", "claude-opus-6-preview", "claude-sonnet-5-7-20270101"]);
				strictEqual(category(modules, "unspecified-high", later)?.model, `${provider}/claude-opus-5-7`);
				strictEqual(category(modules, "unspecified-low", later)?.model, `${provider}/claude-sonnet-5-6`);
			}
		},
	},
	{
		// Fails if the literal Opus 5.5 rungs go: a latest-family rung is never served by an older member (#16242).
		name: "upstream category-models: a model list without 5.6 keeps 5.5, on both Claude lanes",
		run(modules) {
			for (const provider of ["anthropic-subscription", "anthropic"]) {
				const available = lane(provider, WITHOUT_56);
				strictEqual(category(modules, "unspecified-high", available)?.model, `${provider}/${OLDER_OPUS}`, provider);
				for (const name of OPUS_CHAINS.agents) {
					strictEqual(modules.resolve({ fallbackChain: modules.agents[name], availableModels: lane(provider, noFable(WITHOUT_56)) })?.model, `${provider}/${OLDER_OPUS}`, `${provider} ${name}`);
				}
			}
		},
	},
	{
		// Fails if model-selection.ts stops returning the user's model before the default and the table.
		name: "upstream category-models: a category model the user wrote in omo.json still comes first",
		run(modules) {
			const resolved = modules.resolve({ userModel: `anthropic/${OLDER_OPUS}`, categoryDefaultModel: defaultOf(modules.defaults, "unspecified-high"),
				isUserConfiguredCategoryModel: false, fallbackChain: modules.categories["unspecified-high"], availableModels: lane("anthropic", ALL) });
			strictEqual(resolved?.model, `anthropic/${OLDER_OPUS}`);
		},
	},
	{
		// The old guard held the main session's start model at Opus 5.5. Upstream moves it (builtin-profiles.ts:90-94): the
		// daily-normal lane starts on Opus 5.6 and has no Opus 5.5 rung, so a list without 5.6 starts on Fable 5.2.
		name: "upstream category-models: a new main session starts on Opus 5.6, then Fable 5.2, with no Opus 5.5 rung",
		run({ mainProfile }) {
			deepStrictEqual(mainProfile.map((rung) => [rung.model, rung.variant]), [[OPUS, "medium"], ["claude-fable-5-2", "medium"], ["kimi-k3.1-pro", "max"]]);
		},
	},
];
