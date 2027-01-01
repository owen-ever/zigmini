import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LoginStage } from "../../web/accounts.js";
import type { Dictionary } from "../../web/i18n.js";
import type * as OnboardingModule from "../../web/onboarding.js";
import type * as GuideModule from "../../web/setup-guide.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeEl, FakeStorage, FakeWindow } from "../fixtures/tour-dom.ts";

// Improvement 1033: the guide of the first setup on the steps of /setup (GUIDE.setup in web/setup-guide.js). The page does not name its
// state; the list finds it by what stands on the page. A state without an entry would leave a person alone with the page, so these guards
// go through every stage of a sign-in, every state of the access method and every QR code. They take the modules as a parameter for
// test/mutation/setup-guide-steps.test.ts.

export interface Modules {
	readonly guide: typeof GuideModule;
	readonly steps: typeof OnboardingModule.SETUP_STEPS;
	readonly words: Dictionary;
	/** The page's script, whose calls of markAccess name the states of the access method, and its markup. */
	readonly app: string;
	readonly html: string;
}

const ROOT = join(import.meta.dir, "../..");

/** A part of the page: its tag with #id and [attribute=value], and what stands in it. */
type Part = readonly [string, ...Part[]];

function page(root: Part): FakeDocument {
	const doc = new FakeDocument();
	const build = ([name, ...inner]: Part): FakeEl => {
		const el = doc.createElement(/^[a-z]+/.exec(name)![0]);
		const id = /#([\w-]+)/.exec(name)?.[1];
		if (id !== undefined) el.id = id;
		const kind = /\.([\w-]+)/.exec(name)?.[1];
		if (kind !== undefined) el.className = kind;
		for (const [, key, value] of name.matchAll(/\[([\w-]+)(?:=([^\]]*))?\]/g)) el.setAttribute(key!, value ?? "");
		for (const part of inner) el.append(build(part));
		return el;
	};
	doc.body.append(build(root));
	return doc;
}

const settings = (step: string, ready: boolean, ...inner: readonly Part[]): Part => [`section#settings[data-step=${step}][data-ready=${ready}]`, ["p#setup-intro"], ...inner, ["button#setup-next"]];
const providers: readonly Part[] = ["anthropic-subscription", "chatgpt-subscription", "another"].map((id) => [`li[data-provider=${id}]`, ["button[data-action=sign-in]"]]);

/** What a sign-in shows in each of its stages (web/accounts.js loginView and endView). A new stage does not compile without its row. */
const STAGES = {
	starting: { state: "accounts.starting", parts: [] },
	choose: { state: "accounts.method", parts: [["ul[data-part=methods]", ["button[data-option=one][data-recommended=true]"], ["button[data-option=two]"]]] },
	open: { state: "accounts.open", parts: [["ol[data-part=login-steps]"], ["a[data-part=login-link]"]] },
	waiting: { state: "accounts.waiting", parts: [["p[data-part=login-wait]"], ["a[data-part=login-link]"]] },
	ask: { state: "accounts.ask", parts: [["form[data-part=prompt-form]", ["input"], ["button[data-action=answer]"]]] },
	other: { state: "accounts.other", parts: [] },
	failed: { state: "accounts.failed", parts: [["button[data-action=sign-in-again]"]] },
	done: { state: "accounts.ready", parts: [] },
} as const satisfies Record<LoginStage, { readonly state: string; readonly parts: readonly Part[] }>;

function signInBox(stage: LoginStage): Part {
	const { parts } = STAGES[stage];
	const over = stage === "done" || stage === "failed";
	return over ? [`div[data-part=login-end][data-stage=${stage}]`, ["p[data-part=login-end-line]"], ...parts]
		: [`div[data-part=login][data-stage=${stage}]`, ["p[data-part=login-line]"], ...parts, ["button[data-action=cancel-login]"]];
}
const signInPage = (stage: LoginStage, ready = stage === "done") => page(settings("accounts", ready, ...providers, signInBox(stage)));

/**
 * A page with a ChatGPT account, which has the block of one more sign-in where `needs` says so (web/accounts.js oneMoreBox), and the sign-in
 * that runs or ended under the provider `under`. While ChatGPT itself signs in, the page has no such block.
 */
