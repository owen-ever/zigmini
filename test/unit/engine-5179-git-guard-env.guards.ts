import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as GuardModule from "../../src/security/git-guard.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 499: the git-guard-env patch lets an engine daemon (the task host of process children) keep the gateway's git
// security guard. The bridge gives the engine one command-scope git config entry that points git at the guard hooks, and
// ZGW_GIT_GUARD_* values; the daemon allowlist of host-daemon-env.js dropped them all by name, so a child's git used the
// repository's own hooks. Only the guard entry passes, renumbered to the first one, and only when the process has the guard.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-git-guard-env.patch`;
const DAEMON_ENV = `${SENPI}/modes/rpc/host-daemon-env.js`;

type Env = Record<string, string | undefined>;
interface DaemonEnv {
	gitGuardEnvironment(processEnv: Env): Record<string, string>;
	daemonEnvOverrides(processEnv: Env, specEnv?: Env, platform?: string): Record<string, string | null>;
	daemonEnvironment(processEnv: Env, overrides?: Record<string, string | null>, forced?: Env, platform?: string): Record<string, string>;
	daemonEnvKeys(processEnv: Env, specEnv?: Env, platform?: string): string[];
}
export interface Modules {
	readonly env: DaemonEnv;
	readonly guard: typeof GuardModule;
	readonly integrity: () => void;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const modules = await importPlaced(patched, [DAEMON_ENV]);
	return {
		env: modules[DAEMON_ENV] as unknown as DaemonEnv,
		guard: await import(join(src, "security/git-guard.ts")),
		integrity: () => patched.integrity([DAEMON_ENV]),
	};
}

