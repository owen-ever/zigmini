import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type * as IsolatedHomeModule from "../fixtures/isolated-home.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 255 (tests must not start a gateway or a bridge on the installed gateway's home). They take
// the module as a parameter so the mutation run can execute them against a mutated copy. The account home is a fake "/u".

export type Modules = typeof IsolatedHomeModule;

const USER = "/u";
const GATEWAY = ["bun", "src/main.ts"];
const refused = (m: Modules, command: readonly string[], env: Record<string, string | undefined>) =>
	throws(() => m.assertIsolatedChild(command, env, USER), /^Error: test_production_home: /, JSON.stringify(env));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-gateway-on-a-production-home-is-refused", run: (m) => {
		deepStrictEqual(m.productionHomes(USER), ["/u/.zigmini", "/u/.zigmini-gateway"]);
		refused(m, GATEWAY, {});
		refused(m, GATEWAY, { HOME: "" });
		refused(m, GATEWAY, { HOME: USER, ZIGMINI_HOME: "" });
		refused(m, GATEWAY, { HOME: "/tmp/t", ZIGMINI_HOME: "/u/.zigmini" });
		refused(m, GATEWAY, { HOME: "/tmp/t", ZIGMINI_HOME: "/u/.zigmini/sub" });
		refused(m, GATEWAY, { HOME: "/tmp/t", ZGW_HOME: "/u/.zigmini-gateway" });
	} },
	{ name: "a-gateway-on-a-temp-home-is-allowed", run: (m) => {
		for (const env of [{ ZIGMINI_HOME: "/tmp/z" }, { HOME: "/tmp/t" }, { ZIGMINI_HOME: "", ZGW_HOME: "/tmp/g" },
			{ ZIGMINI_HOME: "/u/.zigmini-other" }, { ZIGMINI_HOME: "/u" }]) {
			m.assertIsolatedChild(GATEWAY, env, USER);
		}
		strictEqual(m.childHome({}, USER), "/u/.zigmini");
		strictEqual(m.childHome({ HOME: "/tmp/t" }, USER), "/tmp/t/.zigmini");
		strictEqual(m.within("/u/.zigmini", "/u/.zigmini"), true);
		strictEqual(m.within("/u/.zigminix", "/u/.zigmini"), false);
	} },
	{ name: "only-gateway-and-bridge-entries-are-guarded", run: (m) => {
		strictEqual(m.guardedEntry(["bun", "/r/src/main.ts"]), "src/main.ts");
		strictEqual(m.guardedEntry(["bun", "/r/host/omo-bridge/bridge.ts"]), "host/omo-bridge/bridge.ts");
		strictEqual(m.guardedEntry(["/b/bun", "/r/test/fixtures/maintenance-gateway.ts"]), "test/fixtures/maintenance-gateway.ts");
		strictEqual(m.guardedEntry(["bun", "/r/src/cli/main.ts"]), null);
		strictEqual(m.guardedEntry(["bun", "xsrc/main.ts"]), null);
		strictEqual(m.guardedEntry([]), null);
		strictEqual(m.guardedEntry(["/usr/bin/tar", "-xzOf", "/t/p.tgz", "package/src/main.ts"]), null);
		strictEqual(m.guardedEntry(["src/main.ts"]), null);
		strictEqual(m.guardedEntry(["/b/bunx", "src/main.ts"]), null);
		m.assertIsolatedChild(["bun", "src/cli/main.ts", "--help"], {}, USER);
		refused(m, ["bun", "/r/host/omo-bridge/bridge.ts"], { HOME: USER });
	} },
	{ name: "the-spawn-wrapper-checks-both-call-forms-before-the-child-starts", run: (m) => {
		const calls: unknown[][] = [];
		const original = (...args: unknown[]) => { calls.push(args); return "child"; };
		const spawn = m.guardSpawn(original, USER, () => ({ HOME: USER }));
		throws(() => spawn(GATEWAY), /test_production_home/);
		throws(() => spawn({ cmd: GATEWAY }), /test_production_home/);
		throws(() => spawn(GATEWAY, { env: { HOME: "/tmp/t", ZIGMINI_HOME: "/u/.zigmini" } }), /test_production_home/);
		strictEqual(calls.length, 0);
		strictEqual(spawn(GATEWAY, { env: { ZIGMINI_HOME: "/tmp/z" } }), "child");
		strictEqual(spawn({ cmd: GATEWAY, env: { HOME: "/tmp/t" } }), "child");
		strictEqual(spawn(["true"]), "child");
		strictEqual(calls.length, 3);
		const inheritedTemp = m.guardSpawn(original, USER, () => ({ ZIGMINI_HOME: "/tmp/z" }));
		strictEqual(inheritedTemp(GATEWAY), "child");
	} },
	{ name: "a-child-without-env-gets-a-copy-of-the-current-environment", run: (m) => {
		// Bug 451: Bun's default child environment is the one the test process started with, not process.env.
		const calls: unknown[][] = [];
		const original = (...args: unknown[]) => { calls.push(args); return "child"; };
		const current: Record<string, string> = { HOME: "/tmp/t", NODE_COMPILE_CACHE: "/tmp/c" };
		const spawn = m.guardSpawn(original, USER, () => current);
		spawn(["true"]);
		spawn(["true"], { stdout: "pipe" });
		spawn({ cmd: ["true"], stdout: "pipe" });
		const explicit = { cmd: ["true"], env: { HOME: "/tmp/x" } };
		spawn(explicit);
		current.NODE_COMPILE_CACHE = "/tmp/changed";
		const env = { HOME: "/tmp/t", NODE_COMPILE_CACHE: "/tmp/c" };
		deepStrictEqual(calls, [[["true"], { env }], [["true"], { stdout: "pipe", env }], [{ cmd: ["true"], stdout: "pipe", env }], [explicit]]);
		strictEqual(calls[3]![0], explicit);
	} },
	{ name: "the-refusal-names-the-entry-and-writes-the-home-with-a-tilde", run: (m) => {
		try {
			m.assertIsolatedChild(GATEWAY, { HOME: USER }, USER);
			ok(false, "no refusal");
		} catch (error) {
			const text = String((error as Error).message);
			ok(text.startsWith("test_production_home: src/main.ts would run on ~/.zigmini; "), text);
			ok(!text.includes("/u/"), text);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/isolated-home.ts", anchor: "export function productionHomes" },
	{ file: "test/fixtures/isolated-home.ts", anchor: "export function within" },
	{ file: "test/fixtures/isolated-home.ts", anchor: "export function childHome" },
	{ file: "test/fixtures/isolated-home.ts", anchor: "export function guardedEntry" },
	{ file: "test/fixtures/isolated-home.ts", anchor: "export function assertIsolatedChild" },
	{ file: "test/fixtures/isolated-home.ts", anchor: "export function guardSpawn" },
];

/** Imports the module from a mutant tree (runMutant copies src/ and test/fixtures/isolated-home.ts into it). */
export const load = async (_src: string, root: string): Promise<Modules> =>
	await import(join(root, "test/fixtures/isolated-home.ts")) as Modules;
