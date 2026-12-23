import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Improvement 687: a provider can list Claude Opus 5.6 and still answer "no such model" (HTTP 404 not_found_error, or model_not_found on
// the Claude subscription lane). The engine ends such a turn without a fallback, because another model would answer a request the caller
// did not make (senpi#4282). For a sub task whose model came from the engine's own table nobody made that request, and before 5.6 joined
// the table the same sub task worked on 5.5. The table-model-missing patch marks the models the table picked, carries the mark to the
// child session (open_session.retryFallback.tableModels) and lets only a marked model hand over to the next one. The guards run the
// patched task bundle's own resolvers and record reader, then the host's checks and the session's decision on the patched senpi files.
// The places that start or reopen a child are covered by test/contract/category-models.contract.test.ts.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-table-model-missing.patch`;
const EXTENSIONS = "omo-ai/plugin/extensions";
const TASK = `${EXTENSIONS}/omo-task.js`;
const SESSION = `${SENPI}/core/agent-session.js`;
const RUNTIME = `${SENPI}/core/agent-session-runtime.js`;
const SETTINGS = `${SENPI}/core/retry-fallback/settings.js`;
const REGISTRY = `${SENPI}/modes/rpc/session-registry-types.js`;
const VALIDATION = `${SENPI}/modes/rpc/rpc-input-validation.js`;
const SCHEMA = `${SENPI}/modes/rpc/method-classes-schema-fields.js`;
const FILES = [TASK, SESSION, SETTINGS, RUNTIME, REGISTRY, VALIDATION, SCHEMA];

interface ModelRecord { readonly source: string; readonly provider: string; readonly model_id: string; readonly display: string; readonly table?: boolean }
interface Registry { getAvailable(): readonly { provider: string; id: string }[]; find(provider: string, id: string): { provider: string; id: string } | undefined }
interface Resolved { readonly kind: string; readonly modelSelection?: { source: string }; readonly spec?: { table_model?: boolean; fallback_models?: ModelRecord[] };
	readonly resolved_model?: ModelRecord; readonly fallback_models?: ModelRecord[] }
interface Profile { readonly modelFallback: boolean; readonly fallbackChains: Record<string, readonly string[]>; readonly tableModels?: readonly string[] }
interface TaskBundle {
	category(name: string, config: unknown, registry: Registry): Resolved;
	agent(name: string, agents: unknown, registry: Registry, options: unknown): Resolved;
	policy(spec: { model?: string; fallbackModels?: string[]; tableModels?: string[] }): Profile;
	tableModels(selected: ModelRecord | undefined, fallbacks: readonly ModelRecord[] | undefined): string[];
	record(value: unknown): ModelRecord;
}
type Override = { retry: Record<string, unknown> };
type SettingsManager = { applyOverrides(value: Override): void };
export interface Modules {
	readonly task: TaskBundle;
	readonly refuses: (profile: unknown) => string | undefined;
	readonly frozen: (profile: unknown) => Profile;
	readonly schemaKeys: { readonly known: readonly string[]; readonly required: readonly string[] };
	/** The session's retry settings after its opener's profile: the launch path (main.js), then set_retry_fallback of a one-session process. */
	readonly launch: (profile: Profile) => { readonly tableModels: readonly string[] };
	readonly setForProcess: (profile: Profile) => { readonly settings: { readonly tableModels: readonly string[] }; readonly kept: Profile };
	/** Whether the session hands this failed answer to its next model. */
	readonly handsOver: (settings: { readonly tableModels: readonly string[] }, model: string, noSuchModel: boolean) => boolean;
	readonly integrity: () => void;
}

const EXPORTS = "export{hk as category,Mk as agent,WH as policy,zgwTableModels as tableModels,HS as record,_k as initCategory,Dk as initAgents,JS as initRecord,CE as initPolicy};";
/** Imports the patched task bundle with its inner functions exported, from a short-lived folder beside the original (same relative and "#" imports). */
async function taskBundle(candidate: string, text: string): Promise<TaskBundle> {
	const dir = join(candidate, `${EXTENSIONS}-guard-${crypto.randomUUID()}`);
	mkdirSync(dir);
	try {
		writeFileSync(join(dir, "omo-task.js"), `${text}\n${EXPORTS}\n`);
		const bundle = await import(join(dir, "omo-task.js")) as TaskBundle & Record<"initCategory" | "initAgents" | "initRecord" | "initPolicy", () => void>;
		for (const init of ["initCategory", "initAgents", "initRecord", "initPolicy"] as const) bundle[init]();
		return bundle;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const core = await importPlaced(patched, [SESSION, RUNTIME]);
	const rpc = await importPlaced(patched, [REGISTRY, VALIDATION, SCHEMA]);
	const { resolveRetryFallbackSettings } = (await importPlaced(patched, [SETTINGS]))[SETTINGS] as
		{ resolveRetryFallbackSettings: (settings: unknown, options: { sessionPolicy: boolean }) => { tableModels: readonly string[] } };
	const { AgentSession } = core[SESSION] as { AgentSession: { prototype: object } };
	const { applyRetryFallbackProfile, AgentSessionRuntime } = core[RUNTIME] as {
		applyRetryFallbackProfile: (manager: SettingsManager, profile: Profile) => void; AgentSessionRuntime: { prototype: { setRetryFallback(this: unknown, profile: Profile): void } } };
	const { sessionRetryFallbackError } = rpc[VALIDATION] as { sessionRetryFallbackError: (profile: unknown) => string | undefined };
	const { frozenProfile } = rpc[REGISTRY] as { frozenProfile: (profile: { retryFallback: unknown }) => { retryFallback: Profile } };
	const { RetryFallback } = rpc[SCHEMA] as { RetryFallback: { properties: object; required: string[] } };
	const resolved = (apply: (manager: SettingsManager) => void) => {
		let override: Override | undefined;
		apply({ applyOverrides: (value) => { override = value; } });
		return resolveRetryFallbackSettings(override!.retry, { sessionPolicy: true });
	};
	return {
		task: await taskBundle(patched.candidate, patched.texts.get(TASK)!),
		refuses: sessionRetryFallbackError,
		frozen: (profile) => frozenProfile({ retryFallback: profile }).retryFallback,
		schemaKeys: { known: Object.keys(RetryFallback.properties), required: RetryFallback.required },
		launch: (profile) => resolved((manager) => applyRetryFallbackProfile(manager, profile)),
		setForProcess(profile) {
			const runtime = { cwd: "/work", _launchProfile: undefined as { retryFallback: Profile } | undefined, _session: { settingsManager: undefined as SettingsManager | undefined } };
			const settings = resolved((manager) => {
				runtime._session.settingsManager = manager;
				AgentSessionRuntime.prototype.setRetryFallback.call(runtime, profile);
			});
			return { settings, kept: runtime._launchProfile!.retryFallback };
		},
		handsOver(settings, model, noSuchModel) {
			const own = { model: { provider: LANE, contextWindow: 1_000_000 }, settingsManager: { getRetryFallbackSettings: () => settings },
				_requestShapeRecovery: { decide: () => "not-request-shape" }, _retryFallback: { canTryFallback: () => true } };
			const session = Object.create(AgentSession.prototype, Object.fromEntries(Object.entries(own).map(([key, value]) => [key, { value }]))) as
				{ _isHardErrorFallbackEligible(message: unknown): boolean };
			return session._isHardErrorFallbackEligible({ role: "assistant", provider: LANE, model, api: "anthropic-messages", stopReason: "error", content: [], usage: {},
				errorMessage: noSuchModel ? `404 model: ${model}` : "403 permission_error", ...(noSuchModel ? { errorCause: { type: "model_config" } } : {}) });
		},
		integrity: () => patched.integrity(FILES),
	};
}

const LANE = "anthropic";
const NEW = `${LANE}/claude-opus-5-6`, OLD = `${LANE}/claude-opus-5-5`, SMALL = `${LANE}/claude-haiku-5-5`;
const listed = [NEW, OLD, SMALL, `${LANE}/claude-sonnet-5-6`, `${LANE}/claude-sonnet-5-5`].map((name) => ({ provider: LANE, id: name.slice(LANE.length + 1) }));
const registry: Registry = { getAvailable: () => listed, find: (provider, id) => listed.find((model) => model.provider === provider && model.id === id) };
const HIGH = "unspecified-high";
const userCategory = (category: unknown) => ({ categories: { [HIGH]: category } });
const marked = (records: readonly ModelRecord[] | undefined) => (records ?? []).map((record) => [record.display, record.table === true]);

/** The whole path of one sub task: the policy its spec gives, as the host accepts, freezes and applies it. */
function childSettings({ task, refuses, frozen, launch }: Modules, tableModels: string[]) {
	const profile = JSON.parse(JSON.stringify(task.policy({ model: NEW, fallbackModels: [`${OLD}:medium`], tableModels }))) as Profile;
	strictEqual(refuses(profile), undefined);
	return launch(frozen(profile));
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 table-model-missing: the category table's own models are marked, the picked one and the ones after it",
		run({ task }) {
			for (const config of [{}, userCategory({ variant: "low" })]) {
				const { spec, modelSelection } = task.category(HIGH, config, registry);
				strictEqual(modelSelection?.source, "builtin");
				strictEqual(spec?.table_model, true);
				deepStrictEqual(spec?.fallback_models, [{ source: "category", provider: LANE, model_id: "claude-opus-5-5", display: OLD, variant: "medium", table: true }]);
			}
		},
	},
	{
		name: "5179 table-model-missing: a category model the user wrote is never marked, the table models after it are",
		run({ task }) {
			const one = task.category(HIGH, userCategory({ model: NEW }), registry).spec;
			strictEqual(one?.table_model, undefined);
			deepStrictEqual(marked(one?.fallback_models), [[OLD, true]]);
			const list = task.category(HIGH, userCategory({ models: [NEW, OLD] }), registry).spec;
			strictEqual(list?.table_model, undefined);
			deepStrictEqual(marked(list?.fallback_models), [[OLD, false]]);
			const chain = task.category(HIGH, userCategory({ model: SMALL, fallback_models: [NEW, OLD] }), registry).spec;
			deepStrictEqual(marked(chain?.fallback_models), [[NEW, false], [OLD, false]]);
		},
	},
	{
		name: "5179 table-model-missing: a reviewer gets the marks of its category or agent table, an agent with the user's model gets none",
		run({ task }) {
			const agents = { reviewer: { categories: [HIGH, "unspecified-low"] }, "plan-reviewer": {}, mine: { models: [NEW, OLD] } };
			const pick = (name: string, options: unknown = { omoConfig: {} }) => task.agent(name, agents, registry, options);
			const reviewer = pick("reviewer");
			strictEqual(reviewer.resolved_model?.table, true);
			deepStrictEqual(marked(reviewer.fallback_models), [[OLD, true], [`${LANE}/claude-sonnet-5-6`, true], [`${LANE}/claude-sonnet-5-5`, true]]);
			const planner = pick("plan-reviewer");
			strictEqual(planner.resolved_model?.table, true);
			deepStrictEqual(marked(planner.fallback_models), [[OLD, true]]);
			const mine = pick("mine");
			strictEqual(mine.resolved_model?.table, undefined);
			deepStrictEqual(marked(mine.fallback_models), [[OLD, false]]);
			strictEqual(pick("reviewer", { omoConfig: userCategory({ model: NEW }) }).resolved_model?.table, undefined);
			strictEqual(pick("reviewer", { omoConfig: {}, modelOverride: NEW }).resolved_model, undefined);
		},
	},
	{
		name: "5179 table-model-missing: a task record keeps the mark, and a record written before the mark existed still opens without one",
		run({ task }) {
			const old = { source: "category", provider: LANE, model_id: "claude-opus-5-6", display: NEW };
			deepStrictEqual(task.record(old), old);
			strictEqual(task.record({ ...old, table: true }).table, true);
			throws(() => task.record({ ...old, table: "yes" }), /table is not a boolean/);
			deepStrictEqual(task.tableModels({ ...old, table: true }, [{ ...old, model_id: "claude-opus-5-5", table: true }, { ...old, model_id: "claude-haiku-5-5" }]), [NEW, OLD]);
			deepStrictEqual(task.tableModels(undefined, undefined), []);
			strictEqual("tableModels" in task.policy({ model: NEW, fallbackModels: [OLD], tableModels: task.tableModels(old, undefined) }), false);
			strictEqual("tableModels" in task.policy({ model: NEW, fallbackModels: [OLD] }), false);
		},
	},
	{
		name: "5179 table-model-missing: \"no such model\" hands over only for a marked model; any other refusal hands over as before",
		run(modules) {
			const settings = childSettings(modules, [NEW]);
			deepStrictEqual(settings.tableModels, [NEW]);
			strictEqual(modules.handsOver(settings, "claude-opus-5-6", true), true);
			strictEqual(modules.handsOver(settings, "claude-opus-5-5", true), false);
			const unmarked = childSettings(modules, []);
			strictEqual(modules.handsOver(unmarked, "claude-opus-5-6", true), false);
			strictEqual(modules.handsOver(unmarked, "claude-opus-5-6", false), true);
		},
	},
	{
		name: "5179 table-model-missing: a session opened without the list, such as main or a work, keeps the engine's rule",
		run({ frozen, launch, refuses, handsOver, schemaKeys }) {
			const profile = { modelFallback: true, fallbackChains: { [NEW]: [OLD] } };
			strictEqual(refuses(profile), undefined);
			strictEqual("tableModels" in frozen(profile), false);
			deepStrictEqual(launch(profile).tableModels, []);
			strictEqual(handsOver(launch(profile), "claude-opus-5-6", true), false);
			ok(schemaKeys.known.includes("tableModels") && !schemaKeys.required.includes("tableModels"));
		},
	},
	{
		name: "5179 table-model-missing: the host refuses a malformed list and a child in its own process keeps a good one",
		run({ refuses, setForProcess }) {
			const profile = { modelFallback: true, fallbackChains: { [NEW]: [OLD] } };
			for (const bad of [NEW, [""], [7], Array.from({ length: 33 }, () => NEW)]) ok(refuses({ ...profile, tableModels: bad })?.startsWith("retryFallback.tableModels must be a list"), JSON.stringify(bad));
			strictEqual(refuses({ ...profile, tableModels: Array.from({ length: 32 }, () => NEW) }), undefined);
			const { settings, kept } = setForProcess({ ...profile, tableModels: [NEW] });
			deepStrictEqual(settings.tableModels, [NEW]);
			deepStrictEqual(kept.tableModels, [NEW]);
			strictEqual("tableModels" in setForProcess(profile).kept, false);
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 table-model-missing patch binds its files to the manifest", run: ({ integrity }) => integrity() },
];

const added = (anchor: string): MutationRegion => ({ file: PATCH, anchor, lines: 1 });
// The added lines these guards run. Left out: the lines that hand the mark to a starting, reopened or in-process child and the plan
// schema of a workpool, which only a running engine reaches (the contract test starts and reopens such children).
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	added("+...void 0!==e.reasoningEffort?{reasoning_effort:e.reasoningEffort}:{},...!0===e.table"), added("+zgwUser=new Set("), added("+?[]:O].map("),
	added("+spec:{model:E.model"), added("+r={source:\"agent\""), added("+resolved_model:{source:\"agent\""), added("+availableModels:n}).map("),
	added("+r=MS(e,\"reasoning\"),zgwT=NS("), added("+function zgwTableModels("), added("+fallbackChains:{...Object.fromEntries(n)"), added("+return ME(e.model"),
	added("+            (!isModelConfigFailure(message) ||"), added("+        tableModels: isStringArray("), added("+            ...(profile.tableModels ? { tableModels: [..."),
	added("+            ...(profile.tableModels ? { tableModels: Object.freeze("), added("+                    ...(profile.retryFallback.tableModels"),
	added("+    if (table !== undefined &&"), added("+    tableModels: Opt(Strings)"),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "mark-dropped", pattern: /table(?:_model)?:!0/g, replace: () => "zgwOff:!0" },
	{ name: "mark-test-flipped", pattern: /!0===e\??\.table(?:_model)?/g, replace: (m) => m.replace("===", "!==") },
	{ name: "source-test-flipped", pattern: /"builtin"===(?:I\.source|n)/g, replace: (m) => m.replace("===", "!==") },
	{ name: "user-models-forgotten", pattern: /zgwUser\.has\(e\.model\)/g, replace: () => "!1" },
	{ name: "user-test-inverted", pattern: /zgwUser\.has\(e\.model\)/g, replace: (m) => `!${m}` },
	{ name: "absent-test-flipped", pattern: /void 0===zgwT(?=\?|\|\|)/g, replace: () => "void 0!==zgwT" },
	{ name: "list-not-passed", pattern: /,e\.tableModels\)|: settings\.tableModels|\? settings\.tableModels|\.tableModels\.includes\(/g,
		replace: (m) => m.startsWith(",") ? ")" : m.startsWith("?") ? "? []" : m.startsWith(":") ? ": []" : ".tableModels.slice(1).includes(" },
	{ name: "list-emptied", pattern: /tableModels: (?:Object\.freeze\()?\[\.\.\.[\w.]+\]/g, replace: (m) => m.replace(/\[.*\]/, "[]") },
	{ name: "limit-dropped", pattern: /table\.length > MAX_RETRY_FALLBACK_ENTRIES/g, replace: () => "false" },
	{ name: "optional-dropped", pattern: /Opt\(Strings\)/g, replace: () => "Strings" },
];
