import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";

export type Modules = typeof import("../../src/attachments/prepare.ts");
export const identity = { helperSourceSha256: "1".repeat(64), helperBuildSha256: "2".repeat(64) };
export const sha = (input: string | Uint8Array): string => createHash("sha256").update(input).digest("hex");
export const options = { ...identity, format: "txt" } as const;
const bytes = (input: string): Uint8Array => new TextEncoder().encode(input);

export const GUARDS: readonly { readonly name: string; readonly run: (m: Modules) => Promise<void> }[] = [
	{
		name: "invalid UTF8 requires an explicit encoding instead of replacement",
		async run(m) {
			await assert.rejects(m.prepareText(Uint8Array.of(0xc0, 0xaf), options), { code: "encoding_required" });
		},
	},
	{
		name: "decoded NUL never becomes a ready representation",
		async run(m) {
			await assert.rejects(m.prepareText(bytes("a\0b"), options), { code: "invalid_text" });
		},
	},
	{
		name: "giant Unicode lines advance inside exact byte budget",
		async run(m) {
			const text = "한😀e\u0301".repeat(12_000);
			const doc = await m.prepareText(bytes(text), options);
			const parts: string[] = [];
			let cursor: mCursor | undefined;
			type mCursor = Parameters<Modules["readPreparedText"]>[1]["cursor"];
			do {
				const part = m.readPreparedText(doc, { cursor });
				assert(Buffer.byteLength(part.text) <= 48 * 1024);
				assert(!part.text.includes("\ufffd"));
				assert(part.range.end > part.range.start);
				parts.push(part.text);
				cursor = part.nextCursor;
			} while (cursor);
			assert.equal(parts.join(""), text);
			assert.equal(sha(parts.join("")), doc.representationSha256);
			assert(parts.length > 1);
		},
	},
	{
		name: "line bound counts final LF without an extra phantom line",
		async run(m) {
			const doc = await m.prepareText(bytes("x\n".repeat(2001)), options);
			const first = m.readPreparedText(doc, {});
			assert.equal(first.text, "x\n".repeat(2000));
			assert(first.nextCursor);
			const last = m.readPreparedText(doc, { cursor: first.nextCursor });
			assert.equal(last.text, "x\n");
			assert.equal(last.nextCursor, undefined);
		},
	},
	{
		name: "cursor binds original representation and exact preparation options",
		async run(m) {
			const doc = await m.prepareText(bytes("abc\n".repeat(2001)), options);
			const cursor = m.readPreparedText(doc, {}).nextCursor;
			assert(cursor);
			assert.throws(() => m.readPreparedText(doc, { cursor: { ...cursor, originalSha256: "0".repeat(64) } }), { code: "invalid_cursor" });
			assert.throws(() => m.readPreparedText(doc, { cursor: { ...cursor, representationKey: "0".repeat(64) } }), { code: "invalid_cursor" });
			assert.throws(() => m.readPreparedText(doc, { cursor: { ...cursor, representationSha256: "0".repeat(64) } }), { code: "invalid_cursor" });
		},
	},
	{
		name: "original byte ceiling rejects overflow before decoding",
		async run(m) {
			await assert.rejects(m.prepareText(new Uint8Array(10 * 1024 * 1024 + 1).fill(65), options), { code: "processing_limit", limit: "original_bytes" });
		},
	},
];
