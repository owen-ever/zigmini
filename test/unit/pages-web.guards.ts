import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as MenuModule from "../../web/menu.js";
import type * as MotionModule from "../../web/motion.js";
import type * as PagesModule from "../../web/pages.js";
import type { Page, PagesParts } from "../../web/pages.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { type Box, SwitchPage } from "../fixtures/switch-page.ts";
import { FakeDocument, type FakeEl } from "../fixtures/tour-dom.ts";
import { BAR, COLUMN } from "./motion-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Work 52664c6d: the screens of the menu, where the side column and the one work status drawing stand (web/pages.js), and the
// small menus under a button (web/menu.js). Improvement 939: another screen lets the mark of the menu glide to its control, and
// the chat's row is changed instead of built anew (renderConversations of web/app.js), so a mark on its way to it goes on.

export interface Modules { readonly pages: typeof PagesModule; readonly menu: typeof MenuModule; readonly motion: typeof MotionModule; /** The text of web/app.js. */ readonly app: string }

/** A part of the page that holds others in order. */
class Part {
	children: Part[] = [];
	parent: Part | null = null;
	readonly dataset: Record<string, string> = {};
	readonly names = new Set<string>();
	readonly attrs = new Map<string, string>();
	readonly classList = { toggle: (name: string, on: boolean) => { if (on) this.names.add(name); else this.names.delete(name); } };
	constructor(readonly name: string) {}
	private take(part: Part, at: number) {
		if (part.parent) part.parent.children = part.parent.children.filter((child) => child !== part);
		part.parent = this;
		this.children.splice(at, 0, part);
	}
	append(part: Part) { this.take(part, this.children.length); }
	prepend(part: Part) { this.take(part, 0); }
	insertBefore(part: Part, before: Part) { this.take(part, this.children.filter((child) => child !== part).indexOf(before)); }
	setAttribute(name: string, value: string) { this.attrs.set(name, value); }
	removeAttribute(name: string) { this.attrs.delete(name); }
	get order() { return this.children.map((child) => child.name); }
}

/** The browser's history: `back` lands when the browser gets to it, as the real one does. */
class History {
	entries: unknown[] = [null];
	at = 0;
	private pending = 0;
	constructor(private readonly landed: () => void) {}
	get state() { return this.entries[this.at]; }
	pushState(state: unknown) { this.entries = [...this.entries.slice(0, this.at + 1), state]; this.at += 1; }
	replaceState(state: unknown) { this.entries[this.at] = state; }
	back() { this.pending += 1; }
	settle() { for (; this.pending > 0; this.pending--) { this.at -= 1; this.landed(); } }
}

function page(m: Modules, width: number, stored: Record<string, string> = {}) {
	const listeners = new Map<string, () => void>();
	const history = new History(() => listeners.get("popstate")!());
	const win = { innerWidth: width, history, addEventListener: (type: string, fn: () => void) => { listeners.set(type, fn); } };
	const items = new Map(Object.entries(stored));
	const [app, body, status, usage, todo, workBody, slot] = ["app", "side column", "status", "usage", "todo", "work", "slot"].map((name) => new Part(name)) as [Part, Part, Part, Part, Part, Part, Part];
	for (const part of [status, todo]) body.append(part);
	body.prepend(usage);
	workBody.append(slot);
	// The controls of the menu on a page that knows where they lie, so the mark can be seen on its way (test/fixtures/switch-page.ts).
	// As on the real page the chat's stands in a list of its own, so the four are no siblings.
	const doc = new FakeDocument(), screen = new SwitchPage(doc), nav = doc.createElement("nav"), list = doc.createElement("ul"), item = doc.createElement("li");
	const marks: Record<Page, FakeEl> = { chat: doc.createElement("button"), inbox: doc.createElement("button"), work: doc.createElement("button"), settings: doc.createElement("button") };
	item.append(marks.chat);
	list.append(item);
	nav.append(list, marks.inbox, marks.work, marks.settings);
	doc.body.append(nav);
	screen.lay(Object.values(marks), width <= m.pages.PHONE ? BAR : COLUMN);
	/** The chat of an agent has no row in the menu. */
	const row = { chat: true };
	const closed: string[] = [], moved: string[] = [];
	const log = { open: false };
	const pages = m.pages.createPages({
		app, win, storage: { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); } },
		close: { inbox: () => closed.push("inbox"), work: () => closed.push("work"), settings: () => closed.push("settings") },
		marks: Object.fromEntries(Object.entries(marks).map(([name, part]) => [name, () => (name === "chat" && !row.chat ? null : part)])), menu: nav,
		home: { body, status, usage, todo }, work: { body: workBody, slot }, events: () => log.open, moved: (at: Page) => { moved.push(at); },
	} as unknown as PagesParts);
	return {
		pages, history, items, closed, moved, app, body, workBody, slot, usage, log, screen, nav, row,
		/** Where the mark of the control of [name] stands [ms] after now. */
		markAt: (ms: number, name: Page): Box => { screen.now += ms; return screen.box(marks[name]); },
		marked: () => Object.entries(marks).filter(([, part]) => part.attrs.get("aria-current") === "page").map(([name]) => name),
		looks: () => [...app.names].sort(),
		resize: (to: number) => { win.innerWidth = to; listeners.get("resize")!(); },
	};
}

