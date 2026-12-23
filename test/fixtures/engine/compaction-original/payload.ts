// 357 work 4 (E2): the final provider input of the patched engine (revision 7 chain + omo-<pin>-compaction-original.patch
// + omo-<pin>-compaction-original-payload.patch). A real AgentSession with the builtin compaction extension sends through
// the real pi-ai adapters (openai-completions, openai-responses) to a local HTTP receiver that records every decoded body
// and answers with scripted SSE frames or a scripted /responses/compact result. No network, no paid model.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gunzipSync, zstdDecompressSync } from "node:zlib";
import { loadLab, PATCH, PAYLOAD_PATCH, type Lab } from "./lab.ts";
import { bounded } from "./state.ts";
import { receipt, userEntry } from "./transcript.ts";
import type { OriginalInputV1, ProtectedOriginalV1 } from "./types.ts";
import { endSession } from "./end-session.ts";

const K = "core/extensions/builtin/compaction";
export const SUMMARY_MARK = "[INTERNAL COMPACTION";
export const OPAQUE = "OPAQUE-ENCRYPTED-CHECKPOINT";
export const API_KEY = "fixture-local-only";
type Json = Record<string, unknown>;

export interface Received {
	readonly path: string;
	readonly body: Json;
	readonly summary: boolean;
}

/** A local HTTP model: every request body is decoded and kept; normal turns answer "DONE n", summaries `summaryAnswer`. */
export interface Receiver {
	readonly baseUrl: string;
	readonly requests: Received[];
	/** Normal model turns (not summary or compact requests). */
	turns(): Received[];
	compacts(): Received[];
	summaryAnswer: string;
	close(): Promise<void>;
}

