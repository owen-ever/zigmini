import { createSecretKey, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { collaborationDigest, type CollaborationBinding } from "../../src/agent/collaboration-types.ts";
import { parseManagedCallIdentity, type ManagedCallIdentity, type ManagedCallProof, type ManagedCallRequest } from "../../src/agent/managed-call.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import { buildManagedCallProof, type ManagedNativeContext } from "./managed-call.ts";
export { CollaborationSnapshots } from "./agent-collaboration-files.ts";

export type SnapshotCall = { readonly requestId: string; readonly requestRevision: number; readonly operationKey: string; readonly bindingDigest: string; readonly paths: readonly string[] };
export type SnapshotTicket = { readonly operationKey: string; readonly requestId: string; readonly requestRevision: number; readonly binding: CollaborationBinding };
export type SealedOutput = { readonly path: string; readonly sealedName: string; readonly sha256: string; readonly bytes: number; readonly mediaType: string; readonly name: string };
export type SnapshotError = "invalid_snapshot" | "snapshot_conflict" | "binding_conflict" | "request_blocked" | "read_only_continuation" |
	"agent_knowledge_locked" | "snapshot_not_quiescent" | "file_not_found" | "file_changed" | "file_not_regular" | "file_linked" |
	"path_forbidden" | "file_too_large" | "snapshot_io_failed" | "snapshot_unknown";
export type SnapshotResult = { readonly ok: true; readonly snapshotKey: string; readonly requestId: string; readonly bindingDigest: string; readonly files: readonly SealedOutput[] } |
	{ readonly ok: false; readonly error: SnapshotError };
export interface SnapshotPort { snapshot(requestId: string, paths: readonly string[]): Promise<SnapshotResult> }
export interface CollaborationInvocation extends ManagedCallRequest { readonly proof: ManagedCallProof; readonly signal?: AbortSignal }
export interface CollaborationTool {
	readonly name: string; readonly label: string; readonly description: string; readonly parameters: unknown;
	readonly serverPinned?: boolean;
	execute(id: string, params: Record<string, unknown>, signal: AbortSignal | undefined, update: unknown, ctx: unknown): Promise<unknown>;
}
export interface CollaborationApi {
	readonly sessionKind: string; readonly sessionContext: Readonly<Record<string, string>>;
	readonly rpc: { handle(name: string, handler: (data: unknown) => unknown): void };
	registerTool(tool: CollaborationTool): void;
}
type Native = ManagedNativeContext & { readonly sessionManager: ManagedNativeContext["sessionManager"] & { getEntries(): readonly unknown[] } };
type Bound = {
	readonly identity: ManagedCallIdentity; readonly binding: CollaborationBinding;
	readonly requestId: string | null; readonly rootId: string | null; readonly secret: ReturnType<typeof createSecretKey>;
	readonly read: Readonly<Record<string, unknown>> | null;
};
export class CollaborationExtensionError extends Error {
	constructor(readonly code: string) { super(code); this.name = "CollaborationExtensionError"; }
}
export const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const integer = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const fail = (code: string): never => { throw new CollaborationExtensionError(code); };
/** The SDK is a runtime boundary; retain its guarded getters and original manager, never a cloned context. */
function isNative(value: unknown): value is Native {
	if (!record(value) || !record(value.sessionManager)) return false;
	const manager = value.sessionManager;
	return typeof manager.getSessionId === "function" && typeof manager.getSessionFile === "function" && typeof manager.getEntries === "function";
}
function native(value: unknown): Native { return isNative(value) ? value : fail("native_context_mismatch"); }
const string = { type: "string", minLength: 1 };
const strings = { type: "array", items: string, maxItems: 10, uniqueItems: true };
const specs = {
	request: { fields: { agentId: string, kind: { enum: ["task", "question"] }, text: string, files: strings, retryOf: string }, required: ["agentId", "kind", "text"] },
	result: { fields: { requestId: string, status: { enum: ["completed", "failed"] }, text: string, outputs: strings }, required: ["requestId", "status", "text"] },
	requests: { fields: { requestId: string }, required: [] },
	cancel: { fields: { requestId: string, expectedRevision: { type: "integer", minimum: 0 }, reason: string }, required: ["requestId", "expectedRevision", "reason"] },
	files: { fields: { operation: { enum: ["stage", "list", "read"] }, agentId: string, path: string, attachmentId: string,
		scopedArtifact: { type: "object", properties: { requestId: string, artifactId: string }, required: ["requestId", "artifactId"], additionalProperties: false },
		requestId: string, artifactId: string, view: { enum: ["text", "pages"] }, cursor: string, limit: { type: "integer", minimum: 1 } }, required: ["operation"] },
} as const;
type Operation = keyof typeof specs;
const OPERATIONS = ["request", "result", "requests", "cancel", "files"] as const;
export const COLLABORATION_TOOLS = OPERATIONS.map(name => `zgw_agent_${name}`);
function payload(operation: Operation, p: Record<string, unknown>): void {
	const spec = specs[operation];
	if (Object.keys(p).some(k => !Object.hasOwn(spec.fields, k)) || spec.required.some(k => !Object.hasOwn(p, k))) fail("invalid_payload");
	for (const [key, value] of Object.entries(p)) {
		if (["files", "outputs"].includes(key)) {
			if (!Array.isArray(value) || value.length > 10 || !value.every(text) || new Set(value).size !== value.length) fail("invalid_payload");
		} else if (["expectedRevision", "limit"].includes(key)) {
			if (!integer(value) || (key === "limit" && value === 0)) fail("invalid_payload");
		} else if (key === "scopedArtifact") {
			if (!record(value) || Object.keys(value).length !== 2 || !text(value.requestId) || !text(value.artifactId)) fail("invalid_payload");
		} else if (!text(value)) fail("invalid_payload");
	}
	if (typeof p.text === "string" && Buffer.byteLength(p.text) > 65536) fail("payload_too_large");
	if (operation === "request" && p.kind !== "task" && p.kind !== "question") fail("invalid_payload");
	if (operation === "result" && p.status !== "completed" && p.status !== "failed") fail("invalid_payload");
	if (operation !== "files") return;
	const fields = p.operation === "stage" ? ["operation", "agentId", "path", "attachmentId", "scopedArtifact"] :
		p.operation === "list" ? ["operation", "requestId"] : p.operation === "read" ? ["operation", "requestId", "artifactId", "view", "cursor", "limit"] : [];
	if (Object.keys(p).some(k => !fields.includes(k))) fail("invalid_payload");
	switch (p.operation) {
		case "stage": if (!text(p.agentId) || ["path", "attachmentId", "scopedArtifact"].filter(k => Object.hasOwn(p, k)).length !== 1) fail("invalid_payload"); break;
		case "list": if (!text(p.requestId)) fail("invalid_payload"); break;
		case "read": if (!text(p.requestId) || !text(p.artifactId) || (p.view !== undefined && p.view !== "text" && p.view !== "pages")) fail("invalid_payload"); break;
		default: fail("invalid_payload");
	}
}
async function transport(call: CollaborationInvocation): Promise<unknown> {
	const token = readFileSync(runtimePaths().omoTokenFile, "utf8").trim();
	const base = process.env.ZGW_WORK_URL ?? `http://127.0.0.1:${process.env.ZGW_PORT ?? "8700"}`;
	const response = await fetch(new URL(call.route, base), { method: call.method, redirect: "error",
		headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-zgw-managed-proof": JSON.stringify(call.proof) },
		body: Buffer.from(call.body), signal: call.signal ? AbortSignal.any([call.signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000) });
	const result: unknown = await response.json();
	if (!response.ok) fail(`collaboration_http_${response.status}`);
	return result;
}
/** One controller per actual extension API. Public metadata selects registration, never authority. */
const registrations = new WeakMap<object, CollaborationControl>();
export function registerAgentCollaboration(api: CollaborationApi, send: (call: CollaborationInvocation) => Promise<unknown> = transport): CollaborationControl | undefined {
	const role = api.sessionContext.zgw_role;
	if (api.sessionKind !== "interactive" || (role !== "main" && role !== "agent") || (role === "agent" && !api.sessionContext.zgw_agent)) return;
	const existing = registrations.get(api);
	if (existing) return existing;
	const control = new CollaborationControl(role, send);
	registrations.set(api, control);
	api.rpc.handle("zgw.agent_collaboration_identity", () => control.identity());
	api.rpc.handle("zgw.agent_collaboration_runtime", () => control.runtimeInfo());
	api.rpc.handle("zgw.agent_collaboration_bind", data => control.bind(data));
	api.rpc.handle("zgw.agent_collaboration_revoke", () => { control.revoke(); return { revoked: true }; });
	api.rpc.handle("zgw.agent_snapshot", data => control.takeSnapshot(data));
	for (const op of OPERATIONS) {
		const spec = specs[op];
		api.registerTool({ name: `zgw_agent_${op}`, label: `Agent ${op}`, description: `Submit or inspect an explicitly bound collaboration ${op}.`,
			parameters: { type: "object", properties: spec.fields, required: spec.required, additionalProperties: false },
			execute: (id, params, signal, _update, ctx) => control.execute({ id, params, signal, ctx, operation: op }) });
	}
	return control;
}
/** State changes retire the exact captured capability, including calls already waiting in a file queue. */
export class CollaborationControl {
	private runtime: Native | undefined;
	private bound: Bound | undefined;
	private consumed = false;
	private retiredPeer = false;
	private snapshotHandler: ((data: unknown) => Promise<SnapshotResult>) | undefined;
	private fileActivity = () => 0;
	private frozen: { readonly operationKey: string; readonly payloadSha: string; readonly paths: readonly string[] } | undefined;
	private snapshot = { definitionSha: "", fingerprint: "" };
	constructor(readonly role: "main" | "agent", private readonly send: (call: CollaborationInvocation) => Promise<unknown>) {}
	installSnapshots(handler: (data: unknown) => Promise<SnapshotResult>, activity: () => number): void { this.snapshotHandler = handler; this.fileActivity = activity; }
	takeSnapshot(data: unknown): Promise<SnapshotResult> {
		return this.snapshotHandler ? this.snapshotHandler(data) : Promise.resolve({ ok: false, error: "snapshot_not_quiescent" });
	}
	start(ctx: unknown): void { this.revoke(); this.runtime = native(ctx); }
	applied(snapshot: { readonly definitionSha: string; readonly fingerprint: string }): void { this.snapshot = Object.freeze({ ...snapshot }); }
	runtimeInfo() {
		const ctx = this.runtime;
		const model = ctx && "model" in ctx && record(ctx.model) ? ctx.model : undefined;
		return { ...this.snapshot, ownedInFlight: this.fileActivity(), model: model && { provider: model.provider, modelId: model.id },
			thinking: ctx && "thinkingLevel" in ctx ? ctx.thinkingLevel : undefined };
	}
	identity() { return this.bound ? { ...this.bound.identity, appliedSha: this.snapshot.definitionSha, snapshotFingerprint: this.snapshot.fingerprint, consumed: this.consumed, ownedInFlight: this.fileActivity() } : null; }
	bind(data: unknown) {
		const runtime = this.runtime;
		if (!runtime || !record(data) || !record(data.binding) || !text(data.secret) || !/^[a-f0-9]{64}$/.test(data.secret) ||
			!(data.requestId === null || text(data.requestId)) || !(data.rootId === null || text(data.rootId))) return fail("invalid_binding");
		const identity = parseManagedCallIdentity(data.identity);
		const b = data.binding;
		if (identity.role !== this.role || identity.sessionPath !== runtime.sessionManager.getSessionFile() ||
			identity.durableSessionId !== runtime.sessionManager.getSessionId()) return fail("native_context_mismatch");
		for (const key of ["convId", "agentId", "lifecycleEpoch", "inputId", "activationId", "sessionPath", "durableSessionId", "gatewayGeneration"] as const) {
			if (identity[key] !== b[key]) return fail("binding_conflict");
		}
		if (!text(b.definitionSha) || b.definitionSha !== this.snapshot.definitionSha) return fail("version_conflict");
		if (!integer(b.ownerInputRevision) || (b.readContinuationId !== undefined && !text(b.readContinuationId))) return fail("invalid_binding");
		if (b.readContinuationId !== undefined) {
			if (!record(data.read) || data.read.operation !== "read") return fail("invalid_binding");
			payload("files", data.read);
		}
		const binding: CollaborationBinding = Object.freeze({ convId: identity.convId, agentId: identity.agentId, lifecycleEpoch: identity.lifecycleEpoch,
			inputId: identity.inputId, activationId: identity.activationId, sessionPath: identity.sessionPath, durableSessionId: identity.durableSessionId,
			gatewayGeneration: identity.gatewayGeneration, definitionSha: b.definitionSha, ownerInputRevision: b.ownerInputRevision,
			...(typeof b.readContinuationId === "string" ? { readContinuationId: b.readContinuationId } : {}) });
		this.revoke();
		this.retiredPeer = false;
		this.bound = Object.freeze({ identity, binding, requestId: data.requestId, rootId: data.rootId,
			read: record(data.read) ? Object.freeze(structuredClone(data.read)) : null, secret: createSecretKey(Buffer.from(data.secret, "hex")) });
		return this.identity();
	}
	input(event: unknown): boolean {
		if (record(event) && this.bound && event.inputId === this.bound.identity.inputId) { this.consumed = true; return true; }
		this.revoke(); this.retiredPeer = false; return false;
	}
	revoke(): void { this.retiredPeer = this.isPeer(); this.bound = undefined; this.consumed = false; this.frozen = undefined; }
	settle(): void { this.revoke(); }
	capture() {
		const bound = this.bound;
		if (!bound || !this.consumed) return fail("binding_missing");
		return { ...bound, assertCurrent: () => {
			if (this.bound !== bound || !this.consumed) fail("binding_missing");
		}, assertWritable: () => {
			if (this.bound !== bound || !this.consumed) fail("binding_missing");
			if (bound.binding.readContinuationId) fail("read_only_continuation");
			if (this.frozen) fail("request_blocked");
		} };
	}
	captureNative(ctx: unknown) {
		if (native(ctx).sessionManager !== this.runtime?.sessionManager) return fail("native_context_mismatch");
		return this.capture();
	}
	isPeer(): boolean { return this.retiredPeer || Boolean(this.bound?.identity.activationId || this.bound?.binding.readContinuationId); }
	assertGeneralTool(): void {
		if (this.retiredPeer && !this.bound) fail("binding_missing");
		if (this.bound?.binding.readContinuationId) fail("read_only_continuation");
		if (this.frozen) fail("request_blocked");
	}
	snapshotCapture(call: SnapshotCall) {
		const captured = this.capture(), frozen = this.frozen;
		if (!frozen || call.requestId !== captured.requestId || call.operationKey !== frozen.operationKey ||
			call.bindingDigest !== collaborationDigest(captured.binding)) return fail("binding_conflict");
		if (!integer(call.requestRevision) || !isDeepStrictEqual(call.paths, frozen.paths)) return fail("snapshot_conflict");
		if (captured.binding.readContinuationId) return fail("read_only_continuation");
		return captured;
	}
	async execute(call: { readonly id: string; readonly params: Record<string, unknown>; readonly signal: AbortSignal | undefined; readonly ctx: unknown; readonly operation: Operation }): Promise<unknown> {
		payload(call.operation, call.params);
		const capture = this.capture();
		const ctx = native(call.ctx);
		if (call.signal?.aborted || ctx.sessionManager !== this.runtime?.sessionManager) return fail("native_context_mismatch");
		if (capture.binding.readContinuationId && !(call.operation === "files" && isDeepStrictEqual(call.params, capture.read))) return fail("read_only_continuation");
		const operationKey = JSON.stringify([capture.identity.durableSessionId, call.id, call.operation]);
		if (this.frozen && (call.operation !== "result" || operationKey !== this.frozen.operationKey ||
			collaborationDigest(call.params) !== this.frozen.payloadSha)) return fail("request_blocked");
		if (call.operation === "request" && ((this.role === "agent" && (call.params.kind !== "question" || call.params.retryOf !== undefined)) ||
			call.params.agentId === capture.identity.agentId || (capture.identity.activationId !== null && capture.requestId === null))) return fail("request_forbidden");
		if (call.operation === "result" && (capture.requestId === null || call.params.requestId !== capture.requestId)) return fail("binding_conflict");
		let logical: string | undefined;
		for (const entry of ctx.sessionManager.getEntries()) {
			if (!record(entry) || !text(entry.id) || entry.type !== "message" || !record(entry.message) || entry.message.role !== "assistant" || !Array.isArray(entry.message.content)) continue;
			const ordinal = entry.message.content.findIndex((item: unknown) => record(item) && item.type === "toolCall" && item.id === call.id && item.name === `zgw_agent_${call.operation}`);
			if (ordinal >= 0) logical = JSON.stringify([capture.identity.durableSessionId, entry.id, ordinal]);
		}
		if (!logical) return fail("native_invocation_missing");
		const identity = parseManagedCallIdentity({ ...capture.identity, toolCallId: call.id, logicalCallId: logical });
		const operation = call.operation === "files" ? `files.${call.params.operation}` : call.operation;
		if (operation === "files.stage" && call.params.path !== undefined) return fail("collaboration_files_not_ready");
		const body = new TextEncoder().encode(JSON.stringify({ operation, sourceSessionPath: identity.sessionPath, toolCallId: call.id,
			payload: call.params, context: { requestId: capture.requestId, rootId: capture.rootId, binding: capture.binding } }));
		const request = { method: "POST", route: "/internal/agent-collaboration", operation, body };
		const proof = buildManagedCallProof({ native: ctx, nativeInstance: ctx.sessionManager, identity, secret: capture.secret,
			currentIdentity: () => { capture.assertCurrent(); return identity; } }, { ...request, nonce: randomBytes(32).toString("hex") });
		if (call.operation === "result") this.frozen = { operationKey, payloadSha: collaborationDigest(call.params),
			paths: Array.isArray(call.params.outputs) ? call.params.outputs.filter(text) : [] };
		const abort = () => { if (this.bound?.binding === capture.binding) this.revoke(); };
		call.signal?.addEventListener("abort", abort, { once: true });
		try {
			const result = await this.send({ ...request, proof, ...(call.signal ? { signal: call.signal } : {}) });
			capture.assertCurrent();
			return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
		} finally { call.signal?.removeEventListener("abort", abort); }
	}
}
