import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Engine, sessionEngine } from "../fixtures/engine-source-session.ts";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import { type Guard, type MutationOperator, type MutationRegion, RELATIONAL_FLIP } from "../fixtures/mutation.ts";

// Bug 678: the extra-usage-release patch. After the operator bought Claude extra usage, the engine's account pool kept every
// usage-limit block until its reset and refused the next message without a request. (A) The usage poll dropped the body's
// extra_usage.is_enabled, so the reading still showed the spent window at 100% and nothing lifted the block. The patch keeps
// that flag with the time it took its state, and a block stored before extra usage opened lifts; one stored while it was
// already on stays. (B) The pool's one recheck per person's turn (limit-recheck.ts) never opened for a gateway message, whose
// attribution is the agent's; the patch marks a gateway original input as a person's turn, the bug 354 rule.
// These guards run the patched subscription-limits modules with fake accounts, a fake usage endpoint and a fixed clock, and a
// real session on a scripted model with the engine's own turn-origin.ts, limit-recheck.ts and account pool.
const NAME = "extra-usage-release";
export const PATCH = patchFile("senpi", NAME);
const CORE = "packages/coding-agent/src/core";
const LIMITS = `${CORE}/subscription-limits`;
const ENDPOINTS = `${LIMITS}/usage-endpoints.ts`;
const POLLER = `${LIMITS}/usage-poller.ts`;
const CACHE = `${LIMITS}/usage-cache.ts`;
const STORE = `${LIMITS}/limit-store.ts`;
const CAPACITY = `${LIMITS}/usage-capacity.ts`;
const POOL = `${CORE}/extensions/builtin/anthropic-subscription`;
const CLAUDE = "anthropic-subscription";
const CHATGPT = "chatgpt-subscription";

type Window = { readonly id: string; readonly label: string; readonly usedPercent: number; readonly windowMinutes?: number; readonly resetsAt?: string };
type ExtraUsage = { readonly enabled: unknown; readonly since?: unknown };
type Limits = {
	readonly provider: string; readonly account: string; readonly windows: readonly Window[]; readonly reportedAt: string;
	readonly error?: string; readonly codexPlanAllowed?: true; readonly extraUsage?: ExtraUsage; readonly updatedAt?: string;
};
interface Store {
	record(provider: string, account: string, windows: readonly Window[], now?: Date): void;
	report(provider: string, account: string, report: Readonly<Record<string, unknown>>): void;
	adopt(limits: Limits): void;
	snapshot(): readonly Limits[];
}
type Fetch = (url: string, headers: Readonly<Record<string, string>>) => Promise<unknown>;
type Account = { readonly provider: string; readonly account: string; readonly access: () => Promise<{ access: string }> };
type PollerDeps = { store: Store; cachePath: string; listAccounts: () => Promise<readonly Account[]>; fetch: Fetch; now: () => number };
type Options = Readonly<Record<string, unknown>>;
type Handler = (event: unknown, ctx: { sessionManager: object }) => void;
interface Recheck { readonly accounts: () => Set<string> | undefined }
export interface Modules {
	readonly readUsage: (provider: string, access: string, fetch: Fetch) => Promise<Record<string, unknown>>;
	readonly httpError: (status: number) => Error;
	readonly store: () => Store;
	readonly poller: (deps: PollerDeps) => { pollOnce(): Promise<void> };
	readonly showsCapacity: (limits: Limits, since: number, now: number) => boolean;
	readonly withCapacity: (snapshot: readonly Limits[], provider: string, since: number, now: number) => string[];
	readonly engine: Engine;
	readonly recheck: (sessionManager: object) => Recheck;
	readonly pool: (name: string, rechecked: Set<string> | undefined) => Promise<{ readonly requests: number; readonly refused: boolean }>;
	readonly targets: readonly string[];
}

