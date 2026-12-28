import { createHash, randomUUID } from "node:crypto";
import { open, lstat } from "node:fs/promises";
import { constants } from "node:fs";
import { dlopen, FFIType } from "bun:ffi";
import type { AttachmentEncoding, AttachmentFormat } from "./types.ts";

// SIZE_OK: the fixed T4 write boundary assigns this sole module the native transport,
// strict response codec and owned child supervisor. No new shared files or auth layer.
export type NativeDocumentErrorCode = "native_reader_unavailable" | "invalid_document_options" | "invalid_native_output"
	| "original_mismatch" | "invalid_cursor" | "cancelled" | "stale_preparation" | "password_required" | "invalid_pdf"
	| "encoding_required" | "unsupported_encoding" | "ocr_failed" | "processing_limit";
export class NativeDocumentError extends Error {
	constructor(readonly code: NativeDocumentErrorCode, readonly limit?: "original_bytes" | "output_bytes" | "rss" | "page_time" | "total_time") {
		super(code); this.name = "NativeDocumentError";
	}
}
export interface NativeTextCursor {
	readonly originalSha256: string;
	readonly representationSha256: string;
	readonly offset: number;
}
export interface NativeDocumentOptions {
	readonly format: AttachmentFormat;
	readonly encoding?: AttachmentEncoding;
	readonly firstPage?: number;
	readonly pageLimit?: number;
	readonly lineLimit?: number;
	readonly cursor?: NativeTextCursor;
}
export type DocumentOperation = "document.inspect" | "document.text" | "document.pages" | "document.ocr";
export interface NativeDocumentBuild {
	/** Operator-owned prebuilt helper manifest. Never model/client inputs. */
	readonly executable: string;
	readonly sourceSha256: string;
	readonly buildSha256: string;
	readonly privateHome: string;
}
export interface DocumentReadContext {
	readonly signal: AbortSignal;
	/** Aborts when the whole-document time limit that spans several helpers has passed. */
	readonly deadline?: AbortSignal;
	/** Preparation revision/job-generation check, not file-read authority. No publication occurs here. */
	readonly isCurrent: () => boolean;
	/** Observation only; cancellation tests subscribe to actual native barriers before requesting abort. */
	readonly onProgress?: (event: { readonly stage: "isolated" | "page-start" | "page-end" | "ocr"; readonly page: number }) => void;
}
export interface NativeDocumentResult {
	readonly originalSha256: string;
	readonly representationSha256: string;
	readonly representationKey: string;
	readonly optionsSha256: string;
	readonly helperSourceSha256: string;
	readonly helperBuildSha256: string;
	readonly ocrRevision: number;
	readonly coverage: { readonly totalPages: number; readonly pages: readonly {
		readonly page: number; readonly representation: "native-text" | "rendered-image" | "ocr-text" | "verified-blank" }[] };
	readonly content: readonly ({ readonly type: "text"; readonly text: string }
		| { readonly type: "image"; readonly data: string; readonly mimeType: "image/jpeg" | "image/png" })[];
	readonly textRange?: { readonly start: number; readonly end: number; readonly totalScalars: number; readonly totalBytes: number };
	readonly nextCursor?: NativeTextCursor;
	readonly resources: { readonly peakRss: number; readonly rssSamples: number; readonly reaped: true };
}
const hash = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");
const shaPattern = /^[0-9a-f]{64}$/;
function fail(): never { throw new NativeDocumentError("invalid_native_output"); }
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
const record = (value: unknown): Record<string, unknown> => {
	if (!isRecord(value)) return fail();
	return value;
};
const exact = (value: Record<string, unknown>, keys: readonly string[]): void => {
	if (Object.keys(value).some(key => !keys.includes(key))) fail();
};
const integer = (value: unknown, min: number, max: number): number => {
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) return fail();
	return value;
};
const digest = (value: unknown): string => {
	if (typeof value !== "string" || !shaPattern.test(value)) return fail();
	return value;
};

