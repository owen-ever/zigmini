import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Dictionary } from "../../web/i18n.js";
import type * as GuideModule from "../../web/setup-guide.js";
import type * as SpotModule from "../../web/spotlight.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeEl, FakeEvent, FakeStorage, FakeWindow, press, type Rect } from "../fixtures/tour-dom.ts";
import { type Files, load as loadPage, namedStates, parse, SERVER } from "./bootstrap-page-web.guards.ts";

// Mutation guard tests of the guide of the first setup (web/setup-guide.js, work 47ca2c5d) and of what it added to the spotlight
// (web/spotlight.js placeBeside): the list holds every state the installer page can name, each kind does what it promises (one
// control for a press, no button for a wait, a text and free answers for a read), the bubble never covers what it shines on, the
// guide takes no key and no press from the page, closes until the next thing to do, says after its limit that a wait takes long,
// and follows the page. They take the modules as a parameter so test/mutation/setup-guide-web.test.ts runs them on a mutated copy.

export interface Modules {
	readonly guide: typeof GuideModule;
	readonly spot: typeof SpotModule;
	readonly words: Dictionary;
	/** The installer page's own files: its script names the states, its markup holds what the guide shines on. */
	readonly page: Files;
}

const ROOT = join(import.meta.dir, "../..");
const PAGE = "installer";
const VIEW = { width: 1000, height: 800 };
const BUBBLE = { width: 360, height: 120 };
const box = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom });
const apart = (a: Rect, b: Rect) => a.left >= b.right || a.right <= b.left || a.top >= b.bottom || a.bottom <= b.top;

interface Watched { readonly subtree?: boolean; readonly childList?: boolean; readonly attributes?: boolean; readonly attributeFilter?: readonly string[] }
type Told = (records: { target: FakeEl }[]) => void;
interface Watch { readonly tell: Told; readonly node: FakeEl; readonly options: Watched }

/** An observer that keeps where it was asked to watch and for what, as a browser's does. */
function observerOf(watches: Watch[]) {
	return class {
		readonly tell: Told;
		constructor(tell: Told) { this.tell = tell; }
		observe(node?: FakeEl, options: Watched = {}): void {
			// A browser refuses a list of attributes to watch with the attributes switched off.
			if (options.attributeFilter !== undefined && options.attributes === false) throw new TypeError("attributes_off_with_a_filter");
			if (node !== undefined) watches.push({ tell: this.tell, node, options });
		}
		disconnect(): void {}
	};
}

/**
 * A window that hears what a browser's window hears: a resize reaches every listener, the scroll of a part of the page only a listener
 * that asked for it on the way down (a scroll does not bubble), and a change of the page only an observer that watches that place for
 * that kind of change.
 */
class GuideWindow extends FakeWindow {
	private readonly heard: { readonly type: string; readonly fn: () => void; readonly capture: boolean }[] = [];
	private readonly watches: Watch[] = [];
	override readonly MutationObserver = observerOf(this.watches);
	override addEventListener(type?: string, fn?: () => void, capture?: boolean): void {
		if (type !== undefined && fn !== undefined) this.heard.push({ type, fn, capture: capture === true });
	}
	resized(): void {
		for (const { type, fn } of this.heard) if (type === "resize") fn();
	}
	scrolledInside(): void {
		for (const { type, fn, capture } of this.heard) if (type === "scroll" && capture) fn();
	}
	/** The page changed at `target`: its attribute of that name, or without a name what it holds. */
	changed(target: FakeEl, attribute?: string): void {
		for (const { tell, node, options } of this.watches) {
			const there = target === node || (options.subtree === true && node.contains(target));
			const asked = attribute === undefined ? options.childList === true
				: (options.attributes ?? options.attributeFilter !== undefined) && (options.attributeFilter?.includes(attribute) ?? true);
			if (there && asked) tell([{ target }]);
		}
	}
}

/**
 * The parts of the installer page the guide shines on, with their places in a window of 1000 by 800: the consent step (its title, the notice, the
 * field for the word, the two answers) and the install step (the phases, the bar, the line of seconds, the sentence of a failure and the
 * button that comes after it). One step shows at a time, as on the page. The guide is installed on it with a clock and a storage of the test's own.
 */
