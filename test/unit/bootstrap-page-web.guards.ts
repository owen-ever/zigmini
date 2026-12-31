import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeNode } from "./agent-tool-web.guards.ts";

// The setup page of `zigmini setup` (web/onboarding-bootstrap, work 52664c6d): mutation guard tests that run the page's own
// script against the page's own markup in a fake document, with a scripted server. The guards take the page's files as a
// parameter so test/mutation/bootstrap-page-web.test.ts runs them against a mutated copy. Expected texts are read from the
// page's dictionary.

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
type Texts = Readonly<Record<"en" | "ko", Readonly<Record<string, string>>>>;
interface Call { readonly method: string; readonly path: string; readonly headers: Readonly<Record<string, string>>; readonly body: unknown }
/** The scripted server: the status and the JSON body of a request, or a throw for a server that is gone. */
type Answer = (call: Call) => readonly [status: number, body?: unknown];

/** The page's markup as fake nodes. It reads what this page uses of HTML: quoted and bare attributes, comments, three void elements. */
function parse(html: string): FakeNode {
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
	for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
}

async function open(files: Files, answer: Answer) {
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
		const [status, body] = answer(call);
		return { status, json: async () => { if (body === undefined) throw new SyntaxError("not json"); return body; } };
	};
	const setInterval = (run: () => unknown, ms: number) => { timers.push({ id: timers.length + 1, ms, run }); return timers.length; };
	const clearInterval = (id: number) => { cleared.push(id); };
	const parts = new Function("document", "window", "fetch", "setInterval", "clearInterval", "Date", `${files.script}\nreturn { TEXT, PHASES, NEXT_STEPS };`)(
		document, window, fetch, setInterval, clearInterval, { now: () => clock.now }) as { readonly TEXT: Texts; readonly PHASES: readonly string[]; readonly NEXT_STEPS: readonly string[] };
	await settle();
	return {
		...parts, $, calls, timers, cleared, clock, window, settle,
		lang: () => (html as FakeNode & { lang?: string }).lang,
		shown: () => root.querySelectorAll("section").filter((section) => !section.hidden).map((section) => section.id),
		/** The rows of a step list: text, classes, aria-current, aria-label. */
		rows: (id: string) => $(id).children.map((item) => [item.textContent, item.className, item.getAttribute("aria-current"), item.getAttribute("aria-label")]),
		count: (step: string) => $(`step-${step}`).querySelector(".count")!.textContent,
		last: () => calls[calls.length - 1]!,
		press: async (node: FakeNode) => { node.click(); await settle(); },
		tick: async () => { for (const timer of timers.filter((entry) => !cleared.includes(entry.id))) timer.run(); await settle(); },
	};
}

const STATE = {
	step: "language", lang: "en", phase: null as string | null, error: null as string | null, installing: false,
	consent: { version: 1, text: "the notice", word: "동의" } as { readonly version: number; readonly text: string; readonly word: string } | null,
	license: { summary: "the summary" } as { readonly summary: string } | null,
};
const state = (over: Partial<typeof STATE> & { readonly windows?: boolean } = {}) => ({ ...STATE, ...over });
const fill = (text: string, values: Readonly<Record<string, string | number>>) => text.replace(/\{(\w+)\}/g, (_match, name: string) => String(values[name]));
const typeWord = (input: FakeNode, text: string) => { input.value = text; input.dispatch("input"); };
const bar = (node: FakeNode) => { const progress = node as unknown as { readonly value: number; readonly max: number }; return [progress.value, progress.max, node.getAttribute("aria-valuetext")]; };

