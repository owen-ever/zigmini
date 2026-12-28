import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LaunchdContext, LaunchdDeps } from "../../src/cli/launchd.ts";
import type { ServiceSpec } from "../../src/supervisor/core.ts";
import type * as Services from "../../src/supervisor/services.ts";
import type * as Slots from "../../src/runtime/slots.ts";
import type * as Cli from "../../src/update/cli.ts";
import type * as System from "../../src/update/handoff-system.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { BRIDGE_PLIST, fakeSystem, GATEWAY_PLIST, LAUNCH_AGENTS, PKG, QA_ENV } from "./cli-launchd.guards.ts";
import { load as loadServices, type Modules as ServiceModules, sent, world, type World } from "./windows-services.guards.ts";

// Bugs 841 and 842: a port that was edited in config.env. An update must ask the gateway on the port where it starts it, and the
// bridge must take its port from the file although run/runtime-slots.json has one saved. The home is a real temporary folder, because
// the commands read config.env and the slot record themselves; launchd and the Windows supervisor are the fakes of the other guards.
// Those guards borrow the checks here, so nothing at the top level may read their constants.

export interface Modules extends ServiceModules {
	readonly services: typeof Services;
	readonly slots: typeof Slots;
	readonly update: typeof Cli;
	readonly system: typeof System;
}

export const load = async (src: string): Promise<Modules> => ({
	...await loadServices(src),
	services: await import(join(src, "supervisor/services.ts")),
	slots: await import(join(src, "runtime/slots.ts")),
	update: await import(join(src, "update/cli.ts")),
	system: await import(join(src, "update/handoff-system.ts")),
});

const BRIDGE = "com.zigmini.qa-9.bridge";
const GATEWAY = "com.zigmini.qa-9.gateway";
const A: Slots.SlotRecord = { slot: "a", state: "active", port: 18990, version: "3.3.0-beta", snapshot: null, engine: null, since: "2026-12-28T00:00:00.000Z" };
const B: Slots.SlotRecord = { ...A, slot: "b", port: 18991 };

interface Home {
	readonly dir: string;
	readonly slotsFile: string;
	readonly config: (text: string) => void;
	readonly record: (...slots: readonly Slots.SlotRecord[]) => void;
	readonly ports: () => readonly (readonly [string, number])[];
	/** What a command, the update helper or the handoff works with when it starts now. */
	readonly context: (env?: Readonly<Record<string, string>>) => LaunchdContext;
}

