import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as Attachments from "../../web/attachments.js";
import type * as Recall from "../../web/recall.js";
import type * as SendMode from "../../web/sendmode.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { FakeElement, machine, type Machine } from "./attachment-compose.machine.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// Bug 298 (plan agent-model348-middlebug-20261114, todo 6): the key that commits an IME composition must pick no slash
// command and send no message. The cases run the REAL slash-menu wiring of web/app.js: closeSlashMenu, renderSlashMenu
// and pickSlashCommand plus the contiguous block from slashMenuKey through the input's keydown, keyup, input,
// compositionstart, compositionend, click and blur listeners, evaluated over a fake textarea that also carries the real
// host-file composer (web/attachments.js mountHostFiles). Only the DOM, the socket send and the gateway are stand-ins, so
// a deleted listener, guard line or state clear changes what the events do; the same cases watch the mutants of
// test/mutation/slash-ime.test.ts.

export interface Command { readonly name: string; readonly description?: string; readonly source: string }
export interface SlashComposition {
	composition(active: boolean): void;
	composingKey(ev: { readonly key: string; readonly timeStamp?: number }): void;
	keyup(key: string | undefined, at?: number): void;
	release(): void;
	consumes(ev: { readonly key: string; readonly shiftKey: boolean; readonly timeStamp?: number }, open: boolean): boolean;
}
export interface SlashModule {
	readonly WEB_COMMANDS: readonly Command[];
	readonly SOURCE_LABELS: Readonly<Record<string, string>>;
	slashQuery(text: string): string | null;
	filterCommands(list: readonly Command[], query: string): Command[];
	commandInsertText(c: Command): string;
	slashComposition(): SlashComposition;
}
export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	readonly slash: SlashModule;
	readonly attachments: typeof Attachments;
	readonly recall: typeof Recall;
	readonly sendmode: Pick<typeof SendMode, "enterMode">;
	readonly visibleCommands: (commands: readonly Command[], enabled: boolean) => readonly Command[];
	/** Improvement 700: renderSlashMenu also leaves out the voice setting where the gateway cannot run voice; here it always can. */
	readonly supportedCommands: (commands: readonly Command[], unsupported: null) => readonly Command[];
	readonly t: (key: string, vars?: Record<string, unknown>) => string;
}

/** The modules of a tree (the repository, or a mutant copy with web/app.js, web/slash.js, web/attachments.js and their imports). */
export const load = async (_src: string, root: string): Promise<Modules> => ({
	app: readFileSync(join(root, "web/app.js"), "utf8"),
	slash: await import(join(root, "web/slash.js")),
	attachments: await import(join(root, "web/attachments.js")),
	recall: await import(join(root, "web/recall.js")),
	sendmode: await import(join(root, "web/sendmode.js")),
	visibleCommands: (await import(join(root, "web/voice.js"))).visibleCommands,
	supportedCommands: (await import(join(root, "web/voice.js"))).supportedCommands,
	t: (await import(join(root, "web/i18n.js"))).t,
});

const WIRING_START = "\nfunction slashMenuKey(ev) {";
const WIRING_END = 'slash.el.addEventListener("pointerdown", (ev) => ev.preventDefault());';

/** The slash-menu input connection of app.js: from slashMenuKey through the slash menu's own pointerdown listener, as one block. */
export function slashWiring(app: string): string {
	const start = app.indexOf(WIRING_START);
	const end = start < 0 ? -1 : app.indexOf(WIRING_END, start);
	if (start < 0 || end < 0) throw new Error("app_slash_wiring_missing");
	return app.slice(start, end + WIRING_END.length);
}

const OMO: readonly Command[] = [
	{ name: "skill:ulw-plan", description: "Explore-first planning consultant", source: "skill" },
	{ name: "skill:ulw-loop", description: "A goal-like loop", source: "skill" },
	{ name: "skill:debugging", description: "hypothesis-driven debugging loop", source: "skill" },
	{ name: "tasks", description: "List child tasks", source: "extension" },
];
const KEYCODES: Readonly<Record<string, number>> = { "/": 191, " ": 32, "@": 50 };

class SlashMenuElement extends FakeElement {
	querySelector(selector: string): FakeElement | null { return this.querySelectorAll(selector)[0] ?? null; }
}

