import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SetupPhase, SetupStep } from "../../src/cli/onboarding-server.ts";
import type { SetupProblem } from "../../src/cli/setup-problem.ts";
import { ENGINE_PHASES } from "../../src/engine/install.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeNode } from "./agent-tool-web.guards.ts";

// The setup page of `zigmini setup` (web/onboarding-bootstrap, work 52664c6d): mutation guard tests that run the page's own
// script against the page's own markup in a fake document, with a scripted server. The guards take the page's files as a
// parameter so test/mutation/bootstrap-page-web.test.ts runs them against a mutated copy. Expected texts are read from the
// page's dictionary. Work 47ca2c5d: the page installs and starts by itself and names its state for the guide (web/setup-guide.js).

export interface Files {
	readonly html: string;
	readonly script: string;
	readonly style: string;
	/** web/theme.css and web/icons.css, which the page's server serves too. */
	readonly theme: string;
	readonly icons: string;
}

const ROOT = join(import.meta.dir, "../..");
const PAGE = "web/onboarding-bootstrap";
const NAMES = ["language", "consent", "license", "install", "start"] as const;
const VOID = new Set(["meta", "link", "input"]);
const SENT = { "x-zigmini-setup": "1", "content-type": "application/json" };
const NEXT_PAGE = "http://127.0.0.1:18200/setup";
type Texts = Readonly<Record<"en" | "ko", Readonly<Record<string, string>>>>;
interface Call { readonly method: string; readonly path: string; readonly headers: Readonly<Record<string, string>>; readonly body: unknown }
type Reply = readonly [status: number, body?: unknown];
/** The scripted server: the status and the JSON body of a request, at once or when the test lets it answer, or a throw for a server that is gone. */
type Answer = (call: Call) => Reply | Promise<Reply>;

/**
 * What the setup server can say, from its own types and lists: a step, a phase or a kind of problem that is added there is missing here
 * until it is named, and the type check says so.
 */
export const SERVER = {
	steps: Object.keys({ language: 0, consent: 0, license: 0, install: 0, start: 0, starting: 0, done: 0, stopped: 0 } satisfies Record<SetupStep, 0>),
	phases: ["git", ...ENGINE_PHASES] satisfies readonly SetupPhase[],
	problems: Object.keys({ offline: 0, disk: 0, blocked: 0, other: 0 } satisfies Record<SetupProblem, 0>),
};

/** The page's markup as fake nodes. It reads what this page uses of HTML: quoted and bare attributes, comments, three void elements. */
export function parse(html: string): FakeNode {
	const root = new FakeNode("#document");
	const open = [root];
	for (const [, close, tag, attributes, text] of html.matchAll(/<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-z0-9]+)>|<([a-z0-9]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>|([^<]+)/gi)) {
		const parent = open[open.length - 1]!;
		if (close !== undefined) {
			if (parent.tagName !== close) throw new Error(`page_markup_unbalanced:${close}`);
			open.pop();
		} else if (tag !== undefined) {
			const node = new FakeNode(tag);
			for (const [, name, value] of (attributes ?? "").matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
				if (name === "hidden") node.hidden = true;
				else if (name === "disabled") node.disabled = true;
				else node.setAttribute(name!, value ?? "");
			}
			parent.append(node);
			if (!VOID.has(tag)) open.push(node);
		} else if (text !== undefined && text.trim() !== "") parent.append(text.trim());
	}
	if (open.length !== 1) throw new Error("page_markup_unclosed");
	return root;
}

/** Lets the page finish what it started. The scripted server answers in microtasks, so a fixed number of turns ends it and no clock is involved. */
async function settle(): Promise<void> {
	for (let turn = 0; turn < 80; turn += 1) await Promise.resolve();
}

export async function open(files: Files, answer: Answer) {
	const root = parse(files.html);
	const html = root.querySelector("html")!;
	const $ = (id: string): FakeNode => {
		const node = root.querySelector(`#${id}`);
		if (node === null) throw new Error(`page_node_missing:${id}`);
		return node;
	};
	const calls: Call[] = [];
	const timers: { readonly id: number; readonly ms: number; readonly run: () => unknown }[] = [];
	const cleared: number[] = [];
	const clock = { now: 1_000 };
	const window = { location: { href: "" } };
	const document = {
		documentElement: html, createElement: (tag: string) => new FakeNode(tag), getElementById: (id: string) => root.querySelector(`#${id}`),
		querySelector: (selector: string) => root.querySelector(selector), querySelectorAll: (selector: string) => root.querySelectorAll(selector),
	};
	const fetch = async (path: string, init: { readonly method?: string; readonly headers?: Record<string, string>; readonly body?: string } = {}) => {
		const call: Call = { method: init.method ?? "GET", path, headers: init.headers ?? {}, body: init.body === undefined ? undefined : JSON.parse(init.body) };
		calls.push(call);
		const [status, body] = await answer(call);
		return { status, json: async () => { if (body === undefined) throw new SyntaxError("not json"); return body; } };
	};
	const setInterval = (run: () => unknown, ms: number) => { timers.push({ id: timers.length + 1, ms, run }); return timers.length; };
	// The page ends the timer it has before it sets another; at first it has none.
	const clearInterval = (id: number | null) => { if (id !== null) cleared.push(id); };
	const running = () => timers.filter((entry) => !cleared.includes(entry.id));
	const parts = new Function("document", "window", "fetch", "setInterval", "clearInterval", "Date", `${files.script}\nreturn { TEXT, PHASES, NEXT_STEPS };`)(
		document, window, fetch, setInterval, clearInterval, { now: () => clock.now }) as { readonly TEXT: Texts; readonly PHASES: readonly string[]; readonly NEXT_STEPS: readonly string[] };
	await settle();
	return {
		...parts, $, calls, timers, cleared, clock, window, settle,
		lang: () => (html as FakeNode & { lang?: string }).lang,
		/** The name the page gives its state for the guide; null while it has named none. */
		guide: () => html.getAttribute("data-guide"),
		/** How often the page asks for the state now: the intervals of the timers that run. */
		polls: () => running().map((entry) => entry.ms),
		sent: () => calls.map((call) => `${call.method} ${call.path}`),
		shown: () => root.querySelectorAll("section").filter((section) => !section.hidden).map((section) => section.id),
		/** The rows of a step list: text, classes, aria-current, aria-label. */
		rows: (id: string) => $(id).children.map((item) => [item.textContent, item.className, item.getAttribute("aria-current"), item.getAttribute("aria-label")]),
		count: (step: string) => $(`step-${step}`).querySelector(".count")!.textContent,
		last: () => calls[calls.length - 1]!,
		press: async (node: FakeNode) => { node.click(); await settle(); },
		tick: async () => { for (const timer of running()) timer.run(); await settle(); },
	};
}
type Page = Awaited<ReturnType<typeof open>>;

