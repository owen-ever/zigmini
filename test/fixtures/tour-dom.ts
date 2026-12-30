/**
 * A small document and window for web/tour.js (plan agent-ux todo 23): enough DOM for installTour to run outside a
 * browser - a selector matcher for the selectors the tour uses, capture/bubble dispatch, focus with the inert and
 * disabled rules, rect-based elementFromPoint with stacking, and queued timers and frames the test flushes by hand.
 * tourPage() builds the parts of web/index.html the tour touches with app-like handlers: a click on #rotate-session
 * counts as the risky action, Enter in #input counts as a send, a sidebar row click re-draws the rows like app.js, and a
 * double-click on #owner-profile opens the nickname field like web/profile.js editNickname (Enter or leaving it saves,
 * Escape keeps the old name). One screen of the menu shows at a time and the settings show one pane, as in web/pages.js and
 * app.js; `open` is what app.js hands to installTour. On the phone the menu is a bar at the bottom, the agent group and the side
 * column are not there, and the profiles stand under the list of the settings' panes, as in style.css.
 * A text in #input opens the two send buttons, and a click on one counts as a new work. `locked` is a gateway that keeps
 * agents locked: app.js then marks the Agents button for the tour.
 */
export type Rect = { left: number; top: number; right: number; bottom: number };
export type Listener = (event: FakeEvent) => void;

export class FakeEvent {
	readonly type: string;
	readonly key: string;
	readonly shiftKey: boolean;
	readonly isTrusted: boolean;
	target: FakeEl | null = null;
	defaultPrevented = false;
	stopped = false;
	constructor(type: string, init: { key?: string; shiftKey?: boolean; trusted?: boolean } = {}) {
		this.type = type;
		this.key = init.key ?? "";
		this.shiftKey = init.shiftKey ?? false;
		this.isTrusted = init.trusted ?? true;
	}
	preventDefault(): void { this.defaultPrevented = true; }
	stopPropagation(): void { this.stopped = true; }
}

interface Compound { tag: string | null; ids: string[]; classes: string[]; attrs: { name: string; value: string | null }[]; nots: Compound[] }

const TOKEN = /([a-zA-Z*][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]|:not\(([^)]*)\)/g;

function parseCompound(text: string): Compound {
	const compound: Compound = { tag: null, ids: [], classes: [], attrs: [], nots: [] };
	let consumed = 0;
	for (const match of text.matchAll(TOKEN)) {
		if (match.index !== consumed) throw new Error(`unsupported selector: ${text}`);
		consumed += match[0].length;
		if (match[1]) compound.tag = match[1] === "*" ? null : match[1].toLowerCase();
		else if (match[2]) compound.ids.push(match[2]);
		else if (match[3]) compound.classes.push(match[3]);
		else if (match[4]) compound.attrs.push({ name: match[4], value: match[5] ?? null });
		else if (match[6] !== undefined) compound.nots.push(parseCompound(match[6]));
	}
	if (consumed !== text.length) throw new Error(`unsupported selector: ${text}`);
	return compound;
}

function parseSelector(selector: string): Compound[][] {
	return selector.split(",").map((part) => part.trim().split(/\s+/).map(parseCompound));
}

function matchesCompound(el: FakeEl, c: Compound): boolean {
	return (c.tag === null || el.tag === c.tag) && c.ids.every((id) => el.id === id) && c.classes.every((name) => el.classList.contains(name))
		&& c.attrs.every((attr) => attr.value === null ? el.hasAttribute(attr.name) : el.getAttribute(attr.name) === attr.value)
		&& c.nots.every((not) => !matchesCompound(el, not));
}

function matchesSequence(el: FakeEl, sequence: Compound[]): boolean {
	if (!matchesCompound(el, sequence[sequence.length - 1]!)) return false;
	let node: FakeEl | null = el.parent;
	for (let i = sequence.length - 2; i >= 0; i--) {
		while (node && !matchesCompound(node, sequence[i]!)) node = node.parent;
		if (!node) return false;
		node = node.parent;
	}
	return true;
}

