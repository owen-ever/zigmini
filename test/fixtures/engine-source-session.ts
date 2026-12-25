import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, type PatchedSource } from "./engine-source.ts";

// A real engine session for the engine source guards: createAgentSession of the patched source, a scripted model (the
// engine's own faux provider) and an agent folder in a temp folder. No network and no provider account.
const CORE = "packages/coding-agent/src/core";

export interface FauxModel {
	readonly id: string;
	readonly reasoning?: boolean;
	readonly thinkingLevelMap?: Readonly<Record<string, string | null>>;
	readonly defaultThinkingLevel?: string;
}
export interface Model { readonly provider: string; readonly id: string }
export interface Message { readonly role: string; readonly content?: unknown; readonly stopReason?: string }
export interface Session {
	readonly thinkingLevel: string;
	readonly thinkingLevelSource: string;
	readonly thinkingSelection?: { readonly level: string; readonly requested?: string };
	readonly model?: Model;
	readonly isIdle: boolean;
	readonly pendingMessageCount: number;
	readonly messages: readonly Message[];
	readonly settingsManager: unknown;
	prompt(text: string, options?: object): Promise<void>;
	steer(text: string, images?: undefined, options?: object): Promise<string>;
	followUp(text: string, images?: undefined, options?: object): Promise<string>;
	setModel(model: Model): Promise<unknown>;
	setThinkingLevel(level: string): void;
	setSessionThinkingLevel(level: string): void;
	subscribe(listener: (event: { readonly type: string; readonly [key: string]: unknown }) => void): () => void;
	waitForIdle(): Promise<void>;
	waitForSettledSessionWork(): Promise<void>;
	dispose(): void;
}
/** A model answer; a function runs when the request arrives. */
export type Answer = object | (() => object | Promise<object>);
export interface Faux {
	getModel(id: string): Model;
	setResponses(answers: readonly Answer[]): void;
	getCallLog(): readonly { readonly context: { readonly messages: readonly Message[] } }[];
	unregister(): void;
}
export interface Engine {
	readonly say: (text: string, options?: { readonly stopReason: string; readonly errorMessage?: string }) => object;
	/** A session that is written to a file below `dir`; `reopen` loads that file again as a restart does. */
	readonly persisted: (dir: string) => { getSessionFile(): string | undefined };
	readonly reopen: (file: string) => unknown;
	readonly open: (options: OpenOptions) => Promise<Opened>;
	/** The placed core modules of the patched source. */
	readonly core: Readonly<Record<string, Record<string, unknown>>>;
}
export interface OpenOptions {
	readonly models: readonly [FauxModel, ...FauxModel[]];
	readonly provider?: string;
	readonly settings?: object;
	/** Model to open with. */
	readonly modelId: string;
	readonly thinkingLevel?: string;
	/** A session to reopen. */
	readonly sessionManager?: unknown;
}
export interface Opened { readonly session: Session; readonly faux: Faux; readonly model: (id: string) => Model; readonly close: () => Promise<void> }

type Loose = Record<string, (...args: never[]) => unknown>;
const call = <T>(owner: object, name: string, ...args: unknown[]): T => (owner as Record<string, (...a: unknown[]) => T>)[name]!(...args);

/** Loads sdk.ts, agent-session.ts and settings-manager.ts of `source` side by side, so the session runs the patched text of all three. */
export async function sessionEngine(source: PatchedSource): Promise<Engine> {
	const files = ["sdk.ts", "agent-session.ts", "settings-manager.ts"].map((name) => `${CORE}/${name}`);
	const placed = await importPlaced(source, files);
	const load = async (path: string) => await import(join(source.tree, path)) as Loose;
	const [ai, auth, runtimes, registries, stores, manager, runner] = await Promise.all([
		load("packages/ai/src/compat.ts"), load(`${CORE}/auth-storage.ts`), load(`${CORE}/model-runtime.ts`), load(`${CORE}/model-registry.ts`),
		load(`${CORE}/models-store.ts`), load(`${CORE}/session-manager.ts`), load(`${CORE}/extensions/loader.ts`),
	]);
	const make = (owner: Loose, name: string, ...args: unknown[]): object =>
		new (owner as unknown as Record<string, new (...a: unknown[]) => object>)[name]!(...args);
	const settings = placed[files[2]!]!.SettingsManager as object;
	const createAgentSession = placed[files[0]!]!.createAgentSession as (options: object) => Promise<{ session: Session }>;
	return {
		core: Object.fromEntries(files.map((path) => [path.slice(CORE.length + 1), placed[path]!])),
		say: (text, options) => call(ai, "fauxAssistantMessage", text, options),
		persisted: (dir) => call(manager.SessionManager!, "create", dir, join(dir, "sessions")),
		reopen: (file) => call(manager.SessionManager!, "open", file),
		async open(options) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-engine-session-"));
			const faux = call<Faux & { api: string }>(ai, "registerFauxProvider", {
				...(options.provider === undefined ? {} : { provider: options.provider }), models: options.models });
			faux.setResponses([]);
			// The scripted provider drops the thinking fields of a model definition, so they are put back here.
			const models = options.models.map((definition) => ({ ...faux.getModel(definition.id), ...definition }));
			const find = (id: string): Model => {
				const found = models.find((entry) => entry.id === id);
				if (found === undefined) throw new Error(`engine_session_model:${id}`);
				return found;
			};
			const model = models[0]!;
			const credentials = call<object>(auth.AuthStorage!, "inMemory");
			await call(credentials, "modify", model.provider, async () => ({ type: "api_key", key: "faux-key" }));
			const modelRuntime = await call<Promise<object>>(runtimes.ModelRuntime!, "create", {
				credentials, modelsPath: null, modelsStore: make(stores, "InMemoryCodingAgentModelsStore"), allowModelNetwork: false });
			const extensions = { extensions: [], errors: [], runtime: call(runner, "createExtensionRuntime") };
			const none = (key: string) => () => ({ [key]: [], diagnostics: [] });
			call(make(registries, "ModelRegistry", modelRuntime), "registerProvider", model.provider,
				{ baseUrl: "http://127.0.0.1:9", apiKey: "faux-key", api: faux.api, models });
			const { session } = await createAgentSession({
				cwd: dir, agentDir: join(dir, "agent"), modelRuntime, noTools: "all",
				model: find(options.modelId), autoTitleSessions: false,
				...(options.thinkingLevel === undefined ? {} : { thinkingLevel: options.thinkingLevel }),
				sessionManager: options.sessionManager ?? call(manager.SessionManager!, "inMemory"),
				settingsManager: call(settings, "inMemory", { retry: { enabled: false }, compaction: { enabled: false }, ...options.settings }, { projectTrusted: true }),
				resourceLoader: {
					getExtensions: () => extensions, getSkills: none("skills"), getPrompts: none("prompts"), getThemes: none("themes"),
					getAgentsFiles: () => ({ agentsFiles: [] }), getSystemPrompt: () => "test", getSystemPromptSource: () => undefined,
					getAppendSystemPrompt: () => [], getAppendSystemPromptSources: () => [], extendResources() {}, reload: async () => {},
				},
			});
			return {
				session, faux, model: find,
				close: async () => {
					session.dispose();
					faux.unregister();
					await (await load(`${CORE}/retry-fallback/log.ts`)).settledFallbackLoggers!();
					rmSync(dir, { recursive: true, force: true });
				},
			};
		},
	};
}
