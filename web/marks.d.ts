/** `false` hands a mark to Marked, `undefined` leaves it as typed. */
export interface MarkTokenizer {
	emStrong(src: string, masked: string, before: string): false | undefined;
	del(src: string, masked: string): false | undefined;
}
export function pairedMarks(): MarkTokenizer;
