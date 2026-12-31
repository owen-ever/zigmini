import { SCHEMA_TOO_NEW } from "../engine/schema-guard.ts";
import { phonePorts, portNumbers, type SavedAccess } from "../phone-ports.ts";
import { activeRecord, readRegistry } from "../runtime/slots.ts";
import { commandFolder } from "../supervisor/account.ts";
import { accountState, commandStep, inspectServices, loginStep, reviveServices, type ServicesView } from "../supervisor/commands.ts";
import type { DoctorDeps, DoctorItem, DoctorReport, Service, WindowsChecks } from "./doctor.ts";
import { type FirewallState, firewallState, judgeFirewall } from "./windows-firewall.ts";
import { type LaunchdContext, waitReady } from "./launchd.ts";
import { type MessageKey, message, resolveLanguage } from "./messages.ts";

/**
 * Improvement 700: what `zigmini doctor` shows and repairs only on Windows. The supervisor's status takes the place of launchctl,
 * and the account settings (src/supervisor/account.ts) that of the plists. src/cli/doctor.ts loads this file on Windows only.
 */

type Say = (key: MessageKey, values?: Readonly<Record<string, string | number>>) => string;

function speaker(deps: DoctorDeps, ctx: LaunchdContext): Say {
	const lang = resolveLanguage(ctx.paths.home, ctx.env, deps.readText);
	return (key, values) => message(lang, key, values);
}

const detailOf = (error: unknown) => error instanceof Error ? error.message : String(error);

/** Bug 970: an update can leave the supervisor on the old version's code. Everything still works, so only this line tells. */
function versionItems({ supervisor, supervisorVersion: running, updating }: ServicesView, installed: string | null, say: Say): DoctorItem[] {
	if (supervisor === null || (running !== null && running === installed)) return [];
	const item = { id: "supervisor.version", label: say("doctorSupervisorVersionLabel") };
	// Not yet a fault: stopping zigmini now would cut the work that runs, for something the update does itself.
	if (updating) return [{ ...item, status: "info", detail: say("doctorSupervisorUpdating") }];
	const detail = say(running === null ? "doctorSupervisorUnversioned" : "doctorSupervisorOtherVersion", { running: running ?? "-", installed: installed ?? "-" });
	return [{ ...item, status: "warn", detail }];
}

async function serviceItems(deps: DoctorDeps, ctx: LaunchdContext, say: Say, installed: string | null): Promise<DoctorItem[]> {
	const supervisor = { id: "supervisor", label: say("doctorSupervisorLabel") };
	try {
		const view = await inspectServices(deps, ctx);
		return [
			view.supervisor === null ? { ...supervisor, status: "bad", detail: say("doctorSupervisorDown") } : { ...supervisor, status: "ok", detail: `pid ${view.supervisor}` },
			...versionItems(view, installed, say),
			...view.services.map(({ target, label, service }): DoctorItem => {
				const id = `service.${target}`;
				// Not "bad": the services run on without their supervisor, and a restart would cut the agents' work.
				if (view.supervisor === null) return { id, label, status: "warn", detail: say("doctorServiceUnknown") };
				if (service?.pid != null) return { id, label, status: "ok", detail: `pid ${service.pid}` };
				return { id, label, status: "bad", detail: say("doctorServiceDown", { exit: service?.lastExit?.code ?? "-" }) };
			}),
		];
	} catch (error) {
		return [{ ...supervisor, status: "bad", detail: detailOf(error) }];
	}
}

/** The active slot's own port: after an update the bridge may be the second slot's. A record that does not parse is told by serviceItems. */
function bridgePort(ctx: LaunchdContext): number {
	try {
		const registry = readRegistry(ctx.paths.slotsFile);
		return registry === null ? ctx.paths.ports.bridge : activeRecord(registry).port;
	} catch {
		return ctx.paths.ports.bridge;
	}
}

