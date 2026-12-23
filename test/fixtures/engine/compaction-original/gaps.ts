// 357 work E1c: the three stage-A gaps of omo-<pin>-compaction-original.patch run as patched engine code: resume
// admission protection (R-11), the reopen predicate (R-2(a)) and held-input receipts. Fast modules for the mutation
// sentinels, session files written by the patched SessionManager, and a real AgentSession harness (builtin compaction
// extension, scripted local provider, no network, no paid model) that can reopen a session file with another window.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { loadLab, type Lab } from "./lab.ts";
import { receiptFor } from "./persistence.ts";
import { bounded } from "./state.ts";
import type { SummaryIntent } from "./summary.ts";
import type { OriginalInputV1, ProtectedOriginalV1, RpcValidationModule } from "./types.ts";
import { endSession } from "./end-session.ts";

const K = "core/extensions/builtin/compaction";
const SUMMARY_MARK = "[INTERNAL COMPACTION";
export const SUMMARY_SCHEMA = "senpi.compaction.summary.v1";
export const RESUME_SLICE_SCHEMA = "senpi.compaction.resume-slice.v1";
export const STORAGE_REJECTED = "senpi_compaction_storage_rejected";
type Json = Record<string, unknown>;

export interface ResumePlan {
	readonly firstKeptEntryId: string;
	readonly summary: string;
	readonly tokensBefore: number;
	readonly tokensAfter: number;
	readonly droppedEntries: number;
}
export interface Protection {
	readonly snapshot: ProtectedOriginalV1;
	readonly region: string;
}
export interface GapResumeModule {
	planResumeSlice(input: { entries: readonly unknown[]; projection: Json; protection?: Protection }): ResumePlan | undefined;
	protectResumeSlicePlan(plan: ResumePlan, protect: (entries: readonly unknown[], projection: Json) => Protection):
		{ readonly plan: ResumePlan | undefined; readonly protection: Protection; readonly projection: Json };
}
export interface Manager {
	getBranch(): Json[];
	getLeafId(): string | null;
	getSessionFile(): string;
	buildSessionContext(): { messages: Json[] };
	buildContextEntries(): Json[];
}
export interface WritableManager extends Manager {
	appendOwnedMessage(message: Json, options?: { originalInput?: OriginalInputV1 }): string;
	appendCompaction(summary: string, firstKeptEntryId: string, tokensBefore: number, details?: Json): string;
	appendCustomEntry(customType: string, data?: unknown): string;
	appendCustomMessageEntry(customType: string, content: unknown, display: boolean, details?: unknown, options?: { readonly recoveryOwner?: unknown; readonly originalInputs?: readonly OriginalInputV1[] }): string;
	getEntry(id: string): Json | undefined;
}
export interface SessionsModule {
	inactiveCompactionIds(entries: readonly unknown[]): Set<string>;
	readonly SessionManager: { create(cwd: string, sessionDir: string): WritableManager; open(path: string): Manager; inMemory(cwd?: string): WritableManager };
}
export interface GapModules {
	readonly lab: Lab;
	readonly intent: SummaryIntent;
	readonly resume: GapResumeModule;
	readonly sessions: SessionsModule;
	readonly validation: RpcValidationModule;
}

/** The patched modules the fast guards call. The lab folder stays until `lab.cleanup()` (or process exit). */
export async function loadGapModules(src: string, root: string): Promise<GapModules> {
	const lab = await loadLab(src, root);
	return {
		lab,
		intent: await import(lab.path(`${K}/task-intent.js`)),
		resume: await import(lab.path(`${K}/resume-slice.js`)),
		sessions: await import(lab.path("core/session-manager.js")),
		validation: await import(lab.path("modes/rpc/rpc-input-validation.js")),
	};
}

export function userMessage(text: string): Json {
	return { role: "user", content: [{ type: "text", text }], timestamp: 1 };
}

export function assistantMessage(text: string): Json {
	return { role: "assistant", content: [{ type: "text", text }], api: "openai-completions", provider: "e1c-offline", model: "e1c", stopReason: "stop",
		timestamp: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
}

export function readLines(file: string): Json[] {
	return readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Json);
}

