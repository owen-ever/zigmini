import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type * as WebI18n from "../../web/i18n.js";
import type * as OnboardingWeb from "../../web/onboarding.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeEvent, type FakeNode } from "./agent-tool-web.guards.ts";

// Web onboarding todo 7: mutation guard tests for the setup steps of /setup and the Notion token field (web/onboarding.js).
// They take the modules as a parameter so the mutation run can execute them against a mutated copy. Expected texts are
// read from the dictionary.

export interface Modules {
	readonly onboarding: typeof OnboardingWeb;
	readonly i18n: typeof WebI18n;
	/** The text of web/onboarding.js. */
	readonly source: string;
}

const ROOT = join(import.meta.dir, "../..");
/** A stand-in Notion token; it may leave the page only inside the PUT body. */
const TOKEN = "zgw-test-notion-token-9c1e";
const SECTIONS = ["accounts", "notion-settings", "enroll", "app-download", "setup-done"] as const;

const event = (target: FakeNode, type = "click"): FakeEvent => ({ type, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });

async function press(node: FakeNode): Promise<void> {
	if (node.disabled || node.hidden) return;
	await node.onclick?.call(node, event(node));
}

async function submit(form: FakeNode): Promise<FakeEvent> {
	const sent = event(form, "submit");
	const handler = (form as unknown as { onsubmit?: (ev: FakeEvent) => unknown }).onsubmit;
	if (typeof handler !== "function") throw new Error("form has no submit handler");
	await handler.call(form, sent);
	return sent;
}

/** The settings dialog as index.html holds it: the five step sections, and the access block at the end of #enroll. */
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
		section: (id) => sections.get(id)!, enroll, access,
	});
	const current = () => SECTIONS.filter((id) => sections.get(id)!.classList.contains("setup-current"));
	const buttons = () => ({ back: !back.hidden, skip: !skip.hidden, next: !next.disabled, nextKey: next.getAttribute("data-i18n"), nextText: next.textContent });
	return { setup, settings, title, intro, foot, count, back, skip, next, doneLine, enroll, enrollParts, access, sections, visits, opened: () => opened, current, buttons };
}

interface Answer { readonly status: number; readonly body: unknown }
interface Call { readonly method: string; readonly path: string; readonly headers: Readonly<Record<string, string>>; readonly body: unknown; readonly typed: string; readonly saving: boolean }

function notion(m: Modules, answers: (Answer | null)[]) {
	const document = new FakeDocument();
	const status = document.createElement("p");
	const form = document.createElement("form");
	const input = document.createElement("input");
	const save = document.createElement("button");
	const message = document.createElement("p");
	form.append(input, save);
	document.body.append(status, form, message);
	const calls: Call[] = [];
	const field = m.onboarding.mountNotion({ status, form, input, save, message, request: async (path, init = {}) => {
		calls.push({ method: init.method ?? "GET", path, headers: { ...(init.headers ?? {}) }, body: init.body === undefined ? null : JSON.parse(init.body) as unknown, typed: input.value, saving: save.disabled });
		const next = answers.shift();
		if (!next) throw new TypeError("connection lost");
		return Response.json(next.body, { status: next.status });
	} });
	const shown = () => ({ status: status.textContent, statusError: status.classList.contains("error"), form: !form.hidden, message: message.textContent, messageError: message.classList.contains("error") });
	return { document, status, form, input, save, message, calls, field, shown };
}

