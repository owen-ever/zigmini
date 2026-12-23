import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { MANIFEST, patchedEngine, PIN } from "./engine-5179-patched.ts";

// Improvement 687: a sub task does not take its parent's model. The engine picks it from a built-in table (category, or agent, to
// models in order), and four plugin bundles hold a copy of that table. The opus-5-6 and sonnet-5-6 patches registered the models but
// left the table alone, so sub tasks stayed on 5.5. The category-models patch puts the 5.6 rung before each 5.5 rung and moves the two
// category defaults, which the resolver tries before the table. The guards evaluate the tables out of the stock and the patched
// bundles, and run the resolver that `omo doctor --models` runs. The recurrence guard fails for the next model somebody registers
// without a rung.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-category-models.patch`;
const PLUGIN = "omo-ai/plugin";
const COVERAGE = `${PLUGIN}/runtime/category-coverage/index.js`;
const TASK = `${PLUGIN}/extensions/omo-task.js`;
export const TABLE_FILES = [`${PLUGIN}/extensions/omo.js`, TASK, `${PLUGIN}/extensions/omo-memory-palace.js`, COVERAGE] as const;
const AGENT_FILES: readonly string[] = [TASK, COVERAGE];
const CATALOGS = "@earendil-works/pi-ai/dist/providers/data/";

/** The new model that comes directly before the old one, which stays as the next rung. */
const NEWER: Readonly<Record<string, string>> = { "claude-opus-5-5": "claude-opus-5-6", "claude-sonnet-5-5": "claude-sonnet-5-6" };
/** Models our patches register that the category table leaves out on purpose: model id to the reason. */
export const LEFT_OUT: Readonly<Record<string, string>> = {};

interface Rung { readonly providers: readonly string[]; readonly model: string; readonly variant?: string }
type Table = Readonly<Record<string, readonly Rung[]>>;
interface Tables { readonly categories: Table; readonly agents: Table | undefined; readonly defaults: Readonly<Record<string, { readonly model: string }>> }
interface Chain { readonly name: string; readonly runtime: readonly string[] }
interface Doctor { readonly categories: readonly Chain[]; readonly agents: readonly Chain[]; readonly modelProfile: { readonly applied?: string } }
type ModelChains = (input: { models: readonly { provider: string; id: string }[]; cwd: string; env: Record<string, string> }) => Doctor;
export interface Modules {
	readonly stock: (file: string) => Tables;
	readonly patched: (file: string) => Tables;
	/** The recurrence check: the models all manifest patches register, and the tables after all of them. */
	readonly registered: () => Promise<{ readonly ids: readonly string[]; readonly table: (file: string) => Table }>;
	readonly doctor: (side: "stock" | "patched", models: readonly { provider: string; id: string }[], userConfig?: unknown) => Doctor;
	readonly integrity: () => void;
}