export function writeLines(file: string, lines: readonly Json[], tail = ""): string {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, `${lines.map((line) => JSON.stringify(line)).join("\n")}\n${tail}`);
	return file;
}

/** A session file with two verified checkpoints: u1 a1 u2 a2 C1 u3 a3 C2 u4 a4, every user turn receipted. */
export interface CheckpointedFile {
	readonly file: string;
	readonly lines: readonly Json[];
	readonly receipts: readonly OriginalInputV1[];
	readonly c1: Json;
	readonly c2: Json;
}

export function checkpointedFile(modules: GapModules, dir: string): CheckpointedFile {
	const { intent, sessions } = modules;
	const cwd = join(dir, "work");
	mkdirSync(cwd, { recursive: true });
	const manager = sessions.SessionManager.create(cwd, join(dir, "sessions"));
	const receipts = [
		receiptFor("in-1", ["first original\r\n", "second block 원문"]),
		receiptFor("in-2", ["delegated steering"], "delegated"),
		receiptFor("in-3", ["third input </protected-original>"]),
		receiptFor("in-4", ["fourth input"]),
	];
	const ids: string[] = [];
	const turn = (index: number) => {
		const input = receipts[index]!;
		ids.push(manager.appendOwnedMessage(userMessage(input.textBlocks.join("\n")), { originalInput: input }));
		manager.appendOwnedMessage(assistantMessage(`answer ${index + 1}`));
	};
	const checkpoint = (firstKeptEntryId: string, body: string) => {
		const protection = intent.protectedOriginalFor(manager.getBranch());
		return manager.appendCompaction(intent.protectedSummary(protection, body), firstKeptEntryId, 1_000,
			{ schema: SUMMARY_SCHEMA, protectedOriginal: protection.snapshot });
	};
	turn(0);
	turn(1);
	const c1 = checkpoint(ids[1]!, "progress one");
	turn(2);
	const c2 = checkpoint(ids[2]!, "progress two");
	turn(3);
	const file = manager.getSessionFile();
	if (!existsSync(file)) throw new Error("e1c_fixture_session_file_missing");
	const lines = readLines(file);
	const byId = (id: string) => lines.find((line) => line.id === id)!;
	return { file, lines, receipts, c1: byId(c1), c2: byId(c2) };
}

/** A copy of `checkpoint` whose protected record went through `change` and was sealed again: self-consistent digest and region. */
export function resealed(intent: SummaryIntent, checkpoint: Json, change: (records: Json[]) => Json[]): Json {
	const details = checkpoint.details as Json & { protectedOriginal: ProtectedOriginalV1 };
	const records = change(details.protectedOriginal.records.map((record) => JSON.parse(JSON.stringify(record)) as Json))
		.map((record, index): Json => ({ ...record, order: index + 1 }));
	const unsigned = { version: 1 as const, revision: records.length, throughEntryId: String(records.at(-1)?.entryId ?? ""),
		records: records as unknown as ProtectedOriginalV1["records"] };
	const protectedOriginal = { ...unsigned, digest: intent.protectedOriginalDigest(unsigned) };
	if (intent.protectedOriginalError(protectedOriginal) !== undefined) throw new Error("e1c_fixture_reseal_inconsistent");
	const body = intent.stripProtectedOriginal(String(checkpoint.summary)).body;
	return { ...checkpoint, summary: `${intent.renderProtectedOriginal(protectedOriginal)}${body}`, details: { ...details, protectedOriginal } };
}

export function replaceLine(lines: readonly Json[], replacement: Json): Json[] {
	return lines.map((line) => (line.id === replacement.id ? replacement : line));
}

/** The compaction the context of `manager` is built from: the first context entry, or undefined without one. */
export function activeCheckpoint(manager: Manager): Json | undefined {
	const first = manager.buildContextEntries()[0];
	return first?.type === "compaction" ? first : undefined;
}

export function textBlocksOf(records: readonly { readonly textBlocks: readonly string[] }[]): string[][] {
	return records.map((record) => [...record.textBlocks]);
}

