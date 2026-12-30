import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as accounts from "../../web/accounts.js";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import { cssDeclared, PHONE, settingsSection } from "../fixtures/web-page.ts";
import { GUARDS } from "./accounts-web.guards.ts";
import { FakeDocument, type FakeNode } from "./agent-tool-web.guards.ts";
import { appFunction, appFunctions } from "./settings-i18n-web.guards.ts";

// Web onboarding todo 7: the "Model accounts" settings section and the header notice. The rules and the drawing are
// guarded in accounts-web.guards.ts (web/accounts.js); this file checks the page they are bound to: index.html, the few
// hooks of app.js (run as the real functions over an injected context) and the stylesheet's hidden rules.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const html = read("web/index.html");
const app = read("web/app.js");
const css = read("web/style.css");
const modules = { accounts, i18n, source: read("web/accounts.js") };
// The chat lines of app.js read the page's main dictionary (chat.error, chat.notice).
i18n.registerStrings(mainStrings);

afterEach(() => i18n.setLanguage("en", null));

for (const guard of GUARDS) test(`accounts-web guard: ${guard.name}`, async () => { await guard.run(modules); });

test("the settings have the Model accounts section alone in a pane of its own, drawn by web/accounts.js", () => {
	const { pane, markup } = settingsSection(html, "accounts");
	expect(markup).toMatch(/^<section [^>]*aria-labelledby="accounts-title" tabindex="-1">/);
	expect([pane, html.match(/<section [^>]*data-pane="accounts"/g)?.length]).toEqual(["accounts", 1]);
	expect(html).toContain('<div class="section-label"><span id="accounts-title" data-i18n="accounts.title">Model accounts</span></div>');
	expect(html).toContain('<div class="accounts-body" id="accounts-body"></div>');
	expect(app).toContain('from "./accounts.js"');
});

// Work c9818246: the chat header carries no sign-in notice or button; the settings section's summary line says when an
// account must sign in again.
test("the chat header has no sign-in notice or button, and nothing in app.js mounts one", () => {
	const head = html.slice(html.indexOf('<header class="chat-head">'), html.indexOf("</header>", html.indexOf('<header class="chat-head">')));
	// The version notice stands in the row of notices right under the header.
	expect(html.slice(html.indexOf('<div class="notices"'), html.indexOf('<div class="last-sent"'))).toContain('id="schema-notice"');
	expect(head).toContain('id="rotate-session"');
	for (const id of ["accounts-attention", "accounts-open", "login-notice"]) expect(head).not.toContain(`id="${id}"`);
	expect(app).not.toContain("mountAccountsHead");
	expect(app).not.toContain("health?.providers");
});

