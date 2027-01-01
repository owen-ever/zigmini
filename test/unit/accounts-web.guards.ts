import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ACCOUNTS_PATH, ACCOUNTS_STATUS_PATH } from "../../src/accounts/api.ts";
import {
	CHATGPT_LOGIN_METHODS, CHATGPT_PROVIDER, CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX, CLAUDE_LOGIN_METHODS, CLAUDE_PROVIDER, PRIMARY_PROVIDERS,
} from "../../src/accounts/engine-methods.ts";
import type * as AccountsWeb from "../../web/accounts.js";
import type * as WebI18n from "../../web/i18n.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeEvent, type FakeNode } from "./agent-tool-web.guards.ts";

// Web onboarding todo 7: mutation guard tests for the "Model accounts" settings section
// (web/accounts.js). They take the modules as a parameter so the mutation run can execute them against a mutated copy.
// The page talks to a scripted gateway: each `METHOD path` has a queue of answers, the last one repeats, and a path
// without a queue fails like a lost connection. Expected texts are read from the dictionary, never written out here.

export interface Modules {
	readonly accounts: typeof AccountsWeb;
	readonly i18n: typeof WebI18n;
	/** The text of web/accounts.js. */
	readonly source: string;
}

const ROOT = join(import.meta.dir, "../..");
const OAUTH = "zgw-fake-oauth";
const KEY = "zgw-fake-key";
const XAI = "xai";
/** The fixture stand-ins for a pasted code and an API key; neither may stay anywhere in the page. */
const CODE = "zgw-test-code-55aa";
const SECRET = "zgw-test-secret-7f3a91";
const NAMES: Readonly<Record<string, string>> = {
	[CLAUDE_PROVIDER]: "Anthropic Subscription (Claude Pro/Max)", [CHATGPT_PROVIDER]: "ChatGPT Subscription", [OAUTH]: "ZGW fake OAuth", [KEY]: "ZGW fake key", [XAI]: "xAI",
};

type Account = AccountsWeb.AccountEntry;
type Provider = AccountsWeb.ProviderEntry;
type Login = AccountsWeb.LoginEntry;

function provider(id: string, authType: string, patch: Partial<Provider> = {}): Provider {
	return { id, name: NAMES[id] ?? id, authType, configured: false, deviceCodeOnly: false, accounts: [], ...patch };
}

/** The engine's listing order is kept on purpose out of the page's order: Claude and ChatGPT come third and fourth. */
function listing(patch: Readonly<Record<string, Partial<Provider>>> = {}, login: Login | null = null): AccountsWeb.Listing {
	const rows = [
		provider(KEY, "api_key"), provider(CHATGPT_PROVIDER, "oauth"), provider(XAI, "oauth", { deviceCodeOnly: true }), provider(XAI, "api_key", { deviceCodeOnly: true }),
		provider(CLAUDE_PROVIDER, "oauth"), provider(OAUTH, "oauth"),
	];
	return { providers: rows.map((row) => ({ ...row, ...(patch[`${row.id}/${row.authType}`] ?? {}) })), login };
}

function status(states: Readonly<Record<string, AccountsWeb.ProviderState>> = {}, unsupported = false): AccountsWeb.StatusBody {
	return {
		ready: Object.values(states).includes("ok"), unsupported,
		providers: [CLAUDE_PROVIDER, CHATGPT_PROVIDER, KEY, XAI, OAUTH].map((id) => ({ id, name: NAMES[id]!, state: states[id] ?? "none" })),
	};
}

interface Answer { readonly status: number; readonly body: unknown }
interface Call { readonly via: "owner" | "plain"; readonly method: string; readonly path: string; readonly body: Record<string, unknown> | null; readonly typed: readonly string[] }
interface Timer { readonly run: () => unknown; readonly ms: number; cancelled: boolean; fired: boolean }

const answer = (body: unknown, code = 200): Answer => ({ status: code, body });
const STATUS = `GET ${ACCOUNTS_STATUS_PATH}`;
const LIST = `GET ${ACCOUNTS_PATH}`;
const LOGIN = `${ACCOUNTS_PATH}/login`;
const TERMINAL = `GET ${ACCOUNTS_PATH}/terminal`;
/** Stands for the command of src/cli/setup.ts loginCommand. */
const COMMAND = "env A=/agent /bun /engine/omo";

function rig(m: Modules, script: Record<string, Answer[]>) {
	const document = new FakeDocument();
	const body = document.createElement("div");
	document.body.append(body);
	const calls: Call[] = [];
	const timers: Timer[] = [];
	const statuses: unknown[] = [];
	const copies: string[] = [];
	const clipboard = { works: true };
	const via = (kind: Call["via"]) => async (path: string, init: { method?: string; body?: string } = {}) => {
		const method = init.method ?? "GET";
		calls.push({ via: kind, method, path, body: init.body === undefined ? null : JSON.parse(init.body) as Record<string, unknown>, typed: body.querySelectorAll("input").map((input) => input.value) });
		// No guard sends this many requests: a page that reads in a loop fails here at once instead of running into a time limit.
		if (calls.length > 300) throw new Error("request loop");
		const queue = script[`${method} ${path}`];
		if (queue === undefined) throw new TypeError(`connection lost: ${method} ${path}`);
		const next = queue.length > 1 ? queue.shift()! : queue[0]!;
		return Response.json(next.body, { status: next.status });
	};
	const controller = m.accounts.mountAccounts({
		document, body, request: via("owner"), fetch: via("plain"),
		setTimeout: (run, ms) => {
			const timer: Timer = { run: () => { timer.fired = true; return run(); }, ms, cancelled: false, fired: false };
			timers.push(timer);
			return timer;
		},
		clearTimeout: (timer) => { (timer as Timer).cancelled = true; },
		onStatus: (read) => { statuses.push(read); },
		copy: async (text) => { copies.push(text); return clipboard.works; },
	});
	const sent = () => calls.filter((call) => call.method !== "GET").map((call) => [call.via, call.method, call.path, call.body]);
	/** The timers still waiting: neither cancelled nor run. */
	const live = () => timers.filter((timer) => !timer.cancelled && !timer.fired);
	return { document, body, calls, timers, statuses, copies, clipboard, controller, script, sent, live };
}

function one(root: FakeNode, selector: string): FakeNode {
	const node = root.querySelector(selector);
	if (node === null) throw new Error(`missing ${selector}`);
	return node;
}

const row = (root: FakeNode, id: string) => one(root, `[data-provider="${id}"]`);
const account = (root: FakeNode, id: string, name: string) => one(row(root, id), `[data-account="${name}"]`);
const actions = (root: FakeNode) => root.querySelectorAll("[data-action]").map((node) => node.getAttribute("data-action"));
const toggle = (root: FakeNode) => one(root, '[data-action="terminal-only"]');
const helps = (root: FakeNode) => root.querySelectorAll('[data-part="terminal-help"]');
/** What a help block holds, in order: each child's data-part, or its data-action for the button. */
const helpParts = (root: FakeNode) => one(root, '[data-part="terminal-help"]').children.map((node) => node.getAttribute("data-part") ?? node.getAttribute("data-action"));
const commandReads = (calls: readonly Call[]) => calls.filter((call) => `${call.method} ${call.path}` === TERMINAL).map((call) => call.via);
const event = (target: FakeNode, type = "click"): FakeEvent => ({ type, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });

/** A press on an enabled control, waited to its end; a disabled control takes none, like the browser. */
async function press(node: FakeNode): Promise<void> {
	if (node.disabled) return;
	await node.onclick?.call(node, event(node));
}

async function submit(form: FakeNode): Promise<FakeEvent> {
	const sent = event(form, "submit");
	const handler = (form as unknown as { onsubmit?: (ev: FakeEvent) => unknown }).onsubmit;
	if (typeof handler !== "function") throw new Error("form has no submit handler");
	await handler.call(form, sent);
	return sent;
}

/** Every string a node of the page holds outside a typed field: texts, attributes and data values. */
function held(root: FakeNode): string[] {
	const out: string[] = [];
	const walk = (node: FakeNode) => {
		out.push(node.text, node.className, node.title, node.placeholder, ...node.attrs.values(), ...Object.values(node.dataset));
		for (const child of node.children) walk(child);
	};
	walk(root);
	return out;
}

const SELECT: Login = { provider: OAUTH, phase: "prompt", url: "https://example.com/fake-login?state=1", progress: "Waiting for the fake sign-in to finish",
	prompt: { dialogId: "d-select", method: "select", title: "Select ZGW fake login method:", options: ["Browser login (default)", "Paste code login (headless)"], secret: false } };
const PASTE: Login = { provider: OAUTH, phase: "prompt", url: SELECT.url, progress: SELECT.progress,
	prompt: { dialogId: "d-paste", method: "input", title: "Paste the code shown after you sign in:", secret: true } };
const WAITING: Login = { provider: OAUTH, phase: "url", url: SELECT.url, progress: SELECT.progress };
const DONE: Login = { provider: OAUTH, phase: "done", url: SELECT.url, progress: SELECT.progress };
/** Bug 620: the code prompt the engine opens in a Claude login, in a Browser login too (oauth-login.js signInThroughCli). */
const CLAUDE_PASTE = { dialogId: "d-paste", method: "input", title: "Paste the code Anthropic shows after you sign in:", placeholder: "https://example.com/manual-code", secret: true } as const;
const CLAUDE_BROWSER: Login = { provider: CLAUDE_PROVIDER, phase: "prompt", method: CLAUDE_LOGIN_METHODS.browser.id, url: SELECT.url, prompt: CLAUDE_PASTE };
/** The ChatGPT method select, whose second option only the terminal can finish. */
const METHODS: Login = { provider: CHATGPT_PROVIDER, phase: "prompt", prompt: { dialogId: "d-methods", method: "select", title: "Select login method:", secret: false,
	options: [CHATGPT_LOGIN_METHODS.browser.label, CHATGPT_LOGIN_METHODS.deviceCode.label] } };
