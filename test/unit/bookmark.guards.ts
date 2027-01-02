import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Gateway from "../../src/bookmark.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as Web from "../../web/bookmark.js";
import type * as I18n from "../../web/i18n.js";
import type * as Reference from "../../web/reference.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeEl, FakeEvent } from "../fixtures/tour-dom.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Improvement 996 (work f264ccd4): the one bookmark of main's chat. The gateway's part is src/bookmark.ts over a real store, the page's is
// web/bookmark.js and the functions of web/app.js that go back to the marked message. Where the list then stays is in follow-web.guards.ts.

export interface Modules {
	readonly gateway: typeof Gateway;
	readonly store: typeof StoreModule;
	readonly web: typeof Web;
	readonly i18n: typeof I18n;
	readonly reference: typeof Reference;
	/** The text of web/app.js. */
	readonly app: string;
}

export const load = async (_src: string, root: string): Promise<Modules> => ({
	gateway: await import(join(root, "src/bookmark.ts")),
	store: await import(join(root, "src/store.ts")),
	web: await import(join(root, "web/bookmark.js")),
	i18n: await import(join(root, "web/i18n.js")),
	reference: await import(join(root, "web/reference.js")),
	app: readFileSync(join(root, "web/app.js"), "utf8"),
});

function withStore(m: Modules, run: (store: StoreModule.Store, reopen: () => StoreModule.Store) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-bookmark-"));
	let store = new m.store.Store(dir);
	try {
		run(store, () => {
			store.close();
			store = new m.store.Store(dir);
			return store;
		});
	} finally {
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

/** The messages of a chat with the buttons that web/reference.js and web/app.js give them. */
function chat(m: Modules) {
	// Another test file of the same run may have left the page in Korean.
	m.i18n.setLanguage("en", null);
	const doc = new FakeDocument(), list = doc.createElement("section"), jump = doc.createElement("button");
	doc.body.append(list, jump);
	const page = { conv: "main", saved: [] as (number | null)[], sought: [] as number[] };
	const bookmark = m.web.createBookmark({
		list: list as unknown as HTMLElement, jump: jump as unknown as HTMLElement, open: () => page.conv === "main",
		save: (seq) => { page.saved.push(seq); }, seek: (seq) => { page.sought.push(seq); },
	});
	const row = (seq: number, notice: boolean): FakeEl => {
		const made = doc.createElement("div"), head = doc.createElement("div"), reference = doc.createElement("button");
		made.className = "msg";
		head.className = "msg-head";
		reference.className = "msg-ref-btn";
		if (!notice) head.append(reference);
		made.append(head);
		bookmark.offer(made as unknown as HTMLElement, seq);
		return made;
	};
	const button = (of: FakeEl): FakeEl | null => of.querySelector(".msg-mark-btn");
	return {
		list, jump, page, bookmark, button,
		/** `notice`: one before longer work, which can't be referred to. */
		add(seq: number, notice = false): FakeEl {
			const made = row(seq, notice);
			list.append(made);
			return made;
		},
		marked: () => list.querySelectorAll(".bookmarked").map((el) => Number(el.dataset.markSeq)),
		look: (of: FakeEl) => [button(of)!.getAttribute("aria-pressed"), (button(of) as unknown as { title: string }).title, button(of)!.dataset.i18nAttr],
	};
}

const FREE = ["false", "Bookmark this message. There's only one, so it takes the place of the last one.", "title:bookmark.add;aria-label:bookmark.label"];
const TAKEN = ["true", "Remove the bookmark", "title:bookmark.remove;aria-label:bookmark.label"];

/** The page's way back to a message over a history that comes in pages. The rows stand 100px under each other. */
function history(m: Modules, oldest: number | null, hasMore: boolean) {
	const doc = new FakeDocument(), list = doc.createElement("section");
	doc.body.append(list);
	const page = { asked: [] as unknown[], said: [] as unknown[], opened: [] as string[], closed: 0, centred: [] as unknown[], navs: 0, online: true };
	const hist = { conv: "main", oldest, hasMore, loading: false }, state = { current: "main" };
	const scroll = { pinned: true, jumps: [] as number[], jumpTo(top: number) { scroll.jumps.push(top); scroll.pinned = false; } };
	const number = (name: string) => Number(new RegExp(`^const ${name} = (\\d+);`, "m").exec(m.app)![1]);
	const app = appFunctions<{ seekBookmarked(seq: number): void; showOriginal(decision: { ownerConv: string; id: string }): void; locate(): void; loadOlder(): void }>(
		m.app, ["seekBookmarked", "showOriginal", "showCard", "locate", "loadOlder"], {
			sought: null, HISTORY_PAGE: number("HISTORY_PAGE"), HISTORY_SEEK_PAGE: number("HISTORY_SEEK_PAGE"), els: { messages: list }, state, hist, scroll,
			sendHistory: (data: unknown) => { if (page.online) page.asked.push(data); return page.online; },
			rowTop: (row: FakeEl) => list.children.indexOf(row) * 100, cardFor: (id: string) => list.querySelector(`#${id}`), originalActionId: (decision: { id: string }) => decision.id,
			closeInbox: () => { page.closed++; }, selectConversation: (id: string) => { page.opened.push(id); state.current = id; },
			updateScrollNav: () => { page.navs++; }, systemLine: (...line: unknown[]) => { page.said.push(line); }, t: (key: string) => key,
		});
	const put = (el: FakeEl): FakeEl => {
		(el as unknown as { scrollIntoView(how: unknown): void }).scrollIntoView = (how) => { page.centred.push(how); };
		list.insertBefore(el, list.children[0] ?? null);
		return el;
	};
	return {
		app, doc, hist, page, scroll, state,
		row(seq: number): FakeEl {
			const el = doc.createElement("div");
			el.className = "msg";
			el.dataset.markSeq = String(seq);
			return put(el);
		},
		card(id: string): FakeEl {
			const el = doc.createElement("div");
			el.id = id;
			return put(el);
		},
		/** A page of the history has been drawn, as applyHistoryPage does it. */
		drawn(next: number, more: boolean) {
			Object.assign(hist, { loading: false, oldest: next, hasMore: more });
			app.locate();
		},
	};
}

const older = (before: number, limit: number) => ({ conv: "main", before, limit });

/** What renderEvent of web/app.js gives each of these stored events of main: a bookmark button, one to refer to it, its words. */
function drawn(m: Modules, events: readonly { readonly type: string; readonly data: Record<string, unknown> }[]) {
	const rows: { bookmark?: number; reference?: number; classes: string[]; words: string[] }[] = [];
	const made = new Map<unknown, (typeof rows)[number]>();
	const messageRow = () => {
		const row = { classes: [] as string[], words: [] as string[] };
		const parentElement = { dataset: {}, classList: { add: (name: string) => { row.classes.push(name); } } };
		rows.push(row);
		made.set(parentElement, row);
		return { parentElement, appendChild() {} };
	};
	const words = (body: { parentElement: unknown }, text: string) => { made.get(body.parentElement)!.words.push(text); };
	const nothing = () => {};
	const { renderEvent } = appFunctions<{ renderEvent(event: unknown, fromHistory: boolean): void }>(m.app, ["renderEvent"], {
		renderSeq: null, renderAt: null, sink: {}, nickname: "", state: { liveItems: new Map() }, lastSent: { rec: null }, documentSources: new Map(), resolvedSeen: new Map(),
		messageRow, botRow: messageRow, textBlock: words, ownText: words, visibleOwnerText: (data: { text: string }) => data.text,
		decisionCommand: () => false, knownMode: () => null, sentReferences: () => [], validDocument: () => true, referenceSource: m.reference.referenceSource,
		imageStrip: nothing, sentDocumentBlock: nothing, setLastSent: nothing, nextLastSent: nothing, rememberSent: nothing, markRead: nothing, renderProgress: nothing, renderApproval: nothing, systemLine: nothing,
		agentWarningText: () => null, isCollaborationFallback: () => false, t: (key: string) => key, turnStats: { accept: nothing },
		markReferenceable: (row: unknown, source: { seq: number }) => { made.get(row)!.reference = source.seq; },
		bookmark: { offer: (row: unknown, seq: number) => { made.get(row)!.bookmark = seq; } },
	});
	events.forEach((event, i) => renderEvent({ seq: i + 1, conv: "main", ts: "2027-01-02T00:00:00.000Z", ...event }, true));
	return rows;
}

/** What onServerEvent of web/app.js tells the page's bookmark of these frames of the gateway. */
function told(m: Modules, frames: readonly { readonly type: string; readonly data: Record<string, unknown> }[]): unknown[] {
	const said: unknown[] = [], nothing = () => {};
	const { onServerEvent } = appFunctions<{ onServerEvent(event: unknown): void }>(m.app, ["onServerEvent"], {
		devLog: nothing, applyWaits: [], reconcileAgents: () => false, agentState: { list: [] }, loadAgents: nothing, hist: { conv: "main", seen: new Set() }, state: { current: "main" }, documents: { snapshot: nothing },
		recountPending: nothing, applyActivitySnapshot: nothing, activity: {}, tellLogoTurn: nothing, applyWorkStatusSnapshot: nothing, workStatus: {}, renderWorkStatusAll: nothing, setOmo: nothing, syncInbox: nothing,
		selectConversation: nothing, bookmark: { receive: (seq: unknown) => { said.push(seq); } },
	});
	for (const frame of frames) onServerEvent({ conv: "*", ...frame });
	return said;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "G01 the gateway keeps one bookmark, the last one, over a restart, and null takes it away", run: (m) => withStore(m, (store, reopen) => {
		const { readBookmark, saveBookmark } = m.gateway;
		deepStrictEqual(readBookmark(store), { seq: null, notice: null });
		const mine = store.appendEvent("main", "message.user", { text: "question" }).seq, answer = store.appendEvent("main", "message.final", { text: "answer" }).seq;
		for (const seq of [mine, answer]) deepStrictEqual([saveBookmark(store, { seq }), readBookmark(store)], [{ seq, notice: null }, { seq, notice: null }]);
		const again = reopen();
		deepStrictEqual(readBookmark(again), { seq: answer, notice: null });
		deepStrictEqual([saveBookmark(again, { seq: null }), readBookmark(again)], [{ seq: null, notice: null }, { seq: null, notice: null }]);
	}) },
	{ name: "G03 a notice before longer work is taken too, and told apart, so that an app from before it finds no bookmark it can't show", run: (m) => withStore(m, (store, reopen) => {
		const { bookmarkSnapshot, readBookmark, saveBookmark } = m.gateway;
		deepStrictEqual(bookmarkSnapshot(store), { bookmark: null, bookmarkNotice: null });
		const mine = store.appendEvent("main", "message.user", { text: "question" }).seq, notice = store.appendEvent("main", "message.precomment", { text: "I look first" }).seq;
		saveBookmark(store, { seq: mine });
		deepStrictEqual(bookmarkSnapshot(store), { bookmark: mine, bookmarkNotice: null });
		deepStrictEqual(saveBookmark(store, { seq: notice }), { seq: null, notice });
		const again = reopen();
		deepStrictEqual([readBookmark(again), bookmarkSnapshot(again)], [{ seq: null, notice }, { bookmark: null, bookmarkNotice: notice }]);
		const elsewhere = again.appendEvent("agent", "message.precomment", { text: "I look first" }).seq;
		deepStrictEqual(saveBookmark(again, { seq: elsewhere }), { error: "unknown_message", status: 404 });
		deepStrictEqual(readBookmark(again), { seq: null, notice });
	}) },
	{ name: "G02 what is no message of main's chat is refused, and the bookmark stays", run: (m) => withStore(m, (store) => {
		const { readBookmark, saveBookmark } = m.gateway;
		const mine = store.appendEvent("main", "message.user", { text: "question" }).seq;
		saveBookmark(store, { seq: mine });
		const step = store.appendEvent("main", "progress.update", { text: "step" }).seq, card = store.appendEvent("main", "action.request", { actionId: "ask" }).seq, elsewhere = store.appendEvent("agent", "message.final", { text: "answer" }).seq;
		for (const seq of [step, card, elsewhere, elsewhere + 1]) deepStrictEqual(saveBookmark(store, { seq }), { error: "unknown_message", status: 404 });
		for (const body of [null, undefined, "7", 7, {}, { seq: String(mine) }, { seq: mine + 0.5 }, { seq: Number.NaN }]) {
			deepStrictEqual(saveBookmark(store, body), { error: "invalid_bookmark", status: 400 });
		}
		deepStrictEqual(readBookmark(store), { seq: mine, notice: null });
	}) },
	{ name: "W01 a message of main's chat gets one button behind the reference one, not pressed; another conversation has none", run(m) {
		const { add, bookmark, button, list, look, page } = chat(m);
		const row = add(7), notice = add(6, true);
		bookmark.offer(row as unknown as HTMLElement, 7);
		deepStrictEqual([row, notice].map((el) => el.querySelector(".msg-head")!.children.map((child) => child.className)), [["msg-ref-btn", "msg-mark-btn"], ["msg-mark-btn"]]);
		deepStrictEqual([look(row), look(notice)], [FREE, FREE]);
		deepStrictEqual([button(row)!.type, button(row)!.getAttribute("aria-label"), button(row)!.children[0]!.getAttribute("aria-hidden")], ["button", "Bookmark", "true"]);
		page.conv = "agent";
		strictEqual(button(add(8)), null);
		// The rows without a button are left alone.
		bookmark.receive(8);
		strictEqual(list.querySelectorAll(".bookmarked").length, 0);
	} },
	{ name: "W02 a press asks the gateway, and only its word marks the message; a press on the marked one takes the bookmark away", run(m) {
		const { add, bookmark, button, look, marked, page } = chat(m);
		const row = add(7);
		button(row)!.click();
		deepStrictEqual([page.saved, marked(), look(row)], [[7], [], FREE]);
		bookmark.receive(7);
		deepStrictEqual([marked(), look(row)], [[7], TAKEN]);
		button(row)!.children[0]!.click();
		deepStrictEqual([page.saved, marked()], [[7, null], [7]]);
		bookmark.receive(null);
		deepStrictEqual([marked(), look(row)], [[], FREE]);
		row.querySelector(".msg-ref-btn")!.click();
		row.click();
		deepStrictEqual(page.saved, [7, null]);
	} },
	{ name: "W03 one message is marked at a time, also one that comes with an older page", run(m) {
		const { add, bookmark, look, marked } = chat(m);
		const first = add(7);
		add(9);
		bookmark.receive(7);
		bookmark.receive(9);
		deepStrictEqual([marked(), look(first)], [[9], FREE]);
		bookmark.receive(3);
		deepStrictEqual(marked(), []);
		deepStrictEqual(look(add(3)), TAKEN);
		deepStrictEqual(marked(), [3]);
	} },
	{ name: "W04 the button to the bookmark shows over main's chat while there is one, and goes to it", run(m) {
		const { bookmark, jump, page } = chat(m);
		bookmark.show();
		strictEqual(jump.hidden, true);
		bookmark.receive(7);
		strictEqual(jump.hidden, false);
		jump.click();
		deepStrictEqual(page.sought, [7]);
		page.conv = "agent";
		bookmark.show();
		strictEqual(jump.hidden, true);
		page.conv = "main";
		bookmark.show();
		strictEqual(jump.hidden, false);
		bookmark.receive(null);
		strictEqual(jump.hidden, true);
	} },
	{ name: "W05 the same bookmark again, as after a reconnect, leaves it as it is", run(m) {
		const { add, bookmark, jump, look, marked } = chat(m);
		const row = add(7);
		for (let i = 0; i < 2; i++) {
			bookmark.receive(7);
			deepStrictEqual([marked(), look(row), jump.hidden], [[7], TAKEN, false]);
		}
	} },
	{ name: "W06 a bookmark on the page comes to the top at once, takes the focus without a scroll, and nothing is asked for", run(m) {
		const { app, doc, page, row, scroll } = history(m, 5, true);
		const target = row(7);
		row(6);
		app.seekBookmarked(7);
		deepStrictEqual([scroll.jumps, page.asked, page.said, page.navs], [[100], [], [], 1]);
		deepStrictEqual([doc.activeElement === target, doc.lastFocusOptions], [true, { preventScroll: true }]);
		// The focus can be put there, and the Tab key doesn't stop there: -1 is also the value the page's FOCUSABLE leaves out.
		strictEqual(target.getAttribute("tabindex"), "-1");
		app.locate();
		deepStrictEqual(scroll.jumps, [100]);
	} },
	{ name: "W07 an older bookmark is fetched in the largest pages, one at a time, until it is there", run(m) {
		const { app, drawn, page, row, scroll } = history(m, 900, true);
		app.seekBookmarked(7);
		app.locate();
		deepStrictEqual([page.asked, scroll.jumps, scroll.pinned], [[older(900, 500)], [], true]);
		row(450);
		drawn(400, true);
		deepStrictEqual([page.asked, scroll.jumps], [[older(900, 500), older(400, 500)], []]);
		row(7);
		drawn(2, true);
		deepStrictEqual([page.asked.length, scroll.jumps, scroll.pinned, page.said], [2, [0], false, []]);
	} },
	{ name: "W08 a history that ends without the message says so once; a lost connection waits for the next page", run(m) {
		const ended = history(m, 900, true);
		ended.app.seekBookmarked(7);
		ended.drawn(1, false);
		ended.app.locate();
		deepStrictEqual([ended.page.said, ended.page.asked.length], [[["bookmark.missing", true]], 1]);
		const empty = history(m, null, true);
		empty.app.seekBookmarked(7);
		deepStrictEqual([empty.page.said, empty.page.asked], [[["bookmark.missing", true]], []]);
		const lost = history(m, 900, true);
		lost.page.online = false;
		lost.app.seekBookmarked(7);
		deepStrictEqual([lost.page.said, lost.hist.loading], [[], false]);
		lost.row(7);
		lost.drawn(900, true);
		deepStrictEqual(lost.scroll.jumps, [0]);
	} },
	{ name: "W12 whatever the user or main said has the button, and a notice has no other; a step, a card and a line of the gateway have none", run(m) {
		const rows = drawn(m, [
			{ type: "message.user", data: { text: "question" } }, { type: "message.user", data: { text: "", images: ["one.png"] } },
			{ type: "message.user", data: { text: "", attachments: [{ name: "plan.pdf" }] } }, { type: "message.precomment", data: { text: "I look first" } },
			{ type: "message.final", data: { itemId: "a", text: "answer" } }, { type: "progress.update", data: {} }, { type: "action.request", data: { actionId: "q" } }, { type: "notice", data: { message: "line" } },
		]);
		deepStrictEqual(rows.map((row) => [row.bookmark, row.reference]), [[1, 1], [2, 2], [3, 3], [4, undefined], [5, 5]]);
		deepStrictEqual([rows[3]!.classes, rows[3]!.words], [["precomment"], ["I look first"]]);
		deepStrictEqual(drawn(m, [{ type: "message.precomment", data: {} }])[0]!.words, [""]);
	} },
	{ name: "W13 the page hears of a marked message and of a marked notice, in the snapshot and live, and of none from a gateway that says nothing", run(m) {
		deepStrictEqual(told(m, [
			{ type: "state.snapshot", data: { bookmark: 7, bookmarkNotice: null } }, { type: "state.snapshot", data: { bookmark: null, bookmarkNotice: 8 } },
			{ type: "state.snapshot", data: { bookmark: null, bookmarkNotice: null } }, { type: "state.snapshot", data: {} },
			{ type: "bookmark.updated", data: { seq: 7, notice: null } }, { type: "bookmark.updated", data: { seq: null, notice: 8 } },
			{ type: "bookmark.updated", data: { seq: null, notice: null } }, { type: "bookmark.updated", data: { seq: null } },
		]), [7, 8, null, null, 7, 8, null, null]);
	} },
	{ name: "W11 a list near its top asks for the usual page, one at a time, and for none before the first is drawn or after the last", run(m) {
		const { app, hist, page } = history(m, 900, true);
		app.loadOlder();
		app.loadOlder();
		deepStrictEqual([page.asked, hist.loading], [[older(900, 100)], true]);
		for (const [oldest, more] of [[null, true], [900, false]] as const) {
			const none = history(m, oldest, more);
			none.app.loadOlder();
			deepStrictEqual(none.page.asked, []);
		}
	} },
	{ name: "W09 the original card of a decision still comes to the middle, in the usual pages, and is outlined until the focus leaves it", run(m) {
		const { app, card, doc, drawn, page, scroll } = history(m, 900, true);
		app.showOriginal({ ownerConv: "main", id: "ask" });
		deepStrictEqual([page.closed, page.asked, page.opened], [1, [older(900, 100)], []]);
		const target = card("ask");
		drawn(800, true);
		deepStrictEqual([page.centred, scroll.jumps, scroll.pinned, target.classList.contains("located")], [[{ block: "center" }], [], false, true]);
		strictEqual(doc.activeElement, target);
		doc.dispatch(target, new FakeEvent("blur"));
		strictEqual(target.classList.contains("located"), false);
	} },
	{ name: "W10 a card of another conversation waits until that one is drawn, and says its own words when it isn't there", run(m) {
		const { app, drawn, hist, page, state } = history(m, 900, true);
		app.showOriginal({ ownerConv: "agent", id: "ask" });
		app.locate();
		deepStrictEqual([page.opened, state.current, page.asked, page.said], [["agent"], "agent", [], []]);
		hist.conv = "agent";
		drawn(1, false);
		deepStrictEqual(page.said, [["inbox.originalMissing", true]]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/bookmark.ts", anchor: "export function readBookmark(" },
	{ file: "src/bookmark.ts", anchor: "export function bookmarkSnapshot(" },
	{ file: "src/bookmark.ts", anchor: "function bookmarkOn(" },
	{ file: "src/bookmark.ts", anchor: "export function saveBookmark(" },
	{ file: "web/bookmark.js", anchor: "export function createBookmark(" },
	{ file: "web/app.js", anchor: 'case "message.precomment": {', lines: 8 },
	{ file: "web/app.js", anchor: "bookmark.receive(e.data.bookmark ??", lines: 1 },
	{ file: "web/app.js", anchor: "bookmark.receive(e.data.seq ??", lines: 1 },
	{ file: "web/app.js", anchor: "const HISTORY_SEEK_PAGE = ", lines: 1 },
	{ file: "web/app.js", anchor: "function loadOlder(limit" },
	{ file: "web/app.js", anchor: "function showOriginal(decision) {" },
	{ file: "web/app.js", anchor: "function showCard(card) {" },
	{ file: "web/app.js", anchor: "function seekBookmarked(seq) {" },
	{ file: "web/app.js", anchor: "function locate() {" },
];
