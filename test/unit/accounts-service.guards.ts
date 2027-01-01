// Web onboarding todo 2: the accounts service (src/accounts/service.ts) against a scripted engine RPC. Guard names start with
// the mutation region they watch, so test/mutation/accounts-service.test.ts runs one group per region.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLAUDE_LOGIN_METHODS } from "../../src/accounts/engine-methods.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

interface Modules {
	readonly service: typeof import("../../src/accounts/service.ts");
	readonly types: typeof import("../../src/accounts/types.ts");
}

export async function load(src: string): Promise<Modules> {
	return { service: await import(join(src, "accounts/service.ts")), types: await import(join(src, "accounts/types.ts")) };
}

const SERVICE = "src/accounts/service.ts";
const region = (anchor: string): MutationRegion => ({ file: SERVICE, anchor });
export const MUTATION_REGIONS: Readonly<Record<string, readonly MutationRegion[]>> = {
	start: [region("async startLogin("), region("function sameOwner(")],
	answer: [region("async answer("), region("function claudeMethod("), region("private snapshot("), region("markOpened(owner: LoginOwner)"), region("markSeen(owner: LoginOwner)")],
	cancel: [region("async cancelLogin("), region("private async cancelRunning(")],
	dispatch: [region("onEvent(event: AccountsEvent): boolean {")],
	login: [region("private loginEvent("), region("function httpsUrl(")],
	finish: [region("private finish(")],
	deadline: [region("private expire(")],
	quiesce: [region("async quiesce(")],
	restart: [region("onStatus(status: string): void {"), region("private async reconcile(")],
	session: [region("private async session("), region("private async use<")],
	attach: [region("private async open("), region("private async close("), region("private async attachments(")],
	attention: [region("export function needsAttention("), region("function accountNeedsUser("), region("function accountServes(")],
	status: [region("async status("), region("async statusIfOpen(")],
	keys: [region("async setApiKey("), region("private async change<")],
	view: [region("export function accountView("), region("function accountCanRemove("), region("async providers(")],
	test: [region("function accountCanTest("), region("async test(")],
	handoff: [region("private handOff("), region("private async completeLogin("), region("private async giveModels("), region("private async enginePick("),
		region("private loginHoldsSession("), region("private runDeferredPick("), region("private async release(")],
	pick: [region("private async offers("), region("function modelOf("), region("function parseModel(")],
	resume: [region("async resume(")],
	holds: [region("export async function accountsBusy("), region("private async refuseBusy(")],
};

const DIR = join(tmpdir(), "zgw-accounts-guards", "run", "accounts");
const MAC = { surface: "mac", deviceId: null } as const;
const PHONE = { surface: "device", deviceId: "dev-1" } as const;
const PHONE2 = { surface: "device", deviceId: "dev-2" } as const;
const SECRET_KEY = "zgw-test-secret-7f3a91";
const SECRET_CODE = "zgw-test-code-55aa";
const NAME_PROMPT = "Name for this account (existing: default; press Enter to add account-2, or type an existing name to refresh it)";

type Call = { type: string; params: Record<string, unknown> };
type Reply = (params: Record<string, unknown>) => unknown;

interface Rig {
	readonly svc: InstanceType<Modules["service"]["AccountsService"]>;
	readonly calls: Call[];
	readonly logs: string[];
	readonly settings: Map<string, string>;
	readonly timers: { ms: number; run: () => void; cancelled: boolean }[];
	readonly replies: Map<string, Reply>;
	changes: number;
	accountsChanged: number;
	/** Every status the service read, as its onStatus listener got it (follow-up 20). */
	readonly statuses: unknown[];
	busy: string | null;
	/** Stands in for `busy` when a guard needs the gateway's own rule (accountsBusy). */
	hold?: () => Promise<string | null>;
	/** How often the service asked for the busy reason. */
	asked: number;
	saved: string | null;
	types(): string[];
	emit(type: string, fields?: Record<string, unknown>): boolean;
	sessionId(): string;
}

const ROWS = [
	{ id: "zgw-fake-key", name: "Fake Key", authType: "api_key", status: { configured: false }, origin: { kind: "extension", extensionPath: "/zgw-test/ext.ts" } },
	{ id: "chatgpt-subscription", name: "ChatGPT", authType: "oauth", status: { configured: false }, origin: { kind: "builtin" } },
	{ id: "zgw-fake-oauth", name: "Fake OAuth", authType: "oauth", status: { configured: false } },
	{ id: "anthropic-subscription", name: "Claude", authType: "oauth", status: { configured: false } },
];

function rig(m: Modules, options: { settings?: Map<string, string> } = {}): Rig {
	const calls: Call[] = [];
	const replies = new Map<string, Reply>();
	let opened = 0;
	let current = "";
	replies.set("open_session", () => ({ sessionId: (current = `acc-${++opened}`) }));
	replies.set("get_auth_providers", () => ({ providers: ROWS }));
	replies.set("get_provider_accounts", () => ({ accounts: [] }));
	replies.set("verify_api_key", () => ({ ok: true }));
	replies.set("list_sessions", () => ({ sessions: [] }));
	const r: Rig = {
		calls, replies, logs: [], settings: options.settings ?? new Map(), timers: [], changes: 0, accountsChanged: 0, statuses: [], busy: null, asked: 0, saved: null,
		svc: undefined as never,
		types: () => calls.map((call) => call.type),
		emit: (type, fields = {}) => r.svc.onEvent({ type, sessionId: current, ...fields }),
		sessionId: () => current,
	};
	const rpc = {
		async command<T>(type: string, params: Record<string, unknown> = {}): Promise<T> {
			// Bug 990: a deferred model handoff that asks for itself again would fill this list without end.
			ok(calls.length < 2_000, "the service called the engine without end");
			calls.push({ type, params });
			const reply = replies.get(type);
			return (reply ? await reply(params) : undefined) as T;
		},
	};
	(r as { svc: Rig["svc"] }).svc = new m.service.AccountsService({
		rpc, dir: DIR,
		settings: { get: (key) => r.settings.get(key) ?? null, set: (key, value) => { r.settings.set(key, value); }, delete: (key) => { r.settings.delete(key); } },
		busy: async () => { r.asked += 1; return r.hold === undefined ? r.busy : r.hold(); },
		log: (line) => { r.logs.push(line); },
		sanitize: (text) => text.replaceAll(SECRET_KEY, "[redacted]"),
		schedule: (ms, run) => {
			const timer = { ms, run, cancelled: false };
			r.timers.push(timer);
			return () => { timer.cancelled = true; };
		},
		onChange: () => { r.changes += 1; },
		onAccountsChanged: () => { r.accountsChanged += 1; },
		onStatus: (status) => { r.statuses.push(status); },
		savedModel: () => r.saved,
	});
	return r;
}

/** A main session without a model; the login's session (acc-1) has no model, every later open carries the engine's pick. */
function deferredRig(m: Modules): Rig {
	const r = rig(m);
	let opened = 0;
	r.replies.set("open_session", () => ({ sessionId: `acc-${++opened}`, state: { model: opened === 1 ? undefined : { provider: "zgw-fake-oauth", id: "fake-auth-1" } } }));
	r.replies.set("list_sessions", () => ({ sessions: [{ sessionId: "m1", status: "open", context: { zgw_role: "main" } }] }));
	r.replies.set("get_state", () => ({}));
	return r;
}

/** The engine answers login_cancel the way connection-handler.js does: the aborted login then ends with success false. */
function engineCancels(r: Rig): void {
	r.replies.set("login_cancel", (params) => {
		queueMicrotask(() => r.emit("auth_login_end", { provider: params.provider, success: false, error: "Login cancelled" }));
		return undefined;
	});
}

