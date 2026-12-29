import { userInfo } from "node:os";
import { basename, resolve, sep } from "node:path";
import { DEFAULT_HOME, LEGACY_HOME, runtimeHome, type Env } from "../../src/runtime/paths.ts";
import { tildeHome } from "../../src/security/terms.ts";
import { tailscaleBin } from "../../src/cli/access.ts";

/**
 * Bug 255: a test must never start a gateway or a bridge on the installed gateway's home. A gateway started without
 * ZIGMINI_HOME resolves ~/.zigmini and writes its files there (the security baseline export, agent folders), which then
 * breaks the security check of test:all. test/preload.ts wraps Bun.spawn and Bun.spawnSync with guardSpawn for every
 * `bun test` run, so such a spawn throws before the child starts.
 */
export const GUARDED_ENTRIES = ["src/main.ts", "host/omo-bridge/bridge.ts", "test/fixtures/maintenance-gateway.ts", "test/fixtures/agent-open-gateway.ts", "test/fixtures/work-chat-open-gateway.ts"] as const;
const BRIDGE_ENTRY = "host/omo-bridge/bridge.ts";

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

/**
 * Bug 450: a gateway child runs product housekeeping and attachment cleanup, which move files through
 * src/housekeeping/trash.ts. Without ZGW_TRASH_BIN that is the macOS trash command, the operator's Trash, so a gateway child needs
 * one: the refusal program that test/preload.ts sets, or a test trash (testTrashEnv in test/fixtures/owned-temp.ts).
 */
export function assertTestTrash(command: readonly string[], env: Env): void {
	const entry = guardedEntry(command);
	if (entry === null || entry === BRIDGE_ENTRY || env.ZGW_TRASH_BIN) return;
	throw new Error(`test_real_trash: ${entry} would move files to the operator's Trash; `
		+ "give the child ZGW_TRASH_BIN (testTrashEnv in test/fixtures/owned-temp.ts, bug 450)");
}

/**
 * Agent isolation todo 20 (verifier V3-1): a gateway child reads `tailscale status --json` at startup and a bridge's agent-control
 * before an Aside call. With ZGW_TAILSCALE_ROOT the product looks only inside that root (test/preload.ts sets an empty one), so a
 * gateway or bridge child whose env would still find a tailscale outside a root (this Mac's real CLI) is refused before it starts.
 */
export function assertNoRealTailscale(command: readonly string[], env: Env): void {
	if (guardedEntry(command) === null) return;
	const bin = tailscaleBin(env);
	const root = env.ZGW_TAILSCALE_ROOT ?? "";
	if (bin === null || (root !== "" && bin.startsWith(`${root}/`))) return;
	throw new Error(`test_real_tailscale: ${guardedEntry(command)} would run ${tildeHome(bin)}; give the child ZGW_TAILSCALE_ROOT (test/preload.ts)`);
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
		const argv = command.map(String), root = inherited().ZGW_TAILSCALE_ROOT;
		// Verifier V3-1: every child keeps the test process's Tailscale stand-in root, whatever env the test built or filtered.
		const own = options?.env !== undefined && (options.env.ZGW_TAILSCALE_ROOT || !root);
		const env = own ? options.env as Env : { ...(options?.env ?? inherited()), ...(root ? { ZGW_TAILSCALE_ROOT: options?.env?.ZGW_TAILSCALE_ROOT || root } : {}) };
		assertIsolatedChild(argv, env, userHome);
		assertTestTrash(argv, env);
		assertNoRealTailscale(argv, env);
		if (own) return original(...args);
		const withEnv = { ...options, env };
		return original(...(Array.isArray(first) ? [first, withEnv] : [withEnv]) as never[]);
	}) as F;
}
