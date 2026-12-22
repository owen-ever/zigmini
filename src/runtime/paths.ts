import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Every runtime path and port the gateway, the bridge and the host tools use, resolved in one place (plan Todo 2).
 *
 * Order: an explicit variable (the existing ZGW_* names) → ZIGMINI_HOME → ZGW_HOME → ~/.zigmini.
 * A home that already has gateway-data/ keeps the legacy layout (the older Docker install, whose shell scripts
 * export ZGW_HOME=~/LEGACY_HOME); any other home gets the new layout. An empty variable counts as unset.
 */
export const LEGACY_HOME = ".zigmini-gateway";
export const DEFAULT_HOME = ".zigmini";
export const DEFAULT_LAUNCHD_PREFIX = "com.zigmini";
/** Defaults for a host install. The app (LAN) port is what setup configures; the gateway keeps it off unless ZGW_LAN_PORT is set. */
export const DEFAULT_PORTS = { web: 8700, app: 8701, bridge: 18990, stt: 8787, tts: 23245 } as const;

export type Env = Readonly<Record<string, string | undefined>>;
export type Layout = "legacy" | "current";
/**
 * Improvement 77: a runtime slot is the fixed place (port, socket, pid and maintenance files) of one bridge+OMO
 * generation. Slot `a` keeps today's names; slot `b` (ZGW_RUNTIME_SLOT=b) adds `-b` and the next bridge port.
 */
export type RuntimeSlot = "a" | "b";
export const RUNTIME_SLOTS: readonly RuntimeSlot[] = ["a", "b"];

export interface RuntimePorts {
	readonly web: number;
	readonly app: number;
	readonly bridge: number;
	readonly stt: number;
	readonly tts: number;
}

export interface RuntimePaths {
	readonly home: string;
	readonly agents: string;
	readonly layout: Layout;
	readonly data: string;
	readonly transcripts: string;
	readonly media: string;
	readonly backups: string;
	readonly scheduleFile: string;
	readonly voiceSettingFile: string;
	readonly securityCheckFile: string;
	readonly repoSecurityCheckFile: string;
	/** Usage leak 12: the main goal switch (src/main-goal-setting.ts). */
	readonly mainGoalFile: string;
	/** Improvement 683: the switch and period of the automatic update-file clean (src/housekeeping/auto-clean.ts). */
	readonly autoCleanFile: string;
	readonly formalVerificationFile: string;
	readonly formalToolsDir: string;
	readonly logs: string;
	readonly secrets: string;
	readonly omoTokenFile: string;
	readonly notionTokenFile: string;
	readonly run: string;
	readonly slot: RuntimeSlot;
	readonly bridgeSocket: string;
	readonly bridgePidFile: string;
	readonly maintenanceFile: string;
	/** run/runtime-slots.json: which slots run which generation (src/runtime/slots.ts). */
	readonly slotsFile: string;
	/** Package copies the slot bridges run from (src/runtime/generations.ts). */
	readonly generations: string;
	readonly omo: string;
	readonly omoCurrent: string;
	readonly sessions: string;
	readonly voice: string;
	readonly launchdPrefix: string;
	readonly ports: RuntimePorts;
}

function value(env: Env, name: string): string | undefined {
	const raw = env[name];
	return raw === undefined || raw === "" ? undefined : raw;
}

function port(env: Env, name: string, fallback: number): number {
	return Number(value(env, name) ?? fallback);
}

export function runtimeSlot(env: Env = process.env): RuntimeSlot {
	return value(env, "ZGW_RUNTIME_SLOT") === "b" ? "b" : "a";
}

/** The `-b` file-name suffix and the bridge port offset of a slot. */
export function slotSuffix(slot: RuntimeSlot): string {
	return slot === "b" ? "-b" : "";
}

export function slotBridgePort(base: number, slot: RuntimeSlot): number {
	return slot === "b" ? base + 1 : base;
}

/** The home folder alone: ZIGMINI_HOME → ZGW_HOME → <user home>/.zigmini. */
export function runtimeHome(env: Env = process.env): string {
	return value(env, "ZIGMINI_HOME") ?? value(env, "ZGW_HOME") ?? join(value(env, "HOME") ?? homedir(), DEFAULT_HOME);
}