const NATIVE_FOCUSABLE = new Set(["button", "textarea", "input", "select"]);
const kebab = (name: string) => name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);

export class FakeEl {
	readonly nodeType = 1;
	readonly tag: string;
	readonly doc: FakeDocument;
	readonly attrs = new Map<string, string>();
	readonly children: FakeEl[] = [];
	readonly style: Record<string, string> = {};
	readonly dataset: Record<string, string>;
	readonly classList: { add(...names: string[]): void; remove(...names: string[]): void; contains(name: string): boolean; toggle(name: string, force?: boolean): boolean };
	parent: FakeEl | null = null;
	hidden = false;
	disabled = false;
	value = "";
	text = "";
	rect: Rect | null = null;
	z = 0;
	visibleIf: (() => boolean) | null = null;
	onclick: ((event: FakeEvent) => void) | null = null;
	private readonly capture = new Map<string, Listener[]>();
	private readonly bubble = new Map<string, Listener[]>();

	constructor(doc: FakeDocument, tag: string) {
		this.doc = doc;
		this.tag = tag.toLowerCase();
		this.dataset = new Proxy({} as Record<string, string>, {
			get: (_, name) => (typeof name === "string" ? this.attrs.get(`data-${kebab(name)}`) : undefined),
			set: (_, name, value) => { if (typeof name === "string") this.attrs.set(`data-${kebab(name)}`, String(value)); return true; },
			deleteProperty: (_, name) => { if (typeof name === "string") this.attrs.delete(`data-${kebab(name)}`); return true; },
		});
		const classes = () => (this.attrs.get("class") ?? "").split(/\s+/).filter(Boolean);
		const write = (list: string[]) => this.attrs.set("class", list.join(" "));
		this.classList = {
			add: (...names) => write([...new Set([...classes(), ...names])]),
			remove: (...names) => write(classes().filter((name) => !names.includes(name))),
			contains: (name) => classes().includes(name),
			toggle: (name, force) => {
				const has = classes().includes(name);
				const on = force ?? !has;
				if (on && !has) write([...classes(), name]);
				if (!on && has) write(classes().filter((other) => other !== name));
				return on;
			},
		};
	}

