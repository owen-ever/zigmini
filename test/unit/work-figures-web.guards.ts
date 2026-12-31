import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// The figures of the work status drawing (web/workstatus-zig.js): Zig at the hub and a mini in each card take the pose of their
// state, Zig throws a bolt to a new card and the bolt carries a report back, and nothing is drawn while nobody can see it. The
// dotted Zig of the particle hub (web/workstatus-gl.js) is sampled from the picture of a pose into a fixed number of dots.
// The poses are the table android/core/src/test/resources/zig-states.json, which the app is held to as well.
// Unmutated in test:all (work-figures-web.test.ts); against seeded mutants in test/mutation/work-figures-web.test.ts.

export interface Modules {
	readonly fig: typeof import("../../web/workstatus-zig.js");
	readonly ws: typeof import("../../web/workstatus.js");
	readonly i18n: typeof import("../../web/i18n.js");
	readonly gl: typeof import("../../web/workstatus-gl.js");
	readonly zig: typeof import("../../web/zig.js");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/workstatus-zig.js", anchor: "export function miniState(row, lost) {" },
	{ file: "web/workstatus-zig.js", anchor: "export function hubState(view, lost) {" },
	{ file: "web/workstatus-zig.js", anchor: "function settle() {" },
	{ file: "web/workstatus-zig.js", anchor: "function release(state) {" },
	{ file: "web/workstatus-zig.js", anchor: "function handOut(mini, path, nth) {" },
	{ file: "web/workstatus-zig.js", anchor: "function step(dt) {" },
	{ file: "web/workstatus-zig.js", anchor: "\tlite: () =>", lines: 2 },
	{ file: "web/workstatus-zig.js", anchor: "const quiet = () =>", lines: 2 },
	{ file: "web/workstatus-zig.js", anchor: "const still = () =>", lines: 1 },
	{ file: "web/workstatus-zig.js", anchor: "function next() {" },
	{ file: "web/workstatus-zig.js", anchor: "function tick(now) {" },
	{ file: "web/workstatus-zig.js", anchor: "function wake() {" },
	{ file: "web/workstatus-zig.js", anchor: "function forget() {" },
	{ file: "web/workstatus-zig.js", anchor: "\tsetHub(as) {", lines: 6 },
	{ file: "web/workstatus-zig.js", anchor: "\t\tupdate({ view, layout, links, fresh, returned, lost, motion: moves }) {" },
	{ file: "web/workstatus.js", anchor: "function withoutConnection() {" },
	{ file: "web/workstatus.js", anchor: "const svgHub = ", lines: 1 },
	{ file: "web/workstatus.js", anchor: "export function setHubPicture(own) {" },
	{ file: "web/workstatus.js", anchor: "figures.onArrive = ", lines: 1 },
	{ file: "web/workstatus.js", anchor: "const text = captionText(view), unavailable", lines: 3 },
	{ file: "web/workstatus.js", anchor: "\tfigures.update({", lines: 5 },
	{ file: "web/workstatus.js", anchor: "return lost ? new Map() : signatures;", lines: 1 },
	{ file: "web/workstatus.js", anchor: "function titleLines(title) {" },
	{ file: "web/workstatus.js", anchor: "function keepInside(lines) {" },
	{ file: "web/workstatus.js", anchor: "const tag = node.heavyMark, hint = ", lines: 5 },
	{ file: "web/workstatus-gl.js", anchor: "export function dotsOf(data, pose) {" },
	{ file: "web/workstatus-gl.js", anchor: "export function packed(parts, pose) {" },
];

const TABLE = JSON.parse(readFileSync(join(import.meta.dir, "../../android/core/src/test/resources/zig-states.json"), "utf8")) as {
	readonly mini: readonly { state: string; waitingFor: string | null; stopped?: boolean; lost: boolean; pose: string }[];
	readonly hub: readonly { name: string; lost: boolean; publisher: string | null; slots: readonly { state: string; waitingFor: string | null }[]; pose: string }[];
};

/** A node of the fake page: what web/zig.js, web/workstatus-zig.js and web/workstatus.js do with one. */
class FakeNode {
	readonly children: FakeNode[] = [];
	readonly style: Record<string, string> = {};
	readonly dataset: Record<string, string> = {};
	readonly offsetWidth = 120;
	readonly offsetHeight = 40;
	parent: FakeNode | null = null;
	className = "";
	hidden = false;
	title = "";
	/** How often the path was asked for a point: a bolt flies along it. */
	asked = 0;
	private text = "";
	private readonly attrs = new Map<string, string>();
	private readonly listeners = new Map<string, ((event?: unknown) => void)[]>();
	readonly classList = {
		add: (name: string) => this.setAttribute("class", [...new Set([...this.classes, name])].join(" ")),
		remove: (name: string) => this.setAttribute("class", this.classes.filter((other) => other !== name).join(" ")),
	};
	constructor(readonly tag: string, readonly page: FakePage) {}
	get parentNode(): FakeNode | null { return this.parent; }
	get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(""); }
	set textContent(value: string) { for (const child of [...this.children]) child.remove(); this.text = value; }
	get classes(): string[] { return (this.attrs.get("class") ?? this.className).split(/\s+/).filter(Boolean); }
	get all(): FakeNode[] { return this.children.flatMap((child) => [child, ...child.all]); }
	/** Only a node in a drawing counts a change: one that is being built is drawn once, when it is added. */
	setAttribute(name: string, value: unknown) {
		if (this.parent && this.attrs.get(name) !== String(value)) this.page.changes += 1;
		this.attrs.set(name, String(value));
	}
	getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
	hasAttribute(name: string): boolean { return this.attrs.has(name); }
	toggleAttribute(name: string, on: boolean) {
		if (on === this.attrs.has(name)) return;
		if (this.parent) this.page.changes += 1;
		if (on) this.attrs.set(name, "");
		else this.attrs.delete(name);
	}
	append(...nodes: FakeNode[]) { for (const node of nodes) this.insertBefore(node, null); }
	insertBefore(node: FakeNode, before: FakeNode | null) {
		node.remove();
		node.parent = this;
		this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, node);
	}
	replaceChildren(...nodes: FakeNode[]) { this.textContent = ""; this.append(...nodes); }
	remove() {
		this.parent?.children.splice(this.parent.children.indexOf(this), 1);
		this.parent = null;
	}
	querySelectorAll(selector: string): FakeNode[] {
		const direct = selector.startsWith(":scope > ");
		const [tag, name] = selector.replace(":scope > ", "").split(".");
		return (direct ? this.children : this.all).filter((node) => (!tag || node.tag === tag) && (!name || node.classes.includes(name)));
	}
	querySelector(selector: string): FakeNode | null { return this.querySelectorAll(selector)[0] ?? null; }
	addEventListener(type: string, listener: (event?: unknown) => void) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]); }
	fire(type: string) { for (const listener of this.listeners.get(type) ?? []) listener(); }
	beginElement() {}
	get getComputedTextLength(): (() => number) | undefined { const { measure } = this.page; return measure ? () => measure(this) : undefined; }
	getBBox() { return { x: 0, y: 0, width: 0, height: 0 }; }
	getBoundingClientRect() { return { left: 0, top: 0, width: 148, height: 107, bottom: 107 }; }
	/** A path is the straight way from its first point to its last; the bolt only needs where it is along it. */
	getTotalLength() { return 100; }
	getPointAtLength(length: number) {
		this.asked += 1;
		const n = (this.attrs.get("d") ?? "").match(/-?[\d.]+/g)!.map(Number);
		const k = length / 100;
		return { x: n[0]! + (n.at(-2)! - n[0]!) * k, y: n[1]! + (n.at(-1)! - n[1]!) * k };
	}
}

