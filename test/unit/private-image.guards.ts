import { deepStrictEqual, ok } from "node:assert/strict";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type { Guard } from "../fixtures/mutation.ts";
import { bytes, concat, crc32, jpegSegment, makeJpeg, makePng, noise, pngChunk, stuffed } from "../fixtures/private-image.ts";
import { makeZip } from "./private-strings.guards.ts";

export interface Modules { readonly ps: typeof import("../../src/security/repo-scan.ts") }
const empty: Parameters<Modules["ps"]["scanBytes"]>[2] = { hashes: new Set<string>(), terms: [] };
// Built at run time so this file holds no address-shaped text of its own.
const email = ["synthetic", "invalidmail.org"].join("@");
/** The shortest kind of run that matched by chance in compressed pixels (bug 642): local part, @, label, dot, two letters. */
const chance = concat(new Uint8Array([0, 0x80]), bytes(["zq", "xv.kw"].join("@")), new Uint8Array([0x80, 0]));
const home = ["", "Users", "fixture-person", "notes"].join("/");
const rules = (ps: Modules["ps"], file: string, data: Uint8Array, set = empty) => ps.scanBytes(file, data, set).map((hit) => hit.rule);
const textChunk = (keyword: string, text: string) => pngChunk("tEXt", concat(bytes(keyword), new Uint8Array([0]), bytes(text)));
const zlib = (text: string) => new Uint8Array(deflateSync(bytes(text)));
/** A tEXt chunk whose CRC starts with a digit: the whole-file read joined it to the value, and "org7" ends no address. */
function textBeforePrintableCrc(text: string): Uint8Array {
	for (let n = 0; ; n++) {
		const chunk = textChunk(`Author${n}`, text);
		if (/[0-9]/.test(String.fromCharCode(crc32(chunk.subarray(4, chunk.length - 4)) >>> 24))) return chunk;
	}
}
const pngWithChance = (chunks: readonly Uint8Array[] = []) => makePng({ chunks, idat: chance });
const jpegWithChance = (segments: readonly Uint8Array[] = []) => makeJpeg({ segments, scans: [chance] });
const cut = (data: Uint8Array, from: number, to: number) => concat(data.subarray(0, from), data.subarray(to));

