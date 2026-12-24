/**
 * Bug 357 (plan task 2): the gateway's receipt for one accepted original input, sent beside `clientInputId` as the RPC
 * prompt option `originalInput`. The engine keeps these texts verbatim as protected originals across compaction.
 * Only an engine whose session state reports `originalInputProtectionVersion: 1` receives it; nothing new is sent to an
 * older engine, so it never silently drops a field the gateway relies on.
 */
export const ORIGINAL_INPUT_PROTECTION_VERSION = 1;

export type OriginalInputOrigin = "human" | "delegated";

export interface OriginalInputV1 {
	readonly version: 1;
	readonly inputId: string;
	readonly origin: OriginalInputOrigin;
	readonly receiptId: string;
	readonly textBlocks: readonly string[];
}

/**
 * Work 0d5f1d7d: in the engine's error for a stored summary whose protected record does not check out after a reopen (patch
 * compaction-original-reopen, session-manager.ts checkpointProtectionError). Its guard holds the two texts together.
 */
export const SUMMARY_DAMAGED = "protected_original_mismatch (checkpoint ";

/** True only for exactly version 1; a missing or other value proves no support. */
export function originalInputProtected(state: unknown): boolean {
	return typeof state === "object" && state !== null &&
		(state as { originalInputProtectionVersion?: unknown }).originalInputProtectionVersion === ORIGINAL_INPUT_PROTECTION_VERSION;
}

export function messageReceiptId(messageSeq: number): string {
	return `zgw:message:${messageSeq}`;
}

export function workCommandReceiptId(commandId: string): string {
	return `zgw:work-command:${commandId}`;
}

/**
 * One receipt from the accepted text, never from composed wire text. An input without text (images or documents only)
 * has nothing to protect and gets no receipt. Text is kept byte for byte: no trim, no normalization.
 */
export function originalInput(fields: { inputId: string; origin: OriginalInputOrigin; receiptId: string; text: string }): OriginalInputV1 | null {
	if (fields.text === "") return null;
	const receipt: OriginalInputV1 = { version: 1, inputId: fields.inputId, origin: fields.origin, receiptId: fields.receiptId,
		textBlocks: Object.freeze([fields.text]) };
	if (!validOriginalInput(receipt, fields.inputId)) throw new Error("original_input_invalid");
	return Object.freeze(receipt);
}

/** The engine contract: inputId equals the prompt's clientInputId, and every block is a string. */
export function validOriginalInput(value: unknown, clientInputId: unknown): value is OriginalInputV1 {
	if (typeof value !== "object" || value === null) return false;
	const v = value as Record<string, unknown>;
	return v.version === 1 && typeof v.inputId === "string" && v.inputId !== "" && v.inputId === clientInputId &&
		(v.origin === "human" || v.origin === "delegated") && typeof v.receiptId === "string" && v.receiptId !== "" &&
		Array.isArray(v.textBlocks) && v.textBlocks.length > 0 && v.textBlocks.every((block) => typeof block === "string");
}
