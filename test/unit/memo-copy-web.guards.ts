import { deepStrictEqual, notStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as I18n from "../../web/i18n.js";
import type * as Memo from "../../web/memo.js";
import { type Guard, type MutationOperator, type MutationRegion, NUMBER_SHIFT } from "../fixtures/mutation.ts";
import { FakeDocument, FakeNode } from "./agent-tool-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Mutation guard tests for the copy button of the memo (improvement 955: web/memo.js and copyMemo of web/app.js). The memo runs
// as it is shipped; the page, the gateway's answers, the clipboard and the clock are stand-ins.

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	readonly i18n: typeof I18n;
	readonly memo: typeof Memo;
}

class PageNode extends FakeNode {
	contains(node: FakeNode | null): boolean {
		for (let at = node; at; at = at.parentNode) if (at === this) return true;
		return false;
	}
}

/** An event with a target of its own, as the page's listener for a press outside the memo reads it. */
type Press = { target: FakeNode };

/** The page around the memo, with the gateway's memo holding [text]. The clipboard takes a copy or not, as `works` says. */
async function page(m: Modules, text: string, run: (rig: Awaited<ReturnType<typeof open>>) => Promise<void> | void): Promise<void> {
	const world = globalThis as Record<string, unknown>;
	const names = ["document", "window", "localStorage", "fetch", "setTimeout", "clearTimeout"] as const;
	const had = names.map((name) => [name, Object.getOwnPropertyDescriptor(world, name)] as const);
	const language = m.i18n.getLanguage();
	try {
		m.i18n.setLanguage("ko", null as unknown as Document);
		await run(await open(m, text, (name, value) => Object.defineProperty(world, name, { configurable: true, writable: true, value })));
	} finally {
		for (const [name, descriptor] of had) {
			if (descriptor) Object.defineProperty(world, name, descriptor);
			else delete world[name];
		}
		m.i18n.setLanguage(language, null as unknown as Document);
	}
}

async function open(m: Modules, text: string, set: (name: string, value: unknown) => void) {
	const doc = new FakeDocument();
	const node = (id: string, tag = "div") => Object.assign(new PageNode(tag), { id });
	const box = node("memo"), field = node("memo-text", "textarea"), button = node("memo-copy", "button");
	button.setAttribute("data-i18n", "memo.copy");
	const count = node("memo-image-count", "span");
	box.append(count, node("memo-add-image", "button"), button, field, node("memo-image-input", "input"), node("memo-images"), node("memo-status"), node("memo-resize"));
	doc.body.append(box, node("toggle-memo", "button"));
	m.i18n.applyI18n(box as unknown as Document);
	const heard: ((event: Press) => void)[] = [];
	set("document", Object.assign(doc, { addEventListener: (type: string, listener: (event: Press) => void) => { if (type === "pointerdown") heard.push(listener); } }));
	set("window", { addEventListener() {} });
	set("localStorage", { getItem: () => JSON.stringify({ open: true }), setItem() {} });
	const answered: Promise<unknown>[] = [];
	set("fetch", () => {
		const answer = Promise.resolve({ ok: true, json: async () => ({ text, images: ["up-1.png", "up-2.png"] }) });
		answered.push(answer);
		return answer;
	});
	const clock = new Map<number, { run: () => void; ms: number }>();
	let timer = 0;
	set("setTimeout", (tick: () => void, ms: number) => { clock.set(++timer, { run: tick, ms }); return timer; });
	set("clearTimeout", (id: number) => { clock.delete(id); });
	const clipboard: string[] = [];
	const rig = {
		box, button, clipboard, count, field, heard, works: true,
		/** The writer goes elsewhere on the page. */
		leave: () => { doc.activeElement = null; },
		type: (value: string) => { doc.activeElement = field; field.value = value; field.dispatch("input"); },
		/** One press on the copy button, until the clipboard has answered. */
		press: async () => { button.click(); await settled(); },
		/** Ends the time of the newest timer that waits [ms]. */
		pass: (ms: number) => {
			const [id, entry] = [...clock].reverse().find(([, waiting]) => waiting.ms === ms)!;
			clock.delete(id);
			entry.run();
		},
		/** How many timers wait [ms]. */
		waiting: (ms: number) => [...clock.values()].filter((entry) => entry.ms === ms).length,
		memo: m.memo.setupMemo({
			uploadImage: async () => "", reportError: (message) => { throw new Error(message); },
			copy: async (value): Promise<boolean> => { clipboard.push(value); return rig.works; },
		}),
	};
	await settled();
	strictEqual(answered.length > 0, true);
	return rig;
}