const HOUR = 60 * 60_000;
const NOW = Date.parse("2026-12-21T16:20:00.000Z");

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const engine = await sessionEngine(source);
	const placed = await importPlaced(source, [ENDPOINTS, POLLER, CACHE, STORE, CAPACITY]);
	const endpoints = placed[ENDPOINTS] as { readUsage: Modules["readUsage"]; UsageHttpError: new (status: number, retryAfterMs: undefined) => Error };
	const { UsagePoller } = placed[POLLER] as { UsagePoller: new (deps: PollerDeps) => { pollOnce(): Promise<void> } };
	const { SubscriptionLimitStore } = placed[STORE] as { SubscriptionLimitStore: new () => Store };
	const capacity = placed[CAPACITY] as { usageShowsCapacity: Modules["showsCapacity"]; accountsWithCapacity: Modules["withCapacity"] };
	const { registerLimitRecheck } = await import(join(source.tree, POOL, "limit-recheck.ts"));
	const { runFailover } = await import(join(source.tree, POOL, "failover.ts"));
	const { selectAccount, AllAccountsBlockedError } = await import(join(source.tree, POOL, "affinity.ts"));
	return {
		readUsage: endpoints.readUsage,
		httpError: (status) => new endpoints.UsageHttpError(status, undefined),
		store: () => new SubscriptionLimitStore(),
		poller: (deps) => new UsagePoller(deps),
		showsCapacity: capacity.usageShowsCapacity,
		withCapacity: capacity.accountsWithCapacity,
		engine,
		// The Claude extension's own registration: its agent_start handler learns the session, then accounts() reads the turn.
		recheck: (sessionManager) => {
			const handlers = new Map<string, Handler>();
			const recheck = registerLimitRecheck({ on: (name: string, handler: Handler) => handlers.set(name, handler) }) as Recheck;
			handlers.get("agent_start")?.(undefined, { sessionManager });
			return recheck;
		},
		// The account pool as the lane runs it, on one account held by a usage limit with no usage reading after the block.
		pool: async (name, rechecked) => {
			let requests = 0;
			const account = { name, source: "login", store: "claude-cli", dirId: `${name}-dir`, blockReason: "rate_limit", blockedAt: NOW - 3 * HOUR, blockedUntil: NOW + 9 * HOUR };
			try {
				const stream = runFailover({
					accounts: [account], sessionKey: "guard-session", providerId: CLAUDE, now: () => NOW, persistBlocks: false,
					recheckedAccounts: rechecked, classify: () => ({ kind: "other", retryable: false }),
					selectFn: (accounts: unknown[]) => selectAccount(accounts, { now: NOW, affinityKey: "guard-session" }),
					runAttempt: async () => {
						requests += 1;
						return (async function* () { yield { type: "done" }; })();
					},
				});
				for await (const _event of stream) { /* drained */ }
				return { requests, refused: false };
			} catch (error) {
				if (!(error instanceof AllAccountsBlockedError)) throw error;
				return { requests, refused: true };
			}
		},
		targets: source.targets,
	};
}

const STEP = 5 * 60_000;
const T0 = Date.parse("2026-12-21T12:00:00.000Z");
const iso = (at: number) => new Date(at).toISOString();
const RESET = iso(T0 + 14 * HOUR);
const SPENT: readonly Window[] = [{ id: "claude:5h", label: "5h", usedPercent: 100, windowMinutes: 300, resetsAt: RESET }];
const ROOM: readonly Window[] = [{ id: "claude:5h", label: "5h", usedPercent: 40, windowMinutes: 300, resetsAt: RESET }];
const WEEK: Window = { id: "claude:7d", label: "7d", usedPercent: 61, windowMinutes: 10080 };
const OPUS_WEEK: Window = { id: "claude:7d_opus", label: "7d opus", usedPercent: 90, windowMinutes: 10080 };

function body(fiveHour: number, extra?: unknown): Record<string, unknown> {
	return {
		five_hour: { utilization: fiveHour, resets_at: RESET },
		seven_day: { utilization: 61, resets_at: iso(T0 + 80 * HOUR) },
		...(extra === undefined ? {} : { extra_usage: extra }),
	};
}
const EXTRA_ON = { is_enabled: true, monthly_limit: 5000, used_credits: 0, utilization: 0 };
const EXTRA_OFF = { is_enabled: false, monthly_limit: 5000, used_credits: 5000, utilization: 100 };
const limitsOf = (extraUsage?: ExtraUsage, windows: readonly Window[] = SPENT): Limits =>
	({ provider: CLAUDE, account: "acct", windows, reportedAt: iso(T0 + 4 * STEP), ...(extraUsage === undefined ? {} : { extraUsage }) });

