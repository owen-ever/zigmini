import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { headerView, rotateRequest, staleNotice } from "../../web/agents.js";
import type { ForceCard } from "../../web/force-session.js";
import { cardOf, EMPTY, GUARDS, item, load, REQUESTED, stamp, WAIT_UNTIL } from "./force-session-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Work 6f7ef2d9, the web side of the one New session button: the guards of web/force-session.js (the texts of the card and of
// the header status line), then the hooks of app.js run as the real functions over stand-in elements: the status line, the
// press in an agent conversation and in main, the gateway's preview answer, the plain question, the card and its two buttons,
// and the gateway's refusal of a plain request.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const modules = await load("", ROOT);
const { web, i18n, strings } = modules;
const app = read("web/app.js");
const html = read("web/index.html");

beforeEach(() => { i18n.setLanguage("en", null); });
afterEach(() => { i18n.setLanguage("en", null); });

for (const guard of GUARDS) test(`force-session web guard: ${guard.name}`, () => guard.run(modules));

/** The part of a DOM element app.js uses here. Setting markup throws: the card is drawn with DOM text only. */
class El {
	id = "";
	className = "";
	textContent = "";
	hidden = false;
	disabled = false;
	open = false;
	focused = 0;
	readonly children: El[] = [];
	readonly attrs = new Map<string, string>();
	readonly classes = new Set<string>();
	readonly classList = {
		toggle: (name: string, on: boolean): boolean => {
			if (on) this.classes.add(name);
			else this.classes.delete(name);
			return on;
		},
	};
	constructor(readonly tag = "div") {}
	set innerHTML(_markup: string) { throw new Error("markup_set"); }
	append(...nodes: El[]): void { this.children.push(...nodes); }
	replaceChildren(...nodes: El[]): void { this.children.splice(0, this.children.length, ...nodes); }
	setAttribute(name: string, value: string): void { this.attrs.set(name, value); }
	showModal(): void { this.open = true; }
	close(): void { this.open = false; }
	focus(): void { this.focused += 1; }
}

interface Frame { readonly type: string; readonly conv?: string; readonly data?: unknown }
interface Hooks {
	renderSessionTransition(): void;
	rotateCurrentSession(): void;
	renderForceCard(): void;
	confirmForce(): void;
	onServerEvent(event: Frame): void;
}

/** The controls a running session change locks, as app.js lists them. */
const LOCKED = ["input", "send", "attach-open", "mic", "rotate-session"] as const;
/** The preview of a held session: a turn runs and todo items are open. */
const PREVIEW = { ...EMPTY, blockers: ["main_turn", "todo"], turnRunning: true, cut: { ...EMPTY.cut, cells: [item("cell-a", "<b>build</b>")] }, unknown: ["monitors"] };
const UNAVAILABLE = { ...EMPTY, available: false, reason: "maintenance" };
const ASK = { type: "conversation.force.preview", conv: "main" };
const PLAIN = { type: "conversation.rotate", conv: "main" };
const FORCED = { type: "conversation.rotate", conv: "main", force: true };

