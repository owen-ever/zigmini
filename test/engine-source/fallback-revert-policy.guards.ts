import { deepStrictEqual } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// How long a session stays on the model that took over (senpi#7989). Up to 5.1.79 it stayed until the first model was free again.
// Upstream's new default ends every fallback with its turn, so during a limit of several hours every message starts on the blocked
// model. The patch keeps the old default; a value in the user's settings still decides. Dropping the patch from series.json brings
// upstream's default back. What each policy does is tested in fallback-restore.guards.ts.
const NAME = "fallback-revert-policy";
const PATCH = patchFile("senpi", NAME);
const SETTINGS = "packages/coding-agent/src/core/retry-fallback/settings.ts";

type Resolve = (settings: object | undefined, options?: { readonly sessionPolicy?: boolean }) => { readonly revertPolicy: string };
export interface Modules {
	readonly policy: (settings?: object, options?: { readonly sessionPolicy?: boolean }) => string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const resolve = (await importPlaced(source, [SETTINGS]))[SETTINGS]!.resolveRetryFallbackSettings as Resolve;
	return { policy: (settings, more) => resolve(settings, more).revertPolicy, targets: source.targets };
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "without a setting, or with a value the engine does not know, a session stays on the fallback model until the first one is free",
		run: ({ policy }) => deepStrictEqual([policy(), policy({}), policy({ fallbackRevertPolicy: "later" }), policy({}, { sessionPolicy: true })], Array(4).fill("cooldown-expiry")),
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a policy the user wrote in the settings decides",
		run: ({ policy }) => deepStrictEqual(["turn", "cooldown-expiry", "never"].map((value) => policy({ fallbackRevertPolicy: value })), ["turn", "cooldown-expiry", "never"]),
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the settings of the fallback", run: ({ targets }) => deepStrictEqual(targets, [SETTINGS]) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\t\t\tsettings?.fallbackRevertPolicy === \"never\" || settings?.fallbackRevertPolicy === \"turn\"", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\t: \"cooldown-expiry\",", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "default-changed", pattern: /: "cooldown-expiry"/g, replace: () => ': "never"' },
	{ name: "turn-not-honoured", pattern: /=== "turn"/g, replace: () => '=== "turns"' },
	{ name: "never-not-honoured", pattern: /=== "never"/g, replace: () => '=== "nevermore"' },
];
