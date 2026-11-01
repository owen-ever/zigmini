import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Dictionary } from "../../web/i18n.js";
import type * as WebI18n from "../../web/i18n.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the settings switches and the UI-language wiring of web/app.js (improvement af188563). app.js
// draws the page at import, so the guards take its source text and run the named top-level functions with an injected
// context, the way test/unit/security-web.test.ts does; the mutation run hands them the mutant's copy.

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	readonly i18n: typeof WebI18n;
	/** The dictionary of web/i18n/main.js. */
	readonly strings: Dictionary;
}

/** The complete bytes of one top-level function of app.js. */
export function appFunction(app: string, name: string): string {
	const start = app.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
	const end = app.indexOf("\n}", start) + 2;
	if (start < 0 || end <= start) throw new Error(`app_function_missing:${name}`);
	return app.slice(start, end);
}

/** The named functions of app.js, defined together over `context` as their free variables. */
export function appFunctions<T>(app: string, names: readonly string[], context: Record<string, unknown>): T {
	const source = names.map((name) => appFunction(app, name)).join("\n");
	return new Function(...Object.keys(context), `${source}\nreturn {${names.join(",")}};`)(...Object.values(context)) as T;
}

/** The value of a top-level `const NAME = [...]` of app.js. */
function appList(app: string, name: string): string[] {
	const match = app.match(new RegExp(`^const ${name} = (\\[[^\\]]*\\]);`, "m"));
	if (!match) throw new Error(`app_list_missing:${name}`);
	return JSON.parse(match[1]!) as string[];
}

class FakeNode {
	readonly attrs = new Map<string, string>();
	readonly classes = new Set<string>();
	readonly children: unknown[] = [];
	readonly classList = {
		toggle: (name: string, force?: boolean): boolean => {
			const on = force ?? !this.classes.has(name);
			if (on) this.classes.add(name);
			else this.classes.delete(name);
			return on;
		},
	};
	disabled = false;
	type = "";
	textContent = "";
	value = "";
	constructor(readonly tag = "", public className = "") {}
	setAttribute(name: string, value: string): void { this.attrs.set(name, value); }
	getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
	append(...nodes: unknown[]): void { this.children.push(...nodes); }
	replaceChildren(...nodes: unknown[]): void { this.children.splice(0, this.children.length, ...nodes); }
}

class FakeOption {
	constructor(readonly text: string, readonly value: string) {}
}

const make = (tag: string, className = "", text?: string): FakeNode => Object.assign(new FakeNode(tag, className), { textContent: text ?? "" });

type Answer = { readonly ok: boolean; readonly status: number; readonly body: unknown };

/** A fetch whose answers are queued; every call is recorded with the select's disabled state at that moment. */
function fakeFetch(answers: Answer[], select: FakeNode) {
	const calls: { url: string; init: RequestInit | undefined; disabledDuring: boolean }[] = [];
	const fetch = async (url: string, init?: RequestInit) => {
		calls.push({ url, init, disabledDuring: select.disabled });
		const answer = answers.shift();
		if (!answer) throw new TypeError("network down");
		return { ok: answer.ok, status: answer.status, json: async () => answer.body };
	};
	return { fetch, calls };
}

