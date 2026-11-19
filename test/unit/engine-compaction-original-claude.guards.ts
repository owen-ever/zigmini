import { ok, strictEqual, throws } from "node:assert/strict";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { loadClaudeEngine, MODEL, promptOccurrences, promptTexts, type ClaudeEngine, type Expectation } from "../fixtures/engine/compaction-original/claude.ts";
import { MANIFEST, PATCH, PAYLOAD_PATCH } from "../fixtures/engine/compaction-original/lab.ts";
import { linkedBranch } from "../fixtures/engine/compaction-original/payload.ts";
import { unicodeOriginal } from "../fixtures/engine/compaction-original/transcript.ts";

// 357 work 5 (E2): the Claude SDK lane of omo-5.1.51-compaction-original-payload.patch, run as patched engine code through
// the real adapter, prompt builder, dedupe, continuity decision and resident turn pump; the SDK query is a local fake.
// Every guard here is a mutation sentinel.
export { MANIFEST, PATCH, PAYLOAD_PATCH };
export const load = loadClaudeEngine;
type Json = Record<string, unknown>;

const BIG = unicodeOriginal(9900);
const BLOCKS = ["first block\r\n", BIG] as const;
const MISMATCH = /^protected_original_payload_mismatch: /;
const DIRECTIVE = "<ultrawork-mode>work hard</ultrawork-mode>";