/** The New session hooks of app.js over stand-in elements: `main` is the main conversation, `c1` an agent's. */
function page(current = "main") {
	const byId = new Map<string, El>([...LOCKED, "session-transition"].map((id) => [id, new El()]));
	const el = (id: string): El => {
		const found = byId.get(id);
		if (!found) throw new Error(`element_missing:${id}`);
		return found;
	};
	const sent: unknown[] = [];
	/** The plain questions the page asked, and what the user answers to them. */
	const asked: string[] = [];
	const user = { agrees: true };
	/** The frames that reached the chat. */
	const drawn: Frame[] = [];
	const link = { up: true };
	const state = {
		current, sessionTransitions: new Set<string>(), sessionForces: new Map<string, unknown>(),
		conversations: [{ id: "main", title: "main", agentId: null }, { id: "c1", title: "Coach", agentId: "coach" }],
	};
	const forceEls = { dialog: new El("dialog"), title: new El("h2"), body: new El(), note: new El("p"), confirm: new El("button"), cancel: new El("button") };
	const forceView: { asked: string | null; refused: boolean; conv: string | null; preview: unknown } = { asked: null, refused: false, conv: null, preview: null };
	const idle = (): void => {};
	const fns = appFunctions<Hooks>(app, [
		"make", "currentConversation", "renderSessionTransition", "confirmRotation", "rotateCurrentSession", "askForcePreview", "receiveForcePreview", "receiveRotationHeld",
		"renderForceCard", "confirmForce", "onServerEvent",
	], {
		$: el, document: { createElement: (tag: string) => new El(tag) }, state, forceEls, forceView,
		els: { composer: new El("form") }, documents: { render: idle },
		send: (frame: unknown): boolean => {
			if (link.up) sent.push(frame);
			return link.up;
		},
		confirm: (question: string): boolean => {
			asked.push(question);
			return user.agrees;
		},
		t: i18n.t, forceCard: web.forceCard, forceStatus: web.forceStatus, rotationHeld: web.rotationHeld, timeLabel: stamp,
		headerView, staleNotice, rotateRequest, agentState: { list: [] },
		// What onServerEvent does around a frame's own case; of it only the chat sees one of these frames, the refusal.
		finishDocumentSubmission: idle, devLog: idle, applyWaits: [], reconcileAgents: () => false, loadAgents: idle, loadModels: idle,
		hist: { conv: null, seen: new Set<number>() }, trackSeq: idle, renderEvent: (frame: Frame): void => { drawn.push(frame); },
	});
	return { fns, el, sent, asked, user, drawn, link, state, forceEls, forceView };
}

type Page = ReturnType<typeof page>;

const answer = (rig: Page, conv: string, data: unknown = PREVIEW): void => rig.fns.onServerEvent({ type: "conversation.force.preview", conv, data });
/** The gateway's refusal of a request: its error frame, with the code when the gateway names one. */
const refuse = (rig: Page, conv: string, code?: string): void =>
	rig.fns.onServerEvent({ type: "error", conv, data: code === undefined ? { message: "refused" } : { message: "refused", code } });
const texts = (node: El): string[] => (node.children.length === 0 ? [node.textContent] : node.children.flatMap(texts));
const cardTexts = (card: ForceCard): string[] =>
	[card.intro ?? "", ...card.sections.flatMap((part) => [part.title, ...part.lines.map((line) => line.text), ...part.notes.map((note) => note.text)])];

function label(card: ForceCard, id: string): string {
	const found = card.buttons.find((button) => button.id === id);
	if (!found) throw new Error(`button_missing:${id}`);
	return found.label;
}

test("the header status line shows a scheduled or waiting forced change, a running session change wins and locks the controls, and done or failed clears the line", () => {
	const rig = page();
	const status = rig.el("session-transition");
	const locked = (): boolean[] => LOCKED.map((id) => rig.el(id).disabled);
	const force = (state: string, extra: Record<string, unknown> = {}): void =>
		rig.fns.onServerEvent({ type: "session.force", conv: "main", data: { state, requestedAt: REQUESTED, ...extra } });
	const transition = (active: boolean): void => rig.fns.onServerEvent({ type: "session.transition", conv: "main", data: { active } });
	const free = LOCKED.map(() => false);
	rig.fns.renderSessionTransition();
	expect(status.hidden).toBe(true);

	force("scheduled");
	expect([status.hidden, status.textContent, status.classes.has("forced")]).toEqual([false, i18n.t("head.forceStatus.scheduled"), true]);
	expect(locked()).toEqual(free);

	force("waiting", { waitUntil: WAIT_UNTIL });
	const waiting = i18n.t("head.forceStatus.waiting", { time: stamp(WAIT_UNTIL) });
	expect(status.textContent).toBe(waiting);

	transition(true);
	expect([status.hidden, status.textContent, status.classes.has("forced")]).toEqual([false, i18n.t("head.sessionTransition"), false]);
	expect(locked()).toEqual(LOCKED.map(() => true));

	transition(false);
	expect([status.hidden, status.textContent, status.classes.has("forced")]).toEqual([false, waiting, true]);
	expect(locked()).toEqual(free);

	force("done");
	expect([status.hidden, status.classes.has("forced")]).toEqual([true, false]);
	force("scheduled");
	force("failed", { message: "stopped" });
	expect(status.hidden).toBe(true);
});

test("a forced change of another conversation does not show in the open one", () => {
	const rig = page("c1");
	rig.fns.onServerEvent({ type: "session.force", conv: "main", data: { state: "scheduled", requestedAt: REQUESTED } });
	expect(rig.el("session-transition").hidden).toBe(true);
	rig.state.current = "main";
	rig.fns.renderSessionTransition();
	expect(rig.el("session-transition").hidden).toBe(false);
});

