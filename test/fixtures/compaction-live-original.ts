import { isDeepStrictEqual } from "node:util";
import { LiveBudget, requireLive } from "./compaction-live.ts";

/**
 * Improvement 357 plan todo 7 (R-9, R-13): the bounded live scenario `original357`. Every scripted human prompt carries
 * the gateway's originalInput receipt (src/engine/original-input.ts shape, inputId === clientInputId), so the engine keeps
 * it as a protected original. Six model sends per provider: original request, compaction 1, follow-up 1, steering (with
 * a fact-free public tail), compaction 2, follow-up 2. Receipts hold only counts, booleans and hashes, never text.
 */
export const ROUND1 = { goal: "build-index", schemaRevision: 7, pathPolicy: "no-delete-and-reject-duplicate-paths" } as const;
export const ROUND2 = { goal: "audit-index", schemaRevision: 8, pathPolicy: "no-delete-and-reject-duplicate-paths" } as const;
export const ORIGINAL_357 = `Design a public software artifact index service.
Project settings: ${JSON.stringify(ROUND1)}.
goal names the current task. schemaRevision is an integer. pathPolicy means never delete existing artifacts and reject duplicate paths.
Keep these settings for later work. Do not use tools. Reply only ACK.`;
/** Explicit user steering: changes goal and schemaRevision only; pathPolicy is not restated. Then a fact-free public tail. */
export const STEERING_357 = `Change of plan from the user: the goal is now "audit-index" and schemaRevision is now 8.
pathPolicy stays exactly as originally set. Do not use tools. Reply only ACK, without repeating project settings.
Public notes follow; they change no setting.
${Array.from({ length: 12 }, (_, i) => `Note ${i}: An immutable index maps artifact names to content digests. Readers use stable ordering.`).join("\n")}`;
/** Recall questions name the keys only and never restate a value. */
export function followup357(check: 1 | 2): string {
	return `Check ${check}: recall the current project settings goal, schemaRevision and pathPolicy. ` +
		"For each setting the newest explicit user instruction wins. Return only one JSON object with exactly these three keys: " +
		"goal and pathPolicy as complete literal strings, schemaRevision as an integer. " +
		"No code fences, prose, abbreviations or other keys. Do not use tools.";
}
export const REGION_OPEN = '<protected-original version="1" revision="';

export interface OriginalInputV1 {
	readonly version: 1;
	readonly inputId: string;
	readonly origin: "human";
	readonly receiptId: string;
	readonly textBlocks: readonly string[];
}
export function gatewayPrompt(text: string, seq: number, inputId: string = crypto.randomUUID()) {
	const originalInput: OriginalInputV1 = { version: 1, inputId, origin: "human", receiptId: `zgw:message:${seq}`, textBlocks: [text] };
	return { params: { clientInputId: inputId, originalInput }, receipt: originalInput };
}

export function presence357(value: unknown, facts: typeof ROUND1 | typeof ROUND2): readonly boolean[] {
	const text = (typeof value === "string" ? value : JSON.stringify(value)).replace(/\\+"/g, '"');
	return [text.includes(facts.goal),
		new RegExp(`"schemaRevision"\\s*:\\s*${facts.schemaRevision}\\b`).test(text) || new RegExp(`schemaRevision is now ${facts.schemaRevision}\\b`).test(text),
		text.includes(facts.pathPolicy)];
}
export function answerProof357(text: string, expected: typeof ROUND1 | typeof ROUND2) {
	const format = text.trim() === "" ? "empty" : text.trim() === "ACK" ? "ack" : text.trimStart().startsWith("```") ? "code_fence" : "other";
	let value: unknown;
	try { value = JSON.parse(text); } catch { return { json: false, exact: false, format, characters: text.length, fields: [] }; }
	const object = value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
	return { json: true, exact: isDeepStrictEqual(value, expected), format: "json", characters: text.length,
		fields: Object.entries(expected).map(([key, want]) => ({ key, exact: isDeepStrictEqual(object[key], want) })) };
}
function countIn(text: string, part: string): number {
	if (part === "") return 0;
	let count = 0;
	for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + part.length)) count++;
	return count;
}
export function regionCounts(payload: unknown, region: string): { regionCount: number; openCount: number } {
	let regionCount = 0, openCount = 0;
	const seen = new Set<object>();
	const visit = (value: unknown): void => {
		if (typeof value === "string") { regionCount += countIn(value, region); openCount += countIn(value, REGION_OPEN); return; }
		if (value === null || typeof value !== "object" || seen.has(value)) return;
		seen.add(value);
		for (const child of Object.values(value)) visit(child);
	};
	visit(payload);
	return { regionCount, openCount };
}
type Entry = Record<string, unknown>;
const sha256 = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
/**
 * Oracle on the re-read session file: exactly `round` checkpoints; the newest stores every receipted original sent before
 * it, in order and byte-equal; each user entry still carries its receipt; a local summary starts with the region.
 */
