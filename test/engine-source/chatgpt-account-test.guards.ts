import { AssertionError, deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { patchFile } from "../fixtures/engine-source.ts";
import { call, connect, fn, loadConnection, type Connection, type ConnectOptions, type Loose, type Modules } from "../fixtures/engine-source-connection.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 889: `test_provider_account` takes a ChatGPT account, too. The guards send the command to a real engine session, with the
// accounts in a real auth.json. Only OpenAI's three addresses are fake: a server on 127.0.0.1 that reads what the engine sends.
const NAME = "chatgpt-account-test";
const TEST = "core/extensions/builtin/anthropic-subscription/claude-cli-account-test.ts";
const STATE = "core/credential-pool/state-store.ts";
const CHATGPT = "chatgpt-subscription";
const LEGACY = "chatgpt.com/backend-api/codex/responses";
const SIWC = "api.openai.com/v1/responses";
const RENEWALS = ["auth.openai.com/oauth/token", "auth.openai.com/api/accounts/oauth/token"];
const DAY = 24 * 60 * 60_000;

export type { Modules };
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> => loadConnection(src, root, NAME, [TEST, STATE], options);

const jwt = (claims: object): string => ["x", Buffer.from(JSON.stringify(claims)).toString("base64url"), "y"].join(".");
const accessOf = (account: string, issue = 1): string => jwt({ jti: issue, email: `${account}@example.com`, "https://api.openai.com/auth": { chatgpt_account_id: `fake-id-${account}` } });
const refreshOf = (account: string, issue = 1): string => `fake-refresh-${account}-${issue}`;
type Slot = Loose & { readonly name: string };
/** An account signed in the old way, and one signed in with "Continue with ChatGPT". */
const legacy = (name: string, more: Loose = {}): Slot => ({ name, source: "login", access: accessOf(name), refresh: refreshOf(name), expires: Date.now() + 30 * DAY, ...more });
const siwc = (name: string, more: Loose = {}): Slot => legacy(name, {
	route: "siwc", clientId: "fake-client", issuer: "https://auth.example.com", subject: `fake-subject-${name}`, scopes: ["chatgpt.tokens.use.direct"], planUsageEnabled: true, ...more,
});
/** The stored credential of a pool: its flat fields are the first account's. */
const pool = (accounts: readonly Slot[], more: Loose = {}): Loose => {
	const { name: _name, source: _source, ...first } = accounts[0]!;
	return { type: "oauth", ...first, accounts, ...more };
};

interface Seen { readonly to: string; readonly headers: Readonly<Record<string, string>>; readonly body: Loose }
interface Check { readonly model: string; readonly outcome: string; readonly reason?: string; readonly status?: number; readonly at: number }
type Answer = (seen: Seen) => Response | Promise<Response>;

const PRIVATE = "fake words of the provider about person@example.com";
const events = (...list: readonly object[]): Response =>
	new Response(list.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream", "x-codex-primary-used-percent": "42", "x-codex-primary-window-minutes": "300" } });
const message = (status: string, content: readonly object[]) => ({ type: "message", id: "msg_1", role: "assistant", status, content });
const answersOk: Answer = () => events(
	{ type: "response.created", response: { id: "resp_1" } },
	{ type: "response.output_item.added", output_index: 0, item: message("in_progress", []) },
	{ type: "response.content_part.added", output_index: 0, content_index: 0, item_id: "msg_1", part: { type: "output_text", text: "", annotations: [] } },
	{ type: "response.output_text.delta", output_index: 0, content_index: 0, item_id: "msg_1", delta: "OK" },
	{ type: "response.output_item.done", output_index: 0, item: message("completed", [{ type: "output_text", text: "OK", annotations: [] }]) },
	{ type: "response.completed", response: { id: "resp_1", status: "completed", usage: { input_tokens: 5, output_tokens: 1, total_tokens: 6, input_tokens_details: { cached_tokens: 0 } } } },
);
const refuses = (status: number, error: Loose): Answer => () => Response.json({ error: { message: PRIVATE, ...error } }, { status });
const spent = refuses(429, { type: "usage_limit_reached", plan_type: "plus", resets_in_seconds: 3600 });
const renews = (account: string): Answer => () => Response.json({ access_token: accessOf(account, 2), refresh_token: refreshOf(account, 2), expires_in: 864_000, scope: "chatgpt.tokens.use.direct" });

interface Rig {
	readonly c: Connection;
	readonly m: Modules;
	/** What reached the fake addresses; `tried` also has what failed before it got there. */
	readonly seen: Seen[];
	readonly tried: string[];
	/** The answer of an address, else a plain "OK". */
	readonly answers: Map<string, Answer>;
	/** Takes the place of the network. */
	readonly net: { fetch?: (signal: AbortSignal | null | undefined) => Promise<Response> };
	/** The whole answer to the command, and the check in it. */
	readonly test: (name: string, provider?: string) => Promise<Loose>;
	readonly check: (name: string) => Promise<Check>;
	/** One message on the account the engine picks, as a conversation sends it. */
	readonly turn: () => Promise<void>;
	/** What every file of the agent folder holds, by its name. */
	readonly files: () => Readonly<Record<string, unknown>>;
	readonly printed: string[];
}

function rigged(accounts: Loose | undefined, run: (r: Rig) => Promise<void>, options: ConnectOptions = {}): (m: Modules) => Promise<void> {
	return async (m) => {
		const seen: Seen[] = [], tried: string[] = [], printed: string[] = [];
		const answers = new Map<string, Answer>(), net: Rig["net"] = {};
		const server = Bun.serve({
			port: 0, hostname: "127.0.0.1", idleTimeout: 0,
			async fetch(request) {
				const raw = new Uint8Array(await request.arrayBuffer());
				const text = new TextDecoder().decode(request.headers.get("content-encoding") === "zstd" ? Bun.zstdDecompressSync(raw) : raw);
				const to = new URL(request.url).pathname.slice(1);
				const entry = { to, headers: Object.fromEntries(request.headers), body: text.startsWith("{") ? JSON.parse(text) as Loose : Object.fromEntries(new URLSearchParams(text)) };
				seen.push(entry);
				return await (answers.get(to) ?? answersOk)(entry);
			},
		});
		const real = { fetch: globalThis.fetch, WebSocket: globalThis.WebSocket };
		const consoles = ["log", "info", "warn", "error", "debug"] as const;
		const written = consoles.map((name) => console[name]);
		const c = await connect(m, { ...options, accountFiles: true, auth: accounts === undefined ? {} : { [CHATGPT]: accounts } });
		globalThis.fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
			const url = new URL(input instanceof Request ? input.url : String(input));
			const to = url.host + url.pathname;
			tried.push(to);
			if (![LEGACY, SIWC, ...RENEWALS].includes(to)) throw new AssertionError({ message: `the engine asked ${to}` });
			return await (net.fetch?.(init?.signal) ?? real.fetch(`http://127.0.0.1:${server.port}/${to}`, init));
		}, { preconnect: () => {} });
		globalThis.WebSocket = class { constructor(url: string) { tried.push(`socket ${new URL(url).host}`); throw new Error("no socket here"); } } as unknown as typeof WebSocket;
		for (const name of consoles) console[name] = (...args: unknown[]) => { printed.push(args.map(String).join(" ")); };
		const test: Rig["test"] = (name, provider = CHATGPT) => c.send({ type: "test_provider_account", provider, name });
		try {
			// The first look at the accounts makes the empty file of their health.
			await c.data({ type: "get_provider_accounts", provider: CHATGPT });
			await run({
				c, m, seen, tried, answers, net, test, printed,
				check: async (name) => {
					const response = await test(name);
					ok(response.success === true, `refused: ${String(response.error)}`);
					return (response.data as { check: Check }).check;
				},
				turn: async () => {
					const answer = call(c.modelRuntime, "completeSimple", lightest(c), { messages: [{ role: "user", content: "Reply with OK", timestamp: 1 }] }, { maxRetries: 0, transport: "sse" });
					await (answer as Promise<unknown>);
				},
				files: () => Object.fromEntries(readdirSync(c.agentDir).filter((name) => /\.jsonl?$/.test(name)).map((name) => {
					const text = readFileSync(join(c.agentDir, name), "utf8");
					return [name, name.endsWith("l") ? text : JSON.parse(text)];
				})),
			});
		} finally {
			Object.assign(globalThis, real);
			consoles.forEach((name, at) => { console[name] = written[at]!; });
			await c.close();
			await server.stop(true);
		}
	};
}

