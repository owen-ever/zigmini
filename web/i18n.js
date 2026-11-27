// The web UI language (English or Korean). Each area keeps its strings in web/i18n/<area>.js
// (`export default { en: {...}, ko: {...} }`) and registers them here with registerStrings, so this file never lists them.

export const UI_LANGUAGES = ["en", "ko"];

const strings = { en: {}, ko: {} };
const listeners = new Set();
let current = "en";

export function isUiLanguage(value) {
	return UI_LANGUAGES.includes(value);
}

export function registerStrings(dict) {
	for (const lang of UI_LANGUAGES) Object.assign(strings[lang], dict?.[lang] ?? {});
}

export function getLanguage() {
	return current;
}

/** The Korean subject form of [name]: 이 after a final consonant, 가 otherwise (and for any other script); bare in English. */
export function subjectName(name, lang = getLanguage()) {
	if (lang !== "ko") return name;
	const last = name.codePointAt(name.length - 1);
	const hangul = last >= 0xac00 && last <= 0xd7a3;
	return `${name}${hangul && (last - 0xac00) % 28 !== 0 ? "이" : "가"}`;
}

export function t(key, params = {}) {
	const text = strings[current][key] ?? strings.en[key] ?? key;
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
