import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as UiLanguageModule from "../../src/ui-language.ts";
import type * as WebI18nModule from "../../web/i18n.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the UI language setting (src/ui-language.ts) and the web i18n module (web/i18n.js).

export interface Modules {
	readonly lang: typeof UiLanguageModule;
	readonly web: typeof WebI18nModule;
}

type FakeElement = {
	attrs: Map<string, string>;
	textContent: string | null;
	children: FakeElement[];
	getAttribute(name: string): string | null;
	setAttribute(name: string, value: string): void;
	matches(selector: string): boolean;
	querySelectorAll(selector: string): FakeElement[];
};

function element(attrs: Record<string, string> = {}, children: FakeElement[] = []): FakeElement {
	const el: FakeElement = {
		attrs: new Map(Object.entries(attrs)), textContent: "", children,
		getAttribute: (name) => el.attrs.get(name) ?? null,
		setAttribute: (name, value) => { el.attrs.set(name, value); },
		matches: () => ["data-i18n", "data-i18n-tip", "data-i18n-attr"].some((name) => el.attrs.has(name)),
		querySelectorAll: () => el.children.flatMap((child) => [child, ...child.querySelectorAll("")]).filter((child) => child.matches("")),
	};
	return el;
}

const UI_LANGS = ["en", "ko"] as const;

