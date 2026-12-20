import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, type Patched, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 641: the fallback-restore patch. Every Claude account was blocked, so the engine moved main and a work session from
// Claude Opus 5.5 to the chain entry "Claude Fable 5.2 at medium". (a) The switch applied the entry's level, not the level
// the operator chose for the session. (b) The operator signed in again, yet the session stayed on the fallback model: the
// fallback was transient (never pinned), and only a billing pin listened for a sign-in, so the original's open circuit
// (up to 30 minutes) and cooldown blocked the revert. These guards run the engine's own RetryFallbackController,
// SelectorCooldowns and circuit breaker with the patched credential-recovery.js, and the patched model-switch level rule,
// through "accounts blocked -> fallback -> sign-in again -> next turn boundary" with fake models and a fake sign-in id.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-fallback-restore.patch`;
const SESSION = `${SENPI}/core/agent-session.js`;
const RECOVERY = `${SENPI}/core/retry-fallback/credential-recovery.js`;
const CONTROLLER = `${SENPI}/core/retry-fallback/controller.js`;
const THINKING = `${SENPI}/core/fallback-restore-guard.js`;

type Model = { readonly provider: string; readonly id: string; readonly name: string; readonly reasoning: boolean; readonly thinkingLevelMap: Record<string, string | null> };
type Selector = { model: Model; thinkingLevel: string };
type Switch = { readonly level: string; readonly source: string };
type Failure = { readonly errorMessage: string; readonly retryAfterMs?: number };
interface Controller {
	tryFallback(reason: string, failure: Failure): Promise<boolean>;
	maybeRestorePrimary(policy: string, boundary?: string): Promise<boolean>;
}
type Thinking = (this: unknown, model: Model, explicitLevel: string | undefined, explicitSelection: undefined, ephemeral: boolean) => Switch;
export interface Modules {
	readonly controller: (deps: Record<string, unknown>) => Controller;
	readonly cooldowns: (now: () => number) => unknown;
	readonly circuits: (now: () => number) => unknown;
	readonly thinking: { readonly _getThinkingForModelSwitch: Thinking; readonly _clampThinkingLevel: (level: string, levels: readonly string[]) => string };
	readonly integrity: () => void;
}

function method(source: string, name: string): string {
	const start = source.indexOf(`\n    ${name}(`);
	const end = source.indexOf("\n    }\n", start);
	if (start < 0 || end < start) throw new Error(`engine_5179_fallback_restore_method:${name}`);
	return source.slice(start, end + 6);
}

export async function modulesOf(patched: Patched): Promise<Modules> {
	const session = patched.texts.get(SESSION);
	if (session === undefined) throw new Error(`engine_5179_patched_missing:${SESSION}`);
	const levels = /^const THINKING_LEVELS_WITH_MAX = .*;$/m.exec(session)?.[0];
	if (levels === undefined) throw new Error("engine_5179_fallback_restore_levels");
	const thinkingText = [
		'import { DEFAULT_THINKING_LEVEL } from "./defaults.js";',
		'import { clampThinkingSelection, getSupportedThinkingLevels } from "./thinking-levels.js";',
		levels,
		`export const session = {${["_getThinkingForModelSwitch", "_clampThinkingLevel"].map((name) => method(session, name)).join(",")}};`,
	].join("\n");
	const controllerText = patched.texts.get(CONTROLLER) ?? readFileSync(join(patched.candidate, CONTROLLER), "utf8");
	const texts = new Map([...patched.texts, [CONTROLLER, controllerText], [THINKING, thinkingText]]);
	const placedWith = { ...patched, texts };
	const fallback = await importPlaced(placedWith, [CONTROLLER, RECOVERY]);
	const thinking = await importPlaced(placedWith, [THINKING]);
	const core = join(patched.candidate, SENPI, "core");
	const { SelectorCooldowns } = await import(join(core, "retry-fallback/cooldown.js"));
	const { FallbackCircuitBreaker, createFallbackCircuitAccess } = await import(join(core, "retry-fallback/circuit.js"));
	const { RetryFallbackController } = fallback[CONTROLLER] as { RetryFallbackController: new (deps: Record<string, unknown>) => Controller };
	return {
		controller: (deps) => new RetryFallbackController(deps),
		cooldowns: (now) => new SelectorCooldowns(now, () => 0, now),
		circuits: (now) => createFallbackCircuitAccess({
			breaker: new FallbackCircuitBreaker(), owner: () => "guard-session", now, wallNow: now, logger: SILENT,
			settings: () => ({ cooldownMs: 60_000, maxCooldownMs: 30 * 60_000 }),
		}),
		thinking: (thinking[THINKING] as { session: Modules["thinking"] }).session,
		integrity: () => {
			patched.integrity([SESSION, RECOVERY]);
			ok(session.includes('                [this._scopedThinkingLevel, "session"],\n                [explicitLevel, "fallback"],\n            ] : [[explicitLevel, "fallback"]]'));
			const recovery = patched.texts.get(RECOVERY) ?? "";
			strictEqual(recovery.split("    if (state.recoveryRevision === undefined || !deps.recoveryRevision)\n").length, 2);
			ok(!recovery.includes("state.pinnedByBilling || state.recoveryRevision"));
		},
	};
}

