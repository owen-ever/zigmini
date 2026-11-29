import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 354: the account-hold-recheck patch. The prompt preflight of agent-session.js refuses a turn while the session holds
// its provider for a usage limit; only a person's turn (attribution "user") rechecks the hold first. The gateway's
// connection never declares interactive_user, so the operator's "continue" was an automated turn and was refused with the
// old limit text. The patch makes an input sent with originalInput (the gateway's delegated or human original) recheck too.
// These guards run the patched preflight block with the engine's own UnusableEntries, SelectorCooldowns and input-origin.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-account-hold-recheck.patch`;
const SESSION = `${SENPI}/core/agent-session.js`;
const PREFLIGHT_START = "                await this._maybeRestoreFallbackPrimary();\n";
const PREFLIGHT_END = "\n            }\n            catch (error) {\n                releaseStart(false);\n";
const HELPER_LINE = "    return attributionOf(options) === \"user\" || options?.originalInput !== undefined;";

type Model = { readonly provider: string; readonly id: string };
type Failure = { readonly errorMessage: string; readonly retryAfterMs?: number };
type Usage = { readonly provider: string; readonly account: string; readonly windows: readonly { readonly id: string; readonly label: string; readonly usedPercent: number }[]; readonly reportedAt: string };
interface Unusable {
	note(model: Model, failure: Failure): unknown;
	isProviderSpent(provider: string): boolean;
	isUnusable(model: Model): boolean;
	heldFamily(model: Model): unknown;
	[key: string]: unknown;
}
type Options = Readonly<Record<string, unknown>>;
type Preflight = (this: Record<string, unknown>, options: Options) => Promise<string | undefined>;
type Refresh = (provider: string) => void;
export interface Modules {
	readonly preflight: (refresh: Refresh) => Preflight;
	readonly entries: (clock: { now: number }) => Unusable;
	readonly integrity: () => void;
}

function block(text: string, start: string, end: string): string {
	const from = text.indexOf(start);
	if (from < 0 || text.indexOf(start, from + 1) >= 0) throw new Error(`engine_5179_account_hold_anchor:${start.trim().slice(0, 40)}`);
	const to = text.indexOf(end, from);
	if (to < 0) throw new Error("engine_5179_account_hold_preflight_end");
	return text.slice(from, to);
}
function topFunction(text: string, name: string): string {
	return block(text, `\nfunction ${name}(`, "\n}\n") + "\n}\n";
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const session = patched.texts.get(SESSION);
	if (session === undefined) throw new Error(`engine_5179_patched_missing:${SESSION}`);
	const core = join(patched.candidate, SENPI, "core");
	const origin = await import(join(core, "input-origin.js"));
	const { UnusableEntries } = await import(join(core, "retry-fallback/unusable.js"));
	const { SelectorCooldowns } = await import(join(core, "retry-fallback/cooldown.js"));
	const { AccountUsageLimitError } = await import(join(core, "retry-fallback/usage-limit.js"));
	const helpers = ["originOf", "attributionOf", "rechecksHeldAccount"].map((name) => topFunction(session, name)).join("");
	const rechecks = new Function("inputAttributionOf", "inputOriginOf", `${helpers}return rechecksHeldAccount;`)(
		origin.inputAttributionOf, origin.inputOriginOf) as (options: Options) => boolean;
	const body = block(session, PREFLIGHT_START, PREFLIGHT_END);
	const compiled = new Function("rechecksHeldAccount", "refreshSubscriptionUsage", "AccountUsageLimitError",
		`return async function preflight(options) {\n        let claudeRecheckProvider;\n${body}\n        return claudeRecheckProvider;\n    };`);
	const preflight = (refresh: Refresh) => compiled(rechecks, refresh, AccountUsageLimitError) as Preflight;
	return {
		preflight,
		entries: (clock) => new UnusableEntries(new SelectorCooldowns(() => clock.now, () => 0, () => clock.now)) as Unusable,
		integrity: () => {
			patched.integrity([SESSION]);
			strictEqual(session.split("\n").filter((line) => line === HELPER_LINE).length, 1);
			strictEqual(body.split("rechecksHeldAccount(options)").length - 1, 4);
			ok(!body.includes("attributionOf(options)"));
		},
	};
}

