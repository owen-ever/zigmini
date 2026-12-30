import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HEAVY_SLOTS_PATH } from "../../src/heavy-switch.ts";
import type { Dictionary, UiLanguage } from "../../web/i18n.js";
import type * as WebI18n from "../../web/i18n.js";
import type * as ManualWeb from "../../web/manual.js";
import { arrive } from "../../web/motion.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Mutation guard tests for the web/app.js side of the 헤비슬롯 settings (improvement 514, todos 14 and 20): the auto-sizing
// switch that setupSwitch binds to GET/PUT /api/settings/heavy-slots and to the heavy-slots.updated event, and the manual
// that opens at the section a manual link names (the link of the tour's 헤비슬롯 step, web/tour.js) and moves to the
// section a link inside it names (bug 764). app.js draws the page
// at import, so the guards take its source text and run the named functions over an injected context, as
// settings-i18n-web.guards.ts does; the mutation run hands them the mutant's copy.

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	readonly i18n: typeof WebI18n;
	/** The dictionary of web/i18n/main.js. */
	readonly strings: Dictionary;
	/** web/manual.js, whose link rules the click listener of the manual uses. */
	readonly manual: typeof ManualWeb;
}

const NAME_KEY = "settings.heavySlots.title";

/**
 * The switch button as app.js uses it; `shown` is what the user sees: aria-checked, the "on" look and whether it takes a click.
 * As in a browser with the page's stylesheet, a new value starts a move, and `slides` says whether one is under way.
 */
