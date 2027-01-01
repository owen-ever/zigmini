// The windows a phone shows from the download of the app to the connected app (work 47ca2c5d). People who are not developers
// stop at these windows, so each has its number, a picture, why it appears and what to press. One piece draws them wherever the
// app is handed out: beside the download QR code of the settings, which the first setup shows too, and on the page the phone
// opens from that QR code (src/app-download.ts). A picture is drawn with the theme's colours and the words the phone writes
// itself. It says nothing that the two sentences do not, so a screen reader skips it.
import { getLanguage, registerStrings, t } from "./i18n.js";
import strings, { PICTURE_WORDS } from "./i18n/install-steps.js";

registerStrings(strings);

/** In the order the phone shows them. The last one is back at the computer: the second QR code. */
export const INSTALL_STEPS = Object.freeze(["keep", "open", "allow", "install", "protect", "result", "launch", "notify", "connect"]);
/** The steps with a third line: what an older phone shows instead and how to take its permission back, and how long the scan takes. */
const NOTED = new Set(["allow", "protect"]);
export const APP_ICON = "/zigmini-tab.svg";

/** One node of a drawing: a tag, its attributes and its children, which are nodes or texts. */
const el = (tag, attrs, ...kids) => ({ tag, attrs: typeof attrs === "string" ? { class: attrs } : attrs, kids });
/** Lines of a window's text that nobody has to read. */
const lines = (count) => el("span", `ph-text l${count}`);
const win = (kind, ...kids) => el("div", `ph-win ${kind}`.trim(), ...kids);
const row = (...kids) => el("span", "ph-row", ...kids);
/** A title or a button whose words nobody confirmed ("") is drawn without words. */
const title = (words) => words === "" ? lines(1) : el("b", "ph-title", words);
const btn = (label, kind = "") => el("span", `ph-btn ${kind} ${label === "" ? "is-blank" : ""}`.replace(/ +/g, " ").trim(), label);

/**
 * What each picture shows: `w` gives what the phone writes on a part of that window, "" for a part whose words nobody confirmed.
 * `is-press` marks the one thing to press. Four of these windows draw all their answers alike, so the picture keeps them alike
 * and the mark alone tells which one it is.
 */
const PICTURES = {
	keep: (w) => [win("", title(w("window")), lines(2), row(btn(w("cancel")), btn(w("button"), "is-press")))],
	open: (w) => [win("is-bar", row(el("span", "ph-done", w("window")), btn(w("button"), "is-press")))],
	allow: (w) => [win("is-sheet", title(w("window")), lines(3), btn(w("button"), "is-fill is-press"), btn(w("always"), "is-fill"), btn(w("deny"), "is-fill"))],
	install: (w, { app }) => [win("", title(w("window")), app, row(btn(w("cancel"), "is-line"), btn(w("button"), "is-fill is-press")))],
	protect: (w, { app, brand }) => [win("is-sheet", brand, title(w("window")), app, lines(2), btn(w("more"), "is-link"), btn(w("button"), "is-fill is-press"), btn(w("stop"), "is-fill"))],
	result: (w, { app, brand }) => [win("is-sheet", brand, title(w("window")), app, lines(1), btn(w("button"), "is-fill is-press"), btn(w("stop"), "is-fill"))],
	launch: (w, { app }) => [win("", title(w("window")), app, row(btn(w("done"), "is-line"), btn(w("button"), "is-fill is-press")))],
	notify: (w) => [win("is-sheet", title(w("window")), btn(w("button"), "is-fill is-press"), btn(w("deny"), "is-fill"))],
	connect: (w) => [win("", title(w("window")), btn(w("button"), "is-fill is-press")), el("span", "ph-qr", w("box"))],
};

/** What a picture shows under a name in one language (PICTURE_WORDS of web/i18n/install-steps.js): "" for a name nobody confirmed. */
const shownIn = (lang) => (name) => PICTURE_WORDS[lang][name] ?? "";