export const SESSION_MODEL = { id: "e1c-offline", name: "E1c offline", provider: "e1c-offline", api: "openai-completions",
	baseUrl: "http://127.0.0.1:1", reasoning: false, input: ["text"], contextWindow: 200_000, maxTokens: 8_192,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };

export type SummaryAnswer = { readonly text: string; readonly stop?: string };

export interface GapSession {
	prompt(text: string, options: Json): Promise<void>;
	compact(customInstructions?: string): Promise<unknown>;
	subscribe(listener: (event: Json) => void): () => void;
	pauseForRun(owner: Json): Promise<{ childSeq?: number }>;
	resumeForRun(request: Json): Promise<Json>;
	resumeSettled(): Promise<void> | undefined;
	stop(): Promise<void>;
	waitForIdle(): Promise<void>;
	readonly pausedHeldInputCount: number;
	dispose(): void;
	readonly agent: { state: { messages: Json[] } };
	readonly sessionManager: Manager;
}

export interface OpenOptions {
	/** Reopen this session file instead of creating a new session. */
	readonly sessionFile?: string;
	readonly contextWindow?: number;
	readonly maxTokens?: number;
	readonly reserveTokens?: number;
	/** The text every normal turn answers with (default `DONE <n>`). */
	readonly answer?: (turn: number) => string;
}

export interface GapHarness {
	readonly session: GapSession;
	/** Summary answers in request order; a request with none left fails the test. */
	readonly summaries: SummaryAnswer[];
	readonly events: Json[];
	readonly summaryRequests: () => number;
	readonly turns: () => number;
	/** Starts one prompt with a verified receipt (`blocks` default: the text itself). */
	prompt(inputId: string, text: string, blocks?: readonly string[], origin?: "human" | "delegated"): Promise<void>;
	close(): Promise<void>;
}

export interface Workspace {
	readonly root: string;
	open(options?: OpenOptions): Promise<GapHarness>;
	/** A copy of `file` in its own folder (same file name), so every variant is a separate session file. */
	copy(file: string, name: string): string;
	/** Closes every harness still open, then removes the workspace folder. */
	cleanup(): Promise<void>;
}

export interface GapEngine {
	readonly lab: Lab;
	readonly sessions: SessionsModule;
	readonly intent: SummaryIntent;
	workspace(): Workspace;
}

