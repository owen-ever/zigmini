import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { validateContract } from "../fixtures/attachments/contracts/contracts.ts";
import { build, cleanup, invoke, nanos } from "../fixtures/attachments/native-protocol/harness.ts";
import { readText, textRequest, type TextCursor, type TextFrame, type TextPage } from "../fixtures/attachments/native-protocol/text.ts";

beforeAll(build, 120_000);
afterAll(cleanup);
const requestId = "80000000-0000-4000-8000-000000000001";
const base = { version: 1, requestId };
const identity = { device: "-2147483648", inode: "18446744073709551615", size: 3,
	mtimeNs: "-9223372036854775808000000000", ctimeNs: "9223372036854775807999999999", nlink: 1 };
const list = { ...base, operation: "selector.list", root: "home", segments: [], showHidden: false };
const snapshot = { ...base, operation: "selector.snapshot", root: "computer", segments: ["note.txt"], expectedIdentity: identity };
const document = { ...base, operation: "document.inspect", originalBase64: "YWJj", options: { format: "txt" } };
const digest = createHash("sha256").update("abc").digest("hex");
const listed = { requestId, type: "selector.listed", entries: [] };
const chunk = { requestId, type: "chunk", index: 0, base64: "YWJj" };
const complete = { requestId, type: "snapshot.complete", before: identity, after: identity, bytes: 3, sha256: digest };
const docComplete = { requestId, type: "document.complete", originalSha256: digest, representationSha256: "b".repeat(64),
	coverage: { totalPages: 2, pages: [{ page: 1, representation: "native-text" }] }, content: [{ type: "text", text: "abc" }] };
const ndjson = (frames: readonly unknown[]) => frames.map(frame => JSON.stringify(frame)).join("\n") + "\n";
const request = (value: unknown, privilege = "document") => invoke("request", privilege, JSON.stringify(value));
const frames = (value: unknown, items: readonly unknown[], mode = "frames") => invoke(mode, JSON.stringify(value), ndjson(items));

test("C3 continuation cursor roundtrips exact digests and scalar position", async () => {
	// Given: an internal continuation for the same sealed original and prepared text.
	const value = { ...document, operation: "document.text", options: { format: "txt",
		cursor: { originalSha256: digest, representationSha256: "b".repeat(64), offset: 49151 } } };
	// When: the actual Swift request codec reads the next bounded request.
	const result = await request(value);
	// Then: neither position nor digest is discarded or normalized.
	expect(result.exit).toBe(0);
	expect(JSON.parse(result.stdout)).toEqual(value);
	expect(validateContract("helperRequest", JSON.parse(result.stdout))).toBe(true);
});

test("all frozen operations roundtrip through the real Swift stdin codec", async () => {
	// Given: each frozen operation, with no simulated parser or I/O.
	const cases = [list, snapshot, ...["document.inspect", "document.text", "document.pages", "document.ocr"]
		.map(operation => ({ ...document, operation, options: { format: "pdf", firstPage: 300, pageLimit: 2, lineLimit: 2000 } }))];
	for (const value of cases) {
		// When: a separately executed native codec receives JSON followed by EOF.
		const result = await request(value, value.operation.startsWith("selector.") ? "selector" : "document");
		// Then: the independent frozen schema and exact value agree.
		expect(result.exit).toBe(0);
		const decoded: unknown = JSON.parse(result.stdout);
		expect(validateContract("helperRequest", decoded)).toBe(true);
		expect(decoded).toEqual(value);
	}
});

test("surveillance: unknown top-level authority fields fail closed", async () => {
	// Given: a document request with a forged selector field.
	// When: it reaches the actual decoder.
	const result = await request({ ...document, root: "home" });
	// Then: no normalized success escapes.
	expect(result.exit).toBe(1);
	expect(result.stdout).toBe("");
});