	get id(): string { return this.attrs.get("id") ?? ""; }
	set id(value: string) { this.attrs.set("id", value); }
	get className(): string { return this.attrs.get("class") ?? ""; }
	set className(value: string) { this.attrs.set("class", value); }
	get tabIndex(): number { return Number(this.attrs.get("tabindex") ?? (NATIVE_FOCUSABLE.has(this.tag) ? 0 : -1)); }
	set tabIndex(value: number) { this.attrs.set("tabindex", String(value)); }
	get type(): string { return this.attrs.get("type") ?? ""; }
	set type(value: string) { this.attrs.set("type", value); }
	get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(""); }
	set textContent(value: string) { this.children.splice(0); this.text = value; }
	get isConnected(): boolean { return this === this.doc.body || this.doc.body.contains(this); }
	get ownerDocument(): FakeDocument { return this.doc; }
	get parentElement(): this | null { return this.parent as this | null; }
	get parentNode(): this | null { return this.parentElement; }
	get firstElementChild(): this | null { return (this.children[0] as this | undefined) ?? null; }
	get lastElementChild(): this | null { return (this.children.at(-1) as this | undefined) ?? null; }
	get previousElementSibling(): this | null { return this.sibling(-1); }
	get nextElementSibling(): this | null { return this.sibling(1); }
	private sibling(step: number): this | null {
		return (this.parent?.children[this.parent.children.indexOf(this) + step] as this | undefined) ?? null;
	}

	hasAttribute(name: string): boolean {
		if (name === "hidden") return this.hidden;
		if (name === "disabled") return this.disabled;
		return this.attrs.has(name);
	}
	getAttribute(name: string): string | null {
		if (name === "hidden") return this.hidden ? "" : null;
		if (name === "disabled") return this.disabled ? "" : null;
		return this.attrs.get(name) ?? null;
	}
	setAttribute(name: string, value: string): void {
		if (name === "hidden") this.hidden = true;
		else if (name === "disabled") this.disabled = true;
		else this.attrs.set(name, value);
	}
	removeAttribute(name: string): void {
		if (name === "hidden") this.hidden = false;
		else if (name === "disabled") this.disabled = false;
		else this.attrs.delete(name);
	}

	append(...nodes: FakeEl[]): void {
		for (const node of nodes) {
			node.parent?.children.splice(node.parent.children.indexOf(node), 1);
			node.parent = this;
			this.children.push(node);
		}
	}
	insertBefore(node: FakeEl, before: FakeEl | null): void {
		node.remove();
		if (before === null) return this.append(node);
		node.parent = this;
		this.children.splice(this.children.indexOf(before), 0, node);
	}
	removeChild(node: FakeEl): void { node.remove(); }
	replaceChildren(...nodes: FakeEl[]): void {
		for (const child of this.children) child.parent = null;
		this.children.splice(0);
		this.append(...nodes);
	}
	remove(): void {
		this.parent?.children.splice(this.parent.children.indexOf(this), 1);
		this.parent = null;
	}
	ancestors(): FakeEl[] {
		const list: FakeEl[] = [];
		for (let node = this.parent; node; node = node.parent) list.push(node);
		return list;
	}
	descendants(): FakeEl[] {
		return this.children.flatMap((child) => [child, ...child.descendants()]);
	}
	contains(node: FakeEl | null): boolean {
		return node === this || (node !== null && node.ancestors().includes(this));
	}
	matches(selector: string): boolean {
		return parseSelector(selector).some((sequence) => matchesSequence(this, sequence));
	}
	closest(selector: string): FakeEl | null {
		return [this, ...this.ancestors()].find((node) => node.matches(selector)) ?? null;
	}
	querySelectorAll(selector: string): FakeEl[] {
		return this.descendants().filter((node) => node.matches(selector));
	}
	querySelector(selector: string): FakeEl | null {
		return this.querySelectorAll(selector)[0] ?? null;
	}

	isShown(): boolean {
		return [this, ...this.ancestors()].every((node) => !node.hidden && node.style.display !== "none" && (node.visibleIf?.() ?? true));
	}
	inertInTree(): boolean {
		return [this, ...this.ancestors()].some((node) => node.attrs.has("inert"));
	}
	effectiveZ(): number {
		return Math.max(this.z, ...this.ancestors().map((node) => node.z));
	}
	getBoundingClientRect(): Rect & { width: number; height: number } {
		const rect = this.isShown() && this.rect ? this.rect : { left: 0, top: 0, right: 0, bottom: 0 };
		return { ...rect, width: rect.right - rect.left, height: rect.bottom - rect.top };
	}
	getClientRects(): Rect[] {
		return this.isShown() && this.rect ? [this.rect] : [];
	}
	focusable(): boolean {
		return !this.disabled && this.isShown() && !this.inertInTree() && (NATIVE_FOCUSABLE.has(this.tag) || (this.tag === "a" && this.attrs.has("href")) || this.attrs.has("tabindex"));
	}
	focus(options?: { preventScroll?: boolean }): void {
		if (!this.focusable()) return;
		this.doc.lastFocusOptions = options ?? null;
		this.doc.setActive(this);
	}
	blur(): void {
		if (this.doc.activeElement === this) this.doc.setActive(this.doc.body);
	}
	click(): FakeEvent {
		return this.doc.dispatch(this, new FakeEvent("click", { trusted: false }));
	}
	scrollIntoView(): void {}

	addEventListener(type: string, fn: Listener, options?: boolean | { capture?: boolean }): void {
		const capture = options === true || (typeof options === "object" && options.capture === true);
		const map = capture ? this.capture : this.bubble;
		map.set(type, [...(map.get(type) ?? []), fn]);
	}
	removeEventListener(type: string, fn: Listener, options?: boolean | { capture?: boolean }): void {
		const capture = options === true || (typeof options === "object" && options.capture === true);
		const map = capture ? this.capture : this.bubble;
		map.set(type, (map.get(type) ?? []).filter((other) => other !== fn));
	}
	listenersFor(type: string, capture: boolean): Listener[] {
		return [...((capture ? this.capture : this.bubble).get(type) ?? [])];
	}
}

