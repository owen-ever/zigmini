import { join, win32 } from "node:path";
import { askAnswered, askOpen, deleteRule, type FirewallDeps, firewallRules, removeFirewallRules, systemFirewallDeps } from "../cli/windows-firewall.ts";
import { type AgentSpec, bridgePlan, followBridgePort, type LaunchdContext, type LaunchdDeps, readConfigEnv, RUN_SERVICES, serviceEnvironment, slotBridgeSpec } from "../cli/launchd.ts";
import { shortcutAway } from "../cli/desktop-shortcut.ts";
import { type MessageKey, message, resolveLanguage } from "../cli/messages.ts";
import { engineExecutable } from "../engine/index.ts";
import { connectEngineSocket, type EngineSocketOptions } from "../engine/rpc-socket.ts";
import { keeperDir } from "../keeper/protocol.ts";
import { endKeepers } from "../keeper/record.ts";
import { type Env, type RuntimeSlot, slotSuffix } from "../runtime/paths.ts";
import { activeRecord, readRegistry, type SlotRecord } from "../runtime/slots.ts";
import { envValue } from "../runtime/windows-process.ts";
import type { HelperJob } from "../update/state.ts";
import type { RestartTarget } from "../update/strategy.ts";
import { ACCOUNT_IO, type AccountIo, type AccountState, commandFolder, inspectAccount, installCommand, installLoginStart, installMenuEntry, LOGIN_NAME, removeAccount } from "./account.ts";
import { type ControlRecord, type ControlRequest, readControl, SupervisorRequestError, supervisorRequest } from "./control.ts";
import { type ServiceRecord, type ServiceSpec, type ServiceStatus, serviceSpec } from "./core.ts";
import { launchSupervisor, serviceBase } from "./launch.ts";
import { alive, CONTROL_FILE, endLeftServices, fileStore, LOCK_FILE, STORE_FILE, systemDeps } from "./main.ts";
import { firstServices } from "./services.ts";

/**
 * Improvement 700: what `zigmini start`, `stop`, `restart` and `status`, the gateway and the updater do on Windows, where the
 * supervisor stands in for launchd. src/cli/launchd.ts and src/update/ come here at the point where they would call launchctl;
 * the system comes in through `WindowsDeps`, so a test on a Mac drives every command without starting a process.
 */

export interface WindowsDeps {
	/** The address the supervisor of this home wrote, or null; it may belong to one that is gone. */
	readonly control: () => ControlRecord | null;
	readonly alive: (pid: number) => boolean;
	readonly request: (record: ControlRecord, request: ControlRequest) => Promise<unknown>;
	/** Starts the supervisor program without a window; it outlives the caller. */
	readonly launch: (args: readonly string[]) => void;
	/** Ends services whose supervisor is gone (S9) and returns their names. */
	readonly endLeft: () => Promise<readonly string[]>;
	/** Ends the command keepers, which no service owns, and their commands. */
	readonly endKeepers: () => ReturnType<typeof endKeepers>;
	readonly saved: () => readonly ServiceRecord[];
	/** The engines that still answer; `agentDir` holds the key their pipe asks for. */
	readonly engines: (agentDir: string) => Promise<readonly string[]>;
	/** The bridge and the gateway this home should run. */
	readonly services: (config: Readonly<Record<string, string>>) => readonly ServiceSpec[];
	readonly account: AccountIo;
	/** The rule that lets a phone reach the app port. */
	readonly firewall: FirewallDeps;
	/** The variables a service inherits besides its own. */
	readonly base: Env;
}

type Deps = Pick<LaunchdDeps, "now" | "sleep" | "out" | "err" | "remove" | "readText" | "windows">;
interface Connection { readonly record: ControlRecord; readonly services: readonly ServiceStatus[] }

/** The supervisor first starts its services and reads their start times, a second or two each on a slow PC. */
export const SUPERVISOR_WAIT_MS = 60_000;
const SUPERVISOR_POLL_MS = 250;

