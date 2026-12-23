import { createHash, randomBytes } from "node:crypto";
import { hostAllowed, originHosts } from "../gateway-hosts.ts";
import { ManagedCallError, verifyManagedCall, type VerifiedManagedCall } from "../agent/managed-call.ts";
import { maintenanceAuth } from "../maintenance.ts";
import type { DeviceRecord, Store } from "../store.ts";
import { AttachmentApiError, deviceRevision, type AttachmentService } from "./service.ts";
import { AttachmentStoreError } from "./types.ts";

const COOKIE = "zigmini_host_files";
const CUSTOM = "x-zigmini-host-files";
const MANAGED_HEADER = "x-zigmini-managed-call";
const READ_ROUTE = "/internal/attachment-read";
const DOCUMENT_ROUTE = "/internal/attachment-document";
const MAX_BODY = 16 * 1024;
type Kind = "bootstrap" | "mutation" | "status" | "download";
export interface RequestContext { readonly trusted: boolean; readonly device: DeviceRecord | null }
interface Deps { readonly store: Store; readonly service: AttachmentService; readonly webOrigins: readonly string[]; readonly omoToken: string }
const refuse = (error: string, status: number, detail?: Record<string, unknown>) => Response.json({ error, ...detail }, { status });
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

function cookieValue(headers: Headers): string | null {
	for (const part of (headers.get("cookie") ?? "").split(";")) {
		const [name, value] = part.trim().split("=");
		if (name === COOKIE && value) return value;
	}
	return null;
}
function contentDisposition(name: string): string {
	const ascii = name.replace(/[^\x20-\x7e]|["\\;]/g, "_");
	return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/**
 * Snapshot fields for a client that declared the feature; absent means the client shows the unsupported state. sendModes
 * (work 013ff0d3) says this gateway reads `input.text` `mode` (Ultra send, Swarm send); it needs no host files. textReceipts
 * (bug 717) says it answers a numbered `input.text` and stores it once, so a client may send it again; an older one would store it twice.
 */
export function snapshotCapabilities(hello: { readonly capabilities?: { readonly hostFileAttachments?: unknown; readonly sendModes?: unknown; readonly textReceipts?: unknown } },
	available: boolean): { capabilities?: { hostFileAttachments?: 1; sendModes?: 1; textReceipts?: 1 } } {
	const capabilities = {
		...(hello.capabilities?.hostFileAttachments === 1 && available ? { hostFileAttachments: 1 as const } : {}),
		...(hello.capabilities?.sendModes === 1 ? { sendModes: 1 as const } : {}),
		...(hello.capabilities?.textReceipts === 1 ? { textReceipts: 1 as const } : {}),
	};
	return Object.keys(capabilities).length ? { capabilities } : {};
}

export class AttachmentApi {
	private readonly hosts: ReadonlySet<string>;
	constructor(private readonly d: Deps) { this.hosts = originHosts(d.webOrigins); }

	private originAllowed(headers: Headers, kind: Kind): boolean {
		const origin = headers.get("origin");
		if (origin !== null) return this.d.webOrigins.includes(origin);
		if (kind === "bootstrap" || kind === "mutation") return false;
		const referer = headers.get("referer");
		return referer !== null && URL.canParse(referer) && this.d.webOrigins.includes(new URL(referer).origin);
	}
	private registered(cookie: string | null): boolean { return cookie !== null && this.d.store.attachments.selectorKnown(sha(cookie)); }
	private mint(): { cookie: string; header: string } {
		const cookie = randomBytes(32).toString("hex");
		this.d.store.attachments.registerSelector(sha(cookie));
		return { cookie, header: `${COOKIE}=${cookie}; Path=/; HttpOnly; SameSite=Strict` };
	}
	/** Web sockets learn the selector at upgrade; a fresh context gets its cookie on the same response. */
	webSocketPrincipal(headers: Headers): { readonly principal: string | null; readonly setCookie?: string } {
		if (!this.d.webOrigins.includes(headers.get("origin") ?? "") || !hostAllowed(headers.get("host"), this.hosts)) return { principal: null };
		const present = cookieValue(headers);
		if (this.registered(present) && present) return { principal: `web:${sha(present)}` };
		const minted = this.mint();
		return { principal: `web:${sha(minted.cookie)}`, setCookie: minted.header };
	}
	devicePrincipal(device: DeviceRecord): string { return `device:${device.id}:${deviceRevision(device)}`; }

	private authorize(req: Request, ctx: RequestContext, kind: Kind): { principal: string; setCookie?: string } | Response {
		if (ctx.device) {
			if (ctx.trusted) return refuse("forbidden", 403);
			if (ctx.device.status !== "approved") return refuse("device_not_approved", 401);
			return { principal: this.devicePrincipal(ctx.device) };
		}
		if (!ctx.trusted) return refuse("unauthorized", 401);
		if (!hostAllowed(req.headers.get("host"), this.hosts)) return refuse("forbidden_host", 403);
		if (!this.originAllowed(req.headers, kind)) return refuse("forbidden_origin", 403);
		if (kind !== "download" && req.headers.get(CUSTOM) !== "1") return refuse("custom_header_required", 403);
		const present = cookieValue(req.headers);
		if (this.registered(present) && present) return { principal: `web:${sha(present)}` };
		if (kind !== "bootstrap") return refuse("selector_cookie_required", 403);
		const minted = this.mint();
		return { principal: `web:${sha(minted.cookie)}`, setCookie: minted.header };
	}
	private async json(req: Request): Promise<unknown> {
		if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) throw new AttachmentApiError("invalid_input", 413);
		const text = await req.text();
		if (Buffer.byteLength(text) > MAX_BODY) throw new AttachmentApiError("invalid_input", 413);
		try { return JSON.parse(text); }
		catch { throw new AttachmentApiError("invalid_input", 400); }
	}
	private static failure(error: unknown): Response {
		if (error instanceof AttachmentApiError) return refuse(error.code, error.status, error.detail);
		if (error instanceof AttachmentStoreError) return refuse(error.code, error.status);
		if (error instanceof ManagedCallError) return refuse(error.code, 403);
		if (error instanceof Error && "code" in error && typeof error.code === "string") {
			const status = error.code === "host_access_denied" ? 403 : error.code === "processing_limit" ? 413 : error.code === "native_reader_unavailable" ? 503 :
				/^(invalid_|picker_|operation_conflict|file_changed|entry_disabled|seal_conflict)/.test(error.code) ? 409 : 500;
			return refuse(error.code.toLowerCase(), status);
		}
		throw error;
	}
	/** Returns null for paths outside this feature; the caller has already applied the listener gate. */
	async handle(req: Request, url: URL, ctx: RequestContext): Promise<Response | null> {
		const path = url.pathname;
		if (path !== "/api/host-file-pickers" && !path.startsWith("/api/host-file-pickers/") && !path.startsWith("/api/attachments/")) return null;
		try {
			const picker = /^\/api\/host-file-pickers(?:\/([^/]+)\/(list|select))?$/.exec(path);
			if (picker) {
				if (req.method !== "POST") return refuse("method_not_allowed", 405);
				const auth = this.authorize(req, ctx, picker[1] ? "mutation" : "bootstrap");
				if (auth instanceof Response) return auth;
				const body = await this.json(req);
				const { service } = this.d, id = picker[1] ?? "";
				const response = !picker[1] ? Response.json(await service.openPicker(auth.principal, body))
					: picker[2] === "list" ? Response.json(await service.listPicker(auth.principal, id, body))
					: Response.json(service.select(auth.principal, id, body), { status: 202 });
				if (auth.setCookie) response.headers.set("set-cookie", auth.setCookie);
				return response;
			}
			const attachment = /^\/api\/attachments\/([^/]+)(?:\/(prepare|discard|revoke|download|cleanup))?$/.exec(path);
			if (!attachment) return refuse("not_found", 404);
			const id = attachment[1] ?? "", action = attachment[2];
			if (action === "download" || !action) {
				if (req.method !== "GET") return refuse("method_not_allowed", 405);
				const auth = this.authorize(req, ctx, action ? "download" : "status");
				if (auth instanceof Response) return auth;
				if (!action) return Response.json(this.d.service.status(auth.principal, id));
				const file = this.d.service.download(auth.principal, id);
				return new Response(Uint8Array.from(file.bytes), { headers: { "content-type": "application/octet-stream", "content-disposition": contentDisposition(file.name),
					"x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "cache-control": "no-store" } });
			}
			if (req.method !== "POST") return refuse("method_not_allowed", 405);
			const auth = this.authorize(req, ctx, "mutation");
			if (auth instanceof Response) return auth;
			const body = await this.json(req), { service } = this.d;
			if (action === "prepare") return Response.json(service.prepare(auth.principal, id, body), { status: 202 });
			if (action === "cleanup") return Response.json(await service.cleanup(auth.principal, id, body));
			return Response.json(action === "discard" ? service.discard(auth.principal, id, body) : service.revoke(auth.principal, id, body));
		} catch (error) { return AttachmentApi.failure(error); }
	}
	/** Listener and bearer come first, then the signed session identity. Neither alone yields content. */
	internalRead(req: Request, trusted: boolean): Promise<Response> {
		return this.managed(req, trusted, READ_ROUTE, "attachment.read", (call, params) => this.d.service.managedRead(call, params, req.signal));
	}
	internalDocument(req: Request, trusted: boolean): Promise<Response> {
		return this.managed(req, trusted, DOCUMENT_ROUTE, "attachment.document", (call, params) => this.d.service.managedDocument(call, params, req.signal));
	}
	private async managed(req: Request, trusted: boolean, route: string, operation: string, run: (call: VerifiedManagedCall, params: unknown) => Promise<Record<string, unknown>>): Promise<Response> {
		const denied = maintenanceAuth(req, trusted, this.d.omoToken);
		if (denied) return denied;
		if (req.method !== "POST") return refuse("method_not_allowed", 405);
		try {
			const body = new Uint8Array(await req.arrayBuffer());
			if (body.byteLength > MAX_BODY) return refuse("invalid_read_input", 413);
			let proof: unknown;
			try { proof = JSON.parse(Buffer.from(req.headers.get(MANAGED_HEADER) ?? "", "base64").toString("utf8")); }
			catch { throw new ManagedCallError("invalid_proof"); }
			const call = verifyManagedCall({ method: "POST", route, operation, body, proof }, this.d.service.bindings.resolver);
			let params: unknown;
			try { params = JSON.parse(new TextDecoder().decode(body)); }
			catch { return refuse("invalid_read_input", 400); }
			return Response.json(await run(call, params));
		} catch (error) { return AttachmentApi.failure(error); }
	}
}