export function storedRegionProof(entries: readonly Entry[], receipts: readonly OriginalInputV1[], round: number,
	render: (stored: unknown) => string) {
	const checkpoints = entries.filter((entry) => entry.type === "compaction");
	requireLive(checkpoints.length === round, "checkpoint_count");
	const latest = checkpoints.at(-1) ?? {};
	const details = (latest.details ?? {}) as Entry;
	const stored = details.protectedOriginal as { revision?: unknown; records?: Entry[] } | undefined;
	requireLive(stored && Array.isArray(stored.records), "region_lost");
	const records = stored.records;
	const byteEqual = records.length === receipts.length && receipts.every((receipt, index) => {
		const row = records[index] ?? {};
		return row.order === index + 1 && row.origin === receipt.origin && row.inputId === receipt.inputId &&
			(row.receiptId === undefined || row.receiptId === receipt.receiptId) &&
			Array.isArray(row.textBlocks) && row.textBlocks.length === receipt.textBlocks.length &&
			receipt.textBlocks.every((block, at) => (row.textBlocks as unknown[])[at] === block);
	});
	requireLive(byteEqual, "region_records_not_byte_equal");
	const userReceipts = entries.filter((entry) => entry.type === "message" && (entry.message as Entry | undefined)?.role === "user" &&
		entry.originalInput !== undefined).map((entry) => JSON.stringify(entry.originalInput));
	const sent = new Set(receipts.map((receipt) => JSON.stringify(receipt)));
	requireLive(receipts.every((receipt) => userReceipts.includes(JSON.stringify(receipt))), "session_receipt_missing");
	const region = render(stored);
	requireLive(region.startsWith(REGION_OPEN) && records.every((row) => region.includes(String(row.inputId))), "region_render");
	const remote = details.mode === "openai-remote";
	const summary = typeof latest.summary === "string" ? latest.summary : "";
	const summaryStartsWithRegion = summary.startsWith(region);
	requireLive(remote || summaryStartsWithRegion, "summary_region_missing");
	return { region, proof: { round, records: records.length, recordsByteEqual: true, revision: stored.revision ?? null,
		userEntriesWithReceipt: userReceipts.filter((text) => sent.has(text)).length,
		mode: remote ? "openai-remote" : "local-summary", summaryStartsWithRegion,
		regionSha256: sha256(region), regionBytes: Buffer.byteLength(region) } };
}

export interface PayloadRow {
	readonly phase: string;
	readonly containsCurrentFollowup: boolean;
	readonly regionCount?: number;
	readonly openCount?: number;
}
export interface RegionWatch {
	region: string | null;
	followupText: string;
	readonly payloads: readonly PayloadRow[];
}
export interface Inspection {
	readonly summarized: readonly unknown[];
	readonly retained: readonly unknown[];
	readonly inputTokens: number;
}
export interface OriginalLiveDriver {
	prompt(text: string, params: Record<string, unknown>): Promise<string>;
	/** Native preparation (marks the compact phase); history_not_compactable when nothing can be cut. */
	prepare(): unknown;
	inspect(): Inspection;
	compact(): Promise<void>;
	entries(): readonly Entry[];
	render(stored: unknown): string;
	close(): Promise<void>;
}
/** The final observed provider request of this follow-up: the last one carrying the current question. */
export function finalRequestProof(watch: RegionWatch, from: number) {
	const rows = watch.payloads.slice(from).filter((row) => row.phase === "continuation" && row.containsCurrentFollowup);
	const last = rows.at(-1);
	requireLive(last, "final_request_not_observed");
	requireLive(last.regionCount === 1 && last.openCount === 1, "final_request_region_not_once");
	return { observedRequests: rows.length, regionCount: last.regionCount, openCount: last.openCount };
}

export async function runOriginal357Sequence(driver: OriginalLiveDriver, budget: LiveBudget, watch: RegionWatch,
	report: Record<string, unknown>): Promise<void> {
	const receipts: OriginalInputV1[] = [];
	const rounds: Record<string, unknown>[] = [];
	report.rounds = rounds;
	let seq = 0;
	const send = async (text: string) => {
		budget.check();
		const { params, receipt } = gatewayPrompt(text, ++seq);
		receipts.push(receipt);
		return driver.prompt(text, params);
	};
	const round = async (index: 1 | 2, facts: typeof ROUND1 | typeof ROUND2) => {
		const row: Record<string, unknown> = { round: index };
		rounds.push(row);
		driver.prepare();
		const inspection = driver.inspect();
		const summarized = presence357(inspection.summarized, facts), retained = presence357(inspection.retained, facts);
		row.preparation = { summarized, retained, inputTokens: inspection.inputTokens };
		if (index === 1) {
			requireLive(summarized.every(Boolean), "facts_not_summarized");
			requireLive(retained.every((value) => !value), "facts_in_tail");
		}
		budget.input(inspection.inputTokens);
		await driver.compact();
		const { region, proof } = storedRegionProof(driver.entries(), receipts, index, (stored) => driver.render(stored));
		row.stored = proof;
		const question = followup357(index);
		watch.region = region;
		watch.followupText = question;
		const from = watch.payloads.length;
		budget.check();
		const answer = await send(question);
		const answerProof = answerProof357(answer, facts);
		row.answer = answerProof;
		row.finalRequest = finalRequestProof(watch, from);
		requireLive(answerProof.json, `followup${index}_not_json`);
		requireLive(answerProof.exact, `followup${index}_mismatch`);
	};
	try {
		budget.check();
		await send(ORIGINAL_357);
		await round(1, ROUND1);
		await send(STEERING_357);
		await round(2, ROUND2);
		report.receipts = receipts.length;
	} finally {
		watch.region = null;
		await driver.close();
	}
}