function english(m: Modules): void {
	m.i18n.registerStrings(m.strings);
	m.i18n.setLanguage("en", null);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-switch-carries-its-state-in-aria-checked-and-the-info-icon-keeps-the-full-text-as-its-tip", run: (m) => {
		english(m);
		const { renderSwitch, infoTipButton } = appFunctions<{ renderSwitch: (b: FakeNode, on: boolean, busy?: boolean) => void; infoTipButton: (text: string) => FakeNode }>(
			m.app, ["renderSwitch", "infoTipButton"], { make, t: m.i18n.t });
		const button = new FakeNode("button", "switch");
		renderSwitch(button, true);
		deepStrictEqual([button.getAttribute("aria-checked"), button.classes.has("on"), button.disabled], ["true", true, false]);
		renderSwitch(button, false);
		deepStrictEqual([button.getAttribute("aria-checked"), button.classes.has("on"), button.disabled], ["false", false, false]);
		renderSwitch(button, true, true);
		deepStrictEqual([button.getAttribute("aria-checked"), button.classes.has("on"), button.disabled], ["true", true, true]);
		renderSwitch(button, false, false);
		strictEqual(button.disabled, false);
		const tip = infoTipButton("The whole description");
		deepStrictEqual([tip.tag, tip.className, tip.type, tip.textContent], ["button", "info-tip", "button", "i"]);
		deepStrictEqual([tip.getAttribute("data-tip-keep"), tip.getAttribute("data-tip"), tip.getAttribute("aria-label")], ["", "The whole description", "Details"]);
		m.i18n.setLanguage("ko", null);
		strictEqual(infoTipButton("x").getAttribute("aria-label"), "자세히");
		m.i18n.setLanguage("en", null);
	} },
	{ name: "dates-use-the-korean-locale-only-for-the-korean-ui", run: (m) => {
		english(m);
		const { uiLocale } = appFunctions<{ uiLocale: (lang?: string) => string }>(m.app, ["uiLocale"], { getLanguage: m.i18n.getLanguage });
		deepStrictEqual([uiLocale("ko"), uiLocale("en"), uiLocale("fr")], ["ko-KR", "en-US", "en-US"]);
		strictEqual(uiLocale(), "en-US");
		m.i18n.setLanguage("ko", null);
		strictEqual(uiLocale(), "ko-KR");
		m.i18n.setLanguage("en", null);
		strictEqual(uiLocale(), "en-US");
	} },
	{ name: "formal-tool-rows-read-known-statuses-and-tools-from-the-dictionary-and-fall-back-to-the-gateway-text", run: (m) => {
		english(m);
		const { formalStatusText, formalToolDetail } = appFunctions<{ formalStatusText: (s: string) => string; formalToolDetail: (tool: { id: string; description: string }) => string }>(
			m.app, ["formalStatusText", "formalToolDetail"], { t: m.i18n.t, FORMAL_STATUSES: appList(m.app, "FORMAL_STATUSES") });
		deepStrictEqual(["off", "not_installed", "installing", "installed", "failed"].map(formalStatusText), ["Off", "Not installed", "Installing…", "Installed", "Install failed"]);
		strictEqual(formalStatusText("rebooting"), "rebooting");
		const known = formalToolDetail({ id: "tla-tlc", description: "gateway text" });
		strictEqual(known, m.strings.en["settings.formal.tool.tla-tlc.detail"]);
		ok(known.includes("tla2tools.jar"));
		strictEqual(formalToolDetail({ id: "some-new-tool", description: "gateway text" }), "gateway text");
		m.i18n.setLanguage("ko", null);
		strictEqual(formalStatusText("installed"), "설치됨");
		strictEqual(formalToolDetail({ id: "tla-tlc", description: "gateway text" }), m.strings.ko["settings.formal.tool.tla-tlc.detail"]);
		m.i18n.setLanguage("en", null);
	} },
	{ name: "the-language-is-read-before-the-first-render-and-applied-only-when-it-is-a-known-other-language", run: async (m) => {
		english(m);
		const select = new FakeNode("select");
		const answers: Answer[] = [];
		const { fetch } = fakeFetch(answers, select);
		const changes: string[] = [];
		const stop = m.i18n.onLanguageChange((lang) => changes.push(lang));
		try {
			const fns = appFunctions<{ readUiLanguage: (first?: boolean) => Promise<void>; applyUiLanguage: (body: unknown) => void; renderLanguageSelect: () => void }>(
				m.app, ["readUiLanguage", "applyUiLanguage", "renderLanguageSelect"],
				{ fetch, languageSelect: select, Option: FakeOption, console: { warn: () => {} }, UI_LANGUAGE_PATH: "/api/settings/language",
					UI_LANGUAGES: m.i18n.UI_LANGUAGES, t: m.i18n.t, getLanguage: m.i18n.getLanguage, setLanguage: m.i18n.setLanguage, isUiLanguage: m.i18n.isUiLanguage });
			// First read: the saved Korean becomes the page language, and the select lists every language under its own name.
			answers.push({ ok: true, status: 200, body: { language: "ko" } });
			await fns.readUiLanguage(true);
			deepStrictEqual([m.i18n.getLanguage(), changes, select.value], ["ko", ["ko"], "ko"]);
			deepStrictEqual((select.children as FakeOption[]).map((option) => [option.value, option.text]), [["en", "English"], ["ko", "한국어"]]);
			// A reconnect read of the same language changes nothing; an unknown one and a failed read are ignored.
			answers.push({ ok: true, status: 200, body: { language: "ko" } });
			await fns.readUiLanguage();
			answers.push({ ok: true, status: 200, body: { language: "zz" } });
			await fns.readUiLanguage();
			await fns.readUiLanguage();
			answers.push({ ok: false, status: 500, body: null });
			await fns.readUiLanguage();
			deepStrictEqual([m.i18n.getLanguage(), changes], ["ko", ["ko"]]);
			// The first read applies the page even when the gateway cannot answer, in the language it already has.
			await fns.readUiLanguage(true);
			deepStrictEqual([m.i18n.getLanguage(), changes], ["ko", ["ko", "ko"]]);
			// The event and a PUT answer go through applyUiLanguage: only a known language other than the current one switches.
			fns.applyUiLanguage({ language: "ko" });
			fns.applyUiLanguage({ language: "fr" });
			fns.applyUiLanguage(null);
			deepStrictEqual([m.i18n.getLanguage(), changes], ["ko", ["ko", "ko"]]);
			fns.applyUiLanguage({ language: "en" });
			deepStrictEqual([m.i18n.getLanguage(), changes, select.value], ["en", ["ko", "ko", "en"], "en"]);
		} finally {
			stop();
			m.i18n.setLanguage("en", null);
		}
	} },
	{ name: "saving-the-language-puts-it-applies-the-answer-and-a-refused-value-is-reported-without-switching", run: async (m) => {
		english(m);
		const select = new FakeNode("select");
		const answers: Answer[] = [];
		const { fetch, calls } = fakeFetch(answers, select);
		const lines: [string, boolean][] = [];
		const stop = m.i18n.onLanguageChange(() => {});
		try {
			const fns = appFunctions<{ saveUiLanguage: (lang: string) => Promise<void>; renderLanguageSelect: () => void }>(
				m.app, ["saveUiLanguage", "applyUiLanguage", "renderLanguageSelect"],
				{ fetch, languageSelect: select, Option: FakeOption, UI_LANGUAGE_PATH: "/api/settings/language", UI_LANGUAGES: m.i18n.UI_LANGUAGES,
					systemLine: (text: string, error = false) => lines.push([text, error]),
					t: m.i18n.t, getLanguage: m.i18n.getLanguage, setLanguage: m.i18n.setLanguage, isUiLanguage: m.i18n.isUiLanguage });
			answers.push({ ok: true, status: 200, body: { language: "ko" } });
			await fns.saveUiLanguage("ko");
			strictEqual(calls.length, 1);
			strictEqual(calls[0]!.url, "/api/settings/language");
			strictEqual(calls[0]!.init?.method, "PUT");
			deepStrictEqual(JSON.parse(String(calls[0]!.init?.body)), { language: "ko" });
			ok(calls[0]!.disabledDuring, "the select is disabled while the request runs");
			deepStrictEqual([m.i18n.getLanguage(), select.value, select.disabled, lines], ["ko", "ko", false, []]);
			// A refused value: the page keeps its language, the select shows it again, and one error line names the reason.
			answers.push({ ok: false, status: 400, body: { error: "unknown_language" } });
			select.value = "fr";
			await fns.saveUiLanguage("fr");
			deepStrictEqual([m.i18n.getLanguage(), select.value, select.disabled], ["ko", "ko", false]);
			strictEqual(lines.length, 1);
			strictEqual(lines[0]![1], true);
			ok(lines[0]![0].includes("unknown_language"));
			ok(lines[0]![0].startsWith("언어를 저장하지 못했습니다"));
			// A network failure reads the same way, with the browser's error.
			await fns.saveUiLanguage("en");
			deepStrictEqual([m.i18n.getLanguage(), lines.length, select.disabled], ["ko", 2, false]);
			ok(lines[1]![0].includes("network down"));
		} finally {
			stop();
			m.i18n.setLanguage("en", null);
		}
	} },
	{ name: "the-mic-send-and-connection-texts-follow-their-state-in-the-ui-language", run: (m) => {
		english(m);
		const mic = new FakeNode("button");
		const sendButton = new FakeNode("button");
		const conn = new FakeNode("div");
		const autoSend = { timer: null as number | null, left: 0 };
		const { setMicState, renderSendButton } = appFunctions<{ setMicState: (s: string) => void; renderSendButton: () => void }>(
			m.app, ["setMicState", "renderSendButton"], { els: { mic }, micState: "idle", sendButton, autoSend, t: m.i18n.t });
		setMicState("recording");
		deepStrictEqual([mic.textContent, mic.classes.has("recording"), mic.classes.has("busy")], ["Recording (press to send)", true, false]);
		setMicState("recognizing");
		deepStrictEqual([mic.textContent, mic.classes.has("recording"), mic.classes.has("busy")], ["Recognizing", false, true]);
		setMicState("idle");
		deepStrictEqual([mic.textContent, mic.classes.has("recording"), mic.classes.has("busy")], ["Mic", false, false]);
		renderSendButton();
		strictEqual(sendButton.textContent, "Send");
		autoSend.timer = 1;
		autoSend.left = 3;
		renderSendButton();
		strictEqual(sendButton.textContent, "Send 3");
		for (const [state, text] of [["connecting", "Connecting"], ["connected", "Gateway connected"], ["waiting", "Waiting to reconnect"]] as const) {
			appFunctions<{ renderConn: () => void }>(m.app, ["renderConn"], { els: { conn }, connState: state, t: m.i18n.t }).renderConn();
			strictEqual(conn.textContent, text);
		}
		m.i18n.setLanguage("ko", null);
		setMicState("idle");
		strictEqual(mic.textContent, "마이크");
		appFunctions<{ renderConn: () => void }>(m.app, ["renderConn"], { els: { conn }, connState: "connected", t: m.i18n.t }).renderConn();
		strictEqual(conn.textContent, "게이트웨이 연결됨");
		m.i18n.setLanguage("en", null);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "function uiLocale(" },
	{ file: "web/app.js", anchor: "function renderLanguageSelect(" },
	{ file: "web/app.js", anchor: "function applyUiLanguage(" },
	{ file: "web/app.js", anchor: "async function readUiLanguage(" },
	{ file: "web/app.js", anchor: "async function saveUiLanguage(" },
	{ file: "web/app.js", anchor: "function renderSwitch(" },
	{ file: "web/app.js", anchor: "function infoTipButton(" },
	{ file: "web/app.js", anchor: "function formalStatusText(" },
	{ file: "web/app.js", anchor: "function formalToolDetail(" },
	{ file: "web/app.js", anchor: "function setMicState(" },
	{ file: "web/app.js", anchor: "function renderSendButton(" },
	{ file: "web/app.js", anchor: "function renderConn(" },
];

/** The app.js text and the i18n modules of a mutant tree (runMutant copies web/app.js, web/i18n.js and web/i18n/main.js). */
export const load = async (_src: string, root: string): Promise<Modules> => ({
	app: readFileSync(join(root, "web/app.js"), "utf8"),
	i18n: await import(join(root, "web/i18n.js")),
	strings: (await import(join(root, "web/i18n/main.js"))).default as Dictionary,
});
