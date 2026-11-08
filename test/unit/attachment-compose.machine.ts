import { AssertionError, deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type * as Attachments from "../../web/attachments.js";
import type { AttachmentDraft, AttachmentItem, AttachmentSpan, HostFileComposer, HostFileUI } from "../../web/attachments.js";
import { getLanguage, setLanguage, t } from "../../web/i18n.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

type Module = typeof Attachments;

// Mutation guard tests for plan item 7 (verify-t7 F1/F2/F4/F5): the host-file state machine behind the compose chips.
// The real mountHostFiles runs over a small fake DOM and a synthetic request port; only the DOM and HTTP are stand-ins.
// Every wait is event-driven (the composer's `changed` callback, request completion, or a held request's arrival).

type Handler = (ev: Record<string, unknown>) => void;
let active: FakeElement | null = null;

export class FakeElement {
	parent: FakeElement | null = null;
	children: FakeElement[] = [];
	readonly attrs = new Map<string, string>();
	readonly dataset: Record<string, string> = {};
	readonly listeners = new Map<string, Handler[]>();
	readonly tagName: string;
	id = ""; className = ""; textContent = ""; value = ""; title = ""; type = "";
	hidden = false; disabled = false; checked = false;
	selectionStart: number | null = 0; selectionEnd: number | null = 0;
	innerHTMLWrites = 0;
	onclick: Handler | null = null; oninput: Handler | null = null; onchange: Handler | null = null; onkeydown: Handler | null = null;
	onpointerdown: Handler | null = null; oncompositionstart: Handler | null = null; oncompositionend: Handler | null = null;
	constructor(tag: string) { this.tagName = tag.toUpperCase(); }
	set innerHTML(_html: string) { this.innerHTMLWrites++; }
	get innerHTML(): string { return ""; }
	private adopt(nodes: FakeElement[]): void { for (const node of nodes) node.parent = this; }
	append(...nodes: FakeElement[]): void { this.adopt(nodes); this.children.push(...nodes); }
	prepend(...nodes: FakeElement[]): void { this.adopt(nodes); this.children.unshift(...nodes); }
	replaceChildren(...nodes: FakeElement[]): void { for (const child of this.children) child.parent = null; this.adopt(nodes); this.children = nodes; }
	setAttribute(name: string, value: string): void { this.attrs.set(name, String(value)); }
	getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
	removeAttribute(name: string): void { this.attrs.delete(name); }
	hasAttribute(name: string): boolean { return this.attrs.has(name); }
	addEventListener(type: string, fn: Handler): void { const list = this.listeners.get(type) ?? []; list.push(fn); this.listeners.set(type, list); }
	dispatchEvent(ev: { type: string }): boolean {
		const own = (this as unknown as Record<string, unknown>)[`on${ev.type}`];
		if (typeof own === "function") own.call(this, ev);
		for (const fn of this.listeners.get(ev.type) ?? []) fn.call(this, ev as Record<string, unknown>);
		return true;
	}
	focus(): void { active = this; }
	contains(node: unknown): boolean { return node === this || this.children.some(child => child.contains(node)); }
	matches(selector: string): boolean {
		const s = selector.trim();
		if (s.startsWith("#")) return this.id === s.slice(1);
		if (s.startsWith(".")) return this.className.split(/\s+/).includes(s.slice(1));
		const attr = /^\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]$/.exec(s);
		if (attr) return attr[2] === undefined ? this.attrs.has(attr[1]!) : this.attrs.get(attr[1]!) === attr[2];
		return this.tagName === s.toUpperCase();
	}
	closest(selector: string): FakeElement | null {
		for (let node: FakeElement | null = this; node; node = node.parent) if (node.matches(selector)) return node;
		return null;
	}
	querySelectorAll(selector: string): FakeElement[] {
		const parts = selector.split(",").map(part => part.trim()), out: FakeElement[] = [];
		const walk = (node: FakeElement): void => { for (const child of node.children) { if (parts.some(part => child.matches(part))) out.push(child); walk(child); } };
		walk(this);
		return out;
	}
	scrollIntoView(): void {}
	setSelectionRange(start: number, end: number): void { this.selectionStart = start; this.selectionEnd = end; }
	/** The rendered text of this subtree, as a user or a screen reader meets it. */
	get text(): string { return this.textContent + this.children.map(child => child.text).join(""); }
}
class FakeOption extends FakeElement {
	constructor(text: string, value: string) { super("option"); this.textContent = text; this.value = value; }
}
const fakeDocument = { createElement: (tag: string) => new FakeElement(tag), get activeElement() { return active; }, querySelectorAll: () => [], documentElement: { lang: "" } };

