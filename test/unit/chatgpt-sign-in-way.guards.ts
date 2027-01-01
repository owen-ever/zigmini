// Improvement 1061: a ChatGPT sign-in goes the older way without a question, a Free or Go account is offered the newer way, and an
// account of the newer way keeps working until the user signs in to it again. The engine is a script here;
// test/contract/chatgpt-sign-in.contract.test.ts runs the real one. NEWER_WAY_GUARDS hold after CHATGPT_NEWER_WAY_FOR alone was changed
// to let the user pick, and fail before.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

interface Modules {
	readonly service: typeof import("../../src/accounts/service.ts");
	readonly api: typeof import("../../src/accounts/api.ts");
	readonly successor: typeof import("../../src/accounts/successor.ts");
	readonly usage: typeof import("../../src/usage.ts");
	readonly usageApi: typeof import("../../src/usage-api.ts");
	readonly text: typeof import("../../src/server-text.ts");
}

export async function load(src: string): Promise<Modules> {
	return {
		service: await import(join(src, "accounts/service.ts")), api: await import(join(src, "accounts/api.ts")), successor: await import(join(src, "accounts/successor.ts")),
		usage: await import(join(src, "usage.ts")), usageApi: await import(join(src, "usage-api.ts")), text: await import(join(src, "server-text.ts")),
	};
}

export const SWITCH = { file: "src/accounts/engine-methods.ts", off: 'export const CHATGPT_NEWER_WAY_FOR: readonly string[] | "every" = ["free", "go"];', on: 'export const CHATGPT_NEWER_WAY_FOR: readonly string[] | "every" = "every";' } as const;

const SERVICE = "src/accounts/service.ts";
const SUCCESSOR = "src/accounts/successor.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: SWITCH.file, anchor: "export function newerWayFor(" },
	{ file: SWITCH.file, anchor: "export function ownAnswer(" },
	{ file: SWITCH.file, anchor: "export function newerWayRefused(" },
	{ file: SERVICE, anchor: "offersOneMore(provider: string" },
	{ file: SERVICE, anchor: "private async signInSlot(" },
	{ file: SERVICE, anchor: "private async takePlace(" },
	{ file: SERVICE, anchor: "await this.takePlace(login);", lines: 1 },
	{ file: SERVICE, anchor: "const options = method === \"select\"", lines: 6 },
	...["function entryOf(", "export function chatgptAccounts(", "export function isNewer(", "function claimsOf(", "export function planOf(", "function personOf(", "export function replaced(", "export function successor(",
		"	has(clientId: unknown)", "	add(clientId: unknown)"].map((anchor) => ({ file: SUCCESSOR, anchor })),
	{ file: "src/accounts/api.ts", anchor: "if (newerWayRefused(", lines: 1 },
	{ file: "src/accounts/api.ts", anchor: "const oneMore = body.oneMore", lines: 2 },
	{ file: "src/usage.ts", anchor: "if (account.siwc && access !== null)", lines: 1 },
	{ file: "src/usage.ts", anchor: "USAGE_TEXT[row.signInAgain", lines: 1 },
];

const CHATGPT = "chatgpt-subscription";
const CLAUDE = "anthropic-subscription";
const ROUTES = ["Continue with ChatGPT", "Legacy sign-in (existing users)"];
const METHODS = ["Browser login (default)", "Device code login (headless)"];
const ADDRESS = "https://auth.example.com/authorize";
const PERSON = "someone@example.com";
const MAC = { surface: "mac", deviceId: null } as const;
const PHONE = { surface: "device", deviceId: "dev-1" } as const;

type Account = Record<string, unknown> & { readonly name: string };
interface Auth { accounts?: Account[]; pinned?: string; order?: string[]; [field: string]: unknown }