function user(text: string): Json {
	return { role: "user", content: [{ type: "text", text }], timestamp: 1 };
}
function ack(text = "ACK"): Json {
	return { role: "assistant", content: [{ type: "text", text }], api: MODEL.api, provider: MODEL.provider, model: MODEL.id, stopReason: "stop", timestamp: 2,
		usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
}
function branches(engine: ClaudeEngine) {
	const first = linkedBranch(engine.intent, [BLOCKS, ["second original"]], ["kept turn"], { checkpoint: true, body: `${DIRECTIVE} progress ${DIRECTIVE}` });
	const next = linkedBranch(engine.intent, [BLOCKS, ["second original"], ["third steer"]], ["kept two"], { checkpoint: true });
	return { first, next, a: engine.convert.protectedOriginalExpectation(first), b: engine.convert.protectedOriginalExpectation(next) };
}
/** One call through the adapter; returns the call's SDK start and prompt deltas with the assistant result. */
async function call(engine: ClaudeEngine, context: object, options: Parameters<ClaudeEngine["stream"]>[1]) {
	const starts = engine.sdk.starts(), prompts = engine.sdk.prompts.length;
	const result = await engine.stream(context, options);
	return { result, starts: engine.sdk.starts() - starts, prompts: engine.sdk.prompts.length - prompts, prompt: engine.sdk.prompts.at(-1) };
}
function seeded(engine: ClaudeEngine, step: Awaited<ReturnType<typeof call>>, expectation: Expectation, label: string) {
	strictEqual(step.result.stopReason, "stop", `${label}: ${String(step.result.errorMessage)}`);
	strictEqual(step.prompts, 1, label);
	strictEqual(promptOccurrences(step.prompt, expectation.region), 1, label);
	ok(promptTexts(step.prompt).some((text) => text.startsWith(`${engine.COMPACTION_SUMMARY_PREFIX}${expectation.region}`)), label);
}
function blocked(step: Awaited<ReturnType<typeof call>>, detail: string, label: string) {
	strictEqual(step.result.stopReason, "error", label);
	ok(MISMATCH.test(String(step.result.errorMessage)) && String(step.result.errorMessage).includes(detail), `${label}: ${String(step.result.errorMessage)}`);
	strictEqual(step.starts, 0, `${label}: no SDK query started`);
	strictEqual(step.prompts, 0, `${label}: no turn reached the SDK`);
}

export const GUARDS: readonly Guard<ClaudeEngine>[] = [
	{
		name: "new revision cold seeds originals and stable revision preserves continuity",
		async run(engine) {
			const { first, next, a, b } = branches(engine);
			strictEqual(b.revision, a.revision + 1);
			const oneShot = await call(engine, engine.context(first, "one-shot question"), { resident: false, protectedOriginal: a });
			seeded(engine, oneShot, a, "one-shot");
			strictEqual(oneShot.prompt?.resident, false);
			strictEqual(promptOccurrences(oneShot.prompt, "[ultrawork directive repeated"), 1, "the dedupe ran before the check");
			const session = `claude-${crypto.randomUUID()}`;
			const cold = await call(engine, engine.context(first, "resident one"), { resident: true, sessionId: session, protectedOriginal: a });
			seeded(engine, cold, a, "resident cold seed");
			strictEqual(cold.starts, 1);
			strictEqual(cold.prompt?.resident, true);
			const delta = await call(engine, engine.context(first, "resident two", [user("resident one"), ack()]), { resident: true, sessionId: session, protectedOriginal: a });
			strictEqual(delta.result.stopReason, "stop", String(delta.result.errorMessage));
			strictEqual(delta.starts, 0, "same resident lineage");
			strictEqual(promptTexts(delta.prompt).join(""), "resident two");
			const reseed = await call(engine, engine.context(next, "after the checkpoint"), { resident: true, sessionId: session, protectedOriginal: b });
			seeded(engine, reseed, b, "new revision");
			strictEqual(reseed.starts, 1, "a new revision starts a fresh lineage");
			strictEqual(promptOccurrences(reseed.prompt, a.region), 0);
			const again = await call(engine, engine.context(next, "after two", [user("after the checkpoint"), ack()]), { resident: true, sessionId: session, protectedOriginal: b });
			strictEqual(again.starts, 0);
			strictEqual(promptTexts(again.prompt).join(""), "after two");
			// A lineage started before 357 (no expectation) continues while its checkpoint stores no region.
			const plain = linkedBranch(engine.intent, [], ["legacy turn"]);
			const legacy = `claude-legacy-${crypto.randomUUID()}`;
			const before = await call(engine, engine.context(plain, "legacy one"), { resident: true, sessionId: legacy });
			strictEqual(before.result.stopReason, "stop", String(before.result.errorMessage));
			const after = await call(engine, engine.context(plain, "legacy two", [user("legacy one"), ack()]), { resident: true, sessionId: legacy,
				protectedOriginal: engine.convert.protectedOriginalExpectation(plain) });
			strictEqual(after.result.stopReason, "stop", String(after.result.errorMessage));
			strictEqual(after.starts, 0);
			strictEqual(promptTexts(after.prompt).join(""), "legacy two");
			engine.closeResident(session);
			engine.closeResident(legacy);
		},
	},
	{
		name: "final SDK block loss or stale lineage prevents dispatch",
		async run(engine) {
			const { next, b } = branches(engine);
			const context = engine.context(next, "lost region");
			const summary = context.messages[0] as Json & { content: { text: string }[] };
			const close = "</protected-original>\n\n";
			const text = summary.content[0]!.text;
			const lost = { ...context, messages: [{ ...summary, content: [{ type: "text", text: text.slice(0, text.indexOf("<protected-original")) + text.slice(text.indexOf(close) + close.length) }] },
				...context.messages.slice(1)] };
			blocked(await call(engine, lost, { resident: false, protectedOriginal: b }), "0 regions, expected 1", "one-shot");
			blocked(await call(engine, lost, { resident: true, sessionId: `claude-lost-${crypto.randomUUID()}`, protectedOriginal: b }), "0 regions, expected 1", "resident seed");
			const session = `claude-stale-${crypto.randomUUID()}`;
			const seed = await call(engine, engine.context(next, "seed"), { resident: true, sessionId: session, protectedOriginal: b });
			strictEqual(seed.result.stopReason, "stop", String(seed.result.errorMessage));
			const other = engine.convert.protectedOriginalExpectation(linkedBranch(engine.intent, [["another original"]], ["kept"], { checkpoint: true }));
			const following = engine.context(next, "following", [user("seed"), ack()]);
			blocked(await call(engine, following, { resident: true, sessionId: session, protectedOriginal: other }), "region differs", "stale lineage");
			const resumed = await call(engine, following, { resident: true, sessionId: session, protectedOriginal: b });
			strictEqual(resumed.result.stopReason, "stop", "the blocked turn left the lineage intact");
			strictEqual(resumed.starts, 0);
			strictEqual(promptTexts(resumed.prompt).join(""), "following");
			engine.closeResident(session);
		},
	},
	{
		name: "the final block check wants the region once in a full prompt, never in a delta, and skips calls outside a session dispatch",
		run(engine) {
			const { first, a } = branches(engine);
			const summary = engine.context(first, "x").messages[0] as Json & { content: Json[] };
			const full = [{ type: "text", text: "<conversation_history>\n" }, ...summary.content, { type: "text", text: "question" }];
			const delta = [{ type: "text", text: "only the new turn" }];
			strictEqual(engine.blocks.protectedPromptBlocks(full, a), full);
			strictEqual(engine.blocks.protectedPromptBlocks(delta, a, true), delta);
			throws(() => engine.blocks.protectedPromptBlocks(full, a, true), /1 regions, expected 0/);
			throws(() => engine.blocks.protectedPromptBlocks(delta, a), /0 regions, expected 1/);
			strictEqual(engine.blocks.protectedPromptBlocks(delta, undefined), delta);
			strictEqual(engine.blocks.protectedPromptBlocks(full, undefined, true), full);
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PAYLOAD_PATCH, anchor: "+    if (protectedOriginal !== undefined)", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+    const digest = delivered !== undefined && delivered.sdkSessionId === entry.sdkSessionId ? delivered.digest : \"\";", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+    return digest === protectedOriginal.digest;", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+            if (sentHashesForEntry(entry) !== before)", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+    if (protectedOriginal !== undefined && decision.kind !== \"flatten\"", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "protectedOriginal, flattenResult === undefined);", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+    return protectedOriginal === undefined ? attempt : recordingDeliveredProtection(attempt, entry, protectedOriginal);", lines: 1 },
];