test("surveillance: nested document path and unknown options fail closed", async () => {
	// Given: authority/unsupported fields under the options object.
	for (const key of ["path", "filename", "password", "url", "agentId"]) {
		// When: each reaches the native boundary.
		const result = await request({ ...document, options: { format: "txt", [key]: "forged" } });
		// Then: all fail explicitly.
		expect(result.exit).toBe(1);
	}
});

test("privilege-specific entrypoints refuse both cross-dispatch directions", async () => {
	// Given: valid operations presented to the wrong privileged entrypoint.
	for (const [value, privilege] of [[list, "document"], [document, "selector"]] as const) {
		// When: native dispatch checks the declared privilege.
		const result = await request(value, privilege);
		// Then: no document-to-selector fallback exists.
		expect(result.exit).toBe(1);
		expect(result.stderr).toContain("wrong_privilege");
	}
});

test("unknown operations versions missing fields and malformed JSON fail", async () => {
	// Given: structurally invalid or incomplete messages.
	const cases = ["{}", "{", JSON.stringify({ ...document, operation: "document.execute" }),
		JSON.stringify({ ...document, version: 2 }), JSON.stringify(document) + "{}",
		JSON.stringify({ ...document, requestId: "not-uuid" }), JSON.stringify({ ...list, showHidden: null })];
	for (const value of cases) {
		// When: real stdin delivers the malformed message.
		const result = await invoke("request", "document", value);
		// Then: it is never a successful request.
		expect(result.exit).toBe(1);
	}
});

test("surveillance: selector components reject traversal separators and NUL", async () => {
	// Given: components that could bypass descriptor traversal semantics.
	for (const component of ["", ".", "..", "a/b", "a\u0000b"]) {
		// When: the selector request boundary receives one.
		const result = await request({ ...list, segments: [component] }, "selector");
		// Then: malformed paths cannot become handler inputs.
		expect(result.exit).toBe(1);
	}
});

test("selector query counts Unicode scalars and bounds pagination inputs", async () => {
	// Given: exactly 200 non-BMP characters, then one too many.
	const values = [200, 201].map(length => ({ ...list, query: "😀".repeat(length) }));
	// When: both requests pass through the actual decoder.
	const results = await Promise.all(values.map(value => request(value, "selector")));
	// Then: the bound counts Unicode scalars, not UTF-16 units.
	expect(results.map(result => result.exit)).toEqual([0, 1]);
	expect((await request({ ...list, segments: Array(257).fill("a") }, "selector")).exit).toBe(1);
});

test("native decimal extremes survive without floating-point coercion", async () => {
	// Given: all native extremes in canonical decimal strings.
	// When: the snapshot request is decoded and encoded.
	const result = await request(snapshot, "selector");
	// Then: exact strings survive.
	expect(result.exit).toBe(0);
	expect(JSON.parse(result.stdout)).toEqual(snapshot);
});

test("surveillance: malformed identity decimals and native overflows fail", async () => {
	// Given: malformed canonical syntax and values just beyond native bounds.
	const cases = ["device", "inode", "mtimeNs", "ctimeNs"].flatMap(field =>
		["01", "-0", "+1", " 1", "1e9", "1.5", "NaN", ""].map(value => ({ ...identity, [field]: value })));
	cases.push({ ...identity, device: "2147483648" }, { ...identity, inode: "18446744073709551616" },
		{ ...identity, mtimeNs: "-9223372036854775808000000001" }, { ...identity, ctimeNs: "9223372036854775808000000000" });
	for (const expectedIdentity of cases) {
		// When: the native decoder sees each invalid identity.
		const result = await request({ ...snapshot, expectedIdentity }, "selector");
		// Then: it rejects instead of rounding or normalizing.
		expect(result.exit).toBe(1);
	}
});