let installed: { hadDocument: boolean; hadOption: boolean; document: unknown; option: unknown } | null = null;
/**
 * Installs the fake DOM once for the test process (a killed mutant may leave a continuation that renders after its
 * guard failed, so the stand-in must outlive single runs); restoreDom in afterAll hands the previous globals back.
 */
export function installDom(): void {
	if (installed) return;
	const g = globalThis as unknown as Record<string, unknown>;
	installed = { hadDocument: Object.hasOwn(g, "document"), hadOption: Object.hasOwn(g, "Option"), document: g.document, option: g.Option };
	g.document = fakeDocument; g.Option = FakeOption;
}
export function restoreDom(): void {
	if (!installed) return;
	const g = globalThis as unknown as Record<string, unknown>;
	if (installed.hadDocument) g.document = installed.document; else delete g.document;
	if (installed.hadOption) g.Option = installed.option; else delete g.Option;
	installed = null;
}

export const ID1 = "00000000-0000-4000-8000-000000000001";
export const receipt = (id = ID1, revision = 1, state = "snapshotting") => ({ attachmentId: id, revision, state });
export const readyStatus = (id = ID1, revision = 2) => ({ id, name: "a.txt", format: "txt", bytes: 3, revision, state: "ready", sha256: "a".repeat(64), readMode: "text", preparation: { revision: 1, state: "ready" } });
export const file = (entryToken: string, name: string) => ({ entryToken, name, kind: "file", selectable: true, size: 3 });
export const fail = (code: string): Error => Object.assign(new Error(code), { code });

const WAIT_MS = 2000;
/** Waits for a signal with a bound; expiry is an assertion failure, so a mutant that stalls a flow counts as killed. */
function bounded<T>(signal: Promise<T>, what: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const expiry = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AssertionError({ message: `signal missing: ${what}` })), WAIT_MS); });
	return Promise.race([signal, expiry]).finally(() => clearTimeout(timer));
}

/** A request that answers only when the test releases it; `reached()` resolves once the composer has issued it. */
export function gate<T = unknown>() {
	let resolve!: (value: T) => void, reject!: (error: unknown) => void, arrive!: () => void;
	const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
	const arrival = new Promise<void>(res => { arrive = res; });
	return { reached: () => bounded(arrival, "held request"), resolve, reject, hold: (): Promise<T> => { arrive(); return promise; } };
}

export interface Port {
	picker: (body: unknown) => unknown;
	list: (body: Record<string, unknown>) => unknown;
	select: (body: Record<string, unknown>) => unknown;
	status: (id: string) => unknown;
	discard: (id: string, body: unknown) => unknown;
	prepare: (id: string, body: unknown) => unknown;
}
export interface Call { readonly path: string; readonly body: unknown; }
export interface Machine {
	readonly ui: { input: FakeElement; menu: FakeElement; tray: FakeElement; note: FakeElement; button: FakeElement };
	readonly api: HostFileComposer;
	readonly port: Port;
	readonly calls: Call[];
	readonly selected: string[];
	readonly spans: (AttachmentSpan | null)[];
	draft(): AttachmentDraft;
	item(index: number): AttachmentItem | undefined;
	chip(index: number): { el: FakeElement; remove: FakeElement; retry: FakeElement | undefined; text: string };
	rows(): FakeElement[];
	query(): FakeElement;
	status(): FakeElement;
	open(text?: string): Promise<void>;
	until(predicate: () => boolean, what: string): Promise<void>;
	idle(): Promise<void>;
	setConv(conv: string): void;
	key(key: string, extra?: Partial<Pick<KeyboardEvent, "keyCode" | "isComposing" | "shiftKey">>): boolean;
}

