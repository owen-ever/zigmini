import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { type Env, type RuntimePaths, type RuntimeSlot, runtimeHome, runtimePaths, slotBridgePort, slotSuffix } from "../runtime/paths.ts";
import { basePort, configuredBridgePort, isLocalBridge, namesOtherBridge, nextBridge, parseRegistry, type SlotRecord, type SlotRegistry, slotUrl, writeRegistry } from "../runtime/slots.ts";
import { engine } from "../engine/index.ts";
import { bunInstallDir, type GuardResult, guardMode, guardStart } from "../engine/schema-guard.ts";
import { agentDir } from "../model-accounts.ts";
import { keeperDir } from "../keeper/protocol.ts";
import { type MessageKey, message, resolveLanguage } from "./messages.ts";
import { shortcutAway } from "./desktop-shortcut.ts";
import type { InstallKind } from "../runtime/install-kind.ts";
import { isWindows } from "../runtime/platform.ts";
import { childEnv } from "../runtime/windows-process.ts";
import type { WindowsDeps } from "../supervisor/commands.ts";
import type { HelperJob } from "../update/state.ts";

/**
 * launchd agents for a host install (plan Todo 9): the plist generator and `zigmini start/stop/restart/status`.
 * Everything that touches the system (launchctl, plist files, the health URL, the clock) comes in through
 * `LaunchdDeps`, so tests and a future macOS app can drive the same functions.
 */

export type ServiceName = "gateway" | "watch" | "bridge" | "updater" | "restarter" | "stt" | "tts";
export const RUN_SERVICES = ["bridge", "gateway"] as const satisfies readonly ServiceName[];
export const OWNED_SERVICES = ["gateway", "watch", "bridge", "updater", "restarter", "stt", "tts"] as const satisfies readonly ServiceName[];
export const SCRIPTS: Readonly<Record<(typeof RUN_SERVICES)[number], string>> = { gateway: "src/main.ts", bridge: "host/omo-bridge/bridge.ts" };
export const PROTECTED_FOLDERS = ["Documents", "Desktop", "Downloads"] as const;
export const SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
export const THROTTLE_SECONDS = 10;
export const STOP_WAIT_MS = 15_000;
export const KILL_WAIT_MS = 2_000;
/** Bug 104: reconnect recovery reopens every work session, so a gateway can need minutes; the same 600 s as deploy.sh. */
export const HEALTH_WAIT_MS = 600_000;
/** Bug 104: a busy gateway answered /api/health after 5.5-6.6 s, past the old 3 s (here) and 5 s (migrate-run) limits. */
export const HEALTH_REQUEST_MS = 15_000;
export const PROGRESS_EVERY_MS = 30_000;
export const DIAGNOSTIC_EVERY_MS = 10_000;
export const LEGACY_REFUSAL = "이 맥은 옛 실행 방식입니다. `zigmini migrate`를 쓰세요";

export interface LaunchdContext {
	readonly packageRoot: string;
	readonly bunPath: string;
	readonly paths: RuntimePaths;
	readonly env: Env;
	readonly userHome: string;
	readonly uid: number;
}

export type ExistingAgent = { readonly kind: "missing" } | { readonly kind: "present"; readonly args: readonly string[] | null };

export interface CommandOutput { readonly code: number; readonly stdout: string; readonly stderr: string }

export interface HealthSummary { readonly status: number; readonly omo: string | null; readonly voice: string | null }

export interface LaunchdDeps {
	readonly launchctl: (args: readonly string[]) => CommandOutput;
	readonly readAgent: (plist: string) => ExistingAgent;
	readonly readText: (path: string) => string | null;
	readonly writeText: (path: string, text: string) => void;
	readonly remove: (path: string) => void;
	readonly mkdir: (path: string) => void;
	readonly health: (url: string) => Promise<HealthSummary | null>;
	readonly alive: (pid: number) => boolean;
	readonly children: (pid: number) => readonly number[];
	/** The running processes whose command line contains `part`. */
	readonly running: (part: string) => readonly number[];
	/** The command line of a running process, or null when it is gone. */
	readonly command: (pid: number) => string | null;
	/** Sends a signal; a process that is already gone is not an error. */
	readonly signal: (pid: number, signal: "SIGTERM" | "SIGKILL") => void;
	readonly sleep: (ms: number) => Promise<void>;
	readonly now: () => number;
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
	/** Bug 73 guard before the bridge starts; `env` is the process environment overlaid with config.env. */
	readonly schemaGuard?: (env: Env, paths: RuntimePaths) => GuardResult;
	/** Windows only (improvement 700): the supervisor and the account settings, which stand in for launchctl and the plists. */
	readonly windows?: (ctx: LaunchdContext) => Promise<WindowsDeps>;
}

export class ConfigEnvError extends Error {}

/** Improvement 700: every command that would call launchctl goes here on Windows instead. Loaded there only, because src/supervisor/ imports this file. */
const windowsCommands = () => import("../supervisor/commands.ts");

export function agentLabel(prefix: string, name: ServiceName): string {
	return `${prefix}.${name}`;
}

/** Improvement 77: the launchd label of a slot bridge. Slot `a` keeps the bridge label of before. */
export function slotLabel(prefix: string, slot: RuntimeSlot): string {
	return `${agentLabel(prefix, "bridge")}${slotSuffix(slot)}`;
}

export function slotBridgeSpec(ctx: LaunchdContext, record: SlotRecord, config: Readonly<Record<string, string>>): AgentSpec {
	const root = record.snapshot ?? ctx.packageRoot;
	return {
		label: slotLabel(ctx.paths.launchdPrefix, record.slot),
		args: [ctx.bunPath, join(root, SCRIPTS.bridge)],
		workingDirectory: ctx.paths.home,
		env: { ...serviceEnvironment(ctx, config), ZGW_RUNTIME_SLOT: record.slot, ZGW_OMO_PORT: String(record.port),
			...(record.engine === null ? {} : { ZGW_RUNTIME_ENGINE: record.engine }) },
		log: join(ctx.paths.logs, `bridge${slotSuffix(record.slot)}.log`),
	};
}

/** Improvement 77: the bridge agents of this home; one per runtime slot, or the single bridge label without a slot registry. */
export function bridgeAgents(deps: Pick<LaunchdDeps, "readText">, ctx: LaunchdContext): { readonly label: string; readonly record: SlotRecord | null }[] {
	const text = deps.readText(ctx.paths.slotsFile);
	let registry: SlotRegistry | null = null;
	try {
		registry = text === null ? null : parseRegistry(JSON.parse(text));
	} catch {
		registry = null;
	}
	if (registry === null) return [{ label: agentLabel(ctx.paths.launchdPrefix, "bridge"), record: null }];
	return [...registry.slots].sort((x, y) => Number(y.state === "active") - Number(x.state === "active"))
		.map((record) => ({ label: slotLabel(ctx.paths.launchdPrefix, record.slot), record }));
}

