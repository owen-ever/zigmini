import { accepts, choices, decimal, idSet, integer, list, object, revision, sha, text, uuid } from "./schema.ts";
import type { Schema } from "./schema.ts";

const view = choices("text", "pages");
const format = choices("html", "md", "txt", "pdf");
const encoding = choices("utf-8", "utf-16le", "utf-16be", "euc-kr", "cp949");
const state = choices("snapshotting", "sealed", "preparing", "ready", "bound", "discarded", "error", "revoked");
const readMode = choices("text", "native-document", "pages", "ocr");
const optionalText = { type: "string" } as const;
// Darwin arm64: signed dev_t, unsigned ino_t; total ns preserves the entire signed time_t timespec range.
const device = decimal("-2147483648", "2147483647");
const inode = decimal("0", "18446744073709551615");
const nanos = decimal("-9223372036854775808000000000", "9223372036854775807999999999");
const identity = object({ device, inode, size: integer(10485760), mtimeNs: nanos, ctimeNs: nanos, nlink: integer(1) });
const metadata = {
	id: uuid, grantId: uuid, name: text, format, bytes: integer(10485760), sha256: sha, readMode, pageCount: integer(300),
};
const ownerDocument = object(metadata, ["id", "grantId", "name", "format", "bytes", "sha256", "readMode"]);
const entry = object({
	entryToken: text, kind: choices("directory", "file", "disabled"), name: text, relativeDisplay: text,
	size: { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER }, modifiedAt: text, selectable: { type: "boolean" }, reason: text,
}, ["entryToken", "kind", "name", "relativeDisplay", "selectable"]);
const page = object({ page: integer(300), representation: choices("native-text", "rendered-image", "ocr-text", "verified-blank") });
const coverage = object({ totalPages: integer(300), pages: list(page, 300) });
const nativeEntry = object({
	name: text, kind: choices("directory", "file", "disabled"), identity, selectable: { type: "boolean" }, reason: text,
}, ["name", "kind", "selectable"]);
const segments: Schema = { type: "array", items: { type: "string", minLength: 1, pattern: "^(?!\\.{1,2}$)[^/\\u0000]+$" }, minItems: 0, maxItems: 256 };
const imageContent = object({ type: choices("image"), data: text, mimeType: choices("image/jpeg", "image/png") });
const content = { oneOf: [
	object({ type: choices("text"), text: optionalText }),
	imageContent,
] } satisfies Schema;
const resultBase = {
	originalSha256: sha, representationSha256: sha, view, coverage, nextCursor: text,
	content: list(content, 2000), truncated: { type: "boolean", enum: [false] },
} satisfies Readonly<Record<string, Schema>>;
const requiredResult = ["originalSha256", "representationSha256", "view", "coverage", "content", "truncated"] as const;
const ownerRead = object({ attachmentId: uuid, ...resultBase }, ["attachmentId", ...requiredResult]);
const artifactRead = object({
	artifactId: uuid, requestId: uuid, resultId: uuid, supportedViews: idSet(view, 2), ...resultBase,
}, ["artifactId", "requestId", "supportedViews", ...requiredResult]);
const inputBase = { text: optionalText, images: idSet(text, 4), references: idSet(revision, 4), submissionId: uuid };
const inputData = { oneOf: [
	object(inputBase, ["text"]),
	object({ ...inputBase, attachments: { type: "array", items: uuid, minItems: 1, maxItems: 4, uniqueItems: true } }, ["text", "attachments", "submissionId"]),
] } satisfies Schema;
const nil = { type: "null" } as const satisfies Schema;
const zero = { type: "integer", minimum: 0, maximum: 0 } as const satisfies Schema;
const started = { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER } as const satisfies Schema;
const nullableSha = { oneOf: [nil, sha] } satisfies Schema;
const pending = (revision: Schema, state: Schema = choices("pending")) => object({ revision, state });
const prepared = { sha256: sha, readMode, preparation: pending(revision, choices("ready")) };
// Status and attachment.updated share lifecycle facts, not a manufactured ready DTO.
const lifecycle: readonly Readonly<Record<string, Schema>>[] = [
	{ state: choices("snapshotting"), sha256: nil, readMode: nil, preparation: pending(zero) },
	{ state: choices("sealed"), sha256: sha, readMode: nil, preparation: pending(started) },
	{ state: choices("preparing"), sha256: sha, readMode: nil, preparation: pending(revision) },
	{ state: choices("ready", "bound", "revoked"), ...prepared },
	...["error", "discarded"].flatMap(state => {
		const preparationState = state === "error" ? choices("error", "encoding_required") : choices("pending", "error", "encoding_required");
		return [
			{ state: choices(state), sha256: nullableSha, readMode: nil, preparation: pending(zero, preparationState), error: text },
			{ state: choices(state), sha256: sha, readMode: nil, preparation: pending(revision, preparationState), error: text },
			{ state: choices(state), ...prepared, error: text },
		];
	}),
];
function lifecycleContract(base: Readonly<Record<string, Schema>>, original: boolean): Schema {
	return { oneOf: lifecycle.map(fields => {
		const properties = { ...base, ...Object.fromEntries(Object.entries(fields).filter(([key]) => original || key !== "sha256")) };
		const required = Object.keys(properties).filter(key => key !== "error");
		const state = fields.state;
		if (state && "type" in state && state.type === "string" && state.enum?.[0] === "error") required.push("error");
		return object(properties, required);
	}) };
}
const attachmentUpdate = lifecycleContract({ draftId: uuid, attachmentId: uuid, revision }, false);
const base64: Schema = { type: "string", minLength: 4, maxLength: 13981016,
	pattern: "^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$" };
