import { createHash } from "node:crypto";
import { NativeDocumentError, readNativeDocument, type NativeDocumentBuild, type NativeDocumentResult, type NativeTextCursor } from "../attachments/document-reader.ts";
import type { AttachmentFormat } from "../attachments/types.ts";
import type { ArtifactSecurityHold } from "../security-allow.ts";
import { CollaborationStoreError, collaborationDigest, type AgentArtifact } from "./collaboration-types.ts";

export type ArtifactReadArguments = ArtifactSecurityHold["readArguments"];
/**
 * One release to a peer: the response, the texts the message security check scans, the reviewed representation, and
 * the pages whose text layer the reader could not provide (nothing of them was scanned; the caller holds them).
 */
export interface PresentedRead {
	readonly body: Record<string, unknown>;
	readonly texts: readonly string[];
	readonly representation: Pick<ArtifactSecurityHold["representation"], "sha256" | "view" | "range" | "coverageDigest">;
	readonly unscannedPages: readonly number[];
}

type PageRepresentation = NativeDocumentResult["coverage"]["pages"][number]["representation"];
/** The page classes whose content the text check could read; a page the reader classifies as rendered-only, or does not classify, was not scanned. */
const SCANNED_PAGE: ReadonlySet<PageRepresentation> = new Set<PageRepresentation>(["native-text", "ocr-text", "verified-blank"]);
/**
 * The pages of a rendered range that no text check covered. The reader's text operation labels an image-only page
 * native-text with an empty layer, so the per-page class comes from document.inspect, which reports rendered-image for
 * a page without a text layer; such a page is held fail-closed, never released unchecked.
 */
export function unscannedPages(rendered: NativeDocumentResult["coverage"], inspected: NativeDocumentResult["coverage"]): number[] {
	const classes = new Map<number, PageRepresentation>(inspected.pages.map(page => [page.page, page.representation]));
	return rendered.pages.map(page => page.page).filter(page => {
		const seen = classes.get(page);
		return seen === undefined || !SCANNED_PAGE.has(seen);
	});
}

const sha = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");
const MAX_TEXT_SCAN_CHUNKS = 64;

