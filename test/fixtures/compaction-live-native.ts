import { EventEmitter } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { factPresence, firstAnswerProof, FOLLOWUP, LiveBudget, requireLive, selectLiveAccount, selectLiveModel, type LiveDriver } from "./compaction-live.ts";
import type { Inspection, OriginalLiveDriver } from "./compaction-live-original.ts";
import { assistantMetadata, jsonlRecords, LiveObserver, nativeItemHashes, record, safeModel } from "./compaction-live-boundaries.ts";
import { sha256 } from "./engine-compaction-package-provenance.ts";

export interface NativeInput {
	readonly dist: string;
	readonly temp: string;
	readonly sharedAuthPath: string;
	readonly budget: LiveBudget;
	readonly observer: LiveObserver;
	readonly signal: AbortSignal;
	readonly report: Record<string, unknown>;
	/** Offline tests replace only the native provider boundary, never AgentSession or RPC. */
	readonly configureModels?: (runtime: {
		getModels(provider: string): readonly Record<string, unknown>[];
		registerNativeProvider(provider: object): Promise<void>;
	}) => Promise<void>;
}
/** Native credential normalization and refresh stay in memory, never in the shared file. */
export async function loadLiveCredentials(dist: string, path: string, provider: string, label?: string) {
	const { AuthStorage } = await import(`${dist}/core/auth-storage.js`);
	const credentials = AuthStorage.inMemory(JSON.parse(readFileSync(path, "utf8")));
	if (label !== undefined) {
		const slots: { name: string; displayName?: string }[] = credentials.listSlots(provider);
		const selected = selectLiveAccount(slots, label);
		for (const slot of slots) {
			if (slot.name !== selected.name) credentials.removeSlot(provider, slot.name);
		}
		const remaining: { name: string }[] = credentials.listSlots(provider);
		requireLive(remaining.length === 1 && remaining[0]?.name === selected.name, "account_isolation_failed");
	}
	requireLive(credentials.getStoragePath() === undefined, "shared_auth_write_boundary");
	return credentials;
}
/** The same exported CLI factory, AgentSession and RPC connection used by the real engine. */
export async function createNativeDriver(input: NativeInput): Promise<LiveDriver & OriginalLiveDriver> {
	const { dist, temp, sharedAuthPath, budget, observer, signal, report } = input;
	const core = `${dist}/core`;
	const { ModelRuntime } = await import(`${core}/model-runtime.js`);
	const { SessionManager } = await import(`${core}/session-manager.js`);
	const { createAgentSessionRuntime } = await import(`${core}/agent-session-runtime.js`);
	const { createCliRuntimeFactory } = await import(`${dist}/main.js`);
	const { parseArgs } = await import(`${dist}/cli/args.js`);
	const { createRpcConnectionHandler } = await import(`${dist}/modes/rpc/connection-handler.js`);
	const { estimateTokens, prepareCompaction } = await import(`${core}/compaction/compaction.js`);
	const { resolvePromptSurface } = await import(`${core}/dynamic-prompt/build.js`);
	const original357 = budget.options.scenario === "original357";
	const renderProtectedOriginal: ((stored: unknown) => string) | undefined = original357
		? (await import(`${core}/extensions/builtin/compaction/task-intent.js`)).renderProtectedOriginal : undefined;
	const catalog = await import(Bun.resolveSync("@earendil-works/pi-ai/providers/all", core));
	const agentDir = join(temp, "agent");
	mkdirSync(agentDir, { recursive: true });
	mkdirSync(join(temp, "sessions"));
	// Only isolated files are written. The shared credential file is a read-only input.
	writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: {},
		// 5.1.51 (original357's candidate) registers one more builtin extension provider.
		disabledProviders: [...catalog.builtinProviders().map((p: { id: string }) => p.id), "anthropic-subscription", "cursor-cli-oauth",
			...(original357 ? ["vertex-garden"] : [])]
			.filter((id: string) => id !== budget.options.provider) }));
	writeFileSync(join(agentDir, "settings.json"), JSON.stringify({
		// original357 has no budget for filler turns: keep only the newest reply so the receipted request is summarized,
		// and switch off proactive compaction so only the two manual compactions can send a summary request.
		compaction: { model: "auto", speculativeEnabled: false, idleCompactionEnabled: false, ...(original357 ? { keepRecentTokens: 1, enabled: false } : {}) },
		snapshot: false,
	}));
	const credentials = await loadLiveCredentials(dist, sharedAuthPath, budget.options.provider, budget.options.accountLabel);
	report.authSelection = { explicitRequestedAccount: budget.options.accountLabel !== undefined, memoryOnly: true,
		availableSlots: credentials.listSlots(budget.options.provider).length };
	const modelRuntime = await ModelRuntime.create({
		credentials, modelsPath: join(agentDir, "models.json"), agentDir,
		allowModelNetwork: false, refreshOnCreate: false, signal,
	});
	const authLane = budget.options.provider === "anthropic-subscription"
		? await import(`${core}/extensions/builtin/anthropic-subscription/auth-lane.js`) : undefined;
	// Managed SDK lanes otherwise reopen getAgentDir()/auth.json, which is intentionally isolated.
	// Reuse the runtime's existing store API; never copy a credential into the temporary home.
	authLane?.overrideAuthLaneBoundary({ createStore: () => modelRuntime.authStorage });
	await input.configureModels?.(modelRuntime);
	// Guard each runtime operation before its native implementation, not each RPC command.
	for (const method of ["stream", "streamSimple"] as const) {
		const original = modelRuntime[method].bind(modelRuntime);
		modelRuntime[method] = (requestModel: { provider: string }, context: unknown, options: Record<string, unknown> = {}) => {
			budget.dispatch(requestModel.provider);
			const settings = { ...options, signal: options.signal instanceof AbortSignal
				? AbortSignal.any([options.signal, signal]) : signal };
			// SSE gives GPT a real HTTP-start boundary, including SDK retries; output caps stay unchanged.
			const result = original(requestModel, context, budget.options.provider === "chatgpt-subscription" ? { ...settings, transport: "sse" } : settings);
			if (options.streamKind === "auxiliary") {
				void result.result().then((message: Record<string, unknown>) => {
					if (original357) observer.usage(message.usage);
					report.summaryResponse = { stopReason: message.stopReason, observedModel: safeModel(message.responseModel),
						diagnostic: assistantMetadata(message),
						refused: record(message.stopDetails ?? {}).type === "refusal",
						hasToolCall: Array.isArray(message.content) && message.content.some((block) => record(block).type === "toolCall") };
				}, () => { report.summaryResponse = { failed: true }; });
			}
			return result;
		};
	}
	const parsed = parseArgs(["--mode", "rpc",
		"--no-extensions", "--no-skills", "--no-context-files",
		"--no-prompt-templates", "--no-themes", "--no-tools"]);
	requireLive(parsed.diagnostics.length === 0, "native_cli_arguments");
	const factory = createCliRuntimeFactory({ parsed, cwd: temp, agentDir, appMode: "rpc" }, { modelRuntime });
	const manager = SessionManager.create(temp, join(temp, "sessions"));
	const runtime = await createAgentSessionRuntime(factory, { cwd: temp, agentDir, sessionManager: manager,
		launchProfile: { cwd: temp, promptSurface: "app", autoTitle: false, retryFallback: { modelFallback: false, fallbackChains: {} } } });
	// Builtin extensions register the subscription lane during the actual CLI factory.
	// Resolve its currently available model only after that registration.
	const events = new EventEmitter();
	let sequence = 0;
	let accepted = false;
	let originalPrefix = "";
	let originalRecords: { id: string; text: string }[] = [];
	let originalMemoryRecords: { id: string; text: string }[] = [];
	let compactResult: Record<string, unknown> = {};
	let inspection: Inspection | undefined;
	const handler = createRpcConnectionHandler(runtime, {
		writeRaw(chunk: string) {
			for (const line of chunk.split("\n").filter(Boolean)) {
				const event = record(JSON.parse(line));
				if (event.type === "compaction_end" && event.accepted === true) accepted = true;
				events.emit("rpc", event);
			}
		},
		waitForBackpressure: async () => {},
	});
	const until = (predicate: (event: Record<string, unknown>) => boolean) => {
		const result = Promise.withResolvers<Record<string, unknown>>();
		const onEvent = (event: Record<string, unknown>) => { if (predicate(event)) { clean(); result.resolve(event); } };
		const onAbort = () => { clean(); result.reject(signal.reason); };
		const clean = () => { events.off("rpc", onEvent); signal.removeEventListener("abort", onAbort); };
		events.on("rpc", onEvent);
		signal.addEventListener("abort", onAbort, { once: true });
		if (signal.aborted) onAbort();
		// Register the rejection handler before an RPC can synchronously fail.
		void result.promise.catch(() => {});
		return { promise: result.promise, clean };
	};
	const command = async (type: string, params: Record<string, unknown> = {}) => {
		budget.check();
		const id = `public-live-${++sequence}`;
		const response = until((event) => event.type === "response" && event.id === id);
		try {
			await handler.handleInputLine(JSON.stringify({ id, type, ...params }));
			const value = await response.promise;
			if (!value.success) report.rpcDiagnostic = assistantMetadata({ stopReason: "error", errorMessage: value.error });
			requireLive(value.success, "native_rpc_failure");
			return value.data;
		} finally { response.clean(); }
	};
	const sessionFile = (): string => {
		const file: string | undefined = manager.getSessionFile();
		requireLive(file, "session_file_missing");
		return file;
	};
	const estimateActive = (): number => runtime.session.messages.reduce((sum: number, message: unknown) => sum + estimateTokens(message), 0);
	const close = async () => {
		observer.abort();
		try { await handler.dispose(); report.nativeDisposed = true; }
		finally {
			events.removeAllListeners();
			authLane?.resetAuthLaneBoundary();
			await observer.close();
		}
	};
	try {
		await handler.ready;
		requireLive(!runtime.diagnostics.some((d: { type: string }) => d.type === "error"), "native_runtime_diagnostics");
		const available: { id: string; provider: string; contextWindow: number }[] = await modelRuntime.getAvailable(budget.options.provider, { signal });
		const models = available.filter((model) => model.provider === budget.options.provider);
		const model = selectLiveModel(models, budget.options.provider);
		requireLive(model, "no_available_provider_model");
		requireLive(modelRuntime.getModels().every((m: { provider: string }) => m.provider === budget.options.provider), "registry_provider_boundary");
		await command("set_model", { provider: model.provider, modelId: model.id });
		report.requestedModel = model.id;
		report.contextWindow = model.contextWindow;
		report.otherProviderModels = 0;
		report.promptSurface = runtime.launchProfile?.promptSurface ?? resolvePromptSurface(process.env);
		report.systemPromptSha256 = sha256(runtime.session.systemPrompt);
		report.followupSha256 = sha256(FOLLOWUP);
	} catch (error) { await close(); throw error; }
	return {
		async prompt(text, params = {}) {
			const ended = until((event) => event.type === "agent_end");
			try {
				await command("prompt", { message: text, ...params });
				await ended.promise;
				await Promise.all(handler.pendingPrompts());
				const messages: Record<string, unknown>[] = runtime.session.messages;
				const assistant = messages.filter((message) => message.role === "assistant").at(-1);
				report.lastAssistantDiagnostic = assistantMetadata(assistant);
				if (original357) observer.usage(assistant?.usage);
				requireLive(assistant?.stopReason === "stop", "assistant_not_normal_stop");
				observer.observeModel(assistant.responseModel);
				report.lastAssistantStop = assistant.stopReason;
				requireLive(Array.isArray(assistant.content), "assistant_content");
				const answer = assistant.content.map((block: unknown) => record(block)).filter((block) => block.type === "text").map((block) => block.text).join("\n");
				if (observer.phase === "continuation") report.firstAnswerProof = firstAnswerProof(answer);
				return answer;
			} finally { ended.clean(); }
		},
		prepare() {
			observer.phase = "compact";
			delete report.summaryResponse;
			originalPrefix = readFileSync(sessionFile(), "utf8");
			const entries: { id: string }[] = manager.getBranch();
			originalMemoryRecords = entries.map((entry) => ({ id: entry.id, text: JSON.stringify(entry) }));
			originalRecords = [...jsonlRecords(originalPrefix)].map(([id, text]) => ({ id, text }));
			const preparation = prepareCompaction(entries, runtime.services.settingsManager.getCompactionSettings(runtime.session.model));
			requireLive(preparation, "history_not_compactable");
			const index = entries.findIndex((entry) => entry.id === preparation.firstKeptEntryId);
			requireLive(index >= 0, "retained_entry_missing");
			report.activeBefore = estimateActive();
			const summarized = [...preparation.messagesToSummarize, ...(preparation.turnPrefixMessages ?? [])];
			inspection = { summarized, retained: entries.slice(index),
				inputTokens: summarized.reduce((sum: number, message: unknown) => sum + estimateTokens(message), 0) };
			const proof = { summarizedFacts: factPresence(preparation.messagesToSummarize),
				retainedFacts: factPresence(entries.slice(index)),
				inputTokens: preparation.messagesToSummarize.reduce((sum: number, message: unknown) => sum + estimateTokens(message), 0) };
			report.preparation = proof;
			return proof;
		},
		async compact() {
			compactResult = record(await command("compact"));
			const details = record(compactResult.details);
			report.compaction = { schema: details.schema ?? null, route: details.route ?? details.mode ?? "core",
				accepted, requestedModel: safeModel(details.requestedModel ?? details.modelId),
				observedModel: safeModel(details.observedModel), summaryFacts: factPresence(compactResult.summary) };
			requireLive(accepted, "compaction_not_accepted");
			requireLive(details.schema !== "senpi.compaction.deterministic-fallback.v1", "deterministic_not_live");
			if (details.mode !== "openai-remote") {
				const response = record(report.summaryResponse);
				requireLive(response.stopReason === "stop" && response.refused === false && response.hasToolCall === false, "summary_not_normal_stop");
			}
			report.compactionOriginalPrefixPreserved = readFileSync(sessionFile(), "utf8").startsWith(originalPrefix);
			const persisted = jsonlRecords(readFileSync(sessionFile(), "utf8"));
			report.compactionOriginalRecordsPreserved = originalRecords.every(({ id, text }) => persisted.get(id) === text);
			report.materializedLookupDiagnostics = originalMemoryRecords.map(({ id, text }) => {
				const value = manager.getEntry(id);
				const current = JSON.stringify(value);
				const before = record(JSON.parse(text));
				const after = current === undefined ? {} : record(JSON.parse(current));
				return { id, present: value !== undefined,
					equalJsonValues: isDeepStrictEqual(before, after),
					changedFields: [...new Set([...Object.keys(before), ...Object.keys(after)])]
						.filter((key) => !isDeepStrictEqual(before[key], after[key])) };
			});
			requireLive(report.compactionOriginalPrefixPreserved && report.compactionOriginalRecordsPreserved, "compaction_original_records_changed");
			report.activeAfter = estimateActive();
			observer.phase = "continuation";
		},
		verify() {
			const details = record(compactResult.details);
			const native = details.mode === "openai-remote";
			requireLive(native || factPresence(compactResult.summary).every(Boolean), "summary_protection_missing");
			const next = observer.payloads.filter((row) => row.phase === "continuation");
			requireLive(next.length > 0 && next.some((row) => row.facts.every(Boolean)), "next_real_payload_protection_missing");
			requireLive(next.some((row) => row.containsCurrentFollowup), "next_real_payload_missing_followup");
			requireLive(budget.options.provider !== "anthropic-subscription" || observer.sdkHttp > 0, "sdk_http_not_observed");
			const prefixPreserved = readFileSync(sessionFile(), "utf8").startsWith(originalPrefix);
			const persisted = jsonlRecords(readFileSync(sessionFile(), "utf8"));
			const perId = originalRecords.map(({ id, text }) => ({ id, sha256: sha256(text), unchanged: persisted.get(id) === text }));
			requireLive(prefixPreserved && perId.every((row) => row.unchanged), "original_records_changed");
			report.originalPrefix = { sha256: sha256(originalPrefix), bytes: Buffer.byteLength(originalPrefix), preserved: prefixPreserved };
			report.records = perId;
			report.firstAnswerExact = true;
			if (native) {
				const hashes = nativeItemHashes(details.replacementInput);
				const envelopeForwarded = hashes.length > 0 && next.some((row) =>
					hashes.every((hash) => row.nativeItemHashes.includes(hash)));
				requireLive(envelopeForwarded && details.provider === budget.options.provider &&
					details.origin && observer.gptAccountBinding === true, "native_envelope_provenance");
				report.nativeEnvelope = { opaque: true, schema: details.schema, envelopeForwarded,
					sameProvider: true, sameAccountOnActualNextRequest: true, provenancePresent: true };
			} else report.nativeEnvelope = null;
		},
		inspect() {
			requireLive(inspection, "history_not_compactable");
			return inspection;
		},
		entries() {
			return readFileSync(sessionFile(), "utf8").trimEnd().split("\n").map((line) => record(JSON.parse(line)));
		},
		render(stored) {
			requireLive(renderProtectedOriginal, "scenario_render_unavailable");
			return renderProtectedOriginal(stored);
		},
		close,
	};
}