/** An access token of the older way. It names its person and the plan as OpenAI's own Codex CLI reads them (codex-rs/login/src/token_data.rs). */
const token = (mail: string | null, id = "1", plan?: unknown) => ["x", Buffer.from(JSON.stringify({
	jti: id, ...(mail === null ? {} : { "https://api.openai.com/profile": { email: mail } }), ...(plan === undefined ? {} : { "https://api.openai.com/auth": { chatgpt_plan_type: plan } }),
})).toString("base64url"), "y"].join(".");
const older = (name: string, mail: string | null = "other@example.com", id = name, plan?: unknown): Account => ({ name, source: "login", access: token(mail, id, plan), refresh: "r", expires: 9 });
const newer = (name: string, more: object = {}): Account => ({ name, source: "login", access: `newer-${name}`, refresh: "r", expires: 9, route: "siwc", clientId: `client-${name}`, subject: "s", email: PERSON, ...more });
const OUT = { access: "", refresh: "", expires: 0, signedOut: true };

type Call = readonly [type: string, params: Record<string, unknown>];

function world(m: Modules, auth: Auth | null, saved = new Map<string, string>()) {
	const newerWay = new m.successor.NewerWayAccounts({ get: (key) => saved.get(key) ?? null, set: (key, value) => { saved.set(key, value); } });
	const w = { auth, newerWay, saved, calls: [] as Call[], logs: [] as string[], fails: "", svc: undefined as unknown as InstanceType<Modules["service"]["AccountsService"]> };
	const stored = (): Account[] => w.auth === null ? [] : w.auth.accounts ?? [{ ...w.auth, name: "default" }];
	w.svc = new m.service.AccountsService({
		rpc: { async command<T>(type: string, { sessionId: _sessionId, ...params }: Record<string, unknown> = {}): Promise<T> {
			w.calls.push([type, params]);
			if (type === w.fails) throw new Error("the engine said no");
			if (type === "open_session") return { sessionId: "acc" } as T;
			if (type === "list_sessions") return { sessions: [] } as T;
			if (type !== "get_provider_accounts") return undefined as T;
			return { accounts: stored().map(({ name, route, signedOut }) => ({ name, route: route ?? "legacy", ...(signedOut === true ? { signedOut } : {}) })) } as T;
		} },
		dir: tmpdir(), settings: { get: () => null, set: () => {}, delete: () => {} }, busy: async () => null,
		log: (line) => { w.logs.push(line); }, sanitize: (text) => text, schedule: () => () => {}, readAuth: () => w.auth === null ? null : { [CHATGPT]: w.auth }, newerWay,
	});
	const emit = (type: string, fields: Record<string, unknown> = {}) => w.svc.onEvent({ type, sessionId: "acc", ...fields });
	return Object.assign(w, {
		emit,
		ask: (id: string, options: readonly string[]) => emit("extension_ui_request", { id, method: "select", title: "Pick one", options }),
		end: async (success: boolean) => {
			emit("auth_login_end", { success, ...(success ? {} : { error: "Login cancelled" }) });
			await settle();
		},
		sent: (...types: string[]) => w.calls.filter(([type]) => types.includes(type)),
		offered: async () => (await w.svc.accounts(CHATGPT)).filter((account) => account.oneMoreSignIn === true).map((account) => account.name),
		answers: () => w.calls.filter(([type]) => type === "extension_ui_response").map(([, { uiRequestId, value }]) => [uiRequestId, value]),
	});
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const CHANGES = ["account_pin", "account_order", "account_remove"];

/** A sign-in again of `slotId`; the engine's file then holds `after`, as when the browser came back with a new account. */
async function again(m: Modules, before: Auth, slotId: string, after: Auth) {
	const w = world(m, before);
	await w.svc.startLogin(CHATGPT, { ...MAC, slotId });
	w.auth = after;
	await w.end(true);
	return w;
}

function accountsApi(m: Modules, service: InstanceType<Modules["service"]["AccountsService"]>) {
	const api = new m.api.AccountsApi({
		service, macOnly: async () => null, appGate: () => ({ device: { id: PHONE.deviceId } }), access: () => null, busy: async () => null, ready: () => true, log: () => {}, loginCommand: async () => "command",
	});
	const post = async (trusted: boolean, path: string, body: object) => {
		const req = new Request(`http://localhost${trusted ? "/api/accounts" : "/api/app/accounts"}${path}`, { method: "POST", body: JSON.stringify(body) });
		const res = (await api.handle(req, new URL(req.url), trusted))!;
		return { status: res.status, body: await res.json() as { error?: string; message?: string } };
	};
	return Object.assign((trusted: boolean, value: string) => post(trusted, "/login/answer", { dialogId: "d1", value }), {
		start: (trusted: boolean, body: object) => post(trusted, "/login", body),
	});
}

async function usageOf(m: Modules, auth: object, staysNewer?: (clientId: string | null) => boolean) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-1061-usage-"));
	try {
		writeFileSync(join(dir, "auth.json"), JSON.stringify({ [CHATGPT]: auth }));
		const reader = new m.usage.UsageReader({ dir, inContainer: false, ...(staysNewer === undefined ? {} : { staysNewer }), fetch: (async () => new Response(null, { status: 500 })) as unknown as typeof fetch });
		const { accounts } = await (await m.usageApi.handleUsage(new Request("http://localhost/api/usage"), reader)).json() as { accounts: { state: string; signInAgain?: boolean }[] };
		return { lines: (await m.usage.createUsageReport(reader, "UTC")()).split("\n").slice(1), accounts };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
const MIXED = { accounts: [newer("default", { expires: 4_102_444_800_000 }), { ...older("login-2"), expires: 4_102_444_800_000 }] };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a ChatGPT sign-in goes from the press to its address without a question, on the computer and on a phone", run: async (m) => {
		for (const owner of [MAC, PHONE]) {
			const w = world(m, null);
			await w.svc.startLogin(CHATGPT, owner);
			for (const [id, options] of [["d1", ROUTES], ["d2", METHODS]] as const) {
				w.ask(id, options);
				deepStrictEqual(w.svc.view(owner), { provider: CHATGPT, phase: "starting" }, id);
			}
			deepStrictEqual(w.answers(), [["d1", ROUTES[1]], ["d2", METHODS[0]]]);
			w.emit("auth_login_url", { url: ADDRESS });
			w.emit("extension_ui_request", { id: "d3", method: "input", title: "Paste the address" });
			deepStrictEqual([w.svc.view(owner)?.url, w.svc.view(owner)?.prompt?.dialogId, w.answers().length], [ADDRESS, "d3", 2]);
		}
	} },
	{ name: "a question the gateway can't answer itself, and the same words under another provider, still reach the user", run: async (m) => {
		for (const [provider, options] of [[CHATGPT, ["Another way"]], [CLAUDE, METHODS], ["zgw-fake-oauth", ROUTES]] as const) {
			const w = world(m, null);
			await w.svc.startLogin(provider, MAC);
			w.ask("d1", options);
			deepStrictEqual([w.svc.view(MAC)?.prompt?.options, w.answers()], [options, []], provider);
		}
		for (const [name, event] of [["a choice without options", { method: "select" }], ["a typed question that carries options", { method: "input", options: METHODS }]] as const) {
			const w = world(m, null);
			await w.svc.startLogin(CHATGPT, MAC);
			w.emit("extension_ui_request", { id: "d1", title: "Pick one", ...event });
			const prompt = w.svc.view(MAC)?.prompt;
			deepStrictEqual([prompt?.dialogId, prompt?.options, w.answers()], ["d1", undefined, []], name);
		}
		const w = world(m, null);
		await w.svc.startLogin(CHATGPT, MAC);
		w.fails = "extension_ui_response";
		w.ask("d1", ROUTES);
		await settle();
		deepStrictEqual(w.logs.filter((line) => line.includes("failed")), ["accounts method answer failed: engine_error"], "the log names the failure, without the engine's words about an answer");
	} },
	{ name: "the newer way is refused from an old page, a phone and another program, and the refusal says what to do", run: async (m) => {
		try {
			for (const [language, button] of [["en", "Sign in"], ["ko", "로그인"]] as const) {
				m.text.setServerLanguage(() => language);
				const w = world(m, null);
				const answer = accountsApi(m, w.svc);
				await w.svc.startLogin(CHATGPT, MAC);
				w.ask("d1", ["Another way"]);
				for (const value of [ROUTES[0]!, "siwc"]) {
					const { status, body } = await answer(true, value);
					deepStrictEqual([status, body.error], [409, "sign_in_way_off"], value);
					ok(body.message?.includes("ChatGPT") && body.message.includes(button), `${language}: ${body.message}`);
				}
				deepStrictEqual(w.answers(), []);
				strictEqual((await answer(true, "Another way")).status, 200);
			}
		} finally { m.text.setServerLanguage(() => "en"); }
		const phone = world(m, null);
		await phone.svc.startLogin(CHATGPT, PHONE);
		strictEqual((await accountsApi(m, phone.svc)(false, ROUTES[0]!)).body.error, "sign_in_way_off");
		const other = world(m, null);
		await other.svc.startLogin("zgw-fake-oauth", MAC);
		other.ask("d1", ROUTES);
		strictEqual((await accountsApi(m, other.svc)(true, ROUTES[0]!)).status, 200);
		strictEqual((await accountsApi(m, world(m, null).svc)(true, ROUTES[0]!)).body.error, "prompt_gone");
		deepStrictEqual(m.api.PHONE_METHODS[CHATGPT], [METHODS[0]!]);
	} },
	{ name: "a sign-in again of a newer-way account adds the older sign-in, which takes its pin and its place, and then the old one goes", run: async (m) => {
		const before = { pinned: "default", order: ["login-2", "default", "login-3"], accounts: [newer("default"), older("login-2"), older("login-3")] };
		const w = await again(m, before, "default", { ...before, accounts: [...before.accounts, older("login-4", PERSON.toUpperCase())] });
		deepStrictEqual(w.sent("login_start", ...CHANGES), [
			["login_start", { provider: CHATGPT }],
			["account_pin", { provider: CHATGPT, name: "login-4" }],
			["account_order", { provider: CHATGPT, names: ["login-2", "login-4", "login-3"] }],
			["account_remove", { provider: CHATGPT, name: "default" }],
		]);
		deepStrictEqual(w.svc.view(MAC), { provider: CHATGPT, phase: "done", slotId: "default" });
		const log = w.logs.join("\n");
		ok(log.includes('"action":"replace","outcome":"ok"'), log);
		ok(!/@|newer-|eyJ/i.test(log), "no mail address and no token in the log");
	} },
	{ name: "a lone account without a pin or an order is replaced, and an order that doesn't name it stays", run: async (m) => {
		const alone = newer("default");
		const { name: _name, ...flat } = alone;
		const w = await again(m, flat, "default", { ...flat, accounts: [alone, older("login-2", PERSON)] });
		deepStrictEqual(w.sent(...CHANGES), [["account_remove", { provider: CHATGPT, name: "default" }]]);
		const before = { pinned: "login-2", order: ["login-2"], accounts: [newer("default"), older("login-2")] };
		const partly = await again(m, before, "default", { ...before, accounts: [...before.accounts, older("login-3", PERSON)] });
		deepStrictEqual(partly.sent(...CHANGES), [["account_remove", { provider: CHATGPT, name: "default" }]]);
		// The same person already had an older sign-in: the engine renews that one in its place.
		const both = { order: ["default", "login-2"], accounts: [newer("default"), older("login-2", PERSON)] };
		const renewed = await again(m, both, "default", { ...both, accounts: [newer("default"), older("login-2", PERSON, "renewed")] });
		deepStrictEqual(renewed.sent(...CHANGES), [["account_order", { provider: CHATGPT, names: ["login-2"] }], ["account_remove", { provider: CHATGPT, name: "default" }]]);
	} },
	{ name: "both accounts stay when the new sign-in isn't surely the same person's", run: async (m) => {
		const old = newer("default");
		const cases: Record<string, readonly [Auth, Auth]> = {
			"another person": [{ accounts: [old] }, { accounts: [old, older("login-2", "other@example.com")] }],
			"a token without a mail address": [{ accounts: [old] }, { accounts: [old, older("login-2", null)] }],
			"an old account without a mail address": [{ accounts: [newer("default", { email: undefined })] }, { accounts: [newer("default", { email: undefined }), older("login-2", null)] }],
			"an empty mail address": [{ accounts: [newer("default", { email: "" })] }, { accounts: [newer("default", { email: "" }), older("login-2", "")] }],
			"two new tokens": [{ accounts: [old] }, { accounts: [old, older("login-2", PERSON), older("login-3", PERSON)] }],
			"no new token": [{ accounts: [old, older("login-2", PERSON)] }, { accounts: [old, older("login-2", PERSON)] }],
			"only the old one renewed": [{ accounts: [old] }, { accounts: [newer("default", { access: token(PERSON) })] }],
			"an account without a token": [{ accounts: [old] }, { accounts: [old, { ...older("login-2", PERSON), access: undefined }] }],
			"a file that can't be read": [{ accounts: [old] }, {}],
		};
		for (const [name, [before, after]] of Object.entries(cases)) {
			const w = await again(m, before, "default", after);
			deepStrictEqual([w.sent(...CHANGES), w.svc.view(MAC)?.phase], [[], "done"], name);
			ok(w.logs.some((line) => line.includes('"outcome":"kept_both"')), name);
		}
	} },
	{ name: "a cancelled sign-in and an engine error leave the account before, and the error is in the log", run: async (m) => {
		const before = { pinned: "default", accounts: [newer("default")] };
		const cancelled = world(m, before);
		await cancelled.svc.startLogin(CHATGPT, { ...MAC, slotId: "default" });
		await cancelled.end(false);
		deepStrictEqual([cancelled.sent(...CHANGES), cancelled.svc.view(MAC)?.error], [[], "cancelled"]);
		const failing = world(m, before);
		failing.fails = "account_pin";
		await failing.svc.startLogin(CHATGPT, { ...MAC, slotId: "default" });
		failing.auth = { ...before, accounts: [newer("default"), older("login-2", PERSON)] };
		await failing.end(true);
		deepStrictEqual([failing.sent("account_remove"), failing.svc.view(MAC)?.phase], [[], "done"]);
		ok(failing.logs.some((line) => line.startsWith("accounts replace failed") && line.includes("the engine said no")), failing.logs.join("\n"));
	} },
	{ name: "an older-way account and another provider's are signed in again in their own place, and a new account replaces none", run: async (m) => {
		const pool = { accounts: [newer("default"), older("login-2", PERSON)] };
		const own = await again(m, pool, "login-2", { accounts: [newer("default"), older("login-2", PERSON, "renewed")] });
		deepStrictEqual(own.sent("login_start", ...CHANGES), [["login_start", { provider: CHATGPT, slotId: "login-2" }]]);
		const added = world(m, pool);
		await added.svc.startLogin(CHATGPT, MAC);
		added.auth = { accounts: [...pool.accounts, older("login-3", PERSON)] };
		await added.end(true);
		deepStrictEqual(added.sent("login_start", ...CHANGES), [["login_start", { provider: CHATGPT }]]);
		const claude = world(m, pool);
		await claude.svc.startLogin(CLAUDE, { ...MAC, slotId: "default" });
		deepStrictEqual(claude.sent("login_start", "get_provider_accounts"), [["login_start", { provider: CLAUDE, slotId: "default" }]]);
	} },
	{ name: "when every account is signed out, the newer-way ones go before the sign-in, because the engine would mix the two ways", run: async (m) => {
		const cases: readonly (readonly [string, Auth, string | undefined, readonly Call[]])[] = [
			["the one to sign in again", { ...newer("default", OUT) }, "default", [["account_remove", { provider: CHATGPT, name: "default" }], ["login_start", { provider: CHATGPT }]]],
			["another account", { accounts: [newer("default", OUT)] }, undefined, [["account_remove", { provider: CHATGPT, name: "default" }], ["login_start", { provider: CHATGPT }]]],
			["an older one beside it", { accounts: [newer("default", OUT), { ...older("login-2"), ...OUT }] }, "login-2", [["account_remove", { provider: CHATGPT, name: "default" }], ["login_start", { provider: CHATGPT, slotId: "login-2" }]]],
			["one still signed in", { accounts: [newer("default", OUT), older("login-2")] }, undefined, [["login_start", { provider: CHATGPT }]]],
		];
		for (const [name, auth, slotId, want] of cases) {
			const w = world(m, auth);
			await w.svc.startLogin(CHATGPT, { ...MAC, ...(slotId === undefined ? {} : { slotId }) });
			deepStrictEqual(w.sent("login_start", ...CHANGES), want, name);
			// The engine gives the new account the name that became free: it must not be taken for the old one and removed.
			if (want.length > 1) w.auth = older("default", PERSON, "new");
			await w.end(true);
			deepStrictEqual(w.sent("login_start", ...CHANGES), want, `${name}, at the end`);
		}
	} },
	{ name: "the usage of a newer-way account says that a new sign-in brings the limit, and no other account says so", run: async (m) => {
		const texts: string[] = [];
		try {
			for (const [language, words] of [["en", "Sign in to this account again"], ["ko", "다시 로그인하면"]] as const) {
				m.text.setServerLanguage(() => language);
				const { lines, accounts } = await usageOf(m, MIXED);
				deepStrictEqual(lines.map((line) => line.includes(words)), [true, false], lines.join("\n"));
				deepStrictEqual(accounts.map(({ state, signInAgain }) => [state, signInAgain]), [["not_shared", true], ["failed", undefined]]);
				texts.push(lines[0]!);
			}
		} finally { m.text.setServerLanguage(() => "en"); }
		ok(texts.every((line) => line.includes("https://chatgpt.com/settings/usage")), "the page with the limit is still named");
		const stays = await usageOf(m, MIXED, (clientId) => clientId === "client-default");
		deepStrictEqual([stays.lines[0]!.includes("again"), stays.accounts[0]], [false, { ...stays.accounts[0]!, state: "not_shared" }], "an account whose plan needs this sign-in");
		strictEqual(stays.accounts[0]!.signInAgain, undefined);
	} },
	{ name: "only an older-way account of the Free or Go plan is offered one more sign-in, by the exact name of the plan", run: async (m) => {
		for (const [plan, offered] of [["free", true], ["go", true], ["plus", false], ["pro", false], ["some_new_plan", false], [undefined, false], ["Free", false], ["free ", false], [["free"], false], [null, false], ["", false]] as const) {
			const w = world(m, { accounts: [older("login-2", PERSON, "1", "plus"), older("default", PERSON, "2", plan)] });
			deepStrictEqual(await w.offered(), offered ? ["default"] : [], String(plan));
			const start = accountsApi(m, w.svc).start;
			for (const trusted of [true, false]) {
				const { status, body } = await start(trusted, { provider: CHATGPT, slotId: "default", oneMore: true });
				deepStrictEqual([status, body.error], offered ? [200, undefined] : [409, "sign_in_way_off"], `${plan} ${trusted}`);
				if (offered) await w.end(false);
			}
			strictEqual(w.sent("login_start").length, offered ? 2 : 0, String(plan));
		}
		const flat = older("default", PERSON, "1", "go");
		deepStrictEqual(await world(m, flat).offered(), ["default"], "a lone account");
		deepStrictEqual(await world(m, null).offered(), []);
		const w = world(m, { accounts: [older("default", PERSON, "1", "free"), newer("login-2")] });
		const start = accountsApi(m, w.svc).start;
		for (const body of [{ provider: CHATGPT, oneMore: true }, { provider: CHATGPT, slotId: "login-2", oneMore: true }, { provider: CHATGPT, slotId: "gone", oneMore: true }, { provider: CLAUDE, slotId: "default", oneMore: true }])
			deepStrictEqual([(await start(true, body)).body.error, w.sent("login_start")], ["sign_in_way_off", []], JSON.stringify(body));
		strictEqual((await start(true, { provider: CHATGPT, slotId: "default", oneMore: "true" })).status, 200);
		w.ask("d1", ROUTES);
		deepStrictEqual(w.answers(), [["d1", ROUTES[1]]], "anything but true is an ordinary sign-in again");
	} },
	{ name: "one more sign-in goes the newer way, takes the place of the account, and is kept for the next time", run: async (m) => {
		const before = { pinned: "default", accounts: [older("default", PERSON, "1", "free"), older("login-2")] };
		const w = world(m, before);
		await w.svc.startLogin(CHATGPT, { ...MAC, slotId: "default", oneMore: true });
		w.ask("d1", ROUTES);
		deepStrictEqual([w.answers(), w.svc.view(MAC)], [[["d1", ROUTES[0]]], { provider: CHATGPT, phase: "starting", slotId: "default" }]);
		w.auth = { ...before, accounts: [...before.accounts, newer("login-3")] };
		await w.end(true);
		deepStrictEqual(w.sent("login_start", ...CHANGES), [
			["login_start", { provider: CHATGPT }], ["account_pin", { provider: CHATGPT, name: "login-3" }], ["account_remove", { provider: CHATGPT, name: "default" }],
		]);
		w.auth = { accounts: [older("login-2"), newer("login-3")] };
		deepStrictEqual(await w.offered(), []);
		deepStrictEqual([w.newerWay.has("client-login-3"), w.newerWay.has("client-login-2"), w.newerWay.has(undefined), [...w.saved.values()].join().includes("client")], [true, false, false, false]);
		// A gateway that started again still knows it: its next sign-in again keeps the way and the place.
		const later = world(m, w.auth, w.saved);
		await later.svc.startLogin(CHATGPT, { ...MAC, slotId: "login-3" });
		await later.end(true);
		deepStrictEqual(later.sent("login_start", ...CHANGES), [["login_start", { provider: CHATGPT, slotId: "login-3" }]]);
	} },
	{ name: "one more sign-in that is cancelled, or is somebody else's, leaves the account and its offer", run: async (m) => {
		const before = { accounts: [older("default", PERSON, "1", "go")] };
		for (const [success, after] of [[false, before], [true, { accounts: [...before.accounts, newer("login-2", { email: "other@example.com" })] }]] as [boolean, Auth][]) {
			const w = world(m, before);
			await w.svc.startLogin(CHATGPT, { ...MAC, slotId: "default", oneMore: true });
			w.auth = after;
			await w.end(success);
			deepStrictEqual([w.sent(...CHANGES), await w.offered(), w.saved.size], [[], ["default"], 0], String(success));
		}
	} },
	{ name: "a newer-way account whose sign-in again shows the Free plan stays, and is offered one more sign-in in its own place", run: async (m) => {
		const before = { pinned: "default", accounts: [newer("default"), older("login-2")] };
		const w = await again(m, before, "default", { ...before, accounts: [...before.accounts, older("login-3", PERSON, "3", "free")] });
		deepStrictEqual(w.sent(...CHANGES), [["account_remove", { provider: CHATGPT, name: "login-3" }]], "the sign-in that told the plan goes");
		w.auth = before;
		deepStrictEqual([await w.offered(), w.newerWay.has("client-default")], [["default"], true]);
		await w.svc.startLogin(CHATGPT, { ...MAC, slotId: "default", oneMore: true });
		await w.end(false);
		deepStrictEqual(await w.offered(), ["default"], "a cancelled one leaves the offer");
		for (const [provider, slotId] of [[CLAUDE, "default"], [CHATGPT, "login-2"]] as const) {
			await w.svc.startLogin(provider, { ...MAC, slotId });
			await w.end(true);
			deepStrictEqual(await w.offered(), ["default"], `${provider} ${slotId} is another account`);
		}
		await w.svc.startLogin(CHATGPT, { ...MAC, slotId: "default", oneMore: true });
		await w.end(true);
		deepStrictEqual([await w.offered(), w.sent("login_start").at(-1), w.sent(...CHANGES).length], [[], ["login_start", { provider: CHATGPT, slotId: "default" }], 1]);
		// Its ordinary Sign in again goes the newer way too, so it ends the offer as well.
		const plain = await again(m, before, "default", { ...before, accounts: [...before.accounts, older("login-3", PERSON, "3", "free")] });
		plain.auth = before;
		await plain.svc.startLogin(CHATGPT, { ...MAC, slotId: "default" });
		await plain.end(true);
		deepStrictEqual([plain.sent("login_start").at(-1), await plain.offered()], [["login_start", { provider: CHATGPT, slotId: "default" }], []]);
		// An older sign-in of the same person that was there before is not removed.
		const both = { accounts: [newer("default"), older("login-2", PERSON, "2", "free")] };
		const kept = await again(m, both, "default", { accounts: [newer("default"), older("login-2", PERSON, "renewed", "free")] });
		deepStrictEqual([kept.sent(...CHANGES), await kept.offered()], [[], ["default", "login-2"]]);
	} },
	{ name: "the notes of newer-way accounts stay few, and an account is noted once", run: async (m) => {
		const { newerWay, saved } = world(m, null);
		for (let at = 0; at < 60; at++) newerWay.add(`client-${at}`);
		newerWay.add("client-59");
		newerWay.add(undefined);
		deepStrictEqual([(JSON.parse([...saved.values()][0]!) as string[]).length, newerWay.has("client-9"), newerWay.has("client-10"), newerWay.has("client-59")], [50, false, true, true]);
	} },
];

