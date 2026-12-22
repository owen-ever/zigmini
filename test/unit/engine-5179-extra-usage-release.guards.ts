import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Guard, type MutationOperator, type MutationRegion, RELATIONAL_FLIP } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, type Patched, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 678: the extra-usage-release patch. After the operator bought Claude extra usage, the engine's account pool kept every
// usage-limit block until its reset and refused the next message without a request. (A) The usage poll dropped the body's
// extra_usage.is_enabled, so the reading still showed the spent window at 100% and nothing lifted the block. The patch keeps
// that flag with the time it took its state, and a block stored before extra usage opened lifts; one stored while it was
// already on stays. (B) The pool's one recheck per person's turn (limit-recheck.js) never opened for a gateway message, whose
// attribution is the agent's; the patch marks a gateway original input as a person's turn, the bug 354 rule.
// These guards run the patched subscription-limits modules, the patched marking statements of agent-session.js with the
// engine's own turn-origin.js, limit-recheck.js and the account pool, with fake accounts, a fake usage endpoint and a fixed clock.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-extra-usage-release.patch`;
const LIMITS = `${SENPI}/core/subscription-limits`;
const ENDPOINTS = `${LIMITS}/usage-endpoints.js`;
const POLLER = `${LIMITS}/usage-poller.js`;
const CACHE = `${LIMITS}/usage-cache.js`;
const STORE = `${LIMITS}/limit-store.js`;
const CAPACITY = `${LIMITS}/usage-capacity.js`;
const SESSION = `${SENPI}/core/agent-session.js`;
const PROVIDER = "anthropic-subscription";

