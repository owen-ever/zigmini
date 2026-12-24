import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type * as WebI18n from "../../web/i18n.js";
import type * as OnboardingWeb from "../../web/onboarding.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeEvent, type FakeNode } from "./agent-tool-web.guards.ts";

// Web onboarding todo 7: mutation guard tests for the setup steps of /setup (web/onboarding.js).
// They take the modules as a parameter so the mutation run can execute them against a mutated copy. Expected texts are
// read from the dictionary.

export interface Modules {
	readonly onboarding: typeof OnboardingWeb;
	readonly i18n: typeof WebI18n;
	/** The text of web/onboarding.js. */
	readonly source: string;
}

const ROOT = join(import.meta.dir, "../..");
const SECTIONS = ["accounts", "enroll", "app-download", "setup-done"] as const;

const event = (target: FakeNode, type = "click"): FakeEvent => ({ type, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });

async function press(node: FakeNode): Promise<void> {
	if (node.disabled || node.hidden) return;
	await node.onclick?.call(node, event(node));
}

/** The settings dialog as index.html holds it: the four step sections, and the access block at the end of #enroll. */
function page(m: Modules, pathname: string) {
	const document = new FakeDocument();
	const make = (tag: string, id: string) => Object.assign(document.createElement(tag), { id });
	const settings = make("aside", "settings");
	const title = make("h2", "settings-title");
	title.setAttribute("data-i18n", "settings.title");
	title.textContent = "Settings";
	const sections = new Map(SECTIONS.map((id) => [id as string, make("section", id)]));
	const enroll = sections.get("enroll")!;
	const enrollParts = ["enroll-label", "enroll-qr", "enroll-message", "enroll-actions", "devices-label", "device-list"].map((id) => make("div", id));
	const access = ["access-label", "access-current", "access-form", "access-message"].map((id) => make("div", id));
	enroll.append(...enrollParts, ...access);
	const download = sections.get("app-download")!;
	const downloadParts = ["apk-label", "apk-qr", "apk-actions", "apk-message"].map((id) => make("div", id));
	download.append(...downloadParts);
	const [intro, foot, count, back, skip, next, doneLine] = ["setup-intro", "setup-foot", "setup-count", "setup-back", "setup-skip", "setup-next", "setup-done-line"].map((id) => make(id.endsWith("foot") ? "footer" : "button", id)) as [FakeNode, FakeNode, FakeNode, FakeNode, FakeNode, FakeNode, FakeNode];
	intro.hidden = true;
	foot.hidden = true;
	skip.hidden = true;
	settings.append(title, intro, ...sections.values(), foot);
	foot.append(count, back, skip, next);
	sections.get("setup-done")!.append(doneLine);
	document.body.append(settings);
	const visits: string[] = [];
	let opened = 0;
	const setup = m.onboarding.mountSetup({
		pathname, navigate: (path) => { visits.push(path); }, open: () => { opened += 1; }, settings, title, intro, foot, count, back, skip, next, doneLine,
		section: (id) => sections.get(id)!, access,
	});
	const current = () => SECTIONS.filter((id) => sections.get(id)!.classList.contains("setup-current"));
	const buttons = () => ({ back: !back.hidden, skip: !skip.hidden, next: !next.disabled, nextKey: next.getAttribute("data-i18n"), nextText: next.textContent });
	/** What the settings hold from top to bottom: the sections, and what stands in the two sections of the phone step. */
	const layout = () => ({ sections: settings.children.filter((node) => SECTIONS.includes(node.id as (typeof SECTIONS)[number])).map((node) => node.id), enroll: enroll.children, download: download.children });
	return { setup, settings, title, intro, foot, count, back, skip, next, doneLine, enrollParts, downloadParts, access, sections, visits, opened: () => opened, current, buttons, layout };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "steps-setup-mode-is-the-setup-path-alone-and-the-steps-are-accounts-phone-done", run: ({ onboarding: m }) => {
		strictEqual(m.SETUP_PATH, "/setup");
		deepStrictEqual(["/setup", "/", "", "/setup/", "/setup/x", "/settings", "setup"].map(m.setupWanted), [true, false, false, false, false, false, false]);
		deepStrictEqual(m.SETUP_STEPS.map((step) => [step.id, [...step.sections]]), [["accounts", ["accounts"]], ["phone", ["app-download", "enroll"]], ["done", ["setup-done"]]]);
	} },
	{ name: "steps-the-accounts-step-goes-on-with-a-usable-account-or-an-explicit-skip-and-no-other-step-is-gated", run: ({ onboarding: m }) => {
		const table: readonly [number, OnboardingWeb.SetupAction, boolean, number][] = [
			[0, "next", false, 0], [0, "next", true, 1], [0, "skip", false, 1], [0, "skip", true, 0],
			[1, "next", false, 2], [1, "next", true, 2], [1, "skip", false, 1], [1, "skip", true, 1], [1, "back", false, 0], [1, "back", true, 0],
			[2, "skip", false, 2], [2, "skip", true, 2], [2, "back", false, 1], [2, "back", true, 1],
		];
		for (const [at, action, ready, next] of table) strictEqual(m.setupTransition(at, action, ready), next, `${at} ${action} ${ready}`);
	} },
	{ name: "steps-the-view-offers-skip-only-while-the-accounts-step-waits-and-finish-on-the-last-step", run: ({ onboarding: m, i18n }) => {
		const { t } = i18n;
		deepStrictEqual(m.setupView(0, false), { step: "accounts", sections: ["accounts"], count: t("setup.count", { n: 1, total: 3 }), intro: "setup.intro.accounts",
			back: false, skip: true, next: false, nextKey: "setup.next", finish: false, doneKey: "setup.done.skipped" });
		deepStrictEqual(m.setupView(0, true), { step: "accounts", sections: ["accounts"], count: t("setup.count", { n: 1, total: 3 }), intro: "setup.intro.accounts",
			back: false, skip: false, next: true, nextKey: "setup.next", finish: false, doneKey: "setup.done.ready" });
		deepStrictEqual(m.setupView(1, false), { step: "phone", sections: ["app-download", "enroll"], count: t("setup.count", { n: 2, total: 3 }), intro: "setup.intro.phone",
			back: true, skip: false, next: true, nextKey: "setup.next", finish: false, doneKey: "setup.done.skipped" });
		deepStrictEqual(m.setupView(1, true), { step: "phone", sections: ["app-download", "enroll"], count: t("setup.count", { n: 2, total: 3 }), intro: "setup.intro.phone",
			back: true, skip: false, next: true, nextKey: "setup.next", finish: false, doneKey: "setup.done.ready" });
		deepStrictEqual(m.setupView(2, false), { step: "done", sections: ["setup-done"], count: t("setup.count", { n: 3, total: 3 }), intro: "setup.intro.done",
			back: true, skip: false, next: true, nextKey: "setup.finish", finish: true, doneKey: "setup.done.skipped" });
		strictEqual(m.setupView(2, true).doneKey, "setup.done.ready");
		// Every key a view names has its own text in both languages.
		const keys = ["setup.title", "setup.next", "setup.finish", "setup.back", "setup.skip", "setup.done.ready", "setup.done.skipped", ...m.SETUP_STEPS.map((step) => `setup.intro.${step.id}`)];
		for (const key of keys) {
			const texts = (["en", "ko"] as const).map((lang) => { i18n.setLanguage(lang, null); return i18n.t(key); });
			i18n.setLanguage("en", null);
			ok(texts.every((text) => text !== key && text.trim() !== ""), key);
			notStrictEqual(texts[0], texts[1], key);
		}
		notStrictEqual(t("setup.count", { n: 1, total: 3 }), t("setup.count", { n: 2, total: 3 }));
	} },
	{ name: "mount-outside-setup-the-settings-stay-as-they-are", run: async (m) => {
		const p = page(m, "/");
		strictEqual(p.setup.active, false);
		p.setup.start();
		p.setup.status({ ready: true });
		p.setup.closed();
		await press(p.next);
		deepStrictEqual([p.settings.className, p.title.getAttribute("data-i18n"), p.title.textContent, p.intro.hidden, p.foot.hidden, p.current(), p.opened(), p.visits, p.next.getAttribute("data-i18n")],
			["", "settings.title", "Settings", true, true, [], 0, [], null]);
		deepStrictEqual(p.layout(), { sections: [...SECTIONS], enroll: [...p.enrollParts, ...p.access], download: p.downloadParts });
	} },
	{ name: "mount-setup-opens-the-settings-on-the-accounts-step-with-the-access-choice-ahead-of-both-qrs", run: async (m) => {
		const { t } = m.i18n;
		const p = page(m, "/setup");
		strictEqual(p.setup.active, true);
		// Before start the page is untouched (app.js starts the setup after it has drawn the page).
		deepStrictEqual([p.settings.className, p.foot.hidden, p.opened(), p.current()], ["", true, 0, []]);
		// A status that arrives before the start is kept, not drawn.
		p.setup.status({ ready: false });
		deepStrictEqual(p.current(), []);
		p.setup.start();
		deepStrictEqual([p.settings.classList.contains("onboarding"), p.title.getAttribute("data-i18n"), p.title.textContent, p.opened(), p.foot.hidden, p.intro.hidden],
			[true, "setup.title", t("setup.title"), 1, false, false]);
		deepStrictEqual([p.current(), p.count.textContent, p.intro.getAttribute("data-i18n"), p.intro.textContent], [["accounts"], t("setup.count", { n: 1, total: 3 }), "setup.intro.accounts", t("setup.intro.accounts")]);
		// Without a usable account: Next is off and the explicit "Skip for now" is the way on.
		deepStrictEqual(p.buttons(), { back: false, skip: true, next: false, nextKey: "setup.next", nextText: t("setup.next") });
		// Bug 759: the phone step reads top-down: choose how the phone connects, download the app, enroll with it. Moved nodes keep their own order.
		deepStrictEqual(p.layout(), { sections: ["accounts", "app-download", "enroll", "setup-done"], enroll: p.enrollParts, download: [...p.access, ...p.downloadParts] });
		deepStrictEqual(p.visits, []);
	} },
	{ name: "mount-without-an-account-skip-for-now-walks-accounts-then-phone-then-done-and-the-last-button-leads-home", run: async (m) => {
		const { t } = m.i18n;
		const p = page(m, "/setup");
		p.setup.start();
		p.setup.status({ ready: false });
		const seen = () => [p.current(), p.count.textContent, p.intro.getAttribute("data-i18n")];
		deepStrictEqual(seen(), [["accounts"], t("setup.count", { n: 1, total: 3 }), "setup.intro.accounts"]);
		await press(p.skip);
		deepStrictEqual(seen(), [["enroll", "app-download"], t("setup.count", { n: 2, total: 3 }), "setup.intro.phone"]);
		await press(p.next);
		deepStrictEqual([...seen(), p.doneLine.getAttribute("data-i18n"), p.next.getAttribute("data-i18n")], [["setup-done"], t("setup.count", { n: 3, total: 3 }), "setup.intro.done", "setup.done.skipped", "setup.finish"]);
		deepStrictEqual(p.visits, []);
		await press(p.next);
		deepStrictEqual([p.visits, p.current()], [["/"], ["setup-done"]]);
	} },
	{ name: "mount-the-steps-walk-forward-and-back-one-section-group-at-a-time-and-finish-leaves-setup", run: async (m) => {
		const { t } = m.i18n;
		const p = page(m, "/setup");
		p.setup.start();
		// Next is disabled; even a press that arrives changes nothing.
		await p.next.onclick?.call(p.next, event(p.next));
		deepStrictEqual([p.current(), p.visits], [["accounts"], []]);
		p.title.focused = false;
		await press(p.skip);
		deepStrictEqual([p.current(), p.count.textContent, p.intro.getAttribute("data-i18n"), p.title.focused], [["enroll", "app-download"], t("setup.count", { n: 2, total: 3 }), "setup.intro.phone", true]);
		deepStrictEqual(p.buttons(), { back: true, skip: false, next: true, nextKey: "setup.next", nextText: t("setup.next") });
		await press(p.next);
		deepStrictEqual([p.current(), p.buttons(), p.doneLine.getAttribute("data-i18n"), p.doneLine.textContent],
			[["setup-done"], { back: true, skip: false, next: true, nextKey: "setup.finish", nextText: t("setup.finish") }, "setup.done.skipped", t("setup.done.skipped")]);
		// An account signed in meanwhile (the section reported a new status) changes the closing line at once.
		p.setup.status({ ready: true });
		deepStrictEqual([p.doneLine.getAttribute("data-i18n"), p.doneLine.textContent], ["setup.done.ready", t("setup.done.ready")]);
		await press(p.back);
		await press(p.back);
		// Back on the first step with an account: Next is on and the skip is gone.
		deepStrictEqual([p.current(), p.buttons()], [["accounts"], { back: false, skip: false, next: true, nextKey: "setup.next", nextText: t("setup.next") }]);
		// A hidden skip that is still pressed does nothing.
		await p.skip.onclick?.call(p.skip, event(p.skip));
		deepStrictEqual(p.current(), ["accounts"]);
		p.setup.status({ ready: false });
		deepStrictEqual(p.buttons(), { back: false, skip: true, next: false, nextKey: "setup.next", nextText: t("setup.next") });
		p.setup.status({ ready: true });
		for (let step = 0; step < 2; step += 1) await press(p.next);
		deepStrictEqual([p.current(), p.visits], [["setup-done"], []]);
		await press(p.next);
		deepStrictEqual(p.visits, ["/"]);
	} },
	{ name: "mount-closing-the-settings-during-setup-leaves-setup-and-a-language-change-redraws-the-step", run: async (m) => {
		const p = page(m, "/setup");
		// Closed before the start (never in setup): nothing happens.
		p.setup.closed();
		deepStrictEqual(p.visits, []);
		m.i18n.setLanguage("ko", null);
		m.i18n.setLanguage("en", null);
		deepStrictEqual([p.count.textContent, p.current()], ["", []]);
		p.setup.start();
		const english = [p.count.textContent, p.intro.textContent, p.next.textContent, p.title.textContent];
		m.i18n.setLanguage("ko", null);
		try {
			const korean = [p.count.textContent, p.intro.textContent, p.next.textContent, p.title.textContent];
			deepStrictEqual(korean, [m.i18n.t("setup.count", { n: 1, total: 3 }), m.i18n.t("setup.intro.accounts"), m.i18n.t("setup.next"), m.i18n.t("setup.title")]);
			for (const [index, text] of korean.entries()) notStrictEqual(text, english[index], `text ${index} kept its English form`);
		} finally {
			m.i18n.setLanguage("en", null);
		}
		p.setup.closed();
		deepStrictEqual(p.visits, ["/"]);
	} },
	{ name: "source-the-module-keeps-nothing-in-storage-writes-no-markup-and-logs-nothing", run: ({ source }) => {
		for (const banned of ["localStorage", "sessionStorage", "indexedDB", "document.cookie", "innerHTML", "outerHTML", "insertAdjacentHTML", "console."]) ok(!source.includes(banned), banned);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/onboarding.js", anchor: "export function setupWanted(" },
	{ file: "web/onboarding.js", anchor: "function gated(" },
	{ file: "web/onboarding.js", anchor: "export function setupTransition(" },
	{ file: "web/onboarding.js", anchor: "export function setupView(" },
	{ file: "web/onboarding.js", anchor: "export function mountSetup(" },
];

/** web/onboarding.js with the i18n runtime of a mutant tree the suite prepared (`<root>/onboarding.js`), else the repository's. */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const web = existsSync(join(root, "onboarding.js")) ? root : join(ROOT, "web");
	const i18n: typeof WebI18n = await import(join(web, "i18n.js"));
	const onboarding: typeof OnboardingWeb = await import(join(web, "onboarding.js"));
	i18n.setLanguage("en", null);
	return { onboarding, i18n, source: readFileSync(join(web, "onboarding.js"), "utf8") };
};
