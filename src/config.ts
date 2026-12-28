import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { runtimePaths } from "./runtime/paths.ts";
import { isWindows } from "./runtime/platform.ts";

export interface GatewayConfig {
	port: number;
	host: string;
	lanPort: number;
	lanTlsPort: number;
	lanHost: string;
	dataDir: string;
	webDir: string;
	omoUrl: string;
	omoTokenFile: string;
	omoCwd: string;
	omoSessionDir: string;
	omoPermissionPreset: string;
	sttProvider: string;
	sttBaseUrl: string;
	sttTokenFile: string | null;
	sttLanguage: string;
	ttsProvider: string;
	ttsBaseUrl: string;
	ttsTokenFile: string | null;
	ttsModel: string;
	ttsLanguage: string;
	ttsVoice: string | null;
	ttsSummaryModels: string;
	approvalTimeoutMs: number;
	sessionMaxAgeMs: number;
	sessionIdleMs: number;
	sessionSweepMs: number;
	/** Bugs 62 and 704: how often the daemons of earlier engines are looked at; one that hangs is stopped after three times this. */
	daemonLookMs: number;
	/** Work 6f7ef2d9: ZGW_SESSION_TAKEOVER_WAIT_MS, a forced new session's wait for background work; unset keeps the Hub's five minutes. */
	sessionTakeoverWaitMs: number | undefined;
	transcriptDir: string;
	mediaDir: string;
	/** The media folder's path on the Mac when the gateway runs in a container (told to the agent with attachments). */
	mediaHostDir: string | null;
	timeZone: string;
	reminderTickMs: number;
	/** One-line on/off file for the voice servers (improvement 71); host scripts read the same file. */
	voiceSettingFile: string;
}

function env(name: string, fallback: string): string {
	const value = process.env[name];
	return value === undefined || value === "" ? fallback : value;
}

/** ZGW_TIMEZONE when set, else the Mac's system zone, else UTC (bug 621: a fixed Asia/Seoul was wrong for other installs). */
function timeZoneSetting(): string {
	return env("ZGW_TIMEZONE", Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
}

export function loadConfig(platform: string = process.platform): GatewayConfig {
	const paths = runtimePaths();
	return {
		port: paths.ports.web,
		host: env("ZGW_HOST", "127.0.0.1"),
		lanPort: Number(env("ZGW_LAN_PORT", "0")),
		lanTlsPort: paths.ports.appTls,
		lanHost: env("ZGW_LAN_HOST", "0.0.0.0"),
		dataDir: paths.data,
		// Improvement 700: a URL pathname keeps percent escapes (a non-ASCII or spaced folder) and a leading slash before a Windows drive.
		webDir: env("ZGW_WEB_DIR", fileURLToPath(new URL("../web", import.meta.url))),
		omoUrl: env("ZGW_OMO_URL", `ws://127.0.0.1:${paths.ports.bridge}`),
		omoTokenFile: paths.omoTokenFile,
		// Windows sets no HOME by default, and "/" there is only the root of the current drive; a Mac keeps "/".
		omoCwd: env("ZGW_OMO_CWD", process.env.HOME ?? (isWindows(platform) ? homedir() : "/")),
		omoSessionDir: paths.sessions,
		omoPermissionPreset: env("ZGW_OMO_PERMISSION_PRESET", "read-only"),
		sttProvider: env("ZGW_STT_PROVIDER", "openai-compatible"),
		sttBaseUrl: env("ZGW_STT_BASE_URL", `http://127.0.0.1:${paths.ports.stt}/v1`),
		sttTokenFile: process.env.ZGW_STT_TOKEN_FILE || null,
		sttLanguage: env("ZGW_STT_LANGUAGE", "ko"),
		ttsProvider: env("ZGW_TTS_PROVIDER", "openai-compatible"),
		ttsBaseUrl: env("ZGW_TTS_BASE_URL", `http://127.0.0.1:${paths.ports.tts}/v1`),
		ttsTokenFile: process.env.ZGW_TTS_TOKEN_FILE || null,
		ttsModel: env("ZGW_TTS_MODEL", "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16"),
		ttsLanguage: env("ZGW_TTS_LANGUAGE", "korean"),
		ttsVoice: process.env.ZGW_TTS_VOICE || null,
		ttsSummaryModels: env("ZGW_TTS_SUMMARY_MODELS", "anthropic-subscription=claude-sonnet-5,chatgpt-subscription=gpt-6-luna-fast"),
		approvalTimeoutMs: Number(env("ZGW_APPROVAL_TIMEOUT_MS", String(10 * 60 * 1000))),
		// Work 6f7ef2d9 (user decision 2026-12-18): 3 h and 10 quiet minutes (6 h and 20 minutes before); src/hub.ts keeps the same defaults.
		sessionMaxAgeMs: Number(env("ZGW_SESSION_MAX_AGE_MS", String(3 * 60 * 60 * 1000))),
		sessionIdleMs: Number(env("ZGW_SESSION_IDLE_MS", String(10 * 60 * 1000))),
		sessionSweepMs: Number(env("ZGW_SESSION_SWEEP_MS", String(5 * 60 * 1000))),
		daemonLookMs: Number(env("ZGW_DAEMON_LOOK_MS", String(5 * 60 * 1000))),
		sessionTakeoverWaitMs: env("ZGW_SESSION_TAKEOVER_WAIT_MS", "") === "" ? undefined : Number(env("ZGW_SESSION_TAKEOVER_WAIT_MS", "")),
		transcriptDir: paths.transcripts,
		mediaDir: paths.media,
		mediaHostDir: process.env.ZGW_MEDIA_HOST_DIR || null,
		timeZone: timeZoneSetting(),
		reminderTickMs: Number(env("ZGW_REMINDER_TICK_MS", String(60 * 1000))),
		voiceSettingFile: paths.voiceSettingFile,
	};
}
