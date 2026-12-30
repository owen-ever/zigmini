import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { type Modules as HubModules, withHub } from "./compaction-deadlock.guards.ts";

export type Modules = HubModules & { readonly security: typeof import("../../src/security-check.ts"); readonly mask: typeof import("../../src/redact.ts") };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "export function sanitizeProviderError(" },
	{ file: "src/redact.ts", anchor: "const clean = text.replace", lines: 2 },
	{ file: "src/redact.ts", anchor: "let kept = \"\", at = 0;", lines: 10 },
	{ file: "src/hub.ts", anchor: "export function compactionFailureLog(", lines: 22 },
	{ file: "src/hub.ts", anchor: "private async logCompactionFailure(", lines: 8 },
	{ file: "src/hub.ts", anchor: "for (const option of options) this.knownModels.add(", lines: 1 },
	{ file: "src/hub.ts", anchor: "void this.logCompactionFailure(outcome.failureKind, event.failure)", lines: 1 },
];

const LISTED = { provider: "anthropic-subscription", id: "claude-opus-5", name: "Claude Opus 5" };
const KEY = ["sk", "proj", "Zq8vT3nWm4Xr7Kc2Lp9Hd6Fy1Bs5Ja0Ue"].join("-");
const MAIL = ["alice.kim", "mailbox-host.kr"].join("@");
const POOL = "All Claude accounts for anthropic-subscription are currently blocked (rate limit or auth errors). Soonest automatic retry: 2026-10-29T09:52:31.000Z. No request was sent: the account pool refused it locally.";
const USAGE = "You have hit your ChatGPT usage limit (prolite plan). Buy credits at https://chatgpt.com/settings/usage. To keep going now, add an OpenAI API key, sign in with another ChatGPT account, or switch providers. Try again in ~8766 min.";

/** The real console.error sink, captured for one run; each "compaction_failed" line is parsed back into its fields. */
async function captureLog(run: (lines: Record<string, unknown>[], next: (count: number) => Promise<void>) => Promise<void>): Promise<string[]> {
	const raw: string[] = [];
	const lines: Record<string, unknown>[] = [];
	const waiters: { count: number; resolve: () => void }[] = [];
	const original = console.error;
	console.error = (...args: unknown[]) => {
		raw.push(args.map(String).join(" "));
		if (args[0] !== "compaction_failed") return;
		lines.push(JSON.parse(String(args[1])) as Record<string, unknown>);
		for (const waiter of [...waiters]) if (lines.length >= waiter.count) {
			waiters.splice(waiters.indexOf(waiter), 1);
			waiter.resolve();
		}
	};
	try {
		await run(lines, (count) => lines.length >= count ? Promise.resolve() : new Promise((resolve) => waiters.push({ count, resolve })));
	} finally {
		console.error = original;
	}
	return raw;
}