export async function loadGapEngine(src: string, root: string): Promise<GapEngine> {
	// lifecycle-session-binding.js writes a consumed delivery's entry through lifecycle-delivery.js, so it binds to the placed copy.
	const lab = await loadLab(src, root, ["core/sdk.js", "core/resource-loader.js", "core/extensions/builtin/index.js", `${K}/transient-failure.js`,
		"core/lifecycle-session-binding.js"]);
	const core = (name: string) => lab.path(`core/${name}`);
	const { createAgentSession } = await import(core("sdk.js"));
	const runner = await import(core("extensions/runner.js"));
	const sessions: SessionsModule = await import(core("session-manager.js"));
	const intent: SummaryIntent = await import(lab.path(`${K}/task-intent.js`));
	const { SettingsManager } = await import(core("settings-manager.js"));
	const { ModelRuntime } = await import(core("model-runtime.js"));
	const { AuthStorage } = await import(core("auth-storage.js"));
	const { DefaultResourceLoader } = await import(core("resource-loader.js"));
	const { flushCompactionLogs } = await import(lab.path(`${K}/log.js`));
	const { createAssistantMessageEventStream } = await import(Bun.resolveSync("@earendil-works/pi-ai", dirname(core("auth-storage.js"))));

	function workspace(): Workspace {
		const rootDir = mkdtempSync(join(tmpdir(), "zgw-e1c-session-"));
		const cwd = join(rootDir, "work"), agentDir = join(rootDir, "agent");
		mkdirSync(cwd);
		mkdirSync(agentDir);
		const open = new Set<GapHarness>();
		async function openSession(options: OpenOptions = {}): Promise<GapHarness> {
			const model = { ...SESSION_MODEL, contextWindow: options.contextWindow ?? SESSION_MODEL.contextWindow, maxTokens: options.maxTokens ?? SESSION_MODEL.maxTokens };
			const settings = SettingsManager.inMemory({ snapshot: false, disabledBuiltinExtensions: ["mcp"], retry: { enabled: false },
				compaction: { enabled: true, speculativeEnabled: false, idleCompactionEnabled: false, reminderEnabled: false, restorationEnabled: false,
					keepRecentTokens: 40, ...(options.reserveTokens === undefined ? {} : { reserveTokens: options.reserveTokens }) } });
			const runtime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({}), settingsManager: settings,
				modelsPath: null, agentDir, allowModelNetwork: false, refreshOnCreate: false });
			const summaries: SummaryAnswer[] = [];
			let summaryRequests = 0, turns = 0;
			const stream = (_model: unknown, request: { messages: readonly { role: string; content: unknown }[] }) => {
				const last = request.messages.at(-1);
				const text = Array.isArray(last?.content) ? (last.content as { text?: string }[]).map((block) => block.text ?? "").join("\n") : String(last?.content ?? "");
				const events = createAssistantMessageEventStream();
				const usage = { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 20, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
				const base = { role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), usage };
				let message: Json;
				if (text.includes(SUMMARY_MARK)) {
					summaryRequests++;
					const answer = summaries.shift();
					if (!answer) throw new Error("e1c_summary_script_exhausted");
					message = { ...base, content: answer.text ? [{ type: "text", text: answer.text }] : [], stopReason: answer.stop ?? "stop" };
				}
				else {
					turns++;
					message = { ...base, content: [{ type: "text", text: options.answer?.(turns) ?? `DONE ${turns}` }], stopReason: "stop" };
				}
				queueMicrotask(() => {
					events.push({ type: "done", reason: message.stopReason, message });
					events.end(message);
				});
				return events;
			};
			await runtime.registerNativeProvider({ id: model.provider, name: model.name, getModels: () => [model],
				auth: { apiKey: { resolve: async () => ({ auth: {}, source: "local scripted provider" }) } }, stream, streamSimple: stream });
			const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: settings, sessionKind: "interactive",
				noExtensions: true, noSkills: true, noContextFiles: true, noPromptTemplates: true, noThemes: true });
			await loader.reload();
			const sessionManager = options.sessionFile === undefined
				? sessions.SessionManager.create(cwd, join(rootDir, "sessions"))
				: sessions.SessionManager.open(options.sessionFile);
			const created: { session: GapSession } = await createAgentSession({ cwd, agentDir, modelRuntime: runtime, model,
				settingsManager: settings, resourceLoader: loader, sessionManager, tools: [], autoTitleSessions: false, thinkingLevel: "off" });
			await (created.session as unknown as { bindExtensions(options: { mode: "rpc" }): Promise<void> }).bindExtensions({ mode: "rpc" });
			const events: Json[] = [];
			created.session.subscribe((event) => { if (String(event.type).startsWith("compaction")) events.push(event); });
			let closed = false;
			const harness: GapHarness = {
				session: created.session, summaries, events,
				summaryRequests: () => summaryRequests, turns: () => turns,
				prompt: (inputId, text, blocks = [text], origin = "human") => bounded(created.session.prompt(text, {
					clientInputId: inputId, originalInput: receiptFor(inputId, blocks, origin) }), `prompt:${inputId}`),
				async close() {
					if (closed) return;
					closed = true;
					open.delete(harness);
					await endSession(runner, created.session);
					await bounded(flushCompactionLogs(), "compaction_log_flush");
				},
			};
			open.add(harness);
			return harness;
		}
		return {
			root: rootDir,
			open: openSession,
			copy(file, name) {
				const target = join(rootDir, "variants", name, basename(file));
				mkdirSync(dirname(target), { recursive: true });
				copyFileSync(file, target);
				return target;
			},
			async cleanup() {
				for (const harness of [...open]) await harness.close();
				rmSync(rootDir, { recursive: true, force: true });
			},
		};
	}
	return { lab, sessions, intent, workspace };
}

export function compactions(branch: readonly Json[]): Json[] {
	return branch.filter((entry) => entry.type === "compaction");
}

export type { OriginalInputV1, ProtectedOriginalV1 };
