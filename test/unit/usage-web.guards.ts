import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as WebI18n from "../../web/i18n.js";
import type * as InsightWeb from "../../web/insight.js";
import type * as UsageWeb from "../../web/usage.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { SwitchPage } from "../fixtures/switch-page.ts";
import { FakeDocument, type FakeEl, FakeStorage, press } from "../fixtures/tour-dom.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Mutation guard tests for the AI subscription usage of the side column (web/usage.js): the answer at its boundary, the blocks
// and their order, the bar and its even-pace mark, the time to a reset, the number of the folded strip and the accounts its mark
// is for, and the panel with its switch, its states, its details and its keyboard focus. They take the modules as a parameter so
// the mutation run can execute them against a mutated copy. A text of the page is compared with what the dictionary gives for
// its key, never with words written out here; every time is counted from NOW.

export interface Modules {
	readonly usage: typeof UsageWeb;
	readonly insight: typeof InsightWeb;
	readonly i18n: typeof WebI18n;
	/** The text of web/app.js. */
	readonly app: string;
}

const NOW = Date.parse("2026-12-29T03:00:00.000Z");
const HOUR = 3_600_000;
const WEEK = 604_800;
const SESSION = 18_000;
/** A time [hours] from NOW, as the gateway sends it. */
const at = (hours: number): string => new Date(NOW + hours * HOUR).toISOString();
const READ = at(-0.05);

interface Win { label: string; model: string | null; seconds: number | null; usedPercent: number; resetsAt: string | null }
const win = (label: string, usedPercent: number, hoursLeft: number | null, model: string | null = null, seconds: number | null = WEEK): Win =>
	({ label, model, seconds, usedPercent, resetsAt: hoursLeft === null ? null : at(hoursLeft) });
const account = (provider: string, number: number, windows: readonly unknown[], extra: object = {}) =>
	({ provider, number, name: number === 1 ? "default" : `login-${number}`, pinned: false, state: "ok", windows, readAt: READ, lastUsedAt: null, ...extra });
/** A session and a week: the week is the limit the blocks and the strip read. */
const week = (used: number, hoursLeft = 84): Win[] => [win("5h", 99, 2, null, SESSION), win("7d", used, hoursLeft)];

/** Three Claude accounts with a week and a Fable week each (the first is pinned), then two ChatGPT accounts with a week. [sessions]: the Claude accounts have a five-hour limit too. */
function body(sessions = false) {
	const session = (used: number, hoursLeft: number) => (sessions ? [win("5h", used, hoursLeft, null, SESSION)] : []);
	return {
		accounts: [
			account("claude", 1, [...session(20, 2), win("7d", 58, 42), win("7d fable", 72, 42, "fable")], { pinned: true }),
			account("claude", 2, [...session(34, 3), win("7d", 36, 126), win("7d fable", 49, 126, "fable")]),
			account("claude", 3, [...session(48, 4), win("7d", 24, 84), win("7d fable", 38, 84, "fable")]),
			account("chatgpt", 1, [win("7d", 100, 153)]),
			account("chatgpt", 2, [win("7d", 65, 167)]),
		],
		readAt: READ,
	};
}

type Answer = { readonly status: number; readonly body: unknown } | "down" | "no-json";
const good = (answer: unknown): Answer => ({ status: 200, body: answer });
const refused = (status: number, error?: string): Answer => ({ status, body: error === undefined ? {} : { error } });

/** The panel on a page of its own. Every read takes the next answer; the last one repeats. [gate] holds a read until it resolves; [now] is the page's clock where a test moves it. */
function rig(m: Modules, answers: readonly Answer[], options: { storage?: FakeStorage; gate?: Promise<void>; now?: () => number } = {}) {
	const doc = new FakeDocument();
	const section = doc.createElement("section");
	doc.body.append(section);
	const storage = options.storage ?? new FakeStorage();
	const calls = { fetch: 0, fold: 0, accounts: [] as unknown[], signIn: [] as unknown[] };
	const queue = [...answers];
	const panel = m.usage.createUsagePanel({
		section: section as unknown as HTMLElement, storage, now: options.now ?? (() => NOW),
		fetchUsage: async () => {
			calls.fetch += 1;
			if (options.gate) await options.gate;
			const next = queue.length > 1 ? queue.shift()! : queue[0]!;
			if (next === "down") throw new Error("the gateway does not answer");
			if (next === "no-json") return { status: 200, json: () => Promise.reject(new Error("not JSON")) };
			return { status: next.status, json: async () => next.body };
		},
		openAccounts: (target) => { calls.accounts.push(target); }, fold: () => { calls.fold += 1; }, onSignIn: (target) => { calls.signIn.push(target); },
	});
	return { doc, section, storage, calls, panel };
}

/** A clock and the timers of a page, which nothing waits for: `to` moves the time and runs what is due by then, as a browser does. `page` stands in for the page's own. */
function clock() {
	let now = NOW, last = 0;
	const timers = new Map<number, { readonly delay: number; readonly due: number; readonly run: () => void }>();
	return {
		now: () => now, timers,
		page: {
			Date: { now: () => now, parse: Date.parse }, clearTimeout: (id: number | null) => void timers.delete(id!),
			setTimeout: (run: () => void, delay: number) => { timers.set(++last, { delay, due: now + delay, run }); return last; },
		},
		to(time: number) {
			now = time;
			for (const [id, timer] of [...timers]) if (timer.due <= now && timers.delete(id)) timer.run();
		},
	};
}

const texts = (root: FakeEl, selector: string): string[] => root.querySelectorAll(selector).map((el) => el.textContent);
const attrs = (root: FakeEl, selector: string, name: string): (string | null)[] => root.querySelectorAll(selector).map((el) => el.getAttribute(name));

/** The control of [root] that a redraw knows by [name]. */
function named(root: FakeEl, name: string): FakeEl {
	const found = root.querySelectorAll("[data-focus]").find((el) => el.dataset.focus === name);
	ok(found, `no control named ${name}`);
	return found;
}

const has = (root: FakeEl, name: string): boolean => root.querySelectorAll("[data-focus]").some((el) => el.dataset.focus === name);

/** The time to a reset in the words of the page's language, as the panel says it to a screen reader and in the details. */
function spoken(m: Modules, ms: number): string {
	return m.usage.untilParts(ms).map(([count, unit]) => new Intl.NumberFormat(m.insight.locale(), { style: "unit", unit, unitDisplay: "long" }).format(count)).join(" ");
}

