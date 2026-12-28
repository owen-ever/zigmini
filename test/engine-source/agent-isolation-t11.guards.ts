import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation t11: a registered agent of the gateway (open_session context zgw_role "agent", zgw_agent, zgw_memory_root,
// set by the Hub) keeps its memory in its own trusted root under its own identity, never in the operator's store; an agent
// session without a trusted root gets no memory; a binding recorded in the operator's store is never reused; an agent's
// memory runs no facts, reflection or dream child; and its onboarding gets no tour and scans none of the operator's past
// sessions. The old guards (agent-isolation-t11.guards.ts) drove a whole engine host; these drive the patched source
// modules (the memory binder, runtime wiring and component, and the onboarding component) with the engine's own helpers.
const NAME = "agent-isolation-t11";
const MEMORY = "packages/omo-senpi/src/components/memory";
const BINDING = `${MEMORY}/session-binding.ts`;
const RUNTIME = `${MEMORY}/wiring-runtime.ts`;
const INDEX = `${MEMORY}/index.ts`;
const ONBOARDING = "packages/omo-senpi/src/components/onboarding/component.ts";
const MARK = "OPERATOR_HISTORY_ONLY";

type Env = Record<string, string | undefined>;
interface Binding { readonly identity: string; readonly repoPathHash: string; readonly boundAt: number }
interface Logger { info(): void; warn(message: string): void; error(): void; debug(): void }
interface Host { readonly logger: Logger; readonly config: { getFlag(): undefined } }
interface BindingModule {
	registeredAgentMemory?(pi: unknown): { agent: string; root: string } | null | undefined;
	memoryEnvFor?(pi: unknown, env: Env): Env | null;
	createSessionBinder(deps: Record<string, unknown>): (surface: Record<string, unknown>, eventCtx: unknown, options: { existing: undefined; verifyRepository: boolean }) => Promise<void>;
	releaseSession(state: unknown): void;
}
interface FakeRuntime {
	readonly store: { evaluate(conversationId: string, event: unknown): Promise<unknown> };
	launch(run: unknown): Promise<void>;
	reconcile(): Promise<void>;
}
interface RuntimeWiring {
	runtimeFor(identity: unknown): FakeRuntime;
	dreamSessionById(sessionId: string): unknown;
	factsWiringFor(identity: unknown): { launchExtractor(): void };
}
interface RuntimeModule { createMemoryRuntimeWiring(options: Record<string, unknown>, last: { current?: unknown }): RuntimeWiring }
interface IndexModule { createMemoryComponent(options: Record<string, unknown>): { register(pi: unknown, ctx: Host): void } }
interface OnboardingModule { createOnboardingComponent(deps: Record<string, unknown>): { register(pi: unknown, ctx: Host): void } }
interface MemoryCore {
	resolveMemoryIdentity(agent: string, cwd: string, env: Env): { id: string; paths: { repo: string } };
	buildIdentityPaths(root: string, id: string): Record<string, string>;
}
interface Settings { readonly facts: Record<string, unknown>; readonly [key: string]: unknown }
interface Fake {
	cwd?: string;
	readonly tools: Record<string, unknown>[];
	dispatch(event: string, payload: unknown, ctx?: unknown): Promise<unknown[]>;
}
export interface Modules {
	readonly binding: BindingModule;
	readonly runtime: RuntimeModule;
	readonly index: IndexModule;
	readonly onboarding: OnboardingModule;
	readonly core: MemoryCore;
	readonly createMemoryBinding: (input: { identity: string; repoPath: string; boundAt: number }) => Binding;
	readonly createMemoryIdentityContext: (input: Record<string, unknown>) => unknown;
	readonly defaults: Settings;
	readonly fake: () => Fake;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const memory = await importPlaced(source, [BINDING, RUNTIME, INDEX]);
	const onboarding = (await importPlaced(source, [ONBOARDING]))[ONBOARDING] as unknown as OnboardingModule;
	const tree = (path: string) => import(join(source.tree, path));
	const core = await tree("packages/memory-core/src/index.ts") as MemoryCore;
	const { createMemoryBinding } = await tree(`${MEMORY}/binding.ts`) as Pick<Modules, "createMemoryBinding">;
	const { createMemoryIdentityContext } = await tree(`${MEMORY}/context.ts`) as Pick<Modules, "createMemoryIdentityContext">;
	const { resolveMemorySettings } = await tree(`${MEMORY}/reflection-settings.ts`) as { resolveMemorySettings(settings: undefined): Settings };
	const { FakeExtensionAPI } = await tree("packages/omo-senpi/test-support/fake-extension-api.ts") as { FakeExtensionAPI: new () => Fake };
	return {
		binding: memory[BINDING] as unknown as BindingModule,
		runtime: memory[RUNTIME] as unknown as RuntimeModule,
		index: memory[INDEX] as unknown as IndexModule,
		onboarding,
		core,
		createMemoryBinding,
		createMemoryIdentityContext,
		defaults: resolveMemorySettings(undefined),
		fake: () => new FakeExtensionAPI(),
		targets: source.targets,
	};
}

const host = (warnings: string[] = []): Host => ({
	logger: { info() {}, warn: (message) => { warnings.push(message); }, error() {}, debug() {} },
	config: { getFlag: () => undefined },
});
const agentPi = (context: Record<string, string>) => ({ sessionContext: { zgw_role: "agent", ...context } });

function within<T>(run: (dir: string) => Promise<T>): Promise<T> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t11-source-")));
	return run(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

/** Binds one session with the patched binder and returns the binding it recorded (undefined: it failed closed). */
async function bind(m: Modules, env: Env, cwd: string, previous: Binding | undefined, agent: string | undefined): Promise<Binding | undefined> {
	const entries: Binding[] = [];
	const sessions = new Map<string, unknown>();
	const settings = { ...m.defaults, ...(agent === undefined ? {} : { agent }) };
	const binder = m.binding.createSessionBinder({
		pi: { appendEntry: (_type: string, data: Binding) => { entries.push(data); } },
		ctx: host(), env, now: () => 1, cwd, loadConfig: () => ({ config: {} }), sessions,
		wiring: { afterBind: async () => {} }, work: { track: async (run: () => Promise<void>) => run() },
		syncRunner: { acquire: async () => {} }, isEnabled: () => true, resolveConfig: () => settings,
	});
	await binder({ id: "s1", hasUI: true, cwd, readLatestBinding: async () => previous }, {}, { existing: undefined, verifyRepository: false });
	m.binding.releaseSession(sessions.get("s1"));
	return entries[0];
}

const repoHash = (repo: string) => createHash("sha256").update(repo, "utf8").digest("hex");

/** The runtime wiring of one session whose engine environment is `env`; `counts` records what the fake runtime and extractor ran. */
function wiringFor(m: Modules, env: Env, root: string) {
	const counts = { launches: 0, reconciles: 0, facts: 0 };
	const id = "agent-a";
	const context = m.createMemoryIdentityContext({ identity: id, identityPaths: m.core.buildIdentityPaths(root, id),
		binding: m.createMemoryBinding({ identity: id, repoPath: join(root, "repo"), boundAt: 1 }) });
	const memory = { ...m.defaults, facts: { ...m.defaults.facts, enabled: true } };
	const wiring = m.runtime.createMemoryRuntimeWiring({
		sessions: new Map([["s1", { context }]]),
		loadConfig: () => ({ config: { memory } }),
		cwd: () => root,
		env,
		createRuntime: (identity: unknown) => ({
			identity, reservationPort: {}, runner: {},
			store: { evaluate: async () => ({ status: "active", run: { runId: "r1" } }) },
			launch: async () => { counts.launches++; },
			reconcile: async () => { counts.reconciles++; },
			settled: async () => {},
		}),
		createFactsExtractor: () => ({ launchPending: async () => { counts.facts++; }, reconcilePending: async () => {} }),
	}, {});
	return { wiring, context, counts };
}

async function runEverything(target: ReturnType<typeof wiringFor>) {
	const runtime = target.wiring.runtimeFor(target.context);
	const reserved = await runtime.store.evaluate("s1", { kind: "manual" });
	await runtime.launch({ runId: "r1" });
	await runtime.reconcile();
	target.wiring.factsWiringFor(target.context).launchExtractor();
	return { reserved, dream: target.wiring.dreamSessionById("s1") };
}

const HISTORY_ENV = ["HOME", "USERPROFILE", "OMO_HOME", "OMO_CODING_AGENT_DIR", "SENPI_CODING_AGENT_DIR", "PI_CODING_AGENT_DIR", "CLAUDE_CONFIG_DIR", "CODEX_HOME"] as const;

/** Runs `use` with every home and agent-dir variable pointing into `home`; the process env comes back. */
async function inHome<T>(home: string, use: () => Promise<T>): Promise<T> {
	const saved = HISTORY_ENV.map((name) => [name, process.env[name]] as const);
	for (const name of HISTORY_ENV) delete process.env[name];
	process.env.HOME = home;
	process.env.OMO_HOME = join(home, ".omo");
	try {
		return await use();
	} finally {
		for (const [name, value] of saved) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	}
}

/**
 * An onboarding component registered for one session, in a temp HOME that holds a coding-agent session of the operator
 * (Claude Code layout). The guards run the whole session inside inHome, so nothing reads the real home.
 */
function onboardingSession(m: Modules, home: string, context: Record<string, string> | undefined) {
	const dir = join(home, "..");
	const project = join(dir, "project");
	const transcripts = join(home, ".claude", "projects", "-operator-project");
	mkdirSync(transcripts, { recursive: true });
	mkdirSync(project, { recursive: true });
	const at = new Date().toISOString();
	writeFileSync(join(transcripts, "operator-session.jsonl"), [
		{ type: "user", cwd: project, sessionId: "operator-session", timestamp: at, message: { role: "user", content: `${MARK} plan the release` } },
		{ type: "assistant", cwd: project, sessionId: "operator-session", timestamp: at, message: { role: "assistant", model: "fixture", content: [{ type: "text", text: "done" }] } },
	].map((line) => JSON.stringify(line)).join("\n") + "\n");
	let claims = 0;
	const pi = Object.assign(m.fake(), { cwd: project, sessionKind: "interactive" }, context === undefined ? {} : { sessionContext: context });
	m.onboarding.createOnboardingComponent({
		claimOnboarding: () => { claims++; return true; },
		isOnboardingComplete: () => false,
		isOnboardingClaimable: () => true,
		releaseOnboarding: () => {},
		stateDir: join(dir, "state"),
		agentDirOnly: () => false,
		scan: async () => undefined,
		migrationFacts: async () => undefined,
		sessionHistory: async () => undefined,
	}).register(pi, host());
	const ctx = { ui: { setWidget() {}, notify() {} }, hasUI: true, mode: "rpc", cwd: project,
		sessionManager: { getSessionId: () => "s1", getBranch: async () => [] } };
	const prompt = async () => (await pi.dispatch("before_agent_start", { type: "before_agent_start", trigger: "prompt", prompt: "hello" }, ctx))
		.map((result) => JSON.stringify(result ?? null)).join("\n");
	const history = async (): Promise<string> => {
		const tool = pi.tools.find((entry) => entry["name"] === "onboarding_session_history") as
			{ execute(id: string, params: object): Promise<{ content: { text?: string }[] }> } | undefined;
		ok(tool !== undefined);
		return (await tool.execute("t11", {})).content.map((part) => part.text ?? "").join("\n");
	};
	return { prompt, history, claims: () => claims };
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "t11 an agent session's memory environment is its trusted root and identity; without a trusted root it gets none", run({ binding }) {
		const { memoryEnvFor, registeredAgentMemory } = binding;
		ok(typeof memoryEnvFor === "function" && typeof registeredAgentMemory === "function");
		const env = { HOME: "/operator", OMO_MEMORY_HOME: "/operator/.omo/memory" };
		strictEqual(memoryEnvFor({}, env), env);
		strictEqual(memoryEnvFor({ sessionContext: { zgw_role: "main" } }, env), env);
		deepStrictEqual(memoryEnvFor(agentPi({ zgw_agent: "agent-a", zgw_memory_root: "/agents/agent-a/memory" }), env),
			{ HOME: "/operator", OMO_MEMORY_HOME: "/agents/agent-a/memory", ZGW_AGENT_MEMORY_IDENTITY: "agent-a" });
		for (const [label, context] of [
			["missing root", { zgw_agent: "agent-a" }],
			["relative root", { zgw_agent: "agent-a", zgw_memory_root: "memory" }],
			["not normalized", { zgw_agent: "agent-a", zgw_memory_root: "/agents/agent-a/../memory" }],
			["trailing slash", { zgw_agent: "agent-a", zgw_memory_root: "/agents/agent-a/memory/" }],
			["no agent id", { zgw_agent: "", zgw_memory_root: "/agents/agent-a/memory" }],
			["blank agent id", { zgw_agent: "  ", zgw_memory_root: "/agents/agent-a/memory" }],
		] as const) {
			strictEqual(registeredAgentMemory(agentPi(context)), null, label);
			strictEqual(memoryEnvFor(agentPi(context), env), null, label);
		}
	} },
	{ name: "t11 an agent session without a trusted root registers no memory at all", run({ index }) {
		const warnings: string[] = [];
		let registrations = 0;
		const pi = { ...agentPi({ zgw_agent: "agent-a" }), cwd: "/work", on: () => { registrations++; }, registerTool: () => { registrations++; } };
		index.createMemoryComponent({ env: {}, loadConfig: () => ({ config: { memory: { enabled: false } } }) }).register(pi, host(warnings));
		strictEqual(registrations, 0);
		deepStrictEqual(warnings, ["omo-senpi memory component skipped: a registered agent session has no trusted memory root"]);
	} },
	{ name: "t11 an agent session binds its own identity in its trusted root, whatever memory.agent says, and never reuses the operator's binding", run: (m) => within(async (dir) => {
		const root = join(dir, "agents", "agent-a", "memory");
		const cwd = join(dir, "agents", "agent-a", "knowledge");
		const env = { HOME: join(dir, "home"), OMO_MEMORY_HOME: root, ZGW_AGENT_MEMORY_IDENTITY: "agent-a" };
		const own = m.core.resolveMemoryIdentity("agent-a", cwd, env);
		ok(own.paths.repo.startsWith(`${root}/`), own.paths.repo);
		const operator = m.createMemoryBinding({ identity: "operator", repoPath: join(dir, "home", ".omo", "memory", "agents", "operator", "repo"), boundAt: 1 });
		for (const [label, previous, agent] of [
			["fresh, auto identity", undefined, undefined],
			["fresh, configured profile", undefined, "operator"],
			["operator's binding recorded, auto identity", operator, undefined],
			["operator's binding recorded, configured profile", operator, "operator"],
		] as const) {
			const bound = await bind(m, env, cwd, previous, agent);
			deepStrictEqual([bound?.identity, bound?.repoPathHash], [own.id, repoHash(own.paths.repo)], label);
		}
	}) },
	{ name: "t11 an agent's memory reserves, launches and reconciles no reflection run, starts no facts run and has no dream session", run: (m) => within(async (dir) => {
		const agent = wiringFor(m, { OMO_MEMORY_HOME: dir, ZGW_AGENT_MEMORY_IDENTITY: "agent-a" }, dir);
		const ran = await runEverything(agent);
		deepStrictEqual([ran.reserved, ran.dream, agent.counts], [null, undefined, { launches: 0, reconciles: 0, facts: 0 }]);
	}) },
	{ name: "t11 an agent session gets no onboarding tour and its history scan finds none of the operator's sessions", run: (m) => within((dir) => inHome(join(dir, "home"), async () => {
		const session = onboardingSession(m, join(dir, "home"), { zgw_role: "agent", zgw_agent: "agent-a", zgw_memory_root: join(dir, "memory") });
		const answer = await session.prompt();
		strictEqual(answer.includes("offer a one-line tour"), false, answer);
		strictEqual(session.claims(), 0);
		const history = await session.history();
		strictEqual(history.includes(MARK), false, history);
	})) },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "t11 a main session binds the operator's configured identity and keeps its own recorded binding", run: (m) => within(async (dir) => {
		const cwd = join(dir, "project");
		const env = { HOME: join(dir, "home"), OMO_MEMORY_HOME: join(dir, "shared") };
		const operator = m.core.resolveMemoryIdentity("operator", cwd, env);
		const recorded = m.createMemoryBinding({ identity: operator.id, repoPath: operator.paths.repo, boundAt: 1 });
		for (const previous of [undefined, recorded]) {
			const bound = await bind(m, env, cwd, previous, "operator");
			deepStrictEqual([bound?.identity, bound?.repoPathHash], [operator.id, repoHash(operator.paths.repo)]);
		}
	}) },
	{ name: "t11 a main session bound to another identity keeps that one under an automatic identity, and binds nothing when another is configured", run: (m) => within(async (dir) => {
		const cwd = join(dir, "project");
		const env = { HOME: join(dir, "home"), OMO_MEMORY_HOME: join(dir, "shared") };
		const operator = m.core.resolveMemoryIdentity("operator", cwd, env);
		const recorded = m.createMemoryBinding({ identity: operator.id, repoPath: operator.paths.repo, boundAt: 1 });
		const kept = await bind(m, env, cwd, recorded, undefined);
		deepStrictEqual([kept?.identity, kept?.repoPathHash], [operator.id, repoHash(operator.paths.repo)]);
		strictEqual(await bind(m, env, cwd, recorded, "reviewer"), undefined);
	}) },
	{ name: "t11 a main session's memory still reserves, launches and reconciles reflection runs, starts facts runs and has a dream session", run: (m) => within(async (dir) => {
		const main = wiringFor(m, { OMO_MEMORY_HOME: dir }, dir);
		const ran = await runEverything(main);
		ok(ran.reserved !== null && ran.dream !== undefined);
		deepStrictEqual(main.counts, { launches: 1, reconciles: 1, facts: 1 });
	}) },
	{ name: "t11 a main session gets the onboarding tour, and its history scan finds the operator's session", run: (m) => within((dir) => inHome(join(dir, "home"), async () => {
		const session = onboardingSession(m, join(dir, "home"), { zgw_role: "main" });
		ok((await session.prompt()).includes("offer a one-line tour"));
		strictEqual(session.claims(), 1);
		ok((await session.history()).includes(MARK));
	})) },
	{ name: "t11 a main session with memory turned off registers nothing and reports no agent skip", run({ index }) {
		const warnings: string[] = [];
		let registrations = 0;
		const pi = { sessionContext: { zgw_role: "main" }, cwd: "/work", on: () => { registrations++; }, registerTool: () => { registrations++; } };
		index.createMemoryComponent({ env: {}, loadConfig: () => ({ config: { memory: { enabled: false } } }) }).register(pi, host(warnings));
		deepStrictEqual([registrations, warnings], [0, []]);
	} },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes the memory component, binder, runtime wiring and onboarding component only", run({ targets }) {
		deepStrictEqual(targets, [INDEX, BINDING, RUNTIME, ONBOARDING]);
	} },
];

