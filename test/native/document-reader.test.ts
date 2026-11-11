import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { strict as assert } from "node:assert";
import { build, cleanup, fixture, invoke, sha, nativeBuild, command, binary, owned, repo } from "../fixtures/attachments/documents/native-harness.ts";
import { readNativeDocument } from "../../src/attachments/document-reader.ts";
import { prepareText, readPreparedText } from "../../src/attachments/prepare.ts";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { runCancelCheck, runResourceChecks } from "../fixtures/attachments/documents/resource-supervision.ts";

beforeAll(build, 120_000);
afterAll(cleanup);
// Every actual helper invocation owns a 90s kill/reap bound; bootstrap itself has a 60s alarm.
// This is the native page/bootstrap contract, not a sleep or an eventual-success retry.
setDefaultTimeout(100_000);

function terminal(stdout: string) {
	const lines = stdout.trim().split("\n");
	expect(lines).toHaveLength(1);
	return JSON.parse(lines[0] ?? "");
}
for (const [name, code] of [["locked", "password_required"], ["corrupt", "invalid_pdf"], ["limit301", "processing_limit"]] as const) {
	test(`real PDF ${name} refuses with ${code} and no content`, async () => {
		// Given: bytes from the actual framework-generated or malformed fixture.
		const original = await fixture(name);
		// When: the isolated helper parses them.
		const result = await invoke(original);
		// Then: no partial-success terminal is returned.
		expect(result.exit).not.toBe(0);
		expect(terminal(result.stdout)).toMatchObject({ type: "error", code });
	});
}
test("native text preserves original SHA and exact complete representation digest", async () => {
	// Given: a real PDF with selectable text.
	const original = await fixture("text");
	// When: the actual isolated PDFKit path reads it.
	const result = await invoke(original);
	// Then: the terminal describes exact bytes, all pages and no hidden continuation.
	expect(result.exit).toBe(0);
	const frame = terminal(result.stdout);
	expect(frame.originalSha256).toBe(sha(original));
	expect(frame.coverage).toEqual({ totalPages: 1, pages: [{ page: 1, representation: "native-text" }] });
	expect(frame.content[0].text).toContain("NATIVE ORCHID 742");
	expect(frame.representationSha256).toBe(sha(frame.content[0].text));
	expect(frame.textRange.end).toBe(frame.textRange.totalScalars);
	expect(frame.nextCursor).toBeUndefined();
});
for (const name of ["scan", "mixed", "rotated"] as const) {
	test(`every-page ko/en OCR reads actual ${name} raster without losing its native header`, async () => {
		// Given: a raster-only or mixed real PDF, never a canned parser response.
		const original = await fixture(name);
		// When: the text-only operation performs actual Vision recognition.
		const result = await invoke(original, "document.ocr");
		// Then: both language sentinels survive and mixed content is labelled separately.
		expect(result.exit).toBe(0);
		const frame = terminal(result.stdout);
		const text: string = frame.content[0].text;
		expect(text).toContain("BLUE ORCHID SEVEN");
		expect(text).toContain("파란 하늘 문서 확인");
		if (name === "mixed") expect(text).toContain("NATIVE HEADER 829");
		expect(frame.originalSha256).toBe(sha(original));
		expect(frame.coverage.pages).toEqual([{ page: 1, representation: "ocr-text" }]);
	});
}
test("vision pages raster only the requested two pages without forced OCR", async () => {
	// Given: a four-page PDF including text, scan and mixed pages.
	const original = await fixture("all"), manifest = await nativeBuild();
	let documentOCR = 0;
	// When: the vision route requests only pages two and three.
	const frame = await readNativeDocument(manifest, { original, operation: "document.pages",
		options: { format: "pdf", firstPage: 2, pageLimit: 2 } },
	{ signal: new AbortController().signal, isCurrent: () => true,
		onProgress(event) { if (event.stage === "ocr") documentOCR++; } });
	// Then: both real bounded images arrive and no document OCR stage ran.
	expect(frame.originalSha256).toBe(sha(original));
	expect(frame.coverage).toEqual({ totalPages: 4, pages: [
		{ page: 2, representation: "rendered-image" }, { page: 3, representation: "rendered-image" }] });
	const images = frame.content.filter((item: { type: string }) => item.type === "image");
	expect(images).toHaveLength(2);
	for (const image of images) {
		assert(image.type === "image");
		const bytes = Buffer.from(image.data, "base64");
		assert(bytes.byteLength <= 4 * 1024 * 1024);
		const metadata = await new Bun.Image(bytes).metadata();
		expect(Math.max(metadata.width, metadata.height)).toBeLessThanOrEqual(1568);
	}
	expect(documentOCR).toBe(0);
	const optionsSha256 = sha(JSON.stringify({ version: 1, operation: "document.pages",
		options: { format: "pdf", encoding: null, firstPage: 2, pageLimit: 2, lineLimit: 2000 },
		render: { edge: 1568, imageBytes: 4 * 1024 * 1024, ocrDpi: 300, pixels: 12_000_000 },
		ocrRevision: null, ocrLanguages: [] }));
	expect(frame.optionsSha256).toBe(optionsSha256);
	expect(frame.representationKey).toBe(sha(JSON.stringify([sha(original), manifest.sourceSha256, manifest.buildSha256, optionsSha256])));
	console.log("DOCUMENT_PUBLIC_PAGES_PROOF_JSON", JSON.stringify({
		originalSha256: frame.originalSha256, representationSha256: frame.representationSha256,
		optionsSha256, representationKey: frame.representationKey, helperSourceSha256: frame.helperSourceSha256,
		helperBuildSha256: frame.helperBuildSha256, coverage: frame.coverage, documentOCR, resources: frame.resources }));
});
test("three hundred pages have complete inspection coverage without fabricated blank claims", async () => {
	// Given: the exact allowed page count, with actual empty page streams.
	const original = await fixture("limit300");
	// When: the parser inspects all pages.
	const result = await invoke(original, "document.inspect");
	// Then: each actual page is reported and none is silently dropped.
	expect(result.exit).toBe(0);
	const frame = terminal(result.stdout);
	expect(frame.coverage.totalPages).toBe(300);
	expect(frame.coverage.pages).toHaveLength(300);
	expect(frame.coverage.pages.map((page: { page: number }) => page.page)).toEqual(Array.from({ length: 300 }, (_, i) => i + 1));
	expect(frame.coverage.pages.every((page: { representation: string }) => page.representation === "rendered-image")).toBe(true);
});
test("real Foundation CP949 and EUC-KR decode sealed Korean bytes", async () => {
	// Given: actual CP949/EUC-KR common-subset bytes.
	const original = Uint8Array.of(0xc7, 0xd1, 0xb1, 0xdb);
	for (const encoding of ["cp949", "euc-kr"]) {
		// When: the native decoder receives a nonpath explicit encoding.
		const result = await invoke(original, "document.text", { format: "txt", encoding });
		// Then: exact Korean text and original bytes are independently checked.
		expect(result.exit).toBe(0);
		const frame = terminal(result.stdout);
		expect(frame.content[0].text).toBe("한글");
		expect(frame.originalSha256).toBe(sha(original));
	}
});