const oneMorePage = (needs: boolean, stage?: LoginStage, under = "chatgpt-subscription") => page(settings("accounts", true, ...["anthropic-subscription", "chatgpt-subscription"].map((id): Part => [`li[data-provider=${id}]`, ["button[data-action=sign-in]"],
	...(needs && id === "chatgpt-subscription" ? [["div[data-part=one-more]", ["p"], ["button[data-action=one-more]"]] as Part] : []), ...(stage !== undefined && id === under ? [signInBox(stage)] : [])])));

interface Phone { readonly access?: string | null; readonly apk?: "qr" | "renew"; readonly enroll?: "qr" | "renew"; readonly request?: "asks" | "allowed"; readonly device?: boolean }
const shownIf = (on: boolean) => on ? "" : "[hidden]";
const phonePage = ({ access = "set", apk, enroll, request, device = false }: Phone) => page(settings("phone", true,
	[`section#access-settings${access === null ? "" : `[data-access=${access}]`}`, ["h3#access-title"], ["p#access-current"], ["form#access-form", ["select#access-choice"], ["button#access-save"]], ["p#access-message"], [`button#access-ask${shownIf(access === "denied")}`]],
	["section#app-download", [`div#apk-qr${shownIf(apk === "qr")}`], [`button#apk-renew${shownIf(apk === "renew")}`]],
	["section#enroll", ["div#enroll-requests", ...(request === undefined ? [] : [["div.enroll-request", [`div.update-buttons${shownIf(request === "asks")}`]] as Part])], [`div#enroll-qr${shownIf(enroll === "qr")}`], [`button#enroll-renew${shownIf(enroll === "renew")}`]],
	["ul#device-list", device ? ["li.device-row"] : ["li.device-empty"]]));

/** Each state of the phone step with a page that is in it; where several things stand at once, what needs the person most wins. */
const PHONE: readonly (readonly [string, Phone])[] = [
	["phone.request", { request: "asks", device: true, enroll: "qr", apk: "qr" }], ["phone.allowed", { request: "allowed", device: true, enroll: "renew" }],
	["phone.ready", { device: true, enroll: "qr", apk: "qr", access: "denied" }],
	["phone.enroll", { enroll: "qr", apk: "qr", access: "saving" }], ["phone.saving", { access: "saving", apk: "qr" }], ["phone.approval", { access: "approval", apk: "renew" }],
	["phone.denied", { access: "denied", apk: "renew" }], ["phone.problem", { access: "problem", apk: "renew" }], ["phone.access", { access: "unset", apk: "renew", enroll: "renew" }],
	["phone.unread", { access: "unread", apk: "renew", enroll: "renew" }], ["phone.reading", { access: null, apk: "renew", enroll: "renew" }],
	["phone.scan", { apk: "qr", enroll: "renew" }], ["phone.app", { apk: "renew", enroll: "renew" }], ["phone.code", { enroll: "renew" }], ["phone.making", {}],
];

/** The pages of every state of /setup, by the state they are in. */
const PAGES: readonly (readonly [string, FakeDocument])[] = [
	...(Object.keys(STAGES) as LoginStage[]).map((stage) => [STAGES[stage].state, signInPage(stage)] as const),
	["accounts.methods", page(settings("accounts", false, ["div[data-part=login][data-stage=choose]", ["ul[data-part=methods]", ["button[data-option=one]"]]]))],
	["accounts.oneMore", oneMorePage(true, "failed")],
	["accounts.provider", page(settings("accounts", false, ...providers))], ["accounts.away", page(settings("accounts", false))],
	["accounts.reading", page(settings("accounts", false, ["div#accounts-body", ["p[data-part=loading]"]]))],
	["accounts.unread", page(settings("accounts", false, ["div#accounts-body", ["p[data-part=failure]"], ["button[data-action=retry]"]]))],
	...PHONE.map(([state, phone]) => [state, phonePage(phone)] as const),
	["done.ready", page(settings("done", true))], ["done.skipped", page(settings("done", false))],
];
const entries = (m: Modules) => m.guide.GUIDE["setup"]!;

