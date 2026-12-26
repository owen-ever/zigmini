import { deepStrictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type * as ProductionEnv from "../fixtures/production-env.ts";

// Bug 606. The guards take the module as a parameter, so the mutation run can execute them against a mutated copy.

export type Modules = typeof ProductionEnv;
const FILE = "test/fixtures/production-env.ts";
const SESSION = { PATH: "/bin", HOME: "/u", LANG: "C", ZGW_LAN_PORT: "1", SENPI_RPC_INTERNAL_KEY_STDIN: "1", GIT_CONFIG_COUNT: "1", ZGW_UNKNOWN: "1" };
const KEPT = { PATH: "/bin", HOME: "/u", LANG: "en_US.UTF-8" };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "only the basic variables and the listed inputs stay", run: (m) => {
		deepStrictEqual(m.withoutProductionInstall({ ...SESSION, ZGW_MUTATION_SEED: "7", ZGW_OMO_BIN: "" }, "/u"), { ...KEPT, ZGW_MUTATION_SEED: "7", ZGW_OMO_BIN: "" });
		deepStrictEqual(m.withoutProductionInstall({}, "/u"), { LANG: "en_US.UTF-8" });
	} },
	{ name: "the child of a test keeps what the test gave it", run: (m) => {
		const given = { ...SESSION, ZGW_TAILSCALE_ROOT: "/t" };
		deepStrictEqual(m.withoutProductionInstall(given, "/u"), given);
		deepStrictEqual(m.withoutProductionInstall({ ...SESSION, ZGW_TAILSCALE_ROOT: "" }, "/u"), KEPT);
	} },
	{ name: "an isolated zigmini home stays, an installed or empty one does not", run: (m) => {
		deepStrictEqual(m.withoutProductionInstall({ PATH: "/bin", ZIGMINI_HOME: "/t/a", ZGW_HOME: "/t/b" }, "/u"), { PATH: "/bin", LANG: "en_US.UTF-8", ZIGMINI_HOME: "/t/a", ZGW_HOME: "/t/b" });
		deepStrictEqual(m.withoutProductionInstall({ PATH: "/bin", ZIGMINI_HOME: "/u/.zigmini", ZGW_HOME: "/u/.zigmini-gateway" }, "/u"), { PATH: "/bin", LANG: "en_US.UTF-8" });
		deepStrictEqual(m.withoutProductionInstall({ ZIGMINI_HOME: "", ZGW_HOME: "/u/.zigmini" }, "/u"), { LANG: "en_US.UTF-8" });
	} },
	{ name: "the test process itself is cleaned in place", run: (m) => {
		const env: Record<string, string | undefined> = { ...SESSION, ZGW_TEST_SEED: "3" };
		m.cleanTestProcess(env);
		deepStrictEqual(env, { ...KEPT, ZGW_TEST_SEED: "3" });
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = ["export function withoutProductionInstall", "export function cleanTestProcess"].map((anchor) => ({ file: FILE, anchor }));

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, FILE)) as Modules;