function held(root: FakeNode): string[] {
	const out: string[] = [];
	const walk = (node: FakeNode) => {
		out.push(node.text, node.className, node.title, node.placeholder, ...node.attrs.values(), ...Object.values(node.dataset));
		for (const child of node.children) walk(child);
	};
	walk(root);
	return out;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "steps-setup-mode-is-the-setup-path-alone-and-the-steps-are-accounts-notion-phone-done", run: ({ onboarding: m }) => {
		strictEqual(m.SETUP_PATH, "/setup");
		strictEqual(m.NOTION_TOKEN_PATH, "/api/settings/notion-token");
		deepStrictEqual(["/setup", "/", "", "/setup/", "/setup/x", "/settings", "setup"].map(m.setupWanted), [true, false, false, false, false, false, false]);
		deepStrictEqual(m.SETUP_STEPS.map((step) => [step.id, [...step.sections]]), [["accounts", ["accounts"]], ["notion", ["notion-settings"]], ["phone", ["enroll", "app-download"]], ["done", ["setup-done"]]]);
	} },
	{ name: "steps-the-accounts-step-goes-on-with-a-usable-account-or-an-explicit-skip-and-no-other-step-is-gated", run: ({ onboarding: m }) => {
		const table: readonly [number, OnboardingWeb.SetupAction, boolean, number][] = [
			[0, "next", false, 0], [0, "next", true, 1], [0, "skip", false, 1], [0, "skip", true, 0],
			[1, "next", false, 2], [1, "next", true, 2], [1, "skip", false, 1], [2, "next", false, 3], [2, "skip", false, 2],
			[1, "back", false, 0], [2, "back", true, 1], [3, "back", false, 2],
		];
		for (const [at, action, ready, next] of table) strictEqual(m.setupTransition(at, action, ready), next, `${at} ${action} ${ready}`);
	} },
	{ name: "steps-the-view-offers-skip-only-while-the-accounts-step-waits-and-finish-on-the-last-step", run: ({ onboarding: m, i18n }) => {
		const { t } = i18n;
		deepStrictEqual(m.setupView(0, false), { step: "accounts", sections: ["accounts"], count: t("setup.count", { n: 1, total: 4 }), intro: "setup.intro.accounts",
			back: false, skip: true, next: false, nextKey: "setup.next", finish: false, doneKey: "setup.done.skipped" });
		deepStrictEqual(m.setupView(0, true), { step: "accounts", sections: ["accounts"], count: t("setup.count", { n: 1, total: 4 }), intro: "setup.intro.accounts",
			back: false, skip: false, next: true, nextKey: "setup.next", finish: false, doneKey: "setup.done.ready" });
		deepStrictEqual(m.setupView(1, false), { step: "notion", sections: ["notion-settings"], count: t("setup.count", { n: 2, total: 4 }), intro: "setup.intro.notion",
			back: true, skip: false, next: true, nextKey: "setup.next", finish: false, doneKey: "setup.done.skipped" });
		deepStrictEqual(m.setupView(2, true), { step: "phone", sections: ["enroll", "app-download"], count: t("setup.count", { n: 3, total: 4 }), intro: "setup.intro.phone",
			back: true, skip: false, next: true, nextKey: "setup.next", finish: false, doneKey: "setup.done.ready" });
		deepStrictEqual(m.setupView(3, false), { step: "done", sections: ["setup-done"], count: t("setup.count", { n: 4, total: 4 }), intro: "setup.intro.done",
			back: true, skip: false, next: true, nextKey: "setup.finish", finish: true, doneKey: "setup.done.skipped" });
		strictEqual(m.setupView(3, true).doneKey, "setup.done.ready");
		// Every key a view names has its own text in both languages.
		const keys = ["setup.title", "setup.next", "setup.finish", "setup.back", "setup.skip", "setup.done.ready", "setup.done.skipped", ...m.SETUP_STEPS.map((step) => `setup.intro.${step.id}`)];
		for (const key of keys) {
			const texts = (["en", "ko"] as const).map((lang) => { i18n.setLanguage(lang, null); return i18n.t(key); });
			i18n.setLanguage("en", null);
			ok(texts.every((text) => text !== key && text.trim() !== ""), key);
			notStrictEqual(texts[0], texts[1], key);
		}
		notStrictEqual(t("setup.count", { n: 1, total: 4 }), t("setup.count", { n: 2, total: 4 }));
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
		deepStrictEqual(p.enroll.children, [...p.enrollParts, ...p.access]);
	} },
	{ name: "mount-setup-opens-the-settings-on-the-accounts-step-with-the-access-choice-ahead-of-the-qr", run: async (m) => {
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
		deepStrictEqual([p.current(), p.count.textContent, p.intro.getAttribute("data-i18n"), p.intro.textContent], [["accounts"], t("setup.count", { n: 1, total: 4 }), "setup.intro.accounts", t("setup.intro.accounts")]);
		// Without a usable account: Next is off and the explicit "Skip for now" is the way on.
		deepStrictEqual(p.buttons(), { back: false, skip: true, next: false, nextKey: "setup.next", nextText: t("setup.next") });
		// The phone step reads top-down: choose how the phone connects, then scan. The moved nodes keep their own order.
		deepStrictEqual(p.enroll.children, [...p.access, ...p.enrollParts]);
		deepStrictEqual(p.visits, []);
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
		deepStrictEqual([p.current(), p.count.textContent, p.intro.getAttribute("data-i18n"), p.title.focused], [["notion-settings"], t("setup.count", { n: 2, total: 4 }), "setup.intro.notion", true]);
		deepStrictEqual(p.buttons(), { back: true, skip: false, next: true, nextKey: "setup.next", nextText: t("setup.next") });
		await press(p.next);
		deepStrictEqual([p.current(), p.buttons().back, p.buttons().skip], [["enroll", "app-download"], true, false]);
		await press(p.next);
		deepStrictEqual([p.current(), p.buttons(), p.doneLine.getAttribute("data-i18n"), p.doneLine.textContent],
			[["setup-done"], { back: true, skip: false, next: true, nextKey: "setup.finish", nextText: t("setup.finish") }, "setup.done.skipped", t("setup.done.skipped")]);
		// An account signed in meanwhile (the section reported a new status) changes the closing line at once.
		p.setup.status({ ready: true });
		deepStrictEqual([p.doneLine.getAttribute("data-i18n"), p.doneLine.textContent], ["setup.done.ready", t("setup.done.ready")]);
		await press(p.back);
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
		for (let step = 0; step < 3; step += 1) await press(p.next);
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
			deepStrictEqual(korean, [m.i18n.t("setup.count", { n: 1, total: 4 }), m.i18n.t("setup.intro.accounts"), m.i18n.t("setup.next"), m.i18n.t("setup.title")]);
			for (const [index, text] of korean.entries()) notStrictEqual(text, english[index], `text ${index} kept its English form`);
		} finally {
			m.i18n.setLanguage("en", null);
		}
		p.setup.closed();
		deepStrictEqual(p.visits, ["/"]);
	} },
	{ name: "notion-the-view-says-set-or-not-set-hides-the-form-off-the-mac-and-reads-a-failure-as-an-error", run: ({ onboarding: m, i18n: { t } }) => {
		deepStrictEqual(m.notionView({ status: 200, body: { set: true } }), { line: t("notion.set"), form: true, error: false });
		deepStrictEqual(m.notionView({ status: 200, body: { set: false } }), { line: t("notion.unset"), form: true, error: false });
		deepStrictEqual(m.notionView({ status: 200, body: { ok: true, set: true } }), { line: t("notion.set"), form: true, error: false });
		// Off the Mac (a front host): the gateway's own sentence is not needed, the page says where to set it and offers no field.
		deepStrictEqual(m.notionView({ status: 403, body: { ok: false, code: "mac_only", error: "mac_only", message: "Only on the Mac" } }), { line: t("notion.macOnly"), form: false, error: false });
		deepStrictEqual(m.notionView({ status: 403, body: { error: "forbidden" } }), { line: t("notion.http", { status: 403 }), form: true, error: true });
		deepStrictEqual(m.notionView({ status: 0, body: null }), { line: t("notion.network"), form: true, error: true });
		deepStrictEqual(m.notionView({ status: 500, body: null }), { line: t("notion.http", { status: 500 }), form: true, error: true });
		// A 200 without the flag is not a state.
		deepStrictEqual(m.notionView({ status: 200, body: {} }), { line: t("notion.http", { status: 200 }), form: true, error: true });
		deepStrictEqual(m.notionView({ status: 200, body: { set: "yes" } }), { line: t("notion.http", { status: 200 }), form: true, error: true });
		strictEqual(new Set([t("notion.set"), t("notion.unset"), t("notion.macOnly"), t("notion.network")]).size, 4);
	} },
	{ name: "notion-the-field-saves-through-put-is-emptied-before-the-request-and-never-shows-the-token", run: async (m) => {
		const { t } = m.i18n;
		const n = notion(m, [{ status: 200, body: { set: false } }, { status: 400, body: { ok: false, error: "invalid_token" } }, { status: 200, body: { ok: true, set: true } }]);
		await n.field.start();
		deepStrictEqual([n.calls.map((call) => [call.method, call.path]), n.shown()], [[["GET", m.onboarding.NOTION_TOKEN_PATH]], { status: t("notion.unset"), statusError: false, form: true, message: "", messageError: false }]);
		// An empty field asks the gateway nothing.
		n.input.value = "   ";
		strictEqual((await submit(n.form)).defaultPrevented, true);
		deepStrictEqual([n.calls.length, n.input.value, n.shown().message, n.shown().messageError], [1, "", t("notion.empty"), true]);
		// A token the gateway refuses: the reason shows, the field is empty, the state line stays.
		n.input.value = "bad token";
		await submit(n.form);
		deepStrictEqual([n.calls[1], n.input.value, n.save.disabled], [{ method: "PUT", path: m.onboarding.NOTION_TOKEN_PATH, headers: { "content-type": "application/json" }, body: { token: "bad token" }, typed: "", saving: true }, "", false]);
		deepStrictEqual(n.shown(), { status: t("notion.unset"), statusError: false, form: true, message: t("notion.invalid"), messageError: true });
		n.input.value = `  ${TOKEN}\n`;
		await submit(n.form);
		deepStrictEqual([n.calls[2]!.body, n.calls[2]!.typed, n.input.value, n.save.disabled], [{ token: TOKEN }, "", "", false]);
		deepStrictEqual(n.shown(), { status: t("notion.set"), statusError: false, form: true, message: t("notion.saved"), messageError: false });
		ok(held(n.document.body).every((text) => !text.includes(TOKEN)), "the token stays in the page");
		// A language change draws the state line again in the new language and drops the result line of the old one.
		m.i18n.setLanguage("ko", null);
		try {
			deepStrictEqual(n.shown(), { status: m.i18n.t("notion.set"), statusError: false, form: true, message: "", messageError: false });
			notStrictEqual(n.shown().status, t("notion.unset"));
		} finally {
			m.i18n.setLanguage("en", null);
		}
		// A field that was never read draws nothing on a language change.
		const idle = notion(m, []);
		m.i18n.setLanguage("ko", null);
		m.i18n.setLanguage("en", null);
		deepStrictEqual([idle.shown(), idle.calls], [{ status: "", statusError: false, form: true, message: "", messageError: false }, []]);
	} },
	{ name: "notion-off-the-mac-the-field-is-hidden-and-a-refused-or-lost-save-says-why", run: async (m) => {
		const { t } = m.i18n;
		const front = notion(m, [{ status: 403, body: { ok: false, code: "mac_only", error: "mac_only", message: "Only on the Mac" } }]);
		await front.field.start();
		deepStrictEqual(front.shown(), { status: t("notion.macOnly"), statusError: false, form: false, message: "", messageError: false });
		// A read that failed keeps the field, and the next read can show it again after the Mac-only view.
		const n = notion(m, [null, { status: 403, body: { ok: false, code: "mac_only", message: "Only on the Mac" } }, { status: 500, body: null }, null, { status: 200, body: { set: true } }]);
		await n.field.start();
		deepStrictEqual(n.shown(), { status: t("notion.network"), statusError: true, form: true, message: "", messageError: false });
		n.input.value = TOKEN;
		await submit(n.form);
		// The gateway's sentence is shown where it wrote one; the state line is not touched by a failed save.
		deepStrictEqual([n.shown().message, n.shown().messageError, n.shown().status, n.input.value], ["Only on the Mac", true, t("notion.network"), ""]);
		n.input.value = TOKEN;
		await submit(n.form);
		deepStrictEqual([n.shown().message, n.shown().messageError], [t("notion.http", { status: 500 }), true]);
		n.input.value = TOKEN;
		await submit(n.form);
		deepStrictEqual([n.shown().message, n.save.disabled], [t("notion.network"), false]);
		await n.field.start();
		deepStrictEqual(n.shown(), { status: t("notion.set"), statusError: false, form: true, message: "", messageError: false });
		ok(held(n.document.body).every((text) => !text.includes(TOKEN)), "the token stays in the page");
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
	{ file: "web/onboarding.js", anchor: "function notionFailure(" },
	{ file: "web/onboarding.js", anchor: "export function notionView(" },
	{ file: "web/onboarding.js", anchor: "export function mountNotion(" },
];

/** web/onboarding.js with the i18n runtime of a mutant tree the suite prepared (`<root>/onboarding.js`), else the repository's. */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const web = existsSync(join(root, "onboarding.js")) ? root : join(ROOT, "web");
	const i18n: typeof WebI18n = await import(join(web, "i18n.js"));
	const onboarding: typeof OnboardingWeb = await import(join(web, "onboarding.js"));
	i18n.setLanguage("en", null);
	return { onboarding, i18n, source: readFileSync(join(web, "onboarding.js"), "utf8") };
};