interface SlashState { el: FakeElement; omo: Command[] | null; loading: Promise<void> | null; failed: boolean; items: Command[]; index: number }
export interface KeyExtra { readonly keyCode?: number; readonly isComposing?: boolean; readonly shiftKey?: boolean; readonly ctrlKey?: boolean; readonly metaKey?: boolean; readonly altKey?: boolean; readonly timeStamp?: number }
interface KeyEvent {
	readonly type: "keydown" | "keyup"; readonly key: string; readonly keyCode: number; readonly isComposing: boolean;
	readonly shiftKey: boolean; readonly ctrlKey: boolean; readonly metaKey: boolean; readonly altKey: boolean;
	readonly timeStamp: number; readonly isTrusted: boolean; defaultPrevented: boolean; preventDefault(): void;
}

export interface Rig {
	readonly input: FakeElement;
	readonly menu: FakeElement;
	/** The real host-file composer mounted on the same textarea. */
	readonly picker: Machine;
	readonly slash: SlashState;
	/** The names of the commands picked, in order (each pick runs the real pickSlashCommand). */
	readonly picks: string[];
	readonly counts: { sends: number; autoSendCancels: number; loads: number };
	/** The modes sent with a modified Enter (web/sendmode.js), and what the two buttons were told: "render" or "dismiss". */
	readonly modes: string[];
	readonly buttons: string[];
	open(): boolean;
	items(): string[];
	/** The name span of the rendered row that carries the active class. */
	activeRow(): string | undefined;
	/** Dispatches a keydown on the textarea; true when a handler prevented its default. */
	keydown(key: string, extra?: KeyExtra): boolean;
	keyup(key: string, extra?: KeyExtra): void;
	/** Types text without an IME: keydown, the browser's insertion with its input event, keyup, per character. */
	type(text: string): void;
	/** The browser's own insertion (a paste, or a key's default action): the value and one trusted input event, no key events. */
	insert(text: string): void;
	compositionStart(): void;
	/** A composition update: the value and one input event with isComposing true. */
	composing(text: string): void;
	compositionEnd(): void;
	click(): void;
	blur(): void;
	/** A pointer on the rendered row at `index`. */
	pointerPick(index: number): void;
}

// Every physical key event gets its own later timeStamp unless a case gives one: a browser stamps the events it derives
// from one native key press (Chrome's keyup and second keydown of a committing Enter) with that press's time.
let clock = 1000;
function keyEvent(type: "keydown" | "keyup", key: string, extra: KeyExtra = {}): KeyEvent {
	clock += 10;
	return {
		type, key, keyCode: extra.keyCode ?? 0, isComposing: extra.isComposing ?? false, shiftKey: extra.shiftKey ?? false,
		ctrlKey: extra.ctrlKey ?? false, metaKey: extra.metaKey ?? false, altKey: extra.altKey ?? false, timeStamp: extra.timeStamp ?? clock, isTrusted: true, defaultPrevented: false,
		preventDefault() { this.defaultPrevented = true; },
	};
}

