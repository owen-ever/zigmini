import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type * as Chatorder from "../../web/chatorder.js";
import type * as Decisions from "../../web/decisions.js";
import type * as Profile from "../../web/profile.js";
import type * as Rows from "../../web/rows.js";
import type * as Tidy from "../../web/tidy.js";
import type * as View from "../../web/workchat.js";
import type { WorkChatHost, WorkChatView } from "../../web/workchat.js";
import type { WorkChatDelivery, WorkChatRow, WorkChatWork } from "../../web/workchat-state.js";
import type * as WorkId from "../../web/workid.js";
import type * as WorkStatus from "../../web/workstatus.js";
import type * as WorkTodo from "../../web/worktodo.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, FakeEl, FakeEvent, press, typeText } from "../fixtures/tour-dom.ts";
import { dictionaryProblems } from "./i18n-dictionaries.ts";
import { cssRules, cssValue } from "./sendmode-web.guards.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// Work 5417268e: the view of a work's own conversation (web/workchat.js) and the page that connects it for a browser test
// (test/fixtures/work-chat-page). The view runs over the small document of test/fixtures/tour-dom.ts with stand-ins for what a page hands
// in. The connection runs the REAL chat functions of web/app.js with connect.js behind them. No text is pinned: every expected text is
// read from web/i18n/workchat.js.

type Language = "en" | "ko";

export interface Modules {
	readonly view: typeof View;
	readonly strings: Readonly<Record<Language, Readonly<Record<string, string>>>>;
	readonly chatorder: typeof Chatorder;
	readonly decisions: typeof Decisions;
	readonly profile: typeof Profile;
	readonly workid: typeof WorkId;
	readonly workstatus: typeof WorkStatus;
	/** The text files of web/ by their path from it. */
	readonly web: ReadonlyMap<string, string>;
	readonly rows: typeof Rows;
	readonly tidy: typeof Tidy;
	readonly todo: typeof WorkTodo;
	readonly todoStrings: Readonly<Record<"en" | "ko", Readonly<Record<string, string>>>>;
}

const TEXT_FILE = /\.(?:js|ts|css|html|md|json|svg)$/;

function textFiles(dir: string, under = ""): [string, string][] {
	return readdirSync(join(dir, under), { withFileTypes: true }).flatMap((entry): [string, string][] => {
		const path = under ? `${under}/${entry.name}` : entry.name;
		if (entry.isDirectory()) return textFiles(dir, path);
		return TEXT_FILE.test(entry.name) ? [[path, readFileSync(join(dir, path), "utf8")]] : [];
	});
}

export const load = async (_src: string, root: string): Promise<Modules> => ({
	view: await import(join(root, "web/workchat.js")),
	strings: (await import(join(root, "web/i18n/workchat.js"))).default,
	chatorder: await import(join(root, "web/chatorder.js")),
	decisions: await import(join(root, "web/decisions.js")),
	profile: await import(join(root, "web/profile.js")),
	workid: await import(join(root, "web/workid.js")),
	workstatus: await import(join(root, "web/workstatus.js")),
	web: new Map(textFiles(join(root, "web"))),
	rows: await import(join(root, "web/rows.js")),
	tidy: await import(join(root, "web/tidy.js")),
	todo: await import(join(root, "web/worktodo.js")),
	todoStrings: (await import(join(root, "web/i18n/worktodo.js")) as { readonly default: Modules["todoStrings"] }).default,
});

/** The element of test/fixtures/tour-dom.ts with what the view and the chat functions of app.js use beyond it. */
class El extends FakeEl {
	scrollTop = 0;
	scrollHeight = 0;
	clientHeight = 0;
	/** How often the text was written: a status is read out again for every write. */
	writes = 0;
	constructor(...made: ConstructorParameters<typeof FakeEl>) {
		super(...made);
		Object.defineProperty(this.style, "setProperty", { value: (name: string, value: string) => void Reflect.set(this.style, name, value) });
	}
	override get textContent(): string { return super.textContent; }
	override set textContent(value: string) {
		this.writes++;
		super.textContent = value;
	}
	after(node: El): void {
		const siblings = (this.parent as El).children as El[];
		(this.parent as El).insertBefore(node, siblings[siblings.indexOf(this) + 1] ?? null);
	}
	toggleAttribute(name: string, on: boolean): void {
		if (on) this.setAttribute(name, "");
		else this.removeAttribute(name);
	}
	appendChild(node: El): El {
		this.append(node);
		return node;
	}
	replaceWith(node: El): void {
		(this.parent as El).insertBefore(node, this);
		this.remove();
	}
	/** As in a browser, the copy has what the element is and not who listens to it. */
	cloneNode(): El {
		const copy = this.doc.createElement(this.tag) as El;
		for (const [name, value] of this.attrs) copy.attrs.set(name, value);
		for (const [name, value] of Object.entries(this)) if (typeof value === "string" && name !== "tag" && name !== "text") Reflect.set(copy, name, value);
		return copy;
	}
}

class Doc extends FakeDocument {
	readonly head = this.createElement("head");
	override createElement(tag: string): El { return new El(this, tag); }
}

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
const instruction = (seq: number, second: number, text = `instruction ${seq}`): WorkChatRow => ({ id: `command-${seq}`, at: at(second), type: "instruction", seq, text });
const user = (seq: number, second: number, text: string, delivery: WorkChatDelivery = "sent", images?: string[]): WorkChatRow =>
	({ id: `command-${seq}`, at: at(second), type: "user", seq, text, delivery, ...(images ? { images } : {}) });
const answer = (itemId: string, second: number, text: string): WorkChatRow => ({ id: `entry-${itemId}`, at: at(second), type: "answer", itemId, text });
const tool = (second: number, status: "inProgress" | "completed" | "failed", output?: string): WorkChatRow =>
	({ id: "call-1", at: at(second), type: "tool", itemId: "call-1", name: "bash", summary: "ls", status, ...(output === undefined ? {} : { output }) });
const note = (second: number, kind: "stopped" | "error" | "compacted", text?: string): WorkChatRow =>
	({ id: `note-${second}`, at: at(second), type: "note", note: kind, ...(text === undefined ? {} : { text }) });
const WORK = {
	id: "a", title: "Fixture work", state: "running", stateNote: null, ended: false, answering: false, canWrite: true, refusal: null, clearable: false,
	model: { provider: "provider", id: "model-1", thinkingLevel: "high" }, updatedAt: at(0),
};
const workOf = (change: Partial<WorkChatWork> = {}) => ({ ...WORK, ...change }) as WorkChatWork;
const picture = (name: string, kind: string) => new File(["x"], name, { type: `image/${kind}` });
export const png = (name: string) => picture(name, "png");

interface Call { readonly path: string; readonly init: RequestInit; readonly body: unknown; answer(status: number, body: unknown): void; lost(): void }
interface Upload { readonly file: File; done(name: string): void; fail(reason: string): void }

/** The page's fetch as a stand-in: a case takes each request and answers it, or lets it be lost. */
const fetchInto = (calls: { put(call: Call): void }) => (path: string, init: RequestInit) => new Promise<Pick<Response, "status" | "json">>((resolve, reject) => calls.put({
	path, init, body: typeof init.body === "string" ? JSON.parse(init.body) as unknown : undefined,
	answer: (status, body) => resolve({ status, json: async () => body }),
	lost: () => reject(new TypeError("no connection")),
}));

/** The calls of a stand-in, taken one by one: next() waits for the first call that no case took yet. */
function mailbox<T extends object>() {
	const kept: T[] = [], waiting: ((item: T) => void)[] = [];
	return {
		put(item: T): void {
			const take = waiting.shift();
			if (take) take(item);
			else kept.push(item);
		},
		next: () => new Promise<T>((resolve) => {
			const item = kept.shift();
			if (item) resolve(item);
			else waiting.push(resolve);
		}),
		kept: () => kept.length,
	};
}

/** How much higher the list gets with each row the page draws, as it does in a browser. */
const ROW_PX = 300;

