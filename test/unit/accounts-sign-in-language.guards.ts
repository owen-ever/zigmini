import { ok, strictEqual } from "node:assert/strict";
import { ACCOUNTS_PATH, ACCOUNTS_STATUS_PATH } from "../../src/accounts/api.ts";
import {
	CHATGPT_LOGIN_METHODS, CHATGPT_PROVIDER, CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX, CLAUDE_LOGIN_METHODS, CLAUDE_PROVIDER,
} from "../../src/accounts/engine-methods.ts";
import type * as AccountsWeb from "../../web/accounts.js";
import type * as WebI18n from "../../web/i18n.js";
import type { Guard } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeEvent, FakeNode } from "./agent-tool-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Bug 769: the screen language changes while a model account sign-in runs. The page is the real web/accounts.js over a
// scripted gateway, and the language changes through the settings select's own functions of web/app.js. The expected
// text of an element is what a page that was in the new language from the start draws at the same step, so no wording is
// written here. An element "stays" when it differs from that and still reads as before the change.

export interface Modules {
	readonly accounts: typeof AccountsWeb;
	readonly i18n: typeof WebI18n;
	/** The text of web/app.js. */
	readonly app: string;
}

type Language = "en" | "ko";
type Login = AccountsWeb.LoginEntry;

const DIRECTIONS: readonly (readonly [Language, Language])[] = [["ko", "en"], ["en", "ko"]];
const OAUTH = "zgw-fake-oauth";
const KEY = "zgw-fake-key";
const URL_ = "https://example.com/fake-login?state=1";
const PROGRESS = "Waiting for the fake sign-in to finish";
const LOGIN = `${ACCOUNTS_PATH}/login`;

const running = (provider: string, patch: Partial<Login>): Login => ({ provider, phase: "prompt", url: URL_, progress: PROGRESS, ...patch });
/** A text entry that carries every text the engine may send with it. */
const PASTE = running(CLAUDE_PROVIDER, { prompt: { dialogId: "d-paste", method: "input", title: "Paste the code Anthropic shows after you sign in:",
	message: "The code is shown once.", placeholder: "https://example.com/manual-code", secret: true } });
const NAME = running(CLAUDE_PROVIDER, { prompt: { dialogId: "d-name", method: "input", title: `${CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX}default; press Enter to use account-2):`, secret: true } });
const CLAUDE_CHOICE = running(CLAUDE_PROVIDER, { prompt: { dialogId: "d-claude", method: "select", title: "Select Anthropic login method:", secret: false,
	options: [CLAUDE_LOGIN_METHODS.browser.label, CLAUDE_LOGIN_METHODS.copyCode.label] } });
const SPARE: Login = { ...PASTE, method: CLAUDE_LOGIN_METHODS.browser.id };
const CHATGPT_CHOICE = running(CHATGPT_PROVIDER, { prompt: { dialogId: "d-chatgpt", method: "select", title: "Select ChatGPT Subscription login method:", secret: false,
	options: [CHATGPT_LOGIN_METHODS.browser.label, CHATGPT_LOGIN_METHODS.deviceCode.label] } });
const CHATGPT_PASTE = running(CHATGPT_PROVIDER, { prompt: { dialogId: "d-redirect", method: "input", title: "Paste the authorization code or full redirect URL:", secret: true } });
const CONFIRM = running(OAUTH, { prompt: { dialogId: "d-confirm", method: "confirm", title: "Continue the fake sign-in?", secret: false } });
const WAITING: Login = { provider: CLAUDE_PROVIDER, phase: "url", url: URL_, progress: PROGRESS };
const CANCELLED: Login = { provider: CLAUDE_PROVIDER, phase: "failed", error: "cancelled" };

interface Rig {
	readonly document: FakeDocument;
	readonly body: FakeNode;
	readonly script: Record<string, unknown[]>;
	poll(): Promise<void>;
}

