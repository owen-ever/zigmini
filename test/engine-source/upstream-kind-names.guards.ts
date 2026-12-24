import { deepStrictEqual } from "node:assert/strict";
import { KIND_NAMES, withKindNames } from "../../src/update/engine-store.ts";
import { importPlaced, upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";

// The new engine renames the kinds of subtasks in the user's settings file. A failed update puts that file back unless the user changed
// it, and src/update/engine-store.ts tells the two apart with the engine's own names and rule. These guards hold them to the engine.
const FILE = "packages/omo-config-core/src/schema/legacy-category-names.ts";
export interface Modules { readonly names: Readonly<Record<string, string>>; readonly renamed: (document: unknown) => { readonly document: unknown } }
export async function load(): Promise<Modules> {
	const placed = (await importPlaced(upstreamSource("omo"), [FILE]))[FILE]!;
	return { names: placed.LEGACY_CATEGORY_NAME_ALIASES as Modules["names"], renamed: placed.canonicalizeLegacyCategoryNames as Modules["renamed"] };
}

const DOCUMENTS = [
	{ categories: { "deep-low": { model: "a" }, "deep-high": { model: "b" }, quick: { model: "c" } } },
	{ categories: { git: { model: "a" }, quick: { model: "b" }, writing: { model: "c" } } },
	{ harness: { categories: { ultrabrain: { model: "a" }, deep: { model: "b" } } }, team: { members: [{ category: "deep-high" }, { category: "quick" }] } },
	{ category: 1, categories: ["deep-low"] },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the gateway knows the names the engine renames", run: ({ names }) => deepStrictEqual({ ...KIND_NAMES }, { ...names }) },
	{ name: "the gateway renames a settings file as the engine does", run: ({ renamed }) => { for (const document of DOCUMENTS) deepStrictEqual(withKindNames(document), renamed(document).document); } },
];
