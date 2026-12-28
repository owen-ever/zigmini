import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as AccessModule from "../../src/cli/access.ts";
import type * as LaunchdModule from "../../src/cli/launchd.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsPhone from "./windows-phone.guards.ts";
import * as windowsServices from "./windows-services.guards.ts";
import { APP_PORT, network, TS_RUNNING, WEB_PORT } from "./cli-access.guards.ts";
import { BRIDGE_PLIST, checked, context, EXPECTED_GATEWAY_PLIST, fakeSystem, GATEWAY_PLIST, LAUNCH_AGENTS, legacyPlist, PKG, QA_ENV } from "./cli-launchd.guards.ts";

// Plan web-onboarding-login todo 12: the Mac web turns the app port on. POST /api/access while the port is off writes the
// app-port keys into config.env, saves the choice, answers 202 and restarts only the gateway through a one-shot launchd
// job. The guards take the modules as parameters so the mutation run can execute them against a mutated copy of src/.
// Homes are temp folders; launchctl and the plist files are the in-memory fake of cli-launchd.guards.ts.

export interface Modules { readonly access: typeof AccessModule; readonly launchd: typeof LaunchdModule }

const HOME_LAN = network("en0", [{ address: "192.168.0.5", family: "IPv4", internal: false, netmask: "255.255.255.0", mac: "xx:xx:xx:xx:xx:xx", cidr: null }]);
const CONFIGURED = 18555;
const RESTARTER_PLIST = `${LAUNCH_AGENTS}/com.zigmini.qa-9.restarter.plist`;

async function withHome(body: (home: string) => Promise<void> | void): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-access-restart-"));
	try {
		await body(home);
	} finally {
		chmodSync(home, 0o700);
		rmSync(home, { recursive: true, force: true });
	}
}

function offDeps(home: string, over: Partial<AccessModule.AccessApiDeps> = {}) {
	const restarts: string[] = [];
	const pings: string[] = [];
	const deps: AccessModule.AccessApiDeps = {
		home, webPort: WEB_PORT, appPort: 0, defaultAppPort: APP_PORT, network: HOME_LAN, tailscale: () => ({ code: 0, stdout: TS_RUNNING }),
		ping: async (url) => { pings.push(url); return { ok: false, detail: "the app port is still off" }; },
		tlsPort: (appPort) => appPort + 1, openPorts: () => null,
		restart: async () => { restarts.push("restart"); return null; },
		...over,
	};
	return { deps, restarts, pings };
}

async function post(access: Modules["access"], deps: AccessModule.AccessApiDeps, body: unknown, headers: Record<string, string> = {}) {
	const response = await access.handleAccessApi(new Request(`http://127.0.0.1:${WEB_PORT}/api/access`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }), deps);
	return { status: response.status, json: await response.json() as Record<string, unknown> };
}

