// Bugs 617 and 618: the engine's RPC login (the path the gateway's accounts screen drives) on the pinned engine in an
// isolated home, with fake stored accounts only. A sign-in is never finished: each login stops at its URL, its method
// select or its code question and is cancelled there, so no browser, real Claude Code CLI or provider is reached.
// Bug 677: the engine runs a fake Claude Code CLI (CLAUDE_CODE_EXECUTABLE) that prints the sign-in output of 2.1.321 or
// 2.1.351, so a Claude re-login goes on past the method select to the step where the engine reads the CLI's output.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHATGPT_LOGIN_METHODS, CHATGPT_PROVIDER, CHATGPT_ROUTES, CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX, CLAUDE_LOGIN_METHODS, CLAUDE_PROVIDER } from "../../src/accounts/engine-methods.ts";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { AUTOMATIC_URL, CLI_OUTPUTS, CLI_VERSIONS, fakeClaudeCli, MANUAL_URL } from "../fixtures/fake-claude-cli.ts";
import { type Harness, startHarness, within } from "./harness.ts";

const tokens = (name: string) => ({ access: `fake-access-${name}`, refresh: `fake-refresh-${name}`, expires: 4102444800000 });
const AUTH = {
	[CLAUDE_PROVIDER]: {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: 4102444800000,
		accounts: [{
			name: "default", source: "login", store: "claude-cli", dirId: "fixturedir01", signedInAt: 1765000000000,
			profile: { subscriptionType: "max", checkedAt: 1765000000000 }, signInRequired: "login_expired",
		}],
	},
	[CHATGPT_PROVIDER]: {
		type: "oauth", ...tokens("siwc1"),
		accounts: [
			{ name: "siwc1", source: "login", ...tokens("siwc1"), route: "siwc", clientId: "fake-client-1", subject: "fake-subject-1" },
			{ name: "legacy1", source: "login", ...tokens("legacy1") },
		],
	},
};
const HOST_ID = /[?&]ext_agent_host_id=urn%3Auuid%3A([0-9a-f-]{36})(?:&|$)/;

const cliDir = mkdtempSync(join(tmpdir(), "zgw-677-cli-"));
const cli = fakeClaudeCli(cliDir);
let h: Harness;
let gw: OmoClient;
let accounts = "";
const events: OmoEvent[] = [];
const waiters: { pred: (e: OmoEvent) => boolean; resolve: (e: OmoEvent) => void }[] = [];

function next(label: string, pred: (e: OmoEvent) => boolean, from: number): Promise<OmoEvent> {
	const hit = events.slice(from).find(pred);
	if (hit) return Promise.resolve(hit);
	return within(new Promise<OmoEvent>((resolve) => { waiters.push({ pred: (e) => events.indexOf(e) >= from && pred(e), resolve }); }), label, 20_000);
}
const endOf = (provider: string) => (e: OmoEvent) => e.type === "auth_login_end" && e.provider === provider;
const urlOf = (provider: string) => (e: OmoEvent) => e.type === "auth_login_url" && e.provider === provider;
const dialog = (seen: readonly unknown[]) => (e: OmoEvent) =>
	e.type === "extension_ui_request" && e.sessionId === accounts && (e.method === "select" || e.method === "input") && !seen.includes(e.id);
const answer = (dialogId: unknown, value: string) => gw.command("extension_ui_response", { uiRequestId: dialogId, sessionId: accounts, value });

async function first(label: string, provider: string, from: number): Promise<OmoEvent> {
	return next(label, (e) => dialog([])(e) || urlOf(provider)(e) || endOf(provider)(e), from);
}

async function cancel(provider: string): Promise<OmoEvent> {
	const from = events.length;
	await gw.command("login_cancel", { sessionId: accounts, provider });
	return next(`${provider} cancel end`, endOf(provider), from);
}

async function rows(provider: string): Promise<Record<string, unknown>[]> {
	return (await gw.command<{ accounts: Record<string, unknown>[] }>("get_provider_accounts", { sessionId: accounts, provider })).accounts;
}

function hostId(url: unknown): string {
	const found = HOST_ID.exec(String(url));
	if (!found) throw new Error(`no agent host id in the sign-in address: ${String(url).replace(/[?].*/, "?…")}`);
	return found[1]!;
}

