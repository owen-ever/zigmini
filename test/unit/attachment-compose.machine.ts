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
	/** Layout stand-ins: a rect for measurement and an offsetParent that is null while the element is not displayed. */
	rect = { top: 0, left: 0, width: 0, height: 0 };
	offsetParent: FakeElement | null = null;
	readonly style = { props: new Map<string, string>(), setProperty(name: string, value: string): void { this.props.set(name, value); }, getPropertyValue(name: string): string { return this.props.get(name) ?? ""; } };
	get parentElement(): FakeElement | null { return this.parent; }
	getBoundingClientRect(): { top: number; left: number; width: number; height: number } { return this.rect; }
	onclick: Handler | null = null; oninput: Handler | null = null; onchange: Handler | null = null; onkeydown: Handler | null = null;
	onpointerdown: Handler | null = null; oncompositionstart: Handler | null = null; oncompositionend: Handler | null = null; onkeyup: Handler | null = null;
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
	dispatchEvent<E extends { readonly type: string }>(ev: E): boolean {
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

export const GRANT1 = "00000000-0000-4000-8000-00000000000a";
/** One granted document as the sent message carries it (plan line 184). */
export const DOC = { id: ID1, grantId: GRANT1, name: "report.txt", format: "txt", bytes: 3, sha256: "a".repeat(64), readMode: "text" };
export const boundStatus = (id = ID1, state = "bound") => ({ ...readyStatus(id, 3), state });
export const revokeReceipt = (over: Record<string, unknown> = {}) => ({ grantId: GRANT1, revision: 2, pendingDelivery: "cancelled", limits: ["model_context_already_supplied", "downloaded_copies", "user_derived_outputs", "committed_collaboration_copies"], ...over });
export interface SentPort { status?: (id: string, call: number) => unknown; revoke?: (id: string, body: unknown) => unknown; confirm?: (text: string) => boolean; }
export interface SentRow { readonly el: FakeElement; readonly link: FakeElement | undefined; readonly revoke: FakeElement | undefined; readonly text: string; }
export interface SentBlock { readonly list: FakeElement; readonly calls: Call[]; readonly confirms: string[]; row(index: number): SentRow; idle(): Promise<void>; }
/** Renders a sent message's document block over the fake DOM with a synthetic request port and a scripted confirm dialog. */
export function sentBlock(m: Module, documents: unknown[], port: SentPort = {}): SentBlock {
	installDom();
	const calls: Call[] = [], confirms: string[] = [], idlers: Array<() => void> = [];
	let pending = 0, statusCalls = 0;
	const list = m.sentDocumentBlock(documents, {
		confirm: text => { confirms.push(text); return port.confirm ? port.confirm(text) : true; },
		request: async (path, body) => {
			pending++; calls.push({ path, body });
			try {
				const match = /^\/api\/attachments\/([^/]+)(?:\/(revoke))?$/.exec(path);
				if (!match) throw fail("unexpected_path");
				const id = decodeURIComponent(match[1]!);
				if (match[2] === "revoke") return await (port.revoke ?? (() => revokeReceipt()))(id, body);
				return await (port.status ?? ((status: string) => boundStatus(status)))(id, ++statusCalls);
			} finally { pending--; if (pending === 0) for (const idler of idlers.splice(0)) idler(); }
		},
	}) as unknown as FakeElement;
	return {
		list, calls, confirms,
		row(index) {
			const el = list.children[index];
			if (!el) throw new AssertionError({ message: "missing_row" });
			return { el, link: el.children.find(c => c.tagName === "A"), revoke: el.children.find(c => c.tagName === "BUTTON"), text: el.text };
		},
		async idle() {
			do {
				if (pending > 0) await bounded(new Promise<void>(res => idlers.push(res)), "requests settled");
				await new Promise(res => setTimeout(res, 0));
			} while (pending > 0);
		},
	};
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
	let rewriting = false;
	const waiters: Array<() => void> = [], idlers: Array<() => void> = [];
	const port: Port = {
		picker: () => ({ pickerId: "picker-1", currentDirectoryToken: "dir-root", rootEntries: [] }),
		// The Mac filter keeps names containing the query; this one starts with it, so the prefix rule keeps it too.
		list: body => ({ entries: [file("entry-a", `${body.query ?? ""}a.txt`)] }),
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
		// The composer's rewrite as web/app.js does it: replace the span (or insert at the caret), then the input event.
		// A rewrite that triggers another rewrite would loop in a real input box too; the fake drops the nested one, so
		// such a loop shows as a wrong input or listing (an assertion) instead of a stack overflow outside any test.
		rewrite: (span, text) => {
			if (rewriting) return;
			rewriting = true;
			try {
				const value = ui.input.value, start = span?.start ?? ui.input.selectionStart ?? 0, end = span?.end ?? start;
				ui.input.value = value.slice(0, start) + text + value.slice(end); ui.input.selectionStart = start + text.length;
				api.input();
			} finally { rewriting = false; }
		},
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
		async open(text = "@") { ui.input.value = text; ui.input.selectionStart = text.length; await api.open(); },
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
/** Four settled chips and a refused fifth pick: the limit notice is showing and the menu is still open. */
async function atTheLimit(m: Module): Promise<Machine> {
	let n = 0;
	const ids = Array.from({ length: 5 }, (_, i) => `00000000-0000-4000-8000-00000000000${i + 1}`);
	const s = machine(m, { list: () => ({ entries: ids.map((_, i) => file(`e${i}`, `${i}.txt`)) }), select: () => receipt(ids[n++]!) });
	for (let i = 0; i < 5; i++) {
		await s.open();
		strictEqual(s.key("Enter"), true);
		await s.until(() => s.draft().items.every(item => item.busy === false), `selection ${i}`);
	}
	strictEqual(s.draft().items.length, 4);
	return s;
}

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
		// The selector text was consumed once, when the row was chosen; the late receipt rewrites nothing.
		deepStrictEqual(s.selected, ["A"]);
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
		// One hand-over at the choice; neither the failure nor the retried receipt touches the text again.
		deepStrictEqual(s.selected, ["A"]);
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
		deepStrictEqual(late.selected, ["A"]);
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
		const row = s.rows()[1];
		ok(row, "refused row listed");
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
	{ name: "the key that ends an IME composition only finishes it; a later separate Enter selects", async run(m) {
		// Given: "@보고서" typed through an IME; the last syllable is still composing, so the menu is closed.
		const compose = async (s: Machine) => {
			s.ui.input.value = "@보고"; s.ui.input.selectionStart = 3;
			s.api.composition(true);
			strictEqual(s.api.visible, false);
			s.ui.input.value = "@보고서"; s.ui.input.selectionStart = 4;
		};
		const keyup = (s: Machine, key: string) => s.ui.input.dispatchEvent({ type: "keyup", key });
		// Safari order (WebKit 165004): compositionend first, then the committing keydown with isComposing false and keyCode 13,
		// after the listing already arrived (the race the owner hit). Then: that Enter is consumed and selects nothing.
		const s = machine(m);
		await compose(s);
		s.api.composition(false);
		await s.idle();
		strictEqual(s.api.visible, true);
		strictEqual(s.ui.input.getAttribute("aria-activedescendant"), "host-file-option-0");
		strictEqual(s.key("Enter", { keyCode: 13 }), true);
		strictEqual(selects(s).length, 0);
		strictEqual(s.draft().items.length, 0);
		strictEqual(s.api.visible, true);
		keyup(s, "Enter");
		// When: a later, separate Enter arrives. Then: it selects as designed.
		strictEqual(s.key("Enter", { keyCode: 13 }), true);
		strictEqual(selects(s).length, 1);
		// Chrome on macOS with Korean input: keydown 229 (composing) -> compositionend -> second keydown 13 -> keyup.
		const k = machine(m);
		await compose(k);
		strictEqual(k.key("Enter", { keyCode: 229, isComposing: true }), false);
		k.api.composition(false);
		await k.idle();
		strictEqual(k.key("Enter", { keyCode: 13 }), true);
		strictEqual(selects(k).length, 0);
		keyup(k, "Enter");
		strictEqual(k.key("Enter", { keyCode: 13 }), true);
		strictEqual(selects(k).length, 1);
		// Spec order (Chrome, Edge, Firefox): keydown 229 -> compositionend -> keyup; the next Enter selects.
		const c = machine(m);
		await compose(c);
		strictEqual(c.key("Enter", { keyCode: 229, isComposing: true }), false);
		c.api.composition(false);
		await c.idle();
		keyup(c, "Enter");
		strictEqual(c.key("Enter", { keyCode: 13 }), true);
		strictEqual(selects(c).length, 1);
		// A composition ended by Space in the inverted order: the trailing Space passes through, its keyup releases the guard.
		const sp = machine(m);
		await compose(sp);
		sp.api.composition(false);
		await sp.idle();
		strictEqual(sp.key(" ", { keyCode: 32 }), false);
		strictEqual(sp.api.visible, true);
		keyup(sp, " ");
		strictEqual(sp.key("Enter", { keyCode: 13 }), true);
		strictEqual(selects(sp).length, 1);
		// A composition ended without any keyup (mouse commit): the next distinct keydown releases the guard.
		const mouse = machine(m);
		await compose(mouse);
		mouse.api.composition(false);
		await mouse.idle();
		strictEqual(mouse.key("a", { keyCode: 65 }), false);
		strictEqual(mouse.api.visible, true);
		strictEqual(mouse.key("Enter", { keyCode: 13 }), true);
		strictEqual(selects(mouse).length, 1);
		// Focus leaving the textarea releases the guard as well.
		const away = machine(m);
		await compose(away);
		away.api.composition(false);
		await away.idle();
		away.ui.input.dispatchEvent({ type: "blur" });
		strictEqual(away.key("Enter", { keyCode: 13 }), true);
		strictEqual(selects(away).length, 1);
		// Tab as the committing key closes the menu without selecting and is not consumed (focus may move).
		const tb = machine(m);
		await compose(tb);
		tb.api.composition(false);
		await tb.idle();
		strictEqual(tb.key("Tab", { keyCode: 9 }), false);
		strictEqual(selects(tb).length, 0);
		strictEqual(tb.api.visible, false);
		// A new composition clears any stale guard: Enter during it is still ignored, its own ending is guarded again.
		const again = machine(m);
		await compose(again);
		again.api.composition(false);
		again.api.composition(true);
		strictEqual(again.key("Enter", { keyCode: 229, isComposing: true }), false);
		again.api.composition(false);
		await again.idle();
		strictEqual(again.key("Enter", { keyCode: 13 }), true);
		strictEqual(selects(again).length, 0);
	} },
	{ name: "with no @ flow the key that ends an IME composition is left alone, so Enter still sends", async run(m) {
		const plain = (s: Machine) => { s.ui.input.value = "안녕하세"; s.ui.input.selectionStart = 4; s.api.composition(true); s.ui.input.value = "안녕하세요"; s.ui.input.selectionStart = 5; };
		const at = (s: Machine) => { s.ui.input.value = "@보고"; s.ui.input.selectionStart = 3; s.api.composition(true); s.ui.input.value = "@보고서"; s.ui.input.selectionStart = 4; };
		// Given: an ordinary message whose last syllable is composing; no @ query, no menu. Safari order: compositionend, then
		// the committing Enter with isComposing false. Then: key() leaves it alone, so app.js sends exactly as before.
		const s = machine(m);
		plain(s);
		s.api.composition(false);
		await s.idle();
		strictEqual(s.api.visible, false);
		strictEqual(s.key("Enter", { keyCode: 13 }), false);
		strictEqual(s.calls.length, 0);
		// Chrome on macOS with Korean input: keydown 229 -> compositionend -> keydown 13; the second keydown is left alone too.
		const k = machine(m);
		plain(k);
		strictEqual(k.key("Enter", { keyCode: 229, isComposing: true }), false);
		k.api.composition(false);
		await k.idle();
		strictEqual(k.key("Enter", { keyCode: 13 }), false);
		strictEqual(k.calls.length, 0);
		// An @ query that cannot open a picker (host files unsupported) owns no keys either.
		const off = machine(m);
		off.api.snapshot({ capabilities: {} });
		at(off);
		off.api.composition(false);
		await off.idle();
		strictEqual(off.api.visible, false);
		strictEqual(off.key("Enter", { keyCode: 13 }), false);
		// A picker that failed to open closed the menu before the trailing keydown: that Enter is left alone.
		const failed = machine(m, { picker: () => { throw fail("picker_failed"); } });
		at(failed);
		failed.api.composition(false);
		await failed.idle();
		strictEqual(failed.api.visible, false);
		strictEqual(failed.key("Enter", { keyCode: 13 }), false);
		// While the @ listing is still pending the flow owns the keys: the committing Enter is consumed, the later one selects.
		const held = gate<{ entries: unknown[] }>();
		const pending = machine(m, { list: held.hold });
		at(pending);
		pending.api.composition(false);
		await held.reached();
		strictEqual(pending.api.visible, true);
		strictEqual(pending.key("Enter", { keyCode: 13 }), true);
		held.resolve({ entries: [file("entry-a", "보고서.txt")] });
		await pending.idle();
		strictEqual(selects(pending).length, 0);
		pending.ui.input.dispatchEvent({ type: "keyup", key: "Enter" });
		strictEqual(pending.key("Enter", { keyCode: 13 }), true);
		strictEqual(selects(pending).length, 1);
		// A rolled-over letter keyup between compositionend and the committing Enter does not release the guard.
		const roll = machine(m);
		at(roll);
		roll.api.composition(false);
		await roll.idle();
		roll.ui.input.dispatchEvent({ type: "keyup", key: "ㅓ" });
		strictEqual(roll.key("Enter", { keyCode: 13 }), true);
		strictEqual(selects(roll).length, 0);
		roll.ui.input.dispatchEvent({ type: "keyup", key: "Enter" });
		strictEqual(roll.key("Enter", { keyCode: 13 }), true);
		strictEqual(selects(roll).length, 1);
	} },
	{ name: "rows render in the shared menu idiom: one name span titled with the full name, directories marked, reasons as descriptions", async run(m) {
		// Given: a listing with a directory, a plain file and a disabled entry.
		const s = machine(m, { list: () => ({ entries: [{ entryToken: "d", name: "Documents", kind: "directory", selectable: true }, file("f", "분석 보고서.pdf"), { entryToken: "x", name: "linked.txt", kind: "disabled", selectable: false, reason: "symlink_not_allowed" }] }) });
		await s.open();
		const [dir, doc, link] = s.rows();
		strictEqual(dir?.children.length, 1);
		strictEqual(dir?.children[0]?.textContent, "Documents/");
		strictEqual(dir?.children[0]?.title, "Documents");
		strictEqual(doc?.children.length, 1);
		strictEqual(doc?.children[0]?.textContent, "분석 보고서.pdf");
		strictEqual(doc?.children[0]?.title, "분석 보고서.pdf");
		strictEqual(link?.children.length, 2);
		strictEqual(link?.children[1]?.tagName, "SMALL");
		strictEqual(link?.children[1]?.textContent, t("documents.entry.symlink_not_allowed"));
		strictEqual(link?.getAttribute("aria-disabled"), "true");
		// Then: the panel keeps its three regions in order (path note, listbox, status) and the status is empty while rows exist.
		strictEqual(s.ui.menu.children.length, 3);
		strictEqual(s.ui.menu.children[1]?.id, "host-file-list");
		strictEqual(s.status().textContent, "");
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
	{ name: "a refused row names its own entry reason, never the gateway-wide unsupported text or a raw code", async run(m) {
		// Given: a refused row for every reason the Mac selector emits, plus one reason the dictionary does not know.
		const refused = (token: string, reason: string) => ({ entryToken: token, name: `${token}.bin`, kind: "disabled", selectable: false, reason });
		const codes = ["unsupported", "size_limit", "hardlink", "nonregular", "host_access_denied", "symlink_not_allowed"];
		const s = machine(m, { list: () => ({ entries: [...codes.map(code => refused(code, code)), refused("odd", "mystery_reason")] }) });
		await s.open();
		const rows = s.rows();
		// Then: each row carries its own entry reason, which is neither the gateway-wide sentence nor a code or key.
		codes.forEach((code, i) => {
			const small = rows[i]?.children[1];
			strictEqual(small?.tagName, "SMALL", code);
			strictEqual(small?.textContent, t(`documents.entry.${code}`), code);
			ok(small?.textContent !== t("documents.unsupported"), code);
			ok(small?.textContent !== code && small?.textContent !== `documents.entry.${code}`, code);
		});
		strictEqual(rows[codes.length]?.children[1]?.textContent, t("documents.disabled"));
		// And: both languages know every entry reason.
		const before = getLanguage();
		try { for (const lang of ["en", "ko"] as const) { ok(setLanguage(lang, noDom)); for (const code of codes) ok(t(`documents.entry.${code}`) !== `documents.entry.${code}`, `${lang} ${code}`); } }
		finally { setLanguage(before, noDom); }
	} },
	{ name: "the @ path walks folders from home: a folder row writes its path, the text after the last slash filters names by prefix", async run(m) {
		// Given: home holds a Documents folder; the fake filters by substring in one folder, as the Mac selector does.
		const docs = { entryToken: "dir-docs", name: "Documents", kind: "directory", selectable: true };
		const folders: Record<string, unknown[]> = {
			// A folder whose name only contains "Documents" comes first: the walk must take the exact name, never it.
			"dir-home": [{ entryToken: "dir-arch", name: "Documents archive", kind: "directory", selectable: true }, docs, file("n", "notes.txt"), file("h", ".hidden")],
			"dir-docs": [file("r1", "report.pdf"), file("r2", "Readme.md"), file("c", "core.txt")],
		};
		const port = {
			picker: () => ({ pickerId: "picker-1", currentDirectoryToken: "dir-root", rootEntries: [{ name: "Computer", entryToken: "dir-root" }, { name: "Home", entryToken: "dir-home" }] }),
			list: (body: Record<string, unknown>) => ({ entries: (folders[body.directoryToken as string] ?? []).filter(e => (e as { name: string }).name.toLowerCase().includes(String(body.query).toLowerCase())) }),
		};
		const s = machine(m, port);
		const lists = (x: Machine) => x.calls.filter(c => c.path.endsWith("/list")).map(c => c.body as Record<string, unknown>);
		const names = (x: Machine) => x.rows().map(row => row.text);
		// When: only "@" is typed. Then: the home folder lists (never the Computer root), hidden names stay out.
		await s.open("@");
		deepStrictEqual(lists(s).at(-1), { directoryToken: "dir-home", query: "", showHidden: false });
		deepStrictEqual(names(s), ["Documents archive/", "Documents/", "notes.txt", ".hidden"]);
		strictEqual(s.ui.menu.children[0]?.textContent, "~/");
		strictEqual(s.key("ArrowDown"), true);
		// When: Enter picks the folder row. Then: the selector becomes its path and the folder lists; nothing is selected.
		strictEqual(s.key("Enter"), true);
		await s.idle();
		strictEqual(s.ui.input.value, "@Documents/");
		strictEqual(selects(s).length, 0);
		deepStrictEqual(lists(s).at(-1), { directoryToken: "dir-docs", query: "", showHidden: false });
		strictEqual(s.ui.menu.children[0]?.textContent, "~/Documents/");
		// When: a name start is typed after the slash. Then: only names starting with it remain, in any letter case.
		await s.open("@Documents/re");
		deepStrictEqual(lists(s).at(-1), { directoryToken: "dir-docs", query: "re", showHidden: false });
		deepStrictEqual(names(s), ["report.pdf", "Readme.md"]);
		// A typed path from a fresh menu walks each folder by its exact name; a leading "~" is home.
		const typed = machine(m, port);
		await typed.open("@~/Documents/co");
		deepStrictEqual(lists(typed), [{ directoryToken: "dir-home", query: "Documents", showHidden: false }, { directoryToken: "dir-docs", query: "co", showHidden: false }]);
		deepStrictEqual(names(typed), ["core.txt"]);
		// A dot start shows hidden names; a folder that does not exist says so in words and lists nothing.
		await typed.open("@.h");
		deepStrictEqual(lists(typed).at(-1), { directoryToken: "dir-home", query: ".h", showHidden: true });
		deepStrictEqual(names(typed), [".hidden"]);
		await typed.open("@Missing/");
		deepStrictEqual(names(typed), []);
		strictEqual(typed.status().textContent?.startsWith(t("documents.folder_not_found")), true);
		ok(t("documents.folder_not_found") !== "documents.folder_not_found");
		// A typed folder on a later page of its parent is still found: the walk follows the parent's next pages.
		const paged = machine(m, {
			picker: port.picker,
			list: body => body.directoryToken === "dir-deep" ? { entries: [file("z", "zz.txt")] }
				: body.cursor === "page-2" ? { entries: [{ entryToken: "dir-deep", name: "Deep", kind: "directory", selectable: true }] }
				: { entries: [], nextCursor: "page-2" },
		});
		await paged.open("@Deep/");
		deepStrictEqual(names(paged), ["zz.txt"]);
	} },
	{ name: "the Mac files button types the selector, so it opens the same home listing as typing @", async run(m) {
		// Given: a draft with text and the caret after a word. When: the button is used. Then: " @" is typed and home lists.
		const s = machine(m, { picker: () => ({ pickerId: "p", currentDirectoryToken: "dir-root", rootEntries: [{ name: "Home", entryToken: "dir-home" }] }) });
		s.ui.input.value = "hello"; s.ui.input.selectionStart = 5;
		// The button must never throw: a crash is reported as the failed expectation it is.
		await s.api.open(null).catch((e: unknown) => { throw new AssertionError({ message: `button_open_threw: ${String(e)}` }); });
		await s.idle();
		strictEqual(s.ui.input.value, "hello @");
		strictEqual(s.api.visible, true);
		deepStrictEqual(s.calls.filter(c => c.path.endsWith("/list")).at(-1)?.body, { directoryToken: "dir-home", query: "", showHidden: false });
		// At the start of the input or after a space no extra space is typed.
		for (const [before, after] of [["", "@"], ["hi ", "hi @"]]) {
			const b = machine(m);
			b.ui.input.value = before!; b.ui.input.selectionStart = before!.length;
			await b.api.open(null);
			await b.idle();
			strictEqual(b.ui.input.value, after);
		}
	} },
	{ name: "the menus are lifted above the visible tray and notice by their measured height", async run(m) {
		// Given: the composer hosting the menu, with the tray 100px and the notice 30px above its top edge.
		const s = machine(m);
		const composer = new FakeElement("form"); composer.append(s.ui.menu);
		composer.rect.top = 800; s.ui.tray.rect.top = 700; s.ui.note.rect.top = 770;
		s.ui.tray.offsetParent = composer; s.ui.note.offsetParent = composer;
		s.api.render();
		strictEqual(composer.style.getPropertyValue("--menu-lift"), "100px");
		// When: the tray empties (not displayed, so no offsetParent), only the notice lifts the menu.
		s.ui.tray.offsetParent = null; s.api.render();
		strictEqual(composer.style.getPropertyValue("--menu-lift"), "30px");
		// When: nothing stands above the composer, the menu sits at its usual place.
		s.ui.note.offsetParent = null; s.api.render();
		strictEqual(composer.style.getPropertyValue("--menu-lift"), "0px");
		// And: opening the menu measures again, so chips added since are never covered.
		s.ui.tray.offsetParent = composer; s.ui.tray.rect.top = 760;
		await s.open();
		strictEqual(composer.style.getPropertyValue("--menu-lift"), "40px");
	} },
	{ name: "the typed selector is consumed when a row is chosen, so a late receipt cannot touch text typed after it", async run(m) {
		// Given: a bare "@" selection whose receipt is held.
		const held = gate<ReturnType<typeof receipt>>();
		const s = machine(m, { select: held.hold });
		await s.open("@");
		strictEqual(s.key("Enter"), true);
		// Then: the selector text is handed over before any receipt.
		deepStrictEqual(s.spans, [{ start: 0, end: 1, query: "", raw: "@" }]);
		await held.reached();
		// When: the owner types a new selector where the old one stood and the receipt arrives late.
		s.ui.input.value = "@x"; s.ui.input.selectionStart = 2;
		held.resolve(receipt());
		await s.until(() => settled(s), "late receipt");
		// Then: nothing is handed over a second time and the fresh text is intact.
		strictEqual(s.spans.length, 1);
		strictEqual(s.ui.input.value, "@x");
		strictEqual(s.item(0)?.state, "ready");
	} },
	{ name: "revoke is a separate owner action: confirm, then the grant is revoked at its revision and the sent chip shows the revoked state and the caveat", async run(m) {
		// Given: a sent message with one granted document.
		const b = sentBlock(m, [DOC]);
		const before = b.row(0);
		strictEqual(before.link?.textContent, DOC.name);
		strictEqual(before.revoke?.textContent, t("documents.revoke"));
		strictEqual(before.revoke?.getAttribute("aria-label"), t("documents.revokeLabel", { name: DOC.name }));
		ok(before.text.includes(t("documents.text")));
		// When: the owner confirms the revocation.
		before.revoke?.onclick?.({});
		deepStrictEqual(b.confirms, [t("documents.revokeConfirm", { name: DOC.name })]);
		await b.idle();
		// Then: the current state was read first, and the grant was revoked at its revision.
		deepStrictEqual(b.calls.map(c => c.path), [`/api/attachments/${ID1}`, `/api/attachments/${ID1}/revoke`]);
		deepStrictEqual(b.calls[1]?.body, { grantId: GRANT1, expectedRevision: 1 });
		// And: the chip stays with the message as unavailable, without a download link or a second revoke, and names what is not taken back.
		const after = b.row(0);
		strictEqual(after.link, undefined); strictEqual(after.revoke, undefined);
		ok(after.text.includes(DOC.name));
		ok(after.text.includes(t("documents.revoked")));
		ok(after.text.includes(t("documents.delivery.cancelled")));
		ok(after.text.includes(t("documents.revokeCaveat")));
	} },
	{ name: "a declined confirmation or an already revoked grant changes nothing on the server", async run(m) {
		// Given: the owner declines.
		const declined = sentBlock(m, [DOC], { confirm: () => false });
		declined.row(0).revoke?.onclick?.({});
		await declined.idle();
		deepStrictEqual(declined.calls, []);
		ok(declined.row(0).link); strictEqual(declined.row(0).revoke?.disabled, false);
		// Given: a grant already revoked elsewhere; the state says so before any revoke is posted.
		const revoked = sentBlock(m, [DOC], { status: id => boundStatus(id, "revoked") });
		revoked.row(0).revoke?.onclick?.({});
		await revoked.idle();
		deepStrictEqual(revoked.calls.map(c => c.path), [`/api/attachments/${ID1}`]);
		strictEqual(revoked.row(0).revoke, undefined);
		ok(revoked.row(0).text.includes(t("documents.revoked")));
		ok(revoked.row(0).text.includes(t("documents.revokeCaveat")));
		// Given: the grant moved under the owner's hand (409 conflict): the state is read again and shown, never guessed.
		const raced = sentBlock(m, [DOC], { status: (id, call) => boundStatus(id, call === 1 ? "bound" : "revoked"), revoke: () => { throw fail("attachment_cas_conflict"); } });
		raced.row(0).revoke?.onclick?.({});
		await raced.idle();
		deepStrictEqual(raced.calls.map(c => c.path), [`/api/attachments/${ID1}`, `/api/attachments/${ID1}/revoke`, `/api/attachments/${ID1}`]);
		strictEqual(raced.row(0).revoke, undefined);
		ok(raced.row(0).text.includes(t("documents.revoked")));
	} },
	{ name: "every revoke error the API defines is shown in words, never as a raw code, and the action stays available unless the file is gone", async run(m) {
		// Given: each answer the revoke route can give that leaves the grant in place.
		const retryable = ["attachment_not_found", "attachment_scope_mismatch", "attachment_owner_inactive", "attachment_provider_invalid", "attachment_cas_conflict", "invalid_input", "HTTP 500"];
		for (const code of retryable) {
			const b = sentBlock(m, [DOC], { revoke: () => { throw fail(code); } });
			b.row(0).revoke?.onclick?.({});
			await b.idle();
			const row = b.row(0);
			ok(!row.text.includes(code), code);
			const expected = ["invalid_input", "HTTP 500"].includes(code) ? t("documents.unknownError") : t(`documents.${code}`);
			ok(expected !== `documents.${code}` && row.text.includes(expected), `${code} -> ${expected}`);
			ok(row.link, code); strictEqual(row.revoke?.disabled, false, code);
		}
		// Given: answers that say the file is gone for good: the chip settles as unavailable with no further action.
		for (const code of ["attachment_tombstoned", "attachment_reference_unavailable", "attachment_revoked"]) {
			const b = sentBlock(m, [DOC], { revoke: () => { throw fail(code); } });
			b.row(0).revoke?.onclick?.({});
			await b.idle();
			const row = b.row(0);
			ok(row.text.includes(t(`documents.${code}`)) && !row.text.includes(code), code);
			strictEqual(row.revoke, undefined, code); strictEqual(row.link, undefined, code);
		}
	} },
	{ name: "after a reload a grant the server reports revoked renders unavailable at once: no link, no revoke action, no request", async run(m) {
		// Given: history replayed after a reload, where the message carries grantRevoked for its own grant.
		const b = sentBlock(m, [{ ...DOC, grantRevoked: true }]);
		const row = b.row(0);
		strictEqual(row.link, undefined); strictEqual(row.revoke, undefined);
		ok(row.text.includes(DOC.name) && row.text.includes(t("documents.revoked")) && row.text.includes(t("documents.revokeCaveat")));
		strictEqual(row.el.className, "document-chip revoked");
		deepStrictEqual(b.calls, []);
	} },
	{ name: "grants of the same file render independently: a revoked, an active and an unreported (older server) grant side by side", async run(m) {
		// Given: one attachment granted by three messages; only the first grant is revoked, the third frame has no field at all.
		const other = "00000000-0000-4000-8000-00000000000b";
		const b = sentBlock(m, [{ ...DOC, grantRevoked: true }, { ...DOC, grantId: other, grantRevoked: false }, { ...DOC }], { revoke: (_id, body) => revokeReceipt({ grantId: (body as { grantId: string }).grantId }) });
		strictEqual(b.row(0).revoke, undefined); strictEqual(b.row(0).link, undefined);
		ok(b.row(1).link); strictEqual(b.row(1).revoke?.textContent, t("documents.revoke"));
		ok(b.row(2).link); strictEqual(b.row(2).revoke?.textContent, t("documents.revoke"));
		// When: the active grant is revoked. Then: only its own chip changes; the unreported one keeps today's behavior.
		b.row(1).revoke?.onclick?.({}); await b.idle();
		deepStrictEqual(b.calls.map(c => c.body).filter(Boolean), [{ grantId: other, expectedRevision: 1 }]);
		strictEqual(b.row(1).revoke, undefined); ok(b.row(1).text.includes(t("documents.revoked")));
		ok(b.row(2).link); strictEqual(b.row(2).revoke?.disabled, false);
		strictEqual(b.row(0).revoke, undefined);
	} },
	{ name: "the menus' room is what is left above the tray edge, so a long list scrolls instead of leaving the screen", async run(m) {
		// Given: a phone-like layout: composer top 800, four chips lifting the edge to 324, the notice at 705.
		const s = machine(m);
		const composer = new FakeElement("form"); composer.append(s.ui.menu);
		composer.rect.top = 800; s.ui.tray.rect.top = 324; s.ui.note.rect.top = 705;
		s.ui.tray.offsetParent = composer; s.ui.note.offsetParent = composer;
		s.api.render();
		// Then: the lift is unchanged and the room stops 6px gap + 8px margin short of the screen top.
		strictEqual(composer.style.getPropertyValue("--menu-lift"), "476px");
		strictEqual(composer.style.getPropertyValue("--menu-room"), "310px");
		// When: nothing stands above the composer, the room is everything above it.
		s.ui.tray.offsetParent = null; s.ui.note.offsetParent = null; s.api.render();
		strictEqual(composer.style.getPropertyValue("--menu-room"), "786px");
		// When: the edge is at the very top, the room never goes negative.
		s.ui.tray.offsetParent = composer; s.ui.tray.rect.top = 10; s.api.render();
		strictEqual(composer.style.getPropertyValue("--menu-room"), "0px");
		// And: opening the menu measures again.
		s.ui.tray.rect.top = 400; await s.open();
		strictEqual(composer.style.getPropertyValue("--menu-room"), "386px");
	} },
	{ name: "the four-file limit notice ends with the count: a removal below the limit clears it from the draft and the note", async run(m) {
		// Given: four chips and a refused fifth pick, so the limit notice is showing.
		const s = await atTheLimit(m);
		strictEqual(s.draft().notice, t("documents.limit"));
		strictEqual(s.ui.note.textContent, t("documents.limit"));
		// When: one chip is removed. Then: the count is below the limit and the notice leaves the draft and the note at once.
		s.chip(0).remove.onclick?.({});
		strictEqual(s.draft().items.length, 3);
		strictEqual(s.draft().notice, "");
		strictEqual(s.ui.note.textContent, "");
		await s.idle();
		// When: every other chip goes too. Then: the tray is empty and nothing brings the notice back.
		for (let left = 3; left > 0; left--) { s.chip(0).remove.onclick?.({}); await s.idle(); }
		strictEqual(s.ui.tray.children.length, 0);
		strictEqual(s.ui.note.textContent, "");
		// Given: the same notice raised by a refused send, where referenced documents made up the rest of the count.
		const sent = machine(m);
		await sent.open(); strictEqual(sent.key("Enter"), true);
		await sent.until(() => settled(sent), "one chip");
		sent.api.refuseSend("limit");
		strictEqual(sent.ui.note.textContent, t("documents.limit"));
		// When: its chip is removed. Then: that notice clears the same way.
		sent.chip(0).remove.onclick?.({});
		strictEqual(sent.draft().notice, "");
		strictEqual(sent.ui.note.textContent, "");
		await sent.idle();
	} },
	{ name: "only the limit notice ends with the count: another notice survives a removal, and a draft still at the limit keeps it", async run(m) {
		// Given: a chip and a notice about something else (an over-long query).
		const other = machine(m);
		await other.open(); strictEqual(other.key("Enter"), true);
		await other.until(() => settled(other), "one chip");
		await other.open(`@${"x".repeat(201)}`);
		strictEqual(other.draft().notice, t("documents.queryLong"));
		// When: the chip is removed. Then: that notice stays.
		other.chip(0).remove.onclick?.({});
		strictEqual(other.draft().items.length, 0);
		strictEqual(other.draft().notice, t("documents.queryLong"));
		strictEqual(other.ui.note.textContent, t("documents.queryLong"));
		await other.idle();
		// Given: one chip more than the picker allows, so that a removal leaves the draft exactly at the limit.
		const s = await atTheLimit(m);
		s.draft().items.push({ key: "extra", name: "extra.txt", revision: 0, state: "ready" });
		// When: a removal leaves four. Then: the notice stays.
		s.chip(0).remove.onclick?.({});
		strictEqual(s.draft().items.length, 4);
		strictEqual(s.draft().notice, t("documents.limit"));
		// When: the next removal takes the count below four. Then: it clears.
		s.chip(0).remove.onclick?.({});
		strictEqual(s.draft().items.length, 3);
		strictEqual(s.draft().notice, "");
		await s.idle();
	} },
];

/** One-line regions of the state machine; every candidate is killed by MACHINE_GUARDS (see the mutation evidence). */
export const MACHINE_REGIONS: readonly MutationRegion[] = [
	{ file: "web/attachments.js", anchor: "return t(key) === key ?", lines: 1 },
	{ file: "web/attachments.js", anchor: "ui.menu.hidden = true; ui.menu.replaceChildren();", lines: 2 },
	{ file: "web/attachments.js", anchor: "if (draft.notice === reason(item.error)) draft.notice", lines: 1 },
	{ file: "web/attachments.js", anchor: 'if (draft.notice === t("documents.limit") && draft.items.length < MAX_DOCUMENTS)', lines: 1 },
	{ file: "web/attachments.js", anchor: "if (!item.id) { if (!item.busy) forget", lines: 1 },
	{ file: "web/attachments.js", anchor: "if (item.removed || !draft.items.includes(item))", lines: 1 },
	{ file: "web/attachments.js", anchor: 'if (latest.state === "discarded") return;', lines: 1 },
	{ file: "web/attachments.js", anchor: 'if ((e?.code ?? e?.message) === "attachment_not_found") return;', lines: 1 },
	{ file: "web/attachments.js", anchor: "composition(active) { composing = active; committed = !active;", lines: 1 },
	{ file: "web/attachments.js", anchor: "if (committed) { committed = false;", lines: 1 },
	{ file: "web/attachments.js", anchor: 'ui.input.addEventListener("keyup", ev => { if (!LETTER.test(ev.key ?? "")) committed = false; });', lines: 2 },
	{ file: "web/attachments.js", anchor: 'const name = node("span", `${entry.name}${entry.kind === "directory"', lines: 1 },
	{ file: "web/attachments.js", anchor: "if (!entry.selectable) row.append", lines: 1 },
	{ file: "web/attachments.js", anchor: "!!draft.submission || !!(item.removed && item.busy)", lines: 1 },
	{ file: "web/attachments.js", anchor: "if (composing || ev.isComposing", lines: 1 },
	{ file: "web/attachments.js", anchor: 'if (ev.key === "Escape") { close(); return true; }', lines: 1 },
	{ file: "web/attachments.js", anchor: 'if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {', lines: 3 },
	{ file: "web/attachments.js", anchor: 'if (ev.key === "Tab" && (picker.loading || picker.index < 0))', lines: 1 },
	{ file: "web/attachments.js", anchor: 'if (ev.key === "Enter" || ev.key === "Tab") {', lines: 1 },
	{ file: "web/attachments.js", anchor: "const key = `documents.entry.${code}`; return t(key) === key", lines: 1 },
	{ file: "web/attachments.js", anchor: "const changed = span.query !== picker.query;", lines: 3 },
	{ file: "web/attachments.js", anchor: "const segments = parts.filter((s, i) =>", lines: 1 },
	{ file: "web/attachments.js", anchor: "return name.toLowerCase().startsWith(prefix.toLowerCase());", lines: 1 },
	{ file: "web/attachments.js", anchor: 'showHidden: query.startsWith("."),', lines: 1 },
	{ file: "web/attachments.js", anchor: 'found = result.entries.find(e => e.name === segments[i] && e.kind === "directory");', lines: 2 },
	{ file: "web/attachments.js", anchor: "if (!found) throw new HostFileError(\"folder_not_found\");", lines: 1 },
	{ file: "web/attachments.js", anchor: 'if (row.kind === "directory") {', lines: 4 },
	{ file: "web/attachments.js", anchor: 'const home = result.rootEntries.find(r => r?.name === "Home"', lines: 2 },
	{ file: "web/attachments.js", anchor: "context.rewrite(null, caret > 0 &&", lines: 1 },
	{ file: "web/attachments.js", anchor: "const above = [ui.tray, ui.note].filter(el => el.offsetParent !== null)", lines: 4 },
	{ file: "web/attachments.js", anchor: 'if (!actions.confirm(t("documents.revokeConfirm"', lines: 1 },
	{ file: "web/attachments.js", anchor: 'if (status.state === "revoked") { unavailable(null); return; }', lines: 1 },
	{ file: "web/attachments.js", anchor: 'if (code === "attachment_cas_conflict") {', lines: 2 },
	{ file: "web/attachments.js", anchor: "if (d.grantRevoked === true) unavailable(null);", lines: 1 },
];