/** The agent label to check or restart for a service: for the bridge, the active slot's agent first. */
export function serviceLabels(deps: Pick<LaunchdDeps, "readText">, ctx: LaunchdContext, name: ServiceName): readonly string[] {
	return name === "bridge" ? bridgeAgents(deps, ctx).map((agent) => agent.label) : [agentLabel(ctx.paths.launchdPrefix, name)];
}

export function plistPath(userHome: string, label: string): string {
	return join(userHome, "Library", "LaunchAgents", `${label}.plist`);
}

/** Bun's install root: the folder above install/global when this package is a global install, else BUN_INSTALL, else the bun binary's grandparent. */
export function bunInstallRoot(packageRoot: string, bunPath: string, env: Env, platform: string = process.platform): string {
	const global = (isWindows(platform) ? /^(.+)[\\/]install[\\/]global[\\/]node_modules[\\/]zigmini$/ : /^(.+)\/install\/global\/node_modules\/zigmini$/).exec(packageRoot);
	if (global) return global[1]!;
	return env.BUN_INSTALL || dirname(dirname(bunPath));
}

/** `KEY=VALUE` lines; blank lines and `#` comments are skipped. `broken` is the number of the first line that is neither. */
export function readConfigEnv(text: string): { readonly values: Record<string, string>; readonly broken: number | null } {
	const values: Record<string, string> = {};
	let broken: number | null = null;
	const lines = text.split("\n");
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!.trim();
		if (line === "" || line.startsWith("#")) continue;
		const at = line.indexOf("=");
		const key = line.slice(0, at);
		if (at < 1 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) broken ??= i + 1;
		else values[key] = line.slice(at + 1);
	}
	return { values, broken };
}

/** The settings of config.env. A bad line throws with its number only (values may be secrets). */
export function parseConfigEnv(text: string): Record<string, string> {
	const { values, broken } = readConfigEnv(text);
	if (broken !== null) throw new ConfigEnvError(`config.env ${broken}번째 줄이 KEY=VALUE 형식이 아닙니다`);
	return values;
}

export function badPort(paths: RuntimePaths): string | null {
	const names = { web: "ZGW_PORT", app: "ZGW_LAN_PORT", appTls: "ZGW_LAN_TLS_PORT", bridge: "ZGW_OMO_PORT", stt: "ZGW_STT_PORT", tts: "ZGW_TTS_PORT" } as const;
	for (const [key, name] of Object.entries(names) as [keyof typeof names, string][]) {
		const port = paths.ports[key];
		if (!Number.isInteger(port) || port < 1 || port > 65535) return name;
	}
	return null;
}

export function serviceEnvironment(ctx: LaunchdContext, config: Readonly<Record<string, string>>): Record<string, string> {
	const { paths } = ctx;
	const env: Record<string, string> = {
		ZIGMINI_HOME: paths.home,
		ZIGMINI_LAUNCHD_PREFIX: paths.launchdPrefix,
		ZGW_PORT: String(paths.ports.web),
		ZGW_OMO_PORT: String(paths.ports.bridge),
		ZGW_STT_PORT: String(paths.ports.stt),
		ZGW_TTS_PORT: String(paths.ports.tts),
		PATH: `${dirname(ctx.bunPath)}:${SYSTEM_PATH}`,
		BUN_INSTALL: bunInstallRoot(ctx.packageRoot, ctx.bunPath, ctx.env),
	};
	// The app (LAN) port stays off unless it was asked for; setup (Todo 10/27) writes it to config.env.
	if (ctx.env.ZGW_LAN_PORT) env.ZGW_LAN_PORT = String(paths.ports.app);
	if (ctx.env.ZGW_LAN_TLS_PORT) env.ZGW_LAN_TLS_PORT = String(paths.ports.appTls);
	return { ...env, ...config };
}

export interface AgentSpec {
	readonly label: string;
	readonly args: readonly string[];
	readonly workingDirectory: string;
	readonly env: Readonly<Record<string, string>>;
	readonly log: string;
	/** No KeepAlive, so a failed run is not restarted. launchd still runs the job at every login while its plist is there (bug 706). */
	readonly oneShot?: boolean;
	/** launchd starts the job again this many seconds after the last start (the service watch). */
	readonly everySeconds?: number;
}

export const UPDATER_COMMAND = "_update-helper";

export function updaterSpec(ctx: LaunchdContext, config: Readonly<Record<string, string>>): AgentSpec {
	return {
		label: agentLabel(ctx.paths.launchdPrefix, "updater"),
		args: [ctx.bunPath, join(ctx.packageRoot, "src/cli/main.ts"), UPDATER_COMMAND],
		workingDirectory: ctx.paths.home,
		env: serviceEnvironment(ctx, config),
		log: join(ctx.paths.logs, "updater.log"),
		oneShot: true,
	};
}

export const GATEWAY_RESTART_ARG = "restart-gateway";

/** Web onboarding todo 12: the one-shot job that restarts only the gateway (restartGatewayJob, run by this file). */
export function restarterSpec(ctx: LaunchdContext, config: Readonly<Record<string, string>>): AgentSpec {
	return {
		label: agentLabel(ctx.paths.launchdPrefix, "restarter"),
		args: [ctx.bunPath, join(ctx.packageRoot, "src/cli/launchd.ts"), GATEWAY_RESTART_ARG],
		workingDirectory: ctx.paths.home,
		env: serviceEnvironment(ctx, config),
		log: join(ctx.paths.logs, "restarter.log"),
		oneShot: true,
	};
}

export const WATCH_ARG = "watch-services";

/**
 * The service watch (src/cli/service-watch.ts): KeepAlive restarts a job that ended, but nothing in launchd brings back a job
 * whose registration is gone, so a third job looks after the other two. The program is this file, not service-watch.ts: an
 * older version that an update rolled back to still has it and ends at once on the unknown argument.
 */
export function watchSpec(ctx: LaunchdContext, config: Readonly<Record<string, string>>): AgentSpec {
	return {
		label: agentLabel(ctx.paths.launchdPrefix, "watch"),
		args: [ctx.bunPath, join(ctx.packageRoot, "src/cli/launchd.ts"), WATCH_ARG],
		workingDirectory: ctx.paths.home,
		env: serviceEnvironment(ctx, config),
		log: join(ctx.paths.logs, "watch.log"),
		oneShot: true,
		everySeconds: 60,
	};
}

/** The port a Mac service is registered with, read from its plist as plistXml writes it; null without a plist. */
export function registeredPort(deps: Pick<LaunchdDeps, "readText">, ctx: LaunchdContext, name: (typeof RUN_SERVICES)[number]): number | null {
	const plist = deps.readText(plistPath(ctx.userHome, serviceLabels(deps, ctx, name)[0]!)) ?? "";
	const found = new RegExp(`<key>${name === "gateway" ? "ZGW_PORT" : "ZGW_OMO_PORT"}</key>\\s*<string>(\\d+)</string>`).exec(plist);
	return found === null ? null : Number(found[1]);
}