/** The real slash-menu wiring of app.js over a fake textarea that also carries the real host-file composer. */
export function rig(m: Modules): Rig {
	const picker = machine(m.attachments);
	const input = picker.ui.input;
	const menu = new SlashMenuElement("div");
	menu.id = "slash-menu";
	menu.hidden = true;
	const slash: SlashState = { el: menu, omo: [...OMO], loading: null, failed: false, items: [], index: 0 };
	const picks: string[] = [];
	const counts = { sends: 0, autoSendCancels: 0, loads: 0 };
	const modes: string[] = [], buttons: string[] = [];
	const recall = { rec: m.recall.createRecall(), sent: [{ text: "earlier message" }] };
	const context: Record<string, unknown> = {
		slash, els: { input }, documents: picker.api, voice: { enabled: true, unsupported: null }, recall, Event,
		document: { createElement: (tag: string) => new FakeElement(tag) },
		slashComposition: m.slash.slashComposition, slashQuery: m.slash.slashQuery, filterCommands: m.slash.filterCommands,
		WEB_COMMANDS: m.slash.WEB_COMMANDS, SOURCE_LABELS: m.slash.SOURCE_LABELS, visibleCommands: m.visibleCommands, supportedCommands: m.supportedCommands, t: m.t,
		commandInsertText: (c: Command) => { picks.push(c.name); return m.slash.commandInsertText(c); },
		loadSlashCommands: () => { counts.loads += 1; },
		recallKey: m.recall.recallKey, resetRecall: m.recall.resetRecall,
		cancelAutoSend: () => { counts.autoSendCancels += 1; },
		sendText: () => { counts.sends += 1; },
		enterMode: m.sendmode.enterMode, sendWithMode: (mode: string) => { modes.push(mode); },
		sendModes: { render: () => { buttons.push("render"); }, dismiss: () => { buttons.push("dismiss"); } },
		$: (id: string) => { if (id === "host-file-menu") return picker.ui.menu; throw new Error(`unexpected_element:${id}`); },
	};
	const source = [appFunction(m.app, "closeSlashMenu"), appFunction(m.app, "renderSlashMenu"), appFunction(m.app, "pickSlashCommand"), slashWiring(m.app)].join("\n");
	new Function(...Object.keys(context), source)(...Object.values(context));
	const setValue = (text: string): void => { input.value = text; input.selectionStart = text.length; input.selectionEnd = text.length; };
	const inputEvent = (isComposing: boolean): void => { input.dispatchEvent({ type: "input", isTrusted: true, isComposing }); };
	const r: Rig = {
		input, menu, picker, slash, picks, counts, modes, buttons,
		open: () => !menu.hidden,
		items: () => slash.items.map((c) => c.name),
		activeRow: () => menu.children.find((row) => row.className.split(/\s+/).includes("active"))?.children[0]?.textContent,
		keydown(key, extra) {
			const ev = keyEvent("keydown", key, extra);
			input.dispatchEvent(ev);
			return ev.defaultPrevented;
		},
		keyup(key, extra) { input.dispatchEvent(keyEvent("keyup", key, extra)); },
		type(text) {
			for (const ch of text) {
				if (!r.keydown(ch, { keyCode: KEYCODES[ch] ?? ch.toUpperCase().charCodeAt(0) })) { setValue(input.value + ch); inputEvent(false); }
				r.keyup(ch);
			}
		},
		insert(text) { setValue(text); inputEvent(false); },
		compositionStart() { input.dispatchEvent({ type: "compositionstart" }); },
		composing(text) { setValue(text); inputEvent(true); },
		compositionEnd() { input.dispatchEvent({ type: "compositionend" }); },
		click() { input.dispatchEvent({ type: "click" }); },
		blur() { input.dispatchEvent({ type: "blur", relatedTarget: null }); },
		pointerPick(index) {
			const row = menu.children[index];
			if (!row) throw new Error(`slash_row_missing:${index}`);
			row.dispatchEvent({ type: "pointerdown", preventDefault() {} });
		},
	};
	return r;
}

const selects = (picker: Machine): number => picker.calls.filter((call) => call.path.endsWith("/select")).length;
const ENTER = { keyCode: 13 } as const;
const COMPOSING_ENTER = { keyCode: 229, isComposing: true } as const;