test("app.js sends every accounts request with the owner proof and reads the section when the settings open", () => {
	expect(app).toContain("const accountsRequest = (path, init = {}) => macOwnerFetch((owner) => fetch(path, { ...init, cache: \"no-store\", headers: { ...(init.headers ?? {}), ...owner } }));");
	expect(app).toMatch(/const accountsPanel = mountAccounts\(\{\n\tdocument, body: \$\("accounts-body"\), request: accountsRequest, fetch: \(path, init\) => fetch\(path, init\),/);
	expect(appFunction(app, "openSettings")).toContain("void accountsPanel.start();");
});

test("app.js: the notice's button and a sign-in error line open the settings at the accounts section", () => {
	const steps: string[] = [];
	const section = { focus: (options: unknown) => { steps.push(`focus ${JSON.stringify(options)}`); } };
	const fns = appFunctions<{ openAccounts(): void }>(app, ["openAccounts"], {
		openSettings: (pane: unknown) => { steps.push(`open ${pane}`); }, $: (id: string) => { steps.push(`$ ${id}`); return section; },
	});
	fns.openAccounts();
	// The pane of the accounts opens first: a section of a hidden pane cannot be focused. It is the pane's only section, so it stands at the top.
	expect(steps).toEqual([`open ${settingsSection(html, "accounts").pane}`, "$ accounts", 'focus {"preventScroll":true}']);
});

test("app.js: a chat error that a new sign-in fixes carries the button to the accounts section, and every other line stays plain", () => {
	const lines: (readonly [string, string, boolean?])[] = [];
	const context = {
		renderSeq: null, sink: null, t: i18n.t, lockedErrorLine: () => null, scrollToBottom: () => {}, isCollaborationFallback: () => false, agentWarningText: () => null,
		systemLine: (text: string, error: boolean) => { lines.push(["plain", text, error]); }, signInLine: (text: string) => { lines.push(["sign-in", text]); },
	};
	const { renderEvent } = appFunctions<{ renderEvent(event: unknown): void }>(app, ["renderEvent"], context);
	// The two errors the hub marks with the action "login": a turn that needs a new sign-in, and a failed compaction (src/hub.ts).
	renderEvent({ type: "error", conv: "main", data: { kind: "sign-in-required", action: "login", message: "Sign in again in Settings > Model accounts." } });
	renderEvent({ type: "error", conv: "main", data: { kind: "compaction-failed", failureKind: "auth_expired", action: "login", message: "Could not summarize. Sign in again." } });
	renderEvent({ type: "error", conv: "main", data: { kind: "compaction-failed", failureKind: "timeout", action: "retry", message: "Could not summarize." } });
	renderEvent({ type: "error", conv: "main", data: { message: "turn_running" } });
	renderEvent({ type: "notice", conv: "main", data: { level: "error", message: "The session was closed." } });
	renderEvent({ type: "notice", conv: "main", data: { level: "info", message: "Session rotated." } });
	expect(lines).toEqual([
		["sign-in", i18n.t("chat.error", { message: "Sign in again in Settings > Model accounts." })], ["sign-in", i18n.t("chat.error", { message: "Could not summarize. Sign in again." })],
		["plain", i18n.t("chat.error", { message: "Could not summarize." }), true], ["plain", i18n.t("chat.error", { message: "turn_running" }), true],
		["plain", i18n.t("chat.notice", { message: "The session was closed." }), true], ["plain", i18n.t("chat.notice", { message: "Session rotated." }), false],
	]);
});

test("app.js: the sign-in line is an error line with the text and one button that opens the accounts section", () => {
	const document = new FakeDocument();
	const rows: FakeNode[] = [];
	let opened = 0;
	const make = (tag: string, className?: string, text?: string): FakeNode => {
		const node = document.createElement(tag);
		if (className) node.className = className;
		if (text !== undefined) node.textContent = text;
		return node;
	};
	const { signInLine } = appFunctions<{ signInLine(text: string): void }>(app, ["signInLine"], { make, t: i18n.t, out: (node: FakeNode) => { rows.push(node); }, openAccounts: () => { opened += 1; } });
	signInLine("A model account needs a new sign-in.");
	expect(rows).toHaveLength(1);
	const [line] = rows;
	expect([line!.className, line!.children.map((child) => [child.tagName, child.className, child.type, child.textContent])]).toEqual(["system error", [["button", "text-btn", "button", i18n.t("accounts.chat.relogin")]]]);
	expect(line!.textContent).toBe(`A model account needs a new sign-in. ${i18n.t("accounts.chat.relogin")}`);
	line!.children[0]!.click();
	expect(opened).toBe(1);
});

test("what the page hides with the hidden attribute has a rule that beats its display, at phone width too", () => {
	// A class that sets display would otherwise keep a hidden element on screen (the user-agent [hidden] rule loses to it).
	// One rule does it for the setup's foot, the notices and everything else.
	expect(cssDeclared(css, "[hidden]", "display")).toBe("none !important");
	// Every button of the setup steps' sections is one of the two shared kinds, which keep a 44px touch target at phone width.
	for (const kind of [".text-btn", ".update-run"]) expect(cssDeclared(css, kind, "min-height", PHONE), kind).toBe("44px");
	const foot = html.slice(html.indexOf('<footer class="setup-foot"'), html.indexOf("</footer>", html.indexOf('<footer class="setup-foot"')));
	const buttons = [foot, settingsSection(html, "enroll").markup, settingsSection(html, "app-download").markup].flatMap((part) => part.match(/<button [^>]*>/g) ?? []);
	expect(buttons.length).toBeGreaterThanOrEqual(6);
	for (const button of buttons) expect(button).toMatch(/ class="(?:text-btn|update-run)"/);
	const made = [...read("web/accounts.js").matchAll(/"([\w-]+-btn\b[^"]*)"/g)].map((match) => match[1]!);
	expect(made.length).toBeGreaterThan(0);
	expect(made.filter((name) => !/^text-btn\b/.test(name))).toEqual([]);
});