/** The sentences that name a control by the word on it, with the dictionary rows of these words. */
const QUOTED: Readonly<Record<string, readonly string[]>> = {
	"accounts.starting.slow": ["accounts.login.cancel"], "accounts.waiting": ["accounts.login.done"], "accounts.waiting.slow": ["accounts.login.openAgain"], "accounts.ready": ["setup.next"],
	"phone.request": ["device.allow", "common.deny"], "phone.ready": ["setup.next"], "phone.access": ["settings.access.homeWifi", "settings.access.tailscale", "common.change"], "phone.later": ["setup.next"],
	"phone.scan.hint": ["settings.enroll.renew", "settings.enroll.title"], "phone.app.hint": ["settings.enroll.renew", "settings.enroll.title", "setup.next"], "done.skipped": ["setup.back"],
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "every state of /setup is found by what stands on the page, and the list holds no state that no page can be in", run: (m) => {
		for (const [state, doc] of PAGES) strictEqual(m.guide.stateOf(doc as unknown as Document, "setup"), state);
		deepStrictEqual([...new Set(PAGES.map(([state]) => state))].sort(), entries(m).map((entry) => entry.id).sort());
		// Another sign-in comes before the way on, and a usable account before the providers.
		strictEqual(m.guide.stateOf(signInPage("waiting", true) as unknown as Document, "setup"), "accounts.waiting");
		strictEqual(m.guide.stateOf(page(settings("accounts", true, ...providers)) as unknown as Document, "setup"), "accounts.ready");
	} },
	{ name: "where something went wrong, the bubble keeps off the line that says what, which is there to be read before the button is pressed", run: (m) => {
		for (const [state, line] of [["accounts.oneMore", '[data-part="one-more"] p'], ["accounts.oneMore", '[data-part="login-end-line"]'], ["accounts.failed", '[data-part="login-end-line"]'], ["accounts.unread", '[data-part="failure"]'], ["phone.denied", "#access-message"], ["phone.problem", "#access-message"]] as const) {
			const doc = PAGES.find(([name]) => name === state)![1], { clear } = m.guide.guideEntry("setup", state)!;
			ok(clear !== undefined && doc.querySelectorAll(clear).includes(doc.querySelector(line)!), state);
		}
	} },
	{ name: "while the sign-in address is to be opened, the bubble keeps off the numbered steps that say how the sign-in goes on", run: (m) => {
		const doc = PAGES.find(([name]) => name === "accounts.open")![1], { clear } = m.guide.guideEntry("setup", "accounts.open")!;
		ok(clear !== undefined && doc.querySelectorAll(clear).includes(doc.querySelector('[data-part="login-steps"]')!));
	} },
	{ name: "an account that GPT answers only after one more sign-in has that button as its next step: not while a sign-in runs, again after a cancel, and then the way on", run: (m) => {
		const state = (...at: Parameters<typeof oneMorePage>) => m.guide.stateOf(oneMorePage(...at) as unknown as Document, "setup");
		// The page as it is opened, after the first sign-in, and after one more that was cancelled or failed: its "Sign in again" would leave GPT silent.
		deepStrictEqual([state(true), state(true, "done"), state(true, "failed")], ["accounts.oneMore", "accounts.oneMore", "accounts.oneMore"]);
		for (const stage of ["starting", "choose", "open", "waiting", "ask", "other"] as const) {
			strictEqual(state(false, stage), STAGES[stage].state, stage);
			// A sign-in of the other provider leaves the block on the page and still comes first.
			strictEqual(state(true, stage, "anthropic-subscription"), STAGES[stage].state, stage);
		}
		// One more sign-in that ended well, and an account that never needed one.
		deepStrictEqual([state(false, "done"), state(false), state(false, "failed")], ["accounts.ready", "accounts.ready", "accounts.failed"]);
	} },
	{ name: "the sentence for the phone names the button of the app as a phone in that language shows it, and in Korean also as a phone in another language does", run: (m) => {
		const [, en, ko] = /"screens\.pair\.scan" to \("([^"]+)" to "([^"]+)"\)/.exec(readFileSync(join(ROOT, "android/core/src/main/kotlin/dev/zigmini/core/strings/ScreensStrings.kt"), "utf8"))!;
		ok(m.words.en["guide.setup.phone.enroll"]!.includes(`\u201c${en}\u201d`));
		ok(m.words.ko["guide.setup.phone.enroll"]!.includes(`\u201c${ko}\u201d(${en})`));
	} },
	{ name: "the states in which something ended well say so: a sign-in, a phone that connected, the whole setup", run: (m) => {
		deepStrictEqual(entries(m).filter((entry) => entry.ended === true).map((entry) => [entry.id, entry.kind]), [["accounts.ready", "press"], ["phone.ready", "press"], ["done.ready", "press"]]);
	} },
	{ name: "each wait of /setup that can take long says so after its own time, and no other state does", run: (m) => {
		deepStrictEqual(entries(m).filter((entry) => entry.slow !== undefined).map((entry) => [entry.id, entry.kind, entry.slow]), [
			["accounts.starting", "wait", 60_000], ["accounts.waiting", "wait", 180_000], ["accounts.reading", "wait", 60_000], ["phone.saving", "wait", 90_000], ["phone.reading", "wait", 60_000],
		]);
	} },
	{ name: "no step of /setup is without a state, also while it has nothing to show yet, and outside the steps there is none", run: (m) => {
		for (const step of m.steps) ok(m.guide.stateOf(page(settings(step.id, false)) as unknown as Document, "setup")?.startsWith(`${step.id}.`), step.id);
		strictEqual(m.guide.stateOf(page(["section#settings"]) as unknown as Document, "setup"), null);
	} },
	{ name: "a press shines on one control that is there, a wait on none, and each other state on something of the page", run: (m) => {
		for (const [state, doc] of PAGES) {
			const entry = m.guide.guideEntry("setup", state)!;
			if (entry.kind === "none") { ok((entry.why ?? "").length > 20, state); continue; }
			const lit = doc.querySelectorAll(entry.target!).filter((el) => !el.hidden);
			ok(lit.length > 0, state);
			const controls = lit.filter((el) => ["button", "a", "input"].includes(el.tag));
			if (entry.kind === "press") deepStrictEqual([lit.length, controls.length], [1, 1], state);
			if (entry.kind === "wait" || entry.kind === "read") strictEqual(controls.length, 0, state);
		}
		// Two sign-ins are equally right; the others stand in a list of their own.
		strictEqual(PAGES.find(([state]) => state === "accounts.provider")![1].querySelectorAll(m.guide.guideEntry("setup", "accounts.provider")!.target!).length, 2);
	} },
	{ name: "every state of the access method that the page can name is one the list looks for, but the one in which nothing is left to do", run: (m) => {
		const named = new Set([...m.app.matchAll(/markAccess\(([^;]*)\);/g)].flatMap(([, value]) => [...value!.matchAll(/"([a-z]+)"/g)].map(([, name]) => name!)));
		const listed = new Set(entries(m).flatMap((entry) => [...entry.when!.matchAll(/data-access="([a-z]+)"/g)].map(([, name]) => name!)));
		deepStrictEqual([...named].sort(), [...listed, "set"].sort());
	} },
	{ name: "the parts that the list looks for are parts of the real page: the ids in its markup, the classes in its script", run: (m) => {
		const text = entries(m).flatMap((entry) => [entry.when ?? "", entry.target ?? ""]).join(" ");
		const all = (pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map(([, name]) => name!))];
		const [ids, classes] = [all(/#([\w-]+)/g), all(/\.([a-z][\w-]+)/g)];
		ok(ids.length > 10 && classes.length > 2);
		deepStrictEqual(ids.filter((id) => !m.html.includes(`id="${id}"`)), []);
		deepStrictEqual(classes.filter((name) => !new RegExp(`"(?:[\\w-]+ )*${name}[ "]`).test(m.app)), []);
	} },
	{ name: "a sentence that names a control uses the word that stands on it, in both languages", run: (m) => {
		for (const [key, labels] of Object.entries(QUOTED)) for (const lang of ["en", "ko"] as const) for (const label of labels) {
			const word = m.words[lang][label];
			ok(word !== undefined && m.words[lang][`guide.setup.${key}`]!.includes(`\u201c${word}\u201d`), `${lang} ${key}: ${label}`);
		}
	} },
	{ name: "the guide follows the page: a new part and a changed attribute name the new state, the same state is not written again, and leaving the steps takes it away", run: (m) => {
		const doc = page(settings("accounts", false, ...providers));
		for (const [at, one] of doc.querySelectorAll("button").entries()) one.rect = { left: 400, top: 200 + at * 60, right: 500, bottom: 240 + at * 60 };
		const win = new FakeWindow(1000, 800);
		// Each observer hears what a browser tells it: the kinds of change it asked for, on its own element or, where it asked, below it.
		const watches: { readonly on: FakeEl; readonly options: MutationObserverInit; readonly tell: (records: { target: FakeEl }[]) => void }[] = [];
		Object.assign(win, { MutationObserver: class {
			readonly tell: (records: { target: FakeEl }[]) => void;
			constructor(tell: (records: { target: FakeEl }[]) => void) { this.tell = tell; }
			observe(on: FakeEl, options: MutationObserverInit) { watches.push({ on, options, tell: this.tell }); }
			disconnect() {}
		} });
		const changed = (target: FakeEl, kind: "attributes" | "childList") => {
			for (const { on, options, tell } of watches) if (options[kind] === true && (on === target || (options.subtree === true && on.contains(target)))) tell([{ target }]);
			win.flush();
		};
		const html = doc.createElement("html");
		html.setAttribute("lang", "en");
		const written: string[] = [];
		const set = html.setAttribute.bind(html);
		html.setAttribute = (name: string, value: string) => {
			set(name, value);
			if (name !== m.guide.GUIDE_STATE_ATTR) return;
			written.push(value);
			changed(html, "attributes");
		};
		Object.assign(doc, { documentElement: html, fonts: { ready: Promise.resolve() } });
		const guide = m.guide.watchGuide(doc as unknown as Document, win as unknown as Window & typeof globalThis, { page: "setup", say: (key) => m.words.en[key] ?? "", storage: new FakeStorage(), now: () => 0 });
		win.flush();
		strictEqual(guide.shown(), true, "the state the page begins in has its guide at once");
		const box = doc.querySelector("#settings")!;
		changed(box, "attributes");
		const root = doc.querySelector(`#${m.guide.GUIDE_ID}`)!;
		strictEqual(root.hasAttribute("data-ended"), false);
		box.setAttribute("data-ready", "true");
		changed(box, "attributes");
		changed(box, "attributes");
		deepStrictEqual([root.dataset["kind"], root.hasAttribute("data-ended")], ["press", true], "the way on after an end looks like an end");
		const panel = doc.createElement("div");
		panel.setAttribute("data-part", "login");
		panel.setAttribute("data-stage", "waiting");
		box.append(panel);
		changed(box, "childList");
		deepStrictEqual([root.dataset["kind"], root.hasAttribute("data-ended")], ["wait", false]);
		box.removeAttribute("data-step");
		changed(box, "attributes");
		deepStrictEqual([written, guide.shown()], [["accounts.provider", "accounts.ready", "accounts.waiting", ""], false]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	// The whole list: a region ends with its braces, and the list of one page stands in brackets.
	{ file: "web/setup-guide.js", anchor: "export const GUIDE = Object.freeze({" },
	{ file: "web/setup-guide.js", anchor: "export function stateOf(" },
	{ file: "web/setup-guide.js", anchor: "export function watchGuide(" },
];

export const load = async (_src: string, root: string): Promise<Modules> => {
	const base = existsSync(join(root, "web/setup-guide.js")) ? root : ROOT;
	const words = async (file: string) => (await import(join(base, "web/i18n", file))).default;
	// The rows of main.js and accounts.js are [key, English, Korean]; the other files hold one object for each language.
	const merged: { en: Record<string, string>; ko: Record<string, string> } = { en: {}, ko: {} };
	for (const file of ["main.js", "accounts.js", "setup-guide.js"]) {
		const strings = await words(file);
		Object.assign(merged.en, strings.en);
		Object.assign(merged.ko, strings.ko);
	}
	return { guide: await import(join(base, "web/setup-guide.js")), steps: (await import(join(base, "web/onboarding.js"))).SETUP_STEPS, words: merged, app: readFileSync(join(base, "web/app.js"), "utf8"), html: readFileSync(join(base, "web/index.html"), "utf8") };
};