test("timespec composition is exact at signed extremes and pre-epoch nanos", async () => {
	// Given: Int64 seconds with normalized nanos.
	const cases = [["-9223372036854775808", 0, "-9223372036854775808000000000"],
		["9223372036854775807", 999999999, "9223372036854775807999999999"], ["-1", 999999999, "-1"], ["0", 1, "1"]] as const;
	for (const [seconds, fraction, expected] of cases) {
		// When: actual Swift composes the decimal identity.
		const result = await nanos(seconds, fraction);
		// Then: no 64-bit multiplication overflow occurs.
		expect(result).toEqual({ exit: 0, stdout: expected, stderr: "" });
	}
	expect((await nanos("0", 1000000000)).exit).toBe(1);
});

test("surveillance: integer size page and line bounds reject overflow and fractions", async () => {
	// Given: out-of-range option integers.
	for (const options of [{ format: "pdf", firstPage: 301 }, { format: "pdf", pageLimit: 3 },
		{ format: "txt", lineLimit: 2001 }, { format: "txt", lineLimit: 1.5 }, { format: "txt", lineLimit: true }]) {
		// When: the document request reaches the decoder.
		const result = await request({ ...document, options });
		// Then: every invalid bound fails.
		expect(result.exit).toBe(1);
	}
	expect((await request({ ...snapshot, expectedIdentity: { ...identity, size: 10485761 } }, "selector")).exit).toBe(1);
	expect((await request({ ...snapshot, expectedIdentity: { ...identity, nlink: 2 } }, "selector")).exit).toBe(1);
});

test("base64 validates actual decoded bytes and bounded stdin rejects oversize", async () => {
	// Given: invalid, empty and oversized byte payloads.
	for (const originalBase64 of ["", "a===", "YW Jj", Buffer.alloc(10485761).toString("base64")]) {
		// When: native stdin parsing decodes the sealed payload.
		const result = await request({ ...document, originalBase64 });
		// Then: no invalid original becomes a request.
		expect(result.exit).toBe(1);
	}
	expect((await invoke("request", "document", " ".repeat(15 * 1024 * 1024))).exit).toBe(1);
}, 15_000);

test("selector listed snapshot and document frames preserve frozen NDJSON", async () => {
	// Given: valid terminal sequences for all operation families.
	const cases = [[list, [listed], "frames"], [snapshot, [chunk, complete], "frames"],
		[document, [docComplete], "document-frames"]] as const;
	for (const [value, items, mode] of cases) {
		// When: the native reader and bounded writer process the real stream.
		const result = await frames(value, items, mode);
		// Then: each frame matches the independent frozen schema and original payload.
		expect(result.exit).toBe(0);
		const actual: unknown[] = result.stdout.trim().split("\n").map(line => JSON.parse(line));
		expect(actual).toEqual([...items]);
		expect(actual.every(frame => validateContract("helperFrame", frame))).toBe(true);
	}
});

test("surveillance: duplicate terminal and frames after error fail explicitly", async () => {
	// Given: a stream that has already terminated.
	for (const items of [[listed, listed], [{ requestId, type: "error", code: "host_access_denied" }, listed]]) {
		// When: another frame arrives.
		const result = await frames(list, items);
		// Then: the process fails, even if an earlier terminal was emitted.
		expect(result.exit).toBe(1);
		expect(result.stderr).toContain("terminal_state");
	}
});

test("surveillance: missing terminal state fails at EOF", async () => {
	// Given: a snapshot chunk with no completion.
	// When: EOF arrives after actual NDJSON.
	const result = await frames(snapshot, [chunk]);
	// Then: receiving bytes is not a success receipt.
	expect(result.exit).toBe(1);
	expect(result.stderr).toContain("missing_terminal");
});

test("mismatched IDs operation frames and malformed NDJSON fail", async () => {
	// Given: streams belonging to another request or operation.
	for (const items of [[{ ...listed, requestId: "90000000-0000-4000-8000-000000000001" }], [docComplete],
		[{ ...listed, arbitrary: true }], [{ ...listed, entries: [{ name: "x", kind: "file", selectable: true, path: "forged" }] }]]) {
		// When: native stream validation receives them.
		const result = await frames(list, items);
		// Then: no mismatched response is accepted.
		expect(result.exit).toBe(1);
	}
	expect((await invoke("frames", JSON.stringify(list), ndjson([listed]) + "garbage\n")).exit).toBe(1);
	expect((await invoke("frames", JSON.stringify(list), JSON.stringify(listed))).exit).toBe(1);
});

