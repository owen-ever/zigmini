// Bug 385 (R-9', stage A): replay the 12 recorded summary responses of the 2026-11-19 work session through the real engine
// summary code, with no model call. Not part of test:all (it needs the prepared replay root, which holds conversation
// text and is never committed). Run: REPLAY_ROOT=<root> REPLAY_ENGINE=before|lab bun test/runtime/compaction-replay-385.ts
// The root holds session/work-2db2011d.jsonl, sdk/*.jsonl (recorded SDK responses) and engine/<name>/node_modules.
// Output: one JSON object on stdout with counts, kinds and SHA-256 hashes only (no response or conversation text).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.env.REPLAY_ROOT;
const ENGINE = process.env.REPLAY_ENGINE ?? "lab";
if (!ROOT) throw new Error("replay_root_missing: set REPLAY_ROOT");
const C = join(ROOT, "engine", ENGINE, "node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/compaction");
const speculative = await import(join(C, "speculative.js"));
const intent = await import(join(C, "task-intent.js"));

type Json = Record<string, any>;
const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
const occurrences = (text: string, value: string) => (value ? text.split(value).length - 1 : 0);

// The session as it was before the one compaction that applied (11:43Z): the entries every failed attempt summarized.
const entries: Json[] = [];
for (const line of readFileSync(join(ROOT, "session", "work-2db2011d.jsonl"), "utf8").split("\n")) {
	if (!line) continue;
	let entry: Json;
	try { entry = JSON.parse(line); } catch { continue; }
	if (entry.type === "compaction" && String(entry.timestamp).startsWith("2026-11-19T11:43")) break;
	entries.push(entry);
}
const lastCompaction = entries.filter((entry) => entry.type === "compaction").at(-1);
if (!lastCompaction) throw new Error("replay_previous_checkpoint_missing");

function recorded(file: string) {
	const objects = readFileSync(join(ROOT!, "sdk", file), "utf8").split("\n").filter(Boolean)
		.map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean) as Json[];
	const answer = objects.filter((object) => object.type === "assistant").pop();
	const user = objects.find((object) => object.type === "user");
	const content = user?.message?.content;
	const userText: string = typeof content === "string" ? content : (content ?? []).map((block: Json) => block.text ?? "").join("\n");
	const text: string = (answer?.message?.content ?? []).filter((block: Json) => block.type === "text").map((block: Json) => block.text).join("");
	return { answer, text, userText, ts: String(answer?.timestamp ?? ""), stop: answer?.message?.stop_reason };
}

const model = { api: "claude-sdk-oauth", provider: "anthropic-subscription", id: "claude-sonnet-5-5", contextWindow: 1_000_000, maxTokens: 64_000 };
const files = readdirSync(join(ROOT, "sdk")).filter((file) => file.endsWith(".jsonl"))
	.filter((file) => readFileSync(join(ROOT!, "sdk", file), "utf8").includes("Immutable provenance of the original task"))
	.map((file) => ({ file, response: recorded(file) })).sort((left, right) => left.response.ts.localeCompare(right.response.ts));