function guidePage(m: Modules, storage = new FakeStorage()) {
	const doc = new FakeDocument();
	const win = new GuideWindow(VIEW.width, VIEW.height);
	const html = doc.createElement("html");
	html.setAttribute("lang", "en");
	Object.assign(doc, { documentElement: html, fonts: { ready: Promise.resolve() } });
	const make = (tag: string, id: string, rect: Rect, parent: FakeEl = doc.body, className = "") => {
		const el = doc.createElement(tag);
		if (id) el.id = id;
		if (className) el.className = className;
		el.rect = rect;
		parent.append(el);
		return el;
	};
	const consent = make("section", "step-consent", box(300, 100, 700, 560));
	const head = make("header", "", box(300, 100, 700, 182), consent, "head");
	const notice = make("pre", "notice", box(300, 200, 700, 320), consent);
	const field = make("div", "", box(300, 338, 700, 410), consent, "field");
	const answer = make("input", "consent-answer", box(300, 366, 620, 410), field);
	const foot = make("footer", "", box(300, 434, 700, 502), consent, "foot");
	const decline = make("button", "consent-decline", box(300, 458, 420, 502), foot);
	const agree = make("button", "consent-agree", box(620, 458, 700, 502), foot);
	agree.disabled = true;
	const install = make("section", "step-install", box(300, 100, 700, 560));
	const phases = make("ol", "phases", box(300, 200, 700, 400), install);
	make("progress", "install-progress", box(300, 418, 700, 424), install);
	const seconds = make("p", "install-wait", box(300, 442, 700, 462), install);
	const error = make("p", "install-error", box(300, 442, 600, 486), install);
	const retry = make("button", "install-go", box(620, 500, 700, 544), install);
	seconds.hidden = error.hidden = retry.hidden = true;
	const pressed: string[] = [];
	for (const button of [decline, agree, retry]) button.onclick = () => { pressed.push(button.id); };
	const stage = (step: "consent" | "install") => { consent.hidden = step !== "consent"; install.hidden = step !== "install"; };
	stage("install");

	const clock = { now: 1_000_000 };
	const said: string[] = [];
	const guide = m.guide.installGuide(doc as unknown as Document, win as unknown as Window & typeof globalThis, {
		page: PAGE, storage, now: () => clock.now,
		say: (key) => { said.push(key); return m.words[html.getAttribute("lang") as "en" | "ko"][key] ?? `missing:${key}`; },
	});
	const root = doc.querySelector(`#${m.guide.GUIDE_ID}`)!;
	const part = (name: string) => root.querySelector(`.guide-${name}`)!;
	// A bubble has a size in a browser; where it stands is what the guide writes into its style.
	part("bubble").rect = box(0, 0, BUBBLE.width, BUBBLE.height);
	const px = (el: FakeEl, name: string) => Number.parseInt(el.style[name] ?? "", 10);
	const placed = (el: FakeEl) => box(px(el, "left"), px(el, "top"), px(el, "left") + px(el, "width"), px(el, "top") + px(el, "height"));
	return {
		doc, win, html, storage, clock, guide, root, part, pressed, said, stage, consent, head, notice, field, answer, foot, decline, agree, install, phases, seconds, error, retry,
		live: () => doc.querySelector(".guide-live")!,
		ring: () => placed(part("ring")),
		shade: (side: string) => placed(root.querySelectorAll(".guide-shade").find((el) => el.dataset["side"] === side)!),
		bubble: () => box(px(part("bubble"), "left"), px(part("bubble"), "top"), px(part("bubble"), "left") + BUBBLE.width, px(part("bubble"), "top") + BUBBLE.height),
		lines: () => ["label", "text", "hint"].map((name) => (part(name).hidden ? null : part(name).textContent)),
		/** The page changed outside the guide (what an element holds or, with a name, one of its attributes), and the next frame came. */
		change: (target: FakeEl, attribute?: string) => { win.changed(target, attribute); win.flush(); },
	};
}

