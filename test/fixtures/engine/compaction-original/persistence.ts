// 357 work 3 (E1b): a real AgentSession with the builtin compaction extension on the patched engine files
// (agent-session.js, session-manager.js and the compaction folder of omo-<pin>-compaction-original.patch). A local
// scripted provider answers normal turns and summary requests separately. No network, no paid model.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadLab, type Lab } from "./lab.ts";
import { bounded } from "./state.ts";
import type { OriginalInputV1 } from "./types.ts";
import { endSession } from "./end-session.ts";

const K = "core/extensions/builtin/compaction";
export const SESSION_MODEL = { id: "e1b-offline", name: "E1b offline", provider: "e1b-offline", api: "openai-completions",
	baseUrl: "http://127.0.0.1:1", reasoning: false, input: ["text"], contextWindow: 200_000, maxTokens: 8_192,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const SUMMARY_MARK = "[INTERNAL COMPACTION";

type Json = Record<string, unknown>;
export type SummaryAnswer = { readonly text: string; readonly stop?: string; readonly refusal?: boolean } | { readonly fail: string };

export interface CompactionSession {
	prompt(text: string, options: Json): Promise<void>;
	compact(customInstructions?: string): Promise<unknown>;
	subscribe(listener: (event: Json) => void): () => void;
	bindExtensions(options: { mode: "rpc" }): Promise<void>;
	dispose(): void;
	readonly agent: { state: { messages: Json[] } };
	readonly sessionManager: { getBranch(): Json[]; getSessionFile(): string; getLeafId(): string | null; _persist(entry: Json): void;
		buildSessionContext(): { messages: Json[] } };
}

export interface PersistenceHarness {
	readonly session: CompactionSession;
	/** Summary answers in request order; a request with none left fails the test. */
	readonly summaries: SummaryAnswer[];
	/** Input tokens the next normal turn reports, so the next prompt meets the hard limit. */
	setTurnInput(tokens: number): void;
	readonly summaryRequests: () => number;
	readonly turns: () => number;
	readonly events: Json[];
	/** Starts one prompt with a verified receipt (`blocks` default: the text itself). */
	prompt(inputId: string, text: string, blocks?: readonly string[], origin?: "human" | "delegated"): Promise<void>;
	/** The compaction.log lines written so far (after the async writer flushed). */
	logLines(): Promise<Json[]>;
	readonly reopen: () => { getBranch(): Json[]; getLeafId(): string | null; buildSessionContext(): { messages: Json[] } };
	/** Disposes the session, waits for the compaction log writer, then removes the temp folder. */
	close(): Promise<void>;
}

export interface PersistenceEngine {
	readonly lab: Lab;
	readonly open: () => Promise<PersistenceHarness>;
}

export function receiptFor(inputId: string, blocks: readonly string[], origin: "human" | "delegated" = "human"): OriginalInputV1 {
	return { version: 1, inputId, origin, receiptId: `receipt-${inputId}`, textBlocks: [...blocks] };
}

export async function loadPersistenceEngine(src: string, root: string): Promise<PersistenceEngine> {
	const lab = await loadLab(src, root, ["core/sdk.js", "core/resource-loader.js", "core/extensions/builtin/index.js", `${K}/transient-failure.js`]);
	const core = (name: string) => lab.path(`core/${name}`);
	const { createAgentSession } = await import(core("sdk.js"));
	const runner = await import(core("extensions/runner.js"));
	const { SessionManager } = await import(core("session-manager.js"));
	const { SettingsManager } = await import(core("settings-manager.js"));
	const { ModelRuntime } = await import(core("model-runtime.js"));
	const { AuthStorage } = await import(core("auth-storage.js"));
	const { DefaultResourceLoader } = await import(core("resource-loader.js"));
	const { flushCompactionLogs } = await import(lab.path(`${K}/log.js`));
	const { createAssistantMessageEventStream } = await import(Bun.resolveSync("@earendil-works/pi-ai", dirname(core("auth-storage.js"))));

	async function open(): Promise<PersistenceHarness> {
		const temp = mkdtempSync(join(tmpdir(), "zgw-e1b-session-"));
		const cwd = join(temp, "work"), agentDir = join(temp, "agent");
		mkdirSync(cwd); mkdirSync(agentDir);
		const settings = SettingsManager.inMemory({ snapshot: false, disabledBuiltinExtensions: ["mcp"], retry: { enabled: false },
			compaction: { enabled: true, speculativeEnabled: false, idleCompactionEnabled: false, reminderEnabled: false, restorationEnabled: false,
				keepRecentTokens: 40 } });
		const runtime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({}), settingsManager: settings,
			modelsPath: null, agentDir, allowModelNetwork: false, refreshOnCreate: false });
		const summaries: SummaryAnswer[] = [];
		let summaryRequests = 0, turns = 0, turnInput = 10;
		const stream = (_model: unknown, request: { messages: readonly { role: string; content: unknown }[] }) => {
			const last = request.messages.at(-1);
			const text = Array.isArray(last?.content) ? (last.content as { text?: string }[]).map((block) => block.text ?? "").join("\n") : String(last?.content ?? "");
			const events = createAssistantMessageEventStream();
			const usage = (input: number) => ({ input, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: input + 10,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } });
			const base = { role: "assistant", api: SESSION_MODEL.api, provider: SESSION_MODEL.provider, model: SESSION_MODEL.id, timestamp: Date.now() };
			let message: Json;
			if (text.includes(SUMMARY_MARK)) {
				summaryRequests++;
				const answer = summaries.shift();
				if (!answer) throw new Error("e1b_summary_script_exhausted");
				message = "fail" in answer
					? { ...base, content: [], stopReason: "error", errorMessage: answer.fail, usage: usage(10) }
					: { ...base, content: answer.text ? [{ type: "text", text: answer.text }] : [], stopReason: answer.stop ?? "stop", usage: usage(10),
						...(answer.refusal ? { stopDetails: { type: "refusal" } } : {}) };
			}
			else {
				turns++;
				message = { ...base, content: [{ type: "text", text: `DONE ${turns}` }], stopReason: "stop", usage: usage(turnInput) };
			}
			queueMicrotask(() => {
				if (message.stopReason === "error") events.push({ type: "error", reason: "error", error: message });
				else events.push({ type: "done", reason: message.stopReason, message });
				events.end(message);
			});
			return events;
		};
		await runtime.registerNativeProvider({ id: SESSION_MODEL.provider, name: SESSION_MODEL.name, getModels: () => [SESSION_MODEL],
			auth: { apiKey: { resolve: async () => ({ auth: {}, source: "local scripted provider" }) } }, stream, streamSimple: stream });
		const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: settings, sessionKind: "interactive",
			noExtensions: true, noSkills: true, noContextFiles: true, noPromptTemplates: true, noThemes: true });
		await loader.reload();
		const created: { session: CompactionSession } = await createAgentSession({ cwd, agentDir, modelRuntime: runtime, model: SESSION_MODEL,
			settingsManager: settings, resourceLoader: loader, sessionManager: SessionManager.create(cwd, join(temp, "sessions")),
			tools: [], autoTitleSessions: false, thinkingLevel: "off" });
		await created.session.bindExtensions({ mode: "rpc" });
		const events: Json[] = [];
		created.session.subscribe((event) => { if (String(event.type).startsWith("compaction")) events.push(event); });
		const logFile = join(agentDir, "logs", "compaction.log");
		return {
			session: created.session, summaries, events,
			setTurnInput: (tokens) => { turnInput = tokens; },
			summaryRequests: () => summaryRequests, turns: () => turns,
			prompt: (inputId, text, blocks = [text], origin = "human") => bounded(created.session.prompt(text, {
				clientInputId: inputId, originalInput: receiptFor(inputId, blocks, origin) }), `prompt:${inputId}`),
			async logLines() {
				await bounded(flushCompactionLogs(), "compaction_log_flush");
				if (!existsSync(logFile)) return [];
				return readFileSync(logFile, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
			},
			reopen: () => SessionManager.open(created.session.sessionManager.getSessionFile()),
			async close() {
				await endSession(runner, created.session);
				await bounded(flushCompactionLogs(), "compaction_log_flush");
				rmSync(temp, { recursive: true, force: true });
			},
		};
	}
	return { lab, open };
}

export function compactions(branch: readonly Json[]): Json[] {
	return branch.filter((entry) => entry.type === "compaction");
}
