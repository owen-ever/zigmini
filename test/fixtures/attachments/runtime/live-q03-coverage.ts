import { createHash } from "node:crypto";
import { Q03BoundaryError } from "./live-q03-policy.ts";

interface Document {
	readonly id: string;
	readonly sha256: string;
	readonly pages: number;
}

function record(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function refuse(): never {
	throw new Q03BoundaryError("invalid_request");
}

export function verifyQ03PageCoverage(
	events: readonly unknown[], documents: readonly Document[], sessionId: string, forwardedImages: readonly string[],
) {
	if (documents.length !== 3 || new Set(documents.map((document) => document.id)).size !== 3 || !sessionId) refuse();
	const native = events.filter(record).filter((event) => event.sessionId === sessionId);
	const forwarded = new Set(forwardedImages);
	let pageCount = 0;
	for (const document of documents) {
		if (!document.id || !/^[a-f0-9]{64}$/.test(document.sha256) ||
			!Number.isSafeInteger(document.pages) || document.pages < 1) refuse();
		const seen = new Set<number>();
		for (const [startIndex, start] of native.entries()) {
			if (start.type !== "tool_execution_start" || start.toolName !== "zgw_attachment_read" ||
				!record(start.args) || start.args.attachmentId !== document.id || start.args.view !== "pages" ||
				typeof start.toolCallId !== "string") continue;
			const end = native.find((event, index) => index > startIndex && event.type === "tool_execution_end" &&
				event.toolName === "zgw_attachment_read" && event.toolCallId === start.toolCallId);
			if (!end || end.isError !== false || !record(end.result) || !record(end.result.details) ||
				!Array.isArray(end.result.content)) refuse();
			const details = end.result.details;
			if (details.attachmentId !== document.id || details.originalSha256 !== document.sha256 ||
				details.view !== "pages" || details.truncated !== false || !record(details.coverage) ||
				details.coverage.totalPages !== document.pages || !Array.isArray(details.coverage.pages)) refuse();
			const pages = details.coverage.pages;
			const images = end.result.content.filter(record).filter((item) => item.type === "image");
			if (pages.length < 1 || pages.length > 2 || images.length !== pages.length) refuse();
			for (const [index, page] of pages.entries()) {
				const image = images[index];
				if (!record(page) || !Number.isSafeInteger(page.page) || typeof page.page !== "number" ||
					page.page < 1 || page.page > document.pages || page.representation !== "rendered-image" ||
					!image || typeof image.data !== "string" || typeof image.mimeType !== "string" ||
					!["image/jpeg", "image/png", "image/gif", "image/webp"].includes(image.mimeType)) refuse();
				const bytes = Buffer.from(image.data, "base64");
				if (bytes.length === 0 || bytes.toString("base64") !== image.data ||
					!forwarded.has(createHash("sha256").update(bytes).digest("hex"))) refuse();
				seen.add(page.page);
			}
		}
		if (seen.size !== document.pages) refuse();
		pageCount += seen.size;
	}
	return { documents: documents.length, pages: pageCount };
}
