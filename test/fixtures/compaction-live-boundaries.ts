import { factPresence, LiveBudget, requireLive } from "./compaction-live.ts";
import { sha256 } from "./engine-compaction-package-provenance.ts";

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
		/timeout|timed out/i.test(error) ? "timeout" : error ? "other" : null;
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
	sdkHttp = 0;
	sdkAuxiliaryHttp = 0;
	otherHttp = 0;
	gptAccountBinding: boolean | null = null;
	private compactAccount: string | null = null;
	private readonly controller = new AbortController();
	private readonly originalFetch = globalThis.fetch;
	private server?: ReturnType<typeof Bun.serve>;
	private restoreSdk?: () => void;
	private readonly queries = new Set<{ close(): void }>();
	constructor(readonly budget: LiveBudget) {}
	payload(body: unknown, boundary: string): void {
		const row = record(body);
		const text = JSON.stringify(row).replaceAll('\\"', '"');
		const estimatedTokens = Math.ceil(text.length / 4);
		if (this.phase === "compact") this.budget.input(estimatedTokens);
		this.payloads.push({ phase: this.phase, boundary, model: safeModel(row.model),
			facts: factPresence(text), estimatedTokens, nativeItemHashes: nativeItemHashes(row.input) });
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
				if (url.pathname.endsWith("/compact")) this.compactAccount = account;
				else if (this.phase === "continuation") this.gptAccountBinding = account !== null && account === this.compactAccount;
				this.payload(JSON.parse(await request.clone().text()), url.pathname.endsWith("/compact") ? "gpt-compact-http" : "gpt-response-http");
			} else this.otherHttp++;
			const response = await this.originalFetch(request, {
				signal: AbortSignal.any([request.signal, this.controller.signal]),
			});
			if (url.pathname.endsWith("/compact") && response.ok) {
				const result = record(await response.clone().json());
				this.observeModel(result.model);
			}
			return response;
		}, { preconnect: this.originalFetch.preconnect });
		globalThis.fetch = observedFetch;
	}
	/** Observe Claude's internal HTTP separately; one SDK query can issue several model requests. */
	async installClaude(core: string): Promise<void> {
		const boundary = await import(`${core}/extensions/builtin/anthropic-subscription/sdk-boundary.js`);
		await boundary.loadClaudeAgentSdk();
		const original = boundary.getSdkBoundary();
		this.server = Bun.serve({
			hostname: "127.0.0.1", port: 0,
			fetch: async (request) => {
				this.budget.check();
				const path = new URL(request.url).pathname;
				const body = request.method === "GET" ? undefined : await request.text();
				if (path.endsWith("/messages") && body) {
					this.sdkHttp++;
					const payload = record(JSON.parse(body));
					const requested = this.sdkStarts.map((row) => row.model?.replace(/\[1m\]$/, "")).filter((model) => model !== undefined);
					if (typeof payload.model === "string" && !requested.some((model) => payload.model === model ||
						typeof payload.model === "string" && payload.model.startsWith(`${model}-`))) this.sdkAuxiliaryHttp++;
					this.payload(payload, "claude-sdk-http");
				} else this.otherHttp++;
				const headers = new Headers(request.headers);
				headers.delete("host");
				return this.originalFetch(`https://api.anthropic.com${path}${new URL(request.url).search}`, {
					method: request.method, headers, body, signal: this.controller.signal,
				});
			},
		});
		const origin = this.server.url.origin;
		boundary.overrideSdkBoundary({
			query: (input: { prompt: unknown; options: Record<string, unknown> }) => {
				this.budget.query();
				const options = input.options;
				this.sdkStarts.push({ phase: this.phase, model: safeModel(options.model) });
				const env = options.env === undefined ? {} : record(options.env);
				// Keep SDK maxTurns, maxTokens and all output caps byte-for-byte unchanged.
				const query = original.query({ ...input, options: { ...options, env: { ...env, ANTHROPIC_BASE_URL: origin } } });
				this.queries.add(query);
				const observer = this;
				return new Proxy(query, {
					get(target, property) {
						if (property === Symbol.asyncIterator) return async function* () {
							try {
								for await (const value of target) {
									const message = record(value);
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
