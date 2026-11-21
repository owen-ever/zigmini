import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

// OMO 5.1.79 absorbed the 5.1.51 chatgpt-terra patch: upstream ships Terra on the ChatGPT subscription route itself.
// The fixture holds the stock provider JSON and the chatgpt-subscription catalog literal of each bundle that inlines it.
type Compat = { readonly omo: string; readonly senpi: string };
const PIN: Compat = JSON.parse(readFileSync(join(import.meta.dir, "../../src/engine/compat.json"), "utf8"));
export const FIXTURE = `test/fixtures/engine-${PIN.omo.replaceAll(".", "")}-terra-pristine.json`;
export const MANIFEST = `host/omo-check/patches/omo-${PIN.omo}-gateway-port.manifest.json`;
const ROUTE = "openai-codex-responses";
const BASE_URL = "https://chatgpt.com/backend-api";
type Model = Readonly<Record<string, unknown>> & { readonly id: string; readonly name: string };
type Catalog = Readonly<Record<string, Readonly<Record<string, Model>>>>;
type Target = { readonly path: string; readonly sha256: string; readonly catalogSha256?: string; readonly catalog: string };
type Fixture = { readonly upstream: Compat; readonly targets: readonly Target[] };
export type Modules = {
	readonly catalogs: readonly { readonly path: string; readonly catalog: Catalog }[];
	readonly integrity: () => void;
};

const hash = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

// Bundles inline the catalog as a JS object literal; only that literal is evaluated, never a bundle or a worker.
function parse(target: Target): Catalog {
	return target.path.endsWith(".json") ? JSON.parse(target.catalog) : new Function(`return (${target.catalog});`)();
}

export async function load(_src: string, root: string): Promise<Modules> {
	const compat: Compat = JSON.parse(readFileSync(join(root, "src/engine/compat.json"), "utf8"));
	const fixture: Fixture = JSON.parse(readFileSync(join(root, FIXTURE), "utf8"));
	const manifest: { readonly upstream: Compat; readonly patches: readonly string[]; readonly files: readonly { readonly path: string }[] } =
		JSON.parse(readFileSync(join(root, MANIFEST), "utf8"));
	return {
		catalogs: fixture.targets.map((target) => ({ path: target.path, catalog: parse(target) })),
		integrity: () => {
			deepStrictEqual(fixture.upstream, { omo: compat.omo, senpi: compat.senpi });
			deepStrictEqual(manifest.upstream, fixture.upstream);
			strictEqual(manifest.patches.some((patch) => patch.includes("terra")), false);
			strictEqual(fixture.targets.length, 3);
			for (const target of fixture.targets) {
				// No gateway patch touches a catalog, so the shipped files are the stock files this fixture was cut from.
				strictEqual(manifest.files.some((file) => file.path === `node_modules/${target.path}`), false, target.path);
				if (target.path.endsWith(".json")) strictEqual(hash(target.catalog), target.sha256, target.path);
				else strictEqual(hash(target.catalog), target.catalogSha256, target.path);
			}
		},
	};
}

function subscriptionEntry(modules: Modules, index: number, key: string): Model {
	const entry = modules.catalogs[index];
	if (!entry) throw new Error("terra_catalog_fixture_missing");
	const model = entry.catalog[ROUTE]?.[key];
	if (!model) throw new Error(`terra_catalog_entry_missing:${entry.path}:${key}`);
	return model;
}

const MODELS = [["chat:gpt-6.1-terra", "gpt-6.1-terra", "GPT-6.1 Terra"], ["chat:gpt-6.2-sol", "gpt-6.2-sol", "GPT-6.2 Sol"],
	["chat:gpt-6.2-astra", "gpt-6.2-astra", "GPT-6.2 Astra"]] as const;

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	...["provider JSON", "session worker bundle", "shared bundle chunk"].map((name, index) => ({
		name: `5179 Terra, GPT-6.2 Sol and Astra are on the ChatGPT subscription route in the ${name}`,
		run: (modules: Modules) => {
			for (const [key, id, label] of MODELS) {
				const model = subscriptionEntry(modules, index, key);
				strictEqual(model.id, id, key);
				strictEqual(model.name, label, key);
				strictEqual(model.provider, "chatgpt-subscription", key);
				strictEqual(model.api, ROUTE, key);
				strictEqual(model.baseUrl, BASE_URL, key);
				strictEqual(model.type, "chat", key);
			}
		},
	})),
	{
		name: "5179 both bundle catalogs mirror the provider JSON exactly",
		run: (modules: Modules) => {
			const [json, ...bundles] = modules.catalogs;
			if (json === undefined) throw new Error("terra_catalog_json_missing");
			ok(json.path.endsWith(".json"));
			for (const bundle of bundles) deepStrictEqual(bundle.catalog, json.catalog, bundle.path);
		},
	},
];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 Terra stays upstream: no gateway patch and the stock catalogs are bound", run: ({ integrity }) => integrity() },
];
