import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ApiModule from "../../src/usage-api.ts";
import type * as UsageModule from "../../src/usage.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// GET /api/usage and the reader it shares with `/usage`. Tokens, names and accounts are made up; no request leaves the test.
export interface Modules {
	readonly usage: typeof UsageModule;
	readonly api: typeof ApiModule;
}

const NOW = Date.parse("2026-12-29T09:00:00Z");
const LATER = NOW + 3_600_000;
const WEEK_END = "2027-01-02T00:00:00.000Z";
const MAIL = "someone@example.com";
const ENDPOINTS = { claude: "fake://claude", codex: "fake://codex", xai: "fake://xai", kimi: "fake://kimi" };
const CLAUDE_BODY = { limits: [
	{ kind: "session", percent: 12, resets_at: "2026-12-29T12:00:00Z" },
	{ kind: "weekly_scoped", percent: 58, resets_at: WEEK_END, scope: { model: { display_name: "Fable" } } },
] };
const CODEX_BODY = { rate_limit: { primary_window: { used_percent: 25, limit_window_seconds: 604_800, reset_at: Date.parse(WEEK_END) / 1000 } } };

/** ChatGPT's answer for an account whose limit of [seconds] resets at [resetsAt] (ms). */
const limitOf = (used: number, resetsAt: number, seconds = 18_000) => Response.json({ rate_limit: { primary_window: { used_percent: used, limit_window_seconds: seconds, reset_at: resetsAt / 1000 } } });

type ReaderDeps = ConstructorParameters<typeof UsageModule.UsageReader>[0];
type Respond = (kind: string, token: string) => Response | Promise<Response>;

const usual: Respond = (kind) => Response.json(kind === "claude" ? CLAUDE_BODY : CODEX_BODY);
const account = (name: string, more: object = {}) => ({ name, access: `token-${name}`, expires: LATER, ...more });

interface World {
	readonly reader: UsageModule.UsageReader;
	readonly asked: string[];
	readonly auth: (value: unknown) => void;
	/** What the engine noted about its accounts (credential-pool-state.json). */
	readonly pool: (value: unknown) => void;
	readonly get: (method?: string) => Promise<{ status: number; body: any; cache: string | null }>;
	/** Later replies of the providers, and the clock. */
	respond: Respond;
	now: number;
}