test("snapshot completion verifies chunk order size digest and both identities", async () => {
	// Given: corrupted snapshot receipts or chunks.
	const cases = [[{ ...chunk, index: 1 }, complete], [chunk, { ...complete, bytes: 2 }],
		[chunk, { ...complete, sha256: "a".repeat(64) }], [chunk, { ...complete, after: { ...identity, inode: "4" } }]];
	for (const items of cases) {
		// When: the native stream closes.
		const result = await frames(snapshot, items);
		// Then: a partial or changed original cannot be sealed.
		expect(result.exit).toBe(1);
	}
});

test("document coverage content and output limits fail rather than truncate", async () => {
	// Given: page, text, image and aggregate output overflows.
	const cases = [{ ...docComplete, coverage: { totalPages: 301, pages: [] } },
		{ ...docComplete, content: [{ type: "text", text: "x".repeat(49153) }] },
		{ ...docComplete, coverage: { totalPages: 2, pages: [{ page: 3, representation: "native-text" }] } },
		{ ...docComplete, content: [{ type: "image", data: Buffer.alloc(4194305).toString("base64"), mimeType: "image/png" }] }];
	for (const value of cases) {
		// When: the frame crosses the real bounded codec.
		const result = await frames(document, [value], "document-frames");
		// Then: no truncated success is emitted.
		expect(result.exit).toBe(1);
	}
	expect((await invoke("frames", JSON.stringify(list), " ".repeat(16 * 1024 * 1024 + 1))).exit).toBe(1);
}, 15_000);

test("repeated ordered image and text content is not deduplicated", async () => {
	// Given: repeated image and text blocks for distinct pages.
	const image = { type: "image", mimeType: "image/png", data: "YWJj" };
	const value = { ...docComplete, content: [image, image, { type: "text", text: "same" }, { type: "text", text: "same" }] };
	// When: the actual frame codec roundtrips them.
	const result = await frames(document, [value], "document-frames");
	// Then: multiplicity and ordering are unchanged.
	expect(result.exit).toBe(0);
	expect(JSON.parse(result.stdout)).toEqual(value);
});

test("document text response obeys the requested line limit", async () => {
	// Given: a two-line read whose response contains three nonempty lines.
	const value = { ...document, operation: "document.text", options: { format: "txt", lineLimit: 2 } };
	const response = { ...docComplete, representationSha256: createHash("sha256").update("a\nb\nc").digest("hex"),
		content: [{ type: "text", text: "a\nb\nc" }], textRange: { start: 0, end: 5, totalScalars: 5, totalBytes: 5 } };
	// When: the real frame validator receives the response.
	const result = await frames(value, [response], "document-frames");
	// Then: bounded stdin options constrain actual output, not just JSON shape.
	expect(result.exit).toBe(1);
});

test("document page response cannot claim coverage outside the requested range", async () => {
	// Given: a page read for page two only, with coverage claiming page one.
	const value = { ...document, operation: "document.pages", options: { format: "pdf", firstPage: 2, pageLimit: 1 } };
	// When: the actual frame validator receives the mismatched coverage.
	const result = await frames(value, [docComplete], "document-frames");
	// Then: another page cannot be reported as the requested read.
	expect(result.exit).toBe(1);
});

test("frozen typed error is a terminal frame not placeholder success", async () => {
	// Given: a valid operation failure.
	const error = { requestId, type: "error", code: "encoding_required" };
	// When: the codec processes that frame.
	const result = await frames(document, [error], "document-frames");
	// Then: it preserves the typed failure without inventing document content.
	expect(result.exit).toBe(0);
	expect(JSON.parse(result.stdout)).toEqual(error);
});