export class FakeDocument {
	readonly body: FakeEl;
	readonly documentElement = { lang: "ko" };
	activeElement: FakeEl;
	lastFocusOptions: { preventScroll?: boolean } | null = null;
	private readonly capture = new Map<string, Listener[]>();
	private readonly bubble = new Map<string, Listener[]>();

	constructor() {
		this.body = new FakeEl(this, "body");
		this.activeElement = this.body;
	}
	createElement(tag: string): FakeEl { return new FakeEl(this, tag); }
	querySelector(selector: string): FakeEl | null { return this.body.querySelector(selector); }
	querySelectorAll(selector: string): FakeEl[] { return this.body.querySelectorAll(selector); }
	contains(node: FakeEl | null): boolean { return node !== null && (node === this.body || this.body.contains(node)); }
	addEventListener(type: string, fn: Listener, options?: boolean | { capture?: boolean }): void {
		const capture = options === true || (typeof options === "object" && options.capture === true);
		const map = capture ? this.capture : this.bubble;
		map.set(type, [...(map.get(type) ?? []), fn]);
	}
	removeEventListener(): void {}
	listenersFor(type: string, capture: boolean): Listener[] {
		return [...((capture ? this.capture : this.bubble).get(type) ?? [])];
	}
	setActive(el: FakeEl): void {
		if (this.activeElement === el) return;
		const previous = this.activeElement;
		this.activeElement = el;
		this.dispatch(previous, new FakeEvent("focusout"));
		this.dispatch(el, new FakeEvent("focusin"));
	}
	elementFromPoint(x: number, y: number): FakeEl | null {
		let best: FakeEl | null = null;
		let bestZ = -Infinity;
		for (const el of this.body.descendants()) {
			if (!el.rect || !el.isShown() || el.style.pointerEvents === "none" || el.inertInTree()) continue;
			const inside = x >= el.rect.left && x < el.rect.right && y >= el.rect.top && y < el.rect.bottom;
			if (inside && el.effectiveZ() >= bestZ) { best = el; bestZ = el.effectiveZ(); }
		}
		return best;
	}
	/** Capture from the document down, then the target and its ancestors up to the document; stopPropagation ends it. */
	dispatch(target: FakeEl, event: FakeEvent): FakeEvent {
		event.target = target;
		const chain = target.ancestors();
		for (const fn of this.listenersFor(event.type, true)) { fn(event); if (event.stopped) return event; }
		for (const node of [...chain].reverse()) for (const fn of node.listenersFor(event.type, true)) { fn(event); if (event.stopped) return event; }
		for (const node of [target, ...chain]) {
			if (event.type === "click" && typeof node.onclick === "function") { node.onclick(event); if (event.stopped) return event; }
			for (const fn of node.listenersFor(event.type, false)) { fn(event); if (event.stopped) return event; }
		}
		for (const fn of this.listenersFor(event.type, false)) { fn(event); if (event.stopped) return event; }
		return event;
	}
}

export class FakeWindow {
	innerWidth: number;
	innerHeight: number;
	readonly Element = FakeEl;
	readonly observers: Array<(records: { target: FakeEl }[]) => void> = [];
	readonly MutationObserver: new (callback: (records: { target: FakeEl }[]) => void) => { observe(): void; disconnect(): void };
	private readonly frames = new Map<number, () => void>();
	private readonly timers = new Map<number, () => void>();
	private seq = 0;

