import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as I18nModule from "../../web/i18n.js";
import download from "../../web/i18n/app-download.js";
import { PICTURE_WORDS } from "../../web/i18n/install-steps.js";
import main from "../../web/i18n/main.js";
import type * as WebModule from "../../web/install-steps.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for work 47ca2c5d (web/install-steps.js): the windows a phone shows while it installs the app, drawn beside
// the download QR code of the settings and on the page the phone opens from it. They take the modules as a parameter so the
// mutation run can execute them against a mutated copy of web/.

export interface Modules {
	readonly steps: typeof WebModule;
	readonly i18n: typeof I18nModule;
}

type Node = WebModule.DrawingNode;
type Lang = "en" | "ko";
const LANGS: readonly Lang[] = ["en", "ko"];
/** The order of one whole installation on a phone (.omo/evidence/easy-setup-47ca2c5d/phone/emulator/windows.md), then the computer's second QR code. */
const ORDER = ["keep", "open", "allow", "install", "protect", "result", "launch", "notify", "connect"] as const;
const NOTED: readonly string[] = ["allow", "protect"];
const ROOT = join(import.meta.dir, "../..");

const classes = (node: Node): string[] => (node.attrs.class ?? "").split(" ");
const nodes = (node: Node | string, out: Node[] = []): Node[] => {
	if (typeof node === "string") return out;
	out.push(node);
	for (const kid of node.kids) nodes(kid, out);
	return out;
};
const words = (node: Node | string): string => typeof node === "string" ? node : node.kids.map(words).join("");
const withClass = (root: Node, name: string): Node[] => nodes(root).filter((node) => classes(node).includes(name));
const tagged = (root: Node, tag: string): Node[] => nodes(root).filter((node) => node.tag === tag);
const items = (guide: Node): Node[] => tagged(guide, "li");

