// Bug 642: the parts of a PNG or JPEG that can hold text, without the compressed pixel data. Compressed pixels are not text,
// but read as text they hold email-shaped runs by chance (about one per 31 MB of random bytes), and a plain screenshot was
// refused by the git guard and `zigmini scan`. Like dex-strings.ts (bug 178), the format is found by its signature, never by
// the file name. A malformed picture is not trusted: the caller reads it whole like any other binary.
import { inflateSync } from "node:zlib";

/** Zero bytes after each part: NUL is never printable in UTF-8, and four of them end a run at both UTF-16LE byte alignments. */
const GAP = 4;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
/** PNG chunks of compressed pixels: IDAT, and the frames of an animated PNG. */
const PIXEL_CHUNKS: ReadonlySet<string> = new Set(["IDAT", "fdAT"]);
const JPEG_SCAN = 0xda;
const JPEG_END = 0xd9;

/** A zlib stream's content, or null when it is not a valid one. */
function inflated(data: Uint8Array): Uint8Array | null {
	try {
		return new Uint8Array(inflateSync(data));
	} catch (error) {
		if (error instanceof Error && "code" in error) return null;
		throw error;
	}
}

/** The text-bearing parts of one PNG chunk: the decompressed text of zTXt and compressed iTXt, every other chunk as it is. */
function chunkParts(type: string, data: Uint8Array): Uint8Array[] | null {
	const keywordEnd = data.indexOf(0);
	if (type === "zTXt") {
		if (keywordEnd < 0 || data[keywordEnd + 1] !== 0) return null;
		const text = inflated(data.subarray(keywordEnd + 2));
		return text === null ? null : [data.subarray(0, keywordEnd), text];
	}
	if (type === "iTXt") {
		const languageEnd = keywordEnd < 0 ? -1 : data.indexOf(0, keywordEnd + 3);
		const translatedEnd = languageEnd < 0 ? -1 : data.indexOf(0, languageEnd + 1);
		if (translatedEnd < 0) return null;
		const body = data.subarray(translatedEnd + 1);
		if (data[keywordEnd + 1] === 0) return [data];
		const text = data[keywordEnd + 2] === 0 ? inflated(body) : null;
		return text === null ? null : [data.subarray(0, translatedEnd), text];
	}
	return [data];
}

/** Every chunk from IHDR to IEND except the pixel chunks, then the bytes after IEND; null for a malformed chunk list. */
function pngParts(bytes: Uint8Array): Uint8Array[] | null {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const parts: Uint8Array[] = [];
	for (let at = PNG_SIGNATURE.length; at + 12 <= bytes.length;) {
		const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
		const end = at + 12 + view.getUint32(at);
		if (!/^[A-Za-z]{4}$/.test(type) || end > bytes.length || (at === PNG_SIGNATURE.length) !== (type === "IHDR")) return null;
		if (type === "IEND") {
			parts.push(bytes.subarray(end));
			return parts;
		}
		if (!PIXEL_CHUNKS.has(type)) {
			const chunk = chunkParts(type, bytes.subarray(at + 8, end - 4));
			if (chunk === null) return null;
			parts.push(...chunk);
		}
		at = end;
	}
	return null;
}

/** Where the entropy-coded data after a scan header ends: the first marker that is not a stuffed 0xff00 or a restart marker. */
function scanDataEnd(bytes: Uint8Array, from: number): number {
	for (let at = bytes.indexOf(0xff, from); at >= 0; at = bytes.indexOf(0xff, at + 1)) {
		const next = bytes[at + 1];
		if (next === undefined) break;
		if (next !== 0 && (next < 0xd0 || next > 0xd7)) return at;
	}
	return bytes.length;
}

/** Every marker segment's content without the scan data, then the bytes after EOI; null for a malformed segment list. */
function jpegParts(bytes: Uint8Array): Uint8Array[] | null {
	const parts: Uint8Array[] = [];
	for (let at = 2; at + 2 <= bytes.length;) {
		const marker = bytes[at + 1]!;
		if (bytes[at] !== 0xff) return null;
		if (marker === 0xff) {
			at += 1;
			continue;
		}
		if (marker === JPEG_END) {
			parts.push(bytes.subarray(at + 2));
			return parts;
		}
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
			at += 2;
			continue;
		}
		const end = at + 2 + ((bytes[at + 2] ?? 0) << 8 | (bytes[at + 3] ?? 0));
		if (end < at + 4 || end > bytes.length) return null;
		parts.push(bytes.subarray(at + 4, end));
		at = marker === JPEG_SCAN ? scanDataEnd(bytes, end) : end;
	}
	return null;
}

/**
 * The bytes of a well-formed PNG or JPEG that can hold text, each part followed by GAP zero bytes so that no printable run joins two
 * parts. Only the compressed pixel data is left out (PNG IDAT and fdAT, JPEG scan data); every other chunk or segment, known or
 * not, and anything after the end marker is kept. Null when the bytes are not a PNG or JPEG or are a malformed one.
 */
export function imageText(bytes: Uint8Array): Uint8Array | null {
	const png = PNG_SIGNATURE.every((value, index) => bytes[index] === value);
	const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
	const parts = png ? pngParts(bytes) : jpeg ? jpegParts(bytes) : null;
	if (parts === null) return null;
	const text = new Uint8Array(parts.reduce((sum, part) => sum + part.length + GAP, 0));
	let at = 0;
	for (const part of parts) {
		text.set(part, at);
		at += part.length + GAP;
	}
	return text;
}