/** The view over a page of stand-ins that note what the view asks of them. */
export function world(m: Modules, language: Language = "en") {
	const doc = new Doc();
	const host = doc.createElement("section");
	doc.body.append(host);
	const sent: unknown[] = [], details: string[] = [], arranged: [string, boolean][][] = [], held: unknown[] = [], cleared: string[] = [], refused: [string, string[]][] = [];
	const fetches = mailbox<Call>(), uploads = mailbox<Upload>();
	const said = { language, ids: 0, backs: 0, clears: true, refuses: false, questions: [] as { readonly id: string; readonly at: string }[] };
	let redrawn: (() => void)[] = [];
	/** A text of the dictionary. A key that is not there fails the case, so the view can show no text the dictionary lacks. */
	const text = (key: string, params: Readonly<Record<string, string | number>> = {}): string => {
		const found = m.strings[said.language][key];
		if (found === undefined) throw new Error(`no_text:${key}`);
		return found.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]));
	};
	const part = (className: string, content = ""): El => {
		const node = doc.createElement("div");
		node.className = className;
		node.textContent = content;
		return node;
	};
	const high = (node: El): El => {
		scroller.scrollHeight += ROW_PX;
		return node;
	};
	const page: WorkChatHost<El> = {
		t: text,
		send: (frame) => {
			sent.push(frame);
			return true;
		},
		fetch: fetchInto(fetches),
		id: () => `id-${++said.ids}`,
		now: () => Date.UTC(2026, 0, 1, 0, 1),
		names: () => ({ user: "Me", main: "Zig" }),
		stateLabel: ({ state, waitingFor }) => `state ${state}${waitingFor ? ` for ${waitingFor}` : ""}`,
		draw: {
			row({ who, bot, ts, tag }) {
				const row = high(part(bot ? "msg" : "msg mine"));
				row.dataset.who = who;
				if (tag) row.dataset.tag = tag;
				// As the page draws an agent row: with the picture the user gave main.
				const avatar = part(bot ? "avatar bot-avatar" : "avatar me-avatar"), body = part("msg-body"), head = part("msg-head");
				if (bot) m.profile.renderAgentAvatar(avatar as never, "main's own.png");
				head.append(part(bot ? "msg-name bot" : "msg-name"), part("msg-time", ts.slice(11, 16)));
				body.append(head);
				row.append(avatar, body);
				return body;
			},
			text(body, value, streaming = false) {
				const node = part(streaming ? "msg-text streaming" : "msg-text", value);
				body.append(node);
				return node;
			},
			ownText(body, value) {
				const node = part("msg-text", value);
				body.append(node);
				return node;
			},
			retext(node, value) { node.textContent = value; },
			pictures: (names) => part("msg-images", names.join(",")),
			// As renderProgress of web/app.js draws it: what came out is an element of its own at the end of the line.
			tool({ kind, status, summary, output }) {
				const line = high(part("progress"));
				line.append(part("progress-line", `${kind} [${status}] ${summary}`));
				if (output) line.append(part("progress-output", output));
				return line;
			},
			note: (value, error) => high(part(error ? "system error" : "system", value)),
			arrange(parts) {
				arranged.push(parts.flat().map((row) => [row.dataset.who ?? row.className.split(" ")[0]!, row.dataset.answered !== undefined]));
				for (const rows of parts) m.rows.groupReplies(rows as never, () => part("msg-state") as never);
			},
		},
		questions() {
			const told = redrawn;
			redrawn = [];
			for (const tell of told) tell();
			return said.questions;
		},
		question: (id) => high(part("approval", id)),
		details: (id) => { details.push(id); },
		upload: (file) => new Promise((resolve, reject) => uploads.put({ file, done: resolve, fail: (reason) => reject(new Error(reason)) })),
		refuseFiles: (composer, files) => { refused.push([composer.className, files.map((file) => file.name)]); return said.refuses; },
		held: (card) => { held.push(card); },
		clearSlot: async (id) => { cleared.push(id); return said.clears; },
		back: () => { said.backs++; },
	};
	const view = m.view.mountWorkChat<El>(host, page);
	const scroller = host.querySelector('[role="log"]') as El;
	// The page puts the controls into its detail of the work, which stands beside the view.
	const beside = doc.createElement("aside");
	beside.append(view.controls);
	const shown = (selector: string) => ([...host.querySelectorAll(selector), ...beside.querySelectorAll(selector)] as El[]).filter((node) => node.isShown() && node.closest(".closed") === null);
	const buttons = (key: string) => shown("button").filter((node) => node.textContent === text(key));
	const button = (key: string): El => {
		const [found, ...more] = buttons(key);
		if (!found || more.length > 0) throw new Error(`buttons:${key}:${buttons(key).length}`);
		return found;
	};
	const input = () => host.querySelector("textarea") as El;
	const fire = (target: FakeEl, type: string, more: Record<string, unknown> = {}) => doc.dispatch(target, Object.assign(new FakeEvent(type), more));
	const key = (target: FakeEl, name: string, more: Record<string, unknown> = {}) => doc.dispatch(target, Object.assign(new FakeEvent("keydown", { key: name, shiftKey: more.shiftKey === true }), more));
	const frame = (type: string, data: unknown, id: string, ts = new Date(page.now()).toISOString()) => view.frame({ type: `work.chat.${type}`, conv: `work:${id}`, data, ts });
	return {
		doc, host, view, scroller, sent, details, arranged, held, cleared, refused, fetches, uploads, said, text, shown, buttons, button, input, fire, key,
		/** Whether a part that is on screen says this text of the dictionary. */
		says: (name: string, params?: Readonly<Record<string, string | number>>) => ([...host.descendants(), ...beside.descendants()] as El[]).some((node) => node.isShown() && node.text === text(name, params)),
		/** The list from top to bottom: a chat row as who wrote it, under which tag, and what is in it; anything else as its own text. */
		lines: (): string[] => (scroller.children[0]!.children as El[]).filter((box) => box.tag === "div").flatMap((box) => (box.children as El[]).map((item) => item.dataset.who === undefined
			? item.classList.contains("progress") ? [...item.querySelectorAll(".progress-line"), ...item.querySelectorAll(".progress-output")].map((piece) => piece.textContent).join("\n") : item.textContent : `${item.dataset.who}${item.dataset.tag ? ` <${item.dataset.tag}>` : ""}: ${[...(item.querySelector(".msg-body")!.children as El[]).slice(1), ...item.querySelectorAll(".msg-head .wc-delivery")].map((piece) => piece!.textContent).join(" | ")}`)),
		/** Resolves when the view has drawn again. */
		drawn: () => new Promise<void>((resolve) => { redrawn.push(resolve); }),
		page: (rows: WorkChatRow[], more: { before?: string | null; live?: { itemId: string; text: string } | null; work?: WorkChatWork } = {}, id = "a") =>
			frame("page", { workId: id, rows, before: null, live: null, work: workOf({ id }), ...more }, id),
		row: (row: WorkChatRow) => frame("row", { row }, "a"),
		delta: (itemId: string, delta: string, ts?: string) => frame("delta", { itemId, delta }, "a", ts),
		work: (change: Partial<WorkChatWork>, id = "a") => frame("work", { work: workOf({ id, ...change }) }, id),
		write: (value: string) => typeText(doc, input(), value),
		send: () => key(input(), "Enter"),
		pick(files: File[]): void {
			const field = host.querySelector("input") as El;
			Reflect.set(field, "files", files);
			fire(field, "change");
		},
		paste: (files: File[]) => fire(input(), "paste", { clipboardData: { files } }),
		drop: (files: File[]) => fire(host, "drop", { dataTransfer: { files, types: ["Files"] } }),
	};
}

/**
 * The page of test/fixtures/work-chat-page: the REAL make, out, messageRow, textBlock, renderProgress, systemLine and imageStrip of
 * web/app.js with connect.js behind them, as build.ts puts it together. The rest of the page is a stand-in that notes what is asked of it.
 * A name of app.js that is missing here is undefined, so a case fails loudly when connect.js starts to use one.
 */
/** The real connection of web/app.js: the section of the conversation, over the page's own chat functions and stand-ins for the rest of the page. */
function connected(m: Modules, { phone = false, clock = null as { now: number } | null } = {}) {
	const app = m.web.get("app.js")!;
	const doc = new Doc();
	const el = (tag: string, className = ""): El => {
		const node = doc.createElement(tag);
		node.className = className;
		return node;
	};
	const appRoot = el("div", "app"), messages = el("section", "messages"), workPage = el("section", "page work-page"), workTitle = el("h2");
	workTitle.tabIndex = -1;
	workPage.append(workTitle);
	appRoot.append(messages, workPage, el("aside", "work-detail"));
	doc.body.append(appRoot);
	const ids: Record<string, El> = { "work-page": workPage, "work-page-title": workTitle };
	const sent: unknown[] = [], calls: string[] = [], drawings: boolean[] = [], cardDraws: string[] = [], scrolled: number[] = [], registered: unknown[] = [];
	/** What the page offers to the detail of a work. */
	const detail: { talk: { controls(id: string): El | null; events(id: string): unknown[] } | null; pane: { label(): string; mount(host: El, workId: string): void; leave(): void } | null } = { talk: null, pane: null };
	const fetches = mailbox<Call>();
	let redrawn: (() => void)[] = [];
	const listeners = new Map<string, () => void>();
	const history = {
		steps: [] as unknown[],
		state: null as unknown,
		pushState(state: unknown) { this.steps.push(this.state = state); },
		back() {
			this.steps.push("back");
			this.state = { page: "work" };
			listeners.get("popstate")?.();
		},
	};
	const pages = { at: "chat" }, languages: (() => void)[] = [], talks: boolean[] = [];
	const board = { mode: "list", slots: [{ id: "a" }, null, { id: "b" }] as ({ id: string } | null)[] };
	const status: { region: El; onTalk?: (id: string) => void } = { region: el("section", "work-status") };
	const inbox = { state: { items: new Map<string, { id: string }>(), details: new Map<string, { id: string }>() } };
	const applyWaits = new Set<(frame: unknown) => void>();
	class Clock extends Date {
		constructor(...given: [] | [string | number | Date]) { super(given.length === 0 ? Clock.now() : given[0]); }
		static override now(): number { return clock?.now ?? Date.now(); }
	}
	const context: Record<string, unknown> = {
		Date: Clock, arrangeRows: () => {}, document: doc, window: { addEventListener: (type: string, fn: () => void) => void listeners.set(type, fn) }, history, CSS: { escape: (value: string) => value },
		matchMedia: () => ({ matches: phone }), PHONE: 640, pages,
		mountWorkChat: m.view.mountWorkChat, workChatStrings: m.strings, mountWorkTodo: m.todo.mountWorkTodo, workTodoStrings: m.todoStrings, stateWord: m.workstatus.stateWord,
		placeRow: m.chatorder.placeRow, renderAgentAvatar: m.profile.renderAgentAvatar, nicknameInitial: m.profile.nicknameInitial,
		drawDays: m.rows.drawDays, groupReplies: m.rows.groupReplies, uiLocale: () => "en-US",
		// The view asks which questions wait every time it draws, so this is also where a case hears of a draw.
		sortedDecisions(state: Parameters<typeof m.decisions.sortedDecisions>[0]) {
			const told = redrawn;
			redrawn = [];
			for (const tell of told) tell();
			return m.decisions.sortedDecisions(state);
		},
		decisionById: m.decisions.decisionById, isArtifactReview: m.decisions.isArtifactReview,
		t: (key: string) => key, nickname: "Me", agentName: "Zig", bubbleIconUrl: () => "icon.svg", timeLabel: (ts: string) => ts.slice(11, 16),
		els: { messages, app: appRoot }, hist: { newest: 7 }, inbox, applyWaits, $: (id: string) => ids[id],
		side: { work: {
			select: (id: string | null) => void calls.push(`select ${id}`),
			talk: (part: typeof detail.talk) => {
				detail.talk = part;
				talks.push(part !== null);
			},
			offer: (pane: typeof detail.pane) => { detail.pane = pane; },
		} },
		openWork: () => { calls.push("openWork"); pages.at = "work"; },
		statusParts: status, boardView: () => board, renderWorkStatusAll: () => void drawings.push(status.onTalk !== undefined),
		registerStrings: (dict: unknown) => void registered.push(dict), onLanguageChange: (listen: () => void) => void languages.push(listen),
		send: (frame: unknown) => {
			sent.push(frame);
			return true;
		},
		fetch: fetchInto(fetches),
		renderMessage: (node: El, text: string) => { node.textContent = text; }, typedMarkdown: () => ({}),
		scrollToBottom: () => void scrolled.push(1),
		renderCardBody: (card: El, decision: { id: string }) => {
			card.dataset.decisionId = decision.id;
			cardDraws.push(decision.id);
		},
		syncCard: (decision: { id: string }) => void calls.push(`syncCard ${decision.id}`),
		renderInboxList: () => void calls.push("renderInboxList"),
		dismissWorkSlot: (id: string) => void calls.push(`slot ${id}`),
		drawOutput: m.tidy.drawOutput,
		showHeldCard: (card: { id: string }) => void calls.push(`held ${card.id}`),
		documents: { refuseFiles: (_: El, files: readonly File[]) => { calls.push(`refuse ${files.map((file) => file.name).join()}`); return true; } },
		uploadImage: async (file: File) => {
			calls.push(`upload ${file.name}`);
			return `upload of ${file.name}`;
		},
	};
	const scope = new Proxy(context, {
		has: (own, name) => typeof name === "string" && (name in own || !(name in globalThis)),
		get: (own, name) => typeof name === "string" ? own[name] : undefined,
	});
	const own = [/^const progressEls = new Map\(\);$/m.exec(app)![0], ...app.match(/^const PROGRESS_\w+ = .*;$/gm)!];
	const functions = ["make", "out", "messageRow", "textBlock", "ownText", "renderProgress", "systemLine", "imageStrip", "answeredMark"].map((name) => appFunction(app, name));
	const section = /^\/\/ ---- the conversation of a work [\s\S]*?(?=^renderSide\(\);$)/m.exec(app)![0];
	const page = new Function("scope", `with (scope) { {
		let sink = null, sinkSkip = null, renderSeq = null, liveOut = false;
		${[...own, ...functions, section].join("\n")}
		return { view: workChat, host: workChatHost, hide: hideWorkChat, sink: () => sink, progress: progressEls };
	} }`)(scope) as { readonly view: WorkChatView<El>; readonly host: El; hide(): void; sink(): unknown; readonly progress: Map<unknown, unknown> };
	return {
		doc, messages, workPage, workTitle, app: appRoot, sent, calls, drawings, cardDraws, scrolled, registered, history, inbox, page, pages, detail, fetches, board, languages, talks,
		/** The status drawing is drawn again, as after every change of the board. */
		statusDrawn: () => (context.renderWorkStatusAll as () => void)(),
		/** Resolves when the view has drawn again. */
		drawn: () => new Promise<void>((resolve) => { redrawn.push(resolve); }),
		/** A frame of the socket, as onServerEvent of app.js hands it to everyone who waits for frames. */
		frame(value: Record<string, unknown>): void { for (const wait of applyWaits) wait({ ts: new Clock().toISOString(), ...value }); },
		status,
		/** A press on a card of the work status drawing (web/workstatus.js), which without onTalk does what the card did before. */
		press: (id: string) => (status.onTalk ? status.onTalk(id) : void calls.push(`before ${id}`)),
		inboxDrawn: () => (context.renderInboxList as () => void)(),
		synced: (decision: { id: string }, except: unknown = null) => (context.syncCard as (decision: unknown, except: unknown) => void)(decision, except),
	};
}