/** The page's own clock, run by hand: display frames every 1000/60 ms, timers at their time. */
class FakePage {
	changes = 0;
	hidden = false;
	now = 0;
	frames = 0;
	timers = 0;
	/** The page is a low-spec one (web/look.js). */
	lite = false;
	/** How wide the page draws a text, or null for a page that cannot measure. */
	measure: ((node: FakeNode) => number) | null = null;
	private id = 0;
	private queue: { at: number; id: number; run: (now: number) => void }[] = [];
	private covers: (() => void)[] = [];
	readonly clock = {
		frame: (run: (now: number) => void) => { this.frames += 1; return this.add((Math.floor(this.now / FRAME_MS + 0.001) + 1) * FRAME_MS, run); },
		dropFrame: (id: number) => this.drop(id),
		later: (run: () => void, ms: number) => { this.timers += 1; return this.add(this.now + ms, run); },
		drop: (id: number) => this.drop(id),
		hidden: () => this.hidden,
		onHidden: (run: () => void) => { this.covers.push(run); },
		onSeen: (_node: unknown, run: (seen: boolean) => void) => { this.sights.push(run); },
		lite: () => this.lite,
		onLite: (run: () => void) => { this.looks.push(run); },
	};
	readonly looks: (() => void)[] = [];
	/** The user chooses other screen effects. */
	look(lite: boolean) {
		this.lite = lite;
		for (const run of this.looks) run();
	}
	private sights: ((seen: boolean) => void)[] = [];
	/** The drawing scrolls out of sight, or back. */
	see(seen: boolean) { for (const run of this.sights) run(seen); }
	/** The fake page as the global document of web/zig.js and web/workstatus.js. */
	readonly document = {
		get hidden() { return false; },
		documentElement: { hasAttribute: (name: string) => name === "data-lite" && this.lite },
		addEventListener: (type: string, run: () => void) => { strictEqual(type, "visibilitychange"); this.covers.push(run); },
		// A change of the language looks for the marked texts of the page; there are none.
		querySelectorAll: (): FakeNode[] => [],
		createElement: (tag: string) => new FakeNode(tag, this),
		createElementNS: (_namespace: string, tag: string) => new FakeNode(tag, this),
		createTextNode: (text: string) => { const node = new FakeNode("#text", this); node.textContent = text; return node; },
	};
	private add(at: number, run: (now: number) => void) {
		this.queue.push({ at, id: ++this.id, run });
		return this.id;
	}
	private drop(id: number) { this.queue = this.queue.filter((entry) => entry.id !== id); }
	get waiting(): number { return this.queue.length; }
	/** Runs the clock for [ms]; [each] looks after every frame or timer. */
	advance(ms: number, each: () => void = () => {}) {
		const end = this.now + ms;
		for (;;) {
			this.queue.sort((a, b) => a.at - b.at || a.id - b.id);
			const next = this.queue[0];
			if (!next || next.at > end) break;
			this.queue.shift();
			this.now = next.at;
			next.run(next.at);
			each();
		}
		this.now = end;
	}
	cover(hidden: boolean) {
		this.hidden = hidden;
		for (const run of this.covers) run();
	}
}
const FRAME_MS = 1000 / 60;

/** Runs [run] with [page] as the page of the modules. */
async function onPage<T>(page: FakePage, run: () => T | Promise<T>): Promise<T> {
	const scope = globalThis as Record<string, unknown>;
	const before = { document: scope.document, requestAnimationFrame: scope.requestAnimationFrame, cancelAnimationFrame: scope.cancelAnimationFrame, IntersectionObserver: scope.IntersectionObserver, MutationObserver: scope.MutationObserver };
	// The drawing of the page is in sight until the page says otherwise.
	const Seen = class { observe() {} };
	const Changed = class {
		constructor(readonly run: () => void) {}
		observe(node: unknown, { attributes, attributeFilter }: MutationObserverInit) { if (node === page.document.documentElement && attributes && attributeFilter?.includes("data-lite")) page.looks.push(this.run); }
	};
	Object.assign(scope, { document: page.document, requestAnimationFrame: page.clock.frame, cancelAnimationFrame: page.clock.dropFrame, IntersectionObserver: Seen, MutationObserver: Changed });
	try {
		return await run();
	} finally {
		for (const [name, value] of Object.entries(before)) {
			if (value === undefined) delete scope[name];
			else scope[name] = value;
		}
	}
}

const AT = "2026-12-30T08:00:00.000Z";
type Item = Record<string, unknown>;
const session = (state: string): Item => ({ kind: "session", id: "main", conv: "main", title: "main", state, updatedAt: AT });
const work = (id: string, state: string, extra: Item = {}): Item => ({ kind: "work", id, conv: "main", title: `work ${id}`, state, updatedAt: AT, ...extra });

function viewOf(m: Modules, items: readonly Item[], slots: readonly (Item | null)[], queued = 0) {
	const status = m.ws.createWorkStatus();
	ok(m.ws.applyWorkStatusSnapshot(status, m.ws.beginGeneration(status), { workStatus: { rev: 1, items, slots, queued } }), "the snapshot applies");
	return m.ws.workStatusView(status, new Map(), Date.parse(AT));
}

/** The figures of one drawing on the fake page, and what they told about the hub. */
function figuresOn(m: Modules, page: FakePage) {
	const layer = new FakeNode("g", page);
	const figures = m.fig.createFigures(layer as unknown as SVGGElement, page.clock);
	const poses: [number, string][] = [];
	let steps = 0;
	let arrived = 0;
	figures.onPose = (state: string) => void poses.push([page.now, state]);
	figures.onStep = () => void (steps += 1);
	figures.onArrive = () => void (arrived += 1);
	let links = new Map<string, FakeNode>();
	const show = (main: string, slots: readonly (Item | null)[], { fresh = [] as string[], returned = [] as string[], lost = false, motion = true } = {}) => {
		const view = viewOf(m, [session(main), ...slots.filter((slot): slot is Item => slot !== null)], slots);
		const layout = m.ws.graphLayout(view);
		const path = (d: string) => { const node = new FakeNode("path", page); node.setAttribute("d", d); return node; };
		links = new Map([...layout.nodes.map((node) => [node.key, path(node.link)] as const), ["away", path(layout.intake)]]);
		figures.update({ view, layout, links, fresh: new Set(fresh.map((id) => `work:${id}`)), returned: returned.map((id) => (id === "away" ? id : `work:${id}`)), lost, motion } as never);
		return layout;
	};
	const bolts = () => layer.children.filter((node) => node.classes.includes("ws-bolt"));
	/** The seat of the mini of slot [index]: it stands at the mini's place of its card. */
	const seat = (index: number) => {
		const box = m.ws.graphLayout(viewOf(m, [], [])).slots[index]!;
		const found = layer.children.find((node) => node.classes.includes("ws-mini") && node.getAttribute("transform")?.startsWith(`translate(${box.x + m.fig.MINI_FIGURE.x} ${box.y + m.fig.MINI_FIGURE.y})`));
		ok(found, `the mini of slot ${index} stands in its card`);
		return found;
	};
	/** A mini that waits for its bolt hides the bolt on its head. */
	const asleep = (index: number) => seat(index).all.some((node) => node.style.opacity === "0");
	return { layer, figures, poses, show, bolts, seat, asleep, links: () => links, steps: () => steps, arrived: () => arrived, pose: () => poses.at(-1)?.[1] };
}

/** Runs the clock in display frames and keeps when each bolt first showed up. */
function watchBolts(page: FakePage, scene: ReturnType<typeof figuresOn>, ms: number) {
	const seen = new Map<FakeNode, number>();
	let most = 0;
	page.advance(ms, () => {
		for (const bolt of scene.bolts()) if (!seen.has(bolt)) seen.set(bolt, page.now);
		most = Math.max(most, scene.bolts().length);
	});
	return { starts: [...seen.values()], most };
}

