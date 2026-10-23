import { evaluator } from "./engine/compaction-intent/evaluator.ts";
import { CORE, K, readSources } from "./engine/compaction-intent/sources.ts";
import { execute } from "./engine/compaction-intent/session.ts";
import { ANCHOR, DIRECTION, LOCAL, MODEL, OPAQUE, REMOTE_MODEL, assistant, transcript } from "./engine/compaction-intent/transcript.ts";
import type { Entry, Message, Model, Result } from "./engine/compaction-intent/transcript.ts";
export { ANCHOR, DIRECTION, LOCAL, OPAQUE, transcript };
export { PATCH } from "./engine/compaction-intent/sources.ts";
export type Scenario = {
	readonly keep?: number; readonly entries?: readonly Entry[]; readonly variant?: string; readonly whole?: boolean;
	readonly response?: string; readonly stop?: string; readonly finalWindow?: number;
	readonly remote?: "endpoint" | "v2" | "websocket"; readonly retained?: boolean;
	readonly remoteFailure?: "quota" | "malformed" | "timeout"; readonly envelopeRepeats?: number;
	readonly observed?: boolean; readonly pending?: boolean; readonly pendingRepeats?: number; readonly protectionOverflow?: boolean;
	readonly alteredSource?: boolean;
	readonly unprovenRetained?: boolean;
};
export const observations: object[] = [];
const identity = <T>(value: T): T => value;
export async function load(_src: string, root: string, baseline = false) {
	const sources = readSources(root, baseline);
	return { async run(scenario: Scenario = {}) {
		const entries = structuredClone(scenario.entries ? [...scenario.entries] : transcript());
		if (scenario.entries && entries.at(-1)?.type === "compaction") {
			const index = entries.length;
			const userId = `public-restart-user-${index}`;
			entries.push({ type: "message", id: userId, parentId: entries.at(-1)?.id ?? null, timestamp: new Date(40).toISOString(),
				message: { role: "user", content: "Continue the audit under the existing durable constraints.", timestamp: 40 } });
			entries.push({ type: "message", id: `public-restart-work-${index}`, parentId: userId, timestamp: new Date(41).toISOString(),
				message: assistant("public restarted audit work ".repeat(4000), 41) });
		}
		const baseModel = scenario.remote ? { ...REMOTE_MODEL,
			...(scenario.remote === "v2" ? { api: "openai-codex-responses", provider: "chatgpt-subscription", baseUrl: "https://chatgpt.com/backend-api" } : {}),
			compat: { supportsRemoteCompactionV2: scenario.remote === "v2", supportsWebSocket: scenario.remote === "websocket" },
		} : MODEL;
		const model = { ...baseModel, ...(scenario.protectionOverflow ? { contextWindow: 17000 } : {}) };
		const finalModel = scenario.finalWindow ? { ...model, contextWindow: scenario.finalWindow } : model;
		const requests: { readonly model: Model; readonly messages: readonly Message[]; readonly purpose?: string; readonly payload?: object }[] = [];
		let remoteDispatches = 0, textDispatches = 0;
		let fireRemoteTimeout: () => void = () => { throw new Error("public-timeout-unarmed"); };
		const boundaries = {
			isVirtualModel: () => false, normalizeProviderId: identity, getCurrentSystemMessage: () => undefined,
			dropFailedAssistantTurns: identity, normalizeContext: identity, sanitizeAnthropicToolPairs: identity,
			foldEnvironmentContextIntoNextUserMessage: identity, appendToolResultUserWords: identity,
			omitProviderRejectedImages: identity, ENVIRONMENT_CONTEXT_MESSAGE_TYPE: "public-environment",
			hasCredentialHeaders: () => false, isContextOverflow: () => false,
			TURN_RETRY_SUPPRESSION_PREFIX: "fixture-no-retry:", CredentialFailoverError: class extends Error {},
			extractChatGptSubscriptionAccountId: () => "public-account",
			remoteClock: { setTimeout: (callback: () => void) => { fireRemoteTimeout = callback; return { unref: () => {} }; },
				clearTimeout: () => { fireRemoteTimeout = () => { throw new Error("public-timeout-cleared"); }; } },
		};
		const engine = evaluator(sources, boundaries);
		const generator = engine.module<{
			runExtensionCompaction(ctx: object, snapshot: object, signal: AbortSignal): Promise<Result>;
			getPromptVariant(options: object): string;
		}>(K + "speculative.js");
		const remote = engine.module<{
			runOpenAiRemoteCompaction(ctx: object, event: object, emit: (event: object) => void, deps: object): Promise<
				{ readonly status: "accepted"; readonly compaction: Result } | { readonly status: "ineligible" } | { readonly status: "failed"; readonly failure: { readonly kind: string } }>;
			markOpenAiRemoteReplayBoundary(messages: readonly Message[], options: object): readonly Message[];
			rewriteOpenAiPayloadWithRemoteCompaction(payload: object, options: object): { readonly input: readonly object[] } | undefined;
		}>(K + "openai-remote.js");
		const native = engine.module<{ convertPendingMessages(messages: readonly Message[], model: Model): readonly object[] }>(K + "openai-remote-convert.js");
		const messages = engine.module<{ convertToLlm(messages: readonly Message[]): readonly Message[] }>(CORE + "messages.js");
		const session = engine.module<{ buildSessionContext(entries: readonly Entry[]): { messages: readonly Message[] }; inheritSessionContextEntryId(derived: Message, source: Message): Message }>(CORE + "session-manager.js");
		const estimates = engine.module<{ estimateTokens(message: Message): number }>(CORE + "compaction/compaction.js");
		const keep = scenario.whole ? entries.slice(-2).reduce((sum, entry) => sum + (entry.message ? estimates.estimateTokens(entry.message) : 0), 0) : scenario.keep ?? 8192;
		const converter = engine.module<{ convertResponsesMessages(model: Model, context: object, providers: Set<string>, options?: object): readonly object[] }>("@earendil-works/pi-ai/dist/api/openai-responses-shared.js");
		const originEvents: object[] = [];
		const encrypted = { type: scenario.remote === "websocket" ? "context_compaction" : "compaction", encrypted_content: OPAQUE.repeat(scenario.envelopeRepeats ?? 1) };
		const stream = (requested: Model, request: { readonly messages: readonly Message[] }, options: { readonly streamKind?: string; readonly onPayload?: (payload: object, model: Model) => Promise<object> }) => {
			const result = (async () => {
				const isRemote = scenario.remote && request.messages.length === 0;
				if (isRemote) remoteDispatches++; else textDispatches++;
				const payload = await options.onPayload?.({ model: requested.id, input: native.convertPendingMessages(request.messages, requested) }, requested);
				requests.push({ model: requested, messages: structuredClone(request.messages), purpose: options.streamKind, payload });
				if (isRemote) return { ...assistant("", 20, requested), ...(scenario.observed ? { responseModel: "public-observed-model" } : {}),
					content: scenario.remoteFailure === "malformed" ? [] : [{ type: "providerNative", raw: encrypted }] };
				return { ...assistant(scenario.response ?? `<task-intent>${ANCHOR}</task-intent><summary>Current action: ${DIRECTION}\nCompleted answer-local restriction: ${LOCAL}</summary>`, 20, requested),
					stopReason: scenario.stop ?? "stop" };
			})();
			return { result: () => result, async *[Symbol.asyncIterator]() { yield { type: "done", message: await result }; } };
		};
		let geometry: object | undefined;
		const outcome = await execute(engine, entries, {
			model: finalModel, keep,
			pending: scenario.pending ? { role: "user", content: "PUBLIC_PENDING_75 " + "public pending ".repeat(scenario.pendingRepeats ?? 1), timestamp: 30 } : undefined,
			produce: async (preparation, branch) => {
				geometry = { split: preparation.isSplitTurn, keep, messages: preparation.messagesToSummarize.length, prefix: preparation.turnPrefixMessages.length,
					firstKeptEntryId: preparation.firstKeptEntryId, hasPrevious: Boolean(preparation.previousSummary) };
				const context = {
					model, getCompactionModel: () => model, getCompactionSettings: () => preparation.settings,
					getSystemPrompt: () => "Public software fixture.", serviceTier: undefined,
					sessionManager: { getSessionId: () => "public-session" },
					modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, ambient: true, headers: { ["author" + "ization"]: ["Bearer", "public"].join(" "), "chatgpt-account-id": "public-account" } }),
						modelRuntime: { prepareRequest: async () => ({ model, options: {} }), stream } },
					prepareProviderRequest: async (input: readonly Message[]) => ({ messages: scenario.alteredSource ? input.map((message, index) =>
						index === 0 && message.role === "user" ? session.inheritSessionContextEntryId({ ...message, content: "PUBLIC_TRANSFORMED_77" }, message) : message) : input,
						transformHeaders: identity, transformPayload: async (payload: object) => payload }),
				};
				if (scenario.remote) {
					const result = await remote.runOpenAiRemoteCompaction(context, { preparation, branchEntries: branch, reason: "manual", requestId: "public-request", signal: new AbortController().signal },
						(event) => originEvents.push(event), { streamRunner: stream, fetch: async (_url: string, options: { readonly body: string }) => {
							remoteDispatches++;
							if (scenario.remoteFailure === "timeout") { fireRemoteTimeout(); throw new DOMException("public-timeout", "AbortError"); }
							const request: { readonly input: readonly object[] } = JSON.parse(options.body);
							const retained = scenario.unprovenRetained ? [{ type: "message", role: "user", id: "msg_public_other",
								content: [{ type: "input_text", text: ANCHOR }] }] : scenario.retained ? request.input.slice(-1) : [];
							return new Response(JSON.stringify(scenario.remoteFailure === "malformed" ? {} : {
								object: "response.compaction", id: "public-response", created_at: 1, output: [...retained, encrypted],
								...(scenario.observed ? { model: "public-observed-model" } : {}),
							}), { status: scenario.remoteFailure === "quota" ? 429 : 200 });
						} });
					switch (result.status) {
						case "accepted": return result.compaction;
						case "ineligible": break;
						case "failed": throw Object.assign(new Error("public-terminal-remote"), { failure: result.failure });
						default: { const exhaustive: never = result; throw exhaustive; }
					}
				}
				return generator.runExtensionCompaction(context, { model, contextWindow: model.contextWindow, preparation,
					branchEntries: branch, promptVariant: scenario.variant ?? generator.getPromptVariant({ preparation, reason: "manual" }),
					origin: "core-route", systemPrompt: "Public software fixture." }, new AbortController().signal);
			},
		});
		const llm = messages.convertToLlm(outcome.after);
		let payload: { readonly input: readonly object[] } = { input: native.convertPendingMessages(llm, model) };
		if (outcome.accepted && scenario.remote) {
			const reopened = structuredClone(entries);
			const persisted = session.buildSessionContext(reopened).messages;
			const marked = remote.markOpenAiRemoteReplayBoundary([...persisted, ...outcome.after.slice(persisted.length)], { model, branchEntries: reopened });
			const input = converter.convertResponsesMessages(model, { messages: messages.convertToLlm(marked) }, new Set(["openai", "chatgpt-subscription"]));
			const rewritten = remote.rewriteOpenAiPayloadWithRemoteCompaction({ model: model.id, input }, { model, branchEntries: reopened, origin: outcome.result?.details.origin });
			if (!rewritten) throw new Error("public-actual-rewrite-missing");
			payload = rewritten;
		}
		engine.check();
		const result = { ...outcome, llm, payload, requests, geometry, remoteDispatches, textDispatches, originEvents, encrypted };
		observations.push({ scenario: { ...scenario, entries: undefined, response: scenario.response ? "synthetic-candidate" : undefined }, accepted: outcome.accepted, failure: outcome.failure,
			geometry, remoteDispatches, textDispatches, storedCompactions: entries.filter((entry) => entry.type === "compaction").length,
			payloadItemCount: payload.input.length, protectionBytes: outcome.result ? Buffer.byteLength(outcome.result.summary) : 0, counts: outcome.counts });
		return result;
	} };
}
export type Modules = Awaited<ReturnType<typeof load>>;
