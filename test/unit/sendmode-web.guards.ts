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
// Work cabd5bf9: each opening starts the water of the two buttons at different places. The cases hand the random numbers in.
// Work 8f3d9769: the radial skill buttons. A press on the send button opens the ring; the cases press, type and look as a user does.

export interface Modules extends Omit<SlashModules, "sendmode"> {
	readonly sendmode: typeof SendMode;
	readonly reference: typeof Reference;
	readonly lastsent: typeof LastSent;
	/** The shipped stylesheets: the page's tokens, the buttons, and the water they share with the logo (web/theme.css, web/style.css, web/logo.css). */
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
		css: ["web/theme.css", "web/logo.css", "web/style.css"].map((file) => readFileSync(join(root, file), "utf8")).join("\n"),
	};
};

type Mode = SendMode.SendMode;
type Command = { name: string; source: string };
const ULTRA: Command = { name: "skill:ultrawork", source: "skill" };
const SWARM: Command = { name: "skill:mass-ulw", source: "skill" };
const BOTH: readonly Command[] = [{ name: "goal", source: "extension" }, ULTRA, SWARM];

/** A fake element with the few layout and class members the ring uses. */
class Node extends FakeElement {
	offsetTop = 0;
	offsetHeight = 0;
	readonly classes = new Set<string>();
	readonly classList = {
		add: (name: string): void => { this.classes.add(name); },
		remove: (name: string): void => { this.classes.delete(name); },
		toggle: (name: string, on: boolean): void => { if (on) this.classes.add(name); else this.classes.delete(name); },
		contains: (name: string): boolean => this.classes.has(name),
	};
	/** Where the water inside the element started, in ms on the page's timeline. */
	readonly waterFrom: { startTime: number | null }[] = [];
	getAnimations() { return this.waterFrom.map((from) => ({ get startTime() { return from.startTime; }, set startTime(at) { from.startTime = at; }, ready: Promise.resolve(), effect: { getComputedTiming: () => ({ iterations: Number.POSITIVE_INFINITY }) } })); }
	/** The page the element stands in, which knows where the focus is. */
	ownerDocument: Doc | null = null;
	override readonly style = {
		props: new Map<string, string>(),
		setProperty(name: string, value: string): void { this.props.set(name, value); },
		getPropertyValue(name: string): string { return this.props.get(name) ?? ""; },
		removeProperty(name: string): void { this.props.delete(name); },
	};
	override focus(): void { this.ownerDocument!.activeElement = this; }
	override getBoundingClientRect() { return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height }; }
	cloneNode(deep = false): Node {
		const copy = new Node(this.tagName);
		copy.className = this.className;
		if (deep) copy.append(...this.children.map((child) => (child as Node).cloneNode(true)));
		return copy;
	}
	querySelector(selector: string): Node | null { return (this.querySelectorAll(selector)[0] as Node | undefined) ?? null; }
}

type Heard = (event: Record<string, unknown>) => void;
/** Listeners by the event they wait for, as a document or a viewport keeps them. */
class Listeners {
	private readonly heard = new Map<string, Set<Heard>>();
	addEventListener(type: string, fn: Heard): void { this.heard.set(type, (this.heard.get(type) ?? new Set()).add(fn)); }
	removeEventListener(type: string, fn: Heard): void { this.heard.get(type)?.delete(fn); }
	tell(type: string, event: Record<string, unknown> = {}): void { for (const fn of [...this.heard.get(type) ?? []]) fn(event); }
}

/** The page of the ring: it makes the wave layers, says whether it is covered, holds the focus and takes the keys. */
class Doc extends Listeners {
	hidden = false;
	activeElement: Node | null = null;
	/** What is on the screen of the page; the keyboard of a phone moves its upper edge down. */
	readonly screen = Object.assign(new Listeners(), { offsetTop: 0 });
	readonly defaultView = { visualViewport: this.screen };
	createElement(tag: string): Node { return new Node(tag); }
	/** Covers or uncovers the page, as another tab or a window in front of it does. */
	cover(hidden: boolean): void {
		this.hidden = hidden;
		this.tell("visibilitychange");
	}
	/** Presses a key: whether the ring kept it from the rest of the page. */
	press(key: string, extra: { readonly shiftKey?: boolean; readonly repeat?: boolean } = {}): boolean {
		let prevented = false, stopped = false;
		this.tell("keydown", { key, shiftKey: false, repeat: false, ...extra, preventDefault: () => { prevented = true; }, stopPropagation: () => { stopped = true; } });
		strictEqual(prevented, stopped, `${key} is taken as a whole or not at all`);
		return prevented;
	}
}