const STATE = {
	step: "language", lang: "en", phase: null as string | null, error: null as string | null, problem: null as string | null, installing: false,
	consent: { version: 1, text: "the notice", word: "동의" } as { readonly version: number; readonly text: string; readonly word: string } | null,
	license: { summary: "the summary" } as { readonly summary: string } | null,
	url: NEXT_PAGE,
};
export const state = (over: Partial<typeof STATE> & { readonly windows?: boolean; readonly git?: boolean } = {}) => ({ ...STATE, ...over });
const unanswered = () => new Promise<Reply>(() => {});
/** A server that stands at `first`: it answers the install that the page asks for by itself as the real one does, and leaves a start unanswered. */
const served = (first: ReturnType<typeof state>): Answer => (call) =>
	call.method === "GET" ? [200, first] : call.path === "/api/setup/install" ? [202, { ...first, installing: true }] : call.path === "/api/setup/start" ? unanswered() : [200, first];
const fill = (text: string, values: Readonly<Record<string, string | number>>) => text.replace(/\{(\w+)\}/g, (_match, name: string) => String(values[name]));
const typeWord = (input: FakeNode, text: string) => { input.value = text; input.dispatch("input"); };
const bar = (node: FakeNode) => { const progress = node as unknown as { readonly value: number; readonly max: number }; return [progress.value, progress.max, node.getAttribute("aria-valuetext")]; };

/**
 * Every state the page can be in, with the name it gives that state for the guide: what the server says (each step, each phase of the
 * install, each kind of problem) and what only the page knows (an answer that was no, a start that failed or went well, a server that
 * is gone). The guide's list (web/setup-guide.js GUIDE.installer) must hold every name: test/unit/setup-guide-web.guards.ts checks that.
 */
export async function namedStates(files: Files, server: typeof SERVER): Promise<[string, string | null][]> {
	const seen: [string, string | null][] = [];
	const at = async (label: string, answer: Answer, act: (p: Page) => Promise<void> = async () => {}) => {
		const p = await open(files, answer);
		await act(p);
		seen.push([label, p.guide()]);
	};
	for (const step of server.steps) await at(`step ${step}`, served(state({ step })));
	await at("install begun", served(state({ step: "install", installing: true })));
	for (const phase of server.phases) await at(`phase ${phase}`, served(state({ step: "install", installing: true, phase, git: true })));
	for (const problem of server.problems) await at(`problem ${problem}`, served(state({ step: "install", error: "the cause", problem })));
	await at("consent refused", (call) => call.method === "GET" ? [200, state({ step: "consent" })] : [200, { ok: false, code: "declined" }], (p) => p.press(p.$("consent-decline")));
	await at("license refused", (call) => call.method === "GET" ? [200, state({ step: "license" })] : [200, { ok: false, code: "license_declined" }], (p) => p.press(p.$("license-decline")));
	await at("start failed", (call) => call.method === "GET" ? [200, state({ step: "start" })] : [200, { ok: false, code: 1, url: NEXT_PAGE }]);
	await at("start done", (call) => call.method === "GET" ? [200, state({ step: "start" })] : [200, { ok: true, code: 0, url: NEXT_PAGE }]);
	await at("server gone", () => { throw new Error("gone"); });
	return seen;
}

/** Every id the page's script, test/e2e/web-onboarding.ts and the installer's users rely on, with its element. */
const IDS: Readonly<Record<string, string>> = {
	title: "h1", "step-nav": "nav", steps: "ol", "steps-next": "ol",
	"step-language": "section", "step-consent": "section", notice: "pre", "consent-answer": "input", "consent-agree": "button", "consent-decline": "button",
	"step-license": "section", "license-summary": "p", "license-accept": "button", "license-decline": "button",
	"step-install": "section", phases: "ol", "install-progress": "progress", "install-wait": "p", "install-error": "p", "install-details": "details", "install-cause": "p", "install-foot": "footer", "install-go": "button",
	"step-start": "section", "start-foot": "footer", "start-go": "button", "start-wait": "p", "start-error": "p", "step-end": "section", "end-title": "h2", "end-body": "p",
};

