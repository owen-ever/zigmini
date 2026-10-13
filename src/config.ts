export interface GatewayConfig {
	port: number;
	host: string;
	lanPort: number;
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
	transcriptDir: string;
	mediaDir: string;
	/** The media folder's path on the Mac when the gateway runs in a container (told to the agent with attachments). */
	mediaHostDir: string | null;
	timeZone: string;
	notionTokenFile: string;
	scheduleFile: string;
	remindDefaultMinutes: number;
	remindAllDayHour: number;
	reminderTickMs: number;
	/** One-line on/off file for the voice servers (improvement 71); host scripts read the same file. */
	voiceSettingFile: string;
}

function env(name: string, fallback: string): string {
	const value = process.env[name];
	return value === undefined || value === "" ? fallback : value;
}

export function loadConfig(): GatewayConfig {
	return {
		port: Number(env("ZGW_PORT", "8700")),
		host: env("ZGW_HOST", "127.0.0.1"),
		lanPort: Number(env("ZGW_LAN_PORT", "0")),
		lanHost: env("ZGW_LAN_HOST", "0.0.0.0"),
		dataDir: env("ZGW_DATA_DIR", "./data"),
		webDir: env("ZGW_WEB_DIR", new URL("../web", import.meta.url).pathname),
		omoUrl: env("ZGW_OMO_URL", "ws://127.0.0.1:18990"),
		omoTokenFile: env("ZGW_OMO_TOKEN_FILE", `${process.env.HOME}/.zigmini-gateway/secrets/omo-ws-token`),
		omoCwd: env("ZGW_OMO_CWD", process.env.HOME ?? "/"),
		omoSessionDir: env("ZGW_OMO_SESSION_DIR", `${process.env.HOME}/.zigmini-gateway/omo-agent/sessions`),
		omoPermissionPreset: env("ZGW_OMO_PERMISSION_PRESET", "read-only"),
		sttProvider: env("ZGW_STT_PROVIDER", "openai-compatible"),
		sttBaseUrl: env("ZGW_STT_BASE_URL", "http://127.0.0.1:8787/v1"),
		sttTokenFile: process.env.ZGW_STT_TOKEN_FILE || null,
		sttLanguage: env("ZGW_STT_LANGUAGE", "ko"),
		ttsProvider: env("ZGW_TTS_PROVIDER", "openai-compatible"),
		ttsBaseUrl: env("ZGW_TTS_BASE_URL", "http://127.0.0.1:23244/v1"),
		ttsTokenFile: process.env.ZGW_TTS_TOKEN_FILE || null,
		ttsModel: env("ZGW_TTS_MODEL", "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16"),
		ttsLanguage: env("ZGW_TTS_LANGUAGE", "korean"),
		ttsVoice: process.env.ZGW_TTS_VOICE || null,
		ttsSummaryModels: env("ZGW_TTS_SUMMARY_MODELS", "anthropic-subscription=claude-sonnet-5,chatgpt-subscription=gpt-6-luna-fast"),
		approvalTimeoutMs: Number(env("ZGW_APPROVAL_TIMEOUT_MS", String(10 * 60 * 1000))),
		sessionMaxAgeMs: Number(env("ZGW_SESSION_MAX_AGE_MS", String(6 * 60 * 60 * 1000))),
		sessionIdleMs: Number(env("ZGW_SESSION_IDLE_MS", String(20 * 60 * 1000))),
		sessionSweepMs: Number(env("ZGW_SESSION_SWEEP_MS", String(5 * 60 * 1000))),
		transcriptDir: env("ZGW_TRANSCRIPT_DIR", `${env("ZGW_DATA_DIR", "./data")}/transcripts`),
		mediaDir: env("ZGW_MEDIA_DIR", `${env("ZGW_DATA_DIR", "./data")}/media`),
		mediaHostDir: process.env.ZGW_MEDIA_HOST_DIR || null,
		timeZone: env("ZGW_TIMEZONE", "Asia/Seoul"),
		notionTokenFile: env("ZGW_NOTION_TOKEN_FILE", "/run/secrets/notion-token"),
		scheduleFile: env("ZGW_SCHEDULE_FILE", `${env("ZGW_DATA_DIR", "./data")}/schedule.json`),
		remindDefaultMinutes: Number(env("ZGW_REMIND_DEFAULT_MIN", "10")),
		remindAllDayHour: Number(env("ZGW_REMIND_ALLDAY_HOUR", "8")),
		reminderTickMs: Number(env("ZGW_REMINDER_TICK_MS", String(60 * 1000))),
		voiceSettingFile: env("ZGW_VOICE_SETTING_FILE", `${env("ZGW_DATA_DIR", "./data")}/voice-setting`),
	};
}
