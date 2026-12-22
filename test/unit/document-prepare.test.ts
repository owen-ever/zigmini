import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import * as m from "../../src/attachments/prepare.ts";
import { GUARDS, identity, options, sha } from "./document-prepare.guards.ts";
import * as reader from "../../src/attachments/document-reader.ts";
import { READER_GUARDS } from "../fixtures/attachments/documents/reader-guards.ts";

const utf8 = (value: string): Uint8Array => new TextEncoder().encode(value);
for (const guard of GUARDS) test(`document surveillance: ${guard.name}`, () => guard.run(m));
for (const guard of READER_GUARDS) test(`native admission surveillance: ${guard.name}`, () => guard.run(reader));

test("native original byte ceiling is checked before copying oversized input", async () => {
	// Given: a real oversized byte array whose iteration observes an attempted copy.
	class ObservedBytes extends Uint8Array {
		copied = false;
		override [Symbol.iterator]() { this.copied = true; return super[Symbol.iterator](); }
	}
	const original = new ObservedBytes(10 * 1024 * 1024 + 1);
	// When: the original ceiling rejects the request.
	await expect(reader.readNativeDocument({ executable: "/not-an-executable", privateHome: "/not-a-private-home",
		sourceSha256: "1".repeat(64), buildSha256: "2".repeat(64) },
	{ original, operation: "document.text", options: { format: "txt" } },
	{ signal: new AbortController().signal, isCurrent: () => false })).rejects.toMatchObject({
		code: "processing_limit", limit: "original_bytes" });
	// Then: the supervisor did not first allocate a second oversized input.
	expect(original.copied).toBe(false);
});

test("UTF8 BOM and LF normalization change only the derived representation", async () => {
	// Given: an original with BOM and all common newline forms.
	const original = Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8("한\r\nEnglish\r끝\n")]);
	const before = original.slice();
	// When: the text representation is prepared.
	const doc = await m.prepareText(original, options);
	// Then: exact original and derived digests describe different preserved bytes.
	expect(original).toEqual(before);
	expect(doc.text).toBe("한\nEnglish\n끝\n");
	expect(doc.originalSha256).toBe(sha(before));
	expect(doc.representationSha256).toBe(sha(doc.text));
	expect(doc.encoding).toBe("utf-8");
});

test("UTF16 BOM determines both byte orders without treating encoded NULs as binary", async () => {
	// Given: UTF16 LE and BE sealed bytes for the same scalar sequence.
	const le = Buffer.from("한😀\r\n끝", "utf16le");
	const be = Buffer.from(le).swap16();
	// When: each BOM-bearing original is prepared.
	const docs = await Promise.all([
		m.prepareText(Uint8Array.from([0xff, 0xfe, ...le]), options),
		m.prepareText(Uint8Array.from([0xfe, 0xff, ...be]), options),
	]);
	// Then: both decode correctly with different original hashes.
	expect(docs.map(doc => doc.text)).toEqual(["한😀\n끝", "한😀\n끝"]);
	expect(docs[0]?.originalSha256).not.toBe(docs[1]?.originalSha256);
});

test("explicit UTF16 choice reparses the sealed bytes without changing the original", async () => {
	// Given: BOM-less UTF16 is not guessed from a filename.
	const original = Buffer.from("한글 sentinel", "utf16le"), before = original.slice();
	await expect(m.prepareText(original, options)).rejects.toMatchObject({ code: "encoding_required" });
	// When: the owner supplies an explicit supported choice.
	const doc = await m.prepareText(original, { ...options, encoding: "utf-16le" });
	// Then: the same original yields a correct new representation.
	expect(doc.text).toBe("한글 sentinel");
	expect(doc.originalSha256).toBe(sha(before));
	expect(original).toEqual(before);
});

test("BOM conflicts and malformed selected UTF16 are explicit encoding errors", async () => {
	// Given: bytes contradict the selection or contain unpaired surrogates.
	const cases = [
		{ bytes: Uint8Array.of(0xff, 0xfe, 65, 0), encoding: "utf-8" },
		{ bytes: Uint8Array.of(0x00, 0xd8), encoding: "utf-16le" },
		{ bytes: Uint8Array.of(65), encoding: "utf-16le" },
	] as const;
	// When: each explicitly selected decoder receives invalid bytes.
	for (const input of cases) {
		// Then: no replacement character is silently published.
		await expect(m.prepareText(input.bytes, { ...options, encoding: input.encoding })).rejects.toMatchObject({ code: "unsupported_encoding" });
	}
});

test("legacy encoding choices fail closed without a validated native build", async () => {
	// Given: real Korean CP949/EUC-KR bytes, not replacement text or a fake native response.
	const original = Uint8Array.of(0xc7, 0xd1, 0xb1, 0xdb);
	// When: the owner selects either legacy decoder.
	for (const encoding of ["euc-kr", "cp949"] as const) {
		// Then: the unavailable prerequisite cannot create a ready claim.
		await expect(m.prepareText(original, { ...options, encoding })).rejects.toMatchObject({ code: "native_reader_unavailable", encoding });
	}
});

test("HTML charset is parsed only from real metadata and not script or comments", async () => {
	// Given: false declarations in inactive source followed by real whitelisted metadata.
	const original = utf8('<!-- <meta charset="cp949"> --><script>"<meta charset=euc-kr>"</script><meta charset=utf-8><p>한글</p>');
	// When: the nonexecuting parser reads the HTML.
	const doc = await m.prepareText(original, { ...identity, format: "html" });
	// Then: source strings do not choose a different decoder.
	expect(doc.encoding).toBe("utf-8");
	expect(doc.text).toContain("한글");
	expect(doc.text).not.toContain("meta");
});