function format(artifact: AgentArtifact): AttachmentFormat | null {
	const type = artifact.mediaType.split(";")[0]!.trim().toLowerCase(), name = artifact.originalName.toLowerCase();
	if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
	if (type === "text/markdown" || name.endsWith(".md")) return "md";
	if (type === "text/html" || name.endsWith(".html") || name.endsWith(".htm")) return "html";
	if (type.startsWith("text/") || name.endsWith(".txt")) return "txt";
	return null;
}
const encode = (value: object): string => Buffer.from(JSON.stringify(value)).toString("base64url");
function decode(raw: string | undefined, artifact: AgentArtifact, view: "text" | "pages"): Record<string, unknown> | undefined {
	if (raw === undefined) return undefined;
	let value: unknown;
	try { value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")); }
	catch { throw new CollaborationStoreError("invalid_cursor", 400); }
	if (typeof value !== "object" || value === null || Array.isArray(value) || (value as Record<string, unknown>).v !== view ||
		(value as Record<string, unknown>).originalSha256 !== artifact.sha256) throw new CollaborationStoreError("invalid_cursor", 400);
	return value as Record<string, unknown>;
}
function readerError(error: unknown): never {
	if (!(error instanceof NativeDocumentError)) throw error;
	switch (error.code) {
		case "native_reader_unavailable": throw new CollaborationStoreError("native_reader_unavailable", 503);
		case "invalid_cursor": case "invalid_document_options": throw new CollaborationStoreError(error.code, 400);
		default: throw new CollaborationStoreError(error.code, 409);
	}
}

/**
 * Produces what files.read releases. Raw bytes are scanned whole (the download route hands the extension every byte);
 * text and pages come only from the 293 native document reader, and pages are scanned through the text layer of the
 * same pages. Nothing here releases: the caller checks `texts` and claims or holds.
 */
export async function presentArtifactRead(input: { readonly artifact: AgentArtifact; readonly bytes: Buffer; readonly args: ArtifactReadArguments;
	readonly reader: NativeDocumentBuild | null | undefined }): Promise<PresentedRead> {
	const { artifact, bytes, args } = input;
	const ids = { artifactId: artifact.id, requestId: args.requestId };
	if (args.view === undefined) {
		return { body: { ...ids, sha256: artifact.sha256, bytes: bytes.length, preview: bytes.subarray(0, 32768).toString("utf8"), truncated: bytes.length > 32768 },
			texts: [bytes.toString("utf8")], unscannedPages: [],
			representation: { sha256: artifact.sha256, view: "raw", range: { start: 0, end: bytes.length }, coverageDigest: collaborationDigest({ bytes: bytes.length }) } };
	}
	const selected = format(artifact);
	if (selected === null || (args.view === "pages" && selected !== "pdf")) throw new CollaborationStoreError("view_unavailable", 400);
	const reader = input.reader;
	if (!reader) throw new CollaborationStoreError("native_reader_unavailable", 503);
	const context = { signal: new AbortController().signal, isCurrent: () => true };
	const read = (operation: "document.text" | "document.pages" | "document.inspect", options: Record<string, unknown>): Promise<NativeDocumentResult> =>
		readNativeDocument(reader, { original: bytes, operation, options: { format: selected, ...options } }, context).catch(readerError);
	if (args.view === "text") {
		const cursor = decode(args.cursor, artifact, "text");
		const native: NativeTextCursor | undefined = cursor && { originalSha256: artifact.sha256, representationSha256: String(cursor.representationSha256), offset: Number(cursor.offset) };
		const result = await read("document.text", { ...(args.limit === undefined ? {} : { lineLimit: args.limit }), ...(native ? { cursor: native } : {}) });
		const texts = result.content.flatMap(item => item.type === "text" ? [item.text] : []);
		const range = result.textRange ?? { start: 0, end: texts.join("").length };
		return { body: { ...ids, sha256: artifact.sha256, view: "text", coverage: result.coverage, content: result.content,
			...(result.nextCursor ? { nextCursor: encode({ v: "text", originalSha256: artifact.sha256, representationSha256: result.nextCursor.representationSha256, offset: result.nextCursor.offset }) } : {}) },
		texts, unscannedPages: [], representation: { sha256: sha(JSON.stringify(result.content)), view: "text", range: { start: range.start, end: range.end }, coverageDigest: collaborationDigest(result.coverage) } };
	}
	const cursor = decode(args.cursor, artifact, "pages");
	const firstPage = cursor ? Number(cursor.page) : 1, pageLimit = args.limit ?? 2;
	const result = await read("document.pages", { firstPage, pageLimit });
	const count = result.coverage.pages.length, next = firstPage + count;
	// Rendered page images cannot be scanned as text; their selectable text layer is, chunk by chunk, for exactly these pages.
	const texts: string[] = [];
	let layer: NativeTextCursor | undefined;
	for (let chunk = 0; ; chunk++) {
		if (chunk === MAX_TEXT_SCAN_CHUNKS) throw new CollaborationStoreError("processing_limit", 409);
		const part = await read("document.text", { firstPage, pageLimit: Math.max(count, 1), ...(layer ? { cursor: layer } : {}) });
		texts.push(...part.content.flatMap(item => item.type === "text" ? [item.text] : []));
		if (!part.nextCursor) break;
		layer = part.nextCursor;
	}
	// A page without a text layer (document.inspect: rendered-image) was not scanned at all: the caller holds it, never releases it unchecked.
	const inspected = await read("document.inspect", {});
	return { body: { ...ids, sha256: artifact.sha256, view: "pages", coverage: result.coverage, content: result.content,
		...(next <= result.coverage.totalPages ? { nextCursor: encode({ v: "pages", originalSha256: artifact.sha256, page: next }) } : {}) },
	texts, unscannedPages: unscannedPages(result.coverage, inspected.coverage),
	representation: { sha256: sha(JSON.stringify([artifact.sha256, firstPage, pageLimit, result.coverage, texts])), view: "pages",
		range: { start: firstPage, end: firstPage + count - 1 }, coverageDigest: collaborationDigest(result.coverage) } };
}
