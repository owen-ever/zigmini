import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Dictionary } from "../../web/i18n.js";
import type * as WebI18n from "../../web/i18n.js";
import { keep, slideMark } from "../../web/motion.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { SwitchPage } from "../fixtures/switch-page.ts";
import { FakeDocument, type FakeEl } from "../fixtures/tour-dom.ts";

// Mutation guard tests for the settings switches and the UI-language wiring of web/app.js (improvement af188563). app.js
// draws the page at import, so the guards take its source text and run the named top-level functions with an injected
// context, the way test/unit/security-web.test.ts does; the mutation run hands them the mutant's copy.

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	/** The text of web/boot.js. */
	readonly boot: string;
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
	id = "";
	onclick: (() => unknown) | null = null;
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

/** The rows of the formal checks drawn by the real renderFormal into a list, and saved through the real changeFormal over queued answers. */
function formalRig(m: Modules) {
	english(m);
	const doc = new FakeDocument(), list = doc.createElement("ul");
	doc.body.append(list);
	const formal: { state: unknown; busy: boolean } = { state: null, busy: false };
	const installs: string[] = [], lines: [string, boolean][] = [], answers: Answer[] = [];
	const sent: { url: string; init: RequestInit | undefined }[] = [];
	const { renderFormal, changeFormal } = appFunctions<{ renderFormal: () => void; changeFormal: (path: string, enabled: boolean) => Promise<void> }>(m.app,
		["renderFormal", "formalStatusText", "formalToolDetail", "formalToolSummary", "formalInstallAction", "renderSwitch", "infoTipButton", "formalStateNewer", "applyFormal", "changeFormal"],
		{ $: (id: string) => { strictEqual(id, "formal-tools"); return list; }, t: m.i18n.t, keep, formal, FORMAL_PATH: "/api/settings/formal-verification",
			make: (tag: string, className: string, text = "") => Object.assign(doc.createElement(tag), { className, textContent: text }),
			FORMAL_STATUSES: appList(m.app, "FORMAL_STATUSES"), installFormal: (id: string) => { installs.push(id); }, systemLine: (text: string, error: boolean) => { lines.push([text, error]); },
			fetch: async (url: string, init?: RequestInit) => {
				sent.push({ url, init });
				const answer = answers.shift();
				if (!answer) throw new TypeError("network down");
				return { ok: answer.ok, status: answer.status, json: async () => answer.body };
			} });
	const tool = (status: string, error: string | null = null, id = "tla-tlc", enabled = true) => ({ id, label: "TLA+ (TLC 1.7.4)", description: "gateway text", enabled, status, error });
	return { doc, list, formal, installs, lines, answers, sent, renderFormal, changeFormal, tool };
}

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
		type ToolText = (tool: { id: string; description: string }) => string;
		const { formalStatusText, formalToolDetail, formalToolSummary } = appFunctions<{ formalStatusText: (s: string) => string; formalToolDetail: ToolText; formalToolSummary: ToolText }>(
			m.app, ["formalStatusText", "formalToolDetail", "formalToolSummary"], { t: m.i18n.t, FORMAL_STATUSES: appList(m.app, "FORMAL_STATUSES") });
		deepStrictEqual(["off", "not_installed", "installing", "installed", "failed"].map(formalStatusText), ["Off", "Not installed", "Installing…", "Installed", "Install failed"]);
		strictEqual(formalStatusText("rebooting"), "rebooting");
		const known = formalToolDetail({ id: "tla-tlc", description: "gateway text" });
		strictEqual(known, m.strings.en["settings.formal.tool.tla-tlc.detail"]);
		ok(known.includes("tla2tools.jar"));
		strictEqual(formalToolDetail({ id: "some-new-tool", description: "gateway text" }), "gateway text");
		// The 1-2 line summary under the row reads the same way: the dictionary's for a known tool, the gateway's otherwise.
		const summary = formalToolSummary({ id: "tla-tlc", description: "gateway text" });
		strictEqual(summary, m.strings.en["settings.formal.toolSummary.tla-tlc"]);
		ok(summary.length < known.length);
		strictEqual(formalToolSummary({ id: "some-new-tool", description: "gateway text" }), "gateway text");
		m.i18n.setLanguage("ko", null);
		strictEqual(formalStatusText("installed"), "설치됨");
		strictEqual(formalToolDetail({ id: "tla-tlc", description: "gateway text" }), m.strings.ko["settings.formal.tool.tla-tlc.detail"]);
		strictEqual(formalToolSummary({ id: "tla-tlc", description: "gateway text" }), m.strings.ko["settings.formal.toolSummary.tla-tlc"]);
		m.i18n.setLanguage("en", null);
	} },
	{ name: "the-formal-verification-group-stays-hidden-until-the-concurrency-work-shows-it-again", run: (m) => {
		// Bug 377: the group promised checks the gateway does not run, so it is hidden; improvement 375 sets the flag back to true.
		const flag = m.app.match(/^const FORMAL_SETTINGS_SHOWN = (true|false);$/m)?.[1];
		strictEqual(flag, "false");
	} },
	{ name: "showing-the-formal-verification-group-sets-the-hidden-attribute-of-its-section", run: (m) => {
		const { showFormalSettings } = appFunctions<{ showFormalSettings: (section: { hidden: boolean }, shown: boolean) => void }>(m.app, ["showFormalSettings"], {});
		const section = { hidden: false };
		showFormalSettings(section, false);
		strictEqual(section.hidden, true);
		showFormalSettings(section, true);
		strictEqual(section.hidden, false);
	} },
	{ name: "the-install-control-of-a-tool-row-follows-its-status", run: (m) => {
		const { formalInstallAction } = appFunctions<{ formalInstallAction: (status: unknown) => "install" | "installing" | null }>(m.app, ["formalInstallAction"], {});
		// Bug 259: the Install button shows for a tool that is not installed or whose install failed; "installing" hides it
		// while the install runs; installed, the old "off", a status from a newer gateway and no status show nothing.
		deepStrictEqual(["not_installed", "failed", "installing", "installed", "off", "rebooting", ""].map(formalInstallAction),
			["install", "install", "installing", null, null, null, null]);
		strictEqual(formalInstallAction(undefined), null);
	} },
	{ name: "an-older-formal-state-never-replaces-a-newer-one", run: (m) => {
		const { formalStateNewer } = appFunctions<{ formalStateNewer: (current: unknown, body: unknown) => boolean }>(m.app, ["formalStateNewer"], {});
		// Bug 259: the Install answer (revision 5, installing) arrives after the failure events (6 and 7) and is dropped.
		const shown = { revision: 7, tools: [] };
		deepStrictEqual([5, 6, 7, 8].map((revision) => formalStateNewer(shown, { revision, tools: [] })), [false, false, true, true]);
		strictEqual(formalStateNewer(null, { revision: 1, tools: [] }), true, "the first state is shown");
		strictEqual(formalStateNewer(shown, { tools: [] }), true, "an older gateway without a revision always replaces it");
		strictEqual(formalStateNewer({ tools: [] }, { revision: 1, tools: [] }), true);
		for (const body of [null, undefined, {}, { revision: 9 }, { revision: 9, tools: "x" }]) strictEqual(formalStateNewer(shown, body), false);
	} },
	{ name: "a-tool-row-shows-install-only-for-a-not-installed-or-failed-tool-and-locks-its-controls-while-an-install-runs", run: (m) => {
		const { list, formal, installs, sent, renderFormal, tool } = formalRig(m);
		const items = () => list.children;
		const row = (item: FakeEl) => item.children[0]!;
		const controls = (item: FakeEl) => row(item).children.map((node) => node.className);
		const summary = (item: FakeEl) => item.children[1]!;
		// No state yet: an empty list.
		renderFormal();
		deepStrictEqual(items(), []);
		formal.state = { busy: false, tools: [tool("not_installed"), tool("installing", null, "second"), tool("installed", null, "third"), tool("failed", "no brew", "fourth"), tool("off", null, "later-tool")] };
		renderFormal();
		// The row: label, info icon, the Install button only when not installed or failed, the switch; aria-busy while installing.
		deepStrictEqual(items().map(controls), [
			["switch-label", "info-tip", "text-btn formal-install", "switch on"], ["switch-label", "info-tip", "switch on"], ["switch-label", "info-tip", "switch on"],
			["switch-label", "info-tip", "text-btn formal-install", "switch on"], ["switch-label", "info-tip", "switch on"]]);
		deepStrictEqual(items().map((item) => item.getAttribute("aria-busy")), [null, "true", null, null, null]);
		const first = row(items()[0]!).children;
		deepStrictEqual([first[0]!.textContent, first[0]!.id], ["TLA+ (TLC 1.7.4) · Not installed", "formal-tool-tla-tlc-label"]);
		strictEqual(first[1]!.getAttribute("data-tip"), m.strings.en["settings.formal.tool.tla-tlc.detail"]);
		const install = first[2]!;
		deepStrictEqual([install.tag, install.type, install.textContent, install.disabled, install.getAttribute("aria-describedby")], ["button", "button", "Install", false, "formal-tool-tla-tlc-label"]);
		const sw = first[3]!;
		deepStrictEqual([sw.getAttribute("role"), sw.getAttribute("aria-checked"), sw.getAttribute("aria-labelledby"), sw.getAttribute("aria-describedby"), sw.disabled],
			["switch", "true", "formal-tool-tla-tlc-label", "formal-tool-tla-tlc-summary", false]);
		install.click();
		sw.click();
		deepStrictEqual([installs, sent.map(({ url, init }) => [url, init?.method, init?.body])], [["tla-tlc"], [["/api/settings/formal-verification/tools/tla-tlc", "PUT", JSON.stringify({ enabled: false })]]]);
		// Under the row: the summary (the gateway's description for a tool the dictionary does not know), then a failure reason.
		deepStrictEqual([summary(items()[0]!).className, summary(items()[0]!).id, summary(items()[0]!).textContent],
			["update-note switch-summary", "formal-tool-tla-tlc-summary", m.strings.en["settings.formal.toolSummary.tla-tlc"]]);
		strictEqual(summary(items()[4]!).textContent, "gateway text");
		deepStrictEqual(items().map((item) => item.children.length), [2, 2, 2, 3, 2]);
		const reason = items()[3]!.children[2]!;
		deepStrictEqual([reason.className, reason.textContent], ["update-note error", "Failure reason: no brew"]);
		// While an install runs, every Install button and every switch is disabled; the info icons are not.
		formal.state = { busy: true, tools: [tool("not_installed"), tool("installing", null, "second")] };
		renderFormal();
		deepStrictEqual(items().map((item) => row(item).children.filter((node) => node.tag === "button").map((node) => [node.className, node.disabled])),
			[[["info-tip", false], ["text-btn formal-install", true], ["switch on", true]], [["info-tip", false], ["switch on", true]]]);
		// In Korean the label, the Install button, the summary and the failure reason follow.
		m.i18n.setLanguage("ko", null);
		formal.state = { busy: false, tools: [tool("failed", "brew 없음")] };
		renderFormal();
		const ko = row(items()[0]!).children;
		deepStrictEqual([ko[0]!.textContent, ko[2]!.textContent, summary(items()[0]!).textContent, items()[0]!.children[2]!.textContent],
			["TLA+ (TLC 1.7.4) · 설치 실패", "설치", m.strings.ko["settings.formal.toolSummary.tla-tlc"], "실패 원인: brew 없음"]);
		m.i18n.setLanguage("en", null);
	} },
	{ name: "a-tool-keeps-its-row-and-its-switch-from-one-state-to-the-next-so-the-switch-slides-and-a-refused-save-leaves-the-old-value-on-it", run: async (m) => {
		const { list, formal, lines, answers, sent, renderFormal, changeFormal, tool } = formalRig(m);
		formal.state = { busy: false, tools: [tool("failed", "no brew"), tool("installed", null, "later-tool")] };
		renderFormal();
		const parts = (at: number) => [list.children[at]!, list.children[at]!.children[0]!, list.children[at]!.querySelector(".switch")!];
		const first = parts(0), second = parts(1), sw = first[2]!;
		const same = (at: number, before: readonly FakeEl[]) => parts(at).every((part, i) => part === before[i]);
		/** What takes an element out of the page ends its move. */
		const taken: string[] = [];
		for (const part of [...first, ...second]) {
			const remove = part.remove;
			part.remove = () => {
				taken.push(part.className);
				remove.call(part);
			};
		}
		// The gateway saved it: the same switch gets the new value, and what stands around it is that of the new state.
		answers.push({ ok: true, status: 200, body: { busy: false, tools: [tool("installing", null, "tla-tlc", false), tool("installed", null, "later-tool")] } });
		await changeFormal("/x", false);
		deepStrictEqual([same(0, first), same(1, second), sw.getAttribute("aria-checked"), first[0]!.getAttribute("aria-busy"), first[0]!.children.length, first[1]!.children.map((part) => part.className)],
			[true, true, "false", "true", 2, ["switch-label", "info-tip", "switch"]]);
		// The gateway refused it and tells the state it has: the switch is the same one with the value it had.
		answers.push({ ok: false, status: 409, body: { error: "busy", state: { busy: false, tools: [tool("off", null, "tla-tlc", false), tool("installed", null, "later-tool")] } } });
		await changeFormal("/x", true);
		deepStrictEqual([same(0, first), sw.getAttribute("aria-checked"), first[0]!.hasAttribute("aria-busy"), lines.length, formal.busy], [true, "false", false, 1, false]);
		// A press sends the other value of the one the switch shows now, not of the one it was made with.
		answers.push({ ok: true, status: 200, body: { busy: false, tools: [tool("installed")] } });
		sw.click();
		for (let turn = 0; turn < 10; turn++) await Promise.resolve();
		deepStrictEqual([sent.at(-1)?.init?.body, same(0, first), sw.getAttribute("aria-checked"), list.children.length, taken], [JSON.stringify({ enabled: true }), true, "true", 1, ["formal-tool"]]);
	} },
	{ name: "the-mark-of-the-color-theme-slides-to-the-chosen-word-and-stands-at-once-on-the-first-drawing-and-in-low-spec-mode", run: (m) => {
		english(m);
		const doc = new FakeDocument(), screen = new SwitchPage(doc);
		const group = doc.createElement("div"), lite = doc.createElement("button"), state = doc.createElement("span");
		const themes = ["light", "dark", "system"];
		const choices = themes.map((theme) => {
			const choice = doc.createElement("button");
			choice.dataset.themeChoice = theme;
			return choice;
		});
		group.id = "theme-choice";
		lite.id = "toggle-lite";
		state.id = "toggle-lite-state";
		group.append(...choices);
		doc.body.append(group, lite, state);
		screen.lay(choices, [[10, 60], [62, 120], [122, 210]]);
		// The pace of the page when the low-spec switch gets its value: the switch is a picture of the stylesheet, which goes by it.
		const paces: string[] = [], set = lite.setAttribute;
		lite.setAttribute = (name, value) => {
			if (name === "aria-checked") paces.push(screen.pace);
			set.call(lite, name, value);
		};
		const look = { theme: "light", lite: false };
		const { renderLook } = appFunctions<{ renderLook: () => void }>(m.app, ["renderLook", "renderStateSwitch"], {
			document: doc, localStorage: null, t: m.i18n.t, slideMark, $: (id: string) => doc.querySelector(`#${id}`), readLook: () => look,
			// As theme.css: the mark of the low-spec mode sets the pace of the page to 0s.
			applyLook: (_root: unknown, now: typeof look) => { screen.pace = now.lite ? "0s" : "240ms"; },
		});
		const shown = () => choices.map((choice) => [choice.getAttribute("aria-checked"), choice.tabIndex]);
		const only = (at: number) => themes.map((_, i) => (i === at ? ["true", 0] : ["false", -1]));
		renderLook();
		deepStrictEqual([shown(), screen.slides.length], [only(0), 0]);
		look.theme = "system";
		renderLook();
		deepStrictEqual([shown(), screen.slides.length, screen.mark(choices[2]!)], [only(2), 1, [10, 60]]);
		screen.now += 120;
		deepStrictEqual(screen.mark(choices[2]!), [66, 135]);
		// The low-spec mode is the page's before its switch is drawn: turned on it changes at once, turned off it slides. The theme stays.
		look.lite = true;
		renderLook();
		deepStrictEqual([shown(), screen.slides.length, lite.getAttribute("aria-checked")], [only(2), 1, "true"]);
		look.theme = "dark";
		renderLook();
		deepStrictEqual([shown(), screen.slides.length], [only(1), 1]);
		look.lite = false;
		renderLook();
		deepStrictEqual([shown(), screen.slides.length, lite.getAttribute("aria-checked"), paces], [only(1), 1, "false", ["240ms", "240ms", "0s", "0s", "240ms"]]);
	} },
	{ name: "the-message-check-and-the-automatic-cleanup-land-on-the-first-value-the-gateway-tells-after-it-is-drawn-and-on-nothing-else", run: (m) => {
		const seen: string[] = [];
		const button = "the message check", toggle = "the cleanup";
		const security = { enabled: true };
		const { applySecurityBody, showAutoClean } = appFunctions<{ applySecurityBody: (body: unknown) => void; showAutoClean: (body: unknown) => void }>(m.app, ["applySecurityBody", "showAutoClean"], {
			security, securityButton: button, renderSecurityToggle: () => { seen.push(`draws ${security.enabled}`); }, landFirst: (which: string) => { seen.push(`lands ${which}`); },
			autoClean: {}, autoCleanEls: { toggle, customDays: {} }, autoCleanView: () => ({ choice: "7", custom: "" }), dateTimeLabel: null, renderAutoClean: () => { seen.push("draws"); },
		});
		const after = (run: () => void) => {
			seen.length = 0;
			run();
			return [...seen];
		};
		deepStrictEqual(after(() => applySecurityBody({ enabled: false })), ["draws false", `lands ${button}`]);
		for (const none of [null, undefined, {}, { enabled: "true" }]) deepStrictEqual(after(() => applySecurityBody(none)), ["draws false"]);
		deepStrictEqual(after(() => showAutoClean({ enabled: true })), ["draws", `lands ${toggle}`]);
		deepStrictEqual(after(() => showAutoClean(null)), ["draws"]);
	} },
	{ name: "pressing-install-posts-to-the-tool-install-path-and-a-refusal-is-reported-with-the-returned-state", run: async (m) => {
		english(m);
		const formal = { state: null as unknown, busy: false };
		const applied: unknown[] = [];
		const lines: [string, boolean][] = [];
		const answers: Answer[] = [];
		const calls: { url: string; init: RequestInit | undefined; busyDuring: boolean }[] = [];
		const fetch = async (url: string, init?: RequestInit) => {
			calls.push({ url, init, busyDuring: formal.busy });
			const answer = answers.shift();
			if (!answer) throw new TypeError("network down");
			return { ok: answer.ok, status: answer.status, json: async () => answer.body };
		};
		const { installFormal } = appFunctions<{ installFormal: (id: string) => Promise<void> }>(m.app, ["installFormal"],
			{ fetch, formal, FORMAL_PATH: "/api/settings/formal-verification", applyFormal: (body: unknown) => applied.push(body),
				systemLine: (text: string, error = false) => lines.push([text, error]), t: m.i18n.t });
		// Success: one POST without a body to the tool's install path (the id URL-encoded), the answer applied, no line.
		const started = { enabled: true, busy: true, error: null, tools: [{ id: "tla/tlc", status: "installing" }] };
		answers.push({ ok: true, status: 200, body: started });
		await installFormal("tla/tlc");
		deepStrictEqual(calls.map((call) => [call.url, call.init?.method, call.init?.body, call.busyDuring]), [["/api/settings/formal-verification/tools/tla%2Ftlc/install", "POST", undefined, true]]);
		deepStrictEqual([applied, lines, formal.busy], [[started], [], false]);
		// A request of this panel still running: nothing is sent.
		formal.busy = true;
		await installFormal("tla-tlc");
		strictEqual(calls.length, 1);
		formal.busy = false;
		// 409 busy: the returned state is applied and one error line names the reason.
		const other = { ...started, busy: true };
		answers.push({ ok: false, status: 409, body: { error: "busy", state: other } });
		await installFormal("tla-tlc");
		deepStrictEqual([calls.length, applied.length, applied[1] === other, lines, formal.busy], [2, 2, true, [["Could not start the install: busy", true]], false]);
		// An answer without an error code reports the HTTP status; a network failure reports the browser's error.
		answers.push({ ok: false, status: 500, body: {} });
		await installFormal("tla-tlc");
		await installFormal("tla-tlc");
		deepStrictEqual(lines.slice(1), [["Could not start the install: 500", true], ["Could not start the install: network down", true]]);
		deepStrictEqual([applied, formal.busy], [[started, other, undefined], false]);
		m.i18n.setLanguage("ko", null);
		await installFormal("tla-tlc");
		strictEqual(lines[3]![0], "설치를 시작하지 못했습니다: network down");
		m.i18n.setLanguage("en", null);
	} },
	{ name: "improvement-700-the-page-redraws-in-the-windows-wording-when-the-language-answer-says-windows-and-a-lost-answer-keeps-it", run: async (m) => {
		english(m);
		const select = new FakeNode("select");
		const answers: Answer[] = [];
		const { fetch } = fakeFetch(answers, select);
		const changes: string[] = [];
		const stop = m.i18n.onLanguageChange((lang) => changes.push(lang));
		const { readUiLanguage } = appFunctions<{ readUiLanguage: (first?: boolean) => Promise<void> }>(m.app, ["readUiLanguage"],
			{ fetch, renderLanguageSelect: () => {}, console: { warn: () => {} }, UI_LANGUAGE_PATH: "/api/settings/language",
				getLanguage: m.i18n.getLanguage, setLanguage: m.i18n.setLanguage, isUiLanguage: m.i18n.isUiLanguage, setWindows: m.i18n.setWindows });
		const read = async (body: unknown, first = false) => {
			if (body !== null) answers.push({ ok: true, status: 200, body });
			await readUiLanguage(first);
			return [m.i18n.onWindows(), changes.length];
		};
		try {
			deepStrictEqual(await read({ language: "en" }), [false, 0]);
			// The first read failed and the reconnect read brings the answer: the same language is drawn once more.
			deepStrictEqual(await read({ language: "en", windows: true }), [true, 1]);
			deepStrictEqual(await read({ language: "en", windows: true }), [true, 1]);
			deepStrictEqual(await read(null), [true, 1]);
			deepStrictEqual(await read({ language: "en" }), [false, 2]);
			deepStrictEqual(await read({ language: "en", windows: true }, true), [true, 3]);
		} finally {
			stop();
			m.i18n.setWindows(false);
		}
	} },
	{ name: "improvement-700-the-registration-page-takes-language-and-windows-from-the-gateway-and-a-refusal-leaves-the-browser-language", run: async (m) => {
		english(m);
		const pick = async (answer: Answer | null) => {
			const fetch = async () => {
				if (answer === null) throw new TypeError("network down");
				return { ok: answer.ok, json: async () => answer.body };
			};
			m.i18n.setWindows(false);
			await appFunctions<{ pickLanguage: () => Promise<void> }>(m.boot, ["pickLanguage"],
				{ fetch, navigator: { language: "ko-KR" }, isUiLanguage: m.i18n.isUiLanguage, setLanguage: m.i18n.setLanguage, setWindows: m.i18n.setWindows }).pickLanguage();
			return [m.i18n.getLanguage(), m.i18n.onWindows()];
		};
		try {
			deepStrictEqual(await pick({ ok: true, status: 200, body: { language: "en", windows: true } }), ["en", true]);
			deepStrictEqual(await pick({ ok: true, status: 200, body: { language: "en" } }), ["en", false]);
			deepStrictEqual(await pick({ ok: false, status: 403, body: { error: "forbidden" } }), ["ko", false]);
			deepStrictEqual(await pick(null), ["ko", false]);
		} finally {
			m.i18n.setWindows(false);
			m.i18n.setLanguage("en", null);
		}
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
					UI_LANGUAGES: m.i18n.UI_LANGUAGES, t: m.i18n.t, getLanguage: m.i18n.getLanguage, setLanguage: m.i18n.setLanguage, isUiLanguage: m.i18n.isUiLanguage, setWindows: m.i18n.setWindows });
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
			m.app, ["setMicState", "renderSendButton"], { els: { mic }, micState: "idle", sendButton, sendModes: { render() {} }, autoSend, t: m.i18n.t });
		setMicState("recording");
		/** The name a screen reader says, and the words the button shows beside its icon. */
		const said = (button: FakeNode) => [button.getAttribute("aria-label"), button.textContent];
		deepStrictEqual([...said(mic), mic.classes.has("recording"), mic.classes.has("busy")], ["Recording (press to send)", "Recording (press to send)", true, false]);
		setMicState("recognizing");
		deepStrictEqual([...said(mic), mic.classes.has("recording"), mic.classes.has("busy")], ["Recognizing", "Recognizing", false, true]);
		// At rest both buttons are an icon alone, so the name is all that says what they do.
		setMicState("idle");
		deepStrictEqual([...said(mic), mic.classes.has("recording"), mic.classes.has("busy")], ["Mic", "", false, false]);
		renderSendButton();
		deepStrictEqual(said(sendButton), ["Send", ""]);
		autoSend.timer = 1;
		autoSend.left = 3;
		renderSendButton();
		deepStrictEqual(said(sendButton), ["Send 3", "Send 3"]);
		const line = { dataset: {} as Record<string, string> };
		const $ = () => line;
		const els = { conn, connLost: new FakeNode(), messages: { scrollTop: 0, getBoundingClientRect: () => ({ top: 0 }) } }, scroll = { place() {} };
		for (const [state, text] of [["connecting", "Connecting"], ["connected", "Gateway connected"], ["waiting", "Waiting to reconnect"]] as const) {
			appFunctions<{ renderConn: () => void }>(m.app, ["renderConn"], { els, scroll, connState: state, t: m.i18n.t, $ }).renderConn();
			deepStrictEqual([conn.textContent, line.dataset.state], [text, state]);
		}
		m.i18n.setLanguage("ko", null);
		setMicState("idle");
		deepStrictEqual(said(mic), ["마이크", ""]);
		appFunctions<{ renderConn: () => void }>(m.app, ["renderConn"], { els, scroll, connState: "connected", t: m.i18n.t, $ }).renderConn();
		strictEqual(conn.textContent, "게이트웨이 연결됨");
		m.i18n.setLanguage("en", null);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/boot.js", anchor: "async function pickLanguage(" },
	{ file: "web/app.js", anchor: "function uiLocale(" },
	{ file: "web/app.js", anchor: "function renderLanguageSelect(" },
	{ file: "web/app.js", anchor: "function applyUiLanguage(" },
	{ file: "web/app.js", anchor: "async function readUiLanguage(" },
	{ file: "web/app.js", anchor: "async function saveUiLanguage(" },
	{ file: "web/app.js", anchor: "function renderSwitch(" },
	{ file: "web/app.js", anchor: "function infoTipButton(" },
	{ file: "web/app.js", anchor: "const FORMAL_SETTINGS_SHOWN =", lines: 1 },
	{ file: "web/app.js", anchor: "function showFormalSettings(" },
	{ file: "web/app.js", anchor: "function formalStatusText(" },
	{ file: "web/app.js", anchor: "function formalToolDetail(" },
	{ file: "web/app.js", anchor: "function formalToolSummary(" },
	{ file: "web/app.js", anchor: "function formalInstallAction(" },
	{ file: "web/app.js", anchor: "function formalStateNewer(" },
	{ file: "web/app.js", anchor: "function renderFormal(" },
	{ file: "web/app.js", anchor: "function renderLook(" },
	{ file: "web/app.js", anchor: "function applySecurityBody(" },
	{ file: "web/app.js", anchor: "if (body !== null) landFirst(autoCleanEls.toggle);", lines: 1 },
	{ file: "web/app.js", anchor: "async function installFormal(" },
	{ file: "web/app.js", anchor: "function setMicState(" },
	{ file: "web/app.js", anchor: "function renderSendButton(" },
	// The rest of renderConn() is the notice of a lost connection: test/unit/conn-lost-web.guards.ts.
	{ file: "web/app.js", anchor: "els.conn.textContent = t(`conn.${connState}`);", lines: 1 },
];

/** The app.js and boot.js texts and the i18n modules of a mutant tree (runMutant copies web/app.js, web/boot.js, web/i18n.js and web/i18n/main.js). */
export const load = async (_src: string, root: string): Promise<Modules> => ({
	app: readFileSync(join(root, "web/app.js"), "utf8"),
	boot: readFileSync(join(root, "web/boot.js"), "utf8"),
	i18n: await import(join(root, "web/i18n.js")),
	strings: (await import(join(root, "web/i18n/main.js"))).default as Dictionary,
});
