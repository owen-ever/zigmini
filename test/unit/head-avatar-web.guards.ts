import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as Activity from "../../web/activity.js";
import type * as Follow from "../../web/follow.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { cssRules } from "./sendmode-web.guards.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// Bug 814: the avatar in the chat header stands still. The REAL connect(), onServerEvent() and selectConversation() of
// web/app.js run over a stand-in socket, and the shipped stylesheet is read for anything that moves the avatar. The engine
// line was drawn together with the avatar's motion, so its cases are here too. The same cases watch the mutants of
// test/mutation/head-avatar-web.test.ts.

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	/** The shipped stylesheet (web/style.css). */
	readonly css: string;
	readonly activity: typeof Activity;
	readonly follow: typeof Follow;
}

export const load = async (_src: string, root: string): Promise<Modules> => ({
	app: readFileSync(join(root, "web/app.js"), "utf8"),
	css: readFileSync(join(root, "web/style.css"), "utf8"),
	activity: await import(join(root, "web/activity.js")),
	follow: await import(join(root, "web/follow.js")),
});

class Node {
	readonly classes = new Set<string>();
	/** Every class the element ever got. */
	readonly given = new Set<string>();
	/** Every text the element ever got: a live region is read out again for each. */
	readonly wrote: string[] = [];
	get textContent(): string { return this.wrote.at(-1) ?? ""; }
	set textContent(text: string) { this.wrote.push(text); }
	readonly classList = {
		add: (name: string): void => { this.classes.add(name); this.given.add(name); },
		remove: (name: string): void => { this.classes.delete(name); },
		toggle: (name: string, on: boolean): void => { if (on) this.classList.add(name); else this.classList.remove(name); },
	};
}

/** The message list: a scroll area under the header that a notice above it pushes down and makes lower. */
class Messages {
	private at = 0;
	constructor(private readonly noticeHeight: () => number) {}
	/** As a browser lays it out, the list never stands further down than its text goes. */
	readonly scrollHeight = 2000;
	get clientHeight(): number { return 500 - this.noticeHeight(); }
	addEventListener() {}
	get scrollTop(): number { return this.at = Math.max(0, Math.min(this.at, 2000 - 500 + this.noticeHeight())); }
	set scrollTop(at: number) { this.at = at; this.at = this.scrollTop; }
	getBoundingClientRect(): { top: number } { this.at = this.scrollTop; return { top: 176 + this.noticeHeight() }; }
	/** Where the first line of the text is on the screen. */
	textTop(): number { return this.getBoundingClientRect().top - this.scrollTop; }
}

class Socket {
	static readonly OPEN = 1;
	static made: Socket;
	readyState = 0;
	onopen!: () => void;
	onmessage!: (m: { data: string }) => void;
	onclose!: () => void;
	constructor() { Socket.made = this; }
}

/** Stands for every page part these cases do not look at: any read or call of it is allowed and does nothing. */
const inert: unknown = new Proxy(function () {}, { get: (_, key) => key === Symbol.toPrimitive ? () => 0 : key === Symbol.iterator ? () => [].values() : inert, set: () => true, apply: () => undefined });

type State = "busy" | "idle" | "unknown";