test("surveillance: real kernel denies an unrelated owned file and loopback network", async () => {
	// Given: a real unrelated generated fixture outside any permitted parser data.
	assert(binary && owned);
	const path = join(owned, "fixtures", "text.pdf");
	const before = sha(await readFile(path));
	// When: the actual native denial probe runs under the same pre-stdin policy.
	const result = await command([binary, "--isolation-probe"], undefined, { DOCUMENT_OWNED_PROBE: path });
	// Then: EPERM/EACCES, not ECONNREFUSED, prove the actual policy boundary.
	expect(result.exit).toBe(0);
	expect(JSON.parse(result.stdout)).toEqual({ fileDenied: true, networkDenied: true });
	expect(sha(await readFile(path))).toBe(before);
});

test("surveillance: large real PDF page images obey the exact 1568 edge ceiling", async () => {
	// Given: a page wider than both the model ceiling and the mutation alternative.
	const original = await fixture("large");
	// When: the actual isolated renderer produces an image.
	const result = await invoke(original, "document.pages");
	// Then: decode its real raster and enforce the final long edge.
	expect(result.exit).toBe(0);
	const image = terminal(result.stdout).content[0];
	const metadata = await new Bun.Image(Buffer.from(image.data, "base64")).metadata();
	expect(Math.max(metadata.width, metadata.height)).toBe(1568);
});

