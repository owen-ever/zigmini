import { strict as assert } from "node:assert";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { installAttachmentRead } from "../../host/omo-bridge/attachment-read.ts";
import { DRAFT, ORIGIN, sha, world, type Modules } from "../fixtures/attachments/api/world.ts";

type W = ReturnType<typeof world>;
const code = async (response: Response, status: number, expected: string) => {
	const body = await response.clone().text();
	assert.equal(response.status, status, body);
	assert.equal((JSON.parse(body) as { error: string }).error, expected);
};
const scenario = (name: string, run: (w: W) => Promise<void>) => ({ name, run: async (m: Modules) => {
	const w = world(m);
	try { await run(w); } finally { w.close(); }
} });
const bootstrap = (w: W) => w.web("/api/host-file-pickers", { body: { convId: "main", draftId: DRAFT } });

export const GUARDS = [
	scenario("Q01 fresh browser context bootstraps the selector cookie on the first POST", async w => {
		// Given: no cookie. When: the picker opens. Then: the cookie is minted HttpOnly and SameSite=Strict.
		w.jar.cookie = null;
		const response = await bootstrap(w);
		assert.equal(response.status, 200);
		const cookie = response.headers.get("set-cookie") ?? "";
		assert.match(cookie, /HttpOnly/);
		assert.match(cookie, /SameSite=Strict/);
		assert.deepEqual(Object.keys(await response.json() as object).sort(), ["currentDirectoryToken", "pickerId", "revision", "rootEntries"]);
	}),
	scenario("bootstrap refuses foreign host, foreign origin, null origin and a missing custom header", async w => {
		const body = { convId: "main", draftId: DRAFT };
		await code(await w.web("/api/host-file-pickers", { body, host: "evil.example" }), 403, "forbidden_host");
		await code(await w.web("/api/host-file-pickers", { body, origin: "http://evil.example" }), 403, "forbidden_origin");
		await code(await w.web("/api/host-file-pickers", { body, origin: "null" }), 403, "forbidden_origin");
		await code(await w.web("/api/host-file-pickers", { body, origin: null }), 403, "forbidden_origin");
		await code(await w.web("/api/host-file-pickers", { body, custom: false }), 403, "custom_header_required");
		assert.equal(w.jar.cookie, null);
	}),
	scenario("mutations after bootstrap require the selector cookie and an unregistered cookie is refused", async w => {
		const { attachmentId } = await w.select("a.txt");
		const status = await w.web(`/api/attachments/${attachmentId}`, { method: "GET" });
		assert.equal(status.status, 200);
		await code(await w.web(`/api/attachments/${attachmentId}`, { method: "GET", cookie: null }), 403, "selector_cookie_required");
		await code(await w.web(`/api/attachments/${attachmentId}`, { method: "GET", cookie: ["zigmini_host_files", "forged"].join("=") }), 403, "selector_cookie_required");
	}),
	scenario("GET status accepts same-origin Referer with no Origin and refuses absent both", async w => {
		const { attachmentId } = await w.select("a.txt");
		const path = `/api/attachments/${attachmentId}`;
		assert.equal((await w.web(path, { method: "GET", origin: null, referer: `${ORIGIN}/chat` })).status, 200);
		await code(await w.web(path, { method: "GET", origin: null }), 403, "forbidden_origin");
		await code(await w.web(path, { method: "GET", origin: null, referer: "http://evil.example/x" }), 403, "forbidden_origin");
		await code(await w.web(path, { method: "GET", origin: null, referer: `${ORIGIN}/chat`, custom: false }), 403, "custom_header_required");
	}),
	scenario("a present foreign or null Origin is never rescued by a same-origin Referer", async w => {
		const { attachmentId } = await w.select("a.txt");
		const path = `/api/attachments/${attachmentId}`;
		for (const origin of ["http://evil.example", "null"]) {
			await code(await w.web(path, { method: "GET", origin, referer: `${ORIGIN}/chat` }), 403, "forbidden_origin");
			await code(await w.web(`${path}/download`, { method: "GET", origin, referer: `${ORIGIN}/chat`, custom: false }), 403, "forbidden_origin");
		}
	}),
	scenario("download navigation needs no custom header and sends the exact inert original", async w => {
		const body = "<script>alert(1)</script>";
		const { attachmentId } = await w.select("한 글\".html", body);
		const response = await w.web(`/api/attachments/${attachmentId}/download`, { method: "GET", origin: null, referer: `${ORIGIN}/`, custom: false });
		assert.equal(response.status, 200);
		assert.equal(await response.text(), body);
		assert.equal(response.headers.get("x-content-type-options"), "nosniff");
		assert.equal(response.headers.get("content-security-policy"), "default-src 'none'; sandbox");
		assert.equal(response.headers.get("cache-control"), "no-store");
		const disposition = response.headers.get("content-disposition") ?? "";
		assert.match(disposition, /^attachment; filename="[\x20-\x7e]*"; filename\*=UTF-8''/);
		assert.ok(!disposition.slice(0, disposition.indexOf(";", 12)).includes("한"));
	}),
	scenario("status and download reveal nothing to another principal or device", async w => {
		const { attachmentId } = await w.select("a.txt");
		w.jar.cookie = null;
		await bootstrap(w);
		await code(await w.web(`/api/attachments/${attachmentId}`, { method: "GET" }), 404, "attachment_not_found");
		await code(await w.web(`/api/attachments/${attachmentId}/download`, { method: "GET" }), 404, "attachment_not_found");
	}),
	scenario("Q02 an approved device selects by device and enrollment revision while a replaced credential is denied", async w => {
		const device = { id: "a".repeat(16), secretHash: "h1", createdAt: "2026-11-01", status: "approved" };
		const request = new Request(`${ORIGIN}/api/host-file-pickers`, { method: "POST", body: JSON.stringify({ convId: "main", draftId: DRAFT }) });
		const opened = await w.api.handle(request, new URL(request.url), { trusted: false, device });
		assert.equal(opened.status, 200);
		const picker = await opened.json() as { pickerId: string };
		const replaced = { ...device, secretHash: "h2" };
		const after = new Request(`${ORIGIN}/api/host-file-pickers/${picker.pickerId}/list`, { method: "POST", body: JSON.stringify({ directoryToken: "x" }) });
		await code(await w.api.handle(after, new URL(after.url), { trusted: false, device: replaced }), 409, "picker_scope_mismatch");
		const denied = new Request(`${ORIGIN}/api/host-file-pickers`, { method: "POST", body: "{}" });
		await code(await w.api.handle(denied, new URL(denied.url), { trusted: false, device: { ...device, status: "denied" } }), 401, "device_not_approved");
		await code(await w.api.handle(denied, new URL(denied.url), { trusted: false, device: null }), 401, "unauthorized");
	}),
	scenario("Q07 the same operation returns the original receipt and never rereads a changed source", async w => {
		const { attachmentId, picker, entry, operationId } = await w.select("a.txt", "first");
		const again = await w.web(`/api/host-file-pickers/${picker.pickerId}/select`, { body: { entryToken: entry.entryToken, operationId } });
		assert.equal(again.status, 202);
		assert.equal((await again.json() as { attachmentId: string }).attachmentId, attachmentId);
		writeFileSync(join(w.selector.host, "b.txt"), "other");
		const listed = await (await w.web(`/api/host-file-pickers/${picker.pickerId}/list`, { body: { directoryToken: picker.currentDirectoryToken } })).json() as { entries: { name: string; entryToken: string }[] };
		const other = listed.entries.find(row => row.name === "b.txt");
		assert(other);
		await code(await w.web(`/api/host-file-pickers/${picker.pickerId}/select`, { body: { entryToken: other.entryToken, operationId } }), 409, "operation_conflict");
	}),
	scenario("attachment.updated goes to the owning principal with the draft and no host name", async w => {
		const { attachmentId } = await w.select("secret-name.txt");
		assert.ok(w.events.length > 0);
		for (const { principal, event } of w.events) {
			assert.equal(principal, w.principal());
			assert.equal(event.type, "attachment.updated");
			assert.equal(event.data.draftId, DRAFT);
			assert.equal(event.data.attachmentId, attachmentId);
			assert.ok(!JSON.stringify(event).includes("secret-name"));
		}
	}),
	scenario("discard needs the expected revision and is refused after binding", async w => {
		const { attachmentId } = await w.select("a.txt");
		const status = await (await w.web(`/api/attachments/${attachmentId}`, { method: "GET" })).json() as { revision: number };
		await code(await w.web(`/api/attachments/${attachmentId}/discard`, { body: { expectedRevision: status.revision + 9 } }), 409, "attachment_cas_conflict");
		await w.send({ attachments: [attachmentId] });
		const bound = await (await w.web(`/api/attachments/${attachmentId}`, { method: "GET" })).json() as { revision: number };
		await code(await w.web(`/api/attachments/${attachmentId}/discard`, { body: { expectedRevision: bound.revision } }), 409, "attachment_already_bound");
	}),
	scenario("prepare is owner only and returns the same receipt for the same operation", async w => {
		const { attachmentId } = await w.select("a.txt", Buffer.from([0xb0, 0xa1]));
		const status = await (await w.web(`/api/attachments/${attachmentId}`, { method: "GET" })).json() as { revision: number; preparation: { state: string } };
		assert.equal(status.preparation.state, "encoding_required");
		const operationId = crypto.randomUUID();
		const body = { expectedRevision: status.revision, operationId, encoding: "utf-16le" };
		const first = await w.web(`/api/attachments/${attachmentId}/prepare`, { body });
		assert.equal(first.status, 202);
		const receipt = await first.json();
		await w.service.whenSettled(attachmentId);
		assert.deepEqual(await (await w.web(`/api/attachments/${attachmentId}/prepare`, { body })).json(), receipt);
		await code(await w.web(`/api/attachments/${attachmentId}/prepare`, { body: { ...body, encoding: "utf-8" } }), 409, "operation_conflict");
	}),
	scenario("Q10 a read linearized before revoke delivers and a later read is refused with 410", async w => {
		const { attachmentId } = await w.select("a.txt", "SENTINEL");
		const accepted = await w.send({ attachments: [attachmentId] });
		const b = w.bind();
		const first = await w.read(b, { attachmentId, view: "text" });
		assert.equal(first.response.status, 200);
		const grant = accepted.attachments[0];
		const revoked = await w.web(`/api/attachments/${attachmentId}/revoke`, { body: { grantId: grant.grantId, expectedRevision: 1 } });
		assert.equal(revoked.status, 200, await revoked.clone().text());
		await code((await w.read(b, { attachmentId, view: "text" })).response, 410, "attachment_revoked");
	}),
	scenario("Q10 late read-release loses to a revoke that commits first and publishes nothing", async w => {
		const { attachmentId } = await w.select("a.txt", "SENTINEL");
		const accepted = await w.send({ attachments: [attachmentId] });
		const b = w.bind();
		w.barrier.before = async () => {
			w.barrier.before = undefined;
			const revoked = await w.web(`/api/attachments/${attachmentId}/revoke`, { body: { grantId: accepted.attachments[0].grantId, expectedRevision: 1 } });
			assert.equal(revoked.status, 200);
		};
		const { response } = await w.read(b, { attachmentId, view: "text" });
		await code(response, 410, "attachment_revoked");
		assert.ok(!(await response.clone().text()).includes("SENTINEL"));
	}),
	scenario("a newer activation discards a stale in-flight read", async w => {
		const { attachmentId } = await w.select("a.txt", "SENTINEL");
		await w.send({ attachments: [attachmentId] });
		const b = w.bind();
		w.barrier.before = () => {
			w.barrier.before = undefined;
			const event = w.store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: 0 }, input_id: "newer" });
			w.store.consumeMainInput(event);
			w.bindings.setInput("main", b.identity.sessionIncarnation, "newer", event.seq);
		};
		await code((await w.read(b, { attachmentId, view: "text" })).response, 409, "stale_activation");
	}),
	scenario("forged identity, wrong secret, reused nonce, shared bearer alone and Origin are refused", async w => {
		const { attachmentId } = await w.select("a.txt", "SENTINEL");
		await w.send({ attachments: [attachmentId] });
		const b = w.bind();
		const args = { attachmentId, view: "text" };
		await code((await w.read(b, args, { identity: { convId: "other" } })).response, 403, "binding_mismatch");
		await code((await w.read(b, args, { identity: { sessionIncarnation: "x" } })).response, 403, "binding_mismatch");
		await code((await w.read(b, args, { identity: { inputId: "x" } })).response, 403, "binding_mismatch");
		await code((await w.read(b, args, { secret: "ab".repeat(32) })).response, 403, "invalid_mac");
		await code((await w.read(b, args, { bearer: "wrong" })).response, 401, "unauthorized");
		await code((await w.read(b, args, { origin: ORIGIN })).response, 403, "forbidden_origin");
		await code((await w.read(b, args, { trusted: false })).response, 404, "not_found");
		const first = await w.read(b, args);
		assert.equal(first.response.status, 200);
		await code((await w.read(b, args, { nonce: first.nonce })).response, 403, "nonce_reused");
		const bare = await w.api.internalRead(new Request(`${ORIGIN}/internal/attachment-read`, { method: "POST", headers: { authorization: ["Bearer", "bridge-token"].join(" ") }, body: "{}" }), true);
		await code(bare, 403, "invalid_proof");
	}),
	scenario("an input that was not consumed cannot authorize a read", async w => {
		const { attachmentId } = await w.select("a.txt", "SENTINEL");
		await w.send({ attachments: [attachmentId] });
		const b = w.bind("main", "main", null, { consumed: false });
		await code((await w.read(b, { attachmentId, view: "text" })).response, 403, "binding_mismatch");
	}),
	scenario("a binding from another recipient epoch cannot read", async w => {
		const { attachmentId } = await w.select("a.txt", "SENTINEL");
		await w.send({ attachments: [attachmentId] });
		const b = w.bind("main", "main", null, { lifecycleEpoch: 2 });
		await code((await w.read(b, { attachmentId, view: "text" })).response, 409, "attachment_scope_mismatch");
	}),
	scenario("an agent session cannot use the main conversation grant", async w => {
		const { attachmentId } = await w.select("a.txt", "SENTINEL");
		await w.send({ attachments: [attachmentId] });
		const b = w.bind("agent", "main", "zed");
		await code((await w.read(b, { attachmentId, view: "text" })).response, 410, "attachment_revoked");
	}),
	scenario("a real WebSocket upgrade from the web origin mints the selector cookie and a foreign origin gets none", async w => {
		const seen: (string | null)[] = [];
		const server = Bun.serve<null>({ hostname: "127.0.0.1", port: 0, fetch(req, srv) {
			const selector = w.api.webSocketPrincipal(new Headers({ ...Object.fromEntries(req.headers), host: "127.0.0.1:8700" }));
			seen.push(selector.principal);
			return srv.upgrade(req, { data: null, ...(selector.setCookie ? { headers: { "set-cookie": selector.setCookie } } : {}) }) ? undefined : new Response("no", { status: 400 });
		}, websocket: { message() {} } });
		try {
			const upgrade = async (origin: string) => {
				const socket = await Bun.connect<{ text: string; done: ReturnType<typeof Promise.withResolvers<string>> }>({ hostname: "127.0.0.1", port: server.port ?? 0, data: { text: "", done: Promise.withResolvers<string>() },
					socket: { data(s, chunk) { s.data.text += chunk.toString(); if (s.data.text.includes("\r\n\r\n")) s.data.done.resolve(s.data.text); }, close(s) { s.data.done.resolve(s.data.text); } } });
				socket.write(`GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: ${origin}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`);
				const text = await socket.data.done.promise;
				socket.end();
				return text;
			};
			assert.match(await upgrade(ORIGIN), /set-cookie: zigmini_host_files=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict/i);
			assert.doesNotMatch(await upgrade("http://evil.example"), /set-cookie/i);
			assert.equal(seen[1], null);
		} finally { await server.stop(true); }
	}),
	scenario("a registered cookie from a foreign origin or host gets no socket identity", async w => {
		const minted = w.api.webSocketPrincipal(new Headers({ origin: ORIGIN, host: "127.0.0.1:8700" }));
		const cookie = (minted.setCookie ?? "").split(";")[0] ?? "";
		assert.ok(minted.principal);
		assert.equal(w.api.webSocketPrincipal(new Headers({ cookie, origin: ORIGIN, host: "127.0.0.1:8700" })).principal, minted.principal);
		assert.equal(w.api.webSocketPrincipal(new Headers({ cookie, origin: "http://evil.example", host: "127.0.0.1:8700" })).principal, null);
		assert.equal(w.api.webSocketPrincipal(new Headers({ cookie, origin: ORIGIN, host: "evil.example" })).principal, null);
	}),
	scenario("the selector registry keeps a bounded number of browser contexts", async w => {
		const first = w.api.webSocketPrincipal(new Headers({ origin: ORIGIN, host: "127.0.0.1:8700" }));
		const cookie = (first.setCookie ?? "").split(";")[0] ?? "";
		for (let n = 0; n < 256; n++) w.api.webSocketPrincipal(new Headers({ origin: ORIGIN, host: "127.0.0.1:8700" }));
		assert.equal(w.store["db"].query("SELECT count(*) n FROM attachment_selectors").get().n, 256);
		assert.notEqual(w.api.webSocketPrincipal(new Headers({ cookie, origin: ORIGIN, host: "127.0.0.1:8700" })).principal, first.principal);
	}),
	scenario("accepted-message dispatch sends document input only for native-document attachments", async w => {
		const { Hub, DialogGate } = w.modules;
		const prompts: Record<string, unknown>[] = [];
		const omo = { protocolInfo: { capabilities: ["document_content_v1"] }, command: async (type: string, params: Record<string, unknown>) => { if (type === "prompt") prompts.push(params); return type === "open_session" ? { sessionId: "rpc", state: { sessionId: "durable", clientInputIdentity: true } } : {}; }, send() {} };
		const meta = (readMode: string) => ({ id: "a", grantId: "g", name: "n.pdf", format: "pdf", bytes: 5, sha256: "s", readMode });
		const dispatched: unknown[] = [];
		const bindings = { bind: () => ({ secret: "", identity: { sessionIncarnation: "i" } }), retire() {}, setInput() {} };
		const documents = { bindings, lifecycleEpoch: () => 1, plan: async () => ({ findings: null, body: "hello" }), commit: () => ({ fresh: true, messageSeq: w.store.appendEvent("main", "message.user", { text: "x" }).seq, attachments: current }),
			dispatchDocuments: (_conv: string, items: unknown[]) => { dispatched.push(items); return { documents: ["inline"], attachments: items }; } };
		let current = [meta("native-document")];
		const hub = new Hub(w.store, new DialogGate(60_000), {}, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko", documents }, () => {});
		hub.attachOmo(omo);
		hub.onOmoStatus("ready");
		const send = () => hub.sendDocuments({ convId: "main", text: "hello", src: { channel: "web" }, trust: "owner", images: [], referenceIds: undefined, attachments: ["a"], submissionId: crypto.randomUUID(), principal: "web:p" });
		await send();
		assert.deepEqual(prompts[0]?.documents, ["inline"]);
		assert.deepEqual(prompts[0]?.attachments, current);
		current = [meta("pages")];
		await send();
		assert.equal(prompts[1]?.documents, undefined);
		assert.equal(dispatched.length, 1);
	}),
	scenario("a host without a registered resolver is not a proven native route", async w => {
		const { Hub, DialogGate } = w.modules;
		const omo = { protocolInfo: { capabilities: ["document_content_v1"] }, command: async (type: string) => type === "open_session" ? { sessionId: "rpc", state: { sessionId: "durable" } } : type === "get_state" ? { model: { provider: "openai", api: "openai-responses", input: ["text", "image"] } } : type === "extension_request" ? { ok: true, documentResolver: false } : {}, send() {} };
		const bindings = { bind: () => ({ secret: "", identity: { sessionIncarnation: "i" } }), retire() {}, setInput() {} };
		const hub = new Hub(w.store, new DialogGate(60_000), {}, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko", documents: { bindings, lifecycleEpoch: () => 1 } }, () => {});
		hub.attachOmo(omo);
		hub.onOmoStatus("ready");
		assert.equal(await hub.documentRoute("main"), "pages");
	}),
	scenario("the capability of the active session model decides the route", async w => {
		const { Hub, DialogGate } = w.modules;
		let model: Record<string, unknown> | undefined = { provider: "p", api: "a", input: ["text"] };
		const omo = { protocolInfo: { capabilities: ["document_content_v1"] }, command: async (type: string) => type === "open_session" ? { sessionId: "rpc", state: { sessionId: "durable" } } : type === "get_state" ? { model } : type === "extension_request" ? { ok: true, documentResolver: true } : {}, send() {} };
		const bindings = { bind: () => ({ secret: "", identity: { sessionIncarnation: "i" } }), retire() {}, setInput() {} };
		const hub = new Hub(w.store, new DialogGate(60_000), {}, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko", documents: { bindings, lifecycleEpoch: () => 1 } }, () => {});
		hub.attachOmo(omo);
		hub.onOmoStatus("ready");
		assert.equal(await hub.documentRoute("main"), "ocr");
		model = { provider: "anthropic-subscription", api: "anthropic-messages", input: ["text", "image"] };
		assert.equal(await hub.documentRoute("main"), "pages");
		model = { provider: "openai", api: "openai-responses", input: ["text", "image"] };
		assert.equal(await hub.documentRoute("main"), "native-document");
		model = { provider: "anthropic", api: "anthropic-messages", input: ["text", "image"] };
		assert.equal(await hub.documentRoute("main"), "native-document");
		model = { provider: "openai", api: "openai-responses" };
		await assert.rejects(() => hub.documentRoute("main"), /model_capability_unknown/);
		model = undefined;
		await assert.rejects(() => hub.documentRoute("main"), /model_capability_unknown/);
	}),
	scenario("only a managed main or agent session registers the document resolver and an unbound one gets no bytes", async () => {
		const registered: ((request: unknown) => Promise<{ status?: string }>)[] = [];
		const pi = (role: string, conv = "c") => ({ sessionKind: "interactive", sessionContext: { ...(conv ? { zgw_conv: conv } : {}), zgw_role: role, ...(role === "agent" ? { zgw_agent: "a" } : {}) },
			rpc: { handle() {} }, on() {}, registerTool() {}, setDocumentResolver: (resolve: never) => { registered.push(resolve); } });
		for (const [role, conv] of [["work", "c"], ["cli", "c"], ["main", ""]] as const) installAttachmentRead(pi(role, conv) as never);
		assert.equal(registered.length, 0);
		for (const role of ["main", "agent"]) installAttachmentRead(pi(role) as never);
		assert.equal(registered.length, 2);
		const source = { attachmentId: "a", grantId: "g", originalSha256: "s" };
		assert.deepEqual(await registered[0]?.({ reference: { source }, mode: "native-document", sessionId: "x" }), { status: "attachment_unavailable" });
	}),
	scenario("the snapshot capability needs both the client declaration and an available service", async w => {
		const { snapshotCapabilities } = w.modules as unknown as { snapshotCapabilities(hello: unknown, available: boolean): Record<string, unknown> };
		const declared = { capabilities: { hostFileAttachments: 1 } };
		assert.deepEqual(snapshotCapabilities(declared, true), { capabilities: { hostFileAttachments: 1 } });
		assert.deepEqual(snapshotCapabilities(declared, false), {});
		assert.deepEqual(snapshotCapabilities({}, true), {});
		assert.deepEqual(snapshotCapabilities({ capabilities: { hostFileAttachments: 2 } }, true), {});
	}),
	scenario("the managed reader registers for main and agent only and asks no second permission", async () => {
		const tools: { name: string; permissionParser: (input: Record<string, unknown>) => { permission: string }[] }[] = [];
		const pi = (role: string) => ({ sessionKind: "interactive", sessionContext: { zgw_conv: "c", zgw_role: role, ...(role === "agent" ? { zgw_agent: "a" } : {}) },
			rpc: { handle() {} }, on() {}, registerTool: (tool: never) => { tools.push(tool); } });
		for (const role of ["work", "cli"]) assert.equal(installAttachmentRead(pi(role)).bound(), false);
		assert.equal(tools.length, 0);
		for (const role of ["main", "agent"]) installAttachmentRead(pi(role));
		assert.equal(tools.length, 2);
		assert.deepEqual(tools[0]?.permissionParser({ attachmentId: "x" }).map(request => request.permission), ["read"]);
	}),
	scenario("a retired binding and a caller-supplied recipient or path get nothing", async w => {
		const { attachmentId } = await w.select("a.txt", "SENTINEL");
		await w.send({ attachments: [attachmentId] });
		const b = w.bind();
		for (const extra of [{ path: "/etc/passwd" }, { recipient: "other" }, { grantId: "x" }]) {
			await code((await w.read(b, { attachmentId, view: "text", ...extra })).response, 400, "invalid_read_input");
		}
		w.live.current = false;
		await code((await w.read(b, { attachmentId, view: "text" })).response, 403, "binding_mismatch");
	}),
	scenario("a read from another conversation holds no grant", async w => {
		w.store.createConversation("other", "other");
		const { attachmentId } = await w.select("a.txt", "SENTINEL");
		await w.send({ attachments: [attachmentId] });
		await code((await w.read(w.bind("main", "other"), { attachmentId, view: "text" })).response, 410, "attachment_revoked");
	}),
	scenario("R5-T6 full range has no cursor and foreign or tampered cursors are refused", async w => {
		const a = await w.select("a.txt", "line\n".repeat(30000));
		const c = await w.select("c.txt", "other\n".repeat(30000), "22222222-2222-4222-8222-222222222222");
		await w.send({ attachments: [a.attachmentId] });
		await w.send({ attachments: [c.attachmentId] });
		const b = w.bind();
		const first = await (await w.read(b, { attachmentId: a.attachmentId, view: "text", limit: 5 })).response.json() as { nextCursor: string; content: { text: string }[]; representationSha256: string };
		assert.ok(first.nextCursor);
		assert.equal(first.content[0]?.text, "line\n".repeat(5));
		assert.equal(first.representationSha256, sha("line\n".repeat(30000)));
		await code((await w.read(b, { attachmentId: c.attachmentId, view: "text", cursor: first.nextCursor })).response, 400, "invalid_cursor");
		await code((await w.read(b, { attachmentId: a.attachmentId, view: "text", cursor: "bm90IGpzb24" })).response, 400, "invalid_cursor");
		const small = await w.select("s.txt", "short", "33333333-3333-4333-8333-333333333333");
		await w.send({ attachments: [small.attachmentId] });
		const full = await (await w.read(b, { attachmentId: small.attachmentId, view: "text" })).response.json() as Record<string, unknown>;
		assert.equal(full.nextCursor, undefined);
		assert.equal(full.truncated, false);
		assert.deepEqual(full.coverage, { totalPages: 1, pages: [{ page: 1, representation: "native-text" }] });
		await code((await w.read(b, { attachmentId: small.attachmentId, view: "pages" })).response, 422, "view_unavailable");
	}),
	scenario("R5-T6-01 a tampered prepared representation never reaches the model", async w => {
		const { attachmentId } = await w.select("a.txt", "SENTINEL");
		await w.send({ attachments: [attachmentId] });
		w.tamper(attachmentId, "FORGED");
		const { response } = await w.read(w.bind(), { attachmentId, view: "text" });
		await code(response, 409, "representation_mismatch");
		assert.ok(!(await response.clone().text()).includes("FORGED"));
	}),
	scenario("a corrupted original fails closed for a read", async w => {
		const { attachmentId } = await w.select("a.txt", "SENTINEL");
		await w.send({ attachments: [attachmentId] });
		writeFileSync(join(w.root, "attachments", attachmentId, "original"), "changed!", { mode: 0o600 });
		await code((await w.read(w.bind(), { attachmentId, view: "text" })).response, 410, "attachment_original_unavailable");
	}),
	scenario("export reads only a bound selected attachment and an operation key is idempotent", async w => {
		const { attachmentId } = await w.select("a.txt", "SENTINEL");
		const b = w.bind();
		const source = { convId: "main", recipient: { kind: "main", id: "main" } };
		await assert.rejects(() => w.service.exportSelectedAttachment({ source, attachmentId, targetAgentId: "x", operationKey: "op-1" }), (e: Error & { code?: string }) => e.code === "attachment_revoked");
		await w.send({ attachments: [attachmentId] });
		const first = await w.service.exportSelectedAttachment({ source, attachmentId, targetAgentId: "x", operationKey: "op-1" });
		assert.equal(new TextDecoder().decode(first.bytes), "SENTINEL");
		assert.equal(first.receipt.originalSha256, sha("SENTINEL"));
		const again = await w.service.exportSelectedAttachment({ source, attachmentId, targetAgentId: "x", operationKey: "op-1" });
		assert.deepEqual(again.receipt, first.receipt);
		await assert.rejects(() => w.service.exportSelectedAttachment({ source, attachmentId, targetAgentId: "y", operationKey: "op-1" }), (e: Error & { code?: string }) => e.code === "operation_conflict");
		assert.ok(b.secret);
	}),
] as const;