test("New session in an agent conversation asks its question and sends the plain request at once, without asking the gateway what holds the session", () => {
	const rig = page("c1");
	rig.fns.rotateCurrentSession();
	expect([rig.asked, rig.sent]).toEqual([[i18n.t("head.newSession.confirm")], [{ type: "conversation.rotate", conv: "c1" }]]);
	rig.user.agrees = false;
	rig.fns.rotateCurrentSession();
	expect([rig.asked.length, rig.sent.length]).toEqual([2, 1]);
});

test("New session in main first asks the gateway what holds the session, and when nothing does, the answer brings the plain question and the plain request", () => {
	const rig = page();
	rig.fns.rotateCurrentSession();
	expect([rig.sent, rig.asked]).toEqual([[ASK], []]);
	answer(rig, "main", EMPTY);
	expect([rig.asked, rig.sent, rig.forceEls.dialog.open]).toEqual([[i18n.t("head.newSession.confirm")], [ASK, PLAIN], false]);
	// A declined question sends nothing.
	rig.user.agrees = false;
	rig.fns.rotateCurrentSession();
	answer(rig, "main", EMPTY);
	expect([rig.asked.length, rig.sent]).toEqual([2, [ASK, PLAIN, ASK]]);
});

test("a held session opens the card instead of the plain question, and only the answer to that press for the open conversation counts", () => {
	const rig = page();
	// An answer nobody asked for opens nothing and asks nothing.
	answer(rig, "main");
	answer(rig, "main", EMPTY);
	expect([rig.forceEls.dialog.open, rig.asked]).toEqual([false, []]);
	rig.fns.rotateCurrentSession();
	answer(rig, "c1");
	expect(rig.forceEls.dialog.open).toBe(false);
	answer(rig, "main");
	expect([rig.forceEls.dialog.open, rig.forceEls.cancel.focused, rig.asked, rig.sent]).toEqual([true, 1, [], [ASK]]);
	// The press is used up: a later answer neither redraws the open card nor asks the plain question.
	answer(rig, "main", UNAVAILABLE);
	answer(rig, "main", EMPTY);
	expect([rig.forceEls.confirm.hidden, rig.asked]).toEqual([false, []]);
});

test("an answer that arrives after the page moved to another conversation does nothing, and a press that could not be sent waits for no answer", () => {
	for (const data of [PREVIEW, EMPTY]) {
		const moved = page();
		moved.fns.rotateCurrentSession();
		moved.state.current = "c1";
		answer(moved, "main", data);
		expect([moved.forceEls.dialog.open, moved.asked, moved.sent]).toEqual([false, [], [ASK]]);

		const offline = page();
		offline.link.up = false;
		offline.fns.rotateCurrentSession();
		offline.link.up = true;
		answer(offline, "main", data);
		expect([offline.sent, offline.asked, offline.forceEls.dialog.open]).toEqual([[], [], false]);
	}
});

test("the card shows every text of the model as DOM text in order, and an unavailable preview leaves only its reason and cancel", () => {
	const rig = page();
	rig.fns.rotateCurrentSession();
	answer(rig, "main");
	const card = cardOf(modules, PREVIEW);
	expect(rig.forceEls.title.textContent).toBe(card.title);
	expect(texts(rig.forceEls.body)).toEqual(cardTexts(card));
	expect([rig.forceEls.confirm.hidden, rig.forceEls.confirm.textContent, rig.forceEls.cancel.hidden, rig.forceEls.cancel.textContent])
		.toEqual([false, label(card, "confirm"), false, label(card, "cancel")]);

	const closed = page();
	closed.fns.rotateCurrentSession();
	answer(closed, "main", UNAVAILABLE);
	expect([closed.forceEls.title.textContent, texts(closed.forceEls.body)]).toEqual([cardOf(modules, UNAVAILABLE).title, [i18n.t("force.unavailable.maintenance")]]);
	expect([closed.forceEls.dialog.open, closed.forceEls.confirm.hidden, closed.forceEls.cancel.hidden, closed.asked]).toEqual([true, true, false, []]);
});

