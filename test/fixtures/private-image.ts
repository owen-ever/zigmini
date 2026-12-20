import { deflateSync } from "node:zlib";

/** Synthetic PNG and JPEG files for the picture path of the private string check (bug 642); never a real picture. */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
	let c = 0xffffffff;
	for (const value of bytes) c = CRC_TABLE[(c ^ value) & 255]! ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

export const bytes = (text: string) => new TextEncoder().encode(text);

export function concat(...parts: readonly Uint8Array[]): Uint8Array {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

/** One PNG chunk with its length and real CRC. */
export function pngChunk(type: string, data: Uint8Array): Uint8Array {
	const out = new Uint8Array(12 + data.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length);
	out.set(bytes(type), 4);
	out.set(data, 8);
	view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
	return out;
}

/** Bytes of a fixed pseudo-random sequence (xorshift32), like compressed data. */
export function noise(seed: number, length: number): Uint8Array {
	let x = seed >>> 0 || 1;
	const out = new Uint8Array(length);
	for (let i = 0; i < length; i++) {
		x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
		out[i] = x & 255;
	}
	return out;
}

/** A PNG: IHDR, the given chunks, one IDAT (deflated random pixels unless given) and IEND, then any trailing bytes. */
export function makePng(input: { readonly chunks?: readonly Uint8Array[]; readonly idat?: Uint8Array; readonly trailing?: Uint8Array } = {}): Uint8Array {
	const size = 16;
	const header = new Uint8Array(13);
	const view = new DataView(header.buffer);
	view.setUint32(0, size);
	view.setUint32(4, size);
	header[8] = 8;
	header[9] = 2;
	const idat = input.idat ?? new Uint8Array(deflateSync(noise(7, size * (size * 3 + 1))));
	return concat(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk("IHDR", header), ...input.chunks ?? [],
		pngChunk("IDAT", idat), pngChunk("IEND", new Uint8Array()), input.trailing ?? new Uint8Array());
}

/** One JPEG marker segment with its big-endian length. */
export function jpegSegment(marker: number, data: Uint8Array): Uint8Array {
	return concat(new Uint8Array([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255]), data);
}

/** Entropy-coded scan data: every 0xff stuffed with 0x00, as a JPEG encoder writes it. */
export function stuffed(data: Uint8Array): Uint8Array {
	const out: number[] = [];
	for (const value of data) {
		out.push(value);
		if (value === 0xff) out.push(0);
	}
	return Uint8Array.from(out);
}

const SCAN_HEADER = new Uint8Array([1, 1, 0, 0, 63, 0]);

/** A JPEG: SOI, APP0 (JFIF), the given segments, one scan (SOS header and its data) per entry of scans, EOI, trailing bytes. */
export function makeJpeg(input: { readonly segments?: readonly Uint8Array[]; readonly scans?: readonly Uint8Array[]; readonly trailing?: Uint8Array } = {}): Uint8Array {
	const scans = (input.scans ?? [stuffed(noise(11, 512))]).map((data) => concat(jpegSegment(0xda, SCAN_HEADER), data));
	return concat(new Uint8Array([0xff, 0xd8]), jpegSegment(0xe0, concat(bytes("JFIF"), new Uint8Array([0, 1, 1, 0, 0, 1, 0, 1, 0, 0]))),
		...input.segments ?? [], ...scans, new Uint8Array([0xff, 0xd9]), input.trailing ?? new Uint8Array());
}