	constructor(width: number, height: number) {
		this.innerWidth = width;
		this.innerHeight = height;
		const observers = this.observers;
		this.MutationObserver = class {
			constructor(callback: (records: { target: FakeEl }[]) => void) { observers.push(callback); }
			observe(): void {}
			disconnect(): void {}
		};
	}
	requestAnimationFrame(fn: () => void): number { const id = ++this.seq; this.frames.set(id, fn); return id; }
	cancelAnimationFrame(id: number): void { this.frames.delete(id); }
	setTimeout(fn: () => void): number { const id = ++this.seq; this.timers.set(id, fn); return id; }
	clearTimeout(id: number): void { this.timers.delete(id); }
	addEventListener(): void {}
	/** Runs every queued timer and frame, including the ones they queue, until none is left. */
	flush(): void {
		for (let round = 0; round < 50 && (this.timers.size > 0 || this.frames.size > 0); round++) {
			for (const [id, fn] of [...this.timers]) { this.timers.delete(id); fn(); }
			for (const [id, fn] of [...this.frames]) { this.frames.delete(id); fn(); }
		}
	}
	/** The page changed outside the tour: what the tour's MutationObserver would see. */
	mutate(target: FakeEl): void {
		for (const callback of this.observers) callback([{ target }]);
	}
}

export class FakeStorage {
	readonly items = new Map<string, string>();
	getItem(key: string): string | null { return this.items.get(key) ?? null; }
	setItem(key: string, value: string): void { this.items.set(key, value); }
	removeItem(key: string): void { this.items.delete(key); }
}

/** A key press as the browser delivers it: keydown, the activation click of a button on Enter, keyup, the click on Space. */
export function press(doc: FakeDocument, el: FakeEl, key: string, shift = false): { down: FakeEvent; up: FakeEvent } {
	const down = doc.dispatch(el, new FakeEvent("keydown", { key, shiftKey: shift }));
	if (!down.defaultPrevented && key === "Enter" && (el.tag === "button" || (el.tag === "a" && el.hasAttribute("href")))) el.click();
	const up = doc.dispatch(el, new FakeEvent("keyup", { key, shiftKey: shift }));
	if (!up.defaultPrevented && key === " " && el.tag === "button") el.click();
	return { down, up };
}

export function dblclick(doc: FakeDocument, el: FakeEl): FakeEvent {
	return doc.dispatch(el, new FakeEvent("dblclick"));
}

export function typeText(doc: FakeDocument, el: FakeEl, text: string): FakeEvent {
	el.value += text;
	return doc.dispatch(el, new FakeEvent("input"));
}

export interface TourPage {
	readonly doc: FakeDocument;
	readonly win: FakeWindow;
	readonly storage: FakeStorage;
	readonly app: FakeEl;
	readonly input: FakeEl;
	readonly rotate: FakeEl;
	readonly toggleInbox: FakeEl;
	readonly toggleAgents: FakeEl;
	readonly manageAgents: FakeEl;
	readonly headMore: FakeEl;
	readonly toggleSettings: FakeEl;
	readonly agents: FakeEl;
	readonly settings: FakeEl;
	readonly inbox: FakeEl;
	readonly ownerProfile: FakeEl;
	readonly rows: () => FakeEl[];
	readonly rotated: () => number;
	readonly sent: () => string[];
	readonly selected: () => string[];
	readonly editorOpened: () => number;
	readonly nicknames: () => string[];
	readonly sendModes: FakeEl;
	readonly showModes: (on: boolean) => void;
	readonly started: () => string[];
	/** Shows a screen as app.js does for the tour, and what the tour asked for so far ("settings/accounts"). */
	readonly open: (screen: string, pane?: string) => void;
	readonly opened: () => string[];
}

const box = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom });

/** The parts of web/index.html the tour touches, at 1440x900 or, with phone, 390x844 where the sidebar is hidden. `noModes`: the conversation starts no work. */
export function tourPage(options: { phone?: boolean; locked?: boolean; noModes?: boolean } = {}): TourPage {
	const phone = options.phone === true;
	const doc = new FakeDocument();
	const win = new FakeWindow(phone ? 390 : 1440, phone ? 844 : 900);
	const full = box(0, 0, win.innerWidth, win.innerHeight);
	const make = (tag: string, id = "", className = "", rect: Rect | null = null, text = "") => {
		const el = doc.createElement(tag);
		if (id) el.id = id;
		if (className) el.className = className;
		el.rect = rect;
		if (text) el.text = text;
		return el;
	};
	const counters = { rotated: 0, sent: [] as string[], selected: [] as string[], editorOpened: 0, nicknames: [] as string[], started: [] as string[] };

	const app = make("div", "", "app dev-hidden", full);
	const inbox = make("section", "inbox", "page inbox", phone ? box(0, 0, 390, 760) : box(260, 0, 1024, 900));
	const settings = make("section", "settings", "page settings", phone ? box(0, 0, 390, 760) : box(260, 0, 1440, 900));
	inbox.hidden = settings.hidden = true;
	const opened: string[] = [];
	let pane = "display", paneOpen = false;
	const showChat = () => { inbox.hidden = settings.hidden = true; };
	const showInbox = () => { settings.hidden = true; inbox.hidden = false; };
	const showSettings = (named?: string) => {
		if (named !== undefined) [pane, paneOpen] = [named, true];
		else if (settings.hidden) paneOpen = false;
		inbox.hidden = true;
		settings.hidden = false;
	};
	const open = (screen: string, named?: string) => {
		opened.push(named === undefined ? screen : `${screen}/${named}`);
		if (screen === "settings") showSettings(named);
		else showChat();
	};

	const sidebar = make("aside", "", "sidebar", phone ? null : box(0, 0, 260, 900));
	const nav = make("nav", "", "side-nav", phone ? box(14, 768, 376, 830) : box(18, 126, 242, 309));
	const convList = make("ul", "conv-list", "conv-list main-list", phone ? box(29, 773, 110, 825) : box(18, 126, 242, 168));
	const agentGroup = make("div", "agent-group", "agent-group", phone ? null : box(18, 327, 242, 500));
	if (phone) agentGroup.visibleIf = () => false;
	const agentList = make("ul", "agent-list", "conv-list agent-list", box(18, 369, 242, 440));
	const renderRows = () => {
		const main = make("button", "", "nav-item", convList.rect, "main");
		main.onclick = () => { counters.selected.push("main"); showChat(); renderRows(); };
		const row = make("li", "", "", convList.rect);
		row.append(main);
		convList.replaceChildren(row);
		const agent = make("li", "", "", box(18, 369, 242, 401), "면접관");
		agent.setAttribute("data-conv", "agent:interviewer");
		agent.onclick = () => { counters.selected.push("agent:interviewer"); renderRows(); };
		const empty = make("li", "", "agent-empty", null, "");
		agentList.replaceChildren(agent, empty);
	};
	renderRows();
	const manageAgents = make("button", "agent-manage", "agent-manage", box(200, 335, 232, 359), "…");
	agentGroup.append(manageAgents, agentList);
	const foot = make("footer", "", "sidebar-foot", phone ? box(18, 640, 372, 740) : box(18, 780, 242, 882));
	if (phone) {
		foot.visibleIf = () => !settings.hidden && !paneOpen;
		foot.z = 1;
	}
	const ownerProfile = make("div", "owner-profile", "me", phone ? box(18, 640, 372, 691) : box(18, 780, 242, 831));
	const ownerName = make("div", "", "me-name", phone ? box(60, 646, 360, 666) : box(60, 788, 232, 805), "Me");
	ownerProfile.append(ownerName);
	let nickname = "Me";
	ownerProfile.addEventListener("dblclick", () => {
		if (ownerName.querySelector("input")) return;
		const field = make("input", "", "me-name-input", ownerName.rect);
		field.value = nickname;
		let done = false;
		const finish = (save: boolean) => {
			if (done) return;
			done = true;
			if (save) {
				nickname = field.value;
				counters.nicknames.push(nickname);
			}
			ownerName.replaceChildren();
			ownerName.text = nickname;
		};
		field.addEventListener("keydown", (event) => {
			if (event.key === "Enter") { event.preventDefault(); finish(true); }
			else if (event.key === "Escape") { event.preventDefault(); finish(false); }
		});
		field.addEventListener("focusout", () => finish(true));
		ownerName.text = "";
		ownerName.replaceChildren(field);
		field.focus();
	});
	foot.append(ownerProfile, make("div", "", "me-name agent-name", phone ? box(60, 700, 360, 720) : box(60, 844, 160, 861), "Zig"));
	const toggleInbox = make("button", "toggle-inbox", "nav-item inbox-toggle", phone ? box(112, 773, 193, 825) : box(18, 173, 242, 215), "확인함");
	toggleInbox.onclick = showInbox;
	const toggleSettings = make("button", "toggle-settings", "nav-item", phone ? box(278, 773, 361, 825) : box(18, 267, 242, 309), "설정");
	toggleSettings.onclick = () => showSettings();
	nav.append(convList, toggleInbox, make("button", "toggle-status", "nav-item", phone ? box(195, 773, 276, 825) : box(18, 220, 242, 262), "작업 현황"), toggleSettings);
	sidebar.append(nav, agentGroup, foot);
	const status = make("section", "work-status", "work-status", phone ? null : box(1033, 283, 1431, 690));
	status.visibleIf = () => settings.hidden;

	const chat = make("main", "", "chat", phone ? box(0, 0, 390, 760) : box(260, 0, 1024, 900));
	chat.visibleIf = () => inbox.hidden && settings.hidden;
	const head = make("header", "", "chat-head", phone ? box(16, 3, 374, 50) : box(288, 22, 996, 80));
	const rotate = make("button", "rotate-session", "head-btn", phone ? box(143, 3, 218, 47) : box(880, 27, 950, 60), "새 세션");
	rotate.onclick = () => { counters.rotated += 1; };
	const headMenu = make("div", "head-menu", "menu head-menu", phone ? box(122, 53, 374, 260) : box(744, 66, 996, 273));
	headMenu.hidden = true;
	const headMore = make("button", "head-more", "head-btn head-more", phone ? box(330, 6, 374, 50) : box(964, 27, 996, 60), "…");
	headMore.onclick = () => { headMenu.hidden = !headMenu.hidden; };
	const toggleAgents = make("button", "toggle-agents", "menu-item", phone ? box(128, 200, 368, 244) : box(750, 200, 990, 240), "에이전트");
	toggleAgents.setAttribute("aria-expanded", "false");
	if (options.locked) toggleAgents.setAttribute("data-tour-text", "agents.locked.side");
	headMenu.append(toggleAgents);
	head.append(rotate, headMore, headMenu);
	const sendModes = make("div", "send-modes", "send-modes");
	const ring = { plain: phone ? box(313, 699, 367, 753) : box(936, 824, 990, 878), swarm: phone ? box(284, 575, 344, 635) : box(907, 700, 967, 760), ultra: phone ? box(218, 613, 278, 673) : box(841, 738, 901, 798) };
	for (const [mode, place] of Object.entries(ring)) {
		const button = make("button", `send-${mode}`, `send-mode ${mode}`, place, mode);
		button.onclick = () => { counters.started.push(mode); };
		button.visibleIf = () => sendModes.classList.contains("open");
		sendModes.append(button);
	}
	/** What app.js hands the tour: the radial skill buttons open without a press, unless the conversation starts no work. */
	const showModes = (on: boolean) => { sendModes.classList.toggle("open", on && !options.noModes); };
	const composer = make("form", "composer", "composer", phone ? box(16, 656, 374, 756) : box(288, 780, 996, 886));
	const input = make("textarea", "input", "", phone ? box(28, 666, 362, 700) : box(304, 790, 980, 824));
	input.addEventListener("keydown", (event) => {
		if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			counters.sent.push(input.value);
		}
	});
	composer.append(input, make("button", "send", "send", phone ? box(318, 704, 362, 748) : box(946, 836, 980, 866)));
	chat.append(head, composer, sendModes);

	const inboxTitle = make("h2", "inbox-title", "page-title inbox-title", phone ? box(18, 10, 200, 40) : box(300, 22, 700, 48), "확인함");
	inboxTitle.tabIndex = -1;
	inbox.append(inboxTitle);

	const agents = make("aside", "agents", "layer agents", full);
	agents.hidden = true;
	agents.z = 30;
	const agentsBody = make("div", "agents-body", "settings-body agents-body", phone ? box(0, 100, 390, 844) : box(400, 100, 1040, 860));
	const navList = make("button", "agents-nav-list", "text-btn", phone ? box(60, 10, 120, 34) : box(600, 10, 660, 34), "목록");
	const agentsClose = make("button", "agents-close", "icon-btn settings-close", phone ? box(350, 10, 380, 34) : box(1000, 10, 1030, 34), "×");
	const renderAgentList = () => {
		const add = make("button", "pe-new", "text-btn primary", phone ? box(16, 140, 140, 170) : box(420, 140, 540, 170), "+ 에이전트");
		add.onclick = () => { counters.editorOpened += 1; agentsBody.replaceChildren(make("form", "pe-form", "", null)); };
		agentsBody.replaceChildren(add);
	};
	const closeAgents = () => { agents.hidden = true; agentsBody.replaceChildren(); toggleAgents.setAttribute("aria-expanded", "false"); };
	toggleAgents.onclick = manageAgents.onclick = () => { if (agents.hidden) { agents.hidden = false; toggleAgents.setAttribute("aria-expanded", "true"); renderAgentList(); } else closeAgents(); };
	navList.onclick = renderAgentList;
	agentsClose.onclick = closeAgents;
	agents.append(navList, agentsClose, agentsBody);

	const settingsTitle = make("h2", "settings-title", "page-title settings-title", phone ? box(18, 10, 200, 40) : box(288, 22, 700, 48), "설정");
	settingsTitle.tabIndex = -1;
	const section = (id: string, name: string, rect: Rect) => {
		const el = make("section", id, "settings-section", rect);
		el.visibleIf = () => pane === name && (!phone || paneOpen);
		return el;
	};
	settings.append(settingsTitle, make("button", "manual-open", "text-btn", phone ? box(300, 6, 372, 50) : box(1330, 26, 1412, 62), "매뉴얼"),
		section("tour-settings", "display", phone ? box(18, 300, 372, 420) : box(512, 440, 1412, 540)),
		section("accounts", "accounts", phone ? box(18, 60, 372, 190) : box(512, 100, 1412, 230)),
		section("scheduled-runs-settings", "auto", phone ? box(18, 60, 372, 280) : box(512, 100, 1412, 280)),
		section("heavy-slots-settings", "auto", phone ? box(18, 300, 372, 420) : box(512, 300, 1412, 420)));

	const manual = make("aside", "manual", "layer manual", full);
	manual.hidden = true;
	manual.z = 30;
	manual.append(make("button", "manual-close", "icon-btn settings-close", null, "×"));

	app.append(sidebar, chat, status, inbox, settings, agents, manual);
	doc.body.append(app);
	return {
		doc, win, storage: new FakeStorage(), app, input, rotate, toggleInbox, toggleAgents, manageAgents, headMore, toggleSettings, agents, settings, inbox, ownerProfile,
		rows: () => doc.querySelectorAll("#conv-list .nav-item, #agent-list li[data-conv]"),
		rotated: () => counters.rotated, sent: () => [...counters.sent], selected: () => [...counters.selected], editorOpened: () => counters.editorOpened,
		nicknames: () => [...counters.nicknames], sendModes, showModes, started: () => [...counters.started], open, opened: () => [...opened],
	};
}