/** Mounts the real composer on the fake DOM with a synthetic port. */
export function machine(m: Module, overrides: Partial<Port> = {}): Machine {
	installDom();
	const ui = { input: new FakeElement("textarea"), menu: new FakeElement("section"), tray: new FakeElement("ul"), note: new FakeElement("div"), button: new FakeElement("button") };
	ui.menu.id = "host-file-menu";
	active = ui.input;
	let conv = "A", pending = 0;
	const calls: Call[] = [], selected: string[] = [], spans: (AttachmentSpan | null)[] = [];
	const waiters: Array<() => void> = [], idlers: Array<() => void> = [];
	const port: Port = {
		picker: () => ({ pickerId: "picker-1", currentDirectoryToken: "dir-root", rootEntries: [] }),
		list: () => ({ entries: [file("entry-a", "a.txt")] }),
		select: () => receipt(),
		status: id => readyStatus(id),
		discard: () => ({}),
		prepare: () => ({}),
		...overrides,
	};
	const api = m.mountHostFiles(ui as unknown as HostFileUI, {
		conv: () => conv, conversations: () => ["A", "B"], closeSlash() {}, retry() {},
		changed: () => { for (const waiter of [...waiters]) waiter(); },
		selected: (draft, span) => { selected.push(draft.conv); spans.push(span); },
		request: async (path, body) => {
			pending++; calls.push({ path, body });
			try {
				const fields = (body ?? {}) as Record<string, unknown>;
				if (path === "/api/host-file-pickers") return await port.picker(body);
				if (path.endsWith("/list")) return await port.list(fields);
				if (path.endsWith("/select")) return await port.select(fields);
				const match = /^\/api\/attachments\/([^/]+)(?:\/(discard|prepare))?$/.exec(path);
				if (!match) throw fail("unexpected_path");
				const id = decodeURIComponent(match[1]!);
				if (match[2] === "discard") return await port.discard(id, body);
				if (match[2] === "prepare") return await port.prepare(id, body);
				return await port.status(id);
			} finally { pending--; if (pending === 0) for (const idler of idlers.splice(0)) idler(); }
		},
	});
	api.snapshot({ capabilities: { hostFileAttachments: 1 } });
	const find = (root: FakeElement, pred: (el: FakeElement) => boolean): FakeElement | undefined => {
		for (const child of root.children) { if (pred(child)) return child; const hit = find(child, pred); if (hit) return hit; }
		return undefined;
	};
	const need = (el: FakeElement | undefined, what: string): FakeElement => { if (!el) throw new AssertionError({ message: `missing_${what}` }); return el; };
	return {
		ui, api, port, calls, selected, spans,
		draft: () => api.current(),
		item: index => api.current().items[index],
		chip(index) {
			const el = need(ui.tray.children[index], "chip");
			const buttons = el.children.filter(child => child.tagName === "BUTTON");
			return { el, remove: need(buttons.find(b => b.hasAttribute("aria-label")), "remove_button"), retry: buttons.find(b => !b.hasAttribute("aria-label")), text: el.text };
		},
		rows: () => need(find(ui.menu, el => el.id === "host-file-list"), "listbox").children,
		query: () => need(find(ui.menu, el => el.id === "host-file-query"), "query"),
		status: () => need(find(ui.menu, el => el.className === "host-file-status"), "status"),
		async open(text = "@a") { ui.input.value = text; ui.input.selectionStart = text.length; await api.open(); },
		until(predicate, what) {
			const signal = new Promise<void>(resolve => {
				const check = (): void => { if (!predicate()) return; waiters.splice(waiters.indexOf(check), 1); resolve(); };
				waiters.push(check); check();
			});
			return bounded(signal, what);
		},
		async idle() {
			do {
				if (pending > 0) await bounded(new Promise<void>(res => idlers.push(res)), "requests settled");
				await new Promise(res => setTimeout(res, 0));
			} while (pending > 0);
		},
		setConv(next) { conv = next; },
		key: (key, extra = {}) => api.key({ key, keyCode: 0, isComposing: false, shiftKey: false, ...extra }),
	};
}