export async function load(src: string, root: string): Promise<Modules> {
	return modulesOf(await patchedEngine(src, root, PATCH));
}

const SILENT = { info() {}, debug() {}, warn() {}, error() {} };
const UP_TO_HIGH = { off: null, minimal: "minimal", low: "low", medium: "medium", high: "high" };
const OPUS: Model = { provider: "fake", id: "opus", name: "Opus", reasoning: true, thinkingLevelMap: { ...UP_TO_HIGH, xhigh: "xhigh" } };
const FABLE: Model = { provider: "fake", id: "fable", name: "Fable", reasoning: true, thinkingLevelMap: UP_TO_HIGH };
const REGISTRY = { find: (provider: string, id: string) => [OPUS, FABLE].find((model) => model.provider === provider && model.id === id), getAll: () => [OPUS, FABLE] };
// The shipped chain of Claude Opus 5.5 names Claude Fable 5.2 at medium effort (settings.js DEFAULT_FALLBACK_CHAINS).
const CHAINS = { "fake/opus": ["fake/fable:medium"] };
// The error every session got on 2026-12-19 when both Claude accounts were blocked (account names left out).
const BLOCKED: Failure = {
	errorMessage: "All Claude accounts for fake are currently blocked (rate limit or auth errors).\n  Soonest automatic retry: 2026-12-19T07:01:48.921Z.",
	retryAfterMs: 48 * 60 * 60_000,
};
const REFUSED: Failure = { errorMessage: "The model refused this request." };

/**
 * One session on Opus at `level` in an engine with (`scoped`) or without the gateway's session thinking scope. The
 * controller's switch goes through the patched level rule as AgentSession._switchActiveModel does for a fallback.
 */