test("inert HTML removes active subtrees and decodes entities without network or execution", async () => {
	// Given: an actual listener and owned hostile fixture bytes.
	let requests = 0;
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch() { requests++; return new Response("forbidden"); } });
	const original = await readFile(new URL("../fixtures/attachments/documents/hostile.html", import.meta.url));
	const before = original.slice();
	delete process.env.DOCUMENT_FIXTURE_EXECUTED;
	try {
		// When: the bytes go through the real parser with reachable resource URLs.
		const doc = await m.prepareText(utf8(original.toString().replaceAll("FIXTURE_PORT", String(server.port))), { ...identity, format: "html" });
		// Then: no fetch or script runs, and escaped source remains separate from text.
		expect(doc.text).toContain("한글 & English © 😀");
		expect(doc.text).not.toContain("HIDDEN_");
		expect(doc.sourceEscaped).toContain("&lt;script");
		expect(doc.sourceEscaped).not.toContain("<script");
		expect(doc.sourceEscapedSha256).toBe(sha(doc.sourceEscaped ?? ""));
		expect(requests).toBe(0);
		expect(process.env.DOCUMENT_FIXTURE_EXECUTED).toBeUndefined();
		expect(original).toEqual(before);
	} finally { await server.stop(true); }
});

test("empty derived HTML terminates once with truthful zero text coverage", async () => {
	// Given: a nonempty original consisting only of hidden content.
	const doc = await m.prepareText(utf8("<script>HIDDEN_ONLY</script>"), { ...identity, format: "html" });
	// When: the empty derived view is read.
	const part = m.readPreparedText(doc, {});
	// Then: no continuation or fabricated nonempty text is emitted.
	expect(part.text).toBe("");
	expect(part.range).toEqual({ start: 0, end: 0, totalScalars: 0, totalBytes: 0 });
	expect(part.nextCursor).toBeUndefined();
});

test("exact original helper build source and options determine the representation key", async () => {
	// Given: stable bytes, independently computed options serialization and helper identities.
	const original = utf8("same");
	const doc = await m.prepareText(original, options);
	const selected = await m.prepareText(original, { ...options, encoding: "utf-8" });
	const rebuilt = await m.prepareText(original, { ...options, helperBuildSha256: "3".repeat(64) });
	const changed = await m.prepareText(utf8("same\r"), options);
	// When: the documented exact serialization is independently hashed.
	const optionsSha256 = sha(JSON.stringify({ version: 1, format: "txt", encoding: null, decodedEncoding: "utf-8", newline: "lf", html: "inert-v1" }));
	// Then: exact representations remain identifiable across reprepare/build changes.
	expect(doc.optionsSha256).toBe(optionsSha256);
	expect(doc.representationKey).toBe(sha(JSON.stringify([sha(original), identity.helperSourceSha256, identity.helperBuildSha256, optionsSha256])));
	expect(selected.representationKey).not.toBe(doc.representationKey);
	expect(rebuilt.representationKey).not.toBe(doc.representationKey);
	expect(changed.representationKey).not.toBe(doc.representationKey);
});

test("empty original and unknown options refuse rather than becoming text or authority", async () => {
	// Given: boundary input carrying no bytes, a path or an unsupported encoding.
	await expect(m.prepareText(new Uint8Array(), options)).rejects.toMatchObject({ code: "empty_file" });
	// When: unknown runtime fields cross the preparation boundary.
	await expect(m.prepareText(utf8("a"), { ...options, path: "/forbidden" })).rejects.toMatchObject({ code: "invalid_document_options" });
	await expect(m.prepareText(utf8("a"), { ...options, encoding: "latin1" })).rejects.toMatchObject({ code: "unsupported_encoding" });
	// Then: callers cannot turn options into source authority.
});

test("prepared HTML byte ceiling includes retained escaped source", async () => {
	// Given: a valid original below 10MiB whose escaped source exceeds the prepared cap.
	const original = utf8("<".repeat(6 * 1024 * 1024));
	// When: the raw source is escaped for inert retention.
	// Then: expansion fails explicitly instead of losing source or truncating it.
	await expect(m.prepareText(original, { ...identity, format: "html" })).rejects.toMatchObject({ code: "processing_limit", limit: "prepared_bytes" });
});

test("read bounds and invalid cursor positions cannot masquerade as complete reads", async () => {
	// Given: a valid prepared document.
	const doc = await m.prepareText(utf8("한😀\nmore"), options);
	const base = { originalSha256: doc.originalSha256, representationSha256: doc.representationSha256, representationKey: doc.representationKey };
	// When: callers send empty, out-of-range and noninteger cursors or limits.
	for (const offset of [0, -1, 100, 1.5]) {
		expect(() => m.readPreparedText(doc, { cursor: { ...base, offset } })).toThrow(m.DocumentPreparationError);
	}
	for (const lineLimit of [0, -1, 2001, 1.5]) {
		expect(() => m.readPreparedText(doc, { lineLimit })).toThrow(m.DocumentPreparationError);
	}
	// Then: a legitimate smaller read advances by Unicode scalars and reports total bytes.
	const first = m.readPreparedText(doc, { lineLimit: 1 });
	expect(first.text).toBe("한😀\n");
	expect(first.range.end).toBe(3);
	expect(first.range.totalBytes).toBe(Buffer.byteLength(doc.text));
});
