export type Recall = { index: number; draft: string };
export function createRecall(): Recall;
export function resetRecall(rec: Recall): void;
export function recallKey(
	ev: Pick<KeyboardEvent, "key" | "isComposing" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
	input: { value: string; selectionStart: number; selectionEnd: number },
	rec: Recall,
	history: readonly string[],
): string | null;
