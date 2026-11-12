// Verifier scratch probe for T7. It runs the real mountHostFiles against a minimal element stand-in.
// It is not a product test and is not part of any test command. Only the DOM and HTTP port are synthetic.
import { expect, test } from "bun:test";

class El {
	children: El[] = []; attrs = new Map<string, string>(); dataset: Record<string, string> = {};
	tagName: string; id = ""; className = ""; textContent = ""; value = ""; title = ""; type = ""; htmlSet = 0;
	hidden = true; disabled = false; checked = false; selectionStart: number | null = 0; onclick?: () => void;
	constructor(tag: string) { this.tagName = tag.toUpperCase(); }
	set innerHTML(_v: string) { this.htmlSet++; }
	append(...c: El[]) { this.children.push(...c); }
	prepend(...c: El[]) { this.children.unshift(...c); }
	replaceChildren(...c: El[]) { this.children = c; }
	setAttribute(k: string, v: string) { this.attrs.set(k, v); }
	getAttribute(k: string) { return this.attrs.get(k) ?? null; }
	removeAttribute(k: string) { this.attrs.delete(k); }
	addEventListener() {}
	focus() {}
	contains() { return false; }
	querySelectorAll() { return []; }
	scrollIntoView() {}
	setSelectionRange() {}
	dispatchEvent() { return true; }
}
const g = globalThis as unknown as Record<string, unknown>;
const input = new El("textarea");
g.document = { createElement: (t: string) => new El(t), activeElement: input };
g.Option = class extends El { constructor(text: string, value: string) { super("option"); this.textContent = text; this.value = value; } };

const { mountHostFiles, HostFileError } = await import("../../../../../web/attachments.js");

const NAME = '<img src=x onerror="x()">.txt';
type Handler = (path: string, body: unknown) => Promise<unknown>;
function setup(select: Handler, list?: Handler) {
	const ui = { input: new El("textarea"), menu: new El("section"), tray: new El("ul"), note: new El("div"), button: new El("button") };
	(g.document as { activeElement: El }).activeElement = ui.input;
	let conv = "A";
	const waiters: Array<() => boolean> = []; const calls: string[] = []; const selected: string[] = [];
	const settle = () => { for (const w of [...waiters]) w(); };
	const until = (pred: () => boolean) => new Promise<void>(resolve => {
		const w = () => { if (!pred()) return false; waiters.splice(waiters.indexOf(w), 1); resolve(); return true; };
		waiters.push(w); w();
	});
	const api = mountHostFiles(ui, {
		conv: () => conv, conversations: () => [conv], closeSlash() {}, changed: settle,
		selected: (draft: { conv: string }) => selected.push(draft.conv), retry() {},
		request: async (path: string, body: unknown) => {
			calls.push(path);
			if (path === "/api/host-file-pickers") return { pickerId: "p", currentDirectoryToken: "d", rootEntries: [] };
			if (path.endsWith("/list")) return list ? list(path, body) : { entries: [{ entryToken: "e", name: NAME, kind: "file", selectable: true, size: 3 }] };
			if (path.endsWith("/select")) return select(path, body);
			throw new HostFileError("unexpected_path");
		},
	});
	api.snapshot({ capabilities: { hostFileAttachments: 1 } });
	ui.input.value = "@a"; ui.input.selectionStart = 2;
	return { ui, api, calls, selected, until, setConv: (c: string) => { conv = c; } };
}
const removeButton = (chip: El) => chip.children.find(c => c.attrs.has("aria-label") && c.textContent === "×");
const refuse: Handler = async () => { throw new HostFileError("file_gone"); };

test("C6 requires a failed selection chip to be removable", async () => {
	const s = setup(refuse);
	await s.api.open();
	expect(s.api.key({ key: "Enter" })).toBe(true);
	await s.until(() => s.api.current().items[0]?.state === "error" && !s.api.current().items[0]?.busy);
	removeButton(s.ui.tray.children[0])!.onclick!();
	expect(s.api.current().items.length).toBe(0);
	expect(s.ui.tray.children.length).toBe(0);
});
test("control: Enter on an empty visible menu is consumed and selects nothing", async () => {
	const s = setup(refuse, async () => ({ entries: [] }));
	await s.api.open();
	expect(s.api.key({ key: "Enter" })).toBe(true);
	expect(s.calls.some(c => c.endsWith("/select"))).toBe(false);
});
test.each([{ key: "Enter", keyCode: 229 }, { key: "Enter", isComposing: true }, { key: "Enter", shiftKey: true }])("control: %j does not select", async ev => {
	const s = setup(refuse);
	await s.api.open();
	expect(s.api.key(ev)).toBe(false);
	expect(s.calls.some(c => c.endsWith("/select"))).toBe(false);
});
test("control: a late page after close does not reopen or repaint the menu", async () => {
	let release: (v: unknown) => void = () => {};
	let reached: () => void = () => {};
	const atList = new Promise<void>(r => { reached = r; });
	const s = setup(refuse, () => new Promise(r => { release = r; reached(); }));
	const opened = s.api.open();
	await atList;
	s.api.close();
	release({ entries: [{ entryToken: "late", name: "late", kind: "file", selectable: true }] });
	await opened;
	expect(s.api.visible).toBe(false);
	expect(s.ui.menu.hidden).toBe(true);
});
test("control: a late receipt stays with its own draft after a conversation switch", async () => {
	let release: (v: unknown) => void = () => {};
	let reached: () => void = () => {};
	const atSelect = new Promise<void>(r => { reached = r; });
	const s = setup(() => new Promise(r => { release = r; reached(); }));
	await s.api.open();
	s.api.key({ key: "Enter" });
	await atSelect;
	const a = s.api.current();
	s.setConv("B");
	s.api.close();
	s.api.render();
	release({ attachmentId: "00000000-0000-4000-8000-000000000001", revision: 1, state: "preparing" });
	await s.until(() => s.selected.length === 1);
	expect(s.selected).toEqual(["A"]);
	expect(s.api.current().items.length).toBe(0);
	expect(a.items.length).toBe(1);
	expect(s.ui.tray.children.length).toBe(0);
});
test("control: an owned name is plain text in the row and the chip", async () => {
	const s = setup(refuse);
	await s.api.open();
	const row = s.ui.menu.children[1].children[0];
	expect(row.children[0].textContent).toBe(NAME);
	expect(row.children[0].htmlSet).toBe(0);
	s.api.key({ key: "Enter" });
	await s.until(() => s.api.current().items[0]?.state === "error" && !s.api.current().items[0]?.busy);
	expect(s.ui.tray.children[0].children[0].textContent).toBe(NAME);
	expect(s.ui.tray.children[0].children[0].htmlSet).toBe(0);
});