function polling(m: Modules, cachePath: string, names: readonly string[] = ["acct"]) {
	const clock = { now: T0 };
	const answers: unknown[] = [];
	const store = m.store();
	const poller = m.poller({
		store, cachePath, now: () => clock.now,
		listAccounts: async () => names.map((account) => ({ provider: CLAUDE, account, access: async () => ({ access: "fake-token" }) })),
		fetch: async () => {
			const answer = answers.shift();
			if (answer === undefined) throw new Error("guard_usage_fetch_unexpected");
			if (answer instanceof Error) throw answer;
			return answer;
		},
	});
	const limits = (account = "acct") => store.snapshot().find((entry) => entry.account === account);
	return { clock, answers, poller, limits };
}

function withCache<T>(run: (cachePath: string) => Promise<T>): Promise<T> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-678-usage-"));
	return run(join(dir, "subscription-usage.json")).finally(() => rmSync(dir, { recursive: true, force: true }));
}

const AGENT: Options = { source: "rpc", interactiveUser: false };
const DELEGATED: Options = { ...AGENT, clientInputId: "c1", originalInput: { version: 1, inputId: "c1", origin: "delegated", receiptId: "zgw:work-command:c1", textBlocks: ["continue"] } };
const HUMAN: Options = { ...AGENT, clientInputId: "m1", originalInput: { version: 1, inputId: "m1", origin: "human", receiptId: "zgw:main:m1", textBlocks: ["continue"] } };
const PERSON: Options = { source: "rpc", interactiveUser: true };
const WAYS = ["prompt", "queued"] as const;

