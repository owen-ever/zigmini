import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The provider-failover patch (bugs 234 and 237). Bug 234: Claude Code's "Usage credits required for 1M context" is a refused
// window, not an account limit, so the account is asked again at the standard window and never blocked. Bug 237: a rate limit
// of a summary binds only its session. Upstream covers that now: a summary carries the caller's session id. The kept guards
// prove it; the old patch's fresh request id is left out, because the lane finds the session's pinned account by that id.
const NAME = "provider-failover";
export const PATCH = patchFile("senpi", NAME);
const CORE = "packages/coding-agent/src/core";
const LANE = `${CORE}/extensions/builtin/anthropic-subscription`;
const SUMMARY = `${CORE}/extensions/builtin/compaction/speculative-summary.ts`;
const PROVIDER = "anthropic-subscription";

type Loose = Record<string, unknown>;
interface Classification { readonly kind: string; readonly retryable: boolean; readonly modelFamily?: string }
interface Account { readonly name: string; readonly blockedUntil?: number }
export interface Modules {
	readonly lane: (file: string) => Loose;
	readonly summary: Loose;
	readonly engineModule: (path: string) => Promise<Loose>;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	// The whole lane folder is placed, so its modules share one set of error classes and session blocks.
	const files = readdirSync(join(source.tree, LANE)).filter((name) => name.endsWith(".ts")).map((name) => `${LANE}/${name}`);
	const lane = await importPlaced(source, files);
	return {
		targets: source.targets,
		summary: (await importPlaced(source, [SUMMARY]))[SUMMARY]!,
		engineModule: async (path) => await import(join(source.tree, path)) as Loose,
		lane: (file) => {
			const found = lane[`${LANE}/${file}`];
			if (found === undefined) throw new Error(`engine_source_lane_missing:${file}`);
			return found;
		},
	};
}

const call = <T>(owner: Loose, name: string, ...args: unknown[]): T => (owner[name] as (...a: unknown[]) => T)(...args);
const classify = (m: Modules, text: string, legacy = false): Classification =>
	call(m.lane("errors.ts"), "classifySdkError", new Error(text), legacy);
const classifyForRequest = (m: Modules, text: string, legacy: boolean): Classification =>
	call(m.lane("long-context-retry.ts"), "classifyForRequest", new Error(text), legacy);

const ONE_M = "API Error: Usage credits required for 1M context \u00b7 turn on usage credits at claude.ai/settings/usage, or use /model to switch to standard context (rate_limit)";
const RATE = "API Error: Request rejected (429) \u00b7 rate limited, slow down (rate_limit)";
const REFUSED_WINDOW: Classification = { kind: "long_context_unavailable", retryable: true };
const NOW = 1_800_000_000_000;

interface Run { readonly attempts: readonly string[]; readonly writes: number; readonly error?: unknown }
/** One request over two accounts whose first attempt fails with `failure`; it prefers the first account that is not blocked. */
async function failover(m: Modules, sessionKey: string | undefined, failure: string | undefined, legacy = false): Promise<Run> {
	const { ENV_AGENT_DIR } = await m.engineModule("packages/coding-agent/src/config.ts") as { ENV_AGENT_DIR: string };
	const { cliSlot } = await m.engineModule("packages/coding-agent/test/support/claude-cli-test-slots.ts") as { cliSlot: (name: string) => Account };
	const folder = mkdtempSync(join(tmpdir(), "zgw-provider-failover-"));
	const before = process.env[ENV_AGENT_DIR];
	process.env[ENV_AGENT_DIR] = folder;
	const accounts = [cliSlot("alpha"), cliSlot("beta")];
	let credential: unknown = { type: "oauth", accounts };
	let writes = 0;
	const attempts: string[] = [];
	try {
		const stream = call<AsyncIterable<unknown>>(m.lane("failover.ts"), "runFailover", {
			accounts, providerId: PROVIDER, model: "claude-opus-5-5", now: () => NOW, sleep: async () => {},
			store: {
				read: async () => credential,
				modify: async (_id: string, change: (value: unknown) => Promise<unknown>) => {
					writes++;
					credential = await change(credential);
					return credential;
				},
			},
			selectFn: (current: readonly Account[]) => current.find((account) => (account.blockedUntil ?? 0) <= NOW) ?? current[0],
			classify: (error: unknown) => call(m.lane("long-context-retry.ts"), "classifyForRequest", error, legacy),
			...(sessionKey === undefined ? {} : { sessionKey }),
			runAttempt: async function* (account: Account) {
				attempts.push(account.name);
				if (failure !== undefined && attempts.length === 1) throw new Error(failure);
				yield { type: "done" };
			},
		});
		for await (const _event of stream) continue;
		return { attempts, writes };
	} catch (error) {
		return { attempts, writes, error };
	} finally {
		if (before === undefined) delete process.env[ENV_AGENT_DIR];
		else process.env[ENV_AGENT_DIR] = before;
		rmSync(folder, { recursive: true, force: true });
	}
}

