import { deepStrictEqual, doesNotThrow, ok, strictEqual, throws } from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { MANIFEST, PATCH, PAYLOAD_PATCH } from "../fixtures/engine/compaction-original/lab.ts";
import {
	linkedBranch, loadPayloadEngine, occurrences, OPAQUE, remoteRoute, startReceiver, strings, type Expectation, type PayloadEngine, type PayloadHarness,
} from "../fixtures/engine/compaction-original/payload.ts";
import { decodeRegion, receipt, unicodeOriginal, userEntry } from "../fixtures/engine/compaction-original/transcript.ts";

// 357 work 4 (E2): the final provider input of omo-<pin>-compaction-original-payload.patch, run as patched engine code
// (revision 7 chain + the stage A patch + this patch). GUARDS are the mutation sentinels (fast, real converter, remote
// route and replay functions); BEHAVIOR_GUARDS run a real AgentSession through the real pi-ai adapters to a local receiver.
export { MANIFEST, PATCH, PAYLOAD_PATCH };
export const load = loadPayloadEngine;
type Json = Record<string, unknown>;

const BIG = unicodeOriginal(9900);
const BLOCKS = ["first block\r\n", BIG] as const;
const MISMATCH = /^protected_original_payload_mismatch: /;
const SUFFIX = "\n</summary>";

function checkpoint(engine: PayloadEngine, body = "progress body"): Json[] {
	return linkedBranch(engine.intent, [BLOCKS, ["second original"]], ["kept turn"], { checkpoint: true, body });
}
/** The compaction summary message text of the branch's latest checkpoint, as convertToLlm renders it. */
function summaryText(engine: PayloadEngine, branch: readonly Json[]): string {
	return `${engine.messages.COMPACTION_SUMMARY_PREFIX}${String(latestCompaction(branch)?.summary)}${SUFFIX}`;
}
function latestCompaction(branch: readonly Json[]): Json | undefined {
	return [...branch].reverse().find((entry) => entry.type === "compaction");
}
function check(engine: PayloadEngine, payload: unknown, expectation: Expectation, delta = false): void {
	engine.convert.assertProtectedOriginalPayload(payload, expectation, delta);
}
function fails(engine: PayloadEngine, payload: unknown, expectation: Expectation, detail: string, delta = false): void {
	throws(() => check(engine, payload, expectation, delta), (error: Error) => {
		ok(MISMATCH.test(error.message), error.message);
		ok(error.message.includes(detail), error.message);
		ok(!error.message.includes(BIG.slice(0, 40)));
		return true;
	});
}
/** `text` with one region-relative edit applied after the summary prefix. */
function edited(engine: PayloadEngine, text: string, edit: (region: string) => string): string {
	const prefix = engine.messages.COMPACTION_SUMMARY_PREFIX;
	const end = text.indexOf("</protected-original>\n\n") + "</protected-original>\n\n".length;
	return `${prefix}${edit(text.slice(prefix.length, end))}${text.slice(end)}`;
}

