import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as LaunchdModule from "../../src/cli/launchd.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as portFollow from "./port-follow.guards.ts";
import * as windowsServices from "./windows-services.guards.ts";
import { APP_PORT } from "./cli-access.guards.ts";
import { BRIDGE_PLIST, checked, context, fakeSystem, GATEWAY_PLIST, legacyPlist, QA_ENV } from "./cli-launchd.guards.ts";

// Plan web-onboarding-login todo 17: after the web turned the app port on, the app-port keys are in config.env and so in every
// service environment. The restarter job brings the bridge plist up to date without reloading the bridge, so a later
// `zigmini start` finds it unchanged and keeps the bridge (and its OMO work) running. A refusal to restart names the plist with ~.
// The guards take the module as a parameter so the mutation run can execute them against a mutated copy of src/.

export interface Modules { readonly launchd: typeof LaunchdModule }

const BRIDGE = "com.zigmini.qa-9.bridge";
const GATEWAY = "com.zigmini.qa-9.gateway";
const CONFIG = "/z/config.env";
const APP_KEYS = `ZGW_LAN_PORT=${APP_PORT}\nZGW_LAN_HOST=0.0.0.0\n`;
/** The restarter job runs with the gateway's service environment, which now holds the app-port keys. */
const JOB_ENV = { ...QA_ENV, ZGW_LAN_PORT: String(APP_PORT), ZGW_LAN_HOST: "0.0.0.0" };