test("C11 surveillance: partial ranges reject impossible minimum bytes", async () => {
	// Given: the captured 48KiB counterexample, plus missing prefix and combined prefix/suffix bytes.
	const text = "😀".repeat(12288);
	for (const [start, suffix] of [[0, 1], [1, 0], [1, 1]] as const) {
		const end = start + 12288;
		const cursor = { originalSha256: digest, representationSha256: "b".repeat(64), offset: start };
		const value = { ...docComplete, content: [{ type: "text", text }],
			textRange: { start, end, totalScalars: end + suffix, totalBytes: 49152 + start + suffix - 1 },
			...(suffix ? { nextCursor: { ...cursor, offset: end } } : {}) };
		// When: the real Swift stream codec validates a request-matched partial response.
		const result = await frames(textRequest(start ? { cursor } : {}), [value], "document-frames");
		// Then: even one missing byte is rejected before any success frame is written.
		expect(result.exit).toBe(1);
		expect(result.stdout).toBe("");
		expect(result.stderr).toContain("invalid_bounds");
	}
});

test("C11 surveillance: partial ranges reject impossible maximum bytes", async () => {
	// Given: every unseen scalar can use at most four bytes, despite a looser global bound.
	for (const [start, suffix] of [[0, 1], [1, 0], [1, 1]] as const) {
		const end = start + 3;
		const cursor = { originalSha256: digest, representationSha256: "b".repeat(64), offset: start };
		const value = { ...docComplete, content: [{ type: "text", text: "abc" }],
			textRange: { start, end, totalScalars: end + suffix, totalBytes: 3 + (start + suffix) * 4 + 1 },
			...(suffix ? { nextCursor: { ...cursor, offset: end } } : {}) };
		// When: the actual codec receives one byte beyond the remaining scalar capacity.
		const result = await frames(textRequest(start ? { cursor } : {}), [value], "document-frames");
		// Then: neither an unseen prefix nor suffix can hide excess aggregate bytes.
		expect(result.exit).toBe(1);
		expect(result.stdout).toBe("");
		expect(result.stderr).toContain("invalid_bounds");
	}
});

test("C11 surveillance: feasible multibyte prefix suffix boundaries roundtrip", async () => {
	// Given: actual UTF-8 representations with one- through four-byte unseen scalars.
	const text = "é한😀";
	for (const scalar of ["a", "é", "한", "😀"]) {
		const boundaries: readonly (readonly [string, string])[] = [["", scalar], [scalar, ""], [scalar, scalar]];
		for (const [prefix, suffix] of boundaries) {
			const representation = prefix + text + suffix;
			const representationSha256 = createHash("sha256").update(representation).digest("hex");
			const start = [...prefix].length;
			const end = start + [...text].length;
			const cursor = { originalSha256: digest, representationSha256, offset: start };
			const value = { ...docComplete, representationSha256, content: [{ type: "text", text }],
				textRange: { start, end, totalScalars: [...representation].length, totalBytes: Buffer.byteLength(representation) },
				...(suffix ? { nextCursor: { ...cursor, offset: end } } : {}) };
			// When: the actual codec reads and writes the prefix-only, suffix-only or interior range.
			const result = await frames(textRequest(start ? { cursor } : {}), [value], "document-frames");
			// Then: exact minimum/maximum and intermediate widths preserve the frozen wire shape.
			expect(result.exit).toBe(0);
			expect(JSON.parse(result.stdout)).toEqual(value);
		}
	}
});

