import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as GuardModule from "../../src/security/git-guard.ts";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 499: the git-guard-env patch lets an engine daemon (the task host of process children) keep the gateway's git
// security guard. The bridge gives the engine one command-scope git config entry that points git at the guard hooks, and
// ZGW_GIT_GUARD_* values; the daemon allowlist of host-daemon-env.ts drops them all by name, so a child's git used the
// repository's own hooks. Only the guard entry passes, renumbered to the first one, and only when the process has the guard.
const NAME = "git-guard-env";
const DAEMON_ENV = "packages/coding-agent/src/modes/rpc/host-daemon-env.ts";

type Env = Record<string, string | undefined>;
interface DaemonEnv {
	daemonEnvOverrides(processEnv: Env, specEnv?: Env, platform?: string): Record<string, string | null>;
	daemonEnvironment(processEnv: Env, overrides?: Record<string, string | null>, forced?: Env, platform?: string): Record<string, string>;
	daemonEnvKeys(processEnv: Env, specEnv?: Env, platform?: string): string[];
}
export interface Modules {
	readonly env: DaemonEnv;
	readonly guard: typeof GuardModule;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const modules = await importPlaced(source, [DAEMON_ENV]);
	return { env: modules[DAEMON_ENV] as unknown as DaemonEnv, guard: await import(join(src, "security/git-guard.ts")), targets: source.targets };
}

