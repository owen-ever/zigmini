import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { headerView } from "../../web/agents.js";
import type { ForceCard } from "../../web/force-session.js";
import { EMPTY, GUARDS, item, load, REQUESTED, stamp, WAIT_UNTIL } from "./force-session-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Work 6f7ef2d9, the web side of a forced session change: the guards of web/force-session.js (the texts of the confirm card and
// of the header status line), then the hooks of app.js run as the real functions over stand-in elements: the status line and
// the button, the click, the gateway's preview answer, the card and its two buttons.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const modules = await load("", ROOT);
const { web, i18n } = modules;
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
	askForcePreview(): void;
	renderForceCard(): void;
	confirmForce(): void;
	onServerEvent(event: Frame): void;
}

/** The controls a running session change locks, as app.js lists them. */
const LOCKED = ["input", "send", "attach", "mic", "rotate-session", "force-session"] as const;
const PREVIEW = { ...EMPTY, turnRunning: true, cut: { ...EMPTY.cut, cells: [item("cell-a", "<b>build</b>")] }, unknown: ["monitors"] };
const REFUSED = { ...EMPTY, available: false, reason: "maintenance" };

/** The forced-session hooks of app.js over stand-in elements: `main` is the main conversation, `c1` an agent's. */
function page(current = "main") {
	const byId = new Map<string, El>([...LOCKED, "session-transition"].map((id) => [id, new El()]));
	const el = (id: string): El => {
		const found = byId.get(id);
		if (!found) throw new Error(`element_missing:${id}`);
		return found;
	};
	const sent: unknown[] = [];
	const link = { up: true };
	const state = {
		current, sessionTransitions: new Set<string>(), sessionForces: new Map<string, unknown>(),
		conversations: [{ id: "main", title: "main", agentId: null }, { id: "c1", title: "Coach", agentId: "coach" }],
	};
	const forceEls = { button: el("force-session"), dialog: new El("dialog"), title: new El("h2"), body: new El(), note: new El("p"), confirm: new El("button"), cancel: new El("button") };
	const forceView: { asked: string | null; conv: string | null; preview: unknown } = { asked: null, conv: null, preview: null };
	const idle = (): void => {};
	const fns = appFunctions<Hooks>(app, ["make", "currentConversation", "renderSessionTransition", "askForcePreview", "receiveForcePreview", "renderForceCard", "confirmForce", "onServerEvent"], {
		$: el, document: { createElement: (tag: string) => new El(tag) }, state, forceEls, forceView,
		els: { composer: new El("form") }, documents: { render: idle },
		send: (frame: unknown): boolean => {
			if (link.up) sent.push(frame);
			return link.up;
		},
		t: i18n.t, forceCard: web.forceCard, forceStatus: web.forceStatus, timeLabel: stamp, headerView, agentState: { list: [] },
		// What onServerEvent does before it reaches a frame's own case; none of it acts on the forced-session frames.
		finishDocumentSubmission: idle, devLog: idle, applyWaits: [], reconcileAgents: () => false, loadAgents: idle, loadModels: idle,
		hist: { conv: null, seen: new Set<number>() },
	});
	return { fns, el, sent, link, state, forceEls, forceView };
}

type Page = ReturnType<typeof page>;

const answer = (rig: Page, conv: string, data: unknown = PREVIEW): void => rig.fns.onServerEvent({ type: "conversation.force.preview", conv, data });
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

test("an agent conversation has no forced-change button, and a forced change of another conversation does not show in it", () => {
	const rig = page("c1");
	rig.fns.renderSessionTransition();
	expect(rig.el("force-session").hidden).toBe(true);
	rig.fns.onServerEvent({ type: "session.force", conv: "main", data: { state: "scheduled", requestedAt: REQUESTED } });
	expect(rig.el("session-transition").hidden).toBe(true);
	rig.state.current = "main";
	rig.fns.renderSessionTransition();
	expect([rig.el("force-session").hidden, rig.el("session-transition").hidden]).toEqual([false, false]);
});