export const GUARDS: readonly Guard<PayloadEngine>[] = [
	{
		name: "the structural locator counts only the code-owned prefix of a user message text, in every payload shape",
		run(engine) {
			const branch = checkpoint(engine);
			const expectation = engine.convert.protectedOriginalExpectation(branch);
			const text = summaryText(engine, branch);
			ok(expectation.region.length > 9900 / 3);
			const noise = { role: "user", content: [{ type: "image", text }, { type: "output_text", text }, { type: "text", text: 42 }, { type: "text", text: `quoted: ${text}` }] };
			const shapes: Record<string, Json> = {
				completions: { messages: [{ role: "system", content: text }, { role: "user", content: text }, { role: "assistant", content: text }, noise] },
				anthropic: { messages: [{ role: "user", content: [{ type: "text", text, cache_control: { type: "ephemeral" } }] },
					{ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text }] }] },
					{ role: "assistant", content: [{ type: "text", text }] }] },
				responses: { input: [{ role: "user", content: [{ type: "input_text", text }] }, { type: "function_call_output", call_id: "c1", output: text },
					{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }] },
				bedrock: { messages: [{ role: "user", content: [{ text }] }, { role: "assistant", content: [{ text }] }] },
				gemini: { contents: [{ role: "user", parts: [{ text }] }, { role: "model", parts: [{ text }] }] },
			};
			for (const [name, payload] of Object.entries(shapes)) doesNotThrow(() => check(engine, payload, expectation), name);
			fails(engine, { messages: [noise, { role: "assistant", content: text }] }, expectation, "0 regions, expected 1");
			fails(engine, { contents: [{ role: "model", parts: [{ text }] }] }, expectation, "0 regions, expected 1");
		},
	},
	{
		name: "a checkpoint without a stored region expects zero regions, and a resident delta expects zero",
		run(engine) {
			const plain = linkedBranch(engine.intent, [], ["only turn"]);
			const legacy = [...plain, { type: "compaction", id: "legacy-c", parentId: plain.at(-1)?.id, timestamp: "", summary: "legacy body",
				firstKeptEntryId: plain.at(-1)?.id, tokensBefore: 1, details: { schema: "senpi.compaction.summary.v1", taskIntent: "old model text" } }];
			const empty = linkedBranch(engine.intent, [], ["kept"], { checkpoint: true, body: "empty record body" });
			for (const branch of [plain, legacy, empty]) {
				const expectation = engine.convert.protectedOriginalExpectation(branch);
				deepStrictEqual({ ...expectation }, { revision: 0, digest: "", region: "" });
				ok(Object.isFrozen(expectation));
				doesNotThrow(() => check(engine, { messages: [{ role: "user", content: summaryText(engine, empty) }] }, expectation));
			}
			const stored = checkpoint(engine);
			const text = summaryText(engine, stored);
			fails(engine, { messages: [{ role: "user", content: text }] }, engine.convert.protectedOriginalExpectation(empty), "1 regions, expected 0");
			const expectation = engine.convert.protectedOriginalExpectation(stored);
			doesNotThrow(() => check(engine, { messages: [{ role: "user", content: "a delta turn" }] }, expectation, true));
			fails(engine, { messages: [{ role: "user", content: text }] }, expectation, "1 regions, expected 0", true);
			fails(engine, { messages: [{ role: "user", content: "a delta turn" }] }, expectation, "0 regions, expected 1");
		},
	},
	{
		name: "the region must appear exactly once and byte for byte: duplicate, cut, revision, digest, middle byte and drop all fail",
		run(engine) {
			const branch = checkpoint(engine);
			const expectation = engine.convert.protectedOriginalExpectation(branch);
			const text = summaryText(engine, branch);
			const one = (content: string) => ({ input: [{ role: "user", content: [{ type: "input_text", text: content }] }] });
			doesNotThrow(() => check(engine, one(text), expectation));
			fails(engine, { input: [...one(text).input, ...one(text).input] }, expectation, "2 regions, expected 1");
			fails(engine, one(text.slice(0, text.indexOf("</protected-original>"))), expectation, "region differs");
			fails(engine, one(edited(engine, text, (region) => region.replace(`revision="${expectation.revision}"`, `revision="${expectation.revision + 1}"`))), expectation, "region differs");
			fails(engine, one(edited(engine, text, (region) => region.replace(expectation.digest, "0".repeat(64)))), expectation, "region differs");
			fails(engine, one(edited(engine, text, (region) => region.slice(0, region.length / 2) + region.slice(region.length / 2 + 1))), expectation, "region differs");
			fails(engine, one(edited(engine, text, () => "")), expectation, "0 regions, expected 1");
			ok(expectation.region.startsWith(`<protected-original version="1" revision="${expectation.revision}" digest="${expectation.digest}">`));
		},
	},
	{
		name: "a corrupt stored record throws before any request is built, and a summary region other than the stored record fails",
		run(engine) {
			const branch = checkpoint(engine);
			const compaction = branch.at(-1)!;
			const details = compaction.details as Json & { protectedOriginal: Json };
			const corrupt = [...branch.slice(0, -1), { ...compaction, details: { ...details, protectedOriginal: { ...details.protectedOriginal, digest: "0".repeat(64) } } }];
			throws(() => engine.convert.protectedOriginalExpectation(corrupt), /protected_original_invalid: digest/);
			const other = checkpoint(engine, "another body");
			const swapped = [...other.slice(0, -1), { ...other.at(-1)!, summary: compaction.summary }];
			fails(engine, { messages: [{ role: "user", content: summaryText(engine, swapped) }] }, engine.convert.protectedOriginalExpectation(swapped), "region differs");
		},
	},
	{
		name: "a remote checkpoint stores the region outside the opaque items and its replay puts it back exactly once",
		async run(engine) {
			const receiver = startReceiver();
			try {
				const earlier = linkedBranch(engine.intent, [["earlier original"]], ["earlier kept"], { checkpoint: true });
				const branch = linkedBranch(engine.intent, [BLOCKS], ["kept after"], { previous: earlier });
				const route = remoteRoute(branch, receiver.baseUrl);
				const events: Json[] = [];
				const result = await engine.remote.runOpenAiRemoteCompaction(route.ctx, route.event, (data) => events.push(data), { now: () => 1_763_500_000_000 });
				strictEqual(result.status, "accepted");
				strictEqual(receiver.compacts().length, 1);
				const compaction = result.compaction as Json & { summary: string; details: Json & { replacementInput: Json[]; origin: unknown } };
				const resolved = engine.intent.resolveProtectedOriginal(branch);
				ok(resolved.ok && resolved.snapshot);
				const region = engine.intent.renderProtectedOriginal(resolved.snapshot);
				strictEqual(compaction.summary.slice(0, region.length), region);
				strictEqual(occurrences(compaction.summary, "<protected-original"), 1);
				deepStrictEqual(compaction.details.protectedOriginal, resolved.snapshot);
				ok(!("intentProtection" in compaction.details));
				strictEqual(engine.intent.protectedCompactionError(compaction, branch), undefined);
				const prefix = engine.messages.COMPACTION_SUMMARY_PREFIX;
				const request = receiver.compacts()[0]!.body;
				ok(strings(request).some((text) => text.startsWith(prefix)), "the request carried the earlier checkpoint");
				strictEqual(occurrences(request, "<source-user-text>"), 0);
				const items = compaction.details.replacementInput;
				ok(!items.some((item) => strings(item.content).some((text) => text.startsWith(prefix))), "no code-owned summary copy is retained");
				ok(items.some((item) => item.role === "user" && strings(item.content).includes(BLOCKS.join("\n"))), "retained user text stays");
				const opaque = items.find((item) => item.type === "compaction");
				deepStrictEqual(opaque, { type: "compaction", id: "cmp_item_1", encrypted_content: `${OPAQUE}-1` });
				strictEqual(occurrences(items, region), 0);
				const stored = { type: "compaction", id: "remote-c", parentId: branch.at(-1)?.id, timestamp: "2026-11-19T00:00:02.000Z", ...JSON.parse(JSON.stringify(compaction)) };
				const next = [...branch, stored];
				const replay = engine.nativeReplay(next, receiver.baseUrl, compaction.details.origin, "next turn");
				ok(replay.events.some((event) => event.action === "remote_payload_rewritten"), JSON.stringify(replay.events));
				const input = replay.rewritten?.input as Json[];
				const at = input.findIndex((item) => item.type === "compaction");
				deepStrictEqual(input[at], opaque);
				deepStrictEqual(input[at + 1], engine.convert.protectedOriginalItem(region));
				check(engine, replay.rewritten, engine.convert.protectedOriginalExpectation(next));
				strictEqual(occurrences(replay.rewritten, region), 1);
				deepStrictEqual(decodeRegion(region, engine.intent.PROTECTED_ORIGINAL_CLOSE).map((record) => record.textBlocks), [["earlier original"], [...BLOCKS]]);
				deepStrictEqual(engine.convert.remoteCheckpointInput({ replacementInput: [opaque] }, undefined), [opaque]);
				deepStrictEqual(engine.convert.remoteCheckpointInput({ replacementInput: [opaque] }, resolved.snapshot), [opaque, engine.convert.protectedOriginalItem(region)]);
			} finally {
				await receiver.close();
			}
		},
	},
	{
		name: "the overflow budget of a remote checkpoint counts its protected region item, and a legacy checkpoint keeps its own input",
		async run(engine) {
			const receiver = startReceiver();
			try {
				const branch = linkedBranch(engine.intent, [BLOCKS], ["kept after"]);
				const route = remoteRoute(branch, receiver.baseUrl);
				const result = await engine.remote.runOpenAiRemoteCompaction(route.ctx, route.event, undefined, { now: () => 1_763_500_000_000 });
				strictEqual(result.status, "accepted");
				const compaction = result.compaction as Json & { details: Json & { replacementInput: Json[]; protectedOriginal: unknown } };
				const { wouldCompactionOverflow } = await import(engine.lab.path("core/extensions/builtin/compaction/rejected-recovery.js"));
				const { estimateTokens } = await import(engine.lab.path("core/compaction/index.js"));
				const tokens = (items: unknown[]) => estimateTokens({ role: "user", content: JSON.stringify(items) }) as number;
				const full = tokens(engine.convert.remoteCheckpointInput(compaction.details, compaction.details.protectedOriginal as never));
				const opaque = tokens(compaction.details.replacementInput);
				ok(full - opaque >= 1_000, `the region item is large: ${full} vs ${opaque}`);
				const settings = { reserveTokens: 1_000, reserveScalingEnabled: false };
				const model = (budget: number) => ({ provider: "openai", api: "openai-responses", id: "e3-budget", contextWindow: budget + 1_000 });
				strictEqual(wouldCompactionOverflow(branch, compaction, true, model(full), settings), false);
				strictEqual(wouldCompactionOverflow(branch, compaction, true, model(full - 1), settings), true, "the region item tokens count");
				const { protectedOriginal: _record, ...legacyDetails } = compaction.details;
				const legacy = { ...compaction, details: legacyDetails };
				strictEqual(wouldCompactionOverflow(branch, legacy, true, model(opaque), settings), false);
				strictEqual(wouldCompactionOverflow(branch, legacy, true, model(opaque - 1), settings), true);
			} finally {
				await receiver.close();
			}
		},
	},
	{
		name: "an untrusted record sends no remote compaction request",
		async run(engine) {
			const receiver = startReceiver();
			try {
				const branch = [userEntry("c1", "a", receipt("dup", ["a"])), userEntry("c2", "b", receipt("dup", ["b"])), userEntry("c3", "kept")];
				const route = remoteRoute(branch, receiver.baseUrl);
				const result = await engine.remote.runOpenAiRemoteCompaction(route.ctx, route.event, undefined, {});
				strictEqual(result.status, "ineligible");
				strictEqual(receiver.requests.length, 0);
			} finally {
				await receiver.close();
			}
		},
	},
];

