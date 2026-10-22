import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { bindCandidate } from "./compaction-live-candidate.ts";
import { LiveObserver, record } from "./compaction-live-boundaries.ts";
import { createNativeDriver, loadLiveCredentials } from "./compaction-live-native.ts";
import { FACTS, LiveBudget, LiveFailure, ORIGINAL, parseLiveArgs, requireLive, runLiveSequence } from "./compaction-live.ts";

/** Offline-only native factory integration. Synthetic provider callbacks never reach an SDK. */
export async function proveNativeOffline(limit?: "dispatch" | "query"): Promise<Record<string, unknown>> {
	const bin = process.env.ZGW_OMO_BIN;
	requireLive(bin, "offline_candidate_required");
	const { candidate, dist, receipt } = await bindCandidate(bin);
	const temp = mkdtempSync(join(tmpdir(), "zgw-mutant-live-native-"));
	const cwd = process.cwd();
	const env = { ...process.env };
	const realFetch = globalThis.fetch;
	let networkAttempts = 0, providerStarts = 0;
	const report: Record<string, unknown> = { offline: true, semanticLiveEvidence: false, candidate: receipt };
	const options = parseLiveArgs(["--provider", "chatgpt-subscription", "--max-dispatches", "6", "--max-queries", "6",
		"--deadline-ms", "360000", "--max-input-tokens", "120000", "--evidence-dir", "offline",
		"--account-label", "public-selected"], bin);
	const budget = new LiveBudget({ ...options, ...(limit === "dispatch" ? { maxDispatches: 1 } : limit === "query" ? { maxQueries: 1 } : {}) });
	const observer = new LiveObserver(budget);
	const controller = new AbortController();
	const deadline = setTimeout(() => controller.abort(new Error("offline_deadline")), 60000);
	try {
		process.chdir(temp);
		Object.assign(process.env, { HOME: join(temp, "home"), OMO_CODING_AGENT_DIR: join(temp, "agent"),
			SENPI_CODING_AGENT_DIR: join(temp, "agent"), OMO_OFFLINE: "1", SENPI_OFFLINE: "1", SENPI_PROMPT_SURFACE: "terminal" });
		mkdirSync(join(temp, "home"));
		globalThis.fetch = Object.assign(async () => { networkAttempts++; throw new Error("offline_network_forbidden"); },
			{ preconnect: realFetch.preconnect });
		const { createAssistantMessageEventStream } = await import(join(candidate, "node_modules/@earendil-works/pi-ai/dist/utils/event-stream.js"));
		const authPath = join(temp, "public-auth.json");
		const expires = Date.now() + 3600000;
		const authSource = JSON.stringify({ "chatgpt-subscription": {
			type: "oauth", access: "public-default", refresh: "public-default-refresh", expires,
			accounts: [
				{ name: "default", displayName: "public-other", access: "public-default", refresh: "public-default-refresh", expires },
				{ name: "selected", displayName: "public-selected", access: "public-selected", refresh: "public-selected-refresh", expires },
			],
		} });
		writeFileSync(authPath, authSource);
		const credentials = await loadLiveCredentials(dist, authPath, options.provider, options.accountLabel);
		requireLive(credentials.getStoragePath() === undefined &&
			credentials.listSlots(options.provider).length === 1 &&
			credentials.get(options.provider).access === "public-selected", "offline_account_selection_failed");
		credentials.setSlot(options.provider, { name: "selected", access: "public-refreshed", refresh: "public-refresh", expires });
		requireLive(readFileSync(authPath, "utf8") === authSource, "offline_shared_auth_changed");
		report.authIsolation = { selectedNonDefault: true, memoryUpdateLeavesSourceUnchanged: true };
		// The synthetic provider below implements API-key auth, not the real provider's OAuth resolver.
		const providerAuthPath = join(temp, "public-provider-auth.json");
		const providerAuthSource = JSON.stringify({ "chatgpt-subscription": {
			type: "api_key", key: "public-default",
			accounts: [
				{ name: "default", displayName: "public-other", key: "public-default" },
				{ name: "selected", displayName: "public-selected", key: "public-selected" },
			],
		} });
		writeFileSync(providerAuthPath, providerAuthSource);
		observer.phase = "history";
		const driver = await createNativeDriver({ dist, temp, sharedAuthPath: providerAuthPath,
			budget, observer, signal: controller.signal, report,
			async configureModels(runtime) {
				const original = runtime.getModels("chatgpt-subscription").find((model) =>
					typeof model.id === "string" && /^gpt-.*-luna$/.test(model.id));
				requireLive(original, "offline_registry_empty");
				// Preserve the registry window and output cap. Use a synthetic API to test local/text compaction offline.
				const model = { ...original, api: "openai-completions" };
				const stream = (selected: Record<string, unknown>, context: unknown, streamOptions: {
					onPayload?: (body: unknown, model: unknown) => unknown;
				} = {}) => {
					const result = createAssistantMessageEventStream();
					void (async () => {
						budget.query();
						providerStarts++;
						const body = { model: selected.id, messages: context };
						await streamOptions.onPayload?.(body, selected);
						observer.payload(body, "offline-native-provider");
						const text = observer.phase === "compact" ? `<summary>${ORIGINAL}</summary>`
							: observer.phase === "continuation" ? JSON.stringify(FACTS) : "ACK";
						const message = { role: "assistant", content: [{ type: "text", text }], api: model.api,
							provider: "chatgpt-subscription", model: selected.id, stopReason: "stop", timestamp: Date.now(),
							usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 20,
								cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
						result.push({ type: "done", reason: "stop", message });
						result.end(message);
					})().catch((error: unknown) => result.fail(error));
					return result;
				};
				await runtime.registerNativeProvider({ id: "chatgpt-subscription", name: "Public offline provider",
					getModels: () => [model], auth: { apiKey: { resolve: async () => ({ auth: {}, source: "public offline fixture" }) } },
					stream, streamSimple: stream });
			},
		});
		try {
			await runLiveSequence(driver, budget);
			requireLive(!limit, "offline_exhaustion_not_enforced");
		} catch (error) {
			if (!limit || budget.exhausted !== limit || !(error instanceof LiveFailure)) throw error;
			report.expectedFailure = `${limit}_budget`;
			report.nativeFailureCode = error.code;
		}
		requireLive(networkAttempts === 0 && providerStarts === (limit ? 1 : 5) && report.nativeDisposed, "offline_assertions_failed");
		requireLive(report.promptSurface === "app", "offline_prompt_surface");
		requireLive(!JSON.stringify(report).includes("public-selected"), "offline_account_label_exposed");
		requireLive(readFileSync(authPath, "utf8") === authSource, "offline_shared_auth_changed");
		requireLive(readFileSync(providerAuthPath, "utf8") === providerAuthSource, "offline_shared_auth_changed");
		return { ...report, networkAttempts, realProviderRequests: 0, providerStarts,
			dispatches: budget.dispatches, queries: budget.queries, payloads: observer.payloads,
			semanticLiveEvidence: false, cleanup: "native handler disposed, observer closed, temporary root removed in finally" };
	} finally {
		clearTimeout(deadline);
		await observer.close();
		globalThis.fetch = realFetch;
		process.chdir(cwd);
		for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
		Object.assign(process.env, env);
		rmSync(temp, { recursive: true, force: true });
	}
}
async function proveClaudeBoundaryOffline(): Promise<Record<string, unknown>> {
	const bin = process.env.ZGW_OMO_BIN;
	requireLive(bin, "offline_candidate_required");
	const candidate = dirname(dirname(dirname(dirname(realpathSync(bin)))));
	const core = join(candidate, "node_modules/@code-yeongyu/senpi/dist/core");
	const boundary = await import(`${core}/extensions/builtin/anthropic-subscription/sdk-boundary.js`);
	const realFetch = globalThis.fetch;
	let starts = 0, closed = 0, forwarded = 0;
	let sdkEnvironment: Record<string, unknown> = {};
	const options = parseLiveArgs(["--provider", "anthropic-subscription", "--max-dispatches", "6", "--max-queries", "1",
		"--deadline-ms", "360000", "--max-input-tokens", "120000", "--evidence-dir", "offline"], bin);
	const budget = new LiveBudget(options, () => 0);
	globalThis.fetch = Object.assign(async () => { forwarded++; return Response.json({ public: true }); },
		{ preconnect: realFetch.preconnect });
	const observer = new LiveObserver(budget);
	boundary.overrideSdkBoundary({ query(input: { options: Record<string, unknown> }) {
		starts++;
		requireLive(input.options.maxTurns === 17 && input.options.maxTokens === 901, "sdk_caps_changed");
		sdkEnvironment = record(input.options.env);
		return { close() { closed++; }, async *[Symbol.asyncIterator]() {} };
	} });
	try {
		await observer.installClaude(core);
		const input = { prompt: "public fixture", options: { model: "claude-sonnet-public", maxTurns: 17, maxTokens: 901 } };
		boundary.getSdkBoundary().query(input);
		let prevented = false;
		try { boundary.getSdkBoundary().query(input); }
		catch (error) { if (!(error instanceof LiveFailure) || error.code !== "query_budget") throw error; prevented = true; }
		requireLive(prevented && starts === 1, "sdk_query_exhaustion_failed");
		const origin = sdkEnvironment.ANTHROPIC_BASE_URL;
		requireLive(typeof origin === "string", "sdk_observer_origin_missing");
		// The only real network here is the owned loopback observer. Its upstream transport is synthetic.
		await realFetch(`${origin}/v1/messages`, { method: "POST", body: JSON.stringify({ model: "claude-haiku-public", messages: [] }) });
		requireLive(observer.sdkHttp === 1 && observer.sdkAuxiliaryHttp === 1 && forwarded === 1, "sdk_http_observation_failed");
		return { starts, exhaustedStartPrevented: true, outputCapsUnchanged: true,
			internalHttpObserved: observer.sdkHttp, auxiliaryHttpObserved: observer.sdkAuxiliaryHttp,
			realProviderRequests: 0, queryCloseExecuted: true };
	} finally {
		await observer.close();
		globalThis.fetch = realFetch;
		requireLive(closed === 1, "sdk_query_not_closed");
	}
}
if (import.meta.main) {
	const limit = process.env.ZGW_COMPACTION_LIVE_OFFLINE_LIMIT;
	requireLive(limit === undefined || limit === "dispatch" || limit === "query", "offline_limit_invalid");
	const report = await proveNativeOffline(limit);
	if (!limit) report.claudeBoundary = await proveClaudeBoundaryOffline();
	const evidence = process.env.ZGW_COMPACTION_LIVE_OFFLINE_EVIDENCE;
	if (evidence) writeFileSync(evidence, `${JSON.stringify(report, null, 2)}\n`);
	console.log(JSON.stringify({ offline: true, networkAttempts: report.networkAttempts, providerStarts: report.providerStarts,
		firstAnswerExact: report.firstAnswerExact, nativeDisposed: report.nativeDisposed }));
}