/** Bug 841: where the gateway answers now, which is not the port of a config.env that was edited after its start. */
export async function gatewayPort(deps: LaunchdDeps, ctx: LaunchdContext, platform: string = process.platform): Promise<number> {
	const registered = isWindows(platform) ? await (await windowsCommands()).savedPort(deps, ctx) : registeredPort(deps, ctx, "gateway");
	return registered ?? ctx.paths.ports.web;
}

export interface BridgePlan {
	/** ZGW_OMO_PORT after the command, for the gateway and for a bridge without a slot record. */
	readonly port: number;
	/** The bridge gets another address, so the gateway has to start again as well. */
	readonly moves: boolean;
	/** The slot record with the new port, when there is one to save. */
	readonly registry: SlotRegistry | null;
	/** Why the port that was asked for has to wait. */
	readonly held: { readonly key: MessageKey; readonly wanted: number } | null;
}

/**
 * Bug 842: the bridge follows ZGW_OMO_PORT of config.env although run/runtime-slots.json has a port saved. The bridge and the gateway
 * must agree on the port, so it changes only in a command that starts both again, and only while one bridge runs.
 */
export function bridgePlan(deps: Pick<LaunchdDeps, "readText">, ctx: LaunchdContext, config: Readonly<Record<string, string>>, withBridge: boolean): BridgePlan {
	const slots = bridgeAgents(deps, ctx).flatMap(({ record }) => record ?? []);
	const next = nextBridge(slots);
	const port = (next === undefined ? registeredPort(deps, ctx, "bridge") : basePort(next)) ?? ctx.paths.ports.bridge;
	// Without a slot record the terminal's port counts too, as at the first start.
	const wanted = configuredBridgePort(config) ?? (next === undefined && withBridge ? ctx.paths.ports.bridge : null);
	if (wanted === null || wanted === port) return { port, moves: false, registry: null, held: null };
	const key = namesOtherBridge(config, wanted) ? "bridgePortUrl" : slots.length > 1 ? "bridgePortUpdating" : withBridge ? null : "bridgePortGateway";
	if (key !== null) return { port, moves: false, registry: null, held: { key, wanted } };
	return { port: wanted, moves: true, registry: next === undefined ? null : { schema: 1, slots: [{ ...next, port: slotBridgePort(wanted, next.slot) }] }, held: null };
}

/** Carries the plan out right before the services start again: the new port is saved, or the user hears why it is not used yet. */
export function followBridgePort(deps: Pick<LaunchdDeps, "readText" | "out">, ctx: LaunchdContext, { port, registry, held }: BridgePlan): void {
	if (registry !== null) writeRegistry(ctx.paths.slotsFile, registry);
	if (held !== null) deps.out(message(resolveLanguage(ctx.paths.home, ctx.env, deps.readText), held.key, { port, wanted: held.wanted }));
}

/**
 * The gateway with the bridge port of `port`. It compares ZGW_OMO_URL with that port to know its own bridge (src/omo/generations.ts),
 * so a ZGW_OMO_URL that was edited together with the port waits together with it.
 */
export function gatewaySpec(ctx: LaunchdContext, config: Readonly<Record<string, string>>, port: number): AgentSpec {
	const spec = agentSpec(ctx, "gateway", config);
	const { bridge } = ctx.paths.ports;
	const waits = port !== bridge && isLocalBridge(spec.env.ZGW_OMO_URL ?? "", slotUrl({ port: bridge }));
	return { ...spec, env: { ...spec.env, ZGW_OMO_PORT: String(port), ...(waits ? { ZGW_OMO_URL: slotUrl({ port }) } : {}) } };
}

/** The bridge agent `zigmini start` runs: the active runtime slot's agent, else the single bridge label with `port`. */
function bridgeSpec(deps: Pick<LaunchdDeps, "readText">, ctx: LaunchdContext, config: Readonly<Record<string, string>>, port: number): AgentSpec {
	const active = bridgeAgents(deps, ctx)[0]?.record ?? null;
	if (active !== null) return slotBridgeSpec(ctx, active, config);
	const spec = agentSpec(ctx, "bridge", config);
	return { ...spec, env: { ...spec.env, ZGW_OMO_PORT: String(port) } };
}

export function agentSpec(ctx: LaunchdContext, name: (typeof RUN_SERVICES)[number], config: Readonly<Record<string, string>>): AgentSpec {
	return {
		label: agentLabel(ctx.paths.launchdPrefix, name),
		args: [ctx.bunPath, join(ctx.packageRoot, SCRIPTS[name])],
		workingDirectory: ctx.paths.home,
		env: serviceEnvironment(ctx, config),
		log: join(ctx.paths.logs, `${name}.log`),
	};
}

