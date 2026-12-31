import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as ChatOrder from "../../web/chatorder.js";
import type * as Follow from "../../web/follow.js";
import type * as LastSent from "../../web/lastsent.js";
import type * as Outbox from "../../web/outbox.js";
import type * as Reference from "../../web/reference.js";
import type * as Rows from "../../web/rows.js";
import type * as SendMode from "../../web/sendmode.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { FakeElement } from "./attachment-compose.machine.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// Bug 717: a chat text sent just before the connection breaks is not lost. The REAL web/outbox.js and the REAL functions of
// web/app.js run (the composer's send, connect, the frame handling, the history pages and the message rows) against a gateway
// that follows the wire contract; only the DOM, the socket and the clock are stand-ins. The same cases watch the mutants of
// test/mutation/outbox-web.test.ts.

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	readonly outbox: typeof Outbox;
	readonly chatorder: typeof ChatOrder;
	readonly follow: typeof Follow;
	readonly lastsent: typeof LastSent;
	readonly reference: typeof Reference;
	readonly rows: typeof Rows;
	readonly sendmode: typeof SendMode;
	readonly t: (key: string, vars?: Record<string, unknown>) => string;
}

export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "web/i18n.js"));
	i18n.registerStrings((await import(join(root, "web/i18n/main.js"))).default);
	return {
		app: readFileSync(join(root, "web/app.js"), "utf8"),
		outbox: await import(join(root, "web/outbox.js")),
		chatorder: await import(join(root, "web/chatorder.js")),
		follow: await import(join(root, "web/follow.js")),
		lastsent: await import(join(root, "web/lastsent.js")),
		reference: await import(join(root, "web/reference.js")),
		rows: await import(join(root, "web/rows.js")),
		sendmode: await import(join(root, "web/sendmode.js")),
		t: i18n.t,
	};
};

type Frame = { type: string; conv?: string; seq?: number; data?: any; [key: string]: any };

/** A fake element whose child list behaves like the DOM's, with the one observer the page puts on its message list. */
class El extends FakeElement {
	watch: (() => void) | null = null;
	scrollTop = 0;
	/** How often the child list changed. */
	changes = 0;
	readonly scrollHeight = 400;
	readonly clientHeight = 0;
	focused = 0;
	readonly classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
	get parentNode(): FakeElement | null { return this.parent; }
	get lastElementChild(): El | null { return (this.children.at(-1) as El | undefined) ?? null; }
	get firstElementChild(): El | null { return (this.children[0] as El | undefined) ?? null; }
	get previousElementSibling(): El | null { return (this.parent?.children[this.parent.children.indexOf(this) - 1] as El | undefined) ?? null; }
	get nextElementSibling(): El | null { return (this.parent?.children[this.parent.children.indexOf(this) + 1] as El | undefined) ?? null; }
	private touched(): void { this.changes += 1; if (this.watch) queueMicrotask(this.watch); }
	insertBefore(node: El, before: El | null): void {
		node.remove();
		this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, node);
		node.parent = this;
		this.touched();
	}
	override append(...nodes: FakeElement[]): void { for (const node of nodes) this.insertBefore(node as El, null); }
	appendChild(node: El): void { this.insertBefore(node, null); }
	removeChild(node: El): void { node.remove(); }
	remove(): void {
		const from = this.parent as El | null;
		if (!from) return;
		from.children.splice(from.children.indexOf(this), 1);
		this.parent = null;
		from.touched();
	}
	override get innerHTML(): string { return ""; }
	override set innerHTML(_html: string) { for (const child of [...this.children]) (child as El).remove(); }
	override focus(): void { this.focused += 1; }
	querySelector(selector: string): El | null { return (this.querySelectorAll(selector)[0] as El | undefined) ?? null; }
	click(): void { this.dispatchEvent({ type: "click" }); }
}

const OPEN = 1, CLOSING = 2, CLOSED = 3;

/** The gateway side of one socket: `lost` swallows what the page sends, and answers wait in `answers` until they are delivered. */
class Socket {
	static readonly OPEN = OPEN;
	static made: (socket: Socket) => void = () => {};
	readyState = 0;
	lost = false;
	answers: Frame[] = [];
	onopen: (() => void) | null = null;
	onmessage: ((m: { data: string }) => void) | null = null;
	onclose: (() => void) | null = null;
	took: (frame: Frame) => void = () => {};
	constructor(readonly url: string) { Socket.made(this); }
	send(raw: string): void { this.took(JSON.parse(raw)); }
	close(): void { this.readyState = CLOSING; }
}

type Stored = { seq: number; conv: string; data: Record<string, unknown>; submissionId?: string };