/** Pure apart from `exists`, which only decides the layout; tests pass their own. */
export function runtimePaths(env: Env = process.env, exists: (path: string) => boolean = existsSync): RuntimePaths {
	const home = runtimeHome(env);
	const layout: Layout = exists(join(home, "gateway-data")) ? "legacy" : "current";
	const data = value(env, "ZGW_DATA_DIR") ?? join(home, layout === "legacy" ? "gateway-data" : "data");
	const secrets = join(home, "secrets");
	const run = join(home, "run");
	const omo = join(home, "omo");
	const slot = runtimeSlot(env);
	const suffix = slotSuffix(slot);
	return {
		home,
		agents: join(home, "agents"),
		layout,
		data,
		transcripts: value(env, "ZGW_TRANSCRIPT_DIR") ?? join(data, "transcripts"),
		media: value(env, "ZGW_MEDIA_DIR") ?? join(data, "media"),
		backups: join(data, "backups"),
		scheduleFile: value(env, "ZGW_SCHEDULE_FILE") ?? join(data, "schedule.json"),
		voiceSettingFile: value(env, "ZGW_VOICE_SETTING_FILE") ?? join(data, "voice-setting"),
		securityCheckFile: value(env, "ZGW_SECURITY_CHECK_FILE") ?? join(data, "security-check"),
		repoSecurityCheckFile: value(env, "ZGW_REPO_SECURITY_CHECK_FILE") ?? join(data, "repo-security-check"),
		mainGoalFile: value(env, "ZGW_MAIN_GOAL_FILE") ?? join(data, "main-goal"),
		autoCleanFile: value(env, "ZGW_AUTO_CLEAN_FILE") ?? join(data, "auto-clean.json"),
		formalVerificationFile: value(env, "ZGW_FORMAL_VERIFICATION_FILE") ?? join(data, "formal-verification.json"),
		formalToolsDir: value(env, "ZGW_FORMAL_TOOLS_DIR") ?? join(home, "formal-tools"),
		logs: join(home, "logs"),
		secrets,
		omoTokenFile: value(env, "ZGW_OMO_TOKEN_FILE") ?? join(secrets, "omo-ws-token"),
		notionTokenFile: value(env, "ZGW_NOTION_TOKEN_FILE") ?? join(secrets, "notion-token"),
		run,
		slot,
		bridgeSocket: value(env, "ZGW_OMO_SOCKET") ?? join(run, `omo-rpc${suffix}.sock`),
		bridgePidFile: join(run, `omo-bridge${suffix}.pid`),
		maintenanceFile: join(run, `maintenance${suffix}.json`),
		slotsFile: join(run, "runtime-slots.json"),
		generations: join(home, "generations"),
		omo,
		omoCurrent: join(omo, "current"),
		sessions: value(env, "ZGW_OMO_SESSION_DIR") ?? join(home, layout === "legacy" ? "omo-agent/sessions" : "sessions"),
		voice: join(home, "voice"),
		launchdPrefix: value(env, "ZIGMINI_LAUNCHD_PREFIX") ?? DEFAULT_LAUNCHD_PREFIX,
		ports: {
			web: port(env, "ZGW_PORT", DEFAULT_PORTS.web),
			app: port(env, "ZGW_LAN_PORT", DEFAULT_PORTS.app),
			bridge: port(env, "ZGW_OMO_PORT", slotBridgePort(DEFAULT_PORTS.bridge, slot)),
			stt: port(env, "ZGW_STT_PORT", DEFAULT_PORTS.stt),
			tts: port(env, "ZGW_TTS_PORT", DEFAULT_PORTS.tts),
		},
	};
}

/** Baseline consumers share runtime home resolution without changing the gateway's existing path object. */
export function securityBaselinePaths(env: Env = process.env, paths: Pick<RuntimePaths, "secrets"> = runtimePaths(env)) {
	return {
		securityBaselineFile: value(env, "ZGW_SECURITY_BASELINE_FILE") ?? join(paths.secrets, "security-baseline.json"),
		legacyPrivateStringsFile: value(env, "ZIGMINI_PRIVATE_STRINGS") ?? join(value(env, "HOME") ?? homedir(), ".zigmini-release", "private-strings"),
	};
}
