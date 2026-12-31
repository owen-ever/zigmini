import { strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as I18n from "../../web/i18n.js";
import type * as Memo from "../../web/memo.js";
import { FakeDocument, FakeNode } from "../unit/agent-tool-web.guards.ts";

// The page around web/memo.js, which runs as it is shipped. The tests give the gateway's answers, so they decide the order.

export interface MemoModules {
	readonly i18n: typeof I18n;
	readonly memo: typeof Memo;
}

/** The memo as GET and PUT /api/memo answer it (src/store.ts). */
export interface GatewayMemo {
	readonly text: string;
	readonly width: number | null;
	readonly height: number | null;
	readonly images: readonly string[];
	readonly updatedAt: string | null;
}
export type Patch = Partial<Omit<GatewayMemo, "updatedAt">>;
type Fetch = (path: string, init?: RequestInit) => Promise<Response>;

/** Lets the promises that are already resolved run out: none of them waits for anything else. */
export async function settled(): Promise<void> {
	for (let turn = 0; turn < 40; turn++) await Promise.resolve();
}

/** One request of the page. The gateway handles it when the test says so, and the page gets the answer when the test says so. */
class MemoCall {
	readonly method: string;
	readonly patch: Patch;
	readonly clientId: string | null;
	readonly keepalive: boolean;
	#answer: GatewayMemo | null = null;
	constructor(readonly gateway: MemoGateway, init: RequestInit | undefined, readonly settle: ReturnType<typeof Promise.withResolvers<Response>>) {
		this.method = init?.method ?? "GET";
		const { clientId = null, ...patch } = JSON.parse(String(init?.body ?? "{}")) as Patch & { clientId?: string };
		this.patch = patch;
		this.clientId = clientId;
		this.keepalive = init?.keepalive === true;
	}
	/** The gateway reads or saves now; the answer is on its way. */
	arrive(): void {
		if (this.method === "PUT") this.gateway.save(this.patch, this.clientId);
		this.#answer = this.gateway.memo;
	}
	async answer(): Promise<void> {
		if (this.#answer === null) this.arrive();
		this.settle.resolve({ ok: true, json: async () => this.#answer } as Response);
		await settled();
	}
	async refuse(status: number): Promise<void> {
		this.settle.resolve({ ok: false, status, json: async () => ({ error: "refused" }) } as unknown as Response);
		await settled();
	}
	async fail(): Promise<void> {
		this.settle.reject(new Error("offline"));
		await settled();
	}
}

/** The gateway's memo. A save stamps it a second later, as another device's save does. */
export class MemoGateway {
	memo: GatewayMemo;
	readonly calls: MemoCall[] = [];
	#taken = 0;
	#clock = Date.parse("2026-01-01T00:00:00.000Z");
	/** `atOnce`: every request is answered as it comes. */
	constructor(memo: Patch | null, readonly atOnce = false) {
		this.memo = { text: "", width: null, height: null, images: [], updatedAt: null };
		if (memo) this.save(memo, null);
	}
	/** Saves, and gives the notice that every open page gets. */
	save(patch: Patch, clientId: string | null) {
		this.memo = { ...this.memo, ...patch, updatedAt: new Date(this.#clock += 1000).toISOString() };
		return { ...this.memo, clientId };
	}
	setClockBack(ms: number): void { this.#clock -= ms; }
	readonly fetch: Fetch = (path, init) => {
		strictEqual(path, "/api/memo");
		const settle = Promise.withResolvers<Response>();
		const call = new MemoCall(this, init, settle);
		this.calls.push(call);
		if (this.atOnce) {
			this.#taken = this.calls.length;
			void call.answer();
		}
		return settle.promise;
	};
	/** The next request of the page, which must be a `method`. */
	next(method: "GET" | "PUT"): MemoCall {
		const call = this.calls[this.#taken++];
		strictEqual(call?.method, method);
		return call;
	}
	/** The page asked for nothing that the test has not taken with next(). */
	quiet(): void { strictEqual(this.calls.length, this.#taken, "no other request"); }
}

export class PageNode extends FakeNode {
	contains(node: FakeNode | null): boolean {
		for (let at = node; at; at = at.parentNode) if (at === this) return true;
		return false;
	}
}

/** A text field as the strictest browser has it: words that are set put the cursor at the end, also when they are the same. */
class TextField extends PageNode {
	cursor = 0;
	constructor() {
		super("textarea");
		let words = "";
		Object.defineProperty(this, "value", { get: () => words, set: (value: string) => { words = value; this.cursor = value.length; } });
	}
	setRangeText(words: string, start: number, end: number, mode: string): void {
		strictEqual(mode, "preserve");
		const cursor = this.cursor > end ? this.cursor + words.length - (end - start) : this.cursor;
		this.value = this.value.slice(0, start) + words + this.value.slice(end);
		this.cursor = cursor;
	}
}

/** The corner that is dragged; its events say where the pointer is. */
class Handle extends PageNode {
	readonly #heard = new Map<string, Set<(event: unknown) => void>>();
	override addEventListener(type: string, listener: (event: never) => unknown): void {
		this.#heard.set(type, (this.#heard.get(type) ?? new Set()).add(listener as (event: unknown) => void));
	}
	override removeEventListener(type: string, listener: (event: never) => unknown): void { this.#heard.get(type)?.delete(listener as (event: unknown) => void); }
	readonly captured: number[] = [];
	setPointerCapture(pointer: number): void { this.captured.push(pointer); }
	/** Whether a listener kept the browser from its own answer to the event. */
	point(type: string, clientX = 0, clientY = 0): boolean {
		let prevented = false;
		for (const listener of [...this.#heard.get(type) ?? []]) listener({ type, pointerId: 7, clientX, clientY, currentTarget: this, preventDefault() { prevented = true; } });
		return prevented;
	}
}

export interface PageOptions {
	readonly fetch: Fetch;
	/** What the browser kept of the memo; an old version kept its words and size there, too. */
	readonly stored?: { readonly open?: boolean; readonly text?: string; readonly width?: number; readonly height?: number };
	readonly upload?: (file: File) => Promise<string>;
	/** The clock of the machine instead of one that the test turns with `pass`. */
	readonly realClock?: boolean;
}

/** How long the page waits after the last key before it saves the words. */
export const SAVE_MS = 400;

/** Opens a page with the memo in it, in Korean, and gives the globals back when `run` ends. */
export async function memoPage(m: MemoModules, options: PageOptions, run: (page: MemoPage) => Promise<void> | void): Promise<void> {
	const world = globalThis as Record<string, unknown>;
	const names = ["document", "window", "localStorage", "fetch", ...options.realClock ? [] : ["setTimeout", "clearTimeout"]];
	const had = names.map((name) => [name, Object.getOwnPropertyDescriptor(world, name)] as const);
	const language = m.i18n.getLanguage();
	try {
		m.i18n.setLanguage("ko", null as unknown as Document);
		await run(await open(m, options, (name, value) => Object.defineProperty(world, name, { configurable: true, writable: true, value })));
	} finally {
		for (const [name, descriptor] of had) {
			if (descriptor) Object.defineProperty(world, name, descriptor);
			else delete world[name];
		}
		m.i18n.setLanguage(language, null as unknown as Document);
	}
}

export type MemoPage = Awaited<ReturnType<typeof open>>;

async function open(m: MemoModules, { fetch, stored = { open: true }, upload = async () => "", realClock }: PageOptions, set: (name: string, value: unknown) => void) {
	const doc = new FakeDocument();
	const node = (id: string, tag = "div") => Object.assign(new PageNode(tag), { id });
	const box = Object.assign(node("memo"), { style: {} as { width?: string; height?: string }, offsetWidth: 0, offsetHeight: 0 });
	const size = (side: "width" | "height", rest: number) => ({ get: () => parseFloat(box.style[side] ?? "") || rest });
	Object.defineProperties(box, { offsetWidth: size("width", 400), offsetHeight: size("height", 400) });
	const field = Object.assign(new TextField(), { id: "memo-text" }), button = node("memo-copy", "button"), toggle = node("toggle-memo", "button");
	button.setAttribute("data-i18n", "memo.copy");
	button.disabled = true;
	const count = node("memo-image-count", "span"), add = node("memo-add-image", "button"), picker = node("memo-image-input", "input");
	const pictures = node("memo-images"), status = node("memo-status"), handle = Object.assign(new Handle("div"), { id: "memo-resize" });
	box.append(count, add, button, field, picker, pictures, status, handle);
	doc.body.append(box, toggle);
	m.i18n.applyI18n(box as unknown as Document);
	const heard: ((event: { target: FakeNode }) => void)[] = [];
	const leaving: (() => void)[] = [];
	const store = new Map([["zgw.memo", JSON.stringify(stored)]]);
	set("document", Object.assign(doc, { addEventListener: (type: string, listener: (event: { target: FakeNode }) => void) => { if (type === "pointerdown") heard.push(listener); } }));
	set("window", { addEventListener: (type: string, listener: () => void) => { if (type === "pagehide") leaving.push(listener); } });
	set("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) });
	set("fetch", fetch);
	const clock = new Map<number, { run: () => void; ms: number }>();
	let timer = 0;
	if (!realClock) {
		set("setTimeout", (tick: () => void, ms: number) => { clock.set(++timer, { run: tick, ms }); return timer; });
		set("clearTimeout", (id: number) => { clock.delete(id); });
	}
	const clipboard: string[] = [];
	const errors: string[] = [];
	const page = {
		add, box, button, clipboard, count, errors, field, handle, heard, picker, pictures, status, toggle, works: true,
		images: () => pictures.children.map((item) => String((item.children[0] as FakeNode & { href?: string }).href).replace("/api/media/", "")),
		kept: () => JSON.parse(store.get("zgw.memo")!) as { open?: boolean; text?: string },
		/** The writer goes elsewhere on the page. */
		leave: () => { doc.activeElement = null; field.dispatch("blur"); },
		hide: () => { for (const listener of leaving) listener(); },
		type: (value: string) => { doc.activeElement = field; field.value = value; field.dispatch("input"); },
		/** The writer has stopped for the time after which the words are saved. */
		pause: async () => { page.pass(SAVE_MS); await settled(); },
		/** One press on the copy button, until the clipboard has answered. */
		press: async () => { button.click(); await settled(); },
		pickImages: async (...files: string[]) => { Object.assign(picker, { files: files.map((name) => new File(["x"], name, { type: "image/png" })) }); picker.dispatch("change"); await settled(); },
		drop: async () => { handle.point("pointerup"); await settled(); },
		/** Ends the time of the newest timer that waits [ms]. */
		pass: (ms: number) => {
			const [id, entry] = [...clock].reverse().find(([, waiting]) => waiting.ms === ms)!;
			clock.delete(id);
			entry.run();
		},
		/** How many timers wait [ms]. */
		waiting: (ms: number) => [...clock.values()].filter((entry) => entry.ms === ms).length,
		memo: m.memo.setupMemo({
			uploadImage: upload, reportError: (message) => { errors.push(message); },
			copy: async (value): Promise<boolean> => { clipboard.push(value); return page.works; },
		}),
	};
	await settled();
	return page;
}

/** web/memo.js and web/i18n.js of the tree at `root`. */
export async function loadMemo(root: string): Promise<MemoModules> {
	const i18n = await import(join(root, "web/i18n.js")) as typeof I18n;
	// The page registers these: the button's own word stands in index.html.
	i18n.registerStrings((await import(join(root, "web/i18n/main.js")) as { default: Parameters<typeof I18n.registerStrings>[0] }).default);
	return { i18n, memo: await import(join(root, "web/memo.js")) as typeof Memo };
}
