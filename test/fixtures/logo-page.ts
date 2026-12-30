// A page for the logo outside a browser (work 129dc19a): elements that keep what is written on them, and a window whose clock, frames,
// colours and pictures the test moves by hand.

/** An animation as far as the clock of the water looks at it: when it started (ms on the page's timeline), whether it ends, and when it runs. */
export interface Moving { startTime: number | null; readonly ready: Promise<unknown>; readonly effect: { getComputedTiming(): { iterations: number } } }

export class El {
	readonly attrs = new Map<string, string>();
	readonly props = new Map<string, string>();
	readonly classes = new Set<string>();
	readonly dataset: Record<string, string> = {};
	children: El[] = [];
	parentNode: El | null = null;
	innerHTML = "";
	/** What moves in the element, and what hears that something in it begins to move. */
	moving: Moving[] = [];
	begins: ((event: { target: unknown }) => void) | null = null;
	readonly style: Record<string, unknown> = { setProperty: (name: string, value: string) => { this.props.set(name, value); } };
	readonly classList = {
		add: (name: string) => { this.classes.add(name); }, remove: (name: string) => { this.classes.delete(name); },
		toggle: (name: string, on: boolean) => { if (on) this.classes.add(name); else this.classes.delete(name); },
	};
	constructor(readonly tag: string, readonly ownerDocument: LogoPage["doc"] | null, private readonly wrote: () => void = () => {}) {}
	set className(value: string) { for (const name of value.split(" ")) this.classes.add(name); }
	getAttribute(name: string) { return this.attrs.get(name) ?? null; }
	hasAttribute(name: string) { return this.attrs.has(name); }
	setAttribute(name: string, value: unknown) { this.attrs.set(name, String(value)); if (name === "class") this.className = String(value); this.wrote(); }
	append(...nodes: El[]) { for (const node of nodes) { node.remove(); node.parentNode = this; this.children.push(node); } }
	replaceChildren(...nodes: El[]) { for (const child of [...this.children]) child.remove(); this.append(...nodes); }
	remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((child) => child !== this); this.parentNode = null; }
	getBoundingClientRect() { return { left: 0, top: 0, width: 138, height: 50 }; }
	addEventListener(_type: string, run: (event: { target: unknown }) => void) { this.begins = run; }
	getAnimations({ subtree = false } = {}): Moving[] { return subtree ? [this, ...this.all()].flatMap((node) => node.moving) : this.moving; }
	all(): El[] { return this.children.flatMap((child) => [child, ...child.all()]); }
	named(name: string): El[] { return this.all().filter((node) => node.classes.has(name)); }
	tagged(tag: string): El[] { return this.all().filter((node) => node.tag === tag); }
}

type Run = (at: number) => void;
export class LogoPage {
	/** ms on the page's timeline, and the wall clock. A computer that sleeps moves the wall clock alone. */
	at = 0;
	private wall: number;
	/** How often something was written on an element. */
	writes = 0;
	readonly frames = new Map<number, Run>();
	readonly timers = new Map<number, { readonly due: number; readonly run: () => void }>();
	readonly heard = new Map<string, Set<() => void>>();
	private ids = 0;
	private marked: { run: () => void; filter: readonly string[] } = { run: () => {}, filter: [] };
	private sight: (entries: { isIntersecting: boolean }[]) => void = () => {};
	private readonly queries = new Map<string, { matches: boolean; readonly changed: (() => void)[] }>();
	/** This browser cannot draw the pictures. */
	broken = false;
	readonly doc = {
		hidden: false,
		documentElement: null as unknown as El,
		createElement: (tag: string) => this.element(tag),
		addEventListener: (type: string, run: () => void) => { this.heard.set(type, (this.heard.get(type) ?? new Set()).add(run)); },
		removeEventListener: (type: string, run: () => void) => { this.heard.get(type)?.delete(run); },
	};
	readonly win;
	readonly brand: El;