const near = (value: number, want: number, within: number, what: string) => ok(Math.abs(value - want) <= within, `${what}: ${value} is not within ${within} of ${want}`);
/** The width of [text] at [px]: a Hangul glyph [wide] em, any other [latin] em. */
const width = (text: string, px: number, latin: number, wide: number) => [...text].reduce((sum, ch) => sum + (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? wide : latin), 0) * px;
/** A unit of web/zig.js is 58 drawing units in the dotted Zig: its face fills the ring of the hub (web/DESIGN.md). */
const DOT_UNIT = 58;
/** The RGBA picture of a pose: blocks of colour, each [left, top, right, bottom] in units of web/zig.js. */
function raster(m: Modules, blocks: readonly { box: readonly [number, number, number, number]; rgb: readonly [number, number, number] }[]) {
	const { RASTER, VIEW } = m.gl;
	const data = new Uint8ClampedArray(RASTER * RASTER * 4);
	const pixel = (unit: number, from: number) => Math.round((unit - from) / VIEW.size * RASTER);
	for (const { box: [left, top, right, bottom], rgb } of blocks) {
		for (let y = pixel(top, VIEW.y); y < pixel(bottom, VIEW.y); y++) for (let x = pixel(left, VIEW.x); x < pixel(right, VIEW.x); x++) data.set([...rgb, 255], (y * RASTER + x) * 4);
	}
	return data;
}
const inside = ([x, y]: readonly number[], [left, top, right, bottom]: readonly [number, number, number, number], margin = 0) =>
	x! / DOT_UNIT >= left - margin && x! / DOT_UNIT <= right + margin && y! / DOT_UNIT >= top - margin && y! / DOT_UNIT <= bottom + margin;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "F01 every line of the mini table: the pose of a card's state, and lost without a connection", run: (m) => {
		const states = new Set(TABLE.mini.map((row) => row.state));
		for (const state of ["running", "waiting", "waiting_input", "completed", "broken", "failed", "cancelled", "unresponsive", "unknown"]) ok(states.has(state), `the table has ${state}`);
		for (const row of TABLE.mini) {
			strictEqual(m.fig.miniState({ state: row.state, waitingFor: row.waitingFor } as never, row.lost), row.pose, JSON.stringify(row));
			// The same through the page: the gateway's item, the protocol boundary and the row of the view.
			const item = work("w1", row.state, { ...(row.waitingFor ? { waitingFor: row.waitingFor } : {}), ...(row.stopped ? { stopped: true } : {}) });
			const view = viewOf(m, [session("idle"), item], [item]);
			strictEqual(m.fig.miniState(view.slots[0] as never, row.lost), row.pose, `through the view: ${JSON.stringify(row)}`);
		}
	} },
	{ name: "F02 every line of the hub table: the first rule that holds decides, in the order of the rules", run: (m) => {
		for (let rule = 1; rule <= 8; rule++) ok(TABLE.hub.some((row) => row.name.startsWith(`${rule} `)), `rule ${rule} has its lines`);
		for (const row of TABLE.hub) {
			const slots = row.slots.map((slot, i) => work(`w${i}`, slot.state, slot.waitingFor ? { waitingFor: slot.waitingFor } : {}));
			const view = viewOf(m, [...(row.publisher ? [session(row.publisher)] : []), ...slots], slots);
			strictEqual(m.fig.hubState(view, row.lost), row.pose, row.name);
		}
	} },
	{ name: "F03 a bolt goes to a new card that runs or waits for its sub-tasks, 0.7 s after it shows and 0.18 s after the one before", async run(m) {
		const page = new FakePage();
		await onPage(page, () => {
			const scene = figuresOn(m, page);
			scene.show("idle", [work("w1", "running")]);
			strictEqual(watchBolts(page, scene, 2000).most, 0, "the first list throws nothing");
			const board = [work("w1", "running"), work("w2", "running"), work("w3", "waiting", { waitingFor: "children" }), work("w4", "waiting"), work("w5", "waiting_input"), work("w6", "completed")];
			const shown = page.now;
			scene.show("idle", board, { fresh: ["w2", "w3", "w4", "w5", "w6"] });
			deepStrictEqual([1, 2, 3, 4, 5].map((index) => scene.asleep(index)), [true, true, false, false, false], "only a mini that will catch a bolt sleeps");
			strictEqual(scene.pose(), "work", "Zig throws");
			const { starts } = watchBolts(page, scene, 3000);
			strictEqual(starts.length, 2, "two bolts");
			near(starts[0]! - shown, 700, 3 * FRAME_MS, "the first leaves");
			near(starts[1]! - starts[0]!, 180, 3 * FRAME_MS, "the next one leaves");
			deepStrictEqual(["work:w1", "work:w2", "work:w3", "work:w4", "work:w5", "work:w6"].map((key) => scene.links().get(key)!.asked > 0), [false, true, true, false, false, false], "along the links of the two cards");
			deepStrictEqual([1, 2].map((index) => scene.asleep(index)), [false, false], "each mini woke up with its bolt");
			const [when, pose] = scene.poses.at(-1)!;
			strictEqual(pose, "call", "then Zig stands by the rules");
			ok(when - starts[1]! >= 620 + 300 - 3 * FRAME_MS, "after the last bolt landed");
			// Standing still, nothing is thrown.
			scene.show("idle", [...board.slice(0, 5), work("w7", "running")], { fresh: ["w7"], motion: false });
			strictEqual(scene.asleep(5), false);
			strictEqual(watchBolts(page, scene, 2000).most, 0, "no bolt without motion");
		});
	} },
	{ name: "F04 a report flies back from its card; Zig keeps its pose until it lands, shows the finished work for 1.7 s, then stands by the rules", async run(m) {
		const page = new FakePage();
		await onPage(page, () => {
			const scene = figuresOn(m, page);
			const layout = scene.show("idle", [work("w1", "running")]);
			page.advance(500);
			strictEqual(scene.pose(), "hand");
			const sent = page.now;
			scene.show("idle", [work("w1", "waiting")], { returned: ["w1"] });
			page.advance(FRAME_MS * 2);
			const [bolt] = scene.bolts();
			ok(bolt, "the bolt is on its way");
			const [x] = /translate\(([-\d.]+) /.exec(bolt.getAttribute("transform")!)!.slice(1).map(Number);
			near(x!, layout.nodes[0]!.target.x, 20, "it starts at the card");
			// A new state of the board while the bolt flies does not change Zig's pose.
			scene.show("idle", [work("w1", "waiting"), work("w2", "broken")]);
			page.advance(400);
			strictEqual(scene.pose(), "hand", "Zig keeps its pose while the bolt flies");
			page.advance(400);
			strictEqual(scene.arrived(), 1, "the report reached Zig once");
			const done = scene.poses.find(([, state]) => state === "done");
			ok(done, "Zig shows the finished work");
			near(done[0] - sent, 620, 3 * FRAME_MS, "when the bolt lands");
			page.advance(2000);
			const after = scene.poses.at(-1)!;
			deepStrictEqual(after[1], "hurt", "then the pose of the rules");
			near(after[0] - done[0], 1700, 3 * FRAME_MS, "after 1.7 s");
			// A report of a work without a slot rises from below the drawing.
			scene.show("idle", [work("w1", "waiting"), work("w2", "broken")], { returned: ["away"] });
			page.advance(1000);
			ok(scene.links().get("away")!.asked > 0, "along the way up from below");
			strictEqual(scene.arrived(), 2);
		});
	} },
	{ name: "F05 a lost connection takes away every bolt on its way and every pose that waits, at once", async run(m) {
		const page = new FakePage();
		await onPage(page, () => {
			const scene = figuresOn(m, page);
			scene.show("idle", [work("w1", "running")]);
			page.advance(500);
			scene.show("idle", [work("w1", "running"), work("w2", "running")], { fresh: ["w2"], returned: ["w1"] });
			page.advance(300);
			ok(scene.bolts().length === 1 && scene.asleep(1), "a report flies and a mini waits for its bolt");
			const cut = page.now;
			scene.show("idle", [work("w1", "running"), work("w2", "running")], { lost: true });
			deepStrictEqual([scene.bolts().length, scene.asleep(1), scene.pose(), scene.poses.at(-1)![0]], [0, false, "lost", cut], "all of it goes at once");
			strictEqual(scene.seat(0).getAttribute("opacity"), "0.55", "the mini of a card without a connection is grey");
			const { most } = watchBolts(page, scene, 3000);
			deepStrictEqual([most, scene.arrived(), scene.poses.at(-1)![1]], [0, 0, "lost"], "nothing comes back later");
			for (const still of [{ lost: true }, { motion: false }]) {
				scene.show("idle", [work("w1", "running"), work("w2", "running")], { returned: ["w1"], ...still });
				strictEqual(scene.bolts().length, 0, `no report flies with ${JSON.stringify(still)}`);
			}
			scene.show("idle", [work("w1", "running"), work("w2", "running")]);
			deepStrictEqual([scene.pose(), scene.seat(0).getAttribute("opacity")], ["hand", "1"], "the next list sets every pose again");
		});
	} },
	{ name: "F06 on the page no bolt flies for the first list nor for the first list after a reconnect, and the cards stay grey while the connection is lost", async run(m) {
		const page = new FakePage();
		await onPage(page, async () => {
			m.i18n.setLanguage("ko");
			m.ws.setHubEffects(null);
			m.ws.setHubPicture(false);
			const graph = new FakeNode("div", page);
			const parts = { graph, caption: new FakeNode("span", page), more: new FakeNode("span", page), list: new FakeNode("ul", page), tip: new FakeNode("div", page), region: new FakeNode("section", page) };
			const status = m.ws.createWorkStatus();
			let generation = m.ws.beginGeneration(status);
			let rev = 0;
			const frame = (slots: Item[]) => ({ rev: ++rev, items: [session("idle"), ...slots], slots, queued: 0 });
			const render = (previous: Map<string, string>) => m.ws.renderWorkStatus(parts as never, m.ws.workStatusView(status, new Map(), Date.parse(AT)), previous, true);
			const layer = () => graph.querySelector("svg.ws-svg")!.querySelector(".ws-figures")!;
			const bolts = (ms: number) => {
				let most = 0;
				page.advance(ms, () => { most = Math.max(most, layer().children.filter((node) => node.classes.includes("ws-bolt")).length); });
				return most;
			};
			try {
				m.ws.applyWorkStatusSnapshot(status, generation, { workStatus: frame([work("w1", "running")]) });
				let seen = render(new Map());
				strictEqual(bolts(2000), 0, "the first list");
				m.ws.applyWorkStatusEvent(status, generation, frame([work("w1", "running"), work("w2", "running")]));
				seen = render(seen);
				strictEqual(bolts(2000), 1, "a card that comes later gets its bolt");
				m.ws.endGeneration(status, generation);
				seen = render(seen);
				deepStrictEqual([seen.size, graph.querySelector("svg.ws-svg")!.classes.includes("ws-lost")], [0, true], "the baseline goes with the connection");
				const cards = graph.all.filter((node) => node.classes.includes("ws-node"));
				deepStrictEqual(cards.map((card) => card.querySelector(".ws-node-state")?.textContent), ["확인 중", "확인 중"], "the last cards stay, checking");
				ok(cards.every((card) => card.classes.includes("ws-unknown")), "in the look of a state nobody knows");
				strictEqual(parts.caption.textContent, m.i18n.t("workstatus.caption.unavailable"));
				generation = m.ws.beginGeneration(status);
				m.ws.applyWorkStatusSnapshot(status, generation, { workStatus: frame([work("w1", "running"), work("w2", "running"), work("w3", "running")]) });
				render(seen);
				strictEqual(bolts(2000), 0, "the first list after the reconnect");
			} finally {
				m.ws.drawnFigures()?.setShown(false);
			}
		});
	} },
	{ name: "F07 the flat Zig is painted only in the hub; as dots its pose is only computed, and a picture of the user's own leaves it alone", async run(m) {
		const page = new FakePage();
		await onPage(page, () => {
			const scene = figuresOn(m, page);
			scene.show("running", []);
			const seat = scene.layer.children.find((node) => node.classes.includes("ws-zig"));
			ok(seat, "the hub's Zig has its place");
			const painting = (ms: number) => {
				const writes = (node: FakeNode) => node.all.map((part) => [...["d", "transform", "cx", "cy", "rx", "ry", "opacity", "fill"]].map((name) => part.getAttribute(name)).join()).join("|");
				const before = writes(seat), q = scene.figures.hub!.q, steps = scene.steps();
				page.advance(ms);
				return { painted: writes(seat) !== before, moved: scene.figures.hub!.q > q, steps: scene.steps() - steps };
			};
			scene.figures.setHub("flat");
			strictEqual(seat.hasAttribute("hidden"), false);
			deepStrictEqual(Object.values(painting(500)).map(Boolean), [true, true, true], "flat: painted while it moves");
			scene.figures.setHub("dots");
			strictEqual(seat.hasAttribute("hidden"), true);
			deepStrictEqual(Object.values(painting(500)).map(Boolean), [false, true, true], "dots: the pose moves and nothing is painted");
			scene.figures.setHub("none");
			deepStrictEqual([seat.hasAttribute("hidden"), painting(500).painted, painting(500).moved], [true, false, false], "none: Zig is left alone");
			// Without the particle hub the page picks the flat Zig, or the plain hub for a picture of the user's own.
			const graph = new FakeNode("div", page);
			const parts = { graph, caption: new FakeNode("span", page), more: new FakeNode("span", page), list: new FakeNode("ul", page) };
			m.ws.setHubEffects(null);
			m.ws.setHubPicture(false);
			m.ws.renderWorkStatus(parts as never, viewOf(m, [session("idle")], []), new Map(), false);
			strictEqual(m.ws.drawnFigures()?.shape, "flat");
			m.ws.setHubPicture(true);
			strictEqual(m.ws.drawnFigures()?.shape, "none", "a picture of the user's own switches at once");
			m.ws.setHubPicture(false);
			strictEqual(m.ws.drawnFigures()?.shape, "flat", "and back");
		});
	} },
	{ name: "F08 a report that reaches a picture of the user's own flares the hub; the flat Zig shows the finished work instead", async run(m) {
		for (const own of [true, false]) {
			const page = new FakePage();
			await onPage(page, () => {
				m.ws.setHubEffects(null);
				m.ws.setHubPicture(own);
				const graph = new FakeNode("div", page);
				const parts = { graph, caption: new FakeNode("span", page), more: new FakeNode("span", page), list: new FakeNode("ul", page) };
				const reported = (count: number) => viewOf(m, [session("idle"), work("w1", "running", { reported: count })], [work("w1", "running", { reported: count })]);
				try {
					const seen = m.ws.renderWorkStatus(parts as never, reported(1), new Map(), true);
					m.ws.renderWorkStatus(parts as never, reported(2), seen, true);
					page.advance(1000);
					const hub = graph.all.find((node) => node.classes.includes("ws-hub"));
					strictEqual(hub?.classes.includes("ws-receive"), own, own ? "the hub flares" : "no flare over the flat Zig");
				} finally {
					m.ws.drawnFigures()?.setShown(false);
					m.ws.setHubPicture(false);
				}
			});
		}
	} },
	{ name: "F09 in both languages no text of a card passes its right edge, the heavy slot tag or the mini, the lines keep their distance, nothing is cut without an ellipsis, nothing is missing and the cards keep their places", async run(m) {
		const page = new FakePage();
		await onPage(page, () => {
			const day = new Date(Date.parse(AT) - 23 * 3600_000).toISOString();
			const model = { provider: "anthropic", id: "claude-opus-5-5", thinkingLevel: "high", at: AT };
			const extras = { model, currentModel: { ...model, id: "claude-sonnet-5", thinkingLevel: "low" }, childModels: [{ provider: "openai", id: "gpt-6.2-astra", count: 2 }] };
			const heavy = { holding: [{ kind: "mutation", command: null, startedAt: null }], waiting: [{ kind: "test", command: null, startedAt: null }] };
			const spaces = "Investigate why the speech recognition starts slowly after every update of the gateway";
			const path = "~/Developer/zigmini-gateway/web/workstatus-gl.js#dotsOf-raster-sampling";
			const korean = "확인함 카드의 글이 길 때 접고 펴는 단추 넣기와 작업 상태창 정리";
			const every = ([["running"], ["waiting"], ["waiting", { waitingFor: "children" }], ["waiting", { waitingFor: "instruction" }], ["waiting_input"], ["unresponsive"],
				["unresponsive", { stopped: true }], ["broken"], ["completed"], ["failed"], ["cancelled"], ["unknown"]] as const)
				.map(([state, extra], i) => work(`s${i}`, state, { ...extra, model }));
			const full = [
				work("a", "waiting", { title: spaces, waitingFor: "children", ...extras, heavy }),
				work("b", "waiting_input", { title: path, ...extras, heavy }),
				work("c", "unresponsive", { title: korean, stopped: true, ...extras, heavy }),
				work("d", "completed", { title: spaces, ...extras, heavy, updatedAt: day }),
				work("e", "cancelled", { title: path, ...extras, updatedAt: day }),
				null,
			];
			// Finished works that hold a tag, with one model line and with two, and the state text of a work that waits on another one.
			const finished = [work("f", "completed", { title: spaces, model, heavy, updatedAt: day }), work("g", "cancelled", { title: korean, model, heavy, updatedAt: day }), work("h", "completed", { title: korean, model, updatedAt: day }), work("i", "waiting", { title: path, waitingFor: "work", ...extras, heavy })];
			const onWork = { ko: "다른 작업 대기", en: "Waiting on work" };
			// Font sizes (web/style.css); a glyph is as wide as glyphWidth of web/workstatus.js counts it, in em.
			const fonts: Record<string, number> = { "ws-node-label": 12, "ws-node-state": 10, "ws-node-model": 9, "ws-node-when": 9.5, "ws-heavy-label": 8, "ws-pub-name": 13, "ws-pub-state": 10.5, "ws-empty-label": 10.5 };
			const measure = (text: FakeNode) => {
				const kind = text.classes.find((name) => name in fonts)!;
				const size = Number(/font-size:([\d.]+)px/.exec(text.getAttribute("style") ?? "")?.[1] ?? fonts[kind]);
				const natural = width(text.textContent, size, 0.58, 1), room = Number(text.getAttribute("textLength") ?? natural);
				ok(room >= 0.85 * natural, `"${text.textContent}" is squeezed from ${natural} to ${room}`);
				const w = Math.min(natural, room), x = Number(text.getAttribute("x")), y = Number(text.getAttribute("y"));
				const left = kind === "ws-heavy-label" || kind === "ws-empty-label" ? x - w / 2 : x;
				return { kind, text: text.textContent, size, y, left, right: left + w, top: y - 0.86 * size, bottom: y + 0.25 * size };
			};
			page.measure = (text) => measure(text).right - measure(text).left;
			const meets = (a: { left: number; right: number; top: number; bottom: number }, b: { left: number; right: number; top: number; bottom: number }) =>
				a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
			const squeezed = (s: string) => s.replace(/\s+/g, "");
			/** Whole, or a start of [whole] that ends with an ellipsis. */
			const shownOf = (shown: string, whole: string, what: string) => {
				if (shown.endsWith("…")) ok(squeezed(whole).startsWith(squeezed(shown.slice(0, -1))), `${what}: "${shown}" is not the start of "${whole}"`);
				else strictEqual(squeezed(shown), squeezed(whole), `${what} is cut without an ellipsis`);
			};
			const places = new Map<number, string>();
			for (const lang of ["ko", "en"] as const) {
				m.i18n.setLanguage(lang);
				for (const [b, slots] of [every.slice(0, 6), every.slice(6), full, [...finished, null, null]].entries()) {
					const graph = new FakeNode("div", page), tip = new FakeNode("div", page), region = new FakeNode("section", page);
					const parts = { graph, tip, region, caption: new FakeNode("span", page), more: new FakeNode("span", page), list: new FakeNode("ul", page),
						userName: "Supercalifragilistic nickname", onDismiss: () => {}, onOpen: () => {} };
					const view = viewOf(m, [session("running"), ...slots.filter((slot): slot is Item => slot !== null)], slots, 3);
					m.ws.renderWorkStatus(parts as never, view, new Map(), false);
					const layout = m.ws.graphLayout(view);
					const where = JSON.stringify(layout.slots.map(({ x, y, w, h }) => [x, y, w, h]));
					if (lang === "ko") places.set(b, where);
					else strictEqual(where, places.get(b), `board ${b}: the cards have the size and the place of the Korean screen`);
					const zig = { left: layout.hub.x - layout.hub.r * 1.25, right: layout.hub.x + layout.hub.r * 1.25, top: layout.hub.y - layout.hub.r * 1.25, bottom: layout.hub.y + layout.hub.r * 1.25 };
					for (const slot of layout.slots) ok(!meets({ left: slot.x, right: slot.x + slot.w, top: slot.y, bottom: slot.y + slot.h }, zig), `slot ${slot.index} lies over Zig`);
					for (const node of layout.nodes) {
						const what = `${lang} board ${b} card ${node.index} (${node.state})`;
						const card = graph.all.find((g) => g.classes.includes("ws-node") && g.getAttribute("data-slot") === String(node.index))!;
						const boxes = card.all.filter((text) => text.tag === "text").map(measure);
						const of = (kind: string) => boxes.filter((box) => box.kind === kind);
						ok(of("ws-node-state").length >= 1 && of("ws-node-model").length === (node.modelExtra ? 2 : 1) && of("ws-node-when").length >= 1, `${what}: a state, its model lines and its time`);
						strictEqual(card.all.filter((g) => g.classes.includes("ws-heavy")).length, node.heavy ? 1 : 0, `${what}: the heavy slot tag`);
						shownOf(of("ws-node-label").map((box) => box.text).join(" "), node.title, `${what} title`);
						shownOf(of("ws-node-state").map((box) => box.text).join(" "), node.stateLabel, `${what} state`);
						// Bug 931: the words of a work that waits on another one are the longest of a state, and they stand whole.
						if (b === 3 && node.state === "waiting") strictEqual(squeezed(of("ws-node-state").map((box) => box.text).join("")), squeezed(onWork[lang]), `${what} says what it waits for`);
						shownOf(of("ws-node-model")[0]!.text, node.modelText!, `${what} model`);
						if (node.modelExtra) shownOf(of("ws-node-model")[1]!.text, node.modelExtra, `${what} sub-model`);
						// The hint goes behind the time; a tag takes that room, so it stands in the line above, or is only spoken where a second model line stands there.
						const hint = m.i18n.t("workstatus.slot.clear.short");
						const times = !node.clearable ? [node.when] : !node.heavy ? [`${node.when} · ${hint}`] : node.modelExtra ? [node.when] : [hint, node.when];
						deepStrictEqual(of("ws-node-when").map((box) => box.text), times, `${what}: the time and the hint`);
						strictEqual(card.getAttribute("aria-label")!.includes(m.i18n.t("workstatus.slot.clear")), node.clearable, `${what}: the hint is spoken`);
						if (node.heavyMark) strictEqual(node.heavyMark.label, "mutation +1", `${what}: the tag's kind is whole`);
						const mini = { left: node.x + 5, right: node.x + 50, top: node.y + 12, bottom: node.y + 68 };
						for (const box of boxes) {
							const said = `${what} ${box.kind} "${box.text}" ${box.left.toFixed(1)}..${box.right.toFixed(1)} x ${box.top.toFixed(1)}..${box.bottom.toFixed(1)}`;
							ok(box.left >= node.x && box.right <= node.x + node.w && box.top >= node.y && box.bottom <= node.y + node.h, `${said} leaves the card ${node.x}..${node.x + node.w}`);
							ok(!meets(box, mini), `${said} lies over the mini`);
							if (node.heavyMark && box.kind !== "ws-heavy-label") ok(!meets(box, { left: node.heavyMark.x, right: node.heavyMark.x + node.heavyMark.w, top: node.heavyMark.y, bottom: node.heavyMark.y + node.heavyMark.h }), `${said} runs into the heavy slot tag`);
						}
						for (const [i, a] of boxes.entries()) for (const other of boxes.slice(i + 1)) {
							if (a.kind !== other.kind) ok(!meets(a, other), `${what}: "${a.text}" and "${other.text}" lie on each other`);
							else ok(Math.abs(other.y - a.y) >= a.size, `${what}: two lines of ${a.kind} are ${Math.abs(other.y - a.y)} apart`);
						}
						// The whole of it is in the tooltip.
						card.fire("pointerenter");
						strictEqual(tip.children[0]?.textContent, node.title, `${what}: the tooltip has the whole title`);
						const notes = tip.children.slice(1).map((line) => line.textContent);
						ok(notes.includes(m.i18n.t("workstatus.model.assigned", { model: m.ws.modelLine(node)! })), `${what}: and the whole model line`);
						if (!node.stateLine.full) ok(notes.includes(node.stateLabel), `${what}: and the whole state`);
						card.fire("pointerleave");
					}
					const inBox = (g: FakeNode | undefined, box: { x: number; y: number; w: number; h: number }, what: string) => {
						ok(g, `${what} is drawn`);
						for (const text of g.all.filter((node) => node.tag === "text").map(measure)) {
							ok(text.left >= box.x && text.right <= box.x + box.w && text.top >= box.y && text.bottom <= box.y + box.h, `${lang} ${what}: "${text.text}" leaves its box`);
						}
					};
					for (const slot of layout.slots.filter((one) => one.empty)) inBox(graph.all.find((g) => g.classes.includes("ws-slot-empty") && g.getAttribute("data-slot") === String(slot.index)), slot, `empty slot ${slot.index}`);
					inBox(graph.all.find((g) => g.classes.includes("ws-pub")), layout.publisher, "the user card");
					ok(parts.caption.textContent && parts.caption.title === parts.caption.textContent, `${lang}: the caption keeps its whole text where the page cuts it`);
					deepStrictEqual([parts.more.hidden, parts.more.textContent, parts.more.title], [false, m.i18n.t("workstatus.queued.badge", { count: 3 }), m.i18n.t("workstatus.queued.title", { count: 3 })], `${lang}: the waiting tag`);
				}
			}
			m.i18n.setLanguage("ko");
		});
	} },
	{ name: "F14 a line the page draws wider than its room is set closer and ends before the card's bracket or the tag, all measured before one changes; any other line is left alone", async run(m) {
		const page = new FakePage();
		await onPage(page, () => {
			const model = { provider: "anthropic", id: "claude-opus-5-5", thinkingLevel: "high", at: AT };
			const heavy = { holding: [{ kind: "mutation", command: null, startedAt: null }], waiting: [] };
			const slots = [work("w1", "completed", { model, heavy }), work("w2", "waiting", { model, currentModel: { ...model, id: "claude-sonnet-5" }, waitingFor: "children" })];
			const view = viewOf(m, [session("idle"), ...slots], slots);
			const draw = (measure: ((node: FakeNode) => number) | null) => {
				const graph = new FakeNode("div", page);
				page.measure = measure && ((node) => { ok(graph.all.every((other) => !other.hasAttribute("textLength")), "every line is measured before one changes"); return measure(node); });
				m.ws.renderWorkStatus({ graph, caption: new FakeNode("span", page), more: new FakeNode("span", page), list: new FakeNode("ul", page), onDismiss: () => {} } as never, view, new Map(), false);
				return m.ws.graphLayout(view).nodes.map((node) => ({ node, texts: graph.all.find((g) => g.classes.includes("ws-node") && g.getAttribute("data-slot") === String(node.index))!.children.filter((text) => text.tag === "text") }));
			};
			for (const { node, texts } of draw(() => 500)) for (const text of texts) {
				const what = `card ${node.index} "${text.textContent}"`, end = Number(text.getAttribute("x")) + Number(text.getAttribute("textLength"));
				strictEqual(text.getAttribute("lengthAdjust"), "spacingAndGlyphs", what);
				const onTag = node.heavyMark && Number(text.getAttribute("y")) > node.heavyMark.y;
				strictEqual(end, (onTag ? node.heavyMark!.x : node.x + node.w) - 4, `${what} ends 4 before the ${onTag ? "tag" : "card's edge"}`);
			}
			for (const measure of [() => 10, null]) for (const { texts } of draw(measure)) {
				ok(texts.length >= 4 && texts.every((text) => !text.hasAttribute("textLength") && !text.hasAttribute("lengthAdjust")), measure ? "a line that fits is left alone" : "a page that cannot measure changes nothing");
			}
		});
	} },
	{ name: "F10 nothing is drawn and no timer runs while the drawing is folded, the page is covered or the device asks for no motion", async run(m) {
		const page = new FakePage();
		await onPage(page, () => {
			const scene = figuresOn(m, page);
			const board = [work("w1", "running"), work("w2", "waiting_input")];
			scene.figures.setShown(false);
			scene.show("running", board);
			page.advance(1000);
			deepStrictEqual([page.frames, page.timers, page.waiting, scene.steps()], [0, 0, 0, 0], "folded: nothing asks for a picture");
			scene.figures.setShown(true);
			page.advance(1000);
			ok(scene.steps() >= 25 && scene.steps() <= 31, `shown: about 30 pictures a second while something moves, got ${scene.steps()}`);
			scene.figures.setShown(false);
			let steps = scene.steps();
			page.advance(1000);
			deepStrictEqual([page.waiting, scene.steps() - steps], [0, 0], "folded again: the frame it asked for is dropped");
			scene.figures.setShown(true);
			page.cover(true);
			steps = scene.steps();
			scene.show("running", board);
			page.advance(1000);
			deepStrictEqual([page.waiting, scene.steps() - steps], [0, 0], "covered: nothing");
			page.cover(false);
			page.advance(500);
			ok(scene.steps() > steps, "seen again: it goes on");
			// Still: one settled picture, and the same board again changes nothing.
			scene.show("running", board, { motion: false });
			const [frames, timers] = [page.frames, page.timers];
			steps = scene.steps();
			page.advance(1000);
			const changes = page.changes;
			scene.show("running", board, { motion: false });
			page.advance(1000);
			deepStrictEqual([page.frames - frames, page.timers - timers, page.waiting, scene.steps() - steps, page.changes - changes], [0, 0, 0, 0, 0], "still: no picture and no change");
		});
	} },
	{ name: "F11 while everyone only breathes and blinks, at most ten pictures a second, with a timer and no display frame between them", async run(m) {
		const page = new FakePage();
		await onPage(page, () => {
			const scene = figuresOn(m, page);
			scene.show("idle", [work("w1", "completed"), work("w2", "cancelled"), work("w3", "waiting"), work("w4", "broken")]);
			page.advance(3000);
			const [steps, frames, timers, q] = [scene.steps(), page.frames, page.timers, scene.figures.hub!.q];
			page.advance(5000);
			near(scene.figures.hub!.q - q, 5, 0.2, "a pose goes on with the clock, however few its pictures are");
			const pictures = scene.steps() - steps;
			ok(pictures >= 40 && pictures <= 51, `${pictures} pictures in 5 s`);
			ok(page.timers - timers >= pictures - 1, "a timer waits between two pictures");
			ok(page.frames - frames <= pictures + 1, `one display frame a picture, got ${page.frames - frames} for ${pictures}`);
			// Something that moves for real asks for the display again.
			scene.show("running", [work("w1", "running")]);
			const busy = scene.steps();
			page.advance(1000);
			ok(scene.steps() - busy >= 25, "Zig at work moves at the full pace");
			// Out of sight, nothing.
			page.see(false);
			const gone = scene.steps();
			page.advance(1000);
			deepStrictEqual([page.waiting, scene.steps() - gone], [0, 0], "a drawing scrolled away is not drawn");
			page.see(true);
			page.advance(200);
			ok(scene.steps() > gone, "in sight again, it goes on");
		});
	} },
	{ name: "F12 the picture of a pose gives dots in every part, each inside its own part around the hub and none in a dark gap of the face", run: (m) => {
		const body = [-0.6, -0.4, 0.6, 1] as const, gap = [-0.2, 0.2, 0.2, 0.5] as const, bolt = [-0.3, -1.6, 0.3, -1] as const, light = [0.8, -0.4, 1.2, 0] as const;
		const data = raster(m, [
			{ box: body, rgb: [0xa9, 0x9c, 0xff] }, { box: gap, rgb: [0x1e, 0x18, 0x38] }, { box: bolt, rgb: [0xff, 0xd0, 0x2e] }, { box: light, rgb: [255, 255, 255] },
		]);
		const parts = m.gl.dotsOf(data, m.zig.poseOf("wait", 9, { calm: true }));
		strictEqual(parts.length, 3, "body, bolt and lights");
		parts.forEach((dots, kind) => ok(dots.length > (kind === 2 ? 20 : 100), `part ${kind} has its dots, got ${dots.length}`));
		// A dot may stand a little off the grid, never farther than one gap of the grid.
		const margin = 0.05;
		for (const [dots, box, name] of [[parts[0], body, "body"], [parts[1], bolt, "bolt"], [parts[2], light, "light"]] as const) {
			for (const dot of dots) {
				ok(dot.every(Number.isFinite), `a ${name} dot is a place: ${dot}`);
				ok(inside(dot, box, margin), `a ${name} dot at ${dot[0] / DOT_UNIT}, ${dot[1] / DOT_UNIT} is outside its part`);
				ok(dot[2] > 0, "and has a size");
			}
		}
		// The bolt has a dot every 1.6 units and the lights one every 1.2, each up to a fifth of that beside its place: a strict grid looks woven.
		for (const [dots, every, name] of [[parts[1], 1.6, "bolt"], [parts[2], 1.2, "light"]] as const) {
			const off = Math.max(...dots.map(([x]) => Math.abs(x - Math.round(x / every * 2) * every / 2))) / every;
			ok(off > 0.1 && off < 0.21, `the ${name} dots stand up to ${off} of their distance beside their places`);
		}
		for (const dot of parts.flat()) ok(!inside(dot, gap, -margin), `a dot at ${dot[0] / DOT_UNIT}, ${dot[1] / DOT_UNIT} fills the dark gap`);
		deepStrictEqual(m.gl.dotsOf(raster(m, []), m.zig.poseOf("wait", 9, { calm: true })).map((dots) => dots.length), [0, 0, 0], "an empty picture has no dot");
	} },
	{ name: "F13 every pose packs into exactly 2,773 places, a full, a sparse and an empty part alike, and each part keeps the same places in every pose", run: (m) => {
		strictEqual(m.gl.DOT_LIMIT, 2773);
		const row = (count: number, x: number): [number, number, number][] => Array.from({ length: count }, (_, i) => [x + (i % 10), i % 7, 1.5]);
		const pose = { ...m.zig.poseOf("work", 9, { calm: true }), bx: 5, by: 0 };
		const kindOf = (x: number) => (x < 50 ? "body" : x < 150 ? "bolt" : x < 250 ? "light" : "none");
		const ranges = (parts: [number, number, number][][]) => {
			const { at, size } = m.gl.packed(parts, pose);
			strictEqual(at.length, 2 * m.gl.DOT_LIMIT, "two numbers a place");
			strictEqual(size.length, m.gl.DOT_LIMIT, "one size a place");
			ok([...at, ...size].every(Number.isFinite), "every place and size is a number");
			const kinds = Array.from({ length: m.gl.DOT_LIMIT }, (_, i) => kindOf(at[i * 2]!));
			return kinds.flatMap((kind, i) => (i === 0 || kinds[i - 1] !== kind ? [[kind, i] as const] : []));
		};
		// A part with fewer dots than places repeats them; one with none stands where the bolt is.
		const full = ranges([row(3000, 0), row(5, 100), []]);
		const other = ranges([row(80, 0), row(400, 100), row(74, 200)]);
		deepStrictEqual(full.map(([kind]) => kind), ["body", "bolt", "none"], "each part in one run of places");
		deepStrictEqual(other.map(([kind]) => kind), ["body", "bolt", "light"]);
		deepStrictEqual(full.map(([, from]) => from), other.map(([, from]) => from), "the same places for each part in both poses");
		const empty = m.gl.packed([[], [], []], pose);
		ok([...empty.at].every((value, i) => value === (i % 2 === 0 ? 5 * DOT_UNIT : 0)), "a pose with no dot at all keeps every place at the bolt");
	} },
	{ name: "F15 the big dots of the face keep clear of its dark lines, and only around the mouth do small ones go up to them", run: (m) => {
		const eye = [-0.5, 0, -0.3, 0.15] as const, slit = [-0.1, 0.3, 0.1, 0.34] as const, dark = [0x1e, 0x18, 0x38] as const, pose = m.zig.poseOf("wait", 9, { calm: true });
		const [dots] = m.gl.dotsOf(raster(m, [{ box: [-0.6, -0.4, 0.6, 1], rgb: [0xa9, 0x9c, 0xff] }, { box: eye, rgb: dark }, { box: slit, rgb: dark }]), pose);
		/** How far a dot beside one of the four edges of a box is from it, in drawing units; null for a dot that faces a corner. */
		const beside = ([x, y]: readonly number[], [left, top, right, bottom]: readonly [number, number, number, number]) => {
			const out = [Math.max(left - x! / DOT_UNIT, x! / DOT_UNIT - right), Math.max(top - y! / DOT_UNIT, y! / DOT_UNIT - bottom)] as const;
			return Math.min(...out) > 0 ? null : Math.max(...out) * DOT_UNIT;
		};
		// The mouth of this pose: 0.182 to both sides of the middle, from 0.22 to 0.472 down.
		const atMouth = (dot: readonly number[]) => inside(dot, [-0.182, 0.22, 0.182, 0.472]);
		const small = dots.filter((dot) => dot[2] < 1.5), big = dots.filter((dot) => dot[2] >= 1.5);
		ok(small.length > 50 && big.length > 500, `${small.length} small and ${big.length} big dots`);
		ok(small.every(atMouth) && !big.some(atMouth), "small dots stand around the mouth and nowhere else");
		// A big dot looks around itself at a distance of 1 in steps of 30 degrees. Beside a corner only the look aslant meets the line, cos 30 away,
		// and a pixel of the picture is 0.18 wide: so no big dot comes nearer than 0.68.
		const near = 0.68;
		for (const dot of big) for (const line of [eye, slit]) { const gap = beside(dot, line); ok(gap === null || gap > near, `a big dot is ${gap} from a dark line`); }
		ok(small.some((dot) => { const gap = beside(dot, slit); return gap !== null && gap < near; }), "the small ones go up to the mouth");
	} },
	{ name: "F16 the places of a part go along one curve, so a dot has its neighbours beside it and comes to the same place in the next pose", run: (m) => {
		const pose = m.zig.poseOf("wait", 9, { calm: true });
		const grid = (step: number, from: number) => Array.from({ length: 1600 }, (_, i): [number, number, number] => [from + (i % 40) * step, from + Math.floor(i / 40) * step, 1]);
		const placed = (step: number, from: number) => [...m.gl.packed([grid(step, from), [], []], pose).at.slice(0, 2 * 2359)];
		const one = placed(10, -200), other = placed(20, 300);
		deepStrictEqual(other, one.map((value) => (value + 200) * 2 + 300), "the same place in a pose twice as big somewhere else");
		let way = 0;
		for (let i = 2; i < one.length; i += 2) way += Math.hypot(one[i]! - one[i - 2]!, one[i + 1]! - one[i - 1]!);
		ok(way / 2358 < 15, `the next place is ${way / 2358} away on a grid of 10`);
	} },
	{ name: "F17 a bolt for a new card leaves at Zig; a mini has eyes and no mouth, and takes the pose of its card whenever that changes", async run(m) {
		const page = new FakePage();
		await onPage(page, () => {
			const scene = figuresOn(m, page);
			scene.show("idle", []);
			const { anchor, target } = scene.show("idle", [work("w1", "running")], { fresh: ["w1"] }).nodes[0]!;
			let first: number | null = null;
			page.advance(2000, () => { first ??= Number(/translate\(([-\d.]+) /.exec(scene.bolts()[0]?.getAttribute("transform") ?? "")?.[1] ?? Number.NaN) || null; });
			ok(first !== null && Math.abs(first - anchor.x) < Math.abs(first - target.x), `the bolt starts at ${first}, between Zig at ${anchor.x} and the card at ${target.x}`);
			const dark = (node: FakeNode) => node.all.filter((part) => part.getAttribute("stroke") === m.zig.C.night).length;
			deepStrictEqual([dark(scene.seat(0)), dark(scene.layer.children.find((node) => node.classes.includes("ws-zig"))!)], [2, 3], "the lines of two eyes, and Zig's mouth");
			// The rings around the dot of the exclamation mark, 0.045 wide, are drawn in the pose that calls and in no other.
			const calls = (on: typeof scene) => on.seat(0).all.some((node) => node.getAttribute("stroke-width") === "0.045");
			const there = figuresOn(m, page);
			there.show("idle", [work("w1", "running")]);
			for (const [on, mini] of [[scene, "caught its bolt"], [there, "was there from the first list"]] as const) {
				strictEqual(calls(on), false);
				on.show("idle", [work("w1", "waiting_input")]);
				page.advance(500);
				strictEqual(calls(on), true, `a mini that ${mini} calls once its work asks`);
			}
		});
	} },
	{ name: "F18 a new pose of Zig starts from its beginning while things move and is the still picture at once where nothing does; another way to show Zig changes neither", async run(m) {
		const page = new FakePage();
		await onPage(page, () => {
			const scene = figuresOn(m, page), { figures } = scene, told: [string, number][] = [];
			figures.onPose = (state: string) => void told.push([state, figures.hub!.q]);
			scene.show("idle", []);
			page.advance(500);
			scene.show("running", []);
			deepStrictEqual(told.at(-1), ["work", 0]);
			for (const shape of ["dots", "none", "flat"] as const) {
				page.advance(300);
				const { q } = figures.hub!;
				figures.setHub(shape);
				strictEqual(figures.hub!.q, q, `${shape}: the pose goes on`);
			}
			scene.show("idle", [work("w1", "broken")], { motion: false });
			const [state, q] = told.at(-1)!;
			ok(state === "hurt" && q > 5, `${state} is told ${q} s into the pose`);
			const zig = scene.layer.children.find((node) => node.classes.includes("ws-zig"))!;
			const picture = () => zig.all.map((part) => ["d", "transform", "opacity", "fill", "cx", "cy", "ry"].map((name) => part.getAttribute(name)));
			const still = picture();
			for (const shape of ["dots", "none", "flat"] as const) { figures.setHub(shape); deepStrictEqual(picture(), still, `${shape}: Zig has its still picture already`); }
		});
		for (const shape of ["dots", "flat"] as const) await onPage(new FakePage(), () => {
			const scene = figuresOn(m, new FakePage());
			scene.figures.setHub(shape);
			scene.show("idle", []);
			strictEqual(scene.layer.children.find((node) => node.classes.includes("ws-zig"))!.hasAttribute("hidden"), shape === "dots", `${shape} was chosen before the first list`);
		});
	} },
	{ name: "F19 on a low-spec page Zig asleep over a board without works is its still picture and asks for no frame and no timer; a work, an answer of main or other effects wake it, and the standard page breathes on", async run(m) {
		const page = new FakePage();
		await onPage(page, () => {
			// A part that cannot be seen keeps the place of an earlier pose.
			const picture = (on: FakeNode) => on.children.find((node) => node.classes.includes("ws-zig"))!.all.map((part) => (part.getAttribute("opacity") === "0" ? "unseen" : ["d", "transform", "opacity", "fill", "cx", "cy", "ry"].map((name) => part.getAttribute(name))));
			const model = figuresOn(m, new FakePage());
			model.show("idle", [], { motion: false });
			page.lite = true;
			const scene = figuresOn(m, page);
			const stands = (what: string) => {
				page.advance(3000);
				const [frames, timers, steps, changes] = [page.frames, page.timers, scene.steps(), page.changes];
				page.advance(60_000);
				deepStrictEqual([page.waiting, page.frames - frames, page.timers - timers, scene.steps() - steps, page.changes - changes], [0, 0, 0, 0, 0], `${what}: nothing is asked for or drawn`);
				deepStrictEqual(picture(scene.layer), picture(model.layer), `${what}: Zig asleep is its still picture`);
			};
			const moves = (what: string, atLeast: number) => { const steps = scene.steps(); page.advance(3000); ok(scene.steps() - steps >= atLeast, `${what}: ${scene.steps() - steps} pictures in 3 s`); };
			scene.show("running", []);
			moves("main answers", 75);
			scene.show("idle", []);
			page.advance(1000);
			ok(scene.steps() > 100 && page.waiting > 0, "Zig falls asleep before it stands");
			stands("main is done");
			// The page draws the same board again every half minute.
			const changes = page.changes;
			scene.show("idle", []);
			page.advance(1000);
			deepStrictEqual([page.waiting, page.changes - changes], [0, 0], "the same board again draws nothing new");
			scene.show("idle", [work("w1", "running")]);
			page.advance(FRAME_MS + 1);
			near(scene.figures.hub!.q, 1 / 30, 0.001, "the first picture of a new pose is its first one, however long Zig stood");
			moves("a work runs", 75);
			scene.show("idle", [work("w1", "completed")]);
			page.advance(3000);
			moves("a finished work is on the board", 24);
			scene.show("idle", []);
			stands("the board is empty again");
			page.look(false);
			moves("the standard page", 24);
			page.look(true);
			stands("low-spec again");
		});
		// The page's own clock reads the mark of web/look.js and hears when it changes.
		const real = new FakePage();
		await onPage(real, () => {
			const layer = new FakeNode("g", real), figures = m.fig.createFigures(layer as unknown as SVGGElement);
			const view = viewOf(m, [session("idle")], []);
			figures.setHub("none");
			figures.update({ view, layout: m.ws.graphLayout(view), links: new Map(), fresh: new Set(), returned: [], lost: false, motion: true } as never);
			real.look(true);
			real.advance(FRAME_MS * 2);
			strictEqual(real.waiting, 0, "the marked page stands");
			real.look(false);
			strictEqual(real.waiting, 1, "the change of the mark wakes the clock");
		});
	} },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	fig: await import(join(root, "web/workstatus-zig.js")),
	ws: await import(join(root, "web/workstatus.js")),
	i18n: await import(join(root, "web/i18n.js")),
	gl: await import(join(root, "web/workstatus-gl.js")),
	zig: await import(join(root, "web/zig.js")),
});