/** The open array that holds the compaction summary message, and that message's index (for a late hook's edits). */
function summaryMessage(payload: Json, start: string): { list: Json[]; index: number } {
	for (const key of ["messages", "input"]) {
		const list = payload[key];
		if (!Array.isArray(list)) continue;
		const index = list.findIndex((item: Json) => strings(item.content).some((text) => text.startsWith(start)));
		if (index >= 0) return { list, index };
	}
	throw new Error("fixture_summary_message_missing");
}
function mapStructural(value: unknown, start: string, edit: (text: string) => string): unknown {
	if (typeof value === "string") return value.startsWith(start) ? edit(value) : value;
	if (Array.isArray(value)) return value.map((item) => mapStructural(item, start, edit));
	if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapStructural(item, start, edit)]));
	return value;
}

async function compacted(engine: PayloadEngine, api: "openai-completions" | "openai-responses"): Promise<PayloadHarness> {
	const harness = await engine.open(api);
	await harness.prompt(`${api}-1`, BLOCKS.join(""), BLOCKS);
	await harness.prompt(`${api}-2`, "y".repeat(2000));
	await harness.session.compact();
	return harness;
}

export const BEHAVIOR_GUARDS: readonly Guard<PayloadEngine>[] = [
	{
		name: "final native and JSON requests preserve exact originals",
		async run(engine) {
			for (const api of ["openai-completions", "openai-responses"] as const) {
				const harness = await engine.open(api);
				try {
					await harness.prompt(`${api}-1`, BLOCKS.join(""), BLOCKS);
					await harness.prompt(`${api}-2`, "y".repeat(2000));
					const none = engine.convert.protectedOriginalExpectation([]);
					for (const turn of harness.receiver.turns()) check(engine, turn.body, none);
					await harness.session.compact();
					const branch = harness.session.sessionManager.getBranch();
					const latest = latestCompaction(branch)!;
					const details = latest.details as Json & { schema: string; protectedOriginal: { revision: number; digest: string } };
					strictEqual(details.schema, api === "openai-responses" ? "senpi.compaction.openai-remote.v1" : "senpi.compaction.summary.v1");
					strictEqual(harness.receiver.compacts().length, api === "openai-responses" ? 1 : 0);
					const expectation = engine.convert.protectedOriginalExpectation(branch);
					ok(String(latest.summary).startsWith(expectation.region));
					ok(expectation.region.startsWith(`<protected-original version="1" revision="${details.protectedOriginal.revision}" digest="${details.protectedOriginal.digest}">`));
					const answer = await harness.prompt(`${api}-3`, "after the checkpoint");
					strictEqual(answer.at(-1)?.stopReason, "stop", String(answer.at(-1)?.errorMessage));
					const body = harness.receiver.turns().at(-1)!.body;
					strictEqual(occurrences(body, expectation.region), 1, api);
					ok(strings(body).some((text) => text.startsWith(`${engine.messages.COMPACTION_SUMMARY_PREFIX}${expectation.region}`)), api);
					const records = decodeRegion(expectation.region, engine.intent.PROTECTED_ORIGINAL_CLOSE);
					deepStrictEqual(records.find((record) => record.inputId === `${api}-1`)?.textBlocks, [...BLOCKS]);
					strictEqual(Buffer.byteLength(records.find((record) => record.inputId === `${api}-1`)?.textBlocks[1] ?? "", "utf8"), 9900);
					check(engine, body, expectation);
				} finally {
					await harness.close();
				}
			}
		},
	},
	{
		name: "late transformation loss blocks every send",
		async run(engine) {
			const harness = await compacted(engine, "openai-completions");
			try {
				const start = engine.convert.PROTECTED_ORIGINAL_MESSAGE_START;
				const close = "</protected-original>\n\n";
				const cases: Record<string, (payload: Json) => Json | undefined> = {
					revision: (payload) => mapStructural(payload, start, (text) => text.replace(/revision="(\d+)"/, (_, n) => `revision="${Number(n) + 1}"`)) as Json,
					digest: (payload) => mapStructural(payload, start, (text) => text.replace(/digest="[0-9a-f]{64}"/, `digest="${"0".repeat(64)}"`)) as Json,
					"middle byte": (payload) => mapStructural(payload, start, (text) => { const at = Math.floor(text.indexOf(close) / 2); return text.slice(0, at) + text.slice(at + 1); }) as Json,
					drop: (payload) => mapStructural(payload, start, (text) => text.slice(0, text.indexOf("<protected-original")) + text.slice(text.indexOf(close) + close.length)) as Json,
					duplicate: (payload) => { const copy = structuredClone(payload); const found = summaryMessage(copy, start); found.list.push(structuredClone(found.list[found.index]!)); return copy; },
					"in-place edit then a thrown hook error": (payload) => { const found = summaryMessage(payload, start); found.list.splice(found.index, 1); throw new Error("late hook failed"); },
				};
				for (const [name, hook] of Object.entries(cases)) {
					const sent = harness.receiver.turns().length;
					const before = readFileSync(harness.session.sessionManager.getSessionFile(), "utf8");
					harness.lateHook = hook;
					const answer = await harness.prompt(`late-${name.replaceAll(" ", "-")}`, `late ${name}`);
					strictEqual(harness.receiver.turns().length, sent, `${name}: nothing was sent`);
					strictEqual(answer.at(-1)?.stopReason, "error", name);
					ok(MISMATCH.test(String(answer.at(-1)?.errorMessage)), `${name}: ${String(answer.at(-1)?.errorMessage)}`);
					const after = readFileSync(harness.session.sessionManager.getSessionFile(), "utf8");
					ok(after.startsWith(before), `${name}: the stored session file is kept`);
				}
				harness.lateHook = undefined;
				const sent = harness.receiver.turns().length;
				const answer = await harness.prompt("late-none", "no late change");
				strictEqual(answer.at(-1)?.stopReason, "stop");
				strictEqual(harness.receiver.turns().length, sent + 1);
			} finally {
				await harness.close();
			}
			const native = await compacted(engine, "openai-responses");
			try {
				const sent = native.receiver.turns().length;
				native.lateHook = (payload) => mapStructural(payload, engine.convert.PROTECTED_ORIGINAL_MESSAGE_START,
					(text) => text.slice(0, text.indexOf("<protected-original")) + text.slice(text.indexOf("</protected-original>\n\n") + 23)) as Json;
				const answer = await native.prompt("native-late", "native late change");
				strictEqual(native.receiver.turns().length, sent);
				ok(MISMATCH.test(String(answer.at(-1)?.errorMessage)));
			} finally {
				await native.close();
			}
		},
	},
	{
		name: "the dispatch passes its frozen expectation and leaves Claude SDK options and Cursor run requests to their own lanes",
		async run(engine) {
			const harness = await engine.open("scripted");
			try {
				await harness.prompt("scripted-1", BLOCKS.join(""), BLOCKS);
				await harness.prompt("scripted-2", "z".repeat(2000));
				await harness.session.compact();
				const expectation = engine.convert.protectedOriginalExpectation(harness.session.sessionManager.getBranch());
				ok(expectation.region);
				const sdkOptions = { model: "claude-sonnet-4-5", systemPrompt: "x", settings: {} };
				const cursor = { conversationState: { turns: [] }, action: { case: "userMessage" } };
				harness.probes.push(
					{ payload: sdkOptions, model: { api: "claude-sdk-oauth", provider: "anthropic-subscription" } },
					{ payload: cursor, model: { api: "cursor-agent", provider: "cursor" } },
					{ payload: { messages: [] }, model: { api: "openai-completions", provider: "e2-scripted" } },
				);
				await harness.prompt("scripted-3", "probe");
				const result = harness.probeResults.at(-1)!;
				const [claude, binary] = result.outcomes;
				ok(claude?.ok && JSON.stringify(claude.payload) === JSON.stringify(sdkOptions), JSON.stringify(claude));
				ok(binary?.ok && JSON.stringify(binary.payload) === JSON.stringify(cursor), JSON.stringify(binary));
				const third = result.outcomes[2]!;
				ok(!third.ok && third.error.startsWith("protected_original_payload_mismatch: 0 regions, expected 1"), JSON.stringify(third));
				const passed = result.options.protectedOriginal as Expectation;
				deepStrictEqual({ ...passed }, { ...expectation });
				ok(Object.isFrozen(passed));
			} finally {
				await harness.close();
			}
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PAYLOAD_PATCH, anchor: "+    const region = stored === undefined ? \"\" : renderProtectedOriginal(stored);", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+    if (protectedOriginal === undefined)", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+    if (value === null || typeof value !== \"object\" || seen.has(value))", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+    if (!Array.isArray(value) && value.role === \"user\") {", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+            if (typeof part === \"string\")", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+            else if (isRecord(part) && typeof part.text === \"string\"", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+    const expected = expectation.region && !delta ? 1 : 0;", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+    if (found.length !== expected)", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+    if (expected === 1 && found[0] !== expectation.region)", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+                    if (requestModel?.api !== CLAUDE_SDK_OAUTH_API_ID && requestModel?.api !== \"cursor-agent\")", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+    const replacementInput = result.details.replacementInput.filter((item) => !retainedUserText(item)?.startsWith(COMPACTION_SUMMARY_PREFIX));", lines: 1 },
	{ file: PAYLOAD_PATCH, anchor: "+        ...remoteCheckpointInput(remote, compactionResult.details.protectedOriginal),", lines: 1 },
];