async function code(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
	} catch (error) {
		return `${(error as { status?: number }).status}:${(error as Error).message}`;
	}
	return "resolved";
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const lastLog = (r: Rig) => JSON.parse((r.logs.at(-1) ?? "").replace(/^accounts_change /, "")) as Record<string, unknown>;
const params = (r: Rig, type: string) => r.calls.filter((call) => call.type === type).map((call) => call.params);

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "answer: the starter's press on the sign-in address stays in the view, only for a running login that has an address",
		async run(m) {
			const r = rig(m);
			strictEqual(r.svc.markOpened(MAC), null);
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			// Before the address there is nothing the starter could have opened.
			deepStrictEqual(r.svc.markOpened(MAC), { provider: "zgw-fake-oauth", phase: "starting" });
			r.emit("auth_login_url", { provider: "zgw-fake-oauth", url: "https://example.com/a" });
			const waiting = { provider: "zgw-fake-oauth", phase: "url", url: "https://example.com/a" };
			// Another surface neither marks the login nor sees it.
			strictEqual(r.svc.markOpened(PHONE), null);
			deepStrictEqual(r.svc.view(MAC), waiting);
			const sent = r.calls.length;
			deepStrictEqual(r.svc.markOpened(MAC), { ...waiting, opened: true });
			// The mark stays while the login goes on, a second press changes nothing, and the engine hears of neither.
			r.emit("extension_ui_request", { id: "d1", method: "input", title: "Paste the code" });
			deepStrictEqual([r.svc.view(MAC)?.phase, r.svc.view(MAC)?.opened, r.svc.markOpened(MAC)?.opened, r.calls.length], ["prompt", true, true, sent]);
			// The next login is a new one: its address has not been opened.
			r.emit("auth_login_end", { provider: "zgw-fake-oauth", success: false, error: "Login cancelled" });
			await settle();
			deepStrictEqual(await r.svc.startLogin("zgw-fake-oauth", MAC), { provider: "zgw-fake-oauth", phase: "starting" });
		},
	},
	{
		name: "answer: the end of a login is marked seen by its starter alone and only once it has ended; a read marks nothing",
		async run(m) {
			const r = rig(m);
			strictEqual(r.svc.markSeen(MAC), null);
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			// A running login has no end that a page could have shown.
			deepStrictEqual(r.svc.markSeen(MAC), { provider: "zgw-fake-oauth", phase: "starting" });
			r.emit("auth_login_end", { provider: "zgw-fake-oauth", success: false, error: "Login cancelled" });
			await settle();
			const ended = { provider: "zgw-fake-oauth", phase: "failed", error: "cancelled" };
			// Every page reads the view; reading it twice leaves the end untold.
			deepStrictEqual([r.svc.view(MAC), r.svc.view(MAC)], [ended, ended]);
			strictEqual(r.svc.markSeen(PHONE), null);
			deepStrictEqual(r.svc.view(MAC), ended);
			const sent = r.calls.length;
			deepStrictEqual([r.svc.markSeen(MAC), r.svc.view(MAC), r.calls.length], [{ ...ended, seen: true }, { ...ended, seen: true }, sent]);
			// The next login starts untold again.
			deepStrictEqual(await r.svc.startLogin("zgw-fake-oauth", MAC), { provider: "zgw-fake-oauth", phase: "starting" });
		},
	},
	{
		name: "start: a login opens the accounts session without zgw_conv and only its starter sees the view",
		async run(m) {
			const r = rig(m);
			const view = await r.svc.startLogin("zgw-fake-oauth", MAC);
			deepStrictEqual(r.calls.slice(0, 2), [
				{ type: "open_session", params: { cwd: DIR, sessionPath: `${DIR}/session.jsonl` } },
				{ type: "login_start", params: { sessionId: "acc-1", provider: "zgw-fake-oauth" } },
			]);
			deepStrictEqual(view, { provider: "zgw-fake-oauth", phase: "starting" });
			deepStrictEqual(r.svc.view(MAC), view);
			strictEqual(r.svc.view(PHONE), null);
			deepStrictEqual(JSON.parse(r.settings.get("accounts.login") ?? "null"), { provider: "zgw-fake-oauth", surface: "mac", deviceId: null });
			ok(r.changes > 0);
		},
	},
	{
		name: "start: a re-login always passes slotId; a phone owner keeps its device id",
		async run(m) {
			const r = rig(m);
			await r.svc.startLogin("chatgpt-subscription", { ...PHONE, slotId: "default" });
			deepStrictEqual(params(r, "login_start"), [{ sessionId: "acc-1", provider: "chatgpt-subscription", slotId: "default" }]);
			// Improvement 913: the starter reads which account it signs in again, so the app can end that before it removes the account.
			deepStrictEqual(r.svc.view(PHONE), { provider: "chatgpt-subscription", phase: "starting", slotId: "default" });
			strictEqual(r.svc.view(PHONE2), null);
			strictEqual(r.svc.view(MAC), null);
			r.emit("extension_ui_request", { id: "n1", method: "input", title: NAME_PROMPT });
			await settle();
			deepStrictEqual(params(r, "extension_ui_response"), [{ uiRequestId: "n1", sessionId: "acc-1", value: "default" }]);
			const plain = rig(m);
			await plain.svc.startLogin("zgw-fake-oauth", MAC);
			deepStrictEqual(plain.svc.view(MAC), { provider: "zgw-fake-oauth", phase: "starting" });
			plain.emit("extension_ui_request", { id: "n2", method: "input", title: NAME_PROMPT });
			strictEqual(plain.svc.view(MAC)?.prompt?.dialogId, "n2");
		},
	},
	{
		name: "start: one more ChatGPT sign-in answers the engine's question with the newer way, and any other one with the older way",
		async run(m) {
			const [newer, older] = ["Continue with ChatGPT", "Legacy sign-in (existing users)"];
			for (const [options, way] of [[{ oneMore: true }, newer], [{ oneMore: false }, older], [{}, older]] as const) {
				const r = rig(m);
				await r.svc.startLogin("chatgpt-subscription", { ...MAC, slotId: "default", ...options });
				r.emit("extension_ui_request", { id: "d1", method: "select", title: "Select login method:", options: [newer, older] });
				await settle();
				deepStrictEqual(params(r, "extension_ui_response"), [{ uiRequestId: "d1", sessionId: "acc-1", value: way }], JSON.stringify(options));
			}
		},
	},
	{
		name: "start: a login the engine cannot start ends failed with the engine message kept, is logged and leaves no record",
		async run(m) {
			const r = rig(m);
			r.replies.set("login_start", () => { throw new Error(`login_start: no such provider ${SECRET_KEY}`); });
			let thrown: unknown;
			try { await r.svc.startLogin("zgw-none", MAC); } catch (error) { thrown = error; }
			deepStrictEqual([(thrown as { status: number }).status, (thrown as Error).message, (thrown as { detail?: string }).detail], [502, "engine_error", "login_start: no such provider [redacted]"]);
			deepStrictEqual(r.svc.view(MAC), { provider: "zgw-none", phase: "failed", error: "engine_error" });
			strictEqual(r.settings.has("accounts.login"), false);
			deepStrictEqual(lastLog(r), { surface: "mac", provider: "zgw-none", action: "login", outcome: "engine_error" });
			strictEqual(r.timers[0]?.cancelled, true);
			strictEqual((await r.svc.startLogin("zgw-fake-oauth", PHONE).catch(() => null)), null);
		},
	},
	{
		name: "start: another surface or another device gets 409 login_in_progress and nothing is sent",
		async run(m) {
			const r = rig(m);
			await r.svc.startLogin("zgw-fake-oauth", PHONE);
			const before = r.calls.length;
			strictEqual(await code(r.svc.startLogin("zgw-fake-key", MAC)), "409:login_in_progress");
			strictEqual(await code(r.svc.startLogin("zgw-fake-key", PHONE2)), "409:login_in_progress");
			strictEqual(r.calls.length, before);
			strictEqual(r.svc.view(PHONE)?.provider, "zgw-fake-oauth");
		},
	},
	{
		name: "start: the starter switching provider cancels the running login first, then starts the new one",
		async run(m) {
			const r = rig(m);
			engineCancels(r);
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			r.emit("auth_login_url", { provider: "zgw-fake-oauth", url: "https://example.com/a" });
			const view = await r.svc.startLogin("chatgpt-subscription", MAC);
			deepStrictEqual(r.types().filter((type) => type.startsWith("login_")), ["login_start", "login_cancel", "login_start"]);
			deepStrictEqual(params(r, "login_cancel"), [{ sessionId: "acc-1", provider: "zgw-fake-oauth" }]);
			deepStrictEqual(view, { provider: "chatgpt-subscription", phase: "starting" });
			strictEqual(r.types().filter((type) => type === "open_session").length, 1);
			strictEqual(r.logs.some((line) => line.includes('"outcome":"cancelled"') && line.includes('"provider":"zgw-fake-oauth"')), true);
		},
	},
	{
		name: "start: a finished login lets anyone start the next one; busy refuses every write with 409 accounts_busy",
		async run(m) {
			const r = rig(m);
			await r.svc.startLogin("zgw-fake-oauth", PHONE);
			r.emit("auth_login_end", { provider: "zgw-fake-oauth", success: true });
			await settle();
			strictEqual((await r.svc.startLogin("zgw-fake-key", MAC)).provider, "zgw-fake-key");
			r.emit("auth_login_end", { provider: "zgw-fake-key", success: true });
			await settle();
			r.busy = "maintenance";
			const before = r.calls.length;
			for (const write of [
				() => r.svc.startLogin("zgw-fake-oauth", MAC), () => r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY),
				() => r.svc.logout(MAC, "zgw-fake-key"), () => r.svc.pin(MAC, "zgw-fake-key", "default"), () => r.svc.remove(MAC, "zgw-fake-key", "default"),
				() => r.svc.reset(MAC, "zgw-fake-key", "default"), () => r.svc.order(MAC, "zgw-fake-key", ["default"]),
				() => r.svc.test(MAC, "anthropic-subscription", "default"), () => r.svc.answer(MAC, "d1", "x"),
			]) strictEqual(await code(write()), "409:accounts_busy");
			strictEqual(r.calls.length, before);
		},
	},
	{
		name: "answer: a select is answered with its option label; unknown options, stale dialogs and other owners are refused",
		async run(m) {
			const r = rig(m);
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			r.emit("extension_ui_request", { id: "d1", method: "select", title: "Pick", options: ["Browser login (default)", "Paste code login (headless)"] });
			r.busy = "update";
			strictEqual(await code(r.svc.answer(MAC, "d1", "Paste code login (headless)")), "409:accounts_busy");
			r.busy = null;
			strictEqual(await code(r.svc.answer(MAC, "d1", "manual")), "400:invalid_answer");
			strictEqual(await code(r.svc.answer(MAC, "d0", "Paste code login (headless)")), "409:prompt_gone");
			strictEqual(await code(r.svc.answer(PHONE, "d1", "Paste code login (headless)")), "409:prompt_gone");
			deepStrictEqual(params(r, "extension_ui_response"), []);
			const changes = r.changes;
			const view = await r.svc.answer(MAC, "d1", "Paste code login (headless)");
			strictEqual(r.changes, changes + 1);
			deepStrictEqual(params(r, "extension_ui_response"), [{ uiRequestId: "d1", sessionId: "acc-1", value: "Paste code login (headless)" }]);
			deepStrictEqual(view, { provider: "zgw-fake-oauth", phase: "starting" });
			strictEqual(await code(r.svc.answer(MAC, "d1", "Paste code login (headless)")), "409:prompt_gone");
		},
	},
	{
		name: "answer: an input takes any text, a cancel sends cancelled:true, and the phase returns to url when a URL was shown",
		async run(m) {
			const r = rig(m);
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			r.emit("auth_login_url", { provider: "zgw-fake-oauth", url: "https://example.com/x" });
			r.emit("extension_ui_request", { id: "d2", method: "input", title: "Paste" });
			strictEqual((await r.svc.answer(MAC, "d2", SECRET_CODE)).phase, "url");
			r.emit("extension_ui_request", { id: "d3", method: "input", title: "Paste" });
			await r.svc.answer(MAC, "d3", { cancelled: true });
			deepStrictEqual(params(r, "extension_ui_response"), [
				{ uiRequestId: "d2", sessionId: "acc-1", value: SECRET_CODE },
				{ uiRequestId: "d3", sessionId: "acc-1", cancelled: true },
			]);
			strictEqual(JSON.stringify(r.svc.view(MAC)).includes(SECRET_CODE), false);
			strictEqual(r.logs.join("\n").includes(SECRET_CODE), false);
		},
	},
	{
		name: "answer: the Claude method the select picked stays in the login view; another provider's label and a typed answer set none (bug 620)",
		async run(m) {
			const { browser, copyCode } = CLAUDE_LOGIN_METHODS;
			const claude = async (label: string) => {
				const r = rig(m);
				await r.svc.startLogin("anthropic-subscription", MAC);
				r.emit("extension_ui_request", { id: "d1", method: "select", title: "Select Anthropic login method:", options: [browser.label, copyCode.label] });
				return { r, view: await r.svc.answer(MAC, "d1", label) };
			};
			const picked = await claude(browser.label);
			deepStrictEqual(picked.view, { provider: "anthropic-subscription", phase: "starting", method: "browser" });
			// The engine still sends the address and opens its code prompt (oauth-login.js signInThroughCli); the method stays.
			picked.r.emit("auth_login_url", { provider: "anthropic-subscription", url: "https://example.com/authorize" });
			picked.r.emit("extension_ui_request", { id: "d2", method: "input", title: "Paste the code Anthropic shows after you sign in:" });
			deepStrictEqual([picked.r.svc.view(MAC)?.phase, picked.r.svc.view(MAC)?.method], ["prompt", "browser"]);
			// A typed answer that reads like the other label is a pasted code, not a method.
			deepStrictEqual(await picked.r.svc.answer(MAC, "d2", copyCode.label), { provider: "anthropic-subscription", phase: "url", url: "https://example.com/authorize", method: "browser" });
			deepStrictEqual((await claude(copyCode.label)).view, { provider: "anthropic-subscription", phase: "starting", method: "copy_code" });
			// The same label under another provider is no Claude method.
			const other = rig(m);
			await other.svc.startLogin("zgw-fake-oauth", MAC);
			other.emit("extension_ui_request", { id: "d1", method: "select", title: "Select login method:", options: [browser.label, "Device code login (headless)"] });
			deepStrictEqual(await other.svc.answer(MAC, "d1", browser.label), { provider: "zgw-fake-oauth", phase: "starting" });
		},
	},
	{
		name: "cancel: the owner's cancel sends login_cancel for the running provider; others get 409; nothing to cancel is a no-op",
		async run(m) {
			const r = rig(m);
			engineCancels(r);
			await r.svc.cancelLogin(MAC);
			deepStrictEqual(r.calls, []);
			await r.svc.startLogin("zgw-fake-oauth", PHONE);
			strictEqual(await code(r.svc.cancelLogin(MAC)), "409:login_in_progress");
			await r.svc.cancelLogin(PHONE);
			deepStrictEqual(params(r, "login_cancel"), [{ sessionId: "acc-1", provider: "zgw-fake-oauth" }]);
			await settle();
			deepStrictEqual(r.svc.view(PHONE), { provider: "zgw-fake-oauth", phase: "failed", error: "cancelled" });
			deepStrictEqual(lastLog(r), { surface: "device", device: "dev-1", provider: "zgw-fake-oauth", action: "login", outcome: "cancelled" });
			await r.svc.cancelLogin(PHONE);
			strictEqual(params(r, "login_cancel").length, 1);
		},
	},
	{
		name: "dispatch: frames of the accounts session are consumed, other sessions and account change events are left to others",
		async run(m) {
			const r = rig(m);
			strictEqual(r.svc.onEvent({ type: "extension_ui_request", sessionId: "main-1", id: "q", method: "input" }), false);
			const gate = Promise.withResolvers<void>();
			r.replies.set("get_provider_accounts", async () => { await gate.promise; return { accounts: [] }; });
			const reading = r.svc.accounts("zgw-fake-oauth");
			await settle();
			strictEqual(r.emit("extension_ui_request", { id: "late", method: "select", title: "Pick", options: ["A"] }), true);
			strictEqual(r.emit("auth_login_end", { provider: "zgw-fake-oauth", success: true }), true);
			strictEqual(r.svc.view(MAC), null);
			gate.resolve();
			await reading;
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			strictEqual(r.svc.onEvent({ type: "extension_ui_request", sessionId: "main-1", id: "q", method: "input", title: "x" }), false);
			strictEqual(r.emit("extension_ui_request", { id: "n1", method: "notify", message: "hi" }), true);
			strictEqual(r.svc.view(MAC)?.phase, "starting");
			const listed = params(r, "list_sessions").length;
			strictEqual(r.emit("auth_accounts_changed", { provider: "zgw-fake-oauth" }), false);
			await settle();
			strictEqual(params(r, "list_sessions").length, listed + 1);
			strictEqual(r.svc.onEvent({ type: "auth_accounts_changed", provider: "zgw-fake-oauth" }), false);
			strictEqual(r.emit("auth_login_end", { provider: "chatgpt-subscription", success: true }), true);
			strictEqual(r.svc.view(MAC)?.phase, "starting");
			strictEqual(r.svc.onEvent({ type: "auth_login_end", sessionId: "main-1", provider: "zgw-fake-oauth", success: true }), false);
			strictEqual(r.svc.view(MAC)?.phase, "starting");
			strictEqual(r.emit("extension_ui_request", { id: "d1", method: "select", title: "Pick", options: ["A"] }), true);
			strictEqual(r.svc.view(MAC)?.prompt?.dialogId, "d1");
			strictEqual(r.emit("auth_login_url", { provider: "zgw-fake-oauth", url: "https://example.com/d" }), true);
			strictEqual(r.svc.view(MAC)?.url, "https://example.com/d");
		},
	},
	{
		name: "login: url, progress, a select and a secret input reach the view in order; success ends done and closes the session",
		async run(m) {
			const r = rig(m);
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			let changes = r.changes;
			r.emit("auth_login_url", { provider: "zgw-fake-oauth", url: "https://example.com/fake-login?state=1" });
			deepStrictEqual(r.svc.view(MAC), { provider: "zgw-fake-oauth", phase: "url", url: "https://example.com/fake-login?state=1" });
			strictEqual(r.changes, changes + 1);
			changes = r.changes;
			r.emit("auth_login_progress", { provider: "zgw-fake-oauth", text: `Waiting ${SECRET_KEY}` });
			strictEqual(r.changes, changes + 1);
			r.emit("auth_login_progress", { provider: "zgw-fake-oauth", text: 5 });
			strictEqual(r.svc.view(MAC)?.progress, "Waiting [redacted]");
			strictEqual(r.svc.view(MAC)?.progress, "Waiting [redacted]");
			r.emit("extension_ui_request", { id: "d1", method: "select", title: "Pick", options: ["A", "B"] });
			deepStrictEqual(r.svc.view(MAC)?.prompt, { dialogId: "d1", method: "select", title: "Pick", options: ["A", "B"], secret: false });
			strictEqual(r.svc.view(MAC)?.phase, "prompt");
			await r.svc.answer(MAC, "d1", "B");
			r.emit("extension_ui_request", { id: "d2", method: "input", title: "Paste the code", placeholder: "code" });
			deepStrictEqual(r.svc.view(MAC)?.prompt, { dialogId: "d2", method: "input", title: "Paste the code", placeholder: "code", secret: true });
			r.emit("extension_ui_request", { id: "d3", method: "editor", title: "Paste more" });
			strictEqual(r.svc.view(MAC)?.prompt?.secret, true);
			r.emit("auth_login_end", { provider: "zgw-fake-oauth", success: true, email: "person@example.com", orgName: "Example Org" });
			await settle();
			deepStrictEqual(r.svc.view(MAC), { provider: "zgw-fake-oauth", phase: "done", url: "https://example.com/fake-login?state=1", progress: "Waiting [redacted]" });
			deepStrictEqual(lastLog(r), { surface: "mac", provider: "zgw-fake-oauth", action: "login", outcome: "done" });
			deepStrictEqual(r.types().slice(-2), ["list_sessions", "close_session"]);
			deepStrictEqual(params(r, "close_session"), [{ sessionId: "acc-1" }]);
			strictEqual(r.settings.has("accounts.login"), false);
			strictEqual(JSON.stringify([r.svc.view(MAC), r.logs]).includes("example.com\"") || JSON.stringify(r.logs).includes("person@"), false);
		},
	},
	{
		name: "login: a non-https or unreadable URL fails with unsafe_url, is never shown and the login is cancelled",
		async run(m) {
			for (const [error, expected] of [["Login cancelled", { error: "cancelled" }], ["Nope", { error: "login_failed", message: "Nope" }], [undefined, { error: "login_failed" }]] as const) {
				const end = rig(m);
				await end.svc.startLogin("zgw-fake-oauth", MAC);
				end.emit("auth_login_end", { provider: "zgw-fake-oauth", success: false, ...(error === undefined ? {} : { error }) });
				deepStrictEqual(end.svc.view(MAC), { provider: "zgw-fake-oauth", phase: "failed", ...expected });
			}
			for (const url of ["http://example.com/login", "javascript:alert(1)", "not a url", 7]) {
				const r = rig(m);
				await r.svc.startLogin("zgw-fake-oauth", MAC);
				r.emit("auth_login_url", { provider: "zgw-fake-oauth", url });
				await settle();
				deepStrictEqual(r.svc.view(MAC), { provider: "zgw-fake-oauth", phase: "failed", error: "unsafe_url" });
				deepStrictEqual(params(r, "login_cancel"), [{ sessionId: "acc-1", provider: "zgw-fake-oauth" }]);
				deepStrictEqual(lastLog(r), { surface: "mac", provider: "zgw-fake-oauth", action: "login", outcome: "unsafe_url" });
			}
		},
	},
	{
		name: "login: Claude-shaped name prompt of a slot re-login is answered with the account name; a new login shows it",
		async run(m) {
			const r = rig(m);
			await r.svc.startLogin("anthropic-subscription", { ...MAC, slotId: "work-1" });
			r.emit("extension_ui_request", { id: "n1", method: "input", title: NAME_PROMPT, placeholder: "account-2" });
			await settle();
			deepStrictEqual(params(r, "extension_ui_response"), [{ uiRequestId: "n1", sessionId: "acc-1", value: "work-1" }]);
			strictEqual(r.svc.view(MAC)?.prompt, undefined);
			strictEqual(r.svc.view(MAC)?.phase, "starting");
			r.emit("extension_ui_request", { id: "n2", method: "input", title: `x ${NAME_PROMPT}` });
			strictEqual(r.svc.view(MAC)?.prompt?.dialogId, "n2");
			const fresh = rig(m);
			await fresh.svc.startLogin("anthropic-subscription", MAC);
			fresh.emit("extension_ui_request", { id: "n3", method: "input", title: NAME_PROMPT });
			deepStrictEqual(fresh.svc.view(MAC)?.prompt, { dialogId: "n3", method: "input", title: NAME_PROMPT, secret: true });
			deepStrictEqual(params(fresh, "extension_ui_response"), []);
			const select = rig(m);
			await select.svc.startLogin("anthropic-subscription", { ...MAC, slotId: "work-1" });
			select.emit("extension_ui_request", { id: "s1", method: "select", title: NAME_PROMPT, options: ["a"] });
			strictEqual(select.svc.view(MAC)?.prompt?.dialogId, "s1");
		},
	},
	{
		name: "finish: an engine failure ends failed with a sanitized message; a cancel ends cancelled; later frames change nothing",
		async run(m) {
			const r = rig(m);
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			r.emit("extension_ui_request", { id: "d1", method: "input", title: "Paste" });
			const changes = r.changes;
			r.emit("auth_login_end", { provider: "zgw-fake-oauth", success: false, error: `Rejected ${SECRET_KEY}` });
			strictEqual(r.changes, changes + 1);
			strictEqual(r.settings.has("accounts.login"), false);
			await settle();
			deepStrictEqual(r.svc.view(MAC), { provider: "zgw-fake-oauth", phase: "failed", error: "login_failed", message: "Rejected [redacted]" });
			deepStrictEqual(lastLog(r), { surface: "mac", provider: "zgw-fake-oauth", action: "login", outcome: "login_failed" });
			r.emit("auth_login_url", { provider: "zgw-fake-oauth", url: "https://example.com/late" });
			r.emit("auth_login_end", { provider: "zgw-fake-oauth", success: true });
			strictEqual(r.svc.view(MAC)?.phase, "failed");
			strictEqual(r.logs.length, 1);
			const c = rig(m);
			await c.svc.startLogin("zgw-fake-oauth", MAC);
			c.emit("auth_login_end", { provider: "zgw-fake-oauth", success: false, error: "Login cancelled" });
			await settle();
			deepStrictEqual(c.svc.view(MAC), { provider: "zgw-fake-oauth", phase: "failed", error: "cancelled" });
			strictEqual(c.timers[0]?.cancelled, true);
		},
	},
	{
		name: "deadline: 15 minutes after the start the login fails with deadline and login_cancel is sent; a finished login ignores it",
		async run(m) {
			strictEqual(m.service.LOGIN_DEADLINE_MS, 15 * 60 * 1000);
			const r = rig(m);
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			deepStrictEqual(r.timers.map((timer) => timer.ms), [15 * 60 * 1000]);
			r.timers[0]?.run();
			await settle();
			deepStrictEqual(r.svc.view(MAC), { provider: "zgw-fake-oauth", phase: "failed", error: "deadline" });
			deepStrictEqual(params(r, "login_cancel"), [{ sessionId: "acc-1", provider: "zgw-fake-oauth" }]);
			deepStrictEqual(lastLog(r), { surface: "mac", provider: "zgw-fake-oauth", action: "login", outcome: "deadline" });
			const done = rig(m);
			await done.svc.startLogin("zgw-fake-oauth", MAC);
			done.emit("auth_login_end", { provider: "zgw-fake-oauth", success: true });
			await settle();
			done.timers[0]?.run();
			await settle();
			strictEqual(done.svc.view(MAC)?.phase, "done");
			deepStrictEqual(params(done, "login_cancel"), []);
		},
	},
	{
		name: "quiesce: maintenance cancels a running login, closes the session and marks it interrupted; idle quiesce sends nothing",
		async run(m) {
			const idle = rig(m);
			await idle.svc.quiesce("maintenance");
			deepStrictEqual(idle.calls, []);
			const r = rig(m);
			await r.svc.startLogin("zgw-fake-oauth", PHONE);
			r.emit("extension_ui_request", { id: "d1", method: "input", title: "Paste" });
			await r.svc.quiesce("update");
			deepStrictEqual(r.types().slice(-2), ["login_cancel", "close_session"]);
			deepStrictEqual(params(r, "login_cancel"), [{ sessionId: "acc-1", provider: "zgw-fake-oauth" }]);
			deepStrictEqual(r.svc.view(PHONE), { provider: "zgw-fake-oauth", phase: "interrupted", error: "update" });
			strictEqual(r.settings.has("accounts.login"), false);
			deepStrictEqual(lastLog(r), { surface: "device", device: "dev-1", provider: "zgw-fake-oauth", action: "login", outcome: "interrupted" });
			strictEqual(r.emit("auth_login_end", { provider: "zgw-fake-oauth", success: false }), false);
			strictEqual(r.timers[0]?.cancelled, true);
			await r.svc.status();
			strictEqual(r.types().at(-1), "close_session");
			strictEqual(r.types().filter((type) => type === "open_session").length, 2);
		},
	},
	{
		name: "restart: a disconnect mid-login interrupts it and keeps the record; ready reopens the same path, cancels and reconciles",
		async run(m) {
			const r = rig(m);
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			r.svc.onStatus("disconnected");
			deepStrictEqual(r.svc.view(MAC), { provider: "zgw-fake-oauth", phase: "interrupted", error: "engine_disconnected" });
			ok(r.settings.has("accounts.login"));
			const before = r.calls.length;
			r.svc.onStatus("connecting");
			strictEqual(r.calls.length, before);
			r.svc.onStatus("ready");
			await settle();
			await settle();
			deepStrictEqual(r.types().slice(before), ["open_session", "login_cancel", "get_auth_providers", "close_session"]);
			deepStrictEqual(r.calls[before]?.params, { cwd: DIR, sessionPath: `${DIR}/session.jsonl` });
			deepStrictEqual(params(r, "login_cancel"), [{ sessionId: "acc-2", provider: "zgw-fake-oauth" }]);
			strictEqual(r.settings.has("accounts.login"), false);
			strictEqual((await r.svc.startLogin("zgw-fake-key", PHONE)).phase, "starting");
		},
	},
	{
		name: "restart: a new gateway finds the saved login, shows interrupted only to its starter, and a ready without a record does nothing",
		async run(m) {
			const settings = new Map([["accounts.login", JSON.stringify({ provider: "zgw-fake-oauth", surface: "device", deviceId: "dev-1" })]]);
			const r = rig(m, { settings });
			r.svc.onStatus("ready");
			await settle();
			await settle();
			deepStrictEqual(r.svc.view(PHONE), { provider: "zgw-fake-oauth", phase: "interrupted", error: "gateway_restarted" });
			strictEqual(r.svc.view(MAC), null);
			strictEqual(r.svc.view(PHONE2), null);
			deepStrictEqual(r.types(), ["open_session", "login_cancel", "get_auth_providers", "close_session"]);
			deepStrictEqual(lastLog(r), { surface: "device", device: "dev-1", provider: "zgw-fake-oauth", action: "login", outcome: "interrupted" });
			const seen = r.changes;
			const again = rig(m, { settings: new Map(r.settings) });
			again.settings.set("accounts.login", JSON.stringify({ provider: "zgw-fake-oauth", surface: "mac", deviceId: null }));
			const login = await again.svc.startLogin("zgw-fake-key", PHONE);
			strictEqual(login.phase, "starting");
			again.svc.onStatus("disconnected");
			const changesBefore = again.changes;
			again.svc.onStatus("ready");
			await settle();
			await settle();
			ok(again.changes > changesBefore);
			ok(seen > 0);
			const empty = rig(m);
			empty.svc.onStatus("ready");
			await settle();
			deepStrictEqual(empty.calls, []);
			const failing = rig(m, { settings: new Map([["accounts.login", JSON.stringify({ provider: "zgw-fake-oauth", surface: "mac", deviceId: null })]]) });
			failing.replies.set("open_session", () => { throw new Error("open_session: maintenance_held"); });
			failing.svc.onStatus("ready");
			await settle();
			await settle();
			ok(failing.settings.has("accounts.login"));
			strictEqual(failing.logs.at(-1), "accounts reconcile failed: open_session: maintenance_held");
			ok(failing.changes > 0);
			const broken = rig(m, { settings: new Map([["accounts.login", "{"]]) });
			broken.svc.onStatus("ready");
			await settle();
			await settle();
			deepStrictEqual(broken.calls, []);
			strictEqual(broken.settings.has("accounts.login"), false);
		},
	},
	{
		name: "session: reads open the session lazily, share it while in flight, and close it when nothing runs",
		async run(m) {
			const r = rig(m);
			const gate = Promise.withResolvers<void>();
			r.replies.set("get_provider_accounts", async () => { await gate.promise; return { accounts: [] }; });
			const one = r.svc.accounts("zgw-fake-oauth");
			const two = r.svc.accounts("zgw-fake-key");
			await settle();
			deepStrictEqual(r.types(), ["open_session", "get_provider_accounts", "get_provider_accounts"]);
			gate.resolve();
			await Promise.all([one, two]);
			deepStrictEqual(r.types(), ["open_session", "get_provider_accounts", "get_provider_accounts", "close_session"]);
			r.replies.set("get_provider_accounts", () => { throw new Error("get_provider_accounts: boom"); });
			let thrown: unknown;
			try { await r.svc.accounts("zgw-fake-oauth"); } catch (error) { thrown = error; }
			deepStrictEqual([(thrown as { status: number }).status, (thrown as { detail?: string }).detail], [502, "get_provider_accounts: boom"]);
			strictEqual(r.types().at(-1), "close_session");
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			await r.svc.providers();
			strictEqual(r.types().at(-1), "get_auth_providers");
			strictEqual(r.types().filter((type) => type === "open_session").length, 3);
			r.replies.set("close_session", () => { throw new Error("close_session: gone"); });
			r.emit("auth_login_end", { provider: "zgw-fake-oauth", success: true });
			await settle();
			strictEqual(r.types().at(-1), "close_session");
			strictEqual(r.logs.some((line) => line.startsWith("accounts session close failed")), true);
			const failedOpen = rig(m);
			failedOpen.replies.set("open_session", () => { throw new Error("open_session: maintenance_held"); });
			strictEqual(await code(failedOpen.svc.startLogin("zgw-fake-oauth", MAC)), "502:engine_error");
			deepStrictEqual(failedOpen.svc.view(MAC), { provider: "zgw-fake-oauth", phase: "failed", error: "engine_error" });
			strictEqual((await failedOpen.svc.startLogin("zgw-fake-oauth", PHONE).catch(() => null)), null);
			strictEqual(failedOpen.svc.view(PHONE)?.phase, "failed");
		},
	},
	{
		name: "attach: a session joined after a gateway restart is closed once per attachment; an open waits for a running close",
		async run(m) {
			const r = rig(m);
			r.replies.set("open_session", () => ({ sessionId: "acc-old", attached: true }));
			r.replies.set("list_sessions", () => ({ sessions: [{ sessionId: "other", attachments: 5 }, { sessionId: "acc-old", attachments: 2 }] }));
			await r.svc.providers();
			deepStrictEqual(r.calls.map((call) => [call.type, call.params]), [
				["open_session", { cwd: DIR, sessionPath: `${DIR}/session.jsonl` }],
				["list_sessions", { include_workers: true }],
				["get_auth_providers", { sessionId: "acc-old" }],
				["close_session", { sessionId: "acc-old" }],
				["close_session", { sessionId: "acc-old" }],
			]);
			strictEqual(r.svc.sessionOpen, false);
			r.replies.set("list_sessions", () => ({ sessions: [] }));
			const before = r.calls.length;
			await r.svc.providers();
			deepStrictEqual(r.types().slice(before), ["open_session", "list_sessions", "get_auth_providers", "close_session"]);
			for (const sessions of [[{ sessionId: "acc-old", attachments: 0 }], [{ sessionId: "acc-old" }], undefined]) {
				const odd = rig(m);
				odd.replies.set("open_session", () => ({ sessionId: "acc-old", attached: true }));
				odd.replies.set("list_sessions", () => (sessions === undefined ? {} : { sessions }));
				await odd.svc.providers();
				strictEqual(odd.types().filter((type) => type === "close_session").length, 1);
			}
			const failingClose = rig(m);
			failingClose.replies.set("close_session", () => { throw new Error("close_session: gone"); });
			await failingClose.svc.providers();
			deepStrictEqual(failingClose.logs, ["accounts session close failed: close_session: gone"]);
			const fresh = rig(m);
			const changesBefore = fresh.changes;
			await fresh.svc.providers();
			strictEqual(fresh.changes, changesBefore + 1);
			deepStrictEqual(fresh.types(), ["open_session", "get_auth_providers", "close_session"]);
			const gate = Promise.withResolvers<void>();
			fresh.replies.set("close_session", async () => { await gate.promise; });
			await fresh.svc.startLogin("zgw-fake-oauth", MAC);
			fresh.emit("auth_login_end", { provider: "zgw-fake-oauth", success: true });
			await settle();
			strictEqual(fresh.svc.sessionOpen, true);
			let quiesced = false;
			const quiescing = fresh.svc.quiesce("maintenance").then(() => { quiesced = true; });
			const reading = fresh.svc.providers();
			await settle();
			strictEqual(fresh.types().at(-1), "close_session");
			strictEqual(quiesced, false);
			gate.resolve();
			await Promise.all([reading, quiescing]);
			strictEqual(fresh.svc.sessionOpen, false);
			deepStrictEqual(fresh.types().slice(-4), ["close_session", "open_session", "get_auth_providers", "close_session"]);
		},
	},
	{
		name: "attach: a quiesce while the session is still opening closes it once open; while busy no read opens it (follow-up 20)",
		async run(m) {
			const r = rig(m);
			const gate = Promise.withResolvers<void>();
			r.replies.set("open_session", async () => { await gate.promise; return { sessionId: "acc-1" }; });
			const reading = r.svc.status().catch((error: unknown) => error);
			await settle();
			deepStrictEqual(r.types(), ["open_session"]);
			r.busy = "maintenance";
			let quiesced = false;
			const quiescing = r.svc.quiesce("maintenance").then(() => { quiesced = true; });
			await settle();
			strictEqual(quiesced, false);
			gate.resolve();
			await quiescing;
			strictEqual(r.svc.sessionOpen, false);
			deepStrictEqual(params(r, "close_session"), [{ sessionId: "acc-1" }]);
			await reading;
			deepStrictEqual(params(r, "close_session"), [{ sessionId: "acc-1" }]);
			const before = r.calls.length;
			strictEqual(await code(r.svc.status()), "409:accounts_busy");
			strictEqual(await code(r.svc.providers()), "409:accounts_busy");
			deepStrictEqual(r.types().slice(before), []);
			strictEqual(r.svc.sessionOpen, false);
			r.busy = null;
			await r.svc.status();
			deepStrictEqual(r.types().slice(before), ["open_session", "get_auth_providers", "close_session"]);
		},
	},
	{
		name: "attention: needs_sign_in, signedOut, auth_error and disabled need the user; rate limits and pauses do not",
		run(m) {
			const need = m.service.needsAttention;
			strictEqual(need([]), false);
			strictEqual(need([{ name: "a", signIn: "signed_in" }]), false);
			strictEqual(need([{ name: "a", signIn: "needs_sign_in" }]), true);
			strictEqual(need([{ name: "a", signedOut: true }]), true);
			strictEqual(need([{ name: "a", signedOut: false }]), false);
			strictEqual(need([{ name: "a", blocked: true, blockedReason: "auth_error" }]), true);
			strictEqual(need([{ name: "a", blocked: true, blockedReason: "disabled" }]), true);
			strictEqual(need([{ name: "a", blocked: true, blockedReason: "rate_limit" }]), false);
			strictEqual(need([{ name: "a", blocked: false, blockedReason: "auth_error" }]), false);
			strictEqual(need([{ name: "a", blocked: true }]), false);
		},
	},
	{
		name: "attention: a provider needs the user only when no account can serve without them (bug 609)",
		run(m) {
			const need = m.service.needsAttention;
			const needing = [{ signIn: "needs_sign_in" }, { signedOut: true }, { blocked: true, blockedReason: "auth_error" }, { blocked: true, blockedReason: "disabled" }];
			const usable = [{}, { signIn: "signed_in", signedOut: false, blocked: false }, { blocked: false, blockedReason: "auth_error" }];
			for (const bad of needing) {
				for (const good of usable) {
					const label = `${JSON.stringify(bad)} beside ${JSON.stringify(good)}`;
					strictEqual(need([{ name: "a", ...bad }, { name: "b", ...good }]), false, label);
					strictEqual(need([{ name: "b", ...good }, { name: "a", ...bad }]), false, label);
				}
				// No other account can serve now: blocked for any reason, signed out, or of the provider's other credential kind.
				for (const other of [...needing, { blocked: true, blockedReason: "rate_limit" }, { blocked: true }, { unused: true }]) {
					strictEqual(need([{ name: "a", ...bad }, { name: "b", ...other }]), true, `${JSON.stringify(bad)} beside ${JSON.stringify(other)}`);
				}
			}
			// Nobody to sign in again: limits and other-kind accounts lift without the user.
			strictEqual(need([{ name: "a", blocked: true, blockedReason: "rate_limit" }, { name: "b", unused: true }]), false);
		},
	},
	{
		name: "status: a Claude account blocked beside a usable one keeps Claude ok and ready; every account blocked needs the user (bug 609)",
		async run(m) {
			const r = rig(m);
			r.replies.set("get_auth_providers", () => ({ providers: [{ id: "anthropic-subscription", name: "Claude", authType: "oauth", status: { configured: true } }] }));
			// The incident shape: a Claude CLI login the engine rejected sits out its 15-minute re-probe (auth-reprobe.js) beside a healthy one.
			const blocked = { store: "claude-cli", signIn: "signed_in", blocked: true, blockedReason: "auth_error", blockedUntil: 4102444800000 };
			let accounts: unknown[] = [{ name: "a", ...blocked }, { name: "b", store: "claude-cli", signIn: "signed_in", blocked: false }];
			r.replies.set("get_provider_accounts", () => ({ accounts }));
			const usable = { ready: true, unsupported: false, providers: [{ id: "anthropic-subscription", name: "Claude", state: "ok" }] };
			deepStrictEqual(await r.svc.status(), usable);
			deepStrictEqual(r.statuses.at(-1), usable, "the health and notice listener gets the same status");
			// The blocked account still shows its block on its own row.
			deepStrictEqual((await r.svc.accounts("anthropic-subscription")).map((row) => [row.name, row.blocked, row.blockedReason]), [["a", true, "auth_error"], ["b", false, undefined]]);
			accounts = [{ name: "a", ...blocked }, { name: "b", ...blocked }];
			const stuck = { ready: false, unsupported: false, providers: [{ id: "anthropic-subscription", name: "Claude", state: "needs_attention" }] };
			deepStrictEqual(await r.svc.status(), stuck);
			deepStrictEqual(r.statuses.at(-1), stuck);
		},
	},
	{
		name: "status: unconfigured is none, a usable account is ok, an account needing the user is needs_attention, primary providers first",
		async run(m) {
			const r = rig(m);
			strictEqual((await r.svc.status()).ready, false);
			r.replies.set("get_auth_providers", () => ({ providers: [
				...ROWS.filter((row) => row.id !== "anthropic-subscription"),
				{ id: "anthropic-subscription", name: "Claude", authType: "oauth", status: { configured: true } },
				{ id: "zgw-fake-key", name: "Fake Key", authType: "oauth", status: { configured: true } },
			] }));
			const accounts: Record<string, unknown[]> = { "anthropic-subscription": [{ name: "default", signIn: "needs_sign_in", email: "person@example.com" }], "zgw-fake-key": [{ name: "k" }] };
			r.replies.set("get_provider_accounts", (p) => ({ accounts: accounts[String(p.provider)] ?? [] }));
			const status = await r.svc.status();
			deepStrictEqual(status, { ready: true, unsupported: false, providers: [
				{ id: "anthropic-subscription", name: "Claude", state: "needs_attention" },
				{ id: "chatgpt-subscription", name: "ChatGPT", state: "none" },
				{ id: "zgw-fake-key", name: "Fake Key", state: "ok" },
				{ id: "zgw-fake-oauth", name: "Fake OAuth", state: "none" },
			] });
			deepStrictEqual(params(r, "get_provider_accounts").map((p) => p.provider), ["anthropic-subscription", "zgw-fake-key"]);
			r.replies.set("get_auth_providers", () => ({ providers: [
				{ id: "zgw-fake-key", name: "Fake Key", authType: "oauth", status: { configured: true } },
				{ id: "zgw-fake-key", name: "Fake Key", authType: "api_key", status: { configured: false } },
			] }));
			deepStrictEqual((await r.svc.status()).providers, [{ id: "zgw-fake-key", name: "Fake Key", state: "ok" }]);
			accounts["zgw-fake-key"] = [{ name: "k", blocked: true, blockedReason: "auth_error" }];
			strictEqual((await r.svc.status()).ready, false);
			strictEqual(r.types().at(-1), "close_session");
		},
	},
	{
		name: "status: an engine without the auth RPC answers unsupported; other errors are engine errors",
		async run(m) {
			const r = rig(m);
			r.replies.set("get_auth_providers", () => { throw new Error("get_auth_providers: Unknown command: get_auth_providers"); });
			deepStrictEqual(await r.svc.status(), { ready: false, unsupported: true, providers: [] });
			r.replies.set("get_auth_providers", () => { throw new Error("get_auth_providers: maintenance_held"); });
			strictEqual(await code(r.svc.status()), "502:engine_error");
			r.replies.set("get_auth_providers", () => ({ providers: ROWS }));
			deepStrictEqual(await r.svc.status(), { ready: false, unsupported: false, providers: [
				{ id: "anthropic-subscription", name: "Claude", state: "none" }, { id: "chatgpt-subscription", name: "ChatGPT", state: "none" },
				{ id: "zgw-fake-key", name: "Fake Key", state: "none" }, { id: "zgw-fake-oauth", name: "Fake OAuth", state: "none" },
			] });
		},
	},
	{
		name: "status: a background read never opens the session; on a session a login holds it reads there; every read reaches onStatus (follow-up 20)",
		async run(m) {
			const r = rig(m);
			strictEqual(await r.svc.statusIfOpen(), null);
			deepStrictEqual(r.calls, []);
			deepStrictEqual(r.statuses, []);
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			const held = await r.svc.statusIfOpen();
			ok(held !== null);
			strictEqual(r.types().filter((type) => type === "open_session").length, 1);
			deepStrictEqual(params(r, "get_auth_providers"), [{ sessionId: "acc-1" }]);
			strictEqual(r.svc.sessionOpen, true, "the read leaves the login's session open");
			deepStrictEqual(r.statuses, [held]);
			const other = rig(m);
			const read = await other.svc.status();
			deepStrictEqual(other.types().filter((type) => type === "open_session" || type === "close_session"), ["open_session", "close_session"]);
			deepStrictEqual(other.statuses, [read]);
			strictEqual(other.svc.sessionOpen, false);
			strictEqual(await other.svc.statusIfOpen(), null);
			strictEqual(other.types().filter((type) => type === "open_session").length, 1);
			other.replies.set("get_auth_providers", () => { throw new Error("engine went away"); });
			strictEqual(await code(other.svc.status()), "502:engine_error");
			strictEqual(other.statuses.length, 1, "a failed read reaches no listener");
		},
	},
	{
		name: "keys: a key is verified, then stored; only its hint comes back; the log line carries no key",
		async run(m) {
			const r = rig(m);
			r.replies.set("get_auth_providers", () => ({ providers: [
				{ id: "zgw-fake-key", name: "Fake Key", authType: "oauth", status: { configured: false } },
				{ id: "zgw-fake-key", name: "Fake Key", authType: "api_key", status: { configured: true }, keyHint: "a91" },
			] }));
			r.busy = "handoff";
			strictEqual(await code(r.svc.setApiKey(PHONE, "zgw-fake-key", SECRET_KEY)), "409:accounts_busy");
			deepStrictEqual(r.calls, []);
			r.busy = null;
			const changes = r.changes;
			deepStrictEqual(await r.svc.setApiKey(PHONE, "zgw-fake-key", SECRET_KEY, "eu"), { keyHint: "a91" });
			ok(r.changes >= changes + 2);
			strictEqual(r.types().at(-1), "list_sessions");
			deepStrictEqual(r.calls.slice(1, 3), [
				{ type: "verify_api_key", params: { sessionId: "acc-1", provider: "zgw-fake-key", key: SECRET_KEY, region: "eu" } },
				{ type: "login_api_key", params: { sessionId: "acc-1", provider: "zgw-fake-key", key: SECRET_KEY, region: "eu" } },
			]);
			deepStrictEqual(r.logs, [`accounts_change ${JSON.stringify({ surface: "device", device: "dev-1", provider: "zgw-fake-key", action: "key", outcome: "ok" })}`]);
			await r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
			strictEqual("region" in (params(r, "login_api_key")[1] ?? {}), false);
			r.replies.set("get_auth_providers", () => ({ providers: [] }));
			deepStrictEqual(await r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY), { keyHint: null });
		},
	},
	{
		name: "keys: a rejected key is not stored; engine errors never carry the key or its message",
		async run(m) {
			const r = rig(m);
			r.replies.set("verify_api_key", () => ({ ok: false, reason: "rejected", status: 401 }));
			strictEqual(await code(r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY)), "400:key_rejected");
			deepStrictEqual(params(r, "login_api_key"), []);
			deepStrictEqual(lastLog(r), { surface: "mac", provider: "zgw-fake-key", action: "key", outcome: "key_rejected" });
			r.replies.set("verify_api_key", () => ({ ok: true }));
			r.replies.set("login_api_key", () => { throw new Error(`login_api_key: bad key ${SECRET_KEY}`); });
			let thrown: unknown;
			try { await r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY); } catch (error) { thrown = error; }
			strictEqual((thrown as Error).message, "engine_error");
			strictEqual(JSON.stringify(thrown).includes(SECRET_KEY) || String((thrown as { detail?: unknown }).detail).includes("bad key"), false);
			deepStrictEqual(lastLog(r), { surface: "mac", provider: "zgw-fake-key", action: "key", outcome: "engine_error" });
			strictEqual(r.logs.join("\n").includes(SECRET_KEY), false);
			strictEqual(r.types().at(-1), "close_session");
		},
	},
	{
		name: "keys: every account change this gateway made asks for one notice re-read; a refused or failed one asks for none (todo 16)",
		async run(m) {
			const r = rig(m);
			await r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
			strictEqual(r.accountsChanged, 1);
			await r.svc.logout(MAC, "zgw-fake-key");
			await r.svc.pin(MAC, "zgw-fake-oauth", null);
			strictEqual(r.accountsChanged, 3);
			r.replies.set("verify_api_key", () => ({ ok: false, reason: "rejected", status: 401 }));
			strictEqual(await code(r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY)), "400:key_rejected");
			r.replies.set("account_remove", () => { throw new Error("account_remove: Provider account not found: default"); });
			strictEqual(await code(r.svc.remove(MAC, "zgw-fake-oauth", "default")), "502:engine_error");
			r.busy = "maintenance";
			strictEqual(await code(r.svc.logout(MAC, "zgw-fake-key")), "409:accounts_busy");
			strictEqual(r.accountsChanged, 3);
		},
	},
	{
		name: "keys: account writes send the engine command and log one line each",
		async run(m) {
			const r = rig(m);
			await r.svc.logout(MAC, "chatgpt-subscription", "default");
			await r.svc.logout(MAC, "zgw-fake-key");
			await r.svc.pin(MAC, "zgw-fake-oauth", null);
			await r.svc.remove(MAC, "zgw-fake-oauth", "default");
			await r.svc.reset(MAC, "zgw-fake-oauth", "default");
			await r.svc.order(MAC, "zgw-fake-oauth", ["b", "a"]);
			deepStrictEqual(r.calls.filter((call) => !["open_session", "close_session"].includes(call.type)), [
				{ type: "logout", params: { sessionId: "acc-1", provider: "chatgpt-subscription", slotId: "default" } },
				{ type: "logout", params: { sessionId: "acc-2", provider: "zgw-fake-key" } },
				{ type: "account_pin", params: { sessionId: "acc-3", provider: "zgw-fake-oauth", name: null } },
				{ type: "account_remove", params: { sessionId: "acc-4", provider: "zgw-fake-oauth", name: "default" } },
				{ type: "account_reset", params: { sessionId: "acc-5", provider: "zgw-fake-oauth", name: "default" } },
				{ type: "account_order", params: { sessionId: "acc-6", provider: "zgw-fake-oauth", names: ["b", "a"] } },
			]);
			deepStrictEqual(r.logs.map((line) => JSON.parse(line.replace(/^accounts_change /, "")).action), ["logout", "logout", "pin", "remove", "reset", "order"]);
			r.replies.set("account_remove", () => { throw new Error("account_remove: Provider account not found: default"); });
			let thrown: unknown;
			try { await r.svc.remove(MAC, "zgw-fake-oauth", "default"); } catch (error) { thrown = error; }
			deepStrictEqual([(thrown as { status: number }).status, (thrown as Error).message, (thrown as { detail?: string }).detail], [502, "engine_error", "account_remove: Provider account not found: default"]);
		},
	},
	{
		name: "view: account rows keep only non-identifying fields; providers come primary first without extension paths",
		async run(m) {
			deepStrictEqual(m.service.accountView("anthropic-subscription", {
				name: "default", source: "login", pinned: true, blocked: true, blockedReason: "auth_error", signedOut: true, signIn: "needs_sign_in",
				store: "claude-cli", unused: true, route: "siwc", email: "person@example.com", orgName: "Example Org", displayName: "person@example.com",
				subscriptionType: "max", check: { outcome: "failed", message: "x" },
			}), { name: "default", source: "login", pinned: true, canTest: true, canRemove: true, blocked: true, blockedReason: "auth_error", signedOut: true, signIn: "needs_sign_in", store: "claude-cli", unused: true, route: "siwc" });
			deepStrictEqual(m.service.accountView("anthropic-subscription", { name: "k" }), { name: "k", pinned: false, canTest: false, canRemove: true });
			const r = rig(m);
			r.replies.set("get_provider_accounts", () => ({ accounts: [{ name: "a", email: "person@example.com", pinned: false, source: "env" }] }));
			// Improvement 913: an account from an environment variable is the one the engine does not remove.
			deepStrictEqual(await r.svc.accounts("anthropic-subscription"), [{ name: "a", pinned: false, canTest: false, canRemove: false, source: "env" }]);
			r.replies.set("get_auth_providers", () => ({ providers: [...ROWS, { id: "zgw-fake-key", name: "Fake Key", authType: "oauth", status: { configured: true }, keyHint: "a91" }] }));
			deepStrictEqual(await r.svc.providers(), [
				{ id: "anthropic-subscription", name: "Claude", authType: "oauth", configured: false },
				{ id: "chatgpt-subscription", name: "ChatGPT", authType: "oauth", configured: false },
				{ id: "zgw-fake-key", name: "Fake Key", authType: "api_key", configured: false },
				{ id: "zgw-fake-oauth", name: "Fake OAuth", authType: "oauth", configured: false },
				{ id: "zgw-fake-key", name: "Fake Key", authType: "oauth", configured: true, keyHint: "a91" },
			]);
		},
	},
	{
		name: "handoff: the first account gives open main and work sessions without a model the engine's pick before the login shows done",
		async run(m) {
			const r = rig(m);
			let opened = 0;
			r.replies.set("open_session", () => ({ sessionId: `acc-${++opened}`, state: { model: opened === 1 ? { provider: "unknown", id: "unknown" } : { provider: "zgw-fake-oauth", id: "fake-auth-1" } } }));
			r.replies.set("list_sessions", () => ({ sessions: [
				{ sessionId: "m1", status: "open", context: { zgw_role: "main" } },
				{ sessionId: "w1", status: "open", context: { zgw_role: "work" } },
				{ sessionId: "a1", status: "open", context: { zgw_role: "agent" } },
				{ sessionId: "m2", status: "open", context: { zgw_role: "main" } },
				{ sessionId: "w2", status: "closing", context: { zgw_role: "work" } },
				{ sessionId: "x1", status: "open" },
				{ status: "open", context: { zgw_role: "main" } },
			] }));
			const states: Record<string, unknown> = { m1: { model: { provider: "unknown", id: "unknown" } }, w1: {}, m2: { model: { provider: "zgw-fake-key", id: "k1" } } };
			r.replies.set("get_state", (p) => states[String(p.sessionId)]);
			const gate = Promise.withResolvers<void>();
			r.replies.set("extension_request", async () => { await gate.promise; return {}; });
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			const from = r.calls.length;
			strictEqual(r.svc.onEvent({ type: "auth_login_end", sessionId: "acc-1", provider: "zgw-fake-oauth", success: true }), true);
			await settle();
			strictEqual(r.svc.view(MAC)?.phase, "starting");
			gate.resolve();
			await settle();
			await settle();
			strictEqual(r.svc.view(MAC)?.phase, "done");
			deepStrictEqual(r.calls.slice(from), [
				{ type: "list_sessions", params: { include_workers: true } },
				{ type: "get_state", params: { sessionId: "m1" } },
				{ type: "get_state", params: { sessionId: "w1" } },
				{ type: "get_state", params: { sessionId: "m2" } },
				{ type: "close_session", params: { sessionId: "acc-1" } },
				{ type: "open_session", params: { cwd: DIR, sessionPath: `${DIR}/session.jsonl` } },
				{ type: "extension_request", params: { sessionId: "m1", name: "zgw.set_model", data: { provider: "zgw-fake-oauth", modelId: "fake-auth-1" } } },
				{ type: "extension_request", params: { sessionId: "w1", name: "zgw.set_model", data: { provider: "zgw-fake-oauth", modelId: "fake-auth-1" } } },
				{ type: "close_session", params: { sessionId: "acc-2" } },
			]);
			deepStrictEqual(r.logs, [
				`accounts_model_set ${JSON.stringify({ role: "main", provider: "zgw-fake-oauth", model: "fake-auth-1" })}`,
				`accounts_model_set ${JSON.stringify({ role: "work", provider: "zgw-fake-oauth", model: "fake-auth-1" })}`,
				`accounts_change ${JSON.stringify({ surface: "mac", provider: "zgw-fake-oauth", action: "login", outcome: "done" })}`,
			]);
		},
	},
	{
		name: "pick: the saved gateway model is used where the session offers it; elsewhere the engine's pick; nothing usable sets nothing",
		async run(m) {
			const r = rig(m);
			r.saved = JSON.stringify({ provider: "zgw-fake-key", modelId: "k1" });
			r.replies.set("open_session", () => ({ sessionId: "acc-1", state: { model: { provider: "zgw-fake-oauth", id: "fake-auth-1" } } }));
			r.replies.set("list_sessions", () => ({ sessions: [
				{ sessionId: "m1", status: "open", context: { zgw_role: "main" } }, { sessionId: "w1", status: "open", context: { zgw_role: "work" } },
			] }));
			r.replies.set("get_state", () => ({ model: null }));
			r.replies.set("get_available_models", (p) => ({ models: p.sessionId === "m1" ? [{ provider: "zgw-fake-key", id: "k2" }, { provider: "zgw-fake-key", id: "k1" }] : [{ provider: "zgw-fake-key", id: "k2" }, { provider: "other", id: "k1" }] }));
			await r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
			deepStrictEqual(params(r, "extension_request"), [
				{ sessionId: "m1", name: "zgw.set_model", data: { provider: "zgw-fake-key", modelId: "k1" } },
				{ sessionId: "w1", name: "zgw.set_model", data: { provider: "zgw-fake-oauth", modelId: "fake-auth-1" } },
			]);
			for (const raw of ["{", JSON.stringify({ provider: "zgw-fake-key" }), JSON.stringify({ provider: 1, modelId: "k1" }), "null"]) {
				const bad = rig(m);
				bad.saved = raw;
				bad.replies.set("open_session", () => ({ sessionId: "acc-1", state: { model: { provider: "zgw-fake-oauth", id: "fake-auth-1" } } }));
				bad.replies.set("list_sessions", () => ({ sessions: [{ sessionId: "m1", status: "open", context: { zgw_role: "main" } }] }));
				bad.replies.set("get_state", () => ({}));
				await bad.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
				deepStrictEqual(params(bad, "get_available_models"), []);
				deepStrictEqual(params(bad, "extension_request").map((p) => p.data), [{ provider: "zgw-fake-oauth", modelId: "fake-auth-1" }]);
			}
			for (const model of [undefined, { provider: "unknown", id: "unknown" }, { provider: "p" }, { id: "x" }, "p/x"]) {
				const none = rig(m);
				none.replies.set("open_session", () => ({ sessionId: "acc-1", state: { model } }));
				none.replies.set("list_sessions", () => ({ sessions: [{ sessionId: "m1", status: "open", context: { zgw_role: "main" } }] }));
				none.replies.set("get_state", () => ({}));
				await none.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
				deepStrictEqual(params(none, "extension_request"), []);
				strictEqual(none.logs.at(-1), "accounts model handoff: no usable model for main");
			}
		},
	},
	{
		name: "handoff: sessions that all have a model cost no reopen; a failed handoff is logged and the login still ends done",
		async run(m) {
			const r = rig(m);
			r.replies.set("list_sessions", () => ({ sessions: [{ sessionId: "m2", status: "open", context: { zgw_role: "main" } }] }));
			r.replies.set("get_state", () => ({ model: { provider: "zgw-fake-key", id: "k1" } }));
			await r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
			deepStrictEqual(r.types(), ["open_session", "verify_api_key", "login_api_key", "get_auth_providers", "close_session", "list_sessions", "get_state"]);
			const none = rig(m);
			none.replies.set("list_sessions", () => ({ sessions: [{ sessionId: "w1", status: "open", context: { zgw_role: "work" } }] }));
			none.replies.set("get_state", () => ({}));
			await none.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
			deepStrictEqual(params(none, "extension_request"), []);
			deepStrictEqual(none.logs.slice(-1), ["accounts model handoff: no usable model for work"]);
			const failing = rig(m);
			failing.replies.set("list_sessions", () => { throw new Error("list_sessions: gone"); });
			await failing.svc.startLogin("zgw-fake-oauth", MAC);
			failing.emit("auth_login_end", { provider: "zgw-fake-oauth", success: true });
			await settle();
			await settle();
			strictEqual(failing.svc.view(MAC)?.phase, "done");
			ok(failing.logs.includes("accounts model handoff failed: list_sessions: gone"));
			strictEqual(failing.svc.sessionOpen, false);
			const quiesced = rig(m);
			const gate = Promise.withResolvers<void>();
			quiesced.replies.set("list_sessions", async () => { await gate.promise; return { sessions: [] }; });
			await quiesced.svc.startLogin("zgw-fake-oauth", PHONE);
			quiesced.emit("auth_login_end", { provider: "zgw-fake-oauth", success: true });
			await settle();
			await quiesced.svc.quiesce("maintenance");
			gate.resolve();
			await settle();
			await settle();
			deepStrictEqual(quiesced.svc.view(PHONE), { provider: "zgw-fake-oauth", phase: "interrupted", error: "maintenance" });
		},
	},
	{
		name: "handoff: a key set or an account change during a running login never closes the login's session; the pick waits for the login's end",
		async run(m) {
			const r = rig(m);
			r.replies.set("list_sessions", () => ({ sessions: [{ sessionId: "m1", status: "open", context: { zgw_role: "main" } }] }));
			r.replies.set("get_state", () => ({}));
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			r.emit("auth_login_url", { provider: "zgw-fake-oauth", url: "https://example.com/l" });
			r.emit("extension_ui_request", { id: "d1", method: "input", title: "Paste" });
			await r.svc.setApiKey(PHONE, "zgw-fake-key", SECRET_KEY);
			r.svc.onEvent({ type: "auth_accounts_changed", provider: "zgw-fake-key" });
			await settle();
			deepStrictEqual(params(r, "close_session"), []);
			deepStrictEqual(r.types().filter((type) => type === "open_session"), ["open_session"]);
			deepStrictEqual(params(r, "extension_request"), []);
			deepStrictEqual(r.logs.filter((line) => line.startsWith("accounts model handoff")), [
				"accounts model handoff deferred: a login is running", "accounts model handoff deferred: a login is running",
			]);
			await r.svc.answer(MAC, "d1", SECRET_CODE);
			r.timers[0]?.run();
			await settle();
			deepStrictEqual(params(r, "extension_ui_response").map((p) => p.sessionId), ["acc-1"]);
			deepStrictEqual(params(r, "login_cancel"), [{ sessionId: "acc-1", provider: "zgw-fake-oauth" }]);
			const ends = rig(m);
			let opened = 0;
			ends.replies.set("open_session", () => ({ sessionId: `acc-${++opened}`, state: { model: opened === 1 ? undefined : { provider: "zgw-fake-oauth", id: "fake-auth-1" } } }));
			ends.replies.set("list_sessions", () => ({ sessions: [{ sessionId: "m1", status: "open", context: { zgw_role: "main" } }] }));
			ends.replies.set("get_state", () => ({}));
			await ends.svc.startLogin("zgw-fake-oauth", MAC);
			await ends.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
			deepStrictEqual(params(ends, "extension_request"), []);
			ends.svc.onEvent({ type: "auth_login_end", sessionId: "acc-1", provider: "zgw-fake-oauth", success: true });
			await settle();
			await settle();
			deepStrictEqual(params(ends, "extension_request").map((p) => [p.sessionId, p.data]), [["m1", { provider: "zgw-fake-oauth", modelId: "fake-auth-1" }]]);
			strictEqual(ends.svc.view(MAC)?.phase, "done");
		},
	},
	{
		name: "handoff: a pick deferred under a login runs when that login ends by cancel, failure or deadline; answers and cancel reach its session",
		async run(m) {
			for (const end of ["cancel", "failed", "deadline"] as const) {
				const r = deferredRig(m);
				await r.svc.startLogin("zgw-fake-oauth", MAC);
				r.svc.onEvent({ type: "extension_ui_request", sessionId: "acc-1", id: "d1", method: "input", title: "Paste" });
				await r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
				deepStrictEqual(params(r, "extension_request"), []);
				await r.svc.answer(MAC, "d1", SECRET_CODE);
				if (end === "deadline") r.timers[0]?.run();
				else r.svc.onEvent({ type: "auth_login_end", sessionId: "acc-1", provider: "zgw-fake-oauth", success: false, error: end === "cancel" ? "Login cancelled" : "Nope" });
				for (let i = 0; i < 4; i++) await settle();
				deepStrictEqual(params(r, "extension_ui_response").map((p) => p.sessionId), ["acc-1"]);
				deepStrictEqual(params(r, "login_cancel"), end === "deadline" ? [{ sessionId: "acc-1", provider: "zgw-fake-oauth" }] : []);
				deepStrictEqual(params(r, "extension_request").map((p) => [p.sessionId, p.data]), [["m1", { provider: "zgw-fake-oauth", modelId: "fake-auth-1" }]]);
				strictEqual(r.svc.view(MAC)?.phase, "failed");
			}
		},
	},
	{
		name: "handoff: a pick deferred under a login waits through a provider switch and runs when the second login ends",
		async run(m) {
			const r = deferredRig(m);
			r.replies.set("login_cancel", (p) => {
				queueMicrotask(() => r.svc.onEvent({ type: "auth_login_end", sessionId: "acc-1", provider: p.provider, success: false, error: "Login cancelled" }));
				return undefined;
			});
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			await r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
			await r.svc.startLogin("chatgpt-subscription", MAC);
			for (let i = 0; i < 4; i++) await settle();
			deepStrictEqual(params(r, "extension_request"), []);
			deepStrictEqual(params(r, "close_session"), []);
			await r.svc.cancelLogin(MAC);
			for (let i = 0; i < 4; i++) await settle();
			deepStrictEqual(params(r, "login_cancel").map((p) => [p.sessionId, p.provider]), [["acc-1", "zgw-fake-oauth"], ["acc-1", "chatgpt-subscription"]]);
			deepStrictEqual(params(r, "extension_request").map((p) => p.sessionId), ["m1"]);
		},
	},
	{
		name: "handoff: a success with a deferred pick picks exactly once and stops the deadline when the login ends",
		async run(m) {
			const r = deferredRig(m);
			const gate = Promise.withResolvers<void>();
			await r.svc.startLogin("zgw-fake-oauth", MAC);
			await r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
			r.replies.set("extension_request", async () => { await gate.promise; return {}; });
			r.svc.onEvent({ type: "auth_login_end", sessionId: "acc-1", provider: "zgw-fake-oauth", success: true });
			await settle();
			strictEqual(r.timers[0]?.cancelled, true);
			gate.resolve();
			for (let i = 0; i < 4; i++) await settle();
			strictEqual(r.svc.view(MAC)?.phase, "done");
			strictEqual(params(r, "extension_request").length, 1);
			strictEqual(params(r, "list_sessions").length, 2);
		},
	},
	{
		name: "handoff: a quiesce or a lost engine link keeps the pick deferred; the next engine ready runs it",
		async run(m) {
			for (const stop of ["quiesce", "disconnect"] as const) {
				const r = deferredRig(m);
				await r.svc.startLogin("zgw-fake-oauth", MAC);
				await r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
				if (stop === "quiesce") await r.svc.quiesce("maintenance");
				else r.svc.onStatus("disconnected");
				for (let i = 0; i < 4; i++) await settle();
				deepStrictEqual(params(r, "extension_request"), []);
				strictEqual(r.types().filter((type) => type === "open_session").length, 1);
				r.svc.onStatus("ready");
				for (let i = 0; i < 6; i++) await settle();
				deepStrictEqual(params(r, "extension_request").map((p) => p.sessionId), ["m1"]);
			}
		},
	},
	{
		name: "handoff: account change events, keys and logins run one handoff at a time",
		async run(m) {
			const r = rig(m);
			const first = Promise.withResolvers<void>();
			let lists = 0;
			r.replies.set("list_sessions", async () => { lists += 1; if (lists === 1) await first.promise; return { sessions: [] }; });
			r.svc.onEvent({ type: "auth_accounts_changed", provider: "zgw-fake-key" });
			r.svc.onEvent({ type: "auth_accounts_changed", provider: "zgw-fake-key" });
			await settle();
			strictEqual(lists, 1);
			first.resolve();
			await settle();
			await settle();
			strictEqual(lists, 2);
		},
	},
	{
		name: "resume: a pick deferred under a login and kept by quiesce runs exactly once when the hold ends without an engine restart, never while busy",
		async run(m) {
			for (const reason of ["maintenance", "update", "handoff"]) {
				const r = deferredRig(m);
				await r.svc.startLogin("zgw-fake-oauth", MAC);
				await r.svc.setApiKey(MAC, "zgw-fake-key", SECRET_KEY);
				r.busy = reason;
				await r.svc.quiesce(reason);
				r.svc.resume();
				for (let i = 0; i < 4; i++) await settle();
				deepStrictEqual(params(r, "extension_request"), [], reason);
				strictEqual(r.types().filter((type) => type === "open_session").length, 1, reason);
				r.busy = null;
				r.svc.resume();
				for (let i = 0; i < 6; i++) await settle();
				deepStrictEqual(params(r, "extension_request").map((p) => [p.sessionId, p.data]), [["m1", { provider: "zgw-fake-oauth", modelId: "fake-auth-1" }]], reason);
				r.svc.resume();
				for (let i = 0; i < 4; i++) await settle();
				strictEqual(params(r, "extension_request").length, 1, reason);
			}
			const idle = deferredRig(m);
			idle.svc.resume();
			for (let i = 0; i < 4; i++) await settle();
			deepStrictEqual([idle.calls, idle.asked], [[], 0]);
		},
	},
	{
		name: "resume: the pick deferred under the helper of an update runs at the first minute tick after that helper ended, and a tick with nothing deferred asks nobody",
		async run(m) {
			const r = deferredRig(m);
			r.replies.set("open_session", () => ({ sessionId: "acc-1", state: { model: { provider: "zgw-fake-oauth", id: "fake-auth-1" } } }));
			let questions = 0, job: "running" | "stopped" = "running";
			r.hold = () => m.service.accountsBusy({ maintenance: () => false, updating: () => false, draining: () => false, helper: async () => { questions += 1; return job; } });
			const minuteTick = async () => {
				void r.svc.resume();
				for (let i = 0; i < 6; i++) await settle();
			};
			await minuteTick();
			strictEqual(questions, 0);
			r.svc.onEvent({ type: "auth_accounts_changed", provider: "zgw-fake-key" });
			for (let i = 0; i < 4; i++) await settle();
			await minuteTick();
			deepStrictEqual([r.calls, questions], [[], 2]);
			job = "stopped";
			await minuteTick();
			deepStrictEqual(params(r, "extension_request").map((p) => [p.sessionId, p.data]), [["m1", { provider: "zgw-fake-oauth", modelId: "fake-auth-1" }]]);
			const asked = questions;
			for (let minute = 0; minute < 3; minute++) await minuteTick();
			deepStrictEqual([questions, params(r, "extension_request").length], [asked, 1]);
		},
	},
	{
		name: "holds: maintenance, an update without a result, a draining engine and a helper that is not known to have ended hold the accounts",
		async run(m) {
			const no = () => false, yes = () => true;
			const free = { maintenance: no, updating: no, draining: no, helper: async () => "stopped" as const };
			const busy = m.service.accountsBusy;
			strictEqual(await busy(free), null);
			const unasked = { ...free, helper: async () => { throw new Error("asked for nothing"); } };
			deepStrictEqual([await busy({ ...unasked, maintenance: yes, updating: yes, draining: yes }), await busy({ ...unasked, updating: yes, draining: yes }), await busy({ ...unasked, draining: yes })],
				["maintenance", "update", "handoff"]);
			deepStrictEqual([await busy({ ...free, helper: async () => "running" }), await busy({ ...free, helper: async () => "unknown" })], ["handoff", "handoff"]);
			// An update is accepted while the helper of the last one is asked.
			let accepted = false;
			strictEqual(await busy({ ...free, updating: () => accepted, helper: async () => { accepted = true; return "stopped"; } }), "update");
			const r = rig(m);
			r.busy = "handoff";
			await r.svc.pin(MAC, "zgw-fake-key", "default").then(() => ok(false, "pinned during a handoff"), (error: { detail?: string }) => strictEqual(error.detail, "handoff"));
			deepStrictEqual([r.calls, r.logs], [[], []]);
		},
	},
	{
		name: "handoff: an account change during a hold sends nothing and opens no accounts session; resume after the hold gives the model",
		async run(m) {
			const r = deferredRig(m);
			r.replies.set("open_session", () => ({ sessionId: "acc-1", state: { model: { provider: "zgw-fake-oauth", id: "fake-auth-1" } } }));
			r.busy = "maintenance";
			r.svc.onEvent({ type: "auth_accounts_changed", provider: "zgw-fake-key" });
			for (let i = 0; i < 4; i++) await settle();
			deepStrictEqual(r.calls, []);
			deepStrictEqual(r.logs, ["accounts model handoff deferred: accounts busy (maintenance)"]);
			r.busy = null;
			r.svc.resume();
			// Work 63902443 (bug 607 sweep): the deferred pick is taken by its first run, so a second resume before it ran adds none.
			r.svc.resume();
			for (let i = 0; i < 6; i++) await settle();
			deepStrictEqual(params(r, "extension_request").map((p) => [p.sessionId, p.data]), [["m1", { provider: "zgw-fake-oauth", modelId: "fake-auth-1" }]]);
			strictEqual(params(r, "list_sessions").length, 1);
		},
	},
	{
		name: "test: only a Claude CLI account is tested; any other account or provider gets 409 test_unsupported",
		async run(m) {
			const r = rig(m);
			const rows: Record<string, unknown[]> = { "anthropic-subscription": [{ name: "cli", store: "claude-cli" }, { name: "env", source: "env" }], "zgw-fake-oauth": [{ name: "cli", store: "claude-cli" }] };
			r.replies.set("get_provider_accounts", (p) => ({ accounts: rows[String(p.provider)] ?? [] }));
			r.replies.set("test_provider_account", () => ({ check: { outcome: "ok", model: "m", at: 1 } }));
			deepStrictEqual(await r.svc.test(MAC, "anthropic-subscription", "cli"), { outcome: "ok", model: "m", at: 1 });
			deepStrictEqual(params(r, "test_provider_account"), [{ sessionId: "acc-1", provider: "anthropic-subscription", name: "cli" }]);
			for (const [provider, name] of [["anthropic-subscription", "env"], ["anthropic-subscription", "missing"], ["zgw-fake-oauth", "cli"]] as const) {
				strictEqual(await code(r.svc.test(MAC, provider, name)), "409:test_unsupported");
			}
			strictEqual(params(r, "test_provider_account").length, 1);
			deepStrictEqual(lastLog(r), { surface: "mac", provider: "zgw-fake-oauth", action: "test", outcome: "test_unsupported" });
		},
	},
	{
		// Improvement 903: the web and the app draw their button from `canTest`, so it must say exactly what the test then does.
		name: "test: the listing marks exactly the accounts a test accepts, for the phone as for the Mac",
		async run(m) {
			const r = rig(m);
			const rows = [{ name: "cli", store: "claude-cli" }, { name: "out", store: "claude-cli", signIn: "needs_sign_in" }, { name: "file", store: "oauth" }, { name: "env", source: "env" }, { name: "chat", testable: true }];
			r.replies.set("get_provider_accounts", () => ({ accounts: rows }));
			r.replies.set("test_provider_account", () => ({ check: { outcome: "failed", reason: "auth_error" } }));
			for (const [provider, marked] of [["anthropic-subscription", ["cli", "out"]], ["chatgpt-subscription", ["chat"]]] as const) {
				deepStrictEqual((await r.svc.accounts(provider)).filter((row) => row.canTest).map((row) => row.name), marked, provider);
				for (const { name } of rows) {
					const answer = await r.svc.test(PHONE, provider, name).then(() => "tested", (error: { code: string }) => error.code);
					strictEqual(answer, (marked as readonly string[]).includes(name) ? "tested" : "test_unsupported", `${provider} ${name}`);
				}
			}
			deepStrictEqual(params(r, "test_provider_account").map((sent) => (sent as { name: string }).name), ["cli", "out", "chat"]);
		},
	},
	{
		// Improvement 889: which ChatGPT accounts can be tested is the engine's word, and an engine before 0.0.5-beta says nothing about it.
		name: "test: a ChatGPT account is tested when the engine marks it, and an older engine that marks none is never asked",
		async run(m) {
			const r = rig(m);
			const chatgpt = "chatgpt-subscription";
			const check = { model: "gpt-x", outcome: "failed", reason: "rate_limit", status: 429, at: 1 };
			r.replies.set("test_provider_account", () => ({ check }));
			r.replies.set("get_provider_accounts", () => ({ accounts: [
				{ name: "team-a", route: "legacy", testable: true }, { name: "out", route: "siwc", signedOut: true, testable: true }, { name: "key", unused: true },
			] }));
			deepStrictEqual(await r.svc.accounts(chatgpt), [
				{ name: "team-a", pinned: false, canTest: true, canRemove: true, route: "legacy" }, { name: "out", pinned: false, canTest: true, canRemove: true, route: "siwc", signedOut: true },
				{ name: "key", pinned: false, canTest: false, canRemove: true, unused: true },
			]);
			deepStrictEqual(await r.svc.test(MAC, chatgpt, "team-a"), check);
			strictEqual(await code(r.svc.test(MAC, chatgpt, "key")), "409:test_unsupported");
			// The engine marks ChatGPT accounts only, so a mark on a Claude account changes nothing.
			r.replies.set("get_provider_accounts", () => ({ accounts: [{ name: "token", testable: true }] }));
			strictEqual(await code(r.svc.test(MAC, "anthropic-subscription", "token")), "409:test_unsupported");
			r.replies.set("get_provider_accounts", () => ({ accounts: [{ name: "team-a", route: "legacy" }] }));
			deepStrictEqual((await r.svc.accounts(chatgpt)).map((row) => row.canTest), [false]);
			strictEqual(await code(r.svc.test(MAC, chatgpt, "team-a")), "409:test_unsupported");
			deepStrictEqual(params(r, "test_provider_account").map((sent) => { const { provider, name } = sent as { provider: string; name: string }; return [provider, name]; }), [[chatgpt, "team-a"]]);
		},
	},
];
