import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as Attachments from "../../web/attachments.js";
import type * as I18n from "../../web/i18n.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { machine } from "./attachment-compose.machine.ts";
import { cssRules, cssValue } from "./sendmode-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";
import { load as loadChat, type Modules as ChatModules, png, world } from "./workchat-web.guards.ts";

// A Windows PC has no file attachments yet. The composer keeps no sentence about it: the row that attaches a file is dimmed, and a
// press on it, or a file that is pasted or dropped, shows the sentence for a short time. Pictures go as ever, and a Mac has none of it.
// No text is pinned: every expected text is read from web/i18n/attachments.js.

export interface Modules extends ChatModules {
	readonly attachments: typeof Attachments;
	readonly i18n: typeof I18n;
	readonly words: I18n.Dictionary;
}

export const load = async (src: string, root: string): Promise<Modules> => ({
	...await loadChat(src, root),
	attachments: await import(join(root, "web/attachments.js")),
	i18n: await import(join(root, "web/i18n.js")),
	words: (await import(join(root, "web/i18n/attachments.js")) as { readonly default: I18n.Dictionary }).default,
});

const FILES = { capabilities: { hostFileAttachments: 1 } }, NO_FILES = { capabilities: {} };
const pdf = new File(["x"], "notes.pdf", { type: "application/pdf" }), nameless = new File(["x"], "notes"), photo = new File(["x"], "photo.heic", { type: "image/heic" });

/** The composer of the chat on a gateway that said what computer it runs on and what it offers. */
function composer(m: Modules, { windows, snapshot = NO_FILES, language = "en" }: { windows: boolean; snapshot?: object; language?: I18n.UiLanguage }) {
	const s = machine(m.attachments);
	m.i18n.setWindows(windows);
	m.i18n.setLanguage(language, null);
	s.api.snapshot(snapshot);
	return s;
}
/** Runs a case and leaves the language and the computer as the other tests of the process expect them. */
const settled = (run: (m: Modules) => void) => (m: Modules): void => {
	try { run(m); } finally { m.i18n.setWindows(false); m.i18n.setLanguage("en", null); }
};
const marks = (s: ReturnType<typeof machine>) => [s.ui.fileRow.getAttribute("aria-disabled"), s.ui.fileRow.getAttribute("aria-description"), s.ui.fileRow.disabled];