	constructor({ date = new Date(2026, 11, 23, 12), marks = [], dark = false, reduced = false }: { date?: Date; marks?: readonly string[]; dark?: boolean; reduced?: boolean } = {}) {
		this.wall = +date;
		this.doc.documentElement = this.element("html");
		for (const mark of marks) this.doc.documentElement.attrs.set(mark, "");
		this.query("(prefers-color-scheme: dark)").matches = dark;
		this.query("(prefers-reduced-motion: reduce)").matches = reduced;
		this.brand = this.element("header");
		const page = this;
		this.win = {
			document: this.doc, performance: { now: () => this.at },
			matchMedia: (query: string) => { const known = this.query(query); return { get matches() { return known.matches; }, addEventListener: (_type: string, run: () => void) => { known.changed.push(run); } }; },
			requestAnimationFrame: (run: Run) => { this.frames.set(++this.ids, run); return this.ids; }, cancelAnimationFrame: (id: number) => { this.frames.delete(id); },
			setTimeout: (run: () => void, ms: number) => { this.timers.set(++this.ids, { due: this.at + Math.max(0, ms), run }); return this.ids; }, clearTimeout: (id: number) => { this.timers.delete(id); },
			Image: class { src = ""; decode() { return page.broken || !this.src.startsWith("data:image/svg+xml,") ? Promise.reject(new Error("no pictures")) : Promise.resolve(); } },
			MutationObserver: class {
				constructor(private readonly run: () => void) {}
				observe(_root: unknown, { attributes, attributeFilter }: { attributes?: boolean; attributeFilter: readonly string[] }) { page.marked = { run: this.run, filter: attributes ? attributeFilter : [] }; }
			},
			IntersectionObserver: class { constructor(run: LogoPage["sight"]) { page.sight = run; } observe() {} },
		};
	}
	element(tag: string) { return new El(tag, this.doc, () => { this.writes += 1; }); }
	private query(name: string) {
		const known = this.queries.get(name) ?? { matches: false, changed: [] };
		this.queries.set(name, known);
		return known;
	}
	get date() { return new Date(this.wall); }
	set date(value: Date) { this.wall = +value; }
	get art() { return this.brand.named("logo")[0]!; }
	/** The marks of the root element, as web/look.js sets them. */
	async mark(marks: Readonly<Record<string, string | null>>) {
		const root = this.doc.documentElement;
		for (const [name, value] of Object.entries(marks)) {
			if (value === null) root.attrs.delete(name); else root.attrs.set(name, value);
			if (name === "data-theme") { if (value === null) delete root.dataset.theme; else root.dataset.theme = value; }
		}
		if (Object.keys(marks).some((name) => this.marked.filter.includes(name))) this.marked.run();
		await this.settled();
	}
	async device(query: "color-scheme: dark" | "reduced-motion: reduce", matches: boolean) {
		const known = this.query(`(prefers-${query})`);
		known.matches = matches;
		for (const run of known.changed) run();
		await this.settled();
	}
	cover(hidden: boolean) { this.doc.hidden = hidden; for (const run of [...this.heard.get("visibilitychange") ?? []]) run(); }
	see(isIntersecting: boolean) { this.sight([{ isIntersecting }]); }
	/** Lets the page run for `ms`, with a frame every 60th of a second. The answer: how many of the frames wrote something. */
	pass(ms: number, hertz = 60) {
		const end = this.at + ms;
		let drawn = 0;
		while (this.at < end) {
			const next = Math.min(end, this.at + 1000 / hertz);
			this.wall += next - this.at;
			this.at = next;
			for (const [id, { due, run }] of [...this.timers]) if (due <= this.at) { this.timers.delete(id); run(); }
			const before = this.writes, now = [...this.frames];
			this.frames.clear();
			for (const [, run] of now) run(this.at);
			if (this.writes > before) drawn += 1;
		}
		return drawn;
	}
	/** Lets every promise that waits for nothing outside the page run to its end: a loaded file and a decoded picture take a few turns. */
	async settled() { for (let i = 0; i < 8; i++) await new Promise<void>((done) => { setImmediate(done); }); }
}

/** Runs `run` with a document that web/zig.js can draw its figures in and with blinks that always come after the same time, and takes both away again. */
export async function withDrawing(page: LogoPage, run: () => Promise<void> | void): Promise<void> {
	const had = Object.getOwnPropertyDescriptor(globalThis, "document"), random = Math.random;
	Math.random = () => 0.5;
	Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: { createElementNS: (_: string, tag: string) => page.element(tag) } });
	try { await run(); } finally {
		Math.random = random;
		if (had) Object.defineProperty(globalThis, "document", had);
		else delete (globalThis as { document?: unknown }).document;
	}
}