function frames(events: readonly unknown[], named = false): Response {
	return new Response(events.map((event) => named
		? `event: ${String((event as Json).type)}\ndata: ${JSON.stringify(event)}\n\n`
		: `data: ${typeof event === "string" ? event : JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}

function completion(text: string, index: number): Response {
	const chunk = (delta: Json, finish: string | null, usage?: Json) => ({ id: `chatcmpl-${index}`, object: "chat.completion.chunk", created: 1,
		model: "e2-json", choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}) });
	return frames([chunk({ role: "assistant", content: text }, null), chunk({}, "stop", { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }), "[DONE]"]);
}

function response(text: string, index: number): Response {
	const item = { type: "message", id: `msg_${index}`, role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] };
	return frames([
		{ type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } },
		{ type: "response.output_item.done", output_index: 0, item },
		{ type: "response.completed", response: { id: `resp_${index}`, status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
	]);
}

/** Like the real endpoint: user messages of the request come back verbatim, then one opaque compaction item. */
function compacted(body: Json, index: number): Response {
	const input = Array.isArray(body.input) ? body.input as Json[] : [];
	const retained = input.filter((item) => item.role === "user" && (item.type === undefined || item.type === "message"))
		.map((item) => ({ type: "message", ...item }));
	return Response.json({ object: "response.compaction", id: `cmp_${index}`, created_at: 1_763_500_000 + index,
		output: [...retained, { type: "compaction", id: `cmp_item_${index}`, encrypted_content: `${OPAQUE}-${index}` }],
		usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } });
}

export function startReceiver(): Receiver {
	const requests: Received[] = [];
	const state = { summaryAnswer: "<summary>progress body</summary>" };
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname;
		const raw = Buffer.from(await request.arrayBuffer());
		const encoding = request.headers.get("content-encoding");
		const text = (encoding === "gzip" ? gunzipSync(raw) : encoding === "zstd" ? zstdDecompressSync(raw) : raw).toString("utf8");
		const body = JSON.parse(text) as Json;
		const summary = text.includes(SUMMARY_MARK);
		requests.push({ path, body, summary });
		const index = requests.length;
		if (path.endsWith("/responses/compact")) return compacted(body, index);
		const answer = summary ? state.summaryAnswer : `DONE ${index}`;
		if (path.endsWith("/chat/completions")) return completion(answer, index);
		if (path.endsWith("/responses")) return response(answer, index);
		return new Response("e2_receiver_unknown_path", { status: 404 });
	} });
	return {
		baseUrl: `http://127.0.0.1:${server.port}/v1`,
		requests,
		turns: () => requests.filter((row) => !row.summary && !row.path.endsWith("/compact")),
		compacts: () => requests.filter((row) => row.path.endsWith("/compact")),
		get summaryAnswer() { return state.summaryAnswer; },
		set summaryAnswer(value: string) { state.summaryAnswer = value; },
		close: () => server.stop(true),
	};
}

/** `scripted`: a native provider that calls the dispatch's payload hook with `probes` itself and records its stream options. */
export type Api = "openai-completions" | "openai-responses" | "scripted";
export interface Probe {
	readonly payload: Json;
	readonly model: Json;
}
export interface ProbeResult {
	readonly options: Json;
	readonly outcomes: ({ readonly ok: true; readonly payload: unknown } | { readonly ok: false; readonly error: string })[];
}

export interface PayloadSession {
	prompt(text: string, options: Json): Promise<void>;
	subscribe(listener: (event: Json) => void): () => void;
	compact(customInstructions?: string): Promise<unknown>;
	bindExtensions(options: { mode: "rpc" }): Promise<void>;
	dispose(): void;
	readonly agent: { state: { messages: Json[] } };
	readonly sessionManager: { getBranch(): Json[]; getSessionFile(): string; getEntries(): Json[] };
}

export interface PayloadHarness {
	readonly session: PayloadSession;
	readonly receiver: Receiver;
	readonly api: Api;
	/** Runs one prompt with a verified receipt and resolves with the assistant messages it added (errors included). */
	prompt(inputId: string, text: string, blocks?: readonly string[]): Promise<Json[]>;
	/** The last payload hook (registered after every builtin extension); undefined passes the payload through. */
	lateHook: ((payload: Json) => Json | undefined) | undefined;
	/** Every SENPI compaction event the extension emitted (remote route and replay rewrite events). */
	readonly compactionEvents: Json[];
	/** `scripted` only: the payloads the provider hands to the dispatch's hook (push to add), and what each call returned or threw. */
	readonly probes: Probe[];
	readonly probeResults: ProbeResult[];
	close(): Promise<void>;
}

export interface PayloadModules {
	assertProtectedOriginalPayload(payload: unknown, expectation: Expectation, delta?: boolean): void;
	protectedOriginalExpectation(branch: readonly unknown[]): Expectation;
	protectedOriginalItem(region: string): Json;
	remoteCheckpointInput(details: Json, protectedOriginal: ProtectedOriginalV1 | undefined): Json[];
	readonly PROTECTED_ORIGINAL_MESSAGE_START: string;
}
export type Expectation = Readonly<{ revision: number; digest: string; region: string }>;

export interface RemoteModules {
	runOpenAiRemoteCompaction(ctx: object, event: object, emit?: (data: Json) => void, dependencies?: Json): Promise<Json>;
	rewriteOpenAiPayloadWithRemoteCompaction(payload: unknown, options: Json, emit?: (data: Json) => void): Json | undefined;
	markOpenAiRemoteReplayBoundary(messages: Json[], options: Json): Json[];
}

export interface PayloadEngine {
	readonly lab: Lab;
	readonly convert: PayloadModules;
	readonly remote: RemoteModules;
	readonly intent: Intent;
	readonly messages: { readonly COMPACTION_SUMMARY_PREFIX: string };
	open(api: Api): Promise<PayloadHarness>;
	/**
	 * The next native turn's payload the way the engine builds it: the session context of `branch` plus a final user message,
	 * marked by the context pipeline's replay boundary, converted by the real Responses converter, then rewritten by the
	 * compaction extension's replay (the rewrite's events are returned).
	 */
	nativeReplay(branch: readonly Json[], baseUrl: string, origin: unknown, finalText: string): { readonly rewritten: Json | undefined; readonly events: Json[] };
}

export interface Intent {
	renderProtectedOriginal(snapshot: ProtectedOriginalV1): string;
	resolveProtectedOriginal(branch: readonly unknown[]): { ok: boolean; snapshot?: ProtectedOriginalV1 };
	protectedCompactionError(compaction: unknown, branch: readonly unknown[]): string | undefined;
	protectedOriginalFor(branch: readonly unknown[]): { snapshot: ProtectedOriginalV1; region: string };
	protectedSummary(protection: { region: string }, body: string): string;
	readonly PROTECTED_ORIGINAL_CLOSE: string;
}

let sequence = 0;
/** Linked entries: receipted inputs and answers, then `kept` turns; with `checkpoint`, a summary.v1 compaction storing the record last. */
export function linkedBranch(intent: Intent, inputs: readonly (readonly string[])[], kept: readonly string[],
	options: { readonly previous?: readonly Json[]; readonly checkpoint?: boolean; readonly body?: string } = {}): Json[] {
	const prefix = `b${++sequence}`;
	const entries: Json[] = [...(options.previous ?? [])];
	inputs.forEach((blocks, index) => {
		entries.push(userEntry(`${prefix}-u${index}`, blocks.join("\n"), receipt(`${prefix}-in-${index}`, blocks)));
		entries.push({ type: "message", id: `${prefix}-a${index}`, timestamp: "2026-11-19T00:00:00.000Z",
			message: { role: "assistant", content: [{ type: "text", text: `answer ${index}` }], api: "openai-responses", provider: "openai", model: "e2",
				stopReason: "stop", timestamp: 0, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } });
	});
	const keptEntries = kept.map((text, index) => userEntry(`${prefix}-k${index}`, text));
	entries.push(...keptEntries);
	if (options.checkpoint) {
		const protection = intent.protectedOriginalFor(entries);
		entries.push({ type: "compaction", id: `${prefix}-c`, timestamp: "2026-11-19T00:00:01.000Z", summary: intent.protectedSummary(protection, options.body ?? "progress body"),
			firstKeptEntryId: keptEntries[0]?.id ?? `${prefix}-c`, tokensBefore: 1_000,
			details: { schema: "senpi.compaction.summary.v1", protectedOriginal: protection.snapshot } });
	}
	let parent: unknown = null;
	for (const entry of entries) { entry.parentId = parent; parent = entry.id; }
	return entries;
}

export const NATIVE_MODEL = { id: "e2-native", name: "E2 local", provider: "openai", api: "openai-responses", reasoning: false, input: ["text"],
	contextWindow: 200_000, maxTokens: 8_192, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };

/** The context and event the compaction extension hands to the remote route, for `branch` (the last entry is kept). */
export function remoteRoute(branch: readonly Json[], baseUrl: string) {
	const model = { ...NATIVE_MODEL, baseUrl };
	const settings = { enabled: true, reserveTokens: 16_384, keepRecentTokens: 20_000, model: "auto" };
	const ctx = { model, getCompactionSettings: () => settings, getSystemPrompt: () => "E2 fixture system prompt",
		sessionManager: { getSessionId: () => "e2-remote-session" },
		modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: API_KEY, headers: {} }) } };
	const event = { branchEntries: branch, requestId: "e2-remote", reason: "threshold", signal: new AbortController().signal,
		preparation: { firstKeptEntryId: String(branch.at(-1)?.id), tokensBefore: 1_000, settings } };
	return { model, ctx, event };
}

