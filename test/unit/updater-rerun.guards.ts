import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as LaunchdModule from "../../src/cli/launchd.ts";
import type * as WatchModule from "../../src/cli/service-watch.ts";
import type * as CliModule from "../../src/update/cli.ts";
import type * as StateModule from "../../src/update/state.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { BRIDGE_PLIST, context, fakeSystem, GATEWAY_PLIST, LAUNCH_AGENTS, QA_ENV } from "./cli-launchd.guards.ts";
import { load as loadServices, sent, world } from "./windows-services.guards.ts";

// Bug 706: the update helper's plist stays in LaunchAgents with RunAtLoad, so launchd runs the helper again at every login.
// Each guard replays logins against one install in a temp folder. launchctl is the in-memory fake of cli-launchd.guards.ts,
// `bun` is a shell script that only writes down its arguments and the version it "installed", and the gateway is a local
// server that answers with that version. The guards take the modules as parameters so the mutation run can use a mutated src/.

export interface Modules { readonly cli: typeof CliModule; readonly launchd: typeof LaunchdModule; readonly state: typeof StateModule; readonly watch: typeof WatchModule }

const FROM = "1.0.0";
const TO = "1.0.1";
const GATEWAY = "com.zigmini.qa-9.gateway";
const BRIDGE = "com.zigmini.qa-9.bridge";
const UPDATER = "com.zigmini.qa-9.updater";
const UPDATER_PLIST = `${LAUNCH_AGENTS}/${UPDATER}.plist`;
const RESTARTS = [`kickstart -k gui/501/${BRIDGE}`, `kickstart -k gui/501/${GATEWAY}`];

/** The registration an already released version left behind: nothing in it says that its update is over. */
const oldPlist = (bun: string, root: string) => `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>${UPDATER}</string>
	<key>ProgramArguments</key>
	<array>
		<string>${bun}</string>
		<string>${root}/src/cli/main.ts</string>
		<string>_update-helper</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
</dict>
</plist>
`;

interface Install {
	readonly home: string;
	/** Where the stand-in gateway answers. */
	readonly port: number;
	readonly fake: ReturnType<typeof fakeSystem>;
	/** One start of the helper job, as launchd does it for an update request and at every login. */
	readonly run: (platform?: string, windows?: LaunchdModule.LaunchdDeps["windows"]) => Promise<number>;
	/** One look of the service watch, which launchd starts every minute. */
	readonly watch: () => Promise<number>;
	/** The `bun` commands since the last call. */
	readonly bunCalls: () => string[];
	/** The service restarts since the last call. */
	readonly restarts: () => string[];
	/** Every file of the install, the package included. */
	readonly files: () => Record<string, string>;
	readonly request: (id: string) => void;
	readonly failInstall: () => void;
}

async function withInstall(m: Modules, body: (install: Install) => Promise<void>): Promise<void> {
	const base = mkdtempSync(join(tmpdir(), "zgw-updater-rerun-"));
	const home = join(base, "home");
	const root = join(home, "pkg");
	const calls = join(base, "bun-calls");
	const broken = join(base, "install-broken");
	const bun = join(base, "bun");
	mkdirSync(root, { recursive: true });
	writeFileSync(join(home, "language"), "ko\n");
	writeFileSync(join(root, "package.json"), JSON.stringify({ version: FROM }));
	writeFileSync(calls, "");
	writeFileSync(bun, `#!/bin/sh
echo "$*" >> '${calls}'
case "$1 $3" in
	"pm --filename") echo packed > "$4" ;;
	*.tgz) echo '{"version":"${FROM}"}' > '${root}/package.json' ;;
	*) [ ! -e '${broken}' ] && echo '{"version":"${TO}"}' > '${root}/package.json' ;;
esac
`, { mode: 0o755 });
	const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () =>
		Response.json({ omo: "ready", current: (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string }).version }) });
	try {
		const ctx = { ...context({ ...QA_ENV, ZIGMINI_HOME: home, ZGW_PORT: String(server.port) }, root), bunPath: bun };
		const fake = fakeSystem({ files: { [UPDATER_PLIST]: oldPlist(bun, root), [GATEWAY_PLIST]: m.launchd.plistXml(m.launchd.agentSpec(ctx, "gateway", {})),
			[BRIDGE_PLIST]: m.launchd.plistXml(m.launchd.agentSpec(ctx, "bridge", {})) }, loaded: { [GATEWAY]: 7, [BRIDGE]: 8 } });
		const readText = (path: string) => !path.startsWith(home) ? fake.deps.readText(path) : existsSync(path) ? readFileSync(path, "utf8") : null;
		strictEqual(m.launchd.ownership(fake.deps.readAgent(UPDATER_PLIST), ctx, "updater"), "ours");
		await body({
			home, port: server.port!, fake,
			run: (platform, windows) => m.cli.helperCommand({ ...fake.deps, windows }, ctx, platform),
			watch: () => m.watch.watchServices({ ...fake.deps, readText }, ctx),
			bunCalls: () => {
				const lines = readFileSync(calls, "utf8").split("\n").filter(Boolean);
				writeFileSync(calls, "");
				return lines;
			},
			restarts: () => fake.calls.splice(0).filter((call) => !call.startsWith("print ")),
			files: () => Object.fromEntries(readdirSync(home, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
				.map((entry) => join(entry.parentPath, entry.name)).sort().map((path) => [path, readFileSync(path, "utf8")])),
			request: (id) => m.state.writeJson(join(home, "update", "request.json"), { id, from: FROM, to: TO, source: `zigmini@${TO}`, noticeChanged: false,
				engineChanged: false, backup: join(home, "backup.sqlite"), origin: "cli", requestedAt: "2026-11-04T01:42:24.000Z" }),
			failInstall: () => writeFileSync(broken, ""),
		});
	} finally {
		await server.stop(true);
		rmSync(base, { recursive: true, force: true });
	}
}