/** An install started by `zigmini start` with `config` in config.env; both agents run. */
async function started(launchd: Modules["launchd"], config: string | null) {
	const fake = fakeSystem({ files: config === null ? {} : { [CONFIG]: config } });
	strictEqual(await launchd.startCommand(fake.deps, context()), 0, fake.stderr);
	ok(fake.loaded.get(BRIDGE) != null && fake.loaded.get(GATEWAY) != null);
	fake.calls.length = 0;
	fake.writes.length = 0;
	return fake;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "after the web access change the restarter writes the bridge plist without reloading it, and a later start keeps the bridge", run: async ({ launchd }) => {
		const fake = await started(launchd, "# kept\n");
		const bridgePid = fake.loaded.get(BRIDGE);
		fake.files.set(CONFIG, `# kept\n${APP_KEYS}`);
		strictEqual(await launchd.restartGatewayJob(fake.deps, context(JOB_ENV)), 0, fake.stderr);
		deepStrictEqual(fake.writes, [GATEWAY_PLIST, BRIDGE_PLIST]);
		deepStrictEqual(fake.calls.filter((call) => call.includes(BRIDGE)), []);
		const plist = fake.files.get(BRIDGE_PLIST)!;
		ok(plist.includes(`<key>ZGW_LAN_PORT</key>\n\t\t<string>${APP_PORT}</string>`) && plist.includes("<key>ZGW_LAN_HOST</key>\n\t\t<string>0.0.0.0</string>"), plist);
		fake.calls.length = 0;
		fake.writes.length = 0;
		strictEqual(await launchd.startCommand(fake.deps, context()), 0, fake.stderr);
		deepStrictEqual(fake.calls, [...checked("bridge", "gateway"), `print gui/501/${BRIDGE}`, `kickstart gui/501/${BRIDGE}`, `print gui/501/${GATEWAY}`, `kickstart gui/501/${GATEWAY}`]);
		deepStrictEqual([fake.writes, fake.loaded.get(BRIDGE)], [[], bridgePid]);
	} },
	{ name: "a bridge plist that is missing, already current, or differs in more than the app-port keys is left for start", run: async ({ launchd }) => {
		// Differs in another key too (config.env lost OLD_KEY): only `zigmini start` may reload the bridge with it.
		const stale = await started(launchd, "OLD_KEY=1\n");
		const before = stale.files.get(BRIDGE_PLIST);
		stale.files.set(CONFIG, APP_KEYS);
		strictEqual(await launchd.restartGatewayJob(stale.deps, context(JOB_ENV)), 0, stale.stderr);
		deepStrictEqual([stale.writes, stale.files.get(BRIDGE_PLIST)], [[GATEWAY_PLIST], before]);
		stale.calls.length = 0;
		strictEqual(await launchd.startCommand(stale.deps, context()), 0, stale.stderr);
		deepStrictEqual(stale.calls.slice(0, 5), [...checked("bridge", "gateway"), `print gui/501/${BRIDGE}`, `bootout gui/501/${BRIDGE}`, `bootstrap gui/501 ${BRIDGE_PLIST}`]);
		// Already current: the app-port keys were there when start wrote it.
		const current = await started(launchd, APP_KEYS);
		strictEqual(await launchd.restartGatewayJob(current.deps, context(JOB_ENV)), 0, current.stderr);
		deepStrictEqual(current.writes, [GATEWAY_PLIST]);
		// No bridge plist: nothing is created; start registers the bridge later.
		const missing = await started(launchd, null);
		missing.files.delete(BRIDGE_PLIST);
		missing.files.set(CONFIG, APP_KEYS);
		strictEqual(await launchd.restartGatewayJob(missing.deps, context(JOB_ENV)), 0, missing.stderr);
		deepStrictEqual([missing.writes, missing.files.has(BRIDGE_PLIST)], [[GATEWAY_PLIST], false]);
	} },
	{ name: "a refused restarter job exits 1 and writes no plist; a failed gateway bootstrap exits 1 with the bridge plist already current", run: async ({ launchd }) => {
		const broken = await started(launchd, null);
		broken.files.set(CONFIG, "not a line\n");
		strictEqual(await launchd.restartGatewayJob(broken.deps, context(JOB_ENV)), 1);
		deepStrictEqual([broken.writes, broken.calls], [[], []]);
		const foreign = await started(launchd, null);
		const bridge = foreign.files.get(BRIDGE_PLIST);
		foreign.files.set(GATEWAY_PLIST, legacyPlist("/repo"));
		foreign.files.set(CONFIG, APP_KEYS);
		strictEqual(await launchd.restartGatewayJob(foreign.deps, context(JOB_ENV)), 1);
		deepStrictEqual([foreign.writes, foreign.files.get(BRIDGE_PLIST)], [[], bridge]);
		const elsewhere = await started(launchd, null);
		elsewhere.registered.set(GATEWAY, "/other-home/gateway.plist");
		elsewhere.files.set(CONFIG, APP_KEYS);
		strictEqual(await launchd.restartGatewayJob(elsewhere.deps, context(JOB_ENV)), 1);
		deepStrictEqual([elsewhere.writes, elsewhere.calls], [[], checked("gateway")]);
		const failing = await started(launchd, null);
		failing.files.set(CONFIG, APP_KEYS);
		const deps = { ...failing.deps, launchctl: (args: readonly string[]) => args[0] === "bootstrap" ? { code: 5, stdout: "", stderr: "Bootstrap failed: 5: Input/output error" } : failing.deps.launchctl(args), sleep: async () => {} };
		strictEqual(await launchd.restartGatewayJob(deps, context(JOB_ENV)), 1);
		deepStrictEqual(failing.writes, [GATEWAY_PLIST, BRIDGE_PLIST]);
		ok(failing.stderr.includes(GATEWAY), failing.stderr);
	} },
	{ name: "a gateway restart that cannot start names the plist with ~, never the home folder", run: async ({ launchd }) => {
		const none = fakeSystem();
		const error = await launchd.launchGatewayRestart(none.deps, context());
		ok(error !== null && error.includes(`(~/Library/LaunchAgents/${GATEWAY}.plist)`), String(error));
		ok(!error.includes("/u/"), error);
		const restarter = join("/u/Library/LaunchAgents", "com.zigmini.qa-9.restarter.plist");
		const taken = fakeSystem({ files: { [GATEWAY_PLIST]: (await started(launchd, null)).files.get(GATEWAY_PLIST)!,
			[restarter]: "<plist><key>ProgramArguments</key><array><string>/bin/bash</string><string>/repo/start.sh</string></array></plist>" } });
		const refused = await launchd.launchGatewayRestart(taken.deps, context());
		ok(refused !== null && refused.includes("(~/Library/LaunchAgents/com.zigmini.qa-9.restarter.plist)"), String(refused));
		ok(!refused.includes("/u/"), refused);
	} },
	...borrowed(windowsServices, ({ launchd }: Modules) => ({ launchd }),
		"the-restarter-restarts-the-gateway-alone-with-the-settings-read-again",
		"the-jobs-run-once-beside-the-services-and-never-bring-a-supervisor-up"),
	...borrowed(portFollow, ({ launchd }: Modules) => ({ launchd }),
		"842 without a slot record the gateway alone stays with the bridge that runs, and restart bridge takes it along"),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/launchd.ts", anchor: "function syncBridgePlist(" },
	{ file: "src/cli/launchd.ts", anchor: "export async function restartGatewayJob(" },
	{ file: "src/cli/launchd.ts", anchor: "export async function launchGatewayRestart(" },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	launchd: await import(join(src, "cli", "launchd.ts")) as Modules["launchd"],
});