const config = (home: string) => join(home, "config.env");
const read = (path: string) => readFileSync(path, "utf8");

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the app port to turn on is the configured one when it is a port, else the install default", run: ({ access }) => {
		for (const port of [1, CONFIGURED, 65535]) strictEqual(access.appPortToOpen({ app: port }), port);
		for (const port of [0, 65536, Number.NaN, 18.5, -3]) strictEqual(access.appPortToOpen({ app: port }), 8701, String(port));
	} },
	{ name: "with the app port off a choice writes the app port into config.env, saves the address on that port, answers 202 and restarts once", run: ({ access }) => withHome(async (home) => {
		writeFileSync(config(home), "# kept\nZGW_OMO_PERMISSION_PRESET=full-access\n", { mode: 0o644 });
		const run = offDeps(home);
		const lan = await post(access, run.deps, { choice: "lan" });
		deepStrictEqual(lan, { status: 202, json: { access: { choice: "lan", url: `https://192.168.0.5:${APP_PORT + 1}` }, restarting: true, problem: null } });
		deepStrictEqual(run.restarts, ["restart"]);
		strictEqual(read(config(home)), `# kept\nZGW_OMO_PERMISSION_PRESET=full-access\nZGW_LAN_PORT=${APP_PORT}\nZGW_LAN_HOST=0.0.0.0\n`);
		strictEqual(statSync(config(home)).mode & 0o777, 0o600);
		strictEqual(read(join(home, "access.json")), `{"choice":"lan","url":"http://192.168.0.5:${APP_PORT}"}\n`);
		// GET still reports the port this gateway listens on (off), so the web waits for the restarted gateway.
		const shown = await access.handleAccessApi(new Request(`http://127.0.0.1:${WEB_PORT}/api/access`), run.deps);
		deepStrictEqual(await shown.json(), { access: { choice: "lan", url: `https://192.168.0.5:${APP_PORT + 1}` }, invalid: false, appPort: 0, problem: null });
	}) },
	{ name: "the address uses the port config.env already names, and a domain is saved without a ping while the port is off", run: ({ access, launchd }) => withHome(async (home) => {
		writeFileSync(config(home), `ZGW_LAN_PORT=${CONFIGURED}\n`);
		// As src/main.ts asks for it: the file may be newer than the environment this gateway started with.
		const run = offDeps(home, { defaultAppPort: access.appPortToOpen(launchd.systemContext({ HOME: home, ZIGMINI_HOME: home, ZGW_LAN_PORT: String(APP_PORT) }).paths.ports) });
		deepStrictEqual(await post(access, run.deps, { choice: "tailscale" }), { status: 202, json: { access: { choice: "tailscale", url: `http://mac.tail1234.ts.net:${CONFIGURED}` }, restarting: true, problem: null } });
		strictEqual(read(config(home)), `ZGW_LAN_PORT=${CONFIGURED}\nZGW_LAN_HOST=0.0.0.0\n`);
		deepStrictEqual(await post(access, run.deps, { choice: "domain", domain: "https://gw.example.com" }), { status: 202, json: { access: { choice: "domain", url: "https://gw.example.com" }, restarting: true, problem: null } });
		deepStrictEqual([run.pings, run.restarts], [[], ["restart", "restart"]]);
		strictEqual(read(join(home, "access.json")), '{"choice":"domain","url":"https://gw.example.com"}\n');
	}) },
	{ name: "GET looks at the ports of the open app port, also of port 1, and at those a choice would open while it is off", run: ({ access }) => withHome(async (home) => {
		const looked: number[] = [];
		const none = { platform: "darwin", systemRoot: "", askFile: join(home, "no-ask"), open: () => null, alive: () => false, sleep: async () => {}, run: async () => ({ code: 1, stdout: "" }) };
		const firewall = { deps: none, held: () => false, appPortOpen: () => true, ports: (_saved: unknown, port: number) => { looked.push(port); return []; } };
		for (const appPort of [1, 0]) await access.handleAccessApi(new Request(`http://127.0.0.1:${WEB_PORT}/api/access`), offDeps(home, { appPort, firewall }).deps);
		deepStrictEqual(looked, [1, APP_PORT]);
	}) },
	{ name: "with the app port on a choice is saved with 200 (a domain only after its ping), config.env is not written and nothing restarts", run: ({ access }) => withHome(async (home) => {
		const run = offDeps(home, { appPort: APP_PORT, ping: async () => ({ ok: true }) });
		deepStrictEqual(await post(access, run.deps, { choice: "lan" }), { status: 200, json: { access: { choice: "lan", url: `https://192.168.0.5:${APP_PORT + 1}` }, problem: null } });
		strictEqual((await post(access, { ...run.deps, network: network(null) }, { choice: "lan" })).status, 422);
		const failing = offDeps(home, { appPort: APP_PORT });
		const refused = await post(access, failing.deps, { choice: "domain", domain: "https://gw.example.com" });
		deepStrictEqual([refused.status, refused.json.error, failing.pings], [502, "ping_failed", ["https://gw.example.com"]]);
		ok(String(refused.json.message).includes(`reverse_proxy 127.0.0.1:${APP_PORT}`));
		strictEqual(read(join(home, "access.json")), `{"choice":"lan","url":"http://192.168.0.5:${APP_PORT}"}\n`);
		deepStrictEqual(await post(access, run.deps, { choice: "domain", domain: "https://gw.example.com" }), { status: 200, json: { access: { choice: "domain", url: "https://gw.example.com" }, problem: null } });
		const lowest = offDeps(home, { appPort: 1 });
		deepStrictEqual(await post(access, lowest.deps, { choice: "lan" }), { status: 200, json: { access: { choice: "lan", url: "https://192.168.0.5:2" }, problem: null } });
		deepStrictEqual([run.restarts, failing.restarts, lowest.restarts, existsSync(config(home))], [[], [], [], false]);
	}) },
	{ name: "a refused request while the port is off writes nothing and restarts nothing", run: ({ access }) => withHome(async (home) => {
		const before = "ZGW_OMO_PERMISSION_PRESET=full-access\n";
		writeFileSync(config(home), before);
		const run = offDeps(home);
		for (const body of [{ choice: "wifi" }, {}, "not json"]) strictEqual((await post(access, run.deps, body)).status, 400, JSON.stringify(body));
		strictEqual((await post(access, { ...run.deps, network: network(null) }, { choice: "lan" })).status, 422);
		strictEqual((await post(access, run.deps, { choice: "domain", domain: "http://gw.example.com" })).status, 422);
		const foreign = await post(access, run.deps, { choice: "lan" }, { origin: "https://evil.example" });
		deepStrictEqual([foreign.status, foreign.json.error], [403, "forbidden_origin"]);
		for (const method of ["PUT", "DELETE"]) {
			const other = await access.handleAccessApi(new Request(`http://127.0.0.1:${WEB_PORT}/api/access`, { method, body: JSON.stringify({ choice: "lan" }) }), run.deps);
			strictEqual(other.status, 405, method);
		}
		writeFileSync(join(home, "access.json"), "{");
		const shown = await access.handleAccessApi(new Request(`http://127.0.0.1:${WEB_PORT}/api/access`), run.deps);
		deepStrictEqual(await shown.json(), { access: null, invalid: true, appPort: 0, problem: null });
		rmSync(join(home, "access.json"));
		deepStrictEqual([run.restarts, read(config(home)), existsSync(join(home, "access.json"))], [[], before, false]);
		writeFileSync(config(home), "not a line\n");
		const broken = await post(access, run.deps, { choice: "lan" });
		deepStrictEqual([broken.status, broken.json.error], [500, "config_env"]);
		ok(String(broken.json.message).includes("config.env 1"));
		deepStrictEqual([run.restarts, read(config(home)), existsSync(join(home, "access.json"))], [[], "not a line\n", false]);
	}) },
	{ name: "a restart that cannot start answers 500 with the reason and keeps the saved choice for the next start", run: ({ access }) => withHome(async (home) => {
		const run = offDeps(home, { restart: async () => "launchctl exit code 5" });
		const failed = await post(access, run.deps, { choice: "lan" });
		strictEqual(failed.status, 500);
		strictEqual(failed.json.error, "restart_failed");
		ok(String(failed.json.message).includes("launchctl exit code 5"), String(failed.json.message));
		strictEqual(read(config(home)), `ZGW_LAN_PORT=${APP_PORT}\nZGW_LAN_HOST=0.0.0.0\n`);
		ok(existsSync(join(home, "access.json")));
	}) },
	{ name: "the restarter job is a one-shot run of launchd.ts restart-gateway with the service environment and its own log", run: ({ launchd }) => {
		const spec = launchd.restarterSpec(context(), { ZGW_LAN_PORT: String(APP_PORT), ZGW_LAN_HOST: "0.0.0.0" });
		deepStrictEqual({ ...spec, env: undefined }, { label: "com.zigmini.qa-9.restarter", args: ["/b/bin/bun", `${PKG}/src/cli/launchd.ts`, "restart-gateway"],
			workingDirectory: "/z", env: undefined, log: "/z/logs/restarter.log", oneShot: true });
		deepStrictEqual([spec.env.ZGW_LAN_PORT, spec.env.ZGW_LAN_HOST, spec.env.ZIGMINI_LAUNCHD_PREFIX, spec.env.ZGW_PORT], [String(APP_PORT), "0.0.0.0", "com.zigmini.qa-9", "18180"]);
		ok(!launchd.plistXml(spec).includes("KeepAlive"));
		strictEqual(launchd.ownership({ kind: "present", args: spec.args }, context(), "restarter"), "ours");
		ok(launchd.OWNED_SERVICES.includes("restarter"));
	} },
	{ name: "the gateway starts the restarter only when its own plist belongs to this package; an old run is booted out first", run: async ({ launchd }) => {
		const files = { [GATEWAY_PLIST]: EXPECTED_GATEWAY_PLIST, "/z/config.env": `ZGW_LAN_PORT=${APP_PORT}\nZGW_LAN_HOST=0.0.0.0\n` };
		const fake = fakeSystem({ files, loaded: { "com.zigmini.qa-9.restarter": null, "com.zigmini.qa-9.gateway": 7, "com.zigmini.qa-9.bridge": 8 } });
		const made: string[] = [];
		strictEqual(await launchd.launchGatewayRestart({ ...fake.deps, mkdir: (path) => { made.push(path); } }, context()), null);
		deepStrictEqual(made, ["/z/logs", LAUNCH_AGENTS]);
		deepStrictEqual(fake.calls, [...checked("restarter"), "print gui/501/com.zigmini.qa-9.restarter", "bootout gui/501/com.zigmini.qa-9.restarter", `bootstrap gui/501 ${RESTARTER_PLIST}`]);
		deepStrictEqual(fake.writes, [RESTARTER_PLIST]);
		ok(fake.files.get(RESTARTER_PLIST)!.includes(`<key>ZGW_LAN_PORT</key>\n\t\t<string>${APP_PORT}</string>`));
		deepStrictEqual([fake.loaded.get("com.zigmini.qa-9.gateway"), fake.loaded.get("com.zigmini.qa-9.bridge")], [7, 8]);
		for (const gateway of [undefined, legacyPlist("/repo")]) {
			const refused = fakeSystem({ files: gateway === undefined ? {} : { [GATEWAY_PLIST]: gateway } });
			const error = await launchd.launchGatewayRestart(refused.deps, context());
			ok(error !== null && error.includes("~/Library/LaunchAgents/com.zigmini.qa-9.gateway.plist"), String(error));
			deepStrictEqual([refused.calls, refused.writes], [[], []]);
		}
		const first = fakeSystem({ files });
		strictEqual(await launchd.launchGatewayRestart(first.deps, context()), null);
		deepStrictEqual(first.calls, [...checked("restarter"), "print gui/501/com.zigmini.qa-9.restarter", `bootstrap gui/501 ${RESTARTER_PLIST}`]);
		// An unchanged restarter runs again; only the service watch, which launchd starts by itself, stays as it is.
		first.calls.length = 0;
		strictEqual(await launchd.launchGatewayRestart(first.deps, context()), null);
		deepStrictEqual(first.calls.slice(2), ["bootout gui/501/com.zigmini.qa-9.restarter", `bootstrap gui/501 ${RESTARTER_PLIST}`]);
		const held = fakeSystem({ files, loaded: { "com.zigmini.qa-9.restarter": null }, registeredFrom: { "com.zigmini.qa-9.restarter": "/other-home/restarter.plist" } });
		ok((await launchd.launchGatewayRestart(held.deps, context()))?.includes("/other-home/restarter.plist"));
		deepStrictEqual([held.calls, held.writes], [checked("restarter"), []]);
		const watch = "com.zigmini.qa-9.watch";
		const jobEnv = context({ ...QA_ENV, XPC_SERVICE_NAME: "com.zigmini.qa-9.gateway" });
		const watched = fakeSystem({ files, loaded: { "com.zigmini.qa-9.gateway": 7 } });
		for (const expected of [[`bootstrap gui/501 ${LAUNCH_AGENTS}/${watch}.plist`], []]) {
			watched.calls.length = 0;
			strictEqual(await launchd.ensureWatchAgent(watched.deps, jobEnv, 7), null);
			deepStrictEqual(watched.calls.filter((call) => !call.startsWith("print ")), expected);
		}
		const stuck = fakeSystem({ files, bootstrapFailures: 10 });
		strictEqual(await launchd.launchGatewayRestart(stuck.deps, context()), "Bootstrap failed: 5: Input/output error");
		const broken = fakeSystem({ files: { ...files, "/z/config.env": "not a line\n" } });
		const unreadable = await launchd.launchGatewayRestart(broken.deps, context());
		ok(unreadable !== null && unreadable.includes("config.env 1"), String(unreadable));
		deepStrictEqual([broken.calls, broken.writes], [[], []]);
		const taken = fakeSystem({ files: { [GATEWAY_PLIST]: EXPECTED_GATEWAY_PLIST, [RESTARTER_PLIST]: legacyPlist("/repo", "com.zigmini.qa-9.restarter") } });
		const error = await launchd.launchGatewayRestart(taken.deps, context());
		ok(error !== null && error.includes(launchd.LEGACY_REFUSAL) && error.includes("~/Library/LaunchAgents/com.zigmini.qa-9.restarter.plist"), String(error));
		deepStrictEqual([taken.calls, taken.writes], [[], []]);
	} },
	{ name: "an update helper that still has a process is not booted out by a new one", run: async ({ launchd }) => {
		const running = fakeSystem({ loaded: { "com.zigmini.qa-9.updater": 77 } });
		ok((await launchd.launchUpdater(running.deps, context(), "darwin"))?.includes("77"));
		deepStrictEqual([running.writes, running.calls.filter((call) => !call.startsWith("print "))], [[], []]);
		strictEqual(await launchd.launchUpdater(fakeSystem({ loaded: { "com.zigmini.qa-9.updater": null } }).deps, context(), "darwin"), null);
	} },
	{ name: "the restarter job rewrites the gateway plist with the app port first, then boots the gateway out and in, and leaves the bridge alone", run: async ({ launchd }) => {
		const env = { ...QA_ENV, ZGW_LAN_PORT: String(APP_PORT), ZGW_LAN_HOST: "0.0.0.0" };
		const files = { [GATEWAY_PLIST]: EXPECTED_GATEWAY_PLIST, [BRIDGE_PLIST]: "bridge plist", "/z/config.env": `ZGW_LAN_PORT=${APP_PORT}\nZGW_LAN_HOST=0.0.0.0\n` };
		const fake = fakeSystem({ files, loaded: { "com.zigmini.qa-9.gateway": 7, "com.zigmini.qa-9.bridge": 8 } });
		const order: string[] = [];
		const deps = { ...fake.deps, writeText: (path: string, text: string) => { order.push(`write ${path}`); fake.deps.writeText(path, text); },
			launchctl: (args: readonly string[]) => { if (args[0] !== "print") order.push(args.join(" ")); return fake.deps.launchctl(args); } };
		strictEqual(await launchd.restartGatewayJob(deps, context(env)), 0, fake.stderr);
		deepStrictEqual(order, [`write ${GATEWAY_PLIST}`, "bootout gui/501/com.zigmini.qa-9.gateway", `bootstrap gui/501 ${GATEWAY_PLIST}`]);
		const plist = fake.files.get(GATEWAY_PLIST)!;
		ok(plist.includes(`<key>ZGW_LAN_PORT</key>\n\t\t<string>${APP_PORT}</string>`) && plist.includes("<key>ZGW_LAN_HOST</key>\n\t\t<string>0.0.0.0</string>"), plist);
		ok(plist.includes("<key>KeepAlive</key>"));
		deepStrictEqual([fake.loaded.get("com.zigmini.qa-9.bridge"), fake.files.get(BRIDGE_PLIST)], [8, "bridge plist"]);
		ok(fake.loaded.get("com.zigmini.qa-9.gateway") !== 7);
		ok(fake.stdout.includes("com.zigmini.qa-9.gateway"), fake.stdout);
		const stopped = fakeSystem({ files });
		strictEqual(await launchd.restartGatewayJob(stopped.deps, context(env)), 0);
		deepStrictEqual(stopped.calls, [...checked("gateway"), "print gui/501/com.zigmini.qa-9.gateway", `bootstrap gui/501 ${GATEWAY_PLIST}`]);
		const broken = fakeSystem({ files: { ...files, "/z/config.env": "not a line\n" }, loaded: { "com.zigmini.qa-9.gateway": 7 } });
		strictEqual(await launchd.restartGatewayJob(broken.deps, context(env)), 1);
		deepStrictEqual([broken.calls, broken.writes, broken.loaded.get("com.zigmini.qa-9.gateway")], [[], [], 7]);
		ok(broken.stderr.includes("config.env 1"), broken.stderr);
		const foreign = fakeSystem({ files: { [GATEWAY_PLIST]: legacyPlist("/repo") }, loaded: { "com.zigmini.qa-9.gateway": 7 } });
		strictEqual(await launchd.restartGatewayJob(foreign.deps, context(env)), 1);
		deepStrictEqual([foreign.writes, foreign.calls.filter((call) => !call.startsWith("print"))], [[], []]);
		const elsewhere = fakeSystem({ files, loaded: { "com.zigmini.qa-9.gateway": 7 }, registeredFrom: { "com.zigmini.qa-9.gateway": "/other-home/gateway.plist" } });
		strictEqual(await launchd.restartGatewayJob(elsewhere.deps, context(env)), 1);
		deepStrictEqual([elsewhere.writes, elsewhere.calls], [[], checked("gateway")]);
		const failing = fakeSystem({ files, loaded: { "com.zigmini.qa-9.gateway": 7 }, bootstrapFailures: 10 });
		strictEqual(await launchd.restartGatewayJob(failing.deps, context(env)), 1);
		ok(failing.stderr.includes("com.zigmini.qa-9.gateway"), failing.stderr);
	} },
	{ name: "bug 706: a finished restart takes the restarter's registration away, so the next login restarts nothing; a failed one keeps it", run: async ({ launchd }) => {
		const files = { [GATEWAY_PLIST]: EXPECTED_GATEWAY_PLIST, [RESTARTER_PLIST]: launchd.plistXml(launchd.restarterSpec(context(), {})) };
		const loaded = { "com.zigmini.qa-9.gateway": 7, "com.zigmini.qa-9.restarter": 9 };
		const done = fakeSystem({ files, loaded });
		strictEqual(await launchd.restartGatewayJob(done.deps, context()), 0, done.stderr);
		deepStrictEqual([done.removed, done.loaded.get("com.zigmini.qa-9.restarter")], [[RESTARTER_PLIST], 9], "only the file goes: the job is still running this code");
		strictEqual(launchd.registeredElsewhere(done.deps, context(), ["com.zigmini.qa-9.restarter"]), null, "launchd still names the path of the removed file, which is ours");
		strictEqual(await launchd.launchGatewayRestart(done.deps, context()), null);
		ok(done.files.has(RESTARTER_PLIST), "the next request registers it again");
		const failed = fakeSystem({ files, loaded, bootstrapFailures: 10 });
		strictEqual(await launchd.restartGatewayJob(failed.deps, context()), 1);
		const taken = fakeSystem({ files, loaded, registeredFrom: { "com.zigmini.qa-9.gateway": "/other-home/Library/LaunchAgents/com.zigmini.qa-9.gateway.plist" } });
		strictEqual(await launchd.restartGatewayJob(taken.deps, context()), 1);
		deepStrictEqual([failed.removed, taken.removed], [[], []]);
	} },
	...borrowed(windowsServices, ({ launchd }: Modules) => ({ launchd }),
		"the-restarter-restarts-the-gateway-alone-with-the-settings-read-again",
		"the-jobs-run-once-beside-the-services-and-never-bring-a-supervisor-up"),
	...borrowed(windowsPhone, ({ access }: Modules) => ({ access }),
		"while the firewall is off the web asks nobody, and a choice turns the app port on as on a Mac",
		"the web answers while the approval window is open, says what the answer led to, and asks again only on request",
		"a change of the method opens the port of the new one only after the firewall lets it through",
		"a network that Windows treats as public is named, and the app port still opens"),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/access.ts", anchor: "export function appPortToOpen(" },
	{ file: "src/cli/access.ts", anchor: "export async function handleAccessApi(" },
	{ file: "src/cli/launchd.ts", anchor: "export function restarterSpec(" },
	{ file: "src/cli/launchd.ts", anchor: "async function launchOneShot(" },
	{ file: "src/cli/launchd.ts", anchor: "export async function launchGatewayRestart(" },
	{ file: "src/cli/launchd.ts", anchor: "export async function restartGatewayJob(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	access: await import(join(src, "cli", "access.ts")) as Modules["access"],
	launchd: await import(join(src, "cli", "launchd.ts")) as Modules["launchd"],
});