/** Lets the promises of the stand-ins run out: each is already resolved, so a fixed number of turns is enough. */
async function settled(): Promise<void> {
	for (let turn = 0; turn < 12; turn++) await Promise.resolve();
}

const SHOWN_MS = 1500, SAVE_MS = 400;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-press-copies-the-words-of-the-memo-as-they-are-and-nothing-of-its-images", run: (m) => page(m, "  첫 줄\n\n둘째 줄 <b> ", async ({ button, clipboard, count, press, type, waiting }) => {
		strictEqual(count.textContent, "2/2");
		strictEqual(button.disabled, false);
		await press();
		deepStrictEqual(clipboard, ["  첫 줄\n\n둘째 줄 <b> "]);
		// What was just written counts before the gateway has it.
		type("새로 쓴");
		type("새로 쓴 글");
		strictEqual(waiting(SAVE_MS), 1);
		await press();
		deepStrictEqual(clipboard.slice(1), ["새로 쓴 글"]);
	}) },
	{ name: "a-memo-without-words-cannot-be-copied", run: (m) => page(m, "", async ({ button, clipboard, memo, press, type }) => {
		strictEqual(button.disabled, true);
		await press();
		deepStrictEqual(clipboard, []);
		type("글");
		strictEqual(button.disabled, false);
		type("");
		strictEqual(button.disabled, true);
		// A space is text, as it is in the app.
		type(" ");
		strictEqual(button.disabled, false);
		// Another device empties the memo while these words are still being written.
		memo.receive({ text: "", clientId: "phone" });
		strictEqual(button.disabled, false, "words that are not saved yet stay");
	}) },
	{ name: "the-button-follows-a-memo-that-another-device-changes", run: (m) => page(m, "글", ({ button, field, leave, memo, pass, type }) => {
		memo.receive({ text: "", clientId: "phone" });
		strictEqual(button.disabled, true);
		memo.receive({ text: "폰에서 쓴 글", clientId: "phone" });
		strictEqual(button.disabled, false);
		memo.receive({ images: [], clientId: "phone" });
		strictEqual(field.value, "폰에서 쓴 글", "a change of the images leaves the words");
		type("웹에서 쓴 글");
		pass(SAVE_MS);
		memo.receive({ text: "", clientId: "phone" });
		strictEqual(button.disabled, true, "words that are saved follow the phone, also with the cursor in them");
		type("아직 저장하지 않은 글");
		leave();
		memo.receive({ text: "다시 폰에서", clientId: "phone" });
		strictEqual(field.value, "다시 폰에서");
	}) },
	{ name: "it-says-copied-for-a-second-and-a-half", run: (m) => page(m, "글", async ({ button, pass, press, waiting }) => {
		strictEqual(button.textContent, "복사");
		await press();
		strictEqual(button.textContent, "복사됨");
		strictEqual(waiting(SHOWN_MS), 1);
		// A second press starts the time again, so the first one's timer cannot end it early.
		await press();
		strictEqual(button.textContent, "복사됨");
		strictEqual(waiting(SHOWN_MS), 1);
		pass(SHOWN_MS);
		strictEqual(button.textContent, "복사");
		strictEqual(waiting(SHOWN_MS), 0);
	}) },
	{ name: "a-copy-that-failed-never-says-copied", run: (m) => page(m, "글", async (rig) => {
		rig.works = false;
		await rig.press();
		strictEqual(rig.button.textContent, "복사");
		strictEqual(rig.waiting(SHOWN_MS), 0);
		rig.works = true;
		await rig.press();
		strictEqual(rig.button.textContent, "복사됨");
		rig.works = false;
		await rig.press();
		strictEqual(rig.button.textContent, "복사", "the words of the copy before it go at once");
		strictEqual(rig.waiting(SHOWN_MS), 0);
	}) },
	{ name: "a-press-leaves-the-memo-open-and-the-cursor-in-its-text", run: (m) => page(m, "글", async ({ box, button, field, heard, press }) => {
		strictEqual(button.dispatch("pointerdown").defaultPrevented, true);
		strictEqual(field.dispatch("pointerdown").defaultPrevented, false, "a press in the text still places the cursor");
		strictEqual(heard.length, 1);
		heard[0]!({ target: button });
		await press();
		strictEqual(box.hidden, false);
		strictEqual(field.value, "글");
	}) },
	{ name: "the-words-of-the-button-follow-the-language", run: (m) => page(m, "글", async ({ box, button, pass, press }) => {
		const speak = (language: string) => {
			m.i18n.setLanguage(language, null as unknown as Document);
			m.i18n.applyI18n(box as unknown as Document);
			return button.textContent;
		};
		strictEqual(speak("en"), "Copy");
		await press();
		strictEqual(button.textContent, "Copied");
		strictEqual(speak("ko"), "복사됨");
		pass(SHOWN_MS);
		strictEqual(button.textContent, "복사");
		strictEqual(speak("en"), "Copy");
	}) },
	{ name: "the-page-copies-with-the-shared-copy-and-gives-notice-only-of-a-failure", run: async (m) => {
		for (const works of [true, false]) {
			const copied: string[] = [];
			const notices: boolean[] = [];
			const { copyMemo } = appFunctions<{ copyMemo: (text: string) => Promise<boolean> }>(m.app, ["copyMemo"], {
				copyText: async (text: string) => { copied.push(text); return works; },
				showCopied: (done: boolean) => { notices.push(done); },
			});
			strictEqual(await copyMemo("쪽지 글"), works);
			deepStrictEqual(copied, ["쪽지 글"]);
			deepStrictEqual(notices, works ? [] : [false]);
		}
		notStrictEqual(m.app.indexOf("copy: copyMemo"), -1);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/memo.js", anchor: "const COPIED_MS = ", lines: 1 },
	{ file: "web/memo.js", anchor: "function renderCopy(" },
	{ file: "web/memo.js", anchor: "function labelCopy(" },
	{ file: "web/memo.js", anchor: "async function copyWords(" },
	{ file: "web/memo.js", anchor: "function apply(" },
	{ file: "web/memo.js", anchor: 'copyButton.addEventListener("pointerdown"', lines: 2 },
	{ file: "web/memo.js", anchor: 'text.addEventListener("input"', lines: 6 },
	{ file: "web/app.js", anchor: "async function copyMemo(" },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	NUMBER_SHIFT,
	{ name: "statement-drop", pattern: /^\s*(?:[\w.]+ = .*|[\w.]+\(.*\));$/g, replace: () => "" },
	{ name: "text-swap", pattern: /"memo\.cop(?:y|ied)"/g, replace: (match) => match === '"memo.copy"' ? '"memo.copied"' : '"memo.copy"' },
	{ name: "guard-drop", pattern: /\bif \(!?copied\) /g, replace: () => "" },
];

export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "web/i18n.js")) as typeof I18n;
	// The page registers these: the button's own word stands in index.html.
	i18n.registerStrings((await import(join(root, "web/i18n/main.js")) as { default: Parameters<typeof I18n.registerStrings>[0] }).default);
	return { app: readFileSync(join(root, "web/app.js"), "utf8"), i18n, memo: await import(join(root, "web/memo.js")) as typeof Memo };
};
