import { MAX_MESSAGE_REFERENCES, resolveMessageReferences } from "./message-references.ts";
import type { MessageReference } from "./protocol.ts";
import type { Store } from "./store.ts";

/** A chat message the asker cites in a question's text, e.g. "[참조 #38109]". */
const REFERENCE_TOKEN = /\[참조 #(\d+)\]/g;
export const MAX_CONTEXT_TEXT = 4000;

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function citedSeqs(payload: Record<string, unknown>): number[] {
	const texts: string[] = [];
	for (const key of ["title", "detail"]) if (typeof payload[key] === "string") texts.push(payload[key]);
	if (Array.isArray(payload.questions)) {
		for (const q of payload.questions) {
			if (record(q) && typeof q.question === "string") texts.push(q.question);
			if (record(q) && typeof q.header === "string") texts.push(q.header);
		}
	}
	const seqs: number[] = [];
	for (const text of texts) {
		for (const match of text.matchAll(REFERENCE_TOKEN)) {
			const seq = Number(match[1]);
			if (Number.isSafeInteger(seq) && seq > 0 && !seqs.includes(seq)) seqs.push(seq);
		}
	}
	return seqs.slice(0, MAX_MESSAGE_REFERENCES);
}

/**
 * Quoted chat context for an inbox item: the messages the question cites, or for a main-conversation question
 * without a citation, the last assistant reply and the user message it answers. Each seq is checked by the same
 * rule as a message reference (stored, same conversation, a chat message); an unusable one is skipped, never
 * guessed. The result is a quotation only: it grants nothing and answers nothing.
 */
export function decisionContext(store: Store, conv: string, payload: Record<string, unknown>, fallbackUserSeq: number | null): MessageReference[] {
	let seqs = citedSeqs(payload);
	if (!seqs.length && fallbackUserSeq !== null) {
		seqs = [store.lastSeq(conv, "message.final"), fallbackUserSeq].filter((seq) => seq > 0);
		seqs = [...new Set(seqs)].sort((a, b) => a - b);
	}
	const context: MessageReference[] = [];
	for (const seq of seqs) {
		let reference: MessageReference | undefined;
		try {
			reference = resolveMessageReferences(store, conv, [seq])[0];
		} catch {
			continue;
		}
		if (!reference) continue;
		const text = reference.text.length > MAX_CONTEXT_TEXT ? `${reference.text.slice(0, MAX_CONTEXT_TEXT)}…` : reference.text;
		context.push({ seq: reference.seq, role: reference.role, text });
	}
	return context;
}