/** A menu of three items under its button, and the document around them. */
function menu(m: Modules) {
	const doc = { activeElement: null as unknown, presses: new Set<(ev: unknown) => void>(),
		addEventListener(type: string, fn: (ev: unknown) => void, capture: boolean) { deepStrictEqual([type, capture], ["pointerdown", true]); doc.presses.add(fn); },
		removeEventListener(type: string, fn: (ev: unknown) => void, capture: boolean) { deepStrictEqual([type, capture], ["pointerdown", true]); doc.presses.delete(fn); } };
	const log: string[] = [];
	const listeners = new Map<string, (ev: unknown) => void>();
	const control = (name: string) => ({ name, offsetParent: {}, focus() { doc.activeElement = this; log.push(name); } });
	const items = ["voice", "usage", "events"].map(control);
	const attrs = new Map<string, string>();
	const look = new Map<string, string>();
	const button = { ...control("button"), offsetLeft: 67, setAttribute: (name: string, value: string) => { attrs.set(name, value); }, contains: (el: unknown) => el === button, addEventListener: (type: string, fn: (ev: unknown) => void) => { listeners.set(`button ${type}`, fn); } };
	const panel = { hidden: true, style: { setProperty: (name: string, value: string) => { look.set(name, value); } }, contains: (el: unknown) => (items as unknown[]).includes(el), querySelectorAll: () => items,
		addEventListener: (type: string, fn: (ev: unknown) => void, capture = false) => { listeners.set(`menu ${type}${capture ? " first" : ""}`, fn); } };
	m.menu.mountMenu({ button, menu: panel, doc } as unknown as Parameters<typeof MenuModule.mountMenu>[0]);
	const at = () => (doc.activeElement as { name: string } | null)?.name;
	const key = (name: string) => {
		const did: string[] = [];
		listeners.get("menu keydown")!({ key: name, preventDefault: () => did.push("prevented"), stopPropagation: () => did.push("stopped") });
		return did;
	};
	return { doc, items, button, panel, attrs, look, listeners, log, at, key, press: () => listeners.get("button click")!({}), outside: (target: unknown) => { for (const fn of [...doc.presses]) fn({ target }); } };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "P01 the side column folds by itself below 1280px and lies over the chat below 1024px, the menu narrows up to 900px and beside a whole column below 1280px, and a phone has neither", run(m) {
		type State = NonNullable<Parameters<typeof m.pages.layoutOf>[1]>;
		const layout = (width: number, state?: State) => { const at = m.pages.layoutOf(width, state); return (["folded", "over", "rail", "phone"] as const).filter((name) => at[name]).join(" "); };
		deepStrictEqual([1440, 1280, 1279, 1024, 1023, 901, 900, 641, 640, 390].map((width) => layout(width)),
			["", "", "folded", "folded", "folded over", "folded over", "folded over rail", "folded over rail", "folded phone", "folded phone"]);
		// The user's choice wins over the width where the column has its own place, and the menu gives way to a whole column.
		deepStrictEqual([1440, 1279, 1024].map((width) => [layout(width, { choice: true }), layout(width, { choice: false })]), [["folded", ""], ["folded", "rail"], ["folded", "rail"]]);
		// Below that a page starts folded, also after a zoom, and a column opened there leaves the menu alone.
		deepStrictEqual([1023, 900, 640].map((width) => [layout(width, { choice: false }), layout(width, { choice: true, peek: true })]),
			[["folded over", "over"], ["folded over rail", "over rail"], ["folded phone", "phone"]]);
		// The detail of a work always takes its place beside the drawing, the event log only where the column has one.
		deepStrictEqual([1280, 1279, 1024, 1023, 901].map((width) => [layout(width, { choice: true, detail: true }), layout(width, { choice: true, events: true })]),
			[["folded", "folded"], ["folded rail", "folded rail"], ["folded rail", "folded rail"], ["folded over rail", "folded over"], ["folded over rail", "folded over"]]);
		strictEqual(layout(640, { detail: true, events: true }), "folded phone");
		deepStrictEqual([null, "1", "0"].map((value) => m.pages.readFold({ getItem: () => value })), [null, true, false]);
	} },
	{ name: "P02 one screen shows at a time: opening one closes the one before, moves the menu's mark and tells the stylesheet", run(m) {
		const p = page(m, 1440);
		deepStrictEqual([p.pages.at, p.app.dataset.page, p.marked()], ["chat", "chat", ["chat"]]);
		for (const at of ["inbox", "settings", "work"] as const) {
			p.pages.show(at);
			deepStrictEqual([p.pages.at, p.app.dataset.page, p.marked()], [at, at, [at]]);
		}
		deepStrictEqual(p.closed, ["inbox", "settings"]);
		p.pages.show("work");
		deepStrictEqual(p.closed, ["inbox", "settings"]);
	} },
	{ name: "P03 a screen that closes itself goes back to the chat; one that was closed for another screen changes nothing", run(m) {
		const p = page(m, 1440);
		p.pages.show("inbox");
		p.pages.left("inbox");
		strictEqual(p.pages.at, "chat");
		p.pages.show("settings");
		p.pages.left("inbox");
		strictEqual(p.pages.at, "settings");
	} },
	{ name: "P04 the one drawing and the one usage panel stand where the screen shows them, and go back in their order", run(m) {
		const p = page(m, 1440);
		deepStrictEqual([p.body.order, p.slot.order], [["usage", "status", "todo"], []]);
		p.pages.show("work");
		deepStrictEqual([p.body.order, p.slot.order, p.workBody.order, p.moved.at(-1)], [["usage", "todo"], ["status"], ["slot"], "work"]);
		p.pages.show("chat");
		deepStrictEqual([p.body.order, p.slot.order, p.moved.at(-1)], [["usage", "status", "todo"], [], "chat"]);
		// A phone has no side column, so its work screen shows the usage too.
		p.resize(390);
		p.pages.show("work");
		deepStrictEqual([p.workBody.order, p.slot.order, p.body.order], [["usage", "slot"], ["status"], ["todo"]]);
		p.resize(1440);
		deepStrictEqual([p.workBody.order, p.body.order], [["slot"], ["usage", "todo"]]);
	} },
	{ name: "P05 on a phone Back leaves any screen for the chat with one press, and a wider page writes no history", run(m) {
		const p = page(m, 390);
		p.pages.show("inbox");
		p.pages.show("settings");
		deepStrictEqual(p.history.entries, [null, { page: "settings" }]);
		p.history.back();
		p.history.settle();
		deepStrictEqual([p.pages.at, p.history.at], ["chat", 0]);
		p.pages.show("work");
		p.pages.show("chat");
		p.history.settle();
		deepStrictEqual([p.pages.at, p.history.at], ["chat", 0]);
		const wide = page(m, 1440);
		wide.pages.show("inbox");
		wide.pages.show("chat");
		wide.history.settle();
		deepStrictEqual([wide.history.entries, wide.history.at], [[null], 0]);
	} },
	{ name: "P06 a screen opened right after another was left stays: the browser's step back arrives later and must not close it", run(m) {
		const p = page(m, 390);
		p.pages.show("settings");
		p.pages.show("chat");
		p.pages.show("inbox");
		p.history.settle();
		deepStrictEqual([p.pages.at, p.closed], ["inbox", ["settings"]]);
	} },
	{ name: "P07 folding the side column is kept in this browser and lays the page out at once", run(m) {
		const p = page(m, 1100);
		deepStrictEqual(p.looks(), ["insight-folded"]);
		p.pages.fold(false);
		deepStrictEqual([p.looks(), p.items.get(m.pages.FOLD_KEY)], [["rail"], "0"]);
		p.pages.fold(true);
		deepStrictEqual([p.looks(), p.items.get(m.pages.FOLD_KEY)], [["insight-folded"], "1"]);
		p.resize(800);
		deepStrictEqual(p.looks(), ["insight-folded", "rail"]);
		// A page that is dragged narrower draws nothing again while its layout is the same.
		const drawn = p.moved.length;
		p.resize(790);
		strictEqual(p.moved.length, drawn);
		const wide = page(m, 1440, { [m.pages.FOLD_KEY]: "1" });
		deepStrictEqual(wide.looks(), ["insight-folded"]);
		wide.pages.fold(false);
		deepStrictEqual(wide.looks(), []);
		// From a folded column to a phone neither the column nor the menu's width changes, but the usage panel moves.
		wide.pages.fold(true);
		wide.pages.show("work");
		wide.resize(390);
		deepStrictEqual(wide.workBody.order, ["usage", "slot"]);
	} },
	{ name: "P08 where the column lies over the chat it is only looked at: another screen or a wider page ends that, and the choice for a wider page stays", run(m) {
		const p = page(m, 1440, { [m.pages.FOLD_KEY]: "0" });
		deepStrictEqual(p.looks(), []);
		p.resize(720);
		deepStrictEqual(p.looks(), ["insight-folded", "rail"]);
		p.pages.fold(false);
		deepStrictEqual([p.looks(), p.items.get(m.pages.FOLD_KEY)], [["rail"], "0"]);
		p.pages.fold(true);
		deepStrictEqual([p.looks(), p.items.get(m.pages.FOLD_KEY)], [["insight-folded", "rail"], "0"]);
		p.pages.fold(false);
		p.pages.show("inbox");
		deepStrictEqual(p.looks(), ["insight-folded", "rail"]);
		p.pages.fold(false);
		p.resize(1440);
		p.resize(720);
		deepStrictEqual(p.looks(), ["insight-folded", "rail"]);
		p.pages.fold(false);
		p.resize(1024);
		p.resize(1023);
		deepStrictEqual(p.looks(), ["insight-folded"]);
	} },
	{ name: "P09 the menu narrows while the event log or the detail of a work stands beside the screen, and the settings have the whole width", run(m) {
		const p = page(m, 1100, { [m.pages.FOLD_KEY]: "1" });
		p.log.open = true;
		p.pages.relayout();
		deepStrictEqual(p.looks(), ["insight-folded", "rail"]);
		p.pages.show("settings");
		deepStrictEqual(p.looks(), ["insight-folded"]);
		p.pages.show("work");
		p.log.open = false;
		p.pages.relayout();
		deepStrictEqual(p.looks(), ["insight-folded", "rail"]);
		p.pages.show("chat");
		deepStrictEqual(p.looks(), ["insight-folded"]);
	} },
	{ name: "P10 another screen lets the mark of the menu glide to its control from the one it leaves, down the column and along the bar of a phone, and from where it stands when a third screen comes on the way", run(m) {
		const p = page(m, 1440);
		p.pages.show("work");
		deepStrictEqual([p.marked(), p.screen.slides.length, p.screen.slides[0]?.timing.duration], [["work"], 1, 240]);
		deepStrictEqual([p.markAt(0, "work"), p.markAt(120, "work"), p.markAt(120, "work")], [COLUMN[0], COLUMN[1], COLUMN[2]]);
		p.pages.show("settings");
		p.screen.now += 120;
		p.pages.show("chat");
		deepStrictEqual([p.marked(), p.markAt(0, "chat"), p.markAt(240, "chat")], [["chat"], [18, 242, 243.5, 285.5], COLUMN[0]]);
		const phone = page(m, 390);
		phone.pages.show("inbox");
		deepStrictEqual([phone.markAt(0, "inbox"), phone.markAt(120, "inbox"), phone.markAt(120, "inbox")], [BAR[0], [62.5, 149.5, 773, 825], BAR[1]]);
	} },
	{ name: "P11 the mark stands at once at the first drawing, for a new layout and for a control that is drawn again, also while it is on its way: only another screen moves it", run(m) {
		const p = page(m, 1440);
		deepStrictEqual([p.marked(), p.screen.slides.length, p.screen.asked], [["chat"], 0, 0]);
		p.resize(800);
		p.pages.fold(false);
		p.log.open = true;
		p.pages.relayout();
		p.pages.mark();
		p.pages.show("chat");
		deepStrictEqual([p.looks(), p.marked(), p.screen.slides.length, p.screen.asked], [["rail"], ["chat"], 0, 0]);
		// On the way: the chat's row is drawn again and the page gets another layout. The one move goes on, and no second one begins.
		p.pages.show("inbox");
		p.screen.now += 60;
		p.pages.mark();
		p.resize(1440);
		deepStrictEqual([p.marked(), p.screen.slides.length, p.markAt(60, "inbox")], [["inbox"], 1, [18, 242, 149.5, 191.5]]);
	} },
	{ name: "P12 nothing glides at the pace of the low-spec switch and of reduced motion, where the menu does not show, and to or from the chat of an agent, which has no row; the mark is given all the same", run(m) {
		for (const pace of ["0s", "0ms", ""]) {
			const still = page(m, 1440);
			still.screen.pace = pace;
			still.pages.show("work");
			deepStrictEqual([still.marked(), still.screen.slides.length], [["work"], 0], `pace "${pace}"`);
		}
		const hidden = page(m, 390);
		hidden.nav.hidden = true;
		hidden.pages.show("inbox");
		deepStrictEqual([hidden.marked(), hidden.screen.slides.length], [["inbox"], 0]);
		const p = page(m, 1440);
		p.pages.show("inbox");
		p.row.chat = false;
		p.pages.show("chat");
		deepStrictEqual([p.marked(), p.screen.slides.length], [[], 1]);
		p.pages.show("settings");
		deepStrictEqual([p.marked(), p.screen.slides.length], [["settings"], 1]);
	} },
	{ name: "P13 the chat's row of the menu is made once and changed after that: drawn again it is the same element, so a mark on its way to it goes on; it says what waits, and a press opens the chat", run(m) {
		const doc = new FakeDocument(), list = doc.createElement("ul");
		const state = { conversations: [{ id: "main", title: "main" }, { id: "old", title: "an old one" }], current: "main", pendingByConv: new Map<string, number>() };
		const calls: string[] = [], icons: string[][] = [];
		const make = (tag: string, className?: string) => {
			const el = doc.createElement(tag);
			if (className) el.className = className;
			Object.assign(el.style, { setProperty: (name: string, value: string) => { icons.push([name, value]); } });
			return el;
		};
		const { renderConversations } = appFunctions<{ renderConversations(): void }>(m.app, ["renderConversations"], {
			els: { convList: list }, state, make, keep: m.motion.keep, convRows: new Map(), t: (key: string) => `[${key}]`,
			mainConversations: (all: readonly { readonly id: string }[]) => all.filter((c) => c.id === "main"),
			renderAgentGroup: () => { calls.push("agents"); }, selectConversation: (id: string) => { calls.push(`select ${id}`); },
			pages: { show: (to: string) => { calls.push(`show ${to}`); }, mark: () => { calls.push("mark"); } },
		});
		renderConversations();
		const row = list.children[0]!, button = row.children[0]!;
		deepStrictEqual([list.children.length, row.tag, row.className, button.tag, button.className, button.type, button.children.map((part) => part.className), button.textContent],
			[1, "li", "", "button", "nav-item", "button", ["i", "nav-text", "dot"], "[nav.chat]"]);
		deepStrictEqual([button.children[0]!.getAttribute("aria-hidden"), icons, calls], ["true", [["--i", "var(--i-messages-square)"]], ["agents", "mark"]]);
		// Drawn again while something waits in the chat: the same row with the same button, changed.
		state.pendingByConv.set("main", 2);
		renderConversations();
		deepStrictEqual([list.children.length, list.children[0] === row, row.children[0] === button, row.className, icons.length], [1, true, true, "pending", 1]);
		state.pendingByConv.set("main", 0);
		renderConversations();
		deepStrictEqual([list.children[0] === row, row.className], [true, ""]);
		// A press opens the chat, and chooses the conversation only where another one shows.
		calls.length = 0;
		button.onclick?.(undefined as never);
		state.current = "agent:1";
		button.onclick?.(undefined as never);
		deepStrictEqual(calls, ["show chat", "show chat", "select main"]);
	} },
	{ name: "M01 the button opens its menu on the first item and closes it again, and says which it is", run(m) {
		const p = menu(m);
		p.press();
		deepStrictEqual([p.panel.hidden, p.attrs.get("aria-expanded"), p.at()], [false, "true", "voice"]);
		p.press();
		deepStrictEqual([p.panel.hidden, p.attrs.get("aria-expanded"), p.doc.presses.size], [true, "false", 0]);
	} },
	{ name: "M02 the arrow keys walk through the items and around, Escape closes the menu alone and gives the button the focus, Tab closes it and moves on", run(m) {
		const p = menu(m);
		p.press();
		deepStrictEqual([p.key("ArrowDown"), p.at(), p.key("ArrowUp"), p.at(), p.key("ArrowUp"), p.at(), p.key("ArrowDown"), p.at()],
			[["prevented"], "usage", ["prevented"], "voice", ["prevented"], "events", ["prevented"], "voice"]);
		deepStrictEqual([p.key("a"), p.panel.hidden], [[], false]);
		deepStrictEqual([p.key("Escape"), p.panel.hidden, p.at()], [["prevented", "stopped"], true, "button"]);
		p.press();
		deepStrictEqual([p.key("Tab"), p.panel.hidden, p.at()], [[], true, "voice"]);
	} },
	{ name: "M03 a chosen item closes the menu and the button has the focus before the item's own handler runs, so a dialog it opens can give the focus back", run(m) {
		const p = menu(m);
		p.press();
		const choose = p.listeners.get("menu click first")!;
		choose({ target: { closest: () => null } });
		strictEqual(p.panel.hidden, false);
		choose({ target: { closest: () => p.items[1] } });
		deepStrictEqual([p.panel.hidden, p.at()], [true, "button"]);
	} },
	{ name: "M04 a press outside closes the menu and leaves the focus where the user put it; a press on the menu or its button does not count", run(m) {
		const p = menu(m);
		p.press();
		p.outside(p.items[2]);
		p.outside(p.button);
		strictEqual(p.panel.hidden, false);
		p.outside({});
		deepStrictEqual([p.panel.hidden, p.at()], [true, "voice"]);
	} },
	{ name: "M05 an opened menu knows where its button begins, so the clip's menu starts with the clip whatever word stands before it", run(m) {
		const p = menu(m);
		deepStrictEqual([...p.look], []);
		p.press();
		deepStrictEqual([...p.look], [["--button-left", "67px"]]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/pages.js", anchor: "const WIDE = 1280;", lines: 1 },
	{ file: "web/pages.js", anchor: "const OVER = 1024;", lines: 1 },
	{ file: "web/pages.js", anchor: "const RAIL = 900;", lines: 1 },
	{ file: "web/pages.js", anchor: "export const PHONE = 640;", lines: 1 },
	{ file: "web/pages.js", anchor: "export function readFold(" },
	{ file: "web/pages.js", anchor: "export function layoutOf(" },
	{ file: "web/pages.js", anchor: "export function createPages(" },
	{ file: "web/menu.js", anchor: "export function mountMenu(" },
	{ file: "web/app.js", anchor: "function renderConversations(" },
];

/** The glide of the menu's mark is one call. Without it the mark stands at once; without the menu the row before is looked for among siblings, and the chat's row has none. */
export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "mark-at-once", pattern: /slideMark\(to, mark, menu\)/g, replace: () => "mark()" },
	{ name: "menu-unnamed", pattern: /slideMark\(to, mark, menu\)/g, replace: () => "slideMark(to, mark)" },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	pages: await import(join(root, "web/pages.js")), menu: await import(join(root, "web/menu.js")), motion: await import(join(root, "web/motion.js")),
	app: readFileSync(join(root, "web/app.js"), "utf8"),
});