/** The page around the connection: the header's avatar, the engine line, the sidebar's connection line and the notice of a lost connection. */
export function page(m: Modules) {
	const avatar = new Node(), engine = new Node(), conn = new Node(), connLost = new Node();
	const messages = new Messages(() => connLost.textContent === "" ? 0 : 28);
	let rev = 0, logoTurns = 0;
	const activity = (state: State) => ({ main: state === "busy", works: 0, state, rev: ++rev });
	const context: Record<string, unknown> = {
		...m.activity, activity: m.activity.createActivity(), WebSocket: Socket, location: { protocol: "http:", host: "gateway.invalid" },
		$: (id: string) => id === "head-avatar" ? avatar : inert, t: (key: string) => key, setTimeout: () => 0,
		scroll: m.follow.createFollow(messages as unknown as HTMLElement, 40),
		els: { omo: engine, conn, connLost, messages, title: {}, thread: {}, input: {} }, connState: /^let connState = "(\w+)";$/m.exec(m.app)![1], omoStatus: "ready", agentState: { locked: false, list: [] }, applyWaits: [],
		state: { conversations: [], current: "main", pendingByConv: new Map(), liveItems: new Map(), running: new Set(), sessionTransitions: new Set(), sessionForces: new Map(), ws: null },
		hist: { conv: null, newest: 0 }, historyRequests: [], shownConversation: (_: unknown, id: string) => id, reconcileAgents: () => false,
		tellLogoTurn: () => { logoTurns += 1; },
	};
	const scope = new Proxy(context, {
		has: (own, key) => typeof key === "string" && (key in own || !(key in globalThis)),
		get: (own, key) => key === Symbol.unscopables ? undefined : key in own ? own[key as string] : inert,
	});
	const names = ["connect", "onServerEvent", "selectConversation", "setOmo", "renderOmo", "renderConn", "rerenderLanguage", ...(m.app.includes("\nfunction renderActivity(") ? ["renderActivity"] : [])];
	const app = new Function("scope", `with (scope) { { ${names.map((name) => appFunction(m.app, name)).join("\n")}\nreturn { connect, selectConversation, renderConn, rerenderLanguage }; } }`)(scope) as {
		connect(): void; selectConversation(id: string): void; renderConn(): void; rerenderLanguage(): void;
	};
	app.renderConn();
	const receive = (frame: Record<string, unknown>) => Socket.made.onmessage({ data: JSON.stringify(frame) });
	return {
		avatar, engine, conn, connLost, messages, select: app.selectConversation, connect: app.connect,
		/** How often the page told the logo to look at the turn of Zig's own conversation. */
		logoTurns: () => logoTurns,
		open(): void { app.connect(); Socket.made.readyState = Socket.OPEN; Socket.made.onopen(); },
		speak(language: string): void { context.t = (key: string) => `${language}:${key}`; app.rerenderLanguage(); },
		/** The gateway's first frame of a connection, with what each conversation does. */
		snapshot(states: Record<string, State>): void {
			receive({ type: "state.snapshot", data: { conversations: Object.keys(states).map((id) => ({ id, title: id })), approvals: [], capabilities: {}, omo: "ready",
				activity: Object.fromEntries(Object.entries(states).map(([id, state]) => [id, activity(state)])) } });
		},
		engineIs(status: string): void { receive({ type: "omo.status", data: { status } }); },
		now(conv: string, state: State): void { receive({ type: "activity.updated", conv, data: activity(state) }); },
		close(): void { Socket.made.readyState = 3; Socket.made.onclose(); },
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "A01 the avatar stands still: no rule moves it, and it gets no state class while the gateway connects, works and drops", run(m) {
		const moving = cssRules(m.css).filter((rule) => /head-avatar|head-track|toggle-status/.test(rule.selector) && /(?:^|;)\s*(?:animation|transition)[\w-]*\s*:/.test(rule.body));
		deepStrictEqual(moving.map((rule) => rule.selector), []);
		const p = page(m);
		p.open();
		p.snapshot({ main: "idle" });
		p.now("main", "busy");
		p.now("main", "idle");
		p.close();
		deepStrictEqual([...p.avatar.given], []);
	} },
	{ name: "A02 the engine line says it is checking from the connection to the gateway's first word on the open conversation", run(m) {
		const p = page(m);
		p.open();
		strictEqual(p.engine.textContent, "engine.checking");
		p.snapshot({ main: "idle", side: "unknown" });
		strictEqual(p.engine.textContent, "engine.ready");
		p.select("side");
		strictEqual(p.engine.textContent, "engine.checking");
		p.now("main", "busy");
		strictEqual(p.engine.textContent, "engine.checking");
		p.now("side", "busy");
		strictEqual(p.engine.textContent, "engine.ready");
	} },
	{ name: "A03 the engine line stops checking when the connection breaks", run(m) {
		const p = page(m);
		p.open();
		strictEqual(p.engine.textContent, "engine.checking");
		p.close();
		strictEqual(p.engine.textContent, "engine.ready");
	} },
	{ name: "A04 the engine line names the engine's own state, and only a ready engine looks well", run(m) {
		const p = page(m);
		p.open();
		p.snapshot({ main: "idle" });
		const seen = ["connecting", "disconnected", "ready"].map((status) => { p.engineIs(status); return [p.engine.textContent, p.engine.classes.has("ok")]; });
		deepStrictEqual(seen, [["engine.connecting", false], ["engine.down", false], ["engine.ready", true]]);
	} },
	{ name: "A05 the logo hears when a turn of Zig's own conversation begins and ends, and nothing of another conversation", run(m) {
		const p = page(m);
		p.open();
		p.snapshot({ main: "idle", side: "idle" });
		const before = p.logoTurns();
		const told = ([["side", "busy"], ["main", "busy"], ["side", "idle"], ["main", "idle"]] as const).map(([conv, state]) => { p.now(conv, state); return p.logoTurns() - before; });
		deepStrictEqual(told, [0, 1, 1, 2]);
	} },
];

/** The lines that drew the avatar's motion together with the engine line, and now draw the engine line alone. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "els.thread.textContent = conv?.threadId", lines: 8 },
	{ file: "web/app.js", anchor: 'case "activity.updated":', lines: 3 },
	{ file: "web/app.js", anchor: 'connState = "connected";', lines: 3 },
	{ file: "web/app.js", anchor: "documents.disconnect();", lines: 3 },
	{ file: "web/app.js", anchor: "function renderOmo() {" },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "engine-line-drop", pattern: /^\s*(?:if \(.*\) )?renderOmo\(\);$/g, replace: () => "" },
];
