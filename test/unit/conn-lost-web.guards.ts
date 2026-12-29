import { deepStrictEqual, match, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { load as loadPage, type Modules as PageModules, page } from "./head-avatar-web.guards.ts";
import { type CssRule, cssRules, cssValue } from "./sendmode-web.guards.ts";

// Improvement 827: the page's connection line is in the sidebar. A narrow menu keeps only its dot and a phone has it in the chat
// alone, so a lost connection is told by a line at the top of the screen there. The REAL connect(), renderConn() and rerenderLanguage() of web/app.js run over the stand-in
// socket of head-avatar-web.guards.ts, and the shipped stylesheet says where the notice is drawn. The same cases watch the
// mutants of test/mutation/conn-lost-web.test.ts.

export interface Modules extends PageModules {
	/** The text of web/index.html. */
	readonly html: string;
}

export const load = async (src: string, root: string): Promise<Modules> => ({
	...await loadPage(src, root),
	html: readFileSync(join(root, "web/index.html"), "utf8"),
});

/** One element as the stylesheet sees it. */
interface Box { readonly tag: string; readonly id?: string; readonly classes?: readonly string[]; readonly attrs?: Readonly<Record<string, string>> }

/** The weight of a compound selector (`.app.inbox-open`) that fits the element, or null. */
function weigh(compound: string, box: Box): number | null {
	let weight = 0, rest = compound;
	while (rest) {
		const part = /^(?:\*|[a-z][\w-]*|[.#][\w-]+|\[([\w-]+)(?:="([^"]*)")?\]|:not\(([^()]+)\))/i.exec(rest);
		if (!part) return null;
		const [text, attr, value, not] = part;
		if (not !== undefined) {
			if (weigh(not, box) !== null) return null;
			weight += 10;
		} else if (attr !== undefined) {
			const own = box.attrs?.[attr];
			if (own === undefined || (value !== undefined && own !== value)) return null;
			weight += 10;
		} else if (text[0] === ".") {
			if (!box.classes?.includes(text.slice(1))) return null;
			weight += 10;
		} else if (text[0] === "#") {
			if (box.id !== text.slice(1)) return null;
			weight += 100;
		} else if (text !== "*") {
			if (box.tag !== text) return null;
			weight += 1;
		}
		rest = rest.slice(text.length);
	}
	return weight;
}

/** The weight of a selector with descendant steps that fits the last element of a path from the body down, or null. */
function fits(selector: string, path: readonly Box[]): number | null {
	const steps = selector.split(/\s+/);
	let weight = weigh(steps.pop()!, path.at(-1)!);
	for (let at = path.length - 2; weight !== null && steps.length > 0; at--) {
		if (at < 0) return null;
		const more = weigh(steps.at(-1)!, path[at]!);
		if (more !== null) { weight += more; steps.pop(); }
	}
	return weight;
}

/** The selectors of a list, each `:is(a, b)` written out as its choices. */
function choices(list: string): string[] {
	return list.split(/,(?![^(]*\))/).flatMap((selector) => {
		const group = /:is\(([^()]*)\)/.exec(selector);
		return group ? group[1]!.split(",").flatMap((one) => choices(selector.replace(group[0], one.trim()))) : [selector.trim()];
	});
}

/** The value that wins for a property of the last element of the path on a page of this width, or "" when no rule sets it. */
function winning(rules: readonly CssRule[], width: number, path: readonly Box[], property: string): string {
	let winner = "", weight = 0;
	for (const rule of rules) {
		const value = cssValue(rule, property);
		const limit = /^@media \(max-width: (\d+)px\)$/.exec(rule.at)?.[1];
		if (!value || (rule.at !== "" && (limit === undefined || width > Number(limit)))) continue;
		for (const selector of choices(rule.selector)) {
			const own = fits(selector, path);
			if (own !== null && own >= weight) { weight = own; winner = value; }
		}
	}
	return winner;
}

/** Whether the stylesheet draws the last element of the path: no element of the path has `display: none`. */
function drawn(rules: readonly CssRule[], width: number, path: readonly Box[]): boolean {
	return path.every((_, i) => winning(rules, width, path.slice(0, i + 1), "display") !== "none");
}

/** The condition of a page whose notice has a text. */
const TOLD = ":has(> .conn-lost:not(:empty))";
const NOTICE = /<div class="([^"]*)" id="conn-lost"([^>]*)><\/div>/;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "C01 a page that connects for the first time tells no lost connection, neither before nor after it is connected", run(m) {
		const p = page(m);
		strictEqual(p.conn.textContent, "conn.connecting");
		p.connect();
		strictEqual(p.connLost.textContent, "");
		p.open();
		strictEqual(p.conn.textContent, "conn.connected");
		deepStrictEqual(p.connLost.wrote.filter(Boolean), []);
	} },
	{ name: "C02 a broken connection is told with the sidebar's own words, and the notice goes when the page is connected again", run(m) {
		const p = page(m);
		p.open();
		p.close();
		strictEqual(p.conn.textContent, "conn.waiting");
		strictEqual(p.connLost.textContent, "conn.waiting");
		p.connect();
		strictEqual(p.connLost.textContent, "conn.waiting");
		p.open();
		strictEqual(p.connLost.textContent, "");
	} },
	{ name: "C03 tries that fail do not write the notice again, so a screen reader reads it once", run(m) {
		const p = page(m);
		p.open();
		p.close();
		for (let failed = 0; failed < 3; failed++) { p.connect(); p.close(); }
		deepStrictEqual(p.connLost.wrote.filter(Boolean), ["conn.waiting"]);
	} },
	{ name: "C04 a language change redraws the notice that is up, and brings up none while the page is connected", run(m) {
		const p = page(m);
		p.open();
		p.speak("en");
		strictEqual(p.connLost.textContent, "");
		p.close();
		p.speak("ko");
		strictEqual(p.connLost.textContent, "ko:conn.waiting");
	} },
	{ name: "C05 the notice is drawn, and gets its line, exactly where nothing else tells the connection: neither the sidebar's line nor the open inbox", run(m) {
		const rules = cssRules(m.css);
		// The same stylesheet for a page whose notice has a text, and what of it holds without one.
		const told = rules.map((rule) => ({ ...rule, selector: rule.selector.replaceAll(TOLD, "") }));
		const silent = rules.filter((rule) => !rule.selector.includes(TOLD));
		const notice = NOTICE.exec(m.html);
		const wrong: string[] = [];
		for (const width of [320, 390, 560, 561, 640, 641, 900, 901, 1280, 1281, 1440]) {
			// web/pages.js narrows the menu to its icons up to 900px, and up to 1279px while the side column is open.
			for (const rail of width <= 640 ? [false] : width <= 900 ? [true] : width < 1280 ? [true, false] : [false]) {
				for (const screen of ["chat", "inbox", "work", "settings"]) {
					const top: Box[] = [{ tag: "body" }, { tag: "div", classes: ["app", "dev-hidden", ...(rail ? ["rail"] : [])], attrs: { "data-page": screen } }];
					const words = drawn(rules, width, [...top, { tag: "aside", classes: ["sidebar"] }, { tag: "div", classes: ["conn"], id: "conn" }, { tag: "span", classes: ["conn-text"], id: "conn-status" }]);
					// On a phone the chat's own line gives way to the notice, which has room for the whole sentence.
					const line = words && width > 640;
					const own = notice !== null && drawn(rules, width, [...top, { tag: "div", classes: notice[1]!.split(" "), id: "conn-lost" }]);
					const room = [told, silent].map((sheet) => winning(sheet, width, top, "--lost"));
					if (own === (line || screen === "inbox") || own !== (room[0] === "28px") || room[1] !== "") wrong.push(`${width}px ${screen}${rail ? " rail" : ""}`);
				}
			}
		}
		deepStrictEqual(wrong, []);
	} },
	{ name: "C06 the notice is a polite status region that is on the page, empty, before anything is lost", run(m) {
		const attrs = NOTICE.exec(m.html)?.[2] ?? "";
		match(attrs, / role="status"/);
		match(attrs, / aria-live="polite"/);
	} },
	{ name: "C07 the notice covers nothing: the page gives way by its height, and every layer that fills the screen begins under it", run(m) {
		const rules = cssRules(m.css);
		const own = (selector: string, property: string) => rules.filter((rule) => rule.at === "" && rule.selector === selector).map((rule) => cssValue(rule, property)).find(Boolean) ?? "";
		deepStrictEqual([own(".conn-lost", "position"), own(".conn-lost", "height"), own(".app", "padding-top")], ["fixed", "var(--lost, 0px)", "var(--lost, 0px)"]);
		// The tour's shade lies over the whole page. A new layer begins under the notice.
		const atTheTop = rules.filter((rule) => cssValue(rule, "position") === "fixed" && (cssValue(rule, "top") || cssValue(rule, "inset").split(" ")[0]) === "0");
		deepStrictEqual(atTheTop.map((rule) => rule.selector).sort(), [".conn-lost", ".tour"]);
		// What is as high as the screen is lower by the notice, or it would reach out of the screen. The page holds the notice inside its height.
		const heights = rules.flatMap((rule) => [...rule.body.matchAll(/(?:^|;)\s*height:\s*([^;]*100dvh[^;]*)/g)].map((height) => `${rule.selector}: ${height[1]}`));
		deepStrictEqual(heights.sort(), [".app: 100dvh", ".layer .settings-card: calc(100dvh - var(--lost, 0px))"]);
	} },
	{ name: "C08 the text being read stays where it is on the screen when the notice comes and when it goes", run(m) {
		for (const from of [0, 700, 1500]) {
			const p = page(m);
			p.open();
			p.messages.scrollTop = from;
			const before = p.messages.textTop();
			p.close();
			strictEqual(p.messages.textTop(), before, `the notice comes, ${from}px down`);
			p.open();
			strictEqual(p.messages.textTop(), before, `the notice goes, ${from}px down`);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: 'let connState = "connecting";', lines: 1 },
	{ file: "web/app.js", anchor: "function renderConn() {" },
	{ file: "web/app.js", anchor: 'connState = "connected";', lines: 2 },
	{ file: "web/app.js", anchor: 'connState = "waiting";', lines: 4 },
	{ file: "web/style.css", anchor: ".conn-lost { display: none;", lines: 7 },
	{ file: "web/style.css", anchor: ".app { display: grid;", lines: 1 },
	{ file: "web/style.css", anchor: ".layer { position: fixed;", lines: 1 },
	{ file: "web/style.css", anchor: ".layer .settings-card { width: 100%; height:", lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "state-swap", pattern: /"(?:connecting|connected|waiting)"/g, replace: (match) => ({ '"connecting"': '"waiting"', '"connected"': '"waiting"', '"waiting"': '"connected"' })[match]! },
	{ name: "render-drop", pattern: /^\s*renderConn\(\);$/g, replace: () => "" },
	{ name: "display-flip", pattern: /display: (?:none|block)/g, replace: (match) => match.endsWith("none") ? "display: block" : "display: none" },
	{ name: "width-shift", pattern: /max-width: \d+px/g, replace: (match) => `max-width: ${Number(/\d+/.exec(match)![0]) + 1}px` },
	{ name: "exception-drop", pattern: /:not\(\[data-page="inbox"\]\)/g, replace: () => "" },
	{ name: "room-drop", pattern: /var\(--lost, 0px\)/g, replace: () => "0" },
	{ name: "told-condition-drop", pattern: /:has\(> \.conn-lost:not\(:empty\)\)/g, replace: () => "" },
	{ name: "scroll-sign", pattern: /at \+ /g, replace: () => "at - " },
];
