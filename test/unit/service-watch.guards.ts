import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as LaunchdModule from "../../src/cli/launchd.ts";
import type * as WatchModule from "../../src/cli/service-watch.ts";
import type * as UpdateCliModule from "../../src/update/cli.ts";
import type * as HandoffModule from "../../src/update/handoff-system.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsServices from "./windows-services.guards.ts";
import { BRIDGE_PLIST, context, EXPECTED_GATEWAY_PLIST, type FakeOptions, fakeSystem, GATEWAY_PLIST, LAUNCH_AGENTS, legacyPlist, PKG, QA_ENV } from "./cli-launchd.guards.ts";

// Mutation guard tests for the service watch: a gateway or bridge whose launchd registration is gone, or points at the
// plist of another HOME, comes back, and no command of this install touches a registration of another one. launchctl, the
// files and the clock are the in-memory fake of cli-launchd.guards.ts; nothing here reaches the real launchd.

export interface Modules { readonly launchd: typeof LaunchdModule; readonly watch: typeof WatchModule; readonly update: typeof UpdateCliModule; readonly handoff: typeof HandoffModule }
type Fake = ReturnType<typeof fakeSystem>;

const PREFIX = "com.zigmini.qa-9";
const [GATEWAY, BRIDGE, BRIDGE_B, WATCH, UPDATER] = ["gateway", "bridge", "bridge-b", "watch", "updater"].map((name) => `${PREFIX}.${name}`) as [string, string, string, string, string];
const WATCH_PLIST = `${LAUNCH_AGENTS}/${WATCH}.plist`;
const OTHER = "/other-home/Library/LaunchAgents";
const RECORD = "/z/run/service-watch.json";
const STATE = "/z/update/state.json";
const HOUR = 60 * 60_000;

/** A started install: the plists of both services and the watch, with the given jobs registered (all three by default). */
function installed(launchd: Modules["launchd"], options: FakeOptions = {}): Fake {
	const files = { [GATEWAY_PLIST]: EXPECTED_GATEWAY_PLIST, [BRIDGE_PLIST]: launchd.plistXml(launchd.agentSpec(context(), "bridge", {})),
		[WATCH_PLIST]: launchd.plistXml(launchd.watchSpec(context(), {})), ...options.files };
	return fakeSystem({ loaded: { [GATEWAY]: 8, [BRIDGE]: 7, [WATCH]: null }, ...options, files });
}