const pack = (install: Install) => `pm pack --filename ${join(install.home, "update", `prev-${FROM}.tgz`)} --ignore-scripts --quiet`;

/** The next login must leave the install, the services and the registrations exactly as they are, and end without an error. */
async function expectQuietLogin(install: Install): Promise<void> {
	const files = install.files();
	const registered = [...install.fake.files];
	const said = install.fake.stdout.length;
	strictEqual(await install.run(), 0);
	deepStrictEqual([install.bunCalls(), install.fake.calls.splice(0)], [[], []]);
	deepStrictEqual(install.files(), files);
	deepStrictEqual([...install.fake.files], registered);
	ok(install.fake.stdout.slice(said).includes(TO), "updater.log says which update was already over");
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "an update that finished is not installed again at the next logins", run: (m) => withInstall(m, async (install) => {
		install.request("u1");
		strictEqual(await install.run(), 0, install.fake.stderr);
		deepStrictEqual([install.bunCalls(), install.restarts()], [[pack(install), `add -g zigmini@${TO}`], RESTARTS]);
		strictEqual(m.state.readState(install.home)?.result?.ok, true);
		await expectQuietLogin(install);
		await expectQuietLogin(install);
	}) },
	{ name: "an update that failed and was rolled back is over too: the next login does not try it again", run: (m) => withInstall(m, async (install) => {
		install.failInstall();
		install.request("u1");
		strictEqual(await install.run(), 1);
		const result = m.state.readState(install.home)?.result;
		deepStrictEqual([result?.ok, result?.rolledBack], [false, true]);
		strictEqual(install.bunCalls().length, 3, "pack, the failed install, the previous version again");
		await expectQuietLogin(install);
	}) },
	{ name: "an update cut off before its result (power loss) runs again at the next login, as before", run: async (m) => {
		for (const phase of ["queued", "install", "restart", "rollback"] as const) {
			await withInstall(m, async (install) => {
				install.request("u1");
				m.state.writeState(install.home, { id: "u1", from: FROM, to: TO, phase, at: "2026-11-04T01:42:26.000Z", result: null });
				strictEqual(await install.run(), 0, install.fake.stderr);
				deepStrictEqual([install.bunCalls(), install.restarts()], [[pack(install), `add -g zigmini@${TO}`], RESTARTS], phase);
				strictEqual(m.state.readState(install.home)?.result?.ok, true);
			});
		}
	} },
	{ name: "a new request for the same version runs, even when only the last update's result is on disk", run: (m) => withInstall(m, async (install) => {
		install.request("u1");
		await install.run();
		install.bunCalls();
		install.restarts();
		// The gateway writes request.json first and the queued state after it; a stop in between leaves the old result.
		install.request("u2");
		strictEqual(await install.run(), 0, install.fake.stderr);
		deepStrictEqual([install.bunCalls(), install.restarts()], [[pack(install), `add -g zigmini@${TO}`], RESTARTS]);
		strictEqual(m.state.readState(install.home)?.id, "u2");
		await expectQuietLogin(install);
	}) },
	{ name: "the service watch brings a lost gateway back although the helper of a finished update has just started at login", run: (m) => withInstall(m, async (install) => {
		install.request("u1");
		await install.run();
		install.bunCalls();
		install.restarts();
		install.fake.loaded.set(UPDATER, 55);
		install.fake.loaded.delete(GATEWAY);
		strictEqual(await install.watch(), 0);
		deepStrictEqual(install.restarts(), [`bootstrap gui/501 ${GATEWAY_PLIST}`]);
		await expectQuietLogin(install);
		strictEqual(await install.watch(), 0);
		deepStrictEqual(install.restarts(), [], "the helper left nothing to repair");
	}) },
	{ name: "on Windows a finished update puts the new version's supervisor in place, and says so when it doesn't come up", run: async (m) => {
		const modules = await loadServices(join(import.meta.dir, "../../src"));
		for (const comesUp of [true, false]) {
			await withInstall(m, async (install) => {
				const pc = world(modules, { up: true, comesUp, config: `ZGW_PORT=${install.port}\n` });
				install.request("u1");
				strictEqual(await install.run("win32", pc.deps.windows), 0, install.fake.stderr);
				deepStrictEqual([sent(pc), install.restarts()], [["restart bridge", "restart gateway"], []], "the supervisor restarts the services, not launchctl");
				const result = m.state.readState(install.home)?.result;
				deepStrictEqual([pc.launched, result?.ok, result?.supervisorError?.includes("supervisor.log")], [[["--take-over"]], true, comesUp ? undefined : true]);
				strictEqual(install.fake.stdout, `${result?.message}\n`);
			});
		}
	} },
	{ name: "without a readable request the helper changes nothing and answers a usage error", run: (m) => withInstall(m, async (install) => {
		strictEqual(await install.run(), 2);
		mkdirSync(join(install.home, "update"));
		writeFileSync(join(install.home, "update", "request.json"), "{");
		strictEqual(await install.run(), 2);
		ok(install.fake.stderr.includes(join(install.home, "update", "request.json")), install.fake.stderr);
		deepStrictEqual([install.bunCalls(), install.fake.calls, install.fake.stdout], [[], [], ""]);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/update/cli.ts", anchor: "export async function helperCommand(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	cli: await import(join(src, "update/cli.ts")) as Modules["cli"],
	launchd: await import(join(src, "cli/launchd.ts")) as Modules["launchd"],
	state: await import(join(src, "update/state.ts")) as Modules["state"],
	watch: await import(join(src, "cli/service-watch.ts")) as Modules["watch"],
});
