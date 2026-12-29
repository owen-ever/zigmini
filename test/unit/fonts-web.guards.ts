import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as WebModule from "../../web/fonts.js";
import type { Dictionary } from "../../web/i18n.js";
import type * as I18nModule from "../../web/i18n.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeNode } from "./agent-tool-web.guards.ts";

// Mutation guard tests for the user's font on the web (web/fonts.js, work 2818469f): how an answer is read, which font may load
// before the app is up, when the cache names a font, which faces the page adds and takes away, what --font-ui is, the requests
// of a change, the checks before an upload, the two steps of a delete, the default font of a new browser and what the section
// shows. They take the modules as a parameter so the mutation run can execute them against a mutated copy. Expected sentences
// are read from the dictionary, never written out here.

export interface Modules {
	readonly web: typeof WebModule;
	readonly i18n: typeof I18nModule;
	/** The dictionary of web/i18n/fonts.js. */
	readonly strings: Dictionary;
}

export const load = async (_src: string, root: string): Promise<Modules> => ({
	web: await import(join(root, "web/fonts.js")),
	i18n: await import(join(root, "web/i18n.js")),
	strings: (await import(join(root, "web/i18n/fonts.js"))).default as Dictionary,
});

const PATH = "/api/settings/fonts";
const GET = `GET ${PATH}`;
const PUT = `PUT ${PATH}`;
const POST = `POST ${PATH}`;
const A = "a".repeat(32);
const B = "b".repeat(32);
const C = "c".repeat(32);
/** The address of the default font's style sheet, as web/index.html links it. */
const SHEET = "/vendor/pretendard-1.3.9/pretendardvariable.css";
/** The gateway's limits (src/fonts.ts); the unit test holds them equal. */
export const LIMITS = { maxBytes: 20 * 1024 * 1024, maxFonts: 10 };
const PARAMS = { size: 20, count: 10 };
/** The refusals of the contract with their HTTP status. */
export const REFUSALS: readonly (readonly [string, number])[] = [
	["bad_selection", 400], ["font_not_found", 404], ["font_empty", 400], ["forbidden", 403], ["font_limit", 409], ["font_too_large", 413],
	["font_content_type", 415], ["font_type", 415], ["method_not_allowed", 405],
];

const font = (id: unknown, name: unknown, weights: unknown = null) => ({ id, name, format: "ttf", size: 1000, weights });
const NANUM = font(A, "Nanum Gothic");
const LOBSTER = font(B, "Lobster");
const NOTO = font(C, "Noto Sans KR", [100, 900]);
const state = (selected: string | null, ...fonts: unknown[]) => ({ selected, fonts, limits: LIMITS });
/** A cache entry as the page writes it. */
const kept = (id: string, weights: readonly [number, number] | null = null) => JSON.stringify({ id, weights });

interface Answer { readonly status: number; readonly body: unknown }
const answer = (body: unknown, status = 200): Answer => ({ status, body });
const refuse = (error: string, status: number): Answer => ({ status, body: { error } });

/**
 * The fonts over a scripted gateway and a recorded page: each `METHOD path` has a queue of answers, the last one repeats, and a
 * path without a queue fails like a lost connection. A face of a gateway font loads when the guard says so. `browser.font` is
 * the cache entry of an earlier visit; `browser.defaultFont` says that the browser has the default font's file, else the link of
 * its style sheet is off, as the script of web/index.html leaves it.
 */
function rig(m: Modules, script: Record<string, Answer[]>, browser: { readonly font?: string; readonly defaultFont?: boolean } = {}) {
	const calls: { readonly method: string; readonly path: string; readonly init: WebModule.FontRequest }[] = [];
	const gates = new Map<string, Promise<void>>();
	const made: Face[] = [];
	const live = new Set<WebModule.LoadableFace>();
	const properties = new Map<string, string>();
	const saved = new Map<string, string>();
	if (browser.font !== undefined) saved.set(m.web.FONT_CACHE_KEY, browser.font);
	if (browser.defaultFont) saved.set(m.web.FONT_DEFAULT_KEY, SHEET);
	const box = { openable: true };
	const listeners = new Map<string, () => void>();
	const sheet = {
		disabled: !browser.defaultFont,
		sheet: null as object | null,
		getAttribute: (name: string) => (name === "href" ? SHEET : null),
		addEventListener: (type: string, listener: () => void) => void listeners.set(type, listener),
	};
	const defaultLoads: string[] = [];
	const defaultFont = Promise.withResolvers<readonly unknown[]>();
	class Face {
		readonly gate = Promise.withResolvers<void>();
		constructor(readonly family: string, readonly source: string | ArrayBuffer, readonly descriptors?: { readonly display: string; readonly weight: string }) {
			made.push(this);
		}
		load(): Promise<void> {
			// A face of file bytes is the check before an upload: it opens at once or not at all.
			if (typeof this.source !== "string") return box.openable ? Promise.resolve() : Promise.reject(new Error("not a font"));
			return this.gate.promise;
		}
	}
	const fonts = m.web.createFonts({
		fetch: async (path, init) => {
			const key = `${init.method ?? "GET"} ${path}`;
			calls.push({ method: init.method ?? "GET", path, init });
			// No guard sends this many requests: a page that reads in a loop fails here at once.
			if (calls.length > 50) throw new Error("request loop");
			const gate = gates.get(key);
			gates.delete(key);
			await gate;
			const queue = script[key];
			if (queue === undefined) throw new TypeError(`connection lost: ${key}`);
			const next = queue.length > 1 ? queue.shift()! : queue[0]!;
			return next.body === undefined ? new Response("no json", { status: next.status }) : Response.json(next.body, { status: next.status });
		},
		storage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => void saved.set(key, value), removeItem: (key) => void saved.delete(key) },
		FontFace: Face,
		faces: {
			add: (face) => live.add(face), delete: (face) => live.delete(face),
			load: (spec) => {
				defaultLoads.push(spec);
				return defaultFont.promise;
			},
		},
		root: { style: { setProperty: (name, value) => void properties.set(name, value), removeProperty: (name) => properties.delete(name) } },
		sheet,
	});
	return {
		fonts, calls, made, saved, script, box, sheet, defaultLoads, defaultFont,
		/** --font-ui on the root element, or null when the style sheet's own value counts. */
		ui: () => properties.get("--font-ui") ?? null,
		/** The families in document.fonts. */
		live: () => made.filter((face) => live.has(face)).map((face) => face.family),
		/** The cache entry of the font in use, or null. */
		cache: () => saved.get(m.web.FONT_CACHE_KEY) ?? null,
		sent: () => calls.map(({ method, path }) => `${method} ${path}`),
		/** The events of the style sheet's link that the page waits for. */
		waitsFor: () => [...listeners.keys()].sort(),
		/** The browser has read the style sheet ("load") or could not ("error"). */
		sheetSays: (type: "load" | "error") => listeners.get(type)?.(),
		/** Keeps the answer of the next `METHOD path` request back until the returned function is called. */
		hold: (key: string): (() => void) => {
			const gate = Promise.withResolvers<void>();
			gates.set(key, gate.promise);
			return gate.resolve;
		},
	};
}

