// 357 work 1: a real AgentSession on the patched engine files (sdk.js, agent-session.js, session-manager.js and the RPC
// input handler of omo-<pin>-compaction-original.patch) with a local scripted provider. No network, no paid model.
// A provider turn can be held open by a gate, so a follow-up is admitted while the session streams (queued disposition).
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadLab, type Lab } from "./lab.ts";
import { endSession } from "./end-session.ts";

const MODEL = { id: "e1a-offline", name: "E1a offline", provider: "e1a-offline", api: "openai-completions",
	baseUrl: "http://127.0.0.1:1", reasoning: false, input: ["text"], contextWindow: 200000, maxTokens: 2048,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
export const STEP_TIMEOUT = 20_000;

type Json = Record<string, unknown>;
export interface NativeSession {
	prompt(text: string, options: Json): Promise<void>;
	followUp(text: string, images: undefined, options: Json): Promise<string>;
	subscribe(listener: (event: Json) => void): () => void;
	changeQueuedInput(queuedId: string, text: string | undefined): Promise<string>;
	getQueuedInputs(): readonly Json[];
	bindExtensions(options: { mode: "rpc" }): Promise<void>;
	waitForIdle(): Promise<void>;
	dispose(): void;
	readonly sessionManager: { getBranch(): Json[]; getSessionFile(): string };
}

export interface Engine {
	readonly lab: Lab;
	readonly handleClientInput: (session: NativeSession, command: Json, io: { output(record: Json): void; promptCalls: Set<Promise<unknown>> }) => Promise<void>;
	readonly reopen: (sessionFile: string) => { getBranch(): Json[] };
	readonly open: () => Promise<Harness>;
}

export interface Harness {
	readonly session: NativeSession;
	/** The next provider call waits until `release()`; `started` resolves when that call arrives. */
	holdNextTurn(): { readonly started: Promise<void>; release(): void };
	readonly providerCalls: () => number;
	close(): Promise<void>;
}

export function bounded<T>(promise: Promise<T>, label: string, ms = STEP_TIMEOUT): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout:${label}`)), ms); });
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function loadEngine(src: string, root: string): Promise<Engine> {
	const lab = await loadLab(src, root, ["core/sdk.js"]);
	const core = (name: string) => lab.path(`core/${name}`);
	const { createAgentSession } = await import(core("sdk.js"));
	const runner = await import(core("extensions/runner.js"));
	const { SessionManager } = await import(core("session-manager.js"));
	const { SettingsManager } = await import(core("settings-manager.js"));
	const { ModelRuntime } = await import(core("model-runtime.js"));
	const { AuthStorage } = await import(core("auth-storage.js"));
	const { DefaultResourceLoader } = await import(core("resource-loader.js"));
	const { handleClientInput } = await import(lab.path("modes/rpc/client-input-handler.js"));
	const { createAssistantMessageEventStream } = await import(Bun.resolveSync("@earendil-works/pi-ai", dirname(core("auth-storage.js"))));

	// The lib target (ES2022) has no PromiseWithResolvers type; this is the same shape.
	type Resolvers = { promise: Promise<void>; resolve: () => void; reject: (reason?: unknown) => void };
	async function open(): Promise<Harness> {
		const temp = mkdtempSync(join(tmpdir(), "zgw-e1a-session-"));
		const cwd = join(temp, "work"), agentDir = join(temp, "agent");
		mkdirSync(cwd); mkdirSync(agentDir);
		const settings = SettingsManager.inMemory({ snapshot: false, disabledBuiltinExtensions: ["mcp"], retry: { enabled: false },
			compaction: { enabled: false, speculativeEnabled: false, idleCompactionEnabled: false } });
		const runtime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({}), settingsManager: settings,
			modelsPath: null, agentDir, allowModelNetwork: false, refreshOnCreate: false });
		let calls = 0;
		let held: { arrived: Resolvers; gate: Resolvers } | undefined;
		const stream = () => {
			calls++;
			const gate = held;
			held = undefined;
			gate?.arrived.resolve();
			const events = createAssistantMessageEventStream();
			const message = { role: "assistant", api: MODEL.api, provider: MODEL.provider, model: MODEL.id,
				content: [{ type: "text", text: `DONE ${calls}` }], stopReason: "stop", timestamp: Date.now(),
				usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
			void (gate?.gate.promise ?? Promise.resolve()).then(() => { events.push({ type: "done", reason: "stop", message }); events.end(message); });
			return events;
		};
		await runtime.registerNativeProvider({ id: MODEL.provider, name: MODEL.name, getModels: () => [MODEL],
			auth: { apiKey: { resolve: async () => ({ auth: {}, source: "local scripted provider" }) } }, stream, streamSimple: stream });
		const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: settings, sessionKind: "interactive",
			noExtensions: true, noSkills: true, noContextFiles: true, noPromptTemplates: true, noThemes: true });
		await loader.reload();
		const created: { session: NativeSession } = await createAgentSession({ cwd, agentDir, modelRuntime: runtime, model: MODEL,
			settingsManager: settings, resourceLoader: loader, sessionManager: SessionManager.create(cwd, join(temp, "sessions")),
			tools: [], autoTitleSessions: false, thinkingLevel: "off" });
		await created.session.bindExtensions({ mode: "rpc" });
		return {
			session: created.session,
			holdNextTurn() {
				const next = { arrived: Promise.withResolvers<void>(), gate: Promise.withResolvers<void>() };
				held = next;
				return { started: bounded(next.arrived.promise, "provider_turn_started"), release: () => next.gate.resolve() };
			},
			providerCalls: () => calls,
			async close() {
				held?.gate.resolve();
				await endSession(runner, created.session);
				rmSync(temp, { recursive: true, force: true });
			},
		};
	}
	return { lab, handleClientInput, reopen: (sessionFile) => SessionManager.open(sessionFile), open };
}

export function messageEntries(branch: readonly Json[]): { id: string; role: unknown; originalInput: unknown; messageHasReceipt: boolean }[] {
	return branch.filter((entry) => entry.type === "message").map((entry) => {
		const message = entry.message as Json;
		return { id: String(entry.id), role: message.role, originalInput: entry.originalInput, messageHasReceipt: "originalInput" in message };
	});
}
