import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// A stdio engine writes one line every 10 seconds until its startup ends (senpi#7556). main.ts turns that off on the stdio path only.
// The gateway's bridge starts its engine with `--mode rpc --listen <socket>`, which counted as stdio, so the engine wrote the line for
// as long as it ran (seen on 2026-12-24 in the contract tests). The listen-startup-notice patch takes such a start out.
const NAME = "listen-startup-notice";
const NOTICE = "packages/coding-agent/src/core/startup-stall-notice.ts";
const PATCH = patchFile("senpi", NAME);

export interface Modules {
	readonly stdio: (args: readonly string[]) => boolean;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	return { stdio: (await importPlaced(source, [NOTICE]))[NOTICE]!.isStdioRpcLaunch as Modules["stdio"], targets: source.targets };
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "an engine that listens on a socket gets no startup notice", run: ({ stdio }) => strictEqual(stdio(["--mode", "rpc", "--listen", "unix:///tmp/rpc.sock"]), false) },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a stdio engine keeps the notice, a multi-session host and another mode have none", run: ({ stdio }) =>
		deepStrictEqual([["--mode", "rpc"], ["--mode=rpc"], ["--mode", "rpc", "--multi-session"], ["--mode", "json"], []].map((args) => stdio(args)), [true, true, false, false, false]) },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the notice", run: ({ targets }) => deepStrictEqual(targets, [NOTICE]) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: '+\tif (args.includes("--multi-session") || args.includes("--listen")) return false;', lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "both-needed", pattern: /\|\|/g, replace: () => "&&" },
	{ name: "listen-forgotten", pattern: / \|\| args\.includes\("--listen"\)/g, replace: () => "" },
	{ name: "multi-session-forgotten", pattern: /args\.includes\("--multi-session"\) \|\| /g, replace: () => "" },
];