test("C3 surveillance: giant Unicode lines progress without loss within 48KiB", async () => {
	// Given: scalar boundaries, combining marks and a second page beyond the first byte budget.
	const pages: TextPage[] = [
		{ page: 1, representation: "native-text", text: "a".repeat(49151) + "😀e\u0301한" },
		{ page: 2, representation: "ocr-text", text: "𐐀한e\u0301".repeat(6000) },
	];
	const originalText = pages.map(page => page.text).join("");
	const pieces: string[] = [];
	const output: TextFrame[] = [];
	let cursor: TextCursor | undefined;
	// When: the real Swift codec services each continuation, with a finite expected upper bound.
	for (let count = 0; count < 10; count++) {
		const frame = await readText(pages, cursor ? { cursor } : {});
		const text = frame.content.map(part => part.text).join("");
		expect(Buffer.byteLength(text)).toBeLessThanOrEqual(49152);
		expect(frame.textRange.start).toBe(cursor?.offset ?? 0);
		expect(frame.textRange.end).toBe(frame.textRange.start + [...text].length);
		expect(frame.textRange.end).toBeGreaterThan(frame.textRange.start);
		expect(frame.originalSha256).toBe(digest);
		expect(frame.representationSha256).toBe(createHash("sha256").update(originalText).digest("hex"));
		expect(frame.textRange.totalBytes).toBe(Buffer.byteLength(originalText));
		expect(frame.textRange.totalScalars).toBe([...originalText].length);
		pieces.push(text); output.push(frame); cursor = frame.nextCursor;
		if (cursor === undefined) break;
	}
	// Then: exact concatenation and terminal position prove no replacement, overlap or truncation.
	expect(cursor).toBeUndefined();
	expect(pieces.join("")).toBe(originalText);
	expect(pieces[0]).toBe("a".repeat(49151));
	expect(output[0]?.coverage.pages).toEqual([{ page: 1, representation: "native-text" }]);
	expect(output[1]?.coverage.pages).toEqual([{ page: 1, representation: "native-text" }, { page: 2, representation: "ocr-text" }]);
	expect(output.at(-1)?.textRange.end).toBe([...originalText].length);
});

test("C3 surveillance: line limits stop at exact newline barriers", async () => {
	// Given: 2001 newline-terminated lines, below the byte cap.
	const pages: TextPage[] = [{ page: 1, representation: "native-text", text: "x\n".repeat(2001) }];
	// When: the default maximum and an explicit smaller line limit are requested.
	const first = await readText(pages);
	if (first.nextCursor === undefined) throw new Error("continuation_missing");
	const last = await readText(pages, { cursor: first.nextCursor });
	const small = await readText(pages, { lineLimit: 2 });
	// Then: exactly 2000/1 and 2 lines are returned without a phantom trailing line.
	expect(first.content).toEqual([{ type: "text", text: "x\n".repeat(2000) }]);
	expect(last.content).toEqual([{ type: "text", text: "x\n" }]);
	expect(last.nextCursor).toBeUndefined();
	expect(small.content).toEqual([{ type: "text", text: "x\nx\n" }]);
});

test("C3 surveillance: prepared text enforces the 20MiB cap independently", async () => {
	// Given: a derived representation much larger than the sealed original.
	const page = { page: 1, representation: "native-text", text: "x".repeat(20 * 1024 * 1024) } as const;
	// When: exactly the cap, then one byte over, reaches the actual prepared-text codec.
	const allowed = await readText([page]);
	const refused = await invoke("text", JSON.stringify(textRequest()), JSON.stringify([{ ...page, text: page.text + "x" }]));
	// Then: the full bounded digest is retained; no silent prefix preparation occurs.
	expect(allowed.textRange.totalBytes).toBe(20 * 1024 * 1024);
	expect(allowed.representationSha256).toBe(createHash("sha256").update(page.text).digest("hex"));
	expect(allowed.content).toEqual([{ type: "text", text: "x".repeat(49152) }]);
	expect(allowed.nextCursor?.offset).toBe(49152);
	expect(refused.exit).toBe(1);
	expect(refused.stdout).toBe("");
	expect(refused.stderr).toContain("invalid_bounds");
}, 30_000);