/** The columns of the block at [index], as what a sighted reader sees of each: number, percent, bar, mark, time. */
function columns(section: FakeEl, index: number) {
	const block = section.querySelectorAll(".usage-limit")[index]!;
	return block.querySelectorAll(".usage-account").map((column) => ({
		number: column.querySelector(".usage-number")?.textContent ?? null,
		percent: column.querySelector(".usage-percent")?.textContent ?? null,
		fill: column.querySelector(".usage-fill")?.getAttribute("style") ?? null,
		pace: column.querySelector(".usage-pace")?.getAttribute("style") ?? null,
		until: column.querySelector(".usage-until")?.textContent ?? null,
	}));
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the answer is read at its boundary: a malformed answer is none, and a malformed account or window is left out", run: (m) => {
		const parsed = m.usage.parseUsage(body(true));
		deepStrictEqual(parsed?.accounts[0], {
			provider: "claude", number: 1, name: "default", pinned: true, state: "ok", readAt: READ, lastUsedAt: null,
			windows: [
				{ label: "5h", model: null, seconds: SESSION, used: 20, resetsAt: at(2) },
				{ label: "7d", model: null, seconds: WEEK, used: 58, resetsAt: at(42) },
				{ label: "7d fable", model: "fable", seconds: WEEK, used: 72, resetsAt: at(42) },
			],
		});
		deepStrictEqual(parsed?.accounts.map((entry) => `${entry.provider} ${entry.number} ${entry.pinned}`), ["claude 1 true", "claude 2 false", "claude 3 false", "chatgpt 1 false", "chatgpt 2 false"]);
		strictEqual(parsed?.readAt, READ);
		for (const bad of [null, undefined, "x", 5, [], {}, { accounts: "x" }, { accounts: null }]) strictEqual(m.usage.parseUsage(bad), null, JSON.stringify(bad));

		const kept = account("claude", 2, "x" as unknown as unknown[], { pinned: "yes", readAt: "nope", lastUsedAt: at(-1) });
		const accounts = [null, "x", 5, account("other", 1, []), account("claude", 0, []), account("claude", 1.5, []), account("claude", 1, [], { name: 5 }), account("claude", 1, [], { state: "resting" }), kept];
		deepStrictEqual(m.usage.parseUsage({ accounts, readAt: 5 }), {
			accounts: [{ provider: "claude", number: 2, name: "login-2", pinned: false, state: "ok", windows: [], readAt: null, lastUsedAt: at(-1) }], readAt: null,
		});

		const plain = win("7d", 58, 42);
		const windows = [
			null, "x", { ...plain, label: 5 }, { ...plain, usedPercent: "58" }, { ...plain, usedPercent: Number.POSITIVE_INFINITY },
			{ ...plain, usedPercent: 150 }, { ...plain, usedPercent: -3 }, { ...plain, usedPercent: 0 }, { ...plain, usedPercent: 41.6 },
			{ ...plain, model: "" }, { ...plain, model: 5 }, { ...plain, seconds: 0 }, { ...plain, seconds: -5 }, { ...plain, seconds: "600" }, { ...plain, seconds: 1 },
			{ ...plain, resetsAt: "soon" }, { ...plain, resetsAt: 5 },
		];
		const read = m.usage.parseUsage({ accounts: [account("claude", 1, windows)], readAt: READ })?.accounts[0]?.windows;
		const whole = { label: "7d", model: null, seconds: WEEK, used: 58, resetsAt: at(42) };
		deepStrictEqual(read, [
			{ ...whole, used: 100 }, { ...whole, used: 0 }, { ...whole, used: 0 }, { ...whole, used: 42 },
			whole, whole, { ...whole, seconds: null }, { ...whole, seconds: null }, { ...whole, seconds: null }, { ...whole, seconds: 1 },
			{ ...whole, resetsAt: null }, { ...whole, resetsAt: null },
		]);
	} },
	{ name: "the blocks come in their order, each with a place for every account of its provider", run: (m) => {
		const shape = (answer: unknown) => m.usage.usageLimits(m.usage.parseUsage(answer)!).map(({ provider, model, session, columns: places }) => [provider, session ? "5h" : model, places.map(({ account: owner, window }) => [owner.number, window?.label ?? null])]);
		const weeks = [
			["claude", null, [[1, "7d"], [2, "7d"], [3, "7d"]]],
			["claude", "fable", [[1, "7d fable"], [2, "7d fable"], [3, "7d fable"]]],
			["chatgpt", null, [[1, "7d"], [2, "7d"]]],
		];
		deepStrictEqual(shape(body()), weeks);
		// The five-hour limit stands above the week of its provider, and a provider whose accounts have none has no block for it.
		deepStrictEqual(shape(body(true)), [["claude", "5h", [[1, "5h"], [2, "5h"], [3, "5h"]]], ...weeks]);
		// The models keep the order in which the accounts name them. An account without a limit keeps its place, empty.
		const opus = win("7d opus", 5, 84, "opus");
		const fable = win("7d fable", 6, 84, "fable");
		deepStrictEqual(shape({ accounts: [account("chatgpt", 1, [win("7d", 1, 84)]), account("claude", 1, [opus, win("7d", 2, 84), fable]), account("claude", 2, [fable, win("5h", 3, 2, null, SESSION)]), account("claude", 3, [], { state: "failed" })], readAt: READ }), [
			["claude", "5h", [[1, null], [2, "5h"], [3, null]]],
			["claude", null, [[1, "7d"], [2, null], [3, null]]],
			["claude", "opus", [[1, "7d opus"], [2, null], [3, null]]],
			["claude", "fable", [[1, "7d fable"], [2, "7d fable"], [3, null]]],
			["chatgpt", null, [[1, "7d"]]],
		]);
		// A limit is known by its length: a session of no model is not the weekly limit, a limit of another length is neither, and a model's limit that is no week has no block.
		deepStrictEqual(shape({ accounts: [account("claude", 1, [win("5h", 3, 2, null, SESSION), win("month fable", 4, 84, "fable", null)])], readAt: READ }), [["claude", "5h", [[1, "5h"]]], ["claude", null, [[1, null]]]]);
		deepStrictEqual(shape({ accounts: [account("claude", 1, [win("3h", 3, 2, null, 10_800), win("5h fable", 4, 2, "fable", SESSION)])], readAt: READ }), [["claude", null, [[1, null]]]]);
		// Accounts that weren't read have no five-hour limit to show: the weekly block says why.
		deepStrictEqual(shape({ accounts: [account("claude", 1, [], { state: "failed" }), account("chatgpt", 1, [], { state: "sign_in" })], readAt: READ }), [["claude", null, [[1, null]]], ["chatgpt", null, [[1, null]]]]);
		deepStrictEqual(shape({ accounts: [], readAt: READ }), []);
	} },
	{ name: "how much of a window has passed runs from 0 to 1, and is unknown without its end or its length", run: (m) => {
		const left = (hours: number) => ({ resetsAt: at(hours), seconds: WEEK });
		strictEqual(m.usage.elapsed(left(84), NOW), 0.5);
		strictEqual(m.usage.elapsed(left(42), NOW), 0.75);
		strictEqual(m.usage.elapsed(left(168), NOW), 0);
		strictEqual(m.usage.elapsed(left(336), NOW), 0);
		strictEqual(m.usage.elapsed(left(0), NOW), 1);
		strictEqual(m.usage.elapsed(left(-84), NOW), 1);
		strictEqual(m.usage.elapsed({ resetsAt: null, seconds: WEEK }, NOW), null);
		strictEqual(m.usage.elapsed({ resetsAt: at(84), seconds: null }, NOW), null);
		strictEqual(m.usage.elapsed({ resetsAt: null, seconds: null }, NOW), null);
	} },
	{ name: "a bar shows what is left or what is used, with the even-pace mark where an even use would stand on that side", run: (m) => {
		const window = { used: 58, resetsAt: at(42), seconds: WEEK };
		deepStrictEqual(m.usage.barOf(window, "left", NOW), { percent: 42, pace: 25 });
		deepStrictEqual(m.usage.barOf(window, "used", NOW), { percent: 58, pace: 75 });
		deepStrictEqual(m.usage.barOf({ used: 10, resetsAt: at(115), seconds: WEEK }, "left", NOW), { percent: 90, pace: 68.5 });
		deepStrictEqual(m.usage.barOf({ used: 0, resetsAt: null, seconds: WEEK }, "left", NOW), { percent: 100, pace: null });
		deepStrictEqual(m.usage.barOf({ used: 100, resetsAt: at(10), seconds: null }, "used", NOW), { percent: 100, pace: null });
	} },
	{ name: "the suggested use is the place of the mark in whole percent, and what is suggested as used and as left add up to 100", run: (m) => {
		for (const [used, usedSaid, leftSaid] of [[62, 62, 38], [75, 75, 25], [31.4, 31, 69], [31.5, 32, 68], [0, 0, 100], [100, 100, 0], [0.4, 0, 100], [99.6, 100, 0]] as const) {
			strictEqual(m.usage.suggested(used, "used"), usedSaid, `used ${used}`);
			strictEqual(m.usage.suggested(Math.round((100 - used) * 10) / 10, "left"), leftSaid, `left of ${used}`);
		}
	} },
	{ name: "the time to a reset is its two largest units, in a short form that is the same in every language", run: (m) => {
		const minutes = (count: number) => count * 60_000;
		deepStrictEqual(m.usage.untilParts(minutes(115 * 60)), [[4, "day"], [19, "hour"]]);
		deepStrictEqual(m.usage.untilParts(minutes(192)), [[3, "hour"], [12, "minute"]]);
		deepStrictEqual(m.usage.untilParts(minutes(12)), [[12, "minute"]]);
		const forms = [[115 * 60, "4d 19h"], [48 * 60, "2d 0h"], [24 * 60, "1d 0h"], [24 * 60 - 1, "23h 59m"], [192, "3h 12m"], [60, "1h 0m"], [59.99, "59m"], [12, "12m"], [0, "0m"], [-300, "0m"]] as const;
		for (const [count, form] of forms) strictEqual(m.usage.untilText(minutes(count)), form, String(count));
	} },
	{ name: "the strip's number is the pinned account's week, else that of the account used last, else the average, for the model's provider", run: (m) => {
		const data = (accounts: readonly unknown[]) => m.usage.parseUsage({ accounts, readAt: READ })!;
		const pinned = data([
			account("claude", 1, week(10), { lastUsedAt: at(-1) }), account("claude", 2, week(58), { pinned: true }), account("claude", 3, week(90), { lastUsedAt: at(-0.5) }),
			account("chatgpt", 1, week(77), { pinned: true }),
		]);
		deepStrictEqual(m.usage.usageSummary(pinned, "left", "claude"), { side: "left", percent: 42, basis: "pinned", provider: "claude", number: 2, accounts: 3 });
		deepStrictEqual(m.usage.usageSummary(pinned, "used", "claude"), { side: "used", percent: 58, basis: "pinned", provider: "claude", number: 2, accounts: 3 });
		deepStrictEqual(m.usage.usageSummary(pinned, "left", "chatgpt"), { side: "left", percent: 23, basis: "pinned", provider: "chatgpt", number: 1, accounts: 1 });

		// Without a pinned account: the one used last. An account never used does not count, and of two used at one time the first stays.
		const recent = (stamps: readonly (number | null)[]) => {
			const summary = m.usage.usageSummary(data(stamps.map((hours, index) => account("claude", index + 1, week(10 * (index + 1)), { lastUsedAt: hours === null ? null : at(hours) }))), "used", "claude");
			return [summary?.basis, summary?.number, summary?.percent, summary?.accounts];
		};
		deepStrictEqual(recent([-3, -1, -2]), ["recent", 2, 20, 3]);
		deepStrictEqual(recent([-1, -3, -2]), ["recent", 1, 10, 3]);
		deepStrictEqual(recent([null, -3, null]), ["recent", 2, 20, 3]);
		deepStrictEqual(recent([-3, null, -1]), ["recent", 3, 30, 3]);
		deepStrictEqual(recent([-2, -2, -5]), ["recent", 1, 10, 3]);
		deepStrictEqual(recent([-5, -2, -2]), ["recent", 2, 20, 3]);

		// Without either: the average of the provider's accounts, rounded; what is left is what that rounded use leaves.
		const average = data([account("claude", 1, week(10)), account("claude", 2, week(20)), account("claude", 3, week(31)), account("chatgpt", 1, week(99))]);
		deepStrictEqual(m.usage.usageSummary(average, "used", "claude"), { side: "used", percent: 20, basis: "average", provider: "claude", number: null, accounts: 3 });
		deepStrictEqual(m.usage.usageSummary(average, "left", "claude"), { side: "left", percent: 80, basis: "average", provider: "claude", number: null, accounts: 3 });
		const half = data([account("claude", 1, week(10)), account("claude", 2, week(11))]);
		strictEqual(m.usage.usageSummary(half, "used", "claude")?.percent, 11);
		strictEqual(m.usage.usageSummary(half, "left", "claude")?.percent, 89);
		deepStrictEqual(m.usage.usageSummary(data([account("chatgpt", 1, week(40))]), "used", "chatgpt"), { side: "used", percent: 40, basis: "average", provider: "chatgpt", number: null, accounts: 1 });

		// Only an account with a week of no single model counts: not a pinned one that failed, one with a session alone, or one with a model's week alone.
		const few = data([
			account("claude", 1, [], { state: "failed", pinned: true }), account("claude", 2, [win("5h", 50, 2, null, SESSION)], { lastUsedAt: at(-1) }),
			account("claude", 3, [win("7d fable", 70, 84, "fable")], { lastUsedAt: at(-2) }), account("claude", 4, week(33)),
		]);
		deepStrictEqual(m.usage.usageSummary(few, "used", "claude"), { side: "used", percent: 33, basis: "average", provider: "claude", number: null, accounts: 1 });

		strictEqual(m.usage.usageSummary(null, "left", "claude"), null);
		strictEqual(m.usage.usageSummary(pinned, "left", null), null);
		strictEqual(m.usage.usageSummary(data([account("claude", 1, week(10))]), "left", "chatgpt"), null);
		strictEqual(m.usage.usageSummary(data([]), "left", "claude"), null);
		strictEqual(m.usage.usageSummary(data([account("claude", 1, [], { state: "sign_in" })]), "left", "claude"), null);
	} },
	{ name: "the first account that needs a sign-in is named for the notice, and none when no account needs one", run: (m) => {
		const data = m.usage.parseUsage({ accounts: [account("claude", 1, week(10)), account("claude", 2, [], { state: "sign_in" }), account("chatgpt", 1, [], { state: "sign_in" })], readAt: READ })!;
		deepStrictEqual(m.usage.firstSignIn(data), { provider: "claude", number: 2 });
		strictEqual(m.usage.firstSignIn(m.usage.parseUsage(body())!), null);
	} },
	{ name: "an account has used up its five-hour limit while that limit of no single model shows 100% and its reset has not come, whatever its provider", run: (m) => {
		const session = (used: number, hoursLeft: number | null = 2, model: string | null = null) => win("5h", used, hoursLeft, model, SESSION);
		const found = (accounts: readonly unknown[], now = NOW) => m.usage.usageReached(m.usage.parseUsage({ accounts, readAt: READ }), now);
		// Every provider counts, in the order of the answer, each with the time of its reset. The week, and whose number the strip shows, have no say.
		deepStrictEqual(found([
			account("chatgpt", 2, [session(100, 1.5), win("7d", 16, 84)]), account("claude", 1, [session(40), win("7d", 100, 84)], { pinned: true }),
			account("claude", 3, [session(100, 4)]), account("chatgpt", 1, [session(100, null)]),
		]), [{ provider: "chatgpt", number: 2, resetsAt: at(1.5) }, { provider: "claude", number: 3, resetsAt: at(4) }, { provider: "chatgpt", number: 1, resetsAt: null }]);
		// 100% is the whole percent that the panel shows as nothing left.
		deepStrictEqual(found([99.5, 99.4, 99, 130].map((used, index) => account("claude", index + 1, [session(used)]))).map((one) => one.number), [1, 4]);
		// Not a limit of one model or of another length, not a week at 100%, and not an account without that limit or without a value to show. A value of an earlier read counts, as it is shown.
		const none = [
			account("claude", 1, [session(100, 2, "fable"), win("3h", 100, 2, null, 10_800), win("7d", 100, 84), win("7d fable", 100, 84, "fable")]), account("claude", 2, []),
			...["failed", "sign_in", "not_shared"].map((state, index) => account("chatgpt", index + 1, [session(100)], { state })),
		];
		deepStrictEqual(found(none), []);
		deepStrictEqual(found([...none, account("chatgpt", 4, [session(100)], { state: "stale" })]).map((one) => one.number), [4]);
		// The limit is over at its reset and not a moment before, whatever the last answer says.
		const soon = [account("chatgpt", 1, [session(100, 1)])];
		deepStrictEqual([-1, 0, 1].map((ms) => found(soon, NOW + HOUR + ms).length), [1, 0, 0]);
		deepStrictEqual(found([account("chatgpt", 1, [session(100, -3)])]), []);
		deepStrictEqual(m.usage.usageReached(null, NOW), []);
	} },
	{ name: "the strip's mark of a used-up five-hour limit goes away at the reset by the page's one timer, without a new answer, and the page waits for no reset it does not know", run: async (m) => {
		const t = m.i18n.t;
		const time = clock();
		const limit = (number: number, hoursLeft: number | null) => account("chatgpt", number, [win("5h", 100, hoursLeft, null, SESSION), win("7d", 16, null)]);
		const answer = (...reached: unknown[]) => good({ accounts: [account("claude", 1, [win("7d", 58, null)], { pinned: true }), ...reached], readAt: READ });
		const r = rig(m, [answer(limit(1, 1.5), limit(2, 3)), answer(limit(1, null)), answer(limit(1, 30 * 24)), answer()], { now: time.now });
		const root = r.doc.createElement("div");
		r.doc.body.append(root);
		const strip = m.insight.createStrip({ el: root as unknown as HTMLElement, unfold: () => {}, now: time.now });
		// The page's own function draws the side, with the real panel and the real strip; the default agent's model is Claude's, so the number is not about the accounts at their limit.
		const { renderSide } = appFunctions<{ renderSide: () => void }>(m.app, ["renderSide", "watchReset"], {
			side: { usage: r.panel, strip, todo: { render: () => {} }, work: { update: () => {} } }, boardView: () => ({ slots: [] }), sortedDecisions: () => [],
			inbox: { state: { details: new Map(), counters: {} } }, badgeCount: () => 0, modelConv: "main", modelInfo: null, mainProvider: "claude", connState: "open", lostAt: null,
			resetTimer: null, refreshUsage: () => {}, ...time.page,
		});
		const weekly = t("strip.usage.pinned", { value: t("usage.value.left", { percent: 42 }), provider: "Claude", number: 1, count: 1 });
		const said = (number: number, hours: number) => t("strip.usage.reached", { provider: "ChatGPT", number, time: m.insight.stamp(at(hours), time.now()) });
		const seen = () => [root.querySelectorAll(".strip-reached").length, [...time.timers.values()].map((timer) => timer.delay), named(root, "usage").getAttribute("title")];

		// Before the first answer nobody is known to be at a limit: no mark, and no timer.
		renderSide();
		deepStrictEqual(seen(), [0, [], t("strip.usage.none")]);
		await r.panel.refresh();
		// Two accounts at their limit are one mark and one timer, to the reset that comes first. A side that is drawn again still has one timer.
		for (const draws of [1, 2]) {
			renderSide();
			deepStrictEqual(seen(), [1, [1.5 * HOUR], `${weekly}. ${said(1, 1.5)} ${said(2, 3)}`], String(draws));
		}
		// A moment before the reset nothing is due. At the reset the first account is at no limit any more, and the other one keeps the mark with a timer to its own reset.
		time.to(NOW + 1.5 * HOUR - 1);
		strictEqual(time.timers.size, 1);
		time.to(NOW + 1.5 * HOUR);
		// In between it waits for the time to read again; here nothing answers then.
		deepStrictEqual(seen(), [1, [5_000], `${weekly}. ${said(2, 3)}`]);
		time.to(NOW + 1.5 * HOUR + 5_000);
		deepStrictEqual(seen(), [1, [1.5 * HOUR - 5_000], `${weekly}. ${said(2, 3)}`]);
		time.to(NOW + 3 * HOUR);
		deepStrictEqual([...seen(), r.calls.fetch], [0, [], weekly, 1]);
		// A limit that names no reset keeps its mark until the next answer: there is nothing to wait for.
		await r.panel.refresh();
		renderSide();
		deepStrictEqual(seen().slice(0, 2), [1, []]);
		// A reset further away than a timer can wait, as on a device whose clock is far behind, is waited for in the longest step a timer has and never at once.
		await r.panel.refresh();
		renderSide();
		deepStrictEqual(seen().slice(0, 2), [1, [2_147_483_647]]);
		// The next answer without the limit takes the mark and the timer away.
		await r.panel.refresh();
		renderSide();
		deepStrictEqual(seen(), [0, [], weekly]);
	} },
	{ name: "an answer is worth reading again five seconds after the first reset since it was read, at the earliest a minute after that read, and else never", run: (m) => {
		const again = (resets: readonly (number | null)[], readAt: string | null = at(0)) => {
			const time = m.usage.usageAgainAt(m.usage.parseUsage({ accounts: [account("claude", 1, []), ...resets.map((ms, index) => account("chatgpt", index + 1, [win("7d", 1, null), { ...win("5h", 100, null, null, SESSION), resetsAt: ms === null ? null : new Date(NOW + ms).toISOString() }]))], readAt }));
			return time === null ? null : time - NOW;
		};
		deepStrictEqual([again([HOUR]), again([3 * HOUR, 2 * HOUR, null])], [HOUR + 5_000, 2 * HOUR + 5_000]);
		// The gateway looks again for a reset when a minute has passed since its look, so the page does not ask sooner either.
		deepStrictEqual([1, 59_999, 60_000, 60_001].map((ms) => again([ms])), [65_000, 65_000, 65_000, 65_001]);
		// A reset that had come when the answer was read has nothing new to bring.
		deepStrictEqual([again([0]), again([-1]), again([-HOUR, 2 * HOUR]), again([null]), again([]), again([HOUR], null)], [null, null, 2 * HOUR + 5_000, null, null, null]);
		strictEqual(m.usage.usageAgainAt(null), null);
	} },
	{ name: "from its reset until a new answer a limit of any kind shows that it has reset, without a percent, a fill or a mark, in the blocks and in the details", run: async (m) => {
		const t = m.i18n.t;
		let now = NOW;
		const r = rig(m, [good({ accounts: [account("claude", 1, [win("5h", 100, 1, null, SESSION), win("7d", 58, 2), win("7d fable", 72, 3, "fable")]), account("claude", 2, [win("5h", 30, null, null, SESSION), win("7d", 36, 84), win("7d fable", 49, 84, "fable")])], readAt: READ })], { now: () => now });
		await r.panel.refresh();
		const word = t("usage.state.reset"), note = t("usage.note.reset");
		const cell = (block: number, place = 0) => r.section.querySelectorAll(".usage-limit")[block]!.querySelectorAll(".usage-account")[place]!;
		const draw = (time: number) => { now = time; r.panel.redraw(); return [0, 1, 2].map((block) => texts(cell(block), ".usage-word")); };
		deepStrictEqual(draw(NOW + HOUR - 1), [[], [], []]);
		strictEqual(columns(r.section, 0)[0]?.percent, "0%");
		deepStrictEqual(draw(NOW + HOUR), [[word], [], []]);
		deepStrictEqual(draw(NOW + 2 * HOUR), [[word], [word], []]);
		deepStrictEqual(draw(NOW + 3 * HOUR), [[word], [word], [word]]);
		for (const side of ["used", "left"]) {
			named(r.section, `side:${side}`).click();
			for (const block of [0, 1, 2]) {
				deepStrictEqual(columns(r.section, block)[0], { number: "1", percent: null, fill: null, pace: null, until: null }, `${side} ${block}`);
				deepStrictEqual([cell(block).querySelectorAll(".usage-bar").length, cell(block).querySelectorAll(".usage-mark").length, cell(block).querySelector(".usage-word")?.getAttribute("aria-hidden")], [1, 0, "true"]);
				strictEqual(cell(block).querySelector(".sr-only")?.textContent, `${t("usage.account", { number: 1 })}: ${note}`);
			}
		}
		// The other account keeps its values: its session names no reset, and its weeks have not come to theirs.
		deepStrictEqual([0, 1, 2].map((block) => columns(r.section, block)[1]?.percent), ["70%", "64%", "51%"]);

		now = NOW + 2 * HOUR;
		named(r.section, "details:claude:").click();
		const [first, second] = r.section.querySelectorAll(".usage-detail");
		const rows = first!.querySelectorAll(".usage-window");
		deepStrictEqual(rows.map((row) => texts(row, ".usage-window-name")), [[t("usage.window.hours", { count: 5 })], [t("usage.window.weekly")], [t("usage.window.model", { model: "Fable" })]]);
		deepStrictEqual(rows.map((row) => [texts(row, ".usage-word"), texts(row, ".usage-window-value"), ...[".usage-bar", ".usage-fill", ".usage-pace", ".usage-mark"].map((part) => row.querySelectorAll(part).length)]), [
			[[word], [], 1, 0, 0, 0], [[word], [], 1, 0, 0, 0], [[], [t("usage.value.left", { percent: 28 })], 1, 1, 1, 1],
		]);
		deepStrictEqual(texts(first!, ".usage-window-reset"), [note, note, t("usage.resetLine", { time: spoken(m, HOUR), date: m.insight.stamp(at(3), now) })]);
		deepStrictEqual([texts(second!, ".usage-word"), texts(second!, ".usage-window-reset")[0]], [[], t("usage.noReset")]);
	} },
	{ name: "a reset is asked for once by the page's one timer: the old percent goes at the reset, the request comes five seconds later, and no answer to it brings another before ten minutes", run: async (m) => {
		const MINUTE = 60_000, RESET = NOW + 2 * MINUTE, ASK = RESET + 5_000;
		const reply = (used: number, resetsAt: number, readAt: number) => good({ accounts: [account("chatgpt", 1, [{ ...win("5h", used, null, null, SESSION), resetsAt: new Date(resetsAt).toISOString() }, win("7d", 16, null)])], readAt: new Date(readAt).toISOString() });
		const start = async (...next: Answer[]) => {
			const time = clock(), page = { hidden: false }, r = rig(m, [reply(100, RESET, NOW), ...next], { now: time.now });
			let last = Promise.resolve();
			const usage = { ...r.panel, refresh: (changed?: boolean) => (last = r.panel.refresh(changed)) };
			const { refreshUsage } = appFunctions<{ refreshUsage: () => void }>(m.app, ["renderSide", "watchReset", "refreshUsage"], {
				side: { usage, strip: { render: () => {} }, todo: { render: () => {} }, work: { update: () => {} } }, boardView: () => ({ slots: [] }), sortedDecisions: () => [],
				inbox: { state: { details: new Map(), counters: {} } }, badgeCount: () => 0, modelConv: "main", modelInfo: null, mainProvider: null, connState: "open", lostAt: null,
				resetTimer: null, document: page, USAGE_EVERY_MS: 600_000, usageAskedAt: 0, ...time.page,
			});
			const ask = async () => { refreshUsage(); await last; };
			const to = async (moment: number) => { time.to(moment); await last; };
			await ask();
			return { page, ask, to, fetches: () => r.calls.fetch, waits: () => [...time.timers.values()].map((timer) => timer.delay), shown: () => [columns(r.section, 0)[0]?.percent, texts(r.section, ".usage-word")] };
		};
		const word = m.i18n.t("usage.state.reset");

		const fresh = await start(reply(3, ASK + 5 * HOUR, ASK));
		deepStrictEqual([fresh.fetches(), fresh.waits(), fresh.shown()], [1, [2 * MINUTE], ["0%", []]]);
		await fresh.to(RESET - 1);
		deepStrictEqual([fresh.fetches(), fresh.shown()], [1, ["0%", []]]);
		await fresh.to(RESET);
		deepStrictEqual([fresh.fetches(), fresh.waits(), fresh.shown()], [1, [5_000], [null, [word]]]);
		await fresh.to(ASK - 1);
		await fresh.ask();
		strictEqual(fresh.fetches(), 1);
		await fresh.to(ASK);
		deepStrictEqual([fresh.fetches(), fresh.waits(), fresh.shown()], [2, [5 * HOUR], ["97%", []]]);

		// The gateway's look from before the reset, the provider's old value read anew, a failure and a refusal: each ends the asking until the ten minutes are over, and nothing is waited for.
		for (const answer of [reply(100, RESET, NOW), reply(100, RESET, ASK), "down", refused(503, "maintenance_held")] as const) {
			const old = await start(answer);
			await old.to(RESET);
			await old.to(ASK);
			deepStrictEqual([old.fetches(), old.waits(), old.shown()], [2, [], [null, [word]]], JSON.stringify(answer));
			for (const later of [0, 1, 30_000, 599_999]) {
				await old.to(ASK + later);
				await old.ask();
			}
			strictEqual(old.fetches(), 2, JSON.stringify(answer));
			await old.to(ASK + 600_000);
			await old.ask();
			strictEqual(old.fetches(), 3, JSON.stringify(answer));
		}

		// A page nobody looks at asks nothing and waits for nothing more; it asks once when it is seen again.
		const hidden = await start(reply(3, ASK + 5 * HOUR, ASK + MINUTE));
		hidden.page.hidden = true;
		await hidden.to(RESET);
		await hidden.to(ASK);
		await hidden.ask();
		deepStrictEqual([hidden.fetches(), hidden.waits()], [1, []]);
		await hidden.to(ASK + MINUTE);
		hidden.page.hidden = false;
		await hidden.ask();
		await hidden.ask();
		deepStrictEqual([hidden.fetches(), hidden.shown()], [2, ["97%", []]]);
	} },
	{ name: "before the first answer the panel keeps the room of its blocks, says that it reads, and asks nothing by itself", run: async (m) => {
		const r = rig(m, [good(body())]);
		strictEqual(r.calls.fetch, 0);
		strictEqual(r.section.getAttribute("aria-busy"), "true");
		strictEqual(r.section.querySelectorAll(".usage-ghost").length, 3);
		deepStrictEqual(texts(r.section, ".sr-only"), [m.i18n.t("usage.loading")]);
		strictEqual(r.section.querySelector("#usage-title")?.textContent, m.i18n.t("usage.title"));
		await r.panel.refresh();
		strictEqual(r.calls.fetch, 1);
		strictEqual(r.section.getAttribute("aria-busy"), "false");
		strictEqual(r.section.querySelectorAll(".usage-ghost").length, 0);
		strictEqual(r.section.querySelectorAll(".usage-note").length, 0);
	} },
	{ name: "each limit is a block with its name, the side, how many accounts and one column for each account", run: async (m) => {
		const r = rig(m, [good(body())]);
		await r.panel.refresh();
		const t = m.i18n.t;
		const names = [t("usage.weekly", { provider: "Claude" }), t("usage.model", { provider: "Claude", model: "Fable" }), t("usage.weekly", { provider: "ChatGPT" })];
		deepStrictEqual(texts(r.section, ".usage-limit-name"), names);
		deepStrictEqual(attrs(r.section, ".usage-limit", "data-provider"), ["claude", "claude", "chatgpt"]);
		deepStrictEqual(attrs(r.section, ".usage-accounts", "data-cols"), ["3", "3", "2"]);
		deepStrictEqual(texts(r.section, ".usage-limit-side"), Array(3).fill(t("usage.side.left")));
		const three = `${t("usage.accounts", { count: 3 })} · ${t("usage.details")}`;
		const two = `${t("usage.accounts", { count: 2 })} · ${t("usage.details")}`;
		deepStrictEqual(texts(r.section, ".usage-limit-head .insight-link"), [three, three, two]);
		deepStrictEqual(attrs(r.section, ".usage-limit-head .insight-link", "aria-label"), [`${names[0]}: ${three}`, `${names[1]}: ${three}`, `${names[2]}: ${two}`]);
		deepStrictEqual(columns(r.section, 0), [
			{ number: "1", percent: "42%", fill: "width: 42%", pace: "left: 25%", until: "1d 18h" },
			{ number: "2", percent: "64%", fill: "width: 64%", pace: "left: 75%", until: "5d 6h" },
			{ number: "3", percent: "76%", fill: "width: 76%", pace: "left: 50%", until: "3d 12h" },
		]);
		deepStrictEqual(columns(r.section, 2), [
			{ number: "1", percent: "0%", fill: "width: 0%", pace: "left: 91.1%", until: "6d 9h" },
			{ number: "2", percent: "35%", fill: "width: 35%", pace: "left: 99.4%", until: "6d 23h" },
		]);
		// A screen reader hears one sentence for a column instead of its picture; the bar, which has no words, keeps the mark for it.
		const first = r.section.querySelector(".usage-account")!;
		strictEqual(first.querySelector(".sr-only")?.textContent, [t("usage.account", { number: 1 }), t("usage.value.left", { percent: 42 }), t("usage.resets", { time: spoken(m, 42 * HOUR) })].join(", "));
		deepStrictEqual(first.children.filter((child) => !child.classList.contains("sr-only")).map((child) => child.getAttribute("aria-hidden")), ["true", null, "true"]);
		deepStrictEqual([first.querySelector(".usage-bar")!.textContent, first.querySelectorAll(".usage-bar .usage-mark").length], ["", 1]);
	} },
	{ name: "an account at its five-hour limit shows it above its week, and accounts without that limit show no word of it", run: async (m) => {
		const t = m.i18n.t;
		const r = rig(m, [good({ accounts: [...body().accounts.slice(0, 3), account("chatgpt", 1, [win("5h", 100, 1.5, null, SESSION), win("7d", 16, 84)])], readAt: READ })]);
		await r.panel.refresh();
		const names = [t("usage.weekly", { provider: "Claude" }), t("usage.model", { provider: "Claude", model: "Fable" }), t("usage.session", { provider: "ChatGPT" }), t("usage.weekly", { provider: "ChatGPT" })];
		deepStrictEqual(texts(r.section, ".usage-limit-name"), names);
		strictEqual(new Set(names).size, 4);
		deepStrictEqual(columns(r.section, 2), [{ number: "1", percent: "0%", fill: "width: 0%", pace: "left: 30%", until: "1h 30m" }]);
		deepStrictEqual(columns(r.section, 3), [{ number: "1", percent: "84%", fill: "width: 84%", pace: "left: 50%", until: "3d 12h" }]);
		named(r.section, "side:used").click();
		deepStrictEqual(columns(r.section, 2).map(({ percent, pace }) => [percent, pace]), [["100%", "left: 70%"]]);
		// The details name the limits an account has, and no other.
		const hours = t("usage.window.hours", { count: 5 });
		named(r.section, "details:claude:").click();
		strictEqual(texts(r.section, ".usage-window-name").includes(hours), false);
		named(r.section, "back").click();
		named(r.section, "details:chatgpt:5h").click();
		deepStrictEqual(texts(r.section, ".usage-window-name"), [hours, t("usage.window.weekly")]);
	} },
	{ name: "in the five-hour block an account without that limit keeps its place empty, and a limit that has not started is at 0% without a time", run: async (m) => {
		const t = m.i18n.t;
		const accounts = [account("claude", 1, [win("5h", 0, null, null, SESSION), win("7d", 58, 42)]), account("claude", 2, [win("7d", 36, 126)]), account("claude", 3, [], { state: "failed" }), account("claude", 4, [], { state: "sign_in" })];
		const r = rig(m, [good({ accounts, readAt: READ })]);
		await r.panel.refresh();
		named(r.section, "side:used").click();
		deepStrictEqual(texts(r.section, ".usage-limit-name"), [t("usage.session", { provider: "Claude" }), t("usage.weekly", { provider: "Claude" })]);
		deepStrictEqual(columns(r.section, 0)[0], { number: "1", percent: "0%", fill: "width: 0%", pace: null, until: "" });
		const cells = r.section.querySelectorAll(".usage-limit")[0]!.querySelectorAll(".usage-account");
		deepStrictEqual(cells.map((cell) => [cell.children.length, cell.getAttribute("aria-hidden")]), [[4, null], [0, "true"], [0, "true"], [0, "true"]]);
		deepStrictEqual(texts(r.section, ".usage-limit-head .insight-link"), [`${t("usage.accounts.one")} · ${t("usage.details")}`, `${t("usage.accounts", { count: 4 })} · ${t("usage.details")}`]);
		// The weekly block alone says why an account shows nothing, with its one button to sign in.
		strictEqual(r.section.querySelectorAll(".usage-signin").length, 1);
		deepStrictEqual(r.section.querySelectorAll(".usage-limit")[1]!.querySelectorAll(".usage-word").map((word) => word.textContent), [t("usage.state.failed")]);
		// The button of each block is a control of its own; from the details the focus comes back to the weekly block, as from a model's.
		const names = r.section.querySelectorAll("[data-focus]").map((el) => el.dataset.focus);
		strictEqual(new Set(names).size, names.length);
		named(r.section, "details:claude:5h").focus();
		named(r.section, "details:claude:5h").click();
		named(r.section, "back").click();
		strictEqual(r.doc.activeElement, named(r.section, "details:claude:"));
	} },
	{ name: "the switch turns the percent, the bar and the mark and never the time, and the choice is remembered", run: async (m) => {
		strictEqual(m.usage.SIDE_KEY, "zgw.usage.side");
		const r = rig(m, [good(body())]);
		await r.panel.refresh();
		const radios = () => r.section.querySelectorAll(".usage-side .segment");
		strictEqual(r.section.querySelector(".usage-side")?.getAttribute("role"), "radiogroup");
		deepStrictEqual(radios().map((radio) => [radio.textContent, radio.getAttribute("role"), radio.getAttribute("aria-checked"), radio.tabIndex]), [
			[m.i18n.t("usage.side.used"), "radio", "false", -1], [m.i18n.t("usage.side.left"), "radio", "true", 0],
		]);
		strictEqual(r.storage.getItem("zgw.usage.side"), null);

		named(r.section, "side:used").click();
		strictEqual(r.storage.getItem("zgw.usage.side"), "used");
		deepStrictEqual(radios().map((radio) => [radio.getAttribute("aria-checked"), radio.tabIndex]), [["true", 0], ["false", -1]]);
		deepStrictEqual(columns(r.section, 0)[0], { number: "1", percent: "58%", fill: "width: 58%", pace: "left: 75%", until: "1d 18h" });
		deepStrictEqual(texts(r.section, ".usage-limit-side"), Array(3).fill(m.i18n.t("usage.side.used")));
		strictEqual(r.section.querySelector(".usage-account .sr-only")?.textContent.includes(m.i18n.t("usage.value.used", { percent: 58 })), true);

		// The chosen side again changes nothing; the other one turns everything back.
		r.storage.items.delete("zgw.usage.side");
		named(r.section, "side:used").click();
		strictEqual(r.storage.getItem("zgw.usage.side"), null);
		named(r.section, "side:left").click();
		strictEqual(r.storage.getItem("zgw.usage.side"), "left");
		deepStrictEqual(columns(r.section, 0)[0], { number: "1", percent: "42%", fill: "width: 42%", pace: "left: 25%", until: "1d 18h" });

		// The next page starts with what this browser remembers, and with what is left when it remembers nothing it knows.
		const remembered = new FakeStorage();
		remembered.setItem("zgw.usage.side", "used");
		const next = rig(m, [good(body())], { storage: remembered });
		await next.panel.refresh();
		strictEqual(columns(next.section, 0)[0]?.percent, "58%");
		remembered.setItem("zgw.usage.side", "sideways");
		const unknown = rig(m, [good(body())], { storage: remembered });
		await unknown.panel.refresh();
		strictEqual(columns(unknown.section, 0)[0]?.percent, "42%");
	} },
	{ name: "the head and its switch are the same elements through every draw, so the mark of the switch slides to the other side; it moves for no other draw", run: async (m) => {
		const r = rig(m, [good(body())]), screen = new SwitchPage(r.doc);
		await r.panel.refresh();
		const parts = () => [r.section.children[0]!, r.section.querySelector(".usage-side")!, ...r.section.querySelectorAll(".usage-side .segment")];
		const first = parts(), [, group, used, left] = first;
		const same = () => parts().every((part, at) => part === first[at]);
		screen.lay([used!, left!], [[10, 50], [50, 86]]);
		named(r.section, "side:used").click();
		deepStrictEqual([same(), screen.slides.length, screen.mark(used!)], [true, 1, [50, 86]]);
		screen.now += 120;
		deepStrictEqual(screen.mark(used!), [30, 68]);
		// The other side on the way: the mark turns around from there.
		named(r.section, "side:left").click();
		deepStrictEqual([same(), screen.slides.length, screen.mark(left!)], [true, 2, [30, 68]]);
		// A new read, the page's clock, the details of a provider and another language draw the panel again, and the choice stays.
		await r.panel.refresh();
		r.panel.redraw();
		named(r.section, "details:claude:").click();
		const before = m.i18n.getLanguage();
		try {
			m.i18n.setLanguage(before === "ko" ? "en" : "ko");
			deepStrictEqual([group!.getAttribute("aria-label"), used!.textContent, left!.textContent], ["usage.side", "usage.side.used", "usage.side.left"].map((key) => m.i18n.t(key)));
		} finally {
			m.i18n.setLanguage(before);
		}
		deepStrictEqual([same(), screen.slides.length], [true, 2]);
		const fold = named(r.section, "fold");
		deepStrictEqual([fold.getAttribute("aria-label"), fold.textContent, fold.children[0]?.getAttribute("style")], [m.i18n.t("usage.fold.label"), m.i18n.t("usage.fold"), "--i: var(--i-panel-right-close); --i-size: 15px"]);
	} },
	{ name: "the head is the title, the switch and the fold button, without a word about the mark, and every mark has the suggested use of its side as its tip", run: async (m) => {
		const r = rig(m, [good(body())]);
		await r.panel.refresh();
		deepStrictEqual(r.section.querySelector(".usage-head")!.children.map((part) => part.dataset.focus ?? part.getAttribute("role")), ["title", "radiogroup", "fold"]);
		strictEqual(r.section.querySelector(".usage-head")!.querySelectorAll(".usage-pace").length, 0);
		for (const [side, places] of [["left", [25, 75, 50]], ["used", [75, 25, 50]]] as const) {
			named(r.section, `side:${side}`).click();
			const cells = r.section.querySelectorAll(".usage-limit")[0]!.querySelectorAll(".usage-account");
			deepStrictEqual(cells.map((cell) => cell.querySelectorAll(".usage-mark").map((mark) => mark.getAttribute("data-tip"))), places.map((percent) => [m.i18n.t(`usage.pace.${side}`, { percent })]), side);
			// What a pointer finds lies around the line, and the name says whose suggestion it is with the same words as the tip.
			deepStrictEqual(cells.map((cell) => [cell.querySelector(".usage-pace")!.getAttribute("style"), cell.querySelector(".usage-mark")!.getAttribute("style")]), places.map((percent) => [`left: ${percent}%`, `--at: ${percent}%`]), side);
			deepStrictEqual(cells.map((cell) => cell.querySelector(".usage-mark")!.getAttribute("aria-label")), places.map((percent, i) => `${m.i18n.t("usage.account", { number: i + 1 })}: ${m.i18n.t(`usage.pace.${side}`, { percent })}`), side);
		}
		const marks = r.section.querySelectorAll(".usage-mark");
		strictEqual(marks.length, 8);
		strictEqual(new Set(marks.map((mark) => mark.dataset.focus)).size, 8);
		for (const mark of marks) {
			deepStrictEqual([mark.tag, mark.type, mark.hasAttribute("data-tip-keep"), mark.hasAttribute("data-tip-press")], ["button", "button", true, true]);
			strictEqual([mark, ...mark.ancestors()].some((node) => node.getAttribute("aria-hidden") === "true"), false);
		}
		// The keyboard stays on its mark when the panel draws itself again.
		named(r.section, "pace:claude:2:7d").focus();
		r.panel.redraw();
		strictEqual(r.doc.activeElement, named(r.section, "pace:claude:2:7d"));
	} },
	{ name: "a limit without a known reset, and an account without a value, have a bar with no mark and no tip", run: async (m) => {
		const r = rig(m, [good({ accounts: [account("claude", 1, [win("7d", 40, null)]), account("claude", 2, [win("7d", 40, 84)]), account("claude", 3, [], { state: "failed" }), account("claude", 4, [], { state: "sign_in" })], readAt: READ })]);
		await r.panel.refresh();
		const marks = (root: FakeEl) => [".usage-bar", ".usage-pace", ".usage-mark"].map((part) => root.querySelectorAll(part).length);
		deepStrictEqual(r.section.querySelectorAll(".usage-account").map(marks), [[1, 0, 0], [1, 1, 1], [1, 0, 0], [1, 0, 0]]);
		named(r.section, "details:claude:").click();
		deepStrictEqual(r.section.querySelectorAll(".usage-detail").map(marks), [[1, 0, 0], [1, 1, 1], [0, 0, 0], [0, 0, 0]]);
	} },
	{ name: "the arrow keys of the switch choose the other side and the keyboard focus goes with the choice", run: async (m) => {
		const r = rig(m, [good(body())]);
		await r.panel.refresh();
		const chosen = () => r.section.querySelectorAll(".usage-side .segment").find((radio) => radio.getAttribute("aria-checked") === "true")?.dataset.focus;
		named(r.section, "side:left").focus();
		for (const [key, side] of [["ArrowLeft", "used"], ["ArrowRight", "left"], ["ArrowUp", "used"], ["ArrowDown", "left"]] as const) {
			const pressed = press(r.doc, r.doc.activeElement, key);
			strictEqual(pressed.down.defaultPrevented, true, key);
			strictEqual(chosen(), `side:${side}`, key);
			strictEqual(r.doc.activeElement, named(r.section, `side:${side}`), key);
			strictEqual(r.storage.getItem("zgw.usage.side"), side, key);
		}
		const other = press(r.doc, r.doc.activeElement, "a");
		strictEqual(other.down.defaultPrevented, false);
		strictEqual(chosen(), "side:left");
	} },
	{ name: "a read that is running is not started again: every caller waits for the same one", run: async (m) => {
		let release = () => {};
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const r = rig(m, [good(body())], { gate });
		const first = r.panel.refresh();
		const second = r.panel.refresh();
		strictEqual(first, second);
		strictEqual(r.calls.fetch, 1);
		strictEqual(r.section.querySelectorAll(".usage-ghost").length, 3);
		release();
		await first;
		strictEqual(r.section.querySelectorAll(".usage-limit").length, 3);
		await r.panel.refresh();
		strictEqual(r.calls.fetch, 2);
	} },
	{ name: "when the accounts change during a read it is read once more, and the answer from before the change is not shown", run: async (m) => {
		let release = () => {};
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const two = (first: string, second: string) => good({ accounts: [account("claude", 1, week(10), { name: first, state: first === "a" ? "sign_in" : "ok" }), account("claude", 2, week(20), { name: second })], readAt: READ });
		const r = rig(m, [two("a", "b"), two("b", "a")], { gate });
		const first = r.panel.refresh();
		r.panel.refresh(true);
		r.panel.refresh();
		release();
		await first;
		strictEqual(r.calls.fetch, 2);
		deepStrictEqual(r.calls.signIn, [null], "the page hears nothing of the answer from before");
		await r.panel.refresh(true);
		strictEqual(r.calls.fetch, 3, "without a read that runs, one read is enough");
	} },
	{ name: "the page asks every ten minutes while someone looks at it, at once after a change, and after a change behind its back when it is looked at", run: (m) => {
		const page = { hidden: false }, asked: unknown[] = [];
		let now = 600_000, again: number | null = null;
		const { refreshUsage } = appFunctions<{ refreshUsage: (changed?: boolean) => void }>(m.app, ["refreshUsage"], {
			side: { usage: { refresh: async (changed: unknown) => { asked.push(changed); }, againAt: () => again } }, document: page, Date: { now: () => now }, USAGE_EVERY_MS: 600_000, usageAskedAt: 0, renderSide: () => {},
		});
		const step = (hidden: boolean, changed?: boolean) => { page.hidden = hidden; refreshUsage(changed); return asked.length; };
		deepStrictEqual([step(false), step(false)], [1, 1]);
		deepStrictEqual([step(false, true), step(false)], [2, 2]);
		now += 599_999;
		strictEqual(step(false), 2);
		now += 1;
		strictEqual(step(false), 3);
		deepStrictEqual([step(true, true), step(true), step(false), step(false)], [3, 3, 4, 4]);
		// Within the ten minutes the time of a reset brings one request more, also when the answer still names that time.
		again = now + 1_000;
		now = again - 1;
		strictEqual(step(false), 4);
		now = again;
		deepStrictEqual([step(true), step(false), step(false)], [4, 5, 5]);
		now += 1;
		strictEqual(step(false), 5);
		deepStrictEqual(new Set(asked), new Set([true]), "a read that still runs may be from before the change");
	} },
	{ name: "after every good read the page hears the first account that needs a sign-in, and nothing after a read that failed", run: async (m) => {
		const signIn = { accounts: [account("claude", 1, week(10)), account("claude", 2, [], { state: "sign_in" })], readAt: READ };
		const r = rig(m, [good(signIn), good(body()), "down"]);
		await r.panel.refresh();
		deepStrictEqual(r.calls.signIn, [{ provider: "claude", number: 2 }]);
		await r.panel.refresh();
		deepStrictEqual(r.calls.signIn, [{ provider: "claude", number: 2 }, null]);
		await r.panel.refresh();
		strictEqual(r.calls.signIn.length, 2);
	} },
	{ name: "an account without a value says why in words: a sign-in with its button, a failed read, no limits, a value of an earlier read", run: async (m) => {
		const t = m.i18n.t;
		const stale = at(-0.8);
		const mixed = {
			accounts: [
				account("claude", 1, [win("7d", 58, 42), win("7d fable", 72, 42, "fable")]), account("claude", 2, [], { state: "sign_in", readAt: null }), account("claude", 3, [], { state: "failed", readAt: null }),
				account("chatgpt", 1, [], { state: "not_shared", readAt: null }), account("chatgpt", 2, [win("7d", 65, 167)], { state: "stale", readAt: stale }), account("chatgpt", 3, [win("5h", 9, 2, null, SESSION)]),
			],
			readAt: READ,
		};
		const r = rig(m, [good(mixed)]);
		await r.panel.refresh();
		const cells = (index: number) => r.section.querySelectorAll(".usage-limit")[index]!.querySelectorAll(".usage-account");
		const said = (cell: FakeEl) => cell.querySelector(".sr-only")?.textContent;
		const [first, second, third] = cells(0);
		strictEqual(first?.querySelector(".usage-percent")?.textContent, "42%");
		strictEqual(first?.querySelectorAll(".usage-word").length, 0);

		// A sign-in: no value, and the button that opens the model accounts at that account.
		const button = named(second!, "signin:claude:2");
		strictEqual(button.textContent, t("usage.signIn"));
		strictEqual(button.getAttribute("aria-label"), t("usage.signIn.label", { number: 2 }));
		strictEqual(said(second!), `${t("usage.account", { number: 2 })}: ${t("usage.note.sign_in")}`);
		strictEqual(second?.querySelectorAll(".usage-percent").length, 0);
		strictEqual(second?.querySelectorAll(".usage-fill").length, 0);
		button.click();
		deepStrictEqual(r.calls.accounts, [{ provider: "claude", number: 2 }]);

		deepStrictEqual(texts(third!, ".usage-word"), [t("usage.state.failed")]);
		strictEqual(said(third!), `${t("usage.account", { number: 3 })}: ${t("usage.note.failed")}`);
		strictEqual(has(third!, "signin:claude:3"), false);

		// The five-hour limit of the third ChatGPT account has its own block before this one.
		deepStrictEqual(texts(r.section, ".usage-limit-name")[2], t("usage.session", { provider: "ChatGPT" }));
		const [notShared, kept, noWeek] = cells(3);
		deepStrictEqual(texts(notShared!, ".usage-word"), [t("usage.state.none")]);
		strictEqual(said(notShared!), `${t("usage.account", { number: 1 })}: ${t("usage.note.not_shared")}`);
		deepStrictEqual(texts(noWeek!, ".usage-word"), [t("usage.state.none")]);
		strictEqual(said(noWeek!), `${t("usage.account", { number: 3 })}: ${t("usage.note.none")}`);
		// A value the provider refused to renew shows with the time it was read.
		const asOf = t("usage.asOf", { time: m.insight.stamp(stale, NOW) });
		strictEqual(kept?.querySelector(".usage-percent")?.textContent, "35%");
		deepStrictEqual(texts(kept!, ".usage-stale"), [asOf]);
		strictEqual(said(kept!)?.endsWith(`, ${asOf}`), true);
		strictEqual(first?.querySelectorAll(".usage-stale").length, 0);

		// In a model's block an account without that limit keeps its place, empty, so the columns of one account stand under each other.
		const fable = cells(1);
		deepStrictEqual(fable.map((cell) => [cell.children.length, cell.getAttribute("aria-hidden")]), [[4, null], [0, "true"], [0, "true"]]);
		strictEqual(r.section.querySelectorAll(".usage-limit-head .insight-link")[1]?.textContent, `${t("usage.accounts.one")} · ${t("usage.details")}`);
	} },
	{ name: "with no account signed in the panel says so and offers the way to the model accounts", run: async (m) => {
		const r = rig(m, [good({ accounts: [], readAt: READ })]);
		await r.panel.refresh();
		const note = r.section.querySelector(".usage-note")!;
		strictEqual(note.getAttribute("role"), "status");
		strictEqual(note.children[0]?.textContent, m.i18n.t("usage.empty"));
		strictEqual(r.section.querySelectorAll(".usage-limit").length, 0);
		strictEqual(r.section.querySelectorAll(".usage-ghost").length, 0);
		const open = named(r.section, "accounts");
		strictEqual(open.textContent, m.i18n.t("usage.empty.open"));
		open.click();
		deepStrictEqual(r.calls.accounts, [null]);
	} },
	{ name: "a read that fails says so with Retry, and the last good values stay with the time they were read", run: async (m) => {
		const t = m.i18n.t;
		const line = (section: FakeEl) => section.querySelector(".usage-note")?.children[0]?.textContent ?? null;
		const r = rig(m, [good(body()), refused(500, "boom"), good(body())]);
		await r.panel.refresh();
		await r.panel.refresh();
		strictEqual(line(r.section), t("usage.failed.kept", { time: m.insight.stamp(READ, NOW) }));
		strictEqual(r.section.querySelectorAll(".usage-limit").length, 3);
		strictEqual(columns(r.section, 0)[0]?.percent, "42%");
		const retry = named(r.section, "retry");
		strictEqual(retry.textContent, t("usage.retry"));
		retry.click();
		strictEqual(r.calls.fetch, 3);
		await r.panel.refresh();
		strictEqual(r.calls.fetch, 3);
		strictEqual(line(r.section), null);

		// Without a good read there is nothing to keep: the line and Retry alone.
		for (const answer of [refused(503, "usage_unavailable"), refused(503, "auth_unreadable"), refused(500), refused(404, "maintenance_held"), "down", "no-json", good("x"), good({ accounts: "x" })] as const) {
			const first = rig(m, [answer]);
			await first.panel.refresh();
			strictEqual(line(first.section), t("usage.failed"), JSON.stringify(answer));
			strictEqual(has(first.section, "retry"), true, JSON.stringify(answer));
			strictEqual(first.section.querySelectorAll(".usage-limit").length + first.section.querySelectorAll(".usage-ghost").length, 0, JSON.stringify(answer));
			strictEqual(first.section.getAttribute("aria-busy"), "false");
			deepStrictEqual(first.calls.signIn, []);
		}
	} },
	{ name: "a refusal that passes by itself keeps the last values without a word; before any value the panel says the usage comes soon", run: async (m) => {
		for (const held of [refused(503, "maintenance_held"), refused(409, "session_rotating")]) {
			const r = rig(m, [good(body()), held]);
			await r.panel.refresh();
			await r.panel.refresh();
			strictEqual(r.section.querySelectorAll(".usage-note").length, 0, JSON.stringify(held));
			strictEqual(r.section.querySelectorAll(".usage-limit").length, 3);

			const first = rig(m, [held]);
			await first.panel.refresh();
			strictEqual(first.section.querySelector(".usage-note")?.children[0]?.textContent, m.i18n.t("usage.held"));
			strictEqual(first.section.querySelector(".usage-note")?.children.length, 1);
			strictEqual(first.section.querySelectorAll(".usage-ghost").length, 3);
			strictEqual(has(first.section, "retry"), false);
		}
		// Only the gateway's own two refusals pass by themselves: another error with the same status, or the same error with another status, is a failure.
		for (const failure of [refused(503, "session_rotating"), refused(409, "maintenance_held"), refused(409), { status: 503, body: null }, { status: 503, body: "maintenance_held" }] as const) {
			const r = rig(m, [failure]);
			await r.panel.refresh();
			strictEqual(r.section.querySelector(".usage-note")?.children[0]?.textContent, m.i18n.t("usage.failed"), JSON.stringify(failure));
			strictEqual(has(r.section, "retry"), true);
		}
	} },
	{ name: "the details of a provider open in the place of the blocks: every account with its name, its pin, every window and when it was read", run: async (m) => {
		const t = m.i18n.t;
		const answer = body(true);
		answer.accounts.push(account("chatgpt", 3, [win("2d", 30, null, null, 172_800), win("3h", 12, 1, null, 10_800), win("credits", 7, 5, null, null)], { readAt: null }));
		const r = rig(m, [good(answer)]);
		await r.panel.refresh();
		named(r.section, "details:claude:fable").click();
		strictEqual(r.section.querySelectorAll(".usage-limit").length, 0);
		strictEqual(r.section.querySelector(".usage-details-title")?.textContent, t("usage.details.title", { provider: "Claude" }));
		strictEqual(named(r.section, "back").getAttribute("aria-label"), t("usage.back.label"));
		const cards = () => r.section.querySelectorAll(".usage-detail");
		deepStrictEqual(cards().map((card) => [card.getAttribute("data-provider"), card.querySelector(".usage-number")?.textContent, card.querySelector(".usage-detail-name")?.textContent, texts(card, ".usage-pin")]), [
			["claude", "1", "default", [t("usage.pinned")]], ["claude", "2", "login-2", []], ["claude", "3", "login-3", []],
		]);
		const first = cards()[0]!;
		deepStrictEqual(texts(first, ".usage-window-name"), [t("usage.window.hours", { count: 5 }), t("usage.window.weekly"), t("usage.window.model", { model: "Fable" })]);
		deepStrictEqual(texts(first, ".usage-window-value"), [80, 42, 28].map((percent) => t("usage.value.left", { percent })));
		deepStrictEqual(attrs(first, ".usage-fill", "style"), ["width: 80%", "width: 42%", "width: 28%"]);
		deepStrictEqual(attrs(first, ".usage-pace", "style"), ["left: 40%", "left: 25%", "left: 25%"]);
		// The marks work here as in the blocks, and each is called by its limit.
		deepStrictEqual(attrs(first, ".usage-mark", "data-tip"), [40, 25, 25].map((percent) => t("usage.pace.left", { percent })));
		deepStrictEqual(attrs(first, ".usage-mark", "aria-label"), [40, 25, 25].map((percent, i) => `${texts(first, ".usage-window-name")[i]}: ${t("usage.pace.left", { percent })}`));
		deepStrictEqual(texts(first, ".usage-window-reset"), [
			t("usage.resetLine", { time: spoken(m, 2 * HOUR), date: m.insight.stamp(at(2), NOW) }), t("usage.resetLine", { time: spoken(m, 42 * HOUR), date: m.insight.stamp(at(42), NOW) }),
			t("usage.resetLine", { time: spoken(m, 42 * HOUR), date: m.insight.stamp(at(42), NOW) }),
		]);
		deepStrictEqual(texts(first, ".usage-read"), [t("usage.readAt", { time: m.insight.stamp(READ, NOW) })]);
		strictEqual(first.querySelector(".sr-only")?.textContent, t("usage.account", { number: 1 }));

		// The switch turns the values here too.
		named(r.section, "side:used").click();
		deepStrictEqual(texts(cards()[0]!, ".usage-window-value"), [20, 58, 72].map((percent) => t("usage.value.used", { percent })));
		named(r.section, "side:left").click();

		named(r.section, "back").click();
		strictEqual(r.section.querySelectorAll(".usage-limit").length, 4);
		strictEqual(r.section.querySelectorAll(".usage-details").length, 0);

		// A window is named by its length; one that tells no length keeps the name the gateway gave. Without a reset time it says so, and an account never read says no time.
		named(r.section, "details:chatgpt:").click();
		const last = cards()[2]!;
		deepStrictEqual(texts(last, ".usage-window-name"), [t("usage.window.days", { count: 2 }), t("usage.window.hours", { count: 3 }), "credits"]);
		strictEqual(texts(last, ".usage-window-reset")[0], t("usage.noReset"));
		strictEqual(last.querySelectorAll(".usage-pace").length, 1);
		strictEqual(last.querySelectorAll(".usage-read").length, 0);
	} },
	{ name: "in the details an account without a value says why, with the sign-in button, and a value of an earlier read says of when", run: async (m) => {
		const t = m.i18n.t;
		const stale = at(-30);
		const answer = { accounts: [
			account("claude", 1, [], { state: "sign_in", readAt: null }), account("claude", 2, [], { state: "failed", readAt: null }), account("claude", 3, [], { state: "not_shared", signInAgain: true, readAt: null }),
			account("claude", 4, week(40), { state: "stale", readAt: stale }), account("claude", 5, []),
		], readAt: READ };
		const r = rig(m, [good(answer)]);
		await r.panel.refresh();
		named(r.section, "details:claude:").click();
		const cards = r.section.querySelectorAll(".usage-detail");
		deepStrictEqual(cards.map((card) => texts(card, ".usage-detail-note")), [
			[t("usage.note.sign_in")], [t("usage.note.failed")], [t("usage.note.not_shared.again")], [t("usage.note.stale", { time: m.insight.stamp(stale, NOW) })], [t("usage.note.none")],
		]);
		deepStrictEqual(cards.map((card) => [card.querySelectorAll(".usage-window").length, card.querySelectorAll(".usage-read").length]), [[0, 0], [0, 0], [0, 0], [2, 0], [0, 1]]);
		named(cards[0]!, "signin:claude:1").click();
		deepStrictEqual(r.calls.accounts, [{ provider: "claude", number: 1 }]);
		strictEqual(cards.slice(1).some((card) => card.querySelectorAll(".usage-signin").length > 0), false);
	} },
	{ name: "the keyboard focus goes into the details and comes back to the button that opened them", run: async (m) => {
		const r = rig(m, [good(body())]);
		await r.panel.refresh();
		named(r.section, "details:chatgpt:").focus();
		named(r.section, "details:chatgpt:").click();
		strictEqual(r.doc.activeElement, named(r.section, "back"));
		named(r.section, "back").click();
		strictEqual(r.doc.activeElement, named(r.section, "details:chatgpt:"));
		// From a model's block the details are the provider's, and the focus comes back to the provider's weekly block.
		named(r.section, "details:claude:fable").focus();
		named(r.section, "details:claude:fable").click();
		named(r.section, "back").click();
		strictEqual(r.doc.activeElement, named(r.section, "details:claude:"));
	} },
	{ name: "a redraw keeps the keyboard focus on its control, gives it to the title when the control is gone, and never takes it from outside", run: async (m) => {
		const r = rig(m, [good(body()), "down", good(body())]);
		await r.panel.refresh();
		const before = named(r.section, "fold");
		before.focus();
		await r.panel.refresh();
		strictEqual(r.doc.activeElement, named(r.section, "fold"));
		strictEqual(r.doc.activeElement === before, false);
		// Retry goes away with the line once the read is good again.
		named(r.section, "retry").focus();
		await r.panel.refresh();
		strictEqual(has(r.section, "retry"), false);
		strictEqual(r.doc.activeElement, named(r.section, "title"));
		strictEqual(r.doc.activeElement.id, "usage-title");

		const outside = r.doc.createElement("button");
		r.doc.body.append(outside);
		outside.focus();
		await r.panel.refresh();
		r.panel.redraw();
		strictEqual(r.doc.activeElement, outside);
	} },
	{ name: "through a new read the details stay with their provider, and close when that provider has no account left", run: async (m) => {
		const claude = { accounts: body().accounts.slice(0, 3), readAt: READ };
		const chatgpt = { accounts: body().accounts.slice(3), readAt: READ };
		const r = rig(m, [good(body()), good(body()), good(claude), good(chatgpt)]);
		await r.panel.refresh();
		named(r.section, "details:claude:").click();
		await r.panel.refresh();
		strictEqual(r.section.querySelectorAll(".usage-detail").length, 3);
		await r.panel.refresh();
		strictEqual(r.section.querySelectorAll(".usage-detail").length, 3);
		await r.panel.refresh();
		strictEqual(r.section.querySelectorAll(".usage-details").length, 0);
		deepStrictEqual(texts(r.section, ".usage-limit-name"), [m.i18n.t("usage.weekly", { provider: "ChatGPT" })]);
	} },
	{ name: "more than five accounts share rows of five, the fold button folds the column, and a name from the gateway stays text", run: async (m) => {
		const many = { accounts: [1, 2, 3, 4, 5, 6, 7].map((number) => account("chatgpt", number, week(number * 10), number === 2 ? { name: "<img src=x onerror=1>" } : {})), readAt: READ };
		const r = rig(m, [good(many)]);
		await r.panel.refresh();
		deepStrictEqual(attrs(r.section, ".usage-accounts", "data-cols"), ["5", "5"]);
		deepStrictEqual(r.section.querySelectorAll(".usage-limit").map((block) => block.querySelectorAll(".usage-account").length), [7, 7]);
		const fold = named(r.section, "fold");
		strictEqual(fold.getAttribute("aria-label"), m.i18n.t("usage.fold.label"));
		fold.click();
		strictEqual(r.calls.fold, 1);
		named(r.section, "details:chatgpt:").click();
		deepStrictEqual(texts(r.section, ".usage-detail-name")[1], "<img src=x onerror=1>");
		strictEqual(r.section.querySelectorAll("img").length, 0);
	} },
	{ name: "the panel says everything again in the language the page changes to", run: async (m) => {
		const r = rig(m, [good(body())]);
		await r.panel.refresh();
		const before = m.i18n.getLanguage();
		const other = before === "ko" ? "en" : "ko";
		try {
			m.i18n.setLanguage(other);
			strictEqual(m.i18n.getLanguage(), other);
			strictEqual(r.section.querySelector("#usage-title")?.textContent, m.i18n.t("usage.title"));
			deepStrictEqual(texts(r.section, ".usage-limit-side"), Array(3).fill(m.i18n.t("usage.side.left")));
		} finally {
			m.i18n.setLanguage(before);
		}
		strictEqual(r.section.querySelector("#usage-title")?.textContent, m.i18n.t("usage.title"));
	} },
];

