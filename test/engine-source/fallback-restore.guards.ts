import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { type Engine, type FauxModel, type Opened, type Session, sessionEngine } from "../fixtures/engine-source-session.ts";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 641: the fallback-restore patch. Every Claude account was blocked, so the engine moved main and a work session from
// Claude Opus 5.5 to the chain entry "Claude Fable 5.2 at medium". (a) The switch applied the entry's level, not the level
// the operator chose for the session. (b) The operator signed in again, yet the session stayed on the fallback model: only a
// billing pin listened for a sign-in. Upstream's new default revert policy (`turn`) ends a fallback with its turn, so (b) is
// left only for `cooldown-expiry`. The level guards run a real session with its own fallback controller on scripted models;
// the sign-in guards run the engine's controller with the patched credential-recovery.ts and a fake sign-in id.
const NAME = "fallback-restore";
export const PATCH = patchFile("senpi", NAME);
const CORE = "packages/coding-agent/src/core";
const SESSION = `${CORE}/agent-session.ts`;
const RECOVERY = `${CORE}/retry-fallback/credential-recovery.ts`;
const CONTROLLER = `${CORE}/retry-fallback/controller.ts`;

type Policy = "turn" | "cooldown-expiry" | "never";
type Failure = { readonly errorMessage: string; readonly retryAfterMs?: number };
interface Controller {
	readonly activeState: { readonly pinned: boolean; readonly pinnedByBilling: boolean } | undefined;
	tryFallback(reason: string, failure: Failure): Promise<boolean>;
	maybeRestorePrimary(boundary?: "turn" | "continuation"): Promise<boolean>;
}
/** The private members the guards call on a real session. */
interface Inside {
	readonly _retryFallback: Controller;
	_getThinkingForModelSwitch(model: object, level?: string, selection?: undefined, priority?: "fallback" | "explicit"): { readonly level: string; readonly source: string };
}
export interface Modules {
	readonly engine: Engine;
	readonly controller: (deps: Record<string, unknown>) => Controller;
	readonly cooldowns: (now: () => number) => unknown;
	readonly circuits: (now: () => number) => unknown;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const engine = await sessionEngine(source);
	const placed = await importPlaced(source, [CONTROLLER, RECOVERY]);
	const { RetryFallbackController } = placed[CONTROLLER] as { RetryFallbackController: new (deps: Record<string, unknown>) => Controller };
	const { SelectorCooldowns } = await import(join(source.tree, CORE, "retry-fallback/cooldown.ts"));
	const { FallbackCircuitBreaker, createFallbackCircuitAccess } = await import(join(source.tree, CORE, "retry-fallback/circuit.ts"));
	return {
		engine,
		controller: (deps) => new RetryFallbackController(deps),
		cooldowns: (now) => new SelectorCooldowns(now, () => 0, now),
		circuits: (now) => createFallbackCircuitAccess({
			breaker: new FallbackCircuitBreaker(), owner: () => "guard-session", now, wallNow: now, logger: SILENT,
			settings: () => ({ cooldownMs: 60_000, maxCooldownMs: 30 * 60_000 }),
		}),
		targets: source.targets,
	};
}

const SILENT = { info() {}, debug() {}, warn() {} };

/** `opus` runs xhigh; `fable` stops at high. The shipped chain of Claude Opus names Claude Fable 5.2 at medium too. */
const PROVIDER = "faux-fallback";
const SESSION_MODELS: readonly [FauxModel, FauxModel] = [
	{ id: "opus", reasoning: true, thinkingLevelMap: { xhigh: "xhigh" } },
	{ id: "fable", reasoning: true },
];
const SESSION_SETTINGS = { retry: { enabled: false, fallbackChains: { [`${PROVIDER}/opus`]: [`${PROVIDER}/fable:medium`] } } };
const OVERLOADED: Failure = { errorMessage: "overloaded_error: the service is overloaded" };
const inside = (session: Session): Inside => session as unknown as Inside;
const at = ({ session }: Opened) => `${session.model?.id}:${session.thinkingLevel}`;

/** A session on Opus at `level`, in an engine with or without the gateway's session thinking scope (bug 369). */
async function withSession(m: Modules, scope: "session" | undefined, level: string, run: (opened: Opened) => Promise<void>): Promise<void> {
	const saved = process.env.ZGW_THINKING_SCOPE;
	if (scope === undefined) delete process.env.ZGW_THINKING_SCOPE;
	else process.env.ZGW_THINKING_SCOPE = scope;
	try {
		const opened = await m.engine.open({ models: SESSION_MODELS, modelId: "opus", provider: PROVIDER, settings: SESSION_SETTINGS, thinkingLevel: level });
		try { await run(opened); } finally { await opened.close(); }
	} finally {
		if (saved === undefined) delete process.env.ZGW_THINKING_SCOPE;
		else process.env.ZGW_THINKING_SCOPE = saved;
	}
}

