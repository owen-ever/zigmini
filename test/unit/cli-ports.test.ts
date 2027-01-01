import { afterEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as launchd from "../../src/cli/launchd.ts";
import * as main from "../../src/cli/main.ts";
import { ROTATE_COMMAND, ROTATE_RUN_COMMAND } from "../../src/cli/rotate-main.ts";
import { runSetup, systemSetupDeps } from "../../src/cli/setup.ts";
import { systemHelperDeps } from "../../src/update/cli.ts";
import { type SystemHandoffOptions, systemHandoffDeps } from "../../src/update/handoff-system.ts";
import { HANDOFF_COMMAND } from "../../src/update/strategy.ts";
import { fakeSystem } from "./cli-launchd.guards.ts";

// Bug 838: the services take their port from config.env, so every command that asks the gateway must do the same. Here the port
// stands in config.env alone, while the terminal's environment names a port where another program listens. The real CLI runs in a
// child with a temporary home and a stand-in launchctl. The cases follow main.ts COMMANDS: a new command that asks the web port
// fails here until it has one.

const CLI = join(import.meta.dir, "../../src/cli/main.ts");
const LAUNCHCTL = "#!/bin/sh\n# launchd has no job of this prefix and takes every new one.\n[ \"$1\" = print ] && exit 113\nexit 0\n";

interface Listener { readonly port: number; readonly asked: string[]; readonly first: Promise<void>; readonly stop: () => Promise<void> }
interface Place { readonly root: string; readonly home: string; readonly env: Record<string, string>; readonly service: Listener; readonly decoy: Listener }

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

function listener(): Listener {
	const asked: string[] = [];
	let arrived: () => void = () => {};
	const first = new Promise<void>((resolve) => { arrived = resolve; });
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => {
		const { pathname } = new URL(req.url);
		asked.push(pathname);
		arrived();
		return pathname === "/api/health" ? Response.json({ ok: true, omo: "ready", voice: "off", busy: false }) : Response.json({ error: "not_here" }, { status: 404 });
	} });
	return { port: server.port!, asked, first, stop: () => server.stop(true) };
}

function place(): Place {
	const root = mkdtempSync(join(tmpdir(), "zgw-cli-ports-"));
	const [service, decoy] = [listener(), listener()];
	cleanups.push(() => rmSync(root, { recursive: true, force: true }), service.stop, decoy.stop);
	const [home, user, bin] = [join(root, "home"), join(root, "user"), join(root, "bin")];
	for (const dir of [home, user, bin]) mkdirSync(dir);
	writeFileSync(join(bin, "launchctl"), LAUNCHCTL);
	chmodSync(join(bin, "launchctl"), 0o755);
	writeFileSync(join(home, "config.env"), `ZGW_PORT=${service.port}\n`);
	return { root, home, service, decoy, env: {
		HOME: user, ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: "test.zigmini.ports", ZGW_PORT: String(decoy.port), LANG: "en_US.UTF-8", TMPDIR: tmpdir(),
		PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
		// The doctor looks up the newest engine; port 9 refuses at once.
		HTTPS_PROXY: "http://127.0.0.1:9",
	} };
}

