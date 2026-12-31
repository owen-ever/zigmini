import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as AutoCopy from "../../web/autocopy.js";
import { type Guard, type MutationOperator, type MutationRegion, NUMBER_SHIFT } from "../fixtures/mutation.ts";

// Mutation guard tests for the copy of a mouse selection (web/autocopy.js), on every screen of the web. The page is a stand-in
// that answers as Chrome 159 did when it was measured with a real mouse:
// - a press on a button leaves a selection as it was, wherever it stands;
// - the first pointermove of a press comes after the press put the caret or picked the word, and before the selection grows;
// - a text field keeps a range of its own, while a number or an address field has none and only the page's selection has its text;
// - a disabled field gets no mouse events, but it gets the pointer events;
// - the page's selection shows the dots of a password.

export interface Modules {
	readonly copy: typeof AutoCopy;
}

interface Field {
	readonly type: string;
	readonly value: string;
	selectionStart: number | null;
	selectionEnd: number | null;
}

/** What the browser says is selected: the text, the node and the offset it begins at, and those it ends at ([end] is [node] without it). */
interface Selected {
	readonly text: string;
	readonly node?: string;
	readonly end?: string;
	readonly from?: number;
	readonly to?: number;
}

const NOTHING: Selected = { text: "" };
const field = (type: string, value: string, ranged = true): Field => ({ type, value, selectionStart: ranged ? 0 : null, selectionEnd: ranged ? 0 : null });

type Handler = (event: object) => unknown;

/** A page with one toast. [api]: whether the browser has the Clipboard API, which a plain-http address does not have. */
class Page {
	readonly copied: string[] = [];
	readonly notices: string[] = [];
	/** What was asked of the toast's place in the top layer: true for up, false for down. */
	readonly raised: boolean[] = [];
	readonly timers: { readonly run: () => void; readonly ms: number; stopped: boolean }[] = [];
	readonly toast = { className: "", textContent: "", popover: "", role: "", error: false };
	selected: Selected = NOTHING;
	/** Whether the toast is in the page. */
	placed = false;
	lang = "ko";
	api = true;
	legacy = true;
	private readonly handlers = new Map<string, Handler>();

	readonly document = {
		documentElement: { lang: "" },
		body: { append: (el: unknown) => { strictEqual(el, this.element); this.placed = true; } },
		createElement: () => this.element,
		addEventListener: (type: string, handler: Handler, capture: boolean) => {
			strictEqual(capture, true, "a part of the page that stops an event does not stop the copy");
			this.handlers.set(type, handler);
		},
		execCommand: (command: string) => {
			strictEqual(command, "copy");
			if (this.legacy) this.copied.push(this.text());
			return this.legacy;
		},
	};
	private readonly element = Object.assign(this.toast, {
		setAttribute: (name: string, value: string) => { strictEqual(name, "role"); this.toast.role = value; },
		classList: { toggle: (name: string, on: boolean) => { strictEqual(name, "error"); this.toast.error = on; } },
		togglePopover: (up: boolean) => {
			this.raised.push(up);
			if (up) this.notices.push(this.toast.textContent);
		},
	});
	private down: Field | null = null;

	private text(): string {
		return this.down?.selectionStart == null ? this.selected.text : this.down.value.slice(this.down.selectionStart, this.down.selectionEnd!);
	}

