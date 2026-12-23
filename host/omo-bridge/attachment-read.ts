import { createSecretKey, randomBytes, randomUUID, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseManagedCallIdentity, type ManagedCallIdentity } from "../../src/agent/managed-call.ts";
import { attachmentDocumentCall, attachmentReadCall } from "../../src/attachments/managed-binding.ts";
import { localRequest } from "../../src/local-request.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import { buildManagedCallProof, type ManagedNativeContext } from "./managed-call.ts";

export const ATTACHMENT_READ_TOOL = "zgw_attachment_read";
const ROUTE = "/internal/attachment-read";
const DOCUMENT_ROUTE = "/internal/attachment-document";
type NativeContext = ManagedNativeContext & { readonly cwd?: string };
export interface AttachmentExtension {
	readonly sessionKind: string;
	readonly sessionContext: Readonly<Record<string, string>>;
	readonly rpc: { handle(name: string, handler: (data: unknown) => unknown): void };
	on(event: "session_start" | "session_shutdown", handler: (event: unknown, ctx: NativeContext) => unknown): void;
	/** Present only on an engine that supports document input. */
	setDocumentResolver?(resolve: (request: DocumentResolverRequest) => Promise<unknown>): void;
	registerTool(tool: { name: string; label: string; description: string; parameters: unknown;
		permissionParser(input: Record<string, unknown>): { permission: string; patterns: string[]; always: string[] }[];
		execute(id: string, params: Record<string, unknown>, signal: AbortSignal | undefined, onUpdate: unknown, ctx: NativeContext): Promise<unknown> }): void;
}
interface DocumentResolverRequest { readonly reference: { readonly source: { readonly attachmentId: string; readonly grantId: string; readonly originalSha256: string } }; readonly mode: string; readonly sessionId: string; readonly signal?: AbortSignal }
type BoundIdentity = Omit<ManagedCallIdentity, "inputId" | "toolCallId" | "logicalCallId">;
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Registers only for managed main and agent sessions. Work and CLI sessions get no tool and no handler. */
export function installAttachmentRead(pi: AttachmentExtension): { bound(): boolean } {
	const role = pi.sessionContext.zgw_role, conv = pi.sessionContext.zgw_conv;
	if (pi.sessionKind !== "interactive" || !conv || (role !== "main" && role !== "agent")) return { bound: () => false };
	let manager: ManagedNativeContext["sessionManager"] | undefined;
	let binding: { identity: BoundIdentity; secret: KeyObject; inputId: string | null } | null = null;
	pi.on("session_start", (_event, ctx) => { manager = ctx.sessionManager; binding = null; });
	pi.on("session_shutdown", () => { manager = undefined; binding = null; });
	pi.rpc.handle("zgw.attachment_bind", data => {
		if (!record(data) || typeof data.secret !== "string" || !/^[a-f0-9]{64}$/.test(data.secret) || !record(data.identity) || !manager) throw new Error("attachment_bind_invalid");
		const identity = parseManagedCallIdentity({ ...data.identity, inputId: "pending", toolCallId: "pending", logicalCallId: "pending" });
		if (identity.convId !== conv || identity.role !== role || identity.agentId !== (pi.sessionContext.zgw_agent ?? null) ||
			identity.durableSessionId !== manager.getSessionId() || identity.sessionPath !== manager.getSessionFile()) throw new Error("attachment_bind_mismatch");
		binding = { identity, secret: createSecretKey(Buffer.from(data.secret, "hex")), inputId: typeof data.inputId === "string" ? data.inputId : null };
		return { ok: true, documentResolver: resolverRegistered };
	});
	// Inline bytes are fetched here, per provider request, and never stored in the session. An unbound session gets the unavailable label.
	const resolverRegistered = typeof pi.setDocumentResolver === "function";
	pi.setDocumentResolver?.(async request => {
		const current = binding, native = manager;
		if (!current || !native || current.inputId === null || request.sessionId !== native.getSessionId()) return { status: "attachment_unavailable" };
		const { attachmentId, grantId, originalSha256 } = request.reference.source;
		const body = new TextEncoder().encode(JSON.stringify({ attachmentId, grantId, originalSha256, mode: request.mode }));
		const toolCallId = `document-${randomUUID()}`;
		const identity = parseManagedCallIdentity({ ...current.identity, inputId: current.inputId, toolCallId, logicalCallId: attachmentDocumentCall(toolCallId) });
		const proof = buildManagedCallProof({ native: { sessionManager: native }, nativeInstance: native, identity, secret: current.secret,
			currentIdentity: () => (binding === current && current.inputId === identity.inputId ? identity : null) },
		{ method: "POST", route: DOCUMENT_ROUTE, operation: "attachment.document", body, nonce: randomBytes(32).toString("hex") });
		try {
			const base = process.env.ZGW_WORK_URL ?? `http://127.0.0.1:${process.env.ZGW_PORT ?? "8700"}`;
			const response = await localRequest(new URL(DOCUMENT_ROUTE, base), { method: "POST", redirect: "error", body,
				headers: { authorization: `Bearer ${readFileSync(runtimePaths().omoTokenFile, "utf8").trim()}`, "content-type": "application/json",
					"x-zigmini-managed-call": Buffer.from(JSON.stringify(proof)).toString("base64") },
				signal: request.signal ? AbortSignal.any([request.signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000) });
			return response.ok ? await response.json() : { status: "attachment_unavailable" };
		} catch (error) {
			if (error instanceof Error && error.name === "AbortError") throw error;
			return { status: "attachment_unavailable" };
		}
	});
	pi.rpc.handle("zgw.attachment_input", data => {
		if (!binding || !record(data) || data.sessionIncarnation !== binding.identity.sessionIncarnation || typeof data.inputId !== "string") throw new Error("attachment_input_mismatch");
		binding.inputId = data.inputId;
		return { ok: true };
	});
	pi.registerTool({
		name: ATTACHMENT_READ_TOOL, label: "Attachment read",
		// Sending a file is already the owner's permission to read it, so a read preset must not ask again (C9-1).
		permissionParser: input => [{ permission: "read", patterns: [`zgw-attachment:${String(input.attachmentId)}`], always: [] }],
		description: "Read a document the user attached to this conversation. Identify it only by attachmentId from the message metadata. view text returns extracted text; view pages returns rendered pages of a PDF. Continue with nextCursor until it is absent.",
		parameters: { type: "object", additionalProperties: false, required: ["attachmentId", "view"], properties: {
			attachmentId: { type: "string" }, view: { type: "string", enum: ["text", "pages"] },
			cursor: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 2000 } } },
		async execute(toolCallId, params, signal, _onUpdate, ctx) {
			const current = binding, native = manager;
			if (!current || !native || current.inputId === null) throw new Error("attachment_read_unbound");
			const body = new TextEncoder().encode(JSON.stringify(params));
			const identity = parseManagedCallIdentity({ ...current.identity, inputId: current.inputId, toolCallId, logicalCallId: attachmentReadCall(toolCallId) });
			const proof = buildManagedCallProof({ native: ctx, nativeInstance: native, identity, secret: current.secret,
				currentIdentity: () => (binding === current && current.inputId === identity.inputId ? identity : null) },
			{ method: "POST", route: ROUTE, operation: "attachment.read", body, nonce: randomBytes(32).toString("hex") });
			const base = process.env.ZGW_WORK_URL ?? `http://127.0.0.1:${process.env.ZGW_PORT ?? "8700"}`;
			const response = await localRequest(new URL(ROUTE, base), { method: "POST", redirect: "error", body,
				headers: { authorization: `Bearer ${readFileSync(runtimePaths().omoTokenFile, "utf8").trim()}`, "content-type": "application/json",
					"x-zigmini-managed-call": Buffer.from(JSON.stringify(proof)).toString("base64") },
				signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000) });
			const result: unknown = await response.json();
			if (!response.ok || !record(result) || !Array.isArray(result.content)) throw new Error(record(result) && typeof result.error === "string" ? result.error : `attachment_read_http_${response.status}`);
			const { content, ...details } = result;
			return { content: [{ type: "text", text: JSON.stringify(details) }, ...content], details };
		},
	});
	return { bound: () => binding !== null };
}