export function systemWindowsDeps(ctx: LaunchdContext): WindowsDeps {
	const { home, run } = ctx.paths;
	const base = serviceBase(ctx.env);
	return {
		control: () => readControl(join(run, CONTROL_FILE)),
		alive,
		request: supervisorRequest,
		launch: (args) => launchSupervisor(ctx, args),
		endLeft: () => endLeftServices(ctx),
		endKeepers: () => endKeepers(keeperDir(run), systemDeps(ctx.paths.omoTokenFile)),
		saved: () => fileStore(join(run, STORE_FILE), home).read(),
		engines: (agentDir) => enginesLeft(ctx, agentDir),
		services: (config) => firstServices(ctx, config, base),
		account: ACCOUNT_IO,
		firewall: systemFirewallDeps(run),
		base,
	};
}

/** Refuses to guess: a Mac process that asks for the Windows commands without Windows dependencies must not reach a real system. */
export async function windowsDeps(deps: Deps, ctx: LaunchdContext): Promise<WindowsDeps> {
	if (deps.windows === undefined) throw new Error("windows_dependencies_missing");
	return await deps.windows(ctx);
}

/** The supervisor that answers for this home, or null: none ran, or the number of one that is gone belongs to another program. */
async function connect(win: WindowsDeps): Promise<Connection | null> {
	const record = win.control();
	if (record === null || !win.alive(record.pid)) return null;
	try {
		const { services } = await win.request(record, { action: "status" }) as { readonly services: readonly ServiceStatus[] };
		return { record, services };
	} catch (error) {
		if (error instanceof SupervisorRequestError) throw error;
		return null;
	}
}

/** Starts a supervisor and waits until it answers; `previous` is the one it takes the place of. */
async function bringUp(deps: Deps, win: WindowsDeps, args: readonly string[] = [], previous?: number): Promise<Connection | null> {
	win.launch(args);
	for (const deadline = deps.now() + SUPERVISOR_WAIT_MS; deps.now() < deadline;) {
		await deps.sleep(SUPERVISOR_POLL_MS);
		const found = await connect(win);
		if (found !== null && found.record.pid !== previous) return found;
	}
	return null;
}

const runs = (service: ServiceStatus | undefined) => service !== undefined && (service.state === "running" || service.state === "waiting");
const bridgeName = (slot: RuntimeSlot) => `bridge${slotSuffix(slot)}`;

function serviceName(ctx: LaunchdContext, target: RestartTarget): string {
	if (target === "gateway") return target;
	const registry = readRegistry(ctx.paths.slotsFile);
	return bridgeName(registry === null ? "a" : activeRecord(registry).slot);
}

const APP_PORT_KEYS = new Set(["ZGW_LAN_PORT", "ZGW_LAN_HOST"]);

/**
 * Whether a running service is what `start` would start now. The rest of its environment is only what the shell had that started
 * it, so it does not count; a needless restart of the bridge would cut the agents' work. The app port concerns the gateway alone
 * (src/cli/launchd.ts syncBridgePlist has the same exception), except for a bridge that restarts anyway: `appPort`.
 */
export function sameService(saved: ServiceSpec, wanted: ServiceSpec, config: Readonly<Record<string, string>>, appPort = wanted.name === "gateway"): boolean {
	const counts = (key: string) => (/^(ZGW|ZIGMINI)_/.test(key) || key in config) && (appPort || !APP_PORT_KEYS.has(key));
	const own = (spec: ServiceSpec) => JSON.stringify([spec.args, Object.entries(spec.env).filter(([key]) => counts(key)).sort(([a], [b]) => a < b ? -1 : 1)]);
	return own(saved) === own(wanted);
}

function speaker(deps: Deps, ctx: LaunchdContext) {
	const lang = resolveLanguage(ctx.paths.home, ctx.env, deps.readText);
	return (key: MessageKey, values: Readonly<Record<string, string | number>> = {}) => message(lang, key, values);
}

const detailOf = (error: unknown) => error instanceof Error ? error.message : String(error);

