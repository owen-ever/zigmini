/**
 * `/compact` (improvement 230): the gateway asks the engine to summarize the conversation's session now (RPC `compact`)
 * and never sends the text to the model as a prompt.
 */
export const COMPACT_COMMAND = {
	name: "compact",
	description: "대화 요약(압축)하기, 예: /compact 결정 사항 위주로 (게이트웨이가 엔진에 바로 요청함)",
	source: "extension",
};

/** The extra summary instructions of a `/compact` message ("" for none), or null when the text is not that command. */
export function compactInstructions(text: string): string | null {
	const match = /^\/compact(?:\s+([\s\S]*))?$/i.exec(text.trim());
	return match ? (match[1] ?? "").trim() : null;
}