/** Every id the page's script, test/e2e/web-onboarding.ts and the installer's users rely on, with its element. */
const IDS: Readonly<Record<string, string>> = {
	title: "h1", "step-nav": "nav", steps: "ol", "steps-next": "ol",
	"step-language": "section", "step-consent": "section", notice: "pre", "consent-answer": "input", "consent-agree": "button", "consent-decline": "button",
	"step-license": "section", "license-summary": "p", "license-accept": "button", "license-decline": "button",
	"step-install": "section", phases: "ol", "install-progress": "progress", "install-wait": "p", "install-error": "p", "install-go": "button",
	"step-start": "section", "start-go": "button", "start-wait": "p", "start-error": "p", "step-end": "section", "end-title": "h2", "end-body": "p",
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
		// The first section leaves the keyboard focus where it is, and nothing polls yet.
		deepStrictEqual([p.$("language-title").focused, p.timers], [false, []]);
	} },
	{ name: "page-a-finished-step-is-done-with-a-label-the-current-one-alone-is-current-and-one-section-shows", run: async (files) => {
		for (const [step, section, at] of [["consent", "step-consent", 1], ["license", "step-license", 2], ["install", "step-install", 3], ["start", "step-start", 4], ["starting", "step-start", 4]] as const) {
			const p = await open(files, () => [200, state({ step })]);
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
			const p = await open(files, () => [200, first]);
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
		const p = await open(files, (call) => [200, call.method === "GET" ? state({ step: "license", license: { summary: "what the license allows" } }) : state({ step: "install" })]);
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
			const p = await open(files, () => [200, first]);
			return { p, phases: p.$("phases").children.map((item) => [item.className, ...item.children.map((part) => part.textContent)]), bar: bar(p.$("install-progress")), go: [p.$("install-go").textContent, p.$("install-go").disabled] };
		};
		const idle = await look(state({ step: "install" }));
		const en = idle.p.TEXT.en;
		const row = (kind: "done" | "current" | "", phase: string) => [kind, en[`phase.${phase}`], en[`state.${kind || "waiting"}`]];
		const progress = (done: number) => [done, 4, fill(en["install.progress"]!, { done, total: 4 })];
		deepStrictEqual(idle.p.PHASES, ["download", "license", "check", "ready"]);
		deepStrictEqual([idle.phases, idle.bar, idle.go], [idle.p.PHASES.map((phase) => row("", phase)), progress(0), [en["install.go"], false]]);
		const first = await look(state({ step: "install", installing: true, phase: "download" }));
		deepStrictEqual([first.phases, first.bar, first.go], [[row("current", "download"), row("", "license"), row("", "check"), row("", "ready")], progress(0), [en["install.running"], true]]);
		const third = await look(state({ step: "install", installing: true, phase: "check" }));
		deepStrictEqual([third.phases, third.bar, third.go], [[row("done", "download"), row("done", "license"), row("current", "check"), row("", "ready")], progress(2), [en["install.running"], true]]);
		// After the install the last phase stays the current one: test/e2e/web-onboarding.ts reads these four classes at the Start step.
		const ready = await look(state({ step: "start", phase: "ready" }));
		deepStrictEqual([ready.phases.map((phase) => phase[0]), ready.bar], [["done", "done", "done", "current"], progress(3)]);
		// The three state words differ, so a row tells its state without its colour.
		strictEqual(new Set([en["state.done"], en["state.current"], en["state.waiting"]]).size, 3);
	} },
	{ name: "page-a-failed-install-shows-the-engine's-error-and-offers-to-try-again", run: async (files) => {
		const p = await open(files, () => [200, state({ step: "install", error: "the engine did not answer" })]);
		const en = p.TEXT.en;
		deepStrictEqual([p.$("install-error").hidden, p.$("install-error").textContent, p.$("install-go").textContent, p.$("install-go").disabled, p.$("install-wait").hidden],
			[false, "the engine did not answer", en["install.retry"], false, true]);
		const q = await open(files, () => [200, state({ step: "install" })]);
		deepStrictEqual([q.$("install-error").hidden, q.$("install-error").textContent, q.$("install-go").textContent], [true, "", en["install.go"]]);
	} },
	{ name: "page-while-the-engine-installs-the-page-reads-the-state-once-a-second-and-stops-when-it-ends", run: async (files) => {
		let now = state({ step: "install" });
		const p = await open(files, (call) => {
			if (call.method !== "POST") return [200, now];
			now = state({ step: "install", installing: true, phase: "download" });
			return [202, now];
		});
		strictEqual(p.timers.length, 0);
		await p.press(p.$("install-go"));
		deepStrictEqual([p.last(), p.timers.map((timer) => timer.ms), p.$("install-go").disabled], [{ method: "POST", path: "/api/setup/install", headers: SENT, body: {} }, [1000], true]);
		now = state({ step: "install", installing: true, phase: "license" });
		const before = p.calls.length;
		await p.tick();
		// One read for one round, and a page that is drawn again while it polls starts no second timer.
		deepStrictEqual([p.calls.length - before, p.last().method, p.last().path, p.timers.length, p.cleared, p.$("phases").children.map((item) => item.className)],
			[1, "GET", "/api/setup/state", 1, [], ["done", "current", "", ""]]);
		now = state({ step: "start", phase: "ready" });
		await p.tick();
		deepStrictEqual([p.shown(), p.cleared], [["step-start"], [1]]);
		const after = p.calls.length;
		await p.tick();
		strictEqual(p.calls.length, after);
		// A page opened in the middle of an install polls from the start.
		const q = await open(files, () => [200, state({ step: "install", installing: true, phase: "check" })]);
		deepStrictEqual([q.timers.map((timer) => timer.ms), q.cleared], [[1000], []]);
	} },
	{ name: "page-on-windows-a-standing-phase-counts-its-seconds-and-the-start-step-names-windows", run: async (files) => {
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
		now = state({ step: "install", phase: "check", windows: true, error: "stopped" });
		await p.tick();
		strictEqual(wait.hidden, true);
		strictEqual(p.$("step-start").querySelector(".lead")!.textContent, en["start.bodyWindows"]);
		// On a Mac no phase shows the line, and the start step names launchd.
		const mac = await open(files, () => [200, state({ step: "install", installing: true, phase: "download" })]);
		deepStrictEqual([mac.$("install-wait").hidden, mac.$("step-start").querySelector(".lead")!.textContent], [true, en["start.body"]]);
	} },
	{ name: "page-start-waits-then-moves-on-to-the-gateway-page-or-says-that-the-gateway-did-not-start", run: async (files) => {
		const started = [200, state({ step: "start", phase: "ready" })] as const;
		const p = await open(files, (call) => call.method === "GET" ? started : [200, { ok: false, code: 1, url: "http://127.0.0.1:18200/setup" }]);
		const [go, wait, error] = [p.$("start-go"), p.$("start-wait"), p.$("start-error")];
		deepStrictEqual([go.disabled, wait.hidden, error.hidden], [false, true, true]);
		go.click();
		deepStrictEqual([go.disabled, wait.hidden, error.hidden], [true, false, true]);
		await p.settle();
		deepStrictEqual([p.last(), wait.hidden, error.hidden, error.textContent, p.window.location.href, p.shown()],
			[{ method: "POST", path: "/api/setup/start", headers: SENT, body: {} }, true, false, p.TEXT.en["start.failed"], "", ["step-start"]]);
		const q = await open(files, (call) => call.method === "GET" ? started : [200, { ok: true, code: 0, url: "http://127.0.0.1:18200/setup" }]);
		await q.press(q.$("start-go"));
		deepStrictEqual([q.window.location.href, q.$("start-error").hidden, q.$("start-wait").hidden], ["http://127.0.0.1:18200/setup", true, false]);
		// A server that is gone before it answers ends the page.
		const r = await open(files, (call) => { if (call.method === "GET") return started; throw new Error("gone"); });
		await r.press(r.$("start-go"));
		deepStrictEqual([r.shown(), r.$("end-title").textContent, r.window.location.href], [["step-end"], r.TEXT.en["end.stopped"], ""]);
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
		const again = await open(files, (call) => call.method === "POST" ? [409, { ok: false, code: "install_not_needed" }] : [200, state({ step: reads++ === 0 ? "install" : "start" })]);
		await again.press(again.$("install-go"));
		deepStrictEqual([again.calls.map((call) => `${call.method} ${call.path}`), again.shown()], [["GET /api/setup/state", "POST /api/setup/install", "GET /api/setup/state"], ["step-start"]]);
		// A setup that stops while the page polls ends the page, stops the poll and keeps the steps it had drawn.
		let live = true;
		const polling = await open(files, () => { if (!live) throw new Error("gone"); return [200, state({ step: "install", installing: true, phase: "download" })]; });
		live = false;
		await polling.tick();
		deepStrictEqual([polling.shown(), polling.cleared, polling.$("step-nav").hidden, polling.$("steps").childElementCount], [["step-end"], [1], false, 5]);
		const ended = await open(files, (call) => call.method === "GET" ? [200, state({ step: "install" })] : [200, state({ step: "stopped" })]);
		await ended.press(ended.$("install-go"));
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
			...NAMES.map((name) => `step.${name}`), ...p.NEXT_STEPS.map((name) => `next.${name}`), ...p.PHASES.map((phase) => `phase.${phase}`),
			"state.done", "state.current", "state.waiting", "wait.download", "wait.check", "count", "step.finished", "install.retry", "install.running", "install.progress",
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
		deepStrictEqual([one("#consent-agree")!.disabled, ...["install-wait", "install-error", "start-wait", "start-error"].map((id) => one(`#${id}`)!.hidden)], [true, true, true, true, true]);
		deepStrictEqual(["install-error", "start-error"].map((id) => one(`#${id}`)!.getAttribute("role")), ["alert", "alert"]);
		deepStrictEqual([one("#steps")!.getAttribute("aria-labelledby"), one("#steps-next")!.getAttribute("aria-labelledby"), one("#install-progress")!.getAttribute("aria-labelledby")], ["group-install", "group-setup", "install-title"]);
		// The icon of the tab. The look is the web app's: its font, its names and its icons first, then the page's own rules.
		deepStrictEqual([root.querySelectorAll("link").map((link) => link.getAttribute("href")), root.querySelectorAll("script").map((script) => script.getAttribute("src"))], [["/zigmini-tab.svg", "/vendor/pretendard-1.3.9/pretendardvariable.css", "/font.css", "/theme.css", "/icons.css", "/logo.css", "/setup-steps.css", "/style.css"], ["/app.js", null]]);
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
	...["async function api(", "function applyLanguage(", "function show(", "function end(", "function stepItem(", "function stepList(", "function phaseList(", "function waitLine(", "function render(",
		"async function refresh(", "async function send(", '$("start-go").addEventListener("click", async () => {'].map((anchor) => ({ file: `${PAGE}/app.js`, anchor })),
	// The language buttons and the six one-line answers of the consent, license and install steps.
	{ file: `${PAGE}/app.js`, anchor: 'for (const button of document.querySelectorAll("[data-lang]"))', lines: 7 },
];

/** The page's files from a mutant tree the suite prepared (`<root>/web/onboarding-bootstrap`), else the repository's. */
export const load = async (_src: string, root: string): Promise<Files> => {
	const web = join(existsSync(join(root, PAGE, "app.js")) ? root : ROOT, "web");
	const read = (path: string) => readFileSync(join(web, path), "utf8");
	return { html: read("onboarding-bootstrap/index.html"), script: read("onboarding-bootstrap/app.js"), style: read("onboarding-bootstrap/style.css"), theme: read("theme.css"), icons: read("icons.css") };
};