/** A gateway of the wire contract: one stored message per conversation and submissionId, and a receipt to the sending socket. */
class Gateway {
	/** Whether it announces and gives receipts; false is an old gateway, which stores every text it gets. */
	receipts = true;
	readonly stored: Stored[] = [];
	/** Every input.text the page put on a socket, also the ones that got lost. */
	readonly sent: Frame[] = [];
	hello: Frame | null = null;
	private seq = 10;
	take(socket: Socket, frame: Frame): void {
		if (frame.type === "input.text") this.sent.push(frame);
		if (socket.lost) return;
		if (frame.type === "hello") {
			this.hello = frame;
			socket.answers.push(this.snapshot());
		} else if (frame.type === "history.get") {
			const events = this.stored.filter((m) => m.conv === frame.conv && m.seq > (frame.after ?? 0)).map((m) => ({ type: "message.user", conv: m.conv, seq: m.seq, data: m.data }));
			socket.answers.push({ type: "history", data: { conv: frame.conv, mode: frame.after === undefined ? "latest" : "after", events, hasMore: false } });
		} else if (frame.type === "input.text") this.input(socket, frame);
	}
	snapshot(): Frame {
		return { type: "state.snapshot", data: { conversations: [{ id: "main", title: "main" }, { id: "side", title: "side" }], approvals: [], capabilities: { sendModes: 1, ...(this.receipts ? { textReceipts: 1 } : {}) } } };
	}
	private input(socket: Socket, { conv, data }: Frame): void {
		const { submissionId, ...content } = data;
		const receipt = (state: string, messageSeq?: number): void => { if (this.receipts) socket.answers.push({ type: "input.receipt", conv, data: { submissionId, state, messageSeq } }); };
		if (content.text === "/version") return receipt("done");
		if (content.text.startsWith("held")) return receipt("held");
		if (content.text.startsWith("refused")) {
			socket.answers.push({ type: "error", conv, data: { message: "no", submissionId } });
			return;
		}
		const known = this.receipts ? this.stored.find((m) => m.conv === conv && m.submissionId === submissionId) : undefined;
		if (known) return receipt("stored", known.seq);
		const seq = ++this.seq;
		this.stored.push({ seq, conv: conv!, data: content, submissionId: this.receipts ? submissionId : undefined });
		receipt("stored", seq);
		socket.answers.push({ type: "message.user", conv, seq, data: this.receipts ? data : content });
	}
	get texts(): unknown[] { return this.stored.map((m) => m.data.text); }
	get ids(): unknown[] { return this.sent.map((f) => f.data.submissionId); }
}

/** The browser's storage, which outlives a page; it lists the newest key first, so an order has to come from the copies. */
class FakeStorage {
	readonly items = new Map<string, string>();
	get length(): number { return this.items.size; }
	key(at: number): string | null { return [...this.items.keys()].reverse()[at] ?? null; }
	getItem(key: string): string | null { return this.items.get(key) ?? null; }
	setItem(key: string, value: string): void { this.items.set(key, value); }
	removeItem(key: string): void { this.items.delete(key); }
	/** The texts of the saved copies, oldest first. */
	get texts(): string[] { return [...this.items.values()].map((value) => JSON.parse(value).data.text); }
}

const FUNCTIONS = ["send", "transmit", "sendText", "sendWithImages", "connect", "onServerEvent", "renderEvent", "messageRow", "ownText", "out", "make", "clearMessages",
	"selectConversation", "sendHistory", "trackSeq", "applyHistory", "applyHistoryPage"];
const BLOCK_START = "\nconst OUTBOX_TAGS = {", BLOCK_END = "\nels.messages.append(outboxView.box);\n";

/** The page parts under test as one source; a tree from before the fix has no outbox block and no transmit(). */
function pageSource(app: string): string {
	const start = app.indexOf(BLOCK_START), end = app.indexOf(BLOCK_END, start);
	const block = start < 0 || end < 0 ? "" : app.slice(start, end + BLOCK_END.length);
	return [...FUNCTIONS.filter((name) => name !== "transmit" || block).map((name) => appFunction(app, name)), block].join("\n");
}

/** Stands for every page part a case does not look at (panels, settings, voice): any read or call of it is allowed and does nothing. */
const inert: unknown = new Proxy(function () {}, { get: (_, key) => key === Symbol.toPrimitive ? () => 0 : inert, set: () => true, apply: () => undefined });

export interface Row { readonly text: string; readonly tag: string | undefined }