/** The balanced literal that starts at `from`; strings and template literals are skipped. */
function literal(text: string, from: number): string {
	let depth = 0;
	let quote = "";
	for (let i = from; i < text.length; i++) {
		const char = text[i]!;
		if (quote !== "") {
			if (char === "\\") i++;
			else if (char === quote) quote = "";
		} else if (char === '"' || char === "'" || char === "`") quote = char;
		else if (char === "{" || char === "[") depth++;
		else if ((char === "}" || char === "]") && --depth === 0) return text.slice(from, i + 1);
	}
	throw new Error("category_table_unbalanced");
}
function only(text: string, needle: string, file: string): number {
	const at = text.indexOf(needle);
	if (at < 0 || text.includes(needle, at + 1)) throw new Error(`category_table_anchor:${file}:${needle}`);
	return at;
}
/** Evaluates a table literal with the bundle's own model constants (`rv`, or `la.claudeOpus` of one constant object). */
function evaluate(text: string, source: string, file: string): unknown {
	const names = new Set([...source.matchAll(/(?:model:|\$\{)([A-Za-z_$][\w$]*)/g)].map((match) => match[1]!));
	const values = [...names].map((name) => {
		const id = name.replaceAll("$", "\\$");
		const plain = [...text.matchAll(new RegExp(`(?<![\\w$.])${id}="((?:claude|gpt|gemini|kimi|glm)-[^"]+)"`, "g"))];
		const grouped = [...text.matchAll(new RegExp(`(?<![\\w$.])${id}=(?=\\{claudeOpus:")`, "g"))];
		if (plain.length + grouped.length !== 1) throw new Error(`category_table_constant:${file}:${name}`);
		return plain[0]?.[1] ?? new Function(`return (${literal(text, grouped[0]!.index + grouped[0]![0].length)})`)() as unknown;
	});
	return new Function(...names, `return (${source})`)(...values);
}
function tablesOf(text: string, file: string): Tables {
	const table = (first: string) => evaluate(text, literal(text, only(text, first, file)), file) as Table;
	const categories = table('{"visual-engineering":[{providers:');
	const defaults = Object.fromEntries(Object.keys(categories).map((name) => {
		const at = `name:"${name}",config:`;
		return [name, evaluate(text, literal(text, only(text, at, file) + at.length), file) as { model: string }];
	}));
	return { categories, agents: AGENT_FILES.includes(file) ? table("{explore:[{providers:") : undefined, defaults };
}

const withNewer = (table: Table): Table => Object.fromEntries(Object.entries(table).map(([name, rungs]) =>
	[name, rungs.flatMap((rung) => NEWER[rung.model] === undefined ? [rung] : [{ ...rung, model: NEWER[rung.model]! }, rung])]));
const modelsIn = (table: Table) => new Set(Object.values(table).flat().map((rung) => rung.model));
function chatIds(json: string): string[] {
	const ids: string[] = [];
	const walk = (value: unknown): void => {
		if (value === null || typeof value !== "object") return;
		const entry = value as { id?: unknown; type?: unknown };
		if (typeof entry.id === "string" && entry.type === "chat") ids.push(entry.id);
		else for (const child of Object.values(value)) walk(child);
	};
	walk(JSON.parse(json));
	return ids;
}

/** The model ids all manifest patches add to the engine's provider catalogs, and the patched text of a file after all of them. */
export async function registeredModels(src: string, root: string): Promise<{ readonly ids: readonly string[]; readonly text: (path: string) => string }> {
	const { patches } = JSON.parse(readFileSync(join(root, MANIFEST), "utf8")) as { patches: string[] };
	const { candidate, texts } = await patchedEngine(src, root, patches.at(-1)!);
	const stockText = (path: string) => readFileSync(join(candidate, "../..", PIN.omo, "node_modules", path), "utf8");
	const ids = [...texts].filter(([path]) => path.startsWith(CATALOGS) && path.endsWith(".json")).flatMap(([path, text]) => {
		const stock = new Set(chatIds(stockText(path)));
		return chatIds(text).filter((id) => !stock.has(id));
	});
	return { ids: [...new Set(ids)].sort(), text: (path) => texts.get(path) ?? stockText(path) };
}

export async function load(src: string, root: string): Promise<Modules> {
	const own = await patchedEngine(src, root, PATCH);
	const stockRoot = join(own.candidate, "../..", PIN.omo, "node_modules");
	const stockText = (path: string) => readFileSync(join(stockRoot, path), "utf8");
	const patchedText = (path: string) => own.texts.get(path) ?? stockText(path);
	const place = async (text: string): Promise<ModelChains> => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-c687-coverage-"));
		try {
			cpSync(join(stockRoot, dirname(COVERAGE), "assets.generated.json"), join(dir, "assets.generated.json"));
			writeFileSync(join(dir, "index.js"), text);
			return ((await import(join(dir, "index.js"))) as { modelChains: ModelChains }).modelChains;
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	};
	const chains = { stock: await place(stockText(COVERAGE)), patched: await place(patchedText(COVERAGE)) };
	return {
		stock: (file) => tablesOf(stockText(file), file),
		patched: (file) => tablesOf(patchedText(file), file),
		async registered() {
			const { ids, text } = await registeredModels(src, root);
			return { ids, table: (file) => tablesOf(text(file), file).categories };
		},
		doctor(side, models, userConfig) {
			const home = mkdtempSync(join(tmpdir(), "zgw-c687-home-"));
			try {
				const cwd = join(home, "work");
				for (const dir of [cwd, join(home, ".omo")]) mkdirSync(dir);
				if (userConfig !== undefined) writeFileSync(join(home, ".omo", "omo.json"), JSON.stringify(userConfig));
				return chains[side]({ models, cwd, env: { HOME: home } });
			} finally {
				rmSync(home, { recursive: true, force: true });
			}
		},
		integrity: () => own.integrity(TABLE_FILES),
	};
}

const OLD = ["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
const ALL = [...OLD, "claude-opus-5-6", "claude-sonnet-5-6"];
const lane = (provider: string, ids: readonly string[]) => ids.map((id) => ({ provider, id }));
function runtime(doctor: Doctor, name: string): readonly string[] {
	const found = [...doctor.categories, ...doctor.agents].find((entry) => entry.name === name);
	if (found === undefined) throw new Error(`category_missing:${name}`);
	return found.runtime;
}
const OPUS = ["unspecified-high", "writing", "plan-reviewer"];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	...TABLE_FILES.map((file): Guard<Modules> => ({
		name: `5179 category-models: ${file.split("/").slice(2).join("/")} has the 5.6 rung directly before each 5.5 rung and is stock elsewhere`,
		run({ stock, patched }) {
			const before = stock(file), after = patched(file);
			ok(modelsIn(before.categories).has("claude-opus-5-5") && modelsIn(before.categories).has("claude-sonnet-5-5"), file);
			deepStrictEqual(after.categories, withNewer(before.categories));
			deepStrictEqual(after.agents, before.agents === undefined ? undefined : withNewer(before.agents));
			deepStrictEqual(after.defaults, { ...before.defaults,
				"unspecified-high": { ...before.defaults["unspecified-high"], model: "anthropic/claude-opus-5-6" },
				"unspecified-low": { ...before.defaults["unspecified-low"], model: "anthropic/claude-sonnet-5-6" } });
		},
	})),
	{
		name: "5179 category-models: the four bundles hold one table, so the task tool, the memory work and omo doctor --models agree",
		run({ patched }) {
			const [first, ...rest] = TABLE_FILES.map(patched);
			for (const other of rest) {
				deepStrictEqual(other.categories, first!.categories);
				deepStrictEqual(other.defaults, first!.defaults);
			}
			deepStrictEqual(patched(TASK).agents, patched(COVERAGE).agents);
		},
	},
	{
		name: "5179 category-models: a Claude subscription runs 5.6 first and keeps 5.5 as the next model",
		run({ doctor }) {
			const now = doctor("patched", lane("anthropic-subscription", ALL));
			for (const name of OPUS) deepStrictEqual(runtime(now, name), ["anthropic-subscription/claude-opus-5-6", "anthropic-subscription/claude-opus-5-5"], name);
			deepStrictEqual(runtime(now, "unspecified-low"), ["anthropic-subscription/claude-sonnet-5-6", "anthropic-subscription/claude-sonnet-5-5"]);
			deepStrictEqual(runtime(now, "artistry"),
				["anthropic-subscription/claude-fable-5-2", "anthropic-subscription/claude-opus-5-6", "anthropic-subscription/claude-opus-5-5"]);
			deepStrictEqual(runtime(now, "quick"), ["anthropic-subscription/claude-haiku-5-5"]);
		},
	},
	{
		name: "5179 category-models: an Anthropic API key install moves from 5.5 to 5.6, although its category default comes before the table",
		run({ doctor }) {
			for (const [name, family] of [["unspecified-high", "opus"], ["unspecified-low", "sonnet"]] as const) {
				deepStrictEqual(runtime(doctor("stock", lane("anthropic", ALL)), name), [`anthropic/claude-${family}-5-5`], name);
				deepStrictEqual(runtime(doctor("patched", lane("anthropic", ALL)), name), [`anthropic/claude-${family}-5-6`, `anthropic/claude-${family}-5-5`], name);
			}
		},
	},
	{
		name: "5179 category-models: a model list without 5.6 keeps 5.5, on both Claude lanes",
		run({ doctor }) {
			for (const provider of ["anthropic-subscription", "anthropic"]) {
				const now = doctor("patched", lane(provider, OLD));
				for (const name of OPUS) deepStrictEqual(runtime(now, name), [`${provider}/claude-opus-5-5`], name);
				deepStrictEqual(runtime(now, "unspecified-low"), [`${provider}/claude-sonnet-5-5`]);
			}
		},
	},
	{
		name: "5179 category-models: a category model the user wrote in omo.json still comes first",
		run({ doctor }) {
			const now = doctor("patched", lane("anthropic", ALL), { categories: { "unspecified-high": { model: "anthropic/claude-opus-5-5" } } });
			strictEqual(runtime(now, "unspecified-high")[0], "anthropic/claude-opus-5-5");
			strictEqual(runtime(now, "unspecified-low")[0], "anthropic/claude-sonnet-5-6");
		},
	},
	{
		name: "5179 category-models: the model a new main session starts with does not change",
		run({ doctor }) {
			for (const provider of ["anthropic-subscription", "anthropic"]) {
				const before = doctor("stock", lane(provider, ALL)).modelProfile.applied;
				strictEqual(before, `${provider}/claude-opus-5-5`);
				strictEqual(doctor("patched", lane(provider, ALL)).modelProfile.applied, before);
			}
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "every model our engine patches register is in the category table of all four bundles, or in LEFT_OUT with a reason",
		async run({ registered }) {
			const { ids, table } = await registered();
			ok(ids.includes("claude-opus-5-6") && ids.includes("claude-sonnet-5-6"), `registered models not found: ${ids.join(", ")}`);
			const missing = TABLE_FILES.flatMap((file) => {
				const known = modelsIn(table(file));
				return ids.filter((id) => !known.has(id) && !LEFT_OUT[id]?.trim()).map((id) => `${id} in ${file}`);
			});
			deepStrictEqual(missing, [], "Sub tasks never run on these registered models. Add a rung before the older model in all four bundles"
				+ " (host/omo-check/patches/README.md, Adding a model), or name the model in LEFT_OUT with the reason.");
			for (const id of Object.keys(LEFT_OUT)) {
				ok(ids.includes(id), `LEFT_OUT names ${id}, which no patch registers`);
				ok(TABLE_FILES.every((file) => !modelsIn(table(file)).has(id)), `LEFT_OUT names ${id}, which the table has`);
			}
		},
	},
	{ name: "5179 category-models patch binds its four files to the manifest", run: ({ integrity }) => integrity() },
];

// The whole patch is one region: every operator below matches only text of the added lines, and each added rung or default gets mutants.
export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: PATCH, anchor: "--- a/omo-ai/plugin/extensions/omo.js",
	lines: readFileSync(join(import.meta.dir, "../..", PATCH), "utf8").split("\n").length - 1 }];
// rungs-swapped covers the lines that repeat the old rung; the unspecified-* lines add only the new one, before text outside the patch.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "new-model-renamed", pattern: /claude-(?:opus|sonnet)-5-6/g, replace: (m) => m.replace(/6$/, "7") },
	{ name: "new-model-is-the-old-one", pattern: /claude-(?:opus|sonnet)-5-6/g, replace: (m) => m.replace(/6$/, "5") },
	{ name: "variant-changed", pattern: /(?<=claude-(?:opus|sonnet)-5-6",variant:")(?:low|medium|max)/g, replace: () => "high" },
	{ name: "subscription-dropped", pattern: /"anthropic-subscription",/g, replace: () => "" },
	{ name: "provider-changed", pattern: /"github-copilot"/g, replace: () => "\"google\"" },
	{ name: "rungs-swapped", pattern: /model:"claude-opus-5-6",variant:"\w+"\},\{providers:\[[^\]]*\],model:[\w$.]+/g,
		replace: (m) => m.replace(/^model:("claude-opus-5-6")(.*model:)([\w$.]+)$/, "model:$3$2$1") },
];