export const NEWER_WAY_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the engine's two questions reach the user again, and the newer way can be picked", run: async (m) => {
		const w = world(m, null);
		await w.svc.startLogin(CHATGPT, MAC);
		w.ask("d1", ROUTES);
		deepStrictEqual(w.svc.view(MAC)?.prompt?.options, ROUTES);
		strictEqual((await accountsApi(m, w.svc)(true, ROUTES[0]!)).status, 200);
		deepStrictEqual(w.answers(), [["d1", ROUTES[0]]]);
		w.ask("d2", METHODS);
		deepStrictEqual(w.svc.view(MAC)?.prompt?.options, METHODS);
		deepStrictEqual(m.api.PHONE_METHODS[CHATGPT], [ROUTES[0]!, METHODS[0]!]);
	} },
	{ name: "a newer-way account is signed in again in its own place, signed out or not", run: async (m) => {
		for (const more of [{}, OUT]) {
			const w = world(m, { accounts: [newer("default", more)] });
			await w.svc.startLogin(CHATGPT, { ...MAC, slotId: "default" });
			await w.end(true);
			deepStrictEqual(w.sent("login_start", ...CHANGES), [["login_start", { provider: CHATGPT, slotId: "default" }]]);
		}
	} },
	{ name: "the usage promises no limit after a new sign-in", run: async (m) => {
		const { lines, accounts } = await usageOf(m, MIXED);
		ok(!lines[0]!.includes("again") && lines[0]!.includes("https://chatgpt.com/settings/usage"), lines.join("\n"));
		deepStrictEqual(accounts.map(({ state, signInAgain }) => [state, signInAgain]), [["not_shared", undefined], ["failed", undefined]]);
	} },
];