const documentSource = { attachmentId: uuid, grantId: uuid, originalSha256: sha };
const documentContent = object({
	type: choices("document"), mimeType: choices("application/pdf"), name: text, data: base64,
	provenance: object(documentSource),
});
const documentReference = object({
	type: choices("document"), mimeType: choices("application/pdf"), name: text,
	source: object({ kind: choices("attachment"), ...documentSource }),
});
const admissionManifest = object({
	attachmentId: uuid, expectedRevision: revision, preparationRevision: revision,
	originalSha256: sha, representationSha256: sha,
});
const textCursor = object({ originalSha256: sha, representationSha256: sha, offset: integer(20971519) });
const textPosition = { type: "integer", minimum: 0, maximum: 20971520 } as const satisfies Schema;
const textRange = object({ start: textPosition, end: textPosition, totalScalars: textPosition, totalBytes: textPosition });
const documentOptions = { format, encoding, firstPage: integer(300), pageLimit: integer(2), lineLimit: integer(2000) };
const documentComplete = { requestId: uuid, type: choices("document.complete"), originalSha256: sha,
	representationSha256: sha, coverage, content: list(content, 2000) };

/** Frozen wire shapes, not runtime authorization implementations. */
export const CONTRACTS: Readonly<Record<string, Schema>> = {
	pickerCreate: object({ convId: text, draftId: uuid }),
	pickerCreated: object({ pickerId: text, rootEntries: list(entry, 3), currentDirectoryToken: text, revision }),
	pickerList: object({ directoryToken: text, cursor: text, query: { type: "string", maxLength: 200 }, showHidden: { type: "boolean" } }, ["directoryToken"]),
	pickerListed: object({ entries: list(entry, 50), parentToken: text, nextCursor: text }, ["entries"]),
	select: object({ entryToken: text, operationId: uuid }),
	selectionReceipt: object({ attachmentId: uuid, state, revision }),
	attachmentUpdated: object({
		v: integer(1), id: text, ts: text, conv: text, type: choices("attachment.updated"), data: attachmentUpdate,
	}),
	prepare: object({ expectedRevision: revision, operationId: uuid, encoding }),
	discard: object({ expectedRevision: revision }),
	revoke: object({ grantId: uuid, expectedRevision: revision }),
	attachmentStatus: lifecycleContract({ id: uuid, name: text, format, bytes: integer(10485760), revision }, true),
	input: object({ type: choices("input.text"), conv: text, data: inputData }),
	ownerDocument,
	ownerMessage: object({ origin: choices("owner-attachment"), text: optionalText, attachments: list(ownerDocument, 4) }),
	attachmentAdmission: object({
		convId: text, draftId: uuid, ownerPrincipal: text, convEpoch: revision,
		recipient: object({ kind: choices("main", "agent"), id: text, epoch: revision }),
		submissionId: uuid, requestDigest: sha, inspectedTextSha256: sha, text: optionalText,
		attachments: { type: "array", items: admissionManifest, minItems: 1, maxItems: 4 },
	}),
	attachmentAccepted: object({
		convId: text, submissionId: uuid, messageSeq: revision, pendingDispatchSeq: revision, attachments: list(ownerDocument, 4),
	}),
	documentContent,
	documentReference,
	documentRpc: object({
		sessionId: text, message: optionalText, streamingBehavior: choices("steer"), clientInputId: uuid,
		sessionTitlePrompt: optionalText, images: list(imageContent, 4),
		documents: { type: "array", items: documentContent, minItems: 1, maxItems: 4 }, attachments: list(ownerDocument, 4),
	}, ["sessionId", "message", "streamingBehavior", "clientInputId", "sessionTitlePrompt", "documents", "attachments"]),
	documentHistory: object({
		role: choices("user"), clientInputId: uuid, origin: choices("owner-attachment"),
		content: list({ oneOf: [content, documentReference] }, 2000), attachments: list(ownerDocument, 4),
	}),
	read: object({ attachmentId: uuid, view, cursor: text, limit: integer(2000) }, ["attachmentId", "view"]),
	ownerRead,
	artifactRead,
	stage: { oneOf: [
		object({ agentId: text, path: text }),
		object({ agentId: text, attachmentId: uuid }),
		object({ agentId: text, scopedArtifact: object({ requestId: uuid, artifactId: uuid }) }),
	] },
	artifactReadRequest: object({ requestId: uuid, artifactId: uuid, view, cursor: text, limit: integer(2000) }, ["requestId", "artifactId"]),
	privateIdentity: identity,
	exportReceipt: object({
		attachmentId: uuid, sourceGrantId: uuid, sourceGrantRevision: revision, originMessageSeq: revision,
		sourceConvId: text, sourceRecipientId: text, sourceConvEpoch: revision, sourceRecipientEpoch: revision,
		originalSha256: sha, bytes: integer(10485760), format, name: text,
	}),
	resourceRef: { oneOf: [
		object({ kind: choices("owner_attachment"), attachmentId: uuid, originalSha256: sha }),
		object({ kind: choices("collaboration_artifact"), requestId: uuid, artifactId: uuid, resultId: uuid, originalSha256: sha },
			["kind", "requestId", "artifactId", "originalSha256"]),
	] },
	cas: object({ expectedRevision: revision, jobGeneration: uuid }),
	helperRequest: { oneOf: [
		object({ version: integer(1), requestId: uuid, operation: choices("selector.list"), root: choices("home", "computer", "downloads"), segments,
			showHidden: { type: "boolean" }, query: { type: "string", maxLength: 200 }, afterName: text },
		["version", "requestId", "operation", "root", "segments", "showHidden"]),
		object({ version: integer(1), requestId: uuid, operation: choices("selector.snapshot"), root: choices("home", "computer", "downloads"), segments, expectedIdentity: identity }),
		object({ version: integer(1), requestId: uuid, operation: choices("document.inspect", "document.pages"),
			originalBase64: base64,
			options: object(documentOptions, ["format"]) }),
		object({ version: integer(1), requestId: uuid, operation: choices("document.text", "document.ocr"),
			originalBase64: base64, options: object({ ...documentOptions, cursor: textCursor }, ["format"]) }),
	] },
	helperFrame: { oneOf: [
		object({ requestId: uuid, type: choices("selector.listed"), entries: list(nativeEntry, 50), nextName: text }, ["requestId", "type", "entries"]),
		object({ requestId: uuid, type: choices("chunk"), index: { type: "integer", minimum: 0, maximum: 10485760 }, base64: text }),
		object({ requestId: uuid, type: choices("snapshot.complete"), before: identity, after: identity, bytes: integer(10485760), sha256: sha }),
		object(documentComplete),
		object({ ...documentComplete, textRange, nextCursor: textCursor }, [...Object.keys(documentComplete), "textRange"]),
		object({ requestId: uuid, type: choices("error"), code: choices("host_access_denied", "file_changed", "invalid_pdf", "password_required", "encoding_required", "unsupported_encoding", "ocr_failed", "processing_limit") }),
	] },
};

export function validateContract(key: string, value: unknown): boolean {
	const schema = Object.hasOwn(CONTRACTS, key) ? CONTRACTS[key] : undefined;
	return schema !== undefined && accepts(schema, value);
}

if (import.meta.main) {
	let request: unknown;
	try { request = JSON.parse(await Bun.stdin.text()); }
	catch (error) {
		if (!(error instanceof SyntaxError)) throw error;
		console.log(JSON.stringify({ valid: false, error: "invalid_json" }));
		process.exit(1);
	}
	if (request === null || typeof request !== "object" || !("key" in request) || typeof request.key !== "string" || !("payload" in request)) {
		console.log(JSON.stringify({ valid: false }));
		process.exit(1);
	}
	const valid = validateContract(request.key, request.payload);
	console.log(JSON.stringify({ valid, ...(valid ? { payload: request.payload } : {}) }));
	process.exit(valid ? 0 : 1);
}