const model = (provider: string, id: string) => ({ provider, id, name: id, reasoning: true, thinkingLevelMap: {} });
const OPUS = model("claude", "opus");
const FABLE = model("other", "fable");
const REGISTRY = { find: (provider: string, id: string) => [OPUS, FABLE].find((entry) => entry.provider === provider && entry.id === id), getAll: () => [OPUS, FABLE] };
// The error every session got on 2026-12-19 when both Claude accounts were blocked (account names left out).
const BLOCKED: Failure = {
	errorMessage: "All Claude accounts for anthropic-subscription are currently blocked (rate limit or auth errors).\n  Soonest automatic retry: 2026-12-19T07:01:48.921Z.",
	retryAfterMs: 48 * 60 * 60_000,
};
const BILLING: Failure = { errorMessage: '429 {"error":{"type":"usage_not_included","message":"not in your plan"}}' };

/** One fallback episode of the engine's controller from Opus, under `policy`, with a fake sign-in id. */
function episode(m: Modules, policy: Policy, signIn: string | undefined = "login-1") {
	const clock = { now: Date.parse("2026-12-19T06:49:00.000Z") };
	const now = () => clock.now;
	const state: { current: { model: typeof OPUS; thinkingLevel: string }; signIn: string | undefined; reads: number } =
		{ current: { model: OPUS, thinkingLevel: "high" }, signIn, reads: 0 };
	const switches: string[] = [];
	const controller = m.controller({
		getSettings: () => ({ modelFallback: true, chains: { "claude/opus": ["other/fable:medium"] }, revertPolicy: policy }),
		registry: REGISTRY,
		cooldowns: m.cooldowns(now),
		circuits: m.circuits(now),
		logger: SILENT,
		switchModel: async (next: typeof OPUS, thinkingLevel: string, reason: string) => {
			state.current = { model: next, thinkingLevel };
			switches.push(reason);
		},
		emit() {},
		getCurrentSelector: () => state.current,
		isAuthAvailable: () => true,
		recoveryRevision: async () => { state.reads += 1; return state.signIn; },
	});
	return { clock, state, switches, controller, on: () => state.current.model.id };
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a scoped session keeps its own level on the fallback model and on the way back (bug 641)",
		run: (m) => withSession(m, "session", "high", async (opened) => {
			const { _retryFallback: fallback } = inside(opened.session);
			strictEqual(await fallback.tryFallback("transient", OVERLOADED), true);
			deepStrictEqual([at(opened), opened.session.thinkingLevelSource], ["fable:high", "session"]);
			strictEqual(await fallback.maybeRestorePrimary("turn"), true);
			strictEqual(at(opened), "opus:high");
		}),
	},
	{
		name: "a scoped level the fallback model lacks is clamped there and comes back on the original",
		run: (m) => withSession(m, "session", "xhigh", async (opened) => {
			const { _retryFallback: fallback } = inside(opened.session);
			strictEqual(await fallback.tryFallback("transient", OVERLOADED), true);
			strictEqual(at(opened), "fable:high");
			strictEqual(await fallback.maybeRestorePrimary("turn"), true);
			strictEqual(at(opened), "opus:xhigh");
		}),
	},
	{
		name: "under cooldown-expiry a sign-in during a transient fallback reverts to the original at the next turn boundary",
		async run(m) {
			const e = episode(m, "cooldown-expiry");
			strictEqual(await e.controller.tryFallback("transient", BLOCKED), true);
			strictEqual(e.on(), "fable");
			e.clock.now += 2 * 60_000;
			strictEqual(await e.controller.maybeRestorePrimary("turn"), false, "no sign-in yet: the open circuit keeps the fallback");
			e.state.signIn = "login-2";
			strictEqual(await e.controller.maybeRestorePrimary("continuation"), false, "a continuation keeps the turn's model");
			strictEqual(e.on(), "fable");
			strictEqual(await e.controller.maybeRestorePrimary("turn"), true, "the sign-in releases the original");
			strictEqual(e.on(), "opus");
			deepStrictEqual(e.switches, ["fallback", "fallback-revert"]);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "terminal OMO (no session scope) keeps the chain entry's level on the fallback model",
		run: (m) => withSession(m, undefined, "high", async (opened) => {
			const { _retryFallback: fallback } = inside(opened.session);
			strictEqual(await fallback.tryFallback("transient", OVERLOADED), true);
			deepStrictEqual([at(opened), opened.session.thinkingLevelSource], ["fable:medium", "fallback"]);
			strictEqual(await fallback.maybeRestorePrimary("turn"), true);
			strictEqual(at(opened), "opus:high");
		}),
	},
	{
		name: "a level a person names for a model still decides a scoped switch",
		run: (m) => withSession(m, "session", "high", async ({ session, model: find }) => {
			const { level, source } = inside(session)._getThinkingForModelSwitch(find("fable"), "low", undefined, "explicit");
			deepStrictEqual([level, source], ["low", "explicit"]);
		}),
	},
	{
		name: "upstream's default policy ends a fallback with its turn, blocked accounts or not, without a sign-in",
		async run(m) {
			const e = episode(m, "turn");
			strictEqual(await e.controller.tryFallback("transient", BLOCKED), true);
			strictEqual(await e.controller.maybeRestorePrimary("continuation"), false);
			strictEqual(e.on(), "fable");
			strictEqual(await e.controller.maybeRestorePrimary("turn"), true);
			strictEqual(e.on(), "opus");
		},
	},
	{
		name: "an episode without a recorded sign-in id, and one whose id is gone, are not released",
		async run(m) {
			const unrecorded = episode(m, "cooldown-expiry");
			unrecorded.state.signIn = undefined;
			strictEqual(await unrecorded.controller.tryFallback("transient", BLOCKED), true);
			unrecorded.state.signIn = "login-2";
			strictEqual(await unrecorded.controller.maybeRestorePrimary("turn"), false);
			const gone = episode(m, "cooldown-expiry");
			strictEqual(await gone.controller.tryFallback("transient", BLOCKED), true);
			gone.state.signIn = "";
			strictEqual(await gone.controller.maybeRestorePrimary("turn"), false);
			deepStrictEqual([unrecorded.on(), gone.on()], ["fable", "fable"]);
		},
	},
	{
		name: "under never an unpinned fallback stays and the sign-in store is not read at a turn boundary",
		async run(m) {
			const e = episode(m, "never");
			strictEqual(await e.controller.tryFallback("transient", BLOCKED), true);
			const reads = e.state.reads;
			e.state.signIn = "login-2";
			strictEqual(await e.controller.maybeRestorePrimary("turn"), false);
			strictEqual(e.on(), "fable");
			strictEqual(e.state.reads, reads);
		},
	},
	{
		name: "a sign-in still releases a billing pin under both staying policies (senpi#4099)",
		async run(m) {
			const expiry = episode(m, "cooldown-expiry");
			strictEqual(await expiry.controller.tryFallback("billing", BILLING), true);
			strictEqual(expiry.controller.activeState?.pinned, true);
			strictEqual(await expiry.controller.maybeRestorePrimary("turn"), false);
			expiry.state.signIn = "login-2";
			strictEqual(await expiry.controller.maybeRestorePrimary("turn"), true);
			const never = episode(m, "never");
			strictEqual(await never.controller.tryFallback("billing", BILLING), true);
			never.state.signIn = "login-2";
			strictEqual(await never.controller.maybeRestorePrimary("turn"), false);
			strictEqual(never.controller.activeState?.pinnedByBilling, false);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes agent-session.ts and credential-recovery.ts only",
		run: ({ targets }) => deepStrictEqual(targets, [SESSION, RECOVERY]),
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: '+					priority === "fallback" && this.settingsManager.isThinkingSessionScoped()', lines: 3 },
	{ file: PATCH, anchor: '+	const endsUnpinned = deps.getSettings().revertPolicy === "cooldown-expiry";', lines: 2 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "fallback-scope-negated", pattern: /this\.settingsManager\.isThinkingSessionScoped\(\)/g, replace: (match) => `!${match}` },
	{ name: "fallback-scope-ignored", pattern: /this\.settingsManager\.isThinkingSessionScoped\(\)/g, replace: () => "false" },
	{ name: "chain-entry-level-kept", pattern: /\[\[this\._scopedThinkingLevel, "session"\]\]/g, replace: () => "[[explicitLevel, priority]]" },
	{ name: "level-source-changed", pattern: /\[\[this\._scopedThinkingLevel, "session"\]\]/g, replace: () => '[[this._scopedThinkingLevel, "fallback"]]' },
	{ name: "terminal-takes-session-level", pattern: /\[\[explicitLevel, priority\]\]/g, replace: () => "[[this._scopedThinkingLevel, priority]]" },
	{ name: "release-only-billing-pin", pattern: / && !endsUnpinned/g, replace: () => "" },
	{ name: "policy-changed", pattern: /"cooldown-expiry"/g, replace: () => '"never"' },
];
