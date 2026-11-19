// 357 work 5 (E2): the Claude SDK lane of the patched engine (stream.js and session-stream.js of
// omo-5.1.51-compaction-original-payload.patch). The real adapter, prompt builder, ultrawork dedupe, continuity decision,
// resident registry and turn pump run unchanged; only the SDK query is a local fake that records every prompt it receives
// as-is and answers each turn with a scripted success result. No Claude Code process, no network, no paid model.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadLab, PATCH, PAYLOAD_PATCH, type Lab } from "./lab.ts";
import type { Intent } from "./payload.ts";
import { bounded } from "./state.ts";

const A = "core/extensions/builtin/anthropic-subscription";
const K = "core/extensions/builtin/compaction";
type Json = Record<string, unknown>;
export type Expectation = Readonly<{ revision: number; digest: string; region: string }>;

export const MODEL = { id: "claude-sonnet-4-5", name: "E2 Claude fixture", provider: "anthropic-subscription", api: "claude-sdk-oauth",
	input: ["text"], contextWindow: 200_000, maxTokens: 8_192, reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };

export interface SdkPrompt {
	readonly resident: boolean;
	readonly content: readonly Json[];
}

export interface FakeSdk {
	/** SDK query starts (one per one-shot attempt; one per resident process). */
	starts(): number;
	/** Every user prompt the SDK received, in order (one per turn). */
	readonly prompts: SdkPrompt[];
}

export interface ClaudeEngine {
	readonly lab: Lab;
	readonly sdk: FakeSdk;
	readonly intent: Intent;
	readonly convert: { protectedOriginalExpectation(branch: readonly unknown[]): Expectation };
	readonly blocks: { protectedPromptBlocks<T>(blocks: T[], protectedOriginal: Expectation | undefined, delta?: boolean): T[] };
	readonly COMPACTION_SUMMARY_PREFIX: string;
	/** The LLM context the session's stream dispatch hands to the provider for `branch` (plus a final user message). */
	context(branch: readonly Json[], finalUser: string, extra?: readonly Json[]): { systemPrompt: string; messages: Json[] };
	/** One provider call through the real adapter; resolves with the assistant message (error results included). */
	stream(context: object, options: { sessionId?: string; resident: boolean; protectedOriginal?: Expectation }): Promise<Json>;
	closeResident(sessionId: string): void;
	close(): void;
}