async function withHome(m: Modules, body: (home: Home) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-port-follow-"));
	const slotsFile = join(dir, "run", "runtime-slots.json");
	const { ZGW_PORT: _web, ZGW_OMO_PORT: _bridge, ...rest } = QA_ENV;
	try {
		mkdirSync(join(dir, "secrets"));
		writeFileSync(join(dir, "secrets", "omo-ws-token"), "stand-in\n");
		await body({
			dir, slotsFile,
			config: (text) => writeFileSync(join(dir, "config.env"), text),
			record: (...slots) => m.slots.writeRegistry(slotsFile, { schema: 1, slots }),
			ports: () => m.slots.readRegistry(slotsFile)!.slots.map(({ slot, port }) => [slot, port] as const),
			context: (env = {}) => ({ ...m.launchd.systemContext({ ...rest, ...env, ZIGMINI_HOME: dir }), packageRoot: PKG, bunPath: "/b/bin/bun", uid: 501 }),
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** launchd in memory; config.env and the slot record are the files of the home. */
function mac(home: Home) {
	const fake = fakeSystem();
	const real = (path: string) => path.startsWith(`${home.dir}/`);
	const deps: LaunchdDeps = { ...fake.deps, readText: (path) => {
		if (!real(path)) return fake.deps.readText(path);
		try {
			return readFileSync(path, "utf8");
		} catch {
			return null;
		}
	} };
	const port = (plist: string, key: string) => new RegExp(`<key>${key}</key>\\s*<string>(\\d+)</string>`).exec(fake.files.get(plist) ?? "")?.[1];
	const clear = () => { fake.calls.length = 0; fake.writes.length = 0; };
	return { fake, deps, port, clear, pids: () => [fake.loaded.get(BRIDGE), fake.loaded.get(GATEWAY)], changes: () => fake.calls.filter((call) => !call.startsWith("print ")) };
}

const OPTIONS = { overlap: {}, cleanupDaemons: async () => {}, out: () => {}, log: () => {} } as unknown as System.SystemHandoffOptions;

/** A program on a free port that answers as a gateway, and the paths it was asked for. */
function listener() {
	const asked: string[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => {
		asked.push(new URL(req.url).pathname);
		return Response.json({ omo: "ready", current: "3.3.0-beta" });
	} });
	return { port: server.port!, asked, stop: () => server.stop(true) };
}

/** A PC whose supervisor runs the bridge of the slot record and the gateway, both as `zigmini start` saved them with `config`. */
async function pc(m: Modules, home: Home, config: string, record: Slots.SlotRecord = A) {
	home.config(config);
	home.record(record);
	const w = world(m, { up: true });
	const windows = await w.deps.windows!(w.ctx);
	const specs = (values: Readonly<Record<string, string>>, ctx: LaunchdContext) => m.services.firstServices(ctx, values, windows.base, new Date(0), "win32");
	const context = (env?: Readonly<Record<string, string>>) => ({ ...home.context(env), packageRoot: w.ctx.packageRoot, bunPath: w.ctx.bunPath });
	const name = record.slot === "b" ? "bridge-b" : "bridge";
	w.services = w.services.map((service) => service.name === "bridge" ? { ...service, name } : service);
	w.saved = specs(m.launchd.parseConfigEnv(config), context()).map((spec) => ({ spec, process: null, stopped: false, lastExit: null }));
	const saved = (service: string) => w.saved.find(({ spec }) => spec.name === service)!.spec;
	const deps: LaunchdDeps = { ...w.deps, readText: (path) => {
		try {
			return readFileSync(path, "utf8");
		} catch {
			return null;
		}
	}, windows: async (ctx) => ({ ...windows, saved: () => w.saved, services: (values) => specs(values, ctx), request: async (at, request) => {
		// The real supervisor saves the spec it was sent before it starts the service (src/supervisor/core.ts restart).
		if (request.action === "restart" && request.spec !== undefined) {
			const { spec } = request;
			w.saved = w.saved.map((entry) => entry.spec.name === spec.name ? { ...entry, spec } : entry);
		}
		return await windows.request(at, request);
	} }) };
	return { w, deps, context, saved, name };
}

const env = (spec: ServiceSpec) => [spec.env.ZGW_PORT, spec.env.ZGW_OMO_PORT];
const specOf = (w: World, service: string) => w.requests.flatMap((request) => request.action === "restart" && request.name === service ? [request.spec !== undefined] : []);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "841 an update starts the gateway on the port it then asks, and an update without an edit only kickstarts it", run: (m) => withHome(m, async (home) => {
		home.config("ZGW_PORT=18800\nZGW_OMO_PORT=18990\n");
		const { fake, deps, port, clear, changes } = mac(home);
		strictEqual(await m.launchd.startCommand(deps, home.context(), "darwin"), 0, fake.stderr);
		const before = fake.files.get(GATEWAY_PLIST);
		clear();
		// The environment of the handoff is the one the old gateway gave its helper; the file wins over it.
		const old = { ZGW_PORT: "18800", ZGW_OMO_PORT: "18990" };
		const same = m.system.systemHandoffDeps(deps, home.context(old), OPTIONS, "darwin");
		deepStrictEqual([await same.restartGateway(), changes(), fake.writes], [null, [`kickstart -k gui/501/${GATEWAY}`], []]);
		clear();
		home.config("ZGW_PORT=18810\nZGW_OMO_PORT=18990\n");
		const ctx = home.context(old);
		const edited = m.system.systemHandoffDeps(deps, ctx, OPTIONS, "darwin");
		strictEqual(await edited.restartGateway(), null);
		deepStrictEqual([port(GATEWAY_PLIST, "ZGW_PORT"), ctx.paths.ports.web], ["18810", 18810]);
		deepStrictEqual(changes(), [`bootout gui/501/${GATEWAY}`, `bootstrap gui/501 ${GATEWAY_PLIST}`]);
		// The way back: the helper boots the gateway out and in, and finds the registration of before the update.
		await edited.undoGateway();
		strictEqual(fake.files.get(GATEWAY_PLIST), before);
		clear();
		await same.undoGateway();
		deepStrictEqual([fake.files.get(GATEWAY_PLIST), fake.writes], [before, []]);
	}) },
	{ name: "841 the handoff names a config.env it cannot apply, before or at the restart, and leaves the gateway as it is", run: (m) => withHome(m, async (home) => {
		home.config("ZGW_PORT=18800\n");
		const { fake, deps, clear, changes } = mac(home);
		strictEqual(await m.launchd.startCommand(deps, home.context(), "darwin"), 0, fake.stderr);
		clear();
		home.config("ZGW_PORT=abc\n");
		ok(m.system.systemHandoffDeps(deps, home.context(), OPTIONS, "darwin").preflight(B)?.includes("ZGW_PORT"));
		home.config("ZGW_PORT=18810\nno equals sign\n");
		const broken = await m.system.systemHandoffDeps(deps, home.context(), OPTIONS, "darwin").restartGateway();
		ok(broken?.includes("2번째"), String(broken));
		deepStrictEqual([changes(), fake.writes], [[], []]);
		home.config("ZGW_PORT=18810\n");
		const failing = { ...deps, launchctl: (args: readonly string[]) => args[0] === "bootstrap" ? { code: 5, stdout: "", stderr: "" } : deps.launchctl(args) };
		const refused = m.system.systemHandoffDeps(failing, home.context(), OPTIONS, "darwin");
		ok((await refused.restartGateway())?.includes("5"));
	}) },
	{ name: "841 the helper asks the port the gateway is registered with, before, after and on the way back", run: (m) => withHome(m, async (home) => {
		const [first, second] = [listener(), listener()];
		try {
			home.config(`ZGW_PORT=${first.port}\n`);
			const { fake, deps } = mac(home);
			strictEqual(await m.launchd.startCommand(deps, home.context(), "darwin"), 0, fake.stderr);
			home.config(`ZGW_PORT=${second.port}\n`);
			const helper = m.update.systemHelperDeps(deps, home.context(), "darwin");
			strictEqual((await helper.probe())?.omo, "ready");
			deepStrictEqual([first.asked.includes("/api/health"), second.asked], [true, []]);
			first.asked.length = 0;
			const handoff = m.system.systemHandoffDeps(deps, home.context(), OPTIONS, "darwin");
			strictEqual(await handoff.restartGateway(), null);
			await helper.probe();
			deepStrictEqual([first.asked, second.asked.includes("/api/health")], [[], true]);
			second.asked.length = 0;
			await handoff.undoGateway();
			await helper.stop("gateway");
			strictEqual(await helper.start("gateway"), null);
			await helper.probe();
			deepStrictEqual([first.asked.includes("/api/health"), second.asked], [true, []]);
		} finally {
			await Promise.all([first.stop(), second.stop()]);
		}
	}) },
	{ name: "841 on Windows the update sends the edited settings, keeps the saved ones otherwise, and puts them back", run: (m) => withHome(m, async (home) => {
		const [first, second] = [listener(), listener()];
		try {
			const { w, deps, context, saved } = await pc(m, home, `ZGW_PORT=${first.port}\nZGW_OMO_PORT=18990\n`);
			const same = m.system.systemHandoffDeps(deps, context(), OPTIONS, "win32");
			strictEqual(await same.restartGateway(), null);
			deepStrictEqual([sent(w), specOf(w, "gateway")], [["restart gateway"], [false]]);
			home.config(`ZGW_PORT=${second.port}\nZGW_OMO_PORT=18990\n`);
			const helper = m.update.systemHelperDeps(deps, context(), "win32");
			await helper.probe();
			deepStrictEqual([first.asked.includes("/api/health"), second.asked], [true, []]);
			const edited = m.system.systemHandoffDeps(deps, context(), OPTIONS, "win32");
			strictEqual(await edited.restartGateway(), null);
			deepStrictEqual(env(saved("gateway")), [String(second.port), "18990"]);
			await helper.probe();
			ok(second.asked.includes("/api/health"));
			await edited.undoGateway();
			deepStrictEqual(env(saved("gateway")), [String(first.port), "18990"]);
			await same.undoGateway();
			deepStrictEqual(specOf(w, "gateway"), [false, true, true], "an update that changed nothing has nothing to put back");
		} finally {
			await Promise.all([first.stop(), second.stop()]);
		}
	}) },
	{ name: "842 restart and start move the saved bridge port to config.env and connect the gateway again", run: (m) => withHome(m, async (home) => {
		for (const [record, plist, moved] of [[A, BRIDGE_PLIST, 18703], [B, `${LAUNCH_AGENTS}/${BRIDGE}-b.plist`, 18704]] as const) for (const command of ["restart", "restart bridge", "start"]) {
			home.config("ZGW_OMO_PORT=18990\n");
			home.record(record);
			const { fake, deps, port, clear, changes } = mac(home);
			strictEqual(await m.launchd.startCommand(deps, home.context(), "darwin"), 0, fake.stderr);
			const gateway = fake.loaded.get(GATEWAY);
			home.config("ZGW_OMO_PORT=18703\n");
			clear();
			const run = command === "start" ? m.launchd.startCommand(deps, home.context(), "darwin") : m.launchd.restartCommand(deps, home.context(), command.split(" ")[1], "darwin");
			strictEqual(await run, 0, fake.stderr);
			deepStrictEqual([home.ports(), port(plist, "ZGW_OMO_PORT")], [[[record.slot, moved]], String(moved)], command);
			ok(fake.loaded.get(GATEWAY) !== gateway, `${command}: the gateway still has the old address of the bridge`);
			// Once more: nothing is left to move, so nothing is registered again.
			clear();
			strictEqual(await m.launchd.restartCommand(deps, home.context(), undefined, "darwin"), 0, fake.stderr);
			deepStrictEqual([changes().map((call) => call.split(" ")[0]), fake.writes], [["kickstart", "kickstart"], []]);
		}
	}) },
	{ name: "842 a gateway whose registration already has the new port is restarted all the same when the bridge moves", run: (m) => withHome(m, async (home) => {
		// 3.3.0 wrote the new port into the gateway's plist and left the bridge where it was.
		home.config("ZGW_OMO_PORT=18990\n");
		home.record(A);
		const { fake, deps, clear, changes } = mac(home);
		strictEqual(await m.launchd.startCommand(deps, home.context(), "darwin"), 0, fake.stderr);
		home.config("ZGW_OMO_PORT=18703\n");
		fake.files.set(GATEWAY_PLIST, fake.files.get(GATEWAY_PLIST)!.replace("<string>18990</string>", "<string>18703</string>"));
		clear();
		strictEqual(await m.launchd.startCommand(deps, home.context(), "darwin"), 0, fake.stderr);
		deepStrictEqual(changes(), [`bootout gui/501/${BRIDGE}`, `bootstrap gui/501 ${BRIDGE_PLIST}`, `kickstart -k gui/501/${GATEWAY}`]);
	}) },
	{ name: "842 the port stays, with the reason, while two bridges run, while ZGW_OMO_URL names another address, and when only the gateway restarts", run: (m) => withHome(m, async (home) => {
		const cases = [
			{ slots: [{ ...A, state: "draining" as const }, B], config: "ZGW_OMO_PORT=18703\n", target: undefined, says: "18703" },
			{ slots: [A], config: "ZGW_OMO_PORT=18703\nZGW_OMO_URL=ws://127.0.0.1:18990\n", target: undefined, says: "ZGW_OMO_URL" },
			{ slots: [A], config: "ZGW_OMO_PORT=18703\n", target: "gateway", says: "zigmini restart" },
		];
		for (const { slots, config, target, says } of cases) {
			home.config("ZGW_OMO_PORT=18990\n");
			home.record(...slots);
			const { fake, deps, port, pids } = mac(home);
			strictEqual(await m.launchd.startCommand(deps, home.context(), "darwin"), 0, fake.stderr);
			const said = fake.stdout.length;
			const [bridge] = pids();
			home.config(config);
			strictEqual(await m.launchd.restartCommand(deps, home.context(), target, "darwin"), 0, fake.stderr);
			deepStrictEqual(home.ports(), slots.map(({ slot, port }) => [slot, port]));
			const text = fake.stdout.slice(said);
			ok(text.includes("18990") && text.includes(says), text);
			// The gateway compares ZGW_OMO_URL with this port before it reads the slot record.
			strictEqual(port(GATEWAY_PLIST, "ZGW_OMO_PORT"), "18990");
			if (target === "gateway") strictEqual(pids()[0], bridge);
		}
	}) },
	{ name: "842 a port of the terminal alone moves nothing, and neither does a file without the line", run: (m) => withHome(m, async (home) => {
		home.config("# nothing here\n");
		home.record({ ...B, port: 18704 });
		const { fake, deps, port, clear, changes } = mac(home);
		strictEqual(await m.launchd.startCommand(deps, home.context(), "darwin"), 0, fake.stderr);
		clear();
		const said = fake.stdout.length;
		// The shell of an agent has the port of the slot it runs in.
		strictEqual(await m.launchd.restartCommand(deps, home.context({ ZGW_OMO_PORT: "18704", ZGW_RUNTIME_SLOT: "b" }), undefined, "darwin"), 0, fake.stderr);
		deepStrictEqual([home.ports(), port(GATEWAY_PLIST, "ZGW_OMO_PORT"), changes().map((call) => call.split(" ")[0])], [[["b", 18704]], "18703", ["kickstart", "kickstart"]]);
		ok(!fake.stdout.slice(said).includes("1870"), fake.stdout);
		// Started with a port of the terminal and never updated: the gateway alone stays with it, also from another terminal.
		rmSync(home.slotsFile);
		const never = mac(home);
		strictEqual(await m.launchd.startCommand(never.deps, home.context({ ZGW_OMO_PORT: "18642" }), "darwin"), 0, never.fake.stderr);
		const before = never.fake.stdout.length;
		strictEqual(await m.launchd.restartCommand(never.deps, home.context(), "gateway", "darwin"), 0, never.fake.stderr);
		deepStrictEqual([never.port(GATEWAY_PLIST, "ZGW_OMO_PORT"), never.port(BRIDGE_PLIST, "ZGW_OMO_PORT")], ["18642", "18642"]);
		ok(!never.fake.stdout.slice(before).includes("ZGW_OMO_PORT"), never.fake.stdout);
		strictEqual(await m.launchd.restartCommand(never.deps, home.context({ ZGW_OMO_PORT: "18652" }), "bridge", "darwin"), 0, never.fake.stderr);
		deepStrictEqual([never.port(GATEWAY_PLIST, "ZGW_OMO_PORT"), never.port(BRIDGE_PLIST, "ZGW_OMO_PORT")], ["18652", "18652"]);
	}) },
	{ name: "842 without a slot record the gateway alone stays with the bridge that runs, and restart bridge takes it along", run: (m) => withHome(m, async (home) => {
		home.config("ZGW_OMO_PORT=18990\nZGW_OMO_URL=ws://127.0.0.1:18990\n");
		const { fake, deps, port, pids } = mac(home);
		strictEqual(await m.launchd.startCommand(deps, home.context(), "darwin"), 0, fake.stderr);
		home.config("ZGW_OMO_PORT=18703\nZGW_OMO_URL=ws://127.0.0.1:18703\n");
		for (const run of [() => m.launchd.restartCommand(deps, home.context(), "gateway", "darwin"), () => m.launchd.restartGatewayJob(deps, home.context(), "darwin")]) {
			strictEqual(await run(), 0, fake.stderr);
			deepStrictEqual([port(BRIDGE_PLIST, "ZGW_OMO_PORT"), port(GATEWAY_PLIST, "ZGW_OMO_PORT")], ["18990", "18990"]);
			ok(fake.files.get(GATEWAY_PLIST)!.includes("<string>ws://127.0.0.1:18990</string>"));
		}
		// The first update finds the running bridge where it is, not where the file says.
		strictEqual(m.system.systemHandoffDeps(deps, home.context(), OPTIONS, "darwin").legacyPort, 18990);
		const [, gateway] = pids();
		strictEqual(await m.launchd.restartCommand(deps, home.context(), "bridge", "darwin"), 0, fake.stderr);
		deepStrictEqual([port(BRIDGE_PLIST, "ZGW_OMO_PORT"), port(GATEWAY_PLIST, "ZGW_OMO_PORT")], ["18703", "18703"]);
		ok(pids()[1] !== gateway && fake.files.get(GATEWAY_PLIST)!.includes("<string>ws://127.0.0.1:18703</string>"));
	}) },
	{ name: "842 the new bridge of an update takes the port of config.env, never one the old bridge has", run: (m) => withHome(m, async (home) => {
		const { deps } = mac(home);
		const next = (config: string, old: Slots.SlotRecord) => {
			home.config(config);
			return m.system.systemHandoffDeps(deps, home.context(), OPTIONS, "darwin").nextPort(old);
		};
		deepStrictEqual([next("", A), next("", B), next("ZGW_OMO_PORT=18990\n", A), next("ZGW_OMO_PORT=18990\n", B)], [18991, 18990, 18991, 18990]);
		deepStrictEqual([next("ZGW_OMO_PORT=18703\n", A), next("ZGW_OMO_PORT=18703\n", B)], [18704, 18703]);
		deepStrictEqual([next("ZGW_OMO_PORT=18989\n", A), next("ZGW_OMO_PORT=18991\n", B)], [18991, 18990], "the port of the old bridge is taken");
		strictEqual(next("ZGW_OMO_PORT=18703\nZGW_OMO_URL=ws://127.0.0.1:18990\n", A), 18991);
		strictEqual(next("ZGW_OMO_PORT=18703\nno equals sign\n", A), 18991, "startBridge names the broken line");
	}) },
	{ name: "842 only a whole number from 1 to 65535 in config.env counts as a port", run: ({ slots }) => {
		deepStrictEqual(["", "0", "abc", "1.5", "65536", "1", "65535"].map((port) => slots.configuredBridgePort({ ZGW_OMO_PORT: port })), [null, null, null, null, null, 1, 65535]);
		strictEqual(slots.configuredBridgePort({}), null);
	} },
	{ name: "842 ZGW_OMO_URL stays as the user wrote it unless it waits together with the port", run: (m) => withHome(m, async (home) => {
		home.config("ZGW_OMO_PORT=18990\nZGW_OMO_URL=ws://localhost:18990\n");
		home.record(A);
		const { fake, deps, port } = mac(home);
		strictEqual(await m.launchd.startCommand(deps, home.context(), "darwin"), 0, fake.stderr);
		ok(fake.files.get(GATEWAY_PLIST)!.includes("<string>ws://localhost:18990</string>"));
		home.config("ZGW_OMO_PORT=18703\nZGW_OMO_URL=ws://192.0.2.5:18703\n");
		strictEqual(await m.launchd.restartCommand(deps, home.context(), undefined, "darwin"), 0, fake.stderr);
		strictEqual(port(GATEWAY_PLIST, "ZGW_OMO_PORT"), "18990");
		ok(fake.files.get(GATEWAY_PLIST)!.includes("<string>ws://192.0.2.5:18703</string>"));
	}) },
	{ name: "841 in an update the gateway gets the port of the bridge that takes over, and without a record that of the one that runs", run: (m) => withHome(m, async (home) => {
		const next: Slots.SlotRecord = { ...B, state: "starting", port: 18704 };
		for (const [records, wanted] of [[[A, next], "18703"], [[], "18990"]] as const) {
			home.config("ZGW_PORT=18800\nZGW_OMO_PORT=18990\n");
			rmSync(home.slotsFile, { force: true });
			if (records.length > 0) home.record(A);
			const { fake, deps, port } = mac(home);
			strictEqual(await m.launchd.startCommand(deps, home.context(), "darwin"), 0, fake.stderr);
			home.config("ZGW_PORT=18800\nZGW_OMO_PORT=18703\n");
			if (records.length > 0) home.record(...records);
			strictEqual(await m.system.systemHandoffDeps(deps, home.context(), OPTIONS, "darwin").restartGateway(), null);
			strictEqual(port(GATEWAY_PLIST, "ZGW_OMO_PORT"), wanted);
		}
		const { deps, context, saved } = await pc(m, home, "ZGW_PORT=18800\nZGW_OMO_PORT=18990\n");
		home.config("ZGW_PORT=18800\nZGW_OMO_PORT=18703\n");
		home.record(A, next);
		strictEqual(await m.system.systemHandoffDeps(deps, context(), OPTIONS, "win32").restartGateway(), null);
		deepStrictEqual(env(saved("gateway")), ["18800", "18703"]);
	}) },
	{ name: "841 a gateway of another home stays, and only a way back that failed is logged", run: (m) => withHome(m, async (home) => {
		const logs: string[] = [];
		const options = { ...OPTIONS, log: (line: string) => { logs.push(line); } };
		home.config("ZGW_PORT=18800\n");
		const { fake, deps, clear, changes } = mac(home);
		strictEqual(await m.launchd.startCommand(deps, home.context(), "darwin"), 0, fake.stderr);
		home.config("ZGW_PORT=18810\n");
		const own = m.system.systemHandoffDeps(deps, home.context(), options, "darwin");
		strictEqual(await own.restartGateway(), null);
		await own.undoGateway();
		strictEqual(logs.join(), "");
		fake.registered.set(GATEWAY, "/other-home/gateway.plist");
		clear();
		ok((await m.system.systemHandoffDeps(deps, home.context(), options, "darwin").restartGateway())?.includes("/other-home/gateway.plist"));
		deepStrictEqual([changes(), fake.writes], [[], []]);
		const windows = await pc(m, home, "ZGW_PORT=18800\n");
		let refuses = false;
		const refusing: LaunchdDeps = { ...windows.deps, windows: async (ctx) => {
			const win = await windows.deps.windows!(ctx);
			return { ...win, request: async (at, request) => {
				if (refuses && request.action === "restart") throw new Error("supervisor_request_500");
				return await win.request(at, request);
			} };
		} };
		home.config("ZGW_PORT=18810\n");
		const edited = m.system.systemHandoffDeps(refusing, windows.context(), options, "win32");
		strictEqual(await edited.restartGateway(), null);
		refuses = true;
		await edited.undoGateway();
		ok(logs.length === 1 && logs.join().includes("supervisor_request_500"), logs.join());
	}) },
	{ name: "842 on Windows restart and start move the saved port too, and the gateway restarts with the bridge", run: (m) => withHome(m, async (home) => {
		for (const [record, moved] of [[A, "18703"], [B, "18704"]] as const) for (const command of ["restart", "restart bridge", "start"]) {
			const { w, deps, context, saved, name } = await pc(m, home, "ZGW_OMO_PORT=18990\n", record);
			const run = () => command === "start" ? m.launchd.startCommand(deps, context(), "win32") : m.launchd.restartCommand(deps, context(), command.split(" ")[1], "win32");
			strictEqual(await run(), 0, w.err.join(""));
			deepStrictEqual(sent(w), { restart: [`restart ${name}`, "restart gateway"], "restart bridge": [`restart ${name}`], start: [] }[command]);
			w.requests.length = 0;
			home.config("ZGW_OMO_PORT=18703\n");
			strictEqual(await run(), 0, w.err.join(""));
			deepStrictEqual([home.ports(), saved(name).env.ZGW_OMO_PORT, saved("gateway").env.ZGW_OMO_PORT], [[[record.slot, Number(moved)]], moved, "18703"], command);
			deepStrictEqual(sent(w), [`restart ${name}`, "restart gateway"], command);
		}
		// The gateway alone: its connection to the running bridge stays, and the command says so.
		const { w, deps, context, saved } = await pc(m, home, "ZGW_OMO_PORT=18990\n");
		home.config("ZGW_OMO_PORT=18703\n");
		strictEqual(await m.launchd.restartCommand(deps, context(), "gateway", "win32"), 0, w.err.join(""));
		deepStrictEqual([home.ports(), sent(w), saved("gateway").env.ZGW_OMO_PORT], [[["a", 18990]], ["restart gateway"], "18990"]);
		ok(w.out.join("").includes("18703"), w.out.join(""));
		// 3.3.0 gave the gateway the new port already; it still has to connect again.
		const late = await pc(m, home, "ZGW_OMO_PORT=18990\n");
		home.config("ZGW_OMO_PORT=18703\n");
		late.w.saved = late.w.saved.map((entry) => entry.spec.name === "gateway" ? { ...entry, spec: { ...entry.spec, env: { ...entry.spec.env, ZGW_OMO_PORT: "18703" } } } : entry);
		strictEqual(await m.launchd.startCommand(late.deps, late.context(), "win32"), 0, late.w.err.join(""));
		deepStrictEqual(sent(late.w), ["restart bridge", "restart gateway"]);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/runtime/slots.ts", anchor: "export function basePort(" },
	{ file: "src/runtime/slots.ts", anchor: "export function nextBridge(" },
	{ file: "src/runtime/slots.ts", anchor: "export function configuredBridgePort(" },
	{ file: "src/runtime/slots.ts", anchor: "export function namesOtherBridge(" },
	{ file: "src/cli/launchd.ts", anchor: "export function registeredPort(" },
	{ file: "src/cli/launchd.ts", anchor: "export async function gatewayPort(" },
	{ file: "src/cli/launchd.ts", anchor: "export function gatewaySpec(" },
	{ file: "src/cli/launchd.ts", anchor: "export function bridgePlan(" },
	{ file: "src/cli/launchd.ts", anchor: "export function followBridgePort(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function applyGateway(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function savedPort(" },
	{ file: "src/update/handoff-system.ts", anchor: "function legacyPort(" },
	{ file: "src/update/handoff-system.ts", anchor: "nextPort: (old) => {" },
	{ file: "src/update/handoff-system.ts", anchor: "restartGateway: async () => {" },
	{ file: "src/update/handoff-system.ts", anchor: "undoGateway: async () => {" },
];
