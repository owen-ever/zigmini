// Improvement 71: the web client's side of the gateway voice setting (one on/off for the mlx-serve, STT and TTS
// servers). Only decisions live here, and mountVoiceBlock, which gets its nodes handed in, so test/unit/voice-web.test.ts
// and the mutation run can exercise them directly. Contract: .omo/evidence/improvement-71/design.md, "Clients".

import dict from "./i18n/voice.js";
import { onLanguageChange, registerStrings, sentenceOf, t } from "./i18n.js";

registerStrings(dict);

export const VOICE_SETTING_PATH = "/api/settings/voice";
/** Todo 26: an npm install's voice install (GET status, POST start; the POST works on the web port only). */
export const VOICE_INSTALL_PATH = "/api/settings/voice/install";
/** On the app root while voice is off; style.css hides the four voice controls by it. The #toggle-voice button stays. */
export const VOICE_OFF_CLASS = "voice-off";
export const VOICE_CONTROL_IDS = Object.freeze(["mic", "toggle-wake", "toggle-clap", "toggle-tts"]);
/** The web slash commands that need the voice servers: out of the menu and refused while voice is off. */
export const VOICE_COMMANDS = Object.freeze(["tts on", "tts off", "wake on", "wake off", "clap on", "clap off", "read"]);
/** The web slash commands that change the setting itself: out of the menu on a gateway that cannot run voice (improvement 700). */
export const VOICE_SETTING_COMMANDS = Object.freeze(["voice on", "voice off"]);
/** Live bindings: they follow the UI language, so importers always read the current text. */
export let VOICE_DISABLED_LINE = t("voice.disabledLine");
export let VOICE_OFF_STATUS_LINE = t("voice.offStatusLine");
onLanguageChange(() => {
	VOICE_DISABLED_LINE = t("voice.disabledLine");
	VOICE_OFF_STATUS_LINE = t("voice.offStatusLine");
});
export const TTS_KEY = "zgw.tts.enabled";
export const CLAP_KEY = "zgw.clap.enabled";

/** The setting in a GET/PUT body or a voice.updated payload; null when the body doesn't say it. */
export function voiceEnabledFrom(body) {
	return typeof body?.enabled === "boolean" ? body.enabled : null;
}

/** Improvement 700: the sentence (`{ en, ko }`) a setting answer carries when its gateway cannot run voice; null for any other answer. */
export function voiceUnsupportedFrom(body) {
	return sentenceOf(body?.unsupported) === null ? null : body.unsupported;
}

/**
 * Reads the setting answer; voiceEnabledFrom and voiceUnsupportedFrom say what it holds. A failed read is null, not on: on makes
 * the page ask for the microphone (bug 815).
 */
export async function fetchVoiceSetting(fetchFn) {
	try {
		const res = await fetchFn(VOICE_SETTING_PATH, { cache: "no-store" });
		return res.ok ? await res.json() : null;
	} catch {
		return null;
	}
}

/** The slash commands to offer: the voice ones only while voice is on. */
export function visibleCommands(commands, enabled) {
	if (enabled) return commands;
	return commands.filter((c) => !VOICE_COMMANDS.includes(c.name));
}

/** Improvement 700: the menu of a gateway that cannot run voice does not offer the setting either: a press could only be refused. */
export function supportedCommands(commands, unsupported) {
	if (sentenceOf(unsupported) === null) return commands;
	return commands.filter((c) => !VOICE_SETTING_COMMANDS.includes(c.name));
}

/** A typed command that needs the voice servers (tts/wake/clap on|off and read); refused with VOICE_DISABLED_LINE while off. */
export function needsVoice(command) {
	if (!command) return false;
	return command.kind === "readFull" || command.kind === "set";
}

/**
 * Improvement 700: what a typed command is answered with on a gateway that cannot run voice: the gateway's sentence, for every
 * command that needs the voice servers and for /voice on|off. The "voice is off" line would read as a hint to turn it on. Null:
 * the command goes on as before.
 */
export function unsupportedReply(command, unsupported) {
	if (!command) return null;
	return needsVoice(command) || command.kind === "voice" ? sentenceOf(unsupported) : null;
}

/** What turning voice on brings back: the user's stored choices, read the same way as at boot. */
export function restorePlan(storage, micAvailable) {
	return { clap: micAvailable && storage.getItem(CLAP_KEY) !== "0", tts: storage.getItem(TTS_KEY) === "1" };
}

/** The header toggle's text and pressed state. */
export function voiceToggleView(enabled) {
	return { text: enabled ? t("voice.toggle.on") : t("voice.toggle.off"), pressed: enabled };
}

/** Improvement 700: the header toggle on a gateway that cannot run voice: it cannot be pressed, and `reason` says why in the UI language. */
export function voiceBlockView(unsupported) {
	const reason = sentenceOf(unsupported);
	return { disabled: reason !== null, reason: reason ?? "" };
}

/**
 * Improvement 700: the header toggle on a gateway that cannot run voice. `render(unsupported)` takes the sentence of the last setting
 * answer, or null. With a sentence the toggle is disabled and the info button beside it is shown. That button's own press opens a
 * note with the sentence, because the page tooltip does not open on a touch screen (bug 691); a second press, Escape or a press
 * anywhere else closes it. The note holds the sentence also while it is closed, so the aria-describedby of the toggle reads it.
 * Without a sentence everything is as on a gateway that runs voice. `place` puts the opened note on the screen.
 */
export function mountVoiceBlock({ doc, toggle, why, note, place }) {
	let open = false;
	function show(next) {
		open = next;
		note.hidden = !open;
		why.setAttribute("aria-expanded", String(open));
		// The key and the press that close the note are heard only while it is open.
		if (open) {
			doc.addEventListener("keydown", onKey, true);
			doc.addEventListener("pointerdown", onPress, true);
			place();
		} else {
			doc.removeEventListener("keydown", onKey, true);
			doc.removeEventListener("pointerdown", onPress, true);
		}
	}
	function onKey(ev) {
		if (ev.key !== "Escape") return;
		// The key closes the note and nothing else: it must not also stop a turn or close a panel.
		ev.preventDefault();
		ev.stopPropagation();
		show(false);
	}
	function onPress(ev) {
		// A press on the button is its click, which closes the note itself.
		if (ev.target !== why) show(false);
	}
	why.onclick = () => show(!open);
	return {
		render(unsupported) {
			const view = voiceBlockView(unsupported);
			toggle.disabled = view.disabled;
			why.hidden = !view.disabled;
			note.textContent = view.reason;
			if (!open) return;
			// An open note follows its sentence: a new one (another language) may need another place, and none closes it.
			if (view.disabled) place();
			else show(false);
		},
		/** For a change the note's place does not follow, such as a resized window. */
		close() {
			if (open) show(false);
		},
	};
}

/** The PUT that changes the setting (web port only; the gateway answers {"enabled":...} and publishes voice.updated). */
export function voiceSettingRequest(enabled) {
	return { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) };
}

/** What a refused change of the setting is reported with: the gateway's own sentence when it sent one (voice_unsupported), else its code, else the status. */
export function refusalText(status, body) {
	for (const said of [body?.message, body?.error]) if (typeof said === "string" && said !== "") return said;
	return String(status);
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