/** Makes the `zigmini` command (`zigmini install-command`, and every start so that it follows a moved Bun). */
export async function commandStep(deps: Deps, ctx: LaunchdContext): Promise<number> {
	const win = await windowsDeps(deps, ctx);
	const text = speaker(deps, ctx);
	const existed = win.account.exists(win32.join(commandFolder(ctx.paths.home), "zigmini.cmd"));
	try {
		const path = installCommand(win.account, { home: ctx.paths.home, bunPath: ctx.bunPath, packageRoot: ctx.packageRoot });
		if (!existed) deps.out(text("commandReady", { path }));
		return 0;
	} catch (error) {
		deps.err(text("commandFailed", { detail: detailOf(error) }));
		return 1;
	}
}

const loginArgs = (ctx: LaunchdContext) => [ctx.bunPath, join(ctx.packageRoot, "src", "cli", "main.ts"), "start"];

/**
 * The start at sign-in, again at every start like commandStep. The Run entry keeps the name of launchd's prefix, so a second home with
 * its own prefix has its own entry. The settings of config.env are left out: the start reads them at every sign-in, and a copy would
 * bring back a line that was taken out since.
 */
export async function loginStep(deps: Deps, ctx: LaunchdContext): Promise<number> {
	const win = await windowsDeps(deps, ctx);
	const { home, logs, launchdPrefix } = ctx.paths;
	const { PATH: _macPath, ...own } = serviceEnvironment(ctx, {});
	const { values } = readConfigEnv(deps.readText(join(home, "config.env")) ?? "");
	const env = { ...Object.fromEntries(Object.entries(own).filter(([key]) => !(key in values))), ZIGMINI_HOME: home };
	try {
		installLoginStart(win.account, { home, bunPath: ctx.bunPath, packageRoot: ctx.packageRoot }, launchdPrefix,
			{ args: loginArgs(ctx), cwd: home, env, log: join(logs, `${LOGIN_NAME}.log`) });
		return 0;
	} catch (error) {
		deps.err(speaker(deps, ctx)("loginStartFailed", { detail: detailOf(error) }));
		return 1;
	}
}

/** What the two steps above left in the account, read without changing it. */
export async function accountState(deps: Deps, ctx: LaunchdContext): Promise<AccountState> {
	const { home, launchdPrefix } = ctx.paths;
	return inspectAccount((await windowsDeps(deps, ctx)).account, { home, bunPath: ctx.bunPath, packageRoot: ctx.packageRoot }, launchdPrefix, loginArgs(ctx));
}

const appData = (ctx: LaunchdContext) => envValue(ctx.env, "APPDATA") ?? win32.join(ctx.userHome, "AppData", "Roaming");

function menuStep(win: WindowsDeps, deps: Deps, ctx: LaunchdContext, port = ctx.paths.ports.web): void {
	try {
		installMenuEntry(win.account, appData(ctx), port);
	} catch (error) {
		deps.err(speaker(deps, ctx)("menuEntryFailed", { detail: detailOf(error) }));
	}
}

/** `zigmini start` up to the point where the services run; the caller then waits for the gateway's health. */
export async function startServices(deps: Deps, ctx: LaunchdContext, config: Readonly<Record<string, string>>): Promise<number> {
	const win = await windowsDeps(deps, ctx);
	const text = speaker(deps, ctx);
	// The gateway works without these three, so a PC that refuses them still gets its services.
	await commandStep(deps, ctx);
	await loginStep(deps, ctx);
	menuStep(win, deps, ctx);
	const connection = await connect(win) ?? await bringUp(deps, win);
	if (connection === null) {
		deps.err(text("supervisorSilent", { path: join(ctx.paths.logs, "supervisor.log") }));
		return 1;
	}
	const plan = bridgePlan(deps, ctx, config, true);
	followBridgePort(deps, ctx, plan);
	for (const spec of win.services(config)) {
		const label = spec.name;
		try {
			if (!runs(connection.services.find((service) => service.name === label))) {
				await win.request(connection.record, { action: "start", spec });
				deps.out(text("serviceStarted", { label }));
				continue;
			}
			const saved = win.saved().find((record) => record.spec.name === label);
			if (saved !== undefined && sameService(saved.spec, spec, config) && !(plan.moves && label === "gateway")) {
				deps.out(text("serviceRunning", { label }));
				continue;
			}
			await win.request(connection.record, { action: "restart", name: label, spec });
			deps.out(text("serviceRestarted", { label }));
		} catch (error) {
			deps.err(text("serviceFailed", { label, error: detailOf(error) }));
			return 1;
		}
	}
	return 0;
}