async function mount(m: Modules, login: Login): Promise<Rig> {
	const document = new FakeDocument();
	const body = document.createElement("div");
	document.body.append(body);
	const provider = (id: string, authType: string) => ({ id, name: id, authType, configured: false, deviceCodeOnly: false, accounts: [] });
	const script: Record<string, unknown[]> = {
		[`GET ${ACCOUNTS_STATUS_PATH}`]: [{ ready: false, unsupported: false, providers: [] }],
		[`GET ${ACCOUNTS_PATH}`]: [{ providers: [provider(CLAUDE_PROVIDER, "oauth"), provider(CHATGPT_PROVIDER, "oauth"), provider(KEY, "api_key"), provider(OAUTH, "oauth")], login: null }],
		[`POST ${LOGIN}`]: [{ login }],
		[`GET ${LOGIN}`]: [{ login }],
		[`GET ${ACCOUNTS_PATH}/terminal`]: [{ command: "env A=/agent /bun /engine/omo" }],
	};
	const timers: (() => unknown)[] = [];
	const send = async (path: string, init: { method?: string } = {}) => {
		const queue = script[`${init.method ?? "GET"} ${path}`];
		if (queue === undefined) throw new TypeError(`connection lost: ${path}`);
		const next = queue.length > 1 ? queue.shift() : queue[0];
		const { httpStatus, ...rest } = next as { httpStatus?: number };
		return Response.json(rest, { status: httpStatus ?? 200 });
	};
	const controller = m.accounts.mountAccounts({
		document, body, request: send, fetch: send,
		setTimeout: (run) => timers.push(run), clearTimeout: () => {}, onStatus: () => {}, copy: async () => true,
	});
	await controller.start();
	return { document, body, script, poll: async () => { await timers.pop()!(); } };
}

/** The language change of the settings screen: web/app.js languageSelect.onchange over the gateway's PUT answer. */
async function changeLanguage(m: Modules, rig: Rig, language: Language): Promise<void> {
	// What setLanguage (web/i18n.js) reads of the page's document: applyI18n redraws every data-i18n node of it.
	const page = { documentElement: { lang: "" }, querySelectorAll: (selector: string) => rig.document.body.querySelectorAll(selector) } as unknown as Document;
	const settings = appFunctions<{ saveUiLanguage(language: string): Promise<void> }>(m.app, ["renderLanguageSelect", "applyUiLanguage", "saveUiLanguage"], {
		fetch: async (_path: string, init: { body: string }) => Response.json(JSON.parse(init.body)),
		UI_LANGUAGE_PATH: "/api/settings/language",
		languageSelect: new FakeNode("select"),
		Option: function (label: string, value: string) { return Object.assign(new FakeNode("option"), { value, textContent: label }); },
		UI_LANGUAGES: m.i18n.UI_LANGUAGES,
		isUiLanguage: m.i18n.isUiLanguage,
		getLanguage: m.i18n.getLanguage,
		setLanguage: (next: string) => m.i18n.setLanguage(next as Language, page),
		t: m.i18n.t,
		systemLine: (text: string) => { throw new Error(`language_save_failed: ${text}`); },
	});
	await settings.saveUiLanguage(language);
	strictEqual(m.i18n.getLanguage(), language);
}

function find(root: FakeNode, selector: string): FakeNode {
	const node = root.querySelector(selector);
	if (node === null) throw new Error(`missing ${selector}`);
	return node;
}

const event = (target: FakeNode, type: string): FakeEvent => ({ type, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });
async function press(node: FakeNode): Promise<void> {
	ok(!node.disabled, "pressed a disabled control");
	await node.onclick?.call(node, event(node, "click"));
}
const row = (rig: Rig, id: string) => find(rig.body, `[data-provider="${id}"]`);
const signIn = (rig: Rig, id: string) => press(find(row(rig, id), '[data-action="sign-in"]'));