function button(mode: Mode): Node {
	const el = new Node("button"), face = new Node("span"), svg = new Node("svg"), mat = new Node("span"), waves = new Node("b");
	el.className = `send-mode ${mode}`;
	el.dataset.mode = mode;
	el.attrs.set("data-mode", mode);
	face.className = "send-face";
	mat.className = "mat";
	waves.className = "waves";
	mat.append(waves);
	svg.append(new Node("path"));
	face.append(mat, svg, new Node("b"));
	el.append(face);
	return el;
}

/** What a button's wave layers hand the stylesheet: classes and custom properties, and each picture read back from its data URI. */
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
			width: number(/<svg[^>]* width=["']([\d.]+)/), height: number(/<svg[^>]* height=["']([\d.]+)/), box: /viewBox=["']([^"']*)/.exec(svg)?.[1], fit: /preserveAspectRatio=["']([^"']*)/.exec(svg)?.[1],
			start: points.slice(0, 2), end: points.slice(-2), across: points.filter((_, i) => i % 2 === 0), heights: points.filter((_, i) => i % 2 === 1), floor: /V([\d.]+)H0Z$/.exec(path)?.[1],
			colours: [...svg.matchAll(/stop-color=["']rgb\((\d+),(\d+),(\d+)\)/g)].map((stop) => stop.slice(1).map(Number)),
		};
	});
}

/** The wave layers of the two buttons, button by button; one without water fails the case that asks for them. */
function water(p: { readonly ultra: Node; readonly swarm: Node }) {
	const both = [layers(p.ultra), layers(p.swarm)];
	for (const one of both) ok(one.length > 0, "a button has no wave layer");
	return both;
}

/** A rule of a stylesheet: its selector, its declarations, and the at-rule around it ("" at the top level). */
export interface CssRule { readonly at: string; readonly selector: string; readonly body: string }