test("the button asks the gateway what a forced change would do, and only the answer to that click for the open conversation opens the card", () => {
	const rig = page();
	// An answer nobody asked for opens nothing.
	answer(rig, "main");
	expect(rig.forceEls.dialog.open).toBe(false);
	rig.fns.askForcePreview();
	expect(rig.sent).toEqual([{ type: "conversation.force.preview", conv: "main" }]);
	answer(rig, "c1");
	expect(rig.forceEls.dialog.open).toBe(false);
	answer(rig, "main");
	expect([rig.forceEls.dialog.open, rig.forceEls.cancel.focused]).toEqual([true, 1]);
	// The click is used up: a later answer does not redraw the open card.
	answer(rig, "main", REFUSED);
	expect(rig.forceEls.confirm.hidden).toBe(false);
});

test("an answer that arrives after the page moved to another conversation opens nothing, and a click that could not be sent waits for no answer", () => {
	const moved = page();
	moved.fns.askForcePreview();
	moved.state.current = "c1";
	answer(moved, "main");
	expect(moved.forceEls.dialog.open).toBe(false);

	const offline = page();
	offline.link.up = false;
	offline.fns.askForcePreview();
	offline.link.up = true;
	answer(offline, "main");
	expect([offline.sent, offline.forceEls.dialog.open]).toEqual([[], false]);
});

test("the card shows every text of the model as DOM text in order, and an unavailable preview leaves only its reason and cancel", () => {
	const rig = page();
	rig.fns.askForcePreview();
	answer(rig, "main");
	const card = web.forceCard(PREVIEW, stamp);
	expect(rig.forceEls.title.textContent).toBe(card.title);
	expect(texts(rig.forceEls.body)).toEqual(cardTexts(card));
	expect([rig.forceEls.confirm.hidden, rig.forceEls.confirm.textContent, rig.forceEls.cancel.hidden, rig.forceEls.cancel.textContent])
		.toEqual([false, label(card, "confirm"), false, label(card, "cancel")]);

	const closed = page();
	closed.fns.askForcePreview();
	answer(closed, "main", REFUSED);
	expect(texts(closed.forceEls.body)).toEqual([i18n.t("force.unavailable.maintenance")]);
	expect([closed.forceEls.dialog.open, closed.forceEls.confirm.hidden, closed.forceEls.cancel.hidden]).toEqual([true, true, false]);
});

test("Force change sends the forced rotation for the card's conversation and closes the card; while disconnected it keeps the card and says so", () => {
	const rig = page();
	rig.fns.askForcePreview();
	answer(rig, "main");
	rig.link.up = false;
	rig.fns.confirmForce();
	expect([rig.sent.length, rig.forceEls.dialog.open, rig.forceEls.note.textContent]).toEqual([1, true, i18n.t("common.disconnected")]);
	rig.link.up = true;
	rig.fns.confirmForce();
	expect(rig.sent.at(-1)).toEqual({ type: "conversation.rotate", conv: "main", force: true });
	expect(rig.forceEls.dialog.open).toBe(false);
	// The next card starts without the old note.
	rig.fns.askForcePreview();
	answer(rig, "main");
	expect([rig.forceEls.dialog.open, rig.forceEls.note.textContent]).toEqual([true, ""]);
});

test("the open card is drawn again in the new UI language, and nothing is drawn while no card is open", () => {
	const rig = page();
	rig.fns.renderForceCard();
	expect(rig.forceEls.body.children).toEqual([]);
	rig.fns.askForcePreview();
	answer(rig, "main");
	const english = texts(rig.forceEls.body);
	i18n.setLanguage("ko", null);
	rig.fns.renderForceCard();
	const card = web.forceCard(PREVIEW, stamp);
	expect(rig.forceEls.title.textContent).toBe(card.title);
	expect(texts(rig.forceEls.body)).toEqual(cardTexts(card));
	expect(texts(rig.forceEls.body)).not.toEqual(english);
	expect(rig.forceEls.confirm.textContent).toBe(label(card, "confirm"));
});

test("the page carries the forced-change button right after the new-session button, and app.js and the page name the same forced-session elements", () => {
	const buttons = [...html.matchAll(/<button[^>]* id="([^"]+)"/g)].map((match) => match[1]);
	expect(buttons.indexOf("force-session")).toBe(buttons.indexOf("rotate-session") + 1);
	const inPage = [...html.matchAll(/ id="(force-[^"]+)"/g)].map((match) => match[1] ?? "").sort();
	const inApp = [...new Set([...app.matchAll(/\$\("(force-[^"]+)"\)/g)].map((match) => match[1] ?? ""))].sort();
	expect(inPage).toEqual(inApp);
	expect(html).toMatch(/<dialog[^>]* id="force-dialog"[^>]* aria-labelledby="force-title"/);
});