const K = { ime: { keyCode: 229 }, composing: { isComposing: true }, shift: { shiftKey: true } } as const;
const selects = (s: Machine) => s.calls.filter(call => call.path.endsWith("/select"));
const discards = (s: Machine) => s.calls.filter(call => call.path.endsWith("/discard"));
const settled = (s: Machine) => s.item(0)?.busy === false;
const noDom = { querySelectorAll: () => [] };

export const MACHINE_GUARDS: readonly Guard<Module>[] = [
	{ name: "a failed selection chip leaves locally and send recovers", async run(m) {
		// Given: selecting one file keeps failing with a known code.
		const s = machine(m, { select: () => { throw fail("file_changed"); } });
		await s.open();
		strictEqual(s.key("Enter"), true);
		strictEqual(selects(s).length, 1);
		await s.until(() => s.item(0)?.state === "error" && settled(s), "failed chip");
		strictEqual(s.api.ready(), false);
		strictEqual(s.draft().notice, t("documents.file_changed"));
		strictEqual(s.chip(0).remove.disabled, false);
		// When: the owner removes the chip. Then: it leaves at once with no server call, and sending recovers.
		s.chip(0).remove.onclick?.({});
		strictEqual(s.draft().items.length, 0);
		strictEqual(s.ui.tray.children.length, 0);
		strictEqual(s.draft().notice, "");
		strictEqual(s.api.ready(), true);
		strictEqual(s.calls.filter(call => call.path.startsWith("/api/attachments/")).length, 0);
	} },
	{ name: "a chip with a server record discards through the server at its latest revision", async run(m) {
		// Given: a selected file whose server revision moved on after the chip was refreshed.
		let revision = 2;
		const s = machine(m, { status: id => readyStatus(id, revision++) });
		await s.open();
		strictEqual(s.key("Enter"), true);
		strictEqual(selects(s).length, 1);
		await s.until(() => s.item(0)?.state === "ready" && settled(s), "ready chip");
		deepStrictEqual(s.selected, ["A"]);
		strictEqual(s.api.ready(), true);
		strictEqual(s.chip(0).remove.disabled, false);
		// When: the owner removes it. Then: the chip leaves at once and the server is asked to release it at its newest revision.
		s.chip(0).remove.onclick?.({});
		strictEqual(s.draft().items.length, 0);
		strictEqual(s.ui.tray.children.length, 0);
		strictEqual(s.api.ready(), true);
		await s.idle();
		strictEqual(discards(s).length, 1);
		deepStrictEqual(discards(s)[0]?.body, { expectedRevision: 3 });
		strictEqual(s.draft().notice, "");
	} },
	{ name: "removing a busy chip waits for its receipt, then discards it without reselecting", async run(m) {
		// Given: a selection request that has not answered yet.
		const held = gate<ReturnType<typeof receipt>>();
		const s = machine(m, { select: held.hold });
		await s.open();
		strictEqual(s.key("Enter"), true);
		strictEqual(selects(s).length, 1);
		await held.reached();
		strictEqual(s.chip(0).remove.disabled, false);
		// When: the owner removes the chip while it is selecting. Then: it is marked, stays until the receipt, and its button rests.
		s.chip(0).remove.onclick?.({});
		strictEqual(s.draft().items.length, 1);
		strictEqual(s.item(0)?.removed, true);
		strictEqual(s.chip(0).remove.disabled, true);
		strictEqual(s.api.ready(), false);
		// When: the receipt arrives late. Then: the server record is discarded and the chip never comes back.
		held.resolve(receipt());
		await s.until(() => s.draft().items.length === 0 || settled(s), "late receipt");
		strictEqual(s.draft().items.length, 0);
		deepStrictEqual(s.selected, []);
		await s.idle();
		strictEqual(discards(s).length, 1);
		strictEqual(s.ui.tray.children.length, 0);
		strictEqual(s.api.ready(), true);
	} },
	{ name: "a cancelled selection whose receipt is lost keeps its same-operation recovery", async run(m) {
		// Given: a removal during selection, after which the selection request fails.
		const first = gate<never>();
		const s = machine(m, { select: first.hold });
		await s.open();
		strictEqual(s.key("Enter"), true);
		strictEqual(selects(s).length, 1);
		await first.reached();
		s.chip(0).remove.onclick?.({});
		first.reject(fail("fixture_lost_receipt"));
		await s.until(() => s.item(0)?.state === "error" && settled(s), "failure after cancel");
		// Then: the chip stays with an explicit retry (the server may hold the record) and an enabled remove button.
		strictEqual(s.draft().items.length, 1);
		strictEqual(s.chip(0).remove.disabled, false);
		ok(s.chip(0).retry);
		// When: retry reuses the operation and the receipt arrives. Then: the record is discarded, never reselected.
		const second = gate<ReturnType<typeof receipt>>();
		s.port.select = second.hold;
		s.chip(0).retry?.onclick?.({});
		await second.reached();
		const bodies = selects(s).map(call => call.body as { operationId: string });
		strictEqual(bodies.length, 2);
		strictEqual(bodies[0]?.operationId, bodies[1]?.operationId);
		second.resolve(receipt());
		await s.until(() => s.draft().items.length === 0 || settled(s), "retry receipt");
		strictEqual(s.draft().items.length, 0);
		deepStrictEqual(s.selected, []);
		await s.idle();
		strictEqual(discards(s).length, 1);
	} },
	{ name: "removing a chip with a server record never leaves it behind, whatever the release returns", async run(m) {
		// Given: a ready chip whose record vanished (status answers attachment_not_found). When: removed. Then: gone at once, no release call, no notice.
		let gone = false;
		const lost = machine(m, { status: id => { if (gone) throw fail("attachment_not_found"); return readyStatus(id); } });
		await lost.open(); strictEqual(lost.key("Enter"), true);
		await lost.until(() => lost.item(0)?.state === "ready" && settled(lost), "ready chip");
		gone = true;
		lost.chip(0).remove.onclick?.({});
		strictEqual(lost.draft().items.length, 0);
		strictEqual(lost.api.ready(), true);
		await lost.idle();
		strictEqual(discards(lost).length, 0);
		strictEqual(lost.draft().notice, "");
		// Given: a record the server already shows as discarded. When: removed. Then: no release call, no notice.
		let released = false;
		const already = machine(m, { status: id => released ? { ...readyStatus(id, 3), state: "discarded", error: "discarded" } : readyStatus(id), discard: () => { throw fail("invalid_state"); } });
		await already.open(); strictEqual(already.key("Enter"), true);
		await already.until(() => already.item(0)?.state === "ready" && settled(already), "ready chip");
		released = true;
		already.chip(0).remove.onclick?.({});
		await already.idle();
		strictEqual(already.draft().items.length, 0);
		strictEqual(discards(already).length, 0);
		strictEqual(already.draft().notice, "");
		// Given: a release that keeps failing. When: removed. Then: the chip is gone, Send is free, the record was asked once, and one notice says so.
		const stuck = machine(m, { discard: () => { throw fail("attachment_cas_conflict"); } });
		await stuck.open(); strictEqual(stuck.key("Enter"), true);
		await stuck.until(() => stuck.item(0)?.state === "ready" && settled(stuck), "ready chip");
		stuck.chip(0).remove.onclick?.({});
		strictEqual(stuck.draft().items.length, 0);
		strictEqual(stuck.api.ready(), true);
		await stuck.idle();
		strictEqual(discards(stuck).length, 1);
		strictEqual(stuck.draft().notice, t("documents.discardFailed"));
		strictEqual(stuck.ui.note.textContent, t("documents.discardFailed"));
		strictEqual(stuck.ui.tray.children.length, 0);
		// Given: a removal during selection whose late receipt cannot be released. Then: no chip, no reselection, the same single notice.
		const held = gate<ReturnType<typeof receipt>>();
		const late = machine(m, { select: held.hold, discard: () => { throw fail("attachment_cas_conflict"); } });
		await late.open(); strictEqual(late.key("Enter"), true);
		await held.reached();
		late.chip(0).remove.onclick?.({});
		held.resolve(receipt());
		await late.until(() => late.draft().items.length === 0 || settled(late), "late receipt");
		await late.idle();
		strictEqual(late.draft().items.length, 0);
		deepStrictEqual(late.selected, []);
		strictEqual(discards(late).length, 1);
		strictEqual(late.draft().notice, t("documents.discardFailed"));
		strictEqual(late.api.ready(), true);
	} },
	{ name: "keys: IME, Shift, composing and inactive rows never select; Enter, Tab and arrows do", async run(m) {
		// Given: a menu with three selectable rows around one disabled row.
		const s = machine(m, { list: () => ({ entries: [file("a", "a.txt"), { entryToken: "x", name: "x.txt", kind: "disabled", selectable: false }, file("b", "b.txt"), file("c", "c.txt")] }) });
		await s.open();
		strictEqual(s.ui.input.getAttribute("aria-activedescendant"), "host-file-option-0");
		for (const extra of [K.ime, K.composing, K.shift]) strictEqual(s.key("Enter", extra), false);
		strictEqual(s.key("a"), false);
		strictEqual(selects(s).length, 0);
		strictEqual(s.api.visible, true);
		// Query composition: Enter is left alone and selects nothing; the menu stays.
		s.query().oncompositionstart?.({});
		strictEqual(s.api.composing, true);
		strictEqual(s.key("Enter"), false);
		strictEqual(selects(s).length, 0);
		s.query().oncompositionend?.({});
		strictEqual(s.api.composing, false);
		await s.idle();
		// Arrows walk selectable rows only, in both directions, with wrap-around.
		strictEqual(s.key("ArrowDown"), true); strictEqual(s.ui.input.getAttribute("aria-activedescendant"), "host-file-option-2");
		strictEqual(s.key("ArrowDown"), true); strictEqual(s.ui.input.getAttribute("aria-activedescendant"), "host-file-option-3");
		strictEqual(s.key("ArrowDown"), true); strictEqual(s.ui.input.getAttribute("aria-activedescendant"), "host-file-option-0");
		strictEqual(s.key("ArrowUp"), true); strictEqual(s.ui.input.getAttribute("aria-activedescendant"), "host-file-option-3");
		strictEqual(s.rows()[3]?.getAttribute("aria-selected"), "true");
		strictEqual(s.rows()[0]?.getAttribute("aria-selected"), "false");
		// Tab with an active row selects that row and is consumed.
		strictEqual(s.key("Tab"), true);
		strictEqual(selects(s).length, 1);
		strictEqual((selects(s)[0]?.body as { entryToken: string }).entryToken, "c");
		strictEqual(s.api.visible, false);
		await s.until(() => settled(s), "tab selection");
		strictEqual(s.item(0)?.state, "ready");
		// Escape closes and is consumed; Tab without an active row closes unconsumed; Enter on an empty menu is consumed and selects nothing.
		await s.open();
		strictEqual(s.key("Escape"), true);
		strictEqual(s.api.visible, false);
		const empty = machine(m, { list: () => ({ entries: [] }) });
		await empty.open();
		strictEqual(empty.key("Tab"), false);
		strictEqual(empty.api.visible, false);
		await empty.open();
		strictEqual(empty.key("Enter"), true);
		strictEqual(selects(empty).length, 0);
		strictEqual(empty.api.visible, true);
	} },
	{ name: "unknown codes show the generic bilingual message and never the raw code", async run(m) {
		// Given: a server whose codes are not in the dictionary, for a row, a selection and a listing.
		const CODE = "zz_unknown_code_9f";
		const s = machine(m, {
			list: () => ({ entries: [file("a", "a.txt"), { entryToken: "x", name: "x.txt", kind: "disabled", selectable: false, reason: `${CODE}_row` }] }),
			select: () => { throw fail(CODE); },
		});
		await s.open();
		const row = s.rows()[1]!;
		strictEqual(row.text.includes(CODE), false);
		strictEqual(row.children[1]?.textContent, t("documents.disabled"));
		strictEqual(s.rows()[0]?.children.length, 1);
		strictEqual(s.key("Enter"), true);
		strictEqual(selects(s).length, 1);
		await s.until(() => s.item(0)?.state === "error" && settled(s), "unknown failure");
		// Then: the chip and the note carry the shipped generic text, not the code.
		strictEqual(s.chip(0).text.includes(CODE), false);
		ok(s.chip(0).text.includes(t("documents.unknownError")));
		strictEqual(s.ui.note.textContent, t("documents.unknownError"));
		// A known code keeps its own translation.
		const known = machine(m, { select: () => { throw fail("file_changed"); } });
		await known.open();
		strictEqual(known.key("Enter"), true);
		await known.until(() => known.item(0)?.state === "error" && settled(known), "known failure");
		ok(known.chip(0).text.includes(t("documents.file_changed")));
		strictEqual(known.chip(0).text.includes(t("documents.unknownError")), false);
		// A listing failure shows the same generic text in the menu status.
		const listing = machine(m, { list: () => { throw fail(`${CODE}_list`); } });
		await listing.open();
		strictEqual(listing.status().textContent, t("documents.unknownError"));
		// The generic text exists in both languages as different text, and neither is the key.
		const before = getLanguage(), texts = new Map<string, string>();
		try { for (const lang of ["en", "ko"] as const) { ok(setLanguage(lang, noDom)); texts.set(lang, t("documents.unknownError")); } }
		finally { setLanguage(before, noDom); }
		ok(texts.get("en")!.length > 0 && texts.get("ko")!.length > 0);
		ok(texts.get("en") !== texts.get("ko"));
		ok(texts.get("en") !== "documents.unknownError" && texts.get("ko") !== "documents.unknownError");
	} },
	{ name: "closing the menu removes the textbox controls and the popup combobox", async run(m) {
		// Given: an open menu with an active row.
		const s = machine(m);
		await s.open();
		strictEqual(s.ui.input.getAttribute("aria-autocomplete"), "list");
		strictEqual(s.ui.input.getAttribute("aria-controls"), "host-file-list");
		strictEqual(s.ui.input.getAttribute("aria-activedescendant"), "host-file-option-0");
		const combo = s.query();
		strictEqual(combo.getAttribute("role"), "combobox");
		strictEqual(combo.getAttribute("aria-expanded"), "true");
		strictEqual(combo.getAttribute("aria-controls"), "host-file-list");
		strictEqual(combo.getAttribute("aria-activedescendant"), "host-file-option-0");
		strictEqual(s.rows()[0]?.parent?.getAttribute("role"), "listbox");
		strictEqual(s.rows()[0]?.getAttribute("role"), "option");
		strictEqual(s.rows()[0]?.getAttribute("aria-selected"), "true");
		strictEqual(s.ui.button.getAttribute("aria-expanded"), "true");
		strictEqual(s.ui.menu.hidden, false);
		// When: Escape closes it. Then: the textarea is a plain textbox again and no popup combobox remains.
		strictEqual(s.key("Escape"), true);
		strictEqual(s.api.visible, false);
		strictEqual(s.api.composing, false);
		strictEqual(s.ui.menu.hidden, true);
		strictEqual(s.ui.menu.children.length, 0);
		strictEqual(s.ui.menu.querySelectorAll("[role=combobox]").length, 0);
		strictEqual(s.ui.input.hasAttribute("aria-controls"), false);
		strictEqual(s.ui.input.hasAttribute("aria-activedescendant"), false);
		strictEqual(s.ui.input.getAttribute("aria-autocomplete"), "list");
		strictEqual(s.ui.button.getAttribute("aria-expanded"), "false");
		// Reopening restores the references, and Enter then selects: closing left no composition flag behind.
		await s.open();
		strictEqual(s.ui.input.getAttribute("aria-controls"), "host-file-list");
		strictEqual(s.ui.input.getAttribute("aria-activedescendant"), "host-file-option-0");
		strictEqual(s.key("Enter"), true);
		strictEqual(s.draft().items.length, 1);
		strictEqual(s.ui.input.hasAttribute("aria-controls"), false);
		await s.until(() => settled(s), "selection after reopen");
		strictEqual(s.item(0)?.state, "ready");
	} },
	{ name: "a late listing after close does not reopen or repaint the menu", async run(m) {
		// Given: a listing request that answers only after the menu closed.
		const held = gate<{ entries: unknown[] }>();
		const s = machine(m, { list: held.hold });
		const opening = s.open();
		await held.reached();
		s.api.close();
		held.resolve({ entries: [file("late", "late.txt")] });
		await opening;
		strictEqual(s.api.visible, false);
		strictEqual(s.ui.menu.hidden, true);
		strictEqual(s.ui.menu.children.length, 0);
		strictEqual(s.ui.input.hasAttribute("aria-controls"), false);
	} },
	{ name: "a late receipt stays with its own draft after a conversation switch", async run(m) {
		// Given: a selection in conversation A that answers after the owner moved to B.
		const held = gate<ReturnType<typeof receipt>>();
		const s = machine(m, { select: held.hold });
		await s.open();
		strictEqual(s.key("Enter"), true);
		strictEqual(selects(s).length, 1);
		await held.reached();
		const a = s.draft();
		s.setConv("B");
		s.api.close();
		s.api.render();
		strictEqual(s.ui.tray.children.length, 0);
		held.resolve(receipt());
		await s.until(() => a.items[0]?.busy === false, "late receipt in A");
		strictEqual(a.items[0]?.state, "ready");
		deepStrictEqual(s.selected, ["A"]);
		strictEqual(s.draft().items.length, 0);
		strictEqual(a.items.length, 1);
		strictEqual(s.ui.tray.children.length, 0);
		strictEqual(s.api.ready(), true);
	} },
];