beforeAll(async () => {
	h = await startHarness({
		fakeAuth: true, agentFiles: { "auth.json": JSON.stringify(AUTH) },
		inheritedEnv: { ...process.env, CLAUDE_CODE_EXECUTABLE: cli.executable },
	});
	const ready = Promise.withResolvers<void>();
	gw = new OmoClient(h.url, h.token, {
		onEvent: (e) => { events.push(e); for (const w of [...waiters]) if (w.pred(e)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(e); } },
		onStatus: (status, detail) => { if (status === "ready") ready.resolve(); else if (detail) ready.reject(new Error(detail)); },
	}, crypto.randomUUID());
	gw.start();
	await within(ready.promise, "link ready", 20_000);
	await gw.resumeUi();
	accounts = (await gw.command<{ sessionId: string }>("open_session", { cwd: h.workDir, sessionPath: join(h.workDir, "accounts.jsonl") })).sessionId;
}, 180_000);

afterAll(async () => { gw?.stop(); await h?.stop(); rmSync(cliDir, { recursive: true, force: true }); }, 180_000);

/** Starts a re-login of the Claude CLI account and answers its name and method; returns the ids of those two dialogs. */
async function claudeRelogin(label: string, methodLabel: string, from: number): Promise<unknown[]> {
	await gw.command("login_start", { sessionId: accounts, provider: CLAUDE_PROVIDER, slotId: "default" });
	const named = await first(`${label} name`, CLAUDE_PROVIDER, from);
	expect(named.type === "auth_login_end" ? `ended: ${String(named.error)}` : named.method).toBe("input");
	await answer(named.id, "default");
	const method = await next(`${label} method`, (e) => dialog([named.id])(e) || endOf(CLAUDE_PROVIDER)(e), from);
	expect(method.type === "auth_login_end" ? `ended: ${String(method.error)}` : method.method).toBe("select");
	await answer(method.id, methodLabel);
	return [named.id, method.id];
}

/**
 * The sign-in address the login shows and its code question, for the output of each Claude Code version. A step that does not
 * come is recorded as its wait error, and every login is cancelled before the next one, so one version's result cannot leak
 * into the next login or test.
 */
async function claudeSignInSteps(methodLabel: string): Promise<{ version: string; address: unknown; question: unknown }[]> {
	const steps: { version: string; address: unknown; question: unknown }[] = [];
	const shown = (step: Promise<OmoEvent>, show: (e: OmoEvent) => unknown) => step.then(
		(e) => e.type === "auth_login_end" ? `ended: ${String(e.error)}` : show(e), (error: Error) => error.message);
	for (const version of CLI_VERSIONS) {
		cli.play(CLI_OUTPUTS[version], "code");
		const from = events.length;
		const seen = await claudeRelogin(`${methodLabel} ${version}`, methodLabel, from);
		const address = await shown(next(`${methodLabel} ${version} address`, (e) => urlOf(CLAUDE_PROVIDER)(e) || endOf(CLAUDE_PROVIDER)(e), from), (e) => e.url);
		const question = await shown(next(`${methodLabel} ${version} code question`, (e) => dialog(seen)(e) || endOf(CLAUDE_PROVIDER)(e), from),
			(e) => [e.method, e.placeholder]);
		steps.push({ version, address, question });
		if (!events.slice(from).some(endOf(CLAUDE_PROVIDER))) {
			expect(await cancel(CLAUDE_PROVIDER)).toMatchObject({ success: false, error: "Login cancelled" });
		}
	}
	return steps;
}

test("617: re-login of a Claude CLI account asks its name, then its sign-in method, and a cancel keeps the account as it was", async () => {
	const before = await rows(CLAUDE_PROVIDER);
	expect(before.map((row) => [row.name, row.store, row.signIn])).toEqual([["default", "claude-cli", "needs_sign_in"]]);
	const from = events.length;
	await gw.command("login_start", { sessionId: accounts, provider: CLAUDE_PROVIDER, slotId: "default" });
	const named = await first("claude re-login first frame", CLAUDE_PROVIDER, from);
	expect(named.type === "auth_login_end" ? `ended: ${String(named.error)}` : named.method).toBe("input");
	expect(String(named.title)).toStartWith(`${CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX}default;`);
	await answer(named.id, "default");
	const method = await next("claude method select", (e) => dialog([named.id])(e) || endOf(CLAUDE_PROVIDER)(e), from);
	expect(method.type === "auth_login_end" ? `ended: ${String(method.error)}` : method.method).toBe("select");
	expect(method.options).toEqual([CLAUDE_LOGIN_METHODS.browser.label, CLAUDE_LOGIN_METHODS.copyCode.label]);
	expect(await cancel(CLAUDE_PROVIDER)).toMatchObject({ success: false, error: "Login cancelled" });
	expect(await rows(CLAUDE_PROVIDER)).toEqual(before);
}, 60_000);

