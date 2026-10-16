import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Every runtime path and port the gateway, the bridge and the host tools use, resolved in one place (plan Todo 2).
 *
 * Order: an explicit variable (the existing ZGW_* names) → ZIGMINI_HOME → ZGW_HOME → ~/.zigmini.
 * A home that already has gateway-data/ keeps the legacy layout (this Mac's Docker install, whose shell scripts
 * export ZGW_HOME=~/LEGACY_HOME); any other home gets the new layout. An empty variable counts as unset.
 */
export const LEGACY_HOME = ".zigmini-gateway";
export const DEFAULT_HOME = ".zigmini";
export const DEFAULT_LAUNCHD_PREFIX = "com.zigmini";
/** Defaults for a host install. The app (LAN) port is what setup configures; the gateway keeps it off unless ZGW_LAN_PORT is set. */
export const DEFAULT_PORTS = { web: 8700, app: 8701, bridge: 18990, stt: 8787, tts: 23245 } as const;

export type Env = Readonly<Record<string, string | undefined>>;
export type Layout = "legacy" | "current";

export interface RuntimePorts {
	readonly web: number;
	readonly app: number;
	readonly bridge: number;
	readonly stt: number;
	readonly tts: number;
}

export interface RuntimePaths {
	readonly home: string;
	readonly layout: Layout;
	readonly data: string;
	readonly transcripts: string;
	readonly media: string;
	readonly backups: string;
	readonly scheduleFile: string;
	readonly voiceSettingFile: string;
	readonly logs: string;
	readonly secrets: string;
	readonly omoTokenFile: string;
	readonly notionTokenFile: string;
	readonly run: string;
	readonly bridgeSocket: string;
	readonly bridgePidFile: string;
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
	return {
		home,
		layout,
		data,
		transcripts: value(env, "ZGW_TRANSCRIPT_DIR") ?? join(data, "transcripts"),
		media: value(env, "ZGW_MEDIA_DIR") ?? join(data, "media"),
		backups: join(data, "backups"),
		scheduleFile: value(env, "ZGW_SCHEDULE_FILE") ?? join(data, "schedule.json"),
		voiceSettingFile: value(env, "ZGW_VOICE_SETTING_FILE") ?? join(data, "voice-setting"),
		logs: join(home, "logs"),
		secrets,
		omoTokenFile: value(env, "ZGW_OMO_TOKEN_FILE") ?? join(secrets, "omo-ws-token"),
		notionTokenFile: value(env, "ZGW_NOTION_TOKEN_FILE") ?? join(secrets, "notion-token"),
		run,
		bridgeSocket: value(env, "ZGW_OMO_SOCKET") ?? join(run, "omo-rpc.sock"),
		bridgePidFile: join(run, "omo-bridge.pid"),
		omo,
		omoCurrent: join(omo, "current"),
		sessions: value(env, "ZGW_OMO_SESSION_DIR") ?? join(home, layout === "legacy" ? "omo-agent/sessions" : "sessions"),
		voice: join(home, "voice"),
		launchdPrefix: value(env, "ZIGMINI_LAUNCHD_PREFIX") ?? DEFAULT_LAUNCHD_PREFIX,
		ports: {
			web: port(env, "ZGW_PORT", DEFAULT_PORTS.web),
			app: port(env, "ZGW_LAN_PORT", DEFAULT_PORTS.app),
			bridge: port(env, "ZGW_OMO_PORT", DEFAULT_PORTS.bridge),
			stt: port(env, "ZGW_STT_PORT", DEFAULT_PORTS.stt),
			tts: port(env, "ZGW_TTS_PORT", DEFAULT_PORTS.tts),
		},
	};
}