test("actual supervisor measures native RSS and returns only reaped digest-bound output", async () => {
	// Given: real build bytes and an unchanged caller-owned preparation generation.
	const manifest = await nativeBuild(), original = await fixture("text"), generation = { current: 7 };
	// When: the supervisor receives the native isolation barrier before sending any bytes.
	const result = await readNativeDocument(manifest, { original, operation: "document.text", options: { format: "pdf" } },
		{ signal: new AbortController().signal, isCurrent: () => generation.current === 7 });
	// Then: actual RSS samples, original digest and complete terminal agree.
	expect(result.originalSha256).toBe(sha(original));
	expect(result.resources.reaped).toBe(true);
	expect(result.resources.rssSamples).toBeGreaterThan(0);
	expect(result.resources.peakRss).toBeGreaterThan(0);
	expect(result.resources.peakRss).toBeLessThanOrEqual(1024 * 1024 * 1024);
	expect(result.helperBuildSha256).toBe(manifest.buildSha256);
	expect(result.helperSourceSha256).toBe(manifest.sourceSha256);
	expect(result.content[0]).toMatchObject({ type: "text" });
	console.log("DOCUMENT_SUPERVISOR_PROOF_JSON", JSON.stringify({
		originalSha256: result.originalSha256, representationSha256: result.representationSha256,
		helperSourceSha256: result.helperSourceSha256, helperBuildSha256: result.helperBuildSha256, resources: result.resources }));
});

test("actual preparation revision change at the isolated barrier releases no native result", async () => {
	// Given: a real native child whose caller generation changes at a subscribed barrier.
	const manifest = await nativeBuild(), original = await fixture("text"), generation = { current: 4 };
	// When: the native process acknowledges isolation and the original preparation is replaced.
	const pending = readNativeDocument(manifest, { original, operation: "document.text", options: { format: "pdf" } },
		{ signal: new AbortController().signal, isCurrent: () => generation.current === 4,
			onProgress(event) { if (event.stage === "isolated") generation.current = 5; } });
	// Then: the child is killed/reaped without consuming source bytes or publishing a stale result.
	await expect(pending).rejects.toMatchObject({ code: "stale_preparation" });
});

test("surveillance: killed OCR worker is cancelled at its OCR barrier and its exact process is reaped", async () => {
	// Given: a real scan, with the cancellation signal subscribed before launch.
	const manifest = await nativeBuild(), original = await fixture("scan");
	// When: the isolated worker reports the OCR stage and the caller aborts it.
	const proof = await runCancelCheck(join(repo, "src/attachments/document-reader.ts"), manifest, original);
	// Then: the typed cancellation arrives only after that exact pid no longer exists.
	expect(proof).toMatchObject({ code: "cancelled", reaped: true });
	console.log("DOCUMENT_OCR_CANCEL_PROOF_JSON", JSON.stringify({ code: proof.code, reaped: proof.reaped }));
});

test("surveillance: the OCR sandbox still denies host documents and network", async () => {
	// Given: a real host file under the home folder, beside the OCR model cache grant.
	assert(binary);
	const path = join(repo, "package.json"), before = sha(await readFile(path));
	// When: the probe runs under the widened OCR profile.
	const result = await command([binary, "--isolation-probe", "--ocr"], undefined, { DOCUMENT_OWNED_PROBE: path });
	// Then: the kernel refuses both, so the OCR grant did not become a home-wide read.
	expect(result.exit).toBe(0);
	expect(JSON.parse(result.stdout)).toEqual({ fileDenied: true, networkDenied: true });
	expect(sha(await readFile(path))).toBe(before);
});

test("surveillance: an OCR page over the twelve megapixel ceiling is a processing limit", async () => {
	// Given: a real page needing 33 million pixels at 300 DPI.
	const original = await fixture("large");
	// When: the text-only route rasterizes it.
	const result = await invoke(original, "document.ocr");
	// Then: the bound refuses it instead of recognizing a partial page.
	expect(result.exit).not.toBe(0);
	expect(terminal(result.stdout)).toMatchObject({ type: "error", code: "processing_limit" });
});

