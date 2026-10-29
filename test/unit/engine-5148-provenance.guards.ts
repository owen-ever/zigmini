import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

const CORE = "@code-yeongyu/senpi/dist/core/";
const RPC = "@code-yeongyu/senpi/dist/modes/rpc/";
const SUB = `${CORE}extensions/builtin/anthropic-subscription/`;
const COMPACT = `${CORE}extensions/builtin/compaction/`;
export const FIXTURE = "test/fixtures/engine-5148-pristine.json";
const PREFIX = "host/omo-check/patches/omo-5.1.48-";
export const PATCHES = [`${PREFIX}rpc-port.patch`, `${PREFIX}compaction-port.patch`, `${PREFIX}provider-port.patch`, `${PREFIX}runtime-compat.patch`, `${PREFIX}compaction-recovery.patch`] as const;
type Manifest = {
	readonly upstream: { readonly omo: string; readonly senpi: string };
	readonly patches: readonly string[];
	readonly files: readonly { readonly path: string; readonly originalSha256: string; readonly patchedSha256: string }[];
};
export interface Modules {
	readonly paths: readonly string[];
	readonly source: (path: string) => string;
	readonly integrity: () => void;
}

/** Evaluate complete shipped functions, with imported boundaries supplied explicitly. */
function evaluate<T>(text: string, names: string, dependencies: object = {}): T {
	const body = text.replace(/^import [\s\S]*?;\n/gm, "")
		.replace(/^export \{[\s\S]*?;\n/gm, "")
		.replace(/\bexport (?=(?:async |const |let |class |function ))/g, "");
	return new Function(...Object.keys(dependencies), `${body}\nreturn {${names}};`)(...Object.values(dependencies));
}
function method<T>(text: string, name: string, dependencies: object = {}): T {
	const start = text.search(new RegExp(`^    (?:async )?${name}\\(`, "m"));
	const end = text.indexOf("\n    }\n", start);
	if (start < 0 || end < 0) throw new Error(`engine_5148_method_missing:${name}`);
	return new Function(...Object.keys(dependencies), `return {${text.slice(start, end + 7)}};`)(...Object.values(dependencies))[name];
}
type Queue = {
	readonly queueEpoch: string;
	readonly _queuedInputOrder: readonly { readonly clientInputId: string }[];
	readonly isStreaming: boolean;
	readonly isCompacting: boolean;
	readonly _scheduleContinuationAfterCurrentEvent: (options: object) => void;
};
type LiveHost = {
	readonly sessionsByConnection: Map<string, Map<string, number>>;
	readonly releasedConnections: Set<string>;
	readonly pendingCapabilities: Map<string, string[]>;
	readonly writer: { readonly hasRegisteredConnectionCapabilities: (id: string) => boolean };
};
type Model = { readonly provider: string; readonly id: string; readonly contextWindow: number; readonly maxTokens: number };

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "5148 client identity retains input identity and canonical message identity", run: ({ source }) => {
		const identity = evaluate<{ clientMessageIdentity(value: object): object }>(
			source(`${CORE}client-message-identity.js`).slice(source(`${CORE}client-message-identity.js`).indexOf("export function clientMessageIdentity")),
			"clientMessageIdentity");
		deepStrictEqual(identity.clientMessageIdentity({ clientInputId: "input-1", clientTurnId: "turn-1", ignored: true }),
			{ clientInputId: "input-1", clientMessageId: "input-1", clientTurnId: "turn-1" });
		deepStrictEqual(identity.clientMessageIdentity({ clientInputId: "input-1", clientMessageId: "canonical" }),
			{ clientInputId: "input-1", clientMessageId: "canonical" });
	} },
	{ name: "5148 atomic resume rejects stale missing and busy inputs before scheduling", run: ({ source }) => {
		const resume = method<(this: Queue, id: string, epoch: string) => object>(source(`${CORE}agent-session.js`), "resumeQueuedInput");
		const scheduled: object[] = [];
		const host: Queue = { queueEpoch: "epoch", _queuedInputOrder: [{ clientInputId: "head" }], isStreaming: false,
			isCompacting: false, _scheduleContinuationAfterCurrentEvent: (options) => scheduled.push(options) };
		deepStrictEqual(resume.call(host, "head", "old"), { disposition: "stale_epoch" });
		deepStrictEqual(resume.call(host, "missing", "epoch"), { disposition: "not_queued" });
		deepStrictEqual(resume.call({ ...host, isStreaming: true }, "head", "epoch"), { disposition: "busy" });
		deepStrictEqual(resume.call({ ...host, isCompacting: true }, "head", "epoch"), { disposition: "busy" });
		deepStrictEqual(scheduled, []);
		deepStrictEqual(resume.call(host, "head", "epoch"), { disposition: "scheduled" });
		deepStrictEqual(scheduled, [{ retainedInput: { clientInputId: "head", queueEpoch: "epoch" } }]);
	} },
	{ name: "5148 required questions remain unbounded while async questions retain timeout", run: ({ source }) => {
		const schema = evaluate<{ toCanonical(variant: string, args: object, options: object): { readonly timeoutMs: number } }>(
			source(`${CORE}extensions/builtin/ask-user/schema.js`), "toCanonical");
		const args = { questions: [{ question: "Pick", header: "Choice", options: [{ label: "A" }, { label: "B" }], multiSelect: false }] };
		strictEqual(schema.toCanonical("claude", { ...args, waitForAnswer: true }, { timeoutMs: 1000 }).timeoutMs, Infinity);
		strictEqual(schema.toCanonical("claude", { ...args, waitForAnswer: false }, { timeoutMs: 1000 }).timeoutMs, 1000);
	} },
	{ name: "5148 shared auth accessors retain one snapshot and invalidate revision on write", run: ({ source }) => {
		const text = source(`${CORE}auth-storage.js`);
		const start = text.indexOf("    get data() {");
		const end = text.indexOf("    static create(", start);
		if (start < 0 || end < 0) throw new Error("engine_5148_auth_accessors_missing");
		const storage: { data: object; readonly readState: { data: object; revision?: string } } = new Function(
			`return {readState: {data: {public: 1}, revision: "old"},${text.slice(start, end).replace("    }\n    set", "    },\n    set")}};`)();
		strictEqual(storage.data, storage.readState.data);
		const replacement = { public: 2 };
		storage.data = replacement;
		strictEqual(storage.readState.data, replacement);
		strictEqual(storage.readState.revision, undefined);
	} },
	{ name: "5148 extracted shutdown interrupts required questions before binding disposal", run: async ({ source }) => {
		const calls: string[] = [];
		const resume = evaluate<{ interruptRequiredQuestionsForHostShutdown(manager: object): void }>(
			source(`${CORE}extensions/builtin/ask-user/resume.js`), "interruptRequiredQuestionsForHostShutdown", {
				getPendingQuestions: () => [
					{ request: { waitForAnswer: true, requestId: "required" }, detach: () => calls.push("detach") },
					{ request: { waitForAnswer: false, requestId: "async" }, detach: () => calls.push("unexpected") },
				],
			});
		const text = source(`${RPC}session-router-close.js`);
		const mark = /let hostStopping = false;[\s\S]*?^}/m.exec(text)?.[0];
		const finalize = /^export async function finalizeClose\([\s\S]*?^}/m.exec(text)?.[0];
		if (!mark || !finalize) throw new Error("engine_5148_shutdown_functions_missing");
		const shutdown = evaluate<{ markHostStopping(): void; finalizeClose(host: object, session: string, binding: object): Promise<void> }>(
			`${mark}\n${finalize}`, "markHostStopping,finalizeClose", {
				...resume, createFinalization: () => ({ resolve: () => calls.push("resolved") }),
			});
		const manager = { getSessionId: () => "public", appendCustomEntry: (kind: string, data: object) => {
			strictEqual(kind, "ask-user:interrupted");
			deepStrictEqual(data, { toolCallId: "required" });
			calls.push("interrupted");
		} };
		const host = { registry: { peek: () => ({ runtime: { session: { sessionManager: manager } } }), closeMarked: async () => {} },
			finalizations: new Map(), bindings: new Map() };
		const binding = { dispose: async () => { calls.push("dispose"); } };
		await shutdown.finalizeClose(host, "public", binding);
		deepStrictEqual(calls, ["dispose", "resolved"]);
		calls.length = 0;
		shutdown.markHostStopping();
		await shutdown.finalizeClose(host, "public", binding);
		deepStrictEqual(calls, ["interrupted", "detach", "dispose", "resolved"]);
	} },
	{ name: "5148 extracted router uses attached live capabilities before fallback", run: ({ source }) => {
		const text = source(`${RPC}session-router-open.js`);
		const body = /^export function sessionAdvertises\([\s\S]*?^ {4}\}/m.exec(text)?.[0];
		if (!body) throw new Error("engine_5148_capability_function_missing");
		const { sessionAdvertises } = evaluate<{ sessionAdvertises(host: LiveHost, session: string, capability: string): boolean }>(body, "sessionAdvertises");
		const host: LiveHost = { sessionsByConnection: new Map(), releasedConnections: new Set(),
			pendingCapabilities: new Map([["gateway", ["question"]]]), writer: { hasRegisteredConnectionCapabilities: () => true } };
		strictEqual(sessionAdvertises(host, "session", "question"), true);
		host.sessionsByConnection.set("cli", new Map([["session", 1]]));
		host.pendingCapabilities.set("cli", []);
		strictEqual(sessionAdvertises(host, "session", "question"), false);
		host.pendingCapabilities.set("cli", ["question"]);
		strictEqual(sessionAdvertises(host, "session", "question"), true);
		host.releasedConnections.add("cli");
		host.releasedConnections.add("gateway");
		strictEqual(sessionAdvertises(host, "session", "question"), false);
	} },
	{ name: "5148 ownerless retained reopen detaches only outside draining", run: ({ source }) => {
		const reopen = /^export function reopenParked\([\s\S]*?^}/m.exec(source(`${RPC}session-router-open.js`))?.[0];
		if (!reopen) throw new Error("engine_5148_reopen_function_missing");
		const opened: unknown[][] = [];
		const { reopenParked } = evaluate<{ reopenParked(host: object, entry: object): void }>(reopen, "reopenParked", {
			parkedOpenCommand: () => ({ sessionPath: "/public/main.jsonl" }),
			open: (...args: unknown[]) => opened.push(args),
		});
		const reopening = {};
		reopenParked(reopening, { contextOverlay: { public: true } });
		deepStrictEqual(opened, [[reopening, { sessionPath: "/public/main.jsonl", attended: false }, undefined,
			{ reply: false, defaults: false, contextOverlay: { public: true }, releaseUnowned: true }]]);
		const site = /        if \(owner === undefined && options\?\.releaseUnowned[\s\S]*?;\n/.exec(source(`${RPC}session-router-open.js`))?.[0];
		if (!site) throw new Error("engine_5148_ownerless_release_missing");
		const calls: unknown[][] = [];
		const run = new Function("host", "owner", "options", "entry", "openedSession", "tryClaimClose", site);
		const claim = (...args: unknown[]) => calls.push(args);
		const host = { draining: false };
		run(host, undefined, { releaseUnowned: true }, { retainOnDisconnect: true }, { sessionId: "session" }, claim);
		deepStrictEqual(calls, [[host, "session", { drainAttachments: false, detach: true }]]);
		calls.length = 0;
		for (const [draining, owner, retained, options] of [
			[true, undefined, true, { releaseUnowned: true }],
			[false, "connection", true, { releaseUnowned: true }],
			[false, undefined, false, { releaseUnowned: true }],
			[false, undefined, true, undefined],
		]) run({ draining }, owner, options, { retainOnDisconnect: retained }, { sessionId: "session" }, claim);
		deepStrictEqual(calls, []);
	} },
	{ name: "5148 answered user images disappear but current uploads remain", run: ({ source }) => {
		const blocks = evaluate<object>(source(`${SUB}content-blocks.js`), "appendSdkContentBlocks,isSdkImageMediaType");
		const image = { type: "image", mimeType: "image/png", data: "cHVibGlj" };
		const { replayHistoryImages } = evaluate<{ replayHistoryImages(history: readonly object[], rename: (name: string) => string): Map<number, readonly { readonly type: string }[]> }>(
			source(`${SUB}cold-seed-images.js`), "replayHistoryImages", { ...blocks, createHash });
		const first = { role: "user", content: [image] };
		const answered = replayHistoryImages([first, { role: "assistant", content: [{ type: "text", text: "done" }] }, { role: "user", content: "next" }], (name) => name);
		strictEqual(answered.get(0)?.some((block) => block.type === "image"), false);
		strictEqual(replayHistoryImages([first], (name) => name).get(0)?.some((block) => block.type === "image"), true);
	} },
	{ name: "5148 compaction selects same provider and refuses spent provider", run: ({ source }) => {
		const select = method<(this: object, model: Model, tokens?: number) => Model>(source(`${CORE}agent-session.js`), "_resolveCompactionModel",
			{ summaryUnavailable: () => undefined });
		const model = { provider: "anthropic-subscription", id: "claude-opus-public", contextWindow: 200000, maxTokens: 32768 };
		const sonnet = { ...model, id: "claude-sonnet-public" };
		const foreign = { ...model, provider: "chatgpt-subscription", id: "gpt-public-luna" };
		const catalog = [model, foreign, sonnet];
		const host = { _getCompactionSettings: () => ({ reserveTokens: 1000 }),
			_modelRuntime: { getModels: () => catalog, getAvailableSnapshot: () => catalog, isFallbackEligible: () => true },
			_retryFallback: { isProviderSpent: () => false } };
		deepStrictEqual(select.call(host, model), sonnet);
		deepStrictEqual(select.call({ ...host, _modelRuntime: {
			...host._modelRuntime, getAvailableSnapshot: () => [model],
		} }, model), model);
		const small = { ...sonnet, contextWindow: 100 };
		const limited = [model, foreign, small];
		deepStrictEqual(select.call({ ...host, _modelRuntime: {
			...host._modelRuntime, getModels: () => limited, getAvailableSnapshot: () => limited,
		} }, model), model);
		throws(() => select.call({ ...host, _retryFallback: { isProviderSpent: () => true } }, model),
			(error: unknown) => typeof error === "object" && error !== null && "failure" in error &&
				typeof error.failure === "object" && error.failure !== null && "kind" in error.failure && error.failure.kind === "quota");
	} },
	{ name: "5148 compaction refuses incomplete and refused summaries", run: ({ source }) => {
		const text = source(`${COMPACT}speculative.js`);
		const start = text.indexOf("export class SummaryRequestError");
		const end = text.indexOf("\nfunction ", start);
		const summary = evaluate<{ validateSummaryResponse(response: object): void }>(text.slice(start, end), "validateSummaryResponse", {
			StreamDurationBudgetError: class extends Error {}, StreamIdleTimeoutError: class extends Error {},
			SummarizationTotalBudgetError: class extends Error {}, SummarizationOverflowExhaustedError: class extends Error {},
		});
		for (const response of [{ stopReason: "length", content: [{ type: "text", text: "partial" }] },
			{ stopReason: "stop", stopDetails: { type: "refusal", explanation: "public refusal" }, content: [] }])
			throws(() => summary.validateSummaryResponse(response));
	} },
	{ name: "5148 durable intent body remains whole while display metadata is capped", run: ({ source }) => {
		const intent = evaluate<{ taskIntentSummary(body: string, anchor: string): string; taskIntentMetadata(anchor: string): string }>(
			source(`${COMPACT}task-intent.js`), "taskIntentSummary,taskIntentMetadata");
		const anchor = "PUBLIC_ANCHOR ".repeat(500);
		const summary = intent.taskIntentSummary("PUBLIC_BODY", anchor);
		strictEqual(summary.includes(anchor), true);
		strictEqual(Buffer.byteLength(intent.taskIntentMetadata(anchor)) <= 4096, true);
		strictEqual(intent.taskIntentSummary("PUBLIC_BODY", ""), "PUBLIC_BODY");
	} },
	{ name: "5148 response stream kind reaches awaited payload metadata", run: async ({ source }) => {
		const text = source(`${CORE}model-runtime.js`);
		const start = text.indexOf("function mergeHeaders");
		const end = text.indexOf("export class ModelRuntime", start);
		const { withPayloadRequestMetadata } = evaluate<{ withPayloadRequestMetadata(options: object, model: object): {
			readonly onPayload: (payload: object, model: object) => Promise<unknown>;
		} }>(text.slice(start, end), "withPayloadRequestMetadata");
		const seen: unknown[] = [];
		const model = { id: "public" };
		const wrapped = withPayloadRequestMetadata({ streamKind: "main", onPayload: async (_payload: object, _model: object, request: unknown) => {
			await Promise.resolve();
			seen.push(request);
			return { replaced: true };
		} }, model);
		deepStrictEqual(await wrapped.onPayload({}, model), { replaced: true });
		deepStrictEqual(seen, [{ model, headers: {}, streamKind: "main" }]);
	} },
	{ name: "5148 completed turn stats bind the final assistant message", run: ({ source }) => {
		const handlers = new Map<string, (event: object, context: object) => void>();
		const frames: { readonly name: string; readonly data: { readonly finalMessageTimestamp?: number; readonly stats?: object } }[] = [];
		const text = source(`${CORE}extensions/builtin/tps.js`).replace("export default function", "function register");
		const timing = evaluate<object>(source("@earendil-works/pi-agent-core/dist/response-timing.js"), "reasonedBeforeFirstDelta,STREAMED_DELTA_TYPES");
		const { register } = evaluate<{ register(pi: object): void }>(text, "register", {
			...timing, performance: { now: () => 1000 }, crypto: { randomUUID: () => "public-turn" },
		});
		register({ on: (name: string, handler: (event: object, context: object) => void) => handlers.set(name, handler),
			rpc: { emit: (name: string, data: { readonly finalMessageTimestamp?: number; readonly stats?: object }) => frames.push({ name, data }) } });
		const context = { mode: "rpc", hasUI: false };
		const fire = (name: string, event: object) => {
			const handler = handlers.get(name);
			if (!handler) throw new Error(`engine_5148_tps_handler_missing:${name}`);
			handler(event, context);
		};
		const message = { role: "assistant", timestamp: 123, stopReason: "stop", content: [], usage: { input: 60, output: 60, cacheRead: 20, cacheWrite: 0 } };
		fire("agent_start", {});
		fire("message_start", { message });
		fire("message_end", { message });
		fire("agent_end", { messages: [message] });
		deepStrictEqual(frames.map((frame) => frame.name), ["zgw.turn_started", "zgw.turn_stats"]);
		strictEqual(frames[1]?.data.finalMessageTimestamp, 123);
		deepStrictEqual(frames[1]?.data.stats, { cacheHitPercent: 25 });
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "5148 full pristine replay binds every original and patched target", run: ({ integrity }) => integrity() },
	...BEHAVIOR_GUARDS,
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCHES[1], anchor: '+        if (queueEpoch !== this.queueEpoch)', lines: 1 },
	{ file: PATCHES[0], anchor: '+            if (host.pendingCapabilities.get(connection)?.includes(capability))', lines: 1 },
	{ file: PATCHES[2], anchor: '+    return occurrence.answered;', lines: 1 },
	{ file: PATCHES[1], anchor: '+            if (candidate.provider === sessionModel.provider && usable(candidate) && fits(candidate))', lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "gateway-comparison-flip", pattern: /!==|===/g, replace: (value) => value === "!==" ? "===" : "!==" },
	{ name: "gateway-condition-negation", pattern: /return occurrence\.answered/g, replace: () => "return !occurrence.answered" },
	{ name: "gateway-capability-negation", pattern: /if \(host\.pendingCapabilities/g, replace: () => "if (!host.pendingCapabilities" },
];

export async function load(src: string, root: string): Promise<Modules> {
	const fixture: { readonly upstream: Manifest["upstream"]; readonly sources: Readonly<Record<string, string | readonly string[]>>;
		readonly dependencyHashes: Readonly<Record<string, string>> } =
		JSON.parse(readFileSync(join(root, FIXTURE), "utf8"));
	const manifest: Manifest = JSON.parse(readFileSync(join(root, `${PREFIX}gateway-port.manifest.json`), "utf8"));
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts"));
	// Lossless chunks keep public documentation from resembling a credential assignment.
	const originals = new Map(Object.entries(fixture.sources).map(([path, value]) =>
		[path, typeof value === "string" ? value : value.join("")]));
	const sources = new Map(originals);
	for (const patch of manifest.patches) {
		for (const [path, text] of applyPatch(readFileSync(join(root, "host/omo-check/patches", patch), "utf8"), (path: string) => {
			const value = sources.get(path);
			if (value === undefined) throw new Error(`engine_5148_pristine_missing:${path}`);
			return value;
		})) sources.set(path, text);
	}
	const hash = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
	return {
		paths: [...sources.keys()],
		source: (path) => {
			const text = sources.get(path);
			if (text === undefined) throw new Error(`engine_5148_source_missing:${path}`);
			return text;
		},
		integrity: () => {
			deepStrictEqual(fixture.upstream, { omo: "5.1.48", senpi: "2026.10.25-2" });
			deepStrictEqual(manifest.upstream, fixture.upstream);
			deepStrictEqual(manifest.patches, PATCHES.map((path) => path.split("/").at(-1)));
			strictEqual(manifest.files.length, 67);
			for (const [path, expected] of Object.entries(fixture.dependencyHashes)) {
				const original = originals.get(path);
				if (original === undefined) throw new Error(`engine_5148_dependency_missing:${path}`);
				strictEqual(hash(original), expected, path);
			}
			for (const file of manifest.files) {
				const path = file.path.replace(/^node_modules\//, "");
				const original = originals.get(path), patched = sources.get(path);
				if (original === undefined || patched === undefined) throw new Error(`engine_5148_binding_missing:${path}`);
				strictEqual(hash(original), file.originalSha256, path);
				strictEqual(hash(patched), file.patchedSha256, path);
			}
		},
	};
}
