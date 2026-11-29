import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 452: the compile-cache-env patch lets an engine daemon (the sub-host of tasks and managed agents) inherit
// NODE_COMPILE_CACHE from the process that ensures it. Without it the daemon allowlist dropped the name, so the daemon's
// own enableStartupCompileCache() fell back to $TMPDIR/node-compile-cache instead of the gateway's folder (bug 451).
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-compile-cache-env.patch`;
const DAEMON_ENV = `${SENPI}/modes/rpc/host-daemon-env.js`;
const ALLOW_LINE = "    /^NODE_COMPILE_CACHE$/u,";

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
	readonly integrity: () => void;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const modules = await importPlaced(patched, [DAEMON_ENV]);
	return {
		env: modules[DAEMON_ENV] as unknown as DaemonEnv,
		integrity: () => {
			patched.integrity([DAEMON_ENV]);
			const text = patched.texts.get(DAEMON_ENV)!;
			const list = text.slice(text.indexOf("const ALLOWED_ENV_NAMES = ["), text.indexOf("];", text.indexOf("const ALLOWED_ENV_NAMES = [")));
			strictEqual(list.split("\n").filter((line) => line === ALLOW_LINE).length, 1);
			strictEqual(text.split("\n").filter((line) => line.includes("NODE_COMPILE_CACHE") && !line.trimStart().startsWith("//")).length, 1);
		},
	};
}

const CACHE = "/zgw-home/cache/node-compile-cache";
const LOOKALIKES = ["NODE_COMPILE_CACHE_DIR", "MY_NODE_COMPILE_CACHE", "node_compile_cache", "NODE_OPTIONS"];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 a daemon keeps the NODE_COMPILE_CACHE of the process that ensures it",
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
		name: "5179 a launch spec NODE_COMPILE_CACHE wins over the inherited one, and an explicit removal removes it",
		run({ env }) {
			const parent = { PATH: "/usr/bin", NODE_COMPILE_CACHE: CACHE };
			const overrides = env.daemonEnvOverrides(parent, { NODE_COMPILE_CACHE: "/spec/cache" }, "darwin");
			strictEqual(overrides.NODE_COMPILE_CACHE, "/spec/cache");
			strictEqual(env.daemonEnvironment(parent, overrides, {}, "darwin").NODE_COMPILE_CACHE, "/spec/cache");
			strictEqual("NODE_COMPILE_CACHE" in env.daemonEnvironment(parent, { NODE_COMPILE_CACHE: null }, {}, "darwin"), false);
		},
	},
	{
		name: "5179 only the exact NODE_COMPILE_CACHE name passes on POSIX; look-alike names stay dropped",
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
	{
		name: "5179 on win32 the name is matched without case, like every other allowed name there",
		run({ env }) {
			strictEqual(env.daemonEnvIsAllowed("node_compile_cache", "win32"), true);
			strictEqual(env.daemonEnvIsAllowed("NODE_COMPILE_CACHE_DIR", "win32"), false);
			ok(env.daemonEnvKeys({ Node_Compile_Cache: CACHE }, {}, "win32").includes("Node_Compile_Cache"));
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 compile-cache-env patch adds one exact allowlist entry and binds host-daemon-env.js", run: ({ integrity }) => integrity() },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: PATCH, anchor: `+${ALLOW_LINE}`, lines: 1 }];
// apply-patch checks hunk line counts, so each mutant rewrites the one added allowlist line in place.
const ADDED = /^\+ {4}\/\^NODE_COMPILE_CACHE\$\/u,$/g;
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "entry-dropped", pattern: ADDED, replace: () => "+" },
	{ name: "entry-commented-out", pattern: ADDED, replace: () => `+    // ${ALLOW_LINE.trim()}` },
	{ name: "end-anchor-dropped", pattern: ADDED, replace: () => "+    /^NODE_COMPILE_CACHE/u," },
	{ name: "start-anchor-dropped", pattern: ADDED, replace: () => "+    /NODE_COMPILE_CACHE$/u," },
	{ name: "case-folded", pattern: ADDED, replace: () => "+    /^NODE_COMPILE_CACHE$/iu," },
	{ name: "name-changed", pattern: ADDED, replace: () => "+    /^NODE_COMPILE_CACHE_DIR$/u," },
	{ name: "prefix-widened", pattern: ADDED, replace: () => "+    /^NODE_/u," },
];
