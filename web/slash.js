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