export async function stopServices(deps: Deps, ctx: LaunchdContext, uninstall: boolean): Promise<number> {
	const win = await windowsDeps(deps, ctx);
	const text = speaker(deps, ctx);
	const connection = await connect(win);
	const ended: string[] = [], left: string[] = [];
	if (connection === null) ended.push(...await win.endLeft());
	else {
		const { services } = await win.request(connection.record, { action: "stopAll" }) as { readonly services: readonly ServiceStatus[] };
		left.push(...services.filter((service) => service.pid !== null).map((service) => `${service.name} pid ${service.pid}`));
		ended.push(...connection.services.filter(runs).map((service) => service.name));
	}
	// After the engines, which would start another one for their next command.
	const keepers = await win.endKeepers();
	ended.push(...keepers.ended.map(() => "command-keeper"));
	left.push(...keepers.left.map((pid) => `command-keeper pid ${pid}`));
	if (left.length > 0) {
		deps.err(text("servicesLeft", { names: left.join(", ") }));
		return 1;
	}
	for (const label of ended) deps.out(text("serviceEnded", { label }));
	if (!uninstall) {
		if (ended.length === 0) deps.out(text("nothingRuns"));
		return 0;
	}
	for (const file of [STORE_FILE, CONTROL_FILE, LOCK_FILE]) deps.remove(join(ctx.paths.run, file));
	deps.remove(ctx.paths.slotsFile);
	shortcutAway(deps, ctx);
	const failed = removeAccount(win.account, ctx.paths.home, ctx.paths.launchdPrefix, appData(ctx));
	if (failed.length > 0) {
		deps.err(text("accountLeft", { detail: failed.join("; ") }));
		return 1;
	}
	deps.out(text("accountRemoved"));
	// A yes to a window that is still open would bring the rules back after they are removed.
	if (await askOpen(win.firewall)) {
		deps.out(text("firewallAnswerFirst"));
		await askAnswered(win.firewall);
	}
	if ((await firewallRules(win.firewall)).length > 0) {
		deps.out(text("firewallRemoving"));
		const left = await removeFirewallRules(win.firewall);
		if (left.length > 0) deps.err(text("firewallLeft", { commands: left.map((name) => `netsh ${deleteRule(name)}`).join("; ") }));
	}
	return 0;
}

/** Restarts services with config.env read again (bug 840), and as they were saved when it says the same; the caller then waits for the gateway's health. */
export async function restartServices(deps: Deps, ctx: LaunchdContext, targets: readonly RestartTarget[], config: Readonly<Record<string, string>>): Promise<number> {
	const win = await windowsDeps(deps, ctx);
	const text = speaker(deps, ctx);
	const connection = await connect(win);
	if (connection === null) {
		deps.err(text("notStarted"));
		return 1;
	}
	const plan = bridgePlan(deps, ctx, config, targets.includes("bridge"));
	followBridgePort(deps, ctx, plan);
	const wanted = win.services(config);
	for (const target of plan.moves ? RUN_SERVICES : targets) {
		const label = serviceName(ctx, target);
		const spec = wanted.find((service) => service.name === label)!;
		const saved = win.saved().find((record) => record.spec.name === label);
		const same = saved !== undefined && sameService(saved.spec, spec, config, true);
		try {
			await win.request(connection.record, { action: "restart", name: label, ...(same ? {} : { spec }) });
			if (!same && target === "gateway") menuStep(win, deps, ctx);
		} catch (error) {
			deps.err(text("serviceFailed", { label, error: detailOf(error) }));
			return 1;
		}
		deps.out(text("serviceRestarted", { label }));
	}
	return 0;
}