export function page(m: Modules, gateway = new Gateway(), storage = new FakeStorage()) {
	const messages = new El("section"), input = new El("textarea");
	const lines: string[] = [];
	const timers = new Map<number, { fn: () => void; ms: number }>();
	let handle = 0;
	let socket!: Socket;
	Socket.made = (made) => { socket = made; made.took = (frame) => gateway.take(made, frame); };
	const attach = { items: [] as { file: { name: string }; url: string }[], busy: false };
	/** The rows as they stood when the page last arranged them: the lines with the date and the replies go by that. */
	let arranged: readonly FakeElement[] = [];
	const refs = { state: m.reference.createReferences() }, scroll = m.follow.createFollow(messages as unknown as HTMLElement, 40);
	const context: Record<string, unknown> = {
		...m.outbox, ...m.chatorder, ...m.lastsent, ...m.reference, ...m.sendmode, placeRows: m.rows.placeRows, t: m.t, $: () => new El("div"),
		// These two reach for the browser's own globals, and no case looks at them.
		markReferenceable: () => {}, riseFrom: () => {},
		arrangeRows: () => { arranged = messages.querySelectorAll(".msg"); },
		state: { conversations: [], current: "main", pendingByConv: new Map(), liveItems: new Map(), running: new Set(), sessionTransitions: new Set(), sessionForces: new Map(), sendModes: false, ws: null },
		els: { messages, input, title: {}, thread: {}, conn: {} }, attach, refs, agentState: { locked: false, list: [] }, applyWaits: [], historyRequests: [], collab: { cards: new Map() },
		hist: { conv: null, oldest: null, newest: 0, hasMore: false, loading: false, seen: new Set() }, resolvedSeen: new Map(), progressEls: new Map(), recall: { sent: [] },
		scroll, sink: null, renderSeq: null, liveOut: false, nickname: "Owner", connState: "",
		localStorage: storage, document: { createElement: (tag: string) => new El(tag) }, location: { protocol: "http:", host: "gateway.invalid" }, WebSocket: Socket,
		MutationObserver: class { constructor(readonly fn: () => void) {} observe(el: El) { el.watch = this.fn; } },
		setTimeout: (fn: () => void, ms: number) => { timers.set(++handle, { fn, ms }); return handle; }, clearTimeout: (id: number) => { timers.delete(id); },
		shownConversation: (_: unknown, id: string) => id, reconcileAgents: () => false, parseOptionCommand: () => null, uploadImage: async (file: { name: string }) => `stored-${file.name}`,
		systemLine: (text: string) => { lines.push(text); }, visibleOwnerText: (data: { text: string }) => data.text, timeLabel: String, sendModes: { render() {}, tag: (mode: string) => Object.assign(new El("span"), { className: `mode-${mode}` }) },
		imageStrip: (names: string[]) => Object.assign(new El("div"), { className: "strip", textContent: names.join() }),
		textBlock: (parent: El, text: string) => { parent.append(Object.assign(new El("div"), { className: "msg-text", textContent: text })); },
	};
	const scope = new Proxy(context, {
		has: (own, key) => typeof key === "string" && (key in own || !(key in globalThis)),
		get: (own, key) => key === Symbol.unscopables ? undefined : key in own ? own[key as string] : inert,
	});
	const app = new Function("scope", `with (scope) { { ${pageSource(m.app)}\nreturn { send, sendText, sendWithImages, connect, selectConversation }; } }`)(scope) as {
		send(frame: Frame): boolean; sendText(mode?: string | null): void; sendWithImages(text: string, mode?: string | null): Promise<void>; connect(): void; selectConversation(id: string): void;
	};
	/** Delivers what the gateway answered so far, and what it answers to that, in order. */
	const deliver = async (): Promise<void> => {
		while (socket.answers.length > 0) socket.onmessage?.({ data: JSON.stringify(socket.answers.shift()) });
		await settled();
	};
	const row = (el: FakeElement): Row => ({ text: (el as El).querySelector(".msg-text")!.textContent, tag: (el as El).querySelector(".msg-tag")?.textContent });
	const box = (): El | null => messages.querySelector(".outbox");
	const p = {
		gateway, storage, input, lines, timers, attach, refs, scroll, app, messages, box, deliver,
		get socket() { return socket; },
		get online() { return socket.readyState === OPEN; },
		/** The message rows as the user reads them, from top to bottom. */
		rows: (): Row[] => messages.querySelectorAll(".msg").map(row),
		/** Whether the page arranged its rows after the last of them came, went or moved. */
		arranged(): boolean { const rows = messages.querySelectorAll(".msg"); return rows.length === arranged.length && rows.every((el, at) => el === arranged[at]); },
		type(text: string, mode: string | null = null): void { input.value = text; app.sendText(mode); },
		/** The socket opens; the gateway's snapshot is still on its way. */
		opened(): void { socket.readyState = OPEN; socket.onopen?.(); },
		/** The connection breaks: what neither side has delivered yet is gone. */
		async cut(): Promise<void> { socket.readyState = CLOSED; socket.answers = []; socket.onclose?.(); await settled(); },
		/** Runs the timers of this length, which must exist. */
		fire(ms: number): void {
			const due = [...timers].filter(([, timer]) => timer.ms === ms);
			ok(due.length > 0, `no timer of ${ms} ms`);
			for (const [id, timer] of due) { timers.delete(id); timer.fn(); }
		},
		/** The page's own reconnect after a break. */
		async again(): Promise<void> { p.fire(1500); p.opened(); await deliver(); },
		/** Presses an action of the waiting row with this text. */
		async press(text: string, key: string): Promise<void> {
			const at = messages.querySelectorAll(".msg").find((el) => row(el).text === text && box()!.contains(el));
			const button = at?.querySelectorAll("button").find((el) => el.textContent === m.t(key));
			ok(button, `no ${key} on ${text}`);
			(button as El).click();
			await settled();
		},
	};
	return p;
}

/** A page whose first connection has its snapshot and its history. */
async function started(m: Modules, gateway?: Gateway, storage?: FakeStorage) {
	const p = page(m, gateway, storage);
	p.app.connect();
	p.opened();
	await p.deliver();
	return p;
}