class FakeSwitch {
	#moves: { readonly transitionProperty: string; finish(): void }[] = [];
	readonly attrs = new Map<string, string>();
	readonly classes = new Set<string>();
	readonly classList = {
		toggle: (name: string, force?: boolean): boolean => {
			const on = force ?? !this.classes.has(name);
			if (on) this.classes.add(name);
			else this.classes.delete(name);
			return on;
		},
	};
	disabled = false;
	onclick: (() => Promise<void>) | null = null;
	setAttribute(name: string, value: string): void {
		const before = this.attrs.get(name);
		this.attrs.set(name, value);
		if (name !== "aria-checked" || before === undefined || before === value) return;
		const move = { transitionProperty: "--on", finish: () => { this.#moves = this.#moves.filter((one) => one !== move); } };
		this.#moves = [move];
	}
	getAnimations() { return this.#moves; }
	get slides(): boolean { return this.#moves.length > 0; }
	shown(): [string | undefined, boolean, boolean] { return [this.attrs.get("aria-checked"), this.classes.has("on"), this.disabled]; }
}

const ON: ReturnType<FakeSwitch["shown"]> = ["true", true, false];
const OFF: ReturnType<FakeSwitch["shown"]> = ["false", false, false];
const MALFORMED = Symbol("malformed json");

interface Call {
	readonly url: string;
	readonly init: RequestInit | undefined;
	answer(status: number, body: unknown): void;
	fail(message: string): void;
}

/** A fetch whose requests stay on the wire until the guard answers them, so the guard decides the order of arrival. */
function wire() {
	const calls: Call[] = [];
	const fetch = (url: string, init?: RequestInit) => new Promise((resolve, reject) => {
		calls.push({
			url, init,
			answer: (status, body) => resolve({
				ok: status >= 200 && status < 300, status,
				json: async () => { if (body === MALFORMED) throw new SyntaxError("Unexpected token <"); return body; },
			}),
			fail: (message) => reject(new TypeError(message)),
		});
	});
	return { calls, fetch };
}

interface Switch { read(): Promise<void>; apply(body: unknown): void; render(): void }
type SetupSwitch = (options: { path: string; button: FakeSwitch; nameKey: string; enabled?: boolean }) => Switch;

function rig(m: Modules) {
	m.i18n.registerStrings(m.strings);
	m.i18n.setLanguage("en", null);
	const { calls, fetch } = wire();
	const lines: [string, boolean][] = [];
	const { setupSwitch } = appFunctions<{ setupSwitch: SetupSwitch }>(m.app, ["setupSwitch", "renderSwitch", "landFirst"],
		{ fetch, t: m.i18n.t, toldSwitches: new WeakSet(), arrive, systemLine: (text: string, error = false) => lines.push([text, error]) });
	const button = new FakeSwitch();
	const sw = setupSwitch({ path: HEAVY_SLOTS_PATH, button, nameKey: NAME_KEY, enabled: false });
	const call = (index: number): Call => {
		const found = calls[index];
		if (!found) throw new Error(`no request ${index}: ${calls.length} sent`);
		return found;
	};
	const click = (): Promise<void> => {
		if (!button.onclick) throw new Error("the switch has no click handler");
		return button.onclick();
	};
	return { calls, call, lines, button, sw, click, setupSwitch };
}

/** The failure line of the dictionary for this switch, so the guard pins the composition and not the wording. */
function failureLine(m: Modules, lang: UiLanguage, error: string): string {
	const text = m.strings[lang]["settings.switchFailed"];
	const name = m.strings[lang][NAME_KEY];
	if (!text || !name) throw new Error(`missing dictionary text: ${lang}`);
	return text.replace("{name}", name).replace("{error}", error);
}

class FakeHeading {
	readonly scrolled: unknown[] = [];
	constructor(readonly textContent: string) {}
	scrollIntoView(options: unknown): void { this.scrolled.push(options); }
}

/** The manual body as app.js reads it: the headings the Markdown renderer drew last and the scroll position. */
class FakeManualBody {
	headings: FakeHeading[] = [];
	scrollTop = 0;
	innerHTML = "";
	readonly asked: string[] = [];
	querySelectorAll(selector: string): FakeHeading[] { this.asked.push(selector); return this.headings; }
}

/** A click target of the page: the manual link itself, an element inside it, or an element with no link around it. */
class FakeTarget {
	constructor(private readonly anchor: string | null) {}
	closest(selector: string): { getAttribute(name: string): string | null } | null {
		if (selector !== "[data-manual-anchor]" || this.anchor === null) return null;
		return { getAttribute: (name) => (name === "data-manual-anchor" ? this.anchor : null) };
	}
}

/** The manual dialog's own state and elements, with the loads app.js asks for recorded instead of fetched. */
function manualRig(m: Modules, lang: UiLanguage) {
	const manualView = { open: false, lang, load: 0, opener: null as unknown };
	const shown = { focused: 0, expanded: null as string | null };
	const manualEls = {
		el: { hidden: true },
		open: { setAttribute: (name: string, value: string) => { if (name === "aria-expanded") shown.expanded = value; } },
		title: { focus: () => { shown.focused += 1; } },
	};
	const loads: unknown[][] = [];
	const fns = appFunctions<{ openManual(event: { currentTarget: unknown }): void; openManualAt(anchor: string): void; openManualLink(event: { target: unknown }): void }>(
		m.app, ["openManual", "openManualAt", "openManualLink", "showManual"],
		{ manualView, manualEls, Element: FakeTarget, getLanguage: () => lang, loadManual: (...args: unknown[]) => { loads.push(args); } });
	const state = () => [manualView.open, manualEls.el.hidden, shown.expanded, shown.focused];
	return { ...fns, loads, state, manualView };
}

/** A link the Markdown renderer drew in the manual, or an element inside it. */
class FakeLink {
	constructor(private readonly href: string) {}
	closest(selector: string): { getAttribute(name: string): string | null } | null {
		return selector === "a" ? { getAttribute: (name) => (name === "href" ? this.href : null) } : null;
	}
}

/** The click listener app.js puts on the drawn manual, and what one click does: the browser's own action, the headings moved to, the loads. */
function manualClicks(m: Modules, titles: readonly string[]) {
	const body = new FakeManualBody();
	body.headings = titles.map((title) => new FakeHeading(title));
	const { manualSection } = appFunctions<{ manualSection(anchor: string): FakeHeading | null }>(m.app, ["manualSection"], { manualEls: { body } });
	const listeners: ((event: { target: unknown; preventDefault(): void }) => void)[] = [];
	const loads: unknown[][] = [];
	const context: Record<string, unknown> = {
		...m.manual, manualSection, Element: FakeLink, loadManual: (...args: unknown[]) => { loads.push(args); },
		manualEls: { body: { addEventListener: (type: string, listener: (typeof listeners)[number]) => { if (type === "click") listeners.push(listener); } } },
	};
	const start = m.app.indexOf('manualEls.body.addEventListener("click"'), end = m.app.indexOf('manualEls.el.addEventListener("click"');
	if (start < 0 || end < start) throw new Error("app.js has no click listener on the manual body");
	new Function(...Object.keys(context), m.app.slice(start, end))(...Object.values(context));
	return (target: unknown) => {
		for (const heading of body.headings) heading.scrolled.length = 0;
		loads.length = 0;
		let browser = true;
		for (const listener of listeners) listener({ target, preventDefault: () => { browser = false; } });
		return { browser, moved: body.headings.flatMap((heading) => heading.scrolled.map((options) => [heading.textContent, options])), loads: [...loads] };
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the first value the gateway tells stands at once, whatever came before it, and every later one slides: after a press and when another device set it", run: async (m) => {
		const { button, sw, call, click, setupSwitch } = rig(m);
		// An answer without a value tells nothing: the placeholder stays, and the first value is still to come.
		sw.apply({});
		const first = sw.read();
		call(0).answer(200, { enabled: true });
		await first;
		deepStrictEqual([button.shown(), button.slides], [ON, false]);
		sw.apply({ enabled: false });
		deepStrictEqual([button.shown(), button.slides], [OFF, true]);
		arrive(button);
		// A value that is the same moves nothing, and a press moves the switch only when the gateway has answered.
		sw.apply({ enabled: false });
		const pressed = click();
		deepStrictEqual([button.shown(), button.slides], [OFF, false]);
		call(1).answer(200, { enabled: true });
		await pressed;
		deepStrictEqual([button.shown(), button.slides], [ON, true]);
		arrive(button);
		// A save that fails leaves the switch where it is.
		const refused = click();
		call(2).answer(500, { error: "disk full" });
		await refused;
		deepStrictEqual([button.shown(), button.slides], [ON, false]);
		// Each switch has a first value of its own.
		const other = new FakeSwitch();
		const second = setupSwitch({ path: "/api/settings/main-goal", button: other, nameKey: "settings.mainGoal.title" });
		second.apply({ enabled: false });
		deepStrictEqual([other.shown(), other.slides], [OFF, false]);
	} },
	{ name: "the 헤비슬롯 switch starts off while a switch without a start value starts on, and nothing is sent before the first read", run: (m) => {
		const { button, calls, setupSwitch } = rig(m);
		deepStrictEqual(button.shown(), OFF);
		const other = new FakeSwitch();
		setupSwitch({ path: "/api/settings/main-goal", button: other, nameKey: "settings.mainGoal.title" });
		deepStrictEqual(other.shown(), ON);
		strictEqual(calls.length, 0);
	} },
	{ name: "the first read sets the switch from GET /api/settings/heavy-slots, and an answer that is no state changes nothing", run: async (m) => {
		const { button, sw, call, calls } = rig(m);
		const first = sw.read();
		deepStrictEqual([call(0).url, call(0).init?.method, call(0).init?.cache, call(0).init?.body], ["/api/settings/heavy-slots", undefined, "no-store", undefined]);
		// Nothing is shown before the gateway answers.
		deepStrictEqual(button.shown(), OFF);
		call(0).answer(200, { enabled: true });
		await first;
		deepStrictEqual(button.shown(), ON);
		// A refusal that carries a state, a body without a boolean, unreadable JSON and a dead connection all leave the switch alone.
		const answers: ((request: Call) => void)[] = [
			(request) => request.answer(500, { enabled: false }),
			(request) => request.answer(200, { enabled: "false" }),
			(request) => request.answer(200, {}),
			(request) => request.answer(200, null),
			(request) => request.answer(200, MALFORMED),
			(request) => request.fail("network down"),
		];
		for (const answer of answers) {
			const read = sw.read();
			answer(call(calls.length - 1));
			await read;
			deepStrictEqual(button.shown(), ON);
		}
		const off = sw.read();
		call(calls.length - 1).answer(200, { enabled: false });
		await off;
		deepStrictEqual([button.shown(), calls.length, calls.every((request) => request.url === HEAVY_SLOTS_PATH)], [OFF, 8, true]);
	} },
	{ name: "a click sends PUT with the opposite state and the switch shows what the gateway answers, never its own guess", run: async (m) => {
		const { button, call, lines, click } = rig(m);
		const on = click();
		deepStrictEqual([call(0).url, call(0).init?.method, new Headers(call(0).init?.headers).get("content-type"), JSON.parse(String(call(0).init?.body))],
			["/api/settings/heavy-slots", "PUT", "application/json", { enabled: true }]);
		deepStrictEqual(button.shown(), OFF);
		call(0).answer(200, { enabled: true });
		await on;
		deepStrictEqual(button.shown(), ON);
		const off = click();
		deepStrictEqual(JSON.parse(String(call(1).init?.body)), { enabled: false });
		call(1).answer(200, { enabled: false });
		await off;
		deepStrictEqual(button.shown(), OFF);
		// The gateway kept the old state: the switch shows that, not what the click asked for.
		const kept = click();
		call(2).answer(200, { enabled: false });
		await kept;
		deepStrictEqual([button.shown(), lines], [OFF, []]);
	} },
	{ name: "a failed PUT leaves the switch as it was and says why in the UI language", run: async (m) => {
		const { button, call, calls, lines, click } = rig(m);
		const failures: [(request: Call) => void, string][] = [
			[(request) => request.answer(403, { error: "forbidden" }), "forbidden"],
			// A refusal never changes the switch, even when its body names a state.
			[(request) => request.answer(500, { enabled: true, error: "boom" }), "boom"],
			[(request) => request.answer(502, MALFORMED), "502"],
			[(request) => request.answer(400, {}), "400"],
			[(request) => request.fail("network down"), "network down"],
		];
		for (const [answer] of failures) {
			const pressed = click();
			answer(call(calls.length - 1));
			await pressed;
			deepStrictEqual(button.shown(), OFF);
		}
		deepStrictEqual(lines, failures.map(([, error]) => [failureLine(m, "en", error), true]));
		// A 200 whose body carries no state changes nothing and reports nothing: the setting's event brings the state.
		for (const body of [MALFORMED, {}, { enabled: 1 }]) {
			const pressed = click();
			call(calls.length - 1).answer(200, body);
			await pressed;
		}
		deepStrictEqual([button.shown(), lines.length], [OFF, failures.length]);
		m.i18n.setLanguage("ko", null);
		try {
			const pressed = click();
			call(calls.length - 1).answer(403, { error: "forbidden" });
			await pressed;
			deepStrictEqual([lines.at(-1), failureLine(m, "ko", "forbidden") === failureLine(m, "en", "forbidden")], [[failureLine(m, "ko", "forbidden"), true], false]);
		} finally {
			m.i18n.setLanguage("en", null);
		}
	} },
	{ name: "a second click while a PUT is on the wire sends nothing, and the switch takes a click again after an answer or a failure", run: async (m) => {
		const { button, call, calls, click } = rig(m);
		const first = click();
		const ignored = click();
		strictEqual(calls.length, 1);
		call(0).answer(200, { enabled: true });
		await Promise.all([first, ignored]);
		const second = click();
		strictEqual(calls.length, 2);
		call(1).fail("network down");
		await second;
		const third = click();
		deepStrictEqual([calls.length, JSON.parse(String(call(2).init?.body))], [3, { enabled: false }]);
		call(2).answer(200, { enabled: false });
		await third;
		deepStrictEqual(button.shown(), OFF);
	} },
	{ name: "a change from another window arrives as heavy-slots.updated and is shown; an event without a state changes nothing", run: (m) => {
		const { button, sw, calls } = rig(m);
		const { onServerEvent } = appFunctions<{ onServerEvent: (event: unknown) => void }>(m.app, ["onServerEvent"], {
			heavySlots: sw, devLog: () => {}, applyWaits: [], reconcileAgents: () => false, agentState: { list: [] }, state: { current: "main" },
		});
		const event = (data: unknown) => onServerEvent({ type: "heavy-slots.updated", conv: "*", data });
		event({ enabled: true });
		deepStrictEqual(button.shown(), ON);
		for (const data of [{ enabled: "false" }, {}, null, undefined]) event(data);
		deepStrictEqual(button.shown(), ON);
		event({ enabled: false });
		deepStrictEqual(button.shown(), OFF);
		// The event is the gateway's word; the page asks nothing back.
		strictEqual(calls.length, 0);
	} },
	{ name: "an answer that was on the wire while a newer state arrived is dropped, for a read and for a click", run: async (m) => {
		const { button, sw, call, click } = rig(m);
		// The gateway answered the read with "off" just before another window turned the switch on; the event comes first.
		const slow = sw.read();
		sw.apply({ enabled: true });
		call(0).answer(200, { enabled: false });
		await slow;
		deepStrictEqual(button.shown(), ON);
		// Two reads after a reconnect: the older one's answer comes last and is dropped.
		const older = sw.read();
		const newer = sw.read();
		call(2).answer(200, { enabled: false });
		await newer;
		call(1).answer(200, { enabled: true });
		await older;
		deepStrictEqual(button.shown(), OFF);
		// A click's answer comes after the events of that change and of another window's later change.
		const pressed = click();
		sw.apply({ enabled: true });
		sw.apply({ enabled: false });
		call(3).answer(200, { enabled: true });
		await pressed;
		deepStrictEqual(button.shown(), OFF);
		// An event without a state is no newer state: the answer on the wire still counts.
		const plain = sw.read();
		sw.apply({});
		call(4).answer(200, { enabled: true });
		await plain;
		deepStrictEqual(button.shown(), ON);
	} },
	{ name: "a manual section is found by the anchor of its heading: lower case, punctuation dropped, a hyphen for each space; no anchor and an unknown one find nothing", run: (m) => {
		const body = new FakeManualBody();
		body.headings = ["zigmini manual", "2. Web screen", "Heavy slots", "헤비슬롯", "2.6 Inbox (확인함)", "  Spaced  out ", "!!!", "Heavy slots"].map((text) => new FakeHeading(text));
		const { manualSection } = appFunctions<{ manualSection(anchor: string): FakeHeading | null }>(m.app, ["manualSection"], { manualEls: { body } });
		const found = (anchor: string) => { const heading = manualSection(anchor); return heading === null ? null : body.headings.indexOf(heading); };
		deepStrictEqual(["heavy-slots", "헤비슬롯", "zigmini-manual", "2-web-screen", "26-inbox-확인함", "spaced--out"].map(found), [2, 3, 0, 1, 4, 5]);
		// A heading of punctuation only has an empty anchor: no anchor must not find it.
		deepStrictEqual(["", "Heavy slots", "heavy", "slots", "heavy-slot", "heavy_slots"].map(found), [null, null, null, null, null, null]);
		deepStrictEqual([...new Set(body.asked)], ["h1, h2, h3, h4, h5, h6"]);
	} },
	{ name: "the manual shows the section a load names once it is drawn, and its top when the section is missing or no section is named", run: async (m) => {
		m.i18n.registerStrings(m.strings);
		m.i18n.setLanguage("en", null);
		const body = new FakeManualBody();
		const manualView = { open: true, lang: "en", load: 0 };
		const statuses: [string, boolean][] = [];
		const fetched: string[] = [];
		const { loadManual } = appFunctions<{ loadManual(lang: string, anchor?: string): Promise<void> }>(m.app, ["loadManual", "manualSection"], {
			manualView, manualEls: { body, lang: { textContent: "" }, el: { lang: "" } }, t: m.i18n.t, console: { warn: () => {} },
			otherLang: (lang: string) => (lang === "en" ? "ko" : "en"), manualUrl: (lang: string) => `/api/manual?lang=${lang}`,
			manualFailureText: (status: number) => `failed ${status}`,
			showManualStatus: (text: string, error = false) => { statuses.push([text, error]); },
			fetch: async (url: string) => { fetched.push(url); return { status: 200, ok: true, text: async () => "## Heavy slots" }; },
			// The headings exist only after the Markdown is drawn, so a lookup before the draw would find nothing.
			renderMarkdown: (el: FakeManualBody) => { el.headings = [new FakeHeading("1. Introduction"), new FakeHeading("Heavy slots")]; },
		});
		body.scrollTop = 77;
		await loadManual("en", "heavy-slots");
		deepStrictEqual([body.headings.map((heading) => heading.scrolled), body.scrollTop, fetched], [[[], [{ block: "start" }]], 77, ["/api/manual?lang=en"]]);
		await loadManual("en");
		deepStrictEqual([body.headings.map((heading) => heading.scrolled), body.scrollTop], [[[], []], 0]);
		body.scrollTop = 55;
		await loadManual("ko", "헤비슬롯");
		deepStrictEqual([body.headings.map((heading) => heading.scrolled), body.scrollTop, fetched.at(-1), statuses.at(-1)], [[[], []], 0, "/api/manual?lang=ko", ["", false]]);
	} },
	{ name: "a manual link opens the manual at its section: the dialog is shown once, its title takes the focus and the manual of the UI language is loaded with the link's anchor; a click anywhere else opens nothing", run: (m) => {
		const en = manualRig(m, "en");
		for (const target of [new FakeTarget(null), {}, null, undefined]) en.openManualLink({ target });
		deepStrictEqual([en.state(), en.loads], [[false, true, null, 0], []]);
		en.openManualLink({ target: new FakeTarget("heavy-slots") });
		deepStrictEqual([en.state(), en.loads], [[true, false, "true", 1], [["en", "heavy-slots"]]]);
		// A link pressed while the manual is open moves to its section and takes the focus from nowhere.
		en.openManualAt("2-web-screen");
		deepStrictEqual([en.state(), en.loads], [[true, false, "true", 1], [["en", "heavy-slots"], ["en", "2-web-screen"]]]);
		const ko = manualRig(m, "ko");
		ko.openManualLink({ target: new FakeTarget("헤비슬롯") });
		deepStrictEqual([ko.state(), ko.loads], [[true, false, "true", 1], [["ko", "헤비슬롯"]]]);
	} },
	{ name: "bug 764: a link inside the manual to another of its sections moves there and opens no new tab, the link of the first line switches the language, and any other link stays with the browser", run: (m) => {
		const click = manualClicks(m, ["zigmini manual", "4.2 Device registration", "Heavy slots", "헤비슬롯"]);
		const to = (title: string) => ({ browser: false, moved: [[title, { block: "start" }]], loads: [] });
		deepStrictEqual(click(new FakeLink("#heavy-slots")), to("Heavy slots"));
		deepStrictEqual(click(new FakeLink("#42-device-registration")), to("4.2 Device registration"));
		// The Markdown renderer writes a Korean anchor percent-encoded.
		deepStrictEqual(click(new FakeLink(encodeURI("#헤비슬롯"))), to("헤비슬롯"));
		// A section that is not there: the page stays where it is, still without a new tab.
		deepStrictEqual(click(new FakeLink("#no-such-section")), { browser: false, moved: [], loads: [] });
		deepStrictEqual(click(new FakeLink("manual.ko.md")), { browser: false, moved: [], loads: [["ko"]] });
		for (const target of [new FakeLink("https://example.com/#heavy-slots"), new FakeTarget("heavy-slots"), null]) {
			deepStrictEqual(click(target), { browser: true, moved: [], loads: [] });
		}
	} },
	{ name: "the Manual button still opens the manual at its top: shown once and loaded without a section, and a press on an open manual does nothing", run: (m) => {
		const rig = manualRig(m, "en");
		// Two buttons open it, the head's and the settings row's: the one pressed is kept, so closing can give it the focus back.
		const pressed = { id: "manual-settings-open" };
		rig.openManual({ currentTarget: pressed });
		deepStrictEqual([rig.state(), rig.loads, rig.manualView.opener], [[true, false, "true", 1], [["en"]], pressed]);
		rig.openManual({ currentTarget: { id: "manual-open" } });
		deepStrictEqual([rig.state(), rig.loads, rig.manualView.opener], [[true, false, "true", 1], [["en"]], pressed]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "function setupSwitch(" },
	{ file: "web/app.js", anchor: "function landFirst(" },
	{ file: "web/app.js", anchor: "function manualSection(" },
	{ file: "web/app.js", anchor: "function showManual(" },
	{ file: "web/app.js", anchor: "function openManualAt(" },
	{ file: "web/app.js", anchor: 'manualEls.body.addEventListener("click"' },
];

/** The app.js text, the i18n modules and the manual module of a mutant tree (the `copy` of test/mutation/heavy-slots-web.test.ts). */
export const load = async (_src: string, root: string): Promise<Modules> => ({
	app: readFileSync(join(root, "web/app.js"), "utf8"),
	i18n: await import(join(root, "web/i18n.js")),
	strings: (await import(join(root, "web/i18n/main.js"))).default as Dictionary,
	manual: await import(join(root, "web/manual.js")),
});