/** One-line regions of the state machine; every candidate is killed by MACHINE_GUARDS (see the mutation evidence). */
export const MACHINE_REGIONS: readonly MutationRegion[] = [
	{ file: "web/attachments.js", anchor: "return t(key) === key ?", lines: 1 },
	{ file: "web/attachments.js", anchor: "ui.menu.hidden = true; ui.menu.replaceChildren();", lines: 2 },
	{ file: "web/attachments.js", anchor: "if (draft.notice === reason(item.error)) draft.notice", lines: 1 },
	{ file: "web/attachments.js", anchor: "if (!item.id) { if (!item.busy) forget", lines: 1 },
	{ file: "web/attachments.js", anchor: "if (item.removed || !draft.items.includes(item))", lines: 1 },
	{ file: "web/attachments.js", anchor: 'if (latest.state === "discarded") return;', lines: 1 },
	{ file: "web/attachments.js", anchor: 'if ((e?.code ?? e?.message) === "attachment_not_found") return;', lines: 1 },
	{ file: "web/attachments.js", anchor: "if (!entry.selectable) row.append", lines: 1 },
	{ file: "web/attachments.js", anchor: "!!draft.submission || !!(item.removed && item.busy)", lines: 1 },
	{ file: "web/attachments.js", anchor: "if (composing || queryComposing || ev.isComposing", lines: 1 },
	{ file: "web/attachments.js", anchor: 'if (ev.key === "Escape") { close(); return true; }', lines: 1 },
	{ file: "web/attachments.js", anchor: 'if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {', lines: 3 },
	{ file: "web/attachments.js", anchor: 'if (ev.key === "Tab" && (picker.loading || picker.index < 0))', lines: 1 },
	{ file: "web/attachments.js", anchor: 'if (ev.key === "Enter" || ev.key === "Tab") {', lines: 1 },
];