/** "/" typed, then an IME composition that updates the input through `steps` (the last one is the committed text). */
function slashComposed(r: Rig, ...steps: readonly string[]): void {
	r.type("/");
	strictEqual(r.open(), true);
	r.compositionStart();
	strictEqual(r.open(), false, "the menu is closed while a composition runs");
	for (const step of steps) r.composing(step);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "B01 Safari order: the Enter that ends the composition arrives after compositionend and picks nothing and sends nothing; the next separate Enter picks once", run(m) {
		// Given: "/옵션" typed through an IME; compositionend reopened the menu on the committed text.
		const r = rig(m);
		slashComposed(r, "/옵", "/옵션");
		r.compositionEnd();
		deepStrictEqual([r.open(), r.items()[0]], [true, "옵션"]);
		// When: Safari delivers the committing Enter after compositionend with isComposing false. Then: consumed, no pick, no send.
		strictEqual(r.keydown("Enter", ENTER), true);
		deepStrictEqual([r.picks, r.counts.sends, r.input.value, r.open()], [[], 0, "/옵션", true]);
		r.keyup("Enter");
		// When: a separate Enter follows. Then: exactly one pick, the command text in the input, the menu closed.
		strictEqual(r.keydown("Enter", ENTER), true);
		deepStrictEqual([r.picks, r.counts.sends, r.input.value, r.open()], [["옵션"], 0, "/옵션", false]);
		// Tab as the committing key is consumed the same way, on "/기기"; a separate Tab then picks.
		const tab = rig(m);
		slashComposed(tab, "/기", "/기기");
		tab.compositionEnd();
		deepStrictEqual(tab.items().slice(0, 2), ["기기", "기기 삭제"]);
		strictEqual(tab.keydown("Tab", { keyCode: 9 }), true);
		deepStrictEqual([tab.picks, tab.counts.sends, tab.open()], [[], 0, true]);
		tab.keyup("Tab");
		strictEqual(tab.keydown("Tab", { keyCode: 9 }), true);
		deepStrictEqual([tab.picks, tab.input.value], [["기기"], "/기기"]);
	} },
	{ name: "B02 Chrome on macOS: keydown 229, compositionend, then the second Enter keydown picks nothing and sends nothing; after its keyup a separate Enter picks once", run(m) {
		// Given: "/옵션" composing; Chrome's Korean input sends the committing key first as keyCode 229 while composing.
		const r = rig(m);
		slashComposed(r, "/옵", "/옵션");
		strictEqual(r.keydown("Enter", COMPOSING_ENTER), false);
		deepStrictEqual([r.open(), r.picks, r.counts.sends], [false, [], 0]);
		r.compositionEnd();
		strictEqual(r.open(), true);
		// When: the second keydown of the same key press arrives with isComposing false. Then: consumed.
		strictEqual(r.keydown("Enter", ENTER), true);
		deepStrictEqual([r.picks, r.counts.sends, r.open()], [[], 0, true]);
		r.keyup("Enter");
		// When: a separate Enter follows. Then: one pick.
		strictEqual(r.keydown("Enter", ENTER), true);
		deepStrictEqual([r.picks, r.counts.sends, r.open()], [["옵션"], 0, false]);
	} },
	{ name: "B07 Chrome on macOS as recorded on the operator's Mac: keydown 229, compositionend, then a keyup and a second keydown with the same timeStamp; the press picks nothing, the next press picks once", run(m) {
		// Given: "/옵션" composing. The order and stamps are the operator's Chrome 154 record (bug 298, sessions ga2zn5 and mmq5zy):
		// keydown Enter 229 at t, compositionend, keyup Enter 13 at t, keydown Enter 13 at t, then the real keyup later.
		const r = rig(m);
		slashComposed(r, "/옵", "/옵션");
		const t = 5987;
		strictEqual(r.keydown("Enter", { ...COMPOSING_ENTER, timeStamp: t }), false);
		r.compositionEnd();
		strictEqual(r.open(), true);
		r.keyup("Enter", { keyCode: 13, timeStamp: t });
		// When: the second keydown of that same press arrives. Then: consumed, no pick, no send, the menu stays open.
		strictEqual(r.keydown("Enter", { ...ENTER, timeStamp: t }), true);
		deepStrictEqual([r.picks, r.counts.sends, r.input.value, r.open()], [[], 0, "/옵션", true]);
		r.keyup("Enter", { keyCode: 13, timeStamp: t + 121.9 });
		// When: the next press. Then: exactly one pick from the menu; a further press sends the command text once.
		strictEqual(r.keydown("Enter", ENTER), true);
		deepStrictEqual([r.picks, r.counts.sends, r.open()], [["옵션"], 0, false]);
		r.keyup("Enter");
		strictEqual(r.keydown("Enter", ENTER), true);
		deepStrictEqual([r.picks, r.counts.sends], [["옵션"], 1]);
		// Tab committed the same way is consumed the same way.
		const tab = rig(m);
		slashComposed(tab, "/기", "/기기");
		strictEqual(tab.keydown("Tab", { keyCode: 229, isComposing: true, timeStamp: 7000 }), false);
		tab.compositionEnd();
		tab.keyup("Tab", { keyCode: 9, timeStamp: 7000 });
		strictEqual(tab.keydown("Tab", { keyCode: 9, timeStamp: 7000 }), true);
		deepStrictEqual([tab.picks, tab.open()], [[], true]);
		tab.keyup("Tab", { keyCode: 9, timeStamp: 7090 });
		strictEqual(tab.keydown("Tab", { keyCode: 9 }), true);
		deepStrictEqual([tab.picks, tab.input.value], [["기기"], "/기기"]);
		// A plain message in this order still sends exactly once on the same press: no menu owns the keys.
		const plain = rig(m);
		plain.compositionStart();
		plain.composing("안녕");
		strictEqual(plain.keydown("Enter", { ...COMPOSING_ENTER, timeStamp: 9000 }), false);
		plain.compositionEnd();
		plain.keyup("Enter", { keyCode: 13, timeStamp: 9000 });
		strictEqual(plain.keydown("Enter", { ...ENTER, timeStamp: 9000 }), true);
		deepStrictEqual([plain.picks, plain.counts.sends], [[], 1]);
	} },
	{ name: "B03 standard order: keydown 229, compositionend, keyup; a later separate Enter or Tab picks exactly once", run(m) {
		// Given: the spec order (Chrome on other platforms, Edge, Firefox): the committing key's keyup follows compositionend.
		const r = rig(m);
		slashComposed(r, "/옵", "/옵션");
		strictEqual(r.keydown("Enter", COMPOSING_ENTER), false);
		r.compositionEnd();
		r.keyup("Enter");
		// When: a separate Enter arrives. Then: exactly one pick.
		strictEqual(r.keydown("Enter", ENTER), true);
		deepStrictEqual([r.picks, r.counts.sends, r.open()], [["옵션"], 0, false]);
		r.keyup("Enter");
		// A further Enter with the menu closed sends the inserted command text; there is no second pick.
		strictEqual(r.keydown("Enter", ENTER), true);
		deepStrictEqual([r.picks, r.counts.sends], [["옵션"], 1]);
		// Tab in the same order picks once as well.
		const tab = rig(m);
		slashComposed(tab, "/기", "/기기");
		strictEqual(tab.keydown("Tab", { keyCode: 229, isComposing: true }), false);
		tab.compositionEnd();
		tab.keyup("Tab");
		strictEqual(tab.keydown("Tab", { keyCode: 9 }), true);
		deepStrictEqual([tab.picks, tab.counts.sends, tab.input.value], [["기기"], 0, "/기기"]);
	} },
	{ name: "B04 regression: a plain message's committing Enter still sends; a typed or pasted slash query picks with Enter, Tab and a pointer; arrows, Escape and Shift+Enter keep their meaning", run(m) {
		// A plain message in Safari order: no menu owns the keys, so the committing Enter sends as before.
		const plain = rig(m);
		plain.compositionStart();
		plain.composing("안녕하세");
		plain.composing("안녕하세요");
		plain.compositionEnd();
		strictEqual(plain.open(), false);
		strictEqual(plain.keydown("Enter", ENTER), true);
		deepStrictEqual([plain.counts.sends, plain.picks], [1, []]);
		// A keydown reported with keyCode 229 but isComposing false after compositionend (Safari's committing key, WebKit
		// 165004) still returns before every handler, as before: it neither sends nor picks.
		const ime229 = rig(m);
		ime229.compositionStart();
		ime229.composing("안녕");
		ime229.compositionEnd();
		strictEqual(ime229.keydown("Enter", { keyCode: 229, isComposing: false }), false);
		deepStrictEqual([ime229.counts.sends, ime229.picks], [0, []]);
		// A plain message in Chrome order: the second keydown sends as before.
		const chrome = rig(m);
		chrome.compositionStart();
		chrome.composing("안녕");
		strictEqual(chrome.keydown("Enter", COMPOSING_ENTER), false);
		chrome.compositionEnd();
		strictEqual(chrome.keydown("Enter", ENTER), true);
		deepStrictEqual([chrome.counts.sends, chrome.picks], [1, []]);
		// A slash query typed without an IME: arrows move the highlight, Enter picks the highlighted command once.
		const typed = rig(m);
		typed.type("/ulw");
		deepStrictEqual(typed.items(), ["skill:ulw-loop", "skill:ulw-plan"]);
		strictEqual(typed.keydown("ArrowDown"), true);
		deepStrictEqual([typed.slash.index, typed.activeRow()], [1, "/skill:ulw-plan"]);
		typed.keyup("ArrowDown");
		strictEqual(typed.keydown("ArrowUp"), true);
		deepStrictEqual([typed.slash.index, typed.activeRow()], [0, "/skill:ulw-loop"]);
		typed.keyup("ArrowUp");
		strictEqual(typed.keydown("Enter", ENTER), true);
		deepStrictEqual([typed.picks, typed.counts.sends, typed.input.value, typed.open()], [["skill:ulw-loop"], 0, "/skill:ulw-loop ", false]);
		// Tab picks too.
		const tab = rig(m);
		tab.type("/tts");
		strictEqual(tab.keydown("Tab", { keyCode: 9 }), true);
		deepStrictEqual([tab.picks, tab.input.value], [["tts off"], "/tts off"]);
		// A pointer on a row picks that row.
		const mouse = rig(m);
		mouse.type("/wake");
		deepStrictEqual(mouse.items().slice(0, 2), ["wake off", "wake on"]);
		mouse.pointerPick(1);
		deepStrictEqual([mouse.picks, mouse.input.value, mouse.open()], [["wake on"], "/wake on", false]);
		// A pasted query (an input event with no key events) picks with its first Enter.
		const pasted = rig(m);
		pasted.insert("/옵션");
		strictEqual(pasted.open(), true);
		strictEqual(pasted.keydown("Enter", ENTER), true);
		deepStrictEqual([pasted.picks, pasted.counts.sends], [["옵션"], 0]);
		// Escape closes the menu without picking; Shift+Enter is left to the composer (a newline): no pick, no send.
		const esc = rig(m);
		esc.type("/ulw");
		strictEqual(esc.keydown("Escape"), true);
		deepStrictEqual([esc.open(), esc.picks, esc.counts.sends], [false, [], 0]);
		const shift = rig(m);
		shift.type("/ulw");
		strictEqual(shift.keydown("Enter", { keyCode: 13, shiftKey: true }), false);
		deepStrictEqual([shift.picks, shift.counts.sends, shift.open()], [[], 0, true]);
	} },
	{ name: "B05 release: a pointer in the input, the next distinct key, blur and a new composition release the guard; a non-letter keyup releases it and a rolled-over letter keyup does not", run(m) {
		// A mouse commit (compositionend with no key events) followed by a click in the textarea: the next Enter picks.
		const click = rig(m);
		slashComposed(click, "/옵션");
		click.compositionEnd();
		click.click();
		strictEqual(click.keydown("Enter", ENTER), true);
		deepStrictEqual([click.picks, click.counts.sends], [["옵션"], 0]);
		// A mouse commit followed by a distinct key (ArrowDown moves the highlight): the Enter after it picks.
		const key = rig(m);
		slashComposed(key, "/기기");
		key.compositionEnd();
		strictEqual(key.keydown("ArrowDown"), true);
		strictEqual(key.slash.index, 1);
		strictEqual(key.keydown("Enter", ENTER), true);
		deepStrictEqual([key.picks, key.counts.sends], [["기기 삭제"], 0]);
		// Blur closes the menu and releases the guard; a query pasted after refocus picks with its first Enter.
		const away = rig(m);
		slashComposed(away, "/옵션");
		away.compositionEnd();
		away.blur();
		strictEqual(away.open(), false);
		away.insert("/옵션");
		strictEqual(away.open(), true);
		strictEqual(away.keydown("Enter", ENTER), true);
		deepStrictEqual([away.picks, away.counts.sends], [["옵션"], 0]);
		// Consecutive compositions: the second composition's committing Enter is guarded again; its keyup releases.
		const again = rig(m);
		slashComposed(again, "/옵");
		again.compositionEnd();
		again.compositionStart();
		strictEqual(again.keydown("Enter", COMPOSING_ENTER), false);
		again.composing("/옵션");
		again.compositionEnd();
		strictEqual(again.keydown("Enter", ENTER), true);
		deepStrictEqual([again.picks, again.counts.sends], [[], 0]);
		again.keyup("Enter");
		strictEqual(again.keydown("Enter", ENTER), true);
		deepStrictEqual(again.picks, ["옵션"]);
		// A rolled-over letter keyup between compositionend and the committing Enter does not release the guard.
		const roll = rig(m);
		slashComposed(roll, "/옵션");
		roll.compositionEnd();
		roll.keyup("ㄴ");
		strictEqual(roll.keydown("Enter", ENTER), true);
		deepStrictEqual([roll.picks, roll.counts.sends], [[], 0]);
		roll.keyup("Enter");
		strictEqual(roll.keydown("Enter", ENTER), true);
		deepStrictEqual(roll.picks, ["옵션"]);
		// Space as the committing key passes through: the browser inserts it, the menu closes on that input, Enter then sends the text.
		const space = rig(m);
		slashComposed(space, "/옵션");
		space.compositionEnd();
		strictEqual(space.keydown(" ", { keyCode: 32 }), false);
		space.insert("/옵션 ");
		strictEqual(space.open(), false);
		space.keyup(" ");
		strictEqual(space.keydown("Enter", ENTER), true);
		deepStrictEqual([space.picks, space.counts.sends], [[], 1]);
	} },
	{ name: "B06 ownership: the host-file picker on the same input keeps its keys and its own composition guard; recall keeps ArrowUp while the menu is hidden and loses it to the open menu", async run(m) {
		// The @ picker: Enter chooses through documents.key before the slash menu sees it; nothing is sent or picked.
		const at = rig(m);
		at.insert("@a");
		await at.picker.idle();
		deepStrictEqual([at.picker.api.visible, at.open()], [true, false]);
		strictEqual(at.keydown("Enter", ENTER), true);
		await at.picker.idle();
		deepStrictEqual([selects(at.picker), at.picks, at.counts.sends], [1, [], 0]);
		// The picker's own IME guard still runs through the real keydown wiring: in Safari order the committing Enter selects
		// nothing, the next one selects.
		const ime = rig(m);
		ime.compositionStart();
		ime.composing("@보고");
		ime.composing("@보고서");
		ime.compositionEnd();
		await ime.picker.idle();
		strictEqual(ime.picker.api.visible, true);
		strictEqual(ime.keydown("Enter", ENTER), true);
		await ime.picker.idle();
		strictEqual(selects(ime.picker), 0);
		ime.keyup("Enter");
		strictEqual(ime.keydown("Enter", ENTER), true);
		await ime.picker.idle();
		deepStrictEqual([selects(ime.picker), ime.picks, ime.counts.sends], [1, [], 0]);
		// Recall: with the menu hidden, ArrowUp on an empty input recalls the last sent text; with the menu open it moves the highlight.
		const rec = rig(m);
		strictEqual(rec.keydown("ArrowUp"), true);
		strictEqual(rec.input.value, "earlier message");
		const menu = rig(m);
		menu.type("/ulw");
		strictEqual(menu.keydown("ArrowUp"), true);
		deepStrictEqual([menu.input.value, menu.slash.index], ["/ulw", 1]);
	} },
];

