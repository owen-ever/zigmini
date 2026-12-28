// The web UI language (English or Korean). Each area keeps its strings in web/i18n/<area>.js
// (`export default { en: {...}, ko: {...} }`) and registers them here with registerStrings, so this file never lists them.
// Improvement 700: a text that names the Mac has its Windows wording right under it, as "<key>@windows". t() takes that one once
// the gateway said it runs on Windows, so no caller asks which computer it is.

export const UI_LANGUAGES = ["en", "ko"];

const strings = { en: {}, ko: {} };
const listeners = new Set();
let current = "en";
let windows = false;

export function isUiLanguage(value) {
	return UI_LANGUAGES.includes(value);
}

export function registerStrings(dict) {
	for (const lang of UI_LANGUAGES) Object.assign(strings[lang], dict?.[lang] ?? {});
}

export function getLanguage() {
	return current;
}

/** Whether the gateway runs on a Windows PC, as its language answer says (the browser may be on another device). True when that changed; setLanguage redraws. */
export function setWindows(on) {
	const changed = windows !== on;
	windows = on;
	return changed;
}

export function onWindows() {
	return windows;
}

/** The Korean subject form of [name]: 이 after a final consonant, 가 otherwise (and for any other script); bare in English. */
export function subjectName(name, lang = getLanguage()) {
	if (lang !== "ko") return name;
	const last = name.codePointAt(name.length - 1);
	const hangul = last >= 0xac00 && last <= 0xd7a3;
	return `${name}${hangul && (last - 0xac00) % 28 !== 0 ? "이" : "가"}`;
}

/**
 * Improvement 700: a sentence the gateway sends in every UI language (`{ en, ko }`, such as the `unsupported` field of a settings
 * answer), in the page's language. Null for anything else, so a missing field and a broken one read alike.
 */
export function sentenceOf(text) {
	if (typeof text !== "object" || text === null) return null;
	return UI_LANGUAGES.every((lang) => typeof text[lang] === "string" && text[lang] !== "") ? text[current] : null;
}

export function t(key, params = {}) {
	const text = (windows && strings[current][`${key}@windows`]) || (strings[current][key] ?? strings.en[key] ?? key);
	return text.replace(/\{(\w+)\}/g, (placeholder, name) => Object.hasOwn(params, name) ? String(params[name]) : placeholder);
}

function translate(el) {
	const text = el.getAttribute("data-i18n");
	if (text) el.textContent = t(text);
	const tip = el.getAttribute("data-i18n-tip");
	if (tip) el.setAttribute("data-tip", t(tip));
	const attrs = el.getAttribute("data-i18n-attr");
	if (!attrs) return;
	for (const pair of attrs.split(";")) {
		const at = pair.indexOf(":");
		if (at <= 0) continue;
		const name = pair.slice(0, at).trim();
		const key = pair.slice(at + 1).trim();
		if (name && key) el.setAttribute(name, t(key));
	}
}

const SELECTOR = "[data-i18n],[data-i18n-tip],[data-i18n-attr]";

export function applyI18n(root = globalThis.document) {
	if (!root) return;
	if (typeof root.matches === "function" && root.matches(SELECTOR)) translate(root);
	for (const el of root.querySelectorAll(SELECTOR)) translate(el);
}

export function setLanguage(lang, doc = globalThis.document) {
	if (!isUiLanguage(lang)) return false;
	current = lang;
	if (doc?.documentElement) doc.documentElement.lang = lang;
	applyI18n(doc);
	for (const fn of [...listeners]) fn(lang);
	return true;
}

export function onLanguageChange(fn) {
	listeners.add(fn);
	return () => listeners.delete(fn);
}