export interface ServicesView {
	/** The supervisor's process, or null when none answers; the services may run on without it. */
	readonly supervisor: number | null;
	/** The version that supervisor runs; null when none answers or it wrote none. */
	readonly supervisorVersion: string | null;
	/** An update runs; its helper replaces the supervisor at its end. */
	readonly updating: boolean;
	readonly services: readonly { readonly target: RestartTarget; readonly label: string; readonly service: ServiceStatus | undefined }[];
}

export async function inspectServices(deps: Deps, ctx: LaunchdContext): Promise<ServicesView> {
	const connection = await connect(await windowsDeps(deps, ctx));
	return {
		supervisor: connection?.record.pid ?? null,
		supervisorVersion: connection?.record.version ?? null,
		updating: runs(connection?.services.find((service) => service.name === "updater")),
		services: (["gateway", "bridge"] as const).map((target) => {
			const label = serviceName(ctx, target);
			return { target, label, service: connection?.services.find((entry) => entry.name === label) };
		}),
	};
}

/**
 * `zigmini doctor --fix`: restarts the services in `targets` and nothing else. A supervisor that is gone is started first. It
 * takes the running services over, so one that is fine keeps its work, and it starts the others itself: those need no restart.
 */
export async function reviveServices(deps: Deps, ctx: LaunchdContext, targets: readonly RestartTarget[]): Promise<{ readonly failed: readonly RestartTarget[]; readonly changed: boolean }> {
	const text = speaker(deps, ctx);
	const failed: RestartTarget[] = [];
	let changed = false;
	try {
		const win = await windowsDeps(deps, ctx);
		let connection = await connect(win);
		let started: readonly string[] = [];
		if (connection === null) {
			const records = win.saved();
			if (records.length > 0) connection = await bringUp(deps, win);
			if (connection === null) {
				deps.err(text(records.length > 0 ? "supervisorSilent" : "notStarted", { path: join(ctx.paths.logs, "supervisor.log") }));
				return { failed: targets, changed };
			}
			changed = true;
			started = connection.services.filter((service) => service.pid !== null && !records.some((record) => record.process?.pid === service.pid)).map((service) => service.name);
		}
		for (const target of targets) {
			const label = serviceName(ctx, target);
			if (started.includes(label)) {
				deps.out(text("serviceStarted", { label }));
				continue;
			}
			try {
				if (!connection.services.some((service) => service.name === label)) throw new Error(text("doctorServiceMissing"));
				await win.request(connection.record, { action: "restart", name: label });
				changed = true;
				deps.out(text("serviceRestarted", { label }));
			} catch (error) {
				deps.err(text("serviceFailed", { label, error: detailOf(error) }));
				failed.push(target);
			}
		}
		return { failed, changed };
	} catch (error) {
		deps.err(`${detailOf(error)}\n`);
		return { failed: targets, changed };
	}
}

const ENGINE_ANSWER_MS = 5_000;
type ConnectEngine = (options: EngineSocketOptions) => Promise<{ destroy(): void }>;

/** The engines of this home whose pipe still takes a connection. Only WMI knows a command line, and it refuses an SSH session. */
export async function enginesLeft(ctx: LaunchdContext, agentDir: string, connectEngine: ConnectEngine = connectEngineSocket, limitMs = ENGINE_ANSWER_MS): Promise<string[]> {
	const { omo, omoCurrent, run, slotsFile } = ctx.paths;
	const left: string[] = [];
	for (const { slot, engine } of readRegistry(slotsFile)?.slots ?? [{ slot: "a", engine: null } as const]) {
		const binary = engineExecutable(engine === null ? omoCurrent : join(omo, engine), "win32");
		const answer = connectEngine({ socketPath: join(run, `omo-rpc${slotSuffix(slot)}.sock`), binary, agentDir }).then((socket) => {
			socket.destroy();
			return true;
		}, () => false);
		// A pipe that neither answers nor refuses still belongs to an engine.
		if (await Promise.race([answer, Bun.sleep(limitMs).then(() => true)])) left.push(`engine (slot ${slot})`);
	}
	return left;
}