export const GUARDS: readonly Guard<Modules>[] = [
	// Before the fix these failed: the whole file was read as text, pixels included.
	{ name: "png-pixel-data-is-not-read-as-text", run: ({ ps }) => {
		// Given / When / Then: an email-shaped run inside IDAT is compressed pixels, not a value.
		deepStrictEqual(rules(ps, "shot.png", pngWithChance()), []);
	} },
	{ name: "png-animation-frame-data-is-not-read-as-text", run: ({ ps }) => {
		// Given / When / Then: fdAT holds compressed pixels like IDAT.
		deepStrictEqual(rules(ps, "anim.png", makePng({ chunks: [pngChunk("fdAT", chance)] })), []);
	} },
	{ name: "jpeg-scan-data-is-not-read-as-text", run: ({ ps }) => {
		// Given / When / Then: an email-shaped run inside entropy-coded data is not a value.
		deepStrictEqual(rules(ps, "photo.jpg", jpegWithChance()), []);
	} },
	{ name: "jpeg-stuffed-and-restart-markers-stay-inside-scan-data", run: ({ ps }) => {
		// Given: scan data where 0xff00 and a restart marker come before the email-shaped run.
		const scan = concat(stuffed(new Uint8Array([0xff, 1, 2])), new Uint8Array([0xff, 0xd3]), chance);
		// When / Then: neither ends the scan data.
		deepStrictEqual(rules(ps, "photo.jpg", makeJpeg({ scans: [scan] })), []);
	} },
	{ name: "jpeg-progressive-scans-and-fill-bytes", run: ({ ps }) => {
		// Given: two scans with a table segment between them, and a fill byte before that segment's marker.
		const between = concat(new Uint8Array([0xff]), jpegSegment(0xc4, concat(new Uint8Array([0, 1]), bytes(email))));
		const data = makeJpeg({ scans: [concat(chance, between), chance] });
		// When / Then: the segment between the scans is read; both scans are not.
		deepStrictEqual(rules(ps, "photo.jpg", data), ["email"]);
	} },
	{ name: "png-text-chunk-value-is-not-joined-to-its-crc", run: ({ ps }) => {
		// Given: a real value whose chunk CRC begins with a digit.
		const data = makePng({ chunks: [textBeforePrintableCrc(email)] });
		// When / Then: the value is found on its own.
		deepStrictEqual(rules(ps, "shot.png", data), ["email"]);
	} },
	{ name: "png-compressed-text-chunk-is-read", run: ({ ps }) => {
		// Given: a value inside a zTXt chunk, which stores its text compressed.
		const data = makePng({ chunks: [pngChunk("zTXt", concat(bytes("Comment"), new Uint8Array([0, 0]), zlib(`by ${email}`)))] });
		// When / Then: the text is decompressed and checked.
		deepStrictEqual(rules(ps, "shot.png", data), ["email"]);
	} },
	{ name: "png-compressed-international-text-chunk-is-read", run: ({ ps }) => {
		// Given: a value inside an iTXt chunk with its compression flag set.
		const head = concat(bytes("Author"), new Uint8Array([0, 1, 0]), bytes("en"), new Uint8Array([0]), bytes("Autor"), new Uint8Array([0]));
		const data = makePng({ chunks: [pngChunk("iTXt", concat(head, zlib(email)))] });
		// When / Then: the text is decompressed and checked.
		deepStrictEqual(rules(ps, "shot.png", data), ["email"]);
	} },
	// These held before the fix and must still hold: every place a picture keeps text is read.
	{ name: "png-plain-international-text-chunk-is-read", run: ({ ps }) => {
		// Given / When / Then: an uncompressed iTXt chunk.
		const head = concat(bytes("Author"), new Uint8Array([0, 0, 0]), bytes("en"), new Uint8Array([0]), new Uint8Array([0]));
		deepStrictEqual(rules(ps, "shot.png", makePng({ chunks: [pngChunk("iTXt", concat(head, bytes(email)))] })), ["email"]);
	} },
	{ name: "png-exif-unknown-chunks-and-trailing-bytes-are-read", run: ({ ps }) => {
		// Given: a value in eXIf, a home path in a private chunk and a value after IEND.
		const exif = pngChunk("eXIf", concat(bytes("MM\0*"), new Uint8Array([0, 0, 0, 8, 0, 0]), bytes(email), new Uint8Array([0])));
		const data = makePng({ chunks: [exif, pngChunk("prVt", concat(new Uint8Array([1]), bytes(home), new Uint8Array([1])))], trailing: bytes(` ${email} `) });
		// When / Then: all three are found.
		deepStrictEqual(rules(ps, "shot.png", data).sort(), ["email", "email", "user-home-path"]);
	} },
	{ name: "png-text-keeps-private-list-and-hashed-terms", run: ({ ps }) => {
		// Given: a registered private value in a text chunk.
		const term = "fixture-private-value";
		const set = { terms: [term], hashes: new Set([ps.hashTerm(term)]) };
		// When / Then: list and hash matching still apply to picture text.
		deepStrictEqual(rules(ps, "shot.png", makePng({ chunks: [textChunk("Title", term)] }), set).sort(), ["private-list", "private-term"]);
	} },
	{ name: "jpeg-comment-app-segments-and-trailing-bytes-are-read", run: ({ ps }) => {
		// Given: values in a COM segment, an APP1 (EXIF) segment and after EOI.
		const segments = [jpegSegment(0xfe, bytes(`by ${email}`)), jpegSegment(0xe1, concat(bytes("Exif\0\0MM"), new Uint8Array([0, 0]), bytes(home)))];
		const data = makeJpeg({ segments, trailing: bytes(` ${email} `) });
		// When / Then: all three are found.
		deepStrictEqual(rules(ps, "photo.jpg", data).sort(), ["email", "email", "user-home-path"]);
	} },
	{ name: "parts-are-not-joined-into-one-value", run: ({ ps }) => {
		// Given: two chunks whose texts would form an address if they were joined.
		const data = makePng({ chunks: [pngChunk("prVt", bytes("zz synthetic")), pngChunk("prVt", bytes("@invalidmail.org zz"))] });
		// When / Then: each part ends its own runs.
		deepStrictEqual(rules(ps, "shot.png", data), []);
	} },
	{ name: "format-is-found-by-signature-not-by-name", run: ({ ps }) => {
		// Given / When / Then: a PNG under another name is still a picture, and other bytes under a picture name are not.
		deepStrictEqual(rules(ps, "upload.bin", pngWithChance()), []);
		deepStrictEqual(rules(ps, "fake.png", concat(new Uint8Array([0, 1, 2]), chance)), ["email"]);
		deepStrictEqual(rules(ps, "fake.jpg", concat(new Uint8Array([0xff, 0xd8, 0]), chance)), ["email"]);
	} },
	{ name: "pictures-inside-an-apk-use-the-same-path", run: ({ ps }) => {
		// Given: one clean picture and one with a value in its text, inside an APK.
		const data = makeZip([{ name: "res/a.png", data: pngWithChance(), deflate: true },
			{ name: "res/b.png", data: makePng({ chunks: [textChunk("Author", email)] }) }]);
		// When / Then: only the real value is found, in its entry.
		deepStrictEqual(ps.scanBytes("app.apk", data, empty).map((hit) => [hit.rule, hit.file]), [["email", "app.apk!res/b.png"]]);
	} },
	{ name: "random-pictures-have-no-findings", run: ({ ps }) => {
		// Given / When / Then: deflated random pixels and stuffed random scan data, the shape of a real screenshot or photo.
		deepStrictEqual(rules(ps, "shot.png", makePng()), []);
		deepStrictEqual(rules(ps, "photo.jpg", makeJpeg({ scans: [stuffed(noise(3, 4096)), stuffed(noise(5, 4096))] })), []);
	} },
	// A malformed picture is not trusted: it is read whole, so a value cannot hide behind a broken structure.
	...[
		{ name: "png missing IEND", data: () => { const data = pngWithChance(); return data.subarray(0, data.length - 12); } },
		{ name: "png chunk longer than the file", data: () => { const data = pngWithChance(); new DataView(data.buffer).setUint32(8, 1 << 20); return data; } },
		{ name: "png first chunk not IHDR", data: () => {
			const data = pngWithChance();
			return concat(data.subarray(0, 8), textChunk("Title", "x"), data.subarray(8));
		} },
		{ name: "png second IHDR", data: () => pngWithChance([pngChunk("IHDR", new Uint8Array(13))]) },
		{ name: "png chunk type not letters", data: () => pngWithChance([pngChunk("tE1t", bytes("x"))]) },
		{ name: "png zTXt that does not inflate", data: () => pngWithChance([pngChunk("zTXt", concat(bytes("Comment"), new Uint8Array([0, 0, 1, 2, 3])))]) },
		{ name: "png zTXt with an unknown method", data: () => pngWithChance([pngChunk("zTXt", concat(bytes("Comment"), new Uint8Array([0, 1]), zlib("x")))]) },
		{ name: "png zTXt without a keyword end", data: () => pngWithChance([pngChunk("zTXt", bytes("Comment"))]) },
		{ name: "png iTXt that does not inflate", data: () => pngWithChance([pngChunk("iTXt", concat(bytes("A"), new Uint8Array([0, 1, 0, 0, 0, 1, 2, 3])))]) },
		{ name: "png iTXt with an unknown method", data: () => pngWithChance([pngChunk("iTXt", concat(bytes("A"), new Uint8Array([0, 1, 1, 0, 0]), zlib("x")))]) },
		{ name: "png iTXt without its header ends", data: () => pngWithChance([pngChunk("iTXt", concat(bytes("A"), new Uint8Array([0, 0, 0]), bytes("en")))]) },
		{ name: "jpeg missing EOI", data: () => { const data = jpegWithChance(); return data.subarray(0, data.length - 2); } },
		{ name: "jpeg segment longer than the file", data: () => jpegWithChance([new Uint8Array([0xff, 0xfe, 0xff, 0xf0])]) },
		{ name: "jpeg segment length below two", data: () => jpegWithChance([new Uint8Array([0xff, 0xfe, 0, 1])]) },
		{ name: "jpeg bytes where a marker belongs", data: () => { const data = jpegWithChance(); return cut(data, 2, 4); } },
		{ name: "jpeg scan marker without its 0xff byte", data: () => jpegWithChance([concat(new Uint8Array([0, 0xda, 0, 8, 1, 1, 0, 0, 63, 0]), chance)]) },
	].map((fixture): Guard<Modules> => ({ name: `malformed-picture-is-read-whole: ${fixture.name}`, run: ({ ps }) => {
		// Given: a broken picture with an email-shaped run in its pixel or scan data.
		// When / Then: the run is found because the whole file is read.
		ok(rules(ps, "broken.img", fixture.data()).includes("email"), fixture.name);
	} })),
];

export async function load(_src: string, root: string): Promise<Modules> {
	return { ps: await import(join(root, "src/security/repo-scan.ts")) };
}
