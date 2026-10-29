import { deepStrictEqual, strictEqual, ok, match } from "node:assert/strict";
import { join } from "node:path";
import { load as recovery, type Failure } from "../fixtures/engine-compaction-recovery.ts";
import { load as preservation } from "../fixtures/engine-compaction-preservation.ts";
import type { Guard, MutationRegion, MutationOperator } from "../fixtures/mutation.ts";

export async function load(src: string, root: string) {
	const helpers = await recovery(src, root);
	const patched = await import("./engine-5148-provenance.guards.ts").then((m) => m.load(src, root));
	const originals = join(import.meta.dir, "../..");
	const sources = new Map(patched.paths.map((path) => [path, patched.source(path)]));
	const producer = await preservation(src, originals, false, process.env.ZGW_RECOVERY_SOURCE_ROOT ? undefined : sources);
	return { ...helpers, run: producer.run };
}
type Modules = Awaited<ReturnType<typeof load>>;
const poolNote = "No request was sent: the account pool refused it locally.";
const usageNote = "You have hit your ChatGPT usage limit.";
// Synthetic canaries are assembled so evidence and security scans never contain credentials.
const privateText = () => ["Bearer " + "public-secret-canary", "key=" + "public-key-canary",
	["public", "example.invalid"].join("@"), ["", "Users", "synthetic-person", "private"].join("/"),
	"conversation: UNRELATED_CONVERSATION_CANARY"].join("\n");

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "automatic off common start allocates no speculative generation", run: ({ startParked }) => {
		deepStrictEqual(startParked(false), { generation: 12, job: false });
	} },
	{ name: "automatic on usable common start allocates one speculative generation", run: ({ startParked }) => {
		deepStrictEqual(startParked(true), { generation: 13, job: true });
	} },
	{ name: "summary pool skips spent slot through real runtime rotation", run: async ({ run }) => {
		for (const coreDefault of [false, true]) {
			const result = await run({ coreDefault, accountRouting: "pooled", summaryProvider: "chatgpt-subscription" });
			strictEqual(result.accepted, true, JSON.stringify(result.failure));
			deepStrictEqual(result.accountAttempts, ["usable"]);
			deepStrictEqual(result.forwardedKeys, [false]);
			strictEqual(result.counts.text, 1);
		}
	} },
	{ name: "explicit runtime key keeps summary pinned without rotation", run: async ({ run }) => {
		for (const coreDefault of [false, true]) {
			const result = await run({ coreDefault, accountRouting: "pinned", summaryProvider: "chatgpt-subscription" });
			strictEqual(result.accepted, true);
			deepStrictEqual(result.accountAttempts, ["pinned"]);
			deepStrictEqual(result.forwardedKeys, [true]);
			strictEqual(result.counts.text, 1);
		}
	} },
	{ name: "automatic off threshold admits turn without summary or abort", run: async ({ run }) => {
		const result = await run({ turnStart: true, autoEnabled: false, contextTokens: 80000 });
		strictEqual(result.counts.text, 0);
		strictEqual(result.counts.aborted, 0);
		deepStrictEqual(result.sourceAfter, result.sourceBefore);
	} },
	{ name: "automatic off idle and speculative starts dispatch nothing", run: async ({ run }) => {
		const result = await run({ turnStart: true, autoEnabled: false, contextTokens: 60000, endWhileOff: true });
		strictEqual(result.counts.text, 0);
		strictEqual(result.counts.aborted, 0);
	} },
	{ name: "automatic off hard limit uses checkpoint without blocked summary", run: async ({ run }) => {
		for (const [autoEnabled, blockedSummary] of [[false, true], [false, false], [true, true]]) {
			const result = await run({ turnStart: true, autoEnabled, contextTokens: 99000, blockedSummary });
			strictEqual(result.counts.text, 0);
			strictEqual(result.counts.aborted, 0);
			ok(result.sourceAfter.some((entry) => entry.type === "compaction"));
			ok(result.afterTokens < 83616);
			for (const entry of result.sourceBefore) deepStrictEqual(result.sourceAfter.find((value) => value.id === entry.id), entry);
		}
	} },
	{ name: "automatic on transient summary retains bounded retry attempts", run: async ({ run }) => {
		const result = await run({ blocking: true, autoEnabled: true,
			response: { stopReason: "error", content: [], errorMessage: "HTTP 503" } });
		strictEqual(result.counts.text, 4);
		strictEqual(result.counts.retries, 3);
	} },
	{ name: "explicit manual compact still dispatches while automatic off", run: async ({ run }) => {
		const result = await run({ autoEnabled: false, reason: "manual" });
		strictEqual(result.counts.text, 1);
		strictEqual(result.accepted, true);
	} },
	{ name: "automatic on parked provider admits fitting context without summary", run: async ({ run }) => {
		const result = await run({ turnStart: true, autoEnabled: true, contextTokens: 80000, blockedSummary: true });
		strictEqual(result.counts.text, 0);
		strictEqual(result.counts.aborted, 0);
		deepStrictEqual(result.sourceAfter, result.sourceBefore);
	} },
	{ name: "context hard limit reduces deterministically and preserves pending input", run: async ({ run }) => {
		const result = await run({ turnStart: true, contextOnly: true, pendingContext: true,
			autoEnabled: false, contextTokens: 80000, blockedSummary: true });
		strictEqual(result.counts.text, 0);
		strictEqual(result.counts.aborted, 0);
		ok(result.sourceAfter.some((entry) => entry.type === "compaction"));
		ok(result.afterTokens < 83616);
		for (const entry of result.sourceBefore) deepStrictEqual(result.sourceAfter.find((value) => value.id === entry.id), entry);
	} },
	{ name: "quota terminal parks actual summary model across subsequent compactions", run: async ({ run }) => {
		// Given / When: a real summary producer receives provider-scoped usage-limit prose.
		const result = await run({ summaryProvider: "chatgpt-subscription", repeatSummaryAttempts: 3,
			response: { stopReason: "error", content: [], errorMessage: `${usageNote} Try again in ~60 min.\n${privateText()}` } });
		// Then: neither manual reuse nor idle generations dispatch a second request.
		strictEqual(result.counts.text, 1);
		strictEqual(result.failure?.kind, "quota");
		strictEqual(result.failure?.provider, "chatgpt-subscription");
		ok(result.failure?.error?.startsWith(usageNote));
		ok(result.failure?.error?.includes("Try again in ~60 min."));
		ok((result.failure?.retryAt ?? 0) > Date.now());
		strictEqual(result.failure?.inputTokensSource, "estimate");
		ok((result.failure?.inputTokens ?? 0) > 0);
		strictEqual(JSON.stringify(result.events).includes("UNRELATED_CONVERSATION_CANARY"), false);
	} },
	{ name: "pool refusal is account blocked rather than mixed quota or auth", run: async ({ run }) => {
		const retryAt = Date.now() + 3600000;
		const result = await run({ repeatSummaryAttempts: 3, response: { stopReason: "error", content: [],
			errorMessage: `All accounts blocked (rate limit or auth errors). ${poolNote}\n${privateText()}`,
			failure: { kind: "account_blocked", retryAt, requestSent: false } } });
		strictEqual(result.counts.text, 1);
		strictEqual(result.failure?.kind, "account_blocked");
		ok(result.failure?.error?.startsWith("All accounts blocked (rate limit or auth errors)."));
		ok(result.failure?.error?.includes(poolNote));
		strictEqual(result.failure?.retryAt, retryAt);
		strictEqual(result.failure?.requestSent, false);
	} },
	{ name: "core auth quota parks the actual override before any summary dispatch", run: async ({ run }) => {
		const result = await run({ coreDefault: true, summaryProvider: "chatgpt-subscription",
			authFailure: "quota", repeatSummaryAttempts: 2 });
		strictEqual(result.counts.auth, 1);
		strictEqual(result.counts.text, 0);
		strictEqual(result.failure?.kind, "quota");
		strictEqual(result.failure?.provider, "chatgpt-subscription");
		strictEqual(result.failure?.requestSent, false);
		ok((result.failure?.inputTokens ?? 0) > 0);
	} },
	{ name: "transient pacing retains exactly the existing bounded retries", run: async ({ run }) => {
		for (const errorMessage of ["HTTP 429 rate limit exceeded", "HTTP 503", "network error"]) {
			const result = await run({ response: { stopReason: "error", content: [], errorMessage } });
			strictEqual(result.counts.text, 4);
			strictEqual(result.counts.retries, 3);
			strictEqual(result.failure?.kind, "provider");
			strictEqual(result.failure?.error, errorMessage);
		}
	} },
	{ name: "deadline is the release condition across manager reload and model changes", run: ({ spec }) => {
		const model = { provider: "fake", id: "one", api: "fake", contextWindow: 100000, maxTokens: 4096 };
		const manager = { getSessionFile: () => "public-availability-session" };
		spec.noteSummaryUnavailable(manager, model, { kind: "quota", retryAt: 2000 }, 1000);
		ok(spec.summaryUnavailable({ ...manager }, model, 1999));
		strictEqual(spec.summaryUnavailable(manager, { ...model, id: "two" }, 1999), undefined);
		strictEqual(spec.summaryUnavailable(manager, model, 2000), undefined);
	} },
	{ name: "common start gate allocates no speculative generation while parked", run: ({ startParked }) => {
		deepStrictEqual(startParked(), { generation: 12, job: false });
	} },
	{ name: "unknown prose never becomes quota and provider usage is explicit", run: ({ spec }) => {
		const model = { provider: "fake", id: "one", api: "fake", contextWindow: 100000, maxTokens: 4096 };
		const failure = spec.summaryFailureDetails({ errorMessage: usageNote + privateText(),
			usage: { input: 0, contextUsage: null } }, model, 321);
		strictEqual(failure.kind, "provider");
		ok(failure.error?.startsWith(usageNote));
		strictEqual(failure.error?.includes("UNRELATED_CONVERSATION_CANARY"), false);
		strictEqual(failure.inputTokens, 321);
		strictEqual(failure.inputTokensSource, "estimate");
		strictEqual(Object.hasOwn(failure, "requestSent"), false);
		const measured = spec.summaryFailureDetails({ usage: { contextUsage: { input: 612 } }, requestSent: true }, model, 321);
		strictEqual(measured.inputTokens, 612);
		strictEqual(measured.inputTokensSource, "provider");
		strictEqual(measured.requestSent, true);
	} },
	{ name: "blocked pending switch appends slice before durable model changed", run: async ({ pending }) => {
		const result = await pending({ blocked: true });
		strictEqual(result.summaryCalls, 0);
		strictEqual(result.applied, true);
		strictEqual(result.model.id, "fake-small");
		strictEqual(result.projection.usable, true);
		for (const entry of result.before) deepStrictEqual(result.entries.find((current) => current.id === entry.id), entry);
		const checkpoint = result.entries.find((entry) => entry.type === "compaction");
		strictEqual(checkpoint?.parentId, result.before.at(-1)?.id);
		ok(checkpoint?.details && "originalLeafId" in checkpoint.details);
		const changed = result.events.find(({ event }) => event.type === "model_changed");
		strictEqual(changed?.durable, "fake/fake-small");
		strictEqual(changed?.leaf, "public-checkpoint");
		strictEqual(result.fallbackClears, 1);
	} },
	{ name: "impossible suffix returns concrete budget error without changing history", run: async ({ pending }) => {
		const result = await pending({ blocked: true, impossible: true });
		strictEqual(result.applied, false);
		strictEqual(result.model.id, "fake-main");
		deepStrictEqual(result.entries, result.before);
		match(result.error ?? "", /cannot switch.*short/);
		strictEqual(result.events.some(({ event }) => event.type === "model_changed"), false);
	} },
	{ name: "abort stale and superseded attempts never trigger deterministic recovery", run: async ({ pending }) => {
		for (const options of [{ blocked: true, aborted: true }, { cancelled: true }, { superseded: true }]) {
			const result = await pending(options);
			strictEqual(result.applied, false);
			strictEqual(result.model.id, "fake-main");
			deepStrictEqual(result.entries, result.before);
		}
	} },
	{ name: "local summary budget reports estimate and proves no dispatch", run: async ({ run }) => {
		const result = await run({ summaryWindow: 1000 });
		strictEqual(result.counts.text, 0);
		strictEqual(result.failure?.kind, "context_budget");
		strictEqual(result.failure?.error, "Compaction request exceeds the selected model context budget");
		strictEqual(result.failure?.requestSent, false);
		strictEqual(result.failure?.inputTokensSource, "estimate");
		ok((result.failure?.inputTokens ?? 0) > 1000);
	} },
	{ name: "recorded provider response survives a later stream exception", run: async ({ run }) => {
		const result = await run({ providerResponded: true, providerFailure: "timeout" });
		strictEqual(result.failure?.requestSent, true);
		strictEqual(result.failure?.kind, "timeout");
		ok((result.failure?.inputTokens ?? 0) > 0);
	} },
	{ name: "terminal projection sanitizes every failed emitter shape", run: ({ terminal }) => {
		for (const reason of ["manual", "extension", "pre_prompt", "threshold", "overflow"]) {
			const unsafe: Failure = { kind: "provider", provider: privateText(), model: privateText(),
				error: privateText(), inputTokens: 412, inputTokensSource: "estimate" };
			const event = terminal({ type: "compaction_end", accepted: false, aborted: false,
				...{ reason }, errorMessage: privateText(), failure: unsafe });
			strictEqual(event?.failure?.kind, "provider");
			strictEqual(event?.failure?.provider, undefined);
			strictEqual(event?.failure?.model, undefined);
			strictEqual(event?.failure?.inputTokens, 412);
			strictEqual(event?.failure?.inputTokensSource, "estimate");
			strictEqual(event?.failure?.error?.includes("public-secret-canary"), false);
			strictEqual(event?.errorMessage, "Compaction failed; previous context retained");
			strictEqual(JSON.stringify(event).includes("UNRELATED_CONVERSATION_CANARY"), false);
		}
	} },
	{ name: "original cause survives while every sensitive value class is removed", run: ({ spec }) => {
		const values = [
			["Bearer " + "short-credential", "short-credential"],
			["Basic " + "short-basic", "short-basic"],
			["Authorization: " + "short-header", "short-header"],
			["api_key=" + "short-api-value", "short-api-value"],
			["sk-" + "example-value", "example-value"],
			[["eyJhbGci", "publicpart", "signature"].join("."), "eyJhbGci"],
			[["e30", "e30", "c2ln"].join("."), "e30"],
			["a".repeat(24), "a".repeat(24)],
			["/" + "a".repeat(23), "a".repeat(23)],
			["+" + "b".repeat(23), "b".repeat(23)],
			[Buffer.from("public token data for redaction").toString("base64"), "cHVibGlj"],
			[["-----BEGIN", "PRIVATE KEY-----\nsecret\n-----END", "PRIVATE KEY-----"].join(" "), "secret"],
			[["public", "example.invalid"].join("@"), "example.invalid"],
			[["", "Users", "fixture-owner", "data"].join("/"), "fixture-owner"],
			[["", "home", "fixture-owner", "data"].join("/"), "fixture-owner"],
			["https://example.invalid/path?key=private-query", "private-query"],
			["Claude account 'private-slot' is blocked", "private-slot"],
			["account_id=private-id", "private-id"],
		];
		for (const [value, secret] of values) {
			if (value === undefined || secret === undefined) throw new Error("fixture_redaction_case_missing");
			const sanitized = spec.sanitizeSummaryDiagnostic(`Provider unavailable. ${value}\nTry again in ~8766 min.`);
			ok(sanitized.startsWith("Provider unavailable."));
			ok(sanitized.includes("Try again in ~8766 min."));
			strictEqual(sanitized.includes(secret), false);
		}
		const cause = "You have hit your ChatGPT usage limit (prolite plan). Try again in ~8766 min.";
		strictEqual(spec.sanitizeSummaryDiagnostic(cause), cause);
		strictEqual(spec.sanitizeSummaryDiagnostic(["", "Users", "fixture-owner", "data"].join("/")), "~/data");
		strictEqual(spec.sanitizeSummaryDiagnostic(["", "home", "fixture-owner", "data"].join("/")), "~/data");
		strictEqual(spec.sanitizeSummaryDiagnostic("x ".repeat(400)).length, 512);
		strictEqual(spec.sanitizeSummaryDiagnostic("Provider failed. request body: private-conversation").includes("private-conversation"), false);
	} },
];
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-check/patches/omo-5.1.48-compaction-recovery.patch",
		anchor: '+        if (this._modelRuntime.couldRotateCredentials?.(model, { signal }))', lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.48-compaction-recovery.patch",
		anchor: '+        if (runtime?.couldRotateCredentials?.(selectedModel, { signal })) {', lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.48-compaction-recovery.patch",
		anchor: '+        if (state.compactionRequired && !automatic && options.reduceContext) {', lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.48-compaction-recovery.patch",
		anchor: '+        const automatic = settings.enabled !== false && !options.isSummaryUnavailable?.(ctx);', lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.48-compaction-recovery.patch",
		anchor: '+        if (ctx.getCompactionSettings().enabled === false)', lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.48-compaction-recovery.patch",
		anchor: '+            if (ctx.getCompactionSettings().enabled === false || summaryIsUnavailable(ctx)) {', lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.48-compaction-recovery.patch",
		anchor: '+    if (failure.kind !== "quota" && failure.kind !== "account_blocked") return;', lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.48-compaction-recovery.patch",
		anchor: '+        if (!projection.usable && !this._summaryUnavailableForSwitch()) {', lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.48-compaction-recovery.patch",
		anchor: '+    const diagnostic = sanitizeSummaryDiagnostic(details.error ?? error?.message ?? WITHHELD);', lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.48-compaction-recovery.patch",
		anchor: '+        if (!snapshot || !canStartSummary(ctx, snapshot))', lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "core-summary-rotation-disabled", pattern: /this\._modelRuntime\.couldRotateCredentials\?\.\(model, \{ signal \}\)/g, replace: () => "false" },
	{ name: "summary-rotation-disabled", pattern: /runtime\?\.couldRotateCredentials\?\.\(selectedModel, \{ signal \}\)/g, replace: () => "false" },
	{ name: "unsafe-diagnostic", pattern: /sanitizeSummaryDiagnostic\(details.error \?\? error\?\.message \?\? WITHHELD\)/g, replace: () => "details.error" },
];