/** What still runs after `zigmini stop`, for the rotate runner: "pid name" of the supervisor and the services, and the engines. */
export async function leftServices(deps: Deps, ctx: LaunchdContext, agentDir: string): Promise<string[]> {
	const win = await windowsDeps(deps, ctx);
	const connection = await connect(win);
	const engines = await win.engines(agentDir);
	if (connection === null) return [...win.saved().flatMap(({ spec, process }) => process !== null && win.alive(process.pid) ? [`${process.pid} ${spec.name}`] : []), ...engines];
	return [`${connection.record.pid} supervisor`, ...connection.services.flatMap(({ name, pid }) => pid === null ? [] : [`${pid} ${name}`]), ...engines];
}

/** The two service lines of `zigmini status`; true when both run. Services outlive a supervisor that is gone (S9), and only it knows their state. */
export async function reportServices(deps: Deps, ctx: LaunchdContext): Promise<boolean> {
	const text = speaker(deps, ctx);
	const view = await inspectServices(deps, ctx);
	if (view.supervisor === null) {
		const win = await windowsDeps(deps, ctx);
		const names = win.saved().filter(({ process }) => process !== null && win.alive(process.pid)).map(({ spec }) => spec.name);
		if (names.length > 0) {
			deps.out(text("supervisorGone", { names: names.join(", ") }));
			return false;
		}
	}
	let healthy = true;
	for (const { label, service } of view.services) {
		if (service?.pid != null) deps.out(text("serviceRunningPid", { label, pid: service.pid }));
		else {
			deps.out(text("serviceDown", { label, exit: service?.lastExit?.code ?? "-" }));
			healthy = false;
		}
	}
	return healthy;
}

/** Runs `act` with the supervisor, starting one that is gone (its services are taken over) unless `running` asks for one that is there. The error as text, or null. */
async function withSupervisor(deps: Deps, ctx: LaunchdContext, act: (win: WindowsDeps, connection: Connection) => Promise<unknown>, running = false): Promise<string | null> {
	const win = await windowsDeps(deps, ctx);
	try {
		const connection = await connect(win) ?? (running ? null : await bringUp(deps, win));
		if (connection === null) return speaker(deps, ctx)(running ? "notStarted" : "supervisorSilent", { path: join(ctx.paths.logs, "supervisor.log") }).trim();
		await act(win, connection);
		return null;
	} catch (error) {
		return detailOf(error);
	}
}

/** A one-shot job beside the services: the update helper and the gateway restarter, which must outlive the gateway. Only a supervised gateway asks for one; a test or checkout gateway must not bring services up. */
export async function runJob(deps: Deps, ctx: LaunchdContext, name: "updater" | "restarter", agent: AgentSpec, config: Readonly<Record<string, string>>): Promise<string | null> {
	return await withSupervisor(deps, ctx, (win, { record }) => win.request(record, { action: "runOnce", spec: serviceSpec(name, agent, ctx.bunPath, config, win.base, "win32") }), true);
}

/**
 * Whether a one-shot job runs (src/cli/launchd.ts updaterJob). Without an answer the saved services tell, as in leftServices: a job
 * outlives its supervisor. A supervisor that runs but does not answer may have started one it has not saved yet.
 */
export async function jobState(deps: Deps, ctx: LaunchdContext, name: "updater"): Promise<HelperJob> {
	const win = await windowsDeps(deps, ctx);
	const connection = await connect(win);
	if (connection !== null) return runs(connection.services.find((service) => service.name === name)) ? "running" : "stopped";
	const left = win.saved().find(({ spec }) => spec.name === name)?.process ?? null;
	if (left !== null && win.alive(left.pid)) return "running";
	const supervisor = win.control();
	return supervisor !== null && win.alive(supervisor.pid) ? "unknown" : "stopped";
}