function inTempHome(run: (home: string) => void | Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-ui-language-"));
	return Promise.resolve(run(home)).finally(() => rmSync(home, { recursive: true, force: true }));
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "improvement-700-the-windows-wording-of-a-key-shows-only-after-the-gateway-said-it-runs-on-windows", run: (m) => {
		m.web.registerStrings({ en: { "guard.pc": "On the Mac {n}", "guard.pc@windows": "On the PC {n}", "guard.same": "Same" },
			ko: { "guard.pc": "맥에서 {n}", "guard.pc@windows": "PC에서 {n}", "guard.same": "같음" } });
		const shown = () => UI_LANGS.map((lang) => { m.web.setLanguage(lang, null); return [m.web.t("guard.pc", { n: 1 }), m.web.t("guard.same"), m.web.t("guard.missing")]; });
		const mac = [["On the Mac 1", "Same", "guard.missing"], ["맥에서 1", "같음", "guard.missing"]];
		try {
			// Before any answer of the gateway the page shows the Mac texts.
			deepStrictEqual([m.web.onWindows(), shown()], [false, mac]);
			deepStrictEqual([m.web.setWindows(false), m.web.setWindows(true), m.web.setWindows(true), m.web.onWindows()], [false, true, false, true]);
			deepStrictEqual(shown(), [["On the PC 1", "Same", "guard.missing"], ["PC에서 1", "같음", "guard.missing"]]);
			deepStrictEqual([m.web.setWindows(false), m.web.onWindows(), shown()], [true, false, mac]);
		} finally {
			m.web.setWindows(false);
			m.web.setLanguage("en", null);
		}
	} },
	{ name: "improvement-700-the-language-answer-names-windows-only-on-windows", run: (m) => inTempHome(async (home) => {
		const body = async (platform: string | undefined, method: string, sent?: unknown) => await (await m.lang.handleUiLanguage(new Request(`http://127.0.0.1${m.lang.UI_LANGUAGE_PATH}`,
			{ method, body: sent === undefined ? undefined : JSON.stringify(sent) }), home, () => {}, platform))!.text();
		strictEqual(await body("win32", "GET"), '{"language":"en","windows":true}');
		strictEqual(await body("darwin", "GET"), '{"language":"en"}');
		strictEqual(await body(undefined, "GET"), process.platform === "win32" ? '{"language":"en","windows":true}' : '{"language":"en"}');
		strictEqual(await body("win32", "PUT", { language: "ko" }), '{"language":"ko"}');
	}) },
	{ name: "t-falls-back-to-english-then-the-key-and-fills-only-given-placeholders", run: (m) => {
		m.web.setLanguage("en", null);
		m.web.registerStrings({ en: { "guard.hello": "Hello {name}", "guard.only-en": "Only English" }, ko: { "guard.hello": "{name}님, 안녕하세요" } });
		strictEqual(m.web.t("guard.hello", { name: "Zig" }), "Hello Zig");
		ok(m.web.setLanguage("ko", null));
		strictEqual(m.web.getLanguage(), "ko");
		strictEqual(m.web.t("guard.hello", { name: "Zig" }), "Zig님, 안녕하세요");
		strictEqual(m.web.t("guard.only-en"), "Only English");
		strictEqual(m.web.t("guard.missing"), "guard.missing");
		strictEqual(m.web.t("guard.hello"), "{name}님, 안녕하세요");
		strictEqual(m.web.t("guard.hello", { other: 1 }), "{name}님, 안녕하세요");
		strictEqual(m.web.t("guard.hello", { name: 0 }), "0님, 안녕하세요");
		m.web.setLanguage("en", null);
	} },
	{ name: "set-language-accepts-only-en-and-ko-sets-html-lang-and-notifies-until-unsubscribed", run: (m) => {
		m.web.setLanguage("en", null);
		const seen: string[] = [];
		const stop = m.web.onLanguageChange((lang) => seen.push(lang));
		const doc = { ...element(), documentElement: { lang: "" } };
		strictEqual(m.web.setLanguage("fr", doc), false);
		strictEqual(m.web.getLanguage(), "en");
		strictEqual(doc.documentElement.lang, "");
		deepStrictEqual(seen, []);
		strictEqual(m.web.setLanguage("ko", doc), true);
		strictEqual(doc.documentElement.lang, "ko");
		deepStrictEqual(seen, ["ko"]);
		stop();
		m.web.setLanguage("en", doc);
		deepStrictEqual(seen, ["ko"]);
		strictEqual(doc.documentElement.lang, "en");
		ok(m.web.isUiLanguage("ko") && m.web.isUiLanguage("en") && !m.web.isUiLanguage("KO") && !m.web.isUiLanguage(undefined));
	} },
	{ name: "apply-i18n-sets-text-tooltip-and-attributes-on-the-root-and-descendants", run: (m) => {
		m.web.setLanguage("en", null);
		m.web.registerStrings({ en: { "guard.title": "Title", "guard.tip": "Tip", "guard.label": "Label", "guard.hint": "Hint" },
			ko: { "guard.title": "제목", "guard.tip": "도움말", "guard.label": "이름", "guard.hint": "힌트" } });
		const child = element({ "data-i18n-tip": "guard.tip", "data-i18n-attr": "aria-label:guard.label; placeholder : guard.hint;broken;:guard.label;title:;x:guard.hint" });
		const plain = element({ id: "plain" });
		const root = element({ "data-i18n": "guard.title" }, [plain, child]);
		m.web.applyI18n(root);
		strictEqual(root.textContent, "Title");
		strictEqual(child.getAttribute("data-tip"), "Tip");
		strictEqual(child.getAttribute("aria-label"), "Label");
		strictEqual(child.getAttribute("placeholder"), "Hint");
		strictEqual(child.getAttribute("title"), null);
		strictEqual(child.getAttribute("x"), "Hint");
		strictEqual(child.getAttribute(""), null);
		strictEqual(child.textContent, "");
		strictEqual(plain.textContent, "");
		m.web.setLanguage("ko", root);
		strictEqual(root.textContent, "제목");
		strictEqual(child.getAttribute("data-tip"), "도움말");
		strictEqual(child.getAttribute("placeholder"), "힌트");
		m.web.applyI18n(null);
		// Bug 299: a root without matches() (a Document) still translates its descendants instead of throwing.
		const inDocument = element({ "data-i18n": "guard.hint" });
		m.web.applyI18n({ querySelectorAll: () => [inDocument] });
		strictEqual(inDocument.textContent, "힌트");
		m.web.setLanguage("en", null);
	} },
	{ name: "the-saved-language-defaults-to-english-for-a-missing-or-invalid-file", run: (m) => inTempHome((home) => {
		strictEqual(m.lang.readUiLanguage(home), "en");
		writeFileSync(join(home, "language"), "ko\n");
		strictEqual(m.lang.readUiLanguage(home), "ko");
		writeFileSync(join(home, "language"), "  en  \n");
		strictEqual(m.lang.readUiLanguage(home), "en");
		writeFileSync(join(home, "language"), "kr\n");
		strictEqual(m.lang.readUiLanguage(home), "en");
		strictEqual(m.lang.DEFAULT_UI_LANGUAGE, "en");
		strictEqual(m.lang.UI_LANGUAGE_PATH, "/api/settings/language");
		strictEqual(m.lang.UI_LANGUAGE_EVENT, "ui-language.updated");
	}) },
	{ name: "the-api-reads-saves-refuses-unknown-languages-and-publishes-only-a-change", run: (m) => inTempHome(async (home) => {
		const published: string[] = [];
		const call = (method: string, body?: unknown) => m.lang.handleUiLanguage(new Request(`http://127.0.0.1${m.lang.UI_LANGUAGE_PATH}`,
			{ method, body: body === undefined ? undefined : JSON.stringify(body) }), home, (lang) => published.push(lang), "darwin");
		const get = await call("GET");
		strictEqual(get?.status, 200);
		strictEqual(get?.headers.get("Cache-Control"), "no-store");
		deepStrictEqual(await get!.json(), { language: "en" });
		const bad = await call("PUT", { language: "fr" });
		strictEqual(bad?.status, 400);
		deepStrictEqual(await bad!.json(), { error: "unknown_language" });
		strictEqual((await call("PUT", "not json"))?.status, 400);
		deepStrictEqual(published, []);
		const put = await call("PUT", { language: "ko" });
		strictEqual(put?.status, 200);
		deepStrictEqual(await put!.json(), { language: "ko" });
		strictEqual(readFileSync(join(home, "language"), "utf8"), "ko\n");
		deepStrictEqual(published, ["ko"]);
		await call("PUT", { language: "ko" });
		deepStrictEqual(published, ["ko"]);
		deepStrictEqual(await (await call("GET"))!.json(), { language: "ko" });
		await call("PUT", { language: "en" });
		deepStrictEqual(published, ["ko", "en"]);
		strictEqual(await call("POST", { language: "ko" }), null);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/ui-language.ts", anchor: "export function readUiLanguage" },
	{ file: "src/ui-language.ts", anchor: "export async function handleUiLanguage" },
	{ file: "web/i18n.js", anchor: "export function isUiLanguage(" },
	{ file: "web/i18n.js", anchor: "export function registerStrings(" },
	{ file: "web/i18n.js", anchor: "let windows = ", lines: 1 },
	{ file: "web/i18n.js", anchor: "export function setWindows(" },
	{ file: "web/i18n.js", anchor: "export function onWindows(" },
	{ file: "web/i18n.js", anchor: "export function t(" },
	{ file: "web/i18n.js", anchor: "function translate(" },
	{ file: "web/i18n.js", anchor: "export function applyI18n(" },
	{ file: "web/i18n.js", anchor: "export function setLanguage(" },
];

export const load = async (src: string, root: string): Promise<Modules> => ({
	lang: await import(join(src, "ui-language.ts")),
	web: await import(join(root, "web/i18n.js")),
}) as Modules;