async function withReader(m: Modules, auth: unknown, run: (world: World) => Promise<void>, deps: Partial<ReaderDeps> = {}): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-usage-api-"));
	const write = (value: unknown) => writeFileSync(join(dir, "auth.json"), typeof value === "string" ? value : JSON.stringify(value));
	try {
		if (auth !== undefined) write(auth);
		const asked: string[] = [];
		const fetchFake = (async (url: string, init: RequestInit) => {
			const token = (init.headers as Record<string, string>).Authorization!.replace("Bearer ", "");
			asked.push(token);
			return world.respond(url.replace("fake://", ""), token);
		}) as unknown as typeof fetch;
		const reader = new m.usage.UsageReader({ dir, inContainer: false, endpoints: ENDPOINTS, fetch: fetchFake, now: () => world.now, ...deps });
		const world: World = {
			reader, asked, auth: write, pool: (value) => writeFileSync(join(dir, "credential-pool-state.json"), JSON.stringify(value)), respond: usual, now: NOW,
			get: async (method = "GET") => {
				const response = await m.api.handleUsage(new Request("http://localhost/api/usage", { method }), reader);
				return { status: response.status, body: await response.json(), cache: response.headers.get("cache-control") };
			},
		};
		await run(world);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const numbers = (body: { accounts: ApiModule.UsageAccountView[] }) => body.accounts.map(({ provider, number, name }) => `${provider} ${number} ${name}`);
const states = (body: { accounts: { name: string; state: string }[] }) => body.accounts.map(({ name, state }) => [name, state]);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the answer has every Claude and ChatGPT account, numbered per provider", run: (m) => withReader(m, {
		"anthropic-subscription": { pinned: "work", accounts: [account("work"), account(MAIL)] },
		xai: { access: "token-xai" },
		"chatgpt-subscription": account("default"),
		"claude-sdk-oauth": account("old"),
	}, async ({ get }) => {
		const answer = await get();
		const readAt = "2026-12-29T09:00:00.000Z";
		const claude = [
			{ label: "5h", model: null, seconds: 18_000, usedPercent: 12, resetsAt: "2026-12-29T12:00:00.000Z" },
			{ label: "7d fable", model: "fable", seconds: 604_800, usedPercent: 58, resetsAt: WEEK_END },
		];
		deepStrictEqual(answer, { status: 200, cache: "no-store", body: { accounts: [
			{ provider: "claude", number: 1, name: "work", pinned: true, state: "ok", windows: claude, readAt, lastUsedAt: null },
			{ provider: "claude", number: 2, name: "Account 2", pinned: false, state: "ok", windows: claude, readAt, lastUsedAt: null },
			{ provider: "chatgpt", number: 1, name: "default", pinned: false, state: "ok", windows: [{ label: "7d", model: null, seconds: 604_800, usedPercent: 25, resetsAt: WEEK_END }], readAt, lastUsedAt: null },
			{ provider: "claude", number: 3, name: "default", pinned: false, state: "ok", windows: claude, readAt, lastUsedAt: null },
		], readAt } });
	}) },
	{ name: "a refused look shows the last windows with the time of that earlier look, and fails without any", run: (m) => withReader(m,
		{ "chatgpt-subscription": { accounts: [account("a")] } }, async (world) => {
			await world.get();
			world.auth({ "chatgpt-subscription": { accounts: [account("a"), account("b")] } });
			world.now += 1_800_000;
			world.respond = () => new Response(null, { status: 429 });
			const { body } = await world.get();
			deepStrictEqual(body.accounts.map((row: ApiModule.UsageAccountView) => [row.name, row.state, row.readAt, row.windows.map((window) => window.usedPercent)]),
				[["a", "stale", "2026-12-29T09:00:00.000Z", [25]], ["b", "failed", null, []]]);
			strictEqual(body.readAt, "2026-12-29T09:30:00.000Z");
		}) },
	{ name: "an account says when a session last used it, as the engine's account pool notes it", run: (m) => withReader(m,
		{ "anthropic-subscription": { accounts: [account("a"), account("b")] } }, async (world) => {
			const slot = (at: string) => ({ lanes: { main: { slots: { b: { lastSuccessAt: Date.parse(at) } } }, child: { slots: { b: { lastSuccessAt: Date.parse("2026-12-29T07:00:00Z") } } } } });
			world.pool({ providers: { "anthropic-subscription": slot("2026-12-29T08:30:00Z"), "chatgpt-subscription": slot("2026-12-29T08:59:00Z") } });
			const { body } = await world.get();
			deepStrictEqual(body.accounts.map((row: ApiModule.UsageAccountView) => [row.name, row.lastUsedAt]), [["a", null], ["b", "2026-12-29T08:30:00.000Z"]]);
		}) },
	{ name: "each way to have no windows has its state, and nothing private is in the answer", run: (m) => withReader(m, {
		"chatgpt-subscription": { accountId: "acct-private", accounts: [
			account("shared-not", { route: "siwc" }), account("ended", { expires: NOW }), account("unrenewed", { expires: NOW }), account("no-token", { access: "" }), account("broken"), account(MAIL),
		] },
	}, async (world) => {
		world.respond = (_kind, token) => token.includes("broken") ? new Response("private provider message", { status: 500 }) : usual("codex", token);
		const { body } = await world.get();
		deepStrictEqual(states(body), [["shared-not", "not_shared"], ["ended", "sign_in"], ["unrenewed", "failed"], ["no-token", "failed"], ["broken", "failed"], ["Account 6", "ok"]]);
		deepStrictEqual(body.accounts.map((row: ApiModule.UsageAccountView) => row.signInAgain), [true, undefined, undefined, undefined, undefined, undefined]);
		const text = JSON.stringify(body);
		for (const secret of ["token-", "acct-private", MAIL, "private provider message", "HTTP 500", "sign in again"]) ok(!text.includes(secret), secret);
	}, { engineLook: async () => ({ accounts: [], signInNeeded: ["ended"] }) }) },
	{ name: "windows the engine read have their length too", run: (m) => withReader(m, {
		"anthropic-subscription": account("c", { expires: NOW }), "chatgpt-subscription": account("g", { expires: NOW }),
	}, async ({ get }) => {
		const { body } = await get();
		deepStrictEqual(body.accounts.map((row: ApiModule.UsageAccountView) => row.windows.map((window) => [window.label, window.model, window.seconds, window.usedPercent])), [
			[["5h", null, 18_000, 1], ["7d", null, 604_800, 2], ["7d opus", "opus", 604_800, 3], ["other", null, null, 4]],
			[["30d", null, 2_592_000, 5], ["7d", null, null, 6]],
		]);
	}, { engineLook: async (provider) => ({ accounts: [{ provider, account: "default", windows: provider === "anthropic-subscription"
		? [{ label: "5h", usedPercent: 1 }, { label: "7d", usedPercent: 2 }, { label: "7d opus", usedPercent: 3 }, { label: "other", usedPercent: 4 }]
		: [{ label: "30d", usedPercent: 5, windowMinutes: 43_200 }, { label: "7d", usedPercent: 6 }] }] }) }) },
	{ name: "no auth.json, no account, a broken one, a container and another method", run: async (m) => {
		const empty = { status: 200, cache: "no-store", body: { accounts: [], readAt: "2026-12-29T09:00:00.000Z" } };
		await withReader(m, undefined, async (world) => {
			deepStrictEqual(await world.get(), empty);
			world.auth("{broken");
			deepStrictEqual(await world.get(), { status: 503, cache: "no-store", body: { error: "auth_unreadable" } });
			world.auth({});
			deepStrictEqual(await world.get(), empty, "neither answer above is remembered");
		});
		await withReader(m, {}, async ({ get }) => deepStrictEqual(await get(), { status: 503, cache: "no-store", body: { error: "usage_unavailable" } }), { inContainer: true });
		await withReader(m, { "chatgpt-subscription": account("a") }, async ({ get, asked }) => {
			deepStrictEqual(await get("POST"), { status: 405, cache: "no-store", body: { error: "method_not_allowed" } });
			deepStrictEqual(asked, []);
		});
	} },
	{ name: "the route gives an answer up to ten minutes old again; /usage always looks and refreshes it", run: (m) => withReader(m, { "chatgpt-subscription": account("a") }, async (world) => {
		const report = m.usage.createUsageReport(world.reader, "UTC");
		await world.get();
		world.now = NOW + 600_000;
		strictEqual((await world.get()).body.readAt, "2026-12-29T09:00:00.000Z");
		strictEqual(world.asked.length, 1);
		world.now++;
		strictEqual((await world.get()).body.readAt, "2026-12-29T09:10:00.001Z");
		strictEqual(world.asked.length, 2);
		world.now += 5;
		ok((await report()).includes("7d remaining 75%"));
		strictEqual(world.asked.length, 3, "/usage looks although the answer is new");
		strictEqual((await world.get()).body.readAt, "2026-12-29T09:10:00.006Z");
		strictEqual(world.asked.length, 3);
	}) },
	{ name: "a limit that has reset since the last look brings one look for all callers, and no other before ten minutes, whatever the providers answer then", run: async (m) => {
		const reset = NOW + 120_000;
		const answers: [string, () => Response, string, number[]][] = [
			["the new value", () => limitOf(3, reset + 18_000_000), "ok", [3]], ["the old value again", () => limitOf(100, reset), "ok", [100]],
			["a failed read", () => new Response(null, { status: 500 }), "failed", []], ["a refusal, which keeps the old windows", () => new Response(null, { status: 429 }), "stale", [100]],
		];
		for (const [name, answer, state, used] of answers) await withReader(m, { "chatgpt-subscription": account("a") }, async (world) => {
			world.respond = () => limitOf(100, reset);
			await world.get();
			world.respond = answer;
			world.now = reset - 1;
			await world.get();
			strictEqual(world.asked.length, 1, `${name}: the limit has not reset yet`);
			world.now = reset;
			const bodies = await Promise.all(Array.from({ length: 20 }, async () => (await world.get()).body));
			strictEqual(world.asked.length, 2, `${name}: twenty callers are one look`);
			for (const { accounts: [row], readAt } of bodies) deepStrictEqual([readAt, row.state, row.windows.map((window: { usedPercent: number }) => window.usedPercent)], [new Date(reset).toISOString(), state, used], name);
			for (const later of [1, 60_000, 65_000, 599_999, 600_000]) {
				world.now = reset + later;
				await world.get();
			}
			strictEqual(world.asked.length, 2, `${name}: nobody is asked again before ten minutes have passed`);
			world.now++;
			await world.get();
			strictEqual(world.asked.length, 3, name);
		});
	} },
	{ name: "a reset brings no look within a minute of the last one, so a provider that always names a reset a few seconds ahead is asked once a minute", run: (m) => withReader(m,
		{ "chatgpt-subscription": account("a") }, async (world) => {
			const looks: number[] = [];
			world.respond = () => { looks.push((world.now - NOW) / 1000); return limitOf(100, world.now + 3_000); };
			for (let second = 0; second <= 300; second++) {
				world.now = NOW + second * 1000;
				await world.get();
			}
			deepStrictEqual(looks, [0, 60, 120, 180, 240, 300]);
			world.now = NOW + 360_000 - 1;
			await world.get();
			strictEqual(looks.length, 6, "a minute is a whole minute");
		}) },
	{ name: "every limit counts, also a week and the week of one model, and resets that passed together bring one look", run: async (m) => {
		const claude = (model: string | null, resetsAt: number) => Response.json({ limits: [
			{ kind: "session", percent: 12, resets_at: new Date(NOW + 18_000_000).toISOString() },
			{ kind: model === null ? "weekly_all" : "weekly_scoped", percent: 100, resets_at: new Date(resetsAt).toISOString(), ...(model === null ? {} : { scope: { model: { display_name: model } } }) },
		] });
		for (const [provider, answer] of [["chatgpt-subscription", () => limitOf(100, NOW + 90_000, 604_800)], ["anthropic-subscription", () => claude(null, NOW + 90_000)], ["anthropic-subscription", () => claude("Fable", NOW + 90_000)]] as const) {
			await withReader(m, { [provider]: account("a") }, async (world) => {
				world.respond = answer;
				await world.get();
				world.now = NOW + 89_999;
				await world.get();
				strictEqual(world.asked.length, 1);
				world.now++;
				await world.get();
				await world.get();
				strictEqual(world.asked.length, 2);
			});
		}
		// The computer slept through the resets of both accounts, for a while and for a night.
		for (const slept of [480_000, 8 * 3_600_000]) await withReader(m, { "chatgpt-subscription": { accounts: ["a", "b"].map((name) => account(name, { expires: NOW + 86_400_000 })) } }, async (world) => {
			world.respond = (_kind, token) => limitOf(100, NOW + (token === "token-a" ? 120_000 : 240_000));
			await world.get();
			world.now = NOW + slept;
			for (let call = 0; call < 3; call++) await world.get();
			strictEqual(world.asked.length, 4, String(slept));
		});
	} },
	{ name: "accounts that changed places keep their values until a limit resets, and then they are read", run: (m) => {
		const pool = (...order: string[]) => ({ "chatgpt-subscription": { order, accounts: [account("a"), account("b")] } });
		return withReader(m, pool("a", "b"), async (world) => {
			world.respond = () => limitOf(100, NOW + 120_000);
			await world.get();
			world.auth(pool("b", "a"));
			world.reader.invalidate();
			world.now = NOW + 119_999;
			deepStrictEqual(numbers((await world.get()).body), ["chatgpt 1 b", "chatgpt 2 a"]);
			strictEqual(world.asked.length, 2);
			world.now++;
			deepStrictEqual(numbers((await world.get()).body), ["chatgpt 1 b", "chatgpt 2 a"]);
			strictEqual(world.asked.length, 4);
		});
	} },
	{ name: "callers at the same moment wait for one look", run: (m) => withReader(m, { "chatgpt-subscription": account("a") }, async (world) => {
		const reply = Promise.withResolvers<Response>();
		world.respond = () => reply.promise;
		const callers = [world.reader.look(), world.reader.recent(), world.reader.look()];
		reply.resolve(usual("codex", ""));
		const looks = await Promise.all(callers);
		strictEqual(world.asked.length, 1);
		ok(looks.every((look) => look === looks[0]));
	}) },
	{ name: "an account change empties the answer and leaves a running look behind", run: (m) => withReader(m, { "chatgpt-subscription": account("a") }, async (world) => {
		await world.get();
		world.reader.invalidate();
		await world.get();
		strictEqual(world.asked.length, 2, "the remembered answer is gone");
		world.reader.invalidate();
		const replies = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()] as const;
		world.respond = () => replies[world.asked.length - 3]!.promise;
		const before = world.reader.recent();
		world.reader.invalidate();
		const after = world.reader.recent();
		replies[0].resolve(usual("codex", ""));
		await before;
		const joined = world.reader.recent();
		replies[1].resolve(usual("codex", ""));
		const look = await after;
		strictEqual(await joined, look, "the look from before the change is not remembered and does not end the new one");
		strictEqual(await world.reader.recent(), look);
		strictEqual(world.asked.length, 4);
	}) },
	{ name: "the accounts stand and are numbered as in the settings: the ones the engine's order names first, then the rest", run: (m) => withReader(m, {
		"anthropic-subscription": { order: ["c", MAIL, "gone"], accounts: [account("a"), account(MAIL), account("c"), account("d")] },
		"chatgpt-subscription": { order: "b", accounts: [account("a"), account("b")] },
	}, async (world) => {
		deepStrictEqual(numbers((await world.get()).body), ["claude 1 c", "claude 2 Account 2", "claude 3 a", "claude 4 d", "chatgpt 1 a", "chatgpt 2 b"]);
		const lines = (await m.usage.createUsageReport(world.reader, "UTC")()).split("\n").slice(1).map((line) => line.slice(0, line.indexOf(":")));
		deepStrictEqual(lines, ["c", "Account 2", "a", "d"].map((name) => `· ${name} (anthropic-subscription)`).concat(["a", "b"].map((name) => `· ${name} (chatgpt-subscription)`)));
	}) },
	{ name: "accounts that only change places or pins keep their values and nobody is asked again", run: (m) => {
		const pool = (more: object, provider = "chatgpt-subscription") => ({ [provider]: { accounts: [account("a"), account("b"), account("c")], ...more } });
		return withReader(m, pool({}), async (world) => {
			world.respond = (_kind, token) => token === "token-b" ? new Response(null, { status: 500 })
				: Response.json({ rate_limit: { primary_window: { used_percent: token === "token-a" ? 10 : 30, limit_window_seconds: 604_800 } } });
			const shown = async () => (await world.get()).body.accounts.map((row: ApiModule.UsageAccountView) => [row.number, row.name, row.pinned, row.state, row.windows.map((window) => window.usedPercent)]);
			deepStrictEqual(await shown(), [[1, "a", false, "ok", [10]], [2, "b", false, "failed", []], [3, "c", false, "ok", [30]]]);
			world.auth(pool({ order: ["c", "b", "a"], pinned: "a" }));
			world.reader.invalidate();
			const moved = [[1, "c", false, "ok", [30]], [2, "b", false, "failed", []], [3, "a", true, "ok", [10]]];
			deepStrictEqual(await shown(), moved, "the failed account keeps its number too");
			world.reader.invalidate();
			deepStrictEqual(await shown(), moved, "the engine and the gateway both tell of one change");
			strictEqual(world.asked.length, 3);
			world.now += 600_001;
			deepStrictEqual(await shown(), moved);
			strictEqual(world.asked.length, 6, "an old answer is still read again");
		});
	} },
	{ name: "with another sign-in, a new account or one less the accounts are asked again, also when they changed places", run: (m) => {
		const pool = (order: readonly string[], ...accounts: object[]) => ({ "chatgpt-subscription": { order, accounts } });
		return withReader(m, pool([], account("a"), account("b")), async (world) => {
			await world.get();
			const changes: [object, string[]][] = [
				[pool(["b", "a"], account("a"), account("b", { access: "token-new" })), ["chatgpt 1 b", "chatgpt 2 a"]],
				[pool(["c", "b", "a"], account("a"), account("b"), account("c")), ["chatgpt 1 c", "chatgpt 2 b", "chatgpt 3 a"]],
				[pool(["b"], account("b"), account("c")), ["chatgpt 1 b", "chatgpt 2 c"]],
			];
			for (const [auth, expected] of changes) {
				const before = world.asked.length;
				world.auth(auth);
				world.reader.invalidate();
				deepStrictEqual(numbers((await world.get()).body), expected);
				strictEqual(world.asked.length, before + expected.length);
			}
		});
	} },
	{ name: "a change says whether the accounts or their places are others than before, once", run: (m) => {
		const pool = (more: object, ...names: string[]) => ({ "chatgpt-subscription": { accounts: names.map((name) => account(name)), ...more } });
		return withReader(m, pool({}, "a", "b"), async (world) => {
			const told = (auth?: unknown) => { if (auth !== undefined) world.auth(auth); return world.reader.invalidate(); };
			strictEqual(told(), false, "the accounts of the start are known");
			strictEqual(told(pool({ order: ["b", "a"] }, "a", "b")), true);
			strictEqual(told(), false);
			strictEqual(told(pool({ order: ["b", "a"], pinned: "a" }, "a", "b")), false, "a pin moves nobody");
			strictEqual(told("{broken"), false, "a file that cannot be read says nothing");
			strictEqual(told(pool({ order: ["b", "a"] }, "a", "b", "c")), true);
			strictEqual(told(pool({ order: ["b"] }, "b", "c")), true);
		});
	} },
	{ name: "an engine that says nothing is left at its deadline; the other accounts keep their values", run: async (m) => {
		const auth = { "chatgpt-subscription": { accounts: [account("expired", { expires: NOW }), account("good")] } };
		const armed = Promise.withResolvers<{ ms: number; run: () => void }>();
		await withReader(m, auth, async ({ get }) => {
			const answer = get();
			const deadline = await armed.promise;
			strictEqual(deadline.ms, 25_000);
			deadline.run();
			deepStrictEqual(states((await answer).body), [["expired", "failed"], ["good", "ok"]]);
		}, { engineLook: () => new Promise(() => {}), schedule: (ms, run) => { armed.resolve({ ms, run }); return () => {}; } });
		let cancelled = 0;
		await withReader(m, auth, async ({ get }) => { await get(); }, { engineLook: async () => ({ accounts: [] }), schedule: () => () => { cancelled++; } });
		strictEqual(cancelled, 1, "an answer ends the deadline");
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/usage-api.ts", anchor: "function iso(" },
	{ file: "src/usage-api.ts", anchor: "function stateOf(" },
	{ file: "src/usage-api.ts", anchor: "export function usageView(" },
	{ file: "src/usage-api.ts", anchor: "export async function handleUsage(" },
	{ file: "src/usage.ts", anchor: "function inOrder(" },
	{ file: "src/usage.ts", anchor: "function sameSignIn(" },
	{ file: "src/usage.ts", anchor: "function claudeWindow(" },
	{ file: "src/usage.ts", anchor: "function beforeDeadline(" },
	{ file: "src/usage.ts", anchor: "export const USAGE_REUSE_MS", lines: 1 },
	{ file: "src/usage.ts", anchor: "function reusable(" },
	{ file: "src/usage.ts", anchor: "export class UsageReader {" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	usage: await import(join(src, "usage.ts")), api: await import(join(src, "usage-api.ts")),
});
