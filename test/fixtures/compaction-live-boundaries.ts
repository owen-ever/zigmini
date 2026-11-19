import { factPresence, FOLLOWUP, LiveBudget, LiveFailure, requireLive } from "./compaction-live.ts";
import { regionCounts } from "./compaction-live-original.ts";
import { sha256 } from "./engine-compaction-package-provenance.ts";
import { zstdDecompressSync } from "node:zlib";

export function record(value: unknown): Record<string, unknown> {
	const isRecord = (input: unknown): input is Record<string, unknown> =>
		input !== null && typeof input === "object" && !Array.isArray(input);
	requireLive(isRecord(value), "invalid_native_record");
	return value;
}
export function safeModel(value: unknown): string | null {
	return typeof value === "string" && /^[a-zA-Z0-9_.:[\]-]{1,120}$/.test(value) ? value : null;
}
/** A finite diagnostic only; raw provider errors and assistant content are never returned. */
export function assistantMetadata(message: Record<string, unknown> | undefined) {
	const stops = ["stop", "length", "toolUse", "error", "aborted"] as const;
	const error = typeof message?.errorMessage === "string" ? message.errorMessage : "";
	const category = /401|unauthenticated|unauthorized|authentication|token.*expired/i.test(error) ? "authentication" :
		/429|rate.?limit|quota/i.test(error) ? "quota" :
		/403|forbidden|permission.*denied/i.test(error) ? "permission" :
		/model.*(?:not found|unavailable)|404/i.test(error) ? "model_unavailable" :
		/timeout|timed out/i.test(error) ? "timeout" :
		/context.*(?:length|limit|window)|prompt.*too long|too many tokens/i.test(error) ? "context_budget" :
		/max.?turns|turn.*limit/i.test(error) ? "turn_limit" :
		/ZlibError|decompress|parse.*JSON|JSON.*parse/i.test(error) ? "transport_decode" :
		/subprocess|process.*exit|SDK.*error/i.test(error) ? "sdk_process" :
		/400|bad request|invalid.*request|unsupported/i.test(error) ? "request_validation" : error ? "other" : null;
	return {
		present: message !== undefined,
		stopReason: stops.find((stop) => stop === message?.stopReason) ?? null,
		errorCategory: category,
		refused: message?.refused === true,
		contentBlocks: Array.isArray(message?.content) ? message.content.length : 0,
	};
}
export interface PayloadProof {
	readonly phase: string;
	readonly boundary: string;
	readonly model: string | null;
	readonly facts: readonly boolean[];
	readonly estimatedTokens: number;
	readonly nativeItemHashes: readonly string[];
	readonly containsCurrentFollowup: boolean;
	readonly regionCount?: number;
	readonly openCount?: number;
	readonly maxOutputTokens?: number | null;
}
export function nativeItemHashes(value: unknown): readonly string[] {
	if (!Array.isArray(value)) return [];
	return value.map(record).filter((item) => item.type === "compaction" || item.type === "context_compaction")
		.map((item) => sha256(JSON.stringify(item)));
}
export function jsonlRecords(text: string): ReadonlyMap<string, string> {
	const rows = text.trimEnd().split("\n").map((line) => {
		const entry = record(JSON.parse(line));
		requireLive(typeof entry.id === "string", "jsonl_record_id");
		return { id: entry.id, text: line };
	});
	requireLive(new Set(rows.map((row) => row.id)).size === rows.length, "duplicate_jsonl_id");
	return new Map(rows.map((row) => [row.id, row.text]));
}
/** No headers, credential values, raw prompts, summaries or replies enter these receipts. */
export class LiveObserver {
	phase = "setup";
	readonly payloads: PayloadProof[] = [];
	readonly observedModels = new Set<string>();
	readonly sdkStarts: { phase: string; model: string | null }[] = [];
	readonly sdkResults: { phase: string; subtype: string | null; failed: boolean; turns: number | null; errors: ReturnType<typeof assistantMetadata>[] }[] = [];
	readonly httpResponses: { phase: string; boundary: string; status: number; encoded: boolean; retryAfterSeconds: number | null }[] = [];
	sdkHttp = 0;
	sdkAuxiliaryHttp = 0;
	otherHttp = 0;
	gptAccountBinding: boolean | null = null;
	/** original357: the stored region every later request is counted against, and the question it must carry. */
	region: string | null = null;
	followupText: string = FOLLOWUP;
	/** original357: provider-reported input tokens (input + cache read + cache write) where a response reports usage. */
	providerInputTokens = 0;
	providerUsageReports = 0;
	private compactAccount: string | null = null;
	private readonly controller = new AbortController();
	private readonly originalFetch = globalThis.fetch;
	private server?: ReturnType<typeof Bun.serve>;
	private restoreSdk?: () => void;
	private readonly queries = new Set<{ close(): void }>();
	constructor(readonly budget: LiveBudget) {}
	private observeHttp(response: Response, boundary: string): void {
		const retry = response.headers.get("retry-after");
		const seconds = retry !== null && /^\d+(?:\.\d+)?$/.test(retry) ? Number(retry) : NaN;
		this.httpResponses.push({ phase: this.phase, boundary, status: response.status,
			encoded: response.headers.has("content-encoding"),
			retryAfterSeconds: Number.isFinite(seconds) && seconds <= 86400 ? seconds : null });
	}
	payload(body: unknown, boundary: string): void {
		const row = record(body);
		const text = JSON.stringify(row).replaceAll('\\"', '"');
		const estimatedTokens = Math.ceil(text.length / 4);
		if (this.phase === "compact") this.budget.input(estimatedTokens);
		this.budget.charge(estimatedTokens);
		const scenario = this.budget.options.scenario === "original357";
		const cap = [row.max_tokens, row.max_output_tokens].find((value) => typeof value === "number" && Number.isSafeInteger(value));
		this.payloads.push({ phase: this.phase, boundary, model: safeModel(row.model),
			facts: factPresence(text), estimatedTokens, nativeItemHashes: nativeItemHashes(row.input),
			containsCurrentFollowup: JSON.stringify(row).includes(JSON.stringify(this.followupText).slice(1, -1)),
			...(this.region === null ? {} : regionCounts(row, this.region)),
			...(scenario ? { maxOutputTokens: typeof cap === "number" ? cap : null } : {}) });
	}
	usage(value: unknown): void {
		if (value === null || typeof value !== "object") return;
		const usage = value as Record<string, unknown>;
		const parts = [usage.input, usage.cacheRead, usage.cacheWrite, usage.input_tokens]
			.filter((part): part is number => typeof part === "number" && Number.isSafeInteger(part) && part >= 0);
		if (parts.length === 0) return;
		this.providerUsageReports++;
		this.providerInputTokens += parts.reduce((sum, part) => sum + part, 0);
	}
	observeModel(value: unknown): void {
		const model = safeModel(value);
		if (model) this.observedModels.add(model);
	}
	/** All GPT response/compact HTTP starts, including retries, pass this real request boundary. */
	installGpt(): void {
		const observedFetch: typeof fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
			this.budget.check();
			const request = new Request(input, init);
			const url = new URL(request.url);
			if (/\/responses(?:\/compact)?$/.test(url.pathname)) {
				requireLive(url.hostname === "chatgpt.com" || url.hostname === "api.openai.com", "unexpected_provider_host");
				if (url.pathname.endsWith("/compact")) this.budget.dispatch("chatgpt-subscription");
				this.budget.query();
				const account = request.headers.get("chatgpt-account-id");
				if (url.pathname.endsWith("/compact") || this.phase === "compact") this.compactAccount = account;
				else if (this.phase === "continuation") this.gptAccountBinding = account !== null && account === this.compactAccount;
				const observedBody = request.headers.get("content-encoding") === "zstd"
					? zstdDecompressSync(Buffer.from(await request.clone().arrayBuffer())).toString("utf8")
					: await request.clone().text();
				this.payload(JSON.parse(observedBody), url.pathname.endsWith("/compact") ? "gpt-compact-http" : "gpt-response-http");
			} else this.otherHttp++;
			const response = await this.originalFetch(request, {
				signal: AbortSignal.any([request.signal, this.controller.signal]),
			});
			this.observeHttp(response, "gpt-http");
			if (url.pathname.endsWith("/compact") && response.ok) {
				const result = record(await response.clone().json());
				this.observeModel(result.model);
				if (this.budget.options.scenario === "original357") this.usage(result.usage);
			}
			return response;
		}, { preconnect: this.originalFetch.preconnect });
		globalThis.fetch = observedFetch;
	}
	/** Relay fetch-decoded bytes with matching transport headers, without changing the SSE payload. */
	async forwardClaude(request: Request): Promise<Response> {
		this.budget.check();
		const path = new URL(request.url).pathname;
		const body = request.method === "GET" ? undefined : await request.text();
		if (path.endsWith("/messages") && body) {
			try { this.budget.httpStart(); }
			catch (error) {
				// A refused hidden request or retry is never forwarded; stop the SDK instead of letting it back off and retry.
				if (error instanceof LiveFailure) this.abort();
				throw error;
			}
			this.sdkHttp++;
			const payload = record(JSON.parse(body));
			const requested = this.sdkStarts.map((row) => row.model?.replace(/\[1m\]$/, "")).filter((model) => model !== undefined);
			if (typeof payload.model === "string" && !requested.some((model) => payload.model === model ||
				typeof payload.model === "string" && payload.model.startsWith(`${model}-`))) this.sdkAuxiliaryHttp++;
			this.payload(payload, "claude-sdk-http");
		} else this.otherHttp++;
		const headers = new Headers(request.headers);
		headers.delete("host");
		const response = await this.originalFetch(`https://api.anthropic.com${path}${new URL(request.url).search}`, {
			method: request.method, headers, body, signal: this.controller.signal,
		});
		this.observeHttp(response, "claude-sdk-http");
		const forwardedHeaders = new Headers(response.headers);
		forwardedHeaders.delete("content-encoding");
		forwardedHeaders.delete("content-length");
		return new Response(response.body, { status: response.status, statusText: response.statusText, headers: forwardedHeaders });
	}
	/** Observe Claude's internal HTTP separately; one SDK query can issue several model requests. */
	async installClaude(core: string): Promise<void> {
		const boundary = await import(`${core}/extensions/builtin/anthropic-subscription/sdk-boundary.js`);
		await boundary.loadClaudeAgentSdk();
		const original = boundary.getSdkBoundary();
		this.server = Bun.serve({
			hostname: "127.0.0.1", port: 0,
			fetch: (request) => this.forwardClaude(request),
		});
		const origin = this.server.url.origin;
		boundary.overrideSdkBoundary({
			query: (input: { prompt: unknown; options: Record<string, unknown> }) => {
				this.budget.query();
				const options = input.options;
				this.sdkStarts.push({ phase: this.phase, model: safeModel(options.model) });
				const env = options.env === undefined ? {} : record(options.env);
				// Keep SDK maxTurns, maxTokens and all output caps byte-for-byte unchanged.
				const quiet = this.budget.options.scenario === "original357"
					? { DISABLE_NON_ESSENTIAL_MODEL_CALLS: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" } : {};
				const query = original.query({ ...input, options: { ...options, env: { ...env, ...quiet, ANTHROPIC_BASE_URL: origin } } });
				this.queries.add(query);
				const observer = this;
				return new Proxy(query, {
					get(target, property) {
						if (property === Symbol.asyncIterator) return async function* () {
							try {
								for await (const value of target) {
									const message = record(value);
									if (message.type === "result") {
										const subtypes = ["success", "error_during_execution", "error_max_turns", "error_max_budget_usd", "error_max_structured_output_retries"];
										observer.sdkResults.push({ phase: observer.phase,
											subtype: subtypes.find((subtype) => subtype === message.subtype) ?? null,
											failed: message.is_error === true,
											turns: typeof message.num_turns === "number" && Number.isFinite(message.num_turns) ? message.num_turns : null,
											errors: Array.isArray(message.errors) ? message.errors.map((error) =>
												assistantMetadata({ stopReason: "error", errorMessage: error })) : [] });
									}
									observer.observeModel(message.model);
									if (message.type === "assistant") observer.observeModel(record(message.message).model);
									yield value;
								}
							} finally { observer.queries.delete(query); }
						};
						const value = Reflect.get(target, property, target);
						return typeof value === "function" ? value.bind(target) : value;
					},
				});
			},
		});
		this.restoreSdk = () => boundary.resetSdkBoundary();
	}
	abort(): void {
		this.controller.abort();
		for (const query of this.queries) query.close();
	}
	async close(): Promise<void> {
		this.abort();
		this.queries.clear();
		this.compactAccount = null;
		try { await this.server?.stop(true); }
		finally {
			this.restoreSdk?.();
			globalThis.fetch = this.originalFetch;
		}
	}
}