/** The handlers of web/app.js for the chat's own composer: what a paste and a drop call, and the press on the row. */
function chatOf(m: Modules, s: ReturnType<typeof machine>) {
	const app = m.web.get("app.js")!, said: string[] = [], typed: string[] = [], row = { onclick: () => {} };
	const attach = { items: [] as { file: File }[], busy: false, documentLocked: false };
	const context = {
		attach, MAX_ATTACH: 4, documents: s.api, els: { composer: "the chat's composer", input: { focus() {} } }, renderTray() {},
		t: (key: string) => key, systemLine: (text: string, error = false) => { said.push(error ? `error ${text}` : text); }, URL: { createObjectURL: (file: File) => file.name },
	};
	const press = /^\$\("attach-file"\)\.onclick = .*$/m.exec(app)?.[0];
	if (!press) throw new Error("app_handler_missing:attach-file");
	new Function("$", "documents", "els", "typeTrigger", press)(() => row, context.documents, context.els, (text: string) => { typed.push(text); });
	const { addAttachments } = appFunctions<{ addAttachments(files: readonly File[]): void }>(app, ["addAttachments"], context);
	return { said, typed, press: () => row.onclick(), add: addAttachments, pictures: () => attach.items.map((item) => item.file.name) };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "A01 the composer on Windows keeps no sentence and dims the row, which gives its reason; a Mac is as before", run: settled((m) => {
		for (const language of ["en", "ko"] as const) {
			const words = m.words[language], why = words["documents.unsupported@windows"]!;
			const s = composer(m, { windows: true, language });
			deepStrictEqual([s.ui.note.textContent, ...marks(s)], ["", "true", why, false]);
			// The line under it still tells everything else.
			s.api.refuseSend("limit");
			strictEqual(s.ui.note.textContent, words["documents.limit"]);
			s.api.disconnect();
			deepStrictEqual([s.ui.note.textContent, ...marks(s)], [words["documents.offline"], "true", why, false]);
			// The day Windows has attachments, and a Mac with and without them.
			s.api.snapshot(FILES);
			deepStrictEqual([s.ui.note.textContent, ...marks(s)], [words["documents.limit"], null, null, false]);
			deepStrictEqual(marks(composer(m, { windows: false, snapshot: FILES, language })), [null, null, false]);
			const old = composer(m, { windows: false, language });
			deepStrictEqual([old.ui.note.textContent, ...marks(old)], [words["documents.unsupported"], null, null, false]);
		}
	}) },
	{ name: "A02 a press and every file that is no picture are refused on Windows, above the composer they were meant for", run: settled((m) => {
		const s = composer(m, { windows: true }), here = new EventTarget() as HTMLElement, why = m.words.en["documents.unsupported@windows"];
		for (const files of [undefined, [pdf], [nameless], [photo, pdf]]) {
			s.refusals.length = 0;
			deepStrictEqual([s.api.refuseFiles(here, files), s.refusals.length, s.refusals[0]?.[0], s.refusals[0]?.[1] === here], [true, 1, why, true]);
		}
		s.refusals.length = 0;
		strictEqual(s.api.refuseFiles(here, [photo]), false);
		for (const other of [composer(m, { windows: true, snapshot: FILES }), composer(m, { windows: false }), composer(m, { windows: false, snapshot: FILES })]) {
			deepStrictEqual([other.api.refuseFiles(here), other.api.refuseFiles(here, [pdf]), other.refusals], [false, false, []]);
		}
		deepStrictEqual([s.refusals, s.calls], [[], []]);
	}) },
	{ name: "A03 the notice stands over its composer, is read out politely, and goes by itself after the last press", run(m) {
		const steps: string[] = [], timers: { run: () => void; ms: number; stopped: boolean }[] = [], placed: unknown[] = [];
		const toast = {
			className: "", popover: "", style: { bottom: "", left: "" }, attrs: new Map<string, string>(),
			setAttribute(name: string, value: string) { this.attrs.set(name, value); },
			set textContent(text: string) { steps.push(`text ${text}`); }, togglePopover(up: boolean) { steps.push(up ? "up" : "down"); },
		};
		const g = globalThis as unknown as Record<string, unknown>, names = ["document", "window", "setTimeout", "clearTimeout"];
		const before = names.map((name) => Object.getOwnPropertyDescriptor(g, name));
		const put = (name: string, value: unknown) => Object.defineProperty(g, name, { value, configurable: true, writable: true });
		put("document", { createElement: () => toast, body: { append: (node: unknown) => placed.push(node) } });
		put("window", { innerHeight: 900 });
		put("setTimeout", (run: () => void, ms: number) => timers.push({ run, ms, stopped: false }));
		put("clearTimeout", (id: number) => { const timer = timers[id - 1]; if (timer) timer.stopped = true; });
		try {
			const show = m.attachments.mountRefusalNotice(), at = { getBoundingClientRect: () => ({ top: 700, left: 100, width: 300 }) } as HTMLElement;
			deepStrictEqual([placed, toast.attrs.get("role"), toast.popover, toast.className.split(" ").includes("copy-toast"), steps], [[toast], "status", "manual", true, []]);
			show("first", at);
			// Written once the notice is there, or a screen reader has nothing that changed.
			deepStrictEqual([steps.splice(0), toast.style.left], [["text ", "up", "text first"], "250px"]);
			ok(parseFloat(toast.style.bottom) > 200 && parseFloat(toast.style.bottom) < 220, toast.style.bottom);
			show("second", at);
			deepStrictEqual([steps.splice(0), timers.map((timer) => timer.stopped)], [["text ", "up", "text second"], [true, false]]);
			ok(timers[1]!.ms >= 2500 && timers[1]!.ms <= 6000, `${timers[1]!.ms} ms`);
			timers[1]!.run();
			deepStrictEqual(steps, ["down"]);
		} finally {
			names.forEach((name, i) => { if (before[i]) Object.defineProperty(g, name, before[i]!); else delete g[name]; });
		}
	} },
	{ name: "A04 in the chat a press types nothing and a file is refused once on Windows, while its pictures are attached; a Mac types @ and names the kinds", run: settled((m) => {
		const s = composer(m, { windows: true }), windows = chatOf(m, s);
		windows.press();
		deepStrictEqual([windows.typed, s.refusals.map(([, where]) => where)], [[], ["the chat's composer"]]);
		windows.add([png("1.png"), pdf]);
		deepStrictEqual([windows.pictures(), windows.said, s.refusals.map(([, where]) => where)], [["1.png"], [], ["the chat's composer", "the chat's composer"]]);
		// A picture of a kind the chat does not take is another matter, and says so as on a Mac. Pictures alone say nothing.
		windows.add([photo]);
		windows.add([png("2.png")]);
		deepStrictEqual([windows.pictures(), windows.said, s.refusals.length], [["1.png", "2.png"], ["error attach.types"], 2]);
		const apple = composer(m, { windows: false, snapshot: FILES }), mac = chatOf(m, apple);
		mac.press();
		mac.add([pdf]);
		mac.add([png("1.png")]);
		deepStrictEqual([mac.typed, mac.said, mac.pictures(), apple.refusals], [["@"], ["error attach.types"], ["1.png"], []]);
	}) },
	{ name: "A05 in the conversation of a work the page refuses the files, and the view names the kinds only when it did not", run(m) {
		for (const refuses of [true, false]) {
			const w = world(m);
			w.said.refuses = refuses;
			w.view.open("a");
			w.page([]);
			w.paste([png("1.png"), pdf]);
			deepStrictEqual([w.refused, w.shown("img").length, w.says("workchat.picture.types")], [[["wc-composer", ["notes.pdf"]]], 1, !refuses]);
			w.drop([png("2.png")]);
			deepStrictEqual([w.refused.length, w.shown("img").length, w.says("workchat.picture.types")], [1, 2, false]);
		}
	} },
	{ name: "A06 the row looks dimmed but can be read, and the notice is as wide as its sentence and never wider than the page", run(m) {
		const rules = cssRules(m.web.get("style.css")!).filter((rule) => rule.at === "");
		const rule = (selector: string) => { const found = rules.find((each) => each.selector === selector); ok(found, selector); return found; };
		const dimmed = Number(cssValue(rule('.menu-item[aria-disabled="true"] > *'), "opacity"));
		ok(dimmed >= 0.35 && dimmed <= 0.6, `opacity ${dimmed}`);
		deepStrictEqual([cssValue(rule(".attach-refusal"), "width"), cssValue(rule(".attach-refusal"), "max-width").startsWith("calc(100vw -")], ["max-content", true]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/attachments.js", anchor: "const REFUSAL_MS =", lines: 1 },
	{ file: "web/attachments.js", anchor: "export function mountRefusalNotice()" },
	{ file: "web/attachments.js", anchor: "const refuses = () =>", lines: 1 },
	{ file: "web/attachments.js", anchor: 'ui.note.textContent = !online ? t("documents.offline")', lines: 4 },
	{ file: "web/attachments.js", anchor: "refuseFiles(composer, files = null) {", lines: 5 },
	{ file: "web/app.js", anchor: "const others = [...files].filter((f) => !images.includes(f));", lines: 2 },
	{ file: "web/app.js", anchor: '$("attach-file").onclick =', lines: 1 },
	{ file: "web/workchat.js", anchor: "const others = [...files].filter((other) =>", lines: 3 },
	{ file: "web/style.css", anchor: '.menu-item[aria-disabled="true"] > * {', lines: 1 },
	{ file: "web/style.css", anchor: ".attach-refusal {", lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "every-computer", pattern: /onWindows\(\) && /g, replace: () => "" },
	{ name: "popover-flip", pattern: /togglePopover\((?:true|false)\)/g, replace: (match) => match.includes("true") ? "togglePopover(false)" : "togglePopover(true)" },
	{ name: "text-drop", pattern: /toast\.textContent = text;/g, replace: () => "" },
	{ name: "timer-keep", pattern: /clearTimeout\(timer\);/g, replace: () => "" },
	{ name: "time-short", pattern: /= 4000;/g, replace: () => "= 400;" },
	{ name: "reason-drop", pattern: /ui\.fileRow\.setAttribute\("aria-description", t\("documents\.unsupported"\)\);/g, replace: () => "" },
	{ name: "mark-keep", pattern: /ui\.fileRow\.removeAttribute\("aria-disabled"\);/g, replace: () => "" },
	{ name: "every-to-some", pattern: /\.every\(/g, replace: () => ".some(" },
	{ name: "answer-flip", pattern: /return (?:true|false);/g, replace: (match) => match.includes("true") ? "return false;" : "return true;" },
	{ name: "include-flip", pattern: /=> !(?=\w+\.includes)/g, replace: () => "=> " },
	{ name: "refusal-flip", pattern: /!(?=(?:documents|page)\.refuseFiles)/g, replace: () => "" },
	{ name: "dim-drop", pattern: /opacity: 0\.45/g, replace: () => "opacity: 1" },
	{ name: "width-drop", pattern: /width: max-content; /g, replace: () => "" },
];