test("Change anyway sends the forced request for the card's conversation and closes the card; while disconnected it keeps the card and says so", () => {
	const rig = page();
	rig.fns.rotateCurrentSession();
	answer(rig, "main");
	rig.link.up = false;
	rig.fns.confirmForce();
	expect([rig.sent, rig.forceEls.dialog.open, rig.forceEls.note.textContent]).toEqual([[ASK], true, i18n.t("common.disconnected")]);
	rig.link.up = true;
	rig.fns.confirmForce();
	expect([rig.sent, rig.forceEls.dialog.open]).toEqual([[ASK, FORCED], false]);
	// The next card starts without the old note.
	rig.fns.rotateCurrentSession();
	answer(rig, "main");
	expect([rig.forceEls.dialog.open, rig.forceEls.note.textContent]).toEqual([true, ""]);
});

test("a plain request that the gateway holds after all asks the gateway again: the held card opens, and an answer that names nothing asks no second question", () => {
	for (const code of ["turn_running", "rotation_held"]) {
		const rig = page();
		rig.fns.rotateCurrentSession();
		answer(rig, "main", EMPTY);
		refuse(rig, "main", code);
		// The refusal stays the chat's error line.
		expect([rig.sent, rig.drawn.map((frame) => frame.type)]).toEqual([[ASK, PLAIN, ASK], ["error"]]);
		answer(rig, "main");
		expect([rig.forceEls.dialog.open, rig.asked.length]).toEqual([true, 1]);
		rig.fns.confirmForce();
		expect(rig.sent.at(-1)).toEqual(FORCED);
	}
	const calm = page();
	calm.fns.rotateCurrentSession();
	answer(calm, "main", EMPTY);
	refuse(calm, "main", "turn_running");
	answer(calm, "main", EMPTY);
	expect([calm.asked.length, calm.sent, calm.forceEls.dialog.open]).toEqual([1, [ASK, PLAIN, ASK], false]);
	// The next press starts over: its answer asks the question again.
	calm.fns.rotateCurrentSession();
	answer(calm, "main", EMPTY);
	expect([calm.asked.length, calm.sent.at(-1)]).toEqual([2, PLAIN]);
});

test("a refusal with another code, in an agent conversation or of a conversation that is not open asks the gateway nothing", () => {
	const rig = page();
	refuse(rig, "main");
	refuse(rig, "main", "force_agent_unsupported");
	refuse(rig, "c1", "turn_running");
	expect(rig.sent).toEqual([]);
	const agent = page("c1");
	agent.fns.rotateCurrentSession();
	refuse(agent, "c1", "turn_running");
	refuse(agent, "c1", "rotation_held");
	refuse(agent, "main", "turn_running");
	expect(agent.sent).toEqual([{ type: "conversation.rotate", conv: "c1" }]);
});

test("the open card is drawn again in the new UI language, and nothing is drawn while no card is open", () => {
	const rig = page();
	rig.fns.renderForceCard();
	expect(rig.forceEls.body.children).toEqual([]);
	rig.fns.rotateCurrentSession();
	answer(rig, "main");
	const english = texts(rig.forceEls.body);
	i18n.setLanguage("ko", null);
	rig.fns.renderForceCard();
	const card = cardOf(modules, PREVIEW);
	expect(rig.forceEls.title.textContent).toBe(card.title);
	expect(texts(rig.forceEls.body)).toEqual(cardTexts(card));
	expect(texts(rig.forceEls.body)).not.toEqual(english);
	expect(rig.forceEls.confirm.textContent).toBe(label(card, "confirm"));
});

test("the page has no separate forced-change button or row of it, and app.js and the page name the same card elements", () => {
	const inPage = [...html.matchAll(/ id="(force-[^"]+)"/g)].map((match) => match[1] ?? "").sort();
	const inApp = [...new Set([...app.matchAll(/\$\("(force-[^"]+)"\)/g)].map((match) => match[1] ?? ""))].sort();
	expect(inPage).toEqual(inApp);
	expect(inPage).not.toContain("force-session");
	expect(html).toMatch(/<dialog[^>]* id="force-dialog"[^>]* aria-labelledby="force-title"/);
	const module = read("web/force-session.js");
	for (const key of ["head.forceSession", "head.forceSession.tip"]) {
		expect([strings.en[key], strings.ko[key], html.includes(key), app.includes(key), module.includes(key)]).toEqual([undefined, undefined, false, false, false]);
	}
});