const PROVIDER = "fake";
const MODEL: Model = { provider: PROVIDER, id: "fake-1" };
const LIMIT = "You have hit your usage limit.";
const AGENT: Options = { source: "rpc", interactiveUser: false };
const DELEGATED: Options = { ...AGENT, originalInput: { version: 1, inputId: "c1", origin: "delegated", receiptId: "zgw:work-command:c1", textBlocks: ["continue"] } };
const PERSON: Options = { source: "rpc", interactiveUser: true };

function session(modules: Modules, model: Model, extra: { usage?: Usage[]; ownsAccountSelection?: boolean } = {}) {
	const clock = { now: Date.parse("2026-11-27T00:00:00.000Z") };
	const unusable = modules.entries(clock);
	const refreshed: string[] = [];
	const preflight = modules.preflight((provider) => { refreshed.push(provider); });
	const retryFallback = {
		isProviderSpent: (provider: string) => unusable.isProviderSpent(provider),
		accountError: (provider: string) => (unusable.accountError as (p: string) => string | undefined)(provider),
		accountResetAt: (provider: string) => (unusable.accountResetAt as (p: string) => number | undefined)(provider),
		releaseGuessedAccountHold: (provider: string) => (unusable.releaseGuessedAccountHold as (p: string) => boolean)(provider),
		releaseAccountHold: (provider: string) => (unusable.releaseAccountHold as (p: string) => boolean)(provider),
		releaseAccountHoldShownServable: (provider: string, usage: unknown) =>
			(unusable.releaseAccountHoldShownServable as (p: string, u: unknown) => boolean)(provider, usage),
		heldFamily: (current: Model) => unusable.heldFamily(current),
		widenedFamiliesOf: (provider: string) => (unusable.widenedFamiliesOf as (p: string) => unknown)(provider),
		resetTurn() {},
		tryFallback: async () => false,
	};
	const self: Record<string, unknown> = {
		model, _pendingModelSwitch: undefined, _fallbackTurnFailures: [],
		_retryFallback: retryFallback,
		_maybeRestoreFallbackPrimary: async () => {},
		_pooledAccountHealth: async () => undefined,
		_usageOfSelectableAccounts: async () => extra.usage ?? [],
		_modelRuntime: { getRegisteredProviderConfig: () => ({ ownsAccountSelection: extra.ownsAccountSelection === true }) },
	};
	return { clock, unusable, refreshed, run: (options: Options) => preflight.call(self, options) };
}

