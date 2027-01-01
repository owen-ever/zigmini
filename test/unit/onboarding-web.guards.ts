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
/** The sections of the setup steps, in the order index.html holds them. */
const SECTIONS = ["accounts", "access-settings", "enroll", "app-download", "setup-done"] as const;

const event = (target: FakeNode, type = "click"): FakeEvent => ({ type, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });

async function press(node: FakeNode): Promise<void> {
	if (node.disabled || node.hidden) return;
	await node.onclick?.call(node, event(node));
}

/** The settings as index.html holds them: the five step sections with their parts, and the empty step list and summary the setup draws into. */
function page(m: Modules, pathname: string) {
	const document = new FakeDocument();
	const make = (tag: string, id: string) => Object.assign(document.createElement(tag), { id });
	const settings = make("section", "settings");
	const title = make("h2", "settings-title");
	title.setAttribute("data-i18n", "settings.title");
	title.textContent = "Settings";
	const sections = new Map(SECTIONS.map((id) => [id as string, make("section", id)]));
	for (const [id, section] of sections) section.append(make("div", `${id}-label`), make("div", `${id}-card`));
	const [steps, intro, foot, count, summary] = [["nav", "setup-steps"], ["p", "setup-intro"], ["footer", "setup-foot"], ["span", "setup-count"], ["ul", "setup-summary"]].map(([tag, id]) => make(tag!, id!)) as [FakeNode, FakeNode, FakeNode, FakeNode, FakeNode];
	const [back, skip, next] = ["setup-back", "setup-skip", "setup-next"].map((id) => make("button", id)) as [FakeNode, FakeNode, FakeNode];
	for (const node of [steps, intro, foot, skip]) node.hidden = true;
	settings.append(steps, title, intro, ...sections.values(), foot);
	foot.append(count, back, skip, next);
	sections.get("setup-done")!.append(summary);
	document.body.append(settings);
	const visits: string[] = [], logos: FakeNode[] = [];
	let opened = 0;
	const setup = m.onboarding.mountSetup({
		pathname, navigate: (path) => { visits.push(path); }, open: () => { opened += 1; }, document, settings, title, intro, foot, count, back, skip, next, steps, summary,
		logo: (brand) => { logos.push(brand); }, section: (id) => sections.get(id)!,
	});
	const current = () => SECTIONS.filter((id) => sections.get(id)!.classList.contains("setup-current"));
	const buttons = () => ({ back: !back.hidden, skip: !skip.hidden, next: !next.disabled, nextKey: next.getAttribute("data-i18n"), nextText: next.textContent });
	/** What the settings hold from top to bottom, and what stands in each step section. */
	const layout = () => ({ settings: settings.children.map((node) => node.id), parts: SECTIONS.map((id) => sections.get(id)!.children.map((node) => node.id)) });
	/** The step list as drawn: each group's name and its rows (text, classes, aria-current, aria-label). */
	const list = () => steps.querySelectorAll("ol").map((group) => ({
		name: steps.querySelector(`#${group.getAttribute("aria-labelledby")}`)?.textContent ?? null,
		rows: group.children.map((row) => [row.textContent, row.className, row.getAttribute("aria-current"), row.getAttribute("aria-label")]),
	}));
	/** The summary of the last step as drawn: each row's kind and sentence. */
	const said = () => summary.children.map((row) => [row.className, row.textContent]);
	return { setup, settings, title, intro, foot, count, back, skip, next, steps, summary, sections, visits, logos, opened: () => opened, current, buttons, layout, list, said };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "steps-setup-mode-is-the-setup-path-alone-and-the-steps-are-accounts-phone-done", run: ({ onboarding: m }) => {
		strictEqual(m.SETUP_PATH, "/setup");
		deepStrictEqual(["/setup", "/", "", "/setup/", "/setup/x", "/settings", "setup"].map(m.setupWanted), [true, false, false, false, false, false, false]);
		// Bug 759: the phone step reads top-down: how the phone connects, the app to download, the enrollment with it.
		deepStrictEqual(m.SETUP_STEPS.map((step) => [step.id, [...step.sections]]), [["accounts", ["accounts"]], ["phone", ["access-settings", "app-download", "enroll"]], ["done", ["setup-done"]]]);
		deepStrictEqual([...m.INSTALL_STEPS], ["language", "consent", "license", "install", "start"]);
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
		deepStrictEqual(m.setupView(0, false), { step: "accounts", sections: ["accounts"], count: t("setup.count", { n: 1, total: 3 }), title: "setup.title.accounts", intro: "setup.intro.accounts",
			back: false, skip: true, next: false, nextKey: "setup.next", finish: false });
		deepStrictEqual(m.setupView(0, true), { step: "accounts", sections: ["accounts"], count: t("setup.count", { n: 1, total: 3 }), title: "setup.title.accounts", intro: "setup.intro.accounts",
			back: false, skip: false, next: true, nextKey: "setup.next", finish: false });
		deepStrictEqual(m.setupView(1, false), { step: "phone", sections: ["access-settings", "app-download", "enroll"], count: t("setup.count", { n: 2, total: 3 }), title: "setup.title.phone", intro: "setup.intro.phone",
			back: true, skip: false, next: true, nextKey: "setup.next", finish: false });
		deepStrictEqual(m.setupView(1, true), m.setupView(1, false));
		// The last step's line under the title says whether zigmini can answer yet.
		deepStrictEqual(m.setupView(2, false), { step: "done", sections: ["setup-done"], count: t("setup.count", { n: 3, total: 3 }), title: "setup.title.done", intro: "setup.done.skipped",
			back: true, skip: false, next: true, nextKey: "setup.finish", finish: true });
		strictEqual(m.setupView(2, true).intro, "setup.done.ready");
		// Every key a view, the step list and the summary name has its own text in both languages.
		const keys = ["setup.next", "setup.finish", "setup.back", "setup.skip", "setup.done.ready", "setup.done.skipped", "setup.intro.accounts", "setup.intro.phone",
			"setup.steps.label", "setup.steps.done", "setup.steps.skipped", "setup.group.install", "setup.group.setup",
			...m.INSTALL_STEPS.map((id) => `setup.step.${id}`), ...m.SETUP_STEPS.flatMap((step) => [`setup.step.${step.id}`, `setup.title.${step.id}`]),
			"setup.done.accounts.named", "setup.done.accounts.ready", "setup.done.accounts.skipped", "setup.done.phone.one", "setup.done.phone.many", "setup.done.phone.none"];
		for (const key of keys) {
			const texts = (["en", "ko"] as const).map((lang) => { i18n.setLanguage(lang, null); return i18n.t(key); });
			i18n.setLanguage("en", null);
			ok(texts.every((text) => text !== key && text.trim() !== ""), key);
			notStrictEqual(texts[0], texts[1], key);
		}
		notStrictEqual(t("setup.count", { n: 1, total: 3 }), t("setup.count", { n: 2, total: 3 }));
	} },
	{ name: "list-the-steps-of-the-bootstrap-page-are-done-and-a-setup-step-behind-is-done-only-with-what-it-sets-up", run: ({ onboarding: m }) => {
		const first = m.setupSteps(0, { ready: false, phones: null });
		deepStrictEqual(first.map((group) => [group.key, group.steps.map((step) => step.key)]), [["setup.group.install", m.INSTALL_STEPS.map((id) => `setup.step.${id}`)], ["setup.group.setup", m.SETUP_STEPS.map((step) => `setup.step.${step.id}`)]]);
		const kinds = (at: number, ready: boolean, phones: number | null) => m.setupSteps(at, { ready, phones }).map((group) => group.steps.map((step) => step.kind));
		const behind = ["done", "done", "done", "done", "done"];
		deepStrictEqual([kinds(0, false, null), kinds(0, true, 2)], [[behind, ["current", "", ""]], [behind, ["current", "", ""]]]);
		deepStrictEqual([kinds(1, true, null)[1], kinds(1, false, 2)[1]], [["done", "current", ""], ["skipped", "current", ""]]);
		// A phone counts when the page knows of at least one; an unknown number and zero both mean none.
		deepStrictEqual([kinds(2, true, 1), kinds(2, true, 0), kinds(2, true, null), kinds(2, false, 3), kinds(2, false, 0)].map((groups) => groups[1]),
			[["done", "done", "current"], ["done", "skipped", "current"], ["done", "skipped", "current"], ["skipped", "done", "current"], ["skipped", "skipped", "current"]]);
		deepStrictEqual(kinds(2, false, null)[0], behind);
	} },
	{ name: "summary-the-last-step-says-what-the-page-read-and-nothing-else", run: ({ onboarding: m, i18n }) => {
		const { t } = i18n;
		// Nothing is known of phones until the page read them, so no phone row stands for a guess.
		deepStrictEqual(m.setupSummary({ ready: false, names: [], phones: null }), [{ kind: "skipped", key: "setup.done.accounts.skipped", params: {} }]);
		deepStrictEqual(m.setupSummary({ ready: true, names: ["Claude", "ChatGPT"], phones: 2 }),
			[{ kind: "done", key: "setup.done.accounts.named", params: { names: "Claude, ChatGPT" } }, { kind: "done", key: "setup.done.phone.many", params: { count: 2 } }]);
		deepStrictEqual(m.setupSummary({ ready: true, names: [], phones: 1 }), [{ kind: "done", key: "setup.done.accounts.ready", params: { names: "" } }, { kind: "done", key: "setup.done.phone.one", params: { count: 1 } }]);
		deepStrictEqual(m.setupSummary({ ready: true, names: ["Claude"], phones: 0 })[1], { kind: "skipped", key: "setup.done.phone.none", params: {} });
		// Without a usable account no provider is named, whatever names came along.
		deepStrictEqual(m.setupSummary({ ready: false, names: ["Claude"], phones: null }).map((row) => row.key), ["setup.done.accounts.skipped"]);
		// The sentences carry what was read: the names and the number.
		ok(t("setup.done.accounts.named", { names: "Claude, ChatGPT" }).includes("Claude, ChatGPT"));
		ok(t("setup.done.phone.many", { count: 12 }).includes("12"));
	} },
	{ name: "mount-outside-setup-the-settings-stay-as-they-are", run: async (m) => {
		const p = page(m, "/");
		const before = p.layout();
		strictEqual(p.setup.active, false);
		p.setup.start();
		p.setup.status({ ready: true, providers: [{ name: "Claude", state: "ok" }] });
		p.setup.phones(2);
		p.setup.closed();
		await press(p.next);
		deepStrictEqual([p.settings.className, p.title.getAttribute("data-i18n"), p.title.textContent, p.steps.hidden, p.intro.hidden, p.foot.hidden, p.current(), p.opened(), p.visits, p.next.getAttribute("data-i18n"), p.next.getAttribute("data-action"), p.list(), p.said()],
			["", "settings.title", "Settings", true, true, true, [], 0, [], null, null, [], []]);
		deepStrictEqual(p.layout(), before);
	} },
	{ name: "mount-setup-opens-the-settings-on-the-accounts-step-with-its-title-and-puts-the-enrollment-behind-the-app", run: async (m) => {
		const { t } = m.i18n;
		const p = page(m, "/setup");
		const before = p.layout();
		strictEqual(p.setup.active, true);
		// Before start the page is untouched (app.js starts the setup after it has drawn the page).
		deepStrictEqual([p.settings.className, p.steps.hidden, p.foot.hidden, p.opened(), p.current(), p.list()], ["", true, true, 0, [], []]);
		// What arrives before the start is kept, not drawn.
		p.setup.status({ ready: false });
		p.setup.phones(1);
		deepStrictEqual([p.current(), p.list(), p.said()], [[], [], []]);
		p.setup.start();
		deepStrictEqual([p.settings.classList.contains("onboarding"), p.title.getAttribute("data-i18n"), p.title.textContent, p.opened(), p.steps.hidden, p.foot.hidden, p.intro.hidden],
			[true, "setup.title.accounts", t("setup.title.accounts"), 1, false, false, false]);
		deepStrictEqual([p.current(), p.count.textContent, p.intro.getAttribute("data-i18n"), p.intro.textContent], [["accounts"], t("setup.count", { n: 1, total: 3 }), "setup.intro.accounts", t("setup.intro.accounts")]);
		// Without a usable account: Next is off and the explicit "Skip for now" is the way on.
		deepStrictEqual(p.buttons(), { back: false, skip: true, next: false, nextKey: "setup.next", nextText: t("setup.next") });
		// Work 47ca2c5d: the next step of setup carries a hook a guide can find; it is the way on whenever it is not disabled.
		strictEqual(p.next.getAttribute("data-action"), "setup-next");
		p.setup.status({ ready: true });
		deepStrictEqual([p.next.getAttribute("data-action"), p.next.disabled], ["setup-next", false]);
		p.setup.status({ ready: false });
		// Bug 759: the enrollment stands behind the app it is done with, for the keyboard and a screen reader too; no part moves.
		const { settings, parts } = before, from = settings.indexOf("enroll");
		deepStrictEqual(p.layout(), { settings: [...settings.slice(0, from), "app-download", "enroll", ...settings.slice(from + 2)], parts });
		deepStrictEqual(p.visits, []);
	} },
	{ name: "mount-the-step-list-is-a-list-of-names-with-one-current-step-and-no-control", run: async (m) => {
		const { t } = m.i18n;
		const p = page(m, "/setup");
		p.setup.start();
		const behind = { name: t("setup.group.install"), rows: m.onboarding.INSTALL_STEPS.map((id) => [t(`setup.step.${id}`), "done", null, t("setup.steps.done", { name: t(`setup.step.${id}`) })]) };
		const [accounts, phone, done] = m.onboarding.SETUP_STEPS.map((step) => t(`setup.step.${step.id}`)) as [string, string, string];
		// The text of a row is the step's name alone, like on the bootstrap page; the stylesheet draws the number and the check.
		deepStrictEqual(p.list(), [behind, { name: t("setup.group.setup"), rows: [[accounts, "current glass main", "step", null], [phone, "", null, null], [done, "", null, null]] }]);
		deepStrictEqual([p.steps.children.map((node) => [node.tagName, node.className]), p.steps.querySelectorAll("div").map((node) => node.className)],
			[[["div", "setup-brand"], ["div", "setup-groups"]], ["setup-brand", "setup-groups", "setup-group", "setup-group"]]);
		// The logo is drawn beside the name once; the steps drawn later leave it alone.
		const [brand] = p.steps.children as [FakeNode];
		deepStrictEqual([brand.children.map((node) => [node.className, node.textContent]), p.logos.length, p.logos[0] === brand], [[["logo-name", "zigmini"]], 1, true]);
		deepStrictEqual([p.steps.querySelectorAll("ol").map((group) => group.className), p.steps.querySelectorAll("button").length, p.steps.querySelectorAll("a").length, p.steps.querySelectorAll("li").filter((row) => row.onclick !== null || row.tabIndex !== -1).length],
			[["setup-list", "setup-list"], 0, 0, 0]);
		await press(p.skip);
		deepStrictEqual(p.list()[1]!.rows, [[accounts, "skipped", null, t("setup.steps.skipped", { name: accounts })], [phone, "current glass main", "step", null], [done, "", null, null]]);
		// An account that signs in while a later step shows turns its row to done at once.
		p.setup.status({ ready: true, providers: [{ name: "Claude", state: "ok" }] });
		deepStrictEqual(p.list()[1]!.rows[0], [accounts, "done", null, t("setup.steps.done", { name: accounts })]);
		p.setup.phones(1);
		await press(p.next);
		deepStrictEqual(p.list()[1]!.rows.map((row) => [row[1], row[2]]), [["done", null], ["done", null], ["current glass main", "step"]]);
		p.setup.phones(0);
		strictEqual(p.list()[1]!.rows[1]![1], "skipped");
		// Each drawing replaces the last: two lists of eight rows, however often the page draws.
		deepStrictEqual([p.steps.children.length, p.steps.querySelectorAll("ol").length, p.steps.querySelectorAll("li").length, p.list()[0], p.steps.children[0] === brand, p.logos.length], [2, 2, 8, behind, true, 1]);
	} },
	{ name: "mount-the-last-step-names-the-signed-in-accounts-and-counts-the-phones-the-page-read", run: async (m) => {
		const { t } = m.i18n;
		const p = page(m, "/setup");
		p.setup.start();
		deepStrictEqual(p.said(), [["skipped", t("setup.done.accounts.skipped")]]);
		p.setup.status({ ready: true, providers: [{ name: "Claude", state: "ok" }, { name: "ChatGPT", state: "none" }, { name: "Other", state: "needs_attention" }] });
		deepStrictEqual(p.said(), [["done", t("setup.done.accounts.named", { names: "Claude" })]]);
		p.setup.phones(0);
		deepStrictEqual(p.said()[1], ["skipped", t("setup.done.phone.none")]);
		p.setup.phones(1);
		deepStrictEqual(p.said()[1], ["done", t("setup.done.phone.one", { count: 1 })]);
		p.setup.phones(3);
		deepStrictEqual(p.said()[1], ["done", t("setup.done.phone.many", { count: 3 })]);
		p.setup.status({ ready: true, providers: [{ name: "Claude", state: "ok" }, { name: "ChatGPT", state: "ok" }] });
		deepStrictEqual(p.said()[0], ["done", t("setup.done.accounts.named", { names: "Claude, ChatGPT" })]);
		// A status that names no provider still says that an account is signed in, and one that needs a new sign-in is not one.
		p.setup.status({ ready: true });
		deepStrictEqual(p.said()[0], ["done", t("setup.done.accounts.ready")]);
		p.setup.status({ ready: false, providers: [{ name: "Claude", state: "needs_attention" }] });
		deepStrictEqual([p.said()[0], p.summary.children.length, p.summary.children.map((row) => row.tagName)], [["skipped", t("setup.done.accounts.skipped")], 2, ["li", "li"]]);
	} },
	{ name: "mount-without-an-account-skip-for-now-walks-accounts-then-phone-then-done-and-the-last-button-leads-home", run: async (m) => {
		const { t } = m.i18n;
		const p = page(m, "/setup");
		p.setup.start();
		p.setup.status({ ready: false });
		const seen = () => [p.current(), p.count.textContent, p.title.getAttribute("data-i18n"), p.intro.getAttribute("data-i18n")];
		deepStrictEqual(seen(), [["accounts"], t("setup.count", { n: 1, total: 3 }), "setup.title.accounts", "setup.intro.accounts"]);
		await press(p.skip);
		deepStrictEqual([...seen(), p.next.className], [["access-settings", "enroll", "app-download"], t("setup.count", { n: 2, total: 3 }), "setup.title.phone", "setup.intro.phone", ""]);
		await press(p.next);
		// Only the button that leaves setup is marked for its icon.
		deepStrictEqual([...seen(), p.next.getAttribute("data-i18n"), p.next.className], [["setup-done"], t("setup.count", { n: 3, total: 3 }), "setup.title.done", "setup.done.skipped", "setup.finish", "setup-finish"]);
		await press(p.back);
		strictEqual(p.next.className, "");
		await press(p.next);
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
		deepStrictEqual([p.current(), p.count.textContent, p.title.textContent, p.intro.getAttribute("data-i18n"), p.title.focused], [["access-settings", "enroll", "app-download"], t("setup.count", { n: 2, total: 3 }), t("setup.title.phone"), "setup.intro.phone", true]);
		deepStrictEqual(p.buttons(), { back: true, skip: false, next: true, nextKey: "setup.next", nextText: t("setup.next") });
		await press(p.next);
		deepStrictEqual([p.current(), p.buttons(), p.title.textContent, p.intro.getAttribute("data-i18n"), p.intro.textContent],
			[["setup-done"], { back: true, skip: false, next: true, nextKey: "setup.finish", nextText: t("setup.finish") }, t("setup.title.done"), "setup.done.skipped", t("setup.done.skipped")]);
		// An account signed in meanwhile (the section reported a new status) changes the closing line at once.
		p.setup.status({ ready: true });
		deepStrictEqual([p.intro.getAttribute("data-i18n"), p.intro.textContent], ["setup.done.ready", t("setup.done.ready")]);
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
		deepStrictEqual([p.count.textContent, p.current(), p.list()], ["", [], []]);
		p.setup.start();
		const drawn = () => [p.count.textContent, p.intro.textContent, p.next.textContent, p.title.textContent, p.list()[0]!.name, p.list()[1]!.rows[0]![0], p.list()[0]!.rows[0]![3], p.said()[0]![1]];
		const english = drawn();
		m.i18n.setLanguage("ko", null);
		try {
			const korean = drawn();
			const { t } = m.i18n;
			deepStrictEqual(korean, [t("setup.count", { n: 1, total: 3 }), t("setup.intro.accounts"), t("setup.next"), t("setup.title.accounts"), t("setup.group.install"), t("setup.step.accounts"),
				t("setup.steps.done", { name: t("setup.step.language") }), t("setup.done.accounts.skipped")]);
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
	{ file: "web/onboarding.js", anchor: "export function setupSteps(" },
	{ file: "web/onboarding.js", anchor: "export function setupSummary(" },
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
