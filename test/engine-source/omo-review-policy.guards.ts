import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The omo part of the review-policy patch (the senpi part is review-policy.guards.ts). A reviewer child (a curated
// read-only agent or a ulw reviewer) runs in process with noExtensions, so upstream loads no permission system for it and
// every research call runs unchecked. The patch loads builtin:permission-system for such a child and refuses its start
// when the loaded set does not hold it. The guards drive the real loader and option builder over a stand-in engine barrel.
const NAME = "review-policy";
const DIR = "packages/senpi-task/src/runners/in-process";
const LOADER = `${DIR}/child-loader.ts`;
const OPTIONS = `${DIR}/child-options.ts`;
const AGENTS = "packages/senpi-task/src/agents/builtin/index.ts";
const BARREL = Symbol.for("omo.senpi-task.senpiBarrel");
const PERMISSION_SYSTEM = "builtin:permission-system";
const REFUSAL = /Reviewer unavailable: permission-system is not loaded/;

interface Loaded {
	readonly extensions: readonly { readonly path: string }[];
	readonly runtime: { readonly flagValues: Map<string, unknown> };
}
interface LoaderOptions {
	readonly additionalExtensionPaths?: readonly string[];
	readonly extensionsOverride: (loaded: Loaded) => Loaded;
}
interface LoaderInput {
	readonly cwd: string;
	readonly settingsManager: unknown;
	readonly reviewPolicy?: boolean;
	readonly allowTools?: readonly string[];
}
interface LoaderModule { createChildResourceLoader(options: LoaderInput): unknown }
interface OptionsModule { buildChildSessionOptions(input: Record<string, unknown>): unknown }
export interface Modules {
	/** The options the loader handed the engine's DefaultResourceLoader. */
	readonly loader: (input: Omit<LoaderInput, "cwd" | "settingsManager">) => LoaderOptions;
	/** The loader options of an in-process child of `agentType`. */
	readonly child: (agentType: string | undefined) => LoaderOptions;
	readonly reviewers: readonly string[];
	readonly read: (path: string) => string;
	readonly targets: readonly string[];
}

/** Runs `use` with a stand-in engine barrel whose DefaultResourceLoader records its options; the real state comes back. */
function withFakeBarrel(use: () => void): LoaderOptions {
	const holder = globalThis as { [BARREL]?: unknown };
	const previous = holder[BARREL];
	const captured: LoaderOptions[] = [];
	const settings = { getGlobalSettings: () => ({}), getProjectSettings: () => ({}) };
	const module = {
		DefaultResourceLoader: class { constructor(options: LoaderOptions) { captured.push(options); } },
		SettingsManager: { create: () => settings, fromStorage: () => settings },
		getAgentDir: () => "/agent",
	};
	holder[BARREL] = { module, promise: Promise.resolve(module), exports: undefined };
	try { use(); } finally { holder[BARREL] = previous; }
	strictEqual(captured.length, 1);
	return captured[0]!;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const modules = await importPlaced(source, [LOADER, OPTIONS]);
	const loaderModule = modules[LOADER] as unknown as LoaderModule;
	const optionsModule = modules[OPTIONS] as unknown as OptionsModule;
	const agents = await import(join(source.tree, AGENTS)) as { CURATED_READONLY_AGENT_NAMES: ReadonlySet<string>; ULW_REVIEWER_AGENT_NAMES: ReadonlySet<string> };
	return {
		loader: (input) => withFakeBarrel(() => loaderModule.createChildResourceLoader({ cwd: "/work", settingsManager: {}, ...input })),
		child: (agentType) => withFakeBarrel(() => optionsModule.buildChildSessionOptions({
			spec: { taskId: "t1", cwd: "/work", agentDir: "/agent", sessionDir: "/sessions", ...(agentType === undefined ? {} : { agentType }) },
			sessionManager: {},
			sharedParentTools: [],
			uiOnlyToolNames: [],
		})),
		reviewers: [...agents.CURATED_READONLY_AGENT_NAMES, ...agents.ULW_REVIEWER_AGENT_NAMES],
		read: source.read,
		targets: source.targets,
	};
}

const loaded = (...paths: string[]): Loaded => ({ extensions: paths.map((path) => ({ path })), runtime: { flagValues: new Map() } });

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a reviewer child loads the permission system and does not start without it",
		run({ loader }) {
			const options = loader({ reviewPolicy: true });
			deepStrictEqual(options.additionalExtensionPaths, [PERMISSION_SYSTEM]);
			throws(() => options.extensionsOverride(loaded()), REFUSAL);
			// The provider gate's inline extension is not the permission system.
			throws(() => options.extensionsOverride(loaded("<inline:0>", "<builtin:permission-system-extra>")), REFUSAL);
			for (const path of [`<${PERMISSION_SYSTEM}>`, PERMISSION_SYSTEM]) {
				const set = loaded("<inline:0>", path);
				strictEqual(options.extensionsOverride(set), set, path);
				strictEqual(set.runtime.flagValues.get("no-ask-user"), true, path);
			}
		},
	},
	{
		name: "every curated read-only agent and every ulw reviewer child gets the review policy",
		run({ child, reviewers }) {
			ok(reviewers.length >= 6, reviewers.join(","));
			for (const agentType of reviewers) {
				const options = child(agentType);
				deepStrictEqual(options.additionalExtensionPaths, [PERMISSION_SYSTEM], agentType);
				throws(() => options.extensionsOverride(loaded()), REFUSAL, agentType);
			}
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an ordinary child loads no extension path and starts without the permission system",
		run({ child, loader }) {
			for (const agentType of [undefined, "my-agent"]) {
				const options = child(agentType);
				strictEqual(options.additionalExtensionPaths, undefined, String(agentType));
				const set = loaded();
				strictEqual(options.extensionsOverride(set), set);
				strictEqual(set.runtime.flagValues.get("no-ask-user"), true);
			}
			const own = loader({ allowTools: ["task", "task_output"] });
			strictEqual(own.additionalExtensionPaths, undefined);
			const set = loaded();
			own.extensionsOverride(set);
			strictEqual(set.runtime.flagValues.get("permission"), "task=allow,task_output=allow");
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the child loader and the child option builder only",
		run({ targets, read }) {
			deepStrictEqual(targets, [LOADER, OPTIONS]);
			strictEqual(read(LOADER).split("\n").filter((line) => line.includes("Reviewer unavailable")).length, 1);
		},
	},
];

const PATCH = patchFile("omo", NAME);
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+const PERMISSION_SYSTEM = ", lines: 1 },
	{ file: PATCH, anchor: "+    ...(options.reviewPolicy === true ? { additionalExtensionPaths: [PERMISSION_SYSTEM] } : {}),", lines: 1 },
	{ file: PATCH, anchor: "+        options.reviewPolicy === true &&", lines: 4 },
	{ file: PATCH, anchor: "+      reviewPolicy: curated || ", lines: 1 },
];
const swap = (name: string, from: string, to: string): MutationOperator => ({ name, pattern: new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), replace: () => to });
// apply-patch checks hunk line counts, so each named mutant rewrites part of one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	swap("path-renamed", "\"builtin:permission-system\"", "\"builtin:permission\""),
	swap("paths-dropped", "...(options.reviewPolicy === true ? { additionalExtensionPaths: [PERMISSION_SYSTEM] } : {}),", "...({}),"),
	swap("check-dropped", "options.reviewPolicy === true &&", "false &&"),
	swap("loaded-form-unmatched", "extension.path === `<${PERMISSION_SYSTEM}>` || ", ""),
	swap("path-form-unmatched", " || extension.path === PERMISSION_SYSTEM", ""),
	swap("refusal-dropped", "throw new Error(\"Reviewer unavailable: permission-system is not loaded\")", "void 0"),
	swap("curated-dropped", "reviewPolicy: curated || ", "reviewPolicy: false || "),
	swap("ulw-dropped", "ULW_REVIEWER_AGENT_NAMES.has(spec.agentType)", "false"),
	swap("every-reviewer", "reviewPolicy: curated || (spec.agentType !== undefined && ULW_REVIEWER_AGENT_NAMES.has(spec.agentType))", "reviewPolicy: true"),
];
