import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { importPlaced, type PatchedSource, upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Improvement 687: a provider can list a model and still answer "no such model" (a model configuration error). The engine
// ends such a turn without a fallback (senpi#4282). The table-model-missing patch marked the models the engine's own
// category or agent table picked (`retryFallback.tableModels`) and let only a marked model hand over to its next model.
// Upstream solved the same problem with one switch: a task child's designated chain turns `modelConfigFallback` on whenever
// it has a next model (omo senpi-task/src/runners/designated-fallback-profile.ts:27-31, omo#10832), the host checks and
// keeps it (rpc-input-validation.ts:345, session-registry-types.ts:255-257, method-classes-schema-fields.ts:104,
// agent-session-runtime.ts:147 and :415), and the session hops only with it on and only onto another model
// (agent-session.ts:15597-15598, retry-fallback/controller.ts:190-198). The rule is wider than ours: it does not ask who
// chose the model, so a model the user wrote in omo.json with models after it hands over too. Sessions that are not task
// children (main, works) keep the engine's rule (settings.ts:151, default off). These guards run that path on the
// unmodified sources; the old guards that read the patch's marks have no subject here (see the report).
const RPC = "packages/coding-agent/src/modes/rpc";
const CORE = "packages/coding-agent/src/core";
const VALIDATION = `${RPC}/rpc-input-validation.ts`;
const REGISTRY = `${RPC}/session-registry-types.ts`;
const SCHEMA = `${RPC}/method-classes-schema-fields.ts`;
const SESSION = `${CORE}/agent-session.ts`;
const RUNTIME = `${CORE}/agent-session-runtime.ts`;
const SETTINGS = `${CORE}/retry-fallback/settings.ts`;
const CONTROLLER = `${CORE}/retry-fallback/controller.ts`;
const COOLDOWN = `${CORE}/retry-fallback/cooldown.ts`;
const DESIGNATED = "packages/senpi-task/src/runners/designated-fallback-profile.ts";

interface Profile {
	readonly modelFallback: boolean;
	readonly fallbackChains: Readonly<Record<string, readonly string[]>>;
	readonly modelConfigFallback?: boolean;
}
interface Resolved { readonly modelConfigFallback: boolean; readonly chains: Readonly<Record<string, readonly string[]>> }
type Override = { retry: Record<string, unknown> };
type SettingsManager = { applyOverrides(value: Override): void };
interface Model { readonly id: string; readonly provider: string; readonly [key: string]: unknown }
export interface Modules {
	readonly designated: (model: string, fallbackModels: readonly string[]) => Profile;
	readonly refuses: (profile: unknown) => string | undefined;
	readonly frozen: (profile: Profile) => Profile;
	readonly schema: { readonly known: readonly string[]; readonly required: readonly string[] };
	readonly settings: (retry: unknown, sessionPolicy: boolean) => Resolved;
	/** The session's settings after its opener's profile: the open_session path, then set_retry_fallback of a one-session process. */
	readonly launch: (profile: Profile) => Resolved;
	readonly setForProcess: (profile: Profile) => { readonly settings: Resolved; readonly kept: Profile };
	/** Whether a session on `current` hands this failed answer to its chain. */
	readonly handsOver: (settings: Resolved, current: string, noSuchModel: boolean) => boolean;
}

const LANE = "anthropic";
const MODELS: readonly Model[] = ["claude-opus-5-6", "claude-opus-5-5"].map((id) => ({
	id, name: id, api: "anthropic-messages", provider: LANE, baseUrl: "https://api.anthropic.com", reasoning: true, input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 1_000_000, maxTokens: 128_000,
}));
const NEW = `${LANE}/claude-opus-5-6`, OLD = `${LANE}/claude-opus-5-5`;

/** The omo file with its one engine-free dependency: explicit-pin.ts only re-exports splitModelDecorators from model-decorators.ts. */
function designatedSource(omo: PatchedSource): PatchedSource {
	return { ...omo, read: (path) => path === DESIGNATED ? omo.read(path).replace("\"../senpi/explicit-pin\"", "\"../senpi/model-decorators\"") : omo.read(path) };
}

export async function load(): Promise<Modules> {
	const senpi = upstreamSource("senpi");
	const { designatedFallbackProfile } = (await importPlaced(designatedSource(upstreamSource("omo")), [DESIGNATED]))[DESIGNATED] as
		{ designatedFallbackProfile: Modules["designated"] };
	const rpc = await importPlaced(senpi, [VALIDATION, REGISTRY, SCHEMA]);
	const core = await importPlaced(senpi, [SESSION, RUNTIME]);
	const fallback = await importPlaced(senpi, [SETTINGS, CONTROLLER, COOLDOWN]);
	const { sessionRetryFallbackError } = rpc[VALIDATION] as { sessionRetryFallbackError: Modules["refuses"] };
	const { frozenProfile } = rpc[REGISTRY] as { frozenProfile: (profile: { retryFallback: Profile }) => { retryFallback: Profile } };
	const { RetryFallback } = rpc[SCHEMA] as { RetryFallback: { properties: object; required?: string[] } };
	const { AgentSession } = core[SESSION] as { AgentSession: { prototype: object } };
	const { applyRetryFallbackProfile, AgentSessionRuntime } = core[RUNTIME] as {
		applyRetryFallbackProfile: (manager: SettingsManager, profile: Profile) => void;
		AgentSessionRuntime: { prototype: { setRetryFallback(this: unknown, profile: Profile): void } };
	};
	const { resolveRetryFallbackSettings } = fallback[SETTINGS] as { resolveRetryFallbackSettings: (settings: unknown, options: { sessionPolicy: boolean }) => Resolved };
	const { RetryFallbackController } = fallback[CONTROLLER] as { RetryFallbackController: new (deps: unknown) => object };
	const { SelectorCooldowns } = fallback[COOLDOWN] as { SelectorCooldowns: new (now: () => number) => object };
	const resolved = (apply: (manager: SettingsManager) => void) => {
		let override: Override | undefined;
		apply({ applyOverrides: (value) => { override = value; } });
		return resolveRetryFallbackSettings(override!.retry, { sessionPolicy: true });
	};
	return {
		designated: designatedFallbackProfile,
		refuses: sessionRetryFallbackError,
		frozen: (profile) => frozenProfile({ retryFallback: profile }).retryFallback,
		schema: { known: Object.keys(RetryFallback.properties), required: RetryFallback.required ?? [] },
		settings: (retry, sessionPolicy) => resolveRetryFallbackSettings(retry, { sessionPolicy }),
		launch: (profile) => resolved((manager) => applyRetryFallbackProfile(manager, profile)),
		setForProcess(profile) {
			const runtime = { cwd: "/work", _launchProfile: undefined as { retryFallback: Profile } | undefined, _session: { settingsManager: undefined as SettingsManager | undefined } };
			const settings = resolved((manager) => {
				runtime._session.settingsManager = manager;
				AgentSessionRuntime.prototype.setRetryFallback.call(runtime, profile);
			});
			return { settings, kept: runtime._launchProfile!.retryFallback };
		},
		handsOver(settings, current, noSuchModel) {
			const model = MODELS.find((entry) => `${entry.provider}/${entry.id}` === current)!;
			const silent = { debug() {}, info() {}, warn() {} };
			const controller = new RetryFallbackController({
				getSettings: () => ({ modelFallback: true, chains: settings.chains, revertPolicy: "turn", modelConfigFallback: settings.modelConfigFallback }),
				registry: { find: (provider: string, id: string) => MODELS.find((entry) => entry.provider === provider && entry.id === id), getAll: () => [...MODELS] },
				cooldowns: new SelectorCooldowns(() => 0), logger: silent, switchModel: async () => {}, emit() {},
				getCurrentSelector: () => ({ model }), isAuthAvailable: () => true,
			});
			const own = { model, _retryFallback: controller, _requiredCompactionTurnError: undefined, _requestShapeRecovery: { decide: () => "not-request-shape" } };
			const session = Object.create(AgentSession.prototype, Object.fromEntries(Object.entries(own).map(([key, value]) => [key, { value }]))) as
				{ _isHardErrorFallbackEligible(message: unknown): boolean };
			return session._isHardErrorFallbackEligible({ role: "assistant", provider: LANE, model: model.id, api: "anthropic-messages", stopReason: "error",
				content: [], usage: {}, timestamp: 0, errorMessage: noSuchModel ? `404 model: ${model.id}` : "403 permission_error",
				...(noSuchModel ? { errorCause: { type: "model_config" } } : {}) });
		},
	};
}

/** The whole path of one task child: the profile its designated chain gives, as the host checks, freezes and applies it. */
function childSettings({ designated, refuses, frozen, launch }: Modules, fallbackModels: readonly string[]): Resolved {
	const profile = JSON.parse(JSON.stringify(designated(NEW, fallbackModels))) as Profile;
	strictEqual(refuses(profile), undefined);
	return launch(frozen(profile));
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		// Fails if designated-fallback-profile.ts:27-31 stops turning the switch on for a chain with a next model.
		name: "upstream table-model-missing: a task child's chain with a next model turns modelConfigFallback on; a one-model chain does not",
		run({ designated }) {
			const chain = designated(NEW, [`${OLD}:medium`]);
			strictEqual(chain.modelFallback, true);
			strictEqual(chain.modelConfigFallback, true);
			deepStrictEqual(chain.fallbackChains[NEW], [`${OLD}:medium`]);
			const single = designated(NEW, []);
			strictEqual(single.modelFallback, false);
			strictEqual("modelConfigFallback" in single, false);
		},
	},
	{
		// Fails if rpc-input-validation.ts:345, session-registry-types.ts:255-257 or method-classes-schema-fields.ts:104 change.
		name: "upstream table-model-missing: the host accepts, keeps and types the switch; a non-boolean is refused",
		run({ designated, refuses, frozen, schema }) {
			const profile = designated(NEW, [OLD]);
			strictEqual(refuses(profile), undefined);
			strictEqual(frozen(profile).modelConfigFallback, true);
			ok(refuses({ ...profile, modelConfigFallback: "yes" })?.startsWith("retryFallback must be"));
			strictEqual("modelConfigFallback" in frozen({ modelFallback: true, fallbackChains: { [NEW]: [OLD] } }), false);
			ok(schema.known.includes("modelConfigFallback") && !schema.required.includes("modelConfigFallback"));
		},
	},
	{
		// Fails if agent-session-runtime.ts:147 or :415, or settings.ts:151, drop the switch.
		name: "upstream table-model-missing: a child session opened with the profile, and one in its own process, resolve the switch on",
		run(modules) {
			strictEqual(childSettings(modules, [OLD]).modelConfigFallback, true);
			const { settings, kept } = modules.setForProcess(modules.designated(NEW, [OLD]));
			strictEqual(settings.modelConfigFallback, true);
			strictEqual(kept.modelConfigFallback, true);
		},
	},
	{
		// Fails if agent-session.ts:15597-15598 stops asking the controller, or controller.ts:190-198 hops with the switch off.
		name: "upstream table-model-missing: \"no such model\" hands a task child over to its next model; any other refusal hands over as before",
		run(modules) {
			const child = childSettings(modules, [OLD]);
			strictEqual(modules.handsOver(child, NEW, true), true);
			strictEqual(modules.handsOver(child, NEW, false), true);
			const off = { ...child, modelConfigFallback: false };
			strictEqual(modules.handsOver(off, NEW, true), false);
			strictEqual(modules.handsOver(off, NEW, false), true);
		},
	},
	{
		// Fails if controller.ts:193-195 lets a configuration error hop to the same model at another thinking level.
		name: "upstream table-model-missing: a chain whose only next rung is the same model at another level does not hand over on \"no such model\"",
		run(modules) {
			const sameModel = { modelConfigFallback: true, chains: { [NEW]: [`${NEW}:low`] } };
			strictEqual(modules.handsOver(sameModel, NEW, true), false);
		},
	},
	{
		// Fails if settings.ts:151 turns the switch on by default or a session-file setting that leaves it out.
		name: "upstream table-model-missing: a session opened without the switch, such as main or a work, keeps the engine's rule",
		run({ settings, launch, refuses, handsOver }) {
			strictEqual(settings({}, false).modelConfigFallback, false);
			strictEqual(settings({ fallbackChains: { [NEW]: [OLD] } }, false).modelConfigFallback, false);
			const profile = { modelFallback: true, fallbackChains: { [NEW]: [OLD] } };
			strictEqual(refuses(profile), undefined);
			const opened = launch(profile);
			strictEqual(opened.modelConfigFallback, false);
			strictEqual(handsOver(opened, NEW, true), false);
		},
	},
];