function xml(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

export function plistXml(spec: AgentSpec): string {
	const string = (value: string) => `<string>${xml(value)}</string>`;
	const env = Object.keys(spec.env).sort().map((key) => `\t\t<key>${xml(key)}</key>\n\t\t${string(spec.env[key]!)}`).join("\n");
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	${string(spec.label)}
	<key>ProgramArguments</key>
	<array>
${spec.args.map((arg) => `\t\t${string(arg)}`).join("\n")}
	</array>
	<key>WorkingDirectory</key>
	${string(spec.workingDirectory)}
	<key>EnvironmentVariables</key>
	<dict>
${env}
	</dict>
	<key>RunAtLoad</key>
	<true/>
${spec.everySeconds === undefined ? "" : `	<key>StartInterval</key>
	<integer>${spec.everySeconds}</integer>
`}${spec.oneShot ? "" : `	<key>KeepAlive</key>
	<dict>
		<key>SuccessfulExit</key>
		<false/>
	</dict>
	<key>ThrottleInterval</key>
	<integer>${THROTTLE_SECONDS}</integer>
`}	<key>StandardOutPath</key>
	${string(spec.log)}
	<key>StandardErrorPath</key>
	${string(spec.log)}
</dict>
</plist>
`;
}

export function protectedFolder(packageRoot: string, userHome: string): string | null {
	for (const name of PROTECTED_FOLDERS) {
		const folder = join(userHome, name);
		if (packageRoot === folder || packageRoot.startsWith(`${folder}/`)) return folder;
	}
	return null;
}

/**
 * Whether the plist at a label belongs to this package. A gateway or bridge plist is ours only when its
 * ProgramArguments run this package's script; any other agent is ours when an argument lies inside the package, or for
 * the voice agents (Todo 26) inside the voice folder of this home.
 */
export function ownership(existing: ExistingAgent, ctx: LaunchdContext, name: ServiceName): "missing" | "ours" | "foreign" {
	if (existing.kind === "missing") return "missing";
	if (existing.args === null) return "foreign";
	if (name === "bridge" && existing.args.some((arg) => arg.startsWith(`${ctx.paths.generations}/`) && arg.endsWith(`/${SCRIPTS.bridge}`))) return "ours";
	if (name === "gateway" || name === "bridge") return existing.args.includes(join(ctx.packageRoot, SCRIPTS[name])) ? "ours" : "foreign";
	const voice = name === "stt" || name === "tts" ? `${ctx.paths.voice}/` : null;
	return existing.args.some((arg) => arg.startsWith(`${ctx.packageRoot}/`) || (voice !== null && arg.startsWith(voice))) ? "ours" : "foreign";
}

/** launchctl's exit code for a job launchd does not have. Any other failure (112: no such user domain) says nothing about the job. */
const NO_SUCH_JOB = 113;

/**
 * `path` is the plist launchd registered the job from; null when the job is not loaded or its print has no such line. `known`:
 * launchd answered, with the job or with the word that it has none.
 */
interface AgentState { readonly loaded: boolean; readonly known: boolean; readonly pid: number | null; readonly lastExit: string | null; readonly path: string | null }

export function agentState(deps: LaunchdDeps, ctx: LaunchdContext, label: string): AgentState {
	const printed = deps.launchctl(["print", `gui/${ctx.uid}/${label}`]);
	if (printed.code !== 0) return { loaded: false, known: printed.code === NO_SUCH_JOB, pid: null, lastExit: null, path: null };
	const pid = /^\s*pid = (\d+)$/m.exec(printed.stdout);
	const lastExit = /^\s*last exit code = (.+)$/m.exec(printed.stdout);
	// One tab: the job's own entry. Inner blocks (endpoints, spawn type) indent theirs further.
	const path = /^\tpath = (.+)$/m.exec(printed.stdout);
	return { loaded: true, known: true, pid: pid ? Number(pid[1]) : null, lastExit: lastExit ? lastExit[1]!.trim() : null, path: path ? path[1]!.trim() : null };
}

/**
 * Why these jobs must be left as they are, or null. launchd knows a job by its label alone, so a command run with another
 * HOME finds this user's jobs under the same labels; only the plist a job was registered from tells whose it is.
 */
export function registeredElsewhere(deps: LaunchdDeps, ctx: LaunchdContext, labels: readonly string[]): string | null {
	const taken = labels.flatMap((label) => {
		const { path } = agentState(deps, ctx, label);
		return path === null || path === plistPath(ctx.userHome, label) ? [] : [{ label, path }];
	});
	if (taken.length === 0) return null;
	const lang = resolveLanguage(ctx.paths.home, ctx.env, deps.readText);
	return taken.map(({ label, path }) => message(lang, "registeredElsewhere", { label, path, uid: ctx.uid })).join("\n");
}

function heldElsewhere(deps: LaunchdDeps, ctx: LaunchdContext, names: readonly ServiceName[]): boolean {
	const reason = registeredElsewhere(deps, ctx, names.flatMap((name) => serviceLabels(deps, ctx, name)));
	if (reason !== null) deps.err(`${reason}\n`);
	return reason !== null;
}

function foreignAgents(deps: LaunchdDeps, ctx: LaunchdContext, names: readonly ServiceName[]): string[] {
	const refused: string[] = [];
	for (const name of names) {
		for (const label of serviceLabels(deps, ctx, name)) {
			const path = plistPath(ctx.userHome, label);
			if (ownership(deps.readAgent(path), ctx, name) === "foreign") refused.push(path);
		}
	}
	return refused;
}

function refuse(deps: LaunchdDeps, refused: readonly string[]): number {
	deps.err(`${LEGACY_REFUSAL}\n${refused.map((path) => `  이 패키지가 만든 plist가 아닙니다: ${path}\n`).join("")}`);
	return 1;
}

function prepare(deps: LaunchdDeps, ctx: LaunchdContext): Record<string, string> | number {
	const folder = protectedFolder(ctx.packageRoot, ctx.userHome);
	if (folder !== null) {
		deps.err(`${ctx.packageRoot} 는 macOS 보호 폴더(${folder}) 안이라 launchd가 실행하지 못합니다. 패키지를 다른 곳에 설치하세요.\n`);
		return 1;
	}
	const port = badPort(ctx.paths);
	if (port !== null) {
		deps.err(`${port} 값이 1~65535 사이의 정수가 아닙니다.\n`);
		return 2;
	}
	const text = deps.readText(join(ctx.paths.home, "config.env"));
	try {
		return text === null ? {} : parseConfigEnv(text);
	} catch (error) {
		deps.err(`${(error as ConfigEnvError).message}\n`);
		return 1;
	}
}

export async function bootstrap(deps: LaunchdDeps, ctx: LaunchdContext, plist: string): Promise<CommandOutput> {
	// Right after a bootout launchd can still be tearing the old job down and answers 5 (I/O error); retry briefly.
	let result = deps.launchctl(["bootstrap", `gui/${ctx.uid}`, plist]);
	for (let attempt = 1; result.code !== 0 && attempt < 10; attempt++) {
		await deps.sleep(500);
		result = deps.launchctl(["bootstrap", `gui/${ctx.uid}`, plist]);
	}
	return result;
}

export function healthUrl(ctx: LaunchdContext): string {
	return `http://127.0.0.1:${ctx.paths.ports.web}/api/health`;
}

export async function waitReady(deps: LaunchdDeps, ctx: LaunchdContext, platform: string = process.platform, limitMs: number = HEALTH_WAIT_MS): Promise<boolean> {
	const lang = resolveLanguage(ctx.paths.home, ctx.env, deps.readText);
	const started = deps.now();
	const deadline = started + limitMs;
	let report = started + PROGRESS_EVERY_MS;
	let diagnose = started + DIAGNOSTIC_EVERY_MS;
	let disconnectedSince: number | null = null;
	// The first engine start on Windows waits for the virus scanner, so a repair is advised only after the bridge's own limit.
	const repairAfter = isWindows(platform) ? 60_000 : DIAGNOSTIC_EVERY_MS;
	for (;;) {
		const health = await deps.health(healthUrl(ctx));
		if (health?.omo === "ready") return true;
		const now = deps.now();
		if (now >= deadline) return false;
		if (health?.omo === "disconnected") disconnectedSince ??= now;
		else disconnectedSince = null;
		if (now >= diagnose) {
			if (health === null) {
				if (!isWindows(platform)) {
					const state = agentState(deps, ctx, agentLabel(ctx.paths.launchdPrefix, "gateway"));
					deps.out(message(lang, "launchState", { state: message(lang, state.pid !== null ? "running" : state.loaded ? "stopped" : "unloaded"), pid: state.pid ?? "-", exit: state.lastExit ?? "?" }));
				}
				deps.out(message(lang, "logLine", { service: "gateway", line: lastLogLine(deps, join(ctx.paths.logs, "gateway.log"), lang) }));
			} else if (disconnectedSince !== null && now - disconnectedSince >= repairAfter) {
				const bridge = bridgeAgents(deps, ctx)[0];
				const file = `bridge${bridge?.record ? slotSuffix(bridge.record.slot) : ""}.log`;
				deps.out(message(lang, "logLine", { service: "bridge", line: lastLogLine(deps, join(ctx.paths.logs, file), lang) }));
				deps.out(message(lang, "engineRepair"));
			}
			diagnose = now + DIAGNOSTIC_EVERY_MS;
		}
		if (now >= report) {
			deps.out(message(lang, "readyProgress", { seconds: Math.round((now - started) / 1000), health: health === null ? message(lang, "noHealth") : `HTTP ${health.status}, omo=${health.omo ?? "?"}` }));
			report += PROGRESS_EVERY_MS;
		}
		await deps.sleep(1000);
	}
}

function lastLogLine(deps: LaunchdDeps, path: string, lang: import("./messages.ts").Language): string {
	const text = deps.readText(path)?.trimEnd();
	return text ? text.slice(text.lastIndexOf("\n") + 1) : message(lang, "noLog");
}

async function finishReady(deps: LaunchdDeps, ctx: LaunchdContext, platform: string = process.platform): Promise<number> {
	const lang = resolveLanguage(ctx.paths.home, ctx.env, deps.readText);
	deps.out(message(lang, "readyWait", { seconds: HEALTH_WAIT_MS / 1000, url: healthUrl(ctx) }));
	if (await waitReady(deps, ctx, platform)) {
		deps.out(message(lang, "readyDone", { port: ctx.paths.ports.web }));
		return 0;
	}
	deps.err(message(lang, "readyFailed", { seconds: HEALTH_WAIT_MS / 1000, path: ctx.paths.logs }));
	return 1;
}

/** A refused schema guard starts the gateway alone, so its health can report schema_too_new. */
export function servicesToStart(guard: GuardResult | undefined): readonly (typeof RUN_SERVICES)[number][] {
	return guard?.refuse === true ? ["gateway"] : RUN_SERVICES;
}

export function reportSchema(deps: LaunchdDeps, guard: GuardResult | undefined): void {
	if (guard?.log != null) deps.err(`${guard.log}\n`);
}

export function schemaRefused(deps: LaunchdDeps, ctx: LaunchdContext): number {
	deps.err(`브리지를 시작하지 않았습니다. 게이트웨이 health(${healthUrl(ctx)})가 omo=schema_too_new를 보입니다.\n`);
	return 1;
}

/**
 * Brings one agent to `spec`: launchd reads a plist only at bootstrap, so a changed one is written and registered again. An
 * unchanged agent that is loaded is only kickstarted, with `kill` also while it runs.
 */
export async function applyAgent(deps: LaunchdDeps, ctx: LaunchdContext, spec: AgentSpec, kill: boolean): Promise<CommandOutput & { readonly kicked: boolean }> {
	const path = plistPath(ctx.userHome, spec.label);
	const target = `gui/${ctx.uid}/${spec.label}`;
	const text = plistXml(spec);
	const changed = deps.readText(path) !== text;
	const { loaded } = agentState(deps, ctx, spec.label);
	if (loaded && !changed) return { ...deps.launchctl(["kickstart", ...(kill ? ["-k"] : []), target]), kicked: true };
	if (loaded) deps.launchctl(["bootout", target]);
	if (changed) deps.writeText(path, text);
	return { ...await bootstrap(deps, ctx, path), kicked: false };
}

const runSpec = (deps: Pick<LaunchdDeps, "readText">, ctx: LaunchdContext, name: (typeof RUN_SERVICES)[number], config: Readonly<Record<string, string>>, port: number) =>
	name === "bridge" ? bridgeSpec(deps, ctx, config, port) : gatewaySpec(ctx, config, port);

export async function startCommand(deps: LaunchdDeps, ctx: LaunchdContext, platform: string = process.platform): Promise<number> {
	const config = prepare(deps, ctx);
	if (typeof config === "number") return config;
	if (isWindows(platform)) {
		const guard = deps.schemaGuard?.({ ...ctx.env, ...config }, ctx.paths);
		reportSchema(deps, guard);
		deps.mkdir(ctx.paths.logs);
		const code = await (await windowsCommands()).startServices(deps, ctx, config);
		if (code !== 0) return code;
		// A refused bridge ends by itself with exit 0 (the same guard runs in it), so the supervisor leaves it off.
		return guard?.refuse ? schemaRefused(deps, ctx) : await finishReady(deps, ctx, platform);
	}
	const refused = foreignAgents(deps, ctx, RUN_SERVICES);
	if (refused.length > 0) return refuse(deps, refused);
	if (heldElsewhere(deps, ctx, RUN_SERVICES)) return 1;
	const guard = deps.schemaGuard?.({ ...ctx.env, ...config }, ctx.paths);
	reportSchema(deps, guard);
	deps.mkdir(ctx.paths.logs);
	deps.mkdir(join(ctx.userHome, "Library", "LaunchAgents"));
	const names = servicesToStart(guard);
	const plan = bridgePlan(deps, ctx, config, names.includes("bridge"));
	followBridgePort(deps, ctx, plan);
	for (const name of names) {
		const spec = runSpec(deps, ctx, name, config, plan.port);
		const { code, stderr, kicked } = await applyAgent(deps, ctx, spec, plan.moves && name === "gateway");
		if (code !== 0) {
			deps.err(`${spec.label} ${kicked ? "시작" : "등록"} 실패: ${stderr.trim()}\n`);
			return 1;
		}
		deps.out(kicked ? `실행 중: ${spec.label}\n` : `등록됨: ${spec.label} (${plistPath(ctx.userHome, spec.label)})\n`);
	}
	return guard?.refuse ? schemaRefused(deps, ctx) : await finishReady(deps, ctx);
}

// Collected before bootout: once the agent is gone its children are reparented and no longer found under its pid.
function withDescendants(deps: LaunchdDeps, pid: number): number[] {
	const found = [pid];
	for (let i = 0; i < found.length; i++) found.push(...deps.children(found[i]!));
	return found;
}

interface StopTarget { readonly label: string; readonly pid: number; readonly command: string | null }

/** A process of this installation: its command line runs a file inside the package or inside ZIGMINI_HOME. */
export function ownProcess(command: string | null, ctx: LaunchdContext): boolean {
	return command !== null && (command.includes(`${ctx.packageRoot}/`) || command.includes(`${ctx.paths.home}/`));
}

/**
 * Bug 52 (Todo 52): bootout signals only the agent and its process group, but the OMO RPC host is spawned detached (its
 * own session), so it and its child outlive the bridge. Each own process still alive gets SIGTERM, then SIGKILL after
 * STOP_WAIT_MS. A process is signaled only while its command line is the one seen before bootout (no reused PID).
 */
function signalOwn(deps: LaunchdDeps, ctx: LaunchdContext, targets: readonly StopTarget[], signal: "SIGTERM" | "SIGKILL"): void {
	for (const target of targets) {
		if (ownProcess(target.command, ctx) && deps.command(target.pid) === target.command) deps.signal(target.pid, signal);
	}
}

async function waitGone(deps: LaunchdDeps, targets: readonly StopTarget[], ms: number): Promise<StopTarget[]> {
	const deadline = deps.now() + ms;
	let left = targets.filter(({ pid }) => deps.alive(pid));
	while (left.length > 0 && deps.now() < deadline) {
		await deps.sleep(500);
		left = left.filter(({ pid }) => deps.alive(pid));
	}
	return left;
}

export async function stopCommand(deps: LaunchdDeps, ctx: LaunchdContext, uninstall: boolean, platform: string = process.platform): Promise<number> {
	if (isWindows(platform)) return await (await windowsCommands()).stopServices(deps, ctx, uninstall);
	// The watch goes right after the gateway: a gateway that has just started registers the watch (ensureWatchAgent), so a watch
	// booted out before it could come back and undo the stop. Its 10-second second look keeps it from acting in between.
	const names: readonly ServiceName[] = uninstall ? OWNED_SERVICES : ["gateway", "watch", "bridge"];
	const refused = foreignAgents(deps, ctx, names);
	if (refused.length > 0) return refuse(deps, refused);
	if (heldElsewhere(deps, ctx, names)) return 1;
	const pids: StopTarget[] = [];
	for (const label of names.flatMap((name) => serviceLabels(deps, ctx, name))) {
		const path = plistPath(ctx.userHome, label);
		const present = deps.readAgent(path).kind !== "missing";
		const state = agentState(deps, ctx, label);
		if (state.loaded) {
			if (state.pid !== null) for (const pid of withDescendants(deps, state.pid)) pids.push({ label, pid, command: deps.command(pid) });
			const out = deps.launchctl(["bootout", `gui/${ctx.uid}/${label}`]);
			if (out.code !== 0) {
				deps.err(`${label} 중지 실패: ${out.stderr.trim()}\n`);
				return 1;
			}
			deps.out(`중지됨: ${label}\n`);
		}
		if (uninstall && present) {
			deps.remove(path);
			deps.out(`삭제됨: ${path}\n`);
		}
	}
	// Bug 704: a command keeper is no descendant of the bridge, so that a shell command survives an update. It ends with its commands here.
	for (const pid of deps.running(`${keeperDir(ctx.paths.run)}/`)) pids.push({ label: "command-keeper", pid, command: deps.command(pid) });
	signalOwn(deps, ctx, pids.filter(({ pid }) => deps.alive(pid)), "SIGTERM");
	const survivors = await waitGone(deps, pids, STOP_WAIT_MS);
	signalOwn(deps, ctx, survivors, "SIGKILL");
	const left = await waitGone(deps, survivors, KILL_WAIT_MS);
	if (left.length > 0) {
		const names = left.map(({ label, pid, command }) => `${label} pid ${pid}${ownProcess(command, ctx) ? "" : " (이 설치의 프로세스가 아니라 신호를 보내지 않음)"}`);
		deps.err(`SIGTERM 뒤 ${STOP_WAIT_MS / 1000}초, SIGKILL 뒤 ${KILL_WAIT_MS / 1000}초가 지나도 남은 프로세스: ${names.join(", ")}\n`);
		return 1;
	}
	if (uninstall && deps.readText(ctx.paths.slotsFile) !== null) deps.remove(ctx.paths.slotsFile);
	if (uninstall) shortcutAway(deps, ctx);
	if (pids.length === 0 && !uninstall) deps.out("실행 중인 에이전트가 없습니다.\n");
	return 0;
}

/** Bug 840: with config.env read again, as `start` does, because the manual tells the user to edit the file and then restart. */
export async function restartCommand(deps: LaunchdDeps, ctx: LaunchdContext, target: string | undefined, platform: string = process.platform): Promise<number> {
	if (target !== undefined && target !== "gateway" && target !== "bridge") {
		deps.err(`알 수 없는 대상: ${target} (gateway 또는 bridge)\n`);
		return 2;
	}
	const config = prepare(deps, ctx);
	if (typeof config === "number") return config;
	const asked: readonly (typeof RUN_SERVICES)[number][] = target === "gateway" || target === "bridge" ? [target] : RUN_SERVICES;
	if (isWindows(platform)) {
		const code = await (await windowsCommands()).restartServices(deps, ctx, asked, config);
		return code === 0 ? await finishReady(deps, ctx, platform) : code;
	}
	const plan = bridgePlan(deps, ctx, config, asked.includes("bridge"));
	const names = plan.moves ? RUN_SERVICES : asked;
	const refused = foreignAgents(deps, ctx, names);
	if (refused.length > 0) return refuse(deps, refused);
	const missing = names.map((name) => serviceLabels(deps, ctx, name)[0]!).find((label) => deps.readAgent(plistPath(ctx.userHome, label)).kind === "missing");
	if (missing !== undefined) {
		deps.err(`${missing} 가 등록되어 있지 않습니다. 먼저 \`zigmini start\`를 하세요.\n`);
		return 1;
	}
	if (heldElsewhere(deps, ctx, names)) return 1;
	followBridgePort(deps, ctx, plan);
	for (const name of names) {
		const spec = runSpec(deps, ctx, name, config, plan.port);
		const { code, stderr } = await applyAgent(deps, ctx, spec, true);
		if (code !== 0) {
			deps.err(`${spec.label} 재시작 실패: ${stderr.trim()}\n`);
			return 1;
		}
		deps.out(`재시작함: ${spec.label}\n`);
	}
	if (target === "gateway") syncBridgePlist(deps, ctx, config, plan.port);
	return await finishReady(deps, ctx);
}

/**
 * Starts a one-shot job (the update helper of plan Todo 23, the gateway restarter of web onboarding todo 12, the service watch):
 * a previous run's job is booted out first, because a loaded one-shot job does not run again. Resolves to an error text, or null.
 */
async function launchOneShot(deps: LaunchdDeps, ctx: LaunchdContext, name: "updater" | "restarter" | "watch",
	specOf: (ctx: LaunchdContext, config: Readonly<Record<string, string>>) => AgentSpec): Promise<string | null> {
	const text = deps.readText(join(ctx.paths.home, "config.env"));
	let config: Record<string, string>;
	try {
		config = text === null ? {} : parseConfigEnv(text);
	} catch (error) {
		return (error as ConfigEnvError).message;
	}
	const spec = specOf(ctx, config);
	const path = plistPath(ctx.userHome, spec.label);
	if (ownership(deps.readAgent(path), ctx, name) === "foreign") return `${LEGACY_REFUSAL} (${path})`;
	const elsewhere = registeredElsewhere(deps, ctx, [spec.label]);
	if (elsewhere !== null) return elsewhere;
	const { loaded, pid } = agentState(deps, ctx, spec.label);
	// Bug 835: a bootout would end the helper that still waits for the old engine, and that engine's deadline with it.
	if (name === "updater" && pid !== null) return message(resolveLanguage(ctx.paths.home, ctx.env, deps.readText), "updaterRunning", { pid });
	const plist = plistXml(spec);
	// A current watch stays: it runs again by itself, and it may be the process that is bringing this very gateway back.
	if (name === "watch" && loaded && deps.readText(path) === plist) return null;
	deps.mkdir(ctx.paths.logs);
	deps.mkdir(join(ctx.userHome, "Library", "LaunchAgents"));
	if (loaded) deps.launchctl(["bootout", `gui/${ctx.uid}/${spec.label}`]);
	deps.writeText(path, plist);
	const booted = await bootstrap(deps, ctx, path);
	return booted.code === 0 ? null : booted.stderr.trim() || `launchctl 종료 코드 ${booted.code}`;
}

/** The Windows counterpart of launchOneShot: the supervisor runs the job once, beside the services. */
async function windowsJob(deps: LaunchdDeps, ctx: LaunchdContext, name: "updater" | "restarter",
	specOf: (ctx: LaunchdContext, config: Readonly<Record<string, string>>) => AgentSpec): Promise<string | null> {
	const text = deps.readText(join(ctx.paths.home, "config.env"));
	let config: Record<string, string>;
	try {
		config = text === null ? {} : parseConfigEnv(text);
	} catch (error) {
		return (error as ConfigEnvError).message;
	}
	return await (await windowsCommands()).runJob(deps, ctx, name, specOf(ctx, config), config);
}

export async function launchUpdater(deps: LaunchdDeps, ctx: LaunchdContext, platform: string = process.platform): Promise<string | null> {
	if (isWindows(platform)) return await windowsJob(deps, ctx, "updater", updaterSpec);
	return registeredElsewhere(deps, ctx, RUN_SERVICES.flatMap((name) => serviceLabels(deps, ctx, name)))
		?? await launchOneShot(deps, ctx, "updater", updaterSpec);
}

/**
 * Bug 835: whether the update helper has a process, asked of what runs it, because state.json has the result while the helper still
 * waits for the old engine. Only a clear answer is `stopped`. A checkout has no helper, and a container no launchctl to ask.
 */
export async function updaterJob(deps: LaunchdDeps, ctx: LaunchdContext, kind: InstallKind, platform: string = process.platform): Promise<HelperJob> {
	if (kind !== "npm") return "stopped";
	try {
		if (isWindows(platform)) return await (await windowsCommands()).jobState(deps, ctx, "updater");
		const { known, pid } = agentState(deps, ctx, agentLabel(ctx.paths.launchdPrefix, "updater"));
		if (pid !== null) return "running";
		return known ? "stopped" : "unknown";
	} catch {
		return "unknown";
	}
}

/**
 * The gateway registers the service watch at its start, so an install that was only updated gets it too. Only the gateway that
 * launchd runs from this package may do so. launchd puts the job's label into XPC_SERVICE_NAME, so a test, checkout or
 * Windows gateway ends here before any launchctl call; children inherit that name, so the plist and the pid must match as well.
 */
export async function ensureWatchAgent(deps: LaunchdDeps, ctx: LaunchdContext, pid: number = process.pid): Promise<string | null> {
	const gateway = agentLabel(ctx.paths.launchdPrefix, "gateway");
	if (ctx.env.XPC_SERVICE_NAME !== gateway) return null;
	if (ownership(deps.readAgent(plistPath(ctx.userHome, gateway)), ctx, "gateway") !== "ours") return null;
	if (agentState(deps, ctx, gateway).pid !== pid || registeredElsewhere(deps, ctx, [gateway]) !== null) return null;
	return await launchOneShot(deps, ctx, "watch", watchSpec);
}

/**
 * Web onboarding todo 12: the gateway asks for its own restart after the web turned the app port on in config.env. Only a
 * gateway that this package's launchd agent runs may do so; a test or checkout gateway never touches another install's agents.
 */
export async function launchGatewayRestart(deps: LaunchdDeps, ctx: LaunchdContext, platform: string = process.platform): Promise<string | null> {
	if (isWindows(platform)) return await windowsJob(deps, ctx, "restarter", restarterSpec);
	const gateway = plistPath(ctx.userHome, agentLabel(ctx.paths.launchdPrefix, "gateway"));
	const error = ownership(deps.readAgent(gateway), ctx, "gateway") !== "ours"
		? message(resolveLanguage(ctx.paths.home, ctx.env, deps.readText), "restartNoAgent", { path: gateway })
		: await launchOneShot(deps, ctx, "restarter", restarterSpec);
	// Todo 17: the text reaches the Mac web in the 500 restart_failed answer; a plist path there shows the home folder as ~.
	return error?.replaceAll(`${ctx.userHome}/`, "~/") ?? null;
}

/** One app-port entry of a plist's EnvironmentVariables as plistXml writes it (the keys src/cli/access.ts appPortEnv adds). */
const APP_PORT_ENTRY = /\t\t<key>ZGW_LAN_(?:PORT|HOST)<\/key>\n\t\t<string>[^<]*<\/string>\n/g;

/**
 * Todo 17: config.env reaches every service environment, so after the web turned the app port on the bridge plist no longer
 * matches and the next `zigmini start` would boot the bridge out and in, stopping its OMO work. The bridge never reads
 * ZGW_LAN_HOST; it reads ZGW_LAN_PORT only for the agent's protected browser targets (runtimePaths ports.app), which pick up the
 * new port at the bridge's next load. So a bridge plist that differs only in the app-port entries is written without a reload; any
 * other difference (a new package, a changed key) stays for `zigmini start` to reload. A missing plist is left for start too.
 */
function syncBridgePlist(deps: LaunchdDeps, ctx: LaunchdContext, config: Readonly<Record<string, string>>, port: number): void {
	const spec = bridgeSpec(deps, ctx, config, port);
	const path = plistPath(ctx.userHome, spec.label);
	const current = deps.readText(path);
	if (current === null) return;
	const text = plistXml(spec);
	if (current !== text && current.replace(APP_PORT_ENTRY, "") === text.replace(APP_PORT_ENTRY, "")) deps.writeText(path, text);
}

/**
 * The restarter job: the gateway plist is written again first, because ZGW_LAN_PORT lives in its EnvironmentVariables,
 * then the gateway alone is booted out and in. The bridge agent is not reloaded, so its OMO work keeps running; its plist gets
 * the same app-port keys (syncBridgePlist) so a later `zigmini start` does not reload it either.
 */
export async function restartGatewayJob(deps: LaunchdDeps, ctx: LaunchdContext, platform: string = process.platform): Promise<number> {
	const config = prepare(deps, ctx);
	if (typeof config === "number") return config;
	if (isWindows(platform)) {
		const error = await (await windowsCommands()).restartGateway(deps, ctx, config);
		if (error !== null) deps.err(`${error}\n`);
		return error === null ? 0 : 1;
	}
	const refused = foreignAgents(deps, ctx, ["gateway"]);
	if (refused.length > 0) return refuse(deps, refused);
	if (heldElsewhere(deps, ctx, ["gateway"])) return 1;
	const { port } = bridgePlan(deps, ctx, config, false);
	const spec = gatewaySpec(ctx, config, port);
	const path = plistPath(ctx.userHome, spec.label);
	deps.writeText(path, plistXml(spec));
	syncBridgePlist(deps, ctx, config, port);
	if (agentState(deps, ctx, spec.label).loaded) deps.launchctl(["bootout", `gui/${ctx.uid}/${spec.label}`]);
	const booted = await bootstrap(deps, ctx, path);
	if (booted.code !== 0) {
		deps.err(`${spec.label} 재시작 실패: ${booted.stderr.trim()}\n`);
		return 1;
	}
	// Bug 706: launchd runs every plist in LaunchAgents at login, so the restarter's would restart the gateway again each time.
	deps.remove(plistPath(ctx.userHome, agentLabel(ctx.paths.launchdPrefix, "restarter")));
	deps.out(`재시작함: ${spec.label}\n`);
	return 0;
}

export async function statusCommand(deps: LaunchdDeps, ctx: LaunchdContext, platform: string = process.platform): Promise<number> {
	if (isWindows(platform)) return await reportHealth(deps, ctx, await (await windowsCommands()).reportServices(deps, ctx));
	let healthy = true;
	for (const name of ["gateway", "bridge"] as const) {
		const label = serviceLabels(deps, ctx, name)[0]!;
		const owner = ownership(deps.readAgent(plistPath(ctx.userHome, label)), ctx, name);
		if (owner === "foreign") {
			deps.out(`${label}: 이 패키지의 에이전트가 아님 (${LEGACY_REFUSAL})\n`);
			healthy = false;
			continue;
		}
		const state = agentState(deps, ctx, label);
		if (owner === "missing" && !state.loaded) deps.out(`${label}: 등록 안 됨\n`);
		else if (state.pid !== null) deps.out(`${label}: 실행 중 (pid ${state.pid})\n`);
		else deps.out(`${label}: 멈춤${state.lastExit === null ? "" : ` (마지막 종료 코드 ${state.lastExit})`}\n`);
		if (state.pid === null) healthy = false;
	}
	return await reportHealth(deps, ctx, healthy);
}

async function reportHealth(deps: LaunchdDeps, ctx: LaunchdContext, healthy: boolean): Promise<number> {
	const health = await deps.health(healthUrl(ctx));
	if (health === null) {
		deps.out(`health: 응답 없음 (${healthUrl(ctx)})\n`);
		return 1;
	}
	deps.out(`health: HTTP ${health.status}, omo=${health.omo ?? "?"}, voice=${health.voice ?? "?"}\n`);
	return healthy && health.status === 200 && health.omo === "ready" ? 0 : 1;
}

function run(command: readonly string[]): CommandOutput {
	const result = Bun.spawnSync([...command], { stdout: "pipe", stderr: "pipe", windowsHide: true });
	return { code: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
}

/**
 * Improvement 700: on Windows no launchctl, plutil, ps or pgrep exists. The gateway still hands these deps to code it does
 * not guard itself (the voice agents), so launchctl fails there, no plist is found and no process is seen; `windows` has what
 * the commands use instead.
 */
export function systemDeps(platform: string = process.platform, exec: typeof run = run): LaunchdDeps {
	const windows = isWindows(platform);
	return {
		launchctl: (args) => windows ? { code: 1, stdout: "", stderr: "launchctl is a Mac program" } : exec(["launchctl", ...args]),
		readAgent: (plist) => {
			if (windows || !existsSync(plist)) return { kind: "missing" };
			const out = exec(["plutil", "-extract", "ProgramArguments", "json", "-o", "-", plist]);
			if (out.code !== 0) return { kind: "present", args: null };
			const args: unknown = JSON.parse(out.stdout);
			return { kind: "present", args: Array.isArray(args) && args.every((arg) => typeof arg === "string") ? args : null };
		},
		readText: (path) => existsSync(path) ? readFileSync(path, "utf8") : null,
		writeText: (path, text) => writeFileSync(path, text),
		remove: (path) => rmSync(path, { force: true }),
		mkdir: (path) => mkdirSync(path, { recursive: true }),
		health: async (url) => {
			try {
				const response = await fetch(url, { signal: AbortSignal.timeout(HEALTH_REQUEST_MS) });
				const body = await response.json().catch(() => ({})) as { omo?: unknown; voice?: unknown };
				return { status: response.status, omo: typeof body.omo === "string" ? body.omo : null, voice: typeof body.voice === "string" ? body.voice : null };
			} catch {
				return null;
			}
		},
		children: (pid) => windows ? [] : exec(["pgrep", "-P", String(pid)]).stdout.split("\n").filter((line) => /^\d+$/.test(line)).map(Number),
		running: (part) => windows ? [] : exec(["ps", "-axww", "-o", "pid=,command="]).stdout.split("\n").filter((line) => line.includes(part)).map((line) => Number.parseInt(line, 10)),
		command: (pid) => {
			if (windows) return null;
			const out = exec(["ps", "-ww", "-o", "command=", "-p", String(pid)]);
			return out.code === 0 && out.stdout.trim() !== "" ? out.stdout.trim() : null;
		},
		signal: (pid, signal) => {
			try {
				process.kill(pid, signal);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
			}
		},
		alive: (pid) => {
			try {
				process.kill(pid, 0);
				return true;
			} catch {
				return false;
			}
		},
		sleep: (ms) => Bun.sleep(ms),
		now: () => Date.now(),
		out: (text) => { process.stdout.write(text); },
		err: (text) => { process.stderr.write(text); },
		schemaGuard: (env, paths) => guardStart({ agentDir: agentDir(env), run: paths.run, mode: guardMode(env),
			supported: () => engine.supportedThreadSchema(paths.home), override: Boolean(env.ZGW_OMO_BIN), bunInstall: bunInstallDir(env), now: () => new Date() }),
		...(windows ? { windows: async (ctx) => (await windowsCommands()).systemWindowsDeps(ctx) } : {}),
	};
}

/**
 * What a command works with. Bug 838: config.env wins over the environment, as in serviceEnvironment, so a command asks the ports the
 * services have, whichever terminal it runs in. Every command and the gateway take their paths and ports from here alone.
 * - The home is found first, so a home in the file cannot lead away from the one whose file this is.
 * - `userHome` stays the caller's: its LaunchAgents folder is where launchd looks, whatever HOME the services get.
 * - PATH is the services' one, because what a command starts or looks up here is for them. launchctl and git come from the process itself.
 * - A broken line is left out: `stop`, `status` and `doctor` must still work, and prepare() refuses the file for `start` and `restart`.
 */
export function systemContext(given: Env = process.env): LaunchdContext {
	const home = runtimeHome(given);
	const file = join(home, "config.env");
	const env = existsSync(file) ? childEnv(given, { ...readConfigEnv(readFileSync(file, "utf8")).values, ZIGMINI_HOME: home }) : given;
	return {
		packageRoot: join(import.meta.dir, "../.."),
		bunPath: process.execPath,
		paths: runtimePaths(env),
		env,
		userHome: given.HOME || homedir(),
		uid: process.getuid?.() ?? 501,
	};
}

// Not a top-level await: every module that imports this file would otherwise load asynchronously.
if (import.meta.main && process.argv[2] === GATEWAY_RESTART_ARG) void restartGatewayJob(systemDeps(), systemContext()).then((code) => process.exit(code));
if (import.meta.main && process.argv[2] === WATCH_ARG) void import("./service-watch.ts").then(({ watchServices }) => watchServices(systemDeps(), systemContext())).then((code) => process.exit(code));