/** The options a summary of `sessionId` is sent with. */
async function summaryOptions(m: Modules, sessionId: string): Promise<Loose> {
	const sent: Loose[] = [];
	const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
	await call<Promise<unknown>>(m.summary, "generateSummaryMessage", {
		context: {
			cwd: tmpdir(), sessionManager: { getSessionId: () => sessionId },
			modelRegistry: { modelRuntime: { stream: (_model: unknown, _context: unknown, options: Loose) => {
				sent.push(options);
				return { async *[Symbol.asyncIterator]() {}, result: async () => ({ role: "assistant", content: [{ type: "text", text: "summary" }], stopReason: "stop", usage, timestamp: 1 }) };
			} } },
		},
		messages: [{ role: "user", content: "history", timestamp: 1 }], prompt: { system: "system", user: "summarize" }, auth: {},
		snapshot: { contextWindow: 200_000, model: { provider: PROVIDER, id: "claude-opus-5-5", api: "claude-sdk-oauth", reasoning: false, input: ["text"], maxTokens: 64_000, contextWindow: 200_000 } },
	});
	strictEqual(sent.length, 1);
	return sent[0]!;
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the 1M usage credits text is a refused window for a request that asked for the 1M window",
		run(m) {
			deepStrictEqual(classify(m, ONE_M), REFUSED_WINDOW);
			deepStrictEqual(classifyForRequest(m, ONE_M, true), REFUSED_WINDOW);
		},
	},
	{
		name: "on any other request the same text is an ordinary failure, never an account limit",
		run: (m) => deepStrictEqual(classifyForRequest(m, ONE_M, false), { kind: "other", retryable: false }),
	},
	{
		name: "a refused 1M window is asked again on the same account, and no account is blocked",
		async run(m) {
			const run = await failover(m, "one-m-session", ONE_M, true);
			strictEqual(run.error, undefined);
			deepStrictEqual(run.attempts, ["alpha", "alpha"]);
			strictEqual(run.writes, 0);
			deepStrictEqual((await failover(m, "one-m-session", undefined)).attempts, ["alpha"]);
		},
	},
];

/** What the patch must leave alone, and what upstream covers in place of the part that was not ported (bug 237). */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "real limits and other failures keep their class",
		run(m) {
			const kinds = Object.fromEntries([
				"Extra usage is required for long context requests (rate_limit)", "Usage credits are required for long context (rate_limit)", RATE,
				"You've hit your weekly limit \u00b7 resets Mon 9am", "HTTP 529 overloaded", "HTTP 401 unauthorized",
				"Fable 5.1 requires usage credits. Switch to another model to continue.",
			].map((text) => [text, classify(m, text).kind]));
			deepStrictEqual(Object.values(kinds), ["long_context_unavailable", "long_context_unavailable", "rate_limit", "rate_limit", "overloaded", "auth_error", "entitlement"]);
		},
	},
	{
		name: "a summary carries the caller's session id, so the lane finds that session's account and blocks",
		async run(m) {
			const options = await summaryOptions(m, "session-a");
			strictEqual(options.affinitySessionId ?? options.sessionId, "session-a");
			strictEqual(options.sessionId, "session-a");
		},
	},
	{
		name: "a summary's rate limit binds only its own session and is not written to the shared store",
		async run(m) {
			const { sessionId } = await summaryOptions(m, "summary-session");
			ok(typeof sessionId === "string");
			const limited = await failover(m, sessionId, RATE);
			strictEqual(limited.error, undefined);
			deepStrictEqual(limited.attempts, ["alpha", "beta"]);
			strictEqual(limited.writes, 0);
			deepStrictEqual((await failover(m, sessionId, undefined)).attempts, ["beta"]);
			deepStrictEqual((await failover(m, "another-session", undefined)).attempts, ["alpha"]);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes errors.ts only",
		run: ({ targets }) => deepStrictEqual(targets, [`${LANE}/errors.ts`]),
	},
];

const ADDED = "\\busage credits required for 1m context\\b";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\t\t/\\b(?:extra usage|usage credits) (?:is|are) required for long context\\b/.test(text) ||", lines: 1 },
	{ file: PATCH, anchor: `+\t\t/${ADDED}/.test(text)`, lines: 1 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "phrase-dropped", pattern: /1m context\\b\/\.test\(text\)$/g, replace: () => "1m context\\b/.test(\"\")" },
	{ name: "phrase-case-changed", pattern: /1m context/g, replace: () => "1M context" },
	{ name: "phrase-widened", pattern: /usage credits required for 1m context/g, replace: () => "usage credits" },
	{ name: "old-phrase-dropped", pattern: /required for long context\\b\/\.test\(text\)/g, replace: () => "required for long context\\b/.test(\"\")" },
];