test("C3 surveillance: cursor cannot select another original representation or position", async () => {
	// Given: a legitimate continuation and changed original/representation/position inputs.
	const pages: TextPage[] = [{ page: 1, representation: "native-text", text: "😀".repeat(13000) }];
	const first = await readText(pages);
	const cursor = first.nextCursor;
	if (cursor === undefined) throw new Error("continuation_missing");
	const invalid = [
		{ ...cursor, originalSha256: "0".repeat(64) }, { ...cursor, representationSha256: "0".repeat(64) },
		{ ...cursor, offset: 0 }, { ...cursor, offset: -1 }, { ...cursor, offset: 1.5 },
		{ ...cursor, offset: 13000 }, { ...cursor, offset: 20971520 }, { ...cursor, path: "/fixture/forged" },
	];
	for (const forged of invalid) {
		// When: a forged internal position reaches the real byte-only request/response boundary.
		const result = await invoke("text", JSON.stringify(textRequest({ cursor: forged })), JSON.stringify(pages));
		// Then: it cannot emit a successful fragment.
		expect(result.exit).toBe(1);
		expect(result.stdout).toBe("");
	}
	for (const operation of ["document.inspect", "document.pages"]) {
		const value = { ...textRequest({ cursor }), operation };
		expect((await request(value)).exit).toBe(1);
		expect(validateContract("helperRequest", value)).toBe(false);
	}
});

test("C3 malformed range digest or missing continuation fails at the real stream", async () => {
	// Given: a valid partial response and a complete response.
	const partial = await readText([{ page: 1, representation: "native-text", text: "x".repeat(49153) }]);
	const whole = await readText([{ page: 1, representation: "native-text", text: "abc" }]);
	const { nextCursor: _next, ...missing } = partial;
	const bad = [
		missing, { ...partial, nextCursor: { ...partial.nextCursor, offset: 1 } },
		{ ...partial, textRange: { ...partial.textRange, end: 49151 } },
		{ ...partial, textRange: { ...partial.textRange, totalBytes: 20971521 } },
		{ ...whole, representationSha256: "0".repeat(64) },
		{ ...whole, textRange: { ...whole.textRange, totalBytes: 4 } },
		{ ...whole, nextCursor: partial.nextCursor },
	];
	for (const value of bad) {
		// When: a mutated receipt reaches the real NDJSON state validator.
		const result = await frames(textRequest(), [value], "document-frames");
		// Then: inconsistent digest/position/termination is never accepted.
		expect(result.exit).toBe(1);
	}
});

test("C3 exact page coverage includes verified blanks and rejects malformed pages", async () => {
	// Given: two populated pages and a verified blank at their boundary.
	const pages: TextPage[] = [{ page: 1, representation: "native-text", text: "a\n" },
		{ page: 2, representation: "verified-blank", text: "" }, { page: 3, representation: "ocr-text", text: "한\n" }];
	// When: one line at a time is read.
	const first = await readText(pages, { lineLimit: 1 });
	if (first.nextCursor === undefined) throw new Error("continuation_missing");
	const last = await readText(pages, { lineLimit: 1, cursor: first.nextCursor });
	// Then: coverage belongs exactly to each fragment, including the blank at the next boundary.
	expect(first.coverage.pages).toEqual([{ page: 1, representation: "native-text" }]);
	expect(last.coverage.pages).toEqual([{ page: 2, representation: "verified-blank" }, { page: 3, representation: "ocr-text" }]);
	expect(last.nextCursor).toBeUndefined();
	const blank = await readText([{ page: 1, representation: "verified-blank", text: "" }]);
	expect(blank.textRange).toEqual({ start: 0, end: 0, totalScalars: 0, totalBytes: 0 });
	expect(blank.nextCursor).toBeUndefined();
	for (const invalid of [[pages[0], pages[0]], [{ page: 2, representation: "native-text", text: "x" }],
		[{ page: 1, representation: "verified-blank", text: "not blank" }]]) {
		expect((await invoke("text", JSON.stringify(textRequest()), JSON.stringify(invalid))).exit).toBe(1);
	}
});