const HOOKS = "/z/git-guard/hooks", STATE = "/z/git-guard/state", PACKAGE = "/z/package";
/** The guard entries of a daemon: what the gateway's own guardEnv gives a process with no other git config entry. */
const GUARDED = {
	GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: HOOKS, ZGW_GIT_GUARD_BASE_COUNT: "0",
	ZGW_GIT_GUARD_STATE: STATE, ZGW_GIT_GUARD_PACKAGE: PACKAGE, ZGW_GIT_GUARD_MEMORY_ROOT: "/u/.omo/memory", ZGW_GIT_GUARD_PORT: "8711",
};
/** The smallest complete guard entry, behind another git config entry; each incomplete case below breaks one part of it. */
const COMPLETE: Env = {
	PATH: "/usr/bin", GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "x",
	GIT_CONFIG_KEY_1: "core.hooksPath", GIT_CONFIG_VALUE_1: HOOKS, ZGW_GIT_GUARD_BASE_COUNT: "1", ZGW_GIT_GUARD_STATE: STATE,
};

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a daemon of a guarded engine keeps the guard entry, renumbered, and drops the parent's other git config",
		run({ env, guard }) {
			// The two SENPI_RPC_* names are a host's own hand-off, which 2026.12.23 blocks for every daemon.
			const parent: Env = { PATH: "/usr/bin", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.extraHeader", GIT_CONFIG_VALUE_0: "Authorization: fixture",
				DATABASE_URL: "dropped", ZIGMINI_HOME: "/z", SENPI_RPC_HOST_WATCH_PPID: "1", SENPI_RPC_CLIENT_CAPABILITIES: "dropped" };
			Object.assign(parent, guard.guardEnv(parent, HOOKS, STATE, PACKAGE, "/u/.omo/memory", 8711));
			strictEqual(parent.ZGW_GIT_GUARD_BASE_COUNT, "1");
			deepStrictEqual(env.daemonEnvironment(parent, env.daemonEnvOverrides(parent, {}, "darwin"), { SENPI_RPC_HOST_GENERATION: "1" }, "darwin"),
				{ PATH: "/usr/bin", ...GUARDED, SENPI_RPC_HOST_GENERATION: "1" });
			deepStrictEqual(env.daemonEnvKeys(parent, {}, "darwin"), [...Object.keys(GUARDED), "PATH"].sort());
			deepStrictEqual(guard.withoutGuardEnv(env.daemonEnvironment(parent, {}, {}, "darwin")), { PATH: "/usr/bin" });
		},
	},
	{
		name: "the gateway's own guard environment passes as it is, and a successor generation keeps it",
		run({ env, guard }) {
			const engine = { PATH: "/usr/bin", ...guard.guardEnv({}, HOOKS, STATE, PACKAGE) };
			const first = env.daemonEnvironment(engine, {}, {}, "darwin");
			strictEqual(first.ZGW_GIT_GUARD_MEMORY_ROOT, "");
			deepStrictEqual(env.daemonEnvironment(first, {}, {}, "darwin"), engine);
			deepStrictEqual(first, engine);
		},
	},
	{
		name: "a launch spec cannot remove or replace the guard entry",
		run({ env, guard }) {
			const engine = { PATH: "/usr/bin", ...guard.guardEnv({}, HOOKS, STATE, PACKAGE) };
			const overrides = env.daemonEnvOverrides(engine, { GIT_CONFIG_COUNT: "0", GIT_CONFIG_VALUE_0: "/elsewhere", ZGW_GIT_GUARD_STATE: "/elsewhere" }, "darwin");
			deepStrictEqual(env.daemonEnvironment(engine, overrides, {}, "darwin"), engine);
		},
	},
	{
		name: "only the guard values the engine has pass; an absent one is not invented",
		run({ env }) {
			deepStrictEqual(env.daemonEnvironment({ ...COMPLETE, ZGW_GIT_GUARD_OTHER: "dropped" }, {}, {}, "darwin"), { PATH: "/usr/bin", GIT_CONFIG_COUNT: "1",
				GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: HOOKS, ZGW_GIT_GUARD_BASE_COUNT: "0", ZGW_GIT_GUARD_STATE: STATE });
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a process without a complete guard entry gives a daemon no git config and no guard values",
		run({ env }) {
			const broken: Record<string, Env> = {
				"no base": { ...COMPLETE, ZGW_GIT_GUARD_BASE_COUNT: undefined },
				"base not a number": { ...COMPLETE, ZGW_GIT_GUARD_BASE_COUNT: "x" },
				// git reads GIT_CONFIG_KEY_<i> for i below the count only, so these names never reach git.
				"base with a leading zero": { ...COMPLETE, ZGW_GIT_GUARD_BASE_COUNT: "01", GIT_CONFIG_KEY_01: "core.hooksPath", GIT_CONFIG_VALUE_01: HOOKS },
				"negative base": { ...COMPLETE, ZGW_GIT_GUARD_BASE_COUNT: "-1", "GIT_CONFIG_KEY_-1": "core.hooksPath", "GIT_CONFIG_VALUE_-1": HOOKS },
				"base not below the count": { ...COMPLETE, GIT_CONFIG_COUNT: "1" },
				"no count": { ...COMPLETE, GIT_CONFIG_COUNT: undefined },
				"another key at the base": { ...COMPLETE, GIT_CONFIG_KEY_1: "core.editor" },
				"no hooks folder": { ...COMPLETE, GIT_CONFIG_VALUE_1: "" },
				"no state folder": { ...COMPLETE, ZGW_GIT_GUARD_STATE: undefined },
			};
			for (const [label, parent] of Object.entries(broken)) {
				deepStrictEqual(env.daemonEnvironment(parent, {}, {}, "darwin"), { PATH: "/usr/bin" }, label);
				deepStrictEqual(env.daemonEnvKeys(parent, {}, "darwin"), ["PATH"], label);
			}
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes host-daemon-env.ts only", run: ({ targets }) => deepStrictEqual(targets, [DAEMON_ENV]) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: patchFile("senpi", "git-guard-env"), anchor: "+const GIT_GUARD_VALUE_NAMES = [", lines: 6 },
	{ file: patchFile("senpi", "git-guard-env"), anchor: "+function gitGuardEnvironment(", lines: 18 },
	{ file: patchFile("senpi", "git-guard-env"), anchor: "+\tObject.assign(env, gitGuardEnvironment(processEnv));", lines: 1 },
	{ file: patchFile("senpi", "git-guard-env"), anchor: "+\treturn [...new Set([...kept, ...explicit, ...Object.keys(gitGuardEnvironment(processEnv))])].sort();", lines: 1 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "guard-merge-dropped", pattern: /^\+\tObject\.assign\(env, gitGuardEnvironment\(processEnv\)\);$/g, replace: () => "+" },
	{ name: "keys-without-guard", pattern: /, \.\.\.Object\.keys\(gitGuardEnvironment\(processEnv\)\)/g, replace: () => "" },
	{ name: "count-check-dropped", pattern: /^\+\tif \(!\(Number\(processEnv\.GIT_CONFIG_COUNT\).*$/g, replace: () => "+" },
	{ name: "count-check-inclusive", pattern: /\) > Number\(base\)/g, replace: () => ") >= Number(base)" },
	{ name: "base-pattern-loose", pattern: /\/\^\(0\|\[1-9\]\[0-9\]\*\)\$\/u/g, replace: () => "/^-?[0-9]+$/u" },
	{ name: "key-check-dropped", pattern: /processEnv\[`GIT_CONFIG_KEY_\$\{base\}`\] !== "core\.hooksPath" \|\| /g, replace: () => "" },
	{ name: "state-check-dropped", pattern: / \|\| !processEnv\.ZGW_GIT_GUARD_STATE/g, replace: () => "" },
	{ name: "key-not-renumbered", pattern: /GIT_CONFIG_KEY_0: /g, replace: () => "[`GIT_CONFIG_KEY_${base}`]: " },
	{ name: "value-not-renumbered", pattern: /GIT_CONFIG_VALUE_0: /g, replace: () => "[`GIT_CONFIG_VALUE_${base}`]: " },
	{ name: "base-kept", pattern: /ZGW_GIT_GUARD_BASE_COUNT: "0"/g, replace: () => "ZGW_GIT_GUARD_BASE_COUNT: base" },
	{ name: "count-kept", pattern: /GIT_CONFIG_COUNT: "1"/g, replace: () => "GIT_CONFIG_COUNT: processEnv.GIT_CONFIG_COUNT" },
	{ name: "value-name-dropped", pattern: /^\+\t"ZGW_GIT_GUARD_[A-Z_]+",$/g, replace: () => "+" },
	{ name: "absent-value-invented", pattern: /if \(value !== undefined\) env\[name\]/g, replace: () => "env[name]" },
];