test("mixed four-page OCR labels every page and keeps each sentinel", async () => {
	// Given: text, scan, mixed and blank real pages.
	const original = await fixture("all");
	// When: the text-only route reads the document.
	const result = await invoke(original, "document.ocr");
	// Then: every page has OCR coverage and page-labelled content survives.
	expect(result.exit).toBe(0);
	const frame = terminal(result.stdout), text: string = frame.content[0].text;
	expect(frame.coverage).toEqual({ totalPages: 4, pages: [1, 2, 3, 4].map(page => ({ page, representation: "ocr-text" })) });
	for (const page of [1, 2, 3, 4]) expect(text).toContain(`[Page ${page} OCR]`);
	for (const sentinel of ["NATIVE ORCHID 742", "BLUE ORCHID SEVEN", "파란 하늘 문서 확인", "NATIVE HEADER 829"]) expect(text).toContain(sentinel);
	console.log("DOCUMENT_PAGE_COVERAGE_JSON", JSON.stringify({ originalSha256: frame.originalSha256, coverage: frame.coverage }));
});

test("raster digest is exact over the image bytes and repeatable for the same page", async () => {
	// Given: real pages two and three of a mixed document.
	const original = await fixture("all"), options = { format: "pdf", firstPage: 2, pageLimit: 2 };
	// When: the page route renders them twice.
	const first = terminal((await invoke(original, "document.pages", options)).stdout);
	const second = terminal((await invoke(original, "document.pages", options)).stdout);
	// Then: the digest covers the actual concatenated raster and does not vary.
	const bytes = Buffer.concat(first.content.map((item: { data: string }) => Buffer.from(item.data, "base64")));
	expect(first.representationSha256).toBe(sha(bytes));
	expect(second.representationSha256).toBe(first.representationSha256);
	console.log("DOCUMENT_RASTER_DIGEST_JSON", JSON.stringify({ originalSha256: first.originalSha256, representationSha256: first.representationSha256, imageBytes: bytes.length }));
});

test("prepared text from 300 real pages stops at the 20MiB ceiling", async () => {
	// Given: a real PDF within the original ceiling whose extracted text exceeds the prepared ceiling.
	const original = await fixture("hugetext");
	expect(original.byteLength).toBeLessThanOrEqual(10 * 1024 * 1024);
	// When: the native reader extracts every page.
	const result = await invoke(original);
	// Then: the document fails with a typed bound, never a truncated success.
	expect(result.exit).not.toBe(0);
	expect(terminal(result.stdout)).toMatchObject({ type: "error", code: "processing_limit" });
});

test("incompressible page keeps the 4MiB image bound by refusing or fitting", async () => {
	// Given: a real page of noise at the exact model edge.
	const original = await fixture("noise");
	// When: the renderer encodes it.
	const result = await invoke(original, "document.pages");
	const frame = terminal(result.stdout);
	console.log("DOCUMENT_NOISE_IMAGE", JSON.stringify({ exit: result.exit, type: frame.type, code: frame.code, base64: frame.content?.[0]?.data?.length }));
	// Then: only a bounded image or a typed limit can come back.
	if (result.exit === 0) expect(Buffer.from(frame.content[0].data, "base64").byteLength).toBeLessThanOrEqual(4 * 1024 * 1024);
	else expect(frame).toMatchObject({ type: "error", code: "processing_limit" });
});

test("system iconv CP949 and EUC-KR bytes round trip an exact Korean sentinel", async () => {
	// Given: legacy bytes from an encoder independent of the helper.
	const sentinel = "파란 하늘 문서 확인";
	for (const encoding of ["CP949", "EUC-KR"]) {
		const original = new Uint8Array(await Bun.$`printf %s ${sentinel} | iconv -f UTF-8 -t ${encoding}`.arrayBuffer());
		// When: the helper decodes them under the owner's explicit choice.
		const result = await invoke(original, "document.text", { format: "txt", encoding: encoding.toLowerCase() });
		// Then: the exact text returns and the original digest is unchanged.
		expect(result.exit).toBe(0);
		const frame = terminal(result.stdout);
		expect(frame.content[0].text).toBe(sentinel);
		expect(frame.originalSha256).toBe(sha(original));
	}
});

