import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as LastSent from "../../web/lastsent.js";
import type * as Reference from "../../web/reference.js";
import type * as SendMode from "../../web/sendmode.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { FakeElement } from "./attachment-compose.machine.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";
import { load as loadSlash, type Modules as SlashModules, rig as composerRig } from "./slash-ime.guards.ts";

// Ultra send and Swarm send (work 013ff0d3): web/sendmode.js and the lines of web/app.js that connect it. The REAL module
// and the REAL functions of app.js run; only the DOM, the socket, the upload and the gateway's command list are stand-ins.
// The same cases watch the mutants of test/mutation/sendmode-web.test.ts.
// Work 270511de: the moving glass. web/sendwaves.js runs for real through mountSendModes, and the cases read the shipped
// stylesheet where the two must agree (the numbers a wave layer carries, the one clock of all steps).
// Work cabd5bf9: each opening starts the water of the two pills at different places. The cases hand the random numbers in.

export interface Modules extends Omit<SlashModules, "sendmode"> {
	readonly sendmode: typeof SendMode;
	readonly reference: typeof Reference;
	readonly lastsent: typeof LastSent;
	/** The shipped stylesheets of the buttons and of the water they share with the logo (web/style.css, web/logo.css). */
	readonly css: string;
}
export const load = async (src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "web/i18n.js"));
	i18n.registerStrings((await import(join(root, "web/i18n/main.js"))).default);
	return {
		...await loadSlash(src, root),
		sendmode: await import(join(root, "web/sendmode.js")),
		reference: await import(join(root, "web/reference.js")),
		lastsent: await import(join(root, "web/lastsent.js")),
		app: readFileSync(join(root, "web/app.js"), "utf8"),
		css: ["web/logo.css", "web/style.css"].map((file) => readFileSync(join(root, file), "utf8")).join("\n"),
	};
};

type Mode = SendMode.SendMode;
type Command = { name: string; source: string };
const ULTRA: Command = { name: "skill:ultrawork", source: "skill" };
const SWARM: Command = { name: "skill:mass-ulw", source: "skill" };
const BOTH: readonly Command[] = [{ name: "goal", source: "extension" }, ULTRA, SWARM];

/** A fake element with the few layout and class members the two buttons use. */
class Node extends FakeElement {
	offsetWidth = 0;
	focused = 0;
	readonly classes = new Set<string>();
	readonly classList = {
		toggle: (name: string, on: boolean): void => { if (on) this.classes.add(name); else this.classes.delete(name); },
		contains: (name: string): boolean => this.classes.has(name),
	};
	/** Whether the element holds the focus (":focus"). */
	active = false;
	/** Where the water inside the element started, in ms on the page's timeline. */
	readonly waterFrom: { startTime: number | null }[] = [];
	getAnimations() { return this.waterFrom.map((from) => ({ get startTime() { return from.startTime; }, set startTime(at) { from.startTime = at; }, ready: Promise.resolve(), effect: { getComputedTiming: () => ({ iterations: Number.POSITIVE_INFINITY }) } })); }
	/** The page the element stands in; only the group has one here. */
	ownerDocument: Doc | null = null;
	override readonly style = {
		props: new Map<string, string>(),
		setProperty(name: string, value: string): void { this.props.set(name, value); },
		getPropertyValue(name: string): string { return this.props.get(name) ?? ""; },
		removeProperty(name: string): void { this.props.delete(name); },
	};
	override focus(): void { this.focused += 1; }
	override matches(selector: string): boolean { return selector === ":focus" ? this.active : super.matches(selector); }
	cloneNode(deep = false): Node {
		const copy = new Node(this.tagName);
		copy.className = this.className;
		if (deep) copy.append(...this.children.map((child) => (child as Node).cloneNode(true)));
		return copy;
	}
	querySelector(selector: string): Node | null { return (this.querySelectorAll(selector)[0] as Node | undefined) ?? null; }
}

/** The page of the two buttons: it makes their wave layers and says whether it is covered. */
class Doc {
	hidden = false;
	private readonly heard: (() => void)[] = [];
	createElement(tag: string): Node { return new Node(tag); }
	addEventListener(type: string, fn: () => void): void { if (type === "visibilitychange") this.heard.push(fn); }
	/** Covers or uncovers the page, as another tab or a window in front of it does. */
	cover(hidden: boolean): void {
		this.hidden = hidden;
		for (const fn of this.heard) fn();
	}
}

const LABEL_WIDTH: Readonly<Record<Mode, number>> = { ultra: 80, swarm: 60 };
function button(mode: Mode): Node {
	const el = new Node("button"), svg = new Node("svg"), txt = new Node("span"), label = new Node("span"), kbd = new Node("kbd");
	const mat = new Node("span"), waves = new Node("b");
	el.className = `send-mode ${mode}`;
	el.dataset.mode = mode;
	el.attrs.set("data-mode", mode);
	mat.className = "mat";
	waves.className = "waves";
	mat.append(waves);
	txt.className = "txt";
	svg.append(new Node("path"));
	label.offsetWidth = LABEL_WIDTH[mode];
	kbd.offsetWidth = 30;
	txt.append(label, kbd);
	el.append(mat, svg, txt);
	return el;
}