const changes = (fake: Fake) => fake.calls.filter((call) => !call.startsWith("print "));
const record = (fake: Fake): Record<string, unknown> | null => fake.files.has(RECORD) ? JSON.parse(fake.files.get(RECORD)!) as Record<string, unknown> : null;
const lose = (fake: Fake, ...labels: string[]) => { for (const label of labels) fake.loaded.delete(label); };
const updateState = (result: unknown) => JSON.stringify({ id: "u1", from: "3.0.0", to: "3.1.0", phase: "rollback", at: new Date(0).toISOString(), result });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "launchctl print: the plist path is the job's own first-level entry, never one of an inner block", run: ({ launchd }) => {
		const fake = installed(launchd, { registeredFrom: { [BRIDGE]: `${OTHER}/${BRIDGE}.plist` } });
		strictEqual(launchd.agentState(fake.deps, context(), GATEWAY).path, GATEWAY_PLIST);
		strictEqual(launchd.agentState(fake.deps, context(), BRIDGE).path, `${OTHER}/${BRIDGE}.plist`);
		const silent = { ...fake.deps, launchctl: () => ({ code: 0, stdout: "x = {\n\tpid = 7\n\tinner = {\n\t\tpath = /inner.plist\n\t}\n}\n", stderr: "" }) };
		deepStrictEqual([launchd.agentState(silent, context(), GATEWAY).path, launchd.agentState(silent, context(), GATEWAY).pid], [null, 7]);
	} },
	{ name: "start, stop, uninstall, restart and the gateway restarter change nothing while another home holds either service", run: async ({ launchd }) => {
		const commands: Readonly<Record<string, (fake: Fake) => Promise<number>>> = {
			start: (fake) => launchd.startCommand(fake.deps, context()),
			stop: (fake) => launchd.stopCommand(fake.deps, context(), false),
			uninstall: (fake) => launchd.stopCommand(fake.deps, context(), true),
			restart: (fake) => launchd.restartCommand(fake.deps, context(), undefined),
		};
		for (const label of [GATEWAY, BRIDGE]) for (const [name, run] of Object.entries(commands)) {
			const fake = installed(launchd, { registeredFrom: { [label]: `${OTHER}/${label}.plist` } });
			strictEqual(await run(fake), 1, name);
			deepStrictEqual([changes(fake), fake.writes, fake.removed, fake.signals, fake.stdout], [[], [], [], [], ""], `${name} ${label}`);
			ok(fake.stderr.includes(`${OTHER}/${label}.plist`) && fake.stderr.includes(label) && !fake.stderr.includes(launchd.LEGACY_REFUSAL), fake.stderr);
		}
		const restarter = installed(launchd, { registeredFrom: { [GATEWAY]: `${OTHER}/${GATEWAY}.plist` } });
		strictEqual(await launchd.restartGatewayJob(restarter.deps, context()), 1);
		deepStrictEqual([changes(restarter), restarter.writes], [[], []]);
		// The other service's registration does not block a restart of this one.
		const one = installed(launchd, { registeredFrom: { [GATEWAY]: `${OTHER}/${GATEWAY}.plist` } });
		strictEqual(await launchd.restartCommand(one.deps, context(), "bridge"), 0, one.stderr);
		deepStrictEqual(changes(one), [`kickstart -k gui/501/${BRIDGE}`]);
	} },
	{ name: "a job whose print shows no plist path is handled as before", run: async ({ launchd }) => {
		const fake = installed(launchd);
		const plain = { ...fake.deps, launchctl: (args: readonly string[]) => { const out = fake.deps.launchctl(args); return { ...out, stdout: out.stdout.replaceAll(/^\tpath = .*\n/gm, "") }; } };
		strictEqual(await launchd.stopCommand(plain, context(), false), 0, fake.stderr);
		deepStrictEqual([...fake.loaded.keys()], []);
	} },
	{ name: "an update does not start, restart or stop a service another home holds", run: async ({ launchd, update }) => {
		for (const label of [GATEWAY, BRIDGE, UPDATER]) {
			const fake = installed(launchd, { loaded: { [GATEWAY]: 8, [BRIDGE]: 7, [UPDATER]: null }, registeredFrom: { [label]: `${OTHER}/${label}.plist` } });
			const refused = await launchd.launchUpdater(fake.deps, context());
			ok(refused !== null && refused.includes(`${OTHER}/${label}.plist`), String(refused));
			deepStrictEqual([changes(fake), fake.writes], [[], []], label);
		}
		const free = installed(launchd);
		strictEqual(await launchd.launchUpdater(free.deps, context()), null);
		ok(free.loaded.has(UPDATER));
		const taken = installed(launchd, { registeredFrom: { [GATEWAY]: `${OTHER}/${GATEWAY}.plist` } });
		const helper = update.systemHelperDeps(taken.deps, context());
		ok((await helper.restart("gateway"))?.includes(`${OTHER}/${GATEWAY}.plist`));
		await helper.stop("gateway");
		deepStrictEqual(changes(taken), []);
		strictEqual(await helper.restart("bridge"), null);
		await helper.stop("bridge");
		deepStrictEqual(changes(taken), [`kickstart -k gui/501/${BRIDGE}`, `bootout gui/501/${BRIDGE}`]);
	} },
	{ name: "a zero-downtime update leaves a gateway and a slot bridge another home holds, and switches its own", run: async ({ launchd, handoff }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-service-watch-"));
		try {
			writeFileSync(join(dir, "token"), "stand-in\n");
			const ctx = { ...context(), paths: { ...context().paths, omoTokenFile: join(dir, "token") } };
			const options = { overlap: false, cleanupDaemons: async () => {}, out: () => {}, log: () => {} } as unknown as Parameters<typeof handoff.systemHandoffDeps>[2];
			const record = { slot: "b", state: "starting", port: 18185, version: "3.1.0", snapshot: null, engine: null, since: "2026-12-23T00:00:00.000Z" } as const;
			const loaded = { [GATEWAY]: 8, [BRIDGE_B]: 7 };
			const taken = installed(launchd, { loaded, registeredFrom: { [GATEWAY]: `${OTHER}/${GATEWAY}.plist`, [BRIDGE_B]: `${OTHER}/${BRIDGE_B}.plist` } });
			const refused = handoff.systemHandoffDeps(taken.deps, ctx, options);
			ok((await refused.startBridge(record))?.includes(`${OTHER}/${BRIDGE_B}.plist`));
			ok((await refused.restartGateway())?.includes(`${OTHER}/${GATEWAY}.plist`));
			deepStrictEqual(taken.writes, []);
			await refused.stopBridge("b");
			deepStrictEqual(changes(taken), []);
			const own = installed(launchd, { loaded });
			const deps = handoff.systemHandoffDeps(own.deps, ctx, options);
			deepStrictEqual([await deps.startBridge(record), await deps.restartGateway()], [null, null]);
			await deps.stopBridge("b");
			const plist = `${LAUNCH_AGENTS}/${BRIDGE_B}.plist`;
			deepStrictEqual([changes(own), own.removed], [[`bootout gui/501/${BRIDGE_B}`, `bootstrap gui/501 ${plist}`, `kickstart -k gui/501/${GATEWAY}`, `bootout gui/501/${BRIDGE_B}`], [plist]]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "the update helper registers a missing job again and names the reason when launchd refuses it", run: async ({ launchd, update }) => {
		const fake = installed(launchd, { loaded: {} });
		const helper = update.systemHelperDeps(fake.deps, context());
		deepStrictEqual([await helper.restart("gateway"), await helper.start("bridge")], [null, null]);
		deepStrictEqual([fake.loaded.has(GATEWAY), fake.loaded.has(BRIDGE)], [true, true]);
		const refused = update.systemHelperDeps(installed(launchd, { loaded: {}, bootstrapFailures: 1000 }).deps, context());
		const reason = "Bootstrap failed: 5: Input/output error";
		deepStrictEqual([await refused.restart("gateway"), await refused.start("gateway")], [reason, reason]);
		const registry = "http://127.0.0.1:1";
		deepStrictEqual([helper.registry, update.systemHelperDeps(fake.deps, context({ ...QA_ENV, ZIGMINI_REGISTRY_URL: registry })).registry], [null, registry]);
	} },
	{ name: "the watch plist runs launchd.ts every 60 seconds, at load, without KeepAlive", run: ({ launchd }) => {
		const spec = launchd.watchSpec(context(), { ZGW_LAN_PORT: "18181" });
		deepStrictEqual({ ...spec, env: spec.env.ZGW_LAN_PORT }, { label: WATCH, args: ["/b/bin/bun", `${PKG}/src/cli/launchd.ts`, "watch-services"],
			workingDirectory: "/z", env: "18181", log: "/z/logs/watch.log", oneShot: true, everySeconds: 60 });
		const text = launchd.plistXml(spec);
		ok(text.includes("\t<key>RunAtLoad</key>\n\t<true/>\n\t<key>StartInterval</key>\n\t<integer>60</integer>\n\t<key>StandardOutPath</key>"), text);
		ok(!text.includes("KeepAlive"));
		ok(!launchd.plistXml(launchd.updaterSpec(context(), {})).includes("StartInterval"));
	} },
	{ name: "a healthy install costs one print for each service: no plist is read, nothing is written and nothing waits", run: async ({ launchd, watch }) => {
		const fake = installed(launchd);
		const reads: string[] = [];
		const deps = { ...fake.deps, readAgent: (path: string) => { reads.push(path); return fake.deps.readAgent(path); } };
		strictEqual(await watch.watchServices(deps, context()), 0);
		deepStrictEqual([fake.calls, reads, fake.writes, fake.removed, fake.sleeps], [[`print gui/501/${BRIDGE}`, `print gui/501/${GATEWAY}`], [], [], [], []]);
	} },
	{ name: "the gateway and the bridge come back when both registrations are gone", run: async ({ launchd, watch }) => {
		const fake = installed(launchd);
		lose(fake, GATEWAY, BRIDGE);
		strictEqual(await watch.watchServices(fake.deps, context()), 0, fake.stderr);
		deepStrictEqual(changes(fake), [`bootstrap gui/501 ${BRIDGE_PLIST}`, `bootstrap gui/501 ${GATEWAY_PLIST}`]);
		deepStrictEqual([fake.sleeps, fake.loaded.has(GATEWAY), fake.loaded.has(BRIDGE)], [[10_000], true, true]);
		deepStrictEqual(record(fake), { attempts: 1, lastAt: 10_000, services: ["bridge", "gateway"], gaveUp: false, notice: "restored" });
		deepStrictEqual(fake.stderr.split("\n").slice(0, 2), [[BRIDGE, BRIDGE_PLIST], [GATEWAY, GATEWAY_PLIST]].map(([label, plist]) => `1970-01-01T00:00:10.000Z 다시 등록함: ${label} (${plist})`));
	} },
	{ name: "a registration of another home is replaced by this install's own plist; the other service keeps running", run: async ({ launchd, watch }) => {
		const fake = installed(launchd, { registeredFrom: { [BRIDGE]: `${OTHER}/${BRIDGE}.plist` } });
		strictEqual(await watch.watchServices(fake.deps, context()), 0, fake.stderr);
		deepStrictEqual(changes(fake), [`bootout gui/501/${BRIDGE}`, `bootstrap gui/501 ${BRIDGE_PLIST}`]);
		deepStrictEqual([fake.registered.get(BRIDGE), fake.loaded.get(GATEWAY)], [BRIDGE_PLIST, 8]);
		deepStrictEqual(record(fake)?.services, ["bridge"]);
	} },
	{ name: "a gap that closes within 10 seconds (start and restart boot a job out and in) is left alone", run: async ({ launchd, watch }) => {
		const fake = installed(launchd);
		lose(fake, GATEWAY);
		const deps = { ...fake.deps, sleep: async (ms: number) => { await fake.deps.sleep(ms); fake.loaded.set(GATEWAY, 9); } };
		strictEqual(await watch.watchServices(deps, context()), 0);
		deepStrictEqual([changes(fake), fake.writes, fake.sleeps], [[], [], [10_000]]);
	} },
	{ name: "a removed install and a plist of another program are not started", run: async ({ launchd, watch }) => {
		const removed = fakeSystem();
		strictEqual(await watch.watchServices(removed.deps, context()), 0);
		const legacy = installed(launchd, { files: { [GATEWAY_PLIST]: legacyPlist("/repo") }, loaded: { [BRIDGE]: 7 } });
		strictEqual(await watch.watchServices(legacy.deps, context()), 0);
		for (const fake of [removed, legacy]) deepStrictEqual([changes(fake), fake.writes, fake.sleeps], [[], [], []]);
	} },
	{ name: "stop boots the watch out right after the gateway and keeps its plist; uninstall removes it", run: async ({ launchd }) => {
		const fake = installed(launchd);
		strictEqual(await launchd.stopCommand(fake.deps, context(), false), 0, fake.stderr);
		deepStrictEqual(changes(fake), [GATEWAY, WATCH, BRIDGE].map((label) => `bootout gui/501/${label}`));
		deepStrictEqual([fake.removed, [...fake.loaded.keys()]], [[], []]);
		const gone = installed(launchd);
		strictEqual(await launchd.stopCommand(gone.deps, context(), true), 0, gone.stderr);
		deepStrictEqual(gone.removed, [GATEWAY_PLIST, WATCH_PLIST, BRIDGE_PLIST]);
	} },
	{ name: "a running update is left alone, but a helper that died in the middle does not keep the services down", run: async ({ launchd, watch }) => {
		const lost = (result: unknown, updater: number | null | undefined) => installed(launchd, { files: { [STATE]: updateState(result) },
			loaded: updater === undefined ? {} : { [UPDATER]: updater } });
		const running = lost(null, 55);
		strictEqual(await watch.watchServices(running.deps, context()), 0);
		deepStrictEqual([changes(running), running.writes], [[], []]);
		// The power went out or the helper crashed: state.json still says rollback, but no updater process runs.
		for (const updater of [null, undefined]) {
			const dead = lost(null, updater);
			strictEqual(await watch.watchServices(dead.deps, context()), 0);
			deepStrictEqual(changes(dead), [`bootstrap gui/501 ${BRIDGE_PLIST}`, `bootstrap gui/501 ${GATEWAY_PLIST}`]);
		}
		// A finished (rolled back) update whose helper still tidies up, and a helper stuck for 20 minutes.
		const finished = lost({ ok: false, rolledBack: false }, 55);
		await watch.watchServices(finished.deps, context());
		strictEqual(finished.loaded.has(GATEWAY), true);
		const stuck = lost(null, 55);
		await stuck.deps.sleep(20 * 60_000);
		await watch.watchServices(stuck.deps, context());
		strictEqual(stuck.loaded.has(GATEWAY), true);
	} },
	{ name: "bug 835: the update helper runs while its job has a process; only launchd's own word makes it stopped", run: async ({ launchd }) => {
		const ask = (loaded: Record<string, number | null>) => launchd.updaterJob(installed(launchd, { loaded }).deps, context(), "npm", "darwin");
		deepStrictEqual([await ask({ [UPDATER]: 55 }), await ask({ [UPDATER]: null }), await ask({ [GATEWAY]: 8, [BRIDGE]: 7 })], ["running", "stopped", "stopped"]);
		const fake = installed(launchd);
		const answering = (code: number) => ({ ...fake.deps, launchctl: () => ({ code, stdout: "", stderr: "" }) });
		deepStrictEqual(await Promise.all([113, 112, 5, 1].map((code) => launchd.updaterJob(answering(code), context(), "npm", "darwin"))), ["stopped", "unknown", "unknown", "unknown"]);
		const missing = { ...fake.deps, launchctl: () => { throw new Error("no launchctl in a container"); } };
		deepStrictEqual([await launchd.updaterJob(missing, context(), "npm", "darwin"), await launchd.updaterJob(missing, context(), "checkout", "darwin")], ["unknown", "stopped"]);
	} },
	{ name: "bug 835: a new update never boots out a helper that has a process", run: async ({ launchd }) => {
		const fake = installed(launchd, { loaded: { [GATEWAY]: 8, [BRIDGE]: 7, [UPDATER]: 55 } });
		const refused = await launchd.launchUpdater(fake.deps, context(), "darwin");
		ok(refused !== null && refused.includes("55") && !/\{\w+\}/.test(refused), String(refused));
		deepStrictEqual([changes(fake), fake.writes, fake.loaded.get(UPDATER)], [[], [], 55]);
		const ended = installed(launchd, { loaded: { [GATEWAY]: 8, [BRIDGE]: 7, [UPDATER]: null } });
		strictEqual(await launchd.launchUpdater(ended.deps, context(), "darwin"), null);
		strictEqual(changes(ended)[0], `bootout gui/501/${UPDATER}`);
		// The gateway restarter has no such work to lose: a second request replaces the job as before.
		const RESTARTER = `${PREFIX}.restarter`;
		const restarter = installed(launchd, { loaded: { [GATEWAY]: 8, [BRIDGE]: 7, [RESTARTER]: 56 } });
		strictEqual(await launchd.launchGatewayRestart(restarter.deps, context(), "darwin"), null);
		strictEqual(changes(restarter)[0], `bootout gui/501/${RESTARTER}`);
	} },
	{ name: "bug 835: while the update has no result the watch also waits when launchd gives no answer about the helper", run: async ({ launchd, watch }) => {
		for (const [result, brought] of [[null, false], [{ ok: true, rolledBack: false }, true]] as const) {
			const fake = installed(launchd, { files: { [STATE]: updateState(result) }, loaded: {} });
			const deps = { ...fake.deps, launchctl: (args: readonly string[]) => args.at(-1)!.endsWith(UPDATER) ? { code: 112, stdout: "", stderr: "" } : fake.deps.launchctl(args) };
			strictEqual(await watch.watchServices(deps, context()), 0);
			strictEqual(fake.loaded.has(GATEWAY), brought);
		}
	} },
	{ name: "after three attempts the watch stops and says so once; an hour of registered services clears the count", run: async ({ launchd, watch }) => {
		const failing = installed(launchd, { loaded: {}, bootstrapFailures: 1000 });
		for (const attempt of [1, 2, 3]) {
			strictEqual(await watch.watchServices(failing.deps, context()), 1);
			deepStrictEqual([record(failing)?.attempts, record(failing)?.gaveUp], [attempt, false]);
		}
		ok(failing.stderr.includes(`다시 등록 실패(Bootstrap failed: 5: Input/output error): ${GATEWAY} (${GATEWAY_PLIST})`), failing.stderr);
		const tried = changes(failing).length;
		strictEqual(await watch.watchServices(failing.deps, context()), 1);
		deepStrictEqual([changes(failing).length, record(failing)?.gaveUp, record(failing)?.notice], [tried, true, "gave_up"]);
		const writes = failing.writes.length;
		strictEqual(await watch.watchServices(failing.deps, context()), 1);
		deepStrictEqual([changes(failing).length, failing.writes.length], [tried, writes]);
		// A service that is taken away again after every repair counts too.
		const flapping = installed(launchd);
		for (let i = 0; i < 5; i++) {
			lose(flapping, BRIDGE);
			await watch.watchServices(flapping.deps, context());
		}
		strictEqual(changes(flapping).length, 3);
		flapping.loaded.set(BRIDGE, 70);
		const last = record(flapping)!.lastAt as number;
		await flapping.deps.sleep(last + HOUR - 1 - flapping.now);
		await watch.watchServices(flapping.deps, context());
		strictEqual(record(flapping)?.attempts, 3);
		await flapping.deps.sleep(1);
		await watch.watchServices(flapping.deps, context());
		strictEqual(record(flapping), null);
		lose(flapping, BRIDGE);
		await watch.watchServices(flapping.deps, context());
		strictEqual(flapping.loaded.has(BRIDGE), true);
	} },
	{ name: "a bridge the schema guard refused stays down, without a new refusal, while the gateway comes back", run: async ({ launchd, watch }) => {
		const run = mkdtempSync(join(tmpdir(), "zgw-service-watch-"));
		try {
			const ctx = { ...context(), paths: { ...context().paths, run } };
			const refusal = join(run, "schema-guard.json");
			writeFileSync(refusal, JSON.stringify({ state: "too_new", mode: "enforce", message: "m", at: "2026-12-23T00:00:00.000Z" }));
			const fake = installed(launchd, { loaded: {} });
			const deps = { ...fake.deps, schemaGuard: () => { throw new Error("the guard must not run: it would record a new refusal"); } };
			strictEqual(await watch.watchServices(deps, ctx), 0);
			deepStrictEqual(changes(fake), [`bootstrap gui/501 ${GATEWAY_PLIST}`]);
			const waits = fake.sleeps.length;
			strictEqual(await watch.watchServices(deps, ctx), 0);
			deepStrictEqual([changes(fake).length, fake.sleeps.length], [1, waits]);
			rmSync(refusal);
			strictEqual(await watch.watchServices(deps, ctx), 0);
			strictEqual(fake.loaded.has(BRIDGE), true);
		} finally {
			rmSync(run, { recursive: true, force: true });
		}
	} },
	{ name: "with two runtime slots only the active slot's bridge comes back", run: async ({ launchd, watch }) => {
		const slot = (name: "a" | "b", state: string, port: number) => ({ slot: name, state, port, version: "3.1.0", snapshot: null, engine: null, since: "2026-12-23T00:00:00.000Z" });
		const fake = installed(launchd, { loaded: { [GATEWAY]: 8 }, files: {
			"/z/run/runtime-slots.json": JSON.stringify({ schema: 1, slots: [slot("a", "draining", 18182), slot("b", "active", 18185)] }),
			[`${LAUNCH_AGENTS}/${BRIDGE_B}.plist`]: launchd.plistXml(launchd.agentSpec(context(), "bridge", {})) } });
		strictEqual(await watch.watchServices(fake.deps, context()), 0, fake.stderr);
		deepStrictEqual(changes(fake), [`bootstrap gui/501 ${LAUNCH_AGENTS}/${BRIDGE_B}.plist`]);
	} },
	{ name: "only the gateway launchd runs from this package registers the watch; any other gateway never calls launchctl", run: async ({ launchd }) => {
		const env = { ...QA_ENV, XPC_SERVICE_NAME: GATEWAY };
		for (const [name, ctx, files] of [
			["a shell", context(), {}], ["another job", context({ ...QA_ENV, XPC_SERVICE_NAME: BRIDGE }), {}],
			["a test home without a plist", context(env), { [GATEWAY_PLIST]: undefined }],
			["a checkout started below the installed gateway", context(env, "/repo"), {}],
		] as const) {
			const fake = installed(launchd, { loaded: { [GATEWAY]: 8, [BRIDGE]: 7 } });
			for (const path of Object.keys(files)) fake.files.delete(path);
			strictEqual(await launchd.ensureWatchAgent(fake.deps, ctx, 8), null, name);
			deepStrictEqual([fake.calls, fake.writes], [[], []], name);
		}
		// A child of the gateway inherits the name, but not the pid; a gateway of another home is not ours either.
		for (const [pid, from] of [[9, GATEWAY_PLIST], [8, `${OTHER}/${GATEWAY}.plist`]] as const) {
			const fake = installed(launchd, { loaded: { [GATEWAY]: 8 }, registeredFrom: { [GATEWAY]: from } });
			strictEqual(await launchd.ensureWatchAgent(fake.deps, context(env), pid), null);
			deepStrictEqual([changes(fake), fake.writes], [[], []]);
		}
	} },
	{ name: "an updated gateway registers the watch at its first start, keeps a current one and reloads a changed one", run: async ({ launchd }) => {
		const ctx = context({ ...QA_ENV, XPC_SERVICE_NAME: GATEWAY });
		const fake = installed(launchd, { loaded: { [GATEWAY]: 8, [BRIDGE]: 7 } });
		fake.files.delete(WATCH_PLIST);
		strictEqual(await launchd.ensureWatchAgent(fake.deps, ctx, 8), null);
		deepStrictEqual([changes(fake), fake.writes, fake.files.get(WATCH_PLIST)],
			[[`bootstrap gui/501 ${WATCH_PLIST}`], [WATCH_PLIST], launchd.plistXml(launchd.watchSpec(ctx, {}))]);
		// The watch itself may be running: it has just brought this gateway back.
		strictEqual(await launchd.ensureWatchAgent(fake.deps, ctx, 8), null);
		strictEqual(changes(fake).length, 1);
		fake.files.set(WATCH_PLIST, `${fake.files.get(WATCH_PLIST)!}\n`);
		strictEqual(await launchd.ensureWatchAgent(fake.deps, ctx, 8), null);
		deepStrictEqual(changes(fake).slice(1), [`bootout gui/501/${WATCH}`, `bootstrap gui/501 ${WATCH_PLIST}`]);
		lose(fake, WATCH);
		strictEqual(await launchd.ensureWatchAgent(fake.deps, ctx, 8), null);
		strictEqual(fake.loaded.has(WATCH), true);
		const broken = installed(launchd, { loaded: { [GATEWAY]: 8 }, bootstrapFailures: 1000 });
		ok((await launchd.ensureWatchAgent(broken.deps, ctx, 8))?.includes("Bootstrap failed"));
		for (const [files, reason] of [[{ "/z/config.env": "not a line\n" }, "config.env 1"], [{ [WATCH_PLIST]: legacyPlist("/repo", WATCH) }, launchd.LEGACY_REFUSAL]] as const) {
			const refused = installed(launchd, { loaded: { [GATEWAY]: 8 }, files });
			ok((await launchd.ensureWatchAgent(refused.deps, ctx, 8))?.includes(reason), reason);
			deepStrictEqual([changes(refused), refused.writes], [[], []]);
		}
	} },
	{ name: "the gateway tells of a recovery once and only when the bridge is ready; giving up is told at once", run: ({ launchd, watch }) => {
		const saved = (notice: string | null) => JSON.stringify({ attempts: 1, lastAt: 5, services: ["bridge", "gateway"], gaveUp: notice === "gave_up", notice });
		const fake = installed(launchd, { files: { [RECORD]: saved("restored") } });
		strictEqual(watch.takeWatchNotice(fake.deps, "/z/run", false), null);
		const told = watch.takeWatchNotice(fake.deps, "/z/run", true);
		ok(told !== null && told.title !== "" && told.note !== "" && !/\{\w+\}/.test(told.title + told.note), JSON.stringify(told));
		deepStrictEqual([watch.takeWatchNotice(fake.deps, "/z/run", true), record(fake)?.attempts, record(fake)?.lastAt], [null, 1, 5]);
		const gaveUp = installed(launchd, { files: { [RECORD]: saved("gave_up") } });
		const stopped = watch.takeWatchNotice(gaveUp.deps, "/z/run", false);
		ok(stopped !== null && stopped.title !== told?.title);
		deepStrictEqual([watch.takeWatchNotice(gaveUp.deps, "/z/run", false), record(gaveUp)?.gaveUp], [null, true]);
		for (const text of [null, "{", "[]", saved(null)]) {
			const none = installed(launchd, text === null ? {} : { files: { [RECORD]: text } });
			deepStrictEqual([watch.takeWatchNotice(none.deps, "/z/run", true), none.writes], [null, []]);
		}
	} },
	...borrowed(windowsServices, ({ launchd }: Modules) => ({ launchd }),
		"the-jobs-run-once-beside-the-services-and-never-bring-a-supervisor-up", "bug-835-the-supervisor-or-the-saved-services-tell-whether-the-update-helper-runs"),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/service-watch.ts", anchor: "export const RECHECK_MS", lines: 3 },
	{ file: "src/cli/service-watch.ts", anchor: "function readRecord(" },
	{ file: "src/cli/service-watch.ts", anchor: "async function updating(" },
	{ file: "src/cli/service-watch.ts", anchor: "function lostServices(" },
	{ file: "src/cli/service-watch.ts", anchor: "export async function watchServices(" },
	{ file: "src/cli/service-watch.ts", anchor: "export function takeWatchNotice(" },
	{ file: "src/cli/launchd.ts", anchor: "export function watchSpec(" },
	{ file: "src/cli/launchd.ts", anchor: "export function agentState(" },
	{ file: "src/cli/launchd.ts", anchor: "export function registeredElsewhere(" },
	{ file: "src/cli/launchd.ts", anchor: "async function launchOneShot(" },
	{ file: "src/cli/launchd.ts", anchor: "export async function launchUpdater(" },
	{ file: "src/cli/launchd.ts", anchor: "const NO_SUCH_JOB", lines: 1 },
	{ file: "src/cli/launchd.ts", anchor: "export async function updaterJob(" },
	{ file: "src/cli/launchd.ts", anchor: "export async function ensureWatchAgent(" },
	{ file: "src/update/cli.ts", anchor: "export function systemHelperDeps(" },
	{ file: "src/update/handoff-system.ts", anchor: "if (registeredElsewhere(launchd, ctx, [label]) === null) launchd.launchctl([\"bootout\"", lines: 1 },
	{ file: "src/update/handoff-system.ts", anchor: "const elsewhere = registeredElsewhere(launchd, ctx, [spec.label]);", lines: 2 },
	{ file: "src/update/handoff-system.ts", anchor: "const elsewhere = registeredElsewhere(launchd, ctx, [label]);", lines: 2 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	launchd: await import(join(src, "cli", "launchd.ts")) as Modules["launchd"],
	watch: await import(join(src, "cli", "service-watch.ts")) as Modules["watch"],
	update: await import(join(src, "update", "cli.ts")) as Modules["update"],
	handoff: await import(join(src, "update", "handoff-system.ts")) as Modules["handoff"],
});
