// Improvement 71: the web client's side of the gateway voice setting (one on/off for the mlx-serve, STT and TTS
// servers). Only decisions live here, with no DOM, so test/unit/voice-web.test.ts and the mutation run can exercise
// them directly. Contract: .omo/evidence/improvement-71/design.md, "Clients".

import dict from "./i18n/voice.js";
import { onLanguageChange, registerStrings, t } from "./i18n.js";

registerStrings(dict);

export const VOICE_SETTING_PATH = "/api/settings/voice";
/** Todo 26: an npm install's voice install (GET status, POST start; the POST works on the web port only). */
export const VOICE_INSTALL_PATH = "/api/settings/voice/install";
/** On the app root while voice is off; style.css hides the four voice controls by it. The #toggle-voice button stays. */
export const VOICE_OFF_CLASS = "voice-off";
export const VOICE_CONTROL_IDS = Object.freeze(["mic", "toggle-wake", "toggle-clap", "toggle-tts"]);
/** The web slash commands that need the voice servers: out of the menu and refused while voice is off. */
export const VOICE_COMMANDS = Object.freeze(["tts on", "tts off", "wake on", "wake off", "clap on", "clap off", "read"]);
/** Live bindings: they follow the UI language, so importers always read the current text. */
export let VOICE_DISABLED_LINE = t("voice.disabledLine");
export let VOICE_OFF_STATUS_LINE = t("voice.offStatusLine");
onLanguageChange(() => {
	VOICE_DISABLED_LINE = t("voice.disabledLine");
	VOICE_OFF_STATUS_LINE = t("voice.offStatusLine");
});
export const TTS_KEY = "zgw.tts.enabled";
export const CLAP_KEY = "zgw.clap.enabled";

/** The setting in a GET/PUT body or a voice.updated payload. Only `enabled: false` turns voice off; any other shape keeps it on. */
export function voiceEnabledFrom(body) {
	return !(body !== null && typeof body === "object" && body.enabled === false);
}

/** Reads the setting. A failed or missing read (an older gateway, a network error) keeps voice on. */
export async function fetchVoiceEnabled(fetchFn) {
	try {
		const res = await fetchFn(VOICE_SETTING_PATH, { cache: "no-store" });
		if (!res.ok) return true;
		return voiceEnabledFrom(await res.json());
	} catch {
		return true;
	}
}

/** The slash commands to offer: the voice ones only while voice is on. */
export function visibleCommands(commands, enabled) {
	if (enabled) return commands;
	return commands.filter((c) => !VOICE_COMMANDS.includes(c.name));
}

/** A typed command that needs the voice servers (tts/wake/clap on|off and read); refused with VOICE_DISABLED_LINE while off. */
export function needsVoice(command) {
	if (!command) return false;
	return command.kind === "readFull" || command.kind === "set";
}

/** What turning voice on brings back: the user's stored choices, read the same way as at boot. */
export function restorePlan(storage, micAvailable) {
	return { clap: micAvailable && storage.getItem(CLAP_KEY) !== "0", tts: storage.getItem(TTS_KEY) === "1" };
}

/** The header toggle's text and pressed state. */
export function voiceToggleView(enabled) {
	return { text: enabled ? t("voice.toggle.on") : t("voice.toggle.off"), pressed: enabled };
}

/** The PUT that changes the setting (web port only; the gateway answers {"enabled":...} and publishes voice.updated). */
export function voiceSettingRequest(enabled) {
	return { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) };
}

/** The install button: hidden outside an npm install and once installed; disabled while an install runs. */
export function voiceInstallView(status) {
	if (status === null || typeof status !== "object" || status.installable !== true || status.installed === true) {
		return { hidden: true, text: "", disabled: true };
	}
	const progress = status.progress ?? {};
	if (progress.state === "running") return { hidden: false, text: t("voice.install.running", { index: progress.index, total: progress.total, message: progress.message }), disabled: true };
	const size = t("voice.install.size", { gb: Math.round(status.estimateBytes / 1024 ** 3) });
	return { hidden: false, text: t(progress.state === "failed" ? "voice.install.retry" : "voice.install.start", { size }), disabled: false };
}

/** A voice.install.progress payload applied to the last known status; "done" marks voice as installed. */
export function installStatusWith(status, progress) {
	const base = status !== null && typeof status === "object" ? status : { installable: true, installed: false, estimateBytes: 0 };
	return { ...base, progress, installed: base.installed === true || progress?.state === "done" };
}

/** The /옵션 line. With voice off the three features are reported as unavailable instead of their stored states. */
export function optionStatusLine(voiceEnabled, { tts, wake, clap }) {
	if (!voiceEnabled) return VOICE_OFF_STATUS_LINE;
	const onOff = (on) => t(on ? "voice.state.on" : "voice.state.off");
	return t("voice.status.line", { tts: onOff(tts), wake: onOff(wake), clap: onOff(clap) });
}
