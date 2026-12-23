import { join, win32 } from "node:path";
import { FIREWALL_RULE, type FirewallDeps, firewallRuleExists, removeFirewallRule, systemFirewallDeps } from "../cli/firewall.ts";
import { type AgentSpec, type LaunchdContext, type LaunchdDeps, serviceEnvironment, slotBridgeSpec } from "../cli/launchd.ts";
import { type MessageKey, message, resolveLanguage } from "../cli/messages.ts";
import { type Env, type RuntimeSlot, slotSuffix } from "../runtime/paths.ts";
import { activeRecord, readRegistry, type SlotRecord } from "../runtime/slots.ts";
import type { RestartTarget } from "../update/strategy.ts";
import { ACCOUNT_IO, type AccountIo, commandFolder, installCommand, installLoginStart, LOGIN_NAME, removeAccount } from "./account.ts";
import { type ControlRecord, type ControlRequest, readControl, SupervisorRequestError, supervisorRequest } from "./control.ts";
import { type ServiceRecord, type ServiceSpec, type ServiceStatus, serviceSpec } from "./core.ts";
import { launchSupervisor, serviceBase } from "./launch.ts";
import { alive, CONTROL_FILE, endLeftServices, fileStore, LOCK_FILE, STORE_FILE } from "./main.ts";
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
	readonly saved: () => readonly ServiceRecord[];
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
		saved: () => fileStore(join(run, STORE_FILE), home).read(),
		services: (config) => firstServices(ctx, config, base),
		account: ACCOUNT_IO,
		firewall: systemFirewallDeps(),
		base,
	};
}

/** Refuses to guess: a Mac process that asks for the Windows commands without Windows dependencies must not reach a real system. */
async function windowsDeps(deps: Deps, ctx: LaunchdContext): Promise<WindowsDeps> {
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
 * (src/cli/launchd.ts syncBridgePlist has the same exception).
 */
export function sameService(saved: ServiceSpec, wanted: ServiceSpec, config: Readonly<Record<string, string>>): boolean {
	const counts = (key: string) => (/^(ZGW|ZIGMINI)_/.test(key) || key in config) && (wanted.name === "gateway" || !APP_PORT_KEYS.has(key));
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

/** The Run entry keeps the name of launchd's prefix, so a second home with its own prefix has its own entry. */
function loginStep(win: WindowsDeps, deps: Deps, ctx: LaunchdContext): void {
	const { PATH: _macPath, ...env } = serviceEnvironment(ctx, {});
	const { home, logs, launchdPrefix } = ctx.paths;
	try {
		installLoginStart(win.account, { home, bunPath: ctx.bunPath, packageRoot: ctx.packageRoot }, launchdPrefix,
			{ args: [ctx.bunPath, join(ctx.packageRoot, "src", "cli", "main.ts"), "start"], cwd: home, env, log: join(logs, `${LOGIN_NAME}.log`) });
	} catch (error) {
		deps.err(speaker(deps, ctx)("loginStartFailed", { detail: detailOf(error) }));
	}
}

/** `zigmini start` up to the point where the services run; the caller then waits for the gateway's health. */
export async function startServices(deps: Deps, ctx: LaunchdContext, config: Readonly<Record<string, string>>): Promise<number> {
	const win = await windowsDeps(deps, ctx);
	const text = speaker(deps, ctx);
	// The gateway works without these two, so a PC that refuses them still gets its services.
	await commandStep(deps, ctx);
	loginStep(win, deps, ctx);
	const connection = await connect(win) ?? await bringUp(deps, win);
	if (connection === null) {
		deps.err(text("supervisorSilent", { path: join(ctx.paths.logs, "supervisor.log") }));
		return 1;
	}
	for (const spec of win.services(config)) {
		const label = spec.name;
		try {
			if (!runs(connection.services.find((service) => service.name === label))) {
				await win.request(connection.record, { action: "start", spec });
				deps.out(text("serviceStarted", { label }));
				continue;
			}
			const saved = win.saved().find((record) => record.spec.name === label);
			if (saved !== undefined && sameService(saved.spec, spec, config)) {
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
	let ended: readonly string[];
	if (connection === null) ended = await win.endLeft();
	else {
		const { services } = await win.request(connection.record, { action: "stopAll" }) as { readonly services: readonly ServiceStatus[] };
		const left = services.filter((service) => service.pid !== null);
		if (left.length > 0) {
			deps.err(text("servicesLeft", { names: left.map((service) => `${service.name} pid ${service.pid}`).join(", ") }));
			return 1;
		}
		ended = connection.services.filter(runs).map((service) => service.name);
	}
	for (const label of ended) deps.out(text("serviceEnded", { label }));
	if (!uninstall) {
		if (ended.length === 0) deps.out(text("nothingRuns"));
		return 0;
	}
	for (const file of [STORE_FILE, CONTROL_FILE, LOCK_FILE]) deps.remove(join(ctx.paths.run, file));
	deps.remove(ctx.paths.slotsFile);
	const failed = removeAccount(win.account, ctx.paths.home, ctx.paths.launchdPrefix);
	if (failed.length > 0) {
		deps.err(text("accountLeft", { detail: failed.join("; ") }));
		return 1;
	}
	deps.out(text("accountRemoved"));
	if (await firewallRuleExists(win.firewall)) {
		deps.out(text("firewallRemoving"));
		if (!await removeFirewallRule(win.firewall)) deps.err(text("firewallLeft", { rule: FIREWALL_RULE }));
	}
	return 0;
}

/** Restarts services as they were saved; the caller then waits for the gateway's health. */
export async function restartServices(deps: Deps, ctx: LaunchdContext, targets: readonly RestartTarget[]): Promise<number> {
	const win = await windowsDeps(deps, ctx);
	const text = speaker(deps, ctx);
	const connection = await connect(win);
	if (connection === null) {
		deps.err(text("notStarted"));
		return 1;
	}
	for (const target of targets) {
		const label = serviceName(ctx, target);
		try {
			await win.request(connection.record, { action: "restart", name: label });
		} catch (error) {
			deps.err(text("serviceFailed", { label, error: detailOf(error) }));
			return 1;
		}
		deps.out(text("serviceRestarted", { label }));
	}
	return 0;
}

/** The two service lines of `zigmini status`; true when both run. */
export async function reportServices(deps: Deps, ctx: LaunchdContext): Promise<boolean> {
	const connection = await connect(await windowsDeps(deps, ctx));
	const text = speaker(deps, ctx);
	let healthy = true;
	for (const target of ["gateway", "bridge"] as const) {
		const label = serviceName(ctx, target);
		const service = connection?.services.find((entry) => entry.name === label);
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

/** The restarter's own work: the gateway alone, with config.env read again, so the bridges keep the agents' work. */
export async function restartGateway(deps: Deps, ctx: LaunchdContext, config: Readonly<Record<string, string>>): Promise<string | null> {
	return await withSupervisor(deps, ctx, async (win, { record }) => {
		await win.request(record, { action: "restart", name: "gateway", spec: win.services(config).find((spec) => spec.name === "gateway")! });
	});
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