test("a CP949-only syllable is exact under CP949 and refused under EUC-KR", async () => {
	// Given: a syllable outside the EUC-KR repertoire.
	const sentinel = "똠방각하";
	const original = new Uint8Array(await Bun.$`printf %s ${sentinel} | iconv -f UTF-8 -t CP949`.arrayBuffer());
	// When: each owner choice decodes those exact bytes.
	const cp949 = await invoke(original, "document.text", { format: "txt", encoding: "cp949" });
	const euc = await invoke(original, "document.text", { format: "txt", encoding: "euc-kr" });
	// Then: only the matching encoding produces text.
	expect(cp949.exit).toBe(0);
	expect(terminal(cp949.stdout).content[0].text).toBe(sentinel);
	expect(euc.exit).not.toBe(0);
	expect(terminal(euc.stdout)).toMatchObject({ type: "error", code: "unsupported_encoding" });
});

test("real Foundation reprepare preserves original SHA through inert legacy HTML and Unicode continuation", async () => {
	// Given: CP949 HTML source plus a giant mixed scalar TXT, both actual sealed byte arrays.
	const manifest = await nativeBuild(), controller = new AbortController();
	const native = { build: manifest, context: { signal: controller.signal, isCurrent: () => true } };
	const original = Buffer.concat([Buffer.from("<meta charset=cp949><p>"), Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]), Buffer.from("</p><script>HIDDEN</script>")]);
	const before = original.slice();
	// When: the approved native decoder supplies Unicode to the existing inert parser.
	const prepared = await prepareText(original, { format: "html", helperSourceSha256: manifest.sourceSha256,
		helperBuildSha256: manifest.buildSha256 }, native);
	// Then: no source mutation or executable HTML escapes, and reprepare binds options separately.
	expect(prepared.originalSha256).toBe(sha(before));
	expect(original).toEqual(before);
	expect(prepared.text).toContain("한글");
	expect(prepared.text).not.toContain("HIDDEN");
	const selected = await prepareText(original, { format: "html", encoding: "cp949",
		helperSourceSha256: manifest.sourceSha256, helperBuildSha256: manifest.buildSha256 }, native);
	expect(selected.originalSha256).toBe(prepared.originalSha256);
	expect(selected.representationKey).not.toBe(prepared.representationKey);
	const giant = "한😀e\u0301".repeat(12_000), bytes = new TextEncoder().encode(giant);
	const parts: string[] = [];
	let cursor;
	do {
		const result = await readNativeDocument(manifest, { original: bytes, operation: "document.text",
			options: { format: "txt", ...(cursor ? { cursor } : {}) } }, native.context);
		const part = result.content[0];
		assert(part?.type === "text");
		expect(Buffer.byteLength(part.text)).toBeLessThanOrEqual(48 * 1024);
		parts.push(part.text); cursor = result.nextCursor;
	} while (cursor);
	expect(parts.join("")).toBe(giant);
	expect(readPreparedText(prepared, {}).text).toBe(prepared.text);
});

test("native strict boundary refuses parser paths passwords and URLs before document handling", async () => {
	// Given: syntactically valid bytes with an extra source-authority option.
	assert(binary);
	for (const key of ["path", "password", "url"]) {
		const request = { version: 1, requestId: "80000000-0000-4000-8000-000000000004",
			operation: "document.text", originalBase64: "YWJj", options: { format: "txt", [key]: "/forbidden" } };
		// When: the real frozen native codec sees that forbidden field.
		const result = await command([binary], new TextEncoder().encode(JSON.stringify(request)));
		// Then: no parser output or success is accepted.
		expect(result.exit).not.toBe(0);
		expect(result.stdout).toBe("");
	}
});

test("actual native PDF faults exercise RSS page and total supervisor hard kill and reap", async () => {
	// Given: the exact accepted helper build, a real PDF and owned generated fault variants.
	assert(owned);
	const manifest = await nativeBuild(), original = await fixture("text");
	// When: measured RSS crosses a lowered test ceiling or an actual parsed page stalls.
	await runResourceChecks(manifest, original, owned);
	// Then: each exact owned supervisor rejects with its typed budget after killing/reaping.
	// The helper retains the real pre-stdin policy and parser; no synthetic success is emitted.
}, 120_000);