/** What a pill's wave layers hand the stylesheet: classes and custom properties, and each picture read back from its data URI. */
function layers(pill: Node) {
	return pill.querySelector(".waves")!.children.map((el) => {
		const props = (el as Node).style.props;
		const svg = decodeURIComponent(/^url\("data:image\/svg\+xml,(.*)"\)$/.exec(props.get("--picture") ?? "")?.[1] ?? "");
		const number = (pattern: RegExp) => Number(pattern.exec(svg)?.[1]);
		const path = /<path d=["']([^"']*)["']/.exec(svg)?.[1] ?? "";
		const line = path.slice(0, path.indexOf("V"));
		const points = (line.match(/-?[\d.]+/g) ?? []).map(Number);
		return {
			classes: el.className.split(" "), props, line,
			width: number(/<svg[^>]* width=["']([\d.]+)/), height: number(/<svg[^>]* height=["']([\d.]+)/), box: /viewBox=["']([^"']*)/.exec(svg)?.[1],
			start: points.slice(0, 2), end: points.slice(-2), across: points.filter((_, i) => i % 2 === 0), heights: points.filter((_, i) => i % 2 === 1), floor: /V([\d.]+)H0Z$/.exec(path)?.[1],
			colours: [...svg.matchAll(/stop-color=["']rgb\((\d+),(\d+),(\d+)\)/g)].map((stop) => stop.slice(1).map(Number)),
		};
	});
}

/** The wave layers of the two pills, pill by pill; a pill without water fails the case that asks for them. */
function water(p: { readonly ultra: Node; readonly swarm: Node }) {
	const pills = [layers(p.ultra), layers(p.swarm)];
	for (const pill of pills) ok(pill.length > 0, "a pill has no wave layer");
	return pills;
}

/** A rule of a stylesheet: its selector, its declarations, and the at-rule around it ("" at the top level). */
export interface CssRule { readonly at: string; readonly selector: string; readonly body: string }

/** The send mode block of the stylesheet: from its opening comment to the empty line after its last rule. */
export function glassBlock(css: string): string {
	const start = css.indexOf("/* Ultra send and Swarm send");
	if (start < 0) throw new Error("send_mode_block_missing");
	return css.slice(start, css.indexOf("\n\n", start));
}

/** The rules of a stylesheet text as a flat list; a keyframe counts as a rule of its @keyframes. */
export function cssRules(text: string, at = ""): CssRule[] {
	const css = text.replace(/\/\*[\s\S]*?\*\//g, ""), out: CssRule[] = [];
	for (let from = 0, open = css.indexOf("{"); open >= 0; open = css.indexOf("{", from)) {
		let end = open + 1;
		for (let depth = 1; depth > 0; end++) {
			if (end >= css.length) throw new Error("css_block_unclosed");
			if (css[end] === "{") depth++;
			else if (css[end] === "}") depth--;
		}
		const selector = css.slice(from, open).trim(), body = css.slice(open + 1, end - 1).trim();
		if (selector.startsWith("@")) out.push(...cssRules(body, selector));
		else out.push({ at, selector, body });
		from = end;
	}
	return out;
}

/** The value a rule gives a property, or "" when it does not set it. */
export function cssValue(rule: CssRule, property: string): string {
	return new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]*)`).exec(rule.body)?.[1]?.trim() ?? "";
}

/** The pieces of a value between a separator that stands outside every bracket. */
function pieces(text: string, separator: string): string[] {
	const out: string[] = [];
	let depth = 0, from = 0;
	for (let i = 0; i < text.length; i++) {
		if (text[i] === "(") depth++;
		else if (text[i] === ")") depth--;
		else if (text[i] === separator && depth === 0) {
			out.push(text.slice(from, i));
			from = i + 1;
		}
	}
	return [...out, text.slice(from)].map((piece) => piece.trim()).filter((piece) => piece !== "");
}

/** The animations a rule starts, each as its words in the order written (the keyframes' name first); none for `animation: none`. */
export function cssAnimations(rule: CssRule): string[][] {
	const value = cssValue(rule, "animation");
	return value === "none" ? [] : pieces(value, ",").map((animation) => pieces(animation, " "));
}

/** The animations of the rule that moves a part: the keyframes, then the length and the step count as the rule writes them, then its other words. */
function motions(sheet: readonly CssRule[], part: string) {
	const rule = sheet.find((candidate) => candidate.at === "" && candidate.selector.endsWith(part) && cssAnimations(candidate).length > 0);
	if (!rule) throw new Error(`no_animation_for:${part}`);
	return cssAnimations(rule).map(([name, length, ...rest]) => ({ name: name!, length: length!, steps: /^steps\((.*)\)$/.exec(rest.find((word) => word.startsWith("steps(")) ?? "")?.[1] ?? "", rest }));
}

const seconds = (value: string): number => Number.parseFloat(value) / (value.endsWith("ms") ? 1000 : 1);

/** One step of the clock that all pictures share, in seconds: a step of the ring. */
function clockTick(sheet: readonly CssRule[]): number {
	const ring = motions(sheet, " .turn");
	strictEqual(ring.length, 1);
	const tick = seconds(ring[0]!.length) / Number(ring[0]!.steps);
	ok(tick > 0);
	return tick;
}

/** A source of random numbers that says these in turn, again and again. */
function says(...numbers: readonly number[]): () => number {
	let at = 0;
	return () => numbers[at++ % numbers.length]!;
}
/** The largest number Math.random gives. */
const LAST = 1 - 2 ** -53;

interface Page { conv: string; draft: string; commands: readonly Command[] | null; blocked: boolean; round: boolean; loads: number; emptied: number; sent: Mode[]; mac: boolean }
/** The two buttons mounted over a fake group, with the page state a case changes. */
function mounted(m: Modules, over: Partial<Page> = {}, covered = false, random?: () => number) {
	const page: Page = { conv: "main", draft: "", commands: BOTH, blocked: false, round: false, loads: 0, emptied: 0, sent: [], mac: true, ...over };
	const group = new Node("div"), send = new Node("button"), input = new Node("textarea"), doc = new Doc();
	const ultra = button("ultra"), swarm = button("swarm");
	doc.hidden = covered;
	group.ownerDocument = doc;
	group.append(ultra, swarm);
	const api = m.sendmode.mountSendModes(group as unknown as HTMLElement, {
		conv: () => page.conv, draft: () => page.draft, commands: () => page.commands, blocked: () => page.blocked, round: () => page.round,
		load: () => { page.loads += 1; }, emptied: () => { page.emptied += 1; }, send: (mode) => { page.sent.push(mode); },
		input: input as unknown as HTMLElement, sendButton: send as unknown as HTMLElement, lens: null, mac: page.mac,
	}, random);
	/** Changes the page and draws again; the modes on show, or none while the group is closed. */
	const draw = (change: Partial<Page> = {}): Mode[] => {
		Object.assign(page, change);
		api.render();
		return group.classes.has("open") ? [ultra, swarm].filter((el) => !el.hidden).map((el) => el.dataset.mode as Mode) : [];
	};
	return { page, group, send, input, ultra, swarm, api, draw, doc };
}

/** The composer's real send functions of app.js over a fake page; `frames` are the frames the socket took. */
function composer(m: Modules, over: { draft?: string; commands?: readonly Command[] | null; images?: string[]; refs?: number[]; online?: boolean; documents?: string[]; agent?: string; supported?: boolean; composing?: boolean } = {}) {
	const frames: { type: string; conv: string; data: Record<string, unknown> }[] = [];
	const lines: string[] = [], shown = { errors: 0, scrolls: 0, cleared: 0 };
	const loads: ((commands: readonly Command[] | null) => void)[] = [];
	/** What the page did to the field's focus, with the text that stood in it then. A field that is left ends its composition. */
	const focus: unknown[] = [];
	const input = { value: over.draft ?? "", style: { height: "" }, readOnly: false,
		blur() { documents.composing = false; focus.push(["blur", this.value]); },
		focus(options?: unknown) { focus.push(["focus", this.value, options]); } };
	const state = { current: "main", sessionTransitions: new Set<string>(), sendModes: over.supported ?? true };
	const refs = { state: m.reference.createReferences() };
	for (const seq of over.refs ?? []) m.reference.addReference(refs.state, "main", { seq, role: "assistant", text: "source", images: [] });
	const slash = { omo: over.commands === undefined ? BOTH : over.commands, loading: null as Promise<void> | null, failed: false };
	const items = (over.images ?? []).map((name) => ({ file: { name }, url: name }));
	const draft = { conv: "main", items: (over.documents ?? []).map((id) => ({ id })), submission: null as null | Record<string, unknown>, notice: "" };
	const documents = { current: () => draft, ready: () => true, render() {}, close() {}, refuseSend() {}, composing: over.composing ?? false };
	const timers: (() => void)[] = [];
	const autoSend = { timer: null as unknown, left: 0 };
	const attach: Record<string, unknown> = { items, busy: false };
	const context: Record<string, unknown> = {
		state, refs, attach, slash, els: { input }, autoSend, AUTO_SEND_SECONDS: 3, sendButton: { textContent: "", setAttribute() {}, classList: { add() {}, remove() {} } },
		withMode: m.sendmode.withMode, currentConversation: () => ({ id: state.current, agentId: over.agent }), takesMode: m.sendmode.takesMode, offersMode: m.sendmode.offersMode,
		planSend: m.reference.planSend, inputData: m.reference.inputData, referenceSeqs: m.reference.referenceSeqs, clearReferences: m.reference.clearReferences,
		parseOptionCommand: () => null, applyOptionCommand: () => {}, t: m.t, URL: { revokeObjectURL() {} },
		renderReferences() {}, renderTray() {}, scrollToBottom: () => { shown.scrolls += 1; }, sendModes: { render() {} }, crypto,
		systemLine: (text: string, error = false) => { lines.push(text); if (error) shown.errors += 1; },
		uploadImage: async (file: { name: string }) => `stored-${file.name}`,
		setInterval: (tick: () => void) => { timers.push(tick); return timers.length; }, clearInterval: () => { shown.cleared += 1; },
		documents,
		referencedDocuments: () => [],
		loadSlashCommands: () => {
			slash.loading ??= new Promise<void>((done) => { loads.push((commands) => { slash.omo = commands; slash.failed = commands === null; slash.loading = null; done(); }); });
		},
		send: (frame: { type: string; conv: string; data: Record<string, unknown> }) => { if (over.online === false) return false; frames.push(frame); return true; },
	};
	const app = appFunctions<{
		sendText: (mode?: Mode | null) => void; sendWithMode: (mode: Mode) => Promise<void>; sendDocumentComposition: (mode?: Mode | null) => Promise<void>; scheduleAutoSend: () => void;
	}>(m.app, ["startsWorks", "endComposition", "sendText", "sendWithMode", "sendWithImages", "sendDocumentComposition", "transmitDocumentSubmission", "scheduleAutoSend", "cancelAutoSend", "renderSendButton"], context);
	const wiring = /^attach\.interceptSend = .*?^};$/ms.exec(m.app)?.[0];
	if (!wiring) throw new Error("app_intercept_missing");
	new Function("attach", "documents", "referencedDocuments", "sendDocumentComposition", wiring)(attach, context.documents, context.referencedDocuments, app.sendDocumentComposition);
	return { ...app, frames, lines, shown, loads, input, focus, state, refs, slash, draft, timers, autoSend };
}

/** Lets the already settled promises of an upload or a command list run out; no clock is involved. */
const settled = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

const ENTER = { keyCode: 13 } as const;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "S01 a mode travels beside the unchanged text, and only the two known modes count", run(m) {
		const { withMode, knownMode } = m.sendmode;
		const data = { text: "/skill:ultrawork 은 그대로", references: [3] };
		deepStrictEqual([withMode("ultra", data), withMode("swarm", { text: "a" })], [{ ...data, mode: "ultra" }, { text: "a", mode: "swarm" }]);
		// A plain send has no such key at all.
		deepStrictEqual(Object.keys(withMode(null, data)), ["text", "references"]);
		deepStrictEqual(["ultra", "swarm", "none", "skill:ultrawork", "toString", "", undefined, 1].map(knownMode), ["ultra", "swarm", null, null, null, null, null, null]);
	} },
	{ name: "S02 the buttons stand while the draft holds words, and go when it is sent or cleared; a command never gets them", run(m) {
		const p = mounted(m);
		deepStrictEqual([p.draw(), p.draw({ draft: "  \n" }), p.page.loads], [[], [], 0]);
		deepStrictEqual(p.draw({ draft: "안" }), ["ultra", "swarm"]);
		deepStrictEqual(p.draw({ draft: "" }), []);
		for (const draft of ["/", "/goal x", "  /skill:ultrawork go"]) deepStrictEqual(p.draw({ draft }), [], draft);
		deepStrictEqual(p.draw({ draft: "a / b" }), ["ultra", "swarm"]);
		// A menu, a session change, an upload or a document being prepared.
		deepStrictEqual([p.draw({ blocked: true }), p.draw({ blocked: false })], [[], ["ultra", "swarm"]]);
	} },
	{ name: "S03 only a mode whose skill the conversation lists is offered, and the list is asked for with the first words", run(m) {
		const p = mounted(m, { commands: null, draft: "글" });
		deepStrictEqual([p.draw(), p.page.loads], [[], 1]);
		deepStrictEqual(p.draw({ commands: [ULTRA] }), ["ultra"]);
		deepStrictEqual(p.draw({ commands: [SWARM] }), ["swarm"]);
		deepStrictEqual(p.draw({ commands: [] }), []);
		deepStrictEqual(p.draw({ commands: [{ name: "skill:ultrawork", source: "prompt" }, { name: "skill:mass-ulw-x", source: "skill" }] }), []);
		// The pill is as wide as the widest label on show: icon, gaps, padding, label and shortcut.
		p.draw({ commands: BOTH });
		strictEqual(p.group.style.getPropertyValue("--w"), "184px");
		p.draw({ commands: [SWARM] });
		strictEqual(p.group.style.getPropertyValue("--w"), "164px");
	} },
	{ name: "S04 Escape puts the buttons away until that conversation's draft is empty again; another conversation keeps its own", run(m) {
		const p = mounted(m, { draft: "글" });
		p.draw();
		p.api.dismiss();
		strictEqual(p.group.classes.has("open"), false);
		deepStrictEqual(p.draw({ draft: "글을 더 씀" }), []);
		deepStrictEqual(p.draw({ conv: "agent", draft: "다른 대화" }), ["ultra", "swarm"]);
		deepStrictEqual(p.draw({ conv: "main", draft: "글을 더 씀" }), []);
		strictEqual(p.page.emptied, 0);
		deepStrictEqual([p.draw({ draft: "" }), p.page.emptied, p.draw({ draft: "새 글" })], [[], 1, ["ultra", "swarm"]]);
	} },
	{ name: "S05 a button sends its own mode, keeps the text field's focus on a pointer press, and names its shortcut for the platform", run(m) {
		const p = mounted(m, { draft: "글" });
		p.draw();
		let prevented = 0;
		p.ultra.dispatchEvent({ type: "pointerdown", preventDefault: () => { prevented += 1; } });
		p.ultra.dispatchEvent({ type: "click" });
		p.swarm.dispatchEvent({ type: "click" });
		deepStrictEqual([prevented, p.page.sent, p.input.focused], [1, ["ultra", "swarm"], 0]);
		// A press from the keyboard: the button goes away, so the focus returns to the text.
		p.swarm.active = true;
		p.swarm.dispatchEvent({ type: "click" });
		strictEqual(p.input.focused, 1);
		// The highlight follows the pointer inside the button and leaves with it.
		p.ultra.rect = { left: 100, top: 40, width: 149, height: 46 };
		const light = () => ["--mx", "--my"].map((name) => p.ultra.style.getPropertyValue(name));
		p.ultra.dispatchEvent({ type: "pointermove", clientX: 130, clientY: 50 });
		deepStrictEqual(light(), ["30px", "10px"]);
		p.ultra.dispatchEvent({ type: "pointerleave" });
		deepStrictEqual(light(), ["", ""]);
		deepStrictEqual([p.ultra, p.swarm].map((el) => el.querySelector("kbd")!.textContent), ["⌘↵", "⌥↵"]);
		const other = mounted(m, { mac: false });
		deepStrictEqual([other.ultra, other.swarm].map((el) => el.querySelector("kbd")!.textContent), ["Ctrl ↵", "Alt ↵"]);
	} },
	{ name: "S06 the arrow keys walk from the send button to the buttons on show and back, and Escape there returns to the text", run(m) {
		const p = mounted(m, { draft: "글", commands: BOTH });
		p.draw();
		const press = (el: Node, key: string): boolean => { let stopped = false; el.dispatchEvent({ type: "keydown", key, preventDefault: () => { stopped = true; } }); return stopped; };
		strictEqual(press(p.send, "ArrowUp"), true);
		deepStrictEqual([p.swarm.focused, p.ultra.focused], [1, 0]);
		press(p.swarm, "ArrowUp");
		press(p.ultra, "ArrowDown");
		press(p.swarm, "ArrowDown");
		deepStrictEqual([p.ultra.focused, p.swarm.focused, p.send.focused], [1, 2, 1]);
		strictEqual(press(p.ultra, "ArrowUp"), false);
		press(p.ultra, "Escape");
		deepStrictEqual([p.group.classes.has("open"), p.input.focused], [false, 1]);
		// While the group is closed the send button's arrow keys do nothing.
		strictEqual(press(p.send, "ArrowUp"), false);
	} },
	{ name: "S07 Enter is the plain send, Cmd or Ctrl+Enter Ultra, Option or Alt+Enter Swarm, and Shift+Enter a new line", run(m) {
		const r = composerRig(m);
		r.insert("글");
		strictEqual(r.keydown("Enter", ENTER), true);
		deepStrictEqual([r.counts.sends, r.modes], [1, []]);
		for (const extra of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) strictEqual(r.keydown("Enter", { ...ENTER, ...extra }), true);
		deepStrictEqual([r.counts.sends, r.modes], [1, ["ultra", "ultra", "swarm"]]);
		for (const extra of [{}, { metaKey: true }, { altKey: true }]) strictEqual(r.keydown("Enter", { ...ENTER, ...extra, shiftKey: true }), false);
		deepStrictEqual([r.counts.sends, r.modes.length], [1, 3]);
	} },
	{ name: "S08 no shortcut sends inside an IME composition, and the key that commits it sends once after it", run(m) {
		const r = composerRig(m);
		r.compositionStart();
		r.composing("한글");
		for (const extra of [{ metaKey: true }, { altKey: true }, {}]) r.keydown("Enter", { keyCode: 229, isComposing: true, ...extra });
		r.keydown("Enter", { keyCode: 229, metaKey: true });
		deepStrictEqual([r.counts.sends, r.modes], [0, []]);
		r.compositionEnd();
		r.keydown("Enter", { ...ENTER, metaKey: true });
		deepStrictEqual([r.counts.sends, r.modes], [0, ["ultra"]]);
	} },
	{ name: "S09 an open slash menu keeps the modified Enter: it picks and sends nothing", run(m) {
		const r = composerRig(m);
		r.type("/ulw-l");
		strictEqual(r.keydown("Enter", { ...ENTER, metaKey: true }), true);
		deepStrictEqual([r.picks, r.counts.sends, r.modes], [["skill:ulw-loop"], 0, []]);
	} },
	{ name: "S10 the page draws the buttons again after every way the draft changes, and Escape puts them away without stopping the shortcuts", run(m) {
		const r = composerRig(m);
		const after = (act: () => void): string | undefined => { r.buttons.length = 0; act(); return r.buttons.at(-1); };
		strictEqual(after(() => r.insert("글")), "render");
		strictEqual(after(() => { r.compositionStart(); r.composing("글자"); }), "render");
		strictEqual(after(() => r.compositionEnd()), "render");
		strictEqual(after(() => r.blur()), "render");
		strictEqual(after(() => r.input.dispatchEvent({ type: "focus" })), "render");
		strictEqual(after(() => r.keydown("Escape")), "dismiss");
		strictEqual(r.counts.autoSendCancels > 0, true);
		// Escape hides the buttons only: the shortcuts keep sending, as in the approved mockup.
		for (const extra of [{ metaKey: true }, { altKey: true }]) r.keydown("Enter", { ...ENTER, ...extra });
		deepStrictEqual(r.modes, ["ultra", "swarm"]);
		// ArrowUp brings an earlier message back into the empty composer.
		r.insert("");
		strictEqual(after(() => r.keydown("ArrowUp")), "render");
		strictEqual(r.input.value, "earlier message");
	} },
	{ name: "S11 a mode send is one input.text frame with the text and the mode; the draft leaves only when the socket took it", async run(m) {
		const c = composer(m, { draft: "  로그인 고쳐 줘 \n" });
		await c.sendWithMode("ultra");
		deepStrictEqual(c.frames, [{ type: "input.text", conv: "main", data: { text: "로그인 고쳐 줘", mode: "ultra" } }]);
		strictEqual(c.input.value, "");
		const offline = composer(m, { draft: "글", online: false });
		await offline.sendWithMode("swarm");
		deepStrictEqual([offline.frames, offline.input.value], [[], "글"]);
		const plain = composer(m, { draft: "글" });
		plain.sendText();
		deepStrictEqual(plain.frames.map((frame) => frame.data), [{ text: "글" }]);
	} },
	{ name: "S30 a press takes a text whose last syllable the keyboard still composes: the composition ends first, then the whole text goes out once (bug 890)", async run(m) {
		for (const [mode, documents] of [[null, []], ["ultra", []], ["swarm", []], [null, ["d1"]], ["ultra", ["d1"]]] as const) {
			const c = composer(m, { draft: "안녕하세요", composing: true, documents: [...documents] });
			await (mode === null ? c.sendText() : c.sendWithMode(mode));
			await settled();
			deepStrictEqual(c.frames.map((frame) => [frame.data.text, frame.data.mode]), [["안녕하세요", mode ?? undefined]], `${mode} ${documents}`);
			// A text with documents stays until the gateway took them (S14).
			strictEqual(c.input.value, documents.length > 0 ? "안녕하세요" : "");
			// The field had its text while the composition ended, and it has the focus again.
			deepStrictEqual(c.focus.slice(0, 2), [["blur", "안녕하세요"], ["focus", "안녕하세요", { preventScroll: true }]]);
			strictEqual(c.focus.length, 2);
		}
		// While the command list is on its way the send waits, but the press ends the composition at once: a phone's browser gives the keyboard
		// back only within the press.
		const waiting = composer(m, { draft: "안녕하세요", composing: true, commands: null });
		const sending = waiting.sendWithMode("ultra");
		deepStrictEqual([waiting.frames.length, waiting.focus.length], [0, 2]);
		waiting.loads.shift()!(BOTH);
		await sending;
		deepStrictEqual([waiting.frames.map((frame) => frame.data), waiting.focus.length], [[{ text: "안녕하세요", mode: "ultra" }], 2]);
		// Without a composition the focus stays where it is.
		const still = composer(m, { draft: "글" });
		await still.sendWithMode("ultra");
		deepStrictEqual([still.frames.length, still.focus], [1, []]);
	} },
	{ name: "S12 a mode the conversation does not offer is said and nothing is sent; a command keeps the plain path", async run(m) {
		const c = composer(m, { draft: "글", commands: [ULTRA] });
		await c.sendWithMode("swarm");
		deepStrictEqual([c.frames, c.input.value, c.lines], [[], "글", [m.t("sendmode.unavailable", { mode: m.t("sendmode.swarm") })]]);
		ok(c.lines[0]!.includes(m.t("sendmode.swarm")));
		deepStrictEqual([c.shown.errors, c.shown.scrolls], [1, 1]);
		await c.sendWithMode("ultra");
		strictEqual(c.frames.length, 1);
		// A registered agent's conversation starts no work, and an older gateway would drop the mode: nothing is sent, no list is asked for.
		for (const over of [{ agent: "a1" }, { supported: false }]) {
			const none = composer(m, { draft: "글", commands: null, ...over });
			await none.sendWithMode("ultra");
			deepStrictEqual([none.frames, none.loads.length, none.lines.length, none.input.value], [[], 0, 1, "글"]);
		}
		const command = composer(m, { draft: "/goal 끝내기", commands: [] });
		await command.sendWithMode("ultra");
		deepStrictEqual([command.frames.map((frame) => frame.data), command.lines], [[{ text: "/goal 끝내기" }], []]);
		const images = composer(m, { images: ["a.png"] });
		await images.sendWithMode("ultra");
		await settled();
		deepStrictEqual(images.frames.map((frame) => frame.data), [{ text: "", images: ["stored-a.png"] }]);
	} },
	{ name: "S13 a shortcut pressed before the command list arrived waits for it, and sends only the same draft of the same conversation", async run(m) {
		const c = composer(m, { draft: "글", commands: null });
		const sending = c.sendWithMode("ultra");
		deepStrictEqual([c.frames.length, c.loads.length], [0, 1]);
		c.loads[0]!(BOTH);
		await sending;
		deepStrictEqual(c.frames.map((frame) => frame.data), [{ text: "글", mode: "ultra" }]);
		for (const change of [(x: typeof c) => { x.input.value = "다른 글"; }, (x: typeof c) => { x.state.current = "agent"; }]) {
			const x = composer(m, { draft: "글", commands: null });
			const waiting = x.sendWithMode("ultra");
			change(x);
			x.loads[0]!(BOTH);
			await waiting;
			deepStrictEqual([x.frames, x.lines], [[], []]);
		}
		// A list that cannot be read: said, not sent, and the next press asks again.
		const failed = composer(m, { draft: "글", commands: null });
		const first = failed.sendWithMode("ultra");
		failed.loads[0]!(null);
		await first;
		deepStrictEqual([failed.frames, failed.lines.length], [[], 1]);
		const second = failed.sendWithMode("ultra");
		failed.loads[1]!(BOTH);
		await second;
		strictEqual(failed.frames.length, 1);
	} },
	{ name: "S14 images, references and documents go out with the mode", async run(m) {
		const images = composer(m, { draft: "그림대로", images: ["a.png", "b.png"], refs: [7] });
		await images.sendWithMode("swarm");
		await settled();
		deepStrictEqual(images.frames.map((frame) => frame.data), [{ text: "그림대로", images: ["stored-a.png", "stored-b.png"], references: [7], mode: "swarm" }]);
		strictEqual(images.input.value, "");
		const refs = composer(m, { draft: "이걸 이어서", refs: [3, 4] });
		await refs.sendWithMode("ultra");
		deepStrictEqual(refs.frames.map((frame) => frame.data), [{ text: "이걸 이어서", references: [3, 4], mode: "ultra" }]);
		const documents = composer(m, { draft: "읽고 정리", documents: ["d1"], images: ["a.png"] });
		await documents.sendWithMode("ultra");
		await settled();
		const { submissionId, ...data } = documents.frames[0]!.data;
		deepStrictEqual([documents.frames.length, typeof submissionId, data], [1, "string", { text: "읽고 정리", images: ["stored-a.png"], attachments: ["d1"], mode: "ultra" }]);
		const plain = composer(m, { draft: "읽기만", documents: ["d1"] });
		plain.sendText();
		await settled();
		strictEqual(plain.frames[0]!.data.text, "읽기만");
		strictEqual("mode" in plain.frames[0]!.data, false);
	} },
	{ name: "S15 the voice countdown sends plainly, and a mode chosen meanwhile ends it", async run(m) {
		const c = composer(m, { draft: "음성 명령" });
		c.scheduleAutoSend();
		for (let i = 0; i < 3; i++) c.timers[0]!();
		deepStrictEqual(c.frames.map((frame) => frame.data), [{ text: "음성 명령" }]);
		// A mode chosen during the countdown sends once and ends it.
		const chosen = composer(m, { draft: "음성 명령" });
		chosen.scheduleAutoSend();
		await chosen.sendWithMode("ultra");
		deepStrictEqual([chosen.frames.map((frame) => frame.data), chosen.autoSend.timer, chosen.shown.cleared], [[{ text: "음성 명령", mode: "ultra" }], null, 1]);
	} },
	{ name: "S16 a typed skill command is no mode: it goes out and comes back exactly as typed", run(m) {
		const text = "/skill:ultrawork 직접 입력";
		const typed = composer(m, { draft: text });
		typed.sendText();
		deepStrictEqual(typed.frames.map((frame) => frame.data), [{ text }]);
		strictEqual(m.reference.referenceSource({ type: "message.user", seq: 4, data: { text } })?.text, text);
		strictEqual(m.lastsent.lastSentLabel(m.lastsent.nextLastSent(null, { type: "message.user", seq: 4, data: { text } })), text);
	} },
	{ name: "S17 the bubble shows the words and one tag with the button's icon, live and from history", run(m) {
		const from = m.app.indexOf('case "message.user": {');
		const end = m.app.indexOf('\n\t\tcase "message.precomment"', from);
		ok(from > 0 && end > from);
		const p = mounted(m);
		p.ultra.querySelector("svg")!.className = "bolt";
		const draw = (data: Record<string, unknown>, fromHistory: boolean) => {
			const blocks: string[] = [], risen: unknown[] = [];
			const head = new Node("div"), body = new Node("div"), row = new Node("div");
			head.className = "msg-head";
			body.append(head);
			row.append(body);
			const context: Record<string, unknown> = {
				e: { type: "message.user", conv: "main", seq: 9, data }, fromHistory, decisionCommand: () => false, messageRow: () => body, nickname: "Owner",
				sentReferences: () => [], sentReferenceBlock: () => new Node("div"), roleLabels: () => ({}), imageStrip: () => new Node("div"), sentDocumentBlock: () => new Node("div"),
				textBlock: (_: unknown, text: string) => { blocks.push(text); }, visibleOwnerText: (d: { text?: string }) => d.text ?? "", validDocument: () => true, documentSources: new Map(),
				referenceSource: () => null, markReferenceable() {}, setLastSent() {}, nextLastSent: () => null, lastSent: { rec: null }, rememberSent() {}, markRead() {},
				knownMode: m.sendmode.knownMode, sendModes: p.api, riseFrom: (...args: unknown[]) => { risen.push(args); }, els: { input: { getBoundingClientRect: () => ({ top: 640 }) } },
			};
			const doc = { createElement: (tag: string) => new Node(tag) };
			const g = globalThis as { document?: unknown }, had = Object.hasOwn(g, "document"), before = g.document;
			g.document = doc;
			try { new Function(...Object.keys(context), `switch (e.type) {\n${m.app.slice(from, end)}\n}`)(...Object.values(context)); }
			finally { if (had) g.document = before; else delete g.document; }
			return { blocks, risen: risen.length, tags: head.children.map((el) => [el.className, el.children[0]!.className, el.children[0]!.children.length, el.children[1]!.dataset.i18n, el.children[1]!.textContent]) };
		};
		const tag = ["msg-tag tag-ultra", "bolt", 1, "sendmode.tag.ultra", m.t("sendmode.tag.ultra")];
		deepStrictEqual(draw({ text: "고쳐 줘", mode: "ultra" }, false), { blocks: ["고쳐 줘"], risen: 1, tags: [tag] });
		deepStrictEqual(draw({ text: "고쳐 줘", mode: "ultra" }, true), { blocks: ["고쳐 줘"], risen: 0, tags: [tag] });
		for (const data of [{ text: "그냥 글" }, { text: "/skill:ultrawork 직접 입력" }, { text: "새 방식", mode: "later" }]) deepStrictEqual(draw(data, false), { blocks: [data.text], risen: 0, tags: [] });
	} },
	{ name: "S18 a menu, an upload, a closed send button or a conversation that starts no work blocks the modes, and an emptied draft lets a failed command list be read again", run(m) {
		const block = /^const sendModes = (mountSendModes\([\s\S]*?^\}\));$/m.exec(m.app)?.[1];
		if (!block) throw new Error("app_mount_missing");
		const slash = { el: { hidden: true }, omo: BOTH, failed: true }, documents = { visible: false }, attach = { busy: false }, send = { disabled: false };
		const input = { value: "글" }, state = { current: "agent", works: true }, calls: string[] = [];
		const context: Record<string, unknown> = {
			slash, documents, attach, state, startsWorks: () => state.works, els: { input }, bends: false, navigator: { platform: "MacIntel" }, $: (id: string) => id === "send" ? send : { id },
			loadSlashCommands: () => { calls.push("load"); }, sendWithMode: (mode: string) => { calls.push(mode); }, mountSendModes: (_: unknown, page: SendMode.SendModePage) => page,
		};
		const page = new Function(...Object.keys(context), `return ${block};`)(...Object.values(context)) as SendMode.SendModePage;
		deepStrictEqual([page.conv(), page.draft(), page.commands(), page.blocked(), page.lens, page.mac], ["agent", "글", BOTH, false, null, true]);
		for (const [part, key, value] of [[slash.el, "hidden", false], [documents, "visible", true], [attach, "busy", true], [send, "disabled", true], [state, "works", false]] as const) {
			const holder = part as unknown as Record<string, boolean>, before = holder[key]!;
			holder[key] = value;
			strictEqual(page.blocked(), true, key);
			holder[key] = before;
		}
		page.load();
		page.send("swarm");
		page.emptied();
		deepStrictEqual([calls, slash.failed], [["load", "swarm"], false]);
	} },
	{ name: "S29 only the icons show, as circles, where the chat has no side column beside it and is wider than a phone's; the group says so and takes it back", run(m) {
		const p = mounted(m, { draft: "글" });
		const shapes = [false, true, false].map((round) => { p.draw({ round }); return p.group.classes.has("round"); });
		deepStrictEqual(shapes, [false, true, false]);
		// The page's own answer: with the side column the names have room over it, and a phone has a row of its own for them.
		const line = /^\tround: (.*),$/m.exec(m.app)?.[1];
		if (!line) throw new Error("app_round_missing");
		const round = (beside: boolean, width: number) => (new Function("pages", "PHONE", "matchMedia", `return (${line})();`) as (...args: unknown[]) => boolean)(
			{ beside }, 640, (query: string) => ({ matches: width <= Number(/^\(max-width: (\d+)px\)$/.exec(query)?.[1]) }));
		deepStrictEqual([round(true, 1440), round(true, 640), round(false, 1023), round(false, 641), round(false, 640), round(false, 390)], [false, false, true, true, false, false]);
	} },
	{ name: "S19 each pill carries its own water: the same shapes in the mode's own colours, built once however often the page draws", run(m) {
		const p = mounted(m, { draft: "글" });
		const count = layers(p.ultra).length;
		ok(count > 0);
		for (const draft of ["글자", "", "새 글"]) p.draw({ draft });
		const ultra = layers(p.ultra), swarm = layers(p.swarm);
		deepStrictEqual([ultra.length, swarm.length], [count, count]);
		for (const [i, layer] of ultra.entries()) {
			ok(layer.line.length > 0);
			strictEqual(layer.line, swarm[i]!.line);
		}
		// Ultra's water is violet and Swarm's red: every colour of the one has more blue than red, of the other more red than blue.
		const tint = (water: typeof ultra) => water.flatMap((layer) => layer.colours.map(([red, , blue]) => Math.sign(blue! - red!)));
		deepStrictEqual([tint(ultra), tint(swarm)], [ultra.flatMap(() => [1, 1]), swarm.flatMap(() => [-1, -1])]);
	} },
	{ name: "S20 a wave picture repeats without a seam, and its layer slides by exactly one picture", run(m) {
		for (const layer of water(mounted(m)).flat()) {
			const { width, height } = layer;
			ok(width > 0 && height > 0);
			// A real surface: it crosses the whole picture from left to right, point after point.
			ok(layer.across.length > 2 && layer.across.every((x, i) => i === 0 || x > layer.across[i - 1]!), layer.line.slice(0, 40));
			// The surface ends one picture further at the height it starts at, stays inside the picture, and is closed down to its bottom.
			deepStrictEqual([layer.start, layer.end], [[0, layer.start[1]], [width, layer.start[1]]]);
			ok(layer.heights.every((y) => y > 0 && y < height));
			deepStrictEqual([layer.box, layer.floor], [`0 0 ${width} ${height}`, String(height)]);
			// The stylesheet repeats the picture at this size and slides the layer by this width.
			deepStrictEqual([layer.props.get("--period"), layer.props.get("--depth")], [`${width}px`, `${height}px`]);
		}
	} },
	{ name: "S21 every step of the ring and of each wave layer lasts whole steps of one clock, so all pictures move in the same frames", run(m) {
		const sheet = cssRules(glassBlock(m.css));
		/** The parts of a keyframes' run between neighbouring stops, as shares of the whole; each part takes the steps anew. */
		const stretches = (name: string): number[] => {
			const named: Record<string, number> = { from: 0, to: 100 };
			const stops = sheet.filter((rule) => rule.at === `@keyframes ${name}`).flatMap((rule) => rule.selector.split(",").map((stop) => named[stop.trim()] ?? Number.parseFloat(stop)));
			const sorted = [...new Set([0, ...stops, 100])].sort((a, b) => a - b);
			return sorted.slice(1).map((stop, i) => (stop - sorted[i]!) / 100);
		};
		const tick = clockTick(sheet);
		for (const layer of water(mounted(m)).flat()) {
			/** A word of the rule: a value of its own, or the custom property the layer answers. */
			const said = (word: string) => layer.props.get(/^var\((--[\w-]+)\)$/.exec(word)?.[1] ?? "") ?? word;
			const moved = motions(sheet, " .w");
			ok(moved.length > 0);
			for (const motion of moved) for (const share of stretches(motion.name)) {
				const ticks = seconds(said(motion.length)) * share / Number(said(motion.steps)) / tick;
				ok(ticks > 0.5 && Math.abs(ticks - Math.round(ticks)) < 1e-9, `${motion.name}: a step lasts ${ticks} steps of the clock`);
			}
		}
	} },
	{ name: "S22 the wave layers and the group answer exactly what the stylesheet reads from them, and the stylesheet styles every class a layer carries", run(m) {
		// The two moves of the water stand in logo.css, before the block.
		const moves = [...m.css.matchAll(/@keyframes send-wave-.*/g)].map(String);
		strictEqual(moves.length, 2);
		const block = [glassBlock(m.css), ...moves].join("\n");
		const given = new Set([...m.css.matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)].map((found) => found[1]!));
		// What the block reads without a fallback and no rule of the stylesheet sets: the page's code must set it.
		const asked = [...new Set([...block.matchAll(/var\((--[\w-]+)\)/g)].map((found) => found[1]!))].filter((name) => !given.has(name));
		ok(asked.length > 0);
		const p = mounted(m, { draft: "글" });
		p.draw();
		const group = [...p.group.style.props.keys()];
		ok(group.length > 0);
		for (const pill of [p.ultra, p.swarm]) for (const layer of layers(pill)) {
			const carried = [...layer.props.keys(), ...pill.style.props.keys(), ...group];
			deepStrictEqual(asked.filter((name) => !carried.includes(name)), []);
			// Nothing is set that no rule reads.
			deepStrictEqual(carried.filter((name) => !new RegExp(`var\\(${name}[,)]`).test(block)), []);
			for (const name of layer.classes) ok(new RegExp(`\\.${name}(?![\\w-])`).test(block), name);
		}
	} },
	{ name: "S23 neighbouring layers slide opposite ways, and only the front layer waits for the pointer", run(m) {
		for (const pill of water(mounted(m))) {
			ok(pill.length > 1);
			const flows = pill.map((layer) => layer.props.get("--flow"));
			for (const [i, flow] of flows.entries()) {
				ok(flow === "normal" || flow === "reverse", String(flow));
				if (i > 0) notStrictEqual(flow, flows[i - 1]);
			}
			deepStrictEqual(pill.map((layer) => [layer.classes.includes("w"), layer.classes.includes("surge")]), pill.map((_, i) => [true, i === pill.length - 1]));
		}
	} },
	{ name: "S24 a covered page stops the pills for as long as it is covered, also when it was covered before they were mounted; their water keeps the page's clock", async run(m) {
		const p = mounted(m, { draft: "글" });
		const stopped = (x: typeof p) => x.group.classes.has("away");
		const seen = [stopped(p)];
		for (const hidden of [true, false, true]) {
			p.doc.cover(hidden);
			seen.push(stopped(p));
		}
		// Drawing again changes nothing about it: only the page's cover does.
		p.draw({ draft: "" });
		p.draw({ draft: "글" });
		seen.push(stopped(p));
		deepStrictEqual(seen, [false, true, false, true, true]);
		// A page opened in a tab that is not in front: stopped from the start, moving once it is seen.
		const behind = mounted(m, {}, true);
		strictEqual(stopped(behind), true);
		const from = { startTime: 1010 };
		behind.group.waterFrom.push(from);
		behind.doc.cover(false);
		await Promise.resolve();
		deepStrictEqual([stopped(behind), from.startTime], [false, 1000]);
	} },
	{ name: "S25 only a Chromium browser gets the bent rim; one that names other brands or none keeps the plain blur", run(m) {
		const bends = (brands?: string[]) => m.sendmode.bendsBackdrop(brands ? { userAgentData: { brands: brands.map((brand) => ({ brand })) } } : {});
		deepStrictEqual([bends(["Chromium"]), bends(["Not A;Brand", "Chromium", "Google Chrome"]), bends(["Not A;Brand"]), bends([]), bends()], [true, true, false, false, false]);
	} },
	{ name: "S26 the two ring pictures follow the pill's width and its corner: each is a band along the whole rim that stretches with the pill", run(m) {
		const p = mounted(m, { draft: "글" });
		/** The ring pictures on the group, read back: every custom property but the width itself. */
		const rings = () => [...p.group.style.props].filter(([name]) => name !== "--w").map(([, value]) => {
			const svg = decodeURIComponent(/^url\("data:image\/svg\+xml,(.*)"\)$/.exec(value)?.[1] ?? "");
			const number = (pattern: RegExp) => Number(pattern.exec(svg)?.[1]);
			return {
				svg, box: /viewBox="([^"]*)"/.exec(svg)?.[1], fit: /preserveAspectRatio="([^"]*)"/.exec(svg)?.[1], band: number(/stroke-width="([\d.]+)"/),
				inset: [number(/<rect x="([\d.]+)"/), number(/<rect [^>]*?\by="([\d.]+)"/)], size: [number(/<rect [^>]*?\bwidth="([\d.]+)"/), number(/<rect [^>]*?\bheight="([\d.]+)"/)], corner: number(/ rx="([\d.]+)"/),
			};
		});
		// The approved shape: corners of 12, and a circle where only the icon has room (S29).
		for (const [commands, round, width, corner] of [[BOTH, false, 184, 12], [[SWARM], false, 164, 12], [BOTH, true, 46, 23]] as const) {
			p.draw({ commands, round });
			const drawn = rings();
			strictEqual(drawn.length, 2);
			for (const ring of drawn) {
				ok(ring.band > 0);
				// The band lies inside the rim on every side, and the picture has the pill's size and takes any width the pill has while it opens.
				deepStrictEqual([ring.box, ring.fit, ring.inset, ring.size, ring.corner], [`0 0 ${width} 46`, "none", [ring.band / 2, ring.band / 2], [width - ring.band, 46 - ring.band], corner - ring.band / 2]);
			}
			notStrictEqual(drawn[0]!.svg, drawn[1]!.svg);
		}
	} },
	{ name: "S27 the two pills open at different places of their water: whole steps of the clock, and every slide and bob at least a quarter of its round apart", run(m) {
		const sheet = cssRules(glassBlock(m.css)), tick = clockTick(sheet);
		// Each motion of a wave layer starts as the pill says, and the ring where it always did.
		deepStrictEqual(motions(sheet, " .w").map((motion) => motion.rest.filter((word) => word === "var(--start)").length), [1, 1]);
		ok(!motions(sheet, " .turn")[0]!.rest.some((word) => word.includes("--start")));
		const p = mounted(m);
		/** The rounds of all layers in steps of the clock: each slide and each bob. */
		const rounds = water(p).flat().flatMap((layer) => ["--slide", "--bob"].map((name) => Math.round(seconds(layer.props.get(name)!) / tick)));
		/** The smallest distance between two pills that are `lead` steps apart, as a share of the round it is found in. */
		const nearest = (lead: number) => Math.min(...rounds.map((round) => Math.min(lead % round, round - lead % round) / round));
		/** How many steps of its water each pill has behind it when the group opens with these random numbers. */
		const opened = (...numbers: number[]): number[] => {
			const group = mounted(m, { draft: "글" }, false, says(...numbers));
			group.draw();
			return [group.ultra, group.swarm].map((pill) => {
				const steps = (0 - seconds(pill.style.getPropertyValue("--start"))) / tick;
				// A whole number, so all pictures still change in the same frames; none below 0, so no water waits before it moves.
				ok(steps > -0.5 && Math.abs(steps - Math.round(steps)) < 1e-6, `a pill starts ${steps} steps in`);
				return Math.round(steps);
			});
		};
		const leads = [0, 0.37, 0.61, LAST].flatMap((first) => [0, 0.37, 0.61, LAST].map((second) => {
			const [ultra, swarm] = opened(first, second);
			return swarm! - ultra!;
		}));
		for (const lead of leads) ok(nearest(lead) >= 0.25, `${lead} steps apart`);
		// All the room is used: one step less or one step more would bring two motions nearer than that.
		deepStrictEqual([nearest(Math.min(...leads) - 1) < 0.25, nearest(Math.max(...leads) + 1) < 0.25, new Set(leads).size], [true, true, 4]);
		// The first pill opens anywhere in a minute of its water.
		deepStrictEqual([opened(0, 0)[0], opened(LAST, 0)[0]], [0, Math.round(60 / tick) - 1]);
	} },
	{ name: "S28 each opening draws new starts, and nothing that happens while the pills stand moves their water", run(m) {
		const p = mounted(m, {}, false, says(0, 0, 0.5, 0.5, 0.25, 0.75));
		const starts = (change: Partial<Page>) => {
			p.draw(change);
			return [p.ultra, p.swarm].map((pill) => pill.style.getPropertyValue("--start"));
		};
		const first = starts({ draft: "글" });
		for (const change of [{ draft: "글을 더" }, { commands: [ULTRA] }, { commands: BOTH }]) deepStrictEqual(starts(change), first);
		// The way back behind the send button keeps them too; the next opening does not.
		deepStrictEqual(starts({ draft: "" }), first);
		const second = starts({ draft: "새 글" });
		starts({ blocked: true });
		const third = starts({ blocked: false });
		strictEqual(new Set([...first, ...second, ...third]).size, 6);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/sendmode.js", anchor: "export function withMode(" },
	{ file: "web/sendmode.js", anchor: "export function knownMode(" },
	{ file: "web/sendmode.js", anchor: "export function takesMode(" },
	{ file: "web/sendmode.js", anchor: "export function offersMode(" },
	{ file: "web/sendmode.js", anchor: "export function enterMode(" },
	{ file: "web/sendmode.js", anchor: "export function bendsBackdrop(" },
	{ file: "web/sendmode.js", anchor: "export function ringMask(" },
	{ file: "web/sendmode.js", anchor: "export function mountSendModes(" },
	{ file: "web/sendwaves.js", anchor: "const WAVES = [", lines: 17 },
	{ file: "web/sendwaves.js", anchor: "function picture(" },
	{ file: "web/sendwaves.js", anchor: "function layer(" },
	{ file: "web/sendwaves.js", anchor: "const FIRST_SPAN = ", lines: 3 },
	{ file: "web/sendwaves.js", anchor: "export function mountWaves(" },
	{ file: "web/app.js", anchor: "function startsWorks(" },
	{ file: "web/app.js", anchor: "async function sendWithMode(" },
	{ file: "web/app.js", anchor: "function endComposition(" },
	{ file: "web/app.js", anchor: "blocked: () => !startsWorks() || !slash.el.hidden", lines: 4 },
	{ file: "web/app.js", anchor: "if (attach.interceptSend?.(mode)) return;", lines: 3 },
	{ file: "web/app.js", anchor: "const data = withMode(s.mode, inputData(", lines: 1 },
	{ file: "web/app.js", anchor: "if (ev.key === \"Escape\") { cancelAutoSend(\"Esc\"); sendModes.dismiss(); }", lines: 7 },
	{ file: "web/app.js", anchor: "const mode = knownMode(e.data.mode);", lines: 1 },
	// The row of a stored message. The row of a text that waits for the gateway has the same line one tab in, and comes first in the file (bug 872).
	{ file: "web/app.js", anchor: "\t\t\tif (mode) body.querySelector(\".msg-head\").append(sendModes.tag(mode));", lines: 1 },
	{ file: "web/app.js", anchor: "if (mode && !fromHistory) riseFrom(", lines: 1 },
	{ file: "web/app.js", anchor: "if (!send({ type: \"input.text\", conv, data: withMode(mode, inputData(", lines: 1 },
	{ file: "web/app.js", anchor: "data: withMode(mode, plan.data)", lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	// A mode swapped for the other one.
	{ name: "mode-swap", pattern: /"(?:ultra|swarm)"/g, replace: (match) => match === '"ultra"' ? '"swarm"' : '"ultra"' },
	// A whole-line call or assignment is removed.
	{ name: "statement-drop", pattern: /^\s*(?:[\w.]+ = .*|(?:await )?[\w.]+\(.*\)|if \([^{}]*\) [\w.]+\(.*\));$/g, replace: () => "" },
	// The mode is lost on its way into the text.
	{ name: "mode-drop", pattern: /withMode\((?:s\.)?mode, /g, replace: () => "withMode(null, " },
	// The room for the starts of the water is one step wider.
	{ name: "start-shift", pattern: /(?<=^const (?:FIRST|LEAD)\w* = )\d+/g, replace: (match) => String(Number(match) + 1) },
	// A start is no whole step, waits instead of being under way, or leaves the other pill out of account.
	{ name: "start-rule", pattern: /Math\.floor(?=\(random)|-(?=starts\[)|first \+ /g, replace: () => "" },
];