const PATCH = patchFile("omo", NAME);
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+      const env = memoryEnvFor(hostPi, baseEnv)", lines: 5 },
	{ file: PATCH, anchor: "+export function registeredAgentMemory(" },
	{ file: PATCH, anchor: "+export function memoryEnvFor(" },
	{ file: PATCH, anchor: "+    const agentIdentity = env[AGENT_MEMORY_IDENTITY_ENV]", lines: 7 },
	{ file: PATCH, anchor: "+      recorded: agentIdentity === undefined", lines: 1 },
	{ file: PATCH, anchor: "+  const backgroundRuns = ", lines: 1 },
	{ file: PATCH, anchor: "+        return backgroundRuns && (", lines: 1 },
	{ file: PATCH, anchor: "+    const used = backgroundRuns ? ", lines: 1 },
	{ file: PATCH, anchor: "+    if (!backgroundRuns) return undefined", lines: 1 },
	{ file: PATCH, anchor: "+function withoutBackgroundRuns(" },
	{ file: PATCH, anchor: "+      const agentSession = ", lines: 1 },
	{ file: PATCH, anchor: "+        !agentSession &&", lines: 1 },
	{ file: PATCH, anchor: "+          ...(agentSession ? { scanOptions", lines: 1 },
];
const swap = (name: string, from: string, to: string): MutationOperator => ({ name, pattern: new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), replace: () => to });
// apply-patch checks hunk line counts, so each named mutant rewrites part of one added line in place. Not covered: the
// onboarding_understand scan line (the guards do not run the understanding, which would need a model runner).
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	swap("operator-env-used", "const env = memoryEnvFor(hostPi, baseEnv)", "const env = baseEnv"),
	swap("rootless-skip-dropped", "if (env === null) {", "if (false) {"),
	swap("agent-role-renamed", "!== \"agent\") return undefined", "!== \"main\") return undefined"),
	swap("root-unchecked", " && resolve(root) === root", ""),
	swap("agent-id-unchecked", " && agent.trim() !== \"\"", ""),
	swap("rootless-opened", "if (memory === null) return null", "if (memory === null) return env"),
	swap("root-dropped", "[MEMORY_ROOT_ENV_VAR]: memory.root, ", ""),
	swap("identity-dropped", ", [AGENT_MEMORY_IDENTITY_ENV]: memory.agent", ""),
	swap("identity-ignored", "agentIdentity !== undefined", "false"),
	swap("recorded-reused", "recorded: agentIdentity === undefined || previous?.identity === resolved.id ? previous : undefined,", "recorded: previous,"),
	swap("facts-kept", "return backgroundRuns && (", "return true && ("),
	swap("runtime-kept", "const used = backgroundRuns ? runtime : withoutBackgroundRuns(runtime)", "const used = runtime"),
	swap("dream-kept", "if (!backgroundRuns) return undefined", "if (false) return undefined"),
	swap("reservation-kept", "runtime.store.evaluate = async () => null", "void runtime.store"),
	swap("launch-kept", "launch: async () => {},", "launch: runtime.launch,"),
	swap("reconcile-kept", "reconcile: async () => {},", "reconcile: runtime.reconcile,"),
	swap("onboarding-role-renamed", "?.[\"zgw_role\"] === \"agent\"", "?.[\"zgw_role\"] === \"main\""),
	swap("tour-kept", "!agentSession &&", "true &&"),
	swap("history-kept", "...(agentSession ? { scanOptions: { homes: [], omoSessionsRoots: [] } } : {}),", "...({}),"),
];