/** Two device-code providers: xAI takes an API key too, the fake OAuth one does not. */
const TWO_TERMINAL = { [`${OAUTH}/oauth`]: { deviceCodeOnly: true } };
const CLAUDE_ACCOUNTS: readonly Account[] = [
	{ name: "default", pinned: true, canTest: true, store: "claude-cli", signIn: "needs_sign_in" }, { name: "work", pinned: false, canTest: true, store: "claude-cli", signIn: "signed_in" },
	{ name: "env-1", pinned: false, canTest: false, source: "env" }, { name: "held", pinned: false, canTest: false, blocked: true, blockedReason: "auth_error" }, { name: "spare", pinned: false, canTest: false, unused: true },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "constants-the-engine-facts-and-paths-the-page-repeats-equal-the-gateways", run: ({ accounts: m }) => {
		deepStrictEqual([m.CLAUDE_PROVIDER, m.CHATGPT_PROVIDER, [...m.PRIMARY_PROVIDERS]], [CLAUDE_PROVIDER, CHATGPT_PROVIDER, [...PRIMARY_PROVIDERS]]);
		strictEqual(m.DEVICE_CODE_LABEL, CHATGPT_LOGIN_METHODS.deviceCode.label);
		strictEqual(m.ACCOUNT_NAME_PROMPT_PREFIX, CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX);
		strictEqual(m.CLAUDE_BROWSER_METHOD, CLAUDE_LOGIN_METHODS.browser.id);
		// Work 47ca2c5d: the methods the page names itself are the engine's two Claude methods, and the browser one alone is recommended.
		deepStrictEqual(Object.entries(m.CLAUDE_METHODS).map(([label, method]) => [label, method.key, method.recommended]),
			[[CLAUDE_LOGIN_METHODS.browser.label, "browser", true], [CLAUDE_LOGIN_METHODS.copyCode.label, "code", false]]);
		deepStrictEqual([m.ACCOUNTS_PATH, m.ACCOUNTS_STATUS_PATH], [ACCOUNTS_PATH, ACCOUNTS_STATUS_PATH]);
		// Once a second: the plan's bounded poll of the access restart uses the same step (web/app.js ACCESS_POLL_MS).
		strictEqual(m.LOGIN_POLL_MS, 1000);
	} },
	{ name: "rows-one-row-per-provider-with-claude-and-chatgpt-first-and-the-rest-in-the-engines-order", run: ({ accounts: m }) => {
		const rows = m.providerRows(listing({
			[`${CLAUDE_PROVIDER}/oauth`]: { configured: true, accounts: CLAUDE_ACCOUNTS }, [`${KEY}/api_key`]: { configured: true, keyHint: "3a91" },
		}), status({ [CLAUDE_PROVIDER]: "needs_attention", [KEY]: "ok" }));
		deepStrictEqual(rows.map((entry) => entry.id), [KEY, CHATGPT_PROVIDER, XAI, CLAUDE_PROVIDER, OAUTH]);
		const groups = m.providerGroups(rows);
		deepStrictEqual([groups.primary.map((entry) => entry.id), groups.other.map((entry) => entry.id)], [[CLAUDE_PROVIDER, CHATGPT_PROVIDER], [KEY, XAI, OAUTH]]);
		const by = (id: string) => rows.find((entry) => entry.id === id)!;
		deepStrictEqual(by(CLAUDE_PROVIDER), { id: CLAUDE_PROVIDER, name: NAMES[CLAUDE_PROVIDER], primary: true, signIn: true, key: false, keyHint: null, configured: true,
			deviceCodeOnly: false, state: "needs_attention", accounts: CLAUDE_ACCOUNTS });
		deepStrictEqual(by(KEY), { id: KEY, name: NAMES[KEY], primary: false, signIn: false, key: true, keyHint: "3a91", configured: true, deviceCodeOnly: false, state: "ok", accounts: [] });
		// A provider the engine lists once per sign-in kind is one row that offers both.
		deepStrictEqual([by(XAI).signIn, by(XAI).key, by(XAI).deviceCodeOnly, by(XAI).configured, by(XAI).state], [true, true, true, false, "none"]);
		// Only the listed primary shows: a gateway that lists ChatGPT alone has no Claude row.
		const alone = m.providerGroups(m.providerRows({ providers: [provider(CHATGPT_PROVIDER, "oauth")], login: null }, status()));
		deepStrictEqual([alone.primary.map((entry) => entry.id), alone.other], [[CHATGPT_PROVIDER], []]);
		// Without a status read a configured provider counts as signed in and any other as not.
		deepStrictEqual(m.providerRows(listing({ [`${OAUTH}/oauth`]: { configured: true } }), null).map((entry) => entry.state), ["none", "none", "none", "none", "ok"]);
		deepStrictEqual(m.providerRows(null, status()), []);
	} },
	{ name: "rows-an-account-offers-test-only-where-the-gateway-says-so-and-nothing-for-an-environment-account", run: ({ accounts: m }) => {
		const claude = m.providerRows(listing({ [`${CLAUDE_PROVIDER}/oauth`]: { configured: true, accounts: CLAUDE_ACCOUNTS } }), status())[3]!;
		deepStrictEqual(m.accountRows(claude), [
			{ name: "default", pinned: true, readOnly: false, needsSignIn: true, blocked: null, unused: false, canTest: true, canUp: false, canDown: true },
			{ name: "work", pinned: false, readOnly: false, needsSignIn: false, blocked: null, unused: false, canTest: true, canUp: true, canDown: true },
			{ name: "env-1", pinned: false, readOnly: true, needsSignIn: false, blocked: null, unused: false, canTest: false, canUp: false, canDown: false },
			{ name: "held", pinned: false, readOnly: false, needsSignIn: false, blocked: "auth_error", unused: false, canTest: false, canUp: true, canDown: true },
			{ name: "spare", pinned: false, readOnly: false, needsSignIn: false, blocked: null, unused: true, canTest: false, canUp: true, canDown: false },
		]);
		// Improvement 903: the page repeats no rule of its own: the gateway's answer counts on any provider and for any kind of login.
		const answers = [{ name: "a", pinned: false, canTest: true }, { name: "b", pinned: false, canTest: false, store: "claude-cli" }];
		for (const id of [CLAUDE_PROVIDER, CHATGPT_PROVIDER]) {
			const row = m.providerRows({ providers: [provider(id, "oauth", { configured: true, accounts: answers })], login: null }, status())[0]!;
			deepStrictEqual(m.accountRows(row).map((entry) => entry.canTest), [true, false], id);
		}
		// A signed-out login reads as needing a sign-in; a block without a reason still shows as blocked.
		const odd = m.providerRows({ providers: [provider(OAUTH, "oauth", { accounts: [{ name: "a", pinned: false, canTest: false, signedOut: true }, { name: "b", pinned: false, canTest: false, blocked: true }] })], login: null }, null)[0]!;
		deepStrictEqual(m.accountRows(odd).map((entry) => [entry.needsSignIn, entry.blocked]), [[true, null], [false, ""]]);
		// Moving swaps two stored accounts; the environment account is no part of the order the gateway takes.
		deepStrictEqual(m.movedNames(claude, "work", -1), ["work", "default", "held", "spare"]);
		deepStrictEqual(m.movedNames(claude, "work", 1), ["default", "held", "work", "spare"]);
		deepStrictEqual(m.movedNames(claude, "held", 1), ["default", "work", "spare", "held"]);
	} },
	{ name: "rows-the-last-usable-account-is-the-only-used-account-of-the-only-ok-provider", run: ({ accounts: m }) => {
		const two = [{ name: "default", pinned: false, canTest: false }, { name: "login-2", pinned: false, canTest: false }];
		const rows = (patch: Readonly<Record<string, Partial<Provider>>>, states: Readonly<Record<string, AccountsWeb.ProviderState>>) => m.providerRows(listing(patch), status(states));
		const single = rows({ [`${OAUTH}/oauth`]: { configured: true, accounts: [two[0]!] } }, { [OAUTH]: "ok" });
		strictEqual(m.lastUsable(single, OAUTH, "default"), true);
		strictEqual(m.lastUsable(single, OAUTH, "other"), false);
		strictEqual(m.lastUsable(single, KEY, "default"), false);
		strictEqual(m.lastUsable(rows({ [`${OAUTH}/oauth`]: { configured: true, accounts: two } }, { [OAUTH]: "ok" }), OAUTH, "default"), false);
		// A login the engine never uses does not count: removing the other one leaves nothing usable.
		strictEqual(m.lastUsable(rows({ [`${OAUTH}/oauth`]: { configured: true, accounts: [two[0]!, { name: "spare", pinned: false, canTest: false, unused: true }] } }, { [OAUTH]: "ok" }), OAUTH, "default"), true);
		const both = rows({ [`${OAUTH}/oauth`]: { configured: true, accounts: [two[0]!] }, [`${KEY}/api_key`]: { configured: true, keyHint: "3a91" } }, { [OAUTH]: "ok", [KEY]: "ok" });
		strictEqual(m.lastUsable(both, OAUTH, "default"), false);
		// A provider that must sign in again answers no turn, so the key is the last usable one; a key has no account name.
		const key = rows({ [`${OAUTH}/oauth`]: { configured: true, accounts: [two[0]!] }, [`${KEY}/api_key`]: { configured: true, keyHint: "3a91" } }, { [OAUTH]: "needs_attention", [KEY]: "ok" });
		strictEqual(m.lastUsable(key, KEY, null), true);
		strictEqual(m.lastUsable(key, OAUTH, "default"), false);
		strictEqual(m.lastUsable(rows({}, {}), OAUTH, "default"), false);
	} },
	{ name: "login-the-view-keeps-prompts-verbatim-links-only-https-and-marks-the-device-code-option", run: ({ accounts: m, i18n }) => {
		strictEqual(m.loginPanel(null), null);
		for (const [phase, running] of [["starting", true], ["url", true], ["prompt", true], ["done", false], ["failed", false], ["interrupted", false]] as const) {
			strictEqual(m.loginRunning({ provider: OAUTH, phase }), running, phase);
			strictEqual(m.loginPanel({ provider: OAUTH, phase })!.running, running, phase);
		}
		deepStrictEqual([m.loginRunning(null), m.loginRunning(undefined)], [false, false]);
		const select = m.loginPanel(SELECT)!;
		deepStrictEqual([select.provider, select.phase, select.link, select.progress, select.error], [OAUTH, "prompt", SELECT.url, SELECT.progress, false]);
		// A provider the page does not know: every option is the engine's own, in its order, and so is the question.
		deepStrictEqual(select.prompt, { dialogId: "d-select", kind: "select", title: "Select ZGW fake login method:", message: null, placeholder: null, helper: null, masked: true, spare: false, known: false,
			options: ["Browser login (default)", "Paste code login (headless)"].map((label) => ({ label, name: null, reason: null, recommended: false, terminalOnly: false })) });
		// A sign-in address that is not https is never a link (the gateway ends such a login; the page does not rely on it).
		for (const url of ["http://example.com/x", "javascript:alert(1)", "//example.com/x", ""]) strictEqual(m.loginPanel({ ...WAITING, url })!.link, null, url);
		strictEqual(m.loginPanel({ provider: OAUTH, phase: "starting" })!.link, null);
		deepStrictEqual([m.loginPanel(WAITING)!.prompt, m.loginPanel(WAITING)!.progress], [null, SELECT.progress]);
		strictEqual(m.loginPanel({ provider: OAUTH, phase: "starting" })!.progress, null);
		const prompt = (login: Login) => m.loginPanel(login)!.prompt!;
		const typed = prompt({ ...PASTE, prompt: { ...PASTE.prompt!, message: "second line", placeholder: "code" } });
		deepStrictEqual([typed.kind, typed.message, typed.placeholder, typed.options, typed.helper], ["input", "second line", "code", [], null]);
		strictEqual(prompt({ ...PASTE, prompt: { ...PASTE.prompt!, method: "editor" } }).kind, "input");
		strictEqual(prompt({ ...PASTE, prompt: { ...PASTE.prompt!, method: "confirm" } }).kind, "other");
		// Plan D5: only the ChatGPT device-code method is the terminal's; the same label of another provider is not.
		const methods = { ...SELECT.prompt!, options: [CHATGPT_LOGIN_METHODS.browser.label, CHATGPT_LOGIN_METHODS.deviceCode.label] };
		deepStrictEqual(prompt({ ...SELECT, provider: CHATGPT_PROVIDER, prompt: methods }).options.map((option) => option.terminalOnly), [false, true]);
		deepStrictEqual(prompt({ ...SELECT, prompt: methods }).options.map((option) => option.terminalOnly), [false, false]);
		deepStrictEqual([m.terminalOnlyOption(CHATGPT_PROVIDER, m.DEVICE_CODE_LABEL), m.terminalOnlyOption(CLAUDE_PROVIDER, m.DEVICE_CODE_LABEL), m.terminalOnlyOption(CHATGPT_PROVIDER, "Browser login (default)")], [true, false, false]);
		// Helper lines exist for the typed prompts of the two primary providers only, each with its own text in both languages. A
		// method question has none: each method the page knows says itself why to take it (work 47ca2c5d).
		const helpers = [
			prompt({ ...SELECT, provider: CLAUDE_PROVIDER }).helper, prompt({ ...PASTE, provider: CLAUDE_PROVIDER }).helper,
			prompt({ ...PASTE, provider: CLAUDE_PROVIDER, prompt: { ...PASTE.prompt!, title: `${CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX}default; press Enter to add account-2)` } }).helper,
			prompt({ ...SELECT, provider: CHATGPT_PROVIDER }).helper, prompt({ ...PASTE, provider: CHATGPT_PROVIDER }).helper,
		];
		deepStrictEqual(helpers, [null, "accounts.helper.claude.paste", "accounts.helper.claude.name", null, "accounts.helper.chatgpt.paste"]);
		// The name prompt is Claude's: the same title under ChatGPT is an ordinary typed prompt.
		strictEqual(prompt({ ...PASTE, provider: CHATGPT_PROVIDER, prompt: { ...PASTE.prompt!, title: `${CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX}default)` } }).helper, "accounts.helper.chatgpt.paste");
		// What is typed stays hidden (a code or a key) except that name: Claude's code prompt, and the same title under another provider, stay hidden.
		const naming = { ...PASTE.prompt!, title: `${CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX}default; press Enter to add account-2)` };
		deepStrictEqual([prompt(PASTE).masked, prompt({ ...PASTE, provider: CLAUDE_PROVIDER }).masked, prompt({ ...PASTE, provider: CLAUDE_PROVIDER, prompt: naming }).masked,
			prompt({ ...PASTE, provider: CHATGPT_PROVIDER, prompt: naming }).masked, prompt({ ...PASTE, prompt: naming }).masked], [true, true, false, true, true]);
		for (const key of helpers.filter((helper) => helper !== null)) {
			const texts = (["en", "ko"] as const).map((lang) => { i18n.setLanguage(lang, null); return i18n.t(key); });
			i18n.setLanguage("en", null);
			ok(texts.every((text) => text !== key && text.trim() !== ""), key);
			notStrictEqual(texts[0], texts[1], key);
		}
	} },
	{ name: "login-a-sign-in-that-ends-in-the-browser-keeps-its-typed-question-as-the-spare-way-and-any-other-asks-it", run: ({ accounts: m, i18n }) => {
		const { t } = i18n;
		// Bug 620: the engine opens its code prompt in a Claude Browser login too and closes it itself once the browser approval
		// arrives; the gateway's view names the method the user picked, so the page can tell the two Claude logins apart.
		const view = m.loginPanel(CLAUDE_BROWSER)!;
		deepStrictEqual([view.stage, view.line, view.link, view.prompt!.spare, view.prompt!.kind, view.prompt!.helper], ["open", t("accounts.login.open"), SELECT.url, true, "input", "accounts.helper.claude.paste"]);
		// The same state while the address waits with no prompt open; before its address the login starts like any other.
		deepStrictEqual([m.loginPanel({ provider: CLAUDE_PROVIDER, phase: "url", method: "browser", url: SELECT.url })!.stage, m.loginPanel({ provider: CLAUDE_PROVIDER, phase: "starting", method: "browser" })!.stage], ["open", "starting"]);
		// Work 47ca2c5d: a ChatGPT sign-in goes straight to its address, and the engine's "or paste the redirect URL" is its spare way too.
		const direct: Login = { provider: CHATGPT_PROVIDER, phase: "prompt", url: SELECT.url, prompt: CLAUDE_PASTE };
		deepStrictEqual([m.loginPanel(direct)!.stage, m.loginPanel(direct)!.prompt!.spare, m.loginPanel(direct)!.prompt!.helper], ["open", true, "accounts.helper.chatgpt.paste"]);
		// Without an address there is nothing to approve yet: the same ChatGPT question is then one to answer.
		deepStrictEqual([m.loginPanel({ ...direct, url: undefined })!.stage, m.loginPanel({ ...direct, url: undefined })!.prompt!.spare], ["ask", false]);
		// A Copy code login, a view without a method (a gateway before bug 620) and a provider the page does not know ask the question as the step to do.
		const asking: Login[] = [
			{ ...CLAUDE_BROWSER, method: CLAUDE_LOGIN_METHODS.copyCode.id }, { provider: CLAUDE_PROVIDER, phase: "prompt", url: SELECT.url, prompt: CLAUDE_PASTE }, { ...CLAUDE_BROWSER, provider: OAUTH },
		];
		for (const login of asking) {
			const other = m.loginPanel(login)!;
			deepStrictEqual([other.stage, other.line, other.prompt!.spare], ["ask", t("accounts.login.prompt"), false], `${login.provider} ${login.method}`);
		}
		// Only the typed prompt is the spare: a select and the account name are questions the user answers.
		const naming = { ...CLAUDE_PASTE, title: `${CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX}default; press Enter to add account-2)` };
		for (const prompt of [SELECT.prompt!, naming]) {
			const asked = m.loginPanel({ ...CLAUDE_BROWSER, prompt })!;
			deepStrictEqual([asked.stage === "open", asked.prompt!.spare], [false, false], prompt.title);
		}
	} },
	{ name: "login-the-state-a-sign-in-shows-follows-the-gateways-view-and-whether-its-address-was-opened", run: ({ accounts: m, i18n: { t } }) => {
		const bare: Login = { provider: CLAUDE_PROVIDER, phase: "prompt", prompt: CLAUDE_PASTE };
		const table: readonly (readonly [AccountsWeb.LoginStage, Login])[] = [
			["starting", { provider: OAUTH, phase: "starting" }],
			// Running with neither a question nor an address that may be opened: there is nothing to press yet.
			["starting", { provider: OAUTH, phase: "url" }], ["starting", { ...WAITING, url: "http://example.com/x" }],
			["choose", SELECT], ["choose", METHODS], ["ask", PASTE], ["ask", bare],
			["other", { ...PASTE, prompt: { ...PASTE.prompt!, method: "confirm" } }],
			["open", WAITING], ["open", CLAUDE_BROWSER], ["waiting", { ...WAITING, opened: true }], ["waiting", { ...CLAUDE_BROWSER, opened: true }],
			// An opened address does not hide a question the user has to answer.
			["ask", { ...PASTE, opened: true }], ["choose", { ...SELECT, opened: true }],
			["done", DONE], ["done", { ...DONE, opened: true, seen: true }],
			["failed", { provider: OAUTH, phase: "failed", error: "cancelled" }], ["failed", { provider: OAUTH, phase: "interrupted", error: "update" }], ["failed", { provider: OAUTH, phase: "some_new_phase" }],
		];
		for (const [want, login] of table) deepStrictEqual([m.loginPanel(login)!.stage, m.loginPanel(login)!.error], [want, want === "failed"], JSON.stringify(login));
		// Only the gateway's own mark counts as opened.
		deepStrictEqual([m.loginPanel({ ...WAITING, opened: false })!.stage, m.loginPanel(WAITING)!.opened, m.loginPanel({ ...WAITING, opened: true })!.opened], ["open", false, true]);
		// The numbered steps: three that end in waiting for an address to open, three that end in the answer while a question stands
		// beside an address not yet opened, and none in every other state.
		const steps = (login: Login) => m.loginPanel(login)!.steps;
		deepStrictEqual([steps(WAITING), steps(PASTE)], [["accounts.login.step.press", "accounts.login.step.approve", "accounts.login.step.wait"], ["accounts.login.step.press", "accounts.login.step.signIn", "accounts.login.step.answer"]]);
		for (const login of [{ ...PASTE, opened: true }, { ...WAITING, opened: true }, SELECT, bare, DONE, { provider: OAUTH, phase: "starting" }]) deepStrictEqual(steps(login), [], JSON.stringify(login));
		deepStrictEqual([m.loginPanel({ ...WAITING, opened: true })!.line, m.loginPanel({ provider: OAUTH, phase: "starting" })!.line], [t("accounts.login.waiting"), t("accounts.login.starting")]);
	} },
	{ name: "login-the-browser-method-of-claude-comes-first-as-recommended-and-every-other-option-stays-as-the-engine-sends-it", run: ({ accounts: m, i18n }) => {
		const { browser, copyCode } = CLAUDE_LOGIN_METHODS;
		const asked = (provider: string, options: readonly string[]) => m.loginPanel({ provider, phase: "prompt", prompt: { ...SELECT.prompt!, options } })!;
		// The page's order does not lean on the engine's: here the engine lists the code method first.
		const claude = asked(CLAUDE_PROVIDER, [copyCode.label, browser.label]);
		deepStrictEqual([claude.prompt!.known, claude.line, claude.prompt!.options], [true, i18n.t("accounts.login.choose"), [
			{ label: browser.label, name: "accounts.method.browser", reason: "accounts.method.browser.reason", recommended: true, terminalOnly: false },
			{ label: copyCode.label, name: "accounts.method.code", reason: "accounts.method.code.reason", recommended: false, terminalOnly: false },
		]]);
		// One method the page names is a question in its own words too.
		deepStrictEqual([asked(CLAUDE_PROVIDER, [browser.label]).prompt!.known, asked(CLAUDE_PROVIDER, [copyCode.label]).prompt!.options.map((option) => option.recommended)], [true, [false]]);
		// An option the page does not know keeps the engine's label and its place behind the recommended one; the question is then the engine's own.
		const mixed = asked(CLAUDE_PROVIDER, ["Some new method", copyCode.label, browser.label]);
		deepStrictEqual([mixed.prompt!.known, mixed.line, mixed.prompt!.options.map((option) => [option.label, option.name, option.reason, option.recommended])],
			[false, i18n.t("accounts.login.prompt"), [[browser.label, "accounts.method.browser", "accounts.method.browser.reason", true], ["Some new method", null, null, false], [copyCode.label, "accounts.method.code", "accounts.method.code.reason", false]]]);
		// The same labels under another provider are that provider's own: no name, no recommendation, the engine's order and question.
		for (const provider of [CHATGPT_PROVIDER, OAUTH]) {
			const other = asked(provider, [copyCode.label, browser.label]);
			deepStrictEqual([other.prompt!.known, other.line, other.prompt!.options.map((option) => [option.label, option.name, option.reason, option.recommended])],
				[false, i18n.t("accounts.login.prompt"), [[copyCode.label, null, null, false], [browser.label, null, null, false]]], provider);
		}
		// A question that is no choice has no options, and no words of the page stand in for its title.
		deepStrictEqual([m.loginPanel(PASTE)!.prompt!.known, m.loginPanel(PASTE)!.prompt!.options], [false, []]);
		// Every name, every reason, the word "Recommended" and the page's question have their own text in both languages.
		for (const key of ["accounts.login.recommended", "accounts.login.choose", ...claude.prompt!.options.flatMap((option) => [option.name!, option.reason!])]) {
			const texts = (["en", "ko"] as const).map((lang) => { i18n.setLanguage(lang, null); return i18n.t(key); });
			i18n.setLanguage("en", null);
			ok(texts.every((text) => text !== key && text.trim() !== ""), key);
			notStrictEqual(texts[0], texts[1], key);
		}
	} },
	{ name: "login-every-end-has-its-own-line-and-a-failure-carries-the-engines-message", run: ({ accounts: m, i18n: { t } }) => {
		const line = (login: Login) => m.loginPanel(login)!.line;
		strictEqual(line({ provider: OAUTH, phase: "starting" }), t("accounts.login.starting"));
		strictEqual(line(WAITING), t("accounts.login.open"));
		strictEqual(line(SELECT), t("accounts.login.prompt"));
		deepStrictEqual([line(DONE), m.loginPanel(DONE)!.error], [t("accounts.login.done"), false]);
		for (const code of ["unsafe_url", "deadline", "cancelled", "engine_error"]) {
			const failed = m.loginPanel({ provider: OAUTH, phase: "failed", error: code })!;
			deepStrictEqual([failed.line, failed.error], [t(`accounts.login.failed.${code}`), true], code);
		}
		// The engine's own failure text is shown after the page's line; without one the line stands alone.
		strictEqual(line({ provider: OAUTH, phase: "failed", error: "login_failed", message: "The pasted code was not accepted" }), `${t("accounts.login.failed.login_failed")} The pasted code was not accepted`);
		strictEqual(line({ provider: OAUTH, phase: "failed", error: "login_failed" }), t("accounts.login.failed.login_failed"));
		// A code this page does not know is shown as the code, never as a missing dictionary key.
		strictEqual(line({ provider: OAUTH, phase: "failed", error: "new_engine_code" }), t("accounts.login.failed.other", { code: "new_engine_code" }));
		for (const reason of ["gateway_restarted", "engine_disconnected", "update"]) {
			const stopped = m.loginPanel({ provider: OAUTH, phase: "interrupted", error: reason })!;
			deepStrictEqual([stopped.line, stopped.error], [t("accounts.login.interrupted"), true], reason);
		}
		const lines = [line({ provider: OAUTH, phase: "starting" }), line(WAITING), line(SELECT), line(DONE), line({ provider: OAUTH, phase: "failed", error: "deadline" }), line({ provider: OAUTH, phase: "interrupted" })];
		strictEqual(new Set(lines).size, lines.length);
	} },
	{ name: "errors-a-refusal-reads-as-its-own-line-and-the-gateways-sentence-is-kept-where-it-wrote-one", run: ({ accounts: m, i18n: { t } }) => {
		strictEqual(m.failureLine(0, null), t("accounts.error.network"));
		for (const code of ["accounts_busy", "login_in_progress", "prompt_gone", "invalid_answer", "key_rejected", "test_unsupported", "engine_not_ready"]) {
			// The message of these is a field name or a reason word, not a sentence for the user.
			strictEqual(m.failureLine(409, { ok: false, error: code, message: "maintenance" }), t(`accounts.error.${code}`), code);
		}
		strictEqual(m.failureLine(502, { ok: false, error: "engine_error", message: "account_reset: Provider account not found." }), t("accounts.error.engine_error", { message: "account_reset: Provider account not found." }));
		strictEqual(m.failureLine(502, { ok: false, error: "engine_error" }), t("accounts.error.engine_error", { message: "" }));
		// The gateway's own bilingual refusals (Mac only, device code, phone link) are shown as written.
		strictEqual(m.failureLine(409, { ok: false, error: "device_code_unsupported", message: "This sign-in needs a device code" }), "This sign-in needs a device code");
		strictEqual(m.failureLine(403, { ok: false, code: "mac_only", error: "forbidden_origin", message: "Only on the Mac" }), "Only on the Mac");
		for (const body of [null, {}, { error: 5 }, { error: "new_code" }, { error: "new_code", message: "" }, { message: 7 }]) strictEqual(m.failureLine(500, body), t("accounts.error.http", { status: 500 }), JSON.stringify(body));
		strictEqual(m.failureLine(404, "plain"), t("accounts.error.http", { status: 404 }));
	} },
	{ name: "panel-before-any-account-the-section-lists-claude-and-chatgpt-with-sign-in-and-the-rest-under-other", run: async (m) => {
		const { t } = m.i18n;
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing())] });
		await r.controller.start();
		// The status is open to every caller; the listing is the Mac's and goes out with the owner proof.
		deepStrictEqual(r.calls.map((call) => [call.via, call.method, call.path]), [["plain", "GET", ACCOUNTS_STATUS_PATH], ["owner", "GET", ACCOUNTS_PATH]]);
		deepStrictEqual(r.statuses, [status()]);
		const primary = one(r.body, '[data-part="primary"]');
		deepStrictEqual(primary.children.map((item) => [item.getAttribute("data-provider"), item.getAttribute("data-state"), actions(item)]),
			[[CLAUDE_PROVIDER, "none", ["sign-in"]], [CHATGPT_PROVIDER, "none", ["sign-in"]]]);
		for (const item of primary.children) {
			const signIn = one(item, '[data-action="sign-in"]');
			deepStrictEqual([signIn.tagName, signIn.type, signIn.disabled, signIn.textContent, signIn.classList.contains("text-btn")], ["button", "button", false, t("accounts.signIn"), true]);
			deepStrictEqual([one(item, ".device-name").textContent, one(item, ".device-sub").textContent], [NAMES[item.getAttribute("data-provider")!], t("accounts.state.none")]);
		}
		const other = one(r.body, '[data-part="other"]');
		deepStrictEqual([other.tagName, one(other, "summary").textContent], ["details", t("accounts.other", { count: 3 })]);
		deepStrictEqual(other.querySelectorAll("[data-provider]").map((item) => [item.getAttribute("data-provider"), actions(item)]),
			[[KEY, ["key"]], [XAI, ["terminal-only", "key"]], [OAUTH, ["sign-in"]]]);
		strictEqual(one(row(r.body, KEY), '[data-action="key"]').textContent, t("accounts.key.enter"));
		deepStrictEqual([one(r.body, '[data-part="summary"]').textContent, one(r.body, '[data-part="summary"]').getAttribute("role")], [t("accounts.summary.none"), "status"]);
		strictEqual(one(r.body, '[data-part="intro"]').textContent, t("accounts.intro"));
		deepStrictEqual([r.live(), r.sent()], [[], []]);
		// No field, no login panel, no confirmation and no note before the user asks for one.
		deepStrictEqual(r.body.querySelectorAll('input, [data-part="login"], [data-part="confirm"], [data-part="note"]'), []);
	} },
	{ name: "panel-accounts-show-their-state-and-offer-test-only-on-claude-labelled-as-one-short-request", run: async (m) => {
		const { t } = m.i18n;
		const page = listing({
			[`${CLAUDE_PROVIDER}/oauth`]: { configured: true, accounts: CLAUDE_ACCOUNTS }, [`${KEY}/api_key`]: { configured: true, keyHint: "3a91" },
			[`${OAUTH}/oauth`]: { configured: true, accounts: [{ name: "default", pinned: false, canTest: false }] },
		});
		const r = rig(m, { [STATUS]: [answer(status({ [CLAUDE_PROVIDER]: "needs_attention", [KEY]: "ok", [OAUTH]: "ok" }))], [LIST]: [answer(page)] });
		await r.controller.start();
		strictEqual(one(r.body, '[data-part="summary"]').textContent, t("accounts.summary.attention"));
		const claude = row(r.body, CLAUDE_PROVIDER);
		deepStrictEqual([claude.getAttribute("data-state"), one(claude, ".account-head .device-sub").textContent, one(claude, '[data-action="sign-in"]').textContent],
			["needs_attention", t("accounts.state.needs_attention"), t("accounts.addAccount")]);
		deepStrictEqual(claude.querySelectorAll("[data-account]").map((item) => [item.getAttribute("data-account"), one(item, ".device-sub").textContent, actions(item)]), [
			["default", `${t("accounts.account.pinned")} · ${t("accounts.account.needsSignIn")}`, ["relogin", "test", "pin", "down", "remove"]],
			["work", t("accounts.state.ok"), ["relogin", "test", "pin", "up", "down", "remove"]],
			["env-1", t("accounts.account.env"), []],
			["held", t("accounts.account.blocked", { reason: "auth_error" }), ["relogin", "pin", "up", "down", "remove"]],
			["spare", t("accounts.account.unused"), ["relogin", "up", "remove"]],
		]);
		// The number counts from one in the provider's own order, and the mark is on the accounts that need the user: one to sign in to, one that is blocked.
		deepStrictEqual(claude.querySelectorAll("[data-account]").map((item) => [one(item, ".account-number").textContent, item.getAttribute("data-state")]),
			[["1", "needs_attention"], ["2", null], ["3", null], ["4", "needs_attention"], ["5", null]]);
		const test = one(account(r.body, CLAUDE_PROVIDER, "work"), '[data-action="test"]');
		// Plan G24: the button's own label says what a press costs (the dictionary text of accounts.test).
		strictEqual(test.textContent, t("accounts.test"));
		deepStrictEqual([one(account(r.body, CLAUDE_PROVIDER, "default"), '[data-action="pin"]').getAttribute("aria-pressed"), one(account(r.body, CLAUDE_PROVIDER, "default"), '[data-action="pin"]').textContent],
			["true", t("accounts.unpin")]);
		deepStrictEqual([one(account(r.body, CLAUDE_PROVIDER, "work"), '[data-action="pin"]').getAttribute("aria-pressed"), one(account(r.body, CLAUDE_PROVIDER, "work"), '[data-action="pin"]').textContent],
			["false", t("accounts.pin")]);
		for (const [action, key] of [["up", "accounts.up"], ["down", "accounts.down"]] as const) strictEqual(one(account(r.body, CLAUDE_PROVIDER, "work"), `[data-action="${action}"]`).getAttribute("aria-label"), t(key));
		// No Test anywhere else; one account is enough for the start button to read "Add an account".
		deepStrictEqual([actions(row(r.body, OAUTH)), one(row(r.body, OAUTH), '[data-action="sign-in"]').textContent], [["sign-in", "relogin", "pin", "remove"], t("accounts.addAccount")]);
		// A stored key shows its hint and can be replaced or removed.
		const key = row(r.body, KEY);
		deepStrictEqual([one(key, ".device-sub").textContent, actions(key), one(key, '[data-action="key"]').textContent],
			[`${t("accounts.state.ok")} · ${t("accounts.key.hint", { hint: "3a91" })}`, ["key", "remove-key"], t("accounts.key.replace")]);
		strictEqual(one(r.body, '[data-part="summary"]').textContent === t("accounts.summary.ready"), false);
		const ready = rig(m, { [STATUS]: [answer(status({ [OAUTH]: "ok" }))], [LIST]: [answer(page)] });
		await ready.controller.start();
		strictEqual(one(ready.body, '[data-part="summary"]').textContent, t("accounts.summary.ready"));
	} },
	{ name: "panel-a-terminal-only-provider-opens-and-closes-a-help-block-with-the-command-read-once", run: async (m) => {
		const { t } = m.i18n;
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing(TWO_TERMINAL))], [TERMINAL]: [answer({ command: COMMAND })] });
		await r.controller.start();
		const xai = () => row(r.body, XAI);
		const press1 = toggle(xai());
		deepStrictEqual([press1.tagName, press1.type, press1.disabled, press1.textContent, press1.getAttribute("aria-expanded"), press1.classList.contains("text-btn")],
			["button", "button", false, t("accounts.terminalOnly"), "false", true]);
		const tip = one(xai(), ".info-tip");
		deepStrictEqual([tip.tagName, tip.type, tip.getAttribute("data-tip-keep"), tip.getAttribute("data-tip"), tip.getAttribute("aria-label"), tip.textContent],
			["button", "button", "", t("accounts.terminalOnly.tip"), t("accounts.details"), "i"]);
		// The toggle and its icon are one group, so a narrow row wraps them together and the icon never lands beside another button.
		deepStrictEqual([press1.parentNode === tip.parentNode, press1.parentNode!.className, press1.parentNode!.children.length], [true, "account-off", 2]);
		// Bug 758: setup installs no global omo, so no text may tell the user to run one; the command comes from the gateway.
		for (const lang of ["en", "ko"] as const) {
			m.i18n.setLanguage(lang, null);
			for (const key of ["accounts.terminalOnly.tip", "accounts.unsupported.hint", "accounts.terminal.steps"]) ok(!/\bomo\b/.test(m.i18n.t(key)), `${lang} ${key}`);
		}
		m.i18n.setLanguage("en", null);
		// Nothing is open and nothing was read before a press.
		deepStrictEqual([helps(r.body), commandReads(r.calls)], [[], []]);
		const first = press(press1);
		deepStrictEqual([toggle(xai()).getAttribute("aria-expanded"), helpParts(xai()), one(xai(), '[data-part="terminal-loading"]').textContent],
			["true", ["terminal-steps", "terminal-loading", "terminal-key"], t("accounts.loading")]);
		// A second block that opens while the read runs waits for the same answer.
		await Promise.all([first, press(toggle(row(r.body, OAUTH)))]);
		deepStrictEqual(commandReads(r.calls), ["owner"]);
		deepStrictEqual([helpParts(xai()), helpParts(row(r.body, OAUTH))], [["terminal-steps", "terminal-command", "copy-command", "terminal-key"], ["terminal-steps", "terminal-command", "copy-command"]]);
		const command = one(xai(), '[data-part="terminal-command"]');
		deepStrictEqual([command.tagName, command.className, command.textContent], ["pre", "update-ask-text", COMMAND]);
		const steps = one(xai(), '[data-part="terminal-steps"]');
		const key = one(xai(), '[data-part="terminal-key"]');
		deepStrictEqual([steps.className, steps.textContent, key.className, key.textContent], ["update-note", t("accounts.terminal.steps"), "update-note", t("accounts.terminal.key")]);
		const copy = one(xai(), '[data-action="copy-command"]');
		deepStrictEqual([copy.type, copy.disabled, copy.textContent, copy.classList.contains("text-btn")], ["button", false, t("accounts.terminal.copy"), true]);
		// A press closes this block only, and opening it again reads nothing.
		await press(toggle(xai()));
		deepStrictEqual([toggle(xai()).getAttribute("aria-expanded"), helps(xai()), helps(row(r.body, OAUTH)).length], ["false", [], 1]);
		await press(toggle(xai()));
		deepStrictEqual([one(xai(), '[data-part="terminal-command"]').textContent, commandReads(r.calls).length], [COMMAND, 1]);
		// An open block survives a new read of the list, and its toggle keeps the focus.
		r.document.activeElement = toggle(xai());
		toggle(xai()).focused = false;
		await r.controller.reload();
		deepStrictEqual([toggle(xai()).getAttribute("aria-expanded"), helpParts(xai()).length, toggle(xai()).focused, commandReads(r.calls).length], ["true", 4, true, 1]);
		// Its API key stays usable: only the device-code sign-in is the terminal's.
		deepStrictEqual([one(xai(), '[data-action="key"]').disabled, r.sent()], [false, []]);
	} },
	{ name: "panel-the-terminal-command-is-copied-and-the-line-under-it-says-whether-that-worked", run: async (m) => {
		const { t } = m.i18n;
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing())], [TERMINAL]: [answer({ command: COMMAND })] });
		await r.controller.start();
		const xai = () => row(r.body, XAI);
		await press(toggle(xai()));
		const copied = () => one(xai(), '[data-part="terminal-copied"]');
		const copy = one(xai(), '[data-action="copy-command"]');
		r.document.activeElement = copy;
		await press(copy);
		deepStrictEqual([r.copies, helpParts(xai())], [[COMMAND], ["terminal-steps", "terminal-command", "copy-command", "terminal-copied", "terminal-key"]]);
		deepStrictEqual([copied().textContent, copied().getAttribute("role"), copied().classList.contains("error")], [t("accounts.terminal.copied"), "status", false]);
		// The pressed button is still the one on the page, with the focus.
		deepStrictEqual([one(xai(), '[data-action="copy-command"]') === copy, copy.focused], [true, true]);
		r.clipboard.works = false;
		await press(copy);
		deepStrictEqual([copied().textContent, copied().classList.contains("error"), r.copies.length], [t("accounts.terminal.copyFailed"), true, 2]);
		// Closing the block or opening the settings again takes the result line away.
		await press(toggle(xai()));
		await press(toggle(xai()));
		deepStrictEqual(xai().querySelectorAll('[data-part="terminal-copied"]'), []);
		await press(copy);
		await r.controller.start();
		deepStrictEqual([xai().querySelectorAll('[data-part="terminal-copied"]'), helps(xai()).length, r.sent()], [[], 1, []]);
	} },
	{ name: "panel-a-refused-terminal-read-shows-its-reason-and-the-next-opening-reads-again", run: async (m) => {
		const { t } = m.i18n;
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing())], [TERMINAL]: [answer({ ok: false, error: "engine_not_ready" }, 503), answer({ command: COMMAND })] });
		await r.controller.start();
		const xai = () => row(r.body, XAI);
		await press(toggle(xai()));
		const failure = one(xai(), '[data-part="terminal-failure"]');
		deepStrictEqual([helpParts(xai()), failure.textContent, failure.classList.contains("error"), failure.getAttribute("role")],
			[["terminal-steps", "terminal-failure", "terminal-key"], t("accounts.error.engine_not_ready"), true, "status"]);
		await press(toggle(xai()));
		strictEqual(commandReads(r.calls).length, 1);
		const again = press(toggle(xai()));
		// The new read is under way: the old reason is gone.
		deepStrictEqual(helpParts(xai()), ["terminal-steps", "terminal-loading", "terminal-key"]);
		await again;
		deepStrictEqual([one(xai(), '[data-part="terminal-command"]').textContent, commandReads(r.calls).length], [COMMAND, 2]);
		// A lost connection reads the same way.
		const lost = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing())] });
		await lost.controller.start();
		await press(toggle(row(lost.body, XAI)));
		strictEqual(one(lost.body, '[data-part="terminal-failure"]').textContent, t("accounts.error.network"));
	} },
	{ name: "panel-a-terminal-command-that-arrives-after-the-block-was-closed-changes-nothing-visible", run: async (m) => {
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing())], [TERMINAL]: [answer({ command: COMMAND })] });
		await r.controller.start();
		// Both presses and the look at the page happen before the answer can arrive: nothing is awaited in between.
		const reading = press(toggle(row(r.body, XAI)));
		const closing = press(toggle(row(r.body, XAI)));
		const intro = one(r.body, '[data-part="intro"]');
		const before = held(r.body);
		await Promise.all([reading, closing]);
		deepStrictEqual([held(r.body), helps(r.body), one(r.body, '[data-part="intro"]') === intro], [before, [], true]);
		// The answer is kept: the next opening shows it at once.
		await press(toggle(row(r.body, XAI)));
		deepStrictEqual([one(r.body, '[data-part="terminal-command"]').textContent, commandReads(r.calls).length], [COMMAND, 1]);
	} },
	{ name: "panel-the-chatgpt-device-code-option-opens-the-same-help-inside-the-sign-in-and-never-sends-an-answer", run: async (m) => {
		const { t } = m.i18n;
		const next: Login = { ...METHODS, prompt: { ...METHODS.prompt!, dialogId: "d-again" } };
		const r = rig(m, {
			[STATUS]: [answer(status())], [LIST]: [answer(listing())], [TERMINAL]: [answer({ command: COMMAND })],
			[`POST ${LOGIN}`]: [answer({ login: { provider: CHATGPT_PROVIDER, phase: "starting" } })], [`GET ${LOGIN}`]: [answer({ login: METHODS })], [`POST ${LOGIN}/answer`]: [answer({ login: next })],
		});
		await r.controller.start();
		await press(one(row(r.body, CHATGPT_PROVIDER), '[data-action="sign-in"]'));
		// The question arrives with a poll, which draws the sign-in alone.
		await r.live()[0]!.run();
		const panel = one(row(r.body, CHATGPT_PROVIDER), '[data-part="login"]');
		const options = panel.querySelectorAll("[data-option]");
		// The page names no method of this provider: both are plain choices of the engine's question, with its labels, and none is recommended.
		deepStrictEqual(options.map((option) => [option.getAttribute("data-option"), option.getAttribute("data-action"), option.disabled, option.getAttribute("aria-expanded"), option.className, option.textContent, option.getAttribute("data-recommended")]), [
			[CHATGPT_LOGIN_METHODS.browser.label, null, false, null, "text-btn", CHATGPT_LOGIN_METHODS.browser.label, null],
			[CHATGPT_LOGIN_METHODS.deviceCode.label, "terminal-only", false, "false", "text-btn", `${CHATGPT_LOGIN_METHODS.deviceCode.label} · ${t("accounts.terminalOnly")}`, null],
		]);
		deepStrictEqual([one(panel, '[data-part="prompt-title"]').textContent, panel.querySelectorAll('[data-part="recommended"], [data-part="method-reason"]')], ["Select login method:", []]);
		deepStrictEqual(panel.querySelectorAll(".info-tip").map((node) => [node.getAttribute("data-tip-keep"), node.getAttribute("data-tip")]), [["", t("accounts.terminalOnly.tip")]]);
		deepStrictEqual([options[0]!.parentNode!.className, options[1]!.parentNode!.className, options[1]!.parentNode!.querySelectorAll(".info-tip").length], ["account-method", "account-off", 1]);
		const started = [["owner", "POST", LOGIN, { provider: CHATGPT_PROVIDER }]];
		await press(options[1]!);
		// ChatGPT has no API key way here, so the block has no key line.
		deepStrictEqual([r.sent(), options[1]!.getAttribute("aria-expanded"), helpParts(panel), one(panel, '[data-part="terminal-command"]').textContent],
			[started, "true", ["terminal-steps", "terminal-command", "copy-command"], COMMAND]);
		// A poll with the same question leaves the open block alone, so a selected command stays selected.
		const block = helps(panel)[0]!;
		await r.live()[0]!.run();
		strictEqual(helps(panel)[0] === block, true);
		await press(options[1]!);
		deepStrictEqual([r.sent(), options[1]!.getAttribute("aria-expanded"), helps(panel)], [started, "false", []]);
		await press(options[1]!);
		await press(options[0]!);
		deepStrictEqual(r.sent()[1], ["owner", "POST", `${LOGIN}/answer`, { dialogId: "d-methods", value: CHATGPT_LOGIN_METHODS.browser.label }]);
		// A new question starts with its help closed.
		deepStrictEqual([toggle(panel).getAttribute("aria-expanded"), helps(panel), commandReads(r.calls).length], ["false", [], 1]);
	} },
	{ name: "panel-a-language-change-redraws-the-open-terminal-help-blocks", run: async (m) => {
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, METHODS))], [TERMINAL]: [answer({ command: COMMAND })] });
		await r.controller.start();
		for (const id of [XAI, CHATGPT_PROVIDER]) {
			await press(toggle(row(r.body, id)));
			await press(one(row(r.body, id), '[data-action="copy-command"]'));
		}
		const texts = (id: string) => [toggle(row(r.body, id)).textContent, ...one(row(r.body, id), '[data-part="terminal-help"]').children.map((node) => node.textContent)];
		const want = (label: string, last: readonly string[]) => [label, m.i18n.t("accounts.terminal.steps"), COMMAND, m.i18n.t("accounts.terminal.copy"), m.i18n.t("accounts.terminal.copied"), ...last];
		const english = texts(XAI);
		m.i18n.setLanguage("ko", null);
		try {
			deepStrictEqual(texts(XAI), want(m.i18n.t("accounts.terminalOnly"), [m.i18n.t("accounts.terminal.key")]));
			deepStrictEqual(texts(CHATGPT_PROVIDER), want(`${CHATGPT_LOGIN_METHODS.deviceCode.label} · ${m.i18n.t("accounts.terminalOnly")}`, []));
			notStrictEqual(texts(XAI)[1], english[1]);
			strictEqual(commandReads(r.calls).length, 1);
		} finally {
			m.i18n.setLanguage("en", null);
		}
	} },
	{ name: "panel-an-oauth-sign-in-asks-its-method-opens-its-address-polls-once-a-second-and-ends-with-the-account-listed", run: async (m) => {
		const { t } = m.i18n;
		const signedIn = listing({ [`${OAUTH}/oauth`]: { configured: true, accounts: [{ name: "default", pinned: false, canTest: false }] } }, DONE);
		const r = rig(m, {
			[STATUS]: [answer(status()), answer(status({ [OAUTH]: "ok" }))], [LIST]: [answer(listing()), answer(signedIn)],
			[`POST ${LOGIN}`]: [answer({ login: SELECT })], [`POST ${LOGIN}/answer`]: [answer({ login: WAITING })], [`GET ${LOGIN}`]: [answer({ login: WAITING }), answer({ login: PASTE }), answer({ login: DONE })],
		});
		await r.controller.start();
		await press(one(row(r.body, OAUTH), '[data-action="sign-in"]'));
		deepStrictEqual(r.sent(), [["owner", "POST", LOGIN, { provider: OAUTH }]]);
		const panel = one(row(r.body, OAUTH), '[data-part="login"]');
		const link = one(panel, '[data-part="login-link"]');
		// This provider sends its address before its method question: the way to the address waits until the method is chosen.
		deepStrictEqual([panel.getAttribute("data-stage"), link.tagName, link.getAttribute("href"), link.getAttribute("target"), link.getAttribute("rel"), link.hidden, one(panel, '[data-part="login-more"]').hidden],
			["choose", "a", SELECT.url, "_blank", "noopener noreferrer", true, true]);
		deepStrictEqual([one(panel, '[data-part="login-line"]').textContent, one(panel, '[data-part="login-progress"]').textContent, one(panel, '[data-part="prompt-title"]').textContent],
			[t("accounts.login.prompt"), SELECT.progress, "Select ZGW fake login method:"]);
		// The engine's options are plain choices of its question, with its labels: the page recommends none it does not know.
		deepStrictEqual(panel.querySelectorAll("[data-option]").map((option) => [option.textContent, option.className, option.getAttribute("data-recommended"), option.getAttribute("data-i18n")]),
			[["Browser login (default)", "text-btn", null, null], ["Paste code login (headless)", "text-btn", null, null]]);
		// A provider outside Claude and ChatGPT gets the prompt alone: no helper line, and no second line the engine did not send.
		deepStrictEqual(panel.querySelectorAll('[data-part="prompt-helper"], [data-part="prompt-message"]'), []);
		// One poll is scheduled, a second from now; a running login offers no second sign-in on its own provider.
		deepStrictEqual(r.live().map((timer) => timer.ms), [m.accounts.LOGIN_POLL_MS]);
		strictEqual(one(row(r.body, OAUTH), '[data-action="sign-in"]').disabled, true);
		await press(panel.querySelectorAll("[data-option]").find((option) => option.getAttribute("data-option") === "Paste code login (headless)")!);
		deepStrictEqual(r.sent()[1], ["owner", "POST", `${LOGIN}/answer`, { dialogId: "d-select", value: "Paste code login (headless)" }]);
		deepStrictEqual([panel.querySelectorAll("[data-option]"), panel.getAttribute("data-stage"), one(panel, '[data-part="login-line"]').textContent, link.hidden, link.textContent, r.live().length],
			[[], "open", t("accounts.login.open"), false, t("accounts.login.openPage"), 1]);
		// Poll 1: still waiting. Poll 2: the paste prompt. Each poll is one owner read and schedules the next one.
		await r.live()[0]!.run();
		deepStrictEqual([r.calls.at(-1)!.via, r.calls.at(-1)!.method, r.calls.at(-1)!.path, r.live().length, r.timers.length], ["owner", "GET", LOGIN, 1, 2]);
		await r.live()[0]!.run();
		const field = one(panel, "input");
		deepStrictEqual([field.type, field.getAttribute("autocomplete"), field.spellcheck, field.value, one(panel, '[data-part="prompt-title"]').textContent],
			["password", "off", false, "", "Paste the code shown after you sign in:"]);
		const send = one(panel, '[data-part="prompt-form"] button');
		deepStrictEqual([send.type, send.disabled, send.getAttribute("data-action"), send.textContent, field.getAttribute("aria-label")],
			["submit", false, "answer", t("accounts.login.submit"), "Paste the code shown after you sign in:"]);
		field.value = CODE;
		const sent = await submit(one(panel, '[data-part="prompt-form"]'));
		strictEqual(sent.defaultPrevented, true);
		const posted = r.calls.filter((call) => call.method === "POST").at(-1)!;
		// The field is empty before the request leaves the page, and the code is in the request body only.
		deepStrictEqual([posted.path, posted.body, posted.typed], [`${LOGIN}/answer`, { dialogId: "d-paste", value: CODE }, [""]]);
		ok(held(r.document.body).every((text) => !text.includes(CODE)), "the pasted code stays in the page");
		await r.live()[0]!.run();
		// Done: the gateway hears that the end was shown, the list is read again (status and listing), the account shows, nothing polls.
		deepStrictEqual(r.calls.slice(-3).map((call) => [call.via, call.method, call.path]), [["owner", "POST", `${LOGIN}/seen`], ["plain", "GET", ACCOUNTS_STATUS_PATH], ["owner", "GET", ACCOUNTS_PATH]]);
		deepStrictEqual([r.live(), r.body.querySelectorAll('[data-part="login"], [data-part="note"]'), r.statuses.length], [[], [], 2]);
		// The end says "Signed in" and stays; there is nothing to press in it.
		const end = one(row(r.body, OAUTH), '[data-part="login-end"]');
		const line = one(end, '[data-part="login-end-line"]');
		deepStrictEqual([end.getAttribute("data-stage"), end.className, line.textContent, line.getAttribute("role"), actions(end)], ["done", "account-end", t("accounts.login.done"), "status", []]);
		await r.controller.reload();
		strictEqual(one(row(r.body, OAUTH), '[data-part="login-end-line"]').textContent, t("accounts.login.done"));
		deepStrictEqual(row(r.body, OAUTH).querySelectorAll("[data-account]").map((item) => item.getAttribute("data-account")), ["default"]);
		strictEqual(one(row(r.body, OAUTH), '[data-action="sign-in"]').disabled, false);
	} },
	{ name: "panel-what-the-user-types-survives-a-poll-and-a-new-prompt-gets-an-empty-field", run: async (m) => {
		const typing: Login = { ...PASTE, progress: "Still waiting" };
		const next: Login = { ...PASTE, prompt: { ...PASTE.prompt!, dialogId: "d-name", title: "Name for this account" } };
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, PASTE))], [`GET ${LOGIN}`]: [answer({ login: typing }), answer({ login: PASTE }), answer({ login: next })] });
		// The settings are opened while a login this surface started is waiting for its code.
		await r.controller.start();
		const panel = one(row(r.body, OAUTH), '[data-part="login"]');
		const field = one(panel, "input");
		const intro = one(r.body, '[data-part="intro"]');
		field.value = "zgw-te";
		await r.live()[0]!.run();
		deepStrictEqual([one(panel, "input") === field, field.value, one(panel, '[data-part="login-progress"]').textContent], [true, "zgw-te", "Still waiting"]);
		// A poll changes the sign-in's own nodes only: a redraw of the section would take the focus out of the field.
		strictEqual(one(r.body, '[data-part="intro"]') === intro, true);
		await r.live()[0]!.run();
		deepStrictEqual([one(panel, "input") === field, field.value, one(panel, '[data-part="login-progress"]').textContent], [true, "zgw-te", SELECT.progress]);
		// Reading the whole list again (another action finished) keeps the same panel and field, and the field gets its focus back.
		r.document.activeElement = field;
		await r.controller.reload();
		deepStrictEqual([one(row(r.body, OAUTH), '[data-part="login"]') === panel, one(panel, "input") === field, field.value, field.focused], [true, true, "zgw-te", true]);
		notStrictEqual(one(r.body, '[data-part="intro"]'), intro);
		r.document.activeElement = null;
		await r.live()[0]!.run();
		const fresh = one(panel, "input");
		deepStrictEqual([fresh === field, fresh.value, one(panel, '[data-part="prompt-title"]').textContent], [false, "", "Name for this account"]);
	} },
	{ name: "panel-a-prompt-shows-the-engines-text-verbatim-with-a-helper-line-for-claude-and-chatgpt-only", run: async (m) => {
		const { t } = m.i18n;
		const ask: Login = { provider: CLAUDE_PROVIDER, phase: "prompt", prompt: { dialogId: "d-1", method: "input", title: "Paste the authorization code:", message: "It is shown after you sign in.", placeholder: "code#state", secret: true } };
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, ask))], [`POST ${LOGIN}/answer`]: [answer({ login: { provider: CLAUDE_PROVIDER, phase: "starting" } })] });
		await r.controller.start();
		const panel = one(row(r.body, CLAUDE_PROVIDER), '[data-part="login"]');
		deepStrictEqual([one(panel, '[data-part="prompt-title"]').textContent, one(panel, '[data-part="prompt-message"]').textContent, one(panel, '[data-part="prompt-helper"]').textContent, one(panel, "input").placeholder],
			["Paste the authorization code:", "It is shown after you sign in.", t("accounts.helper.claude.paste"), "code#state"]);
		// A link that is not there is not drawn as an empty link, and an empty answer may be sent (a name prompt takes Enter).
		deepStrictEqual([one(panel, '[data-part="login-link"]').hidden, one(panel, '[data-part="login-progress"]').hidden], [true, true]);
		await submit(one(panel, '[data-part="prompt-form"]'));
		deepStrictEqual(r.sent(), [["owner", "POST", `${LOGIN}/answer`, { dialogId: "d-1", value: "" }]]);
		// The name of another Claude account is read while it is typed, and is emptied at submit like every answer.
		const naming: Login = { provider: CLAUDE_PROVIDER, phase: "prompt", prompt: { dialogId: "d-3", method: "input", title: `${CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX}default; press Enter to add account-2)`, placeholder: "account-2", secret: true } };
		const named = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, naming))], [`POST ${LOGIN}/answer`]: [answer({ login: { provider: CLAUDE_PROVIDER, phase: "starting" } })] });
		await named.controller.start();
		const nameForm = one(row(named.body, CLAUDE_PROVIDER), '[data-part="prompt-form"]');
		const nameField = one(nameForm, "input");
		deepStrictEqual([nameField.type, nameField.getAttribute("autocomplete"), nameField.placeholder, one(row(named.body, CLAUDE_PROVIDER), '[data-part="prompt-helper"]').textContent],
			["text", "off", "account-2", t("accounts.helper.claude.name")]);
		nameField.value = "work";
		await submit(nameForm);
		const namePosted = named.calls.filter((call) => call.method === "POST").at(-1)!;
		deepStrictEqual([namePosted.body, namePosted.typed], [{ dialogId: "d-3", value: "work" }, [""]]);
		// A prompt kind this page cannot answer shows its text and leaves only Cancel.
		const odd: Login = { provider: OAUTH, phase: "prompt", prompt: { dialogId: "d-2", method: "confirm", title: "Continue?", secret: false } };
		const other = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, odd))] });
		await other.controller.start();
		const shown = one(row(other.body, OAUTH), '[data-part="login"]');
		deepStrictEqual([one(shown, '[data-part="prompt-title"]').textContent, one(shown, '[data-part="prompt-unsupported"]').textContent, shown.querySelectorAll("input, [data-option]"), actions(shown)],
			["Continue?", t("accounts.login.unsupportedPrompt"), [], ["cancel-login"]]);
	} },
	{ name: "panel-the-address-state-shows-three-steps-and-one-main-button-and-keeps-the-address-and-the-spare-field-in-a-fold", run: async (m) => {
		const { t } = m.i18n;
		const waiting: Login = { provider: CLAUDE_PROVIDER, phase: "url", method: CLAUDE_LOGIN_METHODS.browser.id, url: SELECT.url };
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, CLAUDE_BROWSER))], [`POST ${LOGIN}/answer`]: [answer({ login: waiting })] });
		await r.controller.start();
		const panel = one(row(r.body, CLAUDE_PROVIDER), '[data-part="login"]');
		deepStrictEqual([panel.getAttribute("data-stage"), one(panel, '[data-part="login-line"]').textContent, one(panel, '[data-part="login-line"]').classList.contains("account-turning")], ["open", t("accounts.login.open"), false]);
		// Three numbered steps. The stylesheet draws the numbers, so a step's text is its words alone.
		const steps = one(panel, '[data-part="login-steps"]');
		deepStrictEqual([steps.tagName, steps.hidden, steps.children.map((step) => [step.tagName, step.textContent])],
			["ol", false, ["accounts.login.step.press", "accounts.login.step.approve", "accounts.login.step.wait"].map((key) => ["li", t(key)])]);
		// One main button: a link that opens the address in a new tab, named by what it does. Nothing else of the provider looks like one.
		const link = one(panel, '[data-part="login-link"]');
		deepStrictEqual([link.tagName, link.className, link.hidden, link.getAttribute("href"), link.getAttribute("target"), link.getAttribute("rel"), link.textContent],
			["a", "update-run account-open", false, SELECT.url, "_blank", "noopener noreferrer", t("accounts.login.openPage")]);
		deepStrictEqual(row(r.body, CLAUDE_PROVIDER).querySelectorAll(".update-run, .primary"), [link]);
		deepStrictEqual([one(panel, '[data-part="login-wait"]').hidden, one(panel, '[data-action="cancel-login"]').className, panel.children.map((node) => node.getAttribute("data-part") ?? node.getAttribute("data-action") ?? node.className)],
			[true, "text-btn", ["login-line", "login-steps", "login-wait", "login-link", "login-progress", "account-prompt", "login-more", "cancel-login"]]);
		// The address itself and the engine's typed prompt are the ways for when the button does not do it: one closed fold holds both.
		const more = one(panel, '[data-part="login-more"]');
		deepStrictEqual([more.tagName, more.className, more.hidden, more.getAttribute("open"), one(more, "summary").textContent], ["details", "account-spare", false, null, t("accounts.login.more")]);
		const address = one(more, '[data-part="login-address"]');
		deepStrictEqual([address.tagName, address.className, address.getAttribute("href"), address.textContent, address.getAttribute("target"), address.getAttribute("rel"), one(more, '[data-part="login-address-note"]').textContent],
			["a", "update-link", SELECT.url, SELECT.url, "_blank", "noopener noreferrer", t("accounts.login.address")]);
		const field = one(more, "input");
		deepStrictEqual([one(more, '[data-part="login-spare-note"]').textContent, one(more, '[data-part="prompt-title"]').textContent, one(more, '[data-part="prompt-helper"]').textContent, field.type, field.placeholder, one(more, '[data-action="answer"]').className],
			[t("accounts.login.spare"), CLAUDE_PASTE.title, t("accounts.helper.claude.paste"), "password", CLAUDE_PASTE.placeholder, "text-btn"]);
		// Nothing of the prompt stands outside the fold, where it would compete with the button.
		deepStrictEqual(panel.querySelectorAll('input, form, [data-part="prompt-title"]').filter((node) => node.closest('[data-part="login-more"]') === null), []);
		// The spare field still sends what is pasted, emptied before the request leaves; then it goes, and the address stays to be opened.
		field.value = CODE;
		await submit(one(more, '[data-part="prompt-form"]'));
		const posted = r.calls.filter((call) => call.method === "POST").at(-1)!;
		deepStrictEqual([posted.path, posted.body, posted.typed], [`${LOGIN}/answer`, { dialogId: "d-paste", value: CODE }, [""]]);
		deepStrictEqual([panel.querySelectorAll('input, form, [data-part="login-spare-note"]'), panel.getAttribute("data-stage"), address.getAttribute("href"), more.hidden], [[], "open", SELECT.url, false]);
		// A Copy code login shows the same prompt open, as the step to do, and its third step is the answer.
		const copy = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, { ...CLAUDE_BROWSER, method: CLAUDE_LOGIN_METHODS.copyCode.id }))] });
		await copy.controller.start();
		const copied = one(row(copy.body, CLAUDE_PROVIDER), '[data-part="login"]');
		deepStrictEqual([copied.getAttribute("data-stage"), one(copied, '[data-part="login-line"]').textContent, one(copied, '[data-part="login-steps"]').children.map((step) => step.textContent),
			one(copied, ".account-prompt").children.map((node) => node.getAttribute("data-part")), one(copied, '[data-part="login-more"]').querySelectorAll("input, [data-part=\"login-spare-note\"]")],
			["ask", t("accounts.login.prompt"), ["accounts.login.step.press", "accounts.login.step.signIn", "accounts.login.step.answer"].map((key) => t(key)), ["prompt-title", "prompt-helper", "prompt-form"], []]);
		// A sign-in that goes straight to its address, as ChatGPT's does, stands in the same state with the same one button and no method to choose.
		const direct = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, { provider: CHATGPT_PROVIDER, phase: "prompt", url: SELECT.url, prompt: CLAUDE_PASTE }))] });
		await direct.controller.start();
		const straight = one(row(direct.body, CHATGPT_PROVIDER), '[data-part="login"]');
		deepStrictEqual([straight.getAttribute("data-stage"), one(straight, '[data-part="login-link"]').className, one(straight, '[data-part="login-steps"]').children.length, straight.querySelectorAll("[data-option]"),
			one(straight, '[data-part="login-more"]').querySelectorAll("input").length, one(straight, '[data-part="prompt-helper"]').textContent],
			["open", "update-run account-open", 3, [], 1, t("accounts.helper.chatgpt.paste")]);
		// A question the page cannot answer hides the way to the address: Cancel is all there is to press.
		const odd = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, { provider: OAUTH, phase: "prompt", url: SELECT.url, prompt: { dialogId: "d-odd", method: "confirm", title: "Continue?", secret: false } }))] });
		await odd.controller.start();
		const stuck = one(row(odd.body, OAUTH), '[data-part="login"]');
		deepStrictEqual([stuck.getAttribute("data-stage"), one(stuck, '[data-part="login-link"]').hidden, one(stuck, '[data-part="login-more"]').hidden, actions(stuck)], ["other", true, true, ["cancel-login"]]);
	} },
	{ name: "panel-the-method-question-of-claude-offers-the-browser-method-first-as-the-recommended-main-button-with-a-reason-under-each", run: async (m) => {
		const { t } = m.i18n;
		const { browser, copyCode } = CLAUDE_LOGIN_METHODS;
		const ask: Login = { provider: CLAUDE_PROVIDER, phase: "prompt", prompt: { dialogId: "d-method", method: "select", title: "Select Anthropic login method:", options: [copyCode.label, browser.label], secret: false } };
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, ask))], [`POST ${LOGIN}/answer`]: [answer({ login: { provider: CLAUDE_PROVIDER, phase: "starting", method: browser.id } })] });
		await r.controller.start();
		const panel = one(row(r.body, CLAUDE_PROVIDER), '[data-part="login"]');
		// The page asks in its own words: the engine's English question and a helper line are not there.
		deepStrictEqual([panel.getAttribute("data-stage"), one(panel, '[data-part="login-line"]').textContent, panel.querySelectorAll('[data-part="prompt-title"], [data-part="prompt-helper"], [data-part="login-steps"] li')],
			["choose", t("accounts.login.choose"), []]);
		const methods = one(panel, '[data-part="methods"]');
		deepStrictEqual([methods.tagName, methods.className, methods.children.map((item) => [item.tagName, item.className])], ["ul", "account-methods", [["li", "account-method"], ["li", "account-method"]]]);
		// The browser method first, whatever the engine's order: the main button, the word "Recommended" beside it, its reason under it.
		const [first, second] = methods.children as [FakeNode, FakeNode];
		deepStrictEqual(first.children.map((node) => [node.tagName, node.className, node.getAttribute("data-part"), node.textContent]), [
			["button", "update-run", null, t("accounts.method.browser")], ["span", "account-recommended", "recommended", t("accounts.login.recommended")], ["p", "update-note", "method-reason", t("accounts.method.browser.reason")],
		]);
		deepStrictEqual(second.children.map((node) => [node.tagName, node.className, node.getAttribute("data-part"), node.textContent]), [
			["button", "text-btn", null, t("accounts.method.code")], ["p", "update-note", "method-reason", t("accounts.method.code.reason")],
		]);
		// A hook for a guide and the answer for the engine: the recommended button says so in an attribute, and each button carries the engine's label.
		const options = panel.querySelectorAll("[data-option]");
		deepStrictEqual(options.map((option) => [option.getAttribute("data-option"), option.getAttribute("data-recommended"), option.type, option.disabled]), [[browser.label, "true", "button", false], [copyCode.label, null, "button", false]]);
		// Nothing is chosen for the user: only a press sends an answer, and it is the engine's label.
		deepStrictEqual(r.sent(), []);
		await press(options[1]!);
		deepStrictEqual(r.sent(), [["owner", "POST", `${LOGIN}/answer`, { dialogId: "d-method", value: copyCode.label }]]);
		// The answered question goes, and the sign-in starts with its turning mark.
		deepStrictEqual([panel.querySelectorAll("[data-option]"), panel.getAttribute("data-stage"), one(panel, '[data-part="login-line"]').textContent, one(panel, '[data-part="login-line"]').classList.contains("account-turning")],
			[[], "starting", t("accounts.login.starting"), true]);
	} },
	{ name: "panel-a-press-on-the-button-turns-the-sign-in-to-waiting-tells-the-gateway-once-and-opening-the-page-again-sends-nothing", run: async (m) => {
		const { t } = m.i18n;
		const marked: Login = { ...CLAUDE_BROWSER, opened: true };
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, CLAUDE_BROWSER))], [`POST ${LOGIN}/opened`]: [answer({ login: marked })],
			[`GET ${LOGIN}`]: [answer({ login: CLAUDE_BROWSER }), answer({ login: marked })] });
		await r.controller.start();
		const panel = one(row(r.body, CLAUDE_PROVIDER), '[data-part="login"]');
		const link = one(panel, '[data-part="login-link"]');
		const line = one(panel, '[data-part="login-line"]');
		const more = one(panel, '[data-part="login-more"]');
		deepStrictEqual([panel.getAttribute("data-stage"), r.sent()], ["open", []]);
		// The browser itself follows the link. The page's part of the press is to wait from now on, at once, and to tell the gateway.
		const pressed = press(link);
		deepStrictEqual([panel.getAttribute("data-stage"), line.textContent, line.classList.contains("account-turning"), one(panel, '[data-part="login-wait"]').hidden, one(panel, '[data-part="login-wait"]').textContent, one(panel, '[data-part="login-steps"]').hidden],
			["waiting", t("accounts.login.waiting"), true, false, t("accounts.login.waiting.note"), true]);
		await pressed;
		deepStrictEqual(r.sent(), [["owner", "POST", `${LOGIN}/opened`, null]]);
		// The same link is now the quiet way back to the page, and nothing of the provider looks like a main button: there is nothing to press.
		deepStrictEqual([one(panel, '[data-part="login-link"]') === link, link.className, link.textContent, link.getAttribute("href"), link.hidden, one(more, '[data-action="answer"]').className, row(r.body, CLAUDE_PROVIDER).querySelectorAll(".update-run, .primary")],
			[true, "text-btn account-open", t("accounts.login.openAgain"), SELECT.url, false, "text-btn", []]);
		// The words name what the end will read, so the user knows what to wait for.
		for (const lang of ["en", "ko"] as const) {
			m.i18n.setLanguage(lang, null);
			ok(m.i18n.t("accounts.login.waiting.note").includes(m.i18n.t("accounts.login.done")), lang);
		}
		m.i18n.setLanguage("en", null);
		// A poll that left before the gateway heard of the press brings a view without the mark: the page keeps waiting.
		await r.live()[0]!.run();
		deepStrictEqual([panel.getAttribute("data-stage"), link.className, one(panel, '[data-part="login-steps"]').hidden, r.live().length], ["waiting", "text-btn account-open", true, 1]);
		// Opening the page again is the link alone, from the button or from the address in the fold: no request, no second start, and
		// the sign-in is watched as before.
		await press(link);
		await press(one(more, '[data-part="login-address"]'));
		deepStrictEqual([r.sent().length, panel.getAttribute("data-stage"), r.live().length, one(row(r.body, CLAUDE_PROVIDER), '[data-part="login"]') === panel], [1, "waiting", 1, true]);
		await r.live()[0]!.run();
		deepStrictEqual([panel.getAttribute("data-stage"), r.sent().length, r.live().length], ["waiting", 1, 1]);
		// The address in the fold is a way to the same page: a press on it counts as the press on the button.
		const fold = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, CLAUDE_BROWSER))] });
		await fold.controller.start();
		await press(one(fold.body, '[data-part="login-address"]'));
		deepStrictEqual([one(fold.body, '[data-part="login"]').getAttribute("data-stage"), fold.sent()], ["waiting", [["owner", "POST", `${LOGIN}/opened`, null]]]);
	} },
	{ name: "panel-a-page-that-loads-again-shows-the-waiting-state-from-the-gateways-view-without-a-press", run: async (m) => {
		const { t } = m.i18n;
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, { ...CLAUDE_BROWSER, opened: true }))] });
		await r.controller.start();
		const panel = one(row(r.body, CLAUDE_PROVIDER), '[data-part="login"]');
		deepStrictEqual([panel.getAttribute("data-stage"), one(panel, '[data-part="login-line"]').textContent, one(panel, '[data-part="login-link"]').textContent, one(panel, '[data-part="login-link"]').className,
			one(panel, '[data-part="login-steps"]').hidden, one(panel, '[data-part="login-wait"]').hidden, r.sent(), r.live().length],
			["waiting", t("accounts.login.waiting"), t("accounts.login.openAgain"), "text-btn account-open", true, false, [], 1]);
		// A press there opens the page again and tells the gateway nothing new.
		await press(one(panel, '[data-part="login-link"]'));
		deepStrictEqual(r.sent(), []);
		// The same for a question to answer beside an opened address: the steps are behind, the link is quiet, and Submit is the way on.
		const asked = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, { ...PASTE, opened: true }))] });
		await asked.controller.start();
		const answering = one(row(asked.body, OAUTH), '[data-part="login"]');
		deepStrictEqual([answering.getAttribute("data-stage"), one(answering, '[data-part="login-steps"]').hidden, one(answering, '[data-part="login-link"]').className, one(answering, '[data-part="login-link"]').hidden, one(answering, '[data-action="answer"]').className],
			["ask", true, "text-btn account-open", false, "text-btn primary"]);
		// Before the address was opened the link is the main button and Submit a plain one; a question without an address has Submit as its main button.
		const unopened = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, PASTE))] });
		await unopened.controller.start();
		deepStrictEqual([one(unopened.body, '[data-part="login-link"]').className, one(unopened.body, '[data-action="answer"]').className, one(unopened.body, '[data-part="login-steps"]').hidden], ["update-run account-open", "text-btn", false]);
		const bare = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, { provider: CLAUDE_PROVIDER, phase: "prompt", prompt: CLAUDE_PASTE }))] });
		await bare.controller.start();
		deepStrictEqual([one(bare.body, '[data-part="login-link"]').hidden, one(bare.body, '[data-part="login-more"]').hidden, one(bare.body, '[data-action="answer"]').className, one(bare.body, '[data-part="login-steps"]').hidden], [true, true, "text-btn primary", true]);
	} },
	{ name: "panel-cancel-ends-the-sign-in-with-one-sentence-and-one-button-to-sign-in-again-and-a-refused-start-reads-as-an-error-line", run: async (m) => {
		const { t } = m.i18n;
		const cancelled: Login = { provider: OAUTH, phase: "failed", error: "cancelled" };
		const r = rig(m, {
			[STATUS]: [answer(status())], [LIST]: [answer(listing({}, WAITING)), answer(listing({}, cancelled))],
			[`POST ${LOGIN}/cancel`]: [answer({ login: WAITING })], [`GET ${LOGIN}`]: [answer({ login: cancelled })],
			[`POST ${LOGIN}`]: [answer({ ok: false, error: "login_in_progress" }, 409), answer({ ok: false, error: "device_code_unsupported", message: "Needs a device code" }, 409)],
		});
		await r.controller.start();
		const cancel = one(row(r.body, OAUTH), '[data-action="cancel-login"]');
		strictEqual(cancel.textContent, t("accounts.login.cancel"));
		await press(cancel);
		// The engine ends the login a moment later: the page keeps polling until the view says so.
		deepStrictEqual([r.sent(), r.live().length, r.body.querySelectorAll('[data-part="login"]').length], [[["owner", "POST", `${LOGIN}/cancel`, null]], 1, 1]);
		await r.live()[0]!.run();
		// One sentence says what happened, and one button starts it again. That button is the way on, so it is the main one and the
		// provider's own button is not.
		const end = one(row(r.body, OAUTH), '[data-part="login-end"]');
		const again = one(end, '[data-action="sign-in-again"]');
		deepStrictEqual([end.getAttribute("data-stage"), end.children.map((node) => node.getAttribute("data-part") ?? node.getAttribute("data-action")), one(end, '[data-part="login-end-line"]').textContent, one(end, '[data-part="login-end-line"]').getAttribute("role")],
			["failed", ["login-end-line", "sign-in-again"], t("accounts.login.failed.cancelled"), "status"]);
		deepStrictEqual([again.tagName, again.type, again.textContent, again.className, again.disabled, one(row(r.body, OAUTH), '[data-action="sign-in"]').className, row(r.body, OAUTH).querySelectorAll(".primary, .update-run")],
			["button", "button", t("accounts.relogin"), "text-btn primary", false, "text-btn", [again]]);
		deepStrictEqual([r.live(), r.body.querySelectorAll('[data-part="login"], [data-part="note"]'), r.sent().at(-1)], [[], [], ["owner", "POST", `${LOGIN}/seen`, null]]);
		// A start the gateway refuses (another surface is signing in; a device-code method) shows why and polls nothing.
		await press(one(row(r.body, CHATGPT_PROVIDER), '[data-action="sign-in"]'));
		deepStrictEqual([one(row(r.body, CHATGPT_PROVIDER), '[data-part="note"]').textContent, one(row(r.body, CHATGPT_PROVIDER), '[data-part="note"]').classList.contains("error"), r.live()],
			[t("accounts.error.login_in_progress"), true, []]);
		await press(one(row(r.body, CLAUDE_PROVIDER), '[data-action="sign-in"]'));
		strictEqual(one(row(r.body, CLAUDE_PROVIDER), '[data-part="note"]').textContent, "Needs a device code");
		// The line of another provider stays. The end of the cancelled sign-in went with the next thing the user did, and its
		// provider's own button is the way on again.
		deepStrictEqual([one(row(r.body, CHATGPT_PROVIDER), '[data-part="note"]').textContent, r.body.querySelectorAll('[data-part="login-end"]'), one(row(r.body, OAUTH), '[data-action="sign-in"]').className],
			[t("accounts.error.login_in_progress"), [], "text-btn primary"]);
		// An end that arrives in the answer to a press, while a poll still waits: that poll is cancelled, not left to run.
		const quick = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, WAITING)), answer(listing({}, cancelled))], [`POST ${LOGIN}/cancel`]: [answer({ login: cancelled })] });
		await quick.controller.start();
		strictEqual(quick.live().length, 1);
		await press(one(row(quick.body, OAUTH), '[data-action="cancel-login"]'));
		deepStrictEqual([quick.live(), quick.timers.map((timer) => timer.cancelled), one(row(quick.body, OAUTH), '[data-part="login-end-line"]').textContent, quick.body.querySelectorAll('[data-part="login"]')],
			[[], [true], t("accounts.login.failed.cancelled"), []]);
	} },
	{ name: "panel-an-end-no-page-has-shown-is-told-once-when-the-page-comes-back-and-a-running-sign-in-keeps-exactly-one-poll", run: async (m) => {
		const { t } = m.i18n;
		const timedOut: Login = { provider: OAUTH, phase: "failed", error: "deadline" };
		// Work 47ca2c5d: the sign-in ended while no page looked (the page was away, or loading again). The first page that reads it
		// tells it and says so to the gateway; the list it just read is current, so nothing is read twice.
		const back = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, timedOut))], [`POST ${LOGIN}/seen`]: [answer({ login: { ...timedOut, seen: true } })] });
		await back.controller.start();
		const end = one(row(back.body, OAUTH), '[data-part="login-end"]');
		deepStrictEqual([end.getAttribute("data-stage"), one(end, '[data-part="login-end-line"]').textContent, actions(end), back.sent(), back.live(), back.calls.filter((call) => call.path === ACCOUNTS_PATH).length],
			["failed", t("accounts.login.failed.deadline"), ["sign-in-again"], [["owner", "POST", `${LOGIN}/seen`, null]], [], 1]);
		// It stays while the list is read again and when the settings open again, and the gateway hears of it once.
		await back.controller.reload();
		await back.controller.start();
		deepStrictEqual([one(row(back.body, OAUTH), '[data-part="login-end-line"]').textContent, back.sent().length], [t("accounts.login.failed.deadline"), 1]);
		// A sign-in that went well while the page was away reads as signed in, with nothing to press.
		const signedIn = listing({ [`${OAUTH}/oauth`]: { configured: true, accounts: [{ name: "default", pinned: false, canTest: false }] } }, DONE);
		const done = rig(m, { [STATUS]: [answer(status({ [OAUTH]: "ok" }))], [LIST]: [answer(signedIn)] });
		await done.controller.start();
		const went = one(row(done.body, OAUTH), '[data-part="login-end"]');
		deepStrictEqual([went.getAttribute("data-stage"), one(went, '[data-part="login-end-line"]').textContent, actions(went), done.sent()], ["done", t("accounts.login.done"), [], [["owner", "POST", `${LOGIN}/seen`, null]]]);
		// An end that a page has shown stays away: it would come back with every opening of the settings.
		for (const seen of [{ ...timedOut, seen: true }, { ...DONE, seen: true }]) {
			const stale = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, seen))] });
			await stale.controller.start();
			deepStrictEqual([stale.body.querySelectorAll('[data-part="login"], [data-part="login-end"], [data-part="note"]'), stale.sent(), stale.live(), one(row(stale.body, OAUTH), '[data-action="sign-in"]').disabled],
				[[], [], [], false], seen.phase);
		}
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, WAITING)), answer(listing({}, WAITING)), answer(listing())],
			[`GET ${LOGIN}`]: [answer({ ok: false, error: "accounts_busy" }, 409), answer({ login: null })] });
		await r.controller.start();
		strictEqual(r.live().length, 1);
		// The poll follows the login, not the dialog: closing and opening the settings (a new start) reads the list again and
		// leaves the one waiting poll alone, so the setup steps learn the end of a browser sign-in with the settings closed.
		await r.controller.start();
		deepStrictEqual([r.live().length, r.timers.length, r.timers[0]!.cancelled], [1, 1, false]);
		// A poll the gateway refuses is tried again.
		await r.live()[0]!.run();
		deepStrictEqual([r.live().length, r.body.querySelectorAll('[data-part="login"]').length], [1, 1]);
		// The gateway has no login any more: it restarted and lost the one this page watched. The page says that, with the way to
		// sign in again, reads the list again, and has nothing to tell the gateway about a login it does not have.
		await r.live()[0]!.run();
		const lost = one(row(r.body, OAUTH), '[data-part="login-end"]');
		deepStrictEqual([r.live(), r.body.querySelectorAll('[data-part="login"], [data-part="note"]'), lost.getAttribute("data-stage"), one(lost, '[data-part="login-end-line"]').textContent, actions(lost), r.sent(), r.calls.at(-1)!.path],
			[[], [], "failed", t("accounts.login.interrupted"), ["sign-in-again"], [], ACCOUNTS_PATH]);
	} },
	{ name: "panel-sign-in-again-starts-the-same-sign-in-anew-and-the-end-goes-with-the-users-next-action", run: async (m) => {
		const { t } = m.i18n;
		const failed: Login = { provider: CLAUDE_PROVIDER, phase: "failed", error: "login_failed", slotId: "work", message: "The approval was denied" };
		const page = listing({ [`${CLAUDE_PROVIDER}/oauth`]: { configured: true, accounts: CLAUDE_ACCOUNTS } }, failed);
		const r = rig(m, { [STATUS]: [answer(status({ [CLAUDE_PROVIDER]: "ok" }))], [LIST]: [answer(page)],
			[`POST ${LOGIN}`]: [answer({ ok: false, error: "accounts_busy" }, 409), answer({ login: { provider: CLAUDE_PROVIDER, phase: "starting", slotId: "work" } })] });
		await r.controller.start();
		const end = () => row(r.body, CLAUDE_PROVIDER).querySelectorAll('[data-part="login-end"]');
		// The engine's own message follows the page's sentence.
		strictEqual(one(end()[0]!, '[data-part="login-end-line"]').textContent, `${t("accounts.login.failed.login_failed")} The approval was denied`);
		// The sign-in again is for the same account: without its name the engine would add a new one. A refusal says why, and
		// the end has gone with the press.
		await press(one(end()[0]!, '[data-action="sign-in-again"]'));
		deepStrictEqual([r.sent().at(-1), one(row(r.body, CLAUDE_PROVIDER), '[data-part="note"]').textContent, end(), r.live()],
			[["owner", "POST", LOGIN, { provider: CLAUDE_PROVIDER, slotId: "work" }], t("accounts.error.accounts_busy"), [], []]);
		// The account's own button is the same way: once the gateway takes the start, the refusal is over and the sign-in runs.
		await press(one(account(r.body, CLAUDE_PROVIDER, "work"), '[data-action="relogin"]'));
		deepStrictEqual([r.sent().at(-1), row(r.body, CLAUDE_PROVIDER).querySelectorAll('[data-part="note"], [data-part="login-end"]'), one(row(r.body, CLAUDE_PROVIDER), '[data-part="login"]').getAttribute("data-stage"), r.live().length],
			[["owner", "POST", LOGIN, { provider: CLAUDE_PROVIDER, slotId: "work" }], [], "starting", 1]);
		// A sign-in that added an account starts again without a name, and a running one takes the place of the end it followed.
		const added = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, { provider: OAUTH, phase: "interrupted", error: "update" }))], [`POST ${LOGIN}`]: [answer({ login: { provider: OAUTH, phase: "starting" } })] });
		await added.controller.start();
		strictEqual(one(added.body, '[data-part="login-end-line"]').textContent, t("accounts.login.interrupted"));
		await press(one(added.body, '[data-action="sign-in-again"]'));
		deepStrictEqual([added.sent().at(-1), added.body.querySelectorAll('[data-part="login-end"]'), added.body.querySelectorAll('[data-part="login"]').length], [["owner", "POST", LOGIN, { provider: OAUTH }], [], 1]);
		// A watched sign-in again that the gateway lost is started again for its account too.
		const again: Login = { provider: CLAUDE_PROVIDER, phase: "url", url: SELECT.url, slotId: "work" };
		const gone = rig(m, { [STATUS]: [answer(status({ [CLAUDE_PROVIDER]: "ok" }))], [LIST]: [answer({ ...page, login: again }), answer({ ...page, login: null })], [`GET ${LOGIN}`]: [answer({ login: null })],
			[`POST ${LOGIN}`]: [answer({ login: again })] });
		await gone.controller.start();
		await gone.live()[0]!.run();
		await press(one(gone.body, '[data-action="sign-in-again"]'));
		deepStrictEqual(gone.sent(), [["owner", "POST", LOGIN, { provider: CLAUDE_PROVIDER, slotId: "work" }]]);
	} },
	{ name: "panel-the-providers-own-button-steps-back-while-the-panel-has-the-way-on-and-a-sign-in-under-other-opens-that-list", run: async (m) => {
		const enter = (root: FakeNode, id: string) => one(row(root, id), '[data-action="sign-in"]');
		const list = (root: FakeNode) => one(root, '[data-part="other"]') as FakeNode & { open?: boolean };
		// Nothing runs and no account can answer yet: the button of a provider without an account is the way on.
		const empty = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing())] });
		await empty.controller.start();
		deepStrictEqual([enter(empty.body, CLAUDE_PROVIDER).className, enter(empty.body, CHATGPT_PROVIDER).className, enter(empty.body, OAUTH).className, list(empty.body).open], ["text-btn primary", "text-btn primary", "text-btn primary", undefined]);
		// An account can answer: nothing in the section has to be pressed (in setup the way on is then Next), so every provider's button is
		// plain, that of one with an account (it adds another) and that of one without.
		const idle = rig(m, { [STATUS]: [answer(status({ [OAUTH]: "ok" }))], [LIST]: [answer(listing({ [`${OAUTH}/oauth`]: { configured: true, accounts: [{ name: "default", pinned: false, canTest: false }] } }))] });
		await idle.controller.start();
		deepStrictEqual([enter(idle.body, CLAUDE_PROVIDER).className, enter(idle.body, CHATGPT_PROVIDER).className, enter(idle.body, OAUTH).className, enter(idle.body, OAUTH).textContent, list(idle.body).open],
			["text-btn", "text-btn", "text-btn", m.i18n.t("accounts.addAccount"), undefined]);
		// A sign-in runs: its panel has the button to press, so its provider's own is a plain, disabled one. Another provider's can
		// still be pressed, but it is plain too: beside the one main button, or beside "nothing to press", no second one looks like the way on.
		const running = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, CLAUDE_BROWSER))] });
		await running.controller.start();
		deepStrictEqual([enter(running.body, CLAUDE_PROVIDER).className, enter(running.body, CLAUDE_PROVIDER).disabled, enter(running.body, CHATGPT_PROVIDER).className, enter(running.body, CHATGPT_PROVIDER).disabled, list(running.body).open],
			["text-btn", true, "text-btn", false, undefined]);
		// A page that loads while a sign-in of a provider under "Other providers" runs, or with its untold end, must not hide it in a closed list.
		for (const login of [WAITING, { provider: OAUTH, phase: "failed", error: "deadline" }]) {
			const other = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, login))] });
			await other.controller.start();
			deepStrictEqual([list(other.body).open, enter(other.body, OAUTH).className, enter(other.body, CLAUDE_PROVIDER).className], [true, "text-btn", "text-btn"], login.phase);
		}
		// The end of a sign-in that failed stands: "Sign in again" is the one way on, so no provider's own button looks like it, neither
		// that of the provider whose sign-in failed nor another's.
		const failed = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, { provider: CLAUDE_PROVIDER, phase: "failed", error: "cancelled" }))], [`POST ${LOGIN}/seen`]: [answer({ login: null })] });
		await failed.controller.start();
		deepStrictEqual([one(row(failed.body, CLAUDE_PROVIDER), '[data-action="sign-in-again"]').className, enter(failed.body, CLAUDE_PROVIDER).className, enter(failed.body, CHATGPT_PROVIDER).className, enter(failed.body, CHATGPT_PROVIDER).disabled],
			["text-btn primary", "text-btn", "text-btn", false]);
		// The end of a sign-in that went well leaves the provider's button as it is for a provider with an account.
		const well = rig(m, { [STATUS]: [answer(status({ [CLAUDE_PROVIDER]: "ok" }))], [LIST]: [answer(listing({ [`${CLAUDE_PROVIDER}/oauth`]: { configured: true, accounts: [{ name: "default", pinned: false, canTest: true }] } }, { ...DONE, provider: CLAUDE_PROVIDER }))] });
		await well.controller.start();
		deepStrictEqual([one(row(well.body, CLAUDE_PROVIDER), '[data-part="login-end"]').getAttribute("data-stage"), enter(well.body, CLAUDE_PROVIDER).className, enter(well.body, CLAUDE_PROVIDER).textContent, list(well.body).open],
			["done", "text-btn", m.i18n.t("accounts.addAccount"), undefined]);
	} },
	{ name: "panel-an-api-key-goes-through-a-password-field-that-is-emptied-at-submit-and-a-rejected-key-shows-the-error", run: async (m) => {
		const { t } = m.i18n;
		const saved = listing({ [`${KEY}/api_key`]: { configured: true, keyHint: "3a91" } });
		const r = rig(m, {
			[STATUS]: [answer(status()), answer(status({ [KEY]: "ok" }))], [LIST]: [answer(listing()), answer(saved)],
			[`POST ${ACCOUNTS_PATH}/key`]: [answer({ ok: false, error: "key_rejected" }, 400), answer({ ok: true, keyHint: "3a91" })],
		});
		await r.controller.start();
		await press(one(row(r.body, KEY), '[data-action="key"]'));
		const form = one(row(r.body, KEY), '[data-part="key-form"]');
		const field = one(form, "input");
		deepStrictEqual([field.type, field.getAttribute("autocomplete"), field.spellcheck, field.getAttribute("aria-label"), actions(form)],
			["password", "off", false, t("accounts.key.label", { name: NAMES[KEY]! }), ["save-key", "close-key"]]);
		deepStrictEqual([one(form, '[data-action="save-key"]').type, one(form, '[data-action="save-key"]').textContent, one(form, '[data-action="close-key"]').type], ["submit", t("accounts.key.save"), "button"]);
		// An empty field sends nothing.
		field.value = "   ";
		await submit(form);
		deepStrictEqual([r.sent(), field.value], [[], ""]);
		field.value = "wrong-key";
		strictEqual((await submit(form)).defaultPrevented, true);
		deepStrictEqual([r.sent(), r.calls.at(-1)!.typed], [[["owner", "POST", `${ACCOUNTS_PATH}/key`, { provider: KEY, key: "wrong-key" }]], [""]]);
		const note = one(row(r.body, KEY), '[data-part="note"]');
		// Wrong key: the error shows, the field is empty, the form stays for the next try and nothing was read again.
		deepStrictEqual([note.textContent, note.classList.contains("error"), one(row(r.body, KEY), "input") === field, field.value, r.calls.filter((call) => call.path === ACCOUNTS_PATH).length],
			[t("accounts.error.key_rejected"), true, true, "", 1]);
		field.value = `  ${SECRET} `;
		await submit(form);
		deepStrictEqual([r.sent()[1], r.calls.filter((call) => call.method === "POST").at(-1)!.typed], [["owner", "POST", `${ACCOUNTS_PATH}/key`, { provider: KEY, key: SECRET }], [""]]);
		const done = one(row(r.body, KEY), '[data-part="note"]');
		deepStrictEqual([done.textContent, done.classList.contains("error"), row(r.body, KEY).querySelectorAll("input, form"), r.statuses.length], [t("accounts.key.saved", { hint: "3a91" }), false, [], 2]);
		ok(held(r.document.body).every((text) => !text.includes(SECRET) && !text.includes("wrong-key")), "a key stays in the page");
		// Cancel closes the form without a request; opening it again gives an empty field.
		await press(one(row(r.body, KEY), '[data-action="key"]'));
		one(row(r.body, KEY), "input").value = "half";
		await press(one(row(r.body, KEY), '[data-action="close-key"]'));
		deepStrictEqual([row(r.body, KEY).querySelectorAll("input, form"), r.sent().length], [[], 2]);
		await press(one(row(r.body, KEY), '[data-action="key"]'));
		strictEqual(one(row(r.body, KEY), "input").value, "");
	} },
	{ name: "panel-removing-asks-first-names-the-shared-folder-warns-on-the-last-usable-account-and-only-then-removes", run: async (m) => {
		const { t } = m.i18n;
		const two = listing({ [`${OAUTH}/oauth`]: { configured: true, accounts: [{ name: "default", pinned: false, canTest: false }, { name: "login-2", pinned: false, canTest: false }] }, [`${KEY}/api_key`]: { configured: true, keyHint: "3a91" } });
		const single = listing({ [`${OAUTH}/oauth`]: { configured: true, accounts: [{ name: "default", pinned: false, canTest: false }] } });
		const r = rig(m, {
			[STATUS]: [answer(status({ [OAUTH]: "ok", [KEY]: "ok" })), answer(status({ [OAUTH]: "ok" })), answer(status({ [OAUTH]: "ok" })), answer(status())],
			[LIST]: [answer(two), answer(listing({ [`${OAUTH}/oauth`]: { configured: true, accounts: [{ name: "default", pinned: false, canTest: false }, { name: "login-2", pinned: false, canTest: false }] } })), answer(single), answer(listing())],
			[`POST ${ACCOUNTS_PATH}/logout`]: [answer({ ok: true })], [`POST ${ACCOUNTS_PATH}/remove`]: [answer({ ok: true }), answer({ ok: false, error: "engine_error", message: "account_remove: busy" }, 502), answer({ ok: true })],
		});
		await r.controller.start();
		// The stored key first: its confirmation names the shared folder and carries no last-account warning (the OAuth accounts remain).
		await press(one(row(r.body, KEY), '[data-action="remove-key"]'));
		const confirm = () => one(r.body, '[data-part="confirm"]');
		deepStrictEqual([r.sent(), confirm().classList.contains("inbox-dismiss"), one(confirm(), ".inbox-dismiss-text").textContent, actions(confirm())],
			[[], true, t("accounts.remove.shared"), ["confirm-remove", "keep"]]);
		deepStrictEqual([one(confirm(), '[data-action="confirm-remove"]').classList.contains("danger"), one(confirm(), '[data-action="confirm-remove"]').textContent, one(confirm(), '[data-action="keep"]').textContent, one(confirm(), '[data-action="keep"]').focused],
			[true, t("accounts.remove.confirm"), t("accounts.keep"), true]);
		// The key's confirmation sits right under the provider's own line.
		strictEqual(row(r.body, KEY).children.indexOf(confirm()), 1);
		await press(one(confirm(), '[data-action="keep"]'));
		deepStrictEqual([r.sent(), r.body.querySelectorAll('[data-part="confirm"]')], [[], []]);
		await press(one(row(r.body, KEY), '[data-action="remove-key"]'));
		await press(one(confirm(), '[data-action="confirm-remove"]'));
		deepStrictEqual(r.sent(), [["owner", "POST", `${ACCOUNTS_PATH}/logout`, { provider: KEY }]]);
		deepStrictEqual([one(row(r.body, KEY), '[data-part="note"]').textContent, one(row(r.body, KEY), '[data-part="note"]').classList.contains("error"), r.body.querySelectorAll('[data-part="confirm"]'), actions(row(r.body, KEY))],
			[t("accounts.key.removed"), false, [], ["key"]]);
		// One of two accounts: asked under that provider, no warning; only one confirmation is open at a time.
		await press(one(account(r.body, OAUTH, "login-2"), '[data-action="remove"]'));
		await press(one(account(r.body, OAUTH, "default"), '[data-action="remove"]'));
		strictEqual(r.body.querySelectorAll('[data-part="confirm"]').length, 1);
		// The confirmation sits right under the account it removes (here the first of two), so it cannot be read as the other account's.
		const under = (name: string) => row(r.body, OAUTH).children.indexOf(confirm()) - row(r.body, OAUTH).children.indexOf(account(r.body, OAUTH, name));
		deepStrictEqual([under("default"), under("login-2")], [1, -1]);
		await press(one(account(r.body, OAUTH, "login-2"), '[data-action="remove"]'));
		deepStrictEqual([under("default"), under("login-2"), r.body.querySelectorAll('[data-part="confirm"]').length], [2, 1, 1]);
		deepStrictEqual([one(row(r.body, OAUTH), '[data-part="confirm"] .inbox-dismiss-text').textContent, r.sent().length], [t("accounts.remove.shared"), 1]);
		await press(one(confirm(), '[data-action="confirm-remove"]'));
		deepStrictEqual(r.sent()[1], ["owner", "POST", `${ACCOUNTS_PATH}/remove`, { provider: OAUTH, name: "login-2" }]);
		deepStrictEqual([one(row(r.body, OAUTH), '[data-part="note"]').textContent, one(row(r.body, OAUTH), '[data-part="note"]').classList.contains("error")], [t("accounts.removed", { name: "login-2" }), false]);
		// The last usable account: the warning is added, and a refusal by the engine keeps the account and shows why.
		await press(one(account(r.body, OAUTH, "default"), '[data-action="remove"]'));
		strictEqual(one(confirm(), ".inbox-dismiss-text").textContent, `${t("accounts.remove.shared")} ${t("accounts.remove.last")}`);
		await press(one(confirm(), '[data-action="confirm-remove"]'));
		deepStrictEqual([one(row(r.body, OAUTH), '[data-part="note"]').textContent, one(row(r.body, OAUTH), '[data-part="note"]').classList.contains("error"), row(r.body, OAUTH).querySelectorAll("[data-account]").length],
			[t("accounts.error.engine_error", { message: "account_remove: busy" }), true, 1]);
		await press(one(account(r.body, OAUTH, "default"), '[data-action="remove"]'));
		await press(one(confirm(), '[data-action="confirm-remove"]'));
		deepStrictEqual([r.sent()[3], row(r.body, OAUTH).querySelectorAll("[data-account]"), one(r.body, '[data-part="summary"]').textContent, r.statuses.at(-1)],
			[["owner", "POST", `${ACCOUNTS_PATH}/remove`, { provider: OAUTH, name: "default" }], [], t("accounts.summary.none"), status()]);
	} },
	{ name: "panel-a-change-made-elsewhere-reads-the-list-again-and-one-of-this-page-reads-it-only-once", run: async (m) => {
		const pages = [["a", "b"], ["b", "a"], ["a", "b"]].map((names) => answer(listing({ [`${CLAUDE_PROVIDER}/oauth`]: { configured: true, accounts: names.map((name) => ({ name, pinned: false, canTest: false })) } })));
		const r = rig(m, { [STATUS]: [answer(status({ [CLAUDE_PROVIDER]: "ok" }))], [LIST]: pages, [`POST ${ACCOUNTS_PATH}/order`]: [answer({ ok: true })] });
		const shown = () => row(r.body, CLAUDE_PROVIDER).querySelectorAll("[data-account]").map((item) => `${one(item, ".account-number").textContent} ${item.getAttribute("data-account")}`);
		const reads = () => r.calls.filter((call) => call.path === ACCOUNTS_PATH).length;
		await r.controller.start();
		// The gateway tells every page of a move, also the page that made it, and that before the move is answered.
		const moved = press(one(account(r.body, CLAUDE_PROVIDER, "b"), '[data-action="up"]'));
		await r.controller.reload();
		await moved;
		deepStrictEqual([shown(), reads()], [["1 b", "2 a"], 2]);
		await r.controller.reload();
		deepStrictEqual([shown(), reads()], [["1 a", "2 b"], 3]);
	} },
	{ name: "panel-sign-in-again-names-the-account-and-pin-unpin-order-and-test-send-their-requests", run: async (m) => {
		const { t } = m.i18n;
		const page = listing({ [`${CLAUDE_PROVIDER}/oauth`]: { configured: true, accounts: CLAUDE_ACCOUNTS } }, null);
		const r = rig(m, {
			[STATUS]: [answer(status({ [CLAUDE_PROVIDER]: "needs_attention" }))], [LIST]: [answer(page)],
			[`POST ${ACCOUNTS_PATH}/pin`]: [answer({ ok: true }), answer({ ok: true }), answer({ ok: false, error: "engine_error", message: "account_pin: busy" }, 502)],
			[`POST ${ACCOUNTS_PATH}/order`]: [answer({ ok: true })],
			[`POST ${ACCOUNTS_PATH}/test`]: [answer({ ok: true, check: { model: "claude-x", outcome: "ok", at: 1 } }), answer({ ok: true, check: { outcome: "failed", reason: "auth_error" } }), answer({ ok: false, error: "test_unsupported" }, 409)],
			[`POST ${LOGIN}`]: [answer({ login: { provider: CLAUDE_PROVIDER, phase: "starting" } })],
		});
		await r.controller.start();
		const on = (name: string, action: string) => one(account(r.body, CLAUDE_PROVIDER, name), `[data-action="${action}"]`);
		await press(on("work", "pin"));
		await press(on("default", "pin"));
		await press(on("work", "up"));
		await press(on("work", "down"));
		deepStrictEqual(r.sent(), [
			["owner", "POST", `${ACCOUNTS_PATH}/pin`, { provider: CLAUDE_PROVIDER, name: "work" }],
			["owner", "POST", `${ACCOUNTS_PATH}/pin`, { provider: CLAUDE_PROVIDER, name: null }],
			["owner", "POST", `${ACCOUNTS_PATH}/order`, { provider: CLAUDE_PROVIDER, names: ["work", "default", "held", "spare"] }],
			["owner", "POST", `${ACCOUNTS_PATH}/order`, { provider: CLAUDE_PROVIDER, names: ["default", "held", "work", "spare"] }],
		]);
		// Each change reads the list again and leaves no result line.
		deepStrictEqual([r.calls.filter((call) => call.path === ACCOUNTS_PATH).length, r.body.querySelectorAll('[data-part="note"]')], [5, []]);
		// Work 63902443 (bug 607 sweep): a refused change shows the gateway's reason as an error line and reads nothing again.
		await press(on("work", "pin"));
		deepStrictEqual([r.calls.filter((call) => call.path === ACCOUNTS_PATH).length, one(row(r.body, CLAUDE_PROVIDER), '[data-part="note"]').textContent,
			one(row(r.body, CLAUDE_PROVIDER), '[data-part="note"]').classList.contains("error")], [5, t("accounts.error.engine_error", { message: "account_pin: busy" }), true]);
		await press(on("work", "test"));
		deepStrictEqual([r.sent()[5], one(row(r.body, CLAUDE_PROVIDER), '[data-part="note"]').textContent, one(row(r.body, CLAUDE_PROVIDER), '[data-part="note"]').classList.contains("error")],
			[["owner", "POST", `${ACCOUNTS_PATH}/test`, { provider: CLAUDE_PROVIDER, name: "work" }], t("accounts.test.result", { name: "work", outcome: "ok" }), false]);
		await press(on("default", "test"));
		strictEqual(one(row(r.body, CLAUDE_PROVIDER), '[data-part="note"]').textContent, t("accounts.test.result", { name: "default", outcome: "failed · auth_error" }));
		await press(on("default", "test"));
		deepStrictEqual([one(row(r.body, CLAUDE_PROVIDER), '[data-part="note"]').textContent, one(row(r.body, CLAUDE_PROVIDER), '[data-part="note"]').classList.contains("error")], [t("accounts.error.test_unsupported"), true]);
		// Sign in again is a login of that account (the gateway then answers the engine's name prompt itself).
		await press(on("default", "relogin"));
		deepStrictEqual([r.sent().at(-1), on("default", "relogin").textContent], [["owner", "POST", LOGIN, { provider: CLAUDE_PROVIDER, slotId: "default" }], t("accounts.relogin")]);
		strictEqual(r.live().length, 1);
	} },
	{ name: "panel-an-account-that-needs-one-more-sign-in-says-why-and-has-one-button-for-it", run: async (m) => {
		const { t } = m.i18n;
		const page = (...offered: string[]) => listing({ [`${CHATGPT_PROVIDER}/oauth`]: { configured: true, accounts: ["default", "login-2"].map((name) => ({ name, pinned: false, canTest: true, ...(offered.includes(name) ? { oneMoreSignIn: true } : {}) })) } }, null);
		const r = rig(m, {
			[STATUS]: [answer(status({ [CHATGPT_PROVIDER]: "ok" }))], [LIST]: [answer(page("login-2")), answer(page())],
			[`POST ${LOGIN}`]: [answer({ ok: false, error: "login_in_progress" }, 409), answer({ login: { provider: CHATGPT_PROVIDER, phase: "starting", slotId: "login-2" } })],
			[`POST ${LOGIN}/cancel`]: [answer({ login: { provider: CHATGPT_PROVIDER, phase: "failed", error: "cancelled" } })],
		});
		await r.controller.start();
		const boxes = () => r.body.querySelectorAll('[data-part="one-more"]');
		deepStrictEqual(boxes().map((box) => [one(box, "p").textContent, one(box, "p").getAttribute("role"), box.querySelectorAll("button").map((each) => each.textContent)]), [[t("accounts.oneMore.note"), "status", [t("accounts.oneMore.button")]]]);
		for (const word of [/legacy/i, /siwc/i, /Continue with ChatGPT/]) ok(!word.test(boxes()[0]!.textContent), String(word));
		// A refused start leaves the button; a running sign-in takes its place.
		await press(one(r.body, '[data-action="one-more"]'));
		strictEqual(boxes().length, 1);
		await press(one(r.body, '[data-action="one-more"]'));
		deepStrictEqual([r.sent().at(-1), boxes().length], [["owner", "POST", LOGIN, { provider: CHATGPT_PROVIDER, slotId: "login-2", oneMore: true }], 0]);
		await press(one(r.body, '[data-action="cancel-login"]'));
		strictEqual(boxes().length, 0, "the list read again offers none");
	} },
	{ name: "panel-accounts-that-all-wait-for-one-more-sign-in-do-not-make-the-page-ready-and-the-summary-says-what-to-do", run: async (m) => {
		const { t } = m.i18n;
		const waits = { oneMoreSignIn: true } as const;
		const read = async (accounts: readonly Partial<Account>[], also: Readonly<Record<string, AccountsWeb.ProviderState>> = {}, keyHint: string | null = null) => {
			const page = listing({ [`${CHATGPT_PROVIDER}/oauth`]: { configured: true, accounts: accounts.map((entry, at) => ({ name: `login-${at + 1}`, pinned: false, canTest: true, ...entry })) } });
			const keyed = keyHint === null ? page : { ...page, providers: [...page.providers, provider(CHATGPT_PROVIDER, "api_key", { configured: true, keyHint })] };
			const r = rig(m, { [STATUS]: [answer(status({ [CHATGPT_PROVIDER]: "ok", ...also }))], [LIST]: [answer(keyed)] });
			await r.controller.start();
			const told = r.statuses as AccountsWeb.StatusBody[];
			return [told.map(({ ready, providers }) => [ready, providers.find(({ id }) => id === CHATGPT_PROVIDER)!.state]), one(r.body, '[data-part="summary"]').textContent, row(r.body, CHATGPT_PROVIDER).getAttribute("data-state"),
				r.body.querySelectorAll('[data-action="sign-in"]').filter((node) => node.classList.contains("primary")).length];
		};
		// The last number: the providers' own buttons that look like the way on. One more sign-in is the way on, so none does.
		const waiting = [[[false, "needs_attention"]], t("accounts.summary.oneMore"), "ok", 0], ready = [[[true, "ok"]], t("accounts.summary.ready"), "ok", 0];
		// An account the engine never uses and one that is signed out answer nothing either.
		deepStrictEqual([await read([waits]), await read([waits, waits]), await read([waits, { unused: true }, { signedOut: true }])], [waiting, waiting, waiting]);
		// One account that answers is enough, and so is the provider's key or another provider. A provider without such an account stays as it was.
		deepStrictEqual([await read([waits, {}]), await read([waits], {}, "3a91"), await read([{}]), await read([{ unused: true }])], [ready, ready, ready, ready]);
		deepStrictEqual(await read([waits], { [CLAUDE_PROVIDER]: "ok" }), [[[true, "needs_attention"]], t("accounts.summary.ready"), "ok", 0]);
	} },
	{ name: "panel-a-one-more-sign-in-that-ended-without-success-leaves-the-button-that-leads-on-as-the-only-main-one", run: async (m) => {
		const page = listing({ [`${CHATGPT_PROVIDER}/oauth`]: { configured: true, accounts: [{ name: "default", pinned: false, canTest: true }, { name: "login-2", pinned: false, canTest: true, oneMoreSignIn: true }] } });
		const after = async (from: string, slotId?: string) => {
			const login: Login = { provider: from, phase: "failed", error: "cancelled", ...(slotId === undefined ? {} : { slotId }) };
			const r = rig(m, { [STATUS]: [answer(status({ [CHATGPT_PROVIDER]: "ok" }))], [LIST]: [answer({ ...page, login })], [`POST ${LOGIN}/seen`]: [answer({ login })] });
			await r.controller.start();
			const end = one(row(r.body, from), '[data-part="login-end"]');
			return [one(end, '[data-part="login-end-line"]').textContent, end.querySelectorAll("button").map((node) => node.getAttribute("data-action")), row(r.body, CHATGPT_PROVIDER).querySelectorAll(".primary").map((node) => node.getAttribute("data-action"))];
		};
		const line = m.i18n.t("accounts.login.failed.cancelled");
		deepStrictEqual(await after(CHATGPT_PROVIDER, "login-2"), [line, [], ["one-more"]]);
		// The sign-in of another account, of a new one and of another provider keeps its own button.
		deepStrictEqual([await after(CHATGPT_PROVIDER, "default"), await after(CHATGPT_PROVIDER)], [[line, ["sign-in-again"], ["one-more", "sign-in-again"]], [line, ["sign-in-again"], ["one-more", "sign-in-again"]]]);
		deepStrictEqual(await after(OAUTH, "login-2"), [line, ["sign-in-again"], ["one-more"]]);
	} },
	{ name: "panel-the-control-that-had-the-focus-gets-it-back-after-its-request", run: async (m) => {
		const page = listing({ [`${OAUTH}/oauth`]: { configured: true, accounts: [{ name: "default", pinned: false, canTest: false }, { name: "login-2", pinned: false, canTest: false }] }, [`${KEY}/api_key`]: { configured: true, keyHint: "3a91" } });
		const r = rig(m, { [STATUS]: [answer(status({ [OAUTH]: "ok" }))], [LIST]: [answer(page)], [`POST ${ACCOUNTS_PATH}/pin`]: [answer({ ok: true })], [`POST ${ACCOUNTS_PATH}/key`]: [answer({ ok: false, error: "key_rejected" }, 400)] });
		await r.controller.start();
		// The request switches every control off and the list is drawn again: the pin button of the same account is a new node.
		const pin = one(account(r.body, OAUTH, "login-2"), '[data-action="pin"]');
		r.document.activeElement = pin;
		await press(pin);
		const focused = () => r.body.querySelectorAll("[data-action]").filter((node) => node.focused).map((node) => [node.closest("[data-provider]")?.getAttribute("data-provider"), node.closest("[data-account]")?.getAttribute("data-account") ?? null, node.getAttribute("data-action")]);
		deepStrictEqual([one(account(r.body, OAUTH, "login-2"), '[data-action="pin"]') === pin, focused()], [false, [[OAUTH, "login-2", "pin"]]]);
		// A control of the provider itself (no account), found by provider and action.
		await press(one(row(r.body, KEY), '[data-action="key"]'));
		const save = one(row(r.body, KEY), '[data-action="save-key"]');
		one(row(r.body, KEY), "input").value = "wrong-key";
		r.document.activeElement = save;
		for (const node of r.body.querySelectorAll("[data-action]")) node.focused = false;
		await submit(one(row(r.body, KEY), '[data-part="key-form"]'));
		deepStrictEqual(focused(), [[KEY, null, "save-key"]]);
		// Without a focused control of the section (the focus is elsewhere, or nowhere) nothing is focused.
		for (const elsewhere of [null, r.document.body]) {
			for (const node of r.body.querySelectorAll("[data-action]")) node.focused = false;
			r.document.activeElement = elsewhere;
			await press(one(account(r.body, OAUTH, "default"), '[data-action="pin"]'));
			deepStrictEqual(focused(), []);
		}
	} },
	{ name: "panel-a-second-press-while-a-request-runs-sends-nothing", run: async (m) => {
		const gate = Promise.withResolvers<void>();
		const document = new FakeDocument();
		const body = document.createElement("div");
		const posts: string[] = [];
		const controller = m.accounts.mountAccounts({
			document, body, fetch: async () => Response.json(status()), setTimeout: () => 0, clearTimeout: () => {}, onStatus: () => {}, copy: async () => true,
			request: async (path, init) => {
				if (init?.method !== "POST") return Response.json(listing({ [`${OAUTH}/oauth`]: { configured: true, accounts: [{ name: "default", pinned: false, canTest: false }] } }));
				posts.push(path);
				await gate.promise;
				return Response.json({ ok: true });
			},
		});
		await controller.start();
		const pin = one(account(body, OAUTH, "default"), '[data-action="pin"]');
		const first = press(pin);
		// While the first request is out every control of the section is off, and a press that still arrives is dropped.
		ok(body.querySelectorAll("[data-action]").every((node) => node.disabled), "a control stays on while a request runs");
		const late = [pin.onclick?.call(pin, event(pin)), one(row(body, CLAUDE_PROVIDER), '[data-action="sign-in"]').onclick?.call(pin, event(pin))];
		gate.resolve();
		await first;
		await Promise.all(late);
		deepStrictEqual(posts, [`${ACCOUNTS_PATH}/pin`]);
		strictEqual(one(account(body, OAUTH, "default"), '[data-action="pin"]').disabled, false);
	} },
	{ name: "panel-the-front-host-gets-the-status-only-with-the-mac-or-phone-line-its-tooltip-and-no-sign-in-control", run: async (m) => {
		const { t } = m.i18n;
		const refusal = answer({ ok: false, code: "mac_only", error: "mac_only", message: "Only on the Mac" }, 403);
		const r = rig(m, { [STATUS]: [answer(status({ [CLAUDE_PROVIDER]: "ok", [KEY]: "needs_attention" }))], [LIST]: [refusal] });
		await r.controller.start();
		const line = one(r.body, '[data-part="front-host"]');
		strictEqual(line.text.startsWith(t("accounts.frontHost")), true);
		const tip = one(line, ".info-tip");
		deepStrictEqual([tip.getAttribute("data-tip-keep"), tip.getAttribute("data-tip"), tip.getAttribute("aria-label")], ["", t("accounts.frontHost.tip"), t("accounts.details")]);
		// Status only: the two primary providers and every provider with an account, each as a name and a state word.
		deepStrictEqual(one(r.body, '[data-part="status-list"]').children.map((item) => [item.getAttribute("data-provider"), item.getAttribute("data-state"), one(item, ".device-name").textContent, one(item, ".device-sub").textContent]), [
			[CLAUDE_PROVIDER, "ok", NAMES[CLAUDE_PROVIDER], t("accounts.state.ok")], [CHATGPT_PROVIDER, "none", NAMES[CHATGPT_PROVIDER], t("accounts.state.none")],
			[KEY, "needs_attention", NAMES[KEY], t("accounts.state.needs_attention")],
		]);
		// Nothing to press and nothing to type; the status still reaches the setup steps.
		deepStrictEqual([r.body.querySelectorAll("[data-action], input, form, a, details"), r.statuses.length, r.calls.length, r.live()], [[], 1, 2, []]);
		notStrictEqual(t("accounts.frontHost"), t("accounts.frontHost.tip"));
		// A 403 that is not the Mac-only rule is a failed read, not the front-host view.
		const other = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer({ ok: false, error: "forbidden" }, 403)] });
		await other.controller.start();
		deepStrictEqual([other.body.querySelectorAll('[data-part="front-host"]'), one(other.body, '[data-part="failure"]').textContent], [[], t("accounts.error.http", { status: 403 })]);
	} },
	{ name: "panel-an-engine-without-the-sign-in-commands-explains-it-and-shows-the-terminal-help-open", run: async (m) => {
		const { t } = m.i18n;
		const r = rig(m, { [STATUS]: [answer(status({}, true))], [LIST]: [answer({ ok: false, error: "engine_error", message: "Unknown command" }, 502)],
			[TERMINAL]: [answer({ ok: false, error: "engine_not_ready" }, 503), answer({ command: COMMAND })] });
		await r.controller.start();
		deepStrictEqual([one(r.body, '[data-part="unsupported"]').textContent, one(r.body, '[data-part="terminal-hint"]').textContent], [t("accounts.unsupported"), t("accounts.unsupported.hint")]);
		deepStrictEqual([helpParts(r.body), one(r.body, '[data-part="terminal-failure"]').textContent], [["terminal-steps", "terminal-failure"], t("accounts.error.engine_not_ready")]);
		// Opening the settings again reads the command again. The block needs no toggle and offers no API key.
		await r.controller.start();
		deepStrictEqual([helpParts(r.body), one(r.body, '[data-part="terminal-command"]').textContent, actions(r.body)], [["terminal-steps", "terminal-command", "copy-command"], COMMAND, ["copy-command"]]);
		await press(one(r.body, '[data-action="copy-command"]'));
		deepStrictEqual([r.copies, one(r.body, '[data-part="terminal-copied"]').textContent], [[COMMAND], t("accounts.terminal.copied")]);
		deepStrictEqual([r.body.querySelectorAll('input, [data-part="failure"], [data-part="primary"]'), r.statuses, commandReads(r.calls)], [[], [status({}, true), status({}, true)], ["owner", "owner"]]);
	} },
	{ name: "panel-a-refused-or-lost-read-shows-its-reason-and-retry-reads-again", run: async (m) => {
		const { t } = m.i18n;
		const r = rig(m, {
			[STATUS]: [answer({ ok: false, error: "engine_not_ready" }, 503), answer(status()), answer(status())],
			[LIST]: [answer(listing()), answer({ ok: false, error: "accounts_busy", message: "update" }, 409), answer(listing())],
		});
		const started = r.controller.start();
		// Until the first answer the section says it is reading.
		deepStrictEqual([one(r.body, '[data-part="loading"]').textContent, r.body.children.length], [t("accounts.loading"), 1]);
		await started;
		// No status: the section cannot judge anything, so nothing reaches the setup steps.
		deepStrictEqual([one(r.body, '[data-part="failure"]').textContent, one(r.body, '[data-part="failure"]').classList.contains("error"), actions(r.body), r.statuses], [t("accounts.error.engine_not_ready"), true, ["retry"], []]);
		strictEqual(one(r.body, '[data-action="retry"]').textContent, t("accounts.retry"));
		await press(one(r.body, '[data-action="retry"]'));
		deepStrictEqual([one(r.body, '[data-part="failure"]').textContent, r.statuses.length], [t("accounts.error.accounts_busy"), 1]);
		await press(one(r.body, '[data-action="retry"]'));
		deepStrictEqual([r.body.querySelectorAll('[data-part="failure"]'), one(r.body, '[data-part="primary"]').children.length], [[], 2]);
		// A lost connection (no answer at all) reads the same way.
		const lost = rig(m, {});
		await lost.controller.start();
		deepStrictEqual([one(lost.body, '[data-part="failure"]').textContent, actions(lost.body)], [t("accounts.error.network"), ["retry"]]);
	} },
	{ name: "panel-other-stays-open-across-redraws-and-a-language-change-redraws-the-section", run: async (m) => {
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing())] });
		await r.controller.start();
		const other = one(r.body, '[data-part="other"]');
		(other as unknown as { open: boolean }).open = true;
		await r.controller.reload();
		deepStrictEqual([one(r.body, '[data-part="other"]') === other, (other as unknown as { open: boolean }).open, other.querySelectorAll("[data-provider]").length], [true, true, 3]);
		const english = one(r.body, '[data-part="summary"]').textContent;
		m.i18n.setLanguage("ko", null);
		try {
			deepStrictEqual([one(r.body, '[data-part="summary"]').textContent, one(row(r.body, OAUTH), '[data-action="sign-in"]').textContent], [m.i18n.t("accounts.summary.none"), m.i18n.t("accounts.signIn")]);
			notStrictEqual(one(r.body, '[data-part="summary"]').textContent, english);
		} finally {
			m.i18n.setLanguage("en", null);
		}
		// A section that was never opened draws nothing on a language change.
		const idle = rig(m, {});
		m.i18n.setLanguage("ko", null);
		m.i18n.setLanguage("en", null);
		deepStrictEqual([idle.body.children, idle.calls], [[], []]);
	} },
	{ name: "panel-a-language-change-writes-every-text-of-the-page-in-an-open-question-again", run: async (m) => {
		// Bug 769: the question's nodes are made once per question (its field keeps what is typed), so every text of the page in it
		// stayed in the language of that moment. One question per helper line, and the kind this page cannot answer.
		const naming: Login = { provider: CLAUDE_PROVIDER, phase: "prompt", prompt: { dialogId: "d-name", method: "input", title: `${CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX}default; press Enter to add account-2)`, secret: true } };
		const odd: Login = { provider: OAUTH, phase: "prompt", prompt: { dialogId: "d-odd", method: "confirm", title: "Continue?", secret: false } };
		const cases: readonly (readonly [Login, Readonly<Record<string, string>>])[] = [
			[CLAUDE_BROWSER, { '[data-part="login-line"]': "accounts.login.open", '[data-part="login-link"]': "accounts.login.openPage", summary: "accounts.login.more", '[data-part="login-address-note"]': "accounts.login.address",
				'[data-part="login-spare-note"]': "accounts.login.spare", '[data-part="prompt-helper"]': "accounts.helper.claude.paste", '[data-action="answer"]': "accounts.login.submit", '[data-action="cancel-login"]': "accounts.login.cancel" }],
			[{ ...CLAUDE_BROWSER, opened: true }, { '[data-part="login-line"]': "accounts.login.waiting", '[data-part="login-wait"]': "accounts.login.waiting.note", '[data-part="login-link"]': "accounts.login.openAgain" }],
			[naming, { '[data-part="login-line"]': "accounts.login.prompt", '[data-part="prompt-helper"]': "accounts.helper.claude.name", '[data-action="answer"]': "accounts.login.submit" }],
			[{ provider: CLAUDE_PROVIDER, phase: "prompt", prompt: { ...SELECT.prompt!, options: [CLAUDE_LOGIN_METHODS.browser.label, CLAUDE_LOGIN_METHODS.copyCode.label] } }, { '[data-part="login-line"]': "accounts.login.choose",
				"[data-recommended]": "accounts.method.browser", '[data-part="recommended"]': "accounts.login.recommended", '[data-part="method-reason"]': "accounts.method.browser.reason" }],
			[{ ...PASTE, provider: CHATGPT_PROVIDER }, { '[data-part="prompt-helper"]': "accounts.helper.chatgpt.paste" }],
			[odd, { '[data-part="prompt-unsupported"]': "accounts.login.unsupportedPrompt", '[data-action="cancel-login"]': "accounts.login.cancel" }],
		];
		for (const [login, texts] of cases) {
			const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, login))] });
			await r.controller.start();
			const panel = one(row(r.body, login.provider), '[data-part="login"]');
			const read = () => Object.keys(texts).map((selector) => one(panel, selector).textContent);
			const want = () => Object.values(texts).map((key) => m.i18n.t(key));
			const english = read();
			deepStrictEqual(english, want(), login.prompt!.dialogId);
			m.i18n.setLanguage("ko", null);
			try {
				deepStrictEqual(read(), want(), login.prompt!.dialogId);
				for (const [at, selector] of Object.keys(texts).entries()) notStrictEqual(read()[at], english[at], selector);
			} finally {
				m.i18n.setLanguage("en", null);
			}
		}
	} },
	{ name: "panel-a-language-change-keeps-the-questions-field-with-what-was-typed-its-fold-and-the-engines-texts", run: async (m) => {
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, CLAUDE_BROWSER))], [`GET ${LOGIN}`]: [answer({ login: CLAUDE_BROWSER })] });
		await r.controller.start();
		const panel = one(row(r.body, CLAUDE_PROVIDER), '[data-part="login"]');
		const spare = one(panel, '[data-part="login-more"]') as FakeNode & { open?: boolean };
		const field = one(spare, "input");
		spare.open = true;
		field.value = CODE;
		const kept = () => [one(row(r.body, CLAUDE_PROVIDER), '[data-part="login"]') === panel, one(panel, '[data-part="login-more"]') === spare, spare.open, one(spare, "input") === field, field.value, field.type];
		m.i18n.setLanguage("ko", null);
		try {
			// Bug 769: the new language is written on the nodes that are there. The fold stays as the user left it, and the field keeps
			// what was typed and stays hidden.
			deepStrictEqual(kept(), [true, true, true, true, CODE, "password"]);
			strictEqual(one(spare, '[data-action="answer"]').textContent, m.i18n.t("accounts.login.submit"));
			// What the engine sent stays as it sent it, and what was typed is in no attribute and no text.
			deepStrictEqual([one(spare, '[data-part="prompt-title"]').textContent, field.getAttribute("aria-label"), field.placeholder, one(spare, '[data-part="login-address"]').textContent],
				[CLAUDE_PASTE.title, CLAUDE_PASTE.title, CLAUDE_PASTE.placeholder, SELECT.url]);
			ok(held(r.document.body).every((text) => !text.includes(CODE)), "what was typed reached an attribute or a text");
			// The next poll of the same question changes none of it.
			await r.live()[0]!.run();
			deepStrictEqual([...kept(), one(spare, '[data-action="answer"]').textContent], [true, true, true, true, CODE, "password", m.i18n.t("accounts.login.submit")]);
		} finally {
			m.i18n.setLanguage("en", null);
		}
	} },
	{ name: "panel-a-language-change-writes-the-info-icon-of-a-terminal-only-method-again-and-keeps-the-engines-labels-and-the-open-help", run: async (m) => {
		const { t } = m.i18n;
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing({}, METHODS))], [TERMINAL]: [answer({ command: COMMAND })] });
		await r.controller.start();
		const panel = one(row(r.body, CHATGPT_PROVIDER), '[data-part="login"]');
		await press(toggle(panel));
		const tip = one(panel, ".info-tip");
		const texts = () => [tip.getAttribute("data-tip"), tip.getAttribute("aria-label")];
		const want = () => [t("accounts.terminalOnly.tip"), t("accounts.details")];
		const english = texts();
		deepStrictEqual(english, want());
		m.i18n.setLanguage("ko", null);
		try {
			// Bug 769: the icon beside the option lives as long as the question; its tip and its name follow, on the same icon.
			deepStrictEqual([one(panel, ".info-tip") === tip, texts(), tip.textContent, tip.getAttribute("data-tip-keep")], [true, want(), "i", ""]);
			for (const [at, text] of texts().entries()) notStrictEqual(text, english[at]);
			// The engine's title and labels are as it sent them, and the help the user opened stays open.
			const options = panel.querySelectorAll("[data-option]");
			deepStrictEqual([one(panel, '[data-part="prompt-title"]').textContent, options.map((option) => option.getAttribute("data-option")), options[0]!.textContent, toggle(panel).getAttribute("aria-expanded"), helps(panel).length],
				["Select login method:", [CHATGPT_LOGIN_METHODS.browser.label, CHATGPT_LOGIN_METHODS.deviceCode.label], CHATGPT_LOGIN_METHODS.browser.label, "true", 1]);
		} finally {
			m.i18n.setLanguage("en", null);
		}
	} },
	{ name: "panel-a-language-change-makes-every-result-line-again-and-keeps-a-sentence-the-gateway-wrote", run: async (m) => {
		const { t } = m.i18n;
		// Bug 769: a result line was kept as the sentence of its moment. Every place of web/accounts.js that stores one is passed
		// here in the order of the file, and after each the language changes once.
		const cancelled: Login = { provider: OAUTH, phase: "failed", error: "cancelled" };
		const page = listing({ [`${CLAUDE_PROVIDER}/oauth`]: { configured: true, accounts: CLAUDE_ACCOUNTS }, [`${KEY}/api_key`]: { configured: true, keyHint: "3a91" } });
		const r = rig(m, {
			[STATUS]: [answer(status({ [CLAUDE_PROVIDER]: "ok", [KEY]: "ok" }))], [LIST]: [answer({ ...page, login: WAITING }), answer(page)], [`POST ${LOGIN}/cancel`]: [answer({ login: cancelled })],
			[`POST ${LOGIN}`]: [answer({ ok: false, error: "login_in_progress" }, 409), answer({ ok: false, error: "device_code_unsupported", message: "Needs a device code" }, 409)],
			[`POST ${ACCOUNTS_PATH}/pin`]: [answer({ ok: false, error: "engine_error", message: "account_pin: busy" }, 502)],
			[`POST ${ACCOUNTS_PATH}/key`]: [answer({ ok: false, error: "key_rejected" }, 400), answer({ ok: true, keyHint: "3a91" })],
			[`POST ${ACCOUNTS_PATH}/remove`]: [answer({ ok: false, error: "accounts_busy" }, 409), answer({ ok: true })], [`POST ${ACCOUNTS_PATH}/logout`]: [answer({ ok: true })],
			[`POST ${ACCOUNTS_PATH}/test`]: [answer({ ok: false, error: "test_unsupported" }, 409), answer({ ok: true, check: { outcome: "failed", reason: "auth_error" } })],
		});
		await r.controller.start();
		const on = (name: string, action: string) => one(account(r.body, CLAUDE_PROVIDER, name), `[data-action="${action}"]`);
		const signIn = () => press(one(row(r.body, CHATGPT_PROVIDER), '[data-action="sign-in"]'));
		const confirmed = async (ask: FakeNode) => { await press(ask); await press(one(r.body, '[data-action="confirm-remove"]')); };
		const typed = async (key: string) => { one(row(r.body, KEY), "input").value = key; await submit(one(row(r.body, KEY), '[data-part="key-form"]')); };
		/** One step: the provider whose line it writes, what the user does, the line, whether the page words that line, and where it stands (a result line unless named). */
		const steps: readonly (readonly [string, () => Promise<unknown>, () => string, boolean, string?])[] = [
			[OAUTH, () => press(one(row(r.body, OAUTH), '[data-action="cancel-login"]')), () => t("accounts.login.failed.cancelled"), true, "login-end-line"],
			[CHATGPT_PROVIDER, signIn, () => t("accounts.error.login_in_progress"), true],
			[CHATGPT_PROVIDER, signIn, () => "Needs a device code", false],
			[CLAUDE_PROVIDER, () => press(on("work", "pin")), () => t("accounts.error.engine_error", { message: "account_pin: busy" }), true],
			[KEY, async () => { await press(one(row(r.body, KEY), '[data-action="key"]')); await typed("wrong-key"); }, () => t("accounts.error.key_rejected"), true],
			[KEY, () => typed(SECRET), () => t("accounts.key.saved", { hint: "3a91" }), true],
			[CLAUDE_PROVIDER, () => confirmed(on("work", "remove")), () => t("accounts.error.accounts_busy"), true],
			[CLAUDE_PROVIDER, () => confirmed(on("work", "remove")), () => t("accounts.removed", { name: "work" }), true],
			[KEY, () => confirmed(one(row(r.body, KEY), '[data-action="remove-key"]')), () => t("accounts.key.removed"), true],
			[CLAUDE_PROVIDER, () => press(on("default", "test")), () => t("accounts.error.test_unsupported"), true],
			[CLAUDE_PROVIDER, () => press(on("default", "test")), () => t("accounts.test.result", { name: "default", outcome: "failed \u00b7 auth_error" }), true],
		];
		for (const [id, act, want, worded, part = "note"] of steps) {
			await act();
			const line = () => one(row(r.body, id), `[data-part="${part}"]`).textContent;
			const english = line();
			strictEqual(english, want());
			m.i18n.setLanguage("ko", null);
			try {
				strictEqual(line(), want(), english);
				// The gateway's own sentence is the same in both languages; a line the page words is not.
				strictEqual(line() !== english, worded, english);
			} finally {
				m.i18n.setLanguage("en", null);
			}
		}
	} },
	{ name: "panel-a-language-change-writes-the-texts-of-an-open-key-form-again-and-keeps-the-field-with-the-typed-key", run: async (m) => {
		const { t } = m.i18n;
		const r = rig(m, { [STATUS]: [answer(status())], [LIST]: [answer(listing())] });
		await r.controller.start();
		await press(one(row(r.body, KEY), '[data-action="key"]'));
		const form = one(row(r.body, KEY), '[data-part="key-form"]');
		const field = one(form, "input");
		field.value = SECRET;
		const texts = () => [field.getAttribute("aria-label"), one(form, '[data-action="save-key"]').textContent, one(form, '[data-action="close-key"]').textContent];
		const want = () => [t("accounts.key.label", { name: NAMES[KEY]! }), t("accounts.key.save"), t("accounts.key.cancel")];
		const english = texts();
		deepStrictEqual(english, want());
		m.i18n.setLanguage("ko", null);
		try {
			// Bug 769: the form lives until it is closed (its field holds the key being typed), so its texts are written again on it.
			deepStrictEqual(texts(), want());
			for (const [at, text] of texts().entries()) notStrictEqual(text, english[at]);
			deepStrictEqual([one(row(r.body, KEY), '[data-part="key-form"]') === form, one(form, "input") === field, field.value, field.type], [true, true, SECRET, "password"]);
			ok(held(r.document.body).every((text) => !text.includes(SECRET)), "a typed key reached an attribute or a text");
		} finally {
			m.i18n.setLanguage("en", null);
		}
	} },
	{ name: "panel-a-language-change-reaches-what-was-off-the-page-once-it-is-back", run: async (m) => {
		const { t } = m.i18n;
		const asked: Login = { provider: CLAUDE_PROVIDER, phase: "prompt", url: SELECT.url, prompt: CLAUDE_PASTE };
		// Bug 769: while the list cannot be read, a running sign-in and an open key form are off the page, where no redraw reaches
		// them; the redraw that brings them back writes their texts.
		const r = rig(m, { [STATUS]: [answer(status()), answer({ ok: false, error: "engine_not_ready" }, 503), answer(status())], [LIST]: [answer(listing({}, asked))] });
		await r.controller.start();
		await press(one(row(r.body, KEY), '[data-action="key"]'));
		const panel = one(row(r.body, CLAUDE_PROVIDER), '[data-part="login"]');
		const form = one(row(r.body, KEY), '[data-part="key-form"]');
		one(panel, "input").value = CODE;
		one(form, "input").value = SECRET;
		// The settings open again while the gateway cannot answer: only the reason and Retry are on the page.
		await r.controller.start();
		const failure = () => one(r.body, '[data-part="failure"]').textContent;
		const english = failure();
		deepStrictEqual([english, r.body.querySelectorAll('[data-part="login"], [data-part="key-form"]')], [t("accounts.error.engine_not_ready"), []]);
		m.i18n.setLanguage("ko", null);
		try {
			// The reason is made again from the answer the page kept.
			deepStrictEqual([failure(), one(r.body, '[data-action="retry"]').textContent], [t("accounts.error.engine_not_ready"), t("accounts.retry")]);
			notStrictEqual(failure(), english);
			await press(one(r.body, '[data-action="retry"]'));
			deepStrictEqual([one(row(r.body, CLAUDE_PROVIDER), '[data-part="login"]') === panel, one(row(r.body, KEY), '[data-part="key-form"]') === form], [true, true]);
			deepStrictEqual([one(panel, '[data-part="prompt-helper"]'), one(panel, '[data-action="answer"]'), one(panel, '[data-action="cancel-login"]'), one(form, '[data-action="save-key"]'), one(form, '[data-action="close-key"]')].map((node) => node.textContent),
				["accounts.helper.claude.paste", "accounts.login.submit", "accounts.login.cancel", "accounts.key.save", "accounts.key.cancel"].map((key) => t(key)));
			deepStrictEqual([one(form, "input").getAttribute("aria-label"), one(panel, "input").value, one(form, "input").value], [t("accounts.key.label", { name: NAMES[KEY]! }), CODE, SECRET]);
		} finally {
			m.i18n.setLanguage("en", null);
		}
	} },
	{ name: "source-the-module-keeps-nothing-in-storage-writes-no-markup-and-logs-nothing", run: ({ source }) => {
		for (const banned of ["localStorage", "sessionStorage", "indexedDB", "document.cookie", "innerHTML", "outerHTML", "insertAdjacentHTML", "console."]) ok(!source.includes(banned), banned);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/accounts.js", anchor: "export const LOGIN_POLL_MS", lines: 1 },
	{ file: "web/accounts.js", anchor: "export async function ask(" },
	{ file: "web/accounts.js", anchor: "export function loginRunning(" },
	{ file: "web/accounts.js", anchor: "export function terminalOnlyOption(" },
	{ file: "web/accounts.js", anchor: "export function providerRows(" },
	{ file: "web/accounts.js", anchor: "export function providerGroups(" },
	{ file: "web/accounts.js", anchor: "function storedNames(" },
	{ file: "web/accounts.js", anchor: "function needsSignIn(" },
	{ file: "web/accounts.js", anchor: "export function accountRows(" },
	{ file: "web/accounts.js", anchor: "function waitsForOneMore(" },
	{ file: "web/accounts.js", anchor: "export function answeringStatus(" },
	{ file: "web/accounts.js", anchor: "export function movedNames(" },
	{ file: "web/accounts.js", anchor: "export function lastUsable(" },
	{ file: "web/accounts.js", anchor: "function namePrompt(" },
	{ file: "web/accounts.js", anchor: "function helperKey(" },
	{ file: "web/accounts.js", anchor: "function browserLogin(" },
	{ file: "web/accounts.js", anchor: "function sparePrompt(" },
	{ file: "web/accounts.js", anchor: "function methodOf(" },
	{ file: "web/accounts.js", anchor: "function optionView(" },
	{ file: "web/accounts.js", anchor: "function promptView(" },
	{ file: "web/accounts.js", anchor: "function loginStage(" },
	{ file: "web/accounts.js", anchor: "function loginSteps(" },
	{ file: "web/accounts.js", anchor: "function loginLine(" },
	{ file: "web/accounts.js", anchor: "export function loginPanel(" },
	{ file: "web/accounts.js", anchor: "export function failureLine(" },
	{ file: "web/accounts.js", anchor: "export function mountAccounts(" },
];

/** web/accounts.js with the i18n runtime of a mutant tree the suite prepared (`<root>/accounts.js`), else the repository's. */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const web = existsSync(join(root, "accounts.js")) ? root : join(ROOT, "web");
	const i18n: typeof WebI18n = await import(join(web, "i18n.js"));
	const accounts: typeof AccountsWeb = await import(join(web, "accounts.js"));
	i18n.setLanguage("en", null);
	return { accounts, i18n, source: readFileSync(join(web, "accounts.js"), "utf8") };
};