/** Runs the command to its end, or with `until` only until that has happened. */
async function cli({ env }: Place, argv: readonly string[], until?: Promise<void>): Promise<void> {
	const child = Bun.spawn([process.execPath, CLI, ...argv], { env, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	if (until !== undefined) {
		await Promise.race([until, child.exited]);
		child.kill("SIGKILL");
	}
	await child.exited;
}

const command = (...argv: string[]) => (at: Place) => cli(at, argv);
/** The runner waits for an idle gateway, so its first question is the end of the case. */
const rotate = (...argv: string[]) => (at: Place) => cli(at, argv, at.service.first);

const CASES: Readonly<Record<string, (at: Place) => Promise<unknown>>> = {
	start: command("start"),
	restart: async (at) => {
		await cli(at, ["start"]);
		at.service.asked.length = 0;
		at.decoy.asked.length = 0;
		await cli(at, ["restart"]);
	},
	status: command("status"),
	doctor: command("doctor"),
	pair: command("pair"),
	update: command("update"),
	[ROTATE_COMMAND]: rotate(ROTATE_COMMAND, "--foreground"),
	[ROTATE_RUN_COMMAND]: rotate(ROTATE_RUN_COMMAND),
	scan: async (at) => {
		const [repo, list] = [join(at.root, "repo"), join(at.root, "list")];
		Bun.spawnSync(["git", "init", "-q", repo], { env: at.env });
		writeFileSync(list, "nothing-of-this-is-there\n");
		await cli({ ...at, env: { ...at.env, ZIGMINI_PRIVATE_STRINGS: list } }, ["scan", repo, "--scope", "tracked"]);
	},
	security: async (at) => {
		writeFileSync(join(at.root, "list"), "a-private-word\n");
		await cli(at, ["security", "import-baseline", "--dry-run", "--from", join(at.root, "list")]);
	},
	// The next three download, install or replace something in a full run, so only their question to the gateway runs.
	setup: async (at) => {
		const out: string[] = [];
		const code = await runSetup({ nonInteractive: true, acceptLicense: true, engineOnly: false }, { ...systemSetupDeps("0.0.0-test", at.env),
			platform: { platform: "darwin", arch: "arm64", bunVersion: Bun.version }, installEngine: async () => "engine", prompt: async () => null, out: (text) => { out.push(text); }, err: (text) => { out.push(text); },
			start: () => launchd.startCommand({ ...fakeSystem().deps, health: launchd.systemDeps().health }, launchd.systemContext(at.env), "darwin") });
		expect(code, out.join("")).toBe(0);
		expect(out.join("")).toContain(`127.0.0.1:${at.service.port}`);
		expect(out.join("")).not.toContain(String(at.decoy.port));
	},
	// The setup itself, which the command `setup` starts as a program of its own (src/cli/setup-window.ts).
	_setup: (at) => CASES["setup"]!(at),
	[launchd.UPDATER_COMMAND]: async (at) => await systemHelperDeps(launchd.systemDeps(), launchd.systemContext(at.env)).probe(),
	[HANDOFF_COMMAND]: async (at) => {
		mkdirSync(join(at.home, "secrets"));
		writeFileSync(join(at.home, "secrets", "omo-ws-token"), "stand-in\n");
		await systemHandoffDeps(launchd.systemDeps(), launchd.systemContext(at.env), {} as SystemHandoffOptions).gatewayReady();
	},
};

// The commands read plists with the real plutil, which only a Mac has.
for (const [name, ask] of Object.entries(CASES)) test.if(process.platform === "darwin")(`bug 838: ${name} asks the port of config.env, not the one of the terminal`, async () => {
	const at = place();
	await ask(at);
	expect(at.decoy.asked).toEqual([]);
	expect(at.service.asked).not.toEqual([]);
}, 30_000);

test("bug 838: the slot record that the first update of a Mac writes has the bridge port of config.env", () => {
	const at = place();
	mkdirSync(join(at.home, "secrets"));
	writeFileSync(join(at.home, "secrets", "omo-ws-token"), "stand-in\n");
	writeFileSync(join(at.home, "config.env"), "ZGW_OMO_PORT=18703\n");
	const ctx = launchd.systemContext({ ...at.env, ZGW_OMO_PORT: "18990" });
	expect(systemHandoffDeps(launchd.systemDeps(), ctx, {} as SystemHandoffOptions).legacyPort).toBe(18703);
});

test("bug 838: every command of the list that asks the web port has a case above", () => {
	expect(Object.keys(CASES).sort()).toEqual([...main.COMMANDS].filter(([, { webPort }]) => webPort).map(([name]) => name).sort());
});