/** Asked only while the gateway has no engine: tells a bridge that must be restarted from one whose agents still work. */
async function engineItems(checks: WindowsChecks, say: Say, omo: string | null, bridgeOpen: boolean): Promise<DoctorItem[]> {
	if (omo === "ready" || omo === SCHEMA_TOO_NEW || !bridgeOpen) return [];
	const runs = await checks.bridgeEngine() === "running";
	return [{ id: "bridge.engine", label: say("doctorEngineLabel"), status: runs ? "ok" : "bad", detail: say(runs ? "doctorEngineRuns" : "doctorEngineGone") }];
}

async function accountItems(deps: DoctorDeps, ctx: LaunchdContext, say: Say): Promise<DoctorItem[]> {
	const folder = commandFolder(ctx.paths.home);
	const item = (id: string, label: MessageKey, detail: MessageKey | null): DoctorItem =>
		({ id, label: say(label), status: detail === null ? "ok" : "warn", detail: detail === null ? folder : say(detail) });
	try {
		const { command, path, login } = await accountState(deps, ctx);
		return [
			item("account.command", "doctorCommandLabel", ({ ok: null, missing: "doctorCommandMissing", old: "doctorCommandOld" } as const)[command]),
			item("account.path", "doctorPathLabel", path === null ? "doctorAccountUnknown" : ({ ok: null, missing: "doctorPathMissing", late: "doctorPathLate" } as const)[path]),
			item("account.login", "doctorLoginLabel", login === null ? "doctorAccountUnknown" : ({ ok: null, missing: "doctorLoginMissing", old: "doctorLoginOld" } as const)[login]),
		];
	} catch (error) {
		return [{ id: "account.command", label: say("doctorCommandLabel"), status: "warn", detail: detailOf(error) }];
	}
}

/** The ports phones use with the saved method. None while the phone connection is off: the app port then has only its default number. */
function portsInUse(ctx: LaunchdContext, access: SavedAccess, encryptedPhone: boolean): number[] {
	const { app, appTls } = ctx.paths.ports;
	return portNumbers(phonePorts({ appPort: Number(ctx.env.ZGW_LAN_PORT), access, encryptedPhone, platform: "win32" }), app, appTls);
}

/**
 * Bug 825: a port of an earlier method that zigmini's rules still open. Only the gateway knows whether a phone uses, or waits on, the
 * encrypted port (`encryptedPhone`); while it does not say, that port counts as used. Without a method nobody knows which ports are needed.
 */
function unusedPortItems(ctx: LaunchdContext, access: SavedAccess, state: FirewallState, encryptedPhone: boolean | undefined, say: Say): DoctorItem[] {
	if (access === null || access === "invalid") return [];
	const { unused } = judgeFirewall(portsInUse(ctx, access, encryptedPhone ?? true), state);
	if (unused.length === 0) return [];
	const ports = portsInUse(ctx, access, encryptedPhone ?? false);
	const { allowed } = judgeFirewall(ports, state);
	const about = say(state.view?.on === 0 ? "firewallUnusedOff" : "firewallUnused", { unused: unused.join(", ") });
	const then = say(allowed.length < ports.length ? "firewallUnusedTogether" : "doctorUnusedPortClose", { port: ports.join(", ") });
	return [{ id: "firewall.unused", label: say("doctorUnusedPortLabel"), status: "warn", detail: `${about} ${then}` }];
}

async function firewallItems(ctx: LaunchdContext, checks: WindowsChecks, say: Say): Promise<Pick<WindowsView, "account" | "unusedPorts">> {
	const access = checks.access();
	const ports = portsInUse(ctx, access, false);
	if (ports.length === 0) return { account: [], unusedPorts: () => [] };
	const state = await firewallState(checks.firewall);
	return { account: ruleItem(ports, access, state, say), unusedPorts: (encryptedPhone) => unusedPortItems(ctx, access, state, encryptedPhone, say) };
}