type Rig = ReturnType<typeof rig>;

/** A rig whose first answer is here and whose app is up, in a browser that has the default font: the page shows the font in use of `first`. */
async function started(m: Modules, first: unknown, script: Record<string, Answer[]> = {}): Promise<Rig> {
	const r = rig(m, { [GET]: [answer(first)], ...script }, { defaultFont: true });
	await r.fonts.start();
	await r.fonts.appReady();
	return r;
}

/** The face's file is here, and the page has heard of it. */
async function loads(face: Rig["made"][number]): Promise<void> {
	face.gate.resolve();
	await face.gate.promise;
}

/** The face's file does not load, and the page has heard of it. */
async function fails(face: Rig["made"][number]): Promise<void> {
	face.gate.reject(new Error("no font"));
	await face.gate.promise.catch(() => {});
}

/** Lets the page go on after an answer that is already here. No timer: only what is ready runs. */
async function turns(): Promise<void> {
	for (let turn = 0; turn < 8; turn++) await Promise.resolve();
}

const file = (size: number, bytes: ArrayBuffer = new Uint8Array([0, 1, 0, 0]).buffer): WebModule.FontFile => ({ size, arrayBuffer: async () => bytes });

/** The nodes of the section, bound to the fonts. */
function section(m: Modules, fonts: WebModule.Fonts) {
	const document = new FakeDocument();
	const node = (tag: string) => {
		const el = document.createElement(tag);
		document.body.append(el);
		return el;
	};
	const dialogs = { opened: 0 };
	const els = {
		document, choice: node("select"), sample: Object.assign(node("p"), { style: { fontFamily: "" } }), use: node("button"), upload: node("button"),
		remove: node("button"), file: Object.assign(node("input"), { files: [] as WebModule.FontFile[], click: () => { dialogs.opened += 1; } }),
		confirm: node("div"), confirmText: node("p"), confirmYes: node("button"), keep: node("button"), status: node("p"), note: node("p"),
	};
	m.web.mountFontSettings(fonts, els);
	return { ...els, dialogs };
}

/** A press or a change by the user; the handler's work is awaited. */
const fire = (node: FakeNode, handler: "onclick" | "onchange" = "onclick") =>
	node[handler]?.call(node, { type: handler.slice(2), target: node, defaultPrevented: false, preventDefault() {} });