/** The lines of web/usage.js that these guards watch: the mutation run changes them one at a time and every change must fail a guard. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/usage.js", anchor: "function timeOf(" },
	{ file: "web/usage.js", anchor: "function parseWindow(" },
	{ file: "web/usage.js", anchor: "function parseAccount(" },
	{ file: "web/usage.js", anchor: "export function parseUsage(" },
	{ file: "web/usage.js", anchor: "function limitOf(" },
	{ file: "web/usage.js", anchor: "function weekly(" },
	{ file: "web/usage.js", anchor: "export function usageLimits(" },
	{ file: "web/usage.js", anchor: "export function elapsed(" },
	{ file: "web/usage.js", anchor: "export function barOf(" },
	{ file: "web/usage.js", anchor: "export function suggested(" },
	{ file: "web/usage.js", anchor: "export function untilParts(" },
	{ file: "web/usage.js", anchor: "export function usageSummary(" },
	{ file: "web/usage.js", anchor: "function hasReset(" },
	{ file: "web/usage.js", anchor: "function resetAfter(" },
	{ file: "web/usage.js", anchor: "export function usageAgainAt(" },
	{ file: "web/usage.js", anchor: "export function usageReached(" },
	{ file: "web/usage.js", anchor: "export function firstSignIn(" },
	{ file: "web/usage.js", anchor: "function gapOf(" },
	{ file: "web/usage.js", anchor: "function limitName(" },
	{ file: "web/usage.js", anchor: "const empty = ({ window }) =>", lines: 1 },
	{ file: "web/usage.js", anchor: "const more = button(doc, \"insight-link\"", lines: 1 },
	{ file: "web/usage.js", anchor: "function choose(" },
	{ file: "web/usage.js", anchor: "function sideSwitch(" },
	{ file: "web/usage.js", anchor: "function head(" },
	{ file: "web/usage.js", anchor: "keep(section, [head(), ", lines: 1 },
	{ file: "web/usage.js", anchor: "function bar(" },
	{ file: "web/usage.js", anchor: "function column(" },
	{ file: "web/usage.js", anchor: "function windowRow(" },
	{ file: "web/usage.js", anchor: "nextReset: () =>", lines: 1 },
	{ file: "web/usage.js", anchor: "async function read(" },
	{ file: "web/usage.js", anchor: "function refresh(" },
	{ file: "web/app.js", anchor: "function refreshUsage(" },
	{ file: "web/app.js", anchor: "function watchReset(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runMutant runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "web/i18n.js")) as typeof WebI18n;
	i18n.setLanguage("ko");
	return { usage: await import(join(root, "web/usage.js")) as typeof UsageWeb, insight: await import(join(root, "web/insight.js")) as typeof InsightWeb, i18n, app: readFileSync(join(root, "web/app.js"), "utf8") };
};
