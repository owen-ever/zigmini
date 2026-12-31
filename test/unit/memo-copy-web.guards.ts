import { deepStrictEqual, notStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Guard, type MutationOperator, type MutationRegion, NUMBER_SHIFT } from "../fixtures/mutation.ts";
import { loadMemo, MemoGateway, type MemoModules, type MemoPage, memoPage, type Patch, SAVE_MS, settled } from "../fixtures/memo-page.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Mutation guard tests for the copy button of the memo (improvement 955: web/memo.js and copyMemo of web/app.js). The memo runs
// as it is shipped; the page, the gateway's answers, the clipboard and the clock are stand-ins.

export interface Modules extends MemoModules {
	/** The text of web/app.js. */
	readonly app: string;
}

/** The page around the memo, with a gateway that answers at once and whose memo holds [text]. */
function page(m: Modules, text: string, run: (rig: MemoPage & { gateway: MemoGateway }) => Promise<void> | void): Promise<void> {
	const gateway = new MemoGateway({ text, images: ["up-1.png", "up-2.png"] }, true);
	return memoPage(m, { fetch: gateway.fetch }, (rig) => run(Object.assign(rig, { gateway })));
}

const SHOWN_MS = 1500;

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
	{ name: "a-memo-without-words-cannot-be-copied", run: (m) => page(m, "", async ({ button, clipboard, gateway, memo, press, type }) => {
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
		memo.receive(gateway.save({ text: "" }, "phone"));
		strictEqual(button.disabled, false, "words that are not saved yet stay");
	}) },
	{ name: "the-button-follows-a-memo-that-another-device-changes", run: (m) => page(m, "글", async ({ button, field, gateway, leave, memo, pause, type }) => {
		const phone = (patch: Patch) => memo.receive(gateway.save(patch, "phone"));
		phone({ text: "" });
		strictEqual(button.disabled, true);
		phone({ text: "폰에서 쓴 글" });
		strictEqual(button.disabled, false);
		phone({ images: [] });
		strictEqual(field.value, "폰에서 쓴 글", "a change of the images leaves the words");
		type("웹에서 쓴 글");
		await pause();
		phone({ text: "" });
		strictEqual(button.disabled, true, "words that are saved follow the phone, also with the cursor in them");
		type("아직 저장하지 않은 글");
		phone({ text: "다시 폰에서" });
		strictEqual(field.value, "아직 저장하지 않은 글");
		leave();
		await settled();
		strictEqual(gateway.memo.text, "아직 저장하지 않은 글");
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
	{ file: "web/memo.js", anchor: "function show(", lines: 4 },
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

export const load = async (_src: string, root: string): Promise<Modules> =>
	({ app: readFileSync(join(root, "web/app.js"), "utf8"), ...await loadMemo(root) });