export async function loadClaudeEngine(src: string, root: string, patches: readonly string[] = [PATCH, PAYLOAD_PATCH]): Promise<ClaudeEngine> {
	const lab = await loadLab(src, root, [`${A}/stream.js`, `${A}/session-stream.js`, `${K}/openai-remote-convert.js`], patches);
	const native = lab.path("core/sdk.js").split("/@code-yeongyu/")[0]!;
	const temp = mkdtempSync(join(tmpdir(), "zgw-e2-claude-"));
	const cwd = join(temp, "work"), agentDir = join(temp, "agent");
	mkdirSync(cwd); mkdirSync(agentDir);
	const names = ["OMO_CODING_AGENT_DIR", "SENPI_CODING_AGENT_DIR", "CLAUDE_CODE_EXECUTABLE"] as const;
	const saved = names.map((name) => process.env[name]);
	process.env.OMO_CODING_AGENT_DIR = agentDir;
	process.env.SENPI_CODING_AGENT_DIR = agentDir;
	process.env.CLAUDE_CODE_EXECUTABLE = Bun.resolveSync("@anthropic-ai/claude-agent-sdk-darwin-arm64/claude", native);
	const boundary = await import(lab.path(`${A}/sdk-boundary.js`));
	const authLane = await import(lab.path(`${A}/auth-lane-boundary.js`));
	const registry = await import(lab.path(`${A}/session-registry.js`));
	const { AuthStorage } = await import(lab.path("core/auth-storage.js"));
	const { buildSessionContext } = await import(lab.path("core/session-manager.js"));
	const { convertToLlm, COMPACTION_SUMMARY_PREFIX } = await import(lab.path("core/messages.js"));
	const blocks = await import(lab.path(`${A}/session-stream.js`));
	const { streamAnthropicSubscription } = await import(lab.path(`${A}/stream.js`));
	const intent = await import(lab.path(`${K}/task-intent.js`));
	const convert = await import(lab.path(`${K}/openai-remote-convert.js`));
	await boundary.loadClaudeAgentSdk();
	authLane.overrideAuthLaneBoundary({ createStore: () => AuthStorage.inMemory({}), env: () => ({}) });
	// Continuity lines are not under test. The default writer caches a session.log under the agent dir at first use and a
	// late pump event after close() would recreate the removed temp folder, so the override stays for the process.
	const observability = await import(lab.path(`${A}/session-observability.js`));
	observability.overrideContinuityObservabilityBoundary({ log: () => {} });

	let starts = 0;
	const prompts: SdkPrompt[] = [];
	const live = new Set<{ close(): void }>();
	boundary.overrideSdkBoundary({
		query(input: { prompt: AsyncIterable<{ uuid?: string; message: { content: Json[] } }> | string; options: Json & { extraArgs?: Json; sessionId?: string; resume?: string } }) {
			starts++;
			const resident = Object.hasOwn(input.options.extraArgs ?? {}, "replay-user-messages");
			const closed = Promise.withResolvers<void>();
			let stopped = false;
			const query = {
				close() { if (!stopped) { stopped = true; closed.resolve(); live.delete(query); } },
				async interrupt() { query.close(); },
				async *[Symbol.asyncIterator]() {
					if (typeof input.prompt === "string") throw new Error("e2_fake_sdk_string_prompt");
					const session_id = (input.options.sessionId ?? input.options.resume ?? "e2-one-shot");
					yield { type: "system", subtype: "init", session_id };
					const iterator = input.prompt[Symbol.asyncIterator]();
					for (;;) {
						const next = await Promise.race([iterator.next(), closed.promise.then(() => ({ done: true as const, value: undefined }))]);
						if (next.done || stopped) return;
						const user = next.value;
						prompts.push({ resident, content: structuredClone(user.message.content) });
						if (resident) yield { ...user, type: "user", isReplay: true, session_id, parent_tool_use_id: null };
						yield { type: "result", subtype: "success", result: `ACK ${prompts.length}`, is_error: false, session_id,
							user_message_uuid: user.uuid, stop_reason: "end_turn", num_turns: 1, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 } };
						if (!resident) return;
					}
				},
			};
			live.add(query);
			return query;
		},
	});

	return {
		lab, intent, convert, blocks, COMPACTION_SUMMARY_PREFIX,
		sdk: { starts: () => starts, prompts },
		context(branch, finalUser, extra = []) {
			const messages = convertToLlm([...buildSessionContext(branch).messages, ...extra]);
			return { systemPrompt: "E2 fixture system prompt", messages: [...messages, { role: "user", content: [{ type: "text", text: finalUser }], timestamp: 1 }] };
		},
		stream(context, options) {
			return bounded(streamAnthropicSubscription(MODEL, context, {
				cwd, toolChoice: "none", streamKind: options.resident ? "main" : "auxiliary", sessionId: options.sessionId,
				env: { ANTHROPIC_API_KEY: "fixture-local-only" }, signal: AbortSignal.timeout(20_000),
				...(options.protectedOriginal === undefined ? {} : { protectedOriginal: options.protectedOriginal }),
			}).result(), "claude_stream");
		},
		closeResident(sessionId) { registry.closeSession(sessionId, "e2_fixture"); },
		close() {
			for (const query of [...live]) query.close();
			boundary.resetSdkBoundary();
			authLane.resetAuthLaneBoundary();
			names.forEach((name, index) => {
				const value = saved[index];
				if (value === undefined) delete process.env[name]; else process.env[name] = value;
			});
			lab.cleanup();
			rmSync(temp, { recursive: true, force: true });
		},
	};
}

/** Text of every text block of one SDK prompt. */
export function promptTexts(prompt: SdkPrompt | undefined): string[] {
	return (prompt?.content ?? []).filter((block) => block.type === "text").map((block) => String(block.text));
}

/** How often `needle` occurs across the text blocks of one SDK prompt. */
export function promptOccurrences(prompt: SdkPrompt | undefined, needle: string): number {
	return promptTexts(prompt).reduce((total, text) => total + text.split(needle).length - 1, 0);
}