/** The restarter's own work: the gateway alone, with config.env read again, so the bridges keep the agents' work. */
export async function restartGateway(deps: Deps, ctx: LaunchdContext, config: Readonly<Record<string, string>>): Promise<string | null> {
	return await withSupervisor(deps, ctx, async (win, { record }) => {
		await win.request(record, { action: "restart", name: "gateway", spec: win.services(config).find((spec) => spec.name === "gateway")! });
	});
}

/** The web port the gateway was saved with (src/cli/launchd.ts gatewayPort), or null when it was never started. */
export async function savedPort(deps: Deps, ctx: LaunchdContext): Promise<number | null> {
	const port = (await windowsDeps(deps, ctx)).saved().find(({ spec }) => spec.name === "gateway")?.spec.env.ZGW_PORT;
	return port === undefined ? null : Number(port);
}

/**
 * Bug 841: for the generation handoff, the gateway with config.env read again, because the rest of the update asks the port of that
 * file. `undo` gives the gateway back what it was saved with, so the way back does not depend on the edit.
 */
export async function applyGateway(deps: Deps, ctx: LaunchdContext, config: Readonly<Record<string, string>>): Promise<{ readonly error: string | null; readonly undo: () => Promise<string | null> }> {
	const win = await windowsDeps(deps, ctx);
	const before = win.saved().find(({ spec }) => spec.name === "gateway")?.spec;
	const wanted = win.services(config).find(({ name }) => name === "gateway")!;
	if (before === undefined || sameService(before, wanted, config)) return { error: await restartService(deps, ctx, "gateway"), undo: async () => null };
	const restart = (spec: ServiceSpec) => withSupervisor(deps, ctx, async (_win, { record }) => {
		await win.request(record, { action: "restart", name: "gateway", spec });
		menuStep(win, deps, ctx, Number(spec.env.ZGW_PORT));
	});
	return { error: await restart(wanted), undo: () => restart(before) };
}

/** For the update helper: one service as it was saved. `start` is the same request, because a restart also starts a stopped service. */
export async function restartService(deps: Deps, ctx: LaunchdContext, target: RestartTarget): Promise<string | null> {
	return await withSupervisor(deps, ctx, (win, { record }) => win.request(record, { action: "restart", name: serviceName(ctx, target) }));
}

export async function stopService(deps: Deps, ctx: LaunchdContext, target: RestartTarget): Promise<string | null> {
	return await withSupervisor(deps, ctx, (win, { record }) => win.request(record, { action: "stop", name: serviceName(ctx, target) }));
}

/** For the generation handoff: the bridge of one slot beside the other. A stopped or ended one of that name is replaced. */
export async function startSlot(deps: Deps, ctx: LaunchdContext, record: SlotRecord, config: Readonly<Record<string, string>>): Promise<string | null> {
	const name = bridgeName(record.slot);
	return await withSupervisor(deps, ctx, async (win, connection) => {
		if (connection.services.some((service) => service.name === name)) await win.request(connection.record, { action: "remove", name });
		await win.request(connection.record, { action: "start", spec: serviceSpec(name, slotBridgeSpec(ctx, record, config), ctx.bunPath, config, win.base, "win32") });
	});
}

export async function removeSlot(deps: Deps, ctx: LaunchdContext, slot: RuntimeSlot): Promise<string | null> {
	const name = bridgeName(slot);
	return await withSupervisor(deps, ctx, async (win, connection) => {
		if (connection.services.some((service) => service.name === name)) await win.request(connection.record, { action: "remove", name });
	});
}

/** After an update the supervisor is still the old version's; the new one takes its services over without stopping them (S13). */
export async function renewSupervisor(deps: Deps, ctx: LaunchdContext): Promise<string | null> {
	const win = await windowsDeps(deps, ctx);
	try {
		const previous = (await connect(win))?.record.pid;
		return await bringUp(deps, win, ["--take-over"], previous) === null
			? speaker(deps, ctx)("supervisorSilent", { path: join(ctx.paths.logs, "supervisor.log") }).trim() : null;
	} catch (error) {
		return detailOf(error);
	}
}