/** Every text a user can read: an element's own text, its tip, its accessible name and its placeholder. Hidden nodes are left out. */
function visible(root: FakeNode): Map<string, string> {
	const out = new Map<string, string>();
	const walk = (node: FakeNode, path: string) => {
		if (node.hidden) return;
		const own = node.children.length === 0 ? node.textContent : node.childNodes.filter((child) => child.tagName === "#text").map((child) => child.textContent).join("");
		for (const [kind, value] of [["text", own], ["data-tip", node.getAttribute("data-tip")], ["aria-label", node.getAttribute("aria-label")], ["placeholder", node.placeholder]] as const) {
			if (value) out.set(`${path} (${kind})`, value);
		}
		const seen = new Map<string, number>();
		for (const child of node.children) {
			const mark = ["data-provider", "data-part", "data-action", "data-option"].map((name) => child.getAttribute(name)).find((value) => value !== null);
			const name = `${child.tagName}${mark === undefined ? "" : `[${mark}]`}`;
			const at = seen.get(name) ?? 0;
			seen.set(name, at + 1);
			walk(child, `${path}>${name}${at === 0 ? "" : `#${at}`}`);
		}
	};
	walk(root, "");
	return out;
}

interface Scenario {
	readonly login: Login;
	/** The steps from the loaded section to the state that is read. */
	readonly drive: (rig: Rig) => Promise<void>;
}

/** Which elements of the section the run reads: the sign-in panel, or the rest of the section around it. */
type Scope = "panel" | "around";
const inScope = (scope: Scope, key: string) => key.includes("[login]") === (scope === "panel");

/** Runs one step in both directions, prints every element and returns those that stay in the old language. */
async function stays(m: Modules, name: string, scope: Scope, scenario: Scenario): Promise<string[]> {
	const stale: string[] = [];
	for (const [from, to] of DIRECTIONS) {
		m.i18n.setLanguage(from, null);
		const rig = await mount(m, scenario.login);
		await scenario.drive(rig);
		const before = visible(rig.body);
		await changeLanguage(m, rig, to);
		const after = visible(rig.body);
		// A later poll of the same question must not be what brings the new language: read once more after one.
		const polled = rig.script[`GET ${LOGIN}`] !== undefined && rig.body.querySelector('[data-part="login"]') !== null ? (await rig.poll(), visible(rig.body)) : after;
		const reference = await mount(m, scenario.login);
		await scenario.drive(reference);
		const expected = visible(reference.body);
		const keys = [...expected.keys()].filter((key) => inScope(scope, key));
		strictEqual([...after.keys()].filter((key) => inScope(scope, key)).join("\n"), keys.join("\n"), `${name}: the switched page holds other elements than a fresh one`);
		ok(keys.length > 0, `${name}: nothing was read`);
		console.log(`\n=== ${name} | ${from} -> ${to} | ${scope} ===`);
		for (const key of keys) {
			const verdict = polled.get(key) !== expected.get(key) ? "STAYS" : before.get(key) === expected.get(key) ? "same-in-both" : "follows";
			if (verdict === "STAYS") stale.push(`${from}->${to} ${key}`);
			console.log(`${verdict.padEnd(12)} ${key}\n             before=${JSON.stringify(before.get(key))} after=${JSON.stringify(after.get(key))} after-poll=${JSON.stringify(polled.get(key))} fresh=${JSON.stringify(expected.get(key))}`);
		}
	}
	return stale;
}

function step(name: string, scope: Scope, scenario: Scenario): Guard<Modules> {
	return { name, run: async (m) => {
		const stale = await stays(m, name, scope, scenario);
		ok(stale.length === 0, `elements that stay in the old language:\n${stale.join("\n")}`);
	} };
}

const claude = (rig: Rig) => signIn(rig, CLAUDE_PROVIDER);
const chatgpt = (rig: Rig) => signIn(rig, CHATGPT_PROVIDER);

/** The typed value of the question's field over a language change in both directions. */
async function typedValueStays(m: Modules, login: Login): Promise<void> {
	for (const [from, to] of DIRECTIONS) {
		m.i18n.setLanguage(from, null);
		const rig = await mount(m, login);
		await signIn(rig, login.provider);
		const input = find(rig.body, '[data-part="prompt-form"] input');
		const type = input.type;
		input.value = "zgw-unsent-value";
		await changeLanguage(m, rig, to);
		await rig.poll();
		const now = find(rig.body, '[data-part="prompt-form"] input');
		console.log(`unsent value ${login.prompt!.dialogId} ${from} -> ${to}: same field=${now === input} value=${JSON.stringify(now.value)}`);
		// The field itself stays, hidden or readable as it was: a field made again would be empty and would drop the cursor.
		ok(now === input, "the field was made again");
		strictEqual(now.type, type);
		strictEqual(now.value, "zgw-unsent-value");
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	step("text-entry-claude-paste-code", "panel", { login: PASTE, drive: claude }),
	step("text-entry-claude-account-name", "panel", { login: NAME, drive: claude }),
	step("text-entry-chatgpt-redirect", "panel", { login: CHATGPT_PASTE, drive: chatgpt }),
	step("choice-claude-method", "panel", { login: CLAUDE_CHOICE, drive: claude }),
	step("choice-chatgpt-method-with-terminal-help-open", "panel", { login: CHATGPT_CHOICE, drive: async (rig) => {
		await chatgpt(rig);
		await press(find(rig.body, '[data-action="terminal-only"][data-option]'));
	} }),
	step("claude-browser-login-spare-field", "panel", { login: SPARE, drive: claude }),
	step("unsupported-question-kind", "panel", { login: CONFIRM, drive: (rig) => signIn(rig, OAUTH) }),
	step("waiting-for-the-browser-no-question", "panel", { login: WAITING, drive: claude }),
	{ name: "a-second-sign-in-started-after-the-change-is-drawn-in-the-new-language", run: async (m) => {
		const stale: string[] = [];
		for (const [from, to] of DIRECTIONS) {
			const second = async (rig: Rig) => {
				rig.script[`POST ${LOGIN}/cancel`] = [{ login: CANCELLED }];
				await claude(rig);
				await press(find(rig.body, '[data-action="cancel-login"]'));
				strictEqual(rig.body.querySelector('[data-part="login"]'), null);
			};
			m.i18n.setLanguage(from, null);
			const rig = await mount(m, PASTE);
			await second(rig);
			await changeLanguage(m, rig, to);
			await claude(rig);
			const got = visible(rig.body);
			const reference = await mount(m, PASTE);
			await claude(reference);
			console.log(`\n=== second sign-in on the same page | ${from} -> ${to} | panel ===`);
			for (const [key, want] of visible(reference.body)) {
				if (!inScope("panel", key)) continue;
				const verdict = got.get(key) === want ? "ok" : "STAYS";
				if (verdict === "STAYS") stale.push(`${from}->${to} ${key}`);
				console.log(`${verdict.padEnd(12)} ${key}\n             shown=${JSON.stringify(got.get(key))} fresh=${JSON.stringify(want)}`);
			}
		}
		ok(stale.length === 0, `elements that stay in the old language:\n${stale.join("\n")}`);
	} },
	step("around-the-panel-while-a-question-is-open", "around", { login: PASTE, drive: claude }),
	step("around-the-panel-result-line-of-a-refused-answer", "around", { login: PASTE, drive: async (rig) => {
		rig.script[`POST ${LOGIN}/answer`] = [{ httpStatus: 400, ok: false, error: "invalid_answer" }];
		await claude(rig);
		await (find(rig.body, '[data-part="prompt-form"]') as unknown as { onsubmit(ev: FakeEvent): Promise<void> }).onsubmit(event(rig.body, "submit"));
		ok(rig.body.querySelector('[data-part="note"]'), "no refusal line");
	} }),
	step("around-the-panel-result-line-after-cancel", "around", { login: PASTE, drive: async (rig) => {
		rig.script[`POST ${LOGIN}/cancel`] = [{ login: CANCELLED }];
		await claude(rig);
		await press(find(rig.body, '[data-action="cancel-login"]'));
		ok(rig.body.querySelector('[data-part="login-end"]'), "no result line");
	} }),
	step("around-the-panel-open-api-key-form", "around", { login: PASTE, drive: (rig) => press(find(row(rig, KEY), '[data-action="key"]')) }),
	// The list is read again when a sign-in ends; here the gateway cannot answer by then, so the section shows the reason and Retry.
	step("around-the-panel-line-of-a-list-that-cannot-be-read", "around", { login: PASTE, drive: async (rig) => {
		rig.script[`POST ${LOGIN}/cancel`] = [{ login: CANCELLED }];
		rig.script[`GET ${ACCOUNTS_STATUS_PATH}`] = [{ httpStatus: 503, ok: false, error: "engine_not_ready" }];
		await claude(rig);
		await press(find(rig.body, '[data-action="cancel-login"]'));
		ok(rig.body.querySelector('[data-part="failure"]'), "no read-failure line");
	} }),
	{ name: "an-unsent-typed-code-survives-the-change", run: (m) => typedValueStays(m, PASTE) },
	{ name: "an-unsent-typed-account-name-survives-the-change", run: (m) => typedValueStays(m, NAME) },
];
