import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { loadLiveCredentials } from "./compaction-live-native.ts";

type ObjectValue = Record<string, unknown>;
export interface ProbeContext {
	sessionSettings: {
		getRetryFallbackSettings(): { modelFallback: boolean };
		setModelFallbackEnabled(enabled: boolean): Promise<void>;
	};
}
interface ProbeExtension {
	registerProvider(id: string, config: ObjectValue): void;
	on(name: "before_provider_request", handler: (event: { model?: { api?: string }; payload: unknown }, context: ProbeContext) => unknown): void;
	rpc: { emit(name: string, data: ObjectValue): void };
}

function object(value: unknown): ObjectValue {
	const isRecord = (input: unknown): input is ObjectValue =>
		typeof input === "object" && input !== null && !Array.isArray(input);
	if (!isRecord(value)) throw new Error("probe_payload_invalid");
	return value;
}

/** Test-only authentication injection. The stream, usage and timing are the candidate's real implementation. */
export default async function liveProvider(pi: ProbeExtension): Promise<void> {
	const engine = process.env.ZGW_TPS_CANDIDATE;
	const sharedAuth = process.env.ZGW_TPS_SHARED_AUTH;
	if (!engine || !sharedAuth || process.env.ZGW_TPS_LIVE !== "1") throw new Error("explicit_live_probe_required");
	const base = join(engine, "node_modules/@code-yeongyu/senpi/dist/core");
	const native = (file: string) => import(pathToFileURL(join(base, file)).href);
	const credentials = await loadLiveCredentials(join(base, ".."), sharedAuth, "anthropic-subscription");
	const stored = await credentials.read("anthropic-subscription");
	if (!stored || stored.type !== "oauth") throw new Error("subscription_credentials_unavailable");
	const lane = await native("extensions/builtin/anthropic-subscription/auth-lane.js");
	const accounts = await native("extensions/builtin/anthropic-subscription/accounts.js");
	const managed = accounts.listAccounts(stored, () => undefined);
	if (managed.length === 0) throw new Error("subscription_managed_accounts_unavailable");
	const claude = await native("extensions/builtin/anthropic-subscription/stream.js");
	const context = await native("extensions/builtin/provider-context.js");
	const catalog = await native("extensions/builtin/anthropic-subscription/index.js");
	const sdk = await native("extensions/builtin/anthropic-subscription/sdk-boundary.js");
	await sdk.loadClaudeAgentSdk();
	const boundary = sdk.getSdkBoundary();
	let queries = 0;
	sdk.overrideSdkBoundary({
		query: (input: { prompt: unknown; options: ObjectValue }) => {
			if (++queries > 1) throw new Error("live_probe_query_budget_exceeded");
			const options = object(input.options);
			const capped = { ...options, maxTurns: 1, tools: [], allowedTools: [], thinking: { type: "disabled" },
				env: { ...object(options.env ?? {}), CLAUDE_CODE_MAX_OUTPUT_TOKENS: "512" } };
			pi.rpc.emit("zgw.tps_probe_budget", { queries, maxOutputTokens: 512, maxTurns: 1, tools: 0, thinking: "disabled" });
			if (process.env.ZGW_TPS_PROBE_OFFLINE === "1") throw new Error("TPS_OFFLINE_QUERY_REACHED");
			return boundary.query({ ...input, options: capped });
		},
	});
	let storeReads = 0;
	lane.overrideAuthLaneBoundary({
		createStore: () => {
			pi.rpc.emit("zgw.tps_probe_auth_store", { reads: ++storeReads, memoryOnly: credentials.getStoragePath() === undefined });
			return credentials;
		},
		env: () => process.env, getAgentDir: () => process.env.SENPI_CODING_AGENT_DIR,
	});
	pi.registerProvider("anthropic-subscription", {
		api: "claude-sdk-oauth", baseUrl: "claude-sdk-oauth",
		// Only the registry boundary uses this public sentinel. The real SDK lane
		// resolves the authenticated subscription from the native in-memory store.
		apiKey: "tps-subscription-boundary",
		models: catalog.anthropicSubscriptionModels(),
		streamSimple: (model: unknown, value: unknown, options: unknown) => {
			pi.rpc.emit("zgw.tps_probe_stream", { owner: "tps_probe", managedAccounts: managed.length });
			const supplied = object(options);
			const deadline = AbortSignal.timeout(120_000);
			const signal = supplied.signal instanceof AbortSignal ? AbortSignal.any([supplied.signal, deadline]) : deadline;
			return claude.streamAnthropicSubscription(model, context.toBuiltinProviderContext(value),
				{ ...supplied, signal, maxTokens: 512, timeoutMs: 120_000, maxRetries: 0 });
		},
	});
	let requests = 0;
	pi.on("before_provider_request", async (event, ctx) => {
		if (ctx.sessionSettings.getRetryFallbackSettings().modelFallback) {
			await ctx.sessionSettings.setModelFallbackEnabled(false);
		}
		if (event.model?.api !== "claude-sdk-oauth") return;
		if (++requests > 1) throw new Error("live_probe_request_budget_exceeded");
		const payload = object(event.payload);
		return { ...payload, maxTurns: 1, env: { ...object(payload.env ?? {}), CLAUDE_CODE_MAX_OUTPUT_TOKENS: "512" } };
	});
}