export const GUARDS: readonly Guard<Files>[] = [
	{ name: "page-the-first-state-draws-the-language-step-its-steps-and-the-steps-to-come", run: async (files) => {
		const p = await open(files, () => [200, state()]);
		const en = p.TEXT.en;
		deepStrictEqual(p.calls, [{ method: "GET", path: "/api/setup/state", headers: { "x-zigmini-setup": "1" }, body: undefined }]);
		deepStrictEqual(p.shown(), ["step-language"]);
		// The text of a row is the step's name alone (test/e2e/web-onboarding.ts reads it); the stylesheet draws the number and the check.
		deepStrictEqual(p.rows("steps"), [[en["step.language"], "current glass main", "step", null], ...NAMES.slice(1).map((name) => [en[`step.${name}`], "", null, null])]);
		deepStrictEqual([p.NEXT_STEPS, p.rows("steps-next")], [["accounts", "phone", "done"], p.NEXT_STEPS.map((name) => [en[`next.${name}`], "", null, null])]);
		deepStrictEqual([p.count("language"), p.lang(), p.$("language-title").textContent, p.$("step-nav").getAttribute("aria-label"), p.$("step-nav").hidden, p.$("group-install").textContent, p.$("group-setup").textContent],
			[fill(en["count"]!, { n: 1, total: 5 }), "en", en["language.title"], en["steps.label"], false, en["group.install"], en["group.setup"]]);
		// The first section leaves the keyboard focus where it is. The page asks again once in a while, which tells the server that the tab is open.
		deepStrictEqual([p.$("language-title").focused, p.polls()], [false, [30_000]]);
	} },
	{ name: "page-a-finished-step-is-done-with-a-label-the-current-one-alone-is-current-and-one-section-shows", run: async (files) => {
		for (const [step, section, at] of [["consent", "step-consent", 1], ["license", "step-license", 2], ["install", "step-install", 3], ["start", "step-start", 4], ["starting", "step-start", 4]] as const) {
			const p = await open(files, served(state({ step })));
			const en = p.TEXT.en;
			deepStrictEqual(p.shown(), [section], step);
			deepStrictEqual(p.rows("steps"), NAMES.map((name, i) => {
				const text = en[`step.${name}`]!;
				return i < at ? [text, "done", null, fill(en["step.finished"]!, { name: text })] : i === at ? [text, "current glass main", "step", null] : [text, "", null, null];
			}), step);
			// The steps of the gateway page stay to come whatever this page shows.
			deepStrictEqual(p.rows("steps-next").map((row) => row.slice(1)), [["", null, null], ["", null, null], ["", null, null]], step);
		}
		const p = await open(files, () => [200, state()]);
		const counts = NAMES.map((name) => p.count(name));
		deepStrictEqual(counts, NAMES.map((_name, i) => fill(p.TEXT.en["count"]!, { n: i + 1, total: 5 })));
		strictEqual(new Set(counts).size, 5);
	} },
	{ name: "page-a-setup-that-asks-no-consent-or-no-license-lists-and-counts-the-steps-it-has", run: async (files) => {
		const cases = [
			[state({ step: "install", consent: null, license: null }), ["language", "install", "start"], ["done", "current glass main", ""]],
			[state({ step: "license", consent: null }), ["language", "license", "install", "start"], ["done", "current glass main", "", ""]],
			[state({ step: "consent", license: null }), ["language", "consent", "install", "start"], ["done", "current glass main", "", ""]],
		] as const;
		for (const [first, names, kinds] of cases) {
			const p = await open(files, served(first));
			deepStrictEqual(p.rows("steps").map((row) => [row[0], row[1]]), names.map((name, i) => [p.TEXT.en[`step.${name}`], kinds[i]]));
			deepStrictEqual(names.map((name) => p.count(name)), names.map((_name, i) => fill(p.TEXT.en["count"]!, { n: i + 1, total: names.length })));
		}
	} },
	{ name: "page-a-language-button-sends-its-language-and-the-page-is-drawn-again-in-it", run: async (files) => {
		let now = state();
		const p = await open(files, (call) => {
			if (call.method === "POST") now = state({ step: "consent", lang: (call.body as { readonly lang: string }).lang });
			return [200, now];
		});
		const buttons = p.$("step-language").querySelectorAll("[data-lang]");
		deepStrictEqual(buttons.map((button) => [button.dataset["lang"], button.textContent]), [["en", "English"], ["ko", "한국어"]]);
		await p.press(buttons[1]!);
		deepStrictEqual(p.last(), { method: "POST", path: "/api/setup/language", headers: SENT, body: { lang: "ko" } });
		const ko = p.TEXT.ko;
		deepStrictEqual([p.lang(), p.shown(), p.$("consent-title").textContent, p.count("consent"), p.rows("steps")[0], p.rows("steps-next")[0]![0], p.$("step-nav").getAttribute("aria-label"), p.$("consent-agree").textContent, p.$("group-install").textContent],
			["ko", ["step-consent"], ko["consent.title"], fill(ko["count"]!, { n: 2, total: 5 }), [ko["step.language"], "done", null, fill(ko["step.finished"]!, { name: ko["step.language"]! })], ko["next.accounts"], ko["steps.label"], ko["consent.agree"], ko["group.install"]]);
		const q = await open(files, (call) => [200, call.method === "POST" ? state({ step: "consent" }) : state({ lang: "ko" })]);
		strictEqual(q.$("language-title").textContent, q.TEXT.ko["language.title"]);
		await q.press(q.$("step-language").querySelectorAll("[data-lang]")[0]!);
		deepStrictEqual([q.last().body, q.lang(), q.$("consent-title").textContent], [{ lang: "en" }, "en", q.TEXT.en["consent.title"]]);
	} },
	{ name: "page-agree-is-off-until-the-word-is-typed-and-each-consent-button-sends-its-answer", run: async (files) => {
		const p = await open(files, (call) => [200, call.method === "GET" ? state({ step: "consent", consent: { version: 1, text: "what the notice says", word: "동의" } }) : state({ step: "license" })]);
		const [input, agree, decline] = [p.$("consent-answer"), p.$("consent-agree"), p.$("consent-decline")];
		deepStrictEqual([p.$("notice").textContent, agree.disabled, decline.disabled], ["what the notice says", true, false]);
		for (const [typed, off] of [["동", true], ["동의 ", true], ["agree", true], ["동의".normalize("NFD"), false], ["", true], ["동의", false]] as const) {
			typeWord(input, typed);
			strictEqual(agree.disabled, off, JSON.stringify(typed));
		}
		await p.press(agree);
		deepStrictEqual([p.last(), p.shown()], [{ method: "POST", path: "/api/setup/consent", headers: SENT, body: { answer: "동의" } }, ["step-license"]]);
		const q = await open(files, (call) => call.method === "GET" ? [200, state({ step: "consent" })] : [200, { ok: false, code: "declined" }]);
		await q.press(q.$("consent-decline"));
		deepStrictEqual([q.last().path, q.last().body, q.shown(), q.$("end-title").textContent, q.$("end-body").textContent, q.$("step-nav").hidden, q.$("end-title").focused],
			["/api/setup/consent", { answer: "" }, ["step-end"], q.TEXT.en["end.declined"], q.TEXT.en["end.declinedBody"], false, true]);
	} },
	{ name: "page-the-license-step-shows-the-summary-and-each-button-sends-its-answer", run: async (files) => {
		const installing = state({ step: "install", installing: true, phase: "download" });
		const p = await open(files, (call) => [200, call.method === "GET" ? state({ step: "license", license: { summary: "what the license allows" } }) : installing]);
		strictEqual(p.$("license-summary").textContent, "what the license allows");
		await p.press(p.$("license-accept"));
		deepStrictEqual([p.last(), p.shown()], [{ method: "POST", path: "/api/setup/license", headers: SENT, body: { accept: true } }, ["step-install"]]);
		const q = await open(files, (call) => call.method === "GET" ? [200, state({ step: "license" })] : [200, { ok: false, code: "license_declined" }]);
		await q.press(q.$("license-decline"));
		deepStrictEqual([q.last().path, q.last().body, q.shown(), q.$("end-title").textContent, q.$("end-body").textContent],
			["/api/setup/license", { accept: false }, ["step-end"], q.TEXT.en["end.license"], q.TEXT.en["end.licenseBody"]]);
	} },
	{ name: "page-the-install-shows-each-phase-with-its-state-as-a-word-and-a-bar-of-the-finished-phases", run: async (files) => {
		const look = async (first: ReturnType<typeof state>) => {
			const p = await open(files, served(first));
			return { p, phases: p.$("phases").children.map((item) => [item.className, ...item.children.map((part) => part.textContent)]), bar: bar(p.$("install-progress")) };
		};
		const idle = await look(state({ step: "install" }));
		const en = idle.p.TEXT.en;
		const row = (kind: "done" | "current" | "", phase: string) => [kind, en[`phase.${phase}`], en[`state.${kind || "waiting"}`]];
		const progress = (done: number, total = 4) => [done, total, fill(en["install.progress"]!, { done, total })];
		deepStrictEqual(idle.p.PHASES, ["download", "license", "check", "ready"]);
		deepStrictEqual([idle.phases, idle.bar], [idle.p.PHASES.map((phase) => row("", phase)), progress(0)]);
		const first = await look(state({ step: "install", installing: true, phase: "download" }));
		deepStrictEqual([first.phases, first.bar], [[row("current", "download"), row("", "license"), row("", "check"), row("", "ready")], progress(0)]);
		const third = await look(state({ step: "install", installing: true, phase: "check" }));
		deepStrictEqual([third.phases, third.bar], [[row("done", "download"), row("done", "license"), row("current", "check"), row("", "ready")], progress(2)]);
		// After the install the last phase stays the current one: test/e2e/web-onboarding.ts reads these four classes at the Start step.
		const ready = await look(state({ step: "start", phase: "ready" }));
		deepStrictEqual([ready.phases.map((phase) => phase[0]), ready.bar], [["done", "done", "done", "current"], progress(3)]);
		// A setup that brings Git lists that phase first and counts it.
		const git = await look(state({ step: "install", installing: true, phase: "git", git: true }));
		deepStrictEqual([git.phases, git.bar], [[row("current", "git"), ...idle.p.PHASES.map((phase) => row("", phase))], progress(0, 5)]);
		const afterGit = await look(state({ step: "install", installing: true, phase: "download", git: true }));
		deepStrictEqual([afterGit.phases.map((phase) => phase[0]), afterGit.bar], [["done", "current", "", "", ""], progress(1, 5)]);
		// The three state words differ, so a row tells its state without its colour.
		strictEqual(new Set([en["state.done"], en["state.current"], en["state.waiting"]]).size, 3);
	} },
	{ name: "page-the-install-starts-by-itself-and-a-button-shows-only-after-a-failure-with-what-to-do-about-it", run: async (files) => {
		const p = await open(files, served(state({ step: "install" })));
		const en = p.TEXT.en;
		const parts = (page: Page) => ["install-error", "install-details", "install-foot"].map((id) => page.$(id).hidden);
		// The person has agreed to everything, so the page asks for the install itself and shows no button.
		deepStrictEqual([p.sent(), p.last(), parts(p)], [["GET /api/setup/state", "POST /api/setup/install"], { method: "POST", path: "/api/setup/install", headers: SENT, body: {} }, [true, true, true]]);
		const said = new Set<string>();
		for (const problem of SERVER.problems) {
			const q = await open(files, served(state({ step: "install", error: "engine_download_failed: the cause", problem })));
			// A failed install is not started again by itself: the sentence says what to do first, the cause stays for whoever helps.
			deepStrictEqual([q.sent(), parts(q), q.$("install-error").textContent, q.$("install-cause").textContent, q.$("install-go").textContent, q.$("install-go").disabled, q.$("install-wait").hidden],
				[["GET /api/setup/state"], [false, false, false], en[`problem.${problem}`], "engine_download_failed: the cause", en["install.retry"], false, true], problem);
			said.add(q.$("install-error").textContent);
			await q.press(q.$("install-go"));
			deepStrictEqual(q.last(), { method: "POST", path: "/api/setup/install", headers: SENT, body: {} }, problem);
		}
		strictEqual(said.size, SERVER.problems.length);
	} },
	{ name: "page-while-the-engine-installs-the-page-reads-the-state-once-a-second-and-once-in-a-while-otherwise", run: async (files) => {
		let now = state({ step: "install" });
		const p = await open(files, (call) => {
			if (call.method === "GET") return [200, now];
			if (call.path === "/api/setup/start") return unanswered();
			now = state({ step: "install", installing: true, phase: "download" });
			return [202, now];
		});
		deepStrictEqual([p.sent(), p.timers.map((timer) => timer.ms), p.polls()], [["GET /api/setup/state", "POST /api/setup/install"], [30_000, 1000], [1000]]);
		now = state({ step: "install", installing: true, phase: "license" });
		const before = p.calls.length;
		await p.tick();
		// One read for one round, and a page that is drawn again while it polls starts no second timer.
		deepStrictEqual([p.calls.length - before, p.last().method, p.last().path, p.timers.length, p.polls(), p.$("phases").children.map((item) => item.className)],
			[1, "GET", "/api/setup/state", 2, [1000], ["done", "current", "", ""]]);
		now = state({ step: "start", phase: "ready" });
		await p.tick();
		// The install is over: the start is asked for once, and the page reads the state only once in a while again.
		deepStrictEqual([p.shown(), p.polls(), p.last().path], [["step-start"], [30_000], "/api/setup/start"]);
		await p.tick();
		deepStrictEqual(p.sent().filter((sent) => sent === "POST /api/setup/start"), ["POST /api/setup/start"]);
		// A page opened in the middle of an install or of a start polls every second from the start.
		for (const first of [state({ step: "install", installing: true, phase: "check" }), state({ step: "starting" })]) {
			const q = await open(files, served(first));
			deepStrictEqual([q.polls(), q.cleared], [[1000], []], first.step);
		}
		// A page that is opened while zigmini starts asks for no second start and shows that it waits, as the page that asked does.
		const late = await open(files, served(state({ step: "starting" })));
		deepStrictEqual([late.sent(), late.shown(), late.$("start-wait").hidden, late.$("start-error").hidden, late.$("start-foot").hidden], [["GET /api/setup/state"], ["step-start"], false, true, true]);
		// A page that shows another step keeps the line of the start hidden until the start is asked for.
		const early = await open(files, served(state({ step: "install", installing: true, phase: "check" })));
		strictEqual(early.$("start-wait").hidden, true);
	} },
	{ name: "page-a-standing-phase-counts-its-seconds-and-the-start-step-names-windows", run: async (files) => {
		let now = state({ step: "install", installing: true, phase: "download", windows: true });
		const p = await open(files, () => [200, now]);
		const en = p.TEXT.en;
		const wait = p.$("install-wait");
		deepStrictEqual([wait.hidden, wait.textContent], [false, fill(en["wait.download"]!, { seconds: 0 })]);
		p.clock.now += 7_400;
		await p.tick();
		strictEqual(wait.textContent, fill(en["wait.download"]!, { seconds: 7 }));
		now = state({ step: "install", installing: true, phase: "license", windows: true });
		await p.tick();
		strictEqual(wait.hidden, true);
		// A new standing phase counts from its own start.
		now = state({ step: "install", installing: true, phase: "check", windows: true });
		p.clock.now += 3_000;
		await p.tick();
		deepStrictEqual([wait.hidden, wait.textContent], [false, fill(en["wait.check"]!, { seconds: 0 })]);
		p.clock.now += 61_600;
		await p.tick();
		strictEqual(wait.textContent, fill(en["wait.check"]!, { seconds: 62 }));
		// Ten minutes on, the count is still exact: a unit that is off by a thousandth would show here.
		p.clock.now += 600_000;
		await p.tick();
		strictEqual(wait.textContent, fill(en["wait.check"]!, { seconds: 662 }));
		now = state({ step: "install", phase: "check", windows: true, error: "stopped", problem: "other" });
		await p.tick();
		strictEqual(wait.hidden, true);
		strictEqual(p.$("step-start").querySelector(".lead")!.textContent, en["start.bodyWindows"]);
		// On a Mac only the download of Git shows the line, and the start step names the Mac.
		const mac = await open(files, () => [200, state({ step: "install", installing: true, phase: "download" })]);
		deepStrictEqual([mac.$("install-wait").hidden, mac.$("step-start").querySelector(".lead")!.textContent], [true, en["start.body"]]);
		const git = await open(files, () => [200, state({ step: "install", installing: true, phase: "git", git: true })]);
		deepStrictEqual([git.$("install-wait").hidden, git.$("install-wait").textContent], [false, fill(en["wait.git"]!, { seconds: 0 })]);
	} },
	{ name: "page-the-start-needs-no-press-it-waits-then-moves-on-to-the-gateway-page-or-offers-to-try-again", run: async (files) => {
		const started = [200, state({ step: "start", phase: "ready" })] as const;
		const look = (p: Page) => [p.$("start-wait").hidden, p.$("start-error").hidden, p.$("start-foot").hidden, p.window.location.href];
		let reply = Promise.withResolvers<Reply>();
		const p = await open(files, (call) => call.method === "GET" ? started : reply.promise);
		// The page asked by itself. While the gateway starts it shows that it waits, and no button.
		deepStrictEqual([p.last(), look(p)], [{ method: "POST", path: "/api/setup/start", headers: SENT, body: {} }, [false, true, true, ""]]);
		reply.resolve([200, { ok: false, code: 1, url: NEXT_PAGE }]);
		await p.settle();
		deepStrictEqual([look(p), p.$("start-error").textContent, p.$("start-go").textContent, p.shown()], [[true, false, false, ""], p.TEXT.en["start.failed"], p.TEXT.en["start.go"], ["step-start"]]);
		// A page that is drawn again after the failure keeps it and does not start by itself a second time.
		await p.tick();
		deepStrictEqual([look(p), p.sent().filter((sent) => sent === "POST /api/setup/start").length], [[true, false, false, ""], 1]);
		reply = Promise.withResolvers<Reply>();
		await p.press(p.$("start-go"));
		deepStrictEqual([look(p), p.sent().filter((sent) => sent === "POST /api/setup/start").length], [[false, true, true, ""], 2]);
		reply.resolve([200, { ok: true, code: 0, url: NEXT_PAGE }]);
		await p.settle();
		deepStrictEqual(look(p), [false, true, true, NEXT_PAGE]);
		// Another tab has started it already: the page reads the state and waits with it.
		let reads = 0;
		const q = await open(files, (call) => call.path === "/api/setup/start" ? [409, { ok: false, code: "install_required" }] : [200, state({ step: reads++ === 0 ? "start" : "starting" })]);
		deepStrictEqual([q.sent(), look(q), q.polls()], [["GET /api/setup/state", "POST /api/setup/start", "GET /api/setup/state"], [false, true, true, ""], [1000]]);
		// A server that is gone before it answers ends the page.
		const r = await open(files, (call) => { if (call.method === "GET") return started; throw new Error("gone"); });
		deepStrictEqual([r.shown(), r.$("end-title").textContent, r.window.location.href], [["step-end"], r.TEXT.en["end.stopped"], ""]);
	} },
	{ name: "page-while-the-next-page-loads-the-end-of-this-server-is-no-stop-and-the-way-on-is-taken-once", run: async (files) => {
		const start = "/api/setup/start", ok_ = [200, { ok: true, url: NEXT_PAGE }] as const;
		const look = (p: Page) => [p.shown(), p.guide(), p.polls(), p.window.location.href];
		// The tab that asked for the start. This server ends once zigmini runs, and a slow computer may take its time to show the next page.
		let gone = false;
		const asked = await open(files, (call) => { if (gone) throw new Error("gone"); return call.path === start ? ok_ : [200, state({ step: "start" })]; });
		deepStrictEqual(look(asked), [["step-start"], "done", [], NEXT_PAGE]);
		gone = true;
		await asked.tick();
		deepStrictEqual(look(asked), [["step-start"], "done", [], NEXT_PAGE]);
		// A question that was under way when the start had its answer, and comes back late: without an answer, or with an old one.
		for (const end of ["gone", "old"] as const) {
			const began = Promise.withResolvers<Reply>(), late = Promise.withResolvers<Reply>();
			let reads = 0;
			const p = await open(files, (call) => call.path === start ? began.promise : reads++ === 0 ? [200, state({ step: "start" })] : late.promise);
			await p.tick();
			began.resolve(ok_);
			await p.settle();
			if (end === "gone") late.reject(new Error("gone"));
			else late.resolve([200, state({ step: "starting" })]);
			await p.settle();
			deepStrictEqual(look(p), [["step-start"], "done", [], NEXT_PAGE], end);
		}
		// The start takes long, so this tab asks every second and learns of the end that way, before its own request for the start breaks off.
		const began = Promise.withResolvers<Reply>();
		let reads = 0, ended = false;
		const broken = await open(files, (call) => { if (ended) throw new Error("gone"); return call.path === start ? began.promise : [200, state({ step: reads++ === 0 ? "start" : "starting" })]; });
		await broken.tick();
		ended = true;
		await broken.tick();
		began.reject(new Error("gone"));
		await broken.settle();
		deepStrictEqual(look(broken), [["step-start"], "done", [], NEXT_PAGE]);
		// Another tab asks every second and learns of the end by the missing answer. It goes on once: a second time would begin the load anew.
		let up = true;
		const other = await open(files, () => { if (!up) throw new Error("gone"); return [200, state({ step: "starting" })]; });
		deepStrictEqual(other.polls(), [1000]);
		up = false;
		await other.tick();
		deepStrictEqual(look(other), [["step-start"], "done", [], NEXT_PAGE]);
		other.window.location.href = "";
		await other.tick();
		strictEqual(other.window.location.href, "");
	} },
	{ name: "page-a-stopped-or-unreachable-setup-ends-the-page-and-a-refused-request-reads-the-state-again", run: async (files) => {
		const stopped = await open(files, () => [200, state({ step: "stopped" })]);
		const en = stopped.TEXT.en;
		// A page that ends before it drew its steps lists none.
		deepStrictEqual([stopped.shown(), stopped.$("end-title").textContent, stopped.$("end-body").textContent, stopped.$("step-nav").hidden], [["step-end"], en["end.stopped"], en["end.stoppedBody"], true]);
		const gone = await open(files, () => { throw new Error("gone"); });
		deepStrictEqual([gone.shown(), gone.$("end-title").textContent, gone.$("step-nav").hidden, gone.$("group-install").textContent], [["step-end"], en["end.stopped"], true, en["group.install"]]);
		const refused = await open(files, () => [403, { ok: false, code: "setup_session_required" }]);
		deepStrictEqual([refused.shown(), refused.$("end-body").textContent], [["step-end"], en["end.stoppedBody"]]);
		let reads = 0;
		const again = await open(files, (call) => call.path === "/api/setup/install" ? [409, { ok: false, code: "install_not_needed" }] : call.method === "POST" ? unanswered() : [200, state({ step: reads++ === 0 ? "install" : "start" })]);
		deepStrictEqual([again.sent(), again.shown()], [["GET /api/setup/state", "POST /api/setup/install", "GET /api/setup/state", "POST /api/setup/start"], ["step-start"]]);
		// A setup that stops while the page polls ends the page, stops the poll and keeps the steps it had drawn.
		let live = true;
		const polling = await open(files, () => { if (!live) throw new Error("gone"); return [200, state({ step: "install", installing: true, phase: "download" })]; });
		live = false;
		await polling.tick();
		deepStrictEqual([polling.shown(), polling.polls(), polling.$("step-nav").hidden, polling.$("steps").childElementCount], [["step-end"], [], false, 5]);
		// The server ends once the gateway runs: a page that waited for the start then moves on to the gateway's page.
		let up = true;
		const moved = await open(files, () => { if (!up) throw new Error("gone"); return [200, state({ step: "starting" })]; });
		up = false;
		await moved.tick();
		deepStrictEqual([moved.shown(), moved.window.location.href], [["step-start"], NEXT_PAGE]);
		const done = await open(files, () => [200, state({ step: "done" })]);
		strictEqual(done.window.location.href, NEXT_PAGE);
		const ended = await open(files, (call) => call.method === "GET" ? [200, state({ step: "install" })] : [200, state({ step: "stopped" })]);
		deepStrictEqual([ended.shown(), ended.$("end-title").textContent, ended.$("step-nav").hidden], [["step-end"], en["end.stopped"], false]);
	} },
	{ name: "page-a-section-that-replaces-another-starts-at-its-title-and-one-drawn-again-does-not", run: async (files) => {
		let now = state({ step: "consent" });
		const p = await open(files, (call) => {
			if (call.method === "POST") now = state({ step: "install", installing: true, phase: "download" });
			return [call.method === "POST" ? 202 : 200, now];
		});
		deepStrictEqual([p.$("consent-title").focused, p.$("install-title").focused], [false, false]);
		typeWord(p.$("consent-answer"), "동의");
		await p.press(p.$("consent-agree"));
		deepStrictEqual([p.shown(), p.$("install-title").focused, p.$("consent-title").focused], [["step-install"], true, false]);
		p.$("install-title").focused = false;
		await p.tick();
		deepStrictEqual([p.shown(), p.$("install-title").focused], [["step-install"], false]);
	} },
	{ name: "page-names-every-state-for-the-guide-and-none-before-the-server-has-answered", run: async (files) => {
		deepStrictEqual(await namedStates(files, SERVER), [
			["step language", "language"], ["step consent", "consent"], ["step license", "license"], ["step install", "install.begin"], ["step start", "start.wait"],
			["step starting", "start.wait"], ["step done", "done"], ["step stopped", "end.stopped"], ["install begun", "install.begin"],
			["phase git", "install.git"], ["phase download", "install.download"], ["phase license", "install.license"], ["phase check", "install.check"], ["phase ready", "install.ready"],
			["problem offline", "install.failed.offline"], ["problem disk", "install.failed.disk"], ["problem blocked", "install.failed.blocked"], ["problem other", "install.failed.other"],
			["consent refused", "end.declined"], ["license refused", "end.license"], ["start failed", "start.failed"], ["start done", "done"], ["server gone", "end.stopped"],
		]);
		// A page that waits for its first answer knows no state: it names none, so the guide shows nothing that may be wrong.
		const waiting = await open(files, unanswered);
		deepStrictEqual([waiting.guide(), waiting.shown()], [null, []]);
		// The name follows the state: a failed start is named until the next try, and the try again is a wait.
		let reply = Promise.withResolvers<Reply>();
		const p = await open(files, (call) => call.method === "GET" ? [200, state({ step: "start" })] : reply.promise);
		strictEqual(p.guide(), "start.wait");
		// The page reads the state again while zigmini starts: it is still a wait.
		await p.tick();
		strictEqual(p.guide(), "start.wait");
		reply.resolve([200, { ok: false, code: 1, url: NEXT_PAGE }]);
		await p.settle();
		await p.tick();
		strictEqual(p.guide(), "start.failed");
		reply = Promise.withResolvers<Reply>();
		await p.press(p.$("start-go"));
		await p.tick();
		strictEqual(p.guide(), "start.wait");
	} },
	{ name: "text-both-languages-have-every-text-the-page-names-and-none-that-it-does-not", run: async (files) => {
		const p = await open(files, () => [200, state()]);
		const { en, ko } = p.TEXT;
		deepStrictEqual(Object.keys(ko).sort(), Object.keys(en).sort());
		const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
		for (const key of Object.keys(en)) {
			ok(en[key]!.trim() !== "" && ko[key]!.trim() !== "", key);
			deepStrictEqual(holes(ko[key]!), holes(en[key]!), key);
		}
		const root = parse(files.html);
		const named = [
			...root.querySelectorAll("[data-t]").map((node) => node.dataset["t"]!), ...root.querySelectorAll("[data-t-label]").map((node) => node.dataset["tLabel"]!),
			...NAMES.map((name) => `step.${name}`), ...p.NEXT_STEPS.map((name) => `next.${name}`), ...SERVER.phases.map((phase) => `phase.${phase}`), ...SERVER.problems.map((problem) => `problem.${problem}`),
			"state.done", "state.current", "state.waiting", "wait.git", "wait.download", "wait.check", "count", "step.finished", "install.progress",
			"start.failed", "start.bodyWindows", "end.declined", "end.declinedBody", "end.license", "end.licenseBody", "end.stopped", "end.stoppedBody",
		];
		deepStrictEqual(named.filter((key) => typeof en[key] !== "string"), []);
		deepStrictEqual(Object.keys(en).filter((key) => !named.includes(key)), []);
	} },
	{ name: "markup-every-control-and-id-of-the-page-is-there-and-each-step-is-labelled-by-its-title", run: (files) => {
		const root = parse(files.html);
		const one = (selector: string) => root.querySelector(selector);
		deepStrictEqual(Object.fromEntries(Object.keys(IDS).map((id) => [id, one(`#${id}`)?.tagName ?? null])), IDS);
		const sections = root.querySelectorAll("main section");
		deepStrictEqual(sections.map((section) => [section.id, section.hidden]), [...NAMES.map((name) => [`step-${name}`, true]), ["step-end", true]]);
		for (const section of sections) {
			const title = section.querySelector("h2")!;
			deepStrictEqual([section.getAttribute("aria-labelledby"), title.getAttribute("tabindex"), section.querySelector(".count") !== null], [title.id, "-1", section.id !== "step-end"], section.id);
		}
		// The page's choices and answers: buttons that submit nothing by themselves, the word field with its label, the licence in a new tab.
		deepStrictEqual(root.querySelectorAll("button").map((button) => button.type), root.querySelectorAll("button").map(() => "button"));
		deepStrictEqual(root.querySelectorAll("[data-lang]").map((button) => [button.tagName, button.dataset["lang"]]), [["button", "en"], ["button", "ko"]]);
		const license = one("#step-license a")!;
		deepStrictEqual([one("label")!.getAttribute("for"), license.getAttribute("href"), license.getAttribute("target"), license.getAttribute("rel"), license.dataset["t"]], ["consent-answer", "/license", "_blank", "noopener", "license.full"]);
		// What shows only at times starts hidden: the waits, the errors, the cause, and the two buttons that come after a failure.
		deepStrictEqual([one("#consent-agree")!.disabled, ...["install-wait", "install-error", "install-details", "install-foot", "start-wait", "start-error", "start-foot"].map((id) => one(`#${id}`)!.hidden)], [true, true, true, true, true, true, true, true]);
		deepStrictEqual(["install-error", "start-error"].map((id) => one(`#${id}`)!.getAttribute("role")), ["alert", "alert"]);
		deepStrictEqual([one("#steps")!.getAttribute("aria-labelledby"), one("#steps-next")!.getAttribute("aria-labelledby"), one("#install-progress")!.getAttribute("aria-labelledby")], ["group-install", "group-setup", "install-title"]);
		// The icon of the tab. The look is the web app's: its font, its names and its icons first, then the page's own rules and the guide's.
		deepStrictEqual([root.querySelectorAll("link").map((link) => link.getAttribute("href")), root.querySelectorAll("script").map((script) => script.getAttribute("src"))],
			[["/zigmini-tab.svg", "/vendor/pretendard-1.3.9/pretendardvariable.css", "/font.css", "/theme.css", "/icons.css", "/logo.css", "/setup-steps.css", "/style.css", "/setup-guide.css"], ["/app.js", null]]);
		// The name stays as the page's heading, and the logo is drawn beside it.
		deepStrictEqual([root.querySelector(".setup-brand h1")!.className, root.querySelector(".setup-brand")!.textContent], ["logo-name", "zigmini"]);
		ok(files.html.includes('import { mountLogo } from "/logo.js";\nmountLogo(document.querySelector(".setup-brand"), { win: window });'));
		// Words of this page that the mouse selects are copied too, as on every screen of the web app.
		ok(files.html.includes('import { setupAutoCopy } from "/autocopy.js";') && files.html.includes("\nsetupAutoCopy();\n"));
	} },
	{ name: "style-every-colour-and-icon-of-the-page-is-a-name-of-the-web-app's-theme", run: (files) => {
		const css = files.style.replace(/\/\*[\s\S]*?\*\//g, "");
		const declarations = [...css.matchAll(/\{([^{}]*)\}/g)].map((match) => match[1]!).join("\n");
		deepStrictEqual(declarations.match(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|color-mix|light-dark)\(/gi) ?? [], []);
		const defined = new Set([...`${files.theme}\n${files.icons}\n${css}`.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]!));
		const used = [...new Set([...css.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1]!))];
		ok(used.includes("--page") && used.includes("--i-check"), used.join(" "));
		// --font-ui comes from font.css, the one sheet that names a font.
		deepStrictEqual(used.filter((name) => name !== "--font-ui" && !defined.has(name)), []);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["async function api(", "function applyLanguage(", "function show(", "function stateName(", "function leave(", "function pollAt(", "function end(", "function stepItem(", "function stepList(", "function phaseList(",
		"function waitLine(", "function render(", "async function refresh(", "async function start(", "async function send("].map((anchor) => ({ file: `${PAGE}/app.js`, anchor })),
	// The language buttons and the seven one-line answers of the consent, license, install and start steps.
	{ file: `${PAGE}/app.js`, anchor: 'for (const button of document.querySelectorAll("[data-lang]"))', lines: 8 },
];

/** The page's files from a mutant tree the suite prepared (`<root>/web/onboarding-bootstrap`), else the repository's. */
export const load = async (_src: string, root: string): Promise<Files> => {
	const web = join(existsSync(join(root, PAGE, "app.js")) ? root : ROOT, "web");
	const read = (path: string) => readFileSync(join(web, path), "utf8");
	return { html: read("onboarding-bootstrap/index.html"), script: read("onboarding-bootstrap/app.js"), style: read("onboarding-bootstrap/style.css"), theme: read("theme.css"), icons: read("icons.css") };
};