interface Model { readonly id: string; readonly upstreamModelId?: string; readonly cost: { readonly output: number } }
/** The model with the lowest price on the engine's own list. */
const lightest = (c: Connection): Model => (call(c.modelRuntime, "getModels", CHATGPT) as Model[]).filter((model) => model.upstreamModelId === undefined).reduce((a, b) => b.cost.output < a.cost.output ? b : a);
const result = ({ outcome, reason, status }: Check) => ({ outcome, reason, status });
const bearer = (entry: Seen | undefined): string | undefined => entry?.headers.authorization?.replace("Bearer ", "");
const stored = (files: Readonly<Record<string, unknown>>): Loose => (files["auth.json"] as Record<string, Loose>)[CHATGPT]!;
/** "team-a" is what a conversation takes: first in the order, and pinned. */
const TWO = pool([legacy("team-a"), legacy("spare")], { pinned: "team-a", order: ["team-a", "spare"] });
const HEALTH = "credential-pool-state.json";
/** What the engine holds against the accounts. */
const health = (r: Rig): string => JSON.stringify((r.files()[HEALTH] as { providers: object }).providers);

/** What fails on the engine without the patch. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "one request goes out, on the chosen account and not on the pinned first one, and it is a turn's own request",
		run: rigged(TWO, async (r) => {
			const before = r.files();
			const check = await r.check("spare");
			deepStrictEqual({ ...check, at: 0 }, { model: lightest(r.c).id, outcome: "ok", at: 0 });
			ok(Math.abs(Date.now() - check.at) < DAY, "the time of the test");
			deepStrictEqual(r.tried, [LEGACY]);
			deepStrictEqual([bearer(r.seen[0]), r.seen[0]!.headers["chatgpt-account-id"]], [accessOf("spare"), "fake-id-spare"]);
			deepStrictEqual([r.seen[0]!.body.model, r.seen[0]!.body.stream, r.seen[0]!.body.input], [check.model, true, [{ role: "user", content: [{ type: "input_text", text: "Reply with OK" }] }]]);
			deepStrictEqual(r.files(), before, "no pin, order, sign-in, block or check is written");
			// The same message as a turn on that account.
			await r.c.data({ type: "account_pin", provider: CHATGPT, name: "spare" });
			await r.turn();
			const shape = ({ to, headers, body }: Seen) => ({ to, body, headers: Object.fromEntries(Object.entries(headers).filter(([name]) => !["x-client-request-id", "session-id", "session_id"].includes(name))) });
			deepStrictEqual(shape(r.seen[0]!), shape(r.seen[1]!));
		}),
	},
	{
		name: "an account signed in with Continue with ChatGPT is tested at the address of its own turns",
		run: rigged(pool([legacy("team-a"), siwc("spare")], { pinned: "team-a" }), async (r) => {
			deepStrictEqual(result(await r.check("spare")), { outcome: "ok", reason: undefined, status: undefined });
			deepStrictEqual(r.tried, [SIWC]);
			deepStrictEqual([bearer(r.seen[0]), r.seen[0]!.body.model], [accessOf("spare"), lightest(r.c).id]);
		}),
	},
	{
		name: "a blocked account is asked itself: its limit is the answer, no other account takes over, and its block stays as it was",
		run: rigged(pool([legacy("spare"), legacy("team-a")], { pinned: "spare" }), async (r) => {
			r.answers.set(LEGACY, (seen) => bearer(seen) === accessOf("spare") ? spent(seen) : answersOk(seen));
			await r.turn();
			deepStrictEqual(r.seen.map(bearer), [accessOf("spare"), accessOf("team-a")], "a conversation goes on with the other account and blocks this one");
			const before = r.files();
			ok(health(r).includes("rate_limit"), "the block is recorded");
			deepStrictEqual(result(await r.check("spare")), { outcome: "failed", reason: "rate_limit", status: 429 });
			r.answers.delete(LEGACY);
			deepStrictEqual(result(await r.check("spare")), { outcome: "ok", reason: undefined, status: undefined });
			deepStrictEqual(r.seen.slice(2).map(bearer), [accessOf("spare"), accessOf("spare")]);
			deepStrictEqual(r.files(), before);
			const listed = (await r.c.data({ type: "get_provider_accounts", provider: CHATGPT })).accounts as Loose[];
			deepStrictEqual(listed.map(({ name, blocked, pinned }) => [name, blocked, pinned]), [["spare", true, true], ["team-a", false, false]]);
		}),
	},
	{
		name: "each refusal and fault is one attempt with its own reason, and blocks nothing",
		run: rigged(TWO, async (r) => {
			const before = r.files();
			const cases: readonly (readonly [Answer, string, number])[] = [
				[refuses(401, { code: "token_invalidated" }), "auth_error", 401], [spent, "rate_limit", 429], [refuses(402, { message: "Payment required" }), "billing", 402],
				[refuses(500, {}), "unavailable", 500], [refuses(503, { code: "server_is_overloaded" }), "unavailable", 503], [refuses(400, { code: "invalid_request_error" }), "other", 400],
			];
			for (const [answer, reason, status] of cases) {
				r.answers.set(LEGACY, answer);
				r.tried.length = 0;
				deepStrictEqual(result(await r.check("spare")), { outcome: "failed", reason, status });
				deepStrictEqual(r.tried, [LEGACY], reason);
			}
			r.tried.length = 0;
			r.net.fetch = () => Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) }));
			deepStrictEqual(result(await r.check("spare")), { outcome: "failed", reason: "unavailable", status: undefined });
			deepStrictEqual(r.tried, [LEGACY]);
			deepStrictEqual(r.files(), before);
		}),
	},
	{
		name: "an answer that ends with an error after its start is a failed test",
		run: rigged(TWO, async (r) => {
			r.answers.set(LEGACY, () => events({ type: "response.created", response: { id: "resp_1" } }, { type: "response.failed", response: { id: "resp_1", status: "failed", error: { code: "server_error", message: PRIVATE } } }));
			strictEqual((await r.check("spare")).outcome, "failed");
			strictEqual(r.tried.length, 1);
		}),
	},
	{
		name: "a sign-in that ran out is renewed as for a turn, for this account only",
		run: async (m) => {
			for (const [make, address, renewal] of [[legacy, LEGACY, RENEWALS[0]!], [siwc, SIWC, RENEWALS[1]!]] as const)
				await rigged(pool([legacy("team-a"), make("spare", { expires: 1 })], { pinned: "team-a" }), async (r) => {
					r.answers.set(renewal, renews("spare"));
					const before = stored(r.files());
					strictEqual((await r.check("spare")).outcome, "ok");
					deepStrictEqual(r.tried, [renewal, address]);
					deepStrictEqual([r.seen[0]!.body.refresh_token, bearer(r.seen[1])], [refreshOf("spare"), accessOf("spare", 2)]);
					const after = stored(r.files());
					const [first, second] = after.accounts as Slot[];
					deepStrictEqual([first, after.pinned], [(before.accounts as Slot[])[0], "team-a"]);
					deepStrictEqual([second!.access, second!.refresh], [accessOf("spare", 2), refreshOf("spare", 2)]);
				})(m);
		},
	},
	{
		name: "an account that has to sign in again says so without a model request, and nobody else is asked",
		run: async (m) => {
			for (const [make, renewal] of [[legacy, RENEWALS[0]!], [siwc, RENEWALS[1]!]] as const) await rigged(pool([legacy("team-a"), make("spare", { expires: 1 })]), async (r) => {
				r.answers.set(renewal, () => Response.json({ error: "invalid_grant", error_description: PRIVATE }, { status: 400 }));
				const failed = { outcome: "failed", reason: "needs_sign_in", status: undefined };
				deepStrictEqual(result(await r.check("spare")), failed);
				deepStrictEqual(r.tried, [renewal]);
				strictEqual(health(r), "{}", "no block is recorded");
			})(m);
			await rigged(pool([legacy("team-a"), siwc("spare", { signedOut: true, access: "", refresh: "" })]), async (r) => {
				deepStrictEqual(result(await r.check("spare")), { outcome: "failed", reason: "needs_sign_in", status: undefined });
				deepStrictEqual(r.tried, []);
			})(m);
		},
	},
	{
		name: "an account whose sign-in leaves out the plan's usage says so without a request",
		run: rigged(pool([legacy("team-a"), siwc("spare", { planUsageEnabled: false, scopes: [] })]), async (r) => {
			deepStrictEqual(result(await r.check("spare")), { outcome: "failed", reason: "entitlement", status: undefined });
			deepStrictEqual(r.tried, []);
		}),
	},
	{
		name: "a test ends at its time limit, also while a renewal hangs that hears no abort",
		run: async (m) => {
			for (const [expires, address] of [[Date.now() + DAY, LEGACY], [1, RENEWALS[0]!]] as const) await rigged(pool([legacy("spare", { expires })]), async (r) => {
				const limits: number[] = [], limit = new AbortController(), arrived = Promise.withResolvers<void>();
				const timeout = AbortSignal.timeout;
				AbortSignal.timeout = (ms) => { limits.push(ms); return limit.signal; };
				let request: AbortSignal | null | undefined;
				r.net.fetch = (signal) => { request = signal; arrived.resolve(); return new Promise<never>(() => {}); };
				try {
					const checked = r.check("spare");
					await Promise.race([arrived.promise, checked]);
					limit.abort(new DOMException("too late", "TimeoutError"));
					deepStrictEqual(result(await checked), { outcome: "failed", reason: "timeout", status: undefined });
					// A renewal has a shorter limit of its own.
					deepStrictEqual([r.tried, limits[0]], [[address], 60_000]);
					if (address === LEGACY) strictEqual(request?.aborted, true, "the request ends with the test");
				} finally { AbortSignal.timeout = timeout; }
			})(m);
		},
	},
	{
		name: "no token, account ID, address or word of the provider is in the answer, in what the engine prints or in a file beside the sign-ins",
		run: rigged(pool([siwc("team-a", { expires: 1 }), legacy("spare")]), async (r) => {
			r.answers.set(RENEWALS[1]!, () => Response.json({ error: "invalid_grant", error_description: PRIVATE }, { status: 400 }));
			await r.check("team-a");
			for (const answer of [answersOk, spent, refuses(401, {}), refuses(500, {})]) {
				r.answers.set(LEGACY, answer);
				await r.check("spare");
			}
			const { "auth.json": _signIns, ...beside } = r.files();
			const told = JSON.stringify([r.c.records, r.printed, beside]);
			for (const secret of [accessOf("team-a"), accessOf("spare"), "fake-refresh", "fake-id", "fake-client", "fake-subject", "@example.com", "fake words"]) ok(!told.includes(secret), secret);
		}),
	},
	{
		name: "the list marks each ChatGPT sign-in, and exactly those are tested",
		run: rigged(pool([legacy("team-a"), siwc("spare"), siwc("old", { signedOut: true, access: "", refresh: "" }), { name: "key", source: "login", key: "fake-key" }]), async (r) => {
			const listed = (await r.c.data({ type: "get_provider_accounts", provider: CHATGPT })).accounts as Loose[];
			deepStrictEqual(listed.map(({ name, testable }) => [name, testable]), [["team-a", true], ["spare", true], ["old", true], ["key", undefined]]);
			for (const [name, error] of [["key", "unsupported_account"], ["nobody", "unknown_account"]] as const) {
				const refused = await r.test(name);
				deepStrictEqual([refused.success, refused.error], [false, error]);
			}
			deepStrictEqual(r.tried, []);
		}),
	},
	{
		name: "the lightest model of the list is taken: no faster twin of it, none without a price, and none that a limit of the account binds",
		run: rigged(pool([legacy("spare")]), async (r) => {
			const model = (id: string, output: number, more: Loose = {}) => ({ id, cost: { output }, ...more });
			const list = [model("large", 9), model("small-fast", 1, { upstreamModelId: "small" }), model("new", 0), model("middle", 3), model("small", 2)];
			const chosen = async () => {
				const asked: string[] = [];
				const runtime = { getModels: (provider: string) => provider === CHATGPT ? list : [], completeOnAccount: async (picked: { id: string }) => { asked.push(picked.id); return { stopReason: "stop" }; } };
				const check = await fn(r.m.at(TEST), "testChatGptAccount")({ storage: r.c.authStorage, runtime, name: "spare" }) as Check;
				deepStrictEqual([asked, check.outcome], [[check.model], "ok"]);
				return check.model;
			};
			strictEqual(await chosen(), "small");
			deepStrictEqual(list.map(({ id }) => id), ["large", "small-fast", "new", "middle", "small"], "the engine's list keeps its order");
			const states = new (r.m.at(STATE).CredentialSlotRepository as new (path: string) => { mutateSlotState(...args: unknown[]): Promise<unknown>; storedSlotRevisions(...args: unknown[]): Promise<{ account: string }> })(join(r.c.agentDir, HEALTH));
			const { account } = await states.storedSlotRevisions(CHATGPT, "spare", { access: accessOf("spare"), refresh: refreshOf("spare") });
			const bind = (...ids: string[]) => states.mutateSlotState(CHATGPT, "stored", "spare", () => ({ credentialRevision: account, modelBlocks: Object.fromEntries(ids.map((id) => [id, { blockedUntil: Date.now() + DAY }])) }));
			await bind("small");
			strictEqual(await chosen(), "middle");
			await bind("small", "middle", "large");
			strictEqual(await chosen(), "small", "with every model bound the limit itself is the answer");
		}),
	},
];

/** What must stay as it is. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a turn on ChatGPT still goes on with the next account and records the block",
		run: rigged(TWO, async (r) => {
			r.answers.set(LEGACY, (seen) => bearer(seen) === accessOf("team-a") ? spent(seen) : answersOk(seen));
			await r.turn();
			deepStrictEqual(r.seen.map(bearer), [accessOf("team-a"), accessOf("spare")]);
			ok(health(r).includes("rate_limit"));
		}),
	},
	{
		name: "the test of a Claude account and of any other provider is refused as before",
		run: rigged(TWO, async (r) => {
			const claude = "anthropic-subscription";
			await (call(r.c.authStorage, "modify", claude, async () => ({ type: "oauth", access: "claude-managed", refresh: "claude-managed", expires: 1, accounts: [
				{ name: "out", source: "login", store: "claude-cli", dirId: "a".repeat(32), signInRequired: "login_expired" },
			] })) as Promise<unknown>);
			for (const [provider, name, error] of [[claude, "nobody", "unknown_account"], [claude, "out", "needs_sign_in"], ["xai", "default", "unsupported_provider"]] as const) {
				const refused = await r.test(name, provider);
				deepStrictEqual([refused.success, refused.error], [false, error], `${provider} ${name}`);
			}
			const listed = (await r.c.data({ type: "get_provider_accounts", provider: claude })).accounts as Loose[];
			ok(listed.length > 0 && listed.every((account) => !("testable" in account)));
			deepStrictEqual(r.tried, []);
		}),
	},
];

export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

const line = (anchor: string, lines = 1): MutationRegion => ({ file: patchFile("senpi", NAME), anchor, lines });
/** The code lines of the patch's added text that decide something. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	line("+							...(usable.has(slot.name) ? { testable"),
	line("+	const status = readProviderDiagnostic(error)?.httpStatus;", 9),
	line("+	if (account === undefined) throw", 8),
	line("+		outcome: failure === undefined"),
	line("+	if (account.signedOut === true) return finish", 3),
	line("+			input.runtime.completeOnAccount(", 2),
	line('+		if (answer.stopReason !== "error"'),
	line("+		return finish(deadline.aborted"),
	line("+		const options: ModelsSimpleStreamOptions = { signal", 2),
	line("+						command.provider === CHATGPT_SUBSCRIPTION_PROVIDER_ID"),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "account-not-named", pattern: /\{ slotName \}/g, replace: () => "{}" },
	{ name: "sent-again", pattern: /maxRetries: 0/g, replace: () => "maxRetries: 1" },
	{ name: "socket-first", pattern: /transport: "sse"/g, replace: () => 'transport: "auto"' },
	{ name: "unpriced-model", pattern: /cost\.output > 0/g, replace: () => "cost.output >= 0" },
	{ name: "heaviest-model", pattern: /a\.cost\.output - b\.cost\.output/g, replace: () => "b.cost.output - a.cost.output" },
	{ name: "limits-of-the-account-ignored", pattern: /accountCanServe\(account, candidate\.id, Date\.now\(\)\)/g, replace: () => "true" },
	{ name: "another-reason", pattern: /"(?:unavailable|other|needs_sign_in|billing|entitlement|timeout|failed|ok)"/g, replace: () => '"mutated"' },
	{ name: "without-time-limit", pattern: /(?<=^\+\t\t\t)deadline,$/g, replace: () => "undefined," },
	{ name: "request-outlives-the-test", pattern: /context, deadline\)/g, replace: () => "context, new AbortController().signal)" },
	{ name: "another-time-limit", pattern: /AbortSignal\.timeout\(CONNECTION_TEST_TIMEOUT_MS\)/g, replace: () => "AbortSignal.timeout(CONNECTION_TEST_TIMEOUT_MS * 10)" },
];
