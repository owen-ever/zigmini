import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as accounts from "../../web/accounts.js";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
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

test("the settings have the Model accounts section after Update and before Device enrollment, drawn by web/accounts.js", () => {
	expect(html).toContain('<section class="settings-section accounts" id="accounts" aria-labelledby="accounts-title" tabindex="-1">');
	expect(html).toContain('<div class="section-label"><span id="accounts-title" data-i18n="accounts.title">Model accounts</span></div>');
	expect(html).toContain('<div class="accounts-body" id="accounts-body"></div>');
	const order = ["update", "accounts", "notion-settings", "enroll"].map((id) => html.indexOf(`<section class="settings-section${id === "notion-settings" ? "" : ` ${id}`}" id="${id}"`));
	expect(order.every((at) => at > 0)).toBe(true);
	expect([...order].sort((a, b) => a - b)).toEqual(order);
	expect(app).toContain('from "./accounts.js"');
});

test("the header has a hidden button and a hidden notice instead of the text notice, and app.js binds them to the accounts status, not to /api/health", () => {
	expect(html).toMatch(/<span class="login-notice" id="accounts-attention" role="status" hidden><\/span>/);
	expect(html).toMatch(/<button type="button" class="update-notice accounts-open" id="accounts-open" hidden><\/button>/);
	expect(html).not.toContain('id="login-notice"');
	expect(html).not.toContain("head.loginNotice");
	expect(app).not.toContain("health?.providers");
	expect(app).toContain('const accountsHead = mountAccountsHead({ notice: $("accounts-attention"), button: $("accounts-open"), fetch: (path, init) => fetch(path, init), open: () => openAccounts() });');
	// The first read happens at page load; later ones follow the gateway's events (the header controller decides which).
	expect(app).toContain("void accountsHead.refresh();");
	const onmessage = app.slice(app.indexOf("ws.onmessage = (m) => {"), app.indexOf("ws.onclose ="));
	expect(onmessage).toContain("void accountsHead.event(e);");
	expect(onmessage).toContain("onServerEvent(e, generation, statusGeneration);");
});

test("app.js sends every accounts request with the owner proof and reads the section when the settings open", () => {
	expect(app).toContain("const accountsRequest = (path, init = {}) => macOwnerFetch((owner) => fetch(path, { ...init, cache: \"no-store\", headers: { ...(init.headers ?? {}), ...owner } }));");
	expect(app).toMatch(/const accountsPanel = mountAccounts\(\{\n\tdocument, body: \$\("accounts-body"\), request: accountsRequest, fetch: \(path, init\) => fetch\(path, init\),/);
	expect(appFunction(app, "openSettings")).toContain("void accountsPanel.start();");
});

test("app.js: the header button, the notice's button and a sign-in error line open the settings at the accounts section", () => {
	const steps: string[] = [];
	const section = { scrollIntoView: (options: unknown) => { steps.push(`scroll ${JSON.stringify(options)}`); }, focus: (options: unknown) => { steps.push(`focus ${JSON.stringify(options)}`); } };
	const fns = appFunctions<{ openAccounts(): void }>(app, ["openAccounts"], {
		openSettings: () => { steps.push("open"); }, $: (id: string) => { steps.push(`$ ${id}`); return section; },
	});
	fns.openAccounts();
	// The dialog opens first: a section of a hidden dialog cannot be scrolled to or focused.
	expect(steps).toEqual(["open", "$ accounts", 'scroll {"block":"start"}', 'focus {"preventScroll":true}']);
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
	for (const rule of [".access-form[hidden] { display: none; }", ".setup-foot[hidden] { display: none; }", ".login-notice[hidden] { display: none; }", ".update-notice[hidden] { display: none; }"]) expect(css).toContain(rule);
	// The sections of the setup steps keep the 44px touch target of the other settings sections at phone width.
	expect(css).toMatch(/#accounts \.text-btn, #accounts \.update-run, #notion-settings \.text-btn, #enroll \.text-btn, #app-download \.text-btn, \.setup-foot \.text-btn, \.setup-foot \.update-run \{ min-height: 44px; \}/);
});