test("677: a copy-code re-login shows the address either Claude Code version prints and asks for the code", async () => {
	const runs = cli.calls().length;
	expect(await claudeSignInSteps(CLAUDE_LOGIN_METHODS.copyCode.label)).toEqual(CLI_VERSIONS.map((version) =>
		({ version, address: MANUAL_URL, question: ["input", MANUAL_URL] })));
	expect(cli.calls().slice(runs).filter((call) => call.startsWith("auth login"))).toEqual(CLI_VERSIONS.map(() => "auth login --claudeai"));
}, 90_000);

test("677, 620: a browser re-login shows the opened address and still asks for a fallback code with either Claude Code version", async () => {
	const runs = cli.calls().length;
	expect(await claudeSignInSteps(CLAUDE_LOGIN_METHODS.browser.label)).toEqual(CLI_VERSIONS.map((version) =>
		({ version, address: AUTOMATIC_URL, question: ["input", MANUAL_URL] })));
	expect(cli.calls().slice(runs).filter((call) => call.startsWith("auth login"))).toEqual(CLI_VERSIONS.map(() => "auth login --claudeai"));
}, 90_000);

test("617: re-login of a name with no stored account still ends with the engine's not-found error", async () => {
	const from = events.length;
	await gw.command("login_start", { sessionId: accounts, provider: CLAUDE_PROVIDER, slotId: "ghost" });
	expect(await first("claude ghost first frame", CLAUDE_PROVIDER, from)).toMatchObject({ type: "auth_login_end", success: false, error: "OAuth account not found: ghost" });
}, 60_000);

test("618: a new Continue with ChatGPT login reaches its sign-in address with this installation's stable device ID", async () => {
	const ids: string[] = [];
	for (const round of [1, 2]) {
		const from = events.length;
		await gw.command("login_start", { sessionId: accounts, provider: CHATGPT_PROVIDER });
		const route = await first(`chatgpt route ${round}`, CHATGPT_PROVIDER, from);
		expect(route.type === "auth_login_end" ? `ended: ${String(route.error)}` : route.options).toEqual([CHATGPT_ROUTES.siwc.label, CHATGPT_ROUTES.legacy.label]);
		await answer(route.id, CHATGPT_ROUTES.siwc.label);
		const url = await next(`chatgpt siwc url ${round}`, (e) => urlOf(CHATGPT_PROVIDER)(e) || endOf(CHATGPT_PROVIDER)(e), from);
		expect(url.type === "auth_login_end" ? `ended: ${String(url.error)}` : url.type).toBe("auth_login_url");
		ids.push(hostId(url.url));
		expect(await cancel(CHATGPT_PROVIDER)).toMatchObject({ success: false, error: "Login cancelled" });
	}
	expect(ids[1]).toBe(ids[0]!);
	expect((JSON.parse(readFileSync(join(h.agentDir, "settings.json"), "utf8")) as { deviceId?: string }).deviceId).toBe(ids[0]!);
}, 60_000);

test("618: re-login of a Continue with ChatGPT account reaches its sign-in address for that account's client", async () => {
	const from = events.length;
	await gw.command("login_start", { sessionId: accounts, provider: CHATGPT_PROVIDER, slotId: "siwc1" });
	const url = await first("chatgpt siwc re-login first frame", CHATGPT_PROVIDER, from);
	expect(url.type === "auth_login_end" ? `ended: ${String(url.error)}` : url.type).toBe("auth_login_url");
	const address = new URL(String(url.url));
	expect(address.searchParams.get("client_id")).toBe("fake-client-1");
	expect(hostId(url.url)).toBe((JSON.parse(readFileSync(join(h.agentDir, "settings.json"), "utf8")) as { deviceId: string }).deviceId);
	expect(await cancel(CHATGPT_PROVIDER)).toMatchObject({ success: false, error: "Login cancelled" });
}, 60_000);

test("618: a cancelled re-login of a legacy ChatGPT account ends as cancelled, not with the abort error", async () => {
	const from = events.length;
	await gw.command("login_start", { sessionId: accounts, provider: CHATGPT_PROVIDER, slotId: "legacy1" });
	const method = await first("chatgpt legacy re-login first frame", CHATGPT_PROVIDER, from);
	expect(method.type === "auth_login_end" ? `ended: ${String(method.error)}` : method.method).toBe("select");
	await answer(method.id, CHATGPT_LOGIN_METHODS.browser.label);
	expect(await next("chatgpt legacy url", (e) => urlOf(CHATGPT_PROVIDER)(e) || endOf(CHATGPT_PROVIDER)(e), from)).toMatchObject({ type: "auth_login_url" });
	expect(await cancel(CHATGPT_PROVIDER)).toMatchObject({ success: false, error: "Login cancelled" });
}, 60_000);