function options(input: NativeDocumentOptions): NativeDocumentOptions {
	const raw = record(input);
	exact(raw, ["format", "encoding", "firstPage", "pageLimit", "lineLimit", "cursor"]);
	if (!["pdf", "html", "txt", "md"].includes(input.format)) throw new NativeDocumentError("invalid_document_options");
	if (input.encoding !== undefined && !["utf-8", "utf-16le", "utf-16be", "cp949", "euc-kr"].includes(input.encoding)) {
		throw new NativeDocumentError("invalid_document_options");
	}
	if (input.firstPage !== undefined) integer(input.firstPage, 1, 300);
	if (input.pageLimit !== undefined) integer(input.pageLimit, 1, 2);
	if (input.lineLimit !== undefined) integer(input.lineLimit, 1, 2000);
	if (input.cursor !== undefined) {
		exact(record(input.cursor), ["originalSha256", "representationSha256", "offset"]);
		digest(input.cursor.originalSha256); digest(input.cursor.representationSha256);
		integer(input.cursor.offset, 1, 20 * 1024 * 1024 - 1);
	}
	return Object.freeze({ ...input, ...(input.cursor ? { cursor: Object.freeze({ ...input.cursor }) } : {}) });
}

function parseTerminal(raw: unknown, request: { readonly requestId: string; readonly operation: DocumentOperation;
	readonly originalSha256: string; readonly options: NativeDocumentOptions }) {
	const frame = record(raw);
	if (frame.requestId !== request.requestId) fail();
	if (frame.type === "error") {
		exact(frame, ["type", "requestId", "code"]);
		const codes: readonly NativeDocumentErrorCode[] = ["password_required", "invalid_pdf", "encoding_required",
			"unsupported_encoding", "ocr_failed", "processing_limit"];
		const code = codes.find(code => code === frame.code);
		if (code === undefined) fail();
		throw new NativeDocumentError(code);
	}
	exact(frame, ["type", "requestId", "originalSha256", "representationSha256", "coverage", "content", "textRange", "nextCursor"]);
	if (frame.type !== "document.complete" || digest(frame.originalSha256) !== request.originalSha256) {
		throw new NativeDocumentError("original_mismatch");
	}
	const representationSha256 = digest(frame.representationSha256);
	const coverage = record(frame.coverage);
	exact(coverage, ["totalPages", "pages"]);
	const totalPages = integer(coverage.totalPages, 1, 300);
	if (!Array.isArray(coverage.pages) || coverage.pages.length > totalPages || !Array.isArray(frame.content)) fail();
	const pages = coverage.pages.map((raw: unknown) => {
		const page = record(raw); exact(page, ["page", "representation"]);
		const number = integer(page.page, 1, totalPages);
		switch (page.representation) {
			case "native-text": case "rendered-image": case "ocr-text": case "verified-blank":
				return { page: number, representation: page.representation };
			default: return fail();
		}
	});
	if (pages.some((page, index) => index > 0 && page.page <= (pages[index - 1]?.page ?? 0))) fail();
	let bytes = 0, images = 0, lines = 0;
	const imageBytes: Buffer[] = [];
	const content = frame.content.map((raw: unknown) => {
		const part = record(raw);
		switch (part.type) {
			case "text": {
				exact(part, ["type", "text"]);
				if (typeof part.text !== "string" || part.text.includes("\0")) return fail();
				bytes += Buffer.byteLength(part.text);
				lines += part.text.split("\n").length - (part.text.endsWith("\n") || part.text === "" ? 1 : 0);
				return { type: "text", text: part.text } as const;
			}
			case "image": {
				exact(part, ["type", "data", "mimeType"]);
				if (typeof part.data !== "string" || part.data.length > Math.ceil(4 * 1024 * 1024 / 3) * 4
					|| (part.mimeType !== "image/jpeg" && part.mimeType !== "image/png")) return fail();
				const decoded = Buffer.from(part.data, "base64");
				if (decoded.length === 0 || decoded.length > 4 * 1024 * 1024 || decoded.toString("base64") !== part.data) fail();
				imageBytes.push(decoded); images++;
				return { type: "image", data: part.data, mimeType: part.mimeType } as const;
			}
			default: return fail();
		}
	});
	if (bytes > 48 * 1024 || lines > (request.options.lineLimit ?? 2000) || images > 2) fail();
	const base = { originalSha256: request.originalSha256, representationSha256, coverage: { totalPages, pages }, content };
	switch (request.operation) {
		case "document.text": case "document.ocr": {
			const range = record(frame.textRange); exact(range, ["start", "end", "totalScalars", "totalBytes"]);
			const totalBytes = integer(range.totalBytes, 0, 20 * 1024 * 1024);
			const totalScalars = integer(range.totalScalars, 0, totalBytes);
			const start = integer(range.start, 0, totalScalars), end = integer(range.end, start, totalScalars);
			const part = content[0];
			if (images !== 0 || content.length !== 1 || part?.type !== "text"
				|| Array.from(part.text).length !== end - start || start !== (request.options.cursor?.offset ?? 0)
				|| (end === start && totalScalars !== 0)) fail();
			const residual = totalScalars - (end - start);
			if (totalBytes - bytes < residual || totalBytes - bytes > 4 * residual) fail();
			if (request.options.cursor && representationSha256 !== request.options.cursor.representationSha256) fail();
			let nextCursor: NativeTextCursor | undefined;
			if (end < totalScalars) {
				const next = record(frame.nextCursor); exact(next, ["originalSha256", "representationSha256", "offset"]);
				if (next.originalSha256 !== request.originalSha256 || next.representationSha256 !== representationSha256 || next.offset !== end) fail();
				nextCursor = { originalSha256: request.originalSha256, representationSha256, offset: end };
			} else if (frame.nextCursor !== undefined) fail();
			if (start === 0 && end === totalScalars && (hash(part.text) !== representationSha256 || bytes !== totalBytes)) fail();
			return { ...base, textRange: { start, end, totalScalars, totalBytes }, ...(nextCursor ? { nextCursor } : {}) };
		}
		case "document.inspect":
			if (frame.textRange !== undefined || frame.nextCursor !== undefined || content.length !== 0 || pages.length !== totalPages) fail();
			return base;
		case "document.pages": {
			const first = request.options.firstPage ?? 1, end = Math.min(first + (request.options.pageLimit ?? 2), totalPages + 1);
			if (frame.textRange !== undefined || frame.nextCursor !== undefined || images !== end - first || pages.length !== images
				|| pages.some((page, i) => page.page !== first + i || page.representation !== "rendered-image")
				|| hash(Buffer.concat(imageBytes)) !== representationSha256) fail();
			return base;
		}
		default: {
			const exhaustive: never = request.operation;
			return exhaustive;
		}
	}
}