const padded = (m: Modules, rect: Rect) => box(rect.left - m.spot.HOLE_PAD, rect.top - m.spot.HOLE_PAD, rect.right + m.spot.HOLE_PAD, rect.bottom + m.spot.HOLE_PAD);
const keysOf = (m: Modules, page: string, entry: GuideModule.GuideEntry, slow = false) => {
	const lines = m.guide.guideLines(page, entry, slow);
	return [lines.label, lines.text, ...(lines.hint === null ? [] : [lines.hint])];
};
const entryOf = (m: Modules, id: string) => m.guide.guideEntry(PAGE, id)!;
const saysOf = (m: Modules, id: string, slow = false, lang: "en" | "ko" = "en") => {
	const lines = m.guide.guideLines(PAGE, entryOf(m, id), slow);
	return [lines.label, lines.text, lines.hint].map((key) => (key === null ? null : m.words[lang][key]));
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "list: every state the installer page can name has an entry, and the list holds no state the page never names", run: async (m) => {
		const named = await namedStates(m.page, SERVER);
		deepStrictEqual(named.filter(([, name]) => name === null || m.guide.guideEntry(PAGE, name) === null), []);
		deepStrictEqual([...new Set(named.map(([, name]) => name))].sort(), m.guide.GUIDE[PAGE]!.map((entry) => entry.id).sort());
		// A state the list does not hold has no entry, on a page it knows and on one it does not.
		deepStrictEqual([m.guide.guideEntry(PAGE, "install.unheard"), m.guide.guideEntry(PAGE, null), m.guide.guideEntry("unheard", "consent")], [null, null, null]);
	} },
	{ name: "list: an entry is whole for its kind: a press names one button alone, a wait no button, a read leaves every answer of its step free, and no guide has its reason", run: (m) => {
		const markup = parse(m.page.html);
		deepStrictEqual(m.guide.GUIDE_KINDS, ["press", "choose", "wait", "done", "read", "none"]);
		for (const entry of m.guide.GUIDE[PAGE]!) {
			ok(m.guide.GUIDE_KINDS.includes(entry.kind), entry.id);
			if (entry.kind === "none") {
				deepStrictEqual([entry.target, (entry.why ?? "").trim().length > 20], [undefined, true], entry.id);
				continue;
			}
			const shone = entry.target!.split(",").map((selector) => markup.querySelectorAll(selector.trim()));
			// Every selector names something of the page's own markup.
			ok(shone.every((nodes) => nodes.length > 0), entry.id);
			const tags = shone.flat().map((node) => node.tagName);
			if (entry.kind === "press") deepStrictEqual(tags, ["button"], entry.id);
			else ok(!tags.includes("button") && !tags.includes("input"), entry.id);
			const step = shone[0]![0]!.closest("section")!;
			const kept = (entry.clear ?? "").split(",").filter((selector) => selector.trim() !== "").map((selector) => markup.querySelectorAll(selector.trim()));
			// What the bubble keeps off is part of the same step.
			ok(kept.every((nodes) => nodes.length > 0 && nodes.every((node) => node.closest("section") === step)), entry.id);
			// A press that follows a failure keeps off the sentence that says what to do first.
			const failure = step.querySelector('[role="alert"]');
			if (entry.kind === "press" && failure !== null) ok(kept.flat().includes(failure), entry.id);
			if (entry.kind !== "read") continue;
			// A step to read that asks for an answer keeps off its title and the whole of its field and answers.
			const controls = [...step.querySelectorAll("button"), ...step.querySelectorAll("input")];
			const title = step.querySelector(".head");
			if (controls.length > 0) ok(title !== null && kept.flat().includes(title), entry.id);
			for (const control of controls) ok(kept.flat().some((area) => area.querySelector(`#${control.id}`) !== null), `${entry.id}: ${control.id}`);
		}
		const kinds = Object.fromEntries(m.guide.GUIDE[PAGE]!.map((entry) => [entry.id, entry.kind]));
		// Both steps that ask for an answer are read, never pressed: the guide does not point at a yes.
		deepStrictEqual([kinds["consent"], kinds["license"], kinds["language"], kinds["end.declined"], kinds["end.license"], kinds["done"]], ["read", "read", "none", "none", "none", "done"]);
		deepStrictEqual(Object.entries(kinds).filter(([id]) => id.startsWith("install.failed.") || id === "start.failed").map(([, kind]) => kind), ["press", "press", "press", "press", "press"]);
		ok(Object.isFrozen(m.guide.GUIDE[PAGE]) && m.guide.GUIDE[PAGE]!.every((entry) => Object.isFrozen(entry)));
	} },
	{ name: "list: a wait has the operator's limit for longer than usual, and every line the bubble can say is in both languages with no line to spare", run: (m) => {
		const entries = m.guide.GUIDE[PAGE]!;
		deepStrictEqual(entries.filter((entry) => entry.slow !== undefined).map((entry) => [entry.id, entry.kind, entry.slow]),
			[["install.git", "wait", 120_000], ["install.download", "wait", 240_000], ["install.check", "wait", 180_000], ["start.wait", "wait", 120_000]]);
		// Every page of the list counts, so a page that is added brings its lines without a change here.
		const used = new Set(["guide.close", ...Object.entries(m.guide.GUIDE).flatMap(([page, states]) =>
			states.filter((entry) => entry.kind !== "none").flatMap((entry) => [...keysOf(m, page, entry), ...(entry.slow === undefined ? [] : keysOf(m, page, entry, true))]))]);
		for (const lang of ["en", "ko"] as const) {
			deepStrictEqual([...used].filter((key) => (m.words[lang][key] ?? "").trim() === ""), [], lang);
			deepStrictEqual(Object.keys(m.words[lang]).filter((key) => !used.has(key)), [], lang);
		}
		// No line has a hole to fill, and no line is the same in both languages.
		for (const key of used) deepStrictEqual([/\{\w+\}/.test(`${m.words.en[key]}${m.words.ko[key]}`), m.words.en[key] === m.words.ko[key]], [false, false], key);
	} },
	{ name: "lines: a state says what kind of moment it is, its own sentence and what goes with its kind; a slow wait says so and what to do; a state may say its own first line", run: (m) => {
		const lines = (id: string, slow?: boolean) => m.guide.guideLines(PAGE, entryOf(m, id), slow);
		deepStrictEqual(lines("install.download"), { label: "guide.label.wait", text: "guide.installer.install.download", hint: "guide.hint.wait" });
		deepStrictEqual(lines("install.download", true), { label: "guide.label.slow", text: "guide.installer.install.download", hint: "guide.installer.install.download.slow" });
		deepStrictEqual(lines("install.download", false), lines("install.download"));
		deepStrictEqual(lines("consent"), { label: "guide.label.read", text: "guide.installer.consent", hint: "guide.hint.read" });
		deepStrictEqual(lines("install.failed.disk"), { label: "guide.label.press", text: "guide.installer.install.failed.disk", hint: null });
		deepStrictEqual(lines("done"), { label: "guide.label.done", text: "guide.installer.done", hint: null });
		deepStrictEqual(lines("end.stopped"), { label: "guide.installer.end.stopped.label", text: "guide.installer.end.stopped", hint: null });
		deepStrictEqual(m.guide.guideLines("setup", { id: "accounts", kind: "wait", hint: "guide.setup.accounts.more" }), { label: "guide.label.wait", text: "guide.setup.accounts", hint: "guide.setup.accounts.more" });
	} },
	{ name: "slow and closed: a wait is slow from its limit on and never without one; a closed guide is kept by page, step and kind", run: (m) => {
		deepStrictEqual([m.guide.isSlow({ slow: 1000 }, 999), m.guide.isSlow({ slow: 1000 }, 1000), m.guide.isSlow({ slow: 1000 }, 1001), m.guide.isSlow({}, 1_000_000_000)], [false, true, true, false]);
		deepStrictEqual([m.guide.closeKey(PAGE, { id: "install.download", kind: "wait" }), m.guide.closeKey(PAGE, { id: "install.failed.offline", kind: "press" }), m.guide.closeKey("setup", { id: "accounts", kind: "press" })],
			["installer:install:wait", "installer:install:press", "setup:accounts:press"]);
		deepStrictEqual([m.guide.GUIDE_ID, m.guide.GUIDE_STATE_ATTR, m.guide.GUIDE_CLOSED_KEY], ["zgw-guide", "data-guide", "zgw.guide.closed"]);
	} },
	{ name: "place: the bubble stands below the hole, else above, else at its right, else at its left, centred and kept on the screen", run: (m) => {
		const at = (hole: Rect, clear: Rect[] = []) => { const place = m.spot.placeBeside(hole, BUBBLE, VIEW, clear); return [place.side, place.left, place.top]; };
		deepStrictEqual(at(box(300, 100, 500, 200)), ["below", 220, 212]);
		deepStrictEqual([at(box(0, 100, 40, 200)), at(box(960, 100, 1000, 200))], [["below", 8, 212], ["below", 632, 212]]);
		// Below fits to the last pixel; one more and the bubble goes above, which fits down to the margin.
		deepStrictEqual([at(box(300, 560, 500, 660)), at(box(300, 561, 500, 661))], [["below", 220, 672], ["above", 220, 429]]);
		deepStrictEqual([at(box(300, 140, 500, 700)), at(box(300, 139, 500, 700))], [["above", 220, 8], ["right", 512, 359.5]]);
		deepStrictEqual([at(box(420, 139, 620, 700)), at(box(420, 139, 621, 700))], [["right", 632, 359.5], ["left", 48, 359.5]]);
		deepStrictEqual([at(box(380, 139, 990, 700)), at(box(600, 139, 900, 700))], [["left", 8, 359.5], ["left", 228, 359.5]]);
		// Beside the hole the bubble stays on the screen: as high and as low as the margin lets it.
		deepStrictEqual([at(box(300, 0, 500, 90), [box(0, 130, 500, 800)]), at(box(300, 700, 500, 800), [box(0, 0, 500, 690)])], [["right", 512, 8], ["right", 512, 672]]);
		for (const hole of [box(300, 100, 500, 200), box(300, 561, 500, 661), box(300, 139, 500, 700), box(600, 139, 900, 700)]) deepStrictEqual(m.spot.placeBeside(hole, BUBBLE, VIEW).hole, hole);
	} },
	{ name: "place: where nothing beside the hole has room the bubble takes an edge of the screen and the hole ends before it, so the bubble never covers what the guide shines on", run: (m) => {
		const whole = box(100, 0, 900, 800);
		const low = m.spot.placeBeside(whole, BUBBLE, VIEW);
		deepStrictEqual([low.side, low.left, low.top, low.hole], ["low", 320, 672, box(100, 0, 900, 660)]);
		const high = m.spot.placeBeside(whole, BUBBLE, VIEW, [box(100, 700, 900, 760)]);
		deepStrictEqual([high.side, high.left, high.top, high.hole], ["high", 320, 8, box(100, 140, 900, 800)]);
		// A hole that an edge would leave under HOLE_MIN is not cut there.
		const small = { width: 400, height: 300 };
		strictEqual(m.spot.HOLE_MIN, 32);
		deepStrictEqual([m.spot.placeBeside(box(0, 128, 400, 300), BUBBLE, small).side, m.spot.placeBeside(box(0, 128, 400, 300), BUBBLE, small).hole, m.spot.placeBeside(box(0, 129, 400, 300), BUBBLE, small).side, m.spot.placeBeside(box(0, 129, 400, 300), BUBBLE, small).hole],
			["low", box(0, 128, 400, 160), "high", box(0, 140, 400, 300)]);
		// A window smaller than the bubble: the lower edge, and a hole that is closed rather than turned inside out.
		const none = m.spot.placeBeside(box(0, 10, 300, 90), BUBBLE, { width: 300, height: 100 });
		deepStrictEqual([none.side, none.left, none.hole], ["low", 8, box(0, 10, 300, 10)]);
		for (const [hole, clear] of [[whole, []], [whole, [box(100, 700, 900, 760)]], [box(0, 128, 400, 300), []], [box(300, 100, 500, 200), []], [box(300, 139, 500, 700), []]] as const) {
			const place = m.spot.placeBeside(hole, BUBBLE, VIEW, clear);
			ok(apart({ left: place.left, top: place.top, right: place.left + BUBBLE.width, bottom: place.top + BUBBLE.height }, place.hole), JSON.stringify(place));
		}
	} },
	{ name: "place: the bubble keeps off the field and the answers where it can, touching is not covering, and with no free place it covers as few of them as it can", run: (m) => {
		const hole = box(300, 300, 500, 400);
		const side = (clear: Rect[]) => m.spot.placeBeside(hole, BUBBLE, VIEW, clear).side;
		// Below is (220,412)-(580,532), above (220,168)-(580,288), right (512,290)-(872,410), left (-72,...) has no room.
		deepStrictEqual([side([]), side([box(0, 420, 1000, 440)])], ["below", "above"]);
		// With a box under the place below and a box under the place above, the bubble goes further down under the boxes below the hole
		// or further up over those above it, the nearest first. A box that begins where the hole ends is below it, one that ends where it begins above it.
		const at = (clear: Rect[], from = hole) => { const place = m.spot.placeBeside(from, BUBBLE, VIEW, clear); return [place.side, place.top]; };
		deepStrictEqual([at([box(0, 420, 1000, 440), box(0, 200, 1000, 220)]), at([box(0, 400, 1000, 440), box(0, 200, 1000, 220)])], [["below", 452], ["below", 452]]);
		deepStrictEqual(at([box(0, 280, 1000, 300), box(0, 420, 1000, 792)]), ["above", 148]);
		deepStrictEqual([at([box(600, 260, 1000, 400), box(0, 220, 1000, 240)], box(300, 100, 500, 200)), at([box(600, 300, 1000, 480), box(0, 560, 1000, 580)], box(300, 600, 500, 700))], [["below", 252], ["above", 428]]);
		// No room under the boxes below and none over the boxes above: beside the hole.
		deepStrictEqual(at([box(0, 420, 1000, 792), box(0, 8, 1000, 220)]), ["right", 290]);
		deepStrictEqual([side([box(0, 532, 1000, 600)]), side([box(0, 531, 1000, 600)]), side([box(0, 300, 220, 500)]), side([box(0, 300, 221, 500)])], ["below", "above", "below", "above"]);
		deepStrictEqual([side([box(580, 412, 700, 532)]), side([box(579, 412, 700, 532)]), side([box(0, 400, 1000, 412)]), side([box(0, 400, 1000, 413)])], ["below", "above", "below", "above"]);
		// Every place is taken: below stands when none is better, and a place that covers fewer of them goes before it.
		strictEqual(side([box(0, 0, 1000, 800)]), "below");
		deepStrictEqual([at([box(0, 0, 1000, 800), box(230, 420, 300, 440)]), at([box(0, 0, 1000, 800), box(230, 420, 300, 440), box(230, 180, 300, 200)])], [["above", 168], ["below", 452]]);
		strictEqual(m.spot.placeBeside(box(100, 0, 900, 800), BUBBLE, VIEW, [box(0, 0, 1000, 800)]).side, "low");
	} },
	{ name: "place: where no place is free, the words to read before the press stay uncovered, and among such places the one that covers the fewest stands", run: (m) => {
		const hole = box(300, 300, 500, 400);
		const at = (clear: Rect[], read: Rect[] = []) => { const place = m.spot.placeBeside(hole, BUBBLE, VIEW, [...clear, ...read], read); return [place.side, place.top]; };
		// The words stand over the whole space above the hole. Two controls fill the space below it, and two more stand at its right.
		const words = box(0, 8, 1000, 288), controls = [box(0, 401, 1000, 792), box(0, 402, 1000, 791), box(600, 290, 700, 300), box(600, 310, 700, 320)];
		deepStrictEqual([at([...controls, words]), at(controls, [words])], [["above", 168], ["below", 412]]);
		deepStrictEqual(at(controls, [box(0, 0, 1000, 800)]), ["above", 168]);
	} },
	{ name: "press: the guide shines on the one button and says what it does; it presses nothing, takes the keyboard from nothing and dims the page around the hole", run: (m) => {
		const p = guidePage(m);
		p.retry.hidden = false;
		strictEqual(p.guide.shown(), false);
		p.guide.show("install.failed.offline");
		const hole = padded(m, p.retry.rect!);
		deepStrictEqual([p.guide.shown(), p.root.hidden, p.root.dataset["kind"], p.ring(), p.lines()], [true, false, "press", hole, saysOf(m, "install.failed.offline")]);
		deepStrictEqual([p.shade("top"), p.shade("bottom"), p.shade("left"), p.shade("right")],
			[box(0, 0, VIEW.width, hole.top), box(0, hole.bottom, VIEW.width, VIEW.height), box(0, hole.top, hole.left, hole.bottom), box(hole.right, hole.top, VIEW.width, hole.bottom)]);
		deepStrictEqual([p.part("bubble").dataset["side"], apart(p.bubble(), p.ring()), p.bubble().left >= 0 && p.bubble().right <= VIEW.width && p.bubble().bottom <= VIEW.height], ["below", true, true]);
		// Nothing is pressed, focused, made inert or marked for the guide: the page is as it was.
		deepStrictEqual([p.pressed, p.doc.activeElement === p.doc.body, p.doc.querySelectorAll("[inert]").length, p.retry.attrs.size, p.part("mark").className], [[], true, 0, 1, "i guide-mark"]);
		const tab = press(p.doc, p.retry, "Tab"), enter = press(p.doc, p.retry, "Enter");
		deepStrictEqual([tab.down.defaultPrevented, enter.down.defaultPrevented, p.pressed, p.guide.shown()], [false, false, ["install-go"], true]);
		p.retry.focus();
		strictEqual(p.doc.activeElement, p.retry);
		// The sentence of the failure stays to be read: in a window with no room under the button the bubble goes over that sentence, not on it.
		p.error.hidden = false;
		p.win.innerHeight = 600;
		p.win.resized();
		p.win.flush();
		deepStrictEqual([p.part("bubble").dataset["side"], p.bubble().top, apart(p.bubble(), p.error.rect!), apart(p.bubble(), p.ring())], ["above", p.error.rect!.top - m.spot.BUBBLE_GAP - BUBBLE.height, true, true]);
	} },
	{ name: "wait: the guide shines on the place that shows the work and on no button, turns its mark, and says what goes on and that nothing has to be pressed", run: (m) => {
		const p = guidePage(m);
		p.guide.show("install.download");
		const work = box(300, 200, 700, 424);
		deepStrictEqual([p.root.dataset["kind"], p.ring(), p.lines(), p.part("mark").className], ["wait", padded(m, work), saysOf(m, "install.download"), "i guide-mark guide-turning"]);
		strictEqual(p.lines()[2], m.words.en["guide.hint.wait"]);
		// The line of seconds belongs to the work while it shows, and the place follows it.
		p.seconds.hidden = false;
		p.change(p.seconds, "hidden");
		deepStrictEqual(p.ring(), padded(m, box(300, 200, 700, 462)));
		// The next kind takes the turning away.
		p.retry.hidden = false;
		p.guide.show("install.failed.other");
		deepStrictEqual([p.part("mark").className, p.root.dataset["kind"], p.part("hint").hidden], ["i guide-mark", "press", true]);
		p.guide.show("done");
		strictEqual(p.guide.shown(), false);
	} },
	{ name: "the bubble hides no way out: it keeps off every control that can be pressed or filled in, whatever the state, and its own close button is none of them", run: (m) => {
		const p = guidePage(m);
		p.guide.show("install.download");
		const side = () => p.part("bubble").dataset["side"];
		strictEqual(side(), "below");
		// A button comes where the bubble stands, as "Cancel sign-in" does under a sign-in that waits.
		p.retry.hidden = false;
		p.change(p.retry);
		deepStrictEqual([side(), apart(p.bubble(), p.retry.rect!), apart(p.bubble(), p.ring())], ["above", true, true]);
		// Its own close button stands in the bubble, and the next frame finds the same place.
		p.part("close").rect = box(p.bubble().right - 40, p.bubble().top + 8, p.bubble().right - 12, p.bubble().top + 36);
		p.change(p.phases);
		strictEqual(side(), "above");
		// A button that is off is in nobody's way.
		p.retry.disabled = true;
		p.change(p.retry);
		strictEqual(side(), "below");
		for (const [tag, href] of [["a", "https://example.com"], ["input", null], ["select", null], ["textarea", null], ["summary", null]] as const) {
			const control = p.doc.createElement(tag);
			control.rect = box(320, 450, 400, 480);
			if (href !== null) control.setAttribute("href", href);
			p.install.append(control);
			p.change(control);
			strictEqual(side(), "above", tag);
			control.remove();
			p.change(p.install);
			strictEqual(side(), "below", tag);
		}
	} },
	{ name: "press: where two accounts have the same button the guide shines on the first alone, keeps its bubble off both notes and buttons, and goes to the other when the first is gone", run: (m) => {
		const doc = new FakeDocument();
		const win = new GuideWindow(VIEW.width, VIEW.height);
		Object.assign(doc, { fonts: { ready: Promise.resolve() } });
		const [first, second] = [200, 400].map((top) => {
			const block = doc.createElement("div");
			block.setAttribute("data-part", "one-more");
			const note = doc.createElement("p");
			note.rect = box(300, top, 700, top + 40);
			const button = doc.createElement("button");
			button.setAttribute("data-action", "one-more");
			button.rect = box(300, top + 50, 420, top + 90);
			block.append(note, button);
			doc.body.append(block);
			return { block, note, button };
		}) as [{ block: FakeEl; note: FakeEl; button: FakeEl }, { block: FakeEl; note: FakeEl; button: FakeEl }];
		const guide = m.guide.installGuide(doc as unknown as Document, win as unknown as Window & typeof globalThis, { page: "setup", storage: new FakeStorage(), now: () => 0, say: (key) => m.words.en[key] ?? `missing:${key}` });
		const part = (name: string) => doc.querySelector(`.guide-${name}`)!;
		part("bubble").rect = box(0, 0, BUBBLE.width, BUBBLE.height);
		const px = (name: string, side: string) => Number.parseInt(part(name).style[side] ?? "", 10);
		const ring = () => box(px("ring", "left"), px("ring", "top"), px("ring", "left") + px("ring", "width"), px("ring", "top") + px("ring", "height"));
		guide.show("accounts.oneMore");
		deepStrictEqual([guide.shown(), ring(), part("label").textContent, part("text").textContent], [true, padded(m, first.button.rect!), m.words.en["guide.label.press"], m.words.en["guide.setup.accounts.oneMore"]]);
		const bubble = box(px("bubble", "left"), px("bubble", "top"), px("bubble", "left") + BUBBLE.width, px("bubble", "top") + BUBBLE.height);
		deepStrictEqual([first.note, first.button, second.note, second.button].map((el) => apart(bubble, el.rect!)), [true, true, true, true]);
		first.block.remove();
		win.changed(doc.body);
		win.flush();
		deepStrictEqual(ring(), padded(m, second.button.rect!));
	} },
	{ name: "read: the guide shines on the text, keeps its bubble off the field and both answers, and types, chooses and presses nothing", run: (m) => {
		const p = guidePage(m);
		p.stage("consent");
		p.guide.show("consent");
		deepStrictEqual([p.root.dataset["kind"], p.ring(), p.lines(), p.part("bubble").dataset["side"]], ["read", padded(m, p.notice.rect!), saysOf(m, "consent"), "below"]);
		// The title and the text come first, then the field and the answers, then the bubble: nothing of the step is under it.
		deepStrictEqual([p.bubble().top, apart(p.bubble(), p.head.rect!), apart(p.bubble(), p.field.rect!), apart(p.bubble(), p.foot.rect!), apart(p.bubble(), p.ring())], [p.foot.rect!.bottom + m.spot.BUBBLE_GAP, true, true, true, true]);
		deepStrictEqual([p.answer.value, p.agree.disabled, p.pressed, p.doc.activeElement === p.doc.body], ["", true, [], true]);
		// Both answers and the field work under the guide as without it.
		p.answer.focus();
		p.decline.click();
		deepStrictEqual([p.doc.activeElement === p.answer, p.pressed, p.guide.shown()], [true, ["consent-decline"], true]);
		// A window too short for that: the bubble goes over the title before it covers the field or an answer.
		p.win.innerHeight = 600;
		p.win.resized();
		p.win.flush();
		deepStrictEqual([p.part("bubble").dataset["side"], apart(p.bubble(), p.field.rect!), apart(p.bubble(), p.foot.rect!), apart(p.bubble(), p.ring())], ["above", true, true, true]);
	} },
	{ name: "none and unknown: a state without a guide, a state the list does not hold and no state at all show nothing, and a place that is not on the page waits for it", run: (m) => {
		const p = guidePage(m);
		for (const id of ["language", "end.declined", "end.license", "install.unheard", null]) {
			p.guide.show("install.download");
			strictEqual(p.guide.shown(), true);
			p.guide.show(id);
			deepStrictEqual([p.guide.shown(), p.root.hidden, p.live().textContent], [false, true, ""], String(id));
			// The page goes on changing, and a close has nothing to close: still no guide, and nothing is kept.
			p.change(p.phases);
			p.guide.close();
			deepStrictEqual([p.guide.shown(), p.storage.getItem("zgw.guide.closed")], [false, null], String(id));
		}
		// The button of a failure is not drawn yet: no guide until the page shows it.
		p.guide.show("install.failed.disk");
		strictEqual(p.guide.shown(), false);
		p.retry.hidden = false;
		p.change(p.retry);
		deepStrictEqual([p.guide.shown(), p.ring()], [true, padded(m, p.retry.rect!)]);
		p.retry.hidden = true;
		p.change(p.retry);
		strictEqual(p.guide.shown(), false);
	} },
	{ name: "done: the guide changes its kind in place and says that it is done", run: (m) => {
		const p = guidePage(m);
		const wait = p.doc.createElement("p");
		wait.id = "start-wait";
		wait.rect = box(300, 200, 700, 220);
		p.install.append(wait);
		p.guide.show("start.wait");
		deepStrictEqual([p.root.dataset["kind"], p.ring(), p.part("mark").className, p.root.hasAttribute("data-ended")], ["wait", padded(m, wait.rect), "i guide-mark guide-turning", false]);
		p.guide.show("done");
		deepStrictEqual([p.root.dataset["kind"], p.ring(), p.part("mark").className, p.lines(), p.root.hasAttribute("data-ended")], ["done", padded(m, wait.rect), "i guide-mark", saysOf(m, "done"), true]);
	} },
	{ name: "closing: the button and Escape close the guide, the page goes on, and it stays away from the same step while that asks for the same thing", run: (m) => {
		const p = guidePage(m);
		p.guide.show("install.download");
		const close = p.part("close");
		deepStrictEqual([close.tag, close.type, close.getAttribute("aria-label"), close.isShown()], ["button", "button", m.words.en["guide.close"], true]);
		close.click();
		deepStrictEqual([p.guide.shown(), p.storage.getItem("zgw.guide.closed"), p.live().textContent], [false, "installer:install:wait", ""]);
		// The page names the same state again at every poll, and the other phases of the install: the guide stays away.
		for (const id of ["install.download", "install.check", "install.ready"]) {
			p.guide.show(id);
			strictEqual(p.guide.shown(), false, id);
		}
		p.clock.now += 10 * 60_000;
		p.win.flush();
		p.change(p.phases);
		strictEqual(p.guide.shown(), false);
		// The next thing to do brings it back, and the wait after it too.
		p.retry.hidden = false;
		p.guide.show("install.failed.offline");
		deepStrictEqual([p.guide.shown(), p.storage.getItem("zgw.guide.closed")], [true, null]);
		// The Escape that closes the guide is the guide's alone: in /setup the page would close the whole setup with it.
		const heard: string[] = [];
		p.doc.body.addEventListener("keydown", (event) => { heard.push(event.key ?? ""); });
		const escape = press(p.doc, p.doc.body, "Escape");
		deepStrictEqual([escape.down.defaultPrevented, p.guide.shown(), p.storage.getItem("zgw.guide.closed"), p.pressed, heard], [true, false, "installer:install:press", [], []]);
		p.guide.show("install.download");
		strictEqual(p.guide.shown(), true);
		p.guide.close();
		strictEqual(p.guide.shown(), false);
		// A closed guide takes no key: Escape goes to the page.
		deepStrictEqual([press(p.doc, p.doc.body, "Escape").down.defaultPrevented, p.storage.getItem("zgw.guide.closed"), heard], [false, "installer:install:wait", ["Escape"]]);
	} },
	{ name: "closing: only Escape closes, Escape that ends a Korean word does not, and the keyboard goes back to where it was before the close button", run: (m) => {
		const p = guidePage(m);
		p.stage("consent");
		p.guide.show("consent");
		for (const key of ["Enter", " ", "Tab", "Esc", "a"]) deepStrictEqual([press(p.doc, p.answer, key).down.defaultPrevented, p.guide.shown()], [false, true], key);
		const composing = p.doc.dispatch(p.answer, Object.assign(new FakeEvent("keydown", { key: "Escape" }), { isComposing: true }));
		deepStrictEqual([composing.defaultPrevented, p.guide.shown()], [false, true]);
		p.answer.focus();
		p.part("close").focus();
		strictEqual(p.doc.activeElement, p.part("close"));
		press(p.doc, p.part("close"), "Enter");
		// The keyboard is put back without a scroll of the page.
		deepStrictEqual([p.guide.shown(), p.doc.activeElement === p.answer, p.doc.lastFocusOptions], [false, true, { preventScroll: true }]);
		// Escape from the page leaves the keyboard where it is.
		const q = guidePage(m);
		q.stage("consent");
		q.guide.show("consent");
		q.decline.focus();
		press(q.doc, q.decline, "Escape");
		deepStrictEqual([q.guide.shown(), q.doc.activeElement === q.decline, q.pressed], [false, true, []]);
		// Also when the keyboard was somewhere before and is nowhere now: closing does not send it back there.
		const r = guidePage(m);
		r.stage("consent");
		r.guide.show("consent");
		r.answer.focus();
		r.doc.activeElement = r.doc.body;
		press(r.doc, r.doc.body, "Escape");
		deepStrictEqual([r.guide.shown(), r.doc.activeElement === r.doc.body], [false, true]);
		// A control that keeps its keys to itself does not keep Escape from the guide.
		const keys = guidePage(m);
		keys.stage("consent");
		keys.guide.show("consent");
		keys.answer.addEventListener("keydown", (event) => { event.stopPropagation(); });
		deepStrictEqual([press(keys.doc, keys.answer, "Escape").down.defaultPrevented, keys.guide.shown()], [true, false]);
		// And one that keeps its focus events to itself is still where the keyboard goes back to.
		const own = guidePage(m);
		own.stage("consent");
		own.guide.show("consent");
		own.answer.addEventListener("focusin", (event) => { event.stopPropagation(); });
		own.answer.focus();
		own.part("close").focus();
		press(own.doc, own.part("close"), "Enter");
		deepStrictEqual([own.guide.shown(), own.doc.activeElement === own.answer], [false, true]);
	} },
	{ name: "reload and reopen: a page that is loaded again in the same tab keeps a closed guide away, a newly opened one shows the guide of the present state, never of a finished one", run: (m) => {
		const first = guidePage(m);
		first.guide.show("install.download");
		first.guide.close();
		const again = guidePage(m, first.storage);
		again.guide.show("install.check");
		strictEqual(again.guide.shown(), false);
		again.retry.hidden = false;
		again.guide.show("install.failed.blocked");
		strictEqual(again.guide.shown(), true);
		const opened = guidePage(m);
		opened.guide.show("install.check");
		deepStrictEqual([opened.guide.shown(), opened.lines(), opened.root.querySelectorAll(".guide-bubble").length, opened.doc.querySelectorAll(`#${m.guide.GUIDE_ID}`).length], [true, saysOf(m, "install.check"), 1, 1]);
		// What it said: the lines of the present state and the name of its close button, nothing of a step before.
		deepStrictEqual([...new Set(opened.said)].sort(), [...keysOf(m, PAGE, entryOf(m, "install.check")), "guide.close"].sort());
	} },
	{ name: "longer than usual: from its limit on a wait says so in the same place and says what to do; before it, after another state and without a limit it does not", run: (m) => {
		const p = guidePage(m);
		p.guide.show("install.download");
		const ring = p.ring();
		p.clock.now += 240_000 - 1;
		p.win.flush();
		deepStrictEqual([p.lines(), p.root.hasAttribute("data-slow")], [saysOf(m, "install.download"), false]);
		p.clock.now += 1;
		p.win.flush();
		deepStrictEqual([p.lines(), p.root.hasAttribute("data-slow"), p.ring(), p.root.dataset["kind"], p.part("mark").className],
			[saysOf(m, "install.download", true), true, ring, "wait", "i guide-mark guide-turning"]);
		strictEqual(p.live().textContent, saysOf(m, "install.download", true).join(" "));
		// The page names the state again: the wait goes on counting from where it began.
		p.guide.show("install.download");
		strictEqual(p.root.hasAttribute("data-slow"), true);
		// The next phase starts its own count, and a phase without a limit never says it.
		p.guide.show("install.license");
		p.clock.now += 100 * 60_000;
		p.win.flush();
		deepStrictEqual([p.lines(), p.root.hasAttribute("data-slow")], [saysOf(m, "install.license"), false]);
		p.guide.show("install.check");
		deepStrictEqual([p.lines(), p.root.hasAttribute("data-slow")], [saysOf(m, "install.check"), false]);
		p.clock.now += 180_000;
		p.guide.show("install.check");
		deepStrictEqual([p.lines(), p.root.hasAttribute("data-slow")], [saysOf(m, "install.check", true), true]);
		// A failure after a long wait is no longer a wait.
		p.retry.hidden = false;
		p.guide.show("install.failed.offline");
		p.win.flush();
		deepStrictEqual([p.lines(), p.root.hasAttribute("data-slow")], [saysOf(m, "install.failed.offline"), false]);
	} },
	{ name: "screen reader: the bubble's lines are one polite message in the order they are shown, said anew only when they change", run: (m) => {
		const p = guidePage(m);
		const live = p.live();
		let writes = 0;
		const kept = { text: "" };
		Object.defineProperty(live, "textContent", { get: () => kept.text, set: (value: string) => { kept.text = value; writes += 1; } });
		deepStrictEqual([live.getAttribute("aria-live"), live.getAttribute("aria-atomic"), p.root.contains(live), p.doc.body.contains(live), live.hidden], ["polite", "true", false, true, false]);
		p.guide.show("install.download");
		deepStrictEqual([kept.text, writes], [saysOf(m, "install.download").join(" "), 1]);
		for (let poll = 0; poll < 5; poll += 1) p.guide.show("install.download");
		p.change(p.phases);
		strictEqual(writes, 1);
		p.guide.show("install.check");
		deepStrictEqual([kept.text, writes], [saysOf(m, "install.check").join(" "), 2]);
		p.retry.hidden = false;
		p.guide.show("install.failed.disk");
		deepStrictEqual([kept.text, writes], [`${m.words.en["guide.label.press"]} ${m.words.en["guide.installer.install.failed.disk"]}`, 3]);
	} },
	{ name: "following the page: the place stays right when the page changes, grows, scrolls or the window is resized or turned, and a new state is scrolled into view once", run: (m) => {
		const p = guidePage(m);
		let scrolls = 0;
		p.phases.scrollIntoView = () => { scrolls += 1; };
		p.guide.show("install.download");
		deepStrictEqual([scrolls, p.ring()], [1, padded(m, box(300, 200, 700, 424))]);
		// A text grows: the list of phases is taller now.
		p.phases.rect = box(300, 200, 700, 440);
		p.change(p.phases);
		deepStrictEqual(p.ring(), padded(m, box(300, 200, 700, 440)));
		p.phases.rect = box(300, 180, 700, 420);
		p.win.scrolledInside();
		p.win.flush();
		deepStrictEqual(p.ring(), padded(m, box(300, 180, 700, 424)));
		// The window is turned: the hole is cut to the new view and the bubble stays on the screen, off the hole.
		p.win.innerWidth = 600;
		p.win.innerHeight = 380;
		p.win.resized();
		p.win.flush();
		deepStrictEqual([p.ring(), p.shade("right"), p.shade("bottom"), p.bubble().right <= 600 && p.bubble().bottom <= 380 && p.bubble().left >= 0 && p.bubble().top >= 0, apart(p.bubble(), p.ring())],
			[box(294, 174, 600, 380), box(600, 174, 600, 380), box(0, 380, 600, 380), true, true]);
		// What the guide itself changes does not draw it again, and the page naming the same state does not scroll again.
		for (let poll = 0; poll < 3; poll += 1) p.guide.show("install.download");
		strictEqual(scrolls, 1);
		p.guide.show("install.check");
		strictEqual(scrolls, 2);
	} },
	{ name: "following the page: the guide of the state that the page names on its root element shows at once, changes with the name and speaks the page's language", run: (m) => {
		const doc = new FakeDocument();
		const win = new GuideWindow(VIEW.width, VIEW.height);
		const html = doc.createElement("html");
		html.setAttribute("lang", "ko");
		html.setAttribute(m.guide.GUIDE_STATE_ATTR, "install.download");
		Object.assign(doc, { documentElement: html, fonts: { ready: Promise.resolve() } });
		const phases = doc.createElement("ol");
		phases.id = "phases";
		phases.rect = box(300, 200, 700, 400);
		doc.body.append(phases);
		const guide = m.guide.followGuide(doc as unknown as Document, win as unknown as Window & typeof globalThis, { page: PAGE, storage: new FakeStorage(), now: () => 0, say: (key) => m.words[html.getAttribute("lang") as "en" | "ko"][key]! });
		const text = () => doc.querySelector(".guide-text")!.textContent;
		deepStrictEqual([guide.shown(), text()], [true, m.words.ko["guide.installer.install.download"]]);
		html.setAttribute(m.guide.GUIDE_STATE_ATTR, "install.check");
		win.changed(html, m.guide.GUIDE_STATE_ATTR);
		strictEqual(text(), m.words.ko["guide.installer.install.check"]);
		html.setAttribute("lang", "en");
		win.changed(html, "lang");
		deepStrictEqual([text(), doc.querySelector(".guide-close")!.getAttribute("aria-label")], [m.words.en["guide.installer.install.check"], m.words.en["guide.close"]]);
		html.removeAttribute(m.guide.GUIDE_STATE_ATTR);
		win.changed(html, m.guide.GUIDE_STATE_ATTR);
		strictEqual(guide.shown(), false);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/setup-guide.js", anchor: "export const GUIDE = Object.freeze({" },
	...["export function guideEntry(", "export function closeKey(", "export function isSlow(", "export function guideLines(", "const paint = () => {", "const render = () => {", "const late = () => {",
		"const show = (id) => {", "const flag = (name, on) => {", "const shut = () => {", 'doc.addEventListener("keydown", (event) => {', 'doc.addEventListener("focusin", (event) => {', "export function followGuide("].map((anchor) => ({ file: "web/setup-guide.js", anchor })),
	{ file: "web/setup-guide.js", anchor: "const open = () =>", lines: 1 },
	{ file: "web/spotlight.js", anchor: "export const HOLE_MIN", lines: 1 },
	...["function overlaps(", "export function placeBeside(", "export function drawHole(", "export function watchPage("].map((anchor) => ({ file: "web/spotlight.js", anchor })),
];

/** The modules from a mutant tree the suite prepared (`<root>/web/setup-guide.js`), else the repository's. */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const base = existsSync(join(root, "web/setup-guide.js")) ? root : ROOT;
	return {
		guide: await import(join(base, "web/setup-guide.js")), spot: await import(join(base, "web/spotlight.js")),
		words: (await import(join(base, "web/i18n/setup-guide.js"))).default, page: await loadPage("", base),
	};
};