const refused = (error: unknown) => error instanceof Error && error.name === "AccountUsageLimitError";

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 an automated input keeps a guessed account hold after the provider recovered (senpi#3131)",
		async run(modules) {
			const s = session(modules, MODEL);
			s.unusable.note(MODEL, { errorMessage: LIMIT });
			await rejects(s.run(AGENT), refused);
			strictEqual(s.unusable.isProviderSpent(PROVIDER), true);
			deepStrictEqual(s.refreshed, []);
		},
	},
	{
		name: "5179 a delegated original input rechecks a guessed account hold and goes on (bug 354)",
		async run(modules) {
			const s = session(modules, MODEL);
			s.unusable.note(MODEL, { errorMessage: LIMIT });
			strictEqual(await s.run(DELEGATED), undefined);
			strictEqual(s.unusable.isProviderSpent(PROVIDER), false);
			deepStrictEqual(s.refreshed, [PROVIDER]);
		},
	},
	{
		name: "5179 a person's input (interactive_user) without originalInput still rechecks the hold",
		async run(modules) {
			const s = session(modules, MODEL);
			s.unusable.note(MODEL, { errorMessage: LIMIT });
			strictEqual(await s.run(PERSON), undefined);
			strictEqual(s.unusable.isProviderSpent(PROVIDER), false);
		},
	},
	{
		name: "5179 a delegated input keeps a hold whose reset the provider stated while no newer usage shows capacity",
		async run(modules) {
			const s = session(modules, MODEL);
			s.unusable.note(MODEL, { errorMessage: LIMIT, retryAfterMs: 60 * 60_000 });
			await rejects(s.run(DELEGATED), refused);
			strictEqual(s.unusable.isProviderSpent(PROVIDER), true);
			deepStrictEqual(s.refreshed, [PROVIDER]);
		},
	},
	{
		name: "5179 a stated hold lifts for a delegated input once usage reported after the hold shows capacity",
		async run(modules) {
			const usage: Usage[] = [];
			const s = session(modules, MODEL, { usage });
			s.unusable.note(MODEL, { errorMessage: LIMIT, retryAfterMs: 60 * 60_000 });
			s.clock.now += 60_000;
			usage.push({ provider: PROVIDER, account: "a", windows: [{ id: "5h", label: "5h", usedPercent: 12 }], reportedAt: new Date(s.clock.now).toISOString() });
			strictEqual(await s.run(DELEGATED), undefined);
			strictEqual(s.unusable.isProviderSpent(PROVIDER), false);
		},
	},
	{
		name: "5179 a weekly family hold binds an automated input but lets a delegated input try the family",
		async run(modules) {
			const opus: Model = { provider: PROVIDER, id: "claude-opus-5" };
			const weekly = "You have hit your weekly usage limit.";
			const automated = session(modules, opus);
			automated.unusable.note(opus, { errorMessage: weekly });
			ok(automated.unusable.heldFamily(opus) !== undefined);
			await rejects(automated.run(AGENT), refused);
			const delegated = session(modules, opus);
			delegated.unusable.note(opus, { errorMessage: weekly });
			strictEqual(await delegated.run(DELEGATED), undefined);
			ok(delegated.unusable.heldFamily(opus) !== undefined, "the family hold itself stays");
		},
	},
	{
		name: "5179 a delegated input's account recheck leaves another model's own limit in place",
		async run(modules) {
			const other: Model = { provider: PROVIDER, id: "fake-2" };
			const s = session(modules, MODEL);
			s.unusable.note(other, { errorMessage: "You have hit your usage limit for this model." });
			s.unusable.note(MODEL, { errorMessage: LIMIT });
			strictEqual(await s.run(DELEGATED), undefined);
			strictEqual(s.unusable.isProviderSpent(PROVIDER), false);
			strictEqual(s.unusable.isUnusable(other), true);
		},
	},
	{
		name: "5179 a delegated input on a pool that owns account selection defers the hold to the pool, an automated one is refused",
		async run(modules) {
			const claude: Model = { provider: "anthropic-subscription", id: "claude-sonnet-5" };
			const delegated = session(modules, claude, { ownsAccountSelection: true });
			delegated.unusable.note(claude, { errorMessage: LIMIT, retryAfterMs: 60 * 60_000 });
			strictEqual(await delegated.run(DELEGATED), claude.provider);
			const automated = session(modules, claude, { ownsAccountSelection: true });
			automated.unusable.note(claude, { errorMessage: LIMIT, retryAfterMs: 60 * 60_000 });
			await rejects(automated.run(AGENT), refused);
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 account-hold-recheck patch binds agent-session.js", run: ({ integrity }) => integrity() },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: `+${HELPER_LINE}`, lines: 1 },
	{ file: PATCH, anchor: "+                    rechecksHeldAccount(options))", lines: 1 },
	{ file: PATCH, anchor: "+                    if (rechecksHeldAccount(options))", lines: 1 },
	{ file: PATCH, anchor: "+                    !(rechecksHeldAccount(options) && this._retryFallback.releaseGuessedAccountHold(model.provider))) {", lines: 1 },
	{ file: PATCH, anchor: "+                const heldFamily = this.model && !this._pendingModelSwitch && !rechecksHeldAccount(options)", lines: 1 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place.
const HELPER = /^\+ {4}return attributionOf\(options\) === "user" \|\| options\?\.originalInput !== undefined;$/g;
const CALL = /rechecksHeldAccount\(options\)/g;
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "original-input-ignored", pattern: HELPER, replace: () => "+    return attributionOf(options) === \"user\";" },
	{ name: "person-turn-ignored", pattern: HELPER, replace: () => "+    return options?.originalInput !== undefined;" },
	{ name: "every-input-rechecks", pattern: HELPER, replace: () => "+    return true;" },
	{ name: "and-for-or", pattern: HELPER, replace: () => "+    return attributionOf(options) === \"user\" && options?.originalInput !== undefined;" },
	{ name: "original-input-inverted", pattern: HELPER, replace: () => "+    return attributionOf(options) === \"user\" || options?.originalInput === undefined;" },
	{ name: "call-reverted-to-stock", pattern: CALL, replace: () => "attributionOf(options) === \"user\"" },
	{ name: "call-negated", pattern: CALL, replace: () => "!rechecksHeldAccount(options)" },
];