/** What the page's document does for a drawing; a text node is its text. */
class Box {
	hidden = true;
	readonly attrs: Record<string, string> = {};
	kids: (Box | string)[] = [];
	constructor(readonly tag: string) {}
	setAttribute(name: string, value: string): void { this.attrs[name] = value; }
	append(...kids: (Box | string)[]): void { this.kids.push(...kids); }
	replaceChildren(...kids: (Box | string)[]): void { this.kids = kids; }
}
const page = { createElement: (tag: string) => new Box(tag), createTextNode: (text: string) => text } as unknown as Document;
const drawn = (box: Box | string): unknown => typeof box === "string" ? box : { tag: box.tag, attrs: box.attrs, kids: box.kids.map(drawn) };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the guide lists the nine windows in the phone's order, each with a title, a picture a screen reader skips, why it appears and what to press, in both languages", run: ({ steps }) => {
		deepStrictEqual([...steps.INSTALL_STEPS], [...ORDER]);
		for (const lang of LANGS) {
			const guide = steps.installGuide(steps.wordsIn(lang), "/icon.svg", "h3");
			deepStrictEqual(guide.kids.map((kid) => (kid as Node).tag), ["h3", "ol", "p"]);
			deepStrictEqual(items(guide).map(classes), ORDER.map((id) => ["install-step", id]));
			for (const [at, item] of items(guide).entries()) {
				const [title, picture, body] = item.kids as Node[];
				deepStrictEqual([[title!.tag, classes(title!)], [picture!.tag, classes(picture!)], [body!.tag, classes(body!)]], [["p", ["install-title"]], ["div", ["install-pic"]], ["div", ["install-words"]]]);
				strictEqual(picture!.attrs["aria-hidden"], "true");
				deepStrictEqual(body!.kids.map((line) => classes(line as Node)[0]), NOTED.includes(ORDER[at]!) ? ["install-why", "install-press", "install-note"] : ["install-why", "install-press"]);
				for (const line of [title!, ...body!.kids as Node[]]) {
					const text = words(line);
					ok(text !== "" && !text.startsWith("installSteps."), `${lang} ${ORDER[at]} ${classes(line)[0]}: "${text}"`);
				}
				for (const image of tagged(picture!, "img")) deepStrictEqual(image.attrs, { class: "ph-icon", src: "/icon.svg", alt: "" });
			}
		}
	} },
	{ name: "each picture marks one thing to press, the sentence names it in quotes where the phone's words are known, and the Korean phone's words are all known", run: ({ steps }) => {
		for (const lang of LANGS) {
			const { say, shown } = steps.wordsIn(lang);
			for (const [at, item] of items(steps.installGuide({ say, shown }, "/icon.svg", "h3")).entries()) {
				const id = ORDER[at]!;
				const pressed = withClass(item, "is-press");
				const name = shown(`${id}.button`);
				deepStrictEqual(pressed.map(words), [name], `${lang} ${id}`);
				strictEqual(classes(pressed[0]!).includes("is-blank"), name === "", `${lang} ${id}: a button without words is drawn as one`);
				if (name !== "") ok(say(`installSteps.${id}.press`).includes(`"${name}"`), `${lang} ${id}: ${say(`installSteps.${id}.press`)}`);
				if (lang === "ko") notStrictEqual(name, "", id);
			}
		}
	} },
	{ name: "a window whose answers look alike keeps them alike in its picture and marks the one to press: three for the permission, two for Play Protect, whose other answer the sentence names too", run: ({ steps }) => {
		for (const lang of LANGS) {
			const { say, shown } = steps.wordsIn(lang);
			const list = items(steps.installGuide({ say, shown }, "/icon.svg", "h3"));
			const filled = (id: typeof ORDER[number]) => withClass(list[ORDER.indexOf(id)]!, "is-fill").map((button) => [words(button), classes(button).includes("is-press")]);
			deepStrictEqual(filled("allow"), [[shown("allow.button"), true], [shown("allow.always"), false], [shown("allow.deny"), false]]);
			deepStrictEqual(filled("protect"), [[shown("protect.button"), true], [shown("protect.stop"), false]]);
			deepStrictEqual(filled("result"), [[shown("result.button"), true], [shown("result.stop"), false]]);
			deepStrictEqual(filled("notify"), [[shown("notify.button"), true], [shown("notify.deny"), false]]);
			// Play Protect's words are known in both languages: the sentence says which of the two ends the installation.
			const press = say("installSteps.protect.press");
			ok(press.indexOf(`"${shown("protect.button")}"`) >= 0 && press.indexOf(`"${shown("protect.stop")}"`) > press.indexOf(`"${shown("protect.button")}"`), press);
		}
	} },
	{ name: "a title or a button whose words nobody confirmed is drawn without words, and one with words carries them", run: ({ steps }) => {
		const english = steps.wordsIn("en");
		const list = items(steps.installGuide(english, "/icon.svg", "h3"));
		const picture = (id: typeof ORDER[number]) => list[ORDER.indexOf(id)]!.kids[1] as Node;
		// English: the window of the permission has no confirmed title, the one of Play Protect has.
		deepStrictEqual([withClass(picture("allow"), "ph-title").length, withClass(picture("allow"), "l1").length], [0, 1]);
		deepStrictEqual(withClass(picture("protect"), "ph-title").map(words), [english.shown("protect.window")]);
		deepStrictEqual(withClass(picture("keep"), "ph-btn").map((button) => [words(button), classes(button).join(" ")]), [["", "ph-btn is-blank"], [english.shown("keep.button"), "ph-btn is-press"]]);
	} },
	{ name: "the note on a stopped installation links to Samsung's own page of the language, in a new tab, with no word of where it came from", run: ({ steps }) => {
		const hosts = { en: "www.samsung.com", ko: "www.samsungsvc.co.kr" };
		for (const lang of LANGS) {
			const { say, shown } = steps.wordsIn(lang);
			const guide = steps.installGuide({ say, shown }, "/icon.svg", "h3");
			const links = tagged(guide, "a");
			deepStrictEqual(links.map((link) => [new URL(link.attrs.href!).protocol, new URL(link.attrs.href!).host, link.attrs.target, link.attrs.rel!.split(" ").sort(), words(link)]),
				[["https:", hosts[lang], "_blank", ["noopener", "noreferrer"], say("installSteps.blocked.link")]]);
			const note = withClass(guide, "install-blocked")[0]!;
			const sentence = say("installSteps.blocked.text");
			strictEqual(words(note), `${say("installSteps.blocked.title")} ${sentence.replace("{link}", say("installSteps.blocked.link"))}`);
			ok(sentence.includes("{link}") && !words(note).includes("{link}"));
		}
	} },
	{ name: "the phone's page has the app's version, one link to the app as it was given and the steps under a second heading; the page of a refused link has no link and says why", run: ({ steps }) => {
		for (const lang of LANGS) {
			const { say, shown } = steps.wordsIn(lang);
			const made = steps.installPage({ say, shown }, { icon: "data:icon", version: "9.8.7-beta", href: "zigmini.apk?t=abc" });
			deepStrictEqual([made.tag, classes(made)], ["main", ["install-page"]]);
			deepStrictEqual(withClass(made, "install-get").map((link) => [link.tag, link.attrs.href, words(link)]), [["a", "zigmini.apk?t=abc", say("installPage.download")]]);
			strictEqual(tagged(made, "a").length, 2, "the app and Samsung's help page");
			ok(words(withClass(made, "install-version")[0]!).includes("9.8.7-beta"));
			deepStrictEqual([tagged(made, "h1").map(words), tagged(made, "h2").map(words), items(made).length], [[say("installPage.title")], [say("installSteps.heading")], 9]);
			ok(tagged(made, "img").length > 1 && tagged(made, "img").every((image) => image.attrs.src === "data:icon" && image.attrs.alt === ""));
			const reasons = (["expired", "invalid", "unavailable"] as const).map((reason) => {
				const refused = steps.refusalPage({ say }, { icon: "data:icon", reason });
				deepStrictEqual([tagged(refused, "a").length, tagged(refused, "ol").length, tagged(refused, "h1").map(words)], [0, 0, [say("installPage.title")]], reason);
				strictEqual(words(withClass(refused, "install-refusal")[0]!), say(`installPage.${reason}`));
				return say(`installPage.${reason}`);
			});
			strictEqual(new Set(reasons).size, 3);
			ok(reasons.every((reason) => !reason.startsWith("installPage.")));
		}
	} },
	{ name: "the sentences of a language fill a placeholder they are given, keep one they are not, and an unknown key stays visible as itself; a picture's name has words only where the phone's words are known", run: ({ steps }) => {
		const { say, shown } = steps.wordsIn("ko");
		const version = say("installPage.version", { version: "1.2.3" });
		ok(version.includes("1.2.3") && !version.includes("{version}"), version);
		ok(say("installPage.version").includes("{version}"));
		ok(say("installPage.version", { other: "x" }).includes("{version}"));
		strictEqual(say("installSteps.missing"), "installSteps.missing");
		notStrictEqual(say("installSteps.heading"), steps.wordsIn("en").say("installSteps.heading"));
		// The window of the permission was recorded in Korean alone, and a name that no window has is not in the words at all.
		deepStrictEqual([shown("allow.button") === "", steps.wordsIn("en").shown("allow.button"), shown("allow.missing")], [false, "", ""]);
	} },
	{ name: "a drawing is written as HTML with every text and attribute value escaped and an image without an end tag, and as the same elements", run: ({ steps }) => {
		const drawing: Node = { tag: "p", attrs: { class: "a\"b", title: "<&>" }, kids: ["1 < 2 & \"x\" > 0", { tag: "img", attrs: { src: "i.svg?a=1&b=2", alt: "" }, kids: [] }, { tag: "b", attrs: {}, kids: ["y", { tag: "i", attrs: {}, kids: [] }] }] };
		strictEqual(steps.toHtml(drawing), "<p class=\"a&quot;b\" title=\"&lt;&amp;&gt;\">1 &lt; 2 &amp; &quot;x&quot; &gt; 0<img src=\"i.svg?a=1&amp;b=2\" alt=\"\"><b>y<i></i></b></p>");
		strictEqual(steps.toHtml("<b>"), "&lt;b&gt;");
		deepStrictEqual(drawn(steps.toDom(drawing, page) as unknown as Box), drawing);
		strictEqual(steps.toDom("plain", page) as unknown, "plain");
	} },
	{ name: "in the settings the steps are drawn when they first show and again in another language, not at every paint, and hiding them keeps them", run: ({ steps, i18n }) => {
		const host = new Box("div");
		const mounted = steps.mountInstallSteps(host as unknown as HTMLElement, page);
		const heading = () => words(drawn((host.kids[0] as Box).kids[0]!) as Node);
		/** The first thing a picture says to press: the words the phone has in the language of the page. */
		const pressed = () => words(withClass(drawn(host.kids[0] as Box) as Node, "is-press")[0]!);
		i18n.setLanguage("ko");
		mounted.show(false);
		deepStrictEqual([host.hidden, host.kids], [true, []]);
		mounted.show(true);
		const first = host.kids[0] as Box;
		deepStrictEqual([host.hidden, host.kids.length, first.attrs.class, (first.kids[0] as Box).tag, heading(), pressed()],
			[false, 1, "install-guide", "h3", steps.wordsIn("ko").say("installSteps.heading"), steps.wordsIn("ko").shown("keep.button")]);
		deepStrictEqual(nodes(drawn(first) as Node).filter((node) => node.tag === "img").map((image) => image.attrs.src).filter((src, at, all) => all.indexOf(src) === at), [steps.APP_ICON]);
		mounted.show(true);
		strictEqual(host.kids[0], first, "the same elements after another paint");
		mounted.show(false);
		deepStrictEqual([host.hidden, host.kids[0] === first], [true, true]);
		i18n.setLanguage("en");
		mounted.show(false);
		strictEqual(host.kids[0], first, "hidden steps are not drawn");
		mounted.show(true);
		deepStrictEqual([host.hidden, host.kids.length, host.kids[0] === first, heading(), pressed()],
			[false, 1, false, steps.wordsIn("en").say("installSteps.heading"), steps.wordsIn("en").shown("keep.button")]);
		notStrictEqual(steps.wordsIn("en").shown("keep.button"), steps.wordsIn("ko").shown("keep.button"));
		const english = host.kids[0];
		mounted.show(true);
		strictEqual(host.kids[0], english);
		i18n.setLanguage("ko");
	} },
	{ name: "the sentences name the computer's areas and the app's first screen with the words those write themselves", run: ({ steps }) => {
		// Before enrollment the app's first screen is in the phone's language (improvement 1036): Korean on a Korean phone, English on every other one.
		const app = readFileSync(join(ROOT, "android/core/src/main/kotlin/dev/zigmini/core/strings/ScreensStrings.kt"), "utf8");
		const pair = (key: string) => new RegExp(`"screens\\.pair\\.${key}" to \\("([^"]+)" to "([^"]+)"\\)`).exec(app)!;
		for (const lang of LANGS) {
			const { say, shown } = steps.wordsIn(lang);
			const column = lang === "ko" ? 2 : 1;
			deepStrictEqual([shown("connect.window"), shown("connect.button")], [pair("title")[column], pair("scan")[column]]);
			strictEqual(shown("connect.box"), main[lang]["settings.enroll.title"]);
			for (const label of [main[lang]["settings.enroll.title"]!, main[lang]["settings.enroll.renew"]!]) ok(say("installSteps.connect.press").includes(label), `${lang}: ${label}`);
			strictEqual(say("installPage.download"), main[lang]["settings.apk.title"]);
			ok(download[lang]["appDownload.installHint"]!.includes(say("installPage.download")), "the line under the QR code names the page's button");
			for (const reason of ["expired", "invalid"]) for (const label of [main[lang]["settings.apk.title"]!, main[lang]["settings.enroll.renew"]!]) ok(say(`installPage.${reason}`).includes(label), `${lang} ${reason}: ${label}`);
		}
		ok(steps.wordsIn("en").say("installSteps.connect.press").includes(`"${pair("scan")[1]}"`), "the English sentence names the button");
		ok(steps.wordsIn("ko").say("installSteps.connect.press").includes(`"${pair("scan")[2]}"(${pair("scan")[1]})`), "the Korean sentence names the button, with its English name for a phone in another language");
	} },
	{ name: "the pictures use every name that has words, no name is left blank, and the Korean phone has words for every name the pictures use", run: ({ steps }) => {
		for (const lang of LANGS) {
			const { say, shown } = steps.wordsIn(lang);
			const used = new Set<string>();
			steps.installGuide({ say, shown: (name) => { used.add(name); return shown(name); } }, "/icon.svg", "h3");
			// A name that no picture uses is a name written wrongly, or one of a window that is gone.
			deepStrictEqual(Object.keys(PICTURE_WORDS[lang]).filter((name) => !used.has(name)), [], lang);
			deepStrictEqual(Object.entries(PICTURE_WORDS[lang]).filter(([, text]) => text.trim() === "").map(([name]) => name), [], lang);
			if (lang === "ko") deepStrictEqual([...used].filter((name) => shown(name) === ""), []);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/install-steps.js", anchor: "const title = (words)", lines: 1 },
	{ file: "web/install-steps.js", anchor: "const btn = (label", lines: 1 },
	{ file: "web/install-steps.js", anchor: "export function refusalPage(" },
	{ file: "web/install-steps.js", anchor: "export function wordsIn(" },
	{ file: "web/install-steps.js", anchor: "export function toHtml(" },
	{ file: "web/install-steps.js", anchor: "export function toDom(" },
	{ file: "web/install-steps.js", anchor: "export function mountInstallSteps(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runMutant runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({
	i18n: await import(join(root, "web/i18n.js")) as Modules["i18n"],
	steps: await import(join(root, "web/install-steps.js")) as Modules["steps"],
});
