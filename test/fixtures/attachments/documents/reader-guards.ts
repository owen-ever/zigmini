import { strict as assert } from "node:assert";
import type * as Reader from "../../../../src/attachments/document-reader.ts";

type Modules = typeof Reader;
const unavailableBuild = { executable: "/not-an-executable", privateHome: "/not-a-private-home",
	sourceSha256: "1".repeat(64), buildSha256: "2".repeat(64) };
export const READER_GUARDS: readonly { readonly name: string; readonly run: (m: Modules) => Promise<void> }[] = [
	{ name: "reader refuses original byte overflow before any helper access", async run(m) {
		// Given: actual bytes beyond the hard original ceiling.
		const original = new Uint8Array(10 * 1024 * 1024 + 1);
		// When: the native reader boundary receives them.
		await assert.rejects(m.readNativeDocument(unavailableBuild,
			{ original, operation: "document.text", options: { format: "txt" } },
			{ signal: new AbortController().signal, isCurrent: () => false }),
		// Then: rejection occurs before revision/path access, never as a false ready result.
		{ code: "processing_limit", limit: "original_bytes" });
	} },
	{ name: "reader refuses pre-aborted input before any helper access", async run(m) {
		// Given: a cancelled operation; no source grant or mock reader is supplied.
		const controller = new AbortController(); controller.abort();
		// When: admission checks the signal.
		await assert.rejects(m.readNativeDocument(unavailableBuild,
			{ original: Uint8Array.of(65), operation: "document.text", options: { format: "txt" } },
			{ signal: controller.signal, isCurrent: () => false }),
		// Then: the operation cannot start a child.
		{ code: "cancelled" });
	} },
	{ name: "reader refuses stale preparation before any helper access", async run(m) {
		// Given: an already replaced preparation generation.
		// When: admission checks that exact generation, not any authority stub.
		await assert.rejects(m.readNativeDocument(unavailableBuild,
			{ original: Uint8Array.of(65), operation: "document.text", options: { format: "txt" } },
			{ signal: new AbortController().signal, isCurrent: () => false }),
		// Then: source paths, bytes and parser are never accessed.
		{ code: "stale_preparation" });
	} },
];