/** A summary context whose model runtime answers with one recorded response and keeps the prompt the engine built. */
function replayContext(response: ReturnType<typeof recorded>, key: string) {
	const prompts: string[] = [];
	let calls = 0;
	const usage = response.answer?.message?.usage ?? {};
	const input = (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
	// claude-sdk-oauth maps the SDK end_turn stop to the engine's "stop".
	const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: 0,
		stopReason: response.stop === "end_turn" ? "stop" : response.stop, content: [{ type: "text", text: response.text }],
		usage: { input, output: usage.output_tokens ?? 0, cacheRead: 0, cacheWrite: 0, totalTokens: input, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
	const stream = (_model: unknown, request: { messages: readonly Json[] }) => {
		calls++;
		const last = request.messages.at(-1);
		prompts.push(Array.isArray(last?.content) ? last.content.map((block: Json) => block.text ?? "").join("\n") : String(last?.content ?? ""));
		const result = Promise.resolve(message);
		return { result: () => result, async *[Symbol.asyncIterator]() { yield { type: "done", message: await result }; } };
	};
	const context = {
		model, getCompactionModel: () => model, getCompactionSettings: () => ({ model: "auto" }),
		sessionManager: { getSessionFile: () => `replay:${key}`, getSessionId: () => `replay:${key}` },
		modelRegistry: { modelRuntime: { prepareRequest: async (requested: object) => ({ model: requested, options: {} }), stream } },
	};
	return { context, prompts, calls: () => calls };
}

function snapshotFor(branch: Json[], previousSummary: string, customInstructions: string | undefined) {
	return {
		generation: 1, origin: "blocking", model, contextWindow: model.contextWindow, promptVariant: "update", customInstructions,
		preparation: { messagesToSummarize: [], turnPrefixMessages: [], previousSummary, firstKeptEntryId: "replay", tokensBefore: 0, settings: {} },
		branchEntries: branch, systemPrompt: "", tools: [],
	};
}

const interpretation: string | undefined = intent.resolveInheritedTaskIntent(entries);
const rows: Json[] = [];
let lastAccepted: Json | undefined;
for (const { file, response } of files) {
	const customInstructions = /<custom-instructions>\n([\s\S]*?)\n<\/custom-instructions>\s*$/.exec(response.userText)?.[1];
	const run = replayContext(response, file);
	const row: Json = { responseSha256: sha(response.text), stop: response.stop };
	try {
		const compaction = await speculative.runExtensionCompaction(run.context, snapshotFor(entries, lastCompaction.summary, customInstructions));
		const record = compaction?.details?.protectedOriginal;
		const region: string | undefined = intent.stripProtectedOriginal?.(compaction.summary).region;
		Object.assign(row, { result: "accepted", regions: occurrences(compaction.summary, "<protected-original"),
			interpretationInRegion: region ? occurrences(region, interpretation ?? "") : 0,
			records: record?.records?.length ?? null, revision: record?.revision ?? null, summarySha256: sha(compaction.summary) });
		lastAccepted = compaction;
	}
	catch (error) {
		const failure = speculative.compactionFailure(error, model);
		Object.assign(row, { result: "failed", kind: failure.kind, changedProtectedTaskIntent: error instanceof Error && error.message === "Compaction changed protected task intent" });
	}
	const prompt = run.prompts[0] ?? "";
	Object.assign(row, { scriptedResponses: run.calls(), interpretationInPrompt: occurrences(prompt, interpretation ?? ""),
		regionsInPrompt: occurrences(prompt, "<protected-original"), taskIntentTagsInPrompt: occurrences(prompt, "<task-intent>") });
	rows.push(row);
}

// R-6' test 4: after the upgrade, one receipted input is protected byte for byte by the next compaction.
let receipted: Json | undefined;
if (lastAccepted && typeof intent.renderProtectedOriginal === "function") {
	const text = "합성 영수증 입력: keep every earlier constraint; \"quoted\" \\ $& $' 🧪\r\n  끝";
	const input = { version: 1, inputId: "replay-synthetic-1", origin: "human", receiptId: "replay-receipt-1", textBlocks: [text] };
	const stored = { type: "compaction", id: "replay-compaction-1", parentId: entries.at(-1)?.id ?? null, timestamp: "2026-11-19T12:00:00.000Z",
		firstKeptEntryId: "replay", tokensBefore: 0, ...JSON.parse(JSON.stringify(lastAccepted)) };
	const user = { type: "message", id: "replay-synthetic-entry", parentId: stored.id, timestamp: "2026-11-19T12:00:01.000Z",
		message: { role: "user", content: [{ type: "text", text }], timestamp: 0 }, originalInput: input };
	const branch = [...entries, stored, user];
	const { response } = files[0]!;
	const run = replayContext(response, "synthetic");
	const compaction = await speculative.runExtensionCompaction(run.context, snapshotFor(branch, stored.summary, undefined));
	const region: string | undefined = intent.stripProtectedOriginal(compaction.summary).region;
	const close = region?.split("\n").indexOf(intent.PROTECTED_ORIGINAL_CLOSE) ?? -1;
	const decoded = region ? region.split("\n").slice(2, close).map((line) => JSON.parse(line)) : [];
	receipted = { regions: occurrences(compaction.summary, "<protected-original"), records: compaction.details.protectedOriginal.records.length,
		storedTextBlocksEqual: JSON.stringify(compaction.details.protectedOriginal.records[0]?.textBlocks) === JSON.stringify([text]),
		regionTextBlocksEqual: JSON.stringify(decoded[0]?.textBlocks) === JSON.stringify([text]),
		inputSha256: sha(text), regionRecordSha256: decoded[0] ? sha(decoded[0].textBlocks[0]) : null, regionSha256: region ? sha(region) : null,
		scriptedResponses: run.calls() };
}

const count = (predicate: (row: Json) => boolean) => rows.filter(predicate).length;
console.log(JSON.stringify({
	engine: ENGINE, responses: rows.length, accepted: count((row) => row.result === "accepted"),
	failed: count((row) => row.result === "failed"), failedChangedProtectedTaskIntent: count((row) => row.changedProtectedTaskIntent === true),
	failedKinds: [...new Set(rows.filter((row) => row.result === "failed").map((row) => row.kind))],
	acceptedEmptyRecordForm: count((row) => row.result === "accepted" && row.regions === 0 && row.records === 0 && row.revision === 0),
	// Every answer comes from the recorded files through a local stub runtime; nothing is sent to a provider.
	scriptedResponses: rows.reduce((total, row) => total + row.scriptedResponses, 0) + (receipted?.scriptedResponses ?? 0), providerRequests: 0,
	interpretation: { length: interpretation?.length ?? null, sha256: interpretation ? sha(interpretation) : null,
		inPromptOfEveryRequest: rows.every((row) => row.interpretationInPrompt >= 1),
		inAnyStoredRegion: rows.some((row) => (row.interpretationInRegion ?? 0) > 0) },
	rows, receipted,
}, null, 2));
