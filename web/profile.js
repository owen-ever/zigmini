import dict from "./i18n/profile.js";
import { onLanguageChange, registerStrings, t } from "./i18n.js";

registerStrings(dict);

// The user's profile nickname: shown in the sidebar profile, on the user's chat messages and on the work status user card.
// Double-clicking the profile edits it; the name is kept in this browser's localStorage.
// The agent's (gateway main) name sits beside it with the same editing; the gateway applies the same rules (src/profile.ts).

export const NICKNAME_KEY = "zgw.profile.nickname";
/** A live binding: it follows the UI language, so importers always read the current default. */
export let DEFAULT_NICKNAME = t("profile.nickname.default");
export const NICKNAME_MAX = 20;
export const AGENT_NAME_KEY = "zgw.profile.agentName";
/** A live binding like DEFAULT_NICKNAME. */
export let DEFAULT_AGENT_NAME = t("profile.agent.default");
onLanguageChange(() => {
	DEFAULT_NICKNAME = t("profile.nickname.default");
	DEFAULT_AGENT_NAME = t("profile.agent.default");
});

/** True when [name] is a built-in default of either language (the same rule as src/profile.ts). */
function isBuiltIn(name, key) {
	return name === dict.en[key] || name === dict.ko[key];
}

/** The user's own nickname: whitespace collapsed and trimmed, at most NICKNAME_MAX characters; "" for blank or a built-in default. */
function ownNickname(value) {
	const name = typeof value === "string" ? [...value.replace(/\s+/g, " ").trim()].slice(0, NICKNAME_MAX).join("") : "";
	return isBuiltIn(name, "profile.nickname.default") ? "" : name;
}

/** The agent name as saved: whitespace collapsed and trimmed; "" for blank. Not translated (bug 271), "Zig" and "지그" included. */
function ownAgentName(value) {
	return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

/** The nickname to show: the user's own, else the current language's default. */
export function normalizeNickname(value) {
	return ownNickname(value) || DEFAULT_NICKNAME;
}

export const AGENT_NAME_WIDTH = 20;

/** Same ranges as src/profile.ts: Hangul, CJK, full-width forms and wide emoji count 2. */
function isWide(code) {
	return (code >= 0x1100 && code <= 0x115f) || (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
		(code >= 0xa960 && code <= 0xa97f) || (code >= 0xac00 && code <= 0xd7a3) || (code >= 0xf900 && code <= 0xfaff) ||
		(code >= 0xfe30 && code <= 0xfe4f) || (code >= 0xff00 && code <= 0xff60) || (code >= 0xffe0 && code <= 0xffe6) ||
		(code >= 0x1f300 && code <= 0x1f64f) || (code >= 0x1f900 && code <= 0x1f9ff) || (code >= 0x20000 && code <= 0x3fffd);
}

export function displayWidth(text) {
	let width = 0;
	for (const ch of text) width += isWide(ch.codePointAt(0)) ? 2 : 1;
	return width;
}

/** Whitespace collapsed and trimmed; blank or a built-in default becomes the current default. A name wider than AGENT_NAME_WIDTH is not shortened. */
export function normalizeAgentName(value) {
	return ownAgentName(value) || DEFAULT_AGENT_NAME;
}

export function agentNameFits(value) {
	return displayWidth(normalizeAgentName(value)) <= AGENT_NAME_WIDTH;
}

export function readAgentName(storage) {
	const name = ownAgentName(storage.getItem(AGENT_NAME_KEY));
	return name && agentNameFits(name) ? name : DEFAULT_AGENT_NAME;
}

export function writeAgentName(storage, value) {
	const name = normalizeAgentName(value);
	storage.setItem(AGENT_NAME_KEY, name);
	return name;
}

/**
 * The agent's chat avatar without a gateway icon: the default Zig picture the sidebar, header and status button show
 * (agent-icon.js DEFAULT_AGENT_ICON). Kept here too so the mutation run can load this module on its own.
 */
export const DEFAULT_AGENT_AVATAR = "zigmini-profile.svg";

/**
 * Draws the agent's chat avatar into [avatar]: a custom agent's text icon [iconText] (its emoji or first letter, bug 284)
 * when there is one, else the gateway icon image at [iconUrl], else the default Zig picture. An image already showing
 * that source is kept as it is (no reload); a different source replaces it; a text icon replaces the image and back.
 */
export function renderAgentAvatar(avatar, iconUrl, iconText = null) {
	if (iconText) {
		if (avatar.textContent !== iconText) avatar.textContent = iconText;
		return;
	}
	const src = iconUrl || DEFAULT_AGENT_AVATAR;
	let img = avatar.querySelector("img");
	if (!img) {
		img = avatar.ownerDocument.createElement("img");
		img.alt = "";
		avatar.replaceChildren(img);
	}
	if (img.getAttribute("src") !== src) img.setAttribute("src", src);
}

/**
 * Puts [agentName] on the agent's rows already drawn ([rows]: the `.msg` rows that are not the user's `.msg.mine`), the
 * way applyNickname does for the user's rows. A row without an agent name (a system line) is left alone.
 */
export function nameAgentRows(rows, agentName) {
	for (const row of rows) {
		const name = row.querySelector(".msg-name.bot");
		if (name) name.textContent = agentName;
	}
}

/** Redraws the avatar of the agent's rows already drawn ([rows]): the text icon [iconText] when given, else the icon at [iconUrl] (null: the default picture). */
export function iconAgentRows(rows, iconUrl, iconText = null) {
	for (const row of rows) {
		const avatar = row.querySelector(".bot-avatar");
		if (avatar) renderAgentAvatar(avatar, iconUrl, iconText);
	}
}

export function readNickname(storage) {
	return normalizeNickname(storage.getItem(NICKNAME_KEY));
}

export function writeNickname(storage, value) {
	storage.setItem(NICKNAME_KEY, ownNickname(value));
	return normalizeNickname(value);
}

export function nicknameInitial(name) {
	return [...normalizeNickname(name)][0].toUpperCase();
}

/**
 * Turns [nameEl] into a text field holding [current]. Enter or leaving the field saves through [onSave]; Escape keeps the
 * old name. Returns false when an edit is already open. With `options.fits`, a value that does not fit is marked invalid,
 * Enter keeps the field open and leaving the field keeps the old name and calls `options.onReject`.
 */
export function editNickname(nameEl, current, onSave, options = {}) {
	if (nameEl.querySelector("input")) return false;
	const fits = options.fits ?? (() => true);
	const input = document.createElement("input");
	input.className = "me-name-input";
	input.value = current;
	input.maxLength = NICKNAME_MAX * 2;
	input.setAttribute("aria-label", options.label ?? t("profile.nickname.label"));
	const mark = () => input.setAttribute("aria-invalid", String(!fits(input.value)));
	input.addEventListener("input", mark);
	mark();
	nameEl.replaceChildren(input);
	input.focus();
	input.select();
	let done = false;
	const finish = (save) => {
		if (done) return;
		done = true;
		const rejected = save && !fits(input.value);
		if (rejected) options.onReject?.(input.value);
		const name = save && !rejected ? onSave(input.value) : current;
		nameEl.replaceChildren(document.createTextNode(name));
	};
	input.addEventListener("keydown", (event) => {
		if (event.key === "Enter") { event.preventDefault(); if (fits(input.value)) finish(true); }
		else if (event.key === "Escape") { event.preventDefault(); finish(false); }
	});
	input.addEventListener("blur", () => finish(true));
	return true;
}
