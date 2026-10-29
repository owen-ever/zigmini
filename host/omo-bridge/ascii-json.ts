// Bug 220: Bun 1.4.2 rejects large multibyte JSON frames in the RPC regression.
// JSON escapes preserve every UTF-16 code unit while keeping wire text ASCII.
export function asciiJson(line: string): string {
	return line.replace(/[^\x00-\x7f]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