const options = (choice: FakeNode) => choice.children.map((option) => [option.tagName, option.value, option.textContent]);
const inUse = (m: Modules, name: string) => `${name} \u00b7 ${m.i18n.t("fonts.inUse")}`;
const english = (m: Modules) => void m.i18n.setLanguage("en", null);
const NOTHING = { text: "", error: false };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-family-the-file-address-and-the-font-stack-carry-the-id", run: (m) => {
		strictEqual(m.web.FONTS_PATH, PATH);
		strictEqual(m.web.fontFamily(A), `zgw-font-${A}`);
		strictEqual(m.web.fontUrl(A), `${PATH}/${A}`);
		strictEqual(m.web.fontStack(A), `"zgw-font-${A}", var(--font-default)`);
	} },
	{ name: "the-weight-is-the-axis-inside-1-to-1000-or-normal", run: (m) => {
		strictEqual(m.web.fontWeight(null), "normal");
		strictEqual(m.web.fontWeight([100, 900]), "100 900");
		strictEqual(m.web.fontWeight([1, 1000]), "1 1000");
		strictEqual(m.web.fontWeight([0, 1001]), "1 1000");
		strictEqual(m.web.fontWeight([-50, 2000]), "1 1000");
		strictEqual(m.web.fontWeight([2, 999]), "2 999");
	} },
	{ name: "an-answer-is-read-as-the-state-with-what-the-page-uses", run: (m) => {
		deepStrictEqual(m.web.fontState(state(null)), { selected: null, fonts: [], limits: LIMITS });
		deepStrictEqual(m.web.fontState({ ...state(C, NANUM, NOTO), added: A }),
			{ selected: C, fonts: [{ id: A, name: "Nanum Gothic", weights: null }, { id: C, name: "Noto Sans KR", weights: [100, 900] }], limits: LIMITS });
		deepStrictEqual(m.web.fontState({ fonts: [NANUM], limits: LIMITS }), { selected: null, fonts: [{ id: A, name: "Nanum Gothic", weights: null }], limits: LIMITS });
		// An axis that is not two numbers reads as a font with one weight.
		for (const weights of ["100 900", [100], [100, "900"], [100, 900, 950], [100, Number.POSITIVE_INFINITY], [null, 900]]) {
			deepStrictEqual(m.web.fontState(state(null, font(A, "X", weights)))?.fonts, [{ id: A, name: "X", weights: null }], JSON.stringify(weights));
		}
		deepStrictEqual(m.web.fontState(state(null, font(A, "X", [300, 700])))?.fonts[0]?.weights, [300, 700]);
	} },
	{ name: "a-broken-answer-is-no-state", run: (m) => {
		const broken: unknown[] = [
			null, undefined, "fonts", [], {}, { error: "forbidden" }, { ...state(null), fonts: "none" }, state(null, null), state(null, "font"),
			state(null, font("xyz", "X")), state(null, font(A.toUpperCase(), "X")), state(null, font(`${A}0`, "X")), state(null, font([A], "X")),
			state(null, font(undefined, "X")), state(null, { id: A }), state(null, font(A, 7)), state(B, NANUM), state(A), { selected: null, fonts: [] },
			{ ...state(null), limits: { maxBytes: "20", maxFonts: 10 } }, { ...state(null), limits: { maxBytes: 20 } }, { ...state(null), limits: { maxFonts: 10 } },
			{ ...state(null, NANUM, null), limits: {} },
		];
		for (const body of broken) strictEqual(m.web.fontState(body), null, JSON.stringify(body));
	} },
	{ name: "the-cache-entry-holds-the-id-and-the-weights-and-a-broken-one-reads-as-none", run: (m) => {
		const saved = new Map<string, string>();
		const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value), removeItem: (key: string) => void saved.delete(key) };
		strictEqual(m.web.readFontCache(storage), null);
		m.web.writeFontCache(storage, { id: C, weights: [100, 900] });
		deepStrictEqual([...saved], [[m.web.FONT_CACHE_KEY, kept(C, [100, 900])]]);
		deepStrictEqual(m.web.readFontCache(storage), { id: C, weights: [100, 900] });
		m.web.writeFontCache(storage, { id: A, weights: null, name: "Nanum Gothic" } as WebModule.FaceInfo);
		strictEqual(saved.get(m.web.FONT_CACHE_KEY), kept(A));
		deepStrictEqual(m.web.readFontCache(storage), { id: A, weights: null });
		for (const text of ["{", "null", "\"text\"", "[]", JSON.stringify({ id: "nope" }), JSON.stringify({ weights: [1, 2] })]) {
			saved.set(m.web.FONT_CACHE_KEY, text);
			strictEqual(m.web.readFontCache(storage), null, text);
		}
		m.web.writeFontCache(storage, null);
		strictEqual(saved.size, 0);
	} },
	{ name: "the-font-of-the-cache-is-back-at-once-and-another-font-waits-for-the-app", run: async (m) => {
		english(m);
		const r = rig(m, { [GET]: [answer(state(A, NANUM, NOTO))] }, { font: kept(C, [100, 900]), defaultFont: true });
		const release = r.hold(GET);
		const reading = r.fonts.start();
		strictEqual(r.ui(), m.web.fontStack(C));
		deepStrictEqual(r.made.map(({ family, source, descriptors }) => ({ family, source, descriptors })),
			[{ family: `zgw-font-${C}`, source: `url("${PATH}/${C}")`, descriptors: { display: "swap", weight: "100 900" } }]);
		deepStrictEqual(r.live(), [`zgw-font-${C}`]);
		deepStrictEqual(r.calls, [{ method: "GET", path: PATH, init: { cache: "no-store" } }]);
		const before = r.fonts.view();
		deepStrictEqual([before.ready, before.status, before.note, before.canUse, before.canDelete], [false, NOTHING, "", false, false]);
		deepStrictEqual(before.options, [{ id: null, label: m.i18n.t("fonts.default") }]);
		release();
		await reading;
		// The gateway uses another font. This browser does not have its file, so it waits, and the old one is not in use.
		deepStrictEqual([r.ui(), r.live(), r.made.length, r.cache(), r.fonts.view().ready], [null, [], 1, null, true]);
		await r.fonts.appReady();
		deepStrictEqual([r.ui(), r.live(), r.made.length], [m.web.fontStack(A), [`zgw-font-${A}`], 2]);
		deepStrictEqual(r.made[1]?.descriptors, { display: "swap", weight: "normal" });
	} },
	{ name: "the-font-of-the-cache-stays-while-it-loads-when-the-gateway-uses-it", run: async (m) => {
		const r = rig(m, { [GET]: [answer(state(C, NANUM, NOTO))] }, { font: kept(C), defaultFont: true });
		await r.fonts.start();
		deepStrictEqual([r.ui(), r.live(), r.made.length, r.cache()], [m.web.fontStack(C), [`zgw-font-${C}`], 1, kept(C, [100, 900])]);
		await r.fonts.appReady();
		await loads(r.made[0]!);
		deepStrictEqual([r.ui(), r.made.length, r.cache()], [m.web.fontStack(C), 1, kept(C, [100, 900])]);
	} },
	{ name: "the-cache-names-a-font-only-after-its-file-is-here", run: async (m) => {
		const r = await started(m, state(A, NANUM, LOBSTER));
		deepStrictEqual([r.ui(), r.cache()], [m.web.fontStack(A), null]);
		await loads(r.made[0]!);
		strictEqual(r.cache(), kept(A));
		// Another font in use is not in the cache while its file is on its way, and the old one is not either.
		r.fonts.updated(state(B, NANUM, LOBSTER));
		strictEqual(r.cache(), null);
		await loads(r.made[1]!);
		strictEqual(r.cache(), kept(B));
		// The file of a sample changes nothing.
		r.fonts.choose(A);
		await loads(r.made[2]!);
		strictEqual(r.cache(), kept(B));
		// A font whose file came with its sample is in the cache as soon as it is in use.
		r.fonts.updated(state(A, NANUM, LOBSTER));
		strictEqual(r.cache(), kept(A));
		r.fonts.updated(state(null, NANUM, LOBSTER));
		strictEqual(r.cache(), null);
	} },
	{ name: "a-file-that-fails-leaves-no-cache-entry-and-the-cache-forgets-its-font-when-that-one-fails", run: async (m) => {
		const r = await started(m, state(A, NANUM));
		await fails(r.made[0]!);
		deepStrictEqual([r.cache(), r.ui(), r.live()], [null, null, []]);
		const old = rig(m, { [GET]: [answer(state(C, NOTO))] }, { font: kept(C, [100, 900]), defaultFont: true });
		await old.fonts.start();
		strictEqual(old.cache(), kept(C, [100, 900]));
		await fails(old.made[0]!);
		deepStrictEqual([old.cache(), old.ui(), old.live()], [null, null, []]);
	} },
	{ name: "a-first-answer-that-fails-keeps-the-font-of-the-cache-and-the-section-says-so", run: async (m) => {
		english(m);
		const r = rig(m, {}, { font: kept(C), defaultFont: true });
		await r.fonts.start();
		deepStrictEqual([r.ui(), r.live(), r.cache()], [m.web.fontStack(C), [`zgw-font-${C}`], kept(C)]);
		const view = r.fonts.view();
		deepStrictEqual([view.ready, view.status, view.note], [false, { text: m.i18n.t("fonts.error.read"), error: true }, ""]);
		// The next read, after a reconnect, brings the state and the sentence goes.
		r.script[GET] = [answer(state(null, NANUM))];
		await r.fonts.read();
		deepStrictEqual([r.ui(), r.live(), r.cache(), r.fonts.view().status], [null, [], null, NOTHING]);
	} },
	{ name: "the-default-font-in-use-adds-no-face-and-sets-nothing", run: async (m) => {
		const r = await started(m, state(null, NANUM));
		deepStrictEqual([r.ui(), r.made.length, r.cache()], [null, 0, null]);
	} },
	{ name: "a-new-font-in-use-takes-the-face-of-the-old-one-away", run: async (m) => {
		const r = await started(m, state(A, NANUM, LOBSTER));
		deepStrictEqual([r.ui(), r.live()], [m.web.fontStack(A), [`zgw-font-${A}`]]);
		r.fonts.updated(state(B, NANUM, LOBSTER));
		deepStrictEqual([r.ui(), r.live()], [m.web.fontStack(B), [`zgw-font-${B}`]]);
		// An event that is no state changes nothing.
		r.fonts.updated({ selected: null });
		r.fonts.updated(null);
		deepStrictEqual([r.ui(), r.live()], [m.web.fontStack(B), [`zgw-font-${B}`]]);
		r.fonts.updated(state(null, NANUM, LOBSTER));
		deepStrictEqual([r.ui(), r.live(), r.made.length], [null, [], 2]);
	} },
	{ name: "a-font-in-use-that-does-not-load-gives-way-to-the-default-and-the-section-says-so", run: async (m) => {
		english(m);
		const r = await started(m, state(A, NANUM, LOBSTER));
		await fails(r.made[0]!);
		deepStrictEqual([r.ui(), r.live()], [null, []]);
		deepStrictEqual(r.fonts.view().status, { text: m.i18n.t("fonts.error.in_use"), error: true });
		// The gateway still uses it, and nothing the user does here tries the file again.
		strictEqual(r.fonts.view().options[1]?.label, inUse(m, "Nanum Gothic"));
		r.fonts.choose(null);
		r.fonts.choose(A);
		deepStrictEqual([r.made.length, r.ui(), r.fonts.view().status.text], [1, null, m.i18n.t("fonts.error.in_use")]);
		// A read after a reconnect does.
		await r.fonts.read();
		deepStrictEqual([r.made.length, r.ui(), r.live(), r.fonts.view().status], [2, m.web.fontStack(A), [`zgw-font-${A}`], NOTHING]);
	} },
	{ name: "a-failure-of-a-face-that-was-taken-away-does-not-count", run: async (m) => {
		const r = await started(m, state(null, NANUM));
		r.fonts.choose(A);
		r.fonts.choose(null);
		await fails(r.made[0]!);
		r.fonts.choose(A);
		deepStrictEqual([r.made.length, r.live(), r.fonts.view().status], [2, [`zgw-font-${A}`], NOTHING]);
	} },
	{ name: "choosing-an-entry-loads-its-sample-only-then-and-leaves-the-font-of-the-page", run: async (m) => {
		const r = await started(m, state(B, NANUM, LOBSTER, NOTO));
		deepStrictEqual([r.live(), r.fonts.view().chosen, r.fonts.view().sample], [[`zgw-font-${B}`], B, m.web.fontStack(B)]);
		r.fonts.choose(C);
		deepStrictEqual([r.live(), r.ui(), r.fonts.view().chosen, r.fonts.view().sample], [[`zgw-font-${B}`, `zgw-font-${C}`], m.web.fontStack(B), C, m.web.fontStack(C)]);
		deepStrictEqual(r.made[1]?.descriptors, { display: "swap", weight: "100 900" });
		r.fonts.choose(A);
		deepStrictEqual([r.live(), r.ui()], [[`zgw-font-${B}`, `zgw-font-${A}`], m.web.fontStack(B)]);
		r.fonts.choose(null);
		deepStrictEqual([r.live(), r.ui(), r.fonts.view().chosen, r.fonts.view().sample], [[`zgw-font-${B}`], m.web.fontStack(B), null, "var(--font-default)"]);
		r.fonts.choose(B);
		deepStrictEqual([r.made.length, r.sent()], [3, [GET]]);
	} },
	{ name: "a-sample-that-does-not-load-says-so-and-the-font-of-the-page-stays", run: async (m) => {
		english(m);
		const r = await started(m, state(B, NANUM, LOBSTER));
		r.fonts.choose(A);
		await fails(r.made[1]!);
		deepStrictEqual([r.ui(), r.live()], [m.web.fontStack(B), [`zgw-font-${B}`]]);
		deepStrictEqual(r.fonts.view().status, { text: m.i18n.t("fonts.error.sample"), error: true });
		r.fonts.choose(null);
		deepStrictEqual(r.fonts.view().status, NOTHING);
	} },
	{ name: "the-list-marks-the-font-in-use-and-the-buttons-follow-the-shown-entry", run: async (m) => {
		const r = await started(m, state(null, NANUM, LOBSTER));
		try {
			for (const lang of ["en", "ko"] as const) {
				m.i18n.setLanguage(lang, null);
				const view = r.fonts.view();
				deepStrictEqual(view.options, [{ id: null, label: inUse(m, m.strings[lang]["fonts.default"]!) }, { id: A, label: "Nanum Gothic" }, { id: B, label: "Lobster" }]);
				strictEqual(view.note, m.i18n.t("fonts.note", PARAMS));
				ok(view.note.includes("20") && view.note.includes("10") && !view.note.includes("{"), view.note);
			}
		} finally {
			english(m);
		}
		const first = r.fonts.view();
		deepStrictEqual([first.ready, first.busy, first.chosen, first.canUse, first.canDelete, first.confirm], [true, false, null, false, false, null]);
		r.fonts.choose(A);
		deepStrictEqual([r.fonts.view().chosen, r.fonts.view().canUse, r.fonts.view().canDelete], [A, true, true]);
		r.fonts.updated(state(A, NANUM, LOBSTER));
		const used = r.fonts.view();
		deepStrictEqual(used.options, [{ id: null, label: m.i18n.t("fonts.default") }, { id: A, label: inUse(m, "Nanum Gothic") }, { id: B, label: "Lobster" }]);
		deepStrictEqual([used.canUse, used.canDelete], [false, true]);
		r.fonts.choose(null);
		deepStrictEqual([r.fonts.view().canUse, r.fonts.view().canDelete], [true, false]);
	} },
	{ name: "use-this-font-sends-the-shown-entry-and-says-what-is-in-use", run: async (m) => {
		english(m);
		const r = await started(m, state(null, NANUM), { [PUT]: [answer(state(A, NANUM)), answer(state(null, NANUM))] });
		r.fonts.choose(A);
		const release = r.hold(PUT);
		const using = r.fonts.use();
		deepStrictEqual([r.fonts.view().busy, r.fonts.view().canUse, r.ui()], [true, false, null]);
		release();
		await using;
		deepStrictEqual(r.calls[1], { method: "PUT", path: PATH, init: { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ selected: A }) } });
		deepStrictEqual([r.ui(), r.live(), r.made.length, r.cache()], [m.web.fontStack(A), [`zgw-font-${A}`], 1, null]);
		const view = r.fonts.view();
		deepStrictEqual([view.busy, view.canUse, view.status], [false, false, { text: m.i18n.t("fonts.status.applied", { name: "Nanum Gothic" }), error: false }]);
		await loads(r.made[0]!);
		strictEqual(r.cache(), kept(A));
		r.fonts.choose(null);
		strictEqual(r.fonts.view().status.text, "");
		await r.fonts.use();
		strictEqual(r.calls[2]?.init.body, JSON.stringify({ selected: null }));
		deepStrictEqual([r.ui(), r.live(), r.cache(), r.sent()], [null, [], null, [GET, PUT, PUT]]);
		strictEqual(r.fonts.view().status.text, m.i18n.t("fonts.status.applied", { name: m.i18n.t("fonts.default") }));
	} },
	{ name: "an-upload-is-checked-here-then-sent-as-the-file-bytes-and-the-new-font-is-only-shown", run: async (m) => {
		english(m);
		const r = await started(m, state(null, NANUM), { [POST]: [answer({ ...state(null, NANUM, LOBSTER), added: B }, 201), answer({ ...state(null, NANUM, LOBSTER), added: B })] });
		const bytes = new Uint8Array([0, 1, 0, 0, 7]).buffer;
		const said: string[] = [];
		r.fonts.onChange(() => {
			const { text } = r.fonts.view().status;
			if (said.at(-1) !== text) said.push(text);
		});
		const uploading = r.fonts.upload(file(LIMITS.maxBytes, bytes));
		deepStrictEqual([r.fonts.view().busy, r.fonts.view().status], [true, { text: m.i18n.t("fonts.status.checking"), error: false }]);
		await uploading;
		deepStrictEqual(said, [m.i18n.t("fonts.status.checking"), m.i18n.t("fonts.status.uploading"), m.i18n.t("fonts.status.added", { name: "Lobster" })]);
		deepStrictEqual(r.calls[1], { method: "POST", path: PATH, init: { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes } });
		strictEqual(r.calls[1]?.init.body, bytes);
		// The face of the check never joins the document; the one of the sample does.
		deepStrictEqual(r.made.map(({ family, source }) => [family, source === bytes]), [["zgw-font-check", true], [`zgw-font-${B}`, false]]);
		const view = r.fonts.view();
		deepStrictEqual([r.live(), r.ui(), r.cache(), view.chosen, view.sample, view.canUse, view.busy], [[`zgw-font-${B}`], null, null, B, m.web.fontStack(B), true, false]);
		deepStrictEqual(view.options.map(({ label }) => label), [inUse(m, m.i18n.t("fonts.default")), "Nanum Gothic", "Lobster"]);
		// The same content again is no new font, and the page says so.
		r.fonts.choose(null);
		await r.fonts.upload(file(5, bytes));
		deepStrictEqual([r.fonts.view().chosen, r.fonts.view().status], [B, { text: m.i18n.t("fonts.status.exists", { name: "Lobster" }), error: false }]);
		deepStrictEqual(r.sent(), [GET, POST, POST]);
	} },
	{ name: "a-file-that-is-empty-too-large-or-not-a-font-here-is-never-sent", run: async (m) => {
		english(m);
		const r = await started(m, state(A, NANUM));
		const unread = { size: 0, arrayBuffer: () => Promise.reject(new Error("read")) };
		await r.fonts.upload(unread);
		deepStrictEqual(r.fonts.view().status, { text: m.i18n.t("fonts.error.font_empty"), error: true });
		await r.fonts.upload(file(LIMITS.maxBytes + 1));
		deepStrictEqual(r.fonts.view().status, { text: m.i18n.t("fonts.error.font_too_large", PARAMS), error: true });
		strictEqual(r.made.length, 1);
		r.box.openable = false;
		await r.fonts.upload(file(1));
		deepStrictEqual([r.fonts.view().status, r.fonts.view().busy], [{ text: m.i18n.t("fonts.error.font_type"), error: true }, false]);
		r.box.openable = true;
		await r.fonts.upload({ ...unread, size: 9 });
		deepStrictEqual([r.fonts.view().status, r.fonts.view().busy], [{ text: m.i18n.t("fonts.error.font_type"), error: true }, false]);
		deepStrictEqual([r.sent(), r.ui(), r.live()], [[GET], m.web.fontStack(A), [`zgw-font-${A}`]]);
	} },
	{ name: "delete-asks-once-more-and-only-then-deletes", run: async (m) => {
		english(m);
		const r = await started(m, state(A, NANUM, LOBSTER), { [`DELETE ${PATH}/${A}`]: [answer(state(null, LOBSTER))] });
		await loads(r.made[0]!);
		r.fonts.askDelete();
		deepStrictEqual([r.fonts.view().confirm, r.sent()], [m.i18n.t("fonts.delete.ask", { name: "Nanum Gothic" }), [GET]]);
		r.fonts.keep();
		deepStrictEqual([r.fonts.view().confirm, r.sent()], [null, [GET]]);
		r.fonts.askDelete();
		const release = r.hold(`DELETE ${PATH}/${A}`);
		const removing = r.fonts.remove();
		deepStrictEqual([r.fonts.view().confirm, r.fonts.view().busy], [null, true]);
		release();
		await removing;
		deepStrictEqual(r.calls[1], { method: "DELETE", path: `${PATH}/${A}`, init: { method: "DELETE" } });
		const view = r.fonts.view();
		deepStrictEqual([r.ui(), r.live(), r.cache(), view.chosen, view.canDelete, view.busy], [null, [], null, null, false, false]);
		deepStrictEqual(view.status, { text: m.i18n.t("fonts.status.deleted", { name: "Nanum Gothic" }), error: false });
		deepStrictEqual(r.sent(), [GET, `DELETE ${PATH}/${A}`]);
	} },
	{ name: "the-question-keeps-its-font-when-the-font-in-use-changes-and-goes-with-the-font", run: async (m) => {
		english(m);
		const r = await started(m, state(A, NANUM, LOBSTER));
		r.fonts.askDelete();
		r.fonts.updated(state(B, NANUM, LOBSTER));
		deepStrictEqual([r.fonts.view().chosen, r.fonts.view().confirm], [A, m.i18n.t("fonts.delete.ask", { name: "Nanum Gothic" })]);
		r.fonts.updated(state(B, LOBSTER));
		deepStrictEqual([r.fonts.view().chosen, r.fonts.view().confirm], [B, null]);
		// Another entry or another change closes an open question too.
		r.fonts.askDelete();
		r.fonts.choose(null);
		strictEqual(r.fonts.view().confirm, null);
		r.fonts.choose(B);
		r.fonts.askDelete();
		await r.fonts.upload(file(0));
		strictEqual(r.fonts.view().confirm, m.i18n.t("fonts.delete.ask", { name: "Lobster" }));
		await r.fonts.use();
		strictEqual(r.fonts.view().confirm, null);
	} },
	{ name: "the-list-follows-the-font-in-use-until-the-user-chooses", run: async (m) => {
		const r = await started(m, state(null, NANUM, LOBSTER));
		r.fonts.updated(state(A, NANUM, LOBSTER));
		strictEqual(r.fonts.view().chosen, A);
		r.fonts.choose(null);
		r.fonts.updated(state(B, NANUM, LOBSTER));
		strictEqual(r.fonts.view().chosen, null);
		r.fonts.choose(A);
		r.fonts.updated(state(null, NANUM, LOBSTER));
		deepStrictEqual([r.fonts.view().chosen, r.live()], [A, [`zgw-font-${A}`]]);
		r.fonts.updated(state(B, LOBSTER));
		deepStrictEqual([r.fonts.view().chosen, r.live()], [B, [`zgw-font-${B}`]]);
	} },
	{ name: "each-refusal-of-the-contract-has-its-own-sentence-in-both-languages", run: async (m) => {
		try {
			for (const lang of ["en", "ko"] as const) {
				const sentences = REFUSALS.map(([code]) => m.strings[lang][`fonts.error.${code}`]);
				ok(sentences.every(Boolean), lang);
				strictEqual(new Set(sentences).size, REFUSALS.length, lang);
			}
			for (const [code, status] of REFUSALS) {
				const r = await started(m, state(null, NANUM), { [PUT]: [refuse(code, status)] });
				r.fonts.choose(A);
				await r.fonts.use();
				for (const lang of ["en", "ko"] as const) {
					m.i18n.setLanguage(lang, null);
					deepStrictEqual(r.fonts.view().status, { text: m.i18n.t(`fonts.error.${code}`, PARAMS), error: true }, code);
					ok(!r.fonts.view().status.text.includes("{"), code);
				}
				// A font that is gone means an old list: only then the list is read again.
				deepStrictEqual(r.sent(), code === "font_not_found" ? [GET, PUT, GET] : [GET, PUT], code);
				deepStrictEqual([r.ui(), r.fonts.view().ready, r.fonts.view().busy, r.fonts.view().canUse], [null, true, false, true], code);
			}
		} finally {
			english(m);
		}
	} },
	{ name: "no-answer-and-a-refusal-without-a-sentence-are-told-apart", run: async (m) => {
		english(m);
		const told = async (reply: Answer | null) => {
			const r = await started(m, state(null, NANUM), reply === null ? {} : { [PUT]: [reply] });
			r.fonts.choose(A);
			await r.fonts.use();
			deepStrictEqual([r.fonts.view().status.error, r.fonts.view().ready, r.sent()], [true, true, [GET, PUT]]);
			return r.fonts.view().status.text;
		};
		strictEqual(await told(null), m.i18n.t("fonts.error.offline"));
		strictEqual(await told(refuse("brand_new", 418)), m.i18n.t("fonts.error.other", { error: "brand_new" }));
		strictEqual(await told({ status: 500, body: undefined }), m.i18n.t("fonts.error.other", { error: "500" }));
		strictEqual(await told(answer({ ok: true })), m.i18n.t("fonts.error.other", { error: "200" }));
		strictEqual(await told(answer({ error: 7 }, 400)), m.i18n.t("fonts.error.other", { error: "400" }));
	} },
	{ name: "an-answer-that-a-newer-state-overtook-is-dropped", run: async (m) => {
		const r = await started(m, state(null, NANUM), { [PUT]: [answer(state(null, NANUM))] });
		const releaseRead = r.hold(GET);
		const reading = r.fonts.read();
		r.fonts.updated(state(A, NANUM));
		releaseRead();
		await reading;
		strictEqual(r.ui(), m.web.fontStack(A));
		r.fonts.choose(null);
		const releaseUse = r.hold(PUT);
		const using = r.fonts.use();
		r.fonts.updated(state(A, NANUM, LOBSTER));
		releaseUse();
		await using;
		deepStrictEqual([r.ui(), r.fonts.view().options.length, r.fonts.view().busy], [m.web.fontStack(A), 3, false]);
	} },
	{ name: "the-new-font-is-shown-also-when-the-event-came-before-the-answer", run: async (m) => {
		english(m);
		const r = await started(m, state(null, NANUM), { [POST]: [answer({ ...state(null, NANUM, LOBSTER), added: B }, 201)] });
		const release = r.hold(POST);
		const uploading = r.fonts.upload(file(4));
		// The answer waits until the page has asked for it, so the event below is the newer state.
		for (let turn = 0; turn < 100 && r.calls.length < 2; turn++) await Promise.resolve();
		strictEqual(r.calls.length, 2);
		r.fonts.updated(state(null, NANUM, LOBSTER));
		release();
		await uploading;
		deepStrictEqual([r.fonts.view().chosen, r.live(), r.fonts.view().status.text], [B, [`zgw-font-${B}`], m.i18n.t("fonts.status.added", { name: "Lobster" })]);
		// A font that is gone again when the answer comes is not shown, and nothing is said about it.
		const gone = await started(m, state(null, NANUM), { [POST]: [answer({ ...state(null, NANUM), added: B }, 201)] });
		await gone.fonts.upload(file(4));
		deepStrictEqual([gone.fonts.view().chosen, gone.fonts.view().status, gone.live()], [null, NOTHING, []]);
	} },
	{ name: "another-font-in-use-clears-what-the-status-line-said-and-the-echo-of-an-own-change-keeps-it", run: async (m) => {
		english(m);
		const r = await started(m, state(null, NANUM), { [POST]: [answer({ ...state(null, NANUM, LOBSTER), added: B }, 201)] });
		await r.fonts.upload(file(4));
		const added = m.i18n.t("fonts.status.added", { name: "Lobster" });
		strictEqual(r.fonts.view().status.text, added);
		// The event of the upload itself comes after its answer here. It brings nothing new, so the line stays.
		r.fonts.updated(state(null, NANUM, LOBSTER));
		strictEqual(r.fonts.view().status.text, added);
		// Then the new font is put in use elsewhere: "not in use yet" would be wrong now.
		r.fonts.updated(state(B, NANUM, LOBSTER));
		deepStrictEqual([r.fonts.view().status, r.fonts.view().options[2]?.label], [NOTHING, inUse(m, "Lobster")]);
	} },
	{ name: "a-new-browser-gets-the-default-font-after-the-app-and-then-counts-as-having-it", run: async (m) => {
		const r = rig(m, { [GET]: [answer(state(null))] });
		await r.fonts.start();
		deepStrictEqual([r.sheet.disabled, r.defaultLoads, r.waitsFor(), r.saved.has(m.web.FONT_DEFAULT_KEY)], [true, [], [], false]);
		const ready = r.fonts.appReady();
		// The link is on again, and the font is asked for only when the browser has read the sheet.
		await turns();
		deepStrictEqual([r.sheet.disabled, r.defaultLoads, r.waitsFor()], [false, [], ["error", "load"]]);
		r.sheetSays("load");
		await turns();
		deepStrictEqual([r.defaultLoads, r.saved.has(m.web.FONT_DEFAULT_KEY)], [['16px "Pretendard Variable"'], false]);
		r.defaultFont.resolve([{}]);
		await ready;
		strictEqual(r.saved.get(m.web.FONT_DEFAULT_KEY), SHEET);
	} },
	{ name: "a-browser-that-kept-the-sheet-waits-for-no-event-and-one-that-has-the-font-is-left-alone", run: async (m) => {
		const r = rig(m, { [GET]: [answer(state(null))] });
		r.sheet.sheet = {};
		await r.fonts.start();
		const ready = r.fonts.appReady();
		await turns();
		deepStrictEqual([r.sheet.disabled, r.defaultLoads.length, r.waitsFor()], [false, 1, []]);
		r.defaultFont.resolve([{}]);
		await ready;
		strictEqual(r.saved.get(m.web.FONT_DEFAULT_KEY), SHEET);
		const has = rig(m, { [GET]: [answer(state(null))] }, { defaultFont: true });
		await has.fonts.start();
		void has.fonts.appReady();
		await turns();
		deepStrictEqual([has.sheet.disabled, has.defaultLoads, has.waitsFor()], [false, [], []]);
	} },
	{ name: "a-default-font-that-does-not-load-is-not-counted-so-the-next-visit-asks-again", run: async (m) => {
		for (const outcome of ["the font file fails", "no face of that family", "the sheet fails"] as const) {
			const r = rig(m, { [GET]: [answer(state(null))] });
			await r.fonts.start();
			const ready = r.fonts.appReady();
			await turns();
			r.sheetSays(outcome === "the sheet fails" ? "error" : "load");
			await turns();
			if (outcome === "the font file fails") r.defaultFont.reject(new Error("no file"));
			else r.defaultFont.resolve([]);
			await ready;
			deepStrictEqual([r.sheet.disabled, r.defaultLoads.length, r.saved.has(m.web.FONT_DEFAULT_KEY)], [false, 1, false], outcome);
		}
	} },
	{ name: "the-section-draws-the-list-as-text-and-follows-the-state", run: async (m) => {
		english(m);
		const waiting = rig(m, {});
		const empty = section(m, waiting.fonts);
		deepStrictEqual(options(empty.choice), [["option", "", m.i18n.t("fonts.default")]]);
		deepStrictEqual([empty.choice.disabled, empty.use.disabled, empty.upload.disabled, empty.remove.hidden, empty.confirm.hidden, empty.note.hidden, empty.note.textContent],
			[true, true, true, true, true, true, ""]);
		const r = await started(m, state(null, font(A, "<b>Bold</b> & Co"), LOBSTER));
		const els = section(m, r.fonts);
		deepStrictEqual(options(els.choice), [["option", "", inUse(m, m.i18n.t("fonts.default"))], ["option", A, "<b>Bold</b> & Co"], ["option", B, "Lobster"]]);
		strictEqual(els.choice.querySelectorAll("b").length, 0);
		deepStrictEqual([els.choice.value, els.choice.disabled, els.sample.style.fontFamily, els.use.disabled, els.upload.disabled, els.remove.hidden, els.remove.disabled],
			["", false, "var(--font-default)", true, false, true, false]);
		deepStrictEqual([els.confirm.hidden, els.confirmText.textContent, els.status.textContent, els.status.classList.contains("error"), els.note.hidden, els.note.textContent],
			[true, "", "", false, false, m.i18n.t("fonts.note", PARAMS)]);
		els.choice.value = B;
		await fire(els.choice, "onchange");
		deepStrictEqual([els.choice.value, els.sample.style.fontFamily, els.use.disabled, els.remove.hidden, r.ui()], [B, m.web.fontStack(B), false, false, null]);
		els.choice.value = "";
		await fire(els.choice, "onchange");
		deepStrictEqual([r.fonts.view().chosen, els.sample.style.fontFamily, els.remove.hidden], [null, "var(--font-default)", true]);
	} },
	{ name: "the-section-is-off-during-a-change-and-shows-a-refusal-as-an-error", run: async (m) => {
		english(m);
		const r = await started(m, state(null, NANUM), { [PUT]: [refuse("font_not_found", 404), answer(state(A, NANUM))] });
		const els = section(m, r.fonts);
		els.choice.value = A;
		await fire(els.choice, "onchange");
		const release = r.hold(PUT);
		const using = fire(els.use);
		deepStrictEqual([els.choice.disabled, els.use.disabled, els.upload.disabled, els.remove.disabled], [true, true, true, true]);
		release();
		await using;
		deepStrictEqual([els.choice.disabled, els.use.disabled, els.upload.disabled, els.remove.disabled], [false, false, false, false]);
		deepStrictEqual([els.status.textContent, els.status.classList.contains("error")], [m.i18n.t("fonts.error.font_not_found"), true]);
		await fire(els.use);
		deepStrictEqual([els.status.textContent, els.status.classList.contains("error"), els.use.disabled], [m.i18n.t("fonts.status.applied", { name: "Nanum Gothic" }), false, true]);
		try {
			m.i18n.setLanguage("ko", null);
			deepStrictEqual([els.status.textContent, els.note.textContent], [m.i18n.t("fonts.status.applied", { name: "Nanum Gothic" }), m.i18n.t("fonts.note", PARAMS)]);
			deepStrictEqual(options(els.choice).map(([, , label]) => label), [m.strings.ko["fonts.default"], inUse(m, "Nanum Gothic")]);
		} finally {
			english(m);
		}
	} },
	{ name: "the-upload-button-opens-the-file-dialog-and-a-chosen-file-is-uploaded-once", run: async (m) => {
		const r = await started(m, state(null, NANUM), { [POST]: [answer({ ...state(null, NANUM, LOBSTER), added: B }, 201)] });
		const els = section(m, r.fonts);
		await fire(els.upload);
		deepStrictEqual([els.dialogs.opened, r.sent()], [1, [GET]]);
		// The dialog was closed without a file.
		els.file.value = "kept";
		await fire(els.file, "onchange");
		deepStrictEqual([r.sent(), els.file.value], [[GET], ""]);
		els.file.files = [file(4)];
		els.file.value = "Lobster-Regular.ttf";
		await fire(els.file, "onchange");
		deepStrictEqual([r.sent(), els.file.value, els.choice.value, els.sample.style.fontFamily, els.use.disabled, els.remove.hidden], [[GET, POST], "", B, m.web.fontStack(B), false, false]);
	} },
	{ name: "the-question-of-the-section-takes-the-focus-to-keep-and-hands-it-back", run: async (m) => {
		english(m);
		const path = `DELETE ${PATH}/${A}`;
		const r = await started(m, state(null, NANUM), { [path]: [refuse("forbidden", 403), answer(state(null))] });
		const els = section(m, r.fonts);
		els.choice.value = A;
		await fire(els.choice, "onchange");
		await fire(els.remove);
		deepStrictEqual([els.confirm.hidden, els.confirmText.textContent, els.keep.focused, r.sent()], [false, m.i18n.t("fonts.delete.ask", { name: "Nanum Gothic" }), true, [GET]]);
		await fire(els.keep);
		deepStrictEqual([els.confirm.hidden, els.confirmText.textContent, els.remove.focused, r.sent()], [true, "", true, [GET]]);
		// A refused delete leaves the font, so Delete is still there for the focus.
		els.remove.blur();
		await fire(els.remove);
		await fire(els.confirmYes);
		deepStrictEqual([els.confirm.hidden, els.remove.hidden, els.remove.focused, els.choice.focused, els.status.textContent], [true, false, true, false, m.i18n.t("fonts.error.forbidden")]);
		await fire(els.remove);
		await fire(els.confirmYes);
		deepStrictEqual([els.confirm.hidden, els.remove.hidden, els.choice.focused, els.status.textContent, r.sent()],
			[true, true, true, m.i18n.t("fonts.status.deleted", { name: "Nanum Gothic" }), [GET, path, path]]);
		deepStrictEqual(options(els.choice), [["option", "", inUse(m, m.i18n.t("fonts.default"))]]);
	} },
	{ name: "the-page-has-one-set-of-fonts-for-the-first-paint-and-the-settings", run: async (m) => {
		const properties = new Map<string, string>();
		const made: string[] = [];
		const link = { disabled: false, sheet: {}, getAttribute: () => SHEET, addEventListener: () => {} };
		const page: Record<string, unknown> = {
			fetch: async () => Response.json(state(A, NANUM)),
			localStorage: { getItem: (key: string) => (key === m.web.FONT_CACHE_KEY ? kept(A) : SHEET), setItem: () => {}, removeItem: () => {} },
			FontFace: class {
				constructor(family: string) { made.push(family); }
				load() { return Promise.resolve(); }
			},
			document: {
				fonts: { add() {}, delete() {}, load: async () => [] },
				documentElement: { style: { setProperty: (name: string, value: string) => void properties.set(name, value), removeProperty: (name: string) => properties.delete(name) } },
				getElementById: (id: string) => (id === "font-default-gate" ? { previousElementSibling: link } : null),
			},
		};
		const world = globalThis as Record<string, unknown>;
		const before = Object.keys(page).map((key) => [key, Object.getOwnPropertyDescriptor(world, key)] as const);
		Object.assign(world, page);
		try {
			const fonts = m.web.pageFonts();
			strictEqual(m.web.pageFonts(), fonts);
			await fonts.start();
			await fonts.appReady();
			deepStrictEqual([made, properties.get("--font-ui"), fonts.view().ready, link.disabled], [[`zgw-font-${A}`], m.web.fontStack(A), true, false]);
		} finally {
			for (const [key, descriptor] of before) {
				if (descriptor) Object.defineProperty(world, key, descriptor);
				else delete world[key];
			}
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/fonts.js", anchor: "export function fontFamily" },
	{ file: "web/fonts.js", anchor: "export function fontUrl" },
	{ file: "web/fonts.js", anchor: "export function fontStack" },
	{ file: "web/fonts.js", anchor: "export function fontWeight" },
	{ file: "web/fonts.js", anchor: "function faceInfo" },
	{ file: "web/fonts.js", anchor: "function fontInfo" },
	{ file: "web/fonts.js", anchor: "export function fontState" },
	{ file: "web/fonts.js", anchor: "export function readFontCache" },
	{ file: "web/fonts.js", anchor: "export function writeFontCache" },
	{ file: "web/fonts.js", anchor: "function statusLine" },
	{ file: "web/fonts.js", anchor: "export function createFonts" },
	{ file: "web/fonts.js", anchor: "export function pageFonts" },
	{ file: "web/fonts.js", anchor: "export function mountFontSettings" },
];