function failed(requestId: string, failure: Record<string, unknown>, errorMessage = "Compaction failed; previous context retained") {
	return { type: "compaction_end", sessionId: "rpc-1", reason: "threshold", requestId, accepted: false, aborted: false, failure, errorMessage };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a failure logs without requesting engine metadata when the cache is empty", run: (m) => withHub(m, async (t) => {
		// Given: model inventory would remain unanswered.
		await t.hub.commands("main");
		const gate = Promise.withResolvers<void>();
		t.state.modelsGate = gate.promise;
		const inventoryCount = t.named("get_available_models").length;
		await captureLog(async (lines, next) => {
			const logged = next(1);
			const queried = t.waitCall("get_available_models", inventoryCount + 1);
			try {
				// When: the engine reports a failed compaction.
				t.hub.onEvent(failed("no-inventory", { kind: "quota", provider: LISTED.provider, model: LISTED.id }));
				const first = await Promise.race([logged.then(() => "logged"), queried.then(() => "queried")]);
				// Then: the diagnostic is written without depending on a further engine response.
				strictEqual(first, "logged");
				strictEqual(t.named("get_available_models").length, inventoryCount);
				strictEqual(lines[0]?.provider, "unknown");
				strictEqual(lines[0]?.model, "unknown");
				strictEqual(lines[0]?.failureKind, "quota");
			} finally {
				gate.resolve();
				await logged;
			}
		});
	}) },
	{ name: "private key blocks lose their entire bodies before flattening and truncation", run: async (m) => {
		const checker = m.security.defaultChecker();
		// Given: synthetic key bodies, including a truncated provider error without an END marker.
		for (const kind of ["PRIVATE KEY", "RSA PRIVATE KEY", "EC PRIVATE KEY", "OPENSSH PRIVATE KEY", "ENCRYPTED PRIVATE KEY"]) {
			const body = "SYNTHETIC_KEY_BODY\nSECOND_SECRET_LINE";
			for (const closed of [true, false]) {
				const prefix = "failure-code=429 ";
				const suffix = closed ? " retry-code=60" : "";
				const source = `${prefix}-----BEGIN ${kind}-----\n${body}${closed ? `\n-----END ${kind}-----${suffix}` : ""}`;
				// When: the provider error is sanitized.
				const result = m.hub.sanitizeProviderError(source, checker);
				// Then: body and delimiters are absent; surrounding diagnostics remain.
				strictEqual(result, `${prefix}[redacted]${suffix}`);
				ok(!String(result).includes("SYNTHETIC_KEY_BODY"));
				ok(!String(result).includes("SECOND_SECRET_LINE"));
			}
		}
	} },
	{ name: "a failed compaction logs one line with only validated fields", run: (m) => withHub(m, async (t) => {
		t.state.models = [LISTED];
		await t.hub.commands("main");
		await t.hub.models("main");
		await captureLog(async (lines, next) => {
			t.hub.onEvent(failed("c-1", { kind: "account_blocked", provider: LISTED.provider, model: LISTED.id, error: POOL,
				inputTokens: 939_192, inputTokensSource: "estimate", requestSent: false, retryAt: Date.UTC(2026, 9, 29, 9, 52, 31) }));
			await next(1);
			deepStrictEqual(lines, [{ failureKind: "account_blocked", provider: LISTED.provider, model: LISTED.id, error: POOL,
				inputTokens: 939_192, inputTokensSource: "estimate", requestSent: false, retryAt: "2026-10-29T09:52:31.000Z" }]);
		});
		const shown = t.typed("error").at(-1)?.data as Record<string, unknown>;
		strictEqual(shown.failureKind, "account_blocked");
		strictEqual(shown.action, "account");
	}) },
	{ name: "the usage limit diagnostic passes and an unlisted model is unknown", run: (m) => withHub(m, async (t) => {
		t.state.models = [LISTED];
		await t.hub.commands("main");
		await t.hub.models("main");
		await captureLog(async (lines, next) => {
			t.hub.onEvent(failed("c-1", { kind: "quota", provider: LISTED.provider, model: LISTED.id, error: USAGE,
				inputTokens: 801_393, inputTokensSource: "provider", requestSent: true }));
			t.hub.onEvent(failed("c-2", { kind: "quota", provider: "chatgpt-subscription", model: "gpt-6-luna", error: USAGE }));
			await next(2);
			deepStrictEqual(lines[0], { failureKind: "quota", provider: LISTED.provider, model: LISTED.id, error: USAGE,
				inputTokens: 801_393, inputTokensSource: "provider", requestSent: true });
			deepStrictEqual(lines[1], { failureKind: "quota", provider: "unknown", model: "unknown", error: USAGE,
				inputTokens: "unknown", inputTokensSource: "unknown", requestSent: "unknown" });
		});
	}) },
	{ name: "a duplicate terminal logs once and cancelled or completed compactions log nothing", run: (m) => withHub(m, async (t) => {
		t.state.models = [LISTED];
		await t.hub.commands("main");
		await t.hub.models("main");
		await captureLog(async (lines, next) => {
			const failure = { kind: "provider", provider: LISTED.provider, model: LISTED.id };
			t.hub.onEvent(failed("c-1", failure));
			t.hub.onEvent(failed("c-1", failure));
			t.hub.onEvent({ type: "compaction_end", sessionId: "rpc-1", reason: "threshold", requestId: "c-2", accepted: true, result: { summary: "s" } });
			t.hub.onEvent({ type: "compaction_end", sessionId: "rpc-1", reason: "threshold", requestId: "c-3", aborted: true });
			t.hub.onEvent(failed("c-4", failure));
			await next(2);
			strictEqual(lines.length, 2);
			deepStrictEqual(lines.map((line) => line.failureKind), ["provider", "provider"]);
		});
	}) },
	{ name: "tokens, keys, accounts, paths and conversation text never reach the log", run: (m) => withHub(m, async (t) => {
		t.state.models = [LISTED];
		await t.hub.commands("main");
		await t.hub.models("main");
		const canary = "CANARY7731";
		const raw = await captureLog(async (lines, next) => {
			t.hub.onEvent(failed("c-1", {
				kind: "provider", provider: `acct-${canary}-alice@example.com`, model: `/Users/${canary}/secret`,
				error: `Upstream refused: authorization: Bearer ${KEY} for ${MAIL} from /Users/${canary}/agent; cause: overloaded`,
				inputTokens: canary, inputTokensSource: canary, requestSent: canary, retryAt: 9e99,
			}, `${canary} said this conversation text`));
			t.hub.onEvent(failed("c-2", { kind: "quota", provider: LISTED.provider, model: LISTED.id, error: `${USAGE}\napi_key=${KEY}`,
				inputTokens: -5, inputTokensSource: "estimate", retryAt: Number.NaN }));
			await next(2);
			const first = String(lines[0]?.error);
			ok(first.startsWith("Upstream refused: ") && first.endsWith("; cause: overloaded"), `cause wording stays: ${first}`);
			ok(first.includes("[redacted]"), "sensitive values are replaced");
			deepStrictEqual({ ...lines[0], error: "" }, { failureKind: "provider", provider: "unknown", model: "unknown", error: "",
				inputTokens: "unknown", inputTokensSource: "unknown", requestSent: "unknown" });
			const second = String(lines[1]?.error);
			ok(second.startsWith(`${USAGE} api_key=`), `usage limit cause stays: ${second}`);
			deepStrictEqual({ ...lines[1], error: "" }, { failureKind: "quota", provider: LISTED.provider, model: LISTED.id, error: "",
				inputTokens: "unknown", inputTokensSource: "estimate", requestSent: "unknown" });
		});
		const logged = raw.filter((line) => line.startsWith("compaction_failed")).join("\n");
		for (const secret of [canary, MAIL, "/Users", KEY, "conversation text"]) ok(!logged.includes(secret), `log omits ${secret}`);
	}) },
	{ name: "a named home folder becomes ~ and what else is found stays hidden", run: async (m) => {
		const checker = m.security.defaultChecker(), home = ["", "Users", "example"].join("/");
		strictEqual(m.mask.redact(`${home}/file ${KEY} ${home}`, checker, home), "~/file [redacted] ~");
	} },
	{ name: "the provider text is cut to the limit only after its sensitive values are removed", run: async (m) => {
		const checker = m.security.defaultChecker();
		const max = m.hub.COMPACTION_ERROR_MAX_CHARS;
		strictEqual(m.hub.sanitizeProviderError(POOL, checker), POOL);
		strictEqual(m.hub.sanitizeProviderError(USAGE, checker), USAGE);
		strictEqual(m.hub.sanitizeProviderError("  line one\n\tline\u2028two \u0007 ", checker), "line one line two");
		strictEqual(m.hub.sanitizeProviderError(" \n ", checker), null);
		strictEqual(m.hub.sanitizeProviderError(42, checker), null);
		const long = `${"a".repeat(max - 10)} ${KEY} tail`;
		const cut = String(m.hub.sanitizeProviderError(long, checker));
		strictEqual(cut.length, max + 1);
		ok(cut.endsWith("\u2026") && !cut.includes(KEY.slice(0, 12)), `secret across the limit is removed: ${cut.slice(-40)}`);
		const exact = "b".repeat(max);
		strictEqual(m.hub.sanitizeProviderError(exact, checker), exact);
		strictEqual(m.hub.sanitizeProviderError(`x ${KEY} y ${KEY} z`, checker), "x [redacted] y [redacted] z");
		strictEqual(m.hub.compactionFailureLog("quota", { error: USAGE }, new Set(), (text) => m.hub.sanitizeProviderError(text, checker)).error, USAGE);
	} },
	{ name: "account_blocked is a public failure kind with a neutral account action", run: async (m) => {
		ok((m.client.COMPACTION_FAILURE_KINDS as readonly string[]).includes("account_blocked"));
		deepStrictEqual(m.client.compactionOutcome({ type: "compaction_end", accepted: false, failure: { kind: "account_blocked" } }),
			{ status: "failed", failureKind: "account_blocked" });
		deepStrictEqual(m.hub.compactionFailureLog("account_blocked", undefined, new Set()), { failureKind: "account_blocked", provider: "unknown",
			model: "unknown", error: "unknown", inputTokens: "unknown", inputTokensSource: "unknown", requestSent: "unknown" });
		strictEqual(m.hub.compactionFailureLog("quota", { error: USAGE }, new Set()).error, "unknown");
		for (const retryAt of [-5, 0, 1.5, Number.MAX_SAFE_INTEGER, 9e99, Number.NaN, "1793266351000"]) {
			strictEqual("retryAt" in m.hub.compactionFailureLog("quota", { retryAt }, new Set()), false, `no retry time from ${String(retryAt)}`);
		}
		strictEqual(m.hub.compactionFailureLog("quota", { retryAt: 1 }, new Set()).retryAt, "1970-01-01T00:00:00.001Z");
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string): Promise<Modules> => ({
	hub: await import(join(src, "hub.ts")), store: await import(join(src, "store.ts")),
	approvals: await import(join(src, "approvals.ts")), client: await import(join(src, "omo/client.ts")),
	security: await import(join(src, "security-check.ts")), mask: await import(join(src, "redact.ts")),
});