function ruleItem(ports: readonly number[], access: SavedAccess, state: FirewallState, say: Say): DoctorItem[] {
	const item = (status: "ok" | "warn", detail: string): DoctorItem[] => [{ id: "firewall", label: say("doctorFirewallLabel"), status, detail }];
	const port = ports.join(", ");
	const { gate, allowed } = judgeFirewall(ports, state, access === "invalid" ? null : access?.choice);
	if (gate === "public") return item("warn", say("firewallPublic", { where: say("publicSwitchInSettings") }));
	if (allowed.length < ports.length) return item("warn", say("doctorFirewallMissing", { port }));
	if (state.view === null) return item("warn", say("doctorFirewallUnread"));
	const { on, publicPorts } = state.view;
	if (on === 0) return item("ok", say("doctorFirewallOff"));
	return item("ok", publicPorts.length === 0 ? `TCP ${port}` : say("doctorFirewallPublic", { port, open: publicPorts.join(", ") }));
}

export interface WindowsView {
	readonly services: readonly DoctorItem[];
	readonly bridgePort: number;
	readonly engine: (omo: string | null, bridgeOpen: boolean) => Promise<DoctorItem[]>;
	readonly hostsUnknown: string;
	readonly account: readonly DoctorItem[];
	/** Asked after the gateway has said whether a phone uses the encrypted port (DoctorCounts). */
	readonly unusedPorts: (encryptedPhone?: boolean) => DoctorItem[];
}

export async function inspectWindows(deps: DoctorDeps, ctx: LaunchdContext): Promise<WindowsView> {
	const checks = deps.windowsChecks;
	if (checks === undefined) throw new Error("windows_dependencies_missing");
	const say = speaker(deps, ctx);
	const bash = checks.gitBash();
	const firewall = await firewallItems(ctx, checks, say);
	return {
		services: await serviceItems(deps, ctx, say, checks.installedVersion()),
		bridgePort: bridgePort(ctx),
		engine: (omo, bridgeOpen) => engineItems(checks, say, omo, bridgeOpen),
		hostsUnknown: say("doctorHostsUnknown"),
		account: [
			...await accountItems(deps, ctx, say),
			{ id: "git.bash", label: "Git Bash", status: bash === null ? "bad" : "ok", detail: bash ?? say("doctorGitMissing") },
			...firewall.account,
		],
		unusedPorts: firewall.unusedPorts,
	};
}

/** The services `--fix` restarts. The bridge only when it is wrong itself: with its engine running, the gateway alone lost the connection. */
export function windowsTargets(report: DoctorReport): Service[] {
	const has = (id: string, status: DoctorItem["status"]) => report.items.some((item) => item.id === id && item.status === status);
	const gateway = has("service.gateway", "bad") || has("gateway.health", "bad") || has("bridge.engine", "ok");
	const bridge = has("service.bridge", "bad") || has("bridge.port", "bad") || has("bridge.engine", "bad");
	return [...gateway ? ["gateway" as const] : [], ...bridge ? ["bridge" as const] : []];
}

/** `zigmini doctor --fix` after the repairs both systems share (`tidied`). Null when there was nothing to do. */
export async function fixWindows(deps: DoctorDeps, ctx: LaunchdContext, report: DoctorReport, tidied: boolean, note: (text: string) => void): Promise<DoctorReport["fix"] | null> {
	const io = { ...deps, out: note };
	const say = speaker(deps, ctx);
	const wrong = (id: string) => report.items.some((item) => item.id === id && item.status !== "ok");
	let acted = tidied;
	for (const [ids, label, step] of [
		[["account.command", "account.path"], "doctorCommandLabel", commandStep],
		[["account.login"], "doctorLoginLabel", loginStep],
	] as const) {
		if (!ids.some(wrong)) continue;
		acted = true;
		if (await step(io, ctx) === 0) note(say("doctorRepaired", { label: say(label) }));
	}
	if (report.ok && !acted) return null;
	const targets = windowsTargets(report);
	if (targets.length === 0 && !wrong("supervisor") && !acted) deps.err(say("doctorNothingToFix"));
	const { failed, changed } = await reviveServices(io, ctx, targets);
	if (changed) await waitReady(io, ctx, "win32");
	return { targets, failed: failed as readonly Service[] };
}
