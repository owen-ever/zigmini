import { registerStrings, t } from "./i18n.js";
import strings from "./i18n/slash.js";

registerStrings(strings);

export const WEB_COMMANDS = [
	{ name: "tts on", get description() { return t("slash.ttsOn"); }, source: "web" },
	{ name: "tts off", get description() { return t("slash.ttsOff"); }, source: "web" },
	{ name: "wake on", get description() { return t("slash.wakeOn"); }, source: "web" },
	{ name: "wake off", get description() { return t("slash.wakeOff"); }, source: "web" },
	{ name: "clap on", get description() { return t("slash.clapOn"); }, source: "web" },
	{ name: "clap off", get description() { return t("slash.clapOff"); }, source: "web" },
	{ name: "voice on", get description() { return t("slash.voiceOn"); }, source: "web" },
	{ name: "voice off", get description() { return t("slash.voiceOff"); }, source: "web" },
	{ name: "옵션", get description() { return t("slash.options"); }, source: "web" },
	{ name: "read", get description() { return t("slash.read"); }, source: "web" },
	{ name: "기기", get description() { return t("slash.devices"); }, source: "web" },
	{ name: "기기 삭제", get description() { return t("slash.deviceDelete"); }, source: "web" },
];

export const SOURCE_LABELS = {
	get skill() { return t("slash.skill"); },
	get extension() { return t("slash.command"); },
	get prompt() { return t("slash.template"); },
	get web() { return t("slash.webZig"); },
};
const SOURCE_ORDER = ["skill", "extension", "prompt", "web"];

export function slashQuery(text) {
	const m = /^\/(\S*)$/.exec(text);
	return m ? m[1] : null;
}

function sourceRank(source) {
	const i = SOURCE_ORDER.indexOf(source);
	return i === -1 ? SOURCE_ORDER.length : i;
}

/** Name prefix matches first (skills also match without "skill:"), then name substrings, then descriptions. */
export function filterCommands(list, query) {
	const q = query.toLowerCase();
	const ranked = [];
	for (const c of list) {
		const name = c.name.toLowerCase();
		const bare = name.startsWith("skill:") ? name.slice("skill:".length) : name;
		let rank;
		if (!q || name.startsWith(q) || bare.startsWith(q)) rank = 0;
		else if (name.includes(q)) rank = 1;
		else if ((c.description ?? "").toLowerCase().includes(q)) rank = 2;
		else continue;
		ranked.push({ c, rank });
	}
	ranked.sort((a, b) => a.rank - b.rank || sourceRank(a.c.source) - sourceRank(b.c.source) || a.c.name.localeCompare(b.c.name));
	return ranked.map((r) => r.c);
}

export function commandInsertText(c) {
	const complete = c.source === "web" && c.name !== "기기 삭제";
	return complete ? `/${c.name}` : `/${c.name} `;
}

const LETTER = /^\p{L}$/u;

/**
 * Bug 298: the key that commits an IME composition can reach keydown after compositionend with isComposing false (Safari,
 * WebKit 165004; Chrome on macOS with Korean input sends a second keydown after the keyCode 229 one). While the slash menu
 * owns the keys, that key only finishes the composition: it picks no command and sends no message. The flag raised at
 * compositionend is lowered by the next keydown outside a composition, by a non-letter keyup (a rolled-over letter keyup is
 * not the committing key), by a pointer in the input or blur, and by a new composition; no timer is involved.
 * Chrome on macOS derives a keyup and the second keydown from the one native press of the committing key, all three
 * stamped with that press's timeStamp (the operator's record: keydown 229 at t, compositionend, keyup at t, keydown at t).
 * That keyup is not a release: the press is remembered from its keydown inside the composition, and a keyup or keydown
 * of the same key with the same timeStamp belongs to it. A later native press always carries a later timeStamp, so the
 * remembered press needs no clearing; the next keydown inside a composition replaces it.
 */
export function slashComposition() {
	let committed = false, press = null;
	const samePress = (key, at) => press !== null && key === press.key && at === press.at;
	return {
		composition(active) {
			committed = !active;
		},
		/** A keydown inside a composition: an Enter or Tab there is the press that may commit it. */
		composingKey(ev) {
			press = ev.key === "Enter" || ev.key === "Tab" ? { key: ev.key, at: ev.timeStamp } : null;
		},
		keyup(key, at) {
			if (samePress(key, at)) return;
			if (!LETTER.test(key ?? "")) committed = false;
		},
		release() {
			committed = false;
		},
		/** True when this keydown is the committing key and the open menu would otherwise pick or send on it; the caller consumes it. */
		consumes(ev, open) {
			const was = committed || samePress(ev.key, ev.timeStamp);
			committed = false;
			return was && open && (ev.key === "Tab" || (ev.key === "Enter" && !ev.shiftKey));
		},
	};
}