/** The block of the radial skill buttons in the stylesheet: from its opening comment to the empty line after its last rule. */
export function glassBlock(css: string): string {
	const start = css.indexOf("/* The radial skill buttons (web/sendmode.js");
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

interface Page { conv: string; draft: string; commands: readonly Command[] | null; works: boolean; blocked: boolean; loads: number; emptied: number; sent: (Mode | null)[]; mac: boolean }
/** The ring mounted over a fake group, with the page state a case changes. */
function mounted(m: Modules, over: Partial<Page> = {}, covered = false, random?: () => number) {
	const page: Page = { conv: "main", draft: "", commands: BOTH, works: true, blocked: false, loads: 0, emptied: 0, sent: [], mac: true, ...over };
	const group = new Node("div"), send = new Node("button"), stop = new Node("button"), input = new Node("textarea"), outside = new Node("i"), doc = new Doc();
	const messages = new Node("div"), nav = new Node("div");
	const plain = new Node("button"), ultra = button("ultra"), swarm = button("swarm");
	plain.className = "send-mode plain";
	stop.hidden = true;
	doc.hidden = covered;
	// High above the middle of the send button: a window of the usual height.
	send.rect = { left: 946, top: 836, width: 34, height: 30 };
	swarm.rect = { left: 907, top: 700, width: 60, height: 60 };
	nav.rect = { left: 970, top: 674, width: 34, height: 74 };
	nav.offsetParent = messages;
	group.append(outside, plain, swarm, ultra);
	for (const el of [group, send, stop, input, outside, plain, swarm, ultra, messages, nav]) el.ownerDocument = doc;
	const names = new Map<Node | null, string>([[send, "send"], [stop, "stop"], [input, "input"], [plain, "plain"], [swarm, "swarm"], [ultra, "ultra"], [null, "page"]]);
	const api = m.sendmode.mountSendModes(group as unknown as HTMLElement, {
		conv: () => page.conv, draft: () => page.draft, commands: () => page.commands, works: () => page.works, blocked: () => page.blocked,
		load: () => { page.loads += 1; }, emptied: () => { page.emptied += 1; }, send: (mode) => { page.sent.push(mode); },
		input: input as unknown as HTMLElement, sendButton: send as unknown as HTMLElement, stopButton: stop as unknown as HTMLElement, outside: outside as unknown as HTMLElement, nav: nav as unknown as HTMLElement, lens: null, mac: page.mac,
	}, random);
	/** Changes the page and draws again; whether the send button says that a press opens a menu. */
	const draw = (change: Partial<Page> = {}): boolean => {
		Object.assign(page, change);
		api.render();
		return send.getAttribute("aria-haspopup") === "menu";
	};
	/** The buttons on show, or none while the ring is closed. */
	const shown = (): string[] => group.classes.has("open") ? [plain, swarm, ultra].filter((el) => !el.hidden).map((el) => names.get(el)!) : [];
	/** Presses the pointer on an element: whether the text field keeps the focus. */
	const keeps = (el: Node): boolean => { let kept = false; el.dispatchEvent({ type: "pointerdown", preventDefault: () => { kept = true; } }); return kept; };
	const click = (el: Node): void => { el.dispatchEvent({ type: "click" }); };
	return { page, group, send, stop, input, outside, messages, nav, plain, ultra, swarm, api, draw, shown, keeps, click, doc, focus: () => names.get(doc.activeElement)! };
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
	/** Whether the send button counts, and what it said each time the ring was drawn. */
	const counts = { on: false, drawn: [] as boolean[] };
	const attach: Record<string, unknown> = { items, busy: false };
	const sendButton = { textContent: "", setAttribute() {}, classList: { add: () => { counts.on = true; }, remove: () => { counts.on = false; } } };
	const context: Record<string, unknown> = {
		state, refs, attach, slash, els: { input }, autoSend, AUTO_SEND_SECONDS: 3, sendButton,
		withMode: m.sendmode.withMode, currentConversation: () => ({ id: state.current, agentId: over.agent }), takesMode: m.sendmode.takesMode, offersMode: m.sendmode.offersMode,
		planSend: m.reference.planSend, inputData: m.reference.inputData, referenceSeqs: m.reference.referenceSeqs, clearReferences: m.reference.clearReferences,
		parseOptionCommand: () => null, applyOptionCommand: () => {}, t: m.t, URL: { revokeObjectURL() {} },
		renderReferences() {}, renderTray() {}, scrollToBottom: () => { shown.scrolls += 1; }, sendModes: { render: () => { counts.drawn.push(counts.on); } }, crypto,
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
	return { ...app, frames, lines, shown, loads, input, focus, state, refs, slash, draft, timers, autoSend, counts, sendButton };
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
	{ name: "S02 typing shows nothing: a press on the send button opens the ring while the draft holds words, and sends nothing by it; an empty draft, a command or a page that is busy goes the plain way", run(m) {
		const p = mounted(m);
		deepStrictEqual([p.draw(), p.draw({ draft: "  \n" }), p.page.loads, p.api.press(), p.shown()], [false, false, 0, false, []]);
		deepStrictEqual([p.draw({ draft: "안" }), p.shown()], [true, []]);
		deepStrictEqual([p.api.press(), p.shown(), p.page.sent, p.send.getAttribute("aria-expanded")], [true, ["plain", "swarm", "ultra"], [], "true"]);
		// The send button is pressed once more where the ring does not cover it, as a screen reader does: that is the plain send.
		strictEqual(p.api.press(), false);
		for (const over of [{ draft: "/" }, { draft: "/goal x" }, { draft: "  /skill:ultrawork go" }, { draft: "글", blocked: true }]) {
			const plain = mounted(m, over);
			deepStrictEqual([plain.draw(), plain.api.press(), plain.shown()], [false, false, []], JSON.stringify(over));
		}
		strictEqual(mounted(m, { draft: "a / b" }).api.press(), true);
	} },
	{ name: "S03 only a mode whose skill the conversation lists is offered, and the list is asked for with the first words", run(m) {
		const p = mounted(m, { commands: null, draft: "글" });
		deepStrictEqual([p.draw(), p.page.loads, p.api.press()], [false, 1, false]);
		for (const [commands, names] of [[[ULTRA], ["plain", "ultra"]], [[SWARM], ["plain", "swarm"]], [BOTH, ["plain", "swarm", "ultra"]]] as const) {
			deepStrictEqual([p.draw({ commands }), p.api.press(), p.shown()], [true, true, names]);
			p.api.close();
		}
		for (const commands of [[], [{ name: "skill:ultrawork", source: "prompt" }, { name: "skill:mass-ulw-x", source: "skill" }]]) deepStrictEqual([p.draw({ commands }), p.api.press()], [false, false]);
	} },
	{ name: "S04 Escape and a press outside only close the ring, and it closes by itself when the draft or the page takes the choice away; typing on leaves it open", run(m) {
		const p = mounted(m, { draft: "글" });
		p.api.press();
		deepStrictEqual([p.doc.press("Escape"), p.shown(), p.page.sent, p.send.getAttribute("aria-expanded")], [true, [], [], "false"]);
		// Closed, it leaves the key to the page.
		strictEqual(p.doc.press("Escape"), false);
		p.api.press();
		deepStrictEqual([p.keeps(p.group), p.shown().length], [true, 3]);
		p.click(p.outside);
		deepStrictEqual([p.shown(), p.page.sent], [[], []]);
		for (const change of [{ draft: "" }, { draft: "/goal" }, { conv: "agent" }, { blocked: true }, { commands: null }]) {
			const q = mounted(m, { draft: "글" });
			q.api.press();
			q.draw({ draft: "글을 더 씀" });
			strictEqual(q.shown().length, 3);
			q.draw(change);
			deepStrictEqual([q.shown(), q.page.sent, q.page.emptied], [[], [], change.draft === "" ? 1 : 0], JSON.stringify(change));
		}
	} },
	{ name: "S05 a button of the ring sends its own way once and closes it, no press takes the focus from the text, and each tip names the shortcut of the platform and what the button does", run(m) {
		for (const [name, mode] of [["plain", null], ["swarm", "swarm"], ["ultra", "ultra"]] as const) {
			const one = mounted(m, { draft: "글" });
			one.input.focus();
			one.api.press();
			for (let i = 0; i < 2; i++) one.click(one[name]);
			deepStrictEqual([one.page.sent, one.shown(), one.focus()], [[mode], [], "input"], name);
		}
		const p = mounted(m);
		// Where a press opens nothing the send button works as any button does; the stop button only gives way to the ring.
		deepStrictEqual([p.keeps(p.send), p.keeps(p.stop)], [false, false]);
		p.draw({ draft: "글" });
		deepStrictEqual([p.keeps(p.send), p.keeps(p.stop)], [true, false]);
		p.api.press();
		strictEqual(p.keeps(p.stop), true);
		// The highlight follows the pointer inside the button and leaves with it.
		p.ultra.rect = { left: 100, top: 40, width: 60, height: 60 };
		const light = () => ["--mx", "--my"].map((name) => p.ultra.style.getPropertyValue(name));
		p.ultra.dispatchEvent({ type: "pointermove", clientX: 130, clientY: 50 });
		deepStrictEqual(light(), ["30px", "10px"]);
		p.ultra.dispatchEvent({ type: "pointerleave" });
		deepStrictEqual(light(), ["", ""]);
		const tips = (one: typeof p) => [one.plain, one.swarm, one.ultra].map((el) => el.getAttribute("data-tip")!.split("\n"));
		const names = ["plain", "swarm", "ultra"], other = mounted(m, { draft: "글", mac: false });
		other.api.press();
		deepStrictEqual(tips(p), names.map((name, i) => [`${m.t(`sendmode.${name}`)}  ${["↵", "⌥↵", "⌘↵"][i]}`, m.t(`sendmode.${name}.tip`)]));
		deepStrictEqual(tips(other).map(([first]) => first!.split("  ")[1]), ["↵", "Alt ↵", "Ctrl ↵"]);
	} },
	{ name: "S06 opened from the keyboard the ring takes the focus: the arrows walk along it, Tab goes round it and the stop button, Escape gives the focus back, and a held Enter presses nothing", run(m) {
		const p = mounted(m, { draft: "글" });
		p.send.focus();
		p.api.press();
		strictEqual(p.focus(), "plain");
		const walk = (key: string, shiftKey = false) => { strictEqual(p.doc.press(key, { shiftKey }), true); return p.focus(); };
		deepStrictEqual(["ArrowUp", "ArrowLeft", "ArrowUp", "ArrowDown", "ArrowRight", "ArrowDown"].map((key) => walk(key)), ["swarm", "ultra", "ultra", "swarm", "plain", "plain"]);
		deepStrictEqual([walk("Tab"), walk("Tab"), walk("Tab"), walk("Tab", true)], ["swarm", "ultra", "plain", "ultra"]);
		p.stop.hidden = false;
		deepStrictEqual([walk("Tab"), walk("Tab"), walk("Tab", true)], ["stop", "plain", "stop"]);
		p.doc.press("Escape");
		deepStrictEqual([p.shown(), p.focus()], [[], "send"]);
		p.api.press();
		deepStrictEqual([p.doc.press("Enter", { repeat: true }), p.doc.press("Enter"), p.doc.press("a")], [true, false, false]);
		p.click(p.swarm);
		deepStrictEqual([p.page.sent, p.focus()], [["swarm"], "input"]);
		// Opened with the pointer the text keeps the focus and its own keys; Tab enters the ring at either end.
		for (const [shift, first] of [[false, "plain"], [true, "ultra"]] as const) {
			const q = mounted(m, { draft: "글" });
			q.input.focus();
			q.api.press();
			deepStrictEqual([q.focus(), q.doc.press("ArrowUp"), q.doc.press("Enter", { repeat: true }), q.focus()], ["input", false, false, "input"]);
			q.doc.press("Tab", { shiftKey: shift });
			strictEqual(q.focus(), first);
		}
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
	{ name: "S10 the page looks at the send button again after every way the draft changes, and Escape in the text stops the voice countdown alone", run(m) {
		const r = composerRig(m);
		const after = (act: () => void): string | undefined => { r.buttons.length = 0; act(); return r.buttons.at(-1); };
		strictEqual(after(() => r.insert("글")), "render");
		strictEqual(after(() => { r.compositionStart(); r.composing("글자"); }), "render");
		strictEqual(after(() => r.compositionEnd()), "render");
		strictEqual(after(() => r.blur()), "render");
		strictEqual(after(() => r.input.dispatchEvent({ type: "focus" })), "render");
		strictEqual(after(() => r.keydown("Escape")), undefined);
		const cancels = (key: string): number => { const before = r.counts.autoSendCancels; r.keydown(key); return r.counts.autoSendCancels - before; };
		deepStrictEqual(["Shift", "ArrowLeft", "Escape"].map(cancels), [0, 0, 1]);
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
		// The ring hears that the button counts, and that it counts no more: a press sends at once meanwhile (S18).
		strictEqual(c.counts.drawn.at(-1), true);
		// The button shows the seconds that are left while it counts, and its arrow alone again after the send.
		const shown = [c.sendButton.textContent];
		for (let i = 0; i < 3; i++) {
			c.timers[0]!();
			shown.push(c.sendButton.textContent);
		}
		deepStrictEqual(shown, [...[3, 2, 1].map((n) => m.t("composer.sendIn", { n })), ""]);
		deepStrictEqual([c.frames.map((frame) => frame.data), c.counts.drawn.at(-1)], [[{ text: "음성 명령" }], false]);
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
	{ name: "S18 a menu, an upload, a closed or counting send button or a conversation that starts no work keeps the ring shut, and an emptied draft lets a failed command list be read again", run(m) {
		const block = /^const sendModes = (mountSendModes\([\s\S]*?^\}\));$/m.exec(m.app)?.[1];
		if (!block) throw new Error("app_mount_missing");
		const slash = { el: { hidden: true }, omo: BOTH, failed: true }, documents = { visible: false }, attach = { busy: false };
		const send = { disabled: false, counting: false, classList: { contains: (name: string) => name === "counting" && send.counting } };
		const input = { value: "글" }, state = { current: "agent", works: true }, calls: string[] = [];
		const context: Record<string, unknown> = {
			slash, documents, attach, state, startsWorks: () => state.works, els: { input }, bends: false, navigator: { platform: "MacIntel" }, $: (id: string) => id === "send" ? send : { id },
			document: { querySelector: (selector: string) => ({ selector }) }, loadSlashCommands: () => { calls.push("load"); }, sendWithMode: (mode: string) => { calls.push(mode); }, sendText: () => { calls.push("plain"); }, mountSendModes: (_: unknown, page: SendMode.SendModePage) => page,
		};
		const page = new Function(...Object.keys(context), `return ${block};`)(...Object.values(context)) as SendMode.SendModePage;
		deepStrictEqual([page.conv(), page.draft(), page.commands(), page.blocked(), page.lens, page.mac], ["agent", "글", BOTH, false, null, true]);
		for (const [part, key, value] of [[slash.el, "hidden", false], [documents, "visible", true], [attach, "busy", true], [send, "disabled", true], [send, "counting", true], [state, "works", false]] as const) {
			const holder = part as unknown as Record<string, boolean>, before = holder[key]!;
			holder[key] = value;
			deepStrictEqual([page.blocked(), page.works()], [true, key !== "works"], key);
			holder[key] = before;
		}
		page.load();
		page.send("swarm");
		page.send(null);
		page.emptied();
		deepStrictEqual([calls, slash.failed], [["load", "swarm", "plain"], false]);
	} },
	{ name: "S31 the send button opens the ring or sends, never both, and another screen closes the ring", run(m) {
		const submit = /^els\.composer\.addEventListener\("submit", \(ev\) => \{\n([\s\S]*?)^\}\);$/m.exec(m.app)?.[1], moved = /^\tmoved: \(at\) => \{\n([\s\S]*?)^\t\},$/m.exec(m.app)?.[1];
		if (!submit || !moved) throw new Error("app_ring_wiring_missing");
		const pressed = (opens: boolean, inMenu = false) => {
			const calls: string[] = [];
			new Function("ev", "$", "document", "sendModes", "sendText", submit)({ preventDefault: () => { calls.push("kept"); } }, () => ({ contains: () => inMenu }), { activeElement: null },
				{ press: () => { calls.push("press"); return opens; } }, () => { calls.push("send"); });
			return calls;
		};
		deepStrictEqual([pressed(true), pressed(false), pressed(false, true)], [["kept", "press"], ["kept", "press", "send"], ["kept"]]);
		const told: unknown[] = [];
		const closes = (at: string) => {
			let closed = 0;
			new Function("at", "sendModes", "statusParts", "syncStatusFold", "renderWorkStatusAll", "tellLogo", moved)(at, { close: () => { closed += 1; } }, { region: { classList: { remove() {} } } }, () => {}, () => {}, (news: unknown) => { told.push(news); });
			return closed;
		};
		const screens = ["chat", "inbox", "work", "settings"];
		deepStrictEqual([screens.map(closes), told], [[0, 1, 1, 1], screens.map((page) => ({ page }))], "the logo hears of every screen");
	} },
	{ name: "S32 the ring stands straight where the window has the height, and leans under a low one so that the upper button is whole on the screen, also over the keyboard of a phone", run(m) {
		const { leanFor } = m.sendmode;
		/** How far the upper button's edge stands below the top of what is on the screen. */
		const free = (room: number) => room - Math.sin((102 + leanFor(room)) * Math.PI / 180) * 124 - 30;
		deepStrictEqual([160, 200, 851].map(leanFor), [0, 0, 0]);
		for (const room of [112, 120, 140, 159]) {
			ok(leanFor(room) > 0 && leanFor(room) < 42, `${room}: ${leanFor(room)}`);
			ok(Math.abs(free(room) - 8) < 1e-9, `${room}: ${free(room)}`);
		}
		// No lower than level with the send button.
		deepStrictEqual([100, 38, 0].map(leanFor), [42, 42, 42]);
		const p = mounted(m, { draft: "글" }), leans = () => p.group.style.getPropertyValue("--lean");
		p.api.press();
		strictEqual(leans(), "0deg");
		p.doc.screen.offsetTop = 731;
		p.doc.screen.tell("resize");
		strictEqual(leans(), `${leanFor(120)}deg`);
		p.api.close();
		p.doc.screen.offsetTop = 0;
		p.doc.screen.tell("resize");
		strictEqual(leans(), `${leanFor(120)}deg`);
	} },
	{ name: "S34 the scroll buttons step up from the upper button only where it would lie on them, by as much as that takes also while they have stepped, and are away where there is no room above", run(m) {
		const p = mounted(m, { draft: "글" });
		const seen = () => [p.nav.style.getPropertyValue("--step"), p.nav.classes.has("no-room")];
		// A wide page: they stand beside it.
		p.api.press();
		deepStrictEqual(seen(), ["0px", false]);
		p.api.close();
		// A phone: the upper button reaches 14px over them, and they end 65px below its top.
		p.messages.rect = { left: 0, top: 100, width: 390, height: 552 };
		p.swarm.rect = { left: 284, top: 575, width: 60, height: 60 };
		p.nav.offsetTop = 446;
		p.nav.offsetHeight = 94;
		p.nav.rect = { left: 330, top: 546, width: 44, height: 94 };
		p.api.press();
		deepStrictEqual(seen(), ["71px", false]);
		// A second line in the text field lifts them by itself, while they stand a step up already.
		p.nav.offsetTop = 422;
		p.nav.rect = { left: 330, top: 451, width: 44, height: 94 };
		p.draw({ draft: "글\n더" });
		deepStrictEqual(seen(), ["47px", false]);
		// Higher than the button already, and where only they or the button would touch.
		p.nav.offsetTop = 300;
		p.draw({ draft: "글\n더\n더" });
		deepStrictEqual(seen(), ["0px", false]);
		for (const [left, step] of [[344, "0px"], [343, "71px"], [240, "0px"], [241, "71px"]] as const) {
			p.nav.offsetTop = 446;
			p.nav.rect = { left, top: 546, width: 44, height: 94 };
			p.draw({ draft: `글 ${left}` });
			deepStrictEqual(seen(), [step, false], String(left));
		}
		// A low window: 40px above them are less than the step.
		p.nav.offsetTop = 40;
		p.messages.rect = { left: 0, top: 506, width: 390, height: 146 };
		p.nav.rect = { left: 330, top: 546, width: 44, height: 94 };
		p.draw({ draft: "낮은 창" });
		deepStrictEqual(seen(), ["71px", true]);
		// Beside the button they stay, also where the window is so low that they reach over the top of the messages.
		p.nav.offsetTop = -20;
		p.nav.rect = { left: 344, top: 486, width: 44, height: 94 };
		p.draw({ draft: "더 낮은 창" });
		deepStrictEqual(seen(), ["0px", false]);
	} },
	{ name: "S33 the tour holds the ring open with a draft or without one, and nothing it holds open sends, closes or takes a key; a conversation that starts no work has none", run(m) {
		for (const draft of ["", "글"]) {
			const p = mounted(m, { draft, commands: draft === "" ? null : BOTH });
			p.api.show(true);
			for (const el of [p.plain, p.swarm, p.ultra, p.outside]) p.click(el);
			p.draw();
			deepStrictEqual([p.shown(), p.page.sent, p.doc.press("Escape"), p.doc.press("Tab")], [["plain", "swarm", "ultra"], [], false, false]);
			p.api.show(false);
			deepStrictEqual([p.shown(), p.draw({ draft: "글", commands: BOTH }), p.api.press(), p.shown().length], [[], true, true, 3]);
			p.click(p.plain);
			deepStrictEqual(p.page.sent, [null]);
		}
		const none = mounted(m, { works: false });
		none.api.show(true);
		deepStrictEqual(none.shown(), []);
	} },
	{ name: "S19 each button carries its own water: the same shapes in the mode's own colours, built once however often the page draws", run(m) {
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
			// The stylesheet stretches the picture to this size, repeats it there and slides the layer by this width. A button of 60px takes it narrower and higher.
			const px = (value: number) => `${Number(value.toFixed(2))}px`;
			deepStrictEqual([layer.fit, layer.props.get("--period"), layer.props.get("--depth")], ["none", px(width * 0.8), px(height * 1.3)]);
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
	{ name: "S22 the wave layers and the ring answer exactly what the stylesheet reads from them, and the stylesheet styles every class a layer carries", run(m) {
		// The two moves of the water stand in logo.css, before the block.
		const moves = [...m.css.matchAll(/@keyframes send-wave-.*/g)].map(String);
		strictEqual(moves.length, 2);
		const block = [glassBlock(m.css), ...moves].join("\n");
		const given = new Set([...m.css.matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)].map((found) => found[1]!));
		// What the block reads without a fallback and no rule of the stylesheet sets: the page's code must set it.
		const asked = [...new Set([...block.matchAll(/var\((--[\w-]+)\)/g)].map((found) => found[1]!))].filter((name) => !given.has(name));
		ok(asked.length > 0);
		const p = mounted(m, { draft: "글" });
		p.api.press();
		const group = [...p.group.style.props.keys(), ...p.nav.style.props.keys()];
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
	{ name: "S24 a covered page stops the buttons for as long as it is covered, also when it was covered before they were mounted; their water keeps the page's clock", async run(m) {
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
	{ name: "S27 the two buttons open at different places of their water: whole steps of the clock, and every slide and bob at least a quarter of its round apart", run(m) {
		const sheet = cssRules(glassBlock(m.css)), tick = clockTick(sheet);
		// Each motion of a wave layer starts as the button says, and the rainbow where it always did.
		deepStrictEqual(motions(sheet, " .w").map((motion) => motion.rest.filter((word) => word === "var(--start)").length), [1, 1]);
		ok(!motions(sheet, " .turn")[0]!.rest.some((word) => word.includes("--start")));
		const p = mounted(m);
		/** The rounds of all layers in steps of the clock: each slide and each bob. */
		const rounds = water(p).flat().flatMap((layer) => ["--slide", "--bob"].map((name) => Math.round(seconds(layer.props.get(name)!) / tick)));
		/** The smallest distance between two buttons that are `lead` steps apart, as a share of the round it is found in. */
		const nearest = (lead: number) => Math.min(...rounds.map((round) => Math.min(lead % round, round - lead % round) / round));
		/** How many steps of its water each button has behind it when the ring opens with these random numbers. */
		const opened = (...numbers: number[]): number[] => {
			const group = mounted(m, { draft: "글" }, false, says(...numbers));
			group.api.press();
			return [group.swarm, group.ultra].map((one) => {
				const steps = (0 - seconds(one.style.getPropertyValue("--start"))) / tick;
				// A whole number, so all pictures still change in the same frames; none below 0, so no water waits before it moves.
				ok(steps > -0.5 && Math.abs(steps - Math.round(steps)) < 1e-6, `a button starts ${steps} steps in`);
				return Math.round(steps);
			});
		};
		const leads = [0, 0.37, 0.61, LAST].flatMap((first) => [0, 0.37, 0.61, LAST].map((second) => {
			const [upper, lower] = opened(first, second);
			return lower! - upper!;
		}));
		for (const lead of leads) ok(nearest(lead) >= 0.25, `${lead} steps apart`);
		// All the room is used: one step less or one step more would bring two motions nearer than that.
		deepStrictEqual([nearest(Math.min(...leads) - 1) < 0.25, nearest(Math.max(...leads) + 1) < 0.25, new Set(leads).size], [true, true, 4]);
		// The first button opens anywhere in a minute of its water.
		deepStrictEqual([opened(0, 0)[0], opened(LAST, 0)[0]], [0, Math.round(60 / tick) - 1]);
	} },
	{ name: "S28 each opening draws new starts, and nothing that happens while the ring stands moves its water", run(m) {
		const p = mounted(m, { draft: "글" }, false, says(0, 0, 0.5, 0.5, 0.25, 0.75));
		const starts = (change: Partial<Page> = {}) => {
			p.draw(change);
			return [p.swarm, p.ultra].map((one) => one.style.getPropertyValue("--start"));
		};
		const opened = () => { p.api.press(); return starts(); };
		const first = opened();
		for (const change of [{ draft: "글을 더" }, { commands: [ULTRA] }, { commands: BOTH }]) deepStrictEqual(starts(change), first);
		// The way back into the send button keeps them too; the next opening does not.
		deepStrictEqual(starts({ draft: "" }), first);
		starts({ draft: "새 글" });
		const second = opened();
		starts({ blocked: true });
		starts({ blocked: false });
		const third = opened();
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
	{ file: "web/sendmode.js", anchor: "export function leanFor(" },
	{ file: "web/sendmode.js", anchor: "export function mountSendModes(" },
	{ file: "web/sendwaves.js", anchor: "const WAVES = [", lines: 17 },
	{ file: "web/sendwaves.js", anchor: "function picture(" },
	{ file: "web/sendwaves.js", anchor: "function layer(" },
	{ file: "web/sendwaves.js", anchor: "const FIRST_SPAN = ", lines: 3 },
	{ file: "web/sendwaves.js", anchor: "export function mountWaves(" },
	{ file: "web/app.js", anchor: "function startsWorks(" },
	{ file: "web/app.js", anchor: "async function sendWithMode(" },
	{ file: "web/app.js", anchor: "function endComposition(" },
	{ file: "web/app.js", anchor: "blocked: () => !startsWorks() || !slash.el.hidden", lines: 8 },
	{ file: "web/app.js", anchor: "if (!sendModes.press()) sendText();", lines: 1 },
	{ file: "web/app.js", anchor: "if (at !== \"chat\") sendModes.close();", lines: 1 },
	{ file: "web/app.js", anchor: "\tsendButton.textContent = autoSend.timer ? label : \"\";", lines: 2 },
	{ file: "web/app.js", anchor: "if (attach.interceptSend?.(mode)) return;", lines: 3 },
	{ file: "web/app.js", anchor: "const data = withMode(s.mode, inputData(", lines: 1 },
	{ file: "web/app.js", anchor: "if (ev.key === \"Escape\") cancelAutoSend(\"Esc\");", lines: 7 },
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
	// A start is no whole step, waits instead of being under way, or leaves the other button out of account.
	{ name: "start-rule", pattern: /Math\.floor(?=\(random)|-(?=starts\[)|first \+ /g, replace: () => "" },
];