const HOOKS = "/z/git-guard/hooks", STATE = "/z/git-guard/state", PACKAGE = "/z/package";
/** The guard entries of a daemon: what the gateway's own guardEnv gives a process with no other git config entry. */
const GUARDED = {
	GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: HOOKS, ZGW_GIT_GUARD_BASE_COUNT: "0",
	ZGW_GIT_GUARD_STATE: STATE, ZGW_GIT_GUARD_PACKAGE: PACKAGE, ZGW_GIT_GUARD_MEMORY_ROOT: "/u/.omo/memory", ZGW_GIT_GUARD_PORT: "8711",
};

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 a daemon of a guarded engine keeps the guard entry, renumbered, and drops the parent's other git config",
		run({ env, guard }) {
			const parent: Env = { PATH: "/usr/bin", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.extraHeader", GIT_CONFIG_VALUE_0: "Authorization: fixture",
				DATABASE_URL: "dropped", ZIGMINI_HOME: "/z" };
			Object.assign(parent, guard.guardEnv(parent, HOOKS, STATE, PACKAGE, "/u/.omo/memory", 8711));
			strictEqual(parent.ZGW_GIT_GUARD_BASE_COUNT, "1");
			deepStrictEqual(env.daemonEnvironment(parent, env.daemonEnvOverrides(parent, {}, "darwin"), { SENPI_RPC_HOST_GENERATION: "1" }, "darwin"),
				{ PATH: "/usr/bin", ...GUARDED, SENPI_RPC_HOST_GENERATION: "1" });
			deepStrictEqual(env.daemonEnvKeys(parent, {}, "darwin"), [...Object.keys(GUARDED), "PATH"].sort());
			deepStrictEqual(guard.withoutGuardEnv(env.daemonEnvironment(parent, {}, {}, "darwin")), { PATH: "/usr/bin" });
		},
	},
	{
		name: "5179 the gateway's own guard environment passes as it is, and a successor generation keeps it",
		run({ env, guard }) {
			const engine = { PATH: "/usr/bin", ...guard.guardEnv({}, HOOKS, STATE, PACKAGE) };
			const first = env.daemonEnvironment(engine, {}, {}, "darwin");
			strictEqual(first.ZGW_GIT_GUARD_MEMORY_ROOT, "");
			deepStrictEqual(env.daemonEnvironment(first, {}, {}, "darwin"), engine);
			deepStrictEqual(first, engine);
		},
	},
	{
		name: "5179 a launch spec cannot remove or replace the guard entry",
		run({ env, guard }) {
			const engine = { PATH: "/usr/bin", ...guard.guardEnv({}, HOOKS, STATE, PACKAGE) };
			const overrides = env.daemonEnvOverrides(engine, { GIT_CONFIG_COUNT: "0", GIT_CONFIG_VALUE_0: "/elsewhere", ZGW_GIT_GUARD_STATE: "/elsewhere" }, "darwin");
			deepStrictEqual(env.daemonEnvironment(engine, overrides, {}, "darwin"), engine);
		},
	},
	{
		name: "5179 a process without a complete guard entry gives a daemon no git config and no guard values",
		run({ env }) {
			const full: Env = { PATH: "/usr/bin", GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "x",
				GIT_CONFIG_KEY_1: "core.hooksPath", GIT_CONFIG_VALUE_1: HOOKS, ZGW_GIT_GUARD_BASE_COUNT: "1", ZGW_GIT_GUARD_STATE: STATE };
			strictEqual(env.gitGuardEnvironment(full).GIT_CONFIG_VALUE_0, HOOKS);
			const broken: Record<string, Env> = {
				"no base": { ...full, ZGW_GIT_GUARD_BASE_COUNT: undefined },
				"base not a number": { ...full, ZGW_GIT_GUARD_BASE_COUNT: "x" },
				// git reads GIT_CONFIG_KEY_<i> for i below the count only, so these names never reach git.
				"base with a leading zero": { ...full, ZGW_GIT_GUARD_BASE_COUNT: "01", GIT_CONFIG_KEY_01: "core.hooksPath", GIT_CONFIG_VALUE_01: HOOKS },
				"negative base": { ...full, ZGW_GIT_GUARD_BASE_COUNT: "-1", "GIT_CONFIG_KEY_-1": "core.hooksPath", "GIT_CONFIG_VALUE_-1": HOOKS },
				"base not below the count": { ...full, GIT_CONFIG_COUNT: "1" },
				"no count": { ...full, GIT_CONFIG_COUNT: undefined },
				"another key at the base": { ...full, GIT_CONFIG_KEY_1: "core.editor" },
				"no hooks folder": { ...full, GIT_CONFIG_VALUE_1: "" },
				"no state folder": { ...full, ZGW_GIT_GUARD_STATE: undefined },
			};
			for (const [label, parent] of Object.entries(broken)) {
				deepStrictEqual(env.gitGuardEnvironment(parent), {}, label);
				deepStrictEqual(env.daemonEnvironment(parent, {}, {}, "darwin"), { PATH: "/usr/bin" }, label);
				deepStrictEqual(env.daemonEnvKeys(parent, {}, "darwin"), ["PATH"], label);
			}
		},
	},
	{
		name: "5179 only the guard values the engine has pass; an absent one is not invented",
		run({ env }) {
			const parent: Env = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: HOOKS, ZGW_GIT_GUARD_BASE_COUNT: "0",
				ZGW_GIT_GUARD_STATE: STATE, ZGW_GIT_GUARD_OTHER: "dropped" };
			deepStrictEqual(env.gitGuardEnvironment(parent), { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: HOOKS,
				ZGW_GIT_GUARD_BASE_COUNT: "0", ZGW_GIT_GUARD_STATE: STATE });
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 git-guard-env patch binds host-daemon-env.js to the manifest", run: ({ integrity }) => integrity() },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function gitGuardEnvironment(processEnv) {", lines: 14 },
	{ file: PATCH, anchor: "+    Object.assign(env, gitGuardEnvironment(processEnv));", lines: 1 },
	{ file: PATCH, anchor: "+    return [...new Set([...kept, ...explicit, ...Object.keys(gitGuardEnvironment(processEnv))])].sort();", lines: 1 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "guard-merge-dropped", pattern: /^\+ {4}Object\.assign\(env, gitGuardEnvironment\(processEnv\)\);$/g, replace: () => "+" },
	{ name: "keys-without-guard", pattern: /, \.\.\.Object\.keys\(gitGuardEnvironment\(processEnv\)\)/g, replace: () => "" },
	{ name: "count-check-dropped", pattern: / \|\| !\(Number\(processEnv\.GIT_CONFIG_COUNT\) > Number\(base\)\)/g, replace: () => "" },
	{ name: "count-check-inclusive", pattern: /\) > Number\(base\)/g, replace: () => ") >= Number(base)" },
	{ name: "base-pattern-loose", pattern: /\/\^\(0\|\[1-9\]\[0-9\]\*\)\$\/u/g, replace: () => "/^-?[0-9]+$/u" },
	{ name: "key-check-dropped", pattern: /processEnv\[`GIT_CONFIG_KEY_\$\{base\}`\] !== "core\.hooksPath" \|\| /g, replace: () => "" },
	{ name: "state-check-dropped", pattern: / \|\| !processEnv\.ZGW_GIT_GUARD_STATE/g, replace: () => "" },
	{ name: "renumber-dropped", pattern: /GIT_CONFIG_KEY_0: "core\.hooksPath", GIT_CONFIG_VALUE_0: hooks, ZGW_GIT_GUARD_BASE_COUNT: "0"/g,
		replace: () => "[`GIT_CONFIG_KEY_${base}`]: \"core.hooksPath\", [`GIT_CONFIG_VALUE_${base}`]: hooks, ZGW_GIT_GUARD_BASE_COUNT: base" },
	{ name: "count-kept", pattern: /GIT_CONFIG_COUNT: "1"/g, replace: () => "GIT_CONFIG_COUNT: processEnv.GIT_CONFIG_COUNT" },
	{ name: "memory-name-dropped", pattern: /, "ZGW_GIT_GUARD_MEMORY_ROOT"/g, replace: () => "" },
	{ name: "port-name-dropped", pattern: /, "ZGW_GIT_GUARD_PORT"\]/g, replace: () => "]" },
];
