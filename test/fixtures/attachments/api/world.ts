import { strict as assert } from "node:assert";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildManagedCallProof } from "../../../../host/omo-bridge/managed-call.ts";
import { createSecretKey } from "node:crypto";
import { removeOwnedTemp } from "../../owned-temp.ts";

export const ORIGIN = "http://127.0.0.1:8700";
export const HOST = "127.0.0.1:8700";
export const DRAFT = "11111111-1111-4111-8111-111111111111";
export const sha = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Modules {
	readonly Store: any; readonly AttachmentService: any; readonly AttachmentApi: any; readonly ManagedBindings: any; readonly Hub: any; readonly DialogGate: any;
}
export const load = async (src: string): Promise<Modules> => ({
	...await import(join(src, "store.ts")), ...await import(join(src, "attachments/service.ts")),
	...await import(join(src, "attachments/api.ts")), ...await import(join(src, "hub.ts")), ...await import(join(src, "approvals.ts")), ...await import(join(src, "attachments/managed-binding.ts")),
});

export function trash(root: string): void {
	const exact = realpathSync(root);
	assert(exact.startsWith(`${realpathSync(tmpdir())}/attachment-api-`));
	removeOwnedTemp(exact);
}

/** Real files, Store, preparation and HTTP routes. Only the Darwin openat helper is replaced by plain reads. */
function fileSelector(root: string) {
	const pickers = new Map<string, { principal: string; scope: any; tokens: Map<string, string> }>();
	const host = join(root, "host");
	mkdirSync(host);
	return {
		host,
		port: {
			async open(scope: any) {
				const pickerId = crypto.randomUUID(), current = crypto.randomUUID();
				pickers.set(pickerId, { principal: scope.ownerPrincipal, scope, tokens: new Map() });
				return { pickerId, rootEntries: [{ entryToken: current, kind: "directory", name: "Home", relativeDisplay: "Home", selectable: true }],
					currentDirectoryToken: current, revision: 1 };
			},
			scopeOf(principal: string, id: string) {
				const picker = pickers.get(id);
				if (!picker || picker.principal !== principal) throw Object.assign(new Error("picker_scope_mismatch"), { code: "picker_scope_mismatch" });
				return picker.scope;
			},
			async list(_scope: any, id: string, _input: unknown) {
				const picker = pickers.get(id);
				assert(picker);
				const names = new Bun.Glob("*").scanSync({ cwd: host });
				const entries = [...names].sort().map(name => {
					const entryToken = crypto.randomUUID();
					picker.tokens.set(entryToken, name);
					return { entryToken, kind: "file", name, relativeDisplay: name, selectable: true };
				});
				return { entries };
			},
			resolve(_scope: any, id: string, token: string) {
				const name = pickers.get(id)?.tokens.get(token);
				if (!name) throw Object.assign(new Error("invalid_token"), { code: "invalid_token" });
				const bytes = readFileSync(join(host, name));
				return { root: "home", segments: [name], name, format: name.split(".").pop(),
					identity: { device: "1", inode: name, size: bytes.length, mtimeNs: "1", ctimeNs: "1", nlink: 1 } };
			},
			async seal(id: string, source: any, _signal: AbortSignal, beforePublish: () => void) {
				const bytes = readFileSync(join(host, source.name));
				const base = join(root, "attachments", id);
				mkdirSync(base, { recursive: true, mode: 0o700 });
				beforePublish();
				writeFileSync(join(base, "original"), bytes, { mode: 0o600 });
				return { bytes: bytes.length, sha256: sha(bytes) };
			},
		},
	};
}