/** Lets the page's microtasks (the list observer, an upload) run out; no clock is involved. */
const settled = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const plain = (...texts: string[]): Row[] => texts.map((text) => ({ text, tag: undefined }));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "O01 a text the break swallowed stays on screen as sending and is stored once after the reconnect", async run(m) {
		const p = await started(m);
		p.socket.lost = true;
		p.type("cut");
		strictEqual(p.input.value, "");
		deepStrictEqual(p.rows(), [{ text: "cut", tag: m.t("outbox.sending") }]);
		await p.cut();
		deepStrictEqual([p.rows(), p.gateway.texts], [[{ text: "cut", tag: m.t("outbox.sending") }], []]);
		await p.again();
		deepStrictEqual([p.gateway.texts, p.rows()], [["cut"], plain("cut")]);
		strictEqual(p.gateway.ids.length, 2);
		strictEqual(p.gateway.ids[0], p.gateway.ids[1]);
		ok(/^[0-9a-f]{8}-[0-9a-f]{4}-4/.test(String(p.gateway.ids[0])));
	} },
	{ name: "O02 a text that was stored while its answer was cut is stored once and shown once", async run(m) {
		const p = await started(m);
		p.type("before");
		await p.deliver();
		p.type("answer lost");
		deepStrictEqual(p.gateway.texts, ["before", "answer lost"]);
		await p.cut();
		await p.again();
		deepStrictEqual([p.gateway.texts, p.rows()], [["before", "answer lost"], plain("before", "answer lost")]);
		strictEqual(p.gateway.ids[1], p.gateway.ids[2]);
		// Nothing is left to send on the next connection.
		await p.cut();
		await p.again();
		strictEqual(p.gateway.sent.length, 3);
	} },
	{ name: "O03 texts written across a break keep their order, and one written before the snapshot waits behind them", async run(m) {
		const p = await started(m);
		p.type("one");
		p.socket.lost = true;
		p.type("two");
		p.type("three");
		await p.cut();
		p.fire(1500);
		p.opened();
		const before = p.gateway.sent.length;
		p.type("four");
		deepStrictEqual([p.gateway.sent.length, p.input.value], [before, ""]);
		deepStrictEqual(p.rows().map((row) => row.text), ["one", "two", "three", "four"]);
		await p.deliver();
		deepStrictEqual(p.gateway.sent.slice(before).map((f) => f.data.text), ["one", "two", "three", "four"]);
		deepStrictEqual([p.gateway.texts, p.rows()], [["one", "two", "three", "four"], plain("one", "two", "three", "four")]);
		strictEqual(new Set(p.gateway.ids).size, 4);
	} },
	{ name: "O04 a second snapshot of the same connection sends nothing again", async run(m) {
		const p = await started(m);
		p.type("once");
		p.socket.answers.unshift(p.gateway.snapshot());
		await p.deliver();
		deepStrictEqual([p.gateway.sent.length, p.rows()], [1, plain("once")]);
	} },
	{ name: "O05 a gateway without receipts gets every text as before: no id, no waiting row, no timer, nothing again after a break", async run(m) {
		const gateway = new Gateway();
		gateway.receipts = false;
		const p = page(m, gateway);
		p.app.connect();
		p.opened();
		p.type("early");
		deepStrictEqual([gateway.sent.length, p.rows()], [0, [{ text: "early", tag: m.t("outbox.sending") }]]);
		await p.deliver();
		p.type("later");
		deepStrictEqual([p.input.value, p.rows()], ["", plain("early")]);
		await p.deliver();
		deepStrictEqual([gateway.texts, p.rows(), p.timers.size], [["early", "later"], plain("early", "later"), 0]);
		deepStrictEqual(gateway.sent.map((f) => f.data), [{ text: "early" }, { text: "later" }]);
		p.socket.lost = true;
		p.type("gone");
		await p.cut();
		await p.again();
		deepStrictEqual([gateway.sent.length, p.rows()], [3, plain("early", "later")]);
	} },
	{ name: "O06 after a break an old gateway gets no resend: the sent text says so, the unsent one goes out, and the user decides", async run(m) {
		const p = await started(m);
		p.type("maybe");
		p.type("maybe too");
		await p.cut();
		p.gateway.receipts = false;
		p.fire(1500);
		p.opened();
		p.type("new");
		await p.deliver();
		const unknown = m.t("outbox.unknown");
		deepStrictEqual(p.gateway.sent.slice(2).map((f) => f.data), [{ text: "new" }]);
		deepStrictEqual(p.rows(), [...plain("maybe", "maybe too", "new"), { text: "maybe", tag: unknown }, { text: "maybe too", tag: unknown }]);
		await p.cut();
		await p.again();
		strictEqual(p.gateway.sent.length, 3);
		await p.press("maybe", "outbox.remove");
		await p.press("maybe too", "outbox.retry");
		deepStrictEqual(p.gateway.sent.slice(3).map((f) => f.data), [{ text: "maybe too" }]);
		await p.deliver();
		deepStrictEqual(p.rows(), plain("maybe", "maybe too", "new", "maybe too"));
	} },
	{ name: "O07 a refused text says it was not delivered, is not sent again by itself, and goes behind the queue with its id on request", async run(m) {
		const p = await started(m);
		p.type("refused a");
		p.type("refused b");
		await p.deliver();
		const failed = m.t("outbox.failed");
		deepStrictEqual([p.rows(), p.timers.size, p.lines.length], [[{ text: "refused a", tag: failed }, { text: "refused b", tag: failed }], 0, 2]);
		deepStrictEqual(p.box()!.children.map((el) => el.className), ["msg mine undelivered", "msg mine undelivered"]);
		// type: no form is sent; data-i18n: a language change redraws the button.
		deepStrictEqual(p.box()!.children[0]!.querySelectorAll("button").map((el) => [el.type, el.dataset.i18n]), [["button", "outbox.retry"], ["button", "outbox.remove"]]);
		await p.cut();
		await p.again();
		strictEqual(p.gateway.sent.length, 2);
		p.type("waiting");
		await p.press("refused a", "outbox.retry");
		strictEqual(p.input.focused, 1);
		deepStrictEqual(p.rows().map((row) => [row.text, row.tag]), [["refused b", failed], ["waiting", m.t("outbox.sending")], ["refused a", m.t("outbox.sending")]]);
		strictEqual(p.gateway.ids[3], p.gateway.ids[0]);
		await p.press("refused b", "outbox.remove");
		await p.deliver();
		deepStrictEqual(p.rows(), [...plain("waiting"), { text: "refused a", tag: failed }]);
		// Pressed while the page is offline, it waits for the next connection.
		await p.cut();
		await p.press("refused a", "outbox.retry");
		strictEqual(p.gateway.sent.length, 4);
		await p.again();
		deepStrictEqual([p.gateway.sent.length, p.gateway.ids[4]], [5, p.gateway.ids[0]]);
	} },
	{ name: "O08 a held text and a finished command end the waiting without a message", async run(m) {
		const p = await started(m);
		p.type("held secret");
		p.type("/version");
		strictEqual(p.rows().length, 2);
		await p.deliver();
		deepStrictEqual([p.rows(), p.timers.size, p.lines], [[], 0, []]);
		await p.cut();
		await p.again();
		strictEqual(p.gateway.sent.length, 2);
	} },
	{ name: "O09 a silent path: 15 s without a receipt close the socket, and the reconnect delivers the text", async run(m) {
		const p = await started(m);
		strictEqual(p.timers.size, 0);
		p.socket.lost = true;
		p.type("silent");
		deepStrictEqual([...p.timers.values()].map((timer) => timer.ms), [15_000]);
		strictEqual(p.online, true);
		p.fire(15_000);
		strictEqual(p.online, false);
		await p.cut();
		await p.again();
		deepStrictEqual([p.gateway.texts, p.rows(), p.timers.size], [["silent"], plain("silent"), 0]);
		// A break stops the clock of the old connection: it must not close the next one.
		p.socket.lost = true;
		p.type("cut");
		await p.cut();
		deepStrictEqual([...p.timers.values()].map((timer) => timer.ms), [1500]);
	} },
	{ name: "O10 while the page knows it is offline the draft stays in the composer", async run(m) {
		const p = await started(m);
		await p.cut();
		p.type("draft");
		deepStrictEqual([p.input.value, p.rows(), p.gateway.sent.length], ["draft", [], 0]);
		await p.again();
		deepStrictEqual([p.input.value, p.gateway.sent.length], ["draft", 0]);
	} },
	{ name: "O11 a waiting text shows in its own conversation only, below every later message, and keeps its row until its state changes", async run(m) {
		const p = await started(m);
		const changes = p.messages.changes;
		p.type("waits");
		// Drawing a waiting row leaves the observed list alone, so a draw never calls for the next one.
		strictEqual(p.messages.changes, changes);
		p.socket.answers = [];
		const waiting = p.box()!.children[0];
		// The new row is in view; someone who scrolled up to read is left where they are.
		strictEqual(p.messages.scrollTop, 400);
		p.scroll.pinned = false;
		p.messages.scrollTop = 7;
		p.socket.answers.push({ type: "message.user", conv: "main", seq: 90, data: { text: "from the phone" } }, { type: "message.user", conv: "main", seq: 91, data: { text: "another", submissionId: "someone-else" } });
		await p.deliver();
		p.messages.append(new El("div"));
		await settled();
		deepStrictEqual(p.rows().map((row) => row.text), ["from the phone", "another", "waits"]);
		strictEqual(p.messages.lastElementChild, p.box());
		strictEqual(p.box()!.children[0], waiting);
		strictEqual(p.messages.scrollTop, 7);
		p.app.selectConversation("side");
		await settled();
		deepStrictEqual(p.rows(), []);
		p.type("side text");
		deepStrictEqual(p.rows().map((row) => row.text), ["side text"]);
		p.app.selectConversation("main");
		await settled();
		deepStrictEqual(p.rows(), [{ text: "waits", tag: m.t("outbox.sending") }]);
		await p.cut();
		await p.again();
		deepStrictEqual(p.gateway.stored.map((s) => [s.conv, s.data.text]), [["main", "waits"], ["side", "side text"]]);
	} },
	{ name: "O22 the rows are arranged again when a waiting text comes, goes alone or moves below an answer that is being written, so the line with the date stands right", async run(m) {
		const p = await started(m);
		p.type("held one");
		deepStrictEqual([p.rows().length, p.arranged()], [1, true], "it came");
		await p.deliver();
		deepStrictEqual([p.rows().length, p.arranged()], [0, true], "it went, and no message took its place");
		p.socket.lost = true;
		p.type("waits");
		// Such an answer has no place of its own yet and is put behind everything, the waiting texts included.
		p.messages.append(Object.assign(new El("div"), { className: "msg" }));
		await settled();
		deepStrictEqual([p.messages.lastElementChild === p.box(), p.messages.querySelectorAll(".msg").length, p.arranged()], [true, 2, true], "it moved");
	} },
	{ name: "O12 references, images and a mode wait and go out with the text; a document submission keeps its own way", async run(m) {
		const p = await started(m);
		deepStrictEqual(p.gateway.hello?.data.capabilities, { hostFileAttachments: 1, sendModes: 1, textReceipts: 1 });
		p.socket.lost = true;
		m.reference.addReference(p.refs.state, "main", { seq: 3, role: "assistant", text: "source", images: [] });
		p.attach.items = [{ file: { name: "a.png" }, url: "about:blank" }];
		p.input.value = "full";
		await p.app.sendWithImages("full", "ultra");
		const { submissionId, ...data } = p.gateway.sent[0]!.data;
		deepStrictEqual(data, { text: "full", images: ["stored-a.png"], references: [3], mode: "ultra" });
		ok(submissionId);
		deepStrictEqual([p.input.value, p.attach.items, p.refs.state.items], ["", [], []]);
		const body = p.box()!.children[0]!.children[1]!;
		deepStrictEqual(body.children.map((el) => [el.className, el.textContent]), [["msg-head", ""], ["msg-refs", m.t("lastsent.references", { count: 1 })], ["strip", "stored-a.png"], ["msg-text", "full"]]);
		deepStrictEqual(body.children[0]!.children.map((el) => el.className), ["msg-name", "msg-time", "msg-tag", "mode-ultra"]);
		strictEqual(p.box()!.children[0]!.className, "msg mine sending");
		await p.cut();
		await p.again();
		deepStrictEqual(p.gateway.sent[1]!.data, { ...data, submissionId });
		strictEqual(p.app.send({ type: "input.text", conv: "main", data: { text: "with a file", attachments: ["d1"], submissionId: "own-id" } }), true);
		deepStrictEqual([p.gateway.ids[2], p.box()!.children.length, p.timers.size], ["own-id", 0, 0]);
	} },
	{ name: "O14 a receipt that overtakes its message leaves the row until the message is drawn, and stops the clock and the resend", async run(m) {
		const p = await started(m);
		const sending = m.t("outbox.sending");
		const next = (): void => { p.socket.onmessage?.({ data: JSON.stringify(p.socket.answers.shift()) }); };
		p.type("one");
		next();
		deepStrictEqual([p.rows(), p.timers.size], [[{ text: "one", tag: sending }], 0]);
		next();
		deepStrictEqual(p.rows(), plain("one"));
		// The break takes the message after its receipt: the missed history brings it, and nothing is sent again.
		p.type("two");
		next();
		await p.cut();
		deepStrictEqual(p.rows(), [...plain("one"), { text: "two", tag: sending }]);
		await p.again();
		deepStrictEqual([p.rows(), p.gateway.sent.length], [plain("one", "two"), 2]);
		// A message already on screen, and one of another conversation, have nothing to wait for.
		p.type("three");
		const [receipt, message] = p.socket.answers.splice(0);
		p.socket.answers.push({ ...message!, data: { text: "three" } }, receipt!);
		await p.deliver();
		deepStrictEqual(p.rows(), plain("one", "two", "three"));
		p.type("four");
		p.app.selectConversation("side");
		p.socket.answers.splice(1);
		await p.deliver();
		p.app.selectConversation("main");
		await settled();
		deepStrictEqual(p.rows(), []);
		// Another conversation's page does not end the waiting.
		await p.deliver();
		p.type("five");
		next();
		p.socket.answers = [{ type: "history", data: { conv: "side", mode: "latest", events: [], hasMore: false } }];
		await p.deliver();
		deepStrictEqual(p.rows().at(-1), { text: "five", tag: sending });
	} },
	{ name: "O15 a text saved before its send goes out once with its old id after the page was closed and opened, and its copy goes with the receipt", async run(m) {
		const first = await started(m);
		const { gateway, storage } = first;
		const take = gateway.take.bind(gateway), savedAtSend: number[] = [];
		gateway.take = (socket, frame) => { if (frame.type === "input.text") savedAtSend.push(storage.length); take(socket, frame); };
		first.socket.lost = true;
		first.type("never arrived");
		deepStrictEqual([savedAtSend, [...storage.items.keys()]], [[1], [`zgw.outbox.${gateway.ids[0]}`]]);
		// The page closes here, and a new one opens on the same storage.
		const second = page(m, gateway, storage);
		await settled();
		deepStrictEqual(second.rows(), [{ text: "never arrived", tag: m.t("outbox.sending") }]);
		second.app.connect();
		second.opened();
		await second.deliver();
		deepStrictEqual([gateway.texts, second.rows(), storage.length], [["never arrived"], plain("never arrived"), 0]);
		strictEqual(gateway.ids[0], gateway.ids[1]);
		// Stored, and closed before the receipt: still one message, and the receipt alone removes the copy.
		second.type("answer missed");
		strictEqual(storage.length, 1);
		const third = page(m, gateway, storage);
		third.app.connect();
		third.opened();
		for (let i = 0; i < 2; i++) third.socket.onmessage?.({ data: JSON.stringify(third.socket.answers.splice(third.socket.answers.findIndex((a) => a.type !== "history"), 1)[0]) });
		strictEqual(storage.length, 0);
		await third.deliver();
		deepStrictEqual([gateway.texts, third.rows()], [["never arrived", "answer missed"], plain("never arrived", "answer missed")]);
		// Taken without a message, and the message of a text whose tab is gone.
		third.type("/version");
		third.type("held secret");
		storage.setItem("zgw.outbox.gone", storage.getItem(storage.key(0)!)!);
		third.socket.answers.push({ type: "message.user", conv: "main", seq: 95, data: { text: "of the closed tab", submissionId: "gone" } });
		await third.deliver();
		strictEqual(storage.length, 0);
	} },
	{ name: "O16 saved texts of two tabs go out in the order they were written, and a refused one keeps its state, its actions and its copy", async run(m) {
		const one = await started(m);
		const { gateway, storage } = one;
		one.type("refused");
		await one.deliver();
		one.socket.lost = true;
		one.type("a");
		const two = page(m, new Gateway(), storage);
		two.app.connect();
		two.opened();
		two.type("b");
		one.type("c");
		await one.press("refused", "outbox.retry");
		deepStrictEqual(storage.length, 4);
		const reopened = await started(m, gateway, storage);
		deepStrictEqual(gateway.sent.slice(-4).map((f) => f.data.text), ["a", "b", "c", "refused"]);
		deepStrictEqual([gateway.texts, storage.texts], [["a", "b", "c"], ["refused"]]);
		deepStrictEqual(reopened.rows(), [...plain("a", "b", "c"), { text: "refused", tag: m.t("outbox.failed") }]);
		const count = gateway.sent.length;
		const last = await started(m, gateway, storage);
		strictEqual(gateway.sent.length, count);
		deepStrictEqual(last.rows().at(-1), { text: "refused", tag: m.t("outbox.failed") });
		await last.press("refused", "outbox.remove");
		strictEqual(storage.length, 0);
	} },
	{ name: "O17 opened on a gateway without receipts, a saved text is not sent again and says that its delivery is unknown, also the next time", async run(m) {
		const first = await started(m);
		const { gateway, storage } = first;
		first.type("maybe");
		gateway.receipts = false;
		const unknown = { text: "maybe", tag: m.t("outbox.unknown") };
		for (let i = 0; i < 2; i++) {
			const p = await started(m, gateway, storage);
			deepStrictEqual([gateway.sent.length, p.rows(), JSON.parse([...storage.items.values()][0]!).state], [1, [...plain("maybe"), unknown], "unknown"]);
		}
		// Even a gateway with receipts gets it only when the user says so.
		gateway.receipts = true;
		const p = await started(m, gateway, storage);
		deepStrictEqual([gateway.sent.length, p.rows().at(-1)], [1, unknown]);
		await p.press("maybe", "outbox.retry");
		strictEqual(gateway.ids[1], gateway.ids[0]);
	} },
	{ name: "O18 a broken saved copy is dropped, and the good one beside it still goes out", async run(m) {
		const storage = new FakeStorage(), gateway = new Gateway();
		const good = { conv: "main", data: { text: "good" }, state: "sending", at: 1, order: 1 };
		storage.setItem("zgw.outbox.good", JSON.stringify(good));
		const broken = [{ conv: 1 }, { data: undefined }, { data: { text: 5 } }, { data: { text: "x", images: "a.png" } }, { data: { text: "x", references: 3 } }, { at: "1" }, { order: null }, { state: "later" }];
		broken.forEach((change, at) => storage.setItem(`zgw.outbox.bad${at}`, JSON.stringify({ ...good, ...change })));
		storage.setItem("zgw.outbox.cut", '{"conv":"main"');
		storage.setItem("zgw.outbox.null", "null");
		storage.setItem("zgw.memo", "not an outbox copy");
		const p = page(m, gateway, storage);
		deepStrictEqual([...storage.items.keys()], ["zgw.outbox.good", "zgw.memo"]);
		p.app.connect();
		p.opened();
		await p.deliver();
		deepStrictEqual([gateway.ids, p.rows(), [...storage.items.keys()]], [["good"], plain("good"), ["zgw.memo"]]);
	} },
	{ name: "O19 a full or blocked storage never holds up the start, a send, its receipt or the order", async run(m) {
		const blocked = (): never => { throw new Error("blocked"); };
		const full = Object.assign(new FakeStorage(), { setItem: blocked });
		const shut = Object.assign(new FakeStorage(), { setItem: blocked, removeItem: blocked, getItem: blocked, key: blocked });
		shut.items.set("zgw.outbox.x", "{}");
		for (const storage of [full, shut]) {
			const p = await started(m, new Gateway(), storage);
			p.type("one");
			await p.deliver();
			p.socket.lost = true;
			p.type("two");
			p.type("three");
			await p.cut();
			await p.again();
			deepStrictEqual([p.gateway.texts, p.rows()], [["one", "two", "three"], plain("one", "two", "three")]);
		}
	} },
	{ name: "O20 a refused text stays refused after the page was closed and opened: nothing goes out until the user sends it again, once and with its old id", async run(m) {
		const first = await started(m);
		const { gateway, storage } = first;
		const savedState = (): string => JSON.parse([...storage.items.values()][0]!).state;
		first.type("refused");
		strictEqual(savedState(), "sending");
		await first.deliver();
		strictEqual(savedState(), "failed");
		const p = await started(m, gateway, storage);
		await p.cut();
		await p.again();
		deepStrictEqual([gateway.sent.length, p.rows(), p.timers.size], [1, [{ text: "refused", tag: m.t("outbox.failed") }], 0]);
		deepStrictEqual(p.box()!.querySelectorAll("button").map((el) => el.textContent), [m.t("outbox.retry"), m.t("outbox.remove")]);
		const take = gateway.take.bind(gateway), statesAtSend: string[] = [];
		gateway.take = (socket, frame) => { if (frame.type === "input.text") statesAtSend.push(savedState()); take(socket, frame); };
		await p.press("refused", "outbox.retry");
		deepStrictEqual([gateway.sent.length, gateway.ids[1], statesAtSend], [2, gateway.ids[0], ["sending"]]);
	} },
	{ name: "O21 a saved copy without a state counts as sending", async run(m) {
		const storage = new FakeStorage();
		storage.setItem("zgw.outbox.old", JSON.stringify({ conv: "main", data: { text: "old copy" }, at: 1, order: 1 }));
		const p = await started(m, new Gateway(), storage);
		deepStrictEqual([p.gateway.ids, p.rows(), storage.length], [["old"], plain("old copy"), 0]);
	} },
	{ name: "O13 a socket that closes under the queue keeps the rest for the next connection", run(m) {
		let open = 0, changes = 0;
		const sent: string[] = [], dropped: string[] = [];
		let id = 0;
		const box = m.outbox.createOutbox({
			transmit: (frame) => { if (open === 0) return false; open -= 1; sent.push(`${frame.data.submissionId ?? "-"}:${frame.data.text}`); return true; },
			drop: () => { dropped.push("drop"); }, undrawn: () => false, storage: new FakeStorage(), changed: () => { changes += 1; }, id: () => `id${++id}`, now: () => 5, setTimer: () => 1, clearTimer() {},
		});
		const snapshot = (textReceipts?: number) => box.receive({ type: "state.snapshot", data: { capabilities: { textReceipts } } });
		for (const text of ["a", "b", "c"]) strictEqual(box.add("main", { text }), true);
		open = 1;
		snapshot(1);
		strictEqual(changes, 4);
		deepStrictEqual([sent, box.entries("main").length, box.entries("main")[0]!.at], [["id1:a"], 3, 5]);
		box.disconnect();
		open = 1;
		snapshot();
		deepStrictEqual([sent, box.entries("main").map((e) => [e.id, e.state])], [["id1:a", "-:b"], [["id1", "unknown"], ["id3", "sending"]]]);
		// On a gateway without receipts the socket alone says whether a text was taken.
		strictEqual(box.add("main", { text: "d" }), false);
		open = 1;
		changes = 0;
		box.receive({ type: "error", data: { message: "another request" } });
		box.receive({ type: "input.receipt", data: { submissionId: "nobody", state: "stored" } });
		box.retry("nobody");
		deepStrictEqual([box.entries("main").length, changes, open, dropped], [2, 0, 1, []]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/outbox.js", anchor: "function parseCopy(" },
	{ file: "web/outbox.js", anchor: "export function createOutbox(" },
	{ file: "web/app.js", anchor: "if (obj.type === \"input.text\" && !obj.data.submissionId) return outbox.add(", lines: 1 },
	{ file: "web/app.js", anchor: "function outboxAction(" },
	{ file: "web/app.js", anchor: "function outboxRow(" },
	{ file: "web/app.js", anchor: "for (const [id, row] of rows) {", lines: 13 },
	{ file: "web/app.js", anchor: "applyHistory(unseenEvents(page.events, hist.seen));", lines: 1 },
	{ file: "web/app.js", anchor: "outbox.receive(e);", lines: 1 },
	{ file: "web/app.js", anchor: "outbox.disconnect();", lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	// A whole-line call or assignment is removed.
	{ name: "statement-drop", pattern: /^\s*(?:[\w.]+ = .*|[\w.]+\(.*\)|if \([^{}]*\) [\w.]+\(.*\));$/g, replace: () => "" },
	// An entry changes to another state than the one it is in.
	{ name: "state-swap", pattern: /"(?:sending|failed)"/g, replace: (match) => match === '"sending"' ? '"failed"' : '"sending"' },
];
