import { userInfo } from "node:os";
import { basename, resolve, sep } from "node:path";
import { DEFAULT_HOME, LEGACY_HOME, runtimeHome, type Env } from "../../src/runtime/paths.ts";
import { tildeHome } from "../../src/security/terms.ts";

/**
 * Bug 255: a test must never start a gateway or a bridge on the installed gateway's home. A gateway started without
 * ZIGMINI_HOME resolves ~/.zigmini and writes its files there (the security baseline export, agent folders), which then
 * breaks the security check of test:all. test/preload.ts wraps Bun.spawn and Bun.spawnSync with guardSpawn for every
 * `bun test` run, so such a spawn throws before the child starts.
 */
export const GUARDED_ENTRIES = ["src/main.ts", "host/omo-bridge/bridge.ts", "test/fixtures/maintenance-gateway.ts", "test/fixtures/bug-fix-schedule-gateway.ts"] as const;

/** The account's home from the user database, which a test's HOME variable cannot change. */
export function accountHome(): string {
	return userInfo().homedir;
}

export function productionHomes(userHome: string): string[] {
	return [resolve(userHome, DEFAULT_HOME), resolve(userHome, LEGACY_HOME)];
}

export function within(path: string, root: string): boolean {
	return path === root || path.startsWith(root + sep);
}

/** The home a child started with `env` resolves. A child without HOME falls back to the account's home. */
export function childHome(env: Env, userHome: string): string {
	const home = env.HOME === undefined || env.HOME === "" ? userHome : env.HOME;
	return resolve(runtimeHome({ ...env, HOME: home }));
}

/** The guarded entry a bun process runs, or null. Other programs (tar reading `package/src/main.ts`) are not checked. */
export function guardedEntry(command: readonly string[]): string | null {
	if (basename(command[0] ?? "") !== "bun") return null;
	for (const part of command.slice(1)) {
		for (const entry of GUARDED_ENTRIES) if (part === entry || part.endsWith(`/${entry}`)) return entry;
	}
	return null;
}

/** Throws when the command starts a gateway or a bridge whose home is inside a production home. */
export function assertIsolatedChild(command: readonly string[], env: Env, userHome: string = accountHome()): void {
	const entry = guardedEntry(command);
	if (entry === null) return;
	const home = childHome(env, userHome);
	if (!productionHomes(userHome).some((root) => within(home, root))) return;
	throw new Error(`test_production_home: ${entry} would run on ${tildeHome(home, userHome)}; `
		+ "give the child ZIGMINI_HOME and ZGW_HOME in a temp folder (bug 255)");
}

type SpawnOptions = { readonly cmd?: readonly string[]; readonly env?: Env } | undefined;

/**
 * Wraps Bun.spawn or Bun.spawnSync. Both take `(command, options)` or `({ cmd, ...options })`. A child without `env` gets a
 * copy of process.env: Bun's own default is the environment the test process started with, so the changes test/preload.ts
 * makes (bugs 306/309/451) would not reach it.
 */
export function guardSpawn<F extends (...args: never[]) => unknown>(original: F, userHome: string = accountHome(),
	inherited: () => Env = () => process.env): F {
	return ((...args: never[]) => {
		const first = args[0] as unknown;
		const options = (Array.isArray(first) ? args[1] : first) as SpawnOptions;
		const command = Array.isArray(first) ? first as readonly unknown[] : options?.cmd ?? [];
		const env = options?.env ?? { ...inherited() };
		assertIsolatedChild(command.map(String), env, userHome);
		if (options?.env !== undefined) return original(...args);
		const withEnv = { ...options, env };
		return original(...(Array.isArray(first) ? [first, withEnv] : [withEnv]) as never[]);
	}) as F;
}