type Window = { readonly id: string; readonly label: string; readonly usedPercent: number; readonly windowMinutes?: number; readonly resetsAt?: string };
type ExtraUsage = { readonly enabled: unknown; readonly since?: unknown };
type Limits = {
	readonly provider: string; readonly account: string; readonly windows: readonly Window[]; readonly reportedAt: string;
	readonly error?: string; readonly extraUsage?: ExtraUsage; readonly updatedAt?: string;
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
type Message = Record<string, unknown>;
type Options = Readonly<Record<string, unknown>>;
type Mark = (message: Message, options: Options) => void;
type Handler = (event: unknown, ctx: { sessionManager: object }) => void;
type Pool = { readonly requests: number; readonly refused: boolean };
export interface Modules {
	readonly readUsage: (provider: string, access: string, fetch: Fetch) => Promise<Record<string, unknown>>;
	readonly httpError: (status: number) => Error;
	readonly store: () => Store;
	readonly poller: (deps: PollerDeps) => { pollOnce(): Promise<void> };
	readonly showsCapacity: (limits: Limits, since: number, now: number) => boolean;
	readonly withCapacity: (snapshot: readonly Limits[], provider: string, since: number, now: number) => string[];
	readonly markPrompt: Mark;
	readonly markQueued: Mark;
	readonly personTurn: (mark: Mark, options: Options) => Set<string> | undefined;
	readonly pool: (name: string, rechecked: Set<string> | undefined) => Promise<Pool>;
	readonly integrity: () => void;
}

function block(text: string, start: string, end: string): string {
	const from = text.indexOf(start);
	if (from < 0 || text.indexOf(start, from + 1) >= 0) throw new Error(`engine_5179_extra_usage_anchor:${start.trim().slice(0, 40)}`);
	const to = text.indexOf(end, from);
	if (to < 0) throw new Error(`engine_5179_extra_usage_end:${start.trim().slice(0, 40)}`);
	return text.slice(from, to);
}
const topFunction = (text: string, name: string) => block(text, `\nfunction ${name}(`, "\n}\n") + "\n}\n";
/** The one line of `text` that holds `start`: a marking statement of the patched agent-session.js, mutated or not. */
function statement(text: string, start: string): string {
	const lines = text.split("\n").filter((line) => line.includes(start));
	if (lines.length !== 1) throw new Error(`engine_5179_extra_usage_statement:${start}`);
	return lines[0]!.trim();
}

const NOW = Date.parse("2026-12-21T16:20:00.000Z");

export async function modulesOf(patched: Patched): Promise<Modules> {
	const session = patched.texts.get(SESSION);
	if (session === undefined) throw new Error(`engine_5179_patched_missing:${SESSION}`);
	const placed = await importPlaced(patched, [ENDPOINTS, POLLER, CACHE, STORE, CAPACITY]);
	const endpoints = placed[ENDPOINTS] as { readUsage: Modules["readUsage"]; UsageHttpError: new (status: number) => Error };
	const { UsagePoller } = placed[POLLER] as { UsagePoller: new (deps: PollerDeps) => { pollOnce(): Promise<void> } };
	const { SubscriptionLimitStore } = placed[STORE] as { SubscriptionLimitStore: new () => Store };
	const capacity = placed[CAPACITY] as { usageShowsCapacity: Modules["showsCapacity"]; accountsWithCapacity: Modules["withCapacity"] };
	const core = join(patched.candidate, SENPI, "core");
	const builtin = join(core, "extensions/builtin/anthropic-subscription");
	const origin = await import(join(core, "input-origin.js"));
	const turn = await import(join(core, "turn-origin.js"));
	const { registerLimitRecheck } = await import(join(builtin, "limit-recheck.js"));
	const { runFailover } = await import(join(builtin, "failover.js"));
	const { selectAccount, AllAccountsBlockedError } = await import(join(builtin, "affinity.js"));
	const helpers = ["originOf", "attributionOf", "rechecksHeldAccount"].map((name) => topFunction(session, name)).join("");
	const { rechecksHeldAccount, attributionOf } = new Function("inputAttributionOf", "inputOriginOf",
		`${helpers}return { rechecksHeldAccount, attributionOf };`)(origin.inputAttributionOf, origin.inputOriginOf);
	const prompt = new Function("markInputTurnOrigin", "inputTurnMark", "rechecksHeldAccount", "attributionOf", "userMessage", "options",
		statement(session, "markInputTurnOrigin(userMessage, inputTurnMark(options ?? {}),"));
	const queued = new Function("markInputTurnOrigin", "inputTurnMark", "rechecksHeldAccount", "attributionOf", "message", "input",
		statement(session, "markInputTurnOrigin(message, inputTurnMark(input),"));
	const markWith = (line: (...args: unknown[]) => void): Mark => (message, options) =>
		line(turn.markInputTurnOrigin, turn.inputTurnMark, rechecksHeldAccount, attributionOf, message, options);
	return {
		readUsage: endpoints.readUsage,
		httpError: (status) => new endpoints.UsageHttpError(status),
		store: () => new SubscriptionLimitStore(),
		poller: (deps) => new UsagePoller(deps),
		showsCapacity: capacity.usageShowsCapacity,
		withCapacity: capacity.accountsWithCapacity,
		markPrompt: markWith(prompt as (...args: unknown[]) => void),
		markQueued: markWith(queued as (...args: unknown[]) => void),
		// One session: the extension's agent_start hands limit-recheck its session manager, then a message opens the turn.
		personTurn: (mark, options) => {
			const handlers = new Map<string, Handler>();
			const recheck = registerLimitRecheck({ on: (name: string, handler: Handler) => handlers.set(name, handler) });
			const sessionManager = {};
			handlers.get("agent_start")?.(undefined, { sessionManager });
			const message: Message = { role: "user", content: [] };
			mark(message, options);
			turn.noteUserMessageStart(sessionManager, message);
			return recheck.accounts();
		},
		// The account pool as the lane runs it, on one account held by a usage limit with no usage reading after the block.
		pool: async (name, rechecked) => {
			let requests = 0;
			const account = { name, source: "login", store: "claude-cli", dirId: `${name}-dir`, blockReason: "rate_limit", blockedAt: NOW - 3 * HOUR, blockedUntil: NOW + 9 * HOUR };
			try {
				const stream = runFailover({
					accounts: [account], sessionKey: "guard-session", providerId: PROVIDER, now: () => NOW, persistBlocks: false,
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
		integrity: () => {
			patched.integrity([ENDPOINTS, POLLER, CACHE, STORE, CAPACITY, SESSION]);
			strictEqual(session.split("rechecksHeldAccount(options));").length, 2);
			strictEqual(session.split("markInputTurnOrigin(message, inputTurnMark(input), rechecksHeldAccount(input));").length, 2);
		},
	};
}

export async function load(src: string, root: string): Promise<Modules> {
	return modulesOf(await patchedEngine(src, root, PATCH));
}

const HOUR = 60 * 60_000;
const STEP = 5 * 60_000;
const T0 = Date.parse("2026-12-21T12:00:00.000Z");
const iso = (at: number) => new Date(at).toISOString();
const RESET = iso(T0 + 14 * HOUR);
const SPENT: readonly Window[] = [{ id: "claude:5h", label: "5h", usedPercent: 100, windowMinutes: 300, resetsAt: RESET }];
const ROOM: readonly Window[] = [{ id: "claude:5h", label: "5h", usedPercent: 40, windowMinutes: 300, resetsAt: RESET }];
const WEEK: Window = { id: "claude:7d", label: "7d", usedPercent: 61, windowMinutes: 10080 };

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
	({ provider: PROVIDER, account: "acct", windows, reportedAt: iso(T0 + 4 * STEP), ...(extraUsage === undefined ? {} : { extraUsage }) });

function polling(m: Modules, cachePath: string, names: readonly string[] = ["acct"]) {
	const clock = { now: T0 };
	const answers: unknown[] = [];
	const store = m.store();
	const poller = m.poller({
		store, cachePath, now: () => clock.now,
		listAccounts: async () => names.map((account) => ({ provider: PROVIDER, account, access: async () => ({ access: "fake-token" }) })),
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
const DELEGATED: Options = { ...AGENT, originalInput: { version: 1, inputId: "c1", origin: "delegated", receiptId: "zgw:work-command:c1", textBlocks: ["continue"] } };
const HUMAN: Options = { ...AGENT, originalInput: { version: 1, inputId: "m1", origin: "human", receiptId: "zgw:main:m1", textBlocks: ["다시 해 줘"] } };
const PERSON: Options = { source: "rpc", interactiveUser: true };

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 bug 678: a usage poll keeps extra_usage.is_enabled only when the body holds that boolean",
		async run(m) {
			const read = (payload: unknown) => m.readUsage(PROVIDER, "fake-token", async () => payload);
			deepStrictEqual((await read(body(100, EXTRA_ON))).extraUsage, { enabled: true });
			deepStrictEqual((await read(body(100, EXTRA_OFF))).extraUsage, { enabled: false });
			for (const payload of [body(100), body(100, null), body(100, { is_enabled: "true" }), body(100, { enabled: true })]) {
				ok(!("extraUsage" in await read(payload)), JSON.stringify(payload.extra_usage));
			}
			strictEqual((await read(body(100, EXTRA_ON))).windows instanceof Array, true);
		},
	},
	{
		name: "5179 bug 678: the poller records when extra usage took its state and keeps that time through same-state and failed polls",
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
		name: "5179 bug 678: the shared usage cache keeps a well-formed extra-usage state and drops a malformed one",
		run: (m) => withCache(async (cachePath) => {
			const reading = (extraUsage: unknown) => ({ windows: SPENT, updatedAt: T0, nextAt: T0 + HOUR, extraUsage });
			writeFileSync(cachePath, JSON.stringify({
				accounts: {
					[`${PROVIDER}/good`]: reading({ enabled: true, since: iso(T0) }),
					[`${PROVIDER}/flag`]: reading({ enabled: "yes", since: iso(T0) }),
					[`${PROVIDER}/date`]: reading({ enabled: true, since: "not a date" }),
					[`${PROVIDER}/none`]: reading({ enabled: true }),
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
		name: "5179 bug 678: only extra usage that opened after the block lifts it; the window rule stays",
		run(m) {
			const block = T0 + 2 * STEP;
			const opened = (at: number, enabled = true) => limitsOf({ enabled, since: iso(at) });
			strictEqual(m.showsCapacity(opened(block + 1), block, NOW), true, "opened after the block");
			strictEqual(m.showsCapacity(opened(block), block, NOW), false, "on at the block's own instant");
			strictEqual(m.showsCapacity(opened(T0), block, NOW), false, "already on when the block was stored");
			strictEqual(m.showsCapacity(opened(block + STEP, false), block, NOW), false, "turned off after the block");
			strictEqual(m.showsCapacity(limitsOf(), block, NOW), false, "no extra-usage state: the spent window holds");
			strictEqual(m.showsCapacity({ ...opened(block + 1), error: "rate limited" }, block, NOW), true, "a later failed poll keeps it");
			strictEqual(m.showsCapacity(limitsOf(undefined, ROOM), block, NOW), true, "a window with room still lifts");
			const snapshot = [{ ...opened(block + 1), account: "charged" }, { ...opened(T0), account: "covered" }, { ...limitsOf(), account: "spent" }];
			deepStrictEqual(m.withCapacity(snapshot, PROVIDER, block, NOW), ["charged"]);
		},
	},
	{
		name: "5179 bug 678: the limit store keeps the poll's extra-usage state through a turn's headers and a failed poll",
		run(m) {
			const store = m.store();
			const state = { enabled: true, since: iso(T0) };
			const current = () => store.snapshot().find((entry) => entry.account === "acct");
			store.report(PROVIDER, "acct", { windows: SPENT, extraUsage: state, reportedAt: new Date(T0) });
			deepStrictEqual(current()?.extraUsage, state);
			store.record(PROVIDER, "acct", [WEEK], new Date(T0 + 1_000));
			deepStrictEqual(current()?.extraUsage, state, "a turn's headers keep it");
			store.report(PROVIDER, "acct", { error: "rate limited", reportedAt: new Date(T0 + 2_000) });
			deepStrictEqual(current()?.extraUsage, state, "a failed poll keeps it");
			store.report(PROVIDER, "acct", { windows: SPENT, reportedAt: new Date(T0 + 3_000) });
			strictEqual(current()?.extraUsage, undefined, "a poll without it says nothing about extra usage");
		},
	},
	{
		name: "5179 bug 678: isolate stores that write at the same stamp keep the extra-usage state",
		run(m) {
			const state = { enabled: true, since: iso(T0) };
			const tie = m.store();
			tie.adopt({ ...limitsOf(state), reportedAt: iso(T0) });
			tie.adopt({ provider: PROVIDER, account: "acct", windows: [WEEK], reportedAt: iso(T0) });
			deepStrictEqual(tie.snapshot()[0]?.extraUsage, state, "the same report time combines both sides");
			strictEqual(tie.snapshot()[0]?.windows.length, 2);
			const newer = m.store();
			newer.adopt({ ...limitsOf({ enabled: false, since: iso(T0) }), reportedAt: iso(T0), updatedAt: iso(T0 + STEP) });
			newer.adopt({ ...limitsOf({ enabled: true, since: iso(T0 + STEP) }), reportedAt: iso(T0 + 1_000), updatedAt: iso(T0 + STEP) });
			deepStrictEqual(newer.snapshot()[0]?.extraUsage, { enabled: true, since: iso(T0 + STEP) }, "the later report wins");
		},
	},
	{
		name: "5179 bug 678: the operator's gateway message and a work's start or instruction open a person's turn, so the pool rechecks a held account once",
		async run(m) {
			for (const [mark, where] of [[m.markPrompt, "prompt"], [m.markQueued, "queued"]] as const) {
				for (const options of [HUMAN, DELEGATED]) {
					const rechecked = m.personTurn(mark, options);
					ok(rechecked instanceof Set, `${where} ${JSON.stringify(options.originalInput)}`);
					deepStrictEqual(await m.pool(`held-${where}`, rechecked), { requests: 1, refused: false });
				}
			}
		},
	},
	{
		name: "5179 bug 678: an automated gateway input keeps the pool's refusal, and a person's own input still rechecks",
		async run(m) {
			for (const mark of [m.markPrompt, m.markQueued]) {
				const automated = m.personTurn(mark, AGENT);
				strictEqual(automated, undefined);
				deepStrictEqual(await m.pool("held-automated", automated), { requests: 0, refused: true });
				ok(m.personTurn(mark, PERSON) instanceof Set);
			}
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 extra-usage-release patch binds the subscription-limits files and agent-session.js", run: ({ integrity }) => integrity() },
];

// Only code lines of the patch's added text: its comment lines carry words such as "false" that a mutant could change unseen.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+        const extraUsage = claudeExtraUsage(payload);", lines: 2 },
	{ file: PATCH, anchor: "+export function claudeExtraUsage(payload) {", lines: 3 },
	{ file: PATCH, anchor: "+                    ...(reading.extraUsage === undefined", lines: 1 },
	{ file: PATCH, anchor: "+            return { ...withExtraUsageSince(reading, previous, now)", lines: 1 },
	{ file: PATCH, anchor: "+function withExtraUsageSince(reading, previous, now) {", lines: 6 },
	{ file: PATCH, anchor: "+                    ...(previous.extraUsage === undefined", lines: 1 },
	{ file: PATCH, anchor: "+function sanitizeExtraUsage(value) {", lines: 6 },
	{ file: PATCH, anchor: "+        const extraUsage = sanitizeExtraUsage(reading?.extraUsage);", lines: 1 },
	{ file: PATCH, anchor: "+            ...(extraUsage === undefined ? {} : { extraUsage }),", lines: 1 },
	{ file: PATCH, anchor: "+            ...(previous?.extraUsage === undefined", lines: 1 },
	{ file: PATCH, anchor: "+            ...(report.extraUsage === undefined", lines: 1 },
	{ file: PATCH, anchor: "+        return concurrentRecord(a, newer.windows", lines: 1 },
	{ file: PATCH, anchor: "+    return concurrentRecord(a, [...windows.values()]", lines: 1 },
	{ file: PATCH, anchor: "+        ...(extraUsage === undefined ? {} : { extraUsage }),", lines: 1 },
	{ file: PATCH, anchor: "+    if (extraUsageOpenedSince(limits, since))", lines: 2 },
	{ file: PATCH, anchor: "+function extraUsageOpenedSince(limits, since) {", lines: 3 },
	{ file: PATCH, anchor: "+            markInputTurnOrigin(userMessage", lines: 1 },
	{ file: PATCH, anchor: "+            markInputTurnOrigin(message, inputTurnMark(input)", lines: 1 },
];

export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	RELATIONAL_FLIP,
	{ name: "extra-field-renamed", pattern: /\?\.is_enabled/g, replace: () => "?.enabled" },
	{ name: "poll-skips-since", pattern: /\.\.\.withExtraUsageSince\(reading, previous, now\)/g, replace: () => "...reading" },
	{ name: "since-restarts-each-poll", pattern: /kept\.since/g, replace: () => "new Date(now).toISOString()" },
	{ name: "since-kept-across-change", pattern: /kept\.enabled === reading\.extraUsage\.enabled/g, replace: () => "true" },
	{ name: "cache-drops-extra", pattern: /sanitizeExtraUsage\(reading\?\.extraUsage\)/g, replace: () => "undefined" },
	{ name: "mirror-drops-newer-extra", pattern: /newer\.extraUsage/g, replace: () => "undefined" },
	{ name: "mirror-drops-tied-extra", pattern: /later\(a\.extraUsage, b\.extraUsage\)/g, replace: () => "undefined" },
	{ name: "capacity-skips-extra", pattern: /if \(extraUsageOpenedSince\(limits, since\)\)/g, replace: () => "if (false)" },
	{ name: "enabled-not-required", pattern: /extra\?\.enabled === true && /g, replace: () => "" },
	{ name: "turn-by-attribution", pattern: /rechecksHeldAccount\((options|input)\)/g, replace: (match) => `attributionOf(${match.slice(20, -1)}) === "user"` },
];
