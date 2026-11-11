import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { verifyQ03PageCoverage } from "../fixtures/attachments/runtime/live-q03-coverage.ts";

const docs = [
	{ id: "one", sha256: "a".repeat(64), pages: 4 },
	{ id: "two", sha256: "b".repeat(64), pages: 1 },
	{ id: "three", sha256: "c".repeat(64), pages: 1 },
] as const;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function pair(doc: typeof docs[number], pages: number[]) {
	const call = `${doc.id}-${pages.join("-")}`;
	const images = pages.map((page) => `${doc.id}-page-${page}`);
	return {
		start: { type: "tool_execution_start", sessionId: "session", toolName: "zgw_attachment_read", toolCallId: call, args: { attachmentId: doc.id, view: "pages" } },
		end: { type: "tool_execution_end", sessionId: "session", toolName: "zgw_attachment_read", toolCallId: call, isError: false,
			result: { details: { attachmentId: doc.id, originalSha256: doc.sha256, view: "pages", truncated: false,
				coverage: { totalPages: doc.pages, pages: pages.map((page) => ({ page, representation: "rendered-image" })) } },
			content: images.map((value) => ({ type: "image", mimeType: "image/png", data: Buffer.from(value).toString("base64") })) } },
		hashes: images.map(hash),
	};
}
const pairs = [pair(docs[0], [1, 2]), pair(docs[0], [3, 4]), pair(docs[1], [1]), pair(docs[2], [1])] as const;
const native = pairs.flatMap((item) => [item.start, item.end]);
const images = pairs.flatMap((item) => item.hashes);

test("Q03 verifies every page and forwarded image for all three documents", () => {
	expect(verifyQ03PageCoverage(native, docs, "session", images)).toEqual({ documents: 3, pages: 6 });
});

test("Q03 rejects missing pages or images not forwarded to the provider", () => {
	expect(() => verifyQ03PageCoverage(native.slice(2), docs, "session", images)).toThrow();
	expect(() => verifyQ03PageCoverage(native, docs, "session", images.slice(1))).toThrow();
});

test("Q03 rejects a wrong original digest, text view or failed read", () => {
	const wrong = [{ ...docs[0], sha256: "d".repeat(64) }, ...docs.slice(1)];
	expect(() => verifyQ03PageCoverage(native, wrong, "session", images)).toThrow();
	expect(() => verifyQ03PageCoverage([{ ...pairs[0].start, args: { attachmentId: "one", view: "text" } }, ...native.slice(1)], docs, "session", images)).toThrow();
	expect(() => verifyQ03PageCoverage([pairs[0].start, { ...pairs[0].end, isError: true }, ...native.slice(2)], docs, "session", images)).toThrow();
	const detail = pairs[0].end.result.details;
	expect(() => verifyQ03PageCoverage([pairs[0].start, { ...pairs[0].end,
		result: { ...pairs[0].end.result, details: { ...detail, view: "text" } } }, ...native.slice(2)], docs, "session", images)).toThrow();
	expect(() => verifyQ03PageCoverage([pairs[0].start, { ...pairs[0].end,
		result: { ...pairs[0].end.result, details: { ...detail, coverage: { ...detail.coverage, totalPages: 5 } } } }, ...native.slice(2)], docs, "session", images)).toThrow();
});