/** The accounts the pool may recheck while the model answers "continue", sent to an idle session or queued behind a turn. */
async function rechecked(m: Modules, way: (typeof WAYS)[number], options: Options): Promise<Set<string> | undefined> {
	const { session, faux, close } = await m.engine.open({ models: [{ id: "fake-1" }], modelId: "fake-1" });
	try {
		const recheck = m.recheck((session as unknown as { readonly sessionManager: object }).sessionManager);
		const seen: (Set<string> | undefined)[] = [];
		const answer = () => { seen.push(recheck.accounts()); return m.engine.say("served"); };
		if (way === "prompt") {
			faux.setResponses([answer]);
			await session.prompt("continue", options);
		} else {
			const requested = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			faux.setResponses([async () => { requested.resolve(); await release.promise; return m.engine.say("first served"); }, answer]);
			const first = session.prompt("first", AGENT);
			try {
				await Promise.race([requested.promise, first.then(() => { throw new Error("engine_source_first_turn_ended"); })]);
				await session.prompt("continue", { ...options, streamingBehavior: "followUp" });
			} finally { release.resolve(); }
			await first;
			await session.waitForIdle();
		}
		strictEqual(seen.length, 1, `${way}: the input reached the model once`);
		return seen[0];
	} finally { await close(); }
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a usage poll keeps extra_usage.is_enabled only when the body holds that boolean (bug 678)",
		async run(m) {
			const read = (payload: unknown) => m.readUsage(CLAUDE, "fake-token", async () => payload);
			deepStrictEqual((await read(body(100, EXTRA_ON))).extraUsage, { enabled: true });
			deepStrictEqual((await read(body(100, EXTRA_OFF))).extraUsage, { enabled: false });
			for (const payload of [body(100), body(100, null), body(100, { is_enabled: "true" }), body(100, { enabled: true })]) {
				ok(!("extraUsage" in await read(payload)), JSON.stringify(payload.extra_usage));
			}
			ok(Array.isArray((await read(body(100, EXTRA_ON))).windows));
		},
	},
	{
		name: "the poller records when extra usage took its state and keeps that time through same-state and failed polls",
		run: (m) => withCache(async (cachePath) => {
			const p = polling(m, cachePath);
			p.answers.push(body(90, EXTRA_OFF));
			await p.poller.pollOnce();
			deepStrictEqual(p.limits()?.extraUsage, { enabled: false, since: iso(T0) });
			p.clock.now += STEP;
			p.answers.push(body(100, EXTRA_OFF));
			await p.poller.pollOnce();
			deepStrictEqual(p.limits()?.extraUsage, { enabled: false, since: iso(T0) }, "the same state keeps its time");
			const blockedAt = p.clock.now + 60_000;
			p.clock.now += STEP;
			p.answers.push(body(100, EXTRA_ON));
			await p.poller.pollOnce();
			const opened = iso(p.clock.now);
			deepStrictEqual(p.limits()?.extraUsage, { enabled: true, since: opened }, "the charge is the new state's time");
			strictEqual(m.showsCapacity(p.limits()!, blockedAt, p.clock.now), true, "the block stored before the charge lifts");
			p.clock.now += STEP;
			p.answers.push(m.httpError(429));
			await p.poller.pollOnce();
			strictEqual(p.limits()?.error, "rate limited");
			deepStrictEqual(p.limits()?.extraUsage, { enabled: true, since: opened }, "a failed poll keeps the last state");
			p.clock.now += STEP;
			p.answers.push(body(100, EXTRA_ON));
			await p.poller.pollOnce();
			strictEqual(p.limits()?.error, undefined);
			deepStrictEqual(p.limits()?.extraUsage, { enabled: true, since: opened }, "the poll after a failure keeps the charge time");
			const sibling = polling(m, cachePath);
			sibling.clock.now = p.clock.now;
			await sibling.poller.pollOnce();
			deepStrictEqual(sibling.limits()?.extraUsage, { enabled: true, since: opened }, "another process adopts it from the cache");
		}),
	},
	{
		name: "the shared usage cache keeps a well-formed extra-usage state and drops a malformed one",
		run: (m) => withCache(async (cachePath) => {
			const reading = (extraUsage: unknown) => ({ windows: SPENT, updatedAt: T0, nextAt: T0 + HOUR, extraUsage });
			writeFileSync(cachePath, JSON.stringify({
				accounts: {
					[`${CLAUDE}/good`]: reading({ enabled: true, since: iso(T0) }),
					[`${CLAUDE}/flag`]: reading({ enabled: "yes", since: iso(T0) }),
					[`${CLAUDE}/date`]: reading({ enabled: true, since: "not a date" }),
					[`${CLAUDE}/none`]: reading({ enabled: true }),
				},
				fetching: {},
			}));
			const p = polling(m, cachePath, ["good", "flag", "date", "none"]);
			await p.poller.pollOnce();
			deepStrictEqual(p.limits("good")?.extraUsage, { enabled: true, since: iso(T0) });
			for (const name of ["flag", "date", "none"]) {
				ok(p.limits(name) !== undefined, name);
				strictEqual(p.limits(name)?.extraUsage, undefined, name);
			}
		}),
	},
	{
		name: "only extra usage that opened after the block lifts it",
		run(m) {
			const block = T0 + 2 * STEP;
			const opened = (at: number, enabled = true) => limitsOf({ enabled, since: iso(at) });
			strictEqual(m.showsCapacity(opened(block + 1), block, NOW), true, "opened after the block");
			strictEqual(m.showsCapacity(opened(block), block, NOW), false, "on at the block's own instant");
			strictEqual(m.showsCapacity(opened(T0), block, NOW), false, "already on when the block was stored");
			strictEqual(m.showsCapacity(opened(block + STEP, false), block, NOW), false, "turned off after the block");
			strictEqual(m.showsCapacity({ ...opened(block + 1), error: "rate limited" }, block, NOW), true, "a later failed poll keeps it");
			strictEqual(m.showsCapacity({ ...opened(block + 1), windows: [] }, block, NOW), true, "no account window is needed");
			const snapshot = [{ ...opened(block + 1), account: "charged" }, { ...opened(T0), account: "covered" }, { ...limitsOf(), account: "spent" }];
			deepStrictEqual(m.withCapacity(snapshot, CLAUDE, block, NOW), ["charged"]);
		},
	},
	{
		name: "the limit store keeps the poll's extra-usage state through a turn's headers and a failed poll",
		run(m) {
			const store = m.store();
			const state = { enabled: true, since: iso(T0) };
			const current = () => store.snapshot().find((entry) => entry.account === "acct");
			store.report(CLAUDE, "acct", { windows: SPENT, extraUsage: state, reportedAt: new Date(T0) });
			deepStrictEqual(current()?.extraUsage, state);
			store.record(CLAUDE, "acct", [WEEK], new Date(T0 + 1_000));
			deepStrictEqual(current()?.extraUsage, state, "a turn's account headers keep it");
			store.record(CLAUDE, "acct", [OPUS_WEEK], new Date(T0 + 1_500));
			deepStrictEqual(current()?.extraUsage, state, "a turn's model limit keeps it");
			store.report(CLAUDE, "acct", { error: "rate limited", reportedAt: new Date(T0 + 2_000) });
			deepStrictEqual(current()?.extraUsage, state, "a failed poll keeps it");
			store.report(CLAUDE, "acct", { windows: SPENT, reportedAt: new Date(T0 + 3_000) });
			strictEqual(current()?.extraUsage, undefined, "a poll without it says nothing about extra usage");
		},
	},
	{
		name: "isolate stores that write at the same stamp keep the extra-usage state",
		run(m) {
			const state = { enabled: true, since: iso(T0) };
			const tie = m.store();
			tie.adopt({ ...limitsOf(state), reportedAt: iso(T0) });
			tie.adopt({ provider: CLAUDE, account: "acct", windows: [WEEK], reportedAt: iso(T0) });
			deepStrictEqual(tie.snapshot()[0]?.extraUsage, state, "the same report time combines both sides");
			strictEqual(tie.snapshot()[0]?.windows.length, 2);
			const newer = m.store();
			newer.adopt({ ...limitsOf({ enabled: false, since: iso(T0) }), reportedAt: iso(T0), updatedAt: iso(T0 + STEP) });
			newer.adopt({ ...limitsOf({ enabled: true, since: iso(T0 + STEP) }), reportedAt: iso(T0 + 1_000), updatedAt: iso(T0 + STEP) });
			deepStrictEqual(newer.snapshot()[0]?.extraUsage, { enabled: true, since: iso(T0 + STEP) }, "the later report wins");
		},
	},
	{
		name: "the operator's gateway message and a work's instruction, sent or queued, let the pool recheck a held account once",
		async run(m) {
			for (const way of WAYS) {
				for (const options of [HUMAN, DELEGATED]) {
					const accounts = await rechecked(m, way, options);
					ok(accounts instanceof Set, `${way} ${JSON.stringify(options.originalInput)}`);
					deepStrictEqual(await m.pool(`held-${way}`, accounts), { requests: 1, refused: false });
				}
			}
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an automated gateway input keeps the pool's refusal, and a person's own input still rechecks",
		async run(m) {
			for (const way of WAYS) {
				const automated = await rechecked(m, way, AGENT);
				strictEqual(automated, undefined, way);
				deepStrictEqual(await m.pool("held-automated", automated), { requests: 0, refused: true });
				ok(await rechecked(m, way, PERSON) instanceof Set, way);
			}
		},
	},
	{
		name: "without an extra-usage state the window rule decides: a spent window holds, one with room or past its reset lifts",
		run(m) {
			const block = T0 + 2 * STEP;
			strictEqual(m.showsCapacity(limitsOf(), block, NOW), false);
			strictEqual(m.showsCapacity(limitsOf(undefined, ROOM), block, NOW), true);
			strictEqual(m.showsCapacity(limitsOf(), block, T0 + 15 * HOUR), true);
		},
	},
	{
		name: "ChatGPT credits still cover a full plan meter (senpi#9180)",
		async run(m) {
			const full = { allowed: false, limit_reached: true, primary_window: { used_percent: 100, limit_window_seconds: 18_000 } };
			const read = (credits: object) => m.readUsage(CHATGPT, "fake-token", async () => ({ rate_limit: full, credits }));
			const funded = await read({ has_credits: true });
			strictEqual(funded.codexPlanAllowed, true);
			ok(!("extraUsage" in funded));
			const limits = (reading: Record<string, unknown>) => ({ ...reading, provider: CHATGPT, account: "acct", reportedAt: iso(T0 + STEP) }) as unknown as Limits;
			strictEqual(m.showsCapacity(limits(funded), T0, NOW), true);
			strictEqual(m.showsCapacity(limits(await read({ has_credits: false })), T0, NOW), false);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the two marking statements' file and the five subscription-limits files only",
		run: ({ targets }) => deepStrictEqual([...targets].sort(), [`${CORE}/agent-session.ts`, STORE, CACHE, CAPACITY, ENDPOINTS, POLLER].sort()),
	},
];

const line = (anchor: string, lines = 1): MutationRegion => ({ file: PATCH, anchor, lines });
/** Only code lines of the patch's added text: its comment lines carry words such as "false" that a mutant could change unseen. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	line("+			markInputTurnOrigin(userMessage, inputTurnMark(options ?? {}), rechecksHeldAccount(options));"),
	line("+			markInputTurnOrigin(message, inputTurnMark(input), rechecksHeldAccount(input));"),
	line("+				...(previous?.extraUsage === undefined"),
	line("+			...(report.extraUsage === undefined"),
	line("+			newer.extraUsage,"),
	line("+		later(a.extraUsage, b.extraUsage),"),
	line("+		...(extraUsage === undefined ? {} : { extraUsage }),"),
	line("+						...(previous.extraUsage === undefined"),
	line('+	if (typeof extra?.enabled !== "boolean" || since === undefined'),
	line("+		const extraUsage = sanitizeExtraUsage(reading?.extraUsage);"),
	line("+			...(extraUsage === undefined ? {} : { extraUsage }),"),
	line("+	return extra?.enabled === true && Date.parse(extra.since) > since;"),
	line("+	if (extraUsageOpenedSince(limits, since)) return true;"),
	line("+		return { windows: claudeWindowsFromUsage(payload), ...(extraUsage === undefined"),
	line("+	const enabled = record(record(payload)?.extra_usage)?.is_enabled;", 2),
	line("+								...(reading.extraUsage === undefined"),
	line("+			return { ...withExtraUsageSince(reading, previous, now)"),
	line("+	if (extraUsage === undefined) return rest;", 3),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	RELATIONAL_FLIP,
	{ name: "extra-field-renamed", pattern: /\?\.is_enabled/g, replace: () => "?.enabled" },
	{ name: "poll-skips-since", pattern: /\.\.\.withExtraUsageSince\(reading, previous, now\)/g, replace: () => "...reading" },
	{ name: "since-restarts-each-poll", pattern: /kept\.since/g, replace: () => "new Date(now).toISOString()" },
	{ name: "since-kept-across-change", pattern: /kept\?\.enabled === extraUsage\.enabled/g, replace: () => "kept" },
	{ name: "cache-drops-extra", pattern: /sanitizeExtraUsage\(reading\?\.extraUsage\)/g, replace: () => "undefined" },
	{ name: "mirror-drops-newer-extra", pattern: /newer\.extraUsage/g, replace: () => "undefined" },
	{ name: "mirror-drops-tied-extra", pattern: /later\(a\.extraUsage, b\.extraUsage\)/g, replace: () => "undefined" },
	{ name: "capacity-skips-extra", pattern: /if \(extraUsageOpenedSince\(limits, since\)\)/g, replace: () => "if (false)" },
	{ name: "enabled-not-required", pattern: /extra\?\.enabled === true && /g, replace: () => "extra !== undefined && " },
	{ name: "turn-by-attribution", pattern: /rechecksHeldAccount\((?:options|input)\)/g, replace: (match) => `${match.replace("rechecksHeldAccount", "attributionOf")} === "user"` },
	{ name: "every-input-is-a-person-turn", pattern: /rechecksHeldAccount\((?:options|input)\)/g, replace: () => "true" },
];