/** Already sealed bytes only. Callers validate grants and CAS-publish returned data themselves. */
export async function readNativeDocument(build: NativeDocumentBuild,
	input: { readonly original: Uint8Array; readonly operation: DocumentOperation; readonly options: NativeDocumentOptions },
	context: DocumentReadContext): Promise<NativeDocumentResult> {
	if (process.platform !== "darwin" || process.arch !== "arm64") throw new NativeDocumentError("native_reader_unavailable");
	const selected = options(input.options), original = input.original;
	if (!["document.inspect", "document.text", "document.pages", "document.ocr"].includes(input.operation)
		|| ((input.operation === "document.inspect" || input.operation === "document.pages") && selected.cursor)) {
		throw new NativeDocumentError("invalid_document_options");
	}
	if (original.length === 0 || original.length > 10 * 1024 * 1024) throw new NativeDocumentError("processing_limit", "original_bytes");
	const sealed = Uint8Array.from(original);
	if (context.signal.aborted) throw new NativeDocumentError("cancelled");
	if (context.deadline?.aborted) throw new NativeDocumentError("processing_limit", "total_time");
	if (!context.isCurrent()) throw new NativeDocumentError("stale_preparation");
	const originalSha256 = hash(sealed);
	if (selected.cursor && selected.cursor.originalSha256 !== originalSha256) throw new NativeDocumentError("invalid_cursor");
	if (!shaPattern.test(build.sourceSha256) || !shaPattern.test(build.buildSha256)) throw new NativeDocumentError("native_reader_unavailable");
	const home = await lstat(build.privateHome);
	if (!home.isDirectory() || home.isSymbolicLink() || (home.mode & 0o077) !== 0) throw new NativeDocumentError("native_reader_unavailable");
	const descriptor = await open(build.executable, constants.O_RDONLY | constants.O_NOFOLLOW);
	try {
		const stat = await descriptor.stat();
		if (!stat.isFile() || (stat.mode & 0o111) === 0 || hash(await descriptor.readFile()) !== build.buildSha256) {
			throw new NativeDocumentError("native_reader_unavailable");
		}
	} finally { await descriptor.close(); }
	const requestId = randomUUID(), operation = input.operation;
	const wire = JSON.stringify({ version: 1, requestId, operation, originalBase64: Buffer.from(sealed).toString("base64"), options: selected });
	const usage = dlopen("/usr/lib/libproc.dylib", { proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 } });
	const buffer = new Uint8Array(96), view = new DataView(buffer.buffer);
	const child = Bun.spawn([build.executable, ...(operation === "document.ocr" ? ["--ocr"] : [])], { stdin: "pipe", stdout: "pipe", stderr: "pipe",
		env: { HOME: build.privateHome, TMPDIR: build.privateHome, LANG: "en_US.UTF-8" }, windowsHide: true });
	let failure: NativeDocumentError | undefined, peakRss = 0, rssSamples = 0, isolated = false, ocrRevision = 0;
	const stop = (error: NativeDocumentError) => { failure ??= error; child.kill("SIGKILL"); };
	const abort = () => stop(new NativeDocumentError("cancelled"));
	const expire = () => stop(new NativeDocumentError("processing_limit", "total_time"));
	context.signal.addEventListener("abort", abort, { once: true });
	context.deadline?.addEventListener("abort", expire, { once: true });
	if (context.signal.aborted) abort();
	if (context.deadline?.aborted) expire();
	const totalTimer = setTimeout(() => stop(new NativeDocumentError("processing_limit", "total_time")), 600_000);
	let pageTimer: ReturnType<typeof setTimeout> | undefined;
	const measureRss = () => {
		if (usage.symbols.proc_pid_rusage(child.pid, 0, buffer) !== 0) return;
		const resident = Number(view.getBigUint64(64, true));
		peakRss = Math.max(peakRss, resident); rssSamples++;
		if (resident > 1024 * 1024 * 1024) stop(new NativeDocumentError("processing_limit", "rss"));
	};
	const rssTimer = setInterval(measureRss, 20);
	const output = async () => {
		let bytes = 0;
		const chunks: Uint8Array[] = [];
		for await (const chunk of child.stdout) {
			bytes += chunk.length;
			if (bytes > 16 * 1024 * 1024) { stop(new NativeDocumentError("processing_limit", "output_bytes")); break; }
			chunks.push(chunk);
		}
		return Buffer.concat(chunks);
	};
	const progress = async () => {
		const decoder = new TextDecoder("utf-8", { fatal: true });
		let line = "", bytes = 0;
		for await (const chunk of child.stderr) {
			bytes += chunk.length;
			if (bytes > 64 * 1024) { stop(new NativeDocumentError("invalid_native_output")); break; }
			line += decoder.decode(chunk, { stream: true });
			let boundary: number;
			while ((boundary = line.indexOf("\n")) >= 0) {
				const current = line.slice(0, boundary); line = line.slice(boundary + 1);
				if (current === '{"stage":"isolated","page":0}') {
					if (isolated) { stop(new NativeDocumentError("invalid_native_output")); continue; }
					isolated = true;
					// The child is alive and blocked on stdin here. A required measurement at
					// this barrier makes even sub-20ms decodes independent of timer scheduling.
					measureRss();
					context.onProgress?.({ stage: "isolated", page: 0 });
					if (!context.isCurrent()) stop(new NativeDocumentError("stale_preparation"));
					if (!failure) { child.stdin.write(wire); await child.stdin.end(); }
				} else if (/^\{"stage":"page-start","page":(?:[1-9]|[1-9][0-9]|[12][0-9]{2}|300)\}$/.test(current)) {
					if (pageTimer) { stop(new NativeDocumentError("invalid_native_output")); continue; }
					pageTimer = setTimeout(() => stop(new NativeDocumentError("processing_limit", "page_time")), 60_000);
					const page = /"page":(\d+)/.exec(current)?.[1];
					context.onProgress?.({ stage: "page-start", page: Number(page) });
				} else if (/^\{"stage":"page-end","page":\d+\}$/.test(current)) {
					clearTimeout(pageTimer); pageTimer = undefined;
					context.onProgress?.({ stage: "page-end", page: Number(/"page":(\d+)/.exec(current)?.[1]) });
				} else if (/^\{"stage":"ocr","page":\d+\}$/.test(current)) {
					context.onProgress?.({ stage: "ocr", page: Number(/"page":(\d+)/.exec(current)?.[1]) });
				} else if (/^\{"stage":"ocr-config","revision":\d+,"languages":\["ko-KR","en-US"\]\}$/.test(current)) {
					ocrRevision = Number(/"revision":(\d+)/.exec(current)?.[1]);
				}
			}
		}
	};
	try {
		const [stdout, , exit] = await Promise.all([output(), progress(), child.exited]);
		if (failure) throw failure;
		if (!isolated || rssSamples === 0 || (operation === "document.ocr" && (!Number.isSafeInteger(ocrRevision) || ocrRevision < 1))) {
			throw new NativeDocumentError("native_reader_unavailable");
		}
		if (!context.isCurrent()) throw new NativeDocumentError("stale_preparation");
		if (!stdout.length || stdout[stdout.length - 1] !== 10 || stdout.subarray(0, -1).includes(10)) fail();
		const frame = parseTerminal(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(stdout)),
			{ requestId, operation, originalSha256, options: selected });
		if (exit !== 0 || pageTimer !== undefined) fail();
		const optionsSha256 = hash(JSON.stringify({ version: 1, operation,
			options: { format: selected.format, encoding: selected.encoding ?? null,
				firstPage: selected.firstPage ?? 1, pageLimit: selected.pageLimit ?? 2, lineLimit: selected.lineLimit ?? 2000 },
			render: { edge: 1568, imageBytes: 4 * 1024 * 1024, ocrDpi: 300, pixels: 12_000_000 },
			ocrRevision: operation === "document.ocr" ? ocrRevision : null,
			ocrLanguages: operation === "document.ocr" ? ["ko-KR", "en-US"] : [] }));
		return { ...frame, optionsSha256,
			representationKey: hash(JSON.stringify([originalSha256, build.sourceSha256, build.buildSha256, optionsSha256])),
			helperSourceSha256: build.sourceSha256, helperBuildSha256: build.buildSha256,
			ocrRevision,
			resources: { peakRss, rssSamples, reaped: true } };
	} catch (error) {
		if (error instanceof SyntaxError || error instanceof TypeError) throw new NativeDocumentError("invalid_native_output");
		throw error;
	} finally {
		clearInterval(rssTimer); clearTimeout(totalTimer); clearTimeout(pageTimer);
		context.signal.removeEventListener("abort", abort);
		context.deadline?.removeEventListener("abort", expire);
		child.kill("SIGKILL"); await child.exited; usage.close();
	}
}