/** Todo 22: `store` and `root` put the service on another world's Store and folder (that world closes them; close() is then not called). */
export function world(m: Modules, options: { helper?: unknown; store?: any; root?: string } = {}) {
	const root = options.root ?? mkdtempSync(join(tmpdir(), "attachment-api-"));
	const store = options.store ?? new m.Store(join(root, "data"));
	if (!options.store) store.createConversation("main", "fixture");
	const selector = fileSelector(root);
	const events: { principal: string; event: any }[] = [];
	const bindings = new m.ManagedBindings(store);
	const held = new Set<string>();
	const barrier: { before?: () => void | Promise<void> } = {};
	const routes: { textOnly: boolean | Error; mode?: "native-document" | "pages" | "ocr" } = { textOnly: false };
	const service = new m.AttachmentService({
		store, runtimeHome: root, selector: selector.port, helper: options.helper ?? null, bindings,
		emit: (principal: string, event: unknown) => events.push({ principal, event }),
		agentExists: () => true,
		guard: { check: (texts: readonly string[]) => texts.some(text => [...held].some(word => text.includes(word))) ? [{ value: "held" }] : null },
		beforeRelease: () => barrier.before?.(),
		documentRoute: async () => { if (routes.textOnly instanceof Error) throw routes.textOnly; return routes.mode ?? (routes.textOnly ? "ocr" : "pages"); },
	});
	const api = new m.AttachmentApi({ store, service, webOrigins: [ORIGIN], omoToken: "bridge-token" });
	type Options = { method?: string; body?: unknown; cookie?: string | null; origin?: string | null; referer?: string; custom?: boolean; host?: string };
	const jar: { cookie: string | null } = { cookie: null };
	async function web(path: string, o: Options = {}): Promise<Response> {
		const headers = new Headers({ host: o.host ?? HOST });
		if (o.origin !== null) headers.set("origin", o.origin ?? ORIGIN);
		if (o.referer) headers.set("referer", o.referer);
		if (o.custom !== false) headers.set("x-zigmini-host-files", "1");
		const cookie = o.cookie === undefined ? jar.cookie : o.cookie;
		if (cookie) headers.set("cookie", cookie);
		const request = new Request(`${ORIGIN}${path}`, { method: o.method ?? "POST", headers,
			...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }) });
		const response = await api.handle(request, new URL(request.url), { trusted: true, device: null });
		assert(response, `unrouted ${path}`);
		const set = response.headers.get("set-cookie");
		if (set) jar.cookie = set.split(";")[0] ?? null;
		return response;
	}
	async function select(name: string, body: string | Uint8Array = "hello", draftId = DRAFT, convId = "main") {
		writeFileSync(join(selector.host, name), body);
		const opened = await web("/api/host-file-pickers", { body: { convId, draftId } });
		assert.equal(opened.status, 200, await opened.clone().text());
		const picker: any = await opened.json();
		const listed: any = await (await web(`/api/host-file-pickers/${picker.pickerId}/list`, { body: { directoryToken: picker.currentDirectoryToken } })).json();
		const entry = listed.entries.find((row: any) => row.name === name);
		const operationId = crypto.randomUUID();
		const selected = await web(`/api/host-file-pickers/${picker.pickerId}/select`, { body: { entryToken: entry.entryToken, operationId } });
		assert.equal(selected.status, 202, await selected.clone().text());
		const receipt: any = await selected.json();
		await service.whenSettled(receipt.attachmentId);
		return { attachmentId: receipt.attachmentId as string, picker, entry, operationId };
	}
	const principal = () => {
		assert(jar.cookie);
		return `web:${sha(jar.cookie.split("=")[1] ?? "")}`;
	};
	const live = { current: true };
	function bind(role: "main" | "agent" = "main", convId = "main", agentId: string | null = null, options: { consumed?: boolean; lifecycleEpoch?: number } = {}) {
		const session = { role, agentId, convId, convEpoch: 1, lifecycleEpoch: options.lifecycleEpoch ?? 1, sessionPath: "/session", durableSessionId: "durable" };
		const issued = bindings.bind(session, () => live.current);
		// Same journal shape as a real owner input: every main.input names its origin (292 checks it exhaustively).
		const event = store.appendEvent(convId, "main.input", { origin: "user", input_ref: { message_seq: 0 }, input_id: crypto.randomUUID() });
		const inputId = event.data.input_id as string;
		if (options.consumed !== false) store.consumeMainInput(event);
		bindings.setInput(convId, issued.identity.sessionIncarnation, inputId, event.seq);
		return { ...issued, inputId, native: { getSessionId: () => "durable", getSessionFile: () => "/session" } };
	}
	type Bound = ReturnType<typeof bind>;
	function proofHeader(b: Bound, body: Uint8Array, identityPatch: Record<string, unknown> = {}, secret = b.secret, nonce = randomBytes(32).toString("hex"), route = "/internal/attachment-read", operation = "attachment.read") {
		const toolCallId = `call-${crypto.randomUUID()}`;
		const identity = { ...b.identity, inputId: b.inputId, toolCallId, logicalCallId: `attachment-read:${toolCallId}`, ...identityPatch };
		const native = { sessionManager: b.native };
		const proof = buildManagedCallProof({ native, nativeInstance: b.native, identity, secret: createSecretKey(Buffer.from(secret, "hex")),
			currentIdentity: () => identity }, { method: "POST", route, operation, body, nonce });
		return { proof: Buffer.from(JSON.stringify(proof)).toString("base64"), nonce };
	}
	async function read(b: Bound, args: unknown, options: { identity?: Record<string, unknown>; secret?: string; bearer?: string; origin?: string; nonce?: string; trusted?: boolean; signal?: AbortSignal } = {}) {
		const body = new TextEncoder().encode(JSON.stringify(args));
		const { proof, nonce } = proofHeader(b, body, options.identity, options.secret, options.nonce);
		const headers: Record<string, string> = { authorization: `Bearer ${options.bearer ?? "bridge-token"}`, "x-zigmini-managed-call": proof };
		if (options.origin) headers.origin = options.origin;
		const response = await api.internalRead(new Request(`${ORIGIN}/internal/attachment-read`, { method: "POST", headers, body, ...(options.signal ? { signal: options.signal } : {}) }), options.trusted ?? true);
		return { response, nonce };
	}
	async function document(b: Bound, args: unknown, identity: Record<string, unknown> = {}) {
		const body = new TextEncoder().encode(JSON.stringify(args));
		const toolCallId = `document-${crypto.randomUUID()}`;
		const { proof } = proofHeader(b, body, { toolCallId, logicalCallId: `attachment-document:${toolCallId}`, ...identity }, b.secret, undefined, "/internal/attachment-document", "attachment.document");
		return api.internalDocument(new Request(`${ORIGIN}/internal/attachment-document`, { method: "POST", headers: { authorization: ["Bearer", "bridge-token"].join(" "), "x-zigmini-managed-call": proof }, body }), true);
	}
	function send(input: Record<string, unknown>, who = principal()) {
		return service.send({ convId: "main", principal: who, text: "send", images: [], references: [], src: { channel: "web" }, trust: "owner", submissionId: crypto.randomUUID(), ...input });
	}
	function tamper(id: string, text: string) {
		const file = join(root, "attachments", id, "derived", `${store.attachments.preparationOf(id).preparationRevision}.json`);
		const derived = JSON.parse(readFileSync(file, "utf8"));
		writeFileSync(file, JSON.stringify({ ...derived, prepared: { ...derived.prepared, text } }), { mode: 0o600 });
	}
	function tamperLateOcr(id: string, text: string) {
		const file = join(root, "attachments", id, "derived", `${store.attachments.preparationOf(id).preparationRevision}.ocr.json`);
		const derived = JSON.parse(readFileSync(file, "utf8"));
		writeFileSync(file, JSON.stringify({ ...derived, prepared: { ...derived.prepared, text, representationSha256: sha(text) } }), { mode: 0o600 });
	}
	const close = () => { store.close?.(); chmodSync(root, 0o700); trash(root); };
	return { document, modules: m, routes, tamperLateOcr, tamper, root, store, service, api, bindings, selector, events, held, barrier, jar, live, web, select, principal, bind, read, send, close };
}
