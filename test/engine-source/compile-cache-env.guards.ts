import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 452: the compile-cache-env patch lets an engine daemon (the sub-host of tasks and managed agents) inherit
// NODE_COMPILE_CACHE from the process that ensures it. Without it the daemon allowlist drops the name, so the daemon's
// own enableStartupCompileCache() falls back to $TMPDIR/node-compile-cache instead of the gateway's folder (bug 451).
const NAME = "compile-cache-env";
const DAEMON_ENV = "packages/coding-agent/src/modes/rpc/host-daemon-env.ts";
const ALLOW_LINE = "\t/^NODE_COMPILE_CACHE$/u,";

type Env = Record<string, string | undefined>;
type Platform = "darwin" | "linux" | "win32";
interface DaemonEnv {
	daemonEnvIsAllowed(name: string, platform?: Platform): boolean;
	daemonEnvOverrides(processEnv: Env, specEnv?: Env, platform?: Platform): Record<string, string | null>;
	daemonEnvironment(processEnv: Env, overrides?: Record<string, string | null>, forced?: Env, platform?: Platform): Record<string, string>;
	daemonEnvKeys(processEnv: Env, specEnv?: Env, platform?: Platform): string[];
}
export interface Modules {
	readonly env: DaemonEnv;
	readonly text: string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const modules = await importPlaced(source, [DAEMON_ENV]);
	return { env: modules[DAEMON_ENV] as unknown as DaemonEnv, text: source.read(DAEMON_ENV), targets: source.targets };
}

const CACHE = "/zgw-home/cache/node-compile-cache";
const LOOKALIKES = ["NODE_COMPILE_CACHE_DIR", "MY_NODE_COMPILE_CACHE", "node_compile_cache", "NODE_OPTIONS"];

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a daemon keeps the NODE_COMPILE_CACHE of the process that ensures it",
		run({ env }) {
			const parent = { PATH: "/usr/bin", NODE_COMPILE_CACHE: CACHE, DATABASE_URL: "dropped" };
			strictEqual(env.daemonEnvIsAllowed("NODE_COMPILE_CACHE", "darwin"), true);
			deepStrictEqual(env.daemonEnvironment(parent, {}, { SENPI_RPC_HOST_GENERATION: "1" }, "darwin"),
				{ PATH: "/usr/bin", NODE_COMPILE_CACHE: CACHE, SENPI_RPC_HOST_GENERATION: "1" });
			deepStrictEqual(env.daemonEnvKeys(parent, {}, "darwin"), ["NODE_COMPILE_CACHE", "PATH"]);
			strictEqual(env.daemonEnvOverrides(parent, {}, "darwin").NODE_COMPILE_CACHE, undefined);
		},
	},
	{
		name: "a launch spec NODE_COMPILE_CACHE wins over the inherited one, and an explicit removal removes it",
		run({ env }) {
			const parent = { PATH: "/usr/bin", NODE_COMPILE_CACHE: CACHE };
			const overrides = env.daemonEnvOverrides(parent, { NODE_COMPILE_CACHE: "/spec/cache" }, "darwin");
			strictEqual(overrides.NODE_COMPILE_CACHE, "/spec/cache");
			strictEqual(env.daemonEnvironment(parent, overrides, {}, "darwin").NODE_COMPILE_CACHE, "/spec/cache");
			strictEqual("NODE_COMPILE_CACHE" in env.daemonEnvironment(parent, { NODE_COMPILE_CACHE: null }, {}, "darwin"), false);
		},
	},
	{
		name: "on win32 the name is matched without case, like every other allowed name there",
		run({ env }) {
			strictEqual(env.daemonEnvIsAllowed("node_compile_cache", "win32"), true);
			strictEqual(env.daemonEnvIsAllowed("NODE_COMPILE_CACHE_DIR", "win32"), false);
			ok(env.daemonEnvKeys({ Node_Compile_Cache: CACHE }, {}, "win32").includes("Node_Compile_Cache"));
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "only the exact NODE_COMPILE_CACHE name passes on POSIX; look-alike names stay dropped",
		run({ env }) {
			const parent: Env = { PATH: "/usr/bin" };
			for (const name of LOOKALIKES) {
				strictEqual(env.daemonEnvIsAllowed(name, "darwin"), false, name);
				strictEqual(env.daemonEnvIsAllowed(name, "linux"), false, name);
				parent[name] = "/elsewhere";
			}
			deepStrictEqual(env.daemonEnvironment(parent, {}, {}, "darwin"), { PATH: "/usr/bin" });
			strictEqual(env.daemonEnvOverrides(parent, {}, "darwin").NODE_OPTIONS, null);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes host-daemon-env.ts only and adds one exact allowlist entry",
		run({ text, targets }) {
			deepStrictEqual(targets, [DAEMON_ENV]);
			const start = text.indexOf("const ALLOWED_ENV_NAMES = [");
			const list = text.slice(start, text.indexOf("] as const;", start)).split("\n");
			strictEqual(list.filter((line) => line === ALLOW_LINE).length, 1);
			strictEqual(text.split("\n").filter((line) => line.includes("NODE_COMPILE_CACHE") && !line.trimStart().startsWith("//")).length, 1);
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: patchFile("senpi", "compile-cache-env"), anchor: "+\t/^NODE_COMPILE_CACHE$/u,", lines: 1 }];
// apply-patch checks hunk line counts, so each mutant rewrites the one added allowlist line in place.
const ADDED = /^\+\t\/\^NODE_COMPILE_CACHE\$\/u,$/g;
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "entry-dropped", pattern: ADDED, replace: () => "+" },
	{ name: "entry-commented-out", pattern: ADDED, replace: () => "+\t// /^NODE_COMPILE_CACHE$/u," },
	{ name: "end-anchor-dropped", pattern: ADDED, replace: () => "+\t/^NODE_COMPILE_CACHE/u," },
	{ name: "start-anchor-dropped", pattern: ADDED, replace: () => "+\t/NODE_COMPILE_CACHE$/u," },
	{ name: "case-folded", pattern: ADDED, replace: () => "+\t/^NODE_COMPILE_CACHE$/iu," },
	{ name: "name-changed", pattern: ADDED, replace: () => "+\t/^NODE_COMPILE_CACHE_DIR$/u," },
	{ name: "prefix-widened", pattern: ADDED, replace: () => "+\t/^NODE_/u," },
];