/**
 * The actual source under surveillance: the whole guard in web/slash.js and the app.js lines that connect it. The
 * compositionstart line is not a region: lowering the flag at the start of a composition cannot be observed (every
 * keydown during the composition returns before the guard reads it, and compositionend writes the flag before the
 * next read), and its documents call is pre-existing wiring watched by test/mutation/attachment-compose.test.ts.
 */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/slash.js", anchor: "export function slashComposition(" },
	{ file: "web/app.js", anchor: "if (ev.isComposing || ev.keyCode === 229 || documents.composing) { slashIme.composingKey(ev); return; }", lines: 1 },
	{ file: "web/app.js", anchor: "if (slashIme.consumes(ev, !slash.el.hidden))", lines: 1 },
	{ file: "web/app.js", anchor: 'els.input.addEventListener("keyup", (ev) => slashIme.keyup(ev.key, ev.timeStamp));', lines: 1 },
	{ file: "web/app.js", anchor: 'els.input.addEventListener("compositionend", () => { slashIme.composition(false);', lines: 1 },
	{ file: "web/app.js", anchor: 'els.input.addEventListener("click", () => { slashIme.release();', lines: 1 },
	{ file: "web/app.js", anchor: 'els.input.addEventListener("blur", () => { slashIme.release();', lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	// A whole-line statement (an assignment, a call, or either behind an if) is removed: a state clear or a wiring line.
	{ name: "statement-drop", pattern: /^\s*(?:[\w.]+ = .*|[\w.]+\(.*\)|if \(.*\) [\w.]+\(.*\)|if \(.*\) [\w.]+ = .*);$/g, replace: () => "" },
	// The guard line of the keydown handler is removed: the committing key flows on to the menu and the composer.
	{ name: "guard-drop", pattern: /^\s*if \(slashIme\.consumes\(.*\)\) \{ ev\.preventDefault\(\); return; \}$/g, replace: () => "" },
];