const OPEN_A = { type: "work.chat.open", data: { workId: "a" } }, CLOSE_A = { type: "work.chat.close", data: { workId: "a" } };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "L01 the page names the view where it takes it in and nowhere else, and a gateway that has it closed offers it nowhere", run(m) {
		const naming = [...m.web].filter(([path, text]) => /workchat/i.test(text) && !/^(i18n\/)?workchat|\.md$/.test(path)).map(([path]) => path).sort();
		deepStrictEqual(naming, ["app.js", "index.html"]);
		const p = connected(m);
		p.frame({ type: "state.snapshot", data: {} });
		p.press("a");
		deepStrictEqual([p.calls, p.sent, p.page.host.hidden, p.detail, p.status.region.hasAttribute("data-talk")], [["before a"], [], true, { talk: null, pane: null }, false]);
	} },
	{ name: "T01 every text is there in English and Korean with the same placeholders, and none has a long dash", run(m) {
		deepStrictEqual(dictionaryProblems(m.strings), []);
		const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
		for (const [key, english] of Object.entries(m.strings.en)) deepStrictEqual(names(m.strings.ko[key] ?? ""), names(english), key);
		deepStrictEqual(Object.values(m.strings).flatMap((side) => Object.entries(side)).filter(([, text]) => /[\u2013\u2014]/.test(text)).map(([key]) => key), []);
	} },
	{ name: "F01 opening a work, another one, a new connection and closing send the frames of the contract", run(m) {
		const w = world(m);
		w.view.open("a");
		w.view.open("b");
		w.view.frame({ type: "state.snapshot", data: {} });
		w.view.close();
		w.view.close();
		w.view.frame({ type: "state.snapshot", data: {} });
		const openB = { type: "work.chat.open", data: { workId: "b" } };
		deepStrictEqual(w.sent, [OPEN_A, CLOSE_A, openB, openB, { type: "work.chat.close", data: { workId: "b" } }]);
	} },
	{ name: "R01 every kind of row is drawn by the page's own function with its speaker and its tag, in the order of the conversation", run(m) {
		for (const language of ["en", "ko"] as const) {
			const w = world(m, language);
			w.view.open("a");
			w.said.questions = [{ id: "q1", at: at(50) }];
			w.page([instruction(1, 1, "do it"), user(2, 2, "wait", "waiting", ["p.png"]), answer("e1", 3, "done"), tool(4, "completed", "out"),
				note(5, "stopped"), note(6, "error", "boom"), note(7, "error"), note(8, "compacted")], { live: { itemId: "e2", text: "half" } });
			const work = w.text("workchat.speaker", { id: "a" });
			deepStrictEqual(w.lines(), [
				"Zig <workchat.tag.instruction>: do it",
				`Me <workchat.tag.direct>: p.png | wait | ${w.text("workchat.delivery.waiting")}`,
				`${work}: done`,
				"bash [completed] ls\nout",
				w.text("workchat.note.stopped"), w.text("workchat.note.errorText", { text: "boom" }), w.text("workchat.note.error"), w.text("workchat.note.compacted"),
				`${work}: `,
				"q1",
				`${work}: half`,
			], language);
			// The work's own rows always carry the product's own picture, whatever picture main has.
			deepStrictEqual(w.shown(".msg").map((row) => row.querySelector("img")?.getAttribute("src")), ["main's own.png", undefined, ...Array.from({ length: 3 }, () => m.profile.DEFAULT_AGENT_AVATAR)], language);
			deepStrictEqual(w.shown(".system").map((line) => line.classList.contains("error")), [false, true, true, false], language);
		}
	} },
	{ name: "R00 a work's own rows carry the name of the product and the start of the work's id, which tell them from main's rows", run(m) {
		const id = "c87375b4-0000-4000-8000-000000000000";
		for (const [language, name] of [["en", "zigmini (c87375b4)"], ["ko", "지그미니(c87375b4)"]] as const) {
			const w = world(m, language);
			w.view.open(id);
			w.page([instruction(1, 1, "do it"), answer("e1", 3, "done")], { work: workOf({ id }) }, id);
			deepStrictEqual(w.lines(), ["Zig <workchat.tag.instruction>: do it", `${name}: done`]);
		}
	} },
	{ name: "R02 a text of the user says how far it got, in every state of the contract", run(m) {
		const w = world(m);
		const states = ["waiting", "sent", "refused", "unknown"] as const;
		w.view.open("a");
		w.page(states.map((delivery, i) => user(i + 1, i + 1, delivery, delivery)));
		deepStrictEqual(w.lines(), states.map((delivery) => `Me <workchat.tag.direct>: ${delivery} | ${w.text(`workchat.delivery.${delivery}`)}`));
		strictEqual(new Set(states.map((delivery) => w.text(`workchat.delivery.${delivery}`))).size, states.length);
		// It stands in the head of the row, beside the time.
		deepStrictEqual(w.shown(".msg").map((row) => row.querySelectorAll(".msg-head .wc-delivery").length), states.map(() => 1));
	} },
	{ name: "R03 a row that comes again is drawn in its place, and what did not change stays the element it was", run(m) {
		const w = world(m);
		const work = w.text("workchat.speaker", { id: "a" });
		w.view.open("a");
		w.said.questions = [{ id: "q1", at: at(50) }];
		w.page([instruction(1, 1), tool(2, "inProgress"), answer("e1", 3, "done")]);
		const before = [...w.shown(".msg"), ...w.shown(".approval")];
		w.row(tool(2, "completed", "out"));
		w.delta("e2", "ha", at(4));
		w.delta("e2", "lf", at(4));
		// The step is the first thing the work did here, so its name stands above it.
		deepStrictEqual(w.lines(), ["Zig <workchat.tag.instruction>: instruction 1", `${work}: `, "bash [completed] ls\nout", `${work}: done`, "q1", `${work}: half`]);
		const after = [...w.shown(".msg"), ...w.shown(".approval")];
		deepStrictEqual([after.length, after[0] === before[0], after[1] === before[1], after[2] === before[2], after[4] === before[3]], [5, true, true, true, true]);
		// The answer that was being written gives way to its row.
		w.row(answer("e2", 4, "half done"));
		deepStrictEqual([w.lines().slice(-2), w.shown(".msg").length], [[`${work}: half done`, "q1"], 4]);
	} },
	{ name: "C01 a text goes to the work's message address under a new id, and its row follows what became of it", async run(m) {
		const w = world(m);
		const mine = (delivery: string) => `Me <workchat.tag.direct>: hello | ${w.text(`workchat.delivery.${delivery}`)}`;
		w.view.open("a");
		w.page([instruction(1, 1)]);
		w.write("hello");
		w.send();
		const call = await w.fetches.next();
		deepStrictEqual([call.path, call.init.method, call.body, w.input().value, w.lines().at(-1)], ["/api/works/a/chat/messages", "POST", { id: "id-1", text: "hello" }, "", mine("sending")]);
		const told = w.drawn();
		call.answer(200, { commandSeq: 2, delivery: "waiting" });
		await told;
		strictEqual(w.lines().at(-1), mine("waiting"));
		w.row({ ...user(2, 2, "hello", "sent"), messageId: "id-1" } as WorkChatRow);
		deepStrictEqual(w.lines(), ["Zig <workchat.tag.instruction>: instruction 1", mine("sent")]);
	} },
	{ name: "C02 Shift+Enter, the Enter that ends a composed syllable and an empty text send nothing", run(m) {
		const w = world(m);
		w.view.open("a");
		w.page([]);
		w.send();
		w.write("hello");
		const kept = [w.key(w.input(), "Enter", { shiftKey: true }), w.key(w.input(), "Enter", { isComposing: true }), w.key(w.input(), "Enter", { keyCode: 229 })];
		deepStrictEqual([kept.map((event) => event.defaultPrevented), w.fetches.kept(), w.input().value], [[false, false, false], 0, "hello"]);
		deepStrictEqual([w.send().defaultPrevented, w.fetches.kept()], [true, 1]);
	} },
	{ name: "C06 a press on a button that leaves the focus in the field ends the syllable being composed first, or it would come back into the emptied field", async run(m) {
		const w = world(m), steps: string[] = [];
		w.view.open("a");
		w.page([]);
		const input = w.input();
		Reflect.set(input, "blur", () => {
			steps.push(`blur ${input.value}`);
			w.fire(input, "compositionend");
		});
		Reflect.set(input, "focus", (how?: FocusOptions) => { steps.push(`focus ${input.value}${how?.preventScroll ? ", without a scroll" : ""}`); });
		w.write("half a word");
		w.fire(input, "compositionstart");
		w.button("workchat.send").click();
		deepStrictEqual([steps, (await w.fetches.next()).body, input.value], [["blur half a word", "focus half a word, without a scroll"], { id: "id-1", text: "half a word" }, ""]);
		// Nothing is composed any more, so the focus stays where it is.
		w.write("a word");
		w.button("workchat.send").click();
		deepStrictEqual([steps.length, (await w.fetches.next()).body], [2, { id: "id-2", text: "a word" }]);
	} },
	{ name: "C03 pictures are picked, pasted or dropped, four at most and of the page's kinds, and go by the names of their uploads", async run(m) {
		const w = world(m);
		w.view.open("a");
		w.page([]);
		w.pick([png("1.png")]);
		w.paste([picture("2.gif", "gif")]);
		// A drop only comes after a drag over the view that it took; a text that is pasted or dragged is left to the browser.
		deepStrictEqual([["Files"], ["text/plain"]].map((types) => w.fire(w.host, "dragover", { dataTransfer: { types } }).defaultPrevented), [true, false]);
		strictEqual(w.paste([]).defaultPrevented, false);
		w.drop([picture("drawing.svg", "svg+xml"), new File(["x"], "notes.pdf", { type: "application/pdf" })]);
		deepStrictEqual([w.shown("img").length, w.says("workchat.picture.types")], [2, true]);
		w.drop([picture("3.jpg", "jpeg"), picture("4.webp", "webp"), png("5.png")]);
		deepStrictEqual([w.shown("img").length, w.says("workchat.picture.max", { max: 4 }), w.says("workchat.picture.types")], [4, true, false]);
		w.shown("button").find((node) => node.getAttribute("aria-label") === w.text("workchat.picture.remove"))!.click();
		strictEqual(w.shown("img").length, 3);
		w.send();
		// The text on its way shows its pictures from their files, which have no names yet.
		deepStrictEqual([w.shown("img").length, w.shown(".msg-images").length], [3, 0]);
		const files: string[] = [];
		for (const name of ["m1", "m2", "m3"]) {
			const upload = await w.uploads.next();
			files.push(upload.file.name);
			upload.done(name);
		}
		deepStrictEqual([files, (await w.fetches.next()).body], [["2.gif", "3.jpg", "4.webp"], { id: "id-1", text: "", images: ["m1", "m2", "m3"] }]);
	} },
	{ name: "C04 a picture that does not upload fails its text with the reason, and sending again uploads only what is missing", async run(m) {
		const w = world(m);
		w.view.open("a");
		w.page([]);
		w.pick([png("1.png"), png("2.png")]);
		w.send();
		(await w.uploads.next()).done("m1");
		const second = await w.uploads.next();
		const told = w.drawn();
		second.fail("too large");
		await told;
		deepStrictEqual([w.says("workchat.failed.picture", { error: "too large" }), w.fetches.kept()], [true, 0]);
		w.button("workchat.retry").click();
		const again = await w.uploads.next();
		again.done("m2");
		deepStrictEqual([again.file.name, (await w.fetches.next()).body], ["2.png", { id: "id-1", text: "", images: ["m1", "m2"] }]);
	} },
	{ name: "C05 a text the gateway did not take says why on its row, and is sent again under the same id or removed", async run(m) {
		const w = world(m);
		const outcomes = [
			["network", (call: Call) => call.lost()],
			["error", (call: Call) => call.answer(500, { error: "work_router_stopped" })],
			["folder_missing", (call: Call) => call.answer(409, { error: "folder_missing" })],
		] as const;
		w.view.open("a");
		w.page([]);
		w.write("hello");
		w.send();
		for (const [failure, outcome] of outcomes) {
			const call = await w.fetches.next();
			const told = w.drawn();
			outcome(call);
			await told;
			deepStrictEqual([call.body, w.says(`workchat.failed.${failure}`)], [{ id: "id-1", text: "hello" }, true], failure);
			if (failure !== "folder_missing") w.button("workchat.retry").click();
		}
		w.button("workchat.remove").click();
		deepStrictEqual([w.lines(), w.fetches.kept(), w.doc.activeElement === w.input()], [[], 0, true]);
	} },
	{ name: "C06 a text the security check holds is handed to the page's card and is not sent a second time from its row", async run(m) {
		const w = world(m);
		w.view.open("a");
		w.page([]);
		w.write("hello");
		w.send();
		const told = w.drawn();
		(await w.fetches.next()).answer(422, { error: "security_check_held", message: "held", held: { id: "held-1" } });
		await told;
		deepStrictEqual([w.says("workchat.failed.held"), w.held, w.buttons("workchat.retry").length, w.buttons("workchat.remove").length], [true, [{ id: "held-1" }], 0, 1]);
	} },
	{ name: "C07 an ended work is told to stay ended, and only the separate reopen sends the text as a new task", async run(m) {
		const w = world(m);
		w.view.open("a");
		w.page([], { work: workOf({ state: "completed", ended: true }) });
		ok(w.says("workchat.ended"));
		w.write("one more question");
		w.send();
		deepStrictEqual((await w.fetches.next()).body, { id: "id-1", text: "one more question" });
		w.write("do this too");
		w.button("workchat.reopen").click();
		deepStrictEqual((await w.fetches.next()).body, { id: "id-2", text: "do this too", reopen: true });
		// A work that still runs has neither the note nor the choice.
		w.work({});
		deepStrictEqual([w.says("workchat.ended"), w.buttons("workchat.reopen").length, w.buttons("workchat.send").length], [false, 0, 1]);
	} },
	{ name: "C08 a work that cannot be written to has no composer and one line that says why", run(m) {
		const w = world(m);
		w.view.open("a");
		// Before the work is known there is nothing to write to and no reason to give yet.
		deepStrictEqual([w.shown("textarea").length, w.says("workchat.loading")], [0, true]);
		w.page([answer("e1", 1, "done")], { work: workOf({ state: "completed", ended: true, canWrite: false, refusal: "folder_missing" }) });
		deepStrictEqual([w.shown("textarea").length, w.buttons("workchat.send").length, w.says("workchat.readonly.folder_missing"), w.says("workchat.loading")], [0, 0, true, false]);
		const pictures = w.shown("img").length;
		w.drop([png("1.png")]);
		strictEqual(w.shown("img").length, pictures, "a dropped picture is not taken");
	} },
	{ name: "D01 a draft belongs to its work: its text and its pictures wait there while another work is open", run(m) {
		const w = world(m);
		w.view.open("a");
		w.page([]);
		w.write("for a");
		w.pick([png("a.png")]);
		w.view.open("b");
		w.page([], {}, "b");
		deepStrictEqual([w.input().value, w.shown("img").length], ["", 0]);
		w.write("for b");
		w.view.open("a");
		w.page([]);
		deepStrictEqual([w.input().value, w.shown("img").length], ["for a", 1]);
	} },
	{ name: "D02 the pictures of a text that did not go out stay shown from their files while another work is open, and are let go with the text", async run(m) {
		const revoked: string[] = [], revoke = URL.revokeObjectURL;
		URL.revokeObjectURL = (url) => void revoked.push(url);
		try {
			const w = world(m);
			const sources = () => w.shown("img").map((img) => Reflect.get(img, "src") as string);
			w.view.open("a");
			w.page([]);
			w.pick([png("1.png"), png("2.png")]);
			const [first, second] = sources();
			w.shown("button").find((node) => node.getAttribute("aria-label") === w.text("workchat.picture.remove"))!.click();
			deepStrictEqual(revoked, [first]);
			w.send();
			const told = w.drawn();
			(await w.uploads.next()).fail("too large");
			await told;
			w.view.open("b");
			w.page([], {}, "b");
			w.view.open("a");
			w.page([]);
			deepStrictEqual([sources(), revoked], [[second], [first]]);
			w.button("workchat.remove").click();
			deepStrictEqual(revoked, [first, second]);
		} finally {
			URL.revokeObjectURL = revoke;
		}
	} },
	{ name: "S01 the answer is stopped at once, and the whole work only after a question whose harmless choice has the focus", async run(m) {
		const w = world(m);
		const question = () => w.shown('[role="group"]');
		w.view.open("a");
		w.page([], { work: workOf({ answering: true }) });
		w.button("workchat.stopAnswer").click();
		const answerStop = await w.fetches.next();
		deepStrictEqual([answerStop.path, answerStop.init.method, answerStop.body, w.button("workchat.stopAnswer").disabled, question().length],
			["/api/works/a/chat/stop", "POST", { id: "id-1", what: "answer" }, true, 0]);
		w.button("workchat.stopWork").click();
		deepStrictEqual([question().length, w.doc.activeElement === w.button("workchat.stopWork.keep"), w.says("workchat.stopWork.ask"), w.fetches.kept()], [1, true, true, 0]);
		// As in every question before something is removed, the answer that does it is filled in the danger colour ("glass stop", web/theme.css).
		deepStrictEqual((question()[0]!.querySelectorAll("button") as El[]).map((node) => node.className), ["wc-btn glass", "wc-btn glass stop"]);
		// Enter on the choice that has the focus keeps the work.
		press(w.doc, w.button("workchat.stopWork.keep"), "Enter");
		deepStrictEqual([question().length, w.fetches.kept(), w.doc.activeElement === w.button("workchat.stopWork")], [0, 0, true]);
		w.button("workchat.stopWork").click();
		(question()[0]!.querySelectorAll("button") as El[]).find((node) => node.textContent === w.text("workchat.stopWork"))!.click();
		const workStop = await w.fetches.next();
		deepStrictEqual([workStop.path, workStop.body, question().length, w.button("workchat.stopWork").disabled], ["/api/works/a/chat/stop", { id: "id-2", what: "work" }, 0, true]);
	} },
	{ name: "S02 Escape closes the open question first, which the page's detail does not hear of, and leaves the view after that", run(m) {
		const w = world(m);
		w.view.open("a");
		w.page([]);
		w.button("workchat.stopWork").click();
		deepStrictEqual([w.key(w.button("workchat.stopWork.keep"), "Escape").defaultPrevented, w.shown('[role="group"]').length, w.said.backs], [true, 0, 0]);
		w.key(w.input(), "Escape");
		w.button("workchat.back").click();
		// An Escape that only ends a composed syllable is not a wish to leave.
		w.key(w.input(), "Escape", { isComposing: true });
		strictEqual(w.said.backs, 2);
	} },
	{ name: "S03 a stop that did not arrive is said and offered again, and one that had nothing to stop is not said", async run(m) {
		const w = world(m);
		w.view.open("a");
		w.page([], { work: workOf({ answering: true }) });
		for (const [outcome, said] of [[(call: Call) => call.lost(), true], [(call: Call) => call.answer(409, { error: "not_running" }), false]] as const) {
			w.button("workchat.stopAnswer").click();
			const told = w.drawn();
			outcome(await w.fetches.next());
			await told;
			deepStrictEqual([w.says("workchat.stop.failed"), w.button("workchat.stopAnswer").disabled], [said, false]);
		}
	} },
	{ name: "H01 the header names the work and its state with the note, and asks the page for the detail of it", run(m) {
		const w = world(m);
		const id = "3737b255-a03f-45da-89c0-2c289697377a";
		w.view.open(id);
		const work = { title: "Write the weekly report", state: "waiting_input", stateNote: "needs an answer" };
		w.page([], { work: workOf({ id, ...work }) }, id);
		const title = w.shown("h2")[0]!, state = w.shown('[role="status"]')[0]!;
		deepStrictEqual([title.textContent, w.doc.activeElement === title, state.textContent, state.getAttribute("data-tone")], ["Write the weekly report", true, "state waiting_inputneeds an answer", "warn"]);
		w.shown("header button").at(-1)!.click();
		deepStrictEqual([w.details, w.shown("header button").map((node) => node.textContent || node.getAttribute("aria-label"))], [[id], [w.text("workchat.back"), w.text("workchat.details")]]);
		// A frame that changes nothing of the header writes nothing there, so the status is not read out again.
		const written = () => [title, ...(state.children as El[])].map((node) => node.writes);
		const before = written();
		w.work(work, id);
		deepStrictEqual(written(), before);
		// A state without a tone of its own is drawn plain, and a work without a note has none.
		w.work({ state: "completed", ended: true }, id);
		deepStrictEqual([state.textContent, state.getAttribute("data-tone")], ["state completed", ""]);
		// Bug 931: the page gets what the work waits for too, so the head can say what the card says.
		w.work({ state: "waiting", waitingFor: "work" }, id);
		strictEqual(state.textContent, "state waiting for work");
	} },
	{ name: "H02 the slot of a finished work is emptied from the view, which says when that failed, and a work that runs offers its stop instead", async run(m) {
		const w = world(m);
		w.view.open("a");
		deepStrictEqual([w.buttons("workchat.stopWork").length, w.says("workchat.loading"), w.says("workchat.empty")], [0, true, false]);
		w.page([]);
		deepStrictEqual([w.says("workchat.loading"), w.says("workchat.empty")], [false, true]);
		deepStrictEqual([w.buttons("workchat.clearSlot").length, w.buttons("workchat.stopWork").length, w.buttons("workchat.stopAnswer").length], [0, 1, 0]);
		// The work ends while the question about stopping it is open: there is nothing left to ask.
		w.button("workchat.stopWork").click();
		w.work({ state: "completed", ended: true, clearable: true });
		w.button("workchat.clearSlot").click();
		deepStrictEqual([w.cleared, w.buttons("workchat.stopWork").length, w.shown('[role="group"]').length, w.button("workchat.clearSlot").disabled], [["a"], 0, 0, true]);
		await Promise.resolve();
		strictEqual(w.says("workchat.clearSlot.failed"), false);
		w.said.clears = false;
		const told = w.drawn();
		w.button("workchat.clearSlot").click();
		await told;
		deepStrictEqual([w.says("workchat.clearSlot.failed"), w.button("workchat.clearSlot").disabled], [true, false]);
	} },
	{ name: "G01 a reply goes to the answer that ended a turn of the work, which carries the mark; what the work writes after it stands under a name of its own", run(m) {
		const w = world(m);
		const last = () => w.arranged.at(-1)!.map(([who, answered]) => [who.replace(/ .*/, ""), answered]);
		const names = () => w.shown(".msg").filter((row) => row.dataset.who?.startsWith("zigmini")).map((row) => !row.classList.contains("follow"));
		const step = (id: string, second: number): WorkChatRow => ({ id, itemId: id, at: at(second), type: "tool", name: "bash", status: "completed", summary: "ls", output: "out" });
		const ends = (itemId: string, second: number, text: string): WorkChatRow => ({ ...answer(itemId, second, text), ends: true }) as WorkChatRow;
		w.view.open("a");
		w.page([instruction(1, 1), answer("e1", 2, "first I look"), step("t1", 3), ends("e2", 4, "done"), ends("e3", 5, "later, by itself"), answer("e4", 6, "one more look"), step("t2", 7)], { work: workOf({ answering: true }) });
		deepStrictEqual(last(), [["Zig", false], ["zigmini", false], ["progress", false], ["zigmini", true], ["zigmini", true], ["zigmini", false], ["progress", false]]);
		deepStrictEqual(names(), [true, false, true, true]);
		// What the work says on the way to its answer is set smaller, as in the main chat.
		deepStrictEqual(w.shown(".msg").filter((row) => row.classList.contains("precomment")).map((row) => row.querySelector(".msg-body")!.children.at(-1)!.textContent), ["first I look", "one more look"]);
		const small = () => w.shown(".msg").filter((row) => row.classList.contains("precomment")).map((row) => row.querySelector(".msg-body")!.children.at(-1)!.textContent);
		// The turning mark stands with the name of the reply that is being written, and nowhere once it is done.
		const busy = () => w.shown(".wc-busy").length;
		strictEqual(busy(), 1);
		const times = w.arranged.length;
		w.work({ answering: true });
		strictEqual(w.arranged.length, times, "nothing changed, so nothing is arranged again");
		w.work({ answering: false });
		// Arranged once more it is the same.
		deepStrictEqual([busy(), small()], [0, ["first I look", "one more look"]]);
		// Behind a newer text of the user, and behind an answer that ended the turn, the work has written nothing yet.
		w.work({ answering: true });
		w.row(user(3, 8, "more"));
		strictEqual(busy(), 0);
		w.delta("e5", "ha");
		strictEqual(busy(), 1);
		w.row(ends("e5", 9, "half"));
		strictEqual(busy(), 0);
		// An answer that ended its turn is an answer, whatever comes behind it, and so is one that was cut off.
		w.row(step("t3", 10));
		w.row(answer("e6", 11, "cut o"));
		w.row(note(12, "stopped"));
		deepStrictEqual(small(), ["first I look", "one more look"]);
	} },
	{ name: "G04 a reply that starts with a step has its name above that step, and the name goes when the older rows show whose step it is", run(m) {
		const w = world(m);
		const step = (id: string, second: number): WorkChatRow => ({ id, itemId: id, at: at(second), type: "tool", name: "bash", status: "completed", summary: "ls", output: "out" });
		const drawn = () => (w.scroller.children[0]!.children as El[]).filter((box) => box.tag === "div").flatMap((box) => box.children as El[]).map((item) => `${item.dataset.who?.split(" ")[0] ?? item.className.split(" ")[0]}${item.classList.contains("follow") ? " follows" : ""}`);
		w.view.open("a");
		w.page([step("t1", 2), { ...answer("e1", 3, "done"), ends: true } as WorkChatRow, user(2, 4, "hi"), step("t2", 5), step("t3", 6)], { before: "b", work: workOf({ answering: true }) });
		deepStrictEqual(drawn(), ["zigmini", "progress follows", "zigmini follows", "Me", "zigmini", "progress follows", "progress follows"]);
		// The turning mark stands with the name of the reply that has only steps so far.
		deepStrictEqual(w.shown(".wc-busy").length, 1);
		// A row that comes in front makes the step part of what the work wrote before it.
		w.row(answer("e0", 1, "first"));
		deepStrictEqual(drawn().slice(0, 3), ["zigmini", "progress follows", "zigmini follows"]);
		strictEqual(w.lines().filter((line) => line.includes("first")).length, 1);
	} },
	{ name: "G05 hidden steps leave no trace: no name over a reply that has only steps yet, the answer under a name of its own, and what was said before a step stays small", run(m) {
		const w = world(m);
		const step = (id: string, second: number): WorkChatRow => ({ id, itemId: id, at: at(second), type: "tool", name: "bash", status: "completed", summary: "ls", output: "out" });
		const drawn = () => (w.scroller.children[0]!.children as El[]).filter((box) => box.tag === "div").flatMap((box) => box.children as El[]).map((item) => `${item.dataset.who?.split(" ")[0] ?? item.className.split(" ")[0]}${item.classList.contains("follow") ? " follows" : ""}`);
		const small = () => w.shown(".msg").filter((row) => row.classList.contains("precomment")).map((row) => row.querySelector(".msg-body")!.children.at(-1)!.textContent);
		w.view.open("a");
		w.page([instruction(1, 1), step("t0", 2), answer("e1", 3, "first I look"), step("t1", 4), { ...answer("e2", 5, "done"), ends: true } as WorkChatRow, user(2, 6, "hi"), step("t2", 7)], { work: workOf({ answering: true }) });
		const before = drawn();
		deepStrictEqual(before, ["Zig", "zigmini", "progress follows", "zigmini follows", "progress follows", "zigmini follows", "Me", "zigmini", "progress follows"]);
		w.view.steps(false);
		deepStrictEqual([drawn(), small()], [["Zig", "zigmini", "zigmini follows", "Me"], ["first I look"]]);
		w.view.steps(true);
		deepStrictEqual([drawn(), small()], [before, ["first I look"]]);
		const times = w.arranged.length;
		w.view.steps(true);
		strictEqual(w.arranged.length, times, "the same choice draws nothing");
		// A step that comes while they are hidden draws no row, and what was said before it turns small all the same.
		w.view.steps(false);
		w.row(answer("e3", 8, "one more look"));
		deepStrictEqual(small(), ["first I look"]);
		w.row(step("t3", 9));
		deepStrictEqual([drawn().length, small()], [5, ["first I look", "one more look"]]);
	} },
	{ name: "O01 opened again, the view follows the end of its list, has no question open and offers no way to new rows before there are any", run(m) {
		const w = world(m);
		w.view.open("a");
		w.page([instruction(1, 1), answer("e1", 2, "one")]);
		deepStrictEqual([w.says("workchat.loading"), w.says("workchat.empty")], [false, false]);
		w.button("workchat.stopWork").click();
		strictEqual(w.shown('[role="group"]').length, 1);
		w.view.open("a");
		strictEqual(w.shown('[role="group"]').length, 0);
		w.scroller.clientHeight = 400;
		w.scroller.scrollHeight = 4000;
		w.scroller.scrollTop = 1000;
		w.fire(w.scroller, "scroll");
		strictEqual(w.buttons("workchat.new").length, 0);
		// The first words of an answer are something, though no row is there yet.
		w.view.open("b");
		w.page([], { live: { itemId: "e1", text: "half" } }, "b");
		deepStrictEqual([w.says("workchat.empty"), w.says("workchat.loading")], [false, false]);
	} },
	{ name: "G02 what a tool gave stands short in its line, and a press shows all of it and hides it again", run(m) {
		const w = world(m);
		w.view.open("a");
		const tool = (id: string, output?: string): WorkChatRow => ({ id, itemId: id, at: at(1), type: "tool", name: "bash", status: "completed", summary: "ls", ...(output === undefined ? {} : { output }) });
		// The gateway shortens a long output and says how many lines it had.
		w.page([{ ...tool("t1", "one\ntwo\nthree\n"), lines: 214 } as WorkChatRow, tool("t2", "alone"), tool("t3")]);
		const results = () => w.shown(".wc-result");
		deepStrictEqual(results().map((node) => [node.textContent, node.getAttribute("aria-expanded")]), [[w.text("workchat.tool.more", { first: "one", count: 213 }), "false"], ["alone", "false"]]);
		deepStrictEqual(w.shown(".progress-output").length, 0);
		results()[0]!.click();
		deepStrictEqual([w.shown(".progress-output").map((node) => node.textContent), results()[0]!.getAttribute("aria-expanded")], [["one\ntwo\nthree\n"], "true"]);
		results()[0]!.click();
		deepStrictEqual([w.shown(".progress-output").length, results()[0]!.getAttribute("aria-expanded")], [0, "false"]);
	} },
	{ name: "G03 the detail hears what happened last: of a work that goes on the user's newest text, of one that is over the answer to it, and the end of the work", run(m) {
		const w = world(m);
		const told = () => w.view.events().map(({ at: when, text }) => [when, text]);
		w.view.open("a");
		deepStrictEqual(told(), []);
		w.page([user(1, 1, "old"), answer("e1", 2, "old answer"), user(2, 3, "new")]);
		deepStrictEqual(told(), [[at(3), w.text("workchat.event.direct")]]);
		w.row(answer("e2", 4, "new answer"));
		w.row(answer("e3", 5, "and more"));
		// A text takes a work that goes on further, whatever it says to it first.
		deepStrictEqual(told(), [[at(3), w.text("workchat.event.direct")]]);
		for (const state of ["completed", "cancelled"] as const) {
			w.work({ state, ended: true, updatedAt: at(9) });
			deepStrictEqual(told(), [[at(4), w.text("workchat.event.answered")], [at(9), w.text(`workchat.event.${state}`)]]);
		}
		w.row(user(3, 10, "one more"));
		deepStrictEqual(told()[0], [at(10), w.text("workchat.event.direct")]);
	} },
	{ name: "Q01 a question of the work stands where it was asked, keeps its card while it waits and leaves with its answer", run(m) {
		const w = world(m);
		const speaker = w.text("workchat.speaker", { id: "a" });
		w.view.open("a");
		w.page([instruction(1, 1), user(2, 5, "hi")]);
		w.said.questions = [{ id: "q1", at: at(3) }, { id: "q2", at: at(6) }];
		w.view.questions();
		const cards = w.shown(".approval");
		const mine = `Me <workchat.tag.direct>: hi | ${w.text("workchat.delivery.sent")}`;
		// Its card is part of a reply, so a name stands above one that nothing of the work comes before.
		deepStrictEqual(w.lines(), ["Zig <workchat.tag.instruction>: instruction 1", `${speaker}: `, "q1", mine, `${speaker}: `, "q2"]);
		// The detail hears of the newest one.
		deepStrictEqual(w.view.events().filter(({ text }) => text === w.text("workchat.event.asked")), [{ at: at(6), text: w.text("workchat.event.asked") }]);
		w.said.questions = [{ id: "q2", at: at(6) }];
		w.row(answer("e1", 7, "thanks"));
		deepStrictEqual([w.lines().slice(1), w.shown(".approval")[0] === cards[1]], [[mine, `${speaker}: `, "q2", `${speaker}: thanks`], true]);
		// Asked before the oldest row that is here, it stands in front of all of them.
		w.said.questions = [{ id: "q0", at: at(0) }];
		w.view.questions();
		deepStrictEqual(w.lines().slice(0, 2), [`${speaker}: `, "q0"]);
		// Another work has its own questions.
		w.said.questions = [];
		w.view.open("b");
		deepStrictEqual([w.shown(".approval").length, w.lines(), w.view.events()], [0, [], []]);
	} },
	{ name: "Q02 the step that asks is not drawn beside the card of its question, and says what was asked once the card is gone", run(m) {
		const w = world(m);
		const ask = (status: "inProgress" | "completed"): WorkChatRow => ({ id: "t1", itemId: "t1", at: at(2), type: "tool", name: "ask_user_question", status, summary: "Which one?", ...(status === "completed" ? { output: "the first" } : {}) });
		const steps = () => [w.shown(".progress").length, w.shown(".approval").length];
		w.view.open("a");
		// The card has not come yet: the step says that the work asks.
		w.page([instruction(1, 1), ask("inProgress")]);
		deepStrictEqual(steps(), [1, 0]);
		w.said.questions = [{ id: "q1", at: at(3) }];
		w.view.questions();
		deepStrictEqual([steps(), w.lines().slice(1)], [[0, 1], [`${w.text("workchat.speaker", { id: "a" })}: `, "q1"]]);
		// Any other step stays beside a card and goes on with the reply the card is part of, and so does a question that has its answer.
		w.row(tool(4, "inProgress"));
		deepStrictEqual([steps(), w.lines().slice(2).map((line) => line.split(" ")[0])], [[1, 1], ["q1", "bash"]]);
		w.row(ask("completed"));
		deepStrictEqual(steps(), [2, 1]);
	} },
	{ name: "Q03 a question asked in a later minute than the name above it says has a name of its own, and one in the same minute has none", run(m) {
		const heads = (rows: WorkChatRow[], questions: readonly (readonly [id: string, second: number])[]) => {
			const w = world(m);
			w.view.open("a");
			w.page(rows);
			w.said.questions = questions.map(([id, second]) => ({ id, at: at(second) }));
			w.view.questions();
			return (w.scroller.children[0]!.children as El[]).filter((box) => box.tag === "div").flatMap((box) => box.children as El[])
				.map((row) => row.classList.contains("wc-question") ? "card" : row.classList.contains("progress") ? "step" : `${row.classList.contains("wc-named") ? "name" : "text"} ${row.querySelector(".msg-time")!.textContent.slice(3)}`);
		};
		// Seconds 10 to 59 are one minute, 70 and 80 the next one.
		deepStrictEqual(heads([], [["q1", 10], ["q2", 59], ["q3", 70], ["q4", 80]]), ["name 00", "card", "card", "name 01", "card", "card"]);
		// A step says no minute, and the name stands right above the card.
		deepStrictEqual(heads([tool(70, "completed")], [["q1", 10], ["q2", 75]]), ["name 00", "card", "step", "name 01", "card"]);
		deepStrictEqual(heads([tool(70, "completed")], [["q1", 10], ["q2", 130]]), ["name 00", "card", "step", "name 02", "card"]);
		// The name above a step that starts a reply says the minute of the step.
		deepStrictEqual(heads([tool(10, "completed")], [["q1", 70], ["q2", 80]]), ["name 00", "step", "name 01", "card", "card"]);
		// What the work says between two questions says its minute too.
		deepStrictEqual(heads([answer("e1", 70, "thanks")], [["q1", 10], ["q2", 80], ["q3", 130]]), ["name 00", "card", "text 01", "card", "name 02", "card"]);
	} },
	{ name: "G06 inside a reply the work's words have a name again in a new minute, the turning mark goes to the newest name, and an answer keeps the time it began with", run(m) {
		const w = world(m);
		const heads = () => w.shown(".msg").filter((row) => !row.classList.contains("follow")).map((row) => `${row.querySelector(".msg-time")!.textContent.slice(3)}${row.querySelector(".wc-busy") ? " busy" : ""}`);
		w.view.open("a");
		w.page([answer("e1", 10, "first I look"), tool(70, "completed")], { work: workOf({ answering: true }) });
		deepStrictEqual(heads(), ["00 busy"]);
		w.row(answer("e2", 110, "one more look"));
		deepStrictEqual(heads(), ["00", "01 busy"]);
		// It begins in the minute of the name above it and ends in the next one: nothing comes, goes or moves with its end.
		w.delta("e3", "do", at(118));
		w.delta("e3", "ne", at(119));
		deepStrictEqual(heads(), ["00", "01 busy"]);
		w.row(answer("e3", 140, "done"));
		deepStrictEqual(heads(), ["00", "01 busy"]);
		// The row comes once more, and so does the whole page after a lost connection.
		w.row(answer("e3", 140, "done."));
		w.page([answer("e1", 10, "first I look"), answer("e2", 110, "one more look"), answer("e3", 140, "done.")], { work: workOf({ answering: true }) });
		deepStrictEqual(heads(), ["00", "01 busy"]);
	} },
	{ name: "P01 the list follows its end while it is read there, and otherwise stays and offers the way to the new rows", run(m) {
		const w = world(m);
		w.view.open("a");
		w.scroller.clientHeight = 400;
		w.page([instruction(1, 1), answer("e1", 2, "one")]);
		w.row(answer("e2", 3, "two"));
		deepStrictEqual([w.scroller.scrollTop, w.buttons("workchat.new").length], [w.scroller.scrollHeight, 0]);
		// The user reads further up: a frame that brings no row is nothing new, and a new row leaves the list where it is.
		w.scroller.scrollTop = 0;
		w.fire(w.scroller, "scroll");
		w.work({ answering: true });
		strictEqual(w.buttons("workchat.new").length, 0);
		w.row(answer("e3", 4, "three"));
		deepStrictEqual([w.scroller.scrollTop, w.buttons("workchat.new").length], [0, 1]);
		w.button("workchat.new").click();
		deepStrictEqual([w.scroller.scrollTop, w.buttons("workchat.new").length], [w.scroller.scrollHeight, 0]);
		// The user's own text brings the list back to its end.
		w.scroller.scrollTop = 0;
		w.fire(w.scroller, "scroll");
		w.write("mine");
		w.send();
		strictEqual(w.scroller.scrollTop, w.scroller.scrollHeight);
	} },
	{ name: "P04 bug 895: the list lets go with the first step the user scrolls up, however slowly, and follows again once the user is back near its end", run(m) {
		const w = world(m);
		w.view.open("a");
		w.scroller.clientHeight = 400;
		w.page([instruction(1, 1), ...Array.from({ length: 30 }, (_, i) => answer(`e${i}`, 2 + i, "row"))]);
		const end = () => w.scroller.scrollHeight - w.scroller.clientHeight;
		const to = (top: number) => { w.scroller.scrollTop = top; w.fire(w.scroller, "scroll"); };
		to(end());
		const at = end() - 3;
		to(at);
		// Nothing new came yet, and the way to the end is offered from the first new row on.
		strictEqual(w.buttons("workchat.new").length, 0);
		w.row(answer("n1", 40, "new"));
		deepStrictEqual([w.scroller.scrollTop, w.buttons("workchat.new").length], [at, 1]);
		to(end() - 41);
		strictEqual(w.buttons("workchat.new").length, 1);
		w.row(answer("n2", 41, "new"));
		strictEqual(w.scroller.scrollTop, end() - ROW_PX - 41);
		to(end() - 40);
		strictEqual(w.buttons("workchat.new").length, 0);
		w.row(answer("n3", 42, "new"));
		deepStrictEqual([w.scroller.scrollTop, w.buttons("workchat.new").length], [w.scroller.scrollHeight, 0]);
	} },
	{ name: "P02 older rows are asked for near the start of the list and come in above what is being read", async run(m) {
		const w = world(m);
		const work = w.text("workchat.speaker", { id: "a" });
		w.view.open("a");
		w.scroller.clientHeight = 400;
		w.page([answer("e3", 3, "three"), answer("e4", 4, "four")], { before: "cursor 1" });
		w.scroller.scrollTop = 100;
		w.fire(w.scroller, "scroll");
		w.fire(w.scroller, "scroll");
		const call = await w.fetches.next();
		deepStrictEqual([call.path, call.init.method, w.fetches.kept()], ["/api/works/a/chat?before=cursor%201", undefined, 0]);
		const told = w.drawn();
		call.answer(200, { rows: [answer("e1", 1, "one"), answer("e2", 2, "two")], before: null });
		await told;
		// Rows that came in above are not new ones below.
		deepStrictEqual([w.lines(), w.scroller.scrollTop, w.buttons("workchat.new").length], [["one", "two", "three", "four"].map((text) => `${work}: ${text}`), 100 + 2 * ROW_PX, 0]);
		// The conversation has no rows before these.
		w.scroller.scrollTop = 0;
		w.fire(w.scroller, "scroll");
		strictEqual(w.fetches.kept(), 0);
	} },
	{ name: "P03 a list too short to scroll asks for older rows by itself, and a request that failed is not repeated by itself", async run(m) {
		const w = world(m);
		w.view.open("a");
		w.scroller.clientHeight = 2000;
		w.page([answer("e3", 3, "three")], { before: "c2" });
		const first = await w.fetches.next();
		let told = w.drawn();
		first.answer(200, { rows: [answer("e2", 2, "two")], before: "c1" });
		await told;
		const second = await w.fetches.next();
		told = w.drawn();
		second.lost();
		await told;
		deepStrictEqual([first.path, second.path, w.fetches.kept()], ["/api/works/a/chat?before=c2", "/api/works/a/chat?before=c1", 0]);
	} },
	{ name: "P05 a page of steps that are hidden moves nothing, so the list asks for the next one by itself, and one that shows something waits for the user again", async run(m) {
		const w = world(m);
		const step = (id: string, second: number): WorkChatRow => ({ id, itemId: id, at: at(second), type: "tool", name: "bash", status: "completed", summary: "ls" });
		w.view.steps(false);
		w.view.open("a");
		w.scroller.clientHeight = 100;
		w.page([answer("e3", 9, "three"), answer("e4", 10, "four")], { before: "c3" });
		w.scroller.scrollTop = 50;
		w.fire(w.scroller, "scroll");
		(await w.fetches.next()).answer(200, { rows: [step("t1", 5), step("t2", 6)], before: "c2" });
		const next = await w.fetches.next();
		strictEqual(next.path, "/api/works/a/chat?before=c2");
		const told = w.drawn();
		next.answer(200, { rows: [answer("e1", 1, "one")], before: "c1" });
		await told;
		deepStrictEqual([w.fetches.kept(), w.lines().length, w.scroller.scrollTop], [0, 3, 50 + ROW_PX]);
		// The choice itself asks as well when it leaves the list too short to scroll.
		w.scroller.clientHeight = 2000;
		w.view.steps(true);
		strictEqual((await w.fetches.next()).path, "/api/works/a/chat?before=c1");
	} },
	{ name: "N01 a change of the language writes every text of the view again", run(m) {
		const w = world(m);
		w.view.open("a");
		w.said.questions = [{ id: "q1", at: at(50) }];
		w.page([user(1, 1, "hi", "sent"), note(2, "stopped")], { work: workOf({ answering: true }) });
		w.said.language = "ko";
		w.view.language();
		deepStrictEqual(w.lines(), [`Me <workchat.tag.direct>: hi | ${m.strings.ko["workchat.delivery.sent"]}`, m.strings.ko["workchat.note.stopped"], `${m.strings.ko["workchat.speaker"]!.replace("{id}", "a")}: `, "q1"]);
		for (const key of ["workchat.back", "workchat.send", "workchat.picture", "workchat.stopAnswer", "workchat.stopWork"]) strictEqual(w.buttons(key).length, 1, key);
		deepStrictEqual([w.input().getAttribute("placeholder"), w.scroller.getAttribute("aria-label")], [m.strings.ko["workchat.composer.placeholder"], m.strings.ko["workchat.log"]]);
	} },
	{ name: "V01 the style sheet writes no colour and no size of its own: each is a property of the view's one block, set from a variable of the page", run(m) {
		const rules = cssRules(m.web.get("workchat.css")!);
		const declarations = rules.flatMap((rule) => rule.body.split(";").map((declaration) => declaration.trim()).filter(Boolean));
		const coloured = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(|\b(?:white|black|red|green|blue|yellow|orange|purple|gr[ae]y|transparent|currentcolor)\b/i;
		deepStrictEqual(declarations.filter((declaration) => coloured.test(declaration.slice(declaration.indexOf(":")))), []);
		deepStrictEqual(declarations.filter((declaration) => /\dpx\b/.test(declaration) && !declaration.startsWith("--wc-")), []);
		const block = rules.find((rule) => rule.at === "" && rule.selector === ".workchat" && rule.body.includes("--wc-"))!;
		const own = new Set([...block.body.matchAll(/(--wc-[\w-]+)\s*:/g)].map((match) => match[1]!));
		const page = new Set([...m.web].filter(([name]) => name.endsWith(".css") && name !== "workchat.css").flatMap(([, text]) => cssRules(text)).filter((rule) => rule.selector === ":root")
			.flatMap((rule) => [...rule.body.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]!)));
		// The renewed page's name stands in front of today's, and one of the two exists on either page. A size may end in a size instead.
		const taken = [...block.body.matchAll(/--wc-[\w-]+\s*:\s*(var\([^;]*)/g)].map((match) => match[1]!);
		deepStrictEqual([taken.length > 0, taken.filter((value) => !/, \d+px\)$/.test(value) && ![...value.matchAll(/var\((--[\w-]+)/g)].some((match) => page.has(match[1]!)))], [true, []]);
		const used = rules.filter((rule) => rule !== block).flatMap((rule) => [...rule.body.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1]!));
		// The pace of opening and closing is no colour and no size: the page has one for all of its parts (web/DESIGN.md 6).
		const pace = ["--move-open", "--move-close", "--move-ease"];
		deepStrictEqual([used.length > 0, [...new Set(used)].filter((name) => !own.has(name) && !(pace.includes(name) && page.has(name)))], [true, []]);
	} },
	{ name: "V02 the layout follows the width of the view, never of the page, and a part the view hid is not drawn", run(m) {
		const rules = cssRules(m.web.get("workchat.css")!);
		deepStrictEqual(rules.filter((rule) => rule.at.startsWith("@media") && rule.at.includes("width")).map((rule) => rule.selector), []);
		ok(rules.some((rule) => /^@container workchat \(max-width: \d+px\)$/.test(rule.at)));
		ok(rules.some((rule) => rule.at === "" && rule.selector === ".workchat" && cssValue(rule, "container") === "workchat / inline-size"));
		// Many parts have a display of their own, which would show them again: the rule for hidden parts has the last word.
		const last = rules.at(-1)!;
		deepStrictEqual([last.at, last.selector, cssValue(last, "display")], ["", ".workchat[hidden], .workchat [hidden]", "none"]);
		// Two parts fold away and keep a box: closed, it takes no room, shows nothing and answers neither a press nor a key.
		const folded = rules.filter((rule) => rule.selector.endsWith(".closed"));
		deepStrictEqual(folded.map((rule) => [rule.selector, cssValue(rule, "display")]), [[".workchat :is(.wc-confirm, .progress-output).closed", ""], [".workchat .wc-confirm.closed", ""]]);
		const both = rules.find((rule) => rule.selector === ".workchat :is(.wc-confirm, .progress-output)")!;
		deepStrictEqual([cssValue(both, "min-block-size"), cssValue(both, "transition").startsWith("block-size var(--move-open)")], ["0", true]);
		deepStrictEqual(["block-size", "padding-block", "border-block-width", "overflow", "visibility", "pointer-events", "interactivity"].map((property) => cssValue(folded[0]!, property)), ["0", "0", "0", "clip", "hidden", "none", "inert"]);
	} },
	{ name: "V03 the turning mark of a running step stands still in the low-spec look and with reduced motion, and it stays in its place", run(m) {
		const rules = cssRules(m.web.get("workchat.css")!).filter((rule) => rule.selector.includes(".wc-turning"));
		deepStrictEqual(rules.map((rule) => [rule.at, rule.selector]), [["", ".wc-turning"], ["", ":root[data-lite] .wc-turning"], ["@media (prefers-reduced-motion: reduce)", ".wc-turning"]]);
		ok(cssValue(rules[0]!, "animation").endsWith(" infinite"));
		// Still is not gone: the two exceptions say nothing but that.
		deepStrictEqual(rules.slice(1).map((rule) => rule.body.split(";").map((declaration) => declaration.trim()).filter(Boolean)), [["animation: none"], ["animation: none"]]);
	} },
	{ name: "K01 the page's own chat functions draw a work's conversation, with its days and replies, and without a trace on the message list", run(m) {
		const p = connected(m);
		const count = (selector: string) => p.page.host.querySelectorAll(selector).length;
		p.frame({ type: "state.snapshot", data: { workChat: true } });
		p.press("a");
		p.frame({ type: "work.chat.page", conv: "work:a", data: { workId: "a", before: null, live: { itemId: "e3", text: "half" }, work: workOf({ answering: true }),
			rows: [instruction(1, 1, "do it"), answer("e1", 2, "done"), tool(3, "completed", "out"), { ...answer("e2", 4, "and more"), ends: true }, user(2, 5, "hi", "sent", ["p.png"]), note(6, "stopped"), note(7, "error", "boom")] } });
		deepStrictEqual([count(".msg"), count(".msg.mine"), count(".msg-text"), count(".progress"), count(".system"), count(".system.error")], [5, 1, 5, 1, 2, 1]);
		// Main's instruction is no part of the reply behind it, and the rows of one reply stand under one name.
		const rows = p.page.host.querySelectorAll(".msg, .progress").map((row) => [row.querySelector(".msg-name")?.textContent, row.classList.contains("follow"), row.querySelectorAll(".msg-state").length, row.querySelectorAll(".wc-busy").length]);
		deepStrictEqual(rows, [["Zig", false, 0, 0], ["workchat.speaker", false, 1, 0], [undefined, true, 0, 0], ["workchat.speaker", true, 0, 0], ["Me", false, 0, 0], ["workchat.speaker", false, 0, 1]]);
		// The rows of the page are of one day, and the answer that is being written now is of another.
		deepStrictEqual(p.page.host.querySelectorAll(".msg").map((row) => m.rows.lineAbove(row as never) !== null), [true, false, false, false, true]);
		deepStrictEqual(p.page.host.querySelectorAll(".msg-tag").map((tag) => tag.dataset.i18n), ["workchat.tag.instruction", "workchat.tag.direct"]);
		// app.js does this over the whole page when the user changes main's name or picture (applyAgentName, applyAgentIcon).
		const left = p.page.host.querySelectorAll(".msg").filter((row) => !row.classList.contains("mine"));
		m.profile.nameAgentRows(left as never, "Other");
		m.profile.iconAgentRows(left as never, "other.png");
		deepStrictEqual(left.map((row) => [row.querySelector(".msg-name")!.textContent, row.querySelector("img")!.getAttribute("src")]),
			[["Other", "other.png"], ...Array(3).fill(["workchat.speaker", m.profile.DEFAULT_AGENT_AVATAR])]);
		const line = p.page.host.querySelector(".progress")!.textContent;
		deepStrictEqual(["progress.bash", "ls", "out"].map((part) => line.includes(part)), [true, true, true], line);
		ok(p.page.host.descendants().some((node) => node.text === m.workstatus.STATE_LABELS.running));
		deepStrictEqual([p.messages.children.length, p.page.sink(), p.page.progress.size, p.scrolled.length], [0, null, 0, 0]);
		// The answer that is being written is drawn as such, and only a step that still runs turns.
		strictEqual(count(".msg-text.streaming"), 1);
		const step = (second: number, status: "inProgress" | "completed") => p.frame({ type: "work.chat.row", conv: "work:a", data: { row: { ...tool(second, status, status === "completed" ? "out" : undefined), id: "later", itemId: "later" } } });
		step(8, "inProgress");
		const turning = () => p.page.host.querySelectorAll(".progress").map((step) => step.querySelectorAll(".wc-turning").length);
		deepStrictEqual(turning(), [0, 1]);
		step(8, "completed");
		deepStrictEqual(turning(), [0, 0]);
		p.frame({ type: "work.chat.row", conv: "work:a", data: { row: { ...tool(9, "completed", "the first"), id: "asked", itemId: "asked", name: "ask_user_question", summary: "Which one?" } } });
		p.frame({ type: "work.chat.row", conv: "work:a", data: { row: { ...tool(9, "completed"), id: "told", itemId: "told", name: "zgw_work_report", summary: "Half is done" } } });
		const told = p.page.host.querySelectorAll(".progress").at(-1)!.textContent;
		deepStrictEqual(["progress.zgw_work_report", "Half is done"].map((part) => told.includes(part)), [true, true], told);
		const asked = p.page.host.querySelectorAll(".progress").at(-2)!.textContent;
		deepStrictEqual(["progress.ask_user_question", "Which one?", "the first"].map((part) => asked.includes(part)), [true, true, true], asked);
		// A picture of the work that has loaded scrolls nothing of the page.
		const picture = p.page.host.querySelector(".msg-images img")!;
		p.doc.dispatch(picture, new FakeEvent("load"));
		deepStrictEqual([Reflect.get(picture, "src"), p.scrolled.length], ["/api/media/p.png", 0]);
		deepStrictEqual(p.registered, [m.strings, m.todoStrings]);
	} },
	{ name: "K08 improvement 901: a line with the date stands above the first row of each day of a work's conversation, whatever that row is, and midnight needs no timer", run(m) {
		const DEC = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
		const clock = { now: Date.parse(DEC(28, 23, 59)) }, p = connected(m, { clock });
		p.frame({ type: "state.snapshot", data: { workChat: true } });
		p.press("a");
		const step = (id: string, when: string) => ({ ...tool(0, "completed", "out"), id, itemId: id, at: when });
		const rows = [{ ...answer("e1", 0, "one"), at: DEC(27, 23, 59) }, step("s1", DEC(28, 0, 1)), step("s2", DEC(28, 0, 2)), { ...answer("e2", 0, "two"), at: DEC(28, 0, 3) }];
		const page = (before: string | null, list: unknown[]) => p.frame({ type: "work.chat.page", conv: "work:a", data: { workId: "a", before, live: null, work: workOf(), rows: list } });
		page(null, rows);
		/** The list from top to bottom: a line as its text, a row as its class and whether it goes on with the reply above it. */
		const read = () => p.page.host.querySelectorAll(".day-line, .msg, .progress, .system").map((node) => node.classList.contains("day-line") ? node.textContent
			: `${node.classList.contains("progress") ? "step" : node.classList.contains("system") ? "note" : node.classList.contains("wc-named") ? "name" : "text"}${node.classList.contains("follow") ? " +" : ""}`);
		// The first step of the new day stands under the name of the work again.
		const before = ["chat.yesterday · December 27", "text", "chat.today · December 28", "name", "step +", "step +", "text"];
		deepStrictEqual(read(), before);
		clock.now = Date.parse(DEC(29, 0, 1));
		p.doc.dispatch(p.doc.body, new FakeEvent("visibilitychange"));
		const after = ["Sunday, December 27", "text", "chat.yesterday · December 28", "name", "step +", "step +", "text"];
		deepStrictEqual(read(), after);
		// A line of the gateway, a text of the user and an answer that is being written can each be the first of the day.
		const line = { ...note(0, "stopped"), id: "n", at: DEC(29, 0, 1) };
		p.frame({ type: "work.chat.row", conv: "work:a", data: { row: line } });
		deepStrictEqual(read(), [...after, "chat.today · December 29", "note"]);
		clock.now = Date.parse(DEC(30, 0, 1));
		p.frame({ type: "work.chat.delta", conv: "work:a", data: { itemId: "e9", delta: "ha" } });
		deepStrictEqual(read().slice(-4), ["chat.yesterday · December 29", "note", "chat.today · December 30", "text"]);
	} },
	{ name: "K02 a press on a card opens the conversation on the Work screen, with the detail of the same work beside it", run(m) {
		const p = connected(m);
		p.frame({ type: "state.snapshot", data: { workChat: true, workTodo: true } });
		// The drawing is drawn again with the new meaning of a press, and the tour finds the mark for its line.
		deepStrictEqual([p.drawings, p.status.region.hasAttribute("data-talk")], [[true], true]);
		p.press("a");
		deepStrictEqual([p.calls, p.sent, p.page.host.hidden, p.history.steps], [["openWork", "select a"], [OPEN_A], false, []]);
		// It stands in the place of the drawing, which is hidden: parts of it would be drawn over the conversation.
		deepStrictEqual([(p.workPage.parent as El).children.indexOf(p.page.host) - (p.workPage.parent as El).children.indexOf(p.workPage), p.workPage.hidden, p.app.classList.contains("work-talk")], [1, true, true]);
		// The detail takes the controls and the events of the work on screen, and of no other work.
		p.frame({ type: "work.chat.page", conv: "work:a", data: { workId: "a", before: null, live: null, work: workOf(), rows: [user(1, 1, "hi")] } });
		deepStrictEqual([p.detail.talk!.controls("a") === p.page.view.controls, p.detail.talk!.controls("b"), p.detail.talk!.events("a").length, p.detail.talk!.events("b"), p.detail.pane !== null], [true, null, 1, [], true]);
		// The conversation came after the detail was drawn: the detail is told, and again for every row, but not for each word of an answer.
		const told = p.talks.length;
		deepStrictEqual(p.talks, [true, true]);
		p.frame({ type: "work.chat.delta", conv: "work:a", data: { itemId: "e1", delta: "ha" } });
		strictEqual(p.talks.length, told);
		p.frame({ type: "work.chat.row", conv: "work:a", data: { row: answer("e1", 2, "ha") } });
		p.inboxDrawn();
		strictEqual(p.talks.length, told + 2);
		p.frame({ type: "work.chat.row", conv: "work:other", data: { row: answer("e1", 2, "ha") } });
		strictEqual(p.talks.length, told + 2);
		// Another card changes the work.
		p.press("b");
		deepStrictEqual([p.calls.slice(3), p.sent.slice(1)], [["select b"], [CLOSE_A, { type: "work.chat.open", data: { workId: "b" } }]]);
		// A gateway that has the feature closed takes everything away again with its first frame.
		p.frame({ type: "state.snapshot", data: {} });
		deepStrictEqual([p.detail, p.drawings.at(-1), p.status.region.hasAttribute("data-talk")], [{ talk: null, pane: null }, false, false]);
	} },
	{ name: "K03 Back returns to the drawing: at once beside the detail, and as a step of its own on a phone, where the detail waits for its button", run(m) {
		const wide = connected(m);
		const back = (p: typeof wide) => p.page.host.querySelectorAll("button").find((node) => node.textContent === "workchat.back")!.click();
		wide.frame({ type: "state.snapshot", data: { workChat: true } });
		wide.press("a");
		back(wide);
		deepStrictEqual([wide.history.steps, wide.sent, wide.page.host.hidden, wide.workPage.hidden, wide.app.classList.contains("work-talk"), wide.doc.activeElement === wide.workTitle], [[], [OPEN_A, CLOSE_A], true, false, false, true]);

		const phone = connected(m, { phone: true });
		phone.frame({ type: "state.snapshot", data: { workChat: true } });
		phone.press("a");
		deepStrictEqual([phone.history.steps, phone.calls], [[{ page: "work", workChat: true }], ["openWork"]]);
		phone.page.host.querySelectorAll("header button").at(-1)!.click();
		deepStrictEqual(phone.calls, ["openWork", "select a"]);
		back(phone);
		deepStrictEqual([phone.history.steps.at(-1), phone.page.host.hidden, phone.sent], ["back", true, [OPEN_A, CLOSE_A]]);
		// With the view closed, a step back is the page's own, and leaving the screen closes nothing twice.
		phone.history.back();
		phone.page.hide();
		strictEqual(phone.sent.length, 2);
	} },
	{ name: "K04 the questions of the open work are the inbox's decisions of that work, and their cards follow them", run(m) {
		const p = connected(m);
		const cards = () => p.page.host.querySelectorAll(".approval").map((card) => card.dataset.decisionId);
		const decisions = [{ id: "q2", workId: "a", createdAt: at(2) }, { id: "q1", workId: "a", createdAt: at(1) }, { id: "q3", workId: "b", createdAt: at(3) },
			{ id: "q4", workId: "a", createdAt: at(4), security: { status: "pending" } }];
		for (const decision of decisions) p.inbox.state.items.set(decision.id, decision);
		p.frame({ type: "state.snapshot", data: { workChat: true } });
		p.press("a");
		p.frame({ type: "work.chat.page", conv: "work:a", data: { workId: "a", before: null, live: null, work: workOf(), rows: [] } });
		// Oldest first, and neither another work's question nor a text the security check holds.
		deepStrictEqual(cards(), ["q1", "q2"]);
		// A decision that changed is drawn again on its card, except on the card the user is writing on.
		const first = p.page.host.querySelector(".approval")!;
		p.cardDraws.length = 0;
		p.synced({ id: "q1" });
		p.synced({ id: "q1" }, first);
		p.synced({ id: "q9" });
		deepStrictEqual([p.cardDraws, p.calls.filter((call) => call.startsWith("syncCard"))], [["q1"], ["syncCard q1", "syncCard q1", "syncCard q9"]]);
		// The inbox list was drawn again: a decision that left it takes its card away, and the list itself was drawn as before.
		p.inbox.state.items.delete("q1");
		p.inboxDrawn();
		deepStrictEqual([cards(), p.calls.includes("renderInboxList")], [["q2"], true]);
	} },
	{ name: "K05 the view's slot, refused file, upload and held text reach the page's own functions, under an id the gateway takes", async run(m) {
		const p = connected(m);
		p.frame({ type: "state.snapshot", data: { workChat: true } });
		p.press("a");
		p.frame({ type: "work.chat.page", conv: "work:a", data: { workId: "a", before: null, live: null, rows: [], work: workOf({ state: "completed", ended: true, clearable: true }) } });
		p.detail.talk!.controls("a")!.querySelectorAll("button").find((node) => node.textContent === "workchat.clearSlot")!.click();
		const field = p.page.host.querySelector("input")!;
		Reflect.set(field, "files", [png("1.png"), new File(["x"], "notes.pdf", { type: "application/pdf" })]);
		p.doc.dispatch(field, new FakeEvent("change"));
		p.page.host.querySelectorAll("button").find((node) => node.textContent === "workchat.send")!.click();
		const call = await p.fetches.next();
		const told = p.drawn();
		call.answer(422, { error: "security_check_held", held: { id: "held-1" } });
		await told;
		const { id, ...body } = call.body as { id: string };
		deepStrictEqual([/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id), body, p.calls],
			[true, { text: "", images: ["upload of 1.png"] }, ["openWork", "select a", "slot a", "refuse notes.pdf", "upload 1.png", "held held-1"]]);
	} },
	{ name: "K06 a work that left the board takes its conversation with it, and a lost connection does not", run(m) {
		for (const phone of [false, true]) {
			const p = connected(m, { phone });
			p.frame({ type: "state.snapshot", data: { workChat: true } });
			p.press("a");
			p.board.slots = [null, { id: "b" }];
			p.board.mode = "unavailable";
			p.statusDrawn();
			deepStrictEqual([p.page.host.hidden, p.sent], [false, [OPEN_A]], "no connection says nothing about the work");
			p.board.mode = "list";
			p.statusDrawn();
			// On a phone it goes back a step, so that the step of the conversation does not stay behind.
			deepStrictEqual([p.page.host.hidden, p.sent, p.history.steps.at(-1)], [true, [OPEN_A, CLOSE_A], phone ? "back" : undefined]);
			const drawn = p.drawings.length;
			p.statusDrawn();
			deepStrictEqual([p.sent.length, p.drawings.length], [2, drawn + 1]);
		}
	} },
	{ name: "K07 the to-do list of a work is the second tab of its detail: it asks the gateway when the tab opens and hears no more once it is left", run(m) {
		const p = connected(m);
		p.frame({ type: "state.snapshot", data: { workTodo: true } });
		// One of the two may be open without the other.
		deepStrictEqual([p.detail.talk, p.detail.pane!.label()], [null, "worktodo.tab"]);
		const host = p.doc.createElement("div") as El;
		p.detail.pane!.mount(host, "w1");
		deepStrictEqual(p.sent, [{ type: "work.todo.open", data: { workId: "w1" } }]);
		const todo = { type: "work.todo", conv: "work:w1", data: { workId: "w1", list: { phases: [{ name: "One", tasks: [{ text: "a task", status: "completed" }] }] } } };
		p.frame(todo);
		const states = () => host.querySelectorAll(".wt-state").map((state) => state.textContent);
		deepStrictEqual(states(), ["worktodo.state.completed"]);
		for (const listen of p.languages) listen();
		deepStrictEqual(states(), ["worktodo.state.completed"]);
		p.detail.pane!.leave();
		deepStrictEqual(p.sent.slice(1), [{ type: "work.todo.close", data: { workId: "w1" } }]);
		p.frame(todo);
		for (const listen of p.languages) listen();
		strictEqual(p.sent.length, 2);
	} },
];

/** The lines that these guards watch: in web/workchat.js what stands where in the list, what is offered, and what a press does; in its style sheet when the turning mark stands still. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: "web/workchat.css", anchor: ".wc-turning { --i-size", lines: 4 },
	{ file: "web/workchat-state.js", anchor: "const timed = ", lines: 1 }, { file: "web/workchat-state.js", anchor: "function write(" }, ...[
	"const clearSlot = pictured(", "function toolRow(", "function placed(", "function drawRow(", "function rowOf(", "function settle(", "function drawLive(", "function arrange(", "function render(",
	"function stick(", "async function loadOlder(", 'scroller.addEventListener("scroll"', "function submit(", "async function stop(", "events() {", "steps(shown) {", "open(workId) {",
].map((anchor) => ({ file: "web/workchat.js", anchor, ...(anchor.startsWith("const ") ? { lines: 13 } : {}) }))];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "still-drop", pattern: /animation: none;/g, replace: () => "" },
	{ name: "look-condition-drop", pattern: /:root\[data-lite\] /g, replace: () => "" },
];