export function receiptFor(inputId: string, blocks: readonly string[]): OriginalInputV1 {
	return { version: 1, inputId, origin: "human", receiptId: `receipt-${inputId}`, textBlocks: [...blocks] };
}

/** The engine of `patches` (default: both 357 patches; the before-fix record passes the stage A patch only). */
export async function loadPayloadEngine(src: string, root: string, patches: readonly string[] = [PATCH, PAYLOAD_PATCH]): Promise<PayloadEngine> {
	const lab = await loadLab(src, root, ["core/sdk.js", "core/resource-loader.js", "core/extensions/builtin/index.js",
		`${K}/transient-failure.js`, `${K}/openai-remote-convert.js`, `${K}/openai-remote.js`], patches);
	const core = (name: string) => lab.path(`core/${name}`);
	const { createAgentSession } = await import(core("sdk.js"));
	const runner = await import(core("extensions/runner.js"));
	const { SessionManager } = await import(core("session-manager.js"));
	const { SettingsManager } = await import(core("settings-manager.js"));
	const { ModelRuntime } = await import(core("model-runtime.js"));
	const { AuthStorage } = await import(core("auth-storage.js"));
	const { DefaultResourceLoader } = await import(core("resource-loader.js"));
	const aiEntry = Bun.resolveSync("@earendil-works/pi-ai", dirname(core("auth-storage.js")));
	const ai = dirname(aiEntry);
	const { createAssistantMessageEventStream } = await import(aiEntry);
	const adapters: Record<Exclude<Api, "scripted">, { streamSimple(model: object, context: object, options: object): unknown }> = {
		"openai-completions": await import(join(ai, "api/openai-completions.js")),
		"openai-responses": await import(join(ai, "api/openai-responses.js")),
	};
	const convert: PayloadModules = await import(lab.path(`${K}/openai-remote-convert.js`));
	const remote: RemoteModules = await import(lab.path(`${K}/openai-remote.js`));
	const intent = await import(lab.path(`${K}/task-intent.js`));
	const messages = await import(core("messages.js"));
	const { convertResponsesMessages, normalizeContext } = await import(aiEntry);

	function nativeReplay(branch: readonly Json[], baseUrl: string, origin: unknown, finalText: string) {
		const model = { ...NATIVE_MODEL, baseUrl };
		const context = [...sessionContext(branch), { role: "user", content: [{ type: "text", text: finalText }], timestamp: 1 }];
		const marked = remote.markOpenAiRemoteReplayBoundary(context, { model, branchEntries: branch });
		const input = convertResponsesMessages(model, normalizeContext({ messages: messages.convertToLlm(marked) }), new Set(["openai"]), { sealContextProvenance: true });
		const events: Json[] = [];
		const rewritten = remote.rewriteOpenAiPayloadWithRemoteCompaction({ model: model.id, input, stream: true }, { model, branchEntries: branch, origin },
			(data) => events.push(data));
		return { rewritten, events };
	}
	const { buildSessionContext } = await import(core("session-manager.js"));
	const sessionContext = (branch: readonly Json[]): Json[] => buildSessionContext(branch).messages;

	async function open(api: Api): Promise<PayloadHarness> {
		const receiver = startReceiver();
		const temp = mkdtempSync(join(tmpdir(), "zgw-e2-payload-"));
		const cwd = join(temp, "work"), agentDir = join(temp, "agent");
		mkdirSync(cwd); mkdirSync(agentDir);
		const provider = api === "openai-responses" ? "openai" : api === "scripted" ? "e2-scripted" : "e2-json";
		const model = { id: provider, name: "E2 local", provider, api: api === "scripted" ? "openai-completions" : api, baseUrl: receiver.baseUrl,
			reasoning: false, input: ["text"], contextWindow: 200_000, maxTokens: 8_192, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
		const settings = SettingsManager.inMemory({ snapshot: false, disabledBuiltinExtensions: ["mcp", "handoff-hint"], retry: { enabled: false },
			compaction: { enabled: true, speculativeEnabled: false, idleCompactionEnabled: false, reminderEnabled: false, restorationEnabled: false,
				keepRecentTokens: 40 } });
		const runtime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({}), settingsManager: settings,
			modelsPath: null, agentDir, allowModelNetwork: false, refreshOnCreate: false });
		const probes: Probe[] = [];
		const probeResults: ProbeResult[] = [];
		const scripted = (_model: object, _context: object, options: Json & { onPayload?: (payload: unknown, model: unknown) => Promise<unknown> }) => {
			const events = createAssistantMessageEventStream();
			const message = { role: "assistant", api: model.api, provider, model: model.id, content: [{ type: "text", text: "PROBED" }], stopReason: "stop",
				timestamp: Date.now(), usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
			void (async () => {
				// Only a session turn's stream dispatch passes an expectation; summary requests carry none.
				if (options.protectedOriginal !== undefined && typeof options.onPayload === "function") {
					const result: ProbeResult = { options, outcomes: [] };
					for (const probe of probes) {
						try { result.outcomes.push({ ok: true, payload: await options.onPayload(probe.payload, probe.model) }); }
						catch (error) { result.outcomes.push({ ok: false, error: error instanceof Error ? error.message : String(error) }); }
					}
					probeResults.push(result);
				}
				events.push({ type: "done", reason: "stop", message });
				events.end(message);
			})();
			return events;
		};
		const stream = (requestModel: object, context: object, options: Json) => api === "scripted"
			? scripted(requestModel, context, options)
			: adapters[api].streamSimple(requestModel, context, { ...options, apiKey: API_KEY, maxRetries: 0, transport: "sse" });
		await runtime.registerNativeProvider({ id: provider, name: "E2 local HTTP receiver", getModels: () => [model],
			auth: { apiKey: { resolve: async () => ({ auth: { apiKey: API_KEY }, source: "local receiver" }) } }, stream, streamSimple: stream });
		const harness = { lateHook: undefined as PayloadHarness["lateHook"] };
		const compactionEvents: Json[] = [];
		const late = (pi: { on(name: string, handler: (event: { payload: Json }) => unknown): void; events: { on(name: string, handler: (data: Json) => void): void } }) => {
			pi.events.on("senpi:compaction", (data) => { compactionEvents.push(data); });
			pi.on("before_provider_request", (event) => harness.lateHook?.(event.payload));
		};
		const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: settings, sessionKind: "interactive",
			noExtensions: true, noSkills: true, noContextFiles: true, noPromptTemplates: true, noThemes: true, extensionFactories: [late] });
		await loader.reload();
		const created: { session: PayloadSession } = await createAgentSession({ cwd, agentDir, modelRuntime: runtime, model,
			settingsManager: settings, resourceLoader: loader, sessionManager: SessionManager.create(cwd, join(temp, "sessions")),
			tools: [], autoTitleSessions: false, thinkingLevel: "off" });
		await created.session.bindExtensions({ mode: "rpc" });
		const session = created.session;
		// A turn can end with a compaction still running (turn_end recovery); the next prompt waits for its compaction_end.
		let compacting = 0;
		let waiters: (() => void)[] = [];
		session.subscribe((event) => {
			if (event.type === "compaction_start") compacting++;
			if (event.type !== "compaction_end" || --compacting > 0) return;
			compacting = 0;
			for (const wake of waiters) wake();
			waiters = [];
		});
		const settled = () => compacting === 0 ? Promise.resolve() : bounded(new Promise<void>((resolve) => waiters.push(resolve)), "compaction_end");
		return Object.assign(harness, {
			session, receiver, api, compactionEvents, probes, probeResults,
			async prompt(inputId: string, text: string, blocks: readonly string[] = [text]) {
				await settled();
				const before = session.agent.state.messages.length;
				await bounded(session.prompt(text, { clientInputId: inputId, originalInput: receiptFor(inputId, blocks) }), `prompt:${inputId}`);
				const added = session.agent.state.messages.slice(before).filter((message) => message.role === "assistant");
				await settled();
				return added;
			},
			async close() {
				await endSession(runner, session);
				void receiver.close();
				rmSync(temp, { recursive: true, force: true });
			},
		});
	}
	return { lab, convert, remote, intent, messages, open, nativeReplay };
}

/** Every string value of a decoded request body, in document order. */
export function strings(value: unknown, out: string[] = []): string[] {
	if (typeof value === "string") out.push(value);
	else if (Array.isArray(value)) for (const item of value) strings(item, out);
	else if (value !== null && typeof value === "object") for (const item of Object.values(value)) strings(item, out);
	return out;
}

/** How often `needle` occurs across every string of `body` (an oracle independent of the engine's structural locator). */
export function occurrences(body: unknown, needle: string): number {
	return strings(body).reduce((total, text) => total + text.split(needle).length - 1, 0);
}