	async on(m: Modules, run: (show: (ok: boolean) => void) => Promise<void> | void): Promise<void> {
		const page = this;
		const world = {
			document: this.document,
			window: { getSelection: () => {
				const { text, node = null, end = node, from = 0, to = 0 } = page.selected;
				return { toString: () => text, anchorNode: node, anchorOffset: from, focusNode: end, focusOffset: to };
			} },
			navigator: { get clipboard() { return page.api ? { writeText: async (text: string) => { page.copied.push(text); } } : undefined; } },
			setTimeout: (run: () => void, ms: number) => page.timers.push({ run, ms, stopped: false }),
			clearTimeout: (id: number) => { if (id > 0) page.timers[id - 1]!.stopped = true; },
		};
		const before = Object.keys(world).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
		for (const [name, value] of Object.entries(world)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
		try {
			this.document.documentElement.lang = this.lang;
			await run(m.copy.setupAutoCopy());
		} finally {
			for (const [name, descriptor] of before) {
				if (descriptor === undefined) delete (globalThis as Record<string, unknown>)[name];
				else Object.defineProperty(globalThis, name, descriptor);
			}
		}
	}

	press(on: Field | null = null, how: { button?: number; pointerType?: string } = {}): void {
		this.down = on;
		this.handlers.get("pointerdown")!({ button: 0, pointerType: "mouse", target: { closest: (what: string) => { strictEqual(what, "input, textarea"); return on; } }, ...how });
	}

	move(): void {
		this.handlers.get("pointermove")!({});
	}

	async release(): Promise<string[]> {
		await this.handlers.get("pointerup")!({});
		return this.copied.splice(0);
	}

	/** A drag over text of the page: the press takes the old selection away, and the moves make [to]. */
	drag(to: Selected, on: Field | null = null): Promise<string[]> {
		this.press(on);
		this.selected = NOTHING;
		this.move();
		this.selected = to;
		this.move();
		return this.release();
	}

	/** A drag in a field that keeps its own range. */
	dragIn(on: Field, from: number, to: number): Promise<string[]> {
		this.press(on);
		on.selectionStart = on.selectionEnd = from;
		this.move();
		on.selectionEnd = to;
		this.move();
		return this.release();
	}
}

const WORDS: Selected = { text: "설정의 설명", node: "p", from: 0, to: 6 };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-drag-copies-what-it-selected-on-any-screen-and-says-so", run: (m) => {
		const page = new Page();
		return page.on(m, async () => {
			deepStrictEqual(await page.drag(WORDS), ["설정의 설명"]);
			deepStrictEqual(await page.drag({ text: "확인함\n두 줄", node: "li", from: 3, to: 1 }), ["확인함\n두 줄"]);
			deepStrictEqual(page.notices, ["복사했습니다", "복사했습니다"]);
			strictEqual(page.toast.error, false);
		});
	} },
	{ name: "a-press-that-selects-nothing-leaves-the-clipboard-alone", run: (m) => {
		const page = new Page();
		return page.on(m, async () => {
			page.selected = WORDS;
			page.press();
			deepStrictEqual(await page.release(), [], "a button, while words stand selected");
			page.press();
			page.move();
			page.move();
			deepStrictEqual(await page.release(), [], "a button, with a hand that moves");
			deepStrictEqual(await page.drag(NOTHING), []);
			deepStrictEqual(await page.drag({ text: " \n\t", node: "p", from: 0, to: 3 }), []);
			deepStrictEqual(page.notices, []);
		});
	} },
	{ name: "the-same-words-dragged-over-again-are-copied-again", run: (m) => {
		const page = new Page();
		return page.on(m, async () => {
			const memo = field("textarea", "alpha beta");
			for (let turn = 0; turn < 2; turn++) {
				deepStrictEqual(await page.drag(WORDS), ["설정의 설명"]);
				deepStrictEqual(await page.dragIn(memo, 0, 5), ["alpha"]);
			}
		});
	} },
	{ name: "the-same-text-at-another-place-is-another-selection", run: (m) => {
		const page = new Page();
		return page.on(m, async () => {
			const words = { ...WORDS, end: "p" };
			for (const next of [{ ...words, node: "li" }, { ...words, end: "li" }, { ...words, from: 1 }, { ...words, to: 7 }]) {
				page.selected = words;
				page.press();
				page.selected = next;
				deepStrictEqual(await page.release(), [WORDS.text], JSON.stringify(next));
			}
		});
	} },
	{ name: "a-double-click-on-a-word-of-the-page-copies-it-also-with-a-hand-that-moves", run: (m) => {
		const page = new Page();
		return page.on(m, async () => {
			for (const moves of [0, 1]) {
				page.selected = NOTHING;
				page.press();
				page.selected = WORDS;
				if (moves > 0) page.move();
				deepStrictEqual(await page.release(), ["설정의 설명"], `${moves} moves`);
			}
		});
	} },
	{ name: "a-drag-in-a-field-copies-the-selected-part-of-its-text", run: (m) => {
		const page = new Page();
		return page.on(m, async () => {
			deepStrictEqual(await page.dragIn(field("textarea", "alpha beta gamma"), 6, 10), ["beta"]);
			// A number or an address field, and a disabled one, in the browser's own words.
			deepStrictEqual(await page.drag({ text: "example", node: "body", from: 8, to: 8 }, field("url", "https://example.com", false)), ["example"]);
			deepStrictEqual(page.notices, ["복사했습니다", "복사했습니다"]);
		});
	} },
	{ name: "in-a-field-only-a-drag-counts", run: (m) => {
		const page = new Page();
		return page.on(m, async () => {
			for (const moves of [0, 1]) {
				const memo = field("textarea", "alpha beta gamma");
				page.press(memo);
				[memo.selectionStart, memo.selectionEnd] = [6, 10];
				if (moves > 0) page.move();
				deepStrictEqual(await page.release(), [], `a double click picks a word to type over, ${moves} moves`);
			}
			// Cmd+A in a field, then a press on a button: the browser still tells the field's text as the page's selection.
			page.selected = { text: "alpha beta gamma", node: "body", from: 4, to: 4 };
			page.press();
			page.move();
			deepStrictEqual(await page.release(), []);
			deepStrictEqual(page.notices, []);
		});
	} },
	{ name: "a-hidden-field-is-never-copied", run: (m) => {
		const page = new Page();
		return page.on(m, async () => {
			deepStrictEqual(await page.dragIn(field("password", "a-key-value"), 0, 5), []);
			page.selected = { text: "•••••", node: "body", from: 10, to: 10 };
			page.press();
			page.move();
			deepStrictEqual(await page.release(), [], "a button, while the dots stand selected");
			deepStrictEqual(page.notices, []);
		});
	} },
	{ name: "only-the-main-button-of-a-mouse-selects", run: (m) => {
		const page = new Page();
		return page.on(m, async () => {
			for (const how of [{ button: 2 }, { button: 1 }, { pointerType: "touch" }]) {
				page.selected = NOTHING;
				page.press();
				page.press(null, how);
				page.selected = WORDS;
				deepStrictEqual(await page.release(), [], JSON.stringify(how));
			}
			page.selected = NOTHING;
			page.press(null, { pointerType: "pen" });
			page.selected = WORDS;
			deepStrictEqual(await page.release(), ["설정의 설명"]);
			page.selected = { ...WORDS, node: "li" };
			page.move();
			deepStrictEqual(await page.release(), [], "a release that no press began");
		});
	} },
	{ name: "a-plain-http-page-copies-through-the-browser's-own-copy-and-a-refusal-is-told", run: (m) => {
		const page = new Page();
		page.api = false;
		return page.on(m, async () => {
			deepStrictEqual(await page.drag(WORDS), ["설정의 설명"]);
			deepStrictEqual(await page.dragIn(field("textarea", "alpha beta"), 6, 10), ["beta"]);
			page.legacy = false;
			deepStrictEqual(await page.drag(WORDS), []);
			deepStrictEqual(page.notices, ["복사했습니다", "복사했습니다", "복사하지 못했습니다"]);
			strictEqual(page.toast.error, true);
		});
	} },
	{ name: "the-notice-stands-over-every-window-and-leaves-after-a-moment", run: (m) => {
		const page = new Page();
		return page.on(m, (show) => {
			deepStrictEqual([page.toast.className, page.toast.popover, page.toast.role, page.placed, page.raised], ["copy-toast", "manual", "status", true, []]);
			show(true);
			// Down and up again: only then it lies over a dialog that opened while it stood.
			deepStrictEqual(page.raised.splice(0), [false, true]);
			show(false);
			deepStrictEqual(page.raised.splice(0), [false, true]);
			deepStrictEqual(page.timers.map(({ ms, stopped }) => [ms, stopped]), [[1500, true], [1500, false]]);
			page.timers[1]!.run();
			deepStrictEqual(page.raised, [false]);
		});
	} },
	{ name: "the-notice-follows-the-language-of-the-page", run: (m) => {
		const page = new Page();
		return page.on(m, (show) => {
			for (const lang of ["ko", "en", "ko-KR"]) {
				page.document.documentElement.lang = lang;
				show(true);
				show(false);
			}
			deepStrictEqual(page.notices, ["복사했습니다", "복사하지 못했습니다", "Copied", "Could not copy", "Copied", "Could not copy"]);
		});
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/autocopy.js", anchor: "const FIELD =", lines: 1 },
	{ file: "web/autocopy.js", anchor: "function selectionNow(" },
	{ file: "web/autocopy.js", anchor: "const differs =", lines: 1 },
	{ file: "web/autocopy.js", anchor: "function pressedText(" },
	{ file: "web/autocopy.js", anchor: "export function setupAutoCopy(" },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	NUMBER_SHIFT,
	{ name: "statement-drop", pattern: /^\s*(?:[\w.]+ = .*|[\w.]+\(.*\));$/g, replace: () => "" },
	{ name: "side-swap", pattern: /\.(?:anchor|focus)(?=Node|Offset)/g, replace: (match) => match === ".anchor" ? ".focus" : ".anchor" },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({ copy: await import(join(root, "web/autocopy.js")) });