function step(id, { say, shown }, icon) {
	const line = (part) => el("p", `install-${part}`, say(`installSteps.${id}.${part}`));
	const parts = { app: el("span", "ph-app", el("img", { class: "ph-icon", src: icon, alt: "" }), shown("app")), brand: el("span", "ph-brand", shown("brand")) };
	return el("li", `install-step ${id}`, line("title"), el("div", { class: "install-pic", "aria-hidden": "true" }, ...PICTURES[id]((part) => shown(`${id}.${part}`), parts)),
		el("div", "install-words", line("why"), line("press"), ...(NOTED.has(id) ? [line("note")] : [])));
}

/**
 * The steps under their heading, then the one thing that stops an installation on some phones, with the maker's own help
 * page. `words` are the words of one language: `say` gives zigmini's sentences (web/i18n.js `t`, or the one of `wordsIn`) and
 * `shown` what a picture shows. `heading` is the tag that fits the page around them.
 */
export function installGuide(words, icon, heading) {
	const { say } = words;
	const [before, after] = say("installSteps.blocked.text").split("{link}");
	// The link leaves the page with no word of where it came from: the phone's page has its link token in its address.
	const help = el("a", { href: say("installSteps.blocked.url"), target: "_blank", rel: "noreferrer noopener" }, say("installSteps.blocked.link"));
	return el("div", "install-guide", el(heading, "install-heading", say("installSteps.heading")),
		el("ol", "install-steps", ...INSTALL_STEPS.map((id) => step(id, words, icon))),
		el("p", "install-blocked", el("strong", {}, say("installSteps.blocked.title")), " ", before, help, after));
}

const top = (say, icon, ...kids) => el("header", "install-top", el("img", { class: "install-logo", src: icon, alt: "" }), el("h1", {}, say("installPage.title")), ...kids);

/** The page of a phone that scanned the download QR code: the app, the one button that downloads it, and the steps. */
export function installPage(words, { icon, version, href }) {
	const { say } = words;
	return el("main", "install-page", top(say, icon, el("p", "install-version", say("installPage.version", { version }))),
		el("p", "install-lead", say("installPage.lead")), el("a", { class: "install-get", href }, say("installPage.download")),
		el("p", "install-limit", say("installPage.limit")), installGuide(words, icon, "h2"));
}

/** The page of a link that gives no app: `reason` is `expired`, `invalid` or `unavailable`, and the words say what to do at the computer. */
export function refusalPage({ say }, { icon, reason }) {
	return el("main", "install-page", top(say, icon), el("p", "install-refusal", say(`installPage.${reason}`)));
}

/**
 * The words of one language, for a page that is not the web app: the phone's page is written in the language the phone asks for.
 * `say` gives zigmini's own sentences and `shown` what a picture shows.
 */
export function wordsIn(lang) {
	const say = (key, params = {}) => (strings[lang][key] ?? key).replace(/\{(\w+)\}/g, (placeholder, param) => Object.hasOwn(params, param) ? String(params[param]) : placeholder);
	return { say, shown: shownIn(lang) };
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" };
const escaped = (value) => value.replace(/[&<>"]/g, (char) => ESCAPES[char]);

/** A drawing as HTML, for the page the gateway sends: every text and every attribute value is escaped. */
export function toHtml(node) {
	if (typeof node === "string") return escaped(node);
	const attrs = Object.entries(node.attrs).map(([key, value]) => ` ${key}="${escaped(value)}"`).join("");
	return node.tag === "img" ? `<img${attrs}>` : `<${node.tag}${attrs}>${node.kids.map(toHtml).join("")}</${node.tag}>`;
}

/** A drawing as elements of the page. */
export function toDom(node, document) {
	if (typeof node === "string") return document.createTextNode(node);
	const out = document.createElement(node.tag);
	for (const [key, value] of Object.entries(node.attrs)) out.setAttribute(key, value);
	out.append(...node.kids.map((kid) => toDom(kid, document)));
	return out;
}

/**
 * The steps in the settings. `show` is called with every paint of the download area, once a second while a QR code counts down:
 * the steps are drawn when they first show and again in another language, so a link in them keeps the keyboard's focus.
 */
export function mountInstallSteps(host, document) {
	let drawn = null;
	return {
		show(on) {
			host.hidden = !on;
			if (!on || drawn === getLanguage()) return;
			host.replaceChildren(toDom(installGuide({ say: t, shown: shownIn(getLanguage()) }, APP_ICON, "h3"), document));
			drawn = getLanguage();
		},
	};
}