function episode(m: Modules, options: { scoped: boolean; level: string | undefined; signIn?: string | undefined }) {
	const clock = { now: Date.parse("2026-12-19T06:49:00.000Z") };
	const now = () => clock.now;
	const self = {
		settingsManager: { isThinkingSessionScoped: () => options.scoped, getModelThinkingLevel: () => undefined, getDefaultThinkingLevel: () => undefined },
		_sessionThinkingMemory: { levelFor: () => undefined },
		_scopedThinkingLevel: options.level,
		_lastManualThinkingLevel: undefined,
		_clampThinkingLevel: m.thinking._clampThinkingLevel,
	};
	const switches: { to: string; level: string; reason: string }[] = [];
	const state: { current: Selector; signIn: string | undefined } = {
		current: { model: OPUS, thinkingLevel: options.level ?? "off" },
		signIn: Object.hasOwn(options, "signIn") ? options.signIn : "login-1",
	};
	const controller = m.controller({
		getSettings: () => ({ modelFallback: true, chains: CHAINS, revertPolicy: "cooldown-expiry" }),
		registry: REGISTRY,
		cooldowns: m.cooldowns(now),
		circuits: m.circuits(now),
		logger: SILENT,
		switchModel: async (model: Model, thinking: string, reason: string) => {
			const applied = m.thinking._getThinkingForModelSwitch.call(self, model, thinking, undefined, true);
			state.current = { model, thinkingLevel: applied.level };
			switches.push({ to: `${model.provider}/${model.id}`, level: applied.level, reason });
		},
		emit() {},
		getCurrentSelector: () => state.current,
		isAuthAvailable: () => true,
		recoveryRevision: async () => state.signIn,
	});
	const at = () => `${state.current.model.provider}/${state.current.model.id}:${state.current.thinkingLevel}`;
	return { clock, state, switches, controller, at, boundary: () => controller.maybeRestorePrimary("cooldown-expiry", "turn") };
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 bug 641: a sign-in during a transient fallback reverts to the original model at the next turn boundary",
		async run(m) {
			const e = episode(m, { scoped: false, level: "high" });
			strictEqual(await e.controller.tryFallback("transient", BLOCKED), true);
			strictEqual(e.state.current.model.id, "fable");
			e.clock.now += 2 * 60_000;
			strictEqual(await e.boundary(), false, "no sign-in yet: the open circuit keeps the fallback");
			strictEqual(e.state.current.model.id, "fable");
			e.state.signIn = "login-2";
			e.clock.now += 60_000;
			strictEqual(await e.boundary(), true, "the sign-in releases the original at the next turn boundary");
			strictEqual(e.state.current.model.id, "opus");
			deepStrictEqual(e.switches.map((s) => s.reason), ["fallback", "fallback-revert"]);
		},
	},
	{
		name: "5179 bug 641: a sign-in leaves a refusal pin in place",
		async run(m) {
			const e = episode(m, { scoped: false, level: "high" });
			strictEqual(await e.controller.tryFallback("refusal", REFUSED), true);
			e.state.signIn = "login-2";
			e.clock.now += 31 * 60_000;
			strictEqual(await e.boundary(), false);
			strictEqual(e.state.current.model.id, "fable");
		},
	},
	{
		name: "5179 bug 641: an episode without a recorded sign-in id is not released by a later one",
		async run(m) {
			const e = episode(m, { scoped: false, level: "high", signIn: undefined });
			strictEqual(await e.controller.tryFallback("transient", BLOCKED), true);
			e.state.signIn = "login-2";
			e.clock.now += 60_000;
			strictEqual(await e.boundary(), false);
			strictEqual(e.state.current.model.id, "fable");
		},
	},
	{
		name: "5179 bug 641: a scoped session keeps its own level on the fallback model and back after a sign-in",
		async run(m) {
			const e = episode(m, { scoped: true, level: "high" });
			strictEqual(await e.controller.tryFallback("transient", BLOCKED), true);
			strictEqual(e.at(), "fake/fable:high");
			e.state.signIn = "login-2";
			e.clock.now += 60_000;
			strictEqual(await e.boundary(), true);
			strictEqual(e.at(), "fake/opus:high");
		},
	},
	{
		name: "5179 bug 641: a scoped level the fallback model lacks is clamped there and comes back on the original",
		async run(m) {
			const e = episode(m, { scoped: true, level: "xhigh" });
			strictEqual(await e.controller.tryFallback("transient", BLOCKED), true);
			strictEqual(e.at(), "fake/fable:high");
			e.state.signIn = "login-2";
			e.clock.now += 60_000;
			strictEqual(await e.boundary(), true);
			strictEqual(e.at(), "fake/opus:xhigh");
		},
	},
	{
		name: "5179 bug 641: terminal OMO (no session scope) and a scoped session without a level keep the chain entry's level",
		async run(m) {
			const terminal = episode(m, { scoped: false, level: "high" });
			strictEqual(await terminal.controller.tryFallback("transient", BLOCKED), true);
			strictEqual(terminal.at(), "fake/fable:medium");
			const unset = episode(m, { scoped: true, level: undefined });
			strictEqual(await unset.controller.tryFallback("transient", BLOCKED), true);
			strictEqual(unset.at(), "fake/fable:medium");
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 fallback-restore patch binds agent-session.js and credential-recovery.js", run: ({ integrity }) => integrity() },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+            ? this.settingsManager.isThinkingSessionScoped() ? [", lines: 4 },
	{ file: PATCH, anchor: "+    if (state.recoveryRevision === undefined || !deps.recoveryRevision)", lines: 1 },
];

const SCOPE = /this\.settingsManager\.isThinkingSessionScoped\(\)/g;
const OWN = /\[this\._scopedThinkingLevel, "session"\]/g;
const RUNG = /^\+ {16}\[explicitLevel, "fallback"\],$/g;
const STOCK = /\[\[explicitLevel, "fallback"\]\]/g;
const RELEASE = /if \(state\.recoveryRevision === undefined/g;
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "fallback-scope-ignored", pattern: SCOPE, replace: () => "false" },
	{ name: "fallback-scope-always", pattern: SCOPE, replace: () => "true" },
	{ name: "own-level-dropped", pattern: OWN, replace: () => "[undefined, \"session\"]" },
	{ name: "rung-level-first", pattern: OWN, replace: () => "[explicitLevel, \"fallback\"]" },
	{ name: "rung-level-dropped", pattern: RUNG, replace: () => "+                [undefined, \"fallback\"]," },
	{ name: "terminal-takes-session-level", pattern: STOCK, replace: () => "[[this._scopedThinkingLevel, \"session\"]]" },
	{ name: "release-only-billing-pin", pattern: RELEASE, replace: () => "if (!state.pinnedByBilling || state.recoveryRevision === undefined" },
];
